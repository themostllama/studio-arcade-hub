import {
  SYMBOLS,
  MAJOR_ARCANA,
  SYMBOLS_BY_ID,
  CARDS_BY_ID,
  SPELLS_BY_ID,
} from "./shared/data.mjs";
import {
  SAVE_KEY,
  createInitialState,
  serializeState,
  hydrateState,
  travelToCardLandmark,
  toggleOctaveSight,
  getCardGateStatus,
  enterBossGate,
  applySymbolToBoss,
  castMinorSpell,
  flipSpell,
  getSpellOrientation,
  getSpellFace,
  getJourneySummary,
  getCardMeta,
  collectSceneSymbol,
  getMapNodeId,
  setMapNode,
  cardIndexForId,
  sanctuarySavePayload,
  isSanctuaryCard,
} from "./shared/engine.mjs";
import { createMiniGame, stepMiniGame, miniGamePointer } from "./shared/minigames.mjs";
import { WorldRenderer } from "./renderer.js";
import { isSymbolSpottedOnCard } from "./shared/engine.mjs";

class TarotAudio {
  constructor() { this.ctx = null; }
  play(freqs, muted) {
    if (muted) return;
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = this.ctx.currentTime;
      freqs.forEach((f, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f, now + idx * 0.055);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.085, now + idx * 0.055 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.38);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.42);
      });
    } catch { /* ignore autoplay */ }
  }
}

const audio = new TarotAudio();
let state = hydrateState(localStorage.getItem(SAVE_KEY));
const canvas = document.getElementById("world-canvas");
const renderer = new WorldRenderer(canvas);
let calloutTimer = null;

// Progress is written ONLY by the High Priestess sanctuary (see sanctuarySave).
// Every other step keeps state in memory, so the stillness at II is the one save point.
function save() {
  state.unsavedChanges = true;
}

function sanctuarySave() {
  const payload = sanctuarySavePayload(state, "high-priestess");
  if (payload == null) return false;
  try { localStorage.setItem(SAVE_KEY, payload); } catch {}
  state.unsavedChanges = false;
  renderer.sanctuaryShimmer = 3.2;
  return true;
}

function showCallout(text, reversed = false) {
  const el = document.getElementById("spell-callout");
  el.textContent = text;
  el.classList.toggle("reversed", reversed);
  el.classList.remove("hidden");
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => el.classList.add("hidden"), 2400);
}

function enterScene(cardId) {
  renderer.miniGame = null;
  renderer.mapWalk = null;
  setMapNode(state, cardId);
  state.currentSceneCardId = cardId;
  state.viewMode = "scene";
  state.activeBoss = null;
  if (cardId !== "fool" && CARDS_BY_ID[cardId]) {
    travelToCardLandmark(state, cardId);
    if (state.onboardingStep < 3) state.onboardingStep = 3;
  }
  renderer.walkFoolTo(0.24);
  audio.play([392, 523.25], state.muted);
  save();
  renderUI();
  // II The High Priestess: entering the sanctuary begins the hands-off silence.
  if (cardId === "high-priestess") startSanctuary(null);
}

function openRadialWorld() {
  renderer.miniGame = null;
  state.viewMode = "world";
  setMapNode(state, state.currentSceneCardId || "fool");
  state.activeBoss = null;
  if (state.onboardingStep === 1) state.onboardingStep = 2;
  audio.play([330, 440, 587.33], state.muted);
  save();
  renderUI();
}

