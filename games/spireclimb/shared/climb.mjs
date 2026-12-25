// SpireClimb — deterministic wall-jump tower climber simulation + SpireLocker vault.
// Isomorphic: runs in Node tests and in the browser (served at /shared/climb.mjs).
// PRNG matches ForgeKit core (FNV-1a + mulberry32), inlined so the module is portable under /shared/.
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
function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

export const GAME_ID = "spireclimb";
export const DT = 1 / 120;

// Physics. Cosmetics NEVER touch these values.
export const PHYSICS = Object.freeze({
  shaftW: 300,
  playerR: 13,
  gravity: 1500,
  jumpVy: 720,
  jumpVx: 430,
  slide: 64,
  sawR: 17,
  shardR: 11,
  pickupPad: 6,
  viewH: 640,
  fallMargin: 40,
  startY: 70
});

export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = Object.freeze([
  { id: "standard-steel", name: "Standard Steel", price: 0, priceLabel: "FREE", blurb: "Brushed foundry steel climber, chalk-white kick trail." },
  { id: "obsidian-brass", name: "Obsidian & Brass", price: 1.99, priceLabel: "$1.99", blurb: "Black glass shell with riveted brass banding and a brass ribbon trail." },
  { id: "solar-flare", name: "Solar Flare", price: 2.99, priceLabel: "$2.99", blurb: "Sun-baked copper climber trailing ember sparks." },
  { id: "cryo-prism", name: "Cryo Prism", price: 2.99, priceLabel: "$2.99", blurb: "Glacial prism climber with a faceted ice-shard trail." },
  { id: "spire-all-access", name: "Spire All-Access Pass", price: 7.99, priceLabel: "$7.99", blurb: "Unlocks every SpireLocker cosmetic in all ten Spire games." }
]);

export const COSMETIC_IDS = Object.freeze(["standard-steel", "obsidian-brass", "solar-flare", "cryo-prism"]);

// Purely visual palettes. No gameplay numbers live here.
export const COSMETICS = Object.freeze({
  "standard-steel": { body: "#b9c0c4", trim: "#5d666b", visor: "#e8f1f2", accent: "#d8dee1", trail: "chalk", trailColor: "#f2f0e6", badge: "STEEL" },
  "obsidian-brass": { body: "#1b1a1d", trim: "#c9973f", visor: "#f0c86a", accent: "#e2b45a", trail: "ribbon", trailColor: "#d9a441", badge: "BRASS" },
  "solar-flare": { body: "#c4551f", trim: "#ffb347", visor: "#fff1c2", accent: "#ff7a2f", trail: "ember", trailColor: "#ff9a3c", badge: "SOLAR" },
  "cryo-prism": { body: "#8fd3e8", trim: "#e6fbff", visor: "#1d4e6b", accent: "#b8f0ff", trail: "prism", trailColor: "#a6ecff", badge: "CRYO" }
});

