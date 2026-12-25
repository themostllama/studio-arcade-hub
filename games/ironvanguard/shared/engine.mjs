// IronVanguard — deterministic Contra-style run-and-gun simulation (isomorphic: Node + browser).
// Zero runtime deps. Fixed 60 Hz timestep. Rules-based stage generation from seeds.

export const TICK_HZ = 60;
export const DT = 1 / 60;
export const VIEW_W = 480;
export const VIEW_H = 270;
export const GROUND_Y = 236;

export const PHYS = {
  gravity: 820,
  jumpVel: -372,
  jumpCut: -120,
  runSpeed: 118,
  maxFall: 420,
  dropTime: 0.22
};

export const WEAPONS = {
  rifle:  { id: "rifle",  label: "RIFLE",  letter: "",  cooldown: 0.17, speed: 340, damage: 1, pellets: 1, spread: 0,    pierce: false, life: 1.4 },
  spread: { id: "spread", label: "SPREAD", letter: "S", cooldown: 0.30, speed: 300, damage: 1, pellets: 5, spread: 0.20, pierce: false, life: 1.1 },
  laser:  { id: "laser",  label: "LASER",  letter: "L", cooldown: 0.26, speed: 520, damage: 2, pellets: 1, spread: 0,    pierce: true,  life: 1.0 },
  rapid:  { id: "rapid",  label: "RAPID",  letter: "R", cooldown: 0.075, speed: 400, damage: 1, pellets: 1, spread: 0,   pierce: false, life: 1.2 }
};
export const POD_CYCLE = ["spread", "laser", "rapid", "spread", "rapid", "laser"];

export const STAGES = [
  { id: 1, key: "jungle",  name: "JUNGLE BRIDGE", code: "STAGE 01", length: 3300, boss: "BRIDGE GATE CORE",   brief: "Rope-and-rivet bridge over the delta. Riflemen in the canopy gaps, bunkers dug into the planks." },
  { id: 2, key: "foundry", name: "STEEL FOUNDRY", code: "STAGE 02", length: 3600, boss: "FOUNDRY SMELTER CORE", brief: "Catwalks stacked over molten channels. Sniper towers on the crane rails." },
  { id: 3, key: "snow",    name: "SNOW BASE",     code: "STAGE 03", length: 3800, boss: "GLACIER SILO CORE",  brief: "Frozen radar outpost. Long sightlines, heavy turrets, ice-slick bridge decks." },
  { id: 4, key: "red",     name: "RED FORTRESS",  code: "STAGE 04", length: 4100, boss: "RED FORTRESS CORE",  brief: "The enemy citadel. Everything they have, then the twin-cannon fortress core." }
];

// ---------------------------------------------------------------- PRNG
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
export function dailySeed(dateStr, salt = "ironvanguard") {
  return hashString(salt + ":" + dateStr);
}
export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}
export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

// ---------------------------------------------------------------- 8-way aim
// Screen coords: +y is down. Returns one of 8 unit directions.
export const DIRS = {
  E:  { x: 1, y: 0, name: "E" },
  NE: { x: Math.SQRT1_2, y: -Math.SQRT1_2, name: "NE" },
  N:  { x: 0, y: -1, name: "N" },
  NW: { x: -Math.SQRT1_2, y: -Math.SQRT1_2, name: "NW" },
  W:  { x: -1, y: 0, name: "W" },
  SW: { x: -Math.SQRT1_2, y: Math.SQRT1_2, name: "SW" },
  S:  { x: 0, y: 1, name: "S" },
  SE: { x: Math.SQRT1_2, y: Math.SQRT1_2, name: "SE" }
};

export function aimDirection(input, facing, grounded, crouching) {
  const hx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (crouching) return hx < 0 || (hx === 0 && facing < 0) ? DIRS.W : DIRS.E;
  if (input.up) {
    if (hx > 0) return DIRS.NE;
    if (hx < 0) return DIRS.NW;
    return DIRS.N;
  }
  if (input.down && !grounded) {
    if (hx > 0) return DIRS.SE;
    if (hx < 0) return DIRS.SW;
    return DIRS.S;
  }
  if (hx > 0) return DIRS.E;
  if (hx < 0) return DIRS.W;
  return facing < 0 ? DIRS.W : DIRS.E;
}

export function spreadVectors(dir, pellets, spread) {
  const base = Math.atan2(dir.y, dir.x);
  const out = [];
  const mid = (pellets - 1) / 2;
  for (let i = 0; i < pellets; i++) {
    const a = base + (i - mid) * spread;
    out.push({ x: Math.cos(a), y: Math.sin(a), angle: a });
  }
  return out;
}

// ---------------------------------------------------------------- Level generation
function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

