// GravityDrop isomorphic engine — dual-well mirrored stereo drop.
// Rules-based, deterministic, zero AI. Runs in Node and the browser.

export const W = 7;
export const H = 14;
export const PIECE_TYPES = ["I", "O", "T", "S", "Z", "J", "L"];
export const MIRROR_TYPE = { I: "I", O: "O", T: "T", S: "Z", Z: "S", J: "L", L: "J" };

const BASE = {
  I: [[0, 1], [1, 1], [2, 1], [3, 1]],
  O: [[0, 0], [1, 0], [0, 1], [1, 1]],
  T: [[1, 0], [0, 1], [1, 1], [2, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]]
};
const BOX = { I: 4, O: 2, T: 3, S: 3, Z: 3, J: 3, L: 3 };

function norm(cells) {
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
function rotCW(cells, n) {
  let c = cells.map((p) => [p[0], p[1]]);
  for (let i = 0; i < ((n % 4) + 4) % 4; i++) c = c.map(([x, y]) => [-y, x]);
  return norm(c);
}
const key = (cells) => cells.map((c) => c.join(",")).join(";");

// ROTS[type][r] = normalized cells
export const ROTS = {};
// MIRROR_ROT[type][r] = rotation index of MIRROR_TYPE[type] whose shape equals the horizontal mirror of ROTS[type][r]
export const MIRROR_ROT = {};
for (const t of PIECE_TYPES) {
  ROTS[t] = [0, 1, 2, 3].map((r) => rotCW(BASE[t], r));
}
for (const t of PIECE_TYPES) {
  const mt = MIRROR_TYPE[t];
  MIRROR_ROT[t] = ROTS[t].map((cells) => {
    const mirrored = key(norm(cells.map(([x, y]) => [-x, y])));
    const idx = ROTS[mt].findIndex((c) => key(c) === mirrored);
    return idx < 0 ? 0 : idx;
  });
}

export function cellsOf(type, rot) {
  return ROTS[type][((rot % 4) + 4) % 4];
}
export function widthOf(type, rot) {
  const c = cellsOf(type, rot);
  return Math.max(...c.map((p) => p[0])) + 1;
}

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

// Deterministic 7-bag generator: every bag is a shuffle of all 7 tetrominoes.
export function createBag(seed) {
  const rng = mulberry32(typeof seed === "string" ? hashString(seed) : seed >>> 0);
  let bag = [];
  const seq = [];
  function next() {
    if (bag.length === 0) {
      bag = PIECE_TYPES.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    const p = bag.pop();
    seq.push(p);
    return p;
  }
  return { next, sequence: (n) => { while (seq.length < n) next(); return seq.slice(0, n); } };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function emptyBoard() {
  return Array.from({ length: H }, () => Array(W).fill(0));
}
export function cloneBoard(b) {
  return b.map((r) => r.slice());
}
export function boardKey(b) {
  let s = "";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) s += b[y][x] ? "1" : "0";
  return s;
}
export function boardFromRows(rows) {
  // rows: array of strings "." empty, "#" filled, bottom-aligned
  const b = emptyBoard();
  const off = H - rows.length;
  rows.forEach((row, i) => {
    for (let x = 0; x < W; x++) b[off + i][x] = row[x] === "#" ? 1 : 0;
  });
  return b;
}
export function countFilled(b) {
  let n = 0;
  for (const r of b) for (const v of r) if (v) n++;
  return n;
}

export function collides(board, type, rot, x, y) {
  for (const [cx, cy] of cellsOf(type, rot)) {
    const ax = x + cx, ay = y + cy;
    if (ax < 0 || ax >= W || ay >= H) return true;
    if (ay >= 0 && board[ay][ax]) return true;
  }
  return false;
}

export function dropY(board, type, rot, x) {
  if (collides(board, type, rot, x, -2)) return null; // blocked at spawn
  let y = -2;
  while (!collides(board, type, rot, x, y + 1)) y++;
  return y;
}

export function merge(board, type, rot, x, y) {
  const b = cloneBoard(board);
  let above = false;
  for (const [cx, cy] of cellsOf(type, rot)) {
    const ay = y + cy;
    if (ay < 0) { above = true; continue; }
    b[ay][x + cx] = 1;
  }
  return { board: b, lockOut: above };
}

export function clearLines(board) {
  const kept = board.filter((r) => r.some((v) => !v));
  const cleared = H - kept.length;
  while (kept.length < H) kept.unshift(Array(W).fill(0));
  return { board: kept, cleared };
}

export function columnHeights(board) {
  const hs = [];
  for (let x = 0; x < W; x++) {
    let h = 0;
    for (let y = 0; y < H; y++) if (board[y][x]) { h = H - y; break; }
    hs.push(h);
  }
  return hs;
}
export function countHoles(board) {
  let holes = 0;
  for (let x = 0; x < W; x++) {
    let seen = false;
    for (let y = 0; y < H; y++) {
      if (board[y][x]) seen = true;
      else if (seen) holes++;
    }
  }
  return holes;
}

// Right-well piece derived from the left piece + mode.
// sync: same type, same rotation, same x. invert: mirrored type, mirrored rotation, mirrored x.
export function rightPiece(type, rot, x, mode) {
  if (mode === "invert") {
    const rt = MIRROR_TYPE[type];
    const rr = MIRROR_ROT[type][((rot % 4) + 4) % 4];
    const rx = W - widthOf(type, rot) - x;
    return { type: rt, rot: rr, x: rx };
  }
  return { type, rot: ((rot % 4) + 4) % 4, x };
}

export function spawnX(type) {
  return Math.floor((W - BOX[type]) / 2);
}

export const LINE_SCORE = [0, 100, 300, 500, 800];

export function newGame(opts = {}) {
  const seed = opts.seed ?? "gravitydrop";
  const bag = createBag(seed);
  const queueLen = opts.queueLen ?? 64;
  const queue = opts.queue ? opts.queue.slice() : bag.sequence(queueLen);
  const g = {
    seed,
    mode: opts.startMode === "invert" ? "invert" : "sync",
    queue,
    index: 0,
    left: { board: opts.left ? cloneBoard(opts.left) : emptyBoard(), active: null, locked: false },
    right: { board: opts.right ? cloneBoard(opts.right) : emptyBoard(), active: null, locked: false },
    drops: 0,
    score: 0,
    linesL: 0,
    linesR: 0,
    lastClearL: -99,
    lastClearR: -99,
    overdrive: 0,
    overdriveCount: 0,
    bestOverdrive: 0,
    stereoEvents: [],
    dropLog: [],
    over: false,
    won: false,
    goal: opts.goal || null,
    dropBudget: opts.dropBudget ?? null,
    toggles: 0
  };
  spawnPair(g);
  return g;
}

function spawnPair(g) {
  if (g.index >= g.queue.length) {
    // extend queue deterministically for endless
    const bag = createBag(String(g.seed) + ":ext:" + g.queue.length);
    g.queue = g.queue.concat(bag.sequence(28));
  }
  const type = g.queue[g.index];
  const x = spawnX(type);
  const rp = rightPiece(type, 0, x, g.mode);
  g.left.active = { type, rot: 0, x, y: 0 };
  g.right.active = { type: rp.type, rot: rp.rot, x: rp.x, y: 0 };
  g.left.locked = false;
  g.right.locked = false;
  if (collides(g.left.board, type, 0, x, 0) || collides(g.right.board, rp.type, rp.rot, rp.x, 0)) {
    g.over = true;
  }
}

function wellCanMove(w, dx, dy) {
  if (w.locked || !w.active) return false;
  const a = w.active;
  return !collides(w.board, a.type, a.rot, a.x + dx, a.y + dy);
}

// The right well is slaved to the left well: after every left-well control change,
// re-derive the right piece (same in Sync, mirrored in Invert-Mirror) so the pair stays phase-locked.
function slaveRight(g) {
  const L = g.left, R = g.right;
  if (L.locked || R.locked || !L.active || !R.active) return;
  const rp = rightPiece(L.active.type, L.active.rot, L.active.x, g.mode);
  R.active = { type: rp.type, rot: rp.rot, x: rp.x, y: R.active.y };
}

// Horizontal move. In invert mode the right well moves the opposite direction.
export function move(g, dx) {
  if (g.over || g.won) return false;
  const L = g.left;
  if (L.locked || !L.active) return false;
  if (!wellCanMove(L, dx, 0)) return false;
  L.active.x += dx;
  slaveRight(g);
  return true;
}

function tryRotateWell(w, dir) {
  if (w.locked || !w.active) return false;
  const a = w.active;
  if (a.type === "O") return true;
  const nr = (a.rot + dir + 4) % 4;
  for (const [kx, ky] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]]) {
    if (!collides(w.board, a.type, nr, a.x + kx, a.y + ky)) {
      a.rot = nr; a.x += kx; a.y += ky;
      return true;
    }
  }
  return false;
}

