import {
  CAMPAIGN,
  DIR_GLYPH,
  DIRS,
  buildDailyShareCard,
  bumperSet,
  getCampaignRink,
  getDailyRink,
  getEndlessRink,
  replay,
  scoreRun,
  slide,
  solveFrom,
  utcDateKey
} from "./shared/rink.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("rink");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "pivotpath_muted", masterGain: 0.6 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "drift",
  date: utcDateKey(),
  rink: null,
  bset: null,
  pos: [0, 0],
  moves: [],
  history: [],
  revision: 0,
  anim: null,
  hint: null,
  solved: false,
  startedAt: Date.now(),
  stars: {},
  shareCard: null,
  trail: [],
  cleared: 0
};
try { state.stars = JSON.parse(localStorage.getItem("pivotpath_stars") || "{}"); } catch { state.stars = {}; }

// ---------- procedural ice audio ----------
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
function glideSwoosh(cells) {
  const c = ac(); if (!c) return;
  const dur = Math.min(0.55, 0.16 + cells * 0.045);
  const now = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, dur + 0.05);
  const hp = c.createBiquadFilter();
  hp.type = "highpass"; hp.frequency.value = 2400;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass"; bp.Q.value = 2.2;
  bp.frequency.setValueAtTime(5200, now);
  bp.frequency.exponentialRampToValueAtTime(1800, now + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.22, now + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(c.destination);
  src.start(now); src.stop(now + dur + 0.05);
}
function bumperThud(wall) {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(wall ? 150 : 210, now);
  osc.frequency.exponentialRampToValueAtTime(wall ? 60 : 80, now + 0.12);
  const g = c.createGain();
  g.gain.setValueAtTime(0.5, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  osc.connect(g); g.connect(c.destination);
  osc.start(now); osc.stop(now + 0.18);
  const click = c.createBufferSource();
  click.buffer = noiseBuffer(c, 0.03);
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = wall ? 900 : 1800;
  const cg = c.createGain(); cg.gain.setValueAtTime(0.3, now); cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
  click.connect(lp); lp.connect(cg); cg.connect(c.destination);
  click.start(now);
}
function goldChime() {
  const c = ac(); if (!c) return;
  const now = c.currentTime;
  [1046.5, 1318.5, 1568.0, 2093.0].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i % 2 ? "triangle" : "sine";
    o.frequency.value = f;
    const g = c.createGain();
    const t = now + i * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + 0.75);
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

function currentRink() {
  if (state.mode === "daily") return getDailyRink(state.date);
  if (state.mode === "endless") return getEndlessRink(state.round, state.seed);
  return getCampaignRink(state.levelId);
}

function loadRink() {
  state.rink = currentRink();
  state.bset = bumperSet(state.rink);
  state.pos = [...state.rink.start];
  state.moves = [];
  state.history = [];
  state.anim = null;
  state.hint = null;
  state.solved = false;
  state.trail = [];
  state.startedAt = Date.now();
  $("banner").hidden = true;
  renderMeta();
  draw();
}

function renderMeta() {
  const r = state.rink;
  const kicker = state.mode === "daily" ? "DAILY ICE · " + state.date : state.mode === "endless" ? "ENDLESS DRIFT · ROUND " + state.round : "RINK " + String(r.id).padStart(2, "0");
  $("rink-kicker").textContent = kicker + " · " + r.w + "×" + r.h + " · " + r.bumpers.length + " BUMPERS";
  $("rink-name").textContent = r.name;
  $("rink-brief").textContent = r.brief || "";
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date + " UTC";
  $("endless-round").textContent = "DRIFT " + state.round;
  $("endless-best").textContent = "CLEARED " + state.cleared;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  renderLevels();
  updateReadouts();
}

function renderLevels() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = c.id;
    if (c.id === state.levelId) b.classList.add("active");
    const st = state.stars["campaign:" + c.id] || 0;
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="pr">P' + getCampaignRink(c.id).par + (st ? ' <span class="stars">' + "★".repeat(st) + "</span>" : "") + "</span>";
    b.addEventListener("click", () => { state.levelId = c.id; tick(); loadRink(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function updateReadouts() {
  const r = state.rink;
  const n = state.moves.length;
  $("move-readout").textContent = "SLIDES " + n + " / PAR " + r.par;
  $("t-moves").textContent = String(n);
  $("t-par").textContent = String(r.par);
  const best = state.stars[r.key];
  $("t-best").textContent = best ? "★".repeat(best) : "—";
  const s = scoreRun(r, n);
  $("t-stars").textContent = state.solved ? "★".repeat(s.stars) + "☆".repeat(3 - s.stars) : n > r.par ? "OVER" : "☆☆☆";
  $("slide-log").textContent = state.moves.length ? state.moves.map((m) => DIR_GLYPH[m]).join(" ") : "—";
  $("pos-line").textContent = "PUCK " + (state.pos[0] + 1) + "," + (state.pos[1] + 1) + " · PAD " + (r.target[0] + 1) + "," + (r.target[1] + 1);
}

// ---------- drawing ----------
function layout() {
  const r = state.rink;
  const W = canvas.width, H = canvas.height;
  const pad = Math.round(Math.min(W, H) * 0.07);
  const cell = Math.floor(Math.min((W - pad * 2) / r.w, (H - pad * 2) / r.h));
  const ox = Math.round((W - cell * r.w) / 2);
  const oy = Math.round((H - cell * r.h) / 2);
  return { cell, ox, oy };
}
const cx = (L, x) => L.ox + (x + 0.5) * L.cell;
const cy = (L, y) => L.oy + (y + 0.5) * L.cell;

function resizeCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.floor(rect.width));
  const h = Math.max(200, Math.floor(rect.height));
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  draw();
}

function drawSheet(L) {
  const r = state.rink;
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#0e1720";
  ctx.fillRect(0, 0, W, H);
  // sled rail frame
  const fx = L.ox - L.cell * 0.45, fy = L.oy - L.cell * 0.45;
  const fw = r.w * L.cell + L.cell * 0.9, fh = r.h * L.cell + L.cell * 0.9;
  ctx.fillStyle = "#1b2a38";
  ctx.fillRect(fx, fy, fw, fh);
  ctx.strokeStyle = "#3b5166";
  ctx.lineWidth = 2;
  ctx.strokeRect(fx + 3, fy + 3, fw - 6, fh - 6);
  // rivets
  ctx.fillStyle = "#5b748a";
  for (let x = fx + 10; x < fx + fw - 6; x += L.cell * 0.5) {
    ctx.beginPath(); ctx.arc(x, fy + L.cell * 0.22, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x, fy + fh - L.cell * 0.22, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  // ice
  const ix = L.ox, iy = L.oy, iw = r.w * L.cell, ih = r.h * L.cell;
  const g = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
  g.addColorStop(0, "#e6f1fa");
  g.addColorStop(0.5, "#dcebf7");
  g.addColorStop(1, "#cfe1f0");
  ctx.fillStyle = g;
  ctx.fillRect(ix, iy, iw, ih);
  // curling paint: hog lines + house rings at sheet ends (decorative, under grid)
  ctx.save();
  ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
  ctx.strokeStyle = "rgba(37, 99, 235, 0.28)";
  ctx.lineWidth = Math.max(2, L.cell * 0.08);
  ctx.beginPath(); ctx.moveTo(ix, iy + ih * 0.18); ctx.lineTo(ix + iw, iy + ih * 0.18); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ix, iy + ih * 0.82); ctx.lineTo(ix + iw, iy + ih * 0.82); ctx.stroke();
  ctx.strokeStyle = "rgba(220, 38, 38, 0.22)";
  ctx.beginPath(); ctx.moveTo(ix + iw / 2, iy); ctx.lineTo(ix + iw / 2, iy + ih); ctx.stroke();
  for (const hy of [iy, iy + ih]) {
    [0.36, 0.22, 0.09].forEach((rad, i) => {
      ctx.beginPath();
      ctx.fillStyle = i === 0 ? "rgba(37,99,235,0.10)" : i === 1 ? "rgba(255,255,255,0.35)" : "rgba(220,38,38,0.16)";
      ctx.arc(ix + iw / 2, hy, iw * rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
  // grid
  ctx.strokeStyle = "rgba(80, 120, 155, 0.28)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= r.w; x++) { ctx.beginPath(); ctx.moveTo(ix + x * L.cell + 0.5, iy); ctx.lineTo(ix + x * L.cell + 0.5, iy + ih); ctx.stroke(); }
  for (let y = 0; y <= r.h; y++) { ctx.beginPath(); ctx.moveTo(ix, iy + y * L.cell + 0.5); ctx.lineTo(ix + iw, iy + y * L.cell + 0.5); ctx.stroke(); }
  // coordinate ticks
  ctx.fillStyle = "#9fbcd4";
  ctx.font = Math.round(L.cell * 0.26) + "px Menlo, monospace";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let x = 0; x < r.w; x++) ctx.fillText(String(x + 1), cx(L, x), fy + L.cell * 0.22);
  ctx.textAlign = "right";
  for (let y = 0; y < r.h; y++) ctx.fillText(String.fromCharCode(65 + y), ix - L.cell * 0.12, cy(L, y));
  // boards
  ctx.strokeStyle = "#0b1118";
  ctx.lineWidth = 3;
  ctx.strokeRect(ix, iy, iw, ih);
}

function drawTarget(L, t) {
  const [x, y] = state.rink.target;
  const px = cx(L, x), py = cy(L, y);
  const R = L.cell * 0.4;
  const pulse = 1 + Math.sin(t / 380) * 0.05;
  ctx.save();
  ctx.translate(px, py);
  ctx.fillStyle = "rgba(245, 158, 11, 0.22)";
  ctx.beginPath(); ctx.arc(0, 0, R * 1.25 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#92400e"; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = "#fde68a"; ctx.lineWidth = Math.max(1.5, L.cell * 0.05);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.62, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#78350f";
  ctx.beginPath(); ctx.arc(0, 0, R * 0.2, 0, Math.PI * 2); ctx.fill();
  // crosshair ticks
  ctx.strokeStyle = "#b45309"; ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath(); ctx.moveTo(R * 1.05, 0); ctx.lineTo(R * 1.35, 0); ctx.stroke();
  }
  ctx.restore();
}

function drawBumpers(L) {
  for (const [x, y] of state.rink.bumpers) {
    const px = cx(L, x), py = cy(L, y);
    const R = L.cell * 0.33;
    ctx.fillStyle = "rgba(14,23,32,0.18)";
    ctx.beginPath(); ctx.ellipse(px + R * 0.15, py + R * 0.35, R * 1.05, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createRadialGradient(px - R * 0.35, py - R * 0.4, R * 0.1, px, py, R);
    g.addColorStop(0, "#fca5a5");
    g.addColorStop(0.45, "#ef4444");
    g.addColorStop(1, "#991b1b");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#450a0a"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "#fecaca";
    ctx.beginPath(); ctx.arc(px, py, R * 0.28, 0, Math.PI * 2); ctx.fill();
  }
}

function drawTrail(L) {
  if (state.trail.length < 1) return;
  ctx.save();
  ctx.strokeStyle = "rgba(14, 116, 144, 0.35)";
  ctx.lineWidth = Math.max(2, L.cell * 0.08);
  ctx.setLineDash([]);
  ctx.beginPath();
  const pts = [state.rink.start, ...state.trail];
  ctx.moveTo(cx(L, pts[0][0]), cy(L, pts[0][1]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(cx(L, pts[i][0]), cy(L, pts[i][1]));
  ctx.stroke();
  ctx.restore();
}

function drawGhosts(L) {
  if (state.solved) return;
  const [x, y] = state.pos;
  for (const d of DIRS) {
    const s = slide(state.rink, x, y, d, state.bset);
    if (!s.moved) continue;
    const hint = state.hint === d;
    ctx.save();
    ctx.strokeStyle = hint ? "rgba(180, 83, 9, 0.95)" : "rgba(8, 90, 115, 0.85)";
    ctx.lineWidth = hint ? Math.max(3, L.cell * 0.09) : Math.max(1.5, L.cell * 0.045);
    ctx.setLineDash(hint ? [] : [L.cell * 0.16, L.cell * 0.12]);
    const x1 = cx(L, x), y1 = cy(L, y), x2 = cx(L, s.x), y2 = cy(L, s.y);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    // arrowhead pointing into the stop cell
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const ah = Math.max(6, L.cell * (hint ? 0.26 : 0.2));
    ctx.setLineDash([]);
    ctx.fillStyle = hint ? "#b45309" : "rgba(8, 90, 115, 0.9)";
    ctx.beginPath();
    ctx.moveTo(x2 - Math.cos(ang) * L.cell * 0.16, y2 - Math.sin(ang) * L.cell * 0.16);
    ctx.lineTo(x2 - Math.cos(ang) * (L.cell * 0.16 + ah) + Math.sin(ang) * ah * 0.5, y2 - Math.sin(ang) * (L.cell * 0.16 + ah) - Math.cos(ang) * ah * 0.5);
    ctx.lineTo(x2 - Math.cos(ang) * (L.cell * 0.16 + ah) - Math.sin(ang) * ah * 0.5, y2 - Math.sin(ang) * (L.cell * 0.16 + ah) + Math.cos(ang) * ah * 0.5);
    ctx.closePath();
    ctx.fill();
    // stop marker
    ctx.setLineDash([]);
    ctx.fillStyle = hint ? "#b45309" : "rgba(14,116,144,0.8)";
    ctx.beginPath(); ctx.arc(cx(L, s.x), cy(L, s.y), hint ? L.cell * 0.11 : L.cell * 0.07, 0, Math.PI * 2); ctx.fill();
    if (hint) {
      ctx.fillStyle = "#b45309";
      ctx.font = "bold " + Math.round(L.cell * 0.34) + "px Menlo, monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(DIR_GLYPH[d], (cx(L, x) + cx(L, s.x)) / 2 + L.cell * 0.25, (cy(L, y) + cy(L, s.y)) / 2 - L.cell * 0.25);
    }
    ctx.restore();
  }
}

function drawStart(L) {
  const [x, y] = state.rink.start;
  const x0 = L.ox + x * L.cell, y0 = L.oy + y * L.cell;
  ctx.save();
  ctx.strokeStyle = "rgba(30, 41, 59, 0.7)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(x0 + 3, y0 + 3, L.cell - 6, L.cell - 6);
  ctx.setLineDash([]);
  ctx.fillStyle = "#1e293b";
  ctx.font = "bold " + Math.max(8, Math.round(L.cell * 0.2)) + "px Menlo, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("START", x0 + 4, y0 + 4);
  ctx.restore();
}

function drawPuck(L, px, py) {
  const R = L.cell * 0.36;
  ctx.save();
  ctx.fillStyle = "rgba(14,23,32,0.25)";
  ctx.beginPath(); ctx.ellipse(px + 2, py + R * 0.45, R * 1.05, R * 0.7, 0, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createRadialGradient(px - R * 0.3, py - R * 0.35, R * 0.1, px, py, R);
  g.addColorStop(0, "#475569");
  g.addColorStop(0.6, "#1e293b");
  g.addColorStop(1, "#0b1120");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = Math.max(1.5, L.cell * 0.045); ctx.stroke();
  ctx.strokeStyle = "#ef4444"; ctx.lineWidth = Math.max(1.5, L.cell * 0.05);
  ctx.beginPath(); ctx.arc(px, py, R * 0.55, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#e2e8f0";
  ctx.beginPath(); ctx.arc(px, py, R * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function draw(t = performance.now()) {
  if (!state.rink) return;
  const L = layout();
  drawSheet(L);
  drawTrail(L);
  drawStart(L);
  drawTarget(L, t);
  drawBumpers(L);
  if (!state.anim) drawGhosts(L);
  let px = cx(L, state.pos[0]), py = cy(L, state.pos[1]);
  if (state.anim) {
    const a = state.anim;
    const k = Math.min(1, (t - a.t0) / a.dur);
    const e = 1 - Math.pow(1 - k, 2);
    px = a.x0 + (a.x1 - a.x0) * e;
    py = a.y0 + (a.y1 - a.y0) * e;
  }
  drawPuck(L, px, py);
}

function loop(t) {
  draw(t);
  if (state.anim && t - state.anim.t0 >= state.anim.dur) {
    const done = state.anim.onDone;
    state.anim = null;
    if (done) done();
  }
  requestAnimationFrame(loop);
}

// ---------- play ----------
function doSlide(dir) {
  if (!state.rink || state.anim || state.solved) return;
  const s = slide(state.rink, state.pos[0], state.pos[1], dir, state.bset);
  if (!s.moved) { bumperThud(true); return; }
  const L = layout();
  state.anim = {
    t0: performance.now(),
    dur: 120 + s.path.length * 45,
    x0: cx(L, state.pos[0]), y0: cy(L, state.pos[1]),
    x1: cx(L, s.x), y1: cy(L, s.y),
    onDone: () => {
      state.history.push([...state.pos]);
      state.pos = [s.x, s.y];
      state.moves.push(dir);
      state.trail.push([s.x, s.y]);
      state.hint = null;
      bumperThud(s.hit === "wall");
      updateReadouts();
      if (state.pos[0] === state.rink.target[0] && state.pos[1] === state.rink.target[1]) onSolved();
    }
  };
  glideSwoosh(s.path.length);
}

function rebuildTrail() {
  const rep = replay(state.rink, state.moves);
  state.trail = rep.trail.map((t) => t.to);
}

function undo() {
  if (state.anim || !state.history.length) return;
  state.pos = state.history.pop();
  state.moves.pop();
  state.solved = false;
  state.hint = null;
  $("banner").hidden = true;
  rebuildTrail();
  tick();
  updateReadouts();
}

async function onSolved() {
  state.solved = true;
  goldChime();
  const r = state.rink;
  const scoring = scoreRun(r, state.moves.length, Date.now() - state.startedAt);
  const prev = state.stars[r.key] || 0;
  state.stars[r.key] = Math.max(prev, scoring.stars);
  try { localStorage.setItem("pivotpath_stars", JSON.stringify(state.stars)); } catch {}
  const banner = $("banner");
  banner.hidden = false;
  banner.innerHTML = "<strong>GOLD PAD · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</strong>" + state.moves.length + " slides · Par " + r.par + " · score " + scoring.score;
  if (state.mode === "daily") {
    state.shareCard = buildDailyShareCard(state.date, r, state.moves.length);
    $("share-card").textContent = state.shareCard;
  }
  if (state.mode === "endless") {
    state.cleared = Math.max(state.cleared, state.round);
    $("btn-next-round").hidden = false;
    $("endless-best").textContent = "CLEARED " + state.cleared;
  }
  updateReadouts();
  renderLevels();
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    rinkId: state.levelId,
    date: state.date,
    round: state.round,
    seed: state.seed,
    moves: state.moves,
    timeMs: Date.now() - state.startedAt
  };
  let res = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 409) {
    body.expectedRevision = res.json.currentRevision;
    res = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  if (res.status === 200 && res.json) {
    if (Number.isInteger(res.json.revision)) state.revision = res.json.revision;
    $("revision-pill").textContent = "REV " + state.revision;
    if (res.json.shareCard) { state.shareCard = res.json.shareCard; $("share-card").textContent = res.json.shareCard; }
    if (res.json.state && res.json.state.streak !== undefined) $("daily-streak").textContent = "STREAK " + res.json.state.streak;
  }
}

function showHint() {
  if (!state.rink || state.solved) return;
  const s = solveFrom(state.rink, state.pos[0], state.pos[1]);
  state.hint = s && s.moves.length ? s.moves[0] : null;
  tick();
  $("status-line").textContent = state.hint ? "GHOST HINT · SLIDE " + state.hint + " · " + s.distance + " TO PAD" : "NO ROUTE FROM HERE";
}

// ---------- input ----------
const KEYS = { ArrowUp: "U", ArrowRight: "R", ArrowDown: "D", ArrowLeft: "L", w: "U", d: "R", s: "D", a: "L", W: "U", D: "R", S: "D", A: "L" };
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (KEYS[e.key]) { e.preventDefault(); doSlide(KEYS[e.key]); return; }
  if (e.key === "z" || e.key === "Z") undo();
  if (e.key === "r" || e.key === "R") loadRink();
  if (e.key === "h" || e.key === "H") showHint();
});
document.querySelectorAll(".dbtn").forEach((b) => b.addEventListener("click", () => doSlide(b.dataset.dir)));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", () => { tick(); loadRink(); });
$("btn-hint").addEventListener("click", showHint);
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
if (audio.isMuted()) { $("btn-mute").textContent = "SOUND OFF"; $("btn-mute").setAttribute("aria-pressed", "true"); }

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  $("btn-next-round").hidden = true;
  tick();
  loadRink();
}));
$("btn-next-round").addEventListener("click", () => {
  state.round = Math.min(99, state.round + 1);
  $("btn-next-round").hidden = true;
  loadRink();
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY ICE CARD"; }, 1200); } catch { $("btn-share").textContent = "SELECT CARD"; }
});

let touch = null;
canvas.addEventListener("pointerdown", (e) => { touch = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  touch = null;
  if (Math.hypot(dx, dy) < 18) {
    // tap a direction relative to the puck
    const rect = canvas.getBoundingClientRect();
    const L = layout();
    const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
    const px = (e.clientX - rect.left) * sx, py = (e.clientY - rect.top) * sy;
    const vx = px - cx(L, state.pos[0]), vy = py - cy(L, state.pos[1]);
    if (Math.hypot(vx, vy) < L.cell * 0.4) return;
    doSlide(Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? "R" : "L") : (vy > 0 ? "D" : "U"));
    return;
  }
  doSlide(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "R" : "L") : (dy > 0 ? "D" : "U"));
});

window.__PIVOTPATH__ = {
  state,
  loadRink,
  doSlide,
  showHint,
  applySolutionSteps(n) {
    const sol = state.rink.solution;
    for (let i = 0; i < n && i < sol.length; i++) {
      const dir = sol[i];
      const s = slide(state.rink, state.pos[0], state.pos[1], dir, state.bset);
      state.history.push([...state.pos]);
      state.pos = [s.x, s.y];
      state.moves.push(dir);
      state.trail.push([s.x, s.y]);
    }
    updateReadouts();
    draw();
  }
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
  loadRink();
  resizeCanvas();
  requestAnimationFrame(loop);
}
window.addEventListener("resize", resizeCanvas);
boot();
