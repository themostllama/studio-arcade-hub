// SpireRally engine — deterministic rhythmic one-button energy-ball rally.
// Isomorphic: runs in Node (server replay, tests) and the browser (via /shared/engine.mjs).
// Cosmetics are never read here; every SpireLocker pack plays with identical timing windows.

export const PERFECT_MS = 55;   // power smash
export const GOOD_MS = 115;     // clean return
export const CURVE_MS = 175;    // curve volley (early/late edge of the window)
export const EARLY_IGNORE_MS = 260; // presses this far before the window are ignored (no penalty)
export const POINT_BREAK_MS = 1150;
export const SERVE_DELAY_MS = 900;
export const WIN_BY = 2;

export const COURTS = [
  { id: 1, name: "Copper Atrium",   bpm: 92,  target: 5, botSkill: 0.34, flightBeats: 2.3, tint: "#c8824a", stone: "#2a2320" },
  { id: 2, name: "Brass Gallery",   bpm: 98,  target: 5, botSkill: 0.44, flightBeats: 2.2, tint: "#d8b25a", stone: "#26241d" },
  { id: 3, name: "Glass Span",      bpm: 104, target: 5, botSkill: 0.54, flightBeats: 2.1, tint: "#8fd3c7", stone: "#1d2626" },
  { id: 4, name: "Windwell",        bpm: 110, target: 7, botSkill: 0.63, flightBeats: 2.0, tint: "#b9c7d6", stone: "#1f2329" },
  { id: 5, name: "Night Foundry",   bpm: 116, target: 7, botSkill: 0.72, flightBeats: 1.9, tint: "#e0673a", stone: "#241c1a" },
  { id: 6, name: "Crown Spire",     bpm: 124, target: 7, botSkill: 0.82, flightBeats: 1.8, tint: "#f1e3b2", stone: "#23211c" }
];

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

export function getCourt(id) {
  const n = Number(id);
  return COURTS.find((c) => c.id === n) || COURTS[0];
}

export function getDailyMatch(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : utcDateKey();
  const h = hashString("spirerally-daily:" + date);
  const court = COURTS[h % COURTS.length];
  const bpm = court.bpm + ((h >>> 8) % 9) - 4;
  const skill = Math.min(0.9, Math.max(0.3, court.botSkill + (((h >>> 16) % 11) - 5) / 100));
  return {
    mode: "daily",
    date,
    seed: "daily:" + date,
    courtId: court.id,
    courtName: court.name,
    bpm,
    target: court.target,
    botSkill: Number(skill.toFixed(2)),
    flightBeats: court.flightBeats
  };
}

export function judgeOffset(offset) {
  const a = Math.abs(offset);
  if (a <= PERFECT_MS) return "perfect";
  if (a <= GOOD_MS) return "good";
  if (a <= CURVE_MS) return "curve";
  return "miss";
}

function freshStats() {
  return { perfect: 0, good: 0, curve: 0, miss: 0, smashes: 0, returns: 0 };
}

export function createMatch(config = {}) {
  const mode = config.mode || "bot";
  const court = getCourt(config.courtId || 1);
  const m = {
    mode,
    seed: config.seed || (mode + ":" + court.id),
    courtId: config.courtId || court.id,
    courtName: config.courtName || court.name,
    date: config.date || null,
    bpm: config.bpm || court.bpm,
    target: config.target || court.target,
    botSkill: config.botSkill ?? court.botSkill,
    flightBeats: config.flightBeats || court.flightBeats,
    botSeats: mode === "local" ? [] : [1],
    timeMs: 0,
    phase: "serve",
    nextServeMs: SERVE_DELAY_MS,
    server: 0,
    score: [0, 0],
    flight: null,
    flightSeq: 0,
    rally: 0,
    bestRally: 0,
    pointWinner: null,
    winner: null,
    stats: [freshStats(), freshStats()],
    events: [],
    eventSeq: 0,
    lastJudge: [null, null],
    points: 0
  };
  if (mode === "endless") m.target = Infinity;
  return m;
}

function emit(m, ev) {
  m.eventSeq += 1;
  m.events.push({ seq: m.eventSeq, t: m.timeMs, ...ev });
  if (m.events.length > 60) m.events.shift();
}

function flightDuration(m, shot) {
  const beat = 60000 / m.bpm;
  let beats = m.flightBeats;
  if (shot === "smash") beats *= 0.64;
  else if (shot === "curve") beats *= 1.16;
  let shorten = Math.min(0.26, m.rally * 0.011);
  if (m.mode === "endless") shorten = Math.min(0.5, m.rally * 0.02);
  return Math.max(300, beat * beats * (1 - shorten));
}

