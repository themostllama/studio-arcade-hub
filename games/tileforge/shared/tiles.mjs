// TileForge — rules-based generative architectural polyomino packing (zero AI).
// Isomorphic: runs in Node (server, tests) and the browser (served at /shared/tiles.mjs).
//
// Reverse-partition generator:
//   1. Carve an architectural floorplan silhouette out of an N×N grid (N = 6..8)
//      by cutting courtyards, light wells, entry notches, chamfered corners and
//      service shafts — always keeping the silhouette 4-connected.
//   2. Reverse-partition the silhouette into exact non-overlapping tetromino and
//      pentomino slabs with deterministic backtracking (seeded PRNG, zero AI).
//   3. The partition IS the verified solution, so every shipped floorplan is
//      solvable by construction; verifyFloorplan() re-proves it independently.

export const GAME_ID = "tileforge";

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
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

// ---------------------------------------------------------------- polyominoes

const TETROMINOES = {
  I4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  O4: [[0, 0], [1, 0], [0, 1], [1, 1]],
  T4: [[0, 0], [1, 0], [2, 0], [1, 1]],
  L4: [[0, 0], [0, 1], [0, 2], [1, 2]],
  S4: [[1, 0], [2, 0], [0, 1], [1, 1]]
};

const PENTOMINOES = {
  F5: [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]],
  I5: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
  L5: [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3]],
  N5: [[1, 0], [1, 1], [0, 1], [0, 2], [0, 3]],
  P5: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]],
  T5: [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]],
  U5: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
  V5: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  W5: [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]],
  X5: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
  Y5: [[1, 0], [0, 1], [1, 1], [1, 2], [1, 3]],
  Z5: [[0, 0], [1, 0], [1, 1], [1, 2], [2, 2]]
};

export const SHAPES = { ...TETROMINOES, ...PENTOMINOES };

export function normalize(cells) {
  let minX = Infinity;
  let minY = Infinity;
  for (const [x, y] of cells) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  return cells
    .map(([x, y]) => [x - minX, y - minY])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function shapeKey(cells) {
  return normalize(cells).map(([x, y]) => x + "," + y).join(";");
}

function rotateCW(cells) {
  return cells.map(([x, y]) => [-y, x]);
}
function mirrorX(cells) {
  return cells.map(([x, y]) => [-x, y]);
}

/** Apply rot quarter-turns clockwise, then optional mirror. */
export function orient(cells, rot = 0, flip = false) {
  let c = cells.map(([x, y]) => [x, y]);
  if (flip) c = mirrorX(c);
  const r = ((rot % 4) + 4) % 4;
  for (let i = 0; i < r; i++) c = rotateCW(c);
  return normalize(c);
}

const ORIENT_CACHE = new Map();
/** All distinct orientations (rotations + reflections) of a shape. */
export function orientationsOf(shapeId) {
  if (ORIENT_CACHE.has(shapeId)) return ORIENT_CACHE.get(shapeId);
  const base = SHAPES[shapeId];
  const seen = new Map();
  for (const flip of [false, true]) {
    for (let rot = 0; rot < 4; rot++) {
      const cells = orient(base, rot, flip);
      const key = shapeKey(cells);
      if (!seen.has(key)) seen.set(key, { rot, flip, cells, key });
    }
  }
  const list = [...seen.values()];
  ORIENT_CACHE.set(shapeId, list);
  return list;
}

export function bounds(cells) {
  let w = 0;
  let h = 0;
  for (const [x, y] of cells) {
    if (x + 1 > w) w = x + 1;
    if (y + 1 > h) h = y + 1;
  }
  return { w, h };
}

// ---------------------------------------------------------------- silhouettes

const key = (x, y) => x + "," + y;

function neighbors4(x, y) {
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
}

export function isConnected(cellSet) {
  if (cellSet.size === 0) return false;
  const start = cellSet.values().next().value;
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const k = stack.pop();
    const [x, y] = k.split(",").map(Number);
    for (const [nx, ny] of neighbors4(x, y)) {
      const nk = key(nx, ny);
      if (cellSet.has(nk) && !seen.has(nk)) {
        seen.add(nk);
        stack.push(nk);
      }
    }
  }
  return seen.size === cellSet.size;
}

export const STYLES = [
  "courtyard",
  "lightwells",
  "entry-notch",
  "chamfered",
  "wing-cut",
  "cross-hall",
  "cloister",
  "stepped"
];

function rect(x0, y0, w, h) {
  const out = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push([x, y]);
  return out;
}

