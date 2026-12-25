// SpireRally client — vs Bot, 2P Local split-court, 6-court Campaign, UTC Daily Match, Endless Rally.
// Cosmetics come from the shared SpireLocker vault (localStorage "spire_locker_v1") and only affect rendering.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  COURTS, PERFECT_MS, GOOD_MS, CURVE_MS,
  createMatch, advanceTo, applyStrike, getCourt, getDailyMatch, utcDateKey,
  buildShareCard, starsFor, shardsFor
} from "./shared/engine.mjs";
import {
  PACKS, ALL_ACCESS, SLOTS, readLocker, writeLocker, addShards, unlockPack, equip, resolveCosmetics, isOwned
} from "./shared/locker.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("court");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spirerally_muted", masterGain: 0.5 });
audio.attachAutoUnlock?.();

const PROGRESS_KEY = "spirerally_progress_v1";
const SHARD_COST = { "obsidian-brass": 250, "solar-flare": 400, "cryo-prism": 400, "spire-all-access": 600 };

function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
    return { stars: p.stars || {}, endlessBest: p.endlessBest || 0, daily: p.daily || {}, streak: p.streak || 0, lastDaily: p.lastDaily || null };
  } catch { return { stars: {}, endlessBest: 0, daily: {}, streak: 0, lastDaily: null }; }
}
function saveProgress() { try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch {} }
let progress = loadProgress();
let locker = readLocker();

const S = {
  mode: "bot",
  courtId: 1,
  match: null,
  running: false,
  frozen: false,
  clockStart: 0,
  clockBase: 0,
  log: [],
  lastSeq: 0,
  bannerTimer: 0,
  rewarded: false,
  particles: [],
  shake: 0
};

function today() { return utcDateKey(new Date()); }

function configFor(mode) {
  if (mode === "daily") return getDailyMatch(today());
  if (mode === "campaign") { const c = getCourt(S.courtId); return { mode, courtId: c.id, seed: "campaign:" + c.id }; }
  if (mode === "endless") return { mode, courtId: 3, seed: "endless:" + Math.floor(Date.now() / 60000) };
  if (mode === "local") return { mode, courtId: 2, seed: "local" };
  return { mode: "bot", courtId: S.courtId === 1 ? 1 : S.courtId, seed: "bot:" + S.courtId };
}

function newMatch(mode) {
  S.match = createMatch(configFor(mode));
  S.running = false;
  S.frozen = false;
  S.log = [];
  S.lastSeq = 0;
  S.rewarded = false;
  S.particles = [];
  hideBanner();
  updateHud();
}

function matchNow() {
  if (!S.running || S.frozen) return S.match.timeMs;
  return S.clockBase + (performance.now() - S.clockStart);
}

function startMatch() {
  if (!S.match || S.match.phase === "matchover") newMatch(S.mode);
  S.running = true;
  S.frozen = false;
  S.clockBase = S.match.timeMs;
  S.clockStart = performance.now();
  $("btn-start").textContent = "RESTART";
  audio.unlock?.();
}

function strike(seat) {
  if (!S.match) return;
  if (!S.running) { startMatch(); return; }
  if (S.frozen) return;
  const t = matchNow();
  advanceTo(S.match, t);
  const r = applyStrike(S.match, seat, t);
  if (r.judge !== "none") S.log.push({ seat, t });
  drainEvents();
  checkEnd();
  updateHud();
}

function setMode(mode) {
  S.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("court-list").hidden = mode !== "campaign";
  $("daily-plate").hidden = mode !== "daily";
  $("pad-p2").hidden = mode !== "local";
  $("pad-p1-label").textContent = mode === "local" ? "P1 STRIKE" : "STRIKE";
  $("pad-p1-keys").textContent = mode === "local" ? "F / BOTTOM HALF" : "SPACE / TAP";
  $("keys-label").textContent = mode === "local" ? "P1: F · P2: L" : "SPACE / TAP COURT";
  $("btn-start").textContent = "SERVE";
  if (mode === "campaign") renderCourts();
  if (mode === "daily") renderDaily();
  newMatch(mode);
}

