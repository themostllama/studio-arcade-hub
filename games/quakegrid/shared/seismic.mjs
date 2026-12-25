// QuakeGrid isomorphic seismic engine.
// Deterministic wave superposition on a city foundation grid.
// Runs unchanged on the Node server (authority) and in the browser (animation + static fallback).

export const COLS = 11;
export const ROWS = 7;
export const TICKS = 44; // simulation length in ticks
export const SUB = 4; // sub-samples per tick for peak detection
export const SPEED = { P: 1.35, S: 0.72 }; // cells per tick
export const SHEAR = { P: 0.45, S: 1.0 }; // P compressional waves are less destructive
export const FREQ = 0.16; // cycles per tick
export const TAU = 5.5; // packet envelope decay (ticks)
export const LIFE = 16; // packet lifetime after arrival
export const SPREAD = 0.16; // spatial decay
export const THUMP_AMP = 1.0;
export const TMD_LOCAL = 0.42;
export const TMD_NEAR = 0.74;
export const TMD_DIAG = 0.88;
export const ISOLATOR = 0.45;
export const SOFT_SOIL = 1.35;
export const DEVICE_TYPES = ["tmd", "isolator", "thumper"];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (x, y) => x + "," + y;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function packet(amp, kind, t0, phase, x0, y0, x, y, t) {
  const d = dist(x0, y0, x, y);
  const age = t - t0 - d / SPEED[kind];
  if (age < 0 || age > LIFE) return 0;
  const onset = age < 0.5 ? age / 0.5 : 1;
  const env = Math.exp(-age / TAU) * onset;
  const decay = 1 / (1 + SPREAD * d);
  return amp * SHEAR[kind] * decay * env * Math.cos(2 * Math.PI * FREQ * age + phase);
}

/** Ground displacement at (x,y) time t from faults + thumpers, before local devices. */
export function groundAt(level, placements, x, y, t) {
  let sum = 0;
  for (const f of level.faults) {
    for (const p of f.pulses) {
      sum += packet(p.amp, p.kind, p.t0, p.phase || 0, f.x, f.y, x, y, t);
    }
  }
  for (const d of placements) {
    if (d.type !== "thumper") continue;
    const delay = Number.isFinite(d.delay) ? d.delay : 0;
    const phase = Number.isFinite(d.phase) ? d.phase : Math.PI;
    for (const kind of ["P", "S"]) {
      sum += packet(THUMP_AMP * (kind === "P" ? 0.6 : 1), kind, delay, phase, d.x, d.y, x, y, t);
    }
  }
  if (level.soft && level.soft.some((s) => s.x === x && s.y === y)) sum *= SOFT_SOIL;
  return sum;
}

function tmdFactor(placements, x, y) {
  let f = 1;
  for (const d of placements) {
    if (d.type !== "tmd") continue;
    const dx = Math.abs(d.x - x);
    const dy = Math.abs(d.y - y);
    if (dx === 0 && dy === 0) f *= TMD_LOCAL;
    else if (dx + dy === 1) f *= TMD_NEAR;
    else if (dx === 1 && dy === 1) f *= TMD_DIAG;
  }
  return f;
}

/** Structural response of a tower cell: ground motion filtered by TMDs and base isolators. */
export function towerResponse(level, placements, tower, t) {
  let v = groundAt(level, placements, tower.x, tower.y, t);
  v *= tmdFactor(placements, tower.x, tower.y);
  if (placements.some((d) => d.type === "isolator" && d.x === tower.x && d.y === tower.y)) v *= ISOLATOR;
  return v;
}

