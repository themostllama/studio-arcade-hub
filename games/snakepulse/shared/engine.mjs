// SnakePulse engine — deterministic phase-dash cyber-serpent simulation.
// Isomorphic: served at /shared/engine.mjs and bundled by PublishKit. No imports.

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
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

export const COLS = 24;
export const ROWS = 18;
export const PHASE_SECONDS = 0.6;
export const PHASE_COOLDOWN_SECONDS = 3.0;
export const COMBO_WINDOW_SECONDS = 3.2;
export const DIRS = [
  { x: 0, y: -1, name: "up" },
  { x: 1, y: 0, name: "right" },
  { x: 0, y: 1, name: "down" },
  { x: -1, y: 0, name: "left" }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function key(x, y) { return y * COLS + x; }
function inBounds(x, y) { return x >= 0 && y >= 0 && x < COLS && y < ROWS; }

// ---------------------------------------------------------------- arenas
export const CAMPAIGN = [
  { id: 1, name: "Cold Boot", stepMs: 150, quota: 6, par: 45, brief: "Open slate grid. Learn to steer and taste your first amber cores." },
  { id: 2, name: "Crossfeed", stepMs: 140, quota: 8, par: 60, brief: "A crimson cross splits the CRT. Route around its four arms." },
  { id: 3, name: "Twin Vaults", stepMs: 135, quota: 9, par: 70, brief: "A divider wall with two gates. Phase through your tail to cut the long way short." },
  { id: 4, name: "Ring Buffer", stepMs: 125, quota: 10, par: 80, brief: "A crimson ring with four breaches. Cores hide inside the buffer." },
  { id: 5, name: "Zigzag Bus", stepMs: 118, quota: 12, par: 95, brief: "Alternating bus bars force tight hairpins. Dash timing matters." },
  { id: 6, name: "Overclock Core", stepMs: 105, quota: 14, par: 110, brief: "Pillar lattice at overclock speed. Chain cores while phasing the lattice." }
];

function addRect(walls, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inBounds(x, y)) walls.add(key(x, y));
}

function arenaWalls(id, rng) {
  const w = new Set();
  if (id === 2) {
    addRect(w, 11, 3, 12, 6); addRect(w, 11, 11, 12, 14);
    addRect(w, 4, 8, 8, 9); addRect(w, 15, 8, 19, 9);
  } else if (id === 3) {
    addRect(w, 12, 0, 12, 17);
    for (const y of [3, 4, 13, 14]) w.delete(key(12, y));
  } else if (id === 4) {
    addRect(w, 6, 4, 17, 4); addRect(w, 6, 13, 17, 13);
    addRect(w, 6, 4, 6, 13); addRect(w, 17, 4, 17, 13);
    for (const x of [11, 12]) { w.delete(key(x, 4)); w.delete(key(x, 13)); }
    for (const y of [8, 9]) { w.delete(key(6, y)); w.delete(key(17, y)); }
  } else if (id === 5) {
    addRect(w, 0, 4, 17, 4);
    addRect(w, 6, 8, 23, 8);
    addRect(w, 0, 12, 17, 12);
  } else if (id === 6) {
    for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 4; gx++) {
      const x = 3 + gx * 5, y = 3 + gy * 5;
      addRect(w, x, y, x + 1, y + 1);
    }
  } else if (id === 7) {
    // Daily grid: seeded mirrored crimson clusters, kept away from the spawn lane.
    const clusters = 5 + Math.floor(rng() * 4);
    for (let i = 0; i < clusters; i++) {
      const x = 2 + Math.floor(rng() * 9);
      const y = 1 + Math.floor(rng() * 16);
      const horiz = rng() < 0.5;
      const len = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < len; k++) {
        const cx = horiz ? x + k : x, cy = horiz ? y : y + k;
        if (!inBounds(cx, cy) || !inBounds(COLS - 1 - cx, cy)) continue;
        w.add(key(cx, cy));
        w.add(key(COLS - 1 - cx, cy));
      }
    }
  }
  return w;
}

const SPAWN = { x: 5, y: 9 };

function clearSpawn(walls) {
  for (let y = SPAWN.y - 2; y <= SPAWN.y + 2; y++) for (let x = 0; x <= SPAWN.x + 5; x++) walls.delete(key(x, y));
}

