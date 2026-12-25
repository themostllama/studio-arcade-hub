import {
  CAMPAIGN,
  STAR_THRESHOLDS,
  applyCut,
  buildDailyShareCard,
  centroid,
  cutsRequired,
  evaluatePieces,
  getCampaignSlab,
  getDailySlab,
  getEndlessSlab,
  goalLabel,
  idealCuts,
  lineChord,
  polygonArea,
  scoreFor,
  targetFractions,
  utcDateKey
} from "./shared/geometry.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "sliceforge_muted" });
audio.attachAutoUnlock();

const LS_KEY = "sliceforge_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(progress)); } catch { /* private mode */ }
}
const progress = Object.assign({ stars: {}, best: {}, daily: {}, endlessBest: 0 }, loadLocal());

const state = {
  mode: "campaign",
  slabId: 1,
  date: utcDateKey(),
  round: 1,
  seed: "forge",
  slab: null,
  pieces: [],
  cuts: [],
  drag: null,
  hint: null,
  result: null,
  endlessScore: 0,
  startedAt: Date.now(),
  revision: null,
  serverOk: false,
  streak: 0,
  anim: 0
};

// ---------- slab loading ----------
function currentSlab() {
  if (state.mode === "daily") return getDailySlab(state.date);
  if (state.mode === "endless") return getEndlessSlab(state.round, state.seed);
  return getCampaignSlab(state.slabId);
}

function loadSlab() {
  state.slab = currentSlab();
  state.pieces = [state.slab.polygon.map((p) => ({ x: p.x, y: p.y }))];
  state.cuts = [];
  state.drag = null;
  state.hint = null;
  state.result = null;
  state.startedAt = Date.now();
  $("btn-next").hidden = true;
  $("share-card").hidden = true;
  renderAll();
}

// ---------- evaluation ----------
function previewPieces() {
  if (!state.drag || !state.drag.line) return null;
  const r = applyCut(state.pieces, state.drag.line);
  if (r.splitCount === 0) return { pieces: state.pieces, split: false };
  return { pieces: r.pieces, split: true };
}

function liveEvaluation() {
  const pv = previewPieces();
  const pieces = pv ? pv.pieces : state.pieces;
  const cutsUsed = state.cuts.length + (pv && pv.split ? 1 : 0);
  const need = cutsRequired(state.slab.goal);
  const ev = evaluatePieces(pieces, state.slab.goal);
  return { ev, pieces, cutsUsed, need, preview: Boolean(pv), split: pv ? pv.split : false, done: cutsUsed >= need };
}

// ---------- canvas ----------
const canvas = $("board");
const ctx = canvas.getContext("2d");
let view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  view.w = rect.width; view.h = rect.height; view.dpr = dpr;
  const pad = Math.min(rect.width, rect.height) * 0.1 + 8;
  const scale = Math.min((rect.width - pad * 2) / 100, (rect.height - pad * 2) / 100);
  view.scale = scale;
  view.ox = (rect.width - 100 * scale) / 2;
  view.oy = (rect.height - 100 * scale) / 2;
  draw();
}

const toScreen = (p) => ({ x: view.ox + p.x * view.scale, y: view.oy + p.y * view.scale });
function toWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: (ev.clientX - rect.left - view.ox) / view.scale, y: (ev.clientY - rect.top - view.oy) / view.scale };
}

function pathPoly(poly) {
  ctx.beginPath();
  poly.forEach((p, i) => { const s = toScreen(p); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); });
  ctx.closePath();
}

