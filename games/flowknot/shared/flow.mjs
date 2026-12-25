// FlowKnot — rules-based generative transit-line linker (zero AI).
// Hamiltonian-partition generator: a randomized Hamiltonian path over the city grid is
// split into contiguous colored transit lines; optional overpass bridges are carved by
// cutting neighbouring lines so their cut ends become endpoints and re-joining those two
// ends through the bridge cell on the perpendicular axis. The stored solution is a
// certificate, so every generated board is solvable with 100% coverage by construction.
import { hashString, mulberry32, dailySeed, formatShareCard } from "../vendor/core.mjs";

export const LINE_COLORS = [
  { id: "crimson", name: "Crimson", hex: "#e63946", glyph: "●" },
  { id: "cobalt", name: "Cobalt", hex: "#1d6fa5", glyph: "■" },
  { id: "jade", name: "Jade", hex: "#179c6d", glyph: "▲" },
  { id: "marigold", name: "Marigold", hex: "#e09f1f", glyph: "◆" },
  { id: "orange", name: "Burnt Orange", hex: "#ea580c", glyph: "✚" },
  { id: "plum", name: "Plum", hex: "#7b4b94", glyph: "⬢" },
  { id: "slate", name: "Slate", hex: "#3d4a5c", glyph: "★" }
];

export const CAMPAIGN = [
  { id: 1, name: "Asakusa Dawn", size: 6, lines: 3, bridges: 0, seed: "fk-district-1", brief: "Three lines, one quiet grid. Drag from a station ring to its twin." },
  { id: 2, name: "Ueno Crossing", size: 6, lines: 4, bridges: 0, seed: "fk-district-2", brief: "Four lines share the ward. Every block must carry track." },
  { id: 3, name: "Kanda Viaduct", size: 6, lines: 4, bridges: 1, seed: "fk-district-3", brief: "The first overpass: two lines cross on one bridge tile, straight through." },
  { id: 4, name: "Shinjuku Weave", size: 7, lines: 5, bridges: 0, seed: "fk-district-4", brief: "A wider ward, five lines, no bridges to lean on." },
  { id: 5, name: "Shibuya Span", size: 7, lines: 5, bridges: 1, seed: "fk-district-5", brief: "One overpass splits the weave. Lines never turn on a bridge." },
  { id: 6, name: "Ikebukuro Loop", size: 7, lines: 5, bridges: 2, seed: "fk-district-6", brief: "Two overpasses. Read which line runs over and which runs under." },
  { id: 7, name: "Odaiba Reclaim", size: 8, lines: 5, bridges: 2, seed: "fk-district-7", brief: "The big grid. Long lines, two bridges, full coverage required." },
  { id: 8, name: "Marunouchi Terminus", size: 8, lines: 6, bridges: 3, seed: "fk-district-8", brief: "Final district: six lines and three overpasses." }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

const key = (r, c) => r + "," + c;

function neighbors(size, idx) {
  const r = Math.floor(idx / size), c = idx % size;
  const out = [];
  if (r > 0) out.push(idx - size);
  if (r < size - 1) out.push(idx + size);
  if (c > 0) out.push(idx - 1);
  if (c < size - 1) out.push(idx + 1);
  return out;
}

function axisBetween(size, a, b) {
  return Math.abs(a - b) === size ? "v" : "h";
}

function snake(size) {
  const p = [];
  for (let r = 0; r < size; r++) {
    for (let i = 0; i < size; i++) {
      const c = r % 2 === 0 ? i : size - 1 - i;
      p.push(r * size + c);
    }
  }
  return p;
}

// Backbite moves keep the path Hamiltonian while scrambling its shape.
function backbite(path, size, rng, iterations) {
  const n = path.length;
  let p = path.slice();
  for (let it = 0; it < iterations; it++) {
    const pos = new Int32Array(n);
    p.forEach((cell, i) => { pos[cell] = i; });
    if (rng() < 0.5) {
      const cand = neighbors(size, p[0]).filter((v) => pos[v] >= 2);
      if (!cand.length) continue;
      const k = pos[cand[Math.floor(rng() * cand.length)]];
      p = p.slice(0, k).reverse().concat(p.slice(k));
    } else {
      const cand = neighbors(size, p[n - 1]).filter((v) => pos[v] <= n - 3);
      if (!cand.length) continue;
      const k = pos[cand[Math.floor(rng() * cand.length)]];
      p = p.slice(0, k + 1).concat(p.slice(k + 1).reverse());
    }
  }
  return p;
}

function splitPath(path, k, rng, minLen = 3) {
  const n = path.length;
  k = Math.max(1, Math.min(k, Math.floor(n / minLen)));
  const cuts = new Set();
  let guard = 0;
  while (cuts.size < k - 1 && guard++ < 2000) {
    const c = minLen + Math.floor(rng() * (n - 2 * minLen + 1));
    let ok = c >= minLen && n - c >= minLen;
    for (const e of cuts) if (Math.abs(e - c) < minLen) ok = false;
    if (ok) cuts.add(c);
  }
  const pts = [0, ...[...cuts].sort((a, b) => a - b), n];
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) segs.push(path.slice(pts[i], pts[i + 1]));
  return segs;
}

