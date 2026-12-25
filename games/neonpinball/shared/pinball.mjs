// NeonPinball — deterministic 2D pinball physics (Node + browser).
function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
    throw new Error("dailySeed requires YYYY-MM-DD date string, got: " + dateStr);
  }
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], streak = 0, tag = "" }) {
  const starStr = "★".repeat(Math.max(0, Math.min(stars, maxStars))) + "☆".repeat(Math.max(0, maxStars - Math.max(0, Math.min(stars, maxStars))));
  const statsParts = [starStr];
  if (score !== undefined && score !== null) statsParts.push("SCORE " + score);
  if (streak > 0) statsParts.push("STREAK " + streak + "d");
  const lines = [(title + " " + mode + (dateStr ? " " + dateStr : "")).trim(), statsParts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

export const TABLE_W = 420;
export const TABLE_H = 760;
export const BALL_R = 8.2;
export const MODES = ["classic", "daily", "endless"];

const GRAVITY = 1180;
const MAX_SPEED = 1680;
const STEP = 1 / 240;

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function seg(x1, y1, x2, y2, extra = {}) {
  return { x1, y1, x2, y2, restitution: 0.42, kind: "wall", ...extra };
}

function arcPoints(cx, cy, rx, ry, a0, a1, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + (a1 - a0) * (i / n);
    pts.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return pts;
}

function chain(pts, extra = {}) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    out.push(seg(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, extra));
  }
  return out;
}

export function buildTable(mode = "classic", dateStr = utcDateKey()) {
  const daily = mode === "daily";
  const seedInfo = daily ? dailySeed(dateStr, "neonpinball") : { seed: hashString("neonpinball::" + mode), dateStr: null };
  const rng = mulberry32(seedInfo.seed >>> 0);
  const j = (amp) => (daily ? (rng() - 0.5) * amp : 0);

  const walls = [];
  // Cabinet rails
  walls.push(seg(18, 74, 18, 742, { kind: "rail" }));
  walls.push(seg(404, 78, 404, 742, { kind: "rail" }));
  walls.push(seg(78, 20, 338, 20, { kind: "rail" }));
  // Top-left shoulder
  walls.push(...chain(arcPoints(78, 78, 60, 58, Math.PI, Math.PI * 1.5, 8), { kind: "rail", joint: true }));
  // Plunger-lane arch: guides a launched ball left across the crown
  walls.push(...chain(arcPoints(338, 78, 66, 58, Math.PI * 1.5, Math.PI * 2.02, 10), { kind: "arch", joint: true }));
  // Plunger lane
  walls.push(seg(348, 156, 348, 708, { kind: "lane" }));
  walls.push(seg(348, 150, 360, 132, { kind: "lane" }));
  walls.push(seg(348, 712, 404, 712, { kind: "plunger-floor", restitution: 0.05 }));

  // Left ramp channel
  const rampShift = j(8);
  walls.push(seg(50, 236 + rampShift, 50, 508 + rampShift, { kind: "ramp" }));
  walls.push(seg(50, 236 + rampShift, 68, 214 + rampShift, { kind: "ramp" }));
  walls.push(seg(34, 548 + rampShift, 50, 508 + rampShift, { kind: "ramp-mouth" }));

  // Inlanes feeding the flippers
  walls.push(seg(28, 612, 112, 686, { kind: "inlane" }));
  walls.push(seg(330, 612, 286, 686, { kind: "inlane" }));

  // Slingshots
  const slings = [
    { x1: 64, y1: 548, x2: 116, y2: 616, kick: 520, side: "L" },
    { x1: 326, y1: 548, x2: 274, y2: 616, kick: 520, side: "R" }
  ];
  for (const s of slings) walls.push(seg(s.x1, s.y1, s.x2, s.y2, { kind: "sling", restitution: 0.72, sling: s }));

  const bumpers = [
    { id: "B1", x: 168 + j(14), y: 198 + j(12), r: 22, value: 100 },
    { id: "B2", x: 236 + j(14), y: 164 + j(10), r: 22, value: 100 },
    { id: "B3", x: 208 + j(12), y: 262 + j(12), r: 22, value: 150 }
  ];

  const dropX = 292 + j(8);
  const drops = [0, 1, 2, 3].map((i) => ({
    id: "D" + (i + 1),
    x1: dropX,
    y1: 392 + i * 34 + j(3),
    x2: dropX + 26,
    y2: 404 + i * 34 + j(3),
    down: false
  }));

  const lock = { x: 300 + j(10), y: 286 + j(8), r: 16 };
  const rampGate = { x: 34, y: 300 + rampShift, w: 16, h: 28 };

  const inserts = daily
    ? ["RUBY LANE", "AMBER ORBIT", "CHROME LOCK"][Math.floor(rng() * 3)]
    : mode === "endless" ? "ENDLESS REEL" : "CLASSIC CHROME";

  return {
    mode,
    date: daily ? dateStr : null,
    seed: seedInfo.seed >>> 0,
    inserts,
    rampBonus: daily ? 400 + Math.floor(rng() * 5) * 50 : 500,
    walls,
    bumpers,
    drops,
    slings,
    lock,
    rampGate,
    rampShift
  };
}

