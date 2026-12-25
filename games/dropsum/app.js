import {
  COLS, ROWS, TARGETS, ASSIST_WINDOW,
  createGame, playColumn, landingRow, findSumRuns, complementPairs,
  getChallenge, listChallenges, challengeConfig, getDaily, dailyConfig, endlessConfig,
  buildDailyShareCard, starsFor, utcDateKey, columnHeight
} from "./shared/dropsum.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "dropsum_muted", masterGain: 0.55 });

const LCD = "#a3c962";
const INK = "#1d2a14";
const ORANGE = "#ff6a00";

// ---------------------------------------------------------------- audio
let actx = null;
let master = null;
function ensureAudio() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) {
    actx = new AC();
    master = actx.createGain();
    master.gain.value = 0.6;
    master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}

/** Crisp calculator key click: short filtered noise tick + tiny square blip. */
function keyClick(pitch = 1) {
  const c = ensureAudio();
  if (!c) return;
  const t = c.currentTime;
  const n = Math.floor(c.sampleRate * 0.025);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2600 * pitch;
  bp.Q.value = 1.4;
  const g = c.createGain();
  g.gain.value = 0.5;
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t);
  const o = c.createOscillator();
  const og = c.createGain();
  o.type = "square";
  o.frequency.setValueAtTime(1800 * pitch, t);
  og.gain.setValueAtTime(0.05, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  o.connect(og); og.connect(master);
  o.start(t); o.stop(t + 0.035);
}

/** Register bell: bright metallic partials with long decay, like a cash-register chime. */
function bell(combo = 1) {
  const c = ensureAudio();
  if (!c) return;
  const t = c.currentTime;
  const base = 1320 * Math.pow(1.122, Math.min(6, combo - 1));
  const partials = [[1, 0.22, 1.1], [2.76, 0.09, 0.7], [5.4, 0.04, 0.4], [8.93, 0.02, 0.25]];
  for (const [ratio, gain, dur] of partials) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = base * ratio;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }
}

function buzz() {
  const c = ensureAudio();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(140, t);
  o.frequency.linearRampToValueAtTime(90, t + 0.35);
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + 0.42);
}

// ---------------------------------------------------------------- state
const state = {
  mode: "challenge",
  challengeId: 1,
  date: utcDateKey(),
  seed: "tally",
  game: null,
  columns: [],
  revision: 0,
  progress: { levels: [], streak: 0, leaderboard: [] },
  fallRow: -1,
  col: 2,
  fallAcc: 0,
  lastTs: 0,
  lockPause: 0,
  flashes: [],
  popups: [],
  startedAt: 0,
  submitted: false,
  shareCard: null,
  demo: false
};

function configForMode() {
  if (state.mode === "challenge") {
    const ch = getChallenge(state.challengeId);
    return { ch, config: challengeConfig(ch) };
  }
  if (state.mode === "daily") {
    const d = getDaily(state.date);
    return { daily: d, config: dailyConfig(state.date) };
  }
  return { config: endlessConfig(state.seed) };
}

function startMode(mode, opts = {}) {
  state.mode = mode;
  if (opts.challengeId) state.challengeId = opts.challengeId;
  state.demo = false;
  const { config } = configForMode();
  state.game = createGame(config);
  state.columns = [];
  state.col = 2;
  state.fallRow = -1;
  state.fallAcc = 0;
  state.lockPause = 0;
  state.flashes = [];
  state.popups = [];
  state.submitted = false;
  state.shareCard = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  renderPanels();
  updateHud();
}

function fallInterval() {
  const g = state.game;
  if (!g) return 800;
  if (g.mode === "endless") return Math.max(220, 820 - Math.floor(g.placed / 10) * 60);
  if (g.mode === "daily") return 700;
  return Math.max(480, 860 - state.challengeId * 50);
}

// ---------------------------------------------------------------- input
function move(dir) {
  const g = state.game;
  if (!g || g.status !== "playing" || state.lockPause > 0) return;
  const nc = state.col + dir;
  if (nc < 0 || nc >= COLS) return;
  if (state.fallRow >= 0 && g.board[Math.min(ROWS - 1, Math.floor(state.fallRow))][nc]) return;
  state.col = nc;
  keyClick(dir < 0 ? 0.9 : 1.05);
}

