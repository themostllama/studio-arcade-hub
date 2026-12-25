// StackSplit engine — rules-based generative falling prime-factor & divisor slicer.
// Isomorphic: runs in Node 24 (server, tests, solver) and in the browser via /shared/stacksplit.mjs.
// Zero AI: every board and bag comes from a seeded PRNG plus explicit factor-balance rules.

export const COLS = 6;
export const ROWS = 12;
export const PRIMES = [2, 3, 5, 7];

// ---------------------------------------------------------------- PRNG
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

// ---------------------------------------------------------------- number theory
export function primeFactors(n) {
  const out = [];
  let v = Math.abs(Math.floor(n));
  for (const p of PRIMES) {
    while (v % p === 0 && v > 1) {
      out.push(p);
      v /= p;
    }
  }
  return out;
}

export function isSmooth(n) {
  if (!Number.isInteger(n) || n < 1) return false;
  let v = n;
  for (const p of PRIMES) while (v % p === 0) v /= p;
  return v === 1;
}

export function omega(n) {
  return primeFactors(n).length;
}

// ---------------------------------------------------------------- cells & board
// Cell: { k: "n", v } composite/quotient block, or { k: "b", d } divisor blade.
export const N = (v) => ({ k: "n", v });
export const B = (d) => ({ k: "b", d });

export function cloneBoard(board) {
  return board.map((col) => col.map((c) => ({ ...c })));
}

export function emptyBoard() {
  return Array.from({ length: COLS }, () => []);
}

/** Build a board from column specs given bottom -> top, e.g. [[12, 6], [], ["b3"]]. */
export function boardFromColumns(spec) {
  const board = emptyBoard();
  spec.forEach((col, c) => {
    if (c >= COLS) return;
    for (const item of col) {
      if (typeof item === "number") board[c].push(N(item));
      else if (typeof item === "string" && item[0] === "b") board[c].push(B(Number(item.slice(1))));
      else if (item && typeof item === "object") board[c].push({ ...item });
    }
  });
  return board;
}

export function serializeBoard(board) {
  return board.map((col) => col.map((c) => (c.k === "n" ? String(c.v) : "b" + c.d)).join(",")).join("|");
}

/** Column order carries no meaning for solvability, so sort column signatures for memoization. */
export function canonicalBoard(board) {
  return board.map((col) => col.map((c) => (c.k === "n" ? String(c.v) : "b" + c.d)).join(",")).sort().join("|");
}

export function boardHeight(board) {
  return Math.max(0, ...board.map((c) => c.length));
}

export function countNumbers(board) {
  let n = 0;
  for (const col of board) for (const c of col) if (c.k === "n") n += 1;
  return n;
}

export function countCells(board) {
  return board.reduce((a, col) => a + col.length, 0);
}

export function cellLabel(c) {
  if (!c) return "";
  return c.k === "n" ? String(c.v) : "÷" + c.d;
}

export function pieceLabel(p) {
  return p.k === "n" ? String(p.v) : "÷" + p.d;
}

// ---------------------------------------------------------------- reactions
// Vertical contact rules (upper sits directly on lower):
//  blade ÷p on number m, p | m      -> m becomes m/p, blade consumed
//  number m on blade ÷p, p | m      -> m becomes m/p, blade consumed (quotient falls into blade slot)
//  number m on number m             -> both cancel
//  blade ÷p on blade ÷p             -> both cancel
// Any block reduced to 1 vaporizes. Columns compact, then contacts are re-checked (chain gravity).

function contact(lower, upper) {
  if (upper.k === "b" && lower.k === "n" && lower.v % upper.d === 0) return "divide-lower";
  if (upper.k === "n" && lower.k === "b" && upper.v % lower.d === 0) return "divide-upper";
  if (upper.k === "n" && lower.k === "n" && upper.v === lower.v) return "cancel-num";
  if (upper.k === "b" && lower.k === "b" && upper.d === lower.d) return "cancel-blade";
  return null;
}

