import {
  BALL_R,
  CUP_R,
  DT,
  WALL_T,
  WORLD,
  buildDailyShareCard,
  gateAt,
  getCampaignHole,
  getDailyHole,
  getEndlessHole,
  inBoost,
  inEllipse,
  listCampaign,
  previewShot,
  scoreRun,
  stepBall,
  utcDateKey
} from "./shared/course.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("course");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "flipgolf_muted", masterGain: 0.55 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const MARGIN = 26; // limestone surround in world units
const MAX_PULL = 150;

const state = {
  mode: "campaign",
  holeId: 1,
  round: 1,
  seed: "links",
  date: utcDateKey(),
  hole: null,
  ball: null,
  strokes: 0,
  shots: [],
  history: [],
  rolling: false,
  shotTime: 0,
  still: 0,
  aim: null,
  hint: null,
  holed: false,
  revision: 0,
  startedAt: Date.now(),
  stars: {},
  best: {},
  trail: [],
  particles: [],
  flagWave: 0,
  endlessVsPar: 0,
  shareCard: null,
  lastEvents: []
};
try { state.stars = JSON.parse(localStorage.getItem("flipgolf_stars") || "{}"); } catch { state.stars = {}; }
try { state.best = JSON.parse(localStorage.getItem("flipgolf_best") || "{}"); } catch { state.best = {}; }

// ---------- audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function noiseBuffer(c, seconds) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function puttClick(power) {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator();
  o.type = "triangle";
  o.frequency.setValueAtTime(420 + power * 300, now);
  o.frequency.exponentialRampToValueAtTime(160, now + 0.06);
  const g = c.createGain();
  g.gain.setValueAtTime(0.35, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
  o.connect(g); g.connect(c.destination);
  o.start(now); o.stop(now + 0.09);
}
function stoneTick(speed, gate) {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator();
  o.type = "sine";
  const f = gate ? 520 : 300;
  o.frequency.setValueAtTime(f, now);
  o.frequency.exponentialRampToValueAtTime(f * 0.5, now + 0.07);
  const g = c.createGain();
  const v = Math.min(0.4, 0.08 + speed / 1800);
  g.gain.setValueAtTime(v, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  o.connect(g); g.connect(c.destination);
  o.start(now); o.stop(now + 0.1);
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(c, 0.025);
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2600;
  const ng = c.createGain(); ng.gain.setValueAtTime(v * 0.6, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
  n.connect(bp); bp.connect(ng); ng.connect(c.destination);
  n.start(now);
}
function cupDrop() {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  [660, 880, 1320].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i === 2 ? "triangle" : "sine";
    o.frequency.value = f;
    const g = c.createGain();
    const t = now + i * 0.08;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + 0.55);
  });
}
function tick() { audio.play("hardware-click"); }

// ---------- data ----------
async function api(pathname, opts) {
  try {
    const res = await fetch(pathname, opts);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  } catch {
    return { status: 0, json: {} };
  }
}

function currentHole() {
  if (state.mode === "daily") return getDailyHole(state.date);
  if (state.mode === "endless") return getEndlessHole(state.round, state.seed);
  return getCampaignHole(state.holeId);
}

function loadHole() {
  state.hole = currentHole();
  state.ball = { x: state.hole.tee.x, y: state.hole.tee.y, vx: 0, vy: 0, holed: false };
  state.strokes = 0;
  state.shots = [];
  state.history = [];
  state.rolling = false;
  state.aim = null;
  state.hint = null;
  state.holed = false;
  state.trail = [];
  state.particles = [];
  state.startedAt = Date.now();
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  updateReadouts();
  renderHoleList();
}

function persist() {
  try {
    localStorage.setItem("flipgolf_stars", JSON.stringify(state.stars));
    localStorage.setItem("flipgolf_best", JSON.stringify(state.best));
  } catch {}
}

// ---------- actions ----------
function putt(angle, power) {
  if (state.rolling || state.holed || !(power > 0.02)) return false;
  state.history.push({ x: state.ball.x, y: state.ball.y, strokes: state.strokes, shots: state.shots.length });
  const speed = 70 + (760 - 70) * Math.min(1, power);
  state.ball.vx = Math.cos(angle) * speed;
  state.ball.vy = Math.sin(angle) * speed;
  state.strokes++;
  state.shots.push({ angle, power: Math.min(1, power) });
  state.rolling = true;
  state.shotTime = 0;
  state.still = 0;
  state.hint = null;
  state.trail = [{ x: state.ball.x, y: state.ball.y }];
  puttClick(power);
  updateReadouts();
  return true;
}

