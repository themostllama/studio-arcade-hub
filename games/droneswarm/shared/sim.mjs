// DroneSwarm — isomorphic deterministic rescue-mesh simulation (server + browser).
// Fixed-timestep (10 Hz) tactics sim: waypoint routes, radio-mesh relay, med-kit drops,
// recharge pads, drone-to-drone battery handoff, storm wind drift.

export const TICK_HZ = 10;
export const DT = 1 / TICK_HZ;
export const WORLD = { w: 1000, h: 640 };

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

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- canyons

export const CAMPAIGN = [
  {
    id: 1, name: "Pine Notch", teaches: "Relay chain",
    brief: "One beacon sits past radio range. Park a relay mid-canyon, then send the rescuer through its link.",
    seed: "pine-notch", base: { x: 110, y: 330 }, pads: [{ x: 200, y: 470 }],
    hikers: [{ x: 640, y: 300, timer: 150 }], drones: 3, radioRange: 250, storm: 0.05,
    wind: { x: 0, y: 0 }, timeLimit: 170, par: 60
  },
  {
    id: 2, name: "Split Couloir", teaches: "Two branches",
    brief: "Two beacons, two couloirs. Split the fleet: one relay per branch keeps both drops linked.",
    seed: "split-couloir", base: { x: 120, y: 320 }, pads: [{ x: 150, y: 520 }],
    hikers: [{ x: 700, y: 150, timer: 170 }, { x: 720, y: 500, timer: 180 }], drones: 4, radioRange: 240, storm: 0.1,
    wind: { x: 4, y: 0 }, timeLimit: 200, par: 90
  },
  {
    id: 3, name: "Whiteout Saddle", teaches: "Storm drain",
    brief: "Whiteout thickens battery drain. Use the forward recharge pad to keep the relay topped up.",
    seed: "whiteout-saddle", base: { x: 100, y: 340 }, pads: [{ x: 420, y: 520 }, { x: 180, y: 180 }],
    hikers: [{ x: 820, y: 300, timer: 190 }, { x: 560, y: 120, timer: 170 }], drones: 4, radioRange: 230, storm: 0.45,
    wind: { x: 6, y: -3 }, timeLimit: 220, par: 110
  },
  {
    id: 4, name: "Switchback", teaches: "Deep chain",
    brief: "A long switchback canyon. Three relays leapfrog down the gorge before the rescuer can drop.",
    seed: "switchback", base: { x: 90, y: 520 }, pads: [{ x: 120, y: 380 }],
    hikers: [{ x: 900, y: 140, timer: 230 }], drones: 5, radioRange: 225, storm: 0.2,
    wind: { x: -3, y: 3 }, timeLimit: 250, par: 120
  },
  {
    id: 5, name: "Night Cirque", teaches: "Battery handoff",
    brief: "Night cirque, far pads. Rendezvous a fresh drone with a drained relay and hand off battery mid-air.",
    seed: "night-cirque", base: { x: 100, y: 320 }, pads: [{ x: 110, y: 560 }],
    hikers: [{ x: 860, y: 200, timer: 220 }, { x: 800, y: 500, timer: 230 }, { x: 480, y: 90, timer: 200 }], drones: 5, radioRange: 220, storm: 0.3,
    wind: { x: 5, y: 2 }, timeLimit: 260, par: 140
  },
  {
    id: 6, name: "Storm Crown", teaches: "All tactics",
    brief: "Storm crown: four beacons, heavy wind drift, thin batteries. Chain, hand off, recharge, repeat.",
    seed: "storm-crown", base: { x: 90, y: 330 }, pads: [{ x: 300, y: 560 }, { x: 300, y: 90 }],
    hikers: [{ x: 880, y: 110, timer: 260 }, { x: 910, y: 330, timer: 270 }, { x: 860, y: 540, timer: 260 }, { x: 520, y: 320, timer: 220 }], drones: 6, radioRange: 215, storm: 0.7,
    wind: { x: -8, y: 4 }, timeLimit: 300, par: 180
  }
];

