// ApexValkyrie — deterministic fixed-tick combat simulation (isomorphic: browser + Node replay).
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const ARENA = { w: 1600, h: 900, pad: 40 };
export const MAX_TICKS = 60 * 60 * 12;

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

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const PERKS = {
  pierce: { id: "pierce", name: "PIERCING RAIL", desc: "Rail bursts punch through every hull in line." },
  parry: { id: "parry", name: "WIDER PARRY ARC", desc: "Kinetic parry covers a 230° arc and lasts longer." },
  twin: { id: "twin", name: "TWIN DASH", desc: "Second dash charge; dash-slash hits harder." }
};
export const PERK_IDS = ["pierce", "parry", "twin"];

const SECTOR_NAMES = [
  ["01", "HANGAR BREACH", "Swarm drones flood the launch bay. Learn the dash-slash."],
  ["02", "RAIL GANTRY", "Rail snipers paint you with targeting lasers. Parry the shot back."],
  ["03", "FOUNDRY FLOOR", "Shielded heavy mechs shrug off frontal fire. Reflect into their plating."],
  ["04", "COOLANT SPINE", "Mixed squads and turret nests. Keep the combo alive."],
  ["05", "REACTOR RING", "Heavies escort sniper lines. Dash through the crossfire."],
  ["06", "VALKYRIE PRIME", "The sector command mech. Every parry counts."]
];

function sectorWaves(id) {
  const waves = [];
  const n = 2 + (id >= 4 ? 1 : 0);
  for (let w = 0; w < n; w++) {
    const spawns = [];
    spawns.push({ type: "drone", count: 3 + id + w });
    if (id >= 2 || w >= 1) spawns.push({ type: "sniper", count: Math.min(3, 1 + Math.floor((id + w) / 3)) });
    if (id >= 3 && w >= 1) spawns.push({ type: "heavy", count: 1 + (id >= 5 ? 1 : 0) });
    if (id >= 4 && w === n - 1) spawns.push({ type: "turret", count: 2 });
    waves.push({ label: "WAVE " + (w + 1), spawns });
  }
  waves.push({ label: "SECTOR BOSS", boss: true, spawns: [{ type: "boss", count: 1 }, ...(id >= 3 ? [{ type: "drone", count: 2 + Math.floor(id / 2) }] : [])] });
  return waves;
}

export const CAMPAIGN = SECTOR_NAMES.map(([num, name, brief], i) => ({
  id: i + 1,
  num,
  name,
  brief,
  par: 70 + i * 14,
  seed: hashString("apexvalkyrie:sector:" + (i + 1)),
  waves: sectorWaves(i + 1),
  bossHp: 360 + i * 110
}));

export function getCampaignArena(id) {
  const s = CAMPAIGN.find((c) => c.id === Number(id));
  if (!s) return null;
  return { mode: "campaign", key: "campaign:" + s.id, id: s.id, name: s.num + " " + s.name, brief: s.brief, par: s.par, seed: s.seed, waves: s.waves, bossHp: s.bossHp, difficulty: s.id };
}

export function getDailyArena(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const seed = hashString("apexvalkyrie:daily:" + date);
  const rng = mulberry32(seed);
  const tier = 2 + Math.floor(rng() * 3);
  const waves = [];
  for (let w = 0; w < 3; w++) {
    const spawns = [{ type: "drone", count: 3 + Math.floor(rng() * 4) + w }];
    if (rng() < 0.85) spawns.push({ type: "sniper", count: 1 + Math.floor(rng() * 2) });
    if (w >= 1 && rng() < 0.7) spawns.push({ type: "heavy", count: 1 });
    if (w === 2 && rng() < 0.5) spawns.push({ type: "turret", count: 1 + Math.floor(rng() * 2) });
    waves.push({ label: "WAVE " + (w + 1), spawns });
  }
  waves.push({ label: "DAILY BOSS", boss: true, spawns: [{ type: "boss", count: 1 }, { type: "drone", count: 3 }] });
  return { mode: "daily", key: "daily:" + date, date, name: "DAILY ARENA " + date, brief: "UTC-seeded combat pattern. Same arena for every pilot today.", par: 150, seed, waves, bossHp: 420 + tier * 80, difficulty: tier };
}

export function endlessWave(round, seedStr) {
  const rng = mulberry32(hashString("apexvalkyrie:endless:" + seedStr + ":" + round));
  const spawns = [{ type: "drone", count: Math.min(14, 3 + round + Math.floor(rng() * 3)) }];
  if (round >= 2) spawns.push({ type: "sniper", count: Math.min(4, 1 + Math.floor(round / 2)) });
  if (round >= 3) spawns.push({ type: "heavy", count: Math.min(3, 1 + Math.floor((round - 3) / 3)) });
  if (round >= 4 && rng() < 0.6) spawns.push({ type: "turret", count: 1 + Math.floor(rng() * 2) });
  const boss = round % 5 === 0;
  if (boss) spawns.push({ type: "boss", count: 1 });
  return { label: boss ? "OVERDRIVE BOSS " + round : "WAVE " + round, boss, spawns };
}

