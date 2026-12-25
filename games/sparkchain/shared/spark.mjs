// SparkChain — rules-based generative Tesla-coil arc engine (zero AI).
// Isomorphic: runs in Node (server, tests, solver) and the browser via /shared/spark.mjs.
// ForgeKit core PRNG primitives, inlined so the module is portable under /shared/.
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
export function dailySeed(dateStr, salt = "forgekit") {
  return hashString(salt + "::" + dateStr);
}

export const COLS = 7;
export const ROWS = 12;
export const EMPTY = 0;
export const POS = 1; // + Copper
export const NEG = 2; // − Cobalt
export const INS = 3; // Insulator (ceramic)

export const PIECE_TYPES = {
  PN: { id: "PN", cells: [[0, 0, POS], [1, 0, NEG]], label: "+− pair" },
  NP: { id: "NP", cells: [[0, 0, NEG], [1, 0, POS]], label: "−+ pair" },
  PI: { id: "PI", cells: [[0, 0, POS], [1, 0, INS]], label: "+ insulator" },
  NI: { id: "NI", cells: [[0, 0, NEG], [1, 0, INS]], label: "− insulator" },
  P: { id: "P", cells: [[0, 0, POS]], label: "+ coil" },
  N: { id: "N", cells: [[0, 0, NEG]], label: "− coil" },
  I: { id: "I", cells: [[0, 0, INS]], label: "insulator" },
  II: { id: "II", cells: [[0, 0, INS], [1, 0, INS]], label: "insulator pair" }
};
// Polarity-balanced bag: 4 copper + and 4 cobalt − per bag.
export const BAG = ["PN", "NP", "PI", "NI", "P", "N", "I", "II"];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}
export function addDaysUtc(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY));
}
export function cloneBoard(b) {
  return b.map((r) => r.slice());
}
export function boardFromRows(rows) {
  // rows: array of strings, top first, using '.', '+', '-', '#'. Padded at top.
  const b = emptyBoard();
  const off = ROWS - rows.length;
  rows.forEach((line, i) => {
    for (let x = 0; x < COLS; x++) {
      const ch = line[x] || ".";
      b[off + i][x] = ch === "+" ? POS : ch === "-" ? NEG : ch === "#" ? INS : EMPTY;
    }
  });
  return b;
}
export function boardToRows(b) {
  return b.map((r) => r.map((v) => (v === POS ? "+" : v === NEG ? "-" : v === INS ? "#" : ".")).join(""));
}

export function createBag(seed) {
  const rng = mulberry32(typeof seed === "string" ? hashString(seed) : seed >>> 0);
  let bag = [];
  let bags = 0;
  const out = [];
  return {
    next() {
      if (bag.length === 0) {
        bag = BAG.slice();
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        bags++;
      }
      const t = bag.pop();
      out.push(t);
      return t;
    },
    rng,
    bagsDrawn: () => bags
  };
}

export function sequenceFromSeed(seed, count) {
  const b = createBag(seed);
  return Array.from({ length: count }, () => b.next());
}

// ---------------------------------------------------------------- pieces
export function pieceCells(type, rot, invert) {
  const def = PIECE_TYPES[type];
  let cells = def.cells.map(([x, y, k]) => [x, y, k]);
  if (rot % 2 === 1 && cells.length === 2) {
    // horizontal -> vertical: second cell goes below the first
    cells = [[cells[0][0], cells[0][1], cells[0][2]], [cells[0][0], cells[0][1] + 1, cells[1][2]]];
  }
  if (invert) cells = cells.map(([x, y, k]) => [x, y, k === POS ? NEG : k === NEG ? POS : k]);
  return cells;
}
export function pieceWidth(type, rot) {
  return PIECE_TYPES[type].cells.length === 2 && rot % 2 === 0 ? 2 : 1;
}
export function canPlace(board, type, rot, invert, x, y) {
  for (const [dx, dy, k] of pieceCells(type, rot, invert)) {
    const cx = x + dx, cy = y + dy;
    if (cx < 0 || cx >= COLS || cy >= ROWS) return false;
    if (cy >= 0 && board[cy][cx] !== EMPTY) return false;
  }
  return true;
}
export function dropY(board, type, rot, invert, x) {
  let y = -2;
  if (!canPlace(board, type, rot, invert, x, y)) return null;
  while (canPlace(board, type, rot, invert, x, y + 1)) y++;
  return y;
}
export function stamp(board, type, rot, invert, x, y) {
  const b = cloneBoard(board);
  let overflow = false;
  for (const [dx, dy, k] of pieceCells(type, rot, invert)) {
    const cy = y + dy;
    if (cy < 0) { overflow = true; continue; }
    b[cy][x + dx] = k;
  }
  return { board: b, overflow };
}

