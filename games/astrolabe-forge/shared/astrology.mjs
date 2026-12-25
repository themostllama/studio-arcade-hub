// Astrolabe Forge — Pure Dusty White Energy-First Astrology Truth Tables & Physics

export const POLARITIES = [
  {
    id: "active",
    label: "ACTIVE",
    short: "ACT",
    glyph: "☀",
    color: "#f2b84b",
    glow: "rgba(242, 184, 75, 0.55)",
    essence: "Outward solar spark",
  },
  {
    id: "receptive",
    label: "RECEPTIVE",
    short: "REC",
    glyph: "☽",
    color: "#9ec5e8",
    glow: "rgba(158, 197, 232, 0.55)",
    essence: "Inward lunar pull",
  },
];

export const MODALITIES = [
  {
    id: "cardinal",
    label: "CARDINAL",
    short: "CRD",
    glyph: "▲",
    color: "#f59e42",
    glow: "rgba(245, 158, 66, 0.55)",
    role: "Initiator",
    feel: "Sparking",
    speedMult: 1.32,
    mass: 0.85,
    weaves: false,
    silhouette: "spear",
    essence: "Starts the charge",
  },
  {
    id: "fixed",
    label: "FIXED",
    short: "FIX",
    glyph: "◆",
    color: "#d99b38",
    glow: "rgba(217, 155, 56, 0.55)",
    role: "Sustainer",
    feel: "Anchored",
    speedMult: 0.72,
    mass: 1.6,
    weaves: false,
    silhouette: "crystal",
    essence: "Holds unshakeable",
  },
  {
    id: "mutable",
    label: "MUTABLE",
    short: "MUT",
    glyph: "∿",
    color: "#67d2c8",
    glow: "rgba(103, 210, 200, 0.55)",
    role: "Adapter",
    feel: "Shifting",
    speedMult: 0.96,
    mass: 1.0,
    weaves: true,
    silhouette: "ribbon",
    essence: "Weaves & adapts",
  },
];

export const ELEMENTS = [
  {
    id: "fire",
    label: "FIRE",
    short: "FIR",
    glyph: "🜂",
    polarity: "active",
    complement: "air",
    color: "#ff6b3d",
    glow: "rgba(255, 107, 61, 0.6)",
    effectName: "IGNITION",
    effectDesc: "Charges Overdrive ×2",
  },
  {
    id: "earth",
    label: "EARTH",
    short: "ERT",
    glyph: "🜃",
    polarity: "receptive",
    complement: "water",
    color: "#7ec46e",
    glow: "rgba(126, 196, 110, 0.58)",
    effectName: "FORTIFY",
    effectDesc: "Rebuilds Core Shield",
  },
  {
    id: "air",
    label: "AIR",
    short: "AIR",
    glyph: "🜁",
    polarity: "active",
    complement: "fire",
    color: "#68d8f0",
    glow: "rgba(104, 216, 240, 0.58)",
    effectName: "ARC LINK",
    effectDesc: "Zaps nearby comet",
  },
  {
    id: "water",
    label: "WATER",
    short: "WTR",
    glyph: "🜄",
    polarity: "receptive",
    complement: "earth",
    color: "#4a92f5",
    glow: "rgba(74, 146, 245, 0.6)",
    effectName: "TIDAL CALM",
    effectDesc: "Slows incoming chaos",
  },
];

