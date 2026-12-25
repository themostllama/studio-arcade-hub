// GravitySynth V2 — Deterministic 2D Musical Physics Engine
// Runs identically in Browser (HTML5 Canvas) and Node.js (unit tests).

export const WORLD_WIDTH = 900;
export const WORLD_HEIGHT = 560;
export const DEFAULT_GRAVITY = 720; // px/s^2
export const MARBLE_RADIUS = 9;
export const DEFAULT_MAX_MARBLES = 32;
export const MAX_SPEED = 980;
export const FIXED_DT = 1 / 60;

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

/**
 * Closest point on line segment AB to point P.
 */
export function closestPointOnSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { x: x1, y: y1, t: 0 };
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return { x: x1 + t * dx, y: y1 + t * dy, t };
}

export function createWorld(config = {}) {
  const world = {
    width: config.width ?? WORLD_WIDTH,
    height: config.height ?? WORLD_HEIGHT,
    gravity: config.gravity ?? DEFAULT_GRAVITY,
    maxMarbles: config.maxMarbles ?? DEFAULT_MAX_MARBLES,
    bpm: clamp(Number(config.bpm ?? 116), 40, 220),
    kit: config.kit ?? "drop-d-rock",
    mode: config.mode ?? "game", // "game" | "sandbox"
    levelId: config.levelId ?? null,
    budget: config.budget ?? 99,
    parPieces: config.parPieces ?? 2,
    star2Score: config.star2Score ?? 700,
    star3Score: config.star3Score ?? 1200,
    time: 0,
    tick: 0,
    nextEntityId: 1,
    emitters: [],
    ramps: [],
    pads: [],
    splitters: [],
    gates: [],
    marbles: [],
    particles: [],
    ripples: [],
    popups: [],
    score: 0,
    combo: 0,
    maxCombo: 0,
    comboTimer: 0,
    nextGateOrder: 1,
    levelComplete: false,
    starsEarned: 0,
    playerPiecesPlaced: 0,
    totalBounces: 0,
    lastNote: null
  };

  for (const e of config.emitters ?? []) addEmitter(world, e);
  for (const r of config.ramps ?? []) addRamp(world, r);
  for (const p of config.pads ?? []) addPad(world, p);
  for (const s of config.splitters ?? []) addSplitter(world, s);
  for (const g of config.gates ?? []) addGate(world, g);

  recountPlayerPieces(world);
  return world;
}

export function allocId(world, prefix) {
  return `${prefix}-${world.nextEntityId++}`;
}

export function addEmitter(world, e) {
  const item = {
    id: e.id || allocId(world, "em"),
    x: clamp(Number(e.x), 30, world.width - 30),
    y: clamp(Number(e.y), 24, world.height - 60),
    vx: Number(e.vx ?? 0),
    vy: Number(e.vy ?? 0),
    phase: Number(e.phase ?? 0),
    timer: Number(e.initialDelay ?? 0.05),
    color: e.color || "#38bdf8",
    pulse: 0
  };
  world.emitters.push(item);
  return item;
}

export function addRamp(world, r) {
  const x1 = clamp(Number(r.x1), 16, world.width - 16);
  const y1 = clamp(Number(r.y1), 16, world.height - 16);
  const x2 = clamp(Number(r.x2), 16, world.width - 16);
  const y2 = clamp(Number(r.y2), 16, world.height - 16);
  const length = Math.hypot(x2 - x1, y2 - y1);
  // Map ramp height/length deterministically to a musical scale degree (0..11)
  const autoNote = clamp(Math.round((1 - (y1 + y2) / (2 * world.height)) * 10), 0, 11);
  const item = {
    id: r.id || allocId(world, "ramp"),
    x1, y1, x2, y2,
    length,
    restitution: clamp(Number(r.restitution ?? 0.88), 0.3, 1.25),
    noteIndex: Number.isInteger(r.noteIndex) ? r.noteIndex : autoNote,
    color: r.color || "#22d3ee",
    locked: Boolean(r.locked),
    flash: 0
  };
  world.ramps.push(item);
  recountPlayerPieces(world);
  return item;
}

