/**
 * AeroBlade 2: Sky-Citadel — Isomorphic 3D Aerial Hoverboard & Squad Combat Engine
 * Zero external dependencies. Runs identically in browser & Node tests.
 */
import { CONTENT_ROLLOUT_PACKS, getAllPackCosmetics } from "./catalog.mjs";

export { CONTENT_ROLLOUT_PACKS };

export const BASE_WEAPONS = Object.freeze({
  "plasma-blade": Object.freeze({
    id: "plasma-blade",
    name: "Plasma Blade",
    category: "melee",
    summary: "High-voltage arc slash that slices nearby rivals & deflects incoming bolts.",
    damage: 34,
    cooldown: 0.34,
    projectileSpeed: 0,
    hitboxRadius: 12.0,
    range: 30,
    pellets: 1,
    deflects: true,
    piercing: false,
    spreadRad: 0.85,
    defaultSkin: "blade-cyan"
  }),
  "repeater-crossbow": Object.freeze({
    id: "repeater-crossbow",
    name: "Repeater Crossbow",
    category: "projectile",
    summary: "Rapid-fire feathered energy-arrow launcher for sustained aerial suppression.",
    damage: 14,
    cooldown: 0.20,
    projectileSpeed: 174,
    hitboxRadius: 3.5,
    range: 220,
    pellets: 1,
    deflects: false,
    piercing: false,
    spreadRad: 0.024,
    defaultSkin: "xbow-standard"
  }),
  "piercing-arbalest": Object.freeze({
    id: "piercing-arbalest",
    name: "Piercing Arbalest",
    category: "projectile",
    summary: "Hyper-velocity precision crossbow arbalest built for bullseye rings & airship turrets.",
    damage: 44,
    cooldown: 0.74,
    projectileSpeed: 305,
    hitboxRadius: 3.4,
    range: 310,
    pellets: 1,
    deflects: false,
    piercing: true,
    spreadRad: 0.0,
    defaultSkin: "arbalest-standard"
  }),
  "fan-crossbow": Object.freeze({
    id: "fan-crossbow",
    name: "Tri-Bolt Fan Crossbow",
    category: "projectile",
    summary: "Wide 4-arrow feathered fan-volley crossbow for aggressive close-quarters dogfights.",
    damage: 10,
    cooldown: 0.56,
    projectileSpeed: 142,
    hitboxRadius: 3.3,
    range: 130,
    pellets: 4,
    deflects: false,
    piercing: false,
    spreadRad: 0.24,
    defaultSkin: "fan-standard"
  })
});

export const WEAPON_IDS = Object.freeze(Object.keys(BASE_WEAPONS));

export const RIDERS = Object.freeze([
  Object.freeze({
    id: "zephyr", name: "Zephyr", role: "Duelist", unlockType: "free", xpCost: 0,
    hp: 110, speed: 1.08, boost: 1.06, abilityRating: 1.0,
    ability: Object.freeze({ id: "phase-overdrive", name: "Phase Overdrive", cooldown: 7.5, duration: 2.2, desc: "+35% jet surge & resets mount cooldowns." }),
    accent: "#22e5ff", tagline: "High-altitude interceptor built for twin-blade speed duels."
  }),
  Object.freeze({
    id: "aegis", name: "Aegis-7", role: "Vanguard", unlockType: "free", xpCost: 0,
    hp: 138, speed: 0.90, boost: 0.90, abilityRating: 1.0,
    ability: Object.freeze({ id: "aegis-dome", name: "Aegis Dome", cooldown: 8.5, duration: 2.5, desc: "360-degree kinetic shield absorbing incoming bolts." }),
    accent: "#f5b841", tagline: "Armored sky-bastion anchoring contested citadel canyons."
  }),
  Object.freeze({
    id: "kestrel", name: "Kestrel", role: "Skirmisher", unlockType: "free", xpCost: 0,
    hp: 105, speed: 1.12, boost: 1.08, abilityRating: 1.0,
    ability: Object.freeze({ id: "updraft-blink", name: "Updraft Blink", cooldown: 6.5, duration: 0.7, desc: "Vertical & lateral jet-blink that jolts nearby rivals." }),
    accent: "#3be8b0", tagline: "Acrobatic flanker dominating vertical air-bridge weaving."
  }),
  Object.freeze({
    id: "solis", name: "Solis", role: "Tactician", unlockType: "free", xpCost: 0,
    hp: 120, speed: 1.00, boost: 1.02, abilityRating: 1.0,
    ability: Object.freeze({ id: "tactical-lock", name: "Tactical Lock", cooldown: 8.0, duration: 3.0, desc: "Paints target weak-points for bonus precision & wingman focus." }),
    accent: "#fb923c", tagline: "Citadel scout who coordinates 2v2 wingman kill-boxes."
  }),
  Object.freeze({
    id: "valkyrie", name: "Valkyrie-X", role: "Duelist", unlockType: "xp-or-pass", xpCost: 450,
    hp: 112, speed: 1.06, boost: 1.06, abilityRating: 1.0,
    ability: Object.freeze({ id: "twin-arc-nova", name: "Twin-Arc Nova", cooldown: 8.0, duration: 1.8, desc: "Spinning twin-blade shockwave clearing bolts & stunning rivals." }),
    accent: "#f43f5e", tagline: "Elite sky-duelist forged in the upper Citadel rings."
  }),
  Object.freeze({
    id: "bastion", name: "Bastion-IX", role: "Vanguard", unlockType: "xp-or-pass", xpCost: 600,
    hp: 136, speed: 0.91, boost: 0.91, abilityRating: 1.0,
    ability: Object.freeze({ id: "citadel-bulwark", name: "Citadel Bulwark", cooldown: 8.5, duration: 2.6, desc: "Projects a forward fortress barrier for you & your Wingman." }),
    accent: "#60a5fa", tagline: "Heavy airship-breaker who shields the squad during Dreadnought runs."
  }),
  Object.freeze({
    id: "stratos", name: "Stratos", role: "Skirmisher", unlockType: "xp-or-pass", xpCost: 750,
    hp: 106, speed: 1.10, boost: 1.09, abilityRating: 1.0,
    ability: Object.freeze({ id: "slipstream-dash", name: "Slipstream Dash", cooldown: 6.5, duration: 1.5, desc: "Creates a high-speed slipstream tunnel that boosts both allies." }),
    accent: "#2dd4bf", tagline: "Supersonic tunnel-runner who turns canyons into racetracks."
  }),
  Object.freeze({
    id: "prism", name: "Prism", role: "Tactician", unlockType: "xp-or-pass", xpCost: 900,
    hp: 118, speed: 1.01, boost: 1.03, abilityRating: 1.0,
    ability: Object.freeze({ id: "holo-split", name: "Holo-Split Array", cooldown: 8.0, duration: 2.8, desc: "Refracts defensive decoy flares that confuse turret tracking." }),
    accent: "#eab308", tagline: "Optical-warfare tactician who dismantles Dreadnought batteries."
  })
]);

