import {
  MAJOR_ARCANA_TOTAL,
  POLLACK_ACTS,
  POLLACK_COLUMNS,
  SYMBOLS,
  MAJOR_ARCANA,
  MINOR_SPELLS,
  SYMBOLS_BY_ID,
  CARDS_BY_ID,
  SPELLS_BY_ID,
} from "./data.mjs";

export const SAVE_KEY = "fools-road-save-v2";

// Organic landmark coordinates for the stacked-elevation World Atlas (NOT a rigid grid!)
// Each column shares a natural vertical sightline band with subtle organic meandering offsets.
export const ATLAS_COORDS = {
  // Octave I — Valley Floor (bottom elevation tier, y ~ 0.72..0.82)
  "magician":       { x: 0.10, y: 0.79 },
  "high-priestess": { x: 0.23, y: 0.74 },
  "empress":        { x: 0.36, y: 0.81 },
  "emperor":        { x: 0.50, y: 0.75 },
  "hierophant":     { x: 0.63, y: 0.80 },
  "lovers":         { x: 0.77, y: 0.73 },
  "chariot":        { x: 0.90, y: 0.78 },
  // Octave II — Twilight Ridge (middle elevation tier, y ~ 0.44..0.54)
  "strength":       { x: 0.11, y: 0.51 },
  "hermit":         { x: 0.24, y: 0.45 },
  "wheel":          { x: 0.37, y: 0.52 },
  "justice":        { x: 0.49, y: 0.46 },
  "hanged-man":     { x: 0.63, y: 0.53 },
  "death":          { x: 0.76, y: 0.45 },
  "temperance":     { x: 0.89, y: 0.50 },
  // Octave III — Cosmic Sky-Sanctum (upper elevation tier, y ~ 0.16..0.26)
  "devil":          { x: 0.12, y: 0.23 },
  "tower":          { x: 0.25, y: 0.17 },
  "star":           { x: 0.38, y: 0.24 },
  "moon":           { x: 0.50, y: 0.18 },
  "sun":            { x: 0.62, y: 0.24 },
  "judgement":      { x: 0.75, y: 0.17 },
  "world":          { x: 0.88, y: 0.22 },
};

export function createInitialState() {
  return {
    version: 2,
    openWorld: true,
    activeAct: 1,
    focusedCardId: "magician",
    activeSymbolId: SYMBOLS[0].id,
    octaveSightCol: null,
    foolX: 0.16,
    spirit: 5,
    maxSpirit: 5,
    ward: 0,
    bossLocked: false,
    bindle: [],
    pilgrimageProgress: {},
    spottedStops: {},
    viewMode: "scene",
    currentSceneCardId: "fool",
    mapNodeId: "fool",
    onboardingStep: 0,
    tutorialDone: false,
    sanctuarySaves: 0,
    forgedCards: [],
    unlockedSpells: ["ace-of-swords", "ace-of-cups", "ace-of-wands"],
    spellHand: ["ace-of-swords", "ace-of-cups", "ace-of-wands"],
    spellOrientation: {},
    focusedSpellId: "ace-of-swords",
    lastCallout: null,
    activeBoss: null,
    lastForgedCardId: null,
    lastEvent: "Step onto The Fool's Road. Roam any Octave freely and gather Symbol Relics into your Bindle.",
    muted: false,
  };
}

export function serializeState(state) {
  return JSON.stringify(state);
}

export function hydrateState(raw) {
  const baseState = createInitialState();
  if (!raw) return baseState;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return baseState;
    return {
      ...baseState,
      ...parsed,
      bindle: Array.isArray(parsed.bindle) ? parsed.bindle.filter((id) => Boolean(SYMBOLS_BY_ID[id])) : [],
      forgedCards: Array.isArray(parsed.forgedCards) ? parsed.forgedCards.filter((id) => Boolean(CARDS_BY_ID[id])) : [],
      unlockedSpells: Array.isArray(parsed.unlockedSpells) && parsed.unlockedSpells.length
        ? parsed.unlockedSpells.filter((id) => Boolean(SPELLS_BY_ID[id]))
        : baseState.unlockedSpells,
      spellHand: Array.isArray(parsed.spellHand) && parsed.spellHand.length
        ? parsed.spellHand.filter((id) => Boolean(SPELLS_BY_ID[id])).slice(0, 3)
        : baseState.spellHand,
      pilgrimageProgress: parsed.pilgrimageProgress && typeof parsed.pilgrimageProgress === "object"
        ? parsed.pilgrimageProgress
        : {},
      spottedStops: parsed.spottedStops && typeof parsed.spottedStops === "object"
        ? parsed.spottedStops
        : {},
      viewMode: parsed.viewMode === "world" ? "world" : "scene",
      currentSceneCardId: parsed.currentSceneCardId === "fool" || Boolean(CARDS_BY_ID[parsed.currentSceneCardId])
        ? parsed.currentSceneCardId
        : "fool",
      mapNodeId: parsed.mapNodeId === "fool" || Boolean(CARDS_BY_ID[parsed.mapNodeId])
        ? parsed.mapNodeId
        : (parsed.currentSceneCardId === "fool" || Boolean(CARDS_BY_ID[parsed.currentSceneCardId]) ? parsed.currentSceneCardId : "fool"),
      onboardingStep: typeof parsed.onboardingStep === "number" ? parsed.onboardingStep : 0,
      spellOrientation: parsed.spellOrientation && typeof parsed.spellOrientation === "object"
        ? Object.fromEntries(
            Object.entries(parsed.spellOrientation).filter(
              ([id, o]) => Boolean(SPELLS_BY_ID[id]) && (o === "upright" || o === "reversed")
            )
          )
        : {},
      lastCallout: null,
      activeBoss: null, // resume safely on the open road
    };
  } catch {
    return baseState;
  }
}

