import {
  CAMPAIGN,
  DIRS,
  ORIENTS,
  TILE,
  buildDailyShareCard,
  faces,
  fragileList,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  hintFrom,
  initialState,
  isGoal,
  replayMoves,
  scoreRun,
  tumble,
  utcDateKey
} from "./shared/engine.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const dieCanvas = $("die");
const dctx = dieCanvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "cuberoll_muted", masterGain: 0.6 });
audio.attachAutoUnlock();

const state = {
  mode: "campaign",
  tableId: 1,
  round: 1,
  seed: "tumbler",
  date: utcDateKey(),
  board: null,
  fragiles: [],
  st: null,
  history: [],
  moves: [],
  revision: 0,
  stars: {},
  solved: false,
  hint: null,
  anim: null,
  startedAt: performance.now(),
  progress: null,
  submitted: false
};
try { state.stars = JSON.parse(localStorage.getItem("cuberoll_stars") || "{}"); } catch { state.stars = {}; }

// ---------- procedural audio: wooden/metal die clack + brass lock chime ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function burst(c, seconds, decay) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * decay));
  return buf;
}
function dieClack(metal = false) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  // wooden body knock
  const o = c.createOscillator();
  o.type = "triangle";
  o.frequency.setValueAtTime(metal ? 420 : 240, now);
  o.frequency.exponentialRampToValueAtTime(metal ? 180 : 90, now + 0.07);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, now);
  og.gain.exponentialRampToValueAtTime(0.55, now + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  o.connect(og).connect(c.destination);
  o.start(now); o.stop(now + 0.12);
  // sharp contact click
  const n = c.createBufferSource();
  n.buffer = burst(c, 0.05, 0.008);
  const hp = c.createBiquadFilter();
  hp.type = "bandpass";
  hp.frequency.value = metal ? 3800 : 2100;
  hp.Q.value = 1.2;
  const ng = c.createGain();
  ng.gain.value = 0.35;
  n.connect(hp).connect(ng).connect(c.destination);
  n.start(now);
  if (metal) {
    // aluminum ring
    [2637, 3951].forEach((f, i) => {
      const r = c.createOscillator();
      r.type = "sine";
      r.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.08 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      r.connect(g).connect(c.destination);
      r.start(now); r.stop(now + 0.2);
    });
  }
}
function crackSound() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const n = c.createBufferSource();
  n.buffer = burst(c, 0.16, 0.03);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = 1200; bp.Q.value = 0.8;
  const g = c.createGain(); g.gain.value = 0.4;
  n.connect(bp).connect(g).connect(c.destination);
  n.start(now);
}
function bumpSound() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(110, now);
  o.frequency.exponentialRampToValueAtTime(60, now + 0.08);
  const g = c.createGain();
  g.gain.setValueAtTime(0.3, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
  o.connect(g).connect(c.destination);
  o.start(now); o.stop(now + 0.11);
}
function brassChime() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const t = now + i * 0.09;
    [1, 2.76, 5.4].forEach((ratio, k) => {
      const o = c.createOscillator();
      o.type = k === 0 ? "sine" : "triangle";
      o.frequency.value = f * ratio;
      const g = c.createGain();
      const peak = [0.22, 0.05, 0.02][k];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
      o.connect(g).connect(c.destination);
      o.start(t); o.stop(t + 1.4);
    });
  });
}

// ---------- board loading ----------
function loadBoard() {
  let b;
  if (state.mode === "daily") b = getDailyBoard(state.date);
  else if (state.mode === "endless") b = getEndlessBoard(state.round, state.seed);
  else b = getCampaignBoard(state.tableId);
  state.board = b;
  state.fragiles = fragileList(b);
  state.st = initialState(b);
  state.history = [];
  state.moves = [];
  state.solved = false;
  state.submitted = false;
  state.hint = null;
  state.anim = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  renderPanels();
  syncHud();
  draw();
}

function currentTop() { return ORIENTS[state.st.o].top; }

