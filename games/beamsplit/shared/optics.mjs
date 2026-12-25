// BeamSplit optics core — rules-based generative polarized-laser grid puzzle (zero AI).
// Every board is built from a solved collider layout (emitters -> splitters / 90° deflectors / filters -> receiver crystals),
// then rotatable optical nodes are scrambled. The recorded solution orientations therefore always solve the board,
// and each board is additionally re-simulated to prove the solution locks in and the scramble does not start solved.

export const H = "H"; // teal, horizontal polarization
export const V = "V"; // amber, vertical polarization

// dirs: 0=E, 1=S, 2=W, 3=N
export const DX = [1, 0, -1, 0];
export const DY = [0, 1, 0, -1];
export const DIR_NAMES = ["E", "S", "W", "N"];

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

const ri = (rng, n) => Math.floor(rng() * n);
const pick = (rng, arr) => arr[ri(rng, arr.length)];
const key = (x, y) => x + "," + y;

// ---------- optics ----------
// mirror orient 0 = "/"  : E->N N->E W->S S->W
// mirror orient 1 = "\" : E->S S->E W->N N->W
export function reflect(orient, dir) {
  if (orient === 0) return [3, 2, 1, 0][dir];
  return [1, 0, 3, 2][dir];
}

// splitter orient 0: branch leaves to the right of travel (clockwise); orient 1: to the left (counter-clockwise)
export function branchDir(orient, dir) {
  return orient === 0 ? (dir + 1) % 4 : (dir + 3) % 4;
}

export function mirrorOrientFor(inDir, outDir) {
  for (const o of [0, 1]) if (reflect(o, inDir) === outDir) return o;
  return -1;
}

export function isRotatable(cell) {
  return cell && (cell.t === "mirror" || cell.t === "splitter" || cell.t === "filter");
}

export function cloneCells(cells) {
  return cells.map((row) => row.map((c) => ({ ...c })));
}

export function orientationsOf(cells) {
  const out = [];
  for (let y = 0; y < cells.length; y++) for (let x = 0; x < cells.length; x++) {
    if (isRotatable(cells[y][x])) out.push({ x, y, o: cells[y][x].o });
  }
  return out;
}

export function applyOrientations(cells, list) {
  const next = cloneCells(cells);
  for (const it of list || []) {
    if (next[it.y] && isRotatable(next[it.y][it.x]) && (it.o === 0 || it.o === 1)) next[it.y][it.x].o = it.o;
  }
  return next;
}

/**
 * Trace every emitter beam through the grid.
 * Returns segments (for drawing), receiver states, conflicts, and solved flag.
 */
export function traceBeams(cells) {
  const n = cells.length;
  const segments = [];
  const hits = new Map(); // receiver key -> Set(pol)
  const conflicts = [];
  const queue = [];
  const seen = new Set();
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = cells[y][x];
    if (c.t === "emitter") queue.push({ x: x + DX[c.dir], y: y + DY[c.dir], dir: c.dir, pol: c.pol, from: { x, y } });
  }
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    const b = queue.shift();
    const { x, y, dir, pol } = b;
    if (x < 0 || y < 0 || x >= n || y >= n) {
      segments.push({ x1: b.from.x, y1: b.from.y, x2: b.from.x + DX[dir] * 0.5, y2: b.from.y + DY[dir] * 0.5, pol, leak: true });
      continue;
    }
    const sk = key(x, y) + ":" + dir + ":" + pol;
    if (seen.has(sk)) continue;
    seen.add(sk);
    const c = cells[y][x];
    segments.push({ x1: b.from.x, y1: b.from.y, x2: x, y2: y, pol, cx: x, cy: y });
    const advance = (d, from = { x, y }) => queue.push({ x: x + DX[d], y: y + DY[d], dir: d, pol, from });
    switch (c.t) {
      case "receiver": {
        if (!hits.has(key(x, y))) hits.set(key(x, y), new Set());
        hits.get(key(x, y)).add(pol);
        if (pol !== c.pol) conflicts.push({ x, y, kind: "wrong-pol", pol, want: c.pol });
        break;
      }
      case "wall":
      case "emitter":
        break;
      case "filter": {
        const pass = c.o === 0 ? H : V;
        if (pass === pol) advance(dir);
        break;
      }
      case "mirror":
        advance(reflect(c.o, dir));
        break;
      case "splitter":
        advance(dir);
        advance(branchDir(c.o, dir));
        break;
      default:
        advance(dir);
    }
  }
  const receivers = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = cells[y][x];
    if (c.t !== "receiver") continue;
    const got = hits.get(key(x, y)) || new Set();
    const wrong = [...got].some((p) => p !== c.pol);
    receivers.push({ x, y, pol: c.pol, lit: got.has(c.pol) && !wrong, wrong, dark: got.size === 0 });
  }
  const lit = receivers.filter((r) => r.lit).length;
  const solved = receivers.length > 0 && lit === receivers.length && conflicts.length === 0;
  return { segments, receivers, conflicts, lit, total: receivers.length, solved };
}

