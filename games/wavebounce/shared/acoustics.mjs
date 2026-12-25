// WaveBounce — rules-based acoustic ray engine + reverse-ray-validated generator.
// Zero AI: seeded PRNG, geometric reflection, constructive solvability proof.
// Isomorphic: runs in Node (server/tests) and the browser (via /shared/acoustics.mjs).

export const W = 1000;
export const H = 620;
export const WALL = 34; // anechoic wedge depth; inner face absorbs
export const BAFFLE_LEN = 84;
export const FORK_R = 17;
export const MAX_BOUNCES = 28;

export const NOTE_NAMES = ["A3", "B3", "C#4", "D4", "E4", "F#4", "G#4", "A4", "B4", "C#5", "D5", "E5"];
export const NOTE_HZ = [220.0, 246.94, 277.18, 293.66, 329.63, 369.99, 415.3, 440.0, 493.88, 554.37, 587.33, 659.25];

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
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

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

const rad = (deg) => (deg * Math.PI) / 180;
export function dirVec(deg) {
  return { x: Math.cos(rad(deg)), y: Math.sin(rad(deg)) };
}

// Baffle orientation is undirected: equivalent modulo 180, snapped to 45deg steps.
export function normBaffle(a) {
  let v = ((a % 180) + 180) % 180;
  v = Math.round(v / 45) * 45;
  return v % 180;
}

export function baffleEnds(b, angle = b.angle) {
  const t = dirVec(angle);
  const h = (b.len || BAFFLE_LEN) / 2;
  return [
    { x: b.x - t.x * h, y: b.y - t.y * h },
    { x: b.x + t.x * h, y: b.y + t.y * h }
  ];
}

// Orientation of a baffle that reflects unit direction dIn into unit direction dOut.
export function baffleAngleFor(inDeg, outDeg) {
  // Mirror line lies on the bisector of the incoming and outgoing headings.
  return normBaffle((inDeg + outDeg) / 2);
}

// A 45-degree-grid heading pair reflects off a 45-degree-grid baffle only when
// the turn is 90 or 180 degrees; 45/135-degree turns need 22.5-degree baffles.
export function compatibleTurn(inDeg, outDeg) {
  const diff = Math.abs(((outDeg - inDeg + 540) % 360) - 180);
  return Math.abs(diff - 90) < 1e-6 || Math.abs(diff - 180) < 1e-6;
}

function raySegment(ox, oy, dx, dy, a, b) {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = a.x - ox;
  const qy = a.y - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  if (t > 1e-3 && u >= -1e-6 && u <= 1 + 1e-6) return { t, u };
  return null;
}

function wallHit(ox, oy, dx, dy) {
  const minX = WALL, maxX = W - WALL, minY = WALL, maxY = H - WALL;
  let best = Infinity;
  let side = "";
  const cand = (t, s) => { if (t > 1e-3 && t < best) { best = t; side = s; } };
  if (dx > 1e-9) cand((maxX - ox) / dx, "east");
  if (dx < -1e-9) cand((minX - ox) / dx, "west");
  if (dy > 1e-9) cand((maxY - oy) / dy, "south");
  if (dy < -1e-9) cand((minY - oy) / dy, "north");
  return { t: best, side };
}

export function distPointSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let u = l2 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  u = Math.max(0, Math.min(1, u));
  return Math.hypot(px - (ax + u * vx), py - (ay + u * vy));
}

export function initialConfig(chamber) {
  const baffles = {};
  for (const b of chamber.baffles) baffles[b.id] = normBaffle(b.angle);
  return { baffles };
}

export function solutionConfig(chamber) {
  const baffles = {};
  for (const b of chamber.baffles) baffles[b.id] = normBaffle(b.solutionAngle);
  return { baffles };
}

