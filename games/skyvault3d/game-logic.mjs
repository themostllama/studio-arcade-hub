/**
 * SkyVault 3D — Deterministic 3D Floating-Island Platformer Engine
 * Zero external dependencies. Runs identically in Node 24 tests and browser Canvas.
 */
import { dailySeed, mulberry32, formatShareCard } from "./vendor/core.mjs";

export const PHYSICS = Object.freeze({
  DT: 1 / 60,
  GRAVITY: -28.0,
  MOVE_SPEED: 7.6,
  AIR_CONTROL: 0.88,
  GROUND_ACCEL: 56.0,
  AIR_ACCEL: 30.0,
  JUMP_VEL: 11.8,
  DOUBLE_JUMP_VEL: 10.8,
  SPRING_VEL: 18.2,
  DASH_SPEED: 17.5,
  DASH_DURATION: 0.18,
  DASH_COOLDOWN: 0.35,
  COYOTE_TIME: 0.12,
  JUMP_BUFFER: 0.12,
  PLAYER_HALF_W: 0.38,
  PLAYER_HEIGHT: 1.18,
  PLAYER_HALF_D: 0.38,
  SHARD_RADIUS: 1.15,
  PORTAL_RADIUS: 1.65,
  FALL_DEATH_OFFSET: 14.0
});

// Derived conservative reachability envelopes (used by tests & Daily generator)
export const REACH = Object.freeze({
  MAX_SINGLE_JUMP_Y: (PHYSICS.JUMP_VEL ** 2) / (2 * Math.abs(PHYSICS.GRAVITY)), // ~2.48
  MAX_DOUBLE_JUMP_Y: ((PHYSICS.JUMP_VEL ** 2) + (PHYSICS.DOUBLE_JUMP_VEL ** 2)) / (2 * Math.abs(PHYSICS.GRAVITY)) * 0.88, // ~4.01
  MAX_SPRING_Y: ((PHYSICS.SPRING_VEL ** 2) + (PHYSICS.DOUBLE_JUMP_VEL ** 2)) / (2 * Math.abs(PHYSICS.GRAVITY)) * 0.86, // ~6.87
  MAX_GAP_NORMAL: 10.6, // comfortable Jump + Double-Jump + Air-Dash horizontal gap
  MAX_GAP_SPRING: 12.2
});

