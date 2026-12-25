import {
  CAMPAIGN,
  applyFold,
  buildDailyShareCard,
  cloneState,
  createState,
  evaluate,
  foldGeometry,
  foldLabel,
  getCampaignSheet,
  getDailySheet,
  getEndlessSheet,
  legalFolds,
  mirrorCell,
  starsFor,
  utcDateKey
} from "./shared/fold.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("sheet");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "mirrorfold_muted", masterGain: 0.7 });

const COLORS = { washi: "#f4efe4", deep: "#e9e0cf", back: "#d8ccb5", sumi: "#181a1d", vermilion: "#d63628", indigo: "#274c77", rule: "#b9ab90" };

const state = {
  mode: "campaign",
  sheetId: 1,
  round: 1,
  date: utcDateKey(),
  sheet: null,
  game: null,
  history: [],
  revision: 0,
  hints: 0,
  hintFold: null,
  hover: null,
  drag: null,
  anim: null,
  cursor: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: JSON.parse(localStorage.getItem("mirrorfold_stars") || "{}"),
  startedAt: performance.now(),
  solvedShown: false
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (data.streak && typeof data.streak === "object") state.progress.streak = data.streak.currentStreak || 0;
    else if (typeof data.streak === "number") state.progress.streak = data.streak;
  } catch {
    // static hosting: local progress only
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

// ---------- Audio: paper rustle + koto/woodblock ----------
function actx() {
  try { audio.unlock?.(); } catch {}
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx.ctx) actx.ctx = new AC();
  if (actx.ctx.state === "suspended") actx.ctx.resume().catch(() => {});
  return actx.ctx;
}
function paperRustle() {
  if (audio.isMuted()) return;
  const c = actx();
  if (!c) return;
  const dur = 0.26;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const t = i / d.length;
    const env = Math.sin(Math.PI * Math.min(1, t * 1.2)) * (1 - t * 0.6);
    const crackle = Math.random() < 0.08 ? 2.2 : 1;
    d[i] = (Math.random() * 2 - 1) * env * crackle * 0.5;
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(1800, c.currentTime);
  bp.frequency.exponentialRampToValueAtTime(4200, c.currentTime + dur);
  bp.Q.value = 0.9;
  const g = c.createGain();
  g.gain.value = 0.55;
  src.connect(bp).connect(g).connect(c.destination);
  src.start();
}
function kotoChime(step = 0) {
  if (audio.isMuted()) return;
  const c = actx();
  if (!c) return;
  const scale = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33];
  const f = scale[step % scale.length];
  const now = c.currentTime;
  // koto pluck: bright triangle with fast decay + slight pitch drop
  const o = c.createOscillator();
  o.type = "triangle";
  o.frequency.setValueAtTime(f * 1.01, now);
  o.frequency.exponentialRampToValueAtTime(f, now + 0.08);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(0.28, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
  o.connect(g).connect(c.destination);
  o.start(now);
  o.stop(now + 0.95);
  const h = c.createOscillator();
  h.type = "sine";
  h.frequency.value = f * 3;
  const hg = c.createGain();
  hg.gain.setValueAtTime(0.08, now);
  hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
  h.connect(hg).connect(c.destination);
  h.start(now);
  h.stop(now + 0.32);
  // woodblock tick
  const w = c.createOscillator();
  w.type = "square";
  w.frequency.setValueAtTime(1150, now);
  w.frequency.exponentialRampToValueAtTime(760, now + 0.05);
  const wg = c.createGain();
  wg.gain.setValueAtTime(0.09, now);
  wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
  w.connect(wg).connect(c.destination);
  w.start(now);
  w.stop(now + 0.08);
}