function renderCourts() {
  const list = $("court-list");
  list.innerHTML = "";
  let unlockedUpTo = 1;
  for (const c of COURTS) if ((progress.stars[c.id] || 0) > 0) unlockedUpTo = Math.max(unlockedUpTo, c.id + 1);
  for (const c of COURTS) {
    const b = document.createElement("button");
    b.type = "button";
    const locked = c.id > unlockedUpTo;
    b.className = "court-btn" + (c.id === S.courtId ? " sel" : "");
    b.disabled = locked;
    const st = progress.stars[c.id] || 0;
    b.innerHTML = "<span>" + c.id + " · " + c.name.toUpperCase() + (locked ? " 🔒" : "") + "</span><span class=\"stars\">" + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => { S.courtId = c.id; renderCourts(); newMatch("campaign"); });
    list.appendChild(b);
  }
}

function renderDaily() {
  $("daily-date").textContent = today();
  $("streak-label").textContent = String(progress.streak || 0);
  const d = progress.daily[today()];
  $("share-card").textContent = d && d.share ? d.share : "Finish today's match to mint your share card.";
}

function showBanner(title, sub) {
  const b = $("banner");
  b.innerHTML = title + (sub ? "<small>" + sub + "</small>" : "");
  b.hidden = false;
}
function hideBanner() { $("banner").hidden = true; }

function judgeText(j) {
  return j === "perfect" ? "SMASH!" : j === "good" ? "RETURN" : j === "curve" ? "CURVE" : j === "miss" ? "MISS" : "READY";
}

function drainEvents() {
  const m = S.match;
  for (const ev of m.events) {
    if (ev.seq <= S.lastSeq) continue;
    S.lastSeq = ev.seq;
    if (ev.type === "hit") {
      const jp = $("judge-plate");
      if (S.mode === "local" || ev.seat === 0) {
        jp.textContent = (S.mode === "local" ? "P" + (ev.seat + 1) + " " : "") + judgeText(ev.judge);
        jp.className = "judge-plate " + ev.judge;
      }
      if (ev.judge === "perfect") { audio.play("synth-chime", { step: 4 }); S.shake = 6; }
      else if (ev.judge === "curve") audio.play("drop-d-pluck", { step: 2 });
      else audio.play("pentatonic-marimba", { step: 1 });
      burst(ev.seat, ev.judge);
    } else if (ev.type === "miss") {
      audio.play("alarm-buzz");
      if (S.mode === "local" || ev.seat === 0) { $("judge-plate").textContent = "MISS"; $("judge-plate").className = "judge-plate miss"; }
    } else if (ev.type === "point") {
      if (m.phase !== "matchover" && m.mode !== "endless") {
        const who = S.mode === "local" ? "P" + (ev.seat + 1) : ev.seat === 0 ? "YOU" : "BOT";
        showBanner(who + " SCORES", m.score[0] + " – " + m.score[1]);
      }
    } else if (ev.type === "launch" && ev.shot === "serve") {
      hideBanner();
      audio.play("hardware-click");
    }
  }
}

function checkEnd() {
  const m = S.match;
  if (m.phase !== "matchover" || S.rewarded) return;
  S.rewarded = true;
  const earned = shardsFor(m);
  locker = writeLocker(addShards(locker, earned));
  let title, sub;
  if (m.mode === "endless") {
    progress.endlessBest = Math.max(progress.endlessBest, m.bestRally);
    title = "RALLY " + m.bestRally;
    sub = "BEST " + progress.endlessBest + " · +" + earned + " SHARDS";
  } else {
    const won = m.winner === 0;
    const who = S.mode === "local" ? "P" + (m.winner + 1) + " WINS" : won ? "VICTORY" : "DEFEAT";
    title = who;
    sub = m.score[0] + " – " + m.score[1] + " · +" + earned + " SHARDS";
    if (m.mode === "campaign" && won) {
      progress.stars[m.courtId] = Math.max(progress.stars[m.courtId] || 0, starsFor(m));
      sub += " · " + "★".repeat(starsFor(m));
    }
    if (m.mode === "daily") {
      const d = today();
      if (!progress.daily[d]) {
        if (won) {
          const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          progress.streak = progress.lastDaily === y ? (progress.streak || 0) + 1 : 1;
          progress.lastDaily = d;
        }
      }
      const prev = progress.daily[d];
      const card = buildShareCard(d, m, progress.streak || 0);
      if (!prev || starsFor(m) >= (prev.stars || 0)) progress.daily[d] = { stars: starsFor(m), won, share: card };
      renderDaily();
      submitDaily(d);
    }
  }
  saveProgress();
  showBanner(title, sub + " · TAP SERVE");
  $("btn-start").textContent = "SERVE AGAIN";
  updateLockerUi();
  if (S.mode === "campaign") renderCourts();
}

