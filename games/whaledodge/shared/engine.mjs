// WhaleDodge engine — deterministic order-book survival simulation.
// $LLAMA is a fictional in-game arcade point. Not real crypto. No wallets, no purchases.
// Shared by the Node server (/shared/engine.mjs) and the browser client.

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const WORLD_W = 120;
export const WORLD_H = 64;
export const SKIFF_R = 1.7;
export const SKIFF_X_MIN = 8;
export const SKIFF_X_MAX = 52;
export const DISCLAIMER = "Fictional Arcade Points · Not Real Crypto";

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

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const CAMPAIGN_WAVES = [
  { wave: 1, name: "Opening Bell", brief: "Slow sell-walls with wide gaps. Learn the depth ladder.", difficulty: 1 },
  { wave: 2, name: "Bid Shelf", brief: "Walls stack faster. Golden $LLAMA clusters sit inside the gaps.", difficulty: 2 },
  { wave: 3, name: "First Whale", brief: "A pixelated whale silhouette cruises one half of the book.", difficulty: 3 },
  { wave: 4, name: "Thin Liquidity", brief: "Gaps narrow. Slippage shields start paying off.", difficulty: 4 },
  { wave: 5, name: "Sweep Week", brief: "Walls and whales alternate with little slack.", difficulty: 5 },
  { wave: 6, name: "Depth Flush", brief: "The full book flushes. Survive the last wave to clear the campaign.", difficulty: 6 }
];

function waveParams(difficulty) {
  const d = clamp(difficulty, 1, 10);
  return {
    duration: 15 + Math.min(6, d),
    interval: Math.max(2.05, 3.25 - d * 0.16),
    gapH: Math.max(10.5, 18 - d * 0.9),
    speed: 17 + d * 1.15,
    whaleChance: d >= 3 ? Math.min(0.55, 0.22 + d * 0.05) : 0,
    whaleH: 20 + Math.min(8, d)
  };
}

// Build one wave's spawn script. Gaps are chained so a reachable safe lane always exists.
function buildWaveScript(rng, difficulty, startTime) {
  const p = waveParams(difficulty);
  const events = [];
  let t = startTime + 1.8;
  let prevSafe = WORLD_H / 2;
  const end = startTime + p.duration;
  let idx = 0;
  while (t < end - 1.4) {
    const whale = rng() < p.whaleChance;
    if (whale) {
      const fromTop = rng() < 0.5;
      const h = p.whaleH + rng() * 3;
      const safe = fromTop ? h + (WORLD_H - h) / 2 : (WORLD_H - h) / 2;
      events.push({ t, kind: "whale", fromTop, h, w: 20 + rng() * 6, speed: p.speed * 0.82, id: "W" + difficulty + "-" + idx });
      prevSafe = safe;
    } else {
      const gapH = p.gapH;
      const maxShift = 15;
      let gapY = prevSafe + (rng() * 2 - 1) * maxShift;
      gapY = clamp(gapY, gapH / 2 + 2.5, WORLD_H - gapH / 2 - 2.5);
      events.push({ t, kind: "wall", gapY, gapH, w: 3.4, speed: p.speed, id: "S" + difficulty + "-" + idx });
      prevSafe = gapY;
    }
    const n = 3;
    for (let k = 0; k < n; k++) {
      events.push({ t: t + 0.25 + k * 0.12, kind: "llama", y: clamp(prevSafe + (k - 1) * 1.6, 3, WORLD_H - 3), xOff: k * 3.2, speed: p.speed, id: "L" + difficulty + "-" + idx + "-" + k });
    }
    if (rng() < 0.55) {
      events.push({ t: t + 0.9, kind: "shield", y: clamp(prevSafe + (rng() - 0.5) * 5, 4, WORLD_H - 4), speed: p.speed, id: "D" + difficulty + "-" + idx });
    }
    idx++;
    t += p.interval;
  }
  return { events, duration: p.duration, end };
}