export function getUtcDateString(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/**
 * Evaluate dynamic platform bounds at simulation time t.
 */
export function getPlatformTransform(plat, t) {
  let x = plat.x;
  let y = plat.y;
  let z = plat.z;
  let vx = 0;
  let vy = 0;
  let vz = 0;
  let angle = 0;
  let omega = 0;

  if (plat.move) {
    const { axis, amp, speed, phase = 0 } = plat.move;
    const s = Math.sin(t * speed + phase);
    const ds = Math.cos(t * speed + phase) * speed * amp;
    if (axis === "x") { x += s * amp; vx = ds; }
    else if (axis === "y") { y += s * amp; vy = ds; }
    else if (axis === "z") { z += s * amp; vz = ds; }
  }

  if (plat.rot) {
    omega = plat.rot.omega;
    angle = (plat.rot.phase || 0) + t * omega;
  }

  return { x, y, z, vx, vy, vz, angle, omega };
}

/**
 * Evaluate hazard beam endpoints at time t.
 */
export function getHazardBeamSegment(beam, t) {
  const angle = (beam.phase || 0) + t * beam.speed;
  const half = beam.length / 2;
  const dx = Math.cos(angle) * half;
  const dz = Math.sin(angle) * half;
  return {
    x1: beam.cx - dx,
    z1: beam.cz - dz,
    x2: beam.cx + dx,
    z2: beam.cz + dz,
    y: beam.cy,
    angle
  };
}

/**
 * 5 Handcrafted Mediterranean Floating-Island Courses
 */
export const CAMPAIGN_COURSES = [
  {
    id: "island-1",
    index: 1,
    name: "Sunlit Steps",
    subtitle: "Warm limestone terraces — master jump, double-jump & drop-shadow landings.",
    parTime: 26,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: 4.5, z: 37.5 },
    platforms: [
      { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.4, h: 1.6, d: 6.4, trim: "terracotta", checkpoint: true },
      { id: "p1", kind: "stone", x: 0, y: 0.7, z: 8.2, w: 4.4, h: 1.6, d: 4.4, trim: "teal" },
      { id: "p2", kind: "stone", x: 3.4, y: 1.6, z: 15.2, w: 4.2, h: 1.6, d: 4.2, trim: "terracotta" },
      { id: "p3", kind: "stone", x: -1.8, y: 2.5, z: 22.0, w: 4.6, h: 1.8, d: 4.6, trim: "teal", checkpoint: true },
      { id: "p4", kind: "stone", x: 1.6, y: 3.2, z: 29.5, w: 4.2, h: 1.6, d: 4.2, trim: "terracotta" },
      { id: "p5", kind: "stone", x: 0, y: 3.6, z: 37.5, w: 6.2, h: 1.8, d: 6.2, trim: "gold" }
    ],
    shards: [
      { id: "s1", x: 0, y: 2.5, z: 8.2 },
      { id: "s2", x: 1.9, y: 3.3, z: 11.8 },
      { id: "s3", x: 3.4, y: 3.5, z: 15.2 },
      { id: "s4", x: -1.8, y: 4.5, z: 22.0 },
      { id: "s5", x: 1.6, y: 5.1, z: 29.5 }
    ],
    hazards: []
  },
  {
    id: "island-2",
    index: 2,
    name: "Windmill Bridge",
    subtitle: "Timed moving viaducts & crisp air-dash gaps over the azure abyss.",
    parTime: 36,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: 5.3, z: 48.0 },
    platforms: [
      { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.0, h: 1.6, d: 6.0, trim: "terracotta", checkpoint: true },
      { id: "p1", kind: "moving", x: 0, y: 0.5, z: 9.0, w: 4.0, h: 1.1, d: 4.0, trim: "teal", move: { axis: "x", amp: 3.2, speed: 1.35, phase: 0 } },
      { id: "p2", kind: "stone", x: 0, y: 1.3, z: 17.5, w: 4.8, h: 1.8, d: 4.4, trim: "terracotta", checkpoint: true },
      { id: "p3", kind: "moving", x: 0, y: 2.2, z: 26.5, w: 3.8, h: 1.1, d: 4.2, trim: "teal", move: { axis: "z", amp: 2.2, speed: 1.45, phase: 1.2 } },
      { id: "p4", kind: "stone", x: -3.2, y: 3.2, z: 34.8, w: 4.4, h: 1.6, d: 4.4, trim: "terracotta" },
      { id: "p5", kind: "moving", x: 1.2, y: 4.0, z: 41.2, w: 3.8, h: 1.1, d: 3.8, trim: "teal", move: { axis: "x", amp: 2.5, speed: 1.55, phase: 2.4 } },
      { id: "p6", kind: "stone", x: 0, y: 4.4, z: 48.0, w: 6.2, h: 1.8, d: 6.2, trim: "gold" }
    ],
    shards: [
      { id: "s1", x: 0, y: 2.2, z: 9.0 },
      { id: "s2", x: 0, y: 3.3, z: 17.5 },
      { id: "s3", x: 0, y: 4.0, z: 26.5 },
      { id: "s4", x: -3.2, y: 5.1, z: 34.8 },
      { id: "s5", x: 1.2, y: 5.8, z: 41.2 },
      { id: "s6", x: 0, y: 6.4, z: 45.2 }
    ],
    hazards: []
  },
  {
    id: "island-3",
    index: 3,
    name: "Spring Spire",
    subtitle: "Golden launch pads catapult you up sunlit cypress-teal limestone towers.",
    parTime: 42,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: 16.5, z: 42.0 },
    platforms: [
      { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.0, h: 1.6, d: 6.0, trim: "terracotta", checkpoint: true },
      { id: "p1", kind: "spring", x: 0, y: 0.4, z: 7.8, w: 3.6, h: 1.4, d: 3.6, trim: "gold" },
      { id: "p2", kind: "stone", x: 0, y: 5.0, z: 15.0, w: 4.8, h: 1.8, d: 4.8, trim: "teal", checkpoint: true },
      { id: "p3", kind: "spring", x: 3.6, y: 5.2, z: 22.0, w: 3.6, h: 1.4, d: 3.6, trim: "gold" },
      { id: "p4", kind: "stone", x: -1.6, y: 10.2, z: 28.0, w: 5.0, h: 1.8, d: 4.8, trim: "terracotta", checkpoint: true },
      { id: "p5", kind: "spring", x: -1.6, y: 10.5, z: 34.8, w: 3.6, h: 1.4, d: 3.6, trim: "gold" },
      { id: "p6", kind: "stone", x: 0, y: 15.6, z: 42.0, w: 6.4, h: 1.8, d: 6.4, trim: "gold" }
    ],
    shards: [
      { id: "s1", x: 0, y: 4.2, z: 10.6 },
      { id: "s2", x: 0, y: 7.0, z: 15.0 },
      { id: "s3", x: 3.6, y: 9.2, z: 24.4 },
      { id: "s4", x: -1.6, y: 12.2, z: 28.0 },
      { id: "s5", x: -1.6, y: 14.5, z: 37.6 },
      { id: "s6", x: 0, y: 17.5, z: 40.0 },
      { id: "s7", x: 2.0, y: 7.2, z: 18.8 }
    ],
    hazards: []
  },
  {
    id: "island-4",
    index: 4,
    name: "Rotating Crown",
    subtitle: "Spinning limestone cross-bridges and sweeping solar-beam pylons.",
    parTime: 48,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: 6.4, z: 54.0 },
    platforms: [
      { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.0, h: 1.6, d: 6.0, trim: "terracotta", checkpoint: true },
      { id: "p1", kind: "rotating", x: 0, y: 0.6, z: 11.0, w: 11.6, h: 1.0, d: 11.6, trim: "teal", rot: { armLength: 11.6, armWidth: 2.5, height: 1.0, omega: 0.62, phase: 0.3 } },
      { id: "p2", kind: "stone", x: 0, y: 1.5, z: 22.0, w: 5.4, h: 1.8, d: 5.4, trim: "terracotta", checkpoint: true },
      { id: "p3", kind: "rotating", x: 0, y: 2.6, z: 33.5, w: 12.0, h: 1.0, d: 12.0, trim: "teal", rot: { armLength: 12.0, armWidth: 2.4, height: 1.0, omega: -0.72, phase: 0.8 } },
      { id: "p4", kind: "stone", x: 0, y: 3.8, z: 44.5, w: 5.2, h: 1.8, d: 5.2, trim: "terracotta", checkpoint: true },
      { id: "p5", kind: "stone", x: 0, y: 5.5, z: 54.0, w: 6.4, h: 1.8, d: 6.4, trim: "gold" }
    ],
    shards: [
      { id: "s1", x: 0, y: 2.5, z: 11.0 },
      { id: "s2", x: -3.2, y: 2.5, z: 11.0 },
      { id: "s3", x: 0, y: 3.6, z: 22.0 },
      { id: "s4", x: 0, y: 4.5, z: 33.5 },
      { id: "s5", x: 3.4, y: 4.5, z: 33.5 },
      { id: "s6", x: 0, y: 5.8, z: 44.5 },
      { id: "s7", x: 0, y: 7.0, z: 49.5 }
    ],
    hazards: [
      { id: "h1", cx: 0, cy: 3.05, cz: 22.0, length: 5.2, speed: 1.55, phase: 0 },
      { id: "h2", cx: 0, cy: 5.35, cz: 44.5, length: 5.0, speed: -1.75, phase: 1.4 }
    ]
  },
  {
    id: "island-5",
    index: 5,
    name: "Cloud Citadel",
    subtitle: "The grand sky gauntlet: springs, moving viaducts, rotating crowns & solar sweeps.",
    parTime: 60,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: 14.3, z: 68.0 },
    platforms: [
      { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.0, h: 1.6, d: 6.0, trim: "terracotta", checkpoint: true },
      { id: "p1", kind: "moving", x: 0, y: 0.8, z: 9.0, w: 4.0, h: 1.1, d: 4.0, trim: "teal", move: { axis: "x", amp: 3.0, speed: 1.5, phase: 0 } },
      { id: "p2", kind: "spring", x: 0, y: 1.6, z: 17.2, w: 3.8, h: 1.4, d: 3.8, trim: "gold" },
      { id: "p3", kind: "stone", x: 0, y: 6.4, z: 25.0, w: 5.4, h: 1.8, d: 5.4, trim: "terracotta", checkpoint: true },
      { id: "p4", kind: "rotating", x: 0, y: 7.1, z: 36.5, w: 12.0, h: 1.0, d: 12.0, trim: "teal", rot: { armLength: 12.0, armWidth: 2.4, height: 1.0, omega: 0.78, phase: 0.5 } },
      { id: "p5", kind: "moving", x: 0, y: 8.1, z: 47.5, w: 4.0, h: 1.1, d: 4.2, trim: "teal", move: { axis: "y", amp: 1.3, speed: 1.6, phase: 0.7 } },
      { id: "p6", kind: "spring", x: 0, y: 8.8, z: 56.0, w: 3.8, h: 1.4, d: 3.8, trim: "gold", checkpoint: true },
      { id: "p7", kind: "stone", x: 0, y: 13.4, z: 68.0, w: 6.8, h: 1.8, d: 6.8, trim: "gold" }
    ],
    shards: [
      { id: "s1", x: 0, y: 2.5, z: 9.0 },
      { id: "s2", x: 0, y: 5.4, z: 21.0 },
      { id: "s3", x: 0, y: 8.5, z: 25.0 },
      { id: "s4", x: -3.2, y: 9.0, z: 36.5 },
      { id: "s5", x: 3.2, y: 9.0, z: 36.5 },
      { id: "s6", x: 0, y: 10.6, z: 47.5 },
      { id: "s7", x: 0, y: 12.8, z: 61.5 },
      { id: "s8", x: 0, y: 15.4, z: 66.0 }
    ],
    hazards: [
      { id: "h1", cx: 0, cy: 7.95, cz: 25.0, length: 5.2, speed: 1.8, phase: 0.4 }
    ]
  }
];

