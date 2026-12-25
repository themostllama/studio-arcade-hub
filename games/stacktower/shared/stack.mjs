// StackTower — deterministic one-tap precision beam-stacker engine (isomorphic: Node + browser).
// Coordinates are world units; the playfield is WORLD_W wide. y grows upward in floors.

export const WORLD_W = 360;
export const BASE_W = 176;
export const FLOOR_H = 24;
export const PERFECT_TOL = 3.0;
export const WIDEN_STEP = 16;
export const PERFECT_STREAK_FOR_WIDEN = 3;
export const FIXED_DT = 1 / 120;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function addDaysUtc(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dailySeed(dateStr) {
  return hashString("stacktower-daily-" + dateStr);
}

// 6-building Architectural Campaign. Each building has its own silhouette language,
// wind profile, crane speed and target floor count.
export const BUILDINGS = [
  { id: 1, name: "Harbor Loft", style: "loft", brief: "Low-rise brick-and-steel conversion on the quay. Gentle harbor breeze.", target: 10, speed: 120, windBase: 3, windGrowth: 0.15, windFreq: 1.1, gust: 0.2 },
  { id: 2, name: "Foundry Annex", style: "foundry", brief: "Riveted industrial annex. Crane speeds up and the crosswind picks up.", target: 14, speed: 140, windBase: 5, windGrowth: 0.25, windFreq: 1.3, gust: 0.3 },
  { id: 3, name: "Glass Atrium", style: "atrium", brief: "Curtain-wall atrium tower. Swaying girders swing wider at height.", target: 18, speed: 158, windBase: 7, windGrowth: 0.35, windFreq: 1.5, gust: 0.35 },
  { id: 4, name: "Sunset Spire", style: "spire", brief: "Slender residential spire. Fast crane, steady golden-hour wind.", target: 22, speed: 176, windBase: 9, windGrowth: 0.45, windFreq: 1.7, gust: 0.4 },
  { id: 5, name: "Cantilever Court", style: "cantilever", brief: "Stacked cantilevered slabs. Gusts arrive in pulses.", target: 26, speed: 192, windBase: 11, windGrowth: 0.5, windFreq: 1.9, gust: 0.55 },
  { id: 6, name: "Crown Observatory", style: "crown", brief: "The crown of the skyline. Storm-grade wind and a racing crane.", target: 32, speed: 210, windBase: 13, windGrowth: 0.6, windFreq: 2.1, gust: 0.65 }
];

export function getBuilding(id) {
  const n = Number(id);
  return BUILDINGS.find((b) => b.id === n) || null;
}

export function getDailyTower(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const seed = dailySeed(date);
  const rng = mulberry32(seed);
  const styles = ["loft", "foundry", "atrium", "spire", "cantilever", "crown"];
  const target = 16 + Math.floor(rng() * 9); // 16..24
  return {
    date,
    seed,
    id: "daily",
    name: "Daily Tower",
    style: styles[Math.floor(rng() * styles.length)],
    brief: "One UTC seed per day. Same wind, same crane rhythm for everyone.",
    target,
    speed: 150 + Math.floor(rng() * 40),
    windBase: 6 + Math.floor(rng() * 6),
    windGrowth: 0.3 + rng() * 0.25,
    windFreq: 1.3 + rng() * 0.7,
    gust: 0.3 + rng() * 0.3,
    phase: rng() * Math.PI * 2
  };
}

export function getEndlessSpec(seed = "skyline") {
  const s = typeof seed === "number" ? seed >>> 0 : hashString("stacktower-endless-" + seed);
  const rng = mulberry32(s);
  return {
    id: "endless",
    name: "Endless Skyline",
    style: "spire",
    brief: "No target. The crane accelerates and the wind climbs with every floor.",
    target: 0,
    seed: s,
    speed: 130,
    windBase: 4,
    windGrowth: 0.4,
    windFreq: 1.4,
    gust: 0.45,
    phase: rng() * Math.PI * 2
  };
}

function specFor(mode, opts) {
  if (mode === "campaign") {
    const b = getBuilding(opts.buildingId || 1) || BUILDINGS[0];
    return { ...b, phase: (b.id * 1.37) % (Math.PI * 2), seed: hashString("stacktower-b" + b.id) };
  }
  if (mode === "daily") return getDailyTower(opts.date);
  return getEndlessSpec(opts.seed);
}

export function createGame(mode = "campaign", opts = {}) {
  const spec = specFor(mode, opts);
  const baseX = (WORLD_W - BASE_W) / 2;
  const game = {
    mode,
    spec,
    tick: 0,
    t: 0,
    floors: [{ x: baseX, w: BASE_W, kind: "foundation", perfect: false }],
    mover: null,
    debris: [],
    status: "playing",
    score: 0,
    perfects: 0,
    perfectStreak: 0,
    bestPerfectStreak: 0,
    widens: 0,
    slices: 0,
    height: 0,
    target: spec.target || 0,
    lastEvent: null,
    events: [],
    drops: []
  };
  spawnMover(game);
  return game;
}

export function startCampaign(buildingId = 1) { return createGame("campaign", { buildingId }); }
export function startDaily(date) { return createGame("daily", { date }); }
export function startEndless(seed) { return createGame("endless", { seed }); }

function spawnMover(game) {
  const top = game.floors[game.floors.length - 1];
  const fromLeft = game.floors.length % 2 === 1;
  game.mover = {
    w: top.w,
    dir: fromLeft ? 1 : -1,
    x: fromLeft ? 0 : WORLD_W - top.w,
    fromLeft
  };
}

export function craneSpeed(game) {
  const h = game.height;
  if (game.mode === "endless") return Math.min(300, game.spec.speed + h * 3.2);
  return Math.min(280, game.spec.speed + h * 1.4);
}

// Wind-sway: the suspended girder swings on its cable. Amplitude grows with height.
export function windAmplitude(game) {
  const h = game.height;
  const s = game.spec;
  return Math.min(34, s.windBase + h * s.windGrowth);
}

export function windSway(game, t = game.t) {
  const s = game.spec;
  const amp = windAmplitude(game);
  const ph = s.phase || 0;
  const swing = Math.sin(t * s.windFreq * Math.PI * 0.9 + ph);
  const gust = Math.sin(t * s.windFreq * 2.37 + ph * 1.7) * (s.gust || 0);
  return amp * (swing * (1 - (s.gust || 0) * 0.5) + gust * 0.5);
}

export function windStrength(game, t = game.t) {
  // signed -1..1 for the wind indicator
  const amp = Math.max(1, windAmplitude(game));
  return Math.max(-1, Math.min(1, windSway(game, t) / amp));
}

// Advance the sliding girder by dt using a ping-pong rail, then add wind sway.
export function stepGame(game, dt = FIXED_DT) {
  if (game.status !== "playing" || !game.mover) {
    game.t += dt;
    updateDebris(game, dt);
    return game;
  }
  game.tick += 1;
  game.t += dt;
  const m = game.mover;
  const maxX = WORLD_W - m.w;
  m.x += m.dir * craneSpeed(game) * dt;
  if (m.x > maxX) { m.x = maxX - (m.x - maxX); m.dir = -1; }
  if (m.x < 0) { m.x = -m.x; m.dir = 1; }
  if (m.x > maxX) m.x = maxX;
  if (m.x < 0) m.x = 0;
  updateDebris(game, dt);
  return game;
}

function updateDebris(game, dt) {
  for (const d of game.debris) {
    d.vy += 900 * dt;
    d.y += d.vy * dt;
    d.x += d.vx * dt;
    d.rot += d.vr * dt;
    d.life -= dt;
  }
  game.debris = game.debris.filter((d) => d.life > 0);
}

// Current rendered x of the moving girder (rail position + wind sway), clamped to world.
export function moverX(game) {
  if (!game.mover) return 0;
  const m = game.mover;
  const maxX = WORLD_W - m.w;
  return Math.max(0, Math.min(maxX, m.x + windSway(game)));
}

function pushEvent(game, ev) {
  game.lastEvent = ev;
  game.events.push(ev);
  if (game.events.length > 40) game.events.shift();
}

export function dropGirder(game) {
  if (game.status !== "playing" || !game.mover) return { ok: false, reason: game.status };
  const top = game.floors[game.floors.length - 1];
  const m = game.mover;
  const x = moverX(game);
  const floorIndex = game.floors.length; // 1-based floor being placed
  game.drops.push(game.tick);

  const offset = x - top.x;
  const left = Math.max(x, top.x);
  const right = Math.min(x + m.w, top.x + top.w);
  const overlap = right - left;

  if (overlap <= 0.5) {
    game.debris.push({ x, y: 0, w: m.w, vy: 40, vx: offset < 0 ? -30 : 30, rot: 0, vr: offset < 0 ? -2 : 2, life: 2.2, floor: floorIndex });
    game.status = "lost";
    game.mover = null;
    const ev = { type: "miss", floor: floorIndex };
    pushEvent(game, ev);
    return { ok: true, ...ev };
  }

  let result;
  if (Math.abs(offset) <= PERFECT_TOL) {
    // Perfect: snap flush, keep full width.
    game.perfects += 1;
    game.perfectStreak += 1;
    game.bestPerfectStreak = Math.max(game.bestPerfectStreak, game.perfectStreak);
    let placed = { x: top.x, w: top.w, kind: "perfect", perfect: true };
    let widened = 0;
    if (game.perfectStreak >= PERFECT_STREAK_FOR_WIDEN && top.w < BASE_W - 0.01) {
      const room = BASE_W - top.w;
      widened = Math.min(WIDEN_STEP, room);
      let nx = top.x - widened / 2;
      nx = Math.max(0, Math.min(WORLD_W - (top.w + widened), nx));
      placed = { x: nx, w: top.w + widened, kind: "widened", perfect: true };
      game.widens += 1;
    }
    game.floors.push(placed);
    game.score += 100 + 50 * game.perfectStreak + (widened > 0 ? 120 : 0);
    result = { type: widened > 0 ? "widen" : "perfect", floor: floorIndex, streak: game.perfectStreak, widened };
  } else {
    game.perfectStreak = 0;
    game.slices += 1;
    const cutLeft = x < top.x;
    const debrisW = m.w - overlap;
    const debrisX = cutLeft ? x : right;
    game.debris.push({
      x: debrisX, y: 0, w: debrisW, vy: 20,
      vx: cutLeft ? -40 : 40, rot: 0, vr: cutLeft ? -2.4 : 2.4, life: 2.2, floor: floorIndex
    });
    game.floors.push({ x: left, w: overlap, kind: "sliced", perfect: false });
    const accuracy = overlap / m.w;
    game.score += Math.round(40 + 60 * accuracy);
    result = { type: "slice", floor: floorIndex, cut: debrisW, side: cutLeft ? "left" : "right", debrisX };
  }

  game.height = game.floors.length - 1;
  game.mover = null;

  if (game.target > 0 && game.height >= game.target) {
    game.status = "won";
    pushEvent(game, result);
    return { ok: true, ...result, finished: true };
  }
  spawnMover(game);
  pushEvent(game, result);
  return { ok: true, ...result };
}

export function starsFor(game) {
  if (game.status !== "won") return 0;
  const ratio = game.height ? game.perfects / game.height : 0;
  if (ratio >= 0.7) return 3;
  if (ratio >= 0.4) return 2;
  return 1;
}

export function dailyStars(game) {
  if (game.mode !== "daily") return 0;
  if (game.status === "won") return starsFor(game);
  return game.target && game.height >= Math.ceil(game.target / 2) ? 1 : 0;
}

export function buildShareCard(game, dateStr) {
  const date = dateStr || (game.spec && game.spec.date) || utcDateKey();
  const rows = [];
  const floors = game.floors.slice(1);
  const glyphs = floors.map((f) => (f.kind === "widened" ? "🟨" : f.perfect ? "🟧" : "⬜"));
  for (let i = glyphs.length; i > 0; i -= 8) rows.unshift(glyphs.slice(Math.max(0, i - 8), i).join(""));
  const stars = dailyStars(game);
  return [
    "STACKTOWER DAILY " + date,
    "FLOORS " + game.height + "/" + game.target + " · SCORE " + game.score,
    "PERFECT " + game.perfects + " · BEST STREAK " + game.bestPerfectStreak,
    "★".repeat(stars) + "☆".repeat(3 - stars),
    ...rows
  ].join("\n");
}

// Timing bot: scans forward tick by tick and drops at the first tick where the
// suspended girder is within perfect tolerance of the top floor.
export function botPerfectDrop(game, maxTicks = 2400) {
  for (let i = 0; i < maxTicks; i++) {
    const top = game.floors[game.floors.length - 1];
    if (Math.abs(moverX(game) - top.x) <= PERFECT_TOL * 0.6) return dropGirder(game);
    stepGame(game, FIXED_DT);
  }
  return dropGirder(game);
}

export function stateChecksum(game) {
  const parts = [game.status, game.score, game.height, game.perfectStreak, game.tick];
  for (const f of game.floors) parts.push(f.x.toFixed(3), f.w.toFixed(3));
  if (game.mover) parts.push(game.mover.x.toFixed(3));
  return hashString(parts.join("|")).toString(16);
}
