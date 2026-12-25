// FlipGolf course engine — deterministic mini-golf physics, course campaign,
// UTC daily hole, endless par generator, and a physics-replay hole-in solver.
// Isomorphic: runs in Node 24 (tests/server) and the browser (served at /shared/course.mjs).

export const WORLD = { w: 360, h: 600 };
export const BALL_R = 7;
export const WALL_T = 7; // half-thickness of limestone bumpers
export const CUP_R = 12;
export const CUP_CAPTURE_SPEED = 330;
export const MAX_SHOT_SPEED = 760;
export const MIN_SHOT_SPEED = 70;
export const DT = 1 / 120;
const MAX_STEP_DIST = 3.5; // sub-step fast balls so they never tunnel thin limestone
export const MAX_SHOT_TIME = 14;

const PHYS = {
  rollDecel: 380,
  sandDecel: 640,
  boostAccel: 520,
  boostMax: 820,
  restitution: 0.74,
  wallFriction: 0.985,
  stopSpeed: 7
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

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// ---------------------------------------------------------------- geometry

function seg(x1, y1, x2, y2, t = WALL_T) {
  return { x1, y1, x2, y2, t };
}

/** Boundary walls as thick segments just outside the playfield. */
export function boundaryWalls() {
  const { w, h } = WORLD;
  const o = WALL_T;
  return [
    seg(-o, -o, w + o, -o),
    seg(-o, h + o, w + o, h + o),
    seg(-o, -o, -o, h + o),
    seg(w + o, -o, w + o, h + o)
  ].map((s) => ({ ...s, boundary: true }));
}

/** Position of a moving gate at time t (seconds since the shot started). */
export function gateAt(g, t) {
  const off = Math.sin((t / g.period) * Math.PI * 2 + (g.phase || 0)) * g.amp;
  const dx = g.axis === "x" ? off : 0;
  const dy = g.axis === "y" ? off : 0;
  return { x1: g.x1 + dx, y1: g.y1 + dy, x2: g.x2 + dx, y2: g.y2 + dy, t: g.t ?? WALL_T, gate: true };
}

function closestOnSeg(px, py, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  let u = len2 > 0 ? ((px - s.x1) * dx + (py - s.y1) * dy) / len2 : 0;
  u = clamp(u, 0, 1);
  return { x: s.x1 + dx * u, y: s.y1 + dy * u };
}

export function inEllipse(px, py, e, pad = 0) {
  const nx = (px - e.x) / (e.rx + pad), ny = (py - e.y) / (e.ry + pad);
  return nx * nx + ny * ny <= 1;
}

export function inBoost(px, py, b, pad = 0) {
  return px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad;
}

function allWalls(course, t) {
  const walls = boundaryWalls();
  for (const s of course.walls || []) walls.push(s);
  for (const g of course.gates || []) walls.push(gateAt(g, t));
  return walls;
}

function overlapsWall(course, x, y, pad = 0) {
  for (const s of allWalls(course, 0)) {
    const c = closestOnSeg(x, y, s);
    if (Math.hypot(x - c.x, y - c.y) < BALL_R + s.t + pad) return true;
  }
  return false;
}

// ---------------------------------------------------------------- physics

export function createBall(course) {
  return { x: course.tee.x, y: course.tee.y, vx: 0, vy: 0, holed: false, strokes: 0 };
}

export function shotVelocity(angle, power) {
  const p = clamp(power, 0, 1);
  const speed = p <= 0 ? 0 : MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * p;
  return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

/**
 * Advance the ball by one fixed step. Mutates ball. Returns events list.
 * t is seconds since the current shot began (drives moving gates).
 */
export function stepBall(course, ball, t, events) {
  if (ball.holed) return;
  let { x, y, vx, vy } = ball;

  // Surfaces
  let inSand = false;
  for (const s of course.sand || []) if (inEllipse(x, y, s)) { inSand = true; break; }
  let boost = null;
  for (const b of course.boosts || []) if (inBoost(x, y, b)) { boost = b; break; }

  if (boost) {
    const sp = Math.hypot(vx, vy);
    if (sp < PHYS.boostMax) {
      vx += Math.cos(boost.dir) * PHYS.boostAccel * DT;
      vy += Math.sin(boost.dir) * PHYS.boostAccel * DT;
    }
  }
  let sp = Math.hypot(vx, vy);
  if (sp > 0) {
    const decel = inSand ? PHYS.sandDecel : PHYS.rollDecel;
    const ns = Math.max(0, sp - decel * DT);
    vx *= ns / sp; vy *= ns / sp;
  }

  const travel = Math.hypot(vx, vy) * DT;
  const subs = Math.max(1, Math.ceil(travel / MAX_STEP_DIST));
  const h = DT / subs;
  const walls = allWalls(course, t);
  const cup = course.cup;
  for (let k = 0; k < subs && !ball.holed; k++) {
    const px = x, py = y;
    x += vx * h;
    y += vy * h;

    // Cup: capture if slow enough, lip-out deflection if fast.
    const dc = Math.hypot(x - cup.x, y - cup.y);
    if (ball.lipCd > 0) ball.lipCd -= h;
    if (dc < CUP_R - 2 && !(ball.lipCd > 0)) {
      sp = Math.hypot(vx, vy);
      if (sp <= CUP_CAPTURE_SPEED) {
        ball.x = cup.x; ball.y = cup.y; ball.vx = 0; ball.vy = 0; ball.holed = true;
        if (events) events.push({ type: "hole", speed: sp });
        return;
      }
      const side = ((x - px) * (cup.y - y) - (y - py) * (cup.x - x)) >= 0 ? 1 : -1;
      const nx = (-vy / (sp || 1)) * side, ny = (vx / (sp || 1)) * side;
      vx = vx * 0.82 + nx * sp * 0.25;
      vy = vy * 0.82 + ny * sp * 0.25;
      // Carry the ball through and past the cup so one fast pass lips out once.
      const ux = vx / (Math.hypot(vx, vy) || 1), uy = vy / (Math.hypot(vx, vy) || 1);
      const along = (x - cup.x) * ux + (y - cup.y) * uy;
      const push = CUP_R + 1 - along;
      if (push > 0) { x += ux * push; y += uy * push; }
      ball.lipCd = 0.12;
      if (events) events.push({ type: "lip", speed: sp });
    }

    for (const s of walls) {
      const c = closestOnSeg(x, y, s);
      let nx = x - c.x, ny = y - c.y;
      let d = Math.hypot(nx, ny);
      const minD = BALL_R + s.t;
      if (d < minD) {
        if (d < 1e-6) {
          const sx = s.x2 - s.x1, sy = s.y2 - s.y1;
          const L = Math.hypot(sx, sy) || 1;
          nx = -sy / L; ny = sx / L;
          if (nx * vx + ny * vy > 0) { nx = -nx; ny = -ny; }
        } else {
          nx /= d; ny /= d;
        }
        x = c.x + nx * (minD + 0.01);
        y = c.y + ny * (minD + 0.01);
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          const tx = vx - vn * nx, ty = vy - vn * ny;
          vx = tx * PHYS.wallFriction - vn * PHYS.restitution * nx;
          vy = ty * PHYS.wallFriction - vn * PHYS.restitution * ny;
          if (events && -vn > 25) events.push({ type: s.gate ? "gate" : s.boundary ? "wall" : "bumper", speed: -vn, x, y });
        }
      }
    }
  }

  ball.x = clamp(x, BALL_R, WORLD.w - BALL_R);
  ball.y = clamp(y, BALL_R, WORLD.h - BALL_R);
  ball.vx = vx; ball.vy = vy;
}

export function isStopped(ball) {
  return ball.holed || Math.hypot(ball.vx, ball.vy) < PHYS.stopSpeed;
}

/**
 * Simulate one putt from a resting ball until it stops or holes.
 * Returns { holed, x, y, time, path, events, bounced }.
 */
export function simulateShot(course, from, angle, power, { record = false, stride = 6 } = {}) {
  const ball = { x: from.x, y: from.y, vx: 0, vy: 0, holed: false };
  const v = shotVelocity(angle, power);
  if (v.vx === 0 && v.vy === 0) return { holed: false, x: from.x, y: from.y, time: 0, path: [], events: [], bounced: 0 };
  ball.vx = v.vx; ball.vy = v.vy;
  const events = [];
  const path = record ? [{ x: ball.x, y: ball.y }] : null;
  const steps = Math.ceil(MAX_SHOT_TIME / DT);
  let i = 0;
  let still = 0;
  for (; i < steps; i++) {
    const t = i * DT;
    stepBall(course, ball, t, events);
    if (record && i % stride === 0) path.push({ x: ball.x, y: ball.y });
    if (ball.holed) break;
    const sp = Math.hypot(ball.vx, ball.vy);
    const onBoost = (course.boosts || []).some((b) => inBoost(ball.x, ball.y, b));
    if (sp < PHYS.stopSpeed && !onBoost) { still++; if (still > 3) break; } else still = 0;
  }
  if (!ball.holed) { ball.vx = 0; ball.vy = 0; }
  if (record) path.push({ x: ball.x, y: ball.y });
  const bounced = events.filter((e) => e.type === "wall" || e.type === "bumper" || e.type === "gate").length;
  return { holed: ball.holed, x: ball.x, y: ball.y, time: i * DT, path, events, bounced };
}

/** Aim preview: short predicted path from the resting ball (stops at first bounce or after maxLen). */
export function previewShot(course, from, angle, power, maxLen = 150) {
  const r = simulateShot(course, from, angle, power, { record: true, stride: 2 });
  const pts = [];
  let len = 0;
  for (let i = 0; i < r.path.length; i++) {
    const p = r.path[i];
    if (i > 0) len += Math.hypot(p.x - r.path[i - 1].x, p.y - r.path[i - 1].y);
    pts.push(p);
    if (len > maxLen) break;
  }
  return { pts, full: r };
}

export function replayShots(course, shots) {
  let pos = { x: course.tee.x, y: course.tee.y };
  const trail = [];
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const r = simulateShot(course, pos, s.angle, s.power, { record: true });
    trail.push(r);
    if (r.holed) return { holed: true, strokes: i + 1, x: r.x, y: r.y, trail };
    pos = { x: r.x, y: r.y };
  }
  return { holed: false, strokes: shots.length, x: pos.x, y: pos.y, trail };
}