export function sanitizePlacements(level, raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  const used = { tmd: 0, isolator: 0, thumper: 0 };
  const occupied = new Set();
  const faultCells = new Set(level.faults.map((f) => key(f.x, f.y)));
  const towerCells = new Set(level.towers.map((t) => key(t.x, t.y)));
  for (const r of raw) {
    if (!r || typeof r !== "object" || !DEVICE_TYPES.includes(r.type)) continue;
    const x = Math.floor(Number(r.x));
    const y = Math.floor(Number(r.y));
    if (!(x >= 0 && x < COLS && y >= 0 && y < ROWS)) continue;
    const k = key(x, y);
    if (occupied.has(k) || faultCells.has(k)) continue;
    if (r.type === "isolator" && !towerCells.has(k)) continue;
    if (used[r.type] >= (level.inventory[r.type] || 0)) continue;
    const item = { type: r.type, x, y };
    if (r.type === "thumper") {
      let delay = Math.round(Number(r.delay));
      if (!Number.isFinite(delay)) delay = 0;
      item.delay = Math.max(0, Math.min(12, delay));
      let phase = Number(r.phase);
      if (!Number.isFinite(phase)) phase = Math.PI;
      // snap to quarter turns
      const q = Math.round(phase / (Math.PI / 2)) % 4;
      item.phase = ((q + 4) % 4) * (Math.PI / 2);
    }
    occupied.add(k);
    used[r.type]++;
    out.push(item);
  }
  return out;
}

/**
 * Full simulation. Returns per-tower peaks, collapse flags, peak map, and time series.
 */
export function simulate(level, rawPlacements, { series = false, map = true } = {}) {
  const placements = sanitizePlacements(level, rawPlacements);
  const steps = TICKS * SUB;
  const towers = level.towers.map((tw) => {
    let peak = 0;
    let peakT = 0;
    const trace = series ? [] : null;
    for (let i = 0; i <= steps; i++) {
      const t = i / SUB;
      const v = towerResponse(level, placements, tw, t);
      if (trace) trace.push(v);
      if (Math.abs(v) > peak) {
        peak = Math.abs(v);
        peakT = t;
      }
    }
    const ratio = peak / tw.limit;
    const collapsed = peak > tw.limit;
    const integrity = Math.max(0, Math.round(100 - Math.max(0, ratio - 0.6) * 120));
    return { ...tw, peak: round3(peak), peakT, ratio: round3(ratio), collapsed, integrity: collapsed ? 0 : integrity, trace };
  });
  const collapsed = towers.filter((t) => t.collapsed).length;
  const baseline = level.baselinePeaks || null;
  let cancelled = 0;
  if (baseline) {
    towers.forEach((t, i) => {
      if (baseline[i] > 0) cancelled += Math.max(0, 1 - t.peak / baseline[i]);
    });
    cancelled = cancelled / towers.length;
  }
  const peakMap = [];
  for (let y = 0; map && y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let pk = 0;
      for (let i = 0; i <= steps; i += 1) {
        const v = Math.abs(groundAt(level, placements, x, y, i / SUB));
        if (v > pk) pk = v;
      }
      peakMap.push(round3(pk));
    }
  }
  return {
    placements,
    towers,
    collapsed,
    survived: collapsed === 0,
    worstRatio: round3(Math.max(...towers.map((t) => t.ratio))),
    cancelled: round3(cancelled),
    peakMap,
    devicesUsed: placements.length
  };
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

export function scoreResult(level, result) {
  if (!result.survived) {
    return { score: Math.max(0, 200 - result.collapsed * 60), stars: 0, solved: false };
  }
  const budget = (level.inventory.tmd || 0) + (level.inventory.isolator || 0) + (level.inventory.thumper || 0);
  const unused = Math.max(0, budget - result.devicesUsed);
  const margin = Math.max(0, 1 - result.worstRatio);
  const score = Math.round(1000 + margin * 600 + unused * 120 + result.cancelled * 300);
  let stars = 1;
  if (result.worstRatio <= 0.8) stars = 2;
  if (result.worstRatio <= 0.62 && result.devicesUsed <= (level.par || budget)) stars = 3;
  return { score, stars, solved: true };
}