export const TOWERS = Object.freeze([
  { id: 1, name: "Foundry Gate", brief: "Learn the kick. Wide safe landings, a few lazy saws.", goal: 1500, sawChance: 0.45, sawLen: [60, 100], floats: 0, shards: 9 },
  { id: 2, name: "Bell Shaft", brief: "Saws creep closer together. Keep the rhythm.", goal: 1900, sawChance: 0.6, sawLen: [70, 120], floats: 1, shards: 11 },
  { id: 3, name: "Gear Loft", brief: "Floating gear-saws drift in the shaft.", goal: 2300, sawChance: 0.7, sawLen: [80, 140], floats: 3, shards: 13 },
  { id: 4, name: "Wind Gallery", brief: "Longer wall saws force tighter kicks.", goal: 2700, sawChance: 0.8, sawLen: [90, 160], floats: 4, shards: 15 },
  { id: 5, name: "Needle Walk", brief: "Dense saws on both walls.", goal: 3100, sawChance: 0.88, sawLen: [100, 180], floats: 5, shards: 17 },
  { id: 6, name: "Crown Spire", brief: "The summit. Everything the tower can throw.", goal: 3600, sawChance: 0.95, sawLen: [110, 200], floats: 7, shards: 20 }
]);

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function addDaysUtc(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function lerp(a, b, t) { return a + (b - a) * t; }

// Flight time to cross the shaft on a kick.
export function crossTime() {
  const p = PHYSICS;
  return (p.shaftW - 2 * p.playerR) / p.jumpVx;
}

// Generate a tower layout. Saws are placed with clearance from the
// immediate-kick rhythm landings, and the layout is verified by a bot.
function generateLayout(rng, spec, goal) {
  const p = PHYSICS;
  const wallSaws = [];
  const floats = [];
  const shards = [];
  const tCross = crossTime();
  const hopGain = p.jumpVy * tCross - 0.5 * p.gravity * tCross * tCross;

  // Rhythm landings of the "kick the instant you attach" climber.
  const landings = [];
  let ly = p.startY;
  let side = "left";
  while (ly < goal + 800) {
    landings.push({ side, y: ly });
    ly += hopGain;
    side = side === "left" ? "right" : "left";
  }

  // Wall saws sit in the gaps between rhythm landings on the same wall, so the
  // rhythm climber passes them in the air, but clinging too long slides into one
  // and a mistimed kick lands on one.
  const clear = 44;
  for (let i = 2; i < landings.length - 2; i++) {
    const l = landings[i];
    if (rng() > spec.sawChance) continue;
    const gapBottom = l.y + clear;
    const gapTop = l.y + 2 * hopGain - clear;
    const room = gapTop - gapBottom;
    if (room < 40) continue;
    const len = Math.min(room, lerp(spec.sawLen[0], spec.sawLen[1], rng()));
    const y0 = gapBottom + rng() * (room - len);
    wallSaws.push({ kind: "wall", side: l.side, y0: Math.round(y0), y1: Math.round(y0 + len) });
  }

  // Floating gear-saws hug the shaft edges between rhythm arcs.
  for (let i = 0; i < spec.floats; i++) {
    const li = 3 + Math.floor(rng() * Math.max(1, landings.length - 8));
    const fy = landings[li].y + hopGain * (0.35 + rng() * 0.3);
    const fx = rng() < 0.5 ? 52 + rng() * 26 : p.shaftW - 52 - rng() * 26;
    floats.push({ kind: "float", x: Math.round(fx), y: Math.round(fy), r: p.sawR, spin: rng() * 6.28 });
  }

  for (let i = 0; i < spec.shards; i++) {
    const sy = 240 + (i + 0.5) * ((goal - 200) / spec.shards) + (rng() - 0.5) * 60;
    const sx = 80 + rng() * (p.shaftW - 160);
    shards.push({ x: Math.round(sx), y: Math.round(sy), taken: false });
  }
  return { wallSaws, floats, shards, hopGain };
}

// Rhythm probe: kick the instant the climber attaches. Returns the hazard that killed it, if any.
function rhythmProbe(layout, goal) {
  const run = {
    mode: "probe", goal, ...layout,
    shards: layout.shards.map((x) => ({ ...x })),
    player: { x: PHYSICS.playerR, y: PHYSICS.startY, vx: 0, vy: -PHYSICS.slide, side: "left", attached: true },
    camBottom: 0, maxY: PHYSICS.startY, shardsGot: 0, kicks: 0, tick: 0, status: "playing", cause: null, trail: []
  };
  let t = 0;
  while (t++ < 400000 && run.status === "playing") {
    if (run.player.attached) kick(run);
    step(run);
    if (!Number.isFinite(goal) && run.player.y > layoutGoalOf(layout)) break;
  }
  if (run.status !== "dead") return null;
  const pl = run.player;
  if (run.cause === "gear-saw") {
    let best = -1, bd = Infinity;
    run.floats.forEach((f, i) => { const d = Math.hypot(f.x - pl.x, f.y - pl.y); if (d < bd) { bd = d; best = i; } });
    return { kind: "float", index: best };
  }
  const side = pl.side || (pl.x < PHYSICS.shaftW / 2 ? "left" : "right");
  let best = -1, bd = Infinity;
  run.wallSaws.forEach((w, i) => {
    if (w.side !== side) return;
    const d = pl.y < w.y0 ? w.y0 - pl.y : pl.y > w.y1 ? pl.y - w.y1 : 0;
    if (d < bd) { bd = d; best = i; }
  });
  if (best < 0) return { kind: "unknown" };
  return { kind: "wall", index: best };
}

function layoutGoalOf(layout) {
  return layout.probeTop || Infinity;
}

// Generate, then prune any hazard that kills the rhythm climber, and re-probe.
// The result is always clearable by steady alternating kicks.
function buildVerifiedLayout(seedStr, spec, layoutGoal) {
  const rng = mulberry32(hashString(seedStr));
  const layout = generateLayout(rng, spec, layoutGoal);
  layout.probeTop = layoutGoal + 400;
  const probeGoal = Number.isFinite(layoutGoal) && layoutGoal < 60000 ? layoutGoal : layoutGoal;
  for (let guard = 0; guard < 200; guard++) {
    const hit = rhythmProbe(layout, probeGoal);
    if (!hit || hit.kind === "unknown" || hit.index < 0) break;
    if (hit.kind === "float") layout.floats.splice(hit.index, 1);
    else layout.wallSaws.splice(hit.index, 1);
  }
  layout.verified = rhythmProbe(layout, probeGoal) === null;
  return layout;
}

export function createRun({ mode = "campaign", towerId = 1, date = utcDateKey(), seed = null } = {}) {
  let spec;
  let seedStr;
  let goal;
  if (mode === "campaign") {
    spec = TOWERS.find((t) => t.id === Number(towerId)) || TOWERS[0];
    seedStr = "spireclimb-tower-" + spec.id;
    goal = spec.goal;
  } else if (mode === "daily") {
    const ds = dailySeed(date, "spireclimb-daily");
    spec = { ...TOWERS[3], id: 0, name: "Daily Spire", sawChance: 0.75, sawLen: [90, 150], floats: 3, shards: 14 };
    seedStr = "spireclimb-daily-" + ds.seed;
    goal = 2400;
  } else {
    spec = { ...TOWERS[4], id: -1, name: "Endless Climb", shards: 400 };
    seedStr = seed || "spireclimb-endless-" + Math.floor(Math.random() * 1e9);
    goal = Infinity;
  }
  const layoutGoal = Number.isFinite(goal) ? goal : 60000;
  const layout = buildVerifiedLayout(seedStr, spec, layoutGoal);
  const p = PHYSICS;
  return {
    mode,
    towerId: spec.id,
    name: spec.name,
    date: mode === "daily" ? date : null,
    seed: seedStr,
    goal,
    ...layout,
    player: { x: p.playerR, y: p.startY, vx: 0, vy: -p.slide, side: "left", attached: true },
    camBottom: 0,
    maxY: p.startY,
    shardsGot: 0,
    kicks: 0,
    tick: 0,
    status: "ready",
    cause: null,
    trail: []
  };
}

function overlapsWallSaw(run, side, y) {
  const r = PHYSICS.playerR;
  for (const s of run.wallSaws) {
    if (s.side === side && y + r > s.y0 && y - r < s.y1) return true;
  }
  return false;
}

function overlapsFloat(run, x, y) {
  const r = PHYSICS.playerR + 0; // hitbox radius is the player radius
  for (const s of run.floats) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (dx * dx + dy * dy < (r + s.r - 4) * (r + s.r - 4)) return true;
  }
  return false;
}

