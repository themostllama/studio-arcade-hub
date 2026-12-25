// WhaleDodge client — order-book depth survival arcade.
// $LLAMA is fictional arcade points. Not real crypto.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN_WAVES,
  DISCLAIMER,
  DT,
  SKIFF_R,
  TICK_HZ,
  WORLD_H,
  WORLD_W,
  buildShareCard,
  createRun,
  currentWave,
  getCampaignBook,
  getDailyBook,
  getEndlessBook,
  planAutopilot,
  quantizeInput,
  scoreRun,
  stepRun,
  utcDateKey
} from "./shared/engine.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const ladder = $("ladder");
const lctx = ladder.getContext("2d");

const audio = createAudioEngine({ storageKey: "whaledodge_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

function tone(freq, endFreq, dur, type, gain, delay = 0) {
  if (audio.isMuted()) return;
  audio.unlock();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!tone.ctx) {
    tone.ctx = new AC();
    tone.master = tone.ctx.createGain();
    tone.master.gain.value = 0.5;
    tone.master.connect(tone.ctx.destination);
  }
  if (audio.isMuted()) return;
  const c = tone.ctx;
  if (c.state === "suspended") c.resume().catch(() => {});
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + dur);
  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(gain, now + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(env);
  env.connect(tone.master);
  osc.start(now);
  osc.stop(now + dur + 0.03);
}

const sfx = {
  sonar() { tone(620, 180, 0.42, "sine", 0.05); },
  dash() { tone(240, 1400, 0.22, "sawtooth", 0.05); tone(900, 300, 0.18, "triangle", 0.03, 0.04); },
  cluster() { tone(880, 1320, 0.12, "triangle", 0.06); tone(1320, 1760, 0.16, "sine", 0.04, 0.06); },
  shield() { tone(520, 980, 0.2, "sine", 0.05); },
  whale() { tone(90, 46, 0.7, "sawtooth", 0.08); tone(70, 40, 0.8, "sine", 0.06, 0.05); },
  hit() { tone(160, 50, 0.35, "square", 0.07); },
  wave() { tone(440, 660, 0.25, "triangle", 0.05); }
};

const LS_KEY = "whaledodge_progress_v1";
function loadLocal() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; } }
function saveLocal(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {} }
const local = Object.assign({ campaignBest: 0, campaignStars: 0, daily: {}, endlessBest: 0 }, loadLocal());

const state = {
  mode: "campaign",
  date: utcDateKey(),
  seed: "orderbook",
  book: null,
  run: null,
  phase: "ready",
  inputs: [],
  lastQ: { ax: 0, ay: 0 },
  dashQueued: false,
  keys: new Set(),
  pointer: null,
  touch: { ax: 0, ay: 0 },
  revision: 0,
  acc: 0,
  lastTs: 0,
  shareCard: null,
  streak: 0,
  particles: [],
  sonarT: 0,
  submitted: false,
  demo: false,
  demoInputs: null,
  demoIndex: 0,
  demoCursor: { ax: 0, ay: 0 },
  bannerTimer: 0
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { res, data };
  } catch {
    return { res: null, data: null };
  }
}

function localBook() {
  if (state.mode === "daily") return getDailyBook(state.date);
  if (state.mode === "endless") return getEndlessBook(state.seed);
  return getCampaignBook();
}

async function loadBook() {
  const q = new URLSearchParams({ mode: state.mode, date: state.date, seed: state.seed });
  const { data } = await api("./api/book?" + q.toString());
  let book = data && data.book && Array.isArray(data.book.events) ? data.book : null;
  if (!book) book = localBook();
  state.book = book;
  resetRun();
  renderPanels();
}

function resetRun() {
  state.run = createRun(state.book);
  state.phase = "ready";
  state.inputs = [];
  state.lastQ = { ax: 0, ay: 0 };
  state.dashQueued = false;
  state.particles = [];
  state.submitted = false;
  state.demo = false;
  state.shareCard = state.mode === "daily" ? (local.daily[state.date]?.card || null) : null;
  $("banner").hidden = true;
  showReadyBanner();
  syncHud();
}

