// PolyShift engine — rules-based generative gravity-flipping polyomino puzzle.
// Isomorphic: runs in Node (server, tests, solver) and in the browser (/shared/engine.mjs).
// Zero dependencies, zero AI: every board comes from a seeded PRNG + deterministic rules.

export const SIZE = 8;
export const GRAVITY_NAMES = ["DOWN", "LEFT", "UP", "RIGHT"];
// index 0 down, 1 left, 2 up, 3 right (clockwise order)
export const GRAVITY_VEC = [
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 }
];

export const PIECE_TYPES = ["I", "O", "T", "S", "Z", "J", "L"];
export const PIECE_COLOR = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7, X: 8 };

const BASE_SHAPES = {
  I: [[0, 1], [1, 1], [2, 1], [3, 1]],
  O: [[0, 0], [1, 0], [0, 1], [1, 1]],
  T: [[1, 0], [0, 1], [1, 1], [2, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]]
};

function rotateCW(cells, n) {
  return cells.map(([x, y]) => [n - 1 - y, x]);
}

function normalize(cells) {
  return cells.map((c) => [c[0], c[1]]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

function keyOf(cells) {
  return normalize(cells).map((c) => c.join(",")).join(";");
}

// Canonical rotation states (SRS-style boxes): I in 4x4, O fixed in 2x2, others in 3x3.
export const SHAPES = {};
for (const t of PIECE_TYPES) {
  const n = t === "I" ? 4 : t === "O" ? 2 : 3;
  const rots = [];
  let cur = BASE_SHAPES[t].map((c) => c.slice());
  const count = t === "O" ? 1 : 4;
  for (let r = 0; r < count; r++) {
    rots.push(normalize(cur));
    cur = rotateCW(cur, n);
  }
  SHAPES[t] = rots;
}

export function shapeCells(type, rot) {
  const rots = SHAPES[type];
  return rots[((rot % rots.length) + rots.length) % rots.length];
}

// ---------- PRNG ----------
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

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

// Deterministic 7-bag generator.
export function createBag(seed) {
  const rng = mulberry32(typeof seed === "string" ? hashString(seed) : seed >>> 0);
  let bag = [];
  let bags = 0;
  function refill() {
    bag = PIECE_TYPES.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    bags++;
  }
  return {
    next() {
      if (!bag.length) refill();
      return bag.shift();
    },
    get bags() { return bags; }
  };
}

// ---------- Board helpers ----------
export function emptyBoard(n = SIZE) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}
export function cloneBoard(b) {
  return b.map((r) => r.slice());
}
export function boardKey(b) {
  let s = "";
  for (const row of b) for (const v of row) s += v ? String.fromCharCode(64 + v) : ".";
  return s;
}
export function countCells(b) {
  let c = 0;
  for (const row of b) for (const v of row) if (v) c++;
  return c;
}
export function boardFromRows(rows) {
  return rows.map((r) => r.split("").map((ch) => (ch === "." ? 0 : ch.charCodeAt(0) - 64)));
}
export function boardToRows(b) {
  return b.map((row) => row.map((v) => (v ? String.fromCharCode(64 + v) : ".")).join(""));
}

// Compact every locked cell toward the gravity direction.
export function applyGravity(board, g) {
  const n = board.length;
  const { dx, dy } = GRAVITY_VEC[g];
  const out = emptyBoard(n);
  let moved = 0;
  // iterate lines parallel to gravity
  if (dx === 0) {
    for (let x = 0; x < n; x++) {
      const col = [];
      for (let y = 0; y < n; y++) if (board[y][x]) col.push(board[y][x]);
      if (dy === 1) {
        for (let i = 0; i < col.length; i++) out[n - col.length + i][x] = col[i];
      } else {
        for (let i = 0; i < col.length; i++) out[i][x] = col[i];
      }
    }
  } else {
    for (let y = 0; y < n; y++) {
      const row = board[y].filter((v) => v);
      if (dx === 1) {
        for (let i = 0; i < row.length; i++) out[y][n - row.length + i] = row[i];
      } else {
        for (let i = 0; i < row.length; i++) out[y][i] = row[i];
      }
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (out[y][x] !== board[y][x]) moved++;
  return { board: out, moved };
}

export function findFullLines(board) {
  const n = board.length;
  const rows = [];
  const cols = [];
  for (let y = 0; y < n; y++) if (board[y].every((v) => v)) rows.push(y);
  for (let x = 0; x < n; x++) {
    let full = true;
    for (let y = 0; y < n; y++) if (!board[y][x]) { full = false; break; }
    if (full) cols.push(x);
  }
  return { rows, cols };
}

// Resolve clears + chain gravity. Returns new board and cascade log.
export function resolveClears(board, g) {
  let cur = cloneBoard(board);
  const cascades = [];
  for (let guard = 0; guard < 32; guard++) {
    const { rows, cols } = findFullLines(cur);
    if (!rows.length && !cols.length) break;
    const n = cur.length;
    const clearedCells = [];
    for (const y of rows) for (let x = 0; x < n; x++) clearedCells.push([x, y, cur[y][x]]);
    for (const x of cols) for (let y = 0; y < n; y++) if (!rows.includes(y)) clearedCells.push([x, y, cur[y][x]]);
    for (const y of rows) for (let x = 0; x < n; x++) cur[y][x] = 0;
    for (const x of cols) for (let y = 0; y < n; y++) cur[y][x] = 0;
    const lines = rows.length + cols.length;
    const grav = applyGravity(cur, g);
    cascades.push({ rows, cols, lines, clearedCells, boardAfterClear: cloneBoard(cur), boardAfterGravity: cloneBoard(grav.board) });
    cur = grav.board;
  }
  return { board: cur, cascades };
}

// ---------- Active piece ----------
export function pieceAbsCells(p) {
  return shapeCells(p.type, p.rot).map(([x, y]) => [p.x + x, p.y + y]);
}

export function collides(board, p) {
  const n = board.length;
  for (const [x, y] of pieceAbsCells(p)) {
    if (x < 0 || y < 0 || x >= n || y >= n) return true;
    if (board[y][x]) return true;
  }
  return false;
}

export function spawnPiece(board, type, g) {
  const n = board.length;
  const p = { type, rot: 0, x: 0, y: 0 };
  const cells = shapeCells(type, 0);
  const minX = Math.min(...cells.map((c) => c[0]));
  const maxX = Math.max(...cells.map((c) => c[0]));
  const minY = Math.min(...cells.map((c) => c[1]));
  const maxY = Math.max(...cells.map((c) => c[1]));
  const { dx, dy } = GRAVITY_VEC[g];
  if (dy === 1) { p.x = Math.floor((n - (maxX - minX + 1)) / 2) - minX; p.y = -minY; }
  else if (dy === -1) { p.x = Math.floor((n - (maxX - minX + 1)) / 2) - minX; p.y = n - 1 - maxY; }
  else if (dx === -1) { p.y = Math.floor((n - (maxY - minY + 1)) / 2) - minY; p.x = n - 1 - maxX; }
  else { p.y = Math.floor((n - (maxY - minY + 1)) / 2) - minY; p.x = -minX; }
  p.blocked = collides(board, p);
  return p;
}

export function movePiece(board, p, dir) {
  // dir: -1 or +1 along axis perpendicular to gravity
  const np = { ...p };
  np.x += dir;
  // lateral moves are along x for vertical gravity; we'll compute perpendicular properly
  return np;
}

export function lateralStep(board, p, g, dir) {
  const { dx, dy } = GRAVITY_VEC[g];
  // perpendicular: rotate gravity vector by 90deg
  // "right" (+1) is screen-right under DOWN gravity; clockwise perpendicular otherwise
  const px = dy;
  const py = -dx;
  const np = { ...p, x: p.x + px * dir, y: p.y + py * dir };
  if (collides(board, np)) return null;
  return np;
}

export function rotatePiece(board, p, dir = 1) {
  const rots = SHAPES[p.type].length;
  const nr = ((p.rot + dir) % rots + rots) % rots;
  const kicks = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0], [0, 1], [-1, -1], [1, -1]];
  for (const [kx, ky] of kicks) {
    const np = { ...p, rot: nr, x: p.x + kx, y: p.y + ky };
    if (!collides(board, np)) return np;
  }
  return null;
}

export function stepGravity(board, p, g) {
  const { dx, dy } = GRAVITY_VEC[g];
  const np = { ...p, x: p.x + dx, y: p.y + dy };
  if (collides(board, np)) return null;
  return np;
}

export function ghostPiece(board, p, g) {
  let cur = { ...p };
  let steps = 0;
  for (;;) {
    const nx = stepGravity(board, cur, g);
    if (!nx) break;
    cur = nx;
    steps++;
    if (steps > 64) break;
  }
  return cur;
}

export function lockPiece(board, p) {
  const out = cloneBoard(board);
  const color = PIECE_COLOR[p.type] || 8;
  for (const [x, y] of pieceAbsCells(p)) {
    if (y >= 0 && y < out.length && x >= 0 && x < out.length) out[y][x] = color;
  }
  return out;
}

// Shift gravity to newG: slam locked clusters, then chain clears.
export function shiftGravity(board, newG) {
  const slam = applyGravity(board, newG);
  const res = resolveClears(slam.board, newG);
  return { board: res.board, moved: slam.moved, cascades: res.cascades, slammed: slam.board };
}

// After locking active piece: resolve clears under current gravity.
export function settleLock(board, p, g) {
  const locked = lockPiece(board, p);
  const res = resolveClears(locked, g);
  return { board: res.board, cascades: res.cascades, locked };
}

// Lines cleared + chain multiplier scoring.
export function scoreCascades(cascades, chainBase = 0) {
  let score = 0;
  let chain = chainBase;
  const table = [0, 100, 300, 600, 1000];
  for (const c of cascades) {
    chain++;
    const base = table[Math.min(c.lines, 4)] + Math.max(0, c.lines - 4) * 400;
    score += base * chain;
  }
  return { score, chain };
}

// ---------- Game state ----------
export function createGame({ board, queue, gravity = 0, goal = "clear", targetLines = 0, pieceLimit = Infinity }) {
  const b = cloneBoard(board);
  const g = gravity;
  const q = queue.slice();
  const active = q.length ? spawnPiece(b, q[0], g) : null;
  return {
    board: b,
    gravity: g,
    queue: q,
    qi: 0,
    active,
    score: 0,
    lines: 0,
    chain: 0,
    maxChain: 0,
    piecesPlaced: 0,
    shifts: 0,
    pieceLimit,
    goal,
    targetLines,
    over: false,
    won: false,
    history: []
  };
}

export function cloneGame(s) {
  return {
    ...s,
    board: cloneBoard(s.board),
    queue: s.queue.slice(),
    active: s.active ? { ...s.active } : null,
    history: s.history.slice()
  };
}

function checkGoal(s) {
  if (s.goal === "clear") {
    if (countCells(s.board) === 0) s.won = true;
  } else if (s.goal === "lines") {
    if (s.lines >= s.targetLines) s.won = true;
  }
  if (!s.won && s.goal !== "endless") {
    const remaining = s.queue.length - s.qi;
    if (remaining <= 0 && !s.active) s.over = true;
    if (s.piecesPlaced >= s.pieceLimit && !s.won) s.over = true;
  }
}

function refillActive(s, nextType) {
  if (s.goal === "endless") {
    s.qi++;
    while (s.queue.length <= s.qi + 3) s.queue.push(nextType());
    const p = spawnPiece(s.board, s.queue[s.qi], s.gravity);
    s.active = p;
    if (p.blocked) s.over = true;
    return;
  }
  s.qi++;
  if (s.qi < s.queue.length) {
    const p = spawnPiece(s.board, s.queue[s.qi], s.gravity);
    s.active = p;
    if (p.blocked) s.over = true;
  } else {
    s.active = null;
  }
}

// Apply an action. Actions: {t:"left"}, {t:"right"}, {t:"rot"}, {t:"rotccw"}, {t:"drop"}, {t:"shift", g}, {t:"shiftcw"}, {t:"shiftccw"}, {t:"tick"}
export function applyAction(s, a, nextType) {
  if (s.over || s.won) return { ok: false, events: [] };
  const events = [];
  if (a.t === "left" || a.t === "right") {
    if (!s.active) return { ok: false, events };
    const np = lateralStep(s.board, s.active, s.gravity, a.t === "left" ? -1 : 1);
    if (!np) return { ok: false, events };
    s.active = np;
    events.push({ type: "move" });
    return { ok: true, events };
  }
  if (a.t === "rot" || a.t === "rotccw") {
    if (!s.active) return { ok: false, events };
    const np = rotatePiece(s.board, s.active, a.t === "rot" ? 1 : -1);
    if (!np) return { ok: false, events };
    s.active = np;
    events.push({ type: "rotate" });
    return { ok: true, events };
  }
  if (a.t === "tick") {
    if (!s.active) return { ok: false, events };
    const np = stepGravity(s.board, s.active, s.gravity);
    if (np) {
      s.active = np;
      events.push({ type: "fall" });
      return { ok: true, events };
    }
    return lockActive(s, events, nextType);
  }
  if (a.t === "drop") {
    if (!s.active) return { ok: false, events };
    const gp = ghostPiece(s.board, s.active, s.gravity);
    const dist = Math.abs(gp.x - s.active.x) + Math.abs(gp.y - s.active.y);
    s.active = gp;
    s.score += dist;
    events.push({ type: "drop", dist });
    return lockActive(s, events, nextType);
  }
  if (a.t === "shift" || a.t === "shiftcw" || a.t === "shiftccw") {
    let ng;
    if (a.t === "shift") ng = ((a.g % 4) + 4) % 4;
    else if (a.t === "shiftcw") ng = (s.gravity + 1) % 4;
    else ng = (s.gravity + 3) % 4;
    if (ng === s.gravity) return { ok: false, events };
    // Active piece is lifted out while clusters slam, then re-seated.
    const held = s.active ? { type: s.active.type, rot: s.active.rot } : null;
    const res = shiftGravity(s.board, ng);
    s.board = res.board;
    s.gravity = ng;
    s.shifts++;
    events.push({ type: "shift", g: ng, moved: res.moved });
    if (res.cascades.length) {
      const sc = scoreCascades(res.cascades, s.chain);
      s.chain = sc.chain;
      s.maxChain = Math.max(s.maxChain, s.chain);
      s.score += sc.score + 25 * res.cascades.length;
      for (const c of res.cascades) s.lines += c.lines;
      events.push({ type: "clear", cascades: res.cascades, chain: s.chain });
    }
    if (held) {
      const p = spawnPiece(s.board, held.type, ng);
      p.rot = held.rot % SHAPES[held.type].length;
      if (collides(s.board, p)) p.rot = 0;
      if (collides(s.board, p)) {
        s.active = p;
        s.over = true;
        events.push({ type: "topout" });
      } else s.active = p;
    }
    s.history.push("G" + ng);
    checkGoal(s);
    if (!s.won && !s.active && s.goal !== "endless") {
      // no pieces left: gravity shifts alone may still solve; if shifts exhausted? allow shifts until solved or player resets
    }
    return { ok: true, events };
  }
  return { ok: false, events };
}

function lockActive(s, events, nextType) {
  const res = settleLock(s.board, s.active, s.gravity);
  s.board = res.board;
  s.piecesPlaced++;
  s.history.push(s.active.type);
  events.push({ type: "lock" });
  if (res.cascades.length) {
    const sc = scoreCascades(res.cascades, s.chain);
    s.chain = sc.chain;
    s.maxChain = Math.max(s.maxChain, s.chain);
    s.score += sc.score;
    for (const c of res.cascades) s.lines += c.lines;
    events.push({ type: "clear", cascades: res.cascades, chain: s.chain });
  } else {
    s.chain = 0;
  }
  checkGoal(s);
  if (!s.won) {
    refillActive(s, nextType);
    checkGoal(s);
    if (s.active && s.active.blocked && s.goal !== "endless") s.over = true;
  } else {
    s.active = null;
  }
  return { ok: true, events };
}

// ---------- Solver ----------
// BFS over placements. For each queued piece, try gravity choices (shifts) then lateral/rotation placements.
// State key: board + qi + gravity + active? Active is always freshly spawned, so not needed.
export function solvePuzzle(puzzle, { maxNodes = 60000, maxShiftsPerPiece = 3 } = {}) {
  const startBoard = boardFromRows(puzzle.rows);
  const queue = puzzle.queue.slice();
  const goal = puzzle.goal || "clear";
  const targetLines = puzzle.targetLines || 0;
  const start = { board: startBoard, qi: 0, g: puzzle.gravity || 0, lines: 0, shifts: 0 };
  const visited = new Set();
  const parent = new Map();
  const q = [{ st: start, key: null, action: null, prev: null }];
  visited.add(boardKey(start.board) + "|" + start.qi + "|" + start.g + "|" + (goal === "lines" ? start.lines : 0));
  let nodes = 0;
  let head = 0;

  function isWin(st) {
    if (goal === "clear") return countCells(st.board) === 0;
    return st.lines >= targetLines;
  }

  function record(prev, st, action) {
    const key = boardKey(st.board) + "|" + st.qi + "|" + st.g + "|" + (goal === "lines" ? Math.min(st.lines, targetLines) : 0);
    if (visited.has(key)) return false;
    visited.add(key);
    q.push({ st, action, prev });
    return true;
  }

  while (head < q.length) {
    const node = q[head++];
    nodes++;
    if (nodes > maxNodes) break;
    const st = node.st;
    if (isWin(st)) return { solved: true, nodes, actions: reconstruct(node) };

    // gravity shifts (do not consume pieces)
    if (st.shifts < maxShiftsPerPiece) {
      for (let ng = 0; ng < 4; ng++) {
        if (ng === st.g) continue;
        const res = shiftGravity(st.board, ng);
        let lines = st.lines;
        for (const c of res.cascades) lines += c.lines;
        record(node, { board: res.board, qi: st.qi, g: ng, lines, shifts: st.shifts + 1 }, { t: "shift", g: ng });
      }
    }

    if (st.qi >= queue.length) continue;
    const type = queue[st.qi];
    const spawn = spawnPiece(st.board, type, st.g);
    if (spawn.blocked) continue;
    // enumerate reachable placements: BFS of lateral, rotate, gravity steps from spawn
    const placements = reachableLocks(st.board, spawn, st.g);
    for (const pl of placements) {
      const res = settleLock(st.board, pl.piece, st.g);
      let lines = st.lines;
      for (const c of res.cascades) lines += c.lines;
      record(node, { board: res.board, qi: st.qi + 1, g: st.g, lines, shifts: 0 }, { t: "place", piece: pl.piece, path: pl.path });
    }
  }
  return { solved: false, nodes, actions: [] };
}

function reconstruct(node) {
  const out = [];
  let cur = node;
  while (cur && cur.action) {
    out.push(cur.action);
    cur = cur.prev;
  }
  return out.reverse();
}

function reachableLocks(board, spawn, g) {
  const seen = new Set();
  const out = [];
  const start = { piece: { ...spawn }, path: [] };
  const stack = [start];
  const k = (p) => p.x + "," + p.y + "," + p.rot;
  seen.add(k(spawn));
  while (stack.length) {
    const cur = stack.pop();
    const p = cur.piece;
    // lock position if cannot move further along gravity
    if (!stepGravity(board, p, g)) {
      out.push({ piece: { ...p }, path: cur.path });
    }
    const tries = [
      { np: lateralStep(board, p, g, -1), a: "left" },
      { np: lateralStep(board, p, g, 1), a: "right" },
      { np: rotatePiece(board, p, 1), a: "rot" },
      { np: stepGravity(board, p, g), a: "tick" }
    ];
    for (const t of tries) {
      if (!t.np) continue;
      const kk = k(t.np);
      if (seen.has(kk)) continue;
      seen.add(kk);
      stack.push({ piece: t.np, path: cur.path.concat(t.a) });
    }
  }
  return out;
}

// Replay solver actions on a real game to prove the solution.
export function replaySolution(puzzle, actions) {
  const s = createGame({
    board: boardFromRows(puzzle.rows),
    queue: puzzle.queue,
    gravity: puzzle.gravity || 0,
    goal: puzzle.goal || "clear",
    targetLines: puzzle.targetLines || 0
  });
  for (const a of actions) {
    if (s.won) break;
    if (a.t === "shift") {
      applyAction(s, { t: "shift", g: a.g });
    } else if (a.t === "place") {
      // reproduce path then drop
      for (const step of a.path) applyAction(s, { t: step });
      applyAction(s, { t: "drop" });
    }
  }
  return s;
}

// ---------- Reverse-construction generator ----------
// Rules-based, zero AI. Every puzzle is built BACKWARDS from the solved (empty) well:
//   1. reverse clear  : paint k full lines (rows and/or columns) -> the pre-clear state
//   2. reverse shift  : optionally pull the settled stack straight away from its gravity
//                       wall, leaving it hanging (only a gravity turn settles it again)
//   3. reverse drops  : lift settled, reachable tetrominoes out of the lines into the queue
//   4. reverse shift  : optionally pull the result away from the DOWN wall
// The forward solution is the reverse of construction; an independent BFS solver then
// proves solvability (replaying its plan through the real rules) before a puzzle ships.

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function hasFullLine(board) {
  const f = findFullLines(board);
  return f.rows.length + f.cols.length > 0;
}

function gravitySettled(board, g) {
  return applyGravity(board, g).moved === 0;
}

function lineCells(n, kind, index) {
  const cells = [];
  if (kind === "row") for (let x = 0; x < n; x++) cells.push([x, index]);
  else for (let y = 0; y < n; y++) cells.push([index, y]);
  return cells;
}

function candidateRemovals(board, rng) {
  const n = board.length;
  const out = [];
  for (const type of PIECE_TYPES) {
    const rots = SHAPES[type].length;
    for (let rot = 0; rot < rots; rot++) {
      const cells = shapeCells(type, rot);
      for (let y = -3; y < n; y++) {
        for (let x = -3; x < n; x++) {
          const abs = cells.map(([cx, cy]) => [x + cx, y + cy]);
          if (abs.some(([cx, cy]) => cx < 0 || cy < 0 || cx >= n || cy >= n)) continue;
          if (!abs.every(([cx, cy]) => board[cy][cx])) continue;
          out.push({ type, rot, x, y });
        }
      }
    }
  }
  return shuffleInPlace(out, rng);
}

function removePieceCells(board, piece) {
  const out = cloneBoard(board);
  for (const [x, y] of pieceAbsCells(piece)) out[y][x] = 0;
  return out;
}

function sameCells(a, b) {
  const ka = pieceAbsCells(a).map((c) => c.join(",")).sort().join(";");
  const kb = pieceAbsCells(b).map((c) => c.join(",")).sort().join(";");
  return ka === kb;
}

// Can the player steer this exact placement to rest under gravity g (without shifting)?
function placementReachable(board, piece, g) {
  if (collides(board, piece)) return false;
  if (stepGravity(board, piece, g)) return false;
  const spawn = spawnPiece(board, piece.type, g);
  if (spawn.blocked) return false;
  return reachableLocks(board, spawn, g).some((l) => sameCells(l.piece, piece));
}

// Pull every cell straight away from gravity g by exactly k steps (reverse slam).
function pullAway(board, g, k) {
  const n = board.length;
  const { dx, dy } = GRAVITY_VEC[g];
  const out = emptyBoard(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!board[y][x]) continue;
      const nx = x - dx * k;
      const ny = y - dy * k;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) return null;
      out[ny][nx] = board[y][x];
    }
  }
  return out;
}