export function buildBook({ mode = "campaign", date = utcDateKey(), seed = "orderbook", startWave = 1 } = {}) {
  let salt;
  let waveCount;
  let baseDiff;
  if (mode === "daily") {
    salt = "whaledodge-daily::" + date;
    waveCount = 4;
    baseDiff = 3;
  } else if (mode === "endless") {
    salt = "whaledodge-endless::" + seed;
    waveCount = 40;
    baseDiff = 1;
  } else {
    salt = "whaledodge-campaign";
    waveCount = 6;
    baseDiff = 1;
  }
  const rng = mulberry32(hashString(salt));
  const waves = [];
  const events = [];
  let cursor = 0;
  for (let i = 0; i < waveCount; i++) {
    const waveNo = i + 1;
    let difficulty;
    let name;
    if (mode === "campaign") {
      difficulty = CAMPAIGN_WAVES[i].difficulty;
      name = CAMPAIGN_WAVES[i].name;
    } else if (mode === "daily") {
      difficulty = baseDiff + i;
      name = "Daily Tape " + waveNo;
    } else {
      difficulty = Math.min(10, baseDiff + Math.floor(i / 2));
      name = "Book " + waveNo;
    }
    const script = buildWaveScript(rng, difficulty, cursor);
    waves.push({ wave: waveNo, name, difficulty, start: cursor, end: script.end, duration: script.duration });
    for (const e of script.events) events.push({ ...e, wave: waveNo });
    cursor = script.end;
  }
  events.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  return {
    mode,
    date: mode === "daily" ? date : null,
    seed: mode === "endless" ? seed : null,
    waves,
    events,
    totalTime: cursor,
    waveCount,
    startWave
  };
}

export function getCampaignBook() { return buildBook({ mode: "campaign" }); }
export function getDailyBook(date = utcDateKey()) { return buildBook({ mode: "daily", date }); }
export function getEndlessBook(seed = "orderbook") { return buildBook({ mode: "endless", seed }); }

export function createRun(book) {
  return {
    tick: 0,
    t: 0,
    x: 18,
    y: WORLD_H / 2,
    vx: 0,
    vy: 0,
    hull: 3,
    iframes: 0,
    shield: 0,
    charges: 1,
    dashes: 0,
    clusters: 0,
    combo: 0,
    bestCombo: 0,
    score: 0,
    hits: 0,
    wave: 1,
    wavesCleared: 0,
    spawned: 0,
    entities: [],
    alive: true,
    finished: false,
    sunk: false,
    cause: null,
    bookMode: book.mode,
    log: []
  };
}

function spawnDue(book, s) {
  while (s.spawned < book.events.length && book.events[s.spawned].t <= s.t + 1e-9) {
    const e = book.events[s.spawned++];
    if (e.kind === "wall") {
      s.entities.push({ id: e.id, kind: "wall", x: WORLD_W + 4, y: 0, w: e.w, gapY: e.gapY, gapH: e.gapH, speed: e.speed, wave: e.wave, hit: false });
    } else if (e.kind === "whale") {
      const y = e.fromTop ? 0 : WORLD_H - e.h;
      s.entities.push({ id: e.id, kind: "whale", x: WORLD_W + 6, y, w: e.w, h: e.h, fromTop: e.fromTop, speed: e.speed, wave: e.wave, hit: false, phase: (hashString(e.id) % 100) / 100 });
    } else if (e.kind === "llama") {
      s.entities.push({ id: e.id, kind: "llama", x: WORLD_W + 4 + (e.xOff || 0), y: e.y, r: 1.35, speed: e.speed, wave: e.wave, taken: false });
    } else if (e.kind === "shield") {
      s.entities.push({ id: e.id, kind: "shield", x: WORLD_W + 4, y: e.y, r: 1.7, speed: e.speed, wave: e.wave, taken: false });
    }
  }
}

function circleRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= r * r;
}

function overlapsWall(s, e) {
  const topH = e.gapY - e.gapH / 2;
  const botY = e.gapY + e.gapH / 2;
  if (topH > 0 && circleRect(s.x, s.y, SKIFF_R, e.x, 0, e.w, topH)) return true;
  if (botY < WORLD_H && circleRect(s.x, s.y, SKIFF_R, e.x, botY, e.w, WORLD_H - botY)) return true;
  return false;
}

