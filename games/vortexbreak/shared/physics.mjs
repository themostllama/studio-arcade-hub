// VortexBreak — deterministic fixed-tick brick-breaker physics (isomorphic: browser + Node replay).
// Curved magnetic paddle, curve-ball spin (Magnus), multiball capsules, vortex gravity-well bricks.
// ForgeKit core primitives (vendored inline so /shared/physics.mjs stays dependency-free in static builds).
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

export function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

export const TICK_HZ = 120;
export const DT = 1 / TICK_HZ;
export const FIELD = { w: 480, h: 720 };
export const BALL_R = 7;
export const PADDLE = { half: 58, y: 664, depth: 15, thick: 16, speed: 980 };
export const BASE_SPEED = 372;
export const MAX_SPEED = 640;
export const MAX_SPIN = 9;
export const VORTEX = { radius: 132, pull: 2600000, swirl: 1700000, soften: 34 };
export const COLS = 9;
export const BRICK = { w: 48, h: 22, gap: 3, top: 84, left: 13 };
export const MAX_TICKS = TICK_HZ * 60 * 10;
export const MAGNET_MAX = 2.4; // seconds a caught ball may be held

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- levels
// Legend: '.' empty, '1' brass plate (1 hit), '2' gunmetal (2 hits), 'A' crimson armor (3 hits),
//         'V' cyan vortex gravity-well (2 hits, bends trajectories while alive), 'M' multiball capsule brick,
//         'S' spin brick (imparts heavy curve-ball spin), 'X' riveted anchor (indestructible)
const CHAMBERS = [
  { name: "IGNITION BAY", brief: "Learn the curved paddle: hit off-center to steer, swipe to spin.", par: 75, rows: [
    ".........",
    ".1111111.",
    ".1111111.",
    ".1111111.",
    "..11111..",
    "........."
  ] },
  { name: "BRASS FOUNDRY", brief: "Two-hit gunmetal plates guard the multiball capsule.", par: 95, rows: [
    "..22222..",
    ".2111112.",
    ".21M1M12.",
    ".2111112.",
    "..22222..",
    "...111..."
  ] },
  { name: "TWIN SINGULARITY", brief: "Vortex wells bend every shot. Curve around them with spin.", par: 110, rows: [
    "11.....11",
    "1..V.V..1",
    "111.1.111",
    ".1111111.",
    ".1S111S1.",
    "..11111.."
  ] },
  { name: "CRIMSON BULWARK", brief: "Three-hit crimson armor. Multiball cracks it faster.", par: 130, rows: [
    "AAAAAAAAA",
    ".2.2.2.2.",
    "11M111M11",
    ".1111111.",
    "..22222.."
  ] },
  { name: "SPIRAL CONDUIT", brief: "A spiral of vortex wells drags the ball into orbit.", par: 140, rows: [
    ".VVVVVVV.",
    ".V11111V.",
    ".V1MMM1V.",
    ".V11111V.",
    ".VV...VV.",
    "...222..."
  ] },
  { name: "RIVETED VAULT", brief: "Indestructible anchors ricochet shots into armor seams.", par: 150, rows: [
    "X2A2A2A2X",
    ".1.1.1.1.",
    "2X11M11X2",
    ".1S1.1S1.",
    "A2A2.2A2A",
    "..11111.."
  ] },
  { name: "EVENT HORIZON", brief: "Four wells and a wall of crimson. Catch the magnet drop.", par: 165, rows: [
    "..V...V..",
    ".2AAAAA2.",
    "V2M111M2V",
    ".2AAAAA2.",
    "..V...V..",
    ".S11111S."
  ] },
  { name: "THE MOLTEN CORE", brief: "Final chamber: armor shell, vortex heart, anchor teeth.", par: 190, rows: [
    "AAAXAXAAA",
    "A2V222V2A",
    "X21MMM12X",
    "A2V2S2V2A",
    "AA2A2A2AA",
    ".1S111S1."
  ] }
];

export const CAMPAIGN = CHAMBERS.map((c, i) => ({ id: i + 1, num: String(i + 1).padStart(2, "0"), name: c.name, brief: c.brief, par: c.par }));

