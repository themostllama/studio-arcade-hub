// LaserGrid engine — rules-based Akari-style corridor illumination. Zero AI.
// Grid encoding: 0 = open floor, 1 = blank wall, 10+n = wall with clue n (0..4).

export const FLOOR = 0;
export const WALL = 1;

export const CAMPAIGN = [
  { id: 1, name: "Vestibule", size: 6, density: 0.18, clueFrac: 0.85, teaches: "Lamps light a corridor until a wall." },
  { id: 2, name: "North Alcove", size: 6, density: 0.22, clueFrac: 0.75, teaches: "Two lamps that see each other glare." },
  { id: 3, name: "Print Room", size: 6, density: 0.24, clueFrac: 0.68, teaches: "A number is the exact lamp count beside that wall." },
  { id: 4, name: "Sculpture Court", size: 7, density: 0.22, clueFrac: 0.62, teaches: "A zero means no lamp touches that wall." },
  { id: 5, name: "Long Gallery", size: 7, density: 0.25, clueFrac: 0.55, teaches: "Light stops at slate and never turns a corner." },
  { id: 6, name: "Archive Wing", size: 7, density: 0.27, clueFrac: 0.48, teaches: "Unnumbered walls hide their count." },
  { id: 7, name: "Rotunda", size: 8, density: 0.24, clueFrac: 0.42, teaches: "Every open floor must end lit." },
  { id: 8, name: "Night Exhibition", size: 8, density: 0.28, clueFrac: 0.36, teaches: "Fewer numbers, same rules." }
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

export function isWall(v) {
  return v !== FLOOR;
}

export function clueOf(v) {
  return v >= 10 ? v - 10 : null;
}

export function cloneGrid(grid) {
  return grid.map((row) => row.slice());
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function inBounds(grid, r, c) {
  return r >= 0 && c >= 0 && r < grid.length && c < grid[0].length;
}

export function lineOfSight(grid, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return true;
  if (r1 === r2) {
    const a = Math.min(c1, c2);
    const b = Math.max(c1, c2);
    for (let c = a + 1; c < b; c++) if (isWall(grid[r1][c])) return false;
    return true;
  }
  if (c1 === c2) {
    const a = Math.min(r1, r2);
    const b = Math.max(r1, r2);
    for (let r = a + 1; r < b; r++) if (isWall(grid[r][c1])) return false;
    return true;
  }
  return false;
}

export function lampKey(r, c) {
  return r + "," + c;
}

export function normalizeLamps(lamps) {
  if (!Array.isArray(lamps)) return [];
  const out = [];
  const seen = new Set();
  for (const p of lamps) {
    let r, c;
    if (Array.isArray(p)) { r = p[0]; c = p[1]; }
    else if (p && typeof p === "object") { r = p.r; c = p.c; }
    else continue;
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    const k = lampKey(r, c);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([r, c]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out;
}

export function illumination(grid, lamps) {
  const size = grid.length;
  const lit = Array.from({ length: size }, () => Array(size).fill(false));
  const set = new Set();
  for (const [r, c] of normalizeLamps(lamps)) {
    if (!inBounds(grid, r, c) || isWall(grid[r][c])) continue;
    set.add(lampKey(r, c));
    lit[r][c] = true;
    for (const [dr, dc] of DIRS) {
      let rr = r + dr;
      let cc = c + dc;
      while (inBounds(grid, rr, cc) && !isWall(grid[rr][cc])) {
        lit[rr][cc] = true;
        rr += dr;
        cc += dc;
      }
    }
  }
  return { lit, lamps: set };
}

export function glarePairs(grid, lamps) {
  const list = normalizeLamps(lamps).filter(([r, c]) => inBounds(grid, r, c) && !isWall(grid[r][c]));
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [r1, c1] = list[i];
      const [r2, c2] = list[j];
      if (lineOfSight(grid, r1, c1, r2, c2)) pairs.push([list[i], list[j]]);
    }
  }
  return pairs;
}

export function adjacentLampCount(grid, lamps, r, c) {
  const set = new Set(normalizeLamps(lamps).map(([rr, cc]) => lampKey(rr, cc)));
  let n = 0;
  for (const [dr, dc] of DIRS) {
    const rr = r + dr;
    const cc = c + dc;
    if (inBounds(grid, rr, cc) && set.has(lampKey(rr, cc))) n++;
  }
  return n;
}

export function evaluate(grid, lamps) {
  const clean = normalizeLamps(lamps);
  const illegal = [];
  for (const [r, c] of clean) {
    if (!inBounds(grid, r, c) || isWall(grid[r][c])) illegal.push([r, c]);
  }
  const { lit } = illumination(grid, clean);
  const glare = glarePairs(grid, clean);
  const glareCells = new Set();
  for (const [a, b] of glare) {
    glareCells.add(lampKey(a[0], a[1]));
    glareCells.add(lampKey(b[0], b[1]));
  }
  let open = 0;
  let litOpen = 0;
  const dark = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (isWall(grid[r][c])) continue;
      open++;
      if (lit[r][c]) litOpen++;
      else dark.push([r, c]);
    }
  }
  const badClues = [];
  let clues = 0;
  let cluesOk = 0;
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const clue = clueOf(grid[r][c]);
      if (clue === null) continue;
      clues++;
      const n = adjacentLampCount(grid, clean, r, c);
      if (n === clue) cluesOk++;
      else badClues.push({ r, c, clue, count: n });
    }
  }
  const solved = illegal.length === 0 && dark.length === 0 && glare.length === 0 && badClues.length === 0 && open > 0;
  return {
    solved,
    open,
    litOpen,
    dark,
    glare,
    glareCells: [...glareCells],
    badClues,
    clues,
    cluesOk,
    illegal,
    lamps: clean.length,
    lit
  };
}

