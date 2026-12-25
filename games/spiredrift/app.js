// SpireDrift client — perspective zero-G ring-slalom renderer + SpireLocker vault UI.
import * as E from "./shared/engine.mjs";
import * as L from "./shared/locker.mjs";
import "./shared/core.mjs"; // ensures PublishKit bundles the engine dependency
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("flight");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spiredrift_muted", masterGain: 0.5 });
audio.attachAutoUnlock?.();

const PROGRESS_KEY = "spiredrift_progress_v1";

const state = {
  mode: "campaign",
  courseId: 1,
  date: E.utcDateKey(),
  course: null,
  run: null,
  phase: "ready", // ready | flying | done
  inputs: [],
  locker: L.loadLocker(),
  progress: loadProgress(),
  keys: { left: false, right: false, up: false, down: false },
  pointer: null,
  particles: [],
  popups: [],
  shake: 0,
  flash: 0,
  lastEventIdx: 0,
  stars: {},
  revision: 0,
  serverStreak: 0,
  acc: 0,
  lastTs: 0
};

function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
    return { stars: p.stars || {}, best: p.best || {}, daily: p.daily || {} };
  } catch { return { stars: {}, best: {}, daily: {} }; }
}
function saveProgress() {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.progress)); } catch {}
}

function dailyStreak() {
  const days = Object.keys(state.progress.daily).filter((d) => state.progress.daily[d]).sort();
  if (!days.length) return 0;
  let streak = 0;
  const cur = new Date(state.date + "T00:00:00Z");
  for (;;) {
    const key = cur.toISOString().slice(0, 10);
    if (days.includes(key)) { streak++; cur.setUTCDate(cur.getUTCDate() - 1); }
    else if (streak === 0 && key === state.date) { cur.setUTCDate(cur.getUTCDate() - 1); }
    else break;
  }
  return streak;
}

function sfx(name) {
  try {
    if (name === "ring") audio.play("ping", { palette: "synth-chime" });
    else if (name === "perfect") audio.play("success", { palette: "synth-chime" });
    else if (name === "hit") audio.play("hit", { palette: "alarm-buzz" });
    else if (name === "miss") audio.play("tick", { palette: "hardware-click" });
    else if (name === "finish") audio.play("success", { palette: "pentatonic-marimba" });
  } catch { /* audio optional */ }
}

// ---------- course selection ----------
function freshCourse() {
  if (state.mode === "daily") return E.getDailyCourse(state.date);
  if (state.mode === "endless") return E.getEndlessCourse("endless-" + state.date);
  return E.getCampaignCourse(state.courseId);
}

function unlockedCourse(id) {
  if (id === 1) return true;
  return (state.progress.stars[id - 1] || 0) > 0;
}

function prepare(showOverlay = true) {
  state.course = freshCourse();
  state.run = E.createRun(state.course);
  state.phase = "ready";
  state.inputs = [];
  state.particles = [];
  state.popups = [];
  state.lastEventIdx = 0;
  if (showOverlay) showReadyOverlay();
  renderCourseList();
  updateHud();
}

function courseLabel() {
  const c = state.course;
  if (c.mode === "daily") return "UTC DAILY ORBIT · " + c.date;
  if (c.mode === "endless") return "ENDLESS DRIFT";
  return "COURSE 0" + c.id + " · " + c.name.toUpperCase();
}

function showReadyOverlay() {
  const c = state.course;
  $("overlay").hidden = false;
  $("ov-kicker").textContent = courseLabel();
  $("ov-title").textContent = c.mode === "campaign" ? c.name.toUpperCase() : c.mode === "daily" ? "DAILY ORBIT" : "ENDLESS DRIFT";
  const desc = c.mode === "campaign" ? c.subtitle + ". " : "";
  $("ov-text").textContent = desc + (c.endless ? "Fly until your hull gives out." : c.ringCount + " golden rings.") + " Drag to bank; thread rings dead-centre for PERFECT bonuses.";
  $("ov-share").hidden = true;
  $("btn-launch").hidden = false;
  $("btn-launch").textContent = "LAUNCH";
  $("btn-share").hidden = true;
  $("btn-next").hidden = true;
}

