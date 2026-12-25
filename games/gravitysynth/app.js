// GravitySynth V2 — Interactive Canvas Renderer, Live Trajectory Preview, Daily Beat & SQLite Persistence
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  FIXED_DT,
  createWorld,
  addRamp,
  addPad,
  addSplitter,
  removePieceAt,
  resetRunProgress,
  stepWorld,
  serializeContraption,
  previewTrajectory
} from "./physics.js";
import { GravitySynthAudio } from "./synth.js";
import {
  GAME_LEVELS,
  SANDBOX_PRESETS,
  getDailyDateString,
  getDailyPuzzle,
  formatShareCard
} from "./presets.js";

const canvas = document.getElementById("synth-canvas");
const ctx = canvas.getContext("2d");

const audio = new GravitySynthAudio();

const state = {
  mode: "game", // "game" | "daily" | "sandbox"
  activeLevelIndex: 0,
  activePresetId: SANDBOX_PRESETS[0].id,
  dailyDateStr: getDailyDateString(),
  dailyPuzzle: getDailyPuzzle(getDailyDateString()),
  dailySummary: { today: null, currentStreak: 0, totalDaysCleared: 0, recent: [] },
  tool: "ramp", // "ramp" | "pad" | "splitter" | "erase"
  paused: false,
  slowMo: false,
  showHint: false,
  undoStack: [],
  dragStart: null,
  dragCurrent: null,
  hoverPt: null,
  trajectoryCache: { key: "", result: null },
  meterBars: [0.12, 0.18, 0.14, 0.22, 0.16, 0.12, 0.15, 0.1],
  beatFlash: 0,
  world: null,
  levels: GAME_LEVELS,
  contraptions: [],
  progress: { totalStars: 0, maxPossibleStars: GAME_LEVELS.length * 3, levels: {}, leaderboard: [] },
  globalRevision: 1,
  victoryRecordedForRun: false,
  lastShareCardText: ""
};

// DOM Elements
const btnModeGame = document.getElementById("btn-mode-game");
const btnModeDaily = document.getElementById("btn-mode-daily");
const btnModeSandbox = document.getElementById("btn-mode-sandbox");
const kitSelect = document.getElementById("kit-select");
const liveNoteBadge = document.getElementById("live-note-badge");
const btnMute = document.getElementById("btn-mute");

const gameHud = document.getElementById("game-hud");
const sandboxHud = document.getElementById("sandbox-hud");
const panelGame = document.getElementById("panel-game");
const panelDaily = document.getElementById("panel-daily");
const panelSandbox = document.getElementById("panel-sandbox");

const levelPillsEl = document.getElementById("level-pills");
const dailyBannerPill = document.getElementById("daily-banner-pill");
const dailyDateLabel = document.getElementById("daily-date-label");
const dailyStreakBadge = document.getElementById("daily-streak-badge");

const hudGatesEl = document.getElementById("hud-gates");
const hudScoreEl = document.getElementById("hud-score");
const hudComboEl = document.getElementById("hud-combo");
const comboCardEl = document.getElementById("combo-card");
const hudPiecesEl = document.getElementById("hud-pieces");
const hudTotalStarsEl = document.getElementById("hud-total-stars");
const levelTitleEl = document.getElementById("level-title");
const levelSubtitleEl = document.getElementById("level-subtitle");
const btnHint = document.getElementById("btn-hint");
const btnRetryLevel = document.getElementById("btn-retry-level");

const sandboxActiveName = document.getElementById("sandbox-active-name");
const sandboxActiveDesc = document.getElementById("sandbox-active-desc");
const presetButtonsEl = document.getElementById("preset-buttons");

const victoryOverlay = document.getElementById("victory-overlay");
const victoryBadge = document.getElementById("victory-badge");
const victoryTitle = document.getElementById("victory-title");
const victoryStars = document.getElementById("victory-stars");
const victoryScore = document.getElementById("victory-score");
const victoryCombo = document.getElementById("victory-combo");
const victoryPieces = document.getElementById("victory-pieces");
const victorySharePreview = document.getElementById("victory-share-preview");
const btnCopyShare = document.getElementById("btn-copy-share");
const victoryCopyToast = document.getElementById("victory-copy-toast");
const btnNextLevel = document.getElementById("btn-next-level");
const btnReplayLevel = document.getElementById("btn-replay-level");

const btnPlayPause = document.getElementById("btn-play-pause");
const btnSlowMo = document.getElementById("btn-slowmo");
const btnUndo = document.getElementById("btn-undo");
const btnClear = document.getElementById("btn-clear");
const bpmSlider = document.getElementById("bpm-slider");
const bpmValue = document.getElementById("bpm-value");

const panelStarsPill = document.getElementById("panel-stars-pill");
const levelBoardEl = document.getElementById("level-board");
const leaderboardListEl = document.getElementById("leaderboard-list");

const dailyPanelStreak = document.getElementById("daily-panel-streak");
const dailyPanelDate = document.getElementById("daily-panel-date");
const dailyPanelBest = document.getElementById("daily-panel-best");
const dailySharePreview = document.getElementById("daily-share-preview");
const btnDailyCopyShare = document.getElementById("btn-daily-copy-share");
const dailyCopyToast = document.getElementById("daily-copy-toast");
const dailyHistoryList = document.getElementById("daily-history-list");

const saveForm = document.getElementById("save-contraption-form");
const nameInput = document.getElementById("contraption-name-input");
const btnExportJson = document.getElementById("btn-export-json");
const saveStatusEl = document.getElementById("save-status");
const galleryListEl = document.getElementById("gallery-list");

function getActivePuzzle() {
  if (state.mode === "daily") return state.dailyPuzzle;
  return state.levels[state.activeLevelIndex];
}

function pulseMeter(index, strength = 0.9) {
  const b = Math.abs(index) % state.meterBars.length;
  state.meterBars[b] = Math.min(1, Math.max(state.meterBars[b], strength));
  const left = (b + state.meterBars.length - 1) % state.meterBars.length;
  const right = (b + 1) % state.meterBars.length;
  state.meterBars[left] = Math.min(1, Math.max(state.meterBars[left], strength * 0.55));
  state.meterBars[right] = Math.min(1, Math.max(state.meterBars[right], strength * 0.55));
  state.beatFlash = Math.min(1, state.beatFlash + 0.35);
}