export function generateLevel({ mode = "campaign", stageId = 1, dateKey = null, wave = 1, seed = "gauntlet" } = {}) {
  let themeStage, length, rng, label, difficulty;
  if (mode === "daily") {
    const dk = dateKey || utcDateKey();
    rng = mulberry32(dailySeed(dk));
    themeStage = STAGES[Math.floor(rng() * 4)];
    length = 3400;
    difficulty = 2;
    label = "DAILY RUN " + dk;
  } else if (mode === "endless") {
    const w = Math.max(1, Math.min(99, Math.floor(wave) || 1));
    rng = mulberry32(hashString("ironvanguard-endless:" + seed + ":" + w));
    themeStage = STAGES[(w - 1) % 4];
    length = 2600 + Math.min(w, 8) * 160;
    difficulty = Math.min(4, 1 + Math.floor((w - 1) / 2));
    label = "GAUNTLET WAVE " + String(w).padStart(2, "0");
    wave = w;
  } else {
    const id = Math.max(1, Math.min(4, Math.floor(stageId) || 1));
    themeStage = STAGES[id - 1];
    rng = mulberry32(hashString("ironvanguard-campaign:" + id));
    length = themeStage.length;
    difficulty = id;
    label = themeStage.code + " · " + themeStage.name;
    stageId = id;
  }

  const bossX = length - 250;
  const arenaStart = length - VIEW_W;
  const solids = [];
  const platforms = [];
  const gaps = [];

  // Ground segments separated by gaps (never inside the boss arena or the spawn zone).
  let cursor = 0;
  let gx = ri(rng, 620, 820);
  while (gx < arenaStart - 260) {
    const gw = ri(rng, 46, 62 + difficulty * 6);
    solids.push({ x: cursor, y: GROUND_Y, w: gx - cursor, h: VIEW_H - GROUND_Y + 40, kind: "ground" });
    gaps.push({ x: gx, w: gw });
    cursor = gx + gw;
    gx = cursor + ri(rng, 380, 560);
  }
  solids.push({ x: cursor, y: GROUND_Y, w: length + 200 - cursor, h: VIEW_H - GROUND_Y + 40, kind: "ground" });

  // Multi-tier steel catwalks: low tier and high tier, staggered.
  let cx = ri(rng, 300, 420);
  let tier = 0;
  const catwalks = [];
  while (cx < arenaStart - 200) {
    const w = ri(rng, 96, 150);
    const y = tier % 2 === 0 ? GROUND_Y - 58 : GROUND_Y - 112;
    const cw = { x: cx, y, w, h: 7, kind: "catwalk", tier: tier % 2 };
    platforms.push(cw);
    catwalks.push(cw);
    cx += w + ri(rng, 70, 150);
    tier++;
  }

  const onGround = (x) => !gaps.some((g) => x > g.x - 20 && x < g.x + g.w + 20);
  const groundSpot = (x) => {
    let t = x;
    for (let k = 0; k < 12 && !onGround(t); k++) t += 24;
    return t;
  };

  const enemies = [];
  let eid = 1;
  const spacing = 250 - difficulty * 22;
  let ex = 520;
  const kinds = ["rifleman", "rifleman", "turret", "rifleman", "sniper", "turret"];
  let ki = 0;
  while (ex < arenaStart - 120) {
    const kind = kinds[(ki + Math.floor(rng() * 2)) % kinds.length];
    ki++;
    if (kind === "sniper") {
      // Sniper tower: a solid pillar with a sniper on top.
      let sx = groundSpot(ex);
      // Keep sniper towers clear of pit edges so a tower jump never carries into a gap.
      const nearGap = (x) => gaps.some((gp) => x + 26 > gp.x - 110 && x < gp.x + gp.w + 110);
      for (let k = 0; k < 10 && nearGap(sx); k++) sx += 30;
      if (onGround(sx) && !nearGap(sx) && sx < arenaStart - 140 && !solids.some((q) => q.kind === "tower" && Math.abs(q.x - sx) < 80)) {
        const h = 52;
        solids.push({ x: sx, y: GROUND_Y - h, w: 26, h, kind: "tower" });
        enemies.push({ id: eid++, type: "sniper", x: sx + 13, y: GROUND_Y - h, hp: 3 });
      }
    } else if (kind === "turret") {
      const tx = groundSpot(ex);
      if (onGround(tx)) enemies.push({ id: eid++, type: "turret", x: tx, y: GROUND_Y, hp: 4 });
    } else {
      const onCat = rng() < 0.35 && catwalks.length;
      if (onCat) {
        const cw = catwalks.reduce((b, c) => (Math.abs(c.x - ex) < Math.abs(b.x - ex) ? c : b), catwalks[0]);
        enemies.push({ id: eid++, type: "rifleman", x: cw.x + cw.w / 2, y: cw.y, hp: 1, patrol: [cw.x + 8, cw.x + cw.w - 8] });
      } else {
        const rx = groundSpot(ex);
        enemies.push({ id: eid++, type: "rifleman", x: rx, y: GROUND_Y, hp: 1, patrol: [Math.max(40, rx - 70), rx + 70] });
      }
    }
    ex += spacing + ri(rng, -30, 50);
  }

  const pods = [];
  let px = 700;
  let pi = Math.floor(rng() * POD_CYCLE.length);
  while (px < arenaStart - 200) {
    pods.push({ id: pods.length + 1, x: px, y: 92 + ri(rng, -14, 18), weapon: POD_CYCLE[pi % POD_CYCLE.length] });
    pi++;
    px += ri(rng, 760, 980);
  }

  const checkpoints = [];
  for (let c = 900; c < arenaStart - 200; c += 900) checkpoints.push(groundSpot(c));

  return {
    mode, stageId: mode === "campaign" ? stageId : null, dateKey: mode === "daily" ? (dateKey || utcDateKey()) : null,
    wave: mode === "endless" ? wave : null,
    theme: themeStage.key, themeName: themeStage.name, label, difficulty,
    length, bossX, arenaStart, bossName: themeStage.boss,
    solids, platforms, gaps, enemies, pods, checkpoints,
    bossHp: { cannon: 10 + difficulty * 3, core: 26 + difficulty * 6 }
  };
}

