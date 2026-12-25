// BrewCraft — deterministic specialty espresso & pour-over barista simulation.
// Isomorphic: imported by the Node server (authoritative replay) and the browser via ./shared/brew.mjs.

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

export const LIMITS = {
  grind: [1, 40],
  tamp: [0, 40],
  temp: [86, 99],
  tempBand: [90, 96],
  espressoWindow: [27, 32],
  maxShotSec: 60,
  maxPourSec: 330
};

export const BEANS = {
  ethiopia: { id: "ethiopia", name: "Ethiopia Yirgacheffe", note: "jasmine · bergamot", idealTemp: 94.5, grindBias: -0.6, roast: "light" },
  colombia: { id: "colombia", name: "Colombia Huila", note: "caramel · red apple", idealTemp: 93.0, grindBias: 0, roast: "medium" },
  guatemala: { id: "guatemala", name: "Guatemala Antigua", note: "cocoa · orange peel", idealTemp: 93.0, grindBias: 0.2, roast: "medium" },
  sumatra: { id: "sumatra", name: "Sumatra Mandheling", note: "cedar · dark chocolate", idealTemp: 91.5, grindBias: 0.8, roast: "dark" },
  brazil: { id: "brazil", name: "Brazil Cerrado", note: "hazelnut · brown sugar", idealTemp: 92.0, grindBias: 0.5, roast: "medium-dark" },
  kenya: { id: "kenya", name: "Kenya Nyeri AA", note: "blackcurrant · tomato", idealTemp: 94.5, grindBias: -0.5, roast: "light" }
};

export const DRINKS = {
  espresso: { id: "espresso", name: "Espresso", method: "espresso", dose: 18, ratio: 2.0, grind: 8.0, tamp: 30, milk: 0 },
  doppio: { id: "doppio", name: "Doppio", method: "espresso", dose: 20, ratio: 2.0, grind: 8.4, tamp: 30, milk: 0 },
  ristretto: { id: "ristretto", name: "Ristretto", method: "espresso", dose: 18, ratio: 1.5, grind: 7.2, tamp: 30, milk: 0 },
  lungo: { id: "lungo", name: "Lungo", method: "espresso", dose: 18, ratio: 3.0, grind: 9.2, tamp: 30, milk: 0 },
  cortado: { id: "cortado", name: "Cortado", method: "espresso", dose: 18, ratio: 2.0, grind: 8.0, tamp: 30, milk: 60 },
  cappuccino: { id: "cappuccino", name: "Cappuccino", method: "espresso", dose: 18, ratio: 2.0, grind: 8.0, tamp: 30, milk: 120 },
  latte: { id: "latte", name: "Latte", method: "espresso", dose: 18, ratio: 2.0, grind: 8.0, tamp: 30, milk: 180 },
  pourover: { id: "pourover", name: "Pour-Over", method: "pourover", dose: 20, ratio: 16, grind: 28.0, tamp: 0, milk: 0 }
};

const GUESTS = ["Mara", "Jules", "Otis", "Priya", "Sam", "Noor", "Theo", "Ines", "Cal", "Wren", "Hugo", "Ada", "Leo", "Mei", "Rosa", "Finn"];

