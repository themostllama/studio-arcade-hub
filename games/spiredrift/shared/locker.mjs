// SpireLocker — unified cross-game cosmetic vault (localStorage key "spire_locker_v1").
// Shape: { shards, owned, equipped: { theme, trail, badge } }
// Cosmetics are 100% stat-identical reskins of the glider wing and exhaust trail.

export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = Object.freeze([
  {
    id: "standard-steel", name: "Standard Steel", price: 0, priceLabel: "FREE",
    wing: { body: "#b9c3cc", edge: "#e8eef2", panel: "#6f7c88", glow: "#dfe8ee" },
    trail: { core: "#e6f2f8", glow: "#8fb3c9", spark: "#ffffff" },
    badge: { fill: "#8d9aa6", ring: "#d5dee5", glyph: "S" }
  },
  {
    id: "obsidian-brass", name: "Obsidian & Brass", price: 1.99, priceLabel: "$1.99", shardCost: 250,
    wing: { body: "#15151a", edge: "#c9973f", panel: "#2a2620", glow: "#e8bf6a" },
    trail: { core: "#f3d38a", glow: "#b07a2a", spark: "#ffe9b0" },
    badge: { fill: "#1b1a1f", ring: "#c9973f", glyph: "O" }
  },
  {
    id: "solar-flare", name: "Solar Flare", price: 2.99, priceLabel: "$2.99", shardCost: 400,
    wing: { body: "#c8451b", edge: "#ffb347", panel: "#7a240c", glow: "#ffd27a" },
    trail: { core: "#ffd166", glow: "#ff5a1f", spark: "#fff1c2" },
    badge: { fill: "#a3370f", ring: "#ffb347", glyph: "F" }
  },
  {
    id: "cryo-prism", name: "Cryo Prism", price: 2.99, priceLabel: "$2.99", shardCost: 400,
    wing: { body: "#9fd8ea", edge: "#e9fbff", panel: "#3d7f99", glow: "#bff4ff" },
    trail: { core: "#d8fbff", glow: "#4fc3e8", spark: "#ffffff" },
    badge: { fill: "#2f6f8a", ring: "#bff4ff", glyph: "C" }
  },
  {
    id: "spire-all-access", name: "Spire All-Access Pass", price: 7.99, priceLabel: "$7.99", shardCost: 1500,
    wing: { body: "#1f2a33", edge: "#f5b841", panel: "#5ce1e6", glow: "#fff3cf" },
    trail: { core: "#fff3cf", glow: "#5ce1e6", spark: "#ff6b2b" },
    badge: { fill: "#0d141b", ring: "#f5b841", glyph: "★" }
  }
]);

export const PACK_IDS = PACKS.map((p) => p.id);

export function packById(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const shards = Number.isFinite(Number(raw.shards)) ? Math.max(0, Math.floor(Number(raw.shards))) : 0;
  const owned = Array.isArray(raw.owned) ? raw.owned.filter((x) => PACK_IDS.includes(x)) : [];
  if (!owned.includes("standard-steel")) owned.unshift("standard-steel");
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  const pick = (v) => (PACK_IDS.includes(v) ? v : "standard-steel");
  const out = { shards, owned: [...new Set(owned)], equipped: { theme: pick(eq.theme), trail: pick(eq.trail), badge: pick(eq.badge) } };
  for (const slot of ["theme", "trail", "badge"]) {
    if (!isUnlocked(out, out.equipped[slot])) out.equipped[slot] = "standard-steel";
  }
  return out;
}

export function isUnlocked(locker, packId) {
  if (packId === "standard-steel") return true;
  if (!PACK_IDS.includes(packId)) return false;
  return locker.owned.includes(packId) || locker.owned.includes("spire-all-access");
}

export function loadLocker(storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(LOCKER_KEY);
    return normalizeLocker(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultLocker();
  }
}

export function saveLocker(locker, storage = globalThis.localStorage) {
  const clean = normalizeLocker(locker);
  try { if (storage) storage.setItem(LOCKER_KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  return clean;
}

export function addShards(locker, amount) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(amount) || 0));
  return l;
}

// Unlock with earned Spire Shards (no payment processor wired; prices are catalog labels).
export function unlockWithShards(locker, packId) {
  const l = normalizeLocker(locker);
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) return { ok: false, reason: "unknown-pack", locker: l };
  if (isUnlocked(l, packId)) return { ok: false, reason: "already-owned", locker: l };
  if (l.shards < pack.shardCost) return { ok: false, reason: "not-enough-shards", locker: l };
  l.shards -= pack.shardCost;
  l.owned.push(packId);
  return { ok: true, locker: l };
}

export function equip(locker, slot, packId) {
  const l = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return { ok: false, reason: "bad-slot", locker: l };
  if (!isUnlocked(l, packId)) return { ok: false, reason: "locked", locker: l };
  l.equipped[slot] = packId;
  return { ok: true, locker: l };
}

// Resolve the visual skin. Theme pack paints the wing, trail pack paints the exhaust, badge pack paints the crest.
export function resolveSkin(locker) {
  const l = normalizeLocker(locker);
  return {
    wing: packById(l.equipped.theme).wing,
    trail: packById(l.equipped.trail).trail,
    badge: packById(l.equipped.badge).badge,
    themeId: l.equipped.theme,
    trailId: l.equipped.trail,
    badgeId: l.equipped.badge
  };
}

// Stat profile used by gameplay. Deliberately ignores the locker contents.
export function flightStats(_locker) {
  return Object.freeze({
    accel: 9.0,
    maxLat: 1.55,
    boostSeconds: 0.85,
    boostFactor: 1.45,
    hull: 3,
    gliderRadius: 0.055,
    hitboxScale: 1,
    scoreMultiplier: 1
  });
}
