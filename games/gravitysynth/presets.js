// GravitySynth V2 — 5 Verified 3-Star Campaign Levels, Deterministic Daily Beat Generator & 3 Sandbox Presets
// Shared between client UI, SQLite seeding, and Node physics solvability tests.

export const KIT_LABELS = {
  "drop-d-rock": "Drop-D Rock",
  "lofi-chill": "Lo-Fi Chill",
  "arcade-chiptune": "Arcade Chiptune"
};

export const GAME_LEVELS = [
  {
    id: "level-1",
    number: 1,
    name: "First Groove",
    subtitle: "Drag 1 angled ramp below Gate 1 to bounce marbles across into Gate 2.",
    kit: "drop-d-rock",
    bpm: 112,
    budget: 3,
    parPieces: 1,
    star2Score: 650,
    star3Score: 950,
    hint: { kind: "ramp", x1: 150, y1: 275, x2: 335, y2: 335 },
    hints: [{ kind: "ramp", x1: 150, y1: 275, x2: 335, y2: 335 }],
    emitters: [{ x: 210, y: 42, vx: 0, vy: 10, phase: 0, color: "#38bdf8" }],
    ramps: [
      { x1: 520, y1: 350, x2: 710, y2: 430, restitution: 0.88, noteIndex: 3, color: "#22d3ee", locked: true }
    ],
    pads: [
      { x: 740, y: 460, r: 22, impulse: 420, drumType: "kick", color: "#f59e0b", locked: true }
    ],
    splitters: [],
    gates: [
      { order: 1, x: 210, y: 205, r: 28, noteIndex: 5 },
      { order: 2, x: 480, y: 215, r: 28, noteIndex: 8 }
    ]
  },
  {
    id: "level-2",
    number: 2,
    name: "Kickback Bounce",
    subtitle: "Drop a bouncy Drum Pad under Gate 1 to kick marbles across Gate 2 into Gate 3!",
    kit: "drop-d-rock",
    bpm: 118,
    budget: 4,
    parPieces: 1,
    star2Score: 950,
    star3Score: 1400,
    hint: { kind: "pad", x: 202, y: 345, r: 24, drumType: "kick" },
    hints: [{ kind: "pad", x: 202, y: 345, r: 24, drumType: "kick" }],
    emitters: [{ x: 220, y: 40, vx: 0, vy: 15, phase: 0, color: "#38bdf8" }],
    ramps: [
      { x1: 470, y1: 345, x2: 675, y2: 395, restitution: 0.9, noteIndex: 4, color: "#22d3ee", locked: true }
    ],
    pads: [],
    splitters: [],
    gates: [
      { order: 1, x: 220, y: 195, r: 28, noteIndex: 2 },
      { order: 2, x: 420, y: 185, r: 28, noteIndex: 6 },
      { order: 3, x: 695, y: 315, r: 28, noteIndex: 9 }
    ]
  },
  {
    id: "level-3",
    number: 3,
    name: "Split Harmony",
    subtitle: "Place a Magenta Splitter below Gate 1 to fork the groove into Gates 2 & 3!",
    kit: "lofi-chill",
    bpm: 104,
    budget: 4,
    parPieces: 1,
    star2Score: 1050,
    star3Score: 1500,
    hint: { kind: "splitter", x: 450, y: 265, r: 21 },
    hints: [{ kind: "splitter", x: 450, y: 265, r: 21 }],
    emitters: [{ x: 450, y: 40, vx: 0, vy: 15, phase: 0, color: "#a78bfa" }],
    ramps: [
      { x1: 120, y1: 410, x2: 295, y2: 475, restitution: 0.86, noteIndex: 5, color: "#38bdf8", locked: true },
      { x1: 780, y1: 410, x2: 605, y2: 475, restitution: 0.86, noteIndex: 8, color: "#38bdf8", locked: true }
    ],
    pads: [],
    splitters: [],
    gates: [
      { order: 1, x: 450, y: 175, r: 28, noteIndex: 4 },
      { order: 2, x: 300, y: 290, r: 28, noteIndex: 7 },
      { order: 3, x: 650, y: 255, r: 28, noteIndex: 10 }
    ]
  },
  {
    id: "level-4",
    number: 4,
    name: "Pinball Cascade",
    subtitle: "High-tempo 8-bit gauntlet! Chain 2 ramps to weave through all 4 glowing gates.",
    kit: "arcade-chiptune",
    bpm: 132,
    budget: 5,
    parPieces: 2,
    star2Score: 1350,
    star3Score: 1950,
    hint: { kind: "ramp", x1: 120, y1: 235, x2: 310, y2: 290 },
    hints: [
      { kind: "ramp", x1: 120, y1: 235, x2: 310, y2: 290 },
      { kind: "ramp", x1: 300, y1: 415, x2: 495, y2: 470 }
    ],
    emitters: [{ x: 185, y: 38, vx: 0, vy: 10, phase: 0, color: "#22d3ee" }],
    ramps: [
      { x1: 680, y1: 235, x2: 520, y2: 335, restitution: 0.86, noteIndex: 9, color: "#22d3ee", locked: true }
    ],
    pads: [
      { x: 760, y: 455, r: 22, impulse: 440, drumType: "snare", color: "#fb7185", locked: true }
    ],
    splitters: [],
    gates: [
      { order: 1, x: 185, y: 165, r: 27, noteIndex: 2 },
      { order: 2, x: 420, y: 185, r: 27, noteIndex: 5 },
      { order: 3, x: 410, y: 345, r: 27, noteIndex: 8 },
      { order: 4, x: 615, y: 415, r: 27, noteIndex: 11 }
    ]
  },
  {
    id: "level-5",
    number: 5,
    name: "The Breakdown",
    subtitle: "Dual emitters, 5 gates, Drop-D rock finale! Place twin lower ramps to catch Gates 4 & 5.",
    kit: "drop-d-rock",
    bpm: 124,
    budget: 6,
    parPieces: 2,
    star2Score: 1900,
    star3Score: 2600,
    hint: { kind: "ramp", x1: 375, y1: 325, x2: 225, y2: 395 },
    hints: [
      { kind: "ramp", x1: 375, y1: 325, x2: 225, y2: 395 },
      { kind: "ramp", x1: 525, y1: 325, x2: 675, y2: 395 }
    ],
    emitters: [
      { x: 240, y: 38, vx: 30, vy: 10, phase: 0, color: "#38bdf8" },
      { x: 660, y: 38, vx: -30, vy: 10, phase: 0.5, color: "#f472b6" }
    ],
    ramps: [
      { x1: 170, y1: 165, x2: 365, y2: 235, restitution: 0.88, noteIndex: 5, color: "#22d3ee", locked: true },
      { x1: 730, y1: 165, x2: 535, y2: 235, restitution: 0.88, noteIndex: 7, color: "#22d3ee", locked: true }
    ],
    pads: [
      { x: 450, y: 495, r: 22, impulse: 460, drumType: "kick", color: "#f59e0b", locked: true }
    ],
    splitters: [],
    gates: [
      { order: 1, x: 256, y: 145, r: 27, noteIndex: 0 },
      { order: 2, x: 644, y: 145, r: 27, noteIndex: 3 },
      { order: 3, x: 450, y: 175, r: 27, noteIndex: 5 },
      { order: 4, x: 215, y: 360, r: 27, noteIndex: 7 },
      { order: 5, x: 695, y: 360, r: 27, noteIndex: 10 }
    ]
  }
];