// Trace one coherent ping. Returns polyline segments, reflection events, fork strikes in order.
export function tracePing(chamber, config) {
  const cfg = config && config.baffles ? config.baffles : {};
  const baffles = chamber.baffles.map((b) => ({
    ...b,
    angle: b.adjustable === false ? normBaffle(b.solutionAngle) : normBaffle(typeof cfg[b.id] === "number" ? cfg[b.id] : b.angle)
  }));
  let px = chamber.emitter.x;
  let py = chamber.emitter.y;
  let deg = chamber.emitter.angle;
  const segments = [];
  const events = [{ type: "emit", x: px, y: py, dist: 0 }];
  const struck = new Map();
  let travelled = 0;
  let bounces = 0;
  let end = "absorbed";
  for (let step = 0; step <= MAX_BOUNCES; step++) {
    const d = dirVec(deg);
    const wall = wallHit(px, py, d.x, d.y);
    let bestT = wall.t;
    let hitBaffle = null;
    for (const b of baffles) {
      const [a, c] = baffleEnds(b);
      const hit = raySegment(px, py, d.x, d.y, a, c);
      if (hit && hit.t < bestT - 1e-6) {
        bestT = hit.t;
        hitBaffle = b;
      }
    }
    const ex = px + d.x * bestT;
    const ey = py + d.y * bestT;
    // Fork strikes along this segment, ordered by distance from segment start.
    const onSeg = [];
    for (const f of chamber.forks) {
      if (struck.has(f.id)) continue;
      const dd = distPointSeg(f.x, f.y, px, py, ex, ey);
      if (dd <= (f.r || FORK_R)) {
        const along = Math.hypot(f.x - px, f.y - py);
        onSeg.push({ f, along });
      }
    }
    onSeg.sort((a, b) => a.along - b.along);
    for (const { f, along } of onSeg) {
      const order = struck.size;
      const rec = { id: f.id, order, x: f.x, y: f.y, dist: travelled + Math.min(along, bestT), note: NOTE_NAMES[order % NOTE_NAMES.length], hz: NOTE_HZ[order % NOTE_HZ.length] };
      struck.set(f.id, rec);
      events.push({ type: "fork", ...rec });
    }
    segments.push({ x1: px, y1: py, x2: ex, y2: ey, d0: travelled, d1: travelled + bestT, deg });
    travelled += bestT;
    if (!hitBaffle) {
      events.push({ type: "absorb", x: ex, y: ey, dist: travelled, side: wall.side });
      break;
    }
    bounces++;
    // Reflect: d' = d - 2 (d·n) n
    const n = dirVec(hitBaffle.angle + 90);
    const dot = d.x * n.x + d.y * n.y;
    const rx = d.x - 2 * dot * n.x;
    const ry = d.y - 2 * dot * n.y;
    const outDeg = (Math.atan2(ry, rx) * 180) / Math.PI;
    events.push({ type: "bounce", id: hitBaffle.id, x: ex, y: ey, dist: travelled, inDeg: deg, outDeg });
    if (bounces >= MAX_BOUNCES) { end = "decayed"; break; }
    deg = outDeg;
    px = ex + rx * 0.05;
    py = ey + ry * 0.05;
  }
  const strikes = [...struck.values()].sort((a, b) => a.order - b.order);
  const forksTotal = chamber.forks.length;
  return {
    segments,
    events,
    strikes,
    forksRung: strikes.length,
    forksTotal,
    bounces,
    length: travelled,
    end,
    solved: strikes.length === forksTotal && forksTotal > 0
  };
}

export function rotationDistance(a, b) {
  const d = Math.abs(normBaffle(a) - normBaffle(b)) / 45;
  return Math.min(d, 4 - d);
}

export function countAdjustments(chamber, config) {
  const init = initialConfig(chamber);
  let n = 0;
  for (const b of chamber.baffles) {
    if (b.adjustable === false) continue;
    const v = config && config.baffles && typeof config.baffles[b.id] === "number" ? config.baffles[b.id] : init.baffles[b.id];
    n += rotationDistance(init.baffles[b.id], v);
  }
  return n;
}

export function parAdjustments(chamber) {
  let n = 0;
  const init = initialConfig(chamber);
  for (const b of chamber.baffles) {
    if (b.adjustable === false) continue;
    n += rotationDistance(init.baffles[b.id], b.solutionAngle);
  }
  return n;
}