// ---------------------------------------------------------------- arc physics
const isCoil = (v) => v === POS || v === NEG;

// Links: two opposite-polarity coils on the same row/column that are adjacent
// or separated by exactly one empty (air) cell. Insulators and same-polarity coils block.
export function findLinks(board) {
  const links = [];
  const scan = (get, len, key) => {
    let last = -1;
    let blocked = false;
    for (let i = 0; i < len; i++) {
      const v = get(i);
      if (v === INS) { last = -1; blocked = false; continue; }
      if (v === EMPTY) continue;
      if (last >= 0) {
        const gap = i - last - 1;
        const lv = get(last);
        if (gap <= 1 && lv !== v) {
          links.push({ a: key(last), b: key(i), gap: gap === 1 ? key(last + 1) : null });
        }
      }
      last = i;
    }
  };
  for (let y = 0; y < ROWS; y++) scan((x) => board[y][x], COLS, (x) => y * COLS + x);
  for (let x = 0; x < COLS; x++) scan((y) => board[y][x], ROWS, (y) => y * COLS + x);
  return links;
}

// Connected alternating chains of 3+ coils discharge.
export function findDischarges(board) {
  const links = findLinks(board);
  const parent = Array.from({ length: ROWS * COLS }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const l of links) parent[find(l.a)] = find(l.b);
  const groups = new Map();
  for (const l of links) {
    const r = find(l.a);
    if (!groups.has(r)) groups.set(r, { cells: new Set(), links: [] });
    const g = groups.get(r);
    g.cells.add(l.a); g.cells.add(l.b); g.links.push(l);
  }
  const chains = [];
  for (const g of groups.values()) {
    if (g.cells.size >= 3) {
      chains.push({
        cells: [...g.cells].sort((a, b) => a - b).map((i) => [i % COLS, Math.floor(i / COLS)]),
        links: g.links.map((l) => ({
          a: [l.a % COLS, Math.floor(l.a / COLS)],
          b: [l.b % COLS, Math.floor(l.b / COLS)],
          gap: l.gap == null ? null : [l.gap % COLS, Math.floor(l.gap / COLS)]
        }))
      });
    }
  }
  return chains;
}

export function applyGravity(board) {
  const b = emptyBoard();
  for (let x = 0; x < COLS; x++) {
    let w = ROWS - 1;
    for (let y = ROWS - 1; y >= 0; y--) {
      if (board[y][x] !== EMPTY) b[w--][x] = board[y][x];
    }
  }
  return b;
}

// Resolve all discharges with cascade combos. Returns steps for animation.
export function resolveArcs(board, comboStart = 0) {
  let b = cloneBoard(board);
  const steps = [];
  let combo = comboStart;
  let score = 0;
  let cleared = 0;
  let guard = 0;
  while (guard++ < 40) {
    const chains = findDischarges(b);
    if (chains.length === 0) break;
    combo++;
    const cells = new Set();
    let gaps = 0;
    for (const c of chains) {
      for (const [x, y] of c.cells) cells.add(y * COLS + x);
      gaps += c.links.filter((l) => l.gap).length;
    }
    const n = cells.size;
    const chainBonus = chains.reduce((s, c) => s + Math.max(0, c.cells.length - 3) * 60, 0);
    const gained = Math.round((n * 100 + gaps * 75 + chainBonus) * combo);
    score += gained;
    cleared += n;
    for (const i of cells) b[Math.floor(i / COLS)][i % COLS] = EMPTY;
    steps.push({ combo, chains, cells: [...cells].map((i) => [i % COLS, Math.floor(i / COLS)]), gaps, gained, boardAfterClear: cloneBoard(b) });
    b = applyGravity(b);
    steps[steps.length - 1].boardAfterGravity = cloneBoard(b);
  }
  return { board: b, steps, score, cleared, combos: steps.length, maxCombo: combo };
}

export function isToppedOut(board) {
  return board[0].some((v) => v !== EMPTY) || board[1].some((v) => v !== EMPTY);
}