function doTumble(dir) {
  if (!state.board || state.solved) return;
  const res = tumble(state.board, state.st, dir, state.fragiles);
  if (!res.ok) {
    bumpSound();
    const why = { edge: "TABLE EDGE", blocked: "ALUMINUM PLATE", shattered: "SHATTERED TILE" }[res.reason] || "BLOCKED";
    $("status-line").textContent = "CAN'T ROLL " + dir + " · " + why;
    return;
  }
  state.history.push({ st: state.st, moves: state.moves.length });
  const from = state.st;
  state.st = res.state;
  state.moves.push(dir);
  state.hint = null;
  const landedTile = state.board.tiles[res.state.r][res.state.c];
  dieClack(landedTile === TILE.BLOCKED);
  if (res.shattered) setTimeout(crackSound, 60);
  state.anim = { from, to: res.state, dir, t0: performance.now(), dur: 170 };
  $("status-line").textContent = "ROLLED " + { N: "NORTH", S: "SOUTH", E: "EAST", W: "WEST" }[dir] + (res.shattered ? " · WALNUT CRACKED BEHIND YOU" : "");
  if (isGoal(state.board, state.st)) onSolved();
  else if (state.st.r === state.board.goal.r && state.st.c === state.board.goal.c) {
    $("goal-line").textContent = "IN SOCKET · TOP " + currentTop() + " ≠ " + state.board.requiredTop + " · KEEP ROLLING";
  }
  syncHud();
  requestAnimationFrame(loop);
}

function undo() {
  if (!state.history.length || state.solved) return;
  const h = state.history.pop();
  state.st = h.st;
  state.moves = state.moves.slice(0, h.moves);
  state.hint = null;
  state.anim = null;
  dieClack(false);
  syncHud();
  draw();
}

function showHint() {
  if (state.solved) return;
  const path = hintFrom(state.board, state.st);
  if (!path || !path.length) {
    $("status-line").textContent = "NO ROUTE FROM HERE · UNDO OR RESET";
    state.hint = null;
  } else {
    state.hint = path[0];
    $("status-line").textContent = "HINT · ROLL " + { N: "NORTH ▲", S: "SOUTH ▼", E: "EAST ▶", W: "WEST ◀" }[path[0]] + " · " + path.length + " TO GO";
  }
  draw();
}

async function onSolved() {
  state.solved = true;
  brassChime();
  const moves = state.moves.length;
  const scoring = scoreRun(state.board, moves, performance.now() - state.startedAt);
  const key = state.board.key;
  state.stars[key] = Math.max(state.stars[key] || 0, scoring.stars);
  try { localStorage.setItem("cuberoll_stars", JSON.stringify(state.stars)); } catch {}
  let card = null;
  if (state.mode === "daily") {
    card = buildDailyShareCard(state.date, state.board, moves);
    $("share-card").textContent = card;
  }
  const banner = $("banner");
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const nextLabel = state.mode === "campaign" && state.tableId < 8 ? "NEXT TABLE" : state.mode === "endless" ? "NEXT TUMBLER" : "PLAY AGAIN";
  banner.innerHTML = "<strong>SOCKET LOCKED</strong>" + moves + " TUMBLES · PAR " + state.board.par + "<br>" + starStr + "<br><button type=\"button\" class=\"btn\" id=\"btn-banner-next\">" + nextLabel + "</button>";
  banner.hidden = false;
  $("btn-banner-next").onclick = nextBoard;
  $("goal-line").textContent = "SOCKET LOCKED · TOP " + state.board.requiredTop;
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  renderPanels();
  submitSolve();
}

function nextBoard() {
  if (state.mode === "campaign" && state.tableId < 8) state.tableId += 1;
  else if (state.mode === "endless") state.round += 1;
  $("btn-next-round").hidden = true;
  loadBoard();
}

async function submitSolve() {
  if (state.submitted) return;
  state.submitted = true;
  try {
    const body = {
      expectedRevision: state.revision,
      mode: state.mode,
      tableId: state.tableId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      moves: state.moves,
      timeMs: Math.round(performance.now() - state.startedAt)
    };
    const r = await fetch("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409) {
      const j = await r.json();
      state.revision = j.currentRevision ?? state.revision;
      state.submitted = false;
      return submitSolve();
    }
    if (!r.ok) return;
    const j = await r.json();
    if (typeof j.revision === "number") state.revision = j.revision;
    if (j.shareCard) $("share-card").textContent = j.shareCard;
    if (j.state) applyProgress(j.state);
    $("revision-pill").textContent = "REV " + state.revision;
  } catch {}
}

