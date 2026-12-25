import {
  CAMPAIGN,
  DYES,
  buildDailyShareCard,
  getCampaignWeave,
  getDailyWeave,
  getEndlessWeave,
  isSolved,
  placedCount,
  scoreRun,
  solveOptimally,
  swapTiles,
  tileHome,
  utcDateKey,
  weaveMotif
} from "./shared/weave.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("loom");
const ctx = canvas.getContext("2d");
const tcanvas = document.getElementById("target");
const tctx = tcanvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "tileswap_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "loom",
  date: utcDateKey(),
  weave: null,
  grid: null,
  history: [],
  moves: 0,
  selected: -1,
  hint: null,
  solved: false,
  revision: 0,
  progress: null,
  startedAt: performance.now(),
  anim: null,
  shareText: "",
  localStars: {},
  shake: null
};
try { state.localStars = JSON.parse(localStorage.getItem("tileswap_stars") || "{}") || {}; } catch {}

// ---------- Procedural audio: warm wooden loom clicks + restored-weave chord ----------
let ownCtx = null;
function actx() {
  try {
    if (!ownCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ownCtx = new AC();
    }
    if (ownCtx && ownCtx.state === "suspended") ownCtx.resume().catch(() => {});
  } catch {}
  return ownCtx;
}
function woodenClick(pitch = 1, gain = 0.5) {
  if (audio.isMuted()) return;
  const ac = actx();
  if (!ac) { try { audio.play && audio.play("hardware-click"); } catch {} return; }
  const t = ac.currentTime;
  // resonant wooden body: short triangle knock with fast downward pitch
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(420 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(150 * pitch, t + 0.07);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * 0.5, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1800;
  osc.connect(lp).connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.13);
  // shuttle "tick": tiny filtered noise burst
  const len = Math.floor(ac.sampleRate * 0.03);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2400 * pitch;
  bp.Q.value = 1.2;
  const ng = ac.createGain();
  ng.gain.value = gain * 0.18;
  src.connect(bp).connect(ng).connect(ac.destination);
  src.start(t);
}

function harmonicChord() {
  if (audio.isMuted()) return;
  const ac = actx();
  if (!ac) return;
  const t = ac.currentTime;
  // open D-A-D-F# voicing with soft harmonics, like threads settling into tune
  const notes = [146.83, 220.0, 293.66, 369.99, 440.0];
  notes.forEach((f, i) => {
    const o = ac.createOscillator();
    const o2 = ac.createOscillator();
    const g = ac.createGain();
    o.type = "triangle";
    o2.type = "sine";
    o.frequency.value = f;
    o2.frequency.value = f * 2.003;
    const start = t + i * 0.07;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);
    o.connect(g);
    o2.connect(g);
    g.connect(ac.destination);
    o.start(start); o2.start(start);
    o.stop(start + 1.7); o2.stop(start + 1.7);
  });
}

function placedChime() {
  woodenClick(1.6, 0.35);
}

// ---------- Weave rendering ----------
function hexToRgb(h) { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
const DYE_RGB = {
  tl: hexToRgb(DYES.terracotta), tr: hexToRgb(DYES.ochre), bl: hexToRgb(DYES.indigo), br: hexToRgb(DYES.cream)
};
function fieldColor(u, v, light = 0) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const top = DYE_RGB.tl[i] + (DYE_RGB.tr[i] - DYE_RGB.tl[i]) * u;
    const bot = DYE_RGB.bl[i] + (DYE_RGB.br[i] - DYE_RGB.bl[i]) * u;
    let c = top + (bot - top) * v;
    c = light >= 0 ? c + (255 - c) * light : c * (1 + light);
    out.push(Math.round(Math.max(0, Math.min(255, c))));
  }
  return "rgb(" + out.join(",") + ")";
}