// ---------------------------------------------------------------- game state
export function createGame({ mode = "endless", seed = "spark", sequence = null, board = null, goal = 0, pieceLimit = 0, challengeId = null, date = null } = {}) {
  const bag = createBag(seed);
  const seq = sequence ? sequence.slice() : null;
  let idx = 0;
  const draw = () => {
    if (seq) return idx < seq.length ? seq[idx++] : null;
    return bag.next();
  };
  const g = {
    mode, seed, date, challengeId,
    board: board ? cloneBoard(board) : emptyBoard(),
    queue: [],
    current: null,
    score: 0,
    kv: 0,
    cleared: 0,
    arcs: 0,
    combo: 0,
    maxCombo: 0,
    piecesPlaced: 0,
    goal,
    pieceLimit,
    status: "playing",
    placements: [],
    lastSteps: [],
    level: 1
  };
  for (let i = 0; i < 4; i++) { const t = draw(); if (t) g.queue.push(t); }
  g.draw = draw;
  spawnNext(g);
  return g;
}

export function spawnNext(g) {
  if (g.queue.length === 0) {
    if (g.pieceLimit && g.piecesPlaced >= g.pieceLimit) { finishIfLimited(g); return false; }
    g.status = g.cleared >= g.goal && g.goal > 0 ? "won" : "lost";
    g.current = null;
    return false;
  }
  const type = g.queue.shift();
  const t = g.draw();
  if (t) g.queue.push(t);
  const width = pieceWidth(type, 0);
  g.current = { type, rot: 0, invert: false, x: Math.floor((COLS - width) / 2), y: 0 };
  if (!canPlace(g.board, type, 0, false, g.current.x, 0)) {
    // try one row higher
    g.current.y = -1;
    if (!canPlace(g.board, type, 0, false, g.current.x, -1)) {
      g.status = g.mode !== "endless" && g.cleared >= g.goal ? "won" : "lost";
      g.current = null;
      return false;
    }
  }
  return true;
}

function finishIfLimited(g) {
  if (g.mode === "endless") return;
  g.status = g.cleared >= g.goal ? "won" : "lost";
}

export function movePiece(g, dx) {
  if (!g.current || g.status !== "playing") return false;
  const c = g.current;
  if (canPlace(g.board, c.type, c.rot, c.invert, c.x + dx, c.y)) { c.x += dx; return true; }
  return false;
}
export function rotatePiece(g) {
  if (!g.current || g.status !== "playing") return false;
  const c = g.current;
  if (PIECE_TYPES[c.type].cells.length < 2) return false;
  const nr = (c.rot + 1) % 2;
  for (const kick of [0, -1, 1, -2, 2]) {
    if (canPlace(g.board, c.type, nr, c.invert, c.x + kick, c.y)) { c.rot = nr; c.x += kick; return true; }
  }
  return false;
}
export function invertPiece(g) {
  if (!g.current || g.status !== "playing") return false;
  const c = g.current;
  if (!pieceCells(c.type, c.rot, false).some((p) => p[2] !== INS)) return false;
  c.invert = !c.invert;
  return true;
}
export function softDrop(g) {
  if (!g.current || g.status !== "playing") return false;
  const c = g.current;
  if (canPlace(g.board, c.type, c.rot, c.invert, c.x, c.y + 1)) { c.y++; return true; }
  return lockPiece(g);
}
export function gravityTick(g) {
  if (!g.current || g.status !== "playing") return { locked: false };
  const c = g.current;
  if (canPlace(g.board, c.type, c.rot, c.invert, c.x, c.y + 1)) { c.y++; return { locked: false }; }
  return lockPiece(g);
}

export function lockPiece(g) {
  if (!g.current) return { locked: false };
  const c = g.current;
  let y = c.y;
  while (canPlace(g.board, c.type, c.rot, c.invert, c.x, y + 1)) y++;
  const st = stamp(g.board, c.type, c.rot, c.invert, c.x, y);
  g.placements.push({ type: c.type, rot: c.rot, invert: c.invert, x: c.x });
  g.piecesPlaced++;
  const res = resolveArcs(st.board, 0);
  g.board = res.board;
  g.lastSteps = res.steps;
  g.score += res.score + 10;
  g.cleared += res.cleared;
  g.arcs += res.steps.reduce((s, st2) => s + st2.chains.length, 0);
  g.combo = res.combos;
  g.maxCombo = Math.max(g.maxCombo, res.combos);
  g.kv = Math.round(g.score / 10) / 10;
  g.level = 1 + Math.floor(g.piecesPlaced / 15);
  g.current = null;
  const topped = st.overflow || isToppedOut(g.board);
  if (g.mode !== "endless") {
    if (g.cleared >= g.goal) g.status = "won";
    else if (g.piecesPlaced >= g.pieceLimit || topped) g.status = "lost";
  } else if (topped) {
    g.status = "lost";
  }
  if (g.status === "playing") spawnNext(g);
  return { locked: true, steps: res.steps, cleared: res.cleared, score: res.score };
}

