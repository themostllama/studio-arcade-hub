// MagLev physics — deterministic fixed-timestep polarity simulation.
// Isomorphic: runs in Node (server-authoritative replay) and the browser.
// ForgeKit core PRNG primitives, inlined so this module is path-independent
// (served as /shared/physics.mjs to the browser and imported by the Node server).
export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function dailySeed(dateStr, salt = "forgekit") {
  return hashString(salt + "::" + dateStr);
}

export const DT = 1 / 120;
export const POD_R = 0.07;
export const WALL = 1.0; // tunnel walls at y = +/-1
export const BASE_SPEED = 15; // units/s
export const MAX_SPEED = 34;
export const COIL_BOOST = 3.2;
export const GATE_BOOST = 2.4;
export const K_COIL = 4;
export const K_HAZARD = 4;
export const K_GATE = 3;
export const SOFT = 0.05;
export const START_POLE = 1;
// Passive levitation guideway: weak centering field that keeps a coasting pod off the walls.
const K_CENTER = 3;
export const FLIP_COOLDOWN = 22;

export const CAMPAIGN = [
  { id: 1, name: "Shakedown Bore", seed: "ml-c1", difficulty: 1, brief: "Flip to NORTH's opposite to slingshot around your first boost coil." },
  { id: 2, name: "Polarity Switchback", seed: "ml-c2", difficulty: 2, brief: "Alternate coils. Each slingshot needs the opposite hull polarity." },
  { id: 3, name: "Hazard Skirt", seed: "ml-c3", difficulty: 3, brief: "Wall hazards bite. Match their pole to be repelled clear." },
  { id: 4, name: "Gate Threading", seed: "ml-c4", difficulty: 4, brief: "Speed-gate posts shove you through the gap when your pole matches." },
  { id: 5, name: "Flux Lattice", seed: "ml-c5", difficulty: 5, brief: "Coils, hazards and gates interleave. Plan two flips ahead." },
  { id: 6, name: "Hyperloop Final", seed: "ml-c6", difficulty: 6, brief: "Full-length certification run at peak tunnel density." }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function poleOf(rng) { return rng() < 0.5 ? 1 : -1; }

// Build a track from a seeded generator. difficulty 1..8 controls density.
export function generateTrack({ seed, difficulty = 1, name = "Track", id = null, kind = "campaign" }) {
  const rng = mulberry32(typeof seed === "number" ? seed : hashString(String(seed)));
  const segments = 3 + difficulty; // feature count
  const spacing = 15 - Math.min(4, difficulty * 0.5);
  const features = [];
  let x = 22;
  const types = [];
  for (let i = 0; i < segments; i++) {
    let t;
    if (difficulty <= 1) t = i % 3 === 2 ? "gate" : "coil";
    else if (difficulty === 2) t = i % 3 === 2 ? "gate" : "coil";
    else {
      const r = rng();
      t = r < 0.42 ? "coil" : r < 0.72 ? "hazard" : "gate";
    }
    types.push(t);
  }
  // ensure at least one coil and, for difficulty>=3, one hazard
  if (!types.includes("coil")) types[0] = "coil";
  if (difficulty >= 3 && !types.includes("hazard")) types[1] = "hazard";
  let fid = 0;
  for (let i = 0; i < types.length; i++) {
    const t = types[i];
    const side = rng() < 0.5 ? 1 : -1;
    if (t === "coil") {
      const y = side * (0.34 + rng() * 0.22);
      features.push({ id: "C" + (++fid), type: "coil", x, y, r: 0.13, pole: poleOf(rng) });
    } else if (t === "hazard") {
      features.push({ id: "H" + (++fid), type: "hazard", x, y: side * 1.0, side, r: 0.2 + rng() * 0.06 + difficulty * 0.012, pole: poleOf(rng) });
    } else {
      const gapC = (rng() - 0.5) * 0.5;
      const gapH = 0.62 - Math.min(0.14, difficulty * 0.02);
      features.push({ id: "G" + (++fid), type: "gate", x, gapC, gapH, pole: poleOf(rng) });
    }
    x += spacing * (0.9 + rng() * 0.25);
  }
  const length = x + 8;
  return { id, kind, name, seed: String(seed), difficulty, length, features, par: 0 };
}

const trackCache = new Map();
function cached(key, fn) {
  if (!trackCache.has(key)) trackCache.set(key, fn());
  return JSON.parse(JSON.stringify(trackCache.get(key)));
}

export function getCampaignTrack(id) {
  return cached("c:" + Number(id), () => buildCampaignTrack(id));
}
function buildCampaignTrack(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const t = certify({ seed: spec.seed, difficulty: spec.difficulty, name: spec.name, id: spec.id, kind: "campaign" });
  t.brief = spec.brief;
  return t;
}

export function getDailyTrack(dateStr) {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  return cached("d:" + key, () => buildDailyTrack(key));
}
function buildDailyTrack(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const seed = dailySeed(date, "maglev-daily");
  const diff = 3 + (hashString(date + "d") % 3);
  const t = certify({ seed, difficulty: diff, name: "Daily Track " + date, kind: "daily" });
  t.date = date;
  return t;
}

export function getEndlessTrack(round = 1, seed = "hyperloop") {
  return cached("e:" + round + ":" + seed, () => buildEndlessTrack(round, seed));
}
function buildEndlessTrack(round = 1, seed = "hyperloop") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const diff = Math.min(8, 1 + Math.floor((r - 1) / 2) + (r > 6 ? 1 : 0));
  const t = certify({ seed: seed + ":r" + r + ":" + hashString(String(seed)), difficulty: diff, name: "Hyperloop Sector " + r, kind: "endless" });
  t.round = r;
  return t;
}