function brickFromChar(ch, col, row) {
  const x = BRICK.left + col * (BRICK.w + BRICK.gap);
  const y = BRICK.top + row * (BRICK.h + BRICK.gap);
  const base = { col, row, x, y, w: BRICK.w, h: BRICK.h, cx: x + BRICK.w / 2, cy: y + BRICK.h / 2 };
  switch (ch) {
    case "1": return { ...base, type: "brass", hp: 1, maxHp: 1, score: 50 };
    case "2": return { ...base, type: "gunmetal", hp: 2, maxHp: 2, score: 90 };
    case "A": return { ...base, type: "armor", hp: 3, maxHp: 3, score: 160 };
    case "V": return { ...base, type: "vortex", hp: 2, maxHp: 2, score: 220 };
    case "M": return { ...base, type: "multi", hp: 1, maxHp: 1, score: 120 };
    case "S": return { ...base, type: "spin", hp: 1, maxHp: 1, score: 80 };
    case "G": return { ...base, type: "magnet", hp: 1, maxHp: 1, score: 100 };
    case "X": return { ...base, type: "anchor", hp: Infinity, maxHp: Infinity, score: 0 };
    default: return null;
  }
}

export function parseRows(rows) {
  const bricks = [];
  rows.forEach((line, r) => {
    for (let c = 0; c < COLS; c++) {
      const b = brickFromChar(line[c] || ".", c, r);
      if (b) bricks.push(b);
    }
  });
  return bricks;
}

function dailyRows(dateStr) {
  const { rng } = dailySeed(dateStr, "vortexbreak-daily-wall");
  const rowsN = 6 + Math.floor(rng() * 2);
  const grid = [];
  for (let r = 0; r < rowsN; r++) {
    const half = [];
    for (let c = 0; c < 5; c++) {
      const v = rng();
      let ch = "1";
      if (v < 0.1) ch = ".";
      else if (v < 0.3) ch = "2";
      else if (v < 0.42) ch = "A";
      else if (v < 0.52) ch = "V";
      else if (v < 0.58) ch = "S";
      else if (v < 0.62) ch = "M";
      half.push(ch);
    }
    grid.push(half);
  }
  // guarantee signature pieces
  const put = (ch) => {
    for (let tries = 0; tries < 40; tries++) {
      const r = Math.floor(rng() * rowsN), c = Math.floor(rng() * 5);
      if (grid[r][c] !== "." ) { grid[r][c] = ch; return; }
    }
  };
  put("V"); put("V"); put("M"); put("M"); put("A");
  return grid.map((half) => half.join("") + half[3] + half[2] + half[1] + half[0]);
}

function endlessRows(seedStr, wave) {
  const rng = mulberry32(hashString("vortexbreak-endless::" + seedStr + "::" + wave));
  const rowsN = Math.min(8, 4 + Math.floor(wave / 2));
  const grid = [];
  for (let r = 0; r < rowsN; r++) {
    const half = [];
    for (let c = 0; c < 5; c++) {
      const v = rng();
      let ch = "1";
      if (v < 0.08) ch = ".";
      else if (v < 0.26 + wave * 0.01) ch = "2";
      else if (v < 0.34 + wave * 0.02) ch = "A";
      else if (v < 0.44 + wave * 0.015) ch = "V";
      else if (v < 0.5) ch = "S";
      else if (v < 0.55) ch = "M";
      else if (wave >= 3 && v > 0.95) ch = "X";
      half.push(ch);
    }
    grid.push(half);
  }
  if (!grid.some((h) => h.includes("M"))) grid[Math.min(1, rowsN - 1)][2] = "M";
  return grid.map((half) => half.join("") + half[3] + half[2] + half[1] + half[0]);
}

export function getCampaignLevel(id) {
  const n = Math.floor(Number(id) || 1);
  const c = CHAMBERS[n - 1];
  if (!c) return null;
  return { mode: "campaign", key: "campaign:" + n, id: n, date: null, name: String(n).padStart(2, "0") + " " + c.name, title: c.name, brief: c.brief, par: c.par, rows: c.rows.slice(), bricks: parseRows(c.rows), lives: 3, speed: BASE_SPEED + (n - 1) * 6 };
}

