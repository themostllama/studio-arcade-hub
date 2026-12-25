import {
  COLS, ROWS, FAMILY, DISCLAIMER,
  createGame, movePiece, rotatePiece, stepFall, softDrop, hardDrop, holdPiece, ghostY,
  shapeOf, startChallengeGame, startDailyGame, startEndlessGame, fallIntervalMs,
  getChallenge, getDailyVault, CHALLENGE_SPECS, utcDateKey, buildDailyShareCard
} from "./shared/vault.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "vaultstack_muted", masterGain: 0.55 });

const state = {
  mode: "challenge",
  challengeId: 1,
  date: utcDateKey(),
  game: null,
  revision: 0,
  lastTs: 0,
  fallAcc: 0,
  submitted: false,
  demo: false,
  flashRows: [],
  flashUntil: 0,
  startedAt: 0,
  stars: {}
};

let actx = null;
let master = null;

function ensureAudio() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) {
    actx = new AC();
    master = actx.createGain();
    master.gain.value = 0.42;
    master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}

function clink() {
  const c = ensureAudio();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const o2 = c.createOscillator();
  const g = c.createGain();
  o.type = "triangle";
  o2.type = "square";
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.16);
  o2.frequency.setValueAtTime(740, t);
  o2.frequency.exponentialRampToValueAtTime(420, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  o.connect(g); o2.connect(g); g.connect(master);
  o.start(t); o2.start(t); o.stop(t + 0.2); o2.stop(t + 0.12);
}

function vaultChord(mult) {
  const c = ensureAudio();
  if (!c) return;
  const notes = [146.83, 185.0, 220.0, 293.66];
  notes.forEach((freq, i) => {
    const t = c.currentTime + i * 0.045;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = i % 2 ? "triangle" : "sine";
    o.frequency.setValueAtTime(freq * (1 + Math.min(3, mult) * 0.02), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.6);
  });
}

function syncMute() {
  const muted = audio.isMuted();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
}

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

function familyColor(type) {
  const fam = FAMILY[type] || "brass";
  if (fam === "gold") return { fill: "#eab308", edge: "#f6d56a", deep: "#8a6408", ink: "#3a2a04" };
  if (fam === "keystone") return { fill: "#9aa6b2", edge: "#d5dde4", deep: "#5c6772", ink: "#142018" };
  return { fill: "#c4a46a", edge: "#e4d0a4", deep: "#7a6234", ink: "#2c220e" };
}

function serialFor(type, x, y) {
  const n = (type.charCodeAt(0) * 17 + x * 13 + y * 7) % 900 + 100;
  return String(n);
}

function drawBar(ctx, px, py, size, type, alpha = 1) {
  const col = familyColor(type);
  ctx.save();
  ctx.globalAlpha = alpha;
  const pad = Math.max(1, size * 0.06);
  const x = px + pad;
  const y = py + pad;
  const w = size - pad * 2;
  const h = size - pad * 2;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, col.edge);
  g.addColorStop(0.45, col.fill);
  g.addColorStop(1, col.deep);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = col.ink;
  ctx.font = "600 " + Math.max(6, Math.floor(size * 0.22)) + "px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = FAMILY[type] === "gold" ? "LL" : serialFor(type, Math.round(px / size), Math.round(py / size));
  if (size >= 16) ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
  if (FAMILY[type] === "keystone" && size >= 14) {
    ctx.fillStyle = "#22e58a";
    ctx.fillRect(x + 2, y + 2, Math.max(2, size * 0.12), Math.max(2, size * 0.12));
  }
  ctx.restore();
}

