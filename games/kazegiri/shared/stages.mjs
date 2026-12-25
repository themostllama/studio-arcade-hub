/**
 * KazeGiri (Blade Slip) — Multi-opponent wave lineups, sequential volleys & Daily Dojo
 */

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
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

export function getUtcDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailySeedTag(date = new Date()) {
  return `DAILY-KAZEGIRI-${getUtcDateKey(date)}`;
}

export const ARCHETYPES = {
  "ronin-revolver": {
    id: "ronin-revolver",
    name: "Ronin Revolver",
    cutName: "IAI DRAW-CUT",
    cutKanji: "居合斬",
    slashStyle: "horizontal-iai",
    lane: "center",
    safeStances: ["left", "right"],
    requiresParry: false,
    hint: "Lean LEFT or RIGHT, then SLASH on the golden ring"
  },
  "high-line-rifleman": {
    id: "high-line-rifleman",
    name: "High-Line Rifleman",
    cutName: "BAMBOO UPPERCUT",
    cutKanji: "竹割昇",
    slashStyle: "rising-uppercut",
    lane: "high",
    safeStances: ["duck"],
    requiresParry: false,
    hint: "DUCK the high burst, then SLASH on the golden ring"
  },
  "twin-flintlock": {
    id: "twin-flintlock",
    name: "Twin-Flintlock Duelist",
    cutName: "CRIMSON X-SLASH",
    cutKanji: "紅十字",
    slashStyle: "crimson-x",
    lane: "left",
    safeStances: ["right"],
    requiresParry: false,
    hint: "Slip to the opposite side, then SLASH on the golden ring"
  },
  "heavy-cannon": {
    id: "heavy-cannon",
    name: "Heavy Cannon Gunner",
    cutName: "BULLET-SPLIT DEFLECT",
    cutKanji: "弾両断",
    slashStyle: "bullet-split",
    lane: "parry",
    safeStances: ["center"],
    requiresParry: true,
    hint: "CENTER + SLASH inside the golden parry ring to split the slug"
  },
  "tri-shot-sniper": {
    id: "tri-shot-sniper",
    name: "Tri-Shot Sniper",
    cutName: "ECLIPSE WHIRLWIND",
    cutKanji: "月蝕旋",
    slashStyle: "eclipse-whirlwind",
    lane: "right",
    safeStances: ["left"],
    requiresParry: false,
    hint: "Slip the sniper lane, then SLASH on the golden ring"
  },
  "shogunate-captain": {
    id: "shogunate-captain",
    name: "Shogunate Captain",
    cutName: "MOONLIGHT SEVER",
    cutKanji: "月光断",
    slashStyle: "moonlight-sever",
    lane: "center",
    safeStances: ["left", "right"],
    requiresParry: false,
    hint: "Ignore silver feints — slip the crimson shot, then SLASH"
  }
};

export const STAGE_ARCHETYPES = Object.values(ARCHETYPES);

const WAVE_LINEUPS = {
  1: {
    name: "Lone Ronin",
    subtitle: "Wave 1 · Single Gunman",
    ids: ["ronin-revolver"]
  },
  2: {
    name: "Twin Duelists",
    subtitle: "Wave 2 · Two Gunmen",
    ids: ["high-line-rifleman", "twin-flintlock"]
  },
  3: {
    name: "Three-Man Firing Squad",
    subtitle: "Wave 3 · Sequential Volley",
    ids: ["ronin-revolver", "high-line-rifleman", "twin-flintlock"]
  },
  4: {
    name: "Four-Man Crossfire Ambush",
    subtitle: "Wave 4 · Crossfire + Cannon",
    ids: ["twin-flintlock", "heavy-cannon", "high-line-rifleman", "tri-shot-sniper"]
  }
};

const ELITE_POOL = [
  "ronin-revolver",
  "high-line-rifleman",
  "twin-flintlock",
  "heavy-cannon",
  "tri-shot-sniper",
  "shogunate-captain"
];

export function opponentCountForWave(waveNumber) {
  const n = Math.max(1, Math.floor(waveNumber));
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return n >= 8 ? 5 : 4;
}

/** Bullet flight time. Tightens within a volley (shotIndex) and across volleys/waves. */
export function flightDurationMs(waveNumber, volleyIndex, shotIndex) {
  const wave = Math.max(1, waveNumber);
  const volley = Math.max(0, volleyIndex);
  const shot = Math.max(0, shotIndex);
  const ms = 1280 - (wave - 1) * 62 - volley * 58 - shot * 52;
  return Math.max(500, Math.round(ms));
}

/** Gap between sequential shots. Tightens within a volley and across volleys/waves. */
export function gapDurationMs(waveNumber, volleyIndex, shotIndex) {
  const wave = Math.max(1, waveNumber);
  const volley = Math.max(0, volleyIndex);
  const shot = Math.max(0, shotIndex);
  const ms = 560 - (wave - 1) * 28 - volley * 26 - shot * 34;
  return Math.max(140, Math.round(ms));
}

