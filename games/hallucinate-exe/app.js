// HALLUCINATE.EXE — Photorealistic 3 AM Multi-Screen CCTV Psychological Horror Client
import {
  CAMERAS, ANOMALY_TYPES, PATCH_RADII, NIGHTS, TICK_HZ, DT,
  createShift, stepShift, setCamera, tapFeed, purge, setVent, setEyeLock, isCreature, creepingFeeds, EYELOCK_HOLD,
  getShiftConfig, buildIncidentReport, scoreShift, utcDateKey
} from "./shared/sim.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("feed");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

// Offscreen scratch canvas for seamless feathered photographic patch compositing
const patchCanvas = document.createElement("canvas");
patchCanvas.width = W;
patchCanvas.height = H;
const patchCtx = patchCanvas.getContext("2d");

// Pre-generated subtle CCTV grain tile (fast, authentic surveillance noise)
const grainCanvas = document.createElement("canvas");
grainCanvas.width = 160;
grainCanvas.height = 90;
const grainCtx = grainCanvas.getContext("2d");
function refreshGrain() {
  const img = grainCtx.createImageData(160, 90);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    d[i] = v;
    d[i + 1] = Math.min(255, v + 12);
    d[i + 2] = v;
    d[i + 3] = 28;
  }
  grainCtx.putImageData(img, 0, 0);
}
refreshGrain();

// ---------- Photorealistic WebP Asset Loader ----------
const ASSET_URLS = {
  base: [
    "./assets/cam01-base.webp",
    "./assets/cam02-base.webp",
    "./assets/cam03-base.webp",
    "./assets/cam04-base.webp"
  ],
  anom: [
    "./assets/cam01-anom.webp",
    "./assets/cam02-anom.webp",
    "./assets/cam03-anom.webp",
    "./assets/cam04-anom.webp"
  ],
  creatures: {
    mannequin: "./assets/creature-smile.webp",
    crawler: "./assets/creature-clinger.webp",
    watcher: "./assets/creature-watcher.webp"
  }
};

const assets = {
  base: [null, null, null, null],
  anom: [null, null, null, null],
  creatures: { mannequin: null, crawler: null, watcher: null },
  loaded: false
};

function loadImg(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const assetsReady = (async () => {
  const [b, a, m, c, w] = await Promise.all([
    Promise.all(ASSET_URLS.base.map(loadImg)),
    Promise.all(ASSET_URLS.anom.map(loadImg)),
    loadImg(ASSET_URLS.creatures.mannequin),
    loadImg(ASSET_URLS.creatures.crawler),
    loadImg(ASSET_URLS.creatures.watcher)
  ]);
  assets.base = b;
  assets.anom = a;
  assets.creatures.mannequin = m;
  assets.creatures.crawler = c;
  assets.creatures.watcher = w;
  assets.loaded = true;
})();

// Peripheral monitor DOM slots (3 live miniature CCTV screens ringing the main monitor)
const periphButtons = Array.from(document.querySelectorAll(".periph-cam"));
const periphSlots = periphButtons.map((btn) => ({
  btn,
  canvas: btn.querySelector(".periph-canvas"),
  ctx: btn.querySelector(".periph-canvas").getContext("2d"),
  codeEl: btn.querySelector(".periph-code"),
  nameEl: btn.querySelector(".periph-name"),
  flagEl: btn.querySelector(".periph-flag"),
  dwellEl: btn.querySelector(".periph-dwell"),
  cam: 0
}));

const GAZE_DWELL_MS = 450;

const state = {
  mode: "shift",
  night: 1,
  date: utcDateKey(),
  seed: "watch",
  sim: null,
  running: false,
  inputs: [],
  revision: 0,
  progress: { nights: {}, streak: 0 },
  unlocked: 1,
  acc: 0,
  last: 0,
  staticBurst: 0,
  switchFlash: 0,
  purgeFlash: 0,
  shake: 0,
  submitted: false,
  report: "",
  gazeMode: false,
  gazeSlot: null,
  gazeStart: 0,
  eyeZoom: 0,
  grainTick: 0
};

// ---------- Persistence ----------
const LOCAL_KEY = "hallucinate_exe_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}"); } catch { return {}; }
}
function saveLocal(p) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(p)); } catch {} }

async function api(path, opts) {
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { res, data };
}

async function boot() {
  const local = loadLocal();
  state.progress = { nights: local.nights || {}, streak: local.streak || 0, daily: local.daily || {} };
  try {
    const { res, data } = await api("/api/state?date=" + state.date);
    if (res.ok && data) {
      if (Number.isInteger(data.revision)) state.revision = data.revision;
      if (Array.isArray(data.levels)) {
        for (const l of data.levels) {
          const m = /^night:(\d)$/.exec(l.levelId || "");
          if (m) state.progress.nights[m[1]] = Math.max(state.progress.nights[m[1]] || 0, l.stars || 0);
        }
      }
      if (data.daily && Number.isInteger(data.daily.streak)) state.progress.streak = Math.max(state.progress.streak, data.daily.streak);
    }
  } catch {}
  recomputeUnlock();
  renderNights();
  updateStreak();
}

function recomputeUnlock() {
  let u = 1;
  for (let n = 1; n <= 4; n++) if ((state.progress.nights[n] || 0) > 0) u = n + 1;
  state.unlocked = u;
  if (state.night > u) state.night = u;
}

function updateStreak() {
  $("streak-pill").textContent = "STREAK " + (state.progress.streak || 0);
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  $("rev-pill").textContent = "REV " + state.revision;
}

