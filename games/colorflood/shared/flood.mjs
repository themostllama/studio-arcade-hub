// ColorFlood engine — deterministic flood-fill territory rules, greedy-solver Par, campaign/daily/endless boards.
// Isomorphic: runs in Node (tests, server) and the browser (served at /shared/flood.mjs). No imports.

export const COLORS = 6;
export const GLAZES = [
  { id: 0, name: "CORAL", hex: "#e63946", emoji: "🟥", mark: "●" },
  { id: 1, name: "COBALT", hex: "#2563eb", emoji: "🟦", mark: "▲" },
  { id: 2, name: "OCHRE", hex: "#eab308", emoji: "🟨", mark: "■" },
  { id: 3, name: "JADE", hex: "#10b981", emoji: "🟩", mark: "◆" },
  { id: 4, name: "CREAM", hex: "#f4efe4", emoji: "⬜", mark: "✚" },
  { id: 5, name: "SLATE", hex: "#64748b", emoji: "⬛", mark: "▬" }
];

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

export function isValidGrid(grid, size) {
  if (!Array.isArray(grid) || !Number.isInteger(size) || size < 2) return false;
  if (grid.length !== size * size) return false;
  return grid.every((c) => Number.isInteger(c) && c >= 0 && c < COLORS);
}

/** Cells owned by the player: the 4-connected region of the top-left tile's glaze. */
export function ownedRegion(grid, size) {
  const color = grid[0];
  const owned = new Uint8Array(size * size);
  const stack = [0];
  owned[0] = 1;
  while (stack.length) {
    const i = stack.pop();
    const r = Math.floor(i / size);
    const c = i % size;
    const nb = [];
    if (r > 0) nb.push(i - size);
    if (r < size - 1) nb.push(i + size);
    if (c > 0) nb.push(i - 1);
    if (c < size - 1) nb.push(i + 1);
    for (const j of nb) {
      if (!owned[j] && grid[j] === color) {
        owned[j] = 1;
        stack.push(j);
      }
    }
  }
  return owned;
}

export function ownedCount(grid, size) {
  const o = ownedRegion(grid, size);
  let n = 0;
  for (let i = 0; i < o.length; i++) n += o[i];
  return n;
}

export function isSolved(grid) {
  const c = grid[0];
  for (let i = 1; i < grid.length; i++) if (grid[i] !== c) return false;
  return true;
}

/** Recolor the owned region to `color`. Returns a new grid. Throws on illegal glaze. */
export function applyMove(grid, size, color) {
  if (!Number.isInteger(color) || color < 0 || color >= COLORS) throw new Error("Glaze must be an integer 0-5");
  if (color === grid[0]) throw new Error("Glaze is already the territory color");
  const owned = ownedRegion(grid, size);
  const next = grid.slice();
  for (let i = 0; i < next.length; i++) if (owned[i]) next[i] = color;
  return next;
}

/** Projected territory size after choosing each glaze (null for the current glaze). */
export function previewGains(grid, size) {
  const cur = ownedCount(grid, size);
  return Array.from({ length: COLORS }, (_, c) => (c === grid[0] ? null : ownedCount(applyMove(grid, size, c), size) - cur));
}

/**
 * Greedy solver: each step picks the glaze that grows the owned territory the most
 * (ties -> lowest glaze index). Territory strictly grows every step, so it always terminates.
 */
export function greedySolve(grid, size, maxSteps = 400) {
  let g = grid.slice();
  const moves = [];
  while (!isSolved(g)) {
    if (moves.length >= maxSteps) return null;
    let best = -1;
    let bestCount = -1;
    for (let c = 0; c < COLORS; c++) {
      if (c === g[0]) continue;
      const n = ownedCount(applyMove(g, size, c), size);
      if (n > bestCount) {
        bestCount = n;
        best = c;
      }
    }
    g = applyMove(g, size, best);
    moves.push(best);
  }
  return moves;
}

/** Replay a move list from the start grid. Returns { solved, moves, grid, owned }. */
export function replayMoves(startGrid, size, moves) {
  if (!Array.isArray(moves)) throw new Error("moves must be an array");
  if (moves.length > 500) throw new Error("Too many moves");
  let g = startGrid.slice();
  for (let k = 0; k < moves.length; k++) {
    if (isSolved(g)) throw new Error("Move " + (k + 1) + " played after the board was flooded");
    try {
      g = applyMove(g, size, moves[k]);
    } catch (err) {
      throw new Error("Move " + (k + 1) + ": " + err.message);
    }
  }
  return { solved: isSolved(g), moves: moves.length, grid: g, owned: ownedCount(g, size) };
}

