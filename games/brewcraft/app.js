import {
  CAMPAIGN,
  BEANS,
  LIMITS,
  POUR_RATE,
  createShift,
  applyAction,
  scoreShift,
  buildShareCard,
  cupGrades,
  resolveShift,
  utcDateKey,
  fmtTime,
  botPlanForCup,
  espressoFlow
} from "./shared/brew.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("field");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "brewcraft_muted", masterGain: 0.45 });

const LS_KEY = "brewcraft_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal(p) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {}
}

const S = {
  mode: "campaign",
  shiftId: 1,
  date: utcDateKey(),
  seed: "arcade",
  shift: null,
  game: null,
  phase: "menu", // menu | play | result
  log: [],
  revision: 0,
  progress: loadLocal(),
  submitted: false,
  demo: false,
  demoQueue: [],
  shareCard: "",
  tampHolding: false,
  pourHolding: false,
  lastTs: 0,
  bannerT: 0,
  steam: 0
};
S.progress.levels = S.progress.levels || {};
S.progress.daily = S.progress.daily || {};
S.progress.best = S.progress.best || 0;
S.progress.rush = S.progress.rush || [];

function sfx(name, step = 0) {
  try { audio.play(name, { step }); } catch {}
}

function shiftDate(ds, n) {
  const [y, m, d] = ds.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function computeLocalStreak() {
  const daily = S.progress.daily || {};
  let cursor = daily[S.date] ? S.date : shiftDate(S.date, -1);
  let n = 0;
  while (daily[cursor]) { n++; cursor = shiftDate(cursor, -1); }
  return n;
}

function currentShift() {
  return resolveShift({ mode: S.mode, id: S.shiftId, date: S.date, seed: S.seed });
}

function logAction(a) {
  const last = S.log[S.log.length - 1];
  if (a.type === "wait" && last && last.type === "wait") { last.dt = Math.round((last.dt + a.dt) * 1000) / 1000; return; }
  if ((a.type === "grind" || a.type === "tamp" || a.type === "temp") && last && last.type === a.type) { last.value = a.value; return; }
  S.log.push({ ...a });
}

function act(a, record = true) {
  if (!S.game || S.game.status !== "playing") return;
  if (record) logAction(a);
  applyAction(S.game, a);
  handleEvents();
  if (S.game.status !== "playing") finish();
  syncHud();
}

function handleEvents() {
  for (const e of S.game.events || []) {
    if (e.type === "serve") {
      sfx(e.score >= 80 ? "synth-chime" : "hardware-click", Math.round(e.score / 20));
      banner(e.score >= 92 ? "PERFECT CUP" : e.score >= 80 ? "GREAT CUP" : e.score >= 60 ? "GOOD CUP" : "OFF RECIPE");
    } else if (e.type === "walked") {
      sfx("alarm-buzz");
      banner("GUEST WALKED OUT");
    } else if (e.type === "pump") sfx("drop-d-pluck");
    else if (e.type === "stop") sfx("hardware-click");
    else if (e.type === "bloom") sfx("pentatonic-marimba");
  }
}

function banner(text) {
  const b = $("banner");
  b.textContent = text;
  b.classList.remove("hidden");
  S.bannerT = 1.6;
}

function prepare(showMenu) {
  S.shift = currentShift();
  S.game = createShift(S.shift);
  S.log = [];
  S.submitted = false;
  S.demoQueue = [];
  S.tampHolding = false;
  if (showMenu) {
    S.phase = "menu";
    showOverlay("menu");
  }
  setModeButtons();
  renderPanels();
  syncHud();
}

function start() {
  if (S.phase === "play") return;
  S.shift = currentShift();
  S.game = createShift(S.shift);
  S.log = [];
  S.submitted = false;
  S.phase = "play";
  $("overlay").classList.add("hidden");
  $("gear-drawer").classList.add("hidden");
  $("status-line").textContent = "BAR OPEN · " + S.shift.title.toUpperCase();
  audio.unlock && audio.unlock();
  syncHud();
}

function showOverlay(kind) {
  const ov = $("overlay");
  ov.classList.remove("hidden");
  const next = $("btn-next");
  const gear = $("btn-gear");
  next.classList.add("hidden");
  gear.classList.add("hidden");
  $("ov-stars").textContent = "";
  $("ov-cups").innerHTML = "";
  if (kind === "menu") {
    $("ov-kicker").textContent = S.mode === "daily" ? "DAILY ROAST · " + S.date : S.mode === "endless" ? "ENDLESS RUSH" : "CAFE CAMPAIGN";
    $("ov-title").textContent = S.shift.name;
    $("ov-text").textContent = S.shift.brief;
    $("btn-start").textContent = "OPEN BAR";
    $("btn-start").classList.remove("hidden");
  }
}

function finish() {
  if (S.phase === "result") return;
  S.phase = "result";
  S.tampHolding = false;
  S.pourHolding = false;
  const scoring = scoreShift(S.game);
  scoring.cupGrades = cupGrades(S.game);
  const ov = $("overlay");
  ov.classList.remove("hidden");
  $("btn-start").textContent = "REPLAY SHIFT";
  $("btn-start").classList.remove("hidden");
  $("btn-gear").classList.remove("hidden");
  const next = $("btn-next");
  if (S.mode === "campaign" && scoring.won && S.shiftId < CAMPAIGN.length) next.classList.remove("hidden");
  else next.classList.add("hidden");
  $("ov-kicker").textContent = scoring.won ? "SHIFT CLOSED · BAR TABBED" : "SHIFT CLOSED";
  $("ov-title").textContent = S.mode === "endless" ? "Rush over · " + scoring.score : (scoring.won ? "Service complete" : "Service fell short");
  $("ov-text").textContent = "Average cup " + scoring.average + " · " + scoring.cupsServed + " served" + (scoring.walked ? " · " + scoring.walked + " walked" : "") + " · best combo x" + scoring.maxCombo;
  $("ov-stars").textContent = S.mode === "endless" ? "" : "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  $("ov-cups").innerHTML = S.game.cups.map((c) => "<span>" + c.drink + " " + c.score + "</span>").join("");
  saveProgressLocal(scoring);
  if (S.mode === "daily") {
    S.shareCard = buildShareCard(S.date, scoring);
    $("share-card").textContent = S.shareCard;
  }
  submitRun();
  syncHud();
}

function saveProgressLocal(scoring) {
  const p = S.progress;
  if (S.mode === "campaign" && scoring.won) {
    const k = "campaign:" + S.shiftId;
    const prev = p.levels[k] || { stars: 0, score: 0 };
    p.levels[k] = { stars: Math.max(prev.stars, scoring.stars), score: Math.max(prev.score, scoring.score) };
  }
  if (S.mode === "daily" && scoring.won) {
    const prev = p.daily[S.date] || { stars: 0, score: 0 };
    p.daily[S.date] = { stars: Math.max(prev.stars, scoring.stars), score: Math.max(prev.score, scoring.score) };
  }
  if (S.mode === "endless") {
    p.best = Math.max(p.best, scoring.score);
    p.rush = [scoring.score, ...(p.rush || [])].sort((a, b) => b - a).slice(0, 5);
  }
  saveLocal(p);
  renderPanels();
}

async function submitRun() {
  if (S.submitted) return;
  S.submitted = true;
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: S.revision, mode: S.mode, shiftId: S.shiftId, date: S.date, seed: S.seed, actions: S.log })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authoritative) {
      S.revision = data.revision;
      if (data.shareCard) { S.shareCard = data.shareCard; $("share-card").textContent = data.shareCard; }
      if (data.state) applyServerState(data.state);
      $("status-line").textContent = "SHIFT VERIFIED BY SERVER REPLAY · REV " + S.revision;
    } else if (res.status === 409) {
      await loadProgress();
      $("status-line").textContent = "REVISION RESYNCED · PROGRESS SAVED LOCALLY";
    }
  } catch {
    $("status-line").textContent = "OFFLINE · PROGRESS SAVED LOCALLY";
  }
}

