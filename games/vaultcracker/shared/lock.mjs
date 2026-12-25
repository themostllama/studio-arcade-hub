// VaultCracker isomorphic lock simulation.
// Dial is a 0–99 circle. Each brass tumbler has one true gate and zero or more false gates.
// A pin sets only when the dial is inside tolerance AND the last rotation matches the required direction.

export const DIAL_UNITS = 100;

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function normDial(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  let x = n % DIAL_UNITS;
  if (x < 0) x += DIAL_UNITS;
  return x;
}

export function circDist(a, b) {
  const d = Math.abs(normDial(a) - normDial(b));
  return Math.min(d, DIAL_UNITS - d);
}

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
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

function pin(index, trueGate, falseGates, direction) {
  return {
    index,
    trueGate: normDial(trueGate),
    falseGates: (falseGates || []).map(normDial),
    direction: direction === "ccw" ? "ccw" : "cw"
  };
}

function makeSafe(spec) {
  return {
    id: spec.id,
    key: spec.key,
    name: spec.name,
    brief: spec.brief,
    wheels: spec.pins.length,
    tolerance: spec.tolerance,
    patrolSeconds: spec.patrolSeconds,
    falseHeat: spec.falseHeat,
    missHeat: spec.missHeat ?? 4,
    wrongWayHeat: spec.wrongWayHeat ?? 3,
    pins: spec.pins
  };
}

export const CAMPAIGN = [
  makeSafe({
    id: 1,
    key: "campaign:1",
    name: "Night Deposit",
    brief: "Three brass wheels, no false gates. Learn the deep harmonic before the guard rounds the lobby.",
    tolerance: 2.4,
    patrolSeconds: 95,
    falseHeat: 16,
    pins: [
      pin(0, 18, [], "cw"),
      pin(1, 64, [], "ccw"),
      pin(2, 37, [], "cw")
    ]
  }),
  makeSafe({
    id: 2,
    key: "campaign:2",
    name: "Brass Office",
    brief: "Each wheel hides one false gate. A dull clink is a trap — do not set it.",
    tolerance: 2.0,
    patrolSeconds: 88,
    falseHeat: 18,
    pins: [
      pin(0, 42, [11], "cw"),
      pin(1, 77, [53], "ccw"),
      pin(2, 9, [28], "cw")
    ]
  }),
  makeSafe({
    id: 3,
    key: "campaign:3",
    name: "Jeweler's Case",
    brief: "Four wheels. False gates sit close enough to tempt a hurried hand.",
    tolerance: 1.7,
    patrolSeconds: 80,
    falseHeat: 20,
    pins: [
      pin(0, 23, [71], "cw"),
      pin(1, 58, [6], "ccw"),
      pin(2, 84, [41], "cw"),
      pin(3, 15, [90], "ccw")
    ]
  }),
  makeSafe({
    id: 4,
    key: "campaign:4",
    name: "Hotel Safe",
    brief: "Two false gates on the later wheels. Tolerance tightens. Reverse on every pin.",
    tolerance: 1.5,
    patrolSeconds: 74,
    falseHeat: 22,
    pins: [
      pin(0, 31, [8], "cw"),
      pin(1, 66, [47, 92], "ccw"),
      pin(2, 4, [19, 80], "cw"),
      pin(3, 49, [27], "ccw")
    ]
  }),
  makeSafe({
    id: 5,
    key: "campaign:5",
    name: "Counting Room",
    brief: "Five wheels. The patrol is shorter, and a false set spikes the alarm heat.",
    tolerance: 1.3,
    patrolSeconds: 68,
    falseHeat: 24,
    pins: [
      pin(0, 12, [55, 88], "cw"),
      pin(1, 70, [33], "ccw"),
      pin(2, 46, [21, 91], "cw"),
      pin(3, 3, [62, 81], "ccw"),
      pin(4, 85, [39], "cw")
    ]
  }),
  makeSafe({
    id: 6,
    key: "campaign:6",
    name: "Bank Vault",
    brief: "Six-wheel false-gate vault. Read the phosphor harmonics, ignore the dull clinks, beat the patrol.",
    tolerance: 1.15,
    patrolSeconds: 64,
    falseHeat: 26,
    pins: [
      pin(0, 27, [6, 73], "cw"),
      pin(1, 81, [44, 15], "ccw"),
      pin(2, 50, [96, 34], "cw"),
      pin(3, 14, [68, 39], "ccw"),
      pin(4, 63, [2, 88], "cw"),
      pin(5, 95, [47, 22], "ccw")
    ]
  })
];

