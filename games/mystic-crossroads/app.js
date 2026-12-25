import {
  CARD_BY_ID,
  MAJOR_ARCANA,
  OCTAVES,
  POLLACK_COLUMNS,
  SOLO_PROMPTS,
} from "./shared/deck78.mjs";
import {
  ALL_SLOTS,
  PATH_SLOTS,
  SLOT_META,
  createGame,
  confirmFateHandoff,
  submitFateOffering,
  confirmTravelerHandoff,
  selectOffering,
  setSlotNote,
  rollMysticDice,
  advancePhase,
  acceptPath,
  swapWithCrossroads,
  formatMarkdownJournal,
} from "./shared/engine.mjs";


// Crisp inline SVG Elder Futhark runes (never tofu on any OS) + text-presentation zodiac glyphs
const RUNE_SVG_PATHS = {
  fehu: "M9 21V3M9 7l7-3M9 12l6-3",
  uruz: "M7 21V4l9 5v12",
  ansuz: "M9 21V3M9 6l7 3M9 11l7 3",
  raido: "M8 21V3l8 4.5L8 12l8 9",
  kenaz: "M16 4L7 12l9 8",
  gebo: "M6 4l12 16M18 4L6 20",
  wunjo: "M9 21V3l8 4.5L9 12",
  hagalaz: "M7 3v18M17 3v18M7 8l10 8",
  isa: "M12 3v18",
  jera: "M10 4l-4 5 4 5M14 10l4 5-4 5",
  algiz: "M12 21V3M12 10L6 4M12 10l6-6",
  dagaz: "M6 4v16L18 4v16L6 4",
};

function renderRuneGlyph(rune, size = 22) {
  const d = RUNE_SVG_PATHS[rune?.id] || "M12 3v18";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;" aria-hidden="true"><path d="${d}"/></svg>`;
}

function monoGlyph(g) {
  return String(g || "✦") + "\uFE0E";
}

const HISTORY_KEY = "mystic_crossroads_pollack_history_v1";

let state = null;
let soundEnabled = true;
let audioCtx = null;

// --- Procedural Web Audio (soft dice clatter + velvet chime) ---
function getAudio() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playChime(freq = 528, duration = 0.28) {
  const ctx = getAudio();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.015, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch {}
}

function playDiceClatter() {
  const ctx = getAudio();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    [0, 0.065, 0.13, 0.21].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220 + idx * 75, now + offset);
      osc.frequency.exponentialRampToValueAtTime(110, now + offset + 0.045);
      gain.gain.setValueAtTime(0.07, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.055);
    });
  } catch {}
}

// --- Storage ---
function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveReadingToHistory(gameState) {
  try {
    const list = loadHistory();
    if (list.some((item) => item.id === gameState.id)) return;
    list.unshift({
      id: gameState.id,
      createdAt: gameState.createdAt,
      mode: gameState.mode,
      travelerName: gameState.travelerName,
      intention: gameState.intention,
      headline: gameState.synthesis?.headline || "Mystic Crossroads Reading",
      markdown: formatMarkdownJournal(gameState),
      stateSnapshot: gameState,
    });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 20)));
    updateHistoryCount();
  } catch {}
}

// --- DOM Helpers ---
const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2600);
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function updateHistoryCount() {
  $("historyCount").textContent = String(loadHistory().length);
}

