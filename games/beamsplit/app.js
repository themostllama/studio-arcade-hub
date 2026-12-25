import {
  CAMPAIGN,
  DX,
  DY,
  applySolution,
  buildDailyShareCard,
  cloneCells,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  hintRotation,
  isRotatable,
  scoreRun,
  traceBeams,
  utcDateKey
} from "./shared/optics.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("collider");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "beamsplit_muted", masterGain: 0.6 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const TEAL = "#14f1d9";
const AMBER = "#ffb703";
const CRIMSON = "#ff3355";
const polColor = (p) => (p === "H" ? TEAL : AMBER);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "optics",
  date: utcDateKey(),
  board: null,
  cells: null,
  history: [],
  moves: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  hint: null,
  solved: false,
  submitted: false,
  startedAt: performance.now(),
  cursor: null,
  shareText: "",
  pulse: 0
};
try { state.localStars = JSON.parse(localStorage.getItem("beamsplit_stars") || "{}"); } catch { state.localStars = {}; }
try { state.endlessBest = Number(localStorage.getItem("beamsplit_endless") || 0); } catch { state.endlessBest = 0; }

// ---------- procedural collider audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function mountClick(o = 0) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  // crisp mechanical detent: short noise tick + tiny metallic ping
  const len = Math.floor(c.sampleRate * 0.035);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
  const src = c.createBufferSource();
  src.buffer = buf;
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 1800;
  const g = c.createGain();
  g.gain.value = 0.5;
  src.connect(hp).connect(g).connect(c.destination);
  src.start(now);
  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(o ? 1480 : 1860, now);
  osc.frequency.exponentialRampToValueAtTime(o ? 900 : 1200, now + 0.06);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, now);
  og.gain.exponentialRampToValueAtTime(0.18, now + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
  osc.connect(og).connect(c.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}
function lockHum() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  // resonant laser lock-in: detuned sine pair swelling into a fifth, with slow shimmer
  [[110, 0.22], [110.8, 0.18], [165, 0.12], [220, 0.08], [330.5, 0.05]].forEach(([f, peak], i) => {
    const o = c.createOscillator();
    o.type = i < 2 ? "sawtooth" : "sine";
    o.frequency.setValueAtTime(f * 0.94, now);
    o.frequency.exponentialRampToValueAtTime(f, now + 0.35);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, now);
    lp.frequency.exponentialRampToValueAtTime(1800, now + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.25);
    g.gain.setValueAtTime(peak, now + 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
    o.connect(lp).connect(g).connect(c.destination);
    o.start(now);
    o.stop(now + 1.9);
  });
}
function conflictBuzz() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator();
  o.type = "square";
  o.frequency.setValueAtTime(140, now);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  o.connect(g).connect(c.destination);
  o.start(now);
  o.stop(now + 0.18);
}

// ---------- board loading ----------
function currentBoard() {
  if (state.mode === "daily") return getDailyBoard(state.date);
  if (state.mode === "endless") return getEndlessBoard(state.round, state.seed);
  return getCampaignBoard(state.levelId);
}

function loadBoard() {
  state.board = currentBoard();
  state.cells = cloneCells(state.board.cells);
  state.history = [];
  state.moves = 0;
  state.hint = null;
  state.solved = false;
  state.submitted = false;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  log("Loaded " + state.board.name + " · par " + state.board.par + ".");
  renderAll();
}

function log(msg) {
  const ol = $("run-log");
  const li = document.createElement("li");
  li.textContent = msg;
  ol.prepend(li);
  while (ol.children.length > 6) ol.lastChild.remove();
}

function rotate(x, y, record = true) {
  const cell = state.cells[y] && state.cells[y][x];
  if (!isRotatable(cell) || state.solved) return false;
  const before = traceBeams(state.cells).conflicts.length;
  cell.o = 1 - cell.o;
  if (record) {
    state.history.push({ x, y });
    state.moves++;
  }
  state.hint = null;
  mountClick(cell.o);
  const t = traceBeams(state.cells);
  if (t.conflicts.length > before) conflictBuzz();
  if (t.solved) onSolved();
  renderAll();
  return true;
}

function undo() {
  if (!state.history.length || state.solved) return;
  const m = state.history.pop();
  state.cells[m.y][m.x].o = 1 - state.cells[m.y][m.x].o;
  state.moves = Math.max(0, state.moves - 1);
  mountClick(state.cells[m.y][m.x].o);
  renderAll();
}

