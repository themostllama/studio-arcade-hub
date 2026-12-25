// DepthCharge — deterministic isomorphic engine (Node + browser).
// Surface destroyer vs. diving U-boats: steer along the surface, set the depth-charge
// pistol (SHALLOW / MID / DEEP), and roll timed barrels off the port/starboard racks
// so they detonate at the sub's depth just as it passes underneath. Dodge rising sea-mines.

export const WORLD = Object.freeze({
  W: 960,
  H: 600,
  SURFACE_Y: 96,
  SEABED_Y: 566,
  DEPTH_Y: Object.freeze([0, 226, 356, 486]),
  DEPTH_NAMES: Object.freeze(["", "SHALLOW", "MID", "DEEP"]),
  SHIP_HALF: 58,
  SHIP_SPEED: 330,
  RACK_OFFSET: 50,
  CHARGE_FALL: 118,
  CHARGE_SINK_VX: 34,
  BLAST_RX: 64,
  BLAST_RY: 46,
  SUB_HALF: 40,
  MINE_R: 15,
  RELOAD: 1.05,
  DT: 1 / 60
});

export const CAMPAIGN_PATROLS = Object.freeze([
  { id: 1, name: "Harbor Shakedown", quota: 4, hull: 3, subSpeed: 62, mines: 0, mineSpeed: 0, depths: [1], gap: 3.4, maxEscapes: 3 },
  { id: 2, name: "Channel Sweep", quota: 5, hull: 3, subSpeed: 72, mines: 2, mineSpeed: 34, depths: [1, 2], gap: 3.2, maxEscapes: 3 },
  { id: 3, name: "Shelf Break", quota: 6, hull: 3, subSpeed: 82, mines: 3, mineSpeed: 40, depths: [1, 2, 3], gap: 3.0, maxEscapes: 3 },
  { id: 4, name: "Night Convoy", quota: 7, hull: 3, subSpeed: 94, mines: 4, mineSpeed: 46, depths: [2, 3, 1], gap: 2.8, maxEscapes: 3 },
  { id: 5, name: "Wolfpack Alley", quota: 8, hull: 3, subSpeed: 104, mines: 5, mineSpeed: 52, depths: [3, 1, 2, 3], gap: 2.5, maxEscapes: 4 },
  { id: 6, name: "Atlantic Gate", quota: 9, hull: 3, subSpeed: 116, mines: 6, mineSpeed: 58, depths: [1, 3, 2, 3, 1, 2], gap: 2.3, maxEscapes: 4 }
]);

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function hashSeed(str) {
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

function round3(n) { return Math.round(n * 1000) / 1000; }

// Build a schedule of subs + mines for one patrol definition.
function buildSchedule(def, rng, startT, opts = {}) {
  const subs = [];
  const mines = [];
  let t = startT + 1.6;
  const count = def.quota + (opts.extraSubs ?? 1);
  for (let i = 0; i < count; i++) {
    const dir = rng() < 0.5 ? 1 : -1;
    const depth = def.depths[Math.floor(rng() * def.depths.length)];
    const speed = def.subSpeed * (0.9 + rng() * 0.25);
    const kind = rng() < 0.16 && def.id >= 3 ? "ace" : "u";
    subs.push({ t: round3(t), dir, depth, speed: round3(speed * (kind === "ace" ? 1.18 : 1)), kind });
    t += def.gap * (0.85 + rng() * 0.35);
  }
  const slowest = Math.min(...subs.map((x) => x.speed));
  const endT = t - def.gap * 0.85 + (WORLD.W + 2 * WORLD.SUB_HALF + 30) / slowest + 1.5;
  for (let i = 0; i < def.mines; i++) {
    const mt = startT + 3 + rng() * Math.max(2, endT - startT - 6);
    mines.push({ t: round3(mt), x: round3(90 + rng() * (WORLD.W - 180)), speed: round3(def.mineSpeed * (0.85 + rng() * 0.3)), drift: round3((rng() - 0.5) * 22) });
  }
  mines.sort((a, b) => a.t - b.t);
  return { subs, mines, endT: round3(endT) };
}

export function getCampaignBook() {
  const rng = mulberry32(hashSeed("depthcharge:campaign:v1"));
  const patrols = [];
  let start = 0;
  for (const def of CAMPAIGN_PATROLS) {
    const sched = buildSchedule(def, rng, start);
    patrols.push({ ...def, startT: round3(start), ...sched });
    start = sched.endT + 1.0;
  }
  return { mode: "campaign", seed: "campaign", patrols, totalTime: round3(start), patrolCount: patrols.length };
}

export function getDailyBook(dateStr = utcDateKey()) {
  const rng = mulberry32(hashSeed("depthcharge:daily:" + dateStr));
  const patrols = [];
  let start = 0;
  for (let i = 0; i < 4; i++) {
    const def = {
      id: i + 2,
      name: "Daily Leg " + (i + 1),
      quota: 4 + i,
      hull: 3,
      subSpeed: 70 + i * 12 + Math.floor(rng() * 8),
      mines: 1 + i + (rng() < 0.5 ? 1 : 0),
      mineSpeed: 36 + i * 6,
      depths: i === 0 ? [1, 2] : [1, 2, 3],
      gap: 3.2 - i * 0.2,
      maxEscapes: 3
    };
    const sched = buildSchedule(def, rng, start);
    patrols.push({ ...def, startT: round3(start), ...sched });
    start = sched.endT + 1.0;
  }
  return { mode: "daily", date: dateStr, seed: "daily:" + dateStr, patrols, totalTime: round3(start), patrolCount: patrols.length };
}

export function getEndlessBook(seed = "atlantic") {
  const rng = mulberry32(hashSeed("depthcharge:endless:" + seed));
  const patrols = [];
  let start = 0;
  for (let i = 0; i < 30; i++) {
    const def = {
      id: Math.min(6, 1 + Math.floor(i / 2)),
      name: "Atlantic Wave " + (i + 1),
      quota: 4 + Math.min(6, Math.floor(i / 2)),
      hull: 3,
      subSpeed: Math.min(150, 64 + i * 4),
      mines: Math.min(9, Math.floor(i / 2) + 1),
      mineSpeed: Math.min(80, 32 + i * 2.2),
      depths: i < 1 ? [1, 2] : [1, 2, 3],
      gap: Math.max(1.7, 3.3 - i * 0.07),
      maxEscapes: 4
    };
    const sched = buildSchedule(def, rng, start, { extraSubs: 1 });
    patrols.push({ ...def, startT: round3(start), ...sched });
    start = sched.endT + 1.0;
  }
  return { mode: "endless", seed, patrols, totalTime: round3(start), patrolCount: patrols.length };
}

export function createRun(book) {
  return {
    t: 0,
    tick: 0,
    shipX: WORLD.W / 2,
    steer: 0,
    depthSetting: 1,
    hull: 3,
    score: 0,
    combo: 0,
    bestCombo: 0,
    lastSinkT: -99,
    sunk: 0,
    escaped: 0,
    minesCleared: 0,
    minesHit: 0,
    chargesDropped: 0,
    patrolIndex: 0,
    patrolSunk: 0,
    patrolEscaped: 0,
    patrolsCleared: 0,
    reload: { port: 0, starboard: 0 },
    subs: [],
    mines: [],
    charges: [],
    blasts: [],
    spawnedSubs: new Set(),
    spawnedMines: new Set(),
    finished: false,
    lost: false,
    won: false,
    events: [],
    invuln: 0,
    nextId: 1,
    mode: book.mode,
    judged: 0,
    sunkByPatrol: {}
  };
}

function patrolAt(book, t) {
  let idx = 0;
  for (let i = 0; i < book.patrols.length; i++) {
    if (t >= book.patrols[i].startT) idx = i;
  }
  return idx;
}

function spawnDue(book, s) {
  book.patrols.forEach((p, pi) => {
    p.subs.forEach((sub, si) => {
      const key = pi + ":" + si;
      if (s.t >= sub.t && !s.spawnedSubs.has(key)) {
        s.spawnedSubs.add(key);
        s.subs.push({
          id: s.nextId++,
          patrol: pi,
          x: sub.dir > 0 ? -WORLD.SUB_HALF - 10 : WORLD.W + WORLD.SUB_HALF + 10,
          y: WORLD.DEPTH_Y[sub.depth],
          depth: sub.depth,
          vx: sub.dir * sub.speed,
          kind: sub.kind,
          alive: true,
          flash: 0
        });
      }
    });
    p.mines.forEach((m, mi) => {
      const key = pi + ":" + mi;
      if (s.t >= m.t && !s.spawnedMines.has(key)) {
        s.spawnedMines.add(key);
        s.mines.push({ id: s.nextId++, patrol: pi, x: m.x, y: WORLD.SEABED_Y + 10, vy: -m.speed, drift: m.drift, alive: true });
      }
    });
  });
}

export function dropCharge(s, side) {
  if (s.finished) return false;
  if (side !== "port" && side !== "starboard") return false;
  if (s.reload[side] > 0) return false;
  const dir = side === "port" ? -1 : 1;
  const x = s.shipX + dir * WORLD.RACK_OFFSET;
  if (x < 8 || x > WORLD.W - 8) return false;
  s.reload[side] = WORLD.RELOAD;
  s.chargesDropped++;
  s.charges.push({
    id: s.nextId++,
    x,
    y: WORLD.SURFACE_Y + 14,
    vx: dir * WORLD.CHARGE_SINK_VX * 0.35,
    side,
    target: s.depthSetting,
    targetY: WORLD.DEPTH_Y[s.depthSetting],
    alive: true
  });
  s.events.push({ t: round3(s.t), type: "drop", side, depth: s.depthSetting, x: round3(x) });
  return true;
}

function detonate(s, c) {
  c.alive = false;
  s.blasts.push({ x: c.x, y: c.y, t: s.t, depth: c.target, hits: 0 });
  let hits = 0;
  for (const sub of s.subs) {
    if (!sub.alive) continue;
    if (Math.abs(sub.x - c.x) <= WORLD.BLAST_RX + WORLD.SUB_HALF * 0.45 && Math.abs(sub.y - c.y) <= WORLD.BLAST_RY) {
      sub.alive = false;
      hits++;
      s.sunk++;
      s.sunkByPatrol[sub.patrol] = (s.sunkByPatrol[sub.patrol] || 0) + 1;
      if (s.t - s.lastSinkT <= 6) s.combo++; else s.combo = 1;
      s.lastSinkT = s.t;
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      const base = sub.depth === 3 ? 300 : sub.depth === 2 ? 200 : 120;
      s.score += Math.round(base * (sub.kind === "ace" ? 1.5 : 1) * (1 + 0.25 * (s.combo - 1)));
      s.events.push({ t: round3(s.t), type: "sink", depth: sub.depth, combo: s.combo });
    }
  }
  for (const m of s.mines) {
    if (!m.alive) continue;
    const dx = m.x - c.x, dy = m.y - c.y;
    if (dx * dx + dy * dy <= 78 * 78) {
      m.alive = false;
      s.minesCleared++;
      s.score += 40;
      s.events.push({ t: round3(s.t), type: "mine-cleared" });
    }
  }
  s.blasts[s.blasts.length - 1].hits = hits;
}

function damageShip(s, cause) {
  if (s.invuln > 0) return;
  s.hull--;
  s.invuln = 1.4;
  s.combo = 0;
  s.events.push({ t: round3(s.t), type: "hit", cause, hull: s.hull });
  if (s.hull <= 0) {
    s.hull = 0;
    s.finished = true;
    s.lost = true;
  }
}

// input: { steer: -1|0|1, port: bool, starboard: bool, depth: 0|1|2|3 }
export function stepRun(book, s, input = {}) {
  if (s.finished) return s;
  const dt = WORLD.DT;
  s.t += dt;
  s.tick++;
  if (input.depth >= 1 && input.depth <= 3) s.depthSetting = input.depth;
  if (input.steer === -1 || input.steer === 0 || input.steer === 1) s.steer = input.steer;
  s.shipX += s.steer * WORLD.SHIP_SPEED * dt;
  s.shipX = Math.max(WORLD.SHIP_HALF + 6, Math.min(WORLD.W - WORLD.SHIP_HALF - 6, s.shipX));
  s.reload.port = Math.max(0, s.reload.port - dt);
  s.reload.starboard = Math.max(0, s.reload.starboard - dt);
  s.invuln = Math.max(0, s.invuln - dt);
  if (input.port) dropCharge(s, "port");
  if (input.starboard) dropCharge(s, "starboard");

  s.patrolIndex = patrolAt(book, s.t);
  spawnDue(book, s);

  for (const c of s.charges) {
    if (!c.alive) continue;
    c.y += WORLD.CHARGE_FALL * dt;
    c.x += c.vx * dt;
    if (c.y >= c.targetY) {
      c.y = c.targetY;
      detonate(s, c);
    }
  }
  s.charges = s.charges.filter((c) => c.alive);

  for (const sub of s.subs) {
    if (!sub.alive) continue;
    sub.x += sub.vx * dt;
    if ((sub.vx > 0 && sub.x > WORLD.W + WORLD.SUB_HALF + 12) || (sub.vx < 0 && sub.x < -WORLD.SUB_HALF - 12)) {
      sub.alive = false;
      sub.escaped = true;
      s.escaped++;
      if (sub.patrol === s.patrolIndex || sub.patrol < s.patrolIndex) s.patrolEscaped++;
      s.combo = 0;
      s.events.push({ t: round3(s.t), type: "escape", depth: sub.depth });
    }
  }
  s.subs = s.subs.filter((x) => x.alive);

  for (const m of s.mines) {
    if (!m.alive) continue;
    m.y += m.vy * dt;
    m.x += m.drift * dt;
    if (m.x < 20 || m.x > WORLD.W - 20) m.drift = -m.drift;
    if (m.y <= WORLD.SURFACE_Y + 16) {
      if (Math.abs(m.x - s.shipX) <= WORLD.SHIP_HALF + WORLD.MINE_R * 0.6) {
        m.alive = false;
        s.minesHit++;
        damageShip(s, "mine");
      } else if (m.y <= WORLD.SURFACE_Y - 10) {
        m.alive = false;
      }
    }
  }
  s.mines = s.mines.filter((m) => m.alive);
  s.blasts = s.blasts.filter((b) => s.t - b.t < 1.1);

  // patrol bookkeeping: a patrol is judged once the clock passes its endT
  // (all of its subs have had time to cross), independent of index rollover.
  if (s.judged === undefined) s.judged = 0;
  while (s.judged < book.patrols.length && s.t >= book.patrols[s.judged].endT - 0.001 && !s.finished) {
    const pi = s.judged;
    const pp = book.patrols[pi];
    const sunkHere = s.sunkByPatrol[pi] || 0;
    const cleared = sunkHere >= Math.min(pp.quota, pp.subs.length);
    if (cleared) s.patrolsCleared++;
    s.events.push({ t: round3(s.t), type: cleared ? "patrol-clear" : "patrol-fail", patrol: pi + 1, sunk: sunkHere });
    s.judged++;
    if (!cleared && book.mode !== "endless") {
      s.finished = true;
      s.lost = true;
    }
  }
  if (s.t >= book.totalTime && !s.finished) {
    s.finished = true;
    if (book.mode === "endless") s.won = false; else s.won = true;
  }
  return s;
}

export function sanitizeInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 200000) throw new Error("too many inputs");
  return inputs.map((raw) => {
    const tick = Number(raw && raw.k);
    if (!Number.isInteger(tick) || tick < 0) throw new Error("invalid input tick");
    const steer = raw.s === -1 || raw.s === 1 ? raw.s : 0;
    const depth = raw.d >= 1 && raw.d <= 3 ? raw.d : 0;
    return { k: tick, s: steer, p: raw.p ? 1 : 0, b: raw.b ? 1 : 0, d: depth };
  }).sort((a, b) => a.k - b.k);
}

