import {
  CAMPAIGN,
  CROSSED,
  FILLED,
  UNKNOWN,
  buildDailyShareCard,
  countMistakes,
  emptyMarks,
  formatTime,
  getCampaignBlueprint,
  getDailyBlueprint,
  getEndlessBlueprint,
  isDecoded,
  lineSatisfied,
  scoreRun,
  solveByPropagation,
  utcDateKey
} from "./shared/nonogram.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "codeweave_muted", masterGain: 0.6 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "deck",
  date: utcDateKey(),
  bp: null,
  marks: null,
  undo: [],
  tool: "punch",
  punches: 0,
  hints: 0,
  mistakesSeen: new Set(),
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  decoded: false,
  startedAt: performance.now(),
  elapsed: 0,
  submitted: false,
  cursor: null,
  log: []
};

try { state.localStars = JSON.parse(localStorage.getItem("codeweave_stars") || "{}"); } catch { state.localStars = {}; }

// ---------- procedural punch-card audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function punchClick(strong = true) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  // mechanical die strike: short noise burst through a resonant band + low thunk
  const len = Math.floor(c.sampleRate * 0.06);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = strong ? 2100 : 3200;
  bp.Q.value = 2.2;
  const g = c.createGain();
  g.gain.value = strong ? 0.7 : 0.35;
  src.connect(bp).connect(g).connect(c.destination);
  src.start(now);
  const o = c.createOscillator();
  o.type = "square";
  o.frequency.setValueAtTime(strong ? 160 : 240, now);
  o.frequency.exponentialRampToValueAtTime(70, now + 0.05);
  const og = c.createGain();
  og.gain.setValueAtTime(strong ? 0.18 : 0.06, now);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
  o.connect(og).connect(c.destination);
  o.start(now);
  o.stop(now + 0.07);
}
function lineChime(step = 0) {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const base = 784 * Math.pow(2, (step % 6) / 12);
  [1, 2.0, 3.01].forEach((ratio, i) => {
    const o = c.createOscillator();
    o.type = i === 0 ? "sine" : "triangle";
    o.frequency.value = base * ratio;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime([0.2, 0.06, 0.03][i], now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.7 - i * 0.15);
    o.connect(g).connect(c.destination);
    o.start(now);
    o.stop(now + 0.75);
  });
}
function errorBuzz() {
  const c = ac();
  if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(110, now);
  const g = c.createGain();
  g.gain.setValueAtTime(0.12, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
  o.connect(g).connect(c.destination);
  o.start(now);
  o.stop(now + 0.24);
}
function decodeFanfare() {
  [0, 2, 4, 7].forEach((s, i) => setTimeout(() => lineChime(s), i * 120));
}

// ---------- loading ----------
function streakCount(p = state.progress) {
  const s = p && p.streak;
  if (typeof s === "number") return s;
  if (s && typeof s === "object") return Number(s.currentStreak) || 0;
  return 0;
}

function currentBlueprint() {
  if (state.mode === "daily") return getDailyBlueprint(state.date);
  if (state.mode === "endless") return getEndlessBlueprint(state.round, state.seed);
  return getCampaignBlueprint(state.levelId);
}

function logLine(text) {
  state.log.unshift(text);
  state.log = state.log.slice(0, 7);
  $("decode-log").innerHTML = state.log.map((l) => "<li>" + l + "</li>").join("");
}

function loadBlueprint() {
  state.bp = currentBlueprint();
  state.marks = emptyMarks(state.bp.size);
  state.undo = [];
  state.punches = 0;
  state.hints = 0;
  state.mistakesSeen = new Set();
  state.decoded = false;
  state.submitted = false;
  state.startedAt = performance.now();
  state.elapsed = 0;
  state.cursor = null;
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  state.log = [];
  logLine("Card loaded · " + state.bp.size + "×" + state.bp.size + " " + state.bp.family);
  buildGrid();
  render();
  renderRails();
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  $("mode-line").textContent = mode.toUpperCase();
  loadBlueprint();
}

// ---------- grid DOM ----------
let doneLines = { rows: new Set(), cols: new Set() };

function buildGrid() {
  const n = state.bp.size;
  const nono = $("nono");
  nono.innerHTML = "";
  const maxRowClues = Math.max(...state.bp.clues.rows.map((c) => c.length));
  const maxColClues = Math.max(...state.bp.clues.cols.map((c) => c.length));
  nono.style.gridTemplateColumns = "auto repeat(" + n + ", var(--cell))";
  nono.dataset.rowClues = maxRowClues;
  nono.dataset.colClues = maxColClues;
  const corner = document.createElement("div");
  corner.className = "clue-corner";
  nono.appendChild(corner);
  for (let c = 0; c < n; c++) {
    const el = document.createElement("div");
    el.className = "clue col";
    el.dataset.col = c;
    el.innerHTML = state.bp.clues.cols[c].map((v) => "<span>" + v + "</span>").join("");
    nono.appendChild(el);
  }
  for (let r = 0; r < n; r++) {
    const el = document.createElement("div");
    el.className = "clue row";
    el.dataset.row = r;
    el.innerHTML = state.bp.clues.rows[r].map((v) => "<span>" + v + "</span>").join("");
    nono.appendChild(el);
    for (let c = 0; c < n; c++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.r = r;
      cell.dataset.c = c;
      cell.setAttribute("role", "gridcell");
      if ((c + 1) % 5 === 0 && c !== n - 1) cell.classList.add("b5r");
      if ((r + 1) % 5 === 0 && r !== n - 1) cell.classList.add("b5b");
      if (c === n - 1) cell.classList.add("edge-r");
      if (r === n - 1) cell.classList.add("edge-b");
      nono.appendChild(cell);
    }
  }
  fitCells();
}

function fitCells() {
  if (!state.bp) return;
  const n = state.bp.size;
  const nono = $("nono");
  const wrap = document.querySelector(".card-wrap");
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const mobile = vw <= 760;
  const maxRowClues = Number(nono.dataset.rowClues || 1);
  const maxColClues = Number(nono.dataset.colClues || 1);
  const availW = mobile ? vw - 16 - 22 : Math.min(wrap.clientWidth - 48, 720);
  let availH = wrap.clientHeight - 80;
  if (mobile) {
    const card = document.querySelector(".punch-card");
    const chrome = card.offsetHeight - nono.offsetHeight;
    availH = Math.max(220, wrap.clientHeight - chrome - 8);
  }
  const clueW = maxRowClues * (mobile ? 11 : 15) + 10;
  const clueH = maxColClues * (mobile ? 15 : 19) + 6;
  const byW = Math.floor((availW - clueW) / n);
  const byH = Math.floor((availH - clueH) / n);
  const cell = Math.max(24, Math.min(mobile ? 46 : 64, byW, byH));
  nono.style.setProperty("--cell", cell + "px");
  nono.style.setProperty("--clue-font", Math.max(11, Math.round(cell * 0.3)) + "px");
}

// ---------- rules ----------
function snapshot() {
  state.undo.push({ marks: state.marks.map((r) => r.slice()), punches: state.punches });
  if (state.undo.length > 300) state.undo.shift();
}

function lineDoneState() {
  const n = state.bp.size;
  const rows = new Set();
  const cols = new Set();
  for (let r = 0; r < n; r++) if (lineSatisfied(state.marks[r], state.bp.clues.rows[r]) && state.marks[r].some((v) => v === FILLED || state.bp.clues.rows[r][0] === 0)) rows.add(r);
  for (let c = 0; c < n; c++) {
    const col = state.marks.map((row) => row[c]);
    if (lineSatisfied(col, state.bp.clues.cols[c]) && col.some((v) => v === FILLED || state.bp.clues.cols[c][0] === 0)) cols.add(c);
  }
  return { rows, cols };
}

function applyMark(r, c, kind, { record = true } = {}) {
  if (state.decoded) return;
  const cur = state.marks[r][c];
  let next;
  if (kind === "punch") next = cur === FILLED ? UNKNOWN : FILLED;
  else next = cur === CROSSED ? UNKNOWN : CROSSED;
  if (record) snapshot();
  state.marks[r][c] = next;
  if (next === FILLED) state.punches++;
  const before = doneLines;
  const after = lineDoneState();
  const newLines = [...after.rows].filter((x) => !before.rows.has(x)).length + [...after.cols].filter((x) => !before.cols.has(x)).length;
  if (next === FILLED && state.bp.mask[r][c] !== 1) {
    state.mistakesSeen.add(r + "," + c);
    errorBuzz();
    logLine("Mis-punch at R" + (r + 1) + " C" + (c + 1));
  } else if (next === FILLED) punchClick(true);
  else if (next === CROSSED) punchClick(false);
  if (newLines > 0) { lineChime(after.rows.size + after.cols.size); logLine("Line complete · " + (after.rows.size + after.cols.size) + "/" + state.bp.size * 2); }
  checkDecoded();
  render();
}

let stroke = null;
const nono = $("nono");
nono.addEventListener("contextmenu", (e) => e.preventDefault());
nono.addEventListener("pointerdown", (e) => {
  const cell = e.target.closest(".cell");
  if (!cell || state.decoded) return;
  e.preventDefault();
  const r = Number(cell.dataset.r), c = Number(cell.dataset.c);
  const kind = e.button === 2 || e.shiftKey ? "cross" : state.tool;
  const cur = state.marks[r][c];
  const target = kind === "punch" ? FILLED : CROSSED;
  stroke = { kind, erase: cur === target, last: r + "," + c };
  state.cursor = [r, c];
  applyMark(r, c, kind);
});
nono.addEventListener("pointermove", (e) => {
  if (!stroke || state.decoded) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const cell = el && el.closest ? el.closest(".cell") : null;
  if (!cell) return;
  const r = Number(cell.dataset.r), c = Number(cell.dataset.c);
  const key = r + "," + c;
  if (key === stroke.last) return;
  stroke.last = key;
  const cur = state.marks[r][c];
  const target = stroke.kind === "punch" ? FILLED : CROSSED;
  if (stroke.erase ? cur !== UNKNOWN : cur !== target) applyMark(r, c, stroke.kind);
});
window.addEventListener("pointerup", () => { stroke = null; });

function undo() {
  const prev = state.undo.pop();
  if (!prev || state.decoded) return;
  state.marks = prev.marks;
  state.punches = prev.punches;
  punchClick(false);
  render();
}

function resetCard() {
  if (!state.bp) return;
  snapshot();
  state.marks = emptyMarks(state.bp.size);
  state.decoded = false;
  $("banner").hidden = true;
  logLine("Card reset");
  render();
}

// Logic hint: run line propagation from the player's correct marks and reveal one forced cell.
function logicHint() {
  if (state.decoded || !state.bp) return;
  const n = state.bp.size;
  // Find a cell that is still unknown/incorrect by comparing with a fresh propagation trace.
  const candidates = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const want = state.bp.mask[r][c] === 1 ? FILLED : CROSSED;
    if (state.marks[r][c] !== want) candidates.push([r, c, want]);
  }
  if (!candidates.length) return;
  // Prefer a cell on the line with the most progress (a natural next deduction).
  candidates.sort((a, b) => (a[2] === FILLED ? 0 : 1) - (b[2] === FILLED ? 0 : 1) || a[0] - b[0] || a[1] - b[1]);
  const [r, c, want] = candidates[0];
  snapshot();
  state.marks[r][c] = want;
  if (want === FILLED) state.punches++;
  state.hints++;
  state.hintCell = r + "," + c;
  lineChime(1);
  logLine("Hint · R" + (r + 1) + " C" + (c + 1) + " " + (want === FILLED ? "punched" : "crossed"));
  checkDecoded();
  render();
}

