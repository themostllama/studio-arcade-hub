import {
  MAJOR_ARCANA_TOTAL,
  POLLACK_ACTS,
  POLLACK_COLUMNS,
  SYMBOLS,
  MAJOR_ARCANA,
  SYMBOLS_BY_ID,
  CARDS_BY_ID,
  SPELLS_BY_ID,
} from "./shared/data.mjs";
import {
  SAVE_KEY,
  ATLAS_COORDS,
  createInitialState,
  serializeState,
  hydrateState,
  travelToAct,
  travelToCardLandmark,
  toggleOctaveSight,
  getColumnSightline,
  selectPilgrimage,
  getPilgrimageStatus,
  visitCurrentPilgrimageStop,
  getCardGateStatus,
  enterBossGate,
  applySymbolToBoss,
  castMinorSpell,
  flipSpell,
  getSpellOrientation,
  getSpellFace,
  getJourneySummary,
} from "./shared/engine.mjs";
import { WorldRenderer } from "./renderer.js";

// Gentle Web Audio harp/chime synthesizer (zero external audio files needed)
class TarotAudio {
  constructor() {
    this.ctx = null;
  }
  play(freqs, muted) {
    if (muted) return;
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = this.ctx.currentTime;
      freqs.forEach((f, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f, now + idx * 0.06);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.06 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.42);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + idx * 0.06 + 0.45);
      });
    } catch {
      // ignore autoplay block
    }
  }
}

const audio = new TarotAudio();
let state = hydrateState(localStorage.getItem(SAVE_KEY));
const canvas = document.getElementById("world-canvas");
const renderer = new WorldRenderer(canvas);

function save() {
  try {
    localStorage.setItem(SAVE_KEY, serializeState(state));
  } catch {
    // ignore storage quota
  }
}

function showForgedModal(card, colStatus) {
  document.getElementById("forged-numeral").textContent = card.numeral;
  document.getElementById("forged-name").textContent = `${card.numeral} ${card.name} Forged!`;
  document.getElementById("forged-meaning").textContent = card.unifiedMeaning;
  document.getElementById("forged-echo").innerHTML =
    `<strong>Column ${colStatus.col} (${colStatus.name}) · ${colStatus.forgedCount}/3 Octaves Lit</strong><br/>${colStatus.octaveArc}`;
  document.getElementById("forged-modal").classList.remove("hidden");
}

function renderHUD() {
  const summary = getJourneySummary(state);
  document.getElementById("hud-forged").textContent = `${summary.forgedCount}/${summary.totalCards}`;
  document.getElementById("hud-bindle").textContent = `${summary.bindleCount}/${summary.totalSymbols}`;
  document.getElementById("btn-mute").textContent = state.muted ? "🔇" : "🔊";

  // Octave Tabs
  document.querySelectorAll(".octave-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.act) === state.activeAct);
  });

  // Octave Sight Button
  const sightBtn = document.getElementById("btn-sight");
  sightBtn.classList.toggle("active", state.octaveSightCol !== null);

  // Whisper text
  document.getElementById("whisper-text").textContent = state.lastEvent;

  // Toggle Exploration vs Boss HUD
  const inBoss = Boolean(state.activeBoss);
  document.getElementById("pilgrimage-strip").classList.toggle("hidden", inBoss || state.octaveSightCol !== null);
  document.getElementById("landmark-card").classList.toggle("hidden", inBoss);
  document.getElementById("boss-hud").classList.toggle("hidden", !inBoss);

  if (inBoss) {
    renderBossHUD();
  } else {
    renderPilgrimageStrip();
    renderLandmarkCard();
  }

  renderBindleStrip();
  renderSpellStrip();
}