function renderUI() {
  const summary = getJourneySummary(state);
  document.getElementById("hud-bindle").textContent = `${summary.bindleCount}/${summary.totalSymbols}`;
  document.getElementById("hud-forged").textContent = `${summary.forgedCount}/${summary.totalCards}`;
  document.getElementById("btn-mute").textContent = state.muted ? "🔇" : "🔊";

  const isWorld = state.viewMode === "world";
  document.getElementById("toggle-view-txt").textContent = isWorld ? "Enter Scene" : "Spiral Map";

  const meta = getCardMeta(state.currentSceneCardId || "fool");
  document.getElementById("scene-numeral").textContent = isWorld ? "✦" : (meta?.numeral || "0");
  document.getElementById("scene-name").textContent = isWorld
    ? "Spiral Road"
    : (meta ? meta.name : "The Fool");

  const sightBtn = document.getElementById("btn-sight");
  sightBtn.classList.toggle("active", state.octaveSightCol !== null);

  // Floating Card Gate Pill (only inside matrix card scenes I-XXI when not in boss fight)
  const gatePill = document.getElementById("gate-pill");
  if (!isWorld && !state.activeBoss && meta && meta.id !== "fool") {
    const gate = getCardGateStatus(state, meta.id);
    gatePill.classList.remove("hidden");
    const pipsEl = document.getElementById("gate-pips");
    pipsEl.innerHTML = meta.requiredSymbols
      .map((sid) => `<span class="gate-pip ${state.bindle.includes(sid) ? "done" : ""}" title="${SYMBOLS_BY_ID[sid]?.name || sid}"></span>`)
      .join("");
    const bossBtn = document.getElementById("btn-enter-boss");
    bossBtn.className = "boss-btn" + (gate.forged ? " forged" : (gate.unlocked ? " unlocked" : ""));
    bossBtn.disabled = !gate.unlocked && !gate.forged;
    bossBtn.textContent = gate.forged
      ? "★ Forged"
      : (gate.unlocked ? "⚔ Awaken Boss" : `${gate.collectedCount}/${gate.requiredCount} Relics`);
  } else {
    gatePill.classList.add("hidden");
  }

  // Boss HUD
  const bossHud = document.getElementById("boss-hud");
  if (state.activeBoss) {
    const card = CARDS_BY_ID[state.activeBoss.cardId];
    const phase = card.phases[state.activeBoss.phaseIndex];
    const reqSym = SYMBOLS_BY_ID[phase.symbolId];
    bossHud.classList.remove("hidden");
    document.getElementById("boss-name").textContent = `${card.numeral} ${card.name}`;
    document.getElementById("boss-spirit").textContent = `♥ ${state.spirit}/${state.maxSpirit}`;
    document.getElementById("boss-phase-pill").textContent = `${state.activeBoss.phaseIndex + 1}/${card.phases.length}`;
    document.getElementById("boss-cue").textContent = state.activeBoss.revealedSymbolId
      ? `Wield: ${SYMBOLS_BY_ID[state.activeBoss.revealedSymbolId]?.name}`
      : `Wield: ${reqSym?.name || phase.symbolId}`;
    document.getElementById("boss-phase-dots").innerHTML = card.phases
      .map((_, i) => `<span class="phase-dot ${i < state.activeBoss.phaseIndex ? "done" : (i === state.activeBoss.phaseIndex ? "current" : "")}"></span>`)
      .join("");
  } else {
    bossHud.classList.add("hidden");
  }

  // Bindle Strip
  const bindleStrip = document.getElementById("bindle-strip");
  document.getElementById("bindle-hint").textContent = state.activeBoss
    ? "Tap relic to strike Boss"
    : "Tap glowing objects in scene";
  if (state.bindle.length === 0) {
    bindleStrip.innerHTML = `<span class="bindle-empty">Empty — tap glowing tarot objects above!</span>`;
  } else {
    const reqId = state.activeBoss
      ? CARDS_BY_ID[state.activeBoss.cardId]?.phases[state.activeBoss.phaseIndex]?.symbolId
      : null;
    bindleStrip.innerHTML = state.bindle.map((sid) => {
      const sym = SYMBOLS_BY_ID[sid];
      const pulse = state.activeBoss && sid === reqId ? " pulse" : "";
      return `<button class="relic-chip${pulse}" data-relic-id="${sid}">❖ ${sym.name}</button>`;
    }).join("");
  }

  // Minor Arcana 3-Slot Spell Hand
  const spellStrip = document.getElementById("spell-strip");
  spellStrip.innerHTML = state.spellHand.map((spId) => {
    const sp = SPELLS_BY_ID[spId];
    if (!sp) return "";
    const orient = getSpellOrientation(state, spId);
    const face = getSpellFace(spId, orient);
    return `
      <div class="spell-card" data-spell-id="${spId}" data-orientation="${orient}" role="button" tabindex="0">
        <div class="spell-top">
          <span class="spell-glyph">${sp.glyph}</span>
          <button class="flip-btn" data-flip-id="${spId}" title="Flip Upright / Reversed">↻</button>
        </div>
        <div class="spell-title">${sp.name.replace("Ace of ", "")}</div>
        <div class="spell-orient">${orient === "reversed" ? "REV · " : ""}${face.effectLabel}</div>
      </div>
    `;
  }).join("");
}

