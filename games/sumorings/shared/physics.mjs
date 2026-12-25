// SumoRings deterministic physics — isomorphic (Node server + browser).
// Fixed-timestep 2D elastic circle physics on a shrinking magnetic dojo ring.
// Turn-burst model: every living pod commits a dash vector, then the burst is
// simulated deterministically until all pods settle. Same inputs => same checksum.

export const DT = 1 / 120;
export const POD_RADIUS = 22;
export const START_RADIUS = 320;
export const MIN_RADIUS = 168;
export const SHRINK_PER_BURST = 11;
export const BASE_MASS = 1;
export const HEAVY_MASS = 2.4;
export const TURBO_MULT = 1.5;
export const DASH_MIN = 150;
export const DASH_MAX = 640;
export const DRAG = 1.35; // exponential damping per second
export const RESTITUTION = 0.96;
export const SETTLE_SPEED = 9;
export const MAX_BURST_SECONDS = 6;
export const ROUNDS_TO_WIN = 3; // best of 5
export const MAX_BURSTS_PER_ROUND = 14;
export const CORE_RADIUS = 15;
export const PYLON_RADIUS = 20;

export const POD_COLORS = ["#e63946", "#3b82f6", "#eab308", "#10b981"];
export const POD_NAMES = ["VERMILION", "INDIGO", "GOLD", "JADE"];

// ---------- deterministic PRNG ----------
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

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}

// ---------- arena layouts ----------
// A layout describes hazards (fixed magnetic pylons) and core spawn anchors.
export function makeLayout(seedStr, { pods = 4 } = {}) {
  const rng = mulberry32(hashString("sumorings::" + seedStr));
  const pylonCount = Math.floor(rng() * 4); // 0..3
  const pylons = [];
  const rot = rng() * Math.PI * 2;
  for (let i = 0; i < pylonCount; i++) {
    const ang = rot + (i / Math.max(1, pylonCount)) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const dist = pylonCount === 1 ? 20 + rng() * 50 : 95 + rng() * 70;
    pylons.push({ x: round6(Math.cos(ang) * dist), y: round6(Math.sin(ang) * dist), r: PYLON_RADIUS, kind: rng() < 0.5 ? "magnet" : "bumper" });
  }
  const slick = rng() < 0.45 ? { x: round6((rng() - 0.5) * 260), y: round6((rng() - 0.5) * 260), r: 58 + Math.round(rng() * 26) } : null;
  const coreAnchors = [];
  const crot = rng() * Math.PI * 2;
  for (let i = 0; i < 2; i++) {
    const ang = crot + i * Math.PI + (rng() - 0.5) * 0.8;
    const dist = 120 + rng() * 90;
    coreAnchors.push({ x: round6(Math.cos(ang) * dist), y: round6(Math.sin(ang) * dist), type: i === 0 ? "heavy" : "turbo" });
  }
  return { seed: seedStr, pods, pylons, slick, coreAnchors, startRotation: round6(rng() * Math.PI * 2) };
}

export function getDailyLayout(dateStr, pods = 4) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  const layout = makeLayout("daily:" + dateStr, { pods });
  layout.date = dateStr;
  layout.name = "DAILY RING " + dateStr;
  return layout;
}

export function getClassicLayout(pods = 4) {
  return { seed: "classic", pods, pylons: [], slick: null, coreAnchors: [
    { x: -92, y: -92, type: "heavy" },
    { x: 92, y: 92, type: "turbo" }
  ], startRotation: -Math.PI / 2, name: "CLASSIC DOJO" };
}

// ---------- match state ----------
export function createMatch({ layout, pods = 2, humans = null, seed = "match" } = {}) {
  const n = Math.max(2, Math.min(4, pods | 0));
  const lay = layout || getClassicLayout(n);
  const m = {
    version: 1,
    seed,
    pods: n,
    layout: lay,
    round: 1,
    burst: 0,
    totalBursts: 0,
    wins: Array(n).fill(0),
    ringOuts: Array(n).fill(0),
    phase: "aim", // aim | roundOver | matchOver
    roundWinner: null,
    matchWinner: null,
    radius: START_RADIUS,
    bodies: [],
    cores: [],
    log: [],
    humans: humans || Array.from({ length: n }, (_, i) => i)
  };
  setupRound(m);
  return m;
}

