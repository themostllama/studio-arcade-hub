// SpireBlast — deterministic fixed-tick top-down crystal-arena wave shooter (isomorphic: browser + Node replay).
// Cosmetics are NOT part of this module: every stat below is identical for every SpireLocker skin.

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const ARENA = { w: 1200, h: 800, pad: 28 };
export const MAX_TICKS = 60 * 60 * 15;

export const PLAYER = Object.freeze({
  r: 17,
  speed: 255,
  hp: 100,
  fireEvery: 9,
  boltSpeed: 660,
  boltDamage: 14,
  boltR: 5,
  dashTicks: 11,
  dashSpeed: 760,
  dashCooldown: 78,
  hurtInvuln: 42,
  magnet: 120,
  pickup: 26
});

export const ENEMY_TYPES = Object.freeze({
  mite: { r: 13, hp: 16, speed: 118, contact: 9, shards: 1, score: 40 },
  spitter: { r: 17, hp: 34, speed: 62, contact: 10, shards: 2, score: 80, fireEvery: 125, boltSpeed: 215, boltDamage: 8 },
  brute: { r: 27, hp: 120, speed: 50, contact: 20, shards: 4, score: 180 },
  splitter: { r: 21, hp: 46, speed: 74, contact: 12, shards: 2, score: 110 },
  warden: { r: 52, hp: 760, speed: 38, contact: 24, shards: 20, score: 1500, fireEvery: 80, boltSpeed: 200, boltDamage: 10 }
});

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

const CAMPAIGN_WAVES = [
  { label: "Shard Rain", spawns: [["mite", 7]] },
  { label: "Spitter Choir", spawns: [["mite", 7], ["spitter", 3]] },
  { label: "Basalt Brutes", spawns: [["mite", 6], ["spitter", 3], ["brute", 1]] },
  { label: "Splinter Bloom", spawns: [["splitter", 4], ["spitter", 3], ["mite", 4]] },
  { label: "Geode Stampede", spawns: [["brute", 3], ["splitter", 3], ["spitter", 3], ["mite", 5]] },
  { label: "The Spire Warden", spawns: [["warden", 1], ["mite", 4], ["spitter", 2]], boss: true }
];

export const CAMPAIGN = {
  id: 1,
  name: "Crystal Spire Ascent",
  brief: "Hold the faceted arena through six escalating waves and shatter the Spire Warden.",
  par: 150,
  waves: CAMPAIGN_WAVES
};

function waveCount(w) {
  return w.spawns.reduce((n, s) => n + s[1], 0);
}

export function getCampaignArena() {
  return {
    mode: "campaign",
    key: "campaign:1",
    id: 1,
    date: null,
    seed: "campaign",
    name: CAMPAIGN.name,
    brief: CAMPAIGN.brief,
    par: CAMPAIGN.par,
    waves: CAMPAIGN_WAVES.map((w) => ({ label: w.label, boss: !!w.boss, spawns: w.spawns.map((s) => [s[0], s[1]]) })),
    hpScale: 1,
    speedScale: 1
  };
}

const DAILY_LABELS = ["Quartz Front", "Amber Vein", "Basalt Tide", "Prism Squall", "Geode Surge", "Citrine Rush", "Onyx Drift"];

export function getDailyArena(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const rng = mulberry32(hashString("spireblast-daily-" + date));
  const waves = [];
  const count = 5;
  for (let i = 0; i < count; i++) {
    const spawns = [];
    const mites = 4 + Math.floor(rng() * 4) + i;
    spawns.push(["mite", mites]);
    if (i >= 1 || rng() < 0.5) spawns.push(["spitter", 1 + Math.floor(rng() * 2) + Math.floor(i / 2)]);
    if (i >= 2) spawns.push(["splitter", 1 + Math.floor(rng() * 2) + (i >= 3 ? 1 : 0)]);
    if (i >= 2 && rng() < 0.8) spawns.push(["brute", 1 + (i >= 4 ? 1 : 0)]);
    waves.push({ label: DAILY_LABELS[Math.floor(rng() * DAILY_LABELS.length)] + " " + (i + 1), spawns, boss: false });
  }
  if (rng() < 0.5) waves[count - 1].spawns.push(["brute", 1]);
  return {
    mode: "daily",
    key: "daily:" + date,
    id: null,
    date,
    seed: "spireblast-daily-" + date,
    name: "Daily Arena " + date,
    brief: "One UTC-seeded crystal arena per day. Same waves for every rider.",
    par: 120,
    waves,
    hpScale: 1,
    speedScale: 1
  };
}