export function simulate(book, inputs) {
  const clean = sanitizeInputs(inputs || []);
  const s = createRun(book);
  let i = 0;
  const cur = { steer: 0, port: false, starboard: false, depth: 0 };
  const maxTicks = Math.ceil((book.totalTime + 1) / WORLD.DT) + 5;
  while (!s.finished && s.tick < maxTicks) {
    cur.port = false; cur.starboard = false; cur.depth = 0;
    while (i < clean.length && clean[i].k <= s.tick) {
      const e = clean[i++];
      cur.steer = e.s;
      if (e.p) cur.port = true;
      if (e.b) cur.starboard = true;
      if (e.d) cur.depth = e.d;
    }
    stepRun(book, s, cur);
  }
  return s;
}

export function scoreRun(book, s) {
  const cleared = s.won && !s.lost;
  let stars = 0;
  if (cleared) {
    stars = 1;
    if (s.hull >= 2 && s.escaped <= 3) stars = 2;
    if (s.hull >= 3 && s.escaped <= 1) stars = 3;
  } else if (book.mode === "endless") {
    stars = s.patrolsCleared >= 8 ? 3 : s.patrolsCleared >= 4 ? 2 : s.patrolsCleared >= 1 ? 1 : 0;
  }
  const score = s.score + (cleared ? s.hull * 150 : 0);
  return {
    score,
    stars,
    cleared,
    lost: s.lost,
    hull: s.hull,
    sunk: s.sunk,
    escaped: s.escaped,
    minesCleared: s.minesCleared,
    minesHit: s.minesHit,
    chargesDropped: s.chargesDropped,
    bestCombo: s.bestCombo,
    patrolsCleared: s.patrolsCleared,
    patrolCount: book.patrolCount,
    time: round3(s.t)
  };
}

