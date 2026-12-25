import {
  WORLD_W, BASE_W, FLOOR_H, BUILDINGS, FIXED_DT,
  startCampaign, startDaily, startEndless, stepGame, dropGirder, moverX,
  windSway, windStrength, craneSpeed, starsFor, dailyStars, buildShareCard, utcDateKey
} from "./shared/stack.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "stacktower_muted", masterGain: 0.5 });
const canvas = $("sky");
const ctx = canvas.getContext("2d");

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const state = {
  mode: "campaign",
  buildingId: 1,
  game: null,
  revision: 0,
  stars: {},
  dailyStreak: LS.get("stacktower_daily_streak", 0),
  endlessBest: LS.get("stacktower_endless_best", 0),
  dailyBest: LS.get("stacktower_daily_best", {}),
  particles: [],
  flashes: [],
  floaters: [],
  shake: 0,
  flashT: 0,
  camera: 0,
  submitted: false,
  startedAt: 0,
  lastShare: "",
  demo: false
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

function sfx(kind, step = 0) {
  try {
    if (kind === "perfect") audio.play("synth-chime", { step: Math.min(3, step) });
    else if (kind === "slice") audio.play("hardware-click");
    else if (kind === "miss") audio.play("alarm-buzz");
    else audio.play("drop-d-pluck", { step });
  } catch {}
}

// ---------- game flow ----------
function newGame() {
  state.particles = [];
  state.flashes = [];
  state.floaters = [];
  state.shake = 0;
  state.submitted = false;
  state.startedAt = performance.now();
  state.camera = 0;
  if (state.mode === "campaign") state.game = startCampaign(state.buildingId);
  else if (state.mode === "daily") state.game = startDaily(utcDateKey());
  else state.game = startEndless("skyline");
  hideBanner();
  syncHud();
}

function unlocked(id) {
  if (id === 1) return true;
  return (state.stars["building:" + (id - 1)] || 0) > 0 || LS.get("stacktower_unlock_all", false);
}

function renderBuildingList() {
  const ol = $("building-list");
  ol.innerHTML = "";
  for (const b of BUILDINGS) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    const st = state.stars["building:" + b.id] || 0;
    const open = unlocked(b.id);
    btn.className = (b.id === state.buildingId && state.mode === "campaign" ? "active " : "") + (open ? "" : "locked");
    btn.innerHTML = '<span class="num">0' + b.id + '</span><span>' + b.name + '<small>TARGET ' + b.target + ' FLOORS</small></span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    btn.addEventListener("click", () => {
      if (!open) { floatText("LOCKED · TOP OUT 0" + (b.id - 1), "#e88c51"); return; }
      state.buildingId = b.id;
      state.mode = "campaign";
      setModeButtons();
      newGame();
      renderBuildingList();
    });
    li.appendChild(btn);
    ol.appendChild(li);
  }
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("building-list").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "campaign" ? "ARCHITECTURAL CAMPAIGN" : state.mode === "daily" ? "UTC DAILY TOWER" : "ENDLESS SKYLINE";
}

function startMode(mode) {
  state.mode = mode;
  setModeButtons();
  newGame();
  renderBuildingList();
  if (mode === "daily") {
    const d = utcDateKey();
    $("daily-date").textContent = d;
    $("daily-target").textContent = "TARGET " + state.game.target + " FLOORS";
    $("daily-streak").textContent = "STREAK " + state.dailyStreak;
  }
  if (mode === "endless") $("endless-best").textContent = "BEST " + state.endlessBest + " FLOORS";
}

function drop() {
  const g = state.game;
  if (!g) return;
  if (g.status !== "playing") { newGame(); return; }
  state.demo = false;
  const r = dropGirder(g);
  if (!r.ok) return;
  handleEvent(r);
  syncHud();
  if (g.status !== "playing") finish();
}

function floorScreenY(index, cam) {
  // index 0 = foundation. returns top y of that floor in canvas px (set by layout)
  return L.groundY - (index + 1) * L.floorPx + cam;
}

