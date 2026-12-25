// SpireMatch engine — deterministic 8x8 tactical gem-swap match-3 with cascades,
// 4/5-match overdrive specials (Line Driver, Cross Relay, Prism Core), rivet blockers.
// Isomorphic: runs in Node tests/server and in the browser via /shared/match.mjs.
// ForgeKit core primitives (vendored verbatim from /workspace/forgekit/lib/core.mjs so the
// module stays isomorphic when served at /shared/match.mjs and inside the static PublishKit bundle).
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
  function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  next.getState = () => a >>> 0;
  next.setState = (v) => { a = v >>> 0; };
  return next;
}
export function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
    throw new Error(`dailySeed requires YYYY-MM-DD date string, got: ${dateStr}`);
  }
  const seed = hashString(`${salt}::${dateStr}`);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}
export function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], streak = 0 }) {
  const starStr = "★".repeat(Math.max(0, Math.min(stars, maxStars))) + "☆".repeat(Math.max(0, maxStars - Math.max(0, Math.min(stars, maxStars))));
  const header = `${title} ${mode}${dateStr ? " " + dateStr : ""}`.trim();
  const statsParts = [starStr];
  if (score !== undefined && score !== null) statsParts.push(`SCORE ${score}`);
  if (streak > 0) statsParts.push(`STREAK ${streak}d`);
  const lines = [header, statsParts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length > 0) lines.push(...gridRows);
  return lines.join("\n");
}

export const COLS = 8;
export const ROWS = 8;
export const COLORS = 6;
export const BLITZ_MS = 60000;
export const EMPTY = -1;
export const RIVET = -2;
export const PRISM = 40;

export const KIND = { NORMAL: 0, LINE_H: 1, LINE_V: 2, CROSS: 3, PRISM: 4 };

export function kindOf(v) {
  if (v === PRISM) return KIND.PRISM;
  if (v >= 30) return KIND.CROSS;
  if (v >= 20) return KIND.LINE_V;
  if (v >= 10) return KIND.LINE_H;
  return KIND.NORMAL;
}
export function colorOf(v) {
  if (v < 0 || v === PRISM) return -1;
  return v % 10;
}
export function isSpecial(v) { return v >= 10; }

export function utcDateKey(d = new Date()) { return d.toISOString().slice(0, 10); }

export const CAMPAIGN = [
  { id: 1, name: "Spire Gate",       colors: 5, rivets: [], stars: [6000, 12000, 22000], teaches: "Swap adjacent crystals to line up 3. Cascades chain multipliers." },
  { id: 2, name: "Rivetworks",       colors: 5, rivets: [[3, 3], [4, 4], [3, 4], [4, 3]], stars: [6000, 12000, 20000], teaches: "Rivets crack when a match lands beside them. Clear every rivet for +300." },
  { id: 3, name: "Hex Conduit",      colors: 6, rivets: [], stars: [3000, 5500, 8000], teaches: "Six crystal types. Match 4 to forge a Line Driver that sweeps a row or column." },
  { id: 4, name: "Crossbeam Hall",   colors: 6, rivets: [[2, 1], [2, 6], [5, 1], [5, 6]], stars: [3000, 6000, 10000], teaches: "L and T matches forge a Cross Relay that blasts a row and a column." },
  { id: 5, name: "Prism Vault",      colors: 6, rivets: [[1, 3], [1, 4], [6, 3], [6, 4], [3, 0], [4, 7]], stars: [3500, 6500, 9000], teaches: "Match 5 in a line to forge a Prism Core. Swap it with any crystal to purge that color." },
  { id: 6, name: "Citadel Overdrive", colors: 6, rivets: [[0, 0], [0, 7], [7, 0], [7, 7], [3, 3], [3, 4], [4, 3], [4, 4]], stars: [3500, 7000, 11000], teaches: "Fill the Overdrive meter. At full charge the next match detonates an Overdrive Blast." }
];

export function getCampaignBoard(id) {
  const spec = CAMPAIGN.find((b) => b.id === Number(id));
  if (!spec) return null;
  return { ...spec, mode: "campaign", key: "campaign:" + spec.id, seed: hashString("spirematch::campaign::" + spec.id), timed: true, swapLimit: null };
}

