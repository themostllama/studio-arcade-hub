/**
 * SkyVault 3D — Browser Entrypoint, Procedural Web Audio, Touch Controls & ForgeKit API Sync
 */
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  PHYSICS,
  CAMPAIGN_COURSES,
  generateDailyCourse,
  generateProceduralCourse,
  getUtcDateString,
  createGameState,
  stepGameState,
  buildSkyVaultShareCard
} from "./game-logic.mjs";
import { createRenderer3D } from "./renderer3d.mjs";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const renderer = createRenderer3D();

// DOM references
const courseNameEl = document.getElementById("courseName");
const hudShardsEl = document.getElementById("hudShards");
const hudTimeEl = document.getElementById("hudTime");
const hudAltEl = document.getElementById("hudAlt");
const hudStreakEl = document.getElementById("hudStreak");
const pillParEl = document.getElementById("pillPar");
const pillDashEl = document.getElementById("pillDash");
const pillJumpEl = document.getElementById("pillJump");
const islandSelectEl = document.getElementById("islandSelect");
const resetBtn = document.getElementById("resetBtn");
const muteBtn = document.getElementById("muteBtn");
const shareBtn = document.getElementById("shareBtn");
const winBanner = document.getElementById("winBanner");
const winEyebrow = document.getElementById("winEyebrow");
const winTitle = document.getElementById("winTitle");
const winStars = document.getElementById("winStars");
const winTime = document.getElementById("winTime");
const winPar = document.getElementById("winPar");
const winScore = document.getElementById("winScore");
const sharePreview = document.getElementById("sharePreview");
const copyShareCardBtn = document.getElementById("copyShareCardBtn");
const nextCourseBtn = document.getElementById("nextCourseBtn");
const replayCourseBtn = document.getElementById("replayCourseBtn");
const toastEl = document.getElementById("toast");
const modeTabs = Array.from(document.querySelectorAll(".sv-tab"));

// Procedural Audio Engine (ForgeKit + custom 3D platformer synths)
const fkAudio = createAudioEngine({ storageKey: "skyvault3d_muted", masterGain: 0.55 });
fkAudio.attachAutoUnlock();
let customCtx = null;

function getSfxContext() {
  if (fkAudio.isMuted()) return null;
  if (!customCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) customCtx = new AudioCtx();
  }
  if (customCtx && customCtx.state === "suspended") {
    customCtx.resume().catch(() => {});
  }
  return customCtx;
}

function playTone(type, f1, f2, dur, gainPeak = 0.14) {
  const c = getSfxContext();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f1, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, f2), now + dur);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

function playSfx(ev) {
  if (fkAudio.isMuted()) return;
  if (ev.type === "jump") {
    playTone("triangle", 280, 520, 0.11, 0.13);
  } else if (ev.type === "doubleJump") {
    playTone("sine", 460, 880, 0.14, 0.14);
    fkAudio.play("synth-chime", 2);
  } else if (ev.type === "dash") {
    playTone("sawtooth", 620, 210, 0.13, 0.09);
  } else if (ev.type === "spring") {
    playTone("sine", 240, 960, 0.24, 0.17);
  } else if (ev.type === "shard") {
    const idx = Math.min(7, (ev.count || 1) - 1);
    fkAudio.play("pentatonic-marimba", idx);
  } else if (ev.type === "hazard" || ev.type === "fall") {
    fkAudio.play("alarm-buzz");
  } else if (ev.type === "portal") {
    fkAudio.play("synth-chime", 0);
    setTimeout(() => fkAudio.play("synth-chime", 1), 90);
    setTimeout(() => fkAudio.play("synth-chime", 3), 190);
  }
}

function updateMuteUi() {
  muteBtn.textContent = fkAudio.isMuted() ? "SFX Off" : "SFX On";
}
updateMuteUi();

// Persistent ForgeKit Server Revision + Streak State
let serverRevision = 0;
let dailyStreak = 0;
let currentMode = "campaign"; // campaign | daily | endless
let currentCampaignIndex = 0;
let endlessStage = 1;
let endlessTotalScore = 0;
let state = createGameState(CAMPAIGN_COURSES[0], "campaign");