function renderNights() {
  const ol = $("night-list");
  ol.innerHTML = "";
  for (const n of NIGHTS) {
    const li = document.createElement("li");
    const stars = state.progress.nights[n.night] || 0;
    const locked = n.night > state.unlocked;
    li.className = (n.night === state.night ? "current " : "") + (locked ? "locked" : "");
    li.innerHTML = "<span>" + n.name + (locked ? " · LOCKED" : "") + "</span><span>" + "★".repeat(stars) + "☆".repeat(3 - stars) + "</span>";
    if (!locked) {
      li.addEventListener("click", () => {
        state.mode = "shift";
        state.night = n.night;
        syncModeButtons();
        renderNights();
        if (!state.running) showBoot();
      });
    }
    ol.appendChild(li);
  }
}

// ---------- Atmospheric 3 AM Dread Audio (WebAudio) ----------
let ac = null, master = null, muted = false, ambStarted = false, humGain = null, creepGain = null, creepOsc = null, creepPan = null, lockOsc = null, lockGain = null;

function unlockAudio() {
  if (ac) { if (ac.state === "suspended") ac.resume(); return; }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  ac = new Ctx();
  master = ac.createGain();
  master.gain.value = muted ? 0 : 0.45;
  master.connect(ac.destination);
  startAmbience();
}

function startAmbience() {
  if (!ac || ambStarted) return;
  ambStarted = true;
  // 60Hz fluorescent ballast hum + dark sub-bass room tone
  const hum = ac.createOscillator();
  hum.type = "sawtooth";
  hum.frequency.value = 60;
  const sub = ac.createOscillator();
  sub.type = "sine";
  sub.frequency.value = 38;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 140;
  humGain = ac.createGain();
  humGain.gain.value = 0.045;
  hum.connect(lp);
  sub.connect(lp);
  lp.connect(humGain);
  humGain.connect(master);
  hum.start();
  sub.start();

  // Directional low proximity hum for creeping creatures on peripheral feeds
  creepOsc = ac.createOscillator();
  creepOsc.type = "triangle";
  creepOsc.frequency.value = 54;
  creepGain = ac.createGain();
  creepGain.gain.value = 0;
  if (ac.createStereoPanner) {
    creepPan = ac.createStereoPanner();
    creepOsc.connect(creepGain);
    creepGain.connect(creepPan);
    creepPan.connect(master);
  } else {
    creepOsc.connect(creepGain);
    creepGain.connect(master);
  }
  creepOsc.start();

  // Eye-Lock tension swell oscillator
  lockOsc = ac.createOscillator();
  lockOsc.type = "sine";
  lockOsc.frequency.value = 110;
  lockGain = ac.createGain();
  lockGain.gain.value = 0;
  lockOsc.connect(lockGain);
  lockGain.connect(master);
  lockOsc.start();
}

function noiseBuffer(seconds = 0.4) {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function staticBurst(intensity = 0.8) {
  if (!ac || muted) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(0.22);
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1100;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.14 * intensity, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.2);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start();
}

function tone(freq, dur, type = "sine", vol = 0.1, slide = 0) {
  if (!ac || muted) return;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, ac.currentTime);
  if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), ac.currentTime + dur);
  g.gain.setValueAtTime(vol, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(g); g.connect(master);
  o.start(); o.stop(ac.currentTime + dur);
}

function stinger() {
  tone(92, 0.45, "sawtooth", 0.14, -40);
  tone(138, 0.35, "triangle", 0.08, -25);
  staticBurst(0.9);
}

function purgeSound() {
  tone(640, 0.1, "square", 0.07, -380);
  setTimeout(() => tone(190, 0.22, "triangle", 0.09, -90), 50);
  staticBurst(0.55);
}