function showResultOverlay() {
  const run = state.run, c = state.course;
  const s = E.runSummary(run);
  $("overlay").hidden = false;
  $("ov-kicker").textContent = courseLabel();
  $("ov-title").textContent = s.crashed ? "HULL BREACH" : "ORBIT COMPLETE";
  const stars = c.endless ? "" : " · " + "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  $("ov-text").textContent = "SCORE " + s.score + stars + "\nRINGS " + s.ringsHit + "/" + (c.endless ? s.ringsHit + s.ringsMissed : c.ringCount) + " · MAX CHAIN " + s.maxStreak + " · HULL " + s.hull + "\n+" + s.shards + " SPIRE SHARDS";
  const card = E.buildShareCard(c, run, dailyStreak());
  state.lastShare = card;
  $("ov-share").textContent = card;
  $("ov-share").hidden = false;
  $("btn-launch").hidden = false;
  $("btn-launch").textContent = "FLY AGAIN";
  $("btn-share").hidden = false;
  $("btn-next").hidden = !(c.mode === "campaign" && s.finished && c.id < 6);
}

function launch() {
  if (state.phase === "flying") return;
  state.course = freshCourse();
  state.run = E.createRun(state.course);
  state.inputs = [];
  state.particles = [];
  state.popups = [];
  state.phase = "flying";
  $("overlay").hidden = true;
  audio.unlock?.();
}

// ---------- input ----------
function currentInput() {
  let ax = 0, ay = 0;
  if (state.keys.left) ax -= 1;
  if (state.keys.right) ax += 1;
  if (state.keys.up) ay -= 1;
  if (state.keys.down) ay += 1;
  if (state.pointer) {
    const run = state.run;
    ax = E.clamp((state.pointer.x - run.x) * 4.0 - run.vx * 0.6, -1, 1);
    ay = E.clamp((state.pointer.y - run.y) * 4.0 - run.vy * 0.6, -1, 1);
  }
  return { ax: Math.round(ax * 1000) / 1000, ay: Math.round(ay * 1000) / 1000 };
}

function pointerToWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = (ev.clientX - rect.left) / rect.width;
  const py = (ev.clientY - rect.top) / rect.height;
  // Inverse of the near-plane mapping used by the renderer for the glider.
  const view = viewMetrics();
  const x = ((px * view.w - view.cx) / view.nearScale) ;
  const y = ((py * view.h - view.gliderY) / view.nearScale);
  return { x: E.clamp(x, -1.05, 1.05), y: E.clamp(y, -1.05, 1.05) };
}

canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  canvas.setPointerCapture?.(ev.pointerId);
  if (state.phase !== "flying") launch();
  state.pointer = pointerToWorld(ev);
});
canvas.addEventListener("pointermove", (ev) => {
  if (state.pointer) state.pointer = pointerToWorld(ev);
});
const releasePointer = () => { state.pointer = null; };
canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);

window.addEventListener("keydown", (ev) => {
  const k = ev.key.toLowerCase();
  if (["arrowleft", "a"].includes(k)) state.keys.left = true;
  else if (["arrowright", "d"].includes(k)) state.keys.right = true;
  else if (["arrowup", "w"].includes(k)) state.keys.up = true;
  else if (["arrowdown", "s"].includes(k)) state.keys.down = true;
  else if (k === " " || k === "enter") { if (state.phase !== "flying" && $("locker-modal").hidden) launch(); }
  else return;
  if (k.startsWith("arrow") || k === " ") ev.preventDefault();
  if (state.phase !== "flying" && k !== " " && k !== "enter" && $("locker-modal").hidden) launch();
});
window.addEventListener("keyup", (ev) => {
  const k = ev.key.toLowerCase();
  if (["arrowleft", "a"].includes(k)) state.keys.left = false;
  else if (["arrowright", "d"].includes(k)) state.keys.right = false;
  else if (["arrowup", "w"].includes(k)) state.keys.up = false;
  else if (["arrowdown", "s"].includes(k)) state.keys.down = false;
});

// ---------- simulation ----------
function stepOnce(forcedInput) {
  const run = state.run;
  const inp = forcedInput || currentInput();
  state.inputs.push([inp.ax, inp.ay]);
  const before = run.events.length;
  E.stepRun(run, inp);
  void before;
  handleEvents();
  if (run.finished || run.crashed) endRun();
}

function handleEvents() {
  const run = state.run;
  // events array is trimmed; track by tick+type signature count
  for (const ev of run.events) {
    if (ev.tick < state.lastEventTick || (ev.tick === state.lastEventTick && ev._seen)) continue;
  }
  const fresh = run.events.filter((e) => !e._seen);
  for (const e of fresh) {
    e._seen = true;
    if (e.type === "ring" || e.type === "perfect") {
      sfx(e.type);
      state.popups.length = 0;
      state.popups.push({ text: (e.type === "perfect" ? "PERFECT +" : "+") + e.gain + (e.mult > 1 ? "  ×" + e.mult : ""), life: 0.9, color: e.type === "perfect" ? "#fff1c2" : "#f5b841" });
      burst(e.type === "perfect" ? 26 : 14, "#f5b841");
    } else if (e.type === "miss") {
      sfx("miss");
      state.popups.length = 0;
      state.popups.push({ text: "CHAIN LOST", life: 0.7, color: "#7d99ad" });
    } else if (e.type === "hit") {
      sfx("hit");
      state.shake = 0.35;
      state.flash = 0.3;
      state.popups.length = 0;
      state.popups.push({ text: "HULL -1", life: 0.8, color: "#ff453a" });
      burst(18, "#ff6b2b");
    }
  }
}

