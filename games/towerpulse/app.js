import { createAudioEngine } from "./vendor/audio.mjs";
import {
  W, H, DT, TURRETS, GATE_COST, ENEMIES, SECTORS,
  createGame, applyAction, stepGame, scoreGame, tracePath, enemyPos, isBlockedCell,
  getCampaignLevel, getDailyLevel, getEndlessLevel, endlessWave, utcDateKey, buildShareCard
} from "./shared/tower.mjs";

const audio = createAudioEngine({ storageKey: "towerpulse_muted", masterGain: 0.5 });
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);

const LOCAL_KEY = "towerpulse_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state.local)); } catch {}
}

const state = {
  mode: "campaign",
  sector: 1,
  date: utcDateKey(),
  seed: "swarm",
  level: null,
  game: null,
  tool: "rail",
  speed: 1,
  acc: 0,
  last: 0,
  hover: null,
  revision: 0,
  particles: [],
  floats: [],
  rerouteFlash: 0,
  submitted: false,
  shareText: "",
  local: Object.assign({ stars: {}, bestEndless: 0, daily: {} }, loadLocal()),
  serverProgress: null,
  time: 0
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { res, data };
  } catch {
    return { res: null, data: {} };
  }
}

function levelForMode() {
  if (state.mode === "daily") return getDailyLevel(state.date);
  if (state.mode === "endless") return getEndlessLevel(state.seed);
  return getCampaignLevel(state.sector);
}

function loadLevel() {
  state.level = levelForMode();
  state.game = createGame(state.level);
  state.particles = [];
  state.floats = [];
  state.submitted = false;
  state.acc = 0;
  hideBanner();
  const mob = window.innerWidth <= 820;
  setStatus(state.mode === "campaign"
    ? state.level.name + (mob ? " — build, launch, tap gates to reroute." : " — place turrets and Maze Gates, then launch the wave.")
    : state.mode === "daily" ? "Daily Wave " + state.date + " — same blueprint for everyone today (UTC)."
    : "Endless Swarm — waves escalate until the core falls.");
  renderSide();
  updateHud();
}

function setStatus(msg) { $("status").textContent = msg; }

function starsFor(sector) {
  const local = state.local.stars["campaign:" + sector] || 0;
  const srv = state.serverProgress && Array.isArray(state.serverProgress.levels)
    ? (state.serverProgress.levels.find((l) => l.levelId === "campaign:" + sector || l.level_id === "campaign:" + sector) || {})
    : {};
  return Math.max(local, srv.stars || 0);
}