function canOccupy(board, col, row) {
  if (row < 0) return true;
  const r = Math.floor(row);
  if (r >= ROWS) return false;
  return !board[r][col];
}

function lockCurrent() {
  const g = state.game;
  const col = state.col;
  const res = playColumn(g, col);
  state.fallRow = -1;
  if (!res.ok) {
    buzz();
    finishRun();
    updateHud();
    return;
  }
  state.columns.push(col);
  keyClick(0.75);
  if (res.waves && res.waves.length) {
    res.waves.forEach((w, i) => {
      state.flashes.push({ cells: w.cells, until: performance.now() + 260 + i * 120, combo: w.combo });
      setTimeout(() => bell(w.combo), i * 140);
      const [r, c] = w.cells[0];
      state.popups.push({ text: (w.combo > 1 ? "×" + w.combo + " " : "") + "+" + w.count * 10 * w.combo, r, c, born: performance.now() + i * 120 });
    });
    state.lockPause = 300 + res.waves.length * 120;
  } else {
    state.lockPause = 90;
  }
  state.col = 2;
  if (g.status !== "playing") finishRun();
  updateHud();
}

function hardDrop() {
  const g = state.game;
  if (!g || g.status !== "playing" || state.lockPause > 0) return;
  lockCurrent();
}

async function finishRun() {
  const g = state.game;
  if (!g || state.submitted || state.demo) return;
  state.submitted = true;
  const banner = $("banner");
  const stars = starsFor(g);
  let title = "TALLY CLOSED";
  if (g.mode === "challenge") title = g.status === "won" ? "BALANCED" : "SHORT OF GOAL";
  if (g.mode === "daily") title = "LEDGER POSTED";
  if (g.status === "lost" && g.mode !== "challenge") title = "REGISTER FULL";
  banner.innerHTML = "<strong>" + title + "</strong><span>SCORE " + g.score + " · CLEARED " + g.tilesCleared +
    (g.goalTiles ? " / " + g.goalTiles : "") + "</span><span>" + "★".repeat(stars) + "☆".repeat(3 - stars) + " · AC to restart</span>";
  banner.hidden = false;
  if (g.status === "lost" && !(g.mode === "challenge" && g.tilesCleared >= g.goalTiles)) buzz();

  const payload = {
    expectedRevision: state.revision,
    mode: g.mode,
    challengeId: state.challengeId,
    date: state.date,
    seed: state.seed,
    columns: state.columns,
    timeMs: Math.round(performance.now() - state.startedAt)
  };
  try {
    const res = await fetch("./api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      const data = await res.json();
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) state.shareCard = data.shareCard;
    }
  } catch {}
  if (g.mode === "daily" && !state.shareCard) {
    state.shareCard = buildDailyShareCard(state.date, { score: g.score, tilesCleared: g.tilesCleared, maxCombo: g.maxCombo, goalTiles: g.goalTiles, streak: state.progress.streak || 0 });
  }
  if (g.mode === "endless") {
    try {
      const best = Math.max(Number(localStorage.getItem("dropsum_best") || 0), g.score);
      localStorage.setItem("dropsum_best", String(best));
    } catch {}
  }
  try {
    if (g.mode === "challenge" && g.status === "won") {
      const local = JSON.parse(localStorage.getItem("dropsum_stars") || "{}");
      local[state.challengeId] = Math.max(local[state.challengeId] || 0, stars);
      localStorage.setItem("dropsum_stars", JSON.stringify(local));
    }
  } catch {}
  renderPanels();
  updateHud();
}

// ---------------------------------------------------------------- rendering
const well = $("well");
const wctx = well.getContext("2d");
const queue = $("queue");
const qctx = queue.getContext("2d");

const SEG = {
  0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc",
  5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg"
};