// ---------------------------------------------------------------- Game state
let nextUid = 1;
const uid = () => nextUid++;

export function createGame(level, opts = {}) {
  const g = {
    level,
    tick: 0,
    time: 0,
    status: "playing", // playing | clear | gameover
    score: 0,
    kills: 0,
    shots: 0,
    hits: 0,
    lives: opts.lives ?? 3,
    podsTaken: 0,
    deaths: 0,
    checkpoint: 40,
    camX: 0,
    shake: 0,
    events: [],
    player: null,
    bullets: [],
    ebullets: [],
    enemies: [],
    pods: [],
    capsules: [],
    particles: [],
    pickupsText: [],
    boss: null,
    bossActive: false,
    arenaLocked: false,
    clearTimer: 0,
    respawnTimer: 0,
    input: emptyInput()
  };
  g.enemies = level.enemies.map((e) => ({
    ...e, uid: uid(), alive: true, dir: -1, fireCd: 0.8 + (e.id % 5) * 0.3, anim: 0, flash: 0,
    pop: e.type === "turret" ? 0 : 1, home: e.x, vx: e.type === "rifleman" ? -28 : 0
  }));
  g.pods = level.pods.map((p) => ({ ...p, alive: true, baseY: p.y, active: false, t: 0 }));
  spawnPlayer(g, 40);
  return g;
}

export function emptyInput() {
  return { left: false, right: false, up: false, down: false, jump: false, fire: false };
}

function spawnPlayer(g, x) {
  g.player = {
    x, y: GROUND_Y, vx: 0, vy: 0, w: 14, h: 30, facing: 1,
    grounded: true, crouching: false, onCatwalk: null, dropTimer: 0,
    aim: DIRS.E, weapon: "rifle", fireCd: 0, alive: true, invuln: 1.6,
    jumpHeld: false, anim: 0, muzzle: 0, platform: null
  };
}

function emit(g, type, data = {}) { g.events.push({ type, ...data }); }

function burst(g, x, y, color, n = 10, spd = 120) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (g.tick % 7) * 0.3;
    const s = spd * (0.4 + ((i * 37) % 10) / 12);
    g.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 0.45 + (i % 3) * 0.1, max: 0.7, color, size: 2 + (i % 2) });
  }
}

function playerBox(p) {
  const h = p.crouching ? 17 : p.h;
  return { x: p.x - p.w / 2, y: p.y - h, w: p.w, h };
}

function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function solidAt(level, x, y) {
  for (const s of level.solids) if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s;
  return null;
}

// Ground/platform support under feet. Returns { y, plat } or null.
function supportBelow(g, p, prevFeet, newFeet) {
  const lvl = g.level;
  let best = null;
  for (const s of lvl.solids) {
    if (p.x + p.w / 2 > s.x && p.x - p.w / 2 < s.x + s.w) {
      if (prevFeet <= s.y + 0.01 && newFeet >= s.y) {
        if (!best || s.y < best.y) best = { y: s.y, plat: null };
      }
    }
  }
  if (p.dropTimer <= 0) {
    for (const c of lvl.platforms) {
      if (p.x + p.w / 2 - 2 > c.x && p.x - p.w / 2 + 2 < c.x + c.w) {
        if (prevFeet <= c.y + 0.01 && newFeet >= c.y) {
          if (!best || c.y < best.y) best = { y: c.y, plat: c };
        }
      }
    }
  }
  return best;
}

function killPlayer(g) {
  const p = g.player;
  if (!p.alive || p.invuln > 0) return;
  p.alive = false;
  g.lives--;
  g.deaths++;
  burst(g, p.x, p.y - 14, "#2997ff", 18, 160);
  burst(g, p.x, p.y - 14, "#ff5a1f", 10, 120);
  emit(g, "death");
  g.shake = 8;
  if (g.lives < 0) {
    g.status = "gameover";
    emit(g, "gameover");
  } else {
    g.respawnTimer = 1.1;
  }
}

function respawn(g) {
  const x = g.arenaLocked ? g.level.arenaStart + 40 : g.checkpoint;
  spawnPlayer(g, x);
  g.ebullets = [];
}

function firePlayer(g) {
  const p = g.player;
  const w = WEAPONS[p.weapon] || WEAPONS.rifle;
  const dir = p.aim;
  const box = playerBox(p);
  const ox = p.x + dir.x * 16;
  const oy = (p.crouching ? p.y - 10 : box.y + 11) + dir.y * 14;
  const vecs = spreadVectors(dir, w.pellets, w.spread);
  for (const v of vecs) {
    g.bullets.push({ x: ox, y: oy, vx: v.x * w.speed, vy: v.y * w.speed, weapon: w.id, damage: w.damage, pierce: w.pierce, life: w.life, hit: new Set(), angle: v.angle });
  }
  g.shots++;
  p.fireCd = w.cooldown;
  p.muzzle = 0.06;
  emit(g, "shoot", { weapon: w.id });
}