// ---------------------------------------------------------------- solver

const ANGLE_STEPS = 48;
const POWERS = [0.25, 0.36, 0.47, 0.58, 0.69, 0.8, 0.9, 1.0];

/**
 * Breadth-first search over discretized putts (angle x power), deduplicating
 * resting positions on a coarse grid. Returns the shortest found hole-in
 * sequence, or null. Because every candidate is replayed through the real
 * physics, a returned solution is a genuine playable hole-out.
 */
export function solveCourse(course, { maxStrokes = 5, beam = 40, angles = ANGLE_STEPS, powers = POWERS } = {}) {
  const start = { x: course.tee.x, y: course.tee.y };
  let frontier = [{ pos: start, shots: [] }];
  const seen = new Set([Math.round(start.x / 9) + "," + Math.round(start.y / 9)]);
  for (let depth = 1; depth <= maxStrokes; depth++) {
    const next = [];
    for (const node of frontier) {
      for (let a = 0; a < angles; a++) {
        const angle = (a / angles) * Math.PI * 2;
        for (const power of powers) {
          const r = simulateShot(course, node.pos, angle, power);
          const shot = { angle, power };
          if (r.holed) return { strokes: depth, shots: [...node.shots, shot] };
          const key = Math.round(r.x / 9) + "," + Math.round(r.y / 9);
          if (seen.has(key)) continue;
          seen.add(key);
          const d = Math.hypot(r.x - course.cup.x, r.y - course.cup.y);
          next.push({ pos: { x: r.x, y: r.y }, shots: [...node.shots, shot], d });
        }
      }
    }
    next.sort((p, q) => p.d - q.d);
    frontier = next.slice(0, beam);
    if (!frontier.length) break;
  }
  return null;
}