function showReadyBanner() {
  const b = $("banner");
  b.hidden = false;
  b.innerHTML = "<strong>STEER TO LAUNCH</strong><span>Arrows, WASD, drag, or the pad. Space fires Slippage Dash.</span><span>" + DISCLAIMER + "</span>";
}

function recordInput(ax, ay, dash) {
  const q = quantizeInput(ax, ay, dash);
  if (q.ax !== state.lastQ.ax || q.ay !== state.lastQ.ay || dash) {
    state.inputs.push({ tick: state.run.tick, ax: q.ax, ay: q.ay, dash: dash ? 1 : 0 });
    state.lastQ = { ax: q.ax, ay: q.ay };
  }
  return q;
}

function readSteer() {
  let ax = 0, ay = 0;
  if (state.keys.has("ArrowLeft") || state.keys.has("a") || state.keys.has("A")) ax -= 1;
  if (state.keys.has("ArrowRight") || state.keys.has("d") || state.keys.has("D")) ax += 1;
  if (state.keys.has("ArrowUp") || state.keys.has("w") || state.keys.has("W")) ay -= 1;
  if (state.keys.has("ArrowDown") || state.keys.has("s") || state.keys.has("S")) ay += 1;
  ax += state.touch.ax;
  ay += state.touch.ay;
  if (state.pointer) {
    const dx = state.pointer.x - state.run.x;
    const dy = state.pointer.y - state.run.y;
    if (Math.abs(dx) > 1.2) ax += Math.sign(dx);
    if (Math.abs(dy) > 1.2) ay += Math.sign(dy);
  }
  return { ax: Math.max(-1, Math.min(1, ax)), ay: Math.max(-1, Math.min(1, ay)) };
}

function launch() {
  if (state.phase === "ready") {
    state.phase = "running";
    $("banner").hidden = true;
    sfx.sonar();
  }
}

function startDash() {
  launch();
  state.dashQueued = true;
}

function burst(x, y, color, n = 10) {
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    state.particles.push({ x, y, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12, life: 0.45, color });
  }
}

function handleLog() {
  const run = state.run;
  const fresh = run.log.splice(0, run.log.length);
  for (const ev of fresh) {
    if (ev.type === "cluster") { sfx.cluster(); burst(run.x, run.y, "#f5b841", 8); }
    else if (ev.type === "shield") { sfx.shield(); burst(run.x, run.y, "#7ee7ff", 8); }
    else if (ev.type === "dash") sfx.dash();
    else if (ev.type === "slip") { sfx.dash(); burst(run.x, run.y, "#7ee7ff", 12); }
    else if (ev.type === "hit") { sfx.hit(); burst(run.x, run.y, "#ff3b5c", 14); }
    else if (ev.type === "wave") sfx.wave();
  }
}

function tickSim() {
  const run = state.run;
  if (state.phase !== "running" || run.finished) return;
  let ax, ay, dash = false;
  if (state.demo && state.demoInputs) {
    while (state.demoIndex < state.demoInputs.length && state.demoInputs[state.demoIndex].tick <= run.tick) {
      const ev = state.demoInputs[state.demoIndex++];
      state.demoCursor = { ax: ev.ax, ay: ev.ay };
      if (ev.dash) dash = true;
    }
    ax = state.demoCursor.ax;
    ay = state.demoCursor.ay;
  } else {
    const steer = readSteer();
    ax = steer.ax;
    ay = steer.ay;
    dash = state.dashQueued;
    state.dashQueued = false;
    const q = recordInput(ax, ay, dash);
    ax = q.ax; ay = q.ay;
  }
  const beforeWhale = run.entities.some((e) => e.kind === "whale" && e.x < WORLD_W - 2 && !e.announced);
  stepRun(state.book, run, { ax, ay, dash });
  for (const e of run.entities) {
    if (e.kind === "whale" && !e.announced && e.x < WORLD_W + 2) {
      e.announced = true;
      sfx.whale();
    }
  }
  void beforeWhale;
  handleLog();
  if (run.finished) endRun();
}

