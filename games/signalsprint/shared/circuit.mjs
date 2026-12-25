// SignalSprint V1 — Isomorphic Circuit Engine, Generator, Campaign Levels & Solver
// Directions: 0 = N, 1 = E, 2 = S, 3 = W
export const DIR = Object.freeze({ N: 0, E: 1, S: 2, W: 3 });
export const DR = Object.freeze([-1, 0, 1, 0]);
export const DC = Object.freeze([0, 1, 0, -1]);
export const OPP = Object.freeze([2, 3, 0, 1]);

// Base ports at rot = 0
export const BASE_PORTS = Object.freeze({
  empty: [],
  blocker: [],
  straight: [0, 2],       // N-S
  elbow: [0, 1],          // N-E
  tee: [0, 1, 2],         // N-E-S
  cross: [0, 1, 2, 3],    // N-E-S-W (merged)
  bridge: [0, 1, 2, 3],   // N-S isolated from E-W
});

export const ROT_PERIOD = Object.freeze({
  empty: 1,
  blocker: 1,
  source: 1,
  core: 1,
  straight: 2,
  elbow: 4,
  tee: 4,
  cross: 1,
  bridge: 2,
});

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rotateDir(d, rot) {
  return (d + ((rot % 4) + 4)) % 4;
}

export function getCellPorts(cell) {
  if (!cell || cell.type === "empty" || cell.type === "blocker") return [];
  if (cell.type === "source" || cell.type === "core") {
    return Array.isArray(cell.ports) ? cell.ports : [];
  }
  const base = BASE_PORTS[cell.type] || [];
  const rot = ((cell.rot || 0) % 4 + 4) % 4;
  return base.map((d) => (d + rot) % 4);
}

export function cellHasPort(cell, dir) {
  return getCellPorts(cell).includes(dir);
}

// For a bridge tile, entering from dir exits ONLY out OPP[dir]
// For all other powered tiles, entering from any connected port powers all ports of that tile
function bridgeChannel(dir) {
  return dir === DIR.N || dir === DIR.S ? "NS" : "EW";
}

export function cloneBoard(board) {
  return {
    ...board,
    grid: board.grid.map((row) =>
      row.map((cell) => ({
        ...cell,
        ports: cell.ports ? [...cell.ports] : undefined,
      }))
    ),
  };
}

export function isRotatable(cell) {
  if (!cell || cell.locked) return false;
  return (
    cell.type === "straight" ||
    cell.type === "elbow" ||
    cell.type === "tee" ||
    cell.type === "cross" ||
    cell.type === "bridge"
  );
}

export function rotateTile(board, r, c, steps = 1) {
  if (r < 0 || r >= board.rows || c < 0 || c >= board.cols) return false;
  const cell = board.grid[r][c];
  if (!isRotatable(cell)) return false;
  const period = ROT_PERIOD[cell.type] || 4;
  cell.rot = (((cell.rot || 0) + steps) % 4 + 4) % 4;
  if (period === 2) cell.rot = cell.rot % 2;
  if (period === 1) cell.rot = 0;
  return true;
}