export function setupRound(m) {
  const n = m.pods;
  const rot = m.layout.startRotation + (m.round - 1) * 0.37;
  m.radius = START_RADIUS;
  m.burst = 0;
  m.roundWinner = null;
  m.phase = "aim";
  m.bodies = [];
  const dist = START_RADIUS * 0.58;
  for (let i = 0; i < n; i++) {
    const ang = rot + (i / n) * Math.PI * 2;
    m.bodies.push({
      id: i,
      x: round6(Math.cos(ang) * dist),
      y: round6(Math.sin(ang) * dist),
      vx: 0,
      vy: 0,
      mass: BASE_MASS,
      turbo: 0,
      heavy: 0,
      alive: true,
      outOrder: 0
    });
  }
  m.cores = m.layout.coreAnchors.map((c, i) => ({ id: i, x: c.x, y: c.y, type: c.type, active: true }));
  // nudge cores off pylons
  for (const c of m.cores) {
    for (const p of m.layout.pylons) {
      const dx = c.x - p.x, dy = c.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < p.r + CORE_RADIUS + 8) {
        const k = (p.r + CORE_RADIUS + 10) / (d || 1);
        c.x = round6(p.x + dx * k);
        c.y = round6(p.y + dy * k);
      }
    }
  }
}

export function normalizeVector(v) {
  if (!v || typeof v !== "object") return { angle: 0, power: 0 };
  let angle = Number(v.angle);
  let power = Number(v.power);
  if (!Number.isFinite(angle)) angle = 0;
  if (!Number.isFinite(power)) power = 0;
  angle = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  power = Math.max(0, Math.min(1, power));
  return { angle: Math.round(angle * 1e4) / 1e4, power: Math.round(power * 1e3) / 1e3 };
}

export function dashImpulse(body, power) {
  const turbo = body.turbo > 0 ? TURBO_MULT : 1;
  return (DASH_MIN + (DASH_MAX - DASH_MIN) * power) * turbo;
}

function inSlick(m, b) {
  const s = m.layout.slick;
  if (!s) return false;
  return Math.hypot(b.x - s.x, b.y - s.y) < s.r;
}

// Elastic collision between two circles. Returns impact speed along normal (0 if none).
export function resolveElastic(a, b, restitution = RESTITUTION) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = (a.r ?? POD_RADIUS) + (b.r ?? POD_RADIUS);
  if (dist >= minDist) return 0;
  let nx, ny;
  if (dist < 1e-9) { nx = 1; ny = 0; } else { nx = dx / dist; ny = dy / dist; }
  const invA = a.immovable ? 0 : 1 / a.mass;
  const invB = b.immovable ? 0 : 1 / b.mass;
  const overlap = minDist - dist;
  const invSum = invA + invB;
  if (invSum > 0) {
    const push = overlap / invSum + 0.01;
    if (!a.immovable) { a.x -= nx * push * invA; a.y -= ny * push * invA; }
    if (!b.immovable) { b.x += nx * push * invB; b.y += ny * push * invB; }
  }
  const rvx = (b.immovable ? 0 : b.vx) - (a.immovable ? 0 : a.vx);
  const rvy = (b.immovable ? 0 : b.vy) - (a.immovable ? 0 : a.vy);
  const velN = rvx * nx + rvy * ny;
  if (velN >= 0) return 0;
  const j = (-(1 + restitution) * velN) / invSum;
  if (!a.immovable) { a.vx -= j * invA * nx; a.vy -= j * invA * ny; }
  if (!b.immovable) { b.vx += j * invB * nx; b.vy += j * invB * ny; }
  return -velN;
}

export function cloneMatch(m) {
  return JSON.parse(JSON.stringify(m));
}