function drawVellumSheet() {
  const w = view.w, h = view.h;
  ctx.fillStyle = "#f3efe6";
  ctx.fillRect(0, 0, w, h);
  // drafting grid: minor 10 units? use world units
  const minor = 5 * view.scale;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(23,25,28,0.055)";
  ctx.beginPath();
  for (let x = view.ox % minor; x < w; x += minor) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
  for (let y = view.oy % minor; y < h; y += minor) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
  ctx.stroke();
  const major = 25 * view.scale;
  ctx.strokeStyle = "rgba(74,85,104,0.16)";
  ctx.beginPath();
  for (let x = view.ox % major; x < w; x += major) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
  for (let y = view.oy % major; y < h; y += major) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
  ctx.stroke();
  // border ticks like a drafting sheet
  ctx.fillStyle = "rgba(23,25,28,0.55)";
  ctx.font = "9px Menlo, monospace";
  for (let i = 0; i <= 4; i++) {
    const x = view.ox + i * 25 * view.scale;
    ctx.fillRect(x - 0.5, 0, 1, 6);
    ctx.fillText(String(i * 25), x + 3, 12);
    const y = view.oy + i * 25 * view.scale;
    ctx.fillRect(0, y - 0.5, 6, 1);
  }
  // title block
  ctx.strokeStyle = "rgba(23,25,28,0.6)";
  const bw = Math.min(190, w * 0.42), bh = 46;
  ctx.strokeRect(w - bw - 8.5, h - bh - 8.5, bw, bh);
  ctx.fillStyle = "rgba(23,25,28,0.75)";
  ctx.font = "9px Menlo, monospace";
  ctx.textBaseline = "top";
  ctx.fillText("SLICEFORGE · CUTTING PLAN", w - bw - 2, h - bh - 3);
  ctx.fillText((state.slab ? state.slab.name.toUpperCase() : ""), w - bw - 2, h - bh + 10);
  ctx.fillText("SCALE 1:1 · AREA " + (state.slab ? polygonArea(state.slab.polygon).toFixed(0) : "0") + " u²", w - bw - 2, h - bh + 23);
  ctx.textBaseline = "alphabetic";
}

function drawDamascus(poly, seed) {
  // layered flowing bands clipped to the piece
  ctx.save();
  pathPoly(poly);
  ctx.clip();
  const b = polyBoundsScreen(poly);
  const g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
  g.addColorStop(0, "#6b7686");
  g.addColorStop(0.45, "#4a5568");
  g.addColorStop(1, "#353d4a");
  ctx.fillStyle = g;
  ctx.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4);
  const span = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) + 40;
  ctx.translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
  ctx.rotate(-0.42 + (seed % 5) * 0.05);
  for (let k = -30; k <= 30; k++) {
    const yBase = k * 7;
    ctx.beginPath();
    for (let x = -span; x <= span; x += 6) {
      const y = yBase + Math.sin(x * 0.035 + k * 0.9 + seed) * 4.2 + Math.sin(x * 0.011 + k * 0.3) * 6;
      if (x === -span) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.lineWidth = k % 3 === 0 ? 2.2 : 1.1;
    ctx.strokeStyle = k % 2 === 0 ? "rgba(214,220,228,0.30)" : "rgba(18,22,28,0.32)";
    ctx.stroke();
  }
  // brushed highlight
  const hg = ctx.createLinearGradient(-span, -span, span, span);
  hg.addColorStop(0, "rgba(255,255,255,0)");
  hg.addColorStop(0.5, "rgba(255,255,255,0.13)");
  hg.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = hg;
  ctx.fillRect(-span, -span, span * 2, span * 2);
  ctx.restore();
}

function drawGlass(poly) {
  ctx.save();
  pathPoly(poly);
  ctx.clip();
  const b = polyBoundsScreen(poly);
  const g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
  g.addColorStop(0, "#d5e2e4");
  g.addColorStop(0.5, "#b3c6cb");
  g.addColorStop(1, "#93aab1");
  ctx.fillStyle = g;
  ctx.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4);
  // tempered-glass sheen stripes
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 6;
  const span = (b.x1 - b.x0) + (b.y1 - b.y0);
  for (let k = 0; k < 4; k++) {
    const off = b.x0 + k * span * 0.22 + 20;
    ctx.beginPath();
    ctx.moveTo(off, b.y1 + 10);
    ctx.lineTo(off + (b.y1 - b.y0) + 20, b.y0 - 10);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(23,25,28,0.08)";
  ctx.lineWidth = 1;
  for (let y = b.y0; y < b.y1; y += 5) { ctx.beginPath(); ctx.moveTo(b.x0, y); ctx.lineTo(b.x1, y); ctx.stroke(); }
  ctx.restore();
}

function polyBoundsScreen(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { const s = toScreen(p); x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y); }
  return { x0, y0, x1, y1 };
}