export function getEndlessArena(seedStr = "overdrive") {
  const seed = typeof seedStr === "string" && seedStr.length ? seedStr.slice(0, 40) : "overdrive";
  return { mode: "endless", key: "endless:" + seed, seedStr: seed, name: "ENDLESS OVERDRIVE", brief: "Escalating waves. Pick hardware between waves.", par: 0, seed: hashString("apexvalkyrie:endless:" + seed), waves: [], bossHp: 0, difficulty: 1 };
}

export function resolveArena({ mode = "campaign", id = 1, date, seed = "overdrive" } = {}) {
  if (mode === "daily") return getDailyArena(date || utcDateKey());
  if (mode === "endless") return getEndlessArena(seed);
  return getCampaignArena(id);
}

// ---------------------------------------------------------------- battle
const ENEMY = {
  drone: { r: 15, hp: 20, speed: 165, score: 100 },
  sniper: { r: 19, hp: 42, speed: 95, score: 220 },
  heavy: { r: 30, hp: 150, speed: 62, score: 420 },
  turret: { r: 22, hp: 70, speed: 0, score: 260 },
  boss: { r: 58, hp: 400, speed: 70, score: 2500 }
};

export function createBattle(arena) {
  const b = {
    arena,
    mode: arena.mode,
    seed: arena.seed,
    rngState: arena.seed >>> 0,
    tick: 0,
    time: 0,
    status: "fighting",
    waveIndex: -1,
    waveLabel: "",
    wavesCleared: 0,
    spawnQueue: [],
    spawnTimer: 0,
    intermission: 0.9,
    nextId: 1,
    player: {
      x: ARENA.w / 2, y: ARENA.h / 2, vx: 0, vy: 0, r: 17,
      aim: -Math.PI / 2, shield: 100, maxShield: 100,
      dashT: 0, dashCd: 0, dashCharges: 1, dashDirX: 0, dashDirY: -1, dashHit: [],
      parryT: 0, parryCd: 0, fireCd: 0, hurtT: 0, regenDelay: 0,
      perks: { pierce: 0, parry: 0, twin: 0 }
    },
    enemies: [],
    bolts: [],
    events: [],
    stats: { kills: 0, parries: 0, hitsTaken: 0, shots: 0, hits: 0, dashSlashes: 0, reflectKills: 0, maxCombo: 0, damageDealt: 0 },
    combo: 0,
    comboT: 0,
    overdrive: 0,
    overdriveT: 0,
    perkChoices: [],
    perkPicks: [],
    prevDash: false,
    prevParry: false,
    shake: 0,
    hitstop: 0
  };
  return b;
}

function rnd(b) {
  b.rngState = (b.rngState + 0x6d2b79f5) >>> 0;
  let t = b.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function emit(b, type, data = {}) {
  b.events.push({ type, tick: b.tick, ...data });
  if (b.events.length > 64) b.events.splice(0, b.events.length - 64);
}

function waveDef(b, index) {
  if (b.mode === "endless") return endlessWave(index + 1, b.arena.seedStr);
  return b.arena.waves[index] || null;
}

function totalWaves(b) {
  return b.mode === "endless" ? Infinity : b.arena.waves.length;
}

function spawnEnemy(b, type) {
  const spec = ENEMY[type];
  const side = Math.floor(rnd(b) * 4);
  const p = ARENA.pad + 30;
  let x, y;
  if (side === 0) { x = p + rnd(b) * (ARENA.w - 2 * p); y = p; }
  else if (side === 1) { x = ARENA.w - p; y = p + rnd(b) * (ARENA.h - 2 * p); }
  else if (side === 2) { x = p + rnd(b) * (ARENA.w - 2 * p); y = ARENA.h - p; }
  else { x = p; y = p + rnd(b) * (ARENA.h - 2 * p); }
  if (type === "boss") { x = ARENA.w / 2; y = 170; }
  const diff = b.arena.difficulty || 1;
  const round = b.mode === "endless" ? b.waveIndex + 1 : diff;
  let hp = spec.hp * (1 + Math.max(0, round - 1) * 0.06);
  if (type === "boss") hp = b.mode === "endless" ? 420 + round * 70 : b.arena.bossHp;
  const e = {
    id: b.nextId++, type, x, y, r: spec.r, hp, maxHp: hp, speed: spec.speed,
    vx: 0, vy: 0, facing: Math.PI / 2, cd: 0.8 + rnd(b) * 1.2, telegraph: 0, tx: 0, ty: 0,
    flash: 0, phase: rnd(b) * 6.28, spawnT: 0.6, shieldBroken: 0, score: spec.score
  };
  b.enemies.push(e);
  emit(b, "spawn", { id: e.id, kind: type, x, y });
  return e;
}

function startWave(b) {
  b.waveIndex++;
  const def = waveDef(b, b.waveIndex);
  if (!def) { b.status = "won"; return; }
  b.waveLabel = def.label;
  b.spawnQueue = [];
  for (const s of def.spawns) for (let i = 0; i < s.count; i++) b.spawnQueue.push(s.type);
  // shuffle deterministically
  for (let i = b.spawnQueue.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(b) * (i + 1));
    [b.spawnQueue[i], b.spawnQueue[j]] = [b.spawnQueue[j], b.spawnQueue[i]];
  }
  b.spawnTimer = 0.2;
  emit(b, "wave", { index: b.waveIndex, label: def.label, boss: !!def.boss });
}