// ---------------------------------------------------------------- courses

function normalizeCourse(c) {
  return {
    walls: [],
    sand: [],
    boosts: [],
    gates: [],
    ...c,
    walls: (c.walls || []).map((w) => ({ t: WALL_T, ...w })),
    gates: (c.gates || []).map((g) => ({ t: WALL_T, phase: 0, ...g }))
  };
}

// 9-hole Course Campaign. Layouts are hand-authored; par is computed by the solver.
const CAMPAIGN_LAYOUTS = [
  {
    id: 1, name: "Opening Lawn",
    solution: [{ angle: 3.926991, power: 0.9 }],
    tee: { x: 180, y: 520 }, cup: { x: 180, y: 110 },
    sand: [{ x: 92, y: 320, rx: 44, ry: 60 }, { x: 270, y: 320, rx: 44, ry: 60 }]
  },
  {
    id: 2, name: "Limestone Dogleg",
    solution: [{ angle: 5.497787, power: 0.9 }, { angle: 0, power: 0.25 }],
    tee: { x: 80, y: 520 }, cup: { x: 280, y: 100 },
    walls: [seg(0, 340, 270, 300)]
  },
  {
    id: 3, name: "Sand Garden",
    solution: [{ angle: 4.057891, power: 0.9 }, { angle: 0, power: 0.25 }],
    tee: { x: 180, y: 530 }, cup: { x: 180, y: 96 },
    walls: [seg(60, 300, 300, 300)],
    sand: [{ x: 60, y: 400, rx: 40, ry: 40 }, { x: 300, y: 400, rx: 40, ry: 40 }]
  },
  {
    id: 4, name: "Boost Lane",
    solution: [{ angle: 5.235988, power: 0.8 }, { angle: 3.403392, power: 0.25 }],
    tee: { x: 70, y: 520 }, cup: { x: 290, y: 100 },
    walls: [seg(120, 0, 120, 400)],
    boosts: [{ x: 30, y: 230, w: 64, h: 150, dir: -Math.PI / 2 }],
    sand: [{ x: 240, y: 300, rx: 50, ry: 40 }]
  },
  {
    id: 5, name: "Gatehouse",
    solution: [{ angle: 4.581489, power: 0.58 }, { angle: 1.439897, power: 0.8 }],
    tee: { x: 180, y: 530 }, cup: { x: 180, y: 90 },
    walls: [seg(0, 310, 130, 310), seg(230, 310, 360, 310)],
    gates: [{ x1: 130, y1: 310, x2: 190, y2: 310, axis: "x", amp: 40, period: 3.2 }]
  },
  {
    id: 6, name: "Angle Bank",
    solution: [{ angle: 0.916298, power: 1 }, { angle: 4.712389, power: 0.58 }],
    tee: { x: 70, y: 520 }, cup: { x: 290, y: 100 },
    walls: [seg(0, 300, 240, 300), seg(310, 300, 360, 300), seg(160, 480, 160, 390)]
  },
  {
    id: 7, name: "Twin Bunker",
    solution: [{ angle: 3.534292, power: 1 }, { angle: 5.628687, power: 1 }],
    tee: { x: 290, y: 530 }, cup: { x: 70, y: 90 },
    walls: [seg(100, 400, 360, 400), seg(0, 220, 250, 220)],
    sand: [{ x: 60, y: 470, rx: 36, ry: 30 }],
    boosts: [{ x: 290, y: 250, w: 56, h: 110, dir: -Math.PI / 2 }]
  },
  {
    id: 8, name: "Switchback",
    solution: [{ angle: 5.890486, power: 1 }, { angle: 3.796091, power: 1 }, { angle: 0, power: 0.25 }],
    tee: { x: 60, y: 540 }, cup: { x: 300, y: 70 },
    walls: [seg(0, 410, 270, 410), seg(90, 240, 360, 240)],
    sand: [{ x: 320, y: 470, rx: 32, ry: 32 }]
  },
  {
    id: 9, name: "Clubhouse Finale",
    solution: [{ angle: 1.832596, power: 0.58 }, { angle: 1.439897, power: 0.9 }, { angle: 5.759587, power: 0.9 }],
    tee: { x: 180, y: 540 }, cup: { x: 180, y: 80 },
    walls: [seg(0, 430, 150, 430), seg(210, 430, 360, 430), seg(70, 240, 290, 240)],
    gates: [{ x1: 150, y1: 430, x2: 210, y2: 430, axis: "x", amp: 30, period: 2.6 }],
    sand: [{ x: 50, y: 130, rx: 36, ry: 34 }, { x: 310, y: 130, rx: 36, ry: 34 }]
  }
];

