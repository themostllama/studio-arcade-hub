import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN,
  buildDailyShareCard,
  findConflicts,
  formatTime,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  scoreRun,
  utcDateKey
} from "./shared/sudoku.mjs";

const audio = createAudioEngine({ storageKey: "sudogrid_muted", masterGain: 0.5 });
const $ = (id) => document.getElementById(id);

const LS_PROGRESS = "sudogrid_progress_v1";
const LS_GAME = "sudogrid_game_v1";

function loadJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

const state = {
  mode: "campaign",
  sheetId: 1,
  round: 1,
  runSeed: "draft",
  date: utcDateKey(),
  board: null,
  values: [],
  notes: [],
  selected: -1,
  pencil: false,
  undo: [],
  mistakes: 0,
  hints: 0,
  elapsed: 0,
  runningSince: 0,
  paused: false,
  solved: false,
  revision: 0,
  progress: loadJSON(LS_PROGRESS, { stars: {}, daily: {}, endlessCleared: 0, streak: 0 }),
  shareCard: "",
  log: []
};

function elapsedNow() {
  return state.elapsed + (state.runningSince ? performance.now() - state.runningSince : 0);
}
function startClock() {
  if (!state.runningSince && !state.paused && !state.solved) state.runningSince = performance.now();
}
function stopClock() {
  if (state.runningSince) { state.elapsed += performance.now() - state.runningSince; state.runningSince = 0; }
}

function gameKey() {
  return state.board ? state.board.key : "";
}

function currentBoard() {
  if (state.mode === "daily") return getDailyBoard(state.date);
  if (state.mode === "endless") return getEndlessBoard(state.round, state.runSeed);
  return getCampaignBoard(state.sheetId);
}

function logLine(text, bad = false) {
  state.log.unshift({ text, bad });
  state.log = state.log.slice(0, 9);
  const ul = $("log");
  ul.innerHTML = "";
  for (const l of state.log) {
    const li = document.createElement("li");
    li.textContent = l.text;
    if (l.bad) li.className = "bad";
    ul.appendChild(li);
  }
}

function loadBoard({ fresh = false } = {}) {
  stopClock();
  const board = currentBoard();
  state.board = board;
  const n = board.size;
  state.values = board.puzzle.flat();
  state.notes = new Array(n * n).fill(0);
  state.selected = -1;
  state.undo = [];
  state.mistakes = 0;
  state.hints = 0;
  state.elapsed = 0;
  state.runningSince = 0;
  state.paused = false;
  state.solved = false;
  state.shareCard = "";
  if (!fresh) {
    const saved = loadJSON(LS_GAME, null);
    if (saved && saved.key === board.key && Array.isArray(saved.values) && saved.values.length === n * n && !saved.solved) {
      state.values = saved.values.slice();
      state.notes = saved.notes.slice();
      state.mistakes = saved.mistakes || 0;
      state.hints = saved.hints || 0;
      state.elapsed = saved.elapsed || 0;
    }
  }
  $("banner").hidden = true;
  $("pause-cover").hidden = true;
  $("btn-pause").setAttribute("aria-pressed", "false");
  $("btn-pause").textContent = "PAUSE";
  $("btn-next-round").hidden = true;
  state.log = [];
  logLine("LOADED " + board.key.toUpperCase());
  logLine("PROOF: EXACTLY 1 SOLUTION");
  renderAll();
  persistGame();
}

function persistGame() {
  if (!state.board) return;
  saveJSON(LS_GAME, {
    key: gameKey(), mode: state.mode, sheetId: state.sheetId, round: state.round,
    values: state.values, notes: state.notes, mistakes: state.mistakes, hints: state.hints,
    elapsed: elapsedNow(), solved: state.solved
  });
}

function persistProgress() { saveJSON(LS_PROGRESS, state.progress); }

function isGiven(i) { const n = state.board.size; return state.board.puzzle[Math.floor(i / n)][i % n] !== 0; }

function snapshot() {
  state.undo.push({ values: state.values.slice(), notes: state.notes.slice(), mistakes: state.mistakes });
  if (state.undo.length > 200) state.undo.shift();
}

function peersOf(i) {
  const n = state.board.size;
  const br = n === 6 ? 2 : 3, bc = 3;
  const r = Math.floor(i / n), c = i % n;
  const set = new Set();
  for (let k = 0; k < n; k++) { set.add(r * n + k); set.add(k * n + c); }
  const r0 = Math.floor(r / br) * br, c0 = Math.floor(c / bc) * bc;
  for (let dr = 0; dr < br; dr++) for (let dc = 0; dc < bc; dc++) set.add((r0 + dr) * n + c0 + dc);
  set.delete(i);
  return set;
}

