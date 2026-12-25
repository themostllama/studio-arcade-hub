// HexRoute core — rules-based generative rotating hexagonal conduit puzzle. Zero AI.
// Generator: builds a solved spanning conduit graph (random spanning tree + optional loop edges)
// on a radius-2 or radius-3 honeycomb, so every port faces a matching neighbor port.
// Then it scrambles each tile by seeded 60-degree turns. Because the scramble only rotates tiles,
// turning every tile back to a solved orientation always solves the core -> 100% solvable.
// Isomorphic: runs in Node and the browser.

export const DIRS = [
  [1, 0],   // 0 E
  [0, 1],   // 1 SE
  [-1, 1],  // 2 SW
  [-1, 0],  // 3 W
  [0, -1],  // 4 NW
  [1, -1]   // 5 NE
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

export function key(q, r) { return q + "," + r; }

export function honeycomb(radius) {
  const cells = [];
  for (let r = -radius; r <= radius; r++) {
    for (let q = -radius; q <= radius; q++) {
      if (Math.abs(q + r) <= radius) cells.push({ q, r });
    }
  }
  cells.sort((a, b) => a.r - b.r || a.q - b.q);
  return cells;
}

export function neighborIndex(cells) {
  const map = new Map();
  cells.forEach((c, i) => map.set(key(c.q, c.r), i));
  return cells.map((c) => DIRS.map(([dq, dr]) => {
    const k = key(c.q + dq, c.r + dr);
    return map.has(k) ? map.get(k) : -1;
  }));
}

export function rotateMask(mask, steps) {
  const s = ((steps % 6) + 6) % 6;
  if (s === 0) return mask & 63;
  return ((mask << s) | (mask >> (6 - s))) & 63;
}

export function popcount(m) {
  let n = 0;
  for (let i = 0; i < 6; i++) if (m & (1 << i)) n++;
  return n;
}

export function currentMasks(board, rots) {
  return board.masks.map((m, i) => rotateMask(m, rots[i]));
}

// Analyse a rotation state.
// sealed[i][d]: tile i has a port in d and the neighbor there has the opposite port.
// open ports: ports pointing at a missing neighbor or an unmatched neighbor.
// energized: tiles reachable from the brass core (index of (0,0)) through sealed conduits.
export function analyze(board, rots) {
  const masks = currentMasks(board, rots);
  const nb = board.neighbors;
  const n = masks.length;
  const sealed = [];
  let openPorts = 0;
  let totalPorts = 0;
  let sealedPorts = 0;
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let d = 0; d < 6; d++) {
      if (!(masks[i] & (1 << d))) { row.push(false); continue; }
      totalPorts++;
      const j = nb[i][d];
      const ok = j >= 0 && (masks[j] & (1 << ((d + 3) % 6))) !== 0;
      if (ok) sealedPorts++; else openPorts++;
      row.push(ok);
    }
    sealed.push(row);
  }
  const energized = new Array(n).fill(false);
  const core = board.core;
  const stack = [core];
  energized[core] = true;
  while (stack.length) {
    const i = stack.pop();
    for (let d = 0; d < 6; d++) {
      if (!sealed[i][d]) continue;
      const j = nb[i][d];
      if (j >= 0 && !energized[j]) { energized[j] = true; stack.push(j); }
    }
  }
  const energizedCount = energized.filter(Boolean).length;
  const solved = openPorts === 0 && energizedCount === n;
  return { masks, sealed, openPorts, totalPorts, sealedPorts, energized, energizedCount, solved };
}

export function isSolved(board, rots) {
  return analyze(board, rots).solved;
}

export function applyTurn(rots, turn) {
  const next = rots.slice();
  next[turn.i] = ((next[turn.i] + (turn.dir === -1 ? -1 : 1)) % 6 + 6) % 6;
  return next;
}

export function replay(rots, turns) {
  let r = rots.slice();
  for (const t of turns) r = applyTurn(r, t);
  return r;
}