function renderPilgrimageStrip() {
  const sym = SYMBOLS_BY_ID[state.activeSymbolId] || SYMBOLS[0];
  const p = getPilgrimageStatus(state, sym.id);
  document.getElementById("pilgrimage-badge").textContent = `${sym.recurrence}/${MAJOR_ARCANA_TOTAL}`;
  document.getElementById("pilgrimage-name").textContent = sym.name;

  const stopsEl = document.getElementById("pilgrimage-stops");
  stopsEl.innerHTML = "";
  sym.stops.forEach((stop, idx) => {
    const done = idx < p.completedStops || p.earned;
    const current = !p.earned && idx === p.completedStops;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "stop-chip" + (done ? " done" : current ? " current" : "");
    chip.dataset.stopIdx = String(idx);
    chip.innerHTML = `<strong>${done ? "✓" : `Stop ${idx + 1}/${sym.stops.length}`} · ${stop.numeral} ${stop.cardName}</strong><span>${stop.placement}</span>`;
    chip.addEventListener("click", () => {
      if (current) {
        triggerPilgrimageStop();
      } else if (!done) {
        state.lastEvent = `Visit stops in ascending Major Arcana order! Next: Stop ${p.completedStops + 1}/${sym.stops.length} (${p.currentStop.numeral} ${p.currentStop.cardName}).`;
        renderHUD();
      }
    });
    stopsEl.appendChild(chip);
  });
}

function renderLandmarkCard() {
  const card = CARDS_BY_ID[state.focusedCardId] || MAJOR_ARCANA[0];
  const gate = getCardGateStatus(state, card.id);
  const act = POLLACK_ACTS[card.row - 1];

  document.getElementById("lm-col-tag").textContent = `Col ${card.col} · Octave ${act.roman}`;
  document.getElementById("lm-title").textContent = `${card.numeral} ${card.name}`;

  const badge = document.getElementById("lm-gate-badge");
  badge.className = "gate-badge " + (gate.forged ? "forged" : gate.unlocked ? "unlocked" : "locked");
  badge.textContent = gate.forged
    ? "FORGED ★"
    : gate.unlocked
      ? `${gate.collectedCount}/${gate.requiredCount} UNLOCKED`
      : `${gate.collectedCount}/${gate.requiredCount} Pieces`;

  const piecesEl = document.getElementById("lm-pieces");
  piecesEl.innerHTML = "";
  card.requiredSymbols.forEach((symId) => {
    const sym = SYMBOLS_BY_ID[symId];
    const have = state.bindle.includes(symId);
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "piece-pill" + (have ? " have" : "");
    pill.textContent = (have ? "✦ " : "○ ") + sym.name;
    pill.title = have ? "In The Fool's Bindle" : "Click to start this Symbol Pilgrimage";
    pill.addEventListener("click", () => {
      if (!have) {
        selectPilgrimage(state, symId);
        save();
        renderHUD();
      }
    });
    piecesEl.appendChild(pill);
  });

  const bossBtn = document.getElementById("btn-enter-boss");
  bossBtn.classList.toggle("sealed", !gate.unlocked);
  bossBtn.textContent = gate.forged
    ? "Reforge Archetype Boss"
    : gate.unlocked
      ? "Enter Archetype Boss Gate!"
      : `Boss Gate Sealed (${gate.collectedCount}/${gate.requiredCount})`;
}

function renderBossHUD() {
  const boss = state.activeBoss;
  const card = CARDS_BY_ID[boss.cardId];
  const phase = card.phases[boss.phaseIndex];
  const act = POLLACK_ACTS[card.row - 1];

  document.getElementById("boss-octave-tag").textContent = `Column ${card.col} · Octave ${act.roman}`;
  document.getElementById("boss-name").textContent = `${card.numeral} ${card.name} — ${card.bossTitle}`;
  document.getElementById("boss-spirit").textContent =
    `Spirit ${state.spirit}/${state.maxSpirit}` + (state.ward > 0 ? ` · Ward ${state.ward}` : "");
  document.getElementById("boss-phase-pill").textContent = `Phase ${boss.phaseIndex + 1}/${boss.totalPhases}`;
  document.getElementById("boss-evolution").textContent = card.octaveEvolution;
  document.getElementById("boss-challenge").textContent = phase ? phase.challenge : "";

  const dotsEl = document.getElementById("boss-phase-dots");
  dotsEl.innerHTML = "";
  card.phases.forEach((_, idx) => {
    const dot = document.createElement("span");
    dot.className = "phase-dot" + (idx < boss.phaseIndex ? " done" : idx === boss.phaseIndex ? " active" : "");
    dotsEl.appendChild(dot);
  });
}

