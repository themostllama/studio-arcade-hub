// BioLattice — hexagonal culture lattice, antibody folds, spore spread, starvation.
// Isomorphic: imported by the Node server and served to the browser at /shared/lattice.mjs.

export const SATURATION_LIMIT = 0.45;

export const DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1]
];

export const SHAPES = {
  rod3: { id: "rod3", nodes: 3, name: "Rod", code: "ROD", offsets: [[0, 0], [1, 0], [2, 0]] },
  arc3: { id: "arc3", nodes: 3, name: "Arc", code: "ARC", offsets: [[0, 0], [1, 0], [1, -1]] },
  triad: { id: "triad", nodes: 3, name: "Triad", code: "TRI", offsets: [[0, 0], [1, 0], [0, 1]] },
  rod4: { id: "rod4", nodes: 4, name: "Spine", code: "SPN", offsets: [[0, 0], [1, 0], [2, 0], [3, 0]] },
  hook4: { id: "hook4", nodes: 4, name: "Hook", code: "HOK", offsets: [[0, 0], [1, 0], [2, 0], [2, -1]] },
  zig4: { id: "zig4", nodes: 4, name: "Zig", code: "ZIG", offsets: [[0, 0], [1, 0], [1, -1], [2, -1]] },
  knot4: { id: "knot4", nodes: 4, name: "Knot", code: "KNT", offsets: [[0, 0], [1, 0], [0, 1], [1, -1]] }
};

export const SHAPE_IDS = Object.keys(SHAPES);

export function keyOf(q, r) { return q + "," + r; }

export function parseKey(k) {
  const [q, r] = k.split(",").map(Number);
  return { q, r };
}

export function hexDistance(q, r) {
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

export function rotateOffset(q, r, rot) {
  let qq = q, rr = r;
  const n = ((rot % 6) + 6) % 6;
  for (let i = 0; i < n; i++) {
    const nq = -rr;
    const nr = qq + rr;
    qq = nq;
    rr = nr;
  }
  return [qq, rr];
}

export function shapeCells(shapeId, rot, aq, ar) {
  const shape = SHAPES[shapeId];
  if (!shape) return null;
  return shape.offsets.map(([q, r]) => {
    const [rq, rr] = rotateOffset(q, r, rot);
    return { q: aq + rq, r: ar + rr };
  });
}

export function dishCells(radius) {
  const cells = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (hexDistance(q, r) <= radius) cells.push({ q, r });
    }
  }
  return cells;
}

