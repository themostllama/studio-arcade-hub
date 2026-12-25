/**
 * AeroBlade 2: Sky-Citadel — 4-Pack Paid Cosmetic & Expansion Content Rollout
 * Mirrors CONTENT_ROLLOUT_CATALOG.json for zero-dependency browser & Node use.
 */
export const CONTENT_ROLLOUT_PACKS = Object.freeze([
  {
    "id": "pack-1-founders-chrome",
    "sku": "AB2_PACK1_CHROME_CARBON",
    "number": 1,
    "name": "Founders Chrome & Carbon",
    "priceUsd": 2.99,
    "priceLabel": "$2.99",
    "type": "cosmetic-bundle",
    "tagline": "Machined mirror-chrome hoverboard wraps, plasma afterburner contrails, and gold-tinted aerospace pilot visors.",
    "statParity": "100% cosmetic — zero stat changes",
    "items": [
      {
        "id": "board-founders-chrome",
        "category": "boardSkin",
        "name": "Machined Mirror Chrome",
        "accent": "#e8f1fa",
        "deckColor": "#cfd9e5",
        "trailColor": "#38e8ff",
        "pattern": "chrome-weave"
      },
      {
        "id": "board-stealth-carbon",
        "category": "boardSkin",
        "name": "Forged Carbon Weave",
        "accent": "#f59e0b",
        "deckColor": "#1f2937",
        "trailColor": "#ff6b35",
        "pattern": "carbon-hex"
      },
      {
        "id": "rider-chrome-visor",
        "category": "riderSkin",
        "name": "Founders Gold-Mirror Visor",
        "helmetColor": "#e2e8f0",
        "suitColor": "#1e293b",
        "visorColor": "#fbbf24",
        "scarfColor": "#38e8ff"
      },
      {
        "id": "blade-chrome-plasma",
        "category": "weaponSkin",
        "weaponId": "plasma-blade",
        "name": "Liquid-Chrome Arc Blade",
        "bladeColor": "#e2f4ff",
        "glowColor": "#38e8ff",
        "novelty": true,
        "visualTag": "chrome-arc"
      }
    ]
  },
  {
    "id": "pack-2-origami-brass",
    "sku": "AB2_PACK2_ORIGAMI_BRASS",
    "number": 2,
    "name": "Origami & Brass Novelty Arsenal",
    "priceUsd": 2.99,
    "priceLabel": "$2.99",
    "type": "cosmetic-bundle",
    "tagline": "Stat-identical paper-plane arrows, clockwork brass arbalest bolts, and folded-crane energy blades.",
    "statParity": "100% cosmetic — zero stat changes",
    "items": [
      {
        "id": "xbow-origami-dart",
        "category": "weaponSkin",
        "weaponId": "repeater-crossbow",
        "name": "Origami Paper-Plane Bolts",
        "boltColor": "#fff8e7",
        "trailColor": "#fb7185",
        "novelty": true,
        "visualTag": "origami-dart"
      },
      {
        "id": "arbalest-clockwork-brass",
        "category": "weaponSkin",
        "weaponId": "piercing-arbalest",
        "name": "Clockwork Brass Harpoon",
        "boltColor": "#eab308",
        "trailColor": "#fde047",
        "novelty": true,
        "visualTag": "brass-lance"
      },
      {
        "id": "fan-origami-cranes",
        "category": "weaponSkin",
        "weaponId": "fan-crossbow",
        "name": "Paper-Crane Fan Volley",
        "boltColor": "#f8fafc",
        "trailColor": "#38bdf8",
        "novelty": true,
        "visualTag": "origami-crane"
      },
      {
        "id": "blade-brass-saber",
        "category": "weaponSkin",
        "weaponId": "plasma-blade",
        "name": "Clockwork Brass Foil",
        "bladeColor": "#facc15",
        "glowColor": "#f97316",
        "novelty": true,
        "visualTag": "brass-foil"
      }
    ]
  },
  {
    "id": "pack-3-spire-relics",
    "sku": "AB2_PACK3_SPIRE_RELICS",
    "number": 3,
    "name": "Spire Relics Crossover",
    "priceUsd": 3.99,
    "priceLabel": "$3.99",
    "type": "crossover-cosmetic",
    "tagline": "Solara-inspired carved sandstone & gilt hoverboard, Sun-Lantern ember trail, and Gale-Boomerang crossbow bolts.",
    "statParity": "100% cosmetic — zero stat changes",
    "crossoverUniverse": "Solara: Echoes of the Spire",
    "items": [
      {
        "id": "board-solara-sandstone",
        "category": "boardSkin",
        "name": "Solara Sandstone & Gilt Deck",
        "accent": "#f59e0b",
        "deckColor": "#d6b27c",
        "trailColor": "#fb923c",
        "pattern": "sun-glyph"
      },
      {
        "id": "rider-spire-guardian",
        "category": "riderSkin",
        "name": "Spire Guardian Mantle",
        "helmetColor": "#f5deb3",
        "suitColor": "#2c3e50",
        "visorColor": "#fb923c",
        "scarfColor": "#f59e0b"
      },
      {
        "id": "xbow-gale-boomerang",
        "category": "weaponSkin",
        "weaponId": "repeater-crossbow",
        "name": "Gale-Boomerang Bolts",
        "boltColor": "#34d399",
        "trailColor": "#a7f3d0",
        "novelty": true,
        "visualTag": "gale-boomerang"
      },
      {
        "id": "arbalest-sun-lantern",
        "category": "weaponSkin",
        "weaponId": "piercing-arbalest",
        "name": "Sun-Lantern Beam Lance",
        "boltColor": "#fb923c",
        "trailColor": "#fde68a",
        "novelty": true,
        "visualTag": "sun-lantern"
      },
      {
        "id": "blade-solara-sunblade",
        "category": "weaponSkin",
        "weaponId": "plasma-blade",
        "name": "Solara Sun-Crest Blade",
        "bladeColor": "#fde047",
        "glowColor": "#f97316",
        "novelty": true,
        "visualTag": "sun-crest"
      }
    ]
  },
  {
    "id": "pack-4-precision-master",
    "sku": "AB2_PACK4_PRECISION_MASTER",
    "number": 4,
    "name": "Precision Master Expansion",
    "priceUsd": 4.99,
    "priceLabel": "$4.99",
    "type": "content-expansion",
    "tagline": "4 extreme precision-shot ring-gauntlet trials through collapsing Sky-Citadel arches plus the multi-airship Boss Rush mode.",
    "statParity": "Gameplay content expansion — zero competitive stat advantage",
    "items": [
      {
        "id": "trial-needle-spire",
        "category": "expansionStage",
        "name": "Trial I: Needle Spire Canyon",
        "mode": "precision-expansion"
      },
      {
        "id": "trial-updraft-slalom",
        "category": "expansionStage",
        "name": "Trial II: Updraft Wind Slalom",
        "mode": "precision-expansion"
      },
      {
        "id": "trial-bridge-gauntlet",
        "category": "expansionStage",
        "name": "Trial III: Collapsed Air-Bridge Gauntlet",
        "mode": "precision-expansion"
      },
      {
        "id": "trial-citadel-crown",
        "category": "expansionStage",
        "name": "Trial IV: Citadel Crown Bullseye",
        "mode": "precision-expansion"
      },
      {
        "id": "mode-boss-rush",
        "category": "expansionMode",
        "name": "Dreadnought Boss Rush Mode",
        "mode": "boss-rush"
      }
    ]
  }
]);

export const PACK_BY_ID = Object.freeze(
  Object.fromEntries(CONTENT_ROLLOUT_PACKS.map((p) => [p.id, p]))
);

export function getAllPackCosmetics() {
  const riderSkins = [];
  const boardSkins = [];
  const weaponSkins = [];
  for (const pack of CONTENT_ROLLOUT_PACKS) {
    for (const item of pack.items) {
      const tagged = Object.freeze({ ...item, packId: pack.id, packName: pack.name, priceLabel: pack.priceLabel });
      if (item.category === "riderSkin") riderSkins.push(tagged);
      else if (item.category === "boardSkin") boardSkins.push(tagged);
      else if (item.category === "weaponSkin") weaponSkins.push(tagged);
    }
  }
  return { riderSkins, boardSkins, weaponSkins };
}