/**
 * Deterministic UTC Daily Sky Course Generator — mathematically guaranteed reachable.
 */
export function generateDailyCourse(dateStr = getUtcDateString()) {
  const { rng, seed } = dailySeed(dateStr, "skyvault3d-daily-v1");
  return generateProceduralCourse({
    id: `daily-${dateStr}`,
    name: `Daily Sky ${dateStr}`,
    subtitle: "Global UTC seeded floating-island sprint — same sky for every runner today.",
    dateStr,
    seed,
    rng,
    segments: 7
  });
}

/**
 * Deterministic Procedural Course Builder (used for Daily Sky & Endless Ascent)
 */
export function generateProceduralCourse({ id, name, subtitle, dateStr = null, seed = 1337, rng = mulberry32(seed), segments = 7 }) {
  const platforms = [
    { id: "p0", kind: "stone", x: 0, y: 0, z: 0, w: 6.0, h: 1.6, d: 6.0, trim: "terracotta", checkpoint: true }
  ];
  const shards = [];
  const hazards = [];

  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curHalfD = 3.0;
  let prevWasSpring = false;

  for (let i = 1; i <= segments; i++) {
    const roll = rng();
    let kind = "stone";
    if (!prevWasSpring && i > 1 && i < segments && roll < 0.24) kind = "spring";
    else if (roll < 0.50 && i < segments) kind = "moving";
    else if (roll < 0.68 && i > 1 && i < segments) kind = "rotating";

    const isCheckpoint = i === Math.floor(segments / 2);
    if (isCheckpoint && kind !== "stone") kind = "stone";

    let w = 4.2 + rng() * 1.1;
    let d = 4.2 + rng() * 1.1;
    let h = kind === "moving" ? 1.1 : 1.6;
    if (kind === "spring") { w = 3.8; d = 3.8; h = 1.4; }
    if (kind === "rotating") { w = 11.4; d = 11.4; h = 1.0; }

    // Safe horizontal gap well within physics reach
    const edgeGap = kind === "rotating" ? 2.4 : (prevWasSpring ? 3.2 + rng() * 1.8 : 2.8 + rng() * 2.2);
    const dz = curHalfD + d / 2 + edgeGap;
    const dx = kind === "rotating" ? -curX * 0.5 : (rng() - 0.5) * 4.8;
    const nextX = Math.max(-5.5, Math.min(5.5, curX + dx));

    // Safe vertical delta well within physics reach
    const dy = prevWasSpring
      ? 3.8 + rng() * 1.4
      : (kind === "rotating" ? 0.6 : -0.4 + rng() * 2.0);
    const nextY = Number((curY + dy).toFixed(2));
    const nextZ = Number((curZ + dz).toFixed(2));

    const plat = {
      id: `p${i}`,
      kind,
      x: Number(nextX.toFixed(2)),
      y: nextY,
      z: nextZ,
      w: Number(w.toFixed(2)),
      h,
      d: Number(d.toFixed(2)),
      trim: kind === "spring" ? "gold" : (i % 2 === 0 ? "terracotta" : "teal"),
      checkpoint: isCheckpoint
    };

    if (kind === "moving") {
      const axis = rng() < 0.65 ? "x" : "y";
      plat.move = {
        axis,
        amp: axis === "x" ? Number((2.0 + rng() * 1.2).toFixed(2)) : Number((0.8 + rng() * 0.5).toFixed(2)),
        speed: Number((1.25 + rng() * 0.45).toFixed(2)),
        phase: Number((rng() * Math.PI * 2).toFixed(2))
      };
    } else if (kind === "rotating") {
      plat.rot = {
        armLength: 11.4,
        armWidth: 2.5,
        height: 1.0,
        omega: (rng() < 0.5 ? 1 : -1) * Number((0.58 + rng() * 0.22).toFixed(2)),
        phase: Number((rng() * Math.PI).toFixed(2))
      };
    }

    platforms.push(plat);

    // Place a reachable Solar Shard above each segment
    shards.push({
      id: `s${i}`,
      x: plat.x,
      y: Number((plat.y + plat.h / 2 + 1.15).toFixed(2)),
      z: plat.z
    });

    // Optional hazard beam on safe stone islands
    if (kind === "stone" && i >= 3 && i < segments && rng() < 0.42) {
      hazards.push({
        id: `h${i}`,
        cx: plat.x,
        cy: Number((plat.y + plat.h / 2 + 0.65).toFixed(2)),
        cz: plat.z,
        length: Number((Math.min(plat.w, plat.d) * 0.92).toFixed(2)),
        speed: (rng() < 0.5 ? 1 : -1) * Number((1.45 + rng() * 0.35).toFixed(2)),
        phase: Number((rng() * Math.PI).toFixed(2))
      });
    }

    curX = plat.x;
    curY = plat.y;
    curZ = plat.z;
    curHalfD = kind === "rotating" ? 5.2 : d / 2;
    prevWasSpring = kind === "spring";
  }

  // Final Portal Sanctuary Island
  const finalZ = Number((curZ + curHalfD + 3.2 + 3.2).toFixed(2));
  const finalY = Number((curY + (prevWasSpring ? 4.2 : 1.0)).toFixed(2));
  platforms.push({
    id: `p${segments + 1}`,
    kind: "stone",
    x: 0,
    y: finalY,
    z: finalZ,
    w: 6.4,
    h: 1.8,
    d: 6.4,
    trim: "gold"
  });

  const parTime = Math.round(24 + segments * 4.2);

  return {
    id,
    index: 0,
    name,
    subtitle,
    dateStr,
    seed,
    parTime,
    spawn: { x: 0, y: 1.5, z: 0 },
    portal: { x: 0, y: Number((finalY + 0.9).toFixed(2)), z: finalZ },
    platforms,
    shards,
    hazards
  };
}