function rowsFromValues() {
  const n = state.board.size;
  const rows = [];
  for (let r = 0; r < n; r++) rows.push(state.values.slice(r * n, r * n + n));
  return rows;
}

function selectCell(i) {
  state.selected = i;
  renderBoard();
}

function enterNumber(v) {
  if (state.solved || state.paused) return;
  const i = state.selected;
  if (i < 0) { logLine("SELECT A CELL FIRST"); return; }
  if (isGiven(i)) { logLine("GIVEN CELLS ARE PRINTED", true); audio.play("hardware-click"); return; }
  const n = state.board.size;
  if (v < 1 || v > n) return;
  startClock();
  snapshot();
  if (state.pencil) {
    state.notes[i] ^= 1 << (v - 1);
    if (state.values[i]) state.values[i] = 0;
    audio.play("hardware-click", { pitchShift: 1.4 });
    renderAll(); persistGame();
    return;
  }
  if (state.values[i] === v) {
    state.values[i] = 0;
  } else {
    state.values[i] = v;
    state.notes[i] = 0;
    const sol = state.board.solution[Math.floor(i / n)][i % n];
    if (sol !== v) {
      state.mistakes++;
      logLine("R" + (Math.floor(i / n) + 1) + "C" + ((i % n) + 1) + " ← " + v + " MISTAKE", true);
      audio.play("alarm-blip");
    } else {
      for (const p of peersOf(i)) state.notes[p] &= ~(1 << (v - 1));
      logLine("R" + (Math.floor(i / n) + 1) + "C" + ((i % n) + 1) + " ← " + v);
      audio.play("hardware-click", { step: v });
    }
  }
  renderAll();
  persistGame();
  checkComplete();
}

function eraseCell() {
  if (state.solved || state.paused) return;
  const i = state.selected;
  if (i < 0 || isGiven(i)) return;
  if (!state.values[i] && !state.notes[i]) return;
  snapshot();
  state.values[i] = 0;
  state.notes[i] = 0;
  audio.play("hardware-click", { pitchShift: 0.7 });
  renderAll(); persistGame();
}

function undo() {
  if (state.solved || state.paused) return;
  const prev = state.undo.pop();
  if (!prev) return;
  state.values = prev.values; state.notes = prev.notes; state.mistakes = prev.mistakes;
  audio.play("hardware-click", { pitchShift: 0.8 });
  renderAll(); persistGame();
}

function hint() {
  if (state.solved || state.paused) return;
  const n = state.board.size;
  let i = state.selected;
  const solAt = (k) => state.board.solution[Math.floor(k / n)][k % n];
  if (i < 0 || isGiven(i) || state.values[i] === solAt(i)) {
    i = state.values.findIndex((v, k) => !isGiven(k) && v !== solAt(k));
  }
  if (i < 0) return;
  startClock();
  snapshot();
  state.values[i] = solAt(i);
  state.notes[i] = 0;
  for (const p of peersOf(i)) state.notes[p] &= ~(1 << (solAt(i) - 1));
  state.hints++;
  state.selected = i;
  state.lastHint = i;
  logLine("HINT → R" + (Math.floor(i / n) + 1) + "C" + ((i % n) + 1) + " = " + solAt(i));
  audio.play("coin-pickup");
  renderAll(); persistGame();
  checkComplete();
}

function resetSheet() {
  loadBoard({ fresh: true });
  logLine("SHEET RESET");
}

function togglePencil() {
  state.pencil = !state.pencil;
  $("btn-pencil").setAttribute("aria-pressed", String(state.pencil));
  $("pencil-state").textContent = state.pencil ? "PENCIL" : "INK";
  audio.play("hardware-click", { pitchShift: state.pencil ? 1.6 : 1 });
}

function isFilledCorrectly() {
  const n = state.board.size;
  return state.values.every((v, k) => v === state.board.solution[Math.floor(k / n)][k % n]);
}