function renderCodex() {
  const list = document.getElementById("codex-list");
  list.innerHTML = SYMBOLS.map((sym) => {
    const earned = state.bindle.includes(sym.id);
    const prog = Math.min(sym.stops.length, state.pilgrimageProgress[sym.id] || 0);
    const nextStop = earned ? null : (sym.stops[prog] || sym.stops[0]);
    const targetCardId = nextStop
      ? (nextStop.cardIndex === 0 ? "fool" : MAJOR_ARCANA.find((c) => c.cardIndex === nextStop.cardIndex)?.id || "magician")
      : "fool";
    return `
      <button class="codex-item ${earned ? "earned" : ""}" data-jump-card="${targetCardId}">
        <strong>${earned ? "✓ " : "❖ "}${sym.name}</strong>
        <span>${earned ? "In Bindle" : `${prog}/${sym.stops.length} · Next: ${nextStop?.numeral} ${nextStop?.cardName}`}</span>
      </button>
    `;
  }).join("");
}

// Canvas Pointer & Click Interactions
function getCanvasCoords(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top, rect };
}

canvas.addEventListener("pointermove", (ev) => {
  const { x, y, rect } = getCanvasCoords(ev);
  renderer.setPointer(x / rect.width, y / rect.height);
  renderer.updateHover(x, y);
});

canvas.addEventListener("click", (ev) => {
  const { x, y, rect } = getCanvasCoords(ev);
  const hit = renderer.hitTest(x, y);

  if (state.viewMode === "world") {
    if (hit && hit.kind === "landmark" && hit.cardId) {
      travelOnMap(hit.cardId);
    }
    return;
  }

  if (renderer.miniGame) return;

  // Inside a Card Scene:
  if (hit && hit.kind === "object") {
    const cardId = state.currentSceneCardId || "fool";
    const alreadyDone = state.bindle.includes(hit.symbolId) || isSymbolSpottedOnCard(state, cardId, hit.symbolId);
    if (!alreadyDone) {
      startMiniGame(cardId, hit.symbolId, hit);
      return;
    }
    if (cardId === "fool") { startTutorial(null); return; }
    if (cardId === "high-priestess") { startSanctuary(null); return; }
    const res = collectSceneSymbol(state, cardId, hit.symbolId);
    if (res.ok) {
      const bindleRect = document.getElementById("bindle-strip").getBoundingClientRect();
      const endX = bindleRect.left + Math.min(80, bindleRect.width * 0.35) - rect.left;
      const endY = bindleRect.top + bindleRect.height * 0.5 - rect.top;

      if (res.alreadyEarned) {
        renderer.spawnBurst(hit.x, hit.y, "#52e0c6", 12);
        renderer.spawnFloatingLabel(hit.x, hit.y - 18, `✓ ${res.symbol.name}`, "#8af0e4");
        audio.play([523.25], state.muted);
      } else if (res.alreadySpottedHere) {
        renderer.spawnBurst(hit.x, hit.y, "#52e0c6", 14);
        const nxt = res.nextStop ? `Next: ${res.nextStop.numeral} ${res.nextStop.cardName}` : "Collected";
        renderer.spawnFloatingLabel(hit.x, hit.y - 18, nxt, "#7ae7ff");
        audio.play([440, 523.25], state.muted);
      } else {
        renderer.spawnBurst(hit.x, hit.y, res.symbol.color, 28);
        renderer.spawnFlyingRelic(hit.x, hit.y, endX, endY, hit.symbolId, res.symbol.color);
        if (res.finished) {
          renderer.spawnFloatingLabel(hit.x, hit.y - 22, `+ Bindle: ${res.symbol.name}!`, "#ffe896");
          audio.play([523.25, 659.25, 783.99, 1046.5], state.muted);
        } else {
          renderer.spawnFloatingLabel(hit.x, hit.y - 22, `${res.symbol.name} (${res.progress}/${res.totalStops})`, "#ffe896");
          audio.play([440, 554.37, 659.25], state.muted);
        }
        if (state.onboardingStep === 0) state.onboardingStep = 1;
      }
      save();
      renderUI();
    }
    return;
  }

  if (hit && hit.kind === "action" && hit.action === "open-world") {
    openRadialWorld();
    return;
  }

  if (hit && hit.kind === "landmark" && hit.cardId) {
    enterScene(hit.cardId);
    return;
  }

  // Otherwise walk The Fool horizontally to shift the 3-level column parallax!
  renderer.walkFoolTo(x / rect.width);
});

