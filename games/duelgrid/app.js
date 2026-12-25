// DuelGrid client — local pass-and-play, tactical bot, Daily Arena, online room codes.
import { createAudioEngine } from "./vendor/audio.mjs";
import { formatShareCard } from "./vendor/core.mjs";
import {
  SIZE,
  CELLS,
  CORAL,
  COBALT,
  PYLON,
  MAX_TURNS,
  FENCE_RANGE,
  applyMove,
  botChooseMove,
  buildShareCard,
  cloneMatch,
  createMatch,
  idx,
  isLegal,
  legalMoves,
  other,
  playerName,
  publicState,
  shareGridRows,
  territory,
  utcDateKey
} from "./shared/duel.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "duelgrid_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const COL = {
  bg: "#111317",
  concrete: "#1c1f24",
  concrete2: "#23272e",
  chalk: "#e5e7eb",
  chalkDim: "rgba(229,231,235,0.55)",
  coral: "#ff4d4d",
  cobalt: "#2997ff",
  pylon: "#3a404a"
};

const state = {
  mode: "local",
  match: createMatch({ mode: "local" }),
  cursor: idx(4, 4),
  hover: -1,
  anim: null,
  busy: false,
  date: utcDateKey(),
  streak: 0,
  revision: 0,
  online: { code: null, token: null, seat: 0, revision: 0, status: null, poll: null, available: true, rematchVotes: [] },
  shareText: "",
  recorded: false,
  log: []
};

// ---------------- persistence helpers ----------------
function lsGet(k, fallback) {
  try { const v = localStorage.getItem(k); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "content-type": "application/json" }, ...opts });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, ok: res.ok, body };
}

// ---------------- sound ----------------
function tone({ type = "sine", f0 = 440, f1 = f0, dur = 0.15, gain = 0.2, delay = 0 }) {
  if (audio.isMuted()) return;
  audio.unlock();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!tone.ctx) tone.ctx = new AC();
  const c = tone.ctx;
  if (c.state === "suspended") c.resume().catch(() => {});
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.03);
}
const sfx = {
  thunk() { tone({ type: "triangle", f0: 180, f1: 55, dur: 0.16, gain: 0.45 }); tone({ type: "square", f0: 1200, f1: 600, dur: 0.03, gain: 0.08 }); },
  zip(player) { tone({ type: "sawtooth", f0: player === CORAL ? 520 : 700, f1: player === CORAL ? 2400 : 3000, dur: 0.18, gain: 0.09, delay: 0.05 }); },
  capture(n) { const base = [659.25, 783.99, 987.77, 1318.5]; for (let i = 0; i < Math.min(4, Math.max(1, n)); i++) tone({ type: "triangle", f0: base[i], f1: base[i], dur: 0.22, gain: 0.16, delay: 0.18 + i * 0.07 }); },
  win() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ type: "triangle", f0: f, f1: f, dur: 0.3, gain: 0.18, delay: i * 0.1 })); },
  deny() { tone({ type: "square", f0: 140, f1: 90, dur: 0.12, gain: 0.1 }); }
};

// ---------------- rendering ----------------
let geom = { pad: 0, cell: 0 };
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 640;
  const px = Math.round(cssW * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
}

function cellRect(i) {
  const r = Math.floor(i / SIZE), c = i % SIZE;
  return { x: geom.pad + c * geom.cell, y: geom.pad + r * geom.cell, r, c };
}

function drawConcrete(W) {
  ctx.fillStyle = COL.concrete;
  ctx.fillRect(0, 0, W, W);
  // deterministic aggregate speckles
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W, y = rnd() * W, a = rnd();
    ctx.fillStyle = a > 0.5 ? "rgba(229,231,235,0.035)" : "rgba(0,0,0,0.18)";
    const sz = 1 + rnd() * 2.2;
    ctx.fillRect(x, y, sz, sz);
  }
  // slab seams
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(W * 0.5, 0); ctx.lineTo(W * 0.5, W); ctx.stroke();
}

function drawAnchor(x, y, size, player, glow) {
  const cx = x + size / 2, cy = y + size / 2;
  const col = player === CORAL ? COL.coral : COL.cobalt;
  const s = size * 0.56;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#0c0e11";
  ctx.fillRect(-s / 2 - 2, -s / 2 - 2, s + 4, s + 4);
  ctx.fillStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur = glow ? size * 0.35 : size * 0.12;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = COL.chalk;
  ctx.lineWidth = Math.max(1.2, size * 0.035);
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.restore();
  ctx.fillStyle = "#0c0e11";
  ctx.beginPath(); ctx.arc(cx, cy, size * 0.07, 0, Math.PI * 2); ctx.fill();
}

