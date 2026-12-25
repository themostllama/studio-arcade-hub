import {
  COLS, ROWS, ORDERS,
  createSession, moveActive, rotateActive, stepDown, hardDrop, lockActive, activeGrounded, ghostCells, pieceCells,
  getOrder, getDailyPour, getEndless, goalProgress, goalMet, goalLabel, buildShareCard, starsFor, utcDateKey
} from "./shared/foundry.mjs";

const $ = (id) => document.getElementById(id);
const mold = $("mold");
const ctx = mold.getContext("2d");
const nextCv = $("next");
const nctx = nextCv.getContext("2d");
const gauge = $("gauge");
const gctx = gauge.getContext("2d");

const COLORS = {
  2:  { base: "#4a535c", hi: "#7b8791", lo: "#2c3238", ink: "#eef2f5" },
  4:  { base: "#8b959f", hi: "#c3ccd4", lo: "#565e66", ink: "#14181b" },
  8:  { base: "#9c5a33", hi: "#c9855a", lo: "#5e331b", ink: "#ffe6d2" },
  16: { base: "#d2621f", hi: "#ff9550", lo: "#7c340c", ink: "#1a0a04" },
  32: { base: "#ff7a2e", hi: "#ffb070", lo: "#b83f0a", ink: "#1a0a04" },
  64: { base: "#fff1c1", hi: "#fffbe8", lo: "#e0b45c", ink: "#5a2206" }
};

// ------------------------------------------------------------------ audio (procedural Web Audio)
const Sound = (() => {
  let ac = null;
  let master = null;
  let muted = false;
  try { muted = localStorage.getItem("dominoweld_muted") === "1"; } catch {}
  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = muted ? 0 : 0.7;
      master.connect(ac.destination);
    }
    if (ac.state === "suspended") ac.resume().catch(() => {});
    return ac;
  }
  function noiseBuffer(seconds) {
    const len = Math.floor(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  // Heavy anvil clank: inharmonic metal partials + short noise transient + low thud.
  function clank(strength = 1) {
    if (!ensure() || muted) return;
    const t = ac.currentTime;
    const partials = [1, 2.76, 5.4, 8.93];
    partials.forEach((p, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.setValueAtTime(185 * p, t);
      o.frequency.exponentialRampToValueAtTime(170 * p, t + 0.25);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime((0.32 / (i + 1)) * strength, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32 / (1 + i * 0.5));
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.4);
    });
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(0.08);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 3200; bp.Q.value = 1.2;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.35 * strength, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    n.connect(bp).connect(ng).connect(master);
    n.start(t);
    const thud = ac.createOscillator();
    const tg = ac.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(95, t);
    thud.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    tg.gain.setValueAtTime(0.5 * strength, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    thud.connect(tg).connect(master);
    thud.start(t); thud.stop(t + 0.25);
  }
  // Molten weld hiss-chord, ascending with chain depth.
  function weld(chain = 1, count = 1) {
    if (!ensure() || muted) return;
    const t = ac.currentTime;
    const root = 220 * Math.pow(2, Math.min(chain - 1, 8) / 12 * 2);
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(0.45);
    const hp = ac.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.setValueAtTime(1800 + chain * 300, t);
    hp.frequency.exponentialRampToValueAtTime(6000, t + 0.35);
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    n.connect(hp).connect(ng).connect(master);
    n.start(t);
    [1, 1.25, 1.5, 2].slice(0, 2 + Math.min(count, 2)).forEach((ratio, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(root * ratio, t);
      o.frequency.exponentialRampToValueAtTime(root * ratio * 1.5, t + 0.3);
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = 2400;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.02 + i * 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(lp).connect(g).connect(master);
      o.start(t); o.stop(t + 0.42);
    });
  }
  function barClear(chain = 1) {
    if (!ensure() || muted) return;
    const t = ac.currentTime;
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(0.9);
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(3800, t + 0.5);
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.4, t + 0.08);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    n.connect(lp).connect(ng).connect(master);
    n.start(t);
    [0, 7, 12].forEach((semi, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "square";
      o.frequency.value = 110 * Math.pow(2, (semi + Math.min(chain, 6)) / 12);
      g.gain.setValueAtTime(0.0001, t + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.02 + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + 0.75);
    });
  }
  function tick() {
    if (!ensure() || muted) return;
    const t = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "square"; o.frequency.value = 640;
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.05);
  }
  function end(won) {
    if (!ensure() || muted) return;
    const t = ac.currentTime;
    (won ? [0, 4, 7, 12] : [0, -3, -7]).forEach((semi, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "triangle";
      o.frequency.value = 220 * Math.pow(2, semi / 12);
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02 + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5 + i * 0.12);
      o.connect(g).connect(master);
      o.start(t + i * 0.12); o.stop(t + 0.6 + i * 0.12);
    });
  }
  return {
    unlock: ensure, clank, weld, barClear, tick, end,
    isMuted: () => muted,
    toggle() {
      muted = !muted;
      try { localStorage.setItem("dominoweld_muted", muted ? "1" : "0"); } catch {}
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.7, ac.currentTime, 0.01);
      return muted;
    }
  };
})();