function closestOnSegment(px, py, s) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - s.x1) * dx + (py - s.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: s.x1 + dx * t, y: s.y1 + dy * t, t };
}

function clampSpeed(b) {
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > MAX_SPEED) {
    b.vx *= MAX_SPEED / sp;
    b.vy *= MAX_SPEED / sp;
  }
}

function resolveCircleSegment(ball, s, radius, events, tag) {
  const dxs = s.x2 - s.x1;
  const dys = s.y2 - s.y1;
  const len2 = dxs * dxs + dys * dys || 1;
  const tRaw = ((ball.x - s.x1) * dxs + (ball.y - s.y1) * dys) / len2;
  const c = closestOnSegment(ball.x, ball.y, s);
  let nx = ball.x - c.x;
  let ny = ball.y - c.y;
  let dist = Math.hypot(nx, ny);
  const minDist = ball.r + radius;
  if (dist >= minDist) return false;
  const endpoint = tRaw < 0 || tRaw > 1;
  if (endpoint && s.joint) {
    // Concave polyline joints otherwise return a radial normal and kill the curve.
    const len = Math.hypot(dxs, dys) || 1;
    nx = -dys / len;
    ny = dxs / len;
    if ((ball.x - c.x) * nx + (ball.y - c.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    dist = Math.max(dist, 1e-6);
  } else if (dist < 1e-6) {
    const len = Math.hypot(dxs, dys) || 1;
    nx = -dys / len;
    ny = dxs / len;
    dist = 1e-6;
  } else {
    nx /= dist;
    ny /= dist;
  }
  const push = minDist - dist + 0.05;
  ball.x += nx * push;
  ball.y += ny * push;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const rest = s.restitution ?? 0.42;
    ball.vx -= (1 + rest) * vn * nx;
    ball.vy -= (1 + rest) * vn * ny;
    if (s.kind === "sling" && s.sling) {
      ball.vx += nx * s.sling.kick * 0.55;
      ball.vy += ny * s.sling.kick * 0.55;
      events.push({ type: "sling", side: s.sling.side });
    } else {
      events.push({ type: tag || "wall", kind: s.kind });
    }
  }
  return true;
}

function flipperSegment(f) {
  return {
    x1: f.px,
    y1: f.py,
    x2: f.px + Math.cos(f.angle) * f.len,
    y2: f.py + Math.sin(f.angle) * f.len,
    restitution: 0.28,
    kind: "flipper"
  };
}

function makeFlippers() {
  return [
    {
      side: "L",
      px: 108,
      py: 668,
      len: 94,
      radius: 8.5,
      rest: 0.50,
      active: -0.55,
      angle: 0.50,
      omega: 0,
      pressed: false
    },
    {
      side: "R",
      px: 292,
      py: 668,
      len: 94,
      radius: 8.5,
      rest: Math.PI - 0.50,
      active: Math.PI + 0.55,
      angle: Math.PI - 0.50,
      omega: 0,
      pressed: false
    }
  ];
}

function serveBall(game) {
  const ball = {
    id: game.nextBallId++,
    x: 376,
    y: 690,
    vx: 0,
    vy: 0,
    r: BALL_R,
    state: "plunger",
    lockCooldown: 0
  };
  game.balls.push(ball);
  game.plunger.charge = 0;
  game.plunger.holding = false;
  game.message = "HOLD SPACE TO CHARGE";
  return ball;
}

export function createGame({ mode = "classic", date = utcDateKey() } = {}) {
  const table = buildTable(mode, date);
  const game = {
    mode,
    date,
    table,
    balls: [],
    flippers: makeFlippers(),
    plunger: { charge: 0, holding: false },
    score: 0,
    ballsLeft: 3,
    ballsUsed: 0,
    locked: 0,
    multiball: false,
    multiballCount: 0,
    locksMade: 0,
    dropBanks: 0,
    ramps: 0,
    bumperHits: 0,
    combo: 0,
    nextBallId: 1,
    over: false,
    ended: false,
    time: 0,
    message: "HOLD SPACE TO CHARGE",
    events: [],
    flash: {}
  };
  serveBall(game);
  return game;
}

export function setFlipper(game, side, pressed) {
  for (const f of game.flippers) {
    if (f.side === side) f.pressed = Boolean(pressed);
  }
}

export function setPlunger(game, holding) {
  const onLane = game.balls.some((b) => b.state === "plunger");
  if (!onLane) {
    game.plunger.holding = false;
    return;
  }
  if (holding) {
    game.plunger.holding = true;
  } else if (game.plunger.holding) {
    releasePlunger(game);
  }
}

export function releasePlunger(game) {
  const ball = game.balls.find((b) => b.state === "plunger");
  game.plunger.holding = false;
  if (!ball || game.over) {
    game.plunger.charge = 0;
    return false;
  }
  const charge = Math.max(0.28, game.plunger.charge);
  ball.vy = -(780 + charge * 820);
  ball.vx = 0;
  ball.state = "play";
  game.plunger.charge = 0;
  game.message = "BALL IN PLAY";
  game.events.push({ type: "launch", charge });
  return true;
}

function addScore(game, n) {
  const mult = game.multiball ? 2 : 1;
  game.score += Math.round(n * mult);
}

function resetDrops(game) {
  for (const d of game.table.drops) d.down = false;
}

function lockBall(game, ball) {
  ball.state = "locked";
  ball.vx = 0;
  ball.vy = 0;
  ball.x = game.table.lock.x;
  ball.y = game.table.lock.y;
  game.locked += 1;
  game.locksMade += 1;
  addScore(game, 750);
  game.events.push({ type: "lock", locked: game.locked });
  game.balls = game.balls.filter((b) => b !== ball);
  if (game.locked >= 2) {
    startMultiball(game);
    return;
  }
  game.message = "LOCK 1 OF 2";
  // Locking holds the ball and serves a replacement without costing a ball.
  if (!game.balls.some((b) => b.state === "plunger" || b.state === "play")) {
    serveBall(game);
  }
}

function startMultiball(game) {
  game.locked = 0;
  game.multiball = true;
  game.multiballCount += 1;
  game.message = "MULTIBALL";
  const spots = [
    { x: 150, y: 330, vx: 80, vy: -220 },
    { x: 250, y: 350, vx: -70, vy: -180 }
  ];
  for (let i = 0; i < 2; i++) {
    game.balls.push({
      id: game.nextBallId++,
      x: spots[i].x,
      y: spots[i].y,
      vx: spots[i].vx,
      vy: spots[i].vy,
      r: BALL_R,
      state: "play",
      lockCooldown: 1.4
    });
  }
  addScore(game, 2500);
  game.events.push({ type: "multiball", count: 2 });
}

function drainBall(game, ball) {
  game.balls = game.balls.filter((b) => b !== ball);
  game.events.push({ type: "drain" });
  const live = game.balls.filter((b) => b.state === "play" || b.state === "plunger");
  if (live.length > 0) {
    if (game.multiball && live.length === 1) {
      game.multiball = false;
      game.message = "MULTIBALL OVER";
    }
    return;
  }
  game.multiball = false;
  if (game.mode === "endless") {
    game.ballsUsed += 1;
    game.ballsLeft = 3;
    serveBall(game);
    game.message = "ENDLESS BALL";
    return;
  }
  game.ballsLeft -= 1;
  if (game.ballsLeft <= 0) {
    game.over = true;
    game.message = "GAME OVER";
    game.events.push({ type: "gameover", score: game.score });
    return;
  }
  serveBall(game);
}

function updateFlippers(game, dt) {
  for (const f of game.flippers) {
    const target = f.pressed ? f.active : f.rest;
    const speed = f.pressed ? 22 : 14;
    const diff = target - f.angle;
    const maxStep = speed * dt;
    const step = Math.max(-maxStep, Math.min(maxStep, diff));
    f.angle += step;
    f.omega = step / dt;
  }
}

function collideFlipper(game, ball, f, events) {
  const s = flipperSegment(f);
  const c = closestOnSegment(ball.x, ball.y, s);
  let nx = ball.x - c.x;
  let ny = ball.y - c.y;
  let dist = Math.hypot(nx, ny);
  const minDist = ball.r + f.radius;
  if (dist >= minDist) return;
  if (dist < 1e-6) {
    nx = 0;
    ny = -1;
    dist = 1e-6;
  } else {
    nx /= dist;
    ny /= dist;
  }
  ball.x += nx * (minDist - dist + 0.08);
  ball.y += ny * (minDist - dist + 0.08);

  const rx = c.x - f.px;
  const ry = c.y - f.py;
  const svx = -f.omega * ry;
  const svy = f.omega * rx;
  const rvx = ball.vx - svx;
  const rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const rest = Math.abs(f.omega) > 2 ? 0.18 : 0.32;
    const j = -(1 + rest) * vn;
    ball.vx += j * nx;
    ball.vy += j * ny;
    if (f.pressed && Math.abs(f.omega) > 4) {
      ball.vx += svx * 0.35;
      ball.vy += svy * 0.35 - 40;
      events.push({ type: "flip", side: f.side });
    }
  }
}