function tryPullAway(board, g, rng, maxK = 3) {
  const ks = shuffleInPlace([1, 2, 3].filter((k) => k <= maxK), rng);
  for (const k of ks) {
    const pulled = pullAway(board, g, k);
    if (pulled && countCells(pulled) === countCells(board)) return { board: pulled, k };
  }
  return null;
}

function paintLines(rng, tier, axis = "any") {
  const n = SIZE;
  const board = emptyBoard(n);
  const lines = [];
  let wantRows = tier === 0 ? 1 : tier === 1 ? 1 + (rng() < 0.5 ? 1 : 0) : 1 + Math.floor(rng() * 2);
  let wantCols = tier === 0 ? 0 : tier === 1 ? (rng() < 0.35 ? 1 : 0) : 1 + (rng() < 0.4 ? 1 : 0);
  // Full rows span the width, so they can only be pulled vertically; full columns only horizontally.
  if (axis === "v") wantCols = 0;
  if (axis === "h") { wantRows = 0; wantCols = Math.max(1, wantCols); }
  const rowIdx = shuffleInPlace([n - 1, n - 2, n - 3], rng).slice(0, wantRows);
  const colPool = shuffleInPlace([0, 1, n - 2, n - 1, 2, n - 3], rng).slice(0, wantCols);
  for (const y of rowIdx) lines.push({ kind: "row", index: y });
  for (const x of colPool) lines.push({ kind: "col", index: x });
  for (const ln of lines) {
    for (const [x, y] of lineCells(n, ln.kind, ln.index)) {
      board[y][x] = 1 + Math.floor(rng() * 7);
    }
  }
  return { board, lines };
}