export function evaluateCircuit(board) {
  const { rows, cols, grid } = board;
  // visited keys: "r,c" for normal cells, "r,c,NS" or "r,c,EW" for bridges
  const distMap = new Map();
  const cellPowered = new Map(); // "r,c" -> { powered: true, channels: Set, dist: number }
  const poweredEdges = [];
  const edgeSet = new Set();
  const queue = [];

  let totalCores = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      if (cell.type === "core") totalCores++;
      if (cell.type === "source") {
        const key = `${r},${c}`;
        distMap.set(key, 0);
        cellPowered.set(key, { powered: true, channels: new Set(["ALL"]), dist: 0 });
        queue.push({ r, c, channel: "ALL", dist: 0 });
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cell = grid[cur.r][cur.c];
    let outDirs;
    if (cell.type === "bridge") {
      outDirs = cur.channel === "NS" ? [DIR.N, DIR.S] : [DIR.E, DIR.W];
    } else {
      outDirs = getCellPorts(cell);
    }

    for (const d of outDirs) {
      const nr = cur.r + DR[d];
      const nc = cur.c + DC[d];
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const neighbor = grid[nr][nc];
      const inDir = OPP[d];
      if (!cellHasPort(neighbor, inDir)) continue;

      const edgeKey =
        cur.r < nr || (cur.r === nr && cur.c < nc)
          ? `${cur.r},${cur.c}-${nr},${nc}`
          : `${nr},${nc}-${cur.r},${cur.c}`;
      if (!edgeSet.has(edgeKey)) {
        edgeSet.add(edgeKey);
        poweredEdges.push({
          r1: cur.r,
          c1: cur.c,
          r2: nr,
          c2: nc,
          dist: cur.dist,
        });
      }

      const nextDist = cur.dist + 1;
      if (neighbor.type === "bridge") {
        const ch = bridgeChannel(inDir);
        const stateKey = `${nr},${nc},${ch}`;
        if (!distMap.has(stateKey)) {
          distMap.set(stateKey, nextDist);
          const ck = `${nr},${nc}`;
          if (!cellPowered.has(ck)) {
            cellPowered.set(ck, { powered: true, channels: new Set([ch]), dist: nextDist });
          } else {
            const entry = cellPowered.get(ck);
            entry.channels.add(ch);
            entry.dist = Math.min(entry.dist, nextDist);
          }
          queue.push({ r: nr, c: nc, channel: ch, dist: nextDist });
        }
      } else {
        const stateKey = `${nr},${nc}`;
        if (!distMap.has(stateKey)) {
          distMap.set(stateKey, nextDist);
          cellPowered.set(stateKey, { powered: true, channels: new Set(["ALL"]), dist: nextDist });
          queue.push({ r: nr, c: nc, channel: "ALL", dist: nextDist });
        }
      }
    }
  }

  let poweredCores = 0;
  let deadEnds = 0;
  const poweredCells = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ck = `${r},${c}`;
      const info = cellPowered.get(ck);
      if (!info) continue;
      const cell = grid[r][c];
      poweredCells[ck] = {
        powered: true,
        channels: [...info.channels],
        dist: info.dist,
      };
      if (cell.type === "core") {
        poweredCores++;
      } else if (cell.type !== "source") {
        // Count open powered ports pointing into non-matching neighbors
        const activeDirs =
          cell.type === "bridge"
            ? [
                ...(info.channels.has("NS") ? [DIR.N, DIR.S] : []),
                ...(info.channels.has("EW") ? [DIR.E, DIR.W] : []),
              ]
            : getCellPorts(cell);
        for (const d of activeDirs) {
          const nr = r + DR[d];
          const nc = c + DC[d];
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || !cellHasPort(grid[nr][nc], OPP[d])) {
            deadEnds++;
          }
        }
      }
    }
  }

  return {
    poweredCells,
    poweredEdges,
    poweredCores,
    totalCores,
    deadEnds,
    poweredCount: Object.keys(poweredCells).length,
    solved: totalCores > 0 && poweredCores === totalCores,
  };
}

// Map a bitmask of ports (1=N, 2=E, 4=S, 8=W) to { type, rot }
export function maskToTile(mask) {
  const dirs = [];
  for (let d = 0; d < 4; d++) {
    if (mask & (1 << d)) dirs.push(d);
  }
  if (dirs.length === 0) return { type: "empty", rot: 0 };
  if (dirs.length === 4) return { type: "cross", rot: 0 };
  if (dirs.length === 2) {
    // Straight: 0+2 (5) or 1+3 (10)
    if (mask === 5) return { type: "straight", rot: 0 };
    if (mask === 10) return { type: "straight", rot: 1 };
    // Elbow: base is N+E (3)
    for (let rot = 0; rot < 4; rot++) {
      const m = (1 << rot) | (1 << ((rot + 1) % 4));
      if (m === mask) return { type: "elbow", rot };
    }
  }
  if (dirs.length === 3) {
    // Tee: base is N+E+S (7)
    for (let rot = 0; rot < 4; rot++) {
      const m = (1 << rot) | (1 << ((rot + 1) % 4)) | (1 << ((rot + 2) % 4));
      if (m === mask) return { type: "tee", rot };
    }
  }
  // Single port (should only happen on source/core, fallback to straight)
  if (dirs.length === 1) {
    return { type: "straight", rot: dirs[0] % 2 };
  }
  return { type: "empty", rot: 0 };
}

