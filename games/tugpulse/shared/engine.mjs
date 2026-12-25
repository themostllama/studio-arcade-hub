// TugPulse isomorphic engine — deterministic rhythm-surge plasma tug-of-war.
// Runs identically in Node (server-authoritative rooms, tests) and the browser (offline modes).
// ForgeKit core PRNG primitives, inlined so this module is path-independent
// (served as /shared/engine.mjs to the browser and imported by the Node server).
export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function dailySeed(dateStr, salt = "forgekit") {
  return { seed: hashString(salt + "::" + dateStr) };
}

export const PERFECT_MS = 55;
export const GOOD_MS = 120;
export const GOAL = 100;
export const ROUNDS_TO_WIN = 2;
export const MAX_ROUNDS = 3;
export const COUNT_IN_BEATS = 4;
export const SLAM_FLIGHT_BEATS = 1.5;
export const ROUND_BREAK_MS = 2600;
export const MAX_BEATS = 72;

export const SHOVE = { perfect: 7.2, good: 4.0 };
export const SURGE_GAIN = { perfect: 17, good: 9 };
export const MISS_SURGE_LOSS = 6;
export const SLAM_SHOVE = 24;
export const REFLECT_SHOVE = 28;
export const OVERDRIVE_AT = 100;

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function r2(v) { return Math.round(v * 100) / 100; }

const TRACK_NAMES = [
  "Copper Coil Classic", "Stadium Floodlight", "Ironworks Stomp", "Night Shift Dynamo",
  "Brushed Rail Shuffle", "Halftime Surge", "Foundry Downbeat", "Scoreboard Rush"
];

export function buildTrack(seedKey, label) {
  const rng = mulberry32(hashString("tugpulse::" + seedKey));
  const bpm = 92 + Math.floor(rng() * 9) * 4; // 92..124
  const beats = 48;
  const accents = [];
  const patternLen = 4 + Math.floor(rng() * 5);
  for (let i = 0; i < beats + COUNT_IN_BEATS + 8; i++) {
    const inBar = i % patternLen;
    accents.push(inBar === 0 ? 2 : rng() < 0.22 ? 1 : 0);
  }
  const botSkill = r2(0.62 + rng() * 0.26);
  const name = TRACK_NAMES[Math.floor(rng() * TRACK_NAMES.length)];
  const tempoWord = bpm < 100 ? "HEAVY" : bpm < 112 ? "DRIVING" : "FAST";
  return {
    seedKey,
    label: label || name,
    name,
    bpm,
    beatMs: 60000 / bpm,
    beats,
    accents,
    botSkill,
    tempoWord,
    pattern: accents.slice(COUNT_IN_BEATS, COUNT_IN_BEATS + 16).map((a) => (a === 2 ? "█" : a === 1 ? "▓" : "░")).join("")
  };
}

export function getDailyTrack(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  const ds = dailySeed(date, "tugpulse-daily-clash");
  const t = buildTrack("daily:" + date + ":" + ds.seed, "Daily Clash");
  t.date = date;
  t.dailySeed = ds.seed;
  return t;
}

export function getBotTrack(seed = "stadium") {
  return buildTrack("bot:" + String(seed).slice(0, 40), "Rhythm Bot");
}

export function getLocalTrack(seed = "splitpad") {
  return buildTrack("local:" + String(seed).slice(0, 40), "Split-Pad Duel");
}

export function judgeOffset(offsetMs) {
  const a = Math.abs(offsetMs);
  if (a <= PERFECT_MS) return "perfect";
  if (a <= GOOD_MS) return "good";
  return "miss";
}

function newPlayer() {
  return {
    surge: 0, combo: 0, bestCombo: 0,
    perfect: 0, good: 0, miss: 0,
    slams: 0, counters: 0, reflected: 0,
    lastJudge: null, lastJudgeAt: -1e9, lastBeat: -1,
    judged: {}
  };
}

export function createMatch(track, opts = {}) {
  const m = {
    track,
    mode: opts.mode || "local",
    phase: "countin", // countin | play | roundbreak | matchover
    round: 1,
    roundsWon: [0, 0],
    roundWinners: [],
    pos: 0,
    vel: 0,
    players: [newPlayer(), newPlayer()],
    totals: [newPlayer(), newPlayer()],
    slam: null,
    events: [],
    eventSeq: 0,
    timeMs: 0,
    roundStartMs: 0,
    breakUntilMs: 0,
    winner: null,
    inputs: 0
  };
  pushEvent(m, "countin", { round: 1 });
  return m;
}