async function submitDaily(date) {
  try {
    const r = await fetch("/api/daily?date=" + date);
    if (!r.ok) return;
    const info = await r.json();
    await fetch("/api/daily/submit", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: info.revision, date, inputs: S.log, untilMs: Math.ceil(S.match.timeMs) + 1, streak: progress.streak || 0 })
    });
  } catch { /* offline / static host: local result already saved */ }
}

function updateHud() {
  const m = S.match;
  if (!m) return;
  const modeNames = { bot: "VS BOT", local: "2P LOCAL", campaign: "CAMPAIGN", daily: "DAILY MATCH", endless: "ENDLESS RALLY" };
  $("mode-label").textContent = modeNames[m.mode] || m.mode.toUpperCase();
  $("court-label").textContent = m.courtName.toUpperCase();
  $("court-meta").textContent = m.mode === "endless"
    ? m.bpm + " BPM · BEST " + progress.endlessBest
    : m.bpm + " BPM · RACE TO " + m.target;
  $("p1-label").textContent = m.mode === "local" ? "P1" : "YOU";
  $("p2-label").textContent = m.mode === "local" ? "P2" : "BOT";
  $("p1-score").textContent = m.mode === "endless" ? String(m.rally) : String(m.score[0]);
  $("p2-score").textContent = m.mode === "endless" ? String(m.bestRally) : String(m.score[1]);
  if (m.mode === "endless") { $("p1-label").textContent = "RALLY"; $("p2-label").textContent = "BEST"; }
  $("rally-label").textContent = String(m.rally);
  $("best-label").textContent = String(m.bestRally);
  $("smash-label").textContent = String(m.stats[0].smashes + (m.mode === "local" ? m.stats[1].smashes : 0));
  $("curve-label").textContent = String(m.stats[0].curve + (m.mode === "local" ? m.stats[1].curve : 0));
}

// ---------- rendering ----------
const COURT = { w: 720, h: 900 };

function fitCanvas() {
  const stage = $("stage");
  const sw = stage.clientWidth, sh = stage.clientHeight;
  const scale = Math.min(sw / COURT.w, sh / COURT.h);
  const cssW = Math.max(10, Math.floor(COURT.w * scale));
  const cssH = Math.max(10, Math.floor(COURT.h * scale));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";
  if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
  }
  ctx.setTransform(canvas.width / COURT.w, 0, 0, canvas.height / COURT.h, 0, 0);
}

const GEO = { left: 110, right: 610, top: 120, bottom: 780, net: 450 };

function burst(seat, judge) {
  const y = seat === 0 ? GEO.bottom : GEO.top;
  const n = judge === "perfect" ? 18 : 8;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 1.5 + Math.random() * 4;
    S.particles.push({ x: GEO.left + (GEO.right - GEO.left) / 2 + (Math.random() - 0.5) * 160, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, judge });
  }
}