/** Candidate cut sets for a style. Each candidate is a list of cells to remove. */
function cutCandidates(style, n, rng) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const cands = [];
  const mid = Math.floor(n / 2);
  switch (style) {
    case "courtyard": {
      for (const s of n >= 8 ? [3, 2] : [2]) {
        const o = Math.floor((n - s) / 2);
        cands.push(rect(o, o, s, s));
        if (n - s - o > 1) cands.push(rect(o + 1, o, s, s));
      }
      break;
    }
    case "lightwells": {
      const spots = [[1, 1], [n - 2, 1], [1, n - 2], [n - 2, n - 2]];
      const order = spots.slice().sort(() => rng() - 0.5);
      cands.push([order[0], order[3]]);
      cands.push([order[1], order[2]]);
      cands.push([order[0], order[1], order[2], order[3]]);
      break;
    }
    case "entry-notch": {
      const w = pick([2, 1]);
      const x0 = Math.floor((n - w) / 2);
      cands.push(rect(x0, n - 2, w, 2));
      cands.push(rect(x0, 0, w, 2));
      cands.push([...rect(x0, n - 1, w, 1), ...rect(0, 0, 1, 1)]);
      break;
    }
    case "chamfered": {
      cands.push([[0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1]]);
      cands.push([[0, 0], [1, 0], [0, 1], [n - 1, n - 1], [n - 2, n - 1], [n - 1, n - 2]]);
      cands.push([[n - 1, 0], [n - 2, 0], [n - 1, 1], [0, n - 1], [1, n - 1], [0, n - 2]]);
      break;
    }
    case "wing-cut": {
      const w = pick([2, 3]);
      const h = pick([2, 3]);
      cands.push(rect(n - w, 0, w, h));
      cands.push(rect(0, 0, w, h));
      cands.push(rect(n - w, n - h, w, h));
      cands.push(rect(0, n - h, w, h));
      break;
    }
    case "cross-hall": {
      const k = n >= 7 ? 2 : 1;
      cands.push([...rect(0, 0, k, k), ...rect(n - k, 0, k, k), ...rect(0, n - k, k, k), ...rect(n - k, n - k, k, k)]);
      break;
    }
    case "cloister": {
      // U-shaped court open to the south facade
      const w = n >= 7 ? 3 : 2;
      const x0 = Math.floor((n - w) / 2);
      cands.push(rect(x0, n - 3, w, 3));
      cands.push(rect(x0, 0, w, 3));
      cands.push(rect(x0, n - 2, w, 2));
      break;
    }
    case "stepped": {
      cands.push([[n - 1, 0], [n - 2, 0], [n - 1, 1], [0, n - 1]]);
      cands.push([[0, 0], [1, 0], [0, 1], [n - 1, n - 1], [n - 1, n - 2]]);
      cands.push([[n - 1, 0], [n - 1, 1], [n - 2, 0], [n - 3, 0], [0, n - 1], [1, n - 1]]);
      break;
    }
    default:
      cands.push([]);
  }
  return cands;
}

function carveSilhouette(style, n, rng, allowFlips) {
  const full = new Set();
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) full.add(key(x, y));
  const cands = cutCandidates(style, n, rng);
  // Deterministic candidate order starting at a seeded offset.
  const off = Math.floor(rng() * cands.length);
  const ordered = cands.map((_, i) => cands[(i + off) % cands.length]);
  ordered.push([]); // plain slab fallback keeps generation total
  for (const cut of ordered) {
    const s = new Set(full);
    for (const [x, y] of cut) s.delete(key(x, y));
    if (s.size >= 12 && isConnected(s)) return { cells: s, cut: cut.filter(([x, y]) => x >= 0 && y >= 0 && x < n && y < n) };
  }
  void allowFlips;
  return { cells: full, cut: [] };
}

// ---------------------------------------------------------------- partitioner

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Reverse-partition a silhouette into tetromino/pentomino slabs.
 * Returns [{ shape, cells:[[x,y]...] }] or null.
 */