/** Seven-segment LCD digit. */
function segDigit(ctx, digit, x, y, w, h, color, ghost) {
  if (digit === 1) {
    const t = Math.max(2, w * 0.18);
    ctx.fillStyle = ghost;
    // faint inactive segments keep the LCD cell consistent
    ctx.fillRect(x, y, w, t * 0.7);
    ctx.fillStyle = color;
    const cx = x + w * 0.52;
    ctx.fillRect(cx, y, t, h);
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx - w * 0.28, y + h * 0.16);
    ctx.lineTo(cx - w * 0.28, y + h * 0.16 + t * 0.9);
    ctx.lineTo(cx, y + t * 1.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(cx - w * 0.22, y + h - t, w * 0.62, t);
    return;
  }
  const t = Math.max(2, w * 0.18);
  const on = SEG[digit] || "";
  const horiz = (yy, s) => {
    ctx.fillStyle = on.includes(s) ? color : ghost;
    ctx.beginPath();
    ctx.moveTo(x + t * 0.6, yy);
    ctx.lineTo(x + w - t * 0.6, yy);
    ctx.lineTo(x + w - t * 1.2, yy + t / 2);
    ctx.lineTo(x + w - t * 0.6, yy + t);
    ctx.lineTo(x + t * 0.6, yy + t);
    ctx.lineTo(x + t * 1.2, yy + t / 2);
    ctx.closePath();
    ctx.fill();
  };
  const vert = (xx, yy, len, s) => {
    ctx.fillStyle = on.includes(s) ? color : ghost;
    ctx.beginPath();
    ctx.moveTo(xx, yy + t * 0.6);
    ctx.lineTo(xx + t / 2, yy + t * 1.2);
    ctx.lineTo(xx + t, yy + t * 0.6);
    ctx.lineTo(xx + t, yy + len - t * 0.6);
    ctx.lineTo(xx + t / 2, yy + len - t * 1.2);
    ctx.lineTo(xx, yy + len - t * 0.6);
    ctx.closePath();
    ctx.fill();
  };
  horiz(y, "a");
  horiz(y + h / 2 - t / 2, "g");
  horiz(y + h - t, "d");
  vert(x, y, h / 2, "f");
  vert(x + w - t, y, h / 2, "b");
  vert(x, y + h / 2, h / 2, "e");
  vert(x + w - t, y + h / 2, h / 2, "c");
}

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

function drawTile(ctx, x, y, size, value, opts = {}) {
  const pad = size * 0.07;
  const flash = opts.flash;
  ctx.fillStyle = flash ? ORANGE : opts.active ? "rgba(29,42,20,0.16)" : "rgba(29,42,20,0.07)";
  ctx.fillRect(x + pad, y + pad, size - pad * 2, size - pad * 2);
  ctx.strokeStyle = flash ? "#b34700" : "rgba(29,42,20,0.55)";
  ctx.lineWidth = Math.max(1, size * 0.035);
  ctx.strokeRect(x + pad, y + pad, size - pad * 2, size - pad * 2);
  const dw = size * 0.40;
  const dh = size * 0.62;
  segDigit(ctx, value, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh, flash ? "#fff4e8" : INK, flash ? "rgba(255,244,232,0.18)" : "rgba(29,42,20,0.08)");
}

