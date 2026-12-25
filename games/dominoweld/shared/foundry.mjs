// DominoWeld — rules-based generative foundry engine (zero AI).
// Isomorphic: runs in Node (server, tests, solver) and the browser (served at /shared/foundry.mjs).
// Deterministic seeded piece generator, dual-cell domino physics, cascade welding, bar clears.

export const COLS = 6;
export const ROWS = 12;
export const SPAWN_VALUES = [2, 4, 8, 16];
export const MAX_INGOT = 64;

// ---------------------------------------------------------------- PRNG
export function hashString(str) {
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

// ---------------------------------------------------------------- pieces
// A piece is { a, b }: a is the anchor half, b the other half.
// rot 0: horizontal, a left,  b right
// rot 1: vertical,   a top,   b bottom
// rot 2: horizontal, b left,  a right
// rot 3: vertical,   b top,   a bottom
export function pieceCells(piece, x, y, rot) {
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return [{ x, y, v: piece.a }, { x: x + 1, y, v: piece.b }];
  if (r === 1) return [{ x, y, v: piece.a }, { x, y: y + 1, v: piece.b }];
  if (r === 2) return [{ x, y, v: piece.b }, { x: x + 1, y, v: piece.a }];
  return [{ x, y, v: piece.b }, { x, y: y + 1, v: piece.a }];
}

export function isHorizontal(rot) {
  return (((rot % 4) + 4) % 4) % 2 === 0;
}

export function generatePieces(seed, count, opts = {}) {
  const rng = mulberry32(typeof seed === "number" ? seed : hashString(seed));
  const weights = opts.weights || [0.4, 0.3, 0.2, 0.1];
  const matchBias = opts.matchBias ?? 0.22;
  const pick = () => {
    const r = rng();
    let acc = 0;
    for (let i = 0; i < SPAWN_VALUES.length; i++) {
      acc += weights[i];
      if (r < acc) return SPAWN_VALUES[i];
    }
    return SPAWN_VALUES[SPAWN_VALUES.length - 1];
  };
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = pick();
    const b = rng() < matchBias ? a : pick();
    out.push({ a, b });
  }
  return out;
}

// ---------------------------------------------------------------- board
export function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

export function cloneBoard(b) {
  return b.map((row) => row.slice());
}

export function boardKey(b) {
  let s = "";
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) s += b[r][c].toString(36) + ",";
  return s;
}

export function collides(board, cells) {
  for (const c of cells) {
    if (c.x < 0 || c.x >= COLS || c.y >= ROWS) return true;
    if (c.y >= 0 && board[c.y][c.x]) return true;
  }
  return false;
}

export function columnHeights(board) {
  const h = Array(COLS).fill(0);
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (board[r][c]) { h[c] = ROWS - r; break; }
    }
  }
  return h;
}

// Drop a domino into column placement. Returns landing cells or null if it cannot be placed.
// Horizontal: col is the left column (0..COLS-2). Each half falls independently to rest
// (a split domino straddling a ridge settles each half onto its own column).
// Vertical: col is the column (0..COLS-1); the lower half lands first, the upper stacks on it.
export function dropPlacement(board, piece, rot, col) {
  const r = ((rot % 4) + 4) % 4;
  if (isHorizontal(r)) {
    if (col < 0 || col > COLS - 2) return null;
    const left = r === 0 ? piece.a : piece.b;
    const right = r === 0 ? piece.b : piece.a;
    const land = (c) => {
      for (let y = ROWS - 1; y >= 0; y--) if (!board[y][c]) return y;
      return -1;
    };
    const yl = land(col);
    const yr = land(col + 1);
    if (yl < 0 || yr < 0) return null;
    return [{ x: col, y: yl, v: left }, { x: col + 1, y: yr, v: right }];
  }
  if (col < 0 || col >= COLS) return null;
  const top = r === 1 ? piece.a : piece.b;
  const bottom = r === 1 ? piece.b : piece.a;
  let yb = -1;
  for (let y = ROWS - 1; y >= 0; y--) if (!board[y][col]) { yb = y; break; }
  if (yb < 1) return null; // need a cell above for the top half
  return [{ x: col, y: yb, v: bottom }, { x: col, y: yb - 1, v: top }];
}