function handleEvent(r) {
  const g = state.game;
  const f = g.floors[g.floors.length - 1];
  if (r.type === "perfect" || r.type === "widen") {
    state.flashT = 0.35;
    state.flashes.push({ index: g.floors.length - 1, t: 0.6 });
    floatText(r.type === "widen" ? "WIDENED +" + Math.round(r.widened) : "PERFECT ×" + r.streak, "#ffb703");
    burst(f.x, f.w, g.floors.length - 1, "#ffb703", 14);
    sfx("perfect", r.streak || 0);
  } else if (r.type === "slice") {
    state.shake = 0.25;
    floatText("SHEARED −" + Math.round(r.cut), "#e88c51");
    const dx = r.side === "left" ? f.x - r.cut : f.x + f.w;
    burst(dx, r.cut, g.floors.length - 1, "#ffd27a", 18);
    sfx("slice");
  } else if (r.type === "miss") {
    state.shake = 0.6;
    floatText("MISSED", "#ff6b4a");
    sfx("miss");
  }
}

function burst(x, w, index, color, n) {
  for (let i = 0; i < n; i++) {
    state.particles.push({
      x: x + Math.random() * Math.max(2, w),
      index,
      vx: (Math.random() - 0.5) * 220,
      vy: -Math.random() * 200 - 40,
      life: 0.4 + Math.random() * 0.4,
      color
    });
  }
}

function floatText(text, color) {
  // One callout at a time, parked in the open sky left of the crane path so it never covers the tower.
  state.floaters = [{ text, color, t: 1.1 }];
}

async function finish() {
  const g = state.game;
  if (state.submitted) return;
  state.submitted = true;
  const won = g.status === "won";
  let stars = 0;
  if (g.mode === "campaign") stars = starsFor(g);
  if (g.mode === "daily") stars = dailyStars(g);
  if (g.mode === "endless") {
    if (g.height > state.endlessBest) { state.endlessBest = g.height; LS.set("stacktower_endless_best", g.height); }
    $("endless-best").textContent = "BEST " + state.endlessBest + " FLOORS";
  }
  if (g.mode === "daily") {
    const d = utcDateKey();
    state.lastShare = buildShareCard(g, d);
    $("share-card").textContent = state.lastShare;
    if (won) {
      const last = LS.get("stacktower_daily_last", "");
      if (last !== d) {
        const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        state.dailyStreak = last === y ? state.dailyStreak + 1 : 1;
        LS.set("stacktower_daily_last", d);
        LS.set("stacktower_daily_streak", state.dailyStreak);
      }
    }
    $("daily-streak").textContent = "STREAK " + state.dailyStreak;
  }
  const title = won ? "TOPPED OUT" : g.mode === "campaign" || g.mode === "daily" ? "COLLAPSED" : "SKYLINE ENDS";
  const sub = "FLOORS " + g.height + (g.target ? " / " + g.target : "") + " · SCORE " + g.score + (stars ? " · " + "★".repeat(stars) : "");
  showBanner(title, sub + " — TAP TO REBUILD");

  const body = {
    expectedRevision: state.revision,
    mode: g.mode,
    buildingId: state.buildingId,
    score: g.score,
    floors: g.height,
    stars,
    won,
    date: utcDateKey(),
    shareCard: state.lastShare,
    timeMs: Math.round(performance.now() - state.startedAt)
  };
  let res = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 409 && res.data && Number.isInteger(res.data.currentRevision)) {
    body.expectedRevision = res.data.currentRevision;
    res = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  if (res.ok && Number.isInteger(res.data.revision)) {
    state.revision = res.data.revision;
    if (res.data.state && Array.isArray(res.data.state.levels)) {
      for (const lv of res.data.state.levels) state.stars[lv.levelId] = lv.stars || 0;
    }
    renderBuildingList();
  } else if (g.mode === "campaign" && won) {
    state.stars["building:" + state.buildingId] = Math.max(state.stars["building:" + state.buildingId] || 0, stars);
    renderBuildingList();
  }
}

