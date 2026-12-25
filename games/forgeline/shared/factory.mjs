// ForgeLine isomorphic factory simulation, blueprints, daily orders, scoring.
// Runs in Node 24 and in the browser. Imports ForgeKit core via ../vendor/core.mjs
// which resolves both from src/ and from the static shared/ copy.
import { dailySeed, formatShareCard, stateChecksum } from "../vendor/core.mjs";

export const SIZE = 7;
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const DIR_NAME = ["N", "E", "S", "W"];
export const PLACEABLE = ["conveyor", "splitter", "stamper", "heater", "welder"];
export const KINDS = ["raw", "plate", "tempered", "welded"];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function idx(x, y) { return y * SIZE + x; }
function inBounds(x, y) { return x >= 0 && y >= 0 && x < SIZE && y < SIZE; }

function clone(v) { return JSON.parse(JSON.stringify(v)); }

// ---------- Blueprint transforms (rotation / mirror preserve solvability) ----------

function rotPoint(x, y, turns) {
  let px = x, py = y;
  for (let i = 0; i < turns; i++) {
    const nx = SIZE - 1 - py;
    const ny = px;
    px = nx; py = ny;
  }
  return [px, py];
}

function mirrorPoint(x, y) { return [SIZE - 1 - x, y]; }

function rotDir(dir, turns) { return (dir + turns) % 4; }
function mirrorDir(dir) { return dir === 1 ? 3 : dir === 3 ? 1 : dir; }

export function transformBlueprint(bp, turns = 0, mirror = false) {
  const mapPt = (x, y) => {
    let [px, py] = mirror ? mirrorPoint(x, y) : [x, y];
    return rotPoint(px, py, turns);
  };
  const mapDir = (dir) => rotDir(mirror ? mirrorDir(dir) : dir, turns);
  const out = clone(bp);
  out.inputs = bp.inputs.map((p) => { const [x, y] = mapPt(p.x, p.y); return { ...p, x, y, dir: mapDir(p.dir) }; });
  out.outputs = bp.outputs.map((p) => { const [x, y] = mapPt(p.x, p.y); return { ...p, x, y, dir: mapDir(p.dir) }; });
  out.blocks = (bp.blocks || []).map((p) => { const [x, y] = mapPt(p.x, p.y); return { x, y }; });
  out.solution = (bp.solution || []).map((p) => { const [x, y] = mapPt(p.x, p.y); return { ...p, x, y, dir: mapDir(p.dir) }; });
  out.transform = { turns, mirror };
  return out;
}

// ---------- Campaign ----------
// dir: 0 N, 1 E, 2 S, 3 W
// Solutions are authored placements; par is measured by simulation.

