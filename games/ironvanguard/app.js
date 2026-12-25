// IronVanguard client — canvas renderer, input, procedural audio, persistence.
import {
  VIEW_W, VIEW_H, GROUND_Y, STAGES, WEAPONS,
  createGame, step, drainEvents, emptyInput, generateLevel, botInput,
  combatCard, starsFor, utcDateKey
} from "./shared/engine.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

const audioBase = createAudioEngine({ storageKey: "ironvanguard_muted", masterGain: 0.5 });

// ---------------- Procedural combat audio ----------------
const sfx = (() => {
  let ac = null;
  const get = () => {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    }
    if (ac.state === "suspended") ac.resume().catch(() => {});
    return ac;
  };
  const muted = () => audioBase.isMuted ? audioBase.isMuted() : (localStorage.getItem("ironvanguard_muted") === "1");
  function tone({ type = "square", f = 440, f2 = null, dur = 0.1, gain = 0.18, delay = 0 }) {
    if (muted()) return;
    const c = get(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise({ dur = 0.2, gain = 0.25, f = 1200, f2 = 200, delay = 0 }) {
    if (muted()) return;
    const c = get(); if (!c) return;
    const t = c.currentTime + delay;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = c.createBufferSource(); src.buffer = buf;
    const flt = c.createBiquadFilter(); flt.type = "lowpass";
    flt.frequency.setValueAtTime(f, t); flt.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
    const g = c.createGain(); g.gain.value = gain;
    src.connect(flt).connect(g).connect(c.destination); src.start(t);
  }
  return {
    unlock() { get(); audioBase.unlock(); },
    shoot(w) {
      if (w === "spread") { noise({ dur: 0.16, gain: 0.28, f: 2400, f2: 300 }); tone({ type: "sawtooth", f: 220, f2: 70, dur: 0.14, gain: 0.14 }); }
      else if (w === "laser") { tone({ type: "sawtooth", f: 1800, f2: 300, dur: 0.12, gain: 0.12 }); }
      else if (w === "rapid") { tone({ type: "square", f: 900, f2: 420, dur: 0.05, gain: 0.09 }); }
      else { tone({ type: "square", f: 620, f2: 180, dur: 0.06, gain: 0.1 }); noise({ dur: 0.04, gain: 0.08, f: 3000, f2: 800 }); }
    },
    explode(big) { noise({ dur: big ? 0.5 : 0.25, gain: big ? 0.4 : 0.25, f: 1800, f2: 80 }); tone({ type: "triangle", f: 140, f2: 40, dur: big ? 0.45 : 0.2, gain: 0.2 }); },
    hit() { tone({ type: "square", f: 1200, f2: 800, dur: 0.03, gain: 0.05 }); },
    pickup() { [523, 659, 784, 1046].forEach((f, i) => tone({ type: "square", f, dur: 0.09, gain: 0.12, delay: i * 0.07 })); },
    podBreak() { tone({ type: "triangle", f: 700, f2: 1400, dur: 0.12, gain: 0.12 }); },
    alarm() { for (let i = 0; i < 4; i++) { tone({ type: "sawtooth", f: 440, f2: 660, dur: 0.22, gain: 0.12, delay: i * 0.3 }); } },
    jump() { tone({ type: "square", f: 300, f2: 600, dur: 0.08, gain: 0.06 }); },
    death() { tone({ type: "sawtooth", f: 500, f2: 60, dur: 0.5, gain: 0.18 }); noise({ dur: 0.3, gain: 0.2 }); },
    clear() { [392, 523, 659, 784, 1046].forEach((f, i) => tone({ type: "square", f, dur: 0.16, gain: 0.12, delay: i * 0.12 })); },
    coreExposed() { tone({ type: "square", f: 880, dur: 0.1, gain: 0.12 }); tone({ type: "square", f: 660, dur: 0.14, gain: 0.12, delay: 0.1 }); }
  };
})();

// ---------------- State ----------------
const ui = {
  mode: "campaign",
  stageId: 1,
  wave: 1,
  endlessScore: 0,
  dateKey: utcDateKey(),
  level: null,
  game: null,
  started: false,
  paused: false,
  bot: false,
  revision: 0,
  progress: { levels: [], dailyRuns: [], leaderboard: [] },
  submitted: false,
  overlayKind: "title"
};
const keys = emptyInput();
const touch = emptyInput();

function inputNow() {
  if (ui.bot && ui.game) return botInput(ui.game);
  const o = emptyInput();
  for (const k of Object.keys(o)) o[k] = !!(keys[k] || touch[k]);
  return o;
}

// ---------------- Persistence ----------------
async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    let json = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  } catch { return { status: 0, json: null }; }
}
function localRec() { try { return JSON.parse(localStorage.getItem("ironvanguard_records") || "{}"); } catch { return {}; } }
function saveLocal(key, score, stars) {
  const p = localRec();
  const prev = p[key] || { score: 0, stars: 0 };
  p[key] = { score: Math.max(prev.score, score), stars: Math.max(prev.stars, stars) };
  try { localStorage.setItem("ironvanguard_records", JSON.stringify(p)); } catch {}
}
async function loadProgress() {
  const r = await api("./api/state?date=" + ui.dateKey);
  if (r.json && typeof r.json.revision === "number") {
    ui.revision = r.json.revision;
    ui.progress = { levels: r.json.levels || [], dailyRuns: r.json.dailyRuns || [], leaderboard: r.json.leaderboard || [], streak: r.json.streak || null };
    if (r.json.today) ui.dateKey = r.json.today;
  }
  renderPanels();
}
async function submitRun(g) {
  const body = {
    mode: ui.mode, stageId: ui.stageId, dateKey: ui.dateKey, wave: ui.wave,
    cleared: g.status === "clear", score: ui.mode === "endless" ? ui.endlessScore + g.score : g.score,
    kills: g.kills, deaths: g.deaths, pods: g.podsTaken, timeMs: Math.round(g.time * 1000),
    expectedRevision: ui.revision, shareCard: combatCard(g, { dateKey: ui.dateKey, mode: ui.mode })
  };
  const key = ui.mode === "campaign" ? "stage-" + ui.stageId : ui.mode === "daily" ? "daily-" + ui.dateKey : "endless";
  if (body.cleared || ui.mode === "endless") saveLocal(key, body.score, starsFor(g));
  const r = await api("./api/run/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.json && typeof r.json.revision === "number") ui.revision = r.json.revision;
  if (r.json && r.json.state) {
    ui.progress = { levels: r.json.state.levels || ui.progress.levels, dailyRuns: r.json.state.dailyRuns || ui.progress.dailyRuns, leaderboard: r.json.state.leaderboard || ui.progress.leaderboard, streak: r.json.state.streak || ui.progress.streak };
  }
  if (r.status === 409) await loadProgress();
  renderPanels();
}

// ---------------- Level flow ----------------
function buildLevel() {
  if (ui.mode === "daily") ui.level = generateLevel({ mode: "daily", dateKey: ui.dateKey });
  else if (ui.mode === "endless") ui.level = generateLevel({ mode: "endless", wave: ui.wave });
  else ui.level = generateLevel({ mode: "campaign", stageId: ui.stageId });
  ui.game = createGame(ui.level, { lives: 3 });
  ui.submitted = false;
  $("screen-label").textContent = ui.level.label;
  $("brief").textContent = ui.mode === "campaign" ? STAGES[ui.stageId - 1].brief
    : ui.mode === "daily" ? "UTC-seeded assault for " + ui.dateKey + " through " + ui.level.themeName + ". Same waves for every commando today."
    : "Wave after wave, each harder than the last. Score carries between waves.";
  renderPanels();
}

function startRun() {
  sfx.unlock();
  if (!ui.game || ui.game.status !== "playing") buildLevel();
  ui.started = true;
  ui.paused = false;
  hideOverlay();
}

function setMode(mode) {
  ui.mode = mode;
  if (mode === "endless") { ui.wave = 1; ui.endlessScore = 0; }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  buildLevel();
  ui.started = false;
  showTitle();
}

function stageUnlocked(id) {
  if (id === 1) return true;
  const prev = ui.progress.levels.find((l) => l.levelId === "stage-" + (id - 1));
  const lp = localRec()["stage-" + (id - 1)];
  return !!(prev || lp);
}

function selectStage(id) {
  if (!stageUnlocked(id)) return;
  ui.stageId = id;
  buildLevel();
  ui.started = false;
  showTitle();
}

// ---------------- Overlays ----------------
function showOverlay(html, kind) {
  $("overlay-card").innerHTML = html;
  $("overlay").hidden = false;
  ui.overlayKind = kind;
  const b = $("overlay-card").querySelector("[data-start]");
  if (b) b.addEventListener("click", () => startRun());
  const n = $("overlay-card").querySelector("[data-next]");
  if (n) n.addEventListener("click", () => nextAfterClear());
  const rt = $("overlay-card").querySelector("[data-retry]");
  if (rt) rt.addEventListener("click", () => { buildLevel(); startRun(); });
  const cp = $("overlay-card").querySelector("[data-copy]");
  if (cp) cp.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(cp.dataset.copy); cp.textContent = "COPIED"; } catch { cp.textContent = "COPY FAILED"; }
  });
}
function hideOverlay() { $("overlay").hidden = true; ui.overlayKind = null; }