function applyServerState(st) {
  if (!st || typeof st.revision !== "number") return;
  S.revision = st.revision;
  const p = S.progress;
  for (const l of st.levels || []) {
    const prev = p.levels[l.levelId] || { stars: 0, score: 0 };
    p.levels[l.levelId] = { stars: Math.max(prev.stars, l.stars || 0), score: Math.max(prev.score, l.bestScore || 0) };
  }
  for (const d of st.dailyRuns || []) {
    if (d.completed) p.daily[d.dateStr] = { stars: Math.max((p.daily[d.dateStr] || {}).stars || 0, d.stars || 0), score: d.score || 0 };
  }
  for (const e of st.leaderboard || []) p.best = Math.max(p.best || 0, e.score || 0);
  saveLocal(p);
  $("revision-pill").textContent = "REV " + S.revision;
  const streak = st.streak ? st.streak.currentStreak : computeLocalStreak();
  $("streak-pill").textContent = "STREAK " + (streak || 0);
  renderPanels();
}

async function loadProgress() {
  try {
    const res = await fetch("/api/state");
    const data = await res.json();
    if (data && data.service === "brewcraft") applyServerState(data);
    else $("streak-pill").textContent = "STREAK " + computeLocalStreak();
  } catch {
    $("streak-pill").textContent = "STREAK " + computeLocalStreak();
  }
}

function starsText(n) { return "★".repeat(n || 0) + "☆".repeat(3 - (n || 0)); }

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
  $("campaign-panel").classList.toggle("hidden", S.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", S.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", S.mode !== "endless");
}

function renderPanels() {
  const list = $("shift-list");
  const mob = $("mobile-shifts");
  list.innerHTML = "";
  mob.innerHTML = "";
  for (const c of CAMPAIGN) {
    const rec = S.progress.levels["campaign:" + c.id] || { stars: 0 };
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = S.mode === "campaign" && S.shiftId === c.id ? "active" : "";
    b.innerHTML = "<span>0" + c.id + " " + c.name + "</span><span class=\"stars\">" + starsText(rec.stars) + "</span>";
    b.addEventListener("click", () => { S.mode = "campaign"; S.shiftId = c.id; S.phase = "menu"; prepare(true); });
    li.appendChild(b);
    list.appendChild(li);
    const mb = b.cloneNode(true);
    mb.addEventListener("click", () => { S.mode = "campaign"; S.shiftId = c.id; S.phase = "menu"; prepare(true); });
    mob.appendChild(mb);
  }
  $("daily-date").textContent = S.date;
  const board = $("board");
  const rush = S.progress.rush || [];
  board.innerHTML = rush.length ? rush.map((s) => "<li>" + s + "</li>").join("") : "<li>No rushes yet</li>";
}

function order() {
  const g = S.game;
  return g.orders[Math.min(g.index, g.orders.length - 1)];
}