function drawWell(now) {
  const g = state.game;
  const { w, h } = fitCanvas(well);
  wctx.fillStyle = LCD;
  wctx.fillRect(0, 0, w, h);
  if (!g) return;
  const size = Math.min(w / COLS, h / ROWS);
  const ox = (w - size * COLS) / 2;
  const oy = (h - size * ROWS) / 2;

  // ghost grid
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = ox + c * size, y = oy + r * size;
      wctx.strokeStyle = "rgba(29,42,20,0.10)";
      wctx.lineWidth = 1;
      wctx.strokeRect(x + size * 0.07, y + size * 0.07, size * 0.86, size * 0.86);
    }
  }

  const flashSet = new Map();
  state.flashes = state.flashes.filter((f) => f.until > now - 400);
  for (const f of state.flashes) {
    if (now < f.until) for (const [r, c] of f.cells) flashSet.set(r + "," + c, f);
  }

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = g.board[r][c];
      if (v) drawTile(wctx, ox + c * size, oy + r * size, size, v);
    }
  }
  // flash overlay drawn on top where clears happened (cells already removed): draw ghost flash tiles
  for (const [key, f] of flashSet) {
    const [r, c] = key.split(",").map(Number);
    const blink = Math.floor(now / 70) % 2 === 0;
    drawTile(wctx, ox + c * size, oy + r * size, size, f.cells.find(([rr, cc]) => rr === r && cc === c)?.[2] || 8, { flash: blink });
  }

  // falling tile + landing guide
  if (g.status === "playing" && !state.demo) {
    const lr = landingRow(g.board, state.col);
    if (lr >= 0) {
      wctx.strokeStyle = "rgba(255,106,0,0.55)";
      wctx.setLineDash([size * 0.12, size * 0.1]);
      wctx.lineWidth = Math.max(1.5, size * 0.04);
      wctx.strokeRect(ox + state.col * size + size * 0.1, oy + lr * size + size * 0.1, size * 0.8, size * 0.8);
      wctx.setLineDash([]);
    }
    const fr = Math.max(-1, state.fallRow);
    const y = oy + fr * size;
    wctx.save();
    wctx.beginPath();
    wctx.rect(ox, oy, size * COLS, size * ROWS);
    wctx.clip();
    drawTile(wctx, ox + state.col * size, y, size, g.current, { active: true });
    wctx.restore();
  } else if (g.status === "playing" && state.demo) {
    drawTile(wctx, ox + state.col * size, oy + state.fallRow * size, size, g.current, { active: true });
  }

  // popups
  state.popups = state.popups.filter((p) => now - p.born < 900);
  for (const p of state.popups) {
    if (now < p.born) continue;
    const age = (now - p.born) / 900;
    wctx.globalAlpha = 1 - age;
    wctx.fillStyle = "#7a2e00";
    wctx.font = "700 " + Math.round(size * 0.42) + "px " + "monospace";
    wctx.textAlign = "center";
    wctx.fillText(p.text, ox + p.c * size + size / 2, oy + p.r * size - age * size * 0.8 + size * 0.3);
    wctx.globalAlpha = 1;
  }
}

function drawQueue() {
  const g = state.game;
  const { w, h } = fitCanvas(queue);
  qctx.fillStyle = LCD;
  qctx.fillRect(0, 0, w, h);
  if (!g) return;
  const items = [g.current, ...g.next].slice(0, 4);
  const size = Math.min(h * 0.86, w / 4.4);
  const gap = (w - size * items.length) / (items.length + 1);
  items.forEach((v, i) => {
    const x = gap + i * (size + gap);
    const y = (h - size) / 2;
    drawTile(qctx, x, y, size, v, { active: i === 0 });
    if (i === 0) {
      qctx.strokeStyle = ORANGE;
      qctx.lineWidth = Math.max(2, size * 0.06);
      qctx.strokeRect(x + size * 0.04, y + size * 0.04, size * 0.92, size * 0.92);
    }
  });
}

// ---------------------------------------------------------------- HUD
function updateHud() {
  const g = state.game;
  if (!g) return;
  $("lcd-target").textContent = String(g.target);
  $("lcd-score").textContent = String(g.score);
  $("lcd-combo").textContent = "COMBO ×" + g.maxCombo;
  const left = g.pieceLimit > 0 ? Math.max(0, g.pieceLimit - g.placed) : g.placed;
  $("lcd-left").textContent = g.pieceLimit > 0 ? "LEFT " + left : "TALLY " + g.placed;
  $("stat-score").textContent = String(g.score);
  $("stat-cleared").textContent = String(g.tilesCleared);
  $("stat-combo").textContent = "×" + g.maxCombo;
  $("stat-placed").textContent = String(g.placed);
  const goal = g.goalTiles || 0;
  if (goal) {
    $("goal-label").textContent = "GOAL";
    $("goal-text").textContent = g.tilesCleared + " / " + goal;
    $("goal-fill").style.width = Math.min(100, (g.tilesCleared / goal) * 100) + "%";
  } else {
    $("goal-label").textContent = "TALLY";
    $("goal-text").textContent = g.tilesCleared + " cleared";
    $("goal-fill").style.width = Math.min(100, g.tilesCleared * 2) + "%";
  }
  $("pairs").textContent = complementPairs(g.target).map(([a, b]) => a + "+" + b).join(" · ");
  if (g.mode === "challenge") {
    const ch = getChallenge(state.challengeId);
    $("mode-kicker").textContent = "CHALLENGE 0" + ch.id + " · TARGET " + ch.target;
    $("mode-title").textContent = ch.name;
    $("mode-brief").textContent = ch.brief + " Clear " + ch.goalTiles + " keys within " + ch.pieceLimit + " drops.";
    $("lcd-mode").textContent = "CH 0" + ch.id;
  } else if (g.mode === "daily") {
    $("mode-kicker").textContent = "DAILY LEDGER · " + state.date;
    $("mode-title").textContent = "Daily Ledger";
    $("mode-brief").textContent = "Same UTC seed for everyone. " + g.pieceLimit + " keys, goal " + g.goalTiles + " cleared.";
    $("lcd-mode").textContent = "DAILY";
  } else {
    $("mode-kicker").textContent = "ENDLESS TALLY";
    $("mode-title").textContent = "Endless Tally";
    $("mode-brief").textContent = "Target rotates every 15 keys. Survive until the register fills.";
    $("lcd-mode").textContent = "ENDLESS";
  }
}