function undo() {
  if (state.rolling || !state.history.length || state.holed) return;
  const h = state.history.pop();
  state.ball = { x: h.x, y: h.y, vx: 0, vy: 0, holed: false };
  state.strokes = h.strokes;
  state.shots = state.shots.slice(0, h.shots);
  state.hint = null;
  state.trail = [];
  tick();
  updateReadouts();
}

function showHint() {
  if (!state.hole || state.rolling || state.holed) return;
  const sol = state.hole.solution;
  if (!sol || !sol.length) return;
  // Hint is the solver's opening line from the tee; from later lies, aim straight at the cup.
  if (state.strokes === 0 && state.history.length === 0) state.hint = { ...sol[0], label: "CADDIE LINE" };
  else {
    const dx = state.hole.cup.x - state.ball.x, dy = state.hole.cup.y - state.ball.y;
    const d = Math.hypot(dx, dy);
    state.hint = { angle: Math.atan2(dy, dx), power: Math.max(0.25, Math.min(1, d / 520)), label: "CUP LINE" };
  }
  tick();
  updateReadouts();
}

async function onHoled() {
  state.holed = true;
  state.rolling = false;
  cupDrop();
  const h = state.hole;
  const scoring = scoreRun(h, state.strokes, Date.now() - state.startedAt);
  const prev = state.stars[h.key] || 0;
  state.stars[h.key] = Math.max(prev, scoring.stars);
  if (!state.best[h.key] || state.strokes < state.best[h.key]) state.best[h.key] = state.strokes;
  persist();
  burst(h.cup.x, h.cup.y);
  const banner = $("banner");
  banner.hidden = false;
  let extra = "";
  if (state.mode === "campaign" && state.holeId < 9) extra = " · tap next hole";
  banner.innerHTML = "<strong>" + scoring.label + " · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</strong>" + state.strokes + (state.strokes === 1 ? " stroke" : " strokes") + " · Par " + h.par + extra;
  if (state.mode === "daily") {
    state.shareCard = buildDailyShareCard(state.date, h, state.strokes);
    $("share-card").textContent = state.shareCard;
  }
  if (state.mode === "endless") {
    state.endlessVsPar += state.strokes - h.par;
    $("endless-total").textContent = "VS PAR " + (state.endlessVsPar > 0 ? "+" : "") + state.endlessVsPar;
    $("btn-next-round").hidden = false;
  }
  updateReadouts();
  renderHoleList();
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    holeId: state.holeId,
    date: state.date,
    round: state.round,
    seed: state.seed,
    shots: state.shots,
    timeMs: Date.now() - state.startedAt
  };
  const res = await api("/api/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 200 && res.json) {
    state.revision = res.json.revision ?? state.revision;
    $("revision-pill").textContent = "REV " + state.revision;
    if (res.json.shareCard) { state.shareCard = res.json.shareCard; $("share-card").textContent = res.json.shareCard; }
    const streak = res.json.state && res.json.state.streak;
    if (streak !== undefined) $("daily-streak").textContent = "STREAK " + streak;
  } else if (res.status === 409) {
    const s = await api("/api/state");
    if (s.status === 200) { state.revision = s.json.revision || 0; $("revision-pill").textContent = "REV " + state.revision; }
  }
}

function burst(x, y) {
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const sp = 60 + Math.random() * 120;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0.9, color: i % 3 === 0 ? "#e63946" : i % 3 === 1 ? "#efe9dc" : "#f2d27a" });
  }
}

function nextHole() {
  if (state.mode === "campaign") {
    if (state.holeId < 9) { state.holeId++; loadHole(); }
  } else if (state.mode === "endless") {
    state.round++;
    loadHole();
  }
}

