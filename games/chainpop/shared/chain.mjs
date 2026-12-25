// ChainPop isomorphic rules engine — zero AI, fully deterministic rules-based generation.
// Directional charge blocks (4 arrow axes x 3 signal colors) fall into a 7x11 chamber.
// Inlined ForgeKit core primitives so this module is self-contained as /shared/chain.mjs and in the static ZIP.
function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  const next = function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.getState = () => a;
  next.setState = (v) => { a = v; };
  return next;
}
function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}
function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], streak = 0, tag = "" }) {
  const st = Math.max(0, Math.min(stars, maxStars));
  const starStr = "★".repeat(st) + "☆".repeat(maxStars - st);
  const parts = [starStr];
  if (score !== undefined && score !== null) parts.push("SCORE " + score);
  if (streak > 0) parts.push("STREAK " + streak + "d");
  const lines = [(title + " " + mode + (dateStr ? " " + dateStr : "")).trim(), parts.join(" | ")];
  if (gridRows.length) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

export const COLS = 7;
export const ROWS = 11;
export const COLORS = 3;
export const DIRS = ["U", "R", "D", "L"];
export const DIR_VEC = { U: [-1, 0], R: [0, 1], D: [1, 0], L: [0, -1] };
export const COLOR_NAMES = ["SAFETY", "SIGNAL", "RANGE"];
export const DAILY_DROPS = 24;
export const RANGE_COUNT = 8;

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function emptyGrid() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}
export function cloneGrid(g) {
  return g.map((row) => row.map((c) => (c ? { c: c.c, d: c.d } : null)));
}
export function gridKey(g) {
  let s = "";
  for (const row of g) for (const cell of row) s += cell ? cell.c + cell.d : ".";
  return s;
}
export function countBlocks(g) {
  let n = 0;
  for (const row of g) for (const cell of row) if (cell) n++;
  return n;
}

// ---------- Balanced bag generator ----------
// Each bag holds exactly one of every (color, direction) pair = 12 charges, shuffled by the seeded PRNG.
export function createBagStream(seed) {
  const rng = mulberry32(seed >>> 0);
  const queue = [];
  let bags = 0;
  function refill() {
    const bag = [];
    for (let c = 0; c < COLORS; c++) for (const d of DIRS) bag.push({ c, d });
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    queue.push(...bag);
    bags++;
  }
  return {
    snapshot() { return { queue: queue.map((p) => ({ ...p })), bags, rng: rng.getState() }; },
    restore(s) { queue.length = 0; queue.push(...s.queue.map((p) => ({ ...p }))); bags = s.bags; rng.setState(s.rng); },
    take(n) {
      while (queue.length < n) refill();
      return queue.splice(0, n).map((p) => ({ c: p.c, d: p.d }));
    },
    peek(n) {
      while (queue.length < n) refill();
      return queue.slice(0, n).map((p) => ({ c: p.c, d: p.d }));
    },
    get bags() { return bags; }
  };
}

// ---------- Physics ----------
export function applyGravity(g) {
  for (let c = 0; c < COLS; c++) {
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (g[r][c]) {
        const cell = g[r][c];
        g[r][c] = null;
        g[write][c] = cell;
        write--;
      }
    }
  }
  return g;
}

export function isToppedOut(g) {
  for (let c = 0; c < COLS; c++) if (!g[0][c]) return false;
  return true;
}

export function landingRow(g, col) {
  for (let r = ROWS - 1; r >= 0; r--) if (!g[r][col]) return r;
  return -1;
}

// Straight runs of 3+ same-color charges, horizontal or vertical.
export function findLines(g) {
  const marked = new Set();
  const lines = [];
  const scan = (cells) => {
    let i = 0;
    while (i < cells.length) {
      const [r, c] = cells[i];
      const cell = g[r][c];
      if (!cell) { i++; continue; }
      let j = i + 1;
      while (j < cells.length) {
        const [r2, c2] = cells[j];
        const o = g[r2][c2];
        if (!o || o.c !== cell.c) break;
        j++;
      }
      if (j - i >= 3) {
        const run = cells.slice(i, j);
        lines.push({ color: cell.c, cells: run });
        for (const [rr, cc] of run) marked.add(rr * COLS + cc);
      }
      i = j;
    }
  };
  for (let r = 0; r < ROWS; r++) scan(Array.from({ length: COLS }, (_, c) => [r, c]));
  for (let c = 0; c < COLS; c++) scan(Array.from({ length: ROWS }, (_, r) => [r, c]));
  return { marked, lines };
}