function planBot(m, flight) {
  const rng = mulberry32(hashString(m.seed + ":bot:" + flight.id));
  const skill = Math.min(0.95, m.botSkill + (m.mode === "endless" ? Math.min(0.15, m.rally * 0.004) : 0));
  const pressure = flight.shot === "smash" ? 0.2 : flight.shot === "curve" ? 0.07 : 0;
  let missChance = Math.max(0.03, 0.4 - skill * 0.38 + pressure);
  if (m.mode === "endless") missChance = 0; // endless ends only when the player drops the orb
  const perfectChance = Math.max(0.05, Math.min(0.85, 0.12 + skill * 0.72 - pressure));
  const roll = rng();
  const sign = rng() < 0.5 ? -1 : 1;
  if (roll < missChance) return sign * (CURVE_MS + 25 + rng() * 90);
  if (roll < missChance + perfectChance) return (rng() * 2 - 1) * PERFECT_MS * 0.85;
  const mag = PERFECT_MS + 6 + rng() * (CURVE_MS - PERFECT_MS - 8);
  return sign * mag;
}

function launch(m, from, to, shot, curve, t) {
  m.flightSeq += 1;
  const dur = flightDuration(m, shot);
  const f = {
    id: m.flightSeq,
    from, to, shot, curve: curve || 0,
    launchMs: t,
    arriveMs: t + dur,
    resolved: false,
    botOffset: null,
    botActMs: null
  };
  if (m.botSeats.includes(to)) {
    f.botOffset = planBot(m, f);
    const planned = f.arriveMs + f.botOffset;
    f.botActMs = judgeOffset(f.botOffset) === "miss" && Math.abs(f.botOffset) > CURVE_MS && f.botOffset < 0
      ? Math.max(t + 60, planned) // bot whiffs early
      : (judgeOffset(f.botOffset) === "miss" ? f.arriveMs + CURVE_MS : planned);
  }
  m.flight = f;
  m.phase = "rally";
  emit(m, { type: "launch", seat: from, shot });
}

function awardPoint(m, winner, reason) {
  m.score[winner] += 1;
  m.points += 1;
  m.pointWinner = winner;
  m.bestRally = Math.max(m.bestRally, m.rally);
  m.flight = null;
  emit(m, { type: "point", seat: winner, reason, rally: m.rally });
  if (m.mode === "endless") {
    m.phase = "matchover";
    m.winner = 1;
    emit(m, { type: "matchover", seat: 1 });
    return;
  }
  const [a, b] = m.score;
  const lead = Math.abs(a - b);
  if (Math.max(a, b) >= m.target && lead >= WIN_BY) {
    m.phase = "matchover";
    m.winner = a > b ? 0 : 1;
    emit(m, { type: "matchover", seat: m.winner });
    return;
  }
  m.phase = "point";
  m.server = winner === 0 ? 1 : 0; // receiver of the point serves next
  m.nextServeMs = m.timeMs + POINT_BREAK_MS;
}

function resolveReturn(m, seat, judge, offset, t) {
  const f = m.flight;
  f.resolved = true;
  m.rally += 1;
  m.bestRally = Math.max(m.bestRally, m.rally);
  const st = m.stats[seat];
  st[judge] += 1;
  st.returns += 1;
  let shot = "return";
  let curve = 0;
  if (judge === "perfect") { shot = "smash"; st.smashes += 1; }
  else if (judge === "curve") { shot = "curve"; curve = offset < 0 ? -1 : 1; }
  m.lastJudge[seat] = { judge, t };
  emit(m, { type: "hit", seat, judge, shot, offset: Math.round(offset) });
  launch(m, seat, seat === 0 ? 1 : 0, shot, curve, t);
}

function missFlight(m, seat, reason) {
  m.stats[seat].miss += 1;
  m.lastJudge[seat] = { judge: "miss", t: m.timeMs };
  emit(m, { type: "miss", seat, reason });
  awardPoint(m, seat === 0 ? 1 : 0, reason);
}

function nextEventMs(m) {
  if (m.phase === "serve") return m.nextServeMs;
  if (m.phase === "point") return m.nextServeMs;
  if (m.phase === "rally" && m.flight) {
    const f = m.flight;
    const deadline = f.arriveMs + CURVE_MS;
    if (f.botActMs != null) return Math.min(deadline, f.botActMs);
    return deadline;
  }
  return Infinity;
}

function processEvent(m, t) {
  m.timeMs = t;
  if (m.phase === "serve" || m.phase === "point") {
    m.rally = 0;
    launch(m, m.server, m.server === 0 ? 1 : 0, "serve", 0, t);
    return;
  }
  const f = m.flight;
  if (f.botActMs != null && f.botActMs <= f.arriveMs + CURVE_MS && Math.abs(f.botActMs - t) < 1e-6) {
    const judge = judgeOffset(f.botOffset);
    if (judge === "miss") missFlight(m, f.to, "whiff");
    else resolveReturn(m, f.to, judge, f.botOffset, t);
    return;
  }
  missFlight(m, f.to, "late");
}

export function advanceTo(m, t) {
  if (!Number.isFinite(t) || t <= m.timeMs) return m;
  let guard = 0;
  while (m.phase !== "matchover" && guard++ < 100000) {
    const ne = nextEventMs(m);
    if (ne > t) break;
    processEvent(m, Math.max(ne, m.timeMs));
  }
  m.timeMs = t;
  return m;
}