function applyProgress(p) {
  state.progress = p;
  if (p && Array.isArray(p.levels)) {
    for (const l of p.levels) state.stars[l.levelId] = Math.max(state.stars[l.levelId] || 0, l.stars || 0);
  }
  if (p && typeof p.streak === "number") $("daily-streak").textContent = "STREAK " + p.streak;
  renderPanels();
}

async function refreshState() {
  try {
    const r = await fetch("/api/state");
    if (!r.ok) return;
    const j = await r.json();
    if (j.service !== "cuberoll") return; // static shim fallback
    state.revision = j.revision || 0;
    $("revision-pill").textContent = "REV " + state.revision;
    applyProgress(j);
  } catch {}
}

// ---------- panels ----------
function starText(n) { return n ? "★".repeat(n) + "☆".repeat(3 - n) : "☆☆☆"; }

function renderPanels() {
  const list = $("table-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = state.mode === "campaign" && c.id === state.tableId ? "active" : "";
    b.innerHTML = "<span class=\"num\">" + String(c.id).padStart(2, "0") + "</span><span>" + c.name + "</span><span class=\"stars\">" + starText(state.stars["campaign:" + c.id] || 0) + "</span>";
    b.onclick = () => { state.tableId = c.id; loadBoard(); };
    li.appendChild(b);
    list.appendChild(li);
  }
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date;
  $("endless-round").textContent = "TUMBLER " + state.round;
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === state.mode));
}

function syncHud() {
  const b = state.board;
  if (!b) return;
  const moves = state.moves.length;
  $("move-readout").textContent = "MOVES " + moves + " / PAR " + b.par;
  $("stat-moves").textContent = String(moves);
  $("stat-par").textContent = String(b.par);
  $("stat-top").textContent = String(currentTop());
  let cracked = 0;
  for (let i = 0; i < state.fragiles.length; i++) if (state.st.mask & (1 << i)) cracked++;
  $("stat-cracked").textContent = cracked + "/" + state.fragiles.length;
  const best = state.stars[b.key];
  $("stat-stars").textContent = starText(state.solved ? scoreRun(b, moves).stars : 0);
  $("stat-best").textContent = best ? starText(best) : "—";
  if (state.mode === "campaign") {
    $("board-kicker").textContent = "TABLE " + String(b.id).padStart(2, "0") + " · " + b.size + "×" + b.size;
  } else if (state.mode === "daily") {
    $("board-kicker").textContent = "DAILY ROLL · " + b.date + " · " + b.size + "×" + b.size;
  } else {
    $("board-kicker").textContent = "ENDLESS · TUMBLER " + b.round + " · " + b.size + "×" + b.size;
  }
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.teaches;
  $("goal-text").textContent = "TOP FACE " + b.requiredTop;
  $("goal-chip").textContent = String(b.requiredTop);
  if (!state.solved && !(state.st.r === b.goal.r && state.st.c === b.goal.c)) $("goal-line").textContent = "SOCKET WANTS TOP " + b.requiredTop;
  drawNet();
  drawDie();
}

function drawNet() {
  const f = faces(ORIENTS[state.st.o]);
  const cells = [
    ["N", f.north], ["W", f.west], ["TOP", f.top], ["E", f.east], ["S", f.south], ["BTM", f.bottom]
  ];
  $("net").innerHTML = cells.map(([k, v]) => "<div class=\"face " + (k === "TOP" ? "top" : k === "BTM" ? "bottom" : "") + "\"><b>" + k + "</b>" + v + "</div>").join("");
}

// ---------- drawing ----------
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
};

function fitCanvas(cv, cssW, cssH) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  const c = cv.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return c;
}

function drawPipsOnQuad(c, value, quad, color) {
  // quad: [tl, tr, br, bl] in screen coords; bilinear map pip coords
  const [tl, tr, br, bl] = quad;
  const map = (u, v) => {
    const top = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u];
    const bot = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u];
    return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
  };
  const edge = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
  const rad = Math.max(1.6, edge * 0.075);
  for (const [px, py] of PIPS[value]) {
    const [x, y] = map(0.5 + px * 0.26, 0.5 + py * 0.26);
    c.beginPath();
    c.arc(x, y, rad, 0, Math.PI * 2);
    c.fillStyle = value === 1 || value === 4 ? "#b3262f" : color;
    c.fill();
  }
}

