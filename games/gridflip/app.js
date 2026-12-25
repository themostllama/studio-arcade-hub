import {
  CAMPAIGN,
  affectedCells,
  applyFlip,
  buildDailyShareCard,
  cloneGrid,
  getCampaignMatrix,
  getDailyMatrix,
  getEndlessMatrix,
  isCalibrated,
  lockedCount,
  replay,
  scoreRun,
  solveOptimal,
  utcDateKey
} from "./shared/matrix.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const meter = document.getElementById("meter");
const mctx = meter.getContext("2d");
const audio = createAudioEngine({ storageKey: "gridflip_muted", masterGain: 0.6 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "shutter",
  date: utcDateKey(),
  matrix: null,
  grid: null,
  history: [],
  moves: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  hint: null,
  hover: null,
  cursor: { r: 0, c: 0 },
  solved: false,
  startedAt: performance.now(),
  pulses: [],
  shareText: null
};

try { state.localStars = JSON.parse(localStorage.getItem("gridflip_stars") || "{}"); } catch { state.localStars = {}; }

// ---------- procedural shutter audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function noiseBurst(c, seconds) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  return buf;
}
// Crisp mechanical shutter: two short filtered clicks (curtain open + close) with a metallic tick.
function shutterClick(opening) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const mk = (t, freq, gain) => {
    const src = c.createBufferSource();
    src.buffer = noiseBurst(c, 0.05);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = 2.2;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.06);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t);
    const osc = c.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(freq * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.03);
    const og = c.createGain();
    og.gain.setValueAtTime(gain * 0.25, t);
    og.gain.exponentialRampToValueAtTime(0.0005, t + 0.035);
    osc.connect(og).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.04);
  };
  mk(now, opening ? 3200 : 2400, 0.5);
  mk(now + 0.045, opening ? 2100 : 3600, 0.38);
}
function solveChord() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  // Harmonic chord: D major add9 voicing with soft brass-like partials.
  const freqs = [146.83, 220.0, 293.66, 369.99, 440.0, 659.25];
  freqs.forEach((f, i) => {
    const osc = c.createOscillator();
    osc.type = i < 2 ? "triangle" : "sine";
    osc.frequency.value = f;
    const g = c.createGain();
    const t = now + i * 0.06;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + 1.7);
  });
}

// ---------- data ----------
function currentMatrix() {
  if (state.mode === "daily") return getDailyMatrix(state.date);
  if (state.mode === "endless") return getEndlessMatrix(state.round, state.seed);
  return getCampaignMatrix(state.levelId);
}

function loadMatrix() {
  state.matrix = currentMatrix();
  state.grid = cloneGrid(state.matrix.start);
  state.history = [];
  state.moves = 0;
  state.hint = null;
  state.solved = false;
  state.pulses = [];
  state.cursor = { r: 0, c: 0 };
  state.startedAt = performance.now();
  $("banner").hidden = true;
  const m = state.matrix;
  if (state.mode === "campaign") {
    $("matrix-kicker").textContent = "SHUTTER " + String(m.id).padStart(2, "0") + " · " + m.size + "×" + m.size;
    $("matrix-brief").textContent = m.teaches;
  } else if (state.mode === "daily") {
    $("matrix-kicker").textContent = "DAILY SHUTTER · " + m.date;
    $("matrix-brief").textContent = "One seeded curtain per UTC day. Same board for everyone.";
    $("daily-date").textContent = m.date + " UTC";
  } else {
    $("matrix-kicker").textContent = "CALIBRATION " + m.round + " · " + m.size + "×" + m.size;
    $("matrix-brief").textContent = "Seeded scramble, depth " + m.par + ".";
  }
  $("matrix-name").textContent = m.name;
  $("status-line").textContent = "TAP A SHUTTER · ARROWS MOVE THE CURSOR · ENTER FLIPS";
  renderLevels();
  fitCanvas();
  render();
  updateHud();
}

function starsFor(key) {
  const local = state.localStars[key] || 0;
  const saved = (state.progress.levels || []).find((l) => l.levelId === key);
  return Math.max(local, saved ? saved.stars : 0);
}