export function getDailyLevel(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const rows = dailyRows(dateStr);
  return { mode: "daily", key: "daily:" + dateStr, id: null, date: dateStr, name: "DAILY WALL " + dateStr, title: "Daily Wall", brief: "One UTC-seeded wall per day, identical for every player.", par: 150, rows, bricks: parseRows(rows), lives: 3, speed: BASE_SPEED + 18 };
}

export function getEndlessLevel(seedStr = "arcade", wave = 1) {
  const rows = endlessRows(seedStr, wave);
  return { mode: "endless", key: "endless:" + seedStr, id: wave, date: null, seed: seedStr, name: "ENDLESS ARCADE · WAVE " + wave, title: "Endless Arcade", brief: "Escalating walls, one life pool.", par: 0, rows, bricks: parseRows(rows), lives: 3, speed: Math.min(MAX_SPEED - 80, BASE_SPEED + 10 + wave * 9) };
}

export function resolveLevel({ mode = "campaign", id = 1, date, seed = "arcade", wave = 1 } = {}) {
  if (mode === "daily") return getDailyLevel(date || utcDateKey());
  if (mode === "endless") return getEndlessLevel(typeof seed === "string" ? seed.slice(0, 32) : "arcade", Math.max(1, Math.min(60, Math.floor(Number(wave) || 1))));
  const lv = getCampaignLevel(id);
  if (!lv) throw new Error("Unknown chamber");
  return lv;
}

// ---------------------------------------------------------------- game state
export function createGame(level) {
  const g = {
    mode: level.mode,
    key: level.key,
    levelId: level.id,
    date: level.date,
    seed: level.seed || null,
    wave: level.mode === "endless" ? level.id : 1,
    wavesCleared: 0,
    tick: 0,
    time: 0,
    status: "ready", // ready | playing | won | lost
    bricks: level.bricks.map((b) => ({ ...b })),
    baseSpeed: level.speed,
    speed: level.speed,
    balls: [],
    drops: [],
    paddle: { x: FIELD.w / 2, vx: 0, target: FIELD.w / 2, magnet: 0, flash: 0 },
    lives: level.lives,
    livesLost: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    bricksBroken: 0,
    vortexHits: 0,
    multiballs: 0,
    catches: 0,
    par: level.par,
    events: [],
    nextId: 1,
    serveTicks: 0,
    flatTicks: 0,
    rngState: hashString(level.key + "::drops")
  };
  serveBall(g);
  g.events.length = 0;
  return g;
}

function serveBall(g) {
  g.balls = [{ id: g.nextId++, x: g.paddle.x, y: 0, vx: 0, vy: 0, spin: 0, stuck: true, stickU: 0, held: 0, trail: [] }];
  placeStuck(g, g.balls[0]);
  g.status = "ready";
  g.serveTicks = 0;
}

function surfaceY(paddle, x) {
  const u = Math.max(-1, Math.min(1, (x - paddle.x) / PADDLE.half));
  return PADDLE.y + PADDLE.depth * u * u; // concave cup: center lowest (largest y)
}

function placeStuck(g, b) {
  b.x = g.paddle.x + b.stickU * PADDLE.half * 0.92;
  b.y = surfaceY(g.paddle, b.x) - BALL_R - 1;
}

function rnd(g) {
  g.rngState = (g.rngState + 0x6d2b79f5) >>> 0;
  let t = g.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function emit(g, type, data = {}) {
  g.events.push({ tick: g.tick, type, ...data });
  if (g.events.length > 400) g.events.splice(0, g.events.length - 400);
}

function launchBall(g, b, aim = 0) {
  const u = b.stickU;
  // launch along the cup normal at the stick point, biased by aim
  let ang = -Math.PI / 2 + u * 0.62 + Math.max(-0.5, Math.min(0.5, aim)) * 0.5;
  ang = Math.max(-Math.PI + 0.35, Math.min(-0.35, ang));
  b.vx = Math.cos(ang) * g.speed + g.paddle.vx * 0.12;
  b.vy = Math.sin(ang) * g.speed;
  b.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, g.paddle.vx * 0.006 + u * 2));
  b.stuck = false;
  b.held = 0;
  normalizeSpeed(g, b);
  if (g.status === "ready") g.status = "playing";
  emit(g, "launch", { x: b.x, y: b.y });
}