export function endlessWave(round, seedStr = "swarm") {
  const rng = mulberry32(hashString("spireblast-endless-" + seedStr + "-" + round));
  const spawns = [["mite", 5 + Math.min(10, round * 2)]];
  if (round >= 2) spawns.push(["spitter", 1 + Math.floor(round / 2)]);
  if (round >= 3) spawns.push(["splitter", Math.floor(round / 2)]);
  if (round >= 3) spawns.push(["brute", Math.floor((round - 1) / 2)]);
  if (round % 5 === 0) spawns.push(["warden", 1]);
  if (rng() < 0.35) spawns.push(["mite", 2]);
  return { label: "Swarm " + round, spawns, boss: round % 5 === 0 };
}

export function getEndlessArena(seedStr = "swarm") {
  const seed = typeof seedStr === "string" && seedStr ? seedStr.slice(0, 32) : "swarm";
  return {
    mode: "endless",
    key: "endless:" + seed,
    id: null,
    date: null,
    seed,
    name: "Endless Swarm",
    brief: "Survive escalating crystal swarms. A Warden arrives every fifth wave.",
    par: 0,
    waves: null,
    hpScale: 1,
    speedScale: 1
  };
}

export function resolveArena({ mode = "campaign", date, seed = "swarm" } = {}) {
  if (mode === "daily") return getDailyArena(date || utcDateKey());
  if (mode === "endless") return getEndlessArena(seed);
  return getCampaignArena();
}

function spawnEdge(g, rng) {
  const side = Math.floor(rng() * 4);
  const p = ARENA.pad + 30;
  if (side === 0) return { x: p + rng() * (ARENA.w - 2 * p), y: p };
  if (side === 1) return { x: ARENA.w - p, y: p + rng() * (ARENA.h - 2 * p) };
  if (side === 2) return { x: p + rng() * (ARENA.w - 2 * p), y: ARENA.h - p };
  return { x: p, y: p + rng() * (ARENA.h - 2 * p) };
}

export function createGame(arena) {
  const g = {
    arena,
    mode: arena.mode,
    rng: mulberry32(hashString("spireblast-run-" + arena.seed)),
    tick: 0,
    time: 0,
    status: "playing",
    waveIndex: -1,
    waveLabel: "",
    wavesCleared: 0,
    totalWaves: arena.waves ? arena.waves.length : Infinity,
    spawnQueue: [],
    spawnTimer: 0,
    intermission: 50,
    nextId: 1,
    player: {
      x: ARENA.w / 2, y: ARENA.h / 2, vx: 0, vy: 0,
      hp: PLAYER.hp, maxHp: PLAYER.hp,
      aim: -Math.PI / 2, face: 0,
      fireCd: 0, dashT: 0, dashCd: 0, dashDx: 1, dashDy: 0,
      invuln: 0, flash: 0
    },
    enemies: [],
    bolts: [],
    ebolts: [],
    shards: [],
    events: [],
    stats: { kills: 0, shots: 0, hits: 0, shards: 0, dashes: 0, damageTaken: 0, maxCombo: 0, combo: 0, comboT: 0, score: 0 }
  };
  return g;
}

function pushEvent(g, type, data = {}) {
  g.events.push({ type, tick: g.tick, ...data });
  if (g.events.length > 64) g.events.splice(0, g.events.length - 64);
}

function beginWave(g) {
  g.waveIndex += 1;
  const round = g.waveIndex + 1;
  const w = g.arena.waves ? g.arena.waves[g.waveIndex] : endlessWave(round, g.arena.seed);
  g.waveLabel = w.label;
  g.spawnQueue = [];
  for (const [type, count] of w.spawns) for (let i = 0; i < count; i++) g.spawnQueue.push(type);
  // deterministic shuffle
  for (let i = g.spawnQueue.length - 1; i > 0; i--) {
    const j = Math.floor(g.rng() * (i + 1));
    [g.spawnQueue[i], g.spawnQueue[j]] = [g.spawnQueue[j], g.spawnQueue[i]];
  }
  g.spawnTimer = 0;
  g.intermission = 0;
  pushEvent(g, "wave", { wave: round, label: w.label, boss: !!w.boss });
}

