import {
  CAMPAIGN,
  FLAGGED,
  HIDDEN,
  REVEALED,
  applyAction,
  buildDailyShareCard,
  createPlay,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  neighborsOf,
  revealedSafeCount,
  scoreRun,
  solveNoGuess,
  utcDateKey
} from "./shared/mines.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "minesweepx_muted", masterGain: 0.55 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

function loadJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; }
}
function saveJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

const state = {
  mode: "campaign",
  sectorId: 1,
  round: 1,
  seed: "sweep",
  date: utcDateKey(),
  board: null,
  play: null,
  actions: [],
  startedAt: 0,
  elapsed: 0,
  timer: null,
  flagMode: false,
  revision: 0,
  hint: null,
  cursor: -1,
  stars: loadJson("minesweepx_stars", {}),
  streak: loadJson("minesweepx_streak", { last: "", count: 0 }),
  bestSweep: Number(loadJson("minesweepx_best_sweep", 0)) || 0,
  submitted: false
};

function currentBoard() {
  if (state.mode === "daily") return getDailyBoard(state.date);
  if (state.mode === "endless") return getEndlessBoard(state.round, state.seed);
  return getCampaignBoard(state.sectorId);
}

function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
function startTimer() {
  if (state.timer) return;
  state.startedAt = Date.now() - state.elapsed;
  state.timer = setInterval(() => { state.elapsed = Date.now() - state.startedAt; renderReadouts(); }, 250);
}

function loadBoard() {
  stopTimer();
  state.board = currentBoard();
  state.play = createPlay(state.board);
  state.actions = [];
  state.elapsed = 0;
  state.hint = null;
  state.cursor = -1;
  state.submitted = false;
  $("banner").hidden = true;
  renderAll();
}

function seconds() { return Math.floor(state.elapsed / 1000); }
function pad3(n) { return String(Math.max(0, Math.min(999, n))).padStart(3, "0"); }

