// SpireBounce — deterministic vertical spring-pad hopper simulation (isomorphic: Node tests + browser).
// Cosmetics never enter this module: physics is identical for every SpireLocker skin.

export const WORLD_W = 360;
export const VIEW_H = 640;
export const FIXED_DT = 1 / 120;

export const PHYSICS = Object.freeze({
  gravity: 1500,
  bounceVy: 640,
  superVy: 1080,
  maxVx: 250,
  accel: 1900,
  drag: 900,
  hopperHalfW: 15,
  hopperH: 34,
  platformH: 12
});

export const NORMAL_APEX = (PHYSICS.bounceVy * PHYSICS.bounceVy) / (2 * PHYSICS.gravity); // ~136.5
export const SUPER_APEX = (PHYSICS.superVy * PHYSICS.superVy) / (2 * PHYSICS.gravity); // ~388.8

export const ALTITUDES = [
  { id: 1, name: "Foundry Floor", band: "0 – 600 m", brief: "Learn the springs. Wide steel pads, a few drifting lifts, shards on the easy line.",
    goal: 600, width: 84, gapMin: 62, gapMax: 86, moving: 0.18, crumble: 0, supers: 0, moveSpeed: 34, shardRate: 0.45 },
  { id: 2, name: "Gear Gallery", band: "600 – 1,400 m", brief: "Drifting gear-lifts slide across the shaft. Time your landings.",
    goal: 1400, width: 78, gapMin: 66, gapMax: 92, moving: 0.26, crumble: 0.04, supers: 0.04, moveSpeed: 44, shardRate: 0.45 },
  { id: 3, name: "Rustworks", band: "1,400 – 2,400 m", brief: "Cracked rust pads crumble after one bounce. Keep climbing.",
    goal: 2400, width: 74, gapMin: 70, gapMax: 96, moving: 0.22, crumble: 0.2, supers: 0.06, moveSpeed: 50, shardRate: 0.5 },
  { id: 4, name: "Coil Cathedral", band: "2,400 – 3,600 m", brief: "Super-springs launch you through the cathedral vaults. Grab the shard arcs.",
    goal: 3600, width: 70, gapMin: 72, gapMax: 100, moving: 0.26, crumble: 0.18, supers: 0.12, moveSpeed: 56, shardRate: 0.55 },
  { id: 5, name: "Storm Spire", band: "3,600 – 5,000 m", brief: "Crosswinds shove the hopper sideways. Narrow pads, more crumbling rust.",
    goal: 5000, width: 66, gapMin: 74, gapMax: 102, moving: 0.3, crumble: 0.24, supers: 0.1, moveSpeed: 62, shardRate: 0.55, wind: 70 },
  { id: 6, name: "Apex Crown", band: "5,000 – 6,600 m", brief: "The crown of the Spire: tight pads, fast lifts, heavy wind, big shard hauls.",
    goal: 6600, width: 62, gapMin: 76, gapMax: 104, moving: 0.34, crumble: 0.26, supers: 0.12, moveSpeed: 70, shardRate: 0.6, wind: 100 }
];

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

