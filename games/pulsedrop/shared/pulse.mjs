// PulseDrop — isomorphic rules engine (zero deps, zero AI).
// 14x10 OLED well, falling 2x2 dual-polarity tiles, tempo-synced Timeline Scanline.

export const COLS = 14;
export const ROWS = 10;
export const EMPTY = 0;
export const ORANGE = 1;
export const CYAN = 2;

export const BPM = 120;
export const BEAT_MS = 60000 / BPM;
export const SWEEP_BEATS = 16; // 4 bars of 4/4
export const SWEEP_MS = BEAT_MS * SWEEP_BEATS;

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

export function addDaysUtc(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const TILE_PATTERNS = (() => {
  const out = [];
  for (let m = 0; m < 16; m++) {
    out.push([(m >> 3) & 1 ? CYAN : ORANGE, (m >> 2) & 1 ? CYAN : ORANGE, (m >> 1) & 1 ? CYAN : ORANGE, m & 1 ? CYAN : ORANGE]);
  }
  return out;
})();

function tileWeight(tile, bias) {
  const o = tile.filter((c) => c === ORANGE).length;
  const lopsided = o !== 2;
  const solid = o === 0 || o === 4;
  return 1 + bias * (lopsided ? 2 : 0) + bias * (solid ? 1 : 0);
}

/** Deterministic seeded tile bag: weighted-shuffled 16-pattern bags, refilled as drawn. */
export function createTileBag(seed, { bias = 0.35 } = {}) {
  const rng = mulberry32(typeof seed === "number" ? seed : hashString(seed));
  let bag = [];
  function refill() {
    const keyed = TILE_PATTERNS.map((t) => ({ t, k: Math.pow(rng(), 1 / tileWeight(t, bias)) }));
    keyed.sort((a, b) => b.k - a.k);
    bag = keyed.map((x) => x.t.slice());
  }
  return {
    next() {
      if (bag.length === 0) refill();
      return bag.pop().slice();
    }
  };
}

export function sequenceFromSeed(seed, count, opts) {
  const bag = createTileBag(seed, opts);
  const seq = [];
  for (let i = 0; i < count; i++) seq.push(bag.next());
  return seq;
}

export function emptyBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(EMPTY));
}
export function cloneBoard(b) {
  return b.map((r) => r.slice());
}
export function boardKey(b) {
  let s = "";
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) s += b[r][c];
  return s;
}
export function countCells(b) {
  let n = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (b[r][c]) n++;
  return n;
}
export function columnHeights(b) {
  const h = new Array(COLS).fill(0);
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (b[r][c]) { h[c] = ROWS - r; break; }
    }
  }
  return h;
}

/** Rotate a 2x2 tile clockwise n times. [tl, tr, bl, br] */
export function rotateTile(tile, n = 1) {
  let [tl, tr, bl, br] = tile;
  const k = ((n % 4) + 4) % 4;
  for (let i = 0; i < k; i++) [tl, tr, bl, br] = [bl, tl, br, tr];
  return [tl, tr, bl, br];
}

export const MAX_X = COLS - 2;

/** Row index of the top half of a 2x2 tile resting in column x. Negative => cannot fit. */
export function landingRow(board, x) {
  let y = -2;
  while (y + 1 < ROWS - 1) {
    const ny = y + 1;
    const r1 = ny + 1;
    const hit = (ny >= 0 && (board[ny][x] || board[ny][x + 1])) || (board[r1][x] || board[r1][x + 1]);
    if (hit) break;
    y = ny;
  }
  return y;
}

export function dropTile(board, tile, x) {
  if (!Number.isInteger(x) || x < 0 || x > MAX_X) return null;
  const y = landingRow(board, x);
  if (y < 0) return null;
  const b = cloneBoard(board);
  b[y][x] = tile[0];
  b[y][x + 1] = tile[1];
  b[y + 1][x] = tile[2];
  b[y + 1][x + 1] = tile[3];
  return { board: b, y };
}

