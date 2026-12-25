// FeedPulse — Main Browser Controller
import { GESTURE_TYPES } from "./shared/clips.mjs";
import {
  SAVE_KEY,
  createGameState,
  doubleTap,
  tapViewport,
  tapBookmark,
  swipeSkip,
  setFastForward,
  setGaze,
  tick,
  formatViews,
  getStreakMultiplier,
  buildShareCardText,
  reviveWithBoost
} from "./shared/engine.mjs";
import { FeedRenderer } from "./renderer.js";
import { FeedAudio } from "./audio.js";
import { GazeController } from "./gaze.js";

const els = {
  phoneFrame: document.getElementById("phone-frame"),
  canvas: document.getElementById("feed-canvas"),
  deskViews: document.getElementById("desk-views"),
  deskMult: document.getElementById("desk-mult"),
  deskStrikes: document.getElementById("desk-strikes"),
  deskBest: document.getElementById("desk-best"),
  deskDailyBest: document.getElementById("desk-daily-best"),
  mobileStats: document.getElementById("mobile-stats"),
  waveTrack: document.getElementById("wave-track"),
  wavePill: document.getElementById("wave-pill"),
  livePill: document.getElementById("live-pill"),
  liveViewers: document.getElementById("live-viewers"),
  actionCue: document.getElementById("action-cue"),
  waveToast: document.getElementById("wave-toast"),
  feedbackPop: document.getElementById("feedback-pop"),
  gazeToast: document.getElementById("gaze-toast"),
  btnGaze: document.getElementById("btn-gaze"),
  btnMute: document.getElementById("btn-mute"),
  btnModeEndless: document.getElementById("btn-mode-endless"),
  btnModeDaily: document.getElementById("btn-mode-daily"),
  rightEdgeZone: document.getElementById("right-edge-zone"),
  railLike: document.getElementById("rail-like"),
  railLikeCount: document.getElementById("rail-like-count"),
  railBookmark: document.getElementById("rail-bookmark"),
  railFf: document.getElementById("rail-ff"),
  railSkip: document.getElementById("rail-skip"),
  liveComments: document.getElementById("live-comments"),
  creatorHandle: document.getElementById("creator-handle"),
  copycatBadge: document.getElementById("copycat-badge"),
  trendTag: document.getElementById("trend-tag"),
  creatorCaption: document.getElementById("creator-caption"),
  creatorSound: document.getElementById("creator-sound"),
  progressFill: document.getElementById("progress-fill"),
  progressWatch: document.getElementById("progress-watch"),
  startOverlay: document.getElementById("start-overlay"),
  endOverlay: document.getElementById("end-overlay"),
  btnStartEndless: document.getElementById("btn-start-endless"),
  btnStartDaily: document.getElementById("btn-start-daily"),
  btnBoostRevive: document.getElementById("btn-boost-revive"),
  btnRetry: document.getElementById("btn-retry"),
  btnCopyShare: document.getElementById("btn-copy-share"),
  endKicker: document.getElementById("end-kicker"),
  endTitle: document.getElementById("end-title"),
  endViews: document.getElementById("end-views"),
  endStreak: document.getElementById("end-streak"),
  endWave: document.getElementById("end-wave"),
  sharePreview: document.getElementById("share-preview")
};

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : { bestViews: 100, dailyBest: 0, gazeMode: "POINTER" };
  } catch {
    return { bestViews: 100, dailyBest: 0, gazeMode: "POINTER" };
  }
}

function writeSave(data) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota
  }
}

const save = loadSave();
const audio = new FeedAudio();
let adPaused = false;

// Compliant AdBridge helper (uses window.AdBridge when portal-wrapped, graceful fallback in standalone web)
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
    return { shown: false, reason: "offline" };
  },
  async requestRewarded(tag) {
    try {
      if (window.AdBridge?.requestRewarded) {
        const res = await window.AdBridge.requestRewarded(tag);
        if (res?.rewarded) return { rewarded: true, source: "portal" };
        if (res?.reason === "offline" || res?.reason === "unavailable") {
          return { rewarded: true, source: "standalone-fallback" };
        }
        return { rewarded: false, source: "portal-declined" };
      }
    } catch {}
    return { rewarded: true, source: "standalone-fallback" };
  }
};