// ---------- simulation ----------
let acc = 0;
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.flagWave += dt;
  if (state.rolling) {
    acc += dt;
    const events = [];
    while (acc >= DT && state.rolling) {
      stepBall(state.hole, state.ball, state.shotTime, events);
      state.shotTime += DT;
      acc -= DT;
      if (state.ball.holed) { onHoled(); break; }
      const sp = Math.hypot(state.ball.vx, state.ball.vy);
      const onBoost = (state.hole.boosts || []).some((b) => inBoost(state.ball.x, state.ball.y, b));
      if (sp < 7 && !onBoost) { state.still++; if (state.still > 3) { state.rolling = false; state.ball.vx = 0; state.ball.vy = 0; } }
      else state.still = 0;
      if (state.shotTime > 14) { state.rolling = false; state.ball.vx = 0; state.ball.vy = 0; }
    }
    if (state.rolling || state.holed) state.trail.push({ x: state.ball.x, y: state.ball.y });
    for (const e of events) {
      if (e.type === "wall" || e.type === "bumper" || e.type === "gate") stoneTick(e.speed, e.type === "gate");
    }
    if (!state.rolling && !state.holed) updateReadouts();
  } else acc = 0;
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  draw();
  requestAnimationFrame(loop);
}

// ---------- rendering ----------
let view = { scale: 1, ox: 0, oy: 0, dpr: 1 };
function resizeCanvas() {
  const wrap = canvas.parentElement;
  const availW = Math.max(120, wrap.clientWidth - 4);
  const availH = Math.max(160, wrap.clientHeight - 4);
  const aspect = (WORLD.w + MARGIN * 2) / (WORLD.h + MARGIN * 2);
  let cssH = availH;
  let cssW = cssH * aspect;
  if (cssW > availW) { cssW = availW; cssH = cssW / aspect; }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = Math.floor(cssW) + "px";
  canvas.style.height = Math.floor(cssH) + "px";
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  const scale = (cssW * dpr) / (WORLD.w + MARGIN * 2);
  view = { scale, ox: MARGIN * scale, oy: MARGIN * scale, dpr };
}
const X = (x) => view.ox + x * view.scale;
const Y = (y) => view.oy + y * view.scale;
const S = (v) => v * view.scale;

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStone(s, fill, edge, shadow) {
  const x1 = X(s.x1), y1 = Y(s.y1), x2 = X(s.x2), y2 = Y(s.y2);
  ctx.lineCap = "round";
  ctx.strokeStyle = shadow;
  ctx.lineWidth = S(s.t * 2 + 3);
  ctx.beginPath(); ctx.moveTo(x1 + S(2), y1 + S(4)); ctx.lineTo(x2 + S(2), y2 + S(4)); ctx.stroke();
  ctx.strokeStyle = edge;
  ctx.lineWidth = S(s.t * 2 + 2);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.strokeStyle = fill;
  ctx.lineWidth = S(s.t * 2 - 2);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  // chisel highlight
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = Math.max(1, S(1.4));
  ctx.beginPath(); ctx.moveTo(x1 - S(1), y1 - S(1.5)); ctx.lineTo(x2 - S(1), y2 - S(1.5)); ctx.stroke();
}

