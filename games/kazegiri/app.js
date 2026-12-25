/**
 * KazeGiri (Blade Slip) — Main App Controller, AdBridge Hooks & Persistence
 */
import {
  createInitialState,
  reviveRun,
  setStance,
  startRun,
  stepEngine,
  triggerParry
} from "./shared/engine.mjs";
import { getUtcDateKey } from "./shared/stages.mjs";
import { KazeRenderer } from "./renderer.js";
import { TiltTracker } from "./tilt-tracker.js";
import { KazeAudio } from "./audio.js";

const STORAGE_KEY = "kazegiri:records:v1";

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { bestScore: 0, bestStreak: 0, dailyScores: {} };
}

function saveRecords(rec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

// Compliant AdBridge helper (portal-ready with graceful standalone web fallback)
const adBridge = {
  gameplayStart() {
    try { window.AdBridge?.gameplayStart?.(); } catch {}
  },
  gameplayStop() {
    try { window.AdBridge?.gameplayStop?.(); } catch {}
  },
  async requestMidroll() {
    try {
      if (window.AdBridge?.requestMidroll) {
        return await window.AdBridge.requestMidroll();
      }
    } catch {}
    return { shown: false };
  },
  async requestRewarded(tag) {
    try {
      if (window.AdBridge?.requestRewarded) {
        const res = await window.AdBridge.requestRewarded(tag);
        return Boolean(res?.rewarded ?? res === true);
      }
    } catch {}
    // Standalone web fallback grants the revive cleanly after brief pause
    return true;
  }
};

const state = createInitialState();
const records = loadRecords();
const audio = new KazeAudio();

const canvas = document.getElementById("duel-canvas");
const renderer = new KazeRenderer(canvas);

const els = {
  deskScore: document.getElementById("desk-score"),
  deskHonor: document.getElementById("desk-honor"),
  deskCombo: document.getElementById("desk-combo"),
  deskBest: document.getElementById("desk-best"),
  deskStreak: document.getElementById("desk-streak"),
  deskDaily: document.getElementById("desk-daily"),
  ctrlStatus: document.getElementById("ctrl-status"),
  hudHonor: document.getElementById("hud-honor"),
  hudScore: document.getElementById("hud-score"),
  hudStage: document.getElementById("hud-stage"),
  hudEnemy: document.getElementById("hud-enemy"),
  hudCut: document.getElementById("hud-cut"),
  btnTiltCycle: document.getElementById("btn-tilt-cycle"),
  btnMute: document.getElementById("btn-mute"),
  btnRecenter: document.getElementById("btn-recenter"),
  btnModeEndless: document.getElementById("btn-mode-endless"),
  btnModeDaily: document.getElementById("btn-mode-daily"),
  overlayTitle: document.getElementById("overlay-title"),
  overlayGameOver: document.getElementById("overlay-gameover"),
  btnStartEndless: document.getElementById("btn-start-endless"),
  btnStartDaily: document.getElementById("btn-start-daily"),
  btnEnableCam: document.getElementById("btn-enable-cam"),
  btnRevive: document.getElementById("btn-revive"),
  btnReplay: document.getElementById("btn-replay"),
  goSummary: document.getElementById("go-summary"),
  goScore: document.getElementById("go-score"),
  goCombo: document.getElementById("go-combo"),
  goBest: document.getElementById("go-best"),
  toast: document.getElementById("toast"),
  cutList: document.getElementById("cut-list"),
  arenaWrap: document.getElementById("arena-wrap")
};

let toastTimer = null;
function showToast(msg) {
  if (!els.toast) return;
  els.toast.textContent = msg;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2400);
}

const tiltTracker = new TiltTracker({
  onStance(stance) {
    if (state.phase === "APPROACH" || state.phase === "TELEGRAPH") {
      setStance(state, stance);
      syncStanceButtons();
    }
  },
  onStatus(msg) {
    if (els.ctrlStatus) els.ctrlStatus.textContent = msg;
    showToast(msg);
    syncControlUI();
  }
});

function syncControlUI() {
  const mode = tiltTracker.mode;
  document.querySelectorAll(".ctrl-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ctrl === mode);
  });
  if (els.btnTiltCycle) {
    const label = mode === "CAM" ? "TILT: CAM" : mode === "GYRO" ? "TILT: GYRO" : "TILT: KEYS";
    els.btnTiltCycle.textContent = label;
  }
}

function syncStanceButtons() {
  document.querySelectorAll(".stance-btn[data-stance]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.stance === state.stance);
  });
  const parryPad = document.getElementById("pad-parry");
  if (parryPad) parryPad.classList.toggle("active", state.parryPulseMs > 0);
}