function spawnEnemy(g, type, x, y) {
  const t = ENEMY_TYPES[type];
  const round = g.waveIndex + 1;
  const scale = g.mode === "endless" ? 1 + Math.max(0, round - 4) * 0.08 : 1;
  const e = {
    id: g.nextId++, type, x, y,
    r: t.r,
    hp: Math.round(t.hp * scale), maxHp: Math.round(t.hp * scale),
    speed: t.speed * (g.mode === "endless" ? 1 + Math.min(0.35, round * 0.015) : 1),
    cd: 40 + Math.floor(g.rng() * 50),
    flash: 0, spawnT: 18, phase: g.rng() * Math.PI * 2,
    kx: 0, ky: 0
  };
  g.enemies.push(e);
  return e;
}

function dropShards(g, e) {
  const n = ENEMY_TYPES[e.type].shards;
  for (let i = 0; i < n; i++) {
    const a = g.rng() * Math.PI * 2;
    const d = 6 + g.rng() * 18;
    g.shards.push({ id: g.nextId++, x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, life: 60 * 14, value: 1 });
  }
}

function killEnemy(g, e) {
  const idx = g.enemies.indexOf(e);
  if (idx < 0) return;
  g.enemies.splice(idx, 1);
  g.stats.kills += 1;
  g.stats.combo += 1;
  g.stats.comboT = 150;
  g.stats.maxCombo = Math.max(g.stats.maxCombo, g.stats.combo);
  const mult = 1 + Math.min(4, Math.floor(g.stats.combo / 5)) * 0.25;
  g.stats.score += Math.round(ENEMY_TYPES[e.type].score * mult);
  dropShards(g, e);
  pushEvent(g, "kill", { x: e.x, y: e.y, kind: e.type });
  if (e.type === "splitter") {
    for (let i = 0; i < 2; i++) {
      const a = g.rng() * Math.PI * 2;
      const m = spawnEnemy(g, "mite", e.x + Math.cos(a) * 16, e.y + Math.sin(a) * 16);
      m.spawnT = 8;
    }
  }
}

function hurtPlayer(g, dmg) {
  const p = g.player;
  if (p.invuln > 0 || p.dashT > 0 || g.status !== "playing") return false;
  p.hp -= dmg;
  p.invuln = PLAYER.hurtInvuln;
  p.flash = 10;
  g.stats.damageTaken += dmg;
  g.stats.combo = 0;
  pushEvent(g, "hurt", { dmg });
  if (p.hp <= 0) {
    p.hp = 0;
    g.status = "lost";
    pushEvent(g, "lost");
  }
  return true;
}