function audioTick(sim, playing) {
  if (!ac || !ambStarted) return;
  const now = ac.currentTime;
  const drift = sim ? sim.drift : 0;
  if (humGain) humGain.gain.setTargetAtTime(playing ? 0.04 + (drift / 100) * 0.05 : 0.02, now, 0.2);

  // Directional proximity hum for creeping creatures
  const cr = playing && sim ? creepingFeeds(sim) : [];
  if (creepGain && creepOsc) {
    if (cr.length) {
      const worst = cr.reduce((a, b) => (b.creep > a.creep ? b : a));
      const level = Math.min(0.18, 0.035 + (worst.creep / 4) * 0.14);
      creepGain.gain.setTargetAtTime(level, now, 0.12);
      creepOsc.frequency.setTargetAtTime(48 + worst.creep * 14, now, 0.12);
      if (creepPan) {
        const slotIdx = periphSlots.findIndex((s) => s.cam === worst.cam);
        creepPan.pan.setTargetAtTime(slotIdx === 2 ? 0.65 : -0.65, now, 0.1);
      }
    } else {
      creepGain.gain.setTargetAtTime(0, now, 0.15);
    }
  }

  // Eye-Lock tension swell
  if (lockGain && lockOsc) {
    if (playing && sim && sim.eyeLock && sim.eyeTargetId !== null) {
      const p = Math.min(1, sim.eyeHold / EYELOCK_HOLD);
      lockGain.gain.setTargetAtTime(0.05 + p * 0.11, now, 0.06);
      lockOsc.frequency.setTargetAtTime(95 + p * 185, now, 0.06);
    } else {
      lockGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }
}

function setMuted(m) {
  muted = m;
  if (master && ac) master.gain.setTargetAtTime(muted ? 0 : 0.45, ac.currentTime, 0.05);
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
}

// ---------- Photorealistic CCTV Compositor (ZERO Cartoon/Vector Drawings) ----------

function drawPhotographicPatch(c, w, h, cam, a, t) {
  const anomImg = assets.anom[cam];
  if (!anomImg) return;
  const radii = (PATCH_RADII[cam] && PATCH_RADII[cam][a.slot]) || [0.14, 0.22];
  const cx = a.x * W;
  const cy = a.y * H;
  const rx = radii[0] * W;
  const ry = radii[1] * H;

  // Prepare feathered photographic patch on offscreen scratch canvas
  patchCtx.clearRect(0, 0, W, H);
  patchCtx.globalCompositeOperation = "source-over";
  patchCtx.drawImage(anomImg, 0, 0, W, H);

  // Soft elliptical radial feather mask so the disturbance blends 100% seamlessly into the base photo
  patchCtx.globalCompositeOperation = "destination-in";
  patchCtx.save();
  patchCtx.translate(cx, cy);
  patchCtx.scale(rx, ry);
  const grad = patchCtx.createRadialGradient(0, 0, 0.42, 0, 0, 1.0);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.72, "rgba(255,255,255,0.92)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  patchCtx.fillStyle = grad;
  patchCtx.beginPath();
  patchCtx.arc(0, 0, 1.0, 0, Math.PI * 2);
  patchCtx.fill();
  patchCtx.restore();
  patchCtx.globalCompositeOperation = "source-over";

  // Subtle CCTV compression shimmer on the active disturbance
  const jitterX = Math.sin(t * 17 + a.id * 3) > 0.94 ? (Math.sin(t * 53) * 1.5) : 0;
  c.save();
  c.globalAlpha = 0.97;
  c.drawImage(patchCanvas, 0, 0, W, H, jitterX, 0, w, h);
  c.restore();
}

function drawPhotorealisticCreature(c, w, h, cam, a, sim, t, isMain) {
  const img = assets.creatures[a.type];
  if (!img) return;
  const creep = Math.max(0, Math.min(4, a.creep || 0));
  const eyeProgress = (isMain && sim && sim.eyeLock && sim.eyeTargetId === a.id)
    ? Math.min(1, (sim.eyeHold || 0) / EYELOCK_HOLD)
    : 0;

  // Depth progression: distant shadow (creep 0) -> mid-room (1) -> close (2) -> looming at lens (3..4)
  const depthFactor = 0.42 + creep * 0.24;
  // Eye-Lock recoil pushes the figure visibly back into the shadows
  const recoil = eyeProgress * 0.28;
  const finalScale = Math.max(0.28, depthFactor - recoil);

  // Interpolate position toward center lens as creep approaches 4
  const approach = Math.min(1, creep / 3.6);
  const baseX = a.x * w;
  const baseY = a.y * h;
  const targetX = w * 0.5;
  const targetY = a.type === "crawler" ? h * 0.34 : h * 0.56;
  const x = baseX + (targetX - baseX) * approach * 0.55;
  const y = baseY + (targetY - baseY) * approach * 0.42;

  // Dead-still micro-tremor (creepy, not bouncy)
  const tremorX = eyeProgress > 0 ? Math.sin(t * 48) * 3.5 * eyeProgress : Math.sin(t * 2.1 + a.id) * 0.7;
  const tremorY = eyeProgress > 0 ? Math.cos(t * 41) * 2.0 * eyeProgress : Math.cos(t * 1.4 + a.id) * 0.5;

  const drawH = h * (a.type === "crawler" ? 0.46 : a.type === "watcher" ? 0.68 : 0.62) * finalScale;
  const drawW = drawH * (img.naturalWidth / Math.max(1, img.naturalHeight));

  // Grounding ambient shadow behind the figure so it sits naturally inside the dark CCTV room
  c.save();
  const shadowGrad = c.createRadialGradient(x + tremorX, y + tremorY, drawW * 0.08, x + tremorX, y + tremorY, drawW * 0.72);
  shadowGrad.addColorStop(0, "rgba(0, 0, 0, " + (0.62 * (1 - eyeProgress * 0.55)) + ")");
  shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  c.fillStyle = shadowGrad;
  c.beginPath();
  c.ellipse(x + tremorX, y + tremorY + drawH * 0.06, drawW * 0.68, drawH * 0.54, 0, 0, Math.PI * 2);
  c.fill();

  // Composite the photorealistic night-vision creature
  const alpha = Math.max(0.22, (0.76 + approach * 0.24) * (1 - eyeProgress * 0.52));
  c.globalAlpha = alpha;
  // Slightly dimmer when distant, harsher IR contrast when close to the lens
  const brightness = 0.74 + approach * 0.34 + (eyeProgress > 0 ? 0.14 : 0);
  const contrast = 1.08 + approach * 0.16 + eyeProgress * 0.35;
  c.filter = "brightness(" + brightness.toFixed(2) + ") contrast(" + contrast.toFixed(2) + ")";
  c.drawImage(img, x - drawW / 2 + tremorX, y - drawH / 2 + tremorY, drawW, drawH);

  // During Eye-Lock, add subtle chromatic aberration ghosting (visceral lens pull)
  if (eyeProgress > 0.05) {
    c.filter = "none";
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.18 * eyeProgress;
    const split = 4 + eyeProgress * 7;
    c.drawImage(img, x - drawW / 2 - split + tremorX, y - drawH / 2 + tremorY, drawW, drawH);
    c.drawImage(img, x - drawW / 2 + split + tremorX, y - drawH / 2 + tremorY, drawW, drawH);
  }
  c.restore();
}

function drawTacticalLock(c, w, h, a, t) {
  const x = a.x * w, y = a.y * h;
  const r = Math.max(24, a.r * Math.min(w, h) * 0.85);
  const pulse = 1 + Math.sin(t * 7) * 0.04;
  const s = r * pulse;
  const b = 12;
  c.save();
  c.strokeStyle = "rgba(218, 84, 68, 0.92)";
  c.lineWidth = 2;
  // Four clean surveillance corner brackets
  const corners = [
    [x - s, y - s, 1, 1],
    [x + s, y - s, -1, 1],
    [x - s, y + s, 1, -1],
    [x + s, y + s, -1, -1]
  ];
  for (const [cx, cy, dx, dy] of corners) {
    c.beginPath();
    c.moveTo(cx + dx * b, cy);
    c.lineTo(cx, cy);
    c.lineTo(cx, cy + dy * b);
    c.stroke();
  }
  // Label tag
  const label = ANOMALY_TYPES[a.type].label + " · LOCKED";
  c.font = "700 11px ui-monospace, Menlo, monospace";
  const tw = c.measureText(label).width;
  const lx = Math.max(8, Math.min(w - tw - 16, x - tw / 2 - 4));
  const ly = Math.max(24, y - s - 8);
  c.fillStyle = "rgba(18, 6, 6, 0.82)";
  c.fillRect(lx - 4, ly - 13, tw + 10, 17);
  c.fillStyle = "#ffd6d1";
  c.fillText(label, lx + 1, ly - 1);
  c.restore();
}

function drawEyeLockHud(c, w, h, a, progress, t) {
  const x = a.x * w, y = a.y * h;
  const r = 46 - progress * 10;
  c.save();
  c.strokeStyle = "rgba(232, 174, 78, 0.95)";
  c.lineWidth = 2.2;
  c.beginPath();
  c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  c.stroke();

  c.strokeStyle = "rgba(232, 174, 78, 0.35)";
  c.lineWidth = 1;
  c.beginPath();
  c.arc(x, y, r + 6, 0, Math.PI * 2);
  c.stroke();

  const label = "EYE-LOCK " + Math.round(progress * 100) + "% · PRESSURE PAUSED";
  c.font = "700 11px ui-monospace, Menlo, monospace";
  const tw = c.measureText(label).width;
  const lx = Math.max(10, Math.min(w - tw - 18, x - tw / 2));
  const ly = Math.min(h - 18, y + r + 24);
  c.fillStyle = "rgba(16, 12, 5, 0.85)";
  c.fillRect(lx - 5, ly - 13, tw + 10, 17);
  c.fillStyle = "#ffdf9e";
  c.fillText(label, lx, ly - 1);
  c.restore();
}

function renderCameraFeed(targetCtx, w, h, cam, sim, t, isMain) {
  const baseImg = assets.base[cam];
  targetCtx.save();
  targetCtx.fillStyle = "#040604";
  targetCtx.fillRect(0, 0, w, h);

  // Determine Eye-Lock optical focus-zoom on Main Screen
  const activeAnoms = sim ? sim.anomalies.filter((a) => a.cam === cam) : [];
  const activeCreature = activeAnoms.find(isCreature) || null;
  const isLocking = Boolean(isMain && sim && sim.eyeLock && activeCreature && sim.eyeTargetId === activeCreature.id);
  const lockProgress = isLocking ? Math.min(1, (sim.eyeHold || 0) / EYELOCK_HOLD) : 0;

  if (isMain) {
    const targetZoom = isLocking ? (0.08 + lockProgress * 0.12) : 0;
    state.eyeZoom += (targetZoom - state.eyeZoom) * 0.16;
  }

  // Apply optical focus-zoom toward creature during Eye-Lock (Main Screen only)
  if (isMain && state.eyeZoom > 0.002 && activeCreature) {
    const zx = activeCreature.x * w;
    const zy = activeCreature.y * h;
    const sc = 1 + state.eyeZoom;
    targetCtx.translate(zx, zy);
    targetCtx.scale(sc, sc);
    targetCtx.translate(-zx, -zy);
  }

  // 1. Photorealistic CCTV Base Room
  if (baseImg) {
    targetCtx.drawImage(baseImg, 0, 0, w, h);
  }

  // 2. Subtle 3 AM fluorescent ballast flicker
  const flicker = Math.sin(t * 23 + cam * 5.7) > 0.96 ? 0.07 : 0;
  if (flicker > 0) {
    targetCtx.fillStyle = "rgba(0, 0, 0, " + flicker + ")";
    targetCtx.fillRect(0, 0, w, h);
  }

  // 3. Photorealistic Environmental Disturbances (seamless feathered patches)
  for (const a of activeAnoms) {
    if (!isCreature(a)) {
      drawPhotographicPatch(targetCtx, w, h, cam, a, t);
    }
  }

  // 4. Photorealistic Creatures (depth-scaled RGBA sprites with shadow grounding & IR glare)
  for (const a of activeAnoms) {
    if (isCreature(a)) {
      drawPhotorealisticCreature(targetCtx, w, h, cam, a, sim, t, isMain);
    }
  }

  // Reset zoom transform before HUD overlays
  targetCtx.restore();
  targetCtx.save();

  // 5. Authentic CCTV Grain + Scanline Texture
  targetCtx.globalAlpha = isMain ? 0.34 : 0.25;
  targetCtx.drawImage(grainCanvas, 0, 0, w, h);
  targetCtx.globalAlpha = 1;

  // Vignette
  const vig = targetCtx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, isLocking ? "rgba(0,0,0,0.68)" : "rgba(0,0,0,0.42)");
  targetCtx.fillStyle = vig;
  targetCtx.fillRect(0, 0, w, h);

  // 6. Main Screen tactical lock reticle / Eye-Lock ring / VHS static burst
  if (isMain && sim) {
    for (const a of activeAnoms) {
      if (!isCreature(a) && sim.selectedId === a.id) {
        drawTacticalLock(targetCtx, w, h, a, t);
      }
      if (isCreature(a) && isLocking) {
        drawEyeLockHud(targetCtx, w, h, a, lockProgress, t);
      } else if (isCreature(a) && a.skipped) {
        // Subtle warning tag on main screen when returning to a skipped creature
        const label = ANOMALY_TYPES[a.type].label + " · HOLD EYE-LOCK";
        targetCtx.font = "700 11px ui-monospace, Menlo, monospace";
        const tw = targetCtx.measureText(label).width;
        targetCtx.fillStyle = "rgba(28, 12, 5, 0.84)";
        targetCtx.fillRect(14, h - 32, tw + 12, 20);
        targetCtx.fillStyle = "#ffca7a";
        targetCtx.fillText(label, 20, h - 18);
      }
    }

    // Subtle camera timestamp watermark inside feed
    targetCtx.font = "600 12px ui-monospace, Menlo, monospace";
    targetCtx.fillStyle = "rgba(205, 224, 198, 0.62)";
    targetCtx.fillText(CAMERAS[cam].code + " // " + CAMERAS[cam].name, 14, 24);

    // Switch static burst / purge flash
    if (state.switchFlash > 0.01) {
      targetCtx.fillStyle = "rgba(180, 210, 175, " + (state.switchFlash * 0.28) + ")";
      targetCtx.fillRect(0, 0, w, h);
    }
    if (state.purgeFlash > 0.01) {
      targetCtx.fillStyle = "rgba(148, 210, 140, " + (state.purgeFlash * 0.2) + ")";
      targetCtx.fillRect(0, 0, w, h);
    }
  } else if (!isMain && activeCreature && activeCreature.skipped) {
    // Subtle red pulse border on peripheral feed when a creature is actively creeping closer
    const pulse = 0.25 + Math.abs(Math.sin(t * 7)) * 0.35;
    targetCtx.strokeStyle = "rgba(235, 68, 52, " + pulse + ")";
    targetCtx.lineWidth = 4;
    targetCtx.strokeRect(2, 2, w - 4, h - 4);
  }

  targetCtx.restore();
}

