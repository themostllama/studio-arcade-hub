// SpireDodge — electric bullet-hell micro-arena graze-multiplier survival arcade.
// Deterministic, isomorphic engine (Node 24 tests + browser canvas). Zero dependencies.
// Self-contained ForgeKit-compatible PRNG so the module works from src/ and public/shared/.
function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const ARENA_R = 240;

// Core gameplay stats. Cosmetics NEVER change these (verified in npm test).
export const CORE_STATS = Object.freeze({
  hullRadius: 6,
  grazeRadius: 30,
  speed: 236,
  focusSpeed: 118,
  maxHull: 3,
  hitInvuln: 1.5,
  empChargeNeeded: 100,
  empInvuln: 0.9,
  grazeCharge: 7,
  multiplierStep: 0.25,
  maxMultiplier: 8,
  multiplierDecayPerSec: 0.35
});

export function statsForCosmetic(_cosmeticId) {
  // Every SpireLocker cosmetic is a pure reskin of the hull + graze aura.
  return { ...CORE_STATS };
}

// ---------------------------------------------------------------- SpireLocker
export const LOCKER_KEY = "spire_locker_v1";
export const PACKS = Object.freeze([
  { id: "standard-steel", name: "Standard Steel", price: 0, priceLabel: "FREE" },
  { id: "obsidian-brass", name: "Obsidian & Brass", price: 1.99, priceLabel: "$1.99" },
  { id: "solar-flare", name: "Solar Flare", price: 2.99, priceLabel: "$2.99" },
  { id: "cryo-prism", name: "Cryo Prism", price: 2.99, priceLabel: "$2.99" },
  { id: "spire-all-access", name: "Spire All-Access Pass", price: 7.99, priceLabel: "$7.99" }
]);
export const COSMETIC_PACKS = Object.freeze(["standard-steel", "obsidian-brass", "solar-flare", "cryo-prism"]);

export const COSMETICS = Object.freeze({
  "standard-steel": { name: "Standard Steel", hull: "#c9d3d8", hullDark: "#5d6b73", trim: "#eef4f6", core: "#7ff3ff", aura: "#5fe6ff", auraSoft: "rgba(95,230,255,0.22)", trail: "#9fefff", badge: "STEEL" },
  "obsidian-brass": { name: "Obsidian & Brass", hull: "#1b1a1d", hullDark: "#050506", trim: "#d4a24a", core: "#f2c46b", aura: "#e0aa4e", auraSoft: "rgba(224,170,78,0.24)", trail: "#d4a24a", badge: "BRASS" },
  "solar-flare": { name: "Solar Flare", hull: "#ff8a2a", hullDark: "#8a2f08", trim: "#ffe08a", core: "#fff4c2", aura: "#ffb13b", auraSoft: "rgba(255,177,59,0.26)", trail: "#ffd36b", badge: "FLARE" },
  "cryo-prism": { name: "Cryo Prism", hull: "#e9fbff", hullDark: "#3f7fb8", trim: "#7fd0ff", core: "#8fd8ff", aura: "#b9a8ff", auraSoft: "rgba(150,190,255,0.24)", trail: "#cfe9ff", badge: "CRYO" }
});

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const valid = new Set(PACKS.map((p) => p.id));
  const owned = Array.isArray(raw.owned) ? raw.owned.filter((id) => valid.has(id)) : [];
  if (!owned.includes("standard-steel")) owned.unshift("standard-steel");
  const shards = Number.isFinite(raw.shards) && raw.shards >= 0 ? Math.floor(raw.shards) : 0;
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  const equipped = {};
  for (const slot of ["theme", "trail", "badge"]) {
    const v = eq[slot];
    equipped[slot] = COSMETIC_PACKS.includes(v) && isOwned({ owned }, v) ? v : "standard-steel";
  }
  return { shards, owned: [...new Set(owned)], equipped };
}

export function isOwned(locker, packId) {
  if (packId === "standard-steel") return true;
  const owned = locker && Array.isArray(locker.owned) ? locker.owned : [];
  return owned.includes(packId) || owned.includes("spire-all-access");
}

export function equipCosmetic(locker, slot, packId) {
  const next = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return next;
  if (!COSMETIC_PACKS.includes(packId) || !isOwned(next, packId)) return next;
  next.equipped = { ...next.equipped, [slot]: packId };
  return next;
}

