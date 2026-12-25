// KombatDojo — deterministic isomorphic side-view wave-counter brawler engine.
// Shared by the Node server (authoritative replay) and the browser client.

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const SPAWN_DIST = 560;
export const INNER = 44; // enemy reaches the master inside this distance
export const OUTER = 156; // strike range outer edge
export const WEAPON_OUTER = 184;
export const WEAPON_LETHAL = 62;
export const LIVES = 3;
export const HITSTOP_FINISHER = 16;
export const HITSTOP_HIT = 4;

export const ENEMY_TYPES = {
  initiate: { hp: 1, speed: 1.0, label: "Initiate", base: 100 },
  armored: { hp: 2, speed: 0.82, label: "Armored Guard", base: 180 },
  blade: { hp: 1, speed: 0.95, label: "Blade Adept", base: 240 },
  master: { hp: 3, speed: 0.7, label: "Rival Master", base: 600 }
};

// ---------------------------------------------------------------- PRNG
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

// ---------------------------------------------------------------- Scrolls
export const CAMPAIGN = [
  { id: 1, num: "I", name: "Paper Gate", kanji: "門", brief: "Initiates rush the gate. One clean counter each.", speed: 96, waves: 3, perWave: 6, mix: { initiate: 1 }, gap: 78, par: 34 },
  { id: 2, num: "II", name: "Ink Courtyard", kanji: "庭", brief: "Armored guards shrug off the first strike. Hit twice.", speed: 104, waves: 3, perWave: 7, mix: { initiate: 0.7, armored: 0.3 }, gap: 74, par: 40 },
  { id: 3, num: "III", name: "Lantern Hall", kanji: "灯", brief: "Blade adepts guard with raised steel. Strike only while their stance is open.", speed: 110, waves: 3, perWave: 8, mix: { initiate: 0.55, armored: 0.2, blade: 0.25 }, gap: 70, par: 46 },
  { id: 4, num: "IV", name: "Crimson Bridge", kanji: "橋", brief: "Both banks attack at once. Split your hands.", speed: 120, waves: 4, perWave: 8, mix: { initiate: 0.45, armored: 0.28, blade: 0.27 }, gap: 62, duel: 0.35, par: 58 },
  { id: 5, num: "V", name: "Bell Tower", kanji: "鐘", brief: "Dense ranks, fast feet, armored fronts.", speed: 132, waves: 4, perWave: 9, mix: { initiate: 0.38, armored: 0.34, blade: 0.28 }, gap: 56, duel: 0.4, par: 66 },
  { id: 6, num: "VI", name: "Master Chamber", kanji: "師", brief: "The rival master takes three counters and brings the whole school.", speed: 140, waves: 4, perWave: 9, mix: { initiate: 0.34, armored: 0.33, blade: 0.33 }, gap: 54, duel: 0.45, master: true, par: 76 }
];

export function getCampaignScroll(id) {
  const s = CAMPAIGN.find((c) => c.id === Number(id));
  return s || null;
}

function pickType(rng, mix) {
  const r = rng();
  let acc = 0;
  for (const k of ["initiate", "armored", "blade"]) {
    acc += mix[k] || 0;
    if (r < acc) return k;
  }
  return "initiate";
}

// Build a wave list: [{ label, spawns: [{ at, side, type }] }]
function buildWaves({ rng, waves, perWave, mix, gap, speed, duel = 0, master = false, ramp = 0 }) {
  const out = [];
  for (let w = 0; w < waves; w++) {
    const spawns = [];
    let t = 50;
    const count = perWave + Math.floor(w * 0.5);
    const waveSpeed = speed * (1 + ramp * w);
    for (let i = 0; i < count; i++) {
      const type = pickType(rng, mix);
      const side = rng() < 0.5 ? -1 : 1;
      spawns.push({ at: t, side, type });
      // occasional paired duel from the opposite side
      if (duel && rng() < duel && i > 0) spawns.push({ at: t + 4, side: -side, type: rng() < 0.6 ? "initiate" : type });
      const extra = type === "armored" ? 22 : type === "blade" ? 18 : 0;
      t += Math.max(34, Math.round(gap * (0.85 + rng() * 0.3))) + extra;
    }
    if (master && w === waves - 1) {
      spawns.push({ at: t + 30, side: rng() < 0.5 ? -1 : 1, type: "master" });
    }
    out.push({ label: "Wave " + (w + 1), speed: waveSpeed, spawns });
  }
  return out;
}

