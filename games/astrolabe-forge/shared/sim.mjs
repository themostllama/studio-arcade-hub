// Astrolabe Forge — Real-Time Tactile Rotating Brass-Orrery Simulation Engine
import {
  POLARITIES,
  MODALITIES,
  ELEMENTS,
  SIGNS,
  HOUSES,
  ASPECTS,
  WORLDS,
  deriveSign,
  getElement,
  getModality,
  getPolarity,
  getAspect,
  isComplementaryElement,
  computeAspect,
  getWorld,
} from "./astrology.mjs";

const TWO_PI = Math.PI * 2;

export function normalizeAngle(a) {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

export function createRng(seed = 20261224) {
  let s = (Number(seed) >>> 0) || 1;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailySeed(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const key = `${y}-${m}-${d}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return { key, seed: hash >>> 0 };
}

export function getRingSectors(worldId) {
  const w = getWorld(worldId);
  if (w.id === 1) return { outer: POLARITIES, inner: null };
  if (w.id === 2) return { outer: MODALITIES, inner: null };
  if (w.id === 3) return { outer: ELEMENTS, inner: null };
  if (w.id === 4 || w.id === 7) return { outer: ELEMENTS, inner: MODALITIES };
  if (w.id === 5) return { outer: HOUSES, inner: null };
  if (w.id === 6) return { outer: HOUSES, inner: HOUSES };
  return { outer: ELEMENTS, inner: null };
}

/**
 * Determine which sector index on a ring of size N covers targetAngle (radians, 0 = top/12 o'clock).
 */
export function sectorAtAngle(targetAngle, ringStep, sectorCount) {
  const stepAngle = TWO_PI / sectorCount;
  const ringAngle = (ringStep * stepAngle);
  const rel = normalizeAngle(targetAngle - ringAngle + stepAngle / 2);
  return Math.floor(rel / stepAngle) % sectorCount;
}

export function laneToAngle(lane, laneCount) {
  return normalizeAngle((lane / laneCount) * TWO_PI);
}

/**
 * Create a fresh simulation state for a given world (1..7).
 * Optional focusSignId lets the World 4 Fusion Matrix launch a dedicated mini-game
 * focused on a specific Modality x Element sign (mixing 65% focus sign + 35% contrast signs).
 */
export function createSimState({ worldId = 1, seed = null, focusSignId = null } = {}) {
  const world = getWorld(worldId);
  const daily = world.id === 7 ? getDailySeed() : null;
  const actualSeed = seed !== null ? seed : (daily ? daily.seed : (world.id * 7919 + 1337));
  const rng = createRng(actualSeed);

  const laneCount =
    world.id === 1 ? 4 :
    world.id === 2 ? 6 :
    world.id === 3 ? 4 :
    world.id === 4 || world.id === 7 ? 12 :
    12;

  const state = {
    worldId: world.id,
    world,
    seed: actualSeed,
    dailyKey: daily ? daily.key : null,
    focusSignId,
    mode: "playing", // "playing" | "world_clear" | "gameover"
    time: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    catches: 0,
    misses: 0,
    targetCatches: world.targetCatches,
    wave: 1,
    shields: world.id >= 5 ? 5 : 4,
    maxShields: 5,

    // Concentric Ring States (integer steps + smooth display angles for 60fps spring)
    outerSectors: world.sectors,
    innerSectors: world.innerSectors || (world.aspectMode ? 12 : 0),
    outerStep: 0,
    innerStep: world.aspectMode ? 3 : 0, // In Aspect Boss, start at 90° Square!
    outerAngle: 0,
    innerAngle: world.aspectMode ? (3 / 12) * TWO_PI : 0,

    // Elemental Functional Gameplay Effects
    ignitionCharge: 0,       // 0..100 (Fire fills it; >=100 triggers Overdrive)
    ignitionTimer: 0,        // seconds remaining of Fire Overdrive (x2 score)
    fortifyPips: 0,          // 0..3 (Earth adds pips; 3 pips = +1 Shield)
    fortifyFlash: 0,         // visual armor pulse timer
    tidalSlowTimer: 0,       // Water calm tidal pulse (slows comets 45%)
    tidalPulseRadius: 0,     // expanding visual water ring
    lastElementCaught: null, // for complementary Resonance (Fire<->Air, Earth<->Water)
    resonanceCount: 0,

    // Entities & Juice
    laneCount,
    comets: [],
    nextCometId: 1,
    spawnTimer: 0.55,
    particles: [],
    lightningArcs: [],
    popups: [],
    ringFlash: 0,
    ringFlashColor: "#f2b84b",
    hitstop: 0,
    shake: 0,
    events: [], // cleared/read by audio/UI layer

    // Internal RNG
    _rng: rng,
  };

  return state;
}

export function rotateOuter(state, delta) {
  if (state.mode !== "playing") return;
  const n = state.outerSectors;
  state.outerStep = (((state.outerStep + delta) % n) + n) % n;
  state.events.push({ type: "ratchet", ring: "outer", step: state.outerStep });
}

export function rotateInner(state, delta) {
  if (state.mode !== "playing" || !state.innerSectors) return;
  const n = state.innerSectors;
  state.innerStep = (((state.innerStep + delta) % n) + n) % n;
  state.events.push({ type: "ratchet", ring: "inner", step: state.innerStep });
}

export function setOuterStep(state, step) {
  if (state.mode !== "playing") return;
  const n = state.outerSectors;
  const next = (((step) % n) + n) % n;
  if (next !== state.outerStep) {
    state.outerStep = next;
    state.events.push({ type: "ratchet", ring: "outer", step: next });
  }
}

export function setInnerStep(state, step) {
  if (state.mode !== "playing" || !state.innerSectors) return;
  const n = state.innerSectors;
  const next = (((step) % n) + n) % n;
  if (next !== state.innerStep) {
    state.innerStep = next;
    state.events.push({ type: "ratchet", ring: "inner", step: next });
  }
}

/**
 * Check if a comet is currently aligned with the player's concentric ring(s).
 */
export function isCometAligned(state, comet) {
  const wId = state.worldId;
  const angle = comet.angle;

  if (wId === 1) {
    const idx = sectorAtAngle(angle, state.outerStep, 2);
    return POLARITIES[idx].id === comet.polarity;
  }
  if (wId === 2) {
    const idx = sectorAtAngle(angle, state.outerStep, 3);
    return MODALITIES[idx].id === comet.modality;
  }
  if (wId === 3) {
    const idx = sectorAtAngle(angle, state.outerStep, 4);
    return ELEMENTS[idx].id === comet.element;
  }
  if (wId === 4 || wId === 7) {
    const outerIdx = sectorAtAngle(angle, state.outerStep, 4);
    const innerIdx = sectorAtAngle(angle, state.innerStep, 3);
    return (
      ELEMENTS[outerIdx].id === comet.element &&
      MODALITIES[innerIdx].id === comet.modality
    );
  }
  if (wId === 5) {
    const idx = sectorAtAngle(angle, state.outerStep, 12);
    return HOUSES[idx].num === comet.houseNum;
  }
  if (wId === 6) {
    const asp = computeAspect(state.outerStep, state.innerStep);
    if (!asp || asp.id !== comet.aspectId) return false;
    // Check if either lens sits on (or adjacent to for twin/wide beams) the comet's lane
    const lane = comet.lane;
    const dA = Math.min(Math.abs(state.outerStep - lane), 12 - Math.abs(state.outerStep - lane));
    const dB = Math.min(Math.abs(state.innerStep - lane), 12 - Math.abs(state.innerStep - lane));
    return dA === 0 || dB === 0;
  }
  return false;
}

function pickRandom(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function spawnComet(state) {
  const rng = state._rng;
  const wId = state.worldId;
  const speedRamp = 1 + Math.min(0.65, state.catches * 0.022);
  const baseSpeed = (wId === 1 ? 0.24 : wId === 5 || wId === 6 ? 0.19 : 0.22) * speedRamp;

  const lane = Math.floor(rng() * state.laneCount);
  const angle = laneToAngle(lane, state.laneCount);

  if (wId === 1) {
    const pol = pickRandom(rng, POLARITIES);
    const comet = {
      id: state.nextCometId++,
      kind: "polarity",
      lane,
      angle,
      radius: 1.0,
      speed: baseSpeed * (pol.id === "active" ? 1.12 : 0.9),
      polarity: pol.id,
      element: pol.id === "active" ? "fire" : "water",
      modality: pol.id === "active" ? "cardinal" : "fixed",
      label: pol.label,
      glyph: pol.glyph,
      sublabel: pol.essence,
      color: pol.color,
      glow: pol.glow,
      silhouette: pol.id === "active" ? "flare" : "ripple",
      weaves: false,
      armored: false,
      phase: rng() * TWO_PI,
    };
    state.comets.push(comet);
    return comet;
  }

  if (wId === 2) {
    const mod = pickRandom(rng, MODALITIES);
    const comet = {
      id: state.nextCometId++,
      kind: "modality",
      lane,
      angle,
      radius: 1.0,
      speed: baseSpeed * mod.speedMult,
      modality: mod.id,
      element: mod.id === "cardinal" ? "fire" : mod.id === "fixed" ? "earth" : "air",
      polarity: mod.id === "fixed" ? "receptive" : "active",
      label: mod.label,
      glyph: mod.glyph,
      sublabel: mod.role,
      color: mod.color,
      glow: mod.glow,
      silhouette: mod.silhouette,
      mass: mod.mass,
      weaves: mod.weaves,
      weaveDone: false,
      weaveTelegraph: 0,
      weaveDir: rng() < 0.5 ? 1 : -1,
      targetAngle: angle,
      armored: false,
      phase: rng() * TWO_PI,
    };
    state.comets.push(comet);
    return comet;
  }

  if (wId === 3) {
    const el = pickRandom(rng, ELEMENTS);
    const comet = {
      id: state.nextCometId++,
      kind: "element",
      lane,
      angle,
      radius: 1.0,
      speed: baseSpeed * (el.id === "fire" ? 1.1 : el.id === "earth" ? 0.85 : 1.0),
      element: el.id,
      modality: el.id === "fire" ? "cardinal" : el.id === "earth" ? "fixed" : el.id === "air" ? "mutable" : "fixed",
      polarity: el.polarity,
      label: el.label,
      glyph: el.glyph,
      sublabel: el.effectName,
      color: el.color,
      glow: el.glow,
      silhouette: "orb",
      weaves: false,
      armored: false,
      phase: rng() * TWO_PI,
    };
    state.comets.push(comet);
    return comet;
  }

  if (wId === 4 || wId === 7) {
    let sign;
    if (state.focusSignId && rng() < 0.62) {
      sign = SIGNS.find((s) => s.id === state.focusSignId) || pickRandom(rng, SIGNS);
    } else {
      sign = pickRandom(rng, SIGNS);
    }
    const el = getElement(sign.element);
    const mod = getModality(sign.modality);
    const comet = {
      id: state.nextCometId++,
      kind: "sign",
      signId: sign.id,
      lane,
      angle,
      radius: 1.0,
      speed: baseSpeed * mod.speedMult * 0.88,
      element: sign.element,
      modality: sign.modality,
      polarity: sign.polarity,
      label: sign.name,
      glyph: sign.symbol,
      sublabel: sign.feel,
      essence: sign.essence,
      color: el.color,
      glow: el.glow,
      silhouette: mod.silhouette, // Unified visual grammar: Modality silhouette filled with Element color!
      mass: mod.mass,
      weaves: mod.weaves,
      weaveDone: false,
      weaveTelegraph: 0,
      weaveDir: rng() < 0.5 ? 1 : -1,
      targetAngle: angle,
      armored: false,
      phase: rng() * TWO_PI,
    };
    state.comets.push(comet);
    return comet;
  }

  if (wId === 5) {
    const house = pickRandom(rng, HOUSES);
    const el = getElement(house.element);
    const mod = MODALITIES[(house.num - 1) % 3]; // Angular=Cardinal, Succedent=Fixed, Cadent=Mutable!
    const comet = {
      id: state.nextCometId++,
      kind: "house",
      houseNum: house.num,
      lane,
      angle,
      radius: 1.0,
      speed: baseSpeed * (0.85 + (mod.speedMult - 1) * 0.4),
      element: house.element,
      modality: mod.id,
      polarity: el.polarity,
      label: house.planetName,
      glyph: house.glyph,
      sublabel: `${house.roman} · ${house.arena}`,
      arena: house.arena,
      tag: house.tag,
      color: el.color,
      glow: el.glow,
      silhouette: mod.silhouette,
      weaves: false,
      armored: false,
      phase: rng() * TWO_PI,
    };
    state.comets.push(comet);
    return comet;
  }

  // World 6: Aspect Beam Boss!
  const asp = pickRandom(rng, ASPECTS);
  const comet = {
    id: state.nextCometId++,
    kind: "aspect",
    aspectId: asp.id,
    lane,
    angle,
    radius: 1.0,
    speed: baseSpeed * (asp.id === "square" ? 0.84 : asp.id === "opposition" ? 0.86 : 0.94),
    element: asp.id === "square" ? "fire" : asp.id === "trine" ? "earth" : asp.id === "opposition" ? "air" : "water",
    modality: asp.id === "square" ? "fixed" : asp.id === "trine" ? "mutable" : "cardinal",
    polarity: asp.id === "square" || asp.id === "conjunction" ? "active" : "receptive",
    label: asp.name,
    glyph: asp.symbol,
    sublabel: `${asp.degrees}° · ${asp.role}`,
    color: asp.color,
    glow: asp.glow,
    silhouette: asp.id === "square" ? "crystal" : asp.id === "trine" ? "ribbon" : "spear",
    armored: asp.id === "square",
    twinLane: asp.id === "opposition" ? (lane + 6) % 12 : null,
    weaves: false,
    phase: rng() * TWO_PI,
  };
  state.comets.push(comet);
  return comet;
}

function applyElementalEffect(state, comet) {
  const elId = comet.element;
  if (!elId) return null;

  // Check Complementary Resonance (Fire <-> Air, Earth <-> Water)
  let resonance = false;
  if (isComplementaryElement(state.lastElementCaught, elId)) {
    resonance = true;
    state.resonanceCount += 1;
  }
  state.lastElementCaught = elId;

  let effectBadge = "";

  if (elId === "fire") {
    state.ignitionCharge = Math.min(100, state.ignitionCharge + 35);
    if (state.ignitionCharge >= 100) {
      state.ignitionCharge = 0;
      state.ignitionTimer = 6.5;
      effectBadge = "🔥 IGNITION OVERDRIVE ×2";
      state.events.push({ type: "overdrive" });
    } else {
      effectBadge = `🔥 IGNITION +${35}%`;
    }
  } else if (elId === "earth") {
    state.fortifyPips += 1;
    state.fortifyFlash = 0.6;
    if (state.fortifyPips >= 3) {
      state.fortifyPips = 0;
      if (state.shields < state.maxShields) {
        state.shields += 1;
        effectBadge = "🛡 SHIELD RESTORED +1";
        state.events.push({ type: "heal" });
      } else {
        state.score += 150;
        effectBadge = "🛡 CORE FORTIFIED +150";
      }
    } else {
      effectBadge = `🛡 FORTIFY ${state.fortifyPips}/3`;
    }
  } else if (elId === "air") {
    // Arc lightning to nearest other incoming comet!
    const others = state.comets.filter((c) => c.id !== comet.id && !c.caught);
    if (others.length > 0) {
      others.sort((a, b) => a.radius - b.radius);
      const target = others[0];
      state.lightningArcs.push({
        fromAngle: comet.angle,
        fromRadius: comet.radius,
        toAngle: target.angle,
        toRadius: target.radius,
        life: 0.45,
        color: "#68d8f0",
      });
      // Push back or shatter nearby comet
      if (target.radius < 0.72) {
        target.caught = true;
        state.score += 80;
        effectBadge = "⚡ AIR ARC LINK +80";
      } else {
        target.radius = Math.min(0.98, target.radius + 0.16);
        effectBadge = "⚡ AIR ARC PUSH";
      }
      state.events.push({ type: "lightning" });
    } else {
      effectBadge = "⚡ AIR CLARITY";
    }
  } else if (elId === "water") {
    state.tidalSlowTimer = 3.2;
    state.tidalPulseRadius = 0.15;
    effectBadge = "🌊 TIDAL CALM";
    state.events.push({ type: "tidal" });
  }

  return { resonance, effectBadge };
}

function buildCatchPopup(state, comet, resonance, effectBadge) {
  if (comet.kind === "sign") {
    const mod = getModality(comet.modality);
    const el = getElement(comet.element);
    return {
      title: `[${mod.label}] + [${el.label}] = ${comet.glyph} ${comet.label}`,
      subtitle: `${comet.sublabel} · ${comet.essence}`,
      badge: resonance ? "✦ RESONANCE ×2" : effectBadge,
      color: comet.color,
      life: 1.55,
      maxLife: 1.55,
      angle: comet.angle,
      radius: 0.54,
    };
  }
  if (comet.kind === "aspect") {
    const asp = getAspect(comet.aspectId);
    let badge = asp.desc;
    if (asp.id === "square") badge = "⚡ ARMOR SHATTERED!";
    if (asp.id === "trine") badge = "✦ HARMONIC FLOW +1 SHIELD";
    if (asp.id === "opposition") badge = "⚖ TWIN BEAM BALANCED";
    if (asp.id === "conjunction") badge = "☀ FUSED FOCUS LOCK";
    return {
      title: `${asp.symbol} ${asp.degrees}° ${asp.name}`,
      subtitle: asp.role,
      badge,
      color: asp.color,
      life: 1.45,
      maxLife: 1.45,
      angle: comet.angle,
      radius: 0.54,
    };
  }
  if (comet.kind === "house") {
    return {
      title: `${comet.glyph} ${comet.label} → ${comet.sublabel}`,
      subtitle: comet.tag,
      badge: effectBadge,
      color: comet.color,
      life: 1.35,
      maxLife: 1.35,
      angle: comet.angle,
      radius: 0.54,
    };
  }
  return {
    title: `${comet.glyph} ${comet.label}`,
    subtitle: comet.sublabel,
    badge: resonance ? "✦ RESONANCE ×2" : effectBadge,
    color: comet.color,
    life: 1.2,
    maxLife: 1.2,
    angle: comet.angle,
    radius: 0.54,
  };
}

function spawnParticles(state, angle, radius, color, count = 16) {
  const rng = state._rng;
  for (let i = 0; i < count; i++) {
    const spread = angle + (rng() - 0.5) * 1.4;
    const spd = 0.25 + rng() * 0.75;
    state.particles.push({
      angle: angle + (rng() - 0.5) * 0.16,
      radius,
      vx: Math.cos(spread - Math.PI / 2) * spd,
      vy: Math.sin(spread - Math.PI / 2) * spd,
      xOff: 0,
      yOff: 0,
      size: 2 + rng() * 3.5,
      color,
      life: 0.35 + rng() * 0.4,
      maxLife: 0.75,
    });
  }
}

export function resolveCatch(state, comet, bonusForge = false) {
  comet.caught = true;
  state.catches += 1;
  state.combo += 1;
  if (state.combo > state.maxCombo) state.maxCombo = state.combo;

  const isOverdrive = state.ignitionTimer > 0;
  let mult = Math.min(8, 1 + Math.floor(state.combo / 3));
  if (isOverdrive) mult *= 2;
  if (bonusForge) mult += 1;

  // Apply Elemental Gameplay Effects in Worlds 3, 4, 5, 7
  let resonance = false;
  let effectBadge = "";
  if (state.worldId === 3 || state.worldId === 4 || state.worldId === 5 || state.worldId === 7) {
    const res = applyElementalEffect(state, comet);
    if (res) {
      resonance = res.resonance;
      effectBadge = res.effectBadge;
      if (resonance) mult *= 2;
    }
  } else if (state.worldId === 6 && comet.aspectId === "trine") {
    // Trine 120° heals +1 Shield!
    if (state.shields < state.maxShields) {
      state.shields += 1;
      state.events.push({ type: "heal" });
    }
  }

  const pts = 100 * mult;
  state.score += pts;
  state.ringFlash = 0.28;
  state.ringFlashColor = comet.color;
  state.hitstop = comet.armored || comet.modality === "fixed" ? 0.055 : 0.028;
  state.shake = comet.armored ? 0.24 : comet.modality === "fixed" ? 0.16 : 0.09;

  spawnParticles(state, comet.angle, Math.max(0.28, comet.radius), comet.color, comet.armored ? 26 : 18);
  state.popups.push(buildCatchPopup(state, comet, resonance, effectBadge));
  state.events.push({
    type: "catch",
    combo: state.combo,
    element: comet.element,
    modality: comet.modality,
    armored: comet.armored,
    pts,
  });

  // Check World Clear (for campaign worlds 1..6)
  if (Number.isFinite(state.targetCatches) && state.catches >= state.targetCatches) {
    state.mode = "world_clear";
    state.events.push({ type: "world_clear", worldId: state.worldId, stars: computeStars(state) });
  }
}

/**
 * Active FORGE / PULSE Lock trigger (Space or Forge button):
 * Immediately locks & shatters any aligned comet inside the extended Forge Zone (radius <= 0.52)
 * for a bonus multiplier!
 */
export function triggerForge(state) {
  if (state.mode !== "playing") return 0;
  let locked = 0;
  for (const comet of state.comets) {
    if (comet.caught) continue;
    if (comet.radius <= 0.54 && comet.radius >= 0.18 && isCometAligned(state, comet)) {
      resolveCatch(state, comet, true);
      locked += 1;
      if (state.mode !== "playing") break;
    }
  }
  if (locked === 0) {
    state.events.push({ type: "forge_ping" });
  }
  return locked;
}

export function computeStars(state) {
  if (state.misses === 0) return 3;
  if (state.misses <= 2) return 2;
  return 1;
}

/**
 * Advance simulation by dt seconds.
 */
export function stepSim(state, dtRaw) {
  const dt = Math.min(0.05, Math.max(0, dtRaw));
  if (state.mode !== "playing") {
    // Still animate particles & smooth ring angles gently
    updateJuice(state, dt);
    return;
  }

  // Hitstop freeze frame for tactile impact
  if (state.hitstop > 0) {
    state.hitstop = Math.max(0, state.hitstop - dt);
    updateJuice(state, dt * 0.35);
    return;
  }

  state.time += dt;
  if (state.ignitionTimer > 0) state.ignitionTimer = Math.max(0, state.ignitionTimer - dt);
  if (state.tidalSlowTimer > 0) {
    state.tidalSlowTimer = Math.max(0, state.tidalSlowTimer - dt);
    state.tidalPulseRadius = Math.min(1.15, state.tidalPulseRadius + dt * 0.85);
  } else {
    state.tidalPulseRadius = 0;
  }
  if (state.fortifyFlash > 0) state.fortifyFlash = Math.max(0, state.fortifyFlash - dt);

  updateJuice(state, dt);

  // Smooth spring-damped visual ring rotation
  const outerTarget = (state.outerStep / state.outerSectors) * TWO_PI;
  state.outerAngle = lerpAngle(state.outerAngle, outerTarget, Math.min(1, dt * 18));
  if (state.innerSectors) {
    const innerTarget = (state.innerStep / state.innerSectors) * TWO_PI;
    state.innerAngle = lerpAngle(state.innerAngle, innerTarget, Math.min(1, dt * 18));
  }

  // Spawn timer
  const activeCount = state.comets.filter((c) => !c.caught).length;
  const maxConcurrent = state.worldId === 1 ? 2 : state.worldId >= 4 ? 3 : 3;
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0 && activeCount < maxConcurrent) {
    spawnComet(state);
    const baseInterval =
      state.worldId === 1 ? 1.85 :
      state.worldId === 4 || state.worldId === 7 ? 2.45 :
      state.worldId === 5 || state.worldId === 6 ? 2.6 :
      2.05;
    const ramp = Math.max(0.62, 1 - state.catches * 0.015);
    state.spawnTimer = baseInterval * ramp;
  }

  // Update Comets
  const slowMult = state.tidalSlowTimer > 0 ? 0.55 : 1.0;
  const CATCH_RADIUS = 0.34;
  const CORE_RADIUS = 0.20;

  for (const comet of state.comets) {
    if (comet.caught) continue;

    comet.radius -= comet.speed * slowMult * dt;
    comet.phase += dt * 6;

    // Mutable Physics: fluid mid-flight lane-weaving!
    if (comet.weaves && !comet.weaveDone && comet.radius <= 0.72) {
      if (comet.weaveTelegraph === 0) {
        comet.weaveTelegraph = 0.35; // brief shimmer before shifting lane
      } else {
        comet.weaveTelegraph -= dt;
        if (comet.weaveTelegraph <= 0) {
          comet.weaveDone = true;
          const step = state.laneCount >= 6 ? comet.weaveDir * 2 : comet.weaveDir;
          comet.lane = (((comet.lane + step) % state.laneCount) + state.laneCount) % state.laneCount;
          comet.targetAngle = laneToAngle(comet.lane, state.laneCount);
          state.events.push({ type: "weave" });
        }
      }
    }
    if (comet.weaves && comet.weaveDone) {
      comet.angle = lerpAngle(comet.angle, comet.targetAngle, Math.min(1, dt * 9));
    }

    // Check catch at the Brass Catch Ring
    if (comet.radius <= CATCH_RADIUS && comet.radius > CORE_RADIUS) {
      if (isCometAligned(state, comet)) {
        resolveCatch(state, comet, false);
        if (state.mode !== "playing") break;
        continue;
      }
    }

    // Check Core Hit (missed!)
    if (comet.radius <= CORE_RADIUS) {
      comet.caught = true;
      state.misses += 1;
      state.combo = 0;
      state.shields = Math.max(0, state.shields - 1);
      state.shake = 0.32;
      state.ringFlash = 0.3;
      state.ringFlashColor = "#e84848";
      spawnParticles(state, comet.angle, CORE_RADIUS, "#e84848", 20);
      state.popups.push({
        title: "CORE BREACH",
        subtitle: `${comet.glyph} ${comet.label}`,
        badge: comet.armored ? "Needed □ 90° SQUARE" : "Missed alignment",
        color: "#ff6b6b",
        life: 1.15,
        maxLife: 1.15,
        angle: comet.angle,
        radius: 0.38,
      });
      state.events.push({ type: "miss", shields: state.shields });

      if (state.shields <= 0) {
        state.mode = "gameover";
        state.events.push({ type: "gameover", score: state.score });
        break;
      }
    }
  }

  // Prune finished comets
  state.comets = state.comets.filter((c) => !c.caught);
}

function updateJuice(state, dt) {
  if (state.ringFlash > 0) state.ringFlash = Math.max(0, state.ringFlash - dt);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 1.4);

  for (const p of state.particles) {
    p.life -= dt;
    p.xOff += p.vx * dt;
    p.yOff += p.vy * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);

  for (const arc of state.lightningArcs) {
    arc.life -= dt;
  }
  state.lightningArcs = state.lightningArcs.filter((a) => a.life > 0);

  for (const pop of state.popups) {
    pop.life -= dt;
  }
  state.popups = state.popups.filter((p) => p.life > 0);
}

function lerpAngle(current, target, t) {
  let diff = ((target - current + Math.PI) % TWO_PI) - Math.PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return normalizeAngle(current + diff * t);
}

export {
  POLARITIES,
  MODALITIES,
  ELEMENTS,
  SIGNS,
  HOUSES,
  ASPECTS,
  WORLDS,
  deriveSign,
  getElement,
  getModality,
  getPolarity,
  getAspect,
  isComplementaryElement,
  computeAspect,
  getWorld,
};