/**
 * Resolve all reactions in a board until stable.
 * Returns { board, events, waves, cleared, score } — events carry column + bottom-index positions.
 */
export function resolveBoard(input) {
  const board = cloneBoard(input);
  const events = [];
  let waves = 0;
  let cleared = 0;
  let score = 0;
  let guard = 0;
  for (;;) {
    if (++guard > 500) break;
    let reacted = false;
    for (let c = 0; c < COLS; c++) {
      const col = board[c];
      for (let i = 0; i + 1 < col.length; i++) {
        const lower = col[i];
        const upper = col[i + 1];
        const kind = contact(lower, upper);
        if (!kind) continue;
        reacted = true;
        if (kind === "divide-lower") {
          const before = lower.v;
          lower.v = before / upper.d;
          col.splice(i + 1, 1);
          const vap = lower.v === 1;
          if (vap) {
            col.splice(i, 1);
            cleared += 1;
          }
          score += 10 * upper.d + (vap ? 40 : 0);
          events.push({ wave: waves + 1, type: "divide", col: c, at: i, bladeAt: i + 1, d: upper.d, before, after: vap ? 1 : lower.v, vaporized: vap });
        } else if (kind === "divide-upper") {
          const before = upper.v;
          upper.v = before / lower.d;
          col.splice(i, 1);
          const vap = upper.v === 1;
          if (vap) {
            col.splice(i, 1);
            cleared += 1;
          }
          score += 10 * lower.d + (vap ? 40 : 0);
          events.push({ wave: waves + 1, type: "divide", col: c, at: i, bladeAt: i, d: lower.d, before, after: vap ? 1 : upper.v, vaporized: vap, fell: true });
        } else if (kind === "cancel-num") {
          col.splice(i, 2);
          cleared += 2;
          score += 30 + lower.v;
          events.push({ wave: waves + 1, type: "cancel", col: c, at: i, v: lower.v });
        } else if (kind === "cancel-blade") {
          col.splice(i, 2);
          score += 15;
          events.push({ wave: waves + 1, type: "cancel-blade", col: c, at: i, d: lower.d });
        }
        break; // restart this column scan after mutation
      }
      if (reacted) break;
    }
    if (!reacted) break;
    waves += 1;
  }
  if (waves > 1) score += (waves - 1) * 50;
  return { board, events, waves, cleared, score };
}

/**
 * Drop a piece into a column. Returns null if the column cannot accept it (top out).
 */
export function dropPiece(board, col, piece) {
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return null;
  const column = board[col];
  if (column.length >= ROWS) {
    // A full column can still accept a piece that reacts with its top cell.
    const top = column[column.length - 1];
    if (!top || !contact(top, piece)) return null;
  }
  const next = cloneBoard(board);
  next[col].push({ ...piece });
  const landingRow = ROWS - next[col].length; // visual row from top, before reactions
  const res = resolveBoard(next);
  return { board: res.board, events: res.events, waves: res.waves, cleared: res.cleared, score: res.score, landingRow, col };
}

export function isCleared(board) {
  return countNumbers(board) === 0;
}

// ---------------------------------------------------------------- factor census
/** Prime-factor census of the board. */
export function factorCensus(board) {
  const all = { 2: 0, 3: 0, 5: 0, 7: 0 };
  const exposed = { 2: 0, 3: 0, 5: 0, 7: 0 };
  const exposedBlades = { 2: 0, 3: 0, 5: 0, 7: 0 };
  const values = {};
  for (const col of board) {
    col.forEach((c, i) => {
      const top = i === col.length - 1;
      if (c.k === "n") {
        for (const p of new Set(primeFactors(c.v))) all[p] += 1;
        if (top) for (const p of new Set(primeFactors(c.v))) exposed[p] += 1;
        values[c.v] = (values[c.v] || 0) + 1;
      } else if (top) {
        exposedBlades[c.d] += 1;
      }
    });
  }
  return { all, exposed, exposedBlades, values };
}

