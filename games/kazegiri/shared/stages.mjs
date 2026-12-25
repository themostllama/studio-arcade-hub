/**
 * KazeGiri (Blade Slip) — Gunman Archetypes, Counter-Cut Styles & Seeded Daily Dojo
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

/**
 * 6 Distinct Core Gunman Archetypes + Shogunate Gauntlet Variants.
 * Each has its own silhouette, bullet pattern, safe stances, and unique katana counter-cut style.
 */
export const STAGE_ARCHETYPES = [
  {
    id: "ronin-revolver",
    stageNum: 1,
    name: "Ronin Revolver",
    subtitle: "Lone Crossroads Gunslinger",
    cutName: "IAI DRAW-CUT",
    cutKanji: "居合斬",
    slashStyle: "horizontal-iai",
    accentColor: "#c92a2a",
    hint: "Lean LEFT or RIGHT to slip the center shot",
    baseSpeedMs: 1180,
    buildPattern(rng, speedScale) {
      return [
        {
          lane: "center",
          safeStances: ["left", "right"],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(1180 * speedScale),
          label: "CENTER SHOT"
        }
      ];
    }
  },
  {
    id: "high-line-rifleman",
    stageNum: 2,
    name: "High-Line Rifleman",
    subtitle: "Bamboo Ridge Marksman",
    cutName: "BAMBOO UPPERCUT",
    cutKanji: "竹割昇",
    slashStyle: "rising-uppercut",
    accentColor: "#b83227",
    hint: "DUCK LOW beneath the head-level rifle burst",
    baseSpeedMs: 1120,
    buildPattern(rng, speedScale) {
      return [
        {
          lane: "high",
          safeStances: ["duck"],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(1120 * speedScale),
          label: "HIGH BURST"
        }
      ];
    }
  },
  {
    id: "twin-flintlock",
    stageNum: 3,
    name: "Twin-Flintlock Duelist",
    subtitle: "Dual-Barrel Crossfire",
    cutName: "CRIMSON X-SLASH",
    cutKanji: "紅十字",
    slashStyle: "crimson-x",
    accentColor: "#d93829",
    hint: "Weave LEFT ↔ RIGHT across staggered twin shots",
    baseSpeedMs: 1020,
    buildPattern(rng, speedScale) {
      const firstLeft = rng() < 0.5;
      const firstLane = firstLeft ? "left" : "right";
      const secondLane = firstLeft ? "right" : "left";
      return [
        {
          lane: firstLane,
          safeStances: [secondLane],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(1040 * speedScale),
          label: firstLeft ? "LEFT BARREL" : "RIGHT BARREL"
        },
        {
          lane: secondLane,
          safeStances: [firstLane],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(980 * speedScale),
          label: firstLeft ? "RIGHT BARREL" : "LEFT BARREL"
        }
      ];
    }
  },
  {
    id: "heavy-cannon",
    stageNum: 4,
    name: "Heavy Cannon Gunner",
    subtitle: "Armored Siege Barrel",
    cutName: "BULLET-SPLIT DEFLECT",
    cutKanji: "弾両断",
    slashStyle: "bullet-split",
    accentColor: "#d49b27",
    hint: "Hold CENTER + TAP PARRY / SPACE inside the golden ring!",
    baseSpeedMs: 1220,
    buildPattern(rng, speedScale) {
      return [
        {
          lane: "parry",
          safeStances: ["center"],
          requiresParry: true,
          isFeint: false,
          durationMs: Math.round(1220 * speedScale),
          label: "CANNON SLUG — PARRY!"
        }
      ];
    }
  },
  {
    id: "tri-shot-sniper",
    stageNum: 5,
    name: "Tri-Shot Sniper Ambush",
    subtitle: "Three-Beat Rooftop Volley",
    cutName: "ECLIPSE WHIRLWIND",
    cutKanji: "月蝕旋",
    slashStyle: "eclipse-whirlwind",
    accentColor: "#c92a2a",
    hint: "Slip the 3-beat rhythm: Side → Duck → Opposite Side",
    baseSpeedMs: 960,
    buildPattern(rng, speedScale) {
      const mirror = rng() < 0.5;
      const sideA = mirror ? "right" : "left";
      const sideB = mirror ? "left" : "right";
      return [
        {
          lane: sideA,
          safeStances: [sideB],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(980 * speedScale),
          label: sideA === "left" ? "VOLLEY I (LEFT)" : "VOLLEY I (RIGHT)"
        },
        {
          lane: "high",
          safeStances: ["duck"],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(940 * speedScale),
          label: "VOLLEY II (HIGH)"
        },
        {
          lane: sideB,
          safeStances: [sideA],
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(920 * speedScale),
          label: sideB === "left" ? "VOLLEY III (LEFT)" : "VOLLEY III (RIGHT)"
        }
      ];
    }
  },
  {
    id: "shogunate-captain",
    stageNum: 6,
    name: "Shogunate Crimson Captain",
    subtitle: "Feint Glint & Blade-Break Duel",
    cutName: "MOONLIGHT SEVER",
    cutKanji: "月光断",
    slashStyle: "moonlight-sever",
    accentColor: "#e03131",
    hint: "Ignore the silver FEINT glint — slip the crimson shot, then PARRY!",
    baseSpeedMs: 920,
    buildPattern(rng, speedScale) {
      const shotLane = rng() < 0.5 ? "high" : "center";
      const safe = shotLane === "high" ? ["duck"] : ["left", "right"];
      return [
        {
          lane: "center",
          safeStances: ["center", "left", "right", "duck"],
          requiresParry: false,
          isFeint: true,
          durationMs: Math.round(760 * speedScale),
          label: "SILVER FEINT GLINT"
        },
        {
          lane: shotLane,
          safeStances: safe,
          requiresParry: false,
          isFeint: false,
          durationMs: Math.round(920 * speedScale),
          label: shotLane === "high" ? "TRUE HIGH SHOT" : "TRUE CENTER SHOT"
        },
        {
          lane: "parry",
          safeStances: ["center"],
          requiresParry: true,
          isFeint: false,
          durationMs: Math.round(1080 * speedScale),
          label: "FINISHER — SPLIT IT!"
        }
      ];
    }
  }
];

