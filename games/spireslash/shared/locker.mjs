/**
 * SpireLocker — unified cross-game cosmetic vault (localStorage key "spire_locker_v1").
 * Shape: { shards, owned, equipped: { theme, trail, badge } }
 * Cosmetics only: every pack is stat-identical (see engine.gameplayStatsFor).
 */
export const LOCKER_KEY = "spire_locker_v1";

export const PACKS = Object.freeze([
  Object.freeze({ id: "standard-steel", name: "Standard Steel", price: 0, priceLabel: "Free", shardCost: 0, unlocks: ["standard-steel"], blurb: "Brushed steel plasma edge. Included for every rider." }),
  Object.freeze({ id: "obsidian-brass", name: "Obsidian & Brass", price: 1.99, priceLabel: "$1.99", shardCost: 250, unlocks: ["obsidian-brass"], blurb: "Black glass edge with brass filigree trail and a low bell slash." }),
  Object.freeze({ id: "solar-flare", name: "Solar Flare", price: 2.99, priceLabel: "$2.99", shardCost: 400, unlocks: ["solar-flare"], blurb: "Molten amber trail with ember sparks and a crackling slash." }),
  Object.freeze({ id: "cryo-prism", name: "Cryo Prism", price: 2.99, priceLabel: "$2.99", shardCost: 400, unlocks: ["cryo-prism"], blurb: "Ice-prism trail with crystal shards and a glassy chime slash." }),
  Object.freeze({ id: "spire-all-access", name: "Spire All-Access Pass", price: 7.99, priceLabel: "$7.99", shardCost: 640, unlocks: ["obsidian-brass", "solar-flare", "cryo-prism"], blurb: "Every SpireLocker cosmetic pack, across all 10 Spire games." })
]);

export const COSMETIC_IDS = Object.freeze(["standard-steel", "obsidian-brass", "solar-flare", "cryo-prism"]);

export function defaultLocker() {
  return { shards: 0, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } };
}

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || null;
}

export function normalizeLocker(raw) {
  const base = defaultLocker();
  if (!raw || typeof raw !== "object") return base;
  const shards = Number(raw.shards);
  base.shards = Number.isFinite(shards) && shards > 0 ? Math.floor(shards) : 0;
  let owned = [];
  if (Array.isArray(raw.owned)) owned = raw.owned.filter((x) => typeof x === "string");
  else if (raw.owned && typeof raw.owned === "object") owned = Object.keys(raw.owned).filter((k) => raw.owned[k]);
  const set = new Set(["standard-steel"]);
  for (const id of owned) {
    const p = getPack(id);
    if (!p) continue;
    set.add(id);
    for (const u of p.unlocks) set.add(u);
  }
  base.owned = ["standard-steel", ...PACKS.map((p) => p.id).filter((id) => id !== "standard-steel" && set.has(id)), ...owned.filter((id) => !getPack(id) && !set.has(id))];
  // keep unknown cosmetic ids owned by other Spire games intact
  for (const id of owned) if (!base.owned.includes(id)) base.owned.push(id);
  const eq = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
  for (const slot of ["theme", "trail", "badge"]) {
    const v = eq[slot];
    base.equipped[slot] = typeof v === "string" && COSMETIC_IDS.includes(v) && isOwned(base, v) ? v : "standard-steel";
  }
  return base;
}

export function isOwned(locker, cosmeticId) {
  if (cosmeticId === "standard-steel") return true;
  if (locker.owned.includes("spire-all-access")) return true;
  return locker.owned.includes(cosmeticId);
}

export function readLocker(storage) {
  try {
    const raw = storage && storage.getItem(LOCKER_KEY);
    return normalizeLocker(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultLocker();
  }
}

export function writeLocker(storage, locker) {
  const clean = normalizeLocker(locker);
  try {
    // merge with whatever another Spire game wrote, preserving unknown fields
    let prev = {};
    try { prev = JSON.parse((storage && storage.getItem(LOCKER_KEY)) || "{}") || {}; } catch { prev = {}; }
    const merged = { ...prev, shards: clean.shards, owned: clean.owned, equipped: { ...(prev.equipped || {}), ...clean.equipped } };
    storage && storage.setItem(LOCKER_KEY, JSON.stringify(merged));
  } catch {
    // storage unavailable (private mode) — keep in-memory
  }
  return clean;
}

export function addShards(locker, n) {
  const l = normalizeLocker(locker);
  l.shards += Math.max(0, Math.floor(Number(n) || 0));
  return l;
}

/** Unlock a pack with earned Spire Shards (no payment is processed in this build). */
export function unlockWithShards(locker, packId) {
  const l = normalizeLocker(locker);
  const p = getPack(packId);
  if (!p) return { ok: false, reason: "unknown-pack", locker: l };
  if (l.owned.includes(packId) || p.unlocks.every((u) => isOwned(l, u))) return { ok: false, reason: "already-owned", locker: l };
  if (l.shards < p.shardCost) return { ok: false, reason: "not-enough-shards", locker: l };
  l.shards -= p.shardCost;
  l.owned.push(packId);
  return { ok: true, locker: normalizeLocker(l) };
}

export function equip(locker, slot, cosmeticId) {
  const l = normalizeLocker(locker);
  if (!["theme", "trail", "badge"].includes(slot)) return { ok: false, reason: "bad-slot", locker: l };
  if (!COSMETIC_IDS.includes(cosmeticId)) return { ok: false, reason: "unknown-cosmetic", locker: l };
  if (!isOwned(l, cosmeticId)) return { ok: false, reason: "locked", locker: l };
  l.equipped[slot] = cosmeticId;
  return { ok: true, locker: l };
}