function r1(n) { return Math.round(n * 10) / 10; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export function idealFor(drinkId, beanId) {
  const d = DRINKS[drinkId];
  const b = BEANS[beanId];
  if (!d || !b) throw new Error("Unknown drink or bean");
  return {
    grind: r1(d.grind + b.grindBias),
    tamp: d.tamp,
    temp: b.idealTemp,
    dose: d.dose,
    targetYield: r1(d.dose * d.ratio),
    ratio: d.ratio,
    method: d.method
  };
}

function makeOrder(drinkId, beanId, guest, patience) {
  const d = DRINKS[drinkId];
  const ideal = idealFor(drinkId, beanId);
  return {
    drink: drinkId,
    drinkName: d.name,
    method: d.method,
    bean: beanId,
    beanName: BEANS[beanId].name,
    note: BEANS[beanId].note,
    guest,
    dose: d.dose,
    ratio: d.ratio,
    targetYield: ideal.targetYield,
    milk: d.milk,
    ideal,
    patience
  };
}

export const CAMPAIGN = [
  { id: 1, name: "Dawn Open", brief: "Dial the grind. Stop each espresso inside the 27–32 s sweet spot.", teach: ["grind"], drinks: ["espresso", "espresso", "espresso", "espresso"], beans: ["colombia"], patience: 0 },
  { id: 2, name: "Tamp & Temper", brief: "Level the puck near 30 lb. Light tamps channel; heavy tamps choke.", teach: ["grind", "tamp"], drinks: ["espresso", "ristretto", "espresso", "doppio", "ristretto"], beans: ["colombia", "brazil"], patience: 0 },
  { id: 3, name: "Kettle Watch", brief: "Keep brew water between 90 and 96 °C. Light roasts like it hotter.", teach: ["grind", "tamp", "temp"], drinks: ["espresso", "lungo", "ristretto", "doppio", "lungo", "espresso"], beans: ["ethiopia", "sumatra", "colombia"], patience: 0 },
  { id: 4, name: "Ratio Bar", brief: "Stop on the scale at the ticket ratio: 1:1.5, 1:2 or 1:3.", teach: ["grind", "tamp", "temp", "ratio"], drinks: ["ristretto", "lungo", "espresso", "doppio", "lungo", "ristretto"], beans: ["guatemala", "kenya", "brazil"], patience: 0 },
  { id: 5, name: "Pour-Over Bench", brief: "Coarse grind, a 30–45 s bloom, then a slow spiral pour to 1:16.", teach: ["pourover"], drinks: ["pourover", "espresso", "pourover", "cortado", "pourover", "pourover"], beans: ["ethiopia", "kenya", "colombia"], patience: 0 },
  { id: 6, name: "Saturday Rush", brief: "Mixed tickets and guests on the clock. Keep the line moving.", teach: ["rush"], drinks: ["latte", "pourover", "cappuccino", "ristretto", "cortado", "lungo", "pourover", "espresso"], beans: ["ethiopia", "colombia", "sumatra", "kenya", "brazil", "guatemala"], patience: 95 }
];

export function getCampaignShift(id) {
  const spec = CAMPAIGN.find((s) => s.id === Number(id));
  if (!spec) return null;
  const orders = spec.drinks.map((drink, i) => makeOrder(drink, spec.beans[i % spec.beans.length], GUESTS[(spec.id * 3 + i) % GUESTS.length], spec.patience ? (DRINKS[drink].method === "pourover" ? spec.patience + 170 : spec.patience) : 0));
  return { mode: "campaign", key: "campaign:" + spec.id, id: spec.id, name: spec.name, title: "Shift " + spec.id + " · " + spec.name, brief: spec.brief, teach: spec.teach, patience: spec.patience, orders, strikes: 3, passScore: 60 };
}

const DAILY_POOL = ["espresso", "ristretto", "lungo", "doppio", "cortado", "cappuccino", "latte", "pourover"];
const BEAN_POOL = Object.keys(BEANS);

export function getDailyShift(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const rng = mulberry32(hashString("brewcraft-daily-roast::" + dateStr));
  const beanIds = BEAN_POOL.slice();
  const featured = beanIds[Math.floor(rng() * beanIds.length)];
  const orders = [];
  for (let i = 0; i < 6; i++) {
    let drink = DAILY_POOL[Math.floor(rng() * DAILY_POOL.length)];
    if (i === 2) drink = "pourover";
    const bean = rng() < 0.6 ? featured : beanIds[Math.floor(rng() * beanIds.length)];
    orders.push(makeOrder(drink, bean, GUESTS[Math.floor(rng() * GUESTS.length)], 0));
  }
  return { mode: "daily", key: "daily:" + dateStr, date: dateStr, name: "Daily Roast", title: "Daily Roast · " + dateStr, brief: "Six seeded tickets, identical for every barista on this UTC day. Featured bean: " + BEANS[featured].name + ".", featuredBean: featured, orders, patience: 0, strikes: 3, passScore: 60 };
}

export function endlessOrder(seed, index) {
  const rng = mulberry32(hashString("brewcraft-rush::" + seed + "::" + index));
  const drink = DAILY_POOL[Math.floor(rng() * DAILY_POOL.length)];
  const bean = BEAN_POOL[Math.floor(rng() * BEAN_POOL.length)];
  const base = Math.max(150, 260 - index * 6);
  const patience = DRINKS[drink].method === "pourover" ? base + 150 : base;
  return makeOrder(drink, bean, GUESTS[Math.floor(rng() * GUESTS.length)], patience);
}

export function getEndlessShift(seed = "arcade") {
  const s = String(seed || "arcade").slice(0, 32);
  const orders = [];
  for (let i = 0; i < 60; i++) orders.push(endlessOrder(s, i));
  return { mode: "endless", key: "endless:" + s, seed: s, name: "Endless Rush", title: "Endless Rush", brief: "Tickets never stop. Patience shrinks with every guest; three walked guests ends the rush.", orders, patience: 120, strikes: 3, passScore: 0 };
}

export function resolveShift({ mode = "campaign", id = 1, date, seed } = {}) {
  if (mode === "daily") return getDailyShift(date || utcDateKey());
  if (mode === "endless") return getEndlessShift(seed || "arcade");
  const s = getCampaignShift(id);
  if (!s) throw new Error("Unknown shift");
  return s;
}

// ---------------------------------------------------------------- physics
export function espressoFlow(order, grind, tamp, temp) {
  const ideal = order.ideal;
  const targetTime = 29.5;
  let flow = (order.targetYield / targetTime)
    * Math.exp(0.34 * (grind - ideal.grind))
    * Math.exp(-0.022 * (tamp - ideal.tamp))
    * Math.exp(0.03 * (temp - ideal.temp));
  const light = ideal.tamp - 7;
  if (tamp < light) flow *= 1 + 0.05 * (light - tamp); // channeling
  return flow;
}

export function predictShotSeconds(order, grind, tamp, temp) {
  return order.targetYield / espressoFlow(order, grind, tamp, temp);
}

export function pouroverDrainRate(order, grind, temp) {
  const ideal = order.ideal;
  // Ideal: bloom 38 s + pour ~100 s + drawdown ~42 s ≈ 180 s total, window 150–210.
  return 2.15 * Math.exp(0.11 * (grind - ideal.grind)) * Math.exp(0.012 * (temp - ideal.temp));
}

export const POUR_RATE = 3.4; // g/s while the kettle is tilted
export const BLOOM_WATER = 40;

export function createShift(shift) {
  return {
    mode: shift.mode,
    key: shift.key,
    orders: shift.orders,
    patienceLimit: shift.patience,
    strikesMax: shift.strikes,
    index: 0,
    status: "playing",
    cups: [],
    strikes: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    clock: 0,
    orderClock: 0,
    cup: newCup(shift.orders[0]),
    events: []
  };
}

function newCup(order) {
  return {
    order,
    grind: order && order.method === "pourover" ? 24 : 12,
    tamp: order && order.method === "pourover" ? 0 : 15,
    temp: 90,
    phase: "dial", // dial -> brewing -> bloom -> pouring -> drawn -> served
    t: 0,
    yield: 0,
    water: 0,
    pouring: false,
    bloomAt: null,
    bloomWater: 0,
    stopAt: null,
    finishedAt: null,
    result: null
  };
}

function currentOrder(g) { return g.orders[Math.min(g.index, g.orders.length - 1)]; }

export function applyAction(g, a) {
  if (g.status !== "playing") return g;
  const c = g.cup;
  const o = currentOrder(g);
  g.events = [];
  switch (a.type) {
    case "grind":
      if (c.phase === "dial") c.grind = r1(clamp(Number(a.value), ...LIMITS.grind));
      break;
    case "tamp":
      if (c.phase === "dial" && o.method === "espresso") c.tamp = r1(clamp(Number(a.value), ...LIMITS.tamp));
      break;
    case "temp":
      if (c.phase === "dial") c.temp = r1(clamp(Number(a.value), ...LIMITS.temp));
      break;
    case "start":
      if (c.phase !== "dial") break;
      if (o.method === "espresso") { c.phase = "brewing"; c.t = 0; c.yield = 0; g.events.push({ type: "pump" }); }
      else { c.phase = "bloom"; c.t = 0; c.water = BLOOM_WATER; c.bloomWater = BLOOM_WATER; c.yield = 0; g.events.push({ type: "bloom" }); }
      break;
    case "bloomEnd":
      if (c.phase === "bloom") { c.bloomAt = c.t; c.phase = "pouring"; g.events.push({ type: "bloomEnd" }); }
      break;
    case "pourOn":
      if (c.phase === "pouring") c.pouring = true;
      break;
    case "pourOff":
      c.pouring = false;
      break;
    case "stop":
      if (c.phase === "brewing") { c.phase = "drawn"; c.stopAt = c.t; g.events.push({ type: "stop" }); }
      break;
    case "serve":
      if (c.phase === "drawn") serveCup(g);
      break;
    case "wait":
      advance(g, clamp(Number(a.dt) || 0, 0, 400));
      break;
    default:
      break;
  }
  return g;
}

function advance(g, dt) {
  let left = dt;
  while (left > 1e-9 && g.status === "playing") {
    const step = Math.min(left, 0.05);
    left -= step;
    tick(g, step);
  }
}

function tick(g, dt) {
  const c = g.cup;
  const o = currentOrder(g);
  g.clock += dt;
  g.orderClock += dt;
  if (c.phase === "brewing") {
    c.t += dt;
    c.yield = espressoFlow(o, c.grind, c.tamp, c.temp) * c.t;
    if (c.t >= LIMITS.maxShotSec) { c.phase = "drawn"; c.stopAt = c.t; g.events.push({ type: "overflow" }); }
  } else if (c.phase === "bloom" || c.phase === "pouring") {
    c.t += dt;
    if (c.phase === "pouring" && c.pouring && c.water < o.targetYield + 30) c.water += POUR_RATE * dt;
    const drain = pouroverDrainRate(o, c.grind, c.temp);
    const slurry = c.phase === "bloom" ? 0.55 : 1;
    const moved = Math.min(c.water - c.yield, drain * slurry * dt);
    if (moved > 0) c.yield += moved;
    const drawn = c.water >= o.targetYield - 0.5 && c.water - c.yield < 0.6 && c.phase === "pouring";
    if (drawn) { c.phase = "drawn"; c.finishedAt = c.t; g.events.push({ type: "drawn" }); }
    else if (c.t >= LIMITS.maxPourSec) { c.phase = "drawn"; c.finishedAt = c.t; g.events.push({ type: "stall" }); }
  }
  if (g.patienceLimit > 0 && o.patience > 0 && g.orderClock > o.patience && c.phase !== "served") {
    // guest walks
    c.result = { score: 0, grade: "WALKED", walked: true, notes: [o.guest + " waited too long and left."] };
    g.cups.push({ index: g.index, drink: o.drink, guest: o.guest, ...c.result });
    g.strikes += 1;
    g.combo = 0;
    g.events.push({ type: "walked" });
    nextOrder(g);
  }
}

function band(v, lo, hi, falloff) {
  if (v >= lo && v <= hi) return 1;
  const d = v < lo ? lo - v : v - hi;
  return clamp(1 - d / falloff, 0, 1);
}

function closeness(v, target, tol, zero) {
  const d = Math.abs(v - target);
  if (d <= tol) return 1;
  return clamp(1 - (d - tol) / (zero - tol), 0, 1);
}

export function judgeCup(c) {
  const o = c.order;
  const ideal = o.ideal;
  const notes = [];
  let parts;
  if (o.method === "espresso") {
    const shot = c.stopAt ?? c.t;
    const ratio = c.yield / o.dose;
    const grindS = closeness(c.grind, ideal.grind, 0.4, 4);
    const tampS = closeness(c.tamp, ideal.tamp, 2.5, 16) * (c.tamp < ideal.tamp - 7 ? 0.8 : 1);
    const tempS = band(c.temp, 90, 96, 3) * (0.55 + 0.45 * closeness(c.temp, ideal.temp, 0.8, 4));
    const timeS = band(shot, 27, 32, 8);
    const ratioS = closeness(ratio, o.ratio, 0.1, 0.9);
    parts = { grind: grindS, tamp: tampS, temp: tempS, time: timeS, ratio: ratioS };
    if (timeS < 1) notes.push(shot < 27 ? "Shot ran fast (" + shot.toFixed(1) + " s) — grind finer or tamp firmer." : "Shot ran long (" + shot.toFixed(1) + " s) — grind coarser.");
    else notes.push("Sweet-spot extraction at " + shot.toFixed(1) + " s.");
    if (ratioS < 1) notes.push("Ratio 1:" + ratio.toFixed(2) + " vs ticket 1:" + o.ratio + ".");
    if (c.temp < 90 || c.temp > 96) notes.push("Water " + c.temp.toFixed(1) + " °C is outside 90–96 °C.");
    else if (tempS < 0.9) notes.push(BEANS[o.bean].name + " wants about " + ideal.temp.toFixed(1) + " °C.");
    if (c.tamp < ideal.tamp - 7) notes.push("Light tamp — the puck channeled.");
    var time = shot;
    var outRatio = ratio;
  } else {
    const total = c.finishedAt ?? c.t;
    const bloom = c.bloomAt ?? 0;
    const ratio = c.water / o.dose;
    const grindS = closeness(c.grind, ideal.grind, 1.0, 9);
    const tempS = band(c.temp, 90, 96, 3) * (0.55 + 0.45 * closeness(c.temp, ideal.temp, 0.8, 4));
    const bloomS = band(bloom, 30, 45, 20);
    const timeS = band(total, 150, 210, 60);
    const ratioS = closeness(ratio, o.ratio, 0.5, 4);
    parts = { grind: grindS, temp: tempS, bloom: bloomS, time: timeS, ratio: ratioS };
    if (bloomS < 1) notes.push(bloom < 30 ? "Bloom cut short at " + bloom.toFixed(0) + " s." : "Bloom ran " + bloom.toFixed(0) + " s.");
    else notes.push("Bloom " + bloom.toFixed(0) + " s — even degassing.");
    if (timeS < 1) notes.push("Total brew " + fmtTime(total) + " missed the 2:30–3:30 window.");
    if (ratioS < 1) notes.push("Poured 1:" + ratio.toFixed(1) + " vs ticket 1:16.");
    var time = total;
    var outRatio = ratio;
  }
  const weights = o.method === "espresso"
    ? { grind: 0.18, tamp: 0.14, temp: 0.16, time: 0.30, ratio: 0.22 }
    : { grind: 0.2, temp: 0.16, bloom: 0.18, time: 0.24, ratio: 0.22 };
  let score = 0;
  for (const k of Object.keys(weights)) score += weights[k] * parts[k];
  score = Math.round(score * 100);
  const grade = score >= 92 ? "PERFECT" : score >= 80 ? "GREAT" : score >= 65 ? "GOOD" : score >= 45 ? "OK" : "SOUR";
  return { score, grade, parts, notes, time: Math.round(time * 10) / 10, ratio: Math.round(outRatio * 100) / 100, walked: false };
}

export function fmtTime(s) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return m + ":" + String(r).padStart(2, "0");
}