function drawPylon(x, y, size) {
  const m = size * 0.16;
  ctx.fillStyle = "#0e1013";
  ctx.fillRect(x + m, y + m, size - 2 * m, size - 2 * m);
  ctx.save();
  ctx.beginPath(); ctx.rect(x + m, y + m, size - 2 * m, size - 2 * m); ctx.clip();
  ctx.strokeStyle = "rgba(229,231,235,0.45)";
  ctx.lineWidth = Math.max(1, size * 0.04);
  for (let k = -size; k < size * 2; k += size * 0.22) {
    ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + k + size, y + size); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = COL.chalk;
  ctx.lineWidth = Math.max(1.2, size * 0.035);
  ctx.strokeRect(x + m, y + m, size - 2 * m, size - 2 * m);
}

function draw(now = performance.now()) {
  resizeCanvas();
  const W = canvas.width;
  const pad = W * 0.055;
  const cell = (W - pad * 2) / SIZE;
  geom = { pad, cell };
  const m = state.match;
  drawConcrete(W);

  // court boundary chalk
  ctx.strokeStyle = COL.chalk;
  ctx.lineWidth = Math.max(2, W * 0.006);
  ctx.strokeRect(pad, pad, cell * SIZE, cell * SIZE);

  const anim = state.anim;
  const t = anim ? Math.min(1, (now - anim.start) / anim.dur) : 1;

  for (let i = 0; i < CELLS; i++) {
    const { x, y } = cellRect(i);
    const o = m.owner[i];
    if (o === CORAL || o === COBALT) {
      const col = o === CORAL ? COL.coral : COL.cobalt;
      const fresh = anim && (anim.painted.includes(i) || anim.captured.includes(i) || anim.cell === i);
      const alpha = fresh ? 0.25 + 0.75 * t : 1;
      ctx.globalAlpha = 0.34 * alpha;
      ctx.fillStyle = col;
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.globalAlpha = 0.9 * alpha;
      ctx.fillStyle = col;
      // corner ticks mark ownership for colour-blind readability: coral = square ticks, cobalt = bars
      const k = cell * 0.12;
      if (o === CORAL) {
        ctx.fillRect(x + 3, y + 3, k, k);
        ctx.fillRect(x + cell - 3 - k, y + cell - 3 - k, k, k);
      } else {
        ctx.fillRect(x + 3, y + 3, k * 1.6, k * 0.5);
        ctx.fillRect(x + cell - 3 - k * 1.6, y + cell - 3 - k * 0.5, k * 1.6, k * 0.5);
      }
      ctx.globalAlpha = 1;
      if (anim && anim.captured.includes(i)) {
        ctx.strokeStyle = COL.chalk;
        ctx.globalAlpha = 1 - t * 0.6;
        ctx.lineWidth = Math.max(1.5, cell * 0.05);
        ctx.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
        ctx.globalAlpha = 1;
      }
    }
    if (o === PYLON) drawPylon(x, y, cell);
  }

  // chalk grid lines
  ctx.strokeStyle = COL.chalkDim;
  ctx.lineWidth = Math.max(1, W * 0.0022);
  ctx.beginPath();
  for (let k = 1; k < SIZE; k++) {
    ctx.moveTo(pad + k * cell, pad); ctx.lineTo(pad + k * cell, pad + SIZE * cell);
    ctx.moveTo(pad, pad + k * cell); ctx.lineTo(pad + SIZE * cell, pad + k * cell);
  }
  ctx.stroke();
  // centre circle + halfway line like a sports court
  ctx.strokeStyle = "rgba(229,231,235,0.35)";
  ctx.lineWidth = Math.max(1.5, W * 0.003);
  ctx.beginPath(); ctx.arc(pad + 4.5 * cell, pad + 4.5 * cell, cell * 1.1, 0, Math.PI * 2); ctx.stroke();

  // coordinate chalk labels
  ctx.fillStyle = "rgba(229,231,235,0.7)";
  ctx.font = `700 ${Math.round(pad * 0.42)}px ui-monospace, Menlo, monospace`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let k = 0; k < SIZE; k++) {
    ctx.fillText(String.fromCharCode(65 + k), pad + k * cell + cell / 2, pad * 0.5);
    ctx.fillText(String(k + 1), pad * 0.5, pad + k * cell + cell / 2);
  }

  // laser beams of last move
  const lm = anim || (m.lastMove ? { cell: m.lastMove.cell, player: m.lastMove.player, beams: m.lastMove.beams } : null);
  if (lm && lm.beams) {
    const { x, y } = cellRect(lm.cell);
    const col = lm.player === CORAL ? COL.coral : COL.cobalt;
    for (const b of lm.beams) {
      if (!b.path.length) continue;
      const last = b.path[b.path.length - 1];
      const lr = cellRect(last);
      let ex = lr.x + cell / 2, ey = lr.y + cell / 2;
      // extend to the blocking face
      if (b.stop !== "range") { ex += b.dc * cell * 0.5; ey += b.dr * cell * 0.5; }
      else { ex += b.dc * cell * 0.3; ey += b.dr * cell * 0.3; }
      const sx = x + cell / 2, sy = y + cell / 2;
      const prog = anim ? Math.min(1, t * 1.6) : 1;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = cell * 0.35;
      ctx.lineWidth = Math.max(2, cell * (anim ? 0.09 : 0.06));
      ctx.globalAlpha = anim ? 1 : 0.8;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + (ex - sx) * prog, sy + (ey - sy) * prog); ctx.stroke();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = Math.max(1, cell * 0.02);
      ctx.stroke();
      ctx.restore();
    }
  }

  for (let i = 0; i < CELLS; i++) {
    if (m.anchor[i] === CORAL || m.anchor[i] === COBALT) {
      const { x, y } = cellRect(i);
      drawAnchor(x, y, cell, m.anchor[i], m.lastMove && m.lastMove.cell === i);
    }
  }

  // last move ring
  if (m.lastMove) {
    const { x, y } = cellRect(m.lastMove.cell);
    ctx.strokeStyle = COL.chalk;
    ctx.lineWidth = Math.max(1.5, cell * 0.04);
    ctx.setLineDash([cell * 0.12, cell * 0.08]);
    ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4);
    ctx.setLineDash([]);
  }

  // hover preview
  if (state.hover >= 0 && canHumanAct() && isLegal(m, state.hover)) {
    const preview = cloneMatch(m);
    const res = applyMove(preview, state.hover);
    if (res.ok) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      for (const i of res.move.painted) {
        const { x, y } = cellRect(i);
        ctx.strokeStyle = m.turn === CORAL ? COL.coral : COL.cobalt;
        ctx.lineWidth = Math.max(1.5, cell * 0.05);
        ctx.strokeRect(x + 4, y + 4, cell - 8, cell - 8);
      }
      for (const i of res.move.captured) {
        const { x, y } = cellRect(i);
        ctx.fillStyle = COL.chalk;
        ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, cell * 0.09, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  // keyboard cursor
  if (document.activeElement === canvas && !m.over) {
    const { x, y } = cellRect(state.cursor);
    ctx.strokeStyle = COL.chalk;
    ctx.lineWidth = Math.max(2, cell * 0.06);
    ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
  }

  if (anim && t < 1) requestAnimationFrame(draw);
  else if (anim) { state.anim = null; requestAnimationFrame(() => draw()); }
}

// ---------------- UI sync ----------------
function seatLabel(p) { return p === CORAL ? "CORAL" : "COBALT"; }

function canHumanAct() {
  const m = state.match;
  if (m.over || state.busy) return false;
  if (state.mode === "bot" || state.mode === "daily") return m.turn === CORAL;
  if (state.mode === "online") {
    const o = state.online;
    return o.status === "playing" && o.seat === m.turn;
  }
  return true;
}

function setStatus(text) { $("status-line").textContent = text; }

function renderHud() {
  const m = state.match;
  const t = territory(m);
  $("pct-coral").textContent = t.coralPct.toFixed(1) + "%";
  $("pct-cobalt").textContent = t.cobaltPct.toFixed(1) + "%";
  $("cells-coral").textContent = t.coral + " CELLS";
  $("cells-cobalt").textContent = t.cobalt + " CELLS";
  $("bar-coral").style.width = t.coralPct + "%";
  $("bar-cobalt").style.width = t.cobaltPct + "%";
  $("turn-readout").textContent = "TURN " + m.turnCount + "/" + MAX_TURNS;
  const tb = $("turn-banner");
  tb.classList.remove("coral", "cobalt");
  if (m.over) {
    tb.textContent = m.winner === 0 ? "DRAW" : seatLabel(m.winner) + " WINS";
    if (m.winner) tb.classList.add(m.winner === CORAL ? "coral" : "cobalt");
  } else if (state.mode === "online" && state.online.status === "waiting") {
    tb.textContent = "WAITING FOR P2";
  } else if (state.mode === "online" && state.online.seat && state.online.seat !== m.turn) {
    tb.textContent = seatLabel(m.turn) + " THINKING";
    tb.classList.add(m.turn === CORAL ? "coral" : "cobalt");
  } else if ((state.mode === "bot" || state.mode === "daily") && m.turn === COBALT) {
    tb.textContent = "BOT THINKING";
    tb.classList.add("cobalt");
  } else {
    tb.textContent = seatLabel(m.turn) + " TO DROP";
    tb.classList.add(m.turn === CORAL ? "coral" : "cobalt");
  }
  $("side-coral").classList.toggle("active-turn", !m.over && m.turn === CORAL);
  $("side-cobalt").classList.toggle("active-turn", !m.over && m.turn === COBALT);

  const log = $("match-log");
  log.innerHTML = "";
  if (!m.history.length) {
    const li = document.createElement("li"); li.className = "empty"; li.textContent = "No anchors dropped yet."; log.appendChild(li);
  }
  for (const h of m.history.slice().reverse()) {
    const li = document.createElement("li");
    li.className = h.player === CORAL ? "p1" : "p2";
    const col = String.fromCharCode(65 + (h.cell % SIZE));
    const row = Math.floor(h.cell / SIZE) + 1;
    li.textContent = String(h.n).padStart(2, "0") + " " + seatLabel(h.player) + " ▸ " + col + row + (h.captured ? "  ⚑ " + h.captured + " flipped" + (h.waves > 1 ? " ×" + h.waves + " chain" : "") : "");
    log.appendChild(li);
  }

  const banner = $("banner");
  if (m.over) {
    banner.hidden = false;
    banner.className = "banner " + (m.winner === CORAL ? "coral" : m.winner === COBALT ? "cobalt" : "");
    banner.innerHTML = "";
    const h = document.createElement("h3");
    h.textContent = m.winner === 0 ? "DRAW" : seatLabel(m.winner) + " TAKES THE COURT";
    const p = document.createElement("p");
    p.textContent = "CORAL " + t.coralPct.toFixed(1) + "%  ·  COBALT " + t.cobaltPct.toFixed(1) + "%  ·  " + m.turnCount + " TURNS";
    banner.appendChild(h); banner.appendChild(p);
  } else if (state.mode === "online" && state.online.status === "waiting") {
    banner.hidden = false;
    banner.className = "banner";
    banner.innerHTML = "";
    const h = document.createElement("h3"); h.textContent = "ROOM " + state.online.code;
    const p = document.createElement("p"); p.textContent = "Share this code with your opponent";
    banner.appendChild(h); banner.appendChild(p);
  } else {
    banner.hidden = true;
  }
  $("btn-rematch").hidden = !(m.over && state.mode === "online");
  renderShare();
}

function renderShare() {
  const m = state.match;
  const box = $("share-card");
  box.innerHTML = "";
  if (!m.over) {
    const p = document.createElement("p"); p.className = "share-empty";
    p.textContent = state.mode === "daily" ? "Finish today's Daily Arena to mint your territory card." : "Finish a match to mint a spoiler-free territory card.";
    box.appendChild(p);
    $("btn-share").disabled = true;
    state.shareText = "";
    return;
  }
  const t = territory(m);
  const title = document.createElement("p"); title.className = "share-title";
  title.textContent = (m.mode === "daily" ? "DUELGRID DAILY ARENA " + (m.date || state.date) : "DUELGRID " + state.mode.toUpperCase());
  const stats = document.createElement("p"); stats.className = "share-stats";
  stats.textContent = (m.winner === 0 ? "DRAW" : playerName(m.winner) + " WINS") + " · 🟥 " + t.coralPct + "% · 🟦 " + t.cobaltPct + "% · " + m.turnCount + "/" + MAX_TURNS + (state.mode === "daily" && state.streak ? " · STREAK " + state.streak + "d" : "");
  const grid = document.createElement("div"); grid.className = "share-grid";
  for (let i = 0; i < CELLS; i++) { const c = document.createElement("i"); c.className = "o" + m.owner[i]; grid.appendChild(c); }
  box.appendChild(title); box.appendChild(stats); box.appendChild(grid);
  const header = title.textContent;
  state.shareText = [header, stats.textContent.replace(/ · /g, " | "), ...shareGridRows(m)].join("\n");
  $("btn-share").disabled = false;
}

function refresh() { renderHud(); draw(); }

// ---------------- animation ----------------
function animateMove(move) {
  if (!move) return;
  state.anim = { start: performance.now(), dur: 520, cell: move.cell, player: move.player, beams: move.beams || [], painted: move.painted || [], captured: move.captured || [] };
  sfx.thunk();
  sfx.zip(move.player);
  if (move.captured && move.captured.length) sfx.capture(move.captured.length);
  requestAnimationFrame(draw);
}

// ---------------- match flow ----------------
function stopPolling() {
  if (state.online.poll) { clearInterval(state.online.poll); state.online.poll = null; }
}

function newLocalMatch(mode) {
  stopPolling();
  state.mode = mode;
  state.recorded = false;
  state.busy = false;
  state.anim = null;
  const date = utcDateKey();
  state.date = date;
  state.match = createMatch({ mode: mode === "daily" ? "daily" : "local", date });
  state.cursor = idx(4, 4);
  state.hover = -1;
  updateModePanel();
  if (mode === "daily") setStatus("DAILY ARENA " + date + " · SAME SEEDED PYLONS FOR EVERYONE TODAY · BEAT THE COBALT BOT");
  else if (mode === "bot") setStatus("VS TACTICAL BOT · YOU ARE CORAL · HIGHEST TERRITORY AFTER 24 TURNS WINS");
  else setStatus("2P LOCAL PASS & PLAY · CORAL DROPS FIRST · HIGHEST TERRITORY AFTER 24 TURNS OR A FULL COURT WINS");
  $("seat-line").textContent = mode === "local" ? "LOCAL COURT" : mode === "daily" ? "DAILY ARENA · BOT IS COBALT" : "SOLO · BOT IS COBALT";
  $("revision-pill").textContent = "LOCAL";
  refresh();
}

function updateModePanel() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const labels = {
    local: ["2P LOCAL · PASS & PLAY", "Hand the device across the chalk line. Coral drops first."],
    bot: ["VS TACTICAL BOT", "You are Coral. The Cobalt bot looks two drops ahead."],
    daily: ["DAILY ARENA · VS BOT", "UTC-seeded concrete pylons. One arena per day, share your card."],
    online: ["ONLINE · ROOM CODE", "Create a room and share the 4-letter code, or join a friend's room."]
  };
  $("mode-label").textContent = labels[state.mode][0];
  $("mode-copy").textContent = labels[state.mode][1];
  $("online-setup").hidden = state.mode !== "online";
  $("daily-setup").hidden = state.mode !== "daily";
  $("daily-date").textContent = "UTC " + state.date;
  $("daily-streak").textContent = "STREAK " + state.streak;
  $("btn-new").textContent = state.mode === "online" ? "LEAVE ROOM" : "NEW MATCH";
}