// --- Setup Initialization ---
function initSetup() {
  const chips = $("promptChips");
  chips.innerHTML = SOLO_PROMPTS.map(
    (p) => `<button type="button" class="chip-btn" data-prompt="${esc(p)}">${esc(p)}</button>`
  ).join("");

  chips.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-prompt]");
    if (!btn) return;
    $("intentionInput").value = btn.getAttribute("data-prompt");
    playChime(620, 0.16);
  });

  $("toggleGroupBtn").addEventListener("click", () => {
    const box = $("groupConfig");
    const open = box.classList.toggle("hidden");
    $("toggleGroupBtn").setAttribute("aria-expanded", String(!open));
    $("toggleGroupBtn").textContent = open
      ? "Pass & Play Group (2–5) ▾"
      : "Pass & Play Group (2–5) ▴";
  });

  const renderFateInputs = () => {
    const count = Number($("fateCountSelect").value || 2);
    const defaults = ["Fate 1", "Fate 2", "Fate 3", "Fate 4"];
    $("fateNamesContainer").innerHTML = Array.from({ length: count }, (_, i) => `
      <div class="input-group">
        <label for="fateName-${i}">Fate ${i + 1} Name</label>
        <input id="fateName-${i}" type="text" maxlength="24" value="${defaults[i]}" />
      </div>
    `).join("");
  };
  renderFateInputs();
  $("fateCountSelect").addEventListener("change", renderFateInputs);

  // Primary 1-Click Solo Launch
  $("startSoloBtn").addEventListener("click", () => {
    state = createGame({
      mode: "solo",
      travelerName: "Traveler",
      intention: $("intentionInput").value,
    });
    playChime(528, 0.3);
    render();
  });

  // Secondary Pass & Play Group Launch
  $("startGroupBtn").addEventListener("click", () => {
    const count = Number($("fateCountSelect").value || 2);
    const fateNames = Array.from({ length: count }, (_, i) => {
      const el = $(`fateName-${i}`);
      return el ? el.value : `Fate ${i + 1}`;
    });
    state = createGame({
      mode: "group",
      travelerName: $("travelerNameInput").value || "Traveler",
      fateNames,
      intention: $("intentionInput").value,
    });
    playChime(528, 0.3);
    render();
  });

  $("newBtn").addEventListener("click", () => {
    state = null;
    render();
  });

  $("soundBtn").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    $("soundBtn").textContent = soundEnabled ? "Sound: On" : "Sound: Off";
    $("soundBtn").setAttribute("aria-pressed", String(!soundEnabled));
  });

  $("historyBtn").addEventListener("click", openHistoryModal);
  $("closeHistoryBtn").addEventListener("click", () => $("historyModal").classList.add("hidden"));
  $("historyModal").addEventListener("click", (e) => {
    if (e.target === $("historyModal")) $("historyModal").classList.add("hidden");
  });

  updateHistoryCount();
}

function openHistoryModal() {
  const list = loadHistory();
  const container = $("historyList");
  if (list.length === 0) {
    container.innerHTML = `<p class="muted">No completed journeys saved yet. Complete a walk across the cloth to archive your Pollack reading here.</p>`;
  } else {
    container.innerHTML = list
      .map(
        (item, idx) => `
        <div class="history-item">
          <div>
            <strong>${esc(item.headline)}</strong>
            <div class="muted" style="font-size:0.78rem;">
              ${esc(item.travelerName)} · ${item.mode === "group" ? "Group" : "Solo"} · ${new Date(item.createdAt).toLocaleDateString()}
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="silver-btn" data-open-history="${idx}">View</button>
            <button type="button" class="ghost-btn" data-copy-history="${idx}">Copy MD</button>
          </div>
        </div>`
      )
      .join("");
  }

  container.onclick = (e) => {
    const viewBtn = e.target.closest("[data-open-history]");
    if (viewBtn) {
      const item = list[Number(viewBtn.getAttribute("data-open-history"))];
      if (item?.stateSnapshot) {
        state = item.stateSnapshot;
        $("historyModal").classList.add("hidden");
        render();
      }
      return;
    }
    const copyBtn = e.target.closest("[data-copy-history]");
    if (copyBtn) {
      const item = list[Number(copyBtn.getAttribute("data-copy-history"))];
      if (item?.markdown) {
        navigator.clipboard?.writeText(item.markdown).then(() => showToast("Markdown journal copied"));
      }
    }
  };

  $("historyModal").classList.remove("hidden");
}

