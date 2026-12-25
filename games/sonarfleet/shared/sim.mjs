// SonarFleet simulation — deterministic, isomorphic (Node tests + browser canvas).
// World units are nautical miles. Bearings are degrees true (000 = north, clockwise).
// Vendored ForgeKit core primitives (hashString, mulberry32, dailySeed, formatShareCard),
// inlined so this module is standalone when served at /shared/sim.mjs or packed statically.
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
  const s = Math.max(0, Math.min(stars, maxStars));
  const starStr = "★".repeat(s) + "☆".repeat(maxStars - s);
  const header = (title + " " + mode + (dateStr ? " " + dateStr : "")).trim();
  const statsParts = [starStr];
  if (score !== undefined && score !== null) statsParts.push("SCORE " + score);
  if (streak > 0) statsParts.push("STREAK " + streak + "d");
  const lines = [header, statsParts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length > 0) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

export const WORLD = { w: 100, h: 64 };
export const DT = 0.1;
export const EXIT_X = 93;

export const RULES = {
  convoySpeed: 0.5,
  escortSpeed: 2.3,
  subPatrolSpeed: 0.5,
  subAttackSpeed: 1.05,
  subEvadeSpeed: 1.7,
  torpedoSpeed: 2.7,
  torpedoLife: 17,
  torpedoHit: 1.25,
  torpedoDetect: 36,
  decoyLure: 1.7,
  decoyLife: 11,
  decoyKill: 1.5,
  buoyLife: 80,
  buoyRange: 34,
  buoyError: 1.6,
  chargeSink: 2.6,
  chargeRadius: 3.3,
  pingRadius: 17,
  pingReveal: 5,
  ranges: { buoy: 24, decoy: 15, charge: 7.5 }
};

export const CAMPAIGN = [
  { id: 1, name: "DENMARK STRAIT", code: "DS-1", subs: 1, merchants: 3, buoys: 8, decoys: 3, charges: 7, fireEvery: 30, firstFire: 24, aggression: 0.8, brief: "One boat shadows the convoy. Lay two buoys on opposite beams and read where the amber lines cross." },
  { id: 2, name: "GIUK GAP", code: "GG-2", subs: 2, merchants: 3, buoys: 8, decoys: 4, charges: 8, fireEvery: 27, firstFire: 20, aggression: 0.9, brief: "Two boats. Pair bearing lines carefully: crossed lines from different boats make false fixes." },
  { id: 3, name: "BEAR ISLAND", code: "BI-3", subs: 2, merchants: 3, buoys: 7, decoys: 4, charges: 7, fireEvery: 24, firstFire: 18, aggression: 1.0, brief: "Ice closes the northern lane. Boats fire sooner; keep a decoy in reserve." },
  { id: 4, name: "BAY OF BISCAY", code: "BB-4", subs: 3, merchants: 4, buoys: 8, decoys: 4, charges: 8, fireEvery: 23, firstFire: 17, aggression: 1.0, brief: "A three-boat patrol line. Triangulate, then run the escort over the fix." },
  { id: 5, name: "NORTH CAPE", code: "NC-5", subs: 3, merchants: 3, buoys: 7, decoys: 4, charges: 8, fireEvery: 21, firstFire: 15, aggression: 1.1, brief: "Narrow water, wolfpack tactics. Expect torpedoes from both beams." },
  { id: 6, name: "MURMANSK RUN", code: "MR-6", subs: 4, merchants: 4, buoys: 8, decoys: 5, charges: 9, fireEvery: 19, firstFire: 14, aggression: 1.15, brief: "Four boats hunting a four-ship convoy. Every buoy, decoy and charge counts." }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function coastProfile(rng, base, amp, sign) {
  const pts = [];
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  for (let x = 0; x <= WORLD.w; x += 4) {
    const y = base + sign * (Math.sin(x * 0.07 + p1) * amp + Math.sin(x * 0.19 + p2) * amp * 0.45);
    pts.push([x, Math.round(y * 10) / 10]);
  }
  return pts;
}

export function getCampaignMission(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id)) || CAMPAIGN[0];
  return buildMission(spec, "sonarfleet-campaign-" + spec.id, { mode: "campaign", id: spec.id });
}