function damageEnemy(g, e, dmg) {
  e.hp -= dmg;
  e.flash = 0.08;
  g.hits++;
  if (e.hp <= 0 && e.alive) {
    e.alive = false;
    g.kills++;
    const pts = e.type === "rifleman" ? 100 : e.type === "turret" ? 300 : 500;
    g.score += pts;
    burst(g, e.x, e.y - 12, "#ff2e4c", 14, 150);
    burst(g, e.x, e.y - 12, "#f5b841", 8, 110);
    emit(g, "explode", { big: e.type !== "rifleman" });
  } else emit(g, "hit");
}

function spawnBoss(g) {
  const lvl = g.level;
  const bx = lvl.bossX;
  g.boss = {
    x: bx, y: GROUND_Y, active: true, phase: 1, t: 0,
    cannons: [
      { id: "top", x: bx - 34, y: GROUND_Y - 104, hp: lvl.bossHp.cannon, max: lvl.bossHp.cannon, alive: true, cd: 1.4, flash: 0 },
      { id: "bottom", x: bx - 40, y: GROUND_Y - 40, hp: lvl.bossHp.cannon, max: lvl.bossHp.cannon, alive: true, cd: 2.2, flash: 0 }
    ],
    core: { x: bx - 22, y: GROUND_Y - 74, hp: lvl.bossHp.core, max: lvl.bossHp.core, alive: true, exposed: false, flash: 0 },
    defeated: false, explodeT: 0
  };
  emit(g, "bossAlarm");
}

function damageBossPart(g, part, dmg, isCore) {
  part.hp -= dmg;
  part.flash = 0.08;
  g.hits++;
  if (part.hp <= 0 && part.alive) {
    part.alive = false;
    if (isCore) {
      g.boss.defeated = true;
      g.boss.explodeT = 2.2;
      g.score += 5000;
      g.kills++;
      g.shake = 14;
      emit(g, "bossDown");
    } else {
      g.score += 1000;
      g.kills++;
      g.shake = 7;
      burst(g, part.x, part.y, "#ff5a1f", 22, 190);
      emit(g, "explode", { big: true });
      if (g.boss.cannons.every((c) => !c.alive)) {
        g.boss.phase = 2;
        g.boss.core.exposed = true;
        emit(g, "coreExposed");
      }
    }
  } else emit(g, "hit");
}

function bossBoxes(b) {
  const out = [];
  for (const c of b.cannons) if (c.alive) out.push({ box: { x: c.x - 16, y: c.y - 11, w: 30, h: 22 }, part: c, core: false });
  out.push({ box: { x: b.x - 6, y: GROUND_Y - 150, w: 60, h: 150 }, part: null, core: false, wall: true });
  if (b.core.alive && b.core.exposed) out.push({ box: { x: b.core.x - 13, y: b.core.y - 13, w: 26, h: 26 }, part: b.core, core: true });
  else out.push({ box: { x: b.core.x - 13, y: b.core.y - 13, w: 26, h: 26 }, part: null, core: false, shield: true });
  return out;
}

function enemyBox(e) {
  if (e.type === "rifleman") return { x: e.x - 7, y: e.y - 28, w: 14, h: 28 };
  if (e.type === "turret") return { x: e.x - 13, y: e.y - 8 - 14 * e.pop, w: 26, h: 8 + 14 * e.pop };
  return { x: e.x - 7, y: e.y - 26, w: 14, h: 26 };
}

function pointInBox(x, y, b) { return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }

// ---------------------------------------------------------------- Step
export function step(g, input = emptyInput()) {
  if (g.status !== "playing") {
    // allow particles to settle
    updateParticles(g);
    return g;
  }
  const p = g.player;
  g.input = input;
  g.tick++;
  g.time += DT;
  const lvl = g.level;

  if (!p.alive) {
    if (g.respawnTimer > 0) {
      g.respawnTimer -= DT;
      if (g.respawnTimer <= 0) respawn(g);
    }
    updateEnemies(g);
    updateEnemyBullets(g);
    updateParticles(g);
    return g;
  }

  // ---- player horizontal
  const hx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (hx !== 0) p.facing = hx;
  const wasGrounded = p.grounded;
  p.crouching = !!(input.down && p.grounded);
  p.vx = p.crouching ? 0 : hx * PHYS.runSpeed;

  // ---- drop-through: down + jump while standing on a catwalk
  const jumpPressed = input.jump && !p.jumpHeld;
  p.jumpHeld = !!input.jump;
  if (p.dropTimer > 0) p.dropTimer -= DT;
  if (jumpPressed && p.grounded && p.onCatwalk && input.down) {
    p.dropTimer = PHYS.dropTime;
    p.grounded = false;
    p.onCatwalk = null;
    p.vy = 40;
    p.y += 2;
    emit(g, "drop");
  } else if (jumpPressed && p.grounded && !p.crouching) {
    p.vy = PHYS.jumpVel;
    p.grounded = false;
    p.onCatwalk = null;
    emit(g, "jump");
  } else if (jumpPressed && p.grounded && p.crouching && !p.onCatwalk) {
    // crouched on solid ground: jump press does nothing (stay low)
  }
  if (!input.jump && p.vy < PHYS.jumpCut && !p.grounded) p.vy = PHYS.jumpCut;

  // ---- integrate
  let nx = p.x + p.vx * DT;
  const minX = Math.max(10, g.camX + 10);
  const maxX = g.arenaLocked ? lvl.length - 70 : lvl.length - 10;
  nx = Math.max(minX, Math.min(maxX, nx));
  // tower walls block horizontally
  const box = playerBox(p);
  for (const s of lvl.solids) {
    if (s.kind !== "tower") continue;
    const pb = { x: nx - p.w / 2, y: box.y, w: p.w, h: box.h };
    if (overlap(pb, s)) {
      if (p.x <= s.x) nx = s.x - p.w / 2;
      else if (p.x >= s.x + s.w) nx = s.x + s.w + p.w / 2;
    }
  }
  if (g.boss && !g.boss.defeated && nx > g.boss.x - 12) nx = g.boss.x - 12;
  p.x = nx;

  const prevFeet = p.y;
  if (!p.grounded) {
    p.vy = Math.min(PHYS.maxFall, p.vy + PHYS.gravity * DT);
  }
  let ny = p.y + p.vy * DT;
  if (p.vy >= 0) {
    const sup = supportBelow(g, p, prevFeet, ny);
    if (sup) {
      ny = sup.y;
      p.vy = 0;
      if (!p.grounded && !wasGrounded) emit(g, "land");
      p.grounded = true;
      p.onCatwalk = sup.plat;
    } else {
      p.grounded = false;
      p.onCatwalk = null;
    }
  } else {
    p.grounded = false;
  }
  // walked off an edge
  if (p.grounded && p.vy === 0) {
    const sup = supportBelow(g, p, p.y, p.y + 1.5);
    if (!sup) { p.grounded = false; p.onCatwalk = null; }
    else p.onCatwalk = sup.plat;
  }
  p.y = ny;
  if (p.y > VIEW_H + 40) {
    p.invuln = 0;
    killPlayer(g);
    updateParticles(g);
    return g;
  }
  if (p.invuln > 0) p.invuln -= DT;
  p.anim += Math.abs(p.vx) * DT * 0.12;
  if (p.muzzle > 0) p.muzzle -= DT;

  p.aim = aimDirection(input, p.facing, p.grounded, p.crouching);

  // ---- fire
  if (p.fireCd > 0) p.fireCd -= DT;
  if (input.fire && p.fireCd <= 0) firePlayer(g);

  // ---- checkpoints
  if (!g.arenaLocked) for (const c of lvl.checkpoints) if (p.x >= c && c > g.checkpoint) g.checkpoint = c;

  // ---- camera & boss trigger
  if (!g.arenaLocked && p.x >= lvl.arenaStart + 150) {
    g.arenaLocked = true;
    g.camX = lvl.arenaStart;
    spawnBoss(g);
    g.bossActive = true;
  }
  if (!g.arenaLocked) {
    const target = Math.max(0, Math.min(lvl.length - VIEW_W, p.x - 150));
    g.camX += (target - g.camX) * 0.25;
    if (g.camX < 0) g.camX = 0;
  }

  updateBullets(g);
  updatePods(g);
  updateEnemies(g);
  updateBoss(g);
  updateEnemyBullets(g);
  updateCapsules(g);
  updateParticles(g);

  // contact damage
  if (p.alive && p.invuln <= 0) {
    const pb = playerBox(p);
    for (const e of g.enemies) {
      if (!e.alive) continue;
      if (e.type === "turret" && e.pop < 0.6) continue;
      if (overlap(pb, enemyBox(e))) { killPlayer(g); break; }
    }
  }

  if (g.boss && g.boss.defeated) {
    g.boss.explodeT -= DT;
    if (g.tick % 7 === 0) {
      const ex = g.boss.x - 30 + ((g.tick * 13) % 60);
      const ey = GROUND_Y - 20 - ((g.tick * 29) % 120);
      burst(g, ex, ey, g.tick % 2 ? "#ff5a1f" : "#f5b841", 12, 170);
      emit(g, "explode", { big: true });
    }
    if (g.boss.explodeT <= 0) {
      g.status = "clear";
      const bonus = 1000 * Math.max(0, g.lives) + Math.max(0, Math.round(3000 - g.time * 10));
      g.score += bonus;
      emit(g, "clear");
    }
  }
  if (g.shake > 0) g.shake = Math.max(0, g.shake - DT * 30);
  return g;
}

