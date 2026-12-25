import {
  CAMPAIGN,
  GLYPHS,
  applyMove,
  buildDailyShareCard,
  cloneGrid,
  getCampaignMatrix,
  getDailyMatrix,
  getEndlessMatrix,
  invertMove,
  isSolved,
  lineMatches,
  matchedCells,
  moveLabel,
  replay,
  scoreRun,
  utcDateKey
} from "./shared/matrix.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("monolith");
const ctx = canvas.getContext("2d");
const tcanvas = document.getElementById("target");
const tctx = tcanvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "runeslide_muted", masterGain: 0.6 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "monolith",
  date: utcDateKey(),
  matrix: null,
  grid: null,
  history: [],
  moves: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  anim: null,
  hint: null,
  solved: false,
  startedAt: performance.now(),
  drag: null,
  lockedBefore: { rows: [], cols: [] }
};

try { state.localStars = JSON.parse(localStorage.getItem("runeslide_stars") || "{}"); } catch { state.localStars = {}; }

// ---------- procedural stone audio ----------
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
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    d[i] = last * 3.5;
  }
  return buf;
}
function stoneGrind() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 0.34);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(180, now);
  bp.frequency.exponentialRampToValueAtTime(520, now + 0.22);
  bp.Q.value = 1.6;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1400;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.55, now + 0.04);
  // granular rumble
  const lfo = c.createOscillator();
  lfo.frequency.value = 38;
  const lfoGain = c.createGain();
  lfoGain.gain.value = 0.18;
  lfo.connect(lfoGain).connect(g.gain);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
  src.connect(bp).connect(lp).connect(g).connect(c.destination);
  src.start(now);
  lfo.start(now);
  src.stop(now + 0.34);
  lfo.stop(now + 0.34);
  // stone thunk at the end of the slide
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(95, now + 0.24);
  o.frequency.exponentialRampToValueAtTime(48, now + 0.36);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, now + 0.24);
  og.gain.exponentialRampToValueAtTime(0.5, now + 0.25);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
  o.connect(og).connect(c.destination);
  o.start(now + 0.24);
  o.stop(now + 0.42);
}
function goldChime(step = 0) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const base = 660 * Math.pow(2, (step % 5) / 12);
  [1, 2.01, 2.76, 4.07].forEach((ratio, i) => {
    const o = c.createOscillator();
    o.type = i === 0 ? "sine" : "triangle";
    o.frequency.value = base * ratio;
    const g = c.createGain();
    const peak = [0.22, 0.08, 0.05, 0.025][i];
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.1 - i * 0.18);
    o.connect(g).connect(c.destination);
    o.start(now);
    o.stop(now + 1.2);
  });
}
function solveChord() {
  [0, 4, 7, 12].forEach((s, i) => setTimeout(() => goldChime(s), i * 140));
}

// ---------- glyph drawing ----------
function drawGlyph(g, glyph, cx, cy, s, color, carved = true) {
  g.save();
  g.translate(cx, cy);
  g.lineWidth = Math.max(1.5, s * 0.075);
  g.lineCap = "round";
  g.lineJoin = "round";
  const paint = (dx, dy, col) => {
    g.save();
    g.translate(dx, dy);
    g.strokeStyle = col;
    g.fillStyle = col;
    path(g, glyph, s);
    g.restore();
  };
  if (carved) {
    paint(s * 0.035, s * 0.045, "rgba(0,0,0,0.85)");
    paint(-s * 0.02, -s * 0.025, "rgba(255,255,255,0.10)");
  }
  paint(0, 0, color);
  g.restore();
}