export function getDailyMission(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const { rng } = dailySeed(date, "sonarfleet-daily");
  const subs = 2 + Math.floor(rng() * 2);
  const spec = {
    id: 0,
    name: "DAILY CROSSING",
    code: "DX-" + date.slice(5).replace("-", ""),
    subs,
    merchants: 3,
    buoys: 8,
    decoys: 4,
    charges: 8,
    fireEvery: 25 - subs,
    firstFire: 19,
    aggression: 1,
    brief: "UTC-seeded strait for " + date + ". Same water for every commander today."
  };
  return buildMission(spec, "sonarfleet-daily-" + date, { mode: "daily", date });
}

export function getEndlessMission(leg, seed = "atlantic") {
  const n = Math.max(1, Math.min(60, Math.floor(Number(leg) || 1)));
  const s = String(seed || "atlantic").slice(0, 40);
  const subs = Math.min(5, 1 + Math.floor((n + 1) / 2));
  const spec = {
    id: n,
    name: "ATLANTIC LEG " + String(n).padStart(2, "0"),
    code: "EA-" + n,
    subs,
    merchants: 3,
    buoys: Math.max(6, 9 - Math.floor(n / 3)),
    decoys: 4,
    charges: Math.max(6, 9 - Math.floor(n / 4)),
    fireEvery: Math.max(15, 30 - n * 1.5),
    firstFire: Math.max(12, 24 - n),
    aggression: Math.min(1.3, 0.85 + n * 0.05),
    brief: "Endless Atlantic. Each leg adds boats and shortens the time between salvoes."
  };
  return buildMission(spec, "sonarfleet-endless-" + s + "-" + n, { mode: "endless", leg: n, seed: s });
}

function buildMission(spec, seedKey, meta) {
  const rng = mulberry32(hashString(seedKey));
  const north = coastProfile(rng, 6.5, 2.2, 1);
  const south = coastProfile(rng, 57.5, 2.2, -1);
  const lane = 31 + (rng() - 0.5) * 4;
  const subs = [];
  for (let i = 0; i < spec.subs; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = 34 + rng() * 50;
    const y = lane + side * (12 + rng() * 9);
    subs.push({
      x: Math.round(x * 10) / 10,
      y: Math.round(Math.max(12, Math.min(52, y)) * 10) / 10,
      side,
      phase: rng() * Math.PI * 2,
      firstFire: spec.firstFire + i * 5 + rng() * 4
    });
  }
  return {
    ...meta,
    name: spec.name,
    code: spec.code,
    brief: spec.brief,
    seedKey,
    lane: Math.round(lane * 10) / 10,
    north,
    south,
    merchants: spec.merchants,
    subs,
    stores: { buoy: spec.buoys, decoy: spec.decoys, charge: spec.charges, ping: 3 },
    fireEvery: spec.fireEvery,
    aggression: spec.aggression
  };
}

export function createGame(mission) {
  const lane = mission.lane;
  const merchants = [];
  for (let i = 0; i < mission.merchants; i++) {
    merchants.push({
      id: "M" + (i + 1),
      x: 9 - i * 3.4,
      y: lane + (i % 2 === 0 ? -1.3 : 1.3),
      alive: true,
      arrived: false,
      hp: 1
    });
  }
  const subs = mission.subs.map((s, i) => ({
    id: "S" + (i + 1),
    x: s.x,
    y: s.y,
    side: s.side,
    phase: s.phase,
    alive: true,
    state: "shadow",
    fireAt: s.firstFire,
    evadeUntil: 0,
    revealedUntil: 0,
    heading: 0
  }));
  return {
    mission,
    t: 0,
    tick: 0,
    status: "active",
    merchants,
    escort: { x: 12, y: lane + 5.5, tx: null, ty: null, heading: 90 },
    subs,
    buoys: [],
    decoys: [],
    charges: [],
    torpedoes: [],
    blasts: [],
    events: [],
    log: [],
    stores: { ...mission.stores },
    stats: { buoysDropped: 0, decoysUsed: 0, decoysLured: 0, chargesDropped: 0, subsSunk: 0, torpedoesFired: 0, pings: 0, merchantsLost: 0 },
    nextId: 1,
    rngState: hashString(mission.seedKey + "::live")
  };
}