function normalizeSpeed(g, b) {
  const sp = Math.hypot(b.vx, b.vy) || 1;
  const target = Math.max(g.speed * 0.92, Math.min(MAX_SPEED, sp));
  b.vx = (b.vx / sp) * target;
  b.vy = (b.vy / sp) * target;
}

function remainingBreakable(g) {
  let n = 0;
  for (const b of g.bricks) if (b.hp > 0 && b.type !== "anchor") n++;
  return n;
}

function breakBrick(g, br, ball) {
  br.hp = 0;
  g.bricksBroken++;
  g.combo++;
  if (g.combo > g.maxCombo) g.maxCombo = g.combo;
  const mult = 1 + Math.min(8, Math.floor(g.combo / 3)) * 0.5;
  g.score += Math.round(br.score * mult);
  emit(g, "break", { x: br.cx, y: br.cy, brick: br.type, combo: g.combo });
  if (br.type === "multi") {
    g.drops.push({ id: g.nextId++, kind: "multi", x: br.cx, y: br.cy, vy: 150 });
  } else if (br.type === "vortex") {
    g.vortexHits++;
    if (rnd(g) < 0.5) g.drops.push({ id: g.nextId++, kind: "magnet", x: br.cx, y: br.cy, vy: 140 });
  } else if (br.type === "armor" && rnd(g) < 0.25) {
    g.drops.push({ id: g.nextId++, kind: "magnet", x: br.cx, y: br.cy, vy: 140 });
  }
  if (br.type === "spin" && ball) {
    ball.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, ball.spin + (ball.vx >= 0 ? 5 : -5)));
  }
}

function hitBrick(g, br, ball) {
  if (br.type === "anchor") {
    emit(g, "anchor", { x: ball.x, y: ball.y });
    return;
  }
  br.hp--;
  if (br.hp <= 0) breakBrick(g, br, ball);
  else {
    g.score += 15;
    emit(g, "chip", { x: br.cx, y: br.cy, brick: br.type, hp: br.hp });
  }
}

function collideBricks(g, ball) {
  for (const br of g.bricks) {
    if (br.hp <= 0) continue;
    const nx = Math.max(br.x, Math.min(ball.x, br.x + br.w));
    const ny = Math.max(br.y, Math.min(ball.y, br.y + br.h));
    const dx = ball.x - nx, dy = ball.y - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 > BALL_R * BALL_R) continue;
    // resolve along the smallest penetration axis
    const overlapL = ball.x + BALL_R - br.x;
    const overlapR = br.x + br.w - (ball.x - BALL_R);
    const overlapT = ball.y + BALL_R - br.y;
    const overlapB = br.y + br.h - (ball.y - BALL_R);
    const minX = Math.min(overlapL, overlapR);
    const minY = Math.min(overlapT, overlapB);
    if (d2 > 0.0001 && (nx !== ball.x && ny !== ball.y)) {
      // corner hit
      const d = Math.sqrt(d2);
      const ux = dx / d, uy = dy / d;
      const dot = ball.vx * ux + ball.vy * uy;
      if (dot < 0) { ball.vx -= 2 * dot * ux; ball.vy -= 2 * dot * uy; }
      ball.x = nx + ux * (BALL_R + 0.1);
      ball.y = ny + uy * (BALL_R + 0.1);
    } else if (minX < minY) {
      const dir = overlapL < overlapR ? -1 : 1;
      ball.vx = Math.abs(ball.vx) * dir;
      ball.x += dir * (minX + 0.1);
      ball.spin += dir * 0.4;
    } else {
      const dir = overlapT < overlapB ? -1 : 1;
      ball.vy = Math.abs(ball.vy) * dir;
      ball.y += dir * (minY + 0.1);
      ball.spin -= dir * 0.3;
    }
    hitBrick(g, br, ball);
    return true;
  }
  return false;
}