// --- Rendering ---
function render() {
  const inGame = Boolean(state);
  $("setupView").classList.toggle("hidden", inGame);
  $("newBtn").classList.toggle("hidden", !inGame);
  $("diceHud").classList.toggle("hidden", !inGame);

  if (!state) {
    $("playView").classList.add("hidden");
    $("synthesisView").classList.add("hidden");
    return;
  }

  // Update Mystic Dice HUD
  const pips = Array.from({ length: state.diceBudget }, (_, i) => (i < state.diceRemaining ? "●" : "○")).join(" ");
  $("dicePips").textContent = pips;

  if (state.phase === "synthesis") {
    saveReadingToHistory(state);
    $("playView").classList.add("hidden");
    $("synthesisView").classList.remove("hidden");
    renderSynthesis();
    return;
  }

  $("synthesisView").classList.add("hidden");
  $("playView").classList.remove("hidden");
  renderPhaseRibbon();
  renderTapestryBoard();
  renderStagePanel();
}

function renderPhaseRibbon() {
  const phases = [
    { key: "journey", label: "0 · Journey" },
    { key: "past", label: "1 · Past" },
    { key: "present", label: "2 · Present" },
    { key: "future", label: "3 · Future" },
    { key: "advice", label: "4 · Advice" },
    { key: "crossroads", label: "5 · Crossroads" },
  ];
  const curIdx = phases.findIndex((p) => p.key === state.phase);
  $("phaseRibbon").innerHTML = phases
    .map((p, idx) => {
      const cls = idx < curIdx ? "done" : idx === curIdx ? "active" : "";
      return `<div class="phase-step ${cls}">${p.label}</div>`;
    })
    .join("");
}

function renderMiniCard(slotKey, entry, isActive) {
  if (!entry) {
    return `<div class="card-shell"><div class="card-empty ${isActive ? "active-target" : ""}">${
      isActive ? "Choosing..." : SLOT_META[slotKey].label
    }</div></div>`;
  }
  const card = CARD_BY_ID[entry.cardId];
  const isMajor = card.arcana === "major";
  const rev = entry.reversed;
  const metaLine = isMajor
    ? `Oct ${card.octave}${card.column ? ` · Col ${card.column}` : ""}`
    : `${card.suitLabel} · ${card.element}`;

  return `
    <div class="card-shell">
      <div class="card-inner">
        <div class="card-face ${isMajor ? "is-major" : ""} ${rev ? "is-reversed" : ""}">
          <div class="card-top-row">
            <span>${esc(card.roman)}</span>
            <span class="orient-tag ${rev ? "rev" : ""}">${rev ? "Rev" : "Up"}</span>
          </div>
          <div class="card-glyph-wrap">${monoGlyph(card.glyph)}</div>
          <div class="card-title-block">
            <p class="card-name">${esc(card.name)}</p>
            <p class="card-meta-mini">${esc(metaLine)}</p>
            ${entry.diceRoll ? `<div class="card-dice-mini">${monoGlyph(entry.diceRoll.astro.glyph)} ${renderRuneGlyph(entry.diceRoll.rune, 13)} (${entry.diceRoll.sum})</div>` : ""}
          </div>
        </div>
        <div class="card-back"></div>
      </div>
    </div>`;
}

function renderTapestryBoard() {
  $("boardModeLabel").textContent =
    state.mode === "group"
      ? `Pass & Play · Traveler: ${state.travelerName}`
      : "Solo Journey · The Fates Deck";
  $("boardIntention").textContent = state.intention || "Walking the Midnight Velvet Cloth";

  const slotMarkup = ALL_SLOTS.map((key) => {
    const isActive = state.phase === key;
    return `
      <div class="spread-slot">
        <div class="slot-head ${isActive ? "active" : ""}">
          <span>${SLOT_META[key].label}</span>
          <span>${state.slots[key] ? "✦" : "·"}</span>
        </div>
        ${renderMiniCard(key, state.slots[key], isActive)}
      </div>`;
  });

  // 6th slot: Sealed Face-Down Crossroads Card
  const hasCross = Boolean(state.crossroadsCard);
  const crossActive = state.phase === "crossroads";
  slotMarkup.push(`
    <div class="spread-slot">
      <div class="slot-head ${crossActive ? "active" : ""}">
        <span>Crossroads</span>
        <span>${hasCross ? "Sealed" : "·"}</span>
      </div>
      <div class="card-shell">
        ${
          hasCross
            ? `<div class="card-inner face-down">
                 <div class="card-face"></div>
                 <div class="card-back crossroads-sealed">
                   <div class="card-back-sigil">
                     <span class="mandala">❖</span>
                     <small>Unseen Fate</small>
                   </div>
                 </div>
               </div>`
            : `<div class="card-empty">Dealt after Journey</div>`
        }
      </div>
    </div>`);

  $("spreadGrid").innerHTML = slotMarkup.join("");
}