function nearestEnemy(g, x, y) {
  let best = null, bd = Infinity;
  for (const e of g.enemies) {
    if (e.spawnT > 0) continue;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function clampArena(o, r) {
  const p = ARENA.pad;
  o.x = Math.max(p + r, Math.min(ARENA.w - p - r, o.x));
  o.y = Math.max(p + r, Math.min(ARENA.h - p - r, o.y));
}

export function stepGame(g, input = {}) {
  if (g.status !== "playing") return g;
  g.tick += 1;
  g.time = g.tick * DT;
  const p = g.player;
  let mx = Number(input.mx) || 0;
  let my = Number(input.my) || 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }

  // timers
  if (p.dashCd > 0) p.dashCd--;
  if (p.invuln > 0) p.invuln--;
  if (p.flash > 0) p.flash--;
  if (p.fireCd > 0) p.fireCd--;
  if (g.stats.comboT > 0) { g.stats.comboT--; if (g.stats.comboT === 0) g.stats.combo = 0; }

  // dash
  if (input.dash && p.dashCd === 0 && p.dashT === 0) {
    let dx = mx, dy = my;
    if (Math.hypot(dx, dy) < 0.1) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
    const l = Math.hypot(dx, dy) || 1;
    p.dashDx = dx / l; p.dashDy = dy / l;
    p.dashT = PLAYER.dashTicks;
    p.dashCd = PLAYER.dashCooldown;
    g.stats.dashes++;
    pushEvent(g, "dash", { x: p.x, y: p.y });
  }

  if (p.dashT > 0) {
    p.x += p.dashDx * PLAYER.dashSpeed * DT;
    p.y += p.dashDy * PLAYER.dashSpeed * DT;
    p.dashT--;
    p.vx = p.dashDx * PLAYER.dashSpeed; p.vy = p.dashDy * PLAYER.dashSpeed;
  } else {
    p.vx = mx * PLAYER.speed; p.vy = my * PLAYER.speed;
    p.x += p.vx * DT; p.y += p.vy * DT;
  }
  clampArena(p, p.r ?? PLAYER.r);
  if (ml > 0.1) p.face = Math.atan2(my, mx);

  // aim: manual point if provided, otherwise auto-aim nearest crystal hostile
  if (input.manual && Number.isFinite(input.ax) && Number.isFinite(input.ay)) {
    p.aim = Math.atan2(input.ay - p.y, input.ax - p.x);
  } else {
    const t = nearestEnemy(g, p.x, p.y);
    if (t) p.aim = Math.atan2(t.y - p.y, t.x - p.x);
    else if (ml > 0.1) p.aim = Math.atan2(my, mx);
  }

  // fire (auto-fire by default; input.fire === false holds fire)
  const wantFire = input.fire !== false;
  if (wantFire && p.fireCd === 0 && g.enemies.some((e) => e.spawnT <= 0)) {
    p.fireCd = PLAYER.fireEvery;
    g.stats.shots++;
    g.bolts.push({ id: g.nextId++, x: p.x + Math.cos(p.aim) * 20, y: p.y + Math.sin(p.aim) * 20, vx: Math.cos(p.aim) * PLAYER.boltSpeed, vy: Math.sin(p.aim) * PLAYER.boltSpeed, life: 80 });
    pushEvent(g, "shot");
  }

  // waves
  if (g.intermission > 0) {
    g.intermission--;
    if (g.intermission === 0) beginWave(g);
  } else if (g.spawnQueue.length) {
    g.spawnTimer--;
    if (g.spawnTimer <= 0) {
      const batch = g.waveIndex >= 3 ? 2 : 1;
      for (let i = 0; i < batch && g.spawnQueue.length; i++) {
        const type = g.spawnQueue.shift();
        const pos = spawnEdge(g, g.rng);
        spawnEnemy(g, type, pos.x, pos.y);
      }
      g.spawnTimer = 26;
    }
  }

  // enemies
  for (const e of g.enemies) {
    if (e.flash > 0) e.flash--;
    if (e.spawnT > 0) { e.spawnT--; continue; }
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    let vx = 0, vy = 0;
    if (e.type === "spitter") {
      const want = 300;
      const dir = d > want + 40 ? 1 : d < want - 40 ? -1 : 0;
      vx = (dx / d) * dir * e.speed; vy = (dy / d) * dir * e.speed;
      vx += (-dy / d) * e.speed * 0.45; vy += (dx / d) * e.speed * 0.45;
    } else if (e.type === "warden") {
      vx = (dx / d) * e.speed; vy = (dy / d) * e.speed;
    } else {
      const wob = e.type === "mite" ? Math.sin(g.tick * 0.08 + e.phase) * 0.35 : 0;
      vx = (dx / d) * e.speed - (dy / d) * wob * e.speed;
      vy = (dy / d) * e.speed + (dx / d) * wob * e.speed;
    }
    e.x += (vx + e.kx) * DT; e.y += (vy + e.ky) * DT;
    e.kx *= 0.8; e.ky *= 0.8;
    clampArena(e, e.r);

    // shooting
    if (e.type === "spitter" || e.type === "warden") {
      e.cd--;
      if (e.cd <= 0) {
        const t = ENEMY_TYPES[e.type];
        e.cd = t.fireEvery;
        if (e.type === "spitter") {
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          g.ebolts.push({ id: g.nextId++, x: e.x, y: e.y, vx: Math.cos(a) * t.boltSpeed, vy: Math.sin(a) * t.boltSpeed, r: 7, dmg: t.boltDamage, life: 300 });
        } else {
          const n = 12;
          const off = e.phase + g.tick * 0.01;
          for (let i = 0; i < n; i++) {
            const a = off + (i / n) * Math.PI * 2;
            g.ebolts.push({ id: g.nextId++, x: e.x, y: e.y, vx: Math.cos(a) * t.boltSpeed, vy: Math.sin(a) * t.boltSpeed, r: 8, dmg: t.boltDamage, life: 360 });
          }
          if (e.hp < e.maxHp * 0.5 && g.enemies.length < 14) {
            for (let i = 0; i < 2; i++) {
              const a = g.rng() * Math.PI * 2;
              spawnEnemy(g, "mite", e.x + Math.cos(a) * 70, e.y + Math.sin(a) * 70);
            }
          }
        }
        pushEvent(g, "eshoot", { kind: e.type });
      }
    }
  }

  // separation between enemies
  for (let i = 0; i < g.enemies.length; i++) {
    for (let j = i + 1; j < g.enemies.length; j++) {
      const a = g.enemies[i], b = g.enemies[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.01;
      const min = a.r + b.r;
      if (d < min) {
        const push = (min - d) / 2;
        const nx = dx / d, ny = dy / d;
        if (a.type !== "warden") { a.x -= nx * push; a.y -= ny * push; }
        if (b.type !== "warden") { b.x += nx * push; b.y += ny * push; }
      }
    }
  }

  // player bolts
  for (let i = g.bolts.length - 1; i >= 0; i--) {
    const b = g.bolts[i];
    b.x += b.vx * DT; b.y += b.vy * DT; b.life--;
    let dead = b.life <= 0 || b.x < 0 || b.y < 0 || b.x > ARENA.w || b.y > ARENA.h;
    if (!dead) {
      for (const e of g.enemies) {
        if (e.spawnT > 6) continue;
        const rr = e.r + PLAYER.boltR;
        if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 <= rr * rr) {
          e.hp -= PLAYER.boltDamage;
          e.flash = 5;
          const l = Math.hypot(b.vx, b.vy) || 1;
          if (e.type !== "warden" && e.type !== "brute") { e.kx += (b.vx / l) * 140; e.ky += (b.vy / l) * 140; }
          g.stats.hits++;
          dead = true;
          pushEvent(g, "hit", { x: b.x, y: b.y });
          if (e.hp <= 0) killEnemy(g, e);
          break;
        }
      }
    }
    if (dead) g.bolts.splice(i, 1);
  }

  // enemy bolts
  for (let i = g.ebolts.length - 1; i >= 0; i--) {
    const b = g.ebolts[i];
    b.x += b.vx * DT; b.y += b.vy * DT; b.life--;
    let dead = b.life <= 0 || b.x < ARENA.pad - 10 || b.y < ARENA.pad - 10 || b.x > ARENA.w - ARENA.pad + 10 || b.y > ARENA.h - ARENA.pad + 10;
    if (!dead) {
      const rr = b.r + PLAYER.r - 3;
      if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= rr * rr) {
        if (p.dashT > 0) {
          // dash slips through hostile shards untouched
        } else if (hurtPlayer(g, b.dmg)) dead = true;
        else if (p.invuln > 0) dead = true;
      }
    }
    if (dead) g.ebolts.splice(i, 1);
  }

  // contact damage + dash strike
  for (const e of [...g.enemies]) {
    if (e.spawnT > 0) continue;
    const rr = e.r + PLAYER.r;
    if ((p.x - e.x) ** 2 + (p.y - e.y) ** 2 <= rr * rr) {
      if (p.dashT > 0) {
        if (!e.dashHit || e.dashHit !== p.dashCd) {
          e.dashHit = p.dashCd;
          e.hp -= 22;
          e.flash = 6;
          const dx = e.x - p.x, dy = e.y - p.y, l = Math.hypot(dx, dy) || 1;
          if (e.type !== "warden") { e.kx += (dx / l) * 420; e.ky += (dy / l) * 420; }
          pushEvent(g, "dashhit", { x: e.x, y: e.y });
          if (e.hp <= 0) killEnemy(g, e);
        }
      } else {
        hurtPlayer(g, ENEMY_TYPES[e.type].contact);
      }
    }
  }

  // shards
  for (let i = g.shards.length - 1; i >= 0; i--) {
    const s = g.shards[i];
    s.life--;
    const dx = p.x - s.x, dy = p.y - s.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < PLAYER.magnet) {
      const pull = 520 * (1 - d / PLAYER.magnet) + 120;
      s.vx += (dx / d) * pull * DT * 6;
      s.vy += (dy / d) * pull * DT * 6;
    }
    s.vx *= 0.9; s.vy *= 0.9;
    s.x += s.vx * DT; s.y += s.vy * DT;
    if (d < PLAYER.pickup + 6) {
      g.stats.shards += s.value;
      g.stats.score += 5 * s.value;
      pushEvent(g, "shard", { x: s.x, y: s.y });
      g.shards.splice(i, 1);
    } else if (s.life <= 0) g.shards.splice(i, 1);
  }

  if (g.status !== "playing") return g;

  // wave clear
  if (g.intermission === 0 && g.spawnQueue.length === 0 && g.enemies.length === 0) {
    g.wavesCleared = g.waveIndex + 1;
    g.stats.score += 150 + g.wavesCleared * 25;
    // leftover shards are swept to the rider between waves
    for (const s of g.shards) { g.stats.shards += s.value; g.stats.score += 5 * s.value; }
    g.shards = [];
    pushEvent(g, "waveclear", { wave: g.wavesCleared });
    if (g.arena.waves && g.wavesCleared >= g.arena.waves.length) {
      g.status = "won";
      pushEvent(g, "won");
    } else {
      g.intermission = 110;
      p.hp = Math.min(p.maxHp, p.hp + 8);
    }
  }
  return g;
}

