// SpirePong isomorphic engine — curved elliptical arena, power paddles, deterministic bot & UTC daily rally.
// Pure logic, zero DOM. Cosmetics never enter this module (see locker.mjs), so every skin is stat-identical.
// Self-contained copies of ForgeKit core helpers (hashString, mulberry32, dailySeed, stateChecksum,
// formatShareCard) so this module resolves identically from src/, /shared/, and the static ZIP.
function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function dailySeed(dateStr, salt = "forgekit") { return hashString(salt + ":" + dateStr); }
function canonicalJson(v) {
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
function stateChecksum(state) { return hashString(canonicalJson(state)).toString(16).padStart(8, "0"); }
function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], streak = 0, tag = "" }) {
  const s = Math.max(0, Math.min(stars, maxStars));
  const starStr = "★".repeat(s) + "☆".repeat(maxStars - s);
  const parts = [starStr];
  if (score !== undefined && score !== null) parts.push("SCORE " + score);
  if (streak > 0) parts.push("STREAK " + streak + "d");
  const lines = [(title + " " + mode + (dateStr ? " " + dateStr : "")).trim(), parts.join(" | ")];
  if (Array.isArray(gridRows)) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

export const ARENA = Object.freeze({ A: 480, B: 300, BALL_R: 9 });
export const PADDLE = Object.freeze({ HALF: 0.36, TRAVEL: 0.6, SPEED: 2.7, THICK: 16 });
export const GOAL_HALF = PADDLE.TRAVEL + PADDLE.HALF; // 0.96 rad goal mouth on each cap
export const PHYS = Object.freeze({
  BASE_SPEED: 400,
  MAX_SPEED: 980,
  RALLY_GAIN: 1.028,
  POWER_GAIN: 1.34,
  ENGLISH: 0.62,
  SPIN_FROM_PADDLE: 0.55,
  CURVE: 1.35,
  SPIN_DECAY: 0.55,
  SERVE_DELAY_MS: 1100,
  WIN_SCORE: 7,
  DT: 1 / 240
});

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function paddleCenterAngle(seat, u) {
  return seat === 0 ? Math.PI - u * PADDLE.TRAVEL : 0 + u * PADDLE.TRAVEL;
}

export function getDailyConfig(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const rng = mulberry32(dailySeed(dateStr, "spirepong-daily-rally"));
  const curve = 0.55 + rng() * 0.45;
  const botSkill = 0.40 + rng() * 0.10;
  const serveSpread = 0.25 + rng() * 0.35;
  const tempo = 0.94 + rng() * 0.14;
  const name = ["Brass Meridian", "Obsidian Arc", "Solar Rim", "Cryo Crescent", "Steel Halo", "Spire Orbit"][Math.floor(rng() * 6)];
  return { dateStr, seedKey: "daily:" + dateStr, curve, botSkill, serveSpread, tempo, name, mode: "daily" };
}

export function getBotConfig(seedKey = "bot") {
  const rng = mulberry32(hashString("spirepong-bot:" + seedKey));
  return { seedKey: "bot:" + seedKey, curve: 0.7, botSkill: 0.48 + rng() * 0.05, serveSpread: 0.4, tempo: 1, name: "Bot Rally", mode: "bot" };
}

export function getLocalConfig(seedKey = "local") {
  return { seedKey: "local:" + seedKey, curve: 0.7, botSkill: 0, serveSpread: 0.4, tempo: 1, name: "Local Duel", mode: "local" };
}

export function createMatch(config, { mode } = {}) {
  const m = {
    config,
    mode: mode || config.mode || "bot",
    rng: mulberry32(hashString("spirepong:" + config.seedKey)),
    timeMs: 0,
    acc: 0,
    score: [0, 0],
    rally: 0,
    longestRally: 0,
    serveInMs: 600,
    serveTo: 1,
    serveCount: 0,
    phase: "serve",
    winner: null,
    ball: { x: 0, y: 0, vx: 0, vy: 0, spin: 0, speed: PHYS.BASE_SPEED * config.tempo },
    paddles: [
      { u: 0, vu: 0, target: 0, power: 0, armed: false, hits: 0, powerShots: 0 },
      { u: 0, vu: 0, target: 0, power: 0, armed: false, hits: 0, powerShots: 0 }
    ],
    inputs: [
      { axis: 0, target: null },
      { axis: 0, target: null }
    ],
    bot: { thinkIn: 0, aim: 0, powerRoll: 0 },
    events: [],
    log: [],
    stats: { returns: [0, 0], wallBounces: 0, powerShots: [0, 0], cleanHits: [0, 0] }
  };
  return m;
}

export function applyInput(m, { seat, axis, target, power }) {
  if (seat !== 0 && seat !== 1) return;
  const inp = m.inputs[seat];
  if (axis !== undefined) inp.axis = clamp(Number(axis) || 0, -1, 1);
  if (target !== undefined) inp.target = target === null ? null : clamp(Number(target) || 0, -1, 1);
  if (power) armPower(m, seat);
}

export function armPower(m, seat) {
  const p = m.paddles[seat];
  if (p.power >= 1 && !p.armed && m.phase !== "matchover") {
    p.armed = true;
    m.events.push({ type: "arm", seat });
    return true;
  }
  return false;
}

function serve(m) {
  const dir = m.serveTo === 0 ? -1 : 1;
  const ang = (m.rng() * 2 - 1) * m.config.serveSpread;
  const sp = PHYS.BASE_SPEED * m.config.tempo;
  m.ball.x = 0;
  m.ball.y = 0;
  m.ball.vx = Math.cos(ang) * sp * dir;
  m.ball.vy = Math.sin(ang) * sp;
  m.ball.spin = 0;
  m.ball.speed = sp;
  m.rally = 0;
  m.serveCount++;
  m.phase = "play";
  m.events.push({ type: "serve" });
}

function botThink(m, dt) {
  const b = m.bot;
  const p = m.paddles[1];
  b.thinkIn -= dt;
  const skill = m.config.botSkill;
  if (b.thinkIn <= 0) {
    b.thinkIn = 0.09 + (1 - skill) * 0.16;
    const ball = m.ball;
    let aimY;
    if (m.phase !== "play" || ball.vx <= 0) {
      aimY = ball.y * 0.35; // drift back toward middle while ball is away
    } else {
      // Predict where the ball reaches the right cap, with skill-scaled error.
      const capX = ARENA.A - ARENA.BALL_R - 30;
      const t = Math.max(0, (capX - ball.x) / Math.max(1, ball.vx));
      aimY = ball.y + ball.vy * t + ball.spin * t * t * 40;
      const span = ARENA.B * 2;
      aimY = ((aimY + ARENA.B) % (span * 2) + span * 2) % (span * 2);
      if (aimY > span) aimY = span * 2 - aimY;
      aimY -= ARENA.B;
      aimY += (m.rng() * 2 - 1) * (1 - skill) * 150;
    }
    const theta = Math.asin(clamp(aimY / ARENA.B, -1, 1));
    b.aim = clamp(theta / PADDLE.TRAVEL, -1, 1);
    if (p.power >= 1 && !p.armed && m.rng() < skill * 0.5) armPower(m, 1);
  }
  p.target = b.aim;
}

function movePaddle(m, seat, dt) {
  const p = m.paddles[seat];
  const inp = m.inputs[seat];
  const prev = p.u;
  let desired = null;
  if (inp.target !== null && inp.target !== undefined) desired = inp.target;
  else if (seat === 1 && p.target !== null && (m.mode === "bot" || m.mode === "daily")) desired = p.target;
  if (Math.abs(inp.axis) > 0.01) {
    p.u += inp.axis * PADDLE.SPEED * dt;
  } else if (desired !== null) {
    const d = desired - p.u;
    const step = PADDLE.SPEED * dt;
    p.u += Math.abs(d) <= step ? d : Math.sign(d) * step;
  }
  p.u = clamp(p.u, -1, 1);
  p.vu = dt > 0 ? (p.u - prev) / dt : 0;
}

function reflect(ball, nx, ny) {
  const d = ball.vx * nx + ball.vy * ny;
  ball.vx -= 2 * d * nx;
  ball.vy -= 2 * d * ny;
}

function setSpeed(ball, sp) {
  const cur = Math.hypot(ball.vx, ball.vy) || 1;
  ball.vx *= sp / cur;
  ball.vy *= sp / cur;
  ball.speed = sp;
}

function stepPhysics(m, dt) {
  const ball = m.ball;
  // Curve from spin: lateral acceleration perpendicular to velocity.
  const sp = Math.hypot(ball.vx, ball.vy) || 1;
  const px = -ball.vy / sp, py = ball.vx / sp;
  const curve = ball.spin * PHYS.CURVE * m.config.curve * sp;
  ball.vx += px * curve * dt;
  ball.vy += py * curve * dt;
  ball.spin *= Math.exp(-PHYS.SPIN_DECAY * dt);
  // Anti-stall: never let the ball drift into a near-vertical wall-to-wall loop.
  const spd0 = Math.hypot(ball.vx, ball.vy) || 1;
  const minVx = 0.34 * spd0;
  if (Math.abs(ball.vx) < minVx) {
    const sx = ball.vx < 0 ? -1 : ball.vx > 0 ? 1 : (ball.x > 0 ? -1 : 1);
    const sy = ball.vy < 0 ? -1 : 1;
    ball.vx = sx * minVx;
    ball.vy = sy * Math.sqrt(Math.max(0, spd0 * spd0 - minVx * minVx));
  }
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  const a = ARENA.A - ARENA.BALL_R, b = ARENA.B - ARENA.BALL_R;
  const f = (ball.x / a) ** 2 + (ball.y / b) ** 2;
  if (f < 1) return;
  // Push back onto boundary.
  const k = 1 / Math.sqrt(f);
  ball.x *= k * 0.9995;
  ball.y *= k * 0.9995;
  const theta = Math.atan2(ball.y / b, ball.x / a);
  let nx = ball.x / (a * a), ny = ball.y / (b * b);
  const nl = Math.hypot(nx, ny) || 1;
  nx /= nl; ny /= nl;

  const dLeft = Math.abs(wrapAngle(theta - Math.PI));
  const dRight = Math.abs(wrapAngle(theta));
  let seat = -1;
  if (dLeft < GOAL_HALF) seat = 0;
  else if (dRight < GOAL_HALF) seat = 1;

  if (seat >= 0) {
    const p = m.paddles[seat];
    const c = paddleCenterAngle(seat, p.u);
    const off = wrapAngle(theta - c);
    if (Math.abs(off) <= PADDLE.HALF + 0.012) {
      // Paddle return.
      reflect(ball, nx, ny);
      const o = clamp(off / PADDLE.HALF, -1, 1);
      // English: deflect along the arena tangent depending on where it struck.
      const tx = -a * Math.sin(theta), ty = b * Math.cos(theta);
      const tl = Math.hypot(tx, ty) || 1;
      let speed = Math.min(PHYS.MAX_SPEED, Math.hypot(ball.vx, ball.vy) * PHYS.RALLY_GAIN);
      ball.vx += (tx / tl) * o * PHYS.ENGLISH * speed * (seat === 0 ? 1 : -1) * 0.6;
      ball.vy += (ty / tl) * o * PHYS.ENGLISH * speed * (seat === 0 ? 1 : -1) * 0.6;
      ball.spin = clamp(ball.spin * 0.4 + o * 0.7 + p.vu * PHYS.SPIN_FROM_PADDLE * (seat === 0 ? -1 : 1), -1.6, 1.6);
      let power = false;
      if (p.armed) {
        p.armed = false;
        p.power = 0;
        speed = Math.min(PHYS.MAX_SPEED, speed * PHYS.POWER_GAIN);
        ball.spin = clamp(ball.spin + (o >= 0 ? 0.6 : -0.6), -1.8, 1.8);
        p.powerShots++;
        m.stats.powerShots[seat]++;
        power = true;
      }
      setSpeed(ball, speed);
      // Make sure it heads inward.
      if (ball.vx * nx + ball.vy * ny > 0) reflect(ball, nx, ny);
      p.hits++;
      m.stats.returns[seat]++;
      if (Math.abs(o) < 0.25) m.stats.cleanHits[seat]++;
      p.power = Math.min(1, p.power + (Math.abs(o) < 0.25 ? 0.27 : 0.2));
      m.paddles[1 - seat].power = Math.min(1, m.paddles[1 - seat].power + 0.06);
      m.rally++;
      m.longestRally = Math.max(m.longestRally, m.rally);
      m.events.push({ type: power ? "power" : "hit", seat, clean: Math.abs(o) < 0.25 });
      return;
    }
    // Missed: goal for the other seat.
    const scorer = 1 - seat;
    m.score[scorer]++;
    m.events.push({ type: "goal", seat: scorer });
    if (m.score[scorer] >= PHYS.WIN_SCORE) {
      m.phase = "matchover";
      m.winner = scorer;
      ball.vx = 0; ball.vy = 0;
      m.events.push({ type: "matchover", seat: scorer });
    } else {
      m.phase = "serve";
      m.serveInMs = PHYS.SERVE_DELAY_MS;
      m.serveTo = seat; // serve toward the player who conceded
      ball.x = 0; ball.y = 0; ball.vx = 0; ball.vy = 0; ball.spin = 0;
    }
    return;
  }
  const vxBefore = ball.vx;
  reflect(ball, nx, ny);
  // Shoulder bounces must not reverse horizontal travel, or the ball can ping-pong
  // between the top and bottom curves forever without reaching either paddle.
  if (vxBefore !== 0 && Math.sign(ball.vx) !== Math.sign(vxBefore)) ball.vx = -ball.vx;
  const wsp = Math.hypot(ball.vx, ball.vy) || 1;
  const wmin = 0.42 * wsp;
  if (Math.abs(ball.vx) < wmin) {
    const sx = ball.vx < 0 ? -1 : 1;
    const sy = ball.vy < 0 ? -1 : 1;
    ball.vx = sx * wmin;
    ball.vy = sy * Math.sqrt(Math.max(0, wsp * wsp - wmin * wmin));
  }
  m.stats.wallBounces++;
  m.events.push({ type: "wall" });
}

export function stepTick(m) {
  const dt = PHYS.DT;
  m.tick = (m.tick || 0) + 1;
  m.timeMs += dt * 1000;
  if (m.phase === "matchover") return;
  if (m.mode === "bot" || m.mode === "daily") botThink(m, dt);
  movePaddle(m, 0, dt);
  movePaddle(m, 1, dt);
  if (m.phase === "serve") {
    m.serveInMs -= dt * 1000;
    if (m.serveInMs <= 0) serve(m);
    return;
  }
  stepPhysics(m, dt);
}

export function advance(m, ms) {
  m.acc += Math.max(0, ms);
  const stepMs = PHYS.DT * 1000;
  let guard = 0;
  while (m.acc >= stepMs - 1e-9 && guard++ < 200000) {
    m.acc -= stepMs;
    stepTick(m);
  }
}

export function advanceTo(m, tMs) {
  advance(m, tMs - m.timeMs);
}

// Record a player input at the current match time (for authoritative daily replay).
export function recordInput(m, input) {
  const e = { t: Math.round((m.tick || 0) * PHYS.DT * 1000) };
  if (input.seat === 1) e.seat = 1; else e.seat = 0;
  if (input.axis !== undefined) e.axis = clamp(Number(input.axis) || 0, -1, 1);
  if (input.target !== undefined) e.target = input.target === null ? null : clamp(Number(input.target) || 0, -1, 1);
  if (input.power) e.power = true;
  m.log.push(e);
  applyInput(m, e);
}

export function replayLog(config, log, untilMs, { mode = "daily" } = {}) {
  const m = createMatch(config, { mode });
  m.tick = 0;
  const stepMs = PHYS.DT * 1000;
  // Inputs are stamped with rounded ms; snap them back to the exact simulation tick.
  const sorted = log.map((e, i) => ({ ...e, i, tick: Math.round(e.t / stepMs) })).sort((a, b) => a.tick - b.tick || a.i - b.i);
  const endTick = Math.round(untilMs / stepMs);
  let idx = 0;
  while (m.tick < endTick) {
    while (idx < sorted.length && sorted[idx].tick <= m.tick) { applyInput(m, sorted[idx]); idx++; }
    stepTick(m);
  }
  while (idx < sorted.length && sorted[idx].tick <= m.tick) { applyInput(m, sorted[idx]); idx++; }
  return m;
}

// Scripted "skilled human" for seat 0: tracks the ball with pointer-like targets and fires power when charged.
// Scripted "skilled human" for seat 0: tracks the ball with pointer-like targets and fires power when charged.
export function simulateSkilled(config, { untilMs = 6 * 60 * 1000, skill = 0.92, mode = "daily" } = {}) {
  const m = createMatch(config, { mode });
  const log = [];
  let nextThink = 0;
  const rng = mulberry32(hashString("skilled:" + config.seedKey));
  m.tick = 0;
  while (m.timeMs < untilMs && m.phase !== "matchover") {
    if (m.timeMs >= nextThink) {
      nextThink += 60;
      const ball = m.ball;
      let aimY;
      if (m.phase !== "play" || ball.vx >= 0) aimY = ball.y * 0.35;
      else {
        const capX = -(ARENA.A - ARENA.BALL_R - 30);
        const t = Math.max(0, (capX - ball.x) / Math.min(-1, ball.vx));
        aimY = ball.y + ball.vy * t;
        const span = ARENA.B * 2;
        aimY = ((aimY + ARENA.B) % (span * 2) + span * 2) % (span * 2);
        if (aimY > span) aimY = span * 2 - aimY;
        aimY -= ARENA.B;
        aimY += (rng() * 2 - 1) * (1 - skill) * 150;
      }
      const theta = Math.asin(clamp(aimY / ARENA.B, -1, 1));
      const target = clamp(theta / PADDLE.TRAVEL, -1, 1);
      const e = { t: Math.round((m.tick || 0) * PHYS.DT * 1000), seat: 0, target };
      if (m.paddles[0].power >= 1 && !m.paddles[0].armed) e.power = true;
      log.push(e);
      applyInput(m, e);
    }
    stepTick(m);
  }
  return { match: m, log };
}

export function simulateIdle(config, untilMs = 6 * 60 * 1000) {
  const m = createMatch(config, { mode: config.mode });
  advance(m, untilMs);
  return m;
}

export function matchScore(m, seat = 0) {
  return m.score[seat] * 150 + m.longestRally * 20 + m.stats.powerShots[seat] * 40 + m.stats.cleanHits[seat] * 10;
}

export function matchStars(m, seat = 0) {
  if (m.winner !== seat) return m.score[seat] >= 4 ? 1 : 0;
  return m.score[1 - seat] <= 2 ? 3 : 2;
}

export function buildShareCard(dateStr, m, seat = 0, streak = 0) {
  const glyphs = goalSequence(m).map((g) => (g === seat ? "▰" : "▱"));
  const grid = [];
  for (let i = 0; i < glyphs.length; i += 7) grid.push(glyphs.slice(i, i + 7).join(""));
  if (!grid.length) grid.push("▱");
  return formatShareCard({
    title: "SPIREPONG",
    dateStr,
    mode: "DAILY RALLY",
    score: matchScore(m, seat),
    stars: matchStars(m, seat),
    gridRows: [...grid, "RALLY " + m.score[seat] + "–" + m.score[1 - seat] + " · LONGEST " + m.longestRally + " · POWER " + m.stats.powerShots[seat]],
    streak,
    tag: "#SpirePong #SpireLocker"
  });
}

export function goalSequence(m) {
  return m.events.filter((e) => e.type === "goal").map((e) => e.seat);
}

export function physicsFingerprint(m) {
  return stateChecksum({
    t: Math.round(m.timeMs),
    ball: [m.ball.x, m.ball.y, m.ball.vx, m.ball.vy, m.ball.spin].map((v) => Math.round(v * 1e6) / 1e6),
    paddles: m.paddles.map((p) => [p.u, p.power, p.armed, p.hits]),
    score: m.score,
    rally: m.rally,
    phase: m.phase,
    winner: m.winner
  });
}

export function publicState(m) {
  return {
    timeMs: Math.round(m.timeMs),
    phase: m.phase,
    score: m.score.slice(),
    rally: m.rally,
    longestRally: m.longestRally,
    winner: m.winner,
    ball: { ...m.ball },
    paddles: m.paddles.map((p) => ({ u: p.u, power: p.power, armed: p.armed }))
  };
}