function path(g, glyph, s) {
  const r = s * 0.34;
  g.beginPath();
  switch (glyph) {
    case 0: { // sun
      g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.moveTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
        g.lineTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
      }
      g.stroke();
      g.beginPath();
      g.arc(0, 0, r * 0.16, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 1: { // crescent moon
      g.arc(0, 0, r, -Math.PI * 0.42, Math.PI * 0.58, false);
      g.arc(r * 0.42, -r * 0.12, r * 0.82, Math.PI * 0.62, -Math.PI * 0.5, true);
      g.closePath();
      g.stroke();
      break;
    }
    case 2: { // peak
      g.moveTo(-r, r * 0.75);
      g.lineTo(0, -r * 0.85);
      g.lineTo(r, r * 0.75);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.moveTo(-r * 0.3, -r * 0.1);
      g.lineTo(0, -r * 0.85);
      g.lineTo(r * 0.3, -r * 0.1);
      g.stroke();
      break;
    }
    case 3: { // eye / diamond
      g.moveTo(0, -r);
      g.lineTo(r, 0);
      g.lineTo(0, r);
      g.lineTo(-r, 0);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      g.stroke();
      break;
    }
    case 4: { // cross
      g.moveTo(0, -r);
      g.lineTo(0, r);
      g.moveTo(-r, 0);
      g.lineTo(r, 0);
      g.moveTo(-r * 0.45, -r * 0.45);
      g.lineTo(r * 0.45, r * 0.45);
      g.moveTo(r * 0.45, -r * 0.45);
      g.lineTo(-r * 0.45, r * 0.45);
      g.stroke();
      break;
    }
    default: { // spiral
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const a = t * Math.PI * 4.2;
        const rr = r * 0.08 + t * r * 0.95;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
}

// deterministic basalt speckle
function speckle(g, x, y, w, h, seed, count, alpha) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < count; i++) {
    const px = x + rnd() * w;
    const py = y + rnd() * h;
    const light = rnd() > 0.5;
    g.fillStyle = light ? `rgba(255,255,255,${alpha * rnd()})` : `rgba(0,0,0,${alpha * 2 * rnd()})`;
    g.fillRect(px, py, 1 + rnd() * 2, 1 + rnd() * 1.5);
  }
}

// ---------- layout ----------
function layout() {
  const n = state.matrix ? state.matrix.size : 4;
  const W = canvas.width;
  const H = canvas.height;
  const pad = 62; // room for arrows
  const side = Math.min(W - pad * 2, H - pad * 2);
  const x0 = (W - side) / 2;
  const y0 = (H - side) / 2;
  const cell = side / n;
  return { n, W, H, x0, y0, side, cell, pad };
}

function fitCanvas() {
  const wrap = canvas.parentElement;
  const mobile = window.innerWidth <= 760;
  if (mobile) {
    const w = Math.min(wrap.clientWidth || 374, wrap.clientHeight || 374, 520);
    canvas.width = 760;
    canvas.height = 760;
    canvas.style.width = w + "px";
    canvas.style.height = w + "px";
  } else {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    const size = Math.max(300, Math.min(w, h));
    canvas.width = 760;
    canvas.height = 760;
    const scale = Math.min(w / 760, h / 760);
    canvas.style.width = Math.floor(760 * scale) + "px";
    canvas.style.height = Math.floor(760 * scale) + "px";
  }
}

// ---------- rendering ----------
function drawTile(g, x, y, cell, glyph, opts = {}) {
  const inset = cell * 0.045;
  const tx = x + inset, ty = y + inset, ts = cell - inset * 2;
  const grad = g.createLinearGradient(tx, ty, tx + ts, ty + ts);
  grad.addColorStop(0, opts.alabaster ? "#efece4" : "#262a2f");
  grad.addColorStop(0.5, opts.alabaster ? "#e2ded3" : "#1c1f23");
  grad.addColorStop(1, opts.alabaster ? "#cfcabd" : "#141619");
  g.fillStyle = grad;
  g.fillRect(tx, ty, ts, ts);
  if (!opts.alabaster) speckle(g, tx, ty, ts, ts, Math.floor(x * 31 + y * 17) + 7, Math.floor(ts * 1.2), 0.08);
  // bevel
  g.strokeStyle = opts.alabaster ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.07)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(tx, ty + ts);
  g.lineTo(tx, ty);
  g.lineTo(tx + ts, ty);
  g.stroke();
  g.strokeStyle = "rgba(0,0,0,0.7)";
  g.beginPath();
  g.moveTo(tx + ts, ty);
  g.lineTo(tx + ts, ty + ts);
  g.lineTo(tx, ty + ts);
  g.stroke();
  // gold inlay corner ticks
  const k = ts * 0.12;
  g.strokeStyle = opts.locked ? "#2dd4bf" : opts.alabaster ? "#9a9484" : "#e5b94c";
  g.lineWidth = Math.max(1.2, cell * 0.018);
  for (const [cx, cy, sx, sy] of [[tx, ty, 1, 1], [tx + ts, ty, -1, 1], [tx, ty + ts, 1, -1], [tx + ts, ty + ts, -1, -1]]) {
    g.beginPath();
    g.moveTo(cx + sx * k, cy + sy * 3);
    g.lineTo(cx + sx * 3, cy + sy * 3);
    g.lineTo(cx + sx * 3, cy + sy * k);
    g.stroke();
  }
  const color = opts.alabaster ? "#4a463d" : opts.locked ? "#2dd4bf" : "#e5b94c";
  drawGlyph(g, glyph, x + cell / 2, y + cell / 2, cell * 0.78, color, !opts.alabaster);
}