function burst(n, color) {
  const v = viewMetrics();
  const gx = v.cx + state.run.x * v.nearScale;
  const gy = v.gliderY + state.run.y * v.nearScale;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 160;
    state.particles.push({ x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.4, color });
  }
}

async function endRun() {
  state.phase = "done";
  const run = state.run, c = state.course;
  const s = E.runSummary(run);
  sfx(s.crashed ? "hit" : "finish");
  state.locker = L.saveLocker(L.addShards(state.locker, s.shards));
  const key = c.mode === "campaign" ? "course:" + c.id : c.mode === "daily" ? "daily:" + c.date : "endless";
  state.progress.best[key] = Math.max(state.progress.best[key] || 0, s.score);
  if (c.mode === "campaign" && s.finished) state.progress.stars[c.id] = Math.max(state.progress.stars[c.id] || 0, s.stars);
  if (c.mode === "daily" && s.finished) state.progress.daily[c.date] = true;
  saveProgress();
  showResultOverlay();
  renderCourseList();
  updateLockerUi();
  // Authoritative server replay (best effort; static builds use the localStorage shim).
  try {
    const res = await fetch("./api/run", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: state.revision, mode: c.mode, id: c.id, date: c.date, seed: c.seed, inputs: state.inputs })
    });
    if (res.ok) {
      const j = await res.json();
      if (Number.isInteger(j.revision)) state.revision = j.revision;
    } else if (res.status === 409) {
      const boot = await (await fetch("./api/state")).json();
      state.revision = boot.revision;
    }
  } catch { /* offline */ }
}

// ---------- rendering ----------
function viewMetrics() {
  const w = canvas.clientWidth || 960;
  const h = canvas.clientHeight || 600;
  const portrait = h > w;
  const nearScale = Math.min(w, h) * (portrait ? 0.40 : 0.36);
  return { w, h, cx: w / 2, cy: h * (portrait ? 0.40 : 0.42), gliderY: h * (portrait ? 0.66 : 0.68), nearScale, focal: 2.4 };
}

function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const starsBg = Array.from({ length: 140 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12345.6789;
  return { x: a - Math.floor(a), y: b - Math.floor(b), s: 0.4 + ((i * 7) % 10) / 9, tw: (i % 5) / 5 };
});

function project(v, run, x, y, z) {
  const depth = z - run.z;
  const k = v.focal / (v.focal + Math.max(-0.6, depth));
  return { sx: v.cx + (x - run.x * 0.55) * v.nearScale * k, sy: v.cy + (y - run.y * 0.55) * v.nearScale * k, k, depth };
}

function drawBackground(v, run, t) {
  const g = ctx.createRadialGradient(v.cx, v.cy, 10, v.cx, v.cy, Math.max(v.w, v.h) * 0.8);
  g.addColorStop(0, "#0e1a24");
  g.addColorStop(0.55, "#070d13");
  g.addColorStop(1, "#030507");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, v.w, v.h);
  // planet limb
  const pr = Math.max(v.w, v.h) * 0.9;
  const pg = ctx.createRadialGradient(v.cx - pr * 0.2, v.h + pr * 0.72, pr * 0.8, v.cx, v.h + pr * 0.72, pr);
  pg.addColorStop(0, "#1d3b4a");
  pg.addColorStop(0.92, "#0c1d27");
  pg.addColorStop(0.985, "#2f6f86");
  pg.addColorStop(1, "rgba(92,225,230,0)");
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.arc(v.cx, v.h + pr * 0.72, pr, 0, Math.PI * 2);
  ctx.fill();
  // stars
  const drift = (run.z * 6) % 1;
  for (const s of starsBg) {
    const sx = ((s.x + run.x * 0.01) % 1 + 1) % 1 * v.w;
    const sy = ((s.y + drift * 0.02 * s.s) % 1) * v.h;
    ctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 0.001 + s.tw * 6));
    ctx.fillStyle = s.s > 1 ? "#d8fbff" : "#9fb6c6";
    ctx.fillRect(sx, sy, s.s, s.s);
  }
  ctx.globalAlpha = 1;
}