function rand(g) {
  g.rngState = (g.rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(g.rngState ^ (g.rngState >>> 15), 1 | g.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function bearingDeg(from, to) {
  const d = (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI;
  return (d + 360) % 360;
}

function angDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function pushLog(g, text, kind = "info") {
  g.log.unshift({ t: g.t, text, kind });
  if (g.log.length > 40) g.log.length = 40;
  g.events.push({ t: g.t, text, kind });
}

export function convoyCenter(g) {
  const live = g.merchants.filter((m) => m.alive && !m.arrived);
  const pool = live.length ? live : g.merchants.filter((m) => m.alive);
  if (!pool.length) return { x: g.escort.x, y: g.escort.y };
  return {
    x: pool.reduce((s, m) => s + m.x, 0) / pool.length,
    y: pool.reduce((s, m) => s + m.y, 0) / pool.length
  };
}

function clampWorld(p) {
  return { x: Math.max(1, Math.min(WORLD.w - 1, p.x)), y: Math.max(1, Math.min(WORLD.h - 1, p.y)) };
}

export function applyCommand(g, cmd) {
  if (!cmd || typeof cmd !== "object") return { ok: false, reason: "bad command" };
  if (g.status !== "active") return { ok: false, reason: "mission over" };
  const type = cmd.type;
  if (type === "helm") {
    const p = clampWorld({ x: Number(cmd.x), y: Number(cmd.y) });
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return { ok: false, reason: "bad point" };
    g.escort.tx = p.x;
    g.escort.ty = p.y;
    return { ok: true };
  }
  if (type === "buoy" || type === "decoy" || type === "charge") {
    const p = clampWorld({ x: Number(cmd.x), y: Number(cmd.y) });
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return { ok: false, reason: "bad point" };
    if (g.stores[type] <= 0) return { ok: false, reason: "stores exhausted" };
    const range = RULES.ranges[type];
    if (dist(g.escort, p) > range + 0.01) return { ok: false, reason: "out of launch range" };
    g.stores[type] -= 1;
    const id = type[0].toUpperCase() + g.nextId++;
    if (type === "buoy") {
      g.buoys.push({ id, x: p.x, y: p.y, born: g.t, until: g.t + RULES.buoyLife });
      g.stats.buoysDropped += 1;
      pushLog(g, id + " PASSIVE BUOY DEPLOYED", "buoy");
    } else if (type === "decoy") {
      g.decoys.push({ id, x: p.x, y: p.y, born: g.t, until: g.t + RULES.decoyLife });
      g.stats.decoysUsed += 1;
      pushLog(g, id + " NOISEMAKER AWAY", "decoy");
    } else {
      g.charges.push({ id, x: p.x, y: p.y, born: g.t, detonate: g.t + RULES.chargeSink });
      g.stats.chargesDropped += 1;
      pushLog(g, id + " DEPTH CHARGE SET " + RULES.chargeSink.toFixed(1) + "S", "charge");
    }
    return { ok: true, id };
  }
  if (type === "ping") {
    if (g.stores.ping <= 0) return { ok: false, reason: "no ping charges" };
    g.stores.ping -= 1;
    g.stats.pings += 1;
    let seen = 0;
    for (const s of g.subs) {
      if (!s.alive) continue;
      if (dist(s, g.escort) <= RULES.pingRadius) {
        s.revealedUntil = g.t + RULES.pingReveal;
        seen += 1;
      }
      // active ping gives the escort away: nearby boats press the attack sooner
      if (dist(s, g.escort) <= RULES.pingRadius * 1.8) s.fireAt = Math.max(g.t + 3, s.fireAt - 5);
    }
    pushLog(g, "ACTIVE PING — " + seen + " CONTACT" + (seen === 1 ? "" : "S"), "ping");
    return { ok: true, seen };
  }
  return { ok: false, reason: "unknown command" };
}

function moveToward(obj, tx, ty, speed, dt) {
  const dx = tx - obj.x;
  const dy = ty - obj.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return 0;
  const step = Math.min(d, speed * dt);
  obj.x += (dx / d) * step;
  obj.y += (dy / d) * step;
  obj.heading = bearingDeg({ x: 0, y: 0 }, { x: dx, y: dy });
  return d - step;
}

function fireTorpedo(g, s) {
  const live = g.merchants.filter((m) => m.alive && !m.arrived);
  if (!live.length) return;
  let target = live[0];
  for (const m of live) if (dist(m, s) < dist(target, s)) target = m;
  // lead the target
  const flight = dist(target, s) / RULES.torpedoSpeed;
  const aim = { x: target.x + RULES.convoySpeed * flight, y: target.y };
  g.torpedoes.push({
    id: "T" + g.nextId++,
    x: s.x,
    y: s.y,
    heading: bearingDeg(s, aim),
    targetId: target.id,
    decoyId: null,
    born: g.t,
    trail: [{ x: s.x, y: s.y }],
    alive: true,
    detected: false
  });
  g.stats.torpedoesFired += 1;
  s.state = "shadow";
  s.fireAt = g.t + g.mission.fireEvery * (0.85 + rand(g) * 0.3);
  // break away from the firing point
  s.evadeUntil = g.t + 6;
}

function stepSubs(g, dt) {
  const c = convoyCenter(g);
  for (const s of g.subs) {
    if (!s.alive) continue;
    if (g.t < s.evadeUntil) {
      const away = { x: s.x + (s.x - c.x), y: s.y + (s.y - c.y) * 1.6 };
      moveToward(s, away.x, away.y, RULES.subEvadeSpeed, dt);
      s.state = "evade";
    } else {
      const wantFire = g.t >= s.fireAt - 9;
      const standoff = wantFire ? 11 : 17;
      const tx = c.x + 6 + Math.sin(g.t * 0.05 + s.phase) * 3;
      const ty = c.y + s.side * standoff;
      const speed = wantFire ? RULES.subAttackSpeed : RULES.subPatrolSpeed * 1.6;
      moveToward(s, tx, ty, speed, dt);
      s.state = wantFire ? "attack" : "shadow";
      if (g.t >= s.fireAt && dist(s, c) < 24) fireTorpedo(g, s);
    }
    s.x = Math.max(2, Math.min(WORLD.w - 2, s.x));
    s.y = Math.max(9, Math.min(WORLD.h - 9, s.y));
  }
}

function stepTorpedoes(g, dt) {
  const liveDecoys = g.decoys.filter((d) => d.until > g.t);
  for (const tp of g.torpedoes) {
    if (!tp.alive) continue;
    // seeker: loudest noisemaker wins
    let lure = null;
    for (const d of liveDecoys) {
      if (dist(d, tp) <= 15 && (!lure || dist(d, tp) < dist(lure, tp))) lure = d;
    }
    let goal = null;
    if (lure) {
      goal = lure;
      if (tp.decoyId !== lure.id) {
        tp.decoyId = lure.id;
        pushLog(g, tp.id + " SEEKING NOISEMAKER " + lure.id, "decoy");
      }
    } else {
      tp.decoyId = null;
      let target = g.merchants.find((m) => m.id === tp.targetId && m.alive && !m.arrived);
      if (!target) {
        const live = g.merchants.filter((m) => m.alive && !m.arrived);
        target = live.sort((a, b) => dist(a, tp) - dist(b, tp))[0] || null;
        if (target) tp.targetId = target.id;
      }
      goal = target;
    }
    if (goal) {
      const want = bearingDeg(tp, goal);
      let diff = ((want - tp.heading + 540) % 360) - 180;
      const maxTurn = 70 * dt;
      tp.heading = (tp.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)) + 360) % 360;
    }
    const rad = (tp.heading * Math.PI) / 180;
    tp.x += Math.sin(rad) * RULES.torpedoSpeed * dt;
    tp.y -= Math.cos(rad) * RULES.torpedoSpeed * dt;
    if (g.tick % 3 === 0) {
      tp.trail.push({ x: tp.x, y: tp.y });
      if (tp.trail.length > 40) tp.trail.shift();
    }
    if (!tp.detected) {
      const hearer = [g.escort, ...g.merchants.filter((m) => m.alive)];
      if (hearer.some((h) => dist(h, tp) <= RULES.torpedoDetect)) {
        tp.detected = true;
        pushLog(g, "TORPEDO IN THE WATER — " + tp.id + " BRG " + String(Math.round(bearingDeg(g.escort, tp))).padStart(3, "0"), "torpedo");
      }
    }
    if (lure && dist(lure, tp) <= RULES.decoyKill) {
      tp.alive = false;
      g.stats.decoysLured += 1;
      g.blasts.push({ x: tp.x, y: tp.y, born: g.t, kind: "decoy" });
      pushLog(g, tp.id + " DETONATED ON NOISEMAKER " + lure.id, "decoy");
      continue;
    }
    if (!lure) {
      for (const m of g.merchants) {
        if (!m.alive || m.arrived) continue;
        if (dist(m, tp) <= RULES.torpedoHit) {
          tp.alive = false;
          m.alive = false;
          g.stats.merchantsLost += 1;
          g.blasts.push({ x: m.x, y: m.y, born: g.t, kind: "hit" });
          pushLog(g, "MERCHANT " + m.id + " TORPEDOED", "loss");
          break;
        }
      }
    }
    if (tp.alive && (g.t - tp.born > RULES.torpedoLife || tp.x < -2 || tp.x > WORLD.w + 2 || tp.y < -2 || tp.y > WORLD.h + 2)) {
      tp.alive = false;
      pushLog(g, tp.id + " RAN OUT OF FUEL", "info");
    }
  }
}

function stepCharges(g) {
  for (const ch of g.charges) {
    if (ch.done || g.t < ch.detonate) continue;
    ch.done = true;
    let kills = 0;
    for (const s of g.subs) {
      if (!s.alive) continue;
      if (dist(s, ch) <= RULES.chargeRadius) {
        s.alive = false;
        kills += 1;
        g.stats.subsSunk += 1;
        pushLog(g, "SUBMARINE DESTROYED AT " + ch.id, "kill");
      } else if (dist(s, ch) <= RULES.chargeRadius * 2.6) {
        s.evadeUntil = g.t + 7;
        s.fireAt += 6;
      }
    }
    g.blasts.push({ x: ch.x, y: ch.y, born: g.t, kind: kills ? "kill" : "charge" });
    if (!kills) pushLog(g, ch.id + " DETONATED — NO KILL", "charge");
  }
}

export function step(g, dt = DT) {
  if (g.status !== "active") return g;
  g.t += dt;
  g.tick += 1;
  for (const m of g.merchants) {
    if (!m.alive || m.arrived) continue;
    m.x += RULES.convoySpeed * dt;
    if (m.x >= EXIT_X) m.arrived = true;
  }
  const e = g.escort;
  if (e.tx !== null) {
    const left = moveToward(e, e.tx, e.ty, RULES.escortSpeed, dt);
    if (left <= 0.01) {
      e.tx = null;
      e.ty = null;
    }
  }
  stepSubs(g, dt);
  stepTorpedoes(g, dt);
  stepCharges(g);
  g.buoys = g.buoys.filter((b) => b.until > g.t);
  g.decoys = g.decoys.filter((d) => d.until > g.t + 2);
  g.blasts = g.blasts.filter((b) => g.t - b.born < 3);

  const liveMerchants = g.merchants.filter((m) => m.alive);
  const pending = g.merchants.filter((m) => m.alive && !m.arrived);
  const torpsLive = g.torpedoes.some((tp) => tp.alive);
  if (!liveMerchants.length) {
    g.status = "lost";
    pushLog(g, "CONVOY LOST", "loss");
  } else if (!pending.length && !torpsLive) {
    g.status = "won";
    pushLog(g, "CONVOY CLEAR OF THE STRAIT", "win");
  } else if (g.t > 420) {
    g.status = liveMerchants.some((m) => m.arrived) ? "won" : "lost";
  }
  return g;
}

// Passive sonobuoy contacts: bearing-only lines with small deterministic error.
export function buoyContacts(g) {
  const out = [];
  for (const b of g.buoys) {
    const heard = [];
    for (const s of g.subs) {
      if (!s.alive) continue;
      const d = dist(b, s);
      // evading boats run fast and are loud; shadowing boats are quiet
      const loud = s.state === "evade" ? 1.15 : s.state === "attack" ? 1.0 : 0.82;
      if (d <= RULES.buoyRange * loud) heard.push({ s, d });
    }
    heard.sort((a, b2) => a.d - b2.d);
    for (const h of heard.slice(0, 2)) {
      const wobble = Math.sin(g.t * 0.35 + hashString(b.id + h.s.id) % 7) * RULES.buoyError;
      const brg = (bearingDeg(b, h.s) + wobble + 360) % 360;
      out.push({ buoyId: b.id, x: b.x, y: b.y, bearing: brg, strength: Math.max(0.15, 1 - h.d / RULES.buoyRange) });
    }
  }
  return out;
}

function rayIntersect(a, b) {
  const ra = (a.bearing * Math.PI) / 180;
  const rb = (b.bearing * Math.PI) / 180;
  const dax = Math.sin(ra), day = -Math.cos(ra);
  const dbx = Math.sin(rb), dby = -Math.cos(rb);
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b.x - a.x) * dby - (b.y - a.y) * dbx) / denom;
  const u = ((b.x - a.x) * day - (b.y - a.y) * dax) / denom;
  if (t < 0.5 || u < 0.5) return null;
  return { x: a.x + dax * t, y: a.y + day * t, cut: angDiff(a.bearing, b.bearing) };
}