export function minRotationsToMatch(type, currentRot, targetRot) {
  const period = ROT_PERIOD[type] || 1;
  if (period <= 1) return 0;
  const a = ((currentRot % period) + period) % period;
  const b = ((targetRot % period) + period) % period;
  // Clockwise clicks needed
  return (b - a + period) % period;
}

export function generateCircuit({
  seed,
  rows = 5,
  cols = 5,
  coreCount = 2,
  blockerCount = 0,
  preferBridges = false,
  timeLimitSec = 60,
  id = "custom",
  name = "Circuit",
  mode = "custom",
}) {
  const baseSeed = typeof seed === "number" ? seed : hashString(String(seed));
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32((baseSeed + attempt * 7919) >>> 0);
    const result = tryGenerateOnce({
      rng,
      rows,
      cols,
      coreCount,
      blockerCount,
      preferBridges,
      timeLimitSec,
      id,
      name,
      mode,
    });
    if (result) return result;
  }
  throw new Error(`Failed to generate solvable circuit for seed=${seed}`);
}

function tryGenerateOnce({
  rng,
  rows,
  cols,
  coreCount,
  blockerCount,
  preferBridges,
  timeLimitSec,
  id,
  name,
  mode,
}) {
  // 1. Pick source on left half or interior
  const srcR = Math.floor(rng() * rows);
  const srcC = Math.floor(rng() * Math.max(1, Math.floor(cols / 2)));

  // 2. Pick target cores spaced away from source and each other
  const cores = [];
  const occupied = new Set([`${srcR},${srcC}`]);
  const candidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === srcR && c === srcC) continue;
      const dist = Math.abs(r - srcR) + Math.abs(c - srcC);
      if (dist >= 2) candidates.push({ r, c, dist });
    }
  }
  // Shuffle candidates
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  // Sort slightly favoring farther cells
  candidates.sort((a, b) => b.dist - a.dist + (rng() - 0.5) * 3);

  for (const cand of candidates) {
    if (cores.length >= coreCount) break;
    const tooClose = cores.some((co) => Math.abs(co.r - cand.r) + Math.abs(co.c - cand.c) < 2);
    if (!tooClose) {
      cores.push({ r: cand.r, c: cand.c });
      occupied.add(`${cand.r},${cand.c}`);
    }
  }
  if (cores.length < coreCount) return null;

  // 3. Place blockers on non-occupied cells
  const blockers = new Set();
  const freeCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (!occupied.has(k)) freeCells.push({ r, c, k });
    }
  }
  for (let i = freeCells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [freeCells[i], freeCells[j]] = [freeCells[j], freeCells[i]];
  }
  for (let i = 0; i < Math.min(blockerCount, freeCells.length); i++) {
    blockers.add(freeCells[i].k);
  }

  // 4. Carve randomized paths from source (or already-connected nodes) to each core
  const masks = Array.from({ length: rows }, () => Array(cols).fill(0));
  const connected = new Set([`${srcR},${srcC}`]);

  function findRandomPath(startSet, target) {
    // Randomized DFS/BFS using random edge weights (Dijkstra-like)
    const dist = Array.from({ length: rows }, () => Array(cols).fill(Infinity));
    const prev = Array.from({ length: rows }, () => Array(cols).fill(null));
    const pq = [];
    for (const k of startSet) {
      const [sr, sc] = k.split(",").map(Number);
      // Do not route *through* cores as intermediate if possible, but allow branching from source/conduits
      const isCore = cores.some((co) => co.r === sr && co.c === sc);
      if (isCore) continue;
      dist[sr][sc] = 0;
      pq.push({ r: sr, c: sc, cost: 0 });
    }

    while (pq.length > 0) {
      pq.sort((a, b) => a.cost - b.cost);
      const cur = pq.shift();
      if (cur.cost > dist[cur.r][cur.c]) continue;
      if (cur.r === target.r && cur.c === target.c) break;

      const dirs = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
      }

      for (const d of dirs) {
        const nr = cur.r + DR[d];
        const nc = cur.c + DC[d];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nk = `${nr},${nc}`;
        if (blockers.has(nk)) continue;
        // Avoid passing through other cores
        const isOtherCore = cores.some(
          (co) => co.r === nr && co.c === nc && !(co.r === target.r && co.c === target.c)
        );
        if (isOtherCore) continue;
        // Slightly prefer fresh cells to spread circuit across the board
        const stepCost = 1 + rng() * 3.5 + (masks[nr][nc] !== 0 ? 1.5 : 0);
        const ncst = cur.cost + stepCost;
        if (ncst < dist[nr][nc]) {
          dist[nr][nc] = ncst;
          prev[nr][nc] = { r: cur.r, c: cur.c, dir: d };
          pq.push({ r: nr, c: nc, cost: ncst });
        }
      }
    }

    if (!prev[target.r][target.c]) return null;
    const path = [];
    let cr = target.r;
    let cc = target.c;
    while (prev[cr][cc]) {
      const p = prev[cr][cc];
      path.push({ fromR: p.r, fromC: p.c, toR: cr, toC: cc, dir: p.dir });
      cr = p.r;
      cc = p.c;
    }
    return path.reverse();
  }

  for (const core of cores) {
    // Route first core from source, subsequent cores from source or connected conduits
    const startSet = connected.size === 1 ? connected : new Set(connected);
    const path = findRandomPath(startSet, core);
    if (!path) return null;
    for (const seg of path) {
      masks[seg.fromR][seg.fromC] |= 1 << seg.dir;
      masks[seg.toR][seg.toC] |= 1 << OPP[seg.dir];
      connected.add(`${seg.fromR},${seg.fromC}`);
      connected.add(`${seg.toR},${seg.toC}`);
    }
  }

  // 5. Build solved grid from masks
  const coreSet = new Set(cores.map((co) => `${co.r},${co.c}`));
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const k = `${r},${c}`;
      if (r === srcR && c === srcC) {
        const ports = [];
        for (let d = 0; d < 4; d++) if (masks[r][c] & (1 << d)) ports.push(d);
        return { type: "source", rot: 0, solutionRot: 0, ports, locked: true };
      }
      if (coreSet.has(k)) {
        const ports = [];
        for (let d = 0; d < 4; d++) if (masks[r][c] & (1 << d)) ports.push(d);
        return { type: "core", rot: 0, solutionRot: 0, ports, locked: true };
      }
      if (blockers.has(k)) {
        return { type: "blocker", rot: 0, solutionRot: 0, locked: true };
      }
      const m = masks[r][c];
      if (m === 0) {
        // Fill ~65% of unused cells with decorative decoy conduits to make board feel lush
        if (rng() < 0.65) {
          const types = ["straight", "elbow", "tee"];
          const t = types[Math.floor(rng() * types.length)];
          const rot = Math.floor(rng() * ROT_PERIOD[t]);
          return { type: t, rot, solutionRot: rot, locked: false, decoy: true };
        }
        return { type: "empty", rot: 0, solutionRot: 0, locked: true };
      }
      const tile = maskToTile(m);
      return {
        type: tile.type,
        rot: tile.rot,
        solutionRot: tile.rot,
        locked: false,
        decoy: false,
      };
    })
  );

  // Optional: upgrade a straight or cross conduit to a bridge if it preserves solvability!
  if (preferBridges) {
    let bridgesPlaced = 0;
    for (let r = 0; r < rows && bridgesPlaced < 2; r++) {
      for (let c = 0; c < cols && bridgesPlaced < 2; c++) {
        const cell = grid[r][c];
        if (!cell.locked && !cell.decoy && (cell.type === "cross" || cell.type === "straight")) {
          const oldType = cell.type;
          const oldRot = cell.rot;
          cell.type = "bridge";
          cell.rot = 0;
          cell.solutionRot = 0;
          const ev = evaluateCircuit({ rows, cols, grid });
          if (ev.solved) {
            bridgesPlaced++;
          } else {
            cell.type = oldType;
            cell.rot = oldRot;
            cell.solutionRot = oldRot;
          }
        }
      }
    }
  }

  // Verify solved state before scrambling
  const preCheck = evaluateCircuit({ rows, cols, grid });
  if (!preCheck.solved) return null;

  // 6. Scramble non-locked, non-decoy rotatable tiles (period > 1)
  let parMoves = 0;
  const rotatableTargets = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      const period = ROT_PERIOD[cell.type] || 1;
      if (!cell.locked && !cell.decoy && period > 1) {
        rotatableTargets.push(cell);
      }
    }
  }
  if (rotatableTargets.length < 3) return null;

  for (const cell of rotatableTargets) {
    const period = ROT_PERIOD[cell.type];
    // Rotate 1..(period-1) steps away from solutionRot ~80% of the time
    if (rng() < 0.82) {
      const delta = 1 + Math.floor(rng() * (period - 1));
      cell.rot = (cell.solutionRot + delta) % period;
    }
  }

  // Guarantee start state is NOT already solved
  let scrambledCheck = evaluateCircuit({ rows, cols, grid });
  if (scrambledCheck.solved) {
    // Force-rotate first rotatable path tile
    const first = rotatableTargets[0];
    const period = ROT_PERIOD[first.type];
    first.rot = (first.solutionRot + 1) % period;
    scrambledCheck = evaluateCircuit({ rows, cols, grid });
    if (scrambledCheck.solved) return null;
  }

  // Calculate exact parMoves (minimum clockwise rotations to reach solutionRot on path tiles)
  parMoves = 0;
  for (const cell of rotatableTargets) {
    parMoves += minRotationsToMatch(cell.type, cell.rot, cell.solutionRot);
  }
  if (parMoves < 3) return null;

  return {
    id,
    name,
    mode,
    rows,
    cols,
    timeLimitSec,
    parMoves,
    coreCount,
    grid,
  };
}

