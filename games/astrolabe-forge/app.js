import {
  POLARITIES,
  MODALITIES,
  ELEMENTS,
  SIGNS,
  HOUSES,
  ASPECTS,
  WORLDS,
  getElement,
  getModality,
  computeAspect,
  getWorld,
  createSimState,
  getRingSectors,
  rotateOuter,
  rotateInner,
  setOuterStep,
  setInnerStep,
  isCometAligned,
  triggerForge,
  computeStars,
  stepSim,
} from "./shared/sim.mjs";

const TWO_PI = Math.PI * 2;
const STORAGE_KEY = "astrolabe_forge_v2_save";

// --- Persistence ---
function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { stars: {}, bestScores: {}, dailyBest: {}, muted: false, lastWorld: 1 };
}

function writeSave(save) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch {}
}

const save = loadSave();

// --- Web Audio Mechanical Brass & Harmonic Synth ---
class BrassAudio {
  constructor() {
    this.ctx = null;
    this.muted = Boolean(save.muted);
  }
  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  ratchet(isInner = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isInner ? 620 : 460, now);
    osc.frequency.exponentialRampToValueAtTime(isInner ? 210 : 150, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }
  catchChord(combo = 1, element = "fire", armored = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const root = scale[Math.min(scale.length - 1, (combo - 1) % scale.length)];
    const notes = armored ? [root * 0.75, root, root * 1.5] : [root, root * 1.25, root * 1.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = element === "water" ? "sine" : element === "earth" ? "triangle" : "sawtooth";
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = element === "air" ? 2600 : 1400;
      osc.frequency.setValueAtTime(freq, now + i * 0.02);
      gain.gain.setValueAtTime(0.075, now + i * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32 + i * 0.04);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + 0.38 + i * 0.04);
    });
  }
  miss() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.24);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }
  fanfare() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      gain.gain.setValueAtTime(0.09, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.48);
    });
  }
}

const audio = new BrassAudio();

// --- DOM References ---
const canvas = document.getElementById("orrery-canvas");
const ctx = canvas.getContext("2d");

const hudEl = document.getElementById("hud");
const controlsEl = document.getElementById("controls");
const overlayMenu = document.getElementById("overlay-menu");
const overlayResult = document.getElementById("overlay-result");
const aspectBanner = document.getElementById("aspect-banner");

const hudWorldRoman = document.getElementById("hud-world-roman");
const hudWorldName = document.getElementById("hud-world-name");
const hudScore = document.getElementById("hud-score");
const hudCombo = document.getElementById("hud-combo");
const hudWaveLabel = document.getElementById("hud-wave-label");
const hudCatches = document.getElementById("hud-catches");
const hudProgressFill = document.getElementById("hud-progress-fill");
const hudShields = document.getElementById("hud-shields");
const effIgnition = document.getElementById("eff-ignition");
const effIgnitionFill = document.getElementById("eff-ignition-fill");
const effFortifyVal = document.getElementById("eff-fortify-val");
const effTidal = document.getElementById("eff-tidal");
const effTidalVal = document.getElementById("eff-tidal-val");

const ctrlOuterLabel = document.getElementById("ctrl-outer-label");
const ctrlInnerCluster = document.getElementById("ctrl-inner-cluster");
const ctrlInnerLabel = document.getElementById("ctrl-inner-label");

const btnMute = document.getElementById("btn-mute");
const btnPlayNow = document.getElementById("btn-play-now");
const playWorldNum = document.getElementById("play-world-num");
const btnDailyOrbit = document.getElementById("btn-daily-orbit");
const btnToggleMatrix = document.getElementById("btn-toggle-matrix");
const fusionMatrixEl = document.getElementById("fusion-matrix");

// --- App State ---
let selectedWorldId = save.lastWorld || 1;
let sim = null; // null when in observatory menu (we animate an idle brass orrery!)
let idleTime = 0;
let resultShown = false;

// Background starfield
const stars = Array.from({ length: 95 }, (_, i) => ({
  x: ((i * 73.13) % 1),
  y: ((i * 41.77) % 1),
  r: 0.6 + ((i * 17) % 10) * 0.14,
  a: 0.2 + ((i * 29) % 10) * 0.06,
  phase: i * 0.7,
}));