window.addEventListener("adbridge:pause", () => {
  adPaused = true;
  adBridge.gameplayStop();
});
window.addEventListener("adbridge:resume", () => {
  adPaused = false;
  if (state.phase === "playing") adBridge.gameplayStart();
});
const renderer = new FeedRenderer(els.canvas);
let gazeToastTimer = null;
let feedbackTimer = null;
let ffTickAcc = 0;

function showGazeToast(msg) {
  els.gazeToast.textContent = msg;
  els.gazeToast.classList.remove("hidden");
  clearTimeout(gazeToastTimer);
  gazeToastTimer = setTimeout(() => els.gazeToast.classList.add("hidden"), 2200);
}

const gazeCtrl = new GazeController({
  onStatus: (msg) => {
    els.btnGaze.textContent = `👁 GAZE: ${gazeCtrl.mode}`;
    showGazeToast(msg);
  }
});

// Initialize game state in title preview mode so background canvas is immediately alive!
let state = createGameState({ mode: "endless" });
state.phase = "title";
let lastRenderedClipUid = null;
let lastCommentCount = 0;

function updateRecordsUI() {
  els.deskBest.textContent = formatViews(save.bestViews || 100);
  els.deskDailyBest.textContent = save.dailyBest ? formatViews(save.dailyBest) : "—";
}

function startRun(mode) {
  audio.ensure();
  state = createGameState({ mode });
  lastRenderedClipUid = null;
  lastCommentCount = 0;
  els.startOverlay.classList.add("hidden");
  els.endOverlay.classList.add("hidden");
  els.btnModeEndless.classList.toggle("active", mode === "endless");
  els.btnModeDaily.classList.toggle("active", mode === "daily");
  syncClipHUD();
  adBridge.gameplayStart();
}

function showFeedback(text, isMiss) {
  els.feedbackPop.textContent = text;
  els.feedbackPop.classList.toggle("miss", Boolean(isMiss));
  els.feedbackPop.classList.remove("hidden");
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => els.feedbackPop.classList.add("hidden"), 560);
}

function handleOutcomeEvent(ev, tapNx = 0.5, tapNy = 0.5) {
  if (!ev) return;
  if (ev.type === "live_tap") {
    audio.playLiveTap(ev.taps);
    renderer.spawnHeartBurst(tapNx, tapNy, 4, "#ff3b5c");
    return;
  }
  if (ev.type === "hit") {
    showFeedback(`${ev.label} +${formatViews(ev.viewGain)}`, false);
    if (ev.gesture === GESTURE_TYPES.LIKE || ev.gesture === GESTURE_TYPES.LIVE_TAP) {
      audio.playHeartPop();
      renderer.spawnHeartBurst(tapNx, tapNy, 14, "#ff3b5c");
    } else if (ev.gesture === GESTURE_TYPES.BOOKMARK) {
      audio.playBookmarkChime();
      renderer.spawnConfetti(0.86, 0.62, 16);
    } else if (ev.gesture === GESTURE_TYPES.EYELOCK) {
      audio.playEyeLockComplete();
      renderer.spawnConfetti(0.5, 0.5, 20);
    } else if (ev.gesture === GESTURE_TYPES.SKIP) {
      audio.playSwipeWhoosh();
    } else if (ev.gesture === GESTURE_TYPES.FASTFORWARD) {
      audio.playWaveUp();
      renderer.spawnConfetti(0.5, 0.45, 16);
    }
    if (state.views > (save.bestViews || 0)) {
      save.bestViews = state.views;
      writeSave(save);
      updateRecordsUI();
    }
  } else if (ev.type === "miss") {
    audio.playStrike();
    showFeedback(ev.label, true);
  }
}