export function applyGravity(board) {
  const b = emptyBoard();
  for (let c = 0; c < COLS; c++) {
    let w = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board[r][c]) { b[w][c] = board[r][c]; w--; }
    }
  }
  return b;
}

function columnSolid(board, c, r0, r1, p) {
  for (let r = r0; r <= r1; r++) if (board[r][c] !== p) return false;
  return true;
}

/**
 * marked[r][c] is true if the cell belongs to any solid monochromatic rectangle >= 2x2.
 * rects lists maximal such rectangles (for combo counting).
 */
export function detectRectangles(board) {
  const marked = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const all = [];
  for (let r0 = 0; r0 < ROWS - 1; r0++) {
    for (let r1 = r0 + 1; r1 < ROWS; r1++) {
      let c = 0;
      while (c < COLS) {
        const p = board[r0][c];
        if (!p || !columnSolid(board, c, r0, r1, p)) { c++; continue; }
        let e = c;
        while (e + 1 < COLS && columnSolid(board, e + 1, r0, r1, p)) e++;
        if (e - c + 1 >= 2) all.push({ pol: p, r0, c0: c, r1, c1: e, w: e - c + 1, h: r1 - r0 + 1 });
        c = e + 1;
      }
    }
  }
  for (const rc of all) {
    for (let r = rc.r0; r <= rc.r1; r++) for (let c = rc.c0; c <= rc.c1; c++) marked[r][c] = true;
  }
  const rects = all.filter((a) => !all.some((b) => b !== a && b.pol === a.pol && b.r0 <= a.r0 && b.r1 >= a.r1 && b.c0 <= a.c0 && b.c1 >= a.c1));
  return { marked, rects, all };
}

export function countMarked(marked) {
  let n = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (marked[r][c]) n++;
  return n;
}

export function emptyFlags() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
}

/** Union newly detected rectangle cells into persistent armed flags. Returns newly armed count. */
export function armMarks(board, flags) {
  const det = detectRectangles(board);
  let added = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (det.marked[r][c] && board[r][c] && !flags[r][c]) { flags[r][c] = true; added++; }
  }
  return { added, rects: det.rects };
}

/** Gravity that carries armed flags down with their cells. */
export function gravityWithFlags(board, flags) {
  const b = emptyBoard();
  const f = emptyFlags();
  for (let c = 0; c < COLS; c++) {
    let w = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board[r][c]) {
        b[w][c] = board[r][c];
        f[w][c] = !!flags[r][c];
        w--;
      }
    }
  }
  return { board: b, flags: f };
}

/**
 * Sweep one column: armed cells in that column vaporize. Gravity carries flags.
 * Then rectangles newly formed by the fall are armed, so the same beam can catch
 * them in columns it has not crossed yet. flags is mutated.
 */
export function sweepColumn(board, flags, col) {
  armMarks(board, flags);
  let b = cloneBoard(board);
  const cells = [];
  for (let r = 0; r < ROWS; r++) {
    if (flags[r][col] && b[r][col]) {
      cells.push({ r, c: col, pol: b[r][col] });
      b[r][col] = EMPTY;
      flags[r][col] = false;
    }
  }
  let f = flags.map((row) => row.slice());
  if (cells.length) {
    const g = gravityWithFlags(b, f);
    b = g.board;
    f = g.flags;
  }
  const before = detectRectangles(b).rects;
  armMarks(b, f);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) flags[r][c] = f[r][c];
  return { board: b, cells, rects: before };
}

/**
 * Full left-to-right scanline sweep. flags (optional) carries armed cells from earlier sweeps.
 */
