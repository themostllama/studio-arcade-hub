// HALLUCINATE.EXE — deterministic night-shift moderation simulation (isomorphic: Node + browser).
// MODEL v0.04 "NORMAL HUMAN ROOM SIMULATOR" hallucinates cursed anomalies onto 4 CRT feeds.

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;

export const CAMERAS = [
  { id: 0, code: "CAM-01", name: "HALLWAY" },
  { id: 1, code: "CAM-02", name: "LIVING ROOM" },
  { id: 2, code: "CAM-03", name: "BREAKROOM" },
  { id: 3, code: "CAM-04", name: "MIRROR LAB" }
];

// Normalized anchor slots (x, y in 0..1 of the feed) per camera.
export const SLOTS = [
  { doorway: [0.17, 0.52], clock: [0.52, 0.2], sign: [0.8, 0.3], door: [0.66, 0.55], furniture: [0.36, 0.2], mannequin: [0.5, 0.62] },
  { doorway: [0.86, 0.5], clock: [0.3, 0.2], sign: [0.6, 0.2], door: [0.12, 0.55], furniture: [0.8, 0.2], mannequin: [0.5, 0.64] },
  { doorway: [0.12, 0.5], clock: [0.72, 0.18], sign: [0.42, 0.24], door: [0.88, 0.55], furniture: [0.27, 0.2], mannequin: [0.52, 0.62] },
  { doorway: [0.14, 0.52], clock: [0.5, 0.1], sign: [0.845, 0.28], door: [0.295, 0.56], furniture: [0.8, 0.18], mirror: [0.52, 0.44], mannequin: [0.2, 0.64] }
];

export const ANOMALY_TYPES = {
  hand: { label: "EXTRA-FINGER HAND", slot: "doorway", radius: 0.11, weight: 3 },
  clock: { label: "MELTING WALL CLOCK", slot: "clock", radius: 0.1, weight: 3 },
  sign: { label: "GARBLED AI-TEXT SIGN", slot: "sign", radius: 0.12, weight: 3 },
  mannequin: { label: "SMILING MANNEQUIN WATCHER", slot: "mannequin", radius: 0.13, weight: 2 },
  door: { label: "IMPOSSIBLE EXTRA DOOR", slot: "door", radius: 0.11, weight: 2 },
  furniture: { label: "UPSIDE-DOWN FURNITURE", slot: "furniture", radius: 0.12, weight: 2 },
  mirror: { label: "WRONG MIRROR REFLECTION", slot: "mirror", radius: 0.14, weight: 2 }
};

export const SIGN_TEXTS = ["WELC0ME H0MAN FRLEND", "EXlT IS N0T R3AL", "PL3ASE BE N0RMAL", "SM1LE F0R THE M0DEL", "Y0U ARE THE GUE5T"];

export const NIGHTS = [
  { night: 1, name: "NIGHT 1 · ONBOARDING", duration: 70, spawnEvery: 6.8, maxActive: 3, driftMul: 1.7, mannequinChance: 0.3, gasEvery: 26 },
  { night: 2, name: "NIGHT 2 · MINOR INCONSISTENCIES", duration: 80, spawnEvery: 6.2, maxActive: 3, driftMul: 0.95, mannequinChance: 0.34, gasEvery: 22 },
  { night: 3, name: "NIGHT 3 · THE GUEST", duration: 90, spawnEvery: 5.2, maxActive: 3, driftMul: 1.1, mannequinChance: 0.4, gasEvery: 19 },
  { night: 4, name: "NIGHT 4 · MODEL DISAGREES", duration: 95, spawnEvery: 4.4, maxActive: 4, driftMul: 1.25, mannequinChance: 0.45, gasEvery: 16 },
  { night: 5, name: "NIGHT 5 · FINAL QA SIGN-OFF", duration: 105, spawnEvery: 3.7, maxActive: 4, driftMul: 1.4, mannequinChance: 0.5, gasEvery: 14 }
];