// Minimal signed turns (each click = 1) to bring tile i from rotation rot to ANY orientation
// whose mask equals its solved mask (handles symmetric tiles such as straight conduits).
export function turnsToSolve(mask, rot) {
  let best = 0;
  for (let k = 0; k < 6; k++) {
    if (rotateMask(mask, (rot + k) % 6) === mask) { best = k; break; }
  }
  // best clockwise; compare counter-clockwise
  let ccw = 0;
  for (let k = 0; k < 6; k++) {
    if (rotateMask(mask, ((rot - k) % 6 + 6) % 6) === mask) { ccw = k; break; }
  }
  return best <= ccw ? best : -ccw;
}

export function solutionFrom(board, rots) {
  const turns = [];
  board.masks.forEach((m, i) => {
    const t = turnsToSolve(m, rots[i]);
    const dir = t < 0 ? -1 : 1;
    for (let k = 0; k < Math.abs(t); k++) turns.push({ i, dir });
  });
  return turns;
}

export function parFrom(board, rots) {
  return board.masks.reduce((s, m, i) => s + Math.abs(turnsToSolve(m, rots[i])), 0);
}

function buildSolvedGraph(radius, loopChance, rng) {
  const cells = honeycomb(radius);
  const neighbors = neighborIndex(cells);
  const n = cells.length;
  const masks = new Array(n).fill(0);
  const addEdge = (i, d) => {
    const j = neighbors[i][d];
    masks[i] |= 1 << d;
    masks[j] |= 1 << ((d + 3) % 6);
  };
  // Randomized Prim spanning tree from the core.
  const core = cells.findIndex((c) => c.q === 0 && c.r === 0);
  const inTree = new Array(n).fill(false);
  inTree[core] = true;
  let count = 1;
  const edges = [];
  while (count < n) {
    const frontier = [];
    for (let i = 0; i < n; i++) if (inTree[i]) for (let d = 0; d < 6; d++) {
      const j = neighbors[i][d];
      if (j >= 0 && !inTree[j]) frontier.push([i, d, j]);
    }
    const [i, d, j] = frontier[Math.floor(rng() * frontier.length)];
    addEdge(i, d);
    edges.push([i, j]);
    inTree[j] = true;
    count++;
  }
  // Optional loop conduits.
  let loops = 0;
  for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) {
    const j = neighbors[i][d];
    if (j < 0) continue;
    if (masks[i] & (1 << d)) continue;
    if (rng() < loopChance) { addEdge(i, d); loops++; }
  }
  return { cells, neighbors, masks, core, loops, treeEdges: edges.length };
}

function scramble(masks, rng, count) {
  const rots = masks.map(() => 0);
  const order = masks.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let turned = 0;
  for (const i of order) {
    if (turned >= count) break;
    const m = masks[i];
    const options = [];
    for (let k = 1; k < 6; k++) if (rotateMask(m, k) !== m) options.push(k);
    if (!options.length) continue;
    rots[i] = options[Math.floor(rng() * options.length)];
    turned++;
  }
  return rots;
}

export function generateBoard({ radius = 2, loopChance = 0, turns = 6, seed = 1, minPar = 1, maxPar = 999 } = {}) {
  let attempt = 0;
  let best = null;
  for (; attempt < 400; attempt++) {
    const rng = mulberry32((seed + attempt * 0x9e3779b1) >>> 0);
    const g = buildSolvedGraph(radius, loopChance, rng);
    const start = scramble(g.masks, rng, turns);
    const board = { radius, cells: g.cells, neighbors: g.neighbors, masks: g.masks, core: g.core, loops: g.loops };
    const par = parFrom(board, start);
    if (isSolved(board, start)) continue;
    const cand = { board, start, par, attempt };
    if (!best || Math.abs(par - minPar) < Math.abs(best.par - minPar)) best = cand;
    if (par >= minPar && par <= maxPar) { best = cand; break; }
  }
  const { board, start, par } = best;
  return {
    ...board,
    start: start.slice(),
    par,
    solution: solutionFrom(board, start),
    generator: "spanning-tree+loops, rotation scramble",
    seed
  };
}