// ------------------------------------------------------------------ state
const state = {
  mode: "orders",
  orderId: 1,
  date: utcDateKey(),
  seed: "smelt",
  challenge: null,
  session: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  resolving: false,
  paused: false,
  animBoard: null,
  fx: [],
  flashRows: [],
  shake: 0,
  fallTimer: 0,
  lockTimer: 0,
  lastTs: 0,
  recorded: [],
  startedAt: 0,
  submitted: false,
  shareText: "",
  heat: 0.2
};

function localProgress() {
  try { return JSON.parse(localStorage.getItem("dominoweld_progress") || "{}"); } catch { return {}; }
}
function saveLocal(key, value) {
  const p = localProgress();
  p[key] = Math.max(Number(p[key] || 0), Number(value || 0));
  try { localStorage.setItem("dominoweld_progress", JSON.stringify(p)); } catch {}
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state?date=" + state.date);
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (data.streak && typeof data.streak === "object") state.progress.streak = data.streak.currentStreak || 0;
    else if (typeof data.streak === "number") state.progress.streak = data.streak;
  } catch {}
  try {
    const { data } = await api("/api/leaderboard?mode=endless&limit=5");
    if (Array.isArray(data.entries)) state.progress.leaderboard = data.entries;
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  renderOrders();
  renderLeaderboard();
}

function starsForOrder(id) {
  const lp = localProgress();
  const lvl = state.progress.levels.find((l) => l.levelId === "order:" + id);
  return Math.max(lvl ? lvl.stars : 0, Number(lp["order:" + id] || 0));
}

function renderOrders() {
  const ol = $("order-list");
  ol.innerHTML = "";
  let unlocked = true;
  for (const o of ORDERS) {
    const stars = starsForOrder(o.id);
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = '<span class="num">' + String(o.id).padStart(2, "0") + '</span><span>' + o.name + '</span><span class="stars">' + "★".repeat(stars) + "☆".repeat(3 - stars) + "</span>";
    if (o.id === state.orderId && state.mode === "orders") b.classList.add("current");
    if (!unlocked) { b.classList.add("locked"); b.disabled = true; }
    b.addEventListener("click", () => { state.orderId = o.id; startChallenge(); });
    li.appendChild(b);
    ol.appendChild(li);
    unlocked = stars > 0;
  }
}

function renderLeaderboard() {
  const lb = $("leaderboard");
  const lp = localProgress();
  const entries = state.progress.leaderboard.slice();
  if (!entries.length && lp.endless) entries.push({ playerName: "YOU", score: lp.endless });
  lb.innerHTML = entries.length ? entries.map((e) => "<li>" + String(e.playerName || "FOUNDER") + " · " + e.score + "</li>").join("") : '<li class="dim">No smelts logged yet.</li>';
}

function loadChallenge() {
  if (state.mode === "daily") return getDailyPour(state.date);
  if (state.mode === "endless") return getEndless(state.seed);
  return getOrder(state.orderId);
}

function startChallenge() {
  state.challenge = loadChallenge();
  state.session = createSession(state.challenge);
  state.resolving = false;
  state.paused = false;
  state.animBoard = null;
  state.fx = [];
  state.flashRows = [];
  state.recorded = [];
  state.submitted = false;
  state.startedAt = performance.now();
  state.fallTimer = 0;
  state.lockTimer = 0;
  $("banner").hidden = true;
  $("status-line").textContent = "MOLD READY · DROP MATCHING INGOTS TO WELD";
  $("combo-line").textContent = "CASCADE IDLE";
  renderOrders();
  renderHud();
  syncPanels();
}