export function isSolved(cells) {
  return traceBeams(cells).solved;
}

// ---------- generator ----------
function emptyGrid(n) {
  return Array.from({ length: n }, () => Array.from({ length: n }, () => ({ t: "empty" })));
}

function buildSolvedLayout(rng, spec) {
  const n = spec.size;
  const cells = emptyGrid(n);
  const role = new Map(); // key -> "component" | "straight"
  const owner = new Map();
  const inside = (x, y) => x >= 0 && y >= 0 && x < n && y < n;
  const free = (x, y) => inside(x, y) && !role.has(key(x, y));
  const passable = (x, y, pathId) => inside(x, y) && (!role.has(key(x, y)) || (role.get(key(x, y)) === "straight"));
  let pathSeq = 0;
  const nodes = [];

  // candidate emitter slots on the border firing inward
  const slots = [];
  for (let i = 1; i < n - 1; i++) {
    slots.push({ x: 0, y: i, dir: 0 });
    slots.push({ x: n - 1, y: i, dir: 2 });
    slots.push({ x: i, y: 0, dir: 1 });
    slots.push({ x: i, y: n - 1, dir: 3 });
  }
  // shuffle
  for (let i = slots.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [slots[i], slots[j]] = [slots[j], slots[i]]; }

  const receiversWanted = spec.receivers;
  let receiversPlaced = 0;
  let splittersPlaced = 0;
  let filtersPlaced = 0;
  const emitters = [];

  function walkStraight(pos, dir, len, pathId, trail) {
    // returns new pos or null if blocked; marks straight cells
    let p = { ...pos };
    const marked = [];
    for (let i = 0; i < len; i++) {
      const nx = p.x + DX[dir], ny = p.y + DY[dir];
      if (!passable(nx, ny, pathId)) return null;
      // keep one cell margin from border unless we end there? allow anywhere inside
      p = { x: nx, y: ny };
      marked.push(p);
    }
    for (const m of marked) {
      if (!role.has(key(m.x, m.y))) { role.set(key(m.x, m.y), "straight"); owner.set(key(m.x, m.y), pathId); }
      trail.push({ ...m, dir });
    }
    return p;
  }

  function tryPath(start, dir0, pol, turns, wantSplit, wantFilter) {
    const pathId = ++pathSeq;
    const snapshotRole = new Map(role);
    const snapshotCells = cloneCells(cells);
    const snapshotNodes = nodes.length;
    const trail = [];
    let pos = { x: start.x, y: start.y };
    let dir = dir0;
    const corners = [];
    let ok = true;
    const segLens = [];
    for (let s = 0; s <= turns; s++) {
      const len = 2 + ri(rng, Math.max(1, n - 4));
      const before = trail.length;
      const np = walkStraight(pos, dir, len, pathId, trail);
      if (!np) {
        // try shorter
        let found = null;
        for (let l = len - 1; l >= 1; l--) {
          // rollback trail marks for this segment
          while (trail.length > before) {
            const t = trail.pop();
            if (owner.get(key(t.x, t.y)) === pathId) { role.delete(key(t.x, t.y)); owner.delete(key(t.x, t.y)); }
          }
          const q = walkStraight(pos, dir, l, pathId, trail);
          if (q) { found = q; break; }
        }
        if (!found) { ok = false; break; }
        pos = found;
      } else pos = np;
      segLens.push(trail.length - before);
      if (s < turns) {
        // corner at pos: must be owned by this path and not a crossing used by others
        if (owner.get(key(pos.x, pos.y)) !== pathId) { ok = false; break; }
        const turnRight = rng() < 0.5;
        const nd = turnRight ? (dir + 1) % 4 : (dir + 3) % 4;
        corners.push({ x: pos.x, y: pos.y, inDir: dir, outDir: nd });
        dir = nd;
      }
    }
    if (!ok || trail.length < 3) return rollback();
    // receiver at end
    if (owner.get(key(pos.x, pos.y)) !== pathId) return rollback();
    if (corners.some((c) => c.x === pos.x && c.y === pos.y)) return rollback();

    // place corners
    for (const c of corners) {
      const o = mirrorOrientFor(c.inDir, c.outDir);
      cells[c.y][c.x] = { t: "mirror", o, sol: o };
      role.set(key(c.x, c.y), "component");
      nodes.push({ x: c.x, y: c.y });
    }
    cells[pos.y][pos.x] = { t: "receiver", pol };
    role.set(key(pos.x, pos.y), "component");
    let placedReceivers = 1;

    // straight interior cells of this path (not corners, not receiver)
    const cornerKeys = new Set(corners.map((c) => key(c.x, c.y)));
    const straightCells = trail.filter((t) => owner.get(key(t.x, t.y)) === pathId && !cornerKeys.has(key(t.x, t.y)) && !(t.x === pos.x && t.y === pos.y) && cells[t.y][t.x].t === "empty");

    if (wantFilter && straightCells.length) {
      const f = pick(rng, straightCells);
      const o = pol === H ? 0 : 1;
      cells[f.y][f.x] = { t: "filter", o, sol: o };
      role.set(key(f.x, f.y), "component");
      nodes.push({ x: f.x, y: f.y });
      filtersPlaced++;
      straightCells.splice(straightCells.indexOf(f), 1);
    }

    if (wantSplit && straightCells.length && receiversPlaced + placedReceivers < receiversWanted + 1) {
      // shuffle candidates
      for (let i = straightCells.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [straightCells[i], straightCells[j]] = [straightCells[j], straightCells[i]]; }
      for (const s of straightCells) {
        let done = false;
        const sides = rng() < 0.5 ? [0, 1] : [1, 0];
        for (const o of sides) {
          const bd = branchDir(o, s.dir);
          const branchId = ++pathSeq;
          const btrail = [];
          const blen = 2 + ri(rng, 2);
          const end = walkStraight({ x: s.x, y: s.y }, bd, blen, branchId, btrail);
          if (!end) continue;
          if (owner.get(key(end.x, end.y)) !== branchId) {
            for (const t of btrail) if (owner.get(key(t.x, t.y)) === branchId) { role.delete(key(t.x, t.y)); owner.delete(key(t.x, t.y)); }
            continue;
          }
          cells[end.y][end.x] = { t: "receiver", pol };
          role.set(key(end.x, end.y), "component");
          cells[s.y][s.x] = { t: "splitter", o, sol: o };
          role.set(key(s.x, s.y), "component");
          nodes.push({ x: s.x, y: s.y });
          splittersPlaced++;
          placedReceivers++;
          done = true;
          break;
        }
        if (done) break;
      }
    }
    return { receivers: placedReceivers };

    function rollback() {
      for (const k of [...role.keys()]) if (!snapshotRole.has(k)) role.delete(k);
      for (const [k, v] of snapshotRole) role.set(k, v);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) cells[y][x] = { ...snapshotCells[y][x] };
      nodes.length = snapshotNodes;
      return null;
    }
  }

  for (const slot of slots) {
    if (receiversPlaced >= receiversWanted) break;
    if (!free(slot.x, slot.y)) continue;
    // the cell in front must be free
    if (!free(slot.x + DX[slot.dir], slot.y + DY[slot.dir])) continue;
    const pol = emitters.length % 2 === (spec.amberFirst ? 1 : 0) ? H : V;
    const wantSplit = splittersPlaced < spec.splitters;
    const wantFilter = filtersPlaced < spec.filters;
    const turns = spec.turnsMin + ri(rng, spec.turnsMax - spec.turnsMin + 1);
    const res = tryPath(slot, slot.dir, pol, turns, wantSplit, wantFilter);
    if (res) {
      cells[slot.y][slot.x] = { t: "emitter", pol, dir: slot.dir };
      role.set(key(slot.x, slot.y), "component");
      emitters.push({ ...slot, pol });
      receiversPlaced += res.receivers;
    }
  }

  // decoy rotatable mounts on unused cells (orientation restored by the solution too)
  const decoys = [];
  for (let d = 0; d < spec.decoys; d++) {
    for (let tries = 0; tries < 40; tries++) {
      const x = ri(rng, n), y = ri(rng, n);
      if (!free(x, y)) continue;
      const t = "mirror";
      const o = ri(rng, 2);
      cells[y][x] = { t, o, sol: o };
      role.set(key(x, y), "component");
      decoys.push({ x, y });
      break;
    }
  }
  // absorber blocks for schematic texture
  for (let d = 0; d < spec.walls; d++) {
    for (let tries = 0; tries < 40; tries++) {
      const x = ri(rng, n), y = ri(rng, n);
      if (!free(x, y)) continue;
      cells[y][x] = { t: "wall" };
      role.set(key(x, y), "component");
      break;
    }
  }

  return { cells, nodes, decoys, emitters, receiversPlaced, splittersPlaced, filtersPlaced };
}