export const RIDER_BY_ID = Object.freeze(Object.fromEntries(RIDERS.map((r) => [r.id, r])));

export function computeRiderPowerBudget(rider) {
  const hpScore = (rider.hp / 120) * 44;
  const speedScore = rider.speed * 32;
  const boostScore = rider.boost * 16;
  const abilityScore = (rider.abilityRating ?? 1.0) * 8;
  return Math.round((hpScore + speedScore + boostScore + abilityScore) * 100) / 100;
}

const packCosmetics = getAllPackCosmetics();

const FREE_COSMETICS = Object.freeze({
  riderSkins: Object.freeze([
    Object.freeze({ id: "rider-citadel-slate", category: "riderSkin", name: "Citadel Slate Flightsuit", packId: "free", priceLabel: "Free", helmetColor: "#e2e8f0", suitColor: "#1e293b", visorColor: "#22e5ff", scarfColor: "#f97316" }),
    Object.freeze({ id: "rider-solar-vanguard", category: "riderSkin", name: "Solar Vanguard Suit", packId: "free", priceLabel: "Free", helmetColor: "#fef3c7", suitColor: "#334155", visorColor: "#f59e0b", scarfColor: "#22e5ff" })
  ]),
  boardSkins: Object.freeze([
    Object.freeze({ id: "board-titanium-delta", category: "boardSkin", name: "Titanium Delta-Wing", packId: "free", priceLabel: "Free", accent: "#22e5ff", deckColor: "#cbd5e1", trailColor: "#38bdf8", pattern: "delta-rib" }),
    Object.freeze({ id: "board-amber-glider", category: "boardSkin", name: "Solar Amber Glider", packId: "free", priceLabel: "Free", accent: "#f59e0b", deckColor: "#475569", trailColor: "#fb923c", pattern: "chevron" })
  ]),
  weaponSkins: Object.freeze([
    Object.freeze({ id: "blade-cyan", category: "weaponSkin", weaponId: "plasma-blade", name: "Standard Cyan Plasma", packId: "free", priceLabel: "Free", bladeColor: "#e0faff", glowColor: "#22e5ff", novelty: false, visualTag: "standard-blade" }),
    Object.freeze({ id: "xbow-standard", category: "weaponSkin", weaponId: "repeater-crossbow", name: "Citadel Alloy Repeater", packId: "free", priceLabel: "Free", boltColor: "#38bdf8", trailColor: "#bae6fd", novelty: false, visualTag: "standard-bolt" }),
    Object.freeze({ id: "arbalest-standard", category: "weaponSkin", weaponId: "piercing-arbalest", name: "Tungsten Arbalest", packId: "free", priceLabel: "Free", boltColor: "#f59e0b", trailColor: "#fde68a", novelty: false, visualTag: "standard-lance" }),
    Object.freeze({ id: "fan-standard", category: "weaponSkin", weaponId: "fan-crossbow", name: "Composite Fan-Bow", packId: "free", priceLabel: "Free", boltColor: "#34d399", trailColor: "#a7f3d0", novelty: false, visualTag: "standard-fan" })
  ])
});

export const COSMETIC_CATALOG = Object.freeze({
  riderSkins: Object.freeze([...FREE_COSMETICS.riderSkins, ...packCosmetics.riderSkins]),
  boardSkins: Object.freeze([...FREE_COSMETICS.boardSkins, ...packCosmetics.boardSkins]),
  weaponSkins: Object.freeze([...FREE_COSMETICS.weaponSkins, ...packCosmetics.weaponSkins])
});

export const DEFAULT_LOADOUT = Object.freeze({
  riderId: "zephyr",
  wingmanId: "solis",
  leftWeapon: "plasma-blade",
  rightWeapon: "repeater-crossbow",
  riderSkinId: "rider-citadel-slate",
  boardSkinId: "board-titanium-delta",
  leftWeaponSkinId: "blade-cyan",
  rightWeaponSkinId: "xbow-standard"
});

export function isTwinBladeLoadout(loadout) {
  return loadout?.leftWeapon === "plasma-blade" && loadout?.rightWeapon === "plasma-blade";
}

export function resolveWeaponStats(weaponId, skinId) {
  const base = BASE_WEAPONS[weaponId] || BASE_WEAPONS["repeater-crossbow"];
  const skin =
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === skinId && s.weaponId === base.id) ||
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === base.defaultSkin) ||
    COSMETIC_CATALOG.weaponSkins[0];
  return {
    id: base.id,
    name: base.name,
    category: base.category,
    damage: base.damage,
    cooldown: base.cooldown,
    projectileSpeed: base.projectileSpeed,
    hitboxRadius: base.hitboxRadius,
    range: base.range,
    pellets: base.pellets,
    deflects: base.deflects,
    piercing: base.piercing,
    spreadRad: base.spreadRad,
    skin
  };
}