export function travelToAct(state, actId) {
  const act = POLLACK_ACTS.find((a) => a.id === actId);
  if (!act) return { ok: false, reason: "invalid-act" };
  state.activeAct = act.id;
  state.activeBoss = null;
  state.focusedCardId = act.cardIds[0];
  state.foolX = 0.16;
  state.lastEvent = `Arrived in ${act.octaveLabel} — roam freely across every landmark.`;
  return { ok: true, act };
}

export function travelToCardLandmark(state, cardId) {
  const card = CARDS_BY_ID[cardId];
  if (!card) return { ok: false, reason: "invalid-card" };
  state.activeAct = card.row;
  state.focusedCardId = card.id;
  state.activeBoss = null;
  const coords = ATLAS_COORDS[card.id];
  state.foolX = coords ? Math.min(0.88, Math.max(0.12, coords.x)) : 0.5;
  if (state.octaveSightCol !== null) {
    state.octaveSightCol = card.col;
  }
  state.lastEvent = `Standing before ${card.numeral} ${card.name} (Column ${card.col} · Octave ${POLLACK_ACTS[card.row - 1].roman}).`;
  return { ok: true, card };
}

export function toggleOctaveSight(state, col) {
  if (col === null || col === undefined) {
    state.octaveSightCol = null;
    return { ok: true, activeCol: null };
  }
  const column = POLLACK_COLUMNS.find((c) => c.col === col);
  if (!column) return { ok: false, reason: "invalid-column" };
  state.octaveSightCol = state.octaveSightCol === col ? null : col;
  return { ok: true, activeCol: state.octaveSightCol, column };
}

export function getColumnSightline(state, col) {
  const column = POLLACK_COLUMNS.find((c) => c.col === col);
  if (!column) return null;
  const cards = column.cardIds.map((id) => {
    const card = CARDS_BY_ID[id];
    const gate = getCardGateStatus(state, id);
    return {
      ...card,
      octaveRoman: POLLACK_ACTS[card.row - 1].roman,
      octaveName: POLLACK_ACTS[card.row - 1].name,
      coords: ATLAS_COORDS[id],
      gate,
    };
  });
  return {
    ...column,
    cards,
    forgedCount: cards.filter((c) => c.gate.forged).length,
    totalCount: cards.length,
    pillarLit: cards.filter((c) => c.gate.forged).length > 0,
    pillarComplete: cards.every((c) => c.gate.forged),
  };
}

export function selectPilgrimage(state, symbolId) {
  const sym = SYMBOLS_BY_ID[symbolId];
  if (!sym) return { ok: false, reason: "invalid-symbol" };
  state.activeSymbolId = sym.id;
  const progress = state.pilgrimageProgress[sym.id] || 0;
  const earned = state.bindle.includes(sym.id);
  state.lastEvent = earned
    ? `${sym.name} (${sym.recurrence}/${MAJOR_ARCANA_TOTAL} Major Arcana) is already bound in The Fool's Bindle.`
    : `Pilgrimage active: ${sym.name} (${sym.recurrence}/${MAJOR_ARCANA_TOTAL} Major Arcana) — Stop ${progress + 1}/${sym.stops.length}: ${sym.stops[progress].numeral} ${sym.stops[progress].cardName}.`;
  return { ok: true, symbol: sym, earned, nextStopIndex: progress };
}