function separationOffsets(pieces, cuts) {
  // push pieces apart perpendicular to the nearest cut so the kerf reads clearly
  if (!cuts.length || pieces.length < 2) return pieces.map(() => ({ x: 0, y: 0 }));
  const all = centroid(state.slab.polygon);
  return pieces.map((pc) => {
    const c = centroid(pc);
    let dx = c.x - all.x, dy = c.y - all.y;
    const len = Math.hypot(dx, dy) || 1;
    const gap = 1.6;
    return { x: (dx / len) * gap, y: (dy / len) * gap };
  });
}

function drawPiece(poly, off, idx, label, glass) {
  const shifted = poly.map((p) => ({ x: p.x + off.x, y: p.y + off.y }));
  // drop shadow on vellum
  ctx.save();
  ctx.translate(3, 4);
  pathPoly(shifted);
  ctx.fillStyle = "rgba(23,25,28,0.16)";
  ctx.fill();
  ctx.restore();
  if (glass) drawGlass(shifted); else drawDamascus(shifted, idx * 3 + 1);
  pathPoly(shifted);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "#17191c";
  ctx.stroke();
  // bevel edge
  ctx.save();
  pathPoly(shifted);
  ctx.clip();
  ctx.lineWidth = 3;
  ctx.strokeStyle = glass ? "rgba(255,255,255,0.6)" : "rgba(226,232,240,0.35)";
  ctx.stroke();
  ctx.restore();
  if (label) {
    const c = toScreen(centroid(shifted));
    ctx.font = "bold 13px Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = "rgba(243,239,230,0.9)";
    ctx.fillRect(c.x - tw / 2, c.y - 10, tw, 20);
    ctx.strokeStyle = "rgba(23,25,28,0.7)";
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x - tw / 2 + 0.5, c.y - 10 + 0.5, tw - 1, 19);
    ctx.fillStyle = "#17191c";
    ctx.fillText(label, c.x, c.y + 0.5);
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }
}

function drawBlade(line, { preview = false, hint = false } = {}) {
  const ext = extendLine(line);
  const a = toScreen(ext.a), b = toScreen(ext.b);
  ctx.save();
  ctx.lineWidth = hint ? 1.4 : 2.2;
  ctx.strokeStyle = hint ? "#d4a24c" : "#e63946";
  if (preview) ctx.setLineDash([9, 6]);
  if (hint) ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
  if (!hint) {
    // drafting endpoints: small crosshair ticks at the drag start/end
    for (const p of [line.a, line.b]) {
      const s = toScreen(p);
      ctx.strokeStyle = "#e63946";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s.x - 6, s.y); ctx.lineTo(s.x + 6, s.y);
      ctx.moveTo(s.x, s.y - 6); ctx.lineTo(s.x, s.y + 6);
      ctx.stroke();
    }
  }
}

function extendLine(line, span = 400) {
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  return { a: { x: line.a.x - ux * span, y: line.a.y - uy * span }, b: { x: line.b.x + ux * span, y: line.b.y + uy * span } };
}