function cloneLines(lines) {
  return lines.map((l) => l.slice());
}

// Try to make cell an endpoint of its line by cutting one adjacent edge. Returns new lines or null.
function cutToEndpoint(lines, cell, rng, bridgeCells = new Set()) {
  const li = lines.findIndex((l) => l.includes(cell));
  if (li < 0) return null;
  const line = lines[li];
  const i = line.indexOf(cell);
  if (i === 0 || i === line.length - 1) return lines;
  const leftLen = i;            // cells before cell, if we cut before
  const rightLen = line.length - 1 - i; // cells after
  const options = [];
  // cut edge (i-1, i): pieces [0..i-1] and [i..end]; cell becomes start of second piece
  // Never cut an edge touching an existing bridge: the bridge must stay interior to both of its lines.
  if (leftLen >= 2 && line.length - i >= 2 && !bridgeCells.has(line[i - 1])) options.push("before");
  // cut edge (i, i+1): pieces [0..i] and [i+1..end]; cell becomes end of first piece
  if (i + 1 >= 2 && rightLen >= 2 && !bridgeCells.has(line[i + 1])) options.push("after");
  if (!options.length) return null;
  const pick = options[Math.floor(rng() * options.length)];
  const out = lines.filter((_, j) => j !== li);
  if (pick === "before") {
    out.push(line.slice(0, i), line.slice(i));
  } else {
    out.push(line.slice(0, i + 1), line.slice(i + 1));
  }
  return out;
}

function tryAddBridge(lines, size, rng, bridges) {
  const bridgeSet = new Set(bridges.map((b) => b.cell));
  const cands = [];
  lines.forEach((line, li) => {
    for (let i = 1; i < line.length - 1; i++) {
      const cell = line[i];
      if (bridgeSet.has(cell)) continue;
      const a = axisBetween(size, line[i - 1], cell);
      const b = axisBetween(size, cell, line[i + 1]);
      if (a !== b) continue; // must run straight through
      const r = Math.floor(cell / size), c = cell % size;
      let n1, n2;
      if (a === "h") {
        if (r === 0 || r === size - 1) continue;
        n1 = cell - size; n2 = cell + size;
      } else {
        if (c === 0 || c === size - 1) continue;
        n1 = cell - 1; n2 = cell + 1;
      }
      if (bridgeSet.has(n1) || bridgeSet.has(n2)) continue;
      const l1 = lines.findIndex((l) => l.includes(n1));
      const l2 = lines.findIndex((l) => l.includes(n2));
      if (l1 === li || l2 === li) continue;
      cands.push({ cell, li, axis: a, n1, n2 });
    }
  });
  // shuffle
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  for (const cd of cands) {
    let work = cloneLines(lines);
    work = cutToEndpoint(work, cd.n1, rng, bridgeSet);
    if (!work) continue;
    work = cutToEndpoint(work, cd.n2, rng, bridgeSet);
    if (!work) continue;
    const i1 = work.findIndex((l) => l.includes(cd.n1));
    const i2 = work.findIndex((l) => l.includes(cd.n2));
    if (i1 === i2) continue; // would form a loop
    const host = work.findIndex((l) => l.includes(cd.cell));
    if (host === i1 || host === i2) continue;
    const A = work[i1].slice();
    const B = work[i2].slice();
    if (A[0] === cd.n1) A.reverse();
    if (A[A.length - 1] !== cd.n1) continue;
    if (B[B.length - 1] === cd.n2) B.reverse();
    if (B[0] !== cd.n2) continue;
    const merged = A.concat([cd.cell], B);
    // Reject if the merged route would touch any cell twice (e.g. both halves share an earlier bridge).
    if (new Set(merged).size !== merged.length) continue;
    const next = work.filter((_, j) => j !== i1 && j !== i2);
    next.push(merged);
    const crossAxis = cd.axis === "h" ? "v" : "h";
    return { lines: next, bridge: { cell: cd.cell, under: cd.axis, over: crossAxis } };
  }
  return null;
}

