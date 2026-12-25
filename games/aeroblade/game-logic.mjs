/**
 * AeroBlade (Aero / Arrow Blade) — Isomorphic 3D Aerial Hoverboard-Glider Combat Engine
 * Zero external dependencies. Runs identically in browser & Node tests.
 */

export const BASE_WEAPONS = Object.freeze({
  "plasma-blade": Object.freeze({
    id: "plasma-blade",
    name: "Plasma Blade",
    category: "melee",
    summary: "High-voltage arc slash that slices nearby rivals & deflects incoming energy bolts.",
    damage: 34,
    cooldown: 0.34,
    projectileSpeed: 0,
    hitboxRadius: 11.5,
    range: 28,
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
    summary: "Rapid-fire mid-range feathered energy-arrow launcher for sustained aerial suppression.",
    damage: 14,
    cooldown: 0.20,
    projectileSpeed: 168,
    hitboxRadius: 3.4,
    range: 200,
    pellets: 1,
    deflects: false,
    piercing: false,
    spreadRad: 0.025,
    defaultSkin: "xbow-standard"
  }),
  "piercing-arbalest": Object.freeze({
    id: "piercing-arbalest",
    name: "Piercing Arbalest",
    category: "projectile",
    summary: "Hyper-velocity precision crossbow arbalest built for long-range bullseye & tower-switch shots.",
    damage: 42,
    cooldown: 0.76,
    projectileSpeed: 295,
    hitboxRadius: 3.2,
    range: 285,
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
    projectileSpeed: 138,
    hitboxRadius: 3.2,
    range: 120,
    pellets: 4,
    deflects: false,
    piercing: false,
    spreadRad: 0.24,
    defaultSkin: "fan-standard"
  })
});

export const WEAPON_IDS = Object.freeze(Object.keys(BASE_WEAPONS));

/**
 * 6 Balanced Overwatch/Rivals-lite Hoverboard Riders
 * 4 Free Core Riders + 2 Unlockable Featured Riders (earnable via XP OR optional Unlock Pass).
 * Every rider shares the exact same balanced competitive power budget (~100).
 */
export const RIDERS = Object.freeze([
  Object.freeze({
    id: "zephyr",
    name: "Zephyr",
    role: "Duelist",
    unlockType: "free",
    xpCost: 0,
    hp: 110,
    speed: 1.08,
    boost: 1.06,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "phase-overdrive",
      name: "Phase Overdrive",
      cooldown: 7.5,
      duration: 2.2,
      desc: "Instant jet surge (+35% speed) and clears mount cooldowns."
    }),
    accent: "#22e5ff",
    tagline: "High-altitude interceptor built for twin-blade speed duels."
  }),
  Object.freeze({
    id: "aegis",
    name: "Aegis-7",
    role: "Vanguard",
    unlockType: "free",
    xpCost: 0,
    hp: 138,
    speed: 0.90,
    boost: 0.90,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "aegis-dome",
      name: "Aegis Dome",
      cooldown: 8.5,
      duration: 2.4,
      desc: "Projects a 360-degree energy barrier that absorbs incoming bolts."
    }),
    accent: "#f5b841",
    tagline: "Armored sky-bastion that anchors contested tower corridors."
  }),
  Object.freeze({
    id: "kestrel",
    name: "Kestrel",
    role: "Skirmisher",
    unlockType: "free",
    xpCost: 0,
    hp: 105,
    speed: 1.12,
    boost: 1.08,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "updraft-blink",
      name: "Updraft Blink",
      cooldown: 6.5,
      duration: 0.6,
      desc: "Vertical + lateral jet-blink that shocks nearby rivals."
    }),
    accent: "#3be8b0",
    tagline: "Acrobatic flanker who dominates vertical tower-weaving."
  }),
  Object.freeze({
    id: "solis",
    name: "Solis",
    role: "Tactician",
    unlockType: "free",
    xpCost: 0,
    hp: 120,
    speed: 1.00,
    boost: 1.02,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "target-beacon",
      name: "Target Lock Beacon",
      cooldown: 7.0,
      duration: 3.5,
      desc: "Marks nearest rival or bullseye for +20% crit window and radar lock."
    }),
    accent: "#ff8c42",
    tagline: "Precision aerospace archer who punishes exposed gliders."
  }),
  Object.freeze({
    id: "valkyrie",
    name: "Valkyrie-X",
    role: "Duelist",
    unlockType: "xp-or-pass",
    xpCost: 350,
    hp: 115,
    speed: 1.05,
    boost: 1.04,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "solar-dive",
      name: "Solar Dive-Slash",
      cooldown: 7.5,
      duration: 0.85,
      desc: "Forward jet-lunge releasing a high-energy shockwave burst."
    }),
    accent: "#ff3355",
    tagline: "Featured Sky-Ace — earnable via 350 Arcade XP or Hero Pass."
  }),
  Object.freeze({
    id: "prism",
    name: "Prism",
    role: "Tactician",
    unlockType: "xp-or-pass",
    xpCost: 350,
    hp: 125,
    speed: 0.98,
    boost: 1.00,
    abilityRating: 1.0,
    ability: Object.freeze({
      id: "holo-decoy",
      name: "Holo-Decoy",
      cooldown: 8.0,
      duration: 3.2,
      desc: "Launches a decoy hoverboard silhouette that draws rival fire."
    }),
    accent: "#4cc9f0",
    tagline: "Featured Mirage Pilot — earnable via 350 Arcade XP or Hero Pass."
  })
]);

export function computeRiderPowerBudget(rider) {
  const hpNorm = (rider.hp / 120) * 40;
  const spdNorm = rider.speed * 32;
  const bstNorm = rider.boost * 18;
  const abNorm = rider.abilityRating * 10;
  return Number((hpNorm + spdNorm + bstNorm + abNorm).toFixed(2));
}

