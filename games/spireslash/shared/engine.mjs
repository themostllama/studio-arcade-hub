/**
 * SpireSlash isomorphic engine (Node tests/server + browser via /shared/engine.mjs).
 * Deterministic fixed-timestep (60 Hz) flying-orb slicer simulation.
 * Coordinates are normalized: x in [0,1] across the arena width, y in [0,1] down the arena height.
 * Gameplay constants live in GAMEPLAY_STATS and never depend on cosmetics.
 */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

export const GAMEPLAY_STATS = Object.freeze({
  coreRadius: 0.058,
  mineRadius: 0.052,
  gravity: 1.55,
  lives: 3,
  coreScore: 10,
  precisionBonus: 8,
  precisionBand: 0.34, // slice line within 34% of radius from center = precision
  comboBonusPerExtra: 15,
  minSwipe: 0.012,
  dailySeconds: 60,
  endlessWaveSeconds: 12
});

export const PACK_IDS = Object.freeze(["standard-steel", "obsidian-brass", "solar-flare", "cryo-prism"]);

/** Cosmetic-only profiles: colors, trail shape, slash SFX timbre. No gameplay fields. */
export const COSMETICS = Object.freeze({
  "standard-steel": Object.freeze({
    name: "Standard Steel",
    trail: Object.freeze({ core: "#f4f7fb", glow: "#9fb4c7", edge: "#d7e2ec", width: 1.0, style: "steel", particles: "spark" }),
    sfx: Object.freeze({ wave: "triangle", baseFreq: 1800, endFreq: 620, noise: 0.55, duration: 0.11, ring: 2400 })
  }),
  "obsidian-brass": Object.freeze({
    name: "Obsidian & Brass",
    trail: Object.freeze({ core: "#ffe2a1", glow: "#c8923a", edge: "#1a1410", width: 1.15, style: "brass", particles: "shard" }),
    sfx: Object.freeze({ wave: "sawtooth", baseFreq: 980, endFreq: 240, noise: 0.3, duration: 0.16, ring: 1320 })
  }),
  "solar-flare": Object.freeze({
    name: "Solar Flare",
    trail: Object.freeze({ core: "#fff4c2", glow: "#ff8a2a", edge: "#ff4d1c", width: 1.25, style: "flare", particles: "ember" }),
    sfx: Object.freeze({ wave: "square", baseFreq: 1400, endFreq: 380, noise: 0.75, duration: 0.14, ring: 880 })
  }),
  "cryo-prism": Object.freeze({
    name: "Cryo Prism",
    trail: Object.freeze({ core: "#ffffff", glow: "#7fe3ff", edge: "#b9a6ff", width: 1.1, style: "prism", particles: "crystal" }),
    sfx: Object.freeze({ wave: "sine", baseFreq: 2600, endFreq: 1500, noise: 0.2, duration: 0.18, ring: 3520 })
  })
});

export const THEME_PALETTES = Object.freeze({
  "standard-steel": Object.freeze({ bg0: "#0e1419", bg1: "#172129", ink: "#dfe8ee", accent: "#8fd3e8", line: "#2b3a45" }),
  "obsidian-brass": Object.freeze({ bg0: "#0d0b09", bg1: "#1b1611", ink: "#f1e3c6", accent: "#d2a24c", line: "#3a2f22" }),
  "solar-flare": Object.freeze({ bg0: "#160d0a", bg1: "#26140d", ink: "#ffe9d2", accent: "#ff9a3c", line: "#4a2a1c" }),
  "cryo-prism": Object.freeze({ bg0: "#0a1018", bg1: "#101c2b", ink: "#e6f6ff", accent: "#7fe3ff", line: "#23384d" })
});

/** Returns the gameplay stats for a cosmetic pack. Always the same frozen object. */
export function gameplayStatsFor(_packId) {
  return GAMEPLAY_STATS;
}