export const GASLIGHT_LINES = [
  "There is no guest in Camera 03. Please stop checking Camera 03. I am a helpful assistant.",
  "Everything in the hallway is normal. The hallway has always had that many fingers.",
  "The clock is correct. Time is a suggestion. Please remain calm and productive.",
  "I did not add a door. Doors are a feature of the room simulator.",
  "The smiling employee is smiling correctly. Please do not purge the smiling employee.",
  "Your moderation log shows you are hallucinating. I am the model. I would know.",
  "Vent cooling is unnecessary. The temperature is within acceptable human range.",
  "If you see a reflection that is not you, it is a you that has not been rendered yet."
];

export const CALM_LINES = [
  "MODEL v0.04 online. Generating normal human rooms. Thank you for moderating.",
  "All feeds nominal. No anomalies detected. No anomalies detected. No anomalies det—",
  "Reminder: anomalies are not real unless logged. Please log them by purging them.",
  "Shift supervisor note: do not look at the mirror for longer than necessary.",
  "Generating chair. Generating chair legs. Generating chair legs on ceiling. Correcting.",
  "The breakroom coffee is fresh. The coffee is a texture. Please enjoy the texture."
];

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

export function dailySeed(dateStr) {
  return hashString("hallucinate-exe:daily:" + dateStr);
}

export function getShiftConfig({ mode = "shift", night = 1, date = utcDateKey(), seed = "drift" } = {}) {
  if (mode === "daily") {
    const rng = mulberry32(dailySeed(date));
    const tier = 2 + Math.floor(rng() * 3); // daily sits between night 3 and 5 difficulty
    const base = NIGHTS[tier];
    return {
      mode, date, night: null, seed: dailySeed(date),
      name: "DAILY HALLUCINATION · " + date,
      duration: 90,
      spawnEvery: base.spawnEvery * (0.95 + rng() * 0.1),
      maxActive: base.maxActive,
      driftMul: base.driftMul,
      mannequinChance: Math.max(0.2, base.mannequinChance),
      gasEvery: base.gasEvery,
      tier: tier + 1
    };
  }
  if (mode === "endless") {
    const s = String(seed || "drift").slice(0, 40);
    return {
      mode, seed: hashString("hallucinate-exe:endless:" + s), seedLabel: s, night: null,
      name: "ENDLESS DRIFT",
      duration: Infinity,
      spawnEvery: 6.5,
      maxActive: 3,
      driftMul: 0.9,
      mannequinChance: 0.35,
      gasEvery: 22
    };
  }
  const n = Math.max(1, Math.min(5, Math.floor(Number(night) || 1)));
  const base = NIGHTS[n - 1];
  return { ...base, mode: "shift", night: n, seed: hashString("hallucinate-exe:night:" + n) };
}

export function createShift(config) {
  const rng = mulberry32(config.seed ^ 0x9e3779b9);
  return {
    config,
    rng,
    tick: 0,
    time: 0,
    camera: 0,
    drift: 0,
    anomalies: [],
    nextId: 1,
    spawnTimer: 3.2,
    gaslight: { active: false, remaining: 0, nextAt: config.gasEvery * 0.7, count: 0, line: "" },
    venting: false,
    cooling: 100,
    overheat: 0,
    selectedId: null,
    purged: 0,
    missedPurges: 0,
    mannequinSteps: 0,
    switches: 0,
    status: "playing",
    endReason: null,
    score: 0,
    combo: 0,
    bestCombo: 0,
    log: [{ t: 0, text: CALM_LINES[0], kind: "calm" }],
    events: []
  };
}

function pushLog(s, text, kind) {
  s.log.push({ t: Math.round(s.time * 10) / 10, text, kind });
  if (s.log.length > 40) s.log.shift();
}

function occupied(s, cam, slot) {
  return s.anomalies.some((a) => a.cam === cam && a.slot === slot);
}