export function getDailyBlitz(date = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) date = utcDateKey();
  const { seed } = dailySeed(date, "spirematch-daily");
  const rivets = [];
  const r = mulberry32(seed ^ 0x9e3779b9);
  const count = 4 + Math.floor(r() * 3);
  while (rivets.length < count) {
    const rr = 1 + Math.floor(r() * 6), cc = Math.floor(r() * 8);
    if (!rivets.some(([a, b]) => a === rr && b === cc)) rivets.push([rr, cc]);
  }
  return { id: date, name: "Daily Blitz " + date, mode: "daily", key: "daily:" + date, date, colors: 6, rivets, stars: [3500, 6000, 9500], seed, timed: true, swapLimit: null, teaches: "One seeded board per UTC day. Same crystals for everyone." };
}

export function getEndless(seedStr = "spire") {
  const s = String(seedStr || "spire").slice(0, 40);
  return { id: s, name: "Endless Swap", mode: "endless", key: "endless:" + s, seedStr: s, seed: hashString("spirematch::endless::" + s), colors: 6, rivets: [], stars: [3500, 6500, 11000], timed: false, swapLimit: 30, teaches: "30 swaps, no clock. Every cascade of 3 or more refunds a swap." };
}

export function setupFor(mode, opts = {}) {
  if (mode === "daily") return getDailyBlitz(opts.date);
  if (mode === "endless") return getEndless(opts.seed);
  return getCampaignBoard(opts.id ?? 1);
}

function idx(r, c) { return r * COLS + c; }
function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }

export function createGame(setup) {
  const g = {
    key: setup.key, mode: setup.mode, colors: setup.colors,
    rng: mulberry32(setup.seed >>> 0),
    grid: new Array(ROWS * COLS).fill(EMPTY),
    score: 0, swaps: 0, invalidSwaps: 0, cascadesTotal: 0, bestCascade: 0,
    overdrive: 0, overdriveBlasts: 0, specialsForged: 0, cleared: 0,
    rivetsTotal: 0, rivetsLeft: 0, swapLimit: setup.swapLimit, bonusAwarded: false,
    events: []
  };
  for (const [r, c] of setup.rivets || []) { g.grid[idx(r, c)] = RIVET; g.rivetsTotal++; }
  g.rivetsLeft = g.rivetsTotal;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (g.grid[idx(r, c)] === RIVET) continue;
      let color, guard = 0;
      do {
        color = Math.floor(g.rng() * g.colors);
        guard++;
      } while (guard < 50 && createsInitialMatch(g.grid, r, c, color));
      g.grid[idx(r, c)] = color;
    }
  }
  let guard = 0;
  while (!hasAnyMove(g) && guard++ < 20) reshuffle(g);
  return g;
}

function createsInitialMatch(grid, r, c, color) {
  if (c >= 2 && grid[idx(r, c - 1)] === color && grid[idx(r, c - 2)] === color) return true;
  if (r >= 2 && grid[idx(r - 1, c)] === color && grid[idx(r - 2, c)] === color) return true;
  return false;
}

export function cloneGame(g) {
  const rng = mulberry32(0);
  rng.setState(g.rng.getState());
  return { ...g, rng, grid: g.grid.slice(), events: [] };
}

// ---- match detection -------------------------------------------------------
export function findRuns(grid) {
  const runs = [];
  for (let r = 0; r < ROWS; r++) {
    let c = 0;
    while (c < COLS) {
      const col = colorOf(grid[idx(r, c)]);
      if (col < 0) { c++; continue; }
      let e = c + 1;
      while (e < COLS && colorOf(grid[idx(r, e)]) === col) e++;
      if (e - c >= 3) runs.push({ dir: "h", color: col, cells: Array.from({ length: e - c }, (_, k) => idx(r, c + k)) });
      c = e;
    }
  }
  for (let c = 0; c < COLS; c++) {
    let r = 0;
    while (r < ROWS) {
      const col = colorOf(grid[idx(r, c)]);
      if (col < 0) { r++; continue; }
      let e = r + 1;
      while (e < ROWS && colorOf(grid[idx(e, c)]) === col) e++;
      if (e - r >= 3) runs.push({ dir: "v", color: col, cells: Array.from({ length: e - r }, (_, k) => idx(r + k, c)) });
      r = e;
    }
  }
  return runs;
}

// Group runs into match shapes (connected through shared cells).
export function findShapes(grid) {
  const runs = findRuns(grid);
  const parent = runs.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const owner = new Map();
  runs.forEach((run, i) => {
    for (const cell of run.cells) {
      if (owner.has(cell)) parent[find(i)] = find(owner.get(cell));
      else owner.set(cell, i);
    }
  });
  const groups = new Map();
  runs.forEach((run, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(run);
  });
  return [...groups.values()].map((rs) => {
    const cells = new Set();
    rs.forEach((r) => r.cells.forEach((c) => cells.add(c)));
    const longest = rs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
    let type = "three";
    if (longest.cells.length >= 5) type = "five";
    else if (rs.length >= 2) type = "cross";
    else if (longest.cells.length === 4) type = "four";
    return { runs: rs, cells: [...cells], type, color: rs[0].color, longest };
  });
}

