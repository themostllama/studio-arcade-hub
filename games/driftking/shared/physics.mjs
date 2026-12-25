// DriftKing — isomorphic deterministic touge drift physics + track generation.
// Shared by the browser client (/shared/physics.mjs) and the authoritative Node server.
// Zero dependencies.

export const DT = 1 / 60;
export const ROAD_HALF = 58;
export const MAX_TICKS = 60 * 150;

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const DEG = Math.PI / 180;

// Track command helpers: S straight, L left arc, R right arc (angle in degrees).
const S = (len) => ({ t: "s", len });
const L = (ang, r) => ({ t: "a", ang: ang * DEG, dir: 1, r });
const R = (ang, r) => ({ t: "a", ang: ang * DEG, dir: -1, r });

export const CAMPAIGN = [
  {
    id: 1, name: "Cedar Gate", kanji: "杉門", difficulty: 1,
    brief: "Wide sweepers under cedar. Learn to kick the tail out and clip the amber apex.",
    cmds: [S(420), L(70, 230), S(260), R(80, 220), S(240), L(120, 150), S(300), R(60, 260), S(380)]
  },
  {
    id: 2, name: "Lantern Ridge", kanji: "灯籠尾根", difficulty: 2,
    brief: "First true hairpins. Chain the apex markers without straightening between them.",
    cmds: [S(360), R(150, 120), S(220), L(160, 115), S(240), R(90, 180), S(200), L(140, 125), S(260), R(170, 110), S(340)]
  },
  {
    id: 3, name: "Fog Cut", kanji: "霧切", difficulty: 3,
    brief: "Fast esses in the fog bank. Flick left-right-left and keep the combo alive.",
    cmds: [S(300), L(60, 200), R(70, 190), L(80, 180), R(60, 200), S(180), L(165, 105), S(200), R(150, 110), L(75, 170), S(160), R(175, 100), S(320)]
  },
  {
    id: 4, name: "Ember Switchbacks", kanji: "残り火", difficulty: 4,
    brief: "Stacked switchbacks. Every hairpin is a link — drop one and the chain banks.",
    cmds: [S(280), L(175, 100), S(170), R(178, 98), S(170), L(170, 100), S(170), R(172, 96), S(180), L(176, 98), S(200), R(110, 130), S(300)]
  },
  {
    id: 5, name: "Moon Gate Pass", kanji: "月門", difficulty: 4,
    brief: "Long downhill blasts into late-apex hairpins. Carry speed, then snap the tail.",
    cmds: [S(520), R(160, 105), S(420), L(150, 110), S(240), L(85, 170), R(95, 160), S(380), R(178, 95), S(300), L(130, 120), S(360)]
  },
  {
    id: 6, name: "Crown Descent", kanji: "王冠", difficulty: 5,
    brief: "The king's line. Narrow rhythm of hairpins and esses — only clean chains earn three stars.",
    cmds: [S(260), R(170, 95), L(165, 98), S(150), R(80, 150), L(90, 145), R(178, 92), S(160), L(180, 92), R(150, 100), S(140), L(70, 160), R(172, 94), L(160, 96), S(320)]
  }
];