function clampArena(o, r) {
  o.x = Math.max(ARENA.pad + r, Math.min(ARENA.w - ARENA.pad - r, o.x));
  o.y = Math.max(ARENA.pad + r, Math.min(ARENA.h - ARENA.pad - r, o.y));
}

function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function addBolt(b, o) {
  b.bolts.push({ id: b.nextId++, x: o.x, y: o.y, vx: o.vx, vy: o.vy, r: o.r || 6, dmg: o.dmg, owner: o.owner, kind: o.kind || "plasma", reflected: false, pierce: !!o.pierce, hit: [], life: o.life || 4 });
}

function hurtPlayer(b, dmg, sx, sy) {
  const p = b.player;
  if (p.dashT > 0 || p.hurtT > 0 || b.status !== "fighting") return false;
  p.shield -= dmg;
  p.hurtT = 0.55;
  p.regenDelay = 3;
  b.stats.hitsTaken++;
  b.combo = 0;
  b.shake = Math.min(1, b.shake + 0.6);
  emit(b, "hurt", { dmg, x: p.x, y: p.y });
  if (p.shield <= 0) {
    p.shield = 0;
    b.status = "lost";
    emit(b, "down", {});
  }
  return true;
}

function damageEnemy(b, e, dmg, opts = {}) {
  if (e.hp <= 0) return;
  let d = dmg;
  if (e.type === "heavy" && opts.fromAngle !== undefined && !opts.reflected && e.shieldBroken <= 0) {
    // frontal shield blocks shots arriving from the front
    const incoming = opts.fromAngle + Math.PI;
    if (Math.abs(angDiff(incoming, e.facing)) > Math.PI * 0.55) d = dmg * 0.15;
  }
  if (opts.reflected) d = dmg; // already multiplied by caller
  e.hp -= d;
  e.flash = 0.1;
  b.stats.damageDealt += d;
  if (opts.playerShot) b.stats.hits++;
  emit(b, opts.reflected ? "reflecthit" : "hit", { id: e.id, x: e.x, y: e.y, dmg: Math.round(d) });
  b.hitstop = Math.max(b.hitstop, opts.reflected ? 0.07 : 0.035);
  if (e.hp <= 0) {
    e.hp = 0;
    b.stats.kills++;
    if (opts.reflected) b.stats.reflectKills++;
    b.combo++;
    b.comboT = 2.4;
    b.stats.maxCombo = Math.max(b.stats.maxCombo, b.combo);
    const mult = 1 + Math.min(4, b.combo * 0.1);
    b.score = (b.score || 0) + Math.round(e.score * mult);
    if (b.overdriveT <= 0) {
      b.overdrive = Math.min(100, b.overdrive + (opts.reflected ? 22 : 9) + (e.type === "boss" ? 30 : 0));
      if (b.overdrive >= 100) {
        b.overdriveT = 6;
        b.overdrive = 100;
        emit(b, "overdrive", {});
      }
    }
    b.shake = Math.min(1, b.shake + (e.type === "boss" ? 1 : 0.25));
    b.hitstop = Math.max(b.hitstop, e.type === "boss" ? 0.16 : 0.05);
    emit(b, e.type === "boss" ? "bosskill" : "kill", { id: e.id, kind: e.type, x: e.x, y: e.y });
  }
}

export function parryArcHalf(p) {
  return p.perks.parry ? (230 * Math.PI) / 360 : (130 * Math.PI) / 360;
}
export function parryWindow(p) {
  return p.perks.parry ? 0.34 : 0.22;
}