/**
 * 3-Category Purely Cosmetic Monetization Armory (100% Stat-Identical)
 */
export const COSMETIC_CATALOG = Object.freeze({
  packMeta: Object.freeze({
    packName: "Novelty Sky-Armory Pack",
    priceLabel: "$2.99 Cosmetic Novelty Pack — Zero Stat Advantage",
    heroPassLabel: "$2.99 Optional Hero Instant-Unlock Pass (All Riders Also Earnable via XP)",
    fairPlayGuarantee: "Every cosmetic skin shares 100% identical damage, cooldown, speed, range, and hitbox stats with its free base weapon."
  }),
  riderSkins: Object.freeze([
    { id: "rider-standard", name: "Titanium Flightsuit", tier: "free", suitColor: "#dce3ec", visorColor: "#22e5ff", scarfColor: "#ff6b2b" },
    { id: "rider-solar-ace", name: "Solar-Gold Ace", tier: "cosmetic-pack", suitColor: "#f5b841", visorColor: "#0c1a2b", scarfColor: "#ff3355" },
    { id: "rider-carbon", name: "Midnight Carbon", tier: "cosmetic-pack", suitColor: "#1d2633", visorColor: "#3be8b0", scarfColor: "#22e5ff" },
    { id: "rider-cloudrunner", name: "Sunset Cloud-Runner", tier: "cosmetic-pack", suitColor: "#e87a41", visorColor: "#fff4d6", scarfColor: "#22e5ff" }
  ]),
  boardSkins: Object.freeze([
    { id: "board-titanium", name: "Anodized Titanium", tier: "free", hullColor: "#dce3ec", trimColor: "#22e5ff", trailColor: "#22e5ff", wingStyle: "delta" },
    { id: "board-copper", name: "Sunset Copper", tier: "cosmetic-pack", hullColor: "#c97a4b", trimColor: "#f5b841", trailColor: "#ff8c42", wingStyle: "swept" },
    { id: "board-stealth", name: "Apex Stealth", tier: "cosmetic-pack", hullColor: "#1c2430", trimColor: "#ff3355", trailColor: "#ff3355", wingStyle: "razor" },
    { id: "board-aurora", name: "Aurora Prism-Trail", tier: "cosmetic-pack", hullColor: "#eef4fb", trimColor: "#3be8b0", trailColor: "#3be8b0", wingStyle: "twin-fin" }
  ]),
  weaponSkins: Object.freeze([
    // Plasma Blade skins
    { id: "blade-cyan", weaponId: "plasma-blade", name: "Standard Cyan Blade", tier: "free", style: "standard", primaryColor: "#22e5ff", secondaryColor: "#ffffff", sfxVariant: "blade-std" },
    { id: "blade-candy", weaponId: "plasma-blade", name: "Neon Candy-Blade", tier: "cosmetic-pack", novelty: true, style: "candy-stripe", primaryColor: "#ff477e", secondaryColor: "#fff275", sfxVariant: "blade-candy" },
    { id: "blade-origami", weaponId: "plasma-blade", name: "Origami Katana", tier: "cosmetic-pack", novelty: true, style: "origami-fold", primaryColor: "#f8f9fa", secondaryColor: "#ff6b2b", sfxVariant: "blade-origami" },
    // Repeater Crossbow skins
    { id: "xbow-standard", weaponId: "repeater-crossbow", name: "Standard Feather-Bolt", tier: "free", style: "arrow-bolt", primaryColor: "#22e5ff", secondaryColor: "#a8f3ff", sfxVariant: "xbow-std" },
    { id: "xbow-candy", weaponId: "repeater-crossbow", name: "Neon Candy-Bolt Bow", tier: "cosmetic-pack", novelty: true, style: "candy-bolt", primaryColor: "#ff477e", secondaryColor: "#3be8b0", sfxVariant: "xbow-candy" },
    // Piercing Arbalest skins
    { id: "arbalest-standard", weaponId: "piercing-arbalest", name: "Standard Aero-Arbalest", tier: "free", style: "pierce-arrow", primaryColor: "#f5b841", secondaryColor: "#ffffff", sfxVariant: "arbalest-std" },
    { id: "arbalest-harpoon", weaponId: "piercing-arbalest", name: "Brass Harpoon Bow", tier: "cosmetic-pack", novelty: true, style: "harpoon", primaryColor: "#d49a3a", secondaryColor: "#dce3ec", sfxVariant: "arbalest-harpoon" },
    // Tri-Bolt Fan Crossbow skins
    { id: "fan-standard", weaponId: "fan-crossbow", name: "Standard Tri-Feather", tier: "free", style: "fan-arrow", primaryColor: "#ff6b2b", secondaryColor: "#ffd166", sfxVariant: "fan-std" },
    { id: "fan-origami", weaponId: "fan-crossbow", name: "Origami Dart Bow", tier: "cosmetic-pack", novelty: true, style: "origami-dart", primaryColor: "#f8f9fa", secondaryColor: "#3be8b0", sfxVariant: "fan-origami" }
  ])
});

export const DEFAULT_LOADOUT = Object.freeze({
  riderId: "zephyr",
  leftWeapon: "plasma-blade",
  rightWeapon: "repeater-crossbow",
  riderSkin: "rider-standard",
  boardSkin: "board-titanium",
  leftWeaponSkin: "blade-cyan",
  rightWeaponSkin: "xbow-standard"
});

export function getWeaponSkinsFor(weaponId) {
  return COSMETIC_CATALOG.weaponSkins.filter((s) => s.weaponId === weaponId);
}