function overlapsWhale(s, e) {
  return circleRect(s.x, s.y, SKIFF_R * 0.86, e.x, e.y, e.w, e.h);
}

export function currentWave(book, t) {
  let w = book.waves[0];
  for (const wave of book.waves) {
    if (t + 1e-9 >= wave.start) w = wave;
  }
  return w.wave;
}

// input: { ax, ay, dash } ax/ay in -1..1, dash boolean (edge consumed by caller or held; we treat true as request)
export function stepRun(book, s, input = {}) {
  if (!s.alive || s.finished) return s;
  const ax = clamp(Number(input.ax) || 0, -1, 1);
  const ay = clamp(Number(input.ay) || 0, -1, 1);
  const wantDash = Boolean(input.dash);

  const ACC = 78;
  const DRAG = 0.86;
  const MAXV = 34;
  s.vx += ax * ACC * DT;
  s.vy += ay * ACC * DT;
  s.vx *= DRAG;
  s.vy *= DRAG;
  s.vx = clamp(s.vx, -MAXV, MAXV);
  s.vy = clamp(s.vy, -MAXV, MAXV);

  if (wantDash && s.charges > 0 && s.shield <= 0) {
    s.charges--;
    s.shield = 1.25;
    s.dashes++;
    const dirx = Math.abs(ax) + Math.abs(ay) > 0.1 ? ax : 1;
    const diry = Math.abs(ax) + Math.abs(ay) > 0.1 ? ay : 0;
    const len = Math.hypot(dirx, diry) || 1;
    s.vx += (dirx / len) * 26;
    s.vy += (diry / len) * 26;
    s.log.push({ t: s.t, type: "dash" });
  }

  s.x = clamp(s.x + s.vx * DT, SKIFF_X_MIN, SKIFF_X_MAX);
  s.y = clamp(s.y + s.vy * DT, SKIFF_R + 0.6, WORLD_H - SKIFF_R - 0.6);

  spawnDue(book, s);

  for (const e of s.entities) {
    e.x -= e.speed * DT;
    if (e.kind === "whale") {
      const bob = Math.sin((s.t * 1.7) + e.phase * 6.28) * 0.6;
      e.bob = bob;
    }
  }

  if (s.shield > 0) s.shield = Math.max(0, s.shield - DT);
  if (s.iframes > 0) s.iframes = Math.max(0, s.iframes - DT);

  for (const e of s.entities) {
    if (e.kind === "llama" && !e.taken) {
      if (Math.hypot(s.x - e.x, s.y - e.y) <= SKIFF_R + e.r + 0.4) {
        e.taken = true;
        s.clusters++;
        s.combo++;
        s.bestCombo = Math.max(s.bestCombo, s.combo);
        const mult = 1 + Math.min(4, Math.floor(s.combo / 4)) * 0.5;
        s.score += Math.round(100 * mult);
        s.log.push({ t: s.t, type: "cluster" });
      }
    } else if (e.kind === "shield" && !e.taken) {
      if (Math.hypot(s.x - e.x, s.y - e.y) <= SKIFF_R + e.r + 0.5) {
        e.taken = true;
        s.charges = Math.min(3, s.charges + 1);
        s.score += 40;
        s.log.push({ t: s.t, type: "shield" });
      }
    } else if ((e.kind === "wall" || e.kind === "whale") && !e.hit) {
      const hit = e.kind === "wall" ? overlapsWall(s, e) : overlapsWhale(s, e);
      if (hit) {
        if (s.shield > 0) {
          e.hit = true;
          s.score += 60;
          s.log.push({ t: s.t, type: "slip" });
        } else if (s.iframes <= 0) {
          e.hit = true;
          s.hull--;
          s.hits++;
          s.combo = 0;
          s.iframes = 1.1;
          s.cause = e.kind;
          s.log.push({ t: s.t, type: "hit", kind: e.kind });
          if (s.hull <= 0) {
            s.hull = 0;
            s.alive = false;
            s.sunk = true;
            s.finished = true;
          }
        }
      }
    }
  }

  s.entities = s.entities.filter((e) => e.x + (e.w || 4) > -8 && !e.taken);

  s.tick++;
  s.t = s.tick * DT;
  s.score += 0; // time score applied at scoring to keep integers stable
  const waveNow = currentWave(book, s.t);
  if (waveNow > s.wave) {
    s.wavesCleared = waveNow - 1;
    s.wave = waveNow;
    s.score += 250;
    s.log.push({ t: s.t, type: "wave", wave: waveNow });
  }

  const last = book.waves[book.waves.length - 1];
  if (book.mode !== "endless" && s.t >= last.end) {
    s.wavesCleared = book.waves.length;
    s.finished = true;
    s.alive = true;
  } else if (book.mode === "endless" && s.t >= last.end) {
    s.wavesCleared = book.waves.length;
    s.finished = true;
  }
  return s;
}

