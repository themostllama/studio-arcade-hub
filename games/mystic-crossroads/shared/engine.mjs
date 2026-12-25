import {
  DECK_78,
  CARD_BY_ID,
  OCTAVES,
  POLLACK_COLUMNS,
  ASTRO_DIE,
  RUNE_DIE,
} from "./deck78.mjs";

export const PATH_SLOTS = ["past", "present", "future", "advice"];
export const ALL_SLOTS = ["journey", "past", "present", "future", "advice"];

export const SLOT_META = {
  journey: {
    key: "journey",
    phaseIndex: 0,
    label: "Journey",
    subtitle: "The Theme You Carry",
    fateWhisper: "Three thresholds shimmer on the velvet cloth. Choose the card that names the spirit of your walk.",
  },
  past: {
    key: "past",
    phaseIndex: 1,
    label: "Past",
    subtitle: "Roots Behind You",
    fateWhisper: "What echoes from the road already walked? Select the card that shaped how you arrived here.",
  },
  present: {
    key: "present",
    phaseIndex: 2,
    label: "Present",
    subtitle: "Ground Beneath Your Feet",
    fateWhisper: "Stand still at the center of the cloth. Which card mirrors the living tension of this moment?",
  },
  future: {
    key: "future",
    phaseIndex: 3,
    label: "Future",
    subtitle: "Horizon Unfolding",
    fateWhisper: "Look down the lantern-lit road ahead. Which current is gathering momentum toward you?",
  },
  advice: {
    key: "advice",
    phaseIndex: 4,
    label: "Advice",
    subtitle: "Lantern for the Walk",
    fateWhisper: "Before the Final Crossroads opens, the Fates offer counsel. Choose the compass you will carry.",
  },
};