// Candidate fixes: intersections of bearing lines from different buoys.
export function candidateFixes(g) {
  const contacts = buoyContacts(g);
  const fixes = [];
  for (let i = 0; i < contacts.length; i++) {
    for (let j = i + 1; j < contacts.length; j++) {
      const a = contacts[i], b = contacts[j];
      if (a.buoyId === b.buoyId) continue;
      const p = rayIntersect(a, b);
      if (!p) continue;
      const cut = Math.min(p.cut, 180 - p.cut);
      if (cut < 18) continue;
      if (p.x < 0 || p.x > WORLD.w || p.y < 0 || p.y > WORLD.h) continue;
      fixes.push({ x: p.x, y: p.y, cut, a: a.buoyId, b: b.buoyId, quality: Math.min(a.strength, b.strength) * (cut / 90) });
    }
  }
  // merge near-duplicates
  const merged = [];
  for (const f of fixes.sort((x, y) => y.quality - x.quality)) {
    const near = merged.find((m) => Math.hypot(m.x - f.x, m.y - f.y) < 2.2);
    if (near) {
      near.support += 1;
      near.quality = Math.max(near.quality, f.quality);
    } else merged.push({ ...f, support: 1 });
  }
  return merged;
}

export function scoreGame(g) {
  const saved = g.merchants.filter((m) => m.alive).length;
  const total = g.merchants.length;
  const won = g.status === "won";
  let score = saved * 600 + g.stats.subsSunk * 450 + g.stats.decoysLured * 150;
  score += Math.max(0, g.stores.charge) * 20 + Math.max(0, g.stores.decoy) * 15;
  if (won && saved === total) score += 500;
  if (!won) score = Math.round(score * 0.45);
  let stars = 0;
  if (won) {
    stars = 1;
    if (saved === total) stars = 2;
    if (saved === total && g.stats.subsSunk >= Math.ceil(g.subs.length / 2)) stars = 3;
  }
  return { score: Math.max(0, Math.round(score)), stars, saved, total, won };
}