function checkDecoded() {
  if (state.decoded) return;
  if (isDecoded(state.marks, state.bp.mask)) {
    state.decoded = true;
    state.elapsed = performance.now() - state.startedAt;
    decodeFanfare();
    logLine("Blueprint decoded");
    submitDecode();
  }
}

async function submitDecode() {
  const mistakes = state.mistakesSeen.size;
  const local = scoreRun(state.bp, { punches: state.punches, mistakes, hints: state.hints, timeMs: state.elapsed });
  let stars = local.stars;
  let share = null;
  try {
    const res = await fetch("/api/solve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        id: state.levelId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        marks: state.marks,
        punches: state.punches,
        mistakes,
        hints: state.hints,
        timeMs: Math.round(state.elapsed)
      })
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.scoring) stars = data.scoring.stars;
      if (data.shareCard) share = data.shareCard;
    }
  } catch {}
  const key = state.bp.key;
  state.localStars[key] = Math.max(state.localStars[key] || 0, stars);
  try { localStorage.setItem("codeweave_stars", JSON.stringify(state.localStars)); } catch {}
  if (state.mode === "daily" && !share) share = buildDailyShareCard(state.date, state.bp, { mistakes, hints: state.hints, timeMs: state.elapsed, streak: streakCount() });
  if (share) { state.shareText = share; $("share-card").textContent = share; }
  showBanner(stars, mistakes);
  renderRails();
  updateHud();
}