export const GAUNTLET_BONUS_CUTS = [
  { cutName: "THUNDER STEP-CUT", cutKanji: "雷閃斬", slashStyle: "thunder-step" },
  { cutName: "BLOSSOM TEMPEST", cutKanji: "桜嵐斬", slashStyle: "blossom-tempest" },
  { cutName: "CRIMSON X-SLASH", cutKanji: "紅十字", slashStyle: "crimson-x" },
  { cutName: "ECLIPSE WHIRLWIND", cutKanji: "月蝕旋", slashStyle: "eclipse-whirlwind" }
];

/**
 * Generates the encounter for 1-based stageNumber (1..Infinity).
 * Stages 1..6 walk through all 6 distinct archetypes in order.
 * Stage 7+ enters the Endless Shogunate Gauntlet with faster bullets, mixed feints, and escalating cuts.
 */
export function generateEncounter(stageNumber, rng) {
  const num = Math.max(1, Math.floor(stageNumber));
  const loop = Math.floor((num - 1) / STAGE_ARCHETYPES.length);
  const idx = (num - 1) % STAGE_ARCHETYPES.length;

  // Escalating speed: smoothly tightens down to 0.62x base duration
  const speedScale = Math.max(0.62, 1 - (num - 1) * 0.038);

  if (num <= STAGE_ARCHETYPES.length) {
    const arch = STAGE_ARCHETYPES[idx];
    return {
      stageNumber: num,
      waveLoop: 1,
      archetypeId: arch.id,
      name: arch.name,
      subtitle: arch.subtitle,
      cutName: arch.cutName,
      cutKanji: arch.cutKanji,
      slashStyle: arch.slashStyle,
      accentColor: arch.accentColor,
      hint: arch.hint,
      beats: arch.buildPattern(rng, speedScale)
    };
  }

  // Stage 7+: Endless Shogunate Gauntlet — remix archetypes + add silver feints & varied counter-cuts
  const pickIdx = Math.floor(rng() * STAGE_ARCHETYPES.length);
  const arch = STAGE_ARCHETYPES[pickIdx];
  const bonusCut = GAUNTLET_BONUS_CUTS[(num - 7) % GAUNTLET_BONUS_CUTS.length];
  const beats = arch.buildPattern(rng, speedScale);

  // Inject an extra silver feint glint on 50% of gauntlet encounters if not already present
  if (!beats.some((b) => b.isFeint) && rng() < 0.55) {
    beats.unshift({
      lane: "center",
      safeStances: ["center", "left", "right", "duck"],
      requiresParry: false,
      isFeint: true,
      durationMs: Math.round(700 * speedScale),
      label: "FEINT GLINT"
    });
  }

  return {
    stageNumber: num,
    waveLoop: loop + 1,
    archetypeId: arch.id,
    name: `${arch.name} Mk.${loop + 1}`,
    subtitle: `Shogunate Gauntlet · Wave ${loop + 1}`,
    cutName: arch.id === "heavy-cannon" ? arch.cutName : bonusCut.cutName,
    cutKanji: arch.id === "heavy-cannon" ? arch.cutKanji : bonusCut.cutKanji,
    slashStyle: arch.id === "heavy-cannon" ? arch.slashStyle : bonusCut.slashStyle,
    accentColor: arch.accentColor,
    hint: arch.hint,
    beats
  };
}