export function buildDailyShareCard(dateStr, result, scoring) {
  const glyphs = result.towers.map((t) => (t.collapsed ? "🟥" : t.ratio > 0.8 ? "🟨" : "🟦")).join("");
  const dev = { tmd: 0, isolator: 0, thumper: 0 };
  for (const p of result.placements) dev[p.type]++;
  return [
    "QUAKEGRID · DAILY TREMOR " + dateStr,
    glyphs + "  " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars),
    "PEAK " + Math.round(result.worstRatio * 100) + "% OF LIMIT · CANCELLED " + Math.round(result.cancelled * 100) + "%",
    "TMD " + dev.tmd + " · ISO " + dev.isolator + " · THUMP " + dev.thumper + " · " + scoring.score + " PTS"
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Level construction
// ---------------------------------------------------------------------------

function baselineOf(level) {
  const bare = { ...level, baselinePeaks: null };
  const r = simulate(bare, []);
  return r.towers.map((t) => t.peak);
}

function finalize(level) {
  level.baselinePeaks = baselineOf(level);
  return level;
}

const P = (t0, amp, phase = 0) => ({ kind: "P", t0, amp, phase });
const S = (t0, amp, phase = 0) => ({ kind: "S", t0, amp, phase });

export const CAMPAIGN = [
  {
    id: 1,
    name: "First Tremor",
    teaches: "Read the drum: one fault, one tower. A tuned-mass damper beside the tower cuts its sway.",
    faults: [{ x: 1, y: 3, pulses: [P(0, 1.2), S(1, 2.2)] }],
    towers: [{ x: 6, y: 3, name: "HARBOR EXCH.", limit: 0.8, h: 4 }],
    inventory: { tmd: 2, isolator: 0, thumper: 0 },
    par: 1
  },
  {
    id: 2,
    name: "Twin Faults",
    teaches: "Two faults arrive in phase. Their crests stack into a constructive peak — a thumper fired in counter-phase cancels it.",
    faults: [
      { x: 0, y: 1, pulses: [S(0, 1.9)] },
      { x: 0, y: 5, pulses: [S(0, 1.9)] }
    ],
    towers: [{ x: 6, y: 3, name: "MERIDIAN", limit: 1.05, h: 5 }],
    inventory: { tmd: 0, isolator: 0, thumper: 1 },
    par: 1
  },
  {
    id: 3,
    name: "Soft Fill",
    teaches: "Reclaimed fill amplifies shaking. Base isolators sit under a tower and cut the shear it receives.",
    faults: [{ x: 5, y: 0, pulses: [P(0, 1.4), S(0, 2.4)] }],
    towers: [
      { x: 4, y: 4, name: "FOUNDRY", limit: 1.0, h: 3 },
      { x: 7, y: 3, name: "SPIRE", limit: 0.9, h: 6 }
    ],
    soft: [{ x: 7, y: 3 }, { x: 7, y: 4 }, { x: 6, y: 4 }, { x: 8, y: 3 }],
    inventory: { tmd: 1, isolator: 1, thumper: 0 },
    par: 2
  },
  {
    id: 4,
    name: "Aftershock Pair",
    teaches: "A second pulse follows the first. Thumper delay decides which crest you cancel.",
    faults: [
      { x: 10, y: 3, pulses: [S(0, 2.0), S(7, 1.8)] },
      { x: 2, y: 6, pulses: [S(2, 1.6)] }
    ],
    towers: [
      { x: 5, y: 3, name: "DEPOT", limit: 1.0, h: 3 },
      { x: 7, y: 2, name: "CLOCK TOWER", limit: 0.95, h: 5 }
    ],
    inventory: { tmd: 1, isolator: 1, thumper: 1 },
    par: 2
  },
  {
    id: 5,
    name: "Interference Alley",
    teaches: "Three faults. Peaks form where wavefronts cross, not always nearest the epicenter.",
    faults: [
      { x: 0, y: 0, pulses: [S(0, 2.1)] },
      { x: 10, y: 0, pulses: [S(1, 2.0)] },
      { x: 5, y: 6, pulses: [P(0, 1.5), S(0, 1.7)] }
    ],
    towers: [
      { x: 3, y: 3, name: "WEST BLOCK", limit: 1.0, h: 4 },
      { x: 7, y: 3, name: "EAST BLOCK", limit: 1.0, h: 4 },
      { x: 5, y: 2, name: "CIVIC HALL", limit: 0.9, h: 6 }
    ],
    inventory: { tmd: 2, isolator: 1, thumper: 2 },
    par: 3
  },
  {
    id: 6,
    name: "Great Quake",
    teaches: "Full rupture: P-wave precursor, S-wave train, soft basin. Spend the budget where the drum shows the peaks.",
    faults: [
      { x: 0, y: 3, pulses: [P(0, 1.8), S(0, 2.4), S(6, 1.6)] },
      { x: 10, y: 1, pulses: [S(2, 2.2)] },
      { x: 8, y: 6, pulses: [S(1, 1.9)] }
    ],
    towers: [
      { x: 3, y: 2, name: "NORTH YARD", limit: 1.0, h: 3 },
      { x: 5, y: 4, name: "BASIN TOWER", limit: 0.95, h: 6 },
      { x: 7, y: 4, name: "BASIN ANNEX", limit: 1.0, h: 4 },
      { x: 6, y: 1, name: "OBSERVATORY", limit: 0.9, h: 5 }
    ],
    soft: [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }, { x: 5, y: 5 }, { x: 6, y: 5 }, { x: 7, y: 5 }],
    inventory: { tmd: 2, isolator: 2, thumper: 2 },
    par: 4
  }
];

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function getCampaignLevel(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return finalize({ cols: COLS, rows: ROWS, soft: [], ...clone(spec), mode: "campaign", key: "campaign:" + spec.id });
}