function arrowButton(g, cx, cy, size, dir, active) {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = active ? "rgba(45,212,191,0.18)" : "#0e1012";
  g.strokeStyle = active ? "#2dd4bf" : "rgba(229,185,76,0.75)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.rect(-size / 2, -size / 2, size, size);
  g.fill();
  g.stroke();
  const rot = { left: Math.PI, right: 0, up: -Math.PI / 2, down: Math.PI / 2 }[dir];
  g.rotate(rot);
  g.fillStyle = active ? "#2dd4bf" : "#e5b94c";
  g.beginPath();
  g.moveTo(-size * 0.22, -size * 0.24);
  g.lineTo(size * 0.26, 0);
  g.lineTo(-size * 0.22, size * 0.24);
  g.closePath();
  g.fill();
  g.restore();
}

function arrowRects() {
  const L = layout();
  const { n, x0, y0, side, cell } = L;
  const bs = Math.min(40, cell * 0.36);
  const gap = 26;
  const rects = [];
  for (let r = 0; r < n; r++) {
    const cy = y0 + cell * r + cell / 2;
    rects.push({ axis: "row", index: r, dir: -1, x: x0 - gap - bs, y: cy - bs / 2, s: bs, face: "left" });
    rects.push({ axis: "row", index: r, dir: 1, x: x0 + side + gap, y: cy - bs / 2, s: bs, face: "right" });
  }
  for (let c = 0; c < n; c++) {
    const cx = x0 + cell * c + cell / 2;
    rects.push({ axis: "col", index: c, dir: -1, x: cx - bs / 2, y: y0 - gap - bs, s: bs, face: "up" });
    rects.push({ axis: "col", index: c, dir: 1, x: cx - bs / 2, y: y0 + side + gap, s: bs, face: "down" });
  }
  return rects;
}

