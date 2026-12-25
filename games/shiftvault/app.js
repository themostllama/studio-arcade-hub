import {
  CAMPAIGN,
  SIZE,
  axisPos,
  buildDailyShareCard,
  clonePieces,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  hintMove,
  isSolved,
  legalTargets,
  movePiece,
  scoreRun,
  utcDateKey
} from "./shared/vault.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("tray");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "shiftvault_muted", masterGain: 0.6 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "vault",
  date: utcDateKey(),
  board: null,
  pieces: null,
  history: [],
  moves: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  selected: 0,
  hint: null,
  solved: false,
  startedAt: performance.now(),
  drag: null,
  slideAnim: 0
};
try { state.localStars = JSON.parse(localStorage.getItem("shiftvault_stars") || "{}"); } catch { state.localStars = {}; }

// ---------- procedural vault audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function steelThunk(distance = 1) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(120, t);
  osc.frequency.exponentialRampToValueAtTime(48, t + 0.16);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.55, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  osc.connect(gain).connect(c.destination);
  osc.start(t); osc.stop(t + 0.24);
  // metallic scrape
  const len = Math.floor(c.sampleRate * 0.12);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const noise = c.createBufferSource();
  noise.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800 + distance * 200;
  bp.Q.value = 2.5;
  const ng = c.createGain();
  ng.gain.value = 0.18;
  noise.connect(bp).connect(ng).connect(c.destination);
  noise.start(t);
}
function latchChime() {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    const start = t + i * 0.09;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.28, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
    o.connect(g).connect(c.destination);
    o.start(start); o.stop(start + 0.75);
  });
  // latch clack
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "square";
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
  g.gain.setValueAtTime(0.2, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + 0.12);
}

// ---------- board loading ----------
function currentBoard() {
  if (state.mode === "daily") return getDailyBoard(state.date);
  if (state.mode === "endless") return getEndlessBoard(state.round, state.seed);
  return getCampaignBoard(state.levelId);
}

function loadBoard() {
  state.board = currentBoard();
  state.pieces = clonePieces(state.board.pieces);
  state.history = [];
  state.moves = 0;
  state.solved = false;
  state.hint = null;
  state.selected = 0;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  const b = state.board;
  if (state.mode === "campaign") {
    $("board-kicker").textContent = "VAULT " + String(b.id).padStart(2, "0");
  } else if (state.mode === "daily") {
    $("board-kicker").textContent = "DAILY TRAY · " + b.date;
  } else {
    $("board-kicker").textContent = "ENDLESS · VAULT " + b.round;
  }
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.brief;
  $("lock-line").textContent = "VAULT SEALED";
  $("status-line").textContent = "DRAG A BAR ALONG ITS AXIS · ARROWS NUDGE THE SELECTED BAR";
  if (state.mode === "daily") {
    $("daily-date").textContent = "UTC " + state.date;
    $("share-card").textContent = "Open today's tray to mint a share card.";
  }
  $("endless-round").textContent = "VAULT " + state.round;
  renderLevels();
  fitCanvas();
  render();
  updateHud();
}

function renderLevels() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    if (c.id === state.levelId && state.mode === "campaign") btn.className = "active";
    const stars = state.localStars["campaign:" + c.id] || 0;
    btn.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="stars">' + "★".repeat(stars) + "☆".repeat(3 - stars) + "</span>";
    btn.addEventListener("click", () => { state.levelId = c.id; loadBoard(); });
    li.appendChild(btn);
    ol.appendChild(li);
  }
}

function setMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  loadBoard();
}

function nextBoard() {
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) state.levelId++;
  else if (state.mode === "endless") state.round++;
  loadBoard();
}