function syncClipHUD() {
  const clip = state.currentClip;
  if (!clip) return;

  // Top wave / LIVE badges
  if (clip.isLive) {
    els.livePill.classList.remove("hidden");
    els.liveViewers.textContent = clip.viewers || "14.2K";
    els.wavePill.classList.add("hidden");
  } else {
    els.livePill.classList.add("hidden");
    els.wavePill.classList.remove("hidden");
    els.wavePill.textContent = clip.waveBadge;
    els.wavePill.style.borderColor = clip.waveAccent;
    els.wavePill.style.color = clip.waveAccent;
  }

  // Action cue
  els.actionCue.textContent = clip.actionCue;
  els.actionCue.style.borderColor =
    clip.gesture === GESTURE_TYPES.SKIP ? "#ff3b5c" :
    clip.gesture === GESTURE_TYPES.EYELOCK || clip.gesture === GESTURE_TYPES.FASTFORWARD ? "#22e5ff" : "#c8ff2e";
  els.actionCue.style.color = els.actionCue.style.borderColor;

  // Highlight relevant right-rail button
  els.railLike.classList.toggle("highlight", clip.gesture === GESTURE_TYPES.LIKE || clip.gesture === GESTURE_TYPES.LIVE_TAP);
  els.railBookmark.classList.toggle("highlight", clip.gesture === GESTURE_TYPES.BOOKMARK);
  els.railFf.classList.toggle("highlight", clip.gesture === GESTURE_TYPES.FASTFORWARD);
  els.railSkip.classList.toggle("highlight", clip.gesture === GESTURE_TYPES.SKIP);

  // Creator info
  els.creatorHandle.textContent = clip.handle;
  els.trendTag.textContent = clip.trendTag;
  els.creatorCaption.textContent = clip.caption;
  els.creatorSound.textContent = clip.sound;
  els.railLikeCount.textContent = clip.isLive ? clip.viewers : `${(12 + ((clip.clipIndex * 17) % 85)).toFixed(1)}K`;

  if (clip.copycatLabel) {
    els.copycatBadge.textContent = clip.copycatLabel;
    els.copycatBadge.classList.toggle("parody", clip.wave >= 3);
    els.copycatBadge.classList.remove("hidden");
  } else {
    els.copycatBadge.classList.add("hidden");
  }

  // Desktop wave succession steps
  const steps = els.waveTrack.querySelectorAll(".wave-step");
  steps.forEach((el) => {
    const wv = Number(el.dataset.wave);
    el.classList.toggle("active", wv === Math.min(3, clip.wave));
  });
}

function updateLiveComments(clip) {
  const comments = clip.comments || [];
  if (!comments.length) {
    els.liveComments.innerHTML = "";
    return;
  }
  const p = clip.elapsedMs / Math.max(1, clip.durationMs);
  const count = Math.min(comments.length, Math.floor(p * (comments.length + 1)) + 1);
  if (count === lastCommentCount && clip.uid === lastRenderedClipUid) return;
  lastCommentCount = count;

  els.liveComments.innerHTML = "";
  for (let i = Math.max(0, count - 2); i < count; i++) {
    const c = comments[i];
    const div = document.createElement("div");
    div.className = "comment-line";
    const strong = document.createElement("strong");
    strong.textContent = `@${c.user}`;
    div.appendChild(strong);
    div.appendChild(document.createTextNode(c.text));
    els.liveComments.appendChild(div);
  }
}

function openEndScreen() {
  if (state.mode === "daily" && state.views > (save.dailyBest || 0)) {
    save.dailyBest = state.views;
    writeSave(save);
    updateRecordsUI();
  }
  els.endKicker.textContent = state.mode === "daily" ? state.dailyTag : "ENDLESS FYP RUN";
  els.endTitle.textContent =
    state.phase === "victory" ? "FYP SPRINT CLEARED!" : state.views >= 1_000_000 ? "WENT MEGA-VIRAL!" : "ALGO RESET";
  els.endViews.textContent = formatViews(state.views);
  els.endStreak.textContent = String(state.bestStreak);
  els.endWave.textContent = String(state.wave);
  els.sharePreview.textContent = buildShareCardText(state);
  adBridge.gameplayStop();
  const canRevive = state.phase === "gameover" && !state.boostUsed;
  els.btnBoostRevive.classList.toggle("hidden", !canRevive);
  els.endOverlay.classList.remove("hidden");
}

// ---- REAL TIKTOK GESTURE INPUTS ----
let lastTapTime = 0;
let pointerDownY = null;
let pointerDownX = null;
let holdingRightEdge = false;

function getNormCoords(clientX, clientY) {
  const rect = els.phoneFrame.getBoundingClientRect();
  return {
    nx: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
    ny: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
  };
}

els.phoneFrame.addEventListener("pointermove", (e) => {
  const { nx, ny } = getNormCoords(e.clientX, e.clientY);
  gazeCtrl.updatePointer(nx, ny);
});

