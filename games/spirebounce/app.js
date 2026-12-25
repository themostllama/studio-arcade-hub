import { createAudioEngine } from "./vendor/audio.mjs";
import {
  WORLD_W, VIEW_H, FIXED_DT, PHYSICS, ALTITUDES,
  startCampaign, startDaily, startEndless, stepGame, setInput, platformX,
  scoreFor, starsFor, buildShareCard, utcDateKey, wrapX
} from "./shared/bounce.mjs";
import {
  LOCKER_KEY, PACKS, ALL_ACCESS, loadLocker, saveLocker, unlockPack, equipCosmetic, addShards, ownsPack, skinFor, packById
} from "./shared/locker.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("shaft");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spirebounce_muted" });

const SAVE_KEY = "spirebounce_progress_v1";

const state = {
  mode: "campaign",
  altitudeId: 1,
  game: null,
  revision: 0,
  stars: {},
  best: { campaign: 0, daily: 0, endless: 0 },
  dailyDone: {},
  streak: 0,
  lastShare: "",
  locker: loadLocker(),
  keys: { left: false, right: false },
  pointer: 0,
  particles: [],
  trail: [],
  shake: 0,
  startedAt: 0,
  submitted: false,
  demo: false
};

function loadProgress() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (p && typeof p === "object") {
      state.stars = p.stars || {};
      state.best = { ...state.best, ...(p.best || {}) };
      state.dailyDone = p.dailyDone || {};
      state.altitudeId = Math.max(1, Math.min(6, p.altitudeId || 1));
    }
  } catch {}
}
function saveProgress() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ stars: state.stars, best: state.best, dailyDone: state.dailyDone, altitudeId: state.altitudeId }));
  } catch {}
}

function computeStreak() {
  let streak = 0;
  const d = new Date(utcDateKey() + "T00:00:00Z");
  for (let i = 0; i < 400; i++) {
    const key = d.toISOString().slice(0, 10);
    if (state.dailyDone[key]) streak++;
    else if (i > 0) break;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return streak;
}

async function api(url, opts) {
  try {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function submitRun(g) {
  const body = {
    expectedRevision: state.revision,
    mode: g.mode,
    altitudeId: g.altitudeId,
    date: g.date,
    score: scoreFor(g),
    altitude: g.altitude,
    stars: starsFor(g),
    won: g.status === "won",
    timeMs: Math.round(g.t * 1000),
    shareCard: g.mode === "daily" ? buildShareCard(g) : ""
  };
  const r = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.ok && r.data && Number.isInteger(r.data.revision)) state.revision = r.data.revision;
  else if (r.status === 409 && r.data && Number.isInteger(r.data.currentRevision)) state.revision = r.data.currentRevision;
}

function unlockedAltitude() {
  let n = 1;
  for (let i = 1; i < 6; i++) if ((state.stars["altitude:" + i] || 0) > 0) n = i + 1;
  return n;
}

function newGame() {
  state.particles = [];
  state.trail = [];
  state.submitted = false;
  state.startedAt = performance.now();
  if (state.mode === "campaign") state.game = startCampaign(state.altitudeId);
  else if (state.mode === "daily") state.game = startDaily(utcDateKey());
  else state.game = startEndless("sky-" + Math.floor(Math.random() * 1e9));
  hideBanner();
  refreshHud();
}

function startMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  $("altitude-list").hidden = mode !== "campaign";
  $("left-label").textContent = mode === "campaign" ? "6-ALTITUDE CAMPAIGN" : mode === "daily" ? "UTC DAILY JUMP" : "ENDLESS SKY";
  newGame();
  renderPanels();
}

function renderPanels() {
  const list = $("altitude-list");
  list.innerHTML = "";
  const unlocked = unlockedAltitude();
  for (const a of ALTITUDES) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = state.stars["altitude:" + a.id] || 0;
    b.className = (a.id === state.altitudeId ? "sel " : "") + (a.id > unlocked ? "locked" : "");
    b.innerHTML = '<span class="num">0' + a.id + '</span><span>' + a.name + '<small>' + a.band + ' · GOAL ' + a.goal + ' m</small></span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => {
      if (a.id > unlockedAltitude()) return;
      state.altitudeId = a.id;
      saveProgress();
      state.mode = "campaign";
      newGame();
      renderPanels();
    });
    li.appendChild(b);
    list.appendChild(li);
  }
  const daily = getDailyInfo();
  $("daily-date").textContent = daily.date;
  $("daily-goal").textContent = "GOAL " + daily.goal + " m";
  state.streak = computeStreak();
  $("daily-streak").textContent = "STREAK " + state.streak;
  $("endless-best").textContent = "BEST " + (state.best.endless || 0) + " m";
  renderLockerCard();
}