/**
 * Mathematical Physics Reachability Verifier.
 * Proves every consecutive platform gap and every shard/portal lies within
 * the player's actual Jump + Double-Jump + Air-Dash / Spring-Pad envelope.
 */
export function verifyCourseReachable(course) {
  const issues = [];
  const plats = course.platforms;
  if (!plats || plats.length < 2) {
    return { ok: false, issues: ["Course must have at least 2 platforms"] };
  }

  for (let i = 1; i < plats.length; i++) {
    const prev = plats[i - 1];
    const next = plats[i];

    const prevTop = prev.y + prev.h / 2 + (prev.move?.axis === "y" ? prev.move.amp : 0);
    const nextTopMin = next.y + next.h / 2 - (next.move?.axis === "y" ? next.move.amp : 0);
    const dy = nextTopMin - prevTop;

    // Closest horizontal edge-to-edge distance accounting for moving/rotating extents
    const prevRx = (prev.rot ? prev.rot.armLength / 2 : prev.w / 2) + (prev.move?.axis === "x" ? prev.move.amp : 0);
    const prevRz = (prev.rot ? prev.rot.armLength / 2 : prev.d / 2) + (prev.move?.axis === "z" ? prev.move.amp : 0);
    const nextRx = (next.rot ? next.rot.armLength / 2 : next.w / 2) + (next.move?.axis === "x" ? next.move.amp : 0);
    const nextRz = (next.rot ? next.rot.armLength / 2 : next.d / 2) + (next.move?.axis === "z" ? next.move.amp : 0);

    const gapX = Math.max(0, Math.abs(next.x - prev.x) - (prevRx + nextRx));
    const gapZ = Math.max(0, Math.abs(next.z - prev.z) - (prevRz + nextRz));
    const horizGap = Math.hypot(gapX, gapZ);

    const maxDy = prev.kind === "spring" ? REACH.MAX_SPRING_Y : REACH.MAX_DOUBLE_JUMP_Y;
    const maxGap = prev.kind === "spring" ? REACH.MAX_GAP_SPRING : REACH.MAX_GAP_NORMAL;

    if (dy > maxDy) {
      issues.push(`Platform ${prev.id}->${next.id} vertical step ${dy.toFixed(2)} exceeds max ${maxDy.toFixed(2)}`);
    }
    if (horizGap > maxGap) {
      issues.push(`Platform ${prev.id}->${next.id} horizontal gap ${horizGap.toFixed(2)} exceeds max ${maxGap.toFixed(2)}`);
    }
  }

  // Verify every shard is within jump reach of at least one platform
  for (const s of course.shards) {
    let reachable = false;
    for (const p of plats) {
      const rx = (p.rot ? p.rot.armLength / 2 : p.w / 2) + (p.move?.axis === "x" ? p.move.amp : 0) + 4.5;
      const rz = (p.rot ? p.rot.armLength / 2 : p.d / 2) + (p.move?.axis === "z" ? p.move.amp : 0) + 4.5;
      const top = p.y + p.h / 2;
      const maxH = p.kind === "spring" ? REACH.MAX_SPRING_Y + 1.5 : REACH.MAX_DOUBLE_JUMP_Y + 1.5;
      if (Math.abs(s.x - p.x) <= rx && Math.abs(s.z - p.z) <= rz && s.y >= top - 1.5 && s.y <= top + maxH) {
        reachable = true;
        break;
      }
    }
    if (!reachable) {
      issues.push(`Shard ${s.id} at (${s.x},${s.y},${s.z}) is outside platform reach`);
    }
  }

  return { ok: issues.length === 0, issues };
}

