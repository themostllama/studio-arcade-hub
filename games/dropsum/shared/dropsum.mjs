// DropSum — isomorphic rules engine (zero deps, zero AI).
// 6x11 LCD well. Numbered tiles 1-9 fall one at a time. Any contiguous horizontal
// or vertical run of 2+ tiles whose values add up to the active Target Sum
// flash-clears; tiles above fall and can chain gravity-cascade combos.

export const COLS = 6;
export const ROWS = 11;
export const TARGETS = [10, 12, 15];
export const DAILY_TILES = 30;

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

export function emptyBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}
export function cloneBoard(b) {
  return b.map((r) => r.slice());
}
export function boardKey(b) {
  let s = "";
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) s += b[r][c];
  return s;
}
export function countTiles(b) {
  let n = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (b[r][c]) n++;
  return n;
}
export function columnHeight(b, c) {
  let h = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (!b[r][c]) break;
    h++;
  }
  return h;
}
export function landingRow(b, c) {
  if (c < 0 || c >= COLS) return -1;
  for (let r = ROWS - 1; r >= 0; r--) if (!b[r][c]) return r;
  return -1;
}

/** Complement pairs (a, b) with a + b = target, both in 1..9. */
export function complementPairs(target) {
  const out = [];
  for (let a = 1; a <= 9; a++) {
    const b = target - a;
    if (b >= a && b <= 9) out.push([a, b]);
  }
  return out;
}

// ---------------------------------------------------------------- clears

function scanLine(cells, target, mark, runs, axis, fixed) {
  const n = cells.length;
  let i = 0;
  while (i < n) {
    if (!cells[i].v) { i++; continue; }
    let j = i;
    while (j + 1 < n && cells[j + 1].v) j++;
    // contiguous segment i..j
    for (let a = i; a <= j; a++) {
      let sum = 0;
      for (let b = a; b < j + 1 && b - a + 1 <= 9; b++) {
        sum += cells[b].v;
        if (b > a && sum === target) {
          const run = { axis, cells: [] };
          for (let k = a; k <= b; k++) {
            mark[cells[k].r][cells[k].c] = true;
            run.cells.push([cells[k].r, cells[k].c]);
          }
          run.sum = sum;
          run.fixed = fixed;
          runs.push(run);
        }
        if (sum >= target) break;
      }
    }
    i = j + 1;
  }
}