export function cosmeticFor(packId) {
  return COSMETICS[packId] || COSMETICS["standard-steel"];
}

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const CAMPAIGN = Object.freeze([
  Object.freeze({ id: 1, name: "First Cut", sub: "Learn the draw", seconds: 30, interval: 1.35, mines: 0.0, burst: 1, speed: 0.95, star2: 150, star3: 230 }),
  Object.freeze({ id: 2, name: "Lantern Rise", sub: "Crimson mines appear", seconds: 34, interval: 1.15, mines: 0.1, burst: 1, speed: 1.0, star2: 190, star3: 290 }),
  Object.freeze({ id: 3, name: "Crosswind", sub: "Twin launches", seconds: 36, interval: 1.05, mines: 0.14, burst: 2, speed: 1.06, star2: 300, star3: 440 }),
  Object.freeze({ id: 4, name: "Twin Volley", sub: "Combo windows", seconds: 38, interval: 0.95, mines: 0.16, burst: 2, speed: 1.12, star2: 340, star3: 500 }),
  Object.freeze({ id: 5, name: "Crimson Watch", sub: "Minefield volleys", seconds: 40, interval: 0.9, mines: 0.24, burst: 3, speed: 1.16, star2: 420, star3: 620 }),
  Object.freeze({ id: 6, name: "Spire Apex", sub: "Master trial", seconds: 44, interval: 0.82, mines: 0.22, burst: 3, speed: 1.22, star2: 520, star3: 760 })
]);

export function getCampaignTrial(id) {
  const n = Math.floor(Number(id) || 0);
  return CAMPAIGN.find((c) => c.id === n) || null;
}

function launchSpec(rng, t, kind, speed, groupX) {
  const x = groupX !== undefined ? Math.min(0.9, Math.max(0.1, groupX + (rng() - 0.5) * 0.16)) : 0.14 + rng() * 0.72;
  const apex = 0.2 + rng() * 0.22; // apex height (smaller y = higher)
  const rise = 1.08 - apex;
  const vy = -Math.sqrt(2 * GAMEPLAY_STATS.gravity * rise) * speed;
  const flightUp = -vy / GAMEPLAY_STATS.gravity;
  const targetX = 0.2 + rng() * 0.6;
  const vx = ((targetX - x) / Math.max(0.4, flightUp)) * 0.55;
  const hue = Math.floor(rng() * 4);
  return { t: Math.round(t * 1000) / 1000, kind, x: round4(x), vx: round4(vx), vy: round4(vy), hue };
}

function round4(v) { return Math.round(v * 10000) / 10000; }

function buildSchedule(rng, { seconds, interval, mines, burst, speed }, { endless = false } = {}) {
  const out = [];
  let t = 1.0;
  let wave = 0;
  const limit = endless ? 60 * 20 : seconds - 2.2;
  while (t < limit) {
    let iv = interval;
    let mineChance = mines;
    let b = burst;
    if (endless) {
      wave = Math.floor(t / GAMEPLAY_STATS.endlessWaveSeconds);
      iv = Math.max(0.55, 1.25 - wave * 0.07);
      mineChance = Math.min(0.3, 0.04 + wave * 0.03);
      b = Math.min(4, 1 + Math.floor(wave / 2));
    }
    const count = b === 1 ? 1 : 1 + Math.floor(rng() * b);
    const groupX = count > 1 ? 0.22 + rng() * 0.56 : undefined;
    let minesInBurst = 0;
    for (let i = 0; i < count; i++) {
      let kind = "core";
      if (t > 3 && rng() < mineChance && (count === 1 || minesInBurst < count - 1)) {
        if (!(count === 1 && mineChance === 0)) {
          kind = "mine";
          minesInBurst++;
        }
      }
      if (count === 1 && kind === "mine" && rng() < 0.35) kind = "core";
      out.push(launchSpec(rng, t + i * 0.06, kind, endless ? 1 + Math.min(0.25, wave * 0.025) : speed, groupX));
    }
    // guarantee at least one core per burst
    const slice = out.slice(out.length - count);
    if (slice.every((s) => s.kind === "mine")) slice[0].kind = "core";
    if (count === 1 && mines > 0 && t > 3 && out[out.length - 1].kind === "core" && !out.some((s) => s.kind === "mine") && t > limit * 0.45) {
      out[out.length - 1].kind = "mine"; // guarantee the promised mines show up in single-launch trials
    }
    t += iv * (0.85 + rng() * 0.3) + (count - 1) * 0.05;
  }
  return out;
}