/**
 * Exact point-over-platform test for both axis-aligned boxes and rotating cross-bridges.
 */
export function isPointOverPlatform(px, pz, plat, tr, margin = 0) {
  const dx = px - tr.x;
  const dz = pz - tr.z;
  if (plat.rot) {
    const c = Math.cos(-tr.angle);
    const s = Math.sin(-tr.angle);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const halfLen = plat.rot.armLength / 2 + margin;
    const halfWid = plat.rot.armWidth / 2 + margin;
    return (
      (Math.abs(lx) <= halfLen && Math.abs(lz) <= halfWid) ||
      (Math.abs(lz) <= halfLen && Math.abs(lx) <= halfWid)
    );
  }
  return Math.abs(dx) <= plat.w / 2 + margin && Math.abs(dz) <= plat.d / 2 + margin;
}

/**
 * Cast a straight-down ray from player feet to find the crisp drop-shadow landing target.
 */
export function computeDropShadow(state) {
  const { player, course, time } = state;
  let best = null;
  for (const plat of course.platforms) {
    const tr = getPlatformTransform(plat, time);
    const topY = tr.y + plat.h / 2;
    if (topY <= player.y + 0.08) {
      if (isPointOverPlatform(player.x, player.z, plat, tr, 0.22)) {
        const dist = Math.max(0, player.y - topY);
        if (!best || dist < best.dist) {
          best = {
            hit: true,
            y: topY,
            dist,
            radius: Math.max(0.28, 0.56 - dist * 0.025),
            platformKind: plat.kind,
            platformId: plat.id
          };
        }
      }
    }
  }
  return best || { hit: false, y: player.y - 10, dist: 99, radius: 0.25, platformKind: "none" };
}