// Deterministic PRNG (Mulberry32) for Daily Beat Puzzles
function hashDateSeed(dateStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < dateStr.length; i++) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DAILY_ADJECTIVES = ["Neon", "Velvet", "Solar", "Midnight", "Electric", "Chrome", "Cobalt", "Pulse", "Analog", "Cosmic"];
const DAILY_NOUNS = ["Bounce", "Riff", "Groove", "Cascade", "Prism", "Breakdown", "Pocket", "Chime", "Sync", "Drop"];
const DAILY_KITS = ["drop-d-rock", "lofi-chill", "arcade-chiptune"];

function shiftLevelLayout(base, dx, dy) {
  const shiftPt = (p) => ({ ...p, x: Math.round(p.x + dx), y: Math.round(p.y + dy) });
  const shiftRamp = (r) => ({
    ...r,
    x1: Math.round(r.x1 + dx),
    y1: Math.round(r.y1 + dy),
    x2: Math.round(r.x2 + dx),
    y2: Math.round(r.y2 + dy)
  });
  const shiftHint = (h) => (h.kind === "ramp" ? shiftRamp(h) : shiftPt(h));
  const hints = base.hints.map(shiftHint);
  return {
    ...base,
    emitters: base.emitters.map(shiftPt),
    ramps: base.ramps.map(shiftRamp),
    pads: base.pads.map(shiftPt),
    splitters: base.splitters.map(shiftPt),
    gates: base.gates.map(shiftPt),
    hints,
    hint: hints[0]
  };
}