function stepBall(game, ball, dt, events) {
  if (ball.state === "locked") return;
  ball.lockCooldown = Math.max(0, (ball.lockCooldown || 0) - dt);

  if (ball.state === "plunger") {
    ball.x = 376;
    ball.vx = 0;
    if (ball.y > 690) ball.y = 690;
    ball.vy += GRAVITY * dt * 0.15;
    ball.y += ball.vy * dt;
    if (ball.y >= 690) {
      ball.y = 690;
      ball.vy = 0;
    }
    if (game.plunger.holding) {
      game.plunger.charge = Math.min(1, game.plunger.charge + dt * 0.85);
    }
    return;
  }

  ball.vy += GRAVITY * dt;
  ball.vx *= 0.9992;
  ball.vy *= 0.9996;
  clampSpeed(ball);
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  for (const w of game.table.walls) resolveCircleSegment(ball, w, 1.6, events, "wall");

  for (const b of game.table.bumpers) {
    const dx = ball.x - b.x;
    const dy = ball.y - b.y;
    const dist = Math.hypot(dx, dy) || 1e-6;
    const minDist = ball.r + b.r;
    if (dist < minDist) {
      const nx = dx / dist;
      const ny = dy / dist;
      ball.x = b.x + nx * (minDist + 0.2);
      ball.y = b.y + ny * (minDist + 0.2);
      const kick = 640;
      ball.vx = nx * kick + ball.vx * 0.15;
      ball.vy = ny * kick + ball.vy * 0.15;
      addScore(game, b.value);
      game.bumperHits += 1;
      game.combo += 1;
      game.flash[b.id] = 0.18;
      events.push({ type: "bumper", id: b.id });
    }
  }

  for (const d of game.table.drops) {
    if (d.down) continue;
    const hit = resolveCircleSegment(ball, { ...d, restitution: 0.55, kind: "drop" }, 3.2, events, "drop");
    if (hit) {
      d.down = true;
      addScore(game, 250);
      events.push({ type: "drop", id: d.id });
      if (game.table.drops.every((t) => t.down)) {
        game.dropBanks += 1;
        addScore(game, 1500);
        resetDrops(game);
        events.push({ type: "bank" });
        game.message = "DROP BANK";
      }
    }
  }

  for (const f of game.flippers) collideFlipper(game, ball, f, events);

  const lock = game.table.lock;
  if (ball.lockCooldown <= 0 && Math.hypot(ball.x - lock.x, ball.y - lock.y) < lock.r) {
    lockBall(game, ball);
    return;
  }

  const gate = game.table.rampGate;
  if (
    ball.vy < -80 &&
    ball.x > gate.x - 4 &&
    ball.x < gate.x + gate.w + 8 &&
    ball.y > gate.y &&
    ball.y < gate.y + gate.h &&
    !ball.rampLatch
  ) {
    ball.rampLatch = true;
    game.ramps += 1;
    addScore(game, game.table.rampBonus);
    events.push({ type: "ramp" });
    game.message = "RAMP";
  }
  if (ball.rampLatch && (ball.y > gate.y + gate.h + 40 || ball.vy > 40)) ball.rampLatch = false;

  if (
    ball.state === "play" &&
    ball.x > 352 &&
    ball.y > 680 &&
    Math.hypot(ball.vx, ball.vy) < 80 &&
    !game.balls.some((b) => b !== ball && b.state === "plunger")
  ) {
    ball.state = "plunger";
    ball.x = 376;
    ball.vx = 0;
    ball.vy = 0;
    game.message = "HOLD SPACE TO CHARGE";
  }

  if (ball.y > 748 && ball.x < 346) {
    drainBall(game, ball);
  } else if (ball.y > 790 || ball.x < -30 || ball.x > 450) {
    drainBall(game, ball);
  }
}

