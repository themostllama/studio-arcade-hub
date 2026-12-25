/**
 * Groove Ninja — app controller, selfie-face camera, local recorder, rhythm sync
 */
import {
  createInitialState,
  reviveRun,
  setStance,
  startRun,
  stepEngine,
  triggerSlash,
  setLaserAim,
  setLaserEnabled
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
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(rec)); } catch {}
}

const adBridge = {
  gameplayStart() { try { window.AdBridge?.gameplayStart?.(); } catch {} },
  gameplayStop() { try { window.AdBridge?.gameplayStop?.(); } catch {} },
  async requestMidroll() {
    try {
      if (window.AdBridge?.requestMidroll) return await window.AdBridge.requestMidroll();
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
    return true;
  }
};

const state = createInitialState();
window.__GROOVE_STATE__ = state;
const records = loadRecords();
const audio = new KazeAudio();
const canvas = document.getElementById("duel-canvas");
const renderer = new KazeRenderer(canvas);
window.__renderer = renderer;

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
  btnSelfie: document.getElementById("btn-selfie"),
  btnRec: document.getElementById("btn-rec"),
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
    if (state.phase === "APPROACH" || state.phase === "VOLLEY" || state.phase === "GAP" || state.phase === "STRIKE_WINDOW") {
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
    els.btnTiltCycle.textContent = mode === "CAM" ? "TILT: CAM" : mode === "GYRO" ? "TILT: GYRO" : "TILT: KEYS";
  }
}

function syncStanceButtons() {
  document.querySelectorAll(".stance-btn[data-stance]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.stance === state.stance);
  });
  const slashPad = document.getElementById("pad-parry");
  if (slashPad) slashPad.classList.toggle("active", state.phase === "STRIKE_WINDOW" || state.parryPulseMs > 0);
}

function syncHUD() {
  const hearts = "❤️".repeat(state.honor) + "🖤".repeat(Math.max(0, 3 - state.honor));
  if (els.deskScore) els.deskScore.textContent = String(state.score);
  if (els.hudScore) els.hudScore.textContent = String(state.score);
  if (els.deskHonor) els.deskHonor.textContent = hearts;
  if (els.hudHonor) els.hudHonor.textContent = hearts;
  if (els.deskCombo) els.deskCombo.textContent = "×" + Math.max(1, state.combo) + " COMBO";
  const todayKey = getUtcDateKey();
  if (els.deskBest) els.deskBest.textContent = String(records.bestScore);
  if (els.deskStreak) els.deskStreak.textContent = String(records.bestStreak);
  if (els.deskDaily) els.deskDaily.textContent = records.dailyScores[todayKey] ? String(records.dailyScores[todayKey]) : "—";

  if (state.encounter) {
    const alive = (state.opponents || []).filter((o) => o.alive).length;
    if (els.hudStage) els.hudStage.textContent = "WAVE " + state.stageNumber;
    if (els.hudEnemy) els.hudEnemy.textContent = state.encounter.name + " · " + alive + " standing";
    const cut = state.lastCut && state.phase === "CUT_FLASH" ? state.lastCut.cutName : (state.shot ? state.shot.label : state.encounter.cutName);
    if (els.hudCut) els.hudCut.textContent = cut || "SLASH";
    if (els.cutList) {
      const currentIdx = Math.min(6, state.stageNumber);
      els.cutList.querySelectorAll("li").forEach((li) => {
        const s = Number(li.dataset.stage);
        li.classList.toggle("active", s === currentIdx);
        li.classList.toggle("cleared", s < state.stageNumber);
      });
    }
  }
  audio.setWave(Math.max(1, state.stageNumber || 1));
  state.beatMs = audio.beatMs();
}

function persistScores() {
  if (state.score > records.bestScore) records.bestScore = state.score;
  if (state.maxCombo > records.bestStreak) records.bestStreak = state.maxCombo;
  if (state.mode === "daily") {
    const key = getUtcDateKey();
    if (!records.dailyScores[key] || state.score > records.dailyScores[key]) records.dailyScores[key] = state.score;
  }
  saveRecords(records);
}