function pushEvent(m, type, data = {}) {
  m.eventSeq += 1;
  m.events.push({ seq: m.eventSeq, t: r2(m.timeMs), type, ...data });
  if (m.events.length > 60) m.events.splice(0, m.events.length - 60);
}

export function beatTimeMs(m, beatIndex) {
  // absolute match time of beatIndex within the current round (beatIndex 0 = first playable beat, after count-in)
  return m.roundStartMs + (beatIndex + COUNT_IN_BEATS) * m.track.beatMs;
}

export function currentBeatFloat(m) {
  return (m.timeMs - m.roundStartMs) / m.track.beatMs - COUNT_IN_BEATS;
}

function dirOf(seat) { return seat === 0 ? 1 : -1; }

function bankTotals(m) {
  for (let i = 0; i < 2; i++) {
    const t = m.totals[i], p = m.players[i];
    for (const k of ["perfect", "good", "miss", "slams", "counters", "reflected"]) t[k] += p[k];
    t.bestCombo = Math.max(t.bestCombo, p.bestCombo);
    for (const [b, j] of Object.entries(p.judged)) t.judged[m.round + ":" + b] = j;
    // keep round-1 judgments keyed by beat for the share card
    if (m.round === 1) for (const [b, j] of Object.entries(p.judged)) t.judged[b] = j;
  }
}

function startRound(m, round) {
  bankTotals(m);
  m.round = round;
  m.pos = 0;
  m.vel = 0;
  m.slam = null;
  m.players = [newPlayer(), newPlayer()];
  m.phase = "countin";
  m.roundStartMs = m.timeMs;
  pushEvent(m, "countin", { round });
}

function endRound(m, winnerSeat, reason) {
  m.roundsWon[winnerSeat] += 1;
  m.roundWinners.push(winnerSeat);
  m.slam = null;
  pushEvent(m, "round", { round: m.round, winner: winnerSeat, reason });
  if (m.roundsWon[winnerSeat] >= ROUNDS_TO_WIN || m.round >= MAX_ROUNDS) {
    m.phase = "matchover";
    if (m.roundsWon[0] === m.roundsWon[1]) m.winner = m.pos >= 0 ? 0 : 1;
    else m.winner = m.roundsWon[0] > m.roundsWon[1] ? 0 : 1;
    if (m.roundsWon[0] === m.roundsWon[1]) m.roundsWon[m.winner] += 1;
    pushEvent(m, "match", { winner: m.winner });
  } else {
    m.phase = "roundbreak";
    m.breakUntilMs = m.timeMs + ROUND_BREAK_MS;
  }
}

function resolveSlam(m) {
  const s = m.slam;
  if (!s) return;
  m.slam = null;
  const from = s.from;
  m.pos += dirOf(from) * SLAM_SHOVE;
  m.vel = dirOf(from) * 3.2;
  m.players[from].slams += 1;
  pushEvent(m, "slam", { from, pos: r2(m.pos) });
  checkGoal(m);
}

function checkGoal(m) {
  if (m.phase !== "play" && m.phase !== "countin") return;
  if (m.pos >= GOAL) { m.pos = GOAL; endRound(m, 0, "goal"); }
  else if (m.pos <= -GOAL) { m.pos = -GOAL; endRound(m, 1, "goal"); }
}

function closeBeatWindows(m) {
  // mark missed beats once their good window has passed
  if (m.phase !== "play") return;
  const bf = currentBeatFloat(m);
  const lastClosed = Math.floor(bf - GOOD_MS / m.track.beatMs);
  for (let b = 0; b <= lastClosed && b < MAX_BEATS + 40; b++) {
    for (let seat = 0; seat < 2; seat++) {
      const p = m.players[seat];
      if (!p.judged[b]) {
        p.judged[b] = "miss";
        p.miss += 1;
        p.combo = 0;
        p.surge = Math.max(0, p.surge - MISS_SURGE_LOSS);
      }
    }
  }
  // time limit: decide by core position
  if (bf > MAX_BEATS && m.phase === "play") {
    if (Math.abs(m.pos) < 0.5) { m.pos += 0.0; endRound(m, m.players[0].perfect >= m.players[1].perfect ? 0 : 1, "time"); }
    else endRound(m, m.pos > 0 ? 0 : 1, "time");
  }
}

