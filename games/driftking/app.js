// DriftKing client — top-down touge renderer, 2-button drift input, fixed-step recorder.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN, DT,
  botDrive, buildShareCard, createRun, getCampaignTrack, getDailyTrack, getEndlessTrack,
  pointAtS, scoreRun, stepRun, utcDateKey
} from "./shared/physics.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("road");
const ctx = canvas.getContext("2d");
const gauge = $("gauge");
const gctx = gauge.getContext("2d");
const audio = createAudioEngine({ storageKey: "driftking_muted", masterGain: 0.5 });
audio.attachAutoUnlock();

const LS_KEY = "driftking_local_v1";
function loadLocal() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; } }
function saveLocal(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {} }
const local = loadLocal();
local.best = local.best || {};
local.stars = local.stars || {};
local.unlocked = local.unlocked || 1;

const state = {
  mode: "campaign",
  trackId: 1,
  round: 1,
  seed: "touge",
  date: utcDateKey(),
  track: null,
  run: null,
  phase: "ready", // ready | countdown | running | finished | timeout
  left: false,
  right: false,
  inputs: [],
  revision: 0,
  acc: 0,
  lastTs: 0,
  countdown: 0,
  server: true,
  streak: 0,
  shareCard: "",
  smoke: [],
  trail: [],
  pops: [],
  shake: 0,
  camH: Math.PI / 2,
  sparks: [],
  lastEventIdx: 0,
  demo: false
};

function sfx(name, opts) { try { audio.play(name, opts); } catch {} }

function currentKey() {
  if (state.mode === "daily") return "daily:" + state.date;
  if (state.mode === "endless") return "endless:" + state.seed + ":" + state.round;
  return "campaign:" + state.trackId;
}

function loadTrack() {
  if (state.mode === "daily") state.track = getDailyTrack(state.date);
  else if (state.mode === "endless") state.track = getEndlessTrack(state.round, state.seed);
  else state.track = getCampaignTrack(state.trackId);
  resetRun();
  renderTrackList();
  renderModePanels();
  const t = state.track;
  $("track-name").childNodes[0].nodeValue = t.name + " ";
  $("track-kanji").textContent = t.kanji || "";
  $("track-kicker").textContent = state.mode === "daily" ? "DAILY TOUGE · UTC " + state.date
    : state.mode === "endless" ? "ENDLESS DRIFT · STAGE " + state.round
    : "STAGE " + String(t.id).padStart(2, "0") + " · " + t.name.toUpperCase();
  $("track-brief").textContent = t.brief;
}

function resetRun() {
  state.run = createRun(state.track);
  state.run.events = [];
  state.inputs = [];
  state.phase = "ready";
  state.smoke = [];
  state.trail = [];
  state.pops = [];
  state.sparks = [];
  state.shake = 0;
  state.lastEventIdx = 0;
  state.camH = state.run.heading;
  state.shareCard = "";
  showBanner("ready");
  $("countdown").hidden = true;
}

function showBanner(kind, extra = {}) {
  const b = $("banner");
  const t = state.track;
  if (kind === "none") { b.hidden = true; return; }
  b.hidden = false;
  if (kind === "ready") {
    b.innerHTML = "<h3>" + t.name.toUpperCase() + "</h3><p>" + t.apexes.length + " apex markers · " + t.hairpins + " hairpins · " + (t.length / 1000).toFixed(2) + " km</p><p>Hold ◀ or ▶ to drift. Clip amber apexes while sliding to chain.</p><button type=\"button\" id=\"btn-start\">START · TAP LEFT OR RIGHT</button>";
    const sb = $("btn-start");
    if (sb) sb.addEventListener("click", () => beginCountdown());
  } else if (kind === "finished" || kind === "timeout") {
    const sc = extra.scoring;
    const stars = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars);
    const title = kind === "finished" ? "FINISH!" : "TIME UP";
    let next = "";
    if (kind === "finished" && state.mode === "campaign" && state.trackId < 6) next = "<button type=\"button\" id=\"btn-next\">NEXT TOUGE ▶</button> ";
    if (kind === "finished" && state.mode === "endless") next = "<button type=\"button\" id=\"btn-next\">STAGE " + (state.round + 1) + " ▶</button> ";
    b.innerHTML = "<h3>" + title + " <span style=\"color:#ffb347\">" + stars + "</span></h3><p>SCORE " + sc.score + " · BEST CHAIN x" + sc.bestChain + " · APEX " + sc.apexHits + "/" + sc.apexTotal + "</p><p>" + sc.time.toFixed(1) + "s · TOP " + sc.topSpeedKmh + " km/h · WALL HITS " + sc.wallHits + "</p>" + next + "<button type=\"button\" id=\"btn-again\">RETRY</button>";
    const nb = $("btn-next");
    if (nb) nb.addEventListener("click", () => {
      if (state.mode === "campaign") state.trackId = Math.min(6, state.trackId + 1);
      else state.round++;
      loadTrack();
      beginCountdown();
    });
    const ab = $("btn-again");
    if (ab) ab.addEventListener("click", () => { resetRun(); beginCountdown(); });
  }
}