function beginRun(mode) {
  audio.unlock();
  audio.startMusic();
  audio.playUnsheathe();
  startRun(state, { mode });
  state.beatMs = audio.beatMs();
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
  els.goSummary.textContent = "Reached Wave " + state.stageNumber + " · " + state.cutsCount + " Cuts (" + state.perfectCuts + " Perfect)";
  els.goScore.textContent = String(state.score);
  els.goCombo.textContent = String(state.maxCombo);
  els.goBest.textContent = String(records.bestScore);
  els.btnRevive.style.display = state.revivedThisRun ? "none" : "block";
  els.overlayGameOver.classList.remove("hidden");
  syncHUD();
}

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
    showToast("Honor restored!");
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

// Selfie face camera
let selfieOn = false;
let selfieStream = null;
let selfieVideo = null;
let selfieOwned = false;

async function ensureVideoFromStream(stream) {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.autoplay = true;
  v.srcObject = stream;
  try { await v.play(); } catch {}
  return v;
}

async function toggleSelfie() {
  if (selfieOn) {
    selfieOn = false;
    renderer.setSelfieVideo(null);
    if (selfieOwned && selfieStream) {
      for (const t of selfieStream.getTracks()) t.stop();
    }
    selfieStream = null;
    selfieVideo = null;
    selfieOwned = false;
    els.btnSelfie?.classList.remove("selfie-on");
    showToast("Selfie off");
    return;
  }
  try {
    if (tiltTracker.stream && tiltTracker.videoEl) {
      selfieStream = tiltTracker.stream;
      selfieVideo = tiltTracker.videoEl;
      selfieOwned = false;
    } else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast("Camera unavailable — ink face stays on");
        return;
      }
      selfieStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false
      });
      selfieVideo = await ensureVideoFromStream(selfieStream);
      selfieOwned = true;
    }
    selfieOn = true;
    renderer.setSelfieVideo(selfieVideo);
    els.btnSelfie?.classList.add("selfie-on");
    showToast("Selfie locked to the samurai face");
  } catch {
    selfieOn = false;
    renderer.setSelfieVideo(null);
    showToast("Camera unavailable — ink face stays on");
  }
}
els.btnSelfie?.addEventListener("click", () => { toggleSelfie(); });

// Recorder
let recorder = null;
let recChunks = [];
let recStarted = 0;
let recTimer = null;
let recMime = "video/webm";

function pickMime() {
  const types = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of types) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch {}
  }
  return "";
}

function formatRec(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m + ":" + String(s % 60).padStart(2, "0");
}

async function stopRecording() {
  if (!recorder) return;
  const rec = recorder;
  recorder = null;
  clearInterval(recTimer);
  els.btnRec?.classList.remove("recording");
  if (els.btnRec) els.btnRec.textContent = "🔴 REC";
  await new Promise((resolve) => {
    rec.onstop = resolve;
    try { rec.stop(); } catch { resolve(); }
  });
  const blob = new Blob(recChunks, { type: recMime || "video/webm" });
  recChunks = [];
  if (!blob.size) {
    showToast("Nothing recorded");
    return;
  }
  const ext = (recMime || "").includes("mp4") ? "mp4" : "webm";
  const filename = "groove-ninja-clip." + ext;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  try {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Groove Ninja" });
    }
  } catch {}
  showToast("Clip saved on this device");
}

async function startRecording() {
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    showToast("Recording unavailable in this browser");
    return;
  }
  try {
    audio.unlock();
    audio.startMusic();
    const stream = canvas.captureStream(30);
    const audioStream = audio.getRecordStream();
    if (audioStream) {
      for (const track of audioStream.getAudioTracks()) stream.addTrack(track);
    }
    recMime = pickMime();
    recorder = recMime ? new MediaRecorder(stream, { mimeType: recMime }) : new MediaRecorder(stream);
    recMime = recorder.mimeType || recMime || "video/webm";
    recChunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
    recorder.start(250);
    recStarted = performance.now();
    els.btnRec?.classList.add("recording");
    if (els.btnRec) els.btnRec.textContent = "REC 0:00";
    recTimer = setInterval(() => {
      if (els.btnRec) els.btnRec.textContent = "REC " + formatRec(performance.now() - recStarted);
    }, 250);
  } catch {
    recorder = null;
    showToast("Recording unavailable in this browser");
  }
}

els.btnRec?.addEventListener("click", () => {
  if (recorder) stopRecording();
  else startRecording();
});

function doSlash() {
  audio.unlock();
  triggerSlash(state);
  audio.playUnsheathe();
  syncStanceButtons();
}