export function getCampaignLevel(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const rng = mulberry32(hashString("snakepulse::campaign::" + spec.id));
  const walls = arenaWalls(spec.id, rng);
  clearSpawn(walls);
  return { mode: "campaign", key: "arena-" + spec.id, id: spec.id, name: spec.name, title: "Arena " + spec.id + " · " + spec.name, brief: spec.brief, stepMs: spec.stepMs, quota: spec.quota, par: spec.par, walls: [...walls].sort((a, b) => a - b), seed: hashString("snakepulse::cores::" + spec.id) };
}

export function getDailyLevel(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const seed = hashString("snakepulse::daily::" + dateStr);
  const rng = mulberry32(seed);
  const walls = arenaWalls(7, rng);
  clearSpawn(walls);
  const quota = 10;
  return { mode: "daily", key: "daily-" + dateStr, id: null, date: dateStr, name: "Daily Grid", title: "UTC Daily Grid · " + dateStr, brief: "One seeded crimson grid per UTC day. Clear " + quota + " amber cores and share your pulse card.", stepMs: 125, quota, par: 85, walls: [...walls].sort((a, b) => a - b), seed: hashString("snakepulse::daily-cores::" + dateStr) };
}

export function getEndlessLevel(seed = "arcade") {
  const s = hashString("snakepulse::endless::" + String(seed));
  return { mode: "endless", key: "endless-" + String(seed).slice(0, 24), id: null, seedName: String(seed).slice(0, 24), name: "Endless Pulse", title: "Endless Pulse", brief: "No quota, rising pulse rate. Survive as long as the serpent can chain.", stepMs: 140, quota: Infinity, par: 0, walls: [], seed: s };
}

export function resolveLevel({ mode = "campaign", id = 1, date, seed = "arcade" } = {}) {
  if (mode === "daily") return getDailyLevel(date || utcDateKey());
  if (mode === "endless") return getEndlessLevel(seed);
  const lv = getCampaignLevel(id);
  if (!lv) throw new Error("Unknown arena");
  return lv;
}

// ---------------------------------------------------------------- game
export function createGame(level) {
  const walls = new Set(level.walls);
  const snake = [];
  for (let i = 0; i < 4; i++) snake.push({ x: SPAWN.x - i, y: SPAWN.y });
  const g = {
    level, walls, snake, dir: 1, pendingDir: 1,
    rng: mulberry32(level.seed >>> 0),
    cores: [], tick: 0, status: "playing",
    eaten: 0, score: 0, combo: 0, maxCombo: 0, comboTimer: 0,
    phaseLeft: 0, phaseCd: 0, phasesUsed: 0, phaseChains: 0, ghostedCells: 0,
    grow: 0, events: [], deathCause: null, trail: []
  };
  g.phaseSteps = Math.max(1, Math.round((PHASE_SECONDS * 1000) / level.stepMs));
  g.phaseCdSteps = Math.round((PHASE_COOLDOWN_SECONDS * 1000) / level.stepMs);
  g.comboSteps = Math.round((COMBO_WINDOW_SECONDS * 1000) / level.stepMs);
  const initial = level.mode === "endless" ? 3 : Math.min(level.quota, 5);
  for (let i = 0; i < initial; i++) spawnCore(g);
  return g;
}

function occupied(g) {
  const s = new Set(g.snake.map((p) => key(p.x, p.y)));
  for (const c of g.cores) s.add(key(c.x, c.y));
  return s;
}

function spawnCore(g) {
  const occ = occupied(g);
  const head = g.snake[0];
  const free = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const k = key(x, y);
    if (g.walls.has(k) || occ.has(k)) continue;
    if (Math.abs(x - head.x) + Math.abs(y - head.y) < 3) continue;
    free.push({ x, y });
  }
  if (!free.length) return null;
  const c = free[Math.floor(g.rng() * free.length)];
  const core = { x: c.x, y: c.y, born: g.tick };
  g.cores.push(core);
  return core;
}

export function stepMsFor(g) {
  if (g.level.mode !== "endless") return g.level.stepMs;
  return Math.max(70, g.level.stepMs - g.eaten * 4);
}