function swapCells(grid, a, b) { const t = grid[a]; grid[a] = grid[b]; grid[b] = t; }

export function isAdjacent(a, b) {
  const r1 = Math.floor(a / COLS), c1 = a % COLS, r2 = Math.floor(b / COLS), c2 = b % COLS;
  return Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1;
}

function wouldMatch(grid, a, b) {
  if (grid[a] < 0 || grid[b] < 0) return false;
  if (grid[a] === PRISM || grid[b] === PRISM) return true;
  if (isSpecial(grid[a]) && isSpecial(grid[b])) return true;
  swapCells(grid, a, b);
  const ok = findRuns(grid).length > 0;
  swapCells(grid, a, b);
  return ok;
}

export function listMoves(g) {
  const moves = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = idx(r, c);
      if (c + 1 < COLS && wouldMatch(g.grid, a, a + 1)) moves.push([a, a + 1]);
      if (r + 1 < ROWS && wouldMatch(g.grid, a, a + COLS)) moves.push([a, a + COLS]);
    }
  }
  return moves;
}
export function hasAnyMove(g) { return listMoves(g).length > 0; }

// ---- clearing --------------------------------------------------------------
function activate(grid, cell, cleared, queue, prismColor = -1) {
  if (cleared.has(cell)) return;
  const v = grid[cell];
  if (v < 0) return;
  cleared.add(cell);
  const k = kindOf(v);
  const r = Math.floor(cell / COLS), c = cell % COLS;
  if (k === KIND.LINE_H) { for (let cc = 0; cc < COLS; cc++) queue.push(idx(r, cc)); }
  else if (k === KIND.LINE_V) { for (let rr = 0; rr < ROWS; rr++) queue.push(idx(rr, c)); }
  else if (k === KIND.CROSS) {
    for (let cc = 0; cc < COLS; cc++) queue.push(idx(r, cc));
    for (let rr = 0; rr < ROWS; rr++) queue.push(idx(rr, c));
  } else if (k === KIND.PRISM) {
    const target = prismColor >= 0 ? prismColor : mostCommonColor(grid);
    for (let i = 0; i < grid.length; i++) if (colorOf(grid[i]) === target) queue.push(i);
  }
}

function mostCommonColor(grid) {
  const counts = new Array(COLORS).fill(0);
  for (const v of grid) { const c = colorOf(v); if (c >= 0) counts[c]++; }
  let best = 0;
  for (let i = 1; i < COLORS; i++) if (counts[i] > counts[best]) best = i;
  return best;
}

function resolveClears(grid, seeds, prismColor = -1) {
  const cleared = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const cell = queue.shift();
    if (grid[cell] === RIVET) { cleared.add(cell); continue; }
    activate(grid, cell, cleared, queue, prismColor);
  }
  return cleared;
}

function crackAdjacentRivets(grid, cleared) {
  const rivets = new Set();
  for (const cell of cleared) {
    const r = Math.floor(cell / COLS), c = cell % COLS;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (inBounds(rr, cc) && grid[idx(rr, cc)] === RIVET) rivets.add(idx(rr, cc));
    }
  }
  return rivets;
}

function applyGravity(g) {
  const grid = g.grid;
  const falls = [];
  for (let c = 0; c < COLS; c++) {
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const v = grid[idx(r, c)];
      if (v === RIVET) { write = r - 1; continue; }
      if (v === EMPTY) continue;
      // find next writable slot at or above? write moves upward skipping rivets
      while (write >= 0 && grid[idx(write, c)] === RIVET) write--;
      if (write < 0) break;
      if (write !== r) { grid[idx(write, c)] = v; grid[idx(r, c)] = EMPTY; falls.push([idx(r, c), idx(write, c)]); }
      write--;
    }
    // refill empties in this column: only cells that can be reached from the top through non-rivet path
    for (let r = 0; r < ROWS; r++) {
      if (grid[idx(r, c)] === EMPTY) {
        // blocked from above by rivet? crystals slide in from top; a rivet blocks refill only for cells beneath it
        // if any rivet above, refill from the side is not possible -> pull from above anyway by letting rivets be pass-through for spawning
        grid[idx(r, c)] = Math.floor(g.rng() * g.colors);
      }
    }
  }
  return falls;
}

