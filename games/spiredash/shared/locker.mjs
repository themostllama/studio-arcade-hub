// SpireLocker — unified cross-game cosmetic vault shared by all 10 Spire games.
// localStorage key: "spire_locker_v1"
// Shape: { shards: number, owned: string[], equipped: { theme: string, trail: string, badge: string } }
// Cosmetics are visual + audio only. They never change GAMEPLAY_STATS.

export const LOCKER_KEY = "spire_locker_v1";
export const FREE_PACK = "standard-steel";
export const BUNDLE_ID = "spire-all-access";

export const PACKS = Object.freeze([
  Object.freeze({ id: "standard-steel", name: "Standard Steel", priceUsd: 0, shardCost: 0, free: true, blurb: "Brushed steel deck, white ion trail, clean sine chime." }),
  Object.freeze({ id: "obsidian-brass", name: "Obsidian & Brass", priceUsd: 1.99, shardCost: 250, free: false, blurb: "Black glass deck, brass rails, warm ember trail, low brass chime." }),
  Object.freeze({ id: "solar-flare", name: "Solar Flare", priceUsd: 2.99, shardCost: 400, free: false, blurb: "Ivory-copper deck, solar ribbon trail, bright major chime." }),
  Object.freeze({ id: "cryo-prism", name: "Cryo Prism", priceUsd: 2.99, shardCost: 400, free: false, blurb: "Frosted prism deck, crystal shard trail, glassy bell chime." }),
  Object.freeze({ id: "spire-all-access", name: "Spire All-Access", priceUsd: 7.99, shardCost: null, free: false, bundle: true, blurb: "Every cosmetic pack, now and future Spire games." })
]);

export const PACK_IDS = Object.freeze(PACKS.map((p) => p.id));
export const COSMETIC_IDS = Object.freeze(PACKS.filter((p) => !p.bundle).map((p) => p.id));

// Visual + chime palette per cosmetic. Purely presentational.
export const COSMETICS = Object.freeze({
  "standard-steel": Object.freeze({
    deck: "#c9d1d6", deckEdge: "#7d8a93", rail: "#eef3f5", glow: "#9fe3ff", rider: "#2b3640", visor: "#9fe3ff",
    trail: ["#e8f6ff", "#9fe3ff", "#5fb8d9"], trailShape: "streak", badge: "#dfe7eb",
    chime: Object.freeze({ wave: "sine", notes: [659.25, 783.99, 987.77, 1318.51], decay: 0.22, detune: 0 })
  }),
  "obsidian-brass": Object.freeze({
    deck: "#1b1a1d", deckEdge: "#050506", rail: "#c8963e", glow: "#f0b24a", rider: "#0e0d10", visor: "#f0b24a",
    trail: ["#ffd27a", "#d98b2b", "#7a3e12"], trailShape: "ember", badge: "#c8963e",
    chime: Object.freeze({ wave: "sawtooth", notes: [220.0, 277.18, 329.63, 440.0], decay: 0.34, detune: -6 })
  }),
  "solar-flare": Object.freeze({
    deck: "#f3e6c8", deckEdge: "#b5651d", rail: "#ff8c1a", glow: "#ffd166", rider: "#7a2e0e", visor: "#fff1b8",
    trail: ["#fff3b0", "#ff9f1c", "#e63946"], trailShape: "ribbon", badge: "#ff8c1a",
    chime: Object.freeze({ wave: "triangle", notes: [523.25, 659.25, 783.99, 1046.5], decay: 0.28, detune: 3 })
  }),
  "cryo-prism": Object.freeze({
    deck: "#d8f3f6", deckEdge: "#4f9fb0", rail: "#a0e7f0", glow: "#e0fbff", rider: "#1d4e63", visor: "#ffffff",
    trail: ["#ffffff", "#a0e7f0", "#6c8cff"], trailShape: "crystal", badge: "#a0e7f0",
    chime: Object.freeze({ wave: "sine", notes: [880.0, 1108.73, 1318.51, 1760.0], decay: 0.46, detune: 8 })
  })
});