function separated(candidate, taken, minGap) {
  return taken.every((g) => circDist(candidate, g) >= minGap);
}

function generatePins(rng, wheels, falseCount, tolerance) {
  const pins = [];
  const minGap = Math.max(8, tolerance * 4 + 4);
  for (let i = 0; i < wheels; i++) {
    const taken = [];
    let trueGate = Math.floor(rng() * DIAL_UNITS);
    taken.push(trueGate);
    const falseGates = [];
    let guard = 0;
    while (falseGates.length < falseCount && guard < 80) {
      guard++;
      const g = Math.floor(rng() * DIAL_UNITS);
      if (separated(g, taken, minGap)) {
        falseGates.push(g);
        taken.push(g);
      }
    }
    pins.push(pin(i, trueGate, falseGates, i % 2 === 0 ? "cw" : "ccw"));
  }
  return pins;
}

export function getCampaignSafe(id) {
  const n = Math.floor(Number(id) || 1);
  return CAMPAIGN.find((s) => s.id === n) || null;
}

export function getDailySafe(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const rng = mulberry32(hashString("vaultcracker-daily::" + date));
  const wheels = 4 + (hashString(date) % 2); // 4 or 5
  const falseCount = wheels >= 5 ? 2 : 1;
  const tolerance = wheels >= 5 ? 1.35 : 1.55;
  return makeSafe({
    id: "daily",
    key: "daily:" + date,
    name: "Daily Safe",
    brief: "UTC-seeded " + date + ". Same gates for every cracker today.",
    tolerance,
    patrolSeconds: wheels >= 5 ? 72 : 78,
    falseHeat: 22,
    pins: generatePins(rng, wheels, falseCount, tolerance),
    date
  });
}

export function getEndlessSafe(round = 1, seed = "heist") {
  const r = Math.max(1, Math.min(40, Math.floor(Number(round) || 1)));
  const cleanSeed = String(seed || "heist").slice(0, 40);
  const rng = mulberry32(hashString("vaultcracker-endless::" + cleanSeed + "::" + r));
  const wheels = Math.min(6, 3 + Math.floor((r - 1) / 2));
  const falseCount = r < 2 ? 0 : r < 5 ? 1 : 2;
  const tolerance = Math.max(1.05, 2.3 - r * 0.08);
  const patrolSeconds = Math.max(48, 92 - r * 3);
  return makeSafe({
    id: "endless-" + r,
    key: "endless:" + r,
    name: "Endless Heist " + String(r).padStart(2, "0"),
    brief: wheels + " wheels · " + falseCount + " false gate" + (falseCount === 1 ? "" : "s") + " per wheel.",
    tolerance,
    patrolSeconds,
    falseHeat: Math.min(30, 16 + r),
    pins: generatePins(rng, wheels, falseCount, tolerance),
    round: r,
    seed: cleanSeed
  });
}

export function verifiedSolution(safe) {
  return safe.pins.map((p) => ({
    pin: p.index,
    dial: p.trueGate,
    direction: p.direction
  }));
}

export function acousticSample(safe, pinIndex, dial) {
  const pinState = safe.pins[Math.max(0, Math.min(safe.pins.length - 1, pinIndex))] || safe.pins[0];
  const dTrue = circDist(dial, pinState.trueGate);
  let dFalse = 99;
  for (const g of pinState.falseGates) dFalse = Math.min(dFalse, circDist(dial, g));
  const trueProx = Math.max(0, 1 - dTrue / 9);
  const falseProx = pinState.falseGates.length ? Math.max(0, 1 - dFalse / 6.5) : 0;
  let contact = "none";
  if (dTrue <= safe.tolerance) contact = "true";
  else if (pinState.falseGates.length && dFalse <= safe.tolerance) contact = "false";
  else if (trueProx > 0.35 && trueProx >= falseProx) contact = "near-true";
  else if (falseProx > 0.4) contact = "near-false";
  return {
    dTrue,
    dFalse,
    trueProx: Number(trueProx.toFixed(4)),
    falseProx: Number(falseProx.toFixed(4)),
    contact,
    direction: pinState.direction
  };
}