function applyFields(g, ball, dt) {
  // Magnus curve from spin
  const sp = Math.hypot(ball.vx, ball.vy) || 1;
  const k = ball.spin * 0.62;
  ball.vx += (-ball.vy / sp) * k * sp * dt * 0.9;
  ball.vy += (ball.vx / sp) * k * sp * dt * 0.9;
  ball.spin *= Math.exp(-0.55 * dt);
  // vortex gravity wells
  for (const br of g.bricks) {
    if (br.type !== "vortex" || br.hp <= 0) continue;
    const dx = br.cx - ball.x, dy = br.cy - ball.y;
    const d = Math.hypot(dx, dy);
    if (d > VORTEX.radius || d < 0.001) continue;
    const falloff = 1 - d / VORTEX.radius;
    const denom = d + VORTEX.soften;
    const pull = (VORTEX.pull / (denom * denom)) * falloff * 6;
    const swirl = (VORTEX.swirl / (denom * denom)) * falloff * 6 * (br.col < COLS / 2 ? 1 : -1);
    ball.vx += ((dx / d) * pull + (-dy / d) * swirl) * dt;
    ball.vy += ((dy / d) * pull + (dx / d) * swirl) * dt;
    ball.bent = 1;
  }
}

function paddleCollide(g, ball, input) {
  const p = g.paddle;
  if (ball.vy <= 0 && !ball.stuck) return;
  const rel = ball.x - p.x;
  if (Math.abs(rel) > PADDLE.half + BALL_R * 0.6) return;
  const sy = surfaceY(p, ball.x);
  if (ball.y + BALL_R < sy - 1) return;
  if (ball.y > sy + PADDLE.thick) return;
  const u = Math.max(-1, Math.min(1, rel / PADDLE.half));
  const magnetOn = !!input.magnet || p.magnet > 0;
  if (magnetOn && g.balls.filter((b) => b.stuck).length === 0) {
    ball.stuck = true;
    ball.stickU = u * 0.92;
    ball.held = 0;
    g.catches++;
    placeStuck(g, ball);
    emit(g, "catch", { x: ball.x, y: ball.y });
    return;
  }
  // curved rebound: blend reflection normal of the cup with classic positional aim
  const slope = (2 * PADDLE.depth * u) / PADDLE.half; // dy/dx of cup surface
  let nx = -slope, ny = -1; // normal pointing up & toward cup center
  const nl = Math.hypot(nx, ny);
  nx /= nl; ny /= nl;
  const speed = Math.max(g.speed, Math.hypot(ball.vx, ball.vy));
  // outgoing angle: from vertical, proportional to contact offset + curvature
  let ang = -Math.PI / 2 + u * 1.02;
  // curve-ball spin: paddle swipe imparts spin, plus edge contact
  ball.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, ball.spin * 0.25 + p.vx * 0.0075 + u * 1.6));
  ang += Math.max(-0.18, Math.min(0.18, p.vx * 0.00022));
  ang = Math.max(-Math.PI + 0.42, Math.min(-0.42, ang));
  ball.vx = Math.cos(ang) * speed;
  ball.vy = Math.sin(ang) * speed;
  ball.y = sy - BALL_R - 0.5;
  p.flash = 1;
  g.combo = 0;
  emit(g, "paddle", { x: ball.x, y: ball.y, u, spin: ball.spin });
}

function spawnMultiball(g) {
  const src = g.balls.find((b) => !b.stuck) || g.balls[0];
  if (!src) return;
  const base = Math.atan2(src.vy || -1, src.vx || 0.01);
  for (const off of [-0.55, 0.55]) {
    if (g.balls.length >= 6) break;
    let a = base + off;
    const sp = g.speed;
    let vx = Math.cos(a) * sp, vy = Math.sin(a) * sp;
    if (src.stuck) { vx = Math.sin(off) * sp; vy = -Math.cos(off) * sp; }
    g.balls.push({ id: g.nextId++, x: src.x, y: src.stuck ? src.y - 4 : src.y, vx, vy, spin: -src.spin, stuck: false, stickU: 0, held: 0, trail: [] });
  }
  if (src.stuck) { src.stuck = false; src.vy = -g.speed; src.vx = 0; if (g.status === "ready") g.status = "playing"; }
  g.multiballs++;
  emit(g, "multiball", { x: src.x, y: src.y });
}