function tryParry(b) {
  const p = b.player;
  const half = parryArcHalf(p);
  let count = 0;
  for (const bolt of b.bolts) {
    if (bolt.owner !== "enemy" || bolt.reflected) continue;
    const dx = bolt.x - p.x, dy = bolt.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 78 + bolt.r) continue;
    // bolt must be heading toward the player (or very close)
    const closing = bolt.vx * -dx + bolt.vy * -dy;
    if (closing < 0 && dist > 40) continue;
    const a = Math.atan2(dy, dx);
    if (Math.abs(angDiff(a, p.aim)) > half && dist > 34) continue;
    // reflect toward nearest enemy, else back along aim
    let target = null, best = Infinity;
    for (const e of b.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      const ea = Math.atan2(e.y - p.y, e.x - p.x);
      const bias = Math.abs(angDiff(ea, p.aim)) < half ? 0 : 600;
      if (d + bias < best) { best = d + bias; target = e; }
    }
    const speed = Math.max(620, Math.hypot(bolt.vx, bolt.vy) * 1.45);
    let dir;
    if (target) dir = Math.atan2(target.y - bolt.y, target.x - bolt.x);
    else dir = Math.atan2(-bolt.vy, -bolt.vx);
    bolt.vx = Math.cos(dir) * speed;
    bolt.vy = Math.sin(dir) * speed;
    bolt.owner = "player";
    bolt.reflected = true;
    bolt.kind = "reflect";
    bolt.dmg = bolt.dmg * 3.4 + 30;
    bolt.r = Math.max(bolt.r, 8);
    bolt.hit = [];
    bolt.life = 3;
    count++;
  }
  if (count) {
    b.stats.parries += count;
    b.score = (b.score || 0) + 150 * count;
    b.combo += count;
    b.comboT = 2.4;
    b.stats.maxCombo = Math.max(b.stats.maxCombo, b.combo);
    if (b.overdriveT <= 0) {
      b.overdrive = Math.min(100, b.overdrive + 16 * count);
      if (b.overdrive >= 100) { b.overdriveT = 6; emit(b, "overdrive", {}); }
    }
    b.shake = Math.min(1, b.shake + 0.35);
    b.hitstop = Math.max(b.hitstop, 0.08);
    emit(b, "parry", { count, x: p.x, y: p.y });
  }
  return count;
}

function fireRail(b) {
  const p = b.player;
  const od = b.overdriveT > 0;
  p.fireCd = od ? 0.09 : 0.15;
  b.stats.shots++;
  const a = p.aim;
  const sp = 1250;
  addBolt(b, { x: p.x + Math.cos(a) * 26, y: p.y + Math.sin(a) * 26, vx: Math.cos(a) * sp + p.vx * 0.2, vy: Math.sin(a) * sp + p.vy * 0.2, r: 4, dmg: od ? 26 : 18, owner: "player", kind: "rail", pierce: p.perks.pierce > 0, life: 1.6 });
  emit(b, "rail", { x: p.x, y: p.y });
}

function enemyFire(b, e, angle, speed, dmg, kind = "plasma", r = 7) {
  addBolt(b, { x: e.x + Math.cos(angle) * (e.r + 6), y: e.y + Math.sin(angle) * (e.r + 6), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r, dmg, owner: "enemy", kind, life: 5 });
  emit(b, "enemyfire", { kind: e.type, x: e.x, y: e.y });
}