export function sweepScanline(board, flags = null) {
  let b = cloneBoard(board);
  const f = flags ? flags.map((row) => row.slice()) : emptyFlags();
  const events = [];
  let cellsCleared = 0;
  const clearedByCol = [];
  const seenRects = new Set();
  let rectsCleared = 0;
  for (let c = 0; c < COLS; c++) {
    const pre = detectRectangles(b).rects;
    armMarks(b, f);
    // count rectangles whose cells are armed and whose right edge is this column
    for (const rc of pre) {
      const k = [rc.pol, rc.r0, rc.c0, rc.r1, rc.c1].join(":");
      if (rc.c1 === c && !seenRects.has(k)) { seenRects.add(k); rectsCleared++; }
    }
    const armedHere = f.some((row) => row[c]);
    const res = sweepColumn(b, f, c);
    b = res.board;
    if (res.cells.length) {
      cellsCleared += res.cells.length;
      events.push({ col: c, cells: res.cells });
    } else if (armedHere) {
      // nothing
    }
    clearedByCol.push(res.cells.length);
  }
  // rectangles formed mid-sweep and cleared: count cleared groups roughly by right edges
  if (rectsCleared === 0 && cellsCleared > 0) rectsCleared = 1;
  return { board: b, flags: f, cellsCleared, rectsCleared, events, clearedByCol };
}

export function scoreClear({ cellsCleared, rectsCleared, combo, level = 1 }) {
  if (cellsCleared <= 0) return 0;
  const sizeBonus = Math.max(0, cellsCleared - 4 * rectsCleared) * 15;
  return Math.round((cellsCleared * 10 + rectsCleared * 40 + sizeBonus) * Math.max(1, combo) * (1 + (level - 1) * 0.1));
}

// ---------------------------------------------------------------------------
// Live game state
// ---------------------------------------------------------------------------

export function createGame(cfg = {}) {
  const sequence = cfg.sequence ? cfg.sequence.map((t) => t.slice()) : null;
  const bag = sequence ? null : createTileBag(cfg.seed ?? "groove", { bias: cfg.bias ?? 0.35 });
  let seqIndex = 0;
  const queue = [];
  const draw = () => {
    if (sequence) return seqIndex < sequence.length ? sequence[seqIndex++].slice() : null;
    return bag.next();
  };
  const g = {
    mode: cfg.mode || "endless",
    board: cfg.board ? cloneBoard(cfg.board) : emptyBoard(),
    queue,
    piece: null,
    score: 0,
    combo: 0,
    maxCombo: 0,
    sweepCells: 0,
    sweepRects: 0,
    rectsCleared: 0,
    cellsCleared: 0,
    sweeps: 0,
    scanCol: 0,
    piecesPlaced: 0,
    pieceLimit: cfg.pieceLimit ?? (sequence ? sequence.length : Infinity),
    goalRects: cfg.goalRects ?? 0,
    level: 1,
    status: "playing",
    dropIntervalMs: cfg.dropIntervalMs ?? 900
  };
  for (let i = 0; i < 3; i++) { const t = draw(); if (t) queue.push(t); }

  g.spawn = function () {
    if (g.status !== "playing") return false;
    if (queue.length === 0 || g.piecesPlaced >= g.pieceLimit) { g.piece = null; return false; }
    const tile = queue.shift();
    const nxt = draw();
    if (nxt) queue.push(nxt);
    g.piece = { tile, x: Math.floor(COLS / 2) - 1, y: -2, rot: 0 };
    if (landingRow(g.board, g.piece.x) < 0 || g.board[0][g.piece.x] || g.board[0][g.piece.x + 1]) {
      g.status = "lost";
      g.piece = null;
      return false;
    }
    return true;
  };
  g.spawn();
  return g;
}

function collides(board, x, yTop) {
  for (let dr = 0; dr < 2; dr++) {
    const r = yTop + dr;
    if (r < 0) continue;
    if (r >= ROWS) return true;
    if (board[r][x] || board[r][x + 1]) return true;
  }
  return false;
}

export function movePiece(g, dx) {
  if (!g.piece || g.status !== "playing") return false;
  const p = g.piece;
  const nx = p.x + dx;
  if (nx < 0 || nx > MAX_X) return false;
  const top = Math.floor(p.y);
  if (collides(g.board, nx, top) || (p.y !== top && collides(g.board, nx, top + 1))) return false;
  p.x = nx;
  const land = landingRow(g.board, nx);
  if (p.y > land) p.y = land;
  return true;
}