function beginCountdown() {
  if (state.phase === "running" || state.phase === "countdown") return;
  if (state.phase !== "ready") resetRun();
  state.phase = "countdown";
  state.countdown = 1.6;
  showBanner("none");
  $("countdown").hidden = false;
  sfx("hardware-click");
}

function steerNow() {
  if (state.left && !state.right) return 1;
  if (state.right && !state.left) return -1;
  return 0;
}

// ---------- simulation ----------
function tick() {
  const run = state.run;
  const steer = steerNow();
  state.inputs.push(steer);
  const beforeWalls = run.wallHits;
  stepRun(state.track, run, steer);
  emitFx(run, steer, beforeWalls);
  if (run.finished || run.timedOut) endRun();
}

function emitFx(run, steer, beforeWalls) {
  const fx = Math.cos(run.heading), fy = Math.sin(run.heading);
  const lx = -Math.sin(run.heading), ly = Math.cos(run.heading);
  // tail-light trail points (two rear lamps)
  const rx = run.x - fx * 15, ry = run.y - fy * 15;
  state.trail.push({ x1: rx + lx * 5, y1: ry + ly * 5, x2: rx - lx * 5, y2: ry - ly * 5, life: 1 });
  if (state.trail.length > 70) state.trail.shift();
  if (run.drifting) {
    for (const side of [-1, 1]) {
      if (Math.random() < 0.85) {
        state.smoke.push({
          x: rx + lx * side * 6 + (Math.random() - 0.5) * 4,
          y: ry + ly * side * 6 + (Math.random() - 0.5) * 4,
          vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
          r: 5 + Math.random() * 5, life: 1, max: 0.9 + Math.random() * 0.5
        });
      }
    }
    if (state.smoke.length > 260) state.smoke.splice(0, state.smoke.length - 260);
  }
  const evs = run.events || [];
  for (; state.lastEventIdx < evs.length; state.lastEventIdx++) {
    const e = evs[state.lastEventIdx];
    if (e.t === "apex") {
      state.pops.push({ x: run.x, y: run.y, text: (e.hairpin ? "HAIRPIN " : "APEX ") + "CHAIN x" + e.chain, life: 1, color: "#ffb347" });
      sfx("coin", { step: e.chain });
    } else if (e.t === "wall") {
      state.shake = 10;
      state.pops.push({ x: run.x, y: run.y, text: "GUARDRAIL", life: 0.8, color: "#ff2e4c" });
      for (let i = 0; i < 10; i++) state.sparks.push({ x: run.x, y: run.y, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.5) * 220, life: 1 });
      sfx("thud");
    } else if (e.t === "bank" && e.amount > 0 && e.reason !== "finish") {
      state.pops.push({ x: run.x, y: run.y, text: "+" + e.amount, life: 0.9, color: "#f4f6f8" });
    }
  }
  void beforeWalls;
}

async function endRun() {
  const run = state.run;
  state.phase = run.finished ? "finished" : "timeout";
  const scoring = scoreRun(state.track, run);
  const key = currentKey();
  if (scoring.score > (local.best[key] || 0)) local.best[key] = scoring.score;
  if (scoring.stars > (local.stars[key] || 0)) local.stars[key] = scoring.stars;
  if (run.finished && state.mode === "campaign") local.unlocked = Math.max(local.unlocked, Math.min(6, state.trackId + 1));
  saveLocal(local);
  if (run.finished) sfx("success");
  if (state.mode === "daily") state.shareCard = buildShareCard(state.date, state.track, run, scoring, state.streak);
  showBanner(state.phase, { scoring });
  renderTrackList();
  // authoritative submit (falls back to local storage offline / static hosting)
  try {
    const body = {
      expectedRevision: state.revision,
      mode: state.mode,
      trackId: state.trackId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      inputs: state.inputs
    };
    const res = await fetch("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision;
      $("revision-pill").textContent = "REV " + j.revision;
      if (j.shareCard) state.shareCard = j.shareCard;
      if (j.state && typeof j.state.streak === "number") state.streak = j.state.streak;
      $("status-line").textContent = "RUN VERIFIED BY SERVER · SCORE " + j.scoring.score;
    } else if (res.status === 409) {
      await refreshState();
    }
  } catch {
    state.server = false;
  }
  renderModePanels();
}