export function readLocker(storage) {
  try {
    const raw = storage && storage.getItem(LOCKER_KEY);
    return normalizeLocker(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultLocker();
  }
}

export function writeLocker(storage, locker) {
  const clean = normalizeLocker(locker);
  try { storage && storage.setItem(LOCKER_KEY, JSON.stringify(clean)); } catch {}
  return clean;
}

// ---------------------------------------------------------------- Storm books
export const PATTERN_LIBRARY = Object.freeze({
  spokes: { name: "Spoke Bloom", brief: "Rotating radial spokes bloom from the core. Slip between the arms and graze the tips." },
  spiral: { name: "Twin Spiral", brief: "Two counter-wound spiral arms sweep the arena. Ride the curve, close to the stream." },
  rings: { name: "Ring Pulse", brief: "Expanding rings pulse outward with a single gap. Graze the ring edge as it passes." },
  lattice: { name: "Lattice Sweep", brief: "Cross-hatched lanes sweep the grid. Thread the intersections at grazing distance." },
  fans: { name: "Hunter Fans", brief: "Orbiting emitters loose aimed fans. Sidestep late and skim the outer bolts." },
  crown: { name: "Storm Crown", brief: "The crown closes: rotating spokes, slow rings and aimed fans together." }
});

const CAMPAIGN_ORDER = ["spokes", "spiral", "rings", "lattice", "fans", "crown"];

function waveSpec(pattern, index, difficulty, rng) {
  const lib = PATTERN_LIBRARY[pattern];
  return {
    index,
    pattern,
    name: lib.name,
    brief: lib.brief,
    duration: 18,
    difficulty: Math.round(difficulty * 100) / 100,
    phase: rng ? Math.round(rng() * 628) / 100 : 0,
    dir: rng && rng() < 0.5 ? -1 : 1
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function getCampaignStorm() {
  const rng = mulberry32(hashString("spiredodge::campaign"));
  const waves = CAMPAIGN_ORDER.map((p, i) => waveSpec(p, i, 1 + i * 0.12, rng));
  return { mode: "campaign", key: "campaign", waves, totalTime: waves.reduce((s, w) => s + w.duration, 0) };
}

export function getDailyStorm(dateStr = utcDateKey()) {
  const { rng, seed } = dailySeed(dateStr, "spiredodge-daily-storm");
  const pool = [...CAMPAIGN_ORDER];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const waves = pool.slice(0, 5).map((p, i) => waveSpec(p, i, 1.05 + i * 0.13, rng));
  return { mode: "daily", key: "daily:" + dateStr, date: dateStr, seed, waves, totalTime: waves.reduce((s, w) => s + w.duration, 0) };
}

export function getEndlessStorm(seed = "graze") {
  const rng = mulberry32(hashString("spiredodge::endless::" + seed));
  const waves = [];
  for (let i = 0; i < 40; i++) {
    const p = CAMPAIGN_ORDER[Math.floor(rng() * CAMPAIGN_ORDER.length)];
    waves.push(waveSpec(p, i, 0.95 + i * 0.07, rng));
  }
  return { mode: "endless", key: "endless:" + seed, seed, waves, totalTime: Infinity };
}

// ---------------------------------------------------------------- Simulation
export function createRun(storm) {
  return {
    storm,
    tick: 0,
    t: 0,
    x: 0,
    y: 120,
    px: 0,
    py: 120,
    hull: CORE_STATS.maxHull,
    invuln: 0,
    bullets: [],
    nextId: 1,
    waveIndex: 0,
    waveTick: 0,
    wavesCleared: 0,
    grazes: 0,
    grazeChain: 0,
    bestChain: 0,
    sinceGraze: 99,
    multiplier: 1,
    emp: 0,
    empsUsed: 0,
    empFlash: 0,
    score: 0,
    hits: 0,
    dead: false,
    finished: false,
    cleared: false,
    events: [],
    trail: []
  };
}

function waveAt(storm, index) {
  if (index < storm.waves.length) return storm.waves[index];
  return null;
}

function spawn(run, x, y, vx, vy, kind = "orb", r = 5) {
  run.bullets.push({ id: run.nextId++, x, y, vx, vy, r, kind, grazed: false, age: 0 });
}

function emitPattern(run, wave) {
  const wt = run.waveTick;
  const d = wave.difficulty;
  const ph = wave.phase;
  const dir = wave.dir;
  const p = wave.pattern;
  const speedBase = 92 * (0.85 + d * 0.15);

  if (p === "spokes" || p === "crown") {
    const every = p === "crown" ? 11 : Math.max(6, Math.round(9 - d * 1.2));
    if (wt % every === 0) {
      const arms = p === "crown" ? 5 : 6;
      const rot = ph + dir * wt * 0.0125 * (0.8 + d * 0.2);
      for (let k = 0; k < arms; k++) {
        const a = rot + (k * Math.PI * 2) / arms;
        spawn(run, Math.cos(a) * 14, Math.sin(a) * 14, Math.cos(a) * speedBase, Math.sin(a) * speedBase, "shard", 5);
      }
    }
  }
  if (p === "spiral") {
    if (wt % 3 === 0) {
      const arms = d > 1.45 ? 3 : 2;
      for (let k = 0; k < arms; k++) {
        const a = ph + dir * wt * 0.085 + (k * Math.PI * 2) / arms;
        spawn(run, Math.cos(a) * 12, Math.sin(a) * 12, Math.cos(a) * speedBase * 0.95, Math.sin(a) * speedBase * 0.95, "orb", 5);
      }
    }
  }
  if (p === "rings" || p === "crown") {
    const every = p === "crown" ? 120 : Math.max(62, Math.round(84 - d * 8));
    if (wt % every === 30 % every) {
      const n = 30;
      const gap = Math.floor(((ph * 10 + wt * 0.37) % n));
      const gapSize = 3;
      const sp = 70 * (0.85 + d * 0.15);
      for (let k = 0; k < n; k++) {
        const off = (k - gap + n) % n;
        if (off < gapSize) continue;
        const a = (k * Math.PI * 2) / n + ph;
        spawn(run, Math.cos(a) * 30, Math.sin(a) * 30, Math.cos(a) * sp, Math.sin(a) * sp, "ring", 5.5);
      }
    }
  }
  if (p === "lattice") {
    const every = Math.max(20, Math.round(28 - d * 3));
    if (wt % every === 0) {
      const lane = Math.floor(wt / every);
      const horiz = lane % 2 === 0;
      const fromNeg = (lane >> 1) % 2 === 0;
      const lanes = 11;
      const gapLane = (lane * 3 + Math.floor(ph * 3)) % lanes;
      const sp = 120 * (0.85 + d * 0.15);
      for (let k = 0; k < lanes; k++) {
        if (k === gapLane || k === (gapLane + 1) % lanes || k === (gapLane + 2) % lanes) continue;
        const c = -ARENA_R + ((k + 0.5) * (ARENA_R * 2)) / lanes;
        const start = fromNeg ? -ARENA_R - 10 : ARENA_R + 10;
        const v = fromNeg ? sp : -sp;
        if (horiz) spawn(run, start, c, v, 0, "bolt", 5);
        else spawn(run, c, start, 0, v, "bolt", 5);
      }
    }
  }
  if (p === "fans" || p === "crown") {
    const every = p === "crown" ? 54 : Math.max(30, Math.round(44 - d * 5));
    if (wt % every === 0) {
      const emitters = p === "crown" ? 1 : 2;
      for (let e = 0; e < emitters; e++) {
        const a = ph + dir * wt * 0.02 + (e * Math.PI);
        const ex = Math.cos(a) * (ARENA_R - 6);
        const ey = Math.sin(a) * (ARENA_R - 6);
        const aim = Math.atan2(run.y - ey, run.x - ex);
        const count = 5;
        const spread = 0.2;
        const sp = 135 * (0.85 + d * 0.12);
        for (let k = 0; k < count; k++) {
          const aa = aim + (k - (count - 1) / 2) * spread;
          spawn(run, ex, ey, Math.cos(aa) * sp, Math.sin(aa) * sp, "fan", 4.5);
        }
      }
    }
  }
}

function insideArena(x, y) {
  return Math.hypot(x, y) <= ARENA_R + 16;
}

export function fireEmp(run) {
  if (run.emp < CORE_STATS.empChargeNeeded || run.dead || run.finished) return false;
  let cleared = 0;
  for (const b of run.bullets) {
    run.score += Math.round(15 * run.multiplier);
    cleared++;
  }
  run.bullets = [];
  run.emp = 0;
  run.empsUsed++;
  run.empFlash = 0.45;
  run.invuln = Math.max(run.invuln, CORE_STATS.empInvuln);
  run.events.push({ type: "emp", tick: run.tick, cleared });
  return true;
}

export function stepRun(run, input = {}) {
  if (run.finished) return run;
  const S = CORE_STATS;
  run.events = [];
  let ax = Number(input.ax) || 0;
  let ay = Number(input.ay) || 0;
  const mag = Math.hypot(ax, ay);
  if (mag > 1) { ax /= mag; ay /= mag; }
  const speed = input.focus ? S.focusSpeed : S.speed;
  run.px = run.x;
  run.py = run.y;
  run.x += ax * speed * DT;
  run.y += ay * speed * DT;
  const rr = Math.hypot(run.x, run.y);
  const lim = ARENA_R - S.hullRadius - 2;
  if (rr > lim) { run.x = (run.x / rr) * lim; run.y = (run.y / rr) * lim; }

  if (input.emp) fireEmp(run);

  let wave = waveAt(run.storm, run.waveIndex);
  if (!wave) {
    run.finished = true;
    run.cleared = true;
    return run;
  }
  emitPattern(run, wave);

  for (const b of run.bullets) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.age += DT;
  }
  run.bullets = run.bullets.filter((b) => insideArena(b.x, b.y) && b.age < 14);

  if (run.invuln > 0) run.invuln = Math.max(0, run.invuln - DT);
  if (run.empFlash > 0) run.empFlash = Math.max(0, run.empFlash - DT);

  let hit = false;
  for (const b of run.bullets) {
    const dist = Math.hypot(b.x - run.x, b.y - run.y);
    const hitDist = S.hullRadius + b.r - 1.5;
    if (dist < hitDist) {
      if (run.invuln <= 0 && !hit) {
        hit = true;
      }
      continue;
    }
    if (!b.grazed && dist < S.grazeRadius + b.r) {
      b.grazed = true;
      run.grazes++;
      run.grazeChain++;
      run.bestChain = Math.max(run.bestChain, run.grazeChain);
      run.sinceGraze = 0;
      run.multiplier = Math.min(S.maxMultiplier, run.multiplier + S.multiplierStep);
      run.emp = Math.min(S.empChargeNeeded, run.emp + S.grazeCharge);
      run.score += Math.round(20 * run.multiplier);
      run.events.push({ type: "graze", tick: run.tick, x: b.x, y: b.y });
    }
  }
  if (hit) {
    run.hull--;
    run.hits++;
    run.invuln = S.hitInvuln;
    run.multiplier = 1;
    run.grazeChain = 0;
    run.events.push({ type: "hit", tick: run.tick });
    // Mercy clear: nearby bullets dissolve so a hit is readable.
    run.bullets = run.bullets.filter((b) => Math.hypot(b.x - run.x, b.y - run.y) > 70);
    if (run.hull <= 0) {
      run.dead = true;
      run.finished = true;
      run.events.push({ type: "dead", tick: run.tick });
    }
  }

  run.sinceGraze += DT;
  if (run.sinceGraze > 1.6 && run.multiplier > 1) {
    run.multiplier = Math.max(1, run.multiplier - S.multiplierDecayPerSec * DT);
    if (run.sinceGraze > 3) run.grazeChain = 0;
  }
  run.score += run.multiplier * 0.6;

  run.trail.push({ x: run.x, y: run.y });
  if (run.trail.length > 18) run.trail.shift();

  run.tick++;
  run.t = run.tick * DT;
  run.waveTick++;
  if (run.waveTick >= Math.round(wave.duration * TICK_HZ)) {
    run.wavesCleared++;
    run.score += 500 * run.wavesCleared;
    run.events.push({ type: "wave", tick: run.tick, wave: run.waveIndex });
    run.waveIndex++;
    run.waveTick = 0;
    if (run.waveIndex >= run.storm.waves.length && run.storm.mode !== "endless") {
      run.finished = true;
      run.cleared = true;
      run.events.push({ type: "clear", tick: run.tick });
    }
  }
  return run;
}

export function sanitizeInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 60 * 60 * 30) throw new Error("too many inputs");
  const out = [];
  let last = -1;
  for (const it of inputs) {
    if (!it || typeof it !== "object") throw new Error("invalid input entry");
    const t = it.t;
    if (!Number.isInteger(t) || t < 0 || t < last) throw new Error("input ticks must be non-decreasing integers");
    last = t;
    const ax = Number(it.ax) || 0;
    const ay = Number(it.ay) || 0;
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || Math.abs(ax) > 1.001 || Math.abs(ay) > 1.001) throw new Error("axis out of range");
    out.push({ t, ax, ay, emp: Boolean(it.emp), focus: Boolean(it.focus) });
  }
  return out;
}

