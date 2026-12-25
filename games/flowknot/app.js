import {
  CAMPAIGN,
  buildDailyShareCard,
  evaluateBoard,
  getCampaignDistrict,
  getDailyPuzzle,
  getEndlessPuzzle,
  lineConnected,
  scoreBoard,
  utcDateKey
} from "./shared/flow.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "flowknot_muted", masterGain: 0.5 });
audio.attachAutoUnlock();

const PAPER = "#f5f2eb";
const INK = "#16181c";

const state = {
  mode: "campaign",
  districtId: 1,
  round: 1,
  seed: "network",
  date: utcDateKey(),
  puzzle: null,
  paths: [],
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  moves: 0,
  hints: 0,
  history: [],
  startedAt: performance.now(),
  elapsed: 0,
  solved: false,
  shareText: "",
  drag: null,
  bells: 0
};

const $ = (id) => document.getElementById(id);

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

// ---------- procedural transit audio ----------
let actx = null;
function ac() {
  if (!actx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    actx = new C();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}

// Soft transit-card tap: short band-passed tick like a card touching a reader.
function tapSound(step = 0) {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.035);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800 + (step % 5) * 160;
  bp.Q.value = 2.2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(0.22, now + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
  src.connect(bp).connect(g).connect(c.destination);
  src.start(now);
  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(520 + (step % 5) * 40, now);
  const og = c.createGain();
  og.gain.setValueAtTime(0.05, now);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
  osc.connect(og).connect(c.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}

function bell(freq, when, dur = 0.55, gain = 0.16) {
  const c = ac();
  if (!c) return;
  for (const [mult, amp] of [[1, 1], [2.76, 0.35], [5.4, 0.12]]) {
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.value = freq * mult;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain * amp, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(c.destination);
    o.start(when);
    o.stop(when + dur + 0.02);
  }
}

// Rising station-bell melody: each newly linked line adds a higher departure chime.
const BELL_SCALE = [659.25, 783.99, 880.0, 987.77, 1174.66, 1318.51, 1567.98];
function stationBell(count) {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const i = Math.max(0, Math.min(BELL_SCALE.length - 1, count - 1));
  const t = c.currentTime;
  bell(BELL_SCALE[i], t, 0.5);
  bell(BELL_SCALE[Math.min(BELL_SCALE.length - 1, i + 2)], t + 0.11, 0.6, 0.13);
}

function arrivalChime() {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  [0, 1, 2, 4, 5].forEach((n, i) => bell(BELL_SCALE[n], t + i * 0.12, 0.8, 0.14));
}

// ---------- puzzle loading ----------
function localPuzzle() {
  if (state.mode === "daily") return getDailyPuzzle(state.date);
  if (state.mode === "endless") return getEndlessPuzzle(state.round, state.seed);
  return getCampaignDistrict(state.districtId);
}

async function fetchPuzzle() {
  const q = new URLSearchParams({ mode: state.mode, id: String(state.districtId), date: state.date, round: String(state.round), seed: state.seed });
  try {
    const { res, data } = await api("/api/puzzle?" + q.toString());
    if (res.ok && data.puzzle) {
      if (typeof data.revision === "number") state.revision = data.revision;
      return data.puzzle;
    }
  } catch {}
  return localPuzzle();
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state?date=" + state.date);
    if (typeof data.revision === "number") state.revision = data.revision;
    state.progress = data;
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
}

function starsFor(levelId) {
  const lv = (state.progress.levels || []).find((l) => l.levelId === levelId);
  return lv ? lv.stars || 0 : 0;
}

function renderDistricts() {
  const ol = $("district-list");
  ol.innerHTML = "";
  for (const d of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const stars = starsFor("campaign:" + d.id);
    b.className = d.id === state.districtId && state.mode === "campaign" ? "active" : "";
    b.innerHTML = '<span class="num">' + String(d.id).padStart(2, "0") + '</span><span class="name">' + d.name + '</span><span class="stars">' + "★".repeat(stars) + "☆".repeat(3 - stars) + "</span>";
    b.addEventListener("click", () => {
      state.mode = "campaign";
      state.districtId = d.id;
      syncModes();
      loadPuzzle();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function syncModes() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  }
  if (state.mode === "endless") {
    $("endless-round").textContent = "NETWORK " + String(state.round).padStart(2, "0");
    let cleared = 0;
    try { cleared = Number(localStorage.getItem("flowknot_endless_cleared") || 0); } catch {}
    $("endless-best").textContent = "CLEARED " + cleared;
  }
}

async function loadPuzzle() {
  const p = await fetchPuzzle();
  state.puzzle = p;
  state.paths = p.lines.map(() => []);
  state.moves = 0;
  state.hints = 0;
  state.history = [];
  state.startedAt = performance.now();
  state.elapsed = 0;
  state.solved = false;
  state.drag = null;
  state.bells = 0;
  $("banner").hidden = true;
  $("btn-next").hidden = true;
  $("stat-score").textContent = "—";
  $("stat-time").textContent = "0:00";
  const size = p.size;
  if (state.mode === "campaign") {
    $("district-kicker").textContent = "DISTRICT " + String(state.districtId).padStart(2, "0") + " · " + size + "×" + size;
  } else if (state.mode === "daily") {
    $("district-kicker").textContent = "DAILY METRO · " + state.date + " · " + size + "×" + size;
  } else {
    $("district-kicker").textContent = "ENDLESS · ROUND " + state.round + " · " + size + "×" + size;
  }
  $("district-name").textContent = p.name || "Network";
  $("district-brief").textContent = p.brief || "";
  $("status-line").textContent = "Drag from a station ring to its matching twin.";
  $("foot-state").textContent = "MAP OPEN";
  renderDistricts();
  syncModes();
  refresh();
  fitCanvas();
}

// ---------- rules helpers for interaction ----------
function size() { return state.puzzle.size; }
function rc(cell) { return [Math.floor(cell / size()), cell % size()]; }
function adjacent(a, b) {
  const [ra, ca] = rc(a), [rb, cb] = rc(b);
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
}
function axis(a, b) { return Math.abs(a - b) === size() ? "v" : "h"; }
function isBridge(cell) { return state.puzzle.bridges.some((b) => b.cell === cell); }
function stationAt(cell) { return state.puzzle.stations.find((s) => s.cell === cell) || null; }

function usersOf(cell, ignoreLine = -1) {
  const out = [];
  state.paths.forEach((p, li) => {
    if (li === ignoreLine) return;
    const i = p.indexOf(cell);
    if (i < 0) return;
    const prev = p[i - 1], next = p[i + 1];
    let ax = null;
    if (prev !== undefined && next !== undefined) ax = axis(prev, cell) === axis(cell, next) ? axis(prev, cell) : "turn";
    else if (prev !== undefined) ax = axis(prev, cell);
    else if (next !== undefined) ax = axis(cell, next);
    out.push({ line: li, axis: ax });
  });
  return out;
}

function snapshot() {
  state.history.push(state.paths.map((p) => p.slice()));
  if (state.history.length > 200) state.history.shift();
}

function canEnter(li, cell) {
  const p = state.paths[li];
  const tail = p[p.length - 1];
  if (!adjacent(tail, cell)) return false;
  if (lineConnected(state.puzzle, p, li)) return false;
  if (p.indexOf(cell) >= 0) return false;
  const st = stationAt(cell);
  if (st && st.line !== li) return false;
  if (st && st.line === li && cell === p[0]) return false;
  const others = usersOf(cell, li);
  const moveAxis = axis(tail, cell);
  if (isBridge(cell)) {
    if (others.length >= 2) return false;
    if (others.length === 1 && others[0].axis && others[0].axis === moveAxis) return false;
  } else if (others.length >= 1) {
    return false;
  }
  // leaving a bridge: must exit opposite the entry
  if (isBridge(tail) && p.length >= 2) {
    const before = p[p.length - 2];
    if (axis(before, tail) !== moveAxis) return false;
  }
  return true;
}

function extendTo(li, cell) {
  const p = state.paths[li];
  if (p.length >= 2 && cell === p[p.length - 2]) {
    p.pop();
    tapSound(p.length);
    return true;
  }
  if (!canEnter(li, cell)) return false;
  // crossing into another line's route: cut that route back to just before the collision
  if (!isBridge(cell)) {
    state.paths.forEach((q, qi) => {
      if (qi === li) return;
      const j = q.indexOf(cell);
      if (j >= 0) state.paths[qi] = q.slice(0, j);
    });
  }
  p.push(cell);
  tapSound(p.length);
  return true;
}

// ---------- pointer ----------
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) / rect.width;
  const y = (ev.clientY - rect.top) / rect.height;
  const g = geom();
  const c = Math.floor((x * canvas.width - g.ox) / g.cell);
  const r = Math.floor((y * canvas.height - g.oy) / g.cell);
  if (r < 0 || c < 0 || r >= size() || c >= size()) return -1;
  return r * size() + c;
}

function onDown(ev) {
  if (!state.puzzle || state.solved) return;
  ev.preventDefault();
  audio.unlock();
  const cell = cellFromEvent(ev);
  if (cell < 0) return;
  try { canvas.setPointerCapture(ev.pointerId); } catch {}
  const st = stationAt(cell);
  if (st) {
    snapshot();
    state.paths[st.line] = [cell];
    state.drag = { line: st.line };
    state.moves++;
    tapSound(0);
    refresh();
    return;
  }
  const users = usersOf(cell);
  if (!users.length) return;
  let pick = users[0].line;
  if (users.length > 1) {
    // On a shared bridge, grab the line that is still unfinished, else the overpassing one.
    const open = users.find((u) => !lineConnected(state.puzzle, state.paths[u.line], u.line));
    pick = (open || users[users.length - 1]).line;
  }
  snapshot();
  const p = state.paths[pick];
  const i = p.indexOf(cell);
  state.paths[pick] = p.slice(0, i + 1);
  state.drag = { line: pick };
  state.moves++;
  tapSound(i);
  refresh();
}

function onMove(ev) {
  if (!state.drag) return;
  const cell = cellFromEvent(ev);
  if (cell < 0) return;
  const li = state.drag.line;
  let p = state.paths[li];
  if (!p.length || cell === p[p.length - 1]) return;
  let guard = 0;
  let changed = false;
  while (guard++ < 24) {
    p = state.paths[li];
    const tail = p[p.length - 1];
    if (tail === cell) break;
    if (p.length >= 2 && cell === p[p.length - 2]) {
      p.pop();
      changed = true;
      tapSound(p.length);
      break;
    }
    const own = p.indexOf(cell);
    if (own >= 0) {
      state.paths[li] = p.slice(0, own + 1);
      changed = true;
      break;
    }
    const [tr, tc] = rc(tail), [cr, cc] = rc(cell);
    const steps = [];
    if (cr !== tr) steps.push(tail + Math.sign(cr - tr) * size());
    if (cc !== tc) steps.push(tail + Math.sign(cc - tc));
    if (steps.length === 2 && Math.abs(cc - tc) > Math.abs(cr - tr)) steps.reverse();
    let stepped = false;
    for (const s of steps) {
      if (extendTo(li, s)) { stepped = true; changed = true; break; }
    }
    if (!stepped) break;
    if (lineConnected(state.puzzle, state.paths[li], li)) break;
  }
  if (changed) refresh();
}

async function onUp() {
  if (!state.drag) return;
  state.drag = null;
  refresh();
  await maybeFinish();
}

canvas.addEventListener("pointerdown", onDown);
canvas.addEventListener("pointermove", onMove);
canvas.addEventListener("pointerup", onUp);
canvas.addEventListener("pointercancel", onUp);

// ---------- completion ----------
function refresh() {
  const p = state.puzzle;
  if (!p) return;
  const v = evaluateBoard(p, state.paths);
  const connectedCount = v.connected.filter(Boolean).length;
  if (connectedCount > state.bells) stationBell(connectedCount);
  state.bells = connectedCount;
  renderLines(v);
  $("cov-fill").style.width = Math.round(v.coverage * 100) + "%";
  $("cov-text").textContent = v.covered + " / " + v.total + " BLOCKS";
  $("stat-moves").textContent = String(state.moves);
  $("revision-pill").textContent = "REV " + state.revision;
  draw();
}

function renderLines(v) {
  const ul = $("line-list");
  ul.innerHTML = "";
  state.puzzle.lines.forEach((l, i) => {
    const li = document.createElement("li");
    const done = v.connected[i];
    if (done) li.className = "done";
    const len = state.paths[i].length;
    li.innerHTML = '<span class="line-chip" style="background:' + l.hex + '"></span><span>' + l.name + " Line</span><span class=\"st\">" + (done ? "LINKED" : len ? len + " STOPS" : "OPEN") + "</span>";
    ul.appendChild(li);
  });
}

async function maybeFinish() {
  const v = evaluateBoard(state.puzzle, state.paths);
  if (!v.solved || state.solved) {
    if (v.allConnected && !v.full) $("status-line").textContent = "All lines linked, but " + (v.total - v.covered) + " blocks are still empty.";
    else if (v.full && !v.allConnected) $("status-line").textContent = "Grid covered, but a line misses its station.";
    return false;
  }
  state.solved = true;
  state.elapsed = performance.now() - state.startedAt;
  arrivalChime();
  const scoring = scoreBoard(state.puzzle, { moves: state.moves, hints: state.hints, timeMs: state.elapsed });
  $("stat-score").textContent = String(scoring.score);
  $("foot-state").textContent = "NETWORK COMPLETE";
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = "NETWORK COMPLETE · " + "★".repeat(scoring.stars) + " · " + scoring.score;
  $("status-line").textContent = "Every block carries track. " + scoring.stars + " stars.";
  $("btn-next").hidden = false;
  $("btn-next").textContent = state.mode === "campaign" ? (state.districtId < CAMPAIGN.length ? "NEXT DISTRICT" : "REPLAY DISTRICT") : state.mode === "endless" ? "NEXT NETWORK" : "REPLAY DAILY";
  draw();
  await submit();
  return true;
}

async function submit() {
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    districtId: state.districtId,
    date: state.date,
    round: state.round,
    seed: state.seed,
    paths: state.paths,
    moves: state.moves,
    hints: state.hints,
    timeMs: Math.round(state.elapsed)
  };
  try {
    let { res, data } = await api("/api/route/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && data && typeof data.currentRevision === "number") {
      body.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/route/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    }
    if (res.ok && data.solved) {
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) {
        state.shareText = data.shareCard;
        $("share-card").textContent = data.shareCard;
      }
    }
  } catch {}
  if (state.mode === "daily" && !state.shareText) {
    const scoring = scoreBoard(state.puzzle, { moves: state.moves, hints: state.hints, timeMs: state.elapsed });
    state.shareText = buildDailyShareCard(state.date, state.puzzle, scoring, { moves: state.moves, streak: state.progress.streak || 0 });
    $("share-card").textContent = state.shareText;
  }
  if (state.mode === "endless") {
    try {
      const cleared = Number(localStorage.getItem("flowknot_endless_cleared") || 0);
      localStorage.setItem("flowknot_endless_cleared", String(Math.max(cleared, state.round)));
    } catch {}
  }
  renderDistricts();
  syncModes();
  $("revision-pill").textContent = "REV " + state.revision;
}