export function defaultLocker() {
  return { shards: 0, owned: [FREE_PACK], equipped: { theme: FREE_PACK, trail: FREE_PACK, badge: FREE_PACK } };
}

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || null;
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const shards = Number(raw.shards);
  base.shards = Number.isFinite(shards) && shards > 0 ? Math.floor(shards) : 0;
  const owned = Array.isArray(raw.owned) ? raw.owned.filter((x) => typeof x === "string") : [];
  const set = new Set([FREE_PACK, ...owned]);
  if (set.has(BUNDLE_ID)) for (const id of COSMETIC_IDS) set.add(id);
  base.owned = [...set];
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  for (const slot of ["theme", "trail", "badge"]) {
    const v = eq[slot];
    base.equipped[slot] = typeof v === "string" && COSMETIC_IDS.includes(v) && set.has(v) ? v : FREE_PACK;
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
    const txt = s.getItem(LOCKER_KEY);
    return normalizeLocker(txt ? JSON.parse(txt) : null);
  } catch {
    return defaultLocker();
  }
}

export function writeLocker(locker, storage) {
  const clean = normalizeLocker(locker);
  const s = storageOf(storage);
  if (s) {
    try { s.setItem(LOCKER_KEY, JSON.stringify(clean)); } catch { /* quota / private mode */ }
  }
  return clean;
}

export function isOwned(locker, id) {
  const l = normalizeLocker(locker);
  if (id === BUNDLE_ID) return l.owned.includes(BUNDLE_ID) || COSMETIC_IDS.every((c) => l.owned.includes(c));
  return l.owned.includes(id);
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  const add = Math.max(0, Math.floor(Number(n) || 0));
  l.shards += add;
  return l;
}

// Unlock with earned Spire Shards. Returns { ok, locker, reason }.
export function unlockWithShards(locker, id) {
  const l = normalizeLocker(locker);
  const pack = getPack(id);
  if (!pack || pack.free) return { ok: false, locker: l, reason: "not-purchasable" };
  if (isOwned(l, id)) return { ok: false, locker: l, reason: "already-owned" };
  if (pack.bundle) return { ok: false, locker: l, reason: "bundle-cash-only" };
  if (l.shards < pack.shardCost) return { ok: false, locker: l, reason: "not-enough-shards" };
  l.shards -= pack.shardCost;
  l.owned.push(id);
  return { ok: true, locker: normalizeLocker(l), reason: "unlocked" };
}

// Grant a pack after a store purchase is confirmed by the host platform.
// SpireDash itself never charges money; this is the entitlement hook other Spire games share.
export function grantPack(locker, id) {
  const l = normalizeLocker(locker);
  if (!getPack(id)) return l;
  if (!l.owned.includes(id)) l.owned.push(id);
  return normalizeLocker(l);
}

// Equip a pack across theme + trail + badge at once.
export function equipPack(locker, id) {
  const l = normalizeLocker(locker);
  if (!COSMETIC_IDS.includes(id) || !l.owned.includes(id)) return { ok: false, locker: l };
  l.equipped = { theme: id, trail: id, badge: id };
  return { ok: true, locker: l };
}

export function equipSlot(locker, slot, id) {
  const l = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return { ok: false, locker: l };
  if (!COSMETIC_IDS.includes(id) || !l.owned.includes(id)) return { ok: false, locker: l };
  l.equipped[slot] = id;
  return { ok: true, locker: l };
}

export function cosmeticFor(locker) {
  const l = normalizeLocker(locker);
  return {
    theme: COSMETICS[l.equipped.theme] || COSMETICS[FREE_PACK],
    trail: COSMETICS[l.equipped.trail] || COSMETICS[FREE_PACK],
    badge: COSMETICS[l.equipped.badge] || COSMETICS[FREE_PACK],
    chime: (COSMETICS[l.equipped.theme] || COSMETICS[FREE_PACK]).chime,
    ids: { ...l.equipped }
  };
}