/** All cells belonging to any contiguous H/V run (length >= 2) summing to target. */
export function findSumRuns(board, target) {
  const mark = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const runs = [];
  for (let r = 0; r < ROWS; r++) {
    const cells = [];
    for (let c = 0; c < COLS; c++) cells.push({ v: board[r][c], r, c });
    scanLine(cells, target, mark, runs, "h", r);
  }
  for (let c = 0; c < COLS; c++) {
    const cells = [];
    for (let r = 0; r < ROWS; r++) cells.push({ v: board[r][c], r, c });
    scanLine(cells, target, mark, runs, "v", c);
  }
  let count = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (mark[r][c]) count++;
  return { mark, runs, count };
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

/** Repeatedly clear target-sum runs and drop tiles until stable. Deterministic. */
export function resolveCascades(board, target) {
  let b = cloneBoard(board);
  const waves = [];
  let cleared = 0;
  for (let guard = 0; guard < 64; guard++) {
    const f = findSumRuns(b, target);
    if (f.count === 0) break;
    const cells = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (f.mark[r][c]) { cells.push([r, c, b[r][c]]); b[r][c] = 0; }
    cleared += f.count;
    waves.push({ combo: waves.length + 1, count: f.count, cells, runs: f.runs.map((x) => ({ axis: x.axis, cells: x.cells })) });
    b = applyGravity(b);
  }
  return { board: b, waves, cleared, cascade: waves.length };
}

/** Drop value into column. Returns null if the column is full. */
export function dropInto(board, col, value, target) {
  const row = landingRow(board, col);
  if (row < 0) return null;
  const b = cloneBoard(board);
  b[row][col] = value;
  const res = resolveCascades(b, target);
  return { row, landed: b, ...res };
}

// ---------------------------------------------------------------- generator

function makeRng(state) {
  let a = state >>> 0;
  const fn = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.state = () => a >>> 0;
  return fn;
}

/**
 * Values v in 1..9 such that dropping v into some open column immediately
 * completes at least one target-sum run.
 */
export function wantedComplements(board, target) {
  const wanted = new Set();
  for (let c = 0; c < COLS; c++) {
    const row = landingRow(board, c);
    if (row < 0) continue;
    for (let v = 1; v <= 9; v++) {
      if (wanted.has(v)) continue;
      board[row][c] = v;
      const hit = findSumRuns(board, target).count > 0;
      board[row][c] = 0;
      if (hit) wanted.add(v);
    }
  }
  return wanted;
}

export const ASSIST_WINDOW = 3;

/**
 * Seeded complement-aware bag.
 * - Base stream: shuffled 9-bags holding every digit 1-9 exactly once, so every
 *   complement pair for targets 10/12/15 is always represented.
 * - Complement assist: when the settled board has wanted values (a tile that,
 *   dropped in some open column, would complete a target-sum run) and none of the
 *   next ASSIST_WINDOW queued tiles is wanted, a wanted complement is injected
 *   at the front of the queue.
 */
export function createBag(seed, target, saved = null) {
  const seedNum = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  let rng = makeRng(saved ? saved.rng : seedNum);
  let queue = saved ? saved.queue.slice() : [];
  let drawn = saved ? saved.drawn : 0;
  let injections = saved ? saved.injections : 0;
  function refill() {
    const bag = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    queue.push(...bag);
  }
  function ensure(n) { while (queue.length < n) refill(); }
  return {
    target,
    snapshot() { return { rng: rng.state(), queue: queue.slice(), drawn, injections }; },
    clone() { return createBag(seedNum, target, this.snapshot()); },
    stats() { return { drawn, injections }; },
    rawPeek(n) { ensure(n); return queue.slice(0, n); },
    next(board, activeTarget = target) {
      ensure(ASSIST_WINDOW + 1);
      if (board) {
        const wanted = wantedComplements(board, activeTarget);
        if (wanted.size > 0) {
          const window = queue.slice(0, ASSIST_WINDOW);
          if (!window.some((v) => wanted.has(v))) {
            const choices = [...wanted].sort((a, b) => a - b);
            const pick = choices[Math.floor(rng() * choices.length)];
            queue.unshift(pick);
            injections++;
          }
        }
      }
      drawn++;
      return queue.shift();
    },
    /** Next n tiles as they would be drawn if the board stayed exactly as-is. */
    preview(board, n = 3, activeTarget = target) {
      const c = this.clone();
      const out = [];
      for (let i = 0; i < n; i++) out.push(c.next(board, activeTarget));
      return out;
    }
  };
}

// ---------------------------------------------------------------- game

export const ENDLESS_SHIFT_EVERY = 15;

export function endlessTargetFor(placed) {
  return TARGETS[Math.floor(placed / ENDLESS_SHIFT_EVERY) % TARGETS.length];
}

/**
 * Create a run.
 * mode: "challenge" | "daily" | "endless"
 */
export function createGame({ mode = "endless", seed = "dropsum", target = 10, pieceLimit = 0, goalTiles = 0, id = null, name = "" } = {}) {
  const g = {
    mode,
    id,
    name,
    seed: String(seed),
    baseTarget: target,
    target,
    pieceLimit,
    goalTiles,
    board: emptyBoard(),
    bag: null,
    current: 0,
    next: [],
    placed: 0,
    tilesCleared: 0,
    clearEvents: 0,
    maxCombo: 0,
    score: 0,
    status: "playing", // playing | won | lost | done
    history: [],
    lastWaves: []
  };
  g.bag = createBag(g.seed, target);
  g.current = g.bag.next(g.board, g.target);
  g.next = g.bag.preview(g.board, 3, g.target);
  return g;
}

export function cloneGame(g) {
  return { ...g, board: cloneBoard(g.board), bag: g.bag.clone(), next: g.next.slice(), history: g.history.slice(), lastWaves: [] };
}

export function starsFor(g) {
  if (g.mode === "challenge") {
    if (g.tilesCleared < g.goalTiles) return 0;
    const spare = g.pieceLimit - g.placed;
    return spare >= 4 ? 3 : spare >= 2 ? 2 : 1;
  }
  const goal = g.goalTiles || 1;
  if (g.tilesCleared >= goal * 1.5) return 3;
  if (g.tilesCleared >= goal) return 2;
  return g.tilesCleared > 0 ? 1 : 0;
}

/** Place the current tile in column col and settle clears/cascades. */
export function playColumn(g, col) {
  if (g.status !== "playing") return { ok: false, reason: "finished" };
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return { ok: false, reason: "bad-column" };
  const value = g.current;
  const res = dropInto(g.board, col, value, g.target);
  if (!res) {
    g.status = "lost";
    return { ok: false, reason: "column-full", gameOver: true };
  }
  g.history.push(col);
  g.board = res.board;
  g.placed++;
  g.lastWaves = res.waves;
  if (res.cleared > 0) {
    g.tilesCleared += res.cleared;
    g.clearEvents += res.waves.length;
    g.maxCombo = Math.max(g.maxCombo, res.cascade);
    for (const w of res.waves) g.score += w.count * 10 * w.combo * (g.target >= 15 ? 2 : g.target >= 12 ? 1.5 : 1) | 0;
  } else {
    g.score += 1;
  }
  const out = { ok: true, col, value, row: res.row, waves: res.waves, cleared: res.cleared, cascade: res.cascade };

  if (g.mode === "challenge" && g.tilesCleared >= g.goalTiles) {
    g.status = "won";
  } else if (g.pieceLimit > 0 && g.placed >= g.pieceLimit) {
    g.status = g.mode === "challenge" ? (g.tilesCleared >= g.goalTiles ? "won" : "lost") : "done";
  } else {
    if (g.mode === "endless") g.target = endlessTargetFor(g.placed);
    g.current = g.bag.next(g.board, g.target);
    g.next = g.bag.preview(g.board, 3, g.target);
    // top-out: no column can accept the next tile
    let anyOpen = false;
    for (let c = 0; c < COLS; c++) if (landingRow(g.board, c) >= 0) { anyOpen = true; break; }
    if (!anyOpen) g.status = "lost";
  }
  out.status = g.status;
  return out;
}

export function replayColumns(config, columns) {
  const g = createGame(config);
  const log = [];
  for (const col of columns) {
    if (g.status !== "playing") break;
    const r = playColumn(g, col);
    log.push({ col, ok: r.ok, cleared: r.cleared || 0, cascade: r.cascade || 0 });
    if (!r.ok) break;
  }
  return { game: g, log };
}

// ---------------------------------------------------------------- solver

function evaluate(g) {
  let h = 0;
  let maxH = 0;
  let holes = 0;
  for (let c = 0; c < COLS; c++) {
    const ht = columnHeight(g.board, c);
    h += ht;
    maxH = Math.max(maxH, ht);
  }
  // reward keeping wanted complements reachable, penalize height
  return g.tilesCleared * 100 + g.score * 0.05 - h * 3 - maxH * 6 - holes;
}

/**
 * Deterministic beam-search solver. Returns { columns, tilesCleared, status, score }.
 */
export function solveGame(config, { beam = 48, branchOrder = [0, 1, 2, 3, 4, 5] } = {}) {
  const start = createGame(config);
  let frontier = [{ g: start, path: [], val: 0 }];
  let best = { g: start, path: [], val: evaluate(start) };
  const maxSteps = config.pieceLimit > 0 ? config.pieceLimit : 90;
  for (let step = 0; step < maxSteps; step++) {
    const next = [];
    const seen = new Set();
    for (const node of frontier) {
      if (node.g.status !== "playing") continue;
      for (const col of branchOrder) {
        const g = cloneGame(node.g);
        const r = playColumn(g, col);
        if (!r.ok) continue;
        const key = boardKey(g.board) + "|" + g.current + "|" + g.bag.snapshot().queue.slice(0, 3).join(",") + "|" + g.placed + "|" + g.target;
        if (seen.has(key)) continue;
        seen.add(key);
        const val = evaluate(g);
        const cand = { g, path: node.path.concat(col), val };
        next.push(cand);
        if (g.tilesCleared > best.g.tilesCleared || (g.tilesCleared === best.g.tilesCleared && val > best.val)) best = cand;
        if (g.status === "won") {
          return { columns: cand.path, tilesCleared: g.tilesCleared, status: g.status, score: g.score, maxCombo: g.maxCombo, placed: g.placed };
        }
      }
    }
    if (next.length === 0) break;
    next.sort((a, b) => b.val - a.val || a.path.join("").localeCompare(b.path.join("")));
    frontier = next.slice(0, beam);
  }
  // Prefer a finished successful line if best is mid-run
  return { columns: best.path, tilesCleared: best.g.tilesCleared, status: best.g.status, score: best.g.score, maxCombo: best.g.maxCombo, placed: best.g.placed };
}

// ---------------------------------------------------------------- challenges

export const CHALLENGE_SPECS = [
  { id: 1, name: "Opening Balance", target: 10, seed: "dropsum-challenge-1", pieceLimit: 14, brief: "Learn the register: pair digits that add to 10." },
  { id: 2, name: "Column Audit", target: 10, seed: "dropsum-challenge-2", pieceLimit: 18, brief: "Stack vertical runs. Gravity can chain a second sum." },
  { id: 3, name: "Twelve Percent", target: 12, seed: "dropsum-challenge-3", pieceLimit: 18, brief: "Target shifts to 12. Watch for 3+4+5 and 9+3." },
  { id: 4, name: "Cascade Credit", target: 12, seed: "dropsum-challenge-4", pieceLimit: 22, brief: "Set up drops that clear, fall, and clear again." },
  { id: 5, name: "Fifteen Line", target: 15, seed: "dropsum-challenge-5", pieceLimit: 22, brief: "Target 15 rewards longer runs: 4+5+6, 7+8." },
  { id: 6, name: "Closing Ledger", target: 15, seed: "dropsum-challenge-6", pieceLimit: 26, brief: "The long count. Keep the well low and chain cascades." }
];

const GOALS = { 1: 10, 2: 12, 3: 13, 4: 16, 5: 16, 6: 18 };
export const DAILY_GOAL = 22;

export function challengeConfig(spec, goalTiles = GOALS[spec.id]) {
  return { mode: "challenge", id: spec.id, name: spec.name, seed: spec.seed, target: spec.target, pieceLimit: spec.pieceLimit, goalTiles };
}

export function getChallenge(id) {
  const spec = CHALLENGE_SPECS.find((s) => s.id === Number(id));
  if (!spec) return null;
  return { ...spec, goalTiles: GOALS[spec.id] };
}

export function listChallenges() {
  return CHALLENGE_SPECS.map((s) => ({ id: s.id, name: s.name, brief: s.brief, target: s.target, pieceLimit: s.pieceLimit, goalTiles: GOALS[s.id] }));
}

// ---------------------------------------------------------------- daily

export function dailyTargetFor(dateStr) {
  return TARGETS[hashString("dropsum-target:" + dateStr) % TARGETS.length];
}

export function getDaily(dateStr = utcDateKey()) {
  return {
    date: dateStr,
    seed: "dropsum-daily:" + dateStr,
    target: dailyTargetFor(dateStr),
    pieceLimit: DAILY_TILES,
    goalTiles: DAILY_GOAL
  };
}

export function dailyConfig(dateStr) {
  const d = getDaily(dateStr);
  return { mode: "daily", seed: d.seed, target: d.target, pieceLimit: d.pieceLimit, goalTiles: d.goalTiles, name: "Daily Ledger " + dateStr };
}

export function endlessConfig(seed = "tally") {
  return { mode: "endless", seed: "dropsum-endless:" + seed, target: 10, pieceLimit: 0, goalTiles: 0, name: "Endless Tally" };
}

export function buildDailyShareCard(dateStr, { score = 0, tilesCleared = 0, maxCombo = 0, goalTiles = 1, streak = 0 } = {}) {
  const stars = tilesCleared >= goalTiles * 1.5 ? 3 : tilesCleared >= goalTiles ? 2 : tilesCleared > 0 ? 1 : 0;
  const fill = Math.max(0, Math.min(10, Math.round((tilesCleared / Math.max(1, goalTiles * 1.5)) * 10)));
  const bar = "▰".repeat(fill) + "▱".repeat(10 - fill);
  return [
    "DROPSUM · DAILY LEDGER " + dateStr,
    "TARGET " + getDaily(dateStr).target + "  " + "★".repeat(stars) + "☆".repeat(3 - stars),
    bar,
    "SCORE " + score + " · COMBO ×" + maxCombo + " · STREAK " + streak
  ].join("\n");
}
