// HexCascade rules engine — deterministic, zero-dependency, isomorphic (Node + browser).
// Staggered honeycomb well (odd-r offset, pointy-top). Three clear axes:
//   horizontal rows (constant r), diagonal (constant q), diagonal (constant s).
// Plus 6-hex rings around a filled core. Clears trigger sliding hexagonal gravity avalanches.

export const W = 7;
export const H = 13;
export const MIN_LINE = 5;
export const COLORS = 3; // 1 terracotta, 2 honey, 3 celadon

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
export function dailySeed(dateStr, salt = "hexcascade") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}
export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

// ---------- Hex coordinates ----------
export function toAxial(c, r) {
  return [c - (r - (r & 1)) / 2, r];
}
export function fromAxial(q, r) {
  return [q + (r - (r & 1)) / 2, r];
}
export const AXIAL_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export function rotateAxialCW([q, r]) {
  // cube (x,y,z) = (q, -q-r, r); CW: (x,y,z) -> (-z, -x, -y)
  return [-r, q + r];
}

export function neighbors(c, r) {
  const [q, rr] = toAxial(c, r);
  return AXIAL_DIRS.map(([dq, dr]) => fromAxial(q + dq, rr + dr));
}

export function inWell(c, r) {
  return c >= 0 && c < W && r >= 0 && r < H;
}

export function hexCenter(c, r) {
  const [q, rr] = toAxial(c, r);
  return [Math.sqrt(3) * (q + rr / 2), 1.5 * rr];
}

// ---------- Tri-hex clusters ----------
export const SHAPES = {
  bar: { name: "Bar", cells: [[0, 0], [1, 0], [-1, 0]] },
  arc: { name: "Arc", cells: [[0, 0], [1, 0], [1, -1]] },
  tri: { name: "Tri", cells: [[0, 0], [1, 0], [0, 1]] },
  vee: { name: "Vee", cells: [[0, 0], [1, 0], [-1, 1]] }
};
export const SHAPE_KEYS = ["bar", "arc", "tri", "vee"];

export function clusterCells(piece) {
  const [pq, pr] = toAxial(piece.c, piece.r);
  const out = [];
  for (let [q, r] of SHAPES[piece.shape].cells) {
    for (let k = 0; k < ((piece.rot % 6) + 6) % 6; k++) [q, r] = rotateAxialCW([q, r]);
    out.push(fromAxial(pq + q, pr + r));
  }
  return out;
}

// ---------- Board ----------
export function emptyBoard() {
  return Array.from({ length: H }, () => Array(W).fill(0));
}
export function cloneBoard(b) {
  return b.map((row) => row.slice());
}
export function boardKey(b) {
  return b.map((row) => row.join("")).join("|");
}
export function countTiles(b) {
  let n = 0;
  for (const row of b) for (const v of row) if (v) n++;
  return n;
}

export function canPlace(board, piece) {
  for (const [c, r] of clusterCells(piece)) {
    if (c < 0 || c >= W || r >= H) return false;
    if (r < 0) continue;
    if (board[r][c]) return false;
  }
  return true;
}

export function lockPiece(board, piece) {
  const b = cloneBoard(board);
  let overflow = false;
  for (const [c, r] of clusterCells(piece)) {
    if (r < 0) { overflow = true; continue; }
    b[r][c] = piece.color;
  }
  return { board: b, overflow };
}

// ---------- Clear detection ----------
let LINE_CACHE = null;
export function axisLines() {
  if (LINE_CACHE) return LINE_CACHE;
  const groups = { row: new Map(), q: new Map(), s: new Map() };
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const [q, rr] = toAxial(c, r);
      const keys = { row: rr, q, s: -q - rr };
      for (const axis of ["row", "q", "s"]) {
        const k = keys[axis];
        if (!groups[axis].has(k)) groups[axis].set(k, []);
        groups[axis].get(k).push([c, r]);
      }
    }
  }
  const lines = [];
  for (const axis of ["row", "q", "s"]) {
    for (const [k, cells] of groups[axis]) {
      if (cells.length >= MIN_LINE) lines.push({ axis, key: k, cells });
    }
  }
  LINE_CACHE = lines;
  return lines;
}