function refreshTiming(g) {
  const ms = stepMsFor(g);
  g.phaseSteps = Math.max(1, Math.round((PHASE_SECONDS * 1000) / ms));
  g.phaseCdSteps = Math.round((PHASE_COOLDOWN_SECONDS * 1000) / ms);
  g.comboSteps = Math.round((COMBO_WINDOW_SECONDS * 1000) / ms);
}

export function phaseReady(g) { return g.phaseCd === 0 && g.phaseLeft === 0; }

// input: { dir?: 0..3, phase?: boolean }
export function stepGame(g, input = {}) {
  if (g.status !== "playing") return g;
  g.events = [];
  g.tick++;
  if (Number.isInteger(input.dir) && input.dir >= 0 && input.dir <= 3) {
    if (!(g.snake.length > 1 && (input.dir + 2) % 4 === g.dir)) g.pendingDir = input.dir;
  }
  g.dir = g.pendingDir;
  if (input.phase && phaseReady(g)) {
    refreshTiming(g);
    g.phaseLeft = g.phaseSteps;
    g.phaseCd = g.phaseCdSteps;
    g.phasesUsed++;
    g.events.push({ type: "phase" });
  }
  const phasing = g.phaseLeft > 0;
  const d = DIRS[g.dir];
  const head = g.snake[0];
  const nx = head.x + d.x, ny = head.y + d.y;
  if (!inBounds(nx, ny)) return die(g, "edge");
  if (g.walls.has(key(nx, ny))) return die(g, "wall");
  const coreIdx = g.cores.findIndex((c) => c.x === nx && c.y === ny);
  const willGrow = coreIdx >= 0 || g.grow > 0;
  const bodyLimit = willGrow ? g.snake.length : g.snake.length - 1;
  let hitBody = false;
  for (let i = 0; i < bodyLimit; i++) if (g.snake[i].x === nx && g.snake[i].y === ny) { hitBody = true; break; }
  if (hitBody && !phasing) return die(g, "self");
  if (hitBody && phasing) { g.ghostedCells++; g.events.push({ type: "ghost", x: nx, y: ny }); }

  g.trail = g.snake.map((p) => ({ x: p.x, y: p.y }));
  g.snake.unshift({ x: nx, y: ny });
  if (coreIdx >= 0) {
    g.cores.splice(coreIdx, 1);
    g.eaten++;
    g.grow += 1;
    if (g.comboTimer > 0) g.combo++; else g.combo = 1;
    g.maxCombo = Math.max(g.maxCombo, g.combo);
    refreshTiming(g);
    g.comboTimer = g.comboSteps;
    let pts = 100 * g.combo;
    if (phasing) { pts += 150; g.phaseChains++; }
    g.score += pts;
    g.events.push({ type: "core", combo: g.combo, points: pts, phased: phasing, x: nx, y: ny });
  } else if (g.comboTimer > 0) {
    g.comboTimer--;
    if (g.comboTimer === 0) g.combo = 0;
  }
  if (g.grow > 0) g.grow--; else g.snake.pop();

  if (g.phaseLeft > 0) {
    g.phaseLeft--;
    if (g.phaseLeft === 0) g.events.push({ type: "phase-end" });
  }
  if (g.phaseCd > 0 && !(input.phase && g.events.some((e) => e.type === "phase"))) g.phaseCd--;
  else if (g.phaseCd > 0) g.phaseCd--;

  if (g.level.mode === "endless") {
    while (g.cores.length < 3) spawnCore(g);
  } else {
    const remaining = g.level.quota - g.eaten;
    if (remaining <= 0) {
      g.status = "won";
      const parTicks = g.level.par * (1000 / g.level.stepMs) / (1000 / g.level.stepMs);
      void parTicks;
      g.score += 500 + Math.max(0, Math.round((g.level.par * 1000 / g.level.stepMs - g.tick) * 5));
      g.events.push({ type: "won" });
      return g;
    }
    const want = Math.min(remaining, 5);
    while (g.cores.length < want) spawnCore(g);
  }
  return g;
}

function die(g, cause) {
  g.status = "lost";
  g.deathCause = cause;
  g.events.push({ type: "dead", cause });
  return g;
}