// ---------- Sheet loading ----------
function loadSheet() {
  const s = state;
  if (s.mode === "daily") s.sheet = getDailySheet(s.date);
  else if (s.mode === "endless") s.sheet = getEndlessSheet(s.round, "fold");
  else s.sheet = getCampaignSheet(s.sheetId);
  s.game = createState(s.sheet);
  s.history = [];
  s.hints = 0;
  s.hintFold = null;
  s.solvedShown = false;
  s.startedAt = performance.now();
  s.cursor = 0;
  $("banner").hidden = true;
  $("btn-next").hidden = true;
  renderMeta();
  renderPanels();
  updateLedger();
}

function renderMeta() {
  const sh = state.sheet;
  if (state.mode === "campaign") {
    $("sheet-kicker").textContent = "SHEET " + String(sh.id).padStart(2, "0") + " · " + sh.n + "×" + sh.n;
    $("sheet-brief").textContent = (CAMPAIGN[sh.id - 1]?.teaches || "") + "";
  } else if (state.mode === "daily") {
    $("sheet-kicker").textContent = "DAILY CREASE · " + sh.date + " · " + sh.n + "×" + sh.n;
    $("sheet-brief").textContent = "One UTC-seeded sheet for everyone today. Finish within par for three stars.";
  } else {
    $("sheet-kicker").textContent = "ENDLESS FOLD · ROUND " + sh.round + " · " + sh.n + "×" + sh.n;
    $("sheet-brief").textContent = "Reverse-unfolded sheet. Clear it to open the next round.";
  }
  $("sheet-name").textContent = sh.name;
}

function starsText(n) {
  return "★".repeat(n) + "☆".repeat(3 - n);
}

function levelStars(key) {
  const lv = state.progress.levels.find((l) => l.levelId === key);
  return Math.max(lv ? lv.stars || 0 : 0, state.localStars[key] || 0);
}