export function neighbors(q, r) {
  return DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cloneMap(obj) {
  return { ...obj };
}

export function createCulture(spec) {
  const radius = spec.radius;
  const cells = dishCells(radius);
  const spores = {};
  const blocks = {};
  for (const s of spec.spores || []) {
    if (hexDistance(s.q, s.r) <= radius) spores[keyOf(s.q, s.r)] = s.mutant ? 2 : 1;
  }
  for (const b of spec.blocks || []) {
    if (hexDistance(b.q, b.r) <= radius) blocks[keyOf(b.q, b.r)] = 1;
  }
  for (const k of Object.keys(blocks)) delete spores[k];
  return {
    id: spec.id,
    name: spec.name,
    strain: spec.strain || spec.name,
    brief: spec.brief || "",
    teaches: spec.teaches || "",
    radius,
    budget: spec.budget,
    par: spec.par || spec.budget,
    mutation: spec.mutation || "none",
    cells,
    spores,
    blocks,
    turn: 0,
    splicesUsed: 0,
    status: "playing",
    history: [],
    lastEvents: { bound: [], spread: [], starved: [], placed: [] },
    peakSaturation: saturationOf(spores, cells.length)
  };
}

export function saturationOf(spores, cellCount) {
  return Object.keys(spores).length / cellCount;
}

export function sporeCount(state) {
  return Object.keys(state.spores).length;
}

export function saturation(state) {
  return sporeCount(state) / state.cells.length;
}

export function cloneState(state) {
  return {
    ...state,
    cells: state.cells,
    spores: cloneMap(state.spores),
    blocks: cloneMap(state.blocks),
    history: state.history.slice(),
    lastEvents: {
      bound: (state.lastEvents.bound || []).slice(),
      spread: (state.lastEvents.spread || []).slice(),
      starved: (state.lastEvents.starved || []).slice(),
      placed: (state.lastEvents.placed || []).slice()
    }
  };
}

export function placementError(state, move) {
  if (!move || !SHAPES[move.shape]) return "Unknown fold";
  const rot = Number(move.rot);
  if (!Number.isInteger(rot)) return "Bad rotation";
  const cells = shapeCells(move.shape, rot, Number(move.q), Number(move.r));
  if (!cells) return "Unknown fold";
  for (const c of cells) {
    if (hexDistance(c.q, c.r) > state.radius) return "Fold leaves the dish";
    const k = keyOf(c.q, c.r);
    if (state.blocks[k]) return "Fold overlaps a blocker";
    if (state.spores[k]) return "Fold overlaps a spore";
  }
  return null;
}


function antibodyContacts(state, q, r) {
  let n = 0;
  for (const nb of neighbors(q, r)) {
    if (state.blocks[keyOf(nb.q, nb.r)]) n++;
  }
  return n;
}

function bindSpores(state) {
  const bound = [];
  for (const k of Object.keys(state.spores)) {
    const { q, r } = parseKey(k);
    const contacts = antibodyContacts(state, q, r);
    const need = state.spores[k] === 2 ? 5 : 3;
    if (contacts >= need) {
      bound.push(k);
      delete state.spores[k];
    }
  }
  return bound;
}

function componentStarve(state) {
  const seen = new Set();
  const starved = [];
  const open = new Set();
  for (const c of state.cells) {
    const k = keyOf(c.q, c.r);
    if (!state.blocks[k]) open.add(k);
  }
  for (const start of open) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    const comp = [];
    let empty = 0;
    let spores = 0;
    while (stack.length) {
      const k = stack.pop();
      comp.push(k);
      if (state.spores[k]) spores++;
      else empty++;
      const { q, r } = parseKey(k);
      for (const n of neighbors(q, r)) {
        const nk = keyOf(n.q, n.r);
        if (!open.has(nk) || seen.has(nk)) continue;
        seen.add(nk);
        stack.push(nk);
      }
    }
    if (spores > 0 && empty === 0) {
      for (const k of comp) {
        if (state.spores[k]) {
          starved.push(k);
          delete state.spores[k];
        }
      }
    }
  }
  return starved;
}

export function applyMove(state, move) {
  if (state.status !== "playing") {
    return { ok: false, error: "Culture is finished", state };
  }
  if (state.splicesUsed >= state.budget) {
    return { ok: false, error: "No splices left", state };
  }
  const err = placementError(state, move);
  if (err) return { ok: false, error: err, state };

  const next = cloneState(state);
  const placed = shapeCells(move.shape, Number(move.rot), Number(move.q), Number(move.r));
  const placedKeys = [];
  for (const c of placed) {
    const k = keyOf(c.q, c.r);
    next.blocks[k] = 1;
    placedKeys.push(k);
  }

  const bound = [];

  const spread = [];
  const infect = {};
  const sources = Object.keys(next.spores).sort();
  for (const sk of sources) {
    const kind = next.spores[sk];
    const { q, r } = parseKey(sk);
    const claims = kind === 2 ? 2 : 1;
    let taken = 0;
    const startDir = (next.turn + Math.abs(q) + Math.abs(r)) % 6;
    for (let i = 0; i < 6 && taken < claims; i++) {
      const [dq, dr] = DIRS[(startDir + i) % 6];
      const nq = q + dq, nr = r + dr;
      if (hexDistance(nq, nr) > next.radius) continue;
      const nk = keyOf(nq, nr);
      if (next.blocks[nk] || next.spores[nk] || infect[nk]) continue;
      infect[nk] = kind;
      taken++;
    }
  }
  for (const k of Object.keys(infect)) {
    next.spores[k] = infect[k];
    spread.push(k);
  }

  const starved = componentStarve(next);
  const boundNow = bindSpores(next);
  bound.push(...boundNow);

  next.splicesUsed += 1;
  next.turn += 1;
  next.history.push({
    q: Number(move.q),
    r: Number(move.r),
    shape: move.shape,
    rot: ((Number(move.rot) % 6) + 6) % 6
  });
  next.lastEvents = { bound, spread, starved, placed: placedKeys };

  const sat = saturation(next);
  next.peakSaturation = Math.max(next.peakSaturation || 0, sat);

  if (sat > SATURATION_LIMIT + 1e-9) {
    next.status = "lost";
    next.lossReason = "saturation";
  } else if (sporeCount(next) === 0) {
    next.status = "won";
  } else if (next.splicesUsed >= next.budget) {
    next.status = "lost";
    next.lossReason = "budget";
  } else if (!hasLegalMove(next)) {
    next.status = "lost";
    next.lossReason = "sealed";
  }
  return { ok: true, state: next, events: next.lastEvents };
}