// One detonation wave: line matches ignite, then every ignited charge fires a kinetic
// shockwave along its arrow axis; struck charges ignite and fire their own shockwave.
export function detonationWave(g) {
  const { marked, lines } = findLines(g);
  if (marked.size === 0) return null;
  const ignited = new Set(marked);
  const queue = [...marked].sort((a, b) => a - b);
  const gen = new Map(queue.map((k) => [k, 1]));
  let relay = 1;
  const rays = [];
  const shockHits = new Set();
  while (queue.length) {
    const idx = queue.shift();
    const r0 = Math.floor(idx / COLS), c0 = idx % COLS;
    const cell = g[r0][c0];
    const [dr, dc] = DIR_VEC[cell.d];
    let r = r0 + dr, c = c0 + dc;
    const struck = [];
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
      const k = r * COLS + c;
      if (g[r][c]) {
        struck.push(k);
        if (!ignited.has(k)) {
          ignited.add(k);
          shockHits.add(k);
          queue.push(k);
          const ng = gen.get(idx) + 1;
          gen.set(k, ng);
          if (ng > relay) relay = ng;
        }
        break; // kinetic slug detonates on the first charge it strikes
      }
      r += dr; c += dc;
    }
    rays.push({ from: idx, dir: cell.d, end: [r - dr, c - dc], struck });
  }
  return { ignited, matched: marked, shockHits, rays, lines, relay };
}

// Full cascade after a lock: returns settled grid, cascade depth, cleared count, score, wave log.
export function resolveCascades(grid) {
  const g = cloneGrid(grid);
  const waves = [];
  let cleared = 0;
  let score = 0;
  let depth = 0;
  let bestRelay = 0;
  for (let guard = 0; guard < 64; guard++) {
    const wave = detonationWave(g);
    if (!wave) break;
    depth++;
    if (wave.relay > bestRelay) bestRelay = wave.relay;
    const cells = [...wave.ignited].sort((a, b) => a - b);
    for (const k of cells) g[Math.floor(k / COLS)][k % COLS] = null;
    cleared += cells.length;
    score += cells.length * 10 * depth + wave.shockHits.size * 5 * depth;
    waves.push({
      depth,
      matched: [...wave.matched].sort((a, b) => a - b),
      ignited: cells,
      shockHits: [...wave.shockHits].sort((a, b) => a - b),
      rays: wave.rays
    });
    applyGravity(g);
  }
  // Chain rating: the longest directional shockwave relay, or cascade depth if deeper.
  const chain = Math.max(depth, bestRelay);
  return { grid: g, depth, relay: bestRelay, chain, cleared, score, waves };
}

export function createGame(setup) {
  const stream = createBagStream(setup.seed);
  const game = {
    setup,
    grid: setup.initial ? cloneGrid(setup.initial) : emptyGrid(),
    queue: stream.peek(4),
    stream,
    drops: 0,
    score: 0,
    cleared: 0,
    bestChain: 0,
    chainLog: [],
    over: false,
    dropsLeft: setup.drops ?? null
  };
  return game;
}

export function currentPiece(game) {
  return game.queue[0];
}

// Drop action: { col, rot } — rot rotates the arrow clockwise rot quarter-turns.
export function dropPiece(game, action) {
  if (game.over) return { ok: false, reason: "over" };
  const col = action.col;
  const rot = ((action.rot % 4) + 4) % 4;
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return { ok: false, reason: "col" };
  const row = landingRow(game.grid, col);
  if (row < 0) return { ok: false, reason: "full" };
  const piece = game.stream.take(1)[0];
  game.queue = game.stream.peek(4);
  const d = DIRS[(DIRS.indexOf(piece.d) + rot) % 4];
  game.grid[row][col] = { c: piece.c, d };
  game.drops++;
  const res = resolveCascades(game.grid);
  game.grid = res.grid;
  game.score += res.score;
  game.cleared += res.cleared;
  if (res.chain > game.bestChain) game.bestChain = res.chain;
  game.chainLog.push(res.chain);
  if (game.dropsLeft !== null) {
    game.dropsLeft--;
    if (game.dropsLeft <= 0) game.over = true;
  }
  // Top-out: the chamber is lost only when no column can accept another charge.
  if (!game.over && isToppedOut(game.grid)) game.over = true;
  return { ok: true, row, col, piece: { c: piece.c, d }, placed: { c: piece.c, d }, waves: res.waves, depth: res.depth, chain: res.chain, gained: res.score };
}

