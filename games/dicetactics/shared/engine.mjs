// DiceTactics engine — deterministic turn-based roguelike dice-placement skirmish.
// Isomorphic: runs in Node 24 (server replay / tests) and the browser (/shared/engine.mjs).

export const SOCKETS = ["strike", "shield", "crit", "heal", "reroll"];
export const CAMPAIGN_FLOORS = 6;
export const MAX_ACTIONS = 4000;

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Serializable PRNG: state lives in holder.a so cloned states can fork the stream.
export function mulberry32(seed) {
  const holder = {
    a: seed >>> 0,
    next() {
      let a = holder.a;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      holder.a = a >>> 0;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  };
  const fn = () => holder.next();
  fn.holder = holder;
  return fn;
}

function cloneRng(rng) {
  return mulberry32(rng.holder.a);
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function seedFor(mode, { date, seed } = {}) {
  if (mode === "daily") return "dicetactics-daily-" + (date || utcDateKey());
  if (mode === "endless") return "dicetactics-endless-" + (seed || "descent");
  return "dicetactics-crypt-campaign-v1";
}

export const RELICS = {
  whetstone: { id: "whetstone", name: "Whetstone", text: "Strike dice deal +1 damage." },
  buckler: { id: "buckler", name: "Oak Buckler", text: "Shield dice grant +2 Block." },
  luckybone: { id: "luckybone", name: "Lucky Bone", text: "Roll 5 dice each turn." },
  loadeddie: { id: "loadeddie", name: "Loaded Die", text: "Crit-Double triggers on 4, 5 or 6." },
  bandage: { id: "bandage", name: "Grave Bandage", text: "Heal dice restore +2 HP." },
  hourglass: { id: "hourglass", name: "Bone Hourglass", text: "+1 reroll every turn." },
  thorns: { id: "thorns", name: "Iron Thorns", text: "Attackers take 2 damage when they hit your Block." },
  vial: { id: "vial", name: "Crimson Vial", text: "Heal 4 HP after every victory." },
  focus: { id: "focus", name: "Carved Focus", text: "First Strike each fight deals +3." },
  secondwind: { id: "secondwind", name: "Second Wind", text: "Once per run, survive a lethal blow at 1 HP." }
};
export const RELIC_IDS = Object.keys(RELICS);

const ENEMY_TYPES = {
  rat: { name: "Crypt Rat", hp: 11, art: "rat", pattern: [{ k: "attack", v: 5 }, { k: "attack", v: 4 }, { k: "attack", v: 6 }] },
  skeleton: { name: "Bone Spearman", hp: 18, art: "skeleton", pattern: [{ k: "attack", v: 7 }, { k: "defend", v: 5 }, { k: "attack", v: 8 }] },
  cultist: { name: "Hex Cultist", hp: 17, art: "cultist", pattern: [{ k: "hex", v: 0 }, { k: "attack", v: 7 }, { k: "attack", v: 6 }] },
  ghoul: { name: "Grave Ghoul", hp: 24, art: "ghoul", pattern: [{ k: "drain", v: 4 }, { k: "attack", v: 8 }, { k: "multi", v: 4 }] },
  knight: { name: "Rust Knight", hp: 28, art: "knight", pattern: [{ k: "defend", v: 6 }, { k: "charge", v: 0 }, { k: "attack", v: 12 }] },
  wraith: { name: "Crypt Wraith", hp: 26, art: "wraith", pattern: [{ k: "hex", v: 0 }, { k: "multi", v: 5 }, { k: "attack", v: 9 }] },
  lich: { name: "Ossuary Lich", hp: 58, art: "lich", boss: true, pattern: [{ k: "hex", v: 0 }, { k: "attack", v: 9 }, { k: "summon", v: 0 }, { k: "multi", v: 5 }, { k: "drain", v: 6 }, { k: "charge", v: 0 }, { k: "attack", v: 14 }] }
};

export const CAMPAIGN = [
  { floor: 1, name: "The Bone Gate", enemies: ["rat", "rat"] },
  { floor: 2, name: "Spear Hall", enemies: ["skeleton", "rat"] },
  { floor: 3, name: "Hex Chapel", enemies: ["cultist", "skeleton"] },
  { floor: 4, name: "Ghoul Warren", enemies: ["ghoul", "cultist"] },
  { floor: 5, name: "Rust Rampart", enemies: ["knight", "wraith", "rat"] },
  { floor: 6, name: "The Ossuary Throne", enemies: ["lich"] }
];

function encounterFor(state) {
  const f = state.floor;
  if (f <= CAMPAIGN_FLOORS) return CAMPAIGN[f - 1];
  const pool = [["ghoul", "skeleton"], ["knight", "cultist"], ["wraith", "ghoul"], ["knight", "wraith"], ["lich"], ["ghoul", "ghoul", "rat"]];
  const pick = pool[Math.floor(state.rng() * pool.length)];
  return { floor: f, name: "Descent " + f, enemies: pick };
}

function scaleHp(base, state) {
  const f = state.floor;
  let hp = base;
  if (state.mode === "daily") hp = Math.round(base * 1.05);
  if (f > CAMPAIGN_FLOORS) hp = Math.round(base * (1 + 0.16 * (f - CAMPAIGN_FLOORS)));
  return hp;
}

let uid = 0;
function makeEnemy(type, state, idx) {
  const t = ENEMY_TYPES[type];
  const hp = scaleHp(t.hp, state);
  return {
    uid: type + "-" + state.floor + "-" + idx + "-" + (uid++ % 100000),
    type, name: t.name, art: t.art, boss: !!t.boss,
    hp, maxHp: hp, block: 0, charged: 0, step: Math.floor(state.rng() * t.pattern.length) % (idx + 1 === 1 ? 1 : t.pattern.length),
    intent: null, alive: true
  };
}

function rollIntent(e, state) {
  const t = ENEMY_TYPES[e.type];
  const p = t.pattern[e.step % t.pattern.length];
  e.step++;
  const intent = { k: p.k, v: p.v };
  if (p.k === "hex") {
    const opts = ["strike", "shield", "crit", "heal"];
    intent.socket = opts[Math.floor(state.rng() * opts.length)];
  }
  if (e.charged && (p.k === "attack" || p.k === "multi")) {
    intent.v += e.charged;
  }
  e.intent = intent;
}

export function createRun(mode = "campaign", opts = {}) {
  const m = mode === "daily" || mode === "endless" ? mode : "campaign";
  const seedStr = seedFor(m, opts);
  const state = {
    mode: m,
    seedStr,
    date: m === "daily" ? (opts.date || utcDateKey()) : null,
    rng: mulberry32(hashString(seedStr)),
    floor: 1,
    turn: 1,
    phase: "player",
    player: { hp: 32, maxHp: 32, block: 0 },
    relics: [],
    secondWindUsed: false,
    enemies: [],
    dice: [],
    slots: { strike: null, shield: null, crit: null, heal: null, reroll: null },
    rerollsLeft: 0,
    locked: null,
    target: 0,
    relicChoices: [],
    floorsCleared: 0,
    kills: 0,
    turnsTaken: 0,
    damageDealt: 0,
    log: [],
    floorTurns: [],
    firstStrikeDone: false
  };
  startFloor(state);
  return state;
}

function log(state, msg, kind = "info") {
  state.log.push({ t: state.turnsTaken, msg, kind });
  if (state.log.length > 60) state.log.shift();
}

function diceCount(state) {
  return state.relics.includes("luckybone") ? 5 : 4;
}

function rollDie(state) {
  return 1 + Math.floor(state.rng() * 6);
}

export function rerollsPerTurn(state) {
  return 1 + (state.relics.includes("hourglass") ? 1 : 0);
}

function startFloor(state) {
  const enc = encounterFor(state);
  state.floorName = enc.name;
  state.enemies = enc.enemies.map((t, i) => makeEnemy(t, state, i));
  state.turn = 1;
  state.firstStrikeDone = false;
  state.player.block = 0;
  state.locked = null;
  log(state, "Floor " + state.floor + " — " + enc.name, "floor");
  beginTurn(state);
}

function beginTurn(state) {
  state.phase = "player";
  state.player.block = 0;
  state.slots = { strike: null, shield: null, crit: null, heal: null, reroll: null };
  state.rerollsLeft = rerollsPerTurn(state);
  state.dice = Array.from({ length: diceCount(state) }, () => ({ v: rollDie(state), used: false }));
  for (const e of state.enemies) if (e.alive) { e.block = 0; rollIntent(e, state); }
  if (!state.enemies[state.target] || !state.enemies[state.target].alive) {
    state.target = state.enemies.findIndex((e) => e.alive);
  }
}

export function lockedSockets(state) {
  const set = new Set();
  for (const e of state.enemies) if (e.alive && e.intent && e.intent.k === "hex") set.add(e.intent.socket);
  return set;
}

export function critThreshold(state) {
  return state.relics.includes("loadeddie") ? 4 : 5;
}

// Preview of what the current placement will do when the turn resolves.
export function previewTurn(state) {
  const s = state.slots;
  const out = { strike: 0, block: 0, heal: 0, crit: false, target: state.target };
  let dmg = 0;
  if (s.strike != null) {
    dmg = s.strike + (state.relics.includes("whetstone") ? 1 : 0);
    if (state.relics.includes("focus") && !state.firstStrikeDone) dmg += 3;
  }
  if (s.crit != null) {
    if (s.crit >= critThreshold(state)) {
      out.crit = true;
      dmg = s.strike != null ? dmg * 2 : s.crit;
    } else {
      dmg += Math.ceil(s.crit / 2);
    }
  }
  out.strike = dmg;
  if (s.shield != null) out.block = s.shield + (state.relics.includes("buckler") ? 2 : 0);
  if (s.heal != null) out.heal = Math.ceil(s.heal / 2) + (state.relics.includes("bandage") ? 2 : 0);
  let incoming = 0;
  for (const e of state.enemies) {
    if (!e.alive || !e.intent) continue;
    if (e.intent.k === "attack") incoming += e.intent.v;
    if (e.intent.k === "multi") incoming += e.intent.v * 2;
  }
  out.incoming = incoming;
  out.unblocked = Math.max(0, incoming - out.block);
  return out;
}

function hitEnemy(state, idx, dmg) {
  const e = state.enemies[idx];
  if (!e || !e.alive || dmg <= 0) return 0;
  const absorbed = Math.min(e.block, dmg);
  e.block -= absorbed;
  const dealt = dmg - absorbed;
  e.hp -= dealt;
  state.damageDealt += dealt;
  if (e.hp <= 0) {
    e.hp = 0;
    e.alive = false;
    state.kills++;
    log(state, e.name + " crumbles.", "kill");
  }
  return dealt;
}

function livingTarget(state) {
  if (state.enemies[state.target] && state.enemies[state.target].alive) return state.target;
  return state.enemies.findIndex((e) => e.alive);
}

function resolvePlayer(state) {
  const p = previewTurn(state);
  const s = state.slots;
  if (p.strike > 0) {
    const ti = livingTarget(state);
    if (ti >= 0) {
      const dealt = hitEnemy(state, ti, p.strike);
      log(state, (p.crit ? "CRIT! " : "") + "Strike " + state.enemies[ti].name + " for " + dealt + ".", p.crit ? "crit" : "hit");
    }
    if (s.strike != null) state.firstStrikeDone = true;
  }
  if (p.block > 0) {
    state.player.block += p.block;
    log(state, "Raise " + p.block + " Block.", "block");
  }
  if (p.heal > 0) {
    const before = state.player.hp;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + p.heal);
    log(state, "Heal " + (state.player.hp - before) + " HP.", "heal");
  }
}

function hurtPlayer(state, dmg, attacker) {
  const absorbed = Math.min(state.player.block, dmg);
  state.player.block -= absorbed;
  const dealt = dmg - absorbed;
  if (absorbed > 0 && state.relics.includes("thorns") && attacker) hitEnemy(state, state.enemies.indexOf(attacker), 2);
  state.player.hp -= dealt;
  if (state.player.hp <= 0) {
    if (state.relics.includes("secondwind") && !state.secondWindUsed) {
      state.secondWindUsed = true;
      state.player.hp = 1;
      log(state, "Second Wind! You cling to 1 HP.", "heal");
    } else {
      state.player.hp = 0;
    }
  }
  return dealt;
}

function resolveEnemies(state) {
  let nextLock = null;
  for (const e of state.enemies) {
    if (!e.alive || state.player.hp <= 0) continue;
    const it = e.intent;
    if (!it) continue;
    if (it.k === "attack") {
      const d = hurtPlayer(state, it.v, e);
      e.charged = 0;
      log(state, e.name + " attacks for " + it.v + " (" + d + " through).", "threat");
    } else if (it.k === "multi") {
      let total = 0;
      for (let h = 0; h < 2; h++) { if (state.player.hp > 0) total += hurtPlayer(state, it.v, e); }
      e.charged = 0;
      log(state, e.name + " strikes twice for " + it.v + " (" + total + " through).", "threat");
    } else if (it.k === "defend") {
      e.block += it.v;
      log(state, e.name + " guards (+" + it.v + " Block).", "info");
    } else if (it.k === "charge") {
      e.charged = 5;
      log(state, e.name + " charges power.", "threat");
    } else if (it.k === "drain") {
      const d = hurtPlayer(state, 2, e);
      e.hp = Math.min(e.maxHp, e.hp + it.v);
      log(state, e.name + " drains " + d + " and mends " + it.v + ".", "threat");
    } else if (it.k === "hex") {
      nextLock = it.socket;
      log(state, e.name + " hexes your " + it.socket.toUpperCase() + " socket.", "threat");
    } else if (it.k === "summon") {
      const deadIdx = state.enemies.findIndex((x) => !x.alive && !x.boss);
      const minion = makeEnemy("rat", state, state.enemies.length);
      minion.intent = null;
      if (deadIdx >= 0) state.enemies[deadIdx] = minion; else if (state.enemies.length < 3) state.enemies.push(minion);
      log(state, e.name + " summons a Crypt Rat.", "threat");
    }
  }
  state.locked = nextLock;
}

function offerRelics(state) {
  const pool = RELIC_IDS.filter((r) => !state.relics.includes(r));
  const choices = [];
  while (choices.length < 3 && pool.length) {
    const i = Math.floor(state.rng() * pool.length);
    choices.push(pool.splice(i, 1)[0]);
  }
  state.relicChoices = choices;
  state.phase = "relic";
}

function afterEnemies(state) {
  if (state.player.hp <= 0) {
    state.phase = "lost";
    log(state, "You fall on floor " + state.floor + ".", "threat");
    return;
  }
  if (state.enemies.every((e) => !e.alive)) {
    state.floorsCleared++;
    state.floorTurns.push(state.turn);
    if (state.relics.includes("vial")) state.player.hp = Math.min(state.player.maxHp, state.player.hp + 4);
    log(state, "Floor " + state.floor + " cleared in " + state.turn + " turns.", "floor");
    if (state.mode !== "endless" && state.floor >= CAMPAIGN_FLOORS) {
      state.phase = "won";
      log(state, "The Ossuary Lich is broken. The crypt is yours.", "floor");
      return;
    }
    if (RELIC_IDS.every((r) => state.relics.includes(r))) {
      // All relics held: skip the draft, mend 4 HP and descend.
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 4);
      log(state, "Every relic is yours — mend 4 HP and descend.", "relic");
      state.floor++;
      startFloor(state);
      return;
    }
    offerRelics(state);
    return;
  }
  state.turn++;
  state.turnsTaken++;
  beginTurn(state);
}