function invalidateTrajectoryCache() {
  state.trajectoryCache.key = "";
  state.trajectoryCache.result = null;
}

function loadPuzzleIntoWorld(puzzle, modeName) {
  state.mode = modeName;
  state.showHint = false;
  state.undoStack = [];
  state.victoryRecordedForRun = false;
  invalidateTrajectoryCache();
  victoryOverlay.classList.add("hidden");
  victoryCopyToast.textContent = "";

  state.world = createWorld({
    mode: "game",
    levelId: puzzle.id,
    kit: puzzle.kit,
    bpm: puzzle.bpm,
    budget: puzzle.budget,
    parPieces: puzzle.parPieces,
    star2Score: puzzle.star2Score,
    star3Score: puzzle.star3Score,
    emitters: puzzle.emitters,
    ramps: puzzle.ramps,
    pads: puzzle.pads,
    splitters: puzzle.splitters,
    gates: puzzle.gates
  });

  audio.setKit(puzzle.kit);
  kitSelect.value = puzzle.kit;
  bpmSlider.value = String(puzzle.bpm);
  bpmValue.textContent = String(puzzle.bpm);
  btnHint.classList.remove("active");
  syncModeUI();
  renderLevelUI();
  renderDailyUI();
}

function loadGameLevel(index) {
  state.activeLevelIndex = Math.max(0, Math.min(state.levels.length - 1, index));
  loadPuzzleIntoWorld(state.levels[state.activeLevelIndex], "game");
}

function loadDailyChallenge(dateStr = state.dailyDateStr) {
  state.dailyDateStr = dateStr;
  state.dailyPuzzle = getDailyPuzzle(dateStr);
  loadPuzzleIntoWorld(state.dailyPuzzle, "daily");
}

function loadSandboxContraption(contraption) {
  state.mode = "sandbox";
  state.activePresetId = contraption.id;
  state.undoStack = [];
  state.showHint = false;
  invalidateTrajectoryCache();
  victoryOverlay.classList.add("hidden");

  const payload = contraption.payload || contraption;
  state.world = createWorld({
    mode: "sandbox",
    kit: payload.kit || contraption.kit || "drop-d-rock",
    bpm: payload.bpm || contraption.bpm || 118,
    budget: 80,
    emitters: payload.emitters || [{ x: 450, y: 38, vx: 0, vy: 10, phase: 0, color: "#38bdf8" }],
    ramps: payload.ramps || [],
    pads: payload.pads || [],
    splitters: payload.splitters || [],
    gates: []
  });

  audio.setKit(state.world.kit);
  kitSelect.value = state.world.kit;
  bpmSlider.value = String(state.world.bpm);
  bpmValue.textContent = String(state.world.bpm);
  sandboxActiveName.textContent = contraption.name || "Custom Groove";
  sandboxActiveDesc.textContent = contraption.description || "Drag to draw ramps, click to drop bouncy drum pads & splitters.";
  syncModeUI();
  renderSandboxPresets();
}

function syncModeUI() {
  const isGame = state.mode === "game";
  const isDaily = state.mode === "daily";
  const isSandbox = state.mode === "sandbox";

  btnModeGame.classList.toggle("active", isGame);
  btnModeDaily.classList.toggle("active", isDaily);
  btnModeSandbox.classList.toggle("active", isSandbox);

  gameHud.classList.toggle("hidden", isSandbox);
  sandboxHud.classList.toggle("hidden", !isSandbox);

  levelPillsEl.classList.toggle("hidden", !isGame);
  dailyBannerPill.classList.toggle("hidden", !isDaily);

  panelGame.classList.toggle("hidden", !isGame);
  panelDaily.classList.toggle("hidden", !isDaily);
  panelSandbox.classList.toggle("hidden", !isSandbox);
}

function buildDailyShareCard() {
  const p = state.dailyPuzzle;
  const best = state.dailySummary?.today;
  if (best) {
    return formatShareCard({
      isDaily: true,
      dateStr: state.dailyDateStr,
      stars: best.bestStars,
      score: best.bestScore,
      maxCombo: best.bestCombo,
      piecesUsed: best.bestPieces,
      budget: p.budget,
      parPieces: p.parPieces,
      kit: p.kit,
      bpm: p.bpm,
      totalGates: p.gates.length
    });
  }
  return [
    `GravitySynth Daily #${state.dailyDateStr} 🎵`,
    `Solve today's ${p.bpm} BPM puzzle (${p.gates.length} gates, Par ${p.parPieces}) to unlock your share card!`,
    `⬜`.repeat(p.gates.length) + "🎹"
  ].join("\n");
}

async function copyTextWithToast(text, toastEl) {
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      ok = true;
    } catch {
      ok = false;
    }
  }
  toastEl.textContent = ok ? "Share card copied to clipboard!" : "Select & copy the card above.";
  setTimeout(() => {
    if (toastEl.textContent) toastEl.textContent = "";
  }, 2800);
}