export function legalActions(game) {
  const out = [];
  if (game.over) return out;
  for (let col = 0; col < COLS; col++) {
    if (landingRow(game.grid, col) < 0) continue;
    for (let rot = 0; rot < 4; rot++) out.push({ col, rot });
  }
  return out;
}

export function cloneGame(game) {
  const c = {
    snap: game.stream.snapshot(),
    setup: game.setup,
    grid: cloneGrid(game.grid),
    queue: game.queue.map((p) => ({ ...p })),
    stream: null,
    _taken: game.drops,
    drops: game.drops,
    score: game.score,
    cleared: game.cleared,
    bestChain: game.bestChain,
    chainLog: game.chainLog.slice(),
    over: game.over,
    dropsLeft: game.dropsLeft
  };
  c.stream = createBagStream(0);
  c.stream.restore(c.snap);
  return c;
}

// Replay helper that re-creates the stream deterministically.
export function replayDrops(setup, actions) {
  const game = createGame(setup);
  const log = [];
  for (const a of actions) {
    const r = dropPiece(game, a);
    if (!r.ok) return { game, log, illegal: a };
    log.push(r);
  }
  return { game, log, illegal: null };
}

export function objectiveValue(game, goal) {
  if (goal.type === "score") return game.score;
  if (goal.type === "chain") return game.bestChain;
  if (goal.type === "clear") return game.cleared;
  return game.score;
}
export function objectiveMet(game, goal) {
  return objectiveValue(game, goal) >= goal.target;
}

// ---------- Solver (deterministic beam search) ----------
function stateHash(game) {
  return gridKey(game.grid) + "|" + game.drops;
}

export function solveSetup(setup, goal, { beam = 90, maxDrops = null } = {}) {
  const limit = maxDrops ?? setup.drops ?? 30;
  let frontier = [{ game: createGame(setup), path: [] }];
  let best = { value: objectiveValue(frontier[0].game, goal), path: [], game: frontier[0].game };
  for (let step = 0; step < limit; step++) {
    const next = [];
    const seen = new Set();
    for (const node of frontier) {
      for (const a of legalActions(node.game)) {
        const g = cloneGame(node.game);
        dropPiece(g, a);
        const key = stateHash(g) + "|" + g.score + "|" + g.bestChain + "|" + g.cleared;
        if (seen.has(key)) continue;
        seen.add(key);
        const path = node.path.concat([{ col: a.col, rot: a.rot }]);
        const value = objectiveValue(g, goal);
        if (value > best.value || (value === best.value && path.length < best.path.length)) best = { value, path, game: g };
        if (objectiveMet(g, goal)) return { solved: true, path, value, drops: path.length };
        if (!g.over) next.push({ game: g, path, value, chain: g.bestChain, score: g.score });
      }
    }
    if (!next.length) break;
    next.sort((x, y) => (y.value - x.value) || (y.score - x.score) || (y.chain - x.chain));
    frontier = next.slice(0, beam);
  }
  return { solved: false, path: best.path, value: best.value, drops: best.path.length };
}

// Faster solver: keeps live game clones by re-simulating streams via a snapshot of queue consumption.
// (solveSetup replays from scratch; fine for verification sizes.)