function drawWell() {
  const canvas = $("well");
  const ctx = canvas.getContext("2d");
  const g = state.game;
  const cssW = Math.max(1, Math.floor(canvas.clientWidth));
  const cssH = Math.max(1, Math.floor(canvas.clientHeight));
  if (canvas.width !== cssW || canvas.height !== cssH) {
    canvas.width = cssW;
    canvas.height = cssH;
  }
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0c0e11";
  ctx.fillRect(0, 0, W, H);

  const size = Math.floor(Math.min((W - 16) / COLS, (H - 16) / ROWS));
  const ox = Math.floor((W - size * COLS) / 2);
  const oy = Math.floor((H - size * ROWS) / 2);

  // Brushed vault-door wings fill the bezel beside the 10-wide well.
  const wingW = Math.max(0, ox - 10);
  if (wingW > 36) {
    for (const side of [0, 1]) {
      const x0 = side === 0 ? 6 : ox + size * COLS + 8;
      const w = wingW - 4;
      const grad = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      grad.addColorStop(0, "#1a1f24");
      grad.addColorStop(0.5, "#262d34");
      grad.addColorStop(1, "#14181c");
      ctx.fillStyle = grad;
      ctx.fillRect(x0, oy, w, size * ROWS);
      ctx.strokeStyle = "#4b5560";
      ctx.strokeRect(x0 + 0.5, oy + 0.5, w - 1, size * ROWS - 1);
      ctx.strokeStyle = "rgba(234,179,8,0.35)";
      ctx.beginPath();
      ctx.moveTo(x0 + 8, oy + 10);
      ctx.lineTo(x0 + w - 8, oy + 10);
      ctx.stroke();
      ctx.fillStyle = "#9aa6b2";
      ctx.font = "600 " + Math.max(9, Math.floor(w * 0.09)) + "px ui-monospace, monospace";
      ctx.textAlign = "center";
      const cx = x0 + w / 2;
      if (side === 0) {
        ctx.fillText("DOOR", cx, oy + 32);
        ctx.fillStyle = "#eab308";
        ctx.fillText("AU 999", cx, oy + 50);
        ctx.fillStyle = "#6d7884";
        ctx.fillText("SN 004", cx, oy + size * ROWS - 28);
        ctx.fillText("LLAMA", cx, oy + size * ROWS - 14);
      } else {
        ctx.fillText("SEAL", cx, oy + 32);
        ctx.fillStyle = "#22e58a";
        ctx.fillText("ARMED", cx, oy + 50);
        ctx.fillStyle = "#6d7884";
        ctx.fillText("LEDGER", cx, oy + size * ROWS - 28);
        ctx.fillText("10×16", cx, oy + size * ROWS - 14);
      }
      for (let i = 0; i < 6; i++) {
        const by = oy + 78 + i * ((size * ROWS - 130) / 6);
        ctx.fillStyle = "#0e1114";
        ctx.fillRect(x0 + 10, by, w - 20, 8);
        ctx.fillStyle = i % 2 ? "#c4a46a" : "#eab308";
        ctx.fillRect(x0 + 12, by + 2, Math.max(8, (w - 24) * 0.62), 4);
      }
      ctx.beginPath();
      ctx.arc(cx, oy + size * ROWS * 0.52, Math.min(18, w * 0.18), 0, Math.PI * 2);
      ctx.strokeStyle = side === 0 ? "#eab308" : "#22e58a";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "#2a3138";
  ctx.lineWidth = 1;
  for (let c = 0; c <= COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(ox + c * size + 0.5, oy);
    ctx.lineTo(ox + c * size + 0.5, oy + ROWS * size);
    ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + r * size + 0.5);
    ctx.lineTo(ox + COLS * size, oy + r * size + 0.5);
    ctx.stroke();
  }

  if (!g) return;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = g.board[r][c];
      if (cell) drawBar(ctx, ox + c * size, oy + r * size, size, cell);
    }
    ctx.fillStyle = "#22e58a";
    ctx.globalAlpha = 0.85;
    ctx.fillRect(ox - 5, oy + r * size + size * 0.35, 3, size * 0.3);
    ctx.globalAlpha = 1;
  }

  if (performance.now() < state.flashUntil) {
    ctx.fillStyle = "rgba(34,229,138,0.28)";
    for (const r of state.flashRows) ctx.fillRect(ox, oy + r * size, COLS * size, size);
  }

  if (g.piece) {
    const gy = ghostY(g);
    const shape = shapeOf(g.piece.type, g.piece.rot);
    ctx.strokeStyle = "rgba(234,179,8,0.55)";
    ctx.lineWidth = 1.5;
    for (const [x, y] of shape) {
      const yy = gy + y;
      if (yy < 0) continue;
      ctx.strokeRect(ox + (g.piece.x + x) * size + 3, oy + yy * size + 3, size - 6, size - 6);
    }
    for (const [x, y] of shape) {
      const yy = g.piece.y + y;
      if (yy < 0) continue;
      drawBar(ctx, ox + (g.piece.x + x) * size, oy + yy * size, size, g.piece.type);
    }
  }
}

function drawMini(canvas, types) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0c0e11";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const list = types.filter(Boolean);
  list.forEach((type, i) => {
    const shape = shapeOf(type, 0);
    const size = 16;
    const maxY = Math.max(...shape.map((p) => p[1]));
    const ox = 16;
    const oy = 10 + i * 52;
    for (const [x, y] of shape) drawBar(ctx, ox + x * size, oy + y * size, size, type);
    ctx.fillStyle = "#9aa6b2";
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillText(type, canvas.width - 28, oy + 12);
    void maxY;
  });
}

function drawHold() {
  const canvas = $("hold");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0c0e11";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const type = state.game && state.game.hold;
  if (!type) return;
  const shape = shapeOf(type, 0);
  const size = 16;
  for (const [x, y] of shape) drawBar(ctx, 16 + x * size, 12 + y * size, size, type);
}