function syncPanels() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("order-list").hidden = state.mode !== "orders";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "orders" ? "FOUNDRY ORDERS" : state.mode === "daily" ? "DAILY POUR" : "ENDLESS SMELT";
  if (state.mode === "daily") {
    $("daily-date").textContent = "UTC " + state.date;
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  }
}

function renderHud() {
  const s = state.session;
  const c = state.challenge;
  if (!s || !c) return;
  const st = s.stats;
  if (state.mode === "orders") {
    $("kicker").textContent = "ORDER " + String(c.id).padStart(2, "0") + " · " + c.pieceLimit + " DOMINO LIMIT";
  } else if (state.mode === "daily") {
    $("kicker").textContent = "DAILY POUR · UTC " + c.date + " · SEED " + c.seed.toString(16).toUpperCase();
  } else {
    $("kicker").textContent = "ENDLESS SMELT · SPEED TIER " + (1 + Math.floor(st.pieces / 10));
  }
  $("challenge-name").textContent = c.name;
  $("teach").textContent = c.teaches || (state.mode === "daily" ? "Same pour for every founder today. Clear 3 molten bars within 30 dominoes." : "Survive as long as the mold allows.");
  const goal = c.goal;
  if (goal) {
    const p = goalProgress(goal, st);
    $("goal-text").textContent = goalLabel(goal);
    $("goal-fill").style.width = Math.round((p / goal.target) * 100) + "%";
    const left = Math.max(0, c.pieceLimit - st.pieces);
    $("goal-progress").textContent = p + " / " + goal.target + " · " + left + " DOMINOES LEFT";
    document.querySelector(".goal-label").textContent = "ORDER";
  } else {
    $("goal-text").textContent = "SURVIVE THE SMELT";
    const h = Math.max(...s.board.map((r, i) => (r.some(Boolean) ? ROWS - i : 0)));
    $("goal-fill").style.width = Math.round((h / ROWS) * 100) + "%";
    $("goal-progress").textContent = st.pieces + " DOMINOES POURED · MOLD " + Math.round((h / ROWS) * 100) + "% FULL";
    document.querySelector(".goal-label").textContent = "RUN";
  }
  $("stat-score").textContent = st.score;
  $("stat-chain").textContent = "x" + st.maxChain;
  $("stat-welds").textContent = st.welds;
  $("stat-bars").textContent = st.bars;
  $("stat-ingot").textContent = st.maxIngot || "—";
  $("stat-pieces").textContent = st.pieces;
  $("m-score").textContent = st.score;
  $("m-bars").textContent = st.bars;
  $("m-chain").textContent = "x" + st.maxChain;
  const lp = localProgress();
  const key = state.mode === "orders" ? "best:order:" + c.id : state.mode === "daily" ? "best:daily:" + c.date : "endless";
  $("stat-best").textContent = lp[key] ? lp[key] : "—";
  const stars = goal ? starsFor(c, st, st.pieces) : 0;
  $("stat-stars").textContent = goal ? "★".repeat(stars) + "☆".repeat(3 - stars) : "—";
}

// ------------------------------------------------------------------ input actions
function act(name) {
  const s = state.session;
  if (!s) return;
  Sound.unlock();
  if (name === "restart") { startChallenge(); return; }
  if (name === "pause") { if (s.status === "playing") { state.paused = !state.paused; banner(state.paused ? "PAUSED" : null); } return; }
  if (state.paused || state.resolving || s.status !== "playing" || !s.active) return;
  if (name === "left" && moveActive(s, -1)) Sound.tick();
  if (name === "right" && moveActive(s, 1)) Sound.tick();
  if (name === "rotate" && rotateActive(s, 1)) Sound.tick();
  if (name === "rotateBack" && rotateActive(s, -1)) Sound.tick();
  if (name === "down") { if (stepDown(s)) { state.fallTimer = 0; } else tryLock(); }
  if (name === "drop") {
    while (stepDown(s)) { /* fall */ }
    tryLock(true);
  }
}