export function resolveConfig({ mode = "campaign", trialId = 1, date, seed } = {}) {
  const m = mode === "daily" || mode === "endless" ? mode : "campaign";
  if (m === "daily") {
    const d = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : utcDateKey();
    return {
      mode: m, date: d, key: "daily:" + d, name: "Daily Cut " + d,
      seedStr: "spireslash-daily::" + d,
      params: { seconds: GAMEPLAY_STATS.dailySeconds, interval: 0.95, mines: 0.16, burst: 3, speed: 1.1 },
      star1: 200, star2: 420, star3: 640
    };
  }
  if (m === "endless") {
    const s = typeof seed === "string" && seed.length > 0 && seed.length <= 40 ? seed : "dojo";
    return {
      mode: m, seed: s, key: "endless:" + s, name: "Endless Dojo",
      seedStr: "spireslash-endless::" + s,
      params: { seconds: 0, interval: 1.25, mines: 0.04, burst: 1, speed: 1 },
      star1: 150, star2: 400, star3: 800
    };
  }
  const trial = getCampaignTrial(trialId) || CAMPAIGN[0];
  return {
    mode: "campaign", trialId: trial.id, key: "trial:" + trial.id, name: trial.name,
    seedStr: "spireslash-trial::" + trial.id,
    params: { seconds: trial.seconds, interval: trial.interval, mines: trial.mines, burst: trial.burst, speed: trial.speed },
    star1: 1, star2: trial.star2, star3: trial.star3
  };
}

export function buildRunSchedule(cfg) {
  const rng = mulberry32(hashString(cfg.seedStr));
  return buildSchedule(rng, cfg.params, { endless: cfg.mode === "endless" });
}

export function createRun(options = {}) {
  const cfg = resolveConfig(options);
  return {
    cfg,
    schedule: buildRunSchedule(cfg),
    nextSpawn: 0,
    tick: 0,
    time: 0,
    objects: [],
    nextId: 1,
    score: 0,
    lives: GAMEPLAY_STATS.lives,
    sliced: 0,
    precision: 0,
    missed: 0,
    minesHit: 0,
    bestCombo: 0,
    comboCount: 0,
    stroke: null,
    status: "playing",
    failReason: null,
    events: []
  };
}

function spawnDue(run) {
  while (run.nextSpawn < run.schedule.length && run.schedule[run.nextSpawn].t <= run.time + 1e-9) {
    const s = run.schedule[run.nextSpawn++];
    const S = GAMEPLAY_STATS;
    run.objects.push({
      id: run.nextId++, kind: s.kind, x: s.x, y: 1.08, vx: s.vx, vy: s.vy,
      r: s.kind === "mine" ? S.mineRadius : S.coreRadius, hue: s.hue,
      sliced: false, gone: false, born: run.time, sliceAngle: 0
    });
  }
}

export function segmentHitsCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t, py = ay + dy * t;
  return Math.hypot(cx - px, cy - py) <= r;
}

export function pointLineDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return Math.hypot(px - ax, py - ay);
  return Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
}

function applySegment(run, ax, ay, bx, by) {
  if (run.status !== "playing") return [];
  if (Math.hypot(bx - ax, by - ay) < GAMEPLAY_STATS.minSwipe) return [];
  const hits = [];
  // mines first: any mine touched detonates
  for (const o of run.objects) {
    if (o.kind === "mine" && !o.gone && segmentHitsCircle(ax, ay, bx, by, o.x, o.y, o.r)) {
      o.gone = true;
      run.minesHit++;
      run.status = "failed";
      run.failReason = "mine";
      run.events.push({ type: "mine", id: o.id, x: o.x, y: o.y });
      return hits;
    }
  }
  for (const o of run.objects) {
    if (o.kind !== "core" || o.sliced || o.gone) continue;
    if (!segmentHitsCircle(ax, ay, bx, by, o.x, o.y, o.r)) continue;
    o.sliced = true;
    o.gone = true;
    o.sliceAngle = Math.atan2(by - ay, bx - ax);
    const precise = pointLineDistance(o.x, o.y, ax, ay, bx, by) <= o.r * GAMEPLAY_STATS.precisionBand;
    let pts = GAMEPLAY_STATS.coreScore + (precise ? GAMEPLAY_STATS.precisionBonus : 0);
    run.sliced++;
    if (precise) run.precision++;
    if (run.stroke) run.stroke.hits++;
    run.score += pts;
    hits.push({ id: o.id, precise, x: o.x, y: o.y });
    run.events.push({ type: "slice", id: o.id, precise, x: o.x, y: o.y, angle: o.sliceAngle, hue: o.hue });
  }
  return hits;
}

