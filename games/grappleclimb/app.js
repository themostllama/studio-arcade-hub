import {
  CAMPAIGN,
  DT,
  MAX_ROPE,
  PLAYER_R,
  SHAFT_W,
  WALL,
  buildShareCard,
  createRun,
  findOverheadAnchor,
  getCampaignShaft,
  getDailyShaft,
  getEndlessShaft,
  heightMeters,
  scoreRun,
  stepRun,
  utcDateKey
} from "./shared/climb.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "grappleclimb_muted", masterGain: 0.5 });

const state = {
  mode: "campaign",
  shaftId: 1,
  date: utcDateKey(),
  shaft: null,
  run: null,
  phase: "menu", // menu | play | over
  hold: false,
  log: [],
  lastLogged: 0,
  acc: 0,
  lastT: performance.now(),
  camY: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  particles: [],
  shake: 0,
  flash: 0,
  banner: null,
  submitted: false,
  shareCard: null
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  if (!res.ok && res.status !== 409) throw new Error("HTTP " + res.status + " " + path);
  return res.json();
}

function starsText(n) {
  return "★★★".slice(0, n) + "☆☆☆".slice(0, 3 - n);
}

function loadShaft() {
  if (state.mode === "daily") state.shaft = getDailyShaft(state.date);
  else if (state.mode === "endless") state.shaft = getEndlessShaft("ascent");
  else state.shaft = getCampaignShaft(state.shaftId);
  state.run = createRun(state.shaft);
  state.log = [];
  state.lastLogged = 0;
  state.hold = false;
  state.phase = "menu";
  state.submitted = false;
  state.particles = [];
  state.banner = null;
  state.camY = state.run.player.y;
  $("shaft-name").textContent = state.shaft.num + " " + state.shaft.name;
  $("shaft-brief").textContent = state.shaft.brief;
  $("par-label").textContent = state.shaft.mode === "endless" ? "NO SUMMIT" : "PAR " + state.shaft.par + "s";
  showOverlay("ready");
  renderShaftList();
}

function showOverlay(kind, scoring) {
  const ov = $("overlay");
  ov.classList.remove("hidden");
  const s = state.shaft;
  if (kind === "ready") {
    $("overlay-kicker").textContent = s.mode === "daily" ? "DAILY SHAFT · UTC " + s.date : s.mode === "endless" ? "ENDLESS ASCENT" : "SHAFT " + s.num;
    $("overlay-title").textContent = s.name.replace("DAILY SHAFT ", "");
    $("overlay-text").textContent = "Hold anywhere to fire the grapple at the nearest overhead bolt. The winch reels you in while you swing — release on the upswing to launch past the rising magma.";
    $("overlay-stars").textContent = "";
    $("btn-start").textContent = "START CLIMB";
  } else {
    const won = scoring.won;
    $("overlay-kicker").textContent = won ? (s.mode === "endless" ? "ASCENT OVER" : "SUMMIT REACHED") : "CAUGHT BY THE MAGMA";
    $("overlay-title").textContent = scoring.height + "m · " + scoring.time.toFixed(1) + "s";
    $("overlay-text").textContent = scoring.perfects + " perfect releases · best combo ×" + scoring.bestCombo + " · score " + scoring.score + (s.mode !== "endless" ? " · par " + s.par + "s" : "");
    $("overlay-stars").textContent = starsText(scoring.stars);
    $("btn-start").textContent = won && s.mode === "campaign" && s.id < 6 ? "NEXT SHAFT" : "CLIMB AGAIN";
  }
}

function startClimb() {
  if (state.phase === "over") {
    const sc = scoreRun(state.run);
    if (sc.won && state.mode === "campaign" && state.shaftId < 6) state.shaftId++;
    loadShaft();
  }
  state.phase = "play";
  $("overlay").classList.add("hidden");
  audio.unlock && audio.unlock();
}

function setHold(v) {
  if (state.phase === "menu" && v) startClimb();
  if (state.phase !== "play") { state.hold = false; return; }
  state.hold = v;
}