function drawCourt(court) {
  const W = COURT.w, H = COURT.h;
  // sky / spire backdrop
  ctx.fillStyle = "#0f1114";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#171a1f";
  for (let i = 0; i < 9; i++) {
    const x = 10 + i * 80;
    const h = 120 + ((i * 53) % 140);
    ctx.fillRect(x, H - h, 54, h);
    ctx.fillStyle = "#1d2127";
    ctx.fillRect(x + 8, H - h + 14, 8, h);
    ctx.fillStyle = "#171a1f";
  }
  // deck slab
  ctx.fillStyle = court.stone;
  ctx.fillRect(GEO.left - 60, GEO.top - 80, GEO.right - GEO.left + 120, GEO.bottom - GEO.top + 160);
  ctx.strokeStyle = "#0a0b0d";
  ctx.lineWidth = 6;
  ctx.strokeRect(GEO.left - 60, GEO.top - 80, GEO.right - GEO.left + 120, GEO.bottom - GEO.top + 160);
  // tile seams
  ctx.strokeStyle = "rgba(255,255,255,.045)";
  ctx.lineWidth = 2;
  for (let y = GEO.top - 60; y < GEO.bottom + 80; y += 55) { ctx.beginPath(); ctx.moveTo(GEO.left - 60, y); ctx.lineTo(GEO.right + 60, y); ctx.stroke(); }
  for (let x = GEO.left - 40; x < GEO.right + 60; x += 62) { ctx.beginPath(); ctx.moveTo(x, GEO.top - 80); ctx.lineTo(x, GEO.bottom + 80); ctx.stroke(); }
  // court lines
  ctx.strokeStyle = court.tint;
  ctx.lineWidth = 5;
  ctx.strokeRect(GEO.left, GEO.top, GEO.right - GEO.left, GEO.bottom - GEO.top);
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo((GEO.left + GEO.right) / 2, GEO.top); ctx.lineTo((GEO.left + GEO.right) / 2, GEO.bottom); ctx.stroke();
  const svc = (GEO.bottom - GEO.top) * 0.25;
  ctx.beginPath(); ctx.moveTo(GEO.left, GEO.top + svc); ctx.lineTo(GEO.right, GEO.top + svc); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(GEO.left, GEO.bottom - svc); ctx.lineTo(GEO.right, GEO.bottom - svc); ctx.stroke();
  // net
  ctx.fillStyle = "rgba(233,220,195,.18)";
  ctx.fillRect(GEO.left - 30, GEO.net - 9, GEO.right - GEO.left + 60, 18);
  ctx.strokeStyle = "rgba(233,220,195,.55)";
  ctx.lineWidth = 1.5;
  for (let x = GEO.left - 30; x < GEO.right + 30; x += 12) { ctx.beginPath(); ctx.moveTo(x, GEO.net - 9); ctx.lineTo(x, GEO.net + 9); ctx.stroke(); }
  ctx.fillStyle = "#e9dcc3";
  ctx.fillRect(GEO.left - 36, GEO.net - 16, 8, 32);
  ctx.fillRect(GEO.right + 28, GEO.net - 16, 8, 32);
  // baseline sweet-spot bands
  ctx.fillStyle = "rgba(255,210,122,.10)";
  ctx.fillRect(GEO.left, GEO.bottom - 10, GEO.right - GEO.left, 20);
  ctx.fillRect(GEO.left, GEO.top - 10, GEO.right - GEO.left, 20);
}

