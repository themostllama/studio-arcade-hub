// CircuitDrop — rules-based generative PCB trace-tile engine (zero AI, deterministic).
// Isomorphic: runs in Node (server, tests, solver) and in the browser via /shared/circuit.mjs.

export const COLS = 9;
export const ROWS = 14;

// Direction bits.
export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [
  { bit: N, dx: 0, dy: -1, opp: S },
  { bit: E, dx: 1, dy: 0, opp: W },
  { bit: S, dx: 0, dy: 1, opp: N },
  { bit: W, dx: -1, dy: 0, opp: E }
];

export const TYPES = ["straight", "elbow", "tee", "cross"];
const BASE_MASK = { straight: E | W, elbow: N | E, tee: W | N | E, cross: N | E | S | W };

export function rotateMask(mask, turns = 1) {
  let m = mask & 15;
  const t = ((turns % 4) + 4) % 4;
  for (let i = 0; i < t; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function tileMask(tile) {
  if (!tile || tile.type === "block") return 0;
  return rotateMask(BASE_MASK[tile.type], tile.rot || 0);
}

export function makeTile(type, rot = 0) {
  return { type, rot: ((rot % 4) + 4) % 4 };
}

// ---------- deterministic PRNG ----------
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

// ---------- balanced connector bag ----------
// Every bag of 8 holds 3 straights, 3 elbows, 1 T-junction, 1 crossover:
// straights + elbows are never starved (6 of 8), and no connector type
// can be absent for more than 15 consecutive draws.
export const BAG_TEMPLATE = ["straight", "elbow", "straight", "elbow", "straight", "elbow", "tee", "cross"];

export class PieceBag {
  constructor(seed) {
    this.seed = typeof seed === "number" ? seed >>> 0 : hashSeed(seed);
    this.rng = mulberry32(this.seed);
    this.queue = [];
    this.bags = 0;
    this.drawn = 0;
  }
  refill() {
    const bag = BAG_TEMPLATE.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // rotation is cosmetic at spawn but deterministic
    for (const type of bag) this.queue.push({ type, rot: Math.floor(this.rng() * 4) });
    this.bags++;
  }
  next() {
    if (this.queue.length === 0) this.refill();
    this.drawn++;
    const p = this.queue.shift();
    return { type: p.type, rot: p.rot };
  }
  peek(n = 3) {
    while (this.queue.length < n) this.refill();
    return this.queue.slice(0, n).map((p) => ({ type: p.type, rot: p.rot }));
  }
  sequence(n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(this.next());
    return out;
  }
}

// ---------- board helpers ----------
export function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export function cloneBoard(b) {
  return b.map((row) => row.map((c) => (c ? { ...c } : null)));
}

export function dropRow(board, col) {
  for (let y = ROWS - 1; y >= 0; y--) if (!board[y][col]) return y;
  return -1;
}

export function columnHeights(board) {
  const h = [];
  for (let x = 0; x < COLS; x++) {
    let n = 0;
    for (let y = 0; y < ROWS; y++) if (board[y][x]) n++;
    h.push(n);
  }
  return h;
}

// ---------- connectivity ----------
// Crossover: horizontal and vertical copper cross on separate layers (a bridge),
// so W<->E and N<->S are independent nets.
function exitDirs(tile, entryBit) {
  const m = tileMask(tile);
  if (!(m & entryBit)) return [];
  if (tile.type === "cross") {
    if (entryBit === W) return [E];
    if (entryBit === E) return [W];
    if (entryBit === N) return [S];
    return [N];
  }
  return DIRS.filter((d) => d.bit !== entryBit && (m & d.bit)).map((d) => d.bit);
}

/**
 * Flood from the live left power rail through matching copper openings.
 * Returns energized cells and whether the right ground rail is reached.
 */
export function analyzeBoard(board) {
  const energized = new Set(); // "x,y"
  const seen = new Set(); // "x,y,entry"
  const stack = [];
  const groundHits = [];
  for (let y = 0; y < ROWS; y++) {
    const t = board[y][0];
    if (t && (tileMask(t) & W)) stack.push([0, y, W]);
  }
  while (stack.length) {
    const [x, y, entry] = stack.pop();
    const key = x + "," + y + "," + entry;
    if (seen.has(key)) continue;
    seen.add(key);
    const tile = board[y][x];
    energized.add(x + "," + y);
    for (const out of exitDirs(tile, entry)) {
      const d = DIRS.find((q) => q.bit === out);
      const nx = x + d.dx, ny = y + d.dy;
      if (out === E && x === COLS - 1) { groundHits.push([x, y]); continue; }
      if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
      const nb = board[ny][nx];
      if (!nb || !(tileMask(nb) & d.opp)) continue;
      stack.push([nx, ny, d.opp]);
    }
  }
  return { energized: [...energized].map((k) => k.split(",").map(Number)), connected: groundHits.length > 0, groundHits };
}

/** Shortest left-rail -> right-rail route (for the arc animation), as cell coords. */
export function findRoute(board) {
  const prev = new Map();
  const queue = [];
  for (let y = 0; y < ROWS; y++) {
    const t = board[y][0];
    if (t && (tileMask(t) & W)) {
      const k = "0," + y + "," + W;
      prev.set(k, null);
      queue.push([0, y, W]);
    }
  }
  while (queue.length) {
    const [x, y, entry] = queue.shift();
    const key = x + "," + y + "," + entry;
    const tile = board[y][x];
    for (const out of exitDirs(tile, entry)) {
      const d = DIRS.find((q) => q.bit === out);
      if (out === E && x === COLS - 1) {
        const path = [];
        let k = key;
        while (k) { const [px, py] = k.split(",").map(Number); path.push([px, py]); k = prev.get(k); }
        return path.reverse();
      }
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
      const nb = board[ny][nx];
      if (!nb || !(tileMask(nb) & d.opp)) continue;
      const nk = nx + "," + ny + "," + d.opp;
      if (prev.has(nk)) continue;
      prev.set(nk, key);
      queue.push([nx, ny, d.opp]);
    }
  }
  return null;
}

/** Column gravity: tiles fall; insulated block vias stay pinned in place. */
export function applyGravity(board) {
  const out = emptyBoard();
  for (let x = 0; x < COLS; x++) {
    // segments between pinned blocks
    let write = ROWS - 1;
    for (let y = ROWS - 1; y >= 0; y--) {
      const t = board[y][x];
      if (t && t.type === "block") {
        out[y][x] = { ...t };
        write = y - 1;
        continue;
      }
      if (t) {
        while (write >= 0 && out[write][x]) write--;
        if (write >= 0) { out[write][x] = { ...t }; write--; }
      }
    }
  }
  return out;
}

/**
 * Resolve completed circuits repeatedly (chain-gravity avalanches).
 * Returns { board, steps:[{cleared:[[x,y]], energized, chain, route}], chains, clearedCount }.
 */
export function resolveCircuits(board) {
  let b = cloneBoard(board);
  const steps = [];
  let chain = 0;
  let clearedCount = 0;
  for (let guard = 0; guard < 40; guard++) {
    const a = analyzeBoard(b);
    if (!a.connected) break;
    chain++;
    const route = findRoute(b);
    for (const [x, y] of a.energized) b[y][x] = null;
    clearedCount += a.energized.length;
    b = applyGravity(b);
    steps.push({ cleared: a.energized, chain, route });
  }
  return { board: b, steps, chains: chain, clearedCount };
}

export function scoreClear(steps, level = 1) {
  let score = 0;
  for (const s of steps) {
    score += s.cleared.length * 50 * s.chain * level;
    if (s.route) score += Math.max(0, s.route.length - COLS) * 10 * s.chain;
  }
  return score;
}

/** Place a tile by hard-dropping into a column. Returns null if the column is full. */
export function placeTile(board, col, tile) {
  const y = dropRow(board, col);
  if (y < 0) return null;
  const b = cloneBoard(board);
  b[y][col] = { type: tile.type, rot: tile.rot || 0 };
  const res = resolveCircuits(b);
  return { row: y, landed: b, ...res };
}

export function isToppedOut(board) {
  for (let x = 0; x < COLS; x++) if (dropRow(board, x) >= 0) return false;
  return true;
}

// ---------- Board Challenges (procedural + solver verified) ----------
export const CHALLENGE_COUNT = 8;
const CHALLENGE_NAMES = [
  "First Continuity", "Elbow Alley", "Via Field", "Bridge Layer",
  "Split Bus", "Dense Mask", "Thermal Relief", "Final Assembly"
];

function challengeParams(index, salt) {
  const i = Math.max(1, Math.min(CHALLENGE_COUNT, index));
  return {
    index: i,
    blocks: i <= 2 ? 0 : Math.min(7, i - 1),
    par: 0,
    salt
  };
}

function seedBlocks(board, rng, count) {
  let placed = 0, guard = 0;
  while (placed < count && guard++ < 200) {
    const x = 1 + Math.floor(rng() * (COLS - 2));
    const y = ROWS - 1; // bottom row only: pinned beneath the buried filler rows
    if (board[y][x]) continue;
    board[y][x] = { type: "block", rot: 0 };
    placed++;
  }
  return placed;
}

const PATH_ROW = 11; // horizontal bus row used by the constructive generator

function canCarryHorizontal(type) {
  // straight, tee and cross can join west<->east; elbow never joins opposite sides.
  return type === "straight" || type === "tee" || type === "cross";
}

function horizontalRot(type) {
  if (type === "straight") return 0; // base E|W
  if (type === "tee") return 0; // base W|N|E
  return 0;
}

/**
 * Constructive, rules-based solver.
 * Builds a west-east copper bus on PATH_ROW:
 *  - columns with a bottom block already land their first tile on the row above the block,
 *    and fillers raise them to PATH_ROW;
 *  - unblocked columns are filled up to PATH_ROW with buried pieces;
 *  - elbows (which cannot carry a horizontal run) are buried below the bus or stacked above a finished bus tile;
 *  - each bus tile is a straight/tee/cross rotated to join west and east.
 * Returns moves [{col, rot, type}] or null if this queue cannot realize the bus within budget.
 */
export function solveChallenge(board0, queue, { maxDepth = queue.length } = {}) {
  const blocks = [];
  for (let x = 0; x < COLS; x++) blocks.push(board0[ROWS - 1][x] && board0[ROWS - 1][x].type === "block");
  // filler cells needed below PATH_ROW
  const needFill = [];
  for (let x = 0; x < COLS; x++) {
    const firstLanding = blocks[x] ? ROWS - 2 : ROWS - 1;
    needFill.push(Math.max(0, firstLanding - PATH_ROW));
  }
  const filled = Array(COLS).fill(0);
  const busDone = Array(COLS).fill(false);
  const moves = [];
  let nodes = 0;
  const limit = Math.min(maxDepth, queue.length);

  const fillTarget = () => {
    // prefer a column that still needs fillers; choose the one with most remaining so stacks stay even
    let best = -1;
    for (let x = 0; x < COLS; x++) {
      if (filled[x] < needFill[x] && (best < 0 || (needFill[x] - filled[x]) > (needFill[best] - filled[best]))) best = x;
    }
    return best;
  };
  const busTarget = () => {
    for (let x = 0; x < COLS; x++) if (!busDone[x] && filled[x] >= needFill[x]) return x;
    return -1;
  };
  const dumpTarget = () => {
    for (let x = 0; x < COLS; x++) if (busDone[x]) return x;
    return -1;
  };

  for (let i = 0; i < limit; i++) {
    if (busDone.every(Boolean)) break;
    const piece = queue[i];
    nodes++;
    let col = -1;
    let rot = 0;
    if (canCarryHorizontal(piece.type)) {
      const b = busTarget();
      if (b >= 0) { col = b; rot = horizontalRot(piece.type); busDone[b] = true; }
      else {
        const f = fillTarget();
        if (f >= 0) { col = f; filled[f]++; }
        else { const d = dumpTarget(); if (d >= 0) col = d; }
      }
    } else {
      // elbow or anything that cannot join west-east: bury or dump
      const f = fillTarget();
      if (f >= 0) { col = f; filled[f]++; rot = 1; }
      else { const d = dumpTarget(); if (d >= 0) { col = d; rot = 1; } }
    }
    if (col < 0) return { solved: false, moves: null, depth: i, nodes };
    moves.push({ col, rot, type: piece.type });
  }
  if (!busDone.every(Boolean)) return { solved: false, moves: null, depth: limit, nodes };
  return { solved: true, moves, depth: moves.length, nodes };
}

export function replayMoves(board0, moves) {
  let b = cloneBoard(board0);
  let circuits = 0, cleared = 0, score = 0, maxChain = 0;
  for (const mv of moves || []) {
    const r = placeTile(b, mv.col, { type: mv.type, rot: mv.rot });
    if (!r) return { ok: false, circuits };
    b = r.board;
    if (r.chains) { circuits += r.chains; cleared += r.clearedCount; score += scoreClear(r.steps); maxChain = Math.max(maxChain, r.chains); }
  }
  return { ok: circuits > 0, circuits, cleared, score, maxChain, board: b };
}

function generateVerified(seedLabel, index, opts = {}) {
  const params = challengeParams(index, seedLabel);
  const budget = opts.budget || 34;
  for (let attempt = 0; attempt < 80; attempt++) {
    const rng = mulberry32(hashSeed(seedLabel + "#" + index + "#" + attempt));
    const board = emptyBoard();
    seedBlocks(board, rng, params.blocks);
    const bag = new PieceBag(seedLabel + ":bag:" + index + ":" + attempt);
    const queue = bag.sequence(budget + 8);
    const sol = solveChallenge(board, queue.slice(0, budget), { maxDepth: budget });
    if (!sol.solved) continue;
    const replay = replayMoves(board, sol.moves);
    // must not already be solved, and the stored solution must actually close a circuit
    if (replay.ok && !analyzeBoard(board).connected) {
      return {
        seed: seedLabel,
        index,
        attempt,
        board,
        queue,
        budget,
        solution: sol.moves,
        par: sol.moves.length,
        solverNodes: sol.nodes,
        name: CHALLENGE_NAMES[index - 1] || "Board " + index
      };
    }
  }
  throw new Error("CircuitDrop generator failed to verify " + seedLabel + " #" + index);
}

const challengeCache = new Map();
export function getChallenge(index, seedLabel = "circuitdrop-boards-v1") {
  const i = Math.max(1, Math.min(CHALLENGE_COUNT, Math.floor(Number(index) || 1)));
  const key = seedLabel + "|" + i;
  if (!challengeCache.has(key)) challengeCache.set(key, generateVerified(seedLabel, i));
  return challengeCache.get(key);
}

export function getDailyChallenge(dateStr = utcDateKey()) {
  const key = "daily|" + dateStr;
  if (!challengeCache.has(key)) {
    const dayNum = Math.floor(Date.UTC(...dateStr.split("-").map(Number).map((v, i) => (i === 1 ? v - 1 : v))) / 86400000);
    const index = 2 + (Math.abs(dayNum) % 5); // daily difficulty 2..6
    const ch = generateVerified("daily-pcb:" + dateStr, index, { budget: 34 });
    ch.date = dateStr;
    ch.name = "Daily PCB " + dateStr;
    challengeCache.set(key, ch);
  }
  return challengeCache.get(key);
}

export function buildDailyShareCard({ date, solved, pieces, par, score, chains, streak = 0 }) {
  const marks = solved ? "🟩".repeat(Math.min(6, Math.max(1, chains || 1))) : "⬛";
  const eff = solved ? (pieces <= par ? "PERFECT" : "+" + (pieces - par) + " over par") : "OPEN";
  return [
    "CircuitDrop Daily PCB " + date,
    marks + " " + (solved ? "CIRCUIT CLOSED" : "NO CONTINUITY"),
    "Pieces " + pieces + " · Par " + par + " · " + eff,
    "Score " + score + " · Streak " + streak,
    "#CircuitDrop"
  ].join("\n");
}

export function starsFor(solved, pieces, par) {
  if (!solved) return 0;
  if (pieces <= par) return 3;
  if (pieces <= par + 3) return 2;
  return 1;
}