export function scoreRun(book, s) {
  const survived = Math.floor(s.t);
  const timeScore = survived * 8;
  const score = Math.round(s.score + timeScore + s.clusters * 0);
  const cleared = s.finished && !s.sunk;
  let stars = 0;
  if (cleared) {
    stars = 1;
    if (s.hull >= 2) stars = 2;
    if (s.hull >= 3 && s.hits === 0) stars = 3;
  } else if (s.wavesCleared >= Math.ceil(book.waves.length / 2) && book.mode === "endless") {
    stars = 1;
  }
  return {
    score,
    stars,
    clusters: s.clusters,
    hull: s.hull,
    hits: s.hits,
    dashes: s.dashes,
    wavesCleared: cleared ? book.waves.length : s.wavesCleared,
    time: Math.round(s.t * 100) / 100,
    cleared,
    sunk: s.sunk,
    bestCombo: s.bestCombo
  };
}

export function buildShareCard(date, book, s, scoring) {
  const rows = [];
  const waves = book.waves.length;
  let row = "";
  for (let i = 1; i <= waves; i++) {
    if (scoring.cleared || i <= scoring.wavesCleared) row += "🟩";
    else if (i === scoring.wavesCleared + 1 && scoring.sunk) row += "🟥";
    else row += "⬛";
  }
  rows.push(row);
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const ticker = scoring.cleared ? "▲" : "▼";
  return [
    "WHALEDODGE DAILY BOOK " + date,
    "$LLAMA " + ticker + " " + scoring.score + " pts | WAVES " + scoring.wavesCleared + "/" + waves + " | " + starStr,
    rows.join("\n"),
    "CLUSTERS " + scoring.clusters + " · DASHES " + scoring.dashes + " · HULL " + scoring.hull,
    DISCLAIMER
  ].join("\n");
}

// Quantize input for compact replay.
export function quantizeInput(ax, ay, dash) {
  const q = (v) => (v > 0.35 ? 1 : v < -0.35 ? -1 : 0);
  return { ax: q(ax), ay: q(ay), dash: dash ? 1 : 0 };
}

export function sanitizeInputs(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("inputs must be an array");
  if (raw.length > 20000) throw new Error("too many inputs");
  const out = [];
  for (const ev of raw) {
    if (!ev || typeof ev !== "object") throw new Error("bad input event");
    const tick = ev.tick;
    if (!Number.isInteger(tick) || tick < 0 || tick > TICK_HZ * 60 * 20) throw new Error("bad tick");
    const ax = Number(ev.ax) || 0;
    const ay = Number(ev.ay) || 0;
    if (![ -1, 0, 1 ].includes(ax) || ![ -1, 0, 1 ].includes(ay)) throw new Error("ax/ay must be -1, 0 or 1");
    out.push({ tick, ax, ay, dash: ev.dash ? 1 : 0 });
  }
  out.sort((a, b) => a.tick - b.tick);
  return out;
}

export function simulate(book, inputs) {
  const s = createRun(book);
  const evs = inputs || [];
  let i = 0;
  let cur = { ax: 0, ay: 0, dash: 0 };
  const maxTicks = Math.ceil((book.totalTime + 2) * TICK_HZ) + 4;
  while (!s.finished && s.tick < maxTicks) {
    let dashEdge = 0;
    while (i < evs.length && evs[i].tick <= s.tick) {
      cur = { ax: evs[i].ax, ay: evs[i].ay, dash: evs[i].dash };
      if (evs[i].dash) dashEdge = 1;
      i++;
    }
    stepRun(book, s, { ax: cur.ax, ay: cur.ay, dash: dashEdge });
    // dash is edge-triggered: clear held dash so it doesn't retrigger
    cur.dash = 0;
  }
  return s;
}