function openCells(grid) {
  const cells = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) if (!isWall(grid[r][c])) cells.push([r, c]);
  }
  return cells;
}

function wallCells(grid) {
  const cells = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) if (isWall(grid[r][c])) cells.push([r, c]);
  }
  return cells;
}

// Place a lamp on any still-dark open cell. A dark cell is not seen by any lamp,
// so the new lamp cannot glare. This constructs a valid covering for any wall layout.
export function constructSolution(grid, rng) {
  const lamps = [];
  const order = shuffle(openCells(grid), rng);
  for (const [r, c] of order) {
    const { lit } = illumination(grid, lamps);
    if (!lit[r][c]) lamps.push([r, c]);
  }
  return normalizeLamps(lamps);
}

function placeWalls(size, density, rng) {
  const grid = Array.from({ length: size }, () => Array(size).fill(FLOOR));
  const target = Math.max(3, Math.round(size * size * density));
  const coords = [];
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) coords.push([r, c]);
  const order = shuffle(coords, rng);
  let placed = 0;
  for (const [r, c] of order) {
    if (placed >= target) break;
    grid[r][c] = WALL;
    placed++;
  }
  // Keep a healthy amount of open floor.
  const open = openCells(grid).length;
  if (open < Math.ceil(size * size * 0.55)) {
    const walls = shuffle(wallCells(grid), rng);
    let i = 0;
    while (openCells(grid).length < Math.ceil(size * size * 0.55) && i < walls.length) {
      const [r, c] = walls[i++];
      grid[r][c] = FLOOR;
    }
  }
  if (wallCells(grid).length < 2) {
    grid[0][0] = WALL;
    grid[size - 1][size - 1] = WALL;
  }
  return grid;
}