function draw() {
  if (!state.hole) return;
  const h = state.hole;
  const W = canvas.width, Hh = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // limestone surround with block joints
  ctx.fillStyle = "#efe9dc";
  ctx.fillRect(0, 0, W, Hh);
  ctx.strokeStyle = "rgba(150, 136, 110, 0.35)";
  ctx.lineWidth = Math.max(1, S(1));
  const bw = S(44), bh = S(22);
  for (let row = 0, y = 0; y < Hh; row++, y += bh) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    const off = row % 2 ? bw / 2 : 0;
    for (let x = off; x < W; x += bw) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + bh); ctx.stroke(); }
  }

  // fairway
  const fx = X(0), fy = Y(0), fw = S(WORLD.w), fh = S(WORLD.h);
  ctx.save();
  ctx.shadowColor = "rgba(20, 30, 22, 0.35)";
  ctx.shadowBlur = S(10);
  ctx.fillStyle = "#1c4d36";
  ctx.fillRect(fx, fy, fw, fh);
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.rect(fx, fy, fw, fh); ctx.clip();
  ctx.fillStyle = "#276949";
  const stripeH = S(50);
  for (let y = fy, i = 0; y < fy + fh; y += stripeH, i++) if (i % 2 === 0) ctx.fillRect(fx, y, fw, stripeH);
  // mowing sheen
  const sheen = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
  sheen.addColorStop(0, "rgba(255, 248, 220, 0.10)");
  sheen.addColorStop(0.5, "rgba(255, 248, 220, 0)");
  sheen.addColorStop(1, "rgba(0, 20, 10, 0.12)");
  ctx.fillStyle = sheen;
  ctx.fillRect(fx, fy, fw, fh);

  // sand traps
  for (const s of h.sand || []) {
    ctx.save();
    ctx.translate(X(s.x), Y(s.y));
    ctx.scale(1, s.ry / s.rx);
    ctx.fillStyle = "#cdb07a";
    ctx.beginPath(); ctx.arc(S(1.5), S(2.5), S(s.rx + 3), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e2c58f";
    ctx.beginPath(); ctx.arc(0, 0, S(s.rx), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(140, 110, 60, 0.35)";
    ctx.lineWidth = Math.max(1, S(1));
    for (let r = s.rx * 0.35; r < s.rx; r += s.rx * 0.3) { ctx.beginPath(); ctx.arc(0, 0, S(r), 0.3, 2.4); ctx.stroke(); }
    ctx.fillStyle = "rgba(120, 90, 45, 0.28)";
    for (let i = 0; i < 18; i++) {
      const a = i * 2.399, rr = (i / 18) * s.rx * 0.85;
      ctx.beginPath(); ctx.arc(Math.cos(a) * S(rr), Math.sin(a) * S(rr), Math.max(0.6, S(1)), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // boost strips
  for (const b of h.boosts || []) {
    const x = X(b.x), y = Y(b.y), w = S(b.w), hh = S(b.h);
    ctx.fillStyle = "rgba(244, 185, 66, 0.22)";
    ctx.fillRect(x, y, w, hh);
    ctx.strokeStyle = "#f4b942";
    ctx.lineWidth = Math.max(1, S(1.6));
    ctx.setLineDash([S(6), S(4)]);
    ctx.strokeRect(x, y, w, hh);
    ctx.setLineDash([]);
    const dx = Math.cos(b.dir), dy = Math.sin(b.dir);
    ctx.fillStyle = "#f4b942";
    const count = Math.max(2, Math.floor(b.h / 34));
    for (let i = 0; i < count; i++) {
      const cy = b.y + ((i + 0.5) / count) * b.h;
      const cx = b.x + b.w / 2;
      const px = -dy, py = dx;
      const size = 9;
      ctx.beginPath();
      ctx.moveTo(X(cx + dx * size), Y(cy + dy * size));
      ctx.lineTo(X(cx - dx * size * 0.6 + px * size), Y(cy - dy * size * 0.6 + py * size));
      ctx.lineTo(X(cx - dx * size * 0.1), Y(cy - dy * size * 0.1));
      ctx.lineTo(X(cx - dx * size * 0.6 - px * size), Y(cy - dy * size * 0.6 - py * size));
      ctx.closePath();
      ctx.fill();
    }
  }

  // tee marker
  ctx.strokeStyle = "rgba(239, 233, 220, 0.55)";
  ctx.lineWidth = Math.max(1, S(1.5));
  ctx.beginPath(); ctx.arc(X(h.tee.x), Y(h.tee.y), S(BALL_R + 7), 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "rgba(239, 233, 220, 0.7)";
  ctx.font = "700 " + Math.max(8, S(9)) + "px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText("TEE", X(h.tee.x), Y(h.tee.y) + S(BALL_R + 20));

  // trail
  if (state.trail.length > 1) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = Math.max(1, S(2));
    ctx.beginPath();
    state.trail.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    ctx.stroke();
  }

  // cup
  const cx = X(h.cup.x), cy = Y(h.cup.y);
  ctx.fillStyle = "rgba(239, 233, 220, 0.35)";
  ctx.beginPath(); ctx.ellipse(cx, cy + S(2), S(CUP_R + 6), S(CUP_R + 4), 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#0d2419";
  ctx.beginPath(); ctx.ellipse(cx, cy, S(CUP_R), S(CUP_R * 0.82), 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#efe9dc";
  ctx.lineWidth = Math.max(1, S(1.5));
  ctx.beginPath(); ctx.ellipse(cx, cy, S(CUP_R), S(CUP_R * 0.82), 0, Math.PI, Math.PI * 2); ctx.stroke();

  // flag pole + crimson flag
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = S(3);
  ctx.beginPath(); ctx.moveTo(cx + S(3), cy + S(3)); ctx.lineTo(cx + S(3), cy - S(62)); ctx.stroke();
  ctx.strokeStyle = "#f7f3e8";
  ctx.lineWidth = Math.max(1.5, S(2.2));
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - S(64)); ctx.stroke();
  const wave = Math.sin(state.flagWave * 4) * S(3);
  ctx.fillStyle = "#e63946";
  ctx.beginPath();
  ctx.moveTo(cx, cy - S(64));
  ctx.quadraticCurveTo(cx + S(16), cy - S(62) + wave, cx + S(32), cy - S(54) + wave);
  ctx.quadraticCurveTo(cx + S(16), cy - S(48) - wave, cx, cy - S(44));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(cx, cy - S(64), S(3), S(20));

  // limestone bumpers
  for (const w of h.walls || []) drawStone(w, "#efe9dc", "#b9ad95", "rgba(8, 24, 16, 0.38)");

  // moving gates
  const gt = state.rolling || state.holed ? state.shotTime : 0;
  for (const g of h.gates || []) {
    const s = gateAt(g, gt);
    // sweep track: show the full travel of the moving gate
    const e1 = gateAt({ ...g, amp: g.amp }, 0);
    const ax = g.axis === "x" ? g.amp : 0, ay = g.axis === "y" ? g.amp : 0;
    void e1;
    ctx.save();
    ctx.strokeStyle = "rgba(239, 233, 220, 0.38)";
    ctx.lineWidth = S((g.t ?? WALL_T) * 2 + 6);
    ctx.setLineDash([S(5), S(5)]);
    ctx.beginPath();
    ctx.moveTo(X((g.x1 + g.x2) / 2 - ax), Y((g.y1 + g.y2) / 2 - ay));
    ctx.lineTo(X((g.x1 + g.x2) / 2 + ax), Y((g.y1 + g.y2) / 2 + ay));
    ctx.stroke();
    ctx.restore();
    drawStone(s, "#cfc4ad", "#7d7261", "rgba(8, 24, 16, 0.4)");
    ctx.fillStyle = "#e63946";
    ctx.beginPath(); ctx.arc(X((s.x1 + s.x2) / 2), Y((s.y1 + s.y2) / 2), S(3), 0, Math.PI * 2); ctx.fill();
  }

  // hint
  if (state.hint && !state.rolling && !state.holed) drawAim(state.hint.angle, state.hint.power, true);

  // aim
  if (state.aim && !state.rolling && !state.holed) {
    const a = state.aim;
    // pull-back band
    ctx.strokeStyle = "rgba(239, 233, 220, 0.45)";
    ctx.lineWidth = Math.max(1, S(1.5));
    ctx.setLineDash([S(7), S(6)]);
    ctx.beginPath(); ctx.moveTo(X(state.ball.x), Y(state.ball.y)); ctx.lineTo(X(a.px), Y(a.py)); ctx.stroke();
    ctx.setLineDash([]);
    if (a.power > 0.02) drawAim(a.angle, a.power, false);
  }

  // ball
  const b = state.ball;
  if (!(state.holed && false)) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.beginPath(); ctx.ellipse(X(b.x) + S(2), Y(b.y) + S(3), S(BALL_R), S(BALL_R * 0.8), 0, 0, Math.PI * 2); ctx.fill();
    const grad = ctx.createRadialGradient(X(b.x) - S(2.5), Y(b.y) - S(3), S(1), X(b.x), Y(b.y), S(BALL_R));
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#d9d6cc");
    ctx.fillStyle = state.holed ? "rgba(240,240,235,0.0)" : grad;
    ctx.beginPath(); ctx.arc(X(b.x), Y(b.y), S(BALL_R), 0, Math.PI * 2); ctx.fill();
    if (!state.holed) {
      ctx.strokeStyle = "rgba(60, 60, 55, 0.45)";
      ctx.lineWidth = Math.max(1, S(1));
      ctx.stroke();
    }
  }

  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / 0.9);
    ctx.fillStyle = p.color;
    ctx.fillRect(X(p.x) - S(2), Y(p.y) - S(2), S(4), S(4));
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // hole plate on surround
  ctx.fillStyle = "#6d6250";
  ctx.font = "700 " + Math.max(9, S(11)) + "px Menlo, monospace";
  ctx.textAlign = "left";
  ctx.fillText("HOLE " + String(h.id || h.round || "D").padStart(2, "0"), S(8), S(17));
  ctx.textAlign = "right";
  ctx.fillText("PAR " + h.par, W - S(8), S(17));
}

function drawAim(angle, power, hint) {
  const b = state.ball;
  const maxLen = 70 + power * 150;
  const pv = previewShot(state.hole, { x: b.x, y: b.y }, angle, power, maxLen);
  const pts = pv.pts;
  let dist = 0;
  let lastDot = -99;
  for (let i = 1; i < pts.length; i++) {
    dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (dist - lastDot < 11) continue;
    lastDot = dist;
    const r = Math.max(2, S(3.6 - (dist / maxLen) * 1.3));
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(10, 30, 20, 0.55)";
    ctx.beginPath(); ctx.arc(X(pts[i].x) + S(0.8), Y(pts[i].y) + S(1.2), r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hint ? "#f6d36b" : "#fbfaf6";
    ctx.beginPath(); ctx.arc(X(pts[i].x), Y(pts[i].y), r, 0, Math.PI * 2); ctx.fill();
  }
  // arrowhead at the end of the dotted line shows shot direction
  if (pts.length > 2) {
    const e = pts[pts.length - 1];
    const q = pts[Math.max(0, pts.length - 4)];
    const ang = Math.atan2(e.y - q.y, e.x - q.x);
    const L = Math.max(6, S(9));
    ctx.fillStyle = hint ? "#f6d36b" : "#fbfaf6";
    ctx.beginPath();
    ctx.moveTo(X(e.x) + Math.cos(ang) * L, Y(e.y) + Math.sin(ang) * L);
    ctx.lineTo(X(e.x) + Math.cos(ang + 2.5) * L, Y(e.y) + Math.sin(ang + 2.5) * L);
    ctx.lineTo(X(e.x) + Math.cos(ang - 2.5) * L, Y(e.y) + Math.sin(ang - 2.5) * L);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // power ring around ball
  ctx.strokeStyle = hint ? "#f2d27a" : power > 0.85 ? "#e63946" : "#fbfaf6";
  ctx.lineWidth = Math.max(2, S(3));
  ctx.beginPath();
  ctx.arc(X(b.x), Y(b.y), S(BALL_R + 6), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
  ctx.stroke();
}

// ---------- pointer: 1-finger drag-to-putt ----------
function toWorld(e) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
  const px = (e.clientX - rect.left) * sx, py = (e.clientY - rect.top) * sy;
  return { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale };
}
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (state.rolling) return;
  if (state.holed) { nextHole(); return; }
  canvas.setPointerCapture(e.pointerId);
  const p = toWorld(e);
  drag = { id: e.pointerId, sx: p.x, sy: p.y };
  state.aim = { px: p.x, py: p.y, angle: 0, power: 0 };
  e.preventDefault();
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const p = toWorld(e);
  const dx = p.x - drag.sx, dy = p.y - drag.sy;
  const len = Math.hypot(dx, dy);
  const power = Math.min(1, len / MAX_PULL);
  // slingshot: pull back, shoot opposite the pull
  const angle = Math.atan2(-dy, -dx);
  state.aim = { px: state.ball.x + dx, py: state.ball.y + dy, angle, power };
});
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const a = state.aim;
  drag = null;
  state.aim = null;
  if (a && a.power > 0.04) putt(a.angle, a.power);
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", () => { drag = null; state.aim = null; });

// ---------- UI ----------
function renderHoleList() {
  const ol = $("hole-list");
  ol.innerHTML = "";
  let total = 0, played = 0;
  for (const c of listCampaign()) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    const st = state.stars["campaign:" + c.id] || 0;
    const best = state.best["campaign:" + c.id];
    if (best) { total += best; played++; }
    if (state.mode === "campaign" && c.id === state.holeId) btn.className = "current";
    btn.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="st">' + (st ? "★".repeat(st) : "PAR " + c.par) + "</span>";
    btn.addEventListener("click", () => { state.mode = "campaign"; state.holeId = c.id; setMode("campaign", true); loadHole(); tick(); });
    li.appendChild(btn);
    ol.appendChild(li);
  }
  $("course-total").textContent = played ? "BEST TOTAL " + total + " · " + played + "/9 HOLED" : "PAR TOTAL " + listCampaign().reduce((s, c) => s + c.par, 0);
}

function setMode(mode, keep) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "daily") $("daily-date").textContent = state.date + " UTC";
  if (mode === "endless") $("endless-round").textContent = "HOLE " + state.round;
  if (!keep) loadHole();
}