export function addPad(world, p) {
  const item = {
    id: p.id || allocId(world, "pad"),
    x: clamp(Number(p.x), 28, world.width - 28),
    y: clamp(Number(p.y), 28, world.height - 28),
    r: clamp(Number(p.r ?? 24), 14, 42),
    impulse: clamp(Number(p.impulse ?? 470), 180, 760),
    drumType: p.drumType || "kick",
    color: p.color || "#f59e0b",
    locked: Boolean(p.locked),
    flash: 0
  };
  world.pads.push(item);
  recountPlayerPieces(world);
  return item;
}

export function addSplitter(world, s) {
  const item = {
    id: s.id || allocId(world, "split"),
    x: clamp(Number(s.x), 30, world.width - 30),
    y: clamp(Number(s.y), 30, world.height - 30),
    r: clamp(Number(s.r ?? 21), 14, 34),
    spread: clamp(Number(s.spread ?? 225), 110, 360),
    upBoost: clamp(Number(s.upBoost ?? 165), 40, 320),
    noteIndex: Number.isInteger(s.noteIndex) ? s.noteIndex : 7,
    color: s.color || "#e879f9",
    locked: Boolean(s.locked),
    flash: 0
  };
  world.splitters.push(item);
  recountPlayerPieces(world);
  return item;
}

export function addGate(world, g) {
  const item = {
    id: g.id || allocId(world, "gate"),
    order: Number(g.order ?? world.gates.length + 1),
    x: clamp(Number(g.x), 32, world.width - 32),
    y: clamp(Number(g.y), 32, world.height - 32),
    r: clamp(Number(g.r ?? 26), 18, 42),
    noteIndex: Number.isInteger(g.noteIndex) ? g.noteIndex : (Number(g.order ?? 1) * 2) % 12,
    hit: false,
    hitTime: null,
    flash: 0
  };
  world.gates.push(item);
  world.gates.sort((a, b) => a.order - b.order);
  return item;
}

export function recountPlayerPieces(world) {
  const ramps = world.ramps.filter((r) => !r.locked).length;
  const pads = world.pads.filter((p) => !p.locked).length;
  const splitters = world.splitters.filter((s) => !s.locked).length;
  world.playerPiecesPlaced = ramps + pads + splitters;
  return world.playerPiecesPlaced;
}

export function removePieceAt(world, x, y, hitRadius = 26) {
  // Check splitters
  for (let i = world.splitters.length - 1; i >= 0; i--) {
    const s = world.splitters[i];
    if (!s.locked && dist(x, y, s.x, s.y) <= s.r + 12) {
      const [removed] = world.splitters.splice(i, 1);
      recountPlayerPieces(world);
      return { kind: "splitter", item: removed };
    }
  }
  // Check pads
  for (let i = world.pads.length - 1; i >= 0; i--) {
    const p = world.pads[i];
    if (!p.locked && dist(x, y, p.x, p.y) <= p.r + 12) {
      const [removed] = world.pads.splice(i, 1);
      recountPlayerPieces(world);
      return { kind: "pad", item: removed };
    }
  }
  // Check ramps
  for (let i = world.ramps.length - 1; i >= 0; i--) {
    const r = world.ramps[i];
    if (r.locked) continue;
    const cp = closestPointOnSegment(x, y, r.x1, r.y1, r.x2, r.y2);
    if (dist(x, y, cp.x, cp.y) <= hitRadius) {
      const [removed] = world.ramps.splice(i, 1);
      recountPlayerPieces(world);
      return { kind: "ramp", item: removed };
    }
  }
  return null;
}

export function spawnMarble(world, x, y, vx = 0, vy = 0, color = "#38bdf8", splitCooldown = 0) {
  if (world.marbles.length >= world.maxMarbles) {
    return null;
  }
  const m = {
    id: allocId(world, "m"),
    x,
    y,
    vx,
    vy,
    r: MARBLE_RADIUS,
    color,
    age: 0,
    bounces: 0,
    splitCooldown,
    hitCooldowns: Object.create(null),
    trail: [{ x, y }]
  };
  world.marbles.push(m);
  return m;
}