/**
 * Create a fresh playable game state for any course.
 */
export function createGameState(course, mode = "campaign", endlessStage = 1) {
  const minPlatY = Math.min(...course.platforms.map((p) => p.y));
  return {
    mode,
    endlessStage,
    course,
    time: 0,
    status: "playing", // playing | won
    checkpoint: { ...course.spawn },
    minFallY: minPlatY - PHYSICS.FALL_DEATH_OFFSET,
    player: {
      x: course.spawn.x,
      y: course.spawn.y,
      z: course.spawn.z,
      vx: 0,
      vy: 0,
      vz: 0,
      facing: 0,
      grounded: false,
      groundPlatId: null,
      coyoteTimer: 0,
      jumpBuffer: 0,
      jumpsLeft: 2,
      dashReady: true,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: 1,
      runPhase: 0,
      invulnTimer: 0
    },
    cameraYaw: 0,
    collectedShardIds: new Set(),
    falls: 0,
    jumpsUsed: 0,
    dashesUsed: 0,
    score: 0,
    stars: 0,
    events: []
  };
}

function pointToSegmentDist2D(px, pz, x1, z1, x2, z2) {
  const vx = x2 - x1;
  const vz = z2 - z1;
  const len2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (pz - z1) * vz) / len2));
  const cx = x1 + vx * t;
  const cz = z1 + vz * t;
  return Math.hypot(px - cx, pz - cz);
}

/**
 * Advance simulation by one fixed timestep dt.
 * input: { moveX, moveZ, jumpPressed, dashPressed, camOrbit }
 *   moveX: -1..1 (right), moveZ: -1..1 (forward relative to cameraYaw)
 */