async function recordResult() {
  const m = state.match;
  if (!m.over || state.recorded || state.mode === "online" || state.mode === "local") return;
  state.recorded = true;
  if (state.mode === "daily") {
    const days = lsGet("duelgrid_daily_days", []);
    if (!days.includes(state.date)) {
      days.push(state.date); days.sort();
      lsSet("duelgrid_daily_days", days);
    }
    let streak = 0;
    const d = new Date(state.date + "T00:00:00Z");
    for (;;) {
      const key = d.toISOString().slice(0, 10);
      if (!days.includes(key)) break;
      streak++;
      d.setUTCDate(d.getUTCDate() - 1);
    }
    state.streak = streak;
    lsSet("duelgrid_daily_best_" + state.date, territory(m).coralPct);
  }
  try {
    const boot = await api("/api/state?date=" + state.date);
    if (boot.ok && boot.body && Number.isInteger(boot.body.revision)) {
      const moves = m.history.map((h) => h.cell);
      const r = await api("/api/result", { method: "POST", body: JSON.stringify({ expectedRevision: boot.body.revision, mode: state.mode, date: state.date, moves }) });
      if (r.ok && r.body && r.body.state && r.body.state.streak && state.mode === "daily") {
        state.streak = Math.max(state.streak, r.body.state.streak.currentStreak || 0);
      }
      if (r.ok && r.body) state.revision = r.body.revision;
    }
  } catch {}
  updateModePanel();
  renderShare();
}

