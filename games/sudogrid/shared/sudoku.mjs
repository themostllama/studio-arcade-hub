// SudoGrid engine — deterministic 6x6 / 9x9 Sudoku generation with a bitmask
// backtracking solver that proves every board has exactly one solution.
// Isomorphic: runs in Node (server, tests, verify) and in the browser via /shared/sudoku.mjs.

export const GAME_ID = "sudogrid";

export function geometry(size) {
  if (size === 6) return { n: 6, boxRows: 2, boxCols: 3, all: 0b111111 };
  if (size === 9) return { n: 9, boxRows: 3, boxCols: 3, all: 0b111111111 };
  throw new Error("Unsupported grid size " + size);
}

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

function popcount(x) {
  let c = 0;
  while (x) { x &= x - 1; c++; }
  return c;
}

function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeState(size, grid) {
  const g = geometry(size);
  const n = g.n;
  const st = {
    n, boxRows: g.boxRows, boxCols: g.boxCols, all: g.all,
    cells: new Uint8Array(n * n),
    rows: new Int32Array(n), cols: new Int32Array(n), boxes: new Int32Array(n)
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = grid ? grid[r][c] : 0;
      if (v) {
        const bit = 1 << (v - 1);
        const b = boxOf(st, r, c);
        if ((st.rows[r] | st.cols[c] | st.boxes[b]) & bit) return null;
        st.cells[r * n + c] = v;
        st.rows[r] |= bit; st.cols[c] |= bit; st.boxes[b] |= bit;
      }
    }
  }
  return st;
}

function boxOf(st, r, c) {
  return Math.floor(r / st.boxRows) * (st.n / st.boxCols) + Math.floor(c / st.boxCols);
}

function candidates(st, i) {
  const r = Math.floor(i / st.n), c = i % st.n;
  return st.all & ~(st.rows[r] | st.cols[c] | st.boxes[boxOf(st, r, c)]);
}

function place(st, i, v) {
  const r = Math.floor(i / st.n), c = i % st.n, bit = 1 << (v - 1);
  st.cells[i] = v; st.rows[r] |= bit; st.cols[c] |= bit; st.boxes[boxOf(st, r, c)] |= bit;
}
function unplace(st, i, v) {
  const r = Math.floor(i / st.n), c = i % st.n, bit = 1 << (v - 1);
  st.cells[i] = 0; st.rows[r] &= ~bit; st.cols[c] &= ~bit; st.boxes[boxOf(st, r, c)] &= ~bit;
}

function pickMRV(st) {
  let best = -1, bestMask = 0, bestCount = 99;
  for (let i = 0; i < st.cells.length; i++) {
    if (st.cells[i]) continue;
    const m = candidates(st, i);
    const cnt = popcount(m);
    if (cnt === 0) return { dead: true };
    if (cnt < bestCount) { best = i; bestMask = m; bestCount = cnt; if (cnt === 1) break; }
  }
  return { best, bestMask };
}

export function normalizeGrid(grid, size) {
  const n = size || (Array.isArray(grid) ? grid.length : 0);
  geometry(n);
  let rows;
  if (Array.isArray(grid) && grid.length === n * n && !Array.isArray(grid[0])) {
    rows = [];
    for (let r = 0; r < n; r++) rows.push(grid.slice(r * n, r * n + n).map((v) => Number(v) || 0));
  } else if (Array.isArray(grid) && grid.length === n) {
    rows = grid.map((row) => {
      if (!Array.isArray(row) || row.length !== n) throw new Error("Grid row has wrong length");
      return row.map((v) => Number(v) || 0);
    });
  } else if (typeof grid === "string") {
    const flat = grid.replace(/[^0-9.]/g, "").replace(/\./g, "0").split("").map(Number);
    if (flat.length !== n * n) throw new Error("Grid string has wrong length");
    rows = [];
    for (let r = 0; r < n; r++) rows.push(flat.slice(r * n, r * n + n));
  } else {
    throw new Error("Grid must be n rows or n*n cells");
  }
  for (const row of rows) for (const v of row) if (!Number.isInteger(v) || v < 0 || v > n) throw new Error("Grid value out of range");
  return rows;
}

