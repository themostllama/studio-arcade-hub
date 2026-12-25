// SpireLocker — unified cross-game cosmetic vault shared by all 10 Spire games.
// localStorage key: spire_locker_v1 -> { shards, owned, equipped: { theme, trail, badge } }
// Cosmetics are pure reskins: paddle chassis, ball trail, audio palette, badge. No stat ever changes.

export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = Object.freeze([
  Object.freeze({
    id: "standard-steel", name: "Standard Steel", price: 0, priceLabel: "FREE",
    chassis: { body: "#9aa3ad", edge: "#e6ebf0", core: "#4d565f", glow: "rgba(220,230,240,0.55)", pattern: "brushed" },
    trail: { stops: ["#f4f7fa", "#b9c3cd", "rgba(150,160,170,0)"], width: 1.0, sparks: false },
    audio: { hit: "hardware-click", wall: "hardware-click", power: "synth-chime", goal: "alarm-buzz", pitch: 1.0 },
    badge: { glyph: "S", fill: "#c9d1d9", ring: "#6b747d" }
  }),
  Object.freeze({
    id: "obsidian-brass", name: "Obsidian & Brass", price: 1.99, priceLabel: "$1.99",
    chassis: { body: "#17151a", edge: "#c9973f", core: "#7a5a22", glow: "rgba(214,164,74,0.6)", pattern: "inlay" },
    trail: { stops: ["#ffe2a1", "#c9973f", "rgba(120,80,20,0)"], width: 1.1, sparks: false },
    audio: { hit: "drop-d-pluck", wall: "hardware-click", power: "drop-d-pluck", goal: "alarm-buzz", pitch: 0.9 },
    badge: { glyph: "O", fill: "#d6a44a", ring: "#1b181c" }
  }),
  Object.freeze({
    id: "solar-flare", name: "Solar Flare", price: 2.99, priceLabel: "$2.99",
    chassis: { body: "#ff7a1a", edge: "#ffe08a", core: "#b8320c", glow: "rgba(255,140,40,0.75)", pattern: "flare" },
    trail: { stops: ["#fff3c4", "#ff8a2a", "rgba(220,50,10,0)"], width: 1.25, sparks: true },
    audio: { hit: "synth-chime", wall: "pentatonic-marimba", power: "synth-chime", goal: "alarm-buzz", pitch: 1.15 },
    badge: { glyph: "F", fill: "#ff9a3c", ring: "#7a2208" }
  }),
  Object.freeze({
    id: "cryo-prism", name: "Cryo Prism", price: 2.99, priceLabel: "$2.99",
    chassis: { body: "#bfefff", edge: "#ffffff", core: "#3f86b8", glow: "rgba(150,230,255,0.75)", pattern: "facet" },
    trail: { stops: ["#ffffff", "#8fe3ff", "rgba(90,140,255,0)"], width: 1.15, sparks: true },
    audio: { hit: "pentatonic-marimba", wall: "synth-chime", power: "pentatonic-marimba", goal: "alarm-buzz", pitch: 1.3 },
    badge: { glyph: "C", fill: "#a9ecff", ring: "#2d5f86" }
  })
]);

export const ALL_ACCESS = Object.freeze({ id: "spire-all-access", name: "Spire All-Access Pass", price: 7.99, priceLabel: "$7.99" });
export const PACK_IDS = Object.freeze(PACKS.map((p) => p.id));
export const CATALOG_IDS = Object.freeze([...PACK_IDS, ALL_ACCESS.id]);

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = { ...src };
  out.shards = Number.isFinite(Number(src.shards)) ? Math.max(0, Math.floor(Number(src.shards))) : 0;
  const owned = Array.isArray(src.owned) ? src.owned.filter((x) => typeof x === "string") : [];
  out.owned = [...new Set(["standard-steel", ...owned])];
  const eq = src.equipped && typeof src.equipped === "object" ? src.equipped : {};
  out.equipped = { ...eq };
  for (const slot of ["theme", "trail", "badge"]) {
    const v = eq[slot];
    out.equipped[slot] = typeof v === "string" && PACK_IDS.includes(v) && isOwned(out, v) ? v : "standard-steel";
  }
  void base;
  return out;
}

export function isOwned(locker, packId) {
  if (packId === "standard-steel") return true;
  const owned = Array.isArray(locker?.owned) ? locker.owned : [];
  if (owned.includes(ALL_ACCESS.id)) return PACK_IDS.includes(packId);
  return owned.includes(packId);
}

export function packById(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

// Resolve the visual/audio cosmetics for the equipped slots. Purely presentational.
export function resolveCosmetics(locker) {
  const l = normalizeLocker(locker);
  const theme = packById(l.equipped.theme);
  const trail = packById(l.equipped.trail);
  const badge = packById(l.equipped.badge);
  return {
    themeId: theme.id,
    trailId: trail.id,
    badgeId: badge.id,
    chassis: theme.chassis,
    trail: trail.trail,
    audio: theme.audio,
    badge: badge.badge
  };
}

function storageOf(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage; } catch { return null; }
}

export function readLocker(storage) {
  const s = storageOf(storage);
  let raw = null;
  try { raw = s ? JSON.parse(s.getItem(LOCKER_KEY) || "null") : null; } catch { raw = null; }
  return normalizeLocker(raw);
}

export function writeLocker(locker, storage) {
  const s = storageOf(storage);
  const clean = normalizeLocker(locker);
  try { if (s) s.setItem(LOCKER_KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  return clean;
}

export function equip(locker, slot, packId) {
  if (!["theme", "trail", "badge"].includes(slot)) return normalizeLocker(locker);
  const l = normalizeLocker(locker);
  if (!isOwned(l, packId)) return l;
  l.equipped[slot] = packId;
  return l;
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(n) || 0));
  return l;
}

// Gameplay stats are constants; cosmetics can never modify them.
export function gameplayStats() {
  return Object.freeze({ paddleHalf: 0.36, paddleSpeed: 2.7, ballBaseSpeed: 400, powerGain: 1.34, hitboxScale: 1 });
}