function afterMove() {
  refresh();
  if (state.match.over) {
    sfx.win();
    recordResult();
    return;
  }
  if ((state.mode === "bot" || state.mode === "daily") && state.match.turn === COBALT) {
    state.busy = true;
    renderHud();
    setTimeout(() => {
      const cell = botChooseMove(state.match);
      state.busy = false;
      if (cell === null) return;
      const res = applyMove(state.match, cell);
      if (res.ok) animateMove(res.move);
      afterMove();
    }, 480);
  }
}

async function humanDrop(cell) {
  const m = state.match;
  if (!canHumanAct()) {
    if (!m.over) { sfx.deny(); setStatus(state.mode === "online" ? "NOT YOUR TURN — WAIT FOR YOUR OPPONENT" : "BOT IS THINKING"); }
    return;
  }
  if (!isLegal(m, cell)) { sfx.deny(); setStatus(m.owner[cell] === PYLON ? "CONCRETE PYLON — CANNOT SEAT AN ANCHOR" : "ANCHOR ALREADY SEATED THERE"); return; }
  if (state.mode === "online") {
    await onlineMove(cell);
    return;
  }
  const res = applyMove(m, cell);
  if (!res.ok) { sfx.deny(); return; }
  animateMove(res.move);
  const mv = res.move;
  setStatus(seatLabel(mv.player) + " DROPPED " + String.fromCharCode(65 + mv.c) + (mv.r + 1) + " · +" + mv.gain + " CELLS" + (mv.captured.length ? " · " + mv.captured.length + " FLIPPED" + (mv.waves > 1 ? " IN " + mv.waves + " CHAIN WAVES" : "") : ""));
  afterMove();
}