const COMPOSITE_POOL = {
  1: [4, 6, 9, 10, 14, 15, 21, 25, 35, 49],
  2: [6, 8, 10, 12, 14, 15, 18, 20, 21, 27, 28, 30, 35, 42, 45],
  3: [12, 18, 20, 24, 27, 28, 30, 36, 42, 45, 50, 60, 63, 70],
  4: [24, 36, 40, 48, 54, 60, 72, 84, 90, 105]
};

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

/**
 * Factor-Balanced Bag Generator.
 * Produces a bag of `size` pieces such that every prime factor present on the board
 * has a matching divisor blade in the bag (prime-starvation guard), and every blade
 * already exposed on top of a column has a matching multiple in the bag.
 */
export function generateBag({ board, rng, level = 1, size = 6, recent = [] }) {
  const census = factorCensus(board);
  const bag = [];
  const notes = [];
  const present = PRIMES.filter((p) => census.all[p] > 0);
  // 1. Prime-starvation guard: one blade per prime factor on the board, exposed primes first.
  const ordered = [...present].sort((a, b) => census.exposed[b] - census.exposed[a] || a - b);
  for (const p of ordered) {
    if (bag.length >= size - 1) break;
    bag.push(B(p));
    notes.push("guard ÷" + p);
  }
  // 2. Exposed blades need a multiple to land on them.
  for (const p of PRIMES) {
    if (census.exposedBlades[p] > 0 && bag.length < size - 1) {
      const mult = p * pick(rng, [2, 3, 5]);
      bag.push(N(isSmooth(mult) ? mult : p * 2));
      notes.push("multiple of ÷" + p);
    }
  }
  // 3. Occasional identical-number twin for a cancel.
  const twins = Object.keys(census.values).map(Number).filter((v) => v > 1);
  if (twins.length && rng() < 0.55 && bag.length < size) {
    bag.push(N(pick(rng, twins)));
    notes.push("twin");
  }
  // 4. Fill with level-scaled composites and occasional extra blades.
  const tier = level < 3 ? [1, 2] : level < 6 ? [2, 3] : [2, 3, 4];
  while (bag.length < size) {
    if (rng() < 0.18) {
      bag.push(B(pick(rng, present.length ? present : PRIMES.slice(0, 3))));
    } else {
      const pool = COMPOSITE_POOL[pick(rng, tier)];
      bag.push(N(pick(rng, pool)));
    }
  }
  // Shuffle deterministically.
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return { bag, notes, census, balanced: bagIsBalanced(board, bag) };
}

/** True when every prime factor on the board has a matching blade in the bag. */
export function bagIsBalanced(board, bag) {
  const census = factorCensus(board);
  return PRIMES.every((p) => census.all[p] === 0 || bag.some((x) => x.k === "b" && x.d === p));
}

// ---------------------------------------------------------------- challenges
// Each challenge: fixed starting board + fixed queue. Turn-based: choose a column per queued piece.
// goal "clear": no numbered blocks remain.  par = solver minimum drops to clear.
export const CHALLENGES = [
  {
    id: 1,
    name: "First Quotient",
    teaches: "Drop a divisor blade onto a multiple: 8 ÷ 2 = 4.",
    columns: [[8], [], [6], [], [], []],
    queue: [B(2), B(2), B(2), B(3), B(2)]
  },
  {
    id: 2,
    name: "Twin Keys",
    teaches: "Identical numbers cancel each other on contact.",
    columns: [[12], [], [15], [], [9], []],
    queue: [B(3), N(12), N(15), B(3), N(9)]
  },
  {
    id: 3,
    name: "Buried Blade",
    teaches: "A composite landing on a blade divides itself and falls into the slot.",
    columns: [[B(3), 20], [], [B(5)], [], [14], []],
    queue: [N(15), B(2), B(2), B(2), B(5), B(7), B(3)]
  },
  {
    id: 4,
    name: "Gravity Chain",
    teaches: "Reduce the top block to match the one beneath: both cancel and the stack collapses.",
    columns: [[9, 18], [], [], [4, 12], [], [25]],
    queue: [B(2), B(3), B(5), B(5), B(2)]
  },
  {
    id: 5,
    name: "Sevenfold",
    teaches: "Sevens need ÷7. Read the factors before you commit a column.",
    columns: [[42], [35, 7], [], ["b2", 15], [27], []],
    queue: [B(7), B(3), B(2), B(5), B(7), N(30), B(3), B(3), B(3), B(2), B(7)]
  },
  {
    id: 6,
    name: "Grand Total",
    teaches: "Plan the whole queue: every blade, twin and buried divisor counts.",
    columns: [[8, 24], [], ["b7", 45], [8], [], [10, 20]],
    queue: [B(3), B(2), B(2), B(2), B(3), N(45), B(5), N(14), B(7), B(2)]
  }
];