function seededLevel(seed, difficulty, label) {
  const rnd = mulberry32(seed);
  const pick = (n) => Math.floor(rnd() * n);
  const faultCount = difficulty >= 3 ? 3 : 2;
  const faults = [];
  const taken = new Set();
  const edges = [];
  for (let x = 0; x < COLS; x++) { edges.push([x, 0]); edges.push([x, ROWS - 1]); }
  for (let y = 1; y < ROWS - 1; y++) { edges.push([0, y]); edges.push([COLS - 1, y]); }
  while (faults.length < faultCount) {
    const [x, y] = edges[pick(edges.length)];
    if (taken.has(key(x, y))) continue;
    taken.add(key(x, y));
    const pulses = [S(pick(3), 1.7 + rnd() * 0.7)];
    if (rnd() < 0.6) pulses.unshift(P(0, 1.2 + rnd() * 0.5));
    if (difficulty >= 2 && rnd() < 0.5) pulses.push(S(5 + pick(4), 1.3 + rnd() * 0.5));
    faults.push({ x, y, pulses });
  }
  const towerCount = Math.min(4, 2 + Math.floor(difficulty / 2));
  const towers = [];
  const names = ["MERIDIAN", "FOUNDRY", "SPIRE", "DEPOT", "CIVIC HALL", "ANNEX"];
  while (towers.length < towerCount) {
    const x = 3 + pick(5);
    const y = 1 + pick(5);
    if (taken.has(key(x, y))) continue;
    taken.add(key(x, y));
    towers.push({ x, y, name: names[towers.length], limit: 0.9 + rnd() * 0.15, h: 3 + pick(4) });
  }
  const soft = [];
  if (difficulty >= 2) {
    const t = towers[pick(towers.length)];
    soft.push({ x: t.x, y: t.y });
  }
  return {
    cols: COLS,
    rows: ROWS,
    name: label,
    faults,
    towers,
    soft,
    inventory: { tmd: 2, isolator: difficulty >= 3 ? 2 : 1, thumper: 2 },
    par: 3
  };
}