function scramble(cells, rng, depth) {
  const rot = orientationsOf(cells);
  const idx = rot.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = ri(rng, i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const count = Math.min(rot.length, Math.max(1, depth));
  const flipped = [];
  for (let i = 0; i < count; i++) {
    const r = rot[idx[i]];
    cells[r.y][r.x].o = 1 - cells[r.y][r.x].o;
    flipped.push({ x: r.x, y: r.y });
  }
  return flipped;
}

export function solutionFor(cells) {
  const sol = [];
  for (let y = 0; y < cells.length; y++) for (let x = 0; x < cells.length; x++) {
    const c = cells[y][x];
    if (isRotatable(c) && c.o !== c.sol) sol.push({ x, y });
  }
  return sol;
}

export function applySolution(cells, solution) {
  const next = cloneCells(cells);
  for (const s of solution) next[s.y][s.x].o = next[s.y][s.x].sol;
  return next;
}


// Minimum number of node rotations from the given orientations to a lock-in (exact for <= 22 rotatable nodes).
// Enumerates flip combinations by increasing popcount and stops at the first lock-in.
export function minRotationsToSolve(cells, limit = 22) {
  const rot = orientationsOf(cells);
  const k = rot.length;
  if (k > limit) return null;
  const idx = new Array(k);
  for (let bits = 0; bits <= k; bits++) {
    for (let i = 0; i < bits; i++) idx[i] = i;
    while (true) {
      const c = cloneCells(cells);
      for (let i = 0; i < bits; i++) c[rot[idx[i]].y][rot[idx[i]].x].o ^= 1;
      if (isSolved(c)) return bits;
      if (bits === 0) break;
      let i = bits - 1;
      while (i >= 0 && idx[i] === k - bits + i) i--;
      if (i < 0) break;
      idx[i]++;
      for (let j = i + 1; j < bits; j++) idx[j] = idx[j - 1] + 1;
    }
  }
  return null;
}

// Hint: a node whose orientation still differs from the recorded solved layout.
export function hintRotation(cells) {
  for (const s of solutionFor(cells)) return { x: s.x, y: s.y };
  if (isSolved(cells)) return null;
  const base = minRotationsToSolve(cells, 16);
  if (!base) return null;
  for (const r of orientationsOf(cells)) {
    const c = cloneCells(cells);
    c[r.y][r.x].o ^= 1;
    const d = minRotationsToSolve(c, 16);
    if (d !== null && d < base) return { x: r.x, y: r.y };
  }
  return null;
}

export const CAMPAIGN = [
  { id: 1, name: "Injection Line", size: 7, receivers: 1, splitters: 0, filters: 0, turnsMin: 1, turnsMax: 2, decoys: 1, walls: 2, depth: 2, teaches: "Tap a 90° deflector to swing it between / and \\." },
  { id: 2, name: "Polarizer Gate", size: 7, receivers: 1, splitters: 0, filters: 1, turnsMin: 2, turnsMax: 2, decoys: 1, walls: 2, depth: 3, teaches: "A filter only passes its own polarization. Teal H or amber V." },
  { id: 3, name: "First Split", size: 7, receivers: 2, splitters: 1, filters: 0, turnsMin: 1, turnsMax: 2, decoys: 1, walls: 2, depth: 3, teaches: "Splitters send a copy of the beam straight on and one 90° to the side." },
  { id: 4, name: "Twin Bunches", size: 8, receivers: 2, splitters: 0, filters: 1, turnsMin: 2, turnsMax: 3, decoys: 2, walls: 3, depth: 4, teaches: "Two emitters, two polarizations. Never feed a crystal the wrong one." },
  { id: 5, name: "Crossed Bunches", size: 8, receivers: 3, splitters: 1, filters: 1, turnsMin: 2, turnsMax: 3, decoys: 2, walls: 3, depth: 5, teaches: "Beams cross straight through empty cells without mixing." },
  { id: 6, name: "Amber Ring", size: 8, receivers: 3, splitters: 1, filters: 2, turnsMin: 2, turnsMax: 3, decoys: 2, walls: 3, depth: 6, teaches: "Filters and splitters both rotate. Read the telemetry on the right." },
  { id: 7, name: "Collider Lattice", size: 9, receivers: 4, splitters: 2, filters: 1, turnsMin: 2, turnsMax: 3, decoys: 3, walls: 4, depth: 7, teaches: "Branch lines feed extra crystals. Every crystal must lock." },
  { id: 8, name: "Full Luminosity", size: 9, receivers: 4, splitters: 2, filters: 2, turnsMin: 2, turnsMax: 4, decoys: 3, walls: 4, depth: 9, teaches: "The full collider: deflectors, splitters and filters together." }
];

function generateBoard(seed, spec, meta) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = mulberry32((seed + attempt * 0x9e3779b1) >>> 0);
    const layout = buildSolvedLayout(rng, spec);
    if (layout.receiversPlaced < Math.min(spec.receivers, 1)) continue;
    if (spec.splitters > 0 && layout.splittersPlaced < 1) continue;
    if (layout.receiversPlaced < spec.receivers && attempt < 300) continue;
    const solvedCells = cloneCells(layout.cells);
    if (!isSolved(solvedCells)) continue;
    // scramble; ensure start not solved and par >= 1
    let start = null;
    for (let s = 0; s < 30; s++) {
      const cand = cloneCells(solvedCells);
      scramble(cand, rng, spec.depth + (s % 3));
      if (!isSolved(cand) && solutionFor(cand).length >= 1) { start = cand; break; }
    }
    if (!start) continue;
    const solution = solutionFor(start);
    if (!isSolved(applySolution(start, solution))) continue;
    // Par is the recorded reverse-scramble solution length (an upper bound on the optimum).
    return {
      ...meta,
      size: spec.size,
      cells: start,
      solution,
      par: solution.length,
      counts: {
        emitters: layout.emitters.length,
        receivers: layout.receiversPlaced,
        splitters: layout.splittersPlaced,
        filters: layout.filtersPlaced,
        deflectors: layout.nodes.length - layout.splittersPlaced - layout.filtersPlaced
      },
      attempt
    };
  }
  throw new Error("BeamSplit generator failed for seed " + seed);
}