function showBanner(title, sub) {
  const b = $("banner");
  b.hidden = false;
  b.innerHTML = "<strong>" + title + "</strong><span>" + sub + "</span>";
}
function hideBanner() { $("banner").hidden = true; }

function syncHud() {
  const g = state.game;
  if (!g) return;
  $("stat-score").textContent = g.score;
  $("stat-floors").textContent = g.height;
  $("stat-perfect").textContent = g.perfects;
  const best = g.mode === "endless" ? state.endlessBest : g.mode === "daily" ? (state.dailyBest[utcDateKey()] || 0) : (state.stars["building:" + state.buildingId] || 0);
  $("stat-best").textContent = g.mode === "campaign" ? "★".repeat(best) + "☆".repeat(3 - best) : best;
  $("floor-readout").textContent = "FLOOR " + g.height + (g.target ? " / " + g.target : "");
  $("crane-readout").textContent = "CRANE " + Math.round(craneSpeed(g)) + " u/s";
  const lamps = $("streak-lamps").children;
  const lit = Math.min(3, g.perfectStreak);
  for (let i = 0; i < lamps.length; i++) lamps[i].classList.toggle("on", i < lit);
  $("streak-hint").textContent = g.perfectStreak >= 3 ? "Streak live — every perfect widens the beam." : (3 - g.perfectStreak) + " more perfect" + (3 - g.perfectStreak === 1 ? "" : "s") + " to widen the beam.";
  const goal = g.target || Math.max(10, g.height + 1);
  $("goal-label").textContent = g.target ? "TARGET HEIGHT" : "SKYLINE HEIGHT";
  $("goal-fill").style.width = Math.min(100, (g.height / goal) * 100) + "%";
  $("goal-text").textContent = g.target ? g.height + " / " + g.target : g.height + " FLOORS";
  const spec = g.spec;
  if (g.mode === "campaign") {
    $("mode-kicker").textContent = "BUILDING 0" + spec.id + " · " + String(spec.style).toUpperCase();
    $("mode-title").textContent = spec.name;
  } else if (g.mode === "daily") {
    $("mode-kicker").textContent = "UTC DAILY · " + spec.date;
    $("mode-title").textContent = "Daily Tower";
  } else {
    $("mode-kicker").textContent = "ENDLESS · NO TARGET";
    $("mode-title").textContent = "Endless Skyline";
  }
  $("mode-brief").textContent = spec.brief;
}

// ---------- layout & rendering ----------
const L = { w: 480, h: 600, scale: 1, groundY: 540, floorPx: 24, ox: 0 };

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(200, rect.width);
  const cssH = Math.max(200, rect.height);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  L.w = cssW; L.h = cssH;
  // world units -> px: fit WORLD_W across ~86% of width
  L.scale = (cssW * 0.86) / WORLD_W;
  L.ox = (cssW - WORLD_W * L.scale) / 2;
  L.floorPx = Math.max(12, FLOOR_H * L.scale * 0.92);
  // Short canvases: slim the floor height just enough that the first ~18 floors + crane fit above the site slab.
  const fitFloor = (L.groundY - 8) / 21.5;
  if (fitFloor >= 13) L.floorPx = Math.min(L.floorPx, fitFloor);
  L.groundY = cssH - Math.max(46, cssH * 0.1);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const wx = (x) => L.ox + x * L.scale;