export function getPilgrimageStatus(state, symbolId) {
  const sym = SYMBOLS_BY_ID[symbolId];
  if (!sym) return null;
  const completedStops = Math.min(sym.stops.length, state.pilgrimageProgress[sym.id] || 0);
  const earned = state.bindle.includes(sym.id);
  return {
    symbol: sym,
    completedStops,
    totalStops: sym.stops.length,
    earned,
    currentStop: earned ? null : sym.stops[completedStops] || null,
  };
}

export function visitCurrentPilgrimageStop(state, symbolId = state.activeSymbolId) {
  const sym = SYMBOLS_BY_ID[symbolId];
  if (!sym) return { ok: false, reason: "invalid-symbol" };
  if (state.bindle.includes(sym.id)) {
    return { ok: false, reason: "already-earned", symbol: sym };
  }
  const idx = state.pilgrimageProgress[sym.id] || 0;
  const stop = sym.stops[idx];
  if (!stop) return { ok: false, reason: "no-stop" };

  state.pilgrimageProgress[sym.id] = idx + 1;
  state.foolX = stop.spotX;

  const finished = idx + 1 >= sym.stops.length;
  let newlyUnlockedGates = [];
  let rewardedSpell = null;

  if (finished) {
    const beforeUnlocked = new Set(
      MAJOR_ARCANA.filter((c) => getCardGateStatus(state, c.id).unlocked).map((c) => c.id)
    );
    state.bindle.push(sym.id);
    if (sym.rewardSpellId && SPELLS_BY_ID[sym.rewardSpellId]) {
      rewardedSpell = SPELLS_BY_ID[sym.rewardSpellId];
      if (!state.unlockedSpells.includes(rewardedSpell.id)) {
        state.unlockedSpells.push(rewardedSpell.id);
      }
      if (!state.spellHand.includes(rewardedSpell.id)) {
        state.spellHand = [rewardedSpell.id, ...state.spellHand].slice(0, 3);
      }
    }
    newlyUnlockedGates = MAJOR_ARCANA
      .filter((c) => !beforeUnlocked.has(c.id) && getCardGateStatus(state, c.id).unlocked)
      .map((c) => c.id);

    // Auto-select next unearned pilgrimage so flow stays effortless
    const nextUnearned = SYMBOLS.find((s) => !state.bindle.includes(s.id));
    if (nextUnearned) state.activeSymbolId = nextUnearned.id;

    state.lastEvent = `${sym.name} (${sym.recurrence}/${MAJOR_ARCANA_TOTAL}) earned into The Fool's Bindle! ${sym.actionSummary}`;
  } else {
    const nextStop = sym.stops[idx + 1];
    state.lastEvent = `${stop.numeral} ${stop.cardName}: ${stop.sceneCue} Next stop: ${nextStop.numeral} ${nextStop.cardName}.`;
  }

  return {
    ok: true,
    symbol: sym,
    stop,
    stopIndex: idx,
    finished,
    rewardedSpell,
    newlyUnlockedGates,
  };
}

export function getCardGateStatus(state, cardId) {
  const card = CARDS_BY_ID[cardId];
  if (!card) return null;
  const collectedSymbols = card.requiredSymbols.filter((s) => state.bindle.includes(s));
  const missingSymbols = card.requiredSymbols.filter((s) => !state.bindle.includes(s));
  const forged = state.forgedCards.includes(card.id);
  return {
    cardId: card.id,
    unlocked: missingSymbols.length === 0,
    forged,
    collectedSymbols,
    missingSymbols,
    collectedCount: collectedSymbols.length,
    requiredCount: card.requiredSymbols.length,
  };
}

export function enterBossGate(state, cardId) {
  const card = CARDS_BY_ID[cardId];
  if (!card) return { ok: false, reason: "invalid-card" };
  const status = getCardGateStatus(state, cardId);
  if (!status.unlocked) {
    const missingNames = status.missingSymbols.map((id) => SYMBOLS_BY_ID[id]?.name || id).join(", ");
    state.lastEvent = `${card.numeral} ${card.name} Gate is SEALED (${status.collectedCount}/${status.requiredCount} Pieces). Missing: ${missingNames}.`;
    return { ok: false, reason: "locked", status };
  }
  state.activeAct = card.row;
  state.focusedCardId = card.id;
  state.spirit = state.maxSpirit;
  state.ward = 0;
  state.bossLocked = false;
  state.activeBoss = {
    cardId: card.id,
    phaseIndex: 0,
    totalPhases: card.phases.length,
    usedSymbols: [],
    revealedSymbolId: null,
    octaveEvolution: card.octaveEvolution,
    armor: 1,
    guard: 1,
    confused: false,
    delayed: false,
    exposed: false,
  };
  state.lastEvent = `Entered ${card.numeral} ${card.name} — ${card.bossTitle}! Wield all ${card.phases.length} symbol pieces to forge the card.`;
  return { ok: true, card, boss: state.activeBoss };
}

