import { createAudioEngine } from "./vendor/audio.mjs";
import {
  TABLE_W,
  TABLE_H,
  buildDailyShareCard,
  buildTable,
  createGame,
  endRun,
  releasePlunger,
  setFlipper,
  setPlunger,
  stepGame,
  utcDateKey
} from "./shared/pinball.mjs";

const audio = createAudioEngine({ storageKey: "neonpinball_muted", masterGain: 0.55 });
const canvas = document.getElementById("table");
const ctx = canvas.getContext("2d");

const state = {
  mode: "classic",
  date: utcDateKey(),
  revision: 0,
  game: createGame({ mode: "classic", date: utcDateKey() }),
  submitted: false,
  shareCard: "",
  best: Number(localStorage.getItem("neonpinball_best") || 0),
  keys: { L: false, R: false, P: false }
};

function $(id) { return document.getElementById(id); }

function pad(n) { return String(Math.max(0, Math.floor(n))).padStart(6, "0"); }

async function refreshState() {
  try {
    const res = await fetch("/api/state?date=" + encodeURIComponent(state.date));
    if (!res.ok) return;
    const data = await res.json();
    state.revision = data.revision ?? state.revision;
    $("revision-pill").textContent = "REV " + state.revision;
    const board = data.leaderboard || data.endless || [];
    if (Array.isArray(data.leaderboard)) renderBoard(data.leaderboard);
  } catch {
    // offline static shim may still answer; ignore network gaps
  }
}

function renderBoard(rows) {
  const ol = $("leaderboard");
  ol.innerHTML = "";
  for (const row of rows.slice(0, 5)) {
    const li = document.createElement("li");
    li.textContent = (row.playerName || row.name || "CHROME") + "  " + (row.score ?? 0);
    ol.appendChild(li);
  }
}

function newGame(mode = state.mode) {
  state.mode = mode;
  state.game = createGame({ mode, date: state.date });
  state.submitted = false;
  state.shareCard = "";
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("mode-kicker").textContent = mode === "daily" ? "DAILY TABLE" : mode === "endless" ? "ENDLESS HIGH-SCORE" : "CLASSIC CHROME";
  $("daily-box").hidden = mode !== "daily";
  $("endless-box").hidden = mode !== "endless";
  $("btn-bank").hidden = mode !== "endless";
  $("daily-date").textContent = "UTC " + state.date;
  $("daily-insert").textContent = state.game.table.inserts + " · SEED " + state.game.table.seed;
  $("share-card").textContent = "Finish a Daily Table to mint a share card.";
  $("endless-best").textContent = String(state.best);
  syncHud();
}

function syncHud() {
  const g = state.game;
  $("score-reel").textContent = pad(g.score);
  $("ball-reel").textContent = g.mode === "endless" ? "∞" : String(Math.max(0, g.ballsLeft));
  $("stat-bump").textContent = String(g.bumperHits);
  $("stat-ramp").textContent = String(g.ramps);
  $("stat-bank").textContent = String(g.dropBanks);
  $("stat-lock").textContent = String(g.locksMade);
  document.querySelector('[data-lock="1"]').classList.toggle("on", g.locked >= 1 || g.multiball);
  document.querySelector('[data-lock="2"]').classList.toggle("on", g.locked >= 2 || g.multiball);
  $("multi-lamp").textContent = g.multiball ? "MULTIBALL LIVE" : "MULTIBALL STANDBY";
  $("multi-lamp").classList.toggle("on", g.multiball);
  $("status-line").textContent = g.message;
  $("plunger-fill").style.width = Math.round(g.plunger.charge * 100) + "%";
}

function playEvents(events) {
  for (const e of events) {
    if (e.type === "bumper") audio.play("hardware-click", { pitchShift: 1.4 });
    else if (e.type === "flip") audio.play("hardware-click", { pitchShift: 0.8 });
    else if (e.type === "launch") audio.play("hardware-click", { pitchShift: 0.6 });
    else if (e.type === "lock" || e.type === "multiball") audio.play("hardware-click", { pitchShift: 1.8 });
    else if (e.type === "drop" || e.type === "ramp" || e.type === "bank") audio.play("hardware-click", { pitchShift: 1.15 });
  }
}