export function getDailyLevel(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  const seed = hashString("quakegrid-daily:" + date);
  const lvl = seededLevel(seed, 2 + (seed % 2), "Daily Tremor " + date);
  return finalize(calibrate({ ...lvl, mode: "daily", key: "daily:" + date, date, teaches: "UTC-seeded tremor. Same grid for every engineer today." }));
}

export function getEndlessLevel(round, seed = "aftershock") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = hashString("quakegrid-endless:" + seed + ":" + r);
  const lvl = seededLevel(s, Math.min(5, 1 + Math.floor(r / 2)), "Aftershock " + r);
  // tighten limits as rounds climb
  const tighten = Math.min(0.2, r * 0.012);
  lvl.towers = lvl.towers.map((t) => ({ ...t, limit: t.limit - tighten }));
  return finalize(calibrate({ ...lvl, mode: "endless", key: "endless:" + r, round: r, teaches: "Escalating aftershocks. Survive as many rounds as you can." }));
}

/**
 * Beam search for a placement that keeps every tower standing, preferring fewer
 * devices and a lower worst-case ratio. Used for hints, solvability checks and par.
 * Uses precomputed per-tower traces so each candidate evaluation is a few array adds.
 */
function makeFastEval(level) {
  const steps = TICKS * SUB;
  const towers = level.towers;
  const base = towers.map((tw) => {
    const arr = new Float64Array(steps + 1);
    const soft = level.soft && level.soft.some((s) => s.x === tw.x && s.y === tw.y) ? SOFT_SOIL : 1;
    for (let i = 0; i <= steps; i++) {
      const t = i / SUB;
      let sum = 0;
      for (const f of level.faults) for (const p of f.pulses) sum += packet(p.amp, p.kind, p.t0, p.phase || 0, f.x, f.y, tw.x, tw.y, t);
      arr[i] = sum * soft;
    }
    return arr;
  });
  const thumpCache = new Map();
  const thumpTrace = (x, y, delay) => {
    const k = x + "," + y + "," + delay;
    let v = thumpCache.get(k);
    if (v) return v;
    const softs = towers.map((tw) => (level.soft && level.soft.some((s) => s.x === tw.x && s.y === tw.y) ? SOFT_SOIL : 1));
    v = towers.map((tw, ti) => {
      const arr = new Float64Array(steps + 1);
      for (let i = 0; i <= steps; i++) {
        const t = i / SUB;
        let sum = 0;
        for (const kind of ["P", "S"]) sum += packet(THUMP_AMP * (kind === "P" ? 0.6 : 1), kind, delay, Math.PI, x, y, tw.x, tw.y, t);
        arr[i] = sum * softs[ti];
      }
      return arr;
    });
    thumpCache.set(k, v);
    return v;
  };
  return (ps) => {
    let worst = 0;
    let collapsed = 0;
    towers.forEach((tw, ti) => {
      let factor = tmdFactor(ps, tw.x, tw.y);
      if (ps.some((d) => d.type === "isolator" && d.x === tw.x && d.y === tw.y)) factor *= ISOLATOR;
      const thumps = ps.filter((d) => d.type === "thumper").map((d) => thumpTrace(d.x, d.y, d.delay)[ti]);
      let peak = 0;
      const b = base[ti];
      for (let i = 0; i <= steps; i++) {
        let v = b[i];
        for (const th of thumps) v += th[i];
        v = Math.abs(v * factor);
        if (v > peak) peak = v;
      }
      const ratio = peak / tw.limit;
      if (ratio > 1) collapsed++;
      if (ratio > worst) worst = ratio;
    });
    return { worstRatio: worst, collapsed, survived: collapsed === 0 };
  };
}