async function syncBootstrap() {
  try {
    const today = getUtcDateString();
    const res = await fetch(`./api/bootstrap?date=${today}`);
    if (!res.ok) return;
    const data = await res.json();
    serverRevision = Number(data.revision || 0);
    dailyStreak = Number(data.streak?.currentStreak ?? data.streak ?? 0);
    hudStreakEl.textContent = `${dailyStreak}d`;
  } catch {
    // Static/offline mode fallback
  }
}

async function persistVictory(st) {
  try {
    if (st.mode === "campaign") {
      const res = await fetch("./api/progress/level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: serverRevision,
          levelId: st.course.id,
          score: st.score,
          timeMs: Math.round(st.time * 1000),
          stars: st.stars
        })
      });
      if (res.ok) {
        const out = await res.json();
        serverRevision = Number(out.revision ?? serverRevision + 1);
      }
    } else if (st.mode === "daily") {
      const res = await fetch("./api/progress/daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: serverRevision,
          dateStr: st.course.dateStr,
          score: st.score,
          durationMs: Math.round(st.time * 1000),
          stars: st.stars,
          completed: true,
          shareGrid: buildSkyVaultShareCard(st, Math.max(1, dailyStreak + 1))
        })
      });
      if (res.ok) {
        const out = await res.json();
        serverRevision = Number(out.revision ?? serverRevision + 1);
        if (out.streak) {
          dailyStreak = Number(out.streak.currentStreak ?? out.streak ?? dailyStreak);
          hudStreakEl.textContent = `${dailyStreak}d`;
        }
      }
    } else if (st.mode === "endless") {
      const res = await fetch("./api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: serverRevision,
          mode: "endless",
          playerName: "SkyRunner",
          score: endlessTotalScore
        })
      });
      if (res.ok) {
        const out = await res.json();
        serverRevision = Number(out.revision ?? serverRevision + 1);
      }
    }
  } catch {
    // Graceful offline continuation
  }
}

function loadCourse(mode, idx = 0) {
  currentMode = mode;
  winBanner.classList.add("is-hidden");

  for (const tab of modeTabs) {
    tab.classList.toggle("is-active", tab.dataset.mode === mode);
  }
  islandSelectEl.style.display = mode === "campaign" ? "" : "none";

  let course;
  if (mode === "campaign") {
    currentCampaignIndex = Math.max(0, Math.min(CAMPAIGN_COURSES.length - 1, idx));
    islandSelectEl.value = String(currentCampaignIndex);
    course = CAMPAIGN_COURSES[currentCampaignIndex];
    courseNameEl.textContent = `Island ${course.index} · ${course.name}`;
  } else if (mode === "daily") {
    course = generateDailyCourse(getUtcDateString());
    courseNameEl.textContent = course.name;
  } else {
    course = generateProceduralCourse({
      id: `endless-${endlessStage}`,
      name: `Endless Ascent · Sky ${endlessStage}`,
      subtitle: "Infinite ascending islands — chain clearances for high scores.",
      seed: 9001 + endlessStage * 7919,
      segments: Math.min(10, 5 + endlessStage)
    });
    courseNameEl.textContent = course.name;
  }

  state = createGameState(course, mode, endlessStage);
  portalGameplayStart();
  renderer.resetCamera(state);
  updateHud();
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove("is-hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add("is-hidden"), 2400);
}

async function copyShareCard() {
  const card = buildSkyVaultShareCard(state, Math.max(1, dailyStreak));
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(card);
      showToast("Share Card copied to clipboard!");
      return;
    }
  } catch {
    // Fallback below
  }
  sharePreview.textContent = card;
  showToast("Share Card ready!");
}