function setBanner(text) {
  const b = $("banner");
  if (!text) { b.hidden = true; b.textContent = ""; return; }
  b.hidden = false;
  b.textContent = text;
}

function updateHud() {
  const g = state.game;
  if (!g) return;
  $("stat-score").textContent = String(g.score);
  $("stat-shelves").textContent = String(g.shelves);
  $("stat-mult").textContent = String(g.multiplier);
  $("stat-pieces").textContent = String(g.piecesPlaced);
  $("shelf-readout").textContent = "SHELVES " + g.shelves;
  $("mult-readout").textContent = "×" + g.multiplier + " VAULT";
  const goal = g.goal || 0;
  if (goal > 0) {
    $("goal-label").textContent = "SEAL GOAL";
    $("goal-text").textContent = g.shelves + " / " + goal;
    $("goal-fill").style.width = Math.min(100, (g.shelves / goal) * 100) + "%";
  } else {
    $("goal-label").textContent = "RESERVE";
    $("goal-text").textContent = g.shelves + " SHELVES";
    $("goal-fill").style.width = Math.min(100, (g.shelves % 10) * 10) + "%";
  }
  drawMini($("queue"), g.queue.slice(0, 4));
  drawHold();
  if (g.over) {
    if (g.mode === "endless") setBanner("VAULT TOPPED OUT\n$LLAMA " + g.score);
    else if (g.shelves >= g.goal) setBanner("SHELVES SEALED\n$LLAMA " + g.score + "\n" + DISCLAIMER);
    else setBanner("BUDGET CLOSED\n" + g.shelves + " / " + g.goal + " SHELVES");
  }
}

function renderChallenges() {
  const list = $("challenge-list");
  list.innerHTML = "";
  for (const spec of CHALLENGE_SPECS) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.id = String(spec.id);
    if (state.mode === "challenge" && state.challengeId === spec.id) btn.classList.add("active");
    const stars = state.stars["vault:" + spec.id] || 0;
    btn.innerHTML = "<span>" + String(spec.id).padStart(2, "0") + "</span><span class=\"nm\">" + spec.name + "</span><span class=\"st\">" + "◆".repeat(stars) + "</span>";
    btn.addEventListener("click", () => {
      state.challengeId = spec.id;
      startMode("challenge");
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function startMode(mode) {
  state.mode = mode;
  state.submitted = false;
  state.demo = false;
  state.startedAt = performance.now();
  state.fallAcc = 0;
  setBanner("");
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("challenge-list").hidden = mode !== "challenge";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "challenge") {
    const ch = getChallenge(state.challengeId);
    state.game = startChallengeGame(state.challengeId);
    $("left-label").textContent = "PACKING CHALLENGES";
    $("mode-kicker").textContent = "VAULT " + String(ch.id).padStart(2, "0");
    $("mode-title").textContent = ch.name;
    $("mode-brief").textContent = ch.brief + " Goal: seal " + ch.goal + " shelf" + (ch.goal === 1 ? "" : "s") + " within " + ch.pieces + " bars.";
  } else if (mode === "daily") {
    const d = getDailyVault(state.date);
    state.game = startDailyGame(state.date);
    $("left-label").textContent = "DAILY VAULT";
    $("mode-kicker").textContent = "UTC " + d.date;
    $("mode-title").textContent = "Daily Vault";
    $("mode-brief").textContent = "Seeded 7-bag. Seal " + d.goal + " shelves across " + d.pieces + " bars.";
    $("daily-date").textContent = d.date;
    $("daily-target").textContent = "GOAL " + d.goal + " SHELVES · " + d.pieces + " BARS";
    $("daily-seed").textContent = "SEED " + d.seed;
    $("share-card").textContent = buildDailyShareCard(d.date, { score: 0, shelves: 0, multiplier: 1, goal: d.goal });
  } else {
    state.game = startEndlessGame("reserve-" + state.date);
    $("left-label").textContent = "ENDLESS RESERVE";
    $("mode-kicker").textContent = "RESERVE";
    $("mode-title").textContent = "Endless Reserve";
    $("mode-brief").textContent = "Seeded 7-bag bullion. Seal shelves and chain Vault Multipliers.";
  }
  renderChallenges();
  updateHud();
  drawWell();
}

function afterLock(result) {
  if (!result || !result.locked) return;
  if (result.cleared > 0) {
    vaultChord(state.game.multiplier);
    state.flashRows = result.rows || [];
    state.flashUntil = performance.now() + 280;
  } else {
    clink();
  }
  if (state.game.over) submitRun();
  updateHud();
}

async function submitRun() {
  if (state.submitted || state.demo || !state.game) return;
  state.submitted = true;
  const g = state.game;
  const body = {
    expectedRevision: state.revision,
    mode: g.mode,
    challengeId: state.challengeId,
    date: state.date,
    score: g.score,
    shelves: g.shelves,
    multiplier: g.maxCombo || 1,
    timeMs: Math.round(performance.now() - state.startedAt)
  };
  const res = await api("./api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (res.ok && res.data) {
    if (Number.isInteger(res.data.revision)) state.revision = res.data.revision;
    if (res.data.shareCard) $("share-card").textContent = res.data.shareCard;
    if (res.data.state && Array.isArray(res.data.state.levels)) {
      for (const lv of res.data.state.levels) state.stars[lv.levelId] = lv.stars || 0;
      renderChallenges();
    }
  } else if (g.mode === "daily") {
    $("share-card").textContent = buildDailyShareCard(state.date, {
      score: g.score, shelves: g.shelves, multiplier: g.maxCombo || 1, goal: g.goal
    });
  }
}

function act(fn) {
  if (!state.game || state.game.over) return;
  audio.unlock?.();
  const result = fn(state.game);
  if (result && result.locked) afterLock(result);
  else updateHud();
  drawWell();
}

function stageDemo() {
  state.demo = true;
  state.mode = "challenge";
  state.challengeId = 5;
  const ch = getChallenge(5);
  const game = startChallengeGame(5);
  // Stage a readable mid-pack: keep the well, drop a couple of parked bars visually by locking demo pieces if safe.
  state.game = game;
  state.submitted = true;
  $("challenge-list").hidden = false;
  $("daily-panel").hidden = true;
  $("endless-panel").hidden = true;
  $("left-label").textContent = "PACKING CHALLENGES";
  $("mode-kicker").textContent = "VAULT 05";
  $("mode-title").textContent = ch.name;
  $("mode-brief").textContent = ch.brief;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === "challenge"));
  renderChallenges();
  updateHud();
  drawWell();
}