async function checkComplete() {
  if (state.solved) return;
  if (state.values.some((v) => !v)) return;
  const conflicts = findConflicts(rowsFromValues(), state.board.size);
  if (conflicts.length || !isFilledCorrectly()) {
    logLine("GRID FULL BUT NOT SOLVED", true);
    $("banner").hidden = false;
    $("banner").innerHTML = "<h3>NOT QUITE</h3><p>The sheet is full but breaks the rules or the unique solution.</p><p>Fix the vermilion cells.</p>";
    setTimeout(() => { if (!state.solved) $("banner").hidden = true; }, 2200);
    return;
  }
  state.solved = true;
  stopClock();
  const timeMs = Math.round(state.elapsed);
  const scoring = scoreRun(state.board, { timeMs, mistakes: state.mistakes, hints: state.hints });
  audio.play("level-clear");
  recordLocal(scoring, timeMs);
  renderAll();
  persistGame();
  showWin(scoring, timeMs);
  await submitSolve(timeMs);
}

function recordLocal(scoring, timeMs) {
  const p = state.progress;
  if (state.mode === "campaign") {
    const k = state.board.key;
    p.stars[k] = Math.max(p.stars[k] || 0, scoring.stars);
  } else if (state.mode === "daily") {
    if (!p.daily[state.date]) {
      const prev = new Date(Date.UTC(+state.date.slice(0, 4), +state.date.slice(5, 7) - 1, +state.date.slice(8, 10) - 1)).toISOString().slice(0, 10);
      p.streak = p.daily[prev] ? (p.streak || 0) + 1 : 1;
    }
    p.daily[state.date] = { stars: scoring.stars, timeMs, score: scoring.score };
    state.shareCard = buildDailyShareCard(state.date, state.board, { timeMs, mistakes: state.mistakes, hints: state.hints, streak: p.streak || 0 });
  } else {
    p.endlessCleared = Math.max(p.endlessCleared || 0, state.round);
  }
  persistProgress();
}

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

async function refreshState() {
  const r = await api("/api/state?date=" + encodeURIComponent(state.date));
  if (r.status === 200 && Number.isInteger(r.data.revision)) {
    state.revision = r.data.revision;
    if (r.data.streak && typeof r.data.streak.currentStreak === "number" && r.data.streak.currentStreak > 0) {
      state.serverStreak = r.data.streak.currentStreak;
    }
    if (Array.isArray(r.data.levels)) {
      for (const l of r.data.levels) if (String(l.levelId).startsWith("campaign:")) {
        state.progress.stars[l.levelId] = Math.max(state.progress.stars[l.levelId] || 0, l.stars || 0);
      }
    }
  }
  renderSide();
}

async function submitSolve(timeMs) {
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    sheetId: state.sheetId,
    date: state.date,
    round: state.round,
    seed: state.runSeed,
    grid: state.values.slice(),
    timeMs,
    mistakes: state.mistakes,
    hints: state.hints
  };
  let r = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 409 && Number.isInteger(r.data.currentRevision)) {
    body.expectedRevision = r.data.currentRevision;
    r = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  if (r.status === 200 && Number.isInteger(r.data.revision)) {
    state.revision = r.data.revision;
    if (r.data.shareCard) state.shareCard = r.data.shareCard;
    logLine("SERVER VERIFIED · REV " + state.revision);
  } else {
    logLine("SAVED LOCALLY");
  }
  renderSide();
}

function starStr(n) { return "★".repeat(n) + (n < 3 ? "<span class=\"off\">" + "☆".repeat(3 - n) + "</span>" : ""); }
function starText(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function showWin(scoring, timeMs) {
  const b = $("banner");
  b.hidden = false;
  const nextLabel = state.mode === "campaign" ? (state.sheetId < 8 ? "NEXT SHEET →" : "CAMPAIGN COMPLETE") : state.mode === "endless" ? "NEXT ROUND →" : "COPY SHARE CARD";
  b.innerHTML = "<h3>SHEET SOLVED</h3><div class=\"stars\">" + starStr(scoring.stars) + "</div><p>" + formatTime(timeMs) + " · SCORE " + scoring.score + "</p><p>MISTAKES " + state.mistakes + " · HINTS " + state.hints + "</p><button type=\"button\" class=\"tool\" id=\"btn-win-next\">" + nextLabel + "</button>";
  const btn = $("btn-win-next");
  btn.addEventListener("click", () => {
    if (state.mode === "campaign" && state.sheetId < 8) { state.sheetId++; loadBoard(); }
    else if (state.mode === "endless") { state.round++; loadBoard(); }
    else if (state.mode === "daily") { copyShare(); }
    else { b.hidden = true; }
  });
  if (state.mode === "endless") $("btn-next-round").hidden = false;
}

async function copyShare() {
  if (!state.shareCard) return;
  try { await navigator.clipboard.writeText(state.shareCard); logLine("SHARE CARD COPIED"); $("btn-share").textContent = "COPIED ✓"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1500); }
  catch { logLine("COPY UNAVAILABLE"); }
}