let RING_CACHE = null;
export function rings() {
  if (RING_CACHE) return RING_CACHE;
  const out = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const nb = neighbors(c, r);
      if (nb.every(([nc, nr]) => inWell(nc, nr))) out.push({ core: [c, r], cells: nb });
    }
  }
  RING_CACHE = out;
  return out;
}

export function findClears(board) {
  const lines = [];
  for (const line of axisLines()) {
    if (line.cells.every(([c, r]) => board[r][c])) lines.push(line);
  }
  const ringHits = [];
  for (const ring of rings()) {
    const [cc, cr] = ring.core;
    if (board[cr][cc] && ring.cells.every(([c, r]) => board[r][c])) ringHits.push(ring);
  }
  const cells = new Set();
  for (const l of lines) for (const [c, r] of l.cells) cells.add(c + "," + r);
  for (const g of ringHits) {
    cells.add(g.core.join(","));
    for (const [c, r] of g.cells) cells.add(c + "," + r);
  }
  return { lines, rings: ringHits, cells: [...cells].map((s) => s.split(",").map(Number)) };
}

// ---------- Sliding hexagonal gravity ----------
export function downNeighbors(c, r) {
  const [q, rr] = toAxial(c, r);
  const below = AXIAL_DIRS.map(([dq, dr]) => fromAxial(q + dq, rr + dr)).filter(([nc, nr]) => nr === r + 1);
  below.sort((a, b) => hexCenter(a[0], a[1])[0] - hexCenter(b[0], b[1])[0]);
  return below;
}

export function isSupported(board, c, r) {
  if (r >= H - 1) return true;
  for (const [nc, nr] of downNeighbors(c, r)) if (inWell(nc, nr) && board[nr][nc]) return true;
  return false;
}

// One avalanche tick. Unsupported tiles (both down-side neighbours empty) slide down:
// straight down the staggered column when that cell is free, otherwise into an open
// down-side neighbour (even columns lean left first, odd columns lean right first).
export function gravityStep(board) {
  const b = cloneBoard(board);
  const moves = [];
  for (let r = H - 2; r >= 0; r--) {
    for (let c = 0; c < W; c++) {
      if (!b[r][c]) continue;
      if (isSupported(b, c, r)) continue;
      let target = null;
      if (!b[r + 1][c]) target = [c, r + 1];
      else {
        const [L, R] = downNeighbors(c, r);
        const order = c % 2 === 0 ? [L, R] : [R, L];
        for (const [nc, nr] of order) {
          if (inWell(nc, nr) && !b[nr][nc]) { target = [nc, nr]; break; }
        }
      }
      if (target) {
        b[target[1]][target[0]] = b[r][c];
        b[r][c] = 0;
        moves.push({ from: [c, r], to: target, color: b[target[1]][target[0]] });
      }
    }
  }
  return { board: b, moves };
}

export function applyGravity(board) {
  let b = cloneBoard(board);
  const steps = [];
  for (let guard = 0; guard < W * H * 2; guard++) {
    const { board: nb, moves } = gravityStep(b);
    if (!moves.length) break;
    steps.push(moves);
    b = nb;
  }
  return { board: b, steps };
}

// ---------- Resolve clears + avalanche chains ----------
export function resolveBoard(board) {
  let b = cloneBoard(board);
  const waves = [];
  let chain = 0;
  let score = 0;
  let clearedTiles = 0;
  for (let guard = 0; guard < 40; guard++) {
    const found = findClears(b);
    if (!found.cells.length) break;
    chain++;
    const before = cloneBoard(b);
    for (const [c, r] of found.cells) b[r][c] = 0;
    const axes = { row: 0, q: 0, s: 0 };
    for (const l of found.lines) axes[l.axis]++;
    const base = found.cells.length * 10 + found.lines.length * 40 + found.rings.length * 60;
    const gained = base * chain;
    score += gained;
    clearedTiles += found.cells.length;
    const grav = applyGravity(b);
    waves.push({
      chain,
      lines: found.lines.map((l) => ({ axis: l.axis, key: l.key, cells: l.cells })),
      rings: found.rings.map((g) => ({ core: g.core, cells: g.cells })),
      axes,
      cleared: found.cells,
      before,
      gained,
      gravitySteps: grav.steps,
      after: grav.board
    });
    b = grav.board;
  }
  return { board: b, waves, chain, score, clearedTiles };
}