function stateToRows(st) {
  const out = [];
  for (let r = 0; r < st.n; r++) out.push(Array.from(st.cells.slice(r * st.n, r * st.n + st.n)));
  return out;
}

/** Count solutions up to `limit` (default 2). Returns { count, solution, nodes }. */
export function countSolutions(grid, size, limit = 2) {
  const rows = normalizeGrid(grid, size);
  const st = makeState(rows.length, rows);
  if (!st) return { count: 0, solution: null, nodes: 0 };
  let count = 0, solution = null, nodes = 0;
  function search() {
    if (count >= limit) return;
    nodes++;
    const pick = pickMRV(st);
    if (pick.dead) return;
    if (pick.best === -1) {
      count++;
      if (!solution) solution = stateToRows(st);
      return;
    }
    for (let v = 1; v <= st.n; v++) {
      if (!(pick.bestMask & (1 << (v - 1)))) continue;
      place(st, pick.best, v);
      search();
      unplace(st, pick.best, v);
      if (count >= limit) return;
    }
  }
  search();
  return { count, solution, nodes };
}

export function solve(grid, size) {
  return countSolutions(grid, size, 1).solution;
}

export function isCompleteValid(grid, size) {
  const rows = normalizeGrid(grid, size);
  for (const row of rows) for (const v of row) if (!v) return false;
  return makeState(rows.length, rows) !== null;
}

export function gridToString(grid) {
  return grid.map((row) => row.join("")).join("");
}

function fillSolution(size, rng) {
  const st = makeState(size, null);
  function search() {
    const pick = pickMRV(st);
    if (pick.dead) return false;
    if (pick.best === -1) return true;
    const opts = [];
    for (let v = 1; v <= st.n; v++) if (pick.bestMask & (1 << (v - 1))) opts.push(v);
    for (const v of shuffled(opts, rng)) {
      place(st, pick.best, v);
      if (search()) return true;
      unplace(st, pick.best, v);
    }
    return false;
  }
  search();
  return stateToRows(st);
}

/**
 * Human-style deduction grader. Applies naked singles, hidden singles, then
 * locked candidates (pointing / claiming). Returns whether logic alone finishes
 * the grid and a difficulty score (higher = harder).
 */