export function simulate(storm, inputs) {
  const clean = sanitizeInputs(inputs);
  const run = createRun(storm);
  let idx = 0;
  let cur = { ax: 0, ay: 0, emp: false, focus: false };
  const maxTicks = 60 * 60 * 30;
  while (!run.finished && run.tick < maxTicks) {
    let emp = false;
    while (idx < clean.length && clean[idx].t <= run.tick) {
      cur = clean[idx];
      if (clean[idx].emp) emp = true;
      idx++;
    }
    stepRun(run, { ax: cur.ax, ay: cur.ay, focus: cur.focus, emp });
  }
  return run;
}

// ---------------------------------------------------------------- Autopilot
export function autopilotInput(run, opts = {}) {
  const S = CORE_STATS;
  const cands = [{ ax: 0, ay: 0 }];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI * 2) / 16;
    cands.push({ ax: Math.cos(a), ay: Math.sin(a) });
  }
  const horizon = 0.55;
  const steps = 11;
  let best = cands[0];
  let bestScore = -Infinity;
  let threat = 0;
  for (const c of cands) {
    let danger = 0;
    let graze = 0;
    let px = run.x, py = run.y;
    for (let s = 1; s <= steps; s++) {
      const h = (horizon * s) / steps;
      px = run.x + c.ax * S.speed * h;
      py = run.y + c.ay * S.speed * h;
      const rr = Math.hypot(px, py);
      const lim = ARENA_R - S.hullRadius - 2;
      if (rr > lim) { px = (px / rr) * lim; py = (py / rr) * lim; }
      for (const b of run.bullets) {
        const bx = b.x + b.vx * h;
        const by = b.y + b.vy * h;
        const dist = Math.hypot(bx - px, by - py);
        const hitD = S.hullRadius + b.r + 3;
        if (dist < hitD) danger += 10 * (1.2 - h);
        else if (dist < S.grazeRadius + b.r) graze += b.grazed ? 0.05 : 0.6 * (1 - h);
        else if (dist < S.grazeRadius + b.r + 26) graze += 0.05;
      }
      if (rr > lim - 18) danger += 0.25;
    }
    const centerBias = -Math.hypot(px, py) * 0.002;
    const score = -danger * 10 + graze * (opts.greedy === false ? 0 : 1) + centerBias - (c.ax === 0 && c.ay === 0 ? 0 : 0.02);
    if (c === cands[0]) threat = danger;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  // Use EMP when charged and boxed in.
  let emp = false;
  if (run.emp >= S.empChargeNeeded) {
    let near = 0;
    for (const b of run.bullets) if (Math.hypot(b.x - run.x, b.y - run.y) < 60) near++;
    if (near >= 6 || threat > 8) emp = true;
  }
  return { ax: Math.round(best.ax * 1000) / 1000, ay: Math.round(best.ay * 1000) / 1000, emp, focus: false };
}