// Simulate one burst. vectors: array indexed by pod id of {angle, power} (ignored for dead/absent pods).
// Returns { events, frames } — frames only if recordFrames.
export function simulateBurst(m, vectors, { recordFrames = false, frameEvery = 2 } = {}) {
  const events = [];
  const frames = [];
  const n = m.pods;
  m.burst += 1;
  m.totalBursts += 1;
  for (let i = 0; i < n; i++) {
    const b = m.bodies[i];
    if (!b.alive) continue;
    const v = normalizeVector(vectors ? vectors[i] : null);
    if (v.power <= 0.02) continue; // brace: no dash committed
    const imp = dashImpulse(b, v.power);
    b.vx += Math.cos(v.angle) * imp;
    b.vy += Math.sin(v.angle) * imp;
    events.push({ t: 0, type: "dash", id: i, power: v.power });
  }
  const pylons = m.layout.pylons.map((p) => ({ x: p.x, y: p.y, r: p.r, mass: Infinity, immovable: true, kind: p.kind }));
  const maxSteps = Math.round(MAX_BURST_SECONDS / DT);
  let settledFor = 0;
  let step = 0;
  const snapshot = () => ({
    t: round6(step * DT),
    radius: round6(m.radius),
    bodies: m.bodies.map((b) => [round6(b.x), round6(b.y), b.alive ? 1 : 0]),
    cores: m.cores.map((c) => (c.active ? 1 : 0))
  });
  if (recordFrames) frames.push(snapshot());
  for (; step < maxSteps; step++) {
    const t = step * DT;
    for (const b of m.bodies) {
      if (!b.alive) continue;
      const drag = inSlick(m, b) ? DRAG * 0.35 : DRAG;
      const k = Math.exp(-drag * DT);
      b.vx *= k;
      b.vy *= k;
      // magnetic pylons tug nearby pods gently
      for (const p of pylons) {
        if (p.kind !== "magnet") continue;
        const dx = p.x - b.x, dy = p.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d > p.r + POD_RADIUS && d < 150) {
          const f = 26000 / (d * d) * 60;
          b.vx += (dx / d) * f * DT / b.mass;
          b.vy += (dy / d) * f * DT / b.mass;
        }
      }
      b.x += b.vx * DT;
      b.y += b.vy * DT;
    }
    // pod-pod collisions
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = m.bodies[i], b = m.bodies[j];
        if (!a.alive || !b.alive) continue;
        const impact = resolveElastic(a, b);
        if (impact > 30) events.push({ t: round6(t), type: "clang", a: i, b: j, v: round6(impact), x: round6((a.x + b.x) / 2), y: round6((a.y + b.y) / 2) });
      }
    }
    // pod-pylon collisions
    for (const b of m.bodies) {
      if (!b.alive) continue;
      for (let pi = 0; pi < pylons.length; pi++) {
        const impact = resolveElastic(b, pylons[pi], 0.9);
        if (impact > 30) events.push({ t: round6(t), type: "pylon", a: b.id, p: pi, v: round6(impact), x: round6(b.x), y: round6(b.y) });
      }
    }
    // core pickups
    for (const b of m.bodies) {
      if (!b.alive) continue;
      for (const c of m.cores) {
        if (!c.active) continue;
        if (Math.hypot(b.x - c.x, b.y - c.y) < POD_RADIUS + CORE_RADIUS) {
          c.active = false;
          if (c.type === "heavy") { b.heavy = 1; b.mass = HEAVY_MASS; }
          else b.turbo = 1;
          events.push({ t: round6(t), type: "core", id: b.id, core: c.type, x: c.x, y: c.y });
        }
      }
    }
    // ring-outs (pod center past the rim)
    for (const b of m.bodies) {
      if (!b.alive) continue;
      if (Math.hypot(b.x, b.y) > m.radius) {
        b.alive = false;
        b.outOrder = m.burst;
        m.ringOuts[b.id] += 1;
        events.push({ t: round6(t), type: "ringout", id: b.id, x: round6(b.x), y: round6(b.y) });
      }
    }
    if (recordFrames && step % frameEvery === 0) frames.push(snapshot());
    const alive = m.bodies.filter((b) => b.alive);
    if (alive.length <= 1 && m.pods > 1) {
      // let the survivor settle briefly for visuals
      if (alive.every((b) => Math.hypot(b.vx, b.vy) < SETTLE_SPEED) || step > maxSteps * 0.5) break;
    }
    const moving = m.bodies.some((b) => b.alive && Math.hypot(b.vx, b.vy) >= SETTLE_SPEED);
    if (!moving) { settledFor++; if (settledFor > 12) break; } else settledFor = 0;
  }
  if (recordFrames) frames.push(snapshot());

  // round resolution
  const alive = m.bodies.filter((b) => b.alive);
  let roundEnded = false;
  if (alive.length <= 1) {
    roundEnded = true;
    m.roundWinner = alive.length === 1 ? alive[0].id : -1; // -1 = draw (simultaneous ring-out)
  } else if (m.burst >= MAX_BURSTS_PER_ROUND) {
    roundEnded = true;
    // closest to center wins
    let best = alive[0];
    for (const b of alive) if (Math.hypot(b.x, b.y) < Math.hypot(best.x, best.y)) best = b;
    m.roundWinner = best.id;
  }
  if (roundEnded) {
    if (m.roundWinner >= 0) m.wins[m.roundWinner] += 1;
    m.phase = "roundOver";
    events.push({ t: round6(step * DT), type: "roundEnd", winner: m.roundWinner });
    const top = Math.max(...m.wins);
    const leaders = m.wins.filter((w) => w === top).length;
    if ((top >= ROUNDS_TO_WIN) || (m.round >= 5 && leaders === 1)) {
      m.phase = "matchOver";
      m.matchWinner = m.wins.indexOf(top);
      events.push({ t: round6(step * DT), type: "matchEnd", winner: m.matchWinner });
    }
  } else {
    m.radius = Math.max(MIN_RADIUS, m.radius - SHRINK_PER_BURST);
    // cores respawn every 3 bursts
    if (m.burst % 3 === 0) {
      for (const c of m.cores) c.active = true;
    }
    // heavy/turbo last for the round only; turbo lasts 2 bursts
    for (const b of m.bodies) if (b.turbo > 0) { b.turbo++; if (b.turbo > 2) b.turbo = 0; }
  }
  for (const b of m.bodies) { b.x = round6(b.x); b.y = round6(b.y); b.vx = round6(b.vx); b.vy = round6(b.vy); }
  return { events, frames, roundEnded };
}