function renderOfferingCards(cards, buttonLabel, onClickAttr) {
  return `
    <div class="offerings-grid">
      ${cards
        .map((item, idx) => {
          const c = CARD_BY_ID[item.cardId];
          const isMajor = c.arcana === "major";
          const rev = item.reversed;
          const badge = isMajor
            ? `${OCTAVES[c.octave].name}${c.column ? ` · Col ${c.column}` : ""}`
            : `${c.suitLabel} · ${c.element}`;
          return `
            <button type="button" class="offering-card ${isMajor ? "is-major" : ""} ${rev ? "is-reversed" : ""}" ${onClickAttr}="${idx}">
              <div>
                <div class="offering-head">
                  <span class="tag-pill ${isMajor ? "gold" : ""}">${esc(c.roman)} · ${esc(badge)}</span>
                  <span class="orient-tag ${rev ? "rev" : ""}">${rev ? "Reversed" : "Upright"}</span>
                </div>
                <div style="display:flex;align-items:center;gap:12px;margin:12px 0 10px;">
                  <div class="offering-glyph">${monoGlyph(c.glyph)}</div>
                  <div>
                    <h4 class="offering-title">${esc(c.name)}</h4>
                    <p class="offering-archetype">${esc(c.archetype)}</p>
                  </div>
                </div>
                <p class="offering-whisper">“${esc(c.whisper)}”</p>
              </div>
              <div>
                <div class="offering-tags">
                  ${c.keywords.map((k) => `<span class="tag-pill">${esc(k)}</span>`).join("")}
                </div>
                <div class="offering-cta">${buttonLabel} →</div>
              </div>
            </button>`;
        })
        .join("")}
    </div>`;
}