function nextWave(g) {
  g.wavesCleared++;
  g.score += 500 * g.wave;
  g.wave++;
  const lv = getEndlessLevel(g.seed || "arcade", g.wave);
  g.bricks = lv.bricks.map((b) => ({ ...b }));
  g.baseSpeed = lv.speed;
  g.speed = lv.speed;
  g.drops = [];
  g.paddle.magnet = 0;
  serveBall(g);
  emit(g, "wave", { wave: g.wave });
}

export function stepGame(g, input = {}) {
  if (g.status === "won" || g.status === "lost") return g;
  const dt = DT;
  g.tick++;
  g.time = g.tick * dt;
  g.events.length = 0;
  const p = g.paddle;

  // paddle motion (target x from pointer / keys)
  const prevX = p.x;
  let target = Number.isFinite(input.px) ? Math.round(Math.max(0, Math.min(FIELD.w, input.px)) * 2) / 2 : p.target;
  target = Math.max(PADDLE.half + 4, Math.min(FIELD.w - PADDLE.half - 4, target));
  p.target = target;
  const dx = target - p.x;
  const maxStep = PADDLE.speed * dt;
  p.x += Math.max(-maxStep, Math.min(maxStep, dx));
  p.vx = (p.x - prevX) / dt;
  p.flash = Math.max(0, p.flash - dt * 5);
  if (p.magnet > 0) p.magnet = Math.max(0, p.magnet - dt);

  // serve / held balls
  for (const b of g.balls) {
    if (!b.stuck) continue;
    placeStuck(g, b);
    b.held += dt;
    if (g.status === "ready") g.serveTicks++;
    const autoLaunch = (g.status === "ready" && g.serveTicks > TICK_HZ * 6) || b.held > MAGNET_MAX + (g.status === "ready" ? 99 : 0);
    if (input.launch || autoLaunch) launchBall(g, b, input.aim || 0);
  }

  // speed ramp
  g.speed = Math.min(MAX_SPEED, g.baseSpeed + g.time * 0.9 + g.bricksBroken * 0.35);

  const SUB = 3;
  for (const ball of g.balls) {
    if (ball.stuck) continue;
    for (let s = 0; s < SUB; s++) {
      const h = dt / SUB;
      applyFields(g, ball, h);
      ball.x += ball.vx * h;
      ball.y += ball.vy * h;
      // walls
      if (ball.x - BALL_R < 0) { ball.x = BALL_R; ball.vx = Math.abs(ball.vx); ball.spin *= -0.7; emit(g, "wall", { x: ball.x, y: ball.y }); }
      if (ball.x + BALL_R > FIELD.w) { ball.x = FIELD.w - BALL_R; ball.vx = -Math.abs(ball.vx); ball.spin *= -0.7; emit(g, "wall", { x: ball.x, y: ball.y }); }
      if (ball.y - BALL_R < 0) { ball.y = BALL_R; ball.vy = Math.abs(ball.vy); emit(g, "wall", { x: ball.x, y: ball.y }); }
      collideBricks(g, ball);
      paddleCollide(g, ball, input);
      if (ball.stuck) break;
    }
    normalizeSpeed(g, ball);
    ball.trail.push(ball.x, ball.y);
    if (ball.trail.length > 28) ball.trail.splice(0, ball.trail.length - 28);
  }

  // anti-stall: near-horizontal rallies get nudged vertical
  const live = g.balls.filter((b) => !b.stuck);
  if (live.length && live.every((b) => Math.abs(b.vy) < 70)) g.flatTicks++;
  else g.flatTicks = 0;
  if (g.flatTicks > TICK_HZ * 2.5) {
    for (const b of live) { b.vy += b.vy >= 0 ? 120 : -120; normalizeSpeed(g, b); }
    g.flatTicks = 0;
  }

  // lost balls
  const before = g.balls.length;
  g.balls = g.balls.filter((b) => b.y - BALL_R <= FIELD.h + 10);
  if (g.balls.length < before) emit(g, "drain", {});
  if (g.balls.length === 0) {
    g.lives--;
    g.livesLost++;
    g.combo = 0;
    g.drops = [];
    p.magnet = 0;
    emit(g, "life", { lives: g.lives });
    if (g.lives <= 0) {
      g.status = "lost";
      emit(g, "lost", {});
      return g;
    }
    serveBall(g);
  }

  // drops
  for (const d of g.drops) {
    d.y += d.vy * dt;
    if (d.y + 10 >= PADDLE.y - 6 && d.y - 10 <= PADDLE.y + PADDLE.thick + 8 && Math.abs(d.x - p.x) <= PADDLE.half + 10) {
      d.caught = true;
      if (d.kind === "multi") spawnMultiball(g);
      else { p.magnet = 9; emit(g, "magnet", { x: d.x, y: d.y }); }
    }
  }
  g.drops = g.drops.filter((d) => !d.caught && d.y < FIELD.h + 20);

  // clear check
  if (remainingBreakable(g) === 0) {
    if (g.mode === "endless") {
      nextWave(g);
    } else {
      g.status = "won";
      g.score += g.lives * 400 + Math.max(0, Math.round((g.par - g.time) * 10));
      emit(g, "won", {});
    }
  }
  return g;
}