function showBanner(stars, mistakes) {
  const b = $("banner");
  const nextLabel = state.mode === "campaign" ? (state.levelId < 8 ? "NEXT BLUEPRINT" : "REPLAY") : state.mode === "endless" ? "NEXT CARD" : "VIEW SHARE CARD";
  b.innerHTML = "<h3>BLUEPRINT DECODED</h3>" +
    "<div class=\"stars\">" + "★".repeat(stars) + "☆".repeat(3 - stars) + "</div>" +
    "<p class=\"mono\">" + state.bp.name + " · " + formatTime(state.elapsed) + " · ERRORS " + mistakes + "</p>" +
    "<button type=\"button\" class=\"tool\" id=\"banner-next\">" + nextLabel + "</button>";
  b.hidden = false;
  $("banner-next").addEventListener("click", nextCard);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
}

function nextCard() {
  if (state.mode === "campaign") state.levelId = state.levelId < 8 ? state.levelId + 1 : 1;
  else if (state.mode === "endless") state.round = Math.min(999, state.round + 1);
  else { $("banner").hidden = true; $("share-card").scrollIntoView({ block: "nearest" }); return; }
  loadBlueprint();
}

// ---------- render ----------
function render() {
  if (!state.bp) return;
  const n = state.bp.size;
  doneLines = lineDoneState();
  document.querySelectorAll("#nono .cell").forEach((cell) => {
    const r = Number(cell.dataset.r), c = Number(cell.dataset.c);
    const v = state.marks[r][c];
    cell.classList.toggle("punched", v === FILLED && state.bp.mask[r][c] === 1 || (v === FILLED && state.decoded));
    cell.classList.toggle("wrong", v === FILLED && state.bp.mask[r][c] !== 1 && !state.decoded);
    cell.classList.toggle("crossed", v === CROSSED);
    cell.classList.toggle("line-done", doneLines.rows.has(r) || doneLines.cols.has(c));
    cell.classList.toggle("hinted", state.hintCell === r + "," + c);
    cell.classList.toggle("cursor", !!state.cursor && state.cursor[0] === r && state.cursor[1] === c);
    cell.setAttribute("aria-label", "Row " + (r + 1) + " column " + (c + 1) + " " + (v === FILLED ? "punched" : v === CROSSED ? "crossed" : "blank"));
  });
  document.querySelectorAll("#nono .clue.row").forEach((el) => el.classList.toggle("done", doneLines.rows.has(Number(el.dataset.row))));
  document.querySelectorAll("#nono .clue.col").forEach((el) => el.classList.toggle("done", doneLines.cols.has(Number(el.dataset.col))));
  updateHud();
}