function banner(text, sub) {
  const b = $("banner");
  if (!text) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = text + (sub ? "<small>" + sub + "</small>" : "");
}

function tryLock(hard = false) {
  const s = state.session;
  if (!s.active) return;
  const a = s.active;
  const res = lockActive(s);
  Sound.clank(hard ? 1.2 : 0.9);
  state.shake = hard ? 6 : 3;
  if (res) animateResolution(res.events);
  else afterResolve();
}

async function animateResolution(events) {
  state.resolving = true;
  for (const ev of events) {
    if (ev.type === "weld") {
      Sound.weld(ev.chain, ev.welds.length);
      for (const w of ev.welds) state.fx.push({ kind: "weld", ...w, t: 0 });
      $("combo-line").textContent = "WELD CHAIN x" + ev.chain + " · +" + ev.gained;
      state.heat = Math.min(1, 0.3 + ev.chain * 0.15);
    } else if (ev.type === "clear") {
      Sound.barClear(ev.chain);
      state.flashRows = ev.rows.map((r) => ({ ...r, t: 0 }));
      state.shake = 10;
      $("combo-line").textContent = (ev.hot64.length ? "WHITE-HOT 64 · " : "") + "MOLTEN BAR" + (ev.rows.length > 1 ? "S" : "") + " TAPPED x" + ev.rows.length + " · +" + ev.gained;
    }
    state.animBoard = ev.board;
    renderHud();
    await wait(ev.type === "clear" ? 420 : 300);
  }
  state.animBoard = null;
  state.resolving = false;
  afterResolve();
}

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function afterResolve() {
  const s = state.session;
  renderHud();
  if (s.status !== "playing") finishRun();
}