export function hasLegalMove(state) {
  for (const shape of SHAPE_IDS) {
    for (let rot = 0; rot < 6; rot++) {
      for (const c of state.cells) {
        if (!placementError(state, { shape, rot, q: c.q, r: c.r })) return true;
      }
    }
  }
  return false;
}

export function listLegalMoves(state) {
  const moves = [];
  const seen = new Set();
  for (const shape of SHAPE_IDS) {
    const rots = shape === "triad" || shape === "knot4" ? 2 : 6;
    for (let rot = 0; rot < 6; rot++) {
      for (const c of state.cells) {
        const move = { shape, rot, q: c.q, r: c.r };
        if (placementError(state, move)) continue;
        const cells = shapeCells(shape, rot, c.q, c.r).map((p) => keyOf(p.q, p.r)).sort().join("|");
        const sig = cells;
        if (seen.has(sig)) continue;
        seen.add(sig);
        moves.push(move);
      }
    }
  }
  return moves;
}

function frontierScore(state) {
  let frontier = 0;
  for (const c of state.cells) {
    const k = keyOf(c.q, c.r);
    if (state.blocks[k] || state.spores[k]) continue;
    for (const n of neighbors(c.q, c.r)) {
      if (state.spores[keyOf(n.q, n.r)]) { frontier++; break; }
    }
  }
  return frontier;
}

function heuristic(state) {
  if (state.status === "won") return 1e6 - state.splicesUsed;
  if (state.status === "lost") return -1e6;
  return -sporeCount(state) * 12 - frontierScore(state) * 3 - saturation(state) * 40;
}

export function solveCulture(spec, { beam = 36, maxNodes = 9000 } = {}) {
  const start = createCulture(spec);
  if (start.status !== "playing" && sporeCount(start) === 0) return { solved: false, moves: [] };
  let frontier = [{ state: start, moves: [] }];
  let nodes = 0;
  const depth = spec.budget;
  for (let d = 0; d < depth; d++) {
    const next = [];
    for (const node of frontier) {
      const legal = listLegalMoves(node.state);
      // Prefer placements near spores to keep branching useful.
      legal.sort((a, b) => proximity(node.state, a) - proximity(node.state, b));
      const slice = legal.slice(0, 80);
      for (const mv of slice) {
        nodes++;
        if (nodes > maxNodes) break;
        const res = applyMove(node.state, mv);
        if (!res.ok) continue;
        const moves = node.moves.concat([mv]);
        if (res.state.status === "won") return { solved: true, moves, nodes };
        if (res.state.status === "playing") next.push({ state: res.state, moves, h: heuristic(res.state) });
      }
      if (nodes > maxNodes) break;
    }
    next.sort((a, b) => b.h - a.h);
    frontier = next.slice(0, beam);
    if (!frontier.length) break;
  }
  return { solved: false, moves: [], nodes };
}

function proximity(state, move) {
  const cells = shapeCells(move.shape, move.rot, move.q, move.r);
  let best = 99;
  for (const c of cells) {
    for (const k of Object.keys(state.spores)) {
      const p = parseKey(k);
      const d = hexDistance(c.q - p.q, c.r - p.r);
      if (d < best) best = d;
    }
  }
  return best;
}

export function replayMoves(spec, moves) {
  let state = createCulture(spec);
  for (const mv of moves || []) {
    const res = applyMove(state, mv);
    if (!res.ok) return { ok: false, error: res.error, state };
    state = res.state;
  }
  return { ok: true, state };
}