// ---------- drawing ----------
function geom() {
  const n = size();
  const pad = Math.round(canvas.width * 0.07);
  const cell = (canvas.width - pad * 2) / n;
  return { n, pad, cell, ox: pad, oy: pad };
}
function center(cell) {
  const g = geom();
  const [r, c] = rc(cell);
  return [g.ox + (c + 0.5) * g.cell, g.oy + (r + 0.5) * g.cell];
}

function drawPaper() {
  const W = canvas.width;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, W);
  ctx.strokeStyle = "rgba(22,24,28,0.35)";
  ctx.lineWidth = 1;
  const m = W * 0.012;
  for (let i = 0; i <= 24; i++) {
    const t = m * 1.5 + i * ((W - m * 3) / 24);
    const len = i % 4 === 0 ? m * 1.6 : m * 0.9;
    ctx.beginPath(); ctx.moveTo(t, m * 0.4); ctx.lineTo(t, m * 0.4 + len); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(m * 0.4, t); ctx.lineTo(m * 0.4 + len, t); ctx.stroke();
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, W * 0.004);
  ctx.strokeRect(W * 0.03, W * 0.03, W * 0.94, W * 0.94);
}

function drawGrid() {
  const g = geom();
  ctx.strokeStyle = "rgba(22,24,28,0.5)";
  ctx.lineWidth = Math.max(1, canvas.width * 0.0016);
  for (let i = 0; i <= g.n; i++) {
    const t = g.ox + i * g.cell;
    ctx.beginPath(); ctx.moveTo(g.ox, t); ctx.lineTo(g.ox + g.n * g.cell, t); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(t, g.oy); ctx.lineTo(t, g.oy + g.n * g.cell); ctx.stroke();
  }
  ctx.fillStyle = "rgba(22,24,28,0.72)";
  ctx.font = "600 " + Math.round(g.cell * 0.2) + "px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < g.n; i++) {
    ctx.fillText(String.fromCharCode(65 + i), g.ox + (i + 0.5) * g.cell, g.oy - g.pad * 0.32);
    ctx.fillText(String(i + 1), g.ox - g.pad * 0.32, g.oy + (i + 0.5) * g.cell);
  }
}