export function scorePing(chamber, config, result, rotations = null) {
  const par = chamber.parAdjustments ?? parAdjustments(chamber);
  const used = rotations == null ? countAdjustments(chamber, config) : Math.max(0, Math.round(rotations));
  if (!result.solved) {
    return { score: result.forksRung * 60, stars: 0, par, rotations: used, solved: false };
  }
  const over = Math.max(0, used - par);
  const stars = over === 0 ? 3 : over <= 2 ? 2 : 1;
  const score = 1000 + result.forksTotal * 120 + result.bounces * 40 + Math.max(0, 300 - over * 75);
  return { score, stars, par, rotations: used, solved: true };
}

// ---------- Generator ----------

const HEADINGS = [0, 45, 90, 135, 180, 225, 270, 315];

function insideMargin(p, m) {
  return p.x >= m && p.x <= W - m && p.y >= m && p.y <= H - m;
}

function segSegDist(a, b, c, d) {
  // min distance between segments ab and cd (0 if intersect)
  const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  return Math.min(
    distPointSeg(a.x, a.y, c.x, c.y, d.x, d.y),
    distPointSeg(b.x, b.y, c.x, c.y, d.x, d.y),
    distPointSeg(c.x, c.y, a.x, a.y, b.x, b.y),
    distPointSeg(d.x, d.y, a.x, a.y, b.x, b.y)
  );
}

function buildPath(rng, baffleCount, forkCount) {
  const margin = 92;
  const emitterY = 120 + rng() * (H - 240);
  const emitter = { x: WALL + 26, y: Math.round(emitterY), angle: 0 };
  const nodes = []; // baffle centers
  const headings = [0]; // heading of segment arriving at nodes[i] / leaving emitter for i=0
  let pos = { x: emitter.x, y: emitter.y };
  let heading = 0;
  const pts = [{ x: pos.x, y: pos.y }];
  for (let i = 0; i < baffleCount; i++) {
    let placed = false;
    const lens = [150, 175, 200, 225, 250, 130];
    for (let tries = 0; tries < 40 && !placed; tries++) {
      const len = lens[Math.floor(rng() * lens.length)] + rng() * 20;
      const v = dirVec(heading);
      const next = { x: pos.x + v.x * len, y: pos.y + v.y * len };
      if (!insideMargin(next, margin)) continue;
      // keep away from earlier nodes and earlier segments
      let ok = true;
      for (const n of nodes) if (Math.hypot(n.x - next.x, n.y - next.y) < 120) ok = false;
      for (let s = 0; s < pts.length - 1 && ok; s++) {
        if (distPointSeg(next.x, next.y, pts[s].x, pts[s].y, pts[s + 1].x, pts[s + 1].y) < 80) ok = false;
      }
      if (!ok) continue;
      nodes.push(next);
      pts.push(next);
      placed = true;
      pos = next;
    }
    if (!placed) return null;
    // choose outgoing heading: reflection, not straight-through, stay in bounds for a while
    const options = [];
    for (const h of HEADINGS) {
      if (!compatibleTurn(heading, h)) continue;
      const back = Math.abs(Math.abs(((h - heading + 540) % 360) - 180) - 180) < 1;
      if (back && rng() < 0.7) continue;
      const v = dirVec(h);
      const probe = { x: pos.x + v.x * 130, y: pos.y + v.y * 130 };
      if (!insideMargin(probe, margin - 10)) continue;
      options.push(h);
    }
    if (!options.length) return null;
    heading = options[Math.floor(rng() * options.length)];
    headings.push(heading);
  }
  // final leg: extend to wall
  const v = dirVec(heading);
  const wall = wallHit(pos.x, pos.y, v.x, v.y);
  const endPt = { x: pos.x + v.x * wall.t, y: pos.y + v.y * wall.t };
  pts.push(endPt);

  // segments of polyline: pts[i] -> pts[i+1]; segment i ends at baffle i (for i < baffleCount)
  const segLens = [];
  for (let s = 0; s < pts.length - 1; s++) segLens.push(Math.hypot(pts[s + 1].x - pts[s].x, pts[s + 1].y - pts[s].y));

  const baffles = nodes.map((n, i) => {
    const inDeg = headings[i];
    const outDeg = headings[i + 1];
    const sol = baffleAngleFor(inDeg, outDeg);
    return { id: "B" + (i + 1), x: Math.round(n.x * 10) / 10, y: Math.round(n.y * 10) / 10, len: BAFFLE_LEN, solutionAngle: sol, angle: sol, adjustable: true, inDeg, outDeg };
  });

  // place forks on segments, spread across distinct segments first
  const forks = [];
  const segOrder = segLens.map((l, i) => ({ i, l })).filter((s) => s.l >= 120).sort((a, b) => b.l - a.l);
  if (!segOrder.length) return null;
  const slots = [];
  for (const s of segOrder) slots.push({ seg: s.i, frac: 0.5 });
  for (const s of segOrder) if (s.l >= 210) slots.push({ seg: s.i, frac: 0.28 });
  for (const s of segOrder) if (s.l >= 210) slots.push({ seg: s.i, frac: 0.74 });
  if (slots.length < forkCount) return null;
  // shuffle slot preference deterministically but keep spread
  for (let k = 0; k < forkCount; k++) {
    const slot = slots[k];
    const a = pts[slot.seg], b = pts[slot.seg + 1];
    // avoid being too close to baffle endpoints
    const L = segLens[slot.seg];
    let frac = slot.frac;
    const startIsBaffle = slot.seg > 0;
    const endIsBaffle = slot.seg < baffleCount;
    const minD = 52;
    if (startIsBaffle && frac * L < minD) frac = minD / L;
    if (endIsBaffle && (1 - frac) * L < minD) frac = 1 - minD / L;
    if (!startIsBaffle && frac * L < 60) frac = 60 / L;
    const f = { id: "F" + (k + 1), x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac, r: FORK_R, seg: slot.seg };
    f.x = Math.round(f.x * 10) / 10;
    f.y = Math.round(f.y * 10) / 10;
    for (const o of forks) if (Math.hypot(o.x - f.x, o.y - f.y) < 58) return null;
    for (const bf of baffles) if (Math.hypot(bf.x - f.x, bf.y - f.y) < 50) return null;
    forks.push(f);
  }
  // order forks by path distance for nice ascending chord labeling
  const cum = [0];
  for (const l of segLens) cum.push(cum[cum.length - 1] + l);
  forks.sort((a, b) => (cum[a.seg] + Math.hypot(a.x - pts[a.seg].x, a.y - pts[a.seg].y)) - (cum[b.seg] + Math.hypot(b.x - pts[b.seg].x, b.y - pts[b.seg].y)));
  forks.forEach((f, i) => { f.id = "F" + (i + 1); f.note = NOTE_NAMES[i % NOTE_NAMES.length]; });
  return { emitter, baffles, forks, polyline: pts };
}