export function rotate(g, dir = 1) {
  if (g.over || g.won) return false;
  const L = g.left;
  if (L.locked || !L.active) return false;
  const before = { ...L.active };
  if (!tryRotateWell(L, dir)) return false;
  // keep the pair coupled: if the mirrored right placement would be out of bounds, undo
  if (!g.right.locked && g.right.active) {
    const rp = rightPiece(L.active.type, L.active.rot, L.active.x, g.mode);
    if (rp.x < 0 || rp.x + widthOf(rp.type, rp.rot) > W) { L.active = before; return false; }
  }
  slaveRight(g);
  return true;
}

// Toggle Sync / Invert-Mirror on the fly. Re-derives the right piece from the left piece.
export function toggleMode(g) {
  if (g.over || g.won) return false;
  const next = g.mode === "sync" ? "invert" : "sync";
  const L = g.left, R = g.right;
  if (!L.locked && !R.locked && L.active && R.active) {
    const rp = rightPiece(L.active.type, L.active.rot, L.active.x, next);
    if (rp.x < 0 || rp.x + widthOf(rp.type, rp.rot) > W) return false;
  } else if (!R.locked && R.active) {
    // left already locked: mirror the right piece in place
    const a = R.active;
    const mt = MIRROR_TYPE[a.type];
    const mr = MIRROR_ROT[a.type][a.rot];
    if (!collides(R.board, mt, mr, a.x, a.y)) R.active = { type: mt, rot: mr, x: a.x, y: a.y };
  }
  g.mode = next;
  g.toggles++;
  slaveRight(g);
  return true;
}