els.phoneFrame.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button") || e.target.closest(".overlay-screen")) return;
  audio.ensure();
  const { nx, ny } = getNormCoords(e.clientX, e.clientY);
  gazeCtrl.updatePointer(nx, ny);
  pointerDownX = e.clientX;
  pointerDownY = e.clientY;

  // Press & hold right edge triggers 2x speed!
  if (nx >= 0.74 && state.phase === "playing") {
    holdingRightEdge = true;
    setFastForward(state, true);
  }

  if (state.phase === "playing" && !adPaused) {
    const now = performance.now();
    // Rapid taps for LIVE Heart Goal
    if (state.currentClip?.gesture === GESTURE_TYPES.LIVE_TAP) {
      const ev = tapViewport(state);
      handleOutcomeEvent(ev, nx, ny);
      return;
    }
    // Double-tap detection (< 340ms)
    if (now - lastTapTime < 340) {
      lastTapTime = 0;
      const ev = doubleTap(state);
      handleOutcomeEvent(ev, nx, ny);
    } else {
      lastTapTime = now;
    }
  }
});

window.addEventListener("pointerup", (e) => {
  if (holdingRightEdge) {
    holdingRightEdge = false;
    setFastForward(state, false);
  }
  if (pointerDownY !== null && state.phase === "playing") {
    const dy = pointerDownY - e.clientY;
    if (dy > 46) {
      // Swipe UP to skip!
      const ev = swipeSkip(state);
      handleOutcomeEvent(ev, 0.5, 0.5);
    }
  }
  pointerDownY = null;
  pointerDownX = null;
});

// Right-rail tactile buttons (same real feed actions)
els.railLike.addEventListener("click", () => {
  if (state.phase !== "playing") return;
  audio.ensure();
  const ev = state.currentClip?.gesture === GESTURE_TYPES.LIVE_TAP ? tapViewport(state) : doubleTap(state);
  handleOutcomeEvent(ev, 0.5, 0.5);
});

els.railBookmark.addEventListener("click", () => {
  if (state.phase !== "playing") return;
  audio.ensure();
  handleOutcomeEvent(tapBookmark(state), 0.85, 0.6);
});

els.railSkip.addEventListener("click", () => {
  if (state.phase !== "playing") return;
  audio.ensure();
  handleOutcomeEvent(swipeSkip(state), 0.5, 0.5);
});

els.railFf.addEventListener("pointerdown", () => {
  if (state.phase !== "playing") return;
  audio.ensure();
  setFastForward(state, true);
});
els.railFf.addEventListener("pointerup", () => setFastForward(state, false));
els.railFf.addEventListener("pointerleave", () => setFastForward(state, false));

// Keyboard shortcuts for desktop players
window.addEventListener("keydown", (e) => {
  if (state.phase !== "playing") return;
  if (e.key === "l" || e.key === "L") {
    handleOutcomeEvent(
      state.currentClip?.gesture === GESTURE_TYPES.LIVE_TAP ? tapViewport(state) : doubleTap(state),
      0.5,
      0.5
    );
  } else if (e.key === "b" || e.key === "B") {
    handleOutcomeEvent(tapBookmark(state), 0.85, 0.6);
  } else if (e.key === "ArrowDown" || e.key === " ") {
    e.preventDefault();
    handleOutcomeEvent(swipeSkip(state), 0.5, 0.5);
  } else if (e.key === "ArrowRight") {
    setFastForward(state, true);
  }
});

window.addEventListener("keyup", (e) => {
  if (e.key === "ArrowRight") setFastForward(state, false);
});

// Top-bar toggles & overlay buttons
els.btnGaze.addEventListener("click", async () => {
  const mode = await gazeCtrl.cycleMode();
  els.btnGaze.textContent = `👁 GAZE: ${mode}`;
  save.gazeMode = mode;
  writeSave(save);
});

els.btnMute.addEventListener("click", () => {
  audio.setMuted(!audio.muted);
  els.btnMute.textContent = audio.muted ? "🔇" : "🔊";
});