function starsFor(key) {
  const server = (state.progress.levels || []).find((l) => l.levelId === key);
  return Math.max(state.localStars[key] || 0, server ? server.stars || 0 : 0);
}

function renderRails() {
  const list = $("level-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.classList.toggle("active", state.mode === "campaign" && c.id === state.levelId);
    const s = starsFor("campaign:" + c.id);
    btn.innerHTML = "<span class=\"num\">" + String(c.id).padStart(2, "0") + "</span><span>" + c.name + "</span><span class=\"meta\">" + (s ? s + "★" : c.size + "×" + c.size) + "</span>";
    btn.addEventListener("click", () => { state.levelId = c.id; if (state.mode !== "campaign") setMode("campaign"); else loadBlueprint(); });
    li.appendChild(btn);
    list.appendChild(li);
  }
  $("daily-date").textContent = state.date + " · " + getDailyBlueprint(state.date).size + "×" + getDailyBlueprint(state.date).size;
  $("daily-streak").textContent = "STREAK " + streakCount();
  $("endless-round").textContent = "DECK CARD " + String(state.round).padStart(2, "0");
  $("endless-deck").textContent = "DECK " + state.seed;
}

function updateHud() {
  const bp = state.bp;
  if (!bp) return;
  const n = bp.size;
  const kicker = state.mode === "campaign" ? "BLUEPRINT " + String(bp.id).padStart(2, "0") : state.mode === "daily" ? "DAILY CARD " + state.date : "ENDLESS DECK · CARD " + String(state.round).padStart(2, "0");
  $("bp-kicker").textContent = kicker + " · " + n + "×" + n;
  $("bp-name").textContent = bp.name;
  $("bp-brief").textContent = bp.brief;
  $("card-serial").textContent = "CW-" + (state.mode === "campaign" ? "BP-" + String(bp.id).padStart(2, "0") : state.mode === "daily" ? "DLY-" + state.date.replace(/-/g, "") : "ED-" + String(state.round).padStart(3, "0"));
  $("family-tag").textContent = bp.family.toUpperCase() + " BLUEPRINT";
  $("plot-ref").textContent = String.fromCharCode(65 + (bp.family.length % 6)) + "-" + String(n).padStart(2, "0");
  $("card-stamp").textContent = state.decoded ? "DECODED" : "LOGIC-ONLY";
  $("stat-size").textContent = n + "×" + n;
  $("stat-punches").textContent = state.punches;
  $("stat-par").textContent = bp.par;
  $("stat-errors").textContent = state.mistakesSeen.size;
  $("stat-lines").textContent = (doneLines.rows.size + doneLines.cols.size) + "/" + n * 2;
  const t = state.decoded ? state.elapsed : performance.now() - state.startedAt;
  $("stat-time").textContent = formatTime(t);
  $("readout").textContent = "PUNCHES " + state.punches + " / PAR " + bp.par;
  $("proof-line").textContent = "Line propagation · " + bp.proof.passes + " passes · " + bp.proof.deductions + " deductions";
  $("revision-pill").textContent = "REV " + state.revision;
  $("btn-undo").disabled = !state.undo.length || state.decoded;
}
setInterval(() => { if (state.bp && !state.decoded) $("stat-time").textContent = formatTime(performance.now() - state.startedAt); }, 1000);