function renderLevels() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const spec of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const s = starsFor("campaign:" + spec.id);
    if (state.mode === "campaign" && spec.id === state.levelId) b.classList.add("active");
    if (s === 0) b.classList.add("pending");
    b.innerHTML = '<span class="num">' + String(spec.id).padStart(2, "0") + '</span><span class="name">' + spec.name + '</span><span class="stars">' + "★".repeat(s) + "☆".repeat(3 - s) + "</span>";
    b.setAttribute("aria-label", "Shutter " + spec.id + " " + spec.name);
    b.addEventListener("click", () => { state.levelId = spec.id; if (state.mode !== "campaign") setMode("campaign"); else loadMatrix(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "endless") $("endless-round").textContent = "CALIBRATION " + state.round;
  loadMatrix();
}

// ---------- drawing ----------
function fitCanvas() {
  const wrap = canvas.parentElement;
  const mobile = window.innerWidth <= 900;
  if (mobile) {
    const side = Math.min(374, wrap.clientWidth || 374);
    canvas.style.width = side + "px";
    canvas.style.height = side + "px";
    canvas.width = Math.round(side * 2);
    canvas.height = Math.round(side * 2);
  } else {
    const w = Math.max(320, Math.min(wrap.clientWidth, 760));
    const h = Math.max(300, Math.min(wrap.clientHeight, 640));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    canvas.width = Math.round(w * 1.5);
    canvas.height = Math.round(h * 1.5);
  }
}

function layout() {
  const n = state.matrix.size;
  const W = canvas.width, H = canvas.height;
  const pad = Math.min(W, H) * 0.07;
  const side = Math.min(W, H) - pad * 2;
  const cell = side / n;
  return { n, x0: (W - side) / 2, y0: (H - side) / 2, side, cell };
}

function drawScrew(x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#3a3b3f";
  ctx.fill();
  ctx.strokeStyle = "#0a0a0b";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y - r * 0.2);
  ctx.lineTo(x + r * 0.55, y + r * 0.2);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 2;
  ctx.stroke();
}