els.btnStartEndless.addEventListener("click", () => startRun("endless"));
els.btnStartDaily.addEventListener("click", () => startRun("daily"));
els.btnModeEndless.addEventListener("click", () => startRun("endless"));
els.btnModeDaily.addEventListener("click", () => startRun("daily"));
els.btnBoostRevive.addEventListener("click", async () => {
  if (state.phase !== "gameover" || state.boostUsed) return;
  els.btnBoostRevive.disabled = true;
  els.btnBoostRevive.textContent = "⏳ LOADING BOOST...";
  const res = await adBridge.requestRewarded("sponsored-boost");
  els.btnBoostRevive.disabled = false;
  els.btnBoostRevive.textContent = "⚡ SPONSORED BOOST REVIVE (+1 ❤️)";
  if (res.rewarded && reviveWithBoost(state)) {
    els.endOverlay.classList.add("hidden");
    lastRenderedClipUid = null;
    syncClipHUD();
    showFeedback("SPONSORED BOOST! +1 ❤️", false);
    audio.playWaveUp();
    adBridge.gameplayStart();
  }
});

els.btnRetry.addEventListener("click", async () => {
  await adBridge.requestMidroll();
  startRun(state.mode);
});

els.btnCopyShare.addEventListener("click", async () => {
  const text = buildShareCardText(state);
  try {
    await navigator.clipboard.writeText(text);
    els.btnCopyShare.textContent = "COPIED! ✅";
    setTimeout(() => (els.btnCopyShare.textContent = "COPY SHARE CARD"), 1500);
  } catch {
    els.btnCopyShare.textContent = "READY TO SHARE";
  }
});

// Main 60fps loop
let lastTs = performance.now();
function frame(ts) {
  const dtMs = Math.min(60, Math.max(0, ts - lastTs));
  lastTs = ts;

  const rect = els.phoneFrame.getBoundingClientRect();
  renderer.resize(rect.width, rect.height);

  const g = gazeCtrl.step(dtMs);
  setGaze(state, g.x, g.y);

  if (state.phase === "playing") {
    const prevWave = state.lastWaveAnnounced;
    const ev = tick(state, dtMs);
    if (ev) handleOutcomeEvent(ev, 0.5, 0.5);

    if (state.lastWaveAnnounced > prevWave) {
      audio.playWaveUp();
      els.waveToast.textContent = `${state.currentClip.waveBadge} ENTERING FEED!`;
      els.waveToast.classList.remove("hidden");
      setTimeout(() => els.waveToast.classList.add("hidden"), 2000);
    }

    if (state.currentClip?.fastForwardActive) {
      ffTickAcc += dtMs;
      if (ffTickAcc >= 140) {
        ffTickAcc = 0;
        audio.playFastForwardTick();
      }
    }

    if (state.phase === "gameover" || state.phase === "victory") {
      openEndScreen();
    }
  }

  const clip = state.currentClip;
  if (clip) {
    if (clip.uid !== lastRenderedClipUid) {
      lastRenderedClipUid = clip.uid;
      lastCommentCount = 0;
      syncClipHUD();
    }
    updateLiveComments(clip);

    const timePct = Math.min(100, (clip.elapsedMs / Math.max(1, clip.durationMs)) * 100);
    els.progressFill.style.width = `${timePct}%`;
    if (clip.gesture === GESTURE_TYPES.EYELOCK) {
      const watchPct = Math.min(100, (clip.watchMs / Math.max(1, clip.watchTargetMs)) * 100);
      els.progressWatch.style.width = `${watchPct}%`;
    } else if (clip.gesture === GESTURE_TYPES.FASTFORWARD) {
      const ffPct = Math.min(100, (clip.playProgressMs / Math.max(1, clip.progressNeededMs)) * 100);
      els.progressWatch.style.width = `${ffPct}%`;
    } else {
      els.progressWatch.style.width = "0%";
    }
  }

  // Stats HUD sync
  const heartsStr = "❤️".repeat(state.strikesLeft) + "🖤".repeat(Math.max(0, 3 - state.strikesLeft));
  const viewsStr = formatViews(state.views);
  els.deskViews.textContent = viewsStr;
  els.deskMult.textContent = `×${getStreakMultiplier(state.streak)} STREAK (${state.streak})`;
  els.deskStrikes.textContent = heartsStr;
  els.mobileStats.textContent = `${viewsStr} · ${heartsStr}`;

  renderer.render(state, gazeCtrl.mode, dtMs);
  requestAnimationFrame(frame);
}

updateRecordsUI();
syncClipHUD();
requestAnimationFrame(frame);