function renderBindleStrip() {
  const strip = document.getElementById("bindle-strip");
  const hint = document.getElementById("bindle-hint");
  strip.innerHTML = "";

  if (state.bindle.length === 0) {
    hint.textContent = "Complete a Symbol Pilgrimage to bind your first relic";
    const empty = document.createElement("div");
    empty.className = "bindle-empty";
    empty.textContent = "Your Bindle is empty — tap Stop 1 above or walk to the glowing shrine on the road!";
    strip.appendChild(empty);
    return;
  }

  hint.textContent = state.activeBoss
    ? "Tap the harmonizing Bindle relic to meet the Archetype's phase!"
    : `${state.bindle.length}/18 relics bound · tap any relic to view its deck recurrence`;

  // Order Bindle items strictly by descending recurrence
  const sorted = [...state.bindle].sort((a, b) => SYMBOLS_BY_ID[b].recurrence - SYMBOLS_BY_ID[a].recurrence);
  sorted.forEach((symId) => {
    const sym = SYMBOLS_BY_ID[symId];
    const btn = document.createElement("button");
    btn.type = "button";
    const highlighted = state.activeBoss && state.activeBoss.revealedSymbolId === symId;
    btn.className = "relic-btn" + (highlighted ? " highlighted" : "");
    btn.dataset.symbolId = symId;
    btn.innerHTML = `<span class="relic-dot" style="background:${sym.color}"></span><span>${sym.name}</span><span class="relic-rec">${sym.recurrence}/22</span>`;
    btn.addEventListener("click", () => {
      if (state.activeBoss) {
        const res = applySymbolToBoss(state, symId);
        if (res.matched) {
          audio.play(res.forged ? [392, 493.88, 587.33, 783.99] : [440, 554.37], state.muted);
          renderer.spawnBurst(0.5, 0.54, sym.color, res.forged ? 46 : 24);
          if (res.forged) showForgedModal(res.card, res.columnStatus);
        } else {
          audio.play([220, 196], state.muted);
        }
        save();
        renderHUD();
      } else {
        state.lastEvent = `${sym.name} (${sym.recurrence}/22 Major Arcana): ${sym.actionSummary}`;
        renderHUD();
      }
    });
    strip.appendChild(btn);
  });
}

let pendingCast = null;