function drawTunnel(v, run) {
  // Orbital corridor: concentric square-ish frames receding to the vanishing point.
  const spacing = 1.2;
  const first = Math.ceil(run.z / spacing) * spacing;
  ctx.lineWidth = 1;
  for (let i = 14; i >= 0; i--) {
    const z = first + i * spacing;
    const p = project(v, run, 0, 0, z);
    const half = 1.25 * v.nearScale * p.k;
    const a = Math.max(0, 0.32 - i * 0.02);
    ctx.strokeStyle = "rgba(92, 225, 230, " + a.toFixed(3) + ")";
    ctx.strokeRect(p.sx - half, p.sy - half, half * 2, half * 2);
    // corner ticks
    ctx.strokeStyle = "rgba(245, 184, 65, " + (a * 0.9).toFixed(3) + ")";
    const t = half * 0.12;
    for (const [cxr, cyr, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(p.sx + cxr * half + dx * t, p.sy + cyr * half);
      ctx.lineTo(p.sx + cxr * half, p.sy + cyr * half);
      ctx.lineTo(p.sx + cxr * half, p.sy + cyr * half + dy * t);
      ctx.stroke();
    }
  }
  // corridor rails
  ctx.strokeStyle = "rgba(92, 225, 230, 0.16)";
  const far = project(v, run, 0, 0, run.z + 18);
  for (const [cxr, cyr] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const near = project(v, run, cxr * 1.25, cyr * 1.25, run.z - 0.5);
    ctx.beginPath();
    ctx.moveTo(near.sx, near.sy);
    ctx.lineTo(far.sx + cxr * 1.25 * v.nearScale * far.k, far.sy + cyr * 1.25 * v.nearScale * far.k);
    ctx.stroke();
  }
}

function drawRing(v, run, o, t) {
  const p = project(v, run, o.x, o.y, o.z);
  if (p.depth < -0.5) return;
  const R = o.r * v.nearScale * p.k;
  const passed = o.z <= run.z;
  const pulse = 0.5 + 0.5 * Math.sin(t * 0.004 + o.idx);
  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.scale(1, 0.92);
  // outer glow
  ctx.shadowColor = "#f5b841";
  ctx.shadowBlur = 18 * p.k + 4;
  ctx.lineWidth = Math.max(1.5, R * 0.16);
  ctx.strokeStyle = passed ? "rgba(201,151,63,0.35)" : "#f5b841";
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  // brass inner rim
  ctx.lineWidth = Math.max(1, R * 0.05);
  ctx.strokeStyle = passed ? "rgba(255,241,194,0.3)" : "#fff1c2";
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.86, 0, Math.PI * 2);
  ctx.stroke();
  // segment ticks
  ctx.strokeStyle = "rgba(255, 107, 43, " + (0.55 + pulse * 0.4).toFixed(3) + ")";
  ctx.lineWidth = Math.max(1, R * 0.06);
  for (let s = 0; s < 8; s++) {
    const a = (s / 8) * Math.PI * 2 + t * 0.0006;
    ctx.beginPath();
    ctx.arc(0, 0, R, a, a + 0.16);
    ctx.stroke();
  }
  // perfect core marker
  ctx.fillStyle = "rgba(255, 241, 194, " + (0.25 + pulse * 0.25).toFixed(3) + ")";
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, R * 0.06), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPylon(v, run, o) {
  const p = project(v, run, o.x, o.y, o.z);
  if (p.depth < -0.5) return;
  const R = o.r * v.nearScale * p.k;
  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.rotate(o.idx * 0.9 + o.z * 0.3);
  // debris pylon: jagged dark asteroid shard with a hot warning core
  const pts = [[-0.55, -1.9], [0.35, -2.2], [0.95, -0.9], [0.7, 0.6], [1.0, 1.7], [0.1, 2.1], [-0.8, 1.5], [-1.05, 0.2], [-0.75, -0.8]];
  const grd = ctx.createLinearGradient(-R, -R * 2, R, R * 2);
  grd.addColorStop(0, "#4a5560");
  grd.addColorStop(0.45, "#2a333c");
  grd.addColorStop(1, "#11171c");
  ctx.fillStyle = grd;
  ctx.beginPath();
  pts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x * R, y * R); else ctx.lineTo(x * R, y * R); });
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 107, 43, 0.9)";
  ctx.lineWidth = Math.max(1, R * 0.1);
  ctx.stroke();
  // facet lines
  ctx.strokeStyle = "rgba(160, 180, 195, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-0.55 * R, -1.9 * R); ctx.lineTo(0.1 * R, -0.2 * R); ctx.lineTo(-0.8 * R, 1.5 * R);
  ctx.moveTo(0.1 * R, -0.2 * R); ctx.lineTo(0.95 * R, -0.9 * R);
  ctx.moveTo(0.1 * R, -0.2 * R); ctx.lineTo(1.0 * R, 1.7 * R);
  ctx.stroke();
  // warning core
  ctx.fillStyle = "#ff453a";
  ctx.shadowColor = "#ff453a";
  ctx.shadowBlur = 8 * p.k;
  ctx.beginPath();
  ctx.arc(0.05 * R, -0.1 * R, Math.max(1, R * 0.22), 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
  // proximity warning ring (unrotated)
  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.strokeStyle = "rgba(255, 69, 58, 0.28)";
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawFinish(v, run) {
  const c = run.course;
  if (c.endless) return;
  const p = project(v, run, 0, 0, c.length);
  if (p.depth < -0.5 || p.depth > 20) return;
  const half = 1.2 * v.nearScale * p.k;
  ctx.save();
  ctx.strokeStyle = "#5ce1e6";
  ctx.lineWidth = Math.max(1.5, 4 * p.k);
  ctx.setLineDash([10 * p.k + 2, 6 * p.k + 2]);
  ctx.strokeRect(p.sx - half, p.sy - half, half * 2, half * 2);
  ctx.setLineDash([]);
  ctx.fillStyle = "#5ce1e6";
  ctx.font = Math.max(8, 14 * p.k) + "px " + "ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("FINISH", p.sx, p.sy + 4 * p.k);
  ctx.restore();
}

function drawGlider(v, run, skin, t) {
  const gx = v.cx + run.x * v.nearScale * 0.45;
  const gy = v.gliderY + run.y * v.nearScale * 0.45;
  const size = Math.min(v.w, v.h) * 0.11;
  const bank = run.bank;
  const flicker = run.invuln > 0 && Math.floor(t / 80) % 2 === 0;
  // exhaust trail
  const boost = run.boost > 0;
  const trailLen = size * (boost ? 3.4 : 2.0) * (state.phase === "flying" ? 1 : 0.6);
  ctx.save();
  ctx.translate(gx, gy);
  const tg = ctx.createLinearGradient(0, size * 0.2, 0, trailLen);
  tg.addColorStop(0, skin.trail.core);
  tg.addColorStop(0.4, skin.trail.glow);
  tg.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = tg;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(-size * 0.12, size * 0.2);
  ctx.lineTo(size * 0.12, size * 0.2);
  ctx.lineTo(size * 0.03, trailLen);
  ctx.lineTo(-size * 0.03, trailLen);
  ctx.closePath();
  ctx.fill();
  if (boost) {
    ctx.fillStyle = skin.trail.spark;
    for (let i = 0; i < 5; i++) {
      const yy = size * 0.4 + ((t * 0.3 + i * 37) % (trailLen - size * 0.3));
      ctx.fillRect(-1.5 + Math.sin(i * 3 + t * 0.01) * size * 0.06, yy, 3, 3);
    }
  }
  ctx.globalAlpha = flicker ? 0.35 : 1;
  // wings (bank rotates/skews)
  ctx.rotate(bank * 0.55);
  ctx.scale(1 - Math.abs(bank) * 0.12, 1);
  const wg = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.4);
  wg.addColorStop(0, skin.wing.edge);
  wg.addColorStop(0.5, skin.wing.body);
  wg.addColorStop(1, skin.wing.panel);
  ctx.fillStyle = wg;
  ctx.strokeStyle = skin.wing.edge;
  ctx.lineWidth = 1.5;
  ctx.shadowColor = skin.wing.glow;
  ctx.shadowBlur = boost ? 18 : 8;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.55);
  ctx.lineTo(size * 1.05, size * 0.32);
  ctx.lineTo(size * 0.55, size * 0.22);
  ctx.lineTo(size * 0.18, size * 0.36);
  ctx.lineTo(-size * 0.18, size * 0.36);
  ctx.lineTo(-size * 0.55, size * 0.22);
  ctx.lineTo(-size * 1.05, size * 0.32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  // panel lines
  ctx.strokeStyle = skin.wing.panel;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.45); ctx.lineTo(size * 0.8, size * 0.28);
  ctx.moveTo(0, -size * 0.45); ctx.lineTo(-size * 0.8, size * 0.28);
  ctx.stroke();
  // fuselage
  ctx.fillStyle = skin.wing.panel;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.62);
  ctx.lineTo(size * 0.14, size * 0.3);
  ctx.lineTo(-size * 0.14, size * 0.3);
  ctx.closePath();
  ctx.fill();
  // badge crest
  ctx.fillStyle = skin.badge.fill;
  ctx.strokeStyle = skin.badge.ring;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -size * 0.05, size * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // reticle showing exact glider position on flight plane (helps aiming)
  const rx = v.cx + (run.x - run.x * 0.55) * v.nearScale;
  const ry = v.cy + (run.y - run.y * 0.55) * v.nearScale;
  ctx.save();
  ctx.strokeStyle = "rgba(230, 242,  248, 0.0)";
  ctx.restore();
  void rx; void ry;
}