/**
 * Resolves effective gameplay stats for any weapon + cosmetic skin.
 * Enforces 100% stat parity: cosmetic skin NEVER alters any combat number.
 */
export function resolveWeaponStats(weaponId, skinId) {
  const base = BASE_WEAPONS[weaponId] || BASE_WEAPONS["plasma-blade"];
  const validSkin =
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === skinId && s.weaponId === base.id) ||
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === base.defaultSkin);
  return {
    weaponId: base.id,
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
    skin: validSkin
  };
}

export function isTwinBladeLoadout(loadout) {
  return loadout?.leftWeapon === "plasma-blade" && loadout?.rightWeapon === "plasma-blade";
}

export function validateLoadout(raw = {}) {
  const rider = RIDERS.find((r) => r.id === raw.riderId) || RIDERS[0];
  const leftWeapon = BASE_WEAPONS[raw.leftWeapon] ? raw.leftWeapon : DEFAULT_LOADOUT.leftWeapon;
  const rightWeapon = BASE_WEAPONS[raw.rightWeapon] ? raw.rightWeapon : DEFAULT_LOADOUT.rightWeapon;
  const riderSkin = COSMETIC_CATALOG.riderSkins.find((s) => s.id === raw.riderSkin)?.id || DEFAULT_LOADOUT.riderSkin;
  const boardSkin = COSMETIC_CATALOG.boardSkins.find((s) => s.id === raw.boardSkin)?.id || DEFAULT_LOADOUT.boardSkin;
  const leftWeaponSkin =
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === raw.leftWeaponSkin && s.weaponId === leftWeapon)?.id ||
    BASE_WEAPONS[leftWeapon].defaultSkin;
  const rightWeaponSkin =
    COSMETIC_CATALOG.weaponSkins.find((s) => s.id === raw.rightWeaponSkin && s.weaponId === rightWeapon)?.id ||
    BASE_WEAPONS[rightWeapon].defaultSkin;

  return {
    riderId: rider.id,
    leftWeapon,
    rightWeapon,
    riderSkin,
    boardSkin,
    leftWeaponSkin,
    rightWeaponSkin
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 6-Arena Solo Campaign — mixes Aerial Duelist arenas, dedicated Precision-Shot levels, and Boss showdowns
 */
export const CAMPAIGN_ARENAS = Object.freeze([
  { id: 1, kind: "duel", name: "Helios Spire Approach", parSec: 45, enemies: 3, targets: 0, boss: false, skyTint: "#e87a41", towerCount: 6, desc: "Warm-up canyon around the sunlit Helios telemetry towers." },
  { id: 2, kind: "precision", name: "Stratos Bullseye Corridor", parSec: 48, enemies: 1, targets: 6, boss: false, skyTint: "#d96b38", towerCount: 7, desc: "Precision-Shot Stage: thread crossbow bolts through sky-rings to shatter 6 moving bullseyes & tower switches." },
  { id: 3, kind: "boss", name: "Valkyrie Overlook", parSec: 60, enemies: 3, targets: 0, boss: true, bossName: "Crimson Wing", skyTint: "#c85a32", towerCount: 8, desc: "Mid-campaign aerial boss duel against a twin-blade rival." },
  { id: 4, kind: "duel", name: "Cirrus Reactor Shelf", parSec: 64, enemies: 5, targets: 0, boss: false, skyTint: "#e08e45", towerCount: 8, desc: "High-wind cloud deck with long-range Piercing Arbalest snipers." },
  { id: 5, kind: "precision", name: "Titanium Precision Archway", parSec: 58, enemies: 2, targets: 8, boss: false, skyTint: "#cf6839", towerCount: 9, desc: "Precision-Shot Stage: bank through tight titanium arches to hit 8 high-speed bullseyes & weak-point relays." },
  { id: 6, kind: "boss", name: "Apex Zenith Crown", parSec: 85, enemies: 4, targets: 0, boss: true, bossName: "Archon-IX", skyTint: "#f5b841", towerCount: 10, desc: "Final high-altitude championship showdown above the sunset horizon." }
]);

export function generateDailyArena(dateStr = new Date().toISOString().slice(0, 10)) {
  const seed = hashString(`aeroblade-daily-${dateStr}`);
  const rng = mulberry32(seed);
  const prefixes = ["Solar", "Aether", "Zenith", "Stratos", "Cobalt", "Horizon", "Nimbus", "Apex"];
  const nouns = ["Spire", "Canyon", "Citadel", "Corridor", "Crown", "Arch", "Shelf", "Array"];
  const name = `${prefixes[Math.floor(rng() * prefixes.length)]} ${nouns[Math.floor(rng() * nouns.length)]}`;
  const enemyCount = 3 + Math.floor(rng() * 3);
  const targetCount = rng() > 0.5 ? 4 : 0;
  const hasBoss = rng() > 0.4;
  const towerCount = 6 + Math.floor(rng() * 4);
  const enemyLoadouts = [];
  for (let i = 0; i < enemyCount; i++) {
    const w = WEAPON_IDS[Math.floor(rng() * WEAPON_IDS.length)];
    enemyLoadouts.push({
      weapon: w,
      x: (rng() - 0.5) * 200,
      y: 26 + rng() * 64,
      z: 85 + rng() * 130
    });
  }
  return {
    date: dateStr,
    seed,
    kind: targetCount > 0 ? "precision" : "duel",
    name,
    parSec: 55 + enemyCount * 5 + targetCount * 3,
    enemies: enemyCount,
    targets: targetCount,
    boss: hasBoss,
    bossName: hasBoss ? `Daily Ace ${dateStr.slice(5)}` : null,
    towerCount,
    enemyLoadouts
  };
}

export function generateSkyTowers(seed, count = 7) {
  const rng = mulberry32(seed);
  const towers = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + rng() * 0.35;
    const dist = 105 + rng() * 150;
    towers.push({
      id: `tower-${i}`,
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      radius: 14 + rng() * 12,
      height: 115 + rng() * 105,
      beaconPhase: rng() * Math.PI * 2
    });
  }
  const rings = [];
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + 0.35;
    rings.push({
      id: `ring-${i}`,
      x: Math.cos(angle) * 90,
      y: 44 + (i % 2) * 24,
      z: Math.sin(angle) * 90,
      radius: 18,
      cooldown: 0
    });
  }
  return { towers, rings };
}