function drawBridges() {
  const g = geom();
  for (const b of state.puzzle.bridges) {
    const [x, y] = center(b.cell);
    const s = g.cell * 0.8;
    ctx.fillStyle = "#e4dece";
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - s / 2, y - s / 2, s, s);
    ctx.clip();
    ctx.strokeStyle = "rgba(22,24,28,0.28)";
    ctx.lineWidth = 1;
    for (let k = -s; k < s; k += Math.max(4, g.cell * 0.1)) {
      ctx.beginPath();
      ctx.moveTo(x - s / 2 + k, y + s / 2);
      ctx.lineTo(x - s / 2 + k + s, y - s / 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, g.cell * 0.035);
    ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  }
}

function strokePath(p, color, width) {
  if (p.length < 2) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  const [x0, y0] = center(p[0]);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < p.length; i++) {
    const [x, y] = center(p[i]);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function drawRoutes() {
  const g = geom();
  const w = g.cell * 0.32;
  state.paths.forEach((p, li) => strokePath(p, state.puzzle.lines[li].hex, w));
  // route heads: small square caps on unfinished tails
  state.paths.forEach((p, li) => {
    if (p.length < 2 || lineConnected(state.puzzle, p, li)) return;
    const [x, y] = center(p[p.length - 1]);
    ctx.fillStyle = state.puzzle.lines[li].hex;
    ctx.fillRect(x - w * 0.55, y - w * 0.55, w * 1.1, w * 1.1);
  });
  for (const b of state.puzzle.bridges) {
    const users = [];
    state.paths.forEach((p, li) => {
      const i = p.indexOf(b.cell);
      if (i >= 0) users.push({ li, i, p });
    });
    if (!users.length) continue;
    const [x, y] = center(b.cell);
    const over = users.find((u) => u.i > 0 && u.i < u.p.length - 1 && axis(u.p[u.i - 1], b.cell) === "v")
      || users.find((u) => u.i > 0 && axis(u.p[u.i - 1], b.cell) === "v")
      || users[users.length - 1];
    let dx = 0, dy = 1;
    if (over.i > 0) {
      const [ax, ay] = center(over.p[over.i - 1]);
      dx = Math.sign(x - ax); dy = Math.sign(y - ay);
    } else if (over.i < over.p.length - 1) {
      const [ax, ay] = center(over.p[over.i + 1]);
      dx = Math.sign(ax - x); dy = Math.sign(ay - y);
    }
    const color = state.puzzle.lines[over.li].hex;
    const half = g.cell * 0.5;
    const drawSeg = (len) => {
      ctx.beginPath();
      if (over.i > 0 && over.i < over.p.length - 1) {
        ctx.moveTo(x - dx * len, y - dy * len);
        ctx.lineTo(x + dx * len, y + dy * len);
      } else if (over.i > 0) {
        ctx.moveTo(x - dx * len, y - dy * len);
        ctx.lineTo(x, y);
      } else {
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * len, y + dy * len);
      }
      ctx.stroke();
    };
    ctx.lineCap = "butt";
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = w + Math.max(5, g.cell * 0.09);
    drawSeg(half);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    drawSeg(half);
  }
}