async function refreshState() {
  try {
    const res = await fetch("/api/state?date=" + state.date);
    if (!res.ok) throw new Error("state");
    const j = await res.json();
    state.revision = j.revision || 0;
    state.streak = typeof j.streak === "number" ? j.streak : (j.dailyStreak || 0);
    $("revision-pill").textContent = "REV " + state.revision;
    for (const lv of j.levels || []) {
      if (lv.bestScore > (local.best[lv.levelId] || 0)) local.best[lv.levelId] = lv.bestScore;
      if (lv.stars > (local.stars[lv.levelId] || 0)) local.stars[lv.levelId] = lv.stars;
      const m = /^campaign:(\d)$/.exec(lv.levelId);
      if (m && lv.stars > 0) local.unlocked = Math.max(local.unlocked, Math.min(6, Number(m[1]) + 1));
    }
  } catch {
    state.server = false;
  }
  renderTrackList();
  renderModePanels();
}

// ---------- UI ----------
function renderTrackList() {
  const ol = $("track-list");
  ol.innerHTML = "";
  if (state.mode !== "campaign") { ol.hidden = true; return; }
  ol.hidden = false;
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const stars = local.stars["campaign:" + c.id] || 0;
    const locked = c.id > local.unlocked;
    b.className = (c.id === state.trackId ? "sel " : "") + (locked ? "locked" : "");
    b.dataset.num = String(c.id).padStart(2, "0");
    b.innerHTML = "<span class=\"num\">" + String(c.id).padStart(2, "0") + "</span><span class=\"nm\">" + c.name + "<small>" + c.kanji + " · " + "◆".repeat(c.difficulty) + "</small></span><span class=\"st\">" + (locked ? "🔒" : "★".repeat(stars) + "☆".repeat(3 - stars)) + "</span>";
    b.addEventListener("click", () => { if (locked) return; state.trackId = c.id; loadTrack(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function renderModePanels() {
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "campaign" ? "TOUGE STAGES" : state.mode === "daily" ? "DAILY" : "ENDLESS";
  $("daily-date").textContent = state.date + " UTC";
  $("daily-streak").textContent = "STREAK " + state.streak;
  if (state.mode === "daily") $("share-card").textContent = state.shareCard || "Finish today's touge to print your apex card.";
  $("endless-round").textContent = "STAGE " + state.round;
  $("endless-best").textContent = "BEST " + (local.best[currentKey()] || 0);
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const strip = $("apex-strip");
  strip.innerHTML = "";
  const run = state.run;
  state.track.apexes.forEach((a, i) => {
    const el = document.createElement("i");
    el.className = (a.hairpin ? "hp " : "") + (run.apexMask[i] ? "hit" : (run.s > a.s + 60 ? "miss" : ""));
    strip.appendChild(el);
  });
}

function updateHud() {
  const run = state.run, t = state.track;
  const live = Math.round(run.score + run.pending * Math.max(1, run.mult));
  $("stat-score").textContent = live;
  $("stat-pending").textContent = Math.round(run.pending);
  $("stat-chain").textContent = "x" + run.combo;
  $("stat-best-chain").textContent = "x" + run.bestChain;
  $("stat-apex").textContent = run.apexHits + "/" + t.apexes.length;
  const prog = Math.max(0, Math.min(1, (run.maxS - t.start.s) / (t.length - 40 - t.start.s)));
  $("stat-progress").textContent = Math.round(prog * 100) + "%";
  $("stat-time").textContent = (run.tick * DT).toFixed(1) + "s";
  const sc = scoreRun(t, run);
  $("stat-stars").textContent = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars);
  $("stat-best").textContent = local.best[currentKey()] || "—";
  $("combo-readout").textContent = run.combo > 0 ? "CHAIN x" + run.combo + " · MULT x" + run.mult.toFixed(1) : "CHAIN x0";
  $("btn-left").classList.toggle("held", state.left);
  $("btn-right").classList.toggle("held", state.right);
}

// ---------- rendering ----------
function resizeCanvas() {
  const wrap = $("canvas-wrap");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(100, wrap.clientWidth), h = Math.max(100, wrap.clientHeight);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { w, h, dpr };
}

function angLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function drawRoad(view) {
  const t = state.track, run = state.run;
  const { w, h } = view;
  // zoom: fit road width comfortably; portrait shows more ahead
  const portrait = h > w;
  const zoom = portrait ? w / 300 : Math.min(w / 680, h / 470);
  const camX = w / 2, camY = portrait ? h * 0.70 : h * 0.68;
  // camera heading follows velocity direction blended with heading, so drifts read clearly
  const velAng = run.speed > 30 ? Math.atan2(run.vy, run.vx) : run.heading;
  let target = angLerp(run.heading, velAng, 0.45);
  state.camH = angLerp(state.camH, target, 0.22);

  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  ctx.translate(camX, camY);
  ctx.rotate(state.camH - Math.PI / 2);
  ctx.scale(zoom, -zoom);
  ctx.translate(-run.x, -run.y);

  const pts = t.pts;
  const rh = t.roadHalf;

  // visible range by s
  const viewR = (Math.max(w, h) / zoom) * 0.9;
  const sMin = run.s - viewR, sMax = run.s + viewR * 1.3;

  // terrain
  const worldTf = ctx.getTransform();
  // draw terrain in world space: fill big rect
  ctx.fillStyle = "#0a0d10";
  ctx.fillRect(run.x - viewR * 2, run.y - viewR * 2, viewR * 4, viewR * 4);
  // contour lines
  ctx.strokeStyle = "rgba(70, 84, 100, 0.16)";
  ctx.lineWidth = 1.2 / zoom;
  const gx0 = Math.floor((run.x - viewR * 1.5) / 70) * 70;
  const gy0 = Math.floor((run.y - viewR * 1.5) / 70) * 70;
  for (let k = 0; k < 40; k++) {
    ctx.beginPath();
    const yy = gy0 + k * 70;
    for (let xx = gx0; xx < gx0 + viewR * 3; xx += 20) {
      const wob = Math.sin(xx * 0.011 + k * 1.7) * 14 + Math.sin(xx * 0.027) * 6;
      if (xx === gx0) ctx.moveTo(xx, yy + wob); else ctx.lineTo(xx, yy + wob);
    }
    ctx.stroke();
  }

  // scenery under road edges
  for (const o of t.scenery) {
    if (Math.abs(o.x - run.x) > viewR * 1.5 || Math.abs(o.y - run.y) > viewR * 1.5) continue;
    if (o.kind === "cedar") {
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath(); ctx.arc(o.x + 5, o.y - 5, o.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#14201a";
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#1d2f25";
      ctx.beginPath(); ctx.arc(o.x - o.r * 0.2, o.y + o.r * 0.2, o.r * 0.55, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = "#1a1e24";
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  }

  // road bed: shoulder then asphalt
  const path = (offset) => {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.s < sMin - 200 || p.s > sMax + 200) { started = false; continue; }
      const nx = -Math.sin(p.h) * offset, ny = Math.cos(p.h) * offset;
      if (!started) { ctx.moveTo(p.x + nx, p.y + ny); started = true; }
      else ctx.lineTo(p.x + nx, p.y + ny);
    }
  };
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  path(0);
  ctx.strokeStyle = "#2a2f36";
  ctx.lineWidth = (rh + 12) * 2;
  ctx.stroke();
  path(0);
  ctx.strokeStyle = "#121519";
  ctx.lineWidth = rh * 2;
  ctx.stroke();

  // edge lines
  for (const side of [-1, 1]) {
    path(side * (rh - 5));
    ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  // dashed center line
  path(0);
  ctx.setLineDash([22, 26]);
  ctx.strokeStyle = "rgba(255, 179, 71, 0.22)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);

  // guardrail posts
  for (let i = 0; i < t.posts.length; i++) {
    const { x: px, y: py } = t.posts[i];
    if (Math.abs(px - run.x) > viewR * 1.4 || Math.abs(py - run.y) > viewR * 1.4) continue;
    ctx.fillStyle = i % 4 < 2 ? "#c9d1da" : "#ff2e4c";
    ctx.fillRect(px - 2.2, py - 2.2, 4.4, 4.4);
  }

  // start / finish gates
  const gate = (s, color, label) => {
    const p = pointAtS(pts, s);
    const nx = -Math.sin(p.h), ny = Math.cos(p.h);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.h);
    const n = 10;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? "#0b0d10" : color;
        ctx.fillRect(-6 + j * 6, -rh + (i * rh * 2) / n, 6, (rh * 2) / n);
      }
    }
    ctx.restore();
    void nx; void ny; void label;
  };
  gate(t.start.s - 20, "#e8edf2");
  gate(t.length - 40, "#ffb347");

  // tire smoke (world)
  for (const s of state.smoke) {
    const a = Math.max(0, s.life) * 0.38;
    ctx.fillStyle = "rgba(205, 212, 220, " + a.toFixed(3) + ")";
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }

  // tail-light trails
  if (state.trail.length > 1) {
    for (const key of ["1", "2"]) {
      ctx.beginPath();
      state.trail.forEach((p, i) => {
        const x = key === "1" ? p.x1 : p.x2, y = key === "1" ? p.y1 : p.y2;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = "rgba(255, 46, 76, 0.18)";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = "rgba(255, 46, 76, 0.85)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // apex markers
  t.apexes.forEach((a, i) => {
    if (Math.abs(a.x - run.x) > viewR * 1.4 || Math.abs(a.y - run.y) > viewR * 1.4) return;
    const hit = run.apexMask[i];
    ctx.save();
    ctx.translate(a.x, a.y);
    const pulse = 1 + Math.sin(performance.now() / 180 + i) * 0.08;
    ctx.globalAlpha = hit ? 0.35 : 1;
    ctx.fillStyle = "rgba(255, 179, 71, 0.16)";
    ctx.beginPath(); ctx.arc(0, 0, (a.radius + 12) * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffb347";
    ctx.lineWidth = a.hairpin ? 3.5 : 2.2;
    ctx.beginPath(); ctx.arc(0, 0, a.radius * 0.72, 0, Math.PI * 2); ctx.stroke();
    // chevron pointing along travel dir
    const p = pointAtS(pts, a.s);
    ctx.rotate(p.h);
    ctx.fillStyle = "#ffb347";
    const cs = a.hairpin ? 13 : 10;
    for (let c = 0; c < (a.hairpin ? 2 : 1); c++) {
      const ox = -c * 11;
      ctx.beginPath();
      ctx.moveTo(ox + cs, 0);
      ctx.lineTo(ox - cs * 0.6, cs * 0.8);
      ctx.lineTo(ox - cs * 0.1, 0);
      ctx.lineTo(ox - cs * 0.6, -cs * 0.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  });

  // sparks
  for (const sp of state.sparks) {
    ctx.fillStyle = "rgba(255, 200, 120, " + Math.max(0, sp.life).toFixed(2) + ")";
    ctx.fillRect(sp.x - 1.5, sp.y - 1.5, 3, 3);
  }

  drawCar(run);
  ctx.restore();

  // screen-space pops
  for (const p of state.pops) {
    // project world to screen
    const dx = p.x - run.x, dy = p.y - run.y;
    const rot = state.camH - Math.PI / 2;
    const wx = dx, wy = -dy;
    const sx = camX + (wx * Math.cos(rot) - wy * Math.sin(rot)) * zoom;
    const sy = camY + (wx * Math.sin(rot) + wy * Math.cos(rot)) * zoom - (1 - p.life) * 50 - 30;
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
    ctx.font = "italic 800 " + (portrait ? 16 : 20) + "px 'Helvetica Neue', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.strokeText(p.text, sx, sy);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, sx, sy);
    ctx.globalAlpha = 1;
  }

  drawOverlayHud(view, prog());
  return zoom;
}

function prog() {
  const t = state.track, run = state.run;
  return Math.max(0, Math.min(1, (run.maxS - t.start.s) / (t.length - 40 - t.start.s)));
}

function drawCar(run) {
  ctx.save();
  ctx.translate(run.x, run.y);
  ctx.rotate(run.heading);
  ctx.scale(1.35, 1.35);
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(-15, -9, 34, 18);
  // body
  const body = ctx.createLinearGradient(0, -8, 0, 8);
  body.addColorStop(0, "#f4f6f8");
  body.addColorStop(0.5, "#c9d1da");
  body.addColorStop(1, "#8d98a6");
  ctx.fillStyle = body;
  roundRect(-16, -7.5, 33, 15, 4);
  ctx.fill();
  ctx.strokeStyle = "#0b0d10";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // hood stripe
  ctx.fillStyle = "#ff2e4c";
  ctx.fillRect(-2, -2, 17, 4);
  // glass
  ctx.fillStyle = "#1a2330";
  roundRect(-4, -5.5, 9, 11, 2);
  ctx.fill();
  ctx.fillStyle = "#2c3b4e";
  ctx.fillRect(5, -4.5, 3, 9);
  // wheels
  ctx.fillStyle = "#050608";
  ctx.fillRect(8, -9.5, 6, 3);
  ctx.fillRect(8, 6.5, 6, 3);
  ctx.fillRect(-13, -9.5, 6, 3);
  ctx.fillRect(-13, 6.5, 6, 3);
  // headlights
  ctx.fillStyle = "#fff4d6";
  ctx.fillRect(15.5, -6.5, 2, 3.5);
  ctx.fillRect(15.5, 3, 2, 3.5);
  // headlight beams
  const beam = ctx.createLinearGradient(17, 0, 120, 0);
  beam.addColorStop(0, "rgba(255, 240, 200, 0.16)");
  beam.addColorStop(1, "rgba(255, 240, 200, 0)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(17, -6); ctx.lineTo(120, -26); ctx.lineTo(120, 26); ctx.lineTo(17, 6);
  ctx.closePath();
  ctx.fill();
  // tail lights glow
  ctx.fillStyle = "#ff2e4c";
  ctx.shadowColor = "#ff2e4c";
  ctx.shadowBlur = 12;
  ctx.fillRect(-17, -6.5, 2.5, 4);
  ctx.fillRect(-17, 2.5, 2.5, 4);
  ctx.shadowBlur = 0;
  // spoiler
  ctx.fillStyle = "#2a313b";
  ctx.fillRect(-18, -8, 2.5, 16);
  ctx.restore();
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

function drawSpeedo(g, cx, cy, R, run) {
  const kmh = run.speed * 0.62;
  g.save();
  g.translate(cx, cy);
  // bezel
  g.fillStyle = "rgba(9, 11, 14, 0.82)";
  g.beginPath(); g.arc(0, 0, R + 6, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#3a4452";
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = "rgba(255, 179, 71, 0.5)";
  g.lineWidth = 1;
  g.beginPath(); g.arc(0, 0, R + 2, 0, Math.PI * 2); g.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const maxK = 240;
  // red zone
  g.strokeStyle = "#ff2e4c";
  g.lineWidth = R * 0.07;
  g.beginPath(); g.arc(0, 0, R * 0.86, a0 + (190 / maxK) * (a1 - a0), a1); g.stroke();
  for (let v = 0; v <= maxK; v += 10) {
    const a = a0 + (v / maxK) * (a1 - a0);
    const major = v % 40 === 0;
    g.strokeStyle = v >= 190 ? "#ff2e4c" : major ? "#f1f4f8" : "#7d8794";
    g.lineWidth = major ? 2.2 : 1;
    g.beginPath();
    g.moveTo(Math.cos(a) * R * (major ? 0.7 : 0.76), Math.sin(a) * R * (major ? 0.7 : 0.76));
    g.lineTo(Math.cos(a) * R * 0.82, Math.sin(a) * R * 0.82);
    g.stroke();
    if (major) {
      g.fillStyle = "#d7dde5";
      g.font = "700 " + Math.round(R * 0.13) + "px Menlo, Consolas, monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(v), Math.cos(a) * R * 0.56, Math.sin(a) * R * 0.56);
    }
  }
  // slip arc
  const slip = Math.max(-1, Math.min(1, run.slip / 0.9));
  g.strokeStyle = run.drifting ? "#ffb347" : "#3a4452";
  g.lineWidth = R * 0.05;
  g.beginPath();
  g.arc(0, 0, R * 0.4, Math.PI * 0.5 - Math.max(0, slip) * 1.2, Math.PI * 0.5 + Math.max(0, -slip) * 1.2);
  g.stroke();
  // needle
  const na = a0 + (Math.min(maxK, kmh) / maxK) * (a1 - a0);
  g.strokeStyle = "#ff2e4c";
  g.lineWidth = Math.max(2, R * 0.035);
  g.shadowColor = "#ff2e4c";
  g.shadowBlur = 8;
  g.beginPath();
  g.moveTo(-Math.cos(na) * R * 0.12, -Math.sin(na) * R * 0.12);
  g.lineTo(Math.cos(na) * R * 0.8, Math.sin(na) * R * 0.8);
  g.stroke();
  g.shadowBlur = 0;
  g.fillStyle = "#e9edf2";
  g.beginPath(); g.arc(0, 0, R * 0.06, 0, Math.PI * 2); g.fill();
  // digital readout
  g.fillStyle = "#f4f6f8";
  g.font = "800 " + Math.round(R * 0.3) + "px 'Helvetica Neue', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(Math.round(kmh)), 0, R * 0.42);
  g.fillStyle = "#8b95a3";
  g.font = "700 " + Math.round(R * 0.1) + "px Menlo, Consolas, monospace";
  g.fillText("KM/H", 0, R * 0.6);
  g.fillStyle = run.drifting ? "#ffb347" : "#5d6773";
  g.font = "800 " + Math.round(R * 0.11) + "px 'Helvetica Neue', Arial, sans-serif";
  g.fillText(run.drifting ? "DRIFT " + Math.round(Math.abs(run.slip) * 57.3) + "°" : "GRIP", 0, -R * 0.3);
  g.restore();
}

function drawOverlayHud(view, progress) {
  const { w, h } = view;
  const run = state.run;
  const portrait = h > w;
  const compact = w < 700;
  // speedometer: on desktop the side gauge exists; still draw a crisp in-canvas gauge for clip readability on mobile
  if (compact) {
    const R = Math.min(58, w * 0.15);
    drawSpeedo(ctx, w - R - 12, R + 12, R, run);
  }
  // score + chain top-left
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const live = Math.round(run.score + run.pending * Math.max(1, run.mult));
  ctx.font = "800 " + (compact ? 20 : 26) + "px 'Helvetica Neue', Arial, sans-serif";
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(8, 8, compact ? 128 : 170, compact ? 50 : 60);
  ctx.fillStyle = "#8b95a3";
  ctx.font = "700 9px Menlo, Consolas, monospace";
  ctx.fillText("SCORE", 16, 13);
  ctx.fillStyle = "#ffb347";
  ctx.font = "italic 800 " + (compact ? 22 : 28) + "px 'Helvetica Neue', Arial, sans-serif";
  ctx.fillText(String(live), 16, 24);
  if (run.combo > 0 || run.pending > 0) {
    ctx.fillStyle = run.drifting ? "#ff2e4c" : "#e9edf2";
    ctx.font = "italic 800 " + (compact ? 13 : 16) + "px 'Helvetica Neue', Arial, sans-serif";
    ctx.fillText("CHAIN x" + run.combo + "  +" + Math.round(run.pending), compact ? 150 : 190, 14);
  }
  ctx.restore();
  // progress bar
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(8, h - 12, w - 16, 5);
  ctx.fillStyle = "#ffb347";
  ctx.fillRect(8, h - 12, (w - 16) * progress, 5);
  // minimap
  drawMinimap(view);
  void portrait;
}

function drawMinimap(view) {
  const { w, h } = view;
  const t = state.track;
  const compact = w < 700;
  const size = compact ? 74 : 120;
  const x0 = 10, y0 = h - size - 20;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of t.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const sc = (size - 14) / Math.max(maxX - minX, maxY - minY, 1);
  const ox = x0 + 7 + (size - 14 - (maxX - minX) * sc) / 2;
  const oy = y0 + 7 + (size - 14 - (maxY - minY) * sc) / 2;
  ctx.fillStyle = "rgba(9, 11, 14, 0.72)";
  ctx.fillRect(x0, y0, size, size);
  ctx.strokeStyle = "#2b333e";
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);
  ctx.beginPath();
  t.pts.forEach((p, i) => { const X = ox + (p.x - minX) * sc, Y = oy + (maxY - p.y) * sc; if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y); });
  ctx.strokeStyle = "#6b7684";
  ctx.lineWidth = compact ? 2 : 3;
  ctx.stroke();
  t.apexes.forEach((a) => {
    ctx.fillStyle = "#ffb347";
    ctx.beginPath(); ctx.arc(ox + (a.x - minX) * sc, oy + (maxY - a.y) * sc, a.hairpin ? 2.6 : 1.8, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = "#ff2e4c";
  ctx.beginPath(); ctx.arc(ox + (state.run.x - minX) * sc, oy + (maxY - state.run.y) * sc, 3.4, 0, Math.PI * 2); ctx.fill();
}

function drawSideGauge() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (gauge.width !== 220 * dpr) { gauge.width = 220 * dpr; gauge.height = 200 * dpr; }
  gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gctx.clearRect(0, 0, 220, 200);
  drawSpeedo(gctx, 110, 100, 86, state.run);
}

function render() {
  const view = resizeCanvas();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  drawRoad(view);
  drawSideGauge();
}

// ---------- particles decay ----------
function decayFx(dt) {
  for (const s of state.smoke) { s.life -= dt / s.max; s.x += s.vx * dt; s.y += s.vy * dt; s.r += dt * 9; }
  state.smoke = state.smoke.filter((s) => s.life > 0);
  for (const p of state.trail) p.life -= dt * 0.8;
  for (const p of state.pops) p.life -= dt * 0.9;
  state.pops = state.pops.filter((p) => p.life > 0);
  for (const s of state.sparks) { s.life -= dt * 2.2; s.x += s.vx * dt; s.y += s.vy * dt; }
  state.sparks = state.sparks.filter((s) => s.life > 0);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 30);
  // trail fades by trimming old segments
  while (state.trail.length && state.trail[0].life <= 0) state.trail.shift();
}

function frame(ts) {
  if (!state.lastTs) state.lastTs = ts;
  let dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.phase === "countdown") {
    state.countdown -= dt;
    const c = $("countdown");
    c.hidden = false;
    c.textContent = state.countdown > 1.1 ? "3" : state.countdown > 0.6 ? "2" : state.countdown > 0.1 ? "1" : "GO";
    if (state.countdown <= -0.3) {
      state.phase = "running";
      c.hidden = true;
    }
  }
  if (state.phase === "running") {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= DT && guard < 8) {
      tick();
      state.acc -= DT;
      guard++;
      if (state.phase !== "running") break;
    }
  }
  decayFx(dt);
  updateHud();
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------
function press(side, on) {
  if (side === "left") state.left = on; else state.right = on;
  if (on && (state.phase === "ready" || state.phase === "finished" || state.phase === "timeout")) {
    if (state.phase === "ready") beginCountdown();
  }
}

function bindSteer(btn, side) {
  const down = (e) => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch {} press(side, true); audio.unlock && audio.unlock(); };
  const up = (e) => { e.preventDefault(); press(side, false); };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("lostpointercapture", () => press(side, false));
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
}
bindSteer($("btn-left"), "left");
bindSteer($("btn-right"), "right");

// touch on canvas halves also steers
canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const side = e.clientX - r.left < r.width / 2 ? "left" : "right";
  canvas.dataset.side = side;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  press(side, true);
});
const canvasUp = () => { if (canvas.dataset.side) press(canvas.dataset.side, false); canvas.dataset.side = ""; };
canvas.addEventListener("pointerup", canvasUp);
canvas.addEventListener("pointercancel", canvasUp);

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") { e.preventDefault(); press("left", true); }
  if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") { e.preventDefault(); press("right", true); }
  if (e.key === "r" || e.key === "R") { resetRun(); }
  if (e.key === " " || e.key === "Enter") { if (state.phase === "ready") { e.preventDefault(); beginCountdown(); } }
});
window.addEventListener("keyup", (e) => {
  if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") press("left", false);
  if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") press("right", false);
});
window.addEventListener("blur", () => { state.left = false; state.right = false; });

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  loadTrack();
}));
$("btn-restart").addEventListener("click", () => resetRun());
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});