export function applyAction(state, action) {
  if (!action || typeof action !== "object") return { ok: false, reason: "bad action" };
  const t = action.t;
  if (state.phase === "won" || state.phase === "lost") return { ok: false, reason: "run over" };
  if (state.phase === "relic") {
    if (t !== "relic") return { ok: false, reason: "choose a relic" };
    const i = action.i;
    if (!Number.isInteger(i) || i < 0 || i >= state.relicChoices.length) return { ok: false, reason: "bad relic" };
    const r = state.relicChoices[i];
    state.relics.push(r);
    state.relicChoices = [];
    log(state, "Relic gained: " + RELICS[r].name + ".", "relic");
    state.floor++;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 2);
    startFloor(state);
    return { ok: true };
  }
  if (t === "target") {
    const i = action.i;
    if (!Number.isInteger(i) || !state.enemies[i] || !state.enemies[i].alive) return { ok: false, reason: "bad target" };
    state.target = i;
    return { ok: true };
  }
  if (t === "place") {
    const d = action.d;
    const s = action.s;
    if (!Number.isInteger(d) || d < 0 || d >= state.dice.length) return { ok: false, reason: "bad die" };
    if (!SOCKETS.includes(s)) return { ok: false, reason: "bad socket" };
    if (state.dice[d].used) return { ok: false, reason: "die already slotted" };
    if (state.slots[s] != null) return { ok: false, reason: "socket occupied" };
    if (lockedSockets(state).has(s)) return { ok: false, reason: "socket hexed" };
    if (s === "reroll") {
      if (state.rerollsLeft <= 0) return { ok: false, reason: "no rerolls left" };
      state.dice[d].used = true;
      state.rerollsLeft--;
      let n = 0;
      for (const die of state.dice) if (!die.used) { die.v = rollDie(state); n++; }
      log(state, "Reroll " + state.dice[d].v + " spent — " + n + " dice recast.", "info");
      return { ok: true };
    }
    state.slots[s] = state.dice[d].v;
    state.slots[s + "Die"] = d;
    state.dice[d].used = true;
    return { ok: true };
  }
  if (t === "unplace") {
    const s = action.s;
    if (!SOCKETS.includes(s) || s === "reroll") return { ok: false, reason: "bad socket" };
    if (state.slots[s] == null) return { ok: false, reason: "socket empty" };
    const d = state.slots[s + "Die"];
    if (state.dice[d]) state.dice[d].used = false;
    state.slots[s] = null;
    delete state.slots[s + "Die"];
    return { ok: true };
  }
  if (t === "end") {
    resolvePlayer(state);
    resolveEnemies(state);
    afterEnemies(state);
    return { ok: true };
  }
  return { ok: false, reason: "unknown action" };
}