function renderLevelUI() {
  const puzzle = getActivePuzzle();
  levelTitleEl.textContent = state.mode === "daily"
    ? puzzle.name
    : `Level ${puzzle.number}: ${puzzle.name}`;
  levelSubtitleEl.textContent = puzzle.subtitle;

  const totalStars = state.progress.totalStars || 0;
  const maxStars = state.progress.maxPossibleStars || state.levels.length * 3;
  hudTotalStarsEl.textContent = `★ ${totalStars}/${maxStars}`;
  panelStarsPill.textContent = `${totalStars} / ${maxStars} ★`;

  // Level pills
  levelPillsEl.innerHTML = "";
  state.levels.forEach((l, idx) => {
    const rec = state.progress.levels?.[l.id];
    const stars = rec?.bestStars || 0;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "level-pill" +
      (idx === state.activeLevelIndex && state.mode === "game" ? " active" : "") +
      (stars > 0 ? " cleared" : "");
    btn.textContent = stars > 0 ? `L${l.number} ${"★".repeat(stars)}` : `L${l.number}`;
    btn.addEventListener("click", () => loadGameLevel(idx));
    levelPillsEl.appendChild(btn);
  });

  // Side panel level board
  levelBoardEl.innerHTML = "";
  state.levels.forEach((l, idx) => {
    const rec = state.progress.levels?.[l.id];
    const stars = rec?.bestStars || 0;
    const row = document.createElement("div");
    row.className = "board-row clickable" + (idx === state.activeLevelIndex && state.mode === "game" ? " active-row" : "");
    row.innerHTML = `
      <div class="board-meta">
        <strong>L${l.number} · ${l.name}</strong>
        <span>Par ${l.parPieces} · ${l.bpm} BPM · ${l.gates.length} Gates</span>
      </div>
      <div class="board-right">
        <div class="stars-gold">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</div>
        <span class="muted-text">${rec?.bestScore ? rec.bestScore.toLocaleString() + " pts" : "—"}</span>
      </div>
    `;
    row.addEventListener("click", () => loadGameLevel(idx));
    levelBoardEl.appendChild(row);
  });

  // Leaderboard
  const lb = state.progress.leaderboard || [];
  if (lb.length === 0) {
    leaderboardListEl.innerHTML = '<div class="empty-note">Clear any level to post your first high score!</div>';
  } else {
    leaderboardListEl.innerHTML = "";
    lb.slice(0, 6).forEach((entry, i) => {
      const lvl = state.levels.find((x) => x.id === entry.levelId);
      const row = document.createElement("div");
      row.className = "board-row";
      row.innerHTML = `
        <div class="board-meta">
          <strong>#${i + 1} ${lvl ? lvl.name : entry.levelId}</strong>
          <span>${entry.piecesUsed} pcs · x${entry.maxCombo} combo</span>
        </div>
        <div class="board-right">
          <div class="stars-gold">${"★".repeat(entry.stars)}</div>
          <strong>${entry.score.toLocaleString()}</strong>
        </div>
      `;
      leaderboardListEl.appendChild(row);
    });
  }
}

function renderDailyUI() {
  const streak = state.dailySummary?.currentStreak || 0;
  const best = state.dailySummary?.today || null;
  dailyDateLabel.textContent = state.dailyDateStr;
  dailyStreakBadge.textContent = `🔥 ${streak}d`;
  dailyPanelStreak.textContent = `🔥 ${streak}d Streak`;
  dailyPanelDate.textContent = state.dailyDateStr;
  dailyPanelBest.textContent = best
    ? `${"★".repeat(best.bestStars)} · ${best.bestScore.toLocaleString()} pts (${best.bestPieces} pcs)`
    : "Not cleared yet";

  const cardText = buildDailyShareCard();
  dailySharePreview.textContent = cardText;
  if (state.mode === "daily" && !state.lastShareCardText) {
    state.lastShareCardText = cardText;
  }

  const recent = state.dailySummary?.recent || [];
  if (!recent.length) {
    dailyHistoryList.innerHTML = '<div class="empty-note">Solve today\'s Daily Beat to start your streak!</div>';
  } else {
    dailyHistoryList.innerHTML = "";
    recent.forEach((r) => {
      const row = document.createElement("div");
      row.className = "board-row";
      row.innerHTML = `
        <div class="board-meta">
          <strong>#${r.dateStr}</strong>
          <span>${r.bestPieces} pcs · x${r.bestCombo} combo</span>
        </div>
        <div class="board-right">
          <div class="stars-gold">${"★".repeat(r.bestStars)}</div>
          <strong>${r.bestScore.toLocaleString()}</strong>
        </div>
      `;
      dailyHistoryList.appendChild(row);
    });
  }
}

function renderSandboxPresets() {
  presetButtonsEl.innerHTML = "";
  SANDBOX_PRESETS.forEach((p) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-pill" + (state.activePresetId === p.id ? " active" : "");
    btn.textContent = p.name;
    btn.addEventListener("click", () => loadSandboxContraption(p));
    presetButtonsEl.appendChild(btn);
  });
}