function constructCandidate(rng, tier, style) {
  // style: "drop" | "shift" | "hang" | "lift"
  const wantShift = style !== "drop";
  const g2 = style === "lift" ? 2 : [1, 2, 3][Math.floor(rng() * 3)];
  const axis = !wantShift ? "any" : g2 === 1 || g2 === 3 ? "h" : "v";
  let { board, lines } = paintLines(rng, style === "drop" && tier === 0 ? 0 : Math.max(tier, style === "drop" ? 0 : 1), axis);
  const plan = [];
  let g = 0;
  if (wantShift) {
    const pulled = tryPullAway(board, g2, rng, tier === 2 ? 3 : 2);
    if (!pulled) return null;
    board = pulled.board;
    g = g2;
    plan.push({ t: "shift", g: g2 });
  }
  const removals = style === "drop" ? (tier === 0 ? 1 : tier === 1 ? 2 : 3) : tier === 0 ? 1 : tier === 1 ? 1 + (rng() < 0.6 ? 1 : 0) : 2;
  const removed = [];
  for (let r = 0; r < removals; r++) {
    const cands = candidateRemovals(board, rng);
    let chosen = null;
    for (const p of cands) {
      const after = removePieceCells(board, p);
      if (countCells(after) === 0) continue;
      if (hasFullLine(after)) continue;
      if (!wantShift && !gravitySettled(after, g)) continue;
      if (!placementReachable(after, p, g)) continue;
      chosen = p;
      board = after;
      break;
    }
    if (!chosen) break;
    removed.push(chosen);
  }
  if (!removed.length) return null;
  const queue = removed.slice().reverse().map((p) => p.type);
  for (let i = removed.length - 1; i >= 0; i--) plan.push({ t: "piece", type: removed[i].type });

  // Shift puzzles start with DOWN gravity: the suspended plate ignores it until the compass turns.
  let gravity = 0;
  if (style === "lift" || (style === "drop" && tier === 2 && rng() < 0.5)) {
    const pulled = tryPullAway(board, 0, rng, 2);
    if (pulled) {
      board = pulled.board;
      gravity = 0;
      plan.unshift({ t: "shift", g: 0 });
    } else if (style === "lift") return null;
  }
  if (countCells(board) === 0 || hasFullLine(board)) return null;
  return {
    rows: boardToRows(board),
    queue,
    gravity,
    goal: "clear",
    construction: "reverse-" + style,
    lines,
    plan
  };
}