export function validateLoadout(raw = {}) {
  const riderId = RIDER_BY_ID[raw.riderId] ? raw.riderId : DEFAULT_LOADOUT.riderId;
  let wingmanId = RIDER_BY_ID[raw.wingmanId] ? raw.wingmanId : DEFAULT_LOADOUT.wingmanId;
  if (wingmanId === riderId) wingmanId = RIDERS.find((r) => r.id !== riderId).id;
  const leftWeapon = BASE_WEAPONS[raw.leftWeapon] ? raw.leftWeapon : DEFAULT_LOADOUT.leftWeapon;
  const rightWeapon = BASE_WEAPONS[raw.rightWeapon] ? raw.rightWeapon : DEFAULT_LOADOUT.rightWeapon;
  const riderSkinId = COSMETIC_CATALOG.riderSkins.some((s) => s.id === raw.riderSkinId) ? raw.riderSkinId : DEFAULT_LOADOUT.riderSkinId;
  const boardSkinId = COSMETIC_CATALOG.boardSkins.some((s) => s.id === raw.boardSkinId) ? raw.boardSkinId : DEFAULT_LOADOUT.boardSkinId;
  const leftWeaponSkinId = COSMETIC_CATALOG.weaponSkins.some((s) => s.id === raw.leftWeaponSkinId && s.weaponId === leftWeapon) ? raw.leftWeaponSkinId : BASE_WEAPONS[leftWeapon].defaultSkin;
  const rightWeaponSkinId = COSMETIC_CATALOG.weaponSkins.some((s) => s.id === raw.rightWeaponSkinId && s.weaponId === rightWeapon) ? raw.rightWeaponSkinId : BASE_WEAPONS[rightWeapon].defaultSkin;
  return { riderId, wingmanId, leftWeapon, rightWeapon, riderSkinId, boardSkinId, leftWeaponSkinId, rightWeaponSkinId };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const CAMPAIGN_ARENAS = Object.freeze([
  Object.freeze({ id: "citadel-approach", code: "C1", name: "Sky-Citadel Canyon Approach", kind: "dreadnought-raid", skyPalette: "dawn-citadel", rivals: 2, hasDreadnought: true, turretCount: 3, precisionRings: 0, timeLimit: 110, desc: "2v2 squad raid with your Wingman against an escort pair and a 3-turret Dreadnought Airship." }),
  Object.freeze({ id: "tunnel-slalom", code: "C2", name: "Boost-Tunnel Precision Run", kind: "precision", skyPalette: "azure-spire", rivals: 1, hasDreadnought: false, turretCount: 0, precisionRings: 6, timeLimit: 85, desc: "Thread crossbow bullseye shots through 6 elevated canyon rings while riding boost-tunnels." }),
  Object.freeze({ id: "airbridge-clash", code: "C3", name: "Twin Air-Bridge Dogfight", kind: "squad-duel", skyPalette: "amber-storm", rivals: 3, hasDreadnought: false, turretCount: 0, precisionRings: 0, timeLimit: 95, desc: "Multi-tier vertical dogfight weaving above and beneath floating Citadel air-bridges." }),
  Object.freeze({ id: "updraft-bastion", code: "C4", name: "Updraft Bastion Siege", kind: "dreadnought-raid", skyPalette: "cobalt-zenith", rivals: 2, hasDreadnought: true, turretCount: 4, precisionRings: 0, timeLimit: 120, desc: "Ride swirling wind updrafts to strike all 4 weak-point turrets on the Siege Dreadnought." }),
  Object.freeze({ id: "crown-bullseye", code: "C5", name: "Citadel Crown Precision", kind: "precision", skyPalette: "dawn-citadel", rivals: 2, hasDreadnought: false, turretCount: 0, precisionRings: 8, timeLimit: 95, desc: "High-speed crossbow precision course across upper floating islands under rival pressure." }),
  Object.freeze({ id: "sovereign-flagship", code: "C6", name: "Sovereign Dreadnought Finale", kind: "dreadnought-raid", skyPalette: "amber-storm", rivals: 3, hasDreadnought: true, turretCount: 4, precisionRings: 0, timeLimit: 135, desc: "Full 2v2 + Flagship Airship climax at the apex of Sky-Citadel." })
]);

export const PRECISION_EXPANSION_TRIALS = Object.freeze([
  Object.freeze({ id: "trial-needle-spire", code: "P1", name: "Trial I: Needle Spire Canyon", kind: "precision", skyPalette: "azure-spire", rivals: 1, hasDreadnought: false, turretCount: 0, precisionRings: 8, ringRadius: 11.5, timeLimit: 80, expansionPack: "pack-4-precision-master" }),
  Object.freeze({ id: "trial-updraft-slalom", code: "P2", name: "Trial II: Updraft Wind Slalom", kind: "precision", skyPalette: "cobalt-zenith", rivals: 1, hasDreadnought: false, turretCount: 0, precisionRings: 9, ringRadius: 10.5, timeLimit: 85, expansionPack: "pack-4-precision-master" }),
  Object.freeze({ id: "trial-bridge-gauntlet", code: "P3", name: "Trial III: Collapsed Air-Bridge", kind: "precision", skyPalette: "amber-storm", rivals: 2, hasDreadnought: false, turretCount: 0, precisionRings: 10, ringRadius: 10.0, timeLimit: 90, expansionPack: "pack-4-precision-master" }),
  Object.freeze({ id: "trial-citadel-crown", code: "P4", name: "Trial IV: Citadel Crown Bullseye", kind: "precision", skyPalette: "dawn-citadel", rivals: 2, hasDreadnought: false, turretCount: 0, precisionRings: 12, ringRadius: 9.5, timeLimit: 95, expansionPack: "pack-4-precision-master" })
]);

export function generateDailyArena(dateStr = new Date().toISOString().slice(0, 10)) {
  const rng = mulberry32(hashSeed("aeroblade2-daily-" + dateStr));
  const palettes = ["dawn-citadel", "azure-spire", "amber-storm", "cobalt-zenith"];
  const hasDreadnought = rng() > 0.35;
  return {
    id: "daily-" + dateStr,
    code: "DAILY",
    name: "Daily Citadel Raid (" + dateStr + ")",
    kind: hasDreadnought ? "dreadnought-raid" : "precision",
    skyPalette: palettes[Math.floor(rng() * palettes.length)],
    rivals: 2 + Math.floor(rng() * 2),
    hasDreadnought,
    turretCount: hasDreadnought ? 3 + Math.floor(rng() * 2) : 0,
    precisionRings: hasDreadnought ? 0 : 7,
    timeLimit: 115,
    seed: hashSeed("ab2-" + dateStr)
  };
}

function buildCitadelGeometry(arena, seed) {
  const rng = mulberry32(seed);
  const monoliths = [
    { id: "m-left-near", x: -94, y: 12, z: 155, w: 28, h: 120, d: 30, tier: 1 },
    { id: "m-right-near", x: 96, y: 16, z: 165, w: 30, h: 128, d: 32, tier: 1 },
    { id: "m-left-mid", x: -116, y: 36, z: 285, w: 36, h: 152, d: 36, tier: 2 },
    { id: "m-right-mid", x: 118, y: 40, z: 295, w: 36, h: 156, d: 36, tier: 2 },
    { id: "m-center-far", x: 0, y: 48, z: 430, w: 46, h: 170, d: 44, tier: 3 }
  ];
  const airBridges = [
    { id: "ab-1", x1: -80, x2: 82, y: 24, z: 160, width: 16, thickness: 5 },
    { id: "ab-2", x1: -102, x2: 104, y: 112, z: 290, width: 18, thickness: 6 }
  ];
  const boostTunnels = [
    { id: "bt-1", x: -46, y: 36, z: 115, radius: 14, boostImpulse: 58, triggeredCooldown: 0 },
    { id: "bt-2", x: -38, y: 46, z: 195, radius: 14, boostImpulse: 58, triggeredCooldown: 0 },
    { id: "bt-3", x: 46, y: 60, z: 225, radius: 14, boostImpulse: 62, triggeredCooldown: 0 }
  ];
  const updrafts = [
    { id: "up-1", x: -48, yMin: 5, yMax: 120, z: 130, radius: 22, liftForce: 54 },
    { id: "up-2", x: 50, yMin: 5, yMax: 130, z: 220, radius: 24, liftForce: 58 }
  ];
  const rings = [];
  const ringCount = arena.precisionRings || 0;
  const baseRadius = arena.ringRadius || 13.0;
  for (let i = 0; i < ringCount; i++) {
    rings.push({
      id: "ring-" + (i + 1),
      x: (rng() - 0.5) * 110,
      y: 28 + rng() * 68,
      z: 105 + i * 36,
      radius: baseRadius,
      hit: false,
      bullseye: false
    });
  }
  return { monoliths, airBridges, boostTunnels, updrafts, rings };
}

function createDreadnought(turretCount = 3, waveLevel = 1) {
  const hpScale = 1 + (waveLevel - 1) * 0.25;
  const layouts = [
    { id: "turret-port", label: "Port Flak", ox: -42, oy: -4, oz: -14 },
    { id: "turret-starboard", label: "Starboard Rail", ox: 42, oy: -4, oz: -14 },
    { id: "turret-ventral", label: "Ventral Pulse", ox: 0, oy: -18, oz: -22 },
    { id: "turret-dorsal", label: "Dorsal Spire", ox: 0, oy: 18, oz: -6 }
  ];
  const turrets = layouts.slice(0, Math.max(3, Math.min(4, turretCount))).map((t, idx) => ({
    ...t,
    hp: Math.round(70 * hpScale),
    maxHp: Math.round(70 * hpScale),
    alive: true,
    fireCd: 1.4 + idx * 0.55,
    hitFlash: 0
  }));
  return {
    id: "dreadnought-w" + waveLevel,
    name: waveLevel === 1 ? "Citadel Dreadnought" : "Sovereign Dreadnought Mk." + waveLevel,
    x: 0, y: 74, z: 235, vx: 14,
    hullWidth: 112, hullHeight: 34, hullDepth: 74,
    turrets,
    coreHp: Math.round(120 * hpScale),
    coreMaxHp: Math.round(120 * hpScale),
    coreExposed: false,
    alive: true,
    hitFlash: 0
  };
}

function makeFighter({ id, team, isPlayer, isWingman, riderId, loadout, x, y, z }) {
  const rider = RIDER_BY_ID[riderId] || RIDERS[0];
  const cleanLoadout = validateLoadout({ ...loadout, riderId: rider.id });
  return {
    id, team, isPlayer: !!isPlayer, isWingman: !!isWingman,
    riderId: rider.id, riderName: rider.name, role: rider.role, accent: rider.accent,
    loadout: cleanLoadout, twinBlade: isTwinBladeLoadout(cleanLoadout),
    x, y, z, vx: 0, vy: 0, vz: 0, bank: 0, pitch: 0,
    hp: rider.hp, maxHp: rider.hp, speedMult: rider.speed, boostMult: rider.boost,
    alive: true, leftCd: 0, rightCd: 0, spinCd: 0, spinTimer: 0,
    abilityCd: 0, abilityTimer: 0, boostTimer: 0, shieldActive: false,
    hitFlash: 0, slashAnimLeft: 0, slashAnimRight: 0
  };
}

export function createMatchState({ mode = "campaign", arenaIndex = 0, loadout = DEFAULT_LOADOUT, dateStr, bossWave = 1 } = {}) {
  const cleanLoadout = validateLoadout(loadout);
  let arena;
  if (mode === "daily") {
    arena = generateDailyArena(dateStr);
  } else if (mode === "precision-expansion") {
    arena = PRECISION_EXPANSION_TRIALS[arenaIndex % PRECISION_EXPANSION_TRIALS.length];
  } else if (mode === "boss-rush") {
    arena = {
      id: "boss-rush-w" + bossWave,
      code: "BR" + bossWave,
      name: "Boss Rush Wave " + bossWave,
      kind: "boss-rush",
      skyPalette: bossWave % 2 === 1 ? "amber-storm" : "cobalt-zenith",
      rivals: 2,
      hasDreadnought: true,
      turretCount: Math.min(4, 2 + bossWave),
      precisionRings: 0,
      timeLimit: 130
    };
  } else if (mode === "endless") {
    arena = { id: "endless-citadel", code: "END", name: "Endless Sky-Citadel Clash", kind: "endless", skyPalette: "dawn-citadel", rivals: 2, hasDreadnought: false, turretCount: 0, precisionRings: 0, timeLimit: 999 };
  } else {
    arena = CAMPAIGN_ARENAS[arenaIndex % CAMPAIGN_ARENAS.length];
  }
  const seed = arena.seed || hashSeed("ab2-" + mode + "-" + arena.id + "-" + bossWave);
  const geo = buildCitadelGeometry(arena, seed);
  const player = makeFighter({ id: "player", team: "ally", isPlayer: true, isWingman: false, riderId: cleanLoadout.riderId, loadout: cleanLoadout, x: 0, y: 42, z: 0 });
  const wingman = makeFighter({ id: "wingman", team: "ally", isPlayer: false, isWingman: true, riderId: cleanLoadout.wingmanId, loadout: { riderId: cleanLoadout.wingmanId, leftWeapon: "plasma-blade", rightWeapon: "repeater-crossbow" }, x: -24, y: 48, z: 26 });
  const rivalRiders = RIDERS.filter((r) => r.id !== player.riderId && r.id !== wingman.riderId);
  const rivals = [];
  for (let i = 0; i < (arena.rivals || 2); i++) {
    const rr = rivalRiders[i % rivalRiders.length];
    rivals.push(makeFighter({
      id: "rival-" + (i + 1), team: "enemy", isPlayer: false, isWingman: false, riderId: rr.id,
      loadout: { riderId: rr.id, leftWeapon: i % 2 === 0 ? "plasma-blade" : "fan-crossbow", rightWeapon: i % 2 === 0 ? "repeater-crossbow" : "piercing-arbalest" },
      x: (i - (arena.rivals - 1) / 2) * 56, y: 44 + (i % 2) * 16, z: 145 + i * 32
    }));
  }
  return {
    mode, arena, arenaIndex, bossWave, elapsed: 0, timeLeft: arena.timeLimit || 110,
    score: 0, combo: 0, comboTimer: 0, status: "playing",
    wingmanOrder: "focus", wingmanCalloutTimer: 0, wingmanCalloutText: "WINGMAN READY — FOCUS TARGET",
    fighters: [player, wingman, ...rivals],
    dreadnought: arena.hasDreadnought ? createDreadnought(arena.turretCount || 3, bossWave) : null,
    projectiles: [], particles: [], events: [],
    monoliths: geo.monoliths, airBridges: geo.airBridges, boostTunnels: geo.boostTunnels, updrafts: geo.updrafts, rings: geo.rings,
    tunnelsBoosted: 0, updraftsRidden: 0, turretsDestroyed: 0, rivalsDowned: 0, boltsDeflected: 0, ringsCleared: 0, rngState: seed
  };
}

export function setWingmanOrder(st, order) {
  const clean = order === "guard" ? "guard" : "focus";
  st.wingmanOrder = clean;
  st.wingmanCalloutTimer = 3.0;
  st.wingmanCalloutText = clean === "guard" ? "WINGMAN: GUARDING YOUR FLANK" : "WINGMAN: FOCUSING PRIMARY TARGET";
  st.events.push({ type: "wingman-order", order: clean });
  return clean;
}

export function fireMount(st, fighterId, side = "left", aimOffset = { dx: 0, dy: 0 }) {
  const f = st.fighters.find((x) => x.id === fighterId && x.alive);
  if (!f || st.status !== "playing") return false;
  const isLeft = side === "left";
  if (isLeft && f.leftCd > 0) return false;
  if (!isLeft && f.rightCd > 0) return false;
  const weaponId = isLeft ? f.loadout.leftWeapon : f.loadout.rightWeapon;
  const skinId = isLeft ? f.loadout.leftWeaponSkinId : f.loadout.rightWeaponSkinId;
  const stats = resolveWeaponStats(weaponId, skinId);
  if (isLeft) { f.leftCd = stats.cooldown; f.slashAnimLeft = stats.category === "melee" ? 0.24 : 0.14; }
  else { f.rightCd = stats.cooldown; f.slashAnimRight = stats.category === "melee" ? 0.24 : 0.14; }
  const forwardZ = f.team === "ally" ? 1 : -1;
  if (stats.category === "melee") {
    const hitRange = stats.range * (f.twinBlade ? 1.25 : 1.0);
    for (const p of st.projectiles) {
      if (p.team === f.team || !p.alive) continue;
      if (Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) <= hitRange + 8) {
        p.team = f.team; p.ownerId = f.id; p.vz = -p.vz * 1.35; p.vx = -p.vx * 0.6; p.deflected = true;
        if (f.team === "ally") { st.boltsDeflected++; st.score += 75; }
        st.events.push({ type: "deflect", by: f.id });
      }
    }
    for (const target of st.fighters) {
      if (target.team === f.team || !target.alive) continue;
      if (Math.hypot(target.x - f.x, target.y - f.y, target.z - f.z) <= hitRange + 6) {
        applyDamageToFighter(st, target, stats.damage, f);
      }
    }
    if (f.team === "ally" && st.dreadnought && st.dreadnought.alive) {
      hitDreadnoughtAtPoint(st, f.x, f.y, f.z + 18, hitRange, stats.damage, f);
    }
    st.events.push({ type: "slash", fighterId: f.id, side, twin: f.twinBlade });
    return true;
  }
  const pellets = stats.pellets || 1;
  const mountX = f.x + (isLeft ? -7 : 7);
  for (let i = 0; i < pellets; i++) {
    const spreadIndex = pellets === 1 ? 0 : (i / (pellets - 1) - 0.5) * 2;
    const angle = spreadIndex * stats.spreadRad;
    st.projectiles.push({
      id: "proj-" + st.elapsed.toFixed(3) + "-" + i,
      ownerId: f.id, team: f.team, weaponId: stats.id, skin: stats.skin,
      x: mountX, y: f.y + 1, z: f.z + forwardZ * 8,
      vx: (aimOffset.dx || 0) * 65 + Math.sin(angle) * stats.projectileSpeed,
      vy: (aimOffset.dy || 0) * 45,
      vz: forwardZ * Math.cos(angle) * stats.projectileSpeed,
      damage: stats.damage, radius: stats.hitboxRadius, piercing: stats.piercing,
      distanceTraveled: 0, maxRange: stats.range, alive: true, deflected: false
    });
  }
  st.events.push({ type: "fire", fighterId: f.id, weaponId: stats.id, side });
  return true;
}

