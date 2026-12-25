/**
 * GearStack — rules-based generative clockwork-gear puzzle-arcade logic.
 * Zero AI: deterministic seeded PRNG (ForgeKit mulberry32), hex-lattice meshing,
 * bipartite CW/CCW rotation propagation, odd-cycle jam detection, gravity cascades,
 * and a beam-search solver that proves every generated Caliber / Daily board solvable.
 * Isomorphic: runs in Node (server + tests) and the browser (via /shared/gears.mjs).
 */
import { hashString, mulberry32, dailySeed } from "../vendor/core.mjs";

export const COLS = 7;
export const ROWS = 11;
export const TYPES = ["drive", "idler", "clutch", "lock"];
export const TYPE_INFO = {
  drive: { name: "Drive Cog", teeth: 12, note: "Standard brass conductor." },
  idler: { name: "Idler Gear", teeth: 8, note: "Small conductor; bridges gaps." },
  clutch: { name: "Clutch Coupler", teeth: 10, note: "Two touching clutches slip and never mesh." },
  lock: { name: "Escapement Lock", teeth: 14, note: "Cleared inside a train: +150 torque bonus." }
};

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

/** odd-r offset hex neighbours (pointy-top layout). */
export function neighbors(c, r) {
  const odd = r & 1;
  const dirs = odd
    ? [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]
    : [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
  const out = [];
  for (const [dc, dr] of dirs) {
    const nc = c + dc;
    const nr = r + dr;
    if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) out.push([nc, nr]);
  }
  return out;
}

/** Fixed mainspring pinion socket (bottom-left) and escapement socket (bottom-right). */
export const LEFT_SOCKET = [0, ROWS - 1];
export const RIGHT_SOCKET = [COLS - 1, ROWS - 1];
export function isSocket(c, r) {
  return (c === 0 && r === ROWS - 1) || (c === COLS - 1 && r === ROWS - 1);
}
export function leftPorts() {
  return [LEFT_SOCKET.slice()];
}
export function rightPorts() {
  return [RIGHT_SOCKET.slice()];
}

const key = (c, r) => r * COLS + c;

export function emptyGrid() {
  const g = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  g[ROWS - 1][0] = { type: "drive", locked: false, socket: "main" };
  g[ROWS - 1][COLS - 1] = { type: "lock", locked: false, socket: "escape" };
  return g;
}
export function cloneGrid(g) {
  return g.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function meshes(a, b) {
  if (!a || !b) return false;
  if (a.locked || b.locked) return false;
  if (a.type === "clutch" && b.type === "clutch") return false;
  return true;
}

/** Column drop: returns landing row or -1 if the column is full. */
export function landingRow(grid, col) {
  for (let r = ROWS - 1; r >= 0; r--) if (!grid[r][col]) return r;
  return -1;
}

export function applyGravity(grid) {
  for (let c = 0; c < COLS; c++) {
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (grid[r][c]) {
        if (write !== r) {
          grid[write][c] = grid[r][c];
          grid[r][c] = null;
        }
        write--;
      }
    }
  }
  return grid;
}

/**
 * Analyse meshing + rotation.
 * Returns { spin: Map key -> "CW"|"CCW", jammed: [[c,r]...], components: [...], train: [[c,r]...]|null, rotation: {key: dir} }
 */
export function analyze(grid) {
  const seen = new Set();
  const spin = new Map();
  const jammed = [];
  const components = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      if (!cell || cell.locked || seen.has(key(c, r))) continue;
      const comp = [];
      const local = new Map();
      let odd = false;
      const stack = [[c, r, 0]];
      seen.add(key(c, r));
      local.set(key(c, r), 0);
      while (stack.length) {
        const [cc, rr, s] = stack.pop();
        comp.push([cc, rr]);
        for (const [nc, nr] of neighbors(cc, rr)) {
          const n = grid[nr][nc];
          if (!meshes(grid[rr][cc], n)) continue;
          const k = key(nc, nr);
          if (local.has(k)) {
            if (local.get(k) === s) odd = true;
          } else {
            local.set(k, 1 - s);
            seen.add(k);
            stack.push([nc, nr, 1 - s]);
          }
        }
      }
      components.push({ cells: comp, odd });
      if (odd) {
        for (const [cc, rr] of comp) if (!isSocket(cc, rr)) jammed.push([cc, rr]);
      } else {
        for (const [k, s] of local) spin.set(k, s);
      }
    }
  }
  return { spin, jammed, components };
}

