// ColorSplit core — rules-based generative CMYK ink-droplet splitter & mixer routing puzzle.
// Zero AI. A solved directed ink network is built from Cyan / Magenta / Yellow nozzles through
// rotating straights, elbows, splitters and mixers into print swatches; the exact swatch colors
// (C, M, Y, R, G, B, K) are computed by simulating subtractive ink flow; then tile orientations
// are scrambled. Restoring the constructed orientations is always a solution, so every board is solvable.
// Isomorphic: runs in Node (server verification) and the browser (via /shared/ink.mjs).

export const DIRS = ["N", "E", "S", "W"];
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

export const INK = { C: 1, M: 2, Y: 4 };
export const COLOR_INFO = {
  0: { code: "-", name: "Unprinted", hex: "#e6dfd0" },
  1: { code: "C", name: "Cyan", hex: "#00a8e8" },
  2: { code: "M", name: "Magenta", hex: "#e6007e" },
  3: { code: "B", name: "Blue", hex: "#2b3f9e" },
  4: { code: "Y", name: "Yellow", hex: "#ffd100" },
  5: { code: "G", name: "Green", hex: "#1f9a55" },
  6: { code: "R", name: "Red", hex: "#ef4b2a" },
  7: { code: "K", name: "Black", hex: "#141414" }
};

export const ROTATABLE = new Set(["straight", "elbow", "elbowL", "splitter", "mixer"]);

// Base (rot 0) ports. Rotation r turns every port clockwise by r.
const BASE = {
  nozzle: { inputs: [], outputs: [1] },
  straight: { inputs: [3], outputs: [1] },
  elbow: { inputs: [3], outputs: [2] },
  elbowL: { inputs: [3], outputs: [0] },
  splitter: { inputs: [3], outputs: [0, 2] },
  mixer: { inputs: [0, 2], outputs: [1] },
  swatch: { inputs: [3], outputs: [] }
};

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

const dirIndex = (d) => (typeof d === "number" ? d : DIRS.indexOf(d));

export function portsOf(tile) {
  const base = BASE[tile.kind];
  if (!base) return { inputs: [], outputs: [] };
  const r = tile.rot & 3;
  return {
    inputs: base.inputs.map((d) => (d + r) % 4),
    outputs: base.outputs.map((d) => (d + r) % 4)
  };
}

// Find the rotation that realises the requested flow for a tile.
export function orient(kind, spec) {
  for (let r = 0; r < 4; r++) {
    const p = portsOf({ kind, rot: r });
    if (kind === "nozzle") {
      if (p.outputs[0] === dirIndex(spec.out)) return r;
    } else if (kind === "swatch") {
      if (p.inputs[0] === dirIndex(spec.in)) return r;
    } else if (kind === "splitter") {
      if (p.inputs[0] === dirIndex(spec.in)) return r;
    } else if (kind === "mixer") {
      if (p.outputs[0] === dirIndex(spec.out)) return r;
    } else {
      if (p.inputs[0] === dirIndex(spec.in) && p.outputs[0] === dirIndex(spec.out)) return r;
    }
  }
  throw new Error("No orientation for " + kind + " " + JSON.stringify(spec));
}

export function cloneTiles(tiles) {
  return tiles.map((t) => ({ ...t }));
}

export function key(x, y) {
  return x + "," + y;
}