function recordHold() {
  const h = state.hold ? 1 : 0;
  if (h !== state.lastLogged) {
    state.log.push([state.run.tick, h]);
    state.lastLogged = h;
  }
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, color, r: 1.5 + Math.random() * 2.5 });
  }
}

function handleEvent(ev) {
  if (!ev) return;
  const p = state.run.player;
  if (ev.type === "latch") {
    audio.play && audio.play("hardware-click");
    const a = state.shaft.anchors[ev.anchor];
    if (a) burst(a.x, a.y, "#facc15", 8, 120);
  } else if (ev.type === "perfect") {
    audio.play && audio.play("synth-chime");
    burst(p.x, p.y, "#fde68a", 16, 220);
    state.banner = { text: "PERFECT RELEASE ×" + Math.max(1, state.run.combo), t: 0.9 };
  } else if (ev.type === "release") {
    audio.play && audio.play("drop-d-pluck");
  } else if (ev.type === "won") {
    audio.play && audio.play("synth-chime");
    finish();
  } else if (ev.type === "dead") {
    audio.play && audio.play("alarm-buzz");
    state.shake = 14;
    burst(p.x, p.y, "#ff5a1f", 30, 260);
    finish();
  }
}

async function finish() {
  state.phase = "over";
  state.hold = false;
  const scoring = scoreRun(state.run);
  showOverlay("over", scoring);
  if (state.submitted) return;
  state.submitted = true;
  try {
    const body = {
      expectedRevision: state.revision,
      mode: state.mode,
      shaftId: state.shaftId,
      date: state.mode === "daily" ? state.date : undefined,
      seed: "ascent",
      inputs: state.log
    };
    let res = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.error === "Conflict") {
      body.expectedRevision = res.currentRevision;
      res = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    }
    if (res.state) applyProgress(res);
    if (res.shareCard) {
      state.shareCard = res.shareCard;
      $("share-card").textContent = res.shareCard;
    } else if (state.mode === "daily") {
      state.shareCard = buildShareCard(state.date, scoring);
      $("share-card").textContent = state.shareCard;
    }
  } catch (err) {
    // offline/static fallback keeps local results
    if (state.mode === "daily") {
      state.shareCard = buildShareCard(state.date, scoring);
      $("share-card").textContent = state.shareCard;
    }
  }
}

function applyProgress(data) {
  state.revision = data.revision ?? state.revision;
  state.progress = {
    levels: data.levels || [],
    dailyRuns: data.dailyRuns || [],
    streak: (data.streak && (data.streak.current ?? data.streak.currentStreak)) ?? (typeof data.streak === "number" ? data.streak : 0),
    leaderboard: data.leaderboard || []
  };
  $("revision-pill").textContent = "REV " + state.revision;
  $("streak-pill").textContent = "STREAK " + state.progress.streak;
  renderShaftList();
  const board = $("board");
  board.innerHTML = "";
  for (const e of state.progress.leaderboard.slice(0, 6)) {
    const li = document.createElement("li");
    li.textContent = e.playerName + " · " + e.score + "m";
    board.appendChild(li);
  }
  if (!state.progress.leaderboard.length) {
    const li = document.createElement("li");
    li.textContent = "No ascents logged yet";
    board.appendChild(li);
  }
}