export function applySymbolToBoss(state, symbolId) {
  if (!state.activeBoss) return { ok: false, reason: "no-active-boss" };
  const card = CARDS_BY_ID[state.activeBoss.cardId];
  if (!state.bindle.includes(symbolId)) return { ok: false, reason: "not-in-bindle" };

  const phase = card.phases[state.activeBoss.phaseIndex];
  if (!phase) return { ok: false, reason: "boss-already-done" };

  if (phase.symbolId === symbolId) {
    state.activeBoss.usedSymbols.push(symbolId);
    state.activeBoss.phaseIndex += 1;
    state.activeBoss.revealedSymbolId = null;
    state.bossLocked = false;

    const sym = SYMBOLS_BY_ID[symbolId];
    if (state.activeBoss.phaseIndex >= card.phases.length) {
      const firstTime = !state.forgedCards.includes(card.id);
      if (firstTime) state.forgedCards.push(card.id);
      state.lastForgedCardId = card.id;
      state.activeBoss = null;
      const colStatus = getColumnSightline(state, card.col);
      state.lastEvent = `FORGED ${card.numeral} ${card.name}! ${card.unifiedMeaning}`;
      return {
        ok: true,
        matched: true,
        forged: true,
        firstTime,
        card,
        columnStatus: colStatus,
      };
    }

    const nextPhase = card.phases[state.activeBoss.phaseIndex];
    state.lastEvent = `${sym.name} harmonized! Next: ${nextPhase.challenge}`;
    return {
      ok: true,
      matched: true,
      forged: false,
      phaseIndex: state.activeBoss.phaseIndex,
      nextPhase,
    };
  }

  // Wrong symbol for this phase — atmospheric feedback, never a quiz fail wall
  const boss = state.activeBoss;
  if (boss.confused || boss.delayed) {
    const why = boss.confused ? "Confused" : "Delayed";
    boss.confused = false;
    boss.delayed = false;
    state.lastEvent = `The Archetype is ${why} — its counter-wave never lands! Re-read its gesture.`;
    return { ok: true, matched: false, damaged: false, blockedBy: why.toLowerCase() };
  }
  if (boss.armor > 0) {
    boss.armor -= 1;
    state.lastEvent = `The Archetype's Armor absorbs the recoil! Strip it with a Reversed Minor card.`;
    return { ok: true, matched: false, damaged: false, blockedBy: "armor" };
  }
  if (state.bossLocked) {
    state.bossLocked = false;
    state.lastEvent = `Four of Pentacles Iron Hold absorbed the recoil! Re-read the Archetype's gesture.`;
    return { ok: true, matched: false, damaged: false, blockedBy: "lock" };
  }
  if (boss.exposed) {
    boss.exposed = false;
    const revealed = revealBossResonance(state);
    state.lastEvent = `The Exposed Archetype flinches and shows its true resonance${revealed ? ": " + SYMBOLS_BY_ID[revealed].name : ""}!`;
    return { ok: true, matched: false, damaged: false, blockedBy: "exposed", revealedSymbolId: revealed };
  }
  if (state.ward > 0) {
    state.ward -= 1;
    state.lastEvent = `Grit Ward deflected the Archetype's counter-wave! Try another Bindle relic.`;
    return { ok: true, matched: false, damaged: false, blockedBy: "ward" };
  }

  state.spirit = Math.max(1, state.spirit - 1);
  state.lastEvent = `${SYMBOLS_BY_ID[symbolId].name} glints, yet the Archetype waits for a different resonance.`;
  return { ok: true, matched: false, damaged: true, spirit: state.spirit };
}

export function getSpellOrientation(state, spellId) {
  return state.spellOrientation?.[spellId] === "reversed" ? "reversed" : "upright";
}

export function getSpellFace(spellId, orientation = "upright") {
  const spell = SPELLS_BY_ID[spellId];
  if (!spell) return null;
  return orientation === "reversed" ? spell.reversed : spell.upright;
}

export function flipSpell(state, spellId) {
  const spell = SPELLS_BY_ID[spellId];
  if (!spell) return { ok: false, reason: "invalid-spell" };
  if (!state.spellOrientation || typeof state.spellOrientation !== "object") state.spellOrientation = {};
  const next = getSpellOrientation(state, spellId) === "reversed" ? "upright" : "reversed";
  state.spellOrientation[spellId] = next;
  state.focusedSpellId = spellId;
  const face = getSpellFace(spellId, next);
  const badge = next === "reversed" ? "REVERSED" : "UPRIGHT";
  state.lastEvent = `${spell.name} flipped ${badge} — ${face.kind.toUpperCase()}: ${face.effectLabel}. ${face.meaning}`;
  return { ok: true, spell, orientation: next, face };
}