const RAW_CAMPAIGN = [
  {
    id: 1,
    name: "First Press",
    teaches: "Conveyors + hydraulic stamper",
    brief: "Feed raw alloy east. Stamp it into plate before the output chute.",
    target: "plate",
    quota: 3,
    spawnLimit: 5,
    maxCycles: 36,
    inputs: [{ x: 0, y: 3, dir: 1 }],
    outputs: [{ x: 6, y: 3, dir: 3 }],
    blocks: [],
    solution: [
      { x: 1, y: 3, type: "conveyor", dir: 1 },
      { x: 2, y: 3, type: "conveyor", dir: 1 },
      { x: 3, y: 3, type: "stamper", dir: 1 },
      { x: 4, y: 3, type: "conveyor", dir: 1 },
      { x: 5, y: 3, type: "conveyor", dir: 1 }
    ]
  },
  {
    id: 2,
    name: "Dogleg Temper",
    teaches: "Corner belts + heat-treater",
    brief: "Turn the line south, stamp, then heat-treat. Tempered plate only.",
    target: "tempered",
    quota: 3,
    spawnLimit: 5,
    maxCycles: 48,
    inputs: [{ x: 0, y: 1, dir: 1 }],
    outputs: [{ x: 6, y: 4, dir: 3 }],
    blocks: [{ x: 4, y: 1 }, { x: 5, y: 1 }, { x: 4, y: 2 }],
    solution: [
      { x: 1, y: 1, type: "conveyor", dir: 1 },
      { x: 2, y: 1, type: "conveyor", dir: 1 },
      { x: 3, y: 1, type: "conveyor", dir: 2 },
      { x: 3, y: 2, type: "stamper", dir: 2 },
      { x: 3, y: 3, type: "heater", dir: 2 },
      { x: 3, y: 4, type: "conveyor", dir: 1 },
      { x: 4, y: 4, type: "conveyor", dir: 1 },
      { x: 5, y: 4, type: "conveyor", dir: 1 }
    ]
  },
  {
    id: 3,
    name: "Twin Feed",
    teaches: "Splitter + welder",
    brief: "Split the feed. Stamp and temper both branches, then weld a pair into one assembly.",
    target: "welded",
    quota: 2,
    spawnLimit: 8,
    maxCycles: 64,
    inputs: [{ x: 0, y: 3, dir: 1 }],
    outputs: [{ x: 6, y: 3, dir: 3 }],
    blocks: [],
    solution: [
      { x: 1, y: 3, type: "splitter", dir: 1 },
      { x: 1, y: 2, type: "conveyor", dir: 1 },
      { x: 2, y: 2, type: "stamper", dir: 1 },
      { x: 3, y: 2, type: "heater", dir: 1 },
      { x: 4, y: 2, type: "conveyor", dir: 1 },
      { x: 5, y: 2, type: "conveyor", dir: 2 },
      { x: 1, y: 4, type: "conveyor", dir: 1 },
      { x: 2, y: 4, type: "stamper", dir: 1 },
      { x: 3, y: 4, type: "heater", dir: 1 },
      { x: 4, y: 4, type: "conveyor", dir: 1 },
      { x: 5, y: 4, type: "conveyor", dir: 0 },
      { x: 5, y: 3, type: "welder", dir: 1 }
    ]
  },
  {
    id: 4,
    name: "Blocked Bay",
    teaches: "Obstacle routing",
    brief: "Tooling blocks the straight shot. Route tempered plate around the bay.",
    target: "tempered",
    quota: 3,
    spawnLimit: 6,
    maxCycles: 56,
    inputs: [{ x: 0, y: 2, dir: 1 }],
    outputs: [{ x: 6, y: 2, dir: 3 }],
    blocks: [{ x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 2 }],
    solution: [
      { x: 1, y: 2, type: "conveyor", dir: 1 },
      { x: 2, y: 2, type: "conveyor", dir: 2 },
      { x: 2, y: 3, type: "conveyor", dir: 2 },
      { x: 2, y: 4, type: "stamper", dir: 2 },
      { x: 2, y: 5, type: "conveyor", dir: 1 },
      { x: 3, y: 5, type: "heater", dir: 1 },
      { x: 4, y: 5, type: "conveyor", dir: 1 },
      { x: 5, y: 5, type: "conveyor", dir: 0 },
      { x: 5, y: 4, type: "conveyor", dir: 0 },
      { x: 5, y: 3, type: "conveyor", dir: 0 },
      { x: 5, y: 2, type: "conveyor", dir: 1 }
    ]
  },
  {
    id: 5,
    name: "Offset Weld",
    teaches: "Uneven split branches",
    brief: "The north branch is longer. Keep both tempered streams feeding the welder.",
    target: "welded",
    quota: 2,
    spawnLimit: 8,
    maxCycles: 72,
    inputs: [{ x: 0, y: 4, dir: 1 }],
    outputs: [{ x: 6, y: 2, dir: 3 }],
    blocks: [{ x: 3, y: 4 }, { x: 4, y: 0 }],
    solution: [
      { x: 1, y: 4, type: "splitter", dir: 1 },
      { x: 1, y: 3, type: "conveyor", dir: 0 },
      { x: 1, y: 2, type: "conveyor", dir: 0 },
      { x: 1, y: 1, type: "stamper", dir: 1 },
      { x: 2, y: 1, type: "heater", dir: 1 },
      { x: 3, y: 1, type: "conveyor", dir: 1 },
      { x: 4, y: 1, type: "conveyor", dir: 2 },
      { x: 1, y: 5, type: "stamper", dir: 1 },
      { x: 2, y: 5, type: "heater", dir: 1 },
      { x: 3, y: 5, type: "conveyor", dir: 1 },
      { x: 4, y: 5, type: "conveyor", dir: 0 },
      { x: 4, y: 4, type: "conveyor", dir: 0 },
      { x: 4, y: 3, type: "conveyor", dir: 0 },
      { x: 4, y: 2, type: "welder", dir: 1 },
      { x: 5, y: 2, type: "conveyor", dir: 1 }
    ]
  },
  {
    id: 6,
    name: "Master Order",
    teaches: "Full line under obstacles",
    brief: "Stamp, temper, split, and weld around the blocked center. Ship welded assemblies.",
    target: "welded",
    quota: 3,
    spawnLimit: 10,
    maxCycles: 84,
    inputs: [{ x: 0, y: 3, dir: 1 }],
    outputs: [{ x: 6, y: 3, dir: 3 }],
    blocks: [{ x: 3, y: 3 }, { x: 2, y: 0 }, { x: 4, y: 6 }, { x: 6, y: 0 }],
    solution: [
      { x: 1, y: 3, type: "splitter", dir: 1 },
      { x: 1, y: 2, type: "stamper", dir: 0 },
      { x: 1, y: 1, type: "heater", dir: 1 },
      { x: 2, y: 1, type: "conveyor", dir: 1 },
      { x: 3, y: 1, type: "conveyor", dir: 1 },
      { x: 4, y: 1, type: "conveyor", dir: 2 },
      { x: 4, y: 2, type: "conveyor", dir: 2 },
      { x: 1, y: 4, type: "stamper", dir: 2 },
      { x: 1, y: 5, type: "heater", dir: 1 },
      { x: 2, y: 5, type: "conveyor", dir: 1 },
      { x: 3, y: 5, type: "conveyor", dir: 1 },
      { x: 4, y: 5, type: "conveyor", dir: 0 },
      { x: 4, y: 4, type: "conveyor", dir: 0 },
      { x: 4, y: 3, type: "welder", dir: 1 },
      { x: 5, y: 3, type: "conveyor", dir: 1 }
    ]
  }
];

