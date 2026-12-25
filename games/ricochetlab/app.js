import {
  WORLD,
  COLOR_HEX,
  CAMPAIGN,
  initialConfig,
  normAngle,
  normDeg,
  traceShot,
  previewTrace,
  scoreShot,
  countAdjustments,
  getCampaignChamber,
  getDailyChamber,
  getEndlessChamber,
  buildDailyShareCard,
  utcDateKey
} from "./shared/optics.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";
import { formatShareCard } from "./vendor/core.mjs";

const canvas = document.getElementById("bench");
const ctx = canvas.getContext("2d");
const scope = document.getElementById("scope");
const sctx = scope.getContext("2d");
const audio = createAudioEngine({ storageKey: "ricochetlab_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const state = {
  mode: "campaign",
  chamberId: 1,
  round: 1,
  seed: "lab",
  date: utcDateKey(),
  chamber: null,
  config: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  firing: false,
  shot: null,
  anim: null,
  particles: [],
  shattered: new Set(),
  lastResult: null,
  shareText: "",
  drag: null,
  startedAt: performance.now()
};

function $(id) { return document.getElementById(id); }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {
    // offline / static fallback keeps local progress
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function chamberForMode() {
  if (state.mode === "daily") return getDailyChamber(state.date);
  if (state.mode === "endless") return getEndlessChamber(state.round, state.seed);
  return getCampaignChamber(state.chamberId);
}

function loadChamber() {
  state.chamber = chamberForMode();
  state.config = initialConfig(state.chamber);
  state.shot = null;
  state.anim = null;
  state.firing = false;
  state.particles = [];
  state.shattered = new Set();
  state.lastResult = null;
  state.startedAt = performance.now();
  $("btn-fire").disabled = false;
  $("banner").hidden = true;
  renderMeta();
  renderLists();
  updateStats(null);
  drawScope(null);
  setStatus("SIGHTLINE ARMED · ROTATE MOUNTS · FIRE ONE BOLT");
}

function renderMeta() {
  const ch = state.chamber;
  $("chamber-name").textContent = ch.name;
  $("chamber-brief").textContent = ch.brief || "";
  const teaches = (ch.teaches || "optics").toUpperCase();
  $("chamber-kicker").textContent = (state.mode === "campaign" ? "CHAMBER " + String(ch.id).padStart(2, "0") : state.mode.toUpperCase()) + " · " + teaches;
  $("aim-readout").textContent = "AIM " + Math.round(state.config.aim) + "°" + (ch.emitter.adjustable ? "" : " · FIXED");
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("chamber-list").hidden = state.mode !== "campaign";
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  }
  if (state.mode === "endless") $("endless-round").textContent = "ROUND " + state.round;
}

function renderLists() {
  const list = $("chamber-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = c.id === state.chamberId ? "active" : "";
    const prog = state.progress.levels.find((l) => l.levelId === "campaign:" + c.id);
    const stars = prog ? "★".repeat(prog.stars) + "☆".repeat(3 - prog.stars) : "☆☆☆";
    b.innerHTML = '<span class="nm">' + String(c.id).padStart(2, "0") + "  " + c.name + '</span><span class="sub">' + stars + " · " + c.teaches + "</span>";
    b.addEventListener("click", () => {
      state.chamberId = c.id;
      loadChamber();
      audio.play("hardware-click");
    });
    li.appendChild(b);
    list.appendChild(li);
  }
}

function updateStats(scoring, result) {
  const ch = state.chamber;
  $("stat-par").textContent = String(ch.parAdjustments ?? 0);
  $("stat-adjust").textContent = String(countAdjustments(ch, state.config));
  $("stat-cores").textContent = (result ? result.coresHit : 0) + "/" + (ch.cores || []).length;
  $("stat-bounces").textContent = String(result ? result.bounces : 0);
  $("stat-score").textContent = String(scoring ? scoring.score : 0);
  $("stat-combo").textContent = "x" + (scoring ? scoring.multiplier.toFixed(2) : "1.00");
  const stars = scoring ? scoring.stars : 0;
  $("stat-stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  let best = "—";
  if (state.mode === "campaign") {
    const p = state.progress.levels.find((l) => l.levelId === "campaign:" + state.chamberId);
    if (p) best = String(p.bestScore);
  } else if (state.mode === "daily") {
    const p = state.progress.dailyRuns.find((d) => d.dateStr === state.date);
    if (p) best = String(p.score);
  }
  $("stat-best").textContent = best;
}

function setStatus(t) { $("status-line").textContent = t; }

// ---------- drawing ----------
function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const sr = scope.getBoundingClientRect();
  const sw = Math.max(1, Math.round(sr.width * dpr));
  const sh = Math.max(1, Math.round(sr.height * dpr));
  if (scope.width !== sw || scope.height !== sh) {
    scope.width = sw;
    scope.height = sh;
  }
}

function worldTransform() {
  const pad = 8;
  const sx = (canvas.width - pad * 2) / WORLD.w;
  const sy = (canvas.height - pad * 2) / WORLD.h;
  const s = Math.min(sx, sy);
  const ox = (canvas.width - WORLD.w * s) / 2;
  const oy = (canvas.height - WORLD.h * s) / 2;
  return { s, ox, oy };
}

function drawBreadboard() {
  ctx.fillStyle = "#0d1014";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { s, ox, oy } = worldTransform();
  ctx.fillStyle = "#1b222c";
  const step = 28;
  for (let x = 14; x < WORLD.w; x += step) {
    for (let y = 14; y < WORLD.h; y += step) {
      ctx.beginPath();
      ctx.arc(ox + x * s, oy + y * s, Math.max(1.1, 1.7 * s), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#151b23";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ox + x * s, oy + y * s, Math.max(2.2, 3.2 * s), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = "#2c3846";
  ctx.lineWidth = 2;
  ctx.strokeRect(ox, oy, WORLD.w * s, WORLD.h * s);
}

function drawMountBase(x, y, s, r = 16) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#1a222c";
  ctx.strokeStyle = "#6d7b8c";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#3a4654";
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.55 * s, Math.sin(a) * r * 0.55 * s);
    ctx.lineTo(Math.cos(a) * r * 0.9 * s, Math.sin(a) * r * 0.9 * s);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMirror(m, s, ox, oy) {
  const x = ox + m.x * s, y = oy + m.y * s;
  drawMountBase(x, y, s, 18);
  const a = (m.angle * Math.PI) / 180;
  const hx = Math.cos(a) * (m.len / 2) * s;
  const hy = Math.sin(a) * (m.len / 2) * s;
  ctx.save();
  ctx.lineCap = "butt";
  ctx.strokeStyle = m.adjustable ? "#c5d0dc" : "#7d8b9b";
  ctx.lineWidth = Math.max(3, 5 * s);
  ctx.beginPath();
  ctx.moveTo(x - hx, y - hy);
  ctx.lineTo(x + hx, y + hy);
  ctx.stroke();
  ctx.strokeStyle = m.adjustable ? "#f4f7fb" : "#aeb8c4";
  ctx.lineWidth = Math.max(1, 1.4 * s);
  ctx.beginPath();
  ctx.moveTo(x - hx, y - hy);
  ctx.lineTo(x + hx, y + hy);
  ctx.stroke();
  if (m.adjustable) {
    ctx.fillStyle = "#ffcf40";
    ctx.beginPath();
    ctx.arc(x + hx, y + hy, Math.max(2.5, 3.5 * s), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSplitter(sp, s, ox, oy) {
  const x = ox + sp.x * s, y = oy + sp.y * s;
  const a = (sp.angle * Math.PI) / 180;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const L = (sp.len / 2) * s;
  ctx.fillStyle = "rgba(180, 210, 220, 0.08)";
  ctx.strokeStyle = "#9fb0c0";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.rect(-L * 0.42, -L * 0.42, L * 0.84, L * 0.84);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#e7eef5";
  ctx.lineWidth = Math.max(1.5, 2.2 * s);
  ctx.beginPath();
  ctx.moveTo(-L, -L);
  ctx.lineTo(L, L);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#ffcf40";
  ctx.font = Math.max(10, 12 * s) + "px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textAlign = "right";
  ctx.fillText("50/50", x - 16, y + 28);
  ctx.textAlign = "start";
}

function prismVerts(p) {
  const r = p.r || 34;
  const rot = p.rot || 0;
  const v = [];
  for (let i = 0; i < 3; i++) {
    const a = ((-90 + rot + i * 120) * Math.PI) / 180;
    v.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
  }
  return v;
}

function drawPrism(p, s, ox, oy) {
  const v = prismVerts(p);
  ctx.beginPath();
  v.forEach((pt, i) => {
    const x = ox + pt.x * s, y = oy + pt.y * s;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = "rgba(210, 230, 240, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "#d5e2ec";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 207, 64, 0.7)";
  ctx.beginPath();
  ctx.moveTo(ox + v[0].x * s, oy + v[0].y * s);
  ctx.lineTo(ox + p.x * s, oy + p.y * s);
  ctx.stroke();
}

function drawGate(g, s, ox, oy) {
  const a = ((g.angle || 0) * Math.PI) / 180;
  const hx = Math.cos(a) * (g.len / 2) * s;
  const hy = Math.sin(a) * (g.len / 2) * s;
  const x = ox + g.x * s, y = oy + g.y * s;
  const col = COLOR_HEX[g.color] || "#f4f7fb";
  ctx.save();
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(4, 7 * s);
  ctx.setLineDash([6 * s, 4 * s]);
  ctx.beginPath();
  ctx.moveTo(x - hx, y - hy);
  ctx.lineTo(x + hx, y + hy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = col;
  ctx.font = Math.max(9, 11 * s) + "px ui-monospace, monospace";
  ctx.fillText("PHASE", x + 8, y - 8);
  ctx.restore();
}

function drawLens(l, s, ox, oy) {
  const x = ox + l.x * s, y = oy + l.y * s;
  const r = l.r * s;
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0, "rgba(16, 245, 160, 0.10)");
  g.addColorStop(0.7, "rgba(16, 245, 160, 0.03)");
  g.addColorStop(1, "rgba(16, 245, 160, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(16, 245, 160, 0.55)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = "rgba(16, 245, 160, 0.35)";
  ctx.beginPath();
  ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(16, 245, 160, 0.8)";
  ctx.font = Math.max(9, 10 * s) + "px ui-monospace, monospace";
  ctx.fillText("LENS", x - 14, y - r - 4);
}

function drawBlock(b, s, ox, oy) {
  const x = ox + (b.x - b.w / 2) * s;
  const y = oy + (b.y - b.h / 2) * s;
  ctx.fillStyle = "#151a21";
  ctx.fillRect(x, y, b.w * s, b.h * s);
  ctx.strokeStyle = "#4a5868";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x, y, b.w * s, b.h * s);
  ctx.strokeStyle = "#2a3440";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + b.w * s, y + b.h * s);
  ctx.moveTo(x + b.w * s, y);
  ctx.lineTo(x, y + b.h * s);
  ctx.stroke();
}

function drawCore(c, s, ox, oy) {
  const x = ox + c.x * s, y = oy + c.y * s;
  const r = (c.r || 18) * s;
  const dead = state.shattered.has(c.id);
  const col = COLOR_HEX[c.color] || "#f4f7fb";
  ctx.save();
  ctx.translate(x, y);
  if (dead) {
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.7;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
      ctx.lineTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3);
      ctx.stroke();
    }
  } else {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.shadowColor = col;
    ctx.shadowBlur = 12;
    ctx.strokeRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
    ctx.shadowBlur = 0;
    ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.strokeRect(-r * 0.32, -r * 0.32, r * 0.64, r * 0.64);
  }
  ctx.restore();
}

function drawEmitter(e, s, ox, oy) {
  const x = ox + e.x * s, y = oy + e.y * s;
  const a = (state.config.aim * Math.PI) / 180;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#1c242e";
  ctx.strokeStyle = "#8d99a8";
  ctx.lineWidth = 1.4;
  ctx.fillRect(-16 * s, -14 * s, 28 * s, 28 * s);
  ctx.strokeRect(-16 * s, -14 * s, 28 * s, 28 * s);
  ctx.rotate(a);
  ctx.fillStyle = "#ff2e55";
  ctx.fillRect(8 * s, -3 * s, 16 * s, 6 * s);
  ctx.restore();
  if (e.adjustable) {
    ctx.strokeStyle = "rgba(255, 207, 64, 0.7)";
    ctx.beginPath();
    ctx.arc(x, y, 26 * s, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function beamColor(color) {
  if (!color || color === "white") return "#ff2e55";
  return COLOR_HEX[color] || "#ff2e55";
}

function drawBeamSegment(seg, s, ox, oy, alpha = 1) {
  const col = beamColor(seg.color);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ctx.strokeStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur = 16;
  ctx.lineWidth = Math.max(2.2, 3.4 * s) * (0.6 + 0.4 * (seg.energy || 1));
  ctx.beginPath();
  ctx.moveTo(ox + seg.x1 * s, oy + seg.y1 * s);
  ctx.lineTo(ox + seg.x2 * s, oy + seg.y2 * s);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#ffffff";
  ctx.globalAlpha = alpha * 0.85;
  ctx.lineWidth = Math.max(0.8, 1.1 * s);
  ctx.beginPath();
  ctx.moveTo(ox + seg.x1 * s, oy + seg.y1 * s);
  ctx.lineTo(ox + seg.x2 * s, oy + seg.y2 * s);
  ctx.stroke();
  ctx.restore();
}

function clipSegment(seg, dist) {
  if (dist >= seg.dist1) return seg;
  if (dist <= seg.dist0) return null;
  const span = seg.dist1 - seg.dist0 || 1;
  const u = (dist - seg.dist0) / span;
  return { ...seg, x2: seg.x1 + (seg.x2 - seg.x1) * u, y2: seg.y1 + (seg.y2 - seg.y1) * u };
}

function drawPreview() {
  if (state.firing || state.shot) return;
  const prev = previewTrace(state.chamber, state.config, 190);
  const { s, ox, oy } = worldTransform();
  for (const seg of prev.segments) drawBeamSegment(seg, s, ox, oy, 0.35);
}

function drawShot(now) {
  if (!state.anim) return;
  const { s, ox, oy } = worldTransform();
  const elapsed = now - state.anim.t0;
  const speed = 0.42; // world units per ms, slow-mo
  const dist = elapsed * speed;
  state.anim.dist = dist;
  let maxDist = 0;
  for (const seg of state.shot.segments) maxDist = Math.max(maxDist, seg.dist1);
  for (const seg of state.shot.segments) {
    const clipped = clipSegment(seg, dist);
    if (clipped) drawBeamSegment(clipped, s, ox, oy, 1);
  }
  for (const ev of state.shot.events) {
    if (ev.dist <= dist && ev.type === "shatter" && !state.shattered.has(ev.id)) {
      state.shattered.add(ev.id);
      burst(ev.x, ev.y, ev.color);
      const step = state.shattered.size;
      chime(step);
    }
    if (ev.dist <= dist && (ev.type === "bounce" || ev.type === "split") && !ev._sounded) {
      ev._sounded = true;
      chime(state.shattered.size + 1);
    }
  }
  if (!state.anim.done) updateLiveTelemetry(dist);
  if (dist > maxDist + 80 && !state.anim.done) {
    state.anim.done = true;
    finishShot();
  }
}

function burst(x, y, color) {
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14;
    state.particles.push({ x, y, vx: Math.cos(a) * (1.2 + (i % 3)), vy: Math.sin(a) * (1.2 + (i % 3)), life: 1, color: COLOR_HEX[color] || "#fff" });
  }
}

function drawParticles() {
  const { s, ox, oy } = worldTransform();
  for (const p of state.particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.02;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(ox + p.x * s, oy + p.y * s, 2.5, 2.5);
  }
  ctx.globalAlpha = 1;
  state.particles = state.particles.filter((p) => p.life > 0);
}

function draw() {
  fitCanvas();
  drawBreadboard();
  const { s, ox, oy } = worldTransform();
  const ch = state.chamber;
  if (!ch) return;
  const view = applyView(ch);
  for (const b of view.blocks) drawBlock(b, s, ox, oy);
  for (const l of view.lenses) drawLens(l, s, ox, oy);
  for (const g of view.gates) drawGate(g, s, ox, oy);
  for (const p of view.prisms) drawPrism(p, s, ox, oy);
  for (const sp of view.splitters) drawSplitter(sp, s, ox, oy);
  for (const m of view.mirrors) drawMirror(m, s, ox, oy);
  for (const c of view.cores) drawCore(c, s, ox, oy);
  drawEmitter(view.emitter, s, ox, oy);
  drawPreview();
  drawShot(performance.now());
  drawParticles();
}

function applyView(ch) {
  const mirrors = (ch.mirrors || []).map((m) => ({ ...m, angle: m.adjustable && state.config.mirrors[m.id] != null ? state.config.mirrors[m.id] : m.angle }));
  return {
    ...ch,
    mirrors,
    splitters: ch.splitters || [],
    prisms: ch.prisms || [],
    gates: ch.gates || [],
    lenses: ch.lenses || [],
    blocks: ch.blocks || [],
    cores: ch.cores || [],
    emitter: { ...ch.emitter, angle: state.config.aim }
  };
}

function drawScope(result) {
  const w = scope.width, h = scope.height;
  sctx.fillStyle = "#080b0e";
  sctx.fillRect(0, 0, w, h);
  sctx.strokeStyle = "#1b2833";
  sctx.lineWidth = 1;
  for (let x = 0; x < w; x += 18) {
    sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, h); sctx.stroke();
  }
  for (let y = 0; y < h; y += 16) {
    sctx.beginPath(); sctx.moveTo(0, y); sctx.lineTo(w, y); sctx.stroke();
  }
  sctx.strokeStyle = "#10f5a0";
  sctx.lineWidth = 1.6;
  sctx.beginPath();
  const events = result ? result.events : [];
  const maxD = Math.max(1, ...((result && result.segments) || []).map((s) => s.dist1), 1);
  if (!events.length) {
    sctx.moveTo(0, h * 0.62);
    for (let x = 0; x < w; x += 4) {
      const y = h * 0.62 + Math.sin(x * 0.08) * 3;
      sctx.lineTo(x, y);
    }
  } else {
    sctx.moveTo(0, h * 0.75);
    for (const ev of events) {
      const x = (ev.dist / maxD) * (w - 8) + 4;
      const y = ev.type === "shatter" ? h * 0.18 : ev.type === "bounce" || ev.type === "split" ? h * 0.38 : h * 0.62;
      sctx.lineTo(x, y);
    }
  }
  sctx.stroke();
  sctx.fillStyle = "#8b97a6";
  sctx.font = "10px ui-monospace, monospace";
  sctx.fillText("BOUNCE / ENERGY", 6, 12);
}

// ---------- audio extras ----------
let hum = null;
function chime(step) {
  audio.play("synth-chime", { step, pitchShift: 1 + step * 0.08 });
}
function startHum() {
  audio.unlock();
  if (audio.isMuted()) return;
  try {
    const ctxA = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctxA.createOscillator();
    const g = ctxA.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 72;
    g.gain.value = 0.025;
    osc.connect(g); g.connect(ctxA.destination);
    osc.start();
    hum = { ctxA, osc };
    setTimeout(() => { try { osc.stop(); ctxA.close(); } catch {} hum = null; }, 700);
  } catch {}
}

// ---------- interaction ----------
function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  const { s, ox, oy } = worldTransform();
  const px = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const py = (ev.clientY - rect.top) * (canvas.height / rect.height);
  return { x: (px - ox) / s, y: (py - oy) / s };
}

function hitMirror(pt) {
  const view = applyView(state.chamber);
  let best = null;
  for (const m of view.mirrors) {
    if (!m.adjustable) continue;
    const d = Math.hypot(pt.x - m.x, pt.y - m.y);
    if (d < 42 && (!best || d < best.d)) best = { m, d };
  }
  return best ? best.m : null;
}

canvas.addEventListener("pointerdown", (ev) => {
  if (state.firing) return;
  audio.unlock();
  const pt = canvasPoint(ev);
  const m = hitMirror(pt);
  if (m) {
    state.drag = { type: "mirror", id: m.id, moved: false, x: pt.x, y: pt.y };
    canvas.setPointerCapture(ev.pointerId);
    return;
  }
  const em = state.chamber.emitter;
  if (em.adjustable && Math.hypot(pt.x - em.x, pt.y - em.y) < 70) {
    state.drag = { type: "aim", moved: false };
    canvas.setPointerCapture(ev.pointerId);
    aimAt(pt);
  } else if (em.adjustable && pt.x > em.x) {
    state.drag = { type: "aim", moved: false };
    canvas.setPointerCapture(ev.pointerId);
    aimAt(pt);
  }
});

canvas.addEventListener("pointermove", (ev) => {
  if (!state.drag || state.firing) return;
  const pt = canvasPoint(ev);
  if (state.drag.type === "mirror") {
    const m = (state.chamber.mirrors || []).find((x) => x.id === state.drag.id);
    if (!m) return;
    if (Math.hypot(pt.x - state.drag.x, pt.y - state.drag.y) > 4) state.drag.moved = true;
    if (state.drag.moved) {
      const ang = normAngle((Math.atan2(pt.y - m.y, pt.x - m.x) * 180) / Math.PI);
      state.config.mirrors[m.id] = ang;
      updateStats(state.lastResult && state.lastResult.scoring, state.lastResult && state.lastResult.result);
      renderMeta();
    }
  } else if (state.drag.type === "aim") {
    state.drag.moved = true;
    aimAt(pt);
  }
});

canvas.addEventListener("pointerup", (ev) => {
  if (!state.drag) return;
  if (state.drag.type === "mirror" && !state.drag.moved) {
    const id = state.drag.id;
    state.config.mirrors[id] = normAngle((state.config.mirrors[id] || 0) + 15);
    audio.play("hardware-click");
    updateStats(null, null);
  }
  state.drag = null;
});

function aimAt(pt) {
  const em = state.chamber.emitter;
  const ang = normDeg((Math.atan2(pt.y - em.y, pt.x - em.x) * 180) / Math.PI);
  state.config.aim = ang;
  $("aim-readout").textContent = "AIM " + Math.round(ang) + "°";
  updateStats(null, null);
}

async function fire() {
  if (state.firing || !state.chamber) return;
  state.firing = true;
  $("btn-fire").disabled = true;
  state.shattered = new Set();
  state.particles = [];
  startHum();
  const local = traceShot(state.chamber, state.config);
  const scoring = scoreShot(state.chamber, state.config, local);
  state.shot = local;
  state.anim = { t0: performance.now(), dist: 0, done: false };
  state.pending = { local, scoring };
  setStatus("BOLT IN FLIGHT · CHAIN REACTION");
  drawScope(local);

  try {
    const payload = {
      expectedRevision: state.revision,
      mode: state.mode,
      chamberId: state.chamberId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      config: state.config,
      timeMs: Math.round(performance.now() - state.startedAt)
    };
    const { res, data } = await api("/api/shot/fire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
      $("revision-pill").textContent = "REV " + state.revision;
    } else if (data && data.authoritative) {
      state.revision = data.revision;
      $("revision-pill").textContent = "REV " + state.revision;
      if (data.state) {
        state.progress.levels = data.state.levels || state.progress.levels;
        state.progress.dailyRuns = data.state.dailyRuns || state.progress.dailyRuns;
        state.progress.streak = data.state.streak || 0;
      }
      if (data.shareCard) state.shareText = data.shareCard;
      if (data.scoring) state.pending.scoring = data.scoring;
    } else if (typeof data.revision === "number") {
      state.revision = data.revision;
    }
  } catch {
    // local simulation remains authoritative for static play
  }
}

function updateLiveTelemetry(dist) {
  if (!state.shot) return;
  let bounces = 0, cores = 0;
  for (const ev of state.shot.events) {
    if (ev.dist > dist) continue;
    if (ev.type === "bounce" || ev.type === "split") bounces++;
    if (ev.type === "shatter") cores++;
  }
  $("stat-bounces").textContent = String(bounces);
  $("stat-cores").textContent = cores + "/" + (state.chamber.cores || []).length;
  $("combo-line").textContent = "LIVE CHAIN · BOUNCES " + bounces + " · CORES " + cores;
}

function finishShot() {
  const { local, scoring } = state.pending || {};
  if (!local) return;
  state.lastResult = { result: local, scoring };
  updateStats(scoring, local);
  renderLists();
  const banner = $("banner");
  if (local.solved) {
    banner.hidden = false;
    banner.textContent = "CHAIN LOCKED · " + scoring.stars + "★ · " + scoring.score;
    setStatus("ALL CORES SHATTERED · COMBO x" + scoring.multiplier.toFixed(2));
    $("combo-line").textContent = "BOUNCES " + local.bounces + " · SIMUL " + local.simultaneous + " · ADJ " + scoring.adjustments;
    if (state.mode === "daily") {
      const card = state.shareText || buildDailyShareCard(state.date, local, scoring);
      state.shareText = card;
      $("share-card").textContent = card;
    }
    if (state.mode === "endless") {
      state.round += 1;
    }
    audio.play("pentatonic-marimba", { step: 4 });
  } else {
    banner.hidden = false;
    banner.textContent = "CHAIN BROKEN · " + local.coresHit + "/" + local.coresTotal + " CORES";
    setStatus("SHOT SPENT · RESET AND RETUNE THE BENCH");
    $("combo-line").textContent = "CORES " + local.coresHit + "/" + local.coresTotal;
  }
  state.firing = false;
}

function resetShot() {
  state.config = initialConfig(state.chamber);
  state.shot = null;
  state.anim = null;
  state.firing = false;
  state.shattered = new Set();
  state.particles = [];
  state.pending = null;
  $("btn-fire").disabled = false;
  $("banner").hidden = true;
  updateStats(null, null);
  drawScope(null);
  setStatus("BENCH RESET · SIGHTLINE ARMED");
  audio.play("hardware-click");
}

function hint() {
  const sol = state.chamber.verifiedSolution;
  if (!sol) return;
  state.config = { aim: sol.aim, mirrors: { ...sol.mirrors } };
  state.shot = null;
  state.anim = null;
  $("banner").hidden = true;
  $("btn-fire").disabled = false;
  state.firing = false;
  renderMeta();
  updateStats(null, null);
  setStatus("HINT APPLIED · SOLUTION ALIGNMENT LOADED");
  audio.play("synth-chime", { step: 2 });
}

$("btn-fire").addEventListener("click", fire);
$("btn-reset").addEventListener("click", resetShot);
$("btn-hint").addEventListener("click", hint);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("CHAIN CARD COPIED"); } catch { setStatus("COPY UNAVAILABLE"); }
});

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    if (state.mode === "endless") state.round = 1;
    loadChamber();
  });
});

window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space") {
    ev.preventDefault();
    fire();
  }
  if (ev.key === "r" || ev.key === "R") resetShot();
});

window.__FORGE_SMOKE__ = async () => {
  if (!state.chamber) return { ok: false };
  const sol = state.chamber.verifiedSolution;
  if (sol) state.config = { aim: sol.aim, mirrors: { ...sol.mirrors } };
  const r = traceShot(state.chamber, state.config);
  return { ok: true, solved: r.solved, cores: r.coresTotal, segments: r.segments.length };
};

window.__RICOCHET__ = {
  state,
  fire,
  hint,
  loadChamber,
  trace: () => traceShot(state.chamber, state.config)
};

function loop() {
  draw();
  requestAnimationFrame(loop);
}

await loadProgress();
loadChamber();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(loop);

void formatShareCard;