function updateEnemy(b, e) {
  const p = b.player;
  const dx = p.x - e.x, dy = p.y - e.y;
  const dist = Math.hypot(dx, dy) || 1;
  const toP = Math.atan2(dy, dx);
  e.flash = Math.max(0, e.flash - DT);
  e.shieldBroken = Math.max(0, e.shieldBroken - DT);
  if (e.spawnT > 0) { e.spawnT -= DT; return; }
  e.phase += DT;
  e.cd -= DT;
  const hpFrac = e.hp / e.maxHp;

  if (e.type === "drone") {
    const wob = Math.sin(e.phase * 5 + e.id) * 0.6;
    const a = toP + wob;
    e.x += Math.cos(a) * e.speed * DT;
    e.y += Math.sin(a) * e.speed * DT;
    e.facing = toP;
    if (dist < e.r + p.r + 2) {
      hurtPlayer(b, 10, e.x, e.y);
      e.x -= Math.cos(toP) * 30; e.y -= Math.sin(toP) * 30;
    }
    if (e.cd <= 0 && dist < 520 && dist > 150) {
      enemyFire(b, e, toP, 300, 8, "plasma", 5);
      e.cd = 2.6 + rnd(b) * 1.2;
    }
  } else if (e.type === "sniper") {
    const want = 520;
    const dir = dist > want + 40 ? 1 : dist < want - 60 ? -1 : 0;
    const strafe = Math.sin(e.phase * 0.9 + e.id) * 0.8;
    e.x += (Math.cos(toP) * dir + Math.cos(toP + Math.PI / 2) * strafe) * e.speed * DT;
    e.y += (Math.sin(toP) * dir + Math.sin(toP + Math.PI / 2) * strafe) * e.speed * DT;
    e.facing = toP;
    if (e.telegraph > 0) {
      e.telegraph -= DT;
      if (e.telegraph <= 0) {
        const a = Math.atan2(e.ty - e.y, e.tx - e.x);
        enemyFire(b, e, a, 560, 16, "rail", 6);
        e.cd = 2.4;
      }
    } else if (e.cd <= 0) {
      e.telegraph = 0.85;
      e.tx = p.x; e.ty = p.y;
      emit(b, "lock", { id: e.id });
    }
  } else if (e.type === "heavy") {
    e.x += Math.cos(toP) * e.speed * DT;
    e.y += Math.sin(toP) * e.speed * DT;
    e.facing = toP;
    if (dist < e.r + p.r + 2) hurtPlayer(b, 18, e.x, e.y);
    if (e.cd <= 0 && dist < 760) {
      for (const off of [-0.16, 0, 0.16]) enemyFire(b, e, toP + off, 330, 14, "heavy", 9);
      e.cd = 3.0;
    }
  } else if (e.type === "turret") {
    e.facing = toP;
    if (e.telegraph > 0) {
      e.telegraph -= DT;
      if (e.telegraph <= 0) {
        const a = Math.atan2(e.ty - e.y, e.tx - e.x);
        enemyFire(b, e, a, 470, 14, "rail", 6);
        e.cd = 2.2;
      }
    } else if (e.cd <= 0) {
      e.telegraph = 0.7; e.tx = p.x; e.ty = p.y;
    }
  } else if (e.type === "boss") {
    const orbit = Math.sin(e.phase * 0.5) * 1;
    e.x += (Math.cos(toP) * (dist > 420 ? 1 : -0.3) + Math.cos(toP + Math.PI / 2) * orbit) * e.speed * DT;
    e.y += (Math.sin(toP) * (dist > 420 ? 1 : -0.3) + Math.sin(toP + Math.PI / 2) * orbit) * e.speed * DT;
    e.facing = toP;
    if (dist < e.r + p.r + 2) hurtPlayer(b, 22, e.x, e.y);
    if (e.cd <= 0) {
      const phase2 = hpFrac < 0.5;
      const pattern = Math.floor(rnd(b) * (phase2 ? 3 : 2));
      if (pattern === 0) {
        const n = phase2 ? 14 : 10;
        const base = rnd(b) * 6.28;
        for (let i = 0; i < n; i++) enemyFire(b, e, base + (i / n) * Math.PI * 2, 280, 14, "boss", 8);
      } else if (pattern === 1) {
        for (let i = -2; i <= 2; i++) enemyFire(b, e, toP + i * 0.13, 520, 18, "boss", 8);
      } else {
        for (let i = 0; i < 3; i++) enemyFire(b, e, toP + (i - 1) * 0.3, 380 + i * 40, 16, "boss", 8);
      }
      e.cd = phase2 ? 1.5 : 2.1;
      if (phase2 && rnd(b) < 0.35 && b.enemies.length < 16) spawnEnemy(b, "drone");
    }
  }
  clampArena(e, e.r);
  // separation
  for (const o of b.enemies) {
    if (o === e || o.hp <= 0) continue;
    const sx = e.x - o.x, sy = e.y - o.y;
    const sd = Math.hypot(sx, sy);
    const min = e.r + o.r;
    if (sd > 0 && sd < min) {
      const push = (min - sd) * 0.5;
      e.x += (sx / sd) * push; e.y += (sy / sd) * push;
    }
  }
}