function reset() {
  state.cells = cloneCells(state.board.cells);
  state.history = [];
  state.moves = 0;
  state.solved = false;
  state.submitted = false;
  state.hint = null;
  $("banner").hidden = true;
  log("Collider reset.");
  renderAll();
}

function showHint() {
  if (state.solved) return;
  const h = hintRotation(state.cells);
  state.hint = h;
  if (h) log("Hint: rotate the mount at " + String.fromCharCode(65 + h.y) + (h.x + 1) + ".");
  else log("Layout matches the recorded solution but is not locked — reset to retry.");
  renderAll();
}

async function onSolved() {
  state.solved = true;
  lockHum();
  const scoring = scoreRun(state.board, state.moves, performance.now() - state.startedAt);
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = "LOCK-IN · " + "◆".repeat(scoring.stars) + "◇".repeat(3 - scoring.stars) + " · " + state.moves + " ROT / PAR " + state.board.par;
  log("Lock-in confirmed on " + state.board.name + ".");
  state.localStars[state.board.key] = Math.max(state.localStars[state.board.key] || 0, scoring.stars);
  try { localStorage.setItem("beamsplit_stars", JSON.stringify(state.localStars)); } catch {}
  if (state.mode === "daily") {
    state.shareText = buildDailyShareCard(state.date, state.board, state.moves, state.progress.streak || 0);
    $("share-card").textContent = state.shareText;
  }
  if (state.mode === "endless") {
    state.endlessBest = Math.max(state.endlessBest || 0, state.round);
    try { localStorage.setItem("beamsplit_endless", String(state.endlessBest)); } catch {}
    $("btn-next-round").hidden = false;
  }
  if (state.submitted) return;
  state.submitted = true;
  try {
    const res = await fetch("/api/solve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        beamlineId: state.levelId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        moves: state.history,
        timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) {
        state.shareText = data.shareCard;
        $("share-card").textContent = data.shareCard;
      }
      renderHud();
    }
  } catch {}
}

