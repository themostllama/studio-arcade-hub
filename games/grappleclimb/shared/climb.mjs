// GrappleClimb — isomorphic deterministic pendulum grappling-hook simulation.
// Shared by the browser client (/shared/climb.mjs) and the authoritative server replay.
// Coordinates: x across the shaft (0..SHAFT_W), y upward in metres-ish units.

export const DT = 1 / 120;
export const SHAFT_W = 420;
export const GRAVITY = 1500;
export const PLAYER_R = 13;
export const MAX_ROPE = 250;
export const MIN_ROPE = 34;
export const WALL = 16;
export const DAMPING = 0.045;
export const AIR_DRAG = 0.02;
export const LAUNCH_BOOST = 1.0;
export const REEL_SPEED = 118; // cable winch: holding reels the climber toward the bolt
export const REEL_SPIN = 0.55; // hip kick while reeling keeps the swing pumping
export const MAX_TICKS = 120 * 240;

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

export const CAMPAIGN = [
  { id: 1, num: "01", name: "COLLAR SHAFT", brief: "Wide bolt spacing, slow magma. Learn the swing and release on the upswing.", anchors: 16, gap: [118, 140], spread: 0.62, magmaDelay: 7.0, magmaSpeed: 23.0, magmaAccel: 0.20, par: 17 },
  { id: 2, num: "02", name: "TIMBER DRIFT", brief: "Bolts drift toward the walls. Carry speed through longer arcs.", anchors: 20, gap: [126, 156], spread: 0.74, magmaDelay: 6.4, magmaSpeed: 27.0, magmaAccel: 0.28, par: 23 },
  { id: 3, num: "03", name: "ORE CHUTE", brief: "Staggered chute bolts and a quicker magma front.", anchors: 24, gap: [130, 164], spread: 0.8, magmaDelay: 6.0, magmaSpeed: 31.0, magmaAccel: 0.36, par: 26 },
  { id: 4, num: "04", name: "VENT RAISE", brief: "Narrow windows: bolts sit high and wide, so release timing matters.", anchors: 26, gap: [138, 172], spread: 0.86, magmaDelay: 5.6, magmaSpeed: 35.0, magmaAccel: 0.40, par: 30 },
  { id: 5, num: "05", name: "CAGE STATION", brief: "Long gaps between cage bolts. Pump the swing before you let go.", anchors: 28, gap: [142, 180], spread: 0.88, magmaDelay: 5.4, magmaSpeed: 38.0, magmaAccel: 0.48, par: 35 },
  { id: 6, num: "06", name: "MAGMA SUMP", brief: "The sump floods fast. Chain perfect releases or burn.", anchors: 32, gap: [146, 186], spread: 0.9, magmaDelay: 5.0, magmaSpeed: 42.0, magmaAccel: 0.56, par: 37 }
];