function showTitle() {
  const l = ui.level;
  const title = ui.mode === "campaign" ? STAGES[ui.stageId - 1].code + " · <span>" + l.themeName + "</span>"
    : ui.mode === "daily" ? "DAILY RUN · <span>" + ui.dateKey + "</span>" : "ENDLESS GAUNTLET · <span>WAVE " + String(ui.wave).padStart(2, "0") + "</span>";
  showOverlay(
    '<div class="sub">IRON VANGUARD · FORTRESS ASSAULT</div>' +
    "<h2>" + title + "</h2>" +
    "<p>" + $("brief").textContent + "</p>" +
    '<p class="keys">MOVE ◀▶ · AIM ▲ / DIAGONALS · CROUCH ▼ · DROP ▼+JUMP ON CATWALK<br>SHOOT FLYING PODS FOR S · L · R WEAPONS</p>' +
    '<button class="obtn" data-start>START ASSAULT</button>', "title");
}

function showEnd(g) {
  const clear = g.status === "clear";
  const stars = starsFor(g);
  const card = combatCard(g, { dateKey: ui.dateKey, mode: ui.mode });
  let buttons = "";
  if (clear && ui.mode === "campaign" && ui.stageId < 4) buttons = '<button class="obtn" data-next>NEXT STAGE</button>';
  else if (clear && ui.mode === "endless") buttons = '<button class="obtn" data-next>NEXT WAVE</button>';
  else if (clear) buttons = '<button class="obtn" data-retry>REDEPLOY</button>';
  else buttons = '<button class="obtn" data-retry>RETRY</button>';
  if (ui.mode === "daily" || clear) buttons += '<button class="obtn alt shareBtn" id="shareBtn" data-copy>COPY SHARE CARD</button>';
  showOverlay(
    '<div class="sub">' + (clear ? "FORTRESS CORE DESTROYED" : "COMMANDO DOWN") + "</div>" +
    "<h2>" + (clear ? "MISSION <span>CLEAR</span>" : "GAME <span>OVER</span>") + "</h2>" +
    (clear ? '<div class="stars">' + "★".repeat(stars) + "☆".repeat(3 - stars) + "</div>" : "") +
    "<pre>" + card.replace(/</g, "&lt;") + "</pre>" +
    "<div>" + buttons.replace('data-copy', 'data-copy="' + card.replace(/"/g, "&quot;") + '"') + "</div>", "end");
}

function nextAfterClear() {
  if (ui.mode === "campaign" && ui.stageId < 4) ui.stageId++;
  if (ui.mode === "endless") { ui.endlessScore += ui.game.score; ui.wave++; }
  buildLevel();
  startRun();
  if (params.get("god") === "1") ui.god = true;
}

// ---------------- Panels ----------------
function bestFor(key, levelId) {
  const lp = localRec()[key];
  const sp = levelId ? ui.progress.levels.find((l) => l.levelId === levelId) : null;
  return { score: Math.max(lp?.score || 0, sp?.bestScore || 0), stars: Math.max(lp?.stars || 0, sp?.stars || 0) };
}
function renderPanels() {
  const list = $("stage-list");
  const info = $("mode-info");
  if (ui.mode === "campaign") {
    $("select-title").textContent = "STAGE SELECT";
    info.hidden = true; list.hidden = false;
    list.innerHTML = STAGES.map((s) => {
      const b = bestFor("stage-" + s.id, "stage-" + s.id);
      const un = stageUnlocked(s.id);
      return '<button class="stage-row' + (s.id === ui.stageId ? " sel" : "") + (un ? "" : " locked") + '" data-stage="' + s.id + '">' +
        '<span class="num">0' + s.id + '</span><span class="nm">' + s.name + '</span><span class="st">' + (un ? (b.stars ? "★".repeat(b.stars) : "READY") : "LOCKED") + "</span></button>";
    }).join("");
    list.querySelectorAll("[data-stage]").forEach((b) => b.addEventListener("click", () => selectStage(Number(b.dataset.stage))));
  } else {
    list.hidden = true; info.hidden = false;
    if (ui.mode === "daily") {
      $("select-title").textContent = "DAILY RUN";
      const d = ui.progress.dailyRuns.find((r) => r.dateStr === ui.dateKey);
      const b = bestFor("daily-" + ui.dateKey);
      info.innerHTML = "UTC DATE <b>" + ui.dateKey + "</b><br>THEATER <b>" + (ui.level ? ui.level.themeName : "—") + "</b><br>BEST <b>" + Math.max(b.score, d?.score || 0) + "</b><br>STATUS <b>" + (d?.completed || b.score ? "CLEARED" : "OPEN") + "</b>";
    } else {
      $("select-title").textContent = "ENDLESS GAUNTLET";
      const b = bestFor("endless");
      info.innerHTML = "WAVE <b>" + String(ui.wave).padStart(2, "0") + "</b><br>RUN SCORE <b>" + ui.endlessScore + "</b><br>BEST <b>" + b.score + "</b>";
    }
  }
  const rec = STAGES.map((s) => { const b = bestFor("stage-" + s.id, "stage-" + s.id); return "0" + s.id + " " + s.name.padEnd(14, " ") + " " + (b.stars ? "★".repeat(b.stars) : "—") + " " + b.score; });
  const streak = ui.progress.streak || { currentStreak: 0, bestStreak: 0 };
  $("record").innerHTML = rec.join("<br>").replace(/ /g, "&nbsp;") + "<br>DAILY STREAK <b>" + (streak.currentStreak || 0) + "</b> · BEST <b>" + (streak.bestStreak || 0) + "</b>";
  const w = ui.game ? ui.game.player.weapon : "rifle";
  document.querySelectorAll(".rack-list li").forEach((li) => li.classList.toggle("on", li.dataset.w === w));
}

function updateHud() {
  const g = ui.game; if (!g) return;
  $("t-score").textContent = String((ui.mode === "endless" ? ui.endlessScore : 0) + g.score).padStart(6, "0");
  $("t-lives").textContent = String(Math.max(0, g.lives));
  $("t-kills").textContent = String(g.kills);
  const s = Math.floor(g.time);
  $("t-time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  $("lamp-live").classList.toggle("on", ui.started && g.status === "playing" && !ui.paused);
  const b = g.boss;
  const setBar = (id, v) => { $(id).style.width = Math.max(0, Math.min(100, v * 100)) + "%"; };
  if (b) {
    setBar("bar-c1", b.cannons[0].alive ? b.cannons[0].hp / b.cannons[0].max : 0);
    setBar("bar-c2", b.cannons[1].alive ? b.cannons[1].hp / b.cannons[1].max : 0);
    setBar("bar-core", b.core.alive ? b.core.hp / b.core.max : 0);
    $("boss-note").textContent = b.defeated ? "CORE DESTROYED." : b.core.exposed ? "CORE EXPOSED — pour fire into the reactor!" : "Core shielded until both cannons are destroyed.";
  } else {
    setBar("bar-c1", 1); setBar("bar-c2", 1); setBar("bar-core", 1);
    $("boss-note").textContent = "Core shielded until both cannons are destroyed.";
  }
  const w = g.player.weapon;
  document.querySelectorAll(".rack-list li").forEach((li) => li.classList.toggle("on", li.dataset.w === w));
}

// ---------------- Rendering ----------------
const THEMES = {
  jungle:  { skyTop: "#0c1418", skyBot: "#14242a", far: "#132026", mid: "#1b3030", accent: "#2d4a3a", ground: "#3b3a2a", groundTop: "#5d6b3a", water: "#0a1a22" },
  foundry: { skyTop: "#0c1418", skyBot: "#1d1714", far: "#1a1c20", mid: "#26211e", accent: "#ff5a1f", ground: "#2e2a28", groundTop: "#6b5a48", water: "#3a1408" },
  snow:    { skyTop: "#0c1418", skyBot: "#1a2630", far: "#22303a", mid: "#2e3f4b", accent: "#c9dbe6", ground: "#3a4650", groundTop: "#d6e4ec", water: "#0c1a26" },
  red:     { skyTop: "#0c1418", skyBot: "#22121a", far: "#241820", mid: "#331c24", accent: "#ff2e4c", ground: "#33262a", groundTop: "#6e4a4a", water: "#1a0a10" }
};

function px(n) { return Math.round(n); }

function drawBackground(g, camX) {
  const th = THEMES[g.level.theme] || THEMES.jungle;
  const grd = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grd.addColorStop(0, th.skyTop); grd.addColorStop(1, th.skyBot);
  ctx.fillStyle = th.skyTop; ctx.fillRect(-view.offX, -view.offY - 2, view.w, view.offY + 4);
  ctx.fillStyle = grd; ctx.fillRect(-view.offX, 0, view.w, VIEW_H);
  ctx.fillStyle = th.skyBot; ctx.fillRect(-view.offX, VIEW_H - 1, view.w, view.h);
  // stars / distant lights
  ctx.fillStyle = "rgba(200,215,225,.35)";
  for (let i = 0; i < 40; i++) {
    const sx = ((i * 97) % VIEW_W + VIEW_W - ((camX * 0.05) % VIEW_W)) % VIEW_W;
    const sy = (i * 37) % 90;
    ctx.fillRect(px(sx), sy, 1, 1);
  }
  const theme = g.level.theme;
  // far layer
  const farOff = -((camX * 0.2) % 160);
  ctx.fillStyle = th.far;
  for (let x = farOff - 160; x < VIEW_W + 160; x += 160) {
    if (theme === "jungle") {
      ctx.beginPath(); ctx.moveTo(x, 200); ctx.lineTo(x + 50, 120); ctx.lineTo(x + 90, 170); ctx.lineTo(x + 130, 110); ctx.lineTo(x + 160, 200); ctx.closePath(); ctx.fill();
    } else if (theme === "snow") {
      ctx.beginPath(); ctx.moveTo(x, 205); ctx.lineTo(x + 70, 95); ctx.lineTo(x + 160, 205); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(214,228,236,.25)"; ctx.beginPath(); ctx.moveTo(x + 55, 118); ctx.lineTo(x + 70, 95); ctx.lineTo(x + 86, 118); ctx.closePath(); ctx.fill(); ctx.fillStyle = th.far;
    } else if (theme === "foundry") {
      ctx.fillRect(x + 10, 110, 40, 95); ctx.fillRect(x + 70, 80, 22, 125); ctx.fillRect(x + 110, 130, 44, 75);
      ctx.fillRect(x + 76, 62, 10, 20);
    } else {
      ctx.fillRect(x + 8, 100, 60, 105); ctx.fillRect(x + 20, 84, 10, 16); ctx.fillRect(x + 46, 84, 10, 16);
      ctx.fillRect(x + 90, 130, 60, 75);
    }
  }
  // mid layer
  const midOff = -((camX * 0.45) % 120);
  ctx.fillStyle = th.mid;
  for (let x = midOff - 120; x < VIEW_W + 120; x += 120) {
    if (theme === "jungle") {
      ctx.fillRect(x + 20, 150, 8, 86); ctx.fillRect(x + 80, 160, 7, 76);
      ctx.beginPath(); ctx.arc(x + 24, 146, 26, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 84, 156, 22, 0, Math.PI * 2); ctx.fill();
    } else if (theme === "foundry") {
      ctx.fillRect(x, 176, 120, 6); ctx.fillRect(x + 14, 182, 5, 54); ctx.fillRect(x + 96, 182, 5, 54);
      ctx.fillStyle = "rgba(255,90,31,.35)"; ctx.fillRect(x + 40, 150, 30, 26); ctx.fillStyle = th.mid;
    } else if (theme === "snow") {
      ctx.fillRect(x + 30, 140, 4, 96); ctx.fillRect(x + 18, 146, 28, 3); ctx.fillRect(x + 22, 160, 20, 3);
      ctx.fillRect(x + 70, 190, 44, 46);
    } else {
      ctx.fillRect(x + 10, 160, 100, 76);
      ctx.fillStyle = "rgba(255,46,76,.25)"; for (let k = 0; k < 4; k++) ctx.fillRect(x + 20 + k * 22, 176, 8, 12);
      ctx.fillStyle = th.mid;
    }
  }
}

function hazardStrip(x, y, w, h) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = "#f5b841"; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#141414";
  for (let i = -h; i < w + h; i += 8) {
    ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + 4, y + h); ctx.lineTo(x + i + 4 + h, y); ctx.lineTo(x + i + h, y); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawTerrain(g, camX) {
  const th = THEMES[g.level.theme] || THEMES.jungle;
  const lvl = g.level;
  for (const s of lvl.solids) {
    const x = px(s.x - camX);
    if (x > VIEW_W || x + s.w < 0) continue;
    if (s.kind === "tower") {
      ctx.fillStyle = "#3a454e"; ctx.fillRect(x, s.y, s.w, s.h);
      ctx.fillStyle = "#56636d"; ctx.fillRect(x, s.y, 3, s.h);
      ctx.fillStyle = "#232c33"; for (let y = s.y + 8; y < s.y + s.h; y += 10) ctx.fillRect(x + 4, y, s.w - 8, 2);
      ctx.fillStyle = "#485460"; ctx.fillRect(x - 3, s.y - 3, s.w + 6, 5);
      hazardStrip(x - 3, s.y + 2, s.w + 6, 3);
      continue;
    }
    // pit below ground: water / lava
    ctx.fillStyle = th.ground; ctx.fillRect(x, s.y, s.w, VIEW_H - s.y);
    ctx.fillStyle = th.groundTop; ctx.fillRect(x, s.y, s.w, 3);
    // riveted plate seams
    ctx.fillStyle = "rgba(0,0,0,.28)";
    for (let gx = Math.ceil(s.x / 16) * 16; gx < s.x + s.w; gx += 16) ctx.fillRect(px(gx - camX), s.y + 6, 1, VIEW_H - s.y - 6);
    ctx.fillStyle = "rgba(255,255,255,.06)"; ctx.fillRect(x, s.y + 12, s.w, 1);
    // bridge girders
    ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 1;
    for (let gx = s.x; gx < s.x + s.w; gx += 24) {
      ctx.beginPath(); ctx.moveTo(px(gx - camX), s.y + 14); ctx.lineTo(px(gx + 24 - camX), VIEW_H); ctx.stroke();
    }
    // hazard edges at gaps
    hazardStrip(x, s.y + 3, 4, 6);
    hazardStrip(x + s.w - 4, s.y + 3, 4, 6);
  }
  // gaps: water / lava / ice
  for (const gp of lvl.gaps) {
    const x = px(gp.x - camX);
    if (x > VIEW_W || x + gp.w < 0) continue;
    ctx.fillStyle = th.water; ctx.fillRect(x, GROUND_Y + 8, gp.w, VIEW_H - GROUND_Y);
    ctx.fillStyle = lvl.theme === "foundry" ? "rgba(255,140,40,.55)" : "rgba(120,170,200,.25)";
    for (let i = 0; i < gp.w; i += 6) ctx.fillRect(x + i, GROUND_Y + 9 + ((i + g.tick / 4) % 3), 3, 1);
  }
  // catwalks
  for (const c of lvl.platforms) {
    const x = px(c.x - camX);
    if (x > VIEW_W || x + c.w < 0) continue;
    ctx.fillStyle = "#485460"; ctx.fillRect(x, c.y, c.w, c.h);
    ctx.fillStyle = "#6b7a86"; ctx.fillRect(x, c.y, c.w, 2);
    ctx.fillStyle = "#232c33"; ctx.fillRect(x, c.y + c.h - 2, c.w, 2);
    ctx.fillStyle = "#9aa7b0"; for (let rx = x + 4; rx < x + c.w - 2; rx += 12) ctx.fillRect(rx, c.y + 3, 2, 2);
    // support struts
    ctx.fillStyle = "#2f3941"; ctx.fillRect(x + 6, c.y + c.h, 3, 10); ctx.fillRect(x + c.w - 9, c.y + c.h, 3, 10);
    hazardStrip(x, c.y + c.h - 2, 5, 2); hazardStrip(x + c.w - 5, c.y + c.h - 2, 5, 2);
  }
}

function drawCommando(p, camX, tick) {
  if (!p.alive) return;
  if (p.invuln > 0 && !ui.god && Math.floor(tick / 4) % 2 === 0) return;
  const x = px(p.x - camX), y = px(p.y);
  const f = p.facing;
  const run = Math.abs(p.vx) > 1 && p.grounded;
  const frame = Math.floor(p.anim * 2) % 4;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(f, 1);
  const crouch = p.crouching;
  const air = !p.grounded;
  // legs
  ctx.fillStyle = "#1d3f66";
  if (crouch) {
    ctx.fillRect(-7, -8, 14, 5); ctx.fillStyle = "#0e1620"; ctx.fillRect(-8, -3, 8, 3); ctx.fillRect(1, -3, 8, 3);
  } else if (air) {
    ctx.fillRect(-6, -12, 5, 7); ctx.fillRect(2, -10, 5, 6); ctx.fillStyle = "#0e1620"; ctx.fillRect(-7, -6, 6, 3); ctx.fillRect(2, -5, 6, 3);
  } else {
    const sw = run ? [0, 3, 0, -3][frame] : 0;
    ctx.fillRect(-6, -12, 5, 10 + Math.min(0, sw)); ctx.fillRect(2, -12, 5, 10 - Math.min(0, -sw) + 0);
    ctx.fillStyle = "#0e1620"; ctx.fillRect(-7 + (run ? sw : 0), -3, 6, 3); ctx.fillRect(2 - (run ? sw : 0), -3, 6, 3);
  }
  const torsoTop = crouch ? -17 : -24;
  // torso armor cobalt
  ctx.fillStyle = "#2997ff"; ctx.fillRect(-6, torsoTop, 12, crouch ? 9 : 12);
  ctx.fillStyle = "#1b6fc4"; ctx.fillRect(-6, torsoTop + (crouch ? 6 : 9), 12, 3);
  ctx.fillStyle = "#8fd0ff"; ctx.fillRect(-4, torsoTop + 2, 3, 4);
  // belt
  ctx.fillStyle = "#f5b841"; ctx.fillRect(-6, crouch ? -8 : -12, 12, 1);
  // head + helmet
  const headTop = crouch ? -24 : -31;
  ctx.fillStyle = "#d9a77a"; ctx.fillRect(-4, headTop + 3, 8, 5);
  ctx.fillStyle = "#1f6fd1"; ctx.fillRect(-5, headTop, 10, 4);
  ctx.fillStyle = "#ff5a1f"; ctx.fillRect(1, headTop + 4, 4, 2); // visor glint
  ctx.fillStyle = "#c0392b"; ctx.fillRect(-6, headTop + 1, 2, 5); // bandana tail
  // arm + gun aimed in 8 directions
  const aim = p.aim;
  const ax = aim.x * f, ay = aim.y;
  const sx = 1, sy = torsoTop + 4;
  ctx.strokeStyle = "#d9a77a"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + ax * 6, sy + ay * 6); ctx.stroke();
  ctx.strokeStyle = "#1a1f24"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx + ax * 4, sy + ay * 4); ctx.lineTo(sx + ax * 15, sy + ay * 15); ctx.stroke();
  ctx.strokeStyle = "#6b7a86"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(sx + ax * 5, sy + ay * 5 - 1); ctx.lineTo(sx + ax * 13, sy + ay * 13 - 1); ctx.stroke();
  if (p.muzzle > 0) {
    ctx.fillStyle = p.weapon === "laser" ? "#7fd4ff" : "#ffd27a";
    const mx = sx + ax * 17, my = sy + ay * 17;
    ctx.fillRect(px(mx) - 2, px(my) - 2, 5, 5);
    ctx.fillStyle = "#ff5a1f"; ctx.fillRect(px(mx) - 1, px(my) - 1, 3, 3);
  }
  ctx.restore();
}

function drawEnemy(e, camX, tick) {
  if (!e.alive) return;
  const x = px(e.x - camX), y = px(e.y);
  if (x < -30 || x > VIEW_W + 30) return;
  const flash = e.flash > 0;
  if (e.type === "rifleman") {
    const f = e.dir;
    ctx.save(); ctx.translate(x, y); ctx.scale(f, 1);
    const step = Math.floor(e.anim * 6) % 2;
    ctx.fillStyle = flash ? "#fff" : "#3a2a2e"; ctx.fillRect(-5, -11, 4, 9 + step); ctx.fillRect(1, -11, 4, 10 - step);
    ctx.fillStyle = flash ? "#fff" : "#8e2433"; ctx.fillRect(-6, -22, 12, 11);
    ctx.fillStyle = flash ? "#fff" : "#ff2e4c"; ctx.fillRect(-6, -22, 12, 3);
    ctx.fillStyle = "#c99a70"; ctx.fillRect(-4, -28, 8, 6);
    ctx.fillStyle = "#4a4f55"; ctx.fillRect(-5, -30, 10, 3);
    ctx.fillStyle = "#15191c"; ctx.fillRect(2, -19, 13, 2);
    ctx.restore();
  } else if (e.type === "turret") {
    const h = 8 + 14 * e.pop;
    ctx.fillStyle = "#2b333a"; ctx.fillRect(x - 15, y - 6, 30, 6);
    hazardStrip(x - 15, y - 6, 30, 2);
    if (e.pop > 0.05) {
      ctx.fillStyle = flash ? "#fff" : "#56636d"; ctx.fillRect(x - 9, y - h, 18, h - 5);
      ctx.fillStyle = flash ? "#fff" : "#ff2e4c"; ctx.beginPath(); ctx.arc(x, y - h, 8, Math.PI, 0); ctx.fill();
      ctx.fillStyle = "#15191c"; ctx.fillRect(x - 14, y - h + 2, 8, 3);
    }
  } else {
    ctx.save(); ctx.translate(x, y);
    const f = 1;
    ctx.fillStyle = flash ? "#fff" : "#2d3338"; ctx.fillRect(-5, -10, 4, 10); ctx.fillRect(1, -10, 4, 10);
    ctx.fillStyle = flash ? "#fff" : "#6b2a36"; ctx.fillRect(-6, -21, 12, 11);
    ctx.fillStyle = "#c99a70"; ctx.fillRect(-4, -27, 8, 6);
    ctx.fillStyle = "#ff2e4c"; ctx.fillRect(-5, -28, 10, 3);
    ctx.fillStyle = "#0d1012"; ctx.fillRect(-12, -19, 16, 2);
    // scope glint
    if (Math.floor(tick / 20) % 3 === 0) { ctx.fillStyle = "#ff2e4c"; ctx.fillRect(-13, -20, 2, 2); }
    ctx.restore();
  }
}

function drawPod(pod, camX, tick) {
  if (!pod.alive || !pod.active) return;
  const x = px(pod.x - camX), y = px(pod.y);
  const col = pod.weapon === "spread" ? "#ff5a1f" : pod.weapon === "laser" ? "#2997ff" : "#f5b841";
  ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.beginPath(); ctx.ellipse(x, y, 20, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#6b7a86"; ctx.beginPath(); ctx.ellipse(x, y, 15, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#9aa7b0"; ctx.beginPath(); ctx.ellipse(x, y - 2, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = col; ctx.fillRect(x - 5, y - 5, 10, 10);
  ctx.fillStyle = "#0c1418"; ctx.font = "bold 9px monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(WEAPONS[pod.weapon].letter, x, y + 1);
  // thruster flicker
  ctx.fillStyle = tick % 6 < 3 ? "#ffd27a" : "#ff5a1f"; ctx.fillRect(x + 14, y - 2, 4, 4);
}

function drawCapsule(c, camX, tick) {
  const x = px(c.x - camX), y = px(c.y);
  const col = c.weapon === "spread" ? "#ff5a1f" : c.weapon === "laser" ? "#2997ff" : "#f5b841";
  ctx.fillStyle = "#d7e0e6"; ctx.fillRect(x - 7, y - 6, 14, 12);
  ctx.fillStyle = col; ctx.fillRect(x - 5, y - 4, 10, 8);
  ctx.fillStyle = "#0c1418"; ctx.font = "bold 8px monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(WEAPONS[c.weapon].letter, x, y + 1);
  if (tick % 10 < 5) { ctx.fillStyle = "#fff"; ctx.fillRect(x - 7, y - 6, 2, 2); }
}

function drawBoss(b, camX, tick, theme) {
  const x = px(b.x - camX);
  const gy = GROUND_Y;
  // fortress wall
  ctx.fillStyle = "#2c353c"; ctx.fillRect(x - 6, gy - 150, 70, 150);
  ctx.fillStyle = "#3d4952"; ctx.fillRect(x - 6, gy - 150, 6, 150);
  ctx.fillStyle = "#1d242a";
  for (let y = gy - 144; y < gy; y += 12) for (let k = 0; k < 4; k++) ctx.fillRect(x + 6 + k * 14 + ((y / 12) % 2) * 7, y, 10, 2);
  // battlements
  for (let k = 0; k < 5; k++) ctx.fillRect(x - 6 + k * 15, gy - 156, 9, 6);
  ctx.fillStyle = "#2c353c"; for (let k = 0; k < 5; k++) ctx.fillRect(x - 6 + k * 15, gy - 156, 9, 6);
  hazardStrip(x - 6, gy - 8, 64, 5);
  // banner
  ctx.fillStyle = theme === "red" ? "#ff2e4c" : "#8e2433"; ctx.fillRect(x + 30, gy - 146, 18, 26);
  ctx.fillStyle = "#f5b841"; ctx.fillRect(x + 36, gy - 140, 6, 6);
  const drawCannon = (c) => {
    const cx = px(c.x - camX), cy = px(c.y);
    if (!c.alive) {
      ctx.fillStyle = "#15191c"; ctx.fillRect(cx - 16, cy - 10, 30, 20);
      ctx.fillStyle = "#3a2a24"; ctx.fillRect(cx - 12, cy - 6, 20, 12);
      return;
    }
    ctx.fillStyle = c.flash > 0 ? "#fff" : "#56636d"; ctx.fillRect(cx - 14, cy - 11, 28, 22);
    ctx.fillStyle = "#2b333a"; ctx.fillRect(cx - 12, cy - 8, 24, 16);
    ctx.fillStyle = c.flash > 0 ? "#fff" : "#6b7a86"; ctx.fillRect(cx - 26, cy - 4, 16, 8);
    ctx.fillStyle = "#ff2e4c"; ctx.fillRect(cx - 4, cy - 3, 6, 6);
    // hp pips
    const frac = c.hp / c.max;
    ctx.fillStyle = "#070b0d"; ctx.fillRect(cx - 14, cy - 16, 28, 3);
    ctx.fillStyle = "#ff2e4c"; ctx.fillRect(cx - 14, cy - 16, 28 * frac, 3);
  };
  b.cannons.forEach(drawCannon);
  // core
  const kx = px(b.core.x - camX), ky = px(b.core.y);
  if (b.core.alive) {
    if (b.core.exposed) {
      const pulse = 1 + Math.sin(tick * 0.18) * 0.15;
      ctx.fillStyle = "rgba(255,90,31,.25)"; ctx.beginPath(); ctx.arc(kx, ky, 20 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = b.core.flash > 0 ? "#fff" : "#ff5a1f"; ctx.beginPath(); ctx.arc(kx, ky, 12 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(kx, ky, 6, 0, Math.PI * 2); ctx.fill();
      const frac = b.core.hp / b.core.max;
      ctx.fillStyle = "#070b0d"; ctx.fillRect(kx - 16, ky - 24, 32, 3);
      ctx.fillStyle = "#f5b841"; ctx.fillRect(kx - 16, ky - 24, 32 * frac, 3);
    } else {
      ctx.fillStyle = "#485460"; ctx.fillRect(kx - 14, ky - 14, 28, 28);
      ctx.fillStyle = "#232c33"; ctx.fillRect(kx - 10, ky - 10, 20, 20);
      ctx.strokeStyle = "#6b7a86"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(kx - 10, ky - 10); ctx.lineTo(kx + 10, ky + 10); ctx.moveTo(kx + 10, ky - 10); ctx.lineTo(kx - 10, ky + 10); ctx.stroke();
    }
  }
}

function drawBullets(g, camX) {
  for (const b of g.bullets) {
    const x = b.x - camX, y = b.y;
    if (b.weapon === "laser") {
      ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - b.vx * 0.05, y - b.vy * 0.05); ctx.stroke();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - b.vx * 0.05, y - b.vy * 0.05); ctx.stroke();
    } else if (b.weapon === "spread") {
      ctx.fillStyle = "#ff5a1f"; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd27a"; ctx.fillRect(px(x) - 1, px(y) - 1, 2, 2);
    } else if (b.weapon === "rapid") {
      ctx.fillStyle = "#f5b841"; ctx.fillRect(px(x - b.vx * 0.02), px(y - b.vy * 0.02) - 1, 6, 3);
      ctx.fillStyle = "#fff4cc"; ctx.fillRect(px(x), px(y) - 1, 2, 2);
    } else {
      ctx.strokeStyle = "#ff5a1f"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - b.vx * 0.025, y - b.vy * 0.025); ctx.stroke();
      ctx.fillStyle = "#ffe0b0"; ctx.fillRect(px(x) - 1, px(y) - 1, 2, 2);
    }
  }
  for (const b of g.ebullets) {
    const x = px(b.x - camX), y = px(b.y);
    ctx.fillStyle = b.kind === "core" ? "#ff5a1f" : "#ff2e4c";
    ctx.beginPath(); ctx.arc(x, y, b.kind === "shell" ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd0d6"; ctx.fillRect(x - 1, y - 1, 2, 2);
  }
}

function drawHudCanvas(g) {
  const hs = view.h > 420 ? 11 : 9;
  const narrow = view.w < 560;
  const hudExtra = narrow ? hs + 6 : 0;
  ctx.font = "bold " + hs + "px monospace"; ctx.textBaseline = "top"; ctx.textAlign = "left";
  ctx.fillStyle = "rgba(5,8,10,.62)"; ctx.fillRect(-view.offX, 0, view.w, hs + 8);
  ctx.fillStyle = "#f5b841"; ctx.fillText("SCORE " + String(g.score).padStart(6, "0"), -view.offX + 6, 4);
  ctx.fillStyle = "#2997ff";
  let lives = "";
  for (let i = 0; i < Math.max(0, g.lives); i++) lives += "▲";
  ctx.fillText("LIVES " + lives, -view.offX + 6 + hs * 8.2, 4);
  const w = WEAPONS[g.player.weapon];
  ctx.fillStyle = g.player.weapon === "rifle" ? "#d7e0e6" : "#ff5a1f";
  ctx.fillText("WPN " + (w.letter ? w.letter + "·" : "") + w.label, -view.offX + 6 + hs * 16.2, 4);
  ctx.fillStyle = "#d7e0e6"; ctx.textAlign = "right"; if (narrow) { ctx.fillStyle = "rgba(5,8,10,.62)"; ctx.fillRect(-view.offX, hs + 8, view.w, hs + 5); ctx.fillStyle = "#d7e0e6"; ctx.textAlign = "right"; }
  ctx.fillText(g.level.label, view.w - view.offX - 6, narrow ? hs + 9 : 4); ctx.textAlign = "left";
  // progress bar
  const prog = Math.min(1, g.player.x / g.level.arenaStart);
  ctx.fillStyle = "#1d242a"; ctx.fillRect(VIEW_W / 2 - 40, VIEW_H - 6, 80, 3);
  ctx.fillStyle = "#f5b841"; ctx.fillRect(VIEW_W / 2 - 40, VIEW_H - 6, 80 * prog, 3);
  if (g.boss && !g.boss.defeated) {
    ctx.fillStyle = "rgba(5,8,10,.6)"; ctx.fillRect(VIEW_W / 2 - 80, 17 + hudExtra, 160, 10);
    ctx.fillStyle = "#ff2e4c"; ctx.font = "bold 8px monospace"; ctx.textAlign = "center";
    ctx.fillText(g.level.bossName + (g.boss.core.exposed ? " · CORE EXPOSED" : ""), VIEW_W / 2, 18 + hudExtra);
    ctx.textAlign = "left";
  }
  for (const t of g.pickupsText) {
    ctx.fillStyle = "#f5b841"; ctx.font = "bold 9px monospace"; ctx.textAlign = "center";
    ctx.fillText(t.text, px(t.x - g.camX), px(t.y)); ctx.textAlign = "left";
  }
  if (!g.player.alive && g.status === "playing") {
    ctx.fillStyle = "#ff2e4c"; ctx.font = "bold 12px monospace"; ctx.textAlign = "center";
    ctx.fillText("MAN DOWN", VIEW_W / 2, VIEW_H / 2 - 10); ctx.textAlign = "left";
  }
  if (ui.paused) {
    ctx.fillStyle = "rgba(5,8,10,.6)"; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = "#f5b841"; ctx.font = "bold 16px monospace"; ctx.textAlign = "center";
    ctx.fillText("PAUSED", VIEW_W / 2, VIEW_H / 2 - 8); ctx.textAlign = "left";
  }
}

function render() {
  const g = ui.game;
  if (!g) return;
  const th = THEMES[g.level.theme] || THEMES.jungle;
  const camX = g.camX - view.offX;
  ctx.save();
  ctx.fillStyle = "#070b0e"; ctx.fillRect(0, 0, view.w, view.h);
  ctx.translate(0, view.offY);
  if (g.shake > 0) ctx.translate(Math.round((Math.random() - 0.5) * g.shake), Math.round((Math.random() - 0.5) * g.shake));
  drawBackground(g, camX);
  drawTerrain(g, camX);
  if (g.boss) drawBoss(g.boss, camX, g.tick, g.level.theme);
  for (const pod of g.pods) drawPod(pod, camX, g.tick);
  for (const c of g.capsules) drawCapsule(c, camX, g.tick);
  for (const e of g.enemies) drawEnemy(e, camX, g.tick);
  drawCommando(g.player, camX, g.tick);
  drawBullets(g, camX);
  for (const q of g.particles) {
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color; ctx.fillRect(px(q.x - camX), px(q.y), q.size, q.size);
  }
  ctx.globalAlpha = 1;
  const extraBelow = view.h - VIEW_H - view.offY;
  if (extraBelow > 0) {
    ctx.fillStyle = th.ground; ctx.fillRect(-view.offX, VIEW_H, view.w, extraBelow + 2);
    ctx.fillStyle = "rgba(0,0,0,.35)";
    for (let y = VIEW_H + 6; y < VIEW_H + extraBelow; y += 10) ctx.fillRect(-view.offX, y, view.w, 1);
    ctx.fillStyle = "rgba(245,184,65,.18)"; ctx.fillRect(-view.offX, VIEW_H + 2, view.w, 1);
    ctx.fillStyle = "rgba(0,0,0,.30)";
    const scroll = (g.camX * 0.8) % 48;
    for (let x = -view.offX - 48 - scroll; x < view.w; x += 48) {
      ctx.fillRect(px(x), VIEW_H + 4, 3, extraBelow);
      ctx.beginPath(); ctx.moveTo(px(x), VIEW_H + 6); ctx.lineTo(px(x + 48), VIEW_H + extraBelow); ctx.lineTo(px(x + 45), VIEW_H + extraBelow); ctx.lineTo(px(x - 3), VIEW_H + 6); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = "rgba(255,255,255,.07)";
    for (let x = -view.offX - scroll + 8; x < view.w; x += 48) for (let y = VIEW_H + 12; y < VIEW_H + extraBelow; y += 20) ctx.fillRect(px(x), y, 2, 2);
    if (extraBelow > 26) hazardStrip(-view.offX, VIEW_H + extraBelow - 8, view.w, 5);
  }
  if (view.offY > 14) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = "#f5b841"; ctx.font = "bold 11px monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillText("OPERATION IRON VANGUARD", -view.offX + 10, -view.offY + 8);
    ctx.fillStyle = "#8b9aa5"; ctx.font = "bold 8px monospace";
    ctx.fillText(g.level.themeName + " THEATER - DROP ZONE " + String(Math.floor(g.player.x)).padStart(4, "0") + "M", -view.offX + 10, -view.offY + 24);
    ctx.restore();
  }
  // scanlines for CRT arcade glass
  ctx.fillStyle = "rgba(0,0,0,.08)";
  for (let y = 0; y < VIEW_H; y += 3) ctx.fillRect(0, y, VIEW_W, 1);
  drawHudCanvas(g);
  ctx.restore();
}

// ---------------- Sizing ----------------
// Adaptive viewport: internal resolution follows the screen box aspect so the
// battlefield fills the bezel with no letterbox bars. World stays 480x270 and is
// anchored toward the bottom; extra height shows more sky / foreground.
const view = { w: VIEW_W, h: VIEW_H, offX: 0, offY: 0 };
function resize() {
  const scr = $("screen");
  const aw = Math.max(100, scr.clientWidth - 2), ah = Math.max(80, scr.clientHeight - 2);
  const aspect = aw / ah;
  let w = VIEW_W, h = VIEW_H;
  if (aspect >= VIEW_W / VIEW_H) w = Math.round(VIEW_H * aspect);
  else h = Math.round(VIEW_W / aspect);
  w = Math.min(w, 760); h = Math.min(h, 640);
  view.w = Math.max(VIEW_W, w);
  view.h = Math.max(VIEW_H, h);
  view.offX = Math.floor((view.w - VIEW_W) / 2);
  view.offY = Math.floor((view.h - VIEW_H) * 0.62);
  canvas.width = view.w; canvas.height = view.h;
  ctx.imageSmoothingEnabled = false;
  const scale = Math.min(aw / view.w, ah / view.h);
  canvas.style.width = Math.floor(view.w * scale) + "px";
  canvas.style.height = Math.floor(view.h * scale) + "px";
}
window.addEventListener("resize", resize);

// ---------------- Loop ----------------
let last = performance.now();
let acc = 0;
let shootSfxGate = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const g = ui.game;
  if (g && ui.god) g.player.invuln = Math.max(g.player.invuln, 2);
  if (g && ui.started && !ui.paused && g.status === "playing") {
    acc += dt;
    let steps = 0;
    while (acc >= 1 / 60 && steps < 5) {
      step(g, inputNow());
      acc -= 1 / 60; steps++;
      for (const ev of drainEvents(g)) handleEvent(ev);
    }
  } else if (g) drainEvents(g);
  render();
  updateHud();
  if (g && (g.status === "clear" || g.status === "gameover") && !ui.submitted) {
    ui.submitted = true;
    if (g.status === "clear") sfx.clear();
    showEnd(g);
    submitRun(g);
    renderPanels();
  }
  requestAnimationFrame(frame);
}
function handleEvent(ev) {
  if (ev.type === "shoot") { if (shootSfxGate-- <= 0) { sfx.shoot(ev.weapon); shootSfxGate = ev.weapon === "rapid" ? 1 : 0; } }
  else if (ev.type === "explode") sfx.explode(ev.big);
  else if (ev.type === "hit") sfx.hit();
  else if (ev.type === "pickup") sfx.pickup();
  else if (ev.type === "podBreak") sfx.podBreak();
  else if (ev.type === "bossAlarm") sfx.alarm();
  else if (ev.type === "coreExposed") sfx.coreExposed();
  else if (ev.type === "jump") sfx.jump();
  else if (ev.type === "death") sfx.death();
  else if (ev.type === "bossDown") sfx.explode(true);
}

// ---------------- Input ----------------
const KEYMAP = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
  KeyZ: "jump", KeyK: "jump", Space: "jump",
  KeyX: "fire", KeyJ: "fire", KeyL: "fire", Enter: "fire"
};
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyM") { toggleMute(); return; }
  if (e.code === "KeyP") { togglePause(); return; }
  const k = KEYMAP[e.code];
  if (k) {
    e.preventDefault();
    keys[k] = true;
    if (!ui.started && ui.overlayKind === "title") startRun();
  }
  if ((e.code === "Enter" || e.code === "Space") && !ui.started && ui.overlayKind === "title") startRun();
});
window.addEventListener("keyup", (e) => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = false; e.preventDefault(); }
});
window.addEventListener("blur", () => { for (const k of Object.keys(keys)) keys[k] = false; });