function lockWell(g, side) {
  const w = g[side];
  if (w.locked || !w.active) return;
  const a = w.active;
  const m = merge(w.board, a.type, a.rot, a.x, a.y);
  w.board = m.board;
  w.locked = true;
  if (m.lockOut) g.over = true;
}

// Gravity step: each unlocked well falls one row; a well that cannot fall locks.
export function gravityTick(g) {
  if (g.over || g.won) return { locked: false };
  for (const side of ["left", "right"]) {
    const w = g[side];
    if (w.locked) continue;
    if (wellCanMove(w, 0, 1)) w.active.y += 1;
    else lockWell(g, side);
  }
  if (g.left.locked && g.right.locked) return resolveDrop(g);
  return { locked: false };
}

export function softDrop(g) {
  if (g.over || g.won) return { locked: false, moved: false };
  let moved = false;
  for (const side of ["left", "right"]) {
    const w = g[side];
    if (w.locked) continue;
    if (wellCanMove(w, 0, 1)) { w.active.y += 1; moved = true; g.score += 1; }
    else lockWell(g, side);
  }
  if (g.left.locked && g.right.locked) return { ...resolveDrop(g), moved };
  return { locked: false, moved };
}

export function hardDrop(g) {
  if (g.over || g.won) return { locked: false };
  for (const side of ["left", "right"]) {
    const w = g[side];
    if (w.locked) continue;
    let d = 0;
    while (wellCanMove(w, 0, 1)) { w.active.y += 1; d++; }
    g.score += d * 2;
    lockWell(g, side);
  }
  if (g.left.locked && g.right.locked) return resolveDrop(g);
  return { locked: false };
}