function renderPanels() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  const list = $("sheet-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.short = String(c.id).padStart(2, "0");
    if (state.mode === "campaign" && c.id === state.sheetId) b.classList.add("active");
    const st = levelStars("campaign:" + c.id);
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="name">' + c.name + '</span><span class="stars">' + (st ? "★".repeat(st) : "·") + "</span>";
    b.addEventListener("click", () => { state.sheetId = c.id; loadSheet(); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("daily-date").textContent = state.date;
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  $("endless-round").textContent = "ROUND " + state.round;
  $("endless-best").textContent = "CLEARED " + (Number(localStorage.getItem("mirrorfold_endless") || 0));
}

function updateLedger() {
  const ev = evaluate(state.sheet, state.game);
  $("stat-folds").textContent = String(state.game.folds.length);
  $("stat-par").textContent = String(state.sheet.par);
  $("stat-seated").textContent = ev.matched + "/" + ev.targets;
  $("stat-stray").textContent = String(ev.stray);
  const log = $("fold-log");
  log.innerHTML = "";
  if (!state.game.folds.length) log.innerHTML = '<li class="empty">No folds yet.</li>';
  state.game.folds.forEach((f, i) => {
    const li = document.createElement("li");
    li.textContent = (i + 1) + ". " + foldLabel(f);
    log.appendChild(li);
  });
  return ev;
}

// ---------- Geometry on canvas ----------
let view = { ox: 0, oy: 0, cell: 10, size: 100 };
function layout() {
  const wrap = canvas.parentElement;
  const cssSize = Math.max(200, Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = cssSize + "px";
  canvas.style.height = cssSize + "px";
  canvas.width = Math.floor(cssSize * dpr);
  canvas.height = Math.floor(cssSize * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = state.sheet ? state.sheet.n : 6;
  const margin = Math.max(26, cssSize * 0.07);
  const cell = (cssSize - margin * 2) / n;
  view = { ox: margin, oy: margin, cell, size: cssSize, n };
}
const px = (x) => view.ox + x * view.cell;
const py = (y) => view.oy + y * view.cell;

function cellActive(rect, x, y) {
  return x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1;
}

// ---------- Drawing ----------
function drawPaperTexture(x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = "rgba(120,100,70,0.10)";
  ctx.lineWidth = 0.6;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 90; i++) {
    const fx = x + rnd() * w;
    const fy = y + rnd() * h;
    const len = 6 + rnd() * 18;
    const a = rnd() * Math.PI;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(a) * len, fy + Math.sin(a) * len * 0.4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSeal(cx, cy, r, matched) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = COLORS.vermilion;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.fillStyle = matched ? "rgba(214,54,40,0.16)" : "rgba(214,54,40,0.05)";
  const s = r * 1.25;
  ctx.beginPath();
  ctx.rect(-s, -s, s * 2, s * 2);
  ctx.fill();
  ctx.stroke();
  // carved inner strokes of a hanko
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(-s * 0.62, -s * 0.25); ctx.lineTo(s * 0.62, -s * 0.25);
  ctx.moveTo(-s * 0.62, s * 0.3); ctx.lineTo(s * 0.62, s * 0.3);
  ctx.moveTo(0, -s * 0.7); ctx.lineTo(0, s * 0.7);
  ctx.stroke();
  ctx.restore();
}

function drawInk(cx, cy, r, count) {
  ctx.save();
  ctx.fillStyle = COLORS.sumi;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.92, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(24,26,29,0.25)";
  ctx.beginPath();
  ctx.ellipse(cx + r * 0.55, cy + r * 0.45, r * 0.35, r * 0.22, 0.5, 0, Math.PI * 2);
  ctx.fill();
  if (count > 1) {
    ctx.fillStyle = COLORS.washi;
    ctx.font = "600 " + Math.round(r * 1.05) + "px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(count), cx, cy + 1);
  }
  ctx.restore();
}

function draw() {
  if (!state.sheet) return;
  const sh = state.sheet;
  const g = state.game;
  const n = sh.n;
  const S = view.size;
  ctx.clearRect(0, 0, S, S);

  // cutting mat under the sheet
  ctx.fillStyle = "#efe7d8";
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = "rgba(39,76,119,0.18)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= S; i += 24) {
    ctx.beginPath(); ctx.moveTo(i + 0.5, 0); ctx.lineTo(i + 0.5, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i + 0.5); ctx.lineTo(S, i + 0.5); ctx.stroke();
  }

  const x0 = px(0), y0 = py(0), w = n * view.cell;
  ctx.save();
  ctx.shadowColor = "rgba(24,26,29,0.22)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = COLORS.washi;
  ctx.fillRect(x0, y0, w, w);
  ctx.restore();
  drawPaperTexture(x0, y0, w, w);

  // folded-away cells: back of the paper
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!cellActive(g.rect, x, y)) {
        ctx.fillStyle = "#d3c6ad";
        ctx.fillRect(px(x), py(y), view.cell + 0.5, view.cell + 0.5);
        ctx.strokeStyle = "rgba(24,26,29,0.06)";
        ctx.beginPath();
        ctx.moveTo(px(x), py(y) + view.cell);
        ctx.lineTo(px(x) + view.cell, py(y));
        ctx.stroke();
      }
    }
  }

  // cell grid on active paper
  ctx.strokeStyle = "rgba(24,26,29,0.10)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo(px(i), py(0)); ctx.lineTo(px(i), py(n)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px(0), py(i)); ctx.lineTo(px(n), py(i)); ctx.stroke();
  }

  // fold edges: shadow line along boundary of active rect
  ctx.save();
  ctx.strokeStyle = "rgba(24,26,29,0.55)";
  ctx.lineWidth = 2.5;
  const r = g.rect;
  if (r.x0 > 0) { ctx.beginPath(); ctx.moveTo(px(r.x0), py(r.y0)); ctx.lineTo(px(r.x0), py(r.y1)); ctx.stroke(); }
  if (r.x1 < n) { ctx.beginPath(); ctx.moveTo(px(r.x1), py(r.y0)); ctx.lineTo(px(r.x1), py(r.y1)); ctx.stroke(); }
  if (r.y0 > 0) { ctx.beginPath(); ctx.moveTo(px(r.x0), py(r.y0)); ctx.lineTo(px(r.x1), py(r.y0)); ctx.stroke(); }
  if (r.y1 < n) { ctx.beginPath(); ctx.moveTo(px(r.x0), py(r.y1)); ctx.lineTo(px(r.x1), py(r.y1)); ctx.stroke(); }
  ctx.restore();

  // sheet border
  ctx.strokeStyle = COLORS.sumi;
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, y0, w, w);

  // indigo crease guides on active interior lines
  ctx.save();
  ctx.strokeStyle = COLORS.indigo;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 5]);
  for (let k = r.x0 + 1; k < r.x1; k++) {
    ctx.beginPath(); ctx.moveTo(px(k), py(r.y0)); ctx.lineTo(px(k), py(r.y1)); ctx.stroke();
  }
  for (let k = r.y0 + 1; k < r.y1; k++) {
    ctx.beginPath(); ctx.moveTo(px(r.x0), py(k)); ctx.lineTo(px(r.x1), py(k)); ctx.stroke();
  }
  ctx.restore();

  // targets (only meaningful on active paper, but draw faded if folded away)
  const radius = view.cell * 0.3;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!sh.targets[y][x]) continue;
      const active = cellActive(g.rect, x, y);
      ctx.save();
      ctx.globalAlpha = active ? 1 : 0.25;
      const matched = active && g.ink[y][x] > 0;
      drawSeal(px(x) + view.cell / 2, py(y) + view.cell / 2, radius * 1.05, matched);
      ctx.restore();
    }
  }
  // ink
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      if (g.ink[y][x] > 0) drawInk(px(x) + view.cell / 2, py(y) + view.cell / 2, radius * 0.82, g.ink[y][x]);
    }
  }

  // hover / hint preview
  const preview = state.drag && state.drag.preview ? state.drag.preview : state.hover;
  const showFold = state.hintFold || preview;
  if (showFold) {
    const geo = foldGeometry(g.rect, showFold);
    if (geo) {
      ctx.save();
      ctx.fillStyle = state.hintFold ? "rgba(39,76,119,0.24)" : "rgba(39,76,119,0.16)";
      ctx.fillRect(px(geo.flap.x0), py(geo.flap.y0), (geo.flap.x1 - geo.flap.x0) * view.cell, (geo.flap.y1 - geo.flap.y0) * view.cell);
      ctx.strokeStyle = COLORS.indigo;
      ctx.lineWidth = 4;
      if (showFold.axis === "v") {
        ctx.beginPath(); ctx.moveTo(px(showFold.line), py(g.rect.y0)); ctx.lineTo(px(showFold.line), py(g.rect.y1)); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(px(g.rect.x0), py(showFold.line)); ctx.lineTo(px(g.rect.x1), py(showFold.line)); ctx.stroke();
      }
      // ghost mirrors of ink on flap
      ctx.globalAlpha = 0.45;
      for (let y = geo.flap.y0; y < geo.flap.y1; y++) for (let x = geo.flap.x0; x < geo.flap.x1; x++) {
        if (g.ink[y][x] > 0) {
          const [mx, my] = mirrorCell(showFold, x, y);
          ctx.strokeStyle = COLORS.sumi;
          ctx.lineWidth = 2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(px(mx) + view.cell / 2, py(my) + view.cell / 2, radius * 0.9, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // fold animation: flap turning over
  if (state.anim) {
    const a = state.anim;
    const t = Math.min(1, (performance.now() - a.t0) / a.dur);
    const f = a.fold;
    const flap = a.flap;
    ctx.save();
    const scale = Math.cos(Math.PI * t);
    if (f.axis === "v") {
      ctx.translate(px(f.line), 0);
      ctx.scale(Math.max(0.02, Math.abs(scale)) * (t < 0.5 ? 1 : -1) * (f.side === "lo" ? 1 : -1) * (f.side === "lo" ? 1 : -1), 1);
      ctx.translate(-px(f.line), 0);
    } else {
      ctx.translate(0, py(f.line));
      ctx.scale(1, Math.max(0.02, Math.abs(scale)));
      ctx.translate(0, -py(f.line));
    }
    ctx.fillStyle = t < 0.5 ? COLORS.washi : "#e2d7c2";
    ctx.globalAlpha = 0.95;
    ctx.fillRect(px(flap.x0), py(flap.y0), (flap.x1 - flap.x0) * view.cell, (flap.y1 - flap.y0) * view.cell);
    ctx.restore();
    if (t >= 1) state.anim = null;
  }

  // registration marks
  ctx.strokeStyle = COLORS.indigo;
  ctx.lineWidth = 1;
  const m = 10;
  for (const [cx, cy] of [[x0 - m, y0 - m], [x0 + w + m, y0 - m], [x0 - m, y0 + w + m], [x0 + w + m, y0 + w + m]]) {
    ctx.beginPath(); ctx.moveTo(cx - 6, cy); ctx.lineTo(cx + 6, cy); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6); ctx.stroke();
  }
}

// ---------- Input ----------
function pointerPos(ev) {
  const b = canvas.getBoundingClientRect();
  return { x: (ev.clientX - b.left) * (view.size / b.width), y: (ev.clientY - b.top) * (view.size / b.height) };
}

function nearestCrease(p) {
  const g = state.game;
  const r = g.rect;
  const gx = (p.x - view.ox) / view.cell;
  const gy = (p.y - view.oy) / view.cell;
  let best = null;
  const tol = 0.42;
  for (let k = r.x0 + 1; k < r.x1; k++) {
    const d = Math.abs(gx - k);
    if (d < tol && gy > r.y0 - 0.3 && gy < r.y1 + 0.3 && (!best || d < best.d)) best = { axis: "v", line: k, d };
  }
  for (let k = r.y0 + 1; k < r.y1; k++) {
    const d = Math.abs(gy - k);
    if (d < tol && gx > r.x0 - 0.3 && gx < r.x1 + 0.3 && (!best || d < best.d)) best = { axis: "h", line: k, d };
  }
  return best ? { axis: best.axis, line: best.line, gx, gy } : null;
}

function defaultSide(axis, line) {
  const r = state.game.rect;
  const lo = axis === "v" ? line - r.x0 : line - r.y0;
  const hi = axis === "v" ? r.x1 - line : r.y1 - line;
  if (lo <= hi && foldGeometry(r, { axis, line, side: "lo" })) return "lo";
  if (foldGeometry(r, { axis, line, side: "hi" })) return "hi";
  return "lo";
}

function doFold(fold) {
  if (state.anim) return false;
  const before = evaluate(state.sheet, state.game);
  const snapshot = cloneState(state.game);
  const geo = foldGeometry(state.game.rect, fold);
  const res = applyFold(state.game, fold);
  if (!res.ok) return false;
  state.history.push(snapshot);
  state.hintFold = null;
  paperRustle();
  state.anim = { fold, flap: geo.flap, t0: performance.now(), dur: 260 };
  const after = updateLedger();
  if (after.matched > before.matched) kotoChime(after.matched);
  if (after.solved) onSolved(after);
  return true;
}

async function onSolved() {
  if (state.solvedShown) return;
  state.solvedShown = true;
  const folds = state.game.folds.length;
  const par = state.sheet.par;
  let stars = Math.max(1, starsFor(folds, par) - (state.hints ? 1 : 0));
  const banner = $("banner");
  banner.innerHTML = "印 · SEATED<small>" + folds + " FOLD" + (folds === 1 ? "" : "S") + " · PAR " + par + " · " + starsText(stars) + "</small>";
  setTimeout(() => { banner.hidden = false; }, 280);
  kotoChime(0); setTimeout(() => kotoChime(2), 140); setTimeout(() => kotoChime(4), 280);
  const key = state.mode === "campaign" ? "campaign:" + state.sheetId : state.mode === "daily" ? "daily:" + state.date : "endless:" + state.round;
  state.localStars[key] = Math.max(state.localStars[key] || 0, stars);
  localStorage.setItem("mirrorfold_stars", JSON.stringify(state.localStars));
  if (state.mode === "daily") {
    $("share-card").textContent = buildDailyShareCard(state.date, { folds, par, hints: state.hints });
  }
  if (state.mode === "endless") {
    const best = Number(localStorage.getItem("mirrorfold_endless") || 0);
    localStorage.setItem("mirrorfold_endless", String(Math.max(best, state.round)));
  }
  const next = $("btn-next");
  if (state.mode === "campaign" && state.sheetId < 8) { next.hidden = false; next.textContent = "NEXT SHEET"; }
  if (state.mode === "endless") { next.hidden = false; next.textContent = "NEXT ROUND"; }
  try {
    const body = {
      expectedRevision: state.revision,
      mode: state.mode,
      sheetId: state.sheetId,
      date: state.date,
      round: state.round,
      seed: "fold",
      folds: state.game.folds,
      hints: state.hints,
      timeMs: Math.round(performance.now() - state.startedAt)
    };
    const { res, data } = await api("/api/fold/commit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) {
      state.revision = data.revision;
      if (data.state) {
        if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
        if (data.state.streak) state.progress.streak = data.state.streak.currentStreak || 0;
      }
      if (data.shareCard) $("share-card").textContent = data.shareCard;
      $("revision-pill").textContent = "REV " + state.revision;
    }
  } catch {
    // offline static
  }
  renderPanels();
}

canvas.addEventListener("pointerdown", (ev) => {
  if (!state.sheet || state.solvedShown) return;
  const p = pointerPos(ev);
  const c = nearestCrease(p);
  state.drag = { start: p, crease: c, preview: null, moved: false, gx: (p.x - view.ox) / view.cell, gy: (p.y - view.oy) / view.cell };
  canvas.setPointerCapture?.(ev.pointerId);
});

canvas.addEventListener("pointermove", (ev) => {
  if (!state.sheet) return;
  const p = pointerPos(ev);
  if (state.drag) {
    const d = state.drag;
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (Math.hypot(dx, dy) > 8) d.moved = true;
    // choose crease crossed by drag if none at start
    const gx = (p.x - view.ox) / view.cell;
    const gy = (p.y - view.oy) / view.cell;
    let crease = d.crease;
    const r = state.game.rect;
    if (!crease && d.moved) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        const a = Math.min(d.gx, gx), b = Math.max(d.gx, gx);
        for (let k = r.x0 + 1; k < r.x1; k++) if (k > a && k < b) { crease = { axis: "v", line: k }; break; }
      } else {
        const a = Math.min(d.gy, gy), b = Math.max(d.gy, gy);
        for (let k = r.y0 + 1; k < r.y1; k++) if (k > a && k < b) { crease = { axis: "h", line: k }; break; }
      }
      d.crease = crease;
    }
    if (crease && d.moved) {
      let side;
      if (crease.axis === "v") side = dx > 0 ? "lo" : "hi"; // dragging right folds left half over
      else side = dy > 0 ? "lo" : "hi";
      // if the drag started on one side, that side is the flap
      if (crease.axis === "v") {
        if (d.gx < crease.line - 0.3) side = "lo";
        else if (d.gx > crease.line + 0.3) side = "hi";
      } else {
        if (d.gy < crease.line - 0.3) side = "lo";
        else if (d.gy > crease.line + 0.3) side = "hi";
      }
      d.preview = { axis: crease.axis, line: crease.line, side };
    }
    return;
  }
  const c = nearestCrease(p);
  if (c) {
    const gx = (p.x - view.ox) / view.cell;
    const gy = (p.y - view.oy) / view.cell;
    state.hover = { axis: c.axis, line: c.line, side: defaultSide(c.axis, c.line) };
    void gx; void gy;
  } else state.hover = null;
});

canvas.addEventListener("pointerup", (ev) => {
  const d = state.drag;
  state.drag = null;
  if (!d || state.solvedShown) return;
  if (d.moved && d.preview) {
    if (!doFold(d.preview)) flashIllegal();
    return;
  }
  const p = pointerPos(ev);
  const c = d.crease || nearestCrease(p);
  if (c) doFold({ axis: c.axis, line: c.line, side: defaultSide(c.axis, c.line) });
});

canvas.addEventListener("pointerleave", () => { state.hover = null; });

function flashIllegal() {
  const brief = $("sheet-brief");
  const old = brief.textContent;
  brief.textContent = "That half is wider than the paper it would land on.";
  setTimeout(() => { brief.textContent = old; }, 1600);
}

window.addEventListener("keydown", (ev) => {
  if (!state.sheet) return;
  const folds = legalFolds(state.game);
  if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
    state.cursor = (state.cursor + 1) % Math.max(1, folds.length);
    state.hintFold = folds[state.cursor] || null;
    ev.preventDefault();
  } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
    state.cursor = (state.cursor - 1 + folds.length) % Math.max(1, folds.length);
    state.hintFold = folds[state.cursor] || null;
    ev.preventDefault();
  } else if (ev.key === "Enter" && state.hintFold) {
    doFold(state.hintFold);
  } else if (ev.key === "z" || ev.key === "Z") undo();
  else if (ev.key === "r" || ev.key === "R") reset();
});