function reshuffle(g) {
  const movable = [];
  for (let i = 0; i < g.grid.length; i++) if (g.grid[i] >= 0 && !isSpecial(g.grid[i])) movable.push(i);
  for (let attempt = 0; attempt < 60; attempt++) {
    for (let i = movable.length - 1; i > 0; i--) {
      const j = Math.floor(g.rng() * (i + 1));
      const a = movable[i], b = movable[j];
      swapCells(g.grid, a, b);
    }
    if (findRuns(g.grid).length === 0 && hasAnyMove(g)) return true;
  }
  return false;
}

// ---- swap ------------------------------------------------------------------
/**
 * Attempt to swap cells a and b. Returns { ok, steps, gained, cascades, invalid }.
 * steps: animation frames [{ type, cleared:[], forged:[{cell, value}], grid:[...] , cascade }]
 */
export function trySwap(g, a, b) {
  const result = { ok: false, invalid: false, gained: 0, cascades: 0, steps: [], reshuffled: false, overdriveBlast: false };
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= ROWS * COLS || b >= ROWS * COLS || !isAdjacent(a, b)) {
    result.invalid = true; return result;
  }
  const grid = g.grid;
  if (grid[a] < 0 || grid[b] < 0) { result.invalid = true; g.invalidSwaps++; return result; }
  swapCells(grid, a, b);
  const va = grid[a], vb = grid[b];
  const seeds = [];
  let prismColor = -1;
  let forced = false;
  if (va === PRISM || vb === PRISM) {
    forced = true;
    if (va === PRISM && vb === PRISM) {
      for (let i = 0; i < grid.length; i++) if (grid[i] >= 0) seeds.push(i);
    } else {
      const prismCell = va === PRISM ? a : b;
      const other = va === PRISM ? vb : va;
      prismColor = colorOf(other);
      seeds.push(prismCell);
      if (isSpecial(other)) seeds.push(va === PRISM ? b : a);
    }
  } else if (isSpecial(va) && isSpecial(vb)) {
    forced = true; seeds.push(a, b);
  } else if (isSpecial(va) || isSpecial(vb)) {
    // swapping a special with a normal crystal fires the special if no color match results; if a match results, normal resolution handles it
    if (findRuns(grid).length === 0) { forced = true; seeds.push(isSpecial(va) ? a : b); }
  }
  const shapes = forced ? [] : findShapes(grid);
  if (!forced && shapes.length === 0) {
    swapCells(grid, a, b);
    result.invalid = true; g.invalidSwaps++;
    return result;
  }
  result.ok = true;
  g.swaps++;
  let cascade = 0;
  let pendingShapes = shapes;
  let pendingSeeds = seeds;
  let firstStep = true;
  while (true) {
    cascade++;
    const cleared = new Set();
    const forged = [];
    if (pendingSeeds.length) {
      for (const s of resolveClears(grid, pendingSeeds, prismColor)) cleared.add(s);
      pendingSeeds = [];
    }
    for (const shape of pendingShapes) {
      const before = cleared.size;
      for (const s of resolveClears(grid, shape.cells)) cleared.add(s);
      void before;
      // forge specials
      let forgeValue = null;
      if (shape.type === "five") forgeValue = PRISM;
      else if (shape.type === "cross") forgeValue = 30 + shape.color;
      else if (shape.type === "four") forgeValue = (shape.longest.dir === "h" ? 20 : 10) + shape.color;
      if (forgeValue !== null) {
        let spot = shape.cells.includes(a) && firstStep ? a : shape.cells.includes(b) && firstStep ? b : shape.longest.cells[Math.floor(shape.longest.cells.length / 2)];
        if (shape.type === "cross") {
          const h = shape.runs.find((r) => r.dir === "h"), v = shape.runs.find((r) => r.dir === "v");
          const inter = h && v ? h.cells.find((c) => v.cells.includes(c)) : undefined;
          if (inter !== undefined && !(firstStep && (shape.cells.includes(a) || shape.cells.includes(b)))) spot = inter;
        }
        forged.push({ cell: spot, value: forgeValue });
        g.specialsForged++;
      }
    }
    firstStep = false;
    prismColor = -1;
    // rivets
    let rivetsCracked = 0;
    for (const rv of crackAdjacentRivets(grid, cleared)) { if (!cleared.has(rv)) { cleared.add(rv); } }
    // overdrive
    const crystalsCleared = [...cleared].filter((c) => grid[c] !== RIVET).length;
    g.overdrive = Math.min(100, g.overdrive + Math.ceil(crystalsCleared / 2) + (cascade - 1) * 2);
    let blast = [];
    if (g.overdrive >= 100) {
      g.overdrive = 0;
      g.overdriveBlasts++;
      result.overdriveBlast = true;
      const anchor = [...cleared][0] ?? idx(3, 3);
      const ar = Math.floor(anchor / COLS), ac = anchor % COLS;
      const blastSeeds = [];
      for (let k = 0; k < COLS; k++) blastSeeds.push(idx(ar, k));
      for (let k = 0; k < ROWS; k++) blastSeeds.push(idx(k, ac));
      const bc = resolveClears(grid, blastSeeds);
      for (const s of bc) if (!cleared.has(s)) { cleared.add(s); blast.push(s); }
    }
    for (const cell of cleared) {
      if (grid[cell] === RIVET) { rivetsCracked++; g.rivetsLeft--; }
      grid[cell] = EMPTY;
    }
    for (const f of forged) grid[f.cell] = f.value;
    const mult = cascade;
    const gained = Math.round((crystalsCleared * 20 + blast.length * 20 + rivetsCracked * 60 + forged.length * 40) * mult);
    g.score += gained;
    g.cleared += crystalsCleared + blast.length;
    result.gained += gained;
    result.steps.push({ type: "clear", cascade, cleared: [...cleared], blast, forged, gained, mult, rivetsCracked, grid: grid.slice() });
    applyGravity(g);
    result.steps.push({ type: "fall", cascade, grid: grid.slice() });
    pendingShapes = findShapes(grid);
    if (pendingShapes.length === 0) break;
    if (cascade > 30) break;
  }
  result.cascades = cascade;
  g.cascadesTotal += cascade;
  if (g.bestCascade < cascade) g.bestCascade = cascade;
  if (g.mode === "endless" && cascade >= 3) g.swapLimit += 1;
  if (findRuns(grid).length > 0) { /* safety */ }
  if (!hasAnyMove(g)) { reshuffle(g); result.reshuffled = true; result.steps.push({ type: "shuffle", grid: grid.slice() }); }
  if (g.rivetsTotal > 0 && g.rivetsLeft === 0 && !g.bonusAwarded) { g.bonusAwarded = true; g.score += 300; result.gained += 300; }
  return result;
}