// Replay the constructive plan through the real rules (forward solution).
export function replayPlan(puzzle) {
  const s = createGame({
    board: boardFromRows(puzzle.rows),
    queue: puzzle.queue,
    gravity: puzzle.gravity || 0,
    goal: puzzle.goal || "clear",
    targetLines: puzzle.targetLines || 0
  });
  for (const step of puzzle.plan || []) {
    if (step.t === "shift") applyAction(s, { t: "shift", g: step.g });
    else applyAction(s, { t: "drop" });
  }
  return s;
}

function solverUsesShift(actions) {
  return actions.some((a) => a.t === "shift");
}

function buildVerified(seedBase, tier, styles, requireShift) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const rng = mulberry32((seedBase + attempt * 7919) >>> 0);
    const style = styles[attempt % styles.length];
    const cand = constructCandidate(rng, tier, style);
    if (!cand) continue;
    if (requireShift && !replayPlan(cand).won) continue;
    const sol = solvePuzzle(cand, { maxNodes: 30000 });
    if (!sol.solved) continue;
    const replay = replaySolution(cand, sol.actions);
    if (!replay.won) continue;
    if (requireShift) {
      const noShift = solvePuzzle(cand, { maxNodes: 30000, maxShiftsPerPiece: 0 });
      if (noShift.solved) continue;
    }
    return {
      ...cand,
      solutionLength: sol.actions.length,
      solverNodes: sol.nodes,
      solverUsesShift: solverUsesShift(sol.actions),
      requiresShift: requireShift,
      verified: true
    };
  }
  return null;
}