// ---------- rendering ----------
function fitCanvas() {
  const wrap = canvas.parentElement;
  const mobile = window.innerWidth <= 860;
  const side = mobile ? Math.min(356, wrap.clientWidth) : Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.max(240, side);
  canvas.style.width = px + "px";
  canvas.style.height = px + "px";
  canvas.width = Math.round(px * dpr);
  canvas.height = Math.round(px * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return px;
}

function draw() {
  const px = parseFloat(canvas.style.width) || fitCanvas();
  const n = state.cells.length;
  const pad = px * 0.07;
  const cell = (px - pad * 2) / n;
  const X = (x) => pad + x * cell;
  const Y = (y) => pad + y * cell;
  const C = (x) => pad + (x + 0.5) * cell;
  ctx.clearRect(0, 0, px, px);
  ctx.fillStyle = "#070b0f";
  ctx.fillRect(0, 0, px, px);

  // schematic frame ticks
  ctx.strokeStyle = "rgba(20,241,217,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad - 8, pad - 8, cell * n + 16, cell * n + 16);
  ctx.fillStyle = "rgba(127,147,161,0.9)";
  ctx.font = Math.max(8, cell * 0.22) + "px Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < n; i++) {
    ctx.fillText(String(i + 1), C(i), pad - 8 - cell * 0.22);
    ctx.fillText(String.fromCharCode(65 + i), pad - 8 - cell * 0.26, C(i));
  }

  // grid
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    ctx.fillStyle = (x + y) % 2 ? "#0a1016" : "#0c131a";
    ctx.fillRect(X(x) + 1, Y(y) + 1, cell - 2, cell - 2);
    ctx.strokeStyle = "rgba(120,170,190,0.16)";
    ctx.strokeRect(X(x) + 0.5, Y(y) + 0.5, cell, cell);
    // corner ticks
    ctx.fillStyle = "rgba(20,241,217,0.35)";
    ctx.fillRect(X(x), Y(y), 2, 2);
  }

  const trace = traceBeams(state.cells);

  // beams
  const drawSegs = (width, alpha, glow) => {
    for (const s of trace.segments) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = polColor(s.pol);
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      if (glow) { ctx.shadowColor = polColor(s.pol); ctx.shadowBlur = glow; }
      if (s.pol === "V") ctx.setLineDash([cell * 0.22, cell * 0.1]);
      ctx.beginPath();
      ctx.moveTo(pad + (s.x1 + 0.5) * cell, pad + (s.y1 + 0.5) * cell);
      ctx.lineTo(pad + (s.x2 + 0.5) * cell, pad + (s.y2 + 0.5) * cell);
      ctx.stroke();
      ctx.restore();
    }
  };
  drawSegs(cell * 0.26, 0.18, cell * 0.5);
  drawSegs(Math.max(2, cell * 0.07), 0.95, cell * 0.25);

  // components
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = state.cells[y][x];
    const cx = C(x), cy = C(y);
    const r = cell * 0.36;
    if (c.t === "wall") {
      ctx.fillStyle = "#1a232c";
      ctx.fillRect(X(x) + cell * 0.18, Y(y) + cell * 0.18, cell * 0.64, cell * 0.64);
      ctx.strokeStyle = "rgba(127,147,161,0.7)";
      ctx.lineWidth = 1;
      ctx.strokeRect(X(x) + cell * 0.18, Y(y) + cell * 0.18, cell * 0.64, cell * 0.64);
      ctx.beginPath();
      ctx.moveTo(X(x) + cell * 0.18, Y(y) + cell * 0.82);
      ctx.lineTo(X(x) + cell * 0.82, Y(y) + cell * 0.18);
      ctx.stroke();
    } else if (c.t === "emitter") {
      const col = polColor(c.pol);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((c.dir * Math.PI) / 2);
      ctx.fillStyle = "#0b1117";
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fillRect(-r, -r * 0.7, r * 1.3, r * 1.4);
      ctx.strokeRect(-r, -r * 0.7, r * 1.3, r * 1.4);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(r * 0.3, -r * 0.45);
      ctx.lineTo(r * 0.95, 0);
      ctx.lineTo(r * 0.3, r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#04110f";
      ctx.font = "bold " + Math.max(8, cell * 0.22) + "px Menlo, Consolas, monospace";
      ctx.fillStyle = col;
      ctx.fillText(c.pol, cx - DX[c.dir] * r * 0.35, cy - DY[c.dir] * r * 0.35);
    } else if (c.t === "mirror") {
      // optical mount ring + mirror plate
      ctx.strokeStyle = "rgba(215,227,234,0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.05, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#e6f1f5";
      ctx.lineWidth = Math.max(2.5, cell * 0.08);
      ctx.lineCap = "round";
      ctx.beginPath();
      if (c.o === 0) { ctx.moveTo(cx - r * 0.75, cy + r * 0.75); ctx.lineTo(cx + r * 0.75, cy - r * 0.75); }
      else { ctx.moveTo(cx - r * 0.75, cy - r * 0.75); ctx.lineTo(cx + r * 0.75, cy + r * 0.75); }
      ctx.stroke();
      // rotation grip ticks
      ctx.fillStyle = "rgba(255,183,3,0.8)";
      ctx.fillRect(cx - 1.5, cy - r * 1.25, 3, 3);
    } else if (c.t === "splitter") {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "rgba(20,241,217,0.08)";
      ctx.strokeStyle = "#bfeee8";
      ctx.lineWidth = 1.5;
      ctx.fillRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
      ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
      ctx.restore();
      // diagonal interface + branch indicator
      ctx.strokeStyle = TEAL;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (c.o === 0) { ctx.moveTo(cx - r * 0.7, cy - r * 0.7); ctx.lineTo(cx + r * 0.7, cy + r * 0.7); }
      else { ctx.moveTo(cx - r * 0.7, cy + r * 0.7); ctx.lineTo(cx + r * 0.7, cy - r * 0.7); }
      ctx.stroke();
      // branch-side glyph drawn inside the cube: small corner tick, no text spilling into neighbours
      ctx.fillStyle = AMBER;
      const gx = c.o === 0 ? cx + r * 0.42 : cx - r * 0.42;
      ctx.beginPath();
      ctx.arc(gx, cy + r * 0.42, Math.max(1.5, cell * 0.045), 0, Math.PI * 2);
      ctx.fill();
    } else if (c.t === "filter") {
      const col = c.o === 0 ? TEAL : AMBER;
      ctx.fillStyle = "#0b1117";
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath();
        if (c.o === 0) { ctx.moveTo(cx - r * 0.8, cy + k * r * 0.36); ctx.lineTo(cx + r * 0.8, cy + k * r * 0.36); }
        else { ctx.moveTo(cx + k * r * 0.36, cy - r * 0.8); ctx.lineTo(cx + k * r * 0.36, cy + r * 0.8); }
        ctx.stroke();
      }
    } else if (c.t === "receiver") {
      const rs = trace.receivers.find((q) => q.x === x && q.y === y);
      const col = rs && rs.wrong ? CRIMSON : polColor(c.pol);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      if (rs && rs.lit) { ctx.shadowColor = col; ctx.shadowBlur = cell * 0.5; }
      ctx.fillStyle = rs && rs.lit ? col : rs && rs.wrong ? "rgba(255,51,85,0.35)" : "rgba(255,255,255,0.03)";
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fillRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      ctx.restore();
      ctx.fillStyle = rs && rs.lit ? "#04110f" : col;
      ctx.font = "bold " + Math.max(8, cell * 0.24) + "px Menlo, Consolas, monospace";
      ctx.fillText(c.pol, cx, cy + 1);
    }
    if (isRotatable(c)) {
      // small mount corner brackets to signal "tap to rotate"
      ctx.strokeStyle = "rgba(255,183,3,0.55)";
      ctx.lineWidth = 1;
      const b = cell * 0.1, m = cell * 0.06;
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const px0 = cx + sx * (cell * 0.5 - m), py0 = cy + sy * (cell * 0.5 - m);
        ctx.beginPath();
        ctx.moveTo(px0 - sx * b, py0);
        ctx.lineTo(px0, py0);
        ctx.lineTo(px0, py0 - sy * b);
        ctx.stroke();
      }
    }
  }

  // conflict markers
  for (const k of trace.conflicts) {
    ctx.strokeStyle = CRIMSON;
    ctx.lineWidth = 2;
    ctx.strokeRect(X(k.x) + 2, Y(k.y) + 2, cell - 4, cell - 4);
  }

  if (state.hint) {
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(X(state.hint.x) + 3, Y(state.hint.y) + 3, cell - 6, cell - 6);
    ctx.setLineDash([]);
  }
  if (state.cursor) {
    ctx.strokeStyle = "rgba(215,227,234,0.8)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(X(state.cursor.x) + 2, Y(state.cursor.y) + 2, cell - 4, cell - 4);
  }
  return trace;
}