function drawSky(g) {
  const grd = ctx.createLinearGradient(0, 0, 0, L.h);
  grd.addColorStop(0, "#0f1826");
  grd.addColorStop(0.45, "#2a2c44");
  grd.addColorStop(0.75, "#8a4f4a");
  grd.addColorStop(1, "#e88c51");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, L.w, L.h);
  // sun
  const sx = L.w * 0.72, sy = L.groundY - L.h * 0.08;
  const sun = ctx.createRadialGradient(sx, sy, 4, sx, sy, L.w * 0.28);
  sun.addColorStop(0, "rgba(255, 214, 140, 0.95)");
  sun.addColorStop(0.25, "rgba(255, 183, 3, 0.45)");
  sun.addColorStop(1, "rgba(232, 140, 81, 0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, L.w, L.h);
  ctx.fillStyle = "#ffd58a";
  ctx.beginPath(); ctx.arc(sx, sy, L.w * 0.055, 0, Math.PI * 2); ctx.fill();
  // haze bands
  ctx.fillStyle = "rgba(255, 200, 150, 0.08)";
  for (let i = 0; i < 4; i++) ctx.fillRect(0, L.groundY - 30 - i * 26, L.w, 2);
  // distant skyline silhouettes (parallax with camera)
  const par = state.camera * 0.25;
  drawSkyline(L.groundY + par * 0.3, "rgba(38, 34, 52, 0.75)", 0.55, 7, 0);
  drawSkyline(L.groundY + par * 0.6, "rgba(22, 22, 36, 0.9)", 0.85, 13, 40);
  // wind streaks
  const ws = windStrength(g);
  ctx.strokeStyle = "rgba(255, 226, 190, " + (0.12 + Math.abs(ws) * 0.25) + ")";
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const y = 40 + i * (L.h * 0.07) + Math.sin(g.t * 0.7 + i) * 4;
    const len = 30 + Math.abs(ws) * 60;
    const x = ((g.t * (40 + ws * 80) + i * 97) % (L.w + 120)) - 60;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len * Math.sign(ws || 1), y - 2); ctx.stroke();
  }
}

function drawSkyline(baseY, color, scale, seed, off) {
  ctx.fillStyle = color;
  let x = -10;
  let s = seed;
  while (x < L.w + 10) {
    s = (s * 9301 + 49297) % 233280;
    const r = s / 233280;
    const w = (22 + r * 40) * scale * (L.w / 480) * 1.4;
    s = (s * 9301 + 49297) % 233280;
    const h = (40 + (s / 233280) * 150) * scale * (L.h / 600);
    ctx.fillRect(x, baseY - h, w, h + 80);
    if (r > 0.7) ctx.fillRect(x + w * 0.4, baseY - h - 14 * scale, 2, 14 * scale);
    x += w + 3 + off * 0.02;
  }
}

function girderPath(x, y, w, h) {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
}