function generatePrecisionTargets(seed, count, towers) {
  const rng = mulberry32(seed ^ 0x51a7c3d1);
  const targets = [];
  for (let i = 0; i < count; i++) {
    const isSwitch = i % 3 === 2 && towers[i % towers.length];
    if (isSwitch) {
      const tw = towers[i % towers.length];
      targets.push({
        id: `target-${i + 1}`,
        kind: "switch",
        baseX: tw.x,
        baseY: Math.min(95, tw.height - 14),
        baseZ: tw.z - tw.radius - 4,
        x: tw.x,
        y: Math.min(95, tw.height - 14),
        z: tw.z - tw.radius - 4,
        radius: 10.5,
        ampX: 0,
        ampY: 0,
        phase: 0,
        speed: 0,
        alive: true
      });
    } else {
      const bx = (rng() - 0.5) * 165;
      const by = 34 + rng() * 52;
      const bz = 35 + i * 24 + rng() * 25;
      targets.push({
        id: `target-${i + 1}`,
        kind: "bullseye",
        baseX: bx,
        baseY: by,
        baseZ: bz,
        x: bx,
        y: by,
        z: bz,
        radius: 11,
        ampX: 18 + rng() * 20,
        ampY: 6 + rng() * 10,
        phase: rng() * Math.PI * 2,
        speed: 1.1 + rng() * 0.9,
        alive: true
      });
    }
  }
  return targets;
}

function makeFighter({ id, isPlayer, team, loadout, x, y, z, yaw = 0, isBoss = false, aiWeapon = null }) {
  const clean = validateLoadout(loadout);
  const rider = RIDERS.find((r) => r.id === clean.riderId) || RIDERS[0];
  const maxHp = isBoss ? Math.round(rider.hp * 2.15) : rider.hp;
  const left = aiWeapon ? resolveWeaponStats(aiWeapon, BASE_WEAPONS[aiWeapon].defaultSkin) : resolveWeaponStats(clean.leftWeapon, clean.leftWeaponSkin);
  const right = aiWeapon ? resolveWeaponStats(aiWeapon, BASE_WEAPONS[aiWeapon].defaultSkin) : resolveWeaponStats(clean.rightWeapon, clean.rightWeaponSkin);
  const twinBlade = !aiWeapon && isTwinBladeLoadout(clean);

  return {
    id,
    isPlayer,
    isBoss,
    team,
    rider,
    loadout: clean,
    twinBlade,
    leftStats: left,
    rightStats: right,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
    roll: 0,
    hp: maxHp,
    maxHp,
    alive: true,
    leftCd: 0,
    rightCd: 0,
    spinCd: 0,
    spinTimer: 0,
    abilityCd: 0,
    abilityTimer: 0,
    shieldActive: false,
    markedTimer: 0,
    slashFx: 0,
    slashSide: "both",
    trail: [],
    aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
    aiFireTimer: 0.9 + Math.random() * 0.8
  };
}