export const SIGNS = [
  { id: "aries",       name: "ARIES",       symbol: "♈\uFE0E", element: "fire",  modality: "cardinal", polarity: "active",    feel: "Sparking Fire",   essence: "Starts the charge" },
  { id: "taurus",      name: "TAURUS",      symbol: "♉\uFE0E", element: "earth", modality: "fixed",    polarity: "receptive", feel: "Anchored Earth",  essence: "Builds to last" },
  { id: "gemini",      name: "GEMINI",      symbol: "♊\uFE0E", element: "air",   modality: "mutable",  polarity: "active",    feel: "Shifting Air",    essence: "Bridges ideas" },
  { id: "cancer",      name: "CANCER",      symbol: "♋\uFE0E", element: "water", modality: "cardinal", polarity: "receptive", feel: "Leading Water",   essence: "Protects the heart" },
  { id: "leo",         name: "LEO",         symbol: "♌\uFE0E", element: "fire",  modality: "fixed",    polarity: "active",    feel: "Anchored Fire",   essence: "Radiates warmth" },
  { id: "virgo",       name: "VIRGO",       symbol: "♍\uFE0E", element: "earth", modality: "mutable",  polarity: "receptive", feel: "Shifting Earth",  essence: "Refines the craft" },
  { id: "libra",       name: "LIBRA",       symbol: "♎\uFE0E", element: "air",   modality: "cardinal", polarity: "active",    feel: "Leading Air",     essence: "Balances scales" },
  { id: "scorpio",     name: "SCORPIO",     symbol: "♏\uFE0E", element: "water", modality: "fixed",    polarity: "receptive", feel: "Anchored Water",  essence: "Unshakeable depth" },
  { id: "sagittarius", name: "SAGITTARIUS", symbol: "♐\uFE0E", element: "fire",  modality: "mutable",  polarity: "active",    feel: "Shifting Fire",   essence: "Seeks horizons" },
  { id: "capricorn",   name: "CAPRICORN",   symbol: "♑\uFE0E", element: "earth", modality: "cardinal", polarity: "receptive", feel: "Leading Earth",   essence: "Climbs the peak" },
  { id: "aquarius",    name: "AQUARIUS",    symbol: "♒\uFE0E", element: "air",   modality: "fixed",    polarity: "active",    feel: "Anchored Air",    essence: "Future vision" },
  { id: "pisces",      name: "PISCES",      symbol: "♓\uFE0E", element: "water", modality: "mutable",  polarity: "receptive", feel: "Shifting Water",  essence: "Boundless flow" },
];

export const HOUSES = [
  { num: 1,  roman: "I",    arena: "SELF",  planet: "mars",    glyph: "♂", planetName: "MARS",    tag: "Drive",    element: "fire",  color: "#ff6b3d" },
  { num: 2,  roman: "II",   arena: "MONEY", planet: "venus",   glyph: "♀", planetName: "VENUS",   tag: "Value",    element: "earth", color: "#7ec46e" },
  { num: 3,  roman: "III",  arena: "VOICE", planet: "mercury", glyph: "☿", planetName: "MERCURY", tag: "Signal",   element: "air",   color: "#68d8f0" },
  { num: 4,  roman: "IV",   arena: "HOME",  planet: "moon",    glyph: "☽", planetName: "MOON",    tag: "Roots",    element: "water", color: "#4a92f5" },
  { num: 5,  roman: "V",    arena: "SPARK", planet: "sun",     glyph: "☉", planetName: "SUN",     tag: "Create",   element: "fire",  color: "#f2b84b" },
  { num: 6,  roman: "VI",   arena: "CRAFT", planet: "mercury", glyph: "☿", planetName: "MERCURY", tag: "Skill",    element: "earth", color: "#88c97a" },
  { num: 7,  roman: "VII",  arena: "BOND",  planet: "venus",   glyph: "♀", planetName: "VENUS",   tag: "Mirror",   element: "air",   color: "#7ad6ec" },
  { num: 8,  roman: "VIII", arena: "DEPTH", planet: "pluto",   glyph: "♇", planetName: "PLUTO",   tag: "Alchemy",  element: "water", color: "#5e8cf5" },
  { num: 9,  roman: "IX",   arena: "QUEST", planet: "jupiter", glyph: "♃", planetName: "JUPITER", tag: "Expand",   element: "fire",  color: "#f59e42" },
  { num: 10, roman: "X",    arena: "PEAK",  planet: "saturn",  glyph: "♄", planetName: "SATURN",  tag: "Mastery",  element: "earth", color: "#b7c96e" },
  { num: 11, roman: "XI",   arena: "TRIBE", planet: "uranus",  glyph: "⛢", planetName: "URANUS",  tag: "Future",   element: "air",   color: "#5ce0d8" },
  { num: 12, roman: "XII",  arena: "DREAM", planet: "neptune", glyph: "♆", planetName: "NEPTUNE", tag: "Mystic",   element: "water", color: "#6a9cf8" },
];

export const ASPECTS = [
  {
    id: "conjunction",
    name: "CONJUNCTION",
    symbol: "☌",
    degrees: 0,
    stepDiff: 0,
    color: "#f2c14e",
    glow: "rgba(242, 193, 78, 0.7)",
    role: "Fused Focus",
    desc: "Concentrated beam",
  },
  {
    id: "square",
    name: "SQUARE",
    symbol: "□",
    degrees: 90,
    stepDiff: 3,
    color: "#ff5c42",
    glow: "rgba(255, 92, 66, 0.72)",
    role: "Tension Shatter",
    desc: "Cracks armored waves",
  },
  {
    id: "trine",
    name: "TRINE",
    symbol: "△",
    degrees: 120,
    stepDiff: 4,
    color: "#5ce0a0",
    glow: "rgba(92, 224, 160, 0.7)",
    role: "Harmonic Flow",
    desc: "Heals & restores flow",
  },
  {
    id: "opposition",
    name: "OPPOSITION",
    symbol: "☍",
    degrees: 180,
    stepDiff: 6,
    color: "#8dc6ff",
    glow: "rgba(141, 198, 255, 0.72)",
    role: "Balance Beam",
    desc: "Sweeps twin lanes",
  },
];