export function triggerSpinDodge(st, fighterId) {
  const f = st.fighters.find((x) => x.id === fighterId && x.alive);
  if (!f || f.spinCd > 0 || st.status !== "playing") return false;
  f.spinCd = 2.1; f.spinTimer = 0.45;
  if (f.twinBlade) {
    for (const p of st.projectiles) {
      if (p.team === f.team || !p.alive) continue;
      if (Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) <= 36) {
        p.team = f.team; p.vz = -p.vz * 1.4;
        if (f.team === "ally") { st.boltsDeflected++; st.score += 90; }
      }
    }
  }
  st.events.push({ type: "spin", fighterId: f.id, twinBlade: f.twinBlade });
  return true;
}

export function triggerRiderAbility(st, fighterId) {
  const f = st.fighters.find((x) => x.id === fighterId && x.alive);
  if (!f || f.abilityCd > 0 || st.status !== "playing") return false;
  const rider = RIDER_BY_ID[f.riderId] || RIDERS[0];
  f.abilityCd = rider.ability.cooldown; f.abilityTimer = rider.ability.duration;
  if (rider.role === "Vanguard") f.shieldActive = true;
  else if (rider.role === "Duelist") { f.leftCd = 0; f.rightCd = 0; f.boostTimer = Math.max(f.boostTimer, 1.8); }
  else if (rider.role === "Skirmisher") { f.vy += 28; f.boostTimer = Math.max(f.boostTimer, 1.4); }
  st.events.push({ type: "ability", fighterId: f.id, abilityId: rider.ability.id });
  return true;
}