export function rotatePiece(g, dir = 1) {
  if (!g.piece || g.status !== "playing") return false;
  g.piece.tile = rotateTile(g.piece.tile, dir);
  g.piece.rot = (g.piece.rot + dir + 4) % 4;
  return true;
}

function checkEnd(g, sweepEnded) {
  if (g.status !== "playing") return;
  const outOfPieces = g.piecesPlaced >= g.pieceLimit;
  if (g.mode === "pattern") {
    if (g.rectsCleared >= g.goalRects) { g.status = "won"; g.piece = null; return; }
    if (outOfPieces && sweepEnded && countMarked(detectRectangles(g.board).marked) === 0) g.status = "lost";
    return;
  }
  if (g.mode === "daily" && outOfPieces && sweepEnded) { g.status = "finished"; g.piece = null; }
}

export function lockPiece(g) {
  const p = g.piece;
  if (!p) return { locked: false };
  const land = landingRow(g.board, p.x);
  if (land < 0) { g.status = "lost"; g.piece = null; return { locked: false, lost: true }; }
  const x = p.x;
  g.board[land][x] = p.tile[0];
  g.board[land][x + 1] = p.tile[1];
  g.board[land + 1][x] = p.tile[2];
  g.board[land + 1][x + 1] = p.tile[3];
  g.piecesPlaced++;
  g.piece = null;
  checkEnd(g, false);
  if (g.status === "playing") g.spawn();
  return { locked: true, x, y: land };
}

/** Gravity step in fractional rows. Locks on landing. */
export function stepFall(g, rows) {
  if (!g.piece || g.status !== "playing") return { locked: false };
  const land = landingRow(g.board, g.piece.x);
  if (land < 0) { g.status = "lost"; return { locked: false, lost: true }; }
  g.piece.y = Math.min(land, g.piece.y + rows);
  if (g.piece.y >= land - 1e-9) return lockPiece(g);
  return { locked: false };
}

export function hardDrop(g) {
  if (!g.piece || g.status !== "playing") return { locked: false };
  return lockPiece(g);
}

/** Timeline crosses the right edge of column col. */
export function scanCrossColumn(g, col) {
  if (!g.flags) g.flags = emptyFlags();
  const pre = detectRectangles(g.board).rects;
  armMarks(g.board, g.flags);
  if (!g.sweepRectKeys) g.sweepRectKeys = new Set();
  let rects = 0;
  for (const rc of pre) {
    const k = [rc.pol, rc.r0, rc.c0, rc.r1, rc.c1].join(":");
    if (rc.c1 === col && !g.sweepRectKeys.has(k)) { g.sweepRectKeys.add(k); rects++; }
  }
  const res = sweepColumn(g.board, g.flags, col);
  g.board = res.board;
  g.scanCol = col + 1;
  if (res.cells.length) {
    g.sweepCells += res.cells.length;
    g.sweepRects += rects;
    g.cellsCleared += res.cells.length;
    if (rects === 0) g.sweepRects += 0;
  }
  return { col, cells: res.cells, rects };
}

export function scanFinishSweep(g) {
  g.sweeps++;
  let gained = 0;
  if (g.sweepCells > 0) {
    g.combo += 1;
    g.maxCombo = Math.max(g.maxCombo, g.combo);
    g.rectsCleared += g.sweepRects;
    gained = scoreClear({ cellsCleared: g.sweepCells, rectsCleared: g.sweepRects, combo: g.combo, level: g.level });
    g.score += gained;
  } else {
    g.combo = 0;
  }
  const summary = { cells: g.sweepCells, rects: g.sweepRects, combo: g.combo, gained };
  g.sweepCells = 0;
  g.sweepRects = 0;
  g.sweepRectKeys = new Set();
  g.scanCol = 0;
  if (g.mode === "endless") {
    g.level = 1 + Math.floor(g.piecesPlaced / 20);
    g.dropIntervalMs = Math.max(260, 900 - (g.level - 1) * 80);
  }
  checkEnd(g, true);
  if (g.status === "playing" && !g.piece) g.spawn();
  return summary;
}