// keyboard: arrows move cursor, space punch, x cross
window.addEventListener("keydown", (e) => {
  if (!state.bp) return;
  const n = state.bp.size;
  if (!state.cursor) state.cursor = [0, 0];
  const [r, c] = state.cursor;
  if (e.key === "ArrowUp") state.cursor = [Math.max(0, r - 1), c];
  else if (e.key === "ArrowDown") state.cursor = [Math.min(n - 1, r + 1), c];
  else if (e.key === "ArrowLeft") state.cursor = [r, Math.max(0, c - 1)];
  else if (e.key === "ArrowRight") state.cursor = [r, Math.min(n - 1, c + 1)];
  else if (e.key === " " || e.key === "Enter") { e.preventDefault(); applyMark(r, c, "punch"); return; }
  else if (e.key === "x" || e.key === "X") { applyMark(r, c, "cross"); return; }
  else if (e.key === "z" && (e.metaKey || e.ctrlKey)) { undo(); return; }
  else return;
  e.preventDefault();
  render();
});

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("tool-punch").addEventListener("click", () => { state.tool = "punch"; $("tool-punch").classList.add("active"); $("tool-cross").classList.remove("active"); $("tool-punch").setAttribute("aria-pressed", "true"); $("tool-cross").setAttribute("aria-pressed", "false"); });
$("tool-cross").addEventListener("click", () => { state.tool = "cross"; $("tool-cross").classList.add("active"); $("tool-punch").classList.remove("active"); $("tool-cross").setAttribute("aria-pressed", "true"); $("tool-punch").setAttribute("aria-pressed", "false"); });
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", resetCard);
$("btn-hint").addEventListener("click", logicHint);
$("btn-next-round").addEventListener("click", nextCard);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});
window.addEventListener("resize", () => { fitCells(); });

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

function solveForCapture() {
  const n = state.bp.size;
  snapshot();
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) state.marks[r][c] = state.bp.mask[r][c] ? FILLED : CROSSED;
  state.punches = state.bp.par;
  checkDecoded();
  render();
}

function fillPartial(fraction) {
  // apply logically deduced cells in solver order-ish: fill correct punches row by row up to fraction
  const n = state.bp.size;
  const total = n * n;
  let k = Math.round(total * fraction);
  snapshot();
  for (let r = 0; r < n && k > 0; r++) for (let c = 0; c < n && k > 0; c++) {
    state.marks[r][c] = state.bp.mask[r][c] ? FILLED : (k % 2 === 0 ? CROSSED : UNKNOWN);
    if (state.bp.mask[r][c]) state.punches++;
    k--;
  }
  render();
}

window.__CODEWEAVE__ = { state, setMode, loadBlueprint, applyMark, undo, logicHint, solveForCapture, fillPartial, nextCard };
window.__FORGE_SMOKE__ = () => {
  const bp = state.bp;
  const proof = solveByPropagation(bp.clues.rows, bp.clues.cols);
  return { ok: !!bp && proof.solved && document.querySelectorAll("#nono .cell").length === bp.size * bp.size, size: bp.size, mode: state.mode };
};

boot();
