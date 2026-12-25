// HALLUCINATE.EXE client — cursed CRT moderation terminal.
import {
  CAMERAS, ANOMALY_TYPES, SIGN_TEXTS, NIGHTS, TICK_HZ, DT,
  createShift, stepShift, setCamera, tapFeed, purge, setVent, setEyeLock, isCreature, creepingFeeds, EYELOCK_HOLD,
  getShiftConfig, buildIncidentReport, scoreShift, utcDateKey, mulberry32
} from "./shared/sim.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("feed");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

const state = {
  mode: "shift",
  night: 1,
  date: utcDateKey(),
  seed: "drift",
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
  report: ""
};

// ---------- persistence ----------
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
    li.addEventListener("click", () => {
      if (locked) return;
      state.night = n.night;
      renderNights();
      showBoot();
    });
    ol.appendChild(li);
  }
}

// ---------- audio: detuned elevator muzak, CRT hum, static, whispers, stinger ----------
const audio = {
  ctx: null, master: null, muted: false, muzak: null, hum: null, nextNote: 0, step: 0, whisperAt: 0
};
try { audio.muted = localStorage.getItem("hallucinate_muted") === "1"; } catch {}

function unlockAudio() {
  if (!audio.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio.ctx = new AC();
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.55;
    audio.master.connect(audio.ctx.destination);
    startAmbience();
  }
  if (audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
}

function startAmbience() {
  const c = audio.ctx;
  // CRT 60Hz hum + harmonic
  const humGain = c.createGain(); humGain.gain.value = 0.035;
  [60, 120, 15734 * 0.0 + 180].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i === 2 ? "sine" : "sawtooth";
    o.frequency.value = f;
    const g = c.createGain(); g.gain.value = i === 0 ? 1 : i === 1 ? 0.35 : 0.04;
    o.connect(g).connect(humGain); o.start();
  });
  humGain.connect(audio.master);
  audio.hum = humGain;
  // muzak bus with a wobbly tape lowpass
  const bus = c.createGain(); bus.gain.value = 0.16;
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400; lp.Q.value = 0.8;
  bus.connect(lp).connect(audio.master);
  audio.muzak = { bus, lp };
  audio.nextNote = c.currentTime + 0.1;
}

function muzakChord(t, drift) {
  const c = audio.ctx;
  // elevator progression, detuned; pitch bends down as drift climbs
  const prog = [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62]];
  const chord = prog[audio.step % prog.length];
  audio.step++;
  const bend = 1 - (drift / 100) * 0.22;
  for (const m of chord) {
    for (const det of [-9, 7]) {
      const o = c.createOscillator();
      o.type = "triangle";
      const f = 440 * Math.pow(2, (m - 69) / 12) * bend;
      o.frequency.setValueAtTime(f, t);
      o.detune.setValueAtTime(det, t);
      o.detune.linearRampToValueAtTime(det - drift * 0.25, t + 2.2);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
      o.connect(g).connect(audio.muzak.bus);
      o.start(t); o.stop(t + 2.4);
    }
  }
}

function noiseBuffer(seconds = 0.5) {
  const c = audio.ctx;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function staticBurst(intensity = 1) {
  if (!audio.ctx) return;
  const c = audio.ctx, t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(0.35);
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 0.6;
  const g = c.createGain();
  g.gain.setValueAtTime(0.22 * intensity, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  src.connect(bp).connect(g).connect(audio.master);
  src.start(t);
}

function whisper() {
  if (!audio.ctx) return;
  const c = audio.ctx, t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(1.2);
  // warped formant: two sweeping bandpasses
  const f1 = c.createBiquadFilter(); f1.type = "bandpass"; f1.Q.value = 7;
  f1.frequency.setValueAtTime(700, t); f1.frequency.linearRampToValueAtTime(420, t + 1.1);
  const f2 = c.createBiquadFilter(); f2.type = "bandpass"; f2.Q.value = 9;
  f2.frequency.setValueAtTime(1800, t); f2.frequency.linearRampToValueAtTime(1150, t + 1.1);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
  src.connect(f1).connect(g); src.connect(f2).connect(g);
  g.connect(audio.master);
  src.start(t);
}

function tone(freq, dur, type = "square", vol = 0.12, slide = 0) {
  if (!audio.ctx) return;
  const c = audio.ctx, t = c.currentTime;
  const o = c.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.master); o.start(t); o.stop(t + dur + 0.02);
}

function stinger() {
  if (!audio.ctx) return;
  // sharp horror chord: minor-second cluster with downward sweep
  [110, 116.5, 155.6, 233, 466].forEach((f, i) => tone(f, 1.8 - i * 0.1, i % 2 ? "sawtooth" : "square", 0.09, -40));
  staticBurst(2);
}

// Low directional proximity hum for skipped creatures creeping on unwatched feeds.
const humState = { osc: null, gain: null, pan: null };
function proximityHum(creeping, camera) {
  if (!audio.ctx) return;
  const c = audio.ctx;
  if (!humState.osc) {
    const o = c.createOscillator(); o.type = "sine"; o.frequency.value = 52;
    const o2 = c.createOscillator(); o2.type = "triangle"; o2.frequency.value = 104.5;
    const g = c.createGain(); g.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220;
    let pan = null;
    o.connect(lp); o2.connect(lp); lp.connect(g);
    if (c.createStereoPanner) { pan = c.createStereoPanner(); g.connect(pan).connect(audio.master); } else g.connect(audio.master);
    o.start(); o2.start();
    humState.osc = o; humState.gain = g; humState.pan = pan;
  }
  const worst = creeping.slice().sort((a, b) => b.stage - a.stage)[0];
  const level = worst ? Math.min(0.16, 0.05 + worst.stage * 0.03) : 0;
  humState.gain.gain.setTargetAtTime(level, c.currentTime, 0.15);
  if (worst) {
    humState.osc.frequency.setTargetAtTime(48 + worst.stage * 6, c.currentTime, 0.2);
    if (humState.pan) humState.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (worst.cam - camera) / 2)), c.currentTime, 0.2);
  }
}

function purgeSound() { tone(880, 0.12, "square", 0.08, -600); setTimeout(() => tone(220, 0.25, "triangle", 0.1, -120), 60); staticBurst(0.6); }

function audioTick(drift, playing) {
  if (!audio.ctx || !audio.muzak) return;
  const c = audio.ctx;
  while (audio.nextNote < c.currentTime + 0.3) {
    if (playing) muzakChord(audio.nextNote, drift);
    audio.nextNote += 2.1 + (drift / 100) * 0.6;
  }
  audio.muzak.lp.frequency.setTargetAtTime(1400 - drift * 9, c.currentTime, 0.2);
  if (playing && drift > 45 && c.currentTime > audio.whisperAt) {
    whisper();
    audio.whisperAt = c.currentTime + 7 - (drift / 100) * 4 + Math.random() * 3;
  }
}

function setMuted(m) {
  audio.muted = m;
  try { localStorage.setItem("hallucinate_muted", m ? "1" : "0"); } catch {}
  if (audio.master) audio.master.gain.value = m ? 0 : 0.55;
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}

// ---------- rendering: hand-drawn uncanny rooms ----------
const noiseRng = mulberry32(1234);

function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function wallGradient(c, top, bot) {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
}

function drawDoor(c, x, y, w, h, color = "#3b3326", open = false) {
  c.fillStyle = "#1a1812"; c.fillRect(x - 6, y - 6, w + 12, h + 6);
  c.fillStyle = open ? "#020302" : color; c.fillRect(x, y, w, h);
  if (!open) {
    c.strokeStyle = "rgba(0,0,0,0.45)"; c.lineWidth = 2;
    c.strokeRect(x + w * 0.15, y + h * 0.08, w * 0.7, h * 0.38);
    c.strokeRect(x + w * 0.15, y + h * 0.54, w * 0.7, h * 0.38);
    c.fillStyle = "#b9a45a"; c.beginPath(); c.arc(x + w * 0.85, y + h * 0.5, 5, 0, Math.PI * 2); c.fill();
  }
}