// --- Observatory Menu Rendering ---
function renderMenuWorlds() {
  const compEl = document.getElementById("tier-components");
  const fusEl = document.getElementById("tier-fusion");
  const mastEl = document.getElementById("tier-mastery");
  compEl.innerHTML = "";
  fusEl.innerHTML = "";
  mastEl.innerHTML = "";

  const makeBtn = (w) => {
    const st = save.stars[w.id] || 0;
    const starsStr = st > 0 ? "★".repeat(st) + "☆".repeat(3 - st) : "☆☆☆";
    const btn = document.createElement("button");
    btn.className = "world-medallion" + (selectedWorldId === w.id ? " selected" : "");
    btn.dataset.world = String(w.id);
    btn.innerHTML = `
      <div class="wm-top"><span class="wm-roman">RING ${w.roman}</span><span class="wm-stars">${starsStr}</span></div>
      <div class="wm-name">${w.name}</div>
      <div class="wm-sub">${w.subtitle}</div>
    `;
    btn.addEventListener("click", () => {
      selectedWorldId = w.id;
      save.lastWorld = w.id;
      writeSave(save);
      startWorld(w.id);
    });
    return btn;
  };

  for (const w of WORLDS) {
    if (w.id <= 3) compEl.appendChild(makeBtn(w));
    else if (w.id === 4) fusEl.appendChild(makeBtn(w));
    else if (w.id === 5 || w.id === 6) mastEl.appendChild(makeBtn(w));
  }

  const selW = getWorld(selectedWorldId);
  playWorldNum.textContent = selW.roman;
}

function renderFusionMatrix() {
  fusionMatrixEl.innerHTML = "";
  // Ordered cleanly: 3 rows (Cardinal, Fixed, Mutable) x 4 cols (Fire, Earth, Air, Water)
  for (const mod of MODALITIES) {
    for (const el of ELEMENTS) {
      const sign = SIGNS.find((s) => s.element === el.id && s.modality === mod.id);
      if (!sign) continue;
      const cell = document.createElement("button");
      cell.className = "sign-cell";
      cell.style.borderColor = el.color + "55";
      cell.innerHTML = `
        <span class="sign-sym" style="color:${el.color}">${sign.symbol}</span>
        <span class="sign-nm">${sign.name}</span>
        <span class="sign-meta">${mod.glyph} ${mod.short} · ${el.short}</span>
      `;
      cell.addEventListener("click", () => startWorld(4, sign.id));
      fusionMatrixEl.appendChild(cell);
    }
  }
}

function openMenu() {
  sim = null;
  resultShown = false;
  hudEl.classList.add("hidden");
  controlsEl.classList.add("hidden");
  aspectBanner.classList.add("hidden");
  overlayResult.classList.add("hidden");
  overlayMenu.classList.remove("hidden");
  renderMenuWorlds();
}

function startWorld(worldId, focusSignId = null) {
  selectedWorldId = worldId;
  if (worldId <= 6) {
    save.lastWorld = worldId;
    writeSave(save);
  }
  sim = createSimState({ worldId, focusSignId });
  resultShown = false;

  overlayMenu.classList.add("hidden");
  overlayResult.classList.add("hidden");
  hudEl.classList.remove("hidden");
  controlsEl.classList.remove("hidden");

  const w = sim.world;
  hudWorldRoman.textContent = w.roman;
  hudWorldName.textContent = focusSignId
    ? `SIGN FORGE · ${focusSignId.toUpperCase()}`
    : w.name.toUpperCase();

  // Configure Control Dock labels
  if (w.aspectMode) {
    ctrlOuterLabel.textContent = "LENS A";
    ctrlInnerLabel.textContent = "LENS B";
    ctrlInnerCluster.classList.remove("hidden");
    aspectBanner.classList.remove("hidden");
  } else if (w.dualRing) {
    ctrlOuterLabel.textContent = "ELEMENT RING";
    ctrlInnerLabel.textContent = "MODALITY RING";
    ctrlInnerCluster.classList.remove("hidden");
    aspectBanner.classList.add("hidden");
  } else {
    ctrlOuterLabel.textContent = w.id === 5 ? "12-HOUSE RING" : "BRASS RING";
    ctrlInnerCluster.classList.add("hidden");
    aspectBanner.classList.add("hidden");
  }

  audio.ensure();
  syncHud();
}