export function reversePartition(cellSet, rng, { pentoBias = 0.5, nodeBudget = 60000 } = {}) {
  const remaining = new Set(cellSet);
  const placed = [];
  let nodes = 0;
  const shapeIds = Object.keys(SHAPES);

  // Precompute oriented placements per shape.
  const oriented = shapeIds.map((id) => ({ id, size: SHAPES[id].length, orients: orientationsOf(id) }));

  function firstFree() {
    let best = null;
    for (const k of remaining) {
      if (best === null) { best = k; continue; }
      const [x, y] = k.split(",").map(Number);
      const [bx, by] = best.split(",").map(Number);
      if (y < by || (y === by && x < bx)) best = k;
    }
    return best;
  }

  function componentsOk() {
    // prune: every connected component of remaining must have size that is a
    // non-negative combination of 4 and 5 (i.e. not in {1,2,3,6,7,11}).
    const seen = new Set();
    for (const start of remaining) {
      if (seen.has(start)) continue;
      let size = 0;
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const k = stack.pop();
        size++;
        const [x, y] = k.split(",").map(Number);
        for (const [nx, ny] of neighbors4(x, y)) {
          const nk = key(nx, ny);
          if (remaining.has(nk) && !seen.has(nk)) {
            seen.add(nk);
            stack.push(nk);
          }
        }
      }
      if (size < 4 || size === 6 || size === 7 || size === 11) return false;
    }
    return true;
  }

  function search() {
    if (remaining.size === 0) return true;
    if (++nodes > nodeBudget) return false;
    const anchor = firstFree();
    const [ax, ay] = anchor.split(",").map(Number);
    const options = [];
    for (const sh of shuffle(oriented, rng)) {
      const weight = sh.size === 5 ? pentoBias : 1 - pentoBias;
      for (const o of sh.orients) {
        // place so that some cell of the orientation lands on the anchor
        for (const [cx, cy] of o.cells) {
          const ox = ax - cx;
          const oy = ay - cy;
          let ok = true;
          const abs = [];
          for (const [px, py] of o.cells) {
            const X = px + ox;
            const Y = py + oy;
            if (!remaining.has(key(X, Y))) { ok = false; break; }
            abs.push([X, Y]);
          }
          if (ok) options.push({ shape: sh.id, rot: o.rot, flip: o.flip, cells: abs, weight: weight + rng() * 0.35 });
        }
      }
    }
    options.sort((a, b) => b.weight - a.weight);
    for (const opt of options) {
      for (const [x, y] of opt.cells) remaining.delete(key(x, y));
      placed.push(opt);
      if (componentsOk() && search()) return true;
      placed.pop();
      for (const [x, y] of opt.cells) remaining.add(key(x, y));
      if (nodes > nodeBudget) return false;
    }
    return false;
  }

  return search() ? placed.map((p) => ({ shape: p.shape, rot: p.rot, flip: p.flip, cells: normalize(p.cells) , abs: p.cells })) : null;
}

// ---------------------------------------------------------------- floorplans

export const CAMPAIGN = [
  { id: 1, name: "Vestibule Study", size: 6, style: "entry-notch", seed: "tf-campaign-01", brief: "A compact entry hall. Drag slabs from the tray; tap a slab to select it." },
  { id: 2, name: "Atrium House", size: 6, style: "courtyard", seed: "tf-campaign-02", brief: "Tile around the open atrium. Rotate with R, mirror with F." },
  { id: 3, name: "L-Wing Studio", size: 7, style: "wing-cut", seed: "tf-campaign-03", brief: "An L-shaped studio wing. Every slab is a tetromino or pentomino." },
  { id: 4, name: "Twin Light Wells", size: 7, style: "lightwells", seed: "tf-campaign-04", brief: "Light wells punch through the slab. Pack tight around them." },
  { id: 5, name: "South Cloister", size: 7, style: "cloister", seed: "tf-campaign-05", brief: "A U-plan cloister open to the south facade." },
  { id: 6, name: "Chamfered Pavilion", size: 8, style: "chamfered", seed: "tf-campaign-06", brief: "Clipped corners demand mirrored slabs." },
  { id: 7, name: "Cruciform Hall", size: 8, style: "cross-hall", seed: "tf-campaign-07", brief: "A cross-plan gallery hall with four corner courts." },
  { id: 8, name: "Grand Terrace", size: 8, style: "stepped", seed: "tf-campaign-08", brief: "The stepped grand terrace. The master mosaic." }
];

const SLAB_FINISHES = ["travertine", "sienna", "teal", "brass", "limestone", "umber"];