function drawClockFace(c, cx, cy, r, t, melt = 0) {
  c.save();
  c.fillStyle = "#d8d0b0"; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#2a2618"; c.lineWidth = 4; c.stroke();
  c.fillStyle = "#2a2618";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.fillRect(cx + Math.cos(a) * r * 0.8 - 2, cy + Math.sin(a) * r * 0.8 - 2, 4, 4);
  }
  const sec = t * 0.6;
  c.strokeStyle = "#1a1810"; c.lineWidth = 3;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(sec) * r * 0.5, cy + Math.sin(sec) * r * 0.5); c.stroke();
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(sec * 0.1) * r * 0.7, cy - Math.cos(sec * 0.1) * r * 0.7); c.stroke();
  c.restore();
}

function drawChair(c, x, y, s = 1, flip = false) {
  c.save(); c.translate(x, y); c.scale(s, flip ? -s : s);
  c.fillStyle = flip ? "#8a7452" : "#4a3a2a";
  c.fillRect(-26, -50, 8, 50); c.fillRect(-26, -54, 52, 8);
  c.fillRect(-28, 0, 56, 8);
  c.fillRect(-26, 8, 6, 30); c.fillRect(20, 8, 6, 30);
  c.fillStyle = flip ? "#a38a62" : "#5e4a34"; c.fillRect(-22, -46, 44, 40);
  if (flip) { c.strokeStyle = "#2a2218"; c.lineWidth = 2; c.strokeRect(-28, 0, 56, 8); }
  c.restore();
}

function drawPlant(c, x, y, s = 1) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = "#6a4a30"; c.beginPath(); c.moveTo(-16, 0); c.lineTo(16, 0); c.lineTo(11, 30); c.lineTo(-11, 30); c.closePath(); c.fill();
  c.strokeStyle = "#3d5a30"; c.lineWidth = 4;
  for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(i * 14, -30, i * 22, -60 + Math.abs(i) * 8); c.stroke(); }
  c.restore();
}