function renderStagePanel() {
  const panel = $("stagePanel");

  // Group Mode Privacy Handoffs
  if (state.mode === "group" && state.groupStep === "handoff") {
    const fate = state.fates[state.activeFateIndex];
    const slotLabel = SLOT_META[state.phase].label;
    panel.innerHTML = `
      <div class="handoff-screen">
        <div class="big-sigil">☽</div>
        <h3>Pass the Cloth to ${esc(fate.name)}</h3>
        <p class="lead-copy">
          Keep the screen private from ${esc(state.travelerName)}. ${esc(fate.name)} will secretly select
          1 offering card from their hand for the <strong>${slotLabel}</strong> slot.
        </p>
        <button id="confirmFateBtn" class="gold-btn" type="button">I am ${esc(fate.name)} — Reveal My Hand</button>
      </div>`;
    $("confirmFateBtn").onclick = () => {
      confirmFateHandoff(state);
      playChime(480, 0.2);
      render();
    };
    return;
  }

  if (state.mode === "group" && state.groupStep === "fate-pick") {
    const fate = state.fates[state.activeFateIndex];
    const slotLabel = SLOT_META[state.phase].label;
    panel.innerHTML = `
      <h3>${esc(fate.name)}’s Private Hand — Offering for ${slotLabel}</h3>
      <p class="fate-whisper">Choose one card to place anonymously onto the velvet cloth for ${esc(state.travelerName)}.</p>
      ${renderOfferingCards(fate.hand, "Offer Secretly", "data-fate-pick")}`;
    panel.onclick = (e) => {
      const btn = e.target.closest("[data-fate-pick]");
      if (!btn) return;
      submitFateOffering(state, Number(btn.getAttribute("data-fate-pick")));
      playChime(540, 0.2);
      render();
    };
    return;
  }

  if (state.mode === "group" && state.groupStep === "traveler-handoff") {
    const slotLabel = SLOT_META[state.phase].label;
    panel.innerHTML = `
      <div class="handoff-screen">
        <div class="big-sigil">✦</div>
        <h3>Return the Cloth to ${esc(state.travelerName)}</h3>
        <p class="lead-copy">
          The Fates have shuffled their anonymous offerings for <strong>${slotLabel}</strong> onto the velvet cloth.
        </p>
        <button id="confirmTravelerBtn" class="gold-btn" type="button">I am ${esc(state.travelerName)} — View Offerings</button>
      </div>`;
    $("confirmTravelerBtn").onclick = () => {
      confirmTravelerHandoff(state);
      playChime(600, 0.22);
      render();
    };
    return;
  }

  // Phase 0-4: Traveler Choosing Offering
  if (state.stage === "choose") {
    const meta = SLOT_META[state.phase];
    panel.innerHTML = `
      <span class="eyebrow">Phase ${meta.phaseIndex} · ${meta.subtitle}</span>
      <h3>Choose Your ${meta.label} Card</h3>
      <p class="fate-whisper">${esc(meta.fateWhisper)}</p>
      ${renderOfferingCards(state.offerings, `Place on ${meta.label}`, "data-pick-offering")}`;

    panel.onclick = (e) => {
      const btn = e.target.closest("[data-pick-offering]");
      if (!btn) return;
      selectOffering(state, Number(btn.getAttribute("data-pick-offering")));
      playChime(587, 0.3);
      render();
    };
    return;
  }

  // Phase 0-4: Resolution Beat (Read Pollack Meaning + Optional Reflection Note + Optional Mystic Dice Roll)
  if (state.stage === "resolve") {
    const slotKey = state.pendingSlotKey;
    const meta = SLOT_META[slotKey];
    const entry = state.slots[slotKey];
    const card = CARD_BY_ID[entry.cardId];
    const orient = entry.reversed ? "Reversed" : "Upright";
    const meaning = entry.reversed ? card.reversed : card.upright;
    const roll = entry.diceRoll;
    const canRoll = !roll && state.diceRemaining > 0;

    const pollackTag =
      card.arcana === "major"
        ? `${OCTAVES[card.octave].name}${card.column ? ` · ${POLLACK_COLUMNS[card.column].title}` : ""}`
        : `${card.suitLabel} (${card.element}) · Minor Arcana`;

    const nextLabel =
      slotKey === "advice"
        ? "Approach the Final Crossroads →"
        : `Continue to ${SLOT_META[ALL_SLOTS[ALL_SLOTS.indexOf(slotKey) + 1]].label} →`;

    panel.innerHTML = `
      <span class="eyebrow">${meta.label} Placed · ${esc(pollackTag)}</span>
      <h3>${esc(card.roman)} · ${esc(card.name)} <span class="orient-tag ${entry.reversed ? "rev" : ""}" style="vertical-align:middle;font-size:0.72rem;">${orient}</span></h3>
      ${state.mode === "group" ? `<p class="muted" style="margin:0 0 10px;font-size:0.84rem;">Offered anonymously by <strong>${esc(entry.offeredBy)}</strong></p>` : ""}
      ${slotKey === "journey" ? `<p class="muted" style="margin:0 0 12px;font-size:0.84rem;">✦ An unseen face-down card has been sealed onto the <strong>Crossroads</strong> slot.</p>` : ""}

      <div class="resolve-grid">
        <div class="meaning-box">
          <span class="eyebrow">Pollack Psychological Lens (${orient})</span>
          <p class="meaning-prose">${esc(meaning)}</p>
          <div class="input-group">
            <label for="slotNoteInput">Brief Reflection Note <span class="muted">(optional — saved in your final journal)</span></label>
            <textarea id="slotNoteInput" rows="2" maxlength="400" placeholder="What image, memory, or truth stirred here?">${esc(entry.note || "")}</textarea>
          </div>
        </div>

        <div class="dice-tray">
          <div>
            <h4>Mystic Dice Tray</h4>
            <p class="muted" style="margin:4px 0 10px;font-size:0.8rem;">
              Spend 1 roll (${state.diceRemaining} of ${state.diceBudget} left) to toss 2d6 + Astro &amp; Rune accent dice.
              Rolling <strong>≥ 7</strong> flips <strong>Upright ↔ Reversed</strong>.
            </p>
            <div class="dice-visual-row" id="diceVisualRow">
              <div class="die-cube">
                <span class="die-val">${roll ? roll.die1 : "?"}</span>
                <span class="die-sub">Die I</span>
              </div>
              <div class="die-cube">
                <span class="die-val">${roll ? roll.die2 : "?"}</span>
                <span class="die-sub">Die II</span>
              </div>
              <div class="die-cube accent">
                <span class="die-val">${roll ? monoGlyph(roll.astro.glyph) : "☉\uFE0E"}</span>
                <span class="die-sub">${roll ? esc(roll.astro.name.split(" · ")[0]) : "Astro"}</span>
              </div>
              <div class="die-cube accent">
                <span class="die-val">${roll ? renderRuneGlyph(roll.rune, 22) : renderRuneGlyph({ id: "fehu" }, 22)}</span>
                <span class="die-sub">${roll ? esc(roll.rune.name) : "Rune"}</span>
              </div>
            </div>
          </div>

          ${
            roll
              ? `<div class="dice-outcome">
                   <strong>Total ${roll.sum}:</strong> ${roll.flipped ? "Threshold ≥ 7 met — card flipped to <strong>" + orient + "</strong>!" : "Threshold ≤ 6 — orientation held steady."}<br/>
                   <strong>${monoGlyph(roll.astro.glyph)} ${esc(roll.astro.name)}:</strong> ${esc(roll.astro.lens)}<br/>
                   <strong>${renderRuneGlyph(roll.rune, 14)} ${esc(roll.rune.name)}:</strong> ${esc(roll.rune.lens)}
                 </div>`
              : `<button id="rollDiceBtn" class="silver-btn" type="button" ${canRoll ? "" : "disabled"}>
                   ${canRoll ? "⚄ Roll Mystic Dice (1 of " + state.diceRemaining + " left)" : "No Mystic Dice Rolls Left"}
                 </button>`
          }
        </div>
      </div>

      <div class="resolve-footer">
        <span class="muted" style="font-size:0.82rem;">Notes save automatically when you continue.</span>
        <button id="advanceBtn" class="gold-btn" type="button">${nextLabel}</button>
      </div>`;

    const noteEl = $("slotNoteInput");
    noteEl.addEventListener("input", () => setSlotNote(state, slotKey, noteEl.value));

    const rollBtn = $("rollDiceBtn");
    if (rollBtn) {
      rollBtn.onclick = () => {
        playDiceClatter();
        rollMysticDice(state);
        render();
        const cubes = document.querySelectorAll(".die-cube");
        cubes.forEach((el) => el.classList.add("rolling"));
        playChime(entry.diceRoll.flipped ? 740 : 440, 0.32);
      };
    }

    $("advanceBtn").onclick = () => {
      setSlotNote(state, slotKey, noteEl.value);
      advancePhase(state);
      playChime(528, 0.22);
      render();
    };
    return;
  }

  // Phase 5: The Final Crossroads
  if (state.phase === "crossroads") {
    panel.innerHTML = `
      <span class="eyebrow">Phase 5 · The Final Crossroads</span>
      <h3>Accept Your Path — Or Trust the Unseen Card?</h3>
      <p class="fate-whisper">
        Your five-card tapestry lies open before you. Beside it waits the sealed Crossroads card you dealt at the very beginning—unseen until you commit.
      </p>

      <div class="crossroads-choices">
        <div class="choice-card">
          <div>
            <h4 style="margin:0 0 6px;font-family:var(--serif);font-size:1.15rem;">Accept the Path as Laid</h4>
            <p class="muted" style="margin:0;font-size:0.88rem;">
              Stand by every card you chose across Journey, Past, Present, Future, and Advice. We will reveal the untouched Crossroads card afterward as the Road Not Taken.
            </p>
          </div>
          <button id="acceptPathBtn" class="silver-btn" type="button">✦ Accept the Path</button>
        </div>

        <div class="choice-card highlight">
          <div>
            <h4 style="margin:0 0 6px;font-family:var(--serif);font-size:1.15rem;color:var(--gold-bright);">Swap Blindly with the Crossroads</h4>
            <p class="muted" style="margin:0;font-size:0.88rem;">
              Choose any one of the four path positions below <strong>before seeing the Crossroads card</strong>. It will replace that slot and flip face-up into your final reading!
            </p>
          </div>
          <div class="swap-targets">
            ${PATH_SLOTS.map((slotKey) => {
              const c = CARD_BY_ID[state.slots[slotKey].cardId];
              return `<button type="button" class="gold-btn" style="padding:9px 10px;font-size:0.82rem;" data-swap-slot="${slotKey}">
                Replace ${SLOT_META[slotKey].label}<br/><span style="font-weight:400;font-size:0.72rem;opacity:0.85;">(${esc(c.name)})</span>
              </button>`;
            }).join("")}
          </div>
        </div>
      </div>`;

    $("acceptPathBtn").onclick = () => {
      acceptPath(state);
      playChime(660, 0.4);
      render();
    };

    panel.onclick = (e) => {
      const btn = e.target.closest("[data-swap-slot]");
      if (!btn) return;
      swapWithCrossroads(state, btn.getAttribute("data-swap-slot"));
      playChime(784, 0.45);
      render();
    };
  }
}