function layoutShaft(rng, spec, endless) {
  const anchors = [];
  let y = 210;
  let side = rng() < 0.5 ? -1 : 1;
  const count = endless ? 4000 : spec.anchors;
  const cx = SHAFT_W / 2;
  for (let i = 0; i < count; i++) {
    const reach = (SHAFT_W / 2 - 52) * spec.spread;
    const jitter = (rng() - 0.5) * 36;
    let x = cx + side * (reach * (0.55 + rng() * 0.45)) + jitter;
    x = Math.max(WALL + 34, Math.min(SHAFT_W - WALL - 34, x));
    // keep every bolt within cable reach of the previous one (and of the start ledge)
    const prev = i === 0 ? { x: SHAFT_W / 2, y: 60 } : anchors[i - 1];
    const maxD = MAX_ROPE - 28;
    const dy = y - prev.y;
    const maxDx = Math.sqrt(Math.max(0, maxD * maxD - dy * dy));
    if (Math.abs(x - prev.x) > maxDx) x = prev.x + Math.sign(x - prev.x) * maxDx;
    x = Math.max(WALL + 34, Math.min(SHAFT_W - WALL - 34, x));
    anchors.push({ id: i, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
    side = -side;
    if (rng() < 0.18) side = -side; // occasional same-side bolt
    y += spec.gap[0] + rng() * (spec.gap[1] - spec.gap[0]);
  }
  const top = anchors[anchors.length - 1];
  return { anchors, summitY: endless ? Infinity : top.y + 70 };
}

export function getCampaignShaft(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const rng = mulberry32(hashString("grappleclimb:campaign:" + spec.id));
  const lay = layoutShaft(rng, spec, false);
  return { mode: "campaign", key: "campaign:" + spec.id, id: spec.id, num: spec.num, name: spec.name, brief: spec.brief, par: spec.par, ...spec, ...lay };
}

export function getDailyShaft(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const rng = mulberry32(hashString("grappleclimb:daily:" + dateStr));
  const tier = 2 + Math.floor(rng() * 4);
  const base = CAMPAIGN[tier - 1];
  const spec = { ...base, anchors: 22 + Math.floor(rng() * 6) };
  const lay = layoutShaft(rng, spec, false);
  return { mode: "daily", key: "daily:" + dateStr, id: null, date: dateStr, num: "UTC", name: "DAILY SHAFT " + dateStr, brief: "One seeded shaft per UTC day. Beat the magma, then share your ascent card.", par: base.par + 2, anchors_n: spec.anchors, magmaDelay: base.magmaDelay, magmaSpeed: base.magmaSpeed, magmaAccel: base.magmaAccel, gap: spec.gap, spread: spec.spread, anchors: lay.anchors, summitY: lay.summitY };
}

export function getEndlessShaft(seed = "ascent") {
  const s = String(seed || "ascent").slice(0, 32);
  const rng = mulberry32(hashString("grappleclimb:endless:" + s));
  const spec = { gap: [124, 176], spread: 0.84, magmaDelay: 6.0, magmaSpeed: 25.0, magmaAccel: 0.44 };
  const lay = layoutShaft(rng, spec, true);
  return { mode: "endless", key: "endless:" + s, id: null, seed: s, num: "∞", name: "ENDLESS ASCENT", brief: "The shaft never ends and the magma keeps accelerating. How high can you climb?", par: 0, ...spec, ...lay };
}

export function resolveShaft({ mode = "campaign", id = 1, date, seed } = {}) {
  if (mode === "daily") return getDailyShaft(date || utcDateKey());
  if (mode === "endless") return getEndlessShaft(seed || "ascent");
  const s = getCampaignShaft(id);
  if (!s) throw new Error("Unknown shaft");
  return s;
}

export function createRun(shaft) {
  const startX = SHAFT_W / 2;
  return {
    shaft,
    tick: 0,
    time: 0,
    status: "ready", // ready | climbing | won | dead
    player: { x: startX, y: 60, vx: 0, vy: 0 },
    attached: -1,
    rope: 0,
    theta: 0,
    omega: 0,
    holding: false,
    magmaY: -150,
    maxY: 60,
    latches: 0,
    perfects: 0,
    combo: 0,
    bestCombo: 0,
    releases: [],
    lastEvent: null,
    eventSeq: 0,
    cause: null
  };
}

function emit(run, type, extra = {}) {
  run.eventSeq++;
  run.lastEvent = { seq: run.eventSeq, type, tick: run.tick, ...extra };
}

export function findOverheadAnchor(run, fromIndex = -1) {
  const p = run.player;
  const anchors = run.shaft.anchors;
  let best = -1;
  let bestD = Infinity;
  const start = Math.max(0, fromIndex);
  for (let i = start; i < anchors.length; i++) {
    const a = anchors[i];
    if (a.y < p.y - 400) continue;
    if (a.y > p.y + MAX_ROPE + 40) break;
    if (a.y <= p.y + 24) continue; // must be overhead
    if (i === run.attached) continue;
    const d = Math.hypot(a.x - p.x, a.y - p.y);
    if (d <= MAX_ROPE && d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function anchorCursor(run) {
  // anchors are sorted by y; find first anchor that could be in range
  const anchors = run.shaft.anchors;
  let lo = 0;
  let hi = anchors.length;
  const target = run.player.y - 400;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].y < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function latch(run, index) {
  const a = run.shaft.anchors[index];
  const p = run.player;
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  const L = Math.max(MIN_ROPE, Math.hypot(dx, dy));
  run.attached = index;
  run.rope = L;
  run.theta = Math.atan2(dx, -dy); // 0 = hanging straight below the bolt
  // tangential direction for increasing theta: (cos theta, sin theta)
  const vt = p.vx * Math.cos(run.theta) + p.vy * Math.sin(run.theta);
  run.omega = vt / L;
  run.latches++;
  p.x = a.x + L * Math.sin(run.theta);
  p.y = a.y - L * Math.cos(run.theta);
  emit(run, "latch", { anchor: index });
}

export function release(run) {
  if (run.attached < 0) return;
  const p = run.player;
  const speed = Math.abs(run.omega) * run.rope;
  p.vx = run.rope * Math.cos(run.theta) * run.omega * LAUNCH_BOOST;
  p.vy = run.rope * Math.sin(run.theta) * run.omega * LAUNCH_BOOST;
  const perfect = p.vy > 260 && speed > 380;
  if (perfect) {
    run.perfects++;
    run.combo++;
    run.bestCombo = Math.max(run.bestCombo, run.combo);
  } else {
    run.combo = 0;
  }
  emit(run, perfect ? "perfect" : "release", { vy: p.vy, speed });
  run.attached = -1;
}

function stepPendulum(run, dt) {
  // Winch: reeling shortens the cable; angular momentum L^2*omega is conserved,
  // so the swing speeds up as the climber is hauled toward the bolt.
  if (run.rope > MIN_ROPE) {
    const L0 = run.rope;
    const L1 = Math.max(MIN_ROPE, L0 - REEL_SPEED * dt);
    run.omega *= (L0 * L0) / (L1 * L1);
    run.rope = L1;
    // hip kick: a small tangential push in the direction of travel (or toward the
    // shaft centre when hanging still) keeps successive swings energetic.
    let dir = Math.sign(run.omega);
    if (dir === 0) {
      const a0 = run.shaft.anchors[run.attached];
      dir = a0.x > SHAFT_W / 2 ? -1 : 1;
    }
    run.omega += (dir * REEL_SPIN * dt * GRAVITY) / run.rope * 0.12;
  }
  const L = run.rope;
  const alpha = -(GRAVITY / L) * Math.sin(run.theta) - DAMPING * run.omega;
  run.omega += alpha * dt;
  run.omega = Math.max(-14, Math.min(14, run.omega));
  run.theta += run.omega * dt;
  // limit swing to just under the bolt height so the rope never wraps over
  const lim = Math.PI * 0.92;
  if (run.theta > lim) { run.theta = lim; run.omega = -Math.abs(run.omega) * 0.3; }
  if (run.theta < -lim) { run.theta = -lim; run.omega = Math.abs(run.omega) * 0.3; }
  const a = run.shaft.anchors[run.attached];
  const p = run.player;
  p.x = a.x + L * Math.sin(run.theta);
  p.y = a.y - L * Math.cos(run.theta);
  p.vx = L * Math.cos(run.theta) * run.omega;
  p.vy = L * Math.sin(run.theta) * run.omega;
  wallBounce(run, true);
}

function wallBounce(run, onRope) {
  const p = run.player;
  const left = WALL + PLAYER_R;
  const right = SHAFT_W - WALL - PLAYER_R;
  if (p.x < left || p.x > right) {
    p.x = p.x < left ? left : right;
    if (onRope) {
      const a = run.shaft.anchors[run.attached];
      run.theta = Math.asin(Math.max(-1, Math.min(1, (p.x - a.x) / run.rope)));
      run.omega = -run.omega * 0.45;
      p.vx = run.rope * Math.cos(run.theta) * run.omega;
      p.vy = run.rope * Math.sin(run.theta) * run.omega;
    } else {
      p.vx = -p.vx * 0.55;
    }
    emit(run, "wall");
  }
}

function stepFlight(run, dt) {
  const p = run.player;
  p.vy -= GRAVITY * dt;
  p.vx -= p.vx * AIR_DRAG * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  wallBounce(run, false);
  if (p.y < 60 && !run.leftLedge && p.vy < 0) {
    // start ledge
    p.y = 60;
    p.vy = 0;
    p.vx *= 0.8;
  }
}

export function magmaAt(shaft, t) {
  if (t < shaft.magmaDelay) return -150;
  const e = t - shaft.magmaDelay;
  return -150 + shaft.magmaSpeed * e + 0.5 * shaft.magmaAccel * e * e * 10;
}

export function stepRun(run, hold) {
  if (run.status === "won" || run.status === "dead") return run;
  const dt = DT;
  hold = !!hold;
  if (run.status === "ready") {
    if (!hold) {
      // magma waits on the ready ledge? No: it creeps, so idling costs.
    }
    run.status = "climbing";
  }
  if (hold && !run.holding && run.attached < 0) {
    const idx = findOverheadAnchor(run, anchorCursor(run));
    if (idx >= 0) latch(run, idx);
    else emit(run, "miss");
  }
  if (!hold && run.holding && run.attached >= 0) release(run);
  // holding while attached keeps the rope; holding after a miss retries each tick
  if (hold && run.holding && run.attached < 0) {
    const idx = findOverheadAnchor(run, anchorCursor(run));
    if (idx >= 0) latch(run, idx);
  }
  run.holding = hold;

  if (run.attached >= 0) stepPendulum(run, dt);
  else stepFlight(run, dt);

  run.tick++;
  run.time = run.tick * dt;
  const p = run.player;
  run.maxY = Math.max(run.maxY, p.y);
  if (p.y > 64) run.leftLedge = true;
  run.magmaY = magmaAt(run.shaft, run.time);

  if (p.y - PLAYER_R <= run.magmaY) {
    run.status = "dead";
    run.cause = "magma";
    emit(run, "dead");
    return run;
  }
  if (run.shaft.mode !== "endless" && p.y >= run.shaft.summitY) {
    run.status = "won";
    emit(run, "won");
    return run;
  }
  if (run.tick >= MAX_TICKS) {
    run.status = run.shaft.mode === "endless" ? "won" : "dead";
    run.cause = "timeout";
  }
  return run;
}

export function heightMeters(run) {
  return Math.max(0, Math.round((run.maxY - 60) / 10));
}

export function scoreRun(run) {
  const height = heightMeters(run);
  const won = run.status === "won" && run.shaft.mode !== "endless" ? true : run.status === "won";
  const time = Math.round(run.time * 100) / 100;
  let score = height * 10 + run.perfects * 50 + run.bestCombo * 25;
  if (run.status === "won" && run.shaft.mode !== "endless") score += Math.max(0, Math.round((run.shaft.par * 2 - run.time) * 20)) + 500;
  score = Math.round(score);
  let stars = 0;
  if (run.shaft.mode === "endless") {
    stars = height >= 300 ? 3 : height >= 180 ? 2 : height >= 80 ? 1 : 0;
  } else if (run.status === "won") {
    stars = 1;
    if (run.time <= run.shaft.par * 1.35) stars = 2;
    if (run.time <= run.shaft.par) stars = 3;
  }
  return { won: run.status === "won", status: run.status, height, time, score, stars, latches: run.latches, perfects: run.perfects, bestCombo: run.bestCombo, cause: run.cause, mode: run.shaft.mode };
}

// Input log: array of [tick, hold(0|1)] changes, sorted, starting from tick 0.
export function sanitizeInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("inputs must be an array");
  if (inputs.length > 20000) throw new Error("too many inputs");
  const out = [];
  let lastTick = -1;
  for (const ev of inputs) {
    if (!Array.isArray(ev) || ev.length < 2) throw new Error("input must be [tick, hold]");
    const t = ev[0];
    const h = ev[1] ? 1 : 0;
    if (!Number.isInteger(t) || t < 0 || t > MAX_TICKS) throw new Error("bad tick");
    if (t < lastTick) throw new Error("inputs must be sorted");
    lastTick = t;
    out.push([t, h]);
  }
  return out;
}

export function replayRun(shaft, inputs, maxTicks = MAX_TICKS) {
  const run = createRun(shaft);
  let i = 0;
  let hold = 0;
  const limit = Math.min(maxTicks, MAX_TICKS);
  while (run.status !== "won" && run.status !== "dead" && run.tick < limit) {
    while (i < inputs.length && inputs[i][0] <= run.tick) {
      hold = inputs[i][1];
      i++;
    }
    stepRun(run, hold);
  }
  return run;
}

// Bot pilot: hold to latch the best overhead bolt, release when upward velocity
// peaks (or when the swing turns back), and re-latch in flight toward the next bolt.
function clone(run) { return { ...run, player: { ...run.player }, releases: [], lastEvent: null }; }

// candidate macro actions from a state: sequences of (hold, ticks)
function candidates(run) {
  const out = [];
  if (run.attached >= 0) {
    for (let d = 2; d <= 200; d += 4) out.push([[1, d], [0, 1]]);
  } else {
    for (let w = 0; w <= 60; w += 4) out.push([[0, w], [1, 3]]);
    out.push([[0, 90]]);
  }
  return out;
}

function apply(run, seq, log, record) {
  for (const [h, n] of seq) {
    for (let i = 0; i < n; i++) {
      if (run.status === 'won' || run.status === 'dead') return;
      if (record) {
        const last = log.length ? log[log.length - 1][1] : 0;
        if (last !== h) log.push([run.tick, h]);
      }
      stepRun(run, h);
    }
  }
}

function planAscent(shaft, { beam = 24, horizon = 3, maxTicks = MAX_TICKS } = {}) {
  let state = createRun(shaft);
  const log = [];
  let guard = 0;
  while (state.status !== 'won' && state.status !== 'dead' && state.tick < maxTicks && guard++ < 3000) {
    let frontier = [{ run: state, seqs: [] }];
    let best = null;
    for (let depth = 0; depth < horizon; depth++) {
      const next = [];
      for (const node of frontier) {
        for (const seq of candidates(node.run)) {
          const r = clone(node.run);
          apply(r, seq, null, false);
          const seqs = node.seqs.concat([seq]);
          const terminal = r.status === 'won' ? 1e9 : r.status === 'dead' ? -1e9 : 0;
          const val = terminal + r.maxY * 2 + (r.player.y) + r.player.vy * 0.15 - (r.player.y - r.magmaY < 120 ? 300 : 0);
          const cand = { run: r, seqs, val };
          next.push(cand);
          if (!best || cand.val > best.val) best = cand;
        }
      }
      next.sort((a, b) => b.val - a.val);
      frontier = next.slice(0, beam);
      if (frontier[0].run.status === 'won') { best = frontier[0]; break; }
    }
    const first = best.seqs[0];
    apply(state, first, log, true);
  }
  return { run: state, log };
}

export function runBot(shaft, maxTicks = MAX_TICKS) {
  return planAscent(shaft, { maxTicks });
}

export function buildShareCard(dateStr, scoring) {
  const stars = "★".repeat(scoring.stars) + "☆".repeat(Math.max(0, 3 - scoring.stars));
  const bars = Math.max(1, Math.min(10, Math.round(scoring.height / 30)));
  const col = "🟧".repeat(Math.min(bars, 10));
  return [
    "GRAPPLECLIMB · DAILY SHAFT " + dateStr,
    stars + "  " + scoring.height + "m  " + scoring.time.toFixed(1) + "s",
    "🪝 " + scoring.latches + " latches · ⚡ " + scoring.perfects + " perfect releases",
    col,
    scoring.won ? "SUMMIT REACHED" : "CAUGHT BY MAGMA"
  ].join("\n");
}