export function applyGravity(board) {
  let moved = 0;
  for (let c = 0; c < COLS; c++) {
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board[r][c]) {
        if (write !== r) { board[write][c] = board[r][c]; board[r][c] = 0; moved++; }
        write--;
      }
    }
    for (let r = write; r >= 0; r--) board[r][c] = 0;
  }
  return moved;
}

// One weld wave: deterministic matching of equal adjacent ingots.
// Pass 1 pairs vertical neighbours bottom-up; pass 2 pairs horizontal neighbours left-to-right, bottom-up.
// The survivor is the lower cell (vertical) or the left cell (horizontal); the partner cell empties.
export function weldWave(board) {
  const used = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const welds = [];
  for (let r = ROWS - 1; r >= 1; r--) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      if (!v || v >= MAX_INGOT || used[r][c] || used[r - 1][c]) continue;
      if (board[r - 1][c] === v) {
        used[r][c] = used[r - 1][c] = true;
        welds.push({ axis: "v", from: { r: r - 1, c }, to: { r, c }, value: v, result: v * 2 });
      }
    }
  }
  for (let r = ROWS - 1; r >= 0; r--) {
    for (let c = 0; c < COLS - 1; c++) {
      const v = board[r][c];
      if (!v || v >= MAX_INGOT || used[r][c] || used[r][c + 1]) continue;
      if (board[r][c + 1] === v) {
        used[r][c] = used[r][c + 1] = true;
        welds.push({ axis: "h", from: { r, c: c + 1 }, to: { r, c }, value: v, result: v * 2 });
      }
    }
  }
  for (const w of welds) {
    board[w.from.r][w.from.c] = 0;
    board[w.to.r][w.to.c] = w.result;
  }
  return welds;
}

export function fullRows(board) {
  const rows = [];
  for (let r = 0; r < ROWS; r++) if (board[r].every((v) => v > 0)) rows.push(r);
  return rows;
}

export function rowsWith64(board) {
  const rows = [];
  for (let r = 0; r < ROWS; r++) if (board[r].includes(MAX_INGOT)) rows.push(r);
  return rows;
}

// Resolve cascades after a lock. Returns { board, events, stats }.
// stats: { score, welds, bars, bars64, maxChain, maxIngot, alloy }
export function resolveBoard(input) {
  const board = cloneBoard(input);
  const events = [];
  const stats = { score: 0, welds: 0, bars: 0, bars64: 0, maxChain: 0, maxIngot: 0, alloy: 0 };
  let chain = 0;
  applyGravity(board);
  for (let guard = 0; guard < 200; guard++) {
    const welds = weldWave(board);
    if (welds.length) {
      chain++;
      stats.maxChain = Math.max(stats.maxChain, chain);
      let gained = 0;
      for (const w of welds) {
        gained += w.result * chain;
        stats.welds++;
        stats.maxIngot = Math.max(stats.maxIngot, w.result);
      }
      stats.score += gained;
      events.push({ type: "weld", chain, welds, gained, board: cloneBoard(board) });
      applyGravity(board);
    }
    const hot = rowsWith64(board);
    const full = fullRows(board);
    const rows = [...new Set([...hot, ...full])].sort((a, b) => a - b);
    if (rows.length) {
      chain++;
      stats.maxChain = Math.max(stats.maxChain, chain);
      let alloy = 0;
      const cleared = rows.map((r) => { const vals = board[r].slice(); alloy += vals.reduce((s, v) => s + v, 0); return { r, vals }; });
      // Multi-bar clears compound: 1 bar x1, 2 bars x1.5, 3 bars x2 ...
      const score = Math.round((600 * rows.length + alloy * 2) * chain * (1 + (rows.length - 1) * 0.5));
      for (const r of rows) board[r] = Array(COLS).fill(0);
      stats.bars += rows.length;
      stats.bars64 += hot.length;
      stats.alloy += alloy;
      stats.score += score;
      events.push({ type: "clear", chain, rows: cleared, hot64: hot, full, gained: score, board: cloneBoard(board) });
      applyGravity(board);
      continue;
    }
    if (!welds.length) break;
  }
  return { board, events, stats };
}