function syncHUD() {
  const hearts = "❤️".repeat(state.honor) + "🖤".repeat(Math.max(0, 3 - state.honor));
  if (els.deskScore) els.deskScore.textContent = String(state.score);
  if (els.hudScore) els.hudScore.textContent = String(state.score);
  if (els.deskHonor) els.deskHonor.textContent = hearts;
  if (els.hudHonor) els.hudHonor.textContent = hearts;
  if (els.deskCombo) els.deskCombo.textContent = `×${Math.max(1, state.combo)} COMBO`;

  const todayKey = getUtcDateKey();
  if (els.deskBest) els.deskBest.textContent = String(records.bestScore);
  if (els.deskStreak) els.deskStreak.textContent = String(records.bestStreak);
  if (els.deskDaily) els.deskDaily.textContent = records.dailyScores[todayKey] ? String(records.dailyScores[todayKey]) : "—";

  if (state.encounter) {
    if (els.hudStage) els.hudStage.textContent = `STAGE ${state.stageNumber}`;
    if (els.hudEnemy) els.hudEnemy.textContent = state.encounter.name;
    if (els.hudCut) els.hudCut.textContent = state.encounter.cutName;

    if (els.cutList) {
      const currentIdx = Math.min(6, state.stageNumber);
      els.cutList.querySelectorAll("li").forEach((li) => {
        const s = Number(li.dataset.stage);
        li.classList.toggle("active", s === currentIdx);
        li.classList.toggle("cleared", s < state.stageNumber);
      });
    }
  }
}

function persistScores() {
  if (state.score > records.bestScore) records.bestScore = state.score;
  if (state.maxCombo > records.bestStreak) records.bestStreak = state.maxCombo;
  if (state.mode === "daily") {
    const key = getUtcDateKey();
    if (!records.dailyScores[key] || state.score > records.dailyScores[key]) {
      records.dailyScores[key] = state.score;
    }
  }
  saveRecords(records);
}

function beginRun(mode) {
  audio.unlock();
  audio.playUnsheathe();
  startRun(state, { mode });
  els.overlayTitle.classList.add("hidden");
  els.overlayGameOver.classList.add("hidden");
  els.btnModeEndless?.classList.toggle("active", mode === "endless");
  els.btnModeDaily?.classList.toggle("active", mode === "daily");
  adBridge.gameplayStart();
  syncHUD();
  syncStanceButtons();
}

function showGameOver() {
  persistScores();
  adBridge.gameplayStop();
  els.goSummary.textContent = `Reached Stage ${state.stageNumber} · ${state.cutsCount} Counter-Cuts (${state.perfectCuts} Perfect)`;
  els.goScore.textContent = String(state.score);
  els.goCombo.textContent = String(state.maxCombo);
  els.goBest.textContent = String(records.bestScore);
  els.btnRevive.style.display = state.revivedThisRun ? "none" : "block";
  els.overlayGameOver.classList.remove("hidden");
  syncHUD();
}

// Button bindings
els.btnStartEndless?.addEventListener("click", () => beginRun("endless"));
els.btnStartDaily?.addEventListener("click", () => beginRun("daily"));
els.btnModeEndless?.addEventListener("click", () => beginRun("endless"));
els.btnModeDaily?.addEventListener("click", () => beginRun("daily"));

els.btnEnableCam?.addEventListener("click", async () => {
  await tiltTracker.setMode("CAM");
  beginRun("endless");
});

els.btnReplay?.addEventListener("click", async () => {
  await adBridge.requestMidroll();
  beginRun(state.mode);
});

els.btnRevive?.addEventListener("click", async () => {
  const rewarded = await adBridge.requestRewarded("honor_revive");
  if (rewarded && reviveRun(state)) {
    els.overlayGameOver.classList.add("hidden");
    audio.playUnsheathe();
    adBridge.gameplayStart();
    showToast("Honor Restored! Back into the duel!");
    syncHUD();
  }
});

els.btnMute?.addEventListener("click", () => {
  const muted = audio.toggleMute();
  els.btnMute.textContent = muted ? "🔇" : "🔊";
});

els.btnRecenter?.addEventListener("click", () => tiltTracker.recenter());

document.querySelectorAll(".ctrl-pill").forEach((btn) => {
  btn.addEventListener("click", () => tiltTracker.setMode(btn.dataset.ctrl));
});

els.btnTiltCycle?.addEventListener("click", async () => {
  const order = ["TOUCH", "CAM", "GYRO"];
  const next = order[(order.indexOf(tiltTracker.mode) + 1) % order.length];
  await tiltTracker.setMode(next);
});