// Certified autopilot: picks the most urgent live sub, sets the pistol to its depth,
// leads the target by the barrel's sink time, positions the nearer rack over the
// intercept point, and drops. Dodges rising mines that threaten the hull.
export function planAutopilot(book, opts = {}) {
  const s = createRun(book);
  const inputs = [];
  const maxTicks = Math.ceil((book.totalTime + 1) / WORLD.DT) + 5;
  let last = { s: 0, d: 0 };
  while (!s.finished && s.tick < maxTicks) {
    const decision = decide(s, book);
    const rec = { k: s.tick, s: decision.steer, p: decision.port ? 1 : 0, b: decision.starboard ? 1 : 0, d: decision.depth };
    if (rec.p || rec.b || rec.s !== last.s || (rec.d && rec.d !== last.d)) inputs.push(rec);
    last = { s: rec.s, d: rec.d || last.d };
    stepRun(book, s, { steer: decision.steer, port: decision.port, starboard: decision.starboard, depth: decision.depth });
    if (opts.onTick) opts.onTick(s);
  }
  return { inputs, state: s, scoring: scoreRun(book, s) };
}

function fallTime(depth) {
  return (WORLD.DEPTH_Y[depth] - (WORLD.SURFACE_Y + 14)) / WORLD.CHARGE_FALL;
}