function applyDamageToFighter(st, target, amount, attacker) {
  if (!target.alive || target.spinTimer > 0) return;
  if (target.shieldActive) amount = Math.round(amount * 0.35);
  target.hp = Math.max(0, target.hp - amount);
  target.hitFlash = 0.22;
  if (attacker && attacker.team === "ally") {
    st.combo++; st.comboTimer = 3.5;
    st.score += Math.round(amount * (1 + Math.min(st.combo, 10) * 0.1));
  }
  if (target.hp <= 0) {
    target.alive = false;
    if (target.team === "enemy") { st.rivalsDowned++; st.score += 350; st.events.push({ type: "ko", targetId: target.id, by: attacker?.id || "ally" }); }
    else if (target.isPlayer) { st.status = "defeat"; st.events.push({ type: "defeat" }); }
  }
}

function hitDreadnoughtAtPoint(st, px, py, pz, radius, damage) {
  const dn = st.dreadnought;
  if (!dn || !dn.alive) return false;
  let aliveTurrets = 0;
  for (const t of dn.turrets) {
    if (!t.alive) continue;
    aliveTurrets++;
    const tx = dn.x + t.ox, ty = dn.y + t.oy, tz = dn.z + t.oz;
    if (Math.hypot(px - tx, py - ty, pz - tz) <= radius + 16) {
      t.hp = Math.max(0, t.hp - damage); t.hitFlash = 0.22;
      st.score += Math.round(damage * 2.2); st.combo++; st.comboTimer = 3.5;
      if (t.hp <= 0) { t.alive = false; st.turretsDestroyed++; st.score += 500; st.events.push({ type: "turret-destroyed", turretId: t.id, label: t.label }); }
      if (dn.turrets.every((x) => !x.alive)) { dn.coreExposed = true; st.events.push({ type: "dreadnought-core-exposed" }); }
      return true;
    }
  }
  if (aliveTurrets === 0 || dn.coreExposed) {
    if (Math.hypot(px - dn.x, py - dn.y, pz - dn.z) <= radius + 28) {
      dn.coreHp = Math.max(0, dn.coreHp - damage); dn.hitFlash = 0.24; st.score += Math.round(damage * 3);
      if (dn.coreHp <= 0) { dn.alive = false; st.score += 1500; st.events.push({ type: "dreadnought-destroyed", name: dn.name }); }
      return true;
    }
  }
  return false;
}