export function stepBattle(b, input = {}) {
  if (b.status === "won" || b.status === "lost") return b;
  if (b.status === "perk") {
    if (input.perk && PERK_IDS.includes(input.perk)) {
      b.player.perks[input.perk] = (b.player.perks[input.perk] || 0) + 1;
      b.perkPicks.push(input.perk);
      b.status = "fighting";
      b.waveClearedFlag = true;
      b.intermission = 0.6;
      emit(b, "perk", { perk: input.perk });
    }
    return b;
  }
  b.tick++;
  b.time += DT;
  const p = b.player;

  // wave management
  if (b.waveIndex < 0) {
    b.intermission -= DT;
    if (b.intermission <= 0) startWave(b);
  } else if (b.enemies.length === 0 && b.spawnQueue.length === 0) {
    if (!b.waveClearedFlag) {
      b.waveClearedFlag = true;
      b.wavesCleared++;
      b.intermission = 1.6;
      b.score = (b.score || 0) + 500;
      emit(b, "waveclear", { index: b.waveIndex });
      if (b.waveIndex + 1 >= totalWaves(b)) { b.status = "won"; emit(b, "won", {}); return b; }
      if (b.mode === "endless") {
        b.status = "perk";
        b.perkChoices = PERK_IDS.slice();
        return b;
      }
    }
    b.intermission -= DT;
    if (b.intermission <= 0) { b.waveClearedFlag = false; startWave(b); }
  }

  if (b.spawnQueue.length) {
    b.spawnTimer -= DT;
    if (b.spawnTimer <= 0) {
      spawnEnemy(b, b.spawnQueue.shift());
      b.spawnTimer = 0.45;
    }
  }

  // ---- player input
  let mx = Number(input.mx) || 0, my = Number(input.my) || 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  if (Number.isFinite(input.aim)) p.aim = input.aim;
  else if (Number.isFinite(input.ax) && Number.isFinite(input.ay) && (input.ax !== p.x || input.ay !== p.y)) p.aim = Math.atan2(input.ay - p.y, input.ax - p.x);

  const dashPressed = !!input.dash && !b.prevDash;
  const parryPressed = !!input.parry && !b.prevParry;
  b.prevDash = !!input.dash;
  b.prevParry = !!input.parry;

  const maxCharges = p.perks.twin ? 2 : 1;
  if (p.dashCharges < maxCharges) {
    p.dashCd -= DT;
    if (p.dashCd <= 0) { p.dashCharges++; p.dashCd = p.dashCharges < maxCharges ? 0.7 : 0; }
  }
  if (dashPressed && p.dashCharges > 0 && p.dashT <= 0) {
    p.dashCharges--;
    if (p.dashCd <= 0) p.dashCd = 0.7;
    p.dashT = 0.17;
    const dl = Math.hypot(mx, my);
    if (dl > 0.1) { p.dashDirX = mx / dl; p.dashDirY = my / dl; }
    else { p.dashDirX = Math.cos(p.aim); p.dashDirY = Math.sin(p.aim); }
    p.dashHit = [];
    emit(b, "dash", { x: p.x, y: p.y });
  }

  if (p.dashT > 0) {
    p.dashT -= DT;
    p.vx = p.dashDirX * 860; p.vy = p.dashDirY * 860;
    // dash-slash
    for (const e of b.enemies) {
      if (e.hp <= 0 || e.spawnT > 0 || p.dashHit.includes(e.id)) continue;
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r + 22) {
        p.dashHit.push(e.id);
        b.stats.dashSlashes++;
        damageEnemy(b, e, p.perks.twin ? 40 : 30, { fromAngle: Math.atan2(p.y - e.y, p.x - e.x) });
        emit(b, "slash", { id: e.id, x: e.x, y: e.y });
      }
    }
  } else {
    const target = 330;
    p.vx += (mx * target - p.vx) * Math.min(1, DT * 22);
    p.vy += (my * target - p.vy) * Math.min(1, DT * 22);
  }
  p.x += p.vx * DT; p.y += p.vy * DT;
  clampArena(p, p.r);

  p.parryCd = Math.max(0, p.parryCd - DT);
  if (parryPressed && p.parryCd <= 0 && p.parryT <= 0) {
    p.parryT = parryWindow(p);
    p.parryCd = parryWindow(p) + 0.32;
    emit(b, "parrystart", {});
  }
  if (p.parryT > 0) {
    tryParry(b);
    p.parryT -= DT;
  }

  p.fireCd = Math.max(0, p.fireCd - DT);
  if (input.fire && p.fireCd <= 0 && p.dashT <= 0) fireRail(b);

  p.hurtT = Math.max(0, p.hurtT - DT);
  if (p.regenDelay > 0) p.regenDelay -= DT;
  else if (p.shield < p.maxShield) p.shield = Math.min(p.maxShield, p.shield + 7 * DT);

  if (b.comboT > 0) { b.comboT -= DT; if (b.comboT <= 0) b.combo = 0; }
  if (b.overdriveT > 0) { b.overdriveT -= DT; b.overdrive = Math.max(0, (b.overdriveT / 6) * 100); }

  // ---- enemies
  for (const e of b.enemies) if (e.hp > 0) updateEnemy(b, e);

  // ---- bolts
  for (const bolt of b.bolts) {
    bolt.life -= DT;
    bolt.x += bolt.vx * DT; bolt.y += bolt.vy * DT;
    if (bolt.x < 0 || bolt.y < 0 || bolt.x > ARENA.w || bolt.y > ARENA.h) bolt.life = 0;
    if (bolt.life <= 0) continue;
    if (bolt.owner === "enemy") {
      if (p.parryT > 0) { tryParry(b); }
      if (bolt.owner !== "enemy") continue;
      if (Math.hypot(bolt.x - p.x, bolt.y - p.y) < bolt.r + p.r) {
        if (p.dashT > 0 || p.hurtT > 0) {
          if (p.dashT > 0) { bolt.life = 0; emit(b, "phased", { x: bolt.x, y: bolt.y }); }
          continue;
        }
        bolt.life = 0;
        hurtPlayer(b, bolt.dmg, bolt.x, bolt.y);
      }
    } else {
      for (const e of b.enemies) {
        if (e.hp <= 0 || e.spawnT > 0 || bolt.hit.includes(e.id)) continue;
        if (Math.hypot(bolt.x - e.x, bolt.y - e.y) < bolt.r + e.r) {
          bolt.hit.push(e.id);
          const fromAngle = Math.atan2(bolt.y - e.y, bolt.x - e.x);
          if (bolt.reflected) {
            e.shieldBroken = 2.5;
            damageEnemy(b, e, bolt.dmg, { reflected: true, fromAngle });
          } else {
            damageEnemy(b, e, bolt.dmg, { playerShot: true, fromAngle });
          }
          if (!(bolt.pierce && !bolt.reflected)) { bolt.life = 0; break; }
        }
      }
    }
  }
  b.bolts = b.bolts.filter((x) => x.life > 0);
  b.enemies = b.enemies.filter((e) => e.hp > 0);

  if (b.tick >= MAX_TICKS && b.status === "fighting") b.status = "lost";
  return b;
}