function showSpellCallout(callout) {
  const el = document.getElementById("spell-callout");
  if (!el || !callout) return;
  el.textContent = callout.text;
  el.classList.toggle("reversed", callout.orientation === "reversed");
  el.classList.remove("hidden");
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
  clearTimeout(showSpellCallout._t);
  showSpellCallout._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

function doFlip(spellId) {
  const res = flipSpell(state, spellId);
  if (!res.ok) return;
  audio.play(res.orientation === "reversed" ? [349.23, 261.63] : [392, 523.25], state.muted);
  save();
  renderHUD();
}

function doCast(spellId) {
  const res = castMinorSpell(state, spellId);
  if (!res.ok) return;
  const sp = SPELLS_BY_ID[spellId];
  audio.play(res.orientation === "reversed" ? [311.13, 233.08, 196] : [523.25, 659.25, 783.99], state.muted);
  renderer.spawnSpellTrail(res.orientation === "reversed" ? "#c4513f" : sp.color);
  showSpellCallout(res.callout);
  if (res.bossResult?.forged) {
    showForgedModal(res.bossResult.card, res.bossResult.columnStatus);
  }
  if (res.visitResult?.ok) {
    renderer.spawnBurst(state.foolX, 0.7, sp.color, 22);
  }
  save();
  renderHUD();
}

function renderSpellStrip() {
  const strip = document.getElementById("spell-strip");
  strip.innerHTML = "";
  state.spellHand.forEach((spellId) => {
    const sp = SPELLS_BY_ID[spellId];
    if (!sp) return;
    const orientation = getSpellOrientation(state, spellId);
    const face = getSpellFace(spellId, orientation);
    const reversed = orientation === "reversed";

    const slot = document.createElement("div");
    slot.className = "spell-slot" + (reversed ? " reversed" : " upright");
    slot.dataset.spellId = sp.id;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "spell-card " + orientation + (state.focusedSpellId === spellId ? " focused" : "");
    btn.dataset.spellId = sp.id;
    btn.dataset.orientation = orientation;
    btn.title = `${sp.name} — ${reversed ? "REVERSED" : "UPRIGHT"} ${face.kind}: ${face.meaning} (Right-click or double-tap to flip)`;
    btn.style.borderColor = reversed ? "#c4513f" : sp.color;
    btn.innerHTML = `
      <span class="spell-glyph" aria-hidden="true">${sp.glyph || "✦"}</span>
      <span class="spell-copy">
        <span class="spell-orient">${reversed ? "REVERSED · " : "UPRIGHT · "}${face.kind}</span>
        <span class="spell-name">${sp.name}</span>
        <span class="spell-eff">${face.effectLabel}</span>
      </span>`;

    btn.addEventListener("focus", () => { state.focusedSpellId = spellId; });
    btn.addEventListener("pointerenter", () => { state.focusedSpellId = spellId; });
    btn.addEventListener("click", (e) => {
      // Double-tap flips instead of casting: wait briefly to see if a second tap arrives.
      state.focusedSpellId = spellId;
      if (pendingCast && pendingCast.id === spellId) {
        clearTimeout(pendingCast.timer);
        pendingCast = null;
        doFlip(spellId);
        return;
      }
      if (pendingCast) {
        clearTimeout(pendingCast.timer);
        const prev = pendingCast.id;
        pendingCast = null;
        doCast(prev);
      }
      const timer = setTimeout(() => {
        pendingCast = null;
        doCast(spellId);
      }, 260);
      pendingCast = { id: spellId, timer };
    });
    btn.addEventListener("dblclick", (e) => {
      e.preventDefault();
    });
    btn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      doFlip(spellId);
    });

    const flip = document.createElement("button");
    flip.type = "button";
    flip.className = "spell-flip";
    flip.dataset.flipId = sp.id;
    flip.setAttribute("aria-label", `Flip ${sp.name}`);
    flip.title = "Flip 180° between Upright and Reversed (F)";
    flip.textContent = "↻ FLIP";
    flip.addEventListener("click", (e) => {
      e.stopPropagation();
      doFlip(spellId);
    });

    slot.appendChild(btn);
    slot.appendChild(flip);
    strip.appendChild(slot);
  });
}

function triggerPilgrimageStop() {
  const sym = SYMBOLS_BY_ID[state.activeSymbolId];
  const res = visitCurrentPilgrimageStop(state, sym.id);
  if (res.ok) {
    renderer.spawnBurst(res.stop.spotX, 0.72, sym.color, res.finished ? 42 : 22);
    audio.play(res.finished ? [392, 493.88, 659.25, 783.99] : [330, 440], state.muted);
    save();
    renderHUD();
  }
}