export function resolveScroll({ mode = "campaign", id = 1, date, seed = "survival" } = {}) {
  if (mode === "daily") {
    const dateStr = date || utcDateKey();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("date must be YYYY-MM-DD");
    const rng = mulberry32(hashString("kombatdojo-kata-" + dateStr));
    const dayNum = Math.floor(Date.parse(dateStr + "T00:00:00Z") / 86400000);
    const speed = 108 + (dayNum % 5) * 5;
    const waves = buildWaves({ rng, waves: 4, perWave: 8, mix: { initiate: 0.45, armored: 0.28, blade: 0.27 }, gap: 64, speed, duel: 0.3 });
    return { mode, key: "daily-" + dateStr, date: dateStr, id: null, name: "Daily Kata", kanji: "型", brief: "One seeded kata per UTC day.", par: 60, waves, endless: false };
  }
  if (mode === "endless") {
    const s = String(seed || "survival").slice(0, 32);
    return { mode, key: "endless-" + s, seed: s, id: null, name: "Endless Survival", kanji: "無", brief: "The school never stops coming.", par: 0, waves: [], endless: true };
  }
  const spec = getCampaignScroll(id);
  if (!spec) throw new Error("Unknown scroll");
  const rng = mulberry32(hashString("kombatdojo-scroll-" + spec.id));
  const waves = buildWaves({ rng, waves: spec.waves, perWave: spec.perWave, mix: spec.mix, gap: spec.gap, speed: spec.speed, duel: spec.duel || 0, master: !!spec.master });
  return { mode: "campaign", key: "scroll-" + spec.id, id: spec.id, name: spec.name, kanji: spec.kanji, brief: spec.brief, par: spec.par, waves, endless: false };
}

export function endlessWave(scroll, w) {
  const rng = mulberry32(hashString("kombatdojo-endless-" + scroll.seed + "-" + w));
  const speed = Math.min(190, 100 + w * 6);
  const armored = Math.min(0.4, 0.08 + w * 0.035);
  const blade = w < 1 ? 0 : Math.min(0.36, 0.06 + w * 0.03);
  const mix = { armored, blade, initiate: 1 - armored - blade };
  return buildWaves({ rng, waves: 1, perWave: Math.min(16, 6 + w), mix, gap: Math.max(44, 76 - w * 3), speed, duel: Math.min(0.55, w * 0.06), master: w > 0 && w % 5 === 4 })[0];
}

// ---------------------------------------------------------------- Battle
export function createBattle(scroll) {
  const b = {
    scroll,
    tick: 0,
    status: "fighting",
    lives: LIVES,
    score: 0,
    chain: 0,
    bestChain: 0,
    mult: 1,
    hitsTaken: 0,
    whiffs: 0,
    blocks: 0,
    counters: 0,
    kills: 0,
    finishers: 0,
    waveIndex: 0,
    wavesCleared: 0,
    wave: null,
    spawnCursor: 0,
    waveStartTick: 0,
    intermission: 0,
    enemies: [],
    nextId: 1,
    facing: 1,
    pose: 0,
    poseSide: 1,
    hitstop: 0,
    invuln: 0,
    recoverL: 0,
    recoverR: 0,
    slowmo: 0,
    shake: 0,
    events: []
  };
  startWave(b, 0);
  return b;
}

function startWave(b, idx) {
  b.waveIndex = idx;
  b.wave = b.scroll.endless ? endlessWave(b.scroll, idx) : b.scroll.waves[idx];
  b.spawnCursor = 0;
  b.waveStartTick = b.tick;
}

function spawnEnemy(b, s) {
  const def = ENEMY_TYPES[s.type];
  const speed = b.wave.speed * def.speed * (s.type === "master" ? 1 : 0.94 + ((b.nextId * 37) % 13) / 100);
  b.enemies.push({
    id: b.nextId++,
    type: s.type,
    side: s.side,
    dist: SPAWN_DIST,
    hp: def.hp,
    maxHp: def.hp,
    speed,
    stagger: 0,
    phase: (b.nextId * 11) % 48,
    flash: 0,
    born: b.tick
  });
}

export function bladeStance(e, tick) {
  if (e.type !== "blade") return "open";
  return (tick + e.phase) % 48 < 22 ? "guard" : "open";
}

export function strikeOuter(e) {
  return e.type === "blade" ? WEAPON_OUTER : OUTER;
}
export function lethalDist(e) {
  return e.type === "blade" ? WEAPON_LETHAL : INNER;
}

function multiplierFor(chain) {
  return Math.min(8, 1 + Math.floor(chain / 5));
}

function pushEvent(b, ev) {
  b.events.push({ tick: b.tick, ...ev });
  if (b.events.length > 40) b.events.shift();
}