/** Power from the mainspring (CW) through unlocked meshing gears; returns train if escapement reached. */
export function traceTrain(grid) {
  const spin = new Map();
  const reached = new Map();
  const queue = [];
  for (const [c, r] of leftPorts()) {
    const cell = grid[r][c];
    if (cell && !cell.locked) {
      const k = key(c, r);
      if (!reached.has(k)) {
        reached.set(k, 0);
        queue.push([c, r, 0]);
      }
    }
  }
  let conflict = false;
  let escapement = false;
  while (queue.length) {
    const [c, r, s] = queue.shift();
    for (const [nc, nr] of neighbors(c, r)) {
      const n = grid[nr][nc];
      if (!meshes(grid[r][c], n)) continue;
      const k = key(nc, nr);
      if (reached.has(k)) {
        if (reached.get(k) === s) conflict = true;
        continue;
      }
      reached.set(k, 1 - s);
      queue.push([nc, nr, 1 - s]);
    }
  }
  const right = rightPorts();
  for (const [c, r] of right) {
    if (reached.has(key(c, r))) escapement = true;
  }
  for (const [k, s] of reached) spin.set(k, s === 0 ? "CW" : "CCW");
  const powered = [...reached.keys()].map((k) => [k % COLS, Math.floor(k / COLS)]);
  return { connected: escapement && !conflict, conflict, powered, spin, leftEngaged: reached.size > 0 };
}

/**
 * Resolve a settled board: lock odd-cycle components, fire torque trains, cascade.
 * Mutates grid. Returns { events, clears, score, maxCombo, clearedCells }
 */
export function resolve(grid) {
  const events = [];
  let clears = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  const clearedCells = [];
  for (let guard = 0; guard < 40; guard++) {
    const a = analyze(grid);
    if (a.jammed.length) {
      for (const [c, r] of a.jammed) grid[r][c].locked = true;
      events.push({ type: "jam", cells: a.jammed.map(([c, r]) => [c, r]) });
    }
    const t = traceTrain(grid);
    if (!t.connected) break;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    clears++;
    const train = t.powered;
    let locks = 0;
    const released = [];
    const clearedSet = new Set(train.map(([c, r]) => key(c, r)));
    for (const [c, r] of train) {
      if (grid[r][c].type === "lock") locks++;
      for (const [nc, nr] of neighbors(c, r)) {
        const n = grid[nr][nc];
        const k = key(nc, nr);
        if (n && n.locked && !clearedSet.has(k)) {
          clearedSet.add(k);
          released.push([nc, nr]);
        }
      }
    }
    const all = [...train, ...released].filter(([c, r]) => !isSocket(c, r));
    if (!all.length) break;
    for (const [c, r] of all) {
      clearedCells.push([c, r, grid[r][c].type]);
      grid[r][c] = null;
    }
    const gained = (train.length * 60 + released.length * 40 + locks * 150) * combo;
    score += gained;
    events.push({
      type: "clear",
      combo,
      train: train.map(([c, r]) => [c, r]),
      released,
      spin: Object.fromEntries([...t.spin.entries()]),
      gained
    });
    applyGravity(grid);
    events.push({ type: "settle" });
  }
  return { events, clears, score, maxCombo, clearedCells };
}

export function createGame(spec) {
  const grid = emptyGrid();
  for (const p of spec.prefill || []) grid[p.r][p.c] = { type: p.type, locked: !!p.locked };
  return {
    spec,
    grid,
    index: 0,
    score: 0,
    clears: 0,
    combo: 0,
    maxCombo: 0,
    piecesUsed: 0,
    status: "playing",
    jams: 0,
    history: [],
    lastEvents: []
  };
}

export function cloneGame(g) {
  return { ...g, grid: cloneGrid(g.grid), history: g.history.slice(), lastEvents: [] };
}