/**
 * Generates a deterministic, verified 3-star solvable Daily Beat Puzzle for any YYYY-MM-DD date string.
 * Translating all coordinates rigidly preserves exact physics trajectories while giving every date a fresh
 * board position, sound kit, BPM, musical root, and daily title.
 */
export function getDailyPuzzle(dateStr = getDailyDateString()) {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getDailyDateString();
  const rand = mulberry32(hashDateSeed("gravitysynth-daily:" + cleanDate));

  // Pick from the 3 richest solvable archetypes: Kickback Bounce (L2), Split Harmony (L3), Breakdown (L5)
  const archetypeIndices = [1, 2, 4];
  const baseIdx = archetypeIndices[Math.floor(rand() * archetypeIndices.length)];
  const base = GAME_LEVELS[baseIdx];

  // Safe rigid translation bounds so emitters/ramps/gates stay well inside 900x560
  const maxDx = baseIdx === 1 ? 55 : baseIdx === 2 ? 45 : 35;
  const dx = Math.round((rand() * 2 - 1) * maxDx);
  const dy = Math.round(rand() * 22);

  const kit = DAILY_KITS[Math.floor(rand() * DAILY_KITS.length)];
  const bpm = Math.round(98 + rand() * 34); // 98..132 BPM
  const adj = DAILY_ADJECTIVES[Math.floor(rand() * DAILY_ADJECTIVES.length)];
  const noun = DAILY_NOUNS[Math.floor(rand() * DAILY_NOUNS.length)];

  const shifted = shiftLevelLayout(base, dx, dy);
  return {
    ...shifted,
    id: `daily-${cleanDate}`,
    dateStr: cleanDate,
    isDaily: true,
    name: `Daily Beat: ${adj} ${noun}`,
    subtitle: `Seed #${cleanDate} · ${KIT_LABELS[kit]} at ${bpm} BPM — solve in ${base.parPieces} par pc${base.parPieces === 1 ? "" : "s"} for 3★!`,
    kit,
    bpm
  };
}

/**
 * Generates a Wordle-style copyable score card for Daily Beat or Campaign clears.
 */
export function formatShareCard({
  isDaily = false,
  dateStr = null,
  levelName = "First Groove",
  stars = 3,
  score = 0,
  maxCombo = 1,
  piecesUsed = 1,
  budget = 3,
  parPieces = 1,
  kit = "drop-d-rock",
  bpm = 116,
  totalGates = 3
}) {
  const starRow = "⭐".repeat(Math.max(1, Math.min(3, stars))) + "☆".repeat(Math.max(0, 3 - stars));
  const gateRow = "🟢".repeat(Math.max(1, totalGates)) + (piecesUsed <= parPieces ? "⚡" : "🎵") + (maxCombo >= 4 ? "🔥" : "🥁");
  const header = isDaily && dateStr
    ? `GravitySynth Daily #${dateStr} 🎵`
    : `GravitySynth — ${levelName} 🎵`;
  const kitName = KIT_LABELS[kit] || kit;
  return [
    header,
    `${starRow}  ${Number(score).toLocaleString()} pts  |  x${Math.max(1, maxCombo)} Combo`,
    `${kitName} · ${bpm} BPM · ${piecesUsed}/${budget} pcs (Par ${parPieces})`,
    gateRow
  ].join("\n");
}

