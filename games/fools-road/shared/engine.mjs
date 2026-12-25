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
    forgedCards: [],
    unlockedSpells: ["ace-of-swords", "ace-of-cups", "ace-of-wands"],
    spellHand: ["ace-of-swords", "ace-of-cups", "ace-of-wands"],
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
  if (state.bossLocked) {
    state.bossLocked = false;
    state.lastEvent = `Four of Pentacles Iron Hold absorbed the recoil! Re-read the Archetype's gesture.`;
    return { ok: true, matched: false, damaged: false, blockedBy: "lock" };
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

export function castMinorSpell(state, spellId) {
  const spell = SPELLS_BY_ID[spellId];
  if (!spell) return { ok: false, reason: "invalid-spell" };
  if (!state.unlockedSpells.includes(spellId)) return { ok: false, reason: "spell-locked" };

  if (spell.effectType === "heal") {
    state.spirit = Math.min(state.maxSpirit, state.spirit + 2);
    state.lastEvent = `${spell.name} (${spell.effectLabel}): +2 Spirit restored!`;
    return { ok: true, spell, effect: "heal", spirit: state.spirit };
  }

  if (spell.effectType === "ward") {
    state.ward += 1;
    state.lastEvent = `${spell.name} (${spell.effectLabel}): Grit Ward raised!`;
    return { ok: true, spell, effect: "ward", ward: state.ward };
  }

  if (spell.effectType === "lock") {
    state.bossLocked = true;
    state.lastEvent = `${spell.name} (${spell.effectLabel}): Archetype retaliation locked!`;
    return { ok: true, spell, effect: "lock" };
  }

  if (spell.effectType === "passage") {
    state.spirit = Math.min(state.maxSpirit, state.spirit + 1);
    state.ward += 1;
    state.lastEvent = `${spell.name} (${spell.effectLabel}): +1 Spirit & +1 Grit Ward!`;
    return { ok: true, spell, effect: "passage", spirit: state.spirit, ward: state.ward };
  }

  if (spell.effectType === "root") {
    state.spirit = Math.min(state.maxSpirit, state.spirit + 1);
    state.lastEvent = `${spell.name} (${spell.effectLabel}): Grounded +1 Spirit!`;
    return { ok: true, spell, effect: "root", spirit: state.spirit };
  }

  if (spell.effectType === "clarity" || spell.effectType === "attune") {
    if (state.activeBoss) {
      const card = CARDS_BY_ID[state.activeBoss.cardId];
      const phase = card.phases[state.activeBoss.phaseIndex];
      if (phase) {
        state.activeBoss.revealedSymbolId = phase.symbolId;
        const symName = SYMBOLS_BY_ID[phase.symbolId].name;
        state.lastEvent = `${spell.name} (${spell.effectLabel}): Reveals resonance with ${symName}!`;
        return { ok: true, spell, effect: "reveal", revealedSymbolId: phase.symbolId };
      }
    }
    const sym = SYMBOLS_BY_ID[state.activeSymbolId];
    const p = getPilgrimageStatus(state, sym.id);
    if (p && p.currentStop) {
      state.lastEvent = `${spell.name} (${spell.effectLabel}): Spot ${sym.name} on ${p.currentStop.numeral} ${p.currentStop.cardName} (${p.currentStop.placement}).`;
    }
    return { ok: true, spell, effect: "reveal" };
  }

  if (spell.effectType === "surge") {
    if (state.activeBoss) {
      const card = CARDS_BY_ID[state.activeBoss.cardId];
      const phase = card.phases[state.activeBoss.phaseIndex];
      if (phase && state.bindle.includes(phase.symbolId)) {
        const res = applySymbolToBoss(state, phase.symbolId);
        return { ok: true, spell, effect: "surge", bossResult: res };
      }
    }
    // On the open road, Ace of Wands surges straight through the active pilgrimage stop!
    const visit = visitCurrentPilgrimageStop(state, state.activeSymbolId);
    return { ok: true, spell, effect: "surge", visitResult: visit };
  }

  return { ok: true, spell };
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