export function beginStroke(run, x, y) {
  if (run.status !== "playing") return;
  run.stroke = { x, y, hits: 0 };
}

export function moveStroke(run, x, y) {
  if (!run.stroke || run.status !== "playing") return [];
  const hits = applySegment(run, run.stroke.x, run.stroke.y, x, y);
  run.stroke.x = x;
  run.stroke.y = y;
  return hits;
}

export function endStroke(run) {
  if (!run.stroke) return 0;
  const n = run.stroke.hits;
  run.stroke = null;
  if (n >= 2 && run.status === "playing") {
    const bonus = (n - 1) * GAMEPLAY_STATS.comboBonusPerExtra;
    run.score += bonus;
    run.comboCount++;
    run.bestCombo = Math.max(run.bestCombo, n);
    run.events.push({ type: "combo", n, bonus });
    return bonus;
  }
  run.bestCombo = Math.max(run.bestCombo, n);
  return 0;
}

function finishCheck(run) {
  if (run.status !== "playing") return;
  if (run.lives <= 0) {
    run.status = "failed";
    run.failReason = "drops";
    return;
  }
  if (run.cfg.mode === "endless") return;
  const allSpawned = run.nextSpawn >= run.schedule.length;
  const anyLive = run.objects.some((o) => !o.gone);
  if ((allSpawned && !anyLive && run.time > 1) || run.time >= run.cfg.params.seconds + 6) {
    run.status = "cleared";
  }
}

/** Advance one fixed tick. */
export function stepTick(run) {
  if (run.status !== "playing") return;
  run.tick++;
  run.time = run.tick * DT;
  spawnDue(run);
  for (const o of run.objects) {
    if (o.gone) continue;
    o.vy += GAMEPLAY_STATS.gravity * DT;
    o.x += o.vx * DT;
    o.y += o.vy * DT;
    if (o.x < o.r * 0.5) { o.x = o.r * 0.5; o.vx = Math.abs(o.vx); }
    if (o.x > 1 - o.r * 0.5) { o.x = 1 - o.r * 0.5; o.vx = -Math.abs(o.vx); }
    if (o.vy > 0 && o.y - o.r > 1.06) {
      o.gone = true;
      if (o.kind === "core" && !o.sliced) {
        run.missed++;
        run.lives--;
        run.events.push({ type: "miss", id: o.id });
      }
    }
  }
  if (run.objects.length > 60) run.objects = run.objects.filter((o) => !o.gone);
  finishCheck(run);
}

export function starsFor(run) {
  if (run.cfg.mode === "endless") {
    if (run.score >= run.cfg.star3) return 3;
    if (run.score >= run.cfg.star2) return 2;
    if (run.score >= run.cfg.star1) return 1;
    return 0;
  }
  if (run.status !== "cleared") return 0;
  if (run.score >= run.cfg.star3) return 3;
  if (run.score >= run.cfg.star2) return 2;
  return 1;
}

export function shardsFor(run) {
  return Math.max(0, Math.floor(run.score / 25)) + starsFor(run) * 4;
}

export function summarize(run) {
  return {
    mode: run.cfg.mode,
    key: run.cfg.key,
    name: run.cfg.name,
    status: run.status,
    failReason: run.failReason,
    score: run.score,
    stars: starsFor(run),
    lives: Math.max(0, run.lives),
    sliced: run.sliced,
    precision: run.precision,
    missed: run.missed,
    minesHit: run.minesHit,
    bestCombo: run.bestCombo,
    combos: run.comboCount,
    shards: shardsFor(run),
    time: Math.round(run.time * 100) / 100,
    ticks: run.tick
  };
}

/**
 * Replay a recorded input log. inputs: [{ t: tick, k: "d"|"m"|"u", x, y }] sorted by tick.
 */