function resolveDrop(g) {
  const cl = clearLines(g.left.board);
  const cr = clearLines(g.right.board);
  g.left.board = cl.board;
  g.right.board = cr.board;
  g.drops += 1;
  if (cl.cleared) { g.linesL += cl.cleared; g.lastClearL = g.drops; }
  if (cr.cleared) { g.linesR += cr.cleared; g.lastClearR = g.drops; }
  let stereo = false;
  // Stereo Overdrive: both wells cleared lines within a 3-drop window, and this drop cleared something.
  if ((cl.cleared || cr.cleared) && Math.abs(g.lastClearL - g.lastClearR) <= 2 && g.lastClearL > 0 && g.lastClearR > 0) {
    stereo = true;
    g.overdrive = Math.min(8, g.overdrive + 1);
    g.overdriveCount += 1;
    g.bestOverdrive = Math.max(g.bestOverdrive, g.overdrive);
    g.stereoEvents.push(g.drops);
  } else if (g.drops - Math.max(g.lastClearL, g.lastClearR) > 2) {
    g.overdrive = 0;
  }
  const mult = stereo ? 1 + g.overdrive : 1;
  const gained = (LINE_SCORE[cl.cleared] + LINE_SCORE[cr.cleared]) * mult + (stereo ? 250 * g.overdrive : 0);
  g.score += gained;
  const entry = { drop: g.drops, clearedL: cl.cleared, clearedR: cr.cleared, stereo, mult, gained };
  g.dropLog.push(entry);
  g.left.active = null;
  g.right.active = null;

  if (g.goal && goalMet(g)) g.won = true;
  if (!g.won && g.dropBudget && g.drops >= g.dropBudget) g.over = true;
  if (!g.won && !g.over) {
    g.index += 1;
    spawnPair(g);
  }
  return { locked: true, ...entry, over: g.over, won: g.won };
}

export function goalMet(g) {
  const goal = g.goal;
  if (!goal) return false;
  if (goal.type === "lines") return g.linesL + g.linesR >= goal.count;
  if (goal.type === "linesEach") return g.linesL >= goal.count && g.linesR >= goal.count;
  if (goal.type === "overdrive") return g.overdriveCount >= goal.count;
  if (goal.type === "score") return g.score >= goal.count;
  return false;
}

export function goalLabel(goal) {
  if (!goal) return "SURVIVE & SCORE";
  if (goal.type === "lines") return "CLEAR " + goal.count + " LINES (BOTH WELLS)";
  if (goal.type === "linesEach") return "CLEAR " + goal.count + "+ LINES IN EACH WELL";
  if (goal.type === "overdrive") return "TRIGGER STEREO OVERDRIVE ×" + goal.count;
  if (goal.type === "score") return "SCORE " + goal.count;
  return "";
}

// ---------- Placement-level simulation (solver + authoritative replay) ----------
// A placement: { mode: "sync"|"invert", rot: 0..3, x: left bounding-box column, toggleFirst?: bool }
// The placement is applied from spawn: set mode, rotate left to rot (right follows), shift to x, hard drop both.

