// TowerPulse isomorphic engine — deterministic kinetic tower defense.
// Maze Gates (toggle open/closed) and turrets reshape enemy BFS flow fields live, mid-wave.
// Runs identically in Node (server replay / verification) and the browser.

export const W = 9;
export const H = 12;
export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;

export const TURRETS = {
  rail: { id: "rail", name: "RAIL", cost: 45, range: 3.3, damage: 24, cooldown: 0.95, desc: "Long-range kinetic slug. Single target." },
  pulse: { id: "pulse", name: "PULSE", cost: 55, range: 2.15, damage: 10, cooldown: 1.05, splash: true, desc: "Radial shock ring. Hits every enemy in range." },
  cryo: { id: "cryo", name: "CRYO", cost: 35, range: 2.7, damage: 4, cooldown: 0.65, slow: 0.5, slowTime: 1.8, desc: "Chill beam. Halves enemy speed." }
};
export const GATE_COST = 15;
export const SELL_REFUND = 0.6;
export const GATE_COOLDOWN = 0.3;

export const ENEMIES = {
  pulse: { id: "pulse", hp: 30, speed: 1.35, reward: 6, leak: 1, r: 0.3 },
  runner: { id: "runner", hp: 17, speed: 2.35, reward: 5, leak: 1, r: 0.24 },
  armor: { id: "armor", hp: 95, speed: 0.82, reward: 13, leak: 2, r: 0.36 },
  splitter: { id: "splitter", hp: 46, speed: 1.15, reward: 8, leak: 1, r: 0.32, splits: 2 }
};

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

export const SECTORS = [
  {
    sector: 1, name: "INTAKE YARD", sub: "Learn the gates", credits: 150, core: 20,
    map: [
      "....S....",
      ".........",
      ".........",
      "..##..##.",
      ".........",
      ".........",
      ".........",
      "..##..##.",
      ".........",
      ".........",
      ".........",
      "....C...."
    ],
    waves: [
      [["pulse", 6, 0.9]],
      [["pulse", 8, 0.8], ["runner", 3, 0.6]],
      [["runner", 8, 0.55], ["pulse", 6, 0.8]],
      [["pulse", 10, 0.7], ["armor", 2, 2.2]]
    ]
  },
  {
    sector: 2, name: "SWITCHBACK", sub: "Serpentine baffles", credits: 160, core: 20,
    map: [
      "S........",
      ".........",
      ".#######.",
      ".........",
      ".........",
      ".#######.",
      ".........",
      ".........",
      ".#######.",
      ".........",
      ".........",
      "........C"
    ],
    waves: [
      [["pulse", 8, 0.8]],
      [["runner", 8, 0.5], ["pulse", 5, 0.8]],
      [["pulse", 8, 0.7], ["armor", 2, 2.0]],
      [["runner", 10, 0.45], ["armor", 3, 1.8]],
      [["pulse", 12, 0.55], ["armor", 3, 1.6]]
    ]
  },
  {
    sector: 3, name: "TWIN CONDUITS", sub: "Pick a lane", credits: 170, coreHp: 20,
    map: [
      "....S....",
      "....#....",
      ".##.#.##.",
      ".##.#.##.",
      ".........",
      ".........",
      ".##.#.##.",
      ".##.#.##.",
      ".........",
      ".........",
      "....#....",
      "....C...."
    ],
    waves: [
      [["pulse", 8, 0.75]],
      [["runner", 10, 0.5]],
      [["splitter", 3, 1.6], ["pulse", 6, 0.7]],
      [["armor", 3, 1.8], ["runner", 8, 0.5]],
      [["splitter", 4, 1.4], ["armor", 3, 1.6], ["pulse", 8, 0.6]]
    ]
  },
  {
    sector: 4, name: "CROSSFEED", sub: "Central reactor island", credits: 180, core: 18,
    map: [
      "S........",
      ".........",
      "...###...",
      "...###...",
      ".........",
      ".........",
      "..#####..",
      ".........",
      ".........",
      "...###...",
      ".........",
      "........C"
    ],
    waves: [
      [["runner", 10, 0.5]],
      [["pulse", 10, 0.6], ["splitter", 2, 1.5]],
      [["armor", 4, 1.6], ["runner", 8, 0.45]],
      [["splitter", 5, 1.2], ["pulse", 8, 0.6]],
      [["armor", 5, 1.4], ["splitter", 4, 1.2], ["runner", 10, 0.4]]
    ]
  },
  {
    sector: 5, name: "PRESSURE LOCK", sub: "Narrow choke valves", credits: 190, core: 18,
    map: [
      "........S",
      ".........",
      "####.####",
      ".........",
      ".##...##.",
      ".........",
      "###.#.###",
      ".........",
      ".##...##.",
      ".........",
      "####.####",
      "C........"
    ],
    waves: [
      [["pulse", 10, 0.6]],
      [["runner", 12, 0.42]],
      [["splitter", 4, 1.3], ["armor", 3, 1.6]],
      [["armor", 5, 1.3], ["runner", 10, 0.4]],
      [["splitter", 6, 1.0], ["armor", 4, 1.3]],
      [["pulse", 14, 0.45], ["armor", 5, 1.2], ["runner", 8, 0.4]]
    ]
  },
  {
    sector: 6, name: "CORE SPIRE", sub: "Final lattice", credits: 210, core: 16,
    map: [
      "S.......S",
      ".........",
      ".##.#.##.",
      ".##.#.##.",
      ".........",
      "##..#..##",
      ".........",
      ".........",
      "##..#..##",
      ".##.#.##.",
      ".........",
      "....C...."
    ],
    waves: [
      [["pulse", 12, 0.55]],
      [["runner", 14, 0.4]],
      [["splitter", 5, 1.1], ["armor", 3, 1.5]],
      [["armor", 6, 1.2], ["runner", 12, 0.38]],
      [["splitter", 6, 1.0], ["armor", 5, 1.2], ["pulse", 10, 0.5]],
      [["armor", 8, 1.0], ["splitter", 6, 0.9], ["runner", 14, 0.35]]
    ]
  }
];