function updateReadouts() {
  const h = state.hole;
  if (!h) return;
  const label = state.mode === "daily" ? "DAILY HOLE · " + state.date : state.mode === "endless" ? "ENDLESS · HOLE " + state.round : "HOLE " + String(h.id).padStart(2, "0");
  $("hole-kicker").textContent = label + " · PAR " + h.par;
  $("hole-name").textContent = h.name || "Hole";
  $("stroke-readout").textContent = "STROKES " + state.strokes + " / PAR " + h.par;
  $("t-strokes").textContent = String(state.strokes);
  $("t-par").textContent = String(h.par);
  const best = state.best[h.key];
  $("t-best").textContent = best ? String(best) : "—";
  const st = state.stars[h.key] || 0;
  $("t-stars").textContent = "★".repeat(st) + "☆".repeat(3 - st);
  $("putt-log").textContent = state.shots.length ? state.shots.map((s, i) => (i + 1) + ". " + Math.round(((s.angle * 180 / Math.PI) + 360) % 360) + "° · " + Math.round(s.power * 100) + "%").join("\n") : "—";
  $("pos-line").textContent = "BALL " + Math.round(state.ball.x) + "," + Math.round(state.ball.y);
  const feats = [];
  if ((h.walls || []).length) feats.push(h.walls.length + " limestone");
  if ((h.sand || []).length) feats.push(h.sand.length + " sand");
  if ((h.boosts || []).length) feats.push(h.boosts.length + " boost");
  if ((h.gates || []).length) feats.push(h.gates.length + " gate");
  $("hole-brief").textContent = (feats.length ? feats.join(" · ") + " · " : "") + "drag back, release to putt";
  if (state.mode === "endless") $("endless-round").textContent = "HOLE " + state.round;
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
}