export function incomingFor(state, e) {
  const it = e.intent;
  if (!it) return "";
  if (it.k === "attack") return "ATTACK " + it.v;
  if (it.k === "multi") return "DOUBLE " + it.v + "×2";
  if (it.k === "defend") return "GUARD " + it.v;
  if (it.k === "charge") return "CHARGING";
  if (it.k === "drain") return "DRAIN 2";
  if (it.k === "hex") return "HEX " + String(it.socket).toUpperCase();
  if (it.k === "summon") return "SUMMON";
  return it.k.toUpperCase();
}

export function scoreRun(state) {
  const hp = Math.max(0, state.player.hp);
  const base = state.floorsCleared * 250 + state.kills * 40 + hp * 10 + state.relics.length * 25;
  const win = state.phase === "won" ? 500 : 0;
  const speed = Math.max(0, 300 - state.turnsTaken * 4);
  return Math.round(base + win + (state.floorsCleared ? speed : 0));
}

export function starsFor(state) {
  if (state.phase !== "won") return state.floorsCleared >= 3 ? 1 : 0;
  if (state.player.hp >= 18) return 3;
  if (state.player.hp >= 8) return 2;
  return 1;
}

export function buildShareCard(state) {
  const label = state.mode === "daily" ? "DAILY " + state.date : state.mode === "endless" ? "ENDLESS DESCENT" : "CRYPT CAMPAIGN";
  const total = state.mode === "endless" ? "" : "/" + CAMPAIGN_FLOORS;
  const rows = [];
  for (let f = 1; f <= Math.max(state.floorsCleared, 1); f++) {
    if (f <= state.floorsCleared) rows.push("🟫");
    else rows.push("⬛");
  }
  if (state.phase === "lost") rows.push("🟥");
  if (state.phase === "won" && state.mode !== "endless") rows[rows.length - 1] = "🟨";
  return [
    "DICETACTICS " + label,
    "FLOORS " + state.floorsCleared + total + " · HP " + state.player.hp + "/" + state.player.maxHp + " · SCORE " + scoreRun(state),
    rows.join(""),
    "RELICS " + (state.relics.length ? state.relics.map((r) => RELICS[r].name).join(", ") : "none")
  ].join("\n");
}