/** Collapsing golden katana strike window after a successful dodge. */
export function strikeWindowMs(waveNumber, volleyIndex) {
  const wave = Math.max(1, waveNumber);
  const volley = Math.max(0, volleyIndex);
  const ms = 1180 - (wave - 1) * 42 - volley * 36;
  return Math.max(640, Math.round(ms));
}

function makeOpponent(archId, slot, rng) {
  const arch = ARCHETYPES[archId];
  let lane = arch.lane;
  let safe = arch.safeStances.slice();
  if (archId === "twin-flintlock" || archId === "tri-shot-sniper") {
    const leftShot = rng() < 0.5;
    lane = leftShot ? "left" : "right";
    safe = leftShot ? ["right"] : ["left"];
  }
  if (archId === "shogunate-captain" && rng() < 0.45) {
    lane = "high";
    safe = ["duck"];
  }
  return {
    id: `opp-${slot}-${archId}`,
    slot,
    archetypeId: arch.id,
    name: arch.name,
    cutName: arch.cutName,
    cutKanji: arch.cutKanji,
    slashStyle: arch.slashStyle,
    hint: arch.hint,
    lane,
    safeStances: safe,
    requiresParry: arch.requiresParry,
    usesFeint: archId === "shogunate-captain",
    alive: true,
    defeatedBy: null
  };
}

export function generateWave(waveNumber, rng) {
  const num = Math.max(1, Math.floor(waveNumber));
  const loop = Math.floor((num - 1) / 5) + 1;
  let ids;
  let name;
  let subtitle;

  if (num <= 4) {
    const spec = WAVE_LINEUPS[num];
    ids = spec.ids.slice();
    name = spec.name;
    subtitle = spec.subtitle;
  } else {
    const count = opponentCountForWave(num);
    ids = [];
    // Guarantee a captain and often a cannon in elite squads
    ids.push("shogunate-captain");
    if (count >= 4) ids.push("heavy-cannon");
    while (ids.length < count) {
      ids.push(ELITE_POOL[Math.floor(rng() * ELITE_POOL.length)]);
    }
    // Shuffle deterministically
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    name = `Shogunate Elite Squad`;
    subtitle = `Wave ${num} · ${count}-Gunman Gauntlet`;
  }

  const opponents = ids.map((id, slot) => makeOpponent(id, slot, rng));
  const lead = opponents[0];

  return {
    stageNumber: num,
    waveNumber: num,
    waveLoop: loop,
    name,
    subtitle,
    archetypeId: lead.archetypeId,
    cutName: lead.cutName,
    cutKanji: lead.cutKanji,
    slashStyle: lead.slashStyle,
    hint: "Dodge each shot, then nail the golden katana timing ring",
    opponents,
    opponentCount: opponents.length
  };
}

/** Back-compat alias used by older callers. */
export function generateEncounter(stageNumber, rng) {
  return generateWave(stageNumber, rng);
}

export function beatDurationMs(bpm) {
  const b = Math.max(40, Number(bpm) || 108);
  return 60000 / b;
}

/** Beats between quantized hits: wave 1 = 4 (downbeat), 2 = 2, 3 = 1, 4+ = 0.5 */
export function subdivisionBeatsForWave(waveNumber) {
  const n = Math.max(1, Math.floor(waveNumber));
  if (n <= 1) return 4;
  if (n === 2) return 2;
  if (n === 3) return 1;
  return 0.5;
}

export function subdivisionLabelForWave(waveNumber) {
  const n = Math.max(1, Math.floor(waveNumber));
  if (n <= 1) return "1/1 DOWNBEAT";
  if (n === 2) return "1/2 HALF";
  if (n === 3) return "1/4 QUARTER";
  return "1/8 EIGHTH";
}

export function subdivisionIntervalMs(waveNumber, bpm) {
  return subdivisionBeatsForWave(waveNumber) * beatDurationMs(bpm);
}

export const PERFECT_BEAT_WINDOW_MS = 70;
export const GOOD_BEAT_WINDOW_MS = 180;

/**
 * Judge a slash against the quantized convergence beat.
 * offsetMs = slashTime - targetBeatTime. Negative = early.
 */
export function judgeBeatOffset(offsetMs) {
  const off = Number(offsetMs) || 0;
  const abs = Math.abs(off);
  if (abs <= PERFECT_BEAT_WINDOW_MS) {
    return { grade: "PERFECT", label: "ON BEAT · PERFECT", timing: "on-beat" };
  }
  if (abs <= GOOD_BEAT_WINDOW_MS) {
    return {
      grade: "GOOD",
      label: off < 0 ? "EARLY · GOOD" : "LATE · GOOD",
      timing: off < 0 ? "early" : "late"
    };
  }
  return { grade: "MISS", label: "OFF BEAT", timing: "off-beat" };
}