// Keyboard controls
const heldKeys = new Set();
function applyKeyboardStance() {
  if (heldKeys.has("ArrowDown") || heldKeys.has("KeyS")) {
    setStance(state, "duck");
  } else if (heldKeys.has("ArrowLeft") || heldKeys.has("KeyA")) {
    setStance(state, "left");
  } else if (heldKeys.has("ArrowRight") || heldKeys.has("KeyD")) {
    setStance(state, "right");
  } else {
    setStance(state, "center");
  }
  syncStanceButtons();
}

window.addEventListener("keydown", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "KeyA", "KeyD", "KeyS", "Space"].includes(e.code)) {
    e.preventDefault();
  }
  if (state.phase === "TITLE" && e.code === "Space") {
    beginRun("endless");
    return;
  }
  if (e.code === "Space") {
    setStance(state, "center");
    triggerParry(state);
    audio.playUnsheathe();
    syncStanceButtons();
    return;
  }
  heldKeys.add(e.code);
  applyKeyboardStance();
});

window.addEventListener("keyup", (e) => {
  heldKeys.delete(e.code);
  applyKeyboardStance();
});

// Tactile Stance Pads (Hold to lean/duck, release to return to center; Tap Parry for Bullet-Split)
document.querySelectorAll(".stance-btn[data-stance]").forEach((btn) => {
  const stance = btn.dataset.stance;
  const press = (e) => {
    e.preventDefault();
    audio.unlock();
    setStance(state, stance);
    syncStanceButtons();
  };
  const release = (e) => {
    e.preventDefault();
    if (state.stance === stance) {
      setStance(state, "center");
      syncStanceButtons();
    }
  };
  btn.addEventListener("pointerdown", press);
  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointerleave", release);
  btn.addEventListener("pointercancel", release);
});

document.getElementById("pad-parry")?.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  audio.unlock();
  setStance(state, "center");
  triggerParry(state);
  audio.playUnsheathe();
  syncStanceButtons();
});

// Swipe gestures directly on the arena canvas
let touchStart = null;
els.arenaWrap?.addEventListener("pointerdown", (e) => {
  if (state.phase !== "TELEGRAPH" && state.phase !== "APPROACH") return;
  touchStart = { x: e.clientX, y: e.clientY, t: performance.now() };
});
els.arenaWrap?.addEventListener("pointermove", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x;
  const dy = e.clientY - touchStart.y;
  if (dy > 28) {
    setStance(state, "duck");
  } else if (dx < -24) {
    setStance(state, "left");
  } else if (dx > 24) {
    setStance(state, "right");
  }
  syncStanceButtons();
});
els.arenaWrap?.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = Math.abs(e.clientX - touchStart.x);
  const dy = Math.abs(e.clientY - touchStart.y);
  if (dx < 16 && dy < 16 && performance.now() - touchStart.t < 240) {
    // Quick tap on arena triggers Blade Parry!
    setStance(state, "center");
    triggerParry(state);
    audio.playUnsheathe();
  } else {
    setStance(state, "center");
  }
  touchStart = null;
  syncStanceButtons();
});

// Main animation loop
let lastTs = performance.now();
let lastSeenEvent = null;

function frame(ts) {
  const dtMs = Math.min(60, Math.max(0, ts - lastTs));
  lastTs = ts;

  const prevPhase = state.phase;
  stepEngine(state, dtMs);

  if (state.lastEvent && state.lastEvent !== lastSeenEvent) {
    lastSeenEvent = state.lastEvent;
    const ev = state.lastEvent;
    if (ev.type === "SHOT_TELEGRAPH") {
      audio.playTelegraph(ev.isFeint, ev.requiresParry);
    } else if (ev.type === "BEAT_SLIPPED") {
      audio.playSlip();
    } else if (ev.type === "COUNTER_CUT") {
      audio.playCounterCut(ev.slashStyle === "bullet-split", ev.grade === "PERFECT");
      persistScores();
      syncHUD();
    } else if (ev.type === "PLAYER_HIT") {
      audio.playHit();
      syncHUD();
    } else if (ev.type === "STAGE_ENTER") {
      syncHUD();
    }
  }

  if (prevPhase !== "GAME_OVER" && state.phase === "GAME_OVER") {
    showGameOver();
  }

  renderer.render(state, tiltTracker, dtMs / 1000);
  syncStanceButtons();
  requestAnimationFrame(frame);
}

syncHUD();
syncControlUI();
requestAnimationFrame(frame);