function drawCutKerfs() {
  // crimson blade trace: the chord of each committed cut across the original slab, extended past both edges
  for (const cut of state.cuts) {
    const chord = lineChord(state.slab.polygon, cut);
    if (!chord) continue;
    const dx = chord[1].x - chord[0].x, dy = chord[1].y - chord[0].y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const ext = 7;
    const a = toScreen({ x: chord[0].x - ux * ext, y: chord[0].y - uy * ext });
    const b = toScreen({ x: chord[1].x + ux * ext, y: chord[1].y + uy * ext });
    ctx.save();
    ctx.strokeStyle = "#e63946";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    // drafting end ticks perpendicular to the blade
    const nx = -uy, ny = ux;
    ctx.lineWidth = 1.4;
    for (const e of [a, b]) {
      ctx.beginPath();
      ctx.moveTo(e.x - nx * 5, e.y - ny * 5);
      ctx.lineTo(e.x + nx * 5, e.y + ny * 5);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawSeal(stars) {
  if (stars < 3) return;
  const x = view.w - 58, y = 58;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.18);
  ctx.strokeStyle = "#d4a24c";
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, 29, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#a3792c";
  ctx.textAlign = "center";
  ctx.font = "bold 11px Menlo, monospace";
  ctx.fillText("合格", 0, -8);
  ctx.font = "bold 10px Menlo, monospace";
  ctx.fillText("3-STAR", 0, 6);
  ctx.font = "9px Menlo, monospace";
  ctx.fillText("FORGE SEAL", 0, 18);
  ctx.restore();
  ctx.textAlign = "start";
}

function draw() {
  if (!state.slab) return;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawVellumSheet();
  const live = liveEvaluation();
  const glass = state.slab.material === "glass";
  const committed = state.cuts.length > 0;
  const pieces = live.pieces;
  const offs = committed ? separationOffsets(pieces, state.cuts) : pieces.map(() => ({ x: 0, y: 0 }));
  const total = polygonArea(state.slab.polygon);
  const showLabels = committed || (live.preview && live.split);
  // preview pieces aren't separated; committed ones are
  const previewOnly = !committed;
  pieces.forEach((pc, i) => {
    const pct = (polygonArea(pc) / total) * 100;
    const label = showLabels ? pct.toFixed(1) + "%" : null;
    drawPiece(pc, previewOnly ? { x: 0, y: 0 } : offs[i], i, label, glass);
  });
  drawCutKerfs();
  if (state.hint) for (const h of state.hint) drawBlade(h, { hint: true });
  if (state.drag && state.drag.line) drawBlade(state.drag.line, { preview: true });
  if (state.result) drawSeal(state.result.stars);
}

// ---------- UI panels ----------
function fmtPct(f) { return (f * 100).toFixed(1) + "%"; }

function renderPieces(live) {
  const total = polygonArea(state.slab.polygon);
  const targets = targetFractions(state.slab.goal).slice().sort((a, b) => b - a);
  const rows = live.pieces.map((p) => polygonArea(p) / total).sort((a, b) => b - a);
  $("pieces").innerHTML = rows.map((f, i) => {
    const tgt = targets[i];
    const marker = tgt !== undefined ? '<b style="left:' + (tgt * 100).toFixed(2) + '%"></b>' : "";
    return '<div class="piece-row"><span class="tag">P' + (i + 1) + '</span><span class="bar"><i style="width:' + (f * 100).toFixed(2) + '%"></i>' + marker + '</span><span class="pct">' + fmtPct(f) + "</span></div>";
  }).join("");
  $("target-bars").innerHTML = targets.map((f, i) =>
    '<div class="piece-row"><span class="tag">T' + (i + 1) + '</span><span class="bar"><b style="left:' + (f * 100).toFixed(2) + '%"></b></span><span class="pct">' + fmtPct(f) + "</span></div>"
  ).join("");
}

function renderReadout(live) {
  const accEl = $("accuracy");
  const sub = $("accuracy-sub");
  const starsEl = $("stars");
  if (state.result) {
    accEl.textContent = state.result.accuracy.toFixed(2) + "%";
    accEl.classList.toggle("s3", state.result.stars === 3);
    sub.textContent = state.result.stars === 3 ? "MASTER CUT · GOLD SEAL" : state.result.stars > 0 ? "CUT ACCEPTED" : "OFF SPEC · TRY AGAIN";
    starsEl.textContent = "★".repeat(state.result.stars) + "☆".repeat(3 - state.result.stars);
    return;
  }
  if (live.preview && live.split) {
    accEl.textContent = live.ev.accuracy.toFixed(2) + "%";
    accEl.classList.remove("s3");
    if (!live.done) sub.textContent = "CUT " + live.cutsUsed + " OF " + live.need + " · PREVIEW";
    else {
      const s = live.ev.countOk ? live.ev.stars : 0;
      sub.textContent = s === 3 ? "RELEASE FOR ★★★" : s === 2 ? "RELEASE FOR ★★" : s === 1 ? "RELEASE FOR ★" : "RELEASE · OFF SPEC";
    }
    const s = live.done && live.ev.countOk ? live.ev.stars : 0;
    starsEl.textContent = live.done ? "★".repeat(s) + "☆".repeat(3 - s) : "☆☆☆";
    return;
  }
  if (state.cuts.length > 0) {
    accEl.textContent = live.ev.accuracy.toFixed(2) + "%";
    sub.textContent = "CUT " + state.cuts.length + " OF " + live.need + " · DRAW NEXT CUT";
    starsEl.textContent = "☆☆☆";
    return;
  }
  accEl.textContent = "—";
  accEl.classList.remove("s3");
  sub.textContent = "Drag the blade to preview";
  starsEl.textContent = "☆☆☆";
}

function renderHeader() {
  const s = state.slab;
  const mat = s.material.toUpperCase();
  if (state.mode === "campaign") $("sheet-kicker").textContent = "SLAB " + String(s.id).padStart(2, "0") + " · " + mat;
  else if (state.mode === "daily") $("sheet-kicker").textContent = "DAILY CUT · " + state.date + " · " + mat;
  else $("sheet-kicker").textContent = "ENDLESS · ROUND " + state.round + " · " + mat;
  $("slab-name").textContent = s.name;
  $("goal-label").textContent = goalLabel(s.goal);
  $("cut-counter").textContent = "CUTS " + state.cuts.length + " / " + cutsRequired(s.goal);
  const angleLine = state.drag && state.drag.line ? state.drag.line : state.cuts[state.cuts.length - 1];
  if (angleLine) {
    const ang = (Math.atan2(angleLine.b.y - angleLine.a.y, angleLine.b.x - angleLine.a.x) * 180) / Math.PI;
    $("blade-angle").textContent = "BLADE " + ((ang + 360) % 180).toFixed(1) + "°";
  } else $("blade-angle").textContent = "BLADE —°";
  $("streak-pill").textContent = "STREAK " + computeStreak();
}

function renderLists() {
  const list = $("slab-list");
  list.innerHTML = CAMPAIGN.map((c) => {
    const st = progress.stars[c.key] || 0;
    return '<li><button type="button" data-id="' + c.id + '" class="' + (state.mode === "campaign" && c.id === state.slabId ? "current" : "") + '"><span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '<span class="goal-mini">' + goalLabel(c.goal).split(" · ")[0] + '</span></span><span class="st" title="' + st + ' of 3 stars">' + st + '★</span></button></li>';
  }).join("");
  $("daily-date").textContent = state.date + " UTC";
  const hist = Object.keys(progress.daily).sort().reverse().slice(0, 7);
  $("daily-history").innerHTML = hist.length ? hist.map((d) => "<li><span>" + d + "</span><span>" + "★".repeat(progress.daily[d].stars) + " " + progress.daily[d].accuracy.toFixed(1) + "%</span></li>").join("") : "<li>No daily cuts yet</li>";
  $("endless-round").textContent = "ROUND " + state.round;
  $("endless-score").textContent = String(state.endlessScore);
  $("endless-best").textContent = String(progress.endlessBest || 0);
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function renderAll() {
  renderHeader();
  renderLists();
  const live = liveEvaluation();
  renderPieces(live);
  renderReadout(live);
  draw();
}

function computeStreak() {
  const dates = new Set(Object.keys(progress.daily).filter((d) => progress.daily[d].stars >= 1));
  const today = utcDateKey();
  let cursor = dates.has(today) ? today : shiftDate(today, -1);
  let n = 0;
  while (dates.has(cursor)) { n++; cursor = shiftDate(cursor, -1); }
  return Math.max(n, state.streak || 0);
}
function shiftDate(d, delta) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + delta)).toISOString().slice(0, 10);
}