function stepWingmanAI(st, wingman, player, dt) {
  if (!wingman || !wingman.alive) return;
  let targetX = player.x - 22, targetY = player.y + 6, targetZ = player.z + 20, fireTarget = null;
  if (st.wingmanOrder === "guard") {
    const angle = st.elapsed * 2.2;
    targetX = player.x + Math.cos(angle) * 20;
    targetY = player.y + 6 + Math.sin(angle * 1.4) * 5;
    targetZ = player.z + 16;
    for (const p of st.projectiles) {
      if (p.team === "enemy" && p.alive && Math.hypot(p.x - player.x, p.y - player.y, p.z - player.z) < 42) {
        fireMount(st, wingman.id, "left"); break;
      }
    }
    fireTarget = st.fighters.find((f) => f.team === "enemy" && f.alive);
  } else {
    const enemy = st.fighters.filter((f) => f.team === "enemy" && f.alive).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0];
    if (enemy) { targetX = enemy.x + Math.sin(st.elapsed * 2.0) * 18; targetY = enemy.y + 4; targetZ = Math.max(player.z + 12, enemy.z - 42); fireTarget = enemy; }
    else if (st.dreadnought && st.dreadnought.alive) {
      const at = st.dreadnought.turrets.find((t) => t.alive);
      targetX = st.dreadnought.x + (at ? at.ox : 0); targetY = st.dreadnought.y + (at ? at.oy : 0); targetZ = st.dreadnought.z - 68;
      fireTarget = { x: targetX, y: targetY, z: st.dreadnought.z };
    }
  }
  const speed = 58 * wingman.speedMult;
  wingman.vx += (Math.max(-1, Math.min(1, (targetX - wingman.x) / 20)) * speed - wingman.vx) * Math.min(1, dt * 4.5);
  wingman.vy += (Math.max(-1, Math.min(1, (targetY - wingman.y) / 16)) * speed * 0.7 - wingman.vy) * Math.min(1, dt * 4.5);
  wingman.vz += (Math.max(-1, Math.min(1, (targetZ - wingman.z) / 24)) * speed - wingman.vz) * Math.min(1, dt * 4.0);
  wingman.x += wingman.vx * dt;
  wingman.y = Math.max(12, Math.min(125, wingman.y + wingman.vy * dt));
  wingman.z += wingman.vz * dt;
  wingman.bank = Math.max(-0.55, Math.min(0.55, wingman.vx / 70));
  if (fireTarget && wingman.rightCd <= 0) {
    fireMount(st, wingman.id, "right", { dx: Math.max(-0.5, Math.min(0.5, (fireTarget.x - wingman.x) / 90)), dy: Math.max(-0.4, Math.min(0.4, (fireTarget.y - wingman.y) / 90)) });
  }
}