// Organic Stacked-Elevation World Atlas (SVG — NOT a sterile grid!)
function renderAtlasModal() {
  const svg = document.getElementById("atlas-svg");
  const activeCol = state.octaveSightCol;
  const W = 1000;
  const H = 540;

  let out = `
    <defs>
      <linearGradient id="skyTier" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0d1b33" />
        <stop offset="35%" stop-color="#192e4d" />
        <stop offset="68%" stop-color="#213c4b" />
        <stop offset="100%" stop-color="#2e4033" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#skyTier)" rx="10" />
    <!-- Organic Elevation Horizon Bands -->
    <path d="M0 175 Q260 140 520 170 T1000 160 L1000 185 Q750 205 500 180 T0 190 Z" fill="rgba(245,210,118,0.08)" />
    <path d="M0 355 Q240 320 510 352 T1000 342 L1000 368 Q760 388 490 364 T0 374 Z" fill="rgba(59,196,201,0.08)" />
    <text x="18" y="26" fill="#f5d276" font-size="13" font-weight="bold" font-family="Georgia, serif">OCTAVE III · COSMIC SKY-SANCTUM (XV–XXI)</text>
    <text x="18" y="206" fill="#9be4df" font-size="13" font-weight="bold" font-family="Georgia, serif">OCTAVE II · TWILIGHT RIDGE (VIII–XIV)</text>
    <text x="18" y="388" fill="#f3ead8" font-size="13" font-weight="bold" font-family="Georgia, serif">OCTAVE I · VALLEY FLOOR (I–VII)</text>
  `;

  // Draw winding meandering roads along each elevation tier
  for (const act of POLLACK_ACTS) {
    const pts = act.cardIds.map((id) => {
      const c = ATLAS_COORDS[id];
      return `${Math.round(c.x * W)},${Math.round(c.y * H)}`;
    });
    out += `<polyline points="${pts.join(" ")}" fill="none" stroke="rgba(243,234,216,0.22)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />`;
  }

  // Draw the 7 Vertical Column Light-Threads connecting Octave I -> II -> III
  for (const colObj of POLLACK_COLUMNS) {
    const sight = getColumnSightline(state, colObj.col);
    const dimmed = activeCol !== null && activeCol !== colObj.col;
    const opacity = dimmed ? 0.14 : activeCol === colObj.col ? 1 : 0.65;
    const c1 = ATLAS_COORDS[colObj.cardIds[0]];
    const c2 = ATLAS_COORDS[colObj.cardIds[1]];
    const c3 = ATLAS_COORDS[colObj.cardIds[2]];
    out += `
      <path d="M ${c1.x * W} ${c1.y * H} Q ${c2.x * W - 12} ${c2.y * H} ${c2.x * W} ${c2.y * H} T ${c3.x * W} ${c3.y * H}"
        fill="none" stroke="${colObj.hue}" stroke-width="${activeCol === colObj.col ? 4.5 : sight.pillarLit ? 3 : 1.8}"
        stroke-dasharray="${sight.pillarComplete ? "" : "6 5"}" opacity="${opacity}" />
    `;
  }

  // Draw all 21 organic Major Arcana landmarks
  for (const card of MAJOR_ARCANA) {
    const c = ATLAS_COORDS[card.id];
    const x = Math.round(c.x * W);
    const y = Math.round(c.y * H);
    const gate = getCardGateStatus(state, card.id);
    const dimmed = activeCol !== null && activeCol !== card.col;
    const opacity = dimmed ? 0.18 : 1;
    const fill = gate.forged ? "#d9a53b" : gate.unlocked ? "#1d4b52" : "#152338";
    const stroke = gate.forged ? "#fff2c6" : gate.unlocked ? "#52e0c8" : "#d9a53b";

    out += `
      <g class="atlas-node" data-card-id="${card.id}" data-col="${card.col}" opacity="${opacity}" style="cursor:pointer">
        ${gate.unlocked && !gate.forged ? `<circle cx="${x}" cy="${y}" r="28" fill="rgba(82,224,200,0.22)" />` : ""}
        <circle cx="${x}" cy="${y}" r="21" fill="${fill}" stroke="${stroke}" stroke-width="${gate.unlocked ? 3 : 1.8}" />
        <text x="${x}" y="${y + 5}" text-anchor="middle" fill="${gate.forged ? "#161310" : "#f3ead8"}" font-size="13" font-weight="bold" font-family="Georgia, serif">${card.numeral}</text>
        <text x="${x}" y="${y + 34}" text-anchor="middle" fill="#f3ead8" font-size="11" font-weight="600" font-family="system-ui, sans-serif">${card.name}</text>
        <text x="${x}" y="${y + 47}" text-anchor="middle" fill="${gate.forged ? "#f5d276" : gate.unlocked ? "#7bf5e8" : "#c7b8a1"}" font-size="10" font-family="system-ui, sans-serif">${gate.forged ? "FORGED ★" : `${gate.collectedCount}/${gate.requiredCount}`}</text>
      </g>
    `;
  }

  svg.innerHTML = out;

  svg.querySelectorAll(".atlas-node").forEach((node) => {
    node.addEventListener("click", () => {
      const cardId = node.dataset.cardId;
      travelToCardLandmark(state, cardId);
      save();
      document.getElementById("atlas-modal").classList.add("hidden");
      renderHUD();
    });
  });

  // Column Echo footer
  const echoCol = activeCol || CARDS_BY_ID[state.focusedCardId]?.col || 1;
  const sight = getColumnSightline(state, echoCol);
  document.getElementById("atlas-column-echo").innerHTML =
    `<strong>Column ${sight.col} — ${sight.name} (${sight.forgedCount}/3 Octaves Forged):</strong> ${sight.octaveArc} · <em>${sight.echo}</em>`;
}