function loop(ts) {
  if (!state.lastTs) state.lastTs = ts;
  const dt = ts - state.lastTs;
  state.lastTs = ts;
  const g = state.game;
  if (g && !g.over && !state.demo) {
    state.fallAcc += dt;
    const interval = fallIntervalMs(g);
    if (state.fallAcc >= interval) {
      state.fallAcc = 0;
      const result = stepFall(g);
      if (result.locked) afterLock(result);
      else updateHud();
    }
  }
  drawWell();
  requestAnimationFrame(loop);
}

function bind() {
  document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => startMode(b.dataset.mode)));
  $("btn-left").addEventListener("click", () => act((g) => movePiece(g, -1, 0)));
  $("btn-right").addEventListener("click", () => act((g) => movePiece(g, 1, 0)));
  $("btn-rot").addEventListener("click", () => act((g) => rotatePiece(g, 1)));
  $("btn-soft").addEventListener("click", () => act((g) => softDrop(g)));
  $("btn-drop").addEventListener("click", () => act((g) => hardDrop(g)));
  $("btn-hold").addEventListener("click", () => act((g) => holdPiece(g)));
  $("btn-restart").addEventListener("click", () => startMode(state.mode));
  $("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
  $("btn-share").addEventListener("click", async () => {
    const text = $("share-card").textContent;
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard may be blocked */ }
  });
  window.addEventListener("keydown", (e) => {
    if (e.repeat && (e.key === " " || e.key === "ArrowUp")) return;
    const map = {
      ArrowLeft: () => act((g) => movePiece(g, -1, 0)),
      ArrowRight: () => act((g) => movePiece(g, 1, 0)),
      ArrowUp: () => act((g) => rotatePiece(g, 1)),
      ArrowDown: () => act((g) => softDrop(g)),
      " ": () => act((g) => hardDrop(g)),
      c: () => act((g) => holdPiece(g)),
      C: () => act((g) => holdPiece(g)),
      z: () => act((g) => rotatePiece(g, -1)),
      Z: () => act((g) => rotatePiece(g, -1))
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
    }
  });
}

window.__VAULTSTACK__ = { stageDemo, state };
window.__FORGE_SMOKE__ = () => {
  try {
    stageDemo();
    const g = state.game;
    return {
      ok: Boolean(g && g.board && g.board.length === ROWS && document.getElementById("well")),
      shelves: g ? g.shelves : -1,
      disclaimer: DISCLAIMER
    };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
};

async function boot() {
  syncMute();
  bind();
  const bootRes = await api("./api/state");
  if (bootRes.ok && bootRes.data) {
    if (Number.isInteger(bootRes.data.revision)) state.revision = bootRes.data.revision;
    if (Array.isArray(bootRes.data.levels)) {
      for (const lv of bootRes.data.levels) state.stars[lv.levelId] = lv.stars || 0;
    }
  }
  startMode("challenge");
  requestAnimationFrame(loop);
}

boot();