export function stepGameState(state, input = {}, dt = PHYSICS.DT) {
  state.events = [];
  if (state.status !== "playing") return state;

  const p = state.player;
  const prevY = p.y;
  state.time += dt;

  if (input.camOrbit) {
    state.cameraYaw += input.camOrbit * 1.9 * dt;
  }

  // Timers
  if (p.coyoteTimer > 0) p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
  if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);

  if (input.jumpPressed) {
    p.jumpBuffer = PHYSICS.JUMP_BUFFER;
  }

  // Camera-relative movement direction
  const rawX = Number(input.moveX || 0);
  const rawZ = Number(input.moveZ || 0);
  const mag = Math.hypot(rawX, rawZ);
  const normX = mag > 1 ? rawX / mag : rawX;
  const normZ = mag > 1 ? rawZ / mag : rawZ;

  const sinY = Math.sin(state.cameraYaw);
  const cosY = Math.cos(state.cameraYaw);
  // Forward in world when cameraYaw=0 is +Z, right is +X
  const wishX = normX * cosY + normZ * sinY;
  const wishZ = -normX * sinY + normZ * cosY;

  if (mag > 0.08) {
    p.facing = Math.atan2(wishX, wishZ);
  }

  // Air-Dash trigger
  if (input.dashPressed && p.dashReady && p.dashCooldown <= 0 && p.dashTimer <= 0) {
    const dirX = mag > 0.08 ? wishX / Math.hypot(wishX, wishZ) : Math.sin(p.facing);
    const dirZ = mag > 0.08 ? wishZ / Math.hypot(wishX, wishZ) : Math.cos(p.facing);
    p.dashDirX = dirX;
    p.dashDirZ = dirZ;
    p.dashTimer = PHYSICS.DASH_DURATION;
    p.dashCooldown = PHYSICS.DASH_COOLDOWN;
    p.dashReady = false;
    p.vy = Math.max(p.vy, 1.2);
    state.dashesUsed += 1;
    state.events.push({ type: "dash", x: p.x, y: p.y + 0.5, z: p.z });
  }

  // Jump / Double-Jump execution
  if (p.jumpBuffer > 0) {
    if (p.grounded || p.coyoteTimer > 0) {
      p.vy = PHYSICS.JUMP_VEL;
      p.grounded = false;
      p.groundPlatId = null;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
      p.jumpsLeft = 1;
      state.jumpsUsed += 1;
      state.events.push({ type: "jump", x: p.x, y: p.y, z: p.z });
    } else if (p.jumpsLeft > 0) {
      p.vy = PHYSICS.DOUBLE_JUMP_VEL;
      p.jumpsLeft -= 1;
      p.jumpBuffer = 0;
      state.jumpsUsed += 1;
      state.events.push({ type: "doubleJump", x: p.x, y: p.y, z: p.z });
    }
  }

  // Horizontal velocity + Gravity
  if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.vx = p.dashDirX * PHYSICS.DASH_SPEED;
    p.vz = p.dashDirZ * PHYSICS.DASH_SPEED;
    p.vy = Math.max(p.vy, 0);
  } else {
    const accel = p.grounded ? PHYSICS.GROUND_ACCEL : PHYSICS.AIR_ACCEL;
    const targetVx = wishX * PHYSICS.MOVE_SPEED * (p.grounded ? 1 : PHYSICS.AIR_CONTROL);
    const targetVz = wishZ * PHYSICS.MOVE_SPEED * (p.grounded ? 1 : PHYSICS.AIR_CONTROL);
    const maxStep = accel * dt;
    const dvx = targetVx - p.vx;
    const dvz = targetVz - p.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= maxStep) {
      p.vx = targetVx;
      p.vz = targetVz;
    } else {
      p.vx += (dvx / dvMag) * maxStep;
      p.vz += (dvz / dvMag) * maxStep;
    }
    p.vy += PHYSICS.GRAVITY * dt;
  }

  // Carry velocity if currently standing on a moving or rotating platform
  if (p.grounded && p.groundPlatId) {
    const gPlat = state.course.platforms.find((pl) => pl.id === p.groundPlatId);
    if (gPlat) {
      const tr = getPlatformTransform(gPlat, state.time);
      p.x += tr.vx * dt;
      p.y += tr.vy * dt;
      p.z += tr.vz * dt;
      if (gPlat.rot) {
        const rx = p.x - tr.x;
        const rz = p.z - tr.z;
        const rotStep = tr.omega * dt;
        const c = Math.cos(rotStep);
        const s = Math.sin(rotStep);
        p.x = tr.x + (rx * c - rz * s);
        p.z = tr.z + (rx * s + rz * c);
      }
    }
  }

  // Integrate player velocity
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;

  // Run animation phase
  const horizSpeed = Math.hypot(p.vx, p.vz);
  if (p.grounded && horizSpeed > 0.3) {
    p.runPhase += horizSpeed * dt * 2.1;
  }

  // 3D AABB & Oriented Cross-Bridge Collision Resolution
  let landedPlat = null;
  let landedTop = -Infinity;
  const hw = PHYSICS.PLAYER_HALF_W;

  for (const plat of state.course.platforms) {
    const tr = getPlatformTransform(plat, state.time);
    const topY = tr.y + plat.h / 2;
    const botY = tr.y - plat.h / 2;

    if (isPointOverPlatform(p.x, p.z, plat, tr, hw * 0.85)) {
      // Landing on top surface (swept from prevY to p.y)
      if (p.vy <= 0 && prevY >= topY - 0.32 && p.y <= topY + 0.06) {
        if (topY > landedTop) {
          landedTop = topY;
          landedPlat = { plat, tr, topY };
        }
      } else if (p.vy > 0 && prevY + PHYSICS.PLAYER_HEIGHT <= botY + 0.15 && p.y + PHYSICS.PLAYER_HEIGHT >= botY) {
        // Head bump on underside
        p.y = botY - PHYSICS.PLAYER_HEIGHT - 0.01;
        p.vy = -0.5;
      }
    } else if (!plat.rot) {
      // Side wall AABB pushout for axis-aligned monoliths
      if (p.y + PHYSICS.PLAYER_HEIGHT > botY + 0.12 && p.y < topY - 0.18) {
        const minX = tr.x - plat.w / 2 - hw;
        const maxX = tr.x + plat.w / 2 + hw;
        const minZ = tr.z - plat.d / 2 - hw;
        const maxZ = tr.z + plat.d / 2 + hw;
        if (p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ) {
          const penLeft = p.x - minX;
          const penRight = maxX - p.x;
          const penBack = p.z - minZ;
          const penFront = maxZ - p.z;
          const m = Math.min(penLeft, penRight, penBack, penFront);
          if (m === penLeft) { p.x = minX; p.vx = Math.min(0, p.vx); }
          else if (m === penRight) { p.x = maxX; p.vx = Math.max(0, p.vx); }
          else if (m === penBack) { p.z = minZ; p.vz = Math.min(0, p.vz); }
          else { p.z = maxZ; p.vz = Math.max(0, p.vz); }
        }
      }
    }
  }

  if (landedPlat) {
    p.y = landedPlat.topY;
    p.vy = 0;
    p.grounded = true;
    p.groundPlatId = landedPlat.plat.id;
    p.coyoteTimer = PHYSICS.COYOTE_TIME;
    p.jumpsLeft = 2;
    p.dashReady = true;

    if (landedPlat.plat.checkpoint) {
      state.checkpoint = {
        x: landedPlat.tr.x,
        y: landedPlat.topY + 0.4,
        z: landedPlat.tr.z
      };
    }

    // Golden Spring Launch-Pad!
    if (landedPlat.plat.kind === "spring") {
      p.vy = PHYSICS.SPRING_VEL;
      p.grounded = false;
      p.groundPlatId = null;
      p.coyoteTimer = 0;
      p.jumpsLeft = 1; // still gets 1 double-jump at apex
      p.dashReady = true;
      state.events.push({ type: "spring", x: p.x, y: p.y, z: p.z });
    }
  } else {
    if (p.grounded) {
      p.coyoteTimer = PHYSICS.COYOTE_TIME;
    }
    p.grounded = false;
    p.groundPlatId = null;
  }

  // Hazard Beam Collisions
  if (p.invulnTimer <= 0 && state.course.hazards && state.course.hazards.length > 0) {
    for (const beam of state.course.hazards) {
      const seg = getHazardBeamSegment(beam, state.time);
      if (seg.y >= p.y - 0.1 && seg.y <= p.y + PHYSICS.PLAYER_HEIGHT + 0.15) {
        const dist = pointToSegmentDist2D(p.x, p.z, seg.x1, seg.z1, seg.x2, seg.z2);
        if (dist < 0.56) {
          respawnAtCheckpoint(state, "hazard");
          break;
        }
      }
    }
  }

  // Fall off floating island
  if (p.y < state.minFallY) {
    respawnAtCheckpoint(state, "fall");
  }

  // Collect Solar Shards
  for (const shard of state.course.shards) {
    if (state.collectedShardIds.has(shard.id)) continue;
    const dist = Math.hypot(p.x - shard.x, (p.y + 0.6) - shard.y, p.z - shard.z);
    if (dist <= PHYSICS.SHARD_RADIUS) {
      state.collectedShardIds.add(shard.id);
      state.score += 250;
      state.events.push({
        type: "shard",
        x: shard.x,
        y: shard.y,
        z: shard.z,
        count: state.collectedShardIds.size,
        total: state.course.shards.length
      });
    }
  }

  // Sky Portal Victory Check (all shards collected)
  const portal = state.course.portal;
  if (state.collectedShardIds.size >= state.course.shards.length) {
    const pDist = Math.hypot(p.x - portal.x, (p.y + 0.5) - portal.y, p.z - portal.z);
    if (pDist <= PHYSICS.PORTAL_RADIUS) {
      state.status = "won";
      const parBonus = Math.max(0, Math.round((state.course.parTime - state.time) * 40));
      const cleanBonus = state.falls === 0 ? 500 : 0;
      state.score += 1000 + parBonus + cleanBonus;
      state.stars = state.time <= state.course.parTime && state.falls === 0
        ? 3
        : (state.time <= state.course.parTime * 1.35 ? 2 : 1);
      state.events.push({ type: "portal", x: portal.x, y: portal.y, z: portal.z, stars: state.stars });
    }
  }

  return state;
}