async function endRun() {
  state.phase = "done";
  const scoring = scoreRun(state.book, state.run);
  const b = $("banner");
  b.hidden = false;
  if (scoring.cleared) {
    b.innerHTML = "<strong>BOOK CLEARED</strong><span>" + scoring.score + " fictional $LLAMA pts · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</span><span>" + DISCLAIMER + "</span>";
  } else {
    b.innerHTML = "<strong>SKIFF SUNK</strong><span>" + scoring.score + " fictional $LLAMA pts · waves " + scoring.wavesCleared + "</span><span>Restart to re-enter the book.</span>";
  }
  if (state.mode === "campaign") {
    local.campaignBest = Math.max(local.campaignBest || 0, scoring.score);
    local.campaignStars = Math.max(local.campaignStars || 0, scoring.stars);
  } else if (state.mode === "daily") {
    state.shareCard = buildShareCard(state.date, state.book, state.run, scoring);
    const prev = local.daily[state.date] || {};
    local.daily[state.date] = { score: Math.max(prev.score || 0, scoring.score), stars: Math.max(prev.stars || 0, scoring.stars), card: state.shareCard };
  } else {
    local.endlessBest = Math.max(local.endlessBest || 0, scoring.score);
  }
  saveLocal(local);
  renderPanels();
  syncHud();
  if (state.submitted || state.demo) return;
  state.submitted = true;
  const { data } = await api("./api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedRevision: state.revision,
      mode: state.mode,
      date: state.date,
      seed: state.seed,
      inputs: state.inputs
    })
  });
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && data.shareCard) state.shareCard = data.shareCard;
  if (data && data.state && data.state.daily && data.state.daily.streak) state.streak = data.state.daily.streak;
  $("revision-pill").textContent = "REV " + state.revision;
  renderPanels();
}

function resizeCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.floor(rect.width * dpr));
  const h = Math.max(2, Math.floor(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function worldToScreen(x, y, view) {
  return { x: view.ox + x * view.sx, y: view.oy + y * view.sy };
}

function viewTransform() {
  const w = canvas.width;
  const h = canvas.height;
  const padL = w * 0.07;
  const padR = w * 0.08;
  const padT = h * 0.06;
  const padB = h * 0.08;
  const sx = (w - padL - padR) / WORLD_W;
  const sy = (h - padT - padB) / WORLD_H;
  return { w, h, ox: padL, oy: padT, sx, sy };
}

function drawDepthBackdrop(view, t) {
  const { w, h } = view;
  ctx.fillStyle = "#051018";
  ctx.fillRect(0, 0, w, h);
  // CRT scanlines
  ctx.fillStyle = "rgba(180, 230, 210, 0.025)";
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);

  // depth ladder ticks
  ctx.strokeStyle = "rgba(127, 154, 163, 0.28)";
  ctx.fillStyle = "rgba(167, 206, 196, 0.7)";
  ctx.font = Math.max(9, Math.floor(h * 0.022)) + "px monospace";
  ctx.textAlign = "right";
  for (let i = 0; i <= 8; i++) {
    const y = view.oy + (WORLD_H * i / 8) * view.sy;
    ctx.beginPath();
    ctx.moveTo(view.ox, y);
    ctx.lineTo(view.ox + WORLD_W * view.sx, y);
    ctx.stroke();
    const px = (104.2 - i * 0.35).toFixed(2);
    ctx.fillText(px, view.ox - 4, y + 3);
    ctx.fillRect(view.ox + WORLD_W * view.sx + 2, y - 1, 6, 2);
  }

  // animated bid / ask depth silhouettes along the sides
  const mid = view.oy + (WORLD_H / 2) * view.sy;
  for (let i = 0; i < 8; i++) {
    const y0 = view.oy + (WORLD_H * i / 8) * view.sy;
    const bh = (WORLD_H / 8) * view.sy - 2;
    const wobble = 0.55 + 0.45 * Math.sin(t * 0.8 + i * 0.7);
    const bidLen = (0.18 + (i / 8) * 0.55) * wobble * (w * 0.22);
    const askLen = (0.18 + ((7 - i) / 8) * 0.5) * (0.6 + 0.4 * Math.cos(t * 0.7 + i)) * (w * 0.2);
    ctx.fillStyle = "rgba(20, 241, 149, 0.13)";
    ctx.fillRect(view.ox, y0 + 1, bidLen, bh);
    ctx.fillStyle = "rgba(255, 59, 92, 0.12)";
    ctx.fillRect(view.ox + WORLD_W * view.sx - askLen, y0 + 1, askLen, bh);
  }
  // mid line
  ctx.strokeStyle = "rgba(245, 184, 65, 0.55)";
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(view.ox, mid);
  ctx.lineTo(view.ox + WORLD_W * view.sx, mid);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(245, 184, 65, 0.8)";
  ctx.textAlign = "left";
  ctx.fillText("MID", view.ox + 6, mid - 4);

  // sonar rings
  const cx = view.ox + 18 * view.sx;
  const cy = view.oy + (state.run ? state.run.y : WORLD_H / 2) * view.sy;
  const pulse = (t * 0.55) % 1;
  ctx.strokeStyle = "rgba(20, 241, 149," + (0.28 * (1 - pulse)) + ")";
  ctx.beginPath();
  ctx.arc(cx, cy, 12 + pulse * Math.min(w, h) * 0.42, 0, Math.PI * 2);
  ctx.stroke();
}

function drawWall(e, view) {
  const x = view.ox + e.x * view.sx;
  const w = Math.max(4, e.w * view.sx);
  const gapTop = e.gapY - e.gapH / 2;
  const gapBot = e.gapY + e.gapH / 2;
  ctx.fillStyle = "rgba(255, 59, 92, 0.82)";
  ctx.strokeStyle = "#ff8aa0";
  const topH = gapTop * view.sy;
  if (topH > 1) {
    ctx.fillRect(x, view.oy, w, topH);
    ctx.strokeRect(x, view.oy, w, topH);
  }
  const botY = view.oy + gapBot * view.sy;
  const botH = (WORLD_H - gapBot) * view.sy;
  if (botH > 1) {
    ctx.fillRect(x, botY, w, botH);
    ctx.strokeRect(x, botY, w, botH);
  }
  // hatch
  ctx.save();
  ctx.beginPath();
  if (topH > 1) ctx.rect(x, view.oy, w, topH);
  if (botH > 1) ctx.rect(x, botY, w, botH);
  ctx.clip();
  ctx.strokeStyle = "rgba(20, 4, 8, 0.45)";
  ctx.lineWidth = 1;
  for (let yy = view.oy - 20; yy < view.oy + WORLD_H * view.sy + 20; yy += 7) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy + 8);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = "#ffd0d8";
  ctx.font = "bold " + Math.max(9, Math.floor(view.sy * 2.1)) + "px monospace";
  ctx.textAlign = "center";
  if (topH > 16) ctx.fillText("SELL", x + w / 2, view.oy + 14);
  // gap brackets
  ctx.strokeStyle = "#f5b841";
  ctx.lineWidth = 2;
  const gy1 = view.oy + gapTop * view.sy;
  const gy2 = view.oy + gapBot * view.sy;
  ctx.beginPath();
  ctx.moveTo(x - 3, gy1); ctx.lineTo(x + w + 3, gy1);
  ctx.moveTo(x - 3, gy2); ctx.lineTo(x + w + 3, gy2);
  ctx.stroke();
  ctx.lineWidth = 1;
}

// Hand-placed pixel whale, 22 x 12 cells, facing left. # body, t tail, s spout, e eye, b belly.
const WHALE_PIXELS = [
  "..........ss..........",
  ".........s..s.........",
  "..........ss..........",
  "tt......########......",
  "ttt...############....",
  ".ttt.##############...",
  "..tt################..",
  "ttt..####e##########..",
  "ttt...####bbbbbbbb##..",
  "tt.....####bbbbbb#....",
  ".........########.....",
  "......................"
];