function localStars() {
  try { return JSON.parse(localStorage.getItem("dropsum_stars") || "{}"); } catch { return {}; }
}

function renderPanels() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const list = $("challenge-list");
  const dailyPanel = $("daily-panel");
  const endlessPanel = $("endless-panel");
  list.hidden = state.mode !== "challenge";
  dailyPanel.hidden = state.mode !== "daily";
  endlessPanel.hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "challenge" ? "TARGET CHALLENGES" : state.mode === "daily" ? "DAILY LEDGER" : "ENDLESS TALLY";
  if (state.mode === "challenge") {
    const stars = localStars();
    list.innerHTML = "";
    for (const ch of listChallenges()) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = ch.id === state.challengeId ? "active" : "";
      const s = stars[ch.id] || 0;
      b.innerHTML = '<span class="num">0' + ch.id + '</span><span class="nm">' + ch.name + '</span><span class="tg">Σ' + ch.target + '</span><span class="stars">' + "★".repeat(s) + "</span>";
      b.addEventListener("click", () => { keyClick(); startMode("challenge", { challengeId: ch.id }); });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    const d = getDaily(state.date);
    $("daily-date").textContent = state.date;
    $("daily-target").textContent = "TARGET " + d.target + " · GOAL " + d.goalTiles;
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
    $("share-card").textContent = state.shareCard || "Finish today's 30-tile ledger to mint a share card.";
  }
  if (state.mode === "endless") {
    let best = 0;
    try { best = Number(localStorage.getItem("dropsum_best") || 0); } catch {}
    const lb = (state.progress.leaderboard || [])[0];
    if (lb) best = Math.max(best, lb.score || 0);
    $("endless-best").textContent = "BEST " + best;
  }
}

// ---------------------------------------------------------------- loop
function step(now) {
  const dt = Math.min(50, now - (state.lastTs || now));
  state.lastTs = now;
  const g = state.game;
  if (g && g.status === "playing" && !state.demo) {
    if (state.lockPause > 0) {
      state.lockPause -= dt;
    } else {
      state.fallAcc += dt;
      const iv = fallInterval();
      while (state.fallAcc >= iv) {
        state.fallAcc -= iv;
        const nr = state.fallRow + 1;
        if (nr >= ROWS || g.board[nr][state.col]) {
          if (state.fallRow < 0 && (nr >= ROWS || g.board[0][state.col])) {
            // cannot enter
          }
          lockCurrent();
          break;
        }
        state.fallRow = nr;
      }
    }
  }
  drawWell(now);
  drawQueue();
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------- wiring
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { keyClick(); startMode(b.dataset.mode); }));
$("btn-left").addEventListener("click", () => move(-1));
$("btn-right").addEventListener("click", () => move(1));
$("btn-drop").addEventListener("click", () => hardDrop());
$("btn-down").addEventListener("click", () => {
  const g = state.game;
  if (!g || g.status !== "playing" || state.lockPause > 0) return;
  const nr = state.fallRow + 1;
  if (nr >= ROWS || g.board[nr][state.col]) lockCurrent();
  else { state.fallRow = nr; keyClick(0.8); }
});
$("btn-restart").addEventListener("click", () => { keyClick(); startMode(state.mode); });
$("btn-mute").addEventListener("click", () => {
  audio.setMuted(!audio.isMuted());
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(audio.isMuted()));
  if (!audio.isMuted()) keyClick();
});
$("btn-share").addEventListener("click", async () => {
  keyClick();
  const g = state.game;
  const card = state.shareCard || buildDailyShareCard(state.date, { score: g.score, tilesCleared: g.tilesCleared, maxCombo: g.maxCombo, goalTiles: g.goalTiles, streak: state.progress.streak || 0 });
  state.shareCard = card;
  $("share-card").textContent = card;
  try { await navigator.clipboard.writeText(card); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); move(1); }
  else if (e.key === "ArrowDown") { e.preventDefault(); $("btn-down").click(); }
  else if (e.key === " " || e.key === "Enter" || e.key === "=") { e.preventDefault(); hardDrop(); }
  else if (e.key === "m" || e.key === "M") { $("btn-mute").click(); }
  else if (e.key === "r" || e.key === "R") { startMode(state.mode); }
});