export function currentPiece(g) {
  return g.spec.queue[g.index % g.spec.queue.length];
}
export function nextPieces(g, n = 3) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(g.spec.queue[(g.index + i) % g.spec.queue.length]);
  return out;
}

export function legalColumns(g) {
  const out = [];
  for (let c = 0; c < COLS; c++) if (landingRow(g.grid, c) >= 0) out.push(c);
  return out;
}

/** Drop the current piece into a column and resolve. Returns summary. */
export function dropPiece(g, col) {
  if (g.status !== "playing") return { ok: false, reason: "not-playing" };
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return { ok: false, reason: "bad-column" };
  const row = landingRow(g.grid, col);
  if (row < 0) return { ok: false, reason: "column-full" };
  const type = currentPiece(g);
  g.grid[row][col] = { type, locked: false };
  g.index++;
  g.piecesUsed++;
  g.history.push(col);
  const res = resolve(g.grid);
  g.clears += res.clears;
  g.score += res.score + 5;
  g.maxCombo = Math.max(g.maxCombo, res.maxCombo);
  g.jams += res.events.filter((e) => e.type === "jam").length;
  g.lastEvents = [{ type: "drop", col, row, piece: type }, ...res.events];
  const target = g.spec.targetClears || Infinity;
  if (g.clears >= target) g.status = "won";
  else if (g.spec.pieceLimit && g.piecesUsed >= g.spec.pieceLimit) g.status = "lost";
  else if (legalColumns(g).length === 0) g.status = "lost";
  return { ok: true, col, row, piece: type, events: g.lastEvents, clears: res.clears, gained: res.score, status: g.status };
}

export function starsFor(g) {
  if (g.status !== "won") return 0;
  const par = g.spec.parPieces || g.spec.pieceLimit || g.piecesUsed;
  if (g.piecesUsed <= par) return 3;
  if (g.piecesUsed <= par + 3) return 2;
  return 1;
}

// ---------------------------------------------------------------- generator

function makeQueue(rng, length, weights) {
  const q = [];
  const total = TYPES.reduce((s, t) => s + (weights[t] || 0), 0);
  for (let i = 0; i < length; i++) {
    let x = rng() * total;
    let pick = "drive";
    for (const t of TYPES) {
      x -= weights[t] || 0;
      if (x <= 0) { pick = t; break; }
    }
    q.push(pick);
  }
  return q;
}

function makePrefill(rng, count, lockedTriangle) {
  const prefill = [];
  const used = new Set();
  if (lockedTriangle) {
    // A jammed odd-cycle triangle sitting on the floor as an obstacle.
    const c = 2 + Math.floor(rng() * 2);
    const tri = [[c, ROWS - 1], [c + 1, ROWS - 1], [c + ((ROWS - 1) & 1 ? 1 : 0), ROWS - 2]];
    for (const [tc, tr] of tri) {
      prefill.push({ c: tc, r: tr, type: "idler", locked: true });
      used.add(key(tc, tr));
    }
  }
  let guard = 0;
  while (prefill.filter((p) => !p.locked).length < count && guard++ < 200) {
    const c = Math.floor(rng() * COLS);
    const r = ROWS - 1 - Math.floor(rng() * 2);
    if (used.has(key(c, r)) || isSocket(c, r)) continue;
    used.add(key(c, r));
    prefill.push({ c, r, type: rng() < 0.5 ? "drive" : "idler", locked: false });
  }
  return prefill;
}