// Iris shutter: 6 blades. Open = blades retracted showing tungsten aperture; locked = blades closed, crimson pupil.
function drawShutter(cx, cy, radius, locked, pulse) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0c0d";
  ctx.fill();
  ctx.clip();
  if (!locked) {
    const g = ctx.createRadialGradient(cx, cy, radius * 0.05, cx, cy, radius * 0.7);
    g.addColorStop(0, "#fff1c2");
    g.addColorStop(0.45, "#ffd166");
    g.addColorStop(1, "#8a5a16");
    ctx.fillStyle = g;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    ctx.fillStyle = "#1a1214";
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }
  const blades = 6;
  const openness = locked ? 0.16 : 0.62;
  for (let i = 0; i < blades; i++) {
    const a0 = (i / blades) * Math.PI * 2 + (locked ? 0.0 : 0.35);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a0);
    ctx.beginPath();
    ctx.moveTo(radius * openness, 0);
    ctx.lineTo(radius * 1.05, -radius * 0.15);
    ctx.arc(0, 0, radius * 1.05, -0.2, Math.PI / 3 + 0.25);
    ctx.lineTo(radius * openness * 0.9, radius * openness * 0.55);
    ctx.closePath();
    ctx.fillStyle = locked ? (i % 2 ? "#3a2226" : "#2a181b") : (i % 2 ? "#3a3324" : "#2c271c");
    ctx.fill();
    ctx.strokeStyle = locked ? "rgba(230,57,70,0.9)" : "rgba(255,209,102,0.85)";
    ctx.lineWidth = Math.max(1, radius * 0.035);
    ctx.stroke();
    ctx.restore();
  }
  if (locked) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = "#e63946";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - radius * 0.06, cy - radius * 0.06, radius * 0.06, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,200,200,0.7)";
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,248,220,0.85)";
    ctx.fill();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = locked ? "#7a2a30" : "#d9a441";
  ctx.lineWidth = Math.max(1.5, radius * 0.06);
  ctx.stroke();
  if (pulse > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * (1 + 0.12 * pulse), 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,209,102," + (0.8 * pulse).toFixed(3) + ")";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function render() {
  if (!state.matrix) return;
  const L = layout();
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  // anodized plate
  const plate = ctx.createLinearGradient(0, 0, W, H);
  plate.addColorStop(0, "#1e1f22");
  plate.addColorStop(0.5, "#17181b");
  plate.addColorStop(1, "#121315");
  ctx.fillStyle = plate;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.025)";
  ctx.lineWidth = 1;
  for (let y = 0; y < H; y += 3) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  const inset = L.cell * 0.28;
  ctx.strokeStyle = "rgba(217,164,65,0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(L.x0 - inset, L.y0 - inset, L.side + inset * 2, L.side + inset * 2);
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.strokeRect(L.x0 - inset - 5, L.y0 - inset - 5, L.side + inset * 2 + 10, L.side + inset * 2 + 10);
  const sr = Math.max(4, L.cell * 0.07);
  drawScrew(L.x0 - inset * 0.2, L.y0 - inset * 0.2, sr);
  drawScrew(L.x0 + L.side + inset * 0.2, L.y0 - inset * 0.2, sr);
  drawScrew(L.x0 - inset * 0.2, L.y0 + L.side + inset * 0.2, sr);
  drawScrew(L.x0 + L.side + inset * 0.2, L.y0 + L.side + inset * 0.2, sr);

  // engraved frame markings
  ctx.fillStyle = "rgba(217,164,65,0.75)";
  ctx.font = Math.max(9, L.cell * 0.16) + "px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < L.n; i++) {
    ctx.fillText(String(i + 1), L.x0 + L.cell * (i + 0.5), L.y0 - inset * 0.55);
    ctx.fillText(String.fromCharCode(65 + i), L.x0 - inset * 0.55, L.y0 + L.cell * (i + 0.5));
  }

  const preview = state.hover && !state.solved ? affectedCells(L.n, state.hover.r, state.hover.c) : null;
  const now = performance.now();
  for (let r = 0; r < L.n; r++) {
    for (let c = 0; c < L.n; c++) {
      const x = L.x0 + c * L.cell, y = L.y0 + r * L.cell;
      ctx.fillStyle = (r + c) % 2 ? "#151618" : "#18191c";
      ctx.fillRect(x + 2, y + 2, L.cell - 4, L.cell - 4);
      ctx.strokeStyle = "rgba(217,164,65,0.14)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 2.5, y + 2.5, L.cell - 5, L.cell - 5);
      const p = state.pulses.find((q) => q.r === r && q.c === c);
      const pulse = p ? Math.max(0, 1 - (now - p.t) / 320) : 0;
      drawShutter(x + L.cell / 2, y + L.cell / 2, L.cell * 0.38, state.grid[r][c] === 1, pulse);
      if (preview && preview.some(([rr, cc]) => rr === r && cc === c)) {
        const isCenter = state.hover.r === r && state.hover.c === c;
        ctx.strokeStyle = isCenter ? "rgba(255,209,102,0.95)" : "rgba(255,209,102,0.45)";
        ctx.lineWidth = isCenter ? 3 : 2;
        ctx.strokeRect(x + 4, y + 4, L.cell - 8, L.cell - 8);
      }
      if (state.hint && state.hint.r === r && state.hint.c === c) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = "#d9a441";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x + L.cell / 2, y + L.cell / 2, L.cell * 0.46, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  // keyboard cursor
  if (document.activeElement === canvas) {
    const x = L.x0 + state.cursor.c * L.cell, y = L.y0 + state.cursor.r * L.cell;
    ctx.strokeStyle = "#c9c6bf";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 6, y + 6, L.cell - 12, L.cell - 12);
  }
  if (state.pulses.some((q) => now - q.t < 340)) requestAnimationFrame(render);
  drawMeter();
}

function drawMeter() {
  const W = meter.width, H = meter.height;
  mctx.clearRect(0, 0, W, H);
  mctx.fillStyle = "#0c0d0e";
  mctx.fillRect(0, 0, W, H);
  const n = state.matrix ? state.matrix.size : 1;
  const total = n * n;
  const locked = state.grid ? lockedCount(state.grid) : 0;
  const frac = 1 - locked / total;
  const cx = W / 2, cy = H * 0.92, R = H * 0.78;
  mctx.lineWidth = 10;
  mctx.strokeStyle = "#2a1a1c";
  mctx.beginPath();
  mctx.arc(cx, cy, R, Math.PI, Math.PI * 2);
  mctx.stroke();
  mctx.strokeStyle = frac === 1 ? "#ffd166" : "#d9a441";
  mctx.beginPath();
  mctx.arc(cx, cy, R, Math.PI, Math.PI + Math.PI * frac);
  mctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI + (Math.PI * i) / 10;
    mctx.strokeStyle = i >= 8 ? "#ffd166" : "#8a8b8f";
    mctx.lineWidth = 1.5;
    mctx.beginPath();
    mctx.moveTo(cx + Math.cos(a) * (R - 12), cy + Math.sin(a) * (R - 12));
    mctx.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4));
    mctx.stroke();
  }
  const na = Math.PI + Math.PI * frac;
  mctx.strokeStyle = "#e63946";
  mctx.lineWidth = 2.5;
  mctx.beginPath();
  mctx.moveTo(cx, cy);
  mctx.lineTo(cx + Math.cos(na) * (R - 14), cy + Math.sin(na) * (R - 14));
  mctx.stroke();
  mctx.fillStyle = "#e4e0d6";
  mctx.font = "bold 16px Menlo, monospace";
  mctx.textAlign = "center";
  mctx.fillText(Math.round(frac * 100) + "% CALIBRATED", cx, cy - 6);
}