function parseMap(rows) {
  if (rows.length !== H) throw new Error("map height");
  const terrain = new Array(W * H).fill(0); // 0 floor, 1 rock
  const spawns = [];
  let core = -1;
  for (let y = 0; y < H; y++) {
    if (rows[y].length !== W) throw new Error("map width at row " + y);
    for (let x = 0; x < W; x++) {
      const ch = rows[y][x];
      const i = y * W + x;
      if (ch === "#") terrain[i] = 1;
      else if (ch === "S") spawns.push(i);
      else if (ch === "C") core = i;
    }
  }
  if (!spawns.length || core < 0) throw new Error("map needs spawn and core");
  return { terrain, spawns, core };
}

function expandWaves(waves, hpMul = 1, speedMul = 1) {
  return waves.map((groups) => {
    const spawns = [];
    let t = 0.8;
    for (const [type, count, interval] of groups) {
      for (let k = 0; k < count; k++) {
        spawns.push({ t, type });
        t += interval;
      }
      t += 0.6;
    }
    spawns.sort((a, b) => a.t - b.t);
    return { spawns, hpMul, speedMul };
  });
}

export function getCampaignLevel(sector) {
  const spec = SECTORS.find((s) => s.sector === sector);
  if (!spec) return null;
  const m = parseMap(spec.map);
  return {
    mode: "campaign", key: "campaign:" + sector, sector, name: spec.name, sub: spec.sub,
    w: W, h: H, ...m, credits: spec.credits, coreHp: spec.coreHp ?? spec.core,
    waves: expandWaves(spec.waves, 1 + (sector - 1) * 0.08),
    endless: false
  };
}

