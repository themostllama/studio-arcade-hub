// CubeRoll engine — rules-based generative tumbling-die puzzle (zero AI).
// Isomorphic: runs in Node (server, tests) and the browser (client, static itch build).
// State space for BFS: (row, col, orientation, broken-fragile mask).

export const TILE = { FLOOR: 0, BLOCKED: 1, FRAGILE: 2 };
export const DIRS = ["N", "E", "S", "W"];
const DELTA = { N: [-1, 0], E: [0, 1], S: [1, 0], W: [0, -1] };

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
  return function () {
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

// ---------- die orientation ----------
// Orientation = { top, north, east }. Opposites sum to 7, so
// bottom = 7-top, south = 7-north, west = 7-east.
export function faces(o) {
  return {
    top: o.top,
    bottom: 7 - o.top,
    north: o.north,
    south: 7 - o.north,
    east: o.east,
    west: 7 - o.east
  };
}

export function rollOrientation(o, dir) {
  const f = faces(o);
  switch (dir) {
    // tipping north: old top -> north, old south -> top
    case "N": return { top: f.south, north: f.top, east: f.east };
    case "S": return { top: f.north, north: f.bottom, east: f.east };
    case "E": return { top: f.west, north: f.north, east: f.top };
    case "W": return { top: f.east, north: f.north, east: f.bottom };
    default: throw new Error("Bad direction " + dir);
  }
}

export const ORIENTS = (() => {
  const start = { top: 1, north: 2, east: 3 };
  const key = (o) => o.top + "," + o.north + "," + o.east;
  const list = [start];
  const index = new Map([[key(start), 0]]);
  for (let i = 0; i < list.length; i++) {
    for (const d of DIRS) {
      const n = rollOrientation(list[i], d);
      if (!index.has(key(n))) {
        index.set(key(n), list.length);
        list.push(n);
      }
    }
  }
  return list;
})();

const ORIENT_INDEX = new Map(ORIENTS.map((o, i) => [o.top + "," + o.north + "," + o.east, i]));
export function orientIndex(o) {
  const i = ORIENT_INDEX.get(o.top + "," + o.north + "," + o.east);
  if (i === undefined) throw new Error("Invalid die orientation");
  return i;
}

// ROLL[orient][dirIndex] = new orient index
export const ROLL = ORIENTS.map((o) => DIRS.map((d) => orientIndex(rollOrientation(o, d))));

export function isValidOrientation(o) {
  if (!o) return false;
  const vals = [o.top, o.north, o.east];
  if (!vals.every((v) => Number.isInteger(v) && v >= 1 && v <= 6)) return false;
  if (new Set(vals).size !== 3) return false;
  if (vals.some((v, i) => vals.some((w, j) => i !== j && v + w === 7))) return false;
  return ORIENT_INDEX.has(vals.join(","));
}

// ---------- board helpers ----------
export function fragileList(board) {
  const out = [];
  for (let r = 0; r < board.size; r++) for (let c = 0; c < board.size; c++) if (board.tiles[r][c] === TILE.FRAGILE) out.push(r * board.size + c);
  return out;
}

export function initialState(board) {
  return { r: board.start.r, c: board.start.c, o: orientIndex(board.startOrient), mask: 0 };
}

// Apply one tumble. Returns { ok, state, reason, shattered } — never mutates input.
export function tumble(board, st, dir, fragiles = fragileList(board)) {
  const di = DIRS.indexOf(dir);
  if (di < 0) return { ok: false, state: st, reason: "bad-dir" };
  const [dr, dc] = DELTA[dir];
  const nr = st.r + dr, nc = st.c + dc;
  if (nr < 0 || nc < 0 || nr >= board.size || nc >= board.size) return { ok: false, state: st, reason: "edge" };
  const tile = board.tiles[nr][nc];
  if (tile === TILE.BLOCKED) return { ok: false, state: st, reason: "blocked" };
  if (tile === TILE.FRAGILE) {
    const fi = fragiles.indexOf(nr * board.size + nc);
    if (fi >= 0 && (st.mask & (1 << fi))) return { ok: false, state: st, reason: "shattered" };
  }
  let mask = st.mask;
  let shattered = false;
  if (board.tiles[st.r][st.c] === TILE.FRAGILE) {
    const fi = fragiles.indexOf(st.r * board.size + st.c);
    if (fi >= 0 && !(mask & (1 << fi))) { mask |= 1 << fi; shattered = true; }
  }
  return { ok: true, state: { r: nr, c: nc, o: ROLL[st.o][di], mask }, shattered };
}

export function isGoal(board, st) {
  return st.r === board.goal.r && st.c === board.goal.c && ORIENTS[st.o].top === board.requiredTop;
}

export function replayMoves(board, moves) {
  const fragiles = fragileList(board);
  let st = initialState(board);
  const trace = [st];
  for (const m of moves) {
    const res = tumble(board, st, m, fragiles);
    if (!res.ok) return { ok: false, reason: res.reason, state: st, trace, solved: false };
    st = res.state;
    trace.push(st);
  }
  return { ok: true, state: st, trace, solved: isGoal(board, st) };
}

// ---------- BFS over (row, col, orientation, broken mask) ----------
export function solveBFS(board, from = null) {
  const size = board.size;
  const fragiles = fragileList(board);
  const masks = 1 << fragiles.length;
  const total = size * size * 24 * masks;
  const dist = new Int32Array(total).fill(-1);
  const prev = new Int32Array(total).fill(-1);
  const prevDir = new Int8Array(total).fill(-1);
  const enc = (s) => (((s.r * size + s.c) * 24 + s.o) * masks) + s.mask;
  const dec = (k) => {
    const mask = k % masks;
    let t = (k - mask) / masks;
    const o = t % 24;
    t = (t - o) / 24;
    const c = t % size;
    const r = (t - c) / size;
    return { r, c, o, mask };
  };
  const start = from || initialState(board);
  const s0 = enc(start);
  dist[s0] = 0;
  const queue = [s0];
  let head = 0;
  let best = -1;
  let bestDist = -1;
  const reached = []; // {r, c, top, dist, key}
  const seenCellTop = new Map();
  while (head < queue.length) {
    const k = queue[head++];
    const s = dec(k);
    const d = dist[k];
    const ct = (s.r * size + s.c) * 7 + ORIENTS[s.o].top;
    if (!seenCellTop.has(ct)) {
      seenCellTop.set(ct, d);
      reached.push({ r: s.r, c: s.c, top: ORIENTS[s.o].top, dist: d, key: k });
    }
    if (board.goal && isGoal(board, s) && best < 0) { best = k; bestDist = d; }
    for (let di = 0; di < 4; di++) {
      const res = tumble(board, s, DIRS[di], fragiles);
      if (!res.ok) continue;
      const nk = enc(res.state);
      if (dist[nk] >= 0) continue;
      dist[nk] = d + 1;
      prev[nk] = k;
      prevDir[nk] = di;
      queue.push(nk);
    }
  }
  const pathTo = (k) => {
    const moves = [];
    while (k !== s0 && k >= 0) { moves.push(DIRS[prevDir[k]]); k = prev[k]; }
    return moves.reverse();
  };
  return {
    solvable: best >= 0,
    par: bestDist,
    solution: best >= 0 ? pathTo(best) : null,
    reached,
    statesExplored: queue.length,
    pathTo,
    dist,
    enc
  };
}

// Shortest path from an arbitrary current state to the goal (for hints).
export function hintFrom(board, st) {
  const res = solveBFS(board, st);
  if (!res.solvable) return null;
  return res.solution;
}

// ---------- generator ----------
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

function layoutBoard(rng, size, blockedCount, fragileCount) {
  const tiles = Array.from({ length: size }, () => Array(size).fill(TILE.FLOOR));
  const cells = [];
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) cells.push([r, c]);
  // shuffle
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  const [sr, sc] = cells.pop();
  let k = 0;
  for (let b = 0; b < blockedCount && k < cells.length; b++, k++) tiles[cells[k][0]][cells[k][1]] = TILE.BLOCKED;
  for (let f = 0; f < fragileCount && k < cells.length; f++, k++) tiles[cells[k][0]][cells[k][1]] = TILE.FRAGILE;
  const startOrient = pick(rng, ORIENTS);
  return { size, tiles, start: { r: sr, c: sc }, startOrient: { ...startOrient } };
}