// ---------- Game state ----------
export function makeBag(rng) {
  const bag = SHAPE_KEYS.slice();
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function createQueue(seed, count = 400) {
  const rng = mulberry32(seed >>> 0);
  const queue = [];
  while (queue.length < count) {
    for (const shape of makeBag(rng)) {
      queue.push({ shape, color: 1 + Math.floor(rng() * COLORS) });
      if (queue.length >= count) break;
    }
  }
  return queue;
}

export function spawnPiece(def) {
  return { shape: def.shape, color: def.color, rot: 0, c: 3, r: 0 };
}

export function createGame({ seed = 1, board = null, queue = null, pieceLimit = null, goal = null } = {}) {
  const q = queue ? queue.map((p) => ({ ...p })) : createQueue(seed);
  const g = {
    seed,
    board: board ? cloneBoard(board) : emptyBoard(),
    queue: q,
    index: 0,
    active: null,
    score: 0,
    clears: 0,
    linesCleared: 0,
    ringsCleared: 0,
    tilesCleared: 0,
    maxChain: 0,
    chainEvents: [],
    piecesPlaced: 0,
    pieceLimit,
    goal,
    over: false,
    won: false,
    lastWaves: []
  };
  g.active = spawnPiece(q[0]);
  if (!canPlace(g.board, g.active)) g.over = true;
  return g;
}

export function cloneGame(g) {
  return JSON.parse(JSON.stringify(g));
}

export function moveActive(g, dc) {
  if (g.over || !g.active) return false;
  const p = { ...g.active, c: g.active.c + dc };
  if (!canPlace(g.board, p)) return false;
  g.active = p;
  return true;
}

const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0]];
export function rotateActive(g, dir = 1) {
  if (g.over || !g.active) return false;
  const rot = (g.active.rot + (dir > 0 ? 1 : 5)) % 6;
  for (const [dc, dr] of KICKS) {
    const p = { ...g.active, rot, c: g.active.c + dc, r: g.active.r + dr };
    if (canPlace(g.board, p)) { g.active = p; return true; }
  }
  return false;
}

export function softDrop(g) {
  if (g.over || !g.active) return false;
  const p = { ...g.active, r: g.active.r + 1 };
  if (!canPlace(g.board, p)) return false;
  g.active = p;
  return true;
}

export function ghostPiece(g) {
  if (!g.active) return null;
  let p = { ...g.active };
  while (canPlace(g.board, { ...p, r: p.r + 1 })) p = { ...p, r: p.r + 1 };
  return p;
}

export function goalMet(g) {
  if (!g.goal) return false;
  if (g.goal.type === "clears") return g.clears >= g.goal.target;
  if (g.goal.type === "score") return g.score >= g.goal.target;
  if (g.goal.type === "empty") return countTiles(g.board) === 0;
  return false;
}

export function lockActive(g) {
  if (g.over || !g.active) return null;
  const locked = lockPiece(g.board, g.active);
  g.piecesPlaced++;
  const res = resolveBoard(locked.board);
  g.board = res.board;
  g.score += res.score + 3;
  let lines = 0, ringsN = 0;
  for (const w of res.waves) { lines += w.lines.length; ringsN += w.rings.length; }
  g.linesCleared += lines;
  g.ringsCleared += ringsN;
  g.clears += lines + ringsN;
  g.tilesCleared += res.clearedTiles;
  g.maxChain = Math.max(g.maxChain, res.chain);
  if (res.chain) g.chainEvents.push(res.chain);
  g.lastWaves = res.waves;
  g.index++;
  const result = { waves: res.waves, chain: res.chain, overflow: locked.overflow, lines, rings: ringsN };
  if (g.goal && goalMet(g)) {
    g.won = true;
    g.over = true;
    g.active = null;
    return result;
  }
  if (locked.overflow || (g.pieceLimit && g.piecesPlaced >= g.pieceLimit)) {
    g.over = true;
    g.active = null;
    return result;
  }
  const next = g.queue[g.index % g.queue.length];
  g.active = spawnPiece(next);
  if (!canPlace(g.board, g.active)) {
    g.over = true;
    g.active = null;
  }
  return result;
}