// ---------- Range Challenges (campaign) ----------
export const RANGE_SPECS = [
  { id: 1, name: "RANGE 01 · ZEROING", goal: { type: "clear" }, drops: 9, fill: 0, minDrops: 3, teaches: "Drop charges; align 3 of one signal color to detonate." },
  { id: 2, name: "RANGE 02 · CROSSFIRE", goal: { type: "chain" }, drops: 10, fill: 1, minDrops: 3, teaches: "Each arrow fires a shockwave slug that ignites the first charge it strikes." },
  { id: 3, name: "RANGE 03 · COOK-OFF", goal: { type: "score" }, drops: 10, fill: 2, minDrops: 4, teaches: "Rotate arrows before lock to aim the shockwave." },
  { id: 4, name: "RANGE 04 · RICOCHET BAY", goal: { type: "chain" }, drops: 11, fill: 3, minDrops: 3, teaches: "Gravity after a blast can align fresh lines: cascades." },
  { id: 5, name: "RANGE 05 · SALVO DRILL", goal: { type: "score" }, drops: 12, fill: 3, minDrops: 4, teaches: "Chain depth multiplies every charge cleared." },
  { id: 6, name: "RANGE 06 · DEEP MAGAZINE", goal: { type: "clear" }, drops: 12, fill: 4, minDrops: 4, teaches: "Downward arrows punch into the stack below." },
  { id: 7, name: "RANGE 07 · CHAIN DOCTRINE", goal: { type: "chain" }, drops: 13, fill: 4, minDrops: 4, teaches: "Set up multi-direction cascades for deep chains." },
  { id: 8, name: "RANGE 08 · LIVE FIRE", goal: { type: "score" }, drops: 14, fill: 5, minDrops: 5, teaches: "Full rangefinder doctrine under a tight drop budget." }
];

function seedInitial(seed, fillRows) {
  const g = emptyGrid();
  if (!fillRows) return g;
  const rng = mulberry32(seed ^ 0x9e3779b9);
  for (let attempt = 0; attempt < 200; attempt++) {
    const t = emptyGrid();
    for (let r = ROWS - fillRows; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (rng() < 0.18 && r !== ROWS - 1) continue; // occasional gap
        t[r][c] = { c: Math.floor(rng() * COLORS), d: DIRS[Math.floor(rng() * 4)] };
      }
    }
    applyGravity(t);
    if (!findLines(t).marked.size) return t;
  }
  return g;
}

const rangeCache = new Map();

// Best objective reachable using at most k drops (exhaustive for small k, beam otherwise).
function bestWithin(setup, goal, k, beam) {
  let frontier = [{ game: createGame(setup), path: [] }];
  let best = 0;
  for (let step = 0; step < k; step++) {
    const next = [];
    for (const node of frontier) {
      for (const a of legalActions(node.game)) {
        const g = cloneGame(node.game);
        dropPiece(g, a);
        best = Math.max(best, objectiveValue(g, goal));
        if (!g.over) next.push({ game: g, path: null, v: objectiveValue(g, goal), score: g.score });
      }
    }
    next.sort((x, y) => (y.v - x.v) || (y.score - x.score));
    frontier = next.slice(0, beam);
    if (!frontier.length) break;
  }
  return best;
}

export function getRangeChallenge(id) {
  const spec = RANGE_SPECS.find((s) => s.id === Number(id));
  if (!spec) return null;
  if (rangeCache.has(spec.id)) return rangeCache.get(spec.id);
  const seed = hashString("chainpop-range-" + spec.id);
  const setup = { seed, initial: seedInitial(seed, spec.fill), drops: spec.drops, mode: "range", id: spec.id };
  const type = spec.goal.type;
  const probe = solveSetup(setup, { type, target: Infinity }, { beam: 80 });
  const best = probe.value;
  const early = bestWithin(setup, { type }, spec.minDrops - 1, 400);
  let target;
  if (type === "chain") target = Math.max(2, Math.min(best, Math.max(early + 1, best - 1)));
  else target = Math.max(early + 1, Math.round(best * 0.8));
  if (target > best) target = best;
  if (type !== "chain") target = Math.max(3, Math.floor(target / (type === "score" ? 10 : 1)) * (type === "score" ? 10 : 1));
  const goal = { type, target };
  const sol = solveSetup(setup, goal, { beam: 100 });
  const out = {
    id: spec.id, key: "range:" + spec.id, name: spec.name, teaches: spec.teaches,
    goal, drops: spec.drops, seed, initial: setup.initial,
    queuePreview: createBagStream(seed).peek(spec.drops + 3),
    solution: sol.path, solved: sol.solved, solverValue: best, earlyBest: early, minDrops: spec.minDrops
  };
  rangeCache.set(spec.id, out);
  return out;
}