function ridgeLines(seedStr, count = 7) {
  const rnd = mulberry32(hashString(seedStr + ":ridges"));
  const ridges = [];
  for (let i = 0; i < count; i++) {
    const pts = [];
    const baseY = 40 + rnd() * 560;
    const amp = 30 + rnd() * 90;
    const phase = rnd() * Math.PI * 2;
    const freq = 0.004 + rnd() * 0.006;
    for (let x = -20; x <= 1020; x += 40) {
      pts.push({ x, y: Math.round(baseY + Math.sin(x * freq + phase) * amp + (rnd() - 0.5) * 18) });
    }
    ridges.push(pts);
  }
  return ridges;
}

function finalizeCanyon(spec) {
  const c = JSON.parse(JSON.stringify(spec));
  c.speed = c.speed || 80;
  c.drain = c.drain || 0.62;
  c.hoverDrain = c.hoverDrain || 0.2;
  c.dropRadius = 40;
  c.padRadius = 34;
  c.handoffRadius = 48;
  c.battery = 100;
  c.hikers = c.hikers.map((h, i) => ({ id: "H" + (i + 1), ...h }));
  c.pads = c.pads.map((p, i) => ({ id: "P" + (i + 1), ...p }));
  c.ridges = ridgeLines(c.seed);
  return c;
}

export function getCampaignCanyon(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  return spec ? finalizeCanyon(spec) : null;
}

function generateCanyon(opts) {
  // Guarantee a solvable layout: relax range / fleet size until the relay-tree plan wins.
  let canyon = generateCanyonRaw(opts);
  for (let attempt = 0; attempt < 8; attempt++) {
    const plan = planSolution(canyon);
    const { state } = evaluatePlan(canyon, plan);
    if (state.status === "won" && plan.unplaced === 0) return canyon;
    const relaxed = { ...opts, relax: (opts.relax || 0) + 1 };
    opts = relaxed;
    canyon = generateCanyonRaw(opts);
  }
  return canyon;
}

function generateCanyonRaw({ seedStr, label, difficulty, id, relax = 0 }) {
  const rnd = mulberry32(hashString(seedStr));
  const d = clamp(difficulty, 0, 1);
  const base = { x: 100, y: Math.round(240 + rnd() * 160) };
  const nHikers = 2 + Math.round(d * 2);
  const hikers = [];
  for (let i = 0; i < nHikers; i++) {
    const lane = (i + 0.5) / nHikers;
    hikers.push({
      x: Math.round(560 + rnd() * 360 + d * 40),
      y: Math.round(80 + lane * 480 + (rnd() - 0.5) * 50),
      timer: Math.round(200 + rnd() * 40 + d * 30)
    });
  }
  const pads = [{ x: Math.round(180 + rnd() * 80), y: base.y > 320 ? 120 : 530 }];
  if (d > 0.4) pads.push({ x: Math.round(380 + rnd() * 80), y: Math.round(base.y > 320 ? 540 : 100) });
  return finalizeCanyon({
    id, name: label, teaches: "Procedural canyon",
    brief: "Fresh distress calls. Keep the mesh alive from Base Camp to every beacon.",
    seed: seedStr, base, pads, hikers,
    drones: Math.min(7, 3 + Math.round(d * 3) + Math.floor(relax / 2)),
    radioRange: Math.round(245 - d * 30 + relax * 12),
    storm: Math.round((0.1 + d * 0.7) * 100) / 100,
    wind: { x: Math.round((rnd() - 0.5) * 16 * d), y: Math.round((rnd() - 0.5) * 10 * d) },
    timeLimit: 280, par: 150
  });
}

export function getDailyCanyon(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const dayNum = Math.floor(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86400000);
  const difficulty = 0.25 + ((dayNum % 7) / 6) * 0.5;
  return generateCanyon({ seedStr: "droneswarm-daily:" + date, label: "Daily Distress " + date, difficulty, id: "daily:" + date });
}

export function getEndlessCanyon(round, seed = "storm") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const difficulty = clamp(0.15 + (r - 1) * 0.09, 0, 1);
  return generateCanyon({ seedStr: "droneswarm-endless:" + seed + ":" + r, label: "Endless Storm · Wave " + r, difficulty, id: "endless:" + r });
}

// ---------------------------------------------------------------- state