const puzzleCache = new Map();
export const PUZZLE_COUNT = 12;

const PUZZLE_NAMES = [
  "First Drop",
  "Ochre Notch",
  "Sideways Well",
  "Twin Course",
  "Compass Left",
  "Cross Bond",
  "Vermilion Step",
  "Upturned Course",
  "Cobalt Hinge",
  "Drafting Gap",
  "Four-Way Lock",
  "Master Plate"
];

const PUZZLE_STYLES = [
  ["drop"],
  ["drop"],
  ["shift"],
  ["drop"],
  ["lift", "shift"],
  ["shift", "hang"],
  ["drop"],
  ["lift"],
  ["hang", "shift"],
  ["drop"],
  ["lift", "hang"],
  ["hang", "lift", "shift"]
];

function tierFor(id) {
  return id <= 3 ? 0 : id <= 7 ? 1 : 2;
}

export function generatePuzzle(id) {
  const pid = Math.max(1, Math.min(PUZZLE_COUNT, Math.floor(Number(id) || 1)));
  if (puzzleCache.has(pid)) return puzzleCache.get(pid);
  const styles = PUZZLE_STYLES[pid - 1];
  const requireShift = !styles.includes("drop");
  const seedBase = hashString("polyshift-puzzle-" + pid);
  let found = buildVerified(seedBase, tierFor(pid), styles, requireShift);
  if (!found && requireShift) found = buildVerified(seedBase, tierFor(pid), ["shift", "hang", "lift"], false);
  if (!found) found = buildVerified(seedBase, 0, ["drop"], false);
  if (!found) found = fallbackPuzzle();
  found = { id: pid, name: PUZZLE_NAMES[pid - 1], difficulty: pid, par: found.solutionLength, ...found };
  puzzleCache.set(pid, found);
  return found;
}