function renderSide() {
  const list = $("sector-list");
  list.innerHTML = "";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "campaign" ? "SECTORS" : state.mode === "daily" ? "DAILY WAVE" : "ENDLESS SWARM";
  list.hidden = state.mode !== "campaign";
  if (state.mode === "campaign") {
    for (const s of SECTORS) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const st = starsFor(s.sector);
      const unlocked = s.sector === 1 || starsFor(s.sector - 1) > 0;
      b.className = (s.sector === state.sector ? "active " : "") + (unlocked ? "" : "locked");
      b.innerHTML = '<span class="sec-no">' + String(s.sector).padStart(2, "0") + '</span><span class="sec-name">' + s.name + '</span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
      b.addEventListener("click", () => {
        if (!unlocked) { setStatus("Clear sector " + String(s.sector - 1).padStart(2, "0") + " to unlock " + s.name + "."); return; }
        state.sector = s.sector;
        loadLevel();
      });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = "UTC " + state.date;
    const d = state.local.daily[state.date];
    $("share-card").textContent = d && d.share ? d.share : "Hold today's wave to mint a pulse card.";
  }
  if (state.mode === "endless") {
    $("endless-best").textContent = "BEST WAVE " + (state.local.bestEndless || 0);
  }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function routeLength() {
  const g = state.game;
  return state.level.spawns.reduce((s, sp) => s + Math.max(0, g.dist[sp]), 0);
}

function updateHud() {
  const g = state.game;
  const total = state.level.endless ? "∞" : state.level.waves.length;
  $("hud-sector-k").textContent = state.mode === "campaign" ? "SECTOR" : "MODE";
  $("hud-sector").textContent = state.mode === "campaign" ? String(state.sector).padStart(2, "0") : state.mode === "daily" ? "DAILY" : "SWARM";
  $("hud-wave").textContent = Math.min(g.waveIndex + (g.phase === "won" ? 0 : 1), state.level.endless ? 999 : state.level.waves.length) + "/" + total;
  $("hud-credits").textContent = g.credits;
  $("hud-core").textContent = g.coreHp;
  $("hud-route").textContent = routeLength();
  $("hud-score").textContent = scoreGame(g).score;
  const start = $("btn-start");
  start.disabled = g.phase !== "build";
  start.textContent = g.phase === "wave" ? "WAVE INBOUND" : g.phase === "build" ? "LAUNCH WAVE " + (g.waveIndex + 1) : "RUN OVER";
  renderPreview();
}

function renderPreview() {
  const g = state.game;
  const box = $("preview");
  let wave = null;
  if (state.level.endless) wave = endlessWave(state.level, g.phase === "wave" ? g.waveIndex + 1 : g.waveIndex);
  else wave = state.level.waves[g.phase === "wave" ? g.waveIndex + 1 : g.waveIndex];
  if (!wave) { box.innerHTML = '<span class="chip">FINAL WAVE</span>'; return; }
  const counts = {};
  for (const s of wave.spawns) counts[s.type] = (counts[s.type] || 0) + 1;
  box.innerHTML = Object.entries(counts).map(([k, v]) => '<span class="chip">' + v + " " + k.toUpperCase() + "</span>").join("");
}

// ---------- actions ----------
const recorded = [];
function record(a) { recorded.push({ tick: state.game.tick, ...a }); }

function act(a) {
  const g = state.game;
  const before = routeLength();
  const r = applyAction(g, a);
  if (!r.ok) {
    setStatus(r.reason.charAt(0).toUpperCase() + r.reason.slice(1) + ".");
    audio.play("alarm-buzz", { step: 1 });
    return false;
  }
  recorded.push({ tick: g.tick, ...a });
  const after = routeLength();
  if (a.type === "toggle" || a.type === "place" || a.type === "sell") {
    if (after !== before) {
      state.rerouteFlash = 0.6;
      setStatus("Route reshaped: " + before + " → " + after + " steps to core.");
    } else if (a.type === "toggle") {
      setStatus("Gate flipped.");
    }
  }
  if (a.type === "place") audio.play("hardware-click", { step: 2 });
  if (a.type === "toggle") audio.play("drop-d-pluck", { step: after > before ? 4 : 1 });
  if (a.type === "start") { recorded.length = recorded.length; audio.play("alarm-buzz", { step: 0 }); setStatus("Wave " + (g.waveIndex + 1) + " inbound. Flip gates to reroute the swarm."); }
  updateHud();
  return true;
}

function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const py = (ev.clientY - rect.top) * (canvas.height / rect.height);
  const L = layout();
  const x = Math.floor((px - L.ox) / L.cell);
  const y = Math.floor((py - L.oy) / L.cell);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return { x, y };
}

canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  audio.unlock && audio.unlock();
  const c = cellFromEvent(ev);
  if (!c) return;
  const g = state.game;
  if (g.phase === "won" || g.phase === "lost") return;
  const cell = g.cells[c.y * W + c.x];
  if (state.tool === "sell") { if (cell) act({ type: "sell", ...c }); return; }
  if (cell && cell.kind === "gate") { act({ type: "toggle", ...c }); return; }
  if (cell) { setStatus("Occupied. Use SELL to reclaim 60% credits."); return; }
  if (state.tool === "gate") act({ type: "place", kind: "gate", ...c });
  else act({ type: "place", kind: state.tool, ...c });
});
canvas.addEventListener("pointermove", (ev) => { state.hover = cellFromEvent(ev); });
canvas.addEventListener("pointerleave", () => { state.hover = null; });