function serveCup(g) {
  const c = g.cup;
  const o = currentOrder(g);
  const res = judgeCup(c);
  if (g.patienceLimit > 0 && o.patience > 0) {
    const expected = o.method === "pourover" ? 175 : 36;
    const speed = clamp(1 - Math.max(0, g.orderClock - expected - o.patience * 0.35) / o.patience, 0.75, 1);
    res.score = Math.round(res.score * speed);
  }
  res.grade = res.score >= 92 ? "PERFECT" : res.score >= 80 ? "GREAT" : res.score >= 65 ? "GOOD" : res.score >= 45 ? "OK" : "SOUR";
  c.result = res;
  g.cups.push({ index: g.index, drink: o.drink, guest: o.guest, score: res.score, grade: res.grade, time: res.time, ratio: res.ratio, walked: false });
  if (res.score >= 80) { g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); }
  else g.combo = 0;
  g.score += res.score + (g.combo > 1 ? (g.combo - 1) * 10 : 0);
  if (res.score < 45) g.strikes += 1;
  g.events.push({ type: "serve", score: res.score });
  nextOrder(g);
}

function nextOrder(g) {
  g.index += 1;
  g.orderClock = 0;
  if (g.strikes >= g.strikesMax && (g.mode === "endless" || g.patienceLimit > 0)) { g.status = "lost"; return; }
  if (g.mode === "endless") {
    if (g.index >= g.orders.length) { g.status = "won"; return; }
  } else if (g.index >= g.orders.length) {
    g.status = "done";
    return;
  }
  g.cup = newCup(g.orders[g.index]);
}