export function hardDrop(g) {
  if (!g.current || g.status !== "playing") return { locked: false };
  return lockPiece(g);
}

// ---------------------------------------------------------------- solver
export function replayPlacements(board, sequence, placements) {
  let b = cloneBoard(board);
  let cleared = 0, score = 0, maxCombo = 0, gapArcs = 0;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const type = sequence[i];
    if (p.type && p.type !== type) return { ok: false, reason: "piece mismatch at " + i };
    const y = dropY(b, type, p.rot, p.invert, p.x);
    if (y == null) return { ok: false, reason: "cannot drop at " + i };
    const st = stamp(b, type, p.rot, p.invert, p.x, y);
    if (st.overflow) return { ok: false, reason: "overflow at " + i };
    const res = resolveArcs(st.board);
    b = res.board;
    cleared += res.cleared;
    score += res.score + 10;
    maxCombo = Math.max(maxCombo, res.combos);
    gapArcs += res.steps.reduce((s, stp) => s + stp.gaps, 0);
  }
  return { ok: true, board: b, cleared, score, maxCombo, gapArcs };
}

function enumerateActions(board, type) {
  const acts = [];
  const rots = PIECE_TYPES[type].cells.length === 2 ? [0, 1] : [0];
  const invs = pieceCells(type, 0, false).some((p) => p[2] !== INS) ? [false, true] : [false];
  for (const rot of rots) {
    for (let x = 0; x <= COLS - pieceWidth(type, rot); x++) {
      for (const invert of invs) {
        if (dropY(board, type, rot, invert, x) != null) acts.push({ type, rot, invert, x });
      }
    }
  }
  return acts;
}

// Depth-first search with node budget for a placement sequence clearing >= goal coils.
export function solveChallenge(board, sequence, goal, budget = 60000) {
  let nodes = 0;
  let best = { cleared: 0, placements: [] };
  const path = [];
  function dfs(b, i, cleared) {
    if (cleared >= goal) return true;
    if (i >= sequence.length) {
      if (cleared > best.cleared) best = { cleared, placements: path.slice() };
      return false;
    }
    if (nodes++ > budget) return false;
    const type = sequence[i];
    const acts = enumerateActions(b, type);
    const scored = [];
    for (const a of acts) {
      const y = dropY(b, type, a.rot, a.invert, a.x);
      const st = stamp(b, type, a.rot, a.invert, a.x, y);
      if (st.overflow) continue;
      const res = resolveArcs(st.board);
      scored.push({ a, board: res.board, cleared: res.cleared, topped: isToppedOut(res.board) });
    }
    // Prefer immediate discharges, then stable stacks.
    scored.sort((p, q) => q.cleared - p.cleared || (p.topped - q.topped));
    for (const s of scored) {
      if (s.topped && i < sequence.length - 1) continue;
      path.push(s.a);
      if (dfs(s.board, i + 1, cleared + s.cleared)) return true;
      path.pop();
      if (nodes > budget) return false;
    }
    if (cleared > best.cleared) best = { cleared, placements: path.slice() };
    return false;
  }
  const found = dfs(cloneBoard(board), 0, 0);
  return { solved: found, nodes, placements: found ? path.slice() : best.placements, cleared: found ? goal : best.cleared };
}

// ---------------------------------------------------------------- bench challenges
export const BENCH_SPECS = [
  { id: 1, name: "First Spark", brief: "Line up + − + across the bench to fire a three-coil arc.", rows: [".......", "..+-..."], seed: "bench-1", pieces: 4, goal: 3 },
  { id: 2, name: "Air Gap", brief: "Arcs jump a one-cell air gap. Bridge + . − . + to discharge.", rows: [".......", "..+.-..", "..#...."], seed: "bench-2", pieces: 4, goal: 3 },
  { id: 3, name: "Vertical Rise", brief: "Alternating coils stacked in one column arc upward.", rows: [".......", "...+...", "...-...", "...#..."], seed: "bench-3", pieces: 4, goal: 3 },
  { id: 4, name: "Ceramic Break", brief: "Insulators block arcs. Drop them where they cannot split your chain.", rows: [".......", ".#...#.", ".+-.-#.", ".#.+.#."], seed: "bench-4", pieces: 5, goal: 4 },
  { id: 5, name: "Cross Discharge", brief: "A chain can branch across rows and columns at once.", rows: [".......", "...-...", "..+.#..", "...-..."], seed: "bench-5", pieces: 5, goal: 5 },
  { id: 6, name: "Cascade Bench", brief: "Clear one chain so the coils above fall into a second arc.", rows: [".......", "..+....", "..-....", "+-.....", "#.#...."], seed: "bench-6", pieces: 5, goal: 6 },
  { id: 7, name: "Gap Ladder", brief: "Stack gap-jumping arcs for high voltage.", rows: [".......", "+.+....", "-.-....", "#.#..#."], seed: "bench-7", pieces: 6, goal: 6 },
  { id: 8, name: "Tesla's Master Bench", brief: "A crowded bench. Chain long arcs before the well tops out.", rows: [".......", "..-.-..", ".##.#+.", ".#-.-#.", "###+#.."], seed: "bench-8", pieces: 6, goal: 6 }
];