function getDailyInfo() {
  const g = state.game && state.game.mode === "daily" ? state.game : startDaily(utcDateKey());
  return { date: g.date, goal: g.goal };
}

function renderLockerCard() {
  const l = state.locker;
  $("locker-shards").textContent = l.shards;
  const e = l.equipped;
  $("equipped-readout").textContent = [e.theme, e.trail, e.badge].map((id) => packById(id).badge).join(" · ");
}

function refreshHud() {
  const g = state.game;
  if (!g) return;
  if (g.mode === "campaign") {
    const a = ALTITUDES[g.altitudeId - 1];
    $("mode-kicker").textContent = "ALTITUDE 0" + a.id + " · " + a.band;
    $("mode-title").textContent = a.name;
    $("mode-brief").textContent = a.brief;
  } else if (g.mode === "daily") {
    $("mode-kicker").textContent = "UTC DAILY JUMP · " + g.date;
    $("mode-title").textContent = "Daily Jump";
    $("mode-brief").textContent = g.spec.brief;
  } else {
    $("mode-kicker").textContent = "ENDLESS SKY · NO CEILING";
    $("mode-title").textContent = "Endless Sky";
    $("mode-brief").textContent = g.spec.brief;
  }
  $("goal-readout").textContent = g.goal ? "GOAL " + g.goal + " m" : "NO CEILING";
}

function updateStats() {
  const g = state.game;
  if (!g) return;
  $("alt-readout").textContent = "ALT " + g.altitude + " m";
  $("shard-readout").textContent = "◆ " + g.shardsCollected;
  $("stat-alt").textContent = g.altitude + " m";
  $("stat-score").textContent = scoreFor(g);
  $("stat-shards").textContent = g.shardsCollected;
  $("stat-best").textContent = state.best[g.mode] || 0;
}

function showBanner(html) {
  const b = $("banner");
  b.innerHTML = html;
  b.hidden = false;
}
function hideBanner() { $("banner").hidden = true; }

function finishRun(g) {
  if (state.submitted) return;
  state.submitted = true;
  const stars = starsFor(g);
  const score = scoreFor(g);
  state.best[g.mode] = Math.max(state.best[g.mode] || 0, g.mode === "endless" ? g.altitude : score);
  if (g.shardsCollected > 0) {
    state.locker = addShards(state.locker, g.shardsCollected);
    saveLocker(state.locker);
  }
  if (g.mode === "campaign" && g.status === "won") {
    const k = "altitude:" + g.altitudeId;
    state.stars[k] = Math.max(state.stars[k] || 0, stars);
  }
  if (g.mode === "daily") {
    if (g.status === "won") state.dailyDone[g.date] = true;
    state.lastShare = buildShareCard(g, g.date);
    $("share-card").textContent = state.lastShare;
  }
  saveProgress();
  submitRun(g);
  renderPanels();
  const won = g.status === "won";
  audio.play(won ? "synth-chime" : "alarm-buzz", { step: won ? 3 : 0 });
  const title = won ? (g.mode === "campaign" ? "ALTITUDE CLEARED" : "DAILY CLEARED") : "FALLEN";
  const nextHint = g.mode === "campaign" && won && g.altitudeId < 6 ? "Next altitude unlocked." : "Tap RESTART or press R to hop again.";
  showBanner("<strong>" + title + "</strong>" + g.altitude + " m · ◆ " + g.shardsCollected + " shards · " + score + " pts" +
    (won ? "<br>" + "★".repeat(stars) + "☆".repeat(3 - stars) : "") + "<small>" + nextHint + "</small>");
  if (g.mode === "campaign" && won && g.altitudeId < 6) {
    setTimeout(() => {
      if (state.game === g && state.mode === "campaign") {
        state.altitudeId = g.altitudeId + 1;
        saveProgress();
        newGame();
        renderPanels();
      }
    }, 2200);
  }
}