// ---------- Daily Salvo ----------
const dailyCache = new Map();
export function getDailySalvo(dateStr = utcDateKey()) {
  if (dailyCache.has(dateStr)) return dailyCache.get(dateStr);
  const { seed } = dailySeed(dateStr, "chainpop-daily-salvo");
  const setup = { seed, initial: emptyGrid(), drops: DAILY_DROPS, mode: "daily", date: dateStr };
  // Par = best score a strong deterministic beam finds; target = 60% of par (reachable), 3 stars = par.
  const probe = solveSetup(setup, { type: "score", target: Infinity }, { beam: 60 });
  const par = Math.max(100, probe.value);
  const target = Math.max(60, Math.floor(par * 0.55 / 10) * 10);
  const goal = { type: "score", target };
  // The probe's best line is the stored proof; trim it at the drop where the target is first reached.
  const proof = [];
  const g = createGame(setup);
  for (const a of probe.path) {
    if (g.over) break;
    dropPiece(g, a);
    proof.push(a);
    if (g.score >= target) break;
  }
  const sol = { path: proof, solved: g.score >= target };
  const out = {
    date: dateStr, key: "daily:" + dateStr, seed, drops: DAILY_DROPS, goal, par,
    initial: emptyGrid(), queuePreview: createBagStream(seed).peek(DAILY_DROPS + 3),
    solution: sol.path, solved: sol.solved, bestFound: probe.path
  };
  dailyCache.set(dateStr, out);
  return out;
}

// ---------- Endless Cascade ----------
export function getEndless(seedStr = "salvo", stage = 1) {
  const seed = hashString("chainpop-endless-" + seedStr + "-" + stage);
  return {
    seed, seedStr, stage, key: "endless:" + seedStr + ":" + stage, mode: "endless",
    initial: emptyGrid(), drops: null, goal: { type: "score", target: 0 },
    queuePreview: createBagStream(seed).peek(6)
  };
}

export function setupFor(mode, ref) {
  if (mode === "daily") {
    const d = getDailySalvo(ref.date);
    return { seed: d.seed, initial: d.initial, drops: d.drops, goal: d.goal, key: d.key, par: d.par, date: d.date };
  }
  if (mode === "endless") {
    const e = getEndless(ref.seed, ref.stage);
    return { seed: e.seed, initial: e.initial, drops: null, goal: e.goal, key: e.key };
  }
  const r = getRangeChallenge(ref.id);
  if (!r) return null;
  return { seed: r.seed, initial: r.initial, drops: r.drops, goal: r.goal, key: r.key, id: r.id };
}

export function scoreStars(setup, game, mode) {
  if (mode === "endless") return Math.min(3, Math.floor(game.score / 400));
  if (mode === "daily") {
    if (game.score >= setup.par) return 3;
    if (game.score >= setup.goal.target * 0.8 + setup.par * 0.2) return 2;
    return game.score >= setup.goal.target ? 1 : 0;
  }
  if (!objectiveMet(game, setup.goal)) return 0;
  const spare = game.dropsLeft ?? 0;
  return spare >= 3 ? 3 : spare >= 1 ? 2 : 1;
}

export function buildDailyShareCard(dateStr, game, streak = 0) {
  const d = getDailySalvo(dateStr);
  const stars = scoreStars({ par: d.par, goal: d.goal }, game, "daily");
  const rows = [];
  for (let i = 0; i < game.chainLog.length; i += 12) {
    rows.push(game.chainLog.slice(i, i + 12).map((n) => (n >= 3 ? "🟥" : n === 2 ? "🟨" : n === 1 ? "🟩" : "⬛")).join(""));
  }
  return formatShareCard({
    title: "CHAINPOP",
    mode: "DAILY SALVO",
    dateStr,
    score: game.score,
    stars,
    gridRows: rows,
    streak,
    tag: "BEST CHAIN x" + game.bestChain + " · TARGET " + d.goal.target + " · PAR " + d.par
  });
}