function genMap(rng, density) {
  const rows = [];
  for (let y = 0; y < H; y++) rows.push(new Array(W).fill("."));
  const sx = Math.floor(rng() * W);
  rows[0][sx] = "S";
  if (rng() < 0.5) rows[0][Math.floor(rng() * W)] = "S";
  rows[0][sx] = "S";
  rows[H - 1][Math.floor(rng() * W)] = "C";
  // symmetric rock clusters
  const clusters = 3 + Math.floor(rng() * 4);
  for (let c = 0; c < clusters; c++) {
    const cw = 1 + Math.floor(rng() * 3);
    const ch = 1 + Math.floor(rng() * 2);
    const x0 = Math.floor(rng() * (Math.ceil(W / 2) - cw + 1));
    const y0 = 2 + Math.floor(rng() * (H - 4 - ch));
    for (let y = y0; y < y0 + ch; y++) {
      for (let x = x0; x < x0 + cw; x++) {
        if (rng() < density + 0.35) {
          if (rows[y][x] === ".") rows[y][x] = "#";
          const mx = W - 1 - x;
          if (rows[y][mx] === ".") rows[y][mx] = "#";
        }
      }
    }
  }
  return rows.map((r) => r.join(""));
}

function genWaves(rng, count, base, growth) {
  const waves = [];
  for (let i = 0; i < count; i++) {
    const groups = [];
    const n = Math.round(base + i * growth);
    groups.push(["pulse", Math.max(4, Math.round(n * 0.6)), Math.max(0.4, 0.8 - i * 0.04)]);
    if (i >= 1) groups.push(["runner", Math.round(n * 0.5), Math.max(0.32, 0.55 - i * 0.02)]);
    if (i >= 2) groups.push(["splitter", 1 + Math.floor(i / 2), 1.3]);
    if (i >= 2 || rng() < 0.3) groups.push(["armor", 1 + Math.floor(i / 1.5), 1.6]);
    waves.push(groups);
  }
  return waves;
}

function connected(level) {
  const dist = bfsFromCore(level.terrain, level.core, () => false);
  return level.spawns.every((s) => dist[s] >= 0);
}

export function getDailyLevel(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32(hashString("towerpulse-daily:" + date + ":" + attempt));
    const rows = genMap(rng, 0.45);
    const m = parseMap(rows);
    const level = {
      mode: "daily", key: "daily:" + date, date, sector: 0, name: "DAILY WAVE", sub: date,
      w: W, h: H, ...m, credits: 175, coreHp: 18,
      waves: expandWaves(genWaves(rng, 6, 8, 2.2), 1.15),
      endless: false, map: rows
    };
    if (connected(level)) return level;
  }
  const spec = SECTORS[3];
  const m = parseMap(spec.map);
  return { mode: "daily", key: "daily:" + date, date, sector: 0, name: "DAILY WAVE", sub: date, w: W, h: H, ...m, credits: 175, coreHp: 18, waves: expandWaves(spec.waves, 1.15), endless: false, map: spec.map };
}

export function getEndlessLevel(seed = "swarm") {
  const s = /^[a-zA-Z0-9_-]{1,40}$/.test(seed) ? seed : "swarm";
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32(hashString("towerpulse-endless:" + s + ":" + attempt));
    const rows = genMap(rng, 0.4);
    const m = parseMap(rows);
    const level = {
      mode: "endless", key: "endless:" + s, seed: s, sector: 0, name: "ENDLESS SWARM", sub: "SEED " + s.toUpperCase(),
      w: W, h: H, ...m, credits: 170, coreHp: 20,
      waves: [], endless: true, map: rows
    };
    if (connected(level)) return level;
  }
  const spec = SECTORS[1];
  return { mode: "endless", key: "endless:" + s, seed: s, sector: 0, name: "ENDLESS SWARM", sub: "SEED " + s.toUpperCase(), w: W, h: H, ...parseMap(spec.map), credits: 170, coreHp: 20, waves: [], endless: true, map: spec.map };
}

export function endlessWave(level, index) {
  const rng = mulberry32(hashString("towerpulse-endless-wave:" + (level.seed || "swarm") + ":" + index));
  const groups = genWaves(rng, index + 1, 7, 1.8)[index];
  return expandWaves([groups], 1 + index * 0.14, Math.min(1.5, 1 + index * 0.015))[0];
}

export function serializeLevel(level) {
  return JSON.parse(JSON.stringify(level));
}

// ---------- pathing ----------
const DIRS = [[0, 1], [1, 0], [-1, 0], [0, -1]];