function syncPeripheralAssignments() {
  const activeCam = state.sim ? state.sim.camera : 0;
  const others = [0, 1, 2, 3].filter((c) => c !== activeCam);
  for (let i = 0; i < periphSlots.length; i++) {
    const slot = periphSlots[i];
    const cam = others[i];
    slot.cam = cam;
    slot.codeEl.textContent = CAMERAS[cam].code;
    slot.nameEl.textContent = CAMERAS[cam].name;
    slot.btn.setAttribute("aria-label", "Focus " + CAMERAS[cam].code + " " + CAMERAS[cam].name);
  }
}

function renderAll(t) {
  state.grainTick++;
  if (state.grainTick % 3 === 0) refreshGrain();
  const sim = state.sim;
  const activeCam = sim ? sim.camera : 0;
  syncPeripheralAssignments();

  // Render Center Main Monitor
  renderCameraFeed(ctx, W, H, activeCam, sim, t, true);

  // Render ALL 3 Peripheral Live CCTV Monitors simultaneously!
  for (const slot of periphSlots) {
    renderCameraFeed(slot.ctx, slot.canvas.width, slot.canvas.height, slot.cam, sim, t, false);
  }
}

// ---------- Unified Focus Hook (Tap, Arrow Keys, 1-4, Gaze/Hover Focus, Future Eye-Tracking) ----------
function record(ev) { if (state.sim) state.inputs.push({ k: state.sim.tick, ...ev }); }