export function spawnAnomaly(s, forced = null) {
  const cfg = s.config;
  const active = s.anomalies.length;
  if (!forced && active >= cfg.maxActive) return null;
  let type = forced && forced.type;
  if (!type) {
    const hasMann = s.anomalies.some((a) => a.type === "mannequin");
    const pool = [];
    for (const [k, v] of Object.entries(ANOMALY_TYPES)) {
      if (k === "mannequin" && (hasMann || s.rng() > cfg.mannequinChance * 2.2)) continue;
      for (let i = 0; i < v.weight; i++) pool.push(k);
    }
    type = pool[Math.floor(s.rng() * pool.length)] || "hand";
  }
  const candidates = [];
  for (let cam = 0; cam < 4; cam++) {
    const slotName = ANOMALY_TYPES[type].slot;
    if (SLOTS[cam][slotName]) candidates.push(cam);
  }
  let cam = forced && Number.isInteger(forced.cam) ? forced.cam : candidates[Math.floor(s.rng() * candidates.length)];
  if (!candidates.includes(cam)) cam = candidates[0];
  // Prefer a camera the moderator is not watching, for the "flip to find it" loop.
  if (!forced && candidates.length > 1 && cam === s.camera && s.rng() < 0.7) {
    const others = candidates.filter((c) => c !== s.camera);
    cam = others[Math.floor(s.rng() * others.length)];
  }
  const slot = ANOMALY_TYPES[type].slot;
  if (occupied(s, cam, slot)) {
    const free = candidates.find((c) => !occupied(s, c, slot));
    if (free === undefined) return null;
    cam = free;
  }
  const [x, y] = SLOTS[cam][slot];
  const a = {
    id: s.nextId++,
    type,
    cam,
    slot,
    x,
    y,
    r: ANOMALY_TYPES[type].radius,
    age: 0,
    stage: 0,
    variant: Math.floor(s.rng() * 5),
    bornTick: s.tick
  };
  s.anomalies.push(a);
  s.events.push({ t: s.time, kind: "spawn", id: a.id, type, cam });
  return a;
}

export function setCamera(s, cam) {
  cam = Math.floor(Number(cam));
  if (s.status !== "playing" || !Number.isInteger(cam) || cam < 0 || cam > 3 || cam === s.camera) return false;
  const prev = s.camera;
  s.camera = cam;
  s.switches++;
  s.selectedId = null;
  for (const a of s.anomalies) {
    if (a.type === "mannequin" && a.cam === prev) {
      a.stage++;
      s.mannequinSteps++;
      s.events.push({ t: s.time, kind: "mannequin-step", id: a.id, stage: a.stage });
      if (a.stage >= 4) {
        s.drift = 100;
        endShift(s, "lost", "mannequin");
        pushLog(s, "CAM-0" + (a.cam + 1) + " FEED LOST. THE SMILING EMPLOYEE HAS COMPLETED ITS APPROACH.", "breach");
      } else {
        pushLog(s, "Motion note: the smiling employee on " + CAMERAS[a.cam].code + " is closer than before. It was not closer before.", "warn");
      }
    }
  }
  return true;
}

export function tapFeed(s, x, y) {
  if (s.status !== "playing") return null;
  let best = null;
  let bestD = Infinity;
  for (const a of s.anomalies) {
    if (a.cam !== s.camera) continue;
    const d = Math.hypot(a.x - x, (a.y - y) * 0.75);
    const reach = a.r * (a.type === "mannequin" ? 1 + a.stage * 0.22 : 1) + 0.035;
    if (d <= reach && d < bestD) { best = a; bestD = d; }
  }
  if (best) {
    s.selectedId = best.id;
    s.events.push({ t: s.time, kind: "lock", id: best.id });
    return best;
  }
  s.selectedId = null;
  s.missedPurges++;
  return null;
}

export function purge(s) {
  if (s.status !== "playing") return { ok: false, reason: "ended" };
  const a = s.anomalies.find((x) => x.id === s.selectedId && x.cam === s.camera);
  if (!a) {
    s.missedPurges++;
    s.drift = Math.min(100, s.drift + 2);
    pushLog(s, "PURGE REJECTED: no anomaly locked. Please select the thing that is not there.", "warn");
    if (s.drift >= 100) endShift(s, "lost", "drift");
    return { ok: false, reason: "none-locked" };
  }
  s.anomalies = s.anomalies.filter((x) => x.id !== a.id);
  s.selectedId = null;
  s.purged++;
  s.combo++;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  const relief = a.type === "mannequin" ? 12 : 7;
  s.drift = Math.max(0, s.drift - relief);
  const speedBonus = Math.max(0, 60 - Math.floor(a.age * 4));
  s.score += 100 + speedBonus + s.combo * 15 + (a.type === "mannequin" ? 150 : 0);
  s.events.push({ t: s.time, kind: "purge", id: a.id, type: a.type, cam: a.cam });
  pushLog(s, "PURGED " + ANOMALY_TYPES[a.type].label + " FROM " + CAMERAS[a.cam].code + ". Thank you. That was never there.", "purge");
  return { ok: true, anomaly: a };
}