export function bfsFromCore(terrain, core, blocked) {
  const n = W * H;
  const dist = new Int32Array(n).fill(-1);
  const q = [core];
  dist[core] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi];
    const cx = c % W, cy = (c - cx) / W;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (dist[ni] >= 0 || terrain[ni] === 1 || blocked(ni)) continue;
      dist[ni] = dist[c] + 1;
      q.push(ni);
    }
  }
  return dist;
}

// ---------- game state ----------
export function createGame(level) {
  const g = {
    level,
    tick: 0,
    time: 0,
    phase: "build", // build | wave | won | lost
    waveIndex: 0,
    credits: level.credits,
    coreHp: level.coreHp,
    coreMax: level.coreHp,
    cells: new Array(W * H).fill(null), // null | {kind:'turret', type, cd, cool} | {kind:'gate', open, cool}
    enemies: [],
    nextId: 1,
    spawnCursor: 0,
    waveTime: 0,
    currentWave: null,
    kills: 0,
    leaked: 0,
    gateToggles: 0,
    reroutes: 0,
    earned: 0,
    shots: [],
    events: [],
    flowVersion: 0,
    dist: null
  };
  recomputeFlow(g);
  return g;
}

export function isBlockedCell(g, i) {
  const c = g.cells[i];
  if (!c) return false;
  if (c.kind === "turret") return true;
  return !c.open;
}

export function recomputeFlow(g) {
  g.dist = bfsFromCore(g.level.terrain, g.level.core, (i) => isBlockedCell(g, i));
  g.flowVersion++;
}

export function allSpawnsReachable(g) {
  return g.level.spawns.every((s) => g.dist[s] >= 0);
}

export function tracePath(g, from) {
  const path = [from];
  let c = from;
  let guard = 0;
  while (c !== g.level.core && guard++ < W * H) {
    const n = bestNeighbor(g, c, -1);
    if (n < 0) break;
    path.push(n);
    c = n;
  }
  return path;
}

function bestNeighbor(g, c, prefer) {
  const cx = c % W, cy = (c - cx) / W;
  let best = -1, bestD = Infinity;
  const order = prefer >= 0 ? [prefer, ...DIRS.map((_, k) => k).filter((k) => k !== prefer)] : [0, 1, 2, 3];
  for (const k of order) {
    const [dx, dy] = DIRS[k];
    const nx = cx + dx, ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const ni = ny * W + nx;
    const d = g.dist[ni];
    if (d < 0) continue;
    if (g.level.terrain[ni] === 1 || isBlockedCell(g, ni)) continue;
    if (d < bestD) { bestD = d; best = ni; }
  }
  if (best >= 0 && g.dist[c] >= 0 && bestD >= g.dist[c] && c !== g.level.core) {
    // current cell might be unreachable from core? shouldn't happen
  }
  return best;
}

function dirIndex(from, to) {
  const fx = from % W, fy = (from - fx) / W, tx = to % W, ty = (to - tx) / W;
  return DIRS.findIndex(([dx, dy]) => fx + dx === tx && fy + dy === ty);
}

function enemyCells(g) {
  const set = new Set();
  for (const e of g.enemies) {
    if (e.dead) continue;
    set.add(e.cell);
    if (e.next >= 0) set.add(e.next);
  }
  return set;
}

export function cellBuildable(g, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return false;
  const i = y * W + x;
  if (g.level.terrain[i] === 1) return false;
  if (i === g.level.core || g.level.spawns.includes(i)) return false;
  return true;
}