function syncHud() {
  const g = S.game;
  if (!g) return;
  const c = g.cup;
  const o = order();
  $("shift-name").textContent = S.shift.title.toUpperCase();
  $("shift-brief").textContent = S.shift.brief;
  $("tk-guest").textContent = "FOR " + o.guest.toUpperCase() + " · " + (g.index + 1) + " OF " + (S.mode === "endless" ? "∞" : g.orders.length);
  $("tk-drink").textContent = o.drinkName;
  $("tk-bean").textContent = o.beanName.replace(/^\w+ /, "");
  $("tk-bean").title = o.beanName;
  $("tk-dose").textContent = o.dose + " g";
  $("tk-ratio").textContent = "1:" + o.ratio;
  $("tk-target").textContent = o.targetYield + " g";
  $("tk-note").textContent = o.note + " · " + BEANS[o.bean].roast + " roast";
  const q = $("queue");
  const upcoming = g.orders.slice(g.index, g.index + 5);
  q.innerHTML = upcoming.map((x, i) => "<span class=\"" + (i === 0 ? "now" : "") + "\">" + x.drinkName + "</span>").join("");

  $("out-grind").textContent = c.grind.toFixed(1);
  $("rng-grind").value = c.grind;
  $("out-tamp").textContent = c.tamp.toFixed(0) + " lb";
  $("tamp-fill").style.width = (c.tamp / 40 * 100) + "%";
  $("out-temp").textContent = c.temp.toFixed(1) + " °C";
  $("rng-temp").value = c.temp;
  const pour = o.method === "pourover";
  $("tamp-block").style.opacity = pour ? "0.45" : "1";
  $("btn-tamp").textContent = pour ? "NO TAMP · POUR-OVER" : (S.tampHolding ? "TAMPING…" : "HOLD TO TAMP");

  const brewBtn = $("btn-brew");
  const stopBtn = $("btn-stop");
  const serveBtn = $("btn-serve");
  if (pour) {
    if (c.phase === "dial") { brewBtn.textContent = "START BLOOM"; brewBtn.disabled = false; }
    else if (c.phase === "bloom") { brewBtn.textContent = "END BLOOM"; brewBtn.disabled = false; }
    else if (c.phase === "pouring") { brewBtn.textContent = c.pouring ? "POURING…" : "HOLD TO POUR"; brewBtn.disabled = false; }
    else { brewBtn.textContent = "DRAWN DOWN"; brewBtn.disabled = true; }
    stopBtn.textContent = "BLOOM " + (c.bloomAt != null ? c.bloomAt.toFixed(0) : (c.phase === "bloom" ? c.t.toFixed(0) : "—")) + " s";
    stopBtn.disabled = true;
  } else {
    brewBtn.textContent = "PULL SHOT";
    brewBtn.disabled = c.phase !== "dial";
    stopBtn.textContent = "STOP SHOT";
    stopBtn.disabled = c.phase !== "brewing";
  }
  serveBtn.disabled = c.phase !== "drawn";

  const timer = $("stat-timer");
  if (pour) {
    timer.textContent = fmtTime(c.t);
    $("sweet-label").textContent = "WINDOW 2:30–3:30";
    $("stat-scale").textContent = c.water.toFixed(1) + " g";
    $("ratio-label").textContent = "POURED 1:" + (c.water / o.dose).toFixed(1);
    timer.classList.toggle("sweet-hit", c.t >= 150 && c.t <= 210);
  } else {
    timer.textContent = c.t.toFixed(1).padStart(4, "0");
    $("sweet-label").textContent = "SWEET 27–32 s";
    $("stat-scale").textContent = c.yield.toFixed(1) + " g";
    $("ratio-label").textContent = "RATIO 1:" + (c.yield / o.dose).toFixed(2) + " · TARGET 1:" + o.ratio;
    const inSweet = c.t >= 27 && c.t <= 32;
    timer.classList.toggle("sweet-hit", inSweet && c.phase !== "dial");
    timer.classList.toggle("bad", c.phase !== "dial" && c.t > 32);
  }

  const sc = scoreShift(g);
  $("stat-score").textContent = String(g.score);
  $("stat-avg").textContent = g.cups.length ? String(sc.average) : "—";
  $("stat-combo").textContent = "x" + g.combo;
  $("stat-cups").textContent = g.cups.length + "/" + (S.mode === "endless" ? "∞" : g.orders.length);
  $("stat-strikes").textContent = "●".repeat(g.strikes) + "○".repeat(Math.max(0, 3 - g.strikes));
  if (S.shift.patience > 0 && o.patience > 0) {
    const left = Math.max(0, o.patience - g.orderClock);
    $("stat-patience").textContent = Math.ceil(left) + " s";
  } else $("stat-patience").textContent = "—";

  const log = $("cup-log");
  if (!g.cups.length) log.innerHTML = "<li class=\"empty\">No cups served yet.</li>";
  else log.innerHTML = g.cups.map((x) => "<li class=\"" + (x.score >= 92 ? "perfect" : x.score < 45 ? "bad" : "") + "\"><span>" + x.guest + " · " + x.drink + "</span><span>" + x.grade + " " + x.score + "</span></li>").join("");
}

// ---------------------------------------------------------------- controls
function setGrind(v) { if (S.phase !== "play") return; act({ type: "grind", value: v }); }
function setTemp(v) { if (S.phase !== "play") return; act({ type: "temp", value: v }); }