function openVictoryOverlay() {
  portalGameplayEnd();
  if (state.mode === "endless") {
    endlessTotalScore += state.score;
  }
  winEyebrow.textContent = state.mode === "daily" ? "DAILY SKY CLEARED" : "SKY PORTAL CLEARED";
  winTitle.textContent = `${state.course.name} Complete`;
  winStars.textContent = "★".repeat(state.stars) + "☆".repeat(Math.max(0, 3 - state.stars));
  winTime.textContent = state.time.toFixed(1) + "s";
  winPar.textContent = state.course.parTime + "s";
  winScore.textContent = state.score.toLocaleString();
  sharePreview.textContent = buildSkyVaultShareCard(state, Math.max(1, dailyStreak));
  nextCourseBtn.textContent = state.mode === "campaign" && currentCampaignIndex < CAMPAIGN_COURSES.length - 1
    ? "Next Island →"
    : (state.mode === "endless" ? `Ascend Sky ${endlessStage + 1} →` : "Play Endless →");
  winBanner.classList.remove("is-hidden");
  persistVictory(state);
}

function updateHud() {
  hudShardsEl.textContent = `${state.collectedShardIds.size} / ${state.course.shards.length}`;
  hudTimeEl.textContent = state.time.toFixed(1) + "s";
  hudAltEl.textContent = Math.max(0, state.player.y).toFixed(1) + "m";
  pillParEl.textContent = `PAR ${state.course.parTime}s`;
  const dashReady = state.player.dashReady && state.player.dashCooldown <= 0;
  pillDashEl.textContent = dashReady ? "AIR-DASH READY" : "DASH RECHARGING";
  pillDashEl.className = "sv-pill " + (dashReady ? "sv-pill-ready" : "sv-pill-cool");
  pillJumpEl.textContent = state.player.grounded ? "2x JUMP" : `${state.player.jumpsLeft} AIR JUMP`;
}

// Keyboard + Touch Input
const keys = new Set();
let queuedJump = false;
let queuedDash = false;
const touchMove = { x: 0, z: 0 };
let touchOrbit = 0;

window.addEventListener("keydown", (e) => {
  fkAudio.unlock();
  const k = e.code;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(k)) {
    e.preventDefault();
  }
  if (!keys.has(k)) {
    if (k === "Space") queuedJump = true;
    if (k === "ShiftLeft" || k === "ShiftRight") queuedDash = true;
    if (k === "KeyR") loadCourse(currentMode, currentCampaignIndex);
    if (k === "KeyM") { fkAudio.toggleMute(); updateMuteUi(); }
  }
  keys.add(k);
});

window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
});

// Touch Virtual Joystick & Action Buttons
const touchPad = document.getElementById("touchPad");
const touchKnob = document.getElementById("touchKnob");
let activeStickId = null;

function handleStick(clientX, clientY) {
  const rect = touchPad.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  touchKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  touchMove.x = dx / maxR;
  touchMove.z = -dy / maxR;
}

touchPad.addEventListener("pointerdown", (e) => {
  fkAudio.unlock();
  activeStickId = e.pointerId;
  touchPad.setPointerCapture(e.pointerId);
  handleStick(e.clientX, e.clientY);
});
touchPad.addEventListener("pointermove", (e) => {
  if (e.pointerId !== activeStickId) return;
  handleStick(e.clientX, e.clientY);
});
const releaseStick = (e) => {
  if (e.pointerId !== activeStickId) return;
  activeStickId = null;
  touchKnob.style.transform = "translate(0px, 0px)";
  touchMove.x = 0;
  touchMove.z = 0;
};
touchPad.addEventListener("pointerup", releaseStick);
touchPad.addEventListener("pointercancel", releaseStick);

document.getElementById("touchJump").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  fkAudio.unlock();
  queuedJump = true;
});
document.getElementById("touchDash").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  fkAudio.unlock();
  queuedDash = true;
});
const bindOrbitBtn = (id, dir) => {
  const el = document.getElementById(id);
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); touchOrbit = dir; });
  el.addEventListener("pointerup", () => { touchOrbit = 0; });
  el.addEventListener("pointercancel", () => { touchOrbit = 0; });
};
bindOrbitBtn("touchOrbitL", -1);
bindOrbitBtn("touchOrbitR", 1);