// ---------- cutting ----------
function commitCut(line) {
  if (state.result) return false;
  const r = applyCut(state.pieces, line);
  if (r.splitCount === 0) {
    toast("BLADE MISSED THE SLAB");
    audio.play("alarm-buzz");
    return false;
  }
  state.pieces = r.pieces;
  state.cuts.push(line);
  state.hint = null;
  audio.play("drop-d-pluck");
  const need = cutsRequired(state.slab.goal);
  if (state.cuts.length >= need) finish();
  else renderAll();
  return true;
}

function finish() {
  const ev = evaluatePieces(state.pieces, state.slab.goal);
  const complete = ev.countOk;
  const stars = complete ? ev.stars : 0;
  const accuracy = complete ? ev.accuracy : 0;
  const score = complete ? scoreFor(accuracy, stars, state.cuts.length, state.slab.goal) : 0;
  state.result = { accuracy, stars, score, complete, fractions: ev.fractions };
  const key = state.slab.key;
  if (stars >= 1) {
    if (state.mode === "daily") {
      const prev = progress.daily[state.date];
      if (!prev || accuracy > prev.accuracy) progress.daily[state.date] = { stars, accuracy, score };
    } else if (state.mode === "endless") {
      state.endlessScore += score;
    } else {
      progress.stars[key] = Math.max(progress.stars[key] || 0, stars);
      progress.best[key] = Math.max(progress.best[key] || 0, score);
    }
  }
  if (state.mode === "endless" && stars === 0) {
    progress.endlessBest = Math.max(progress.endlessBest || 0, state.endlessScore);
  }
  saveLocal();
  if (stars === 3) audio.play("synth-chime");
  else if (stars >= 1) audio.play("pentatonic-marimba");
  else audio.play("alarm-buzz");
  const next = $("btn-next");
  if (state.mode === "campaign" && state.slabId < CAMPAIGN.length) { next.hidden = false; next.textContent = "NEXT SLAB"; }
  else if (state.mode === "endless") { next.hidden = false; next.textContent = stars === 0 ? "NEW RUN" : "NEXT ROUND"; }
  else next.hidden = true;
  $("status-line").textContent = stars >= 1 ? "Result " + accuracy.toFixed(2) + "% · " + stars + " star" + (stars === 1 ? "" : "s") + ". Undo or reset to refine." : "Off spec (" + ev.accuracy.toFixed(2) + "%). Reset and cut again.";
  renderAll();
  submitResult();
}