$("rng-grind").addEventListener("input", (e) => setGrind(Number(e.target.value)));
$("rng-temp").addEventListener("input", (e) => setTemp(Number(e.target.value)));
document.querySelectorAll(".step").forEach((b) => {
  b.addEventListener("click", () => {
    if (S.phase !== "play" || !S.game) return;
    const dir = Number(b.dataset.dir);
    if (b.dataset.step === "grind") setGrind(Math.round((S.game.cup.grind + dir * 0.2) * 10) / 10);
    else setTemp(Math.round((S.game.cup.temp + dir * 0.5) * 10) / 10);
    sfx("hardware-click");
  });
});

const tampBtn = $("btn-tamp");
function tampStart(e) {
  if (S.phase !== "play" || !S.game || S.game.cup.phase !== "dial" || order().method !== "espresso") return;
  e.preventDefault();
  S.tampHolding = true;
  if (S.game.cup.tamp > 2) act({ type: "tamp", value: 0 });
  tampBtn.textContent = "TAMPING…";
}
function tampEnd() {
  if (!S.tampHolding) return;
  S.tampHolding = false;
  sfx("drop-d-pluck", 2);
  syncHud();
}
tampBtn.addEventListener("pointerdown", tampStart);
window.addEventListener("pointerup", tampEnd);
window.addEventListener("pointercancel", tampEnd);

function brewPress() {
  if (S.phase !== "play" || !S.game) return;
  const c = S.game.cup;
  const pour = order().method === "pourover";
  if (!pour) {
    if (c.phase === "dial") act({ type: "start" });
    return;
  }
  if (c.phase === "dial") act({ type: "start" });
  else if (c.phase === "bloom") act({ type: "bloomEnd" });
}
$("btn-brew").addEventListener("click", brewPress);
$("btn-brew").addEventListener("pointerdown", (e) => {
  if (S.phase !== "play" || !S.game) return;
  const c = S.game.cup;
  if (order().method === "pourover" && c.phase === "pouring") {
    e.preventDefault();
    S.pourHolding = true;
    act({ type: "pourOn" });
  }
});
function pourRelease() {
  if (!S.pourHolding) return;
  S.pourHolding = false;
  if (S.game && S.game.cup.pouring) act({ type: "pourOff" });
}
window.addEventListener("pointerup", pourRelease);
$("btn-stop").addEventListener("click", () => { if (S.phase === "play") act({ type: "stop" }); });
$("btn-serve").addEventListener("click", () => { if (S.phase === "play") act({ type: "serve" }); });

$("btn-start").addEventListener("click", () => {
  if (S.phase === "result") { S.phase = "menu"; prepare(false); }
  start();
});
$("btn-next").addEventListener("click", () => {
  S.shiftId = Math.min(CAMPAIGN.length, S.shiftId + 1);
  S.phase = "menu";
  prepare(false);
  start();
});
$("btn-restart").addEventListener("click", () => { S.phase = "menu"; prepare(false); start(); });
$("btn-demo").addEventListener("click", () => {
  S.demo = !S.demo;
  $("btn-demo").setAttribute("aria-pressed", String(S.demo));
  $("btn-demo").textContent = S.demo ? "DEMO ON" : "DEMO BARISTA";
  if (S.demo && S.phase !== "play") start();
  S.demoQueue = [];
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  S.mode = b.dataset.mode;
  S.phase = "menu";
  prepare(true);
}));
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = S.shareCard || "BREWCRAFT DAILY ROAST " + S.date + "\nPlay today's roast.";
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "SHARE CARD COPIED"; }
  catch { $("share-card").textContent = text; $("status-line").textContent = "SHARE CARD READY BELOW"; }
});

function openGear() { $("gear-drawer").classList.remove("hidden"); }
function closeGear() { $("gear-drawer").classList.add("hidden"); }
$("btn-gear").addEventListener("click", openGear);
$("btn-gear-close").addEventListener("click", closeGear);
$("btn-gear-skip").addEventListener("click", closeGear);

window.addEventListener("keydown", (e) => {
  if (e.repeat && e.key !== "t" && e.key !== "T") return;
  const k = e.key;
  if (S.phase !== "play" || !S.game) {
    if (k === "Enter" || k === " ") { e.preventDefault(); $("btn-start").click(); }
    return;
  }
  const c = S.game.cup;
  if (k === "ArrowLeft") { e.preventDefault(); setGrind(c.grind - 0.2); }
  else if (k === "ArrowRight") { e.preventDefault(); setGrind(c.grind + 0.2); }
  else if (k === "ArrowUp") { e.preventDefault(); setTemp(c.temp + 0.5); }
  else if (k === "ArrowDown") { e.preventDefault(); setTemp(c.temp - 0.5); }
  else if (k === "t" || k === "T") {
    if (!S.tampHolding && c.phase === "dial" && order().method === "espresso") { S.tampHolding = true; if (c.tamp > 2) act({ type: "tamp", value: 0 }); }
  } else if (k === " ") {
    e.preventDefault();
    const pour = order().method === "pourover";
    if (!pour) {
      if (c.phase === "dial") act({ type: "start" });
      else if (c.phase === "brewing") act({ type: "stop" });
      else if (c.phase === "drawn") act({ type: "serve" });
    } else {
      if (c.phase === "dial") act({ type: "start" });
      else if (c.phase === "bloom") act({ type: "bloomEnd" });
      else if (c.phase === "pouring" && !c.pouring) act({ type: "pourOn" });
      else if (c.phase === "drawn") act({ type: "serve" });
    }
  } else if (k === "Enter" && c.phase === "drawn") act({ type: "serve" });
});
window.addEventListener("keyup", (e) => {
  if (e.key === "t" || e.key === "T") tampEnd();
  if (e.key === " " && S.game && S.game.cup.pouring) act({ type: "pourOff" });
});