function drawWhale(e, view) {
  const bob = e.bob || 0;
  const x = view.ox + e.x * view.sx;
  const y = view.oy + (e.y + bob) * view.sy;
  const w = e.w * view.sx;
  const h = e.h * view.sy;
  const cols = WHALE_PIXELS[0].length;
  const rows = WHALE_PIXELS.length;
  // Fit the sprite inside the hit band, keeping pixel cells square.
  // Stretch the sprite across the hazard band so the silhouette matches the hitbox.
  const cw = (w * 0.96) / cols;
  const chh = (h * 0.78) / rows;
  const sw = cw * cols;
  const sh = chh * rows;
  const sx0 = x + (w - sw) / 2;
  const sy0 = y + (h - sh) * 0.35;
  const cell = Math.min(cw, chh);
  // Faint sonar contact box so the hazard extent stays readable.
  ctx.fillStyle = "rgba(255, 59, 92, 0.05)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(255, 59, 92, 0.35)";
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.setLineDash([]);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = WHALE_PIXELS[r][c];
      if (ch === ".") continue;
      if (ch === "#") ctx.fillStyle = (r + c) % 3 === 0 ? "#234a63" : "#1b3c52";
      else if (ch === "t") ctx.fillStyle = "#1b3c52";
      else if (ch === "b") ctx.fillStyle = "#2f6478";
      else if (ch === "s") ctx.fillStyle = "rgba(126, 231, 255, 0.85)";
      else if (ch === "e") ctx.fillStyle = "#f5b841";
      const px = sx0 + c * cw;
      const py = sy0 + r * chh;
      ctx.fillRect(px, py, cw - Math.max(0.6, cw * 0.1), chh - Math.max(0.6, chh * 0.1));
      if (ch === "#") {
        ctx.fillStyle = "rgba(20, 241, 149, 0.22)";
        ctx.fillRect(px, py, cw - Math.max(0.6, cw * 0.1), 1);
      }
    }
  }
  // Name plate under the belly, clear of the body.
  ctx.fillStyle = "#ff6b84";
  ctx.font = "bold " + Math.max(9, Math.floor(Math.min(w, h) * 0.11)) + "px monospace";
  ctx.textAlign = "center";
  ctx.fillText("WHALE", sx0 + sw * 0.52, y + h - 4);
}

function drawLlama(e, view) {
  const p = worldToScreen(e.x, e.y, view);
  const r = Math.max(4, e.r * view.sx);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = "#f5b841";
  ctx.strokeStyle = "#ffe6a3";
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    const xx = Math.cos(a) * r;
    const yy = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3a2a08";
  ctx.font = "bold " + Math.max(7, Math.floor(r * 0.9)) + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("L", 0, 1);
  ctx.restore();
}

function drawShield(e, view) {
  const p = worldToScreen(e.x, e.y, view);
  const r = Math.max(6, e.r * view.sx);
  ctx.strokeStyle = "#7ee7ff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.45, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
}