export function applyPlacement(g, p) {
  if (g.over || g.won) return { ok: false, reason: "finished" };
  if (!p || (p.mode !== "sync" && p.mode !== "invert") || !Number.isInteger(p.rot) || !Number.isInteger(p.x)) {
    return { ok: false, reason: "bad placement" };
  }
  if (p.rot < 0 || p.rot > 3 || p.x < -2 || p.x > W + 1) return { ok: false, reason: "bad placement range" };
  if (g.mode !== p.mode) {
    // toggle; if blocked, fail
    if (!toggleMode(g)) return { ok: false, reason: "toggle blocked" };
    if (g.mode !== p.mode) return { ok: false, reason: "toggle mismatch" };
  }
  // rotate left piece to target rot
  const L = g.left;
  let guard = 0;
  while (L.active && L.active.rot !== p.rot && guard < 4) {
    const before = L.active.rot;
    rotate(g, 1);
    if (L.active.rot === before) return { ok: false, reason: "rotation blocked" };
    guard++;
  }
  guard = 0;
  while (L.active && L.active.x !== p.x && guard < 12) {
    const dir = p.x > L.active.x ? 1 : -1;
    const before = L.active.x;
    move(g, dir);
    if (L.active.x === before) return { ok: false, reason: "shift blocked" };
    guard++;
  }
  const res = hardDrop(g);
  return { ok: true, ...res };
}

// Direct placement used by the solver: computes landing without simulating inputs, but must match applyPlacement.
export function simulatePlacement(state, p) {
  const g = state;
  const type = g.queue[g.index];
  const mode = p.mode;
  const rot = ((p.rot % 4) + 4) % 4;
  const x = p.x;
  const rp = rightPiece(type, rot, x, mode);
  const ly = dropY(g.left.board, type, rot, x);
  const ry = dropY(g.right.board, rp.type, rp.rot, rp.x);
  if (ly === null || ry === null) return null;
  if (x < 0 || x + widthOf(type, rot) > W) return null;
  const ml = merge(g.left.board, type, rot, x, ly);
  const mr = merge(g.right.board, rp.type, rp.rot, rp.x, ry);
  if (ml.lockOut || mr.lockOut) return null;
  const cl = clearLines(ml.board);
  const cr = clearLines(mr.board);
  const n = {
    ...g,
    mode,
    left: { board: cl.board, active: null, locked: true },
    right: { board: cr.board, active: null, locked: true },
    drops: g.drops + 1,
    linesL: g.linesL + cl.cleared,
    linesR: g.linesR + cr.cleared,
    lastClearL: cl.cleared ? g.drops + 1 : g.lastClearL,
    lastClearR: cr.cleared ? g.drops + 1 : g.lastClearR,
    dropLog: g.dropLog
  };
  let stereo = false;
  if ((cl.cleared || cr.cleared) && Math.abs(n.lastClearL - n.lastClearR) <= 2 && n.lastClearL > 0 && n.lastClearR > 0) {
    stereo = true;
    n.overdrive = Math.min(8, g.overdrive + 1);
    n.overdriveCount = g.overdriveCount + 1;
  } else {
    n.overdriveCount = g.overdriveCount;
    n.overdrive = n.drops - Math.max(n.lastClearL, n.lastClearR) > 2 ? 0 : g.overdrive;
  }
  const mult = stereo ? 1 + n.overdrive : 1;
  n.score = g.score + (LINE_SCORE[cl.cleared] + LINE_SCORE[cr.cleared]) * mult + (stereo ? 250 * n.overdrive : 0);
  n.index = g.index + 1;
  n.won = goalMet(n);
  n.over = !n.won && g.dropBudget && n.drops >= g.dropBudget;
  n.stereo = stereo;
  n.clearedL = cl.cleared;
  n.clearedR = cr.cleared;
  return n;
}

export function enumeratePlacements(state) {
  const type = state.queue[state.index];
  const out = [];
  const seen = new Set();
  for (const mode of ["sync", "invert"]) {
    for (let rot = 0; rot < 4; rot++) {
      const wdt = widthOf(type, rot);
      for (let x = 0; x + wdt <= W; x++) {
        const sig = mode + "|" + key(cellsOf(type, rot)) + "|" + x;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push({ mode, rot, x });
      }
    }
  }
  return out;
}