export function planAutopilot(storm, maxTicks = 60 * 60 * 12) {
  const run = createRun(storm);
  const inputs = [];
  let prev = null;
  while (!run.finished && run.tick < maxTicks) {
    const inp = autopilotInput(run);
    if (!prev || prev.ax !== inp.ax || prev.ay !== inp.ay || inp.emp || prev.focus !== inp.focus) {
      inputs.push({ t: run.tick, ...inp });
      prev = inp;
    }
    stepRun(run, inp);
  }
  return { inputs, state: run, scoring: scoreRun(storm, run) };
}

export function scoreRun(storm, run) {
  const score = Math.round(run.score);
  const total = storm.mode === "endless" ? Math.max(1, run.wavesCleared) : storm.waves.length;
  let stars = 0;
  if (run.cleared) {
    stars = 1;
    if (run.hits <= 1) stars = 2;
    if (run.hits === 0 && run.bestChain >= 12) stars = 3;
  } else if (storm.mode === "endless") {
    stars = run.wavesCleared >= 12 ? 3 : run.wavesCleared >= 7 ? 2 : run.wavesCleared >= 3 ? 1 : 0;
  } else if (run.wavesCleared >= Math.ceil(total / 2)) {
    stars = 1;
  }
  const shards = Math.floor(score / 400) + run.wavesCleared * 2;
  return {
    score,
    stars,
    cleared: run.cleared,
    dead: run.dead,
    wavesCleared: run.wavesCleared,
    grazes: run.grazes,
    bestChain: run.bestChain,
    multiplierPeak: Math.round(Math.min(S_MAX, 1 + run.bestChain * CORE_STATS.multiplierStep) * 100) / 100,
    empsUsed: run.empsUsed,
    hits: run.hits,
    hull: run.hull,
    time: Math.round(run.t * 10) / 10,
    shards
  };
}
const S_MAX = CORE_STATS.maxMultiplier;

export function buildShareCard(dateStr, storm, run, scoring) {
  const cells = [];
  const n = storm.waves.length;
  for (let i = 0; i < n; i++) {
    cells.push(i < scoring.wavesCleared ? "▰" : "▱");
  }
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  return [
    "SPIREDODGE DAILY STORM " + dateStr,
    cells.join("") + " " + stars,
    "GRAZE " + scoring.grazes + " · CHAIN " + scoring.bestChain + " · EMP " + scoring.empsUsed,
    "SCORE " + scoring.score + " · SPIRELOCKER COSMETICS ONLY"
  ].join("\n");
}
