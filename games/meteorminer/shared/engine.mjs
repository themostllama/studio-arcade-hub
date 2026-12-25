// MeteorMiner engine — deterministic Asteroids-meets-survivor orbital salvage roguelite.
// Isomorphic: runs in Node 24 (server replay + tests) and in the browser (live play).
// Self-contained copies of ForgeKit core PRNG/share-card helpers so the module is
// servable as /shared/engine.mjs and packable by PublishKit without extra imports.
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}
function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], streak = 0, tag = "" }) {
  const k = Math.max(0, Math.min(stars, maxStars));
  const starStr = "\u2605".repeat(k) + "\u2606".repeat(maxStars - k);
  const header = (title + " " + mode + (dateStr ? " " + dateStr : "")).trim();
  const statsParts = [starStr];
  if (score !== undefined && score !== null) statsParts.push("SCORE " + score);
  if (streak > 0) statsParts.push("STREAK " + streak + "d");
  const lines = [header, statsParts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length > 0) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const WORLD_W = 1280;
export const WORLD_H = 800;
export const SHIP_R = 15;
export const CAMPAIGN_BELTS = 6;
export const DAILY_BELTS = 6;
export const ENDLESS_VERIFY_BELTS = 6;

export const BELT_NAMES = [
  "Cinder Shoal",
  "Ochre Drift",
  "Titanium Narrows",
  "Crimson Fracture",
  "Magnetar Wake",
  "Core Salvage Yard"
];

export const UPGRADES = [
  { id: "twin-emitter", name: "Twin Emitter", tag: "LASER", desc: "Mining laser splits to strike 2 rocks at once.", weight: 3 },
  { id: "tri-emitter", name: "Tri-Emitter", tag: "LASER", desc: "Mining laser strikes 3 rocks at once.", weight: 1 },
  { id: "capacitor", name: "Pulse Capacitor", tag: "LASER", desc: "Laser fires 28% faster.", weight: 3 },
  { id: "lance", name: "Focusing Lance", tag: "LASER", desc: "+1 laser damage and +60 beam range.", weight: 3 },
  { id: "magnet-coil", name: "Magnet Coil", tag: "VACUUM", desc: "+45% magnet-vacuum radius.", weight: 3 },
  { id: "tractor", name: "Tractor Turbine", tag: "VACUUM", desc: "Ore is pulled 60% faster.", weight: 2 },
  { id: "plating", name: "Titanium Plating", tag: "HULL", desc: "+25 max hull and repair 25.", weight: 3 },
  { id: "shield-cell", name: "Emerald Shield Cell", tag: "SHIELD", desc: "+1 shield charge (max 3), recharges faster.", weight: 3 },
  { id: "afterburner", name: "Afterburner", tag: "DRIVE", desc: "+18% thrust and +12% top speed.", weight: 2 },
  { id: "gyro", name: "Gyro Stabilizer", tag: "DRIVE", desc: "+30% turn rate, 20% less drift.", weight: 2 },
  { id: "refinery", name: "Ore Refinery", tag: "YIELD", desc: "+1 ore from every rock mined.", weight: 2 },
  { id: "repair-drone", name: "Repair Drone", tag: "HULL", desc: "Repair 6 hull after each belt.", weight: 2 },
  { id: "shockwave", name: "Salvage Shockwave", tag: "NOVA", desc: "Press NOVA to blast nearby rocks (2 charges per belt).", weight: 2 }
];

const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function wrapDelta(d, size) {
  if (d > size / 2) d -= size;
  if (d < -size / 2) d += size;
  return d;
}
function wrapPos(v, size) {
  v %= size;
  if (v < 0) v += size;
  return v;
}
function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function beltSpec(mode, index, rng) {
  const i = index; // 0-based
  const jitter = () => (rng() - 0.5) * 0.3;
  const base = {
    index: i,
    name: mode === "endless" ? "Salvage Belt " + (i + 1) : (BELT_NAMES[i] || "Deep Belt " + (i + 1)),
    duration: Math.round((36 + Math.min(i, 8) * 3) * (1 + jitter() * 0.3)),
    rocks: Math.min(14, 5 + i + Math.floor(i/2)),
    rockSpeed: 66 + i * 10,
    largeShare: Math.min(0.85, 0.45 + i * 0.08),
    aim: Math.min(0.75, 0.35 + i * 0.06),
    mines: i >= 2 ? Math.min(5, i - 1) : 0,
    mineSpeed: 95 + i * 8,
    quota: 10 + i * 4
  };
  if (mode === "daily") {
    base.duration = Math.round(base.duration * (0.92 + rng() * 0.16));
    base.rocks = Math.max(3, base.rocks + (rng() < 0.5 ? -1 : 1) * (rng() < 0.35 ? 1 : 0));
  }
  return base;
}

export function createBeltRun({ mode = "campaign", date = null, seed = null } = {}) {
  let key;
  let seedNum;
  if (mode === "daily") {
    const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : utcDateKey();
    date = d;
    key = "daily:" + d;
    seedNum = dailySeed(d, "meteorminer").seed;
  } else if (mode === "endless") {
    seed = typeof seed === "string" && seed.length ? seed.slice(0, 40) : "salvage";
    key = "endless:" + seed;
    seedNum = hashString("meteorminer::" + seed);
  } else {
    mode = "campaign";
    key = "campaign";
    seedNum = hashString("meteorminer::campaign::v1");
  }
  const rng = mulberry32(seedNum);
  const beltCount = mode === "endless" ? 40 : mode === "daily" ? DAILY_BELTS : CAMPAIGN_BELTS;
  const belts = [];
  for (let i = 0; i < beltCount; i++) belts.push(beltSpec(mode, i, rng));
  return { mode, key, date: mode === "daily" ? date : null, seed: mode === "endless" ? seed : null, seedNum, belts, beltCount: mode === "endless" ? Infinity : beltCount };
}

export function getCampaignRun() { return createBeltRun({ mode: "campaign" }); }
export function getDailyRun(date) { return createBeltRun({ mode: "daily", date }); }
export function getEndlessRun(seed) { return createBeltRun({ mode: "endless", seed }); }

function specFor(def, index) {
  if (index < def.belts.length) return def.belts[index];
  // endless beyond precomputed: derive deterministically
  const rng = mulberry32((def.seedNum ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0);
  return beltSpec("endless", index, rng);
}

export function createState(def) {
  const s = {
    def,
    tick: 0,
    t: 0,
    phase: "belt", // belt | draft | over | won
    belt: 0,
    beltT: 0,
    beltTime: 0,
    rngState: (def.seedNum ^ 0x5bd1e995) >>> 0,
    ship: { x: WORLD_W / 2, y: WORLD_H / 2, vx: 0, vy: 0, a: -Math.PI / 2, inv: 1.5, thrust: false },
    hull: 100,
    maxHull: 100,
    shield: 1,
    shieldMax: 1,
    shieldTimer: 0,
    stats: {
      beams: 1,
      fireRate: 1.5,
      damage: 1,
      range: 235,
      magnet: 120,
      pull: 300,
      thrust: 330,
      maxSpeed: 360,
      turn: 4.2,
      drag: 0.55,
      oreBonus: 0,
      repair: 0,
      shieldRegen: 14,
      nova: 0
    },
    upgrades: [],
    novaCharges: 0,
    rocks: [],
    ore: [],
    mines: [],
    beams: [],
    oreCollected: 0,
    beltOre: 0,
    rocksMined: 0,
    hits: 0,
    score: 0,
    combo: 0,
    comboT: 0,
    maxCombo: 0,
    laserCd: 0,
    nextId: 1,
    spawnT: 0,
    mineT: 0,
    draft: null,
    draftHistory: [],
    beltsCleared: 0,
    held: { left: false, right: false, thrust: false, brake: false },
    events: [],
    lastBeltSummary: null
  };
  startBelt(s, 0);
  return s;
}

function rnd(s) {
  // mulberry32 inline with stored state
  let a = s.rngState | 0;
  a = (a + 0x6d2b79f5) | 0;
  s.rngState = a >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const ROCK = {
  3: { r: 40, hp: 5, ore: 3 },
  2: { r: 26, hp: 3, ore: 2 },
  1: { r: 15, hp: 2, ore: 1 }
};

function spawnRock(s, size, x, y, speedMul = 1) {
  const spec = specFor(s.def, s.belt);
  let ang = rnd(s) * Math.PI * 2;
  const spec0 = specFor(s.def, s.belt);
  if (rnd(s) < (spec0.aim ?? 0.5)) {
    // Most rocks are thrown toward the salvage zone around the ship.
    const tx = s.ship.x + (rnd(s) - 0.5) * 360;
    const ty = s.ship.y + (rnd(s) - 0.5) * 300;
    ang = Math.atan2(wrapDelta(ty - y, WORLD_H), wrapDelta(tx - x, WORLD_W)) + (rnd(s) - 0.5) * 0.35;
  }
  const sp = spec.rockSpeed * (0.7 + rnd(s) * 0.6) * (size === 1 ? 1.35 : size === 2 ? 1.15 : 1) * speedMul;
  const verts = [];
  const n = 9 + Math.floor(rnd(s) * 3);
  for (let i = 0; i < n; i++) verts.push(0.78 + rnd(s) * 0.3);
  s.rocks.push({
    id: s.nextId++,
    size,
    x, y,
    vx: Math.cos(ang) * sp,
    vy: Math.sin(ang) * sp,
    r: ROCK[size].r,
    hp: ROCK[size].hp,
    maxHp: ROCK[size].hp,
    rot: rnd(s) * Math.PI * 2,
    spin: (rnd(s) - 0.5) * 1.6,
    verts,
    flash: 0
  });
}

function edgePoint(s) {
  const side = Math.floor(rnd(s) * 4);
  if (side === 0) return { x: rnd(s) * WORLD_W, y: -30 };
  if (side === 1) return { x: WORLD_W + 30, y: rnd(s) * WORLD_H };
  if (side === 2) return { x: rnd(s) * WORLD_W, y: WORLD_H + 30 };
  return { x: -30, y: rnd(s) * WORLD_H };
}

function startBelt(s, index) {
  s.belt = index;
  s.beltT = 0;
  s.beltOre = 0;
  s.phase = "belt";
  s.rocks = [];
  s.mines = [];
  s.beams = [];
  const spec = specFor(s.def, index);
  s.beltTime = spec.duration;
  s.novaCharges = s.stats.nova;
  s.ship.x = WORLD_W / 2;
  s.ship.y = WORLD_H / 2;
  s.ship.vx = 0;
  s.ship.vy = 0;
  s.ship.inv = 1.6;
  for (let i = 0; i < spec.rocks; i++) {
    const p = edgePoint(s);
    spawnRock(s, rnd(s) < spec.largeShare ? 3 : 2, p.x, p.y);
  }
  s.spawnT = 4;
  s.mineT = 5;
}

function spawnMine(s) {
  const spec = specFor(s.def, s.belt);
  const p = edgePoint(s);
  const dx = wrapDelta(s.ship.x - p.x, WORLD_W);
  const dy = wrapDelta(s.ship.y - p.y, WORLD_H);
  const ang = Math.atan2(dy, dx) + (rnd(s) - 0.5) * 0.5;
  const sp = spec.mineSpeed * (0.85 + rnd(s) * 0.3);
  s.mines.push({ id: s.nextId++, x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 11, life: 16, rot: 0 });
}

function dropOre(s, x, y, count) {
  for (let i = 0; i < count; i++) {
    const a = rnd(s) * Math.PI * 2;
    const sp = 30 + rnd(s) * 50;
    s.ore.push({ id: s.nextId++, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, value: 1, life: 22, spin: rnd(s) * 6 });
  }
}

function destroyRock(s, rock, queue) {
  s.rocksMined++;
  s.combo++;
  s.comboT = 2.6;
  if (s.combo > s.maxCombo) s.maxCombo = s.combo;
  const mult = 1 + Math.min(4, Math.floor(s.combo / 5)) * 0.25;
  s.score += Math.round((4 - rock.size) * 15 * mult) + rock.size * 5;
  dropOre(s, rock.x, rock.y, ROCK[rock.size].ore + s.stats.oreBonus);
  if (rock.size > 1) {
    const kids = rock.size === 3 ? 2 : 2;
    for (let k = 0; k < kids; k++) {
      queue.push({ size: rock.size - 1, x: rock.x, y: rock.y });
    }
  }
  s.events.push({ type: "break", x: rock.x, y: rock.y, size: rock.size });
}

function damageShip(s, amount, source) {
  if (s.ship.inv > 0) return;
  if (s.shield > 0) {
    s.shield--;
    s.shieldTimer = 0;
    s.ship.inv = 1.1;
    s.events.push({ type: "shield", x: s.ship.x, y: s.ship.y });
    return;
  }
  s.hull -= amount;
  s.hits++;
  s.combo = 0;
  s.ship.inv = 1.3;
  s.events.push({ type: "hit", x: s.ship.x, y: s.ship.y, source });
  if (s.hull <= 0) {
    s.hull = 0;
    s.phase = "over";
    s.events.push({ type: "dead" });
  }
}

function offerDraft(s) {
  // deterministic 3 distinct offers, weighted, excluding maxed upgrades
  const pool = UPGRADES.filter((u) => {
    const count = s.upgrades.filter((x) => x === u.id).length;
    if (u.id === "tri-emitter") return s.stats.beams === 2 && count === 0;
    if (u.id === "twin-emitter") return s.stats.beams === 1;
    if (u.id === "shield-cell") return s.shieldMax < 3;
    if (u.id === "shockwave") return count === 0;
    return count < 3;
  });
  const picks = [];
  const avail = pool.slice();
  while (picks.length < 3 && avail.length) {
    const total = avail.reduce((a, u) => a + u.weight, 0);
    let r = rnd(s) * total;
    let idx = 0;
    for (; idx < avail.length - 1; idx++) {
      r -= avail[idx].weight;
      if (r <= 0) break;
    }
    picks.push(avail[idx].id);
    avail.splice(idx, 1);
  }
  s.draft = picks;
  s.phase = "draft";
}

export function applyUpgrade(s, id) {
  const st = s.stats;
  switch (id) {
    case "twin-emitter": st.beams = Math.max(st.beams, 2); break;
    case "tri-emitter": st.beams = 3; break;
    case "capacitor": st.fireRate *= 1.28; break;
    case "lance": st.damage += 1; st.range += 60; break;
    case "magnet-coil": st.magnet *= 1.45; break;
    case "tractor": st.pull *= 1.6; break;
    case "plating": s.maxHull += 25; s.hull = Math.min(s.maxHull, s.hull + 25); break;
    case "shield-cell": s.shieldMax = Math.min(3, s.shieldMax + 1); s.shield = s.shieldMax; st.shieldRegen = Math.max(7, st.shieldRegen - 2); break;
    case "afterburner": st.thrust *= 1.18; st.maxSpeed *= 1.12; break;
    case "gyro": st.turn *= 1.3; st.drag *= 1.2; break;
    case "refinery": st.oreBonus += 1; break;
    case "repair-drone": st.repair += 6; break;
    case "shockwave": st.nova = 2; s.novaCharges = 2; break;
  }
  s.upgrades.push(id);
}

export function draftInfo(s) {
  return (s.draft || []).map((id) => ({ ...UPGRADE_BY_ID[id] }));
}

function finishBelt(s) {
  s.beltsCleared++;
  const bonusOre = s.beltOre >= specFor(s.def, s.belt).quota ? 150 : 0;
  const timeBonus = Math.round(s.hull);
  s.score += 200 + s.belt * 60 + bonusOre + timeBonus;
  if (s.stats.repair) s.hull = Math.min(s.maxHull, s.hull + s.stats.repair);
  s.shield = s.shieldMax;
  s.lastBeltSummary = { belt: s.belt, ore: s.beltOre, quota: specFor(s.def, s.belt).quota };
  s.ore = [];
  const last = s.def.mode !== "endless" && s.belt + 1 >= s.def.beltCount;
  if (last) {
    s.phase = "won";
    s.score += Math.round(s.hull * 5);
    s.events.push({ type: "won" });
    return;
  }
  offerDraft(s);
}

export function chooseDraft(s, pick) {
  if (s.phase !== "draft") return false;
  const idx = Math.max(0, Math.min(2, pick | 0));
  const id = s.draft[idx] ?? s.draft[0];
  applyUpgrade(s, id);
  s.draftHistory.push({ belt: s.belt, id });
  s.draft = null;
  startBelt(s, s.belt + 1);
  s.events.push({ type: "upgrade", id });
  return true;
}

function fireNova(s) {
  if (s.phase !== "belt" || s.novaCharges <= 0) return;
  s.novaCharges--;
  const queue = [];
  for (const r of s.rocks) {
    const dx = wrapDelta(r.x - s.ship.x, WORLD_W);
    const dy = wrapDelta(r.y - s.ship.y, WORLD_H);
    if (Math.hypot(dx, dy) < 190 + r.r) {
      r.hp -= 3;
      r.flash = 0.12;
    }
  }
  for (const m of s.mines) {
    const dx = wrapDelta(m.x - s.ship.x, WORLD_W);
    const dy = wrapDelta(m.y - s.ship.y, WORLD_H);
    if (Math.hypot(dx, dy) < 210) m.life = 0;
  }
  s.mines = s.mines.filter((m) => m.life > 0);
  resolveDead(s);
  s.events.push({ type: "nova", x: s.ship.x, y: s.ship.y });
}

function resolveDead(s) {
  const queue = [];
  const alive = [];
  for (const r of s.rocks) {
    if (r.hp <= 0) destroyRock(s, r, queue);
    else alive.push(r);
  }
  s.rocks = alive;
  for (const q of queue) spawnRock(s, q.size, q.x, q.y, 1.1);
}

function fireLasers(s) {
  const st = s.stats;
  const targets = [];
  for (const r of s.rocks) {
    const dx = wrapDelta(r.x - s.ship.x, WORLD_W);
    const dy = wrapDelta(r.y - s.ship.y, WORLD_H);
    const d = Math.hypot(dx, dy);
    if (d <= st.range + r.r) targets.push({ r, d });
  }
  for (const m of s.mines) {
    const dx = wrapDelta(m.x - s.ship.x, WORLD_W);
    const dy = wrapDelta(m.y - s.ship.y, WORLD_H);
    const d = Math.hypot(dx, dy);
    if (d <= st.range) targets.push({ m, d: d * 0.8 });
  }
  if (!targets.length) return false;
  targets.sort((a, b) => a.d - b.d || ((a.r || a.m).id - (b.r || b.m).id));
  const n = Math.min(st.beams, targets.length);
  for (let i = 0; i < n; i++) {
    const t = targets[i];
    if (t.r) {
      t.r.hp -= st.damage;
      t.r.flash = 0.1;
      s.beams.push({ x: t.r.x, y: t.r.y, life: 0.4 });
    } else {
      t.m.life = 0;
      s.score += 25;
      s.beams.push({ x: t.m.x, y: t.m.y, life: 0.4, mine: true });
    }
  }
  s.mines = s.mines.filter((m) => m.life > 0);
  resolveDead(s);
  s.events.push({ type: "laser" });
  return true;
}

export function stepState(s, input = null) {
  if (s.phase === "over" || s.phase === "won") return s;
  if (input) {
    if (typeof input.left === "boolean") s.held.left = input.left;
    if (typeof input.right === "boolean") s.held.right = input.right;
    if (typeof input.thrust === "boolean") s.held.thrust = input.thrust;
    if (typeof input.brake === "boolean") s.held.brake = input.brake;
    if (input.nova) fireNova(s);
    if (s.phase === "draft" && Number.isInteger(input.pick)) chooseDraft(s, input.pick);
  }
  if (s.phase === "draft") {
    // Draft pauses the belt. Auto-pick after 45s of ticks keeps replays finite.
    s.draftWait = (s.draftWait || 0) + 1;
    if (s.draftWait > 45 * TICK_HZ) { s.draftWait = 0; chooseDraft(s, 0); }
    s.tick++;
    return s;
  }
  s.draftWait = 0;
  const dt = DT;
  const st = s.stats;
  const ship = s.ship;
  s.tick++;
  s.t += dt;
  s.beltT += dt;
  if (ship.inv > 0) ship.inv -= dt;
  if (s.comboT > 0) { s.comboT -= dt; if (s.comboT <= 0) s.combo = 0; }

  // ship controls: rotate + thrust along facing (360 drift)
  if (s.held.left) ship.a -= st.turn * dt;
  if (s.held.right) ship.a += st.turn * dt;
  ship.thrust = false;
  if (s.held.thrust) {
    ship.vx += Math.cos(ship.a) * st.thrust * dt;
    ship.vy += Math.sin(ship.a) * st.thrust * dt;
    ship.thrust = true;
  }
  if (s.held.brake) {
    ship.vx += -Math.cos(ship.a) * st.thrust * 0.55 * dt;
    ship.vy += -Math.sin(ship.a) * st.thrust * 0.55 * dt;
  }
  const sp = Math.hypot(ship.vx, ship.vy);
  if (sp > st.maxSpeed) { ship.vx *= st.maxSpeed / sp; ship.vy *= st.maxSpeed / sp; }
  const drag = Math.exp(-st.drag * dt * (s.held.brake ? 2.4 : 1));
  ship.vx *= drag;
  ship.vy *= drag;
  ship.x = wrapPos(ship.x + ship.vx * dt, WORLD_W);
  ship.y = wrapPos(ship.y + ship.vy * dt, WORLD_H);

  // shield recharge
  if (s.shield < s.shieldMax) {
    s.shieldTimer += dt;
    if (s.shieldTimer >= st.shieldRegen) { s.shield++; s.shieldTimer = 0; s.events.push({ type: "recharge" }); }
  }

  // rocks
  for (const r of s.rocks) {
    r.x = wrapPos(r.x + r.vx * dt, WORLD_W);
    r.y = wrapPos(r.y + r.vy * dt, WORLD_H);
    r.rot += r.spin * dt;
    if (r.flash > 0) r.flash -= dt;
  }
  // mines home gently
  for (const m of s.mines) {
    const dx = wrapDelta(ship.x - m.x, WORLD_W);
    const dy = wrapDelta(ship.y - m.y, WORLD_H);
    const want = Math.atan2(dy, dx);
    const cur = Math.atan2(m.vy, m.vx);
    const na = cur + Math.max(-1.2 * dt, Math.min(1.2 * dt, angDiff(cur, want)));
    const spd = Math.hypot(m.vx, m.vy);
    m.vx = Math.cos(na) * spd;
    m.vy = Math.sin(na) * spd;
    m.x = wrapPos(m.x + m.vx * dt, WORLD_W);
    m.y = wrapPos(m.y + m.vy * dt, WORLD_H);
    m.life -= dt;
    m.rot += dt * 3;
  }
  s.mines = s.mines.filter((m) => m.life > 0);

  // auto laser
  s.laserCd -= dt;
  if (s.laserCd <= 0) {
    if (fireLasers(s)) s.laserCd = 1 / st.fireRate;
    else s.laserCd = 0.05;
  }
  for (const b of s.beams) b.life -= dt;
  s.beams = s.beams.filter((b) => b.life > 0);

  // ore magnet vacuum
  for (const o of s.ore) {
    const dx = wrapDelta(ship.x - o.x, WORLD_W);
    const dy = wrapDelta(ship.y - o.y, WORLD_H);
    const d = Math.hypot(dx, dy);
    o.spin += dt * 4;
    if (d < st.magnet) {
      const pull = st.pull * (1.2 - d / st.magnet * 0.6);
      o.vx += (dx / (d || 1)) * pull * dt * 3;
      o.vy += (dy / (d || 1)) * pull * dt * 3;
      o.magnetized = true;
    } else {
      o.vx *= 0.985;
      o.vy *= 0.985;
      o.magnetized = false;
    }
    const osp = Math.hypot(o.vx, o.vy);
    if (osp > 520) { o.vx *= 520 / osp; o.vy *= 520 / osp; }
    o.x = wrapPos(o.x + o.vx * dt, WORLD_W);
    o.y = wrapPos(o.y + o.vy * dt, WORLD_H);
    o.life -= dt;
    if (d < SHIP_R + 10) {
      o.collected = true;
      s.oreCollected += o.value;
      s.beltOre += o.value;
      s.score += 10 * o.value;
      s.events.push({ type: "ore", x: o.x, y: o.y });
    }
  }
  s.ore = s.ore.filter((o) => !o.collected && o.life > 0);

  // collisions
  for (const r of s.rocks) {
    const dx = wrapDelta(r.x - ship.x, WORLD_W);
    const dy = wrapDelta(r.y - ship.y, WORLD_H);
    const d = Math.hypot(dx, dy);
    if (d < r.r * 0.86 + SHIP_R) {
      damageShip(s, r.size === 3 ? 34 : r.size === 2 ? 24 : 16, "rock");
      // bounce ship away
      const nx = dx / (d || 1), ny = dy / (d || 1);
      ship.vx -= nx * 160;
      ship.vy -= ny * 160;
      if (s.phase !== "belt") return s;
    }
  }
  for (const m of s.mines) {
    const dx = wrapDelta(m.x - ship.x, WORLD_W);
    const dy = wrapDelta(m.y - ship.y, WORLD_H);
    if (Math.hypot(dx, dy) < m.r + SHIP_R) {
      m.life = 0;
      damageShip(s, 28, "mine");
      if (s.phase !== "belt") return s;
    }
  }
  s.mines = s.mines.filter((m) => m.life > 0);

  // spawning pressure
  const spec = specFor(s.def, s.belt);
  s.spawnT -= dt;
  if (s.spawnT <= 0) {
    s.spawnT = Math.max(1.5, 4.2 - s.belt * 0.3);
    if (s.rocks.length < spec.rocks + 10) {
      const p = edgePoint(s);
      spawnRock(s, rnd(s) < spec.largeShare ? 3 : 2, p.x, p.y);
    }
  }
  if (spec.mines > 0) {
    s.mineT -= dt;
    if (s.mineT <= 0) {
      s.mineT = Math.max(1.8, 5.5 - spec.mines * 0.55);
      if (s.mines.length < spec.mines) spawnMine(s);
    }
  }

  if (s.beltT >= s.beltTime) finishBelt(s);
  return s;
}

export function sanitizeInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 60000) throw new Error("too many inputs");
  const out = [];
  let last = -1;
  for (const e of inputs) {
    if (!e || typeof e !== "object") throw new Error("invalid input event");
    const tick = e.tick;
    if (!Number.isInteger(tick) || tick < 0 || tick > 60 * 60 * 40) throw new Error("invalid tick");
    if (tick < last) throw new Error("inputs must be ordered by tick");
    last = tick;
    const ev = { tick };
    for (const k of ["left", "right", "thrust", "brake", "nova"]) if (typeof e[k] === "boolean") ev[k] = e[k];
    if (e.pick !== undefined) {
      if (!Number.isInteger(e.pick) || e.pick < 0 || e.pick > 2) throw new Error("invalid pick");
      ev.pick = e.pick;
    }
    out.push(ev);
  }
  return out;
}

export function simulate(def, inputs, { maxTicks = 60 * 60 * 25 } = {}) {
  const s = createState(def);
  const list = inputs || [];
  let i = 0;
  while (s.phase !== "over" && s.phase !== "won" && s.tick < maxTicks) {
    let merged = null;
    while (i < list.length && list[i].tick <= s.tick) {
      merged = Object.assign(merged || {}, list[i]);
      i++;
    }
    // picks only apply on the tick they were issued
    if (merged && merged.pick !== undefined && list) {
      // ok
    }
    stepState(s, merged);
    s.events.length = 0;
  }
  return s;
}

export function scoreRun(def, s) {
  const cleared = s.phase === "won";
  const belts = s.beltsCleared;
  let stars = 0;
  if (cleared) {
    stars = 1;
    if (s.hull >= s.maxHull * 0.4) stars = 2;
    if (s.hull >= s.maxHull * 0.75 && s.hits <= 4) stars = 3;
  } else if (def.mode === "endless" && belts >= 3) {
    stars = belts >= 8 ? 3 : belts >= 5 ? 2 : 1;
  }
  return {
    score: Math.round(s.score),
    cleared,
    dead: s.phase === "over",
    beltsCleared: belts,
    ore: s.oreCollected,
    rocksMined: s.rocksMined,
    hull: Math.round(s.hull),
    maxHull: s.maxHull,
    hits: s.hits,
    maxCombo: s.maxCombo,
    time: Math.round(s.t * 10) / 10,
    stars,
    upgrades: s.upgrades.slice(),
    phase: s.phase
  };
}

export function buildShareCard(date, def, s, scoring, streak = 0) {
  const rows = [];
  const total = def.mode === "endless" ? Math.max(6, scoring.beltsCleared) : def.beltCount;
  let row = "";
  for (let i = 0; i < total; i++) {
    row += i < scoring.beltsCleared ? "🟧" : "⬛";
    if ((i + 1) % 6 === 0) { rows.push(row); row = ""; }
  }
  if (row) rows.push(row);
  rows.push("ORE " + scoring.ore + " · HULL " + scoring.hull + "/" + scoring.maxHull + " · COMBO x" + scoring.maxCombo);
  return formatShareCard({
    title: "METEORMINER",
    dateStr: def.mode === "daily" ? date : null,
    mode: def.mode === "daily" ? "DAILY BELT" : def.mode.toUpperCase(),
    score: scoring.score,
    stars: scoring.stars,
    gridRows: rows,
    streak,
    tag: "meteorminer · orbital salvage"
  });
}

// ---- Certified autopilot (used by verify + demo captures) ----
const UPGRADE_PRIORITY = ["tri-emitter", "twin-emitter", "lance", "capacitor", "shield-cell", "plating", "magnet-coil", "shockwave", "repair-drone", "tractor", "gyro", "afterburner", "refinery"];

export function autopilotDecide(s) {
  if (s.phase === "draft") {
    let best = 0;
    let bestRank = 99;
    s.draft.forEach((id, i) => {
      const r = UPGRADE_PRIORITY.indexOf(id);
      if (r < bestRank) { bestRank = r; best = i; }
    });
    return { pick: best };
  }
  const ship = s.ship;
  // potential field: flee rocks & mines, seek ore
  let fx = 0, fy = 0;
  let danger = 0;
  for (const r of s.rocks) {
    const dx = wrapDelta(r.x - ship.x, WORLD_W);
    const dy = wrapDelta(r.y - ship.y, WORLD_H);
    // predict 0.7s ahead
    const px = dx + (r.vx - ship.vx) * 0.7;
    const py = dy + (r.vy - ship.vy) * 0.7;
    const d = Math.hypot(px, py) || 1;
    const rad = 150 + r.r;
    if (d < rad) {
      const w = ((rad - d) / rad) * (r.size + 1) * 2.2;
      fx -= (px / d) * w;
      fy -= (py / d) * w;
      danger += w;
    }
  }
  for (const m of s.mines) {
    const dx = wrapDelta(m.x - ship.x, WORLD_W);
    const dy = wrapDelta(m.y - ship.y, WORLD_H);
    const px = dx + (m.vx - ship.vx) * 0.9;
    const py = dy + (m.vy - ship.vy) * 0.9;
    const d = Math.hypot(px, py) || 1;
    if (d < 230) {
      const w = ((230 - d) / 230) * 7;
      fx -= (px / d) * w;
      fy -= (py / d) * w;
      danger += w;
    }
  }
  let bestOre = null, bd = 1e9;
  for (const o of s.ore) {
    const dx = wrapDelta(o.x - ship.x, WORLD_W);
    const dy = wrapDelta(o.y - ship.y, WORLD_H);
    const d = Math.hypot(dx, dy);
    if (d < bd) { bd = d; bestOre = { dx, dy, d }; }
  }
  if (bestOre && danger < 1.2) {
    const w = 1.4;
    fx += (bestOre.dx / (bestOre.d || 1)) * w;
    fy += (bestOre.dy / (bestOre.d || 1)) * w;
  }
  // keep away from edges? world wraps, so no edges.
  // center bias slight to avoid camping? none
  const speed = Math.hypot(ship.vx, ship.vy);
  // anticipate own drift: desired direction
  const mag = Math.hypot(fx, fy);
  const out = { left: false, right: false, thrust: false, brake: false };
  if (s.novaCharges > 0 && danger > 6) out.nova = true;
  if (mag < 0.05) {
    if (speed > 60) out.brake = true;
    return out;
  }
  // steer so velocity matches desired: face desired direction
  const desired = Math.atan2(fy, fx);
  const diff = angDiff(ship.a, desired);
  if (diff > 0.08) out.right = true;
  else if (diff < -0.08) out.left = true;
  const aligned = Math.abs(diff) < 0.5;
  // velocity along desired
  const vAlong = ship.vx * Math.cos(desired) + ship.vy * Math.sin(desired);
  if (aligned && vAlong < (danger > 1 ? 230 : 150)) out.thrust = true;
  if (!aligned && speed > 140 && danger > 2) out.brake = true;
  return out;
}

export function planAutopilot(def, { maxTicks = 60 * 60 * 25 } = {}) {
  const s = createState(def);
  const inputs = [];
  let prev = { left: false, right: false, thrust: false, brake: false };
  while (s.phase !== "over" && s.phase !== "won" && s.tick < maxTicks) {
    const d = autopilotDecide(s);
    let ev = null;
    if (d.pick !== undefined) {
      ev = { tick: s.tick, pick: d.pick };
    } else {
      for (const k of ["left", "right", "thrust", "brake"]) {
        if (d[k] !== prev[k]) { ev = ev || { tick: s.tick }; ev[k] = d[k]; prev[k] = d[k]; }
      }
      if (d.nova) { ev = ev || { tick: s.tick }; ev.nova = true; }
    }
    if (ev) inputs.push(ev);
    stepState(s, d.pick !== undefined ? { pick: d.pick } : d.nova ? { ...d } : d);
    s.events.length = 0;
  }
  return { inputs, state: s, scoring: scoreRun(def, s) };
}

export function checksumState(s) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return [s.tick, s.phase, s.belt, r(s.ship.x), r(s.ship.y), r(s.hull), s.oreCollected, Math.round(s.score), s.rocks.length, s.upgrades.join(",")].join("|");
}