// Certification: solve the track; if the seeded layout is impossible, re-roll the
// layout deterministically (seed#1, seed#2, ...) until the beam planner certifies a finish.
function certify(opts) {
  let track = generateTrack(opts);
  let sol = solveTrack(track);
  for (let attempt = 1; !sol.finished && attempt < 12; attempt++) {
    track = generateTrack({ ...opts, seed: String(opts.seed) + "#" + attempt });
    sol = solveTrack(track);
  }
  track.solution = sol.flips;
  track.solvable = sol.finished;
  const best = sol.finished ? sol.time : track.length / BASE_SPEED;
  track.bestTime = Math.round(best * 1000) / 1000;
  track.par = Math.round(best * 1.06 * 100) / 100;
  track.twoStar = Math.round(best * 1.3 * 100) / 100;
  return track;
}

export function createRun(track, pole = START_POLE) {
  return {
    x: 0, y: 0, vy: 0, vx: BASE_SPEED, pole, t: 0, tick: 0, lastFlip: -999,
    alive: true, finished: false, crash: null,
    passed: {}, boosts: 0, gates: 0, slingshots: 0, flips: 0, grazes: 0,
    trail: []
  };
}

function addForce(s, fx, fy, k, pole, sign) {
  // sign +1 repulsion (push away from source), -1 attraction
  const dx = s.x - fx, dy = s.y - fy;
  const d2 = dx * dx + dy * dy;
  const d = Math.sqrt(d2) || 1e-6;
  const same = s.pole === pole;
  const dir = same ? 1 : -1;
  const mag = (k / (d2 + SOFT)) * dir * (sign || 1);
  return { ax: (mag * dx) / d, ay: (mag * dy) / d, same };
}

export function forces(track, s) {
  let ax = 0, ay = 0;
  for (const f of track.features) {
    const dx = Math.abs(s.x - f.x);
    if (dx > 9) continue;
    if (f.type === "coil") {
      const r = addForce(s, f.x, f.y, K_COIL, f.pole);
      ax += r.ax; ay += r.ay;
    } else if (f.type === "hazard") {
      const r = addForce(s, f.x, f.y, K_HAZARD, f.pole);
      ax += r.ax; ay += r.ay;
    } else if (f.type === "gate") {
      const top = f.gapC + f.gapH / 2, bot = f.gapC - f.gapH / 2;
      const a = addForce(s, f.x, top + 0.12, K_GATE, f.pole);
      const b = addForce(s, f.x, bot - 0.12, K_GATE, f.pole);
      ax += a.ax + b.ax; ay += a.ay + b.ay;
    }
  }
  // clamp
  const m = Math.hypot(ax, ay);
  if (m > 60) { ax *= 60 / m; ay *= 60 / m; }
  return { ax, ay };
}

export function stepRun(track, s, flip = false) {
  if (!s.alive || s.finished) return s;
  if (flip && s.tick - s.lastFlip >= FLIP_COOLDOWN) { s.pole = -s.pole; s.flips++; s.lastFlip = s.tick; }
  const { ay } = forces(track, s);
  s.vy += (ay - K_CENTER * s.y) * DT;
  // vertical damping very light (inertia preserved)
  s.vy *= 0.9985;
  if (s.vy > 14) s.vy = 14;
  if (s.vy < -14) s.vy = -14;
  s.y += s.vy * DT;
  s.x += s.vx * DT;
  s.t += DT;
  s.tick++;

  // walls
  if (Math.abs(s.y) + POD_R > WALL) {
    s.alive = false; s.crash = "wall"; s.y = Math.sign(s.y) * (WALL - POD_R);
    return s;
  }
  for (const f of track.features) {
    if (f.type === "coil") {
      const d = Math.hypot(s.x - f.x, s.y - f.y);
      if (d < f.r + POD_R) { s.alive = false; s.crash = "coil"; return s; }
      if (!s.passed[f.id] && s.x >= f.x) {
        s.passed[f.id] = true;
        if (s.pole !== f.pole && d < 0.62) { s.vx = Math.min(MAX_SPEED, s.vx + COIL_BOOST); s.slingshots++; s.boosts++; }
      }
    } else if (f.type === "hazard") {
      const d = Math.hypot(s.x - f.x, s.y - f.y);
      if (d < f.r + POD_R) { s.alive = false; s.crash = "hazard"; return s; }
    } else if (f.type === "gate") {
      const top = f.gapC + f.gapH / 2, bot = f.gapC - f.gapH / 2;
      // posts occupy from gap edge outward to wall, with thickness
      if (Math.abs(s.x - f.x) < POD_R + 0.05) {
        if (s.y + POD_R > top || s.y - POD_R < bot) { s.alive = false; s.crash = "gate"; return s; }
      }
      if (!s.passed[f.id] && s.x >= f.x) {
        s.passed[f.id] = true;
        s.vx = Math.min(MAX_SPEED, s.vx + GATE_BOOST); s.gates++; s.boosts++;
      }
    }
  }
  if (s.x >= track.length) { s.finished = true; }
  return s;
}