export function gradeDeduction(grid, size) {
  const rows = normalizeGrid(grid, size);
  const st = makeState(rows.length, rows);
  const n = st.n;
  const cand = new Int32Array(n * n);
  for (let i = 0; i < n * n; i++) cand[i] = st.cells[i] ? 0 : candidates(st, i);
  const units = [];
  for (let r = 0; r < n; r++) units.push({ kind: "row", idx: r, cells: Array.from({ length: n }, (_, c) => r * n + c) });
  for (let c = 0; c < n; c++) units.push({ kind: "col", idx: c, cells: Array.from({ length: n }, (_, r) => r * n + c) });
  const boxesAcross = n / st.boxCols;
  for (let b = 0; b < n; b++) {
    const br = Math.floor(b / boxesAcross) * st.boxRows, bc = (b % boxesAcross) * st.boxCols;
    const cells = [];
    for (let dr = 0; dr < st.boxRows; dr++) for (let dc = 0; dc < st.boxCols; dc++) cells.push((br + dr) * n + bc + dc);
    units.push({ kind: "box", idx: b, cells });
  }
  const stats = { naked: 0, hidden: 0, locked: 0 };
  let contradiction = false;
  function setCell(i, v) {
    const bit = 1 << (v - 1);
    place(st, i, v);
    cand[i] = 0;
    const r = Math.floor(i / n), c = i % n;
    for (let k = 0; k < n; k++) {
      cand[r * n + k] &= ~bit;
      cand[k * n + c] &= ~bit;
    }
    for (const j of units[2 * n + boxOf(st, r, c)].cells) cand[j] &= ~bit;
  }
  let guard = 0;
  while (guard++ < 500) {
    let progress = false;
    for (let i = 0; i < n * n; i++) {
      if (st.cells[i]) continue;
      if (cand[i] === 0) { contradiction = true; break; }
      if (popcount(cand[i]) === 1) {
        setCell(i, Math.log2(cand[i]) + 1);
        stats.naked++; progress = true;
      }
    }
    if (contradiction) break;
    if (progress) continue;
    for (const u of units) {
      for (let v = 1; v <= n; v++) {
        const bit = 1 << (v - 1);
        let present = false, spots = [];
        for (const i of u.cells) {
          if (st.cells[i] === v) present = true;
          else if (!st.cells[i] && (cand[i] & bit)) spots.push(i);
        }
        if (present) continue;
        if (spots.length === 0) { contradiction = true; break; }
        if (spots.length === 1) { setCell(spots[0], v); stats.hidden++; progress = true; }
      }
      if (contradiction) break;
    }
    if (contradiction) break;
    if (progress) continue;
    // Locked candidates
    for (const u of units) {
      for (let v = 1; v <= n; v++) {
        const bit = 1 << (v - 1);
        const spots = u.cells.filter((i) => !st.cells[i] && (cand[i] & bit));
        if (spots.length < 2) continue;
        if (u.kind === "box") {
          const rs = new Set(spots.map((i) => Math.floor(i / n)));
          const cs = new Set(spots.map((i) => i % n));
          if (rs.size === 1) {
            const r = [...rs][0];
            for (let c = 0; c < n; c++) { const i = r * n + c; if (!u.cells.includes(i) && (cand[i] & bit)) { cand[i] &= ~bit; progress = true; } }
          }
          if (cs.size === 1) {
            const c = [...cs][0];
            for (let r = 0; r < n; r++) { const i = r * n + c; if (!u.cells.includes(i) && (cand[i] & bit)) { cand[i] &= ~bit; progress = true; } }
          }
        } else {
          const bs = new Set(spots.map((i) => boxOf(st, Math.floor(i / n), i % n)));
          if (bs.size === 1) {
            const b = [...bs][0];
            for (const i of units[2 * n + b].cells) if (!u.cells.includes(i) && (cand[i] & bit)) { cand[i] &= ~bit; progress = true; }
          }
        }
        if (progress) stats.locked++;
      }
    }
    if (!progress) break;
  }
  const remaining = Array.from(st.cells).filter((v) => !v).length;
  const solvedByLogic = remaining === 0 && !contradiction;
  const score = stats.naked * 1 + stats.hidden * 2 + stats.locked * 3 + remaining * 6;
  return { solvedByLogic, remaining, contradiction, techniques: stats, score };
}

export function difficultyLabel(size, clues, grade) {
  if (!grade.solvedByLogic) return size === 6 ? "TRICKY" : "EXPERT";
  if (size === 6) return clues >= 20 ? "EASY" : clues >= 16 ? "MEDIUM" : "HARD";
  if (grade.techniques.locked === 0 && grade.techniques.hidden <= 6) return clues >= 36 ? "EASY" : "MEDIUM";
  return grade.techniques.locked <= 3 ? "HARD" : "EXPERT";
}