export function applyAction(g, action) {
  if (!action || typeof action !== "object") return { ok: false, reason: "bad action" };
  if (g.phase === "won" || g.phase === "lost") return { ok: false, reason: "run over" };
  const x = action.x, y = action.y;
  const i = Number.isInteger(x) && Number.isInteger(y) ? y * W + x : -1;
  if (action.type === "start") {
    if (g.phase !== "build") return { ok: false, reason: "wave already running" };
    startWave(g);
    return { ok: true };
  }
  if (action.type === "place") {
    if (!cellBuildable(g, x, y)) return { ok: false, reason: "cannot build here" };
    if (g.cells[i]) return { ok: false, reason: "occupied" };
    if (enemyCells(g).has(i)) return { ok: false, reason: "enemy on cell" };
    if (action.kind === "gate") {
      if (g.credits < GATE_COST) return { ok: false, reason: "not enough credits" };
      g.cells[i] = { kind: "gate", open: false, cool: 0 };
      recomputeFlow(g);
      if (!allSpawnsReachable(g)) {
        g.cells[i] = null;
        recomputeFlow(g);
        return { ok: false, reason: "gate would seal the core path" };
      }
      g.credits -= GATE_COST;
      rerouteEnemies(g);
      return { ok: true };
    }
    const t = TURRETS[action.kind];
    if (!t) return { ok: false, reason: "unknown turret" };
    if (g.credits < t.cost) return { ok: false, reason: "not enough credits" };
    g.cells[i] = { kind: "turret", type: t.id, cd: 0.2, cool: 0 };
    recomputeFlow(g);
    if (!allSpawnsReachable(g)) {
      g.cells[i] = null;
      recomputeFlow(g);
      return { ok: false, reason: "turret would seal the core path" };
    }
    g.credits -= t.cost;
    rerouteEnemies(g);
    return { ok: true };
  }
  if (action.type === "toggle") {
    const c = i >= 0 ? g.cells[i] : null;
    if (!c || c.kind !== "gate") return { ok: false, reason: "no gate here" };
    if (c.cool > 0) return { ok: false, reason: "gate cycling" };
    if (c.open) {
      if (enemyCells(g).has(i)) return { ok: false, reason: "enemy in gate" };
      c.open = false;
      recomputeFlow(g);
      if (!allSpawnsReachable(g)) {
        c.open = true;
        recomputeFlow(g);
        return { ok: false, reason: "gate would seal the core path" };
      }
    } else {
      c.open = true;
      recomputeFlow(g);
    }
    c.cool = GATE_COOLDOWN;
    g.gateToggles++;
    rerouteEnemies(g);
    return { ok: true };
  }
  if (action.type === "sell") {
    const c = i >= 0 ? g.cells[i] : null;
    if (!c) return { ok: false, reason: "nothing to sell" };
    const cost = c.kind === "gate" ? GATE_COST : TURRETS[c.type].cost;
    g.cells[i] = null;
    g.credits += Math.floor(cost * SELL_REFUND);
    recomputeFlow(g);
    rerouteEnemies(g);
    return { ok: true };
  }
  return { ok: false, reason: "unknown action" };
}

function rerouteEnemies(g) {
  let changed = 0;
  for (const e of g.enemies) {
    if (e.dead || e.next < 0) continue;
    // If the committed next cell is still on a shortest route, keep it; otherwise re-decide.
    const ni = e.next;
    const blockedNext = g.level.terrain[ni] === 1 || isBlockedCell(g, ni);
    if (blockedNext) {
      // turn back toward the cell we came from
      const from = e.cell;
      e.cell = ni;
      e.next = from;
      e.t = 1 - e.t;
      changed++;
      continue;
    }
    if (e.t < 0.5) {
      const best = bestNeighbor(g, e.cell, dirIndex(e.cell, e.next));
      if (best >= 0 && best !== e.next && g.dist[best] < g.dist[ni]) {
        e.next = best;
        changed++;
      }
    }
  }
  if (changed) g.reroutes += changed;
}

function startWave(g) {
  const lvl = g.level;
  if (!lvl.endless && g.waveIndex >= lvl.waves.length) return;
  g.currentWave = lvl.endless ? endlessWave(lvl, g.waveIndex) : lvl.waves[g.waveIndex];
  g.spawnCursor = 0;
  g.waveTime = 0;
  g.phase = "wave";
  g.events.push({ type: "wave", wave: g.waveIndex + 1 });
}

function spawnEnemy(g, type, at, hpMul, speedMul) {
  const spec = ENEMIES[type];
  const hp = Math.round(spec.hp * hpMul);
  const e = {
    id: g.nextId++, type, hp, maxHp: hp, cell: at, next: -1, t: 0,
    speed: spec.speed * speedMul, slow: 0, slowFactor: 1, dead: false, dist: 0, flash: 0
  };
  e.next = bestNeighbor(g, at, -1);
  g.enemies.push(e);
  return e;
}