// Place a domino (placement semantics) and resolve. Returns null if illegal.
export function placeAndResolve(board, piece, rot, col) {
  const cells = dropPlacement(board, piece, rot, col);
  if (!cells) return null;
  const b = cloneBoard(board);
  for (const c of cells) b[c.y][c.x] = c.v;
  const res = resolveBoard(b);
  return { cells, locked: b, ...res };
}

export function legalPlacements(board, piece) {
  const out = [];
  for (let rot = 0; rot < 4; rot++) {
    const max = isHorizontal(rot) ? COLS - 2 : COLS - 1;
    for (let col = 0; col <= max; col++) {
      if (dropPlacement(board, piece, rot, col)) out.push({ rot, col });
    }
  }
  return out;
}

export function isToppedOut(board) {
  return board[0].some((v) => v > 0) || board[1].some((v) => v > 0);
}

// ---------------------------------------------------------------- goals
export function emptyStats() {
  return { score: 0, welds: 0, bars: 0, bars64: 0, maxChain: 0, maxIngot: 0, alloy: 0, pieces: 0 };
}

export function addStats(total, s) {
  total.score += s.score;
  total.welds += s.welds;
  total.bars += s.bars;
  total.bars64 += s.bars64;
  total.alloy += s.alloy;
  total.maxChain = Math.max(total.maxChain, s.maxChain);
  total.maxIngot = Math.max(total.maxIngot, s.maxIngot);
  return total;
}

export function goalProgress(goal, stats) {
  switch (goal.type) {
    case "bars": return Math.min(stats.bars, goal.target);
    case "score": return Math.min(stats.score, goal.target);
    case "ingot": return Math.min(stats.maxIngot, goal.target);
    case "chain": return Math.min(stats.maxChain, goal.target);
    case "welds": return Math.min(stats.welds, goal.target);
    default: return 0;
  }
}

export function goalMet(goal, stats) {
  return goalProgress(goal, stats) >= goal.target;
}

export function goalLabel(goal) {
  switch (goal.type) {
    case "bars": return "CLEAR " + goal.target + " MOLTEN BAR" + (goal.target === 1 ? "" : "S");
    case "score": return "FORGE " + goal.target + " ALLOY PTS";
    case "ingot": return "WELD A " + goal.target + " INGOT";
    case "chain": return "CHAIN x" + goal.target + " WELD CASCADE";
    case "welds": return "MAKE " + goal.target + " WELDS";
    default: return "";
  }
}

// ---------------------------------------------------------------- Foundry Orders (campaign)
export const ORDERS = [
  { id: 1, name: "First Pour",        seed: "order-1-first-pour",   pieceLimit: 14, goal: { type: "welds", target: 4 },  teaches: "Drop matching halves side by side to weld 2+2 into 4." },
  { id: 2, name: "Twin Crucibles",    seed: "order-2-twin",         pieceLimit: 16, goal: { type: "ingot", target: 8 },  teaches: "Stack welds: a 4 welded onto a 4 forges an 8." },
  { id: 3, name: "Slag Line",         seed: "order-3-slag-line",    pieceLimit: 20, goal: { type: "bars", target: 1 },   teaches: "Fill all six mold columns in one row to tap a molten bar." },
  { id: 4, name: "Chain Hammer",      seed: "order-4-chain",        pieceLimit: 22, goal: { type: "chain", target: 3 },  teaches: "Set up welds that fall into new matches: cascades multiply score." },
  { id: 5, name: "Alloy Quota",       seed: "order-5-alloy",        pieceLimit: 24, goal: { type: "score", target: 900 }, teaches: "Balance welds and bar clears to hit the alloy quota." },
  { id: 6, name: "White-Hot Billet",  seed: "order-6-billet",       pieceLimit: 30, goal: { type: "ingot", target: 32 }, teaches: "Climb the ingot ladder toward the white-hot 64." },
  { id: 7, name: "Double Tap",        seed: "order-7-double-tap",   pieceLimit: 30, goal: { type: "bars", target: 3 },   teaches: "Clear several bars before the mold fills." },
  { id: 8, name: "Master Founder",    seed: "order-8-master",       pieceLimit: 36, goal: { type: "bars", target: 4 },   teaches: "Forge a 64 or fill rows: every bar clear is an alloy combo." }
];