export function buildShareCard(g, { streak = 0 } = {}) {
  const sc = scoreGame(g);
  const m = g.mission;
  const rows = [];
  rows.push(g.merchants.map((mm) => (mm.alive ? "🟦" : "⬛")).join("") + " CONVOY " + sc.saved + "/" + sc.total);
  rows.push(g.subs.map((s) => (s.alive ? "🌊" : "💥")).join("") + " WOLFPACK " + g.stats.subsSunk + "/" + g.subs.length + " SUNK");
  rows.push("◉ BUOYS " + g.stats.buoysDropped + "  ◌ DECOYS " + g.stats.decoysLured + "/" + g.stats.decoysUsed + " LURED");
  const mode = m.mode === "daily" ? "DAILY CROSSING" : m.mode === "endless" ? "ENDLESS ATLANTIC" : "ESCORT";
  return formatShareCard({
    title: "SONARFLEET",
    mode,
    dateStr: m.mode === "daily" ? m.date : m.code,
    score: sc.score,
    stars: sc.stars,
    streak: m.mode === "daily" ? streak : 0,
    gridRows: rows,
    tag: sc.won ? "CONVOY ESCORTED" : "CONVOY LOST"
  });
}

// Verification autopilot: lays a buoy barrier, decoys inbound torpedoes, charges supported fixes.
export function autopilot(g, mem) {
  const cmds = [];
  const c = convoyCenter(g);
  const e = g.escort;
  if (g.t >= mem.nextBuoy && g.stores.buoy > 0) {
    const side = mem.buoySide;
    const ahead = Math.min(WORLD.w - 4, c.x + 14 + (mem.buoyCount % 2) * 6);
    cmds.push({ type: "buoy", x: ahead, y: c.y + side * 8.5 });
    mem.buoySide = -side;
    mem.buoyCount += 1;
    mem.nextBuoy = g.t + 17;
  }
  const threat = g.torpedoes.filter((tp) => tp.alive && tp.detected && !tp.decoyId).sort((a, b) => dist(a, c) - dist(b, c))[0];
  if (threat && g.stores.decoy > 0 && g.t >= mem.nextDecoy) {
    const live = g.merchants.find((m) => m.id === threat.targetId) || c;
    const dx = threat.x - live.x, dy = threat.y - live.y;
    const d = Math.hypot(dx, dy) || 1;
    const px = threat.x + (dx / d) * 2.5 + (-dy / d) * 2.2;
    const py = threat.y + (dy / d) * 2.5 + (dx / d) * 2.2;
    if (dist(e, { x: px, y: py }) <= RULES.ranges.decoy) {
      cmds.push({ type: "decoy", x: px, y: py });
      mem.nextDecoy = g.t + 4;
    }
  }
  const fixes = candidateFixes(g).filter((f) => f.support >= 1);
  if (fixes.length && g.stores.charge > 0 && g.t >= mem.nextCharge) {
    const f = fixes[0];
    if (dist(e, f) <= RULES.ranges.charge - 0.5) {
      cmds.push({ type: "charge", x: f.x, y: f.y });
      mem.nextCharge = g.t + 3.2;
      mem.target = null;
    } else {
      mem.target = { x: f.x, y: f.y };
    }
  }
  if (mem.target) {
    cmds.push({ type: "helm", x: mem.target.x, y: mem.target.y });
    if (dist(e, mem.target) < 1) mem.target = null;
  } else if (threat && dist(e, threat) > 6) {
    cmds.push({ type: "helm", x: (threat.x + c.x) / 2, y: (threat.y + c.y) / 2 });
  } else if (e.tx === null && (Math.abs(e.x - (c.x + 3)) > 5 || Math.abs(e.y - (c.y + 4)) > 5)) {
    cmds.push({ type: "helm", x: c.x + 3, y: c.y + 4 });
  }
  return cmds;
}

export function newAutopilotMemory() {
  return { nextBuoy: 1, buoySide: -1, buoyCount: 0, nextDecoy: 0, nextCharge: 0, target: null };
}

export function simulateAutopilot(mission, maxSeconds = 420) {
  const g = createGame(mission);
  const mem = newAutopilotMemory();
  while (g.status === "active" && g.t < maxSeconds) {
    if (g.tick % 5 === 0) for (const cmd of autopilot(g, mem)) applyCommand(g, cmd);
    step(g);
  }
  return g;
}

export function publicMission(m) {
  // Subs are hidden from the client briefing? The client runs the sim itself, so ship full mission.
  return JSON.parse(JSON.stringify(m));
}