export function resetRunProgress(world, keepPlayerPieces = true) {
  world.marbles = [];
  world.particles = [];
  world.ripples = [];
  world.popups = [];
  world.score = 0;
  world.combo = 0;
  world.maxCombo = 0;
  world.comboTimer = 0;
  world.nextGateOrder = 1;
  world.levelComplete = false;
  world.starsEarned = 0;
  world.totalBounces = 0;
  for (const g of world.gates) {
    g.hit = false;
    g.hitTime = null;
    g.flash = 0;
  }
  for (const em of world.emitters) {
    em.timer = 0.05 + (em.phase || 0) * (60 / world.bpm);
    em.pulse = 0;
  }
  if (!keepPlayerPieces) {
    world.ramps = world.ramps.filter((r) => r.locked);
    world.pads = world.pads.filter((p) => p.locked);
    world.splitters = world.splitters.filter((s) => s.locked);
    recountPlayerPieces(world);
  }
}

function addBurst(world, x, y, color, count = 8) {
  if (world.particles.length > 140) return;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + ((world.tick % 7) * 0.13);
    const speed = 75 + ((i * 37 + world.tick * 13) % 130);
    world.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
      life: 0.42,
      maxLife: 0.42,
      size: 2.2 + (i % 3) * 0.9
    });
  }
}

function addRipple(world, x, y, color, maxRadius = 56) {
  if (world.ripples.length > 36) world.ripples.shift();
  world.ripples.push({ x, y, color, r: 8, maxRadius, life: 0.48, maxLife: 0.48 });
}

function addPopup(world, x, y, text, color = "#fef08a", big = false) {
  if (world.popups.length > 24) world.popups.shift();
  world.popups.push({
    x: clamp(x, 45, world.width - 45),
    y: clamp(y, 28, world.height - 24),
    text,
    color,
    big,
    life: big ? 1.15 : 0.78,
    maxLife: big ? 1.15 : 0.78
  });
}

function awardScore(world, basePoints, x, y, color, labelPrefix = "") {
  world.combo = Math.min(world.combo + 1, 12);
  world.maxCombo = Math.max(world.maxCombo, world.combo);
  world.comboTimer = 2.6;
  const gained = Math.round(basePoints * world.combo);
  world.score += gained;
  const comboTag = world.combo >= 2 ? ` x${world.combo}` : "";
  addPopup(world, x, y - 14, `${labelPrefix}+${gained}${comboTag}`, color, basePoints >= 200);
  return gained;
}

export function computeStars(world) {
  if (!world.levelComplete) return 0;
  let stars = 1;
  if (world.playerPiecesPlaced <= world.budget && world.score >= world.star2Score) {
    stars = 2;
  } else if (world.playerPiecesPlaced <= world.parPieces + 1) {
    stars = 2;
  }
  if (
    world.playerPiecesPlaced <= world.parPieces ||
    (world.playerPiecesPlaced <= world.budget && world.score >= world.star3Score)
  ) {
    stars = 3;
  }
  return stars;
}

/**
 * Step the physics world forward deterministically by dt seconds.
 * Returns an array of musical & gameplay events triggered on this tick.
 */