export function advanceTo(m, timeMs) {
  if (!Number.isFinite(timeMs) || timeMs <= m.timeMs) return m;
  const target = timeMs;
  // step in small increments so scheduled events resolve in order
  let guard = 0;
  while (m.timeMs < target && guard++ < 20000) {
    let next = Math.min(target, m.timeMs + 20);
    if (m.slam && m.slam.impactMs > m.timeMs && m.slam.impactMs < next) next = m.slam.impactMs;
    if (m.phase === "roundbreak" && m.breakUntilMs > m.timeMs && m.breakUntilMs < next) next = m.breakUntilMs;
    const dt = (next - m.timeMs) / 1000;
    m.timeMs = next;
    if (m.phase === "roundbreak") {
      if (m.timeMs >= m.breakUntilMs) startRound(m, m.round + 1);
      continue;
    }
    if (m.phase === "matchover") { m.timeMs = target; break; }
    if (m.phase === "countin" && currentBeatFloat(m) >= -0.0) {
      m.phase = "play";
      pushEvent(m, "go", { round: m.round });
    }
    // plasma drift damping: core eases back a touch? No — position holds; velocity is visual only.
    m.vel *= Math.pow(0.02, dt);
    if (m.slam && m.timeMs >= m.slam.impactMs - 1e-6) resolveSlam(m);
    closeBeatWindows(m);
  }
  m.timeMs = Math.max(m.timeMs, target);
  return m;
}

function nearestBeat(m, t) {
  const bf = (t - m.roundStartMs) / m.track.beatMs - COUNT_IN_BEATS;
  return Math.round(bf);
}

/**
 * Apply a player action at absolute match time t.
 * action: { seat: 0|1, kind: "strike"|"counter", t: ms, beat?: int, offsetMs?: number }
 * If beat/offsetMs are supplied (network input), timing is taken from them.
 */
export function applyInput(m, action) {
  const seat = action.seat === 1 ? 1 : 0;
  const kind = action.kind === "counter" ? "counter" : "strike";
  let t = Number.isFinite(action.t) ? action.t : m.timeMs;
  let beat;
  if (Number.isInteger(action.beat) && Number.isFinite(action.offsetMs)) {
    beat = action.beat;
    t = beatTimeMs(m, beat) + action.offsetMs;
  }
  if (t > m.timeMs) advanceTo(m, t);
  m.inputs += 1;
  const p = m.players[seat];
  if (m.phase !== "play") {
    pushEvent(m, "early", { seat });
    return { ok: false, reason: m.phase };
  }

  // Counter-block: only meaningful while the opponent's slam is in flight toward you.
  if (kind === "counter" && m.slam && m.slam.from !== seat) {
    const off = t - m.slam.impactMs;
    const j = judgeOffset(off);
    if (j === "miss") {
      p.lastJudge = "counter-miss";
      p.lastJudgeAt = t;
      pushEvent(m, "counter-miss", { seat, off: r2(off) });
      return { ok: true, judge: "counter-miss" };
    }
    const from = m.slam.from;
    m.slam = null;
    m.pos += dirOf(seat) * REFLECT_SHOVE;
    m.vel = dirOf(seat) * 3.6;
    p.counters += 1;
    m.players[from].reflected += 1;
    p.surge = Math.min(OVERDRIVE_AT, p.surge + 12);
    p.lastJudge = "counter";
    p.lastJudgeAt = t;
    pushEvent(m, "counter", { seat, from, judge: j, pos: r2(m.pos) });
    checkGoal(m);
    return { ok: true, judge: "counter" };
  }

  if (beat === undefined) beat = nearestBeat(m, t);
  if (beat < 0) return { ok: false, reason: "countin" };
  const off = t - beatTimeMs(m, beat);
  if (p.judged[beat] && p.judged[beat] !== "miss") {
    return { ok: false, reason: "already" };
  }
  // if the beat window already closed and was auto-missed, a late press is ignored
  const j = judgeOffset(off);
  const wasAutoMiss = p.judged[beat] === "miss";
  if (j === "miss") {
    if (!wasAutoMiss) {
      p.judged[beat] = "miss";
      p.miss += 1;
      p.combo = 0;
      p.surge = Math.max(0, p.surge - MISS_SURGE_LOSS);
    }
    p.lastJudge = "miss";
    p.lastJudgeAt = t;
    pushEvent(m, "miss", { seat, beat });
    return { ok: true, judge: "miss" };
  }
  if (wasAutoMiss) { p.miss -= 1; }
  p.judged[beat] = j;
  p[j] += 1;
  p.combo += 1;
  p.bestCombo = Math.max(p.bestCombo, p.combo);
  const comboBonus = 1 + Math.min(6, Math.floor(p.combo / 4)) * 0.08;
  p.lastJudge = j;
  p.lastJudgeAt = t;
  p.lastBeat = beat;

  if (p.surge >= OVERDRIVE_AT && !m.slam) {
    // Overdrive slam launched toward the rival.
    p.surge = 0;
    const impactMs = t + SLAM_FLIGHT_BEATS * m.track.beatMs;
    m.slam = { from: seat, launchMs: t, impactMs };
    m.pos += dirOf(seat) * SHOVE[j] * 0.5;
    pushEvent(m, "overdrive", { seat, impactMs: r2(impactMs) });
    checkGoal(m);
    return { ok: true, judge: j, overdrive: true };
  }

  m.pos += dirOf(seat) * SHOVE[j] * comboBonus;
  m.vel = dirOf(seat) * (j === "perfect" ? 2.4 : 1.4);
  p.surge = Math.min(OVERDRIVE_AT, p.surge + SURGE_GAIN[j] + (p.combo >= 8 ? 3 : 0));
  pushEvent(m, j, { seat, beat, combo: p.combo });
  checkGoal(m);
  return { ok: true, judge: j };
}