// Autopilot: steer toward the safe lane of the nearest upcoming hazard, grab clusters when safe, dash if cornered.
export function planAutopilot(book) {
  const s = createRun(book);
  const inputs = [];
  let last = { ax: 0, ay: 0, dash: 0 };
  const maxTicks = Math.ceil((book.totalTime + 2) * TICK_HZ) + 4;
  let dashLatch = 0;
  while (!s.finished && s.tick < maxTicks) {
    const target = chooseTarget(s);
    let ay = 0;
    const dy = target.y - s.y;
    if (dy > 0.7) ay = 1;
    else if (dy < -0.7) ay = -1;
    let ax = 0;
    const dx = target.x - s.x;
    if (dx > 1.2) ax = 1;
    else if (dx < -1.2) ax = -1;

    let dash = 0;
    if (dashLatch > 0) dashLatch--;
    if (s.charges > 0 && s.shield <= 0 && imminentHit(s) && dashLatch === 0) {
      dash = 1;
      dashLatch = 20;
    }
    if (ax !== last.ax || ay !== last.ay || dash) {
      inputs.push({ tick: s.tick, ax, ay, dash });
      last = { ax, ay, dash: 0 };
    }
    stepRun(book, s, { ax, ay, dash });
  }
  return { inputs, state: s, scoring: scoreRun(book, s) };
}

function safeYFor(e) {
  if (e.kind === "wall") return e.gapY;
  if (e.kind === "whale") return e.fromTop ? e.h + (WORLD_H - e.h) / 2 : (WORLD_H - e.h) / 2;
  return null;
}

function chooseTarget(s) {
  const hazards = s.entities
    .filter((e) => (e.kind === "wall" || e.kind === "whale") && e.x + e.w > s.x - 1)
    .sort((a, b) => a.x - b.x);
  let y = WORLD_H / 2;
  let x = 18;
  if (hazards.length) {
    const h = hazards[0];
    y = safeYFor(h);
    // If currently overlapping the hazard's x-range, commit to its safe lane.
    // If the next hazard is far, bias toward nearby clusters.
    const dist = h.x - s.x;
    if (dist > 16) {
      const loot = nearestLoot(s, y, 8);
      if (loot) y = loot.y;
    } else {
      const loot = nearestLoot(s, y, 3.2);
      if (loot && Math.abs(loot.y - y) < 3.4) y = loot.y;
    }
  } else {
    const loot = nearestLoot(s, s.y, 20);
    if (loot) y = loot.y;
  }
  return { x, y };
}

function nearestLoot(s, aroundY, band) {
  let best = null;
  let bestD = Infinity;
  for (const e of s.entities) {
    if ((e.kind !== "llama" && e.kind !== "shield") || e.taken) continue;
    if (e.x < s.x - 1) continue;
    if (Math.abs(e.y - aroundY) > band) continue;
    const d = Math.hypot(e.x - s.x, e.y - s.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function imminentHit(s) {
  for (const e of s.entities) {
    if (e.kind !== "wall" && e.kind !== "whale") continue;
    if (e.x > s.x + 7 || e.x + e.w < s.x - 2) continue;
    const probe = { x: s.x, y: s.y };
    if (e.kind === "wall" ? overlapsWall(probe, e) : overlapsWhale(probe, e)) return true;
    // predict a short step
    const future = { ...e, x: e.x - e.speed * 0.18 };
    if (e.kind === "wall" ? overlapsWall(probe, future) : overlapsWhale(probe, future)) return true;
  }
  return false;
}

export function checksumState(s) {
  const str = [s.tick, s.x.toFixed(3), s.y.toFixed(3), s.hull, s.score, s.clusters, s.wavesCleared].join("|");
  return hashString(str).toString(16);
}