export function focusFeed(camIndex) {
  const cam = Math.floor(Number(camIndex));
  if (!Number.isInteger(cam) || cam < 0 || cam > 3) return false;
  cancelGazeDwell();
  if (!state.sim || !state.running) return false;
  if (state.sim.camera === cam) return true;
  unlockAudio();
  if (setCamera(state.sim, cam)) {
    record({ t: "cam", cam });
    state.switchFlash = 0.85;
    state.eyeZoom = 0;
    staticBurst(0.45);
    updateHud();
    return true;
  }
  return false;
}

function stepCamera(delta) {
  if (!state.sim || !state.running) return;
  const next = (state.sim.camera + delta + 4) % 4;
  focusFeed(next);
}

// Gaze / Hover Focus dwell controller
function cancelGazeDwell() {
  state.gazeSlot = null;
  state.gazeStart = 0;
  for (const s of periphSlots) s.dwellEl.style.width = "0%";
}

function setGazeMode(on) {
  state.gazeMode = Boolean(on);
  cancelGazeDwell();
  const btn = $("btn-gaze");
  btn.textContent = state.gazeMode ? "GAZE: ON" : "GAZE: OFF";
  btn.setAttribute("aria-pressed", String(state.gazeMode));
}

function tickGaze(now) {
  if (!state.gazeMode || state.gazeSlot === null || !state.running) return;
  const slot = periphSlots[state.gazeSlot];
  if (!slot) return;
  const elapsed = now - state.gazeStart;
  const pct = Math.min(100, (elapsed / GAZE_DWELL_MS) * 100);
  slot.dwellEl.style.width = pct.toFixed(0) + "%";
  if (elapsed >= GAZE_DWELL_MS) {
    const targetCam = slot.cam;
    cancelGazeDwell();
    focusFeed(targetCam);
  }
}