// Bridge frames are redrawn above the tracks so each overpass reads as a crisp ink deck.
function drawBridgeFrames() {
  const g = geom();
  for (const b of state.puzzle.bridges) {
    const [x, y] = center(b.cell);
    const s = g.cell * 0.8;
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, g.cell * 0.035);
    ctx.strokeRect(x - s / 2, y - s / 2, s, s);
    // deck rail ticks on the two sides parallel to the overpassing track
    ctx.lineWidth = Math.max(1.5, g.cell * 0.025);
    const t = g.cell * 0.07;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * (s / 2 + t), y - s * 0.28);
      ctx.lineTo(x + sx * (s / 2 + t), y + s * 0.28);
      ctx.stroke();
    }
  }
}

function drawStations() {
  const g = geom();
  const rad = g.cell * 0.27;
  for (const s of state.puzzle.stations) {
    const [x, y] = center(s.cell);
    const color = state.puzzle.lines[s.line].hex;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.lineWidth = Math.max(3, g.cell * 0.085);
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.36, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function draw() {
  if (!state.puzzle) return;
  drawPaper();
  drawGrid();
  drawBridges();
  drawRoutes();
  drawBridgeFrames();
  drawStations();
}

function fitCanvas() {
  const wrap = canvas.parentElement.getBoundingClientRect();
  const side = Math.max(200, Math.floor(Math.min(wrap.width, wrap.height)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = side + "px";
  canvas.style.height = side + "px";
  const px = Math.round(side * dpr);
  if (canvas.width !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  draw();
}
window.addEventListener("resize", fitCanvas);

// ---------- controls ----------
$("btn-undo").addEventListener("click", () => {
  if (!state.history.length || state.solved) return;
  state.paths = state.history.pop();
  state.bells = evaluateBoard(state.puzzle, state.paths).connected.filter(Boolean).length;
  refresh();
});
$("btn-reset").addEventListener("click", () => {
  if (!state.puzzle) return;
  snapshot();
  state.paths = state.puzzle.lines.map(() => []);
  state.solved = false;
  $("banner").hidden = true;
  $("btn-next").hidden = true;
  state.bells = 0;
  $("foot-state").textContent = "MAP OPEN";
  refresh();
});
$("btn-hint").addEventListener("click", async () => {
  if (!state.puzzle || state.solved) return;
  const v = evaluateBoard(state.puzzle, state.paths);
  const target = v.connected.findIndex((c) => !c);
  if (target < 0) return;
  snapshot();
  const sol = state.puzzle.solution[target];
  state.paths = state.paths.map((p, i) => {
    if (i === target) return sol.slice();
    const conflict = p.some((cell) => {
      if (!sol.includes(cell)) return false;
      if (!isBridge(cell)) return true;
      // sharing a bridge is fine only if perpendicular
      return false;
    });
    return conflict ? [] : p;
  });
  state.hints++;
  state.bells = Math.max(0, evaluateBoard(state.puzzle, state.paths).connected.filter(Boolean).length - 1);
  refresh();
  await maybeFinish();
});
$("btn-next").addEventListener("click", () => {
  if (state.mode === "campaign") state.districtId = state.districtId < CAMPAIGN.length ? state.districtId + 1 : 1;
  else if (state.mode === "endless") state.round += 1;
  loadPuzzle();
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; }
  catch { $("btn-share").textContent = "SELECT CARD"; }
  setTimeout(() => { $("btn-share").textContent = "COPY ROUTE CARD"; }, 1200);
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  syncModes();
  loadPuzzle();
}));

window.addEventListener("keydown", (ev) => {
  if (ev.key === "z" || ev.key === "Z") $("btn-undo").click();
  if (ev.key === "r" || ev.key === "R") $("btn-reset").click();
});

setInterval(() => {
  if (!state.puzzle || state.solved) return;
  const s = Math.floor((performance.now() - state.startedAt) / 1000);
  $("stat-time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}, 500);

window.__FORGE_SMOKE__ = async () => {
  if (!state.puzzle) return { ok: false };
  const v = evaluateBoard(state.puzzle, state.puzzle.solution);
  return { ok: v.solved === true, lines: state.puzzle.lines.length, bridges: state.puzzle.bridges.length, size: state.puzzle.size };
};

window.__FLOWKNOT__ = {
  state,
  loadPuzzle,
  preview(count) {
    state.paths = state.puzzle.lines.map(() => []);
    for (let i = 0; i < count && i < state.paths.length; i++) state.paths[i] = state.puzzle.solution[i].slice();
    const next = count;
    if (next < state.paths.length) {
      const sol = state.puzzle.solution[next];
      state.paths[next] = sol.slice(0, Math.max(2, Math.ceil(sol.length * 0.55)));
    }
    state.bells = evaluateBoard(state.puzzle, state.paths).connected.filter(Boolean).length;
    refresh();
  },
  applySolution() {
    state.paths = state.puzzle.solution.map((p) => p.slice());
    refresh();
    return maybeFinish();
  },
  evaluate: () => evaluateBoard(state.puzzle, state.paths)
};

await loadProgress();
await loadPuzzle();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
fitCanvas();
requestAnimationFrame(() => fitCanvas());