export function getChallenge(id) {
  const spec = CHALLENGES.find((c) => c.id === Number(id)) || CHALLENGES[0];
  return materializePuzzle(spec, "challenge");
}

function materializePuzzle(spec, mode) {
  // Starting boards must be stable: settle any pre-existing contacts first.
  const board = resolveBoard(boardFromColumns(spec.columns)).board;
  const queue = spec.queue.map((p) => ({ ...p }));
  let solved = solvePuzzle(board, queue, { maxNodes: 250000 });
  if (!solved.solved && solved.exhausted) {
    const any = findClearingLine(board, queue);
    if (any.solved) solved = { ...any, exact: false };
  }
  return {
    mode,
    id: spec.id,
    name: spec.name,
    teaches: spec.teaches,
    date: spec.date || null,
    board,
    queue,
    par: solved.solved ? solved.drops : queue.length,
    solution: solved.moves,
    solverVerified: solved.solved
  };
}

// ---------------------------------------------------------------- solver
/**
 * Iterative-deepening depth-first solver over (board, queue index).
 * Finds a minimum-drop clearing sequence (par). Columns are interchangeable, so
 * states are memoized by canonical (sorted-column) signature plus depth.
 * Returns { solved, drops, moves, explored }.
 */
export function solvePuzzle(board, queue, { maxNodes = 1500000 } = {}) {
  if (isCleared(board)) return { solved: true, drops: 0, moves: [], explored: 0 };
  let explored = 0;
  let exhausted = false;
  for (let limit = 1; limit <= queue.length; limit++) {
    const failed = new Map(); // canonical key -> deepest remaining queue length that failed
    const path = [];
    const dfs = (b, qi, depthLeft) => {
      if (isCleared(b)) return true;
      if (depthLeft === 0 || qi >= queue.length) return false;
      const key = canonicalBoard(b) + "#" + qi;
      const prev = failed.get(key);
      if (prev !== undefined && prev >= depthLeft) return false;
      const piece = queue[qi];
      const seenCols = new Set();
      const options = [];
      for (let c = 0; c < COLS; c++) {
        const sig = b[c].map((x) => (x.k === "n" ? x.v : "b" + x.d)).join(",");
        if (seenCols.has(sig)) continue;
        seenCols.add(sig);
        const r = dropPiece(b, c, piece);
        if (!r) continue;
        explored += 1;
        if (explored > maxNodes) {
          exhausted = true;
          return false;
        }
        // Prefer productive drops: clears first, then reactions, then chains.
        const merit = (isCleared(r.board) ? 1000 : 0) + r.cleared * 10 + r.events.length * 3 + r.waves;
        options.push({ c, r, merit });
      }
      options.sort((a, z) => z.merit - a.merit);
      for (const o of options) {
        path.push(o.c);
        if (dfs(o.r.board, qi + 1, depthLeft - 1)) return true;
        path.pop();
        if (exhausted) return false;
      }
      failed.set(key, depthLeft);
      return false;
    };
    if (dfs(board, 0, limit)) return { solved: true, drops: path.length, moves: [...path], explored };
    if (exhausted) return { solved: false, drops: null, moves: [], explored, exhausted: true };
  }
  return { solved: false, drops: null, moves: [], explored };
}