export function applySolution(board) {
  const solved = cloneBoard(board);
  for (let r = 0; r < solved.rows; r++) {
    for (let c = 0; c < solved.cols; c++) {
      const cell = solved.grid[r][c];
      if (!cell.locked && typeof cell.solutionRot === "number") {
        cell.rot = cell.solutionRot;
      }
    }
  }
  return solved;
}

export function computeStars({ moves, parMoves, timeMs, timeLimitSec }) {
  const limitMs = timeLimitSec * 1000;
  const remainingRatio = Math.max(0, (limitMs - timeMs) / limitMs);
  if (moves <= parMoves + 2 && remainingRatio >= 0.30) return 3;
  if (moves <= parMoves + 6 || remainingRatio >= 0.15) return 2;
  return 1;
}

export function buildDailyShareCard({ dateKey, stars, timeMs, moves, parMoves, streak, board }) {
  const starStr = "⭐".repeat(Math.max(1, Math.min(3, stars)));
  const secStr = (timeMs / 1000).toFixed(1) + "s";
  const ev = evaluateCircuit(board);
  const emojiRows = [];
  for (let r = 0; r < board.rows; r++) {
    let line = "";
    for (let c = 0; c < board.cols; c++) {
      const cell = board.grid[r][c];
      const p = Boolean(ev.poweredCells[`${r},${c}`]);
      if (cell.type === "source") line += "⚡";
      else if (cell.type === "core") line += p ? "🟩" : "🟥";
      else if (cell.type === "blocker") line += "🧱";
      else if (p) line += "🟦";
      else line += "⬛";
    }
    emojiRows.push(line);
  }
  return [
    `⚡ SignalSprint Daily ${dateKey}`,
    `${starStr} ${secStr} | ${moves} moves (Par ${parMoves}) | 🔥${streak}`,
    ...emojiRows,
  ].join("\n");
}