// ---------------------------------------------------------------- bot pilot (deterministic demo / solvability)
export function botInput(g, mem = {}) {
  const p = g.paddle;
  const stuck = g.balls.find((b) => b.stuck);
  if (stuck) {
    // slide to a launch spot that aims toward remaining bricks, then launch
    const target = aimSpot(g);
    mem.serve = (mem.serve || 0) + 1;
    const launch = mem.serve > 40 && Math.abs(p.x - target) < 6;
    if (launch) mem.serve = 0;
    return { px: target, launch, magnet: false };
  }
  // choose the most threatening ball: lowest descending ball
  let threat = null;
  for (const b of g.balls) {
    if (b.vy > 0 && b.y > 200) {
      if (!threat || b.y > threat.y) threat = b;
    }
  }
  let px;
  if (threat) {
    const land = predictLanding(g, threat);
    // offset contact so the rebound heads toward the densest remaining brick column
    const col = densestColumn(g);
    const want = col === null ? 0 : Math.max(-0.75, Math.min(0.75, (col - land) / 260));
    px = land - want * PADDLE.half;
  } else {
    const b = g.balls[0];
    px = b ? b.x : FIELD.w / 2;
  }
  // catch drops if no imminent threat
  const drop = g.drops.find((d) => d.y > 380);
  if (drop && (!threat || threat.y < 420)) px = drop.x;
  // magnet: hold a caught ball briefly then release
  const magnet = false;
  return { px, launch: false, magnet };
}

function aimSpot(g) {
  const col = densestColumn(g);
  return col === null ? FIELD.w / 2 : Math.max(80, Math.min(FIELD.w - 80, col));
}

function densestColumn(g) {
  const counts = new Array(COLS).fill(0);
  for (const b of g.bricks) if (b.hp > 0 && b.type !== "anchor") counts[b.col] += b.type === "armor" ? 1.5 : 1;
  let best = -1, bi = -1;
  for (let c = 0; c < COLS; c++) if (counts[c] > best + 0.01) { best = counts[c]; bi = c; }
  if (best <= 0) return null;
  return BRICK.left + bi * (BRICK.w + BRICK.gap) + BRICK.w / 2;
}

export function predictLanding(g, ball) {
  // straight-line projection with wall unfolding (ignores vortex bend; bot corrects by tracking)
  let x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy;
  const targetY = PADDLE.y - BALL_R;
  if (vy <= 1) return x;
  // step coarsely
  const steps = 240;
  const tTotal = (targetY - y) / vy;
  const h = Math.max(0.001, tTotal / steps) ;
  let t = 0;
  let guard = 0;
  while (y < targetY && guard++ < 2000) {
    x += vx * h; y += vy * h; t += h;
    if (x < BALL_R) { x = 2 * BALL_R - x; vx = -vx; }
    if (x > FIELD.w - BALL_R) { x = 2 * (FIELD.w - BALL_R) - x; vx = -vx; }
    if (t > 6) break;
  }
  void t;
  return Math.max(BALL_R, Math.min(FIELD.w - BALL_R, x));
}