function drawBadge(x, y, pack, r = 16) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.closePath();
  ctx.fillStyle = pack.badge.fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = pack.badge.ring;
  ctx.stroke();
  ctx.fillStyle = pack.badge.glyph;
  ctx.beginPath(); ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.35, 0); ctx.lineTo(0, r * 0.55); ctx.lineTo(-r * 0.35, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawStriker(x, y, seat, themePack, badgePack, swing) {
  const dir = seat === 0 ? -1 : 1; // facing toward net
  const c = themePack.rider;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.55, 1.55);
  // shadow
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.beginPath(); ctx.ellipse(0, 26, 34, 9, 0, 0, Math.PI * 2); ctx.fill();
  // board / stance plate
  ctx.fillStyle = c.hullDark;
  ctx.fillRect(-30, 16, 60, 10);
  ctx.fillStyle = c.trim;
  ctx.fillRect(-30, 16, 60, 3);
  // legs
  ctx.strokeStyle = c.hullDark;
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-14, 18); ctx.moveTo(10, 0); ctx.lineTo(14, 18); ctx.stroke();
  // torso (angular)
  ctx.fillStyle = c.hull;
  ctx.beginPath(); ctx.moveTo(-18, -34); ctx.lineTo(18, -34); ctx.lineTo(13, 4); ctx.lineTo(-13, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = c.trim; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = c.core;
  ctx.fillRect(-5, -26, 10, 16);
  // head + visor
  ctx.fillStyle = c.hullDark;
  ctx.beginPath(); ctx.moveTo(-11, -56); ctx.lineTo(11, -56); ctx.lineTo(13, -38); ctx.lineTo(-13, -38); ctx.closePath(); ctx.fill();
  ctx.fillStyle = c.glow;
  ctx.fillRect(-9, -50, 18, 4);
  // racket arm: shoulder -> hand -> racket, swung forward on contact
  const hx = 27 + swing * 6, hy = -20 + dir * (16 + swing * 14);
  ctx.strokeStyle = c.hull; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(13, -28); ctx.lineTo(hx, hy); ctx.stroke();
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(dir * (-0.35 + swing * 0.9));
  ctx.strokeStyle = c.hullDark; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, dir * 9); ctx.stroke();
  ctx.translate(0, dir * 24);
  ctx.fillStyle = "rgba(10,11,13,.55)";
  ctx.beginPath(); ctx.ellipse(0, 0, 12, 16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = c.trim; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(0, 0, 12, 16, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1;
  for (let i = -6; i <= 6; i += 4) { ctx.beginPath(); ctx.moveTo(i, -13); ctx.lineTo(i, 13); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-9, i * 1.6); ctx.lineTo(9, i * 1.6); ctx.stroke(); }
  ctx.restore();
  // off hand
  ctx.strokeStyle = c.hull; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(-13, -28); ctx.lineTo(-24, -14 - dir * 4); ctx.stroke();
  drawBadge(-26, -44, badgePack, 11);
  ctx.restore();
}

function flightPos(m, f, t) {
  const p = Math.max(0, Math.min(1.15, (t - f.launchMs) / (f.arriveMs - f.launchMs)));
  const y0 = f.from === 0 ? GEO.bottom : GEO.top;
  const y1 = f.to === 0 ? GEO.bottom : GEO.top;
  const y = y0 + (y1 - y0) * p;
  const mid = (GEO.left + GEO.right) / 2;
  const lateral = f.shot === "curve" ? f.curve * 150 : f.shot === "smash" ? 40 * (f.id % 2 ? 1 : -1) : 70 * (f.id % 2 ? 1 : -1);
  const bend = Math.sin(Math.PI * Math.min(1, p));
  const x = mid + lateral * (f.shot === "curve" ? bend * 1.1 - p * 0.3 : bend * 0.8);
  const height = Math.sin(Math.PI * Math.min(1, p)) * (f.shot === "smash" ? 18 : 46);
  return { x, y, height, p };
}