export function scoreGame(g) {
  const won = g.status === "won";
  let stars = 0;
  if (won) {
    stars = 1;
    if (g.maxCombo >= 3) stars = 2;
    const parTicks = Math.round((g.level.par * 1000) / g.level.stepMs);
    if (g.maxCombo >= 3 && g.tick <= parTicks) stars = 3;
  } else if (g.level.mode === "endless") {
    stars = g.eaten >= 30 ? 3 : g.eaten >= 18 ? 2 : g.eaten >= 8 ? 1 : 0;
  }
  return {
    status: g.status, won, score: g.score, stars, eaten: g.eaten, length: g.snake.length,
    maxCombo: g.maxCombo, phasesUsed: g.phasesUsed, phaseChains: g.phaseChains, ghostedCells: g.ghostedCells,
    ticks: g.tick, seconds: Math.round((g.tick * g.level.stepMs) / 100) / 10, deathCause: g.deathCause
  };
}

export function buildShareCard(dateStr, s) {
  const bar = "▰".repeat(Math.min(10, s.eaten)) + "▱".repeat(Math.max(0, 10 - s.eaten));
  const stars = "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  return [
    "SNAKEPULSE DAILY GRID " + dateStr,
    bar + " " + s.eaten + " cores",
    stars + " · score " + s.score + " · chain x" + s.maxCombo,
    "PHASE ×" + s.phasesUsed + " · GHOSTED " + s.ghostedCells + " · " + s.seconds + "s"
  ].join("\n");
}

// ---------------------------------------------------------------- inputs / replay
export function sanitizeInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 20000) throw new Error("too many inputs");
  const out = [];
  let last = 0;
  for (const raw of inputs) {
    if (!raw || typeof raw !== "object") throw new Error("bad input entry");
    const t = raw.t;
    if (!Number.isInteger(t) || t < 1 || t > 60000) throw new Error("input tick out of range");
    if (t < last) throw new Error("inputs must be ordered by tick");
    last = t;
    const e = { t };
    if (raw.dir !== undefined && raw.dir !== null) {
      if (!Number.isInteger(raw.dir) || raw.dir < 0 || raw.dir > 3) throw new Error("dir must be 0..3");
      e.dir = raw.dir;
    }
    if (raw.phase) e.phase = true;
    if (e.dir === undefined && !e.phase) continue;
    out.push(e);
  }
  return out;
}

export function recordTick(log, tick, input, prevDir) {
  const e = { t: tick };
  if (Number.isInteger(input.dir) && input.dir !== prevDir) e.dir = input.dir;
  if (input.phase) e.phase = true;
  if (e.dir !== undefined || e.phase) log.push(e);
  return e.dir !== undefined ? e.dir : prevDir;
}

export function replayGame(level, inputs, maxTicks = 6000) {
  const g = createGame(level);
  const clean = sanitizeInputs(inputs);
  let i = 0;
  const lastTick = clean.length ? clean[clean.length - 1].t : 0;
  void lastTick;
  const limit = maxTicks;
  while (g.status === "playing" && g.tick < limit) {
    const t = g.tick + 1;
    const inp = {};
    while (i < clean.length && clean[i].t <= t) {
      if (clean[i].t === t) {
        if (clean[i].dir !== undefined) inp.dir = clean[i].dir;
        if (clean[i].phase) inp.phase = true;
      }
      i++;
    }
    stepGame(g, inp);
  }
  return g;
}

// ---------------------------------------------------------------- bot
function bodyBlocked(g, grow) {
  const set = new Set();
  const limit = grow ? g.snake.length : g.snake.length - 1;
  for (let i = 0; i < limit; i++) set.add(key(g.snake[i].x, g.snake[i].y));
  return set;
}

function bfs(g, blockedBody, passBody) {
  const head = g.snake[0];
  const prev = new Map();
  const start = key(head.x, head.y);
  prev.set(start, -1);
  const q = [start];
  let qi = 0;
  const dist = new Map([[start, 0]]);
  while (qi < q.length) {
    const cur = q[qi++];
    const cx = cur % COLS, cy = Math.floor(cur / COLS);
    for (let d = 0; d < 4; d++) {
      if (cur === start && g.snake.length > 1 && (d + 2) % 4 === g.dir) continue;
      const nx = cx + DIRS[d].x, ny = cy + DIRS[d].y;
      if (!inBounds(nx, ny)) continue;
      const k = key(nx, ny);
      if (prev.has(k) || g.walls.has(k)) continue;
      if (!passBody && blockedBody.has(k)) continue;
      prev.set(k, cur * 4 + d);
      dist.set(k, dist.get(cur) + 1);
      q.push(k);
    }
  }
  return { prev, dist };
}