// ---------- Gameplay Interactions ----------
function tapAt(clientX, clientY) {
  if (!state.sim || !state.running) return;
  unlockAudio();
  const r = canvas.getBoundingClientRect();
  const x = (clientX - r.left) / r.width;
  const y = (clientY - r.top) / r.height;
  const hit = tapFeed(state.sim, x, y);
  record({ t: "tap", x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
  if (hit) {
    if (isCreature(hit)) {
      tone(160, 0.09, "triangle", 0.08, -30);
    } else {
      tone(520, 0.07, "square", 0.06, 90);
    }
  } else {
    tone(140, 0.06, "sine", 0.04, -30);
  }
  updateHud();
}

function doPurge() {
  if (!state.sim || !state.running) return;
  unlockAudio();
  const r = purge(state.sim);
  record({ t: "purge" });
  if (r.ok) {
    state.purgeFlash = 1;
    purgeSound();
  } else {
    tone(110, 0.14, "sawtooth", 0.08, -30);
  }
  updateHud();
}

function eyeLock(on) {
  if (!state.sim || !state.running) return;
  unlockAudio();
  const prev = state.sim.eyeLock;
  setEyeLock(state.sim, on);
  if (state.sim.eyeLock !== prev) record({ t: "eyelock", on: state.sim.eyeLock });
  $("btn-eyelock").classList.toggle("holding", state.sim.eyeLock);
  updateHud();
}

function vent(on) {
  if (!state.sim || !state.running) return;
  unlockAudio();
  const prev = state.sim.venting;
  setVent(state.sim, on);
  if (state.sim.venting !== prev) record({ t: "vent", on: state.sim.venting });
  $("btn-vent").classList.toggle("holding", state.sim.venting);
  updateHud();
}

function formatClock(sec) {
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return "03:" + String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0") + " AM";
}

function formatRemain(sim) {
  if (!Number.isFinite(sim.config.duration)) {
    const m = Math.floor(sim.time / 60);
    const s = Math.floor(sim.time % 60);
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  const rem = Math.max(0, Math.ceil(sim.config.duration - sim.time));
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

function updateHud() {
  const sim = state.sim;
  if (!sim) return;
  syncPeripheralAssignments();
  const cam = CAMERAS[sim.camera];
  $("feed-label").textContent = cam.code + " · " + cam.name;
  $("feed-clock").textContent = formatClock(sim.time);

  const driftPct = Math.round(sim.drift);
  $("drift-val").textContent = driftPct + "%";
  $("drift-bar").style.width = driftPct + "%";
  const coolPct = Math.round(sim.cooling);
  $("cool-val").textContent = coolPct + "%";
  $("cool-bar").style.width = coolPct + "%";

  $("shift-timer").textContent = formatRemain(sim);
  $("purge-val").textContent = String(sim.purged);
  $("repel-val").textContent = String(sim.repelled);
  $("score-val").textContent = String(Math.round(sim.score));
  $("combo-val").textContent = "x" + sim.combo;

  // Action button readiness states
  const sel = sim.anomalies.find((a) => a.id === sim.selectedId && a.cam === sim.camera);
  $("btn-purge").classList.toggle("ready", Boolean(sel && !isCreature(sel)));
  const crHere = sim.anomalies.find((a) => isCreature(a) && a.cam === sim.camera);
  $("btn-eyelock").classList.toggle("ready", Boolean(crHere));
  const lockPct = sim.eyeLock && sim.eyeTargetId !== null ? Math.min(100, (sim.eyeHold / EYELOCK_HOLD) * 100) : 0;
  $("eyelock-fill").style.width = lockPct.toFixed(0) + "%";
  $("eyelock-sub").textContent = crHere
    ? (sim.eyeLock ? "HOLDING · PRESSURE PAUSED" : "INTRUDER ON FEED · HOLD")
    : "FORCE FIGURE BACK";

  // Intercom interference banner
  const banner = $("banner");
  $("btn-vent").classList.toggle("alert", sim.gaslight.active);
  if (sim.gaslight.active) {
    banner.hidden = false;
    banner.textContent = sim.gaslight.line;
  } else {
    banner.hidden = true;
  }

  // Peripheral monitor alert flags
  const creeping = creepingFeeds(sim);
  const creepMap = new Map(creeping.map((c) => [c.cam, c]));
  for (const slot of periphSlots) {
    const c = creepMap.get(slot.cam);
    const hasSubtle = sim.anomalies.some((a) => a.cam === slot.cam && !isCreature(a));
    slot.btn.classList.toggle("creeping", Boolean(c));
    slot.btn.classList.toggle("has-anomaly", hasSubtle);
    slot.flagEl.textContent = c ? "CREEPING" : "";
  }

  // Desk Intercom Log
  const ul = $("log");
  const recent = sim.log.slice(-8).reverse();
  if (ul.dataset.len !== String(sim.log.length)) {
    ul.dataset.len = String(sim.log.length);
    ul.innerHTML = "";
    for (const entry of recent) {
      const li = document.createElement("li");
      li.className = entry.kind || "calm";
      li.textContent = entry.text;
      ul.appendChild(li);
    }
  }
}

function currentConfig() {
  return getShiftConfig({ mode: state.mode, night: state.night, date: state.date, seed: state.seed });
}

function syncModeButtons() {
  for (const b of document.querySelectorAll(".mode")) {
    b.classList.toggle("active", b.dataset.mode === state.mode);
  }
}

function showBoot() {
  state.running = false;
  state.sim = createShift(currentConfig());
  $("boot").hidden = false;
  $("result").hidden = true;
  $("banner").hidden = true;
  updateHud();
}

function startShift() {
  unlockAudio();
  state.sim = createShift(currentConfig());
  state.inputs = [];
  state.submitted = false;
  state.running = true;
  state.acc = 0;
  state.eyeZoom = 0;
  state.last = performance.now();
  $("boot").hidden = true;
  $("result").hidden = true;
  staticBurst(0.6);
  updateHud();
}

async function finish() {
  state.running = false;
  const sim = state.sim;
  if (sim.status === "lost") stinger();
  else tone(440, 0.3, "triangle", 0.08, 120);

  const sc = scoreShift(sim);
  if (sim.status === "won" && state.mode === "shift") {
    state.progress.nights[state.night] = Math.max(state.progress.nights[state.night] || 0, sc.stars);
    recomputeUnlock();
  }
  if (sim.status === "won" && state.mode === "daily") {
    state.progress.streak = (state.progress.streak || 0) + 1;
  }
  saveLocal(state.progress);
  state.report = buildIncidentReport(sim, { streak: state.progress.streak || 0 });
  showResult();

  if (!state.submitted) {
    state.submitted = true;
    try {
      const { res, data } = await api("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: state.mode,
          night: state.night,
          date: state.date,
          seed: state.seed,
          expectedRevision: state.revision,
          inputs: state.inputs
        })
      });
      if (res.ok && data) {
        if (Number.isInteger(data.revision)) state.revision = data.revision;
        if (data.report) state.report = data.report;
        updateStreak();
        renderNights();
        $("report").textContent = state.report;
      }
    } catch {}
  }
}

function showResult() {
  const sim = state.sim;
  $("result-title").textContent = sim.status === "won"
    ? "06:00 AM · SHIFT SURVIVED"
    : (sim.endReason === "creature" || sim.endReason === "mannequin"
      ? "FEED LOST · IT REACHED THE LENS"
      : "CONTAINMENT LOST · BREACH 100%");
  $("report").textContent = state.report;
  $("btn-next").hidden = !(sim.status === "won" && state.mode === "shift" && state.night < 5);
  $("result").hidden = false;
  renderNights();
  updateStreak();
}

function nextShift() {
  if (state.night < 5) state.night++;
  startShift();
}

// ---------- Main Loop ----------
function frame(now) {
  const dt = Math.min(0.1, (now - (state.last || now)) / 1000);
  state.last = now;
  const t = now / 1000;

  if (state.switchFlash > 0) state.switchFlash = Math.max(0, state.switchFlash - dt * 3.8);
  if (state.purgeFlash > 0) state.purgeFlash = Math.max(0, state.purgeFlash - dt * 3.2);

  tickGaze(now);

  if (state.running && state.sim) {
    state.acc += dt;
    while (state.acc >= DT && state.sim.status === "playing") {
      const prevEv = state.sim.events.length;
      stepShift(state.sim, DT);
      state.acc -= DT;
      // Trigger audio cues on new events
      for (let i = prevEv; i < state.sim.events.length; i++) {
        const ev = state.sim.events[i];
        if (ev.kind === "skip") stinger();
        else if (ev.kind === "repel") { state.purgeFlash = 0.85; purgeSound(); }
        else if (ev.kind === "gaslight") staticBurst(0.7);
      }
    }
    updateHud();
    if (state.sim.status !== "playing") finish();
  }

  audioTick(state.sim, state.running);
  renderAll(t);
  requestAnimationFrame(frame);
}

// ---------- Event Listeners ----------
$("btn-start").addEventListener("click", startShift);
$("btn-retry").addEventListener("click", startShift);
$("btn-next").addEventListener("click", nextShift);
$("btn-mute").addEventListener("click", () => { unlockAudio(); setMuted(!muted); });
$("btn-gaze").addEventListener("click", () => setGazeMode(!state.gazeMode));

$("shareBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.report);
    $("shareBtn").textContent = "COPIED LOG";
    setTimeout(() => { $("shareBtn").textContent = "COPY INCIDENT LOG"; }, 1600);
  } catch {}
});