export function getOrder(id) {
  const spec = ORDERS.find((o) => o.id === Number(id));
  if (!spec) return null;
  return { ...spec, mode: "orders", pieces: generatePieces(spec.seed, spec.pieceLimit + 2) };
}

export const DAILY_PIECE_LIMIT = 30;
export const DAILY_GOAL = { type: "bars", target: 3 };

export function getDailyPour(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const seed = hashString("dominoweld-daily-pour|" + date);
  return {
    mode: "daily",
    date,
    seed,
    name: "Daily Pour " + date,
    pieceLimit: DAILY_PIECE_LIMIT,
    goal: { ...DAILY_GOAL },
    pieces: generatePieces(seed, DAILY_PIECE_LIMIT + 2)
  };
}

export function getEndless(seed = "smelt") {
  const s = hashString("dominoweld-endless|" + String(seed));
  return { mode: "endless", seed: String(seed), seedNum: s, name: "Endless Smelt", pieceLimit: Infinity, goal: null, pieces: generatePieces(s, 400) };
}

// ---------------------------------------------------------------- solver (beam search, deterministic)
function heuristic(board, stats, goal) {
  const h = columnHeights(board);
  const maxH = Math.max(...h);
  const agg = h.reduce((s, v) => s + v, 0);
  let bump = 0;
  for (let c = 0; c < COLS - 1; c++) bump += Math.abs(h[c] - h[c + 1]);
  // near-matches: equal neighbours separated by nothing, and rows close to full
  let pairs = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const v = board[r][c];
    if (!v) continue;
    if (c + 1 < COLS && board[r][c + 1] === v) pairs++;
    if (r + 1 < ROWS && board[r + 1][c] === v) pairs++;
  }
  let rowFill = 0;
  for (let r = ROWS - 1; r >= ROWS - 5; r--) rowFill += board[r].filter(Boolean).length;
  let s = stats.score * 0.6 + stats.bars * 900 + stats.maxIngot * 6 + stats.welds * 8 + pairs * 12 + rowFill * 6;
  s -= agg * 3 + bump * 4 + (maxH >= ROWS - 3 ? (maxH - (ROWS - 4)) * 120 : 0);
  if (goal) {
    const p = goalProgress(goal, stats);
    s += p * (goal.type === "score" ? 0.5 : 250);
  }
  return s;
}