// ---------------- online ----------------
function applyRoomView(view) {
  const o = state.online;
  const prev = state.match;
  o.revision = view.revision;
  o.status = view.status;
  o.rematchVotes = view.rematchVotes || [];
  if (view.you) o.seat = view.you;
  const next = view.match;
  const changed = next.turnCount !== prev.turnCount || next.mode !== prev.mode || (next.date !== prev.date);
  const m = createMatch({ mode: next.mode, date: next.date });
  m.owner = next.owner.slice();
  m.anchor = next.anchor.slice();
  m.pylons = next.pylons.slice();
  m.turn = next.turn;
  m.turnCount = next.turnCount;
  m.history = next.history.map((h) => ({ ...h }));
  m.over = next.over;
  m.winner = next.winner;
  m.lastMove = next.lastMove ? { ...next.lastMove, beams: null } : null;
  // rebuild beams for the last move by replaying history locally
  if (m.history.length) {
    const rep = createMatch({ mode: next.mode, date: next.date });
    let last = null;
    for (const h of m.history) { const r = applyMove(rep, h.cell); if (r.ok) last = r.move; }
    if (last && rep.turnCount === m.turnCount) { m.lastMove = last; if (changed && next.turnCount > prev.turnCount) animateMove(last); }
  }
  state.match = m;
  $("revision-pill").textContent = "ROOM " + o.code + " · R" + o.revision;
  $("room-code-line").hidden = false;
  $("room-code").textContent = o.code;
  const seatTxt = o.seat === CORAL ? "YOU ARE CORAL (P1)" : o.seat === COBALT ? "YOU ARE COBALT (P2)" : "SPECTATING";
  $("seat-line").textContent = "ONLINE ROOM " + o.code + " · " + seatTxt;
  if (o.status === "waiting") setStatus("ROOM " + o.code + " OPEN · SHARE THE CODE · WAITING FOR COBALT TO JOIN");
  else if (m.over) {
    const voted = o.rematchVotes.includes(o.seat);
    setStatus("MATCH OVER · " + (voted ? "REMATCH REQUESTED — WAITING FOR OPPONENT" : "PRESS REMATCH TO PLAY AGAIN (COLOURS SWAP)"));
  } else setStatus("LIVE ROOM " + o.code + " · " + seatLabel(m.turn) + " TO DROP · " + (o.seat === m.turn ? "YOUR MOVE" : "OPPONENT'S MOVE"));
  refresh();
  if (m.over && !prev.over) sfx.win();
}