function starsText(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function isUnlocked(id) {
  if (id === 1) return true;
  return (state.stars["campaign:" + (id - 1)] || 0) > 0;
}

function renderLevelList() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const unlocked = isUnlocked(c.id);
    b.className = (state.sectorId === c.id && state.mode === "campaign" ? "active " : "") + (unlocked ? "" : "locked");
    const s = state.stars["campaign:" + c.id] || 0;
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span>' + c.name + '</span><span class="stars">' + (unlocked ? starsText(s) : "LOCK") + '</span><span class="meta">' + c.w + "×" + c.h + " · " + c.mines + " MINES</span>";
    b.addEventListener("click", () => {
      if (!unlocked) { setStatus("Clear " + CAMPAIGN[c.id - 2].name + " to unlock " + c.name + "."); audio.play("alarm-buzz"); return; }
      state.sectorId = c.id;
      loadBoard();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function cellSize(board) {
  const vw = window.innerWidth;
  if (vw <= 760) {
    const avail = vw - 16 - 18 - 20 - (board.w - 1) * 3;
    const byW = Math.floor(avail / board.w);
    const byH = Math.floor((window.innerHeight - 372 - (board.h - 1) * 3) / board.h);
    return Math.max(18, Math.min(40, byW, byH));
  }
  const availW = vw <= 980 ? vw - 190 - 12 - 16 - 32 - 24 : 1280 - 32 - 220 - 230 - 24 - 32 - 24;
  const availH = window.innerHeight - 262;
  return Math.max(22, Math.min(50, Math.floor(availW / board.w), Math.floor(availH / board.h)));
}

function renderBoard() {
  const board = state.board, play = state.play;
  const el = $("board");
  el.style.setProperty("--cols", board.w);
  el.style.setProperty("--cell", cellSize(board) + "px");
  el.innerHTML = "";
  const over = play.status === "won" || play.status === "lost";
  for (let i = 0; i < board.w * board.h; i++) {
    const c = document.createElement("button");
    c.type = "button";
    c.dataset.i = String(i);
    c.setAttribute("role", "gridcell");
    const v = play.view[i];
    let cls = "cell ";
    if (play.status === "lost" && board.mines[i] && v !== FLAGGED) {
      cls += "mine" + (play.hit === i ? " hit" : "");
    } else if (v === FLAGGED) {
      cls += "flagged";
      if (play.status === "lost" && !board.mines[i]) cls += " wrong";
    } else if (v === REVEALED) {
      cls += "revealed" + (board.adj[i] === 0 ? " zero" : "");
      if (board.adj[i] > 0) c.innerHTML = '<span class="n' + board.adj[i] + '">' + board.adj[i] + "</span>";
    } else {
      cls += "hidden";
    }
    if (i === board.start && play.status === "ready") cls += " start";
    if (state.hint && state.hint.cell === i) cls += " hint";
    if (state.cursor === i) cls += " cursor";
    c.className = cls;
    const x = (i % board.w) + 1, y = Math.floor(i / board.w) + 1;
    let label = "Plate " + x + "," + y;
    if (v === FLAGGED) label += " flagged";
    else if (v === REVEALED) label += board.adj[i] ? " reading " + board.adj[i] : " clear";
    else label += " unswept";
    if (i === board.start && play.status === "ready") label += ", safe start";
    c.setAttribute("aria-label", label);
    if (over) c.tabIndex = -1;
    el.appendChild(c);
  }
}

function renderReadouts() {
  const board = state.board, play = state.play;
  if (!board) return;
  const flagged = play.view.filter((v) => v === FLAGGED).length;
  const left = board.mineCount - flagged;
  const pct = Math.round((revealedSafeCount(board, play) / (board.w * board.h - board.mineCount)) * 100);
  $("mine-count").textContent = (left < 0 ? "-" : "") + pad3(Math.abs(left));
  $("timer").textContent = pad3(seconds());
  $("m-mines").textContent = String(left);
  $("m-time").textContent = String(seconds());
  $("m-clear").textContent = pct + "%";
  $("l-clear").textContent = pct + "%";
  $("l-flags").textContent = String(flagged);
  $("l-chords").textContent = String(play.chords);
  $("l-moves").textContent = String(play.moves);
  $("l-par").textContent = board.parSec + "s";
}

function renderHeader() {
  const b = state.board;
  $("board-kicker").textContent = b.code;
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.brief;
  const p = b.proof;
  const t = p.techniques;
  $("proof-strip").textContent = "SOLVER PROOF · ZERO-GUESS ✓ · " + p.steps + " DEDUCTIONS · GAUGE " + t.single + " · SUBSET " + t.subset + " · TALLY " + t.global + " · FRONTIER " + t.enumeration;
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date + " UTC";
  $("daily-streak").textContent = "STREAK " + currentStreak();
  $("endless-round").textContent = "SWEEP " + String(state.round).padStart(2, "0");
  $("endless-best").textContent = "BEST SWEEP " + String(state.bestSweep).padStart(2, "0");
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === state.mode));
}

function currentStreak() {
  const s = state.streak;
  if (!s.last) return 0;
  const today = utcDateKey();
  const yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return s.last === today || s.last === yest ? s.count : 0;
}

function renderAll() {
  renderHeader();
  renderLevelList();
  renderBoard();
  renderReadouts();
  const s = state.mode === "campaign" ? (state.stars["campaign:" + state.sectorId] || 0) : 0;
  $("l-stars").textContent = starsText(s);
  $("m-stars").textContent = starsText(s);
}

function setStatus(msg) { $("status-line").textContent = msg; }

function act(t, i) {
  const play = state.play, board = state.board;
  if (play.status === "won" || play.status === "lost") return;
  if (t !== "flag" && play.status === "ready" && i !== board.start) {
    setStatus("Begin on the emerald SAFE START plate — it is guaranteed mine-free and opens the logic.");
    audio.play("alarm-buzz");
    return;
  }
  const before = play.status;
  const ev = applyAction(board, play, { t, i });
  if (ev === "noop" || ev === "over") return;
  state.actions.push({ t, i });
  state.hint = null;
  if (before === "ready" && play.status === "playing") startTimer();
  if (ev === "flag" || ev === "unflag") audio.play("hardware-click");
  else if (ev === "boom") audio.play("alarm-buzz");
  else if (ev === "chord") audio.play("pentatonic-marimba");
  else audio.play("hardware-click");
  if (play.status === "lost") { stopTimer(); onLost(); }
  else if (play.status === "won") { stopTimer(); onWon(); }
  else if (ev === "chord") setStatus("Chord-clear: satisfied gauge swept its unflagged neighbours.");
  renderBoard();
  renderReadouts();
}

function showBanner(html, lost) {
  const b = $("banner");
  b.innerHTML = html;
  b.hidden = false;
  b.classList.toggle("lost", !!lost);
}

function onLost() {
  audio.play("alarm-buzz");
  showBanner("<b>DETONATION</b>A live mine was swept. Restart the field — the logic never required a guess.", true);
  setStatus("Detonation. Press RESTART. Tip: if a gauge's flags match its number, chord it safely.");
}

async function onWon() {
  const board = state.board;
  const scoring = scoreRun(board, state.elapsed, state.play.moves);
  audio.play("synth-chime");
  if (state.mode === "campaign") {
    const k = "campaign:" + board.id;
    state.stars[k] = Math.max(state.stars[k] || 0, scoring.stars);
    saveJson("minesweepx_stars", state.stars);
  } else if (state.mode === "daily") {
    const today = state.date;
    const s = state.streak;
    if (s.last !== today) {
      const yest = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
      s.count = s.last === yest ? s.count + 1 : 1;
      s.last = today;
      saveJson("minesweepx_streak", s);
    }
    $("share-card").textContent = buildDailyShareCard(today, board, scoring, s.count);
  } else {
    state.bestSweep = Math.max(state.bestSweep, state.round);
    saveJson("minesweepx_best_sweep", state.bestSweep);
    $("btn-next-round").hidden = false;
  }
  showBanner("<b>FIELD CLEARED</b>" + starsText(scoring.stars) + " · " + scoring.seconds + "s · SCORE " + scoring.score, false);
  setStatus("Field cleared with pure logic in " + scoring.seconds + "s (par " + board.parSec + "s).");
  renderLevelList();
  $("l-stars").textContent = starsText(scoring.stars);
  $("m-stars").textContent = starsText(scoring.stars);
  renderHeader();
  await submitRun(scoring);
}

async function submitRun() {
  if (state.submitted) return;
  state.submitted = true;
  try {
    const body = { expectedRevision: state.revision, mode: state.mode, sectorId: state.sectorId, date: state.date, round: state.round, seed: state.seed, actions: state.actions, timeMs: state.elapsed };
    const res = await fetch("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409) {
      const j = await res.json();
      state.revision = j.currentRevision;
      state.submitted = false;
      return submitRun();
    }
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision;
      $("revision-pill").textContent = "REV " + j.revision;
      if (j.shareCard) $("share-card").textContent = j.shareCard;
    }
  } catch {}
}