export function stepWorld(world, dt = FIXED_DT) {
  const safeDt = clamp(dt, 0.001, 0.05);
  world.time += safeDt;
  world.tick += 1;
  const events = [];

  // Decay combo timer
  if (world.comboTimer > 0) {
    world.comboTimer -= safeDt;
    if (world.comboTimer <= 0) {
      world.comboTimer = 0;
      world.combo = 0;
    }
  }

  // Decay visual flashes
  for (const r of world.ramps) if (r.flash > 0) r.flash = Math.max(0, r.flash - safeDt * 3.5);
  for (const p of world.pads) if (p.flash > 0) p.flash = Math.max(0, p.flash - safeDt * 3.8);
  for (const s of world.splitters) if (s.flash > 0) s.flash = Math.max(0, s.flash - safeDt * 3.8);
  for (const g of world.gates) if (g.flash > 0) g.flash = Math.max(0, g.flash - safeDt * 2.5);
  for (const em of world.emitters) if (em.pulse > 0) em.pulse = Math.max(0, em.pulse - safeDt * 3.2);

  // Update emitters
  const beatInterval = 60 / clamp(world.bpm, 40, 220);
  for (const em of world.emitters) {
    em.timer -= safeDt;
    if (em.timer <= 0) {
      em.timer += beatInterval;
      em.pulse = 1;
      const spawned = spawnMarble(world, em.x, em.y + 12, em.vx, em.vy, em.color, 0);
      if (spawned) {
        events.push({ type: "spawn", emitterId: em.id, x: spawned.x, y: spawned.y });
      }
    }
  }

  const newlySpawned = [];

  // Update marbles
  for (let i = world.marbles.length - 1; i >= 0; i--) {
    const m = world.marbles[i];
    m.age += safeDt;
    if (m.splitCooldown > 0) m.splitCooldown = Math.max(0, m.splitCooldown - safeDt);
    for (const key of Object.keys(m.hitCooldowns)) {
      m.hitCooldowns[key] -= safeDt;
      if (m.hitCooldowns[key] <= 0) delete m.hitCooldowns[key];
    }

    // Semi-implicit Euler integration
    m.vy += world.gravity * safeDt;
    const speed = Math.hypot(m.vx, m.vy);
    if (speed > MAX_SPEED) {
      const scale = MAX_SPEED / speed;
      m.vx *= scale;
      m.vy *= scale;
    }
    m.x += m.vx * safeDt;
    m.y += m.vy * safeDt;

    // Soft side walls
    if (m.x - m.r < 8) {
      m.x = 8 + m.r;
      m.vx = Math.abs(m.vx) * 0.78;
    } else if (m.x + m.r > world.width - 8) {
      m.x = world.width - 8 - m.r;
      m.vx = -Math.abs(m.vx) * 0.78;
    }
    if (m.y - m.r < 8) {
      m.y = 8 + m.r;
      m.vy = Math.abs(m.vy) * 0.65;
    }

    // 1. Ramp collisions
    for (const ramp of world.ramps) {
      const cp = closestPointOnSegment(m.x, m.y, ramp.x1, ramp.y1, ramp.x2, ramp.y2);
      const dx = m.x - cp.x;
      const dy = m.y - cp.y;
      const d = Math.hypot(dx, dy);
      const minDist = m.r + 5;
      if (d < minDist && d > 1e-5) {
        const nx = dx / d;
        const ny = dy / d;
        // Push out of ramp
        m.x = cp.x + nx * minDist;
        m.y = cp.y + ny * minDist;

        const vn = m.vx * nx + m.vy * ny;
        if (vn < 0) {
          const bounce = -(1 + ramp.restitution) * vn;
          m.vx += bounce * nx;
          m.vy += bounce * ny;

          // Keep energetic groove on shallow drops
          const postSpeed = Math.hypot(m.vx, m.vy);
          if (postSpeed < 160) {
            m.vx += nx * 90;
            m.vy += ny * 90;
          }

          if (!m.hitCooldowns[ramp.id]) {
            m.hitCooldowns[ramp.id] = 0.08;
            m.bounces += 1;
            world.totalBounces += 1;
            ramp.flash = 1;
            const velocityNorm = clamp(Math.abs(vn) / 480, 0.25, 1);
            world.lastNote = { type: "ramp", noteIndex: ramp.noteIndex, kit: world.kit };
            addBurst(world, cp.x, cp.y, ramp.color, 7);
            addRipple(world, cp.x, cp.y, ramp.color, 44);
            if (world.mode === "game" && !world.levelComplete) {
              awardScore(world, 25, cp.x, cp.y, ramp.color);
            }
            events.push({
              type: "note",
              source: "ramp",
              id: ramp.id,
              noteIndex: ramp.noteIndex,
              velocity: velocityNorm,
              x: cp.x,
              y: cp.y
            });
          }
        }
      }
    }

    // 2. Drum pad collisions
    for (const pad of world.pads) {
      const dx = m.x - pad.x;
      const dy = m.y - pad.y;
      const d = Math.hypot(dx, dy);
      const minDist = m.r + pad.r;
      if (d < minDist && d > 1e-5) {
        const nx = dx / d;
        const ny = dy / d;
        m.x = pad.x + nx * minDist;
        m.y = pad.y + ny * minDist;

        // Outward impulse + slight upward pop so pinball grooves feel super lively
        m.vx = nx * pad.impulse + m.vx * 0.22;
        m.vy = ny * pad.impulse - 75;

        if (!m.hitCooldowns[pad.id]) {
          m.hitCooldowns[pad.id] = 0.1;
          m.bounces += 1;
          world.totalBounces += 1;
          pad.flash = 1;
          world.lastNote = { type: "drum", drumType: pad.drumType, kit: world.kit };
          addBurst(world, pad.x + nx * pad.r, pad.y + ny * pad.r, pad.color, 10);
          addRipple(world, pad.x, pad.y, pad.color, pad.r + 42);
          if (world.mode === "game" && !world.levelComplete) {
            awardScore(world, 40, pad.x, pad.y - pad.r, pad.color);
          }
          events.push({
            type: "drum",
            source: "pad",
            id: pad.id,
            drumType: pad.drumType,
            velocity: 0.9,
            x: pad.x,
            y: pad.y
          });
        }
      }
    }

    // 3. Splitter collisions
    for (const sp of world.splitters) {
      const dx = m.x - sp.x;
      const dy = m.y - sp.y;
      const d = Math.hypot(dx, dy);
      const minDist = m.r + sp.r;
      if (d < minDist && d > 1e-5) {
        const nx = dx / d;
        const ny = dy / d;
        m.x = sp.x + nx * minDist;
        m.y = sp.y + ny * minDist;

        if (m.splitCooldown <= 0 && !m.hitCooldowns[sp.id]) {
          m.splitCooldown = 0.35;
          m.hitCooldowns[sp.id] = 0.25;
          sp.flash = 1;
          world.totalBounces += 1;

          // Original marble goes left-ish, clone goes right-ish in a crisp harmonic V
          m.vx = -sp.spread;
          m.vy = -sp.upBoost;
          m.color = "#e879f9";

          if (world.marbles.length + newlySpawned.length < world.maxMarbles) {
            newlySpawned.push({
              x: sp.x + sp.r * 0.85,
              y: sp.y - 6,
              vx: sp.spread,
              vy: -sp.upBoost,
              color: "#38bdf8",
              splitCooldown: 0.35,
              skipId: sp.id
            });
          }

          world.lastNote = { type: "split", noteIndex: sp.noteIndex, kit: world.kit };
          addBurst(world, sp.x, sp.y, sp.color, 12);
          addRipple(world, sp.x, sp.y, sp.color, 64);
          if (world.mode === "game" && !world.levelComplete) {
            awardScore(world, 60, sp.x, sp.y - sp.r, sp.color, "SPLIT ");
          }
          events.push({
            type: "split",
            source: "splitter",
            id: sp.id,
            noteIndex: sp.noteIndex,
            harmonyIndex: (sp.noteIndex + 4) % 12,
            velocity: 0.95,
            x: sp.x,
            y: sp.y
          });
        } else {
          // Already on cooldown — gentle deflection
          m.vx += nx * 120;
          m.vy += ny * 120;
        }
      }
    }

    // 4. Game Mode numbered chime gates
    if (world.gates.length > 0 && !world.levelComplete) {
      for (const gate of world.gates) {
        if (gate.hit) continue;
        if (dist(m.x, m.y, gate.x, gate.y) <= m.r + gate.r) {
          if (gate.order === world.nextGateOrder) {
            gate.hit = true;
            gate.hitTime = world.time;
            gate.flash = 1;
            world.nextGateOrder += 1;
            addBurst(world, gate.x, gate.y, "#4ade80", 16);
            addRipple(world, gate.x, gate.y, "#4ade80", 78);
            const gained = awardScore(world, 250, gate.x, gate.y - 16, "#4ade80", `GATE ${gate.order} `);
            events.push({
              type: "gate",
              id: gate.id,
              order: gate.order,
              noteIndex: gate.noteIndex,
              gained,
              x: gate.x,
              y: gate.y
            });

            if (world.gates.every((g) => g.hit)) {
              world.levelComplete = true;
              world.starsEarned = computeStars(world);
              addPopup(world, world.width / 2, world.height * 0.38, `LEVEL CLEAR! ${"★".repeat(world.starsEarned)}`, "#fde047", true);
              events.push({
                type: "level_complete",
                levelId: world.levelId,
                score: world.score,
                maxCombo: world.maxCombo,
                stars: world.starsEarned,
                piecesUsed: world.playerPiecesPlaced
              });
            }
          }
        }
      }
    }

    // Append trail point
    m.trail.push({ x: m.x, y: m.y });
    if (m.trail.length > 16) m.trail.shift();

    // Despawn marbles that fall out the bottom or live too long
    if (m.y - m.r > world.height + 40 || m.age > 16) {
      world.marbles.splice(i, 1);
    }
  }

  for (const ns of newlySpawned) {
    const clone = spawnMarble(world, ns.x, ns.y, ns.vx, ns.vy, ns.color, ns.splitCooldown);
    if (clone && ns.skipId) clone.hitCooldowns[ns.skipId] = 0.25;
  }

  // Update VFX particles
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i];
    p.x += p.vx * safeDt;
    p.y += p.vy * safeDt;
    p.vy += 260 * safeDt;
    p.life -= safeDt;
    if (p.life <= 0) world.particles.splice(i, 1);
  }

  // Update beat-pulse ripples
  for (let i = world.ripples.length - 1; i >= 0; i--) {
    const rp = world.ripples[i];
    rp.life -= safeDt;
    const progress = 1 - Math.max(0, rp.life / rp.maxLife);
    rp.r = 10 + (rp.maxRadius - 10) * progress;
    if (rp.life <= 0) world.ripples.splice(i, 1);
  }

  // Update floating score/combo popups
  for (let i = world.popups.length - 1; i >= 0; i--) {
    const pop = world.popups[i];
    pop.y -= 36 * safeDt;
    pop.life -= safeDt;
    if (pop.life <= 0) world.popups.splice(i, 1);
  }

  return events;
}