// ---------- rendering ----------
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function sy(g, y) { return VIEW_H - (y - g.camY); }

function drawBackground(g) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  const climb = Math.min(1, g.maxY / 7000);
  grad.addColorStop(0, climb > 0.55 ? "#0b1420" : "#151a12");
  grad.addColorStop(1, "#1d2116");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD_W, VIEW_H);

  // Riveted brass side rails.
  for (const x of [0, WORLD_W - 16]) {
    ctx.fillStyle = "#2b2618";
    ctx.fillRect(x, 0, 16, VIEW_H);
    ctx.fillStyle = "#6e5526";
    ctx.fillRect(x + (x === 0 ? 12 : 2), 0, 2, VIEW_H);
    ctx.fillStyle = "#a07a36";
    const off = ((g.camY % 40) + 40) % 40;
    for (let y = -40 + off; y < VIEW_H + 40; y += 40) {
      ctx.beginPath();
      ctx.arc(x + 8, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Parallax back wall panels + gears.
  const par = g.camY * 0.35;
  ctx.strokeStyle = "rgba(200, 146, 58, 0.10)";
  ctx.lineWidth = 1;
  const poff = ((par % 80) + 80) % 80;
  for (let y = -80 + poff; y < VIEW_H + 80; y += 80) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(WORLD_W - 16, y);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const gy = ((i * 230 + par * 0.6) % (VIEW_H + 200)) - 100;
    const gx = i % 2 ? WORLD_W - 70 : 70;
    drawGear(gx, gy, 34 + (i % 3) * 8, g.t * (i % 2 ? -0.3 : 0.25) + i, "rgba(120, 110, 70, 0.20)");
  }

  // Altitude ruler ticks every 100 m on the left rail.
  ctx.fillStyle = "rgba(241, 207, 130, 0.75)";
  ctx.font = "9px " + "Menlo, monospace";
  const first = Math.floor(g.camY / 100) * 100;
  for (let m = first; m < g.camY + VIEW_H; m += 100) {
    if (m < 0) continue;
    const y = sy(g, m);
    ctx.fillRect(16, y, 8, 1);
    if (m % 500 === 0) ctx.fillText(m + "m", 26, y + 3);
  }

  // Goal line.
  if (g.goal > 0 && g.goal > g.camY - 20 && g.goal < g.camY + VIEW_H + 20) {
    const y = sy(g, g.goal);
    ctx.strokeStyle = "#f1cf82";
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(WORLD_W - 16, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#f1cf82";
    ctx.fillText("GOAL " + g.goal + " m", WORLD_W - 92, y - 5);
  }
}

function drawGear(x, y, r, rot, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  for (let i = 0; i < 10; i++) {
    ctx.rotate((Math.PI * 2) / 10);
    ctx.fillRect(-3, -r - 5, 6, 8);
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(10, 12, 8, 0.6)";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCoil(x, yTop, h, w, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  const turns = 3;
  for (let i = 0; i <= turns * 8; i++) {
    const t = i / (turns * 8);
    const px = x + Math.sin(t * turns * Math.PI * 2) * w * 0.5;
    const py = yTop + t * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawPlatform(g, p) {
  if (p.broken && p.crumbleT > 1.2) return;
  const px = platformX(p, g.t);
  const y = sy(g, p.y);
  if (y < -40 || y > VIEW_H + 40) return;
  const w = p.w;
  const draw = (cx) => {
    const left = cx - w / 2;
    if (p.type === "crumble") {
      const shake = p.crumbleT > 0 && !p.broken ? Math.sin(g.t * 80) * 1.5 : 0;
      ctx.save();
      ctx.translate(shake, p.broken ? Math.min(60, (p.crumbleT - 0.42) * 160) : 0);
      ctx.globalAlpha = p.broken ? Math.max(0, 1 - (p.crumbleT - 0.42) * 1.6) : 1;
      ctx.fillStyle = "#a4502e";
      ctx.fillRect(left, y, w * 0.46, 9);
      ctx.fillRect(left + w * 0.52, y, w * 0.48, 9);
      ctx.fillStyle = "#6e3019";
      ctx.fillRect(left, y + 7, w * 0.46, 3);
      ctx.fillRect(left + w * 0.52, y + 7, w * 0.48, 3);
      ctx.strokeStyle = "#e0a070";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left + w * 0.3, y);
      ctx.lineTo(left + w * 0.38, y + 5);
      ctx.lineTo(left + w * 0.32, y + 9);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (p.type === "super") {
      ctx.fillStyle = "#e0a43a";
      ctx.fillRect(left, y, w, 8);
      ctx.fillStyle = "#f7dd9a";
      ctx.fillRect(left, y, w, 2);
      drawCoil(cx, y + 8, 22, 18, "#f1cf82");
      ctx.fillStyle = "#6e5526";
      ctx.fillRect(cx - 12, y + 30, 24, 3);
      return;
    }
    if (p.type === "moving") {
      ctx.fillStyle = "#4f8f78";
      ctx.fillRect(left, y, w, 9);
      ctx.fillStyle = "#8fc7b2";
      ctx.fillRect(left, y, w, 2);
      drawGear(left + 10, y + 13, 5, g.t * 2, "#3a6b5a");
      drawGear(left + w - 10, y + 13, 5, -g.t * 2, "#3a6b5a");
      ctx.fillStyle = "rgba(143, 199, 178, 0.35)";
      ctx.fillRect(left - 6, y + 4, 4, 2);
      ctx.fillRect(left + w + 2, y + 4, 4, 2);
      return;
    }
    ctx.fillStyle = "#b9c2c9";
    ctx.fillRect(left, y, w, 8);
    ctx.fillStyle = "#e8eef2";
    ctx.fillRect(left, y, w, 2);
    ctx.fillStyle = "#6d7882";
    ctx.fillRect(left, y + 6, w, 2);
    drawCoil(cx, y + 8, 10, 12, "#8a7444");
  };
  draw(px);
  if (px - w / 2 < 0) draw(px + WORLD_W);
  if (px + w / 2 > WORLD_W) draw(px - WORLD_W);
}

function drawShards(g) {
  for (const s of g.shards) {
    if (s.taken) continue;
    const y = sy(g, s.y);
    if (y < -20 || y > VIEW_H + 20) continue;
    const bob = Math.sin(g.t * 4 + s.id) * 2;
    ctx.save();
    ctx.translate(s.x, y + bob);
    ctx.rotate(Math.PI / 4 + Math.sin(g.t * 2 + s.id) * 0.2);
    ctx.fillStyle = "#8fe3d0";
    ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = "#e6fff8";
    ctx.fillRect(-4, -4, 4, 4);
    ctx.restore();
  }
}

function drawRipples(g, skin) {
  for (const r of g.ripples) {
    const k = r.t / 0.55;
    const y = sy(g, r.y);
    ctx.strokeStyle = skin.ripple;
    ctx.globalAlpha = Math.max(0, 1 - k);
    ctx.lineWidth = r.super ? 3 : 2;
    ctx.beginPath();
    ctx.ellipse(r.x, y + 2, 8 + k * (r.super ? 46 : 30), 3 + k * 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawHopper(g, skin) {
  const h = g.hopper;
  const y = sy(g, h.y);
  const sq = h.squash;
  const w = 30 * (1 + sq * 0.25);
  const hh = PHYSICS.hopperH * (1 - sq * 0.22);
  const lean = Math.max(-0.25, Math.min(0.25, h.vx / 900));
  const draw = (cx) => {
    ctx.save();
    ctx.translate(cx, y);
    ctx.rotate(lean);
    // spring foot
    drawCoil(0, -8 + sq * 3, 8 - sq * 3, 14, skin.trim);
    // body
    const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, skin.bodyDark);
    grad.addColorStop(0.45, skin.body);
    grad.addColorStop(1, skin.bodyDark);
    ctx.fillStyle = grad;
    ctx.strokeStyle = "rgba(8, 9, 6, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -6);
    ctx.lineTo(-w / 2, -hh + 10);
    ctx.quadraticCurveTo(-w / 2, -hh, -w / 2 + 10, -hh);
    ctx.lineTo(w / 2 - 10, -hh);
    ctx.quadraticCurveTo(w / 2, -hh, w / 2, -hh + 10);
    ctx.lineTo(w / 2, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // brass bands
    ctx.fillStyle = skin.trim;
    ctx.fillRect(-w / 2, -hh + 12, w, 3);
    ctx.fillRect(-w / 2, -12, w, 3);
    // visor
    ctx.fillStyle = "#0d0f0a";
    ctx.fillRect(-8, -hh + 18, 16, 6);
    ctx.fillStyle = skin.glow;
    ctx.fillRect(-6 + lean * 10, -hh + 19.5, 5, 3);
    // badge
    ctx.fillStyle = skin.badgeColor;
    ctx.beginPath();
    ctx.arc(0, -hh + 28 > -14 ? -16 : -hh + 28, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  draw(h.x);
  if (h.x < 20) draw(h.x + WORLD_W);
  if (h.x > WORLD_W - 20) draw(h.x - WORLD_W);
}

function drawTrail(skin) {
  for (const t of state.trail) {
    ctx.globalAlpha = Math.max(0, t.life) * 0.6;
    ctx.fillStyle = skin.trailColor;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 2 + t.life * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  ctx.globalAlpha = 1;
}

function burst(x, y, color, n, speed = 90) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.8);
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, s: 2 + Math.random() * 3, color });
  }
}

function render() {
  const g = state.game;
  if (!g) return;
  resizeCanvas();
  const skin = skinFor(state.locker);
  ctx.setTransform(canvas.width / WORLD_W, 0, 0, canvas.height / VIEW_H, 0, 0);
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  drawBackground(g);
  for (const p of g.platforms) drawPlatform(g, p);
  drawShards(g);
  drawRipples(g, skin);
  drawTrail(skin);
  drawHopper(g, skin);
  drawParticles();
  // wind indicator
  if (Math.abs(g.wind) > 8) {
    ctx.fillStyle = "rgba(236, 227, 204, 0.7)";
    ctx.font = "10px Menlo, monospace";
    ctx.fillText((g.wind > 0 ? "WIND ▶ " : "◀ WIND ") + Math.round(Math.abs(g.wind)), WORLD_W / 2 - 30, 16);
  }
  // altitude progress bar on right rail
  if (g.goal > 0) {
    const frac = Math.min(1, g.altitude / g.goal);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(WORLD_W - 11, 20, 6, VIEW_H - 40);
    ctx.fillStyle = "#e0a43a";
    const hgt = (VIEW_H - 40) * frac;
    ctx.fillRect(WORLD_W - 11, 20 + (VIEW_H - 40) - hgt, 6, hgt);
  }
  ctx.restore();
}

// ---------- loop ----------
let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const g = state.game;
  if (g) {
    const dir = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0) + state.pointer;
    setInput(g, Math.max(-1, Math.min(1, dir)));
    if (g.status === "playing") {
      acc += dt;
      let guard = 0;
      while (acc >= FIXED_DT && guard++ < 12) {
        const ev = stepGame(g, FIXED_DT);
        handleEvents(g, ev);
        acc -= FIXED_DT;
      }
    }
    // visual particles
    for (const p of state.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 200 * dt;
      p.life -= dt * 1.8;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    for (const t of state.trail) {
      t.y += 30 * dt;
      t.life -= dt * 2.2;
    }
    state.trail = state.trail.filter((t) => t.life > 0);
    if (g.status === "playing" && Math.random() < 0.8) {
      state.trail.push({ x: g.hopper.x + (Math.random() - 0.5) * 8, y: sy(g, g.hopper.y) + 2, life: 1 });
    }
    state.shake = Math.max(0, state.shake - dt * 30);
    if (g.status !== "playing") finishRun(g);
    render();
    updateStats();
  }
  requestAnimationFrame(frame);
}

function handleEvents(g, ev) {
  for (const e of ev) {
    if (e.type === "bounce") audio.play("drop-d-pluck", { step: g.bounces % 5 });
    else if (e.type === "super") {
      audio.play("synth-chime", { step: 2 });
      state.shake = 5;
      burst(e.x, sy(g, e.y), "#f1cf82", 14, 140);
    } else if (e.type === "crumble") burst(e.x, sy(g, e.y), "#a4502e", 8, 70);
    else if (e.type === "shard") {
      audio.play("hardware-click", { step: 2 });
      burst(e.x, sy(g, e.y), "#8fe3d0", 8, 80);
    }
  }
}

// ---------- locker modal ----------
function drawPackPreview(cv, pack) {
  const c = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  c.fillStyle = "#0d0f0a";
  c.fillRect(0, 0, W, H);
  c.strokeStyle = pack.ripple;
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(W / 2, H - 14, 34, 7, 0, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = "#b9c2c9";
  c.fillRect(W / 2 - 40, H - 18, 80, 5);
  const grad = c.createLinearGradient(W / 2 - 16, 0, W / 2 + 16, 0);
  grad.addColorStop(0, pack.bodyDark);
  grad.addColorStop(0.5, pack.body);
  grad.addColorStop(1, pack.bodyDark);
  c.fillStyle = grad;
  c.fillRect(W / 2 - 15, 18, 30, 44);
  c.fillStyle = pack.trim;
  c.fillRect(W / 2 - 15, 28, 30, 4);
  c.fillRect(W / 2 - 15, 52, 30, 4);
  c.fillStyle = pack.glow;
  c.fillRect(W / 2 - 6, 36, 6, 4);
  c.strokeStyle = pack.trim;
  c.beginPath();
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = W / 2 + Math.sin(t * Math.PI * 6) * 7;
    const y = 62 + t * 8;
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.stroke();
}

function renderLockerModal() {
  const grid = $("pack-grid");
  grid.innerHTML = "";
  const l = state.locker;
  for (const p of PACKS) {
    const owned = ownsPack(l, p.id);
    const el = document.createElement("div");
    el.className = "pack" + (owned ? " owned" : "");
    const cv = document.createElement("canvas");
    cv.width = 140; cv.height = 90;
    drawPackPreview(cv, p);
    el.appendChild(cv);
    const h = document.createElement("h4");
    h.textContent = p.name;
    el.appendChild(h);
    const pr = document.createElement("div");
    pr.className = "price";
    pr.textContent = owned ? p.price + " · OWNED" : p.price;
    el.appendChild(pr);
    const d = document.createElement("p");
    d.textContent = p.blurb;
    el.appendChild(d);
    if (owned) {
      const slots = document.createElement("div");
      slots.className = "slots";
      for (const slot of ["theme", "trail", "badge"]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = slot.toUpperCase();
        if (l.equipped[slot] === p.id) b.classList.add("on");
        b.addEventListener("click", () => {
          state.locker = equipCosmetic(state.locker, slot, p.id);
          saveLocker(state.locker);
          renderLockerModal();
          renderLockerCard();
          audio.play("hardware-click");
        });
        slots.appendChild(b);
      }
      el.appendChild(slots);
    } else {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "unlock";
      b.textContent = "PREVIEW UNLOCK · " + p.price;
      b.addEventListener("click", () => {
        state.locker = unlockPack(state.locker, p.id);
        state.locker = equipCosmetic(state.locker, "theme", p.id);
        saveLocker(state.locker);
        renderLockerModal();
        renderLockerCard();
        audio.play("synth-chime", { step: 1 });
      });
      el.appendChild(b);
    }
    grid.appendChild(el);
  }
  const aa = $("all-access");
  const ownedAll = l.owned.includes(ALL_ACCESS.id);
  aa.innerHTML = "<div><strong>" + ALL_ACCESS.name + "</strong> · " + ALL_ACCESS.price + "<br><span class='hint'>" + ALL_ACCESS.blurb + "</span></div>";
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = ownedAll ? "OWNED" : "PREVIEW UNLOCK · " + ALL_ACCESS.price;
  b.disabled = ownedAll;
  b.addEventListener("click", () => {
    state.locker = unlockPack(state.locker, ALL_ACCESS.id);
    saveLocker(state.locker);
    renderLockerModal();
    renderLockerCard();
  });
  aa.appendChild(b);
}

function openLocker() {
  state.locker = loadLocker();
  renderLockerModal();
  $("locker-modal").hidden = false;
}
function closeLocker() { $("locker-modal").hidden = true; }

// ---------- input ----------
function bindHold(el, side) {
  const on = (e) => { e.preventDefault(); state.keys[side] = true; el.classList.add("held"); };
  const off = () => { state.keys[side] = false; el.classList.remove("held"); };
  el.addEventListener("pointerdown", on);
  el.addEventListener("pointerup", off);
  el.addEventListener("pointercancel", off);
  el.addEventListener("pointerleave", off);
}

function bind() {
  for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => startMode(b.dataset.mode));
  $("btn-restart").addEventListener("click", () => newGame());
  bindHold($("btn-left"), "left");
  bindHold($("btn-right"), "right");
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    const r = canvas.getBoundingClientRect();
    state.pointer = e.clientX - r.left < r.width / 2 ? -1 : 1;
  });
  const release = () => { state.pointer = 0; };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointermove", (e) => {
    if (!state.pointer) return;
    const r = canvas.getBoundingClientRect();
    state.pointer = e.clientX - r.left < r.width / 2 ? -1 : 1;
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") { state.keys.left = true; e.preventDefault(); }
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") { state.keys.right = true; e.preventDefault(); }
    if (e.key === "r" || e.key === "R") newGame();
    if (e.key === "Escape") closeLocker();
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") state.keys.left = false;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") state.keys.right = false;
  });
  $("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
  $("btn-locker").addEventListener("click", openLocker);
  $("btn-locker-open").addEventListener("click", openLocker);
  $("btn-locker-close").addEventListener("click", closeLocker);
  $("locker-modal").addEventListener("click", (e) => { if (e.target === $("locker-modal")) closeLocker(); });
  $("btn-share").addEventListener("click", async () => {
    const text = state.lastShare || $("share-card").textContent;
    try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch {}
  });
  window.addEventListener("resize", () => { resizeCanvas(); render(); });
  window.addEventListener("storage", (e) => {
    if (e.key === LOCKER_KEY) { state.locker = loadLocker(); renderLockerCard(); }
  });
}

function syncMute() {
  const m = audio.isMuted();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}

async function stageDemo() {
  state.demo = true;
  state.mode = "campaign";
  state.altitudeId = 3;
  state.game = startCampaign(3);
  hideBanner();
  refreshHud();
    // Drive the pilot, then pause on a frame where the hopper is clearly inside the shaft
    // (away from the side rails), airborne, with a landing ripple under it.
    const B = await import("./shared/bounce.mjs");
    const g = state.game;
    let steps = 0;
    while (g.status === "playing" && g.altitude < 1250 && steps++ < 20000) {
      B.setInput(g, B.botSteer(g));
      handleEvents(g, B.stepGame(g, FIXED_DT));
    }
    let best = null;
    for (let i = 0; i < 900 && g.status === "playing"; i++) {
      B.setInput(g, B.botSteer(g));
      handleEvents(g, B.stepGame(g, FIXED_DT));
      const centered = g.hopper.x > 80 && g.hopper.x < 280;
      const screenY = VIEW_H - (g.hopper.y - g.camY);
      if (centered && screenY > 150 && screenY < 420 && g.ripples.length) { best = i; break; }
    }
    void best;
    if (!g.ripples.length) g.ripples.push({ x: g.hopper.x, y: g.hopper.y - 30, t: 0.15, super: false });
    render();
    updateStats();
    return { altitude: g.altitude, status: g.status };
}

window.__SPIREBOUNCE__ = { stageDemo, state, newGame, openLocker };
window.__FORGE_SMOKE__ = () => {
  try {
    const g = state.game;
    return { ok: Boolean(g && g.platforms.length > 3 && document.getElementById("shaft")), platforms: g ? g.platforms.length : -1, status: g ? g.status : "none" };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
};

async function boot() {
  loadProgress();
  syncMute();
  resizeCanvas();
  bind();
  const bootRes = await api("./api/state");
  if (bootRes.ok && bootRes.data) {
    if (Number.isInteger(bootRes.data.revision)) state.revision = bootRes.data.revision;
    if (Array.isArray(bootRes.data.levels)) {
      for (const lv of bootRes.data.levels) state.stars[lv.levelId] = Math.max(state.stars[lv.levelId] || 0, lv.stars || 0);
    }
  }
  startMode("campaign");
  resizeCanvas();
  requestAnimationFrame(frame);
}

boot();