function buildFromCommands(cmds, opts = {}) {
  const step = 6;
  let x = 0, y = 0, h = Math.PI / 2;
  let s = 0;
  const pts = [{ x, y, h, s, k: 0 }];
  const corners = [];
  for (const cmd of cmds) {
    if (cmd.t === "s") {
      const n = Math.max(1, Math.round(cmd.len / step));
      const ds = cmd.len / n;
      for (let i = 0; i < n; i++) {
        x += Math.cos(h) * ds;
        y += Math.sin(h) * ds;
        s += ds;
        pts.push({ x, y, h, s, k: 0 });
      }
    } else {
      const arcLen = cmd.r * cmd.ang;
      const n = Math.max(3, Math.round(arcLen / step));
      const dAng = (cmd.dir * cmd.ang) / n;
      const ds = arcLen / n;
      const startS = s;
      const startIdx = pts.length - 1;
      for (let i = 0; i < n; i++) {
        h += dAng / 2;
        x += Math.cos(h) * ds;
        y += Math.sin(h) * ds;
        h += dAng / 2;
        s += ds;
        pts.push({ x, y, h, s, k: cmd.dir / cmd.r });
      }
      corners.push({
        startIdx, endIdx: pts.length - 1, startS, endS: s,
        midS: (startS + s) / 2, ang: cmd.ang, dir: cmd.dir, radius: cmd.r
      });
    }
  }
  const roadHalf = opts.roadHalf || ROAD_HALF;
  const apexes = [];
  for (const c of corners) {
    if (c.ang < 55 * DEG) continue;
    const mid = pointAtS(pts, c.midS);
    // inside of a left turn (dir +1) is the left normal
    const nx = -Math.sin(mid.h) * c.dir;
    const ny = Math.cos(mid.h) * c.dir;
    const off = roadHalf * 0.52;
    apexes.push({
      x: mid.x + nx * off,
      y: mid.y + ny * off,
      s: c.midS,
      dir: c.dir,
      hairpin: c.ang >= 125 * DEG,
      angleDeg: Math.round(c.ang / DEG),
      radius: Math.round(roadHalf * 0.62)
    });
  }
  // scenery: deterministic trees / posts flanking the road
  const rng = mulberry32(opts.seed || 7);
  const scenery = [];
  for (let ss = 40; ss < s - 20; ss += 46 + rng() * 40) {
    const p = pointAtS(pts, ss);
    const side = rng() < 0.5 ? -1 : 1;
    const off = roadHalf + 34 + rng() * 90;
    scenery.push({
      x: p.x + (-Math.sin(p.h)) * side * off,
      y: p.y + Math.cos(p.h) * side * off,
      r: 12 + rng() * 16,
      kind: rng() < 0.78 ? "cedar" : "rock"
    });
  }
  const posts = [];
  for (let ss = 0; ss <= s; ss += 34) {
    const p = pointAtS(pts, ss);
    for (const side of [-1, 1]) {
      posts.push({ x: p.x + (-Math.sin(p.h)) * side * (roadHalf + 7), y: p.y + Math.cos(p.h) * side * (roadHalf + 7) });
    }
  }
  return { pts, corners, apexes, scenery, posts, length: s, roadHalf };
}

export function pointAtS(pts, s) {
  if (s <= 0) return { ...pts[0] };
  const last = pts[pts.length - 1];
  if (s >= last.s) return { ...last };
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid; else hi = mid;
  }
  const a = pts[lo], b = pts[hi];
  const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    h: a.h + wrapAngle(b.h - a.h) * t,
    s,
    k: a.k
  };
}

function decorate(track, meta) {
  const start = pointAtS(track.pts, 30);
  return {
    ...meta,
    ...track,
    start: { x: start.x, y: start.y, h: start.h, s: start.s },
    hairpins: track.apexes.filter((a) => a.hairpin).length,
    par: meta.par
  };
}

export function getCampaignTrack(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const built = buildFromCommands(spec.cmds, { seed: 100 + spec.id });
  return decorate(built, {
    mode: "campaign", id: spec.id, name: spec.name, kanji: spec.kanji,
    brief: spec.brief, difficulty: spec.difficulty, key: "campaign:" + spec.id
  });
}

function proceduralCommands(rng, { corners, hairpinChance, tight }) {
  const cmds = [S(300 + rng() * 120)];
  let prevDir = rng() < 0.5 ? 1 : -1;
  for (let i = 0; i < corners; i++) {
    const hairpin = rng() < hairpinChance;
    const ang = hairpin ? 145 + rng() * 35 : 55 + rng() * 60;
    const r = hairpin ? 92 + rng() * 22 - tight * 4 : 140 + rng() * 110 - tight * 8;
    // alternate direction most of the time, like a real touge
    const dir = rng() < 0.75 ? -prevDir : prevDir;
    prevDir = dir;
    cmds.push(dir > 0 ? L(ang, Math.max(86, r)) : R(ang, Math.max(86, r)));
    const straight = hairpin ? 140 + rng() * 90 : 150 + rng() * 260;
    cmds.push(S(straight));
  }
  cmds.push(S(160));
  return cmds;
}