function render() {
  if (!state.matrix) return;
  const L = layout();
  const { n, W, H, x0, y0, side, cell } = L;
  const target = state.matrix.target;
  ctx.clearRect(0, 0, W, H);

  // monolith slab
  const slab = 18;
  const sg = ctx.createLinearGradient(0, y0 - slab, 0, y0 + side + slab);
  sg.addColorStop(0, "#1d2024");
  sg.addColorStop(1, "#0c0d0f");
  ctx.fillStyle = sg;
  ctx.fillRect(x0 - slab, y0 - slab, side + slab * 2, side + slab * 2);
  speckle(ctx, x0 - slab, y0 - slab, side + slab * 2, side + slab * 2, 99, 900, 0.07);
  ctx.strokeStyle = "#e5b94c";
  ctx.lineWidth = 2;
  ctx.strokeRect(x0 - slab + 5, y0 - slab + 5, side + slab * 2 - 10, side + slab * 2 - 10);
  ctx.strokeStyle = "rgba(229,185,76,0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 - 4, y0 - 4, side + 8, side + 8);
  // carved corner notches on slab
  ctx.fillStyle = "#e5b94c";
  for (const [cx, cy] of [[x0 - slab + 5, y0 - slab + 5], [x0 + side + slab - 5, y0 - slab + 5], [x0 - slab + 5, y0 + side + slab - 5], [x0 + side + slab - 5, y0 + side + slab - 5]]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }

  const locks = lineMatches(state.grid, target);
  const anim = state.anim;
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, side, side);
  ctx.clip();
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let dx = 0, dy = 0;
      let srcR = r, srcC = c;
      if (anim) {
        const p = ease(Math.min(1, anim.t));
        if (anim.move.axis === "row" && anim.move.index === r) {
          dx = anim.move.dir * p * cell;
          // source cell is the one that will land here? draw from current grid positions shifted
        }
        if (anim.move.axis === "col" && anim.move.index === c) {
          dy = anim.move.dir * p * cell;
        }
      }
      const locked = locks.rows[r] || locks.cols[c];
      const x = x0 + c * cell + dx;
      const y = y0 + r * cell + dy;
      drawTile(ctx, x, y, cell, state.grid[r][c], { locked: locked && !anim });
      if (anim) {
        // wrap ghost copies
        if (dx) drawTile(ctx, x - anim.move.dir * side, y, cell, state.grid[r][c], {});
        if (dy) drawTile(ctx, x, y - anim.move.dir * side, cell, state.grid[r][c], {});
      }
      void srcR; void srcC;
    }
  }
  ctx.restore();

  // locked line gold/jade rails
  for (let r = 0; r < n; r++) {
    if (locks.rows[r] && !anim) {
      ctx.fillStyle = "#2dd4bf";
      ctx.fillRect(x0 - slab + 7, y0 + r * cell + cell / 2 - 2, 6, 4);
      ctx.fillRect(x0 + side + slab - 13, y0 + r * cell + cell / 2 - 2, 6, 4);
    }
  }
  for (let c = 0; c < n; c++) {
    if (locks.cols[c] && !anim) {
      ctx.fillStyle = "#2dd4bf";
      ctx.fillRect(x0 + c * cell + cell / 2 - 2, y0 - slab + 7, 4, 6);
      ctx.fillRect(x0 + c * cell + cell / 2 - 2, y0 + side + slab - 13, 4, 6);
    }
  }

  // arrows
  const hint = state.hint;
  for (const a of arrowRects()) {
    const active = hint && hint.axis === a.axis && hint.index === a.index && hint.dir === a.dir;
    arrowButton(ctx, a.x + a.s / 2, a.y + a.s / 2, a.s, a.face, active);
  }
  // line numbers
  ctx.fillStyle = "rgba(232,228,218,0.55)";
  ctx.font = "13px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (state.solved) {
    ctx.save();
    ctx.strokeStyle = "rgba(229,185,76,0.9)";
    ctx.lineWidth = 3;
    ctx.strokeRect(x0 - 6, y0 - 6, side + 12, side + 12);
    ctx.restore();
  }
}

function renderTarget() {
  if (!state.matrix) return;
  const n = state.matrix.size;
  const W = tcanvas.width;
  tctx.clearRect(0, 0, W, W);
  tctx.fillStyle = "#0d0e10";
  tctx.fillRect(0, 0, W, W);
  const pad = 12;
  const cell = (W - pad * 2) / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    drawTile(tctx, pad + c * cell, pad + r * cell, cell, state.matrix.target[r][c], { alabaster: true });
  }
  tctx.strokeStyle = "rgba(232,228,218,0.5)";
  tctx.strokeRect(pad - 3, pad - 3, cell * n + 6, cell * n + 6);
}

function renderLegend() {
  const ul = $("glyph-legend");
  ul.innerHTML = "";
  for (const gl of GLYPHS) {
    const li = document.createElement("li");
    const cv = document.createElement("canvas");
    cv.width = 44; cv.height = 44;
    drawGlyph(cv.getContext("2d"), gl.id, 22, 22, 44, "#e5b94c");
    li.appendChild(cv);
    const s = document.createElement("span");
    s.textContent = gl.name;
    li.appendChild(s);
    ul.appendChild(li);
  }
}