function fixedCells(bp) {
  const set = new Set();
  for (const p of bp.inputs) set.add(idx(p.x, p.y));
  for (const p of bp.outputs) set.add(idx(p.x, p.y));
  for (const p of bp.blocks || []) set.add(idx(p.x, p.y));
  return set;
}

export function sanitizePlacements(bp, raw) {
  if (!Array.isArray(raw)) return [];
  const fixed = fixedCells(bp);
  const seen = new Set();
  const out = [];
  for (const p of raw.slice(0, 49)) {
    if (!p || typeof p !== "object") continue;
    const x = Math.floor(Number(p.x));
    const y = Math.floor(Number(p.y));
    const dir = Math.floor(Number(p.dir));
    const type = String(p.type || "");
    if (!inBounds(x, y)) continue;
    if (!PLACEABLE.includes(type)) continue;
    if (!Number.isInteger(dir) || dir < 0 || dir > 3) continue;
    const k = idx(x, y);
    if (fixed.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push({ x, y, type, dir });
  }
  return out;
}

function cellKind(bp, x, y) {
  if (bp.inputs.some((p) => p.x === x && p.y === y)) return "input";
  if (bp.outputs.some((p) => p.x === x && p.y === y)) return "output";
  if ((bp.blocks || []).some((p) => p.x === x && p.y === y)) return "block";
  return "floor";
}

export function simulate(bp, placements, opts = {}) {
  const placed = sanitizePlacements(bp, placements);
  const tiles = new Map();
  for (const p of placed) tiles.set(idx(p.x, p.y), { ...p, toggle: 0, held: 0 });

  const maxCycles = opts.maxCycles || bp.maxCycles || 60;
  const quota = bp.quota;
  const target = bp.target;
  const spawnLimit = bp.spawnLimit ?? 12;

  let items = [];
  let nextId = 1;
  let spawned = 0;
  let delivered = 0;
  let scrap = 0;
  let cycle = 0;
  const events = [];
  const history = [];

  const occupant = () => {
    const m = new Map();
    for (const it of items) m.set(idx(it.x, it.y), it);
    return m;
  };

  const snapshot = () => ({
    cycle,
    items: items.map((it) => ({ id: it.id, kind: it.kind, x: it.x, y: it.y })),
    delivered,
    scrap,
    spawned,
    buffers: [...tiles.values()].filter((t) => t.type === "welder").map((t) => ({ x: t.x, y: t.y, held: t.held })),
    toggles: [...tiles.values()].filter((t) => t.type === "splitter").map((t) => ({ x: t.x, y: t.y, toggle: t.toggle }))
  });

  history.push(snapshot());

  while (cycle < maxCycles && delivered < quota) {
    cycle++;
    const cycleEvents = [];

    // 1. Spawn onto the input's facing cell when it is free.
    for (const inp of bp.inputs) {
      if (spawned >= spawnLimit) break;
      const tx = inp.x + DX[inp.dir];
      const ty = inp.y + DY[inp.dir];
      if (!inBounds(tx, ty)) continue;
      const kind = cellKind(bp, tx, ty);
      if (kind === "block" || kind === "input") continue;
      const occ = occupant();
      if (occ.has(idx(tx, ty))) continue;
      if (kind === "output") {
        spawned++;
        scrap++;
        cycleEvents.push({ type: "scrap", x: tx, y: ty, kind: "raw" });
        continue;
      }
      items.push({ id: nextId++, kind: "raw", x: tx, y: ty });
      spawned++;
      cycleEvents.push({ type: "spawn", x: tx, y: ty });
    }

    // 2. Process machines.
    for (const it of items) {
      const tile = tiles.get(idx(it.x, it.y));
      if (!tile) continue;
      if (tile.type === "stamper" && it.kind === "raw") {
        it.kind = "plate";
        cycleEvents.push({ type: "stamp", x: it.x, y: it.y, id: it.id });
      } else if (tile.type === "heater" && it.kind === "plate") {
        it.kind = "tempered";
        cycleEvents.push({ type: "heat", x: it.x, y: it.y, id: it.id });
      }
    }
    // Welders absorb tempered plates.
    const absorbed = new Set();
    for (const tile of tiles.values()) {
      if (tile.type !== "welder") continue;
      const it = items.find((q) => q.x === tile.x && q.y === tile.y && !absorbed.has(q.id));
      if (it && it.kind === "tempered") {
        absorbed.add(it.id);
        tile.held += 1;
        cycleEvents.push({ type: "weld-in", x: tile.x, y: tile.y, held: tile.held });
      }
      if (tile.held >= 2 && !items.some((q) => q.x === tile.x && q.y === tile.y && !absorbed.has(q.id))) {
        tile.held -= 2;
        items.push({ id: nextId++, kind: "welded", x: tile.x, y: tile.y });
        cycleEvents.push({ type: "weld", x: tile.x, y: tile.y });
      }
    }
    if (absorbed.size) items = items.filter((it) => !absorbed.has(it.id));

    // 3. Propose moves.
    const occ = occupant();
    const proposals = new Map(); // item id -> {x,y,deliver} | null
    const splitChoice = new Map();

    for (const it of items) {
      const tile = tiles.get(idx(it.x, it.y));
      if (!tile) { proposals.set(it.id, null); continue; }
      let dirs = [];
      if (tile.type === "splitter") {
        const left = (tile.dir + 3) % 4;
        const right = (tile.dir + 1) % 4;
        const first = tile.toggle === 0 ? left : right;
        const second = tile.toggle === 0 ? right : left;
        const open = (d) => {
          const nx = it.x + DX[d], ny = it.y + DY[d];
          if (!inBounds(nx, ny)) return false;
          const ck = cellKind(bp, nx, ny);
          return ck !== "block" && ck !== "input";
        };
        if (open(first)) dirs = [first];
        else if (open(second)) dirs = [second];
        splitChoice.set(it.id, dirs[0]);
      } else {
        dirs = [tile.dir];
      }
      if (!dirs.length) { proposals.set(it.id, null); continue; }
      const d = dirs[0];
      const nx = it.x + DX[d];
      const ny = it.y + DY[d];
      if (!inBounds(nx, ny)) { proposals.set(it.id, null); continue; }
      const ck = cellKind(bp, nx, ny);
      if (ck === "block" || ck === "input") { proposals.set(it.id, null); continue; }
      proposals.set(it.id, { x: nx, y: ny, deliver: ck === "output" });
    }

    const claims = new Map();
    for (const it of items) {
      const pr = proposals.get(it.id);
      if (!pr || pr.deliver) continue;
      const k = idx(pr.x, pr.y);
      claims.set(k, (claims.get(k) || 0) + 1);
    }

    const memo = new Map();
    function canMove(it, visiting) {
      if (memo.has(it.id)) return memo.get(it.id);
      const pr = proposals.get(it.id);
      if (!pr) { memo.set(it.id, false); return false; }
      if (pr.deliver) { memo.set(it.id, true); return true; }
      const k = idx(pr.x, pr.y);
      if ((claims.get(k) || 0) > 1) { memo.set(it.id, false); return false; }
      const other = occ.get(k);
      if (!other) { memo.set(it.id, true); return true; }
      if (other.id === it.id) { memo.set(it.id, false); return false; }
      if (visiting.has(other.id)) { memo.set(it.id, true); return true; }
      visiting.add(it.id);
      const ok = canMove(other, visiting);
      memo.set(it.id, ok);
      return ok;
    }

    const moving = new Set();
    for (const it of items) {
      if (canMove(it, new Set([it.id]))) moving.add(it.id);
    }

    const deliveredNow = [];
    const nextItems = [];
    for (const it of items) {
      if (!moving.has(it.id)) { nextItems.push(it); continue; }
      const tile = tiles.get(idx(it.x, it.y));
      if (tile && tile.type === "splitter") tile.toggle = tile.toggle === 0 ? 1 : 0;
      const pr = proposals.get(it.id);
      if (pr.deliver) {
        deliveredNow.push(it);
        if (it.kind === target) {
          delivered++;
          cycleEvents.push({ type: "deliver", x: pr.x, y: pr.y, kind: it.kind });
        } else {
          scrap++;
          cycleEvents.push({ type: "scrap", x: pr.x, y: pr.y, kind: it.kind });
        }
      } else {
        it.x = pr.x;
        it.y = pr.y;
        nextItems.push(it);
        cycleEvents.push({ type: "move", id: it.id, x: it.x, y: it.y });
      }
    }
    items = nextItems;

    events.push({ cycle, events: cycleEvents });
    history.push(snapshot());
  }

  const solved = delivered >= quota;
  return {
    solved,
    delivered,
    scrap,
    spawned,
    cycles: cycle,
    tiles: placed.length,
    quota,
    target,
    history,
    events,
    checksum: stateChecksum({ delivered, scrap, cycles: cycle, items: items.map((i) => [i.x, i.y, i.kind]) })
  };
}

export function scoreRun(bp, result) {
  const tiles = result.tiles;
  const cycles = result.cycles;
  let stars = 0;
  if (result.solved) {
    stars = 1;
    if (tiles <= bp.parTiles) stars++;
    if (cycles <= bp.parCycles) stars++;
  }
  const score = result.solved
    ? stars * 1000 + Math.max(0, bp.parTiles - tiles) * 40 + Math.max(0, (bp.maxCycles || 60) - cycles) * 8 + result.delivered * 25 - result.scrap * 15
    : Math.max(0, result.delivered * 40 - result.scrap * 10);
  return {
    stars,
    score: Math.max(0, Math.round(score)),
    tiles,
    cycles,
    parTiles: bp.parTiles,
    parCycles: bp.parCycles,
    underTiles: tiles <= bp.parTiles,
    underCycles: cycles <= bp.parCycles
  };
}

function withPar(bp) {
  const out = clone(bp);
  const res = simulate(out, out.solution);
  if (!res.solved) {
    out.parTiles = out.solution.length;
    out.parCycles = out.maxCycles;
    out.solutionSolved = false;
    out.solutionCycles = res.cycles;
    out.solutionDelivered = res.delivered;
  } else {
    out.parTiles = out.solution.length;
    out.parCycles = res.cycles;
    out.solutionSolved = true;
    out.solutionCycles = res.cycles;
  }
  return out;
}

export const CAMPAIGN = RAW_CAMPAIGN.map(withPar);

export function getCampaignBlueprint(id) {
  const n = Math.floor(Number(id) || 1);
  return CAMPAIGN.find((b) => b.id === n) || null;
}

export function getDailyBlueprint(dateStr = utcDateKey()) {
  const { seed, rng } = dailySeed(dateStr, "forgeline-daily");
  const base = CAMPAIGN[Math.floor(rng() * CAMPAIGN.length)];
  const turns = Math.floor(rng() * 4);
  const mirror = rng() > 0.5;
  const bp = transformBlueprint(base, turns, mirror);
  bp.id = "daily";
  bp.mode = "daily";
  bp.date = dateStr;
  bp.seed = seed;
  bp.name = "Daily Order · " + base.name;
  bp.sourceId = base.id;
  const measured = withPar(bp);
  measured.date = dateStr;
  measured.seed = seed;
  measured.mode = "daily";
  measured.sourceId = base.id;
  measured.name = bp.name;
  return measured;
}

export function getEndlessBlueprint(round = 1, seed = "quota") {
  const r = Math.max(1, Math.min(40, Math.floor(Number(round) || 1)));
  const { rng, seed: hashed } = dailySeed("2026-01-01", "forgeline-endless::" + seed + "::" + r);
  const base = CAMPAIGN[(r - 1) % CAMPAIGN.length];
  const turns = Math.floor(rng() * 4);
  const mirror = rng() > 0.5;
  const bp = transformBlueprint(base, turns, mirror);
  const extra = Math.floor((r - 1) / CAMPAIGN.length);
  bp.quota = base.quota + extra;
  bp.spawnLimit = base.spawnLimit + extra * (base.target === "welded" ? 2 : 1) + 2;
  bp.maxCycles = base.maxCycles + extra * 16 + 8;
  bp.id = r;
  bp.round = r;
  bp.mode = "endless";
  bp.seed = hashed;
  bp.name = "Quota " + String(r).padStart(2, "0") + " · " + base.name;
  bp.sourceId = base.id;
  const measured = withPar(bp);
  measured.round = r;
  measured.mode = "endless";
  measured.quota = bp.quota;
  measured.spawnLimit = bp.spawnLimit;
  measured.maxCycles = bp.maxCycles;
  measured.name = bp.name;
  measured.sourceId = base.id;
  return measured;
}

export function shareRows(bp, placements) {
  const placed = sanitizePlacements(bp, placements);
  const map = new Map(placed.map((p) => [idx(p.x, p.y), p]));
  const glyph = { conveyor: "▸", splitter: "⑂", stamper: "▣", heater: "♨", welder: "⊕" };
  const rows = [];
  for (let y = 0; y < SIZE; y++) {
    let row = "";
    for (let x = 0; x < SIZE; x++) {
      const ck = cellKind(bp, x, y);
      if (ck === "input") row += "▶";
      else if (ck === "output") row += "◎";
      else if (ck === "block") row += "■";
      else if (map.has(idx(x, y))) row += glyph[map.get(idx(x, y)).type] || "·";
      else row += "·";
    }
    rows.push(row);
  }
  return rows;
}

export function buildShareCard(bp, placements, result, scoring, dateStr) {
  return formatShareCard({
    title: "ForgeLine",
    dateStr: dateStr || bp.date || "",
    mode: "DAILY ORDER",
    score: scoring.score,
    stars: scoring.stars,
    gridRows: shareRows(bp, placements),
    moves: result.tiles,
    par: bp.parTiles,
    tag: "CYCLES " + result.cycles + "/" + bp.parCycles + " · " + String(bp.target).toUpperCase()
  });
}

export function publicBlueprint(bp) {
  const c = clone(bp);
  return c;
}