export function createMission(canyon) {
  const drones = [];
  for (let i = 0; i < canyon.drones; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drones.push({
      id: "D" + (i + 1),
      x: canyon.base.x + 70 + col * 58,
      y: canyon.base.y - 80 + row * 76 + col * 38,
      battery: 100,
      kit: true,
      route: [],
      ri: 0,
      alive: true,
      delivered: 0,
      charging: false,
      lowWarned: false
    });
  }
  return {
    tick: 0,
    time: 0,
    status: "running",
    reason: "",
    drones,
    hikers: canyon.hikers.map((h) => ({ ...h, rescued: false, remaining: h.timer, rescuedAt: null })),
    rescued: 0,
    handoffs: 0,
    lost: 0,
    events: []
  };
}

function onPad(canyon, d) {
  if (dist(d, canyon.base) <= canyon.padRadius + 14) return true;
  return canyon.pads.some((p) => dist(d, p) <= canyon.padRadius);
}

export function computeMesh(canyon, state) {
  const range = canyon.radioRange * (1 - canyon.storm * 0.08);
  const nodes = [{ id: "BASE", x: canyon.base.x, y: canyon.base.y }];
  for (const d of state.drones) if (d.alive) nodes.push(d);
  const linked = new Set(["BASE"]);
  const edges = [];
  const queue = [nodes[0]];
  while (queue.length) {
    const n = queue.shift();
    for (const m of nodes) {
      if (linked.has(m.id)) continue;
      if (dist(n, m) <= range) {
        linked.add(m.id);
        edges.push([n.id, m.id]);
        queue.push(m);
      }
    }
  }
  // extra edges for visual mesh density
  const ids = [...linked];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = nodes.find((n) => n.id === ids[i]);
      const b = nodes.find((n) => n.id === ids[j]);
      if (dist(a, b) <= range && !edges.some((e) => (e[0] === a.id && e[1] === b.id) || (e[0] === b.id && e[1] === a.id))) {
        edges.push([a.id, b.id]);
      }
    }
  }
  return { linked, edges, range };
}

function pushEvent(state, type, detail = {}) {
  state.events.push({ tick: state.tick, type, ...detail });
  if (state.events.length > 200) state.events.shift();
}

export function applyCommand(canyon, state, cmd) {
  if (!cmd || typeof cmd !== "object" || state.status !== "running") return false;
  const drone = state.drones.find((d) => d.id === cmd.drone);
  if (cmd.type === "route") {
    if (!drone || !drone.alive || !Array.isArray(cmd.points)) return false;
    drone.route = cmd.points
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
      .slice(0, 24)
      .map((p) => ({ x: Math.round(clamp(p.x, 10, WORLD.w - 10)), y: Math.round(clamp(p.y, 10, WORLD.h - 10)) }));
    drone.ri = 0;
    return true;
  }
  if (cmd.type === "recall") {
    if (!drone || !drone.alive) return false;
    let best = canyon.base;
    let bd = dist(drone, canyon.base);
    for (const p of canyon.pads) {
      const dd = dist(drone, p);
      if (dd < bd) { bd = dd; best = p; }
    }
    drone.route = [{ x: best.x, y: best.y }];
    drone.ri = 0;
    return true;
  }
  if (cmd.type === "handoff") {
    const to = state.drones.find((d) => d.id === cmd.to);
    if (!drone || !to || drone === to || !drone.alive || !to.alive) return false;
    if (dist(drone, to) > canyon.handoffRadius) return false;
    const donor = drone.battery >= to.battery ? drone : to;
    const recv = donor === drone ? to : drone;
    const amount = Math.min(donor.battery - 10, 100 - recv.battery, 50);
    if (amount < 3) return false;
    donor.battery -= amount;
    recv.battery += amount;
    state.handoffs += 1;
    pushEvent(state, "handoff", { from: donor.id, to: recv.id, amount: Math.round(amount) });
    return true;
  }
  return false;
}

