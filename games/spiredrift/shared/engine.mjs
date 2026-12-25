// SpireDrift engine — deterministic zero-G orbital ring-slalom simulation.
// Isomorphic: runs in Node (tests, server replay) and the browser (imported as /shared/engine.mjs).
import { hashString, mulberry32, dailySeed, stateChecksum, formatShareCard } from "./core.mjs";

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const GLIDER_RADIUS = 0.055;
export const BOUND = 1.0; // flight envelope half-extent (normalized)

// Physics constants. Cosmetics NEVER touch these (see locker.mjs flightStats()).
export const PHYSICS = Object.freeze({
  accel: 9.0,          // lateral response (1/s)
  maxLat: 1.55,        // max lateral speed (envelope units / s)
  boostSeconds: 0.85,
  boostFactor: 1.45,
  hull: 3,
  invulnSeconds: 0.9,
  streakStep: 3,       // every 3 chained rings raises the multiplier
  maxMult: 8
});

export const CAMPAIGN = [
  { id: 1, name: "Launch Rail",      subtitle: "Wide gold rings, slow drift",        speed: 0.62, rings: 10, ringR: 0.30, pylons: 2,  sway: 0.30, par: 700 },
  { id: 2, name: "Brass Meridian",   subtitle: "Rings swing wider off the rail",     speed: 0.70, rings: 12, ringR: 0.27, pylons: 4,  sway: 0.42, par: 1000 },
  { id: 3, name: "Debris Belt",      subtitle: "Pylons crowd the ring line",         speed: 0.78, rings: 14, ringR: 0.25, pylons: 7,  sway: 0.50, par: 1300 },
  { id: 4, name: "Twin Helix",       subtitle: "Alternating high-low ring helix",    speed: 0.86, rings: 16, ringR: 0.23, pylons: 9,  sway: 0.58, par: 1700 },
  { id: 5, name: "Citadel Sling",    subtitle: "Tight gates, fast closing speed",    speed: 0.94, rings: 18, ringR: 0.21, pylons: 12, sway: 0.64, par: 2100 },
  { id: 6, name: "Event Horizon",    subtitle: "The Spire's final orbital gauntlet", speed: 1.02, rings: 20, ringR: 0.19, pylons: 15, sway: 0.70, par: 2600 }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function spacingFor(speed) {
  return 0.62 + speed * 0.25;
}

// Build a deterministic course. Objects: { kind: "ring"|"pylon", z, x, y, r }
export function buildCourse({ seedKey, speed, rings, ringR, pylons, sway, endless = false }) {
  const rng = mulberry32(hashString(seedKey));
  const objects = [];
  const gap = spacingFor(speed);
  let px = 0, py = 0;
  let phase = rng() * Math.PI * 2;
  for (let i = 0; i < rings; i++) {
    phase += 0.9 + rng() * 0.8;
    const nx = Math.sin(phase) * sway * (0.7 + rng() * 0.3);
    const ny = Math.cos(phase * 0.73 + i * 0.31) * sway * 0.8 * (0.7 + rng() * 0.3);
    const x = clamp(nx, -BOUND + ringR, BOUND - ringR);
    const y = clamp(ny, -BOUND + ringR, BOUND - ringR);
    const z = 6 + i * gap;
    objects.push({ kind: "ring", z, x, y, r: ringR, idx: i });
    px = x; py = y;
  }
  const lastZ = 6 + (rings - 1) * gap;
  // Pylons: placed between rings, offset from the straight line between neighbouring rings.
  const ringList = objects.filter((o) => o.kind === "ring");
  for (let p = 0; p < pylons; p++) {
    const slot = Math.floor(((p + 0.5) / pylons) * (rings - 1));
    const a = ringList[slot], b = ringList[Math.min(slot + 1, rings - 1)];
    const t = 0.35 + rng() * 0.3;
    const lx = a.x + (b.x - a.x) * t;
    const ly = a.y + (b.y - a.y) * t;
    const ang = rng() * Math.PI * 2;
    const off = ringR * (0.95 + rng() * 0.5);
    const pr = 0.075 + rng() * 0.03;
    const x = clamp(lx + Math.cos(ang) * off, -BOUND + pr, BOUND - pr);
    const y = clamp(ly + Math.sin(ang) * off, -BOUND + pr, BOUND - pr);
    objects.push({ kind: "pylon", z: a.z + (b.z - a.z) * t + (a === b ? gap * 0.5 : 0), x, y, r: pr, idx: p });
  }
  objects.sort((a, b) => a.z - b.z);
  void px; void py;
  return {
    seedKey,
    speed,
    objects,
    ringCount: rings,
    length: lastZ + gap * 0.9,
    endless
  };
}

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

export function getCampaignCourse(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return { ...buildCourse({ seedKey: "spiredrift-campaign-" + spec.id, ...spec }), mode: "campaign", id: spec.id, name: spec.name, subtitle: spec.subtitle, par: spec.par, spec };
}

export function getDailyCourse(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const seed = dailySeed(date, "spiredrift-daily-orbit").seed;
  const tier = seed % 3; // gentle daily variety
  const spec = { speed: 0.76 + tier * 0.06, rings: 14 + tier, ringR: 0.25 - tier * 0.015, pylons: 6 + tier * 2, sway: 0.5 + tier * 0.05 };
  return { ...buildCourse({ seedKey: "spiredrift-daily-" + date + "-" + seed, ...spec }), mode: "daily", date, name: "Daily Orbit " + date, par: 1400 + tier * 200, spec };
}

export function getEndlessCourse(seed = "endless-drift") {
  const s = String(seed).slice(0, 40) || "endless-drift";
  const spec = { speed: 0.72, rings: 400, ringR: 0.24, pylons: 260, sway: 0.62 };
  return { ...buildCourse({ seedKey: "spiredrift-endless-" + s, ...spec, endless: true }), mode: "endless", seed: s, name: "Endless Drift", spec };
}

export function createRun(course) {
  return {
    course,
    tick: 0,
    time: 0,
    z: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    bank: 0,
    hull: PHYSICS.hull,
    invuln: 0,
    boost: 0,
    score: 0,
    ringsHit: 0,
    ringsMissed: 0,
    streak: 0,
    maxStreak: 0,
    mult: 1,
    pylonsHit: 0,
    nextObj: 0,
    events: [],
    log: [],
    finished: false,
    crashed: false,
    distance: 0
  };
}

function multiplierFor(streak) {
  return Math.min(PHYSICS.maxMult, 1 + Math.floor(streak / PHYSICS.streakStep));
}

// input: { ax, ay } each in [-1, 1]
export function stepRun(run, input = {}) {
  if (run.finished || run.crashed) return run;
  const ax = clamp(Number(input.ax) || 0, -1, 1);
  const ay = clamp(Number(input.ay) || 0, -1, 1);
  const P = PHYSICS;
  run.vx += (ax * P.maxLat - run.vx) * Math.min(1, P.accel * DT);
  run.vy += (ay * P.maxLat - run.vy) * Math.min(1, P.accel * DT);
  run.x = clamp(run.x + run.vx * DT, -BOUND, BOUND);
  run.y = clamp(run.y + run.vy * DT, -BOUND, BOUND);
  if (Math.abs(run.x) >= BOUND) run.vx = 0;
  if (Math.abs(run.y) >= BOUND) run.vy = 0;
  run.bank += (ax - run.bank) * Math.min(1, 10 * DT);

  const fwd = run.course.speed * (run.boost > 0 ? P.boostFactor : 1);
  const prevZ = run.z;
  run.z += fwd * DT;
  run.distance = run.z;
  run.boost = Math.max(0, run.boost - DT);
  run.invuln = Math.max(0, run.invuln - DT);
  if (run.course.endless) {
    // Endless slowly accelerates.
    run.course.speed = Math.min(1.35, run.course.speed + DT * 0.006);
  }
  run.score += Math.round(fwd * DT * 10 * run.mult) / 1;

  const objs = run.course.objects;
  while (run.nextObj < objs.length && objs[run.nextObj].z <= run.z) {
    const o = objs[run.nextObj];
    run.nextObj++;
    if (o.z <= prevZ) continue;
    const d = Math.hypot(run.x - o.x, run.y - o.y);
    if (o.kind === "ring") {
      if (d <= o.r - GLIDER_RADIUS * 0.5) {
        run.ringsHit++;
        run.streak++;
        run.maxStreak = Math.max(run.maxStreak, run.streak);
        run.mult = multiplierFor(run.streak);
        const perfect = d <= o.r * 0.35;
        const gain = Math.round(100 * run.mult * (perfect ? 1.5 : 1));
        run.score += gain;
        run.boost = P.boostSeconds;
        run.events.push({ tick: run.tick, type: perfect ? "perfect" : "ring", gain, mult: run.mult, streak: run.streak });
        run.log.push(perfect ? "perfect" : "ring");
      } else {
        run.ringsMissed++;
        run.streak = 0;
        run.mult = 1;
        run.events.push({ tick: run.tick, type: "miss" });
        run.log.push("miss");
      }
    } else if (o.kind === "pylon") {
      if (d < o.r + GLIDER_RADIUS && run.invuln <= 0) {
        run.hull--;
        run.pylonsHit++;
        run.streak = 0;
        run.mult = 1;
        run.invuln = P.invulnSeconds;
        run.boost = 0;
        run.events.push({ tick: run.tick, type: "hit", hull: run.hull });
        run.log.push("hit");
        if (run.hull <= 0) {
          run.crashed = true;
          run.events.push({ tick: run.tick, type: "crash" });
        }
      } else {
        run.events.push({ tick: run.tick, type: "graze" });
      }
    }
  }
  run.tick++;
  run.time += DT;
  if (!run.course.endless && run.z >= run.course.length && !run.crashed) {
    run.finished = true;
    run.events.push({ tick: run.tick, type: "finish" });
  }
  if (run.events.length > 40) run.events.splice(0, run.events.length - 40);
  return run;
}

export function starsFor(course, run) {
  if (run.crashed) return 0;
  if (course.endless) return 0;
  if (!run.finished) return 0;
  const ratio = course.ringCount ? run.ringsHit / course.ringCount : 0;
  if (ratio >= 0.9 && run.hull >= PHYSICS.hull) return 3;
  if (ratio >= 0.65) return 2;
  return 1;
}

export function shardsFor(run) {
  return Math.max(0, Math.floor(run.score / 40) + run.ringsHit * 2 + (run.finished ? 25 : 0));
}

// Autopilot: steer toward the next ring centre, pushing away from nearby pylons.
export function autopilotInput(run, skill = 1) {
  const objs = run.course.objects;
  let target = null;
  for (let i = run.nextObj; i < objs.length; i++) {
    if (objs[i].kind === "ring") { target = objs[i]; break; }
  }
  let tx = target ? target.x : 0;
  let ty = target ? target.y : 0;
  for (let i = run.nextObj; i < objs.length; i++) {
    const o = objs[i];
    if (o.z - run.z > 1.6) break;
    if (o.kind !== "pylon") continue;
    // Predict where the glider will be when it reaches the pylon plane.
    const dx = tx - o.x, dy = ty - o.y;
    const d = Math.hypot(dx, dy) || 0.0001;
    const safe = o.r + GLIDER_RADIUS + 0.07;
    if (d < safe) {
      const push = (safe - d) * 1.6 * skill;
      tx += (dx / d) * push;
      ty += (dy / d) * push;
    }
    // also avoid if currently aligned with pylon
    const gx = run.x - o.x, gy = run.y - o.y;
    const gd = Math.hypot(gx, gy) || 0.0001;
    if (gd < safe && o.z - run.z < 0.9) {
      tx += (gx / gd) * (safe - gd) * 1.2;
      ty += (gy / gd) * (safe - gd) * 1.2;
    }
  }
  tx = clamp(tx, -BOUND, BOUND);
  ty = clamp(ty, -BOUND, BOUND);
  // PD-ish control: aim, counter current lateral velocity.
  const ax = clamp((tx - run.x) * 4.2 - run.vx * 0.9, -1, 1);
  const ay = clamp((ty - run.y) * 4.2 - run.vy * 0.9, -1, 1);
  return { ax: Math.round(ax * 1000) / 1000, ay: Math.round(ay * 1000) / 1000 };
}

export function simulateAutopilot(course, maxTicks = 60 * 600) {
  const run = createRun(course);
  const inputs = [];
  while (!run.finished && !run.crashed && run.tick < maxTicks) {
    const inp = autopilotInput(run);
    inputs.push(inp);
    stepRun(run, inp);
  }
  return { run, inputs };
}

export function replayInputs(course, inputs) {
  const run = createRun(structuredClone(course));
  for (const inp of inputs) {
    if (run.finished || run.crashed) break;
    stepRun(run, inp);
  }
  return run;
}

export function runSummary(run) {
  return {
    score: Math.round(run.score),
    ringsHit: run.ringsHit,
    ringsMissed: run.ringsMissed,
    maxStreak: run.maxStreak,
    pylonsHit: run.pylonsHit,
    hull: run.hull,
    finished: run.finished,
    crashed: run.crashed,
    ticks: run.tick,
    distance: Math.round(run.distance * 100) / 100,
    stars: starsFor(run.course, run),
    shards: shardsFor(run)
  };
}

export function physicsChecksum(run) {
  const s = runSummary(run);
  return stateChecksum({ ...s, x: Math.round(run.x * 1e6), y: Math.round(run.y * 1e6), z: Math.round(run.z * 1e6), log: run.log });
}

export function buildShareCard(course, run, streakDays = 0) {
  const s = runSummary(run);
  const rows = [];
  let row = "";
  for (const e of run.log) {
    row += e === "perfect" ? "🟨" : e === "ring" ? "🟧" : e === "miss" ? "⬛" : "💥";
    if (row.length >= 10) { rows.push(row); row = ""; }
  }
  if (row) rows.push(row);
  const mode = course.mode === "daily" ? "DAILY ORBIT" : course.mode === "endless" ? "ENDLESS DRIFT" : "COURSE " + course.id;
  return formatShareCard({
    title: "SpireDrift",
    mode,
    dateStr: course.mode === "daily" ? course.date : "",
    score: s.score,
    stars: course.mode === "endless" ? 0 : s.stars,
    gridRows: rows.slice(0, 6),
    streak: streakDays,
    tag: "RINGS " + s.ringsHit + "/" + (course.endless ? "∞" : course.ringCount) + " · MAX CHAIN " + s.maxStreak
  });
}