function renderHud() {
  const b = state.board;
  const t = traceBeams(state.cells);
  $("board-kicker").textContent = (state.mode === "campaign" ? "BEAMLINE " + String(b.id).padStart(2, "0") : state.mode === "daily" ? "DAILY COLLIDER" : "ENDLESS COLLIDER " + String(state.round).padStart(2, "0")) + " · " + b.size + "×" + b.size;
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.teaches;
  $("move-readout").textContent = "ROT " + state.moves + " / PAR " + b.par;
  $("stat-locked").textContent = t.lit + " / " + t.total;
  $("stat-locked").classList.toggle("ok", t.lit === t.total && t.total > 0);
  $("stat-conflicts").textContent = String(t.conflicts.length);
  $("stat-conflicts").classList.toggle("hot", t.conflicts.length > 0);
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(b.par);
  $("revision-pill").textContent = "REV " + state.revision;
  $("status-mode").textContent = "MODE " + state.mode.toUpperCase();
  $("status-grid").textContent = "GRID " + b.size + "×" + b.size;
  $("status-seed").textContent = "SEED " + (state.mode === "daily" ? state.date : state.mode === "endless" ? state.seed + "/" + state.round : "BL-" + String(b.id).padStart(2, "0"));
  $("status-lock").textContent = state.solved ? "BEAM STATUS: LOCK-IN" : t.conflicts.length ? "BEAM STATUS: POLARIZATION CONFLICT" : "BEAM STATUS: ROUTING";
  $("status-lock").classList.toggle("locked", state.solved);

  const rl = $("receiver-list");
  rl.innerHTML = "";
  t.receivers.forEach((r, i) => {
    const li = document.createElement("li");
    const a = document.createElement("span");
    a.textContent = "RX-" + String(i + 1).padStart(2, "0") + " " + String.fromCharCode(65 + r.x) + (r.y + 1);
    a.className = r.pol === "H" ? "h" : "v";
    const s = document.createElement("span");
    s.textContent = r.wrong ? "CONFLICT" : r.lit ? "LOCKED " + r.pol : "DARK " + r.pol;
    if (r.wrong) s.className = "bad";
    else if (r.lit) s.className = r.pol === "H" ? "h" : "v";
    li.append(a, s);
    rl.append(li);
  });

  const ll = $("level-list");
  ll.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    if (state.mode === "campaign" && c.id === state.levelId) btn.className = "active";
    const stars = state.localStars["campaign:" + c.id] || 0;
    btn.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span></span><span class="stars">' + (stars ? "◆".repeat(stars) : "◇") + "</span>";
    btn.children[1].textContent = c.name;
    btn.addEventListener("click", () => { state.levelId = c.id; if (state.mode !== "campaign") setMode("campaign"); else loadBoard(); });
    li.append(btn);
    ll.append(li);
  }
  $("daily-date").textContent = state.date;
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  $("endless-round").textContent = "COLLIDER " + String(state.round).padStart(2, "0");
  $("endless-best").textContent = "LOCKED " + (state.endlessBest || 0);
}