// Debug / capture / smoke hooks
window.__DRIFTKING__ = {
  state,
  loadTrack,
  resetRun,
  beginCountdown,
  start() { state.phase = "running"; showBanner("none"); $("countdown").hidden = true; },
  setSteer(l, r) { state.left = !!l; state.right = !!r; },
  // drive with the deterministic bot for n ticks, rendering fx
  botTicks(n, drift = true) {
    state.demoDrift = !!drift;
    const t = state.track;
    const bot = botDrive(t, { drift });
    void bot;
    state.phase = "running";
    showBanner("none");
    for (let i = 0; i < n; i++) {
      const steer = botSteerLocal();
      state.left = steer > 0; state.right = steer < 0;
      if (state.phase !== "running") break;
      tick();
      decayFx(DT);
    }
    state.left = false; state.right = false;
    render();
    return { tick: state.run.tick, score: Math.round(state.run.score), apex: state.run.apexHits, chain: state.run.bestChain, drifting: state.run.drifting, phase: state.phase };
  },
  snapshot() {
    const r = state.run;
    return { phase: state.phase, tick: r.tick, score: Math.round(r.score), apex: r.apexHits, chain: r.bestChain, s: Math.round(r.s), finished: r.finished };
  }
};

function botSteerLocal() {
  // mirror physics bot with drift intent
  const t = state.track, run = state.run;
  const look = 62 + run.speed * 0.22;
  const target = pointAtS(t.pts, run.s + look);
  const desired = Math.atan2(target.y - run.y, target.x - run.x);
  let err = desired - run.heading;
  while (err > Math.PI) err -= Math.PI * 2;
  while (err < -Math.PI) err += Math.PI * 2;
  const velAng = Math.atan2(run.vy, run.vx);
  let velErr = desired - velAng;
  while (velErr > Math.PI) velErr -= Math.PI * 2;
  while (velErr < -Math.PI) velErr += Math.PI * 2;
  const blended = run.drifting ? err * 0.55 + velErr * 0.45 : err;
  let steer = blended > 0.05 ? 1 : blended < -0.05 ? -1 : 0;
  if (state.demoDrift) {
    const ahead = pointAtS(t.pts, run.s + 40);
    if (Math.abs(ahead.k) > 1 / 170 && !run.drifting) steer = Math.sign(ahead.k) || steer;
  }
  return steer;
}

window.__FORGE_SMOKE__ = () => {
  const r = canvas.getBoundingClientRect();
  return {
    ok: r.width > 100 && r.height > 100 && !!state.track && state.track.pts.length > 10,
    canvas: [Math.round(r.width), Math.round(r.height)],
    track: state.track && state.track.name,
    overflowX: document.documentElement.scrollWidth > window.innerWidth
  };
};

loadTrack();
refreshState();
requestAnimationFrame(frame);