for (const b of document.querySelectorAll(".mode")) {
  b.addEventListener("click", () => {
    state.mode = b.dataset.mode;
    syncModeButtons();
    showBoot();
  });
}

// Peripheral monitor click/tap + Gaze dwell
periphSlots.forEach((slot, idx) => {
  slot.btn.addEventListener("click", () => focusFeed(slot.cam));
  slot.btn.addEventListener("pointerenter", () => {
    if (!state.gazeMode || !state.running) return;
    state.gazeSlot = idx;
    state.gazeStart = performance.now();
  });
  slot.btn.addEventListener("pointerleave", () => {
    if (state.gazeSlot === idx) cancelGazeDwell();
  });
});

// Main feed pointer: tap to lock disturbance, press-hold on a creature to Eye-Lock!
let holdPointerLock = false;
canvas.addEventListener("pointerdown", (e) => {
  if (!state.sim || !state.running) return;
  tapAt(e.clientX, e.clientY);
  const sel = state.sim.anomalies.find((a) => a.id === state.sim.selectedId && a.cam === state.sim.camera);
  if (sel && isCreature(sel)) {
    holdPointerLock = true;
    eyeLock(true);
  }
});
window.addEventListener("pointerup", () => {
  if (holdPointerLock) { holdPointerLock = false; eyeLock(false); }
});