// Deterministic rhythm bot: plans its timing error per beat from the track seed.
export function botPlan(track, beat, seat = 1, salt = "") {
  const rng = mulberry32(hashString("bot::" + track.seedKey + "::" + salt + "::" + seat + "::" + beat));
  const skill = track.botSkill;
  const roll = rng();
  const mag = rng();
  let offset;
  if (roll < skill * 0.62) offset = (mag * 2 - 1) * (PERFECT_MS - 6);
  else if (roll < skill * 0.62 + skill * 0.32) offset = (mag < 0.5 ? -1 : 1) * (PERFECT_MS + 4 + mag * (GOOD_MS - PERFECT_MS - 10));
  else offset = (mag < 0.5 ? -1 : 1) * (GOOD_MS + 15 + mag * 60);
  const counterRoll = rng();
  const counterOff = (rng() * 2 - 1) * (counterRoll < skill ? GOOD_MS - 25 : GOOD_MS + 50);
  const wantsCounter = counterRoll < skill + 0.08;
  return { offset: r2(offset), counterOff: r2(counterOff), wantsCounter };
}

export function publicState(m) {
  return {
    phase: m.phase,
    round: m.round,
    roundsWon: m.roundsWon.slice(),
    roundWinners: m.roundWinners.slice(),
    pos: r2(m.pos),
    timeMs: r2(m.timeMs),
    roundStartMs: r2(m.roundStartMs),
    beat: r2(currentBeatFloat(m)),
    slam: m.slam ? { from: m.slam.from, launchMs: r2(m.slam.launchMs), impactMs: r2(m.slam.impactMs) } : null,
    winner: m.winner,
    players: m.players.map((p) => ({
      surge: r2(p.surge), combo: p.combo, bestCombo: p.bestCombo,
      perfect: p.perfect, good: p.good, miss: p.miss,
      slams: p.slams, counters: p.counters, reflected: p.reflected,
      lastJudge: p.lastJudge
    })),
    events: m.events.slice(-12)
  };
}

export function matchTotals(m, seat) {
  const t = { ...m.totals[seat], judged: { ...m.totals[seat].judged } };
  const p = m.players[seat];
  if (!m._banked || true) {
    for (const k of ["perfect", "good", "miss", "slams", "counters", "reflected"]) t[k] += p[k];
    t.bestCombo = Math.max(t.bestCombo, p.bestCombo);
    for (const [b, j] of Object.entries(p.judged)) {
      t.judged[m.round + ":" + b] = j;
      if (m.round === 1) t.judged[b] = j;
    }
  }
  return t;
}

export function accuracy(p) {
  const total = p.perfect + p.good + p.miss;
  if (!total) return 0;
  return (p.perfect + p.good * 0.6) / total;
}