const heldKeys = new Set();
function applyKeyboardStance() {
  if (heldKeys.has("ArrowDown") || heldKeys.has("KeyS")) setStance(state, "duck");
  else if (heldKeys.has("ArrowLeft") || heldKeys.has("KeyA")) setStance(state, "left");
  else if (heldKeys.has("ArrowRight") || heldKeys.has("KeyD")) setStance(state, "right");
  else setStance(state, "center");
  syncStanceButtons();
}

window.addEventListener("keydown", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "KeyA", "KeyD", "KeyS", "Space"].includes(e.code)) e.preventDefault();
  if (state.phase === "TITLE" && e.code === "Space") {
    beginRun("endless");
    return;
  }
  if (e.code === "Space") {
    doSlash();
    return;
  }
  heldKeys.add(e.code);
  applyKeyboardStance();
});
window.addEventListener("keyup", (e) => {
  heldKeys.delete(e.code);
  applyKeyboardStance();
});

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
  doSlash();
});

let touchStart = null;
els.arenaWrap?.addEventListener("pointerdown", (e) => {
  if (e.target.closest && e.target.closest("button")) return;
  touchStart = { x: e.clientX, y: e.clientY, t: performance.now() };
});
els.arenaWrap?.addEventListener("pointermove", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x;
  const dy = e.clientY - touchStart.y;
  if (dy > 28) setStance(state, "duck");
  else if (dx < -24) setStance(state, "left");
  else if (dx > 24) setStance(state, "right");
  syncStanceButtons();
});
els.arenaWrap?.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = Math.abs(e.clientX - touchStart.x);
  const dy = Math.abs(e.clientY - touchStart.y);
  if (dx < 16 && dy < 16 && performance.now() - touchStart.t < 280) doSlash();
  else setStance(state, "center");
  touchStart = null;
  syncStanceButtons();
});

let lastTs = performance.now();
let lastSeenEvent = null;

function frame(ts) {
  const dtMs = Math.min(60, Math.max(0, ts - lastTs));
  lastTs = ts;
  if (state.phase !== "TITLE") state.beatMs = audio.beatMs();

  const prevPhase = state.phase;
  stepEngine(state, dtMs);

  if (state.lastEvent && state.lastEvent !== lastSeenEvent) {
    lastSeenEvent = state.lastEvent;
    const ev = state.lastEvent;
    if (ev.type === "SHOT_TELEGRAPH") audio.playTelegraph(ev.isFeint, ev.requiresParry);
    else if (ev.type === "DODGE_SUCCESS" || ev.type === "STRIKE_WINDOW") audio.playSlip();
    else if (ev.type === "COUNTER_CUT") {
      audio.playCounterCut(ev.slashStyle === "bullet-split", ev.grade === "PERFECT");
      persistScores();
      syncHUD();
    } else if (ev.type === "PLAYER_HIT") {
      audio.playHit();
      syncHUD();
    } else if (ev.type === "STAGE_ENTER" || ev.type === "STRIKE_MISSED" || ev.type === "WAVE_CLEAR") {
      syncHUD();
    }
  }

  if (prevPhase !== "GAME_OVER" && state.phase === "GAME_OVER") showGameOver();

  renderer.setBeatPulse(audio.getBeatPulse());
  renderer.setFaceCenter(tiltTracker.faceX ?? 0.5, tiltTracker.faceY ?? 0.45);
  if (audio.ctx && audio.musicOn) {
    const beatSec = audio.beatMs() / 1000;
    const elapsed = audio.ctx.currentTime - (audio.lastBeatAt || 0);
    renderer.setBeatIndex(Math.floor(Math.max(0, elapsed) / Math.max(0.001, beatSec)) % 4);
  }
  state.bpm = audio.bpm;
  if (selfieOn && selfieVideo) renderer.setSelfieVideo(selfieVideo);
  if (state.laserEnabled && (tiltTracker.mode === "CAM" || tiltTracker.mode === "GYRO") && state.opponents?.length) {
    const living = state.opponents.filter((o) => o.alive);
    if (living.length) {
      const nx = 0.5 + (tiltTracker.tiltNormX || 0) * 0.42;
      let best = living[0];
      let bestD = 99;
      const count = state.opponents.length;
      for (const opp of living) {
        const slotN = count <= 1 ? 0.5 : (0.5 - Math.min(0.78, 0.22 * count) / 2) + (Math.min(0.78, 0.22 * count) * opp.slot) / (count - 1);
        const d = Math.abs(slotN - nx);
        if (d < bestD) { bestD = d; best = opp; }
      }
      setLaserAim(state, best.id);
    }
  }
  if ((tiltTracker.mode === "CAM" || selfieOn) && !laserUserOff && !state.laserEnabled) {
    setLaserEnabled(state, true);
    document.getElementById("btn-laser")?.classList.add("selfie-on");
  }
  renderer.render(state, tiltTracker, dtMs / 1000);
  syncStanceButtons();
  requestAnimationFrame(frame);
}