// ---------------------------------------------------------------------------
// Solver (discrete turn model: place tile -> one full scanline sweep)
// ---------------------------------------------------------------------------

export function simulatePlacement(board, tile, x, rot) {
  const t = rotateTile(tile, rot);
  const d = dropTile(board, t, x);
  if (!d) return null;
  const s = sweepScanline(d.board);
  return { board: s.board, cellsCleared: s.cellsCleared, rectsCleared: s.rectsCleared, y: d.y };
}

function evaluateBoard(board) {
  const h = columnHeights(board);
  let agg = 0, bump = 0;
  for (let c = 0; c < COLS; c++) { agg += h[c]; if (c > 0) bump += Math.abs(h[c] - h[c - 1]); }
  let pairs = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const v = board[r][c];
    if (!v) continue;
    if (c + 1 < COLS && board[r][c + 1] === v) pairs++;
    if (r + 1 < ROWS && board[r + 1][c] === v) pairs++;
  }
  return -agg * 0.6 - bump * 0.35 + pairs * 0.8 - Math.max(...h) * 0.8;
}

export function solveSequence(sequence, { board = null, beam = 24 } = {}) {
  let frontier = [{ board: board ? cloneBoard(board) : emptyBoard(), rects: 0, cells: 0, moves: [], score: 0 }];
  for (let i = 0; i < sequence.length; i++) {
    const tile = sequence[i];
    const seen = new Map();
    for (const node of frontier) {
      for (let rot = 0; rot < 4; rot++) {
        for (let x = 0; x <= MAX_X; x++) {
          const res = simulatePlacement(node.board, tile, x, rot);
          if (!res) continue;
          const rects = node.rects + res.rectsCleared;
          const cells = node.cells + res.cellsCleared;
          const key = boardKey(res.board);
          const score = rects * 100 + cells * 4 + evaluateBoard(res.board);
          const prev = seen.get(key);
          if (prev && prev.score >= score) continue;
          seen.set(key, { board: res.board, rects, cells, moves: node.moves.concat([{ x, rot }]), score });
        }
      }
    }
    const next = [...seen.values()];
    if (next.length === 0) break;
    next.sort((a, b) => b.score - a.score);
    frontier = next.slice(0, beam);
  }
  frontier.sort((a, b) => b.rects - a.rects || b.cells - a.cells);
  const best = frontier[0];
  return { rects: best.rects, cells: best.cells, moves: best.moves, board: best.board };
}

export function replayPlacements(sequence, moves, board = null) {
  let b = board ? cloneBoard(board) : emptyBoard();
  let rects = 0, cells = 0;
  for (let i = 0; i < moves.length; i++) {
    const res = simulatePlacement(b, sequence[i], moves[i].x, moves[i].rot);
    if (!res) return { ok: false, rects, cells, failedAt: i, board: b };
    rects += res.rectsCleared;
    cells += res.cellsCleared;
    b = res.board;
  }
  return { ok: true, rects, cells, board: b };
}

// ---------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------