function renderCodexModal() {
  const list = document.getElementById("codex-list");
  list.innerHTML = "";
  SYMBOLS.forEach((sym) => {
    const earned = state.bindle.includes(sym.id);
    const p = getPilgrimageStatus(state, sym.id);
    const card = document.createElement("div");
    card.className = "codex-card" + (earned ? " earned" : "");
    card.innerHTML = `
      <div class="codex-card-head">
        <strong><span class="relic-dot" style="display:inline-block;background:${sym.color};margin-right:6px;"></span>${sym.name}</strong>
        <span class="rec-badge">${sym.recurrence}/22</span>
      </div>
      <p>${earned ? sym.actionSummary : `Pilgrimage (${p.completedStops}/${p.totalStops} stops): ${sym.stops.map((s) => s.numeral + " " + s.cardName).join(" → ")}`}</p>
      <div class="codex-cards-list">${earned ? "Shared by: " + sym.cards.join(", ") : "Discover what this symbol does by completing its pilgrimage."}</div>
    `;
    if (!earned) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mini-vellum-btn";
      btn.style.marginTop = "4px";
      btn.textContent = state.activeSymbolId === sym.id ? "Active Pilgrimage" : "Track Pilgrimage";
      btn.addEventListener("click", () => {
        selectPilgrimage(state, sym.id);
        save();
        document.getElementById("codex-modal").classList.add("hidden");
        renderHUD();
      });
      card.appendChild(btn);
    }
    list.appendChild(card);
  });
}

// Canvas click/tap: walk The Fool & interact with nearby pilgrimage stop
canvas.addEventListener("pointerdown", (e) => {
  if (state.activeBoss) return;
  const rect = canvas.getBoundingClientRect();
  const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
  state.foolX = nx;

  const sym = SYMBOLS_BY_ID[state.activeSymbolId];
  const p = getPilgrimageStatus(state, sym.id);
  if (p && p.currentStop && Math.abs(nx - p.currentStop.spotX) < 0.09) {
    triggerPilgrimageStop();
  }
});

// Wire top & modal buttons
document.querySelectorAll(".octave-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    travelToAct(state, Number(btn.dataset.act));
    save();
    renderHUD();
  });
});