// ---- Bot used for hints, solvability verification and balance checks ----
function cloneState(state) {
  const c = { ...state, rng: cloneRng(state.rng), player: { ...state.player }, relics: state.relics.slice(), enemies: state.enemies.map((e) => ({ ...e, intent: e.intent ? { ...e.intent } : null })), dice: state.dice.map((d) => ({ ...d })), slots: { ...state.slots }, log: [], relicChoices: state.relicChoices.slice(), floorTurns: state.floorTurns.slice() };
  return c;
}

function enumeratePlacements(state) {
  // returns list of placement action sequences (small: <=5 dice, 4 sockets)
  const results = [];
  const sockets = ["strike", "shield", "crit", "heal"].filter((s) => !lockedSockets(state).has(s));
  const dice = state.dice.map((d, i) => i).filter((i) => !state.dice[i].used);
  function rec(idx, used, chosen) {
    if (idx === sockets.length) { results.push(chosen.slice()); return; }
    rec(idx + 1, used, chosen);
    for (const d of dice) {
      if (used.has(d)) continue;
      used.add(d);
      chosen.push({ t: "place", d, s: sockets[idx] });
      rec(idx + 1, used, chosen);
      chosen.pop();
      used.delete(d);
    }
  }
  rec(0, new Set(), []);
  return results;
}