// ---------------------------------------------------------------- bot pilot (tests, verification, demo capture)
export function botInput(b, memory = {}) {
  const p = b.player;
  if (b.status === "perk") {
    const order = ["twin", "parry", "pierce"];
    const pick = order.find((k) => !p.perks[k]) || "pierce";
    return { perk: pick };
  }
  let nearest = null, nd = Infinity;
  for (const e of b.enemies) {
    if (e.spawnT > 0) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < nd) { nd = d; nearest = e; }
  }
  let ax = p.x + Math.cos(p.aim) * 100, ay = p.y + Math.sin(p.aim) * 100;
  if (nearest) { ax = nearest.x; ay = nearest.y; }
  // threat bolts
  let threat = null, td = Infinity;
  for (const bolt of b.bolts) {
    if (bolt.owner !== "enemy") continue;
    const dx = bolt.x - p.x, dy = bolt.y - p.y;
    const d = Math.hypot(dx, dy);
    const closing = bolt.vx * -dx + bolt.vy * -dy;
    if (closing > 0 && d < td) { td = d; threat = bolt; }
  }
  let mx = 0, my = 0;
  if (nearest) {
    const a = Math.atan2(nearest.y - p.y, nearest.x - p.x);
    const strafe = Math.sin(b.tick / 50) > 0 ? 1 : -1;
    const approach = nd > 380 ? 1 : nd < 200 ? -1 : 0;
    mx = Math.cos(a) * approach + Math.cos(a + Math.PI / 2) * strafe * 0.8;
    my = Math.sin(a) * approach + Math.sin(a + Math.PI / 2) * strafe * 0.8;
  }
  // stay off walls
  if (p.x < 160) mx += 1; if (p.x > ARENA.w - 160) mx -= 1;
  if (p.y < 140) my += 1; if (p.y > ARENA.h - 140) my -= 1;
  let dash = false, parry = false;
  if (threat && td < 150) {
    ax = threat.x; ay = threat.y;
    parry = true;
  }
  if (threat && td < 70 && p.parryCd > 0) dash = true;
  if (nearest && nearest.type === "drone" && nd < 70) dash = true;
  const fire = !!nearest && !(threat && td < 120);
  return { mx, my, ax, ay, fire: fire || (!!nearest && b.tick % 3 !== 0), dash, parry };
}

export function recordTick(log, tick, input) {
  const q = (v) => Math.round((Number(v) || 0) * 1e6) / 1e6;
  const entry = [tick, q(input.mx), q(input.my), Number.isFinite(input.aim) ? q(input.aim) : null, q(input.ax), q(input.ay), input.fire ? 1 : 0, input.dash ? 1 : 0, input.parry ? 1 : 0, input.perk || null];
  const last = log[log.length - 1];
  if (last && last.slice(1).join(",") === entry.slice(1).join(",")) return;
  log.push(entry);
}