export function advanceRound(m) {
  if (m.phase !== "roundOver") return false;
  m.round += 1;
  setupRound(m);
  return true;
}

export function checksumMatch(m) {
  const s = JSON.stringify({
    r: m.round, b: m.burst, w: m.wins, rad: round6(m.radius), ph: m.phase,
    bodies: m.bodies.map((b) => [round6(b.x), round6(b.y), round6(b.vx), round6(b.vy), b.alive ? 1 : 0, b.mass, b.turbo]),
    cores: m.cores.map((c) => (c.active ? 1 : 0))
  });
  return hashString(s).toString(16).padStart(8, "0");
}

// ---------- bots ----------
// Deterministic heuristic bot: aims at the rival nearest the rim (or nearest rival),
// scales power by distance, and refuses dashes that would carry it off the rim.
export function botVector(m, id, { skill = 1, salt = "" } = {}) {
  const me = m.bodies[id];
  if (!me || !me.alive) return { angle: 0, power: 0 };
  const rng = mulberry32(hashString(m.seed + ":" + salt + ":" + m.round + ":" + m.burst + ":" + id));
  const rivals = m.bodies.filter((b) => b.alive && b.id !== id);
  if (!rivals.length) return { angle: 0, power: 0 };
  // pick target: prefer rival close to rim and close to me
  let target = rivals[0];
  let bestScore = -Infinity;
  for (const r of rivals) {
    const dRim = m.radius - Math.hypot(r.x, r.y);
    const dMe = Math.hypot(r.x - me.x, r.y - me.y);
    const s = -dRim * 0.8 - dMe * 0.5;
    if (s > bestScore) { bestScore = s; target = r; }
  }
  // seek a core if no rival is close and a core is active
  let aimX = target.x, aimY = target.y;
  const dTarget = Math.hypot(target.x - me.x, target.y - me.y);
  if (me.heavy === 0 && me.turbo === 0 && dTarget > 230) {
    const core = m.cores.find((c) => c.active && Math.hypot(c.x - me.x, c.y - me.y) < 200);
    if (core) { aimX = core.x; aimY = core.y; }
  }
  let angle = Math.atan2(aimY - me.y, aimX - me.x);
  const noise = (1 - skill) * 0.9 + 0.06;
  angle += (rng() - 0.5) * noise;
  let power = Math.min(1, 0.45 + dTarget / 520 + (rng() - 0.5) * 0.1 * (1 - skill + 0.2));
  // safety: predict travel distance ~ impulse / DRAG (integral of exponential decay)
  const myDist = Math.hypot(me.x, me.y);
  for (let tries = 0; tries < 6; tries++) {
    const travel = dashImpulse(me, power) / DRAG;
    const ex = me.x + Math.cos(angle) * travel;
    const ey = me.y + Math.sin(angle) * travel;
    const endDist = Math.hypot(ex, ey);
    // if we would fly past target and off the rim, and target isn't between us and rim, cut power
    const willHit = segmentHitsCircle(me.x, me.y, ex, ey, target.x, target.y, POD_RADIUS * 2.1);
    if (endDist < m.radius - POD_RADIUS * 0.6 || willHit) break;
    if (myDist > m.radius * 0.72 && endDist > m.radius) {
      // near rim: dash toward center instead if target is inward
      const inward = Math.atan2(-me.y, -me.x);
      const toTarget = Math.atan2(target.y - me.y, target.x - me.x);
      const diff = Math.abs(((toTarget - inward + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (diff > 1.2) angle = inward + (toTarget - inward) * 0.3;
    }
    power *= 0.72;
  }
  return normalizeVector({ angle, power: Math.max(0.2, power) });
}

function segmentHitsCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x1 + dx * t - cx, y1 + dy * t - cy) < r;
}

// Play a full bot match (used by verification). Returns summary.
export function simulateBotMatch({ layout, pods = 4, seed = "bot", skill = 1, maxBursts = 200 } = {}) {
  const m = createMatch({ layout, pods, seed });
  let bursts = 0;
  let ringouts = 0;
  while (m.phase !== "matchOver" && bursts < maxBursts) {
    if (m.phase === "roundOver") { advanceRound(m); continue; }
    const vecs = m.bodies.map((b) => botVector(m, b.id, { skill }));
    const res = simulateBurst(m, vecs);
    ringouts += res.events.filter((e) => e.type === "ringout").length;
    bursts++;
  }
  return { finished: m.phase === "matchOver", winner: m.matchWinner, wins: m.wins.slice(), rounds: m.round, bursts, ringouts, checksum: checksumMatch(m) };
}

// ---------- share card ----------
export function buildShareCard(dateStr, summary) {
  const glyphs = ["🟥", "🟦", "🟨", "🟩"];
  const lines = [];
  lines.push("SUMORINGS DAILY RING " + dateStr);
  const stars = summary.stars ?? 0;
  lines.push("★".repeat(stars) + "☆".repeat(Math.max(0, 3 - stars)) + " | ROUNDS " + summary.wins + "-" + summary.losses + " | SCORE " + summary.score);
  for (const row of summary.roundRows || []) lines.push(row);
  lines.push("🧲 machined-aluminum dojo · #SumoRings");
  return lines.join("\n");
}

export function scoreDaily(m, humanId = 0) {
  const wins = m.wins[humanId];
  const losses = Math.max(...m.wins.filter((_, i) => i !== humanId));
  const outs = m.ringOuts.reduce((a, b, i) => (i === humanId ? a : a + b), 0);
  const selfOuts = m.ringOuts[humanId];
  const score = Math.max(0, wins * 1000 + outs * 250 - selfOuts * 120 - m.totalBursts * 15 + (m.matchWinner === humanId ? 500 : 0));
  const stars = m.matchWinner === humanId ? (selfOuts === 0 ? 3 : wins >= 3 ? 2 : 2) : wins >= 2 ? 1 : 0;
  return { wins, losses, outs, selfOuts, score, stars };
}