function kill(run, cause) {
  run.status = "dead";
  run.cause = cause;
}

export function kick(run) {
  if (run.status === "won" || run.status === "dead") return false;
  if (run.status === "ready") run.status = "playing";
  const pl = run.player;
  if (!pl.attached) return false;
  pl.attached = false;
  pl.vx = pl.side === "left" ? PHYSICS.jumpVx : -PHYSICS.jumpVx;
  pl.vy = PHYSICS.jumpVy;
  pl.side = null;
  run.kicks++;
  return true;
}

export function step(run, dt = DT) {
  if (run.status !== "playing") return run;
  const p = PHYSICS;
  const pl = run.player;
  run.tick++;
  if (pl.attached) {
    pl.vy = -p.slide;
    pl.y += pl.vy * dt;
  } else {
    pl.vy -= p.gravity * dt;
    pl.x += pl.vx * dt;
    pl.y += pl.vy * dt;
    if (pl.x <= p.playerR && pl.vx < 0) {
      pl.x = p.playerR;
      pl.attached = true;
      pl.side = "left";
      pl.vx = 0;
    } else if (pl.x >= p.shaftW - p.playerR && pl.vx > 0) {
      pl.x = p.shaftW - p.playerR;
      pl.attached = true;
      pl.side = "right";
      pl.vx = 0;
    }
  }
  if (pl.y > run.maxY) run.maxY = pl.y;

  // Camera only rises. Keep the climber in the upper-middle of the view.
  const targetBottom = pl.y - p.viewH * 0.38;
  if (targetBottom > run.camBottom) run.camBottom = targetBottom;

  // Hazards
  if (pl.attached) {
    if (overlapsWallSaw(run, pl.side, pl.y)) kill(run, "wall-saw");
  } else {
    const nearLeft = pl.x - p.playerR < 10;
    const nearRight = p.shaftW - (pl.x + p.playerR) < 10;
    if (nearLeft && overlapsWallSaw(run, "left", pl.y)) kill(run, "wall-saw");
    if (nearRight && overlapsWallSaw(run, "right", pl.y)) kill(run, "wall-saw");
  }
  if (run.status === "playing" && overlapsFloat(run, pl.x, pl.y)) kill(run, "gear-saw");

  // Shards
  for (const s of run.shards) {
    if (s.taken) continue;
    const dx = pl.x - s.x;
    const dy = pl.y - s.y;
    const rr = p.playerR + p.shardR + p.pickupPad;
    if (dx * dx + dy * dy < rr * rr) {
      s.taken = true;
      run.shardsGot++;
    }
  }

  // Fall
  if (run.status === "playing" && pl.y < run.camBottom - p.fallMargin) kill(run, "fall");
  if (run.status === "playing" && pl.y < -20) kill(run, "fall");

  // Goal
  if (run.status === "playing" && Number.isFinite(run.goal) && pl.y >= run.goal) run.status = "won";

  run.trail.push({ x: pl.x, y: pl.y });
  if (run.trail.length > 26) run.trail.shift();
  return run;
}