// Draw an isometric projected die centered at (cx, cy) with size s.
function drawIsoDie(c, cx, cy, s, o, opts = {}) {
  const f = faces(o);
  const w = s, h = s * 0.5, d = s * 0.62;
  const T = [cx, cy - h - d * 0.5];
  const R = [cx + w, cy - d * 0.5];
  const B = [cx, cy + h - d * 0.5];
  const L = [cx - w, cy - d * 0.5];
  const Lb = [L[0], L[1] + d];
  const Bb = [B[0], B[1] + d];
  const Rb = [R[0], R[1] + d];
  // shadow
  c.save();
  c.fillStyle = "rgba(0,0,0,0.38)";
  c.beginPath();
  c.ellipse(cx + s * 0.12, Bb[1] + s * 0.06, s * 1.05, s * 0.28, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  const poly = (pts, fill, stroke) => {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = Math.max(1, s * 0.035);
    c.strokeStyle = stroke;
    c.stroke();
  };
  // top face: T R B L
  poly([T, R, B, L], opts.topFill || "#f3e9d6", "#8f8472");
  // left/front face (south): L B Bb Lb
  poly([L, B, Bb, Lb], "#d9ccb4", "#8f8472");
  // right face (east): B R Rb Bb
  poly([B, R, Rb, Bb], "#bfb198", "#8f8472");
  // brushed aluminum edge highlight
  c.strokeStyle = "rgba(216,222,230,0.9)";
  c.lineWidth = Math.max(1, s * 0.03);
  c.beginPath(); c.moveTo(T[0], T[1]); c.lineTo(R[0], R[1]); c.stroke();
  drawPipsOnQuad(c, f.top, [T, R, B, L], "#1d1916");
  drawPipsOnQuad(c, f.south, [L, B, Bb, Lb], "#1d1916");
  drawPipsOnQuad(c, f.east, [B, R, Rb, Bb], "#1d1916");
}

function drawDie() {
  if (!state.st) return;
  const rect = dieCanvas.getBoundingClientRect();
  const W = Math.max(120, rect.width || 260);
  const H = Math.round(W * (220 / 260));
  const c = fitCanvas(dieCanvas, W, H);
  const s = Math.min(W, H) * 0.27;
  drawIsoDie(c, W / 2, H / 2 + s * 0.2, s, ORIENTS[state.st.o]);
  c.font = "600 " + Math.max(9, W * 0.045) + "px monospace";
  c.fillStyle = "#d8dee6";
  c.textAlign = "left";
  c.fillText("TOP " + currentTop(), 8, 16);
  c.textAlign = "right";
  c.fillStyle = "#a8988a";
  c.fillText("FRONT " + faces(ORIENTS[state.st.o]).south + " · RIGHT " + faces(ORIENTS[state.st.o]).east, W - 8, 16);
}

function geometry() {
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(200, rect.width || 720);
  const size = state.board.size;
  const pad = Math.max(18, W * 0.045);
  const cell = (W - pad * 2) / size;
  const H = W; // square table
  return { W, H, pad, cell, size };
}

function cellCenter(g, r, c) {
  return [g.pad + (c + 0.5) * g.cell, g.pad + (r + 0.5) * g.cell];
}

function draw() {
  if (!state.board) return;
  const b = state.board;
  const g = geometry();
  fitCanvas(canvas, g.W, g.H);
  const c = ctx;
  // aluminum frame
  const frame = c.createLinearGradient(0, 0, g.W, g.H);
  frame.addColorStop(0, "#eef2f6");
  frame.addColorStop(0.5, "#aeb7c2");
  frame.addColorStop(1, "#d8dee6");
  c.fillStyle = frame;
  c.fillRect(0, 0, g.W, g.H);
  // brushed lines
  c.strokeStyle = "rgba(255,255,255,0.25)";
  c.lineWidth = 1;
  for (let x = 0; x < g.W; x += 3) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, g.H); c.stroke(); }
  // corner screws
  const sr = Math.max(3, g.pad * 0.18);
  for (const [sx, sy] of [[g.pad * 0.45, g.pad * 0.45], [g.W - g.pad * 0.45, g.pad * 0.45], [g.pad * 0.45, g.H - g.pad * 0.45], [g.W - g.pad * 0.45, g.H - g.pad * 0.45]]) {
    c.beginPath(); c.arc(sx, sy, sr, 0, Math.PI * 2); c.fillStyle = "#7d8792"; c.fill();
    c.strokeStyle = "#4d555e"; c.lineWidth = 1; c.beginPath(); c.moveTo(sx - sr * 0.6, sy); c.lineTo(sx + sr * 0.6, sy); c.stroke();
  }
  // walnut table
  const inset = g.pad * 0.55;
  const wood = c.createLinearGradient(0, inset, 0, g.H - inset);
  wood.addColorStop(0, "#6a4a3a");
  wood.addColorStop(1, "#4b332a");
  c.fillStyle = wood;
  c.fillRect(inset, inset, g.W - inset * 2, g.H - inset * 2);
  // grain
  c.save();
  c.beginPath(); c.rect(inset, inset, g.W - inset * 2, g.H - inset * 2); c.clip();
  for (let i = 0; i < 46; i++) {
    const y = inset + ((i * 37) % (g.H - inset * 2));
    c.strokeStyle = i % 3 === 0 ? "rgba(30,18,12,0.22)" : "rgba(255,220,180,0.06)";
    c.lineWidth = 1 + (i % 2);
    c.beginPath();
    c.moveTo(inset, y);
    for (let x = inset; x <= g.W - inset; x += 24) c.lineTo(x, y + Math.sin(x * 0.02 + i) * 3);
    c.stroke();
  }
  c.restore();

  const now = performance.now();
  let diePos = [state.st.r, state.st.c];
  let lift = 0;
  if (state.anim) {
    const t = Math.min(1, (now - state.anim.t0) / state.anim.dur);
    const e = 1 - Math.pow(1 - t, 3);
    diePos = [state.anim.from.r + (state.anim.to.r - state.anim.from.r) * e, state.anim.from.c + (state.anim.to.c - state.anim.from.c) * e];
    lift = Math.sin(t * Math.PI) * g.cell * 0.18;
    if (t >= 1) state.anim = null;
  }

  for (let r = 0; r < g.size; r++) {
    for (let cc = 0; cc < g.size; cc++) {
      const x = g.pad + cc * g.cell, y = g.pad + r * g.cell;
      const m = g.cell * 0.06;
      const tile = b.tiles[r][cc];
      const fi = state.fragiles.indexOf(r * g.size + cc);
      const broken = fi >= 0 && (state.st.mask & (1 << fi));
      // inset tile
      c.fillStyle = "rgba(0,0,0,0.28)";
      c.fillRect(x + m, y + m + 2, g.cell - m * 2, g.cell - m * 2);
      if (tile === TILE.BLOCKED) {
        const ag = c.createLinearGradient(x, y, x + g.cell, y + g.cell);
        ag.addColorStop(0, "#e3e8ee"); ag.addColorStop(1, "#a7b1bc");
        c.fillStyle = ag;
        c.fillRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        c.strokeStyle = "rgba(70,80,90,0.35)";
        for (let k = 0; k < g.cell; k += 4) { c.beginPath(); c.moveTo(x + m + k, y + m); c.lineTo(x + m + k, y + g.cell - m); c.stroke(); }
        c.strokeStyle = "#5d6670"; c.lineWidth = 1.5;
        c.strokeRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        // bolt
        c.beginPath(); c.arc(x + g.cell / 2, y + g.cell / 2, g.cell * 0.09, 0, Math.PI * 2);
        c.fillStyle = "#6c7680"; c.fill();
      } else if (tile === TILE.FRAGILE && broken) {
        c.fillStyle = "#140f0d";
        c.fillRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        c.strokeStyle = "#3a2a22"; c.lineWidth = 1;
        c.strokeRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        c.strokeStyle = "#5c4033";
        c.beginPath();
        c.moveTo(x + g.cell * 0.2, y + g.cell * 0.3); c.lineTo(x + g.cell * 0.45, y + g.cell * 0.55); c.lineTo(x + g.cell * 0.3, y + g.cell * 0.8);
        c.moveTo(x + g.cell * 0.8, y + g.cell * 0.25); c.lineTo(x + g.cell * 0.6, y + g.cell * 0.5); c.lineTo(x + g.cell * 0.78, y + g.cell * 0.75);
        c.stroke();
      } else {
        const tg = c.createLinearGradient(x, y, x, y + g.cell);
        tg.addColorStop(0, tile === TILE.FRAGILE ? "#7d5844" : "#75513f");
        tg.addColorStop(1, tile === TILE.FRAGILE ? "#5a3d2f" : "#5c4033");
        c.fillStyle = tg;
        c.fillRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        c.strokeStyle = "rgba(216,222,230,0.22)";
        c.lineWidth = 1;
        c.strokeRect(x + m, y + m, g.cell - m * 2, g.cell - m * 2);
        if (tile === TILE.FRAGILE) {
          c.strokeStyle = "rgba(20,12,8,0.75)";
          c.lineWidth = Math.max(1, g.cell * 0.025);
          c.beginPath();
          c.moveTo(x + g.cell * 0.18, y + g.cell * 0.22);
          c.lineTo(x + g.cell * 0.42, y + g.cell * 0.4);
          c.lineTo(x + g.cell * 0.36, y + g.cell * 0.62);
          c.lineTo(x + g.cell * 0.62, y + g.cell * 0.8);
          c.moveTo(x + g.cell * 0.42, y + g.cell * 0.4);
          c.lineTo(x + g.cell * 0.7, y + g.cell * 0.3);
          c.stroke();
          // brass corner ticks marking fragile
          c.fillStyle = "#c9a15a";
          c.fillRect(x + m, y + m, g.cell * 0.12, 2);
          c.fillRect(x + g.cell - m - g.cell * 0.12, y + g.cell - m - 2, g.cell * 0.12, 2);
        }
      }
      // start marker
      if (r === b.start.r && cc === b.start.c) {
        c.strokeStyle = "rgba(216,222,230,0.55)";
        c.setLineDash([3, 3]);
        c.lineWidth = 1.2;
        c.strokeRect(x + m + 3, y + m + 3, g.cell - m * 2 - 6, g.cell - m * 2 - 6);
        c.setLineDash([]);
      }
    }
  }

  // goal socket
  {
    const [gx, gy] = cellCenter(g, b.goal.r, b.goal.c);
    const rad = g.cell * 0.4;
    c.save();
    c.beginPath(); c.arc(gx, gy, rad, 0, Math.PI * 2);
    c.fillStyle = "#2a1214"; c.fill();
    c.lineWidth = Math.max(3, g.cell * 0.07);
    c.strokeStyle = "#e63946"; c.stroke();
    c.beginPath(); c.arc(gx, gy, rad * 0.78, 0, Math.PI * 2);
    c.strokeStyle = "rgba(230,57,70,0.45)"; c.lineWidth = 1.5; c.stroke();
    c.restore();
    // required top face pip badge at socket corner
    const bx = gx + rad * 0.78, by = gy - rad * 0.78;
    const bs = g.cell * 0.34;
    c.fillStyle = "#f3e9d6";
    c.fillRect(bx - bs / 2, by - bs / 2, bs, bs);
    c.strokeStyle = "#e63946"; c.lineWidth = 2;
    c.strokeRect(bx - bs / 2, by - bs / 2, bs, bs);
    drawPipsOnQuad(c, b.requiredTop, [[bx - bs / 2, by - bs / 2], [bx + bs / 2, by - bs / 2], [bx + bs / 2, by + bs / 2], [bx - bs / 2, by + bs / 2]], "#1d1916");
  }

  // hint arrow
  if (state.hint && !state.solved) {
    const [hx, hy] = cellCenter(g, state.st.r, state.st.c);
    const v = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[state.hint];
    const len = g.cell * 0.95;
    c.save();
    c.strokeStyle = "#c9a15a"; c.fillStyle = "#c9a15a"; c.lineWidth = Math.max(3, g.cell * 0.06);
    c.beginPath(); c.moveTo(hx + v[0] * g.cell * 0.3, hy + v[1] * g.cell * 0.3); c.lineTo(hx + v[0] * len, hy + v[1] * len); c.stroke();
    const tx = hx + v[0] * (len + g.cell * 0.12), ty = hy + v[1] * (len + g.cell * 0.12);
    c.beginPath();
    c.moveTo(tx, ty);
    c.lineTo(tx - v[0] * g.cell * 0.18 - v[1] * g.cell * 0.12, ty - v[1] * g.cell * 0.18 - v[0] * g.cell * 0.12);
    c.lineTo(tx - v[0] * g.cell * 0.18 + v[1] * g.cell * 0.12, ty - v[1] * g.cell * 0.18 + v[0] * g.cell * 0.12);
    c.closePath(); c.fill();
    c.restore();
  }

  // die
  {
    const [dx, dy] = cellCenter(g, diePos[0], diePos[1]);
    const s = g.cell * 0.37;
    drawIsoDie(c, dx, dy + s * 0.25 - lift, s, ORIENTS[state.anim ? state.anim.to.o : state.st.o], state.solved ? { topFill: "#f7e3b0" } : {});
  }
}