function renderAll() {
  fitCanvas();
  draw();
  renderHud();
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "endless") $("btn-next-round").hidden = true;
  loadBoard();
}

// ---------- input ----------
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = rect.width;
  const n = state.cells.length;
  const pad = px * 0.07;
  const cell = (px - pad * 2) / n;
  const x = Math.floor((ev.clientX - rect.left - pad) / cell);
  const y = Math.floor((ev.clientY - rect.top - pad) / cell);
  if (x < 0 || y < 0 || x >= n || y >= n) return null;
  return { x, y };
}
canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  const c = cellFromEvent(ev);
  if (!c) return;
  state.cursor = c;
  if (!rotate(c.x, c.y)) renderAll();
});
window.addEventListener("keydown", (ev) => {
  const n = state.cells.length;
  if (!state.cursor) state.cursor = { x: Math.floor(n / 2), y: Math.floor(n / 2) };
  const k = ev.key;
  if (k === "ArrowLeft") state.cursor.x = Math.max(0, state.cursor.x - 1);
  else if (k === "ArrowRight") state.cursor.x = Math.min(n - 1, state.cursor.x + 1);
  else if (k === "ArrowUp") state.cursor.y = Math.max(0, state.cursor.y - 1);
  else if (k === "ArrowDown") state.cursor.y = Math.min(n - 1, state.cursor.y + 1);
  else if (k === " " || k === "Enter") rotate(state.cursor.x, state.cursor.y);
  else if (k === "u" || k === "U") undo();
  else if (k === "r" || k === "R") reset();
  else if (k === "h" || k === "H") showHint();
  else return;
  ev.preventDefault();
  renderAll();
});

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", reset);
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", () => { state.round = Math.min(99, state.round + 1); $("btn-next-round").hidden = true; loadBoard(); });
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});
window.addEventListener("resize", () => renderAll());

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
      for (const l of data.levels || []) state.localStars[l.levelId] = Math.max(state.localStars[l.levelId] || 0, l.stars || 0);
    }
  } catch {}
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__BEAMSPLIT__ = {
  state,
  setMode,
  loadBoard,
  rotate,
  showHint,
  solveWithSolution() {
    state.cells = applySolution(state.cells, state.board.solution.map((s) => ({ ...s })));
    // applySolution uses sol stored on cells; ensure
    for (const s of state.board.solution) state.history.push({ x: s.x, y: s.y });
    state.moves += state.board.solution.length;
    if (traceBeams(state.cells).solved) { state.solved = true; onSolved(); }
    renderAll();
  },
  applySolutionSteps(k) {
    const pending = state.board.solution.filter((s) => state.cells[s.y][s.x].o !== state.cells[s.y][s.x].sol);
    for (const s of pending.slice(0, k)) rotate(s.x, s.y);
    renderAll();
  },
  trace: () => traceBeams(state.cells)
};

window.__FORGE_SMOKE__ = async () => {
  const before = state.moves;
  const rot = [];
  for (let y = 0; y < state.cells.length; y++) for (let x = 0; x < state.cells.length; x++) if (isRotatable(state.cells[y][x])) rot.push({ x, y });
  if (rot[0]) rotate(rot[0].x, rot[0].y);
  const moved = state.moves === before + 1 || state.solved;
  reset();
  state.cells = applySolution(state.cells, state.board.solution);
  const solved = traceBeams(state.cells).solved;
  renderAll();
  reset();
  return { ok: moved && solved, moved, solved };
};

boot();