// ---------------------------------------------------------------- demo
function demoStep(dt) {
  if (!S.demo || S.phase !== "play" || !S.game || S.game.status !== "playing") return;
  const g = S.game;
  if (!S.demoQueue.length && g.cup.phase === "dial") {
    S.demoQueue = botPlanForCup(order()).map((a) => ({ ...a }));
    S.demoWait = 0;
  }
  let budget = dt;
  let guard = 0;
  while (S.demoQueue.length && guard++ < 40 && S.phase === "play") {
    const a = S.demoQueue[0];
    if (a.type === "wait") {
      const chunk = Math.min(a.dt, budget);
      if (a.untilDrawn && g.cup.phase === "drawn") { S.demoQueue.shift(); continue; }
      if (chunk > 0) { act({ type: "wait", dt: chunk }); a.dt -= chunk; budget -= chunk; }
      if (a.dt <= 1e-6) S.demoQueue.shift();
      if (budget <= 1e-6) break;
    } else {
      if (a.untilDrawn) { S.demoQueue.shift(); continue; }
      act(a);
      S.demoQueue.shift();
    }
  }
}

// ---------------------------------------------------------------- loop
function frame(ts) {
  const dt = Math.min(0.1, S.lastTs ? (ts - S.lastTs) / 1000 : 0.016);
  S.lastTs = ts;
  if (S.phase === "play" && S.game && S.game.status === "playing") {
    if (S.tampHolding && S.game.cup.phase === "dial") {
      const next = Math.min(40, S.game.cup.tamp + dt * 22);
      act({ type: "tamp", value: Math.round(next * 10) / 10 });
      if (next >= 40) S.tampHolding = false;
    }
    if (S.demo) demoStep(dt);
    else act({ type: "wait", dt: Math.round(dt * 1000) / 1000 });
    S.steam += dt;
  }
  if (S.bannerT > 0) {
    S.bannerT -= dt;
    if (S.bannerT <= 0) $("banner").classList.add("hidden");
  }
  draw();
  if (S.phase === "play") syncHud();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- art
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr));
  const h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: r.width, h: r.height };
}

function wood(w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#2a1c15");
  g.addColorStop(0.55, "#1d140f");
  g.addColorStop(1, "#140e0b");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // back shelf
  ctx.fillStyle = "#3a271c";
  ctx.fillRect(0, h * 0.62, w, h * 0.06);
  ctx.fillStyle = "#d4743b";
  ctx.fillRect(0, h * 0.675, w, 3);
  // counter
  const cg = ctx.createLinearGradient(0, h * 0.72, 0, h);
  cg.addColorStop(0, "#5a3a26");
  cg.addColorStop(0.15, "#4a2f1f");
  cg.addColorStop(1, "#2c1c13");
  ctx.fillStyle = cg;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);
  ctx.strokeStyle = "rgba(20, 10, 6, 0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    const y = h * 0.74 + i * (h * 0.028);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 24) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 2.2);
    ctx.stroke();
  }
  // tile backsplash
  ctx.save();
  ctx.globalAlpha = 0.35;
  for (let y = 0; y < h * 0.6; y += 22) {
    for (let x = (Math.floor(y / 22) % 2) * 16; x < w; x += 32) {
      ctx.strokeStyle = "#6b4630";
      ctx.strokeRect(x + 1, y + 1, 30, 20);
    }
  }
  ctx.restore();
}