function killEnemy(b, e, finisher) {
  b.enemies = b.enemies.filter((x) => x !== e);
  b.kills++;
  const def = ENEMY_TYPES[e.type];
  b.score += def.base * b.mult;
  if (finisher) {
    b.finishers++;
    b.hitstop = Math.max(b.hitstop, HITSTOP_FINISHER);
    b.slowmo = 36;
    b.shake = 10;
    pushEvent(b, { kind: "finisher", side: e.side, type: e.type, dist: e.dist });
  } else {
    b.hitstop = Math.max(b.hitstop, HITSTOP_HIT);
    b.shake = Math.max(b.shake, 4);
    pushEvent(b, { kind: "kill", side: e.side, type: e.type, dist: e.dist });
  }
}

function applyStrike(b, side) {
  if (b.status !== "fighting") return;
  const rec = side < 0 ? "recoverL" : "recoverR";
  b.facing = side;
  b.poseSide = side;
  if (b[rec] > 0) return;
  // nearest enemy on that side inside strike range
  let target = null;
  for (const e of b.enemies) {
    if (e.side !== side) continue;
    if (e.dist > strikeOuter(e) || e.dist <= lethalDist(e) - 6) continue;
    if (!target || e.dist < target.dist) target = e;
  }
  b.pose = 10;
  if (!target) {
    b.whiffs++;
    b.chain = 0;
    b.mult = 1;
    b[rec] = 14;
    pushEvent(b, { kind: "whiff", side });
    return;
  }
  if (target.type === "blade" && bladeStance(target, b.tick) === "guard") {
    b.blocks++;
    b.chain = 0;
    b.mult = 1;
    b[rec] = 12;
    target.flash = 8;
    pushEvent(b, { kind: "block", side, dist: target.dist });
    return;
  }
  b.counters++;
  b.chain++;
  if (b.chain > b.bestChain) b.bestChain = b.chain;
  b.mult = multiplierFor(b.chain);
  target.hp--;
  target.flash = 6;
  if (target.hp > 0) {
    b.score += 40 * b.mult;
    target.stagger = 16;
    target.dist += 26; // knocked back, must be struck again
    b.hitstop = Math.max(b.hitstop, HITSTOP_HIT);
    pushEvent(b, { kind: "crack", side, type: target.type, dist: target.dist, hp: target.hp });
    return;
  }
  const finisher = target.type !== "initiate" || b.chain % 10 === 0;
  killEnemy(b, target, finisher);
  if (b.chain > 0 && b.chain % 10 === 0) pushEvent(b, { kind: "flawless", chain: b.chain });
}

function hurtPlayer(b, e) {
  b.enemies = b.enemies.filter((x) => x !== e);
  if (b.invuln > 0) return;
  b.lives--;
  b.hitsTaken++;
  b.chain = 0;
  b.mult = 1;
  b.invuln = 40;
  b.shake = 14;
  pushEvent(b, { kind: "hurt", side: e.side, lives: b.lives });
  if (b.lives <= 0) {
    b.lives = 0;
    b.status = "lost";
    pushEvent(b, { kind: "defeat" });
  }
}

// inputs: array of sides (-1 left, +1 right) pressed on this tick
export function stepBattle(b, inputs = []) {
  if (b.status !== "fighting") return b;
  b.tick++;
  if (b.pose > 0) b.pose--;
  if (b.recoverL > 0) b.recoverL--;
  if (b.recoverR > 0) b.recoverR--;
  if (b.invuln > 0) b.invuln--;
  if (b.slowmo > 0) b.slowmo--;
  if (b.shake > 0) b.shake--;
  for (const s of inputs) applyStrike(b, s < 0 ? -1 : 1);

  const frozen = b.hitstop > 0;
  if (frozen) b.hitstop--;

  if (!frozen) {
    if (b.intermission > 0) {
      b.intermission--;
      if (b.intermission === 0) startWave(b, b.waveIndex + 1);
    } else {
      const local = b.tick - b.waveStartTick;
      while (b.spawnCursor < b.wave.spawns.length && b.wave.spawns[b.spawnCursor].at <= local) {
        spawnEnemy(b, b.wave.spawns[b.spawnCursor++]);
      }
    }
    for (const e of b.enemies) {
      if (e.flash > 0) e.flash--;
      if (e.stagger > 0) {
        e.stagger--;
        continue;
      }
      // blade adepts hold a raised guard while inside the strike band, outside lethal reach
      if (e.type === "blade" && bladeStance(e, b.tick) === "guard" && e.dist <= WEAPON_OUTER && e.dist > WEAPON_LETHAL + 10) continue;
      e.dist -= e.speed * DT;
    }
    for (const e of [...b.enemies]) {
      if (e.dist <= lethalDist(e)) hurtPlayer(b, e);
      if (b.status !== "fighting") break;
    }
    // wave completion
    if (b.status === "fighting" && b.intermission === 0 && b.spawnCursor >= b.wave.spawns.length && b.enemies.length === 0) {
      b.wavesCleared++;
      b.score += 250 * b.mult;
      const last = !b.scroll.endless && b.waveIndex >= b.scroll.waves.length - 1;
      pushEvent(b, { kind: "wave", wave: b.waveIndex + 1 });
      if (last) {
        b.status = "won";
        if (b.hitsTaken === 0 && b.whiffs === 0 && b.blocks === 0) {
          b.score += 1500;
          b.flawless = true;
        } else if (b.hitsTaken === 0) b.score += 600;
        pushEvent(b, { kind: "victory" });
      } else {
        b.intermission = 80;
      }
    }
  }
  return b;
}