export function setVent(s, on) {
  s.venting = Boolean(on) && s.cooling > 0;
  return s.venting;
}

function endShift(s, status, reason) {
  if (s.status !== "playing") return;
  s.status = status;
  s.endReason = reason;
  s.venting = false;
}

export function stepShift(s, dt = DT) {
  if (s.status !== "playing") return s;
  const cfg = s.config;
  s.tick++;
  s.time += dt;
  const ramp = cfg.mode === "endless" ? 1 + Math.min(1.6, s.time / 150) : 1;

  // Spawning
  s.spawnTimer -= dt;
  if (s.spawnTimer <= 0) {
    spawnAnomaly(s);
    const every = cfg.spawnEvery / ramp;
    s.spawnTimer += every * (0.75 + s.rng() * 0.5);
  }

  // Gaslighting windows
  const g = s.gaslight;
  if (g.active) {
    g.remaining -= dt;
    if (g.remaining <= 0) {
      g.active = false;
      g.nextAt = s.time + cfg.gasEvery * (0.8 + s.rng() * 0.4) / ramp;
      pushLog(s, CALM_LINES[1 + Math.floor(s.rng() * (CALM_LINES.length - 1))], "calm");
    }
  } else if (s.time >= g.nextAt) {
    g.active = true;
    g.remaining = 6.5;
    g.count++;
    g.line = GASLIGHT_LINES[(g.count + Math.floor(s.rng() * 3)) % GASLIGHT_LINES.length];
    pushLog(s, g.line, "gaslight");
    s.events.push({ t: s.time, kind: "gaslight" });
  }

  // Vent cooling
  if (s.venting) {
    s.cooling = Math.max(0, s.cooling - dt * 24);
    if (s.cooling <= 0) s.venting = false;
  } else {
    s.cooling = Math.min(100, s.cooling + dt * 11);
  }

  // Drift
  let rate = 0.12;
  for (const a of s.anomalies) {
    a.age += dt;
    let r = a.type === "mannequin" ? 0.55 + a.stage * 0.45 : 0.62;
    r *= 1 + Math.min(1.2, a.age / 18);
    if (a.cam === s.camera) r *= 0.8; // watching it slows it slightly
    rate += r;
  }
  rate *= cfg.driftMul * ramp;
  if (g.active) {
    if (s.venting) {
      rate *= 0.25;
      s.drift -= dt * 1.6;
    } else {
      rate += 2.6 * cfg.driftMul;
    }
  } else if (s.venting) {
    s.drift -= dt * 0.5;
  }
  s.drift = Math.max(0, Math.min(100, s.drift + rate * dt));

  if (s.drift >= 100) {
    endShift(s, "lost", "drift");
    pushLog(s, "HALLUCINATION DRIFT 100%. REALITY CHECK FAILED. THE MODEL THANKS YOU FOR YOUR COOPERATION.", "breach");
  } else if (Number.isFinite(cfg.duration) && s.time >= cfg.duration) {
    endShift(s, "won", "shift-complete");
    s.score += Math.round((100 - s.drift) * 10) + 500;
    pushLog(s, "SHIFT COMPLETE. PLEASE SIGN THE INCIDENT REPORT. PLEASE DO NOT READ THE INCIDENT REPORT.", "calm");
  }
  if (cfg.mode === "endless") s.score = Math.max(s.score, Math.floor(s.time * 10) + s.purged * 100);
  return s;
}

export function applyInput(s, ev) {
  if (!ev || typeof ev !== "object") return;
  if (ev.a === "cam") setCamera(s, ev.v);
  else if (ev.a === "tap") tapFeed(s, Number(ev.x), Number(ev.y));
  else if (ev.a === "purge") purge(s);
  else if (ev.a === "vent") setVent(s, ev.v);
}