document.querySelectorAll(".arm").forEach((b) => b.addEventListener("click", () => selectTool(b.dataset.tool)));
function selectTool(tool) {
  state.tool = tool;
  document.querySelectorAll(".arm").forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
  $("tool-desc").textContent = tool === "gate" ? "Maze Gate (" + GATE_COST + " cr). Place closed; tap any gate to flip it open or closed, even mid-wave."
    : tool === "sell" ? "Sell a turret or gate for 60% of its cost."
    : TURRETS[tool].desc + " (" + TURRETS[tool].cost + " cr)";
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { state.mode = b.dataset.mode; loadLevel(); }));
$("btn-start").addEventListener("click", () => act({ type: "start" }));
$("btn-speed").addEventListener("click", () => { state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 3 : 1; $("btn-speed").textContent = "SPEED " + state.speed + "×"; });
$("btn-restart").addEventListener("click", () => loadLevel());
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("share-card").textContent); setStatus("Share card copied."); } catch { setStatus("Copy unavailable — select the card text."); }
});
window.addEventListener("keydown", (ev) => {
  if (ev.key === "1") selectTool("rail");
  if (ev.key === "2") selectTool("pulse");
  if (ev.key === "3") selectTool("cryo");
  if (ev.key === "4" || ev.key.toLowerCase() === "g") selectTool("gate");
  if (ev.key === "5") selectTool("sell");
  if (ev.code === "Space") { ev.preventDefault(); if (state.game.phase === "build") act({ type: "start" }); }
  if (ev.key.toLowerCase() === "f") $("btn-speed").click();
  if (ev.key.toLowerCase() === "r") loadLevel();
});

// ---------- rendering ----------
function layout() {
  const mobile = canvas.width < 500 && canvas.height > canvas.width * 1.2;
  const pad = 18;
  const cell = Math.floor(Math.min((canvas.width - pad * 2) / W, (canvas.height - pad * 2) / H));
  const ox = Math.floor((canvas.width - cell * W) / 2);
  const oy = Math.floor((canvas.height - cell * H) / 2);
  return { cell, ox, oy, mobile };
}

function resizeCanvas() {
  const mobile = window.innerWidth <= 820;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let cssW, cssH;
  if (mobile) {
    cssW = Math.min(window.innerWidth - 18, 420);
    const avail = window.innerHeight - 330;
    cssH = Math.max(300, Math.min(cssW * (H / W) * 1.0, Math.max(avail, 330)));
    cssH = cssW * ((H + 0.6) / (W + 0.6));
  } else {
    cssH = Math.min(600, window.innerHeight - 170);
    cssW = cssH * ((W + 0.7) / (H + 0.7));
  }
  if (mobile) {
    const app = document.getElementById("app");
    const others = [...app.querySelectorAll(".tp-head, .hud, .status, .plate-left, .plate-right")].reduce((s, el) => s + el.getBoundingClientRect().height, 0);
    const budget = window.innerHeight - others - 72;
    cssH = Math.max(240, Math.min(cssH, budget));
    cssW = Math.min(cssW, cssH * ((W + 0.7) / (H + 0.7)) * 1.25);
  }
  canvas.style.width = Math.round(cssW) + "px";
  canvas.style.height = Math.round(cssH) + "px";
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
}
window.addEventListener("resize", resizeCanvas);