export function stepGame(game, dt) {
  if (game.over || game.ended) return game.events;
  const events = [];
  let remaining = Math.max(0, Math.min(0.05, dt));
  while (remaining > 1e-6) {
    const h = Math.min(STEP, remaining);
    remaining -= h;
    game.time += h;
    updateFlippers(game, h);
    const snapshot = game.balls.slice();
    // Ball-ball contacts during multiball
    const liveBalls = game.balls.filter((b) => b.state === "play");
    for (let i = 0; i < liveBalls.length; i++) {
      for (let j = i + 1; j < liveBalls.length; j++) {
        const a = liveBalls[i];
        const b = liveBalls[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1e-6;
        const minDist = a.r + b.r;
        if (dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2 + 0.02;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rvn < 0) {
            const imp = -(1 + 0.86) * rvn / 2;
            a.vx -= imp * nx;
            a.vy -= imp * ny;
            b.vx += imp * nx;
            b.vy += imp * ny;
          }
        }
      }
    }
    for (const ball of snapshot) {
      if (!game.balls.includes(ball)) continue;
      stepBall(game, ball, h, events);
    }
    for (const k of Object.keys(game.flash)) {
      game.flash[k] -= h;
      if (game.flash[k] <= 0) delete game.flash[k];
    }
  }
  game.events.push(...events);
  if (game.events.length > 40) game.events.splice(0, game.events.length - 40);
  return events;
}