function syncHud() {
  if (!sim) return;
  hudScore.textContent = String(sim.score);
  const mult = Math.min(8, 1 + Math.floor(sim.combo / 3)) * (sim.ignitionTimer > 0 ? 2 : 1);
  hudCombo.textContent = `×${mult}`;

  if (Number.isFinite(sim.targetCatches)) {
    hudWaveLabel.textContent = "ORBIT";
    hudCatches.textContent = `${sim.catches} / ${sim.targetCatches}`;
    hudProgressFill.style.width = `${Math.min(100, (sim.catches / sim.targetCatches) * 100)}%`;
  } else {
    hudWaveLabel.textContent = sim.dailyKey || "DAILY";
    hudCatches.textContent = `${sim.catches} ∞`;
    hudProgressFill.style.width = `${Math.min(100, (sim.catches % 10) * 10)}%`;
  }

  // Shields
  let shHtml = "";
  for (let i = 0; i < sim.maxShields; i++) {
    shHtml += `<span class="shield-pip ${i < sim.shields ? "" : "lost"}">♦</span>`;
  }
  hudShields.innerHTML = shHtml;

  // Elemental Effect Indicators
  const igPct = sim.ignitionTimer > 0 ? 100 : sim.ignitionCharge;
  effIgnitionFill.style.width = `${igPct}%`;
  effIgnition.classList.toggle("active", sim.ignitionTimer > 0);
  effFortifyVal.textContent = `${sim.fortifyPips}/3`;

  if (sim.tidalSlowTimer > 0) {
    effTidal.classList.remove("hidden");
    effTidalVal.textContent = `${sim.tidalSlowTimer.toFixed(1)}s`;
  } else {
    effTidal.classList.add("hidden");
  }

  // World 6 Live Aspect Readout
  if (sim.world.aspectMode) {
    const asp = computeAspect(sim.outerStep, sim.innerStep);
    const symEl = document.getElementById("aspect-symbol");
    const nmEl = document.getElementById("aspect-name");
    const rlEl = document.getElementById("aspect-role");
    if (asp) {
      symEl.textContent = asp.symbol;
      symEl.style.color = asp.color;
      nmEl.textContent = `${asp.degrees}° ${asp.name}`;
      nmEl.style.color = asp.color;
      rlEl.textContent = asp.desc;
      aspectBanner.style.borderColor = asp.color;
    } else {
      symEl.textContent = "◌";
      symEl.style.color = "#8b95a5";
      nmEl.textContent = "NO MAJOR ASPECT";
      nmEl.style.color = "#98a2b3";
      rlEl.textContent = "Align 0° · 90° · 120° · 180°";
      aspectBanner.style.borderColor = "rgba(212, 166, 84, 0.35)";
    }
  }
}

function showResultOverlay() {
  if (!sim || resultShown) return;
  resultShown = true;

  const cleared = sim.mode === "world_clear";
  const st = cleared ? computeStars(sim) : 0;

  if (cleared) {
    save.stars[sim.worldId] = Math.max(save.stars[sim.worldId] || 0, st);
    audio.fanfare();
  }
  save.bestScores[sim.worldId] = Math.max(save.bestScores[sim.worldId] || 0, sim.score);
  if (sim.dailyKey) {
    save.dailyBest[sim.dailyKey] = Math.max(save.dailyBest[sim.dailyKey] || 0, sim.score);
  }
  writeSave(save);

  document.getElementById("result-kicker").textContent = cleared ? "RING MASTERED" : "CORE SHATTERED";
  document.getElementById("result-title").textContent = cleared
    ? `RING ${sim.world.roman} · ${sim.world.name.toUpperCase()}`
    : sim.world.name.toUpperCase();
  document.getElementById("result-stars").textContent = cleared
    ? "★".repeat(st) + "☆".repeat(3 - st)
    : "✦ ✦ ✦";
  document.getElementById("res-score").textContent = String(sim.score);
  document.getElementById("res-combo").textContent = `×${Math.max(1, sim.maxCombo)}`;
  document.getElementById("res-catches").textContent = String(sim.catches);

  const btnNext = document.getElementById("btn-next-world");
  if (cleared && sim.worldId < 6) {
    btnNext.classList.remove("hidden");
    btnNext.onclick = () => startWorld(sim.worldId + 1);
  } else {
    btnNext.classList.add("hidden");
  }

  const btnShare = document.getElementById("btn-share-daily");
  if (sim.worldId === 7) {
    btnShare.classList.remove("hidden");
    btnShare.onclick = () => {
      const txt = `✦ Astrolabe Forge Daily Orbit (${sim.dailyKey}) · Score ${sim.score} · Max Combo ×${sim.maxCombo} · Catches ${sim.catches}`;
      navigator.clipboard?.writeText(txt).catch(() => {});
      btnShare.textContent = "COPIED TO CLIPBOARD ✓";
      setTimeout(() => (btnShare.textContent = "COPY DAILY ORBIT BADGE"), 1800);
    };
  } else {
    btnShare.classList.add("hidden");
  }

  overlayResult.classList.remove("hidden");
}