// ---------- state / HUD ----------
function starsFor(moves, par) {
  if (!state.solved) return 0;
  return scoreRun(state.matrix, moves).stars;
}

function bestStars(key) {
  const lv = (state.progress.levels || []).find((l) => l.levelId === key);
  return Math.max(lv ? lv.stars : 0, state.localStars[key] || 0);
}

function updateHud() {
  const m = state.matrix;
  if (!m) return;
  const n = m.size;
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(m.par);
  $("move-readout").textContent = "MOVES " + state.moves + " / PAR " + m.par;
  $("stat-aligned").textContent = matchedCells(state.grid, m.target) + "/" + n * n;
  const locks = lineMatches(state.grid, m.target);
  const lockCount = locks.rows.filter(Boolean).length + locks.cols.filter(Boolean).length;
  $("stat-locks").textContent = lockCount + "/" + n * 2;
  const st = state.solved ? scoreRun(m, state.moves).stars : 0;
  $("stat-stars").textContent = "\u2605".repeat(st) + "\u2606".repeat(3 - st);
  const best = bestStars(m.key);
  $("stat-best").textContent = best ? "\u2605".repeat(best) : "\u2014";
  $("revision-pill").textContent = "REV " + state.revision;
  $("lock-line").textContent = state.solved ? "SIGIL RESTORED" : lockCount + " LINE" + (lockCount === 1 ? "" : "S") + " LOCKED";
  $("btn-undo").disabled = state.history.length === 0 || !!state.anim;
  $("target-name").textContent = m.sigilName.toUpperCase() + " \u00b7 " + n + "\u00d7" + n;
  if (state.mode === "campaign") {
    $("matrix-kicker").textContent = "MONOLITH " + String(m.id).padStart(2, "0") + " \u00b7 " + n + "\u00d7" + n + " \u00b7 PAR " + m.par;
    $("matrix-name").textContent = m.name;
    $("matrix-brief").textContent = m.teaches + ". Slide rows and columns until every glyph matches the target sigil.";
  } else if (state.mode === "daily") {
    $("matrix-kicker").textContent = "DAILY SIGIL \u00b7 " + m.date + " UTC \u00b7 PAR " + m.par;
    $("matrix-name").textContent = m.sigilName;
    $("matrix-brief").textContent = "One seeded sigil per UTC day. Finish within Par for three stars.";
  } else {
    $("matrix-kicker").textContent = "ENDLESS \u00b7 SCRAMBLE " + m.round + " \u00b7 PAR " + m.par;
    $("matrix-name").textContent = m.sigilName;
    $("matrix-brief").textContent = "Depth " + m.par + " shifts. Restore the sigil to unlock the next scramble.";
  }
  renderLevelList();
}

function renderLevelList() {
  const ol = $("level-list");
  ol.innerHTML = "";
  let unlockedUpTo = 1;
  for (const c of CAMPAIGN) if (bestStars("campaign:" + c.id) > 0) unlockedUpTo = Math.max(unlockedUpTo, c.id + 1);
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = bestStars("campaign:" + c.id);
    b.className = (state.mode === "campaign" && state.levelId === c.id ? "active" : "") + (c.id > unlockedUpTo ? " locked" : "");
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span>' + c.name + '</span><span class="stars">' + "\u2605".repeat(st) + "\u2606".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => { state.levelId = c.id; setMode("campaign"); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function loadMatrix() {
  if (state.mode === "daily") state.matrix = getDailyMatrix(state.date);
  else if (state.mode === "endless") state.matrix = getEndlessMatrix(state.round, state.seed);
  else state.matrix = getCampaignMatrix(state.levelId);
  state.grid = cloneGrid(state.matrix.start);
  state.history = [];
  state.moves = 0;
  state.solved = false;
  state.hint = null;
  state.anim = null;
  state.startedAt = performance.now();
  state.lockedBefore = lineMatches(state.grid, state.matrix.target);
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  $("status-line").textContent = "DRAG A ROW OR COLUMN \u00b7 OR TAP THE CARVED ARROWS";
  fitCanvas();
  render();
  renderTarget();
  updateHud();
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  }
  if (mode === "endless") $("endless-round").textContent = "SCRAMBLE " + state.round;
  loadMatrix();
}