// Draws the continuous cloth in "cloth space": origin (ox, oy), tile size s, n tiles.
function drawCloth(c, ox, oy, s, n) {
  const W = s * n;
  // bilinear field as a fine mesh of cells (smooth, crisp, no banding artifacts)
  const steps = n * 6;
  const cs = W / steps;
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      c.fillStyle = fieldColor((i + 0.5) / steps, (j + 0.5) / steps);
      c.fillRect(ox + i * cs, oy + j * cs, cs + 0.6, cs + 0.6);
    }
  }
  // geometric basket weave: warp (vertical) and weft (horizontal) threads, 4 per tile
  const per = 4;
  const tw = s / per; // thread pitch
  const th = tw * 0.62; // thread width
  for (let by = 0; by < n * per; by++) {
    for (let bx = 0; bx < n * per; bx++) {
      const x = ox + bx * tw, y = oy + by * tw;
      const warpOver = (bx + by) % 2 === 0;
      const u = (bx + 0.5) / (n * per), v = (by + 0.5) / (n * per);
      // shadow under the crossing thread
      c.fillStyle = "rgba(21,20,18,0.22)";
      if (warpOver) c.fillRect(x, y + (tw - th) / 2 + 1.2, tw, th);
      else c.fillRect(x + (tw - th) / 2 + 1.2, y, th, tw);
      if (warpOver) {
        // weft underneath, full width
        c.fillStyle = fieldColor(u, v, -0.22);
        c.fillRect(x, y + (tw - th) / 2, tw, th);
        c.fillStyle = fieldColor(u, v, 0.16);
        c.fillRect(x + (tw - th) / 2, y, th, tw);
      } else {
        c.fillStyle = fieldColor(u, v, -0.22);
        c.fillRect(x + (tw - th) / 2, y, th, tw);
        c.fillStyle = fieldColor(u, v, 0.16);
        c.fillRect(x, y + (tw - th) / 2, tw, th);
      }
    }
  }
  // Bauhaus quarter-circle accents at tile centers, rotation follows the home cell
  for (let r = 0; r < n; r++) {
    for (let q = 0; q < n; q++) {
      const m = weaveMotif(r, q, n);
      const cx = ox + (q + 0.5) * s, cy = oy + (r + 0.5) * s;
      c.save();
      c.translate(cx, cy);
      c.rotate((m.accent * Math.PI) / 2);
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, s * 0.17, Math.PI, Math.PI * 1.5);
      c.closePath();
      c.fillStyle = "rgba(21,20,18,0.42)";
      c.fill();
      c.restore();
    }
  }
}

function drawBrassPin(c, x, y, r) {
  c.save();
  c.beginPath();
  c.arc(x + 1.5, y + 2, r, 0, Math.PI * 2);
  c.fillStyle = "rgba(0,0,0,0.45)";
  c.fill();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#f6e2a0");
  g.addColorStop(0.55, "#c9a24d");
  g.addColorStop(1, "#6e5420");
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = g;
  c.fill();
  c.lineWidth = Math.max(1, r * 0.14);
  c.strokeStyle = "#3b2d10";
  c.stroke();
  // screw slot
  c.beginPath();
  c.moveTo(x - r * 0.55, y + r * 0.2);
  c.lineTo(x + r * 0.55, y - r * 0.2);
  c.strokeStyle = "rgba(59,45,16,0.8)";
  c.lineWidth = Math.max(1, r * 0.16);
  c.stroke();
  c.restore();
}

let layout = { ox: 0, oy: 0, s: 0, gap: 0, n: 4 };

function fitCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.floor(rect.width));
  const h = Math.max(200, Math.floor(rect.height));
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout.w = w;
  layout.h = h;
}

function cellRect(pos) {
  const n = layout.n;
  const r = Math.floor(pos / n), c = pos % n;
  return { x: layout.ox + c * (layout.s + layout.gap), y: layout.oy + r * (layout.s + layout.gap), s: layout.s };
}

function drawTile(c, grid, pos, x, y, s, n, opts = {}) {
  const tile = grid[pos];
  const home = tileHome(tile, n);
  c.save();
  c.beginPath();
  c.rect(x, y, s, s);
  c.clip();
  // tile shows its home patch of the continuous cloth
  drawCloth(c, x - home.c * s, y - home.r * s, s, n);
  c.restore();
  // thread edge shading so each tile reads as a woven swatch
  c.strokeStyle = "rgba(21,20,18,0.55)";
  c.lineWidth = 1.5;
  c.strokeRect(x + 0.75, y + 0.75, s - 1.5, s - 1.5);
  if (opts.placed && !opts.pinned) {
    c.fillStyle = "rgba(244,241,222,0.0)";
  }
}