export function getDailyTrack(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const rng = mulberry32(hashString("driftking-daily::" + date));
  const cmds = proceduralCommands(rng, { corners: 8, hairpinChance: 0.5, tight: 1 });
  const built = buildFromCommands(cmds, { seed: hashString(date) });
  return decorate(built, {
    mode: "daily", date, id: "daily-" + date, name: "Daily Touge " + date, kanji: "今日",
    brief: "One UTC-seeded mountain road per day. Same touge for everyone — chase the apex chain.",
    difficulty: 3, key: "daily:" + date
  });
}

export function getEndlessTrack(round = 1, seed = "touge") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const sd = String(seed || "touge").slice(0, 40);
  const rng = mulberry32(hashString("driftking-endless::" + sd + "::" + r));
  const cmds = proceduralCommands(rng, { corners: Math.min(14, 5 + r), hairpinChance: Math.min(0.75, 0.3 + r * 0.05), tight: Math.min(4, r * 0.5) });
  const built = buildFromCommands(cmds, { seed: hashString(sd + r) });
  return decorate(built, {
    mode: "endless", round: r, seed: sd, id: "endless-" + r, name: "Endless Drift · Stage " + r, kanji: "無限",
    brief: "Stage " + r + ": tighter corners, more hairpins. Bank your drift before the guardrail bites.",
    difficulty: Math.min(5, 1 + Math.floor(r / 2)), key: "endless:" + sd
  });
}

// ---------- nearest point on centerline ----------
export function locate(track, x, y, hintIdx = 0) {
  const pts = track.pts;
  let best = Infinity, bi = 0, bt = 0;
  const lo = Math.max(0, hintIdx - 40);
  const hi = Math.min(pts.length - 2, hintIdx + 60);
  const scan = (a, b) => {
    for (let i = a; i <= b; i++) {
      const p = pts[i], q = pts[i + 1];
      const dx = q.x - p.x, dy = q.y - p.y;
      const len2 = dx * dx + dy * dy || 1;
      let t = ((x - p.x) * dx + (y - p.y) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const cx = p.x + dx * t, cy = p.y + dy * t;
      const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < best) { best = d; bi = i; bt = t; }
    }
  };
  scan(lo, hi);
  if (Math.sqrt(best) > track.roadHalf * 2.2) scan(0, pts.length - 2);
  const p = pts[bi], q = pts[bi + 1];
  const h = p.h + wrapAngle(q.h - p.h) * bt;
  const cx = p.x + (q.x - p.x) * bt, cy = p.y + (q.y - p.y) * bt;
  // signed lateral: positive = left of direction of travel
  const lateral = (x - cx) * -Math.sin(h) + (y - cy) * Math.cos(h);
  return { idx: bi, s: p.s + (q.s - p.s) * bt, dist: Math.sqrt(best), lateral, h, cx, cy };
}

// ---------- run state ----------
export function createRun(track) {
  const st = track.start;
  return {
    tick: 0,
    x: st.x, y: st.y, heading: st.h,
    vx: Math.cos(st.h) * 120, vy: Math.sin(st.h) * 120,
    speed: 120,
    slip: 0,
    drifting: false,
    idx: 0,
    s: st.s,
    maxS: st.s,
    lateral: 0,
    score: 0,
    driftBank: 0,
    pending: 0,
    combo: 0,
    mult: 1,
    bestChain: 0,
    apexHits: 0,
    apexMask: track.apexes.map(() => false),
    driftTime: 0,
    sinceDrift: 99,
    wallHits: 0,
    offroad: false,
    finished: false,
    timedOut: false,
    topSpeed: 0,
    events: []
  };
}

export const PHYS = {
  accel: 250,
  cruise: 330,
  drag: 0.22,
  turnBase: 3.1,
  gripNormal: 9.0,
  gripDrift: 1.55,
  driftSlip: 0.2,
  comboGrace: 0.9,
  maxSlip: 0.82
};