function drawSkiff(view) {
  const s = state.run;
  const p = worldToScreen(s.x, s.y, view);
  const scale = Math.max(0.8, view.sx * 1.15);
  ctx.save();
  ctx.translate(p.x, p.y);
  if (s.iframes > 0 && Math.floor(s.t * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  // wake
  ctx.strokeStyle = "rgba(20, 241, 149, 0.45)";
  ctx.beginPath();
  ctx.moveTo(-8 * scale, 2 * scale);
  ctx.lineTo(-18 * scale, 5 * scale);
  ctx.moveTo(-8 * scale, -1 * scale);
  ctx.lineTo(-16 * scale, -4 * scale);
  ctx.stroke();
  // hull
  ctx.fillStyle = "#e7f6ef";
  ctx.beginPath();
  ctx.moveTo(11 * scale, 0);
  ctx.lineTo(2 * scale, -4.2 * scale);
  ctx.lineTo(-8 * scale, -3.4 * scale);
  ctx.lineTo(-10 * scale, 0);
  ctx.lineTo(-8 * scale, 3.4 * scale);
  ctx.lineTo(2 * scale, 4.2 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#14f195";
  ctx.fillRect(-3 * scale, -2 * scale, 6 * scale, 4 * scale);
  ctx.fillStyle = "#f5b841";
  ctx.fillRect(-1 * scale, -6.2 * scale, 1.4 * scale, 4 * scale);
  if (s.shield > 0) {
    ctx.strokeStyle = "rgba(126, 231, 255, 0.95)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  ctx.restore();
}

function drawParticles(view, dt) {
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const s = worldToScreen(p.x, p.y, view);
    ctx.globalAlpha = Math.max(0, p.life / 0.45);
    ctx.fillStyle = p.color;
    ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    ctx.globalAlpha = 1;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function drawArena(dt) {
  resizeCanvas();
  const view = viewTransform();
  const t = state.run ? state.run.t : 0;
  drawDepthBackdrop(view, performance.now() / 1000);
  if (!state.run) return;
  const ents = state.run.entities.slice().sort((a, b) => (a.kind === "whale" ? -1 : 1) - (b.kind === "whale" ? -1 : 1));
  for (const e of ents) {
    if (e.kind === "whale") drawWhale(e, view);
    else if (e.kind === "wall") drawWall(e, view);
    else if (e.kind === "llama") drawLlama(e, view);
    else if (e.kind === "shield") drawShield(e, view);
  }
  drawSkiff(view);
  drawParticles(view, dt);

  // wave progress bar
  const book = state.book;
  if (book) {
    const frac = Math.max(0, Math.min(1, state.run.t / Math.max(1, book.totalTime)));
    const x = view.ox;
    const y = view.oy + WORLD_H * view.sy + 8;
    const w = WORLD_W * view.sx;
    ctx.fillStyle = "#0a1c26";
    ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = "#14f195";
    ctx.fillRect(x, y, w * frac, 5);
    for (const wv of book.waves) {
      const wx = x + (wv.start / book.totalTime) * w;
      ctx.fillStyle = "#f5b841";
      ctx.fillRect(wx, y - 2, 1, 9);
    }
  }

  // disclaimer on canvas
  ctx.fillStyle = "rgba(245, 184, 65, 0.85)";
  ctx.font = Math.max(9, Math.floor(view.h * 0.02)) + "px monospace";
  ctx.textAlign = "right";
  ctx.fillText(DISCLAIMER, view.ox + WORLD_W * view.sx, view.oy - 4 > 10 ? view.oy - 4 : 12);
}

function drawLadder() {
  const w = ladder.width;
  const h = ladder.height;
  lctx.fillStyle = "#040c11";
  lctx.fillRect(0, 0, w, h);
  const run = state.run;
  const t = run ? run.t : 0;
  lctx.font = "10px monospace";
  for (let i = 0; i < 14; i++) {
    const y = 10 + i * 18;
    const price = (105.4 - i * 0.2).toFixed(2);
    const bid = 20 + ((Math.sin(t * 0.9 + i) + 1) * 0.5) * (30 + i * 3);
    const ask = 20 + ((Math.cos(t * 0.8 + i * 0.6) + 1) * 0.5) * (28 + (13 - i) * 2.4);
    lctx.fillStyle = "#8fb0b4";
    lctx.textAlign = "center";
    lctx.fillText(price, w / 2, y + 10);
    lctx.fillStyle = "rgba(20, 241, 149, 0.8)";
    lctx.fillRect(w / 2 - 22 - bid, y + 2, bid, 12);
    lctx.fillStyle = "rgba(255, 59, 92, 0.8)";
    lctx.fillRect(w / 2 + 22, y + 2, ask, 12);
  }
  if (run) {
    const y = 10 + (run.y / WORLD_H) * (h - 24);
    lctx.strokeStyle = "#f5b841";
    lctx.beginPath();
    lctx.moveTo(4, y);
    lctx.lineTo(w - 4, y);
    lctx.stroke();
  }
}

function syncHud() {
  const run = state.run;
  const book = state.book;
  if (!run || !book) return;
  const scoring = scoreRun(book, run);
  $("stat-score").textContent = String(scoring.score);
  const total = book.mode === "endless" ? "∞" : String(book.waves.length);
  $("stat-wave").textContent = run.wave + "/" + total;
  $("stat-clusters").textContent = String(run.clusters);
  $("stat-combo").textContent = String(run.combo);
  $("stat-dashes").textContent = String(run.dashes);
  $("stat-time").textContent = run.t.toFixed(1);
  $("stat-stars").textContent = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  let best = "—";
  if (state.mode === "campaign" && local.campaignBest) best = String(local.campaignBest);
  if (state.mode === "daily" && local.daily[state.date]) best = String(local.daily[state.date].score);
  if (state.mode === "endless" && local.endlessBest) best = String(local.endlessBest);
  $("stat-best").textContent = best;
  $("hull-readout").textContent = "HULL " + "●".repeat(run.hull) + "○".repeat(Math.max(0, 3 - run.hull));
  $("charge-readout").textContent = "SLIPPAGE ×" + run.charges + (run.shield > 0 ? " · SHIELDED" : "");
  $("btn-dash").disabled = run.charges <= 0;
  const wave = book.waves[Math.min(book.waves.length - 1, Math.max(0, run.wave - 1))];
  const camp = CAMPAIGN_WAVES[Math.min(5, Math.max(0, run.wave - 1))];
  $("wave-kicker").textContent = "WAVE " + String(run.wave).padStart(2, "0") + " · " + (wave ? wave.name.toUpperCase() : "");
  $("wave-name").textContent = wave ? wave.name : "Order Book";
  if (state.mode === "campaign" && camp) $("wave-brief").textContent = camp.brief;
  else if (state.mode === "daily") $("wave-brief").textContent = "UTC-seeded Daily Book for " + state.date + ". Same tape for everyone today.";
  else $("wave-brief").textContent = "Endless Orderbook. Survive as long as the skiff holds.";
  $("sonar-line").textContent = run.sunk ? "HULL BREACH" : run.shield > 0 ? "SLIPPAGE FIELD ACTIVE" : "SONAR NOMINAL";
}

function renderPanels() {
  const book = state.book;
  const run = state.run;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("wave-list").hidden = state.mode === "daily" ? false : false;
  $("left-label").textContent = state.mode === "campaign" ? "DEPTH CAMPAIGN · 6 WAVES" : state.mode === "daily" ? "DAILY BOOK · 4 WAVES" : "ENDLESS ORDERBOOK";
  const list = $("wave-list");
  list.innerHTML = "";
  if (book) {
    const waves = state.mode === "endless" ? book.waves.slice(0, 8) : book.waves;
    for (const w of waves) {
      const li = document.createElement("li");
      const cleared = run && (run.wavesCleared >= w.wave || (run.finished && !run.sunk && state.mode !== "endless"));
      if (run && run.wave === w.wave) li.classList.add("active");
      if (cleared) li.classList.add("cleared");
      const label = state.mode === "campaign" ? (CAMPAIGN_WAVES[w.wave - 1]?.name || w.name) : w.name;
      li.innerHTML = '<span class="num">' + String(w.wave).padStart(2, "0") + '</span><span>' + label + '</span><span class="mark' + (cleared ? " earned" : "") + '">' + (cleared ? "◆" : "◇") + "</span>";
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " · UTC SEED";
    $("daily-streak").textContent = "STREAK " + (state.streak || 0);
    $("share-card").textContent = state.shareCard || "Clear today's book to print a ticker scorecard.";
  }
  if (state.mode === "endless") {
    $("endless-best").textContent = "BEST " + (local.endlessBest || 0);
  }
}

function frame(ts) {
  if (!state.lastTs) state.lastTs = ts;
  let dt = Math.min(0.05, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.phase === "running") {
    state.acc += dt;
    let steps = 0;
    while (state.acc >= DT && steps < 6) {
      tickSim();
      state.acc -= DT;
      steps++;
    }
  }
  state.sonarT += dt;
  if (state.phase === "running" && state.sonarT > 2.4) {
    state.sonarT = 0;
    sfx.sonar();
  }
  drawArena(dt);
  drawLadder();
  syncHud();
  requestAnimationFrame(frame);
}

function canvasToWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  const view = viewTransform();
  const px = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const py = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  return { x: (px - view.ox) / view.sx, y: (py - view.oy) / view.sy };
}

window.addEventListener("keydown", (ev) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(ev.key)) ev.preventDefault();
  state.keys.add(ev.key);
  if (ev.key === " " || ev.key === "Shift") startDash();
  else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d", "W", "A", "S", "D"].includes(ev.key)) launch();
});
window.addEventListener("keyup", (ev) => state.keys.delete(ev.key));

canvas.addEventListener("pointerdown", (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  launch();
  state.pointer = canvasToWorld(ev);
});
canvas.addEventListener("pointermove", (ev) => {
  if (state.pointer) state.pointer = canvasToWorld(ev);
});
canvas.addEventListener("pointerup", () => { state.pointer = null; });
canvas.addEventListener("pointercancel", () => { state.pointer = null; });

document.querySelectorAll(".pad").forEach((btn) => {
  const dir = btn.dataset.dir;
  const set = (on) => {
    if (dir === "left") state.touch.ax = on ? -1 : 0;
    if (dir === "right") state.touch.ax = on ? 1 : 0;
    if (dir === "up") state.touch.ay = on ? -1 : 0;
    if (dir === "down") state.touch.ay = on ? 1 : 0;
    if (on) launch();
  };
  btn.addEventListener("pointerdown", (e) => { e.preventDefault(); set(true); });
  btn.addEventListener("pointerup", () => set(false));
  btn.addEventListener("pointerleave", () => set(false));
});

$("btn-dash").addEventListener("click", () => startDash());
$("btn-restart").addEventListener("click", () => { resetRun(); });
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  if (tone.master) tone.master.gain.value = muted ? 0 : 0.5;
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
if (audio.isMuted()) {
  $("btn-mute").textContent = "SOUND OFF";
  $("btn-mute").setAttribute("aria-pressed", "true");
}

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", async () => {
    state.mode = btn.dataset.mode;
    await loadBook();
  });
});