syncHUD();
syncControlUI();
requestAnimationFrame(frame);

document.querySelectorAll(".dj-track[data-track]").forEach((btn) => {
  btn.addEventListener("click", () => {
    audio.unlock();
    audio.setTrack(btn.dataset.track);
    audio.startMusic();
    document.querySelectorAll(".dj-track[data-track]").forEach((b) => b.classList.toggle("active", b === btn));
    const slider = document.getElementById("bpm-slider");
    const readout = document.getElementById("bpm-readout");
    if (slider) slider.value = String(audio.bpm);
    if (readout) readout.textContent = String(audio.bpm);
    state.beatMs = audio.beatMs();
  });
});

document.getElementById("btn-load-track")?.addEventListener("click", () => {
  document.getElementById("track-file")?.click();
});

document.getElementById("track-file")?.addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  audio.unlock();
  audio.startMusic();
  const res = await audio.loadCustomTrack(file);
  if (!res.ok) {
    showToast("Could not load that audio file");
    return;
  }
  document.querySelectorAll(".dj-track[data-track]").forEach((b) => b.classList.remove("active"));
  document.getElementById("btn-load-track")?.classList.add("active");
  showToast("Loaded " + res.name);
});

document.getElementById("bpm-slider")?.addEventListener("input", (e) => {
  const bpm = audio.setBpm(e.target.value);
  const readout = document.getElementById("bpm-readout");
  if (readout) readout.textContent = String(bpm);
  state.beatMs = audio.beatMs();
});

document.getElementById("btn-sensitivity")?.addEventListener("click", (e) => {
  const next = tiltTracker.sensitivity === "HIGH" ? "MED" : "HIGH";
  tiltTracker.setSensitivity(next);
  e.currentTarget.textContent = "SENSITIVITY: " + next;
});

let laserUserOff = false;
function syncLaserDefault() {
  const auto = tiltTracker.mode === "CAM" || selfieOn;
  const on = !laserUserOff && (auto || document.getElementById("btn-laser")?.classList.contains("laser-forced"));
  setLaserEnabled(state, on || document.getElementById("btn-laser")?.dataset.on === "1");
  const btn = document.getElementById("btn-laser");
  if (btn) btn.classList.toggle("selfie-on", Boolean(state.laserEnabled));
}

document.getElementById("btn-laser")?.addEventListener("click", () => {
  const next = !state.laserEnabled;
  laserUserOff = !next;
  const btn = document.getElementById("btn-laser");
  if (btn) btn.dataset.on = next ? "1" : "0";
  setLaserEnabled(state, next);
  btn?.classList.toggle("selfie-on", next);
  showToast(next ? "Laser Eyes on — stare at a gunman" : "Laser Eyes off");
});

function aimLaserFromPointer(clientX) {
  if (!state.laserEnabled || !state.opponents || !state.opponents.length) return;
  const rect = canvas.getBoundingClientRect();
  const nx = (clientX - rect.left) / Math.max(1, rect.width);
  let best = null;
  let bestD = 99;
  const count = state.opponents.length;
  for (const opp of state.opponents) {
    if (!opp.alive) continue;
    const slotN = count <= 1 ? 0.5 : (0.5 - Math.min(0.78, 0.22 * count) / 2) + (Math.min(0.78, 0.22 * count) * opp.slot) / (count - 1);
    const d = Math.abs(slotN - nx);
    if (d < bestD) { bestD = d; best = opp; }
  }
  setLaserAim(state, best && bestD < 0.22 ? best.id : null);
}

els.arenaWrap?.addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse" || e.buttons) aimLaserFromPointer(e.clientX);
});
els.arenaWrap?.addEventListener("pointerdown", (e) => {
  aimLaserFromPointer(e.clientX);
});