export function createRng(seed) {
  if (typeof seed === "function") return seed;
  if (seed === undefined || seed === null) return () => Math.random();
  let s = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function drawFromDeck(state, rng, reversedChance = 0.3) {
  if (state.deck.length === 0) {
    throw new Error("Deck exhausted");
  }
  const cardId = state.deck.pop();
  const reversed = rng() < reversedChance;
  return {
    cardId,
    reversed,
    initialReversed: reversed,
    offeredBy: "The Fates Deck",
    diceRoll: null,
    note: "",
    swappedFromCrossroads: false,
  };
}

function replenishFateHand(state, fate, rng) {
  while (fate.hand.length < 3 && state.deck.length > 0) {
    fate.hand.push(drawFromDeck(state, rng));
  }
}

function preparePhaseOfferings(state, rng) {
  state.offerings = [];
  state.pendingSlotKey = null;
  state.lastRevealedFate = null;

  if (state.mode === "solo" || state.phase === "journey") {
    // Solo mode (or Phase 0 Journey): Deck deals 3 candidate cards directly to Traveler
    for (let i = 0; i < 3; i++) {
      state.offerings.push(drawFromDeck(state, rng));
    }
    state.groupStep = null;
    state.activeFateIndex = 0;
    return;
  }

  // Group mode for Past/Present/Future/Advice:
  // Each Fate picks 1 card secretly from their 3-card hand via a privacy handoff screen
  for (const fate of state.fates) {
    replenishFateHand(state, fate, rng);
  }
  state.activeFateIndex = 0;
  state.groupStep = "handoff";
}

export function createGame({
  mode = "solo",
  travelerName = "Traveler",
  fateNames = [],
  intention = "",
  seed = null,
} = {}) {
  const rng = createRng(seed);
  const deck = shuffleInPlace(DECK_78.map((c) => c.id), rng);

  const normalizedMode = mode === "group" ? "group" : "solo";
  const cleanFates =
    normalizedMode === "group"
      ? (fateNames.length > 0 ? fateNames : ["Fate 1", "Fate 2"])
          .slice(0, 4)
          .map((name, idx) => ({
            id: `fate-${idx + 1}`,
            name: String(name || `Fate ${idx + 1}`).trim() || `Fate ${idx + 1}`,
            hand: [],
          }))
      : [];

  const state = {
    version: 1,
    id: `mc-${Date.now().toString(36)}-${Math.floor(rng() * 1e6).toString(36)}`,
    createdAt: new Date().toISOString(),
    mode: normalizedMode,
    travelerName: String(travelerName || "Traveler").trim() || "Traveler",
    intention: String(intention || "").trim(),
    fates: cleanFates,
    deck,
    phase: "journey", // journey -> past -> present -> future -> advice -> crossroads -> synthesis
    stage: "choose",  // choose | resolve | final-decision | complete
    groupStep: null,  // null | "handoff" | "fate-pick" | "traveler-handoff"
    activeFateIndex: 0,
    offerings: [],
    pendingSlotKey: null,
    lastRevealedFate: null,
    slots: {
      journey: null,
      past: null,
      present: null,
      future: null,
      advice: null,
    },
    crossroadsCard: null, // Placed face-down after Journey is chosen
    crossroadsDecision: null, // null | { action: "accept" } | { action: "swap", targetSlot, replacedCard }
    diceBudget: 3,
    diceRemaining: 3,
    diceHistory: [],
    synthesis: null,
  };

  if (normalizedMode === "group") {
    for (const fate of state.fates) {
      replenishFateHand(state, fate, rng);
    }
  }

  preparePhaseOfferings(state, rng);
  return state;
}

// Group Mode: Fate acknowledges privacy handoff screen
export function confirmFateHandoff(state) {
  if (state.mode !== "group" || state.groupStep !== "handoff") {
    throw new Error("Not waiting for Fate handoff");
  }
  state.groupStep = "fate-pick";
  return state;
}

// Group Mode: Active Fate secretly picks 1 card from their private hand (and can optionally choose orientation or keep natural)
export function submitFateOffering(state, handIndex, rngInput) {
  const rng = createRng(rngInput);
  if (state.mode !== "group" || state.groupStep !== "fate-pick") {
    throw new Error("Not waiting for Fate offering");
  }
  const fate = state.fates[state.activeFateIndex];
  if (!fate || handIndex < 0 || handIndex >= fate.hand.length) {
    throw new Error("Invalid Fate hand index");
  }
  const [chosen] = fate.hand.splice(handIndex, 1);
  chosen.offeredBy = fate.name;
  state.offerings.push(chosen);
  replenishFateHand(state, fate, rng);

  state.activeFateIndex += 1;
  if (state.activeFateIndex < state.fates.length) {
    state.groupStep = "handoff";
  } else {
    // Ensure at least 3 offerings (if 1 or 2 Fates, The Fates Deck tops up to 3)
    while (state.offerings.length < 3 && state.deck.length > 0) {
      state.offerings.push(drawFromDeck(state, rng));
    }
    // Shuffle offerings so Traveler cannot tell which Fate offered which card
    shuffleInPlace(state.offerings, rng);
    state.groupStep = "traveler-handoff";
  }
  return state;
}

// Group Mode: Hand device back to Traveler so they see the anonymous offerings
export function confirmTravelerHandoff(state) {
  if (state.mode !== "group" || state.groupStep !== "traveler-handoff") {
    throw new Error("Not waiting for Traveler handoff");
  }
  state.groupStep = null;
  return state;
}

// Traveler selects 1 of the offered cards for the current phase
export function selectOffering(state, offeringIndex, rngInput) {
  const rng = createRng(rngInput);
  if (state.stage !== "choose" || state.groupStep !== null) {
    throw new Error("Cannot select an offering right now");
  }
  if (offeringIndex < 0 || offeringIndex >= state.offerings.length) {
    throw new Error("Invalid offering index");
  }

  const chosen = state.offerings[offeringIndex];
  const slotKey = state.phase;
  state.slots[slotKey] = chosen;
  state.pendingSlotKey = slotKey;
  state.lastRevealedFate = chosen.offeredBy;
  state.offerings = [];

  // Phase 0 (Journey): automatically place 1 unseen face-down card on Crossroads!
  if (slotKey === "journey" && !state.crossroadsCard) {
    state.crossroadsCard = drawFromDeck(state, rng);
    state.crossroadsCard.offeredBy = "The Unseen Crossroads";
  }

  state.stage = "resolve";
  return state;
}

// Optional: Traveler writes a brief reflection note for the current resolved slot
export function setSlotNote(state, slotKey, note) {
  const slot = state.slots[slotKey];
  if (!slot) throw new Error(`No card in slot ${slotKey}`);
  slot.note = String(note || "").trim().slice(0, 400);
  return state;
}

// Mystic Dice: Spend 1 of the 3 journey rolls on the current resolved slot
// Rolls 2d6 (sum >= 7 flips Upright <-> Reversed) + Astrological Die + Elder Futhark Rune Die
export function rollMysticDice(state, rngInput) {
  const rng = createRng(rngInput);
  if (state.stage !== "resolve" || !state.pendingSlotKey) {
    throw new Error("Mystic Dice can only be rolled right after selecting a card");
  }
  if (state.diceRemaining <= 0) {
    throw new Error("No Mystic Dice rolls remaining");
  }
  const slotKey = state.pendingSlotKey;
  const entry = state.slots[slotKey];
  if (!entry) throw new Error("Missing slot entry");
  if (entry.diceRoll) {
    throw new Error("Mystic Dice already rolled for this phase");
  }

  const die1 = Math.floor(rng() * 6) + 1;
  const die2 = Math.floor(rng() * 6) + 1;
  const sum = die1 + die2;
  const flipped = sum >= 7;

  const astro = ASTRO_DIE[Math.floor(rng() * ASTRO_DIE.length)];
  const rune = RUNE_DIE[Math.floor(rng() * RUNE_DIE.length)];

  if (flipped) {
    entry.reversed = !entry.reversed;
  }

  const result = {
    slotKey,
    die1,
    die2,
    sum,
    flipped,
    resultingOrientation: entry.reversed ? "reversed" : "upright",
    astro,
    rune,
  };

  entry.diceRoll = result;
  state.diceRemaining -= 1;
  state.diceHistory.push(result);
  return result;
}

// Advance from Phase Resolution to the next phase
export function advancePhase(state, rngInput) {
  const rng = createRng(rngInput);
  if (state.stage !== "resolve") {
    throw new Error("Not ready to advance phase");
  }
  const idx = ALL_SLOTS.indexOf(state.phase);
  if (idx === -1) throw new Error("Unexpected phase");

  if (idx < ALL_SLOTS.length - 1) {
    state.phase = ALL_SLOTS[idx + 1];
    state.stage = "choose";
    preparePhaseOfferings(state, rng);
  } else {
    // All 5 slots laid -> enter Phase 5: The Final Crossroads
    state.phase = "crossroads";
    state.stage = "final-decision";
    state.pendingSlotKey = null;
  }
  return state;
}

// Phase 5: Accept the Path as laid (no swap)
export function acceptPath(state) {
  if (state.phase !== "crossroads" || state.stage !== "final-decision") {
    throw new Error("Not at the Final Crossroads");
  }
  state.crossroadsDecision = {
    action: "accept",
    unseenCard: state.crossroadsCard,
  };
  state.phase = "synthesis";
  state.stage = "complete";
  state.synthesis = synthesizeReading(state);
  return state;
}

// Phase 5: Blindly swap the unseen face-down Crossroads card into ANY of Past/Present/Future/Advice
export function swapWithCrossroads(state, targetSlot) {
  if (state.phase !== "crossroads" || state.stage !== "final-decision") {
    throw new Error("Not at the Final Crossroads");
  }
  if (!PATH_SLOTS.includes(targetSlot)) {
    throw new Error(`Crossroads swap target must be one of: ${PATH_SLOTS.join(", ")}`);
  }
  const replacedCard = state.slots[targetSlot];
  const revealedCrossroads = {
    ...state.crossroadsCard,
    swappedFromCrossroads: true,
    note: replacedCard?.note || "",
  };

  state.slots[targetSlot] = revealedCrossroads;
  state.crossroadsDecision = {
    action: "swap",
    targetSlot,
    replacedCard,
    revealedCard: revealedCrossroads,
  };
  state.phase = "synthesis";
  state.stage = "complete";
  state.synthesis = synthesizeReading(state);
  return state;
}

// Phase 6: Pollack-style Narrative Synthesis Engine
export function synthesizeReading(state) {
  const entries = ALL_SLOTS.map((key) => {
    const slot = state.slots[key];
    const card = CARD_BY_ID[slot.cardId];
    const orientation = slot.reversed ? "reversed" : "upright";
    const meaning = slot.reversed ? card.reversed : card.upright;
    return {
      slotKey: key,
      slotLabel: SLOT_META[key].label,
      slotSubtitle: SLOT_META[key].subtitle,
      card,
      orientation,
      meaning,
      offeredBy: slot.offeredBy,
      diceRoll: slot.diceRoll,
      note: slot.note || "",
      swappedFromCrossroads: Boolean(slot.swappedFromCrossroads),
    };
  });

  // 1. Pollack 3x7 Major Arcana Octave & Vertical Column Resonance
  const majors = entries.filter((e) => e.card.arcana === "major");
  const octaveBuckets = new Map();
  const columnBuckets = new Map();

  for (const m of majors) {
    if (m.card.octave !== null) {
      if (!octaveBuckets.has(m.card.octave)) octaveBuckets.set(m.card.octave, []);
      octaveBuckets.get(m.card.octave).push(m);
    }
    if (m.card.column && m.card.column >= 1 && m.card.column <= 7) {
      if (!columnBuckets.has(m.card.column)) columnBuckets.set(m.card.column, []);
      columnBuckets.get(m.card.column).push(m);
    }
  }

  const columnEchoes = [];
  for (const [colNum, list] of columnBuckets.entries()) {
    if (list.length >= 2) {
      const colInfo = POLLACK_COLUMNS[colNum];
      columnEchoes.push({
        column: colNum,
        title: colInfo.title,
        arc: colInfo.arc,
        cards: list.map((x) => ({ slotLabel: x.slotLabel, name: x.card.name, roman: x.card.roman, octave: x.card.octave })),
      });
    }
  }

  const octaveClusters = [];
  for (const [octNum, list] of octaveBuckets.entries()) {
    if (list.length >= 2) {
      const octInfo = OCTAVES[octNum];
      octaveClusters.push({
        octave: octNum,
        name: octInfo.name,
        summary: octInfo.summary,
        cards: list.map((x) => ({ slotLabel: x.slotLabel, name: x.card.name, roman: x.card.roman })),
      });
    }
  }

  // 2. Elemental & Suit Balance
  const elements = { Fire: 0, Water: 0, Air: 0, Earth: 0 };
  const suits = { wands: 0, cups: 0, swords: 0, pentacles: 0, major: 0 };
  let reversedCount = 0;

  for (const e of entries) {
    if (elements[e.card.element] !== undefined) elements[e.card.element] += 1;
    if (e.card.arcana === "major") suits.major += 1;
    else if (e.card.suit) suits[e.card.suit] += 1;
    if (e.orientation === "reversed") reversedCount += 1;
  }

  const sortedElements = Object.entries(elements).sort((a, b) => b[1] - a[1]);
  const dominantElement = sortedElements[0][0];
  const missingElements = sortedElements.filter(([, count]) => count === 0).map(([el]) => el);

  const elementGuidance = {
    Fire: "Creative will, courage, and catalytic motion drive this spread—act warmly without burning past your own center.",
    Water: "Emotional depth, intuition, and relational honesty hold the real key here—let felt truth speak before forcing plans.",
    Air: "Clarity, perspective, and clean truth-telling shape the path—name things accurately without overthinking your heart away.",
    Earth: "Craft, patience, body wisdom, and tangible stewardship anchor this chapter—trust small, durable steps.",
  }[dominantElement];

  // 3. Crossroads Turning Point summary
  let crossroadsNarrative = "";
  if (state.crossroadsDecision?.action === "swap") {
    const targetLabel = SLOT_META[state.crossroadsDecision.targetSlot].label;
    const oldCard = CARD_BY_ID[state.crossroadsDecision.replacedCard.cardId];
    const newCard = CARD_BY_ID[state.crossroadsDecision.revealedCard.cardId];
    const newOrient = state.crossroadsDecision.revealedCard.reversed ? "Reversed" : "Upright";
    crossroadsNarrative = `At the Final Crossroads, you trusted the unseen card and blindly replaced ${oldCard.name} in the ${targetLabel} position. Flipping the veil revealed ${newCard.name} (${newOrient})—an unscripted pivot that reframes the entire arc.`;
  } else if (state.crossroadsDecision?.action === "accept") {
    const roadNotTaken = CARD_BY_ID[state.crossroadsDecision.unseenCard.cardId];
    crossroadsNarrative = `At the Final Crossroads, you chose to Accept the Path as laid, claiming authorship over the story you shaped. Beneath the untouched Crossroads cloth rested ${roadNotTaken.name}—the road not taken.`;
  }

  // 4. Cohesive Pollack Story Opening & Closing
  const journey = entries[0];
  const advice = entries[4];
  const orientationRhythm =
    reversedCount === 0
      ? "Every card landed Upright—energy is flowing outward in visible, direct motion."
      : reversedCount >= 3
      ? `${reversedCount} of 5 cards stand Reversed—in Rachel Pollack's lens, this signals deep inward processing, energy turning inside to heal, unknot, or shed an old pattern before moving outward.`
      : `${5 - reversedCount} Upright and ${reversedCount} Reversed cards balance outer movement with quiet inner recalibration.`;

  const headline = `${journey.card.name} (${journey.orientation === "reversed" ? "Reversed" : "Upright"}) → Guided by ${advice.card.name}`;

  const storySummary = [
    state.intention ? `Intention: "${state.intention}"` : `A spontaneous walk across the Midnight Velvet Cloth for ${state.travelerName}.`,
    `Your Journey opened under ${journey.card.name} (${journey.orientation}), framing the walk around ${journey.card.archetype.toLowerCase()}.`,
    crossroadsNarrative,
    `In the end, ${advice.card.name} (${advice.orientation}) lights the lantern forward: ${advice.meaning}`,
  ].filter(Boolean).join(" ");

  return {
    headline,
    storySummary,
    entries,
    majors: majors.map((m) => ({
      slotLabel: m.slotLabel,
      cardId: m.card.id,
      roman: m.card.roman,
      name: m.card.name,
      orientation: m.orientation,
      octave: m.card.octave,
      octaveName: OCTAVES[m.card.octave].name,
      column: m.card.column,
      columnTitle: m.card.column ? POLLACK_COLUMNS[m.card.column].title : "Unnumbered Threshold",
    })),
    columnEchoes,
    octaveClusters,
    elements,
    suits,
    dominantElement,
    missingElements,
    elementGuidance,
    reversedCount,
    orientationRhythm,
    crossroadsNarrative,
    diceRollsUsed: state.diceBudget - state.diceRemaining,
  };
}

export function formatMarkdownJournal(state) {
  const syn = state.synthesis || synthesizeReading(state);
  const lines = [
    `# Mystic Crossroads — Pollack Edition Reading`,
    `- **Traveler:** ${state.travelerName}`,
    `- **Mode:** ${state.mode === "group" ? `Pass-and-Play Group (${state.fates.map((f) => f.name).join(", ")})` : "Solo Journey"}`,
    `- **Date:** ${new Date(state.createdAt).toLocaleString()}`,
  ];
  if (state.intention) lines.push(`- **Intention:** ${state.intention}`);
  lines.push("", `## ${syn.headline}`, "", syn.storySummary, "", "## The Five-Card Tapestry");

  for (const e of syn.entries) {
    const orient = e.orientation === "reversed" ? "Reversed" : "Upright";
    const tags = [];
    if (e.card.arcana === "major") {
      tags.push(OCTAVES[e.card.octave].name);
      if (e.card.column) tags.push(`Col ${e.card.column}`);
    } else {
      tags.push(`${e.card.suitLabel} · ${e.card.element}`);
    }
    if (e.swappedFromCrossroads) tags.push("Revealed from Final Crossroads");
    lines.push(`
### ${e.slotLabel} — ${e.card.name} (${orient})`);
    lines.push(`*${tags.join(" · ")}* (Offered by ${e.offeredBy})`);
    lines.push(e.meaning);
    if (e.diceRoll) {
      lines.push(
        `- **Mystic Dice:** ${e.diceRoll.die1} + ${e.diceRoll.die2} = ${e.diceRoll.sum} (${e.diceRoll.flipped ? "Flipped orientation" : "Held orientation"}) · ${e.diceRoll.astro.glyph} ${e.diceRoll.astro.name}: ${e.diceRoll.astro.lens} · ${e.diceRoll.rune.glyph} ${e.diceRoll.rune.name}: ${e.diceRoll.rune.lens}`
      );
    }
    if (e.note) lines.push(`- **Traveler's Note:** "${e.note}"`);
  }

  lines.push("", "## Rachel Pollack 3×7 Octave & Column Resonance");
  if (syn.majors.length === 0) {
    lines.push("No Major Arcana appeared in this spread—your journey currently moves through everyday Minor Arcana craft, feeling, thought, and practical ground.");
  } else {
    for (const m of syn.majors) {
      lines.push(`- **${m.slotLabel}:** ${m.roman} ${m.name} (${m.orientation}) — ${m.octaveName}${m.column ? ` · ${m.columnTitle}` : ""}`);
    }
    for (const echo of syn.columnEchoes) {
      lines.push(`- **Vertical Column Echo (${echo.title}):** ${echo.cards.map((c) => `${c.roman} ${c.name}`).join(" ↔ ")} — ${echo.arc}`);
    }
    for (const cl of syn.octaveClusters) {
      lines.push(`- **Octave Cluster (${cl.name}):** ${cl.cards.map((c) => `${c.roman} ${c.name}`).join(", ")} — ${cl.summary}`);
    }
  }

  lines.push(
    "",
    "## Elemental & Orientation Rhythm",
    `- **Elements:** Fire ${syn.elements.Fire} · Water ${syn.elements.Water} · Air ${syn.elements.Air} · Earth ${syn.elements.Earth} (Dominant: **${syn.dominantElement}**)`,
    `- ${syn.elementGuidance}`,
    `- ${syn.orientationRhythm}`
  );
  return lines.join("\n");
}