function renderBoard() {
  const board = state.board;
  const n = board.size;
  const el = $("board");
  el.style.setProperty("--n", String(n));
  el.className = "board size-" + n;
  const br = n === 6 ? 2 : 3, bc = 3;
  const conflicts = new Set(findConflicts(rowsFromValues(), n));
  const selVal = state.selected >= 0 ? state.values[state.selected] : 0;
  const peers = state.selected >= 0 ? peersOf(state.selected) : new Set();
  el.innerHTML = "";
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n), c = i % n;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cell";
    cell.dataset.i = String(i);
    cell.setAttribute("role", "gridcell");
    const v = state.values[i];
    if (isGiven(i)) cell.classList.add("given");
    if ((c + 1) % bc === 0 && c !== n - 1) cell.classList.add("bx-r");
    if ((r + 1) % br === 0 && r !== n - 1) cell.classList.add("bx-b");
    if (c === n - 1) cell.classList.add("edge-r");
    if (r === n - 1) cell.classList.add("edge-b");
    if (peers.has(i)) cell.classList.add("peer");
    if (selVal && v === selVal && i !== state.selected) cell.classList.add("same");
    if (i === state.selected) cell.classList.add("selected");
    const wrong = v && !isGiven(i) && v !== board.solution[r][c];
    if (conflicts.has(i) || wrong) cell.classList.add("conflict");
    if (state.lastHint === i) cell.classList.add("hinted");
    if (v) {
      cell.textContent = String(v);
    } else if (state.notes[i]) {
      const notes = document.createElement("span");
      notes.className = "notes n" + n;
      for (let d = 1; d <= n; d++) {
        const s = document.createElement("span");
        const on = state.notes[i] & (1 << (d - 1));
        s.textContent = on ? String(d) : "";
        if (on && selVal === d) s.className = "lit";
        notes.appendChild(s);
      }
      cell.appendChild(notes);
    }
    const noteList = [];
    for (let d = 1; d <= n; d++) if (state.notes[i] & (1 << (d - 1))) noteList.push(d);
    cell.setAttribute("aria-label", "Row " + (r + 1) + " column " + (c + 1) + (v ? ", " + v + (isGiven(i) ? " given" : "") : noteList.length ? ", notes " + noteList.join(" ") : ", empty"));
    cell.addEventListener("click", () => selectCell(i));
    el.appendChild(cell);
  }
  state.lastHint = -1;
}

function renderNumpad() {
  const n = state.board.size;
  const pad = $("numpad");
  pad.innerHTML = "";
  pad.classList.toggle("cols6", n === 6);
  for (let d = 1; d <= n; d++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "num";
    const placed = state.values.filter((v) => v === d).length;
    const left = Math.max(0, n - placed);
    b.innerHTML = "<span>" + d + "</span><span class=\"left\">" + left + "</span>";
    if (left === 0) b.classList.add("done");
    b.setAttribute("aria-label", "Enter " + d + ", " + left + " left");
    b.addEventListener("click", () => enterNumber(d));
    pad.appendChild(b);
  }
}

function renderMeta() {
  const b = state.board;
  const n = b.size;
  if (state.mode === "campaign") $("board-kicker").textContent = "SHEET " + String(b.id).padStart(2, "0") + " · " + n + "×" + n;
  else if (state.mode === "daily") $("board-kicker").textContent = "DAILY GRID " + b.date + " · " + n + "×" + n;
  else $("board-kicker").textContent = "ENDLESS ROUND " + String(b.round).padStart(2, "0") + " · " + n + "×" + n;
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.brief;
  const diff = $("board-diff");
  diff.textContent = b.difficulty;
  diff.className = "diff " + b.difficulty.toLowerCase();
  $("board-clues").textContent = b.clues + " GIVENS";
  $("tb-sheet").textContent = state.mode === "campaign" ? String(b.id).padStart(2, "0") + " / 08" : state.mode === "daily" ? b.date : "R" + String(b.round).padStart(2, "0");
  $("tb-format").textContent = n + "×" + n;
  $("dim-top-label").textContent = n + " UNITS";
  $("dim-left-label").textContent = n + " UNITS";
  document.title = "SudoGrid — " + b.name;
}