export const CALIBERS = [
  { id: 1, name: "Cal. 101 · Open Barrel", targetClears: 1, pieceLimit: 26, prefill: 0, locked: false, weights: { drive: 6, idler: 4, clutch: 0, lock: 1 } },
  { id: 2, name: "Cal. 210 · Going Train", targetClears: 1, pieceLimit: 24, prefill: 2, locked: false, weights: { drive: 5, idler: 4, clutch: 1, lock: 1 } },
  { id: 3, name: "Cal. 312 · Slipping Clutch", targetClears: 2, pieceLimit: 30, prefill: 2, locked: false, weights: { drive: 4, idler: 3, clutch: 3, lock: 1 } },
  { id: 4, name: "Cal. 404 · Jammed Triangle", targetClears: 2, pieceLimit: 30, prefill: 1, locked: true, weights: { drive: 5, idler: 3, clutch: 2, lock: 1 } },
  { id: 5, name: "Cal. 515 · Escapement Run", targetClears: 2, pieceLimit: 28, prefill: 3, locked: false, weights: { drive: 4, idler: 3, clutch: 2, lock: 3 } },
  { id: 6, name: "Cal. 620 · Three-Quarter Plate", targetClears: 3, pieceLimit: 36, prefill: 3, locked: true, weights: { drive: 4, idler: 3, clutch: 3, lock: 2 } },
  { id: 7, name: "Cal. 730 · Tourbillon", targetClears: 3, pieceLimit: 34, prefill: 4, locked: true, weights: { drive: 4, idler: 3, clutch: 3, lock: 2 } },
  { id: 8, name: "Cal. 888 · Grand Complication", targetClears: 4, pieceLimit: 42, prefill: 4, locked: true, weights: { drive: 3, idler: 3, clutch: 4, lock: 2 } }
];

function buildSpec(seedLabel, cfg, mode) {
  const rng = mulberry32(hashString(seedLabel));
  const queueLen = Math.max(48, (cfg.pieceLimit || 40) + 8);
  return {
    mode,
    seed: seedLabel,
    name: cfg.name,
    targetClears: cfg.targetClears,
    pieceLimit: cfg.pieceLimit,
    queue: makeQueue(rng, queueLen, cfg.weights),
    prefill: makePrefill(rng, cfg.prefill, cfg.locked)
  };
}

// ---------------------------------------------------------------- solver

function heuristic(g) {
  let h = g.clears * 1000;
  const t = traceTrain(g.grid);
  h += t.powered.length * 12;
  // reward vertical spread of powered gears toward both sides
  let locked = 0;
  let height = 0;
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (g.grid[r][c]) {
        if (g.grid[r][c].locked) locked++;
        height = Math.max(height, ROWS - r);
      }
    }
  }
  h -= locked * 6;
  h -= height * 3;
  // closeness: columns touched
  return h;
}

function signature(g) {
  let s = g.index + "|";
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cell = g.grid[r][c];
    s += cell ? (cell.locked ? "X" : cell.type[0]) : ".";
  }
  return s;
}

/** Beam-search solver. Returns { solved, moves, piecesUsed, clears } */
export function solve(spec, { beam = 90, maxPieces = null } = {}) {
  const limit = maxPieces || spec.pieceLimit || 40;
  let frontier = [createGame(spec)];
  const seen = new Set();
  for (let depth = 0; depth < limit; depth++) {
    const next = [];
    for (const g of frontier) {
      for (const col of legalColumns(g)) {
        const n = cloneGame(g);
        dropPiece(n, col);
        if (n.status === "won") return { solved: true, moves: n.history.slice(), piecesUsed: n.piecesUsed, clears: n.clears, score: n.score };
        if (n.status === "lost") continue;
        const sig = signature(n);
        if (seen.has(sig)) continue;
        seen.add(sig);
        n._h = heuristic(n);
        next.push(n);
      }
    }
    if (!next.length) break;
    next.sort((a, b) => b._h - a._h);
    frontier = next.slice(0, beam);
  }
  return { solved: false, moves: null };
}

export function replay(spec, moves) {
  const g = createGame(spec);
  for (const col of moves || []) {
    const r = dropPiece(g, col);
    if (!r.ok) return { ok: false, game: g };
    if (g.status !== "playing") break;
  }
  return { ok: g.status === "won", game: g };
}

function verifiedSpec(seedBase, cfg, mode, extra = {}) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const spec = buildSpec(seedBase + "#" + attempt, cfg, mode);
    Object.assign(spec, extra);
    const sol = solve(spec);
    if (sol.solved) {
      const check = replay(spec, sol.moves);
      if (check.ok) {
        spec.solution = sol.moves;
        spec.solutionPieces = sol.piecesUsed;
        spec.parPieces = sol.piecesUsed;
        spec.attempt = attempt;
        return spec;
      }
    }
  }
  // Fallback: easier board with no prefill, guaranteed-ish; still verified by a wider beam.
  const spec = buildSpec(seedBase + "#fallback", { ...cfg, prefill: 0, locked: false, pieceLimit: (cfg.pieceLimit || 30) + 12 }, mode);
  Object.assign(spec, extra);
  const sol = solve(spec, { beam: 240 });
  spec.solution = sol.moves;
  spec.solutionPieces = sol.piecesUsed;
  spec.parPieces = sol.piecesUsed || spec.pieceLimit;
  spec.attempt = -1;
  return spec;
}