export const WORLDS = [
  {
    id: 1,
    slug: "polarity",
    roman: "I",
    name: "Polarity Split",
    subtitle: "Active ☀ vs Receptive ☽",
    sectors: 2,
    dualRing: false,
    aspectMode: false,
    targetCatches: 14,
  },
  {
    id: 2,
    slug: "modality",
    roman: "II",
    name: "Triad Lock",
    subtitle: "Cardinal · Fixed · Mutable",
    sectors: 3,
    dualRing: false,
    aspectMode: false,
    targetCatches: 16,
  },
  {
    id: 3,
    slug: "element",
    roman: "III",
    name: "Elemental Crucible",
    subtitle: "Fire · Earth · Air · Water",
    sectors: 4,
    dualRing: false,
    aspectMode: false,
    targetCatches: 18,
  },
  {
    id: 4,
    slug: "sign-forge",
    roman: "IV",
    name: "The Sign Forge",
    subtitle: "Dual-Ring Modality × Element",
    sectors: 4,
    innerSectors: 3,
    dualRing: true,
    aspectMode: false,
    targetCatches: 18,
  },
  {
    id: 5,
    slug: "house-gates",
    roman: "V",
    name: "House Gates",
    subtitle: "12 Life Arenas × Planets",
    sectors: 12,
    dualRing: false,
    aspectMode: false,
    targetCatches: 16,
  },
  {
    id: 6,
    slug: "aspect-boss",
    roman: "VI",
    name: "Aspect Beam Boss",
    subtitle: "0° · 90° · 120° · 180°",
    sectors: 12,
    dualRing: true,
    aspectMode: true,
    targetCatches: 14,
  },
  {
    id: 7,
    slug: "daily-orbit",
    roman: "∞",
    name: "Daily Orbit",
    subtitle: "UTC-Seeded Endless Survival",
    sectors: 4,
    innerSectors: 3,
    dualRing: true,
    aspectMode: false,
    endless: true,
    targetCatches: Infinity,
  },
];

const SIGN_BY_COMBO = new Map(SIGNS.map((s) => [`${s.element}:${s.modality}`, s]));
const ELEMENT_MAP = new Map(ELEMENTS.map((e) => [e.id, e]));
const MODALITY_MAP = new Map(MODALITIES.map((m) => [m.id, m]));
const POLARITY_MAP = new Map(POLARITIES.map((p) => [p.id, p]));
const ASPECT_MAP = new Map(ASPECTS.map((a) => [a.id, a]));

export function deriveSign(elementId, modalityId) {
  return SIGN_BY_COMBO.get(`${elementId}:${modalityId}`) || null;
}

export function getElement(id) {
  return ELEMENT_MAP.get(id) || ELEMENTS[0];
}

export function getModality(id) {
  return MODALITY_MAP.get(id) || MODALITIES[0];
}

export function getPolarity(id) {
  return POLARITY_MAP.get(id) || POLARITIES[0];
}

export function getAspect(id) {
  return ASPECT_MAP.get(id) || ASPECTS[0];
}

export function isComplementaryElement(a, b) {
  if (!a || !b || a === b) return false;
  const el = ELEMENT_MAP.get(a);
  return Boolean(el && el.complement === b);
}

/**
 * Compute geometric aspect between two 12-position planetary lenses (0..11, 30° per step).
 * Returns one of ASPECTS or null if not a major Ptolemaic boss aspect (0°, 90°, 120°, 180°).
 */
export function computeAspect(lensA, lensB) {
  const a = ((lensA % 12) + 12) % 12;
  const b = ((lensB % 12) + 12) % 12;
  const raw = Math.abs(a - b);
  const diff = Math.min(raw, 12 - raw);
  if (diff === 0) return ASPECT_MAP.get("conjunction");
  if (diff === 3) return ASPECT_MAP.get("square");
  if (diff === 4) return ASPECT_MAP.get("trine");
  if (diff === 6) return ASPECT_MAP.get("opposition");
  return null;
}

export function getWorld(worldId) {
  return WORLDS.find((w) => w.id === worldId) || WORLDS[0];
}