function renderLedger() {
  const t = formatTime(elapsedNow());
  $("timer").textContent = t;
  $("l-time").textContent = t;
  $("l-mistakes").textContent = String(state.mistakes);
  $("l-hints").textContent = String(state.hints);
  const n = state.board.size;
  let left = 0;
  for (let k = 0; k < n * n; k++) if (state.values[k] !== state.board.solution[Math.floor(k / n)][k % n]) left++;
  $("l-left").textContent = String(left);
  const sc = scoreRun(state.board, { timeMs: elapsedNow(), mistakes: state.mistakes, hints: state.hints });
  $("l-stars").textContent = state.solved ? starText(sc.stars) : "☆☆☆";
}

function renderSide() {
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === state.mode));
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  const list = $("sheet-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const b = getCampaignBoard(c.id);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sheet-item" + (state.mode === "campaign" && state.sheetId === c.id ? " active" : "");
    const stars = state.progress.stars["campaign:" + c.id] || 0;
    btn.innerHTML = "<span class=\"num-id\">" + String(c.id).padStart(2, "0") + "</span><span class=\"nm\">" + c.name + "<span class=\"sz\">" + c.size + "×" + c.size + " · " + b.difficulty + " · " + b.clues + " GIVENS</span></span><span class=\"stars\">" + starStr(stars) + "</span>";
    btn.addEventListener("click", () => { state.sheetId = c.id; loadBoard(); });
    li.appendChild(btn);
    list.appendChild(li);
  }
  $("daily-date").textContent = state.date;
  const db = getDailyBoard(state.date);
  $("daily-size").textContent = db.size + "×" + db.size;
  const streak = Math.max(state.progress.streak || 0, state.serverStreak || 0);
  $("daily-streak").textContent = "STREAK " + streak + (state.progress.daily[state.date] ? " · SOLVED TODAY" : "");
  $("share-card").textContent = state.shareCard || (state.progress.daily[state.date] ? "Solved. Replay to mint a fresh share card." : "Finish today's grid to mint a spoiler-free share card.");
  $("btn-share").disabled = !state.shareCard;
  renderMobileBar();
  $("endless-round-label").textContent = "ROUND " + String(state.round).padStart(2, "0");
  $("endless-cleared").textContent = "CLEARED " + (state.progress.endlessCleared || 0);
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(Boolean(audio.isMuted())));
}

function renderMobileBar() {
  const bar = $("mobile-bar");
  bar.innerHTML = "";
  if (state.mode === "campaign") {
    bar.className = "mobile-bar chips";
    for (const c of CAMPAIGN) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (state.sheetId === c.id ? " active" : "");
      const stars = state.progress.stars["campaign:" + c.id] || 0;
      b.innerHTML = "<b>" + String(c.id).padStart(2, "0") + "</b><small>" + c.size + "×" + c.size + "</small>" + (stars ? "<i>" + "★".repeat(stars) + "</i>" : "");
      b.setAttribute("aria-label", "Sheet " + c.id + " " + c.name + ", " + stars + " stars");
      b.addEventListener("click", () => { state.sheetId = c.id; loadBoard(); });
      bar.appendChild(b);
    }
  } else if (state.mode === "daily") {
    bar.className = "mobile-bar row";
    const streak = Math.max(state.progress.streak || 0, state.serverStreak || 0);
    const info = document.createElement("span");
    info.className = "mono";
    info.textContent = "UTC " + state.date + " · STREAK " + streak;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tool small";
    btn.textContent = "COPY SHARE CARD";
    btn.disabled = !state.shareCard;
    btn.addEventListener("click", copyShare);
    bar.append(info, btn);
  } else {
    bar.className = "mobile-bar row";
    const info = document.createElement("span");
    info.className = "mono";
    info.textContent = "ROUND " + String(state.round).padStart(2, "0") + " · CLEARED " + (state.progress.endlessCleared || 0);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tool small";
    btn.textContent = "NEXT ROUND →";
    btn.hidden = !state.solved;
    btn.addEventListener("click", () => { state.round++; loadBoard(); });
    bar.append(info, btn);
  }
}

function renderAll() {
  renderMeta();
  renderBoard();
  renderNumpad();
  renderLedger();
  renderSide();
}

function setMode(mode) {
  if (mode === state.mode) return;
  persistGame();
  state.mode = mode;
  loadBoard();
}

function togglePause() {
  if (state.solved) return;
  if (state.paused) {
    state.paused = false;
    $("pause-cover").hidden = true;
    startClock();
  } else {
    stopClock();
    state.paused = true;
    $("pause-cover").hidden = false;
  }
  $("btn-pause").setAttribute("aria-pressed", String(state.paused));
  $("btn-pause").textContent = state.paused ? "RESUME" : "PAUSE";
  renderLedger();
}