export function addDaysUtc(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function wrapX(x) {
  let v = x % WORLD_W;
  if (v < 0) v += WORLD_W;
  return v;
}

export function wrapDelta(from, to) {
  let d = wrapX(to) - wrapX(from);
  if (d > WORLD_W / 2) d -= WORLD_W;
  if (d < -WORLD_W / 2) d += WORLD_W;
  return d;
}

export function getAltitude(id) {
  const n = Math.max(1, Math.min(ALTITUDES.length, Math.round(Number(id) || 1)));
  return ALTITUDES[n - 1];
}

export function getDailyJump(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : utcDateKey();
  const seed = hashString("spirebounce-daily:" + date);
  const rng = mulberry32(seed);
  const goal = 2200 + Math.floor(rng() * 9) * 100;
  return {
    date, seed, goal,
    name: "Daily Jump " + date,
    band: "UTC " + date,
    brief: "One seeded shaft per UTC day. Reach " + goal + " m and print your share card.",
    width: 72, gapMin: 68, gapMax: 98, moving: 0.26, crumble: 0.18, supers: 0.08, moveSpeed: 54, shardRate: 0.55,
    wind: Math.floor(rng() * 50)
  };
}

export function getEndlessSpec(seed = "endless") {
  return {
    seed: hashString("spirebounce-endless:" + seed),
    goal: 0,
    name: "Endless Sky",
    band: "NO CEILING",
    brief: "Climb until you fall. Pads narrow and the wind rises with altitude.",
    width: 78, gapMin: 66, gapMax: 98, moving: 0.24, crumble: 0.16, supers: 0.08, moveSpeed: 52, shardRate: 0.5,
    wind: 40, ramp: true
  };
}

function difficultyAt(spec, y) {
  if (!spec.ramp) return spec;
  const t = Math.min(1, y / 6000);
  return {
    ...spec,
    width: spec.width - 18 * t,
    moving: spec.moving + 0.12 * t,
    crumble: spec.crumble + 0.12 * t,
    moveSpeed: spec.moveSpeed + 24 * t,
    wind: spec.wind + 70 * t
  };
}

function makePlatform(g, y, x, type, d, rng) {
  const w = type === "super" ? Math.max(52, d.width - 10) : d.width;
  const p = {
    id: g.nextId++,
    x: wrapX(x),
    y,
    w,
    type,
    baseX: wrapX(x),
    amp: 0,
    phase: 0,
    speed: 0,
    broken: false,
    crumbleT: 0,
    touched: false
  };
  if (type === "moving") {
    p.amp = 34 + rng() * 26;
    p.phase = rng() * Math.PI * 2;
    p.speed = (d.moveSpeed / p.amp) * (rng() < 0.5 ? -1 : 1);
  }
  return p;
}

export function platformX(p, t) {
  if (p.type !== "moving") return p.x;
  return wrapX(p.baseX + Math.sin(p.phase + p.speed * t) * p.amp);
}

function generateUntil(g, topY) {
  while (g.genY < topY) {
    const rng = g.rng;
    const d = difficultyAt(g.spec, g.genY);
    const prev = g.platforms[g.platforms.length - 1];
    let gap = d.gapMin + rng() * (d.gapMax - d.gapMin);
    const roll = rng();
    let type = "solid";
    if (roll < d.supers) type = "super";
    else if (roll < d.supers + d.moving) type = "moving";
    else if (roll < d.supers + d.moving + d.crumble) type = "crumble";
    // After a super-spring, the shaft opens up: place the next pad high but inside the super apex.
    if (prev && prev.type === "super") gap = 190 + rng() * 110;
    const y = g.genY + gap;
    const reach = prev && prev.type === "super" ? 150 : 92;
    const anchor = g.routeX ?? WORLD_W / 2;
    const prevX = anchor;
    const x = wrapX(anchor + (rng() * 2 - 1) * reach);
    const p = makePlatform(g, y, x, type, d, rng);
    g.platforms.push(p);
    // Hazard pads (crumbling rust / drifting lifts) are optional side branches: every row
    // keeps a safe solid "spine" pad on the route, and the route advances from spine to spine,
    // so each spine is always within one arc's reach of the next.
    if (type === "crumble" || type === "moving") {
      const side = rng() < 0.5 ? -1 : 1;
      const spine = makePlatform(g, y + (rng() * 8 - 4), wrapX(x + side * (p.w + 14 + rng() * 16)), "solid", d, rng);
      spine.spine = true;
      g.platforms.push(spine);
      g.routeX = spine.x;
    } else {
      p.spine = true;
      g.routeX = p.x;
    }
    if (rng() < d.shardRate) {
      const sx = wrapX(x + (rng() * 2 - 1) * 40);
      const sy = prev && prev.type === "super" ? prev.y + (y - prev.y) * 0.55 : y + 34 + rng() * 26;
      g.shards.push({ id: g.nextShardId++, x: sx, y: sy, taken: false });
      if (prev && prev.type === "super" && rng() < 0.7) {
        g.shards.push({ id: g.nextShardId++, x: wrapX(sx + 26), y: sy + 40, taken: false });
      }
    }
    g.genY = y;
  }
}

function createGame({ mode, spec, seedKey, altitudeId = 0, date = null }) {
  const g = {
    mode,
    spec,
    altitudeId,
    date,
    seedKey,
    rng: mulberry32(hashString(seedKey)),
    t: 0,
    status: "playing",
    hopper: { x: WORLD_W / 2, y: 0, vx: 0, vy: PHYSICS.bounceVy, squash: 0 },
    platforms: [],
    shards: [],
    nextId: 1,
    nextShardId: 1,
    genY: 0,
    camY: -VIEW_H * 0.28,
    maxY: 0,
    altitude: 0,
    shardsCollected: 0,
    bounces: 0,
    superBounces: 0,
    crumbled: 0,
    goal: spec.goal || 0,
    input: 0,
    events: [],
    ripples: [],
    wind: 0
  };
  const d = difficultyAt(spec, 0);
  g.platforms.push({ id: g.nextId++, x: WORLD_W / 2, y: 0, w: Math.max(d.width, 110), type: "solid", baseX: WORLD_W / 2, amp: 0, phase: 0, speed: 0, broken: false, crumbleT: 0, touched: false });
  generateUntil(g, VIEW_H * 1.6);
  return g;
}

export function startCampaign(id = 1) {
  const a = getAltitude(id);
  return createGame({ mode: "campaign", spec: a, seedKey: "spirebounce-campaign:" + a.id, altitudeId: a.id });
}

export function startDaily(dateStr = utcDateKey()) {
  const d = getDailyJump(dateStr);
  return createGame({ mode: "daily", spec: d, seedKey: "spirebounce-daily-run:" + d.date, date: d.date });
}

export function startEndless(seed = "endless") {
  const s = getEndlessSpec(seed);
  return createGame({ mode: "endless", spec: s, seedKey: "spirebounce-endless-run:" + seed });
}

export function setInput(g, dir) {
  g.input = dir < 0 ? -1 : dir > 0 ? 1 : 0;
}

function landOn(g, p) {
  const h = g.hopper;
  h.y = p.y;
  const sup = p.type === "super";
  h.vy = sup ? PHYSICS.superVy : PHYSICS.bounceVy;
  h.squash = 1;
  g.bounces++;
  if (sup) g.superBounces++;
  p.touched = true;
  if (p.type === "crumble" && p.crumbleT === 0) p.crumbleT = 0.0001;
  g.events.push({ type: sup ? "super" : "bounce", x: h.x, y: p.y, platform: p.id });
  g.ripples.push({ x: h.x, y: p.y, t: 0, super: sup });
}

export function stepGame(g, dt = FIXED_DT) {
  if (g.status !== "playing") return g.events;
  g.events = [];
  const P = PHYSICS;
  const h = g.hopper;
  g.t += dt;

  // Horizontal steering with acceleration + release drag.
  if (g.input !== 0) {
    h.vx += g.input * P.accel * dt;
    if (h.vx > P.maxVx) h.vx = P.maxVx;
    if (h.vx < -P.maxVx) h.vx = -P.maxVx;
  } else {
    const s = Math.sign(h.vx);
    h.vx -= s * P.drag * dt;
    if (Math.sign(h.vx) !== s) h.vx = 0;
  }
  const windAmp = difficultyAt(g.spec, Math.max(0, h.y)).wind || 0;
  g.wind = windAmp ? Math.sin(g.t * 0.7 + (g.spec.seed || g.altitudeId) % 7) * windAmp : 0;
  h.x = wrapX(h.x + (h.vx + g.wind) * dt);

  const prevY = h.y;
  h.vy -= P.gravity * dt;
  h.y += h.vy * dt;
  h.squash = Math.max(0, h.squash - dt * 5);

  if (h.vy > 0) {
    // rising: no landing
  } else {
    let best = null;
    for (const p of g.platforms) {
      if (p.broken) continue;
      if (prevY >= p.y - 0.001 && h.y <= p.y) {
        const px = platformX(p, g.t);
        const dx = Math.abs(wrapDelta(px, h.x));
        if (dx <= p.w / 2 + P.hopperHalfW * 0.6) {
          if (!best || p.y > best.y) best = p;
        }
      }
    }
    if (best) landOn(g, best);
  }

  for (const p of g.platforms) {
    if (p.type === "crumble" && p.crumbleT > 0 && !p.broken) {
      p.crumbleT += dt;
      if (p.crumbleT > 0.42) {
        p.broken = true;
        g.crumbled++;
        g.events.push({ type: "crumble", x: platformX(p, g.t), y: p.y });
      }
    }
  }

  for (const s of g.shards) {
    if (s.taken) continue;
    if (Math.abs(s.y - (h.y + P.hopperH * 0.5)) < 26 && Math.abs(wrapDelta(s.x, h.x)) < 24) {
      s.taken = true;
      g.shardsCollected++;
      g.events.push({ type: "shard", x: s.x, y: s.y });
    }
  }

  for (const r of g.ripples) r.t += dt;
  g.ripples = g.ripples.filter((r) => r.t < 0.55);

  if (h.y > g.maxY) g.maxY = h.y;
  g.altitude = Math.floor(g.maxY);
  const targetCam = h.y - VIEW_H * 0.36;
  if (targetCam > g.camY) g.camY = targetCam;

  generateUntil(g, g.camY + VIEW_H * 1.8);
  // Cull far-below platforms to keep the list small.
  if (g.platforms.length > 80) {
    const cut = g.camY - VIEW_H;
    g.platforms = g.platforms.filter((p) => p.y > cut);
    g.shards = g.shards.filter((s) => s.y > cut);
  }

  if (g.goal > 0 && g.altitude >= g.goal) {
    g.status = "won";
    g.events.push({ type: "win" });
  } else if (h.y + P.hopperH < g.camY - 10) {
    g.status = "lost";
    g.events.push({ type: "fall" });
  }
  return g.events;
}

export function scoreFor(g) {
  return g.altitude * 10 + g.shardsCollected * 50;
}

export function starsFor(g) {
  if (g.status !== "won") return g.goal > 0 ? 0 : (g.altitude >= 3000 ? 3 : g.altitude >= 1500 ? 2 : g.altitude >= 500 ? 1 : 0);
  if (g.shardsCollected >= 12) return 3;
  if (g.shardsCollected >= 6) return 2;
  return 1;
}

export function buildShareCard(g, dateStr = g.date || utcDateKey()) {
  const alt = g.altitude;
  const bars = Math.max(1, Math.min(10, Math.round((alt / Math.max(1, g.goal || 3000)) * 10)));
  const col = "▮".repeat(bars) + "▯".repeat(10 - bars);
  const result = g.status === "won" ? "CLEARED" : "FELL";
  return [
    "SPIREBOUNCE DAILY JUMP " + dateStr,
    col + " " + alt + " m / " + (g.goal || "∞") + " m",
    "◆ " + g.shardsCollected + " Spire Shards · " + result,
    "#SpireBounce #SpireLocker"
  ].join("\n");
}

export function stateChecksum(g) {
  const parts = [
    g.status, g.altitude, g.shardsCollected, g.bounces,
    g.hopper.x.toFixed(3), g.hopper.y.toFixed(3), g.hopper.vy.toFixed(3),
    g.platforms.length, g.platforms.filter((p) => p.broken).length
  ];
  return hashString(parts.join("|")).toString(16);
}

// Pilot used by solvability verification: aim for the highest pad under the apex of this arc.
export function botSteer(g) {
  const h = g.hopper;
  const apex = h.vy > 0 ? h.y + (h.vy * h.vy) / (2 * PHYSICS.gravity) : h.y;
  const floor = Math.max(g.camY - 4, h.y - NORMAL_APEX - 4);
  let target = null;
  let bestScore = -Infinity;
  for (const p of g.platforms) {
    if (p.broken) continue;
    if (p.y > apex - 2) continue; // above this arc's apex: cannot land on it this arc
    if (p.y < floor) continue;
    if (h.vy <= 0 && p.y > h.y + 0.5) continue; // already falling past it
    const score = p.y - (p.type === "crumble" ? 14 : 0) + (p.type === "super" ? 20 : 0);
    if (score > bestScore) { bestScore = score; target = p; }
  }
  if (!target) { g.botTarget = null; return 0; }
  g.botTarget = target.id;
  let tx = platformX(target, g.t);
  if (target.type === "moving") {
    const up = Math.max(0, h.vy) / PHYSICS.gravity;
    const down = Math.sqrt(Math.max(0, 2 * (apex - target.y) / PHYSICS.gravity));
    tx = platformX(target, g.t + up + down);
  }
  const dx = wrapDelta(h.x, tx);
  if (Math.abs(dx) < 5) return 0;
  if (Math.abs(dx) < 22 && Math.sign(h.vx) === Math.sign(dx) && Math.abs(h.vx) > 90) return 0;
  return dx > 0 ? 1 : -1;
}

export function botRun(g, maxSeconds = 240) {
  let steps = 0;
  const limit = Math.ceil(maxSeconds / FIXED_DT);
  while (g.status === "playing" && steps++ < limit) {
    setInput(g, botSteer(g));
    stepGame(g, FIXED_DT);
  }
  return g;
}