function pathDirs(prev, target) {
  const dirs = [];
  let cur = target;
  while (prev.get(cur) !== -1 && prev.get(cur) !== undefined) {
    const enc = prev.get(cur);
    dirs.push(enc % 4);
    cur = Math.floor(enc / 4);
  }
  return dirs.reverse();
}

function floodCount(g, blocked, sx, sy) {
  if (!inBounds(sx, sy) || g.walls.has(key(sx, sy)) || blocked.has(key(sx, sy))) return 0;
  const seen = new Set([key(sx, sy)]);
  const q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.pop();
    for (const d of DIRS) {
      const nx = x + d.x, ny = y + d.y;
      if (!inBounds(nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k) || g.walls.has(k) || blocked.has(k)) continue;
      seen.add(k); q.push([nx, ny]);
    }
  }
  return seen.size;
}

export function botInput(g) {
  if (g.status !== "playing") return {};
  const head = g.snake[0];
  const blocked = bodyBlocked(g, false);
  const safe = bfs(g, blocked, g.phaseLeft > 0);
  let best = null;
  for (const c of g.cores) {
    const k = key(c.x, c.y);
    if (!safe.dist.has(k)) continue;
    const dd = safe.dist.get(k);
    if (!best || dd < best.dd) best = { c, dd, k };
  }
  const options = [];
  for (let d = 0; d < 4; d++) {
    if (g.snake.length > 1 && (d + 2) % 4 === g.dir) continue;
    const nx = head.x + DIRS[d].x, ny = head.y + DIRS[d].y;
    if (!inBounds(nx, ny) || g.walls.has(key(nx, ny))) continue;
    const isBody = blocked.has(key(nx, ny)) && g.phaseLeft === 0;
    options.push({ d, nx, ny, isBody, space: floodCount(g, blocked, nx, ny) });
  }
  const safeOpts = options.filter((o) => !o.isBody);
  if (best) {
    const dirs = pathDirs(safe.prev, best.k);
    const first = dirs[0];
    const opt = options.find((o) => o.d === first);
    if (opt && !opt.isBody) {
      // Safety: don't enter a pocket smaller than the serpent unless it holds the core and we can leave.
      if (opt.space >= Math.min(g.snake.length + 2, 40) || best.dd <= 1) return { dir: first };
      const alt = safeOpts.filter((o) => o.space >= g.snake.length + 2).sort((a, b) => b.space - a.space)[0];
      if (alt) return { dir: alt.d };
      return { dir: first };
    }
  }
  // Need to ghost? Look for a body-passing route when phase is ready.
  if (phaseReady(g) || g.phaseLeft > 0) {
    const ghost = bfs(g, blocked, true);
    let gb = null;
    for (const c of g.cores) {
      const k = key(c.x, c.y);
      if (!ghost.dist.has(k)) continue;
      if (!gb || ghost.dist.get(k) < gb.dd) gb = { k, dd: ghost.dist.get(k) };
    }
    if (gb && (!best || gb.dd + 2 < best.dd)) {
      const first = pathDirs(ghost.prev, gb.k)[0];
      const opt = options.find((o) => o.d === first);
      if (opt) return { dir: first, phase: opt.isBody && g.phaseLeft === 0 };
    }
  }
  const pool = safeOpts.length ? safeOpts : options;
  if (!pool.length) return {};
  // Tail-follow fallback: head toward tail to stay alive.
  pool.sort((a, b) => b.space - a.space);
  return { dir: pool[0].d };
}

export function runBot(level, maxTicks = 4000) {
  const g = createGame(level);
  const log = [];
  let prevDir = g.dir;
  while (g.status === "playing" && g.tick < maxTicks) {
    const inp = botInput(g);
    prevDir = recordTick(log, g.tick + 1, inp, prevDir);
    stepGame(g, inp);
  }
  return { game: g, log };
}