function updateHud() {
  const m = state.matrix;
  if (!m) return;
  const locked = lockedCount(state.grid);
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(m.par);
  $("stat-locked").textContent = String(locked);
  $("stat-open").textContent = lockedCount(state.grid.map((row) => row.map((v) => v ^ 1))) + "/" + m.size * m.size;
  const sc = scoreRun(m, state.moves);
  $("stat-stars").textContent = state.moves <= m.par ? "★★★" : sc.stars === 2 ? "★★☆" : "★☆☆";
  const best = starsFor(m.key);
  $("stat-best").textContent = best ? "★".repeat(best) : "—";
  $("move-readout").textContent = "FLIPS " + state.moves + " / PAR " + m.par;
  $("revision-pill").textContent = "REV " + state.revision;
  $("lock-line").textContent = state.solved ? "CURTAIN CALIBRATED" : locked + " CRIMSON LOCK" + (locked === 1 ? "" : "S");
  const streak = state.progress.streak || 0;
  $("daily-streak").textContent = "STREAK " + streak;
}

// ---------- moves ----------
function flip(r, c) {
  if (state.solved || !state.matrix) return;
  const wasLocked = state.grid[r][c] === 1;
  state.grid = applyFlip(state.grid, r, c);
  state.history.push({ r, c });
  state.moves++;
  state.hint = null;
  const t = performance.now();
  state.pulses = affectedCells(state.matrix.size, r, c).map(([rr, cc]) => ({ r: rr, c: cc, t }));
  shutterClick(!wasLocked);
  if (isCalibrated(state.grid)) {
    state.solved = true;
    solveChord();
    onSolved();
  } else {
    $("status-line").textContent = "FLIPPED R" + (r + 1) + " · " + String.fromCharCode(65 + c) + " AND ITS ORTHOGONAL NEIGHBORS";
  }
  render();
  updateHud();
}

function undo() {
  if (!state.history.length || state.solved) return;
  const k = state.history.pop();
  state.grid = applyFlip(state.grid, k.r, k.c);
  state.moves = Math.max(0, state.moves - 1);
  state.hint = null;
  shutterClick(false);
  render();
  updateHud();
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function onSolved() {
  const m = state.matrix;
  const scoring = scoreRun(m, state.moves);
  const timeMs = Math.round(performance.now() - state.startedAt);
  let share = state.mode === "daily" ? buildDailyShareCard(m.date, m, state.moves) : null;
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      shutterId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      clicks: state.history,
      timeMs
    });
    if (res.ok && data.authoritative) {
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) share = data.shareCard;
    } else if (res.status === 409 && data.currentRevision !== undefined) {
      state.revision = data.currentRevision;
    }
  } catch {}
  state.localStars[m.key] = Math.max(state.localStars[m.key] || 0, scoring.stars);
  try { localStorage.setItem("gridflip_stars", JSON.stringify(state.localStars)); } catch {}
  if (share) {
    $("share-card").textContent = share;
    state.shareText = share;
  }
  const banner = $("banner");
  const within = state.moves <= m.par;
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT SHUTTER</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT CALIBRATION</button>';
  banner.innerHTML = "<h3>CURTAIN CALIBRATED</h3><p>" + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</p><p class=\"mono\">" + state.moves + " FLIPS · PAR " + m.par + (within ? " · WITHIN PAR" : "") + "</p>" + nextBtn;
  banner.hidden = false;
  const nb = $("banner-next");
  if (nb) nb.addEventListener("click", nextMatrix);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("status-line").textContent = "CURTAIN CALIBRATED IN " + state.moves + " FLIPS";
  renderLevels();
  updateHud();
}

function nextMatrix() {
  if (state.mode === "campaign") state.levelId = Math.min(CAMPAIGN.length, state.levelId + 1);
  if (state.mode === "endless") {
    state.round++;
    $("endless-round").textContent = "CALIBRATION " + state.round;
  }
  loadMatrix();
}