export function scoreShift(g) {
  const served = g.cups.filter((c) => !c.walked);
  const avg = g.cups.length ? Math.round(g.cups.reduce((s, c) => s + c.score, 0) / g.cups.length) : 0;
  const finished = g.status !== "playing";
  let won;
  if (g.mode === "endless") won = g.cups.length > 0;
  else won = finished && g.status !== "lost" && avg >= 60;
  const stars = !won ? 0 : avg >= 90 ? 3 : avg >= 76 ? 2 : 1;
  return {
    mode: g.mode,
    status: g.status,
    finished,
    won,
    score: g.mode === "endless" ? g.score : avg * 10 + g.score % 10,
    average: avg,
    stars: g.mode === "endless" ? 0 : stars,
    cupsServed: served.length,
    cups: g.cups.length,
    walked: g.cups.filter((c) => c.walked).length,
    strikes: g.strikes,
    maxCombo: g.maxCombo,
    perfects: g.cups.filter((c) => c.score >= 92).length,
    time: Math.round(g.clock * 10) / 10
  };
}

export function buildShareCard(dateStr, scoring) {
  const cups = scoring.cupGrades || [];
  const glyphs = cups.map((s) => (s >= 92 ? "🟫" : s >= 80 ? "🟧" : s >= 60 ? "🟨" : s >= 45 ? "⬜" : "⬛")).join("");
  return [
    "BREWCRAFT DAILY ROAST " + dateStr,
    glyphs,
    "Avg " + scoring.average + " · " + scoring.perfects + " perfect · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars)
  ].join("\n");
}