export function solveChallenge(challenge, opts = {}) {
  const beamWidth = opts.beamWidth || 60;
  const limit = Number.isFinite(challenge.pieceLimit) ? challenge.pieceLimit : (opts.maxPieces || 60);
  let beam = [{ board: emptyBoard(), stats: emptyStats(), moves: [] }];
  for (let i = 0; i < limit; i++) {
    const piece = challenge.pieces[i];
    const next = [];
    const seen = new Set();
    for (const node of beam) {
      for (const mv of legalPlacements(node.board, piece)) {
        const res = placeAndResolve(node.board, piece, mv.rot, mv.col);
        if (!res) continue;
        const stats = addStats({ ...node.stats }, res.stats);
        stats.pieces = i + 1;
        const moves = node.moves.concat([{ rot: mv.rot, col: mv.col }]);
        if (challenge.goal && goalMet(challenge.goal, stats)) {
          return { solved: true, piecesUsed: i + 1, moves, stats, board: res.board };
        }
        if (isToppedOut(res.board)) continue;
        const key = boardKey(res.board) + "|" + stats.bars + "|" + stats.maxChain + "|" + stats.maxIngot;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ board: res.board, stats, moves, h: heuristic(res.board, stats, challenge.goal) });
      }
    }
    if (!next.length) return { solved: false, reason: "topped out", piecesUsed: i, moves: [], stats: beam[0]?.stats };
    next.sort((a, b) => b.h - a.h);
    beam = next.slice(0, beamWidth);
    if (!challenge.goal && i === limit - 1) {
      return { solved: true, piecesUsed: limit, moves: beam[0].moves, stats: beam[0].stats, board: beam[0].board };
    }
  }
  const best = beam[0];
  return { solved: !challenge.goal, reason: "piece limit", piecesUsed: limit, moves: best.moves, stats: best.stats, board: best.board };
}

// Replay a move list; returns final stats and whether the goal was met (and never topped out early).
export function replayMoves(challenge, moves) {
  let board = emptyBoard();
  const stats = emptyStats();
  for (let i = 0; i < moves.length; i++) {
    const piece = challenge.pieces[i];
    if (!piece) return { ok: false, reason: "no piece", stats };
    const res = placeAndResolve(board, piece, moves[i].rot, moves[i].col);
    if (!res) return { ok: false, reason: "illegal placement at " + i, stats };
    board = res.board;
    addStats(stats, res.stats);
    stats.pieces = i + 1;
    if (challenge.goal && goalMet(challenge.goal, stats)) return { ok: true, goalMet: true, stats, board, piecesUsed: i + 1 };
    if (isToppedOut(board)) return { ok: false, reason: "topped out at " + i, stats, board };
  }
  return { ok: true, goalMet: challenge.goal ? goalMet(challenge.goal, stats) : true, stats, board, piecesUsed: moves.length };
}

// ---------------------------------------------------------------- share card
export function buildShareCard(date, stats, goal, solved) {
  const target = goal ? goal.target : 0;
  const bars = Math.min(stats.bars, 10);
  const barLine = "▰".repeat(bars) + "▱".repeat(Math.max(0, target - bars));
  return [
    "DOMINOWELD · DAILY POUR " + date,
    (solved ? "FORGED" : "COOLED") + " · BARS " + stats.bars + "/" + target + " · " + stats.pieces + " DOMINOES",
    barLine,
    "ALLOY " + stats.score + " · BEST CHAIN x" + stats.maxChain + " · TOP INGOT " + (stats.maxIngot || 2)
  ].join("\n");
}

export function starsFor(challenge, stats, piecesUsed) {
  if (!challenge.goal || !goalMet(challenge.goal, stats)) return 0;
  const limit = challenge.pieceLimit;
  if (piecesUsed <= Math.ceil(limit * 0.6)) return 3;
  if (piecesUsed <= Math.ceil(limit * 0.85)) return 2;
  return 1;
}

// ---------------------------------------------------------------- live falling session (shared by client + server replay)
export function createSession(challenge) {
  const s = {
    challenge,
    board: emptyBoard(),
    index: 0,
    active: null,
    stats: emptyStats(),
    status: "playing", // playing | won | lost
    moves: [],
    lastEvents: []
  };
  spawnNext(s);
  return s;
}

export function spawnNext(s) {
  const limit = s.challenge.pieceLimit;
  if (Number.isFinite(limit) && s.index >= limit) {
    s.active = null;
    s.status = s.challenge.goal && goalMet(s.challenge.goal, s.stats) ? "won" : "lost";
    return false;
  }
  const piece = s.challenge.pieces[s.index];
  if (!piece) { s.active = null; s.status = "lost"; return false; }
  const active = { piece, x: 2, y: 0, rot: 0 };
  if (collides(s.board, pieceCells(piece, active.x, active.y, active.rot))) {
    s.active = null;
    s.status = "lost";
    return false;
  }
  s.active = active;
  return true;
}