async function submitResult() {
  if (!state.serverOk || !state.result) return;
  try {
    const boot = await (await fetch("/api/bootstrap")).json();
    const body = {
      expectedRevision: boot.revision,
      mode: state.mode,
      slabId: state.slabId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      cuts: state.cuts,
      timeMs: Date.now() - state.startedAt
    };
    const res = await fetch("/api/cut", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409) return;
    if (!res.ok) return;
    const data = await res.json();
    state.revision = data.revision;
    $("revision-pill").textContent = "REV " + data.revision;
    if (data.state && data.state.streak) state.streak = data.state.streak.currentStreak || 0;
    renderHeader();
  } catch { /* offline static host */ }
}

function undo() {
  if (!state.cuts.length) return;
  state.cuts.pop();
  // rebuild pieces from committed cuts
  let pieces = [state.slab.polygon.map((p) => ({ x: p.x, y: p.y }))];
  for (const c of state.cuts) pieces = applyCut(pieces, c).pieces;
  state.pieces = pieces;
  state.result = null;
  $("btn-next").hidden = true;
  audio.play("hardware-click");
  renderAll();
}

function resetSlab() {
  if (state.mode === "endless" && state.result && state.result.stars === 0) {
    state.round = 1;
    state.endlessScore = 0;
  }
  loadSlab();
  audio.play("hardware-click");
}

function nextSlab() {
  if (state.mode === "campaign") state.slabId = Math.min(CAMPAIGN.length, state.slabId + 1);
  else if (state.mode === "endless") {
    if (state.result && state.result.stars === 0) { state.round = 1; state.endlessScore = 0; }
    else state.round += 1;
  }
  loadSlab();
}

async function showHint() {
  state.hint = idealCuts(state.slab);
  audio.play("hardware-click");
  draw();
}

let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1400);
}

function shareCardText() {
  const r = state.result;
  const stars = r ? r.stars : 0;
  const acc = r ? r.accuracy : 0;
  if (state.mode === "daily") return buildDailyShareCard(state.date, state.slab, acc, stars, computeStreak());
  return ["SliceForge · " + state.slab.name, goalLabel(state.slab.goal).split(" · ")[0] + " · " + acc.toFixed(2) + "%", "★".repeat(stars) + "☆".repeat(3 - stars)].join("\n");
}

async function copyShare() {
  const text = shareCardText();
  const card = $("share-card");
  card.textContent = text;
  card.hidden = false;
  try { await navigator.clipboard.writeText(text); toast("SHARE CARD COPIED"); } catch { toast("SHARE CARD READY"); }
}