function render() {
  if (!state.weave) return;
  const n = state.weave.size;
  layout.n = n;
  const w = layout.w, h = layout.h;
  ctx.clearRect(0, 0, w, h);
  const gap = Math.max(2, Math.round(Math.min(w, h) * 0.006));
  const frame = Math.max(14, Math.round(Math.min(w, h) * 0.05));
  const avail = Math.min(w, h) - frame * 2;
  const s = Math.floor((avail - gap * (n - 1)) / n);
  const boardW = s * n + gap * (n - 1);
  layout.s = s; layout.gap = gap;
  layout.ox = Math.round((w - boardW) / 2);
  layout.oy = Math.round((h - boardW) / 2);

  // wooden loom frame with warp threads running to the beams
  const fx = layout.ox - frame, fy = layout.oy - frame, fw = boardW + frame * 2;
  ctx.fillStyle = "#3a2a1c";
  ctx.fillRect(fx, fy, fw, fw);
  ctx.fillStyle = "#2a1e14";
  for (let i = 0; i < fw; i += 7) ctx.fillRect(fx + i, fy, 2, fw);
  ctx.strokeStyle = "#c9a24d";
  ctx.lineWidth = 2;
  ctx.strokeRect(fx + 3, fy + 3, fw - 6, fw - 6);
  // warp threads from top & bottom beams into the cloth
  ctx.strokeStyle = "rgba(244,241,222,0.35)";
  ctx.lineWidth = 1;
  for (let x = layout.ox + 3; x < layout.ox + boardW; x += 6) {
    ctx.beginPath(); ctx.moveTo(x, fy + 4); ctx.lineTo(x, layout.oy - 1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, layout.oy + boardW + 1); ctx.lineTo(x, fy + fw - 4); ctx.stroke();
  }
  // dark backing between tiles
  ctx.fillStyle = "#151412";
  ctx.fillRect(layout.ox - gap, layout.oy - gap, boardW + gap * 2, boardW + gap * 2);

  const pins = new Set(state.weave.pins);
  const anim = state.anim;
  const now = performance.now();
  let t = 1;
  if (anim) {
    t = Math.min(1, (now - anim.t0) / anim.dur);
    if (t >= 1) state.anim = null;
  }
  for (let pos = 0; pos < n * n; pos++) {
    const rc = cellRect(pos);
    let x = rc.x, y = rc.y;
    let grid = state.grid;
    if (anim && (pos === anim.a || pos === anim.b)) {
      // animate from the pre-swap arrangement
      grid = anim.before;
      const from = cellRect(pos);
      const to = cellRect(pos === anim.a ? anim.b : anim.a);
      const e = 1 - Math.pow(1 - t, 3);
      x = from.x + (to.x - from.x) * e;
      y = from.y + (to.y - from.y) * e;
    }
    if (state.shake && state.shake.pos === pos && now - state.shake.t0 < 260) {
      x += Math.sin((now - state.shake.t0) / 22) * 4;
    }
    drawTile(ctx, grid, pos, x, y, s, n, { pinned: pins.has(pos) });
  }
  if (anim && t < 1) requestAnimationFrame(render);
  if (state.shake && now - state.shake.t0 < 260) requestAnimationFrame(render);

  // selection + hint overlays
  if (state.selected >= 0 && !state.solved) {
    const rc = cellRect(state.selected);
    ctx.strokeStyle = "#f4f1de";
    ctx.lineWidth = 4;
    ctx.strokeRect(rc.x + 2, rc.y + 2, s - 4, s - 4);
    ctx.strokeStyle = "#151412";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rc.x + 5, rc.y + 5, s - 10, s - 10);
  }
  if (state.hint && !state.solved) {
    for (const p of [state.hint.a, state.hint.b]) {
      const rc = cellRect(p);
      // double stroke (ink under ochre) keeps the hint legible on cream and ochre tiles
      ctx.strokeStyle = "#151412";
      ctx.lineWidth = 8;
      ctx.strokeRect(rc.x + 4, rc.y + 4, s - 8, s - 8);
      ctx.strokeStyle = "#e9c46a";
      ctx.lineWidth = 4;
      ctx.strokeRect(rc.x + 4, rc.y + 4, s - 8, s - 8);
      // corner brackets
      const L = Math.max(8, s * 0.22);
      ctx.fillStyle = "#e9c46a";
      for (const [cx, cy, sx, sy] of [[rc.x, rc.y, 1, 1], [rc.x + s, rc.y, -1, 1], [rc.x, rc.y + s, 1, -1], [rc.x + s, rc.y + s, -1, -1]]) {
        ctx.fillRect(sx > 0 ? cx : cx - L, sy > 0 ? cy : cy - 4, L, 4);
        ctx.fillRect(sx > 0 ? cx : cx - 4, sy > 0 ? cy : cy - L, 4, L);
      }
    }
  }
  // brass pins on anchors
  for (const p of pins) {
    const rc = cellRect(p);
    drawBrassPin(ctx, rc.x + s / 2, rc.y + s / 2, Math.max(6, s * 0.13));
  }
  renderTarget();
}

