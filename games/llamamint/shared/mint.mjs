// LlamaMint isomorphic mint-line simulation.
// $LLAMA here is a fictional arcade-point label only. No wallets, no chain, no prices.

export const DISCLAIMER = "Fictional Arcade Points · Not Real Crypto";
export const TICK_HZ = 60;
export const ZONE_HALF = 42;
export const MIN_GAP = 128;

export const CAMPAIGN = [
  { id: 1, name: "Apprentice Die", blanks: 14, speed: 1.55, counterfeitRate: 0.16, leadShare: 0, jamLimit: 3, quotaRatio: 0.7, brief: "Slow belt. Strike clean gold. Kick the first cracked blanks." },
  { id: 2, name: "Assay Bench", blanks: 16, speed: 1.8, counterfeitRate: 0.24, leadShare: 0.45, jamLimit: 3, quotaRatio: 0.7, brief: "Dull lead blanks join the cracked ones. Reject both." },
  { id: 3, name: "Night Watch", blanks: 18, speed: 2.05, counterfeitRate: 0.3, leadShare: 0.5, jamLimit: 2, quotaRatio: 0.75, brief: "The night belt runs hotter. Keep the combo alive." },
  { id: 4, name: "Double Impression", blanks: 20, speed: 2.35, counterfeitRate: 0.34, leadShare: 0.5, jamLimit: 2, quotaRatio: 0.75, brief: "Tighter strike window. Do not stamp a counterfeit." },
  { id: 5, name: "Counterfeit Flood", blanks: 22, speed: 2.7, counterfeitRate: 0.42, leadShare: 0.55, jamLimit: 2, quotaRatio: 0.78, brief: "Bad blanks arrive in clusters. Reject before the die." },
  { id: 6, name: "Sovereign Run", blanks: 24, speed: 3.05, counterfeitRate: 0.46, leadShare: 0.5, jamLimit: 1, quotaRatio: 0.8, brief: "Master shift. One jam is all the press can take." }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dailySeed(dateStr, salt = "llamamint") {
  return hashString(String(dateStr) + "|" + salt);
}

function speedAt(shift, tick) {
  if (!shift.ramp) return shift.speed;
  const step = Math.floor(Math.max(0, tick) / shift.rampEvery);
  return Math.min(shift.speedCap, shift.speed + step * shift.ramp);
}

function prefixSpeeds(shift, maxTick) {
  const prefix = new Float64Array(maxTick + 2);
  for (let t = 0; t <= maxTick; t++) prefix[t + 1] = prefix[t] + speedAt(shift, t);
  return prefix;
}

export function blankOffset(shift, prefix, arrivalTick, tick) {
  if (tick === arrivalTick) return 0;
  if (tick < arrivalTick) {
    const hi = Math.min(arrivalTick, prefix.length - 1);
    const lo = Math.max(0, Math.min(tick, hi));
    return prefix[hi] - prefix[lo];
  }
  const lo = Math.min(arrivalTick, prefix.length - 1);
  const hi = Math.min(tick, prefix.length - 1);
  return -(prefix[hi] - prefix[lo]);
}

function buildBlanks(shift, rand) {
  const blanks = [];
  let arrival = 78;
  const maxTickGuess = 78 + shift.blanks * 90 + 240;
  const prefix = prefixSpeeds(shift, maxTickGuess);
  for (let i = 0; i < shift.blanks; i++) {
    let kind = "gold";
    if (rand() < shift.counterfeitRate) kind = rand() < shift.leadShare ? "lead" : "cracked";
    if (i === 0) kind = "gold";
    if (i === 2 && shift.counterfeitRate > 0) kind = "cracked";
    if (i === 4 && shift.leadShare > 0) kind = "lead";
    blanks.push({ id: i + 1, kind, arrivalTick: arrival });
    let gap = 0;
    let next = arrival;
    while (gap < MIN_GAP && next < maxTickGuess - 2) {
      gap += speedAt(shift, next);
      next += 1;
    }
    const extra = 8 + Math.floor(rand() * 16);
    arrival = next + extra;
  }
  const endTick = blanks[blanks.length - 1].arrivalTick + 180;
  return { blanks, prefix: prefixSpeeds(shift, endTick + 8), endTick };
}

function finishShift(base, built) {
  return {
    ...base,
    blanks: built.blanks,
    endTick: built.endTick,
    goldCount: built.blanks.filter((b) => b.kind === "gold").length,
    counterfeitCount: built.blanks.filter((b) => b.kind !== "gold").length
  };
}

export function getCampaignShift(id) {
  const spec = CAMPAIGN.find((s) => s.id === Number(id));
  if (!spec) return null;
  const rand = mulberry32(hashString("campaign|" + spec.id + "|llamamint"));
  const built = buildBlanks(spec, rand);
  return finishShift({
    mode: "campaign",
    id: spec.id,
    key: "campaign:" + spec.id,
    name: spec.name,
    brief: spec.brief,
    speed: spec.speed,
    jamLimit: spec.jamLimit,
    quota: Math.max(1, Math.ceil(built.blanks.filter((b) => b.kind === "gold").length * spec.quotaRatio)),
    ramp: 0
  }, built);
}

export function getDailyShift(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : utcDateKey();
  const rand = mulberry32(dailySeed(date, "llamamint-daily"));
  const spec = {
    blanks: 20,
    speed: 2.15,
    counterfeitRate: 0.32,
    leadShare: 0.5,
    jamLimit: 2,
    quotaRatio: 0.75
  };
  const built = buildBlanks(spec, rand);
  return finishShift({
    mode: "daily",
    id: date,
    key: "daily:" + date,
    date,
    name: "Daily Strike",
    brief: "UTC-seeded mint line. Same blanks for every striker today.",
    speed: spec.speed,
    jamLimit: spec.jamLimit,
    quota: Math.max(1, Math.ceil(built.blanks.filter((b) => b.kind === "gold").length * spec.quotaRatio)),
    ramp: 0
  }, built);
}

export function getEndlessShift(seed = "bullion") {
  const clean = typeof seed === "string" && seed.length > 0 && seed.length <= 40 ? seed : "bullion";
  const rand = mulberry32(hashString("endless|" + clean + "|llamamint"));
  const spec = {
    blanks: 36,
    speed: 1.7,
    speedCap: 3.3,
    ramp: 0.16,
    rampEvery: 220,
    counterfeitRate: 0.34,
    leadShare: 0.5,
    jamLimit: 2,
    quotaRatio: 0.55
  };
  const built = buildBlanks(spec, rand);
  return finishShift({
    mode: "endless",
    id: clean,
    key: "endless:" + clean,
    seed: clean,
    name: "Endless Bullion",
    brief: "The belt keeps speeding up. Three jams ends the run.",
    speed: spec.speed,
    jamLimit: spec.jamLimit,
    quota: Math.max(1, Math.ceil(built.blanks.filter((b) => b.kind === "gold").length * spec.quotaRatio)),
    ramp: spec.ramp,
    rampEvery: spec.rampEvery,
    speedCap: spec.speedCap
  }, built);
}

export function publicShift(shift) {
  return {
    mode: shift.mode,
    id: shift.id,
    key: shift.key,
    name: shift.name,
    brief: shift.brief,
    date: shift.date || null,
    seed: shift.seed || null,
    speed: shift.speed,
    jamLimit: shift.jamLimit,
    quota: shift.quota,
    goldCount: shift.goldCount,
    counterfeitCount: shift.counterfeitCount,
    endTick: shift.endTick,
    tickHz: TICK_HZ,
    zoneHalf: ZONE_HALF,
    ramp: shift.ramp || 0,
    rampEvery: shift.rampEvery || 0,
    speedCap: shift.speedCap || shift.speed,
    disclaimer: DISCLAIMER,
    blanks: shift.blanks.map((b) => ({ id: b.id, kind: b.kind, arrivalTick: b.arrivalTick }))
  };
}

function prefixFor(shift) {
  return prefixSpeeds(shift, shift.endTick + 8);
}

function multiplierFor(combo) {
  return Math.min(8, 1 + Math.floor(Math.max(0, combo - 1) / 4));
}

function liveLimit(untilTick, fallback) {
  if (!Number.isFinite(untilTick)) return fallback;
  return Math.max(0, Math.min(fallback, Math.floor(untilTick)));
}

export function replayShift(shift, actions, untilTick = null) {
  const prefix = prefixFor(shift);
  const blanks = shift.blanks.map((b) => ({ ...b, resolved: false, outcome: null }));
  const log = Array.isArray(actions) ? actions.slice(0, 400) : [];
  const cleaned = [];
  for (const raw of log) {
    const tick = Math.floor(Number(raw && raw.tick));
    const action = raw && raw.action;
    if (!Number.isInteger(tick) || tick < 0 || tick > shift.endTick + 4) continue;
    if (action !== "strike" && action !== "reject") continue;
    cleaned.push({ tick, action });
  }
  cleaned.sort((a, b) => a.tick - b.tick);

  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let minted = 0;
  let rejected = 0;
  let jams = 0;
  let misses = 0;
  let wastes = 0;
  let whiffs = 0;
  const events = [];

  function breakCombo() {
    combo = 0;
  }
  function bumpCombo() {
    combo += 1;
    if (combo > bestCombo) bestCombo = combo;
    return multiplierFor(combo);
  }

  function inZone(blank, tick) {
    if (blank.resolved) return false;
    const u = blankOffset(shift, prefix, blank.arrivalTick, tick);
    return Math.abs(u) <= ZONE_HALF;
  }

  function targetAt(tick) {
    let best = null;
    let bestAbs = Infinity;
    for (const blank of blanks) {
      if (!inZone(blank, tick)) continue;
      const u = Math.abs(blankOffset(shift, prefix, blank.arrivalTick, tick));
      if (u < bestAbs) {
        bestAbs = u;
        best = blank;
      }
    }
    return best;
  }

  function resolveExit(blank) {
    blank.resolved = true;
    if (blank.kind === "gold") {
      misses += 1;
      blank.outcome = "miss";
      breakCombo();
      events.push({ id: blank.id, kind: blank.kind, outcome: "miss" });
    } else {
      jams += 1;
      blank.outcome = "jam";
      breakCombo();
      events.push({ id: blank.id, kind: blank.kind, outcome: "jam" });
    }
  }

  function applyAction(tick, action) {
    const blank = targetAt(tick);
    if (!blank) {
      whiffs += 1;
      breakCombo();
      events.push({ id: null, kind: null, outcome: "whiff", action });
      return;
    }
    blank.resolved = true;
    const gold = blank.kind === "gold";
    if (action === "strike" && gold) {
      const mult = bumpCombo();
      const gained = 100 * mult;
      score += gained;
      minted += 1;
      blank.outcome = "mint";
      events.push({ id: blank.id, kind: blank.kind, outcome: "mint", gained, combo });
    } else if (action === "reject" && !gold) {
      const mult = bumpCombo();
      const gained = 70 * mult;
      score += gained;
      rejected += 1;
      blank.outcome = "reject";
      events.push({ id: blank.id, kind: blank.kind, outcome: "reject", gained, combo });
    } else if (action === "strike" && !gold) {
      jams += 1;
      breakCombo();
      blank.outcome = "jam";
      events.push({ id: blank.id, kind: blank.kind, outcome: "jam", action });
    } else {
      wastes += 1;
      breakCombo();
      blank.outcome = "waste";
      events.push({ id: blank.id, kind: blank.kind, outcome: "waste", action });
    }
  }

  let actionIndex = 0;
  const lastTick = liveLimit(untilTick, shift.endTick + 2);
  for (let tick = 0; tick <= lastTick; tick++) {
    while (actionIndex < cleaned.length && cleaned[actionIndex].tick === tick) {
      applyAction(tick, cleaned[actionIndex].action);
      actionIndex += 1;
    }
    for (const blank of blanks) {
      if (blank.resolved) continue;
      const u = blankOffset(shift, prefix, blank.arrivalTick, tick);
      if (u < -ZONE_HALF) resolveExit(blank);
    }
    if (shift.mode === "endless" && jams >= shift.jamLimit + 1) break;
  }
  const live = Number.isFinite(untilTick);
  if (!live) {
    for (const blank of blanks) {
      if (!blank.resolved) resolveExit(blank);
    }
  }

  const passed = !live && jams <= shift.jamLimit && minted >= shift.quota;
  let stars = 0;
  if (passed) {
    stars = 1;
    if (jams <= 1) stars = 2;
    if (jams === 0 && misses + wastes === 0) stars = 3;
  }
  const marks = blanks.map((b) => b.outcome || "miss");
  return {
    passed,
    score,
    stars,
    combo: bestCombo,
    minted,
    rejected,
    jams,
    misses,
    wastes,
    whiffs,
    quota: shift.quota,
    jamLimit: shift.jamLimit,
    marks,
    events,
    actions: cleaned
  };
}

export function oracleActions(shift) {
  return shift.blanks.map((b) => ({
    tick: b.arrivalTick,
    action: b.kind === "gold" ? "strike" : "reject"
  }));
}

export function buildDailyShareCard(dateStr, replay, streak = 0) {
  const glyphs = { mint: "🟨", reject: "🟩", miss: "⬛", waste: "⬛", jam: "🟥", whiff: "⬛" };
  const marks = (replay.marks || []).map((m) => glyphs[m] || "⬛");
  const rows = [];
  for (let i = 0; i < marks.length; i += 10) rows.push(marks.slice(i, i + 10).join(""));
  const stars = Math.max(0, Math.min(3, replay.stars || 0));
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const lines = [
    "LlamaMint DAILY STRIKE " + dateStr,
    "$LLAMA " + (replay.score || 0) + " arcade pts | " + starStr + " | COMBO x" + (replay.combo || 0) + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    DISCLAIMER
  ];
  return lines.join("\n");
}

export function speedAtTick(shift, tick) {
  return speedAt(shift, tick);
}