function buildOnce(size, lineCount, bridgeCount, rng) {
  let path = snake(size);
  path = backbite(path, size, rng, size * size * 6);
  let lines = splitPath(path, lineCount, rng, 3);
  const bridges = [];
  for (let b = 0; b < bridgeCount; b++) {
    const res = tryAddBridge(lines, size, rng, bridges);
    if (!res) return null;
    lines = res.lines;
    bridges.push(res.bridge);
  }
  return { lines, bridges };
}

function certificateOk(size, cand) {
  const probe = {
    size,
    lines: cand.lines.map((cells, i) => ({ id: i, a: cells[0], b: cells[cells.length - 1] })),
    stations: [],
    bridges: cand.bridges.map((b) => ({ cell: b.cell }))
  };
  probe.lines.forEach((l) => probe.stations.push({ line: l.id, cell: l.a }, { line: l.id, cell: l.b }));
  return verifySolution(probe, cand.lines).ok;
}

export function generatePuzzle({ size = 6, lines = 4, bridges = 0, seed = "flowknot", id = null, name = null, brief = null } = {}) {
  size = Math.max(5, Math.min(9, Math.floor(size)));
  const baseSeed = hashString("flowknot::" + seed + "::" + size + "::" + lines + "::" + bridges);
  let built = null;
  let attempt = 0;
  for (; attempt < 400; attempt++) {
    const rng = mulberry32((baseSeed + Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    const cand = buildOnce(size, lines, bridges, rng);
    if (!cand) continue;
    if (cand.lines.length > LINE_COLORS.length) continue;
    if (!certificateOk(size, cand)) continue;
    if (cand.lines.some((l) => l.length < 2)) continue;
    built = cand;
    break;
  }
  if (!built) {
    // Deterministic fallback without bridges keeps the board solvable.
    const rng = mulberry32(baseSeed);
    built = buildOnce(size, lines, 0, rng) || { lines: splitPath(snake(size), lines, rng, 3), bridges: [] };
  }
  const puzzle = {
    id,
    name,
    brief,
    seed: String(seed),
    size,
    lines: built.lines.map((cells, i) => ({
      id: i,
      color: LINE_COLORS[i].id,
      hex: LINE_COLORS[i].hex,
      name: LINE_COLORS[i].name,
      a: cells[0],
      b: cells[cells.length - 1]
    })),
    stations: [],
    bridges: built.bridges.map((b) => ({ cell: b.cell, r: Math.floor(b.cell / size), c: b.cell % size })),
    solution: built.lines.map((cells) => cells.slice()),
    generator: { method: "hamiltonian-partition", attempts: attempt + 1, requestedLines: lines, requestedBridges: bridges }
  };
  puzzle.lines.forEach((l) => {
    puzzle.stations.push({ line: l.id, cell: l.a }, { line: l.id, cell: l.b });
  });
  puzzle.certificate = verifySolution(puzzle, puzzle.solution);
  return puzzle;
}

export function getCampaignDistrict(id) {
  const d = CAMPAIGN.find((c) => c.id === Number(id));
  if (!d) return null;
  return generatePuzzle({ ...d, id: d.id });
}

export function getDailyPuzzle(dateStr = utcDateKey()) {
  const ds = dailySeed(dateStr, "flowknot-daily-metro");
  const dayNum = Math.floor(Date.parse(dateStr + "T00:00:00Z") / 86400000);
  const tier = ((dayNum % 4) + 4) % 4;
  const spec = [
    { size: 6, lines: 4, bridges: 0 },
    { size: 7, lines: 5, bridges: 1 },
    { size: 7, lines: 5, bridges: 2 },
    { size: 8, lines: 5, bridges: 2 }
  ][tier];
  return generatePuzzle({ ...spec, seed: "daily-" + dateStr + "-" + ds.seed, id: "daily:" + dateStr, name: "Daily Metro " + dateStr, brief: "One seeded network per UTC day. Clear it and share the route card." });
}

export function getEndlessPuzzle(round = 1, seed = "network") {
  const r = Math.max(1, Math.min(999, Math.floor(round) || 1));
  const size = r < 3 ? 6 : r < 7 ? 7 : 8;
  const lines = r < 2 ? 3 : r < 5 ? 4 : r < 10 ? 5 : 6;
  const bridges = r < 3 ? 0 : r < 6 ? 1 : r < 12 ? 2 : 3;
  return generatePuzzle({ size, lines, bridges, seed: "endless-" + seed + "-" + r, id: "endless:" + r, name: "Network " + String(r).padStart(2, "0"), brief: "Endless Network round " + r + ". The grid grows as you go." });
}

// ---------- Rules engine ----------

export function bridgeAt(puzzle, cell) {
  return puzzle.bridges.some((b) => b.cell === cell);
}

export function stationAt(puzzle, cell) {
  return puzzle.stations.find((s) => s.cell === cell) || null;
}

function adjacent(size, a, b) {
  const ra = Math.floor(a / size), ca = a % size, rb = Math.floor(b / size), cb = b % size;
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
}

// occupancy: cell -> [{line, axis|null}] ; axis null for station endpoints / single cells
export function occupancyOf(puzzle, paths) {
  const occ = new Map();
  paths.forEach((p, li) => {
    p.forEach((cell, i) => {
      const prev = p[i - 1], next = p[i + 1];
      let axis = null;
      if (prev !== undefined && next !== undefined) {
        const a1 = axisBetween(puzzle.size, prev, cell), a2 = axisBetween(puzzle.size, cell, next);
        axis = a1 === a2 ? a1 : "turn";
      } else if (prev !== undefined) axis = axisBetween(puzzle.size, prev, cell);
      else if (next !== undefined) axis = axisBetween(puzzle.size, cell, next);
      if (!occ.has(cell)) occ.set(cell, []);
      occ.get(cell).push({ line: li, axis, straight: prev !== undefined && next !== undefined ? axisBetween(puzzle.size, prev, cell) === axisBetween(puzzle.size, cell, next) : null });
    });
  });
  return occ;
}

export function lineConnected(puzzle, path, li) {
  if (!path || path.length < 2) return false;
  const L = puzzle.lines[li];
  const s = path[0], e = path[path.length - 1];
  return (s === L.a && e === L.b) || (s === L.b && e === L.a);
}

// Validate a set of drawn paths against the rules. paths: array (per line) of cell arrays.
export function evaluateBoard(puzzle, paths) {
  const size = puzzle.size;
  const errors = [];
  const norm = puzzle.lines.map((_, i) => (Array.isArray(paths?.[i]) ? paths[i].map(Number) : []));
  norm.forEach((p, li) => {
    if (!p.length) return;
    const L = puzzle.lines[li];
    if (p[0] !== L.a && p[0] !== L.b) errors.push("line " + li + " must start at its station");
    const seen = new Set();
    for (let i = 0; i < p.length; i++) {
      const cell = p[i];
      if (!Number.isInteger(cell) || cell < 0 || cell >= size * size) errors.push("line " + li + " off grid");
      if (seen.has(cell)) errors.push("line " + li + " revisits a cell");
      seen.add(cell);
      if (i > 0 && !adjacent(size, p[i - 1], cell)) errors.push("line " + li + " jumps");
      const st = stationAt(puzzle, cell);
      if (st && st.line !== li) errors.push("line " + li + " enters another line's station");
      if (st && st.line === li && i !== 0 && i !== p.length - 1) errors.push("line " + li + " passes through its own station");
      if (i > 0 && i < p.length - 1 && bridgeAt(puzzle, cell)) {
        if (axisBetween(size, p[i - 1], cell) !== axisBetween(size, cell, p[i + 1])) errors.push("line " + li + " turns on a bridge");
      }
      if ((i === 0 || i === p.length - 1) && bridgeAt(puzzle, cell) && p.length > 1 && i === p.length - 1 && !lineConnected(puzzle, p, li)) {
        // ending mid-bridge is allowed while drawing; checked at completion below
      }
    }
  });
  const occ = occupancyOf(puzzle, norm);
  let covered = 0;
  for (let cell = 0; cell < size * size; cell++) {
    const users = occ.get(cell) || [];
    if (bridgeAt(puzzle, cell)) {
      if (users.length > 2) errors.push("bridge overloaded at " + cell);
      if (users.length === 2) {
        const [u, v] = users;
        if (u.line === v.line) errors.push("bridge used twice by one line");
        if (u.axis === "turn" || v.axis === "turn") errors.push("bridge turn");
        if (u.axis && v.axis && u.axis === v.axis) errors.push("bridge lines must be perpendicular");
      }
      if (users.length >= 1) covered++;
    } else {
      if (users.length > 1) errors.push("collision at " + cell);
      if (users.length === 1) covered++;
    }
  }
  const connected = norm.map((p, li) => lineConnected(puzzle, p, li));
  // A connected line may not terminate on a bridge unless straight? endpoints are stations, fine.
  const allConnected = connected.every(Boolean);
  const full = covered === size * size;
  const solved = errors.length === 0 && allConnected && full;
  return { solved, allConnected, full, covered, total: size * size, connected, errors, coverage: covered / (size * size) };
}

export function verifySolution(puzzle, solution) {
  const res = evaluateBoard(puzzle, solution);
  // certificate: each line path must be exactly the stored route; also bridges must carry two lines.
  let bridgesOk = true;
  const occ = occupancyOf(puzzle, solution);
  for (const b of puzzle.bridges) {
    const users = occ.get(b.cell) || [];
    if (users.length !== 2) bridgesOk = false;
  }
  return { ok: res.solved && bridgesOk, ...res, bridgesOk };
}

export function scoreBoard(puzzle, { moves = 0, hints = 0, timeMs = 0 } = {}) {
  const par = puzzle.lines.length * 2 + puzzle.bridges.length;
  const cells = puzzle.size * puzzle.size;
  let score = cells * 20 + puzzle.lines.length * 100 + puzzle.bridges.length * 150;
  score -= Math.max(0, moves - par) * 8;
  score -= hints * 120;
  score -= Math.floor(Math.max(0, timeMs) / 10000) * 5;
  score = Math.max(100, Math.round(score));
  let stars = 3;
  if (hints > 0 || moves > par * 3) stars = 2;
  if (hints > 1 || moves > par * 5) stars = 1;
  return { score, stars, par };
}

export function buildDailyShareCard(dateStr, puzzle, scoring, { moves = 0, streak = 0 } = {}) {
  const size = puzzle.size;
  const owner = new Array(size * size).fill(-1);
  puzzle.solution.forEach((p, li) => p.forEach((c) => { if (owner[c] < 0) owner[c] = li; }));
  const squares = ["🟥", "🟦", "🟩", "🟨", "🟧", "🟪", "⬛"];
  const rows = [];
  for (let r = 0; r < size; r++) {
    let row = "";
    for (let c = 0; c < size; c++) {
      const cell = r * size + c;
      row += bridgeAt(puzzle, cell) ? "🌉" : squares[owner[cell] % squares.length];
    }
    rows.push(row);
  }
  return formatShareCard({
    title: "FlowKnot",
    mode: "DAILY METRO",
    dateStr,
    score: scoring.score,
    stars: scoring.stars,
    gridRows: rows,
    streak,
    moves,
    par: scoring.par,
    tag: puzzle.lines.length + " lines · " + puzzle.bridges.length + " overpasses · 100% coverage"
  });
}

export function publicPuzzle(p) {
  // Ship the certificate solution for hints and offline verification; the endpoints are the puzzle.
  return JSON.parse(JSON.stringify(p));
}