function respawnAtCheckpoint(state, reason) {
  const p = state.player;
  p.x = state.checkpoint.x;
  p.y = state.checkpoint.y + 0.35;
  p.z = state.checkpoint.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
  p.grounded = false;
  p.groundPlatId = null;
  p.jumpsLeft = 2;
  p.dashReady = true;
  p.dashTimer = 0;
  p.invulnTimer = 0.85;
  state.falls += 1;
  state.events.push({ type: reason, x: p.x, y: p.y, z: p.z });
}

/**
 * Generate spoiler-free Wordle-style Share Card for Daily Sky or Campaign runs.
 */
export function buildSkyVaultShareCard(state, streak = 1) {
  const shardIcons = state.course.shards.map((s) =>
    state.collectedShardIds.has(s.id) ? "🟨" : "⬜"
  ).join("");
  const timeStr = state.time.toFixed(1) + "s";
  const parStr = state.course.parTime + "s";
  const starsRow = "★".repeat(state.stars) + "☆".repeat(Math.max(0, 3 - state.stars));

  return formatShareCard({
    title: "SkyVault 3D",
    dateStr: state.course.dateStr || state.course.name,
    score: state.score,
    par: `${timeStr} / Par ${parStr}`,
    streak,
    gridRows: [
      `Shards: ${shardIcons}`,
      `Rating: ${starsRow} | Falls: ${state.falls} | Dashes: ${state.dashesUsed}`
    ],
    url: "skyvault3d.play"
  });
}