export function generateBoard({ seed, size = 6, blocked = 4, fragile = 3, targetPar = null, minPar = 5, maxPar = 12, maxAttempts = 400 }) {
  const base = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = mulberry32((base + Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    const board = layoutBoard(rng, size, blocked, fragile);
    const res = solveBFS({ ...board, goal: null, requiredTop: 0 });
    let cands = res.reached.filter((g) => g.dist >= minPar && g.dist <= maxPar);
    // goal socket must not sit on the start cell with the starting top (trivial)
    cands = cands.filter((g) => !(g.r === board.start.r && g.c === board.start.c && g.top === board.startOrient.top));
    if (targetPar != null) {
      const exact = cands.filter((g) => g.dist === targetPar);
      if (!exact.length) continue;
      cands = exact;
    }
    if (!cands.length) continue;
    // Prefer goal sockets that are not the start tile, for a clearer read.
    const away = cands.filter((g) => !(g.r === board.start.r && g.c === board.start.c));
    if (away.length) cands = away;
    const g = pick(rng, cands);
    const full = { ...board, goal: { r: g.r, c: g.c }, requiredTop: g.top };
    const check = solveBFS(full);
    if (!check.solvable || check.par !== g.dist) continue;
    return {
      ...full,
      par: check.par,
      solution: check.solution,
      seed: String(seed),
      attempt
    };
  }
  throw new Error("CubeRoll generator failed for seed " + seed);
}

export const CAMPAIGN = [
  { id: 1, name: "First Tumble", size: 6, blocked: 2, fragile: 0, par: 5, teaches: "Roll the die; the top face changes every tumble." },
  { id: 2, name: "Brass Inlay", size: 6, blocked: 3, fragile: 1, par: 6, teaches: "Fragile walnut cracks once the die rolls off it." },
  { id: 3, name: "Cross Grain", size: 6, blocked: 4, fragile: 2, par: 7, teaches: "Blocked aluminum plates cannot be entered." },
  { id: 4, name: "Quarter Turn", size: 6, blocked: 5, fragile: 3, par: 8, teaches: "Plan the face you need before you commit." },
  { id: 5, name: "Seven Sum", size: 7, blocked: 5, fragile: 3, par: 9, teaches: "Opposite faces always sum to seven." },
  { id: 6, name: "Hairline Floor", size: 7, blocked: 6, fragile: 4, par: 10, teaches: "Shattered tiles are gone for good." },
  { id: 7, name: "Machinist's Detour", size: 7, blocked: 7, fragile: 4, par: 11, teaches: "Sometimes the short route lands the wrong face." },
  { id: 8, name: "Master Joiner", size: 7, blocked: 8, fragile: 5, par: 12, teaches: "Twelve tumbles, one socket, one face." }
];

const cache = new Map();
function memo(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

export function getCampaignBoard(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return memo("c" + spec.id, () => {
    const b = generateBoard({ seed: "cuberoll-campaign-" + spec.id, size: spec.size, blocked: spec.blocked, fragile: spec.fragile, targetPar: spec.par });
    return { ...b, mode: "campaign", id: spec.id, key: "campaign:" + spec.id, name: spec.name, teaches: spec.teaches };
  });
}

export function getDailyBoard(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("date must be YYYY-MM-DD");
  return memo("d" + dateStr, () => {
    const seed = hashString("cuberoll-daily::" + dateStr);
    const rng = mulberry32(seed);
    const size = rng() < 0.5 ? 6 : 7;
    const b = generateBoard({ seed: "cuberoll-daily::" + dateStr, size, blocked: size === 6 ? 4 : 6, fragile: size === 6 ? 3 : 4, minPar: 6, maxPar: 11 });
    return { ...b, mode: "daily", date: dateStr, key: "daily:" + dateStr, name: "Daily Roll " + dateStr, teaches: "One seeded table for everyone today (UTC)." };
  });
}

export function getEndlessBoard(round = 1, seed = "tumbler") {
  const r = Math.max(1, Math.min(999, Math.floor(Number(round) || 1)));
  const s = String(seed || "tumbler").slice(0, 40);
  return memo("e" + r + ":" + s, () => {
    const size = r < 3 ? 6 : 7;
    const targetPar = Math.min(12, 5 + Math.floor((r - 1) / 2) + (r > 8 ? 1 : 0));
    const b = generateBoard({
      seed: "cuberoll-endless::" + s + "::" + r,
      size,
      blocked: Math.min(8, 2 + Math.floor(r / 2)),
      fragile: Math.min(5, Math.floor(r / 2)),
      targetPar: Math.max(5, targetPar)
    });
    return { ...b, mode: "endless", round: r, runSeed: s, key: "endless:" + s + ":" + r, name: "Tumbler " + r, teaches: "Endless tables, deeper every round." };
  });
}

export function scoreRun(board, moves, timeMs = 0) {
  const over = Math.max(0, moves - board.par);
  const stars = over === 0 ? 3 : over <= 2 ? 2 : 1;
  const score = Math.max(100, 1000 + board.par * 50 - over * 120 - Math.floor(timeMs / 1000) * 2);
  return { stars, score, overPar: over };
}

export function buildDailyShareCard(dateStr, board, moves) {
  const { stars } = scoreRun(board, moves);
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const grid = [];
  for (let r = 0; r < board.size; r++) {
    let line = "";
    for (let c = 0; c < board.size; c++) {
      if (r === board.goal.r && c === board.goal.c) line += "🟥";
      else if (board.tiles[r][c] === TILE.BLOCKED) line += "⬜";
      else if (board.tiles[r][c] === TILE.FRAGILE) line += "🟫";
      else line += "⬛";
    }
    grid.push(line);
  }
  const verdict = moves <= board.par ? "PAR" : "+" + (moves - board.par);
  return ["CUBEROLL DAILY " + dateStr, "🎲 " + moves + "/" + board.par + " " + verdict + "  " + starStr, "TOP " + board.requiredTop + " · " + board.size + "×" + board.size, ...grid].join("\n");
}