export function stepGame(g, dt = DT) {
  if (g.phase !== "wave") {
    // cooldowns still settle between waves
    for (const c of g.cells) if (c && c.cool > 0) c.cool = Math.max(0, c.cool - dt);
    return;
  }
  g.tick++;
  g.time += dt;
  g.waveTime += dt;
  const wave = g.currentWave;
  while (g.spawnCursor < wave.spawns.length && wave.spawns[g.spawnCursor].t <= g.waveTime) {
    const s = wave.spawns[g.spawnCursor++];
    const at = g.level.spawns[(g.nextId + g.spawnCursor) % g.level.spawns.length];
    spawnEnemy(g, s.type, at, wave.hpMul, wave.speedMul);
  }

  for (const c of g.cells) if (c && c.cool > 0) c.cool = Math.max(0, c.cool - dt);

  // movement
  for (const e of g.enemies) {
    if (e.dead) continue;
    if (e.slow > 0) { e.slow -= dt; if (e.slow <= 0) e.slowFactor = 1; }
    if (e.flash > 0) e.flash -= dt;
    if (e.cell === g.level.core) { leak(g, e); continue; }
    if (e.next < 0) e.next = bestNeighbor(g, e.cell, -1);
    if (e.next < 0) continue;
    let move = e.speed * e.slowFactor * dt;
    while (move > 0 && !e.dead) {
      const remain = 1 - e.t;
      if (move < remain) { e.t += move; e.dist += move; move = 0; break; }
      move -= remain;
      e.dist += remain;
      e.cell = e.next;
      e.t = 0;
      if (e.cell === g.level.core) { leak(g, e); break; }
      e.next = bestNeighbor(g, e.cell, -1);
      if (e.next < 0) break;
    }
  }

  // turrets
  for (let i = 0; i < g.cells.length; i++) {
    const c = g.cells[i];
    if (!c || c.kind !== "turret") continue;
    c.cd -= dt;
    if (c.cd > 0) continue;
    const spec = TURRETS[c.type];
    const tx = (i % W) + 0.5, ty = Math.floor(i / W) + 0.5;
    const inRange = [];
    for (const e of g.enemies) {
      if (e.dead) continue;
      const p = enemyPos(e);
      const d = Math.hypot(p.x - tx, p.y - ty);
      if (d <= spec.range + 0.15) inRange.push({ e, d });
    }
    if (!inRange.length) { c.cd = 0; continue; }
    c.cd = spec.cooldown;
    if (spec.splash) {
      for (const { e } of inRange) damage(g, e, spec.damage);
      g.shots.push({ type: "pulse", x: tx, y: ty, r: spec.range, life: 0.28 });
    } else {
      // target the enemy closest to the core (largest path progress)
      inRange.sort((a, b) => b.e.dist - a.e.dist || a.e.id - b.e.id);
      const target = inRange[0].e;
      damage(g, target, spec.damage);
      if (spec.slow) { target.slow = spec.slowTime; target.slowFactor = spec.slow; }
      const p = enemyPos(target);
      g.shots.push({ type: c.type, x: tx, y: ty, x2: p.x, y2: p.y, life: 0.12 });
    }
  }

  for (const s of g.shots) s.life -= dt;
  g.shots = g.shots.filter((s) => s.life > 0);
  g.enemies = g.enemies.filter((e) => !e.dead);

  if (g.coreHp <= 0) {
    g.coreHp = 0;
    g.phase = "lost";
    g.events.push({ type: "lost" });
    return;
  }
  if (g.spawnCursor >= wave.spawns.length && g.enemies.length === 0) {
    g.waveIndex++;
    g.credits += 20 + g.waveIndex * 5;
    if (!g.level.endless && g.waveIndex >= g.level.waves.length) {
      g.phase = "won";
      g.events.push({ type: "won" });
    } else {
      g.phase = "build";
      g.events.push({ type: "clear", wave: g.waveIndex });
    }
  }
}

function leak(g, e) {
  e.dead = true;
  g.leaked++;
  g.coreHp -= ENEMIES[e.type].leak;
  g.events.push({ type: "leak", id: e.id });
}