export function scoreCulture(state) {
  const won = state.status === "won";
  const sat = saturation(state);
  const unused = Math.max(0, state.budget - state.splicesUsed);
  const base = won ? 1000 : 120;
  const score = Math.max(0, Math.round(base + unused * 140 + (SATURATION_LIMIT - sat) * 800 - state.turn * 15));
  let stars = 0;
  if (won) {
    stars = 1;
    if (state.splicesUsed <= state.par) stars = 2;
    if (state.splicesUsed <= state.par && sat <= 0.22) stars = 3;
    if (state.splicesUsed < state.par) stars = 3;
  }
  return { score, stars, won, saturation: sat, splicesUsed: state.splicesUsed, par: state.par };
}

export function buildShareCard(dateStr, state, scoring, streak = 0) {
  const rows = [];
  const radius = state.radius;
  for (let r = -radius; r <= radius; r++) {
    let line = "";
    for (let q = -radius; q <= radius; q++) {
      if (hexDistance(q, r) > radius) {
        line += " ";
        continue;
      }
      const k = keyOf(q, r);
      if (state.blocks[k]) line += "◆";
      else if (state.spores[k] === 2) line += "◉";
      else if (state.spores[k]) line += "●";
      else line += "·";
    }
    rows.push(line);
  }
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(Math.max(0, 3 - scoring.stars));
  const lines = [
    "BioLattice DAILY CULTURE " + dateStr,
    starStr + " | SCORE " + scoring.score + " | SPLICES " + state.splicesUsed + "/" + state.par + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "SAT " + Math.round(saturation(state) * 100) + "% · LIMIT 45%"
  ];
  return lines.join("\n");
}

// ---------- Cultures ----------

function ring(radius, mutant = false) {
  const out = [];
  for (const c of dishCells(radius)) {
    if (hexDistance(c.q, c.r) === radius) out.push({ ...c, mutant });
  }
  return out;
}

function blob(cq, cr, rad, mutant = false) {
  const out = [];
  for (let q = -rad; q <= rad; q++) {
    for (let r = -rad; r <= rad; r++) {
      if (hexDistance(q, r) <= rad) out.push({ q: cq + q, r: cr + r, mutant });
    }
  }
  return out;
}