function drawHudOverlay(v, run, t) {
  // speed lines when boosting
  if (run.boost > 0 && state.phase === "flying") {
    ctx.strokeStyle = "rgba(245, 184, 65, 0.25)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const r0 = Math.min(v.w, v.h) * 0.48;
      const r1 = r0 + 30 + ((t * 0.4 + i * 13) % 40);
      ctx.beginPath();
      ctx.moveTo(v.cx + Math.cos(a) * r0, v.cy + Math.sin(a) * r0);
      ctx.lineTo(v.cx + Math.cos(a) * r1, v.cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  // instrument corner brackets
  ctx.strokeStyle = "rgba(92, 225, 230, 0.5)";
  ctx.lineWidth = 1;
  const m = 10, L1 = 18;
  for (const [x, y, dx, dy] of [[m, m, 1, 1], [v.w - m, m, -1, 1], [m, v.h - m, 1, -1], [v.w - m, v.h - m, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * L1, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * L1);
    ctx.stroke();
  }
  // heading tape
  ctx.fillStyle = "rgba(125, 153, 173, 0.8)";
  ctx.font = "9px ui-monospace, monospace";
  ctx.textAlign = "center";
  const hdg = Math.round(((run.x + 1) / 2) * 360);
  ctx.fillText("LAT " + run.x.toFixed(2) + "  ·  HDG " + String(hdg).padStart(3, "0") + "  ·  VRT " + run.y.toFixed(2), v.cx, 18);

  // popups
  for (const p of state.popups) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
    ctx.fillStyle = p.color;
    ctx.font = "bold 16px ui-monospace, monospace";
    ctx.fillText(p.text, v.cx, v.h * 0.24 - (0.9 - p.life) * 30);
  }
  ctx.globalAlpha = 1;
  // particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life * 1.5);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  if (state.flash > 0) {
    ctx.fillStyle = "rgba(255, 69, 58, " + (state.flash * 0.6).toFixed(3) + ")";
    ctx.fillRect(0, 0, v.w, v.h);
  }
  if (state.phase === "ready") {
    ctx.fillStyle = "rgba(230,242,248,0.75)";
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillText("STANDBY · DRAG OR PRESS ARROWS TO LAUNCH", v.cx, v.h - 14);
  }
}

function render(t, dt) {
  resizeCanvas();
  const v = viewMetrics();
  const run = state.run;
  if (!run) return;
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 10 * state.shake * 3, (Math.random() - 0.5) * 10 * state.shake * 3);
  drawBackground(v, run, t);
  drawTunnel(v, run);
  const objs = run.course.objects.filter((o) => o.z - run.z > -0.5 && o.z - run.z < 18);
  objs.sort((a, b) => b.z - a.z);
  drawFinish(v, run);
  for (const o of objs) {
    if (o.kind === "ring") drawRing(v, run, o, t);
    else drawPylon(v, run, o);
  }
  const skin = L.resolveSkin(state.locker);
  drawGlider(v, run, skin, t);
  drawHudOverlay(v, run, t);
  ctx.restore();

  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const p of state.popups) p.life -= dt;
  state.popups = state.popups.filter((p) => p.life > 0);
  state.shake = Math.max(0, state.shake - dt);
  state.flash = Math.max(0, state.flash - dt);
}