// ---------- moves ----------
function slide(move, { count = true } = {}) {
  if (state.anim || state.solved || !state.matrix) return;
  const before = lineMatches(state.grid, state.matrix.target);
  const from = cloneGrid(state.grid);
  state.grid = applyMove(state.grid, move);
  if (count) {
    state.history.push(move);
    state.moves++;
  }
  state.hint = null;
  stoneGrind();
  state.anim = { move, t: 0, from, start: performance.now() };
  // animate from old grid
  state.grid = from;
  const dur = 260;
  const step = (now) => {
    const t = (now - state.anim.start) / dur;
    state.anim.t = t;
    if (t < 1) {
      render();
      requestAnimationFrame(step);
    } else {
      state.grid = applyMove(from, move);
      state.anim = null;
      afterMove(before);
    }
  };
  requestAnimationFrame(step);
}

function afterMove(before) {
  const locks = lineMatches(state.grid, state.matrix.target);
  let newly = 0;
  locks.rows.forEach((v, i) => { if (v && !before.rows[i]) newly++; });
  locks.cols.forEach((v, i) => { if (v && !before.cols[i]) newly++; });
  if (isSolved(state.grid, state.matrix.target)) {
    state.solved = true;
    solveChord();
    onSolved();
  } else if (newly) {
    goldChime(newly);
    $("status-line").textContent = newly + " LINE" + (newly === 1 ? "" : "S") + " LOCKED INTO THE SIGIL";
  }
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
      chamberId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      moves: state.history,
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
  try { localStorage.setItem("runeslide_stars", JSON.stringify(state.localStars)); } catch {}
  if (share) {
    $("share-card").textContent = share;
    state.shareText = share;
  }
  const banner = $("banner");
  const within = state.moves <= m.par;
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT MONOLITH</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT SCRAMBLE</button>';
  banner.innerHTML = "<h3>SIGIL RESTORED</h3><p>" + "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars) + "</p><p class=\"mono\">" + state.moves + " MOVES \u00b7 PAR " + m.par + (within ? " \u00b7 WITHIN PAR" : "") + "</p>" + nextBtn;
  banner.hidden = false;
  const nb = $("banner-next");
  if (nb) nb.addEventListener("click", nextMatrix);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("status-line").textContent = "SIGIL RESTORED IN " + state.moves + " MOVES";
  updateHud();
}

function nextMatrix() {
  if (state.mode === "campaign") state.levelId = Math.min(CAMPAIGN.length, state.levelId + 1);
  if (state.mode === "endless") {
    state.round++;
    $("endless-round").textContent = "SCRAMBLE " + state.round;
  }
  loadMatrix();
}

function undo() {
  if (!state.history.length || state.anim || state.solved) return;
  const mv = state.history.pop();
  state.moves = Math.max(0, state.moves - 1);
  const inv = invertMove(mv);
  const before = lineMatches(state.grid, state.matrix.target);
  const from = cloneGrid(state.grid);
  stoneGrind();
  state.anim = { move: inv, t: 0, from, start: performance.now() };
  const dur = 220;
  const step = (now) => {
    const t = (now - state.anim.start) / dur;
    state.anim.t = t;
    if (t < 1) { render(); requestAnimationFrame(step); }
    else {
      state.grid = applyMove(from, inv);
      state.anim = null;
      render();
      updateHud();
    }
  };
  void before;
  requestAnimationFrame(step);
}