// --- Controls Wiring ---
document.getElementById("btn-menu").addEventListener("click", openMenu);
btnMute.addEventListener("click", () => {
  audio.muted = !audio.muted;
  save.muted = audio.muted;
  writeSave(save);
  btnMute.textContent = audio.muted ? "🔇" : "🔊";
});
btnMute.textContent = audio.muted ? "🔇" : "🔊";

btnPlayNow.addEventListener("click", () => startWorld(selectedWorldId));
btnDailyOrbit.addEventListener("click", () => startWorld(7));
btnToggleMatrix.addEventListener("click", () => fusionMatrixEl.classList.toggle("hidden"));

document.getElementById("btn-outer-ccw").addEventListener("click", () => sim && rotateOuter(sim, -1));
document.getElementById("btn-outer-cw").addEventListener("click", () => sim && rotateOuter(sim, 1));
document.getElementById("btn-inner-ccw").addEventListener("click", () => sim && rotateInner(sim, -1));
document.getElementById("btn-inner-cw").addEventListener("click", () => sim && rotateInner(sim, 1));
document.getElementById("btn-forge").addEventListener("click", () => sim && triggerForge(sim));

document.getElementById("btn-replay").addEventListener("click", () => sim && startWorld(sim.worldId, sim.focusSignId));
document.getElementById("btn-result-menu").addEventListener("click", openMenu);

// Keyboard controls
window.addEventListener("keydown", (e) => {
  if (!sim || sim.mode !== "playing") return;
  if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") { e.preventDefault(); rotateOuter(sim, -1); }
  else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") { e.preventDefault(); rotateOuter(sim, 1); }
  else if (e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === "q" || e.key === "Q") { e.preventDefault(); rotateInner(sim, -1); }
  else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S" || e.key === "e" || e.key === "E") { e.preventDefault(); rotateInner(sim, 1); }
  else if (e.key === " ") { e.preventDefault(); triggerForge(sim); }
});

// Direct Touch / Mouse Drag on the Brass Rings!
let dragInfo = null;
function getOrreryGeometry() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const cx = w * 0.5;
  const cy = h * 0.505;
  const R = Math.min(w * 0.45, (h - 135) * 0.47, 310);
  return { w, h, cx, cy, R };
}

canvas.addEventListener("pointerdown", (e) => {
  if (!sim || sim.mode !== "playing") return;
  audio.ensure();
  const { cx, cy, R } = getOrreryGeometry();
  const dx = e.clientX - cx;
  const dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < R * 0.2) {
    triggerForge(sim);
    return;
  }
  const angle = Math.atan2(dy, dx) + Math.PI / 2;
  const ring = (sim.innerSectors && dist < R * 0.42) ? "inner" : "outer";
  dragInfo = {
    pointerId: e.pointerId,
    ring,
    startAngle: angle,
    startStep: ring === "inner" ? sim.innerStep : sim.outerStep,
  };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!dragInfo || !sim || sim.mode !== "playing") return;
  const { cx, cy } = getOrreryGeometry();
  const angle = Math.atan2(e.clientY - cy, e.clientX - cx) + Math.PI / 2;
  let diff = angle - dragInfo.startAngle;
  while (diff > Math.PI) diff -= TWO_PI;
  while (diff < -Math.PI) diff += TWO_PI;
  const sectors = dragInfo.ring === "inner" ? sim.innerSectors : sim.outerSectors;
  const stepDelta = Math.round(diff / (TWO_PI / sectors));
  if (dragInfo.ring === "inner") setInnerStep(sim, dragInfo.startStep + stepDelta);
  else setOuterStep(sim, dragInfo.startStep + stepDelta);
});

canvas.addEventListener("pointerup", () => { dragInfo = null; });
canvas.addEventListener("pointercancel", () => { dragInfo = null; });