function loop() {
  draw();
  if (state.anim) requestAnimationFrame(loop);
}

// ---------- input ----------
document.querySelectorAll(".dbtn").forEach((b) => b.addEventListener("click", () => doTumble(b.dataset.dir)));
window.addEventListener("keydown", (e) => {
  const map = { ArrowUp: "N", ArrowDown: "S", ArrowLeft: "W", ArrowRight: "E", w: "N", s: "S", a: "W", d: "E", W: "N", S: "S", A: "W", D: "E" };
  if (map[e.key]) { e.preventDefault(); doTumble(map[e.key]); }
  else if (e.key === "z" || e.key === "Z") undo();
  else if (e.key === "r" || e.key === "R") loadBoard();
  else if (e.key === "h" || e.key === "H") showHint();
});
let touchStart = null;
canvas.addEventListener("pointerdown", (e) => { touchStart = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 18) {
    // tap a neighboring cell to roll toward it
    const rect = canvas.getBoundingClientRect();
    const g = geometry();
    const scale = g.W / rect.width;
    const x = (e.clientX - rect.left) * scale, y = (e.clientY - rect.top) * scale;
    const cc = Math.floor((x - g.pad) / g.cell), r = Math.floor((y - g.pad) / g.cell);
    const dr = r - state.st.r, dc = cc - state.st.c;
    if (Math.abs(dr) + Math.abs(dc) === 1) doTumble(dr === -1 ? "N" : dr === 1 ? "S" : dc === 1 ? "E" : "W");
    return;
  }
  doTumble(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "E" : "W") : (dy > 0 ? "S" : "N"));
});