// ---------------------------------------------------------------- replay
const TYPES = new Set(["grind", "tamp", "temp", "start", "bloomEnd", "pourOn", "pourOff", "stop", "serve", "wait"]);

export function sanitizeActions(list) {
  if (!Array.isArray(list)) throw new Error("actions must be an array");
  if (list.length > 6000) throw new Error("too many actions");
  return list.map((a) => {
    if (!a || typeof a !== "object" || !TYPES.has(a.type)) throw new Error("bad action");
    const out = { type: a.type };
    if (a.type === "grind" || a.type === "tamp" || a.type === "temp") {
      const v = Number(a.value);
      if (!Number.isFinite(v)) throw new Error("bad value");
      out.value = v;
    }
    if (a.type === "wait") {
      const v = Number(a.dt);
      if (!Number.isFinite(v) || v < 0) throw new Error("bad dt");
      out.dt = Math.min(v, 400);
    }
    return out;
  });
}

export function replayShift(shift, actions) {
  const g = createShift(shift);
  for (const a of actions) {
    applyAction(g, a);
    if (g.status !== "playing") break;
  }
  return g;
}

// ---------------------------------------------------------------- barista bot (demo + solvability)
export function botPlanForCup(order) {
  const ideal = order.ideal;
  const acts = [
    { type: "grind", value: ideal.grind },
    { type: "temp", value: ideal.temp }
  ];
  if (order.method === "espresso") {
    acts.push({ type: "tamp", value: ideal.tamp });
    acts.push({ type: "start" });
    const secs = predictShotSeconds(order, ideal.grind, ideal.tamp, ideal.temp);
    acts.push({ type: "wait", dt: Math.round(secs * 100) / 100 });
    acts.push({ type: "stop" });
    acts.push({ type: "serve" });
  } else {
    acts.push({ type: "start" });
    acts.push({ type: "wait", dt: 38 });
    acts.push({ type: "bloomEnd" });
    // pulse pour: pour until target water, in 3 pulses
    const need = order.targetYield - BLOOM_WATER;
    const pourSecs = need / POUR_RATE;
    const pulse = pourSecs / 3;
    for (let i = 0; i < 3; i++) {
      acts.push({ type: "pourOn" });
      acts.push({ type: "wait", dt: Math.round(pulse * 100) / 100 });
      acts.push({ type: "pourOff" });
      if (i < 2) acts.push({ type: "wait", dt: 4 });
    }
    for (let i = 0; i < 60; i++) acts.push({ type: "wait", dt: 5, untilDrawn: true });
    acts.push({ type: "serve" });
  }
  return acts;
}

export function runBot(shift) {
  const g = createShift(shift);
  const log = [];
  let guard = 0;
  while (g.status === "playing" && guard++ < 500) {
    const plan = botPlanForCup(currentOrder(g));
    for (const a of plan) {
      if (g.status !== "playing") break;
      const before = g.index;
      if (a.untilDrawn && g.cup.phase === "drawn") continue;
      log.push(a.untilDrawn ? { type: "wait", dt: a.dt } : a);
      applyAction(g, a);
      if (g.index !== before) break;
    }
  }
  return { game: g, log };
}

export function cupGrades(g) {
  return g.cups.map((c) => c.score);
}