// ---------- moves ----------
function commitSlide(i, to) {
  if (state.solved) return false;
  const from = axisPos(state.pieces[i]);
  if (to === from) return false;
  if (!legalTargets(state.pieces, i).includes(to)) return false;
  state.history.push({ i, from, to });
  state.pieces = movePiece(state.pieces, i, to);
  state.moves++;
  state.hint = null;
  steelThunk(Math.abs(to - from));
  if (isSolved(state.pieces)) {
    state.solved = true;
    latchChime();
    onSolved();
  }
  render();
  updateHud();
  return true;
}

function undo() {
  const last = state.history.pop();
  if (!last) return;
  state.pieces = movePiece(state.pieces, last.i, last.from);
  state.moves = Math.max(0, state.moves - 1);
  state.solved = false;
  state.hint = null;
  $("banner").hidden = true;
  $("lock-line").textContent = "VAULT SEALED";
  render();
  updateHud();
}

function showHint() {
  if (state.solved) return;
  const h = hintMove(state.pieces);
  state.hint = h;
  if (h) {
    state.selected = h.i;
    const dir = h.to > h.from ? (state.pieces[h.i].o === "h" ? "RIGHT" : "DOWN") : (state.pieces[h.i].o === "h" ? "LEFT" : "UP");
    $("status-line").textContent = "HINT: SLIDE " + (h.i === 0 ? "THE GOLD KEY-BAR" : "STEEL BAR " + h.i) + " " + dir + " " + Math.abs(h.to - h.from);
  }
  render();
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function onSolved() {
  const b = state.board;
  const scoring = scoreRun(b, state.moves);
  const timeMs = Math.round(performance.now() - state.startedAt);
  let share = state.mode === "daily" ? buildDailyShareCard(state.date, b, state.moves) : null;
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      vaultId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      moves: state.history.map((m) => ({ i: m.i, to: m.to })),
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
  state.localStars[b.key] = Math.max(state.localStars[b.key] || 0, scoring.stars);
  try { localStorage.setItem("shiftvault_stars", JSON.stringify(state.localStars)); } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  if (share) { $("share-card").textContent = share; state.shareText = share; }
  const banner = $("banner");
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT VAULT</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT VAULT</button>';
  banner.innerHTML = "<h3>VAULT OPEN</h3><p>" + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</p><p class=\"mono\">" + state.moves + " MOVES · PAR " + b.par + (state.moves <= b.par ? " · AT PAR" : "") + "</p>" + nextBtn;
  banner.hidden = false;
  const nb = $("banner-next");
  if (nb) nb.addEventListener("click", nextBoard);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("lock-line").textContent = "VAULT OPEN";
  $("status-line").textContent = "BULLION RELEASED IN " + state.moves + " MOVES";
  renderLevels();
  updateHud();
}

function updateHud() {
  const b = state.board;
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(b.par);
  $("stat-bars").textContent = String(state.pieces.length);
  $("stat-exit").textContent = String(SIZE - 2 - state.pieces[0].c);
  const s = scoreRun(b, Math.max(state.moves, b.par));
  const stars = state.solved ? scoreRun(b, state.moves).stars : (state.moves <= b.par ? 3 : s.stars);
  $("stat-stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  const best = state.localStars[b.key];
  $("stat-best").textContent = best ? "★".repeat(best) : "—";
  $("move-readout").textContent = "MOVES " + state.moves + " / PAR " + b.par;
  $("m-moves").textContent = String(state.moves);
  $("m-par").textContent = String(b.par);
  $("m-exit").textContent = String(SIZE - 2 - state.pieces[0].c);
  $("m-stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  $("revision-pill").textContent = "REV " + state.revision;
  const streak = state.progress && typeof state.progress.streak === "number" ? state.progress.streak : 0;
  $("daily-streak").textContent = "STREAK " + streak;
}

// ---------- rendering ----------
let geom = { cell: 100, ox: 40, oy: 40, size: 720 };
function fitCanvas() {
  const wrap = canvas.parentElement;
  const avail = Math.max(240, Math.min(wrap.clientWidth, wrap.clientHeight || wrap.clientWidth));
  const cssSize = Math.floor(avail);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = cssSize + "px";
  canvas.style.height = cssSize + "px";
  canvas.width = Math.floor(cssSize * dpr);
  canvas.height = Math.floor(cssSize * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = cssSize * 0.07;
  const chute = cssSize * 0.075;
  const cell = (cssSize - pad * 2 - chute) / SIZE;
  geom = { cell, ox: pad, oy: pad, size: cssSize, chute };
}

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBar(p, i, offsetCells = 0) {
  const { cell, ox, oy } = geom;
  const gap = cell * 0.08;
  let r = p.r, c = p.c;
  if (p.o === "h") c += offsetCells; else r += offsetCells;
  const x = ox + c * cell + gap;
  const y = oy + r * cell + gap;
  const w = (p.o === "h" ? p.len : 1) * cell - gap * 2;
  const h = (p.o === "v" ? p.len : 1) * cell - gap * 2;
  const key = i === 0;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = cell * 0.12;
  ctx.shadowOffsetY = cell * 0.05;
  const g = p.o === "h" ? ctx.createLinearGradient(x, y, x, y + h) : ctx.createLinearGradient(x, y, x + w, y);
  if (key) {
    g.addColorStop(0, "#fde68a"); g.addColorStop(0.35, "#eab308"); g.addColorStop(0.7, "#ca8a04"); g.addColorStop(1, "#854d0e");
  } else if (p.len === 3) {
    g.addColorStop(0, "#b9c3cc"); g.addColorStop(0.4, "#8e9aa6"); g.addColorStop(1, "#4b5560");
  } else {
    g.addColorStop(0, "#e2e8ee"); g.addColorStop(0.4, "#a8b4c0"); g.addColorStop(1, "#5d6873");
  }
  rr(x, y, w, h, cell * 0.12);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(1, cell * 0.025);
  ctx.strokeStyle = key ? "#713f12" : "#2f363d";
  ctx.stroke();
  // brushed lines
  ctx.save();
  rr(x, y, w, h, cell * 0.12);
  ctx.clip();
  ctx.strokeStyle = key ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1;
  const span = p.o === "h" ? h : w;
  for (let k = 0; k < span; k += 3) {
    ctx.beginPath();
    if (p.o === "h") { ctx.moveTo(x, y + k); ctx.lineTo(x + w, y + k + 1); }
    else { ctx.moveTo(x + k, y); ctx.lineTo(x + k + 1, y + h); }
    ctx.stroke();
  }
  ctx.restore();
  // rivets
  ctx.fillStyle = key ? "#713f12" : "#3b434b";
  const riv = cell * 0.055;
  const pts = p.o === "h"
    ? [[x + cell * 0.18, y + h / 2], [x + w - cell * 0.18, y + h / 2]]
    : [[x + w / 2, y + cell * 0.18], [x + w / 2, y + h - cell * 0.18]];
  for (const [rx, ry] of pts) { ctx.beginPath(); ctx.arc(rx, ry, riv, 0, Math.PI * 2); ctx.fill(); }
  if (key) {
    ctx.fillStyle = "#422006";
    ctx.font = "700 " + Math.floor(cell * 0.26) + "px Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Au", x + w / 2, y + h / 2 + 1);
  }
  if (state.selected === i && !state.solved) {
    ctx.lineWidth = Math.max(2, cell * 0.04);
    ctx.strokeStyle = key ? "#fef9c3" : "#10b981";
    rr(x - 1, y - 1, w + 2, h + 2, cell * 0.13);
    ctx.stroke();
  }
  if (state.hint && state.hint.i === i) {
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = Math.max(2, cell * 0.05);
    ctx.setLineDash([cell * 0.12, cell * 0.08]);
    const hx = ox + (p.o === "h" ? state.hint.to : p.c) * cell + gap;
    const hy = oy + (p.o === "v" ? state.hint.to : p.r) * cell + gap;
    rr(hx, hy, w, h, cell * 0.12);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function render() {
  if (!state.pieces) return;
  const { cell, ox, oy, size, chute } = geom;
  ctx.clearRect(0, 0, size, size);
  // outer brass frame
  const frame = ctx.createLinearGradient(0, 0, size, size);
  frame.addColorStop(0, "#d6b25e"); frame.addColorStop(0.5, "#8a6a26"); frame.addColorStop(1, "#c9a24a");
  rr(0, 0, size, size, size * 0.03);
  ctx.fillStyle = frame;
  ctx.fill();
  rr(size * 0.018, size * 0.018, size - size * 0.036, size - size * 0.036, size * 0.022);
  ctx.fillStyle = "#15191e";
  ctx.fill();
  // corner bolts
  for (const [bx, by] of [[size * 0.04, size * 0.04], [size * 0.96, size * 0.04], [size * 0.04, size * 0.96], [size * 0.96, size * 0.96]]) {
    ctx.beginPath(); ctx.arc(bx, by, size * 0.012, 0, Math.PI * 2);
    ctx.fillStyle = "#e6c878"; ctx.fill();
    ctx.strokeStyle = "#4a3810"; ctx.stroke();
  }
  // tray bed
  const bedX = ox - cell * 0.08, bedY = oy - cell * 0.08;
  rr(bedX, bedY, cell * SIZE + cell * 0.16, cell * SIZE + cell * 0.16, cell * 0.08);
  ctx.fillStyle = "#0c0e11";
  ctx.fill();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const x = ox + c * cell, y = oy + r * cell;
      ctx.fillStyle = (r + c) % 2 ? "#171b20" : "#14181d";
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.strokeStyle = "rgba(168,180,192,0.10)";
      ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
    }
  }
  // exit lane tint
  ctx.fillStyle = "rgba(234,179,8,0.06)";
  ctx.fillRect(ox, oy + 2 * cell, cell * SIZE, cell);
  // emerald exit chute cut through the right wall of row 2
  const wallR = ox + SIZE * cell + cell * 0.08;
  const ey = oy + 2 * cell + cell * 0.1;
  const eh = cell * 0.8;
  const ex = ox + SIZE * cell - cell * 0.02;
  const ew = Math.min(size - ex - size * 0.028, chute + cell * 0.1);
  // slot opening in the tray wall
  ctx.fillStyle = "#04120d";
  ctx.fillRect(ox + SIZE * cell - cell * 0.02, ey, cell * 0.12, eh);
  const eg = ctx.createLinearGradient(ex, 0, ex + ew, 0);
  eg.addColorStop(0, "#047857"); eg.addColorStop(0.45, "#10b981"); eg.addColorStop(1, "#6ee7b7");
  rr(ex, ey, ew, eh, cell * 0.08);
  ctx.fillStyle = eg;
  ctx.fill();
  ctx.lineWidth = Math.max(1, cell * 0.025);
  ctx.strokeStyle = "#064e3b";
  ctx.stroke();
  // chevron pointing out
  ctx.fillStyle = "#022c22";
  ctx.beginPath();
  ctx.moveTo(ex + ew * 0.3, ey + eh * 0.22);
  ctx.lineTo(ex + ew * 0.78, ey + eh * 0.5);
  ctx.lineTo(ex + ew * 0.3, ey + eh * 0.78);
  ctx.lineTo(ex + ew * 0.46, ey + eh * 0.5);
  ctx.closePath();
  ctx.fill();
  // exit label above the chute
  ctx.save();
  ctx.translate(ex + ew * 0.52, oy + 2 * cell - cell * 0.12);
  ctx.fillStyle = "#34d399";
  ctx.font = "700 " + Math.max(8, Math.floor(cell * 0.16)) + "px Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillText("EXIT", 0, 0);
  ctx.restore();
  void wallR;

  const drag = state.drag;
  state.pieces.forEach((p, i) => {
    if (drag && drag.i === i) return;
    drawBar(p, i);
  });
  if (drag) drawBar(state.pieces[drag.i], drag.i, drag.offset);
}

// ---------- pointer ----------
function cellAt(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (geom.size / rect.width);
  const y = (ev.clientY - rect.top) * (geom.size / rect.height);
  return { x, y, c: (x - geom.ox) / geom.cell, r: (y - geom.oy) / geom.cell };
}
function pieceAt(c, r) {
  for (let i = state.pieces.length - 1; i >= 0; i--) {
    const p = state.pieces[i];
    const w = p.o === "h" ? p.len : 1;
    const h = p.o === "v" ? p.len : 1;
    if (c >= p.c && c < p.c + w && r >= p.r && r < p.r + h) return i;
  }
  return -1;
}
canvas.addEventListener("pointerdown", (ev) => {
  if (!state.pieces || state.solved) return;
  const pt = cellAt(ev);
  const i = pieceAt(pt.c, pt.r);
  if (i < 0) return;
  canvas.setPointerCapture(ev.pointerId);
  state.selected = i;
  const legal = legalTargets(state.pieces, i);
  const from = axisPos(state.pieces[i]);
  state.drag = { i, from, start: state.pieces[i].o === "h" ? pt.c : pt.r, offset: 0, min: Math.min(from, ...legal), max: Math.max(from, ...legal) };
  render();
});
canvas.addEventListener("pointermove", (ev) => {
  const d = state.drag;
  if (!d) return;
  const pt = cellAt(ev);
  const cur = state.pieces[d.i].o === "h" ? pt.c : pt.r;
  let off = cur - d.start;
  off = Math.max(d.min - d.from, Math.min(d.max - d.from, off));
  d.offset = off;
  render();
});
function endDrag() {
  const d = state.drag;
  if (!d) return;
  state.drag = null;
  const to = Math.round(d.from + d.offset);
  if (!commitSlide(d.i, to)) render();
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

window.addEventListener("keydown", (ev) => {
  if (!state.pieces) return;
  const p = state.pieces[state.selected];
  if (!p) return;
  let delta = 0;
  if (p.o === "h" && ev.key === "ArrowLeft") delta = -1;
  if (p.o === "h" && ev.key === "ArrowRight") delta = 1;
  if (p.o === "v" && ev.key === "ArrowUp") delta = -1;
  if (p.o === "v" && ev.key === "ArrowDown") delta = 1;
  if (ev.key === "Tab") {
    ev.preventDefault();
    state.selected = (state.selected + 1) % state.pieces.length;
    render();
    return;
  }
  if (ev.key === "z" && (ev.metaKey || ev.ctrlKey)) { undo(); return; }
  if (!delta) return;
  ev.preventDefault();
  const from = axisPos(p);
  const legal = legalTargets(state.pieces, state.selected).filter((t) => Math.sign(t - from) === delta);
  if (!legal.length) return;
  const to = delta > 0 ? Math.min(...legal) : Math.max(...legal);
  commitSlide(state.selected, to);
});

for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => setMode(b.dataset.mode));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", loadBoard);
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", nextBoard);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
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

window.__SHIFTVAULT__ = {
  state,
  setMode,
  loadBoard,
  commitSlide,
  undo,
  showHint,
  nextBoard,
  applySolutionSteps(k) {
    const sol = state.board.solution;
    // replay from start along solution prefix
    state.pieces = clonePieces(state.board.pieces);
    state.history = [];
    state.moves = 0;
    for (const mv of sol.slice(0, k)) {
      state.history.push({ ...mv });
      state.pieces = movePiece(state.pieces, mv.i, mv.to);
      state.moves++;
    }
    state.solved = isSolved(state.pieces);
    render();
    updateHud();
  }
};

boot();
