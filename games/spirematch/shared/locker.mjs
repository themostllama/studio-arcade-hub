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

export const THEMES = {
  "standard-steel": {
    name: "Standard Steel",
    board: "#15191d", boardEdge: "#3a434c", cell: "#1d2329", ink: "#e8edf0", accent: "#c9d3da", glow: "#f2f6f8",
    tiles: [
      { fill: "#c9d3da", edge: "#7d8a94", glyph: "hex" },
      { fill: "#e0a33a", edge: "#8a5f16", glyph: "diamond" },
      { fill: "#4fb3a5", edge: "#22655c", glyph: "triangle" },
      { fill: "#d8584f", edge: "#7e2a25", glyph: "square" },
      { fill: "#6f8fd6", edge: "#34497e", glyph: "circle" },
      { fill: "#b9c46a", edge: "#626b2c", glyph: "cross" }
    ],
    chime: { wave: "triangle", notes: [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5], duration: 0.26, detune: 0 }
  },
  "obsidian-brass": {
    name: "Obsidian & Brass",
    board: "#0e0d0c", boardEdge: "#6b5430", cell: "#171513", ink: "#f1e4c8", accent: "#c89b4a", glow: "#f6d58a",
    tiles: [
      { fill: "#d4a64f", edge: "#7a5a1e", glyph: "hex" },
      { fill: "#8c3b2e", edge: "#4a1c15", glyph: "diamond" },
      { fill: "#3e5c50", edge: "#1d302a", glyph: "triangle" },
      { fill: "#e8dcc0", edge: "#8d8268", glyph: "square" },
      { fill: "#5a4a78", edge: "#2c2340", glyph: "circle" },
      { fill: "#a8703a", edge: "#5a3717", glyph: "cross" }
    ],
    chime: { wave: "sawtooth", notes: [220.0, 261.63, 293.66, 329.63, 392.0, 440.0], duration: 0.26, detune: -4 }
  },
  "solar-flare": {
    name: "Solar Flare",
    board: "#1a0f0a", boardEdge: "#8a3d14", cell: "#24140d", ink: "#fff1dc", accent: "#ff9a3c", glow: "#ffd27a",
    tiles: [
      { fill: "#ffb23c", edge: "#9a5a0c", glyph: "hex" },
      { fill: "#ff5a36", edge: "#8f2610", glyph: "diamond" },
      { fill: "#ffe08a", edge: "#a18234", glyph: "triangle" },
      { fill: "#d6336c", edge: "#73163a", glyph: "square" },
      { fill: "#ff8f70", edge: "#9c4530", glyph: "circle" },
      { fill: "#fff6e0", edge: "#a89a78", glyph: "cross" }
    ],
    chime: { wave: "square", notes: [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66], duration: 0.26, detune: 3 }
  },
  "cryo-prism": {
    name: "Cryo Prism",
    board: "#0a1219", boardEdge: "#2f5d78", cell: "#0f1b25", ink: "#e6f6ff", accent: "#7fd4ff", glow: "#d6f3ff",
    tiles: [
      { fill: "#9fe3ff", edge: "#3d7f9e", glyph: "hex" },
      { fill: "#4f8fd6", edge: "#234a78", glyph: "diamond" },
      { fill: "#d8f4ff", edge: "#7aa3b5", glyph: "triangle" },
      { fill: "#6fd6c4", edge: "#2b7568", glyph: "square" },
      { fill: "#b7a6f0", edge: "#5d4d96", glyph: "circle" },
      { fill: "#5f6f8a", edge: "#2c3648", glyph: "cross" }
    ],
    chime: { wave: "sine", notes: [659.25, 739.99, 830.61, 987.77, 1108.73, 1318.51], duration: 0.26, detune: 6 }
  }
};
export const TRAIL_COLORS = { "standard-steel": "#dfe7ec", "obsidian-brass": "#e0b860", "solar-flare": "#ff9a3c", "cryo-prism": "#9fe3ff" };
export const BADGE_GLYPHS = { "standard-steel": "\u2b22", "obsidian-brass": "\u2699", "solar-flare": "\u2600", "cryo-prism": "\u2744" };
export const TRAILS = Object.fromEntries(COSMETIC_IDS.map((id) => [id, { name: THEMES[id].name, color: TRAIL_COLORS[id] }]));
export const BADGES = Object.fromEntries(COSMETIC_IDS.map((id) => [id, { name: THEMES[id].name, glyph: BADGE_GLYPHS[id] }]));
export function loadLocker(storage) { return readLocker(storage); }
export function saveLocker(storage, locker) { return writeLocker(locker, storage); }
export function equip(locker, slot, id) { return equipSlot(locker, slot, id); }
export function ownedCosmetics(locker) {
  const l = normalizeLocker(locker);
  const s = new Set(COSMETIC_IDS.filter((id) => l.owned.includes(id)));
  return { themes: s, trails: s, badges: s };
}
export function gameplayProfile(_cosmeticId) {
  return { cols: 8, rows: 8, blitzMs: 60000, endlessSwaps: 30, matchScore: 20, rivetScore: 60, forgeBonus: 40, rivetClearBonus: 300 };
}