function renderShaftList() {
  const ol = $("shaft-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const prog = state.progress.levels.find((l) => l.levelId === "campaign:" + c.id);
    if (state.mode === "campaign" && c.id === state.shaftId) b.classList.add("active");
    b.innerHTML = '<span class="num">' + c.num + '</span><span class="nm">' + c.name + '</span><span class="st">' + starsText(prog ? prog.stars : 0) + "</span>";
    b.title = c.name + " — " + c.brief;
    b.addEventListener("click", () => {
      state.mode = "campaign";
      state.shaftId = c.id;
      syncModeButtons();
      loadShaft();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
  const best = state.progress.levels.find((l) => state.shaft && l.levelId === state.shaft.key);
  $("tel-best").textContent = best ? best.bestScore : "--";
}

function syncModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("campaign-panel").classList.toggle("hidden", state.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", state.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", state.mode !== "endless");
  $("daily-date").textContent = state.date;
}

async function loadProgress() {
  try {
    const data = await api("/api/state?date=" + state.date);
    applyProgress(data);
  } catch (err) {
    renderShaftList();
  }
}

// ---------- rendering ----------
let view = { w: 0, h: 0, scale: 1, ox: 0 };

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view.w = w;
  view.h = h;
  // Fit the shaft width, but never zoom out so far that the climber is tiny.
  // Frame the shaft so bolts, cable and climber read clearly on desktop and phone.
  view.scale = Math.min(w / (SHAFT_W + 70), h / 470);
  view.scale = Math.max(view.scale, Math.min((w - 8) / SHAFT_W, 1.6));
  view.ox = (w - SHAFT_W * view.scale) / 2;
}

function sx(x) { return view.ox + x * view.scale; }
function sy(y) { return view.h * 0.62 - (y - state.camY) * view.scale; }

function drawBackground() {
  const { w, h, scale } = view;
  ctx.fillStyle = "#111316";
  ctx.fillRect(0, 0, w, h);
  const left = sx(0);
  const right = sx(SHAFT_W);
  // cavern rock outside the shaft
  ctx.fillStyle = "#0b0c0e";
  ctx.fillRect(0, 0, left, h);
  ctx.fillRect(right, 0, w - right, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, left, h);
  ctx.rect(right, 0, w - right, h);
  ctx.clip();
  ctx.strokeStyle = "rgba(203, 213, 225, 0.06)";
  ctx.lineWidth = 1;
  const off = (state.camY * scale) % 46;
  for (let y = -46 + off; y < h + 46; y += 46) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + 18);
    ctx.stroke();
  }
  // rock facets
  ctx.fillStyle = "rgba(255,255,255,0.015)";
  for (let i = 0; i < 12; i++) {
    const yy = ((i * 137 + state.camY * scale * 0.8) % (h + 200)) - 100;
    ctx.beginPath();
    ctx.moveTo((i * 71) % Math.max(1, left), yy);
    ctx.lineTo((i * 71) % Math.max(1, left) + 40, yy + 30);
    ctx.lineTo((i * 71) % Math.max(1, left) - 10, yy + 60);
    ctx.fill();
  }
  ctx.restore();

  // shaft interior: carbon plates
  const grad = ctx.createLinearGradient(left, 0, right, 0);
  grad.addColorStop(0, "#15181c");
  grad.addColorStop(0.5, "#1c2026");
  grad.addColorStop(1, "#15181c");
  ctx.fillStyle = grad;
  ctx.fillRect(left, 0, right - left, h);

  // plate seams
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2;
  const seam = (state.camY * scale) % (120 * scale);
  for (let y = -120 * scale + seam; y < h + 120 * scale; y += 120 * scale) {
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = "rgba(203,213,225,0.18)";
    for (let x = left + 14 * scale; x < right - 8; x += 52 * scale) {
      ctx.beginPath();
      ctx.arc(x, y + 8 * scale, 1.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // depth ruler on the right wall
  ctx.font = Math.max(9, 10 * scale) + "px monospace";
  ctx.fillStyle = "rgba(250, 204, 21, 0.55)";
  const step = 100;
  const topWorld = state.camY + (view.h * 0.62) / scale;
  const botWorld = state.camY - (view.h * 0.38) / scale;
  for (let m = Math.floor(botWorld / step) * step; m < topWorld; m += step) {
    const y = sy(m);
    ctx.fillRect(right - 16 * scale, y, 16 * scale, 1.5);
    if (m >= 60) ctx.fillText(Math.round((m - 60) / 10) + "m", right - 52 * scale, y - 3);
  }

  // shaft walls with hazard stripes
  const wallW = WALL * scale;
  for (const [x0, dir] of [[left, 1], [right - wallW, -1]]) {
    ctx.fillStyle = "#2a2f36";
    ctx.fillRect(x0, 0, wallW, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, wallW, h);
    ctx.clip();
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 6 * scale;
    const so = (state.camY * scale) % (28 * scale);
    for (let y = -40 + so; y < h + 40; y += 28 * scale) {
      ctx.beginPath();
      ctx.moveTo(x0 - 4, y);
      ctx.lineTo(x0 + wallW + 4, y - 18 * scale);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#0a0b0d";
    ctx.fillRect(dir > 0 ? x0 + wallW - 2 : x0, 0, 2, h);
  }

  // side pipes and cable trays outside shaft if room
  if (left > 30) {
    ctx.fillStyle = "#23272e";
    ctx.fillRect(left - 26, 0, 10, h);
    ctx.fillStyle = "#343a43";
    ctx.fillRect(left - 24, 0, 3, h);
    const po = (state.camY * scale) % (90 * scale);
    ctx.fillStyle = "#4b5563";
    for (let y = -90 + po; y < h + 90; y += 90 * scale) ctx.fillRect(left - 29, y, 16, 5);
  }
  if (w - right > 30) {
    ctx.fillStyle = "#1d2127";
    ctx.fillRect(right + 16, 0, 12, h);
    ctx.strokeStyle = "rgba(250,204,21,0.35)";
    ctx.lineWidth = 1;
    const lo = (state.camY * scale * 0.5) % 40;
    for (let y = -40 + lo; y < h; y += 40) {
      ctx.beginPath();
      ctx.moveTo(right + 16, y);
      ctx.lineTo(right + 28, y + 10);
      ctx.stroke();
    }
  }
}

function drawAnchor(a, target, attached) {
  const x = sx(a.x);
  const y = sy(a.y);
  const s = view.scale;
  if (y < -40 || y > view.h + 40) return;
  // bracket plate
  ctx.fillStyle = "#3a414b";
  ctx.fillRect(x - 14 * s, y - 12 * s, 28 * s, 7 * s);
  ctx.fillStyle = "#6b7684";
  ctx.fillRect(x - 2 * s, y - 8 * s, 4 * s, 8 * s);
  if (target) {
    ctx.strokeStyle = "rgba(250, 204, 21, " + (0.55 + 0.35 * Math.sin(performance.now() / 140)) + ")";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(x, y, 21 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // hex bolt head
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = Math.PI / 6 + (i * Math.PI) / 3;
    const px = x + Math.cos(ang) * 11 * s;
    const py = y + Math.sin(ang) * 11 * s;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = attached ? "#facc15" : "#cbd5e1";
  ctx.fill();
  ctx.strokeStyle = "#4b5563";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x - 2 * s, y - 2 * s, 2.4 * s, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fill();
}

function drawSummit() {
  const s = state.shaft;
  if (!Number.isFinite(s.summitY)) return;
  const y = sy(s.summitY);
  if (y < -80 || y > view.h + 80) return;
  const left = sx(WALL);
  const right = sx(SHAFT_W - WALL);
  ctx.fillStyle = "#2b3038";
  ctx.fillRect(left, y - 14 * view.scale, right - left, 14 * view.scale);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, y - 14 * view.scale, right - left, 14 * view.scale);
  ctx.clip();
  ctx.fillStyle = "#facc15";
  for (let x = left - 20; x < right + 20; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 10, y);
    ctx.lineTo(x + 22, y - 14 * view.scale);
    ctx.lineTo(x + 12, y - 14 * view.scale);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = "#facc15";
  ctx.font = "700 " + Math.max(11, 13 * view.scale) + "px monospace";
  ctx.textAlign = "center";
  ctx.fillText("▲ SUMMIT GANTRY", (left + right) / 2, y - 22 * view.scale);
  ctx.textAlign = "left";
}

function drawStartLedge() {
  const y = sy(60 - PLAYER_R);
  if (y < -20 || y > view.h + 40) return;
  const x0 = sx(SHAFT_W / 2 - 60);
  const x1 = sx(SHAFT_W / 2 + 60);
  ctx.fillStyle = "#3a414b";
  ctx.fillRect(x0, y, x1 - x0, 10 * view.scale);
  ctx.fillStyle = "#facc15";
  for (let x = x0; x < x1; x += 14) ctx.fillRect(x, y, 7, 3);
}

function drawMagma() {
  const run = state.run;
  const y = sy(run.magmaY);
  const { w, h } = view;
  if (y > h - 26) {
    // Magma is below the camera: keep its glowing crest pinned to the bottom edge
    // so the threat always reads, with the gap shown on the HUD.
    const t0 = performance.now() / 1000;
    const crest = h - 22;
    const g = ctx.createLinearGradient(0, crest - 70, 0, h);
    g.addColorStop(0, "rgba(255,90,31,0)");
    g.addColorStop(1, "rgba(255,90,31,0.45)");
    ctx.fillStyle = g;
    ctx.fillRect(0, crest - 70, w, 70 + 22);
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 6) ctx.lineTo(x, crest + Math.sin(x * 0.04 + t0 * 2.4) * 4 + Math.sin(x * 0.013 - t0 * 1.5) * 3);
    ctx.lineTo(w, h);
    ctx.closePath();
    const cg = ctx.createLinearGradient(0, crest - 4, 0, h);
    cg.addColorStop(0, "#ffd166");
    cg.addColorStop(0.3, "#ff7a1f");
    cg.addColorStop(1, "#ff5a1f");
    ctx.fillStyle = cg;
    ctx.fill();
    return;
  }
  const t = performance.now() / 1000;
  ctx.save();
  const glow = ctx.createLinearGradient(0, y - 90, 0, y);
  glow.addColorStop(0, "rgba(255,90,31,0)");
  glow.addColorStop(1, "rgba(255,90,31,0.35)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, Math.max(0, y - 90), w, 90);
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, y);
  for (let x = 0; x <= w; x += 8) {
    const yy = y + Math.sin(x * 0.035 + t * 2.2) * 5 + Math.sin(x * 0.011 - t * 1.3) * 4;
    ctx.lineTo(x, yy);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  const mg = ctx.createLinearGradient(0, y, 0, h);
  mg.addColorStop(0, "#ffe08a");
  mg.addColorStop(0.06, "#ff8a2a");
  mg.addColorStop(0.35, "#ff5a1f");
  mg.addColorStop(1, "#b8320c");
  ctx.fillStyle = mg;
  ctx.fill();
  // crust plates
  // glowing bubbles
  for (let i = 0; i < 7; i++) {
    const bx = ((i * 131 + t * 20) % (w + 40)) - 20;
    const by = y + 14 + Math.sin(t * 3 + i) * 4;
    ctx.strokeStyle = "rgba(255, 224, 138, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, 4 + (i % 3) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(120, 30, 8, 0.5)";
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 97 + t * 12) % (w + 60)) - 30;
    const cy = y + 26 + ((i * 53) % Math.max(30, h - y - 30));
    ctx.beginPath();
    ctx.ellipse(cx, cy, 18 + (i % 3) * 8, 5 + (i % 2) * 3, 0.1 * i, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawClimber() {
  const run = state.run;
  const p = run.player;
  const s = view.scale;
  const x = sx(p.x);
  const y = sy(p.y);
  let ang = 0;
  if (run.attached >= 0) {
    const a = state.shaft.anchors[run.attached];
    ang = Math.atan2(sx(a.x) - x, sy(a.y) - y) * -1;
    // cable
    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    ctx.beginPath();
    ctx.moveTo(sx(a.x), sy(a.y));
    ctx.lineTo(x, y - 16 * s);
    ctx.stroke();
    ctx.strokeStyle = "rgba(250,204,21,0.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx(a.x), sy(a.y));
    ctx.lineTo(x, y - 16 * s);
    ctx.stroke();
  } else if (state.phase === "play") {
    // grapple gun aim line toward candidate bolt
    const idx = findOverheadAnchor(run, 0);
    if (idx >= 0) {
      const a = state.shaft.anchors[idx];
      ctx.strokeStyle = "rgba(250, 204, 21, 0.35)";
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(sx(a.x), sy(a.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // speed trail
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > 260) {
    ctx.strokeStyle = "rgba(250, 204, 21, " + Math.min(0.6, (sp - 260) / 700) + ")";
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - p.vx * 0.06 * s, y + p.vy * 0.06 * s);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y);
  const tilt = run.attached >= 0 ? Math.max(-0.9, Math.min(0.9, -run.theta * 0.6)) : Math.max(-0.6, Math.min(0.6, p.vx / 900));
  ctx.rotate(tilt);
  ctx.scale(s * 1.55, s * 1.55);
  // legs
  ctx.strokeStyle = "#374151";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-3, 4);
  ctx.lineTo(-6, 13);
  ctx.moveTo(3, 4);
  ctx.lineTo(7, 12);
  ctx.stroke();
  // boots
  ctx.fillStyle = "#facc15";
  ctx.fillRect(-9, 12, 6, 3);
  ctx.fillRect(4, 11, 6, 3);
  // torso suit
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(-6, -9, 12, 14);
  ctx.fillStyle = "#111316";
  ctx.fillRect(-6, -2, 12, 2.5);
  // harness straps
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-4, -8);
  ctx.lineTo(4, 3);
  ctx.moveTo(4, -8);
  ctx.lineTo(-4, 3);
  ctx.stroke();
  // arm toward cable
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(run.attached >= 0 ? 2 : 8, -19);
  ctx.stroke();
  // grapple gun
  ctx.fillStyle = "#9ca3af";
  ctx.fillRect(run.attached >= 0 ? -1 : 5, -23, 6, 5);
  // helmet
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(0, -13, 6, Math.PI, 0);
  ctx.lineTo(7, -11);
  ctx.lineTo(-7, -11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#1f2937";
  ctx.fillRect(-4.5, -12, 9, 3);
  // headlamp
  ctx.fillStyle = "#fff7cc";
  ctx.fillRect(3, -15.5, 2.5, 2.5);
  ctx.restore();
  void ang;
}

function drawParticles(dt) {
  for (const q of state.particles) {
    q.life -= dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.vy -= 500 * dt;
    ctx.globalAlpha = Math.max(0, q.life * 1.6);
    ctx.fillStyle = q.color;
    ctx.beginPath();
    ctx.arc(sx(q.x), sy(q.y), q.r * view.scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  state.particles = state.particles.filter((q) => q.life > 0);
}

function drawBanner() {
  if (!state.banner) return;
  state.banner.t -= 1 / 60;
  if (state.banner.t <= 0) { state.banner = null; return; }
  ctx.save();
  ctx.globalAlpha = Math.min(1, state.banner.t * 2);
  ctx.font = "900 22px 'Arial Narrow', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#facc15";
  ctx.strokeStyle = "#111316";
  ctx.lineWidth = 4;
  const y = view.h * 0.3;
  ctx.strokeText(state.banner.text, view.w / 2, y);
  ctx.fillText(state.banner.text, view.w / 2, y);
  ctx.restore();
  ctx.textAlign = "left";
}

function drawMagmaWarning() {
  const run = state.run;
  const gap = run.player.y - run.magmaY;
  if (state.phase === "play" && gap < 260) {
    ctx.fillStyle = "rgba(255, 90, 31, " + (0.25 + 0.25 * Math.sin(performance.now() / 90)) + ")";
    ctx.font = "700 12px monospace";
    ctx.textAlign = "center";
    ctx.fillText("▲ MAGMA " + Math.max(0, Math.round(gap / 10)) + "m BELOW ▲", view.w / 2, view.h - 14);
    ctx.textAlign = "left";
  }
}

let lastEventSeq = 0;
function update(dtReal) {
  const run = state.run;
  if (state.phase === "play" && !state.manual) {
    state.acc += dtReal;
    let steps = 0;
    while (state.acc >= DT && steps < 16) {
      recordHold();
      const before = run.eventSeq;
      stepRun(run, state.hold);
      if (run.eventSeq !== before && run.lastEvent && run.lastEvent.seq !== lastEventSeq) {
        lastEventSeq = run.lastEvent.seq;
        handleEvent(run.lastEvent);
      }
      state.acc -= DT;
      steps++;
      if (state.phase !== "play") break;
    }
  }
  const target = run.player.y;
  state.camY += (target - state.camY) * Math.min(1, dtReal * 6);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dtReal * 30);
}

function render(dtReal) {
  resize();
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  drawBackground();
  drawStartLedge();
  drawSummit();
  const run = state.run;
  const target = run.attached < 0 ? findOverheadAnchor(run, 0) : -1;
  const anchors = state.shaft.anchors;
  for (let i = 0; i < anchors.length; i++) {
    const y = sy(anchors[i].y);
    if (y < -60) break;
    if (y > view.h + 60) continue;
    drawAnchor(anchors[i], i === target && state.phase !== "over", i === run.attached);
  }
  drawClimber();
  drawParticles(dtReal);
  drawMagma();
  drawBanner();
  drawMagmaWarning();
  ctx.restore();
  updateHud();
}

function updateHud() {
  const run = state.run;
  const p = run.player;
  $("hud-height").textContent = heightMeters(run) + "m";
  $("hud-time").textContent = run.time.toFixed(1) + "s";
  const gap = Math.max(0, Math.round((p.y - run.magmaY) / 10));
  $("hud-gap").textContent = run.magmaY < -100 && run.time < state.shaft.magmaDelay ? "RISING IN " + Math.max(0, state.shaft.magmaDelay - run.time).toFixed(1) + "s" : gap + "m";
  $("hud-perfect").textContent = String(run.perfects);
  $("tel-speed").textContent = Math.round(Math.hypot(p.vx, p.vy) / 10) + " m/s";
  $("tel-cable").textContent = run.attached >= 0 ? Math.round(run.rope) + "u" : "FREE";
  $("tel-latches").textContent = String(run.latches);
  $("tel-combo").textContent = "×" + run.bestCombo;
  $("tel-summit").textContent = Number.isFinite(state.shaft.summitY) ? Math.max(0, Math.round((state.shaft.summitY - p.y) / 10)) + "m" : "∞";
  $("release-meter").style.width = Math.max(0, Math.min(100, (p.vy / 520) * 100)) + "%";
}

function frame(now) {
  const dtReal = Math.min(0.1, (now - state.lastT) / 1000);
  state.lastT = now;
  update(dtReal);
  render(dtReal);
  requestAnimationFrame(frame);
}

// ---------- input ----------
const stage = $("stage");
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button")) return;
  e.preventDefault();
  setHold(true);
});
window.addEventListener("pointerup", () => setHold(false));
window.addEventListener("pointercancel", () => setHold(false));
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    if (state.phase === "over") { startClimb(); return; }
    setHold(true);
  }
  if (e.code === "KeyR") { loadShaft(); }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" || e.code === "Enter") setHold(false);
});
$("btn-start").addEventListener("click", (e) => { e.stopPropagation(); startClimb(); });
$("btn-restart").addEventListener("click", () => loadShaft());
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  syncModeButtons();
  loadShaft();
}));
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute ? audio.toggleMute() : false;
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(!!m));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY ASCENT CARD"), 1200); } catch {}
});