function drawRoom(c, cam, t) {
  if (cam === 0) { // HALLWAY — one-point perspective corridor
    wallGradient(c, "#2a3024", "#171b14");
    c.fillStyle = "#343a2a"; c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0); c.lineTo(W * 0.64, H * 0.36); c.lineTo(W * 0.36, H * 0.36); c.closePath(); c.fill();
    c.fillStyle = "#23201a"; c.beginPath(); c.moveTo(0, H); c.lineTo(W, H); c.lineTo(W * 0.64, H * 0.66); c.lineTo(W * 0.36, H * 0.66); c.closePath(); c.fill();
    c.fillStyle = "#2e332a"; c.beginPath(); c.moveTo(W * 0.36, H * 0.36); c.lineTo(W * 0.64, H * 0.36); c.lineTo(W * 0.64, H * 0.66); c.lineTo(W * 0.36, H * 0.66); c.closePath(); c.fill();
    // floor tiles converging
    c.strokeStyle = "rgba(185,173,138,0.13)"; c.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { const x = (i / 8) * W; c.beginPath(); c.moveTo(x, H); c.lineTo(W * 0.36 + (i / 8) * W * 0.28, H * 0.66); c.stroke(); }
    for (let i = 1; i < 5; i++) { const k = i / 5; const y = H - k * (H - H * 0.66); c.beginPath(); c.moveTo(0 + k * W * 0.36 * 0 , y); c.stroke(); }
    // side doors
    drawDoor(c, W * 0.10, H * 0.30, W * 0.13, H * 0.46, "#3a3226", true);
    drawDoor(c, W * 0.77, H * 0.33, W * 0.10, H * 0.38, "#3a3226");
    drawDoor(c, W * 0.44, H * 0.40, W * 0.12, H * 0.26, "#3d352a");
    // ceiling fluorescents
    for (let i = 0; i < 3; i++) {
      const k = i / 3; const y = H * 0.05 + k * H * 0.22; const w = W * (0.16 - k * 0.035);
      const flick = (Math.sin(t * 31 + i) > 0.92) ? 0.35 : 1;
      c.fillStyle = "rgba(214,232,180," + 0.75 * flick + ")"; c.fillRect(W / 2 - w / 2, y, w, 8 - i * 1.5);
    }
    drawClockFace(c, W * 0.52, H * 0.2, 30, t);
    // baseboard sign placeholder area
    c.fillStyle = "#23271d"; c.fillRect(W * 0.73, H * 0.25, W * 0.14, H * 0.1);
    c.strokeStyle = "#55503a"; c.strokeRect(W * 0.73, H * 0.25, W * 0.14, H * 0.1);
    c.fillStyle = "#8a8468"; c.font = "bold 15px Courier New"; c.textAlign = "center"; c.fillText("EXIT", W * 0.8, H * 0.315);
    drawPlant(c, W * 0.4, H * 0.7, 0.9);
  } else if (cam === 1) { // LIVING ROOM
    wallGradient(c, "#33301f", "#1d1c13");
    c.fillStyle = "#26211a"; c.fillRect(0, H * 0.72, W, H * 0.28);
    c.strokeStyle = "rgba(185,173,138,0.08)";
    for (let y = H * 0.74; y < H; y += 14) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    // window with blinds
    c.fillStyle = "#0c1418"; c.fillRect(W * 0.36, H * 0.12, W * 0.26, H * 0.32);
    c.strokeStyle = "#5a5038"; c.lineWidth = 6; c.strokeRect(W * 0.36, H * 0.12, W * 0.26, H * 0.32);
    c.strokeStyle = "rgba(185,173,138,0.35)"; c.lineWidth = 2;
    for (let y = H * 0.14; y < H * 0.43; y += 9) { c.beginPath(); c.moveTo(W * 0.365, y); c.lineTo(W * 0.615, y); c.stroke(); }
    // couch, slightly too long
    c.fillStyle = "#4b3b2c"; rr(c, W * 0.30, H * 0.56, W * 0.42, H * 0.2, 12); c.fill();
    c.fillStyle = "#5a4736"; rr(c, W * 0.32, H * 0.6, W * 0.18, H * 0.1, 8); c.fill(); rr(c, W * 0.52, H * 0.6, W * 0.18, H * 0.1, 8); c.fill();
    c.fillStyle = "#3c2f23"; c.fillRect(W * 0.28, H * 0.6, W * 0.04, H * 0.18); c.fillRect(W * 0.70, H * 0.6, W * 0.04, H * 0.18);
    // TV with static
    c.fillStyle = "#15140f"; c.fillRect(W * 0.2, H * 0.66, W * 0.0 + 0, 0);
    c.fillStyle = "#1b1a14"; c.fillRect(W * 0.76, H * 0.52, W * 0.16, H * 0.2);
    c.fillStyle = "#2a3324"; c.fillRect(W * 0.775, H * 0.535, W * 0.13, H * 0.15);
    drawDoor(c, W * 0.80, H * 0.28, W * 0.12, H * 0.44, "#3a3226", true);
    drawClockFace(c, W * 0.3, H * 0.2, 32, t);
    c.fillStyle = "#23271d"; c.fillRect(W * 0.55, H * 0.17, W * 0.14, H * 0.1);
    c.fillStyle = "#8a8468"; c.font = "bold 13px Courier New"; c.textAlign = "center"; c.fillText("HOME", W * 0.62, H * 0.23);
    drawDoor(c, W * 0.07, H * 0.3, W * 0.11, H * 0.46);
    // lamp
    c.fillStyle = "#b9ad8a"; c.beginPath(); c.moveTo(W * 0.17, H * 0.5); c.lineTo(W * 0.23, H * 0.5); c.lineTo(W * 0.215, H * 0.44); c.lineTo(W * 0.185, H * 0.44); c.closePath(); c.fill();
    c.fillStyle = "#3a3226"; c.fillRect(W * 0.198, H * 0.5, 4, H * 0.2);
  } else if (cam === 2) { // BREAKROOM
    wallGradient(c, "#2c3128", "#1a1e18");
    c.fillStyle = "#2a2820"; c.fillRect(0, H * 0.7, W, H * 0.3);
    c.strokeStyle = "rgba(185,173,138,0.1)";
    for (let x = 0; x < W; x += 48) { c.beginPath(); c.moveTo(x, H * 0.7); c.lineTo(x - 40, H); c.stroke(); }
    // vending machine
    c.fillStyle = "#3b2a26"; c.fillRect(W * 0.66, H * 0.3, W * 0.14, H * 0.42);
    c.fillStyle = "#1a2420"; c.fillRect(W * 0.675, H * 0.33, W * 0.08, H * 0.24);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) { c.fillStyle = ["#8a3a2a", "#b9ad8a", "#4f7070"][(r + k) % 3]; c.fillRect(W * 0.68 + k * W * 0.024, H * 0.345 + r * H * 0.07, W * 0.018, H * 0.05); }
    // counter + coffee
    c.fillStyle = "#4a4332"; c.fillRect(W * 0.24, H * 0.52, W * 0.36, H * 0.06);
    c.fillStyle = "#2e2a20"; c.fillRect(W * 0.24, H * 0.58, W * 0.36, H * 0.14);
    c.fillStyle = "#1a1a16"; c.fillRect(W * 0.3, H * 0.42, W * 0.07, H * 0.1);
    c.fillStyle = "#6a2a1e"; c.fillRect(W * 0.315, H * 0.47, W * 0.04, H * 0.045);
    // table & chairs
    c.fillStyle = "#5a5038"; c.beginPath(); c.ellipse(W * 0.46, H * 0.76, W * 0.14, H * 0.05, 0, 0, Math.PI * 2); c.fill();
    c.fillRect(W * 0.455, H * 0.76, 8, H * 0.14);
    drawChair(c, W * 0.36, H * 0.8, 0.9); drawChair(c, W * 0.57, H * 0.8, 0.9);
    drawDoor(c, W * 0.06, H * 0.28, W * 0.12, H * 0.46, "#3a3226", true);
    drawDoor(c, W * 0.84, H * 0.32, W * 0.1, H * 0.42);
    drawClockFace(c, W * 0.72, H * 0.18, 30, t);
    c.fillStyle = "#d8d0b0"; c.fillRect(W * 0.35, H * 0.18, W * 0.14, H * 0.12);
    c.fillStyle = "#3a3226"; c.font = "bold 12px Courier New"; c.textAlign = "center"; c.fillText("BREAK", W * 0.42, H * 0.235); c.fillText("ROOM", W * 0.42, H * 0.265);
    // fluorescent
    c.fillStyle = "rgba(214,232,180,0.7)"; c.fillRect(W * 0.3, H * 0.04, W * 0.4, 8);
  } else { // MIRROR LAB
    wallGradient(c, "#26302c", "#141b18");
    c.fillStyle = "#1d2420"; c.fillRect(0, H * 0.72, W, H * 0.28);
    // big mirror
    c.fillStyle = "#4a4636"; c.fillRect(W * 0.36, H * 0.16, W * 0.32, H * 0.56);
    const mg = c.createLinearGradient(W * 0.37, H * 0.17, W * 0.67, H * 0.71);
    mg.addColorStop(0, "#3d524c"); mg.addColorStop(0.5, "#2a3a36"); mg.addColorStop(1, "#1d2a27");
    c.fillStyle = mg; c.fillRect(W * 0.375, H * 0.175, W * 0.29, H * 0.53);
    // correct reflection: the lab bench and a camera tripod, no person
    c.fillStyle = "rgba(185,173,138,0.18)"; c.fillRect(W * 0.40, H * 0.52, W * 0.24, H * 0.04);
    c.strokeStyle = "rgba(200,220,200,0.25)"; c.lineWidth = 3;
    c.beginPath(); c.moveTo(W * 0.52, H * 0.36); c.lineTo(W * 0.49, H * 0.52); c.moveTo(W * 0.52, H * 0.36); c.lineTo(W * 0.55, H * 0.52); c.stroke();
    c.fillStyle = "rgba(255,255,255,0.06)"; c.beginPath(); c.moveTo(W * 0.38, H * 0.7); c.lineTo(W * 0.52, H * 0.18); c.lineTo(W * 0.58, H * 0.18); c.lineTo(W * 0.42, H * 0.7); c.closePath(); c.fill();
    // bench in foreground
    c.fillStyle = "#3a4038"; c.fillRect(W * 0.2, H * 0.74, W * 0.6, H * 0.05);
    c.fillStyle = "#262b26"; c.fillRect(W * 0.22, H * 0.79, W * 0.56, H * 0.14);
    for (let i = 0; i < 4; i++) { c.fillStyle = ["#7a9a6a", "#b9ad8a", "#6a8a9a", "#9a7a6a"][i]; c.fillRect(W * 0.26 + i * W * 0.12, H * 0.69, W * 0.025, H * 0.05); }
    drawDoor(c, W * 0.08, H * 0.3, W * 0.12, H * 0.44, "#333a34", true);
    drawDoor(c, W * 0.25, H * 0.34, W * 0.09, H * 0.4);
    drawClockFace(c, W * 0.5, H * 0.1, 24, t);
    c.fillStyle = "#d8d0b0"; c.fillRect(W * 0.78, H * 0.22, W * 0.13, H * 0.12);
    c.fillStyle = "#2a2a22"; c.font = "bold 12px Courier New"; c.textAlign = "center"; c.fillText("LAB 04", W * 0.845, H * 0.29);
    c.fillStyle = "rgba(214,232,180,0.65)"; c.fillRect(W * 0.2, H * 0.04, W * 0.6, 7);
  }
}

