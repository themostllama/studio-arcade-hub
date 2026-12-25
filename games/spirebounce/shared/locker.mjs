// SpireLocker — unified cross-game cosmetic vault shared by all 10 Spire games.
// localStorage key: spire_locker_v1 -> { shards, owned, equipped: { theme, trail, badge } }
// 100% cosmetic: nothing here touches physics, hitboxes, scoring multipliers or timers.

export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = [
  { id: "standard-steel", name: "Standard Steel", price: "FREE", priceUsd: 0,
    blurb: "Brushed foundry steel hopper with a clean steel landing ripple.",
    body: "#b9c2c9", bodyDark: "#6d7882", trim: "#e8eef2", accent: "#8fa3b3", glow: "#dfe8ee",
    ripple: "#cfd9e0", trail: "#aebcc7", badge: "STEEL" },
  { id: "obsidian-brass", name: "Obsidian & Brass", price: "$1.99", priceUsd: 1.99,
    blurb: "Polished obsidian shell, brass coil bands and a warm brass ripple.",
    body: "#1d1c22", bodyDark: "#0b0a0e", trim: "#d4a64a", accent: "#b8862f", glow: "#f0cf84",
    ripple: "#e2b65c", trail: "#c99a45", badge: "BRASS" },
  { id: "solar-flare", name: "Solar Flare", price: "$2.99", priceUsd: 2.99,
    blurb: "Sun-forged copper hopper with ember coil glow and a solar ripple.",
    body: "#e0642a", bodyDark: "#8e3412", trim: "#ffd27a", accent: "#ff9a3c", glow: "#fff0b8",
    ripple: "#ffb347", trail: "#ff8a3d", badge: "SOLAR" },
  { id: "cryo-prism", name: "Cryo Prism", price: "$2.99", priceUsd: 2.99,
    blurb: "Frosted prism-cut hopper with ice-blue facets and a crystalline ripple.",
    body: "#9fd8ea", bodyDark: "#3f7f99", trim: "#f2fcff", accent: "#5fc3e4", glow: "#ffffff",
    ripple: "#bfefff", trail: "#8fd6ee", badge: "CRYO" }
];

export const ALL_ACCESS = { id: "spire-all-access", name: "Spire All-Access Pass", price: "$7.99", priceUsd: 7.99,
  blurb: "Every Spire cosmetic pack, now and in future Spire games." };

export const PACK_IDS = PACKS.map((p) => p.id);

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const shards = Number.isFinite(Number(raw.shards)) ? Math.max(0, Math.floor(Number(raw.shards))) : 0;
  const owned = new Set(["standard-steel"]);
  if (Array.isArray(raw.owned)) for (const id of raw.owned) if (typeof id === "string") owned.add(id);
  const allAccess = owned.has(ALL_ACCESS.id);
  const isOwned = (id) => PACK_IDS.includes(id) && (owned.has(id) || allAccess);
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  const pick = (v) => (typeof v === "string" && isOwned(v) ? v : "standard-steel");
  // Preserve unknown owned ids from sibling Spire games so nothing is lost on write-back.
  return {
    ...raw,
    shards,
    owned: Array.from(owned),
    equipped: { ...eq, theme: pick(eq.theme), trail: pick(eq.trail), badge: pick(eq.badge) }
  };
}

export function ownsPack(locker, id) {
  const l = normalizeLocker(locker);
  if (id === "standard-steel") return true;
  if (l.owned.includes(ALL_ACCESS.id)) return PACK_IDS.includes(id) || id === ALL_ACCESS.id;
  return l.owned.includes(id);
}

// Local demo unlock (no payment processor is wired in the static build).
export function unlockPack(locker, id) {
  const l = normalizeLocker(locker);
  if (id !== ALL_ACCESS.id && !PACK_IDS.includes(id)) return l;
  if (!l.owned.includes(id)) l.owned.push(id);
  return l;
}

export function equipCosmetic(locker, slot, id) {
  const l = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return l;
  if (!ownsPack(l, id)) return l;
  l.equipped[slot] = id;
  return l;
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(n) || 0));
  return l;
}

export function packById(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

export function loadLocker(storage) {
  try {
    const s = storage || globalThis.localStorage;
    const raw = s && s.getItem(LOCKER_KEY);
    return normalizeLocker(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultLocker();
  }
}

export function saveLocker(locker, storage) {
  const l = normalizeLocker(locker);
  try {
    const s = storage || globalThis.localStorage;
    if (s) s.setItem(LOCKER_KEY, JSON.stringify(l));
  } catch {}
  return l;
}

// Visual-only skin lookup. Returns colors; never gameplay numbers.
export function skinFor(locker) {
  const l = normalizeLocker(locker);
  const theme = packById(l.equipped.theme);
  const trail = packById(l.equipped.trail);
  const badge = packById(l.equipped.badge);
  return {
    theme: theme.id, trail: trail.id, badge: badge.id,
    body: theme.body, bodyDark: theme.bodyDark, trim: theme.trim, accent: theme.accent, glow: theme.glow,
    ripple: theme.ripple, trailColor: trail.trail, badgeLabel: badge.badge, badgeColor: badge.trim
  };
}