// Hint: solve the CURRENT board with the GF(2) minimum solver, so it is correct after any player moves.
function showHint() {
  if (state.solved || !state.matrix) return;
  const opt = solveOptimal(state.grid);
  if (!opt || !opt.clicks.length) return;
  // Prefer a hint cell the player has not already pressed an odd number of times, else first.
  state.hint = opt.clicks[0];
  $("status-line").textContent = "HINT: FLIP R" + (state.hint.r + 1) + " · " + String.fromCharCode(65 + state.hint.c) + " (" + opt.optimal + " OPTIMAL FLIP" + (opt.optimal === 1 ? "" : "S") + " LEFT)";
  render();
}

// ---------- input ----------
function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - rect.left) / rect.width) * canvas.width, y: ((ev.clientY - rect.top) / rect.height) * canvas.height };
}
function cellAt(p) {
  const L = layout();
  if (p.x < L.x0 || p.y < L.y0 || p.x > L.x0 + L.side || p.y > L.y0 + L.side) return null;
  return { r: Math.min(L.n - 1, Math.floor((p.y - L.y0) / L.cell)), c: Math.min(L.n - 1, Math.floor((p.x - L.x0) / L.cell)) };
}
canvas.addEventListener("pointerdown", (ev) => {
  const cell = cellAt(canvasPoint(ev));
  if (!cell) return;
  state.cursor = cell;
  flip(cell.r, cell.c);
});
canvas.addEventListener("pointermove", (ev) => {
  if (ev.pointerType === "touch") return;
  const cell = cellAt(canvasPoint(ev));
  const same = (!cell && !state.hover) || (cell && state.hover && cell.r === state.hover.r && cell.c === state.hover.c);
  if (same) return;
  state.hover = cell;
  render();
});
canvas.addEventListener("pointerleave", () => { if (state.hover) { state.hover = null; render(); } });
canvas.addEventListener("focus", render);
canvas.addEventListener("blur", render);
canvas.addEventListener("keydown", (ev) => {
  const n = state.matrix.size;
  const cur = state.cursor;
  if (ev.key === "ArrowUp") cur.r = Math.max(0, cur.r - 1);
  else if (ev.key === "ArrowDown") cur.r = Math.min(n - 1, cur.r + 1);
  else if (ev.key === "ArrowLeft") cur.c = Math.max(0, cur.c - 1);
  else if (ev.key === "ArrowRight") cur.c = Math.min(n - 1, cur.c + 1);
  else if (ev.key === "Enter" || ev.key === " ") flip(cur.r, cur.c);
  else return;
  ev.preventDefault();
  render();
});

window.addEventListener("keydown", (ev) => {
  if (ev.target === canvas) return;
  if (ev.key === "z" && (ev.metaKey || ev.ctrlKey)) { undo(); ev.preventDefault(); }
  if (ev.key === "r") loadMatrix();
});

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", loadMatrix);
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", nextMatrix);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHUTTER CARD"; }, 1200); } catch {}
});
window.addEventListener("resize", () => { fitCanvas(); render(); });

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      if (Array.isArray(data.levels)) state.progress = data;
    }
  } catch {}
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__FORGE_SMOKE__ = () => {
  if (!state.matrix) return { ok: false };
  const probe = replay(state.grid, state.matrix.solution.filter(() => true));
  void probe;
  return { ok: canvas.width > 0 && state.grid.length === state.matrix.size, mode: state.mode, size: state.matrix.size, par: state.matrix.par, locked: lockedCount(state.grid) };
};

window.__GRIDFLIP__ = {
  state,
  setMode,
  loadMatrix,
  flip,
  undo,
  showHint,
  nextMatrix,
  applySolutionSteps(k) {
    const remaining = solveOptimal(state.grid);
    const steps = (remaining ? remaining.clicks : []).slice(0, k);
    for (const s of steps) {
      state.grid = applyFlip(state.grid, s.r, s.c);
      state.history.push(s);
      state.moves++;
    }
    render();
    updateHud();
  },
  solveNow() {
    const remaining = solveOptimal(state.grid);
    for (const s of remaining.clicks) {
      state.grid = applyFlip(state.grid, s.r, s.c);
      state.history.push(s);
      state.moves++;
    }
    if (isCalibrated(state.grid)) { state.solved = true; onSolved(); }
    render();
    updateHud();
  }
};

boot();