export function endRun(game) {
  game.ended = true;
  game.over = true;
  game.message = "RUN BANKED";
  return game.score;
}

export function snapshot(game) {
  return {
    score: game.score,
    ballsLeft: game.ballsLeft,
    locked: game.locked,
    multiball: game.multiball,
    balls: game.balls.map((b) => ({ x: +b.x.toFixed(3), y: +b.y.toFixed(3), vx: +b.vx.toFixed(3), vy: +b.vy.toFixed(3), state: b.state })),
    drops: game.table.drops.map((d) => d.down),
    over: game.over,
    time: +game.time.toFixed(4)
  };
}

export function buildDailyShareCard({ date, score = 0, locks = 0, multiballs = 0, ramps = 0, banks = 0, streak = 0 }) {
  const stars = score >= 20000 ? 3 : score >= 8000 ? 2 : score >= 2500 ? 1 : 0;
  const marks = (n, glyph) => glyph.repeat(Math.max(0, Math.min(5, n))) + "·".repeat(Math.max(0, 5 - Math.min(5, n)));
  return formatShareCard({
    title: "NEONPINBALL",
    dateStr: date,
    mode: "DAILY TABLE",
    score,
    stars,
    streak,
    gridRows: [
      "LOCK " + marks(locks, "◆"),
      "MULT " + marks(multiballs, "■"),
      "RAMP " + marks(ramps, "▲") + "  BANK " + banks
    ],
    tag: "chrome · ruby · amber"
  });
}

export function simulateLaunch(mode = "classic", date = "2026-12-24", chargeHold = 1.15) {
  const game = createGame({ mode, date });
  setPlunger(game, true);
  const holdSteps = Math.round(chargeHold / STEP);
  for (let i = 0; i < holdSteps; i++) stepGame(game, STEP);
  setPlunger(game, false);
  let maxY = game.balls[0] ? game.balls[0].y : 999;
  let entered = false;
  let bumper = false;
  for (let i = 0; i < 240 * 6; i++) {
    stepGame(game, STEP);
    const b = game.balls.find((x) => x.state === "play");
    if (!b) break;
    maxY = Math.min(maxY, b.y);
    if (b.x < 340 && b.y < 520) entered = true;
    if (game.bumperHits > 0) bumper = true;
  }
  return { game, maxY, entered, bumper, score: game.score };
}