export function stepRun(track, run, steer) {
  if (run.finished || run.timedOut) return run;
  const dt = DT;
  steer = steer > 0 ? 1 : steer < 0 ? -1 : 0;
  run.tick++;

  let fx = Math.cos(run.heading), fy = Math.sin(run.heading);
  // throttle along heading
  let fwd0 = run.vx * fx + run.vy * fy;
  const speedNow = Math.hypot(run.vx, run.vy);
  if (fwd0 < PHYS.cruise) fwd0 += PHYS.accel * dt * (run.offroad ? 0.35 : 1);
  run.vx += fx * (fwd0 - (run.vx * fx + run.vy * fy));
  run.vy += fy * (fwd0 - (run.vx * fx + run.vy * fy));

  // steering: sharper at moderate speed, slightly calmer flat out
  const sf = Math.max(0.35, Math.min(1.2, speedNow / 150)) * (speedNow > 280 ? 0.86 : 1);
  const authority = run.drifting ? 1.12 : 1;
  let yaw = steer * PHYS.turnBase * sf * authority;
  // Anti-spin: once the chassis is already sliding past ~32 degrees toward the steered side,
  // extra steering barely adds yaw, so a held drift button holds the slide instead of spinning out.
  const preSlip = run.speed > 6 ? wrapAngle(run.heading - Math.atan2(run.vy, run.vx)) : 0;
  if (steer !== 0 && Math.sign(preSlip) === steer && Math.abs(preSlip) > 0.5) {
    yaw *= Math.max(0, 1 - (Math.abs(preSlip) - 0.5) / 0.25);
  }
  // Travelling backwards relative to the nose (post-impact): steering cannot pirouette the chassis.
  if (steer !== 0 && Math.abs(preSlip) > 1.35) yaw = 0;
  run.heading = wrapAngle(run.heading + yaw * dt);

  fx = Math.cos(run.heading); fy = Math.sin(run.heading);
  const lx = -Math.sin(run.heading), ly = Math.cos(run.heading);
  let fwd = run.vx * fx + run.vy * fy;
  let lat = run.vx * lx + run.vy * ly;

  const slipBefore = Math.atan2(lat, Math.max(1, fwd));
  const wantDrift = steer !== 0 && speedNow > 120;
  const holdingDrift = run.drifting && speedNow > 95 && (steer !== 0 || Math.abs(slipBefore) > 0.28);
  const grip = wantDrift || holdingDrift ? PHYS.gripDrift : PHYS.gripNormal;
  lat *= Math.exp(-grip * dt);
  // drag
  fwd -= fwd * PHYS.drag * dt;
  if (run.drifting) fwd -= fwd * 0.12 * dt;
  if (run.offroad) fwd -= fwd * 1.6 * dt;

  run.vx = fx * fwd + lx * lat;
  run.vy = fy * fwd + ly * lat;
  run.x += run.vx * dt;
  run.y += run.vy * dt;
  run.speed = Math.hypot(run.vx, run.vy);
  run.topSpeed = Math.max(run.topSpeed, run.speed);
  let velAng = Math.atan2(run.vy, run.vx);
  run.slip = run.speed > 20 ? wrapAngle(run.heading - velAng) : 0;

  // road constraints
  const loc = locate(track, run.x, run.y, run.idx);
  run.idx = loc.idx;
  run.s = loc.s;
  run.lateral = loc.lateral;
  if (loc.s > run.maxS) run.maxS = loc.s;
  const limit = track.roadHalf - 9;
  run.offroad = Math.abs(loc.lateral) > limit;
  if (Math.abs(loc.lateral) > limit) {
    const side = Math.sign(loc.lateral);
    const nlx = -Math.sin(loc.h) * side, nly = Math.cos(loc.h) * side;
    const over = Math.abs(loc.lateral) - limit;
    run.x -= nlx * over;
    run.y -= nly * over;
    run.scrapeTicks = 10;
    const vn = run.vx * nlx + run.vy * nly;
    if (vn > 0) {
      run.vx -= nlx * vn * 1.35;
      run.vy -= nly * vn * 1.35;
    }
    run.vx *= 0.975;
    run.vy *= 0.975;
    // Guardrail: scrub a little speed and nudge back toward the racing line, but never steer for the driver.
    run.vx *= 0.985;
    run.vy *= 0.985;
    run.vx -= nlx * 26 * dt;
    run.vy -= nly * 26 * dt;
    const sp = Math.hypot(run.vx, run.vy);
    if (sp < 80 && sp > 1) { run.vx *= 80 / sp; run.vy *= 80 / sp; }
    if (over > 0.5 && run.wallCooldown <= 0 || run.wallCooldown === undefined) {
      run.wallHits++;
      run.wallCooldown = 18;
      if (run.pending > 0) bankCombo(run, "wall");
      if (run.events) run.events.push({ t: "wall", tick: run.tick });
    }
  }
  if (run.wallCooldown > 0) run.wallCooldown--;
  if (run.scrapeTicks > 0) run.scrapeTicks--;

  // drift scoring
  const slipAbs = Math.abs(run.slip);
  run.drifting = slipAbs > PHYS.driftSlip && run.speed > 90 && fwd > 40;
  if (run.drifting) {
    run.driftTime += dt;
    run.sinceDrift = 0;
    const gain = slipAbs * run.speed * dt * 1.6;
    run.pending += gain;
  } else {
    run.sinceDrift += dt;
    if (run.pending > 0 && run.sinceDrift > PHYS.comboGrace) bankCombo(run, "end");
  }

  // apex checks
  for (let i = 0; i < track.apexes.length; i++) {
    if (run.apexMask[i]) continue;
    const a = track.apexes[i];
    if (Math.abs(a.s - run.s) > 140) continue;
    const d = Math.hypot(a.x - run.x, a.y - run.y);
    if (d <= a.radius + 12) {
      run.apexMask[i] = true;
      run.apexHits++;
      if (run.drifting || run.sinceDrift < 0.35) {
        run.combo++;
        run.bestChain = Math.max(run.bestChain, run.combo);
        run.mult = 1 + run.combo * 0.5;
        run.pending += (a.hairpin ? 420 : 220) * run.combo;
        run.sinceDrift = 0;
        if (run.events) run.events.push({ t: "apex", tick: run.tick, i, chain: run.combo, hairpin: a.hairpin });
      } else {
        run.pending += 60;
        if (run.events) run.events.push({ t: "apex-slow", tick: run.tick, i });
      }
    }
  }

  if (run.maxS >= track.length - 40) {
    run.finished = true;
    bankCombo(run, "finish");
    const timeBonus = Math.max(0, Math.round((track.length / 150 - run.tick * dt) * 40));
    run.score += 1000 + timeBonus;
    if (run.events) run.events.push({ t: "finish", tick: run.tick });
  } else if (run.tick >= MAX_TICKS) {
    run.timedOut = true;
    bankCombo(run, "timeout");
  }
  return run;
}