function heuristic(s) {
  const hl = columnHeights(s.left.board), hr = columnHeights(s.right.board);
  const agg = hl.reduce((a, b) => a + b, 0) + hr.reduce((a, b) => a + b, 0);
  const holes = countHoles(s.left.board) + countHoles(s.right.board);
  let bump = 0;
  for (let i = 1; i < W; i++) { bump += Math.abs(hl[i] - hl[i - 1]) + Math.abs(hr[i] - hr[i - 1]); }
  let goalScore = 0;
  if (s.goal) {
    if (s.goal.type === "overdrive") goalScore = s.overdriveCount * 40;
    else goalScore = (s.linesL + s.linesR) * 20;
  }
  return goalScore - agg * 0.5 - holes * 4 - bump * 0.3 + (s.linesL + s.linesR) * 3;
}

// Beam-search solver. Returns { solved, placements, nodes } — solution replayed by the real engine elsewhere.
export function solve(challenge, { beam = 220, nodeLimit = 400000 } = {}) {
  const start = newGame({
    seed: challenge.seed,
    queue: challenge.queue,
    left: challenge.left,
    right: challenge.right,
    goal: challenge.goal,
    dropBudget: challenge.dropBudget,
    startMode: challenge.startMode || "sync"
  });
  if (start.over) return { solved: false, placements: [], nodes: 0 };
  let frontier = [{ s: start, path: [] }];
  let nodes = 0;
  const budget = challenge.dropBudget ?? 12;
  for (let depth = 0; depth < budget; depth++) {
    const next = [];
    const seen = new Set();
    for (const node of frontier) {
      for (const p of enumeratePlacements(node.s)) {
        nodes++;
        if (nodes > nodeLimit) break;
        const ns = simulatePlacement(node.s, p);
        if (!ns) continue;
        const path = node.path.concat([p]);
        if (ns.won) return { solved: true, placements: path, nodes, drops: ns.drops, linesL: ns.linesL, linesR: ns.linesR, overdriveCount: ns.overdriveCount, score: ns.score };
        if (ns.over) continue;
        const k = boardKey(ns.left.board) + boardKey(ns.right.board) + "|" + ns.index + "|" + ns.lastClearL + "|" + ns.lastClearR + "|" + ns.overdriveCount + "|" + ns.linesL + "|" + ns.linesR;
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ s: ns, path, h: heuristic(ns) });
      }
    }
    next.sort((a, b) => b.h - a.h);
    frontier = next.slice(0, beam);
    if (!frontier.length) break;
  }
  return { solved: false, placements: [], nodes };
}

// Replay placements through the real input-level engine.
export function replayPlacements(challenge, placements) {
  const g = newGame({
    seed: challenge.seed,
    queue: challenge.queue,
    left: challenge.left,
    right: challenge.right,
    goal: challenge.goal,
    dropBudget: challenge.dropBudget,
    startMode: challenge.startMode || "sync"
  });
  const trace = [];
  for (const p of placements) {
    const r = applyPlacement(g, p);
    trace.push(r);
    if (!r.ok) return { ok: false, game: g, trace, reason: r.reason };
    if (g.won || g.over) break;
  }
  return { ok: true, game: g, trace, won: g.won };
}

// ---------- Content: Stereo Challenges, Daily Dual, Endless Sync ----------

function buildQueue(seed, n) {
  return createBag(seed).sequence(n);
}