export function createMatchState({
  mode = "campaign",
  arenaIndex = 0,
  dateStr = new Date().toISOString().slice(0, 10),
  loadout = DEFAULT_LOADOUT,
  p2Loadout = null,
  endlessWave = 1
} = {}) {
  let arena;
  let seed;
  if (mode === "daily") {
    arena = generateDailyArena(dateStr);
    seed = arena.seed;
  } else if (mode === "endless") {
    seed = hashString(`aeroblade-endless-${endlessWave}`);
    arena = {
      id: endlessWave,
      kind: endlessWave % 2 === 0 ? "precision" : "duel",
      name: `Endless Sky Wave ${endlessWave}`,
      parSec: 50 + endlessWave * 8,
      enemies: 3 + Math.min(5, endlessWave),
      targets: endlessWave % 2 === 0 ? 4 : 0,
      boss: endlessWave % 3 === 0,
      bossName: endlessWave % 3 === 0 ? `Wave-${endlessWave} Dreadwing` : null,
      towerCount: 7
    };
  } else if (mode === "duel2p") {
    seed = hashString("aeroblade-2p-duel");
    arena = {
      id: 0,
      kind: "duel",
      name: "Twin-Spire 2P Arena",
      parSec: 90,
      enemies: 1,
      targets: 0,
      boss: false,
      towerCount: 6
    };
  } else {
    arena = CAMPAIGN_ARENAS[Math.max(0, Math.min(CAMPAIGN_ARENAS.length - 1, arenaIndex))];
    seed = hashString(`aeroblade-campaign-${arena.id}`);
  }

  const { towers, rings } = generateSkyTowers(seed, arena.towerCount || 7);
  const precisionTargets = arena.targets > 0 ? generatePrecisionTargets(seed, arena.targets, towers) : [];

  const player1 = makeFighter({
    id: "p1",
    isPlayer: true,
    team: "alpha",
    loadout,
    x: 0,
    y: 48,
    z: -85,
    yaw: 0
  });

  const fighters = [player1];

  if (mode === "duel2p") {
    const p2 = makeFighter({
      id: "p2",
      isPlayer: true,
      team: "beta",
      loadout: p2Loadout || {
        riderId: "valkyrie",
        leftWeapon: "repeater-crossbow",
        rightWeapon: "plasma-blade",
        riderSkin: "rider-solar-ace",
        boardSkin: "board-stealth",
        leftWeaponSkin: "xbow-candy",
        rightWeaponSkin: "blade-candy"
      },
      x: 0,
      y: 48,
      z: 85,
      yaw: Math.PI
    });
    fighters.push(p2);
  } else {
    const rng = mulberry32(seed ^ 0x9e3779b9);
    const count = arena.enemies || 0;
    for (let i = 0; i < count; i++) {
      const preset = arena.enemyLoadouts?.[i];
      const w = preset?.weapon || WEAPON_IDS[Math.floor(rng() * WEAPON_IDS.length)];
      const rider = RIDERS[Math.floor(rng() * RIDERS.length)];
      const ang = (i / Math.max(1, count)) * Math.PI * 1.4 - Math.PI * 0.7;
      fighters.push(
        makeFighter({
          id: `rival-${i + 1}`,
          isPlayer: false,
          team: "beta",
          loadout: {
            riderId: rider.id,
            leftWeapon: w,
            rightWeapon: w,
            riderSkin: COSMETIC_CATALOG.riderSkins[i % COSMETIC_CATALOG.riderSkins.length].id,
            boardSkin: COSMETIC_CATALOG.boardSkins[(i + 1) % COSMETIC_CATALOG.boardSkins.length].id
          },
          x: preset ? preset.x : Math.sin(ang) * 95,
          y: preset ? preset.y : 36 + rng() * 44,
          z: preset ? preset.z : 65 + Math.cos(ang) * 65,
          yaw: Math.PI,
          aiWeapon: w
        })
      );
    }
    if (arena.boss) {
      fighters.push(
        makeFighter({
          id: "boss-1",
          isPlayer: false,
          isBoss: true,
          team: "beta",
          loadout: {
            riderId: "valkyrie",
            leftWeapon: "plasma-blade",
            rightWeapon: "piercing-arbalest",
            riderSkin: "rider-carbon",
            boardSkin: "board-stealth"
          },
          x: 0,
          y: 64,
          z: 135,
          yaw: Math.PI
        })
      );
    }
  }

  return {
    mode,
    arenaIndex,
    dateStr,
    endlessWave,
    arena,
    towers,
    rings,
    precisionTargets,
    fighters,
    projectiles: [],
    effects: [],
    decoys: [],
    elapsed: 0,
    score: 0,
    deflections: 0,
    targetsHit: 0,
    ringShots: 0,
    kills: 0,
    combo: 0,
    comboTimer: 0,
    status: "playing",
    winner: null,
    events: []
  };
}

function forwardVec(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: Math.cos(yaw) * cp
  };
}

