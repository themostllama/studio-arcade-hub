// PivotPath rink engine — rules-based generative ice-sliding puzzle (zero AI).
// Isomorphic: runs in Node tests and in the browser via /shared/rink.mjs.
// The puck slides on frictionless ice until the next cell is a wall or a crimson bumper post.

export const DIRS = ["U", "R", "D", "L"];
export const DELTA = { U: [0, -1], R: [1, 0], D: [0, 1], L: [-1, 0] };
export const DIR_GLYPH = { U: "▲", R: "▶", D: "▼", L: "◀" };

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

export function normalizeDir(d) {
  if (typeof d !== "string") return null;
  const k = d.trim().toUpperCase();
  const map = { U: "U", UP: "U", R: "R", RIGHT: "R", D: "D", DOWN: "D", L: "L", LEFT: "L" };
  return map[k] || null;
}

function key(w, x, y) { return y * w + x; }

export function bumperSet(rink) {
  return new Set(rink.bumpers.map(([x, y]) => key(rink.w, x, y)));
}

/**
 * Slide the puck from (x,y) in dir until the next cell is off-rink or a bumper.
 * Returns { x, y, path, moved, hit } where hit is "wall" | "bumper" | null.
 */
export function slide(rink, x, y, dir, bset = bumperSet(rink)) {
  const d = normalizeDir(dir);
  if (!d) throw new Error("Bad direction");
  const [dx, dy] = DELTA[d];
  const path = [];
  let cx = x, cy = y;
  let hit = null;
  for (;;) {
    const nx = cx + dx, ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= rink.w || ny >= rink.h) { hit = "wall"; break; }
    if (bset.has(key(rink.w, nx, ny))) { hit = "bumper"; break; }
    cx = nx; cy = ny;
    path.push([cx, cy]);
  }
  return { x: cx, y: cy, path, moved: path.length > 0, hit: path.length ? hit : hit };
}

export function isSolved(rink, x, y) {
  return x === rink.target[0] && y === rink.target[1];
}

/** Replay a list of directions from the start. */
export function replay(rink, moves, from = rink.start) {
  const bset = bumperSet(rink);
  let [x, y] = from;
  const trail = [];
  for (const m of moves) {
    const r = slide(rink, x, y, m, bset);
    trail.push({ dir: normalizeDir(m), from: [x, y], to: [r.x, r.y], moved: r.moved, hit: r.hit });
    x = r.x; y = r.y;
  }
  return { x, y, trail, solved: isSolved(rink, x, y) };
}

/**
 * BFS over resting positions. Returns distance map, predecessor map, and the
 * reachable set. Edges are the four slide directions that actually move the puck.
 */
export function bfs(rink, from = rink.start) {
  const bset = bumperSet(rink);
  const w = rink.w;
  const startK = key(w, from[0], from[1]);
  const dist = new Map([[startK, 0]]);
  const prev = new Map();
  const queue = [[from[0], from[1]]];
  let head = 0;
  while (head < queue.length) {
    const [x, y] = queue[head++];
    const k = key(w, x, y);
    const d0 = dist.get(k);
    for (const dir of DIRS) {
      const r = slide(rink, x, y, dir, bset);
      if (!r.moved) continue;
      const nk = key(w, r.x, r.y);
      if (dist.has(nk)) continue;
      dist.set(nk, d0 + 1);
      prev.set(nk, { from: k, dir });
      queue.push([r.x, r.y]);
    }
  }
  return { dist, prev, bset };
}

export function pathTo(rink, targetK, prev) {
  const moves = [];
  let k = targetK;
  while (prev.has(k)) {
    const p = prev.get(k);
    moves.push(p.dir);
    k = p.from;
  }
  return moves.reverse();
}

/** Optimal solution from an arbitrary puck position to the target (or null). */
export function solveFrom(rink, x, y) {
  const { dist, prev } = bfs(rink, [x, y]);
  const tk = key(rink.w, rink.target[0], rink.target[1]);
  if (!dist.has(tk)) return null;
  return { distance: dist.get(tk), moves: pathTo(rink, tk, prev) };
}

export function optimalPar(rink) {
  const s = solveFrom(rink, rink.start[0], rink.start[1]);
  return s ? s.distance : null;
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Seeded generator: scatter bumper posts, drop the puck, BFS, then choose a
 * target pad whose exact optimal depth equals the requested Par (4..9).
 */
export function generateRink({ seed, w, h, par, bumperDensity = 0.13, meta = {} }) {
  const wantPar = Math.max(4, Math.min(9, par));
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = mulberry32(hashString(seed + "#" + attempt));
    const cells = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells.push([x, y]);
    shuffle(cells, rng);
    const count = Math.max(5, Math.round(w * h * bumperDensity * (0.85 + rng() * 0.3)));
    const bumpers = cells.slice(0, count).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const start = cells[count + Math.floor(rng() * (cells.length - count))];
    const rink = { w, h, bumpers, start: [start[0], start[1]], target: [start[0], start[1]] };
    const { dist, prev } = bfs(rink);
    const candidates = [];
    for (const [k, d] of dist) {
      if (d === wantPar) candidates.push(k);
    }
    if (candidates.length === 0) continue;
    // Prefer targets that are not trivially on the rink edge line of the start, deterministic pick.
    candidates.sort((a, b) => a - b);
    const tk = candidates[Math.floor(rng() * candidates.length)];
    rink.target = [tk % w, Math.floor(tk / w)];
    const solution = pathTo(rink, tk, prev);
    // Reject rinks where the target sits in a corner pocket reachable by a single slide from start's row/col only if par mismatch — par already exact.
    return {
      ...meta,
      seed: String(seed),
      w, h,
      bumpers,
      start: rink.start,
      target: rink.target,
      par: wantPar,
      solution,
      reachable: dist.size,
      attempt
    };
  }
  throw new Error("Generator failed for seed " + seed + " par " + wantPar);
}