export function solveLevel(level, { beamWidth = 36, maxDepth = 6 } = {}) {
  const faultCells = new Set(level.faults.map((f) => key(f.x, f.y)));
  const inv = level.inventory;
  const evaluate = makeFastEval(level);
  const cands = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (faultCells.has(key(x, y))) continue;
      const near = level.towers.some((t) => Math.abs(t.x - x) <= 2 && Math.abs(t.y - y) <= 2);
      if (!near) continue;
      if (inv.tmd) cands.push({ type: "tmd", x, y });
      if (inv.thumper) for (let d = 0; d <= 12; d++) cands.push({ type: "thumper", x, y, delay: d, phase: Math.PI });
    }
  }
  if (inv.isolator) for (const t of level.towers) if (!faultCells.has(key(t.x, t.y))) cands.push({ type: "isolator", x: t.x, y: t.y });
  const budget = Math.min(maxDepth, (inv.tmd || 0) + (inv.isolator || 0) + (inv.thumper || 0));
  const legal = (ps) => {
    const c = { tmd: 0, isolator: 0, thumper: 0 };
    const seen = new Set();
    for (const p of ps) {
      c[p.type]++;
      const k = key(p.x, p.y);
      if (seen.has(k)) return false;
      seen.add(k);
    }
    return c.tmd <= (inv.tmd || 0) && c.isolator <= (inv.isolator || 0) && c.thumper <= (inv.thumper || 0);
  };
  let best = null;
  let nodes = 0;
  const evalPs = (ps) => {
    nodes++;
    const r = evaluate(ps);
    if (r.survived) {
      const stars = r.worstRatio <= 0.62 ? 3 : r.worstRatio <= 0.8 ? 2 : 1;
      const cand = { placements: ps.map((p) => ({ ...p })), worstRatio: round3(r.worstRatio), used: ps.length, stars };
      if (!best || cand.used < best.used || (cand.used === best.used && cand.worstRatio < best.worstRatio)) best = cand;
    }
    return r.worstRatio + r.collapsed * 0.5;
  };
  evalPs([]);
  let beam = [[]];
  for (let depth = 1; depth <= budget; depth++) {
    const next = [];
    for (const b of beam) {
      for (const c of cands) {
        const ps = [...b, c];
        if (!legal(ps)) continue;
        next.push({ ps, score: evalPs(ps) });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => a.score - b.score);
    const seen = new Set();
    beam = [];
    for (const n of next) {
      const sig = n.ps.map((p) => p.type[0] + p.x + "." + p.y + "." + (p.delay ?? "")).sort().join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      beam.push(n.ps);
      if (beam.length >= beamWidth) break;
    }
    if (best && depth >= best.used + 1) break;
  }
  return best ? { ...best, nodes } : { placements: null, nodes };
}

/**
 * Procedural levels are calibrated so the unprotected skyline loses at least one
 * tower, while a searched placement keeps every tower standing.
 */
function calibrate(level) {
  const bare = simulate({ ...level, baselinePeaks: null }, [], { map: false });
  const peaks = bare.towers.map((t) => t.peak);
  const maxPeak = Math.max(...peaks);
  level.towers = level.towers.map((t, i) => ({
    ...t,
    limit: round3(peaks[i] >= maxPeak * 0.8 ? peaks[i] * 0.74 : Math.max(t.limit, peaks[i] * 1.08))
  }));
  for (let attempt = 0; attempt < 8; attempt++) {
    const sol = solveLevel(level, { beamWidth: 24 });
    if (sol.placements) {
      level.verifiedSolution = sol.placements;
      return level;
    }
    level.towers = level.towers.map((t) => ({ ...t, limit: round3(t.limit * 1.07) }));
  }
  level.towers = level.towers.map((t, i) => ({ ...t, limit: round3(peaks[i] * 0.95) }));
  const sol = solveLevel(level, { beamWidth: 24 });
  level.verifiedSolution = sol.placements || [];
  return level;
}