export function stepMission(canyon, state, commands = []) {
  if (state.status !== "running") return state;
  for (const cmd of commands) applyCommand(canyon, state, cmd);
  const stormMul = 1 + canyon.storm * 0.7;

  for (const d of state.drones) {
    if (!d.alive) continue;
    let moving = false;
    const target = d.route[d.ri];
    if (target) {
      const dx = target.x - d.x;
      const dy = target.y - d.y;
      const dd = Math.hypot(dx, dy);
      const step = canyon.speed * DT;
      if (dd <= step + 4) {
        d.x = target.x;
        d.y = target.y;
        d.ri += 1;
      } else {
        d.x += (dx / dd) * step;
        d.y += (dy / dd) * step;
        moving = true;
      }
    }
    if (moving && (canyon.wind.x || canyon.wind.y)) {
      d.x = clamp(d.x + canyon.wind.x * DT, 8, WORLD.w - 8);
      d.y = clamp(d.y + canyon.wind.y * DT, 8, WORLD.h - 8);
    }
    const pad = onPad(canyon, d);
    d.charging = pad;
    if (pad) {
      d.battery = Math.min(100, d.battery + 24 * DT);
      d.kit = true;
      d.lowWarned = false;
    } else {
      d.battery -= (moving ? canyon.drain : canyon.hoverDrain) * stormMul * DT;
    }
    if (d.battery <= 0) {
      d.battery = 0;
      if (!pad) {
        d.alive = false;
        state.lost += 1;
        pushEvent(state, "lost", { drone: d.id });
      }
    }
  }

  const mesh = computeMesh(canyon, state);
  for (const h of state.hikers) {
    if (h.rescued) continue;
    for (const d of state.drones) {
      if (!d.alive || !d.kit || !mesh.linked.has(d.id)) continue;
      if (dist(d, h) <= canyon.dropRadius) {
        h.rescued = true;
        h.rescuedAt = Math.round(state.time + DT);
        d.kit = false;
        d.delivered += 1;
        state.rescued += 1;
        pushEvent(state, "rescue", { drone: d.id, hiker: h.id });
        break;
      }
    }
  }

  state.tick += 1;
  state.time = Math.round(state.tick * DT * 10) / 10;

  for (const h of state.hikers) {
    if (h.rescued) continue;
    h.remaining = Math.max(0, h.timer - state.time);
    if (h.remaining <= 0) {
      state.status = "lost";
      state.reason = "Beacon " + h.id + " went silent";
    }
  }
  if (state.status === "running" && state.hikers.every((h) => h.rescued)) {
    state.status = "won";
    state.reason = "All hikers reached";
  }
  if (state.status === "running" && state.drones.every((d) => !d.alive)) {
    state.status = "lost";
    state.reason = "Fleet lost to battery failure";
  }
  if (state.status === "running" && state.time >= canyon.timeLimit) {
    state.status = "lost";
    state.reason = "Search window closed";
  }
  return state;
}