function fallbackPuzzle() {
  const n = SIZE;
  const board = emptyBoard(n);
  for (let x = 0; x < n; x++) board[n - 1][x] = 2;
  for (const x of [2, 3, 4, 5]) board[n - 1][x] = 0;
  const cand = { rows: boardToRows(board), queue: ["I"], gravity: 0, goal: "clear", construction: "fallback", plan: [{ t: "piece", type: "I" }] };
  const sol = solvePuzzle(cand);
  return { ...cand, solutionLength: sol.actions.length, solverNodes: sol.nodes, solverUsesShift: false, requiresShift: false, verified: sol.solved };
}

export function listPuzzles() {
  const out = [];
  for (let i = 1; i <= PUZZLE_COUNT; i++) {
    const p = generatePuzzle(i);
    out.push({
      id: p.id,
      name: p.name,
      difficulty: p.difficulty,
      queue: p.queue,
      gravity: p.gravity,
      construction: p.construction,
      par: p.par,
      requiresShift: p.requiresShift,
      verified: p.verified
    });
  }
  return out;
}

const dailyCache = new Map();

export function generateDaily(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  if (dailyCache.has(date)) return dailyCache.get(date);
  const seed = hashString("polyshift-daily-well-" + date);
  const rng0 = mulberry32(seed);
  const styles = rng0() < 0.4 ? ["drop"] : [["shift"], ["lift"], ["hang"]][Math.floor(rng0() * 3)];
  const tier = 1 + (rng0() < 0.5 ? 1 : 0);
  let found = buildVerified(seed, tier, styles, !styles.includes("drop"));
  if (!found) found = buildVerified(seed, 1, ["drop", "shift"], false);
  if (!found) found = fallbackPuzzle();
  found = { date, seed, name: "Daily Well " + date, par: found.solutionLength, ...found };
  dailyCache.set(date, found);
  return found;
}