export function sanitizeInputs(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("inputs must be an array");
  if (raw.length > 60000) throw new Error("too many inputs");
  const out = [];
  let prevTick = -1;
  for (const e of raw) {
    if (!Array.isArray(e) || e.length < 9) throw new Error("bad input entry");
    const tick = e[0];
    if (!Number.isInteger(tick) || tick < 0 || tick > MAX_TICKS || tick < prevTick) throw new Error("bad input tick");
    prevTick = tick;
    for (let i = 1; i <= 5; i++) if (e[i] !== null && !Number.isFinite(e[i])) throw new Error("bad input value");
    out.push({ tick, mx: e[1] || 0, my: e[2] || 0, aim: e[3] === null || e[3] === undefined ? undefined : e[3], ax: e[4], ay: e[5], fire: !!e[6], dash: !!e[7], parry: !!e[8], perk: PERK_IDS.includes(e[9]) ? e[9] : null });
  }
  return out;
}

export function replayBattle(arena, inputs, maxTicks = MAX_TICKS) {
  const b = createBattle(arena);
  let idx = 0;
  let cur = {};
  let guard = 0;
  while (b.status !== "won" && b.status !== "lost" && b.tick < maxTicks && guard++ < maxTicks * 3) {
    if (b.status === "perk") {
      // Perk picks are recorded at the frozen tick; the next same-tick entry is post-pick movement.
      let pick = null;
      while (idx < inputs.length) {
        const e = inputs[idx++];
        if (e.perk) { pick = e; break; }
      }
      if (!pick) break;
      stepBattle(b, pick);
      cur = {};
      continue;
    }
    while (idx < inputs.length && inputs[idx].tick <= b.tick) { cur = inputs[idx]; idx++; }
    stepBattle(b, cur);
  }
  return b;
}

export function runBot(arena, maxTicks = MAX_TICKS) {
  const b = createBattle(arena);
  const mem = {};
  const log = [];
  let guard = 0;
  while (b.status !== "won" && b.status !== "lost" && b.tick < maxTicks && guard++ < maxTicks * 3) {
    const inp = botInput(b, mem);
    recordTick(log, b.tick, inp);
    stepBattle(b, inp);
  }
  return { battle: b, log };
}

export function scoreBattle(b) {
  const won = b.status === "won";
  const time = b.time;
  const par = b.arena.par || 0;
  let stars = 0;
  if (won) {
    stars = 1;
    const fast = par ? time <= par : true;
    const noHit = b.stats.hitsTaken === 0;
    if (fast || noHit) stars = 2;
    if (fast && noHit) stars = 3;
  } else if (b.mode === "endless") {
    stars = Math.min(3, Math.floor(b.wavesCleared / 3));
  }
  const base = b.score || 0;
  const timeBonus = won && par ? Math.max(0, Math.round((par * 1.6 - time) * 20)) : 0;
  const noHitBonus = won && b.stats.hitsTaken === 0 ? 1500 : 0;
  const score = Math.max(0, Math.round(base + b.stats.parries * 50 + timeBonus + noHitBonus + b.wavesCleared * 200));
  return {
    won, status: b.status, stars, score,
    time: Math.round(time * 100) / 100,
    wavesCleared: b.wavesCleared,
    kills: b.stats.kills,
    parries: b.stats.parries,
    reflectKills: b.stats.reflectKills,
    hitsTaken: b.stats.hitsTaken,
    maxCombo: b.stats.maxCombo,
    dashSlashes: b.stats.dashSlashes,
    accuracy: b.stats.shots ? Math.round((b.stats.hits / b.stats.shots) * 100) : 0,
    shield: Math.round(b.player.shield),
    perks: b.perkPicks.slice()
  };
}

export function buildShareCard(dateStr, s) {
  const bar = (n, max) => {
    const k = Math.max(0, Math.min(10, Math.round((n / Math.max(1, max)) * 10)));
    return "▰".repeat(k) + "▱".repeat(10 - k);
  };
  const stars = "★".repeat(s.stars) + "☆".repeat(Math.max(0, 3 - s.stars));
  return [
    "APEX VALKYRIE · DAILY ARENA " + dateStr,
    (s.won ? "SECTOR CLEARED" : "MECH DOWN") + "  " + stars + "  SCORE " + s.score,
    "KILLS " + bar(s.kills, 30) + " " + s.kills,
    "PARRY " + bar(s.parries, 12) + " " + s.parries,
    "COMBO " + bar(s.maxCombo, 20) + " x" + s.maxCombo,
    "TIME " + s.time.toFixed(1) + "s · HITS TAKEN " + s.hitsTaken,
    "#ApexValkyrie"
  ].join("\n");
}