function drawGirder(px, py, pw, ph, floor, style, opts = {}) {
  // Brushed steel I-beam: top flange, web with rivets, bottom flange.
  const steel = ctx.createLinearGradient(0, py, 0, py + ph);
  steel.addColorStop(0, "#f4f7fa");
  steel.addColorStop(0.22, "#dce3ec");
  steel.addColorStop(0.5, "#b7c2d0");
  steel.addColorStop(0.78, "#dce3ec");
  steel.addColorStop(1, "#8d9aab");
  ctx.fillStyle = steel;
  girderPath(px, py, pw, ph);
  ctx.fill();
  // brushed streaks
  ctx.save();
  ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  for (let i = 0; i < pw; i += 7) {
    ctx.beginPath(); ctx.moveTo(px + i, py); ctx.lineTo(px + i + 3, py + ph); ctx.stroke();
  }
  ctx.restore();
  const flange = Math.max(2, ph * 0.2);
  ctx.fillStyle = "rgba(15, 24, 38, 0.35)";
  ctx.fillRect(px, py + flange, pw, 1);
  ctx.fillRect(px, py + ph - flange - 1, pw, 1);
  ctx.strokeStyle = "#5d6a7b";
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

  if (floor && floor.perfect) {
    ctx.fillStyle = "rgba(255, 183, 3, 0.22)";
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = "#ffb703";
    ctx.fillRect(px, py + ph - 2, pw, 2);
  }
  if (floor && floor.kind === "widened") {
    ctx.strokeStyle = "#ffb703";
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
  }

  // architectural detailing per building style
  if (!opts.moving && pw > 18) {
    const inset = 5;
    if (style === "atrium" || style === "spire") {
      ctx.fillStyle = "rgba(255, 196, 120, 0.85)";
      const n = Math.max(2, Math.floor(pw / 16));
      const gw = (pw - inset * 2) / n;
      for (let i = 0; i < n; i++) {
        const lit = ((i * 7 + (floor ? floor.seed || 0 : 0)) % 3) !== 0;
        ctx.fillStyle = lit ? "rgba(255, 190, 110, 0.9)" : "rgba(40, 52, 72, 0.85)";
        ctx.fillRect(px + inset + i * gw + 1.5, py + flange + 1.5, gw - 3, ph - flange * 2 - 3);
      }
      ctx.strokeStyle = "rgba(220, 227, 236, 0.7)";
      for (let i = 1; i < n; i++) {
        ctx.beginPath(); ctx.moveTo(px + inset + i * gw, py + flange); ctx.lineTo(px + inset + i * gw, py + ph - flange); ctx.stroke();
      }
    } else if (style === "foundry" || style === "loft") {
      ctx.fillStyle = "#6b7889";
      for (let rx = px + 6; rx < px + pw - 4; rx += 12) {
        ctx.beginPath(); ctx.arc(rx, py + flange * 0.5, 1.3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(rx, py + ph - flange * 0.5, 1.3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "rgba(255, 176, 92, 0.8)";
      const n = Math.max(1, Math.floor(pw / 26));
      const gw = (pw - inset * 2) / n;
      for (let i = 0; i < n; i++) ctx.fillRect(px + inset + i * gw + gw * 0.25, py + flange + 2, gw * 0.5, ph - flange * 2 - 4);
    } else {
      // cantilever / crown: diagonal cross bracing
      ctx.strokeStyle = "rgba(70, 82, 100, 0.8)";
      const n = Math.max(1, Math.floor(pw / 22));
      const gw = pw / n;
      for (let i = 0; i < n; i++) {
        ctx.beginPath(); ctx.moveTo(px + i * gw, py + ph - 2); ctx.lineTo(px + (i + 1) * gw, py + 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px + i * gw, py + 2); ctx.lineTo(px + (i + 1) * gw, py + ph - 2); ctx.stroke();
      }
    }
  }
  if (opts.moving) {
    ctx.strokeStyle = "#ffb703";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px - 1, py - 1, pw + 2, ph + 2);
  }
}

function drawFoundation(g) {
  const y = L.groundY + state.camera;
  // street / site slab
  ctx.fillStyle = "#141a24";
  ctx.fillRect(0, y, L.w, L.h - y + 4);
  ctx.fillStyle = "#e88c51";
  ctx.fillRect(0, y, L.w, 2);
  // hazard stripes on site hoarding
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y + 8, L.w, 8); ctx.clip();
  for (let x = -20; x < L.w + 20; x += 16) {
    ctx.fillStyle = ((x / 16) & 1) ? "#ffb703" : "#1a1f2a";
    ctx.beginPath(); ctx.moveTo(x, y + 16); ctx.lineTo(x + 8, y + 8); ctx.lineTo(x + 16, y + 8); ctx.lineTo(x + 8, y + 16); ctx.fill();
  }
  ctx.restore();
  // podium
  const f = g.floors[0];
  const px = wx(f.x) - 10, pw = f.w * L.scale + 20;
  ctx.fillStyle = "#2a3444";
  ctx.fillRect(px, y - L.floorPx, pw, L.floorPx);
  ctx.fillStyle = "#dce3ec";
  ctx.fillRect(px, y - L.floorPx, pw, 3);
  ctx.fillStyle = "rgba(255, 183, 3, 0.8)";
  ctx.font = "bold " + Math.max(8, L.floorPx * 0.42) + "px monospace";
  ctx.textAlign = "center";
  ctx.fillText("STACKTOWER SITE", px + pw / 2, y - L.floorPx * 0.32);
}

function drawCrane(g) {
  if (!g.mover) return;
  const idx = g.floors.length; // floor being placed sits above top
  const topY = floorScreenY(idx, state.camera);
  const beamY = topY - L.floorPx * 1.6;
  if (beamY < -40) return;
  // mast on right edge
  const mastX = L.w - 14;
  ctx.fillStyle = "#c8552b";
  ctx.fillRect(mastX, beamY - 26, 6, L.h - beamY + 26);
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  for (let y = beamY - 20; y < L.h; y += 14) ctx.fillRect(mastX, y, 6, 2);
  // jib
  ctx.fillStyle = "#e06a36";
  ctx.fillRect(0, beamY - 26, L.w, 6);
  ctx.strokeStyle = "rgba(20, 20, 30, 0.6)";
  ctx.lineWidth = 1;
  for (let x = 0; x < L.w; x += 18) {
    ctx.beginPath(); ctx.moveTo(x, beamY - 20); ctx.lineTo(x + 9, beamY - 26); ctx.lineTo(x + 18, beamY - 20); ctx.stroke();
  }
  const mx = moverX(g);
  const px = wx(mx), pw = g.mover.w * L.scale;
  const cx = px + pw / 2;
  // trolley
  const railX = wx(g.mover.x) + pw / 2;
  ctx.fillStyle = "#ffb703";
  ctx.fillRect(railX - 9, beamY - 22, 18, 6);
  // cables to girder (sway visible as cable angle)
  ctx.strokeStyle = "#dce3ec";
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(railX, beamY - 16); ctx.lineTo(px + pw * 0.18, topY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(railX, beamY - 16); ctx.lineTo(px + pw * 0.82, topY); ctx.stroke();
  // alignment guide
  const top = g.floors[g.floors.length - 1];
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = "rgba(255, 183, 3, 0.35)";
  ctx.beginPath(); ctx.moveTo(wx(top.x), topY + L.floorPx); ctx.lineTo(wx(top.x), floorScreenY(idx - 1, state.camera)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(wx(top.x + top.w), topY + L.floorPx); ctx.lineTo(wx(top.x + top.w), floorScreenY(idx - 1, state.camera)); ctx.stroke();
  ctx.setLineDash([]);
  drawGirder(px, topY, pw, L.floorPx - 2, null, g.spec.style, { moving: true });
  void cx;
}

function drawDebris(g) {
  for (const d of g.debris) {
    const idx = d.floor;
    const y0 = floorScreenY(idx, state.camera);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, d.life));
    ctx.translate(wx(d.x + d.w / 2), y0 + d.y * L.scale * 0.6 + L.floorPx / 2);
    ctx.rotate(d.rot);
    drawGirder(-d.w * L.scale / 2, -L.floorPx / 2, Math.max(2, d.w * L.scale), L.floorPx - 2, null, g.spec.style, {});
    // sheared hot edge
    ctx.fillStyle = "#ff8a3d";
    ctx.fillRect(-d.w * L.scale / 2, -L.floorPx / 2, 2, L.floorPx - 2);
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of state.particles) {
    const y = floorScreenY(p.index, state.camera) + L.floorPx;
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    ctx.fillStyle = p.color;
    ctx.fillRect(wx(p.x) + p.sx, y + p.sy, 2.5, 2.5);
  }
  ctx.globalAlpha = 1;
}

function render() {
  const g = state.game;
  if (!g) return;
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 8 * state.shake, (Math.random() - 0.5) * 6 * state.shake);
  drawSky(g);

  // camera: keep the active floor around 42% from top once tower grows
  // Keep the foundation on screen until the tower + crane no longer fit; then follow the top.
  const towerPx = (g.floors.length + 3.4) * L.floorPx;
  const room = L.groundY - 8;
  const targetCam = Math.max(0, towerPx - room);
  state.camera += (targetCam - state.camera) * 0.12;

  drawFoundation(g);
  const style = g.spec.style;
  for (let i = 1; i < g.floors.length; i++) {
    const f = g.floors[i];
    const y = floorScreenY(i, state.camera);
    if (y > L.h + 20 || y < -60) continue;
    // cantilever style: slight slab lips
    if (style === "cantilever" && i % 3 === 0) {
      ctx.fillStyle = "#9aa7b8";
      ctx.fillRect(wx(f.x) - 6, y + L.floorPx - 5, f.w * L.scale + 12, 3);
    }
    drawGirder(wx(f.x), y, f.w * L.scale, L.floorPx - 2, { ...f, seed: i }, style);
    const fl = state.flashes.find((q) => q.index === i);
    if (fl) {
      ctx.fillStyle = "rgba(255, 183, 3, " + Math.max(0, fl.t) * 0.8 + ")";
      ctx.fillRect(wx(f.x) - 4, y - 3, f.w * L.scale + 8, L.floorPx + 4);
    }
  }
  // crown on win
  if (g.status === "won") {
    const top = g.floors[g.floors.length - 1];
    const y = floorScreenY(g.floors.length - 1, state.camera);
    ctx.fillStyle = "#ffb703";
    ctx.beginPath();
    ctx.moveTo(wx(top.x + top.w / 2) - 10, y);
    ctx.lineTo(wx(top.x + top.w / 2), y - 26);
    ctx.lineTo(wx(top.x + top.w / 2) + 10, y);
    ctx.fill();
  }
  drawCrane(g);
  drawDebris(g);
  drawParticles();

  // floater texts
  ctx.textAlign = "center";
  state.floaters.forEach((f, i) => {
    ctx.globalAlpha = Math.max(0, Math.min(1, f.t * 1.4));
    ctx.font = "bold " + Math.round(Math.max(16, L.w * 0.045)) + "px monospace";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(11, 17, 27, 0.8)";
    const y = L.h * 0.2 - (1.1 - f.t) * 14;
    const fx = L.w * 0.2;
    ctx.textAlign = "center";
    ctx.strokeText(f.text, fx, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, fx, y);
  });
  ctx.globalAlpha = 1;

  // perfect flash vignette
  if (state.flashT > 0) {
    ctx.fillStyle = "rgba(255, 183, 3, " + state.flashT * 0.18 + ")";
    ctx.fillRect(0, 0, L.w, L.h);
  }

  // height ruler on left
  ctx.fillStyle = "rgba(220, 227, 236, 0.55)";
  ctx.font = "9px monospace";
  ctx.textAlign = "left";
  for (let i = 5; i <= Math.max(10, g.floors.length + 4); i += 5) {
    const y = floorScreenY(i, state.camera) + L.floorPx;
    if (y < 10 || y > L.h - 10) continue;
    ctx.fillRect(4, y, 8, 1);
    ctx.fillText(String(i), 15, y + 3);
  }
  if (g.target) {
    const y = floorScreenY(g.target, state.camera);
    if (y > 10 && y < L.h) {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "rgba(255, 183, 3, 0.7)";
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(L.w, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffb703";
      ctx.textAlign = "right";
      ctx.fillText("TARGET " + g.target, L.w - 22, y - 4);
    }
  }
  ctx.restore();

  const ws = windStrength(g);
  $("wind-needle").style.left = 50 + ws * 46 + "%";
  $("wind-readout").textContent = "WIND " + (ws > 0.15 ? "▸" : ws < -0.15 ? "◂" : "·") + " " + Math.round(Math.abs(ws) * 100) + "%";
}

// demo autopilot for screenshots: builds a tower with some slices and perfect streaks
function stageDemo() {
  state.demo = true;
  state.mode = "campaign";
  state.buildingId = 4;
  setModeButtons();
  state.game = startCampaign(4);
  const g = state.game;
  const plan = ["p", "s", "p", "p", "p", "w", "s", "p", "p", "p", "w", "p", "p", "s"];
  for (const step of plan) {
    if (g.status !== "playing") break;
    let guard = 0;
    while (guard++ < 3000) {
      const top = g.floors[g.floors.length - 1];
      const d = moverX(g) - top.x;
      if (step === "s" ? d > 9 && d < 15 : Math.abs(d) < 1.2) break;
      stepGame(g, FIXED_DT);
    }
    const r = dropGirder(g);
    if (r.ok && r.type !== "miss") handleEvent(r);
  }
  // park the moving girder mid-swing with visible sway
  for (let k = 0; k < 40; k++) stepGame(g, FIXED_DT);
  state.flashT = 0;
  state.floaters = [{ text: "SHEARED −9", color: "#ffb703", t: 1.1 }];
  hideBanner();
  syncHud();
  renderBuildingList();
  for (let i = 0; i < 30; i++) updateFx(1 / 60);
  const top = g.floors[g.floors.length - 1];
  burst(top.x + top.w, 6, g.floors.length - 1, "#ffd27a", 16);
  burst(top.x + top.w + 4, 10, g.floors.length - 2, "#ffb703", 8);
  for (const p of state.particles) { p.sx = (p.sx || 0) + p.vx * 0.08; p.sy = (p.sy || 0) + p.vy * 0.08; }
  state.camera = Math.max(0, L.h * 0.40 - (L.groundY - (g.floors.length + 1) * L.floorPx));
  render();
}

function updateFx(dt) {
  const g = state.game;
  state.shake = Math.max(0, state.shake - dt);
  state.flashT = Math.max(0, state.flashT - dt);
  for (const f of state.flashes) f.t -= dt * 1.4;
  state.flashes = state.flashes.filter((f) => f.t > 0);
  for (const f of state.floaters) f.t -= dt;
  state.floaters = state.floaters.filter((f) => f.t > 0);
  for (const p of state.particles) {
    p.sx = (p.sx || 0) + p.vx * dt;
    p.sy = (p.sy || 0) + p.vy * dt;
    p.vy += 520 * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  void g;
}

let last = performance.now();
let acc = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const g = state.game;
  if (g) {
    if (!state.demo || true) {
      acc += dt;
      while (acc >= FIXED_DT) {
        stepGame(g, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    updateFx(dt);
    render();
  }
  requestAnimationFrame(loop);
}

function syncMute() {
  const muted = audio.isMuted();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
}

function bind() {
  document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => startMode(b.dataset.mode)));
  $("btn-drop").addEventListener("click", (e) => { e.stopPropagation(); drop(); });
  $("btn-restart").addEventListener("click", () => newGame());
  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); drop(); });
  $("banner").addEventListener("pointerdown", (e) => { e.preventDefault(); drop(); });
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.key === " " || e.key === "Enter") {
      if (e.target && e.target.tagName === "BUTTON" && e.target.id !== "btn-drop") return;
      e.preventDefault();
      if (!e.repeat) drop();
    }
    if (e.key === "r" || e.key === "R") newGame();
  });
  $("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
  $("btn-share").addEventListener("click", async () => {
    const text = state.lastShare || $("share-card").textContent;
    try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch {}
  });
  window.addEventListener("resize", () => { resizeCanvas(); render(); });
}

window.__STACKTOWER__ = { stageDemo, state, drop };
window.__FORGE_SMOKE__ = () => {
  try {
    stageDemo();
    const g = state.game;
    return { ok: Boolean(g && g.floors.length > 3 && document.getElementById("sky")), floors: g ? g.height : -1, status: g ? g.status : "none" };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
};

async function boot() {
  syncMute();
  resizeCanvas();
  bind();
  const bootRes = await api("./api/state");
  if (bootRes.ok && bootRes.data) {
    if (Number.isInteger(bootRes.data.revision)) state.revision = bootRes.data.revision;
    if (Array.isArray(bootRes.data.levels)) {
      for (const lv of bootRes.data.levels) state.stars[lv.levelId] = lv.stars || 0;
    }
    if (bootRes.data.daily && bootRes.data.daily.date) {
      $("daily-date").textContent = bootRes.data.daily.date;
    }
  }
  startMode("campaign");
  resizeCanvas();
  requestAnimationFrame(loop);
}

boot();