export function stepMatch(st, dt, input = {}) {
  if (st.status !== "playing") return st;
  const stepDt = Math.max(0.001, Math.min(0.05, dt));
  st.elapsed += stepDt;
  st.timeLeft = Math.max(0, st.timeLeft - stepDt);
  st.events.length = 0;
  if (st.wingmanCalloutTimer > 0) st.wingmanCalloutTimer = Math.max(0, st.wingmanCalloutTimer - stepDt);
  if (st.comboTimer > 0) { st.comboTimer = Math.max(0, st.comboTimer - stepDt); if (st.comboTimer === 0) st.combo = 0; }
  const player = st.fighters[0];
  const wingman = st.fighters[1];
  for (const f of st.fighters) {
    f.leftCd = Math.max(0, f.leftCd - stepDt); f.rightCd = Math.max(0, f.rightCd - stepDt);
    f.spinCd = Math.max(0, f.spinCd - stepDt); f.spinTimer = Math.max(0, f.spinTimer - stepDt);
    f.abilityCd = Math.max(0, f.abilityCd - stepDt); f.abilityTimer = Math.max(0, f.abilityTimer - stepDt);
    f.boostTimer = Math.max(0, f.boostTimer - stepDt); f.hitFlash = Math.max(0, f.hitFlash - stepDt);
    f.slashAnimLeft = Math.max(0, f.slashAnimLeft - stepDt); f.slashAnimRight = Math.max(0, f.slashAnimRight - stepDt);
    if (f.abilityTimer <= 0) f.shieldActive = false;
  }
  if (player.alive) {
    const moveX = Math.max(-1, Math.min(1, input.moveX || 0));
    const moveY = Math.max(-1, Math.min(1, input.moveY || 0));
    const moveZ = Math.max(-1, Math.min(1, input.moveZ || 0));
    const boostFactor = player.boostTimer > 0 ? 1.45 * player.boostMult : 1.0;
    const baseSpeed = 68 * player.speedMult * boostFactor;
    player.vx += (moveX * baseSpeed - player.vx) * Math.min(1, stepDt * 7.5);
    player.vy += (moveY * baseSpeed * 0.72 - player.vy) * Math.min(1, stepDt * 7.0);
    player.vz += ((22 + moveZ * 38) * boostFactor - player.vz) * Math.min(1, stepDt * 5.0);
    for (const u of st.updrafts) {
      const horiz = Math.hypot(player.x - u.x, player.z - u.z);
      if (horiz <= u.radius && player.y >= u.yMin && player.y <= u.yMax) {
        player.vy += u.liftForce * stepDt * 2.2;
        if (!u._counted) { u._counted = true; st.updraftsRidden++; st.score += 60; st.events.push({ type: "updraft", updraftId: u.id }); }
      } else if (horiz > u.radius + 10) u._counted = false;
    }
    for (const bt of st.boostTunnels) {
      bt.triggeredCooldown = Math.max(0, bt.triggeredCooldown - stepDt);
      if (Math.hypot(player.x - bt.x, player.y - bt.y, player.z - bt.z) <= bt.radius + 5 && bt.triggeredCooldown <= 0) {
        bt.triggeredCooldown = 2.0; player.boostTimer = Math.max(player.boostTimer, 1.8); player.vz += bt.boostImpulse;
        st.tunnelsBoosted++; st.score += 120; st.events.push({ type: "boost-tunnel", tunnelId: bt.id });
      }
    }
    player.x = Math.max(-130, Math.min(130, player.x + player.vx * stepDt));
    player.y = Math.max(12, Math.min(128, player.y + player.vy * stepDt));
    player.z += player.vz * stepDt;
    if (player.z > 390) {
      const shift = 340; player.z -= shift;
      for (const f of st.fighters) if (f !== player) f.z -= shift;
      for (const p of st.projectiles) p.z -= shift;
      if (st.dreadnought) st.dreadnought.z = Math.max(160, st.dreadnought.z - shift * 0.35);
    }
    player.bank = Math.max(-0.62, Math.min(0.62, player.vx / 68));
    player.pitch = Math.max(-0.4, Math.min(0.4, player.vy / 65));
    if (input.fireLeft) fireMount(st, player.id, "left", { dx: moveX * 0.2, dy: moveY * 0.2 });
    if (input.fireRight) fireMount(st, player.id, "right", { dx: moveX * 0.2, dy: moveY * 0.2 });
    if (input.spin) triggerSpinDodge(st, player.id);
    if (input.ability) triggerRiderAbility(st, player.id);
  }
  stepWingmanAI(st, wingman, player, stepDt);
  for (let i = 2; i < st.fighters.length; i++) {
    const r = st.fighters[i];
    if (!r.alive) continue;
    const phase = st.elapsed * (0.9 + i * 0.2) + i * 1.7;
    const desiredX = Math.sin(phase) * 62, desiredY = 42 + Math.cos(phase * 1.3) * 24, desiredZ = player.z + 115 + (i % 2) * 38;
    r.vx += ((desiredX - r.x) * 1.8 - r.vx) * Math.min(1, stepDt * 3.5);
    r.vy += ((desiredY - r.y) * 1.6 - r.vy) * Math.min(1, stepDt * 3.5);
    r.vz += ((desiredZ - r.z) * 1.4 - r.vz) * Math.min(1, stepDt * 3.0);
    r.x += r.vx * stepDt; r.y = Math.max(14, Math.min(120, r.y + r.vy * stepDt)); r.z += r.vz * stepDt;
    r.bank = Math.max(-0.5, Math.min(0.5, r.vx / 65));
    if (r.rightCd <= 0 && Math.abs(r.z - player.z) < 210) {
      fireMount(st, r.id, "right", { dx: Math.max(-0.35, Math.min(0.35, (player.x - r.x) / 160)), dy: Math.max(-0.3, Math.min(0.3, (player.y - r.y) / 160)) });
    }
  }
  if (st.dreadnought && st.dreadnought.alive) {
    const dn = st.dreadnought;
    dn.hitFlash = Math.max(0, dn.hitFlash - stepDt);
    dn.x += dn.vx * stepDt;
    if (dn.x > 42) dn.vx = -Math.abs(dn.vx);
    if (dn.x < -42) dn.vx = Math.abs(dn.vx);
    dn.z = Math.max(player.z + 145, Math.min(player.z + 235, dn.z));
    for (const t of dn.turrets) {
      if (!t.alive) continue;
      t.hitFlash = Math.max(0, t.hitFlash - stepDt);
      t.fireCd -= stepDt;
      if (t.fireCd <= 0) {
        t.fireCd = 2.4;
        const tx = dn.x + t.ox, ty = dn.y + t.oy, tz = dn.z + t.oz;
        const dist = Math.max(1, Math.hypot(player.x - tx, player.y - ty, player.z - tz));
        const spd = 128;
        st.projectiles.push({
          id: "dn-" + t.id + "-" + st.elapsed.toFixed(2), ownerId: dn.id, team: "enemy", weaponId: "dreadnought-turret",
          skin: { boltColor: "#fb7185", trailColor: "#fda4af", visualTag: "flak-orb" },
          x: tx, y: ty, z: tz, vx: ((player.x - tx) / dist) * spd, vy: ((player.y - ty) / dist) * spd, vz: ((player.z - tz) / dist) * spd,
          damage: 12, radius: 4.5, piercing: false, distanceTraveled: 0, maxRange: 320, alive: true
        });
      }
    }
  }
  for (const p of st.projectiles) {
    if (!p.alive) continue;
    const dx = p.vx * stepDt, dy = p.vy * stepDt, dz = p.vz * stepDt;
    p.x += dx; p.y += dy; p.z += dz; p.distanceTraveled += Math.hypot(dx, dy, dz);
    if (p.distanceTraveled >= p.maxRange) { p.alive = false; continue; }
    if (p.team === "ally" && st.rings.length > 0) {
      for (const ring of st.rings) {
        if (ring.hit) continue;
        const d = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
        if (d <= ring.radius + p.radius) {
          ring.hit = true; ring.bullseye = d <= ring.radius * 0.45;
          st.ringsCleared++; st.score += ring.bullseye ? 450 : 250;
          st.events.push({ type: "ring-hit", ringId: ring.id, bullseye: ring.bullseye });
          if (!p.piercing) { p.alive = false; break; }
        }
      }
    }
    if (!p.alive) continue;
    if (p.team === "ally" && st.dreadnought && st.dreadnought.alive) {
      if (hitDreadnoughtAtPoint(st, p.x, p.y, p.z, p.radius, p.damage) && !p.piercing) { p.alive = false; continue; }
    }
    for (const f of st.fighters) {
      if (!f.alive || f.team === p.team) continue;
      if (Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) <= p.radius + 9.5) {
        const attacker = st.fighters.find((x) => x.id === p.ownerId);
        applyDamageToFighter(st, f, p.damage, attacker);
        if (!p.piercing) { p.alive = false; break; }
      }
    }
  }
  st.projectiles = st.projectiles.filter((p) => p.alive);
  const enemiesAlive = st.fighters.some((f) => f.team === "enemy" && f.alive);
  const dreadnoughtAlive = !!(st.dreadnought && st.dreadnought.alive);
  if (st.arena.kind === "precision") {
    if (st.rings.length > 0 && st.rings.every((r) => r.hit)) { st.status = "victory"; st.score += Math.round(st.timeLeft * 15); st.events.push({ type: "victory" }); }
  } else if (st.mode === "endless") {
    if (!enemiesAlive) {
      const wave = Math.floor(st.rivalsDowned / 2) + 1;
      const rr = RIDERS[wave % RIDERS.length];
      st.fighters.push(makeFighter({ id: "rival-endless-" + wave + "-" + st.fighters.length, team: "enemy", isPlayer: false, isWingman: false, riderId: rr.id, loadout: { riderId: rr.id, leftWeapon: "plasma-blade", rightWeapon: "repeater-crossbow" }, x: wave % 2 === 0 ? -45 : 45, y: 48, z: player.z + 150 }));
    }
  } else if (!enemiesAlive && !dreadnoughtAlive) {
    st.status = "victory"; st.score += Math.round(st.timeLeft * 12); st.events.push({ type: "victory" });
  }
  if (st.status === "playing" && st.timeLeft <= 0) { st.status = "defeat"; st.events.push({ type: "timeout" }); }
  return st;
}

export function formatShareCard(st) {
  const player = st.fighters[0];
  const badge = st.status === "victory" ? "CITADEL CLEARED" : "SKY-RAID COMPLETE";
  return [
    "AEROBLADE 2: SKY-CITADEL — " + badge,
    "Stage: " + st.arena.name + " (" + st.arena.code + ")",
    "Squad: " + player.riderName + " + " + (st.fighters[1]?.riderName || "Solo") + " (" + st.wingmanOrder.toUpperCase() + ")",
    "Score: " + st.score + " | Turrets: " + st.turretsDestroyed + " | Rivals: " + st.rivalsDowned + " | Deflects: " + st.boltsDeflected,
    "Loadout: " + player.loadout.leftWeapon + " + " + player.loadout.rightWeapon + (player.twinBlade ? " [TWIN-BLADE]" : "")
  ].join("\n");
}