/** Generate a puzzle with a proven unique solution, digging toward targetClues. */
export function generatePuzzle({ size, seed, targetClues, symmetric = true }) {
  const rng = mulberry32(hashString(seed));
  const n = size;
  const solution = fillSolution(size, rng);
  const puzzle = solution.map((row) => row.slice());
  const order = shuffled(Array.from({ length: n * n }, (_, i) => i), rng);
  let clues = n * n;
  const tried = new Set();
  for (const i of order) {
    if (clues <= targetClues) break;
    const r = Math.floor(i / n), c = i % n;
    if (!puzzle[r][c] || tried.has(i)) continue;
    const group = [i];
    if (symmetric) {
      const j = (n - 1 - r) * n + (n - 1 - c);
      if (j !== i && puzzle[n - 1 - r][n - 1 - c]) group.push(j);
    }
    if (clues - group.length < targetClues && group.length > 1) group.pop();
    const saved = group.map((k) => puzzle[Math.floor(k / n)][k % n]);
    for (const k of group) { puzzle[Math.floor(k / n)][k % n] = 0; tried.add(k); }
    if (countSolutions(puzzle, size, 2).count !== 1) {
      group.forEach((k, gi) => { puzzle[Math.floor(k / n)][k % n] = saved[gi]; });
    } else {
      clues -= group.length;
    }
  }
  const grade = gradeDeduction(puzzle, size);
  return {
    size,
    seed,
    puzzle,
    solution,
    clues,
    givens: clues,
    grade,
    difficulty: difficultyLabel(size, clues, grade)
  };
}

export const CAMPAIGN = [
  { id: 1, name: "Title Block", size: 6, targetClues: 22, brief: "Warm up on a 6x6 sheet. Naked singles everywhere." },
  { id: 2, name: "Datum Line", size: 6, targetClues: 19, brief: "Fewer givens. Start pencilling candidates." },
  { id: 3, name: "Section A-A", size: 6, targetClues: 16, brief: "Hidden singles hide in the 2x3 blocks." },
  { id: 4, name: "Site Survey", size: 9, targetClues: 40, brief: "First full 9x9 sheet, generously dimensioned." },
  { id: 5, name: "Plan View", size: 9, targetClues: 34, brief: "Scan rows and columns for hidden singles." },
  { id: 6, name: "Elevation", size: 9, targetClues: 30, brief: "Locked candidates start to matter." },
  { id: 7, name: "Detail Callout", size: 9, targetClues: 27, brief: "Sparse givens. Keep the pencil notes honest." },
  { id: 8, name: "As-Built", size: 9, targetClues: 24, brief: "The final sheet. Every deduction counts." }
];

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

function decorate(p, extra) {
  return {
    ...p,
    puzzleText: gridToString(p.puzzle),
    solutionText: gridToString(p.solution),
    uniqueSolutions: 1,
    ...extra
  };
}

export function getCampaignBoard(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return cached("c" + spec.id, () => decorate(generatePuzzle({
    size: spec.size,
    seed: "sudogrid::campaign::" + spec.id,
    targetClues: spec.targetClues
  }), { mode: "campaign", key: "campaign:" + spec.id, id: spec.id, name: spec.name, brief: spec.brief }));
}

export function dailySize(dateStr) {
  const day = Math.floor(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)) / 86400000);
  return day % 2 === 0 ? 6 : 9;
}

export function getDailyBoard(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  return cached("d" + dateStr, () => {
    const size = dailySize(dateStr);
    const h = hashString("sudogrid::daily::" + dateStr);
    const targetClues = size === 6 ? 15 + (h % 5) : 27 + (h % 7);
    return decorate(generatePuzzle({ size, seed: "sudogrid::daily::" + dateStr, targetClues }), {
      mode: "daily", key: "daily:" + dateStr, date: dateStr,
      name: "Daily Grid " + dateStr,
      brief: "One UTC sheet per day, identical for everyone. Sizes alternate 6x6 and 9x9."
    });
  });
}

export function getEndlessBoard(round, seed = "draft") {
  const r = Math.max(1, Math.min(999, Math.floor(Number(round) || 1)));
  const s = String(seed || "draft").slice(0, 40);
  return cached("e" + r + ":" + s, () => {
    const size = r % 3 === 0 ? 6 : 9;
    const step = Math.min(r, 12);
    const targetClues = size === 6 ? Math.max(13, 22 - Math.floor(step / 2)) : Math.max(24, 40 - step);
    return decorate(generatePuzzle({ size, seed: "sudogrid::endless::" + s + "::" + r, targetClues }), {
      mode: "endless", key: "endless:" + s + ":" + r, round: r, runSeed: s,
      name: "Deduction " + String(r).padStart(2, "0"),
      brief: "Endless sheets. Each round digs out more givens."
    });
  });
}