export function heightMeters(run) {
  return Math.max(0, Math.floor((run.maxY - PHYSICS.startY) / 10));
}

export function scoreRun(run) {
  return heightMeters(run) * 10 + run.shardsGot * 25 + (run.status === "won" ? 250 : 0);
}

export function starsFor(run) {
  if (run.status !== "won") return run.maxY > PHYSICS.startY + 200 ? 0 : 0;
  const total = run.shards.length || 1;
  const ratio = run.shardsGot / total;
  if (ratio >= 0.7) return 3;
  if (ratio >= 0.35) return 2;
  return 1;
}

// Bot: kick on attach unless the landing spot or the arc would hit a saw.
// Tries a set of delays (in ticks) and picks the first safe one via lookahead.
function cloneRun(run) {
  return {
    ...run,
    wallSaws: run.wallSaws,
    floats: run.floats,
    shards: run.shards.map((s) => ({ ...s })),
    player: { ...run.player },
    trail: []
  };
}

function simulateUntilAttach(run, maxTicks = 600) {
  let t = 0;
  let left = false;
  while (t++ < maxTicks && run.status === "playing") {
    step(run);
    if (!run.player.attached) left = true;
    if (left && run.player.attached) break;
  }
  return run;
}

export function botDecide(run) {
  const pl = run.player;
  if (!pl.attached || run.status === "won" || run.status === "dead") return false;
  const delays = [0, 4, 8, 14, 20, 28, 38, 50, 64, 80];
  for (const d of delays) {
    const sim = cloneRun(run);
    if (sim.status === "ready") sim.status = "playing";
    for (let i = 0; i < d && sim.status === "playing"; i++) step(sim);
    if (sim.status !== "playing" || !sim.player.attached) continue;
    kick(sim);
    simulateUntilAttach(sim);
    if (sim.status === "dead") continue;
    // Look one hop further so the bot doesn't land somewhere it cannot leave.
    if (sim.status === "playing") {
      let ok = false;
      for (const d2 of [0, 6, 14, 26, 40]) {
        const s2 = cloneRun(sim);
        for (let i = 0; i < d2 && s2.status === "playing"; i++) step(s2);
        if (s2.status !== "playing" || !s2.player.attached) continue;
        kick(s2);
        simulateUntilAttach(s2);
        if (s2.status !== "dead") { ok = true; break; }
      }
      if (!ok) continue;
    }
    return d === 0;
  }
  return false;
}

export function botPlay(run, maxTicks = 120000) {
  if (run.status === "ready") run.status = "playing";
  let t = 0;
  while (t++ < maxTicks && run.status === "playing") {
    if (run.player.attached && botDecide(run)) kick(run);
    step(run);
  }
  return run;
}

export function verifyTower(id) {
  const run = createRun({ mode: "campaign", towerId: id });
  botPlay(run);
  return { id, status: run.status, height: heightMeters(run), goal: run.goal, shards: run.shardsGot, saws: run.wallSaws.length, floats: run.floats.length };
}