// UI Button Bindings
for (const tab of modeTabs) {
  tab.addEventListener("click", () => {
    fkAudio.unlock();
    if (tab.dataset.mode === "endless") endlessStage = 1;
    loadCourse(tab.dataset.mode, currentCampaignIndex);
  });
}
islandSelectEl.addEventListener("change", () => {
  loadCourse("campaign", Number(islandSelectEl.value));
});
resetBtn.addEventListener("click", () => loadCourse(currentMode, currentCampaignIndex));
muteBtn.addEventListener("click", () => { fkAudio.toggleMute(); updateMuteUi(); });
shareBtn.addEventListener("click", copyShareCard);
copyShareCardBtn.addEventListener("click", copyShareCard);
replayCourseBtn.addEventListener("click", () => loadCourse(currentMode, currentCampaignIndex));
nextCourseBtn.addEventListener("click", () => {
  if (currentMode === "campaign" && currentCampaignIndex < CAMPAIGN_COURSES.length - 1) {
    loadCourse("campaign", currentCampaignIndex + 1);
  } else if (currentMode === "endless") {
    endlessStage += 1;
    loadCourse("endless", 0);
  } else {
    endlessStage = 1;
    loadCourse("endless", 0);
  }
});

// Canvas DPR Resize
function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(320, Math.floor(rect.width * dpr));
  canvas.height = Math.max(240, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// Fixed-Timestep 60fps Main Loop
let lastTs = performance.now();
let accumulator = 0;

function readCurrentInput() {
  let mx = touchMove.x;
  let mz = touchMove.z;
  if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
  if (keys.has("KeyW") || keys.has("ArrowUp")) mz += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) mz -= 1;

  let camOrbit = touchOrbit;
  if (keys.has("KeyQ")) camOrbit -= 1;
  if (keys.has("KeyE")) camOrbit += 1;

  const input = {
    moveX: Math.max(-1, Math.min(1, mx)),
    moveZ: Math.max(-1, Math.min(1, mz)),
    jumpPressed: queuedJump,
    dashPressed: queuedDash,
    camOrbit
  };
  queuedJump = false;
  queuedDash = false;
  return input;
}

function frame(now) {
  const elapsed = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  accumulator += elapsed;

  let prevStatus = state.status;
  while (accumulator >= PHYSICS.DT) {
    const input = readCurrentInput();
    stepGameState(state, input, PHYSICS.DT);
    for (const ev of state.events) playSfx(ev);
    accumulator -= PHYSICS.DT;
  }

  if (prevStatus === "playing" && state.status === "won") {
    openVictoryOverlay();
  }

  const rect = canvas.parentElement.getBoundingClientRect();
  renderer.render(ctx, rect.width, rect.height, state, elapsed);
  updateHud();
  requestAnimationFrame(frame);
}

// Diagnostic & QA hook for automated mid-jump showcase capture
window.__skyvault = {
  getState: () => state,
  loadCourse,
  triggerMidJumpShowcase: () => {
    loadCourse("campaign", 0);
    // Run forward, jump and double-jump over the sunlit monolith so runner is mid-air with drop-shadow & shards clearly visible
    for (let i = 0; i < 62; i++) {
      stepGameState(
        state,
        {
          moveZ: 1,
          jumpPressed: i === 24 || i === 46,
          camOrbit: i < 24 ? 0.45 : 0
        },
        PHYSICS.DT
      );
    }
    renderer.resetCamera(state);
    const rect = canvas.parentElement.getBoundingClientRect();
    renderer.render(ctx, rect.width, rect.height, state, PHYSICS.DT);
    updateHud();
  }
};

syncBootstrap();
loadCourse("campaign", 0);
requestAnimationFrame(frame);

// Optional web-portal ad hooks (AdBridge). Every call is a safe no-op when window.AdBridge is absent.
function portalGameplayStart() {
  try { window.AdBridge?.gameplayStart?.(); } catch { /* portal SDK optional */ }
}
function portalGameplayEnd() {
  try { window.AdBridge?.gameplayStop?.(); } catch { /* portal SDK optional */ }
  try {
    const pending = window.AdBridge?.requestMidroll?.();
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch { /* portal SDK optional */ }
}