export function moveActive(s, dx) {
  if (!s.active || s.status !== "playing") return false;
  const a = s.active;
  if (collides(s.board, pieceCells(a.piece, a.x + dx, a.y, a.rot))) return false;
  a.x += dx;
  return true;
}

const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0], [-1, -1], [1, -1]];

export function rotateActive(s, dir = 1) {
  if (!s.active || s.status !== "playing") return false;
  const a = s.active;
  const rot = (a.rot + dir + 4) % 4;
  for (const [kx, ky] of KICKS) {
    const x = a.x + kx;
    const y = a.y + ky;
    const cells = pieceCells(a.piece, x, y, rot);
    if (cells.some((c) => c.y < 0)) continue;
    if (!collides(s.board, cells)) { a.x = x; a.y = y; a.rot = rot; return true; }
  }
  return false;
}

export function activeGrounded(s) {
  if (!s.active) return false;
  const a = s.active;
  return collides(s.board, pieceCells(a.piece, a.x, a.y + 1, a.rot));
}

export function stepDown(s) {
  if (!s.active || s.status !== "playing") return false;
  if (activeGrounded(s)) return false;
  s.active.y++;
  return true;
}

export function ghostCells(s) {
  if (!s.active) return [];
  const a = s.active;
  let y = a.y;
  while (!collides(s.board, pieceCells(a.piece, a.x, y + 1, a.rot))) y++;
  return pieceCells(a.piece, a.x, y, a.rot);
}

// Lock the active domino where it is (after hard drop or gravity). Rigid landing, then
// unsupported halves settle via gravity inside resolveBoard. Returns resolution events.
export function lockActive(s) {
  if (!s.active || s.status !== "playing") return null;
  const a = s.active;
  const cells = pieceCells(a.piece, a.x, a.y, a.rot);
  if (cells.some((c) => c.y < 0)) {
    s.status = "lost";
    s.active = null;
    return { events: [], stats: emptyStats(), toppedOut: true };
  }
  for (const c of cells) s.board[c.y][c.x] = c.v;
  s.moves.push({ rot: a.rot, col: a.x, y: a.y, live: true });
  const res = resolveBoard(s.board);
  s.board = res.board;
  addStats(s.stats, res.stats);
  s.stats.pieces++;
  s.index++;
  s.lastEvents = res.events;
  s.active = null;
  if (s.challenge.goal && goalMet(s.challenge.goal, s.stats)) {
    s.status = "won";
  } else if (isToppedOut(s.board)) {
    s.status = "lost";
  } else {
    spawnNext(s);
  }
  return { events: res.events, stats: res.stats, cells, status: s.status };
}

export function hardDrop(s) {
  if (!s.active || s.status !== "playing") return null;
  while (stepDown(s)) { /* fall */ }
  return lockActive(s);
}

// Replay a recorded live move list [{rot, col, y}] exactly as the client played it.
export function replayLiveMoves(challenge, moves) {
  const s = createSession(challenge);
  for (let i = 0; i < moves.length; i++) {
    if (s.status !== "playing" || !s.active) break;
    const m = moves[i] || {};
    const rot = ((Math.floor(Number(m.rot)) % 4) + 4) % 4;
    const col = Math.floor(Number(m.col));
    const y = Math.floor(Number(m.y));
    if (!Number.isInteger(col) || !Number.isInteger(y)) return { ok: false, reason: "bad move " + i, session: s };
    const cells = pieceCells(s.active.piece, col, y, rot);
    if (cells.some((c) => c.y < 0) || collides(s.board, cells)) return { ok: false, reason: "illegal lock " + i, session: s };
    if (!collides(s.board, pieceCells(s.active.piece, col, y + 1, rot))) return { ok: false, reason: "lock not resting " + i, session: s };
    s.active = { piece: s.active.piece, x: col, y, rot };
    lockActive(s);
  }
  return { ok: true, session: s };
}