// ---------- HUD / lists ----------
function updateHud() {
  const run = state.run, c = state.course;
  if (!run) return;
  $("hud-score").textContent = String(Math.round(run.score));
  $("hud-chain").textContent = "×" + run.mult + (run.streak ? " · " + run.streak : "");
  $("hud-rings").textContent = run.ringsHit + "/" + (c.endless ? "∞" : c.ringCount);
  $("hud-hull").textContent = "▮".repeat(Math.max(0, run.hull)) + "▯".repeat(Math.max(0, E.PHYSICS.hull - run.hull));
  const fwd = c.speed * (run.boost > 0 ? E.PHYSICS.boostFactor : 1);
  $("tel-vel").textContent = fwd.toFixed(2) + " km/s";
  $("tel-boost").textContent = run.boost > 0 ? "BOOST " + run.boost.toFixed(1) + "s" : "IDLE";
  $("tel-max").textContent = String(run.maxStreak);
  const key = c.mode === "campaign" ? "course:" + c.id : c.mode === "daily" ? "daily:" + c.date : "endless";
  $("tel-best").textContent = state.progress.best[key] ? String(state.progress.best[key]) : "—";
  const prog = c.endless ? (run.z % 20) / 20 : Math.min(1, run.z / c.length);
  $("progress-fill").style.width = (prog * 100).toFixed(1) + "%";
  $("streak-pill").textContent = "STREAK " + dailyStreak();
}