function draw() {
  const g = state.game;
  const L = layout();
  const cw = canvas.width, ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = "#0d141a";
  ctx.fillRect(0, 0, cw, ch);
  // blueprint minor grid outside board
  ctx.strokeStyle = "rgba(34,229,255,0.05)";
  ctx.lineWidth = 1;
  const minor = L.cell / 2;
  for (let x = L.ox % minor; x < cw; x += minor) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke(); }
  for (let y = L.oy % minor; y < ch; y += minor) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke(); }

  const X = (x) => L.ox + x * L.cell;
  const Y = (y) => L.oy + y * L.cell;

  // cells
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    ctx.strokeStyle = "rgba(34,229,255,0.16)";
    ctx.strokeRect(X(x) + 0.5, Y(y) + 0.5, L.cell, L.cell);
    if (state.level.terrain[i] === 1) {
      ctx.fillStyle = "#1a2832";
      ctx.fillRect(X(x) + 1, Y(y) + 1, L.cell - 2, L.cell - 2);
      ctx.save();
      ctx.beginPath(); ctx.rect(X(x) + 1, Y(y) + 1, L.cell - 2, L.cell - 2); ctx.clip();
      ctx.strokeStyle = "rgba(127,152,166,0.35)";
      for (let k = -L.cell; k < L.cell * 2; k += 6) { ctx.beginPath(); ctx.moveTo(X(x) + k, Y(y)); ctx.lineTo(X(x) + k + L.cell, Y(y) + L.cell); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = "#33505f";
      ctx.strokeRect(X(x) + 2.5, Y(y) + 2.5, L.cell - 5, L.cell - 5);
    }
  }

  // flow lines: from every reachable cell draw to its best neighbor toward core
  ctx.save();
  ctx.strokeStyle = "#22e5ff";
  ctx.fillStyle = "#22e5ff";
  ctx.lineWidth = Math.max(1.5, L.cell * 0.06);
  ctx.globalAlpha = 0.55 + 0.25 * Math.sin(state.time * 4) + (state.rerouteFlash > 0 ? 0.3 : 0);
  ctx.setLineDash([L.cell * 0.22, L.cell * 0.16]);
  ctx.lineDashOffset = -state.time * L.cell * 1.2;
  for (let i = 0; i < W * H; i++) {
    if (g.dist[i] <= 0 || state.level.terrain[i] === 1 || isBlockedCell(g, i)) continue;
    const x = i % W, y = Math.floor(i / W);
    let best = -1, bd = g.dist[i];
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (g.dist[ni] >= 0 && g.dist[ni] < bd && state.level.terrain[ni] !== 1 && !isBlockedCell(g, ni)) { bd = g.dist[ni]; best = ni; }
    }
    if (best < 0) continue;
    ctx.beginPath();
    ctx.moveTo(X(x) + L.cell / 2, Y(y) + L.cell / 2);
    ctx.lineTo(X(best % W) + L.cell / 2, Y(Math.floor(best / W)) + L.cell / 2);
    ctx.stroke();
  }
  ctx.restore();

  // primary route highlight from spawns
  ctx.save();
  ctx.strokeStyle = "rgba(34,229,255,0.9)";
  ctx.lineWidth = Math.max(2, L.cell * 0.09);
  ctx.shadowColor = "#22e5ff";
  ctx.shadowBlur = 8;
  for (const s of state.level.spawns) {
    const p = tracePath(g, s);
    ctx.beginPath();
    p.forEach((c, k) => {
      const px = X(c % W) + L.cell / 2, py = Y(Math.floor(c / W)) + L.cell / 2;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  ctx.restore();

  // spawn & core
  for (const s of state.level.spawns) {
    const x = s % W, y = Math.floor(s / W);
    ctx.strokeStyle = "#ff3355";
    ctx.lineWidth = 2;
    ctx.strokeRect(X(x) + 4, Y(y) + 4, L.cell - 8, L.cell - 8);
    ctx.fillStyle = "#ff3355";
    ctx.font = "700 " + Math.max(8, L.cell * 0.24) + "px monospace";
    ctx.textAlign = "center";
    ctx.fillText("IN", X(x) + L.cell / 2, Y(y) + L.cell * 0.6);
  }
  {
    const c = state.level.core, x = c % W, y = Math.floor(c / W);
    const cx = X(x) + L.cell / 2, cy = Y(y) + L.cell / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#1d2a1a";
    ctx.strokeStyle = "#f5b841";
    ctx.lineWidth = 2;
    ctx.fillRect(-L.cell * 0.32, -L.cell * 0.32, L.cell * 0.64, L.cell * 0.64);
    ctx.strokeRect(-L.cell * 0.32, -L.cell * 0.32, L.cell * 0.64, L.cell * 0.64);
    ctx.restore();
    ctx.fillStyle = "#f5b841";
    ctx.beginPath(); ctx.arc(cx, cy, L.cell * 0.12 + Math.sin(state.time * 3) * 1.2, 0, Math.PI * 2); ctx.fill();
  }

  // placed objects
  for (let i = 0; i < W * H; i++) {
    const c = g.cells[i];
    if (!c) continue;
    const x = i % W, y = Math.floor(i / W);
    const cx = X(x) + L.cell / 2, cy = Y(y) + L.cell / 2;
    if (c.kind === "gate") {
      const u = L.cell;
      ctx.fillStyle = "#0b1a22";
      ctx.fillRect(X(x) + 2, Y(y) + 2, u - 4, u - 4);
      ctx.strokeStyle = c.open ? "rgba(34,229,255,0.45)" : "#22e5ff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(X(x) + 3.5, Y(y) + 3.5, u - 7, u - 7);
      // amber gate posts
      ctx.fillStyle = "#f5b841";
      ctx.fillRect(X(x) + u * 0.08, cy - u * 0.3, u * 0.14, u * 0.6);
      ctx.fillRect(X(x + 1) - u * 0.22, cy - u * 0.3, u * 0.14, u * 0.6);
      ctx.save();
      ctx.shadowColor = "#22e5ff";
      ctx.shadowBlur = c.open ? 2 : 10;
      ctx.strokeStyle = c.cool > 0 ? "#ffffff" : "#22e5ff";
      ctx.lineWidth = Math.max(3, u * 0.13);
      ctx.lineCap = "butt";
      if (c.open) {
        ctx.beginPath();
        ctx.moveTo(X(x) + u * 0.24, cy + u * 0.18); ctx.lineTo(X(x) + u * 0.24, cy - u * 0.26);
        ctx.moveTo(X(x + 1) - u * 0.24, cy + u * 0.18); ctx.lineTo(X(x + 1) - u * 0.24, cy - u * 0.26);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(X(x) + u * 0.22, cy); ctx.lineTo(X(x + 1) - u * 0.22, cy);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#0d141a";
        for (let k = 0; k < 3; k++) ctx.fillRect(X(x) + u * (0.32 + k * 0.15), cy - u * 0.065, u * 0.06, u * 0.13);
      }
      ctx.restore();
      ctx.fillStyle = c.open ? "rgba(34,229,255,0.8)" : "#22e5ff";
      ctx.font = "700 " + Math.max(6, u * 0.17) + "px monospace";
      ctx.textAlign = "center";
      ctx.fillText(c.open ? "OPEN" : "SHUT", cx, Y(y) + u * 0.93);
    } else {
      // turret pad
      ctx.fillStyle = "#1b2420";
      ctx.fillRect(X(x) + 2, Y(y) + 2, L.cell - 4, L.cell - 4);
      ctx.strokeStyle = "rgba(245,184,65,0.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(X(x) + 3.5, Y(y) + 3.5, L.cell - 7, L.cell - 7);
      const spec = TURRETS[c.type];
      // range hint when hovered
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = "#f5b841";
      ctx.fillStyle = "#f5b841";
      ctx.lineWidth = 2;
      if (c.type === "rail") {
        ctx.strokeRect(-L.cell * 0.26, -L.cell * 0.26, L.cell * 0.52, L.cell * 0.52);
        ctx.fillRect(-L.cell * 0.06, -L.cell * 0.42, L.cell * 0.12, L.cell * 0.5);
        ctx.fillStyle = "#0d141a";
        ctx.fillRect(-L.cell * 0.12, -L.cell * 0.12, L.cell * 0.24, L.cell * 0.24);
      } else if (c.type === "pulse") {
        ctx.beginPath(); ctx.arc(0, 0, L.cell * 0.28, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, L.cell * 0.12, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.arc(0, 0, L.cell * 0.4, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k - Math.PI / 2;
          const px = Math.cos(a) * L.cell * 0.3, py = Math.sin(a) * L.cell * 0.3;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.stroke();
        ctx.strokeStyle = "#9fe8ff";
        for (let k = 0; k < 3; k++) {
          const a = (Math.PI / 3) * k;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * L.cell * 0.2, Math.sin(a) * L.cell * 0.2); ctx.lineTo(-Math.cos(a) * L.cell * 0.2, -Math.sin(a) * L.cell * 0.2); ctx.stroke();
        }
      }
      ctx.restore();
      void spec;
    }
  }

  // hover
  if (state.hover && g.phase !== "won" && g.phase !== "lost") {
    const { x, y } = state.hover;
    const i = y * W + x;
    ctx.strokeStyle = state.tool === "sell" ? "#ff3355" : "#f5b841";
    ctx.lineWidth = 2;
    ctx.strokeRect(X(x) + 1, Y(y) + 1, L.cell - 2, L.cell - 2);
    const spec = TURRETS[state.tool];
    if (spec && !g.cells[i]) {
      ctx.strokeStyle = "rgba(245,184,65,0.35)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(X(x) + L.cell / 2, Y(y) + L.cell / 2, spec.range * L.cell, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // shots
  for (const s of g.shots) {
    if (s.type === "pulse") {
      ctx.strokeStyle = "rgba(245,184,65," + Math.min(1, s.life / 0.28 + 0.2) + ")";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(s.x - 0.5) + L.cell / 2, Y(s.y - 0.5) + L.cell / 2, s.r * L.cell * (1 - s.life / 0.4), 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = s.type === "cryo" ? "#9fe8ff" : "#ffe1a0";
      ctx.lineWidth = s.type === "rail" ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(X(s.x - 0.5) + L.cell / 2, Y(s.y - 0.5) + L.cell / 2);
      ctx.lineTo(X(s.x2 - 0.5) + L.cell / 2, Y(s.y2 - 0.5) + L.cell / 2);
      ctx.stroke();
    }
  }

  // enemies
  for (const e of g.enemies) {
    const p = enemyPos(e);
    const px = X(p.x - 0.5) + L.cell / 2, py = Y(p.y - 0.5) + L.cell / 2;
    const r = ENEMIES[e.type].r * L.cell;
    ctx.save();
    ctx.shadowColor = "#ff3355";
    ctx.shadowBlur = 10;
    ctx.fillStyle = e.flash > 0 ? "#ffffff" : e.slow > 0 ? "#c94a7a" : "#ff3355";
    ctx.beginPath();
    if (e.type === "runner") {
      ctx.moveTo(px, py - r * 1.2); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r * 1.2); ctx.lineTo(px - r, py); ctx.closePath();
    } else if (e.type === "armor") {
      ctx.rect(px - r, py - r, r * 2, r * 2);
    } else if (e.type === "splitter") {
      for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k; const qx = px + Math.cos(a) * r * 1.1, qy = py + Math.sin(a) * r * 1.1; if (k === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy); }
      ctx.closePath();
    } else {
      ctx.arc(px, py, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 1;
    ctx.stroke();
    // hp bar
    const w = L.cell * 0.6;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(px - w / 2, py - r - 6, w, 3);
    ctx.fillStyle = "#ff3355";
    ctx.fillRect(px - w / 2, py - r - 6, w * Math.max(0, e.hp / e.maxHp), 3);
  }

  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;

  // border ticks + title block
  ctx.strokeStyle = "#33505f";
  ctx.lineWidth = 1;
  ctx.strokeRect(L.ox - 6.5, L.oy - 6.5, L.cell * W + 13, L.cell * H + 13);
  ctx.fillStyle = "#7f98a6";
  ctx.font = Math.max(7, L.cell * 0.2) + "px monospace";
  ctx.textAlign = "center";
  for (let x = 0; x < W; x++) ctx.fillText(String.fromCharCode(65 + x), X(x) + L.cell / 2, L.oy - 9);
  ctx.textAlign = "right";
  for (let y = 0; y < H; y++) ctx.fillText(String(y + 1).padStart(2, "0"), L.ox - 8, Y(y) + L.cell * 0.62);
}

// ---------- loop ----------
let hudTimer = 0;
function frame(ts) {
  const dtReal = Math.min(0.1, (ts - state.last) / 1000 || 0);
  state.last = ts;
  state.time += dtReal;
  const g = state.game;
  if (g.phase === "wave") {
    state.acc += dtReal * state.speed;
    let steps = 0;
    while (state.acc >= DT && steps < 12) {
      stepGame(g, DT);
      state.acc -= DT;
      steps++;
      drainEvents();
    }
  } else {
    stepGame(g, dtReal);
  }
  if (state.rerouteFlash > 0) state.rerouteFlash -= dtReal;
  for (const p of state.particles) { p.x += p.vx * dtReal; p.y += p.vy * dtReal; p.life -= dtReal; }
  state.particles = state.particles.filter((p) => p.life > 0);
  if ((g.phase === "won" || g.phase === "lost") && !state.submitted) finishRun();
  hudTimer += dtReal;
  if (hudTimer > 0.1) { hudTimer = 0; updateHud(); }
  draw();
  requestAnimationFrame(frame);
}

function drainEvents() {
  const g = state.game;
  const L = layout();
  for (const ev of g.events) {
    if (ev.type === "kill") {
      audio.play("synth-chime", { step: 3 });
      for (let k = 0; k < 6; k++) {
        state.particles.push({ x: L.ox + ev.x * L.cell, y: L.oy + ev.y * L.cell, vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.5) * 90, life: 0.4, max: 0.4, color: "#ff3355" });
      }
    } else if (ev.type === "leak") {
      audio.play("alarm-buzz", { step: 2 });
    } else if (ev.type === "clear") {
      setStatus("Wave " + ev.wave + " held. Rebuild, flip gates, then launch the next wave.");
    }
  }
  g.events.length = 0;
}

function showBanner(title, lines, nextLabel, onNext) {
  const b = $("banner");
  b.hidden = false;
  b.innerHTML = "<h2>" + title + "</h2>" + lines.map((l) => "<p>" + l + "</p>").join("") + (nextLabel ? '<button type="button" class="primary" id="banner-next">' + nextLabel + "</button>" : "");
  if (nextLabel) $("banner-next").addEventListener("click", onNext);
}
function hideBanner() { $("banner").hidden = true; }

async function finishRun() {
  state.submitted = true;
  const g = state.game;
  const scoring = scoreGame(g);
  const won = g.phase === "won";
  if (state.mode === "campaign" && won) {
    const k = "campaign:" + state.sector;
    state.local.stars[k] = Math.max(state.local.stars[k] || 0, scoring.stars);
  }
  if (state.mode === "endless") state.local.bestEndless = Math.max(state.local.bestEndless || 0, g.waveIndex);
  if (state.mode === "daily") {
    const share = buildShareCard(state.level, g, scoring);
    state.local.daily[state.date] = { score: Math.max((state.local.daily[state.date] || {}).score || 0, scoring.score), share, won };
  }
  saveLocal();
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    sector: state.sector,
    date: state.date,
    seed: state.seed,
    actions: recorded.slice()
  };
  const { res, data } = await api("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (data && typeof data.revision === "number") state.revision = data.revision;
  $("revision-pill").textContent = "REV " + state.revision;
  void res;
  renderSide();
  const lines = ["SCORE " + scoring.score, "KILLS " + g.kills + " · CORE " + g.coreHp + "/" + g.coreMax, "GATE FLIPS " + g.gateToggles + " · REROUTES " + g.reroutes];
  if (state.mode === "campaign") {
    if (won) showBanner("SECTOR HELD", ["★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars), ...lines], state.sector < 6 ? "NEXT SECTOR" : "REPLAY", () => { if (state.sector < 6) state.sector++; loadLevel(); });
    else showBanner("CORE BREACHED", lines, "RETRY", () => loadLevel());
  } else if (state.mode === "daily") {
    showBanner(won ? "DAILY HELD" : "DAILY LOST", lines, "RETRY", () => loadLevel());
  } else {
    showBanner("SWARM OVERRUN", ["WAVES CLEARED " + g.waveIndex, ...lines], "RETRY", () => loadLevel());
  }
  audio.play(won || state.mode === "endless" ? "pentatonic-marimba" : "alarm-buzz", { step: 5 });
}

async function loadProgress() {
  const { data } = await api("/api/state?date=" + state.date);
  if (typeof data.revision === "number") state.revision = data.revision;
  if (Array.isArray(data.levels)) state.serverProgress = data;
  $("revision-pill").textContent = "REV " + state.revision;
  if (data.streak && typeof data.streak === "object") $("daily-streak").textContent = "STREAK " + (data.streak.currentStreak || 0);
  if (Array.isArray(data.leaderboard)) {
    $("leaderboard").innerHTML = data.leaderboard.slice(0, 5).map((e) => "<li>" + (e.playerName || e.player_name || "OPERATOR") + " · " + e.score + "</li>").join("");
  }
}

// Demo staging for screenshots: builds with the verification bot, launches a wave and flips a gate mid-wave.
async function stageDemo({ sector = 2, mode = "campaign", seconds = 9, flip = true, gates = [] } = {}) {
  state.mode = mode;
  state.sector = sector;
  loadLevel();
  recorded.length = 0;
  const mod = await import("./shared/tower.mjs");
  const plan = mod.simulateBot(state.level, { toggleMidWave: false });
  const g = state.game;
  g.credits += 200;
  for (const [gx, gy, open] of gates) {
    const r = applyAction(g, { type: "place", kind: "gate", x: gx, y: gy });
    if (r.ok && open) applyAction(g, { type: "toggle", x: gx, y: gy });
  }
  g.credits -= 200;
  for (const a of plan.actions) {
    if (a.type === "start") break;
    applyAction(g, { type: a.type, kind: a.kind, x: a.x, y: a.y });
  }
  applyAction(g, { type: "start" });
  let flipped = false;
  for (let t = 0; t < seconds * 30; t++) {
    stepGame(g, DT);
    g.events.length = 0;
    if (flip && !flipped && t === Math.floor(seconds * 30 * 0.55)) {
      for (let i = 0; i < W * H; i++) {
        const c = g.cells[i];
        if (c && c.kind === "gate" && !c.open) {
          const r = applyAction(g, { type: "toggle", x: i % W, y: Math.floor(i / W) });
          if (r.ok) { flipped = true; state.rerouteFlash = 0.6; break; }
        }
      }
    }
    if (g.phase !== "wave") break;
  }
  updateHud();
  return { phase: g.phase, enemies: g.enemies.length, flipped, route: routeLength() };
}

window.__TOWERPULSE__ = { state, loadLevel, act, stageDemo, recorded };
window.__FORGE_SMOKE__ = async () => {
  const mod = await import("./shared/tower.mjs");
  const r = mod.simulateBot(mod.getCampaignLevel(1), { toggleMidWave: false });
  const demo = await stageDemo({ sector: 2, seconds: 6, gates: [[8, 2, false], [0, 5, true]] });
  return { ok: r.phase === "won" && demo.enemies >= 0, botPhase: r.phase, stars: r.scoring.stars, demoEnemies: demo.enemies };
};

resizeCanvas();
await loadProgress();
loadLevel();
requestAnimationFrame(frame);