function moveSelection(dr, dc) {
  const n = state.board.size;
  let i = state.selected < 0 ? 0 : state.selected;
  let r = Math.floor(i / n) + dr, c = (i % n) + dc;
  r = (r + n) % n; c = (c + n) % n;
  selectCell(r * n + c);
}

document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => setMode(m.dataset.mode)));
$("btn-undo").addEventListener("click", undo);
$("btn-erase").addEventListener("click", eraseCell);
$("btn-pencil").addEventListener("click", togglePencil);
$("btn-hint").addEventListener("click", hint);
$("btn-reset").addEventListener("click", resetSheet);
$("btn-pause").addEventListener("click", togglePause);
$("pause-cover").addEventListener("click", togglePause);
$("btn-share").addEventListener("click", copyShare);
$("btn-next-round").addEventListener("click", () => { state.round++; loadBoard(); });
$("btn-mute").addEventListener("click", () => { audio.toggleMute(); renderSide(); });

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (/^[1-9]$/.test(k)) { enterNumber(Number(k)); e.preventDefault(); }
  else if (k === "ArrowUp") { moveSelection(-1, 0); e.preventDefault(); }
  else if (k === "ArrowDown") { moveSelection(1, 0); e.preventDefault(); }
  else if (k === "ArrowLeft") { moveSelection(0, -1); e.preventDefault(); }
  else if (k === "ArrowRight") { moveSelection(0, 1); e.preventDefault(); }
  else if (k === "Backspace" || k === "Delete" || k === "0") { eraseCell(); e.preventDefault(); }
  else if (k === "n" || k === "N") togglePencil();
  else if (k === "u" || k === "U") undo();
  else if (k === "h" || k === "H") hint();
  else if (k === "p" || k === "P") togglePause();
});

setInterval(() => { if (state.board && state.runningSince) renderLedger(); }, 250);
document.addEventListener("visibilitychange", () => { if (document.hidden && !state.paused && !state.solved && state.runningSince) togglePause(); });

// Restore last session's mode/sheet.
const lastGame = loadJSON(LS_GAME, null);
if (lastGame && ["campaign", "daily", "endless"].includes(lastGame.mode)) {
  state.mode = lastGame.mode;
  if (Number.isInteger(lastGame.sheetId) && lastGame.sheetId >= 1 && lastGame.sheetId <= 8) state.sheetId = lastGame.sheetId;
  if (Number.isInteger(lastGame.round) && lastGame.round >= 1) state.round = lastGame.round;
}
loadBoard();
refreshState();

window.__SUDOGRID__ = {
  renderSide,
  renderLedger,
  state,
  loadBoard,
  setMode,
  selectCell,
  enterNumber,
  togglePencil,
  hint,
  eraseCell,
  undo,
  /** Fill the first k empty cells correctly (for captures). */
  fillCorrect(k) {
    const n = state.board.size;
    let done = 0;
    for (let i = 0; i < n * n && done < k; i++) {
      if (!isGiven(i) && !state.values[i]) {
        state.values[i] = state.board.solution[Math.floor(i / n)][i % n];
        done++;
      }
    }
    renderAll();
  },
  /** Put pencil notes (candidate masks) into the first k empty cells. */
  addNotes(k) {
    const n = state.board.size;
    let done = 0;
    for (let i = 0; i < n * n && done < k; i++) {
      if (!isGiven(i) && !state.values[i]) {
        const r = Math.floor(i / n), c = i % n;
        let mask = 0;
        for (let d = 1; d <= n; d++) if ((r + c + d) % 3 !== 0) mask |= 1 << (d - 1);
        state.notes[i] = mask || 0b101;
        done++;
      }
    }
    renderAll();
  },
  /** Force a conflicting entry for captures. */
  forceConflict() {
    const n = state.board.size;
    for (let i = 0; i < n * n; i++) {
      if (isGiven(i) || state.values[i]) continue;
      const r = Math.floor(i / n);
      const rowVals = state.values.slice(r * n, r * n + n).filter(Boolean);
      if (rowVals.length) {
        state.values[i] = rowVals[0];
        state.notes[i] = 0;
        state.selected = i;
        state.mistakes++;
        renderAll();
        return i;
      }
    }
    return -1;
  },
  solveAll() {
    const n = state.board.size;
    for (let i = 0; i < n * n; i++) state.values[i] = state.board.solution[Math.floor(i / n)][i % n];
    renderAll();
    return checkComplete();
  }
};