export function verifyDaily(days = 14, start = "2026-12-24") {
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDaysUtc(start, i);
    const a = createRun({ mode: "daily", date });
    const b = createRun({ mode: "daily", date });
    const deterministic = JSON.stringify(a.wallSaws) === JSON.stringify(b.wallSaws) && JSON.stringify(a.floats) === JSON.stringify(b.floats) && a.seed === b.seed;
    botPlay(a);
    out.push({ date, deterministic, status: a.status, seed: a.seed, height: heightMeters(a) });
  }
  return out;
}

export function buildShareCard(run, streak = 0) {
  const stars = starsFor(run);
  const starStr = "▲".repeat(stars) + "△".repeat(3 - stars);
  const head = run.mode === "daily" ? "SPIRECLIMB DAILY SPIRE " + run.date : "SPIRECLIMB " + String(run.name || "").toUpperCase();
  const h = heightMeters(run);
  const goalM = Number.isFinite(run.goal) ? Math.floor((run.goal - PHYSICS.startY) / 10) : null;
  const rows = [];
  const bands = 8;
  for (let i = bands - 1; i >= 0; i--) {
    const frac = (i + 1) / bands;
    const reached = Number.isFinite(run.goal) ? run.maxY / run.goal >= frac - 0.001 : h >= (i + 1) * 20;
    rows.push(reached ? "▮▮" : "▯▯");
  }
  return [
    head,
    starStr + " | " + h + "m" + (goalM ? " / " + goalM + "m" : "") + " | SHARDS " + run.shardsGot + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "SpireLocker · cosmetics only"
  ].join("\n");
}

// ---------------- SpireLocker ----------------

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

function validCosmetic(id) {
  return COSMETIC_IDS.includes(id) ? id : "standard-steel";
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const owned = Array.isArray(raw.owned) ? raw.owned.filter((x) => typeof x === "string") : [];
  if (!owned.includes("standard-steel")) owned.unshift("standard-steel");
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  const shards = Number.isFinite(Number(raw.shards)) ? Math.max(0, Math.floor(Number(raw.shards))) : 0;
  // Preserve unknown fields written by sibling Spire games.
  return { ...raw, shards, owned: [...new Set(owned)], equipped: { ...eq, theme: validCosmetic(eq.theme), trail: validCosmetic(eq.trail), badge: validCosmetic(eq.badge) } };
}

export function readLocker(storage) {
  try {
    const txt = storage && storage.getItem(LOCKER_KEY);
    return normalizeLocker(txt ? JSON.parse(txt) : null);
  } catch {
    return defaultLocker();
  }
}

export function writeLocker(storage, locker) {
  const norm = normalizeLocker(locker);
  try { storage.setItem(LOCKER_KEY, JSON.stringify(norm)); } catch { /* storage unavailable */ }
  return norm;
}

export function ownsPack(locker, id) {
  const l = normalizeLocker(locker);
  if (id === "standard-steel") return true;
  if (l.owned.includes("spire-all-access")) return COSMETIC_IDS.includes(id) || id === "spire-all-access";
  return l.owned.includes(id);
}

export function equipCosmetic(locker, slot, id) {
  const l = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return l;
  if (!ownsPack(l, id)) return l;
  l.equipped = { ...l.equipped, [slot]: id };
  return l;
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(n) || 0));
  return l;
}

// Resolve what gets drawn. Visual only.
export function resolveLook(locker) {
  const l = normalizeLocker(locker);
  const theme = ownsPack(l, l.equipped.theme) ? l.equipped.theme : "standard-steel";
  const trail = ownsPack(l, l.equipped.trail) ? l.equipped.trail : "standard-steel";
  const badge = ownsPack(l, l.equipped.badge) ? l.equipped.badge : "standard-steel";
  return { theme, trail, badge, body: COSMETICS[theme], trailStyle: COSMETICS[trail], badgeLabel: COSMETICS[badge].badge };
}

// Gameplay fingerprint used to prove cosmetics are stat-identical.
export function gameplayFingerprint(run) {
  const pl = run.player;
  return JSON.stringify({
    x: +pl.x.toFixed(6), y: +pl.y.toFixed(6), vx: pl.vx, vy: +pl.vy.toFixed(6), side: pl.side, attached: pl.attached,
    status: run.status, cause: run.cause, shards: run.shardsGot, kicks: run.kicks, maxY: +run.maxY.toFixed(6),
    score: scoreRun(run), tick: run.tick, cam: +run.camBottom.toFixed(6),
    hitbox: PHYSICS.playerR, sawR: PHYSICS.sawR
  });
}