// Top HUD buttons
document.getElementById("btn-toggle-view").addEventListener("click", () => {
  if (state.viewMode === "world") {
    enterScene(state.currentSceneCardId || "fool");
  } else {
    openRadialWorld();
  }
});

document.getElementById("btn-sight").addEventListener("click", () => {
  const meta = getCardMeta(state.currentSceneCardId);
  const col = meta && meta.col ? meta.col : (CARDS_BY_ID[state.focusedCardId]?.col || 1);
  toggleOctaveSight(state, col);
  audio.play([493.88, 659.25], state.muted);
  save();
  renderUI();
});

document.getElementById("btn-codex").addEventListener("click", () => {
  renderCodex();
  document.getElementById("codex-modal").classList.remove("hidden");
});
document.getElementById("btn-close-codex").addEventListener("click", () => {
  document.getElementById("codex-modal").classList.add("hidden");
});
document.getElementById("codex-list").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-jump-card]");
  if (!btn) return;
  document.getElementById("codex-modal").classList.add("hidden");
  enterScene(btn.dataset.jumpCard);
});

document.getElementById("btn-mute").addEventListener("click", () => {
  state.muted = !state.muted;
  save();
  renderUI();
});

// Boss Gate & Boss Combat
document.getElementById("btn-enter-boss").addEventListener("click", () => {
  const cardId = state.currentSceneCardId;
  const res = enterBossGate(state, cardId);
  if (res.ok) {
    audio.play([261.63, 329.63, 392, 523.25], state.muted);
    save();
    renderUI();
  }
});

document.getElementById("btn-leave-boss").addEventListener("click", () => {
  state.activeBoss = null;
  save();
  renderUI();
});

document.getElementById("bindle-strip").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-relic-id]");
  if (!btn) return;
  const sid = btn.dataset.relicId;
  if (state.activeBoss) {
    const res = applySymbolToBoss(state, sid);
    if (res.ok) {
      if (res.matched) {
        audio.play([523.25, 659.25, 783.99], state.muted);
        renderer.spawnBurst(canvas.clientWidth * 0.5, canvas.clientHeight * 0.44, "#ffe896", 32);
        if (res.forgedCard) {
          document.getElementById("forged-numeral").textContent = res.forgedCard.numeral;
          document.getElementById("forged-name").textContent = `${res.forgedCard.numeral} ${res.forgedCard.name} Forged!`;
          document.getElementById("forged-meaning").textContent = res.forgedCard.unifiedMeaning;
          document.getElementById("forged-modal").classList.remove("hidden");
        }
      } else {
        audio.play([220, 185], state.muted);
        showCallout(res.damaged ? "Wrong Relic! -1 Spirit" : "Counter-wave blocked!", true);
      }
      save();
      renderUI();
    }
  } else {
    showCallout(`❖ ${SYMBOLS_BY_ID[sid]?.name} — Ready in Bindle`, false);
  }
});

document.getElementById("btn-close-forged").addEventListener("click", () => {
  document.getElementById("forged-modal").classList.add("hidden");
});