export function scoreRun(board, moves) {
  const par = board.par;
  let stars = 1;
  if (moves <= par + 2) stars = 2;
  if (moves <= par) stars = 3;
  const score = Math.max(100, 1000 + (par - moves) * 120 + stars * 150 + board.size * 10);
  return { stars, score, par, moves, atPar: moves <= par };
}

function generateGrid(rng, size) {
  const grid = new Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.floor(rng() * COLORS) % COLORS;
  return grid;
}

function makeBoard(key, seedText, size, minPar, pick = 0) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const rng = mulberry32(hashString(seedText + "#" + attempt));
    const grid = generateGrid(rng, size);
    if (isSolved(grid)) continue;
    const used = new Set(grid).size;
    if (used < COLORS) continue;
    const solution = greedySolve(grid, size);
    if (!solution || solution.length < minPar) continue;
    if (pick > 0) { pick--; continue; }
    return { key, size, grid, par: solution.length, solution, attempt };
  }
  throw new Error("Could not generate board " + key);
}

export const CAMPAIGN = [
  { id: 1, name: "Bisque Study", size: 10, brief: "Ten tiles square. Learn how a glaze floods from the top-left corner." },
  { id: 2, name: "Slip Trail", size: 10, brief: "Same tray, tighter islands. Chase the biggest gain on every pour." },
  { id: 3, name: "Cobalt Rim", size: 11, brief: "Eleven square. The rim tiles hide behind long cobalt runs." },
  { id: 4, name: "Ochre Kiln", size: 11, brief: "Watch the frontier: the glaze that touches the most tiles wins." },
  { id: 5, name: "Jade Foot", size: 12, brief: "Twelve square. Plan two pours ahead to open the corners." },
  { id: 6, name: "Coral Lip", size: 12, brief: "A busy glaze field. Every wasted pour costs a star." },
  { id: 7, name: "Slate Body", size: 13, pick: 6, brief: "Thirteen square. Long greedy chains reward patience." },
  { id: 8, name: "Master Glaze", size: 14, brief: "Fourteen square, the master tray. Flood all 196 tiles within Par." }
];

const campaignCache = new Map();
export function getCampaignBoard(id) {
  const meta = CAMPAIGN.find((c) => c.id === Number(id));
  if (!meta) return null;
  if (!campaignCache.has(meta.id)) {
    const b = makeBoard("campaign:" + meta.id, "colorflood-campaign-" + meta.id, meta.size, meta.size + 2, meta.pick || 0);
    campaignCache.set(meta.id, { ...b, id: meta.id, name: meta.name, brief: meta.brief, mode: "campaign" });
  }
  return campaignCache.get(meta.id);
}

const dailyCache = new Map();
export function dailySize(dateStr) {
  return 11 + (hashString("colorflood-size::" + dateStr) % 4); // 11..14
}
export function getDailyBoard(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  if (!dailyCache.has(dateStr)) {
    const size = dailySize(dateStr);
    const b = makeBoard("daily:" + dateStr, "colorflood-daily::" + dateStr, size, size + 2);
    dailyCache.set(dateStr, { ...b, date: dateStr, name: "Daily Flood", brief: "One shared tray per UTC day. Beat Par and share your pours.", mode: "daily" });
  }
  return dailyCache.get(dateStr);
}

const endlessCache = new Map();
export function endlessSize(round) {
  return Math.min(14, 10 + Math.floor((Math.max(1, round) - 1) / 3));
}
export function getEndlessBoard(round, seed = "glaze") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = String(seed || "glaze").slice(0, 40);
  const ck = r + "|" + s;
  if (!endlessCache.has(ck)) {
    const size = endlessSize(r);
    const b = makeBoard("endless:" + ck, "colorflood-endless::" + s + "::" + r, size, size + 1);
    endlessCache.set(ck, { ...b, round: r, seed: s, name: "Endless Glaze " + String(r).padStart(2, "0"), brief: "Fresh trays forever. The tray grows every three rounds.", mode: "endless" });
  }
  return endlessCache.get(ck);
}

export function shareSequenceRow(moves) {
  return moves.map((c) => GLAZES[c].emoji).join("");
}

/** Spoiler-free daily share card: the sequence of glazes poured, wrapped in rows of 12. */
export function buildDailyShareCard(dateStr, board, moves, pours = [], streak = 0) {
  const sc = scoreRun(board, moves);
  const stars = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars);
  const lines = [
    "COLORFLOOD DAILY FLOOD " + dateStr,
    stars + " | POURS " + moves + "/" + board.par + (sc.atPar ? " | AT PAR" : "") + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    board.size + "×" + board.size + " · 6 GLAZES"
  ];
  const row = shareSequenceRow(Array.isArray(pours) ? pours : []);
  const chars = Array.from(row);
  for (let i = 0; i < chars.length; i += 12) lines.push(chars.slice(i, i + 12).join(""));
  lines.push("#ColorFlood");
  return lines.join("\n");
}