export const CAMPAIGN = [
  {
    id: 1,
    verifiedSolution: [{"shape": "hook4", "rot": 0, "q": -1, "r": 1}, {"shape": "rod3", "rot": 2, "q": 1, "r": -2}],

    name: "Inoculum",
    strain: "STRAIN A · INOCULUM",
    radius: 3,
    budget: 5,
    par: 3,
    mutation: "none",
    teaches: "Splice a fold beside the colony. Contact binding clears normal spores.",
    brief: "A single colony sits in the well. Fold a triad against it and bind the membrane.",
    spores: [{ q: 0, r: 0 }]
  },
  {
    id: 2,
    verifiedSolution: [{"shape": "rod4", "rot": 0, "q": -2, "r": 1}, {"shape": "rod4", "rot": 2, "q": 1, "r": -3}, {"shape": "rod3", "rot": 2, "q": 2, "r": 1}],

    name: "Filament",
    strain: "STRAIN B · FILAMENT",
    radius: 3,
    budget: 6,
    par: 4,
    mutation: "none",
    teaches: "Rods and arcs wall a spreading filament before it reaches the rim.",
    brief: "A filament runs across the slide. Cut its ends and starve what you wall off.",
    spores: [{ q: -1, r: 0 }, { q: 0, r: 0 }, { q: 1, r: 0 }]
  },
  {
    id: 3,
    verifiedSolution: [{"shape": "rod3", "rot": 0, "q": -3, "r": -1}, {"shape": "rod4", "rot": 0, "q": -1, "r": 0}, {"shape": "rod4", "rot": 2, "q": 3, "r": -4}, {"shape": "rod4", "rot": 2, "q": 0, "r": 1}, {"shape": "rod3", "rot": 0, "q": 1, "r": 1}],

    name: "Twin Wells",
    strain: "STRAIN C · TWIN WELLS",
    radius: 4,
    budget: 7,
    par: 5,
    mutation: "none",
    teaches: "Two colonies. Spend splices where the frontier is widest.",
    brief: "Two colonies share the dish. Contain both before saturation crosses 45%.",
    spores: [...blob(-2, 1, 0), ...blob(2, -1, 0), { q: -2, r: 0 }, { q: 2, r: -2 }]
  },
  {
    id: 4,
    verifiedSolution: [{"shape": "rod4", "rot": 1, "q": 2, "r": -1}, {"shape": "hook4", "rot": 4, "q": -2, "r": 0}, {"shape": "arc3", "rot": 1, "q": 3, "r": -3}, {"shape": "rod3", "rot": 2, "q": -2, "r": 1}],

    name: "Rim Bloom",
    strain: "STRAIN D · RIM BLOOM",
    radius: 4,
    budget: 7,
    par: 5,
    mutation: "none",
    teaches: "Edge colonies use the dish wall as one side of the enclosure.",
    brief: "Spores bloom on the rim. Use the glass edge as a wall.",
    spores: [{ q: 3, r: 0 }, { q: 4, r: 0 }, { q: 3, r: 1 }, { q: -3, r: 0 }]
  },
  {
    id: 5,
    verifiedSolution: [{"shape": "rod3", "rot": 2, "q": 3, "r": -1}, {"shape": "rod4", "rot": 0, "q": 0, "r": -2}, {"shape": "rod3", "rot": 2, "q": 0, "r": 2}, {"shape": "rod3", "rot": 0, "q": -1, "r": -3}],

    name: "Mutant Pocket",
    strain: "STRAIN E · MUTANT POCKET",
    radius: 4,
    budget: 8,
    par: 6,
    mutation: "contact-immune",
    teaches: "Mutant membranes ignore contact binding. Enclose them until they starve.",
    brief: "Coral mutants with a pale ring ignore antibody contact. Seal the pocket.",
    spores: [{ q: 0, r: 0, mutant: true }, { q: 1, r: 0, mutant: true }, { q: 0, r: 1 }, { q: -2, r: 1 }]
  },
  {
    id: 6,
    verifiedSolution: [{"shape": "rod3", "rot": 0, "q": 0, "r": 2}, {"shape": "rod4", "rot": 0, "q": -3, "r": 1}, {"shape": "hook4", "rot": 2, "q": -2, "r": -2}, {"shape": "rod3", "rot": 1, "q": 4, "r": -4}],

    name: "Saturation Clock",
    strain: "STRAIN F · SATURATION CLOCK",
    radius: 4,
    budget: 8,
    par: 6,
    mutation: "contact-immune",
    teaches: "Dense outbreak. Every splice has to shrink the frontier, not chase it.",
    brief: "The culture is already climbing. Neutralize the outbreak under the 45% line.",
    spores: [
      { q: -1, r: 0 }, { q: 0, r: 0 }, { q: 2, r: 1, mutant: true }, { q: 0, r: -2, mutant: true }
    ]
  }
];

const solutionCache = new Map();

export function getCampaignSpec(id) {
  const n = Math.floor(Number(id) || 1);
  return CAMPAIGN.find((c) => c.id === n) || null;
}