export const CAMPAIGN = [
  { id: 1, name: "Cold Start", radius: 2, loopChance: 0.0, turns: 3, minPar: 3, maxPar: 5, brief: "Nineteen hexes around the brass core. Tap a hex to turn it 60 degrees." },
  { id: 2, name: "Bilge Feed", radius: 2, loopChance: 0.0, turns: 5, minPar: 6, maxPar: 9, brief: "Follow the sealed cyan runs outward from the core." },
  { id: 3, name: "Trim Manifold", radius: 2, loopChance: 0.12, turns: 7, minPar: 9, maxPar: 13, brief: "Loop conduits appear. A sealed loop still has to reach the core." },
  { id: 4, name: "Pressure Hull", radius: 2, loopChance: 0.2, turns: 10, minPar: 12, maxPar: 18, brief: "Watch for open ports at the hull edge; they must never point outward." },
  { id: 5, name: "Deep Dive", radius: 3, loopChance: 0.05, turns: 12, minPar: 15, maxPar: 22, brief: "Radius-3 core: thirty-seven hexes of titanium conduit." },
  { id: 6, name: "Silent Running", radius: 3, loopChance: 0.12, turns: 16, minPar: 20, maxPar: 28, brief: "More loops, more junctions. Energize the whole core." },
  { id: 7, name: "Crush Depth", radius: 3, loopChance: 0.18, turns: 22, minPar: 26, maxPar: 36, brief: "Dense conduit mesh. Right-click or long-press turns counter-clockwise." },
  { id: 8, name: "Reactor Scram", radius: 3, loopChance: 0.25, turns: 37, minPar: 34, maxPar: 80, brief: "Full scramble of the reactor core. Seal every port." }
];

export function getCampaignBoard(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const b = generateBoard({ ...spec, seed: hashString("hexroute:campaign:" + spec.id) });
  return { ...b, mode: "campaign", id: spec.id, key: "campaign:" + spec.id, name: spec.name, brief: spec.brief };
}

export function getDailyBoard(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const seed = hashString("hexroute:daily:" + dateStr);
  const b = generateBoard({ radius: 3, loopChance: 0.15, turns: 24, seed, minPar: 26 });
  return { ...b, mode: "daily", date: dateStr, key: "daily:" + dateStr, name: "Daily Reactor", brief: "UTC-seeded reactor " + dateStr + ". Same core for every diver today." };
}

export function getEndlessBoard(round = 1, seed = "core") {
  const rnd = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const radius = rnd < 3 ? 2 : 3;
  const turns = Math.min(radius === 2 ? 19 : 37, 4 + rnd * 2);
  const loopChance = Math.min(0.3, 0.04 * rnd);
  const b = generateBoard({ radius, loopChance, turns, seed: hashString("hexroute:endless:" + seed + ":" + rnd), minPar: 3 + rnd });
  return { ...b, mode: "endless", round: rnd, seed, key: "endless:" + seed + ":" + rnd, name: "Endless Core " + rnd, brief: "Core " + rnd + " of the endless dive." };
}

export function scoreRun(board, moves, timeMs = 0) {
  const par = board.par;
  const stars = moves <= par ? 3 : moves <= Math.ceil(par * 1.5) ? 2 : 1;
  const score = Math.max(100, 1000 + par * 40 - Math.max(0, moves - par) * 25 - Math.floor(timeMs / 1000) * 2);
  return { stars, score, par, moves };
}

export function streakCount(streak) {
  if (streak && typeof streak === "object") return Number(streak.currentStreak) || 0;
  return Number(streak) || 0;
}

export function buildDailyShareCard(dateStr, board, moves, streak = 0) {
  streak = streakCount(streak);
  const s = scoreRun(board, moves);
  const stars = "\u2605".repeat(s.stars) + "\u2606".repeat(3 - s.stars);
  const lines = [
    "HEXROUTE DAILY REACTOR " + dateStr,
    stars + " | MOVES " + moves + "/PAR " + board.par + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    "\u25A0".repeat(Math.min(7, Math.max(1, Math.round(board.par / 6)))).padEnd(7, "\u25A1"),
    "Reactor core sealed \u00B7 rules-based, zero AI"
  ];
  return lines.join("\n");
}