async function finishRun() {
  const s = state.session;
  const c = state.challenge;
  if (state.submitted) return;
  state.submitted = true;
  const won = s.status === "won";
  Sound.end(won);
  const lp = localProgress();
  const key = state.mode === "orders" ? "best:order:" + c.id : state.mode === "daily" ? "best:daily:" + c.date : "endless";
  saveLocal(key, s.stats.score);
  if (state.mode === "orders" && won) saveLocal("order:" + c.id, starsFor(c, s.stats, s.stats.pieces));
  if (state.mode === "daily") {
    state.shareText = buildShareCard(c.date, s.stats, c.goal, won);
    $("share-card").textContent = state.shareText;
  }
  if (won) banner("ORDER FORGED", "Score " + s.stats.score + " · press R or ↺ for the next pour");
  else if (state.mode === "endless") banner("MOLD OVERFLOW", "Alloy " + s.stats.score + " · " + s.stats.pieces + " dominoes");
  else banner("POUR COOLED", "Goal missed · press R or ↺ to retry");
  $("status-line").textContent = won ? "RUN COMPLETE · FOUNDRY ORDER FILLED" : "RUN ENDED";
  try {
    const { res, data } = await api("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        orderId: state.orderId,
        date: state.date,
        seed: state.seed,
        moves: state.session.moves,
        timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    if (res.ok && data && typeof data.revision === "number") {
      state.revision = data.revision;
      if (data.state) {
        if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
        if (data.state.streak && typeof data.state.streak === "object") state.progress.streak = data.state.streak.currentStreak || 0;
      }
      if (data.shareCard) { state.shareText = data.shareCard; $("share-card").textContent = data.shareCard; }
      $("revision-pill").textContent = "REV " + state.revision;
    }
  } catch {}
  if (state.mode === "endless") {
    try {
      const { data } = await api("/api/leaderboard?mode=endless&limit=5");
      if (Array.isArray(data.entries) && data.entries.length) state.progress.leaderboard = data.entries;
    } catch {}
    renderLeaderboard();
  }
  renderOrders();
  renderHud();
  void lp;
}

// ------------------------------------------------------------------ rendering
const L = { x: 34, y: 30, cell: 58, gap: 4 };

function fitCanvas(cv) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { dpr, w: rect.width, h: rect.height };
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawIngot(c, x, y, size, v, opts = {}) {
  const col = COLORS[v] || COLORS[2];
  const pad = size * 0.06;
  const w = size - pad * 2;
  c.save();
  if (opts.alpha != null) c.globalAlpha = opts.alpha;
  // cast shadow
  c.fillStyle = "rgba(0,0,0,0.55)";
  roundRect(c, x + pad + 2, y + pad + 3, w, w, size * 0.08);
  c.fill();
  const g = c.createLinearGradient(x, y, x + size, y + size);
  g.addColorStop(0, col.hi);
  g.addColorStop(0.45, col.base);
  g.addColorStop(1, col.lo);
  c.fillStyle = g;
  roundRect(c, x + pad, y + pad, w, w, size * 0.08);
  c.fill();
  // brushed steel streaks
  c.save();
  c.clip();
  c.strokeStyle = "rgba(255,255,255,0.07)";
  c.lineWidth = 1;
  for (let i = 0; i < size; i += 3) {
    c.beginPath(); c.moveTo(x + i, y); c.lineTo(x + i - size * 0.4, y + size); c.stroke();
  }
  c.restore();
  // bevel
  c.lineWidth = Math.max(1, size * 0.035);
  c.strokeStyle = "rgba(0,0,0,0.55)";
  roundRect(c, x + pad, y + pad, w, w, size * 0.08);
  c.stroke();
  c.lineWidth = 1;
  c.strokeStyle = "rgba(255,255,255,0.28)";
  c.beginPath(); c.moveTo(x + pad + 3, y + pad + size * 0.1); c.lineTo(x + pad + 3, y + pad + w - 3); c.moveTo(x + pad + 3, y + pad + 3); c.lineTo(x + pad + w - 3, y + pad + 3); c.stroke();
  // rivets
  c.fillStyle = "rgba(0,0,0,0.35)";
  const rv = size * 0.035;
  for (const [rx, ry] of [[0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.83, 0.83]]) {
    c.beginPath(); c.arc(x + size * rx, y + size * ry, rv, 0, Math.PI * 2); c.fill();
  }
  if (v >= 32) {
    c.shadowColor = v === 64 ? "#fff1c1" : "#ff5e1a";
    c.shadowBlur = size * (v === 64 ? 0.5 : 0.35);
    c.strokeStyle = v === 64 ? "rgba(255,241,193,0.9)" : "rgba(255,140,60,0.8)";
    c.lineWidth = 2;
    roundRect(c, x + pad, y + pad, w, w, size * 0.08);
    c.stroke();
    c.shadowBlur = 0;
  }
  // stamped number
  c.fillStyle = col.ink;
  c.font = "700 " + Math.round(size * (v >= 10 ? 0.4 : 0.48)) + "px " + "Arial Narrow, Roboto Condensed, Helvetica Neue, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.shadowColor = "rgba(255,255,255,0.18)";
  c.shadowOffsetY = 1;
  c.fillText(String(v), x + size / 2, y + size / 2 + size * 0.02);
  c.restore();
}

function drawMold(ts) {
  const { w, h } = fitCanvas(mold);
  const s = state.session;
  ctx.setTransform(mold.width / 420, 0, 0, mold.height / 760, 0, 0);
  const W = 420, H = 760;
  ctx.clearRect(0, 0, W, H);
  const sx = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  const sy = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  state.shake *= 0.85;
  if (state.shake < 0.3) state.shake = 0;
  ctx.save();
  ctx.translate(sx, sy);

  // cast-iron outer frame
  const frame = ctx.createLinearGradient(0, 0, W, H);
  frame.addColorStop(0, "#3a322f");
  frame.addColorStop(0.5, "#241f1d");
  frame.addColorStop(1, "#15110f");
  ctx.fillStyle = frame;
  roundRect(ctx, 4, 4, W - 8, H - 8, 10);
  ctx.fill();
  ctx.strokeStyle = "#050404";
  ctx.lineWidth = 3;
  ctx.stroke();
  // bolts
  ctx.fillStyle = "#8d98a3";
  for (const [bx, by] of [[18, 18], [W - 18, 18], [18, H - 18], [W - 18, H - 18], [W / 2, 16], [W / 2, H - 16]]) {
    ctx.beginPath(); ctx.arc(bx, by, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1a1614"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(bx - 3, by); ctx.lineTo(bx + 3, by); ctx.stroke();
  }
  // stamped plate title
  ctx.fillStyle = "#9aa6b2";
  ctx.font = "700 11px Arial Narrow, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("MOLD DW-06", 34, 22);
  ctx.textAlign = "right";
  ctx.fillStyle = "#ff5e1a";
  ctx.fillText("HEAT " + Math.round(state.heat * 100) + "%", W - 34, 22);

  const gx = L.x, gy = L.y, cell = L.cell;
  const gw = COLS * cell, gh = ROWS * cell;
  // mold cavity
  const cav = ctx.createLinearGradient(0, gy, 0, gy + gh);
  cav.addColorStop(0, "#0b0908");
  cav.addColorStop(0.75, "#120c09");
  cav.addColorStop(1, "#2a120a");
  ctx.fillStyle = cav;
  ctx.fillRect(gx - 6, gy - 6, gw + 12, gh + 12);
  ctx.strokeStyle = "#4a3d37";
  ctx.lineWidth = 2;
  ctx.strokeRect(gx - 6, gy - 6, gw + 12, gh + 12);
  // molten bed glow at bottom
  const glow = ctx.createLinearGradient(0, gy + gh - 120, 0, gy + gh + 6);
  glow.addColorStop(0, "rgba(255,94,26,0)");
  glow.addColorStop(1, "rgba(255,94,26," + (0.25 + state.heat * 0.35) + ")");
  ctx.fillStyle = glow;
  ctx.fillRect(gx - 6, gy + gh - 120, gw + 12, gh + 12);

  // grid sockets
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = gx + c * cell, y = gy + r * cell;
      ctx.fillStyle = "rgba(255,255,255,0.018)";
      roundRect(ctx, x + 4, y + 4, cell - 8, cell - 8, 4);
      ctx.fill();
      ctx.strokeStyle = "rgba(154,166,178,0.08)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // danger line (top-out at row 2)
  ctx.strokeStyle = "rgba(255,94,26,0.55)";
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(gx - 4, gy + 2 * cell); ctx.lineTo(gx + gw + 4, gy + 2 * cell); ctx.stroke();
  ctx.setLineDash([]);

  if (!s) { ctx.restore(); return; }
  const board = state.animBoard || s.board;

  // ghost
  if (s.active && !state.resolving && s.status === "playing" && !state.paused) {
    for (const g of ghostCells(s)) {
      if (g.y < 0) continue;
      const x = gx + g.x * cell, y = gy + g.y * cell;
      ctx.strokeStyle = "rgba(255,241,193,0.35)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      roundRect(ctx, x + 6, y + 6, cell - 12, cell - 12, 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // settled ingots
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      if (v) drawIngot(ctx, gx + c * cell, gy + r * cell, cell, v);
    }
  }

  // weld seams between equal neighbours (hints)
  ctx.strokeStyle = "rgba(255,160,80,0.0)";

  // flash rows
  for (const fr of state.flashRows) {
    const y = gy + fr.r * cell;
    const a = Math.max(0, 1 - fr.t / 420);
    const fg = ctx.createLinearGradient(gx, 0, gx + gw, 0);
    fg.addColorStop(0, "rgba(255,94,26," + 0.85 * a + ")");
    fg.addColorStop(0.5, "rgba(255,241,193," + 0.95 * a + ")");
    fg.addColorStop(1, "rgba(255,94,26," + 0.85 * a + ")");
    ctx.fillStyle = fg;
    ctx.fillRect(gx - 4, y + 2, gw + 8, cell - 4);
    fr.t += 16;
  }
  state.flashRows = state.flashRows.filter((f) => f.t < 420);

  // weld fx
  for (const f of state.fx) {
    const a = Math.max(0, 1 - f.t / 320);
    const x1 = gx + f.from.c * cell + cell / 2, y1 = gy + f.from.r * cell + cell / 2;
    const x2 = gx + f.to.c * cell + cell / 2, y2 = gy + f.to.r * cell + cell / 2;
    ctx.strokeStyle = "rgba(255,241,193," + a + ")";
    ctx.lineWidth = 6 * a + 1;
    ctx.shadowColor = "#ff5e1a";
    ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 5; i++) {
      const px = x2 + Math.sin(i * 2.3 + f.t * 0.02) * (10 + f.t * 0.08);
      const py = y2 - f.t * 0.09 - i * 3;
      ctx.fillStyle = "rgba(255," + (120 + i * 20) + ",40," + a + ")";
      ctx.fillRect(px, py, 3, 3);
    }
    f.t += 16;
  }
  state.fx = state.fx.filter((f) => f.t < 320);

  // active domino + weld seam between halves
  if (s.active && s.status === "playing") {
    const a = s.active;
    const cells = pieceCells(a.piece, a.x, a.y, a.rot);
    for (const cc of cells) if (cc.y >= 0) drawIngot(ctx, gx + cc.x * cell, gy + cc.y * cell, cell, cc.v);
    const [p, q] = cells;
    if (p.y >= 0 && q.y >= 0) {
      ctx.strokeStyle = p.v === q.v ? "rgba(255,241,193,0.95)" : "rgba(20,14,12,0.9)";
      ctx.lineWidth = p.v === q.v ? 3 : 2;
      ctx.beginPath();
      if (p.y === q.y) {
        const mx = gx + Math.max(p.x, q.x) * cell;
        const yy = gy + p.y * cell;
        ctx.moveTo(mx, yy + 8); ctx.lineTo(mx, yy + cell - 8);
      } else {
        const my = gy + Math.max(p.y, q.y) * cell;
        const xx = gx + p.x * cell;
        ctx.moveTo(xx + 8, my); ctx.lineTo(xx + cell - 8, my);
      }
      ctx.stroke();
    }
  }

  // slag channel at base
  ctx.fillStyle = "#0a0807";
  ctx.fillRect(gx - 6, gy + gh + 8, gw + 12, 14);
  const slag = ctx.createLinearGradient(gx, 0, gx + gw, 0);
  slag.addColorStop(0, "#7a2406");
  slag.addColorStop(0.5, "#ff7a2e");
  slag.addColorStop(1, "#7a2406");
  ctx.fillStyle = slag;
  ctx.fillRect(gx, gy + gh + 12, gw, 6);

  if (state.paused) {
    ctx.fillStyle = "rgba(10,8,7,0.55)";
    ctx.fillRect(gx - 6, gy - 6, gw + 12, gh + 12);
  }
  ctx.restore();
  void ts; void w; void h;
}

function drawNext() {
  fitCanvas(nextCv);
  const rect = nextCv.getBoundingClientRect();
  nctx.setTransform(nextCv.width / Math.max(1, rect.width), 0, 0, nextCv.height / Math.max(1, rect.height), 0, 0);
  const W = rect.width, H = rect.height;
  nctx.clearRect(0, 0, W, H);
  const s = state.session;
  if (!s) return;
  const size = Math.min(W * 0.62, 40);
  for (let i = 1; i <= 3; i++) {
    const p = s.challenge.pieces[s.index + i];
    const cy = 8 + (i - 1) * (size * 2 + 18);
    if (!p) break;
    const x = (W - size) / 2;
    nctx.globalAlpha = i === 1 ? 1 : 0.55;
    drawIngot(nctx, x, cy, size, p.a);
    drawIngot(nctx, x, cy + size, size, p.b);
    nctx.globalAlpha = 1;
    nctx.strokeStyle = p.a === p.b ? "rgba(255,241,193,0.9)" : "rgba(10,8,7,0.9)";
    nctx.lineWidth = 2;
    nctx.beginPath(); nctx.moveTo(x + 5, cy + size); nctx.lineTo(x + size - 5, cy + size); nctx.stroke();
  }
}

function drawGauge(ts) {
  fitCanvas(gauge);
  const rect = gauge.getBoundingClientRect();
  gctx.setTransform(gauge.width / Math.max(1, rect.width), 0, 0, gauge.height / Math.max(1, rect.height), 0, 0);
  const W = rect.width, H = rect.height;
  gctx.clearRect(0, 0, W, H);
  gctx.fillStyle = "#0b0908";
  gctx.fillRect(0, 0, W, H);
  // chart-recorder grid
  gctx.strokeStyle = "rgba(154,166,178,0.12)";
  gctx.lineWidth = 1;
  for (let x = 0; x < W; x += 16) { gctx.beginPath(); gctx.moveTo(x, 0); gctx.lineTo(x, H); gctx.stroke(); }
  for (let y = 0; y < H; y += 14) { gctx.beginPath(); gctx.moveTo(0, y); gctx.lineTo(W, y); gctx.stroke(); }
  const s = state.session;
  const chain = s ? s.stats.maxChain : 0;
  gctx.strokeStyle = "#ff5e1a";
  gctx.lineWidth = 2;
  gctx.shadowColor = "#ff5e1a";
  gctx.shadowBlur = 8;
  gctx.beginPath();
  for (let x = 0; x <= W; x += 3) {
    const base = H * 0.62;
    const heat = Math.sin(x * 0.045 + ts * 0.002) * 6 + Math.sin(x * 0.11 - ts * 0.003) * 3;
    const spike = state.fx.length || state.flashRows.length ? Math.sin(x * 0.3) * 18 : 0;
    const y = base + heat + spike - chain * 2;
    if (x === 0) gctx.moveTo(x, y); else gctx.lineTo(x, y);
  }
  gctx.stroke();
  gctx.shadowBlur = 0;
  gctx.fillStyle = "#9aa6b2";
  gctx.font = "700 10px Arial Narrow, sans-serif";
  gctx.fillText("FURNACE TRACE · CHAIN x" + chain, 8, 14);
  state.heat = Math.max(0.2, state.heat - 0.002);
}

function loop(ts) {
  const dt = Math.min(50, ts - (state.lastTs || ts));
  state.lastTs = ts;
  const s = state.session;
  if (s && s.status === "playing" && !state.paused && !state.resolving && s.active) {
    const tier = state.mode === "endless" ? Math.floor(s.stats.pieces / 10) : Math.floor(s.stats.pieces / 14);
    const interval = Math.max(140, 900 - tier * 90);
    state.fallTimer += dt;
    if (activeGrounded(s)) {
      state.lockTimer += dt;
      if (state.lockTimer > 480) { state.lockTimer = 0; tryLock(); }
    } else {
      state.lockTimer = 0;
      if (state.fallTimer >= interval) { state.fallTimer = 0; stepDown(s); }
    }
  }
  drawMold(ts);
  drawNext();
  drawGauge(ts);
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------ wiring
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  startChallenge();
}));
document.querySelectorAll(".pad").forEach((b) => b.addEventListener("click", () => act(b.dataset.act)));
$("btn-mute").addEventListener("click", () => {
  const m = Sound.toggle();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-mute").textContent = Sound.isMuted() ? "SOUND OFF" : "SOUND ON";
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY POUR CARD"), 1200); } catch {}
});