async function pollRoom() {
  const o = state.online;
  if (!o.code) return;
  try {
    const r = await api("/api/rooms/" + o.code + "?since=" + o.revision + (o.token ? "&token=" + o.token : ""));
    if (r.ok && r.body && !r.body.unchanged && r.body.match) applyRoomView(r.body);
    else if (r.status === 404) { setStatus("ROOM " + o.code + " EXPIRED"); stopPolling(); }
  } catch {}
}

function startPolling() {
  stopPolling();
  state.online.poll = setInterval(pollRoom, 800);
}

function saveSeat() {
  const o = state.online;
  lsSet("duelgrid_seat", o.code ? { code: o.code, token: o.token, seat: o.seat } : null);
}

async function createRoom() {
  try {
    const r = await api("/api/rooms", { method: "POST", body: JSON.stringify({ mode: "online" }) });
    if (r.status !== 201 || !r.body || !r.body.code) throw new Error("no room");
    state.mode = "online";
    Object.assign(state.online, { code: r.body.code, token: r.body.token, seat: r.body.seat, revision: 0 });
    saveSeat();
    updateModePanel();
    applyRoomView(r.body);
    startPolling();
  } catch {
    setStatus("ONLINE ROOMS NEED THE DUELGRID NODE SERVER · LOCAL, BOT AND DAILY WORK OFFLINE");
  }
}