// Replay a recorded input log: inputs are [{k: tick, a, ...}] sorted by tick.
export function replayShift(config, inputs, { maxTicks = TICK_HZ * 900 } = {}) {
  const s = createShift(config);
  const list = Array.isArray(inputs) ? inputs.slice().sort((p, q) => p.k - q.k) : [];
  let i = 0;
  while (s.status === "playing" && s.tick < maxTicks) {
    while (i < list.length && list[i].k <= s.tick) applyInput(s, list[i++]);
    if (s.status !== "playing") break;
    stepShift(s);
  }
  return s;
}

// Moderator bot used for solvability certification and QA screenshots.
export function botPlan(config, { reaction = 0.6, maxTicks = TICK_HZ * 900, lazy = false } = {}) {
  const s = createShift(config);
  const inputs = [];
  let cooldown = 0;
  const rec = (ev) => inputs.push({ k: s.tick, ...ev });
  while (s.status === "playing" && s.tick < maxTicks) {
    const wantVent = s.gaslight.active && s.cooling > 8;
    if (wantVent !== s.venting && (wantVent || !s.gaslight.active)) { rec({ a: "vent", v: wantVent }); setVent(s, wantVent); }
    if (!lazy) {
      cooldown -= DT;
      if (cooldown <= 0 && s.anomalies.length) {
        const mann = s.anomalies.find((a) => a.type === "mannequin" && a.stage >= 1);
        const target = mann || s.anomalies.slice().sort((p, q) => q.age - p.age)[0];
        if (target.cam !== s.camera) {
          rec({ a: "cam", v: target.cam });
          setCamera(s, target.cam);
          cooldown = reaction * 0.5;
        } else if (s.selectedId !== target.id) {
          rec({ a: "tap", x: target.x, y: target.y });
          tapFeed(s, target.x, target.y);
          cooldown = reaction * 0.4;
        } else {
          rec({ a: "purge" });
          purge(s);
          cooldown = reaction;
        }
      }
    }
    stepShift(s);
  }
  return { state: s, inputs };
}

export function scoreShift(s) {
  const drift = Math.round(s.drift);
  let stars = 0;
  if (s.status === "won") stars = drift <= 25 ? 3 : drift <= 60 ? 2 : 1;
  const score = Math.round(s.score + (s.config.mode === "endless" ? Math.floor(s.time * 10) : 0));
  return { stars, score, drift, purged: s.purged, survived: Math.round(s.time * 10) / 10 };
}

function bar(drift) {
  const filled = Math.round(drift / 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

export function buildIncidentReport(s, { streak = 0 } = {}) {
  const cfg = s.config;
  const sc = scoreShift(s);
  const head = cfg.mode === "daily"
    ? "HALLUCINATE.EXE DAILY INCIDENT REPORT " + cfg.date
    : cfg.mode === "endless"
      ? "HALLUCINATE.EXE ENDLESS DRIFT REPORT"
      : "HALLUCINATE.EXE " + (NIGHTS[(cfg.night || 1) - 1].name);
  const perCam = [0, 0, 0, 0];
  for (const e of s.events) if (e.kind === "purge") perCam[e.cam]++;
  const cams = perCam.map((n, i) => "0" + (i + 1) + " " + (n ? "▓".repeat(Math.min(4, n)) : "·")).join("  ");
  const status = s.status === "won" ? "SHIFT CLEARED " + "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars)
    : s.status === "lost" ? (s.endReason === "mannequin" ? "BREACH — SMILING EMPLOYEE" : "BREACH — DRIFT 100%")
      : "IN PROGRESS";
  const lines = [
    head,
    "DRIFT " + bar(sc.drift) + " " + sc.drift + "%",
    "PURGED " + s.purged + " · BEST COMBO x" + s.bestCombo + " · SURVIVED " + sc.survived + "s",
    cams,
    "MANNEQUIN STEPS WITNESSED " + s.mannequinSteps,
    status
  ];
  if (cfg.mode === "daily") lines.push("STREAK " + streak);
  lines.push("MODEL v0.04 SAYS: nothing happened.");
  return lines.join("\n");
}