function factorMass(board) {
  let m = 0;
  for (const col of board) for (const c of col) if (c.k === "n") m += omega(c.v);
  return m;
}

/**
 * Greedy best-first search for ANY clearing sequence (not necessarily shortest).
 * Used when the exact IDDFS proof gets too expensive.
 */
export function findClearingLine(board, queue, { maxNodes = 400000 } = {}) {
  let explored = 0;
  const seen = new Set();
  const heap = [];
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const h = (b, qi) => factorMass(b) * 2 + countNumbers(b) + (queue.length - qi) * 0.01;
  push({ board, qi: 0, moves: [], f: h(board, 0) });
  while (heap.length) {
    const node = pop();
    if (isCleared(node.board)) return { solved: true, drops: node.moves.length, moves: node.moves, explored };
    if (node.qi >= queue.length) continue;
    const key = canonicalBoard(node.board) + "#" + node.qi;
    if (seen.has(key)) continue;
    seen.add(key);
    const seenCols = new Set();
    for (let c = 0; c < COLS; c++) {
      const sig = node.board[c].map((x) => (x.k === "n" ? x.v : "b" + x.d)).join(",");
      if (seenCols.has(sig)) continue;
      seenCols.add(sig);
      const r = dropPiece(node.board, c, queue[node.qi]);
      if (!r) continue;
      explored += 1;
      if (explored > maxNodes) return { solved: false, drops: null, moves: [], explored, exhausted: true };
      const moves = [...node.moves, c];
      if (isCleared(r.board)) return { solved: true, drops: moves.length, moves, explored };
      push({ board: r.board, qi: node.qi + 1, moves, f: h(r.board, node.qi + 1) + moves.length * 0.05 });
    }
  }
  return { solved: false, drops: null, moves: [], explored };
}

/** Replay a list of column choices; returns final board and totals. */
export function replayMoves(board, queue, moves) {
  let b = cloneBoard(board);
  let score = 0;
  let maxChain = 0;
  const log = [];
  moves.forEach((c, i) => {
    const r = dropPiece(b, c, queue[i]);
    if (!r) {
      log.push({ i, col: c, rejected: true });
      return;
    }
    b = r.board;
    score += r.score;
    maxChain = Math.max(maxChain, r.waves);
    log.push({ i, col: c, waves: r.waves, cleared: r.cleared, events: r.events });
  });
  return { board: b, score, maxChain, cleared: isCleared(b), log };
}

// ---------------------------------------------------------------- daily
const DAILY_NAMES = ["Quotient Ledger", "Nixie Dividend", "Curta Column", "Remainder Bench", "Factor Roll", "Slide Rule Day", "Abacus Hour"];

/**
 * Daily Quotient: UTC-date seeded, constructed from a known clearing sequence, then
 * confirmed by the BFS solver. Deterministic for a given date.
 */
export function getDailyPuzzle(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) dateStr = utcDateKey();
  const rng = mulberry32(hashString("stacksplit-daily:" + dateStr));
  for (let attempt = 0; attempt < 40; attempt++) {
    const built = constructDaily(rng, dateStr);
    const board = boardFromColumns(built.columns);
    const solved = solvePuzzle(board, built.queue, { maxNodes: 250000 });
    if (solved.solved && countNumbers(board) >= 4) {
      const dayIdx = Math.floor(Date.parse(dateStr + "T00:00:00Z") / 86400000);
      return {
        mode: "daily",
        id: dateStr,
        date: dateStr,
        name: DAILY_NAMES[((dayIdx % DAILY_NAMES.length) + DAILY_NAMES.length) % DAILY_NAMES.length],
        teaches: "Clear every numbered block with today's queue.",
        board,
        queue: built.queue,
        par: solved.drops,
        solution: solved.moves,
        solverVerified: true
      };
    }
  }
  // Fallback: challenge 4 layout, still solver-verified.
  const fb = getChallenge(4);
  return { ...fb, mode: "daily", id: dateStr, date: dateStr, name: "Quotient Ledger" };
}