$("btn-purge").addEventListener("click", doPurge);

const bindHold = (el, fn) => {
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); fn(true); });
  el.addEventListener("pointerup", () => fn(false));
  el.addEventListener("pointerleave", () => fn(false));
  el.addEventListener("pointercancel", () => fn(false));
};
bindHold($("btn-eyelock"), eyeLock);
bindHold($("btn-vent"), vent);

// Keyboard controls: 1-4, Arrow keys, Space (Eye-Lock / Purge), P, V, G (Gaze toggle)
window.addEventListener("keydown", (e) => {
  if (e.repeat && (e.key === " " || e.key === "v" || e.key === "V")) return;
  if (e.key >= "1" && e.key <= "4") { focusFeed(Number(e.key) - 1); return; }
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); stepCamera(-1); return; }
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); stepCamera(1); return; }
  if (e.key === "p" || e.key === "P" || e.key === "Enter") { doPurge(); return; }
  if (e.key === "v" || e.key === "V") { vent(true); return; }
  if (e.key === "g" || e.key === "G") { setGazeMode(!state.gazeMode); return; }
  if (e.key === " ") {
    e.preventDefault();
    if (!state.sim || !state.running) return;
    const cr = state.sim.anomalies.find((a) => isCreature(a) && a.cam === state.sim.camera);
    if (cr) eyeLock(true);
    else doPurge();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") eyeLock(false);
  if (e.key === "v" || e.key === "V") vent(false);
});

// ---------- Staging & Eye-Tracking Integration API ----------
window.__HALLUCINATE__ = {
  ready: () => assetsReady,
  focusFeed,
  setGazeMode,
  getState: () => state,
  stageScene(opts = {}) {
    const sim = createShift(getShiftConfig({ mode: "shift", night: opts.night || 3 }));
    sim.spawnTimer = 999;
    sim.gaslight.nextAt = 999;
    sim.camera = opts.cam ?? 0;
    sim.drift = opts.drift ?? 42;
    sim.time = opts.time ?? 28;
    sim.purged = opts.purged ?? 3;
    sim.repelled = opts.repelled ?? 1;
    sim.score = opts.score ?? 840;
    sim.combo = opts.combo ?? 2;

    const add = (type, cam, extra = {}) => {
      if (!type || !ANOMALY_TYPES[type]) return null;
      const spec = ANOMALY_TYPES[type];
      const slot = spec.slot;
      // Find valid slot position
      const candidates = [
        [0.16, 0.55], [0.56, 0.44]
      ];
      const pos = (slot === "crawler" || slot === "watcher")
        ? ({ crawler: [[0.34,0.22],[0.52,0.20],[0.36,0.22],[0.46,0.20]], watcher: [[0.74,0.36],[0.64,0.44],[0.53,0.42],[0.76,0.36]] }[slot][cam])
        : (({
            0: { door: [0.16,0.55], sign: [0.92,0.28], shadow: [0.61,0.62], mannequin: [0.56,0.44] },
            1: { clock: [0.18,0.24], reflection: [0.81,0.42], furniture: [0.35,0.74], mannequin: [0.58,0.46] },
            2: { reflection: [0.63,0.29], door: [0.18,0.35], shadow: [0.74,0.77], mannequin: [0.47,0.44] },
            3: { mirror: [0.87,0.20], door: [0.29,0.52], frame: [0.75,0.79], mannequin: [0.64,0.44] }
          })[cam][slot] || candidates[0]);
      const a = {
        id: sim.nextId++,
        type,
        cam,
        slot,
        x: pos[0],
        y: pos[1],
        r: spec.radius,
        age: 4,
        stage: extra.stage || 0,
        variant: 0,
        bornTick: 1,
        ...extra
      };
      sim.anomalies.push(a);
      return a;
    };

    const a1 = add(opts.a || "door", opts.cam ?? 0);
    if (opts.b) add(opts.b, opts.bCam ?? (opts.cam ?? 0));
    if (opts.c) add(opts.c, opts.cCam ?? ((opts.cam ?? 0) + 1) % 4);
    if (opts.lock && a1) sim.selectedId = a1.id;

    if (opts.creatureCam !== undefined) {
      const cr = add(opts.creature || "mannequin", opts.creatureCam, {
        creep: opts.stage ?? 1.6,
        stage: Math.floor(opts.stage ?? 1.6),
        seen: true,
        skipped: Boolean(opts.skipped)
      });
      if (opts.eyeLock && cr && opts.creatureCam === sim.camera) {
        sim.eyeLock = true;
        sim.eyeTargetId = cr.id;
        sim.eyeHold = opts.eyeHold ?? 0.65;
        state.eyeZoom = 0.12;
      }
    }
    if (opts.creepingCam !== undefined) {
      add(opts.creepingType || "crawler", opts.creepingCam, {
        creep: opts.creep ?? 2.2,
        stage: Math.floor(opts.creep ?? 2.2),
        seen: true,
        skipped: true
      });
    }
    if (opts.gaslight) {
      sim.gaslight.active = true;
      sim.gaslight.remaining = 6;
      sim.gaslight.line = "INTERCOM: Do not look away from the corridor. Clear the static.";
    }

    state.sim = sim;
    state.running = !opts.freeze;
    $("boot").hidden = true;
    $("result").hidden = true;
    updateHud();
    renderAll(performance.now() / 1000);
  }
};

boot();
showBoot();
requestAnimationFrame(frame);