// ---------------------------------------------------------------- bot pilot (verification + demo)
export function botInput(g, mem = {}) {
  const p = g.player;
  let rx = 0, ry = 0;
  const threats = [];
  for (const e of g.enemies) {
    if (e.spawnT > 0) continue;
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const range = e.type === "spitter" ? 170 : e.r + 120;
    if (d < range + 160) {
      const w = (range + 160 - d) / (range + 160);
      const k = e.type === "brute" || e.type === "warden" ? 2.2 : 1.4;
      rx += (dx / d) * w * k; ry += (dy / d) * w * k;
    }
    threats.push({ e, d });
  }
  for (const b of g.ebolts) {
    const dx = p.x - b.x, dy = p.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > 190) continue;
    // perpendicular dodge relative to bolt velocity
    const vl = Math.hypot(b.vx, b.vy) || 1;
    const px = -b.vy / vl, py = b.vx / vl;
    const side = (dx * px + dy * py) >= 0 ? 1 : -1;
    const w = (190 - d) / 190;
    rx += px * side * w * 2.4 + (dx / d) * w * 0.6;
    ry += py * side * w * 2.4 + (dy / d) * w * 0.6;
  }
  // wall avoidance
  const m = 120;
  if (p.x < ARENA.pad + m) rx += (ARENA.pad + m - p.x) / m * 1.8;
  if (p.x > ARENA.w - ARENA.pad - m) rx -= (p.x - (ARENA.w - ARENA.pad - m)) / m * 1.8;
  if (p.y < ARENA.pad + m) ry += (ARENA.pad + m - p.y) / m * 1.8;
  if (p.y > ARENA.h - ARENA.pad - m) ry -= (p.y - (ARENA.h - ARENA.pad - m)) / m * 1.8;
  // shard attraction when safe
  const nearest = threats.sort((a, b) => a.d - b.d)[0];
  if (g.shards.length && (!nearest || nearest.d > 230)) {
    let bs = null, bd = Infinity;
    for (const s of g.shards) { const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2; if (d < bd) { bd = d; bs = s; } }
    if (bs) { rx += (bs.x - p.x) / (Math.sqrt(bd) || 1) * 0.9; ry += (bs.y - p.y) / (Math.sqrt(bd) || 1) * 0.9; }
  }
  // drift toward center if idle
  if (Math.hypot(rx, ry) < 0.05) { rx += (ARENA.w / 2 - p.x) / 600; ry += (ARENA.h / 2 - p.y) / 600; }
  const l = Math.hypot(rx, ry);
  let mx = l > 0 ? rx / Math.max(1, l) * Math.min(1, l) : 0;
  let my = l > 0 ? ry / Math.max(1, l) * Math.min(1, l) : 0;
  // quantize to 2 decimals for compact logs
  mx = Math.round(mx * 100) / 100;
  my = Math.round(my * 100) / 100;
  let dash = false;
  const danger = (nearest && nearest.d < nearest.e.r + PLAYER.r + 26) || g.ebolts.some((b) => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 < 60 * 60);
  if (danger && p.dashCd === 0) dash = true;
  return { mx, my, dash, fire: true, manual: false };
}