$("btn-undo").onclick = undo;
$("btn-reset").onclick = () => loadBoard();
$("btn-hint").onclick = showHint;
$("btn-next-round").onclick = () => { state.round += 1; $("btn-next-round").hidden = true; loadBoard(); };
document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => { state.mode = m.dataset.mode; loadBoard(); }));
function syncMute() {
  const muted = audio.isMuted();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
}
$("btn-mute").onclick = () => { audio.toggleMute(); syncMute(); };
$("btn-share").onclick = async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY ROLL CARD"; }, 1200); } catch {}
};
window.addEventListener("resize", () => { draw(); drawDie(); });

syncMute();
loadBoard();
refreshState();

window.__CUBEROLL__ = {
  state,
  loadBoard,
  doTumble,
  applySolutionSteps(n) {
    const path = hintFrom(state.board, state.st) || [];
    for (let i = 0; i < n && i < path.length; i++) doTumble(path[i]);
    state.anim = null;
    draw();
  },
  showHint,
  snapshot() {
    return { mode: state.mode, key: state.board.key, par: state.board.par, moves: state.moves.length, top: currentTop(), solved: state.solved, size: state.board.size };
  }
};
window.__FORGE_SMOKE__ = () => {
  const b = state.board;
  const rep = replayMoves(b, b.solution);
  return { ok: !!b && rep.solved && b.par >= 5 && b.par <= 12, par: b.par, size: b.size };
};