// Challenge specs. Boards are bottom-aligned rows. Goals are verified by the solver.
export const CHALLENGE_SPECS = [
  { id: 1, name: "Phase Check", teaches: "One controller, two wells. Fill the gaps in sync.", seed: "stereo-1", drops: 4, startMode: "sync",
    left: ["###.###", "###.###"], right: ["###.###", "###.###"], goal: { type: "lines", count: 4 } },
  { id: 2, name: "Mirror Image", teaches: "Toggle Invert-Mirror so the right piece flips into its gap.", seed: "stereo-2", drops: 5, startMode: "sync",
    left: ["##...##", "##...##", "###.###"], right: ["##...##", "##...##", "###.###"], goal: { type: "lines", count: 4 } },
  { id: 3, name: "Split Signal", teaches: "Asymmetric wells: sync helps one side, invert the other.", seed: "stereo-3", drops: 6, startMode: "sync",
    left: ["####.##", "####.##", "###..##"], right: ["##.####", "##.####", "##..###"], goal: { type: "linesEach", count: 2 } },
  { id: 4, name: "Three-Drop Window", teaches: "Clear left, then right within three drops for Stereo Overdrive.", seed: "stereo-4", drops: 6, startMode: "sync",
    left: ["###.###", "###.###", "##..###", "##..###"], right: ["###..##", "###..##", "###.###", "###.###"], goal: { type: "overdrive", count: 1 } },
  { id: 5, name: "Counterphase", teaches: "Staggered stacks reward switching modes mid-run.", seed: "stereo-5", drops: 7, startMode: "invert",
    left: ["##.##.#", "##.##.#", "###.###", "#.###.#"], right: ["#.##.##", "#.##.##", "###.###", "#.###.#"], goal: { type: "overdrive", count: 1 } },
  { id: 6, name: "Dual Trace", teaches: "Keep both channels flat while hunting clears.", seed: "stereo-6", drops: 8, startMode: "sync",
    left: ["#.###.#", "##.##.#", "###..##", "###.###", "##.####"], right: ["#.###.#", "#.##.##", "##..###", "###.###", "####.##"], goal: { type: "lines", count: 6 } },
  { id: 7, name: "Overdrive Chain", teaches: "Chain two Stereo Overdrives back to back.", seed: "stereo-7", drops: 9, startMode: "sync",
    left: ["###.###", "###.###", "##.###.", "##.###.", "###.###"], right: ["###.###", "###.###", ".###.##", ".###.##", "###.###"], goal: { type: "overdrive", count: 2 } },
  { id: 8, name: "Master Channel", teaches: "Deep asymmetric stacks, tight drop budget.", seed: "stereo-8", drops: 10, startMode: "invert",
    left: ["##.##.#", "#.###.#", "##..###", "###.###", "#.###.#", "##.####"], right: ["#.##.##", "#.###.#", "###..##", "###.###", "#.###.#", "####.##"], goal: { type: "linesEach", count: 3 } }
];

function materialize(spec, extra = {}) {
  return {
    id: spec.id,
    name: spec.name,
    teaches: spec.teaches,
    seed: spec.seed,
    queue: buildQueue(spec.seed, spec.drops + 2),
    left: boardFromRows(spec.left),
    right: boardFromRows(spec.right),
    goal: spec.goal,
    dropBudget: spec.drops,
    startMode: spec.startMode,
    ...extra
  };
}

const challengeCache = new Map();
export function getChallenge(id) {
  const spec = CHALLENGE_SPECS.find((c) => c.id === Number(id));
  if (!spec) return null;
  if (challengeCache.has(spec.id)) return challengeCache.get(spec.id);
  const ch = materialize(spec, { mode: "challenge", key: "challenge:" + spec.id });
  const sol = solve(ch);
  ch.solution = sol.placements;
  ch.solverSolved = sol.solved;
  ch.par = sol.placements.length;
  challengeCache.set(spec.id, ch);
  return ch;
}

export function dailySeedFor(dateStr) {
  return "gravitydrop-daily-" + dateStr;
}