// --- Canvas Brass Orrery Renderer ---
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function drawSilhouette(x, y, size, silhouette, angle, color, armored, phase) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle); // points toward center when oriented along track

  // Outer glow
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;

  if (silhouette === "spear") {
    // CARDINAL: razor-sharp vanguard spear/chevron pointing inward!
    ctx.beginPath();
    ctx.moveTo(0, size * 1.35);
    ctx.lineTo(-size * 0.85, -size * 0.75);
    ctx.lineTo(0, -size * 0.25);
    ctx.lineTo(size * 0.85, -size * 0.75);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#fff5dc";
    ctx.stroke();
  } else if (silhouette === "crystal") {
    // FIXED: heavy faceted solid hexagon!
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TWO_PI;
      const px = Math.cos(a) * size * 1.12;
      const py = Math.sin(a) * size * 1.12;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#f7e3b2";
    ctx.stroke();
    // Inner bevel facet
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TWO_PI;
      const px = Math.cos(a) * size * 0.56;
      const py = Math.sin(a) * size * 0.56;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (silhouette === "ribbon") {
    // MUTABLE: flowing twin-wave sine ribbon!
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    for (const offset of [-4, 4]) {
      ctx.beginPath();
      for (let t = -size * 1.1; t <= size * 1.1; t += 3) {
        const wx = offset + Math.sin(t * 0.24 + phase) * 5;
        if (t === -size * 1.1) ctx.moveTo(wx, t); else ctx.lineTo(wx, t);
      }
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.52, 0, TWO_PI);
    ctx.fillStyle = color;
    ctx.fill();
  } else if (silhouette === "flare") {
    // ACTIVE POLARITY: Sun-gold outward 8-ray flare
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TWO_PI + phase * 0.12;
      const rad = i % 2 === 0 ? size * 1.25 : size * 0.55;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  } else if (silhouette === "ripple") {
    // RECEPTIVE POLARITY: Moon-silver concentric inward ripple
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * (0.95 + Math.sin(phase) * 0.12), 0, TWO_PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.56, 0, TWO_PI);
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    // Elemental Orb
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.92, 0, TWO_PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#fff4d6";
    ctx.stroke();
  }

  // Armored Boss Shell (Square 90° target)
  if (armored) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#e8c480";
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-size * 1.32, -size * 1.32, size * 2.64, size * 2.64);
  }

  ctx.restore();
}

function drawBrassBezelRing(cx, cy, rInner, rOuter, sectors, ringAngle, isInner = false, activeColor = null) {
  const n = sectors.length;
  const stepA = TWO_PI / n;

  // Metallic ring base
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, TWO_PI);
  ctx.arc(cx, cy, rInner, 0, TWO_PI, true);
  const grad = ctx.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
  if (isInner) {
    grad.addColorStop(0, "#1c1712");
    grad.addColorStop(0.5, "#2b2117");
    grad.addColorStop(1, "#18140f");
  } else {
    grad.addColorStop(0, "#151a24");
    grad.addColorStop(0.5, "#222630");
    grad.addColorStop(1, "#121720");
  }
  ctx.fillStyle = grad;
  ctx.fill();

  // Sectors
  for (let i = 0; i < n; i++) {
    const sec = sectors[i];
    const centerA = ringAngle + i * stepA - Math.PI / 2;
    const startA = centerA - stepA / 2;
    const endA = centerA + stepA / 2;

    // Colored luminous arc rim
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter - 2, startA + 0.025, endA - 0.025);
    ctx.arc(cx, cy, rInner + 2, endA - 0.025, startA + 0.025, true);
    ctx.closePath();
    const col = sec.color || "#d4a654";
    ctx.fillStyle = col + "26";
    ctx.fill();

    // Outer colored indicator band
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter - 3, startA + 0.03, endA - 0.03);
    ctx.strokeStyle = col;
    ctx.lineWidth = n >= 12 ? 3.5 : 4.5;
    ctx.stroke();

    // Machined brass divider line
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(startA) * rInner, cy + Math.sin(startA) * rInner);
    ctx.lineTo(cx + Math.cos(startA) * rOuter, cy + Math.sin(startA) * rOuter);
    ctx.strokeStyle = isInner ? "rgba(218, 152, 92, 0.72)" : "rgba(212, 166, 84, 0.68)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Sector Engraved Label & Glyph
    const midR = (rInner + rOuter) * 0.5;
    const lx = cx + Math.cos(centerA) * midR;
    const ly = cy + Math.sin(centerA) * midR;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.fillStyle = col;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (n >= 12) {
      ctx.font = "700 10px Cinzel, Georgia, serif";
      ctx.fillText(sec.roman || "", 0, -6);
      ctx.font = "600 8.5px system-ui, sans-serif";
      ctx.fillStyle = "#f3ead8";
      ctx.fillText(sec.arena || "", 0, 5);
    } else {
      ctx.font = isInner ? "700 14px system-ui, sans-serif" : "700 17px system-ui, sans-serif";
      ctx.fillText(sec.glyph || "", 0, -7);
      ctx.font = isInner ? "700 9px Cinzel, Georgia, serif" : "700 10.5px Cinzel, Georgia, serif";
      ctx.fillStyle = "#f3ead8";
      ctx.fillText(sec.short || sec.label || "", 0, 8);
    }
    ctx.restore();
  }

  // Engraved Brass Borders
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, TWO_PI);
  ctx.strokeStyle = activeColor || (isInner ? "#c87b48" : "#d4a654");
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, rInner, 0, TWO_PI);
  ctx.strokeStyle = isInner ? "rgba(200, 123, 72, 0.7)" : "rgba(212, 166, 84, 0.75)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