/** Cells that break Sudoku rules against another filled cell (row, column, or block). */
export function findConflicts(grid, size) {
  const rows = normalizeGrid(grid, size);
  const n = rows.length;
  const g = geometry(n);
  const bad = new Set();
  const boxesAcross = n / g.boxCols;
  const check = (cells) => {
    const seen = new Map();
    for (const [r, c] of cells) {
      const v = rows[r][c];
      if (!v) continue;
      if (!seen.has(v)) seen.set(v, []);
      seen.get(v).push(r * n + c);
    }
    for (const list of seen.values()) if (list.length > 1) list.forEach((i) => bad.add(i));
  };
  for (let r = 0; r < n; r++) check(Array.from({ length: n }, (_, c) => [r, c]));
  for (let c = 0; c < n; c++) check(Array.from({ length: n }, (_, r) => [r, c]));
  for (let b = 0; b < n; b++) {
    const br = Math.floor(b / boxesAcross) * g.boxRows, bc = (b % boxesAcross) * g.boxCols;
    const cells = [];
    for (let dr = 0; dr < g.boxRows; dr++) for (let dc = 0; dc < g.boxCols; dc++) cells.push([br + dr, bc + dc]);
    check(cells);
  }
  return [...bad].sort((a, b) => a - b);
}

export function scoreRun(board, { timeMs = 0, mistakes = 0, hints = 0 } = {}) {
  const base = board.size === 6 ? 6000 : 9000;
  const clueBonus = (board.size * board.size - board.clues) * 40;
  const seconds = Math.floor(timeMs / 1000);
  const score = Math.max(100, base + clueBonus - seconds * 5 - mistakes * 250 - hints * 400);
  let stars = 3;
  if (mistakes > 0 || hints > 0) stars = 2;
  if (mistakes >= 3 || hints >= 3 || mistakes + hints >= 4) stars = 1;
  const parSec = board.size === 6 ? 240 : 600;
  return { score, stars, parSec, seconds };
}

export function formatTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/** Spoiler-free share card: shows the given pattern only, never the solution. */
export function buildDailyShareCard(dateStr, board, { timeMs = 0, mistakes = 0, hints = 0, streak = 0 } = {}) {
  const sc = scoreRun(board, { timeMs, mistakes, hints });
  const stars = "\u2605".repeat(sc.stars) + "\u2606".repeat(3 - sc.stars);
  const rows = board.puzzle.map((row) => row.map((v) => (v ? "\u25a0" : "\u25a1")).join(""));
  const lines = [
    "SUDOGRID DAILY " + dateStr,
    board.size + "x" + board.size + " " + board.difficulty + " | " + stars + " | " + formatTime(timeMs),
    "MISTAKES " + mistakes + " | HINTS " + hints + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "Unique solution verified"
  ];
  return lines.join("\n");
}

/** Server-authoritative completion check: grid must equal the proven unique solution and respect givens. */
export function verifyCompletion(board, grid) {
  const rows = normalizeGrid(grid, board.size);
  for (let r = 0; r < board.size; r++) {
    for (let c = 0; c < board.size; c++) {
      if (board.puzzle[r][c] && rows[r][c] !== board.puzzle[r][c]) return { solved: false, reason: "given-altered" };
    }
  }
  const filled = rows.every((row) => row.every((v) => v > 0));
  if (!filled) return { solved: false, reason: "incomplete" };
  if (!isCompleteValid(rows, board.size)) return { solved: false, reason: "rule-conflict", conflicts: findConflicts(rows, board.size) };
  const matches = rows.every((row, r) => row.every((v, c) => v === board.solution[r][c]));
  return { solved: matches, reason: matches ? "solved" : "mismatch" };
}