// Minor Arcana Spell Hand: Flip (↻) & Cast
document.getElementById("spell-strip").addEventListener("click", (ev) => {
  const flipBtn = ev.target.closest("[data-flip-id]");
  if (flipBtn) {
    ev.stopPropagation();
    const res = flipSpell(state, flipBtn.dataset.flipId);
    if (res.ok) {
      audio.play(res.orientation === "reversed" ? [349.23, 261.63] : [392, 523.25], state.muted);
      save();
      renderUI();
    }
    return;
  }
  const cardEl = ev.target.closest(".spell-card");
  if (!cardEl) return;
  const spId = cardEl.dataset.spellId;
  const res = castMinorSpell(state, spId);
  if (res.ok) {
    const rev = res.orientation === "reversed";
    audio.play(rev ? [311.13, 233.08, 196] : [440, 554.37, 659.25], state.muted);
    renderer.spawnBurst(canvas.clientWidth * 0.5, canvas.clientHeight * 0.45, rev ? "#e85858" : "#ffe896", 24);
    showCallout(res.callout?.text || spId, rev);
    save();
    renderUI();
  }
});

// Keyboard shortcuts (A/D / Arrows walk Fool & shift parallax, M = World, O = Sight, B = Bindle)
window.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowLeft" || ev.key === "a" || ev.key === "A") renderer.walkFoolTo(renderer.targetFoolNormX - 0.14);
  if (ev.key === "ArrowRight" || ev.key === "d" || ev.key === "D") renderer.walkFoolTo(renderer.targetFoolNormX + 0.14);
  if (ev.key === "m" || ev.key === "M") document.getElementById("btn-toggle-view").click();
  if (ev.key === "o" || ev.key === "O") document.getElementById("btn-sight").click();
  if (ev.key === "b" || ev.key === "B") document.getElementById("btn-codex").click();
});

// Main 60fps loop
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (renderer.miniGame) {
    stepMiniGame(renderer.miniGame, dt);
    // The simulation clock freezes once a mini-game is won, so time the victory pause on real frames.
    if (renderer.miniGame.won) {
      renderer.miniGame.wonHold = (renderer.miniGame.wonHold || 0) + dt;
      if (renderer.miniGame.wonHold > 0.6) finishMiniGame();
    }
  }
  renderer.render(state, dt);
  requestAnimationFrame(loop);
}

renderUI();
requestAnimationFrame(loop);

// ---------- Spiral map travel ----------
function travelOnMap(cardId) {
  if (renderer.isMapWalking()) return;
  const standing = getMapNodeId(state);
  if (cardId === standing) {
    enterScene(cardId);
    // The center tutorial dot is always replayable.
    if (cardId === "fool") startTutorial(null);
    return;
  }
  const from = cardIndexForId(standing);
  const to = cardIndexForId(cardId);
  audio.play([392, 440], state.muted);
  renderer.startMapWalk(from, to, () => {
    setMapNode(state, cardId);
    enterScene(cardId);
  });
}

// ---------- Card-energy mini-games ----------
function passesOnCard(cardId) {
  const meta = getCardMeta(cardId);
  if (!meta) return 0;
  let n = 0;
  for (const sid of Object.keys(state.spottedStops || {})) {
    const arr = state.spottedStops[sid];
    if (Array.isArray(arr) && arr.includes(meta.cardIndex)) n++;
  }
  return n;
}

function startSanctuary(symbolId, hit) {
  const g = createMiniGame({ cardId: "high-priestess", symbolId: symbolId || "temple-veil", bindle: state.bindle, pass: passesOnCard("high-priestess") });
  g.sanctuary = true;
  g.collectSymbol = Boolean(symbolId);
  if (!symbolId) g.symbolId = null;
  g.source = hit ? { x: hit.x, y: hit.y } : null;
  renderer.miniGame = g;
  audio.play([220, 277.18], state.muted);
}