function renderCourseList() {
  const ol = $("course-list");
  ol.innerHTML = "";
  for (const spec of E.CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const locked = !unlockedCourse(spec.id);
    b.className = "course-item" + (state.mode === "campaign" && spec.id === state.courseId ? " active" : "") + (locked ? " locked" : "");
    const st = state.progress.stars[spec.id] || 0;
    b.innerHTML = '<span class="num">0' + spec.id + '</span><span class="name-text">' + spec.name + '<span class="sub">' + spec.subtitle + '</span></span><span class="stars">' + (locked ? "LOCK" : "★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
    b.disabled = locked;
    b.addEventListener("click", () => { state.courseId = spec.id; prepare(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date + " UTC · STREAK " + dailyStreak();
  $("daily-best").textContent = "BEST " + (state.progress.best["daily:" + state.date] || "—");
  $("endless-best").textContent = "BEST " + (state.progress.best.endless || "—");
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === state.mode));
}

// ---------- locker UI ----------
function updateLockerUi() {
  const l = state.locker;
  $("shard-pill").textContent = "◆ " + l.shards;
  $("locker-shards").textContent = "◆ " + l.shards;
  $("eq-theme").textContent = L.packById(l.equipped.theme).name;
  $("eq-trail").textContent = L.packById(l.equipped.trail).name;
  $("eq-badge").textContent = L.packById(l.equipped.badge).name;
}

function drawPackPreview(cv, pack) {
  const c = cv.getContext("2d");
  const w = cv.width, h = cv.height;
  c.fillStyle = "#04070a";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "rgba(92,225,230,0.15)";
  c.strokeRect(8.5, 8.5, w - 17, h - 17);
  const size = h * 0.42;
  const gx = w * 0.5, gy = h * 0.42;
  const tg = c.createLinearGradient(0, gy, 0, h - 4);
  tg.addColorStop(0, pack.trail.core);
  tg.addColorStop(0.5, pack.trail.glow);
  tg.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = tg;
  c.beginPath();
  c.moveTo(gx - size * 0.12, gy + size * 0.2);
  c.lineTo(gx + size * 0.12, gy + size * 0.2);
  c.lineTo(gx, h - 2);
  c.closePath();
  c.fill();
  const wg = c.createLinearGradient(0, gy - size * 0.5, 0, gy + size * 0.4);
  wg.addColorStop(0, pack.wing.edge);
  wg.addColorStop(0.5, pack.wing.body);
  wg.addColorStop(1, pack.wing.panel);
  c.fillStyle = wg;
  c.strokeStyle = pack.wing.edge;
  c.shadowColor = pack.wing.glow;
  c.shadowBlur = 8;
  c.beginPath();
  c.moveTo(gx, gy - size * 0.55);
  c.lineTo(gx + size * 1.05, gy + size * 0.32);
  c.lineTo(gx + size * 0.55, gy + size * 0.22);
  c.lineTo(gx + size * 0.18, gy + size * 0.36);
  c.lineTo(gx - size * 0.18, gy + size * 0.36);
  c.lineTo(gx - size * 0.55, gy + size * 0.22);
  c.lineTo(gx - size * 1.05, gy + size * 0.32);
  c.closePath();
  c.fill();
  c.stroke();
  c.shadowBlur = 0;
  c.fillStyle = pack.badge.fill;
  c.strokeStyle = pack.badge.ring;
  c.beginPath();
  c.arc(gx, gy - size * 0.05, size * 0.15, 0, Math.PI * 2);
  c.fill();
  c.stroke();
}

function renderLocker() {
  const grid = $("pack-grid");
  grid.innerHTML = "";
  const l = state.locker;
  for (const pack of L.PACKS) {
    const owned = L.isUnlocked(l, pack.id);
    const card = document.createElement("div");
    card.className = "pack" + (owned ? " owned" : "");
    card.dataset.pack = pack.id;
    const cv = document.createElement("canvas");
    cv.width = 220; cv.height = 120;
    drawPackPreview(cv, pack);
    card.appendChild(cv);
    const h = document.createElement("h3");
    h.textContent = pack.name;
    card.appendChild(h);
    const pr = document.createElement("div");
    pr.className = "price";
    pr.textContent = owned ? (pack.price === 0 ? "FREE · OWNED" : "OWNED") : pack.priceLabel + " · ◆ " + pack.shardCost;
    card.appendChild(pr);
    if (owned) {
      const row = document.createElement("div");
      row.className = "slot-btns";
      for (const slot of ["theme", "trail", "badge"]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "slot-btn" + (l.equipped[slot] === pack.id ? " on" : "");
        b.textContent = slot === "theme" ? "WING" : slot.toUpperCase();
        b.addEventListener("click", () => {
          const r = L.equip(state.locker, slot, pack.id);
          if (r.ok) { state.locker = L.saveLocker(r.locker); renderLocker(); updateLockerUi(); }
        });
        row.appendChild(b);
      }
      card.appendChild(row);
    } else {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "unlock-btn";
      b.textContent = "UNLOCK · ◆ " + pack.shardCost;
      b.disabled = l.shards < pack.shardCost;
      b.addEventListener("click", () => {
        const r = L.unlockWithShards(state.locker, pack.id);
        if (r.ok) { state.locker = L.saveLocker(r.locker); renderLocker(); updateLockerUi(); }
      });
      card.appendChild(b);
    }
    grid.appendChild(card);
  }
  updateLockerUi();
}

function openLocker() { state.locker = L.loadLocker(); renderLocker(); $("locker-modal").hidden = false; }
function closeLocker() { $("locker-modal").hidden = true; }

$("btn-locker").addEventListener("click", openLocker);
$("btn-locker-close").addEventListener("click", closeLocker);
$("locker-modal").addEventListener("click", (e) => { if (e.target === $("locker-modal")) closeLocker(); });
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";

document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => {
  state.mode = m.dataset.mode;
  prepare();
}));
$("btn-launch").addEventListener("click", launch);
$("btn-next").addEventListener("click", () => { state.courseId = Math.min(6, state.courseId + 1); prepare(); });
$("btn-share").addEventListener("click", async () => {
  const text = state.lastShare || "";
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; }
  catch { $("btn-share").textContent = "COPY FAILED"; }
  setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1400);
});