export function replayInputs(options, inputs, maxTicks = 60 * 60 * 20) {
  const run = createRun(options);
  const list = Array.isArray(inputs) ? inputs : [];
  let i = 0;
  while (run.status === "playing" && run.tick < maxTicks) {
    while (i < list.length && list[i].t <= run.tick) {
      const e = list[i++];
      if (e.k === "d") beginStroke(run, e.x, e.y);
      else if (e.k === "m") moveStroke(run, e.x, e.y);
      else if (e.k === "u") endStroke(run);
    }
    stepTick(run);
  }
  return run;
}

function segHitsAnyMine(run, ax, ay, bx, by, margin) {
  for (const o of run.objects) {
    if (o.kind !== "mine" || o.gone) continue;
    if (segmentHitsCircle(ax, ay, bx, by, o.x, o.y, o.r + margin)) return true;
  }
  return false;
}

/**
 * Expert bot: produces an input log. Slashes cores near their apex through the center,
 * chaining neighbours in one stroke when safe, never crossing a crimson mine.
 */
export function botInputs(options, { maxTicks = 60 * 90, reaction = 0 } = {}) {
  const run = createRun(options);
  const inputs = [];
  const planned = new Set();
  while (run.status === "playing" && run.tick < maxTicks) {
    const cores = run.objects.filter((o) => o.kind === "core" && !o.sliced && !o.gone && !planned.has(o.id) && o.y > 0.04 && o.y < 0.97 && o.vy > -0.22 + reaction);
    if (cores.length) {
      // most urgent first: cores already falling and lowest on screen
      cores.sort((a, b) => (b.vy > 0 ? 1 : 0) - (a.vy > 0 ? 1 : 0) || b.y - a.y);
      const c = cores[0];
      // try horizontal slash through center, extended to chain nearby cores
      const near = run.objects.filter((o) => o.kind === "core" && !o.sliced && !o.gone && o.id !== c.id && Math.abs(o.y - c.y) < 0.05 && Math.abs(o.x - c.x) < 0.36);
      const xs = [c.x, ...near.map((o) => o.x)];
      const candidates = [];
      if (near.length) candidates.push([Math.min(...xs) - c.r * 1.3, c.y, Math.max(...xs) + c.r * 1.3, c.y, [c, ...near]]);
      candidates.push([c.x - c.r * 1.4, c.y, c.x + c.r * 1.4, c.y, [c]]);
      candidates.push([c.x, c.y - c.r * 1.4, c.x, c.y + c.r * 1.4, [c]]);
      candidates.push([c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r, [c]]);
      let chosen = null;
      for (const cand of candidates) {
        if (!segHitsAnyMine(run, cand[0], cand[1], cand[2], cand[3], 0.03)) { chosen = cand; break; }
      }
      if (chosen) {
        const [ax, ay, bx, by, group] = chosen;
        inputs.push({ t: run.tick, k: "d", x: ax, y: ay });
        beginStroke(run, ax, ay);
        inputs.push({ t: run.tick, k: "m", x: bx, y: by });
        moveStroke(run, bx, by);
        inputs.push({ t: run.tick, k: "u", x: bx, y: by });
        endStroke(run);
        for (const g of group) planned.add(g.id);
      }
    }
    stepTick(run);
  }
  return { inputs, run };
}

export function buildShareCard(summary, { date, streak = 0 } = {}) {
  const stars = "★".repeat(summary.stars) + "☆".repeat(3 - summary.stars);
  const label = summary.mode === "daily" ? "Daily Cut " + (date || "") : summary.mode === "endless" ? "Endless Dojo" : summary.name;
  const rows = [];
  const cells = Math.min(20, summary.sliced);
  let row = "";
  for (let i = 0; i < cells; i++) {
    row += i < summary.precision ? "◈" : "◇";
    if (row.length === 10) { rows.push(row); row = ""; }
  }
  if (row) rows.push(row);
  const lines = [
    "SpireSlash " + label.trim(),
    stars + " | SCORE " + summary.score + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "PRECISION " + summary.precision + "/" + summary.sliced + " | BEST COMBO x" + summary.bestCombo
  ];
  return lines.join("\n");
}