function stampClues(grid, lamps, clueFrac, rng) {
  const walls = wallCells(grid);
  const scored = walls.map(([r, c]) => ({ r, c, n: adjacentLampCount(grid, lamps, r, c) }));
  const order = shuffle(scored, rng);
  // Prefer a mix: keep informative clues, but honor the fraction.
  const want = Math.max(1, Math.min(order.length, Math.round(order.length * clueFrac)));
  const chosen = order.slice(0, want);
  for (const w of chosen) grid[w.r][w.c] = 10 + w.n;
  return chosen.length;
}

export function generateGallery({ seed, size, density, clueFrac, id = null, name = "", mode = "campaign", teaches = "" }) {
  const rng = mulberry32(hashString(String(seed)));
  let grid = null;
  let lamps = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const local = mulberry32(hashString(String(seed) + "#" + attempt));
    grid = placeWalls(size, density, local);
    lamps = constructSolution(grid, local);
    if (lamps.length >= 2 && openCells(grid).length >= size) break;
  }
  const clueCount = stampClues(grid, lamps, clueFrac, rng);
  const verdict = evaluate(grid, lamps);
  if (!verdict.solved) {
    throw new Error("Generator produced an unsolved gallery for seed " + seed);
  }
  const par = lamps.length;
  return {
    key: mode + ":" + (id ?? seed),
    id,
    name,
    mode,
    teaches,
    seed: String(seed),
    size,
    grid,
    solution: lamps,
    par,
    clueCount,
    walls: wallCells(grid).length,
    open: openCells(grid).length
  };
}

export function getCampaignGallery(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const g = generateGallery({
    seed: "lasergrid-campaign-" + spec.id,
    size: spec.size,
    density: spec.density,
    clueFrac: spec.clueFrac,
    id: spec.id,
    name: spec.name,
    mode: "campaign",
    teaches: spec.teaches
  });
  g.key = "campaign:" + spec.id;
  return g;
}

export function getDailyGallery(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const g = generateGallery({
    seed: "lasergrid-daily::" + date,
    size: 7,
    density: 0.24,
    clueFrac: 0.52,
    id: null,
    name: "Daily Exhibition",
    mode: "daily",
    teaches: "One UTC exhibition. Light every floor without glare."
  });
  g.date = date;
  g.key = "daily:" + date;
  return g;
}

export function getEndlessGallery(round = 1, seed = "wing") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const size = r < 4 ? 6 : r < 9 ? 7 : 8;
  const density = Math.min(0.3, 0.18 + r * 0.008);
  const clueFrac = Math.max(0.32, 0.8 - r * 0.03);
  const cleanSeed = String(seed || "wing").slice(0, 40);
  const g = generateGallery({
    seed: "lasergrid-endless::" + cleanSeed + "::" + r,
    size,
    density,
    clueFrac,
    id: r,
    name: "Wing " + String(r).padStart(2, "0"),
    mode: "endless",
    teaches: "Each cleared wing opens a larger gallery."
  });
  g.round = r;
  g.seed = cleanSeed;
  g.key = "endless:" + cleanSeed + ":" + r;
  return g;
}

export function scoreRun(puzzle, lampCount, hints = 0, timeMs = 0) {
  const par = puzzle.par;
  const extra = Math.max(0, lampCount - par);
  let stars = 1;
  if (extra <= 2) stars = 2;
  if (extra === 0 && hints === 0) stars = 3;
  const score = Math.max(100, 1200 - extra * 60 - hints * 90 - Math.min(300, Math.floor(timeMs / 1000)));
  return { stars, score, par, lamps: lampCount, hints };
}

export function buildDailyShareCard(dateStr, puzzle, lampCount, stars = 3, streak = 0) {
  const starStr = "★".repeat(Math.max(0, Math.min(3, stars))) + "☆".repeat(Math.max(0, 3 - Math.max(0, Math.min(3, stars))));
  const lines = [
    "LASERGRID DAILY EXHIBITION " + dateStr,
    starStr + " | LAMPS " + lampCount + "/" + puzzle.par + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    "Gallery lit · no glare"
  ];
  return lines.join("\n");
}