// 10 Progressive Handcrafted-Seed Campaign Levels (4x4 -> 6x6)
export const CAMPAIGN_SPECS = Object.freeze([
  { id: 1, name: "Spark Ignition", subtitle: "4×4 Warmup", rows: 4, cols: 4, coreCount: 1, blockerCount: 0, preferBridges: false, timeLimitSec: 45, seed: "signalsprint-campaign-L01-v1" },
  { id: 2, name: "Dual Bus", subtitle: "4×4 Split Feed", rows: 4, cols: 4, coreCount: 2, blockerCount: 0, preferBridges: false, timeLimitSec: 50, seed: "signalsprint-campaign-L02-v1" },
  { id: 3, name: "Firewall Bypass", subtitle: "4×4 Blockers", rows: 4, cols: 4, coreCount: 2, blockerCount: 2, preferBridges: false, timeLimitSec: 55, seed: "signalsprint-campaign-L03-v1" },
  { id: 4, name: "Overpass Relay", subtitle: "5×5 Bridges", rows: 5, cols: 5, coreCount: 2, blockerCount: 1, preferBridges: true, timeLimitSec: 60, seed: "signalsprint-campaign-L04-v1" },
  { id: 5, name: "Tri-Core Cascade", subtitle: "5×5 Three Cores", rows: 5, cols: 5, coreCount: 3, blockerCount: 0, preferBridges: false, timeLimitSec: 65, seed: "signalsprint-campaign-L05-v1" },
  { id: 6, name: "Deadlock Matrix", subtitle: "5×5 Tight Grid", rows: 5, cols: 5, coreCount: 3, blockerCount: 3, preferBridges: false, timeLimitSec: 70, seed: "signalsprint-campaign-L06-v1" },
  { id: 7, name: "Crosswire Surge", subtitle: "5×5 Dual Bridge", rows: 5, cols: 5, coreCount: 3, blockerCount: 2, preferBridges: true, timeLimitSec: 75, seed: "signalsprint-campaign-L07-v1" },
  { id: 8, name: "Substation Grid", subtitle: "6×6 Expansion", rows: 6, cols: 6, coreCount: 3, blockerCount: 3, preferBridges: false, timeLimitSec: 80, seed: "signalsprint-campaign-L08-v1" },
  { id: 9, name: "Quad-Core Reactor", subtitle: "6×6 Four Cores", rows: 6, cols: 6, coreCount: 4, blockerCount: 2, preferBridges: true, timeLimitSec: 90, seed: "signalsprint-campaign-L09-v1" },
  { id: 10, name: "Overload Omega", subtitle: "6×6 Finale", rows: 6, cols: 6, coreCount: 4, blockerCount: 4, preferBridges: true, timeLimitSec: 100, seed: "signalsprint-campaign-L10-v1" },
]);