export function hardDrop(g) {
  if (g.over || !g.active) return null;
  while (softDrop(g)) { /* fall */ }
  return lockActive(g);
}

// Placement decision: rotate `rot` times CW, steer pivot toward column c, hard drop.
export function steerAndDrop(g, rot, c) {
  for (let k = 0; k < ((rot % 6) + 6) % 6; k++) rotateActive(g, 1);
  let guard = 0;
  while (g.active && g.active.c > c && guard++ < 20) if (!moveActive(g, -1)) break;
  while (g.active && g.active.c < c && guard++ < 40) if (!moveActive(g, 1)) break;
  return hardDrop(g);
}
export function applyPlacement(g, mv) {
  return steerAndDrop(g, mv.rot, mv.c);
}

export function legalPlacements(g) {
  const out = [];
  if (!g.active) return out;
  const seen = new Set();
  for (let rot = 0; rot < 6; rot++) {
    for (let c = -1; c <= W; c++) {
      const t = cloneGame(g);
      for (let k = 0; k < rot; k++) rotateActive(t, 1);
      if (!t.active) continue;
      let guard = 0;
      while (t.active.c > c && guard++ < 20) if (!moveActive(t, -1)) break;
      while (t.active.c < c && guard++ < 40) if (!moveActive(t, 1)) break;
      const key = clusterCells(ghostPiece(t)).map((x) => x.join(",")).sort().join(";");
      if (seen.has(key)) continue;
      seen.add(key);
      const landedCol = t.active.c;
      hardDrop(t);
      out.push({ rot, c: landedCol, result: t });
    }
  }
  return out;
}

// ---------- Rules-based generator + solver ----------
function settle(board) {
  return applyGravity(board).board;
}

function randomStartBoard(rng, level) {
  const b = emptyBoard();
  const fillRows = 3 + Math.min(3, Math.floor(level / 3));
  for (let r = H - fillRows; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (rng() < 0.66) b[r][c] = 1 + Math.floor(rng() * COLORS);
    }
  }
  for (let k = 0; k < 2 + level; k++) {
    const r = H - 1 - Math.floor(rng() * fillRows);
    const c = Math.floor(rng() * W);
    b[r][c] = 0;
  }
  return settle(b);
}

function evaluatePlacement(g) {
  let v = g.clears * 1000 + g.maxChain * 150 + g.score * 0.5;
  let holes = 0;
  let heightSum = 0;
  for (let c = 0; c < W; c++) {
    let seen = false;
    for (let r = 0; r < H; r++) {
      if (g.board[r][c]) { if (!seen) { seen = true; heightSum += H - r; } }
      else if (seen) holes++;
    }
  }
  return v - heightSum * 3 - holes * 8;
}

function playout(board, queue, pieces, rng) {
  const g = createGame({ board, queue, pieceLimit: pieces });
  const solution = [];
  for (let i = 0; i < pieces && !g.over; i++) {
    const all = legalPlacements(g);
    const alive = all.filter((o) => !o.result.over || o.result.won);
    const pool = alive.length ? alive : all;
    if (!pool.length) break;
    let best = null;
    let bestV = -Infinity;
    for (const o of pool) {
      const v = evaluatePlacement(o.result) + rng() * 30;
      if (v > bestV) { bestV = v; best = o; }
    }
    solution.push({ rot: best.rot, c: best.c });
    applyPlacement(g, best);
  }
  return { game: g, solution };
}

export function replaySolution(puzzle, solution = puzzle.solution) {
  const g = createGame({ board: puzzle.board, queue: puzzle.queue, pieceLimit: puzzle.pieceLimit, goal: puzzle.goal });
  for (const mv of solution) {
    if (g.over) break;
    applyPlacement(g, mv);
  }
  return g;
}