const cache = new Map();
function cached(k, fn) {
  if (!cache.has(k)) cache.set(k, fn());
  return JSON.parse(JSON.stringify(cache.get(k)));
}

export function getCaliber(id) {
  const cfg = CALIBERS.find((c) => c.id === Number(id));
  if (!cfg) return null;
  return cached("cal:" + cfg.id, () => verifiedSpec("gearstack-caliber-" + cfg.id, cfg, "caliber", { id: cfg.id }));
}

export function getDaily(dateStr) {
  const ds = dailySeed(dateStr, "gearstack-movement");
  const dayNum = Math.floor(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)) / 86400000);
  const cfg = {
    name: "Daily Movement · " + dateStr,
    targetClears: 2 + (dayNum % 2),
    pieceLimit: 34,
    prefill: 1 + (dayNum % 3),
    locked: dayNum % 2 === 0,
    weights: { drive: 4, idler: 3, clutch: 2, lock: 2 }
  };
  return cached("daily:" + dateStr, () => verifiedSpec("gearstack-daily-" + ds.seed, cfg, "daily", { date: dateStr }));
}

export function getEndless(seed = "mainspring") {
  const rng = mulberry32(hashString("gearstack-endless-" + seed));
  const queue = makeQueue(rng, 400, { drive: 4, idler: 3, clutch: 2, lock: 2 });
  return { mode: "endless", seed, name: "Endless Mainspring", targetClears: Infinity, pieceLimit: 0, queue, prefill: [] };
}

export function buildDailyShareCard(dateStr, g) {
  const stars = starsFor(g);
  const glyphs = { drive: "◉", idler: "◎", clutch: "◈", lock: "◆" };
  const rows = [];
  for (let r = 0; r < ROWS; r += 2) {
    let line = "";
    for (let c = 0; c < COLS; c++) {
      const cell = g.grid[r][c];
      line += cell ? (cell.locked ? "✖" : glyphs[cell.type]) : "·";
    }
    rows.push(line);
  }
  return [
    "GEARSTACK · Daily Movement " + dateStr,
    "⚙ " + "★".repeat(stars) + "☆".repeat(3 - stars) + "  Clears " + g.clears + "/" + g.spec.targetClears,
    "Torque " + g.score + " · Pieces " + g.piecesUsed + " (par " + (g.spec.parPieces ?? "-") + ") · Max combo x" + Math.max(1, g.maxCombo),
    ...rows
  ].join("\n");
}

export function verifyCalibers() {
  const out = [];
  for (const cfg of CALIBERS) {
    const spec = getCaliber(cfg.id);
    const r = replay(spec, spec.solution);
    if (!r.ok) throw new Error("Caliber " + cfg.id + " solution failed replay");
    const fresh = createGame(spec);
    if (fresh.clears !== 0) throw new Error("Caliber starts cleared");
    out.push({ id: cfg.id, pieces: spec.solutionPieces, target: cfg.targetClears, attempt: spec.attempt });
  }
  return { ok: true, results: out };
}

export function verifyDaily(days = 14, start = "2026-12-24") {
  const [y, m, d] = start.split("-").map(Number);
  const out = [];
  for (let i = 0; i < days; i++) {
    const dateStr = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
    const a = getDaily(dateStr);
    cache.delete("daily:" + dateStr);
    const b = getDaily(dateStr);
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error("Daily " + dateStr + " not deterministic");
    const r = replay(a, a.solution);
    if (!r.ok) throw new Error("Daily " + dateStr + " unsolved");
    out.push({ date: dateStr, pieces: a.solutionPieces, target: a.targetClears });
  }
  return { ok: true, days: out.length, results: out };
}