document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => { setMode(m.dataset.mode); tick(); }));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", () => { loadHole(); tick(); });
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", () => { nextHole(); tick(); });
$("btn-mute").addEventListener("click", () => { audio.toggleMute(); updateReadouts(); });
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || buildDailyShareCard(state.date, state.hole, state.strokes);
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch { $("share-card").textContent = text; }
});
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k === "z") undo();
  else if (k === "r") loadHole();
  else if (k === "h") showHint();
  else if (k === "enter" && state.holed) nextHole();
});
$("banner").style.pointerEvents = "auto";
$("banner").addEventListener("click", () => { if (state.holed) nextHole(); });

window.__FLIPGOLF__ = {
  state,
  loadHole,
  putt,
  showHint,
  nextHole,
  setMode,
  /** Replay the first n solver putts instantly (for captures). */
  applySolution(n) {
    const sol = state.hole.solution || [];
    for (let i = 0; i < n && i < sol.length && !state.holed; i++) {
      state.history.push({ x: state.ball.x, y: state.ball.y, strokes: state.strokes, shots: state.shots.length });
      state.shots.push({ ...sol[i] });
      state.strokes++;
    }
    updateReadouts();
  },
  /** Show a held aim for captures. */
  previewAim(angle, power) {
    state.aim = { px: state.ball.x - Math.cos(angle) * power * MAX_PULL, py: state.ball.y - Math.sin(angle) * power * MAX_PULL, angle, power };
  }
};

window.__FORGE_SMOKE__ = () => {
  const h = getCampaignHole(1);
  const ok = !!h && Array.isArray(h.solution) && h.solution.length > 0 && !!state.hole;
  return { ok, hole: state.hole && state.hole.key, par: state.hole && state.hole.par };
};

async function boot() {
  const res = await api("/api/state");
  if (res.status === 200 && res.json) {
    state.revision = res.json.revision || 0;
    $("revision-pill").textContent = "REV " + state.revision;
    if (res.json.streak !== undefined) $("daily-streak").textContent = "STREAK " + res.json.streak;
    for (const l of res.json.levels || []) state.stars[l.levelId] = Math.max(state.stars[l.levelId] || 0, l.stars || 0);
    const today = (res.json.dailyRuns || []).find((d) => d.dateStr === state.date && d.shareGrid);
    if (today) { state.shareCard = today.shareGrid; $("share-card").textContent = today.shareGrid; }
  }
  loadHole();
  resizeCanvas();
  requestAnimationFrame(loop);
}
window.addEventListener("resize", resizeCanvas);
if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(canvas.parentElement);
boot();