export function buildShareCard(dateStr, m, streak = 0) {
  const me = matchTotals(m, 0);
  const won = m.winner === 0;
  const rows = [];
  const judged = me.judged;
  let row = "";
  for (let b = 0; b < Math.min(32, MAX_BEATS); b++) {
    const j = judged[b];
    row += j === "perfect" ? "🟧" : j === "good" ? "🟨" : j === "miss" ? "⬛" : "▫️";
    if ((b + 1) % 8 === 0) { rows.push(row); row = ""; }
  }
  if (row) rows.push(row);
  const stars = won ? (m.roundsWon[1] === 0 ? 3 : 2) : 1;
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const lines = [
    "TUGPULSE DAILY CLASH " + dateStr,
    starStr + " | " + (won ? "WIN" : "LOSS") + " " + m.roundsWon[0] + "-" + m.roundsWon[1] + " | " + m.track.bpm + " BPM",
    ...rows,
    "PERFECT " + me.perfect + " · COUNTERS " + me.counters + (streak > 0 ? " · STREAK " + streak + "d" : "")
  ];
  return lines.join("\n");
}

export function replayMatch(track, inputs, untilMs, opts = {}) {
  const m = createMatch(track, opts);
  const sorted = inputs.slice().sort((a, b) => a.t - b.t || a.seq - b.seq);
  for (const inp of sorted) {
    if (inp.t > untilMs) break;
    if (inp.t > m.timeMs) advanceTo(m, inp.t);
    applyInput(m, inp);
  }
  if (untilMs > m.timeMs) advanceTo(m, untilMs);
  return m;
}

// Server/offline helper: replay a human (seat 0) hit log against the deterministic rhythm bot (seat 1).
export function simulateBotMatch(track, humanInputs, untilMs, salt = "") {
  const m = createMatch(track, { mode: "daily" });
  const human = humanInputs.map((h, i) => ({ ...h, seat: 0, seq: i })).sort((a, b) => a.t - b.t);
  let hi = 0;
  const botDone = new Set();
  const counterDone = new Set();
  const limit = Math.max(0, untilMs || 0);
  let guard = 0;
  while (m.phase !== "matchover" && guard++ < 5000) {
    // next scheduled bot strike
    let botNext = null;
    if (m.phase === "play" || m.phase === "countin") {
      const bf = Math.floor(currentBeatFloat(m));
      for (let b = Math.max(0, bf - 1); b < MAX_BEATS + 2; b++) {
        if (botDone.has(m.round + ":" + b)) continue;
        const plan = botPlan(track, b, 1, salt + m.round);
        const t = beatTimeMs(m, b) + plan.offset;
        botNext = { t, b, kind: "strike" };
        break;
      }
      if (m.slam && m.slam.from === 0) {
        const key = "c" + m.round + ":" + Math.round(m.slam.launchMs);
        if (!counterDone.has(key)) {
          const plan = botPlan(track, Math.round(m.slam.launchMs), 1, salt + "c" + m.round);
          if (plan.wantsCounter) {
            const t = Math.max(m.slam.launchMs + 80, m.slam.impactMs + plan.counterOff);
            if (!botNext || t < botNext.t) botNext = { t, kind: "counter", key };
          } else counterDone.add(key);
        }
      }
    }
    const h = human[hi];
    const nextHumanT = h ? h.t : Infinity;
    const nextBotT = botNext ? botNext.t : Infinity;
    const nextT = Math.min(nextHumanT, nextBotT);
    if (!Number.isFinite(nextT)) {
      if (m.phase === "roundbreak" && m.breakUntilMs <= limit) { advanceTo(m, m.breakUntilMs + 1); continue; }
      break;
    }
    if (nextT > limit) break;
    if (nextBotT <= nextHumanT) {
      if (botNext.t > m.timeMs) advanceTo(m, botNext.t);
      if (botNext.kind === "counter") counterDone.add(botNext.key);
      else botDone.add(m.round + ":" + botNext.b);
      if (m.phase === "play") applyInput(m, { seat: 1, kind: botNext.kind, t: botNext.t });
    } else {
      hi += 1;
      if (h.t > m.timeMs) advanceTo(m, h.t);
      applyInput(m, { seat: 0, kind: h.kind, t: h.t });
    }
  }
  if (limit > m.timeMs) advanceTo(m, limit);
  return m;
}