// Logic hint: deduce from the player's current revealed view (flags ignored for soundness).
function logicHint() {
  const board = state.board, play = state.play;
  if (play.status === "won" || play.status === "lost") return null;
  if (play.status === "ready") return { cell: board.start, text: "Open the emerald SAFE START plate." };
  const w = board.w, h = board.h;
  const revealed = (i) => play.view[i] === REVEALED;
  for (let i = 0; i < w * h; i++) {
    if (!revealed(i) || board.adj[i] === 0) continue;
    const nbs = neighborsOf(w, h, i);
    const flags = nbs.filter((x) => play.view[x] === FLAGGED && board.mines[x]).length;
    const hidden = nbs.filter((x) => play.view[x] === HIDDEN || (play.view[x] === FLAGGED && !board.mines[x]));
    if (!hidden.length) continue;
    if (board.adj[i] - flags === 0) {
      const target = hidden.find((x) => play.view[x] === HIDDEN);
      if (target !== undefined) return { cell: target, text: "Gauge " + board.adj[i] + " at " + coord(i) + " already touches all its mines — its other neighbours are safe. Chord it." };
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (!revealed(i) || board.adj[i] === 0) continue;
    const nbs = neighborsOf(w, h, i);
    const flaggedMines = nbs.filter((x) => play.view[x] === FLAGGED && board.mines[x]).length;
    const unknown = nbs.filter((x) => play.view[x] !== REVEALED);
    if (unknown.length && unknown.length === board.adj[i] - flaggedMines) {
      const target = unknown.find((x) => play.view[x] === HIDDEN && board.mines[x]);
      if (target !== undefined) return { cell: target, text: "Gauge " + board.adj[i] + " at " + coord(i) + " has exactly " + unknown.length + " hidden neighbours — flag them." };
    }
  }
  // Fall back to the solver proof's next deduction not yet applied.
  const proof = solveNoGuess(board);
  for (const step of proof.log) {
    if (play.view[step.cell] === HIDDEN) {
      return { cell: step.cell, text: (step.action === "flag" ? "Flag" : "Sweep") + " plate " + coord(step.cell) + " — deduced by the " + step.why + " rule." };
    }
  }
  return null;
}
function coord(i) { return String.fromCharCode(65 + (i % state.board.w)) + (Math.floor(i / state.board.w) + 1); }

// Input
const boardEl = $("board");
let pressTimer = null, longPressed = false, pressIdx = -1;
boardEl.addEventListener("contextmenu", (e) => {
  const c = e.target.closest(".cell");
  if (!c) return;
  e.preventDefault();
  act("flag", Number(c.dataset.i));
});
boardEl.addEventListener("pointerdown", (e) => {
  const c = e.target.closest(".cell");
  if (!c) return;
  if (e.pointerType === "touch" || e.pointerType === "pen") {
    pressIdx = Number(c.dataset.i);
    longPressed = false;
    pressTimer = setTimeout(() => { longPressed = true; act("flag", pressIdx); if (navigator.vibrate) navigator.vibrate(20); }, 380);
  }
});
function cancelPress() { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } }
boardEl.addEventListener("pointerup", cancelPress);
boardEl.addEventListener("pointercancel", cancelPress);
boardEl.addEventListener("pointerleave", cancelPress);
boardEl.addEventListener("click", (e) => {
  const c = e.target.closest(".cell");
  if (!c) return;
  if (longPressed) { longPressed = false; return; }
  const i = Number(c.dataset.i);
  const v = state.play.view[i];
  if (v === REVEALED) act("chord", i);
  else if (state.flagMode) act("flag", i);
  else act("reveal", i);
});