function renderGallery() {
  galleryListEl.innerHTML = "";
  // Show ONLY user-saved contraptions in Saved Grooves (built-in presets live cleanly in the top preset bar!)
  const userSaves = state.contraptions.filter((c) => !c.isPreset);
  if (userSaves.length === 0) {
    galleryListEl.innerHTML = '<div class="empty-note">No saved grooves yet. Sculpt one in Sandbox and save it to SQLite!</div>';
    return;
  }
  userSaves.forEach((c) => {
    const item = document.createElement("div");
    item.className = "gallery-item";
    item.innerHTML = `
      <div class="board-meta">
        <strong>${escapeHtml(c.name)}</strong>
        <span>Saved · ${escapeHtml(formatKitName(c.kit))} · ${c.bpm} BPM</span>
      </div>
      <div class="gallery-actions">
        <button class="tiny-btn load-btn" type="button">Load</button>
        <button class="tiny-btn danger del-btn" type="button">Del</button>
      </div>
    `;
    item.querySelector(".load-btn").addEventListener("click", () => loadSandboxContraption(c));
    item.querySelector(".del-btn").addEventListener("click", () => deleteContraption(c));
    galleryListEl.appendChild(item);
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function formatKitName(k) {
  if (k === "lofi-chill") return "Lo-Fi Chill";
  if (k === "arcade-chiptune") return "Arcade Chiptune";
  return "Drop-D Rock";
}

// API Calls
async function refreshBootstrap() {
  try {
    const res = await fetch(`/api/bootstrap?date=${encodeURIComponent(state.dailyDateStr)}`);
    if (!res.ok) return;
    const data = await res.json();
    state.progress = data.progress || state.progress;
    state.contraptions = data.contraptions || [];
    if (data.dailyPuzzle) state.dailyPuzzle = data.dailyPuzzle;
    if (data.daily) state.dailySummary = data.daily;
    state.globalRevision = data.globalRevision || 1;
    renderLevelUI();
    renderDailyUI();
    renderGallery();
  } catch {
    // Offline fallback stays playable
  }
}

async function deleteContraption(c) {
  try {
    const res = await fetch(`/api/contraptions/${encodeURIComponent(c.id)}?expectedRevision=${c.revision}`, {
      method: "DELETE"
    });
    if (res.ok) {
      saveStatusEl.textContent = `Deleted "${c.name}"`;
      await refreshBootstrap();
    }
  } catch {
    saveStatusEl.textContent = "Delete failed.";
  }
}

async function handleLevelComplete(ev) {
  if (state.victoryRecordedForRun) return;
  state.victoryRecordedForRun = true;

  const isDaily = state.mode === "daily";
  const puzzle = getActivePuzzle();

  victoryBadge.textContent = isDaily ? `DAILY BEAT #${state.dailyDateStr}` : "LEVEL COMPLETE";
  victoryTitle.textContent = isDaily ? `${puzzle.name} Cleared!` : `${puzzle.name} Cleared!`;
  victoryStars.textContent = "★ ".repeat(ev.stars).trim() + (ev.stars < 3 ? " " + "☆ ".repeat(3 - ev.stars).trim() : "");
  victoryScore.textContent = ev.score.toLocaleString();
  victoryCombo.textContent = `x${Math.max(1, ev.maxCombo)}`;
  victoryPieces.textContent = `${ev.piecesUsed} / ${puzzle.budget}`;

  btnNextLevel.textContent = isDaily
    ? "Open Campaign →"
    : state.activeLevelIndex < state.levels.length - 1
      ? "Next Level →"
      : "Try Daily Beat →";

  const shareText = formatShareCard({
    isDaily,
    dateStr: isDaily ? state.dailyDateStr : null,
    levelName: puzzle.name,
    stars: ev.stars,
    score: ev.score,
    maxCombo: Math.max(1, ev.maxCombo),
    piecesUsed: ev.piecesUsed,
    budget: puzzle.budget,
    parPieces: puzzle.parPieces,
    kit: state.world.kit,
    bpm: state.world.bpm,
    totalGates: puzzle.gates.length
  });
  state.lastShareCardText = shareText;
  victorySharePreview.textContent = shareText;
  victoryOverlay.classList.remove("hidden");

  try {
    if (isDaily) {
      const currentRev = state.dailySummary?.today?.revision ?? 0;
      const res = await fetch(`/api/daily/${encodeURIComponent(state.dailyDateStr)}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stars: ev.stars,
          score: ev.score,
          maxCombo: Math.max(1, ev.maxCombo),
          piecesUsed: ev.piecesUsed,
          expectedRevision: currentRev
        })
      });
      if (res.ok) {
        const data = await res.json();
        state.dailySummary = data.daily;
        if (data.daily?.globalRevision) state.globalRevision = data.daily.globalRevision;
        renderDailyUI();
      }
    } else {
      const currentRev = state.progress.levels?.[puzzle.id]?.revision;
      const res = await fetch(`/api/levels/${encodeURIComponent(puzzle.id)}/clear`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stars: ev.stars,
          score: ev.score,
          maxCombo: Math.max(1, ev.maxCombo),
          piecesUsed: ev.piecesUsed,
          playerName: "Player",
          expectedRevision: currentRev
        })
      });
      if (res.ok) {
        const data = await res.json();
        state.progress = data.progress;
        if (data.progress?.globalRevision) state.globalRevision = data.progress.globalRevision;
        renderLevelUI();
      }
    }
  } catch {
    // Ignore transient errors
  }
}

// Pointer Coordinates -> Logical 900x560 Arena Coordinates
function getCanvasPoint(evt) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = WORLD_WIDTH / rect.width;
  const scaleY = WORLD_HEIGHT / rect.height;
  return {
    x: (evt.clientX - rect.left) * scaleX,
    y: (evt.clientY - rect.top) * scaleY
  };
}

function canPlaceMore() {
  if (state.mode === "sandbox") return true;
  return state.world.playerPiecesPlaced < state.world.budget;
}

function getTentativePiece() {
  if (!canPlaceMore()) return null;
  if (state.tool === "ramp" && state.dragStart && state.dragCurrent) {
    const len = Math.hypot(state.dragCurrent.x - state.dragStart.x, state.dragCurrent.y - state.dragStart.y);
    if (len < 22) {
      return {
        kind: "ramp",
        x1: state.dragStart.x - 68,
        y1: state.dragStart.y - 22,
        x2: state.dragStart.x + 68,
        y2: state.dragStart.y + 22
      };
    }
    return {
      kind: "ramp",
      x1: state.dragStart.x,
      y1: state.dragStart.y,
      x2: state.dragCurrent.x,
      y2: state.dragCurrent.y
    };
  }
  if (state.hoverPt && (state.tool === "pad" || state.tool === "splitter")) {
    return {
      kind: state.tool,
      x: state.hoverPt.x,
      y: state.hoverPt.y
    };
  }
  return null;
}

function getCachedTrajectoryPreview() {
  const tentative = getTentativePiece();
  if (!tentative || !state.world) return null;
  const key = tentative.kind === "ramp"
    ? `r:${Math.round(tentative.x1 / 4)},${Math.round(tentative.y1 / 4)},${Math.round(tentative.x2 / 4)},${Math.round(tentative.y2 / 4)}:${state.world.playerPiecesPlaced}:${state.world.nextGateOrder}`
    : `${tentative.kind}:${Math.round(tentative.x / 5)},${Math.round(tentative.y / 5)}:${state.world.playerPiecesPlaced}:${state.world.nextGateOrder}`;
  if (state.trajectoryCache.key !== key) {
    state.trajectoryCache.key = key;
    state.trajectoryCache.result = previewTrajectory(state.world, tentative, 1.85);
  }
  return { tentative, preview: state.trajectoryCache.result };
}

canvas.addEventListener("pointerdown", (evt) => {
  audio.ensureContext();
  const pt = getCanvasPoint(evt);
  if (state.tool === "erase") {
    const removed = removePieceAt(state.world, pt.x, pt.y);
    if (removed) {
      state.undoStack.push({ action: "remove", ...removed });
      invalidateTrajectoryCache();
    }
    return;
  }

  if (!canPlaceMore()) {
    liveNoteBadge.textContent = "MAX PCS";
    return;
  }

  if (state.tool === "ramp") {
    state.dragStart = pt;
    state.dragCurrent = pt;
    canvas.setPointerCapture(evt.pointerId);
  } else if (state.tool === "pad") {
    const drumTypes = ["kick", "snare", "hat"];
    const drumType = drumTypes[state.world.pads.length % drumTypes.length];
    const color = drumType === "kick" ? "#f59e0b" : drumType === "snare" ? "#fb7185" : "#fbbf24";
    const item = addPad(state.world, { x: pt.x, y: pt.y, r: 24, impulse: 470, drumType, color });
    state.undoStack.push({ action: "add", kind: "pad", id: item.id });
    invalidateTrajectoryCache();
    audio.playDrum(drumType, 0.7);
    pulseMeter(1, 0.85);
  } else if (state.tool === "splitter") {
    const item = addSplitter(state.world, { x: pt.x, y: pt.y, r: 21, spread: 225, upBoost: 165, noteIndex: 7, color: "#e879f9" });
    state.undoStack.push({ action: "add", kind: "splitter", id: item.id });
    invalidateTrajectoryCache();
    audio.playNote(7, 0.7);
    pulseMeter(5, 0.9);
  }
});

canvas.addEventListener("pointermove", (evt) => {
  const pt = getCanvasPoint(evt);
  state.hoverPt = pt;
  if (state.dragStart) {
    state.dragCurrent = pt;
  }
});

canvas.addEventListener("pointerleave", () => {
  state.hoverPt = null;
});

canvas.addEventListener("pointerup", (evt) => {
  if (!state.dragStart) return;
  const end = getCanvasPoint(evt);
  const start = state.dragStart;
  state.dragStart = null;
  state.dragCurrent = null;

  const len = Math.hypot(end.x - start.x, end.y - start.y);
  let x1 = start.x, y1 = start.y, x2 = end.x, y2 = end.y;
  if (len < 22) {
    x1 = start.x - 68;
    y1 = start.y - 22;
    x2 = start.x + 68;
    y2 = start.y + 22;
  }
  const item = addRamp(state.world, { x1, y1, x2, y2, restitution: 0.88, color: "#22d3ee" });
  state.undoStack.push({ action: "add", kind: "ramp", id: item.id });
  invalidateTrajectoryCache();
  audio.playNote(item.noteIndex, 0.65);
  pulseMeter(item.noteIndex, 0.8);
});

// UI Wiring
btnModeGame.addEventListener("click", () => loadGameLevel(state.activeLevelIndex));
btnModeDaily.addEventListener("click", () => loadDailyChallenge(state.dailyDateStr));
btnModeSandbox.addEventListener("click", () => {
  const preset = SANDBOX_PRESETS.find((p) => p.id === state.activePresetId) || SANDBOX_PRESETS[0];
  loadSandboxContraption(preset);
});

kitSelect.addEventListener("change", () => {
  const kit = kitSelect.value;
  audio.setKit(kit);
  if (state.world) state.world.kit = kit;
  audio.playNote(5, 0.7);
});

btnMute.addEventListener("click", () => {
  audio.setMuted(!audio.muted);
  btnMute.textContent = audio.muted ? "MUTED" : "SFX ON";
  btnMute.classList.toggle("active", audio.muted);
});

function selectTool(toolName) {
  state.tool = toolName;
  document.querySelectorAll(".tool-btn").forEach((b) => b.classList.toggle("active", b.dataset.tool === toolName));
  invalidateTrajectoryCache();
}

document.querySelectorAll(".tool-btn").forEach((btn) => {
  btn.addEventListener("click", () => selectTool(btn.dataset.tool));
});

btnPlayPause.addEventListener("click", () => {
  state.paused = !state.paused;
  btnPlayPause.textContent = state.paused ? "Play" : "Pause";
});

btnSlowMo.addEventListener("click", () => {
  state.slowMo = !state.slowMo;
  btnSlowMo.classList.toggle("active", state.slowMo);
});

btnUndo.addEventListener("click", () => {
  const last = state.undoStack.pop();
  if (!last || !state.world) return;
  if (last.action === "add") {
    if (last.kind === "ramp") state.world.ramps = state.world.ramps.filter((r) => r.id !== last.id);
    if (last.kind === "pad") state.world.pads = state.world.pads.filter((p) => p.id !== last.id);
    if (last.kind === "splitter") state.world.splitters = state.world.splitters.filter((s) => s.id !== last.id);
    state.world.playerPiecesPlaced =
      state.world.ramps.filter((r) => !r.locked).length +
      state.world.pads.filter((p) => !p.locked).length +
      state.world.splitters.filter((s) => !s.locked).length;
  } else if (last.action === "remove") {
    if (last.kind === "ramp") addRamp(state.world, last.item);
    if (last.kind === "pad") addPad(state.world, last.item);
    if (last.kind === "splitter") addSplitter(state.world, last.item);
  }
  invalidateTrajectoryCache();
});

btnClear.addEventListener("click", () => {
  if (!state.world) return;
  state.undoStack = [];
  state.victoryRecordedForRun = false;
  invalidateTrajectoryCache();
  victoryOverlay.classList.add("hidden");
  resetRunProgress(state.world, false);
});

bpmSlider.addEventListener("input", () => {
  const v = Number(bpmSlider.value);
  bpmValue.textContent = String(v);
  if (state.world) state.world.bpm = v;
});

btnHint.addEventListener("click", () => {
  state.showHint = !state.showHint;
  btnHint.classList.toggle("active", state.showHint);
});

btnRetryLevel.addEventListener("click", () => {
  state.victoryRecordedForRun = false;
  victoryOverlay.classList.add("hidden");
  resetRunProgress(state.world, true);
});

btnReplayLevel.addEventListener("click", () => {
  state.victoryRecordedForRun = false;
  victoryOverlay.classList.add("hidden");
  resetRunProgress(state.world, true);
});

btnNextLevel.addEventListener("click", () => {
  if (state.mode === "daily") {
    loadGameLevel(0);
  } else if (state.activeLevelIndex < state.levels.length - 1) {
    loadGameLevel(state.activeLevelIndex + 1);
  } else {
    loadDailyChallenge(state.dailyDateStr);
  }
});

btnCopyShare.addEventListener("click", () => {
  copyTextWithToast(state.lastShareCardText || victorySharePreview.textContent, victoryCopyToast);
});

btnDailyCopyShare.addEventListener("click", () => {
  copyTextWithToast(buildDailyShareCard(), dailyCopyToast);
});

// Desktop Keyboard Shortcuts
window.addEventListener("keydown", (evt) => {
  if (evt.target && (evt.target.tagName === "INPUT" || evt.target.tagName === "TEXTAREA" || evt.target.tagName === "SELECT")) {
    return;
  }
  const k = evt.key.toLowerCase();
  if (k === "1") selectTool("ramp");
  else if (k === "2") selectTool("pad");
  else if (k === "3") selectTool("splitter");
  else if (k === "4") selectTool("erase");
  else if (k === " ") {
    evt.preventDefault();
    btnPlayPause.click();
  } else if (k === "z") btnUndo.click();
  else if (k === "r" && state.mode !== "sandbox") btnRetryLevel.click();
  else if (k === "h" && state.mode !== "sandbox") btnHint.click();
});

saveForm.addEventListener("submit", async (evt) => {
  evt.preventDefault();
  const name = nameInput.value.trim();
  if (!name || !state.world) return;
  saveStatusEl.textContent = "Saving to SQLite...";
  try {
    const payload = serializeContraption(state.world);
    const res = await fetch("/api/contraptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        description: `Custom ${formatKitName(state.world.kit)} groove at ${state.world.bpm} BPM`,
        kit: state.world.kit,
        bpm: state.world.bpm,
        payload
      })
    });
    if (res.ok) {
      nameInput.value = "";
      saveStatusEl.textContent = `Saved "${name}" to SQLite!`;
      await refreshBootstrap();
    } else {
      const err = await res.json().catch(() => ({}));
      saveStatusEl.textContent = err.error || "Save failed.";
    }
  } catch {
    saveStatusEl.textContent = "Network error while saving.";
  }
});

btnExportJson.addEventListener("click", () => {
  if (!state.world) return;
  const data = JSON.stringify(serializeContraption(state.world), null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `gravitysynth-${state.world.kit}-${state.world.bpm}bpm.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  saveStatusEl.textContent = "Exported groove JSON!";
});

// === Canvas Renderer (Vibrant Neon Synthwave V2) ===
function drawWorld(w) {
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Matte Obsidian Eurorack Oscilloscope Glass
  ctx.fillStyle = "#080a0c";
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Calibrated Oscilloscope Reticle Grid (major/minor hairlines + center ticks)
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.055)";
  ctx.lineWidth = 1;
  for (let gx = 60; gx < WORLD_WIDTH; gx += 60) {
    ctx.beginPath();
    ctx.moveTo(gx + 0.5, 0);
    ctx.lineTo(gx + 0.5, WORLD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 56; gy < WORLD_HEIGHT; gy += 56) {
    ctx.beginPath();
    ctx.moveTo(0, gy + 0.5);
    ctx.lineTo(WORLD_WIDTH, gy + 0.5);
    ctx.stroke();
  }
  // Subtle center crosshair ticks
  ctx.strokeStyle = "rgba(45, 212, 191, 0.14)";
  ctx.beginPath();
  ctx.moveTo(WORLD_WIDTH * 0.5 - 14, WORLD_HEIGHT * 0.5 + 0.5);
  ctx.lineTo(WORLD_WIDTH * 0.5 + 14, WORLD_HEIGHT * 0.5 + 0.5);
  ctx.moveTo(WORLD_WIDTH * 0.5 + 0.5, WORLD_HEIGHT * 0.5 - 14);
  ctx.lineTo(WORLD_WIDTH * 0.5 + 0.5, WORLD_HEIGHT * 0.5 + 14);
  ctx.stroke();
  // Corner silkscreen telemetry stamp
  ctx.fillStyle = "rgba(138, 145, 156, 0.45)";
  ctx.font = "700 10px ui-monospace, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.fillText(`CH-01 // ${w.bpm} BPM // ${w.kit.toUpperCase()}`, 14, WORLD_HEIGHT - 14);
  ctx.restore();

  // Multi-piece Hint Blueprint Overlay (Campaign & Daily Beat)
  if (state.mode !== "sandbox" && state.showHint) {
    const puzzle = getActivePuzzle();
    const hints = puzzle?.hints || (puzzle?.hint ? [puzzle.hint] : []);
    hints.forEach((h, idx) => {
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = "rgba(253, 224, 71, 0.8)";
      ctx.fillStyle = "rgba(253, 224, 71, 0.12)";
      ctx.lineWidth = 3;
      let lx = h.x, ly = h.y;
      if (h.kind === "ramp") {
        ctx.beginPath();
        ctx.moveTo(h.x1, h.y1);
        ctx.lineTo(h.x2, h.y2);
        ctx.stroke();
        lx = (h.x1 + h.x2) / 2;
        ly = (h.y1 + h.y2) / 2 - 14;
      } else {
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r || 23, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ly = h.y - (h.r || 23) - 10;
      }
      ctx.setLineDash([]);
      ctx.fillStyle = "#fde047";
      ctx.font = "800 11px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText(`HINT${hints.length > 1 ? " " + (idx + 1) : ""}: ${h.kind.toUpperCase()}`, lx, ly);
      ctx.restore();
    });
  }

  // Live Deterministic Trajectory Preview while aiming a piece
  const aim = getCachedTrajectoryPreview();
  if (aim && aim.preview) {
    const { tentative, preview } = aim;
    const arcColor = preview.hitsNextGate ? "#4ade80" : "#38bdf8";
    ctx.save();
    for (const pathPts of preview.paths) {
      if (pathPts.length < 2) continue;
      ctx.strokeStyle = arcColor;
      ctx.globalAlpha = preview.hitsNextGate ? 0.72 : 0.45;
      ctx.lineWidth = preview.hitsNextGate ? 2.5 : 2;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(pathPts[0].x, pathPts[0].y);
      for (let i = 1; i < pathPts.length; i++) {
        ctx.lineTo(pathPts[i].x, pathPts[i].y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Ghost piece outline for pad/splitter hover
    if (tentative.kind === "pad") {
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = preview.hitsNextGate ? "#4ade80" : "#f59e0b";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(tentative.x, tentative.y, 24, 0, Math.PI * 2);
      ctx.stroke();
    } else if (tentative.kind === "splitter") {
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = preview.hitsNextGate ? "#4ade80" : "#e879f9";
      ctx.lineWidth = 2.5;
      const r = 21;
      ctx.beginPath();
      ctx.moveTo(tentative.x, tentative.y - r);
      ctx.lineTo(tentative.x + r, tentative.y);
      ctx.lineTo(tentative.x, tentative.y + r);
      ctx.lineTo(tentative.x - r, tentative.y);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Shockwave Ripples
  for (const rp of w.ripples) {
    ctx.save();
    ctx.globalAlpha = rp.alpha * 0.68;
    ctx.strokeStyle = rp.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Numbered Chime Gates (Campaign & Daily Beat)
  for (const gate of w.gates) {
    const isNext = !gate.hit && gate.order === w.nextGateOrder;
    const color = gate.hit ? "#4ade80" : isNext ? "#fde047" : "#64748b";
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = gate.hit ? 18 : isNext ? 24 : 6;
    ctx.strokeStyle = color;
    ctx.lineWidth = isNext ? 3.5 : 2.5;
    if (isNext) ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, gate.r + (isNext ? Math.sin(w.time * 7) * 2.5 : 0), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = gate.hit ? "rgba(74, 222, 128, 0.22)" : isNext ? "rgba(253, 224, 71, 0.16)" : "rgba(15, 23, 42, 0.5)";
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = gate.hit ? "#bbf7d0" : isNext ? "#fef08a" : "#cbd5e1";
    ctx.font = "800 16px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(gate.hit ? "✓" : String(gate.order), gate.x, gate.y);

    if (isNext) {
      ctx.fillStyle = "#fde047";
      ctx.font = "800 9px ui-monospace, Menlo, monospace";
      ctx.fillText("NEXT", gate.x, gate.y - gate.r - 10);
    }
    ctx.restore();
  }

  // Emitters
  for (const em of w.emitters) {
    ctx.save();
    ctx.shadowColor = em.color;
    ctx.shadowBlur = 14 + em.pulse * 14;
    ctx.fillStyle = "#111827";
    ctx.strokeStyle = em.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 14 + em.pulse * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = em.color;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Musical Ramps
  for (const r of w.ramps) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.shadowColor = r.color;
    ctx.shadowBlur = 12 + r.flash * 22;
    ctx.strokeStyle = r.flash > 0.2 ? "#ffffff" : r.color;
    ctx.lineWidth = 7 + r.flash * 3;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = r.locked ? "rgba(255,255,255,0.65)" : "rgba(224,242,254,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r.x1, r.y1);
    ctx.lineTo(r.x2, r.y2);
    ctx.stroke();

    const mx = (r.x1 + r.x2) / 2;
    const my = (r.y1 + r.y2) / 2 - 12;
    ctx.fillStyle = "rgba(241, 245, 249, 0.82)";
    ctx.font = "700 10px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText(audio.getNoteName(r.noteIndex), mx, my);
    ctx.restore();
  }

  // Bouncy Drum Pads
  for (const p of w.pads) {
    ctx.save();
    const radius = p.r + p.flash * 5;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 16 + p.flash * 24;
    ctx.fillStyle = p.flash > 0.25 ? "rgba(255, 255, 255, 0.35)" : "rgba(245, 158, 11, 0.22)";
    ctx.strokeStyle = p.flash > 0.25 ? "#ffffff" : p.color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 0.58, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#fef3c7";
    ctx.font = "800 9px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(p.drumType.toUpperCase(), p.x, p.y);
    ctx.restore();
  }

  // Harmonic Splitters (Diamond Prisms)
  for (const s of w.splitters) {
    ctx.save();
    const r = s.r + s.flash * 5;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = 18 + s.flash * 24;
    ctx.fillStyle = s.flash > 0.25 ? "rgba(255,255,255,0.45)" : "rgba(232, 121, 249, 0.26)";
    ctx.strokeStyle = s.flash > 0.25 ? "#ffffff" : s.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - r);
    ctx.lineTo(s.x + r, s.y);
    ctx.lineTo(s.x, s.y + r);
    ctx.lineTo(s.x - r, s.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fae8ff";
    ctx.font = "800 11px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("×2", s.x, s.y);
    ctx.restore();
  }

  // Drag Preview for Ramp
  if (state.dragStart && state.dragCurrent) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = aim?.preview?.hitsNextGate ? "#4ade80" : "#22d3ee";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(state.dragStart.x, state.dragStart.y);
    ctx.lineTo(state.dragCurrent.x, state.dragCurrent.y);
    ctx.stroke();
    ctx.restore();
  }

  // Glowing Marbles + Motion Trails
  for (const m of w.marbles) {
    if (m.trail.length > 1) {
      for (let i = 1; i < m.trail.length; i++) {
        const t = i / m.trail.length;
        ctx.save();
        ctx.strokeStyle = m.color;
        ctx.globalAlpha = t * 0.58;
        ctx.lineWidth = m.r * 1.48 * t;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(m.trail[i - 1].x, m.trail[i - 1].y);
        ctx.lineTo(m.trail[i].x, m.trail[i].y);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.save();
    ctx.shadowColor = m.color;
    ctx.shadowBlur = 18;
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(m.x - 2.5, m.y - 2.5, m.r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Sparks / Particles
  for (const pt of w.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.shadowColor = pt.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Floating Score & Combo Popups
  for (const pop of w.popups) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
    ctx.fillStyle = pop.color;
    ctx.shadowColor = pop.color;
    ctx.shadowBlur = pop.big ? 16 : 8;
    ctx.font = pop.big ? "900 22px Inter, sans-serif" : "800 13px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }

  // Live Hairline Oscilloscope Waveform Bar (bottom-center-left)
  ctx.save();
  const scopeX = 240;
  const scopeW = 420;
  const scopeY = WORLD_HEIGHT - 20;
  const amp = 3 + state.beatFlash * 10 + Math.max(...state.meterBars) * 5;
  ctx.strokeStyle = "#2dd4bf";
  ctx.shadowColor = "#2dd4bf";
  ctx.shadowBlur = 6;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let px = 0; px <= scopeW; px += 4) {
    const norm = px / scopeW;
    const env = Math.sin(norm * Math.PI);
    const yOff = Math.sin(norm * 26 + w.time * 14) * amp * env + Math.sin(norm * 54 - w.time * 22) * (amp * 0.35) * env;
    if (px === 0) ctx.moveTo(scopeX + px, scopeY + yOff);
    else ctx.lineTo(scopeX + px, scopeY + yOff);
  }
  ctx.stroke();
  ctx.restore();

  // Crisp Segmented Hardware LED Peak Meters (8 cols x 8 discrete LEDs, bottom-right)
  ctx.save();
  const ledBaseX = WORLD_WIDTH - 102;
  const ledBaseY = WORLD_HEIGHT - 14;
  const segCount = 8;
  for (let col = 0; col < state.meterBars.length; col++) {
    const lit = Math.max(1, Math.round(state.meterBars[col] * segCount));
    for (let seg = 0; seg < segCount; seg++) {
      const sy = ledBaseY - (seg + 1) * 5;
      const sx = ledBaseX + col * 11;
      if (seg < lit) {
        ctx.fillStyle = seg >= 6 ? "#ff5a1f" : seg >= 4 ? "#f5b82e" : "#34d399";
        ctx.globalAlpha = 0.92;
      } else {
        ctx.fillStyle = "#1e2228";
        ctx.globalAlpha = 0.7;
      }
      ctx.fillRect(sx, sy, 8, 3);
    }
  }
  ctx.restore();
}

// Main 60fps Loop
let lastTime = performance.now();
let accumulator = 0;

function tick(now) {
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Decay reactive synth meter smoothly
  state.beatFlash = Math.max(0, state.beatFlash - rawDt * 2.2);
  for (let i = 0; i < state.meterBars.length; i++) {
    state.meterBars[i] = Math.max(0.1, state.meterBars[i] - rawDt * 1.6);
  }

  if (state.world && !state.paused) {
    const scale = state.slowMo ? 0.5 : 1.0;
    accumulator += rawDt * scale;
    let substeps = 0;
    while (accumulator >= FIXED_DT && substeps < 4) {
      const events = stepWorld(state.world, FIXED_DT);
      for (const ev of events) {
        if (ev.type === "note") {
          liveNoteBadge.textContent = audio.playNote(ev.noteIndex, ev.velocity);
          pulseMeter(ev.noteIndex, 0.85);
        } else if (ev.type === "drum") {
          liveNoteBadge.textContent = audio.playDrum(ev.drumType, ev.velocity);
          pulseMeter(ev.drumType === "kick" ? 0 : ev.drumType === "snare" ? 3 : 6, 0.95);
        } else if (ev.type === "split") {
          liveNoteBadge.textContent = audio.playNote(ev.noteIndex, ev.velocity);
          audio.playNote(ev.harmonyIndex, ev.velocity * 0.7);
          pulseMeter(5, 1.0);
        } else if (ev.type === "gate") {
          audio.playGateChime(ev.noteIndex, false);
          liveNoteBadge.textContent = `GATE ${ev.order}`;
          pulseMeter(ev.order + 2, 1.0);
        } else if (ev.type === "level_complete") {
          audio.playGateChime(7, true);
          for (let i = 0; i < state.meterBars.length; i++) state.meterBars[i] = 1.0;
          handleLevelComplete(ev);
        }
      }
      accumulator -= FIXED_DT;
      substeps += 1;
    }

    // Update live HUD metrics
    if (state.mode !== "sandbox") {
      const hitCount = state.world.gates.filter((g) => g.hit).length;
      hudGatesEl.textContent = `${hitCount}/${state.world.gates.length}`;
      hudScoreEl.textContent = state.world.score.toLocaleString();
      hudComboEl.textContent = `x${Math.max(1, state.world.combo)}`;
      comboCardEl.classList.toggle("hot", state.world.combo >= 3);
      hudPiecesEl.textContent = `${state.world.playerPiecesPlaced}/${state.world.budget}`;
    }
  }

  if (state.world) {
    drawWorld(state.world);
  }
  requestAnimationFrame(tick);
}

// Expose debug handle for E2E verification
window.__GRAVITYSYNTH__ = {
  getState: () => ({
    mode: state.mode,
    kit: state.world?.kit,
    bpm: state.world?.bpm,
    marbles: state.world?.marbles.length || 0,
    totalBounces: state.world?.totalBounces || 0,
    score: state.world?.score || 0,
    combo: state.world?.combo || 0,
    gatesHit: state.world ? state.world.gates.filter((g) => g.hit).length : 0,
    totalGates: state.world?.gates.length || 0,
    levelComplete: state.world?.levelComplete || false,
    starsEarned: state.world?.starsEarned || 0,
    dailyDateStr: state.dailyDateStr,
    dailyStreak: state.dailySummary?.currentStreak || 0,
    contraptionsCount: state.contraptions.length
  }),
  getShareCardText: () => state.lastShareCardText || buildDailyShareCard(),
  loadSandboxPreset: (id) => {
    const p = SANDBOX_PRESETS.find((x) => x.id === id) || SANDBOX_PRESETS[0];
    loadSandboxContraption(p);
  },
  loadGameLevel,
  loadDailyChallenge
};

// Boot
loadGameLevel(0);
refreshBootstrap();
requestAnimationFrame(tick);