function revealBossResonance(state) {
  if (!state.activeBoss) return null;
  const card = CARDS_BY_ID[state.activeBoss.cardId];
  const phase = card.phases[state.activeBoss.phaseIndex];
  if (!phase) return null;
  state.activeBoss.revealedSymbolId = phase.symbolId;
  return phase.symbolId;
}

function setCallout(state, spell, orientation, face, detail) {
  const badge = orientation === "reversed" ? "REVERSED" : "UPRIGHT";
  state.lastCallout = {
    spellId: spell.id,
    name: spell.name,
    orientation,
    kind: face.kind,
    effectLabel: face.effectLabel,
    text: `${spell.name} · ${badge} ${face.kind.toUpperCase()} — ${face.effectLabel}${detail ? ": " + detail : ""}`,
    at: Date.now(),
  };
  state.lastEvent = `${state.lastCallout.text}. ${face.meaning}`;
}

export function castMinorSpell(state, spellId, orientation) {
  const spell = SPELLS_BY_ID[spellId];
  if (!spell) return { ok: false, reason: "invalid-spell" };
  if (!state.unlockedSpells.includes(spellId)) return { ok: false, reason: "spell-locked" };

  const faceOrientation = orientation === "reversed" || orientation === "upright"
    ? orientation
    : getSpellOrientation(state, spellId);
  const face = getSpellFace(spellId, faceOrientation);
  const boss = state.activeBoss;
  const type = face.effectType;
  let detail = "";
  let bossResult = null;
  let visitResult = null;

  // ---------- UPRIGHT: Spells & Skills ----------
  if (faceOrientation === "upright") {
    if (type === "heal") {
      state.spirit = Math.min(state.maxSpirit, state.spirit + 2);
      detail = "+2 Spirit restored";
    } else if (type === "ward") {
      state.ward += 1;
      detail = "Grit Ward raised";
    } else if (type === "lock") {
      state.bossLocked = true;
      detail = "Archetype retaliation locked";
    } else if (type === "passage") {
      state.spirit = Math.min(state.maxSpirit, state.spirit + 1);
      state.ward += 1;
      detail = "+1 Spirit & +1 Grit Ward";
    } else if (type === "root") {
      state.spirit = Math.min(state.maxSpirit, state.spirit + 1);
      detail = "Grounded +1 Spirit";
    } else if (type === "clarity" || type === "attune") {
      const revealed = revealBossResonance(state);
      if (revealed) {
        detail = `Reveals resonance with ${SYMBOLS_BY_ID[revealed].name}`;
      } else {
        const sym = SYMBOLS_BY_ID[state.activeSymbolId];
        const p = getPilgrimageStatus(state, sym.id);
        detail = p && p.currentStop
          ? `Spot ${sym.name} on ${p.currentStop.numeral} ${p.currentStop.cardName} (${p.currentStop.placement})`
          : "Clarity settles over the road";
      }
    } else if (type === "surge") {
      if (boss) {
        const card = CARDS_BY_ID[boss.cardId];
        const phase = card.phases[boss.phaseIndex];
        if (phase && state.bindle.includes(phase.symbolId)) {
          bossResult = applySymbolToBoss(state, phase.symbolId);
          detail = bossResult.forged ? "The phase ignites and the card is forged" : "Surges through the current phase";
        } else {
          detail = "The spark needs its Symbol Relic in your Bindle";
        }
      } else {
        visitResult = visitCurrentPilgrimageStop(state, state.activeSymbolId);
        detail = visitResult.ok ? "Surges through the active pilgrimage stop" : "The spark finds this stop already complete";
      }
    }
  } else {
    // ---------- REVERSED: Debuffs & Shadow-Skills ----------
    if (type === "confuse") {
      if (boss) {
        boss.confused = true;
        detail = "The Archetype is confused — its next counter-wave fizzles";
      } else {
        detail = "Scattered sparks light the road ahead";
      }
    } else if (type === "drain-guard") {
      if (boss) {
        if (boss.guard > 0) {
          boss.guard -= 1;
          if (boss.guard === 0) boss.exposed = true;
          detail = boss.exposed ? "Guard drained to nothing — the Archetype is Exposed" : "Archetype Guard drained";
        } else {
          boss.exposed = true;
          detail = "No Guard left — the Archetype is Exposed";
        }
      } else {
        detail = "Worn defenses crumble along the road";
      }
    } else if (type === "expose") {
      if (boss) {
        boss.exposed = true;
        const revealed = revealBossResonance(state);
        detail = revealed
          ? `Vulnerability exposed — resonance with ${SYMBOLS_BY_ID[revealed].name}`
          : "Vulnerability exposed";
      } else {
        detail = "The spill reveals what the road was hiding";
      }
    } else if (type === "sever") {
      if (boss) {
        const had = boss.armor;
        boss.armor = 0;
        detail = had > 0 ? "Armor bond severed" : "The Archetype had no Armor left to sever";
      }
      state.spirit = Math.min(state.maxSpirit, state.spirit + 1);
      detail = (detail ? detail + " · " : "") + "+1 Spirit drawn back";
    } else if (type === "strip-armor") {
      if (boss) {
        const had = boss.armor;
        boss.armor = 0;
        detail = had > 0 ? "Archetype Armor stripped away" : "No Armor remained";
      } else {
        detail = "The clouded edge cuts trail-fog aside";
      }
    } else if (type === "delay") {
      if (boss) {
        boss.delayed = true;
        if (boss.guard > 0) boss.guard -= 1;
        if (boss.guard === 0) boss.exposed = true;
        detail = "Archetype charge delayed and its Guard slips";
      } else {
        detail = "The stalled crossing slows every shadow on the road";
      }
    } else if (type === "uproot") {
      if (boss) {
        boss.armor = 0;
        boss.guard = 0;
        boss.exposed = true;
        detail = "Footing uprooted — Armor and Guard stripped, Archetype Exposed";
      } else {
        detail = "Lost seeds loosen the packed earth";
      }
    } else if (type === "pry-loose") {
      if (boss) {
        boss.guard = 0;
        boss.exposed = true;
        const revealed = revealBossResonance(state);
        detail = revealed
          ? `Guard pried open — exposed resonance with ${SYMBOLS_BY_ID[revealed].name}`
          : "Guard pried open — Archetype Exposed";
      } else {
        detail = "The clinging grip lets go";
      }
    }
  }

  setCallout(state, spell, faceOrientation, face, detail);
  return {
    ok: true,
    spell,
    orientation: faceOrientation,
    face,
    effect: type,
    revealedSymbolId: state.activeBoss?.revealedSymbolId ?? null,
    detail,
    callout: state.lastCallout,
    bossResult,
    visitResult,
    spirit: state.spirit,
    ward: state.ward,
  };
}