function setFlagMode(on) {
  state.flagMode = on;
  $("btn-mode-sweep").classList.toggle("active", !on);
  $("btn-mode-flag").classList.toggle("active", on);
  $("btn-mode-sweep").setAttribute("aria-pressed", String(!on));
  $("btn-mode-flag").setAttribute("aria-pressed", String(on));
}
$("btn-mode-sweep").addEventListener("click", () => setFlagMode(false));
$("btn-mode-flag").addEventListener("click", () => setFlagMode(true));
$("btn-restart").addEventListener("click", () => { loadBoard(); setStatus("Field reset. Tap the emerald SAFE START plate."); });
$("btn-hint").addEventListener("click", () => {
  const h = logicHint();
  if (!h) { setStatus("No hint available."); return; }
  state.hint = h;
  setStatus("LOGIC HINT · " + h.text);
  audio.play("hardware-click");
  renderBoard();
});
$("btn-next-round").addEventListener("click", () => {
  state.round = Math.min(99, state.round + 1);
  $("btn-next-round").hidden = true;
  loadBoard();
});
document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => {
  state.mode = m.dataset.mode;
  if (state.mode === "daily") state.date = utcDateKey();
  loadBoard();
}));
$("btn-mute").addEventListener("click", () => {
  const muted = !audio.isMuted();
  audio.setMuted(muted);
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("Share card copied."); } catch { setStatus("Copy failed — select the share card text manually."); }
});

window.addEventListener("keydown", (e) => {
  const b = state.board;
  if (!b) return;
  if (state.cursor < 0) state.cursor = b.start;
  const k = e.key;
  if (k === "ArrowLeft") state.cursor = state.cursor % b.w > 0 ? state.cursor - 1 : state.cursor;
  else if (k === "ArrowRight") state.cursor = state.cursor % b.w < b.w - 1 ? state.cursor + 1 : state.cursor;
  else if (k === "ArrowUp") state.cursor = state.cursor >= b.w ? state.cursor - b.w : state.cursor;
  else if (k === "ArrowDown") state.cursor = state.cursor + b.w < b.w * b.h ? state.cursor + b.w : state.cursor;
  else if (k === " " || k === "Enter") { e.preventDefault(); const v = state.play.view[state.cursor]; act(v === REVEALED ? "chord" : state.flagMode ? "flag" : "reveal", state.cursor); return; }
  else if (k === "f" || k === "F") act("flag", state.cursor);
  else if (k === "r" || k === "R") loadBoard();
  else return;
  e.preventDefault();
  renderBoard();
});
window.addEventListener("resize", () => renderBoard());

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision || 0;
      $("revision-pill").textContent = "REV " + state.revision;
      for (const l of j.levels || []) if (l.levelId && l.levelId.startsWith("campaign:")) state.stars[l.levelId] = Math.max(state.stars[l.levelId] || 0, l.stars || 0);
    }
  } catch {}
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  loadBoard();
}

window.__MINESWEEPX__ = {
  state,
  loadBoard,
  act,
  logicHint,
  applyProofSteps(n = 5) {
    const b = state.board;
    if (state.play.status === "ready") act("reveal", b.start);
    const proof = solveNoGuess(b);
    let done = 0;
    for (const step of proof.log) {
      if (done >= n) break;
      if (state.play.status !== "playing") break;
      if (step.action === "flag") { if (state.play.view[step.cell] === HIDDEN) { act("flag", step.cell); done++; } }
      else if (state.play.view[step.cell] === HIDDEN) { act("reveal", step.cell); done++; }
    }
    return done;
  }
};
window.__FORGE_SMOKE__ = () => {
  const b = getCampaignBoard(1);
  const proof = solveNoGuess(b);
  return { ok: proof.solved === true && !!state.board, zeroGuess: proof.solved, sectors: CAMPAIGN.length };
};

boot();