window.addEventListener("storage", (e) => {
  if (e.key === L.LOCKER_KEY) { state.locker = L.loadLocker(); updateLockerUi(); if (!$("locker-modal").hidden) renderLocker(); }
});

// ---------- main loop ----------
function frame(ts) {
  const dtReal = Math.min(0.1, (ts - (state.lastTs || ts)) / 1000);
  state.lastTs = ts;
  if (state.phase === "flying" && !state.paused) {
    state.acc += dtReal;
    let guard = 0;
    while (state.acc >= E.DT && guard < 8) {
      stepOnce();
      state.acc -= E.DT;
      guard++;
      if (state.phase !== "flying") break;
    }
  } else if (state.phase === "ready") {
    // idle drift of the standby scene
    state.idleT = (state.idleT || 0) + dtReal;
  }
  render(ts, dtReal);
  updateHud();
  requestAnimationFrame(frame);
}

async function boot() {
  try {
    const res = await fetch("./api/state?date=" + state.date);
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision || 0;
      for (const lv of j.levels || []) {
        const m = /^course:(\d+)$/.exec(lv.levelId);
        if (m) state.progress.stars[m[1]] = Math.max(state.progress.stars[m[1]] || 0, lv.stars);
      }
      for (const d of j.dailyRuns || []) if (d.completed) state.progress.daily[d.dateStr] = true;
    }
  } catch { /* offline */ }
  prepare();
  updateLockerUi();
  requestAnimationFrame(frame);
}

// Debug / capture hooks
window.__SPIREDRIFT__ = {
  state,
  launch,
  prepare,
  openLocker,
  closeLocker,
  setMode(mode, id) { state.mode = mode; if (id) state.courseId = id; prepare(); },
  equip(slot, pack) { const r = L.equip(state.locker, slot, pack); state.locker = L.saveLocker(r.locker); updateLockerUi(); return r.ok; },
  grant(pack) { const l = L.normalizeLocker(state.locker); if (!l.owned.includes(pack)) l.owned.push(pack); state.locker = L.saveLocker(l); updateLockerUi(); },
  // Advance the simulation with the autopilot for n ticks (used for deterministic captures).
  autopilot(n) {
    if (state.phase !== "flying") launch();
    state.paused = true;
    for (let i = 0; i < n && state.phase === "flying"; i++) stepOnce(E.autopilotInput(state.run));
  },
  resume() { state.paused = false; }
};

window.__FORGE_SMOKE__ = () => {
  try {
    const c = E.getCampaignCourse(1);
    const { run } = E.simulateAutopilot(c);
    const locker = L.normalizeLocker({ shards: 10, owned: ["standard-steel"], equipped: { theme: "standard-steel", trail: "standard-steel", badge: "standard-steel" } });
    return { ok: Boolean(run.finished && canvas.width > 0 && locker.owned.length === 1), rings: run.ringsHit, score: Math.round(run.score) };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
};

boot();