function scramble(rng, chamber) {
  for (const b of chamber.baffles) {
    if (b.adjustable === false) { b.angle = b.solutionAngle; continue; }
    const k = 1 + Math.floor(rng() * 3);
    b.angle = normBaffle(b.solutionAngle + 45 * k);
  }
}

export function generateChamber({ seed, baffles = 2, forks = 2, locked = 0, name = "", id = null, label = "" }) {
  const base = hashSeed(seed);
  for (let attempt = 0; attempt < 600; attempt++) {
    const rng = mulberry32((base + Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    const built = buildPath(rng, baffles, forks);
    if (!built) continue;
    const chamber = {
      id,
      name,
      label,
      seed: String(seed),
      width: W,
      height: H,
      emitter: built.emitter,
      baffles: built.baffles,
      forks: built.forks,
      generator: "reverse-ray-validated",
      attempt
    };
    // lock some baffles at their solution angle (later chambers add reading, not busywork)
    const idx = chamber.baffles.map((_, i) => i);
    for (let k = idx.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [idx[k], idx[j]] = [idx[j], idx[k]]; }
    for (let k = 0; k < Math.min(locked, Math.max(0, baffles - 1)); k++) chamber.baffles[idx[k]].adjustable = false;
    const sol = tracePing(chamber, solutionConfig(chamber));
    if (!sol.solved) continue;
    // the solution ping must actually use every constructed baffle in order
    const bounceIds = sol.events.filter((e) => e.type === "bounce").map((e) => e.id).join(",");
    if (bounceIds !== chamber.baffles.map((b) => b.id).join(",")) continue;
    scramble(rng, chamber);
    let init = tracePing(chamber, initialConfig(chamber));
    let guard = 0;
    while (init.solved && guard < 12) { scramble(rng, chamber); init = tracePing(chamber, initialConfig(chamber)); guard++; }
    if (init.solved) continue;
    chamber.parAdjustments = parAdjustments(chamber);
    if (chamber.parAdjustments < 1) continue;
    chamber.verifiedSolution = solutionConfig(chamber);
    chamber.solutionStrikes = sol.strikes.map((s) => s.id);
    return chamber;
  }
  throw new Error("WaveBounce generator exhausted attempts for seed " + seed);
}

export const CAMPAIGN = [
  { id: 1, name: "First Harmonic", seed: "studio-01", baffles: 1, forks: 1, locked: 0, teaches: "Tap a baffle to rotate it 45°. Line the titanium face so the ping folds into the brass fork." },
  { id: 2, name: "Wedge Return", seed: "studio-02", baffles: 2, forks: 2, locked: 0, teaches: "Two baffles, two forks. The wedges on the wall swallow any wave that misses." },
  { id: 3, name: "Brass Pair", seed: "studio-03", baffles: 2, forks: 3, locked: 0, teaches: "A single leg can ring two forks. Watch the whole path, not just the bends." },
  { id: 4, name: "Cross Chamber", seed: "studio-04", baffles: 3, forks: 3, locked: 0, teaches: "Three folds. Each fork rings a step higher in the harmonic chord." },
  { id: 5, name: "Locked Mount", seed: "studio-05", baffles: 3, forks: 4, locked: 1, teaches: "Bolted baffles (marked) are fixed at their tuned angle. Route around them." },
  { id: 6, name: "Fifth Interval", seed: "studio-06", baffles: 4, forks: 4, locked: 1, teaches: "Four baffles. Par counts the fewest quarter-turns from the scrambled start." },
  { id: 7, name: "Anechoic Lattice", seed: "studio-07", baffles: 4, forks: 5, locked: 1, teaches: "Five forks across a long folded path. Trace backwards from the last fork." },
  { id: 8, name: "Full Resonance", seed: "studio-08", baffles: 5, forks: 6, locked: 2, teaches: "The studio finale: five baffles, six forks, one ping." }
];

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return JSON.parse(JSON.stringify(cache.get(key)));
}

export function getCampaignChamber(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return cached("c" + spec.id, () => generateChamber({ ...spec, label: "STUDIO " + String(spec.id).padStart(2, "0") }));
}

export function getDailyChamber(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  return cached("d" + date, () => generateChamber({ id: "daily-" + date, name: "Daily Echo", label: "DAILY ECHO · " + date, seed: "daily-echo-" + date, baffles: 4, forks: 5, locked: 1 }));
}

export function endlessSpec(round) {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const baffles = Math.min(6, 1 + Math.ceil(r / 2));
  const forks = Math.min(7, 1 + Math.ceil(r / 1.5));
  const locked = r >= 5 ? Math.min(2, Math.floor((r - 3) / 3)) : 0;
  return { round: r, baffles, forks, locked };
}

export function getEndlessChamber(round, seed = "reverb") {
  const s = endlessSpec(round);
  const sd = String(seed || "reverb").slice(0, 40);
  return cached("e" + s.round + ":" + sd, () => generateChamber({ id: "endless-" + s.round, name: "Reverb " + s.round, label: "ENDLESS REVERB · ROUND " + s.round, seed: "endless-" + sd + "-" + s.round, baffles: s.baffles, forks: s.forks, locked: s.locked }));
}

export function buildDailyShareCard(dateStr, result, scoring, streak = 0) {
  const marks = result.strikes.map(() => "▰").join("") + "▱".repeat(Math.max(0, result.forksTotal - result.forksRung));
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  return [
    "WAVEBOUNCE · DAILY ECHO",
    dateStr,
    "FORKS " + marks + " " + result.forksRung + "/" + result.forksTotal,
    "TURNS " + scoring.rotations + " · PAR " + scoring.par + " · " + stars,
    "STREAK " + streak,
    "One ping. Every fork."
  ].join("\n");
}