export const CAMPAIGN_COUNT = CAMPAIGN_LAYOUTS.length;

const cache = new Map();

function finalize(course, key, meta) {
  const c = normalizeCourse(course);
  c.key = key;
  Object.assign(c, meta);
  // Campaign layouts ship a precomputed solver line; trust it only if it still holes out.
  let sol = null;
  if (Array.isArray(c.solution) && c.solution.length && replayShots(c, c.solution).holed) {
    sol = { strokes: c.solution.length, shots: c.solution };
  } else {
    sol = solveCourse(c);
  }
  if (sol) {
    c.solution = sol.shots;
    c.par = Math.max(2, sol.strokes + 1);
    c.solverStrokes = sol.strokes;
  } else {
    c.solution = null;
    c.par = 4;
    c.solverStrokes = null;
  }
  return c;
}

export function getCampaignHole(id) {
  const n = Math.floor(Number(id) || 1);
  const layout = CAMPAIGN_LAYOUTS.find((l) => l.id === n);
  if (!layout) return null;
  const key = "campaign:" + n;
  if (!cache.has(key)) cache.set(key, finalize(layout, key, { mode: "campaign", id: n }));
  return cache.get(key);
}

export function listCampaign() {
  return CAMPAIGN_LAYOUTS.map((l) => {
    const c = getCampaignHole(l.id);
    return { id: l.id, name: l.name, par: c.par };
  });
}