function drawMachine(w, h, c, o) {
  const mx = w * 0.30;
  const base = h * 0.72;
  const mw = Math.min(w * 0.42, 360);
  const mh = h * 0.46;
  // body
  const body = ctx.createLinearGradient(mx, base - mh, mx + mw, base);
  body.addColorStop(0, "#f0a36a");
  body.addColorStop(0.35, "#d4743b");
  body.addColorStop(0.7, "#a8542a");
  body.addColorStop(1, "#6e3518");
  ctx.fillStyle = body;
  roundRect(mx, base - mh, mw, mh, 10);
  ctx.fill();
  // top warmer
  ctx.fillStyle = "#8a4a28";
  roundRect(mx + 8, base - mh - 10, mw - 16, 14, 4);
  ctx.fill();
  ctx.fillStyle = "#eab308";
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.ellipse(mx + 40 + i * 34, base - mh - 12, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f4efe4";
    ctx.beginPath();
    ctx.ellipse(mx + 40 + i * 34, base - mh - 15, 9, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#eab308";
  }
  // ivory face plate
  ctx.fillStyle = "#f4efe4";
  roundRect(mx + 14, base - mh + 16, mw * 0.42, mh * 0.34, 4);
  ctx.fill();
  // pressure gauge
  const gx = mx + 14 + mw * 0.21;
  const gy = base - mh + 16 + mh * 0.17;
  ctx.beginPath();
  ctx.arc(gx, gy, Math.min(26, mh * 0.13), 0, Math.PI * 2);
  ctx.fillStyle = "#1b130f";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#eab308";
  ctx.stroke();
  const brewing = c.phase === "brewing";
  const press = brewing ? 9 : 1.2;
  const ang = -Math.PI * 0.8 + (press / 12) * Math.PI * 1.6;
  ctx.strokeStyle = "#f4efe4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + Math.cos(ang) * 16, gy + Math.sin(ang) * 16);
  ctx.stroke();
  ctx.fillStyle = "#6b4630";
  ctx.font = "10px ui-monospace, monospace";
  ctx.fillText("BAR", gx - 10, gy + 22);

  // group head
  const ghx = mx + mw * 0.68;
  ctx.fillStyle = "#3a271c";
  roundRect(ghx - 26, base - mh * 0.62, 52, 26, 4);
  ctx.fill();
  ctx.fillStyle = "#c9b8a4";
  ctx.fillRect(ghx - 30, base - mh * 0.62 + 22, 60, 8);
  // portafilter
  ctx.fillStyle = "#d9d3c7";
  roundRect(ghx - 24, base - mh * 0.50, 48, 16, 3);
  ctx.fill();
  ctx.fillStyle = "#2a1c14";
  roundRect(ghx + 20, base - mh * 0.49, 54, 9, 4);
  ctx.fill();
  // spouts
  ctx.fillStyle = "#b9b1a4";
  ctx.fillRect(ghx - 12, base - mh * 0.50 + 16, 6, 10);
  ctx.fillRect(ghx + 6, base - mh * 0.50 + 16, 6, 10);

  // drip tray
  ctx.fillStyle = "#1b130f";
  roundRect(mx + 10, base - 12, mw - 20, 12, 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(244,239,228,0.25)";
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(mx + 20 + i * (mw - 40) / 8, base - 10);
    ctx.lineTo(mx + 20 + i * (mw - 40) / 8, base - 2);
    ctx.stroke();
  }

  // cup + scale under group for espresso
  const cupX = ghx;
  const cupTop = base - mh * 0.50 + 30;
  if (o.method === "espresso") {
    drawCup(cupX, base - 16, Math.min(46, mw * 0.16), c, o);
    // streams
    if (brewing) {
      ctx.strokeStyle = "rgba(122, 62, 28, 0.9)";
      ctx.lineWidth = 3;
      const wob = Math.sin(S.steam * 18) * 1.2;
      ctx.beginPath();
      ctx.moveTo(ghx - 9, base - mh * 0.50 + 26);
      ctx.lineTo(cupX - 4 + wob, cupTop + 18);
      ctx.moveTo(ghx + 9, base - mh * 0.50 + 26);
      ctx.lineTo(cupX + 4 - wob, cupTop + 18);
      ctx.stroke();
      // crema flecks
      ctx.fillStyle = "rgba(234,179,8,0.7)";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(cupX + Math.sin(S.steam * 9 + i) * 8, cupTop + 16, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawScale(cupX, base - 4, 78, c.yield);
  } else {
    drawPourover(w, h, c, o, base);
  }

  // steam wand
  ctx.strokeStyle = "#e8dcc8";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(mx + mw - 8, base - mh * 0.7);
  ctx.quadraticCurveTo(mx + mw + 26, base - mh * 0.55, mx + mw + 10, base - mh * 0.28);
  ctx.stroke();

  // steam wisps
  if (brewing || c.phase === "bloom" || c.phase === "pouring") {
    ctx.strokeStyle = "rgba(244,239,228,0.28)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const sx = cupX - 10 + i * 10;
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const yy = cupTop - k * 6;
        const xx = sx + Math.sin(S.steam * 2 + k * 0.6 + i) * 4;
        if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
    }
  }
}

function drawCup(x, bottom, size, c, o) {
  const hgt = size * 0.85;
  const top = bottom - hgt;
  ctx.fillStyle = "#f4efe4";
  ctx.beginPath();
  ctx.moveTo(x - size * 0.55, top);
  ctx.lineTo(x + size * 0.55, top);
  ctx.lineTo(x + size * 0.42, bottom);
  ctx.lineTo(x - size * 0.42, bottom);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#d4743b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x + size * 0.62, top + hgt * 0.45, size * 0.22, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  const fill = Math.max(0, Math.min(1, c.yield / Math.max(1, o.targetYield)));
  if (fill > 0.02) {
    const fh = (hgt - 6) * fill;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - size * 0.5, top + 3);
    ctx.lineTo(x + size * 0.5, top + 3);
    ctx.lineTo(x + size * 0.4, bottom - 3);
    ctx.lineTo(x - size * 0.4, bottom - 3);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#5a3018";
    ctx.fillRect(x - size, bottom - 3 - fh, size * 2, fh);
    ctx.fillStyle = "#eab308";
    ctx.fillRect(x - size, bottom - 3 - fh, size * 2, Math.min(6, fh));
    ctx.restore();
  }
}

function drawScale(x, y, w, grams) {
  ctx.fillStyle = "#1a1a1a";
  roundRect(x - w / 2, y, w, 16, 3);
  ctx.fill();
  ctx.strokeStyle = "#d4743b";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#eab308";
  ctx.font = "10px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(grams.toFixed(1) + "g", x, y + 12);
  ctx.textAlign = "left";
}

function drawPourover(w, h, c, o, base) {
  const x = w * 0.585;
  const carafeTop = base - 62;
  ctx.fillStyle = "#3b2619";
  roundRect(x - 78, base - 8, 156, 10, 2);
  ctx.fill();
  ctx.fillStyle = "rgba(244,239,228,0.14)";
  ctx.beginPath();
  ctx.moveTo(x - 40, carafeTop);
  ctx.lineTo(x + 40, carafeTop);
  ctx.lineTo(x + 32, base - 8);
  ctx.lineTo(x - 32, base - 8);
  ctx.closePath();
  ctx.fill();
  const fill = Math.min(1, c.yield / o.targetYield);
  if (fill > 0.01) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - 40, carafeTop);
    ctx.lineTo(x + 40, carafeTop);
    ctx.lineTo(x + 32, base - 8);
    ctx.lineTo(x - 32, base - 8);
    ctx.closePath();
    ctx.clip();
    const fh = 50 * fill;
    const bg = ctx.createLinearGradient(0, base - 8 - fh, 0, base - 8);
    bg.addColorStop(0, "#8a4a22");
    bg.addColorStop(1, "#4a2410");
    ctx.fillStyle = bg;
    ctx.fillRect(x - 44, base - 10 - fh, 88, fh + 4);
    ctx.restore();
  }
  ctx.strokeStyle = "rgba(244,239,228,0.85)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 40, carafeTop);
  ctx.lineTo(x + 40, carafeTop);
  ctx.lineTo(x + 32, base - 8);
  ctx.lineTo(x - 32, base - 8);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 44, carafeTop + 26, 14, -Math.PI / 2.2, Math.PI / 2.2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(244,239,228,0.45)";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const yy = base - 8 - i * 13;
    ctx.beginPath(); ctx.moveTo(x - 30, yy); ctx.lineTo(x - 20, yy); ctx.stroke();
  }
  const dTop = carafeTop - 58;
  ctx.fillStyle = "#c86a34";
  ctx.beginPath();
  ctx.moveTo(x - 52, dTop);
  ctx.lineTo(x + 52, dTop);
  ctx.lineTo(x + 14, carafeTop + 2);
  ctx.lineTo(x - 14, carafeTop + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e8a06a";
  ctx.fillRect(x - 56, dTop - 5, 112, 6);
  ctx.strokeStyle = "rgba(60, 28, 12, 0.45)";
  ctx.lineWidth = 1.5;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 18, dTop + 2);
    ctx.lineTo(x + i * 5, carafeTop);
    ctx.stroke();
  }
  ctx.fillStyle = "#3a2214";
  ctx.beginPath();
  ctx.moveTo(x - 42, dTop + 6);
  ctx.lineTo(x + 42, dTop + 6);
  ctx.lineTo(x + 12, carafeTop - 4);
  ctx.lineTo(x - 12, carafeTop - 4);
  ctx.closePath();
  ctx.fill();
  if (c.phase === "bloom") {
    ctx.fillStyle = "rgba(234,179,8,0.35)";
    ctx.beginPath();
    ctx.ellipse(x, dTop + 8, 34, 6 + Math.sin(S.steam * 3) * 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (c.phase === "pouring" || c.phase === "bloom") {
    ctx.fillStyle = "rgba(138, 74, 34, 0.9)";
    const dy = carafeTop + 6 + ((S.steam * 60) % 22);
    ctx.beginPath();
    ctx.ellipse(x, dy, 2, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const kx = Math.min(w * 0.80, x + 150);
  const ky = dTop - 62;
  const tilt = c.pouring ? -0.42 : c.phase === "bloom" ? -0.2 : 0;
  ctx.save();
  ctx.translate(kx, ky);
  ctx.rotate(tilt);
  const kg = ctx.createRadialGradient(-8, -8, 4, 0, 0, 34);
  kg.addColorStop(0, "#f3b27e");
  kg.addColorStop(0.6, "#d4743b");
  kg.addColorStop(1, "#7a3c1c");
  ctx.fillStyle = kg;
  ctx.beginPath();
  ctx.moveTo(-28, -14);
  ctx.lineTo(28, -14);
  ctx.quadraticCurveTo(32, 22, 0, 24);
  ctx.quadraticCurveTo(-32, 22, -28, -14);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#3a271c";
  ctx.fillRect(-12, -22, 24, 8);
  ctx.beginPath();
  ctx.arc(0, -26, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2a1c14";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(34, 0, 16, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.strokeStyle = "#f0c49a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-26, 8);
  ctx.bezierCurveTo(-50, 22, -62, 30, -80, 44);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.translate(kx, ky);
  ctx.rotate(tilt);
  ctx.fillStyle = "#1b130f";
  roundRect(-16, -2, 32, 14, 2);
  ctx.fill();
  ctx.fillStyle = "#eab308";
  ctx.font = "9px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(c.temp.toFixed(1) + "°", 0, 8);
  ctx.restore();
  ctx.textAlign = "left";
  if (c.pouring || c.phase === "bloom") {
    const lx = -80, ly = 44;
    const tipX = kx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
    const tipY = ky + lx * Math.sin(tilt) + ly * Math.cos(tilt);
    ctx.strokeStyle = "rgba(244,239,228,0.8)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    const tx = x + Math.sin(S.steam * 5) * 14;
    ctx.quadraticCurveTo(tipX - 6, tipY + 40, tx, dTop + 4);
    ctx.stroke();
  }
  ctx.fillStyle = "#1b130f";
  roundRect(x - 46, dTop - 26, 92, 16, 3);
  ctx.fill();
  ctx.strokeStyle = "#eab308";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#eab308";
  ctx.font = "10px ui-monospace, monospace";
  ctx.textAlign = "center";
  const tag = c.phase === "dial" ? "READY TO BLOOM" : c.phase === "bloom" ? "BLOOM " + c.t.toFixed(0) + " s" : c.phase === "pouring" ? (c.pouring ? "SPIRAL POUR" : "PULSE PAUSE") : "DRAWN DOWN";
  ctx.fillText(tag, x, dTop - 14);
  ctx.textAlign = "left";
  drawScale(x, base + 2, 84, c.water);
}

function drawGrinder(w, h, c) {
  const x = w * 0.08;
  const base = h * 0.72;
  ctx.fillStyle = "#2c2a28";
  roundRect(x, base - 120, 54, 120, 6);
  ctx.fill();
  ctx.fillStyle = "#d4743b";
  ctx.fillRect(x, base - 78, 54, 6);
  // hopper
  ctx.fillStyle = "rgba(244,239,228,0.35)";
  ctx.beginPath();
  ctx.moveTo(x + 8, base - 120);
  ctx.lineTo(x + 46, base - 120);
  ctx.lineTo(x + 38, base - 156);
  ctx.lineTo(x + 16, base - 156);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#5a3018";
  ctx.beginPath();
  ctx.moveTo(x + 14, base - 124);
  ctx.lineTo(x + 40, base - 124);
  ctx.lineTo(x + 36, base - 146);
  ctx.lineTo(x + 18, base - 146);
  ctx.closePath();
  ctx.fill();
  // dial
  const dx = x + 27;
  const dy = base - 48;
  ctx.beginPath();
  ctx.arc(dx, dy, 16, 0, Math.PI * 2);
  ctx.fillStyle = "#e8dcc8";
  ctx.fill();
  ctx.strokeStyle = "#d4743b";
  ctx.lineWidth = 2;
  ctx.stroke();
  const a = -Math.PI * 0.75 + ((c.grind - 1) / 39) * Math.PI * 1.5;
  ctx.strokeStyle = "#1b130f";
  ctx.beginPath();
  ctx.moveTo(dx, dy);
  ctx.lineTo(dx + Math.cos(a) * 12, dy + Math.sin(a) * 12);
  ctx.stroke();
  ctx.fillStyle = "#f4efe4";
  ctx.font = "10px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(c.grind.toFixed(1), dx, base - 14);
  ctx.textAlign = "left";
}

function drawTimerDial(w, h, c, o) {
  const cx = w * 0.86;
  const cy = h * 0.30;
  const r = Math.min(54, w * 0.08, h * 0.16);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#1b130f";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#d4743b";
  ctx.stroke();
  const pour = o.method === "pourover";
  const maxT = pour ? 240 : 45;
  // sweet arc
  const a0 = -Math.PI / 2;
  const sweetLo = pour ? 150 : 27;
  const sweetHi = pour ? 210 : 32;
  ctx.strokeStyle = "#eab308";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 8, a0 + (sweetLo / maxT) * Math.PI * 2, a0 + (sweetHi / maxT) * Math.PI * 2);
  ctx.stroke();
  const t = Math.min(maxT, c.t);
  const ang = a0 + (t / maxT) * Math.PI * 2;
  ctx.strokeStyle = "#f4efe4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(ang) * (r - 12), cy + Math.sin(ang) * (r - 12));
  ctx.stroke();
  ctx.fillStyle = "#f4efe4";
  ctx.font = "bold 14px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(pour ? fmtTime(c.t) : c.t.toFixed(1), cx, cy + r + 16);
  ctx.font = "9px ui-monospace, monospace";
  ctx.fillStyle = "#eab308";
  ctx.fillText(pour ? "2:30–3:30" : "27–32 s", cx, cy + 4);
  ctx.textAlign = "left";
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw() {
  const { w, h } = resize();
  if (!S.game) return;
  const c = S.game.cup;
  const o = order();
  wood(w, h);
  drawGrinder(w, h, c);
  drawMachine(w, h, c, o);
  drawTimerDial(w, h, c, o);
  // chalkboard menu
  ctx.fillStyle = "#1a241c";
  roundRect(w * 0.40, 12, Math.min(180, w * 0.24), 54, 3);
  ctx.fill();
  ctx.strokeStyle = "#8a5a34";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#f4efe4";
  ctx.font = "12px Georgia, serif";
  ctx.fillText("TODAY'S BAR", w * 0.40 + 10, 30);
  ctx.fillStyle = "#eab308";
  ctx.font = "11px Georgia, serif";
  ctx.fillText(o.drinkName + " · 1:" + o.ratio, w * 0.40 + 10, 48);
}

// boot
prepare(true);
loadProgress();
$("btn-mute").textContent = audio.isMuted && audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(frame);

window.__BREW__ = {
  state: S,
  start,
  prepare,
  setMode(mode, id) {
    S.mode = mode;
    if (mode === "campaign" && id) S.shiftId = Number(id);
    if (mode === "daily" && typeof id === "string") S.date = id;
    S.phase = "menu";
    prepare(true);
  },
  act,
  openGear,
  stepTicks(n) {
    if (S.phase === "menu") start();
    const wasDemo = S.demo;
    S.demo = true;
    for (let i = 0; i < n; i++) {
      if (S.phase !== "play") break;
      demoStep(1 / 30);
    }
    S.demo = wasDemo;
    syncHud();
    draw();
  },
  finishIfDone() { if (S.game && S.game.status !== "playing") finish(); },
  metrics() {
    const g = S.game;
    return {
      sw: document.documentElement.scrollWidth,
      iw: innerWidth,
      sh: document.documentElement.scrollHeight,
      ih: innerHeight,
      phase: S.phase,
      status: g && g.status,
      index: g && g.index,
      mode: S.mode,
      cupPhase: g && g.cup.phase,
      gearHidden: $("gear-drawer").classList.contains("hidden")
    };
  }
};

window.__FORGE_SMOKE__ = () => {
  const probe = createShift(resolveShift({ mode: "campaign", id: 3 }));
  return {
    ok: !!S.game && probe.orders.length === 6 && document.documentElement.scrollWidth <= innerWidth,
    shifts: CAMPAIGN.length,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth
  };
};