// Simulate subtractive ink flow. Returns per-tile received masks, swatch results.
export function simulate(board, tiles = board.tiles) {
  const map = new Map();
  for (const t of tiles) map.set(key(t.x, t.y), t);
  const recv = new Map();
  for (const t of tiles) recv.set(key(t.x, t.y), 0);
  const outMask = (t) => {
    const k = key(t.x, t.y);
    if (t.kind === "nozzle") return INK[t.ink] || 0;
    if (t.kind === "swatch" || t.kind === "blank") return 0;
    return recv.get(k);
  };
  for (let iter = 0; iter < tiles.length * 4 + 8; iter++) {
    let changed = false;
    for (const t of tiles) {
      const p = portsOf(t);
      const mask = outMask(t);
      if (!mask) continue;
      for (const d of p.outputs) {
        const nx = t.x + DX[d];
        const ny = t.y + DY[d];
        const n = map.get(key(nx, ny));
        if (!n) continue;
        const np = portsOf(n);
        if (!np.inputs.includes((d + 2) % 4)) continue; // misrouted droplet spills
        const nk = key(nx, ny);
        const before = recv.get(nk);
        const after = before | mask;
        if (after !== before) {
          recv.set(nk, after);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  const swatches = tiles
    .filter((t) => t.kind === "swatch")
    .map((t) => {
      const got = recv.get(key(t.x, t.y));
      return { x: t.x, y: t.y, target: t.target, got, match: got === t.target && got !== 0 };
    });
  const matched = swatches.filter((s) => s.match).length;
  return { recv, swatches, matched, total: swatches.length, solved: swatches.length > 0 && matched === swatches.length };
}

export function isSolved(board, tiles = board.tiles) {
  return simulate(board, tiles).solved;
}

// clicks = [{x, y}] each rotates that tile 90 degrees clockwise.
export function applyClicks(board, tiles, clicks) {
  const out = cloneTiles(tiles);
  for (const c of clicks) {
    const t = out.find((q) => q.x === c.x && q.y === c.y);
    if (!t || !ROTATABLE.has(t.kind)) throw new Error("Click on non-rotatable tile");
    t.rot = (t.rot + 1) & 3;
  }
  return out;
}

export function solutionClicks(board, tiles = board.tiles) {
  const clicks = [];
  for (const t of tiles) {
    if (!ROTATABLE.has(t.kind)) continue;
    const need = (t.sol - t.rot + 4) % 4;
    for (let i = 0; i < need; i++) clicks.push({ x: t.x, y: t.y });
  }
  return clicks;
}

// ---------------------------------------------------------------------------
// Solved network templates. Each entry: [kind, x, y, spec, ink?]
// ---------------------------------------------------------------------------
const TEMPLATES = [
  {
    name: "First Pull", w: 5, h: 3, teaches: "Rotate channels to carry cyan to its swatch",
    tiles: [
      ["nozzle", 0, 1, { out: "E" }, "C"],
      ["straight", 1, 1, { in: "W", out: "E" }],
      ["straight", 2, 1, { in: "W", out: "E" }],
      ["straight", 3, 1, { in: "W", out: "E" }],
      ["swatch", 4, 1, { in: "W" }]
    ]
  },
  {
    name: "Dogleg Proof", w: 4, h: 4, teaches: "Elbows turn the droplet around corners",
    tiles: [
      ["nozzle", 0, 0, { out: "E" }, "M"],
      ["straight", 1, 0, { in: "W", out: "E" }],
      ["elbow", 2, 0, { in: "W", out: "S" }],
      ["straight", 2, 1, { in: "N", out: "S" }],
      ["elbowL", 2, 2, { in: "N", out: "E" }],
      ["elbow", 3, 2, { in: "W", out: "S" }],
      ["swatch", 3, 3, { in: "N" }]
    ]
  },
  {
    name: "Split Fountain", w: 5, h: 5, teaches: "A splitter duplicates one ink into two runs",
    tiles: [
      ["nozzle", 0, 2, { out: "E" }, "Y"],
      ["straight", 1, 2, { in: "W", out: "E" }],
      ["splitter", 2, 2, { in: "W" }],
      ["straight", 2, 1, { in: "S", out: "N" }],
      ["elbow", 2, 0, { in: "S", out: "E" }],
      ["straight", 3, 0, { in: "W", out: "E" }],
      ["swatch", 4, 0, { in: "W" }],
      ["straight", 2, 3, { in: "N", out: "S" }],
      ["elbowL", 2, 4, { in: "N", out: "E" }],
      ["straight", 3, 4, { in: "W", out: "E" }],
      ["swatch", 4, 4, { in: "W" }]
    ]
  },
  {
    name: "Green Overprint", w: 5, h: 4, teaches: "A mixer overprints cyan and yellow into green",
    tiles: [
      ["nozzle", 0, 0, { out: "E" }, "C"],
      ["straight", 1, 0, { in: "W", out: "E" }],
      ["elbow", 2, 0, { in: "W", out: "S" }],
      ["straight", 2, 1, { in: "N", out: "S" }],
      ["mixer", 2, 2, { out: "E" }],
      ["straight", 3, 2, { in: "W", out: "E" }],
      ["swatch", 4, 2, { in: "W" }],
      ["nozzle", 0, 3, { out: "E" }, "Y"],
      ["straight", 1, 3, { in: "W", out: "E" }],
      ["elbowL", 2, 3, { in: "W", out: "N" }]
    ]
  },
  {
    name: "Blue & Yellow", w: 6, h: 5, teaches: "Cyan plus magenta makes blue; keep yellow pure",
    tiles: [
      ["nozzle", 0, 0, { out: "E" }, "C"],
      ["straight", 1, 0, { in: "W", out: "E" }],
      ["elbow", 2, 0, { in: "W", out: "S" }],
      ["straight", 2, 1, { in: "N", out: "S" }],
      ["mixer", 2, 2, { out: "E" }],
      ["straight", 3, 2, { in: "W", out: "E" }],
      ["elbow", 4, 2, { in: "W", out: "S" }],
      ["straight", 4, 3, { in: "N", out: "S" }],
      ["swatch", 4, 4, { in: "N" }],
      ["straight", 2, 3, { in: "S", out: "N" }],
      ["nozzle", 2, 4, { out: "N" }, "M"],
      ["nozzle", 5, 0, { out: "S" }, "Y"],
      ["straight", 5, 1, { in: "N", out: "S" }],
      ["swatch", 5, 2, { in: "N" }]
    ]
  },
  {
    name: "Red Split", w: 6, h: 6, teaches: "Split magenta, then overprint one branch with yellow",
    tiles: [
      ["nozzle", 0, 2, { out: "E" }, "M"],
      ["straight", 1, 2, { in: "W", out: "E" }],
      ["splitter", 2, 2, { in: "W" }],
      ["straight", 2, 1, { in: "S", out: "N" }],
      ["elbow", 2, 0, { in: "S", out: "E" }],
      ["straight", 3, 0, { in: "W", out: "E" }],
      ["swatch", 4, 0, { in: "W" }],
      ["straight", 2, 3, { in: "N", out: "S" }],
      ["mixer", 2, 4, { out: "E" }],
      ["straight", 3, 4, { in: "W", out: "E" }],
      ["swatch", 4, 4, { in: "W" }],
      ["nozzle", 2, 5, { out: "N" }, "Y"]
    ]
  },
  {
    name: "Registration Black", w: 6, h: 5, teaches: "Two mixers stack all three inks into black",
    tiles: [
      ["nozzle", 0, 0, { out: "E" }, "C"],
      ["straight", 1, 0, { in: "W", out: "E" }],
      ["elbow", 2, 0, { in: "W", out: "S" }],
      ["mixer", 2, 1, { out: "E" }],
      ["nozzle", 0, 2, { out: "E" }, "M"],
      ["straight", 1, 2, { in: "W", out: "E" }],
      ["elbowL", 2, 2, { in: "W", out: "N" }],
      ["straight", 3, 1, { in: "W", out: "E" }],
      ["mixer", 4, 1, { out: "S" }],
      ["nozzle", 5, 1, { out: "W" }, "Y"],
      ["straight", 4, 2, { in: "N", out: "S" }],
      ["swatch", 4, 3, { in: "N" }],
      ["nozzle", 0, 4, { out: "E" }, "C"],
      ["straight", 1, 4, { in: "W", out: "E" }],
      ["swatch", 2, 4, { in: "W" }]
    ]
  },
  {
    name: "Full Signature", w: 7, h: 6, teaches: "Splitters and mixers together print a full signature",
    tiles: [
      ["nozzle", 0, 1, { out: "E" }, "C"],
      ["straight", 1, 1, { in: "W", out: "E" }],
      ["splitter", 2, 1, { in: "W" }],
      ["swatch", 2, 0, { in: "S" }],
      ["straight", 2, 2, { in: "N", out: "S" }],
      ["mixer", 2, 3, { out: "E" }],
      ["straight", 2, 4, { in: "S", out: "N" }],
      ["nozzle", 2, 5, { out: "N" }, "M"],
      ["straight", 3, 3, { in: "W", out: "E" }],
      ["mixer", 4, 3, { out: "S" }],
      ["straight", 4, 4, { in: "N", out: "S" }],
      ["swatch", 4, 5, { in: "N" }],
      ["straight", 5, 3, { in: "E", out: "W" }],
      ["nozzle", 6, 3, { out: "W" }, "Y"],
      ["nozzle", 5, 5, { out: "E" }, "Y"],
      ["swatch", 6, 5, { in: "W" }]
    ]
  }
];

export const CAMPAIGN = TEMPLATES.map((t, i) => ({ id: i + 1, name: t.name, teaches: t.teaches }));

function buildSolved(template, perm) {
  const tiles = template.tiles.map(([kind, x, y, spec, ink]) => {
    const t = { kind, x, y, rot: orient(kind, spec) };
    if (kind === "nozzle") t.ink = perm ? perm[ink] : ink;
    return t;
  });
  const seen = new Set();
  for (const t of tiles) {
    if (t.x < 0 || t.y < 0 || t.x >= template.w || t.y >= template.h) throw new Error("Tile out of bounds in " + template.name);
    const k = key(t.x, t.y);
    if (seen.has(k)) throw new Error("Overlapping tiles in " + template.name + " at " + k);
    seen.add(k);
  }
  const board = { w: template.w, h: template.h, tiles };
  const sim = simulate(board);
  for (const s of sim.swatches) {
    if (!s.got) throw new Error("Swatch unreached in solved template " + template.name + " at " + key(s.x, s.y));
  }
  for (const t of tiles) {
    if (t.kind === "swatch") t.target = sim.swatches.find((s) => s.x === t.x && s.y === t.y).got;
    if (ROTATABLE.has(t.kind)) t.sol = t.rot;
  }
  return board;
}

function scramble(board, rng, minClicks) {
  const rot = board.tiles.filter((t) => ROTATABLE.has(t.kind));
  for (let attempt = 0; attempt < 200; attempt++) {
    for (const t of rot) t.rot = t.sol;
    let clicks = 0;
    for (const t of rot) {
      const k = Math.floor(rng() * 4);
      t.rot = (t.sol + k) % 4;
      clicks += (4 - k) % 4;
    }
    // Make sure the scramble is deep enough.
    let guard = 0;
    while (clicks < minClicks && guard++ < 100) {
      const t = rot[Math.floor(rng() * rot.length)];
      const before = (t.sol - t.rot + 4) % 4;
      t.rot = (t.rot + 1 + Math.floor(rng() * 3)) % 4;
      const after = (t.sol - t.rot + 4) % 4;
      clicks += after - before;
    }
    if (!isSolved(board)) return clicks;
  }
  // Fallback: rotate the first rotatable tile once.
  rot[0].rot = (rot[0].rot + 1) % 4;
  return solutionClicks(board).length;
}

const PERMS = [
  { C: "C", M: "M", Y: "Y" },
  { C: "M", M: "Y", Y: "C" },
  { C: "Y", M: "C", Y: "M" },
  { C: "C", M: "Y", Y: "M" },
  { C: "M", M: "C", Y: "Y" },
  { C: "Y", M: "M", Y: "C" }
];

function finish(board, meta, clicks) {
  const tiles = board.tiles.map((t) => ({ ...t }));
  const par = solutionClicks(board).length;
  return {
    ...meta,
    w: board.w,
    h: board.h,
    tiles,
    par,
    scrambleClicks: clicks,
    targets: tiles.filter((t) => t.kind === "swatch").map((t) => ({ x: t.x, y: t.y, target: t.target, code: COLOR_INFO[t.target].code }))
  };
}

export function getCampaignBoard(id) {
  const n = Math.floor(Number(id) || 1);
  if (n < 1 || n > TEMPLATES.length) return null;
  const template = TEMPLATES[n - 1];
  const board = buildSolved(template, null);
  const rng = mulberry32(hashString("colorsplit::campaign::" + n));
  const clicks = scramble(board, rng, [3, 6, 9, 12, 14, 16, 18, 20][n - 1]);
  return finish(board, { mode: "campaign", id: n, key: "campaign:" + n, name: template.name, teaches: template.teaches }, clicks);
}

export function getDailyBoard(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  const seed = hashString("colorsplit::daily::" + dateStr);
  const rng = mulberry32(seed);
  const idx = 3 + Math.floor(rng() * 5); // templates 4..8
  const template = TEMPLATES[idx];
  const perm = PERMS[Math.floor(rng() * PERMS.length)];
  const board = buildSolved(template, perm);
  const clicks = scramble(board, rng, 6);
  return finish(board, { mode: "daily", date: dateStr, key: "daily:" + dateStr, name: "Daily Proof " + dateStr, template: template.name, teaches: "Match every proof swatch on today's UTC-seeded press sheet" }, clicks);
}

export function getEndlessBoard(round = 1, seed = "press") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = String(seed || "press").slice(0, 40);
  const rng = mulberry32(hashString("colorsplit::endless::" + s + "::" + r));
  const idx = Math.min(TEMPLATES.length - 1, 1 + Math.floor((r - 1) / 2) + Math.floor(rng() * 2));
  const template = TEMPLATES[idx];
  const perm = PERMS[Math.floor(rng() * PERMS.length)];
  const board = buildSolved(template, perm);
  const clicks = scramble(board, rng, Math.min(3 + r, 12));
  return finish(board, { mode: "endless", round: r, seed: s, key: "endless:" + s + ":" + r, name: "Print Run " + r, template: template.name, teaches: "Each finished sheet feeds the next, harder press run" }, clicks);
}

export function scoreRun(board, moves, timeMs = 0) {
  const par = board.par;
  const stars = moves <= par ? 3 : moves <= par + Math.max(3, Math.ceil(par * 0.5)) ? 2 : 1;
  const score = Math.max(100, 1000 + par * 50 - Math.max(0, moves - par) * 40 - Math.floor(timeMs / 5000) * 5);
  return { stars, score, par, moves };
}

export function buildDailyShareCard(dateStr, board, moves, streak = 0) {
  const scoring = scoreRun(board, moves);
  const rows = board.targets.map((t) => {
    const c = COLOR_INFO[t.target].code;
    return "\u{1F532} " + c + " " + COLOR_INFO[t.target].name.toUpperCase();
  });
  const starStr = "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars);
  const lines = [
    "COLORSPLIT DAILY PROOF " + dateStr,
    starStr + " | TURNS " + moves + "/" + board.par + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    "SWATCHES " + board.targets.map((t) => COLOR_INFO[t.target].code).join(" ")
  ];
  return lines.join("\n");
}