export const SANDBOX_PRESETS = [
  {
    id: "preset-drop-d-breakdown",
    name: "Drop-D Breakdown",
    description: "Dual-emitter heavy rock groove with cascading cyan ramps, kick/snare pads & a center splitter.",
    kit: "drop-d-rock",
    bpm: 118,
    emitters: [
      { x: 215, y: 38, vx: 22, vy: 8, phase: 0, color: "#38bdf8" },
      { x: 685, y: 38, vx: -22, vy: 8, phase: 0.5, color: "#f472b6" }
    ],
    ramps: [
      { x1: 120, y1: 160, x2: 335, y2: 230, restitution: 0.9, noteIndex: 5, color: "#22d3ee" },
      { x1: 780, y1: 160, x2: 565, y2: 230, restitution: 0.9, noteIndex: 7, color: "#22d3ee" },
      { x1: 110, y1: 375, x2: 350, y2: 455, restitution: 0.92, noteIndex: 2, color: "#38bdf8" },
      { x1: 790, y1: 375, x2: 550, y2: 455, restitution: 0.92, noteIndex: 4, color: "#38bdf8" },
      { x1: 370, y1: 505, x2: 530, y2: 505, restitution: 0.96, noteIndex: 0, color: "#a78bfa" }
    ],
    pads: [
      { x: 265, y: 325, r: 24, impulse: 470, drumType: "kick", color: "#f59e0b" },
      { x: 635, y: 325, r: 24, impulse: 470, drumType: "snare", color: "#fb7185" },
      { x: 450, y: 415, r: 22, impulse: 490, drumType: "kick", color: "#f59e0b" }
    ],
    splitters: [
      { x: 450, y: 245, r: 22, spread: 235, upBoost: 175, noteIndex: 9, color: "#e879f9" }
    ]
  },
  {
    id: "preset-pinball-funk",
    name: "Pinball Funk",
    description: "Syncopated 126 BPM chiptune bumper machine with twin splitters and energetic pinball loops.",
    kit: "arcade-chiptune",
    bpm: 126,
    emitters: [
      { x: 450, y: 36, vx: 0, vy: 12, phase: 0, color: "#22d3ee" }
    ],
    ramps: [
      { x1: 85, y1: 270, x2: 245, y2: 365, restitution: 0.94, noteIndex: 6, color: "#22d3ee" },
      { x1: 815, y1: 270, x2: 655, y2: 365, restitution: 0.94, noteIndex: 8, color: "#22d3ee" },
      { x1: 290, y1: 470, x2: 430, y2: 500, restitution: 0.92, noteIndex: 3, color: "#34d399" },
      { x1: 610, y1: 470, x2: 470, y2: 500, restitution: 0.92, noteIndex: 5, color: "#34d399" }
    ],
    pads: [
      { x: 255, y: 225, r: 25, impulse: 510, drumType: "snare", color: "#f59e0b" },
      { x: 645, y: 225, r: 25, impulse: 510, drumType: "hat", color: "#fb7185" },
      { x: 450, y: 350, r: 26, impulse: 520, drumType: "kick", color: "#f59e0b" }
    ],
    splitters: [
      { x: 450, y: 155, r: 21, spread: 240, upBoost: 150, noteIndex: 10, color: "#e879f9" },
      { x: 315, y: 390, r: 19, spread: 195, upBoost: 170, noteIndex: 7, color: "#e879f9" },
      { x: 585, y: 390, r: 19, spread: 195, upBoost: 170, noteIndex: 11, color: "#e879f9" }
    ]
  },
  {
    id: "preset-midnight-lofi",
    name: "Midnight Lo-Fi",
    description: "Warm 88 BPM Rhodes cascade with gentle wide ramps and mellow rimshot beats.",
    kit: "lofi-chill",
    bpm: 88,
    emitters: [
      { x: 190, y: 40, vx: 45, vy: 5, phase: 0, color: "#a78bfa" },
      { x: 560, y: 40, vx: -25, vy: 5, phase: 0.5, color: "#38bdf8" }
    ],
    ramps: [
      { x1: 120, y1: 170, x2: 380, y2: 235, restitution: 0.82, noteIndex: 4, color: "#818cf8" },
      { x1: 760, y1: 210, x2: 470, y2: 280, restitution: 0.82, noteIndex: 7, color: "#818cf8" },
      { x1: 165, y1: 350, x2: 465, y2: 420, restitution: 0.84, noteIndex: 2, color: "#38bdf8" },
      { x1: 745, y1: 405, x2: 495, y2: 475, restitution: 0.84, noteIndex: 9, color: "#38bdf8" }
    ],
    pads: [
      { x: 425, y: 315, r: 21, impulse: 380, drumType: "snare", color: "#f59e0b" },
      { x: 295, y: 470, r: 21, impulse: 390, drumType: "kick", color: "#fbbf24" }
    ],
    splitters: [
      { x: 595, y: 340, r: 20, spread: 185, upBoost: 140, noteIndex: 11, color: "#e879f9" }
    ]
  }
];