function updateBullets(g) {
  const lvl = g.level;
  for (const b of g.bullets) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.life -= DT;
    if (b.life <= 0) continue;
    if (b.x < g.camX - 20 || b.x > g.camX + VIEW_W + 20 || b.y < -20 || b.y > VIEW_H + 20) { b.life = 0; continue; }
    const s = solidAt(lvl, b.x, b.y);
    if (s && (s.kind === "tower" || (s.kind === "ground" && b.vy > 0))) { b.life = 0; burst(g, b.x, b.y, "#f5b841", 3, 50); continue; }
    for (const e of g.enemies) {
      if (!e.alive || b.hit.has(e.uid)) continue;
      if (e.type === "turret" && e.pop < 0.5) continue;
      if (pointInBox(b.x, b.y, enemyBox(e))) {
        b.hit.add(e.uid);
        damageEnemy(g, e, b.damage);
        if (!b.pierce) { b.life = 0; break; }
      }
    }
    if (b.life <= 0) continue;
    for (const pod of g.pods) {
      if (!pod.alive || !pod.active) continue;
      if (Math.abs(b.x - pod.x) < 15 && Math.abs(b.y - pod.y) < 11) {
        pod.alive = false;
        g.score += 50;
        g.capsules.push({ x: pod.x, y: pod.y, vy: -60, weapon: pod.weapon, landed: false, life: 12 });
        burst(g, pod.x, pod.y, "#f5b841", 12, 120);
        emit(g, "podBreak");
        if (!b.pierce) b.life = 0;
        break;
      }
    }
    if (b.life <= 0) continue;
    if (g.boss && !g.boss.defeated) {
      for (const part of bossBoxes(g.boss)) {
        if (!pointInBox(b.x, b.y, part.box)) continue;
        if (part.part) {
          const key = part.part;
          if (!b.hit.has(key)) {
            b.hit.add(key);
            damageBossPart(g, part.part, b.damage, part.core);
          }
          if (!b.pierce || part.core) b.life = 0;
        } else {
          if (part.shield) emit(g, "shield");
          b.life = 0;
          burst(g, b.x, b.y, "#8fa3b0", 3, 60);
        }
        break;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => b.life > 0);
}

function updatePods(g) {
  for (const pod of g.pods) {
    if (!pod.alive) continue;
    if (!pod.active && pod.x < g.camX + VIEW_W + 30 && pod.x > g.camX - 60) pod.active = true;
    if (!pod.active) continue;
    pod.t += DT;
    pod.x -= 62 * DT;
    pod.y = pod.baseY + Math.sin(pod.t * 3.2) * 16;
    if (pod.x < g.camX - 50) pod.alive = false;
  }
}

function updateCapsules(g) {
  const p = g.player;
  for (const c of g.capsules) {
    c.life -= DT;
    if (!c.landed) {
      c.vy += 500 * DT;
      c.y += c.vy * DT;
      let floor = null;
      for (const s of g.level.solids) if (s.kind !== "tower" && c.x >= s.x && c.x <= s.x + s.w) floor = GROUND_Y;
      for (const cw of g.level.platforms) if (c.x >= cw.x && c.x <= cw.x + cw.w && c.y <= cw.y && cw.y < (floor ?? 1e9) && c.y > cw.y - 60) floor = Math.min(floor ?? 1e9, cw.y);
      if (floor != null && c.y >= floor - 6) { c.y = floor - 6; c.landed = true; }
      if (c.y > VIEW_H + 30) c.life = 0;
    }
    if (p.alive && c.life > 0) {
      const pb = playerBox(p);
      if (overlap(pb, { x: c.x - 8, y: c.y - 8, w: 16, h: 16 })) {
        p.weapon = c.weapon;
        g.podsTaken++;
        g.score += 200;
        c.life = 0;
        g.pickupsText.push({ x: p.x, y: p.y - 40, text: WEAPONS[c.weapon].letter + " " + WEAPONS[c.weapon].label, life: 1.2 });
        emit(g, "pickup", { weapon: c.weapon });
      }
    }
  }
  g.capsules = g.capsules.filter((c) => c.life > 0);
}

function addEnemyBullet(g, x, y, tx, ty, speed, kind = "orb") {
  const a = Math.atan2(ty - y, tx - x);
  g.ebullets.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, kind, life: 4 });
  emit(g, "eshot");
}

function updateEnemies(g) {
  const p = g.player;
  for (const e of g.enemies) {
    if (!e.alive) continue;
    if (e.flash > 0) e.flash -= DT;
    const onScreen = e.x > g.camX - 40 && e.x < g.camX + VIEW_W + 60;
    if (!onScreen) continue;
    e.anim += DT;
    const dx = p.x - e.x;
    if (e.type === "rifleman") {
      e.dir = dx < 0 ? -1 : 1;
      if (Math.abs(dx) > 70) {
        let nx = e.x + e.dir * 30 * DT;
        if (e.patrol) nx = Math.max(e.patrol[0], Math.min(e.patrol[1], nx));
        // don't walk into gaps
        const overGround = g.level.solids.some((s) => s.kind === "ground" && nx >= s.x && nx <= s.x + s.w) ;
        const onCat = g.level.platforms.some((c) => nx >= c.x && nx <= c.x + c.w && Math.abs(c.y - e.y) < 1);
        if (Math.abs(e.y - GROUND_Y) < 1 ? overGround : onCat) e.x = nx;
      }
      e.fireCd -= DT;
      if (e.fireCd <= 0 && p.alive && Math.abs(dx) < 300) {
        e.fireCd = 1.9 - g.level.difficulty * 0.15;
        addEnemyBullet(g, e.x + e.dir * 10, e.y - 19, p.x, p.y - (p.crouching ? 8 : 16), 120 + g.level.difficulty * 8);
      }
    } else if (e.type === "turret") {
      const near = Math.abs(dx) < 280;
      e.pop += ((near ? 1 : 0) - e.pop) * Math.min(1, DT * 4);
      e.fireCd -= DT;
      if (e.pop > 0.9 && e.fireCd <= 0 && p.alive) {
        e.fireCd = 2.1 - g.level.difficulty * 0.15;
        addEnemyBullet(g, e.x, e.y - 20, p.x, p.y - 14, 110 + g.level.difficulty * 8);
      }
    } else if (e.type === "sniper") {
      e.fireCd -= DT;
      if (e.fireCd <= 0 && p.alive && Math.abs(dx) < 380) {
        e.fireCd = 2.4 - g.level.difficulty * 0.12;
        addEnemyBullet(g, e.x, e.y - 18, p.x, p.y - 16, 150 + g.level.difficulty * 10, "snipe");
      }
    }
  }
}