function undo() {
  if (!state.history.length) return;
  state.game = state.history.pop();
  state.solvedShown = false;
  $("banner").hidden = true;
  $("btn-next").hidden = true;
  state.hintFold = null;
  updateLedger();
}
function reset() { loadSheet(); }
function hint() {
  const sol = state.sheet.solution;
  const done = state.game.folds;
  let matches = done.length <= sol.length;
  for (let i = 0; matches && i < done.length; i++) {
    const a = done[i], b = sol[i];
    if (a.axis !== b.axis || a.line !== b.line || a.side !== b.side) matches = false;
  }
  state.hints++;
  if (matches && done.length < sol.length) {
    state.hintFold = { ...sol[done.length] };
  } else {
    // deviated: suggest undoing
    state.hintFold = null;
    const brief = $("sheet-brief");
    brief.textContent = "This path left the verified crease order. Undo or reset, then follow the hint.";
  }
}

$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", reset);
$("btn-hint").addEventListener("click", hint);
$("btn-next").addEventListener("click", () => {
  if (state.mode === "campaign") state.sheetId = Math.min(8, state.sheetId + 1);
  if (state.mode === "endless") state.round++;
  loadSheet();
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("share-card").textContent); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { state.mode = b.dataset.mode; loadSheet(); }));
window.addEventListener("resize", layout);

window.__FORGE_SMOKE__ = async () => {
  if (!state.sheet) return { ok: false };
  const rep = state.sheet.solution;
  return { ok: Array.isArray(rep) && rep.length === state.sheet.par, par: state.sheet.par, n: state.sheet.n };
};

window.__MIRRORFOLD__ = {
  state,
  loadSheet,
  fold: doFold,
  undo,
  reset,
  hint,
  playSolutionStep() {
    const i = state.game.folds.length;
    const f = state.sheet.solution[i];
    if (f) return doFold({ ...f });
    return false;
  },
  evaluate: () => evaluate(state.sheet, state.game)
};

function loop() {
  draw();
  requestAnimationFrame(loop);
}

await loadProgress();
loadSheet();
layout();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(loop);