export function getJourneySummary(state) {
  const columns = POLLACK_COLUMNS.map((c) => getColumnSightline(state, c.col));
  return {
    bindleCount: state.bindle.length,
    totalSymbols: SYMBOLS.length,
    forgedCount: state.forgedCards.length,
    totalCards: MAJOR_ARCANA.length,
    unlockedGatesCount: MAJOR_ARCANA.filter((c) => getCardGateStatus(state, c.id).unlocked).length,
    completedColumns: columns.filter((c) => c.pillarComplete).length,
    totalColumns: POLLACK_COLUMNS.length,
    worldComplete: state.forgedCards.length === MAJOR_ARCANA.length,
  };
}


export const FOOL_ORIGIN = {
  id: "fool",
  numeral: "0",
  cardIndex: 0,
  name: "The Fool",
  row: 0,
  col: 0,
  hue: "#f4c852",
  requiredSymbols: ["red-rose-white-lily", "solar-disc", "golden-sky", "distant-mountains"],
};

// Radial 3-concentric-ring, 7-spoke Pollack mandala coordinates (normalized around center 0.5, 0.5)
export const RADIAL_COORDS = (() => {
  const map = {
    fool: { cx: 0.5, cy: 0.5, ring: 0, col: 0, angle: -Math.PI / 2, radius: 0 },
  };
  const ringRadii = { 1: 0.175, 2: 0.305, 3: 0.435 };
  for (const card of MAJOR_ARCANA) {
    const angle = -Math.PI / 2 + ((card.col - 1) / 7) * Math.PI * 2;
    const radius = ringRadii[card.row];
    map[card.id] = {
      cx: 0.5 + Math.cos(angle) * radius,
      cy: 0.5 + Math.sin(angle) * radius,
      ring: card.row,
      col: card.col,
      angle,
      radius,
    };
  }
  return map;
})();

export function getCardMeta(cardId) {
  if (cardId === "fool") return FOOL_ORIGIN;
  return CARDS_BY_ID[cardId] || null;
}

export function getCardSceneSymbols(cardId) {
  const meta = getCardMeta(cardId);
  if (!meta) return [];
  const set = new Set(meta.requiredSymbols || []);
  for (const sym of SYMBOLS) {
    if (sym.stops.some((st) => st.cardIndex === meta.cardIndex)) {
      set.add(sym.id);
    }
  }
  return [...set].filter((id) => Boolean(SYMBOLS_BY_ID[id]));
}