export function swapsLeft(g) { return g.swapLimit === null ? null : Math.max(0, g.swapLimit - g.swaps); }
export function isFinished(g) { return g.swapLimit !== null && g.swaps >= g.swapLimit; }

export function replaySwaps(setup, swaps) {
  const g = createGame(setup);
  let illegal = 0;
  const log = [];
  for (const s of swaps) {
    if (isFinished(g)) break;
    const res = trySwap(g, s.a, s.b);
    if (!res.ok) illegal++;
    log.push({ ok: res.ok, gained: res.gained, cascades: res.cascades });
  }
  return { game: g, illegal, log };
}

export function starsFor(setup, score) {
  let s = 0;
  for (const t of setup.stars) if (score >= t) s++;
  return s;
}

export function shardsFor(score, stars) { return Math.floor(score / 250) + stars * 5; }

export function gridKey(g) { return g.grid.join(","); }

// Greedy bot used for par/target calibration and tests.
export function botPlay(setup, maxSwaps = 40) {
  const g = createGame(setup);
  const actions = [];
  for (let n = 0; n < maxSwaps && !isFinished(g); n++) {
    const moves = listMoves(g);
    if (!moves.length) break;
    let best = null, bestScore = -Infinity;
    for (const [a, b] of moves) {
      const c = cloneGame(g);
      const r = trySwap(c, a, b);
      const v = r.gained + (c.rivetsTotal - c.rivetsLeft) * 10;
      if (v > bestScore) { bestScore = v; best = [a, b]; }
    }
    trySwap(g, best[0], best[1]);
    actions.push({ a: best[0], b: best[1] });
  }
  return { game: g, actions };
}

export function buildDailyShareCard(date, g, streak = 0) {
  const stars = starsFor(getDailyBlitz(date), g.score);
  const rows = [];
  const glyphs = ["◆", "●", "▲", "■", "✚", "⬢"];
  for (let r = 0; r < ROWS; r += 2) {
    let row = "";
    for (let c = 0; c < COLS; c += 2) {
      const v = g.grid[idx(r, c)];
      row += v === RIVET ? "▣" : v < 0 ? "·" : glyphs[Math.max(0, colorOf(v))];
    }
    rows.push(row);
  }
  return formatShareCard({
    title: "SPIREMATCH", mode: "DAILY BLITZ", dateStr: date, score: g.score, stars, maxStars: 3,
    gridRows: [...rows, "SWAPS " + g.swaps + " | BEST CASCADE x" + g.bestCascade + " | OVERDRIVE " + g.overdriveBlasts], streak
  });
}