export function bankCombo(run, reason) {
  if (run.pending <= 0 && run.combo === 0) return 0;
  const banked = Math.round(run.pending * Math.max(1, run.mult));
  run.score += banked;
  run.driftBank += banked;
  if (run.events) run.events.push({ t: "bank", tick: run.tick, amount: banked, chain: run.combo, reason });
  run.pending = 0;
  run.combo = 0;
  run.mult = 1;
  return banked;
}

export function simulate(track, inputs, maxTicks = MAX_TICKS) {
  const run = createRun(track);
  const n = Math.min(maxTicks, Math.max(inputs ? inputs.length : 0, 0) || maxTicks);
  for (let t = 0; t < maxTicks; t++) {
    const steer = inputs && t < inputs.length ? inputs[t] : (inputs && inputs.length ? 0 : botSteer(track, run));
    stepRun(track, run, steer);
    if (run.finished || run.timedOut) break;
    if (inputs && t >= inputs.length && t > inputs.length + 60 * 20) {
      // no more recorded input: coast with neutral steering
    }
  }
  void n;
  return run;
}

// Replay recorded inputs exactly (neutral after the recording ends).
export function replay(track, inputs) {
  const run = createRun(track);
  for (let t = 0; t < MAX_TICKS; t++) {
    const steer = t < inputs.length ? inputs[t] : 0;
    stepRun(track, run, steer);
    if (run.finished || run.timedOut) break;
  }
  return run;
}