export function isSymbolSpottedOnCard(state, cardId, symbolId) {
  const meta = getCardMeta(cardId);
  if (!meta) return false;
  if (state.bindle.includes(symbolId)) return true;
  const arr = state.spottedStops?.[symbolId];
  return Array.isArray(arr) && arr.includes(meta.cardIndex);
}

export function collectSceneSymbol(state, cardId, symbolId) {
  const meta = getCardMeta(cardId);
  const sym = SYMBOLS_BY_ID[symbolId];
  if (!meta || !sym) return { ok: false, reason: "invalid-target" };
  if (state.bindle.includes(sym.id)) {
    return { ok: true, alreadyEarned: true, symbol: sym };
  }
  if (!state.spottedStops || typeof state.spottedStops !== "object") {
    state.spottedStops = {};
  }
  const spotted = Array.isArray(state.spottedStops[sym.id]) ? state.spottedStops[sym.id] : [];
  if (spotted.includes(meta.cardIndex)) {
    const nextStop = sym.stops.find((st) => !spotted.includes(st.cardIndex)) || null;
    state.activeSymbolId = sym.id;
    return {
      ok: true,
      alreadySpottedHere: true,
      symbol: sym,
      progress: state.pilgrimageProgress[sym.id] || spotted.length,
      totalStops: sym.stops.length,
      nextStop,
    };
  }
  const nextSpotted = [...spotted, meta.cardIndex];
  state.spottedStops[sym.id] = nextSpotted;
  const nextProgress = Math.min(
    sym.stops.length,
    Math.max((state.pilgrimageProgress[sym.id] || 0) + 1, nextSpotted.length)
  );
  state.pilgrimageProgress[sym.id] = nextProgress;
  state.activeSymbolId = sym.id;

  const finished = nextProgress >= sym.stops.length;
  let newlyUnlockedGates = [];
  if (finished) {
    if (!state.bindle.includes(sym.id)) {
      state.bindle.push(sym.id);
    }
    if (sym.rewardSpellId && SPELLS_BY_ID[sym.rewardSpellId]) {
      if (!state.unlockedSpells.includes(sym.rewardSpellId)) {
        state.unlockedSpells.push(sym.rewardSpellId);
      }
      if (state.spellHand.length < 3 && !state.spellHand.includes(sym.rewardSpellId)) {
        state.spellHand.push(sym.rewardSpellId);
      }
    }
    newlyUnlockedGates = MAJOR_ARCANA
      .filter((c) => c.requiredSymbols.includes(sym.id) && getCardGateStatus(state, c.id).unlocked && !state.forgedCards.includes(c.id))
      .map((c) => c.id);
    state.lastEvent = `${sym.name} bound into your Bindle!`;
  } else {
    state.lastEvent = `${sym.name} spotted (${nextProgress}/${sym.stops.length})`;
  }
  const nextStop = finished
    ? null
    : sym.stops.find((st) => !nextSpotted.includes(st.cardIndex)) || sym.stops[nextProgress] || null;
  return {
    ok: true,
    finished,
    symbol: sym,
    progress: nextProgress,
    totalStops: sym.stops.length,
    nextStop,
    newlyUnlockedGates,
    rewardSpellId: finished ? sym.rewardSpellId : null,
  };
}

export function getColumnPerspective(cardId) {
  const card = CARDS_BY_ID[cardId];
  if (!card) return null;
  const col = POLLACK_COLUMNS.find((c) => c.col === card.col);
  if (!col) return null;
  const triad = col.cardIds.map((id) => CARDS_BY_ID[id]);
  return {
    col: col.col,
    name: col.name,
    hue: col.hue,
    current: card,
    octave1: triad[0],
    octave2: triad[1],
    octave3: triad[2],
    others: triad.filter((c) => c.id !== card.id),
  };
}

// ---------------------------------------------------------------------------
// Super Mario Bros. 3-style overhead spiral world map (Archimedean spiral road)
// 0 The Fool sits at the center; cards 1..21 wind outward along one continuous
// road. Every 7 cards completes one full turn, so each Pollack column stays
// dead-straight on its radial spoke: Column 1 = I, VIII, XV ... Column 7 = VII, XIV, XXI.
// ---------------------------------------------------------------------------
export const SPIRAL = {
  rStart: 0.25,
  rStep: 0.0365,
  spokes: 7,
};

export function spiralAngle(n) {
  if (n <= 0) return -Math.PI / 2;
  return -Math.PI / 2 + ((n - 1) % 7) * (Math.PI * 2 / 7);
}

export function spiralRadius(n) {
  if (n <= 0) return 0;
  return SPIRAL.rStart + (n - 1) * SPIRAL.rStep;
}