function evaluateEnd(before, after) {
  let v = 0;
  v += (before.enemies.reduce((a, e) => a + (e.alive ? e.hp + e.block : 0), 0) - after.enemies.reduce((a, e) => a + (e.alive ? e.hp + e.block : 0), 0)) * 3;
  v += (after.player.hp - before.player.hp) * 4;
  if (after.phase === "lost") v -= 1000;
  if (after.phase === "won" || after.phase === "relic") v += 200;
  // kill priority
  v += (after.kills - before.kills) * 6;
  return v;
}

export function botTurnActions(state) {
  if (state.phase !== "player") return [];
  let best = null;
  const targets = state.enemies.map((e, i) => i).filter((i) => state.enemies[i].alive);
  const rerollOptions = [[]];
  if (state.rerollsLeft > 0 && !lockedSockets(state).has("reroll")) {
    // try spending each die on a reroll (simulate deterministically on clone)
    state.dice.forEach((d, i) => { if (!d.used) rerollOptions.push([{ t: "place", d: i, s: "reroll" }]); });
  }
  for (const rr of rerollOptions) {
    const base = cloneState(state);
    for (const a of rr) applyAction(base, a);
    // second reroll if available
    const rr2 = [[]];
    if (rr.length && base.rerollsLeft > 0) base.dice.forEach((d, i) => { if (!d.used) rr2.push([{ t: "place", d: i, s: "reroll" }]); });
    for (const r2 of rr2) {
      const b2 = cloneState(base);
      for (const a of r2) applyAction(b2, a);
      for (const ti of targets) {
        for (const placement of enumeratePlacements(b2)) {
          const c = cloneState(b2);
          applyAction(c, { t: "target", i: ti });
          for (const a of placement) applyAction(c, a);
          const before = cloneState(c);
          applyAction(c, { t: "end" });
          let v = evaluateEnd(before, c);
          // small penalty for spending rerolls so it saves them for bad rolls
          v -= (rr.length + r2.length) * 0.5;
          if (!best || v > best.v) best = { v, actions: [...rr, ...r2, { t: "target", i: ti }, ...placement, { t: "end" }] };
        }
      }
    }
  }
  return best ? best.actions : [{ t: "end" }];
}