function buildFloorplan({ id, name, size, style, seed, brief, mode, extra = {} }) {
  const baseSeed = hashString(seed + "|" + style + "|" + size);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32((baseSeed + attempt * 0x9e3779b9) >>> 0);
    const useStyle = attempt < 30 ? style : STYLES[(STYLES.indexOf(style) + attempt) % STYLES.length];
    const { cells, cut } = carveSilhouette(useStyle, size, rng, true);
    const pentoBias = 0.35 + rng() * 0.4;
    const parts = reversePartition(cells, rng, { pentoBias });
    if (!parts) continue;
    const silhouette = [...cells].map((k) => k.split(",").map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const solution = parts.map((p, i) => ({
      pieceId: "P" + (i + 1),
      shape: p.shape,
      cells: p.abs.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0])
    }));
    // Tray: scramble orientation and order deterministically.
    const trayRng = mulberry32((baseSeed ^ 0x5bd1e995 ^ attempt) >>> 0);
    const pieces = solution.map((s, i) => {
      const trayRot = Math.floor(trayRng() * 4);
      const trayFlip = trayRng() < 0.5;
      return {
        id: s.pieceId,
        shape: s.shape,
        size: SHAPES[s.shape].length,
        cells: orient(SHAPES[s.shape], trayRot, trayFlip),
        trayRot,
        trayFlip,
        finish: SLAB_FINISHES[(i + Math.floor(trayRng() * 6)) % SLAB_FINISHES.length]
      };
    });
    const order = shuffle(pieces.map((_, i) => i), trayRng);
    const tray = order.map((i) => pieces[i]);
    const pieceCount = tray.length;
    const parTimeSec = 20 + pieceCount * 14 + (size - 6) * 10;
    const parMoves = pieceCount;
    return {
      id,
      name,
      brief: brief || "",
      mode,
      size,
      style: useStyle,
      seed,
      attempt,
      silhouette,
      voids: cut,
      area: silhouette.length,
      pieces: tray,
      pieceCount,
      solution,
      parTimeSec,
      parMoves,
      ...extra
    };
  }
  throw new Error("TileForge generator failed for seed " + seed);
}

export function getCampaignFloorplan(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return buildFloorplan({ ...spec, mode: "campaign" });
}

export function getDailyFloorplan(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const h = hashString("tileforge-daily|" + date);
  const size = 6 + (h % 3);
  const style = STYLES[(h >>> 4) % STYLES.length];
  return buildFloorplan({
    id: "daily-" + date,
    name: "Daily Mosaic",
    size,
    style,
    seed: "daily|" + date,
    brief: "One UTC-seeded floorplan per day. Finish it and mint a share card.",
    mode: "daily",
    extra: { date }
  });
}

export function getEndlessFloorplan(round, seed = "blueprint") {
  const r = Math.max(1, Math.min(999, Math.floor(Number(round) || 1)));
  const s = String(seed || "blueprint").slice(0, 40);
  const h = hashString("tileforge-endless|" + s + "|" + r);
  const size = r <= 2 ? 6 : r <= 5 ? 7 : 8;
  const style = STYLES[(h >>> 3) % STYLES.length];
  return buildFloorplan({
    id: "endless-" + r,
    name: "Blueprint " + String(r).padStart(2, "0"),
    size,
    style,
    seed: "endless|" + s + "|" + r,
    brief: "Endless blueprints escalate from 6×6 studies to 8×8 terraces.",
    mode: "endless",
    extra: { round: r, runSeed: s }
  });
}

// ---------------------------------------------------------------- rules

export function silhouetteSet(fp) {
  return new Set(fp.silhouette.map(([x, y]) => key(x, y)));
}

/**
 * placements: [{ pieceId, cells: [[x,y],...] }] — absolute board cells.
 * A placement is legal when its cells form exactly an orientation of the
 * piece's shape, lie inside the silhouette and do not overlap other pieces.
 */
export function evaluatePlacements(fp, placements) {
  const sil = silhouetteSet(fp);
  const byId = new Map(fp.pieces.map((p) => [p.id, p]));
  const occupied = new Map();
  const errors = [];
  const seenPieces = new Set();
  for (const pl of placements || []) {
    const piece = byId.get(pl.pieceId);
    if (!piece) { errors.push("unknown piece " + pl.pieceId); continue; }
    if (seenPieces.has(pl.pieceId)) { errors.push("duplicate piece " + pl.pieceId); continue; }
    seenPieces.add(pl.pieceId);
    const cells = Array.isArray(pl.cells) ? pl.cells : [];
    if (cells.length !== piece.size) { errors.push("piece " + pl.pieceId + " cell count"); continue; }
    const validOrient = orientationsOf(piece.shape).some((o) => o.key === shapeKey(cells));
    if (!validOrient) { errors.push("piece " + pl.pieceId + " is not an orientation of " + piece.shape); continue; }
    for (const c of cells) {
      const k = key(Number(c[0]), Number(c[1]));
      if (!sil.has(k)) { errors.push("piece " + pl.pieceId + " outside silhouette"); continue; }
      if (occupied.has(k)) { errors.push("overlap at " + k); continue; }
      occupied.set(k, pl.pieceId);
    }
  }
  const covered = occupied.size;
  const solved = errors.length === 0 && covered === sil.size && seenPieces.size === fp.pieces.length;
  return { solved, covered, total: sil.size, placed: seenPieces.size, errors, occupied };
}