export function recordTick(log, tick, input) {
  const row = [tick, input.mx || 0, input.my || 0, input.dash ? 1 : 0, input.fire === false ? 0 : 1, input.manual ? 1 : 0, input.manual ? Math.round(input.ax) : 0, input.manual ? Math.round(input.ay) : 0];
  const prev = log.length ? log[log.length - 1] : null;
  if (prev && prev.slice(1).every((v, i) => v === row[i + 1])) return;
  log.push(row);
}

export function sanitizeInputs(raw) {
  if (!Array.isArray(raw)) throw new Error("inputs must be an array");
  if (raw.length > 60000) throw new Error("too many inputs");
  let lastTick = -1;
  return raw.map((row) => {
    if (!Array.isArray(row) || row.length < 4) throw new Error("bad input row");
    const tick = row[0];
    if (!Number.isInteger(tick) || tick < 0 || tick > MAX_TICKS || tick < lastTick) throw new Error("bad input tick");
    lastTick = tick;
    const num = (v, lo, hi) => {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error("bad input value");
      return Math.max(lo, Math.min(hi, n));
    };
    return [tick, num(row[1], -1, 1), num(row[2], -1, 1), row[3] ? 1 : 0, row[4] === 0 ? 0 : 1, row[5] ? 1 : 0, num(row[6] ?? 0, -5000, 5000), num(row[7] ?? 0, -5000, 5000)];
  });
}