const RELIC_PRIORITY = ["luckybone", "whetstone", "secondwind", "vial", "buckler", "loadeddie", "bandage", "focus", "thorns", "hourglass"];
export function botRelicChoice(state) {
  let best = 0;
  let bestRank = 99;
  state.relicChoices.forEach((r, i) => {
    const rank = RELIC_PRIORITY.indexOf(r);
    if (rank < bestRank) { bestRank = rank; best = i; }
  });
  return best;
}

export function botPlay(state, maxActions = 3000) {
  const actions = [];
  let guard = 0;
  while (state.phase !== "won" && state.phase !== "lost" && actions.length < maxActions && guard++ < maxActions) {
    if (state.phase === "relic") {
      const a = { t: "relic", i: botRelicChoice(state) };
      applyAction(state, a);
      actions.push(a);
      continue;
    }
    const turn = botTurnActions(state);
    for (const a of turn) {
      applyAction(state, a);
      actions.push(a);
    }
  }
  return actions;
}

export function replayActions(mode, opts, actions) {
  const state = createRun(mode, opts);
  if (!Array.isArray(actions) || actions.length > MAX_ACTIONS) return { ok: false, reason: "actions must be an array of at most " + MAX_ACTIONS, state };
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    if (!a || typeof a !== "object" || typeof a.t !== "string") return { ok: false, reason: "bad action at " + i, state };
    const clean = { t: a.t };
    if (a.d !== undefined) clean.d = a.d;
    if (a.s !== undefined) clean.s = a.s;
    if (a.i !== undefined) clean.i = a.i;
    const r = applyAction(state, clean);
    if (!r.ok) return { ok: false, reason: "illegal action " + i + ": " + r.reason, state };
  }
  return { ok: true, state };
}

export function snapshot(state) {
  return JSON.parse(JSON.stringify({ ...state, rng: state.rng.holder.a }));
}