function bindHold(btn) {
  const k = btn.dataset.k;
  const on = (e) => { e.preventDefault(); touch[k] = true; btn.classList.add("held"); sfx.unlock(); if (!ui.started && ui.overlayKind === "title") startRun(); };
  const off = (e) => { e.preventDefault(); touch[k] = false; btn.classList.remove("held"); };
  btn.addEventListener("pointerdown", on);
  btn.addEventListener("pointerup", off);
  btn.addEventListener("pointercancel", off);
  btn.addEventListener("pointerleave", off);
}
document.querySelectorAll("[data-k]").forEach(bindHold);
$("screen").addEventListener("pointerdown", () => { sfx.unlock(); if (!ui.started && ui.overlayKind === "title") startRun(); });

function toggleMute() {
  const m = audioBase.toggleMute();
  try { localStorage.setItem("ironvanguard_muted", m ? "1" : "0"); } catch {}
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
}
function togglePause() {
  if (!ui.started || !ui.game || ui.game.status !== "playing") return;
  ui.paused = !ui.paused;
  $("btn-pause").textContent = ui.paused ? "RESUME" : "PAUSE";
}
$("btn-mute").addEventListener("click", toggleMute);
$("btn-pause").addEventListener("click", togglePause);
$("btn-mute").textContent = localStorage.getItem("ironvanguard_muted") === "1" ? "SOUND OFF" : "SOUND ON";
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