export function dailyFingerprint(dateStr) {
  const d = generateDaily(dateStr);
  return JSON.stringify({ rows: d.rows, queue: d.queue, gravity: d.gravity, goal: d.goal });
}

export function buildDailyShareCard(dateStr, result) {
  const stars = Math.max(0, Math.min(3, result.stars || 0));
  const starStr = "\u25c6".repeat(stars) + "\u25c7".repeat(3 - stars);
  const lines = [
    "POLYSHIFT \u00b7 DAILY WELL " + dateStr,
    starStr + "  " + (result.score || 0) + " pts",
    "Pieces " + (result.piecesPlaced || 0) + " \u00b7 Shifts " + (result.shifts || 0) + " \u00b7 Chain x" + Math.max(1, result.maxChain || 1),
    result.cleared ? "WELL CLEARED" : "WELL OPEN"
  ];
  return lines.join("\n");
}

export function scorePuzzleResult({ won, piecesPlaced, shifts, par, lines, maxChain }) {
  if (!won) return { stars: 0, score: 0 };
  const moves = piecesPlaced + shifts;
  const p = Math.max(1, par || 1);
  let stars = 1;
  if (moves <= p + 2) stars = 2;
  if (moves <= p) stars = 3;
  const score = 500 + (lines || 0) * 120 + (maxChain || 0) * 80 + stars * 150 - Math.max(0, moves - p) * 20;
  return { stars, score: Math.max(100, score) };
}

export function createEndless(seed = "shift") {
  const bag = createBag("polyshift-endless-" + seed);
  const queue = [];
  for (let i = 0; i < 6; i++) queue.push(bag.next());
  const s = createGame({ board: emptyBoard(SIZE), queue, gravity: 0, goal: "endless" });
  s.seed = seed;
  s.nextType = () => bag.next();
  return s;
}