// ---------------------------------------------------------------- generator

function clearOfFeatures(c, p, pad) {
  if (Math.hypot(p.x - c.tee.x, p.y - c.tee.y) < pad + 30) return false;
  if (Math.hypot(p.x - c.cup.x, p.y - c.cup.y) < pad + 34) return false;
  return true;
}

/** Procedurally generate a hole from a seed string and difficulty 1..9. */
export function generateHole(seedStr, difficulty = 3) {
  const rng = mulberry32(hashString("flipgolf::" + seedStr));
  const diff = clamp(Math.floor(difficulty), 1, 9);
  for (let attempt = 0; attempt < 40; attempt++) {
    const teeX = 60 + rng() * 240;
    const cupX = 60 + rng() * 240;
    const c = {
      tee: { x: Math.round(teeX), y: 530 - Math.round(rng() * 20) },
      cup: { x: Math.round(cupX), y: 80 + Math.round(rng() * 30) },
      walls: [], sand: [], boosts: [], gates: []
    };
    const featureCount = 1 + Math.floor(diff / 2.2);
    for (let f = 0; f < featureCount + attempt % 2; f++) {
      const roll = rng();
      const y = 180 + rng() * 260;
      if (roll < 0.36) {
        // angled limestone bumper from one side
        const left = rng() < 0.5;
        const len = 120 + rng() * 110;
        const tilt = (rng() - 0.5) * 120;
        if (left) c.walls.push(seg(0, Math.round(y), Math.round(len), Math.round(y + tilt)));
        else c.walls.push(seg(360, Math.round(y), Math.round(360 - len), Math.round(y + tilt)));
      } else if (roll < 0.62) {
        const e = { x: Math.round(70 + rng() * 220), y: Math.round(y), rx: Math.round(38 + rng() * 40), ry: Math.round(32 + rng() * 34) };
        if (clearOfFeatures(c, e, e.rx)) c.sand.push(e);
      } else if (roll < 0.8 && diff >= 3) {
        const w = 54 + rng() * 20;
        c.boosts.push({ x: Math.round(20 + rng() * (320 - w)), y: Math.round(y - 50), w: Math.round(w), h: Math.round(90 + rng() * 60), dir: -Math.PI / 2 + (rng() - 0.5) * 0.5 });
      } else if (diff >= 4) {
        const x1 = 30 + rng() * 80;
        const len = 120 + rng() * 60;
        c.gates.push({ x1: Math.round(x1), y1: Math.round(y), x2: Math.round(x1 + len), y2: Math.round(y + (rng() - 0.5) * 30), axis: "x", amp: Math.round(40 + rng() * 40), period: 2.4 + rng() * 1.4, phase: rng() * 6.28 });
      } else {
        const e = { x: Math.round(70 + rng() * 220), y: Math.round(y), rx: 44, ry: 36 };
        if (clearOfFeatures(c, e, e.rx)) c.sand.push(e);
      }
    }
    // Reject layouts where tee or cup is buried in a wall.
    const nc = normalizeCourse(c);
    if (overlapsWall(nc, nc.tee.x, nc.tee.y, 2) || overlapsWall(nc, nc.cup.x, nc.cup.y, 4)) continue;
    if (nc.sand.some((s) => inEllipse(nc.cup.x, nc.cup.y, s, 10))) continue;
    const sol = solveCourse(nc, { maxStrokes: 5 });
    if (!sol) continue;
    if (diff >= 3 && sol.strokes < 2 && attempt < 30) continue; // avoid trivial holes later on
    nc.solution = sol.shots;
    nc.solverStrokes = sol.strokes;
    nc.par = Math.max(2, sol.strokes + 1);
    nc.seed = seedStr;
    nc.difficulty = diff;
    nc.attempt = attempt;
    return nc;
  }
  // Fallback: open lawn with side bunkers (always solvable).
  const fb = normalizeCourse({ tee: { x: 180, y: 520 }, cup: { x: 180, y: 100 }, sand: [{ x: 80, y: 320, rx: 40, ry: 50 }, { x: 280, y: 320, rx: 40, ry: 50 }] });
  const sol = solveCourse(fb);
  fb.solution = sol ? sol.shots : [];
  fb.solverStrokes = sol ? sol.strokes : null;
  fb.par = sol ? Math.max(2, sol.strokes + 1) : 3;
  fb.seed = seedStr;
  fb.difficulty = diff;
  fb.fallback = true;
  return fb;
}

