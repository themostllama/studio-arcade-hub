// SpireLocker — unified cross-game cosmetic vault shared by all 10 Spire games.
// localStorage key: "spire_locker_v1"
// Shape: { shards, owned: [packId...], equipped: { theme, trail, badge } }
// Cosmetics are 100% visual: nothing here is ever read by the combat simulation.

export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = [
  {
    id: "standard-steel", name: "Standard Steel", price: "Free", priceUsd: 0, free: true,
    blurb: "Brushed foundry steel with a pale cyan edge.",
    rider: { hull: "#9fb0bd", hullDark: "#4d5b66", trim: "#e6eef3", core: "#7fe3ff", glow: "#7fe3ff" },
    bolt: { core: "#eaf9ff", body: "#7fd6f2", edge: "#2f7f9c", trail: "#9fe6ff" },
    trail: { a: "#bfefff", b: "#5fb8d8" },
    badge: { fill: "#8fa3b1", ring: "#e6eef3", glyph: "#1b242b" }
  },
  {
    id: "obsidian-brass", name: "Obsidian & Brass", price: "$1.99", priceUsd: 1.99,
    blurb: "Volcanic glass plating banded in warm brass.",
    rider: { hull: "#23201d", hullDark: "#0d0c0b", trim: "#d2a24c", core: "#f0c46a", glow: "#d2a24c" },
    bolt: { core: "#fff1c9", body: "#d2a24c", edge: "#6e4d17", trail: "#e8bd6a" },
    trail: { a: "#f0c46a", b: "#8a6424" },
    badge: { fill: "#1a1816", ring: "#d2a24c", glyph: "#f0c46a" }
  },
  {
    id: "solar-flare", name: "Solar Flare", price: "$2.99", priceUsd: 2.99,
    blurb: "Sun-forged copper with ember-white cores.",
    rider: { hull: "#e8702a", hullDark: "#8a3410", trim: "#ffd27a", core: "#fff4d6", glow: "#ff9a3c" },
    bolt: { core: "#fffbe8", body: "#ffb13b", edge: "#c2410c", trail: "#ffcf6b" },
    trail: { a: "#ffe1a1", b: "#ff7a1f" },
    badge: { fill: "#e8702a", ring: "#ffd27a", glyph: "#fff4d6" }
  },
  {
    id: "cryo-prism", name: "Cryo Prism", price: "$2.99", priceUsd: 2.99,
    blurb: "Glacial prism facets with frost-white rims.",
    rider: { hull: "#bfe9f5", hullDark: "#3d7f99", trim: "#f4fdff", core: "#5fd0ff", glow: "#a6ecff" },
    bolt: { core: "#ffffff", body: "#a6ecff", edge: "#2b7fa3", trail: "#d6f7ff" },
    trail: { a: "#f4fdff", b: "#6fd3f0" },
    badge: { fill: "#bfe9f5", ring: "#f4fdff", glyph: "#1f5870" }
  }
];

export const ALL_ACCESS = {
  id: "spire-all-access", name: "Spire All-Access Pass", price: "$7.99", priceUsd: 7.99,
  blurb: "Unlocks every SpireLocker cosmetic pack across all 10 Spire games."
};

export const PACK_IDS = PACKS.map((p) => p.id);
export const SLOTS = ["theme", "trail", "badge"];

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const shards = Number(raw.shards);
  base.shards = Number.isFinite(shards) && shards > 0 ? Math.floor(shards) : 0;
  const owned = new Set(["standard-steel"]);
  const list = Array.isArray(raw.owned) ? raw.owned : [];
  const allAccess = list.includes(ALL_ACCESS.id);
  for (const id of list) if (PACK_IDS.includes(id)) owned.add(id);
  if (allAccess) for (const id of PACK_IDS) owned.add(id);
  base.owned = [...owned];
  if (allAccess) base.owned.push(ALL_ACCESS.id);
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  for (const slot of SLOTS) {
    const v = eq[slot];
    base.equipped[slot] = typeof v === "string" && owned.has(v) ? v : "standard-steel";
  }
  return base;
}

function storageOf(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage; } catch { return null; }
}

export function readLocker(storage) {
  const s = storageOf(storage);
  if (!s) return defaultLocker();
  try {
    const raw = s.getItem(LOCKER_KEY);
    return normalizeLocker(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultLocker();
  }
}

export function writeLocker(locker, storage) {
  const clean = normalizeLocker(locker);
  const s = storageOf(storage);
  if (s) {
    try { s.setItem(LOCKER_KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  }
  return clean;
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(n) || 0));
  return l;
}

export function isOwned(locker, packId) {
  const l = normalizeLocker(locker);
  return packId === ALL_ACCESS.id ? l.owned.includes(ALL_ACCESS.id) : l.owned.includes(packId);
}

// Demo unlock: this build has no payment processor, so the vault records ownership locally.
export function unlockPack(locker, packId) {
  const l = normalizeLocker(locker);
  if (packId === ALL_ACCESS.id) {
    if (!l.owned.includes(ALL_ACCESS.id)) l.owned.push(ALL_ACCESS.id);
    for (const id of PACK_IDS) if (!l.owned.includes(id)) l.owned.push(id);
    return l;
  }
  if (PACK_IDS.includes(packId) && !l.owned.includes(packId)) l.owned.push(packId);
  return l;
}

export function equip(locker, slot, packId) {
  const l = normalizeLocker(locker);
  if (!SLOTS.includes(slot)) return l;
  if (l.owned.includes(packId) && PACK_IDS.includes(packId)) l.equipped[slot] = packId;
  return l;
}

// Visual bundle used by the renderer. Purely cosmetic.
export function resolveCosmetics(locker) {
  const l = normalizeLocker(locker);
  return {
    theme: getPack(l.equipped.theme),
    trail: getPack(l.equipped.trail),
    badge: getPack(l.equipped.badge),
    equipped: { ...l.equipped }
  };
}