export function fireMount(state, fighter, side) {
  if (!fighter.alive || state.status !== "playing") return false;
  const isLeft = side === "left";
  if (isLeft && fighter.leftCd > 0) return false;
  if (!isLeft && fighter.rightCd > 0) return false;

  const stats = isLeft ? fighter.leftStats : fighter.rightStats;
  const twinBonus = fighter.twinBlade && stats.category === "melee";
  if (isLeft) fighter.leftCd = stats.cooldown;
  else fighter.rightCd = stats.cooldown;

  const fwd = forwardVec(fighter.yaw, fighter.pitch);

  if (stats.category === "melee") {
    fighter.slashFx = 0.28;
    fighter.slashSide = twinBonus ? "twin" : side;
    const slashRange = twinBonus ? stats.range * 1.25 : stats.range;

    let deflectedCount = 0;
    for (const p of state.projectiles) {
      if (p.team === fighter.team || p.dead) continue;
      const dist = Math.hypot(p.x - fighter.x, p.y - fighter.y, p.z - fighter.z);
      if (dist <= slashRange + p.radius) {
        p.team = fighter.team;
        p.ownerId = fighter.id;
        p.vx = fwd.x * Math.max(185, Math.hypot(p.vx, p.vy, p.vz) * 1.25);
        p.vy = fwd.y * 185;
        p.vz = fwd.z * Math.max(185, Math.hypot(p.vx, p.vy, p.vz) * 1.25);
        p.life = 1.6;
        p.deflected = true;
        deflectedCount++;
        if (fighter.id === "p1") {
          state.deflections++;
          state.score += 75;
        }
        state.effects.push({ type: "deflect", x: p.x, y: p.y, z: p.z, color: stats.skin.primaryColor, life: 0.35, maxLife: 0.35 });
      }
    }

    for (const target of state.fighters) {
      if (target.team === fighter.team || !target.alive) continue;
      if (Math.hypot(target.x - fighter.x, target.y - fighter.y, target.z - fighter.z) <= slashRange + 8) {
        applyDamage(state, target, fighter, stats.damage);
      }
    }

    // Melee can also slice close-range precision targets/switches
    for (const pt of state.precisionTargets) {
      if (!pt.alive) continue;
      if (Math.hypot(pt.x - fighter.x, pt.y - fighter.y, pt.z - fighter.z) <= slashRange + pt.radius) {
        hitPrecisionTarget(state, pt, fighter, false);
      }
    }

    state.effects.push({
      type: twinBonus ? "twin-slash" : "slash",
      x: fighter.x + fwd.x * 8,
      y: fighter.y + fwd.y * 4,
      z: fighter.z + fwd.z * 8,
      color: stats.skin.primaryColor,
      secondaryColor: stats.skin.secondaryColor,
      style: stats.skin.style,
      life: 0.28,
      maxLife: 0.28
    });
    state.events.push({ type: "fire", fighterId: fighter.id, weaponId: stats.weaponId, sfx: stats.skin.sfxVariant, deflectedCount, twin: twinBonus });
    return true;
  }

  // Crossbow energy-arrow / feathered bolt launchers
  const lateralOffset = isLeft ? -4.5 : 4.5;
  const rightX = Math.cos(fighter.yaw);
  const rightZ = -Math.sin(fighter.yaw);

  for (let i = 0; i < stats.pellets; i++) {
    const spreadOffset = stats.pellets > 1 ? ((i / (stats.pellets - 1)) - 0.5) * stats.spreadRad : 0;
    const dir = forwardVec(fighter.yaw + spreadOffset, fighter.pitch);
    state.projectiles.push({
      id: `proj-${state.elapsed.toFixed(3)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: fighter.id,
      team: fighter.team,
      weaponId: stats.weaponId,
      skinStyle: stats.skin.style,
      color: stats.skin.primaryColor,
      secondaryColor: stats.skin.secondaryColor,
      x: fighter.x + rightX * lateralOffset + dir.x * 6,
      y: fighter.y + dir.y * 4,
      z: fighter.z + rightZ * lateralOffset + dir.z * 6,
      vx: dir.x * stats.projectileSpeed,
      vy: dir.y * stats.projectileSpeed,
      vz: dir.z * stats.projectileSpeed,
      damage: stats.damage,
      radius: stats.hitboxRadius,
      piercing: stats.piercing,
      threadedRing: false,
      life: stats.range / stats.projectileSpeed,
      dead: false,
      deflected: false
    });
  }
  state.events.push({ type: "fire", fighterId: fighter.id, weaponId: stats.weaponId, sfx: stats.skin.sfxVariant });
  return true;
}

function hitPrecisionTarget(state, pt, attacker, threadedRing) {
  pt.alive = false;
  if (attacker && attacker.id === "p1") {
    state.targetsHit++;
    state.combo++;
    state.comboTimer = 5.5;
    if (threadedRing) state.ringShots++;
    const bonus = (pt.kind === "switch" ? 180 : 150) * (threadedRing ? 2 : 1) + state.combo * 25;
    state.score += bonus;
  }
  state.effects.push({ type: "bullseye", x: pt.x, y: pt.y, z: pt.z, color: threadedRing ? "#3be8b0" : "#f5b841", life: 0.45, maxLife: 0.45 });
  state.events.push({ type: "bullseye", targetId: pt.id, threadedRing });
}

export function triggerSpinDodge(state, fighter) {
  if (!fighter.alive || fighter.spinCd > 0 || state.status !== "playing") return false;
  fighter.spinCd = 2.0;
  fighter.spinTimer = 0.45;
  const fwd = forwardVec(fighter.yaw, fighter.pitch);
  fighter.vx += fwd.x * 58 * fighter.rider.boost;
  fighter.vz += fwd.z * 58 * fighter.rider.boost;

  if (fighter.twinBlade) {
    fighter.leftCd = 0;
    fireMount(state, fighter, "left");
  }
  state.events.push({ type: "spin", fighterId: fighter.id, twin: fighter.twinBlade });
  return true;
}

export function triggerRiderAbility(state, fighter) {
  if (!fighter.alive || fighter.abilityCd > 0 || state.status !== "playing") return false;
  const ab = fighter.rider.ability;
  fighter.abilityCd = ab.cooldown;
  fighter.abilityTimer = ab.duration;

  if (ab.id === "phase-overdrive") {
    fighter.leftCd = 0;
    fighter.rightCd = 0;
  } else if (ab.id === "aegis-dome") {
    fighter.shieldActive = true;
  } else if (ab.id === "updraft-blink") {
    fighter.y = Math.min(130, fighter.y + 22);
    const fwd = forwardVec(fighter.yaw, 0);
    fighter.x += fwd.x * 28;
    fighter.z += fwd.z * 28;
    for (const t of state.fighters) {
      if (t.team !== fighter.team && t.alive && Math.hypot(t.x - fighter.x, t.y - fighter.y, t.z - fighter.z) < 38) {
        applyDamage(state, t, fighter, 18);
      }
    }
  } else if (ab.id === "target-beacon") {
    let best = null;
    let bestD = Infinity;
    for (const t of state.fighters) {
      if (t.team !== fighter.team && t.alive) {
        const d = Math.hypot(t.x - fighter.x, t.y - fighter.y, t.z - fighter.z);
        if (d < bestD) { bestD = d; best = t; }
      }
    }
    if (best) best.markedTimer = ab.duration;
  } else if (ab.id === "solar-dive") {
    const fwd = forwardVec(fighter.yaw, fighter.pitch);
    fighter.vx += fwd.x * 95;
    fighter.vz += fwd.z * 95;
    for (const t of state.fighters) {
      if (t.team !== fighter.team && t.alive && Math.hypot(t.x - fighter.x, t.y - fighter.y, t.z - fighter.z) < 42) {
        applyDamage(state, t, fighter, 26);
      }
    }
  } else if (ab.id === "holo-decoy") {
    state.decoys.push({
      team: fighter.team,
      x: fighter.x,
      y: fighter.y,
      z: fighter.z,
      life: ab.duration
    });
  }

  state.effects.push({
    type: "ability",
    x: fighter.x,
    y: fighter.y,
    z: fighter.z,
    color: fighter.rider.accent,
    life: 0.45,
    maxLife: 0.45
  });
  state.events.push({ type: "ability", fighterId: fighter.id, abilityId: ab.id });
  return true;
}

function applyDamage(state, target, attacker, rawAmount) {
  if (!target.alive) return;
  if (target.shieldActive || target.spinTimer > 0.15) {
    state.effects.push({ type: "block", x: target.x, y: target.y, z: target.z, color: "#f5b841", life: 0.25, maxLife: 0.25 });
    return;
  }
  const mult = target.markedTimer > 0 ? 1.2 : 1.0;
  const dmg = Math.round(rawAmount * mult);
  target.hp = Math.max(0, target.hp - dmg);
  state.effects.push({ type: "hit", x: target.x, y: target.y, z: target.z, color: "#ff3355", life: 0.26, maxLife: 0.26 });

  if (target.hp <= 0) {
    target.alive = false;
    state.effects.push({ type: "ko", x: target.x, y: target.y, z: target.z, color: "#f5b841", life: 0.65, maxLife: 0.65 });
    if (attacker && attacker.id === "p1") {
      state.kills++;
      state.combo++;
      state.comboTimer = 5.0;
      state.score += (target.isBoss ? 500 : 200) + state.combo * 40;
    }
    state.events.push({ type: "ko", targetId: target.id, attackerId: attacker?.id || null });
  }
}

export function stepMatch(state, dt, inputs = {}) {
  if (state.status !== "playing") return state;
  const step = Math.min(0.05, Math.max(0.001, dt));
  state.elapsed += step;
  state.events = [];

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - step);
    if (state.comboTimer === 0) state.combo = 0;
  }

  for (const d of state.decoys) d.life -= step;
  state.decoys = state.decoys.filter((d) => d.life > 0);

  for (const ring of state.rings) {
    if (ring.cooldown > 0) ring.cooldown = Math.max(0, ring.cooldown - step);
  }

  // Animate moving precision bullseyes
  for (const pt of state.precisionTargets) {
    if (!pt.alive || pt.speed === 0) continue;
    pt.x = pt.baseX + Math.sin(state.elapsed * pt.speed + pt.phase) * pt.ampX;
    pt.y = pt.baseY + Math.cos(state.elapsed * pt.speed * 0.8 + pt.phase) * pt.ampY;
  }

  for (const f of state.fighters) {
    if (!f.alive) continue;
    f.leftCd = Math.max(0, f.leftCd - step);
    f.rightCd = Math.max(0, f.rightCd - step);
    f.spinCd = Math.max(0, f.spinCd - step);
    f.spinTimer = Math.max(0, f.spinTimer - step);
    f.abilityCd = Math.max(0, f.abilityCd - step);
    f.abilityTimer = Math.max(0, f.abilityTimer - step);
    f.markedTimer = Math.max(0, f.markedTimer - step);
    f.slashFx = Math.max(0, f.slashFx - step);
    if (f.abilityTimer <= 0) f.shieldActive = false;

    const overdrive = f.rider.ability.id === "phase-overdrive" && f.abilityTimer > 0 ? 1.35 : 1.0;
    const baseCruise = 54 * f.rider.speed * overdrive;

    if (f.isPlayer) {
      const inp = inputs[f.id] || {};
      const steerX = Math.max(-1, Math.min(1, inp.steerX || 0));
      const steerY = Math.max(-1, Math.min(1, inp.steerY || 0));

      f.yaw += steerX * 2.15 * step;
      f.pitch = Math.max(-0.55, Math.min(0.55, f.pitch * 0.88 + steerY * 0.36));
      f.roll = f.roll * 0.84 - steerX * 0.42;

      const fwd = forwardVec(f.yaw, f.pitch);
      const thrust = inp.brake ? 0.55 : inp.boost ? 1.35 : 1.0;
      f.vx = f.vx * 0.86 + fwd.x * baseCruise * thrust * 0.14;
      f.vy = f.vy * 0.84 + (fwd.y * baseCruise + steerY * 26) * 0.16;
      f.vz = f.vz * 0.86 + fwd.z * baseCruise * thrust * 0.14;

      if (inp.fireLeft) fireMount(state, f, "left");
      if (inp.fireRight) fireMount(state, f, "right");
      if (inp.spin) triggerSpinDodge(state, f);
      if (inp.ability) triggerRiderAbility(state, f);
    } else {
      const decoy = state.decoys.find((d) => d.team !== f.team);
      const target = decoy || state.fighters.find((other) => other.team !== f.team && other.alive);
      if (target) {
        const dx = target.x - f.x;
        const dy = target.y - f.y;
        const dz = target.z - f.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - f.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        f.yaw += Math.max(-1.8 * step, Math.min(1.8 * step, diff));
        f.roll = -Math.max(-0.5, Math.min(0.5, diff));
        const desiredPitch = Math.max(-0.4, Math.min(0.4, Math.asin(Math.max(-1, Math.min(1, dy / dist)))));
        f.pitch = f.pitch * 0.9 + desiredPitch * 0.1;

        const fwd = forwardVec(f.yaw, f.pitch);
        const orbitFactor = dist < 45 ? -0.3 : 0.88;
        const rightX = Math.cos(f.yaw) * f.aiStrafeDir;
        const rightZ = -Math.sin(f.yaw) * f.aiStrafeDir;
        f.vx = f.vx * 0.88 + (fwd.x * orbitFactor + rightX * 0.45) * baseCruise * 0.82 * 0.12;
        f.vy = f.vy * 0.88 + fwd.y * baseCruise * 0.7 * 0.12;
        f.vz = f.vz * 0.88 + (fwd.z * orbitFactor + rightZ * 0.45) * baseCruise * 0.82 * 0.12;

        f.aiFireTimer -= step;
        if (f.aiFireTimer <= 0 && Math.abs(diff) < 0.45 && dist < 175) {
          fireMount(state, f, Math.random() > 0.5 ? "left" : "right");
          f.aiFireTimer = (f.isBoss ? 0.65 : 1.15) + Math.random() * 0.6;
        }
      }
    }

    f.x += f.vx * step;
    f.y += f.vy * step;
    f.z += f.vz * step;

    const bound = 230;
    if (f.x > bound) { f.x = bound; f.vx = -Math.abs(f.vx) * 0.5; }
    if (f.x < -bound) { f.x = -bound; f.vx = Math.abs(f.vx) * 0.5; }
    if (f.z > bound) { f.z = bound; f.vz = -Math.abs(f.vz) * 0.5; }
    if (f.z < -bound) { f.z = -bound; f.vz = Math.abs(f.vz) * 0.5; }
    f.y = Math.max(16, Math.min(135, f.y));

    for (const tw of state.towers) {
      if (f.y < tw.height + 6) {
        const dx = f.x - tw.x;
        const dz = f.z - tw.z;
        const d = Math.hypot(dx, dz) || 0.01;
        const minR = tw.radius + 7;
        if (d < minR) {
          f.x = tw.x + (dx / d) * minR;
          f.z = tw.z + (dz / d) * minR;
        }
      }
    }

    for (const ring of state.rings) {
      if (ring.cooldown <= 0 && Math.hypot(f.x - ring.x, f.y - ring.y, f.z - ring.z) < ring.radius) {
        ring.cooldown = 3.0;
        const fwd = forwardVec(f.yaw, f.pitch);
        f.vx += fwd.x * 48;
        f.vz += fwd.z * 48;
        if (f.id === "p1") state.score += 50;
        state.effects.push({ type: "boost", x: ring.x, y: ring.y, z: ring.z, color: "#3be8b0", life: 0.4, maxLife: 0.4 });
        state.events.push({ type: "ring-boost", fighterId: f.id });
      }
    }

    f.trail.push({ x: f.x, y: f.y, z: f.z });
    if (f.trail.length > 14) f.trail.shift();
  }

  for (const p of state.projectiles) {
    if (p.dead) continue;
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.z += p.vz * step;
    p.life -= step;
    if (p.life <= 0) {
      p.dead = true;
      continue;
    }

    // Threading a crossbow bolt through a Sky-Ring empowers it (2x precision bonus!)
    if (!p.threadedRing) {
      for (const ring of state.rings) {
        if (Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z) < ring.radius) {
          p.threadedRing = true;
          p.damage = Math.round(p.damage * 1.25);
          state.effects.push({ type: "boost", x: p.x, y: p.y, z: p.z, color: "#3be8b0", life: 0.25, maxLife: 0.25 });
          break;
        }
      }
    }

    // Hit precision bullseye targets / weak-point switches
    for (const pt of state.precisionTargets) {
      if (!pt.alive) continue;
      if (Math.hypot(p.x - pt.x, p.y - pt.y, p.z - pt.z) <= p.radius + pt.radius) {
        const attacker = state.fighters.find((f) => f.id === p.ownerId) || null;
        hitPrecisionTarget(state, pt, attacker, p.threadedRing);
        if (!p.piercing) {
          p.dead = true;
          break;
        }
      }
    }
    if (p.dead) continue;

    for (const target of state.fighters) {
      if (target.team === p.team || !target.alive) continue;
      if (Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z) <= p.radius + 7.5) {
        const attacker = state.fighters.find((f) => f.id === p.ownerId) || null;
        applyDamage(state, target, attacker, p.damage);
        if (!p.piercing) {
          p.dead = true;
          break;
        }
      }
    }
  }
  state.projectiles = state.projectiles.filter((p) => !p.dead);

  for (const fx of state.effects) fx.life -= step;
  state.effects = state.effects.filter((fx) => fx.life > 0);

  const alphaAlive = state.fighters.some((f) => f.team === "alpha" && f.alive);
  const betaAlive = state.fighters.some((f) => f.team === "beta" && f.alive);
  const targetsRemaining = state.precisionTargets.some((t) => t.alive);

  if (!alphaAlive) {
    state.status = "defeat";
    state.winner = "beta";
  } else if (!betaAlive && !targetsRemaining) {
    state.status = "victory";
    state.winner = "alpha";
    const timeBonus = Math.max(0, Math.round((state.arena.parSec - state.elapsed) * 15));
    state.score += timeBonus;
  }

  return state;
}

export function computeStars(state) {
  if (state.status !== "victory") return 0;
  const p1 = state.fighters.find((f) => f.id === "p1");
  const hpRatio = p1 ? p1.hp / p1.maxHp : 0;
  if (state.elapsed <= state.arena.parSec && hpRatio >= 0.45) return 3;
  if (state.elapsed <= state.arena.parSec * 1.35) return 2;
  return 1;
}

export function formatShareCard({ state, streak = 1 }) {
  const stars = computeStars(state);
  const starGlyphs = "★".repeat(stars) + "☆".repeat(3 - stars);
  const p1 = state.fighters.find((f) => f.id === "p1");
  const stance = p1?.twinBlade ? "Twin-Blade Stance" : `${p1?.leftStats.name} + ${p1?.rightStats.name}`;
  const modeLabel = state.mode === "daily" ? `Daily Sky Duel ${state.dateStr}` : state.arena.name;
  return [
    `AEROBLADE // ${modeLabel}`,
    `${starGlyphs} | ${state.score} PTS | ${state.elapsed.toFixed(1)}s | Streak ${streak}d`,
    `Rider: ${p1?.rider.name || "Zephyr"} | Loadout: ${stance}`,
    `KOs: ${state.kills} | Bullseyes: ${state.targetsHit} | Deflections: ${state.deflections}`,
    `Play in browser — zero download.`
  ].join("\n");
}