export const CAMPAIGN = [
  { id: 1, name: "Hack Line", w: 8, h: 8, par: 4, seed: "pivot-campaign-1", brief: "Learn the glide: the puck never stops on open ice. Plan the bumper you will kiss." },
  { id: 2, name: "Button Hook", w: 8, h: 8, par: 5, seed: "pivot-campaign-2", brief: "A crimson post is a pivot. Bank off it to change lanes." },
  { id: 3, name: "Sheet Sweep", w: 9, h: 9, par: 5, seed: "pivot-campaign-3", brief: "Wider sheet, longer glides. Count the stops, not the cells." },
  { id: 4, name: "Sled Rail", w: 9, h: 9, par: 6, seed: "pivot-campaign-4", brief: "Aerospace test-sled rails: ricochet twice before committing to the gold pad." },
  { id: 5, name: "Cross House", w: 9, h: 9, par: 7, seed: "pivot-campaign-5", brief: "The house is guarded. Approach from the far bumper." },
  { id: 6, name: "Frost Vector", w: 10, h: 10, par: 7, seed: "pivot-campaign-6", brief: "Ten-by-ten telemetry grid. Trace the ghost line before every swipe." },
  { id: 7, name: "Ricochet Lab", w: 10, h: 10, par: 8, seed: "pivot-campaign-7", brief: "Eight pivots at Par. Every wasted slide costs a star." },
  { id: 8, name: "Final Draw", w: 10, h: 10, par: 9, seed: "pivot-campaign-8", brief: "The championship draw: nine exact slides to the gold pad." }
];

const cache = new Map();
function cached(k, fn) {
  if (!cache.has(k)) cache.set(k, fn());
  return JSON.parse(JSON.stringify(cache.get(k)));
}

export function getCampaignRink(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return cached("c" + spec.id, () => generateRink({
    seed: spec.seed, w: spec.w, h: spec.h, par: spec.par,
    meta: { mode: "campaign", id: spec.id, key: "campaign:" + spec.id, name: spec.name, brief: spec.brief }
  }));
}

export function getDailyRink(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  return cached("d" + dateStr, () => {
    const rng = mulberry32(hashString("pivotpath-daily::" + dateStr));
    const size = 9 + Math.floor(rng() * 2);
    const par = 6 + Math.floor(rng() * 3);
    return generateRink({
      seed: "pivotpath-daily::" + dateStr, w: size, h: size, par,
      meta: { mode: "daily", date: dateStr, key: "daily:" + dateStr, name: "Daily Ice " + dateStr, brief: "One UTC-seeded rink per day. Match Par for three stars and share your card." }
    });
  });
}

export function endlessSpec(round) {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const size = r <= 2 ? 8 : r <= 5 ? 9 : 10;
  const par = Math.min(9, 4 + Math.floor((r - 1) / 2));
  return { round: r, size, par };
}

export function getEndlessRink(round, seed = "drift") {
  const spec = endlessSpec(round);
  const s = String(seed || "drift").slice(0, 40);
  return cached("e" + spec.round + ":" + s, () => generateRink({
    seed: "pivotpath-endless::" + s + "::" + spec.round, w: spec.size, h: spec.size, par: spec.par,
    meta: { mode: "endless", round: spec.round, runSeed: s, key: "endless:" + s + ":" + spec.round, name: "Drift " + spec.round, brief: "Endless Drift: each cleared rink deepens the next. Par climbs to nine." }
  }));
}

export function scoreRun(rink, moves, timeMs = 0) {
  const over = Math.max(0, moves - rink.par);
  const stars = over === 0 ? 3 : over <= 2 ? 2 : 1;
  const score = Math.max(100, 1000 + rink.par * 120 - over * 150 - Math.min(300, Math.floor(timeMs / 1000) * 2));
  return { stars, score, over, par: rink.par, moves };
}

export function buildDailyShareCard(dateStr, rink, moves, streak = 0) {
  const s = scoreRun(rink, moves);
  const starStr = "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  const pips = "▰".repeat(Math.min(moves, rink.par)) + (moves > rink.par ? "▱".repeat(Math.min(12, moves - rink.par)) : "");
  return [
    "PIVOTPATH DAILY ICE " + dateStr,
    starStr + " | MOVES " + moves + "/PAR " + rink.par + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    "🧊" + pips + "🎯",
    rink.w + "×" + rink.h + " sheet · " + rink.bumpers.length + " bumpers"
  ].join("\n");
}