export function serializeContraption(world) {
  return {
    bpm: world.bpm,
    kit: world.kit,
    emitters: world.emitters.map(({ x, y, vx, vy, phase, color }) => ({ x, y, vx, vy, phase, color })),
    ramps: world.ramps.map(({ x1, y1, x2, y2, restitution, noteIndex, color, locked }) => ({
      x1, y1, x2, y2, restitution, noteIndex, color, locked: Boolean(locked)
    })),
    pads: world.pads.map(({ x, y, r, impulse, drumType, color, locked }) => ({
      x, y, r, impulse, drumType, color, locked: Boolean(locked)
    })),
    splitters: world.splitters.map(({ x, y, r, spread, upBoost, noteIndex, color, locked }) => ({
      x, y, r, spread, upBoost, noteIndex, color, locked: Boolean(locked)
    }))
  };
}

/**
 * Fast deterministic trajectory preview for aiming a tentative piece before placing it.
 * Clones static geometry + tentative piece, simulates 1 marble from each emitter forward ~1.8s,
 * and reports whether the path intercepts the next unhit gate.
 */
export function previewTrajectory(world, tentativePiece = null, durationSec = 1.85) {
  const ghost = createWorld({
    width: world.width,
    height: world.height,
    gravity: world.gravity,
    maxMarbles: 8,
    bpm: world.bpm,
    kit: world.kit,
    mode: "sandbox",
    emitters: [],
    ramps: world.ramps.map((r) => ({ ...r })),
    pads: world.pads.map((p) => ({ ...p })),
    splitters: world.splitters.map((s) => ({ ...s })),
    gates: []
  });

  if (tentativePiece) {
    if (tentativePiece.kind === "ramp") {
      addRamp(ghost, { ...tentativePiece, restitution: 0.88, locked: false });
    } else if (tentativePiece.kind === "pad") {
      addPad(ghost, { ...tentativePiece, locked: false });
    } else if (tentativePiece.kind === "splitter") {
      addSplitter(ghost, { ...tentativePiece, locked: false });
    }
  }

  const nextGate = world.gates.find((g) => !g.hit && g.order === world.nextGateOrder) || null;
  const emitters = world.emitters.slice(0, 2);
  for (const em of emitters) {
    spawnMarble(ghost, em.x, em.y + 12, em.vx, em.vy, em.color);
  }

  const paths = new Map();
  let hitsNextGate = false;
  const ticks = Math.round(durationSec / FIXED_DT);
  for (let t = 0; t < ticks; t++) {
    stepWorld(ghost, FIXED_DT);
    for (const m of ghost.marbles) {
      if (t % 3 === 0) {
        if (!paths.has(m.id)) paths.set(m.id, []);
        paths.get(m.id).push({ x: m.x, y: m.y });
      }
      if (nextGate && dist(m.x, m.y, nextGate.x, nextGate.y) <= m.r + nextGate.r) {
        hitsNextGate = true;
      }
    }
  }

  return {
    paths: Array.from(paths.values()),
    hitsNextGate
  };
}