// Continuous position for any fractional road parameter t in [0, 21].
// t in [0, 1] runs straight out from the center to I The Magician.
export function spiralPointAt(t) {
  const tt = Math.max(0, Math.min(21, t));
  if (tt <= 1) {
    const angle = -Math.PI / 2;
    const radius = SPIRAL.rStart * tt;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, angle, radius, t: tt };
  }
  const angle = -Math.PI / 2 + (tt - 1) * (Math.PI * 2 / 7);
  const radius = SPIRAL.rStart + (tt - 1) * SPIRAL.rStep;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, angle, radius, t: tt };
}

export function cardIndexForId(cardId) {
  if (cardId === "fool") return 0;
  const c = CARDS_BY_ID[cardId];
  return c ? c.cardIndex : 0;
}

export function cardIdForIndex(n) {
  if (n <= 0) return "fool";
  const c = MAJOR_ARCANA.find((x) => x.cardIndex === n);
  return c ? c.id : "fool";
}

// Sampled polyline along the spiral road between two card indices (inclusive).
export function spiralRoadPath(fromIndex, toIndex, samplesPerCard = 12) {
  const a = Math.max(0, Math.min(21, fromIndex));
  const b = Math.max(0, Math.min(21, toIndex));
  const span = Math.abs(b - a);
  if (span === 0) return [spiralPointAt(a)];
  const steps = Math.max(2, Math.ceil(span * samplesPerCard));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(spiralPointAt(a + (b - a) * (i / steps)));
  }
  return pts;
}

export const SPIRAL_COORDS = (() => {
  const map = {
    fool: { cx: 0.5, cy: 0.5, x: 0, y: 0, ring: 0, col: 0, angle: -Math.PI / 2, radius: 0, index: 0 },
  };
  for (const card of MAJOR_ARCANA) {
    const n = card.cardIndex;
    const p = spiralPointAt(n);
    map[card.id] = {
      cx: 0.5 + p.x * 0.5,
      cy: 0.5 + p.y * 0.5,
      x: p.x,
      y: p.y,
      ring: card.row,
      col: card.col,
      angle: spiralAngle(n),
      radius: spiralRadius(n),
      index: n,
    };
  }
  return map;
})();

// Where The Fool stands on the spiral map.
export function getMapNodeId(state) {
  const id = state.mapNodeId;
  return id === "fool" || CARDS_BY_ID[id] ? id : "fool";
}

export function setMapNode(state, cardId) {
  if (cardId === "fool" || CARDS_BY_ID[cardId]) state.mapNodeId = cardId;
  return getMapNodeId(state);
}

// Active symbol pilgrimage, drawn right on the spiral map.
export function getActiveQuestTrail(state) {
  let sym = SYMBOLS_BY_ID[state.activeSymbolId];
  if (!sym || state.bindle.includes(sym.id)) {
    sym = SYMBOLS.find((s) => !state.bindle.includes(s.id)) || null;
  }
  if (!sym) return { symbol: null, remaining: [], nextCardId: null, complete: true };
  const spotted = Array.isArray(state.spottedStops?.[sym.id]) ? state.spottedStops[sym.id] : [];
  const remaining = sym.stops
    .filter((st) => !spotted.includes(st.cardIndex))
    .map((st) => ({ ...st, cardId: cardIdForIndex(st.cardIndex) }));
  return {
    symbol: sym,
    remaining,
    nextCardId: remaining[0]?.cardId || null,
    spottedCount: sym.stops.length - remaining.length,
    totalStops: sym.stops.length,
    complete: remaining.length === 0,
  };
}

// ---------------------------------------------------------------------------
// Sanctuary save: II The High Priestess is the ONLY place progress is written.
// ---------------------------------------------------------------------------
export const SANCTUARY_CARD_ID = "high-priestess";

export function isSanctuaryCard(cardId) {
  return cardId === SANCTUARY_CARD_ID;
}

// Returns the serialized save string when communing at the High Priestess, else null.
export function sanctuarySavePayload(state, cardId) {
  if (!isSanctuaryCard(cardId)) return null;
  state.sanctuarySaves = (state.sanctuarySaves || 0) + 1;
  return serializeState(state);
}

// The little white dog walks BESIDE the Fool: offset perpendicular to travel, never behind/under him.
export function dogBesideOffset(dir, distance = 1) {
  const len = Math.hypot(dir?.x || 0, dir?.y || 0) || 1;
  const dx = (dir?.x ?? 0) / len;
  const dy = (dir && typeof dir.y === "number" ? dir.y : 1) / len;
  // perpendicular (rotate 90°), biased slightly backward so he reads as a companion at heel
  return { x: -dy * distance - dx * distance * 0.12, y: dx * distance - dy * distance * 0.12 };
}
