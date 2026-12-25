// KaleidoShift — isomorphic non-Euclidean kaleidoscope engine (Node + browser, zero deps).
// Polar grid: RINGS radial bands x SECTORS angular sectors. Gravity pulls OUTWARD toward the rim.
// Symmetry dial (1x/2x/4x/6x) replicates the prime-wedge motif across N dihedral slices.
// Figure-ground inversion swaps Solid <-> Void. Mirror seams are always-open sanctuaries.

export const RINGS = 6;
export const SECTORS = 24;
export const PRIME = 4; // prime wedge = sectors 0..3 (60 degrees)
export const SYMMETRIES = [1, 2, 4, 6];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function utcDateKey(d = new Date()) { return d.toISOString().slice(0, 10); }
export function addDaysUtc(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function dailySeed(dateStr) { return hashString("kaleidoshift-mirage:" + dateStr); }

const mod = (a, n) => ((a % n) + n) % n;
export const cellKey = (r, s) => r * SECTORS + mod(s, SECTORS);

// ---------------------------------------------------------------- chambers
// Coordinates are [ring, sector]; ring 0 = innermost band, ring 5 = rim band.
// Motif cells live in the prime wedge (sectors 0..3) and are replicated by the dial.
export const CHAMBERS = [
  {
    id: 1, name: "First Fold", lesson: "Turn the dial to 6x. Mirrored glass becomes a bridge across the void.",
    motif: { solids: [[3, 1], [3, 2]], keys: [], lasers: [], shards: [[2, 2]] },
    anchors: { solids: [[3, 7], [3, 8], [4, 7], [3, 17], [3, 18], [4, 17]], keys: [], lasers: [], shards: [] },
    start: [3, 7], portal: [3, 17], startSym: 1, seamsAt1: false, allowedSym: [1, 2, 4, 6], par: 12
  },
  {
    id: 2, name: "Negative Chapel", lesson: "Reach a glowing seam and INVERT. The void becomes the floor.",
    motif: { solids: [], keys: [], lasers: [], shards: [] },
    anchors: { solids: [[2, 5], [2, 6], [2, 7], [2, 8], [2, 9], [2, 10], [2, 11], [3, 6], [3, 16], [1, 17], [2, 18]], keys: [], lasers: [], shards: [[4, 6]] },
    start: [2, 6], portal: [2, 17], startSym: 1, seamsAt1: true, allowedSym: [1], par: 16
  },
  {
    id: 3, name: "Quad Bridge", lesson: "Only the 4x fold lays glass where the gap is.",
    motif: { solids: [[2, 1], [2, 2]], keys: [], lasers: [], shards: [[1, 1]] },
    anchors: { solids: [[2, 8], [2, 9], [3, 8], [2, 14], [2, 15], [3, 15]], keys: [], lasers: [], shards: [] },
    start: [2, 8], portal: [2, 15], startSym: 1, seamsAt1: false, allowedSym: [1, 2, 4, 6], par: 10
  },
  {
    id: 4, name: "Prism Vault", lesson: "Fold to claim the prism key. The portal lens stays locked without it.",
    motif: { solids: [[2, 1], [2, 2], [1, 2]], keys: [[1, 1]], lasers: [], shards: [[3, 2]] },
    anchors: { solids: [[2, 4], [2, 5], [3, 5], [2, 19], [2, 20]], keys: [], lasers: [], shards: [] },
    start: [2, 5], portal: [2, 20], startSym: 1, seamsAt1: false, allowedSym: [1, 2, 4, 6], par: 20
  },
  {
    id: 5, name: "Laser Litany", lesson: "Vermilion beams burn in the figure. Inverted, they are doorways.",
    motif: { solids: [[2, 1], [2, 3]], keys: [], lasers: [[2, 2]], shards: [[0, 2]] },
    anchors: { solids: [], keys: [], lasers: [], shards: [] },
    start: [2, 1], portal: [2, 14], startSym: 6, seamsAt1: false, allowedSym: [2, 4, 6], par: 16
  },
  {
    id: 6, name: "Escher Orrery", lesson: "Every fold, every seam, every inversion. The orrery remembers.",
    motif: { solids: [[3, 1], [3, 2], [2, 2]], keys: [[2, 1]], lasers: [[3, 3]], shards: [[0, 3], [4, 1]] },
    anchors: { solids: [[3, 6], [3, 7], [4, 6]], keys: [], lasers: [], shards: [] },
    start: [3, 6], portal: [3, 18], startSym: 1, seamsAt1: false, allowedSym: [1, 2, 4, 6], par: 26
  }
];

export function getChamber(id) { return CHAMBERS.find((c) => c.id === Number(id)) || null; }

// ---------------------------------------------------------------- generation
function genChamber(seed, label, id) {
  const rng = mulberry32(seed);
  const pick = (n) => Math.floor(rng() * n);
  const motif = { solids: [], keys: [], lasers: [], shards: [] };
  const anchors = { solids: [], keys: [], lasers: [], shards: [] };
  const used = new Set();
  const take = (r, s, bucket) => { const k = cellKey(r, s); if (used.has(k)) return false; used.add(k); bucket.push([r, s]); return true; };
  const nSolids = 2 + pick(3);
  for (let i = 0; i < nSolids; i++) take(1 + pick(4), pick(PRIME), motif.solids);
  if (rng() < 0.6) take(1 + pick(3), pick(PRIME), motif.lasers);
  take(pick(4), pick(PRIME), motif.shards);
  const needKey = rng() < 0.5;
  if (needKey) take(pick(4), pick(PRIME), motif.keys);
  // anchor island somewhere outside the prime wedge
  const base = 6 + pick(12);
  for (let s = 0; s < 3; s++) anchors.solids.push([4, mod(base + s, SECTORS)]);
  const start = [3, mod(base + 1, SECTORS)];
  const portal = [2 + pick(2), mod(base + 7 + pick(8), SECTORS)];
  return {
    id, name: label, lesson: "A seeded mirage. Fold, invert, escape.",
    motif, anchors, start, portal, startSym: 1, seamsAt1: rng() < 0.3,
    allowedSym: [1, 2, 4, 6], par: 24, seed
  };
}

export function getDailyChamber(dateStr = utcDateKey()) {
  const seed = dailySeed(dateStr);
  for (let salt = 0; salt < 400; salt++) {
    const ch = genChamber(hashString(seed + ":" + salt), "Daily Mirage " + dateStr, "daily-" + dateStr);
    ch.date = dateStr; ch.seed = seed;
    const sol = solveChamber(ch, { maxNodes: 60000 });
    if (sol.solved && sol.moves >= 8 && sol.moves <= 60 && sol.usedSym && (sol.usedInvert || sol.usedSeam)) {
      ch.par = sol.moves; ch.solution = sol.path;
      return ch;
    }
  }
  // fallback: handcrafted chamber 6 skeleton, always solvable
  const ch = JSON.parse(JSON.stringify(CHAMBERS[5]));
  ch.id = "daily-" + dateStr; ch.name = "Daily Mirage " + dateStr; ch.date = dateStr; ch.seed = seed;
  return ch;
}

export function getEndlessChamber(depth = 1, seed = 1337) {
  for (let salt = 0; salt < 400; salt++) {
    const ch = genChamber(hashString("mandala:" + seed + ":" + depth + ":" + salt), "Mandala " + depth, "endless-" + depth);
    ch.depth = depth;
    const sol = solveChamber(ch, { maxNodes: 60000 });
    if (sol.solved && sol.moves >= 6) { ch.par = sol.moves; return ch; }
  }
  const ch = JSON.parse(JSON.stringify(CHAMBERS[(depth - 1) % 6]));
  ch.id = "endless-" + depth; ch.name = "Mandala " + depth; ch.depth = depth;
  return ch;
}

// ---------------------------------------------------------------- symmetry
export function seamSectors(sym, chamber) {
  const out = [];
  if (sym === 1) {
    if (chamber && chamber.seamsAt1) return [0, 12];
    return out;
  }
  const step = SECTORS / sym;
  for (let m = 0; m < sym; m++) out.push(m * step);
  return out;
}
export function isSeamSector(sector, sym, chamber) {
  return seamSectors(sym, chamber).includes(mod(sector, SECTORS));
}
export function onSeam(sector, sym, chamber) {
  const seams = seamSectors(sym, chamber);
  const s = mod(sector, SECTORS);
  return seams.includes(s) || seams.includes(mod(s + 1, SECTORS));
}

// Map every replicated copy of motif cells. Returns Map cellKey -> kind.
const fieldCache = new Map();
export function replicatedField(chamber, sym) {
  const ck = chamber.id + "|" + sym + "|" + (chamber.seed ?? "");
  if (fieldCache.has(ck)) return fieldCache.get(ck);
  const field = new Map();
  const put = (r, s, kind) => { const k = cellKey(r, s); if (!field.has(k) || kind === "solid") field.set(k, kind); };
  for (const [kind, plural] of [["shard", "shards"], ["key", "keys"], ["laser", "lasers"], ["solid", "solids"]]) {
    for (const [r, s] of chamber.motif[plural] || []) {
      if (sym === 1) { put(r, s, kind); continue; }
      const step = SECTORS / sym;
      for (let k = 0; k < sym; k++) {
        const base = k * step;
        const dest = k % 2 === 0 ? base + s : base + (step - 1 - s);
        put(r, mod(dest, SECTORS), kind);
      }
    }
    for (const [r, s] of (chamber.anchors && chamber.anchors[plural]) || []) put(r, s, kind);
  }
  fieldCache.set(ck, field);
  return field;
}

export function cellKind(chamber, sym, r, s) {
  return replicatedField(chamber, sym).get(cellKey(r, s)) || "empty";
}

// Is the cell blocked for the shard?
export function isBlocked(game, r, s, sym = game.sym, inverted = game.inverted) {
  if (r < 0 || r >= RINGS) return true;
  const ch = game.chamber;
  if (isSeamSector(s, sym, ch)) return false;
  const kind = cellKind(ch, sym, r, s);
  // FIGURE: the shard walks on luminous solid geometry; void is impassable.
  // GROUND (inverted): solid geometry becomes void, and the negative space becomes walkable.
  if (kind === "solid") return inverted;
  if (kind === "laser") return !inverted; // beams burn in figure; inverted beams are doorways
  if (kind === "key" || kind === "shard") return false; // prisms float in either polarity
  return !inverted;
}
export function isSolidGround(game, r, s) {
  // support test: seam cells never support; otherwise blocked cells support
  if (r >= RINGS) return true; // rim
  if (r < 0) return true;
  if (isSeamSector(s, game.sym, game.chamber)) return false;
  return isBlocked(game, r, s);
}

// ---------------------------------------------------------------- game state
export function createGame(chamber) {
  const g = {
    chamber, ring: chamber.start[0], sector: chamber.start[1],
    sym: chamber.startSym || 1, inverted: false, facing: 1, facingDir: "cw",
    keysTotal: countKeys(chamber), keys: 0, keyTaken: false,
    shards: 0, shardTaken: new Set(), moves: 0, folds: 0, inverts: 0, seamCrossings: 0,
    status: "playing", log: [], events: []
  };
  collect(g);
  return g;
}
function countKeys(ch) {
  return ((ch.motif.keys || []).length + ((ch.anchors && ch.anchors.keys) || []).length) > 0 ? 1 : 0;
}
export function startCampaign(id = 1) { return createGame(getChamber(id) || CHAMBERS[0]); }
export function startDaily(date) { return createGame(getDailyChamber(date)); }
export function startEndless(depth = 1, seed = 1337) { return createGame(getEndlessChamber(depth, seed)); }

function settle(g) {
  let guard = 0;
  while (guard++ < RINGS + 1) {
    if (g.ring >= RINGS - 1) return;
    if (isSolidGround(g, g.ring + 1, g.sector)) return;
    g.ring += 1;
    collect(g);
    if (checkPortal(g)) return;
  }
}
function collect(g) {
  const ch = g.chamber;
  const kind = cellKind(ch, g.sym, g.ring, g.sector);
  if (kind === "key" && !g.keyTaken) { g.keyTaken = true; g.keys = 1; g.events.push("key"); }
  if (kind === "shard") {
    const id = cellKey(g.ring, g.sector) + "@" + g.sym;
    if (!g.shardTaken.has(id)) { g.shardTaken.add(id); g.shards += 1; g.events.push("shard"); }
  }
}
function checkPortal(g) {
  const [pr, ps] = g.chamber.portal;
  if (g.ring === pr && mod(g.sector, SECTORS) === ps && (g.keysTotal === 0 || g.keyTaken)) {
    g.status = "won"; g.events.push("portal"); return true;
  }
  return false;
}
export function portalLocked(g) {
  return g.keysTotal > 0 && !g.keyTaken;
}

function crossesSeam(g, from, to, dir) {
  const seams = seamSectors(g.sym, g.chamber);
  if (!seams.length) return false;
  if (dir > 0) return seams.includes(mod(to, SECTORS));
  return seams.includes(mod(from, SECTORS));
}

function tryStep(g, dr, ds) {
  const nr = g.ring + dr;
  const ns = mod(g.sector + ds, SECTORS);
  if (nr < 0 || nr >= RINGS) return false;
  let inv = g.inverted;
  let crossed = false;
  if (ds !== 0 && crossesSeam(g, g.sector, ns, ds)) { inv = !inv; crossed = true; }
  if (isBlocked(g, nr, ns, g.sym, inv)) return false;
  const [pr, ps] = g.chamber.portal;
  if (nr === pr && ns === ps && portalLocked(g)) return false;
  g.ring = nr; g.sector = ns;
  if (crossed) { g.inverted = inv; g.seamCrossings++; g.events.push("seam"); }
  return true;
}

export function applyAction(g, action) {
  if (g.status !== "playing") return false;
  g.events = [];
  const ch = g.chamber;
  let ok = false;
  if (action === "cw" || action === "ccw") {
    const dir = action === "cw" ? 1 : -1;
    g.facing = dir; g.facingDir = action;
    ok = tryStep(g, 0, dir);
    if (ok) collect(g);
  } else if (action === "in") {
    g.facingDir = "in";
    ok = tryStep(g, -1, 0);
    if (ok) collect(g);
  } else if (action === "out") {
    g.facingDir = "out";
    ok = tryStep(g, 1, 0);
    if (ok) collect(g);
  } else if (action === "jump") {
    // Phase leap: stride two open cells along the last facing direction.
    const f = g.facingDir || "cw";
    const d = DIR[f];
    const mr = g.ring + d[0], ms = mod(g.sector + d[1], SECTORS);
    if (mr < 0 || mr >= RINGS) return false;
    const lr = g.ring + 2 * d[0], ls = mod(g.sector + 2 * d[1], SECTORS);
    if (lr < 0 || lr >= RINGS) return false;
    let inv = g.inverted;
    let crossings = 0;
    if (d[1] !== 0 && crossesSeam(g, g.sector, ms, d[1])) { inv = !inv; crossings++; }
    if (isBlocked(g, mr, ms, g.sym, inv)) return false;
    if (d[1] !== 0 && crossesSeam(g, ms, ls, d[1])) { inv = !inv; crossings++; }
    if (isBlocked(g, lr, ls, g.sym, inv)) return false;
    const [pr, ps] = ch.portal;
    if (lr === pr && ls === ps && portalLocked(g)) return false;
    g.ring = lr; g.sector = ls;
    if (crossings % 2 === 1) g.inverted = !g.inverted;
    g.seamCrossings += crossings;
    if (crossings) g.events.push("seam");
    collect(g);
    ok = true;
    g.events.push("jump");
  } else if (typeof action === "string" && action.startsWith("sym")) {
    const n = Number(action.slice(3));
    if (!SYMMETRIES.includes(n) || !(ch.allowedSym || SYMMETRIES).includes(n)) return false;
    if (n === g.sym) return false;
    if (isBlocked(g, g.ring, g.sector, n, g.inverted)) return false;
    g.sym = n; g.folds++; ok = true; g.events.push("fold");
    collect(g);
  } else if (action === "invert") {
    if (!onSeam(g.sector, g.sym, ch)) return false;
    g.inverted = !g.inverted; g.inverts++; ok = true; g.events.push("invert");
    collect(g);
  }
  if (ok) { g.moves++; g.log.push(action); checkPortal(g); }
  return ok;
}

export function stateKey(g) {
  return [g.ring, g.sector, g.sym, g.inverted ? 1 : 0, g.keyTaken ? 1 : 0, g.facing].join(",");
}
export function stateChecksum(g) {
  return hashString(stateKey(g) + "|" + g.moves + "|" + g.shards + "|" + g.status).toString(16);
}

const DIR = { cw: [0, 1], ccw: [0, -1], in: [-1, 0], out: [1, 0] };
const ACTIONS = ["cw", "ccw", "in", "out", "jump", "sym1", "sym2", "sym4", "sym6", "invert"];
export function cloneGame(g) {
  const c = { ...g, log: g.log.slice(), events: [], shardTaken: new Set(g.shardTaken) };
  return c;
}

// BFS solver over the exact engine rules.
export function solveChamber(chamber, { maxNodes = 200000, banned = [] } = {}) {
  const start = createGame(chamber);
  if (start.status === "won") return { solved: true, moves: 0, path: [] };
  const seen = new Set([stateKey(start)]);
  let frontier = [{ g: start, path: [] }];
  let nodes = 0;
  while (frontier.length) {
    const next = [];
    for (const { g, path } of frontier) {
      for (const a of ACTIONS) {
        if (banned.includes(a)) continue;
        const c = cloneGame(g);
        if (!applyAction(c, a)) continue;
        nodes++;
        const k = stateKey(c);
        if (seen.has(k)) continue;
        seen.add(k);
        const p = path.concat(a);
        if (c.status === "won") {
          return {
            solved: true, moves: p.length, path: p, nodes,
            usedSym: p.some((x) => x.startsWith("sym")),
            usedInvert: p.includes("invert"),
            usedSeam: c.seamCrossings > 0,
            folds: c.folds
          };
        }
        next.push({ g: c, path: p });
        if (nodes > maxNodes) return { solved: false, nodes, exhausted: true };
      }
    }
    frontier = next;
  }
  return { solved: false, nodes };
}

export function replay(chamber, path) {
  const g = createGame(chamber);
  for (const a of path) applyAction(g, a);
  return g;
}

export function starsFor(g) {
  if (g.status !== "won") return 0;
  const par = g.chamber.par || 20;
  let s = 1;
  if (g.moves <= Math.ceil(par * 1.5)) s = 2;
  if (g.moves <= par) s = 3;
  return s;
}

export function buildShareCard(g, dateStr) {
  const stars = starsFor(g);
  const glyphs = ["◐", "◑", "◒", "◓"];
  let row = "";
  for (const a of g.log.slice(0, 24)) {
    row += a.startsWith("sym") ? "✦" : a === "invert" ? "▣" : a === "jump" ? "◠" : "·";
  }
  return [
    "KALEIDOSHIFT · DAILY MIRAGE " + (dateStr || g.chamber.date || utcDateKey()),
    "◈".repeat(stars) + "◇".repeat(3 - stars) + "  " + g.moves + " moves (par " + (g.chamber.par || "?") + ")",
    "Folds " + g.folds + " · Inversions " + g.inverts + " · Seam crossings " + g.seamCrossings + " · Shards " + g.shards,
    row || glyphs[0]
  ].join("\n");
}