const benchCache = new Map();
export function getBenchChallenge(id) {
  const spec = BENCH_SPECS.find((s) => s.id === Number(id)) || BENCH_SPECS[0];
  if (benchCache.has(spec.id)) return benchCache.get(spec.id);
  const board = boardFromRows(spec.rows);
  const sequence = sequenceFromSeed(spec.seed, spec.pieces);
  let goal = spec.goal;
  let sol = solveChallenge(board, sequence, goal);
  while (!sol.solved && goal > 3) {
    goal--;
    sol = solveChallenge(board, sequence, goal);
  }
  const ch = {
    id: spec.id, key: "bench:" + spec.id, name: spec.name, brief: spec.brief,
    board, rows: boardToRows(board), sequence, pieces: spec.pieces, goal,
    verifiedSolution: sol.placements, solverCleared: sol.solved ? replayPlacements(board, sequence, sol.placements).cleared : 0,
    solvable: sol.solved, startArcing: findDischarges(board).length > 0
  };
  benchCache.set(spec.id, ch);
  return ch;
}

export function getDailyChallenge(date = utcDateKey()) {
  const seed = dailySeed(date, "sparkchain-daily");
  const rng = mulberry32(seed ^ 0x5bd1e995);
  // Seeded bench: a few settled coils on the floor, guaranteed stable.
  const rows = [".......", ".......", "......."];
  const floor = Array(COLS).fill(".");
  const mid = Array(COLS).fill(".");
  const count = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rng() * COLS);
    if (floor[x] !== ".") continue;
    floor[x] = rng() < 0.5 ? "+" : "-";
  }
  for (let i = 0; i < 2; i++) {
    const x = Math.floor(rng() * COLS);
    if (floor[x] === ".") floor[x] = "#";
  }
  rows[2] = floor.join("");
  rows[1] = mid.join("");
  let board = boardFromRows(rows);
  // Keep the seeded bench stable: strip floor coils until nothing arcs on its own.
  for (let x = 0; x < COLS && findDischarges(board).length; x++) {
    if (board[ROWS - 1][x] === POS || board[ROWS - 1][x] === NEG) board[ROWS - 1][x] = EMPTY;
  }
  if (findDischarges(board).length) board = boardFromRows(["......."]);
  const pieces = 8;
  const sequence = sequenceFromSeed("daily-" + seed, pieces);
  let goal = 9;
  let sol = solveChallenge(board, sequence, goal, 80000);
  while (!sol.solved && goal > 3) {
    goal--;
    sol = solveChallenge(board, sequence, goal, 80000);
  }
  return {
    date, seed, board, rows: boardToRows(board), sequence, pieces, goal,
    verifiedSolution: sol.placements, solvable: sol.solved,
    solverCleared: sol.solved ? replayPlacements(board, sequence, sol.placements).cleared : 0
  };
}

export function endlessSeed(n = Date.now()) {
  return "endless-" + (typeof n === "string" ? n : Math.floor(n));
}

export function buildDailyShareCard(date, { score = 0, cleared = 0, arcs = 0, maxCombo = 0, goal = 0, won = false, streak = 0 } = {}) {
  const kv = (Math.round(score / 10) / 10).toFixed(1);
  const bolts = Math.max(0, Math.min(8, arcs));
  const bar = "⚡".repeat(bolts) + "·".repeat(8 - bolts);
  return [
    "SPARKCHAIN DAILY DISCHARGE " + date,
    bar,
    kv + " kV · " + cleared + "/" + goal + " coils" + (won ? " · DISCHARGED" : ""),
    "ARCS " + arcs + " · COMBO ×" + maxCombo + " · STREAK " + streak
  ].join("\n");
}

export function starsFor(goal, cleared, won) {
  if (!won) return cleared > 0 ? 1 : 0;
  return cleared >= goal + 3 ? 3 : cleared >= goal + 1 ? 2 : 2;
}