$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; }
  catch { $("btn-share").textContent = "COPY FAILED"; }
  setTimeout(() => { $("btn-share").textContent = "COPY TICKER CARD"; }, 1200);
});

async function boot() {
  const { data } = await api("./api/state");
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && data.daily && Number.isInteger(data.daily.streak)) state.streak = data.daily.streak;
  $("revision-pill").textContent = "REV " + state.revision;
  await loadBook();
  requestAnimationFrame(frame);
}

window.__FORGE_SMOKE__ = () => {
  const ok = Boolean(state.book && state.run && canvas.width > 0);
  return { ok, mode: state.mode, phase: state.phase, waves: state.book ? state.book.waves.length : 0 };
};

window.__WHALEDODGE__ = {
  state,
  loadBook,
  resetRun,
  launch,
  demoTo(seconds = 8) {
    const plan = planAutopilot(state.book);
    state.demoInputs = plan.inputs;
    state.demoIndex = 0;
    state.demoCursor = { ax: 0, ay: 0 };
    state.demo = true;
    state.phase = "running";
    $("banner").hidden = true;
    const targetTick = Math.floor(seconds * TICK_HZ);
    let guard = 0;
    while (state.run.tick < targetTick && !state.run.finished && guard < 20000) {
      tickSim();
      guard++;
    }
    state.particles = [];
    drawArena(0.016);
    drawLadder();
    syncHud();
    renderPanels();
    return { tick: state.run.tick, t: state.run.t, hull: state.run.hull, clusters: state.run.clusters, wave: state.run.wave, entities: state.run.entities.length, phase: state.phase };
  }
};

boot();