function damage(g, e, dmg) {
  if (e.dead) return;
  e.hp -= dmg;
  e.flash = 0.1;
  if (e.hp <= 0) {
    e.dead = true;
    g.kills++;
    const reward = ENEMIES[e.type].reward;
    g.credits += reward;
    g.earned += reward;
    g.events.push({ type: "kill", x: enemyPos(e).x, y: enemyPos(e).y, kind: e.type });
    const spec = ENEMIES[e.type];
    if (spec.splits) {
      for (let k = 0; k < spec.splits; k++) {
        const child = spawnEnemy(g, "runner", e.cell, g.currentWave ? g.currentWave.hpMul : 1, g.currentWave ? g.currentWave.speedMul : 1);
        child.next = e.next;
        child.t = e.t;
        child.dist = e.dist;
      }
    }
  }
}

export function enemyPos(e) {
  const cx = (e.cell % W) + 0.5, cy = Math.floor(e.cell / W) + 0.5;
  if (e.next < 0) return { x: cx, y: cy };
  const nx = (e.next % W) + 0.5, ny = Math.floor(e.next / W) + 0.5;
  return { x: cx + (nx - cx) * e.t, y: cy + (ny - cy) * e.t };
}

export function scoreGame(g) {
  const wavesCleared = g.phase === "won" ? g.waveIndex : g.waveIndex;
  const base = g.kills * 10 + wavesCleared * 150 + g.coreHp * 25 + g.gateToggles * 4;
  const stars = g.phase !== "won" ? 0 : g.coreHp >= g.coreMax ? 3 : g.coreHp >= g.coreMax * 0.5 ? 2 : 1;
  return { score: Math.max(0, Math.round(base)), stars, wavesCleared, kills: g.kills, coreHp: g.coreHp, leaked: g.leaked, gateToggles: g.gateToggles, reroutes: g.reroutes };
}

export function buildShareCard(level, g, scoring) {
  const total = level.waves.length;
  const bars = Array.from({ length: total }, (_, i) => (i < scoring.wavesCleared ? "▰" : "▱")).join("");
  return [
    "TOWERPULSE · DAILY WAVE " + (level.date || ""),
    bars + "  " + scoring.wavesCleared + "/" + total,
    "CORE " + "◆".repeat(Math.max(0, g.coreHp)) + "◇".repeat(Math.max(0, g.coreMax - g.coreHp)),
    "KILLS " + g.kills + " · GATE FLIPS " + g.gateToggles + " · SCORE " + scoring.score
  ].join("\n");
}

// ---------- deterministic bot (verification + demo) ----------
// Builds a maze of gates along the flow, places turrets beside the path, and
// toggles gates mid-wave to stretch enemy routes.
export function botPlan(level) {
  return { level };
}

function pathCells(g) {
  const set = new Set();
  for (const s of g.level.spawns) for (const c of tracePath(g, s)) set.add(c);
  return set;
}

function candidateSpots(g) {
  const path = pathCells(g);
  const spots = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    if (!cellBuildable(g, x, y) || g.cells[i]) continue;
    let adj = 0;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (path.has(ny * W + nx)) adj++;
    }
    if (path.has(i)) adj += 0; // on path is fine for turrets? turrets block path
    spots.push({ i, x, y, adj, onPath: path.has(i) });
  }
  return spots;
}