// --- Phase 6: Pollack Story Synthesis & 3x7 Matrix ---
function renderSynthesis() {
  const syn = state.synthesis;
  const litIds = new Set(syn.majors.map((m) => m.cardId));
  const echoCols = new Set(syn.columnEchoes.map((e) => e.column));

  const matrixRows = [1, 2, 3].map((oct) => {
    const rowCards = MAJOR_ARCANA.filter((c) => c.octave === oct).sort((a, b) => a.column - b.column);
    return `
      <tr>
        <th style="text-align:left;white-space:nowrap;">${OCTAVES[oct].name}</th>
        ${rowCards
          .map((c) => {
            const lit = litIds.has(c.id);
            const echo = lit && echoCols.has(c.column);
            return `<td class="pollack-cell ${lit ? "lit" : ""} ${echo ? "col-echo" : ""}">${c.roman}<br/>${esc(c.name.replace(/^The /, ""))}</td>`;
          })
          .join("")}
      </tr>`;
  });

  const view = $("synthesisView");
  view.innerHTML = `
    <section class="panel synthesis-hero">
      <span class="eyebrow">Phase 6 · Pollack Story Synthesis</span>
      <h2 class="display-title">${esc(syn.headline)}</h2>
      <p class="lead-copy" style="max-width:760px;">${esc(syn.storySummary)}</p>

      <div class="synthesis-actions">
        <button id="copyMdBtn" class="gold-btn" type="button">Copy Markdown Journal</button>
        <button id="downloadMdBtn" class="silver-btn" type="button">Download .md</button>
        <button id="restartBtn" class="ghost-btn" type="button">Begin New Journey</button>
      </div>
    </section>

    <section class="panel">
      <span class="eyebrow">Rachel Pollack 3×7 Architecture</span>
      <h3 style="margin:2px 0 4px;font-family:var(--serif);">Major Arcana Octave &amp; Vertical Column Resonance</h3>
      <p class="muted" style="margin:0;font-size:0.86rem;">
        ${
          syn.majors.length === 0
            ? "No Major Arcana appeared in this walk—your story is moving through grounded everyday Minor Arcana craft, feeling, thought, and practical steps."
            : `${syn.majors.length} Major Arcana archetype${syn.majors.length > 1 ? "s" : ""} illuminated the cloth${
                litIds.has("major-00") ? " (including 0 · The Fool at the Unnumbered Threshold)" : ""
              }.`
        }
      </p>

      <div class="pollack-matrix-wrap">
        <table class="pollack-matrix">
          <thead>
            <tr>
              <th></th>
              ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<th>Col ${n}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${matrixRows.join("")}
          </tbody>
        </table>
      </div>

      ${syn.columnEchoes
        .map(
          (echo) => `
          <div class="resonance-callout">
            <strong>✦ Vertical Column Echo — ${esc(echo.title)}:</strong>
            ${echo.cards.map((c) => `${c.roman} ${esc(c.name)} (${c.slotLabel})`).join(" ↔ ")}<br/>
            <span class="muted">${esc(echo.arc)}</span>
          </div>`
        )
        .join("")}

      ${syn.octaveClusters
        .map(
          (cl) => `
          <div class="resonance-callout">
            <strong>◇ Octave Cluster — ${esc(cl.name)}:</strong>
            ${cl.cards.map((c) => `${c.roman} ${esc(c.name)} (${c.slotLabel})`).join(", ")}<br/>
            <span class="muted">${esc(cl.summary)}</span>
          </div>`
        )
        .join("")}
    </section>

    <section class="panel">
      <span class="eyebrow">Elemental &amp; Orientation Rhythm</span>
      <div class="element-bars">
        <div class="element-pill"><span style="color:var(--fire);">🜂 Fire (Wands)</span><strong>${syn.elements.Fire}</strong></div>
        <div class="element-pill"><span style="color:var(--water);">🜄 Water (Cups)</span><strong>${syn.elements.Water}</strong></div>
        <div class="element-pill"><span style="color:var(--air);">🜁 Air (Swords)</span><strong>${syn.elements.Air}</strong></div>
        <div class="element-pill"><span style="color:var(--earth);">🜃 Earth (Pentacles)</span><strong>${syn.elements.Earth}</strong></div>
      </div>
      <p style="margin:12px 0 4px;font-size:0.92rem;"><strong>Dominant Element (${syn.dominantElement}):</strong> ${esc(syn.elementGuidance)}</p>
      <p class="muted" style="margin:0;font-size:0.88rem;">${esc(syn.orientationRhythm)}</p>
    </section>

    <section class="reading-entries">
      ${syn.entries
        .map((e) => {
          const isMajor = e.card.arcana === "major";
          const orient = e.orientation === "reversed" ? "Reversed" : "Upright";
          return `
            <article class="entry-card ${isMajor ? "is-major" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span class="eyebrow">${e.slotLabel} · ${e.slotSubtitle}</span>
                <span class="orient-tag ${e.orientation === "reversed" ? "rev" : ""}">${orient}</span>
              </div>
              <h4>${monoGlyph(e.card.glyph)} ${esc(e.card.roman)} · ${esc(e.card.name)}</h4>
              ${e.swappedFromCrossroads ? `<span class="tag-pill gold" style="display:inline-block;margin-bottom:8px;">❖ Revealed from Final Crossroads</span>` : ""}
              <p style="margin:6px 0 10px;font-family:var(--serif);font-size:0.94rem;color:var(--ink);">${esc(e.meaning)}</p>
              ${
                e.diceRoll
                  ? `<div class="dice-outcome" style="margin-bottom:8px;font-size:0.78rem;">
                       <strong>Mystic Dice (${e.diceRoll.die1}+${e.diceRoll.die2}=${e.diceRoll.sum}):</strong> ${e.diceRoll.flipped ? "Flipped" : "Held"} ·
                       ${monoGlyph(e.diceRoll.astro.glyph)} ${esc(e.diceRoll.astro.name)} · ${renderRuneGlyph(e.diceRoll.rune, 14)} ${esc(e.diceRoll.rune.name)}
                     </div>`
                  : ""
              }
              ${e.note ? `<p class="muted" style="margin:0;font-size:0.82rem;font-style:italic;">Note: “${esc(e.note)}”</p>` : ""}
              ${state.mode === "group" ? `<p class="muted" style="margin:4px 0 0;font-size:0.76rem;">Offered by ${esc(e.offeredBy)}</p>` : ""}
            </article>`;
        })
        .join("")}
    </section>`;

  $("copyMdBtn").onclick = () => {
    const md = formatMarkdownJournal(state);
    navigator.clipboard?.writeText(md).then(
      () => showToast("Pollack Markdown journal copied to clipboard"),
      () => showToast("Clipboard unavailable — use Download .md")
    );
  };

  $("downloadMdBtn").onclick = () => {
    const md = formatMarkdownJournal(state);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mystic-crossroads-${state.id}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Downloaded Markdown journal");
  };

  $("restartBtn").onclick = () => {
    state = null;
    render();
  };
}

initSetup();
render();