export function sanitizeCommands(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const c of raw.slice(0, 600)) {
    if (!c || typeof c !== "object") continue;
    const tick = Math.floor(Number(c.tick));
    if (!Number.isFinite(tick) || tick < 0 || tick > 20000) continue;
    const type = c.type;
    if (type !== "route" && type !== "recall" && type !== "handoff") continue;
    const cmd = { tick, type, drone: String(c.drone || "").slice(0, 8) };
    if (type === "handoff") cmd.to = String(c.to || "").slice(0, 8);
    if (type === "route") {
      cmd.points = Array.isArray(c.points)
        ? c.points.slice(0, 24).map((p) => ({ x: Number(p && p.x), y: Number(p && p.y) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        : [];
    }
    out.push(cmd);
  }
  out.sort((a, b) => a.tick - b.tick);
  return out;
}

export function replayMission(canyon, commands, maxTicks = 4000) {
  const cmds = sanitizeCommands(commands);
  const state = createMission(canyon);
  let i = 0;
  const limit = Math.min(maxTicks, Math.ceil(canyon.timeLimit / DT) + 2);
  while (state.status === "running" && state.tick < limit) {
    const due = [];
    while (i < cmds.length && cmds[i].tick <= state.tick) due.push(cmds[i++]);
    stepMission(canyon, state, due);
  }
  return state;
}

export function scoreMission(canyon, state) {
  const total = state.hikers.length;
  const won = state.status === "won";
  const time = state.time;
  let score = state.rescued * 1000;
  score += Math.round(state.drones.reduce((s, d) => s + d.battery, 0) * 3);
  score += state.handoffs * 50;
  if (won) score += Math.max(0, Math.round((canyon.timeLimit - time) * 8));
  score -= state.lost * 400;
  score = Math.max(0, Math.round(score));
  let stars = 0;
  if (won) {
    stars = 1;
    if (state.lost === 0) stars = 2;
    if (state.lost === 0 && time <= canyon.par * 1.35) stars = 3;
  } else if (state.rescued >= Math.ceil(total / 2)) {
    stars = 0;
  }
  return { score, stars, won, rescued: state.rescued, total, time, lost: state.lost, handoffs: state.handoffs };
}

// ---------------------------------------------------------------- planner (hints + solvability proofs)

function chainPoints(canyon, from, to, spacing) {
  const d = dist(from, to);
  const n = Math.max(0, Math.ceil(d / spacing) - 1);
  const pts = [];
  for (let i = 1; i <= n; i++) {
    pts.push({ x: Math.round(from.x + ((to.x - from.x) * i) / (n + 1)), y: Math.round(from.y + ((to.y - from.y) * i) / (n + 1)) });
  }
  return pts;
}

export function planSolution(canyon) {
  // Greedy relay tree: repeatedly extend the anchor nearest to the worst-covered beacon
  // one hop toward it, so shared trunk relays serve several branches.
  const hop = canyon.radioRange * 0.8;
  const anchors = [{ x: canyon.base.x, y: canyon.base.y }];
  const relayJobs = [];
  for (let guard = 0; guard < 30; guard++) {
    let worst = null;
    let worstGap = hop;
    let worstAnchor = null;
    for (const h of canyon.hikers) {
      let best = anchors[0];
      let bd = Infinity;
      for (const a of anchors) { const dd = dist(a, h); if (dd < bd) { bd = dd; best = a; } }
      if (bd > worstGap) { worstGap = bd; worst = h; worstAnchor = best; }
    }
    if (!worst) break;
    const dd = dist(worstAnchor, worst);
    const f = Math.min(1, hop / dd);
    const p = { x: Math.round(worstAnchor.x + (worst.x - worstAnchor.x) * f), y: Math.round(worstAnchor.y + (worst.y - worstAnchor.y) * f) };
    anchors.push(p);
    relayJobs.push(p);
  }
  const cmds = [];
  const ids = [];
  for (let i = 0; i < canyon.drones; i++) ids.push("D" + (i + 1));
  const relayCount = Math.min(relayJobs.length, Math.max(0, ids.length - 1));
  for (let i = 0; i < relayCount; i++) cmds.push({ tick: 0, type: "route", drone: ids[i], points: [relayJobs[i]] });
  const rescuer = ids[Math.min(relayCount, ids.length - 1)];
  const order = [...canyon.hikers].sort((a, b) => dist(a, canyon.base) - dist(b, canyon.base));
  const pts = [];
  order.forEach((h, i) => {
    pts.push({ x: h.x, y: h.y });
    if (i < order.length - 1) pts.push({ x: canyon.base.x, y: canyon.base.y });
  });
  cmds.push({ tick: 0, type: "route", drone: rescuer, points: pts });
  cmds.relayJobs = relayJobs.length;
  cmds.unplaced = relayJobs.length - relayCount;
  return cmds;
}

export function evaluatePlan(canyon, cmds) {
  const state = replayMission(canyon, cmds);
  return { state, scoring: scoreMission(canyon, state) };
}

export function buildDailyShareCard(dateStr, scoring, state) {
  const rows = [];
  const cells = state.hikers.map((h) => (h.rescued ? "🟧" : "⬛"));
  rows.push(cells.join(""));
  const fleet = state.drones.map((d) => (!d.alive ? "✖" : d.battery > 50 ? "🟩" : d.battery > 20 ? "🟨" : "🟥"));
  rows.push(fleet.join(""));
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  return [
    "DroneSwarm Daily Distress " + dateStr,
    starStr + " | SCORE " + scoring.score + " | " + scoring.rescued + "/" + scoring.total + " RESCUED | " + Math.round(scoring.time) + "s",
    ...rows,
    "HANDOFFS " + scoring.handoffs + " · LOST DRONES " + scoring.lost
  ].join("\n");
}