function constructDaily(rng, dateStr) {
  const columns = Array.from({ length: COLS }, () => []);
  const plan = []; // { col, pieces: [] } in solution order per column
  const colOrder = [0, 1, 2, 3, 4, 5];
  for (let i = colOrder.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [colOrder[i], colOrder[j]] = [colOrder[j], colOrder[i]];
  }
  const stacks = 4 + Math.floor(rng() * 2); // 4-5 active columns
  for (let s = 0; s < stacks; s++) {
    const c = colOrder[s];
    const style = rng();
    const pieces = [];
    if (style < 0.4) {
      // plain factor strip: composite cleared by its prime blades
      const v = pick(rng, COMPOSITE_POOL[rng() < 0.5 ? 2 : 3]);
      columns[c].push(v);
      for (const p of shuffle(rng, primeFactors(v))) pieces.push(B(p));
    } else if (style < 0.65) {
      // twin cancel
      const v = pick(rng, COMPOSITE_POOL[2]);
      columns[c].push(v);
      pieces.push(N(v));
    } else if (style < 0.85) {
      // gravity chain: top reduced to equal the bottom
      const base = pick(rng, [4, 6, 9, 10, 15, 25]);
      const mult = pick(rng, [2, 3, 5]);
      columns[c].push(base, base * mult);
      pieces.push(B(mult));
    } else {
      // buried blade under a non-multiple, freed by a matching composite
      const p = pick(rng, [2, 3, 5]);
      const cover = pick(rng, COMPOSITE_POOL[1].filter((v) => v % p !== 0));
      columns[c].push(B(p), cover);
      for (const f of shuffle(rng, primeFactors(cover))) pieces.push(B(f));
      const m = p * pick(rng, [3, 5, 7].filter((x) => x !== p));
      pieces.push(N(m));
      for (const f of shuffle(rng, primeFactors(m / p))) pieces.push(B(f));
    }
    plan.push({ col: c, pieces });
  }
  // Interleave per-column sequences, preserving each column's internal order.
  const queue = [];
  const cursors = plan.map(() => 0);
  while (plan.some((p, i) => cursors[i] < p.pieces.length)) {
    const open = plan.map((p, i) => i).filter((i) => cursors[i] < plan[i].pieces.length);
    const idx = pick(rng, open);
    queue.push({ ...plan[idx].pieces[cursors[idx]] });
    cursors[idx] += 1;
  }
  // One spare piece keeps the queue from being a pure read-off.
  if (rng() < 0.7) queue.push(rng() < 0.5 ? B(pick(rng, PRIMES)) : N(pick(rng, COMPOSITE_POOL[1])));
  return { columns, queue, dateStr };
}

function shuffle(rng, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildDailyShareCard(dateStr, { drops, par, score, maxChain, cleared }) {
  const marks = [];
  const n = Math.max(drops, par);
  for (let i = 0; i < n; i++) {
    if (i < par) marks.push(i < drops ? "🟧" : "⬛");
    else marks.push("➗");
  }
  const lines = [
    "StackSplit · Daily Quotient " + dateStr,
    (cleared ? "CLEARED" : "UNFINISHED") + " · " + drops + " drops (par " + par + ") · chain x" + Math.max(1, maxChain),
    marks.join(""),
    "SCORE " + score
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------- endless
export function endlessSeedBoard(seed = "calculus") {
  const rng = mulberry32(hashString("stacksplit-endless:" + seed));
  const board = emptyBoard();
  const cols = [0, 2, 3, 5];
  for (const c of cols) {
    board[c].push(N(pick(rng, COMPOSITE_POOL[1])));
  }
  return { board, rngState: null };
}

export function levelForDrops(drops) {
  return 1 + Math.floor(drops / 12);
}

export function fallIntervalMs(level) {
  return Math.max(260, 950 - (level - 1) * 70);
}