export function getCampaignBoard(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return generateBoard(hashString("beamsplit-campaign-" + spec.id), spec, {
    mode: "campaign", key: "campaign:" + spec.id, id: spec.id, name: spec.name, teaches: spec.teaches
  });
}

function dailySpec(dateStr) {
  const rng = mulberry32(hashString("beamsplit-daily-spec-" + dateStr));
  const size = pick(rng, [7, 8, 8, 9]);
  return {
    size, receivers: size === 7 ? 2 : 3, splitters: 1, filters: 1, turnsMin: 2, turnsMax: 3,
    decoys: 2, walls: 3, depth: 4 + ri(rng, 3), amberFirst: rng() < 0.5
  };
}

export function getDailyBoard(dateStr = utcDateKey()) {
  return generateBoard(hashString("beamsplit-daily-" + dateStr), dailySpec(dateStr), {
    mode: "daily", key: "daily:" + dateStr, date: dateStr, name: "Daily Collider " + dateStr,
    teaches: "One collider per UTC day. Lock every crystal, then share your card."
  });
}

export function endlessSpec(round) {
  const r = Math.max(1, Math.min(99, Math.floor(round) || 1));
  const size = r < 3 ? 7 : r < 7 ? 8 : 9;
  return {
    size,
    receivers: Math.min(5, 1 + Math.ceil(r / 2)),
    splitters: r < 2 ? 0 : r < 6 ? 1 : 2,
    filters: r < 3 ? 0 : r < 8 ? 1 : 2,
    turnsMin: 1 + (r > 4 ? 1 : 0), turnsMax: 2 + (r > 3 ? 1 : 0),
    decoys: Math.min(4, 1 + Math.floor(r / 3)), walls: 2 + Math.floor(r / 4),
    depth: Math.min(12, 2 + r), amberFirst: r % 2 === 0
  };
}