const dailyCache = new Map();
export function getDaily(dateStr = utcDateKey()) {
  if (dailyCache.has(dateStr)) return dailyCache.get(dateStr);
  const rng = mulberry32(hashString(dailySeedFor(dateStr)));
  // Rules-based generator: build bottom rows with mirrored or offset gaps, deterministic per UTC date.
  const depth = 3 + Math.floor(rng() * 2);
  const leftRows = [], rightRows = [];
  for (let i = 0; i < depth; i++) {
    const gap = Math.floor(rng() * W);
    const gap2 = rng() < 0.5 ? gap : W - 1 - gap;
    const mk = (gpos, extraGap) => {
      let row = "";
      for (let x = 0; x < W; x++) row += x === gpos || x === extraGap ? "." : "#";
      return row;
    };
    const dbl = rng() < 0.35 ? (gap + 1) % W : -1;
    leftRows.push(mk(gap, dbl));
    rightRows.push(mk(gap2, dbl >= 0 ? W - 1 - dbl : -1));
  }
  const goalRoll = rng();
  const goal = goalRoll < 0.4 ? { type: "lines", count: 6 } : goalRoll < 0.75 ? { type: "overdrive", count: 2 } : { type: "linesEach", count: 3 };
  const drops = depth + 6;
  const spec = { id: "daily:" + dateStr, name: "Daily Dual " + dateStr, teaches: "UTC-seeded dual well.", seed: dailySeedFor(dateStr), drops, startMode: rng() < 0.5 ? "sync" : "invert", left: leftRows, right: rightRows, goal };
  let ch = materialize(spec, { mode: "daily", date: dateStr, key: "daily:" + dateStr });
  let sol = solve(ch);
  let attempt = 0;
  // Prefer a meaty par (>= 3). If the goal is solved too fast, escalate it deterministically.
  while (sol.solved && sol.placements.length < 3 && attempt < 4) {
    attempt++;
    const g = ch.goal;
    const harder = g.type === "overdrive" ? { type: "overdrive", count: g.count + 1 } : g.type === "linesEach" ? { type: "linesEach", count: g.count + 1 } : { type: "lines", count: g.count + 2 };
    const trial = { ...ch, goal: harder, dropBudget: ch.dropBudget + 1, queue: buildQueue(spec.seed, ch.dropBudget + 3) };
    const ts = solve(trial);
    if (!ts.solved) break;
    ch = trial; sol = ts;
  }
  while (!sol.solved && attempt < 10) {
    // Relax deterministically until the solver certifies a solution.
    attempt++;
    ch = { ...ch, dropBudget: ch.dropBudget + 1, queue: buildQueue(spec.seed, ch.dropBudget + 3) };
    if (attempt >= 7 && ch.goal.type !== "lines") ch = { ...ch, goal: { type: "lines", count: 3 } };
    sol = solve(ch);
  }
  ch.solution = sol.placements;
  ch.solverSolved = sol.solved;
  ch.par = sol.placements.length;
  ch.relaxations = attempt;
  dailyCache.set(dateStr, ch);
  return ch;
}

export function getEndless(seed = "endless-sync") {
  const s = String(seed).slice(0, 40) || "endless-sync";
  return {
    mode: "endless",
    seed: s,
    queue: buildQueue("gravitydrop-endless-" + s, 140),
    left: emptyBoard(),
    right: emptyBoard(),
    goal: null,
    dropBudget: null,
    startMode: "sync",
    key: "endless:" + s
  };
}

export function scoreRun(game) {
  return { score: game.score, linesL: game.linesL, linesR: game.linesR, drops: game.drops, overdriveCount: game.overdriveCount, bestOverdrive: game.bestOverdrive };
}

export function starsFor(challenge, drops, won) {
  if (!won) return 0;
  if (drops <= challenge.par) return 3;
  if (drops <= challenge.par + 2) return 2;
  return 1;
}

export function buildDailyShareCard(dateStr, daily, result) {
  const lines = (result.linesL || 0) + (result.linesR || 0);
  const bar = (n) => "▰".repeat(Math.min(7, n)) + "▱".repeat(Math.max(0, 7 - Math.min(7, n)));
  const od = result.overdriveCount || 0;
  return [
    "GRAVITYDROP DAILY DUAL " + dateStr,
    "GOAL " + goalLabel(daily.goal),
    (result.won ? "STEREO LOCKED" : "SIGNAL LOST") + " · " + (result.drops || 0) + " DROPS · PAR " + daily.par,
    "L " + bar(result.linesL || 0) + "  R " + bar(result.linesR || 0),
    "LINES " + lines + " · OVERDRIVE ×" + od + " · SCORE " + (result.score || 0),
    "🟩".repeat(Math.min(6, result.linesL || 0)) + "🟧".repeat(Math.min(6, result.linesR || 0)) + (od ? "⚡".repeat(Math.min(4, od)) : "")
  ].join("\n");
}