function renderTarget() {
  const n = state.weave.size;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = tcanvas.clientWidth || 240;
  tcanvas.width = Math.floor(cssW * dpr);
  tcanvas.height = Math.floor(cssW * dpr);
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = 6;
  const gap = 2;
  const s = (cssW - pad * 2 - gap * (n - 1)) / n;
  tctx.fillStyle = "#151412";
  tctx.fillRect(0, 0, cssW, cssW);
  const pins = new Set(state.weave.pins);
  for (let pos = 0; pos < n * n; pos++) {
    const r = Math.floor(pos / n), c = pos % n;
    const x = pad + c * (s + gap), y = pad + r * (s + gap);
    drawTile(tctx, state.weave.target, pos, x, y, s, n, {});
    if (pins.has(pos)) drawBrassPin(tctx, x + s / 2, y + s / 2, Math.max(3, s * 0.14));
  }
}

// ---------- Game flow ----------
function currentWeave() {
  if (state.mode === "daily") return getDailyWeave(state.date);
  if (state.mode === "endless") return getEndlessWeave(state.round, state.seed);
  return getCampaignWeave(state.levelId);
}

function loadWeave() {
  state.weave = currentWeave();
  state.grid = state.weave.start.slice();
  state.history = [];
  state.moves = 0;
  state.selected = -1;
  state.hint = null;
  state.solved = false;
  state.anim = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  const w = state.weave;
  if (state.mode === "campaign") {
    $("weave-kicker").textContent = "LOOM " + String(w.id).padStart(2, "0") + " · " + w.size + "×" + w.size;
    $("weave-name").textContent = w.name;
    $("weave-brief").textContent = w.teaches;
  } else if (state.mode === "daily") {
    $("weave-kicker").textContent = "DAILY WEAVE · " + w.date;
    $("weave-name").textContent = "Daily Weave";
    $("weave-brief").textContent = "One UTC-seeded cloth per day. Restore it and share your card.";
  } else {
    $("weave-kicker").textContent = "ENDLESS · LOOM " + w.round;
    $("weave-name").textContent = w.size + "×" + w.size + " Loom";
    $("weave-brief").textContent = "Seeded scramble, Par " + w.par + ".";
  }
  $("status-line").textContent = "TAP TWO LOOSE TILES TO SWAP THEM · BRASS PINS NEVER MOVE";
  renderLevels();
  fitCanvas();
  render();
  updateHud();
}

function starsFor(key) {
  const lv = state.progress && Array.isArray(state.progress.levels) ? state.progress.levels.find((l) => l.levelId === key) : null;
  return Math.max(state.localStars[key] || 0, lv ? lv.stars || 0 : 0);
}