// ---------------------------------------------------------------- replay log
export function recordTick(log, tick, input) {
  const px = Math.round(Math.max(0, Math.min(FIELD.w, Number.isFinite(input.px) ? input.px : 240)) * 2) / 2;
  const flags = (input.launch ? 1 : 0) | (input.magnet ? 2 : 0);
  const last = log[log.length - 1];
  if (last && last[1] === px && last[2] === flags) return;
  log.push([tick, px, flags]);
}

export function sanitizeInputs(raw) {
  if (!Array.isArray(raw)) throw new Error("inputs must be an array");
  if (raw.length > 250000) throw new Error("inputs too long");
  let prev = 0;
  return raw.map((e) => {
    if (!Array.isArray(e) || e.length < 3) throw new Error("bad input entry");
    const [t, px, f] = e;
    if (!Number.isInteger(t) || t < prev || t > MAX_TICKS) throw new Error("bad input tick");
    if (typeof px !== "number" || !Number.isFinite(px) || px < 0 || px > FIELD.w) throw new Error("bad paddle position");
    if (!Number.isInteger(f) || f < 0 || f > 3) throw new Error("bad input flags");
    prev = t;
    return [t, px, f];
  });
}

function expandLog(log) {
  return log;
}

export function replayGame(level, inputs, maxTicks = MAX_TICKS) {
  const g = createGame(level);
  const log = expandLog(inputs);
  let idx = 0;
  let cur = { px: FIELD.w / 2, launch: false, magnet: false };
  const waves = [];
  while (g.tick < maxTicks && g.status !== "won" && g.status !== "lost") {
    const nextTick = g.tick + 1;
    while (idx < log.length && log[idx][0] <= nextTick) {
      cur = { px: log[idx][1], launch: !!(log[idx][2] & 1), magnet: !!(log[idx][2] & 2) };
      idx++;
    }
    stepGame(g, cur);
    if (g.mode === "endless" && g.status === "ready" && g.events.some((e) => e.type === "wave")) waves.push(g.wave);
  }
  return g;
}

export function runBot(level, maxTicks = MAX_TICKS) {
  const g = createGame(level);
  const log = [];
  const mem = {};
  while (g.tick < maxTicks && g.status !== "won" && g.status !== "lost") {
    const inp = botInput(g, mem);
    recordTick(log, g.tick + 1, inp);
    stepGame(g, inp);
  }
  return { game: g, log };
}

export function scoreGame(g) {
  const cleared = g.mode === "endless" ? g.wavesCleared : g.status === "won" ? 1 : 0;
  let stars = 0;
  if (g.status === "won") stars = g.livesLost === 0 ? 3 : g.livesLost === 1 ? 2 : 1;
  return {
    status: g.status,
    won: g.status === "won",
    score: Math.round(g.score),
    stars,
    lives: g.lives,
    livesLost: g.livesLost,
    time: Math.round(g.time * 10) / 10,
    bricksBroken: g.bricksBroken,
    maxCombo: g.maxCombo,
    multiballs: g.multiballs,
    vortexHits: g.vortexHits,
    catches: g.catches,
    wavesCleared: g.wavesCleared,
    cleared
  };
}

export function buildShareCard(dateStr, s) {
  const stars = "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  const vortex = "🌀".repeat(Math.min(6, s.vortexHits));
  return [
    "VORTEXBREAK DAILY WALL " + dateStr,
    stars + "  SCORE " + s.score,
    "BRICKS " + s.bricksBroken + " · COMBO x" + s.maxCombo + " · " + s.time + "s",
    "VORTEX " + (vortex || "—") + " · MULTIBALL x" + s.multiballs,
    s.livesLost === 0 ? "FLAWLESS MAGNET RUN" : "LIVES LOST " + s.livesLost
  ].join("\n");
}

export function levelSignature(level) {
  return level.rows.join("/");
}