async function joinRoom(codeRaw) {
  const code = String(codeRaw || "").trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) { setStatus("ENTER A 4-LETTER ROOM CODE"); return; }
  const saved = lsGet("duelgrid_seat", null);
  const token = saved && saved.code === code ? saved.token : undefined;
  try {
    const r = await api("/api/rooms/" + code + "/join", { method: "POST", body: JSON.stringify({ token }) });
    if (r.status === 404) { setStatus("ROOM " + code + " NOT FOUND"); return; }
    if (r.status === 409 && !r.body?.seat) { setStatus("ROOM " + code + " IS FULL"); return; }
    if (!r.ok || !r.body || !r.body.seat) { setStatus("COULD NOT JOIN ROOM " + code); return; }
    state.mode = "online";
    Object.assign(state.online, { code, token: r.body.token, seat: r.body.seat, revision: 0 });
    saveSeat();
    updateModePanel();
    applyRoomView(r.body);
    startPolling();
  } catch {
    setStatus("ONLINE ROOMS NEED THE DUELGRID NODE SERVER · LOCAL, BOT AND DAILY WORK OFFLINE");
  }
}

async function onlineMove(cell) {
  const o = state.online;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await api("/api/rooms/" + o.code + "/move", { method: "POST", body: JSON.stringify({ token: o.token, cell, expectedRevision: o.revision }) });
    if (r.ok && r.body && r.body.match) { applyRoomView(r.body); return; }
    if (r.status === 409) { await pollRoom(); if (r.body && r.body.room && r.body.room.match) applyRoomView(r.body.room); sfx.deny(); return; }
    sfx.deny();
    setStatus((r.body && r.body.message) || "MOVE REJECTED");
    return;
  }
}

async function onlineRematch() {
  const o = state.online;
  const r = await api("/api/rooms/" + o.code + "/rematch", { method: "POST", body: JSON.stringify({ token: o.token, expectedRevision: o.revision }) });
  if (r.ok && r.body && r.body.match) applyRoomView(r.body);
  else if (r.status === 409) await pollRoom();
}

function leaveOnline() {
  stopPolling();
  Object.assign(state.online, { code: null, token: null, seat: 0, revision: 0, status: null });
  saveSeat();
  $("room-code-line").hidden = true;
}

// ---------------- input ----------------
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  const x = (ev.clientX - rect.left) * scale;
  const y = (ev.clientY - rect.top) * scale;
  const c = Math.floor((x - geom.pad) / geom.cell);
  const r = Math.floor((y - geom.pad) / geom.cell);
  if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return -1;
  return idx(r, c);
}

canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock();
  const cell = cellFromEvent(ev);
  if (cell < 0) return;
  state.cursor = cell;
  canvas.focus({ preventScroll: true });
  humanDrop(cell);
});
canvas.addEventListener("pointermove", (ev) => {
  if (ev.pointerType === "touch") return;
  const cell = cellFromEvent(ev);
  if (cell !== state.hover) { state.hover = cell; draw(); }
});
canvas.addEventListener("pointerleave", () => { state.hover = -1; draw(); });
canvas.addEventListener("keydown", (ev) => {
  const r = Math.floor(state.cursor / SIZE), c = state.cursor % SIZE;
  let nr = r, nc = c;
  if (ev.key === "ArrowUp") nr--;
  else if (ev.key === "ArrowDown") nr++;
  else if (ev.key === "ArrowLeft") nc--;
  else if (ev.key === "ArrowRight") nc++;
  else if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); humanDrop(state.cursor); return; }
  else return;
  ev.preventDefault();
  nr = Math.max(0, Math.min(SIZE - 1, nr)); nc = Math.max(0, Math.min(SIZE - 1, nc));
  state.cursor = idx(nr, nc);
  state.hover = state.cursor;
  draw();
});
canvas.addEventListener("focus", () => draw());
canvas.addEventListener("blur", () => draw());

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  const mode = b.dataset.mode;
  if (mode === "online") {
    stopPolling();
    state.mode = "online";
    state.match = createMatch({ mode: "online" });
    updateModePanel();
    $("seat-line").textContent = "ONLINE LOBBY";
    setStatus("CREATE A ROOM OR ENTER A 4-LETTER CODE TO JOIN");
    const saved = lsGet("duelgrid_seat", null);
    if (saved && saved.code && saved.token) {
      state.online.code = saved.code; state.online.token = saved.token; state.online.seat = saved.seat; state.online.revision = 0;
      api("/api/rooms/" + saved.code + "?token=" + saved.token).then((r) => {
        if (r.ok && r.body && r.body.match) { applyRoomView(r.body); startPolling(); }
        else leaveOnline();
      }).catch(() => leaveOnline());
    }
    refresh();
    return;
  }
  if (state.mode === "online") leaveOnline();
  newLocalMatch(mode);
}));

$("btn-new").addEventListener("click", () => {
  if (state.mode === "online") {
    leaveOnline();
    state.match = createMatch({ mode: "online" });
    setStatus("LEFT ROOM · CREATE OR JOIN A ROOM");
    $("seat-line").textContent = "ONLINE LOBBY";
    refresh();
    return;
  }
  newLocalMatch(state.mode);
});
$("btn-create").addEventListener("click", createRoom);
$("btn-join").addEventListener("click", () => joinRoom($("join-code").value));
$("join-code").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom($("join-code").value); });
$("join-code").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4); });
$("btn-rematch").addEventListener("click", onlineRematch);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  if (!state.shareText) return;
  try { await navigator.clipboard.writeText(state.shareText); setStatus("SHARE CARD COPIED"); }
  catch { setStatus("COPY BLOCKED — SELECT THE CARD TEXT MANUALLY"); }
});
window.addEventListener("resize", () => draw());

// ---------------- boot ----------------
async function boot() {
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  const days = lsGet("duelgrid_daily_days", []);
  state.streak = 0;
  try {
    const s = await api("/api/state");
    if (s.ok && s.body && s.body.service === "duelgrid") {
      state.revision = s.body.revision;
      if (s.body.today) state.date = s.body.today;
      if (s.body.streak) state.streak = s.body.streak.currentStreak || 0;
    }
  } catch {}
  void days;
  newLocalMatch("local");
}
boot();

window.__FORGE_SMOKE__ = () => ({
  ok: canvas.width > 0 && state.match.owner.length === CELLS,
  mode: state.mode,
  turn: state.match.turn,
  turnCount: state.match.turnCount,
  legal: legalMoves(state.match).length,
  fenceRange: FENCE_RANGE
});

window.__DUELGRID__ = {
  state,
  drop: (cell) => humanDrop(cell),
  setMode: (mode) => { if (mode !== "online") newLocalMatch(mode); },
  createRoom,
  joinRoom,
  playScript(cells) {
    for (const cell of cells) {
      if (state.match.over) break;
      const res = applyMove(state.match, cell);
      if (!res.ok) break;
    }
    state.anim = null;
    refresh();
    if (state.match.over) recordResult();
    return publicState(state.match);
  },
  botMove() {
    const cell = botChooseMove(state.match);
    if (cell !== null) applyMove(state.match, cell);
    state.anim = null;
    refresh();
    return cell;
  },
  snapshot: () => publicState(state.match),
  shareCard: () => buildShareCard(state.match, { streak: state.streak, formatShareCard })
};