function updateBoss(g) {
  const b = g.boss;
  if (!b || b.defeated) return;
  b.t += DT;
  const p = g.player;
  for (const c of b.cannons) {
    if (c.flash > 0) c.flash -= DT;
    if (!c.alive) continue;
    c.cd -= DT;
    if (c.cd <= 0 && p.alive) {
      c.cd = (c.id === "top" ? 1.7 : 2.3) - g.level.difficulty * 0.1;
      if (c.id === "top") {
        addEnemyBullet(g, c.x - 16, c.y, p.x, p.y - 16, 130 + g.level.difficulty * 8, "shell");
      } else {
        // bottom cannon lobs 3-way spread
        for (const off of [-26, 0, 26]) addEnemyBullet(g, c.x - 16, c.y, p.x, p.y - 16 + off, 120 + g.level.difficulty * 6, "shell");
      }
    }
  }
  if (b.core.flash > 0) b.core.flash -= DT;
  if (b.core.exposed && b.core.alive) {
    b.coreCd = (b.coreCd ?? 1.2) - DT;
    if (b.coreCd <= 0 && p.alive) {
      b.coreCd = 1.5;
      for (const off of [-40, 0, 40]) addEnemyBullet(g, b.core.x - 12, b.core.y, p.x - 30, p.y - 16 + off, 140, "core");
    }
  }
}

function updateEnemyBullets(g) {
  const p = g.player;
  for (const b of g.ebullets) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.life -= DT;
    if (b.x < g.camX - 30 || b.x > g.camX + VIEW_W + 30 || b.y > VIEW_H + 20 || b.y < -30) b.life = 0;
    const s = solidAt(g.level, b.x, b.y);
    if (s && s.kind === "tower") b.life = 0;
    if (b.life > 0 && p.alive && p.invuln <= 0) {
      const pb = playerBox(p);
      if (pointInBox(b.x, b.y, { x: pb.x + 2, y: pb.y + 2, w: pb.w - 4, h: pb.h - 3 })) {
        b.life = 0;
        killPlayer(g);
      }
    }
  }
  g.ebullets = g.ebullets.filter((b) => b.life > 0);
}

function updateParticles(g) {
  for (const q of g.particles) {
    q.x += q.vx * DT;
    q.y += q.vy * DT;
    q.vy += 300 * DT;
    q.life -= DT;
  }
  g.particles = g.particles.filter((q) => q.life > 0);
  for (const t of g.pickupsText) { t.life -= DT; t.y -= 18 * DT; }
  g.pickupsText = g.pickupsText.filter((t) => t.life > 0);
}

export function drainEvents(g) {
  const e = g.events;
  g.events = [];
  return e;
}

// ---------------------------------------------------------------- Scoring helpers
export function starsFor(g) {
  if (g.status !== "clear") return 0;
  if (g.deaths === 0) return 3;
  if (g.deaths <= 2) return 2;
  return 1;
}