export const PATTERN_SPECS = [
  { id: 1, name: "First Contact", brief: "Stack matching polarity into your first 2x2. Clear 1 rectangle.", pieces: 4, goalRects: 1, bias: 0.9, seed: "pattern-01" },
  { id: 2, name: "Twin Poles", brief: "Orange and cyan each want a square. Clear 2 rectangles.", pieces: 6, goalRects: 2, bias: 0.6, seed: "pattern-02" },
  { id: 3, name: "Wide Band", brief: "Stretch one polarity into a rectangle wider than two. Clear 2.", pieces: 6, goalRects: 2, bias: 0.5, seed: "pattern-03" },
  { id: 4, name: "Split Signal", brief: "Checker tiles punish lazy stacks. Plan your rotations. Clear 3.", pieces: 8, goalRects: 3, bias: 0.3, seed: "pattern-04" },
  { id: 5, name: "Cascade Bar", brief: "Make a clear whose falling cells complete the next rectangle. Clear 3.", pieces: 8, goalRects: 3, bias: 0.4, seed: "pattern-05" },
  { id: 6, name: "Phase Offset", brief: "Mixed polarities over nine drops. Clear 4 rectangles.", pieces: 9, goalRects: 4, bias: 0.35, seed: "pattern-06" },
  { id: 7, name: "Tall Order", brief: "Build vertical slabs before the tile budget runs out. Clear 4.", pieces: 10, goalRects: 4, bias: 0.3, seed: "pattern-07" },
  { id: 8, name: "Full Spectrum", brief: "Master pattern: five rectangles from eleven tiles.", pieces: 11, goalRects: 5, bias: 0.25, seed: "pattern-08" }
];

const patternCache = new Map();

export function getPatternChallenge(id) {
  const spec = PATTERN_SPECS.find((p) => p.id === Number(id));
  if (!spec) return null;
  if (!patternCache.has(spec.id)) {
    const sequence = sequenceFromSeed(spec.seed, spec.pieces, { bias: spec.bias });
    const sol = solveSequence(sequence, { beam: 28 });
    patternCache.set(spec.id, {
      id: spec.id, name: spec.name, brief: spec.brief, pieces: spec.pieces,
      goalRects: Math.max(1, Math.min(spec.goalRects, sol.rects)),
      requestedGoal: spec.goalRects, seed: spec.seed, sequence,
      solverRects: sol.rects, verifiedSolution: sol.moves
    });
  }
  return JSON.parse(JSON.stringify(patternCache.get(spec.id)));
}

export function dailySeedString(dateStr) {
  return "pulsedrop-daily-" + dateStr;
}

export const DAILY_PIECES = 30;
const dailyCache = new Map();

export function getDailySequence(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) dateStr = utcDateKey();
  if (!dailyCache.has(dateStr)) {
    const seed = dailySeedString(dateStr);
    const sequence = sequenceFromSeed(seed, DAILY_PIECES, { bias: 0.4 });
    const sol = solveSequence(sequence, { beam: 8 });
    dailyCache.set(dateStr, {
      date: dateStr, seed, pieces: DAILY_PIECES, sequence,
      solverRects: sol.rects, solverCells: sol.cells, verifiedSolution: sol.moves,
      target: Math.max(1, Math.floor(sol.rects * 0.5))
    });
  }
  return JSON.parse(JSON.stringify(dailyCache.get(dateStr)));
}

export function getEndlessSequence(seed = "groove", count = 400) {
  return sequenceFromSeed("pulsedrop-endless-" + seed, count, { bias: 0.4 });
}

export function buildDailyShareCard(dateStr, { score = 0, rects = 0, maxCombo = 0, cells = 0, target = 1 } = {}) {
  const stars = rects >= target * 2 ? 3 : rects >= target ? 2 : rects > 0 ? 1 : 0;
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const span = Math.max(4, Math.min(20, target * 2));
  const blocks = Math.min(span, rects);
  const bar = "▰".repeat(blocks) + "▱".repeat(span - blocks);
  return [
    "PULSEDROP DAILY " + dateStr,
    starStr + " | SCORE " + score + " | RECTS " + rects + "/" + target,
    bar,
    "COMBO x" + Math.max(1, maxCombo) + " | CELLS " + cells,
    "SIGNAL ORANGE / PULSE CYAN / TIMELINE SWEEP"
  ].join("\n");
}

export function patternStars(challenge, rects) {
  if (rects < challenge.goalRects) return 0;
  if (rects >= challenge.solverRects) return 3;
  if (rects >= challenge.goalRects + 1) return 2;
  return 1;
}