// flips: array of tick indices (applied at start of that tick)
export function simulate(track, flips, { record = false, maxTicks = 120 * 90 } = {}) {
  const set = new Set(flips || []);
  const s = createRun(track);
  const frames = [];
  while (s.alive && !s.finished && s.tick < maxTicks) {
    stepRun(track, s, set.has(s.tick));
    if (record && s.tick % 2 === 0) frames.push({ x: s.x, y: s.y, pole: s.pole, vx: s.vx });
  }
  return { finished: s.finished, alive: s.alive, crash: s.crash, time: s.t, x: s.x, boosts: s.boosts, gates: s.gates, slingshots: s.slingshots, flips: s.flips, state: s, frames };
}

// Beam-search planner: returns a flip schedule that finishes (preferring speed).
export function solveTrack(track, { beam = 140, stride = 3 } = {}) {
  let frontier = [{ s: createRun(track), flips: [] }];
  const maxTicks = 120 * 90;
  let best = null;
  while (frontier.length && frontier[0].s.tick < maxTicks) {
    const next = [];
    for (const node of frontier) {
      for (const doFlip of [false, true]) {
        const s = { ...node.s, passed: { ...node.s.passed } };
        let flips = node.flips;
        for (let k = 0; k < stride; k++) {
          const f = doFlip && k === 0;
          if (f) flips = flips.concat([s.tick]);
          stepRun(track, s, f);
          if (!s.alive || s.finished) break;
        }
        if (!s.alive) continue;
        if (s.finished) {
          const cand = { finished: true, flips, time: s.t, boosts: s.boosts };
          if (!best || cand.time < best.time - 1e-9 || (Math.abs(cand.time - best.time) < 1e-9 && cand.flips.length < best.flips.length)) best = cand;
          continue;
        }
        next.push({ s, flips });
      }
    }
    if (best && next.length === 0) break;
    // score: progress + speed, slight center preference
    next.sort((a, b) => score(b.s) - score(a.s));
    // diversify by polarity buckets
    const seen = new Map();
    const kept = [];
    for (const n of next) {
      const key = Math.round(n.s.y * 25) + ":" + Math.round(n.s.vy * 4) + ":" + n.s.pole;
      const c = seen.get(key) || 0;
      if (c >= 2) continue;
      seen.set(key, c + 1);
      kept.push(n);
      if (kept.length >= beam) break;
    }
    frontier = kept;
    if (best) {
      // keep searching a bit for faster lines, but stop if frontier lags
      if (frontier.length === 0 || frontier[0].s.t > best.time) break;
    }
  }
  return best || { finished: false, flips: [], time: null };
}

function score(s) {
  return s.x + s.vx * 0.35 - Math.abs(s.y) * 0.15;
}

export function starsFor(track, time, finished) {
  if (!finished) return 0;
  if (time <= track.par) return 3;
  if (time <= track.twoStar) return 2;
  return 1;
}

export function scoreRun(track, res) {
  const stars = starsFor(track, res.time, res.finished);
  const base = res.finished ? 1000 : Math.round((res.x / track.length) * 400);
  const timeBonus = res.finished ? Math.max(0, Math.round((track.twoStar - res.time) * 220)) : 0;
  const boostBonus = res.boosts * 60;
  const score = base + timeBonus + boostBonus + stars * 150;
  return { stars, score };
}

export function buildShareCard(dateStr, track, res, scoring) {
  const stars = "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars);
  const cells = [];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const xa = (track.length * i) / n, xb = (track.length * (i + 1)) / n;
    const feats = track.features.filter((f) => f.x >= xa && f.x < xb);
    if (!feats.length) cells.push("\u2b1c");
    else if (feats.some((f) => f.type === "hazard")) cells.push("\ud83d\udfe5");
    else if (feats.some((f) => f.type === "gate")) cells.push("\ud83d\udfe6");
    else cells.push("\ud83d\udd35");
  }
  return [
    "MAGLEV DAILY TRACK " + dateStr,
    stars + " | " + res.time.toFixed(2) + "s | PAR " + track.par.toFixed(2) + "s",
    cells.join(""),
    "FLIPS " + res.flips + " | BOOSTS " + res.boosts + " | " + Math.round(res.state.vx * 12) + " km/h"
  ].join("\n");
}