export function getDailyHole(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily hole requires YYYY-MM-DD");
  const key = "daily:" + dateStr;
  if (!cache.has(key)) {
    const dayNum = Math.floor(Date.parse(dateStr + "T00:00:00Z") / 86400000);
    const diff = 3 + (dayNum % 5);
    const c = generateHole("daily-" + dateStr, diff);
    c.key = key;
    c.mode = "daily";
    c.date = dateStr;
    c.name = "Daily Hole";
    cache.set(key, c);
  }
  return cache.get(key);
}

export function getEndlessHole(round = 1, seed = "links") {
  const r = clamp(Math.floor(Number(round) || 1), 1, 99);
  const s = String(seed || "links").slice(0, 40);
  const key = "endless:" + s + ":" + r;
  if (!cache.has(key)) {
    const c = generateHole("endless-" + s + "-" + r, Math.min(9, 1 + Math.floor(r * 0.8)));
    c.key = key;
    c.mode = "endless";
    c.round = r;
    c.name = "Endless Hole " + r;
    cache.set(key, c);
  }
  return cache.get(key);
}

// ---------------------------------------------------------------- scoring

export function scoreRun(course, strokes, timeMs = 0) {
  const diff = strokes - course.par;
  let stars = 1;
  if (diff <= 0) stars = 3;
  else if (diff === 1) stars = 2;
  const base = Math.max(100, 1000 - Math.max(0, diff) * 180 - Math.max(0, -diff) * -120);
  const score = Math.round(base + (strokes === 1 ? 500 : 0));
  let label = "HOLED";
  if (strokes === 1) label = "HOLE IN ONE";
  else if (diff <= -2) label = "EAGLE";
  else if (diff === -1) label = "BIRDIE";
  else if (diff === 0) label = "PAR";
  else if (diff === 1) label = "BOGEY";
  else label = "DOUBLE BOGEY+";
  return { stars, score, label, vsPar: diff, timeMs };
}

export function buildDailyShareCard(dateStr, course, strokes, streak = 0) {
  const s = scoreRun(course, strokes);
  const marks = strokes <= course.par ? "🟩".repeat(strokes) : "🟩".repeat(course.par) + "🟨".repeat(Math.min(4, strokes - course.par));
  return [
    "FLIPGOLF DAILY HOLE " + dateStr,
    s.label + " · " + strokes + " STROKES · PAR " + course.par,
    marks,
    "STREAK " + streak + "d"
  ].join("\n");
}