export function botBuild(g, actions, record) {
  // place gates on path to lengthen route, greedily
  const tryAct = (a) => {
    const r = applyAction(g, a);
    if (r.ok && record) actions.push({ tick: g.tick, ...a });
    return r.ok;
  };
  const routeLen = () => g.level.spawns.reduce((s, sp) => s + Math.max(0, g.dist[sp]), 0);
  let guard = 0;
  while (g.credits >= GATE_COST + 35 && guard++ < 14) {
    const before = routeLen();
    let best = null;
    for (const s of candidateSpots(g)) {
      if (!s.onPath) continue;
      g.cells[s.i] = { kind: "gate", open: false, cool: 0 };
      recomputeFlow(g);
      const ok = allSpawnsReachable(g);
      const after = routeLen();
      g.cells[s.i] = null;
      recomputeFlow(g);
      if (ok && after > before && (!best || after > best.after)) best = { ...s, after };
    }
    if (!best) break;
    if (!tryAct({ type: "place", kind: "gate", x: best.x, y: best.y })) break;
  }
  guard = 0;
  const order = ["rail", "cryo", "pulse", "rail", "pulse", "cryo"];
  let k = 0;
  while (guard++ < 30) {
    const kind = order[k % order.length];
    const affordable = Object.values(TURRETS).filter((t) => t.cost <= g.credits).map((t) => t.id);
    if (!affordable.length) break;
    const pick = affordable.includes(kind) ? kind : affordable[0];
    const path = pathCells(g);
    let best = null;
    for (const s of candidateSpots(g)) {
      if (s.onPath) continue;
      let cover = 0;
      for (const p of path) {
        const d = Math.hypot((p % W) - s.x, Math.floor(p / W) - s.y);
        if (d <= TURRETS[pick].range) cover++;
      }
      const score = cover * 10 + s.adj;
      if (cover > 0 && (!best || score > best.score)) best = { ...s, score };
    }
    if (!best) {
      // allow on-path turret if it lengthens or keeps path
      for (const s of candidateSpots(g)) {
        if (!best || s.adj > best.adj) best = { ...s };
      }
    }
    if (!best) break;
    if (tryAct({ type: "place", kind: pick, x: best.x, y: best.y })) k++;
    else break;
  }
}

export function simulateBot(level, { maxTicks = 30 * 60 * 12, toggleMidWave = true } = {}) {
  const g = createGame(level);
  const actions = [];
  let lastToggle = -999;
  let flip = 0;
  let safety = 0;
  while (g.phase !== "won" && g.phase !== "lost" && g.tick < maxTicks && safety++ < maxTicks + 10000) {
    if (g.phase === "build") {
      botBuild(g, actions, true);
      applyAction(g, { type: "start" });
      actions.push({ tick: g.tick, type: "start" });
      continue;
    }
    if (toggleMidWave && g.tick - lastToggle > 75) {
      const gates = [];
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] && g.cells[i].kind === "gate") gates.push(i);
      if (gates.length) {
        const i = gates[flip % gates.length];
        flip++;
        lastToggle = g.tick;
        const a = { type: "toggle", x: i % W, y: Math.floor(i / W) };
        if (applyAction(g, a).ok) actions.push({ tick: g.tick, ...a });
      }
    }
    stepGame(g);
  }
  return { g, actions, scoring: scoreGame(g), phase: g.phase };
}

export function replayActions(level, actions) {
  if (!Array.isArray(actions)) return { ok: false, reason: "actions must be an array" };
  if (actions.length > 20000) return { ok: false, reason: "too many actions" };
  const g = createGame(level);
  const sorted = actions.map((a, idx) => ({ ...a, idx }));
  for (const a of sorted) {
    if (!Number.isInteger(a.tick) || a.tick < 0) return { ok: false, reason: "bad tick" };
  }
  sorted.sort((a, b) => a.tick - b.tick || a.idx - b.idx);
  let cursor = 0;
  const maxTick = 30 * 60 * 30;
  const applyDue = () => {
    while (cursor < sorted.length && sorted[cursor].tick <= g.tick) {
      const a = sorted[cursor++];
      const r = applyAction(g, a);
      if (!r.ok) return r.reason + " @tick " + a.tick;
    }
    return null;
  };
  let err = applyDue();
  if (err) return { ok: false, reason: err };
  let guard = 0;
  while (cursor < sorted.length && guard++ < maxTick) {
    // advance to next action tick; between waves time does not advance ticks, so apply directly
    if (g.phase === "build") {
      g.tick = Math.max(g.tick, sorted[cursor].tick);
      err = applyDue();
      if (err) return { ok: false, reason: err };
      continue;
    }
    if (g.phase === "won" || g.phase === "lost") break;
    stepGame(g);
    err = applyDue();
    if (err) return { ok: false, reason: err };
  }
  // finish running wave if actions ended mid-wave
  guard = 0;
  while (g.phase === "wave" && guard++ < maxTick) stepGame(g);
  return { ok: true, g };
}