function fallbackPuzzle({ seed, level, pieces, name, id }) {
  const b = emptyBoard();
  for (let c = 0; c < W; c++) b[H - 1][c] = 1 + (c % COLORS);
  b[H - 1][2] = 0; b[H - 1][3] = 0; b[H - 1][4] = 0;
  const queue = [{ shape: "bar", color: 2 }, ...createQueue(seed, pieces + 3)];
  const puzzle = { id, name, level, seed, board: b, queue: queue.slice(0, pieces + 3), pieceLimit: pieces, goal: { type: "clears", target: 1 }, solution: [], par: 1, fallback: true };
  const g = createGame({ board: b, queue: puzzle.queue, pieceLimit: pieces, goal: puzzle.goal });
  for (const o of legalPlacements(g)) {
    const t = cloneGame(g);
    applyPlacement(t, o);
    if (t.clears >= 1) { puzzle.solution = [{ rot: o.rot, c: o.c }]; break; }
  }
  const check = replaySolution(puzzle);
  puzzle.verified = { won: check.won, clears: check.clears, score: check.score, maxChain: check.maxChain };
  return puzzle;
}

function buildPuzzle({ seed, level, pieces, name, id }) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const rng = mulberry32((seed + attempt * 7919) >>> 0);
    const board = randomStartBoard(rng, level);
    if (findClears(board).cells.length) continue;
    const queue = createQueue((seed ^ 0x9e3779b9 ^ Math.imul(attempt, 2654435761)) >>> 0, pieces + 4);
    const { game, solution } = playout(board, queue, pieces, rng);
    if (game.clears < 2) continue;
    const target = Math.max(1, Math.ceil(game.clears * (level >= 5 ? 0.75 : 0.6)));
    const puzzle = {
      id, name, level, seed,
      board,
      queue: queue.slice(0, pieces + 3),
      pieceLimit: pieces,
      goal: { type: "clears", target },
      solution,
      par: solution.length
    };
    const check = replaySolution(puzzle);
    if (!check.won) continue;
    puzzle.verified = { won: true, clears: check.clears, score: check.score, maxChain: check.maxChain };
    return puzzle;
  }
  return fallbackPuzzle({ seed, level, pieces, name, id });
}

export const KILN_NAMES = [
  "Bisque Shelf", "Slip Trail", "Honeycomb Saggar", "Celadon Cone",
  "Terracotta Flue", "Glaze Run", "Reduction Chamber", "Master Kiln"
];

const kilnCache = new Map();
export function getKilnPuzzle(id) {
  const n = Math.max(1, Math.min(KILN_NAMES.length, Math.floor(Number(id) || 1)));
  if (kilnCache.has(n)) return JSON.parse(JSON.stringify(kilnCache.get(n)));
  const pieces = 4 + Math.floor((n - 1) / 2) * 2;
  const p = buildPuzzle({ seed: hashString("hexcascade::kiln::" + n), level: n, pieces, name: KILN_NAMES[n - 1], id: n });
  kilnCache.set(n, p);
  return JSON.parse(JSON.stringify(p));
}

const dailyCache = new Map();
export function getDailyPuzzle(dateStr) {
  if (dailyCache.has(dateStr)) return JSON.parse(JSON.stringify(dailyCache.get(dateStr)));
  const { seed } = dailySeed(dateStr, "hexcascade-daily-comb");
  const p = buildPuzzle({ seed, level: 4, pieces: 8, name: "Daily Comb " + dateStr, id: "daily" });
  p.date = dateStr;
  p.dailySeed = seed;
  dailyCache.set(dateStr, p);
  return JSON.parse(JSON.stringify(p));
}

export function getEndless(seedInput = "cascade") {
  const seed = typeof seedInput === "number" ? seedInput >>> 0 : hashString("hexcascade::endless::" + seedInput);
  return { seed, queue: createQueue(seed, 600) };
}

export function buildShareCard({ dateStr, score, clears, maxChain, pieces, won, streak = 0 }) {
  const glyphs = [];
  const n = Math.max(1, Math.min(10, pieces || 8));
  for (let i = 0; i < n; i++) glyphs.push(i < clears ? "\u2b22" : "\u2b21");
  return [
    "HEXCASCADE DAILY COMB " + dateStr,
    (won ? "COMB FIRED" : "COMB CRACKED") + " | SCORE " + score + (streak ? " | STREAK " + streak + "d" : ""),
    glyphs.join(""),
    "CLEARS " + clears + " | BEST CHAIN x" + Math.max(1, maxChain) + " | PIECES " + pieces
  ].join("\n");
}

export function dropIntervalMs(level) {
  return Math.max(140, 820 - (level - 1) * 70);
}