// ---------------- Boot ----------------
const params = new URLSearchParams(location.search);
buildLevel();
showTitle();
resize();
loadProgress();
requestAnimationFrame(frame);

if (params.get("demo") === "1") {
  // Capture/demo: auto-commando plays a live firefight.
  ui.bot = true;
  if (params.get("stage")) ui.stageId = Math.max(1, Math.min(4, Number(params.get("stage")) || 1));
  if (params.get("mode")) ui.mode = params.get("mode");
  buildLevel();
  startRun();
  if (params.get("god") === "1") ui.god = true;
}

window.__IRONVANGUARD__ = {
  ui,
  start: startRun,
  setMode,
  selectStage,
  giveWeapon(w) { if (WEAPONS[w]) ui.game.player.weapon = w; },
  warpToBoss() {
    const g = ui.game;
    g.player.x = g.level.arenaStart + 151;
    g.camX = g.level.arenaStart;
  },
  stepN(n, inp) { for (let i = 0; i < n; i++) { step(ui.game, inp || inputNow()); drainEvents(ui.game); } render(); },
  snapshot() {
    const g = ui.game;
    return { status: g.status, x: g.player.x, y: g.player.y, weapon: g.player.weapon, aim: g.player.aim.name, score: g.score, kills: g.kills, bullets: g.bullets.length, enemies: g.enemies.filter((e) => e.alive).length, boss: !!g.boss, mode: ui.mode, label: g.level.label };
  }
};

window.__FORGE_SMOKE__ = async () => {
  const before = ui.game.tick;
  ui.bot = true;
  startRun();
  for (let i = 0; i < 240; i++) { step(ui.game, botInput(ui.game)); drainEvents(ui.game); }
  const advanced = ui.game.tick > before && ui.game.player.x > 60;
  const fired = ui.game.shots > 0;
  setMode("daily");
  const dailyOk = ui.level.mode === "daily";
  setMode("endless");
  const endlessOk = ui.level.mode === "endless" && ui.level.wave === 1;
  setMode("campaign");
  ui.bot = false;
  buildLevel();
  ui.started = false;
  showTitle();
  render();
  return { ok: advanced && fired && dailyOk && endlessOk, advanced, fired, dailyOk, endlessOk };
};