// Apply a strike by seat at match time t (advanceTo(t) should be called first).
export function applyStrike(m, seat, t) {
  seat = seat === 1 ? 1 : 0;
  if (m.phase !== "rally" || !m.flight) return { judge: "none", reason: "no-flight" };
  const f = m.flight;
  if (f.to !== seat) return { judge: "none", reason: "not-receiver" };
  if (m.botSeats.includes(seat)) return { judge: "none", reason: "bot-seat" };
  const offset = t - f.arriveMs;
  if (offset < -(CURVE_MS + EARLY_IGNORE_MS)) return { judge: "none", reason: "too-early" };
  if (offset < -CURVE_MS) {
    m.timeMs = Math.max(m.timeMs, t);
    missFlight(m, seat, "early-whiff");
    return { judge: "miss", reason: "early-whiff" };
  }
  if (offset > CURVE_MS) return { judge: "none", reason: "already-passed" };
  const judge = judgeOffset(offset);
  m.timeMs = Math.max(m.timeMs, t);
  resolveReturn(m, seat, judge, offset, t);
  return { judge, shot: judge === "perfect" ? "smash" : judge === "curve" ? "curve" : "return", offset };
}

export function replay(config, inputs, untilMs) {
  const m = createMatch(config);
  const log = (inputs || []).slice().sort((a, b) => a.t - b.t);
  for (const inp of log) {
    if (inp.t > untilMs) break;
    advanceTo(m, inp.t);
    applyStrike(m, inp.seat, inp.t);
    if (m.phase === "matchover") break;
  }
  if (m.phase !== "matchover") advanceTo(m, untilMs);
  return m;
}

// Build an input log for seat(s) with a fixed timing offset (negative = early).
export function timedLog(config, { seats = [0], offset = 0, untilMs = 10 * 60 * 1000 } = {}) {
  const m = createMatch(config);
  const log = [];
  let guard = 0;
  while (m.phase !== "matchover" && m.timeMs < untilMs && guard++ < 20000) {
    const f = m.flight;
    if (m.phase === "rally" && f && seats.includes(f.to) && !m.botSeats.includes(f.to)) {
      const t = f.arriveMs + offset;
      if (t > untilMs) break;
      if (t >= m.timeMs) {
        advanceTo(m, t);
        if (m.phase === "rally" && m.flight === f) {
          log.push({ seat: f.to, t });
          applyStrike(m, f.to, t);
          continue;
        }
      }
    }
    const ne = nextEventMs(m);
    if (!Number.isFinite(ne)) break;
    advanceTo(m, ne + 0.001);
  }
  return { log, match: m };
}

export function publicState(m) {
  return {
    mode: m.mode, phase: m.phase, timeMs: m.timeMs, score: m.score.slice(), rally: m.rally,
    bestRally: m.bestRally, winner: m.winner, flight: m.flight ? { ...m.flight } : null,
    stats: m.stats.map((s) => ({ ...s })), courtName: m.courtName, bpm: m.bpm
  };
}

export function starsFor(m) {
  if (m.winner !== 0) return 0;
  const lost = m.score[1];
  if (lost === 0) return 3;
  if (lost <= Math.ceil(m.target / 2)) return 2;
  return 1;
}

export function shardsFor(m) {
  const s = m.stats[0];
  let n = s.perfect * 3 + s.good * 2 + s.curve * 1;
  if (m.mode === "endless") n += m.bestRally;
  else if (m.winner === 0) n += 25 + starsFor(m) * 5;
  return n;
}

export function buildShareCard(dateStr, m, streak = 0) {
  const s = m.stats[0];
  const won = m.winner === 0;
  const blocks = [];
  const total = Math.min(12, s.returns);
  for (let i = 0; i < total; i++) blocks.push(i < Math.round((s.perfect / Math.max(1, s.returns)) * total) ? "🟥".replace("🟥", "🟧") : "⬜");
  return [
    "SPIRE RALLY DAILY MATCH " + dateStr,
    m.courtName + " · " + m.bpm + " BPM",
    (won ? "WIN " : "LOSS ") + m.score[0] + "–" + m.score[1] + "  " + "★".repeat(starsFor(m)) + "☆".repeat(3 - starsFor(m)),
    "Smashes " + s.smashes + " · Curves " + s.curve + " · Best rally " + m.bestRally,
    blocks.join(""),
    "Streak " + streak
  ].join("\n");
}

// Cosmetic parity probe: the simulation never consults cosmetics, so identical inputs
// under any equipped pack must yield identical state. Used by npm test.
export function simulationFingerprint(m) {
  return JSON.stringify({
    phase: m.phase, score: m.score, rally: m.rally, bestRally: m.bestRally, winner: m.winner,
    stats: m.stats, flight: m.flight ? { arriveMs: m.flight.arriveMs, shot: m.flight.shot, to: m.flight.to } : null,
    timeMs: Math.round(m.timeMs)
  });
}