function seededSpores(rng, radius, count, mutantCount) {
  const pool = dishCells(radius).filter((c) => hexDistance(c.q, c.r) <= radius - 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const spores = [];
  const used = new Set();
  let guard = 0;
  while (spores.length < count && guard++ < 400) {
    const c = pool[Math.floor(rng() * pool.length)];
    const k = keyOf(c.q, c.r);
    if (used.has(k)) continue;
    used.add(k);
    spores.push({ q: c.q, r: c.r, mutant: spores.length < mutantCount });
  }
  return spores;
}

export function getDailySpec(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  const cacheKey = "daily:" + date;
  if (solutionCache.has(cacheKey)) return solutionCache.get(cacheKey);
  const base = hashString("biolattice-daily-" + date);
  let chosen = null;
  for (let attempt = 0; attempt < 18; attempt++) {
    const rng = mulberry32(base + attempt * 9973);
    const radius = 3;
    const count = 2 + (attempt % 2);
    const spores = seededSpores(rng, radius, count, 0);
    const spec = {
      id: "daily-" + date,
      name: "Daily Culture",
      strain: "DAILY · " + date,
      radius,
      budget: 6,
      par: 4,
      mutation: "none",
      teaches: "UTC-seeded culture. Same dish for every lab today.",
      brief: "Today's culture is seeded from the UTC date. Clear it and mint a share card.",
      spores,
      date
    };
    const start = createCulture(spec);
    if (saturation(start) > 0.2 || sporeCount(start) === 0) continue;
    const sol = solveCulture(spec, { beam: 28, maxNodes: 5000 });
    if (sol.solved) {
      chosen = { ...spec, verifiedSolution: sol.moves };
      break;
    }
  }
  if (!chosen) {
    const spec = {
      id: "daily-" + date,
      name: "Daily Culture",
      strain: "DAILY · " + date,
      radius: 3,
      budget: 6,
      par: 3,
      mutation: "none",
      teaches: "UTC-seeded culture.",
      brief: "Today's culture is seeded from the UTC date.",
      spores: [{ q: 0, r: 0 }],
      date
    };
    const sol = solveCulture(spec, { beam: 20, maxNodes: 3000 });
    chosen = { ...spec, verifiedSolution: sol.moves };
  }
  solutionCache.set(cacheKey, chosen);
  return chosen;
}

export function getEndlessSpec(round, seed = "lab") {
  const rnd = Math.max(1, Math.min(40, Math.floor(Number(round) || 1)));
  const cacheKey = "endless:" + seed + ":" + rnd;
  if (solutionCache.has(cacheKey)) return solutionCache.get(cacheKey);
  const base = hashString("biolattice-endless-" + seed + "-" + rnd);
  let chosen = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    const rng = mulberry32(base + attempt * 7919);
    const radius = rnd >= 4 ? 4 : 3;
    const count = Math.min(2 + Math.floor(rnd / 2), radius === 3 ? 4 : 6);
    const mutantCount = rnd >= 3 ? Math.min(count, 1 + Math.floor((rnd - 3) / 2)) : 0;
    const spores = seededSpores(rng, radius, count, mutantCount);
    const spec = {
      id: "endless-" + rnd,
      name: "Mutation " + rnd,
      strain: "ENDLESS · MUTATION " + rnd,
      radius,
      budget: 5 + Math.min(4, Math.floor(rnd / 2)),
      par: 4 + Math.min(3, Math.floor(rnd / 3)),
      mutation: mutantCount ? "contact-immune" : "none",
      teaches: mutantCount ? "Mutants ignore contact. Starve the pocket." : "Contain the mutation before saturation.",
      brief: "Endless Mutation round " + rnd + ". Outbreaks escalate and mutants appear.",
      spores,
      round: rnd,
      seed
    };
    const start = createCulture(spec);
    if (sporeCount(start) === 0 || saturation(start) > 0.18) continue;
    const sol = solveCulture(spec, { beam: 24, maxNodes: 4500 });
    if (sol.solved) {
      chosen = { ...spec, verifiedSolution: sol.moves };
      break;
    }
  }
  if (!chosen) {
    const spec = {
      id: "endless-" + rnd,
      name: "Mutation " + rnd,
      strain: "ENDLESS · MUTATION " + rnd,
      radius: 3,
      budget: 6,
      par: 3,
      mutation: "none",
      teaches: "Contain the colony.",
      brief: "Endless Mutation round " + rnd + ".",
      spores: [{ q: 0, r: 0 }],
      round: rnd,
      seed
    };
    const sol = solveCulture(spec);
    chosen = { ...spec, verifiedSolution: sol.moves };
  }
  solutionCache.set(cacheKey, chosen);
  return chosen;
}

export function attachSolution(spec) {
  if (spec.verifiedSolution && spec.verifiedSolution.length) return { ...spec, solvable: true };
  const cacheKey = "camp:" + spec.id;
  if (solutionCache.has(cacheKey)) return solutionCache.get(cacheKey);
  const sol = solveCulture(spec, { beam: 40, maxNodes: 12000 });
  const out = { ...spec, verifiedSolution: sol.solved ? sol.moves : [] , solvable: sol.solved };
  solutionCache.set(cacheKey, out);
  return out;
}

export function publicCulture(spec) {
  const state = createCulture(spec);
  return {
    id: spec.id,
    name: spec.name,
    strain: spec.strain,
    brief: spec.brief,
    teaches: spec.teaches,
    radius: spec.radius,
    budget: spec.budget,
    par: spec.par,
    mutation: spec.mutation,
    date: spec.date || null,
    round: spec.round || null,
    spores: spec.spores,
    blocks: spec.blocks || [],
    cellCount: state.cells.length,
    startSaturation: saturation(state),
    verifiedSolution: spec.verifiedSolution || []
  };
}