function drawTrail(points, trailPack, smash) {
  if (points.length < 2) return;
  for (let i = 1; i < points.length; i++) {
    const a = i / points.length;
    ctx.strokeStyle = i % 2 ? trailPack.trail.a : trailPack.trail.b;
    ctx.globalAlpha = a * 0.85;
    ctx.lineWidth = (smash ? 16 : 10) * a;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(points[i - 1].x, points[i - 1].y); ctx.lineTo(points[i].x, points[i].y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawTimingRing(m, f, t, trailPack) {
  const remain = f.arriveMs - t;
  const window = CURVE_MS + 520;
  if (remain > window || remain < -CURVE_MS) return;
  const y = f.to === 0 ? GEO.bottom : GEO.top;
  const cx = flightPos(m, f, f.arriveMs).x;
  const k = Math.max(0, remain) / window;
  const base = 34;
  const r = base + k * 120;
  // sweet-spot marker
  ctx.strokeStyle = "rgba(255,210,122,.9)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, y, base + 26, (base + 26) * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = trailPack.trail.a;
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(cx, y, r + 26, (r + 26) * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
  // window ticks on the baseline
  ctx.fillStyle = "rgba(255,255,255,.55)";
  ctx.font = "700 16px " + "monospace";
  ctx.textAlign = "center";
}

function draw(t) {
  const m = S.match;
  if (!m) return;
  fitCanvas();
  const court = getCourt(m.courtId);
  const cos = resolveCosmetics(locker);
  ctx.save();
  if (S.shake > 0) { ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake); S.shake *= 0.85; if (S.shake < 0.3) S.shake = 0; }
  drawCourt(court);

  if (m.flight && (m.flight.to === 0 || S.mode === "local")) drawTimingRing(m, m.flight, t, cos.trail);

  // strikers
  const f = m.flight;
  const swingFor = (seat) => {
    const lj = m.lastJudge[seat];
    if (!lj) return 0;
    const dt = t - lj.t;
    return dt >= 0 && dt < 220 ? 1 - dt / 220 : 0;
  };
  const strikerX = (seat) => {
    if (f && f.to === seat) {
      const pos = flightPos(m, f, Math.min(t, f.arriveMs));
      return Math.max(GEO.left + 30, Math.min(GEO.right - 30, pos.x));
    }
    return (GEO.left + GEO.right) / 2;
  };
  // P1 uses equipped theme; rival uses a fixed rival livery so sides stay readable.
  const rivalTheme = { rider: { hull: "#8e3a2e", hullDark: "#3d1712", trim: "#f2b3a4", core: "#ffd2c6", glow: "#ff8a70" } };
  const rivalBadge = { badge: { fill: "#3d1712", ring: "#f2b3a4", glyph: "#ffd2c6" } };
  drawStriker(strikerX(1), GEO.top - 62, 1, rivalTheme, rivalBadge, swingFor(1));
  drawStriker(strikerX(0), GEO.bottom + 62, 0, cos.theme, cos.badge, swingFor(0));

  // serve / point countdown
  if (!S.running) {
    ctx.fillStyle = "rgba(239,232,220,.92)";
    ctx.font = "900 44px 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("TAP STRIKE TO SERVE", COURT.w / 2, GEO.net - 40);
  }

  if (f) {
    const pts = [];
    const steps = 14;
    for (let i = steps; i >= 0; i--) {
      const tt = t - i * 18;
      if (tt < f.launchMs) continue;
      const p = flightPos(m, f, tt);
      pts.push({ x: p.x, y: p.y - p.height });
    }
    drawTrail(pts, cos.trail, f.shot === "smash");
    const p = flightPos(m, f, t);
    const rad = f.shot === "smash" ? 17 : 14;
    ctx.save();
    ctx.shadowColor = cos.trail.trail.a;
    ctx.shadowBlur = f.shot === "smash" ? 34 : 20;
    ctx.fillStyle = cos.trail.bolt.body;
    ctx.beginPath(); ctx.arc(p.x, p.y - p.height, rad, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = cos.trail.bolt.core;
    ctx.beginPath(); ctx.arc(p.x - 3, p.y - p.height - 3, rad * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = cos.trail.bolt.edge;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y - p.height, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    // ground shadow of orb
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rad * 0.9, rad * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    if (f.shot === "smash") {
      ctx.fillStyle = "#ffd27a";
      ctx.font = "900 18px 'Arial Narrow', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SMASH", p.x, p.y - p.height - 26);
    }
  }

  // particles
  for (const pt of S.particles) {
    pt.x += pt.vx; pt.y += pt.vy; pt.life -= 0.035;
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.judge === "perfect" ? "#ffd27a" : pt.judge === "curve" ? "#e9a15a" : "#9fd8c8";
    ctx.fillRect(pt.x, pt.y, 5, 5);
  }
  ctx.globalAlpha = 1;
  S.particles = S.particles.filter((p) => p.life > 0);

  // court name plate
  ctx.fillStyle = "rgba(15,17,20,.7)";
  ctx.fillRect(COURT.w / 2 - 130, 12, 260, 30);
  ctx.fillStyle = court.tint;
  ctx.font = "800 18px 'Arial Narrow', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(m.courtName.toUpperCase() + "  ·  " + m.bpm + " BPM", COURT.w / 2, 33);
  ctx.restore();
}

function frame() {
  if (S.match) {
    if (S.running && !S.frozen) {
      advanceTo(S.match, matchNow());
      drainEvents();
      checkEnd();
      updateHud();
    }
    draw(S.match.timeMs);
  }
  requestAnimationFrame(frame);
}

// ---------- locker UI ----------
function updateLockerUi() {
  locker = readLocker();
  $("shard-pill").textContent = "◆ " + locker.shards;
  $("locker-shards").textContent = "◆ " + locker.shards;
  const cos = resolveCosmetics(locker);
  $("locker-mini").innerHTML =
    "<div class=\"plate-label\">SPIRELOCKER</div>" +
    "<div class=\"lm-row\"><span><i style=\"background:" + cos.theme.rider.hull + "\"></i>AVATAR</span><b>" + cos.theme.name + "</b></div>" +
    "<div class=\"lm-row\"><span><i style=\"background:" + cos.trail.trail.a + "\"></i>TRAIL</span><b>" + cos.trail.name + "</b></div>" +
    "<div class=\"lm-row\"><span><i style=\"background:" + cos.badge.badge.fill + "\"></i>BADGE</span><b>" + cos.badge.name + "</b></div>";
}

function renderLocker() {
  locker = readLocker();
  const grid = $("locker-grid");
  grid.innerHTML = "";
  const all = [...PACKS, ALL_ACCESS];
  for (const p of all) {
    const owned = isOwned(locker, p.id);
    const el = document.createElement("div");
    el.className = "pack";
    el.dataset.pack = p.id;
    const look = p.rider ? p : PACKS[3];
    let html = "<div class=\"swatch\" style=\"background:" + look.rider.hullDark + "\"><div style=\"position:absolute;left:0;right:0;bottom:0;height:10px;background:" + look.trail.a + "\"></div><div style=\"position:absolute;left:14px;top:10px;width:30px;height:34px;background:" + look.rider.hull + ";border:2px solid " + look.rider.trim + "\"></div></div>";
    html += "<h3>" + p.name.toUpperCase() + "</h3><div class=\"price\">" + p.price + (owned ? " · OWNED" : "") + "</div><p>" + p.blurb + "</p>";
    if (p.id !== ALL_ACCESS.id) {
      html += "<div class=\"slot-row\">" + SLOTS.map((s) => "<button type=\"button\" data-slot=\"" + s + "\" data-pack=\"" + p.id + "\" class=\"" + (locker.equipped[s] === p.id ? "on" : "") + "\"" + (owned ? "" : " disabled") + ">" + s.toUpperCase() + "</button>").join("") + "</div>";
    }
    if (!owned) {
      const cost = SHARD_COST[p.id];
      html += "<button type=\"button\" class=\"unlock\" data-unlock=\"" + p.id + "\"" + (locker.shards >= cost ? "" : " disabled") + ">UNLOCK · " + cost + " ◆</button>";
    }
    el.innerHTML = html;
    grid.appendChild(el);
  }
  grid.querySelectorAll("[data-slot]").forEach((b) => b.addEventListener("click", () => {
    locker = writeLocker(equip(locker, b.dataset.slot, b.dataset.pack));
    renderLocker(); updateLockerUi();
  }));
  grid.querySelectorAll("[data-unlock]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.unlock;
    locker = readLocker();
    const cost = SHARD_COST[id];
    if (locker.shards < cost) return;
    locker.shards -= cost;
    locker = writeLocker(unlockPack(locker, id));
    audio.play("synth-chime", { step: 6 });
    renderLocker(); updateLockerUi();
  }));
  updateLockerUi();
}

// ---------- input ----------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-start").addEventListener("click", () => { if (S.match && S.match.phase === "matchover") newMatch(S.mode); startMatch(); });
$("btn-mute").addEventListener("click", () => { const m = audio.toggleMute(); $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON"; $("btn-mute").setAttribute("aria-pressed", String(m)); });
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
$("btn-locker").addEventListener("click", () => { renderLocker(); $("locker").hidden = false; });
$("btn-locker-close").addEventListener("click", () => { $("locker").hidden = true; });
$("locker").addEventListener("click", (e) => { if (e.target === $("locker")) $("locker").hidden = true; });
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch { $("btn-share").textContent = "SELECT CARD"; }
});

function bindPad(el, seat) {
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); strike(seat); });
}
bindPad($("pad-p1"), 0);
bindPad($("pad-p2"), 1);
$("stage").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (S.mode === "local") {
    const rect = $("stage").getBoundingClientRect();
    strike(e.clientY - rect.top < rect.height / 2 ? 1 : 0);
  } else strike(0);
});
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (!$("locker").hidden) { if (e.code === "Escape") $("locker").hidden = true; return; }
  if (S.mode === "local") {
    if (e.code === "KeyF" || e.code === "Space") { e.preventDefault(); strike(0); }
    if (e.code === "KeyL" || e.code === "Enter") { e.preventDefault(); strike(1); }
  } else if (e.code === "Space" || e.code === "Enter" || e.code === "KeyF" || e.code === "KeyJ") {
    e.preventDefault();
    strike(0);
  }
});
window.addEventListener("storage", (e) => { if (e.key === "spire_locker_v1") updateLockerUi(); });
window.addEventListener("resize", fitCanvas);