// ---------- anomalies ----------
function drawHand(c, x, y, s, t) {
  c.save(); c.translate(x, y); c.scale(s, s);
  const wave = Math.sin(t * 3) * 0.25;
  c.rotate(wave * 0.3);
  c.fillStyle = "#c9b79a";
  c.strokeStyle = "#5a4a38"; c.lineWidth = 2;
  // palm, too long
  c.beginPath(); c.ellipse(0, 20, 30, 44, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  // seven fingers of uneven length
  const lens = [70, 92, 60, 100, 78, 55, 84];
  for (let i = 0; i < 7; i++) {
    const fx = -36 + i * 12;
    const sway = Math.sin(t * 4 + i) * 3;
    c.save(); c.translate(fx, -8); c.rotate((i - 3) * 0.12 + sway * 0.01);
    c.fillStyle = i === 4 ? "#bfa98a" : "#c9b79a";
    rr(c, -5, -lens[i], 10, lens[i] + 14, 5); c.fill(); c.stroke();
    c.fillStyle = "#8a7560"; c.fillRect(-3, -lens[i] + 4, 6, 3);
    // extra knuckle lines
    c.strokeStyle = "rgba(90,74,56,0.6)"; c.beginPath(); c.moveTo(-4, -lens[i] * 0.5); c.lineTo(4, -lens[i] * 0.5); c.stroke();
    c.strokeStyle = "#5a4a38";
    c.restore();
  }
  // thumb on the wrong side, bent backwards
  c.save(); c.translate(30, 30); c.rotate(1.2);
  c.fillStyle = "#c9b79a"; rr(c, -6, -50, 12, 54, 6); c.fill(); c.stroke();
  c.restore();
  c.restore();
}

function drawMeltingClock(c, x, y, s, t) {
  c.save(); c.translate(x, y); c.scale(s * 1.08, s * 1.08);
  const drip = Math.sin(t * 2) * 4;
  // drips hanging below the rim (drawn first so the rim stays a clean circle)
  c.fillStyle = "#cfc7a6";
  const drips = [[-26, 34], [-8, 52 + drip], [12, 42], [28, 30]];
  for (const [dx, len] of drips) {
    c.beginPath();
    c.moveTo(dx - 6, 26);
    c.quadraticCurveTo(dx - 5, 26 + len, dx, 30 + len);
    c.quadraticCurveTo(dx + 5, 26 + len, dx + 6, 26);
    c.closePath(); c.fill();
    c.strokeStyle = "#2a2618"; c.lineWidth = 2; c.stroke();
  }
  c.beginPath(); c.ellipse(-8, 92 + drip, 3.5, 6, 0, 0, Math.PI * 2); c.fill();
  // clock body: still clearly a circle
  c.fillStyle = "#ddd5b4";
  c.beginPath(); c.arc(0, 0, 46, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#2a2618"; c.lineWidth = 5; c.stroke();
  c.strokeStyle = "rgba(42,38,24,0.45)"; c.lineWidth = 1.5;
  c.beginPath(); c.arc(0, 0, 39, 0, Math.PI * 2); c.stroke();
  // 14 smeared numerals
  c.fillStyle = "#221e12"; c.font = "bold 12px Courier New"; c.textAlign = "center"; c.textBaseline = "middle";
  for (let i = 1; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 2 - Math.PI / 2;
    c.save(); c.translate(Math.cos(a) * 31, Math.sin(a) * 31 + (i % 5 === 0 ? 3 : 0)); c.rotate(Math.sin(i * 2.3) * 0.45);
    c.fillText(String(i), 0, 0);
    c.restore();
  }
  c.textBaseline = "alphabetic";
  // sagging hands
  c.strokeStyle = "#1a1810"; c.lineWidth = 3.5;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(6, 10, 3, 24); c.stroke();
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-12, 4, -22, 12); c.stroke();
  c.fillStyle = "#1a1810"; c.beginPath(); c.arc(0, 0, 3.5, 0, Math.PI * 2); c.fill();
  c.restore();
}

function drawSign(c, x, y, s, text) {
  c.save(); c.translate(x, y); c.scale(s, s); c.rotate(-0.03);
  const words = text.split(" ");
  const half = Math.ceil(words.length / 2);
  const lines = [words.slice(0, half).join(" "), words.slice(half).join(" ")];
  c.font = "bold 17px Courier New";
  const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 26;
  c.fillStyle = "#d8d0b0"; c.fillRect(-w / 2, -30, w, 60);
  c.strokeStyle = "#3a3226"; c.lineWidth = 3; c.strokeRect(-w / 2, -30, w, 60);
  c.fillStyle = "#2a2618"; c.textAlign = "center";
  lines.forEach((l, i) => {
    c.save(); c.translate((i % 2) * 5 - 2, -6 + i * 22); c.transform(1, 0, (i ? -0.12 : 0.08), 1, 0, 0);
    c.fillText(l, 0, 0);
    c.restore();
  });
  c.fillStyle = "rgba(42,38,24,0.28)"; c.fillRect(-w / 2 + 8, 20, w * 0.45, 4);
  c.fillStyle = "rgba(185,173,138,0.6)"; c.fillRect(-w / 2 - 4, -36, 18, 8); c.fillRect(w / 2 - 14, 26, 18, 8);
  c.restore();
}

function drawMannequin(c, x, y, s, stage, t) {
  const grow = 1 + stage * 0.38;
  c.save(); c.translate(x, y + stage * 14); c.scale(s * grow, s * grow);
  const sway = Math.sin(t * 1.3) * 1.5;
  // legs too thin
  c.strokeStyle = "#bdb39a"; c.lineWidth = 9;
  c.beginPath(); c.moveTo(-10, 60); c.lineTo(-12, 130); c.moveTo(10, 60); c.lineTo(13, 130); c.stroke();
  // torso
  c.fillStyle = "#cfc5ab";
  c.beginPath(); c.moveTo(-26, -30); c.lineTo(26, -30); c.lineTo(20, 64); c.lineTo(-20, 64); c.closePath(); c.fill();
  c.strokeStyle = "#6e6650"; c.lineWidth = 2; c.stroke();
  // arms, one too long
  c.strokeStyle = "#cfc5ab"; c.lineWidth = 10;
  c.beginPath(); c.moveTo(-24, -24); c.lineTo(-34, 50); c.stroke();
  c.beginPath(); c.moveTo(24, -24); c.lineTo(36, 40 + stage * 18); c.stroke();
  // neck too long
  c.fillStyle = "#cfc5ab"; c.fillRect(-6, -58, 12, 30);
  // head
  c.save(); c.translate(sway, -84);
  c.fillStyle = "#d8cfb6"; c.beginPath(); c.ellipse(0, 0, 24, 31, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = "#6e6650"; c.stroke();
  // eyes: blank, slightly mismatched
  c.fillStyle = "#1a1a16";
  c.beginPath(); c.ellipse(-9, -6, 3.5, 4.5, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(9, -7, 4.5, 3, 0, 0, Math.PI * 2); c.fill();
  // smile too wide, with teeth
  c.strokeStyle = "#3a1a14"; c.lineWidth = 2.5;
  c.beginPath(); c.arc(0, 4, 17, 0.15, Math.PI - 0.15); c.stroke();
  c.fillStyle = "#efe8d0";
  c.beginPath(); c.arc(0, 4, 16, 0.2, Math.PI - 0.2); c.lineTo(-15, 8); c.closePath(); c.fill();
  c.strokeStyle = "rgba(58,26,20,0.6)"; c.lineWidth = 1;
  for (let i = -12; i <= 12; i += 4) { c.beginPath(); c.moveTo(i, 6); c.lineTo(i, 12); c.stroke(); }
  if (stage >= 2) { // eyes open into dark sockets as it approaches
    c.fillStyle = "#050505";
    c.beginPath(); c.ellipse(-9, -6, 6, 7, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(9, -7, 7, 6, 0, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  c.restore();
}

// WALL CRAWLER — a many-limbed shape clinging to the wall/ceiling seam, head twisted toward the lens.
function drawCrawler(c, x, y, s, creep, t) {
  const grow = 1 + creep * 0.22;
  c.save(); c.translate(x, y + creep * 10); c.scale(s * grow, s * grow);
  const twitch = Math.sin(t * 17) > 0.6 ? 3 : 0;
  c.strokeStyle = "#8f8770"; c.lineWidth = 4; c.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    const a = -0.4 - i * 0.35;
    c.beginPath(); c.moveTo(-14, -4); c.quadraticCurveTo(-40 - i * 8, -30 + i * 14 + twitch, -70 - i * 6, -10 + i * 22); c.stroke();
    c.beginPath(); c.moveTo(14, -4); c.quadraticCurveTo(40 + i * 8, -30 + i * 14 - twitch, 70 + i * 6, -10 + i * 22); c.stroke();
  }
  c.fillStyle = "#a89f86";
  c.beginPath(); c.ellipse(0, 6, 26, 16, 0.1, 0, Math.PI * 2); c.fill();
  c.save(); c.translate(0, 22); c.rotate(0.5 + Math.sin(t * 2.1) * 0.08);
  c.fillStyle = "#cfc6aa"; c.beginPath(); c.ellipse(0, 0, 15, 20, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#050505";
  c.beginPath(); c.ellipse(-6, -3, 3.5, 5, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(6, -3, 3.5, 5, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#1a0c0a"; c.beginPath(); c.ellipse(0, 10, 4, 6 + creep, 0, 0, Math.PI * 2); c.fill();
  c.restore();
  c.restore();
}

// TALL STATIC WATCHER — an impossibly tall, thin silhouette made of TV static standing in a doorway.
function drawWatcher(c, x, y, s, creep, t) {
  const grow = 1 + creep * 0.2;
  c.save(); c.translate(x, y + 40); c.scale(s * grow, s * grow);
  c.fillStyle = "#0a0b09";
  c.fillRect(-9, -150, 18, 150);
  c.beginPath(); c.ellipse(0, -160, 11, 15, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#0a0b09"; c.lineWidth = 5;
  c.beginPath(); c.moveTo(-7, -130); c.lineTo(-16, -40); c.moveTo(7, -130); c.lineTo(17, -36); c.stroke();
  // static speckles inside the silhouette
  for (let i = 0; i < 70; i++) {
    const px = (Math.random() - 0.5) * 18, py = -170 + Math.random() * 170;
    c.fillStyle = Math.random() > 0.5 ? "rgba(220,230,200,0.55)" : "rgba(120,120,110,0.35)";
    c.fillRect(px, py, 2, 2);
  }
  c.fillStyle = creep >= 2 ? "#f0d9a0" : "rgba(240,217,160,0.55)";
  c.fillRect(-6, -164, 3, 2); c.fillRect(3, -164, 3, 2);
  c.restore();
}

// SHIFTED FRAME & SHADOW — a picture frame hung slightly crooked whose shadow falls the wrong way.
function drawShiftedFrame(c, x, y, s, t) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = "rgba(0,0,0,0.38)";
  c.save(); c.translate(14, -12); c.rotate(-0.12); c.fillRect(-26, -22, 52, 44); c.restore(); // shadow cast upward
  c.rotate(0.16);
  c.strokeStyle = "#6b5a3a"; c.lineWidth = 5; c.strokeRect(-26, -22, 52, 44);
  c.fillStyle = "#2b3026"; c.fillRect(-23, -19, 46, 38);
  c.fillStyle = "#4a5240"; c.beginPath(); c.moveTo(-20, 16); c.lineTo(-6, -4); c.lineTo(4, 8); c.lineTo(12, -2); c.lineTo(22, 16); c.closePath(); c.fill();
  c.restore();
}

function drawExtraDoor(c, x, y, s) {
  c.save(); c.translate(x, y); c.scale(s, s); c.rotate(0.08);
  c.fillStyle = "#15120c"; c.fillRect(-40, -80, 80, 160);
  c.fillStyle = "#5a2e22"; c.fillRect(-34, -74, 68, 150);
  c.strokeStyle = "rgba(0,0,0,0.5)"; c.lineWidth = 2;
  c.strokeRect(-26, -64, 52, 56); c.strokeRect(-26, 0, 52, 64);
  c.fillStyle = "#b9a45a"; c.beginPath(); c.arc(-22, 4, 5, 0, Math.PI * 2); c.fill(); // knob on hinge side
  c.fillStyle = "#d8d0b0"; c.fillRect(-16, -50, 32, 12);
  c.fillStyle = "#2a2618"; c.font = "bold 8px Courier New"; c.textAlign = "center"; c.fillText("D00R", 0, -41);
  c.restore();
}

function drawUpsideFurniture(c, x, y, s, t) {
  c.save(); c.translate(x, y + Math.sin(t * 1.7) * 3); c.scale(s, s);
  drawChair(c, 0, 0, 1.3, true);
  // sofa cushion stuck to ceiling side
  c.fillStyle = "#5a4736"; rr(c, -50, 36, 40, 16, 5); c.fill();
  c.restore();
}

function drawWrongMirror(c, x, y, s, t) {
  c.save(); c.translate(x, y); c.scale(s * 1.05, s * 1.05);
  // a figure that is NOT in the room, facing the camera, smiling, with three arms
  c.fillStyle = "#0d1210";
  c.beginPath(); c.moveTo(-40, 92); c.quadraticCurveTo(-36, -14, 0, -20); c.quadraticCurveTo(36, -14, 40, 92); c.closePath(); c.fill();
  c.fillStyle = "#cfc6aa";
  c.beginPath(); c.ellipse(0, -48, 24, 30, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#4a4436"; c.lineWidth = 2; c.stroke();
  c.fillStyle = "#050505";
  c.beginPath(); c.ellipse(-9, -52, 5, 6.5, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(9, -52, 5, 6.5, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#3a1a14"; c.lineWidth = 2.5;
  c.beginPath(); c.arc(0, -42, 16, 0.15, Math.PI - 0.15); c.stroke();
  c.strokeStyle = "#0d1210"; c.lineWidth = 9; c.lineCap = "round";
  const w = Math.sin(t * 2) * 5;
  c.beginPath(); c.moveTo(-32, -4); c.lineTo(-62, -46 + w); c.stroke();
  c.beginPath(); c.moveTo(32, -4); c.lineTo(62, -50 - w); c.stroke();
  c.beginPath(); c.moveTo(30, 20); c.lineTo(66, 6 + w); c.stroke();
  // pale hands
  c.fillStyle = "#cfc6aa";
  for (const [hx, hy] of [[-64, -50 + w], [64, -54 - w], [69, 5 + w]]) { c.beginPath(); c.arc(hx, hy, 7, 0, Math.PI * 2); c.fill(); }
  c.restore();
}

function drawAnomaly(c, a, t) {
  c.save();
  if (!isCreature(a)) {
    // Subtle anomalies: slightly lower contrast and a touch smaller so each feed needs a real inspection.
    c.globalAlpha = 0.8;
  }
  drawAnomalyInner(c, a, t);
  c.restore();
}

function drawAnomalyInner(c, a, t) {
  const x = a.x * W, y = a.y * H;
  const s = W / 960 * (isCreature(a) ? 1 : 0.9);
  if (a.type === "hand") drawHand(c, x, y, s * 0.95, t);
  else if (a.type === "clock") drawMeltingClock(c, x, y, s * 1.0, t);
  else if (a.type === "sign") drawSign(c, x, y, s * 1.05, SIGN_TEXTS[a.variant % SIGN_TEXTS.length]);
  else if (a.type === "mannequin") drawMannequin(c, x, y - 40, s * 0.95, Math.floor(a.creep || 0), t);
  else if (a.type === "crawler") drawCrawler(c, x, y, s, a.creep || 0, t);
  else if (a.type === "watcher") drawWatcher(c, x, y, s, a.creep || 0, t);
  else if (a.type === "frame") drawShiftedFrame(c, x, y, s, t);
  else if (a.type === "door") drawExtraDoor(c, x, y, s);
  else if (a.type === "furniture") drawUpsideFurniture(c, x, y + 4, s * 1.15, t);
  else if (a.type === "mirror") drawWrongMirror(c, x, y, s * 1.1, t);
}

function drawLock(c, a, t) {
  const x = a.x * W, y = a.y * H;
  const r = a.r * W * (isCreature(a) ? 1 + (a.creep || 0) * 0.18 : 1) + 14;
  c.save();
  c.strokeStyle = "#f0d9a0"; c.lineWidth = 3; c.setLineDash([10, 6]);
  c.lineDashOffset = -t * 30;
  c.strokeRect(x - r, y - r * 0.9, r * 2, r * 1.8);
  c.setLineDash([]);
  c.fillStyle = "#f0d9a0"; c.font = "bold 14px Courier New"; c.textAlign = "left";
  c.fillText("LOCKED: " + ANOMALY_TYPES[a.type].label, x - r, y - r * 0.9 - 8);
  c.restore();
}

function drawCreatureTag(c, a, sim, t) {
  const x = a.x * W, y = a.y * H;
  const creep = a.creep || 0;
  c.save();
  c.font = "bold 13px Courier New"; c.textAlign = "center";
  const label = "CREATURE · " + ANOMALY_TYPES[a.type].label;
  const yy = Math.min(H - 44, y + a.r * H * 1.4 + 26 + creep * 8);
  c.fillStyle = "rgba(8,6,4,0.7)";
  const w = c.measureText(label).width + 14;
  c.fillRect(x - w / 2, yy - 14, w, 34);
  c.fillStyle = a.skipped ? "#f0a35a" : "#e8dcb4";
  c.fillText(label, x, yy);
  // approach pips (stage 0..4)
  for (let i = 0; i < 4; i++) {
    c.fillStyle = creep >= i + 1 || (creep > i && creep < i + 1) ? (creep >= 3 ? "#e0644a" : "#d9a441") : "rgba(200,190,160,0.25)";
    const pw = 14;
    c.fillRect(x - 32 + i * 17, yy + 6, pw, 5);
    if (creep > i && creep < i + 1) { c.fillStyle = "rgba(0,0,0,0.45)"; c.fillRect(x - 32 + i * 17 + pw * (creep - i), yy + 6, pw * (1 - (creep - i)), 5); }
  }
  if (a.skipped && Math.floor(t * 3) % 2) {
    c.fillStyle = "#e0644a"; c.fillText("SKIPPED — IT IS COMING", x, yy - 18);
  } else if (!sim.eyeLock) {
    c.fillStyle = "rgba(240,217,160,0.8)"; c.fillText("HOLD EYE-LOCK", x, yy - 18);
  }
  c.restore();
}

function drawEyeLock(c, a, progress, t) {
  const x = a.x * W, y = a.y * H - (a.type === "watcher" ? 30 : 0);
  const R = 70;
  c.save();
  c.strokeStyle = "rgba(240,217,160,0.35)"; c.lineWidth = 6;
  c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = "#f0d9a0"; c.lineWidth = 6;
  c.beginPath(); c.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress)); c.stroke();
  // eye glyph
  c.strokeStyle = "#f0d9a0"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x - 22, y - R - 16); c.quadraticCurveTo(x, y - R - 32, x + 22, y - R - 16); c.quadraticCurveTo(x, y - R, x - 22, y - R - 16); c.stroke();
  c.fillStyle = "#f0d9a0"; c.beginPath(); c.arc(x, y - R - 16, 5, 0, Math.PI * 2); c.fill();
  c.font = "bold 14px Courier New"; c.textAlign = "center";
  c.fillText("EYE-LOCK " + Math.round(Math.min(1, progress) * 100) + "%", x, y + R + 22);
  c.restore();
}

function drawFeedOverlay(c, sim, t) {
  const cam = CAMERAS[sim.camera];
  c.fillStyle = "rgba(200,230,170,0.85)"; c.font = "bold 18px Courier New"; c.textAlign = "left";
  c.fillText(cam.code + "  " + cam.name, 22, 34);
  const secs = Math.floor(sim.time);
  const hh = String(2 + Math.floor(secs / 3600)).padStart(2, "0");
  c.textAlign = "right";
  c.fillText(hh + ":" + String(Math.floor(secs / 60) % 60).padStart(2, "0") + ":" + String(secs % 60).padStart(2, "0") + " AM", W - 22, 34);
  c.textAlign = "left";
  c.fillStyle = Math.floor(t * 2) % 2 ? "rgba(220,80,60,0.9)" : "rgba(220,80,60,0.3)";
  c.fillText("● REC", 22, H - 20);
  c.fillStyle = "rgba(200,230,170,0.6)"; c.textAlign = "right";
  c.fillText("MODEL v0.04", W - 22, H - 20);
  // noise grain
  c.globalAlpha = 0.06 + sim.drift / 600;
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * W, y = Math.random() * H;
    c.fillStyle = Math.random() > 0.5 ? "#dfe8c8" : "#000";
    c.fillRect(x, y, 2, 2);
  }
  c.globalAlpha = 1;
  // VHS tracking band
  const band = ((t * 60) % (H + 80)) - 40;
  c.fillStyle = "rgba(220,230,200,0.07)"; c.fillRect(0, band, W, 10 + sim.drift / 8);
}

function render(t) {
  const sim = state.sim;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if (!sim) {
    drawRoom(ctx, 0, t);
    drawFeedOverlay(ctx, { camera: 0, time: 0, drift: 0 }, t);
    ctx.restore();
    return;
  }
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  const drift = sim.drift;
  // chromatic aberration via offset tinted redraws at high drift
  drawRoom(ctx, sim.camera, t);
  for (const a of sim.anomalies) if (a.cam === sim.camera) drawAnomaly(ctx, a, t);
  if (drift > 40) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = Math.min(0.35, (drift - 40) / 160);
    ctx.drawImage(canvas, 3 + drift / 25, 0);
    ctx.restore();
  }
  const locked = sim.anomalies.find((a) => a.id === sim.selectedId && a.cam === sim.camera);
  if (locked) drawLock(ctx, locked, t);
  for (const a of sim.anomalies) if (a.cam === sim.camera && isCreature(a)) drawCreatureTag(ctx, a, sim, t);
  if (sim.eyeLock && sim.eyeTargetId !== null) {
    const c = sim.anomalies.find((a) => a.id === sim.eyeTargetId);
    if (c) drawEyeLock(ctx, c, sim.eyeHold / EYELOCK_HOLD, t);
  }
  if (sim.eyeLock && sim.eyeTargetId !== null || sim.driftFreeze > 0) {
    ctx.fillStyle = "rgba(240,217,160,0.9)"; ctx.font = "bold 15px Courier New"; ctx.textAlign = "center";
    ctx.fillText("◉ DRIFT FROZEN · EYE-LOCK", W / 2, 60);
    ctx.textAlign = "left";
  }
  drawFeedOverlay(ctx, sim, t);
  if (state.switchFlash > 0) { ctx.fillStyle = "rgba(220,230,210," + state.switchFlash * 0.8 + ")"; ctx.fillRect(0, 0, W, H); }
  if (state.purgeFlash > 0) { ctx.fillStyle = "rgba(240,217,160," + state.purgeFlash * 0.5 + ")"; ctx.fillRect(0, 0, W, H); }
  if (state.staticBurst > 0) {
    ctx.globalAlpha = Math.min(0.85, state.staticBurst);
    for (let y = 0; y < H; y += 4) {
      ctx.fillStyle = Math.random() > 0.5 ? "rgba(210,220,200,0.7)" : "rgba(10,12,10,0.7)";
      ctx.fillRect(Math.random() * 40 - 20, y, W, 3);
    }
    ctx.globalAlpha = 1;
  }
  if (sim.gaslight.active && !sim.venting) {
    ctx.fillStyle = "rgba(217,164,65,0.08)"; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

// ---------- HUD ----------
function record(ev) { if (state.sim) state.inputs.push({ k: state.sim.tick, ...ev }); }

function switchCam(cam) {
  const sim = state.sim;
  if (!sim || sim.status !== "playing") return;
  if (cam === sim.camera) return;
  record({ a: "cam", v: cam });
  setCamera(sim, cam);
  state.switchFlash = 1; state.staticBurst = 0.7;
  staticBurst(0.8);
  if (sim.status !== "playing") finish();
  updateHud();
}

function tapAt(clientX, clientY) {
  const sim = state.sim;
  if (!sim || sim.status !== "playing") return;
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  record({ a: "tap", x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
  const hit = tapFeed(sim, x, y);
  if (hit) tone(520, 0.08, "square", 0.06);
  updateHud();
  return hit;
}

function doPurge() {
  const sim = state.sim;
  if (!sim || sim.status !== "playing") return;
  record({ a: "purge" });
  const r = purge(sim);
  if (r.ok) { purgeSound(); state.purgeFlash = 1; state.staticBurst = 0.5; }
  else { tone(140, 0.2, "sawtooth", 0.08); state.shake = 6; }
  if (sim.status !== "playing") finish();
  updateHud();
}

function eyeLock(on) {
  const sim = state.sim;
  if (!sim || sim.status !== "playing") return;
  if (sim.eyeLock === Boolean(on)) return;
  record({ a: "eye", v: Boolean(on) });
  setEyeLock(sim, on);
  if (on) tone(300, 0.1, "sine", 0.05, 200);
  updateHud();
}

function vent(on) {
  const sim = state.sim;
  if (!sim || sim.status !== "playing") return;
  if (sim.venting === on) return;
  record({ a: "vent", v: on });
  setVent(sim, on);
  if (on) staticBurst(0.3);
  updateHud();
}

function updateHud() {
  const sim = state.sim;
  if (!sim) return;
  const cam = CAMERAS[sim.camera];
  $("feed-label").textContent = cam.code + " · " + cam.name;
  const secs = Math.floor(sim.time);
  $("feed-clock").textContent = "0" + (2 + Math.floor(secs / 3600)) + ":" + String(Math.floor(secs / 60) % 60).padStart(2, "0") + ":" + String(secs % 60).padStart(2, "0");
  document.querySelectorAll(".cam").forEach((b) => b.classList.toggle("active", Number(b.dataset.cam) === sim.camera));
  for (let i = 0; i < 4; i++) {
    const flag = document.querySelector('.cam-flag[data-flag="' + i + '"]');
    const list = sim.anomalies.filter((a) => a.cam === i);
    // flags only hint after an anomaly has lingered — the moderator still has to look
    const lingering = list.some((a) => a.age > 6 && !isCreature(a));
    flag.className = "cam-flag" + (lingering ? " alert" : "");
  }
  // Fair channel tell: a skipped creature accelerating on an unwatched feed flickers its camera tab amber/red.
  const creeping = creepingFeeds(sim);
  document.querySelectorAll(".cam").forEach((b) => {
    const i = Number(b.dataset.cam);
    const c = creeping.find((x) => x.cam === i);
    b.classList.toggle("creeping", Boolean(c));
    b.classList.toggle("late", Boolean(c && c.stage >= 2.5));
    if (c) {
      const flag = document.querySelector('.cam-flag[data-flag="' + i + '"]');
      flag.className = "cam-flag creep";
      b.setAttribute("aria-label", CAMERAS[i].code + " creature creeping, stage " + c.stage.toFixed(1) + " of 4");
    } else b.removeAttribute("aria-label");
  });
  proximityHum(creeping, sim.camera);
  const creatureHere = sim.anomalies.find((a) => isCreature(a) && a.cam === sim.camera);
  const eyeBtn = $("btn-eye");
  eyeBtn.classList.toggle("ready", Boolean(creatureHere) && !sim.eyeLock);
  eyeBtn.classList.toggle("held", sim.eyeLock && sim.eyeTargetId !== null);
  $("eye-fill").style.width = Math.round(Math.min(1, sim.eyeHold / EYELOCK_HOLD) * 100) + "%";
  $("eye-state").textContent = sim.eyeLock && sim.eyeTargetId !== null ? "LOCKING " + Math.round(Math.min(1, sim.eyeHold / EYELOCK_HOLD) * 100) + "%"
    : creatureHere ? "HOLD ON " + ANOMALY_TYPES[creatureHere.type].label : "NO CREATURE ON THIS FEED";
  const d = Math.round(sim.drift);
  $("drift-fill").style.width = d + "%";
  $("drift-fill").className = "meter-fill" + (d >= 75 ? " crit" : d >= 45 ? " hot" : "");
  $("drift-val").textContent = d + "%";
  const dur = sim.config.duration;
  $("shift-timer").textContent = Number.isFinite(dur) ? "SHIFT " + Math.max(0, Math.ceil(dur - sim.time)) + "s" : "SURVIVED " + secs + "s";
  const locked = sim.anomalies.find((a) => a.id === sim.selectedId);
  $("btn-purge").classList.toggle("armed", Boolean(locked));
  $("purge-state").textContent = locked ? (isCreature(locked) ? "CREATURE · HOLD EYE-LOCK" : "LOCKED · " + ANOMALY_TYPES[locked.type].label) : "NO TARGET LOCKED";
  $("cool-fill").style.width = Math.round(sim.cooling) + "%";
  $("btn-vent").classList.toggle("held", sim.venting);
  $("btn-vent").classList.toggle("needed", sim.gaslight.active && !sim.venting);
  $("gas-flag").hidden = !sim.gaslight.active;
  $("ticker-panel").classList.toggle("gas", sim.gaslight.active);
  $("stat-purged").textContent = String(sim.purged);
  $("stat-combo").textContent = "x" + sim.combo;
  $("stat-score").textContent = String(Math.round(sim.score));
  const term = $("app");
  term.classList.toggle("drift-high", d >= 50);
  term.classList.toggle("drift-crit", d >= 80);
  const ol = $("ticker");
  const lines = sim.log.slice(-7);
  ol.innerHTML = "";
  for (const l of lines) {
    const li = document.createElement("li");
    li.className = l.kind;
    li.textContent = l.text;
    ol.appendChild(li);
  }
}

// ---------- shift lifecycle ----------
function currentConfig() {
  return getShiftConfig({ mode: state.mode, night: state.night, date: state.date, seed: state.seed });
}

function showBoot() {
  state.running = false;
  $("boot").hidden = false;
  $("result").hidden = true;
  const cfg = currentConfig();
  $("btn-start").textContent = state.mode === "shift" ? "BEGIN NIGHT " + state.night : state.mode === "daily" ? "BEGIN DAILY" : "BEGIN ENDLESS";
  state.sim = createShift(cfg);
  updateHud();
}

function startShift() {
  unlockAudio();
  state.sim = createShift(currentConfig());
  state.inputs = [];
  state.running = true;
  state.submitted = false;
  state.acc = 0;
  state.last = performance.now();
  $("boot").hidden = true;
  $("result").hidden = true;
  staticBurst(1);
  updateHud();
}

async function finish() {
  const sim = state.sim;
  if (!sim || state.submitted) return;
  state.submitted = true;
  state.running = false;
  if (sim.status === "lost") { stinger(); state.staticBurst = 1; state.shake = 14; }
  else tone(660, 0.5, "triangle", 0.1);
  const localReport = buildIncidentReport(sim, { streak: state.progress.streak || 0 });
  state.report = localReport;
  const sc = scoreShift(sim);
  if (state.mode === "shift" && sim.status === "won") {
    state.progress.nights[state.night] = Math.max(state.progress.nights[state.night] || 0, sc.stars);
  }
  if (state.mode === "daily" && sim.status === "won") {
    state.progress.daily = state.progress.daily || {};
    if (!state.progress.daily[state.date]) {
      state.progress.daily[state.date] = sc.stars;
      state.progress.streak = (state.progress.streak || 0) + 1;
    }
  }
  saveLocal(state.progress);
  const body = { expectedRevision: state.revision, mode: state.mode, night: state.night, date: state.date, seed: state.seed, inputs: state.inputs };
  try {
    let { res, data } = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && data && Number.isInteger(data.currentRevision)) {
      body.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    }
    if (data && Number.isInteger(data.revision)) state.revision = data.revision;
    if (res.ok && data && data.authoritative && typeof data.report === "string") state.report = data.report;
    if (data && data.state && data.state.daily && Number.isInteger(data.state.daily.streak)) state.progress.streak = Math.max(state.progress.streak, data.state.daily.streak);
  } catch {}
  recomputeUnlock();
  renderNights();
  updateStreak();
  showResult();
}

function showResult() {
  const sim = state.sim;
  const box = $("result");
  box.hidden = false;
  box.classList.toggle("lost", sim.status === "lost");
  $("result-title").textContent = sim.status === "won" ? "SHIFT CLEARED" : sim.endReason === "creature" || sim.endReason === "mannequin" ? "IT REACHED THE LENS" : "DRIFT 100% · BREACH";
  $("report").textContent = state.report;
  const again = $("btn-again");
  if (state.mode === "shift" && sim.status === "won" && state.night < 5) again.textContent = "NEXT NIGHT";
  else if (sim.status === "won") again.textContent = "MODERATE AGAIN";
  else again.textContent = "RETRY SHIFT";
}

function nextShift() {
  const sim = state.sim;
  if (state.mode === "shift" && sim && sim.status === "won" && state.night < 5) state.night++;
  renderNights();
  startShift();
}

// ---------- loop ----------
function frame(now) {
  const dtReal = Math.min(0.1, (now - (state.last || now)) / 1000);
  state.last = now;
  const sim = state.sim;
  if (state.running && sim && sim.status === "playing") {
    state.acc += dtReal;
    let guard = 0;
    while (state.acc >= DT && guard++ < 10) {
      const beforeGas = sim.gaslight.active;
      const beforeCount = sim.anomalies.length;
      stepShift(sim);
      if (!beforeGas && sim.gaslight.active) { whisper(); }
      if (sim.anomalies.length > beforeCount) staticBurst(0.4);
      state.acc -= DT;
      if (sim.status !== "playing") { finish(); break; }
    }
    updateHud();
  }
  state.switchFlash = Math.max(0, state.switchFlash - dtReal * 5);
  state.purgeFlash = Math.max(0, state.purgeFlash - dtReal * 4);
  state.staticBurst = Math.max(0, state.staticBurst - dtReal * 2.5);
  state.shake = Math.max(0, state.shake - dtReal * 30);
  render(now / 1000);
  audioTick(sim ? sim.drift : 0, Boolean(state.running));
  requestAnimationFrame(frame);
}

// ---------- input wiring ----------
let canvasEyePointer = null;
canvas.addEventListener("pointerdown", (e) => {
  unlockAudio();
  const hit = tapAt(e.clientX, e.clientY);
  if (hit && isCreature(hit)) {
    canvasEyePointer = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    eyeLock(true);
  }
});
const releaseCanvasEye = (e) => {
  if (canvasEyePointer === null || (e && e.pointerId !== undefined && e.pointerId !== canvasEyePointer)) return;
  canvasEyePointer = null;
  eyeLock(false);
};
["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => canvas.addEventListener(ev, releaseCanvasEye));
document.querySelectorAll(".cam").forEach((b) => b.addEventListener("click", () => { unlockAudio(); switchCam(Number(b.dataset.cam)); }));
$("btn-purge").addEventListener("click", () => { unlockAudio(); doPurge(); });
const eyeBtn = $("btn-eye");
eyeBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); try { eyeBtn.setPointerCapture(e.pointerId); } catch {} eyeLock(true); });
["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => eyeBtn.addEventListener(ev, () => eyeLock(false)));
eyeBtn.addEventListener("contextmenu", (e) => e.preventDefault());
const ventBtn = $("btn-vent");
ventBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); vent(true); });
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => ventBtn.addEventListener(ev, () => vent(false)));
$("btn-start").addEventListener("click", startShift);
$("btn-again").addEventListener("click", nextShift);
$("btn-mute").addEventListener("click", () => { unlockAudio(); setMuted(!audio.muted); });
$("shareBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(state.report); $("shareBtn").textContent = "COPIED"; }
  catch { $("shareBtn").textContent = "SELECT & COPY"; }
  setTimeout(() => { $("shareBtn").textContent = "COPY INCIDENT REPORT"; }, 1500);
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  document.querySelectorAll(".mode").forEach((x) => x.classList.toggle("active", x === b));
  $("nights-panel").hidden = state.mode !== "shift";
  $("daily-panel").hidden = state.mode !== "daily";
  $("daily-date").textContent = state.date;
  showBoot();
}));
window.addEventListener("keydown", (e) => {
  if (e.repeat && e.code !== "Space") return;
  if (["1", "2", "3", "4"].includes(e.key)) switchCam(Number(e.key) - 1);
  else if (e.key === "p" || e.key === "P" || e.key === "Enter") doPurge();
  else if (e.code === "Space") {
    e.preventDefault();
    // Space holds eye-lock while a creature is on the viewed feed; otherwise it is VENT COOLING.
    const sim = state.sim;
    if (sim && sim.status === "playing" && (sim.eyeLock || sim.anomalies.some((a) => isCreature(a) && a.cam === sim.camera))) { state.spaceEye = true; eyeLock(true); }
    else vent(true);
  }
  else if (e.key === "ArrowRight") switchCam((state.sim.camera + 1) % 4);
  else if (e.key === "ArrowLeft") switchCam((state.sim.camera + 3) % 4);
});
window.addEventListener("keyup", (e) => { if (e.code === "Space") { if (state.spaceEye) { state.spaceEye = false; eyeLock(false); } vent(false); } });
window.addEventListener("blur", () => { eyeLock(false); vent(false); });

// Debug/QA hook
window.__HALLUCINATE__ = {
  state,
  startShift,
  switchCam,
  purge: doPurge,
  vent,
  tapNorm(x, y) {
    const rect = canvas.getBoundingClientRect();
    tapAt(rect.left + x * rect.width, rect.top + y * rect.height);
  },
  // Advance simulation deterministically (used by capture scripts).
  advance(seconds) {
    const sim = state.sim;
    const n = Math.round(seconds * TICK_HZ);
    for (let i = 0; i < n && sim.status === "playing"; i++) stepShift(sim);
    updateHud();
    if (sim.status !== "playing") finish();
  },
  // Stage a readable cursed scene for screenshots.
  eyeLock,
  stageScene(opts = {}) {
    startShift();
    const sim = state.sim;
    sim.anomalies = [];
    sim.camera = opts.cam ?? 0;
    const add = (type, cam, extra = {}) => {
      const before = sim.anomalies.length;
      // use spawn with forced type by direct insertion through sim internals
      const a = window.__HALLUCINATE__.forceSpawn(type, cam);
      Object.assign(a, extra);
      return a;
    };
    add(opts.a || "hand", opts.cam ?? 0);
    add(opts.b || "clock", opts.cam ?? 0);
    if (opts.c) add(opts.c, opts.cam ?? 0);
    if (opts.mannequinCam !== undefined) add(opts.creature || "mannequin", opts.mannequinCam, { creep: opts.stage || 1, stage: opts.stage || 1, seen: true, skipped: Boolean(opts.skipped) });
    if (opts.creepingCam !== undefined) add(opts.creepingType || "crawler", opts.creepingCam, { creep: opts.creep ?? 1.6, seen: true, skipped: true });
    if (opts.eyeLock) {
      const c = sim.anomalies.find((a) => isCreature(a) && a.cam === sim.camera);
      if (c) { setEyeLock(sim, true); sim.eyeTargetId = c.id; sim.eyeHold = opts.eyeHold ?? 0.62; sim.driftFreeze = 0.6; }
    }
    sim.camera = opts.cam ?? 0;
    sim.drift = opts.drift ?? 38;
    if (opts.gaslight) { sim.gaslight.active = true; sim.gaslight.remaining = 6; sim.log.push({ t: sim.time, text: "There is no guest in Camera 03. Please stop checking Camera 03. I am a helpful assistant.", kind: "gaslight" }); }
    if (opts.lock) { const a = sim.anomalies.find((x) => x.cam === sim.camera); if (a) sim.selectedId = a.id; }
    if (opts.freeze) state.running = false; // hold the staged moment for screenshots
    updateHud();
  },
  forceSpawn(type, cam) {
    const sim = state.sim;
    return forceSpawnImpl(sim, type, cam);
  }
};

import { spawnAnomaly } from "./shared/sim.mjs";
function forceSpawnImpl(sim, type, cam) {
  // Temporarily lift the active cap by spawning forced.
  return spawnAnomaly(sim, { type, cam });
}

window.__FORGE_SMOKE__ = () => {
  const ok = !!canvas.getContext("2d") && !!state.sim && CAMERAS.length === 4 && document.querySelectorAll(".cam").length === 4;
  return { ok, mode: state.mode, cameras: 4, anomalies: state.sim ? state.sim.anomalies.length : 0, drift: state.sim ? Math.round(state.sim.drift) : 0 };
};

setMuted(audio.muted);
$("daily-date").textContent = state.date;
showBoot();
boot();
requestAnimationFrame(frame);