export function normalizeSide(s) {
  if (s === -1 || s === "L" || s === "l" || s === "left" || s === "A") return -1;
  if (s === 1 || s === "R" || s === "r" || s === "right" || s === "D") return 1;
  return 0;
}

export function sanitizeInputs(inputs) {
  if (inputs == null) return [];
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 20000) throw new Error("too many inputs");
  const out = [];
  let last = 0;
  for (const it of inputs) {
    const tick = Array.isArray(it) ? it[0] : it && it.t;
    const side = normalizeSide(Array.isArray(it) ? it[1] : it && it.s);
    if (!Number.isInteger(tick) || tick < 1 || tick > 60 * 60 * 12) throw new Error("bad input tick");
    if (!side) throw new Error("bad input side");
    if (tick < last) throw new Error("inputs must be ordered by tick");
    last = tick;
    out.push([tick, side]);
  }
  return out;
}

export function replayBattle(scroll, inputs, maxTicks = 60 * 60 * 12) {
  const b = createBattle(scroll);
  const clean = sanitizeInputs(inputs);
  let i = 0;
  while (b.status === "fighting" && b.tick < maxTicks) {
    const next = b.tick + 1;
    const ins = [];
    while (i < clean.length && clean[i][0] <= next) {
      if (clean[i][0] === next) ins.push(clean[i][1]);
      i++;
    }
    stepBattle(b, ins);
  }
  return b;
}

// Bot: strikes the closest valid target on each side; waits out blade guards.
export function botInputsForTick(b) {
  const ins = [];
  for (const side of [-1, 1]) {
    if ((side < 0 ? b.recoverL : b.recoverR) > 0) continue;
    let target = null;
    for (const e of b.enemies) {
      if (e.side !== side) continue;
      if (e.dist > strikeOuter(e) - 8 || e.dist <= lethalDist(e) + 4) continue;
      if (!target || e.dist < target.dist) target = e;
    }
    if (!target) continue;
    if (target.type === "blade" && bladeStance(target, b.tick + 1) === "guard") continue;
    ins.push(side);
  }
  return ins;
}

export function runBot(scroll, maxTicks = 60 * 60 * 8) {
  const b = createBattle(scroll);
  const log = [];
  while (b.status === "fighting" && b.tick < maxTicks) {
    const ins = botInputsForTick(b);
    for (const s of ins) log.push([b.tick + 1, s]);
    stepBattle(b, ins);
  }
  return { battle: b, log };
}

export function scoreBattle(b) {
  const won = b.status === "won";
  let stars = 0;
  if (won) {
    stars = 1;
    if (b.hitsTaken <= 1) stars = 2;
    if (b.hitsTaken === 0 && b.whiffs === 0 && b.blocks === 0) stars = 3;
  }
  return {
    status: b.status,
    won,
    score: Math.round(b.score),
    stars,
    lives: b.lives,
    hitsTaken: b.hitsTaken,
    whiffs: b.whiffs,
    blocks: b.blocks,
    counters: b.counters,
    kills: b.kills,
    bestChain: b.bestChain,
    finishers: b.finishers,
    wavesCleared: b.wavesCleared,
    flawless: !!b.flawless,
    time: Math.round((b.tick / TICK_HZ) * 10) / 10
  };
}

export function buildShareCard(dateStr, s) {
  const stars = "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  const chain = "▮".repeat(Math.min(10, Math.floor(s.bestChain / 2))) + "▯".repeat(Math.max(0, 10 - Math.floor(s.bestChain / 2)));
  return [
    "KOMBATDOJO · DAILY KATA " + dateStr,
    stars + "  " + s.score + " pts",
    "CHAIN " + chain + " x" + s.bestChain,
    "Counters " + s.counters + " · Hits taken " + s.hitsTaken + " · Whiffs " + s.whiffs,
    s.flawless ? "FLAWLESS KATA 判" : s.won ? "KATA COMPLETE" : "KATA BROKEN"
  ].join("\n");
}