async function submitRun() {
  const g = state.game;
  if (state.submitted) return;
  if (!(g.over || g.ended)) return;
  state.submitted = true;
  const body = {
    expectedRevision: state.revision,
    mode: g.mode,
    date: state.date,
    score: g.score,
    locks: g.locksMade,
    multiballs: g.multiballCount,
    ramps: g.ramps,
    banks: g.dropBanks,
    timeMs: Math.round(g.time * 1000)
  };
  try {
    let res = await fetch("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    let data = await res.json().catch(() => null);
    if (res.status === 409 && data) {
      state.revision = data.currentRevision ?? state.revision;
      body.expectedRevision = state.revision;
      res = await fetch("/api/run/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      data = await res.json().catch(() => null);
    }
    if (res.ok && data) {
      state.revision = data.revision ?? state.revision;
      $("revision-pill").textContent = "REV " + state.revision;
      if (data.shareCard) {
        state.shareCard = data.shareCard;
        $("share-card").textContent = data.shareCard;
      }
      if (data.state && Array.isArray(data.state.leaderboard)) renderBoard(data.state.leaderboard);
    }
  } catch {
    if (g.mode === "daily") {
      state.shareCard = buildDailyShareCard({
        date: state.date,
        score: g.score,
        locks: g.locksMade,
        multiballs: g.multiballCount,
        ramps: g.ramps,
        banks: g.dropBanks
      });
      $("share-card").textContent = state.shareCard;
    }
  }
  if (g.score > state.best) {
    state.best = g.score;
    localStorage.setItem("neonpinball_best", String(state.best));
    $("endless-best").textContent = String(state.best);
  }
}

function resizeCanvas() {
  const wrap = $("play-wrap");
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(120, Math.floor(rect.width - 8));
  const cssH = Math.max(160, Math.floor(rect.height - 8));
  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
}

function brushed(x, y, w, h) {
  const g = ctx.createLinearGradient(x, y, x + w, y);
  g.addColorStop(0, "#8d98a4");
  g.addColorStop(0.18, "#e7eef3");
  g.addColorStop(0.36, "#aeb8c2");
  g.addColorStop(0.55, "#f4f7fa");
  g.addColorStop(0.74, "#8e99a6");
  g.addColorStop(1, "#d8e0e8");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  for (let i = 0; i < h; i += 3) {
    ctx.beginPath();
    ctx.moveTo(x, y + i);
    ctx.lineTo(x + w, y + i + 1);
    ctx.stroke();
  }
}

function drawFlipper(f) {
  ctx.save();
  ctx.translate(f.px, f.py);
  ctx.rotate(f.angle);
  ctx.beginPath();
  ctx.moveTo(0, -f.radius);
  ctx.lineTo(f.len, -f.radius * 0.62);
  ctx.arc(f.len, 0, f.radius * 0.62, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(0, f.radius);
  ctx.arc(0, 0, f.radius, Math.PI / 2, -Math.PI / 2);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, "#f7fafc");
  grad.addColorStop(0.45, "#c5ced6");
  grad.addColorStop(1, "#7d8791");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#ff2e55";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#ffb347";
  ctx.fill();
  ctx.strokeStyle = "#d8e0e8";
  ctx.stroke();
  ctx.restore();
}

function drawCabinetSides(cssW, cssH, ox, tableCssW) {
  ctx.fillStyle = "#1a1c22";
  ctx.fillRect(0, 0, cssW, cssH);
  const sideW = Math.max(0, ox - 6);
  if (sideW < 36) return;
  const g = state.game;
  function plate(x, y, w, h, title, lines) {
    ctx.fillStyle = "#121318";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#d8e0e8";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#ffb347";
    ctx.font = "bold 12px 'Courier New', monospace";
    ctx.textAlign = "left";
    ctx.fillText(title, x + 10, y + 22);
    ctx.fillStyle = "#d8e0e8";
    ctx.font = "12px 'Courier New', monospace";
    lines.forEach((line, i) => ctx.fillText(line, x + 10, y + 46 + i * 18));
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x + 16 + i * 22, y + h - 22, 7, 0, Math.PI * 2);
      ctx.fillStyle = i === 1 ? "#ff2e55" : "#ffb347";
      ctx.fill();
      ctx.strokeStyle = "#d8e0e8";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  plate(8, 18, sideW - 8, Math.min(210, cssH * 0.34), "APRON", [
    "LOCK " + g.locked + " / 2",
    g.multiball ? "MULTIBALL ON" : "MULTIBALL OFF",
    "BALLS " + (g.mode === "endless" ? "ENDLESS" : g.ballsLeft)
  ]);
  plate(8, cssH - Math.min(190, cssH * 0.32) - 16, sideW - 8, Math.min(190, cssH * 0.32), "COIN DOOR", [
    "1 CREDIT",
    "REPLAY AT",
    "25000"
  ]);
  const rx = ox + tableCssW + 8;
  const rw = cssW - rx - 8;
  if (rw > 36) {
    plate(rx, 18, rw, Math.min(230, cssH * 0.38), "PLAYFIELD", [
      "RUBY POP x3",
      "DROP BANK x4",
      "LEFT RAMP",
      "2-BALL LOCK"
    ]);
    plate(rx, cssH - Math.min(180, cssH * 0.3) - 16, rw, Math.min(180, cssH * 0.3), "SKILL SHOT", [
      "HOLD PLUNGE",
      "RELEASE AT",
      "FULL CHARGE"
    ]);
  }
}

function draw() {
  const g = state.game;
  const dpr = canvas.width / Math.max(1, canvas.clientWidth);
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const scale = Math.min(cssW / TABLE_W, cssH / TABLE_H);
  const ox = (cssW - TABLE_W * scale) / 2;
  const oy = (cssH - TABLE_H * scale) / 2;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawCabinetSides(cssW, cssH, ox, TABLE_W * scale);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);

  // cabinet wood-black playfield
  ctx.fillStyle = "#121318";
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  brushed(0, 0, 16, TABLE_H);
  brushed(TABLE_W - 16, 0, 16, TABLE_H);
  brushed(0, 0, TABLE_W, 14);

  const field = ctx.createLinearGradient(0, 0, 0, TABLE_H);
  field.addColorStop(0, "#1c1a18");
  field.addColorStop(0.5, "#16171c");
  field.addColorStop(1, "#101116");
  ctx.fillStyle = field;
  ctx.fillRect(16, 14, TABLE_W - 32, TABLE_H - 14);

  // amber lane arrows
  ctx.strokeStyle = "rgba(255,179,71,0.55)";
  ctx.fillStyle = "rgba(255,179,71,0.7)";
  ctx.lineWidth = 2;
  for (const y of [470, 500, 530]) {
    ctx.beginPath();
    ctx.moveTo(34, y + 16);
    ctx.lineTo(34, y);
    ctx.lineTo(28, y + 8);
    ctx.moveTo(34, y);
    ctx.lineTo(40, y + 8);
    ctx.stroke();
  }

  // art inserts
  ctx.save();
  ctx.translate(196, 470);
  ctx.rotate(-0.08);
  ctx.strokeStyle = "rgba(216,224,232,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-78, -28, 156, 56);
  ctx.fillStyle = "rgba(255,46,85,0.85)";
  ctx.font = "bold 16px 'Arial Narrow', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(g.table.inserts, 0, -4);
  ctx.fillStyle = "rgba(255,179,71,0.9)";
  ctx.font = "11px 'Courier New', monospace";
  ctx.fillText(g.mode === "daily" ? "UTC " + g.date : g.mode.toUpperCase(), 0, 16);
  ctx.restore();

  // walls
  for (const w of g.table.walls) {
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.lineCap = "round";
    if (w.kind === "rail" || w.kind === "arch" || w.kind === "lane") {
      ctx.strokeStyle = "#d8e0e8";
      ctx.lineWidth = 5;
    } else if (w.kind === "sling") {
      ctx.strokeStyle = "#ff2e55";
      ctx.lineWidth = 7;
    } else if (w.kind === "ramp" || w.kind === "ramp-mouth") {
      ctx.strokeStyle = "#ffb347";
      ctx.lineWidth = 4;
    } else {
      ctx.strokeStyle = "#c5ced6";
      ctx.lineWidth = 4;
    }
    ctx.stroke();
  }

  // ramp label
  ctx.save();
  ctx.translate(34, 390 + (g.table.rampShift || 0));
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = "#ffb347";
  ctx.font = "bold 10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("RAMP", 0, 0);
  ctx.restore();

  // drop targets
  for (const d of g.table.drops) {
    ctx.beginPath();
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.lineWidth = d.down ? 2 : 8;
    ctx.strokeStyle = d.down ? "#5c4630" : "#ffb347";
    ctx.stroke();
    if (!d.down) {
      ctx.fillStyle = "#ff2e55";
      ctx.fillRect(d.x1 + 6, d.y1 - 3, 8, 6);
    }
  }

  // pop bumpers
  for (const b of g.table.bumpers) {
    const flash = g.flash[b.id] > 0;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r + 5, 0, Math.PI * 2);
    ctx.fillStyle = "#d8e0e8";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    const rg = ctx.createRadialGradient(b.x - 6, b.y - 7, 3, b.x, b.y, b.r);
    rg.addColorStop(0, flash ? "#fff1f3" : "#ff8aa0");
    rg.addColorStop(0.45, "#ff2e55");
    rg.addColorStop(1, "#8d1028");
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#f4f7fa";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x, b.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#ffb347";
    ctx.fill();
  }

  // lock saucer
  const lock = g.table.lock;
  ctx.beginPath();
  ctx.arc(lock.x, lock.y, lock.r + 4, 0, Math.PI * 2);
  ctx.fillStyle = "#d8e0e8";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(lock.x, lock.y, lock.r, 0, Math.PI * 2);
  ctx.fillStyle = g.locked ? "#ffb347" : "#2a1c14";
  ctx.fill();
  ctx.strokeStyle = "#ff2e55";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#ffb347";
  ctx.font = "bold 9px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("LOCK", lock.x, lock.y + 3);

  // locked count pips
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.arc(lock.x - 10 + i * 20, lock.y + 26, 5, 0, Math.PI * 2);
    ctx.fillStyle = g.locked > i || g.multiball ? "#ffb347" : "#3a3328";
    ctx.fill();
  }

  for (const f of g.flippers) drawFlipper(f);

  // plunger spring
  const charge = g.plunger.charge;
  ctx.strokeStyle = "#d8e0e8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  const springTop = 700;
  const springBot = 748;
  for (let i = 0; i <= 8; i++) {
    const y = springTop + (springBot - springTop) * (i / 8) + charge * 8;
    const x = 376 + (i % 2 === 0 ? -7 : 7);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = "#ff2e55";
  ctx.fillRect(368, 746, 16, 8);

  // balls
  for (const b of g.balls) {
    const bg = ctx.createRadialGradient(b.x - 3, b.y - 3, 1, b.x, b.y, b.r);
    bg.addColorStop(0, "#ffffff");
    bg.addColorStop(0.35, "#d8e0e8");
    bg.addColorStop(1, "#6d7680");
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = "#f4f7fa";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (g.over) {
    ctx.fillStyle = "rgba(18,19,24,0.72)";
    ctx.fillRect(48, 300, 300, 120);
    ctx.strokeStyle = "#ffb347";
    ctx.strokeRect(48, 300, 300, 120);
    ctx.fillStyle = "#d8e0e8";
    ctx.font = "bold 28px 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(g.ended && g.mode === "endless" ? "RUN BANKED" : "GAME OVER", 198, 348);
    ctx.fillStyle = "#ffb347";
    ctx.font = "18px 'Courier New', monospace";
    ctx.fillText("SCORE " + g.score, 198, 380);
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  const events = stepGame(state.game, dt);
  if (events.length) playEvents(events);
  if (state.game.over) submitRun();
  syncHud();
  draw();
  requestAnimationFrame(loop);
}

function setSide(side, pressed) {
  state.keys[side] = pressed;
  setFlipper(state.game, side, pressed);
}

window.addEventListener("keydown", (e) => {
  audio.unlock();
  if (e.repeat) return;
  if (e.key === "a" || e.key === "A" || e.key === "ArrowLeft") { e.preventDefault(); setSide("L", true); }
  if (e.key === "d" || e.key === "D" || e.key === "ArrowRight") { e.preventDefault(); setSide("R", true); }
  if (e.code === "Space") { e.preventDefault(); setPlunger(state.game, true); }
});
window.addEventListener("keyup", (e) => {
  if (e.key === "a" || e.key === "A" || e.key === "ArrowLeft") setSide("L", false);
  if (e.key === "d" || e.key === "D" || e.key === "ArrowRight") setSide("R", false);
  if (e.code === "Space") setPlunger(state.game, false);
});

const pointers = new Map();
function sideFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  return x < rect.width / 2 ? "L" : "R";
}
canvas.addEventListener("pointerdown", (e) => {
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  const side = sideFromEvent(e);
  pointers.set(e.pointerId, side);
  setSide(side, true);
});
function releasePointer(e) {
  const side = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  if (!side) return;
  const still = [...pointers.values()].includes(side);
  if (!still) setSide(side, false);
}
canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);