export function judgeSet(safe, pinIndex, dial, direction) {
  const idx = Math.floor(Number(pinIndex));
  const pinState = safe.pins[idx];
  if (!pinState) {
    return { kind: "invalid", heat: 0, advanced: false, message: "No such tumbler" };
  }
  const dir = direction === "ccw" ? "ccw" : direction === "cw" ? "cw" : "";
  const reading = normDial(dial);
  const dTrue = circDist(reading, pinState.trueGate);
  let dFalse = 99;
  let falseGate = null;
  for (const g of pinState.falseGates) {
    const d = circDist(reading, g);
    if (d < dFalse) {
      dFalse = d;
      falseGate = g;
    }
  }
  if (dTrue <= safe.tolerance) {
    if (dir !== pinState.direction) {
      return {
        kind: "wrong-way",
        heat: safe.wrongWayHeat,
        advanced: false,
        dial: reading,
        message: "True gate, wrong rotation. Reverse the dial and set again."
      };
    }
    return {
      kind: "true",
      heat: 0,
      advanced: true,
      dial: reading,
      message: "Tumbler seated on the true gate."
    };
  }
  if (pinState.falseGates.length && dFalse <= safe.tolerance) {
    return {
      kind: "false",
      heat: safe.falseHeat,
      advanced: false,
      dial: reading,
      falseGate,
      message: "False gate. Dull clink — alarm heat rising."
    };
  }
  return {
    kind: "miss",
    heat: safe.missHeat,
    advanced: false,
    dial: reading,
    message: "No gate under the fence. Keep listening."
  };
}

export function replayAttempts(safe, attempts) {
  const log = [];
  let pinIndex = 0;
  let heat = 0;
  let falseCount = 0;
  let missCount = 0;
  const list = Array.isArray(attempts) ? attempts.slice(0, 80) : [];
  for (const raw of list) {
    if (pinIndex >= safe.pins.length) break;
    if (heat >= 100) break;
    const dial = raw && typeof raw === "object" ? raw.dial : raw;
    const direction = raw && typeof raw === "object" ? raw.direction : "cw";
    const judged = judgeSet(safe, pinIndex, dial, direction);
    heat = Math.min(100, heat + judged.heat);
    if (judged.kind === "false") falseCount++;
    if (judged.kind === "miss" || judged.kind === "wrong-way") missCount++;
    if (judged.advanced) pinIndex++;
    log.push({ pin: judged.advanced ? pinIndex - 1 : pinIndex, kind: judged.kind, heat, dial: normDial(dial) });
  }
  const solved = pinIndex >= safe.pins.length && heat < 100;
  const tripped = heat >= 100;
  return { solved, tripped, pinIndex, heat, falseCount, missCount, log, wheels: safe.pins.length };
}

export function scoreCrack(safe, replay, timeMs) {
  const limitMs = safe.patrolSeconds * 1000;
  const used = Math.max(0, Math.round(Number(timeMs) || 0));
  const timeLeft = Math.max(0, limitMs - used);
  const timeRatio = limitMs > 0 ? timeLeft / limitMs : 0;
  const score = Math.max(
    0,
    Math.round(
      safe.pins.length * 420 +
        timeLeft / 80 +
        Math.max(0, 100 - replay.heat) * 5 -
        replay.falseCount * 90 -
        replay.missCount * 20
    )
  );
  let stars = 1;
  if (replay.falseCount === 0 && replay.heat < 25 && timeRatio >= 0.28) stars = 3;
  else if (replay.heat < 65 && replay.falseCount <= 1) stars = 2;
  if (!replay.solved) stars = 0;
  return {
    score: replay.solved ? score : 0,
    stars,
    timeLeftMs: Math.round(timeLeft),
    timeRatio: Number(timeRatio.toFixed(3)),
    heat: replay.heat,
    falseCount: replay.falseCount
  };
}

export function buildDailyShareCard(dateStr, replay, scoring) {
  const stars = "★".repeat(scoring.stars) + "☆".repeat(Math.max(0, 3 - scoring.stars));
  const marks = (replay.log || []).map((e) => (e.kind === "true" ? "▮" : e.kind === "false" ? "▯" : "·")).join("");
  return [
    "VaultCracker DAILY " + dateStr,
    stars + " | SCORE " + scoring.score + " | HEAT " + replay.heat,
    marks || "▮",
    "▮ true gate   ▯ false gate"
  ].join("\n");
}

export function publicSafe(safe) {
  return JSON.parse(JSON.stringify(safe));
}