export function decide(s, book) {
  const out = { steer: 0, port: false, starboard: false, depth: 0 };
  // Mine threat: any live mine whose projected surfacing point is under the hull
  // within the next few seconds. Also keep clear of mines already near the surface.
  const danger = [];
  for (const m of s.mines) {
    const tToSurface = (m.y - (WORLD.SURFACE_Y + 16)) / -m.vy;
    if (tToSurface < 3.0) {
      const mx = m.x + m.drift * Math.max(0, tToSurface);
      danger.push(mx);
    }
  }
  const clearR = WORLD.SHIP_HALF + WORLD.MINE_R * 0.6 + 22;
  const unsafe = (x) => danger.some((mx) => Math.abs(mx - x) < clearR);

  // Choose target: sub whose intercept is reachable soonest, prefer not-yet-targeted.
  let best = null;
  for (const sub of s.subs) {
    if (!sub.alive) continue;
    const tf = fallTime(sub.depth);
    const px = sub.x + sub.vx * tf;
    if (px < 14 || px > WORLD.W - 14) continue;
    // skip if a live charge is already heading for this sub's lane
    const covered = s.charges.some((c) => c.target === sub.depth && Math.abs((c.x + c.vx * ((c.targetY - c.y) / WORLD.CHARGE_FALL)) - px) < WORLD.BLAST_RX * 0.8);
    if (covered) continue;
    // Barrel drifts outward from its rack while sinking; lead the station for that drift.
    const driftAmt = WORLD.CHARGE_SINK_VX * 0.35 * tf;
    const rackL = px + WORLD.RACK_OFFSET + driftAmt; // ship pos if dropping from port (barrel drifts left)
    const rackR = px - WORLD.RACK_OFFSET - driftAmt; // ship pos if dropping from starboard (barrel drifts right)
    const dL = Math.abs(rackL - s.shipX), dR = Math.abs(rackR - s.shipX);
    const side = dL <= dR ? "port" : "starboard";
    const shipTarget = side === "port" ? rackL : rackR;
    if (shipTarget < WORLD.SHIP_HALF + 6 || shipTarget > WORLD.W - WORLD.SHIP_HALF - 6) continue;
    const travel = Math.abs(shipTarget - s.shipX) / WORLD.SHIP_SPEED;
    // time until sub reaches px is tf; we just need to be in place before it passes.
    const urgency = travel + (sub.vx > 0 ? (WORLD.W - sub.x) : sub.x) / Math.abs(sub.vx) * 0.15;
    // Prefer intercepts whose rack station is outside any mine's surfacing lane.
    const penalty = unsafe(shipTarget) ? 6 : 0;
    if (!best || urgency + penalty < best.urgency) best = { sub, px, side, shipTarget, travel, urgency: urgency + penalty };
  }

  let target = s.shipX;
  if (best) target = best.shipTarget;
  let dodging = false;
  const steps = Math.max(1, Math.ceil(Math.abs(target - s.shipX) / 8));
  let pathUnsafe = false;
  for (let k = 1; k <= steps && !pathUnsafe; k++) {
    if (unsafe(s.shipX + (target - s.shipX) * (k / steps))) pathUnsafe = true;
  }
  if (unsafe(s.shipX) || (best && pathUnsafe)) {
    dodging = true;
    let bestSafe = null;
    for (let x = WORLD.SHIP_HALF + 6; x <= WORLD.W - WORLD.SHIP_HALF - 6; x += 8) {
      if (unsafe(x)) continue;
      const cost = Math.abs(x - s.shipX) + (best ? Math.abs(x - best.shipTarget) * 0.25 : 0);
      if (bestSafe === null || cost < bestSafe.cost) bestSafe = { x, cost };
    }
    if (bestSafe) target = bestSafe.x;
  } else if (best && unsafe(target)) {
    // approach but stop short of the danger zone
    let x = target;
    const dir = target > s.shipX ? -1 : 1;
    while (unsafe(x) && x > 60 && x < WORLD.W - 60) x += dir * 8;
    target = x;
  }
  const dx = target - s.shipX;
  out.steer = dx > 5 ? 1 : dx < -5 ? -1 : 0;

  if (best && s.reload[best.side] <= 0) {
    const rackX = s.shipX + (best.side === "port" ? -WORLD.RACK_OFFSET : WORLD.RACK_OFFSET);
    // predict rack position after barrel drift
    const tf = fallTime(best.sub.depth);
    const drift = (best.side === "port" ? -1 : 1) * WORLD.CHARGE_SINK_VX * 0.35 * tf;
    if (Math.abs(rackX + drift - best.px) < 9 && s.depthSetting === best.sub.depth) {
      if (best.side === "port") out.port = true; else out.starboard = true;
    } else if (Math.abs(rackX + drift - best.px) < 9 && s.depthSetting !== best.sub.depth) {
      out.depth = best.sub.depth;
    }
  }
  return out;
}

export function buildShareCard(dateStr, book, s, scoring) {
  const legs = book.patrols.map((p, i) => (i < scoring.patrolsCleared ? "▰" : "▱")).join("");
  const hull = "▮".repeat(Math.max(0, scoring.hull)) + "▯".repeat(Math.max(0, 3 - scoring.hull));
  return [
    "DEPTHCHARGE DAILY PATROL " + dateStr,
    legs + "  " + scoring.patrolsCleared + "/" + book.patrolCount + " legs",
    "SUBS SUNK " + scoring.sunk + " · ESCAPED " + scoring.escaped,
    "HULL " + hull + " · COMBO x" + scoring.bestCombo,
    "SCORE " + scoring.score + " · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars)
  ].join("\n");
}