window.addEventListener("keydown", (e) => {
  const k = e.key;
  const map = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "rotate", x: "rotate", X: "rotate", z: "rotateBack", Z: "rotateBack", ArrowDown: "down", " ": "drop", p: "pause", P: "pause", r: "restart", R: "restart" };
  if (map[k]) { e.preventDefault(); act(map[k]); }
});

// touch swipe on mold
let touch = null;
mold.addEventListener("pointerdown", (e) => { touch = { x: e.clientX, y: e.clientY, t: performance.now() }; });
mold.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  const dt = performance.now() - touch.t;
  touch = null;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 300) act("rotate");
  else if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "right" : "left");
  else if (dy > 40) act("drop");
});

window.__FORGE_SMOKE__ = async () => {
  const s = state.session;
  if (!s) return { ok: false };
  return { ok: true, mode: state.mode, pieces: s.challenge.pieces.length, status: s.status, cols: COLS, rows: ROWS };
};

window.__DOMINOWELD__ = {
  state,
  act,
  startChallenge,
  setMode(mode, opts = {}) {
    state.mode = mode;
    if (opts.orderId) state.orderId = opts.orderId;
    if (opts.date) state.date = opts.date;
    startChallenge();
  },
  dropPiece(rot, col) {
    const s = state.session;
    if (!s || !s.active || state.resolving) return false;
    let guard = 0;
    while (s.active.rot !== rot && guard++ < 4) rotateActive(s, 1);
    while (s.active.x < col && moveActive(s, 1)) { /* */ }
    while (s.active.x > col && moveActive(s, -1)) { /* */ }
    while (stepDown(s)) { /* */ }
    tryLock(true);
    return true;
  }
};

startChallenge();
loadProgress();
requestAnimationFrame(loop);