function rowToInput(row) {
  return { mx: row[1], my: row[2], dash: !!row[3], fire: row[4] !== 0, manual: !!row[5], ax: row[6], ay: row[7] };
}

export function replayGame(arena, inputs, maxTicks = MAX_TICKS) {
  const g = createGame(arena);
  let idx = 0;
  let cur = { mx: 0, my: 0, dash: false, fire: true, manual: false };
  while (g.status === "playing" && g.tick < maxTicks) {
    const nextTick = g.tick + 1;
    while (idx < inputs.length && inputs[idx][0] <= nextTick) {
      cur = rowToInput(inputs[idx]);
      idx++;
    }
    const step = { ...cur };
    stepGame(g, step);
    cur.dash = false; // dash is edge-triggered per recorded row; held rows are deduped so re-trigger only on new row
    // NOTE: a dash row applies on its tick only.
  }
  return g;
}

export function runBot(arena, maxTicks = MAX_TICKS) {
  const g = createGame(arena);
  const log = [];
  const mem = {};
  while (g.status === "playing" && g.tick < maxTicks) {
    const input = botInput(g, mem);
    recordTick(log, g.tick + 1, input);
    stepGame(g, input);
  }
  return { game: g, log };
}

export function scoreGame(g) {
  const won = g.status === "won";
  const hpFrac = g.player.hp / g.player.maxHp;
  let stars = 0;
  if (won) {
    stars = 1;
    if (hpFrac >= 0.4) stars = 2;
    if (hpFrac >= 0.75 && g.time <= (g.arena.par || 9999) * 1.6) stars = 3;
  } else if (g.mode === "endless") {
    stars = g.wavesCleared >= 10 ? 3 : g.wavesCleared >= 6 ? 2 : g.wavesCleared >= 3 ? 1 : 0;
  } else if (g.mode === "daily") {
    stars = g.wavesCleared >= 3 ? 1 : 0;
  }
  const score = g.stats.score + (won ? Math.round(g.player.hp * 10) : 0);
  return {
    status: g.status,
    won,
    score,
    stars,
    wave: Math.max(0, g.waveIndex + 1),
    wavesCleared: g.wavesCleared,
    kills: g.stats.kills,
    shards: g.stats.shards,
    maxCombo: g.stats.maxCombo,
    dashes: g.stats.dashes,
    hp: Math.round(g.player.hp),
    accuracy: g.stats.shots ? Math.round((g.stats.hits / g.stats.shots) * 100) : 0,
    time: Math.round(g.time * 10) / 10,
    ticks: g.tick
  };
}

export function buildShareCard(dateStr, s) {
  const stars = "◆".repeat(s.stars) + "◇".repeat(Math.max(0, 3 - s.stars));
  return [
    "SPIREBLAST DAILY ARENA " + dateStr,
    stars + "  " + (s.won ? "CLEARED" : "WAVE " + s.wavesCleared),
    "Score " + s.score + " · Shards " + s.shards + " · Combo x" + s.maxCombo,
    "#SpireBlast #SpireLocker"
  ].join("\n");
}