document.getElementById("btn-sight").addEventListener("click", () => {
  const col = CARDS_BY_ID[state.focusedCardId]?.col || 1;
  toggleOctaveSight(state, col);
  renderHUD();
});

document.getElementById("btn-atlas").addEventListener("click", () => {
  renderAtlasModal();
  document.getElementById("atlas-modal").classList.remove("hidden");
});

document.getElementById("btn-atlas-clear-sight").addEventListener("click", () => {
  toggleOctaveSight(state, null);
  renderAtlasModal();
  renderHUD();
});

document.getElementById("btn-close-atlas").addEventListener("click", () => {
  document.getElementById("atlas-modal").classList.add("hidden");
});

document.getElementById("btn-codex").addEventListener("click", () => {
  renderCodexModal();
  document.getElementById("codex-modal").classList.remove("hidden");
});

document.getElementById("btn-switch-pilgrimage").addEventListener("click", () => {
  renderCodexModal();
  document.getElementById("codex-modal").classList.remove("hidden");
});

document.getElementById("btn-close-codex").addEventListener("click", () => {
  document.getElementById("codex-modal").classList.add("hidden");
});

document.getElementById("btn-close-forged").addEventListener("click", () => {
  document.getElementById("forged-modal").classList.add("hidden");
  renderHUD();
});

document.getElementById("btn-enter-boss").addEventListener("click", () => {
  const res = enterBossGate(state, state.focusedCardId);
  audio.play(res.ok ? [293.66, 440, 587.33] : [196, 174.61], state.muted);
  save();
  renderHUD();
});

document.getElementById("btn-leave-boss").addEventListener("click", () => {
  state.activeBoss = null;
  state.lastEvent = "Stepped back onto the open road. Your Bindle and spells remain ready.";
  renderHUD();
});

document.getElementById("btn-next-landmark").addEventListener("click", () => {
  const act = POLLACK_ACTS[state.activeAct - 1];
  const idx = act.cardIds.indexOf(state.focusedCardId);
  const nextId = act.cardIds[(idx + 1) % act.cardIds.length];
  travelToCardLandmark(state, nextId);
  save();
  renderHUD();
});

document.getElementById("btn-mute").addEventListener("click", () => {
  state.muted = !state.muted;
  save();
  renderHUD();
});

// Keyboard navigation (WASD / Arrows + E/Space + O/M/B)
const keys = new Set();
window.addEventListener("keydown", (e) => {
  if (e.key === "f" || e.key === "F") {
    const id = state.focusedSpellId && state.spellHand.includes(state.focusedSpellId)
      ? state.focusedSpellId
      : state.spellHand[0];
    if (id) doFlip(id);
    return;
  }
  if (e.key === "o" || e.key === "O") {
    const col = CARDS_BY_ID[state.focusedCardId]?.col || 1;
    toggleOctaveSight(state, col);
    renderHUD();
    return;
  }
  if (e.key === "m" || e.key === "M") {
    renderAtlasModal();
    document.getElementById("atlas-modal").classList.toggle("hidden");
    return;
  }
  if (e.key === "b" || e.key === "B") {
    renderCodexModal();
    document.getElementById("codex-modal").classList.toggle("hidden");
    return;
  }
  if ((e.key === "e" || e.key === "E" || e.key === " ") && !state.activeBoss) {
    e.preventDefault();
    triggerPilgrimageStop();
    return;
  }
  keys.add(e.key.toLowerCase());
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

// Main animation loop
let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  if (!state.activeBoss) {
    let dir = 0;
    if (keys.has("arrowleft") || keys.has("a")) dir -= 1;
    if (keys.has("arrowright") || keys.has("d")) dir += 1;
    if (dir !== 0) {
      state.foolX = Math.max(0.08, Math.min(0.92, state.foolX + dir * dt * 0.34));
    }
  }

  renderer.render(state, dt);
  requestAnimationFrame(loop);
}

renderHUD();
requestAnimationFrame(loop);