function startTutorial(symbolId, hit) {
  const g = createMiniGame({ cardId: "fool", symbolId: symbolId || "red-rose-white-lily", bindle: state.bindle, pass: 0 });
  g.tutorial = true;
  g.collectSymbol = Boolean(symbolId);
  g.source = hit ? { x: hit.x, y: hit.y } : null;
  renderer.miniGame = g;
  audio.play([392, 493.88, 587.33], state.muted);
}

function startMiniGame(cardId, symbolId, hit) {
  if (cardId === "fool") { startTutorial(symbolId, hit); return; }
  if (cardId === "high-priestess") { startSanctuary(symbolId, hit); return; }
  const g = createMiniGame({ cardId, symbolId, bindle: state.bindle, pass: passesOnCard(cardId) });
  g.source = { x: hit.x, y: hit.y };
  renderer.miniGame = g;
  audio.play([330, 392], state.muted);
}

function finishMiniGame() {
  const g = renderer.miniGame;
  if (!g) return;
  renderer.miniGame = null;
  const cardId = g.cardId;
  if (g.tutorial) state.tutorialDone = true;
  if (g.sanctuary) {
    if (g.collectSymbol && g.symbolId) collectSceneSymbol(state, cardId, g.symbolId);
    sanctuarySave();
    audio.play([261.63, 329.63, 392, 523.25], state.muted);
    renderUI();
    return;
  }
  if (g.tutorial && !g.collectSymbol) {
    save();
    renderUI();
    return;
  }
  const res = collectSceneSymbol(state, cardId, g.symbolId);
  const rect = canvas.getBoundingClientRect();
  const bindleRect = document.getElementById("bindle-strip").getBoundingClientRect();
  const endX = bindleRect.left + Math.min(80, bindleRect.width * 0.35) - rect.left;
  const endY = bindleRect.top + bindleRect.height * 0.5 - rect.top;
  const sx = g.source?.x ?? canvas.clientWidth / 2;
  const sy = g.source?.y ?? canvas.clientHeight / 2;
  if (res.ok && !res.alreadyEarned && !res.alreadySpottedHere) {
    renderer.spawnBurst(sx, sy, res.symbol.color, 28);
    renderer.spawnFlyingRelic(sx, sy, endX, endY, g.symbolId, res.symbol.color);
    if (res.finished) {
      renderer.spawnFloatingLabel(sx, sy - 22, `+ Bindle: ${res.symbol.name}!`, "#ffe896");
      audio.play([523.25, 659.25, 783.99, 1046.5], state.muted);
    } else {
      renderer.spawnFloatingLabel(sx, sy - 22, `${res.symbol.name} (${res.progress}/${res.totalStops})`, "#ffe896");
      audio.play([440, 554.37, 659.25], state.muted);
    }
    if (state.onboardingStep === 0) state.onboardingStep = 1;
  }
  save();
  renderUI();
}

function miniNorm(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const r = renderer.miniGameRect;
  if (r && r.w > 0) return { x: (x - r.x) / r.w, y: (y - r.y) / r.h };
  return { x: x / rect.width, y: y / rect.height };
}

canvas.addEventListener("pointerdown", (ev) => {
  if (!renderer.miniGame) return;
  const n = miniNorm(ev);
  miniGamePointer(renderer.miniGame, "down", n.x, n.y);
  try { canvas.setPointerCapture(ev.pointerId); } catch {}
});
canvas.addEventListener("pointermove", (ev) => {
  if (!renderer.miniGame) return;
  const n = miniNorm(ev);
  miniGamePointer(renderer.miniGame, "move", n.x, n.y);
});
canvas.addEventListener("pointerup", (ev) => {
  if (!renderer.miniGame) return;
  const n = miniNorm(ev);
  miniGamePointer(renderer.miniGame, "up", n.x, n.y);
});
canvas.addEventListener("pointercancel", () => {
  if (renderer.miniGame) miniGamePointer(renderer.miniGame, "up");
});


// Debug/QA hook (read-only helpers for smoke tests and captures).
window.__foolsRoad = {
  get state() { return state; },
  renderer,
  enterScene,
  openRadialWorld,
  startMiniGame,
  startTutorial,
  startSanctuary,
  sanctuarySave,
};