// ---------- pointer ----------
canvas.addEventListener("pointerdown", (ev) => {
  if (state.result) return;
  canvas.setPointerCapture(ev.pointerId);
  const p = toWorld(ev);
  state.drag = { start: p, line: null };
  ev.preventDefault();
});
canvas.addEventListener("pointermove", (ev) => {
  if (!state.drag) return;
  const p = toWorld(ev);
  if (Math.hypot(p.x - state.drag.start.x, p.y - state.drag.start.y) > 1.5) {
    state.drag.line = { a: state.drag.start, b: p };
  }
  renderHeader();
  const live = liveEvaluation();
  renderPieces(live);
  renderReadout(live);
  draw();
});
function endDrag(ev) {
  if (!state.drag) return;
  const line = state.drag.line;
  state.drag = null;
  if (line) commitCut(line);
  else renderAll();
  void ev;
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", () => { state.drag = null; renderAll(); });

// ---------- controls ----------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  if (state.mode === "endless") { state.round = 1; state.endlessScore = 0; }
  loadSlab();
}));
$("slab-list").addEventListener("click", (ev) => {
  const btn = ev.target.closest("button[data-id]");
  if (!btn) return;
  state.mode = "campaign";
  state.slabId = Number(btn.dataset.id);
  loadSlab();
});
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", resetSlab);
$("btn-hint").addEventListener("click", showHint);
$("btn-next").addEventListener("click", nextSlab);
$("btn-share").addEventListener("click", copyShare);
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
if (audio.isMuted()) { $("btn-mute").textContent = "SOUND OFF"; $("btn-mute").setAttribute("aria-pressed", "true"); }

window.addEventListener("keydown", (ev) => {
  if (ev.key === "r" || ev.key === "R") resetSlab();
  else if (ev.key === "z" || ev.key === "Z") undo();
  else if (ev.key === "h" || ev.key === "H") showHint();
  else if (ev.key === "n" || ev.key === "N") { if (!$("btn-next").hidden) nextSlab(); }
});

window.addEventListener("resize", resizeCanvas);

// ---------- server sync (optional; static hosts fall back to localStorage) ----------
async function syncServer() {
  try {
    const res = await fetch("/api/state?date=" + state.date);
    if (!res.ok) throw new Error("no server");
    const data = await res.json();
    state.serverOk = true;
    state.revision = data.revision;
    $("revision-pill").textContent = "REV " + data.revision;
    for (const l of data.levels || []) {
      if (l.levelId.startsWith("campaign:")) progress.stars[l.levelId] = Math.max(progress.stars[l.levelId] || 0, l.stars);
    }
    for (const d of data.dailyRuns || []) {
      if (d.completed && !progress.daily[d.dateStr]) progress.daily[d.dateStr] = { stars: d.stars, accuracy: 0, score: d.score };
    }
    if (data.streak) state.streak = data.streak.currentStreak || 0;
    renderLists();
    renderHeader();
  } catch {
    state.serverOk = false;
    $("revision-pill").textContent = "LOCAL";
  }
}

// Debug / capture / smoke hooks
window.__SLICEFORGE__ = {
  state,
  loadSlab,
  commitCut,
  undo,
  resetSlab,
  showHint,
  idealCuts: () => idealCuts(state.slab),
  setMode(mode) { state.mode = mode; loadSlab(); },
  selectSlab(id) { state.mode = "campaign"; state.slabId = id; loadSlab(); },
  preview(line) { state.drag = { start: line.a, line }; renderAll(); },
  clearPreview() { state.drag = null; renderAll(); },
  applyIdeal(fraction = 1) {
    const cuts = idealCuts(state.slab);
    for (const c of cuts.slice(0, Math.round(cuts.length * fraction))) commitCut(c);
  },
  thresholds: STAR_THRESHOLDS
};
window.__FORGE_SMOKE__ = () => {
  const s = getCampaignSlab(1);
  const cuts = idealCuts(s);
  return { ok: Boolean(state.slab && canvas.width > 0 && cuts.length === 1), slab: state.slab && state.slab.key };
};

loadSlab();
resizeCanvas();
syncServer();