const plunge = $("btn-plunge");
plunge.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  audio.unlock();
  setPlunger(state.game, true);
});
plunge.addEventListener("pointerup", () => setPlunger(state.game, false));
plunge.addEventListener("pointerleave", () => { if (state.game.plunger.holding) setPlunger(state.game, false); });

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => newGame(btn.dataset.mode));
});
$("btn-new").addEventListener("click", () => newGame(state.mode));
$("btn-bank").addEventListener("click", () => {
  endRun(state.game);
  submitRun();
});
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute ? audio.toggleMute() : null;
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; }
  catch { $("btn-share").textContent = "COPY SHARE CARD"; }
});

window.addEventListener("resize", resizeCanvas);

window.__NEONPINBALL__ = {
  state,
  newGame,
  launch() {
    setPlunger(state.game, true);
    for (let i = 0; i < 280; i++) stepGame(state.game, 1 / 240);
    setPlunger(state.game, false);
  },
  step(seconds = 1) {
    const n = Math.round(seconds * 240);
    for (let i = 0; i < n; i++) stepGame(state.game, 1 / 240);
  },
  demo() {
    this.launch();
    for (let i = 0; i < 240 * 3.2; i++) {
      const b = state.game.balls.find((x) => x.state === "play");
      if (b) {
        setFlipper(state.game, "L", b.y > 590 && b.x < 220);
        setFlipper(state.game, "R", b.y > 590 && b.x > 180 && b.x < 350);
      }
      stepGame(state.game, 1 / 240);
    }
    setFlipper(state.game, "L", true);
    setFlipper(state.game, "R", false);
    draw();
    syncHud();
  }
};

window.__FORGE_SMOKE__ = () => {
  const table = buildTable("daily", "2026-12-24");
  const again = buildTable("daily", "2026-12-24");
  return {
    ok: Boolean(state.game) && table.seed === again.seed && table.bumpers.length === 3,
    mode: state.mode,
    bumpers: table.bumpers.length
  };
};

resizeCanvas();
newGame("classic");
refreshState();
requestAnimationFrame(loop);