export function getCampaignLevel(levelId) {
  const spec = CAMPAIGN_SPECS.find((s) => s.id === Number(levelId));
  if (!spec) return null;
  return generateCircuit({
    ...spec,
    mode: "campaign",
  });
}

export function getDailyCircuit(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) {
    throw new Error("Invalid dateKey format (expected YYYY-MM-DD)");
  }
  return generateCircuit({
    id: `daily-${dateKey}`,
    name: `Daily Circuit ${dateKey}`,
    mode: "daily",
    rows: 5,
    cols: 5,
    coreCount: 3,
    blockerCount: 2,
    preferBridges: true,
    timeLimitSec: 75,
    seed: `signalsprint-daily-${dateKey}-v1`,
  });
}

export function getEndlessBoard(roundNumber, sessionSeed = "endless") {
  const round = Math.max(1, Number(roundNumber) || 1);
  const rows = round <= 2 ? 4 : round <= 6 ? 5 : 6;
  const cols = rows;
  const coreCount = round <= 2 ? 1 : round <= 5 ? 2 : 3;
  const blockerCount = round <= 2 ? 0 : round <= 5 ? 1 : 2;
  return generateCircuit({
    id: `endless-${sessionSeed}-r${round}`,
    name: `Rush Sector #${round}`,
    mode: "endless",
    rows,
    cols,
    coreCount,
    blockerCount,
    preferBridges: round >= 4,
    timeLimitSec: 30,
    seed: `signalsprint-endless-${sessionSeed}-r${round}`,
  });
}