window.__GRAPPLE__ = {
  state,
  setMode(mode, id) {
    state.mode = mode;
    if (mode === "campaign" && id) state.shaftId = id;
    syncModeButtons();
    loadShaft();
  },
  start() { startClimb(); state.manual = true; },
  hold(v) { setHold(!!v); },
  stepTicks(n, hold) {
    for (let i = 0; i < n; i++) {
      if (state.phase !== "play") break;
      state.hold = !!hold;
      recordHold();
      const before = state.run.eventSeq;
      stepRun(state.run, state.hold);
      if (state.run.eventSeq !== before && state.run.lastEvent) handleEvent(state.run.lastEvent);
    }
    state.camY = state.run.player.y;
  },
  metrics() {
    const r = state.run;
    return { phase: state.phase, status: r.status, tick: r.tick, y: r.player.y, height: heightMeters(r), attached: r.attached, magmaY: r.magmaY, mode: state.mode, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
  }
};

window.__FORGE_SMOKE__ = () => {
  const r = state.run;
  const ok = !!r && !!state.shaft && state.shaft.anchors.length > 5 && document.documentElement.scrollWidth <= window.innerWidth + 1;
  return { ok, anchors: state.shaft ? state.shaft.anchors.length : 0, mode: state.mode, overflow: document.documentElement.scrollWidth - window.innerWidth };
};

window.addEventListener("error", (e) => { window.__err = String(e.message); });

syncModeButtons();
loadShaft();
loadProgress();
requestAnimationFrame(frame);
void MAX_ROPE;