// swipe on the LCD
let touchStart = null;
well.addEventListener("pointerdown", (e) => { touchStart = { x: e.clientX, y: e.clientY, t: performance.now() }; });
well.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x;
  const dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
    // tap a column to steer there, tap again to drop
    const rect = well.getBoundingClientRect();
    const size = Math.min(rect.width / COLS, rect.height / ROWS);
    const ox = (rect.width - size * COLS) / 2;
    const c = Math.floor((e.clientX - rect.left - ox) / size);
    if (c >= 0 && c < COLS) {
      if (c === state.col) hardDrop();
      else { const dir = Math.sign(c - state.col); while (state.col !== c) { const before = state.col; move(dir); if (state.col === before) break; } }
    }
    return;
  }
  if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 1 : -1);
  else if (dy > 0) hardDrop();
});

async function loadProgress() {
  try {
    const res = await fetch("./api/state?date=" + state.date);
    if (!res.ok) return;
    const data = await res.json();
    state.revision = data.revision || 0;
    state.progress = data;
  } catch {}
}

function stageDemo() {
  // Mid-run tableau for captures: settled keys, a falling key, and a fresh clear flash.
  startMode("challenge", { challengeId: 2 });
  const g = state.game;
  const R = ROWS;
  const layout = [
    [R - 1, 0, 4], [R - 1, 1, 7], [R - 1, 2, 3], [R - 1, 3, 8], [R - 1, 4, 2], [R - 1, 5, 9],
    [R - 2, 0, 6], [R - 2, 1, 5], [R - 2, 2, 9], [R - 2, 3, 1], [R - 2, 4, 8],
    [R - 3, 1, 2], [R - 3, 2, 4],
    [R - 4, 2, 8]
  ];
  for (const [r, c, v] of layout) g.board[r][c] = v;
  g.current = 6;
  g.next = [3, 9, 4];
  g.score = 460;
  g.tilesCleared = 8;
  g.maxCombo = 2;
  g.placed = 11;
  state.col = 3;
  state.fallRow = 2;
  state.demo = true;
  // Vertical run 2 + 8 = target 10, caught mid-flash.
  state.flashes = [{ cells: [[R - 1, 4, 2], [R - 2, 4, 8]], until: performance.now() + 60000, combo: 2 }];
  updateHud();
}

window.__FORGE_SMOKE__ = async () => {
  const ch = getChallenge(1);
  const d = getDaily(utcDateKey());
  return { ok: !!state.game && ch.goalTiles >= 1 && d.pieceLimit === 30, mode: state.mode, status: state.game && state.game.status, cols: COLS, rows: ROWS, assist: ASSIST_WINDOW, targets: TARGETS.length };
};
window.__DROPSUM__ = { state, startMode, stageDemo, hardDrop, move };

await loadProgress();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
const params = new URLSearchParams(location.search);
startMode("challenge", { challengeId: 1 });
if (params.get("demo") === "1") stageDemo();
requestAnimationFrame(step);