function showHint() {
  if (state.solved || state.anim) return;
  // If the player's history is a prefix of the stored reverse solution, suggest the next stored move.
  const sol = state.matrix.solution;
  const h = state.history;
  const onPath = h.length < sol.length && h.every((mv, i) => mv.axis === sol[i].axis && mv.index === sol[i].index && mv.dir === sol[i].dir);
  if (onPath) {
    state.hint = sol[h.length];
    $("status-line").textContent = "HINT: " + moveLabel(state.hint).toUpperCase();
  } else {
    // Otherwise find a stored-solution move that helps from here by searching the scramble path:
    // replay solution states and locate current grid.
    let g = cloneGrid(state.matrix.start);
    let found = -1;
    for (let i = 0; i < sol.length; i++) {
      g = applyMove(g, sol[i]);
      if (isSolved(g, state.grid)) { found = i; break; }
    }
    if (found >= 0 && found + 1 < sol.length) {
      state.hint = sol[found + 1];
      $("status-line").textContent = "HINT: " + moveLabel(state.hint).toUpperCase();
    } else if (state.history.length) {
      const last = state.history[state.history.length - 1];
      state.hint = invertMove(last);
      $("status-line").textContent = "HINT: UNDO WITH " + moveLabel(state.hint).toUpperCase();
    } else {
      state.hint = sol[0];
      $("status-line").textContent = "HINT: " + moveLabel(state.hint).toUpperCase();
    }
  }
  render();
}

// ---------- input ----------
function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - rect.left) / rect.width) * canvas.width, y: ((ev.clientY - rect.top) / rect.height) * canvas.height };
}

canvas.addEventListener("pointerdown", (ev) => {
  if (state.solved || state.anim) return;
  const p = canvasPoint(ev);
  for (const a of arrowRects()) {
    if (p.x >= a.x - 4 && p.x <= a.x + a.s + 4 && p.y >= a.y - 4 && p.y <= a.y + a.s + 4) {
      slide({ axis: a.axis, index: a.index, dir: a.dir });
      return;
    }
  }
  const L = layout();
  if (p.x >= L.x0 && p.x <= L.x0 + L.side && p.y >= L.y0 && p.y <= L.y0 + L.side) {
    state.drag = { x: p.x, y: p.y, row: Math.floor((p.y - L.y0) / L.cell), col: Math.floor((p.x - L.x0) / L.cell), done: false };
    canvas.setPointerCapture(ev.pointerId);
  }
});
canvas.addEventListener("pointermove", (ev) => {
  const d = state.drag;
  if (!d || d.done) return;
  const p = canvasPoint(ev);
  const dx = p.x - d.x, dy = p.y - d.y;
  const L = layout();
  const thresh = L.cell * 0.35;
  if (Math.abs(dx) < thresh && Math.abs(dy) < thresh) return;
  d.done = true;
  if (Math.abs(dx) > Math.abs(dy)) slide({ axis: "row", index: d.row, dir: dx > 0 ? 1 : -1 });
  else slide({ axis: "col", index: d.col, dir: dy > 0 ? 1 : -1 });
});
canvas.addEventListener("pointerup", () => { state.drag = null; });
canvas.addEventListener("pointercancel", () => { state.drag = null; });

window.addEventListener("keydown", (ev) => {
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
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SIGIL CARD"; }, 1200); } catch {}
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
  renderLegend();
  setMode("campaign");
}

window.__RUNESLIDE__ = {
  state,
  setMode,
  loadMatrix,
  slide,
  undo,
  showHint,
  nextMatrix,
  solveWithSolution() {
    // instantly apply stored solution without animation (for captures/tests)
    state.grid = replay(state.grid, state.matrix.solution);
    state.history.push(...state.matrix.solution);
    state.moves += state.matrix.solution.length;
    state.anim = null;
    if (isSolved(state.grid, state.matrix.target)) {
      state.solved = true;
      onSolved();
    }
    render();
    updateHud();
  },
  applySolutionSteps(k) {
    const sol = state.matrix.solution.slice(state.history.length, state.history.length + k);
    for (const mv of sol) {
      state.grid = applyMove(state.grid, mv);
      state.history.push(mv);
      state.moves++;
    }
    render();
    updateHud();
  }
};

boot();