export function solutionPlacements(fp) {
  return fp.solution.map((s) => ({ pieceId: s.pieceId, cells: s.cells.map(([x, y]) => [x, y]) }));
}

export function scoreFloorplan(fp, { timeMs = 0, moves = 0, hints = 0, mistakes = 0 } = {}) {
  const timeSec = Math.max(0, Math.round(timeMs / 1000));
  const par = fp.parTimeSec;
  let stars = 1;
  if (timeSec <= Math.round(par * 1.8) && hints <= 1) stars = 2;
  if (timeSec <= par && hints === 0 && moves <= fp.parMoves + 2) stars = 3;
  const timeBonus = Math.max(0, par - timeSec) * 8;
  const movePenalty = Math.max(0, moves - fp.parMoves) * 15;
  const score = Math.max(100, 500 + fp.area * 20 + timeBonus - movePenalty - hints * 120 - mistakes * 10) * stars / 2 | 0;
  return { stars, score, timeSec, parTimeSec: par, parMoves: fp.parMoves, moves, hints, mistakes };
}

const SHARE_GLYPHS = ["▨", "▩", "▦", "▧", "▤", "▥"];

export function buildShareCard(fp, scoring, streak = 0) {
  const owner = new Map();
  fp.solution.forEach((s, i) => { for (const [x, y] of s.cells) owner.set(key(x, y), i); });
  const sil = silhouetteSet(fp);
  const rows = [];
  for (let y = 0; y < fp.size; y++) {
    let row = "";
    for (let x = 0; x < fp.size; x++) {
      const k = key(x, y);
      row += sil.has(k) ? SHARE_GLYPHS[owner.get(k) % SHARE_GLYPHS.length] : "·";
    }
    rows.push(row);
  }
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const mm = String(Math.floor(scoring.timeSec / 60)).padStart(2, "0");
  const ss = String(scoring.timeSec % 60).padStart(2, "0");
  const pm = String(Math.floor(fp.parTimeSec / 60)).padStart(2, "0");
  const ps = String(fp.parTimeSec % 60).padStart(2, "0");
  const title = fp.mode === "daily" ? "TILEFORGE Daily Mosaic " + fp.date : "TILEFORGE " + fp.name;
  const lines = [title, stars + " | " + mm + ":" + ss + " / PAR " + pm + ":" + ps + " | " + fp.pieceCount + " slabs", ...rows];
  if (streak > 0) lines.push("STREAK " + streak + "d");
  lines.push("#TileForge");
  return lines.join("\n");
}

/** Independent proof that the stored solution exactly tiles the silhouette. */
export function verifyFloorplan(fp) {
  if (!fp || !Array.isArray(fp.silhouette) || fp.silhouette.length === 0) return { ok: false, reason: "empty" };
  if (fp.size < 6 || fp.size > 8) return { ok: false, reason: "size " + fp.size };
  const sil = silhouetteSet(fp);
  if (!isConnected(sil)) return { ok: false, reason: "silhouette disconnected" };
  const ids = new Set(fp.pieces.map((p) => p.id));
  if (ids.size !== fp.solution.length) return { ok: false, reason: "piece/solution mismatch" };
  for (const s of fp.solution) {
    const piece = fp.pieces.find((p) => p.id === s.pieceId);
    if (!piece || piece.shape !== s.shape) return { ok: false, reason: "shape mismatch" };
    if (s.cells.length !== 4 && s.cells.length !== 5) return { ok: false, reason: "slab size" };
  }
  const ev = evaluatePlacements(fp, solutionPlacements(fp));
  if (!ev.solved) return { ok: false, reason: ev.errors.join("; ") || "coverage " + ev.covered + "/" + ev.total };
  // piece area must equal silhouette area
  const area = fp.pieces.reduce((a, p) => a + p.size, 0);
  if (area !== sil.size) return { ok: false, reason: "area mismatch" };
  return { ok: true, area: sil.size, pieces: fp.pieces.length };
}