export function getEndlessBoard(round = 1, seed = "optics") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round)) || 1));
  return generateBoard(hashString("beamsplit-endless-" + seed + "-" + r), endlessSpec(r), {
    mode: "endless", key: "endless:" + seed + ":" + r, round: r, seed, name: "Endless Optics " + String(r).padStart(2, "0"),
    teaches: "Each lock-in deepens the next collider."
  });
}

export function scoreRun(board, moves, timeMs = 0) {
  const par = board.par;
  const stars = moves <= par ? 3 : moves <= par + 3 ? 2 : 1;
  const score = Math.max(100, 1000 + (par - moves) * 60 + stars * 150 - Math.floor(timeMs / 1000) * 2);
  return { stars, score, par, moves };
}

export function buildDailyShareCard(dateStr, board, moves, streak = 0) {
  const stars = scoreRun(board, moves).stars;
  const starStr = "◆".repeat(stars) + "◇".repeat(3 - stars);
  const teal = board.cells.flat().filter((c) => c.t === "receiver" && c.pol === H).length;
  const amber = board.cells.flat().filter((c) => c.t === "receiver" && c.pol === V).length;
  return [
    "BEAMSPLIT DAILY COLLIDER " + dateStr,
    "LOCK-IN " + starStr + "  " + moves + " ROT / PAR " + board.par,
    "H " + "▰".repeat(teal) + "  V " + "▰".repeat(amber) + (streak ? "  STREAK " + streak : ""),
    "#BeamSplit"
  ].join("\n");
}