function renderLevels() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = starsFor("campaign:" + c.id);
    b.className = "loom-item" + (state.mode === "campaign" && c.id === state.levelId ? " current" : "") + (st ? " done" : "");
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="st">' + (st ? "★".repeat(st) : c.size + "×" + c.size) + "</span>";
    b.setAttribute("aria-label", "Loom " + c.id + " " + c.name);
    b.addEventListener("click", () => { state.levelId = c.id; if (state.mode !== "campaign") setMode("campaign"); else loadWeave(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function updateHud() {
  const w = state.weave;
  if (!w) return;
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(w.par);
  $("stat-placed").textContent = placedCount(state.grid) + "/" + (w.size * w.size);
  $("stat-pins").textContent = String(w.pins.length);
  const sc = scoreRun(w, state.moves);
  $("stat-stars").textContent = state.solved ? "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars) : "☆☆☆";
  const best = starsFor(w.key);
  $("stat-best").textContent = best ? "★".repeat(best) : "—";
  $("move-readout").textContent = "SWAPS " + state.moves + " / PAR " + w.par;
  $("revision-pill").textContent = "REV " + state.revision;
  $("lock-line").textContent = state.solved ? "WEAVE RESTORED" : misplacedLabel();
  $("target-name").textContent = w.size + "×" + w.size + " · " + w.pins.length + " BRASS PINS · PAR " + w.par;
  $("btn-undo").disabled = state.history.length === 0;
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    const d = state.progress && state.progress.daily;
    const streak = state.progress && state.progress.streak ? state.progress.streak.currentStreak || 0 : 0;
    $("daily-streak").textContent = "STREAK " + streak;
  }
  if (state.mode === "endless") $("endless-round").textContent = "LOOM " + state.round;
}

function misplacedLabel() {
  const total = state.grid.length;
  return (total - placedCount(state.grid)) + " TILES OUT OF WEAVE";
}

function doSwap(a, b, animate = true) {
  if (state.solved) return;
  const before = state.grid.slice();
  state.grid = swapTiles(state.grid, a, b);
  state.history.push({ a, b });
  state.moves++;
  state.selected = -1;
  state.hint = null;
  if (animate) state.anim = { a, b, before, t0: performance.now(), dur: 220 };
  const newlyPlaced = (state.grid[a] === a ? 1 : 0) + (state.grid[b] === b ? 1 : 0);
  if (isSolved(state.grid)) {
    state.solved = true;
    setTimeout(harmonicChord, 180);
    onSolved();
  } else if (newlyPlaced) {
    placedChime();
    $("status-line").textContent = newlyPlaced + " TILE" + (newlyPlaced > 1 ? "S" : "") + " WOVEN HOME";
  } else {
    woodenClick(1, 0.5);
  }
  render();
  updateHud();
}

function tapTile(pos) {
  if (state.solved || !state.weave) return;
  const n = state.weave.size;
  if (pos < 0 || pos >= n * n) return;
  if (state.weave.pins.includes(pos)) {
    state.shake = { pos, t0: performance.now() };
    woodenClick(0.6, 0.3);
    $("status-line").textContent = "BRASS-PINNED ANCHOR · IT NEVER MOVES";
    render();
    return;
  }
  if (state.selected < 0) {
    state.selected = pos;
    woodenClick(1.25, 0.35);
    $("status-line").textContent = "TILE SELECTED · TAP ANOTHER LOOSE TILE TO SWAP";
    render();
    return;
  }
  if (state.selected === pos) {
    state.selected = -1;
    render();
    return;
  }
  doSwap(state.selected, pos);
}

function posFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
  const n = layout.n;
  const pitch = layout.s + layout.gap;
  const c = Math.floor((x - layout.ox + layout.gap / 2) / pitch);
  const r = Math.floor((y - layout.oy + layout.gap / 2) / pitch);
  if (c < 0 || r < 0 || c >= n || r >= n) return -1;
  return r * n + c;
}
canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  tapTile(posFromEvent(ev));
});