export function combatCard(g, { dateKey = null, mode = "campaign" } = {}) {
  const title = mode === "daily" ? "IRONVANGUARD DAILY " + (dateKey || "") : mode === "endless" ? "IRONVANGUARD " + g.level.label : "IRONVANGUARD " + g.level.label;
  const acc = g.shots ? Math.round((g.hits / g.shots) * 100) : 0;
  const cells = [];
  const marks = Math.min(10, Math.round((g.kills / Math.max(1, g.level.enemies.length + 3)) * 10));
  for (let i = 0; i < 10; i++) cells.push(i < marks ? "▰" : "▱");
  const lines = [
    title.trim(),
    (g.status === "clear" ? "CORE DESTROYED" : g.status === "gameover" ? "OVERRUN" : "IN PROGRESS") + " · SCORE " + g.score,
    "KILLS " + g.kills + " · ACC " + acc + "% · PODS " + g.podsTaken + " · " + Math.round(g.time) + "s",
    cells.join("")
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------- Bot (verification / solvability)
// Rules-based auto-commando: advances, jumps gaps & towers, climbs catwalks for riflemen,
// aims in 8 directions at threats, dodges by jumping. Deterministic.
export function botInput(g) {
  const p = g.player;
  const inp = emptyInput();
  if (!p.alive || g.status !== "playing") return inp;
  const lvl = g.level;
  inp.fire = true;

  // threat selection
  let target = null;
  let bestD = 1e9;
  const consider = (x, y, pri = 0) => {
    const d = Math.hypot(x - p.x, y - (p.y - 16)) + pri;
    if (x < g.camX - 10 || x > g.camX + VIEW_W + 10) return;
    if (d < bestD) { bestD = d; target = { x, y }; }
  };
  for (const pod of g.pods) if (pod.alive && pod.active && pod.x > p.x - 40) consider(pod.x, pod.y, -60);
  for (const e of g.enemies) {
    if (!e.alive) continue;
    if (e.type === "turret" && e.pop < 0.5) continue;
    consider(e.x, e.y - 16, 0);
  }
  if (g.boss && !g.boss.defeated) {
    const c = g.boss.cannons.find((c) => c.alive);
    if (c) consider(c.x, c.y, -500);
    else if (g.boss.core.exposed) consider(g.boss.core.x, g.boss.core.y, -500);
  }

  // movement
  let moveRight = true;
  if (g.arenaLocked && g.boss && !g.boss.defeated) {
    const hold = lvl.arenaStart + 120;
    if (p.x > hold + 30) moveRight = false, (inp.left = true);
    else if (p.x < hold - 20) inp.right = true;
  } else {
    inp.right = true;
  }

  // capsule chase
  const cap = g.capsules.find((c) => Math.abs(c.x - p.x) < 90);
  if (cap && !g.arenaLocked) {
    if (cap.x > p.x + 4) inp.right = true;
  }

  // jump over gaps / towers; dodge low bullets with a timed hop
  const dir = inp.left ? -1 : 1;
  const solidGround = (x) => lvl.solids.some((q) => q.kind === "ground" && x >= q.x && x <= q.x + q.w);
  let gapAhead = false;
  if (p.grounded && Math.abs(p.y - GROUND_Y) < 1) {
    for (let d = 6; d <= 24; d += 3) if (!solidGround(p.x + dir * d)) { gapAhead = true; break; }
  }
  const towerAhead = lvl.solids.some((q) => q.kind === "tower" && p.y > q.y + 4 && ((dir > 0 && q.x - (p.x + p.w / 2) < 16 && q.x + q.w > p.x) || (dir < 0 && (p.x - p.w / 2) - (q.x + q.w) < 16 && q.x < p.x)));
  // standing on a tower with a gap right after it
  let towerEdge = false;
  if (p.grounded && p.y < GROUND_Y - 10) {
    for (let d = 4; d <= 18; d += 3) if (!solidGround(p.x + dir * d) && !lvl.solids.some((q) => q.kind === "tower" && p.x + dir * d >= q.x && p.x + dir * d <= q.x + q.w)) { towerEdge = true; break; }
  }
  let bulletThreat = false;
  for (const b of g.ebullets) {
    const closing = (b.vx < 0 && b.x > p.x) || (b.vx > 0 && b.x < p.x);
    if (closing && Math.abs(b.x - p.x) < 64 && b.y > p.y - 30 && b.y < p.y - 2) bulletThreat = true;
  }
  const jumpNow = p.grounded && (gapAhead || towerAhead || towerEdge || bulletThreat);
  if (p.grounded) g._botHold = jumpNow ? 26 : 0;
  else if (g._botHold > 0) g._botHold--;
  inp.jump = jumpNow || (!p.grounded && g._botHold > 0);

  // aim: choose the 8-way direction closest to the target
  if (target) {
    const ox = p.x, oy = p.crouching ? p.y - 10 : p.y - 19;
    const ang = Math.atan2(target.y - oy, target.x - ox);
    const deg = (ang * 180) / Math.PI;
    const sector = Math.round(deg / 45); // -4..4
    const s = ((sector % 8) + 8) % 8;
    // s: 0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE
    const map = {
      0: {}, 1: { down: true, right: true }, 2: { down: true }, 3: { down: true, left: true },
      4: {}, 5: { up: true, left: true }, 6: { up: true }, 7: { up: true, right: true }
    };
    if (s === 4) { if (!inp.right) inp.left = true; }
    const m = map[s];
    if (m.up) inp.up = true;
    if (m.down && !p.grounded) inp.down = true;
    if (m.left && !inp.right) { inp.left = true; }
    if (m.right && !inp.left) { inp.right = true; }
    // Target behind: keep advancing (never retreat into pits); the threat gets shot once passed or ignored.
  }
  // don't drop through accidentally
  if (inp.down && p.grounded) inp.down = false;
  return inp;
}

export function simulateBot(level, { maxTicks = 60 * 240, lives = 30 } = {}) {
  const g = createGame(level, { lives });
  let ticks = 0;
  while (g.status === "playing" && ticks < maxTicks) {
    step(g, botInput(g));
    ticks++;
  }
  return { status: g.status, ticks, time: g.time, score: g.score, kills: g.kills, deaths: g.deaths, podsTaken: g.podsTaken, bossPhase: g.boss ? g.boss.phase : 0, stars: starsFor(g), state: g };
}

export function checksumState(g) {
  const p = g.player;
  const s = [g.tick, Math.round(p.x * 10), Math.round(p.y * 10), g.score, g.kills, g.lives, p.weapon, g.status, g.bullets.length, g.ebullets.length].join("|");
  return hashString(s).toString(16);
}