setMode("bot");
updateLockerUi();
requestAnimationFrame(frame);

// QA hooks
window.__SPIRERALLY__ = {
  state: S,
  setMode,
  startMatch,
  strike,
  getLocker: () => readLocker(),
  snapshot() {
    const m = S.match;
    return { mode: S.mode, running: S.running, phase: m.phase, score: m.score.slice(), rally: m.rally, timeMs: Math.round(m.timeMs), flight: m.flight ? { to: m.flight.to, shot: m.flight.shot, arriveMs: Math.round(m.flight.arriveMs) } : null, locker: readLocker() };
  },
  // Freeze a visually rich mid-rally moment: orb nearing the player's baseline, timing ring closing.
  showcase() {
    setMode("bot");
    startMatch();
    const m = S.match;
    let guard = 0;
    while (guard++ < 400 && m.phase !== "matchover") {
      const f = m.flight;
      if (m.phase === "rally" && f && f.to === 0) {
        const t = f.arriveMs + (guard % 3 === 0 ? -120 : 10);
        advanceTo(m, t);
        if (m.flight === f) applyStrike(m, 0, t);
        if (m.stats[0].returns >= 4) break;
        continue;
      }
      const next = m.phase === "rally" && f ? f.arriveMs : m.nextServeMs;
      advanceTo(m, next + 0.01);
      if (m.phase === "rally" && m.flight && m.flight.to === 1) advanceTo(m, m.flight.arriveMs + CURVE_MS + 1);
    }
    // advance until the orb is incoming to the player and close to the baseline
    guard = 0;
    while (guard++ < 200) {
      const f = m.flight;
      if (m.phase === "rally" && f && f.to === 0) { advanceTo(m, f.arriveMs - 150); break; }
      if (m.phase === "rally" && f && f.to === 1) { advanceTo(m, f.arriveMs + CURVE_MS + 1); continue; }
      if (m.phase === "serve" || m.phase === "point") { advanceTo(m, m.nextServeMs + 0.01); continue; }
      break;
    }
    S.running = true;
    S.frozen = true;
    S.lastSeq = m.eventSeq;
    $("judge-plate").textContent = "SMASH!";
    $("judge-plate").className = "judge-plate perfect";
    hideBanner();
    updateHud();
    return this.snapshot();
  }
};

window.__FORGE_SMOKE__ = async () => {
  const m = createMatch({ mode: "bot", courtId: 1 });
  let guard = 0;
  while (guard++ < 50) {
    const f = m.flight;
    if (m.phase === "rally" && f && f.to === 0) break;
    if (m.phase === "rally" && f) { advanceTo(m, f.arriveMs + CURVE_MS + 1); continue; }
    advanceTo(m, m.nextServeMs + 0.01);
  }
  const r = applyStrike(m, 0, m.flight.arriveMs);
  return { ok: Boolean(S.match) && r.judge === "perfect", judge: r.judge, mode: S.mode, courts: COURTS.length };
};