function renderFrame() {
  const { w, h, cx, cy, R } = getOrreryGeometry();

  // Deep Observatory Background
  const bg = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, Math.max(w, h) * 0.85);
  bg.addColorStop(0, "#101724");
  bg.addColorStop(0.55, "#0a0e16");
  bg.addColorStop(1, "#05070b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle Twinkling Stars
  const tNow = sim ? sim.time : idleTime;
  for (const st of stars) {
    const alpha = st.a * (0.65 + 0.35 * Math.sin(tNow * 1.4 + st.phase));
    ctx.fillStyle = `rgba(242, 224, 186, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(st.x * w, st.y * h, st.r, 0, TWO_PI);
    ctx.fill();
  }

  ctx.save();
  // Camera shake on impact
  if (sim && sim.shake > 0) {
    const mag = sim.shake * 14;
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }

  // Outer Engraved Degree Dial
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.03, 0, TWO_PI);
  ctx.strokeStyle = "rgba(212, 166, 84, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180 - Math.PI / 2;
    const major = deg % 30 === 0;
    const r0 = R * (major ? 0.99 : 1.01);
    const r1 = R * 1.045;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.strokeStyle = major ? "rgba(242, 207, 126, 0.5)" : "rgba(212, 166, 84, 0.2)";
    ctx.lineWidth = major ? 1.4 : 0.8;
    ctx.stroke();
  }

  // Radial Star-Tracks
  const laneCount = sim ? sim.laneCount : 12;
  for (let i = 0; i < laneCount; i++) {
    const a = (i / laneCount) * TWO_PI - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * R * 0.22, cy + Math.sin(a) * R * 0.22);
    ctx.lineTo(cx + Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98);
    ctx.strokeStyle = "rgba(212, 166, 84, 0.11)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Water Tidal Calm Expanding Pulse
  if (sim && sim.tidalSlowTimer > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * sim.tidalPulseRadius, 0, TWO_PI);
    ctx.strokeStyle = `rgba(74, 146, 245, ${Math.min(0.65, sim.tidalSlowTimer * 0.25)})`;
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // Draw Concentric Brass Rings
  if (!sim) {
    // Live Idle Brass Orrery behind Observatory Menu
    drawBrassBezelRing(cx, cy, R * 0.44, R * 0.62, ELEMENTS, idleTime * 0.18, false);
    drawBrassBezelRing(cx, cy, R * 0.24, R * 0.41, MODALITIES, -idleTime * 0.25, true);
  } else if (sim.world.aspectMode) {
    // World 6: 12-House Bezel + Two Orbiting Planetary Lenses + Live Aspect Beam!
    drawBrassBezelRing(cx, cy, R * 0.34, R * 0.50, HOUSES, 0, false);

    const aA = sim.outerAngle - Math.PI / 2;
    const aB = sim.innerAngle - Math.PI / 2;
    const lensR = R * 0.42;
    const ax = cx + Math.cos(aA) * lensR;
    const ay = cy + Math.sin(aA) * lensR;
    const bx = cx + Math.cos(aB) * lensR;
    const by = cy + Math.sin(aB) * lensR;

    const asp = computeAspect(sim.outerStep, sim.innerStep);
    if (asp) {
      ctx.save();
      ctx.shadowColor = asp.color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = asp.color;
      ctx.lineWidth = asp.id === "square" ? 4.5 : 3.5;

      if (asp.id === "conjunction") {
        // Concentrated Golden Laser outward from fused lenses
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(aA) * R * 0.96, cy + Math.sin(aA) * R * 0.96);
        ctx.stroke();
      } else {
        // Geometric chord beam between Lens A & Lens B + outward emitter rays
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        // Outward intercept rays
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(cx + Math.cos(aA) * R * 0.94, cy + Math.sin(aA) * R * 0.94);
        ctx.moveTo(bx, by);
        ctx.lineTo(cx + Math.cos(aB) * R * 0.94, cy + Math.sin(aB) * R * 0.94);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw Lens A & Lens B brass nodes
    for (const [lx, ly, lbl, col] of [[ax, ay, "A", "#f2cf7e"], [bx, by, "B", "#f3b385"]]) {
      ctx.beginPath();
      ctx.arc(lx, ly, 14, 0, TWO_PI);
      ctx.fillStyle = "#121722";
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = col;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = "700 12px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, lx, ly + 1);
    }
  } else {
    const { outer, inner } = getRingSectors(sim.worldId);
    const flashCol = sim.ringFlash > 0 ? sim.ringFlashColor : null;
    if (inner) {
      // Dual-Ring Sign Forge / Daily Orbit!
      drawBrassBezelRing(cx, cy, R * 0.37, R * 0.54, outer, sim.outerAngle, false, flashCol);
      drawBrassBezelRing(cx, cy, R * 0.21, R * 0.35, inner, sim.innerAngle, true, flashCol);
    } else {
      const rIn = sim.worldId === 5 ? R * 0.31 : R * 0.25;
      const rOut = sim.worldId === 5 ? R * 0.51 : R * 0.45;
      drawBrassBezelRing(cx, cy, rIn, rOut, outer, sim.outerAngle, false, flashCol);
    }
  }

  // Central Obsidian & Gold Astrolabe Core
  const coreR = R * 0.18;
  ctx.save();
  const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR);
  const overdrive = sim && sim.ignitionTimer > 0;
  coreGrad.addColorStop(0, overdrive ? "#ffcf6e" : "#f2cf7e");
  coreGrad.addColorStop(0.45, overdrive ? "#c94b22" : "#5a411a");
  coreGrad.addColorStop(1, "#0c1018");
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, TWO_PI);
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = sim && sim.fortifyFlash > 0 ? "#7ec46e" : "#d4a654";
  ctx.stroke();

  // Core Sunburst Emblem
  ctx.fillStyle = "#090d14";
  ctx.font = "700 18px Cinzel, Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(overdrive ? "🔥" : "✦", cx, cy + 1);
  ctx.restore();

  // Draw Incoming Comets!
  if (sim) {
    for (const c of sim.comets) {
      const a = c.angle - Math.PI / 2;
      const dist = c.radius * R * 0.96;
      const x = cx + Math.cos(a) * dist;
      const y = cy + Math.sin(a) * dist;
      const aligned = isCometAligned(sim, c);

      // Comet Trail
      const trailDist = Math.min(R * 1.02, dist + 34);
      const tx = cx + Math.cos(a) * trailDist;
      const ty = cy + Math.sin(a) * trailDist;
      const tGrad = ctx.createLinearGradient(x, y, tx, ty);
      tGrad.addColorStop(0, c.color);
      tGrad.addColorStop(1, "transparent");
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle = tGrad;
      ctx.lineWidth = c.silhouette === "crystal" ? 6 : 3.5;
      ctx.stroke();

      // Mutable Weave Telegraph Shimmer!
      if (c.weaves && c.weaveTelegraph > 0) {
        ctx.beginPath();
        ctx.arc(x, y, 22, 0, TWO_PI);
        ctx.strokeStyle = "#67d2c8";
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Twin Opposition Mirror Comet (World 6)
      if (c.twinLane !== null && c.twinLane !== undefined) {
        const oppA = a + Math.PI;
        const ox = cx + Math.cos(oppA) * dist;
        const oy = cy + Math.sin(oppA) * dist;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ox, oy);
        ctx.strokeStyle = "rgba(141, 198, 255, 0.25)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        drawSilhouette(ox, oy, 11, c.silhouette, oppA + Math.PI / 2, c.color, false, c.phase);
      }

      // Alignment Target Reticle when properly aligned!
      if (aligned) {
        ctx.beginPath();
        ctx.arc(x, y, 23, 0, TWO_PI);
        ctx.strokeStyle = "#f2cf7e";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Comet Body using Unified Visual Grammar!
      drawSilhouette(x, y, 13, c.silhouette, a + Math.PI / 2, c.color, c.armored, c.phase);

      // Crisp Engraved Tag beside comet
      ctx.save();
      ctx.font = "700 11px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff8eb";
      ctx.shadowColor = "#000";
      ctx.shadowBlur = 6;
      ctx.fillText(`${c.glyph} ${c.label}`, x, y - 22);
      if (c.sublabel) {
        ctx.font = "600 9px system-ui, sans-serif";
        ctx.fillStyle = c.color;
        ctx.fillText(c.sublabel, x, y + 25);
      }
      ctx.restore();
    }

    // Air Lightning Arcs
    for (const arc of sim.lightningArcs) {
      const a1 = arc.fromAngle - Math.PI / 2;
      const a2 = arc.toAngle - Math.PI / 2;
      const x1 = cx + Math.cos(a1) * arc.fromRadius * R * 0.95;
      const y1 = cy + Math.sin(a1) * arc.fromRadius * R * 0.95;
      const x2 = cx + Math.cos(a2) * arc.toRadius * R * 0.95;
      const y2 = cy + Math.sin(a2) * arc.toRadius * R * 0.95;
      const mx = (x1 + x2) * 0.5 + (Math.random() - 0.5) * 18;
      const my = (y1 + y2) * 0.5 + (Math.random() - 0.5) * 18;
      ctx.save();
      ctx.strokeStyle = arc.color;
      ctx.shadowColor = arc.color;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(mx, my);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // Shatter Particles
    for (const p of sim.particles) {
      const a = p.angle - Math.PI / 2;
      const px = cx + Math.cos(a) * p.radius * R + p.xOff * R * 0.55;
      const py = cy + Math.sin(a) * p.radius * R + p.yOff * R * 0.55;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, TWO_PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating Fusion / Catch Popups
    for (const pop of sim.popups) {
      const progress = 1 - pop.life / pop.maxLife;
      const alpha = pop.life < 0.35 ? pop.life / 0.35 : 1;
      const py = cy - R * 0.62 - progress * 26;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.shadowColor = "#000";
      ctx.shadowBlur = 8;
      ctx.font = "700 13px Cinzel, Georgia, serif";
      ctx.fillStyle = pop.color || "#f2cf7e";
      ctx.fillText(pop.title, cx, py);
      if (pop.subtitle) {
        ctx.font = "600 10.5px system-ui, sans-serif";
        ctx.fillStyle = "#f3ead8";
        ctx.fillText(pop.subtitle, cx, py + 15);
      }
      if (pop.badge) {
        ctx.font = "700 10px Cinzel, Georgia, serif";
        ctx.fillStyle = "#f2cf7e";
        ctx.fillText(pop.badge, cx, py + 29);
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

// --- Main 60fps Loop ---
let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  idleTime += dt;

  if (sim) {
    stepSim(sim, dt);

    // Consume simulation events for Audio
    if (sim.events.length > 0) {
      for (const ev of sim.events) {
        if (ev.type === "ratchet") audio.ratchet(ev.ring === "inner");
        else if (ev.type === "catch") audio.catchChord(ev.combo, ev.element, ev.armored);
        else if (ev.type === "miss") audio.miss();
      }
      sim.events.length = 0;
    }

    syncHud();
    if (sim.mode === "world_clear" || sim.mode === "gameover") {
      showResultOverlay();
    }
  }

  renderFrame();
  requestAnimationFrame(loop);
}

// Expose deterministic inspection hook for automated verification
window.__ASTROLABE__ = {
  getState: () => sim,
  startWorld,
  openMenu,
  rotateOuter: (d) => sim && rotateOuter(sim, d),
  rotateInner: (d) => sim && rotateInner(sim, d),
  triggerForge: () => sim && triggerForge(sim),
};

// Boot
renderMenuWorlds();
renderFusionMatrix();
requestAnimationFrame(loop);