// Deterministic centerline-pursuit driver with drift intent near corners.
export function botSteer(track, run) {
  const look = 62 + run.speed * 0.22;
  const target = pointAtS(track.pts, run.s + look);
  const desired = Math.atan2(target.y - run.y, target.x - run.x);
  const err = wrapAngle(desired - run.heading);
  const velAng = Math.atan2(run.vy, run.vx);
  const velErr = wrapAngle(desired - velAng);
  const blended = run.drifting ? err * 0.55 + velErr * 0.45 : err;
  if (blended > 0.05) return 1;
  if (blended < -0.05) return -1;
  return 0;
}

export function botDrive(track, { drift = false } = {}) {
  const run = createRun(track);
  const inputs = [];
  for (let t = 0; t < MAX_TICKS; t++) {
    let steer = botSteer(track, run);
    if (drift) {
      // initiate earlier and hold into upcoming corners to build slip
      const ahead = pointAtS(track.pts, run.s + 40);
      if (Math.abs(ahead.k) > 1 / 170 && !run.drifting) steer = Math.sign(ahead.k) || steer;
    }
    inputs.push(steer);
    stepRun(track, run, steer);
    if (run.finished || run.timedOut) break;
  }
  return { run, inputs };
}

export function scoreRun(track, run) {
  const progress = Math.max(0, Math.min(1, (run.maxS - track.start.s) / Math.max(1, track.length - 40 - track.start.s)));
  const score = Math.round(run.score);
  const apexTotal = track.apexes.length || 1;
  let stars = 0;
  if (run.finished) {
    stars = 1;
    if (run.apexHits >= Math.ceil(apexTotal * 0.5) && score >= track.length * 1.2) stars = 2;
    if (run.bestChain >= Math.min(3, Math.max(2, track.hairpins)) && run.apexHits >= Math.ceil(apexTotal * 0.75)) stars = 3;
  }
  return {
    score,
    stars,
    finished: run.finished,
    time: Math.round(run.tick * DT * 1000) / 1000,
    progress: Math.round(progress * 1000) / 1000,
    apexHits: run.apexHits,
    apexTotal: track.apexes.length,
    bestChain: run.bestChain,
    wallHits: run.wallHits,
    driftTime: Math.round(run.driftTime * 100) / 100,
    topSpeedKmh: Math.round(run.topSpeed * 0.62)
  };
}

export function buildShareCard(dateStr, track, run, scoring, streak = 0) {
  const total = track.apexes.length;
  const cells = track.apexes.map((a, i) => {
    if (!run.apexMask[i]) return "⬛";
    return a.hairpin ? "🟧" : "🟨";
  });
  const rows = [];
  for (let i = 0; i < cells.length; i += 8) rows.push(cells.slice(i, i + 8).join(""));
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const lines = [
    "DRIFTKING DAILY TOUGE " + dateStr,
    stars + " | SCORE " + scoring.score + " | CHAIN x" + scoring.bestChain + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "APEX " + scoring.apexHits + "/" + total + " · " + scoring.time.toFixed(1) + "s"
  ];
  return lines.join("\n");
}

export function publicTrack(track) {
  return {
    mode: track.mode,
    id: track.id,
    key: track.key,
    name: track.name,
    kanji: track.kanji,
    brief: track.brief,
    difficulty: track.difficulty,
    date: track.date,
    round: track.round,
    seed: track.seed,
    length: Math.round(track.length),
    roadHalf: track.roadHalf,
    hairpins: track.hairpins,
    start: track.start,
    pts: track.pts.map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.h * 1000) / 1000, Math.round(p.s * 10) / 10]),
    apexes: track.apexes,
    scenery: track.scenery.map((o) => ({ x: Math.round(o.x), y: Math.round(o.y), r: Math.round(o.r), kind: o.kind })),
    posts: track.posts.map((p) => [Math.round(p.x), Math.round(p.y)])
  };
}

export function inflateTrack(pub) {
  return {
    ...pub,
    pts: pub.pts.map(([x, y, h, s]) => ({ x, y, h, s }))
  };
}