function undo() {
  if (!state.history.length) return;
  const last = state.history.pop();
  const before = state.grid.slice();
  state.grid = swapTiles(state.grid, last.a, last.b);
  state.moves = Math.max(0, state.moves - 1);
  state.solved = false;
  $("banner").hidden = true;
  state.selected = -1;
  state.anim = { a: last.a, b: last.b, before, t0: performance.now(), dur: 200 };
  woodenClick(0.85, 0.4);
  render();
  updateHud();
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function onSolved() {
  const w = state.weave;
  const scoring = scoreRun(w, state.moves);
  const timeMs = Math.round(performance.now() - state.startedAt);
  let share = state.mode === "daily" ? buildDailyShareCard(w.date, w, state.moves) : null;
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      loomId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      swaps: state.history,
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
  state.localStars[w.key] = Math.max(state.localStars[w.key] || 0, scoring.stars);
  try { localStorage.setItem("tileswap_stars", JSON.stringify(state.localStars)); } catch {}
  if (share) {
    $("share-card").textContent = share;
    state.shareText = share;
  }
  const banner = $("banner");
  const within = state.moves <= w.par;
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT LOOM</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT LOOM</button>';
  if (state.mode === "daily") nextBtn = '<button type="button" class="tool" id="banner-next">COPY WEAVE CARD</button>';
  banner.innerHTML = "<h3>WEAVE RESTORED</h3><p>" + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</p><p class=\"mono\">" + state.moves + " SWAPS · PAR " + w.par + (within ? " · WITHIN PAR" : "") + "</p>" + nextBtn;
  banner.hidden = false;
  const nb = $("banner-next");
  if (nb) nb.addEventListener("click", () => {
    if (state.mode === "daily") copyShare();
    else nextWeave();
  });
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("status-line").textContent = "WEAVE RESTORED IN " + state.moves + " SWAPS";
  renderLevels();
  updateHud();
}

function nextWeave() {
  if (state.mode === "campaign") state.levelId = Math.min(CAMPAIGN.length, state.levelId + 1);
  if (state.mode === "endless") state.round = Math.min(99, state.round + 1);
  loadWeave();
}

function showHint() {
  if (state.solved) return;
  const sol = solveOptimally(state.grid);
  if (!sol.length) return;
  state.hint = sol[0];
  $("status-line").textContent = "HINT · SWAP THE TWO OCHRE-MARKED TILES";
  woodenClick(1.8, 0.3);
  render();
}

function setMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  loadWeave();
}

async function copyShare() {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY WEAVE CARD"; }, 1200); } catch {}
}

for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => setMode(b.dataset.mode));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", () => { woodenClick(0.7, 0.4); loadWeave(); });
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", nextWeave);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", copyShare);
window.addEventListener("keydown", (ev) => {
  if (ev.key === "z" || ev.key === "Z") undo();
  if (ev.key === "h" || ev.key === "H") showHint();
  if (ev.key === "Escape") { state.selected = -1; render(); }
});
window.addEventListener("resize", () => { fitCanvas(); render(); });

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
    }
  } catch {}
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__TILESWAP__ = {
  state,
  setMode,
  loadWeave,
  tapTile,
  undo,
  showHint,
  nextWeave,
  cellCenter(pos) {
    const rc = cellRect(pos);
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + rc.x + rc.s / 2, y: rect.top + rc.y + rc.s / 2 };
  },
  applySolutionSteps(k) {
    const sol = solveOptimally(state.grid);
    for (const s of sol.slice(0, k)) doSwap(s.a, s.b, false);
  },
  solveWithSolution() {
    state.grid = state.weave.solution.reduce((g, s) => swapTiles(g, s.a, s.b), state.grid.slice());
    state.history.push(...state.weave.solution);
    state.moves += state.weave.solution.length;
    state.anim = null;
    if (isSolved(state.grid)) { state.solved = true; onSolved(); }
    render();
    updateHud();
  }
};

window.__FORGE_SMOKE__ = () => {
  const w = state.weave;
  return { ok: Boolean(w && state.grid && state.grid.length === w.size * w.size), mode: state.mode, size: w ? w.size : 0, par: w ? w.par : 0 };
};

boot();
