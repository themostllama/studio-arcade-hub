import {
  WORLD_W,
  WORLD_H,
  SHELLS,
  botChooseShot,
  buildDailyShareCard,
  cloneMatch,
  createMatch,
  currentWind,
  dailySpec,
  fireShot,
  previewArc,
  randomSpec,
  shellAvailable,
  terrainAt,
  utcDateKey
} from "./shared/ballistics.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("field");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "bunkerblitz_muted", masterGain: 0.6 });
audio.attachAutoUnlock();

const COL = {
  bg: "#0d1512",
  grid: "rgba(111,148,120,0.13)",
  gridMajor: "rgba(111,148,120,0.26)",
  terrain: "#3e5c4a",
  terrainDark: "#243a2d",
  contour: "rgba(168,200,170,0.28)",
  brass: "#eab308",
  tracer: "#ff5a1f",
  ink: "#d9e4d6",
  muted: "#8aa392"
};

const S = {
  mode: "bot",
  match: null,
  seedLabel: "",
  date: utcDateKey(),
  angle: 45,
  power: 70,
  shell: "he",
  busy: false,
  anim: null,
  trails: [],
  craters: [],
  scorch: [],
  log: [],
  online: null, // { code, token, seat, revision, status, poll }
  playerShots: [],
  startedAt: performance.now(),
  banner: null,
  lastReport: null,
  shake: 0
};

// ---------- audio (procedural) ----------
function actx() {
  audio.unlock();
  return globalThis.__bbctx || null;
}
let sfxCtx = null, sfxMaster = null;
function ensureSfx() {
  if (sfxCtx) return sfxCtx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  sfxCtx = new AC();
  sfxMaster = sfxCtx.createGain();
  sfxMaster.gain.value = audio.isMuted() ? 0 : 0.7;
  sfxMaster.connect(sfxCtx.destination);
  return sfxCtx;
}
function noiseBuffer(c, seconds) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function sfxBoom() {
  const c = ensureSfx(); if (!c || audio.isMuted()) return;
  if (c.state === "suspended") c.resume().catch(() => {});
  const now = c.currentTime;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(150, now); o.frequency.exponentialRampToValueAtTime(38, now + 0.35);
  g.gain.setValueAtTime(0.9, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
  o.connect(g); g.connect(sfxMaster); o.start(now); o.stop(now + 0.5);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.25);
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900;
  const ng = c.createGain(); ng.gain.setValueAtTime(0.5, now); ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  n.connect(lp); lp.connect(ng); ng.connect(sfxMaster); n.start(now);
}
function sfxWhistle(dur) {
  const c = ensureSfx(); if (!c || audio.isMuted()) return;
  const now = c.currentTime;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(2100, now);
  o.frequency.exponentialRampToValueAtTime(620, now + Math.max(0.3, dur));
  g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.08, now + 0.08);
  g.gain.setValueAtTime(0.08, now + Math.max(0.3, dur) * 0.85);
  g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.3, dur));
  o.connect(g); g.connect(sfxMaster); o.start(now); o.stop(now + dur + 0.05);
}
function sfxExplosion(big = true) {
  const c = ensureSfx(); if (!c || audio.isMuted()) return;
  const now = c.currentTime;
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 1.2);
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(big ? 1400 : 2200, now); lp.frequency.exponentialRampToValueAtTime(120, now + 0.9);
  const g = c.createGain(); g.gain.setValueAtTime(big ? 0.9 : 0.5, now); g.gain.exponentialRampToValueAtTime(0.001, now + (big ? 1.1 : 0.6));
  n.connect(lp); lp.connect(g); g.connect(sfxMaster); n.start(now);
  const o = c.createOscillator(); const og = c.createGain();
  o.type = "triangle"; o.frequency.setValueAtTime(90, now); o.frequency.exponentialRampToValueAtTime(28, now + 0.6);
  og.gain.setValueAtTime(0.6, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
  o.connect(og); og.connect(sfxMaster); o.start(now); o.stop(now + 0.75);
  S.shake = big ? 10 : 5;
}
function sfxClick() { audio.play("hardware-click"); }

// ---------- persistence ----------
function lsGet(k, fallback) { try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

async function api(pathname, opts) {
  try {
    const res = await fetch(pathname, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

// ---------- match setup ----------
function freshSeed() { return Math.random().toString(36).slice(2, 8).toUpperCase(); }

function startMatch(mode, opts = {}) {
  stopPolling();
  S.mode = mode;
  S.trails = []; S.craters = []; S.scorch = []; S.log = [];
  $("contact-line").textContent = "SPOTTER STANDING BY";
  $("banner").hidden = true; S.playerShots = []; S.anim = null; S.busy = false; S.banner = null;
  S.startedAt = performance.now();
  if (mode === "daily") {
    S.date = opts.date || utcDateKey();
    const spec = dailySpec(S.date);
    S.match = createMatch({ ...spec, dateStr: S.date });
    S.seedLabel = "DAILY RIDGE · " + S.date;
  } else {
    const seed = opts.seed || freshSeed();
    const spec = randomSpec(seed);
    S.match = createMatch({ ...spec, seed });
    S.seedLabel = (mode === "local" ? "LOCAL RIDGE · " : "SKIRMISH RIDGE · ") + seed;
  }
  if (mode === "online") {
    S.match = null;
    S.seedLabel = "ONLINE ROOM";
  }
  $("share-card").textContent = "Finish today's ridge to mint a spotter card.";
  updateModeUi();
  syncUi();
  setStatus(mode === "online" ? "CREATE A ROOM OR JOIN WITH A 4-LETTER CODE" : "SET ELEVATION · READ THE WIND · FIRE");
}

function humanSeat() {
  if (S.mode === "online") return S.online ? S.online.seat : null;
  if (S.mode === "local") return S.match ? S.match.current : 0;
  return 0;
}

function isHumanTurn() {
  if (!S.match || S.match.over) return false;
  if (S.mode === "online") {
    if (!S.online || S.online.status !== "active") return false;
    return S.match.current === S.online.seat;
  }
  if (S.mode === "local") return true;
  return S.match.current === 0;
}

// ---------- firing ----------
async function fire() {
  if (S.busy || !isHumanTurn()) return;
  const m = S.match;
  const seat = m.current;
  const shot = { angle: S.angle, power: S.power, shell: S.shell };
  if (!shellAvailable(m.players[seat], shot.shell)) shot.shell = "he";
  S.busy = true;
  syncUi();

  if (S.mode === "online") {
    const r = await api("/api/rooms/" + S.online.code + "/fire", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: S.online.token, expectedRevision: S.online.revision, ...shot })
    });
    if (r.status === 200) {
      S.online.revision = r.data.room.revision;
      S.online.status = r.data.room.status;
      await animateShot(r.data.report);
      S.match = r.data.room.match;
      S.busy = false;
      afterShotResolved();
    } else {
      S.busy = false;
      if (r.data.room) applyRoom(r.data.room);
      setStatus(r.status === 0 ? "ROOM SERVER UNREACHABLE" : (r.data.message || "SHOT REJECTED").toUpperCase());
      syncUi();
    }
    return;
  }

  if (seat === 0 || S.mode === "local") S.playerShots.push(shot);
  const report = fireShot(m, shot);
  await animateShot(report);
  S.busy = false;
  afterShotResolved();
  if (!m.over && (S.mode === "bot" || S.mode === "daily") && m.current === 1) {
    await botTurn();
  }
}

async function botTurn() {
  S.busy = true;
  setStatus("BALLISTIC BOT RANGING…");
  syncUi();
  await wait(650);
  const pick = botChooseShot(S.match, { skill: S.mode === "daily" ? 0.9 : 0.85 });
  const report = fireShot(S.match, pick);
  S.busy = false;
  await animateShot(report);
  afterShotResolved();
}

function afterShotResolved() {
  const m = S.match;
  if (!m) return;
  if (m.over) {
    finishMatch();
  } else {
    const who = m.current === 0 ? "ALPHA" : "BRAVO";
    if (S.mode === "local") setStatus("PASS TO " + who + " · SET ELEVATION AND FIRE");
    else if (S.mode === "online") setStatus(m.current === S.online?.seat ? "YOUR TURN · " + who : "WAITING FOR RIVAL…");
    else setStatus(m.current === 0 ? "YOUR TURN · ALPHA" : "BOT TURN");
  }
  // reset shell if depleted
  const seat = m.current;
  if (m.players[seat] && !shellAvailable(m.players[seat], S.shell)) S.shell = "he";
  syncUi();
}

function finishMatch() {
  const m = S.match;
  let text;
  const seat = S.mode === "online" ? S.online?.seat : 0;
  if (m.winner === -1) text = "DRAW\nBOTH TURRETS SPENT";
  else if (S.mode === "local") text = (m.winner === 0 ? "ALPHA" : "BRAVO") + " WINS THE RIDGE";
  else text = m.winner === seat ? "RIDGE SECURED\nVICTORY" : "TURRET LOST\nDEFEAT";
  S.banner = text;
  $("banner").hidden = false;
  $("banner").textContent = text;
  setStatus("MATCH OVER · " + text.replace("\n", " · "));
  if (S.mode === "daily") recordDaily();
}

function recordDaily() {
  const m = S.match;
  const card = buildDailyShareCard(S.date, m, 0);
  $("share-card").textContent = card;
  const rec = lsGet("bunkerblitz_daily", {});
  rec[S.date] = { won: m.winner === 0, shots: m.players[0].shots };
  lsSet("bunkerblitz_daily", rec);
  $("daily-streak").textContent = "STREAK " + dailyStreak();
  api("/api/daily/result", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date: S.date, shots: S.playerShots, expectedRevision: 0, timeMs: performance.now() - S.startedAt })
  });
}

function dailyStreak() {
  const rec = lsGet("bunkerblitz_daily", {});
  let streak = 0;
  const d = new Date(S.date + "T00:00:00Z");
  while (rec[d.toISOString().slice(0, 10)]?.won) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
  return streak;
}

// ---------- animation ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function animateShot(report) {
  return new Promise((resolve) => {
    sfxBoom();
    const flightMs = Math.min(2600, Math.max(700, report.flightTime * 650));
    sfxWhistle(flightMs / 1000);
    S.anim = { report, start: performance.now(), flightMs, phase: "fly", resolvedTerrain: null, explosions: [] };
    // snapshot terrain before blasts for drawing during flight: we already mutated match; reconstruct by drawing craters after impact.
    const tick = () => {
      const a = S.anim;
      if (!a) return resolve();
      const el = performance.now() - a.start;
      if (a.phase === "fly" && el >= a.flightMs) {
        a.phase = "boom";
        a.boomStart = performance.now();
        const blasts = report.events.filter((e) => e.type === "blast");
        if (blasts.length) sfxExplosion(report.shell !== "cluster");
        for (const b of blasts) { S.craters.push({ x: b.x, y: b.y, r: b.radius, t: performance.now() }); S.scorch.push({ x: b.x, r: b.radius, shell: b.shell }); }
        for (const p of report.paths) S.trails.push(p);
        if (S.trails.length > 6) S.trails.splice(0, S.trails.length - 6);
        pushLog(report);
      }
      if (a.phase === "boom" && performance.now() - a.boomStart > 900) {
        S.anim = null;
        return resolve();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function pushLog(r) {
  const who = r.shooter === 0 ? "ALPHA" : "BRAVO";
  const dealt = r.damage[1 - r.shooter];
  const self = r.damage[r.shooter];
  const miss = r.events.every((e) => e.type !== "blast");
  let txt = who + " " + SHELLS[r.shell].short + " " + r.angle + "°/" + r.power + "% → ";
  txt += miss ? "OFF MAP" : dealt > 0 ? "HIT −" + dealt : "MISS";
  if (self > 0) txt += " (SELF −" + self + ")";
  S.log.unshift({ who: r.shooter, txt });
  if (S.log.length > 14) S.log.pop();
  $("contact-line").textContent = txt;
  renderLog();
}

function renderLog() {
  $("log").innerHTML = S.log.map((l) => '<li class="' + (l.who === 0 ? "a" : "b") + '">' + l.txt + "</li>").join("") || '<li>No shells fired yet.</li>';
}

// ---------- rendering ----------
const sx = (x) => x;
const sy = (y) => WORLD_H - y;

let VIEW_TOP = 0; // world-y of the top of the canvas when the canvas is taller than the world
function fitCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(Math.max(rect.height, rect.width * 0.5) * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
function drawField(now) {
  fitCanvas();
  const m = S.match;
  const scale = canvas.width / WORLD_W;
  VIEW_TOP = canvas.height / scale - WORLD_H;
  ctx.setTransform(scale, 0, 0, scale, 0, VIEW_TOP * scale);
  ctx.save();
  if (S.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    S.shake *= 0.86;
  }
  // backdrop
  const g = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  g.addColorStop(0, "#0f1a15");
  g.addColorStop(1, "#0a110d");
  ctx.fillStyle = g;
  ctx.fillRect(-20, -VIEW_TOP - 20, WORLD_W + 40, WORLD_H + VIEW_TOP + 40);

  // rangefinder grid
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD_W; x += 25) {
    ctx.strokeStyle = x % 100 === 0 ? COL.gridMajor : COL.grid;
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, WORLD_H); ctx.stroke();
  }
  for (let y = 0; y <= WORLD_H + VIEW_TOP; y += 25) {
    ctx.strokeStyle = y % 100 === 0 ? COL.gridMajor : COL.grid;
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(WORLD_W, y + 0.5); ctx.stroke();
  }
  // range ticks
  ctx.fillStyle = "rgba(217,228,214,0.45)";
  ctx.font = "11px " + "Menlo, monospace";
  for (let x = 100; x < WORLD_W; x += 100) ctx.fillText(String(x), x + 3, 14);
  for (let e = 100; e < WORLD_H + VIEW_TOP; e += 100) ctx.fillText("EL " + e, 4, sy(e) - 3);

  if (!m) {
    drawLobby();
    drawReticleOverlay(now);
    ctx.restore();
    return;
  }

  // terrain
  const t = S.anim && S.anim.report.terrainBefore && S.anim.phase === "fly" ? S.anim.report.terrainBefore : m.terrain;
  ctx.beginPath();
  ctx.moveTo(0, WORLD_H);
  for (let x = 0; x <= WORLD_W; x += 2) ctx.lineTo(x, sy(t[x]));
  ctx.lineTo(WORLD_W, WORLD_H);
  ctx.closePath();
  const tg = ctx.createLinearGradient(0, sy(360), 0, WORLD_H);
  tg.addColorStop(0, "#46684f");
  tg.addColorStop(0.5, COL.terrain);
  tg.addColorStop(1, COL.terrainDark);
  ctx.fillStyle = tg;
  ctx.fill();
  // contour bands (topographic lines offset below surface)
  for (let k = 1; k <= 7; k++) {
    ctx.beginPath();
    for (let x = 0; x <= WORLD_W; x += 3) {
      const y = sy(t[x] - k * 22);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = COL.contour;
    ctx.lineWidth = k % 2 ? 0.8 : 1.2;
    ctx.stroke();
  }
  // surface line
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 2) { const y = sy(t[x]); if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.strokeStyle = "#a9c9a4";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // hatch ticks under surface
  ctx.strokeStyle = "rgba(169,201,164,0.35)";
  ctx.lineWidth = 1;
  for (let x = 6; x < WORLD_W; x += 14) {
    const y = sy(t[x]);
    ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x - 4, y + 8); ctx.stroke();
  }

  // persistent blast scorch on the crater floor
  for (const s of S.scorch) {
    const y = sy(terrainAt(m.terrain, Math.max(0, Math.min(WORLD_W, s.x))));
    const g2 = ctx.createRadialGradient(s.x, y, 1, s.x, y, s.r * 0.9);
    g2.addColorStop(0, "rgba(20,12,6,0.75)");
    g2.addColorStop(0.7, "rgba(60,32,14,0.35)");
    g2.addColorStop(1, "rgba(60,32,14,0)");
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x <= WORLD_W; x += 2) { const yy = sy(m.terrain[x]); if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
    ctx.lineTo(WORLD_W, WORLD_H); ctx.lineTo(0, WORLD_H); ctx.closePath();
    ctx.clip();
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.ellipse(s.x, y + 4, s.r * 0.95, s.r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,90,31,0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const xa = Math.max(0, Math.floor(s.x - s.r)), xb = Math.min(WORLD_W, Math.ceil(s.x + s.r));
    for (let x = xa; x <= xb; x += 2) { const yy = sy(m.terrain[x]) + 1; if (x === xa) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
    ctx.stroke();
  }

  // previous trails
  for (const tr of S.trails) {
    ctx.fillStyle = "rgba(234,179,8,0.28)";
    for (let i = 0; i < tr.length; i += 2) { ctx.beginPath(); ctx.arc(sx(tr[i][0]), sy(tr[i][1]), 1.4, 0, Math.PI * 2); ctx.fill(); }
  }

  // turrets
  drawTurret(m, 0, now);
  drawTurret(m, 1, now);

  // aim preview
  if (!S.anim && !m.over && isHumanTurn()) {
    const seat = m.current;
    const arc = previewArc(m, seat, S.angle, S.power, 40);
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "rgba(234,179,8,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    arc.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], sy(p[1])); else ctx.lineTo(p[0], sy(p[1])); });
    ctx.stroke();
    ctx.setLineDash([]);
    const end = arc[arc.length - 1];
    ctx.strokeStyle = COL.brass;
    ctx.beginPath(); ctx.arc(end[0], sy(end[1]), 5, 0, Math.PI * 2); ctx.stroke();
  }

  // shot animation
  if (S.anim) drawAnim(now);

  // crater flashes
  for (const c of S.craters) {
    const age = (now - c.t) / 1000;
    if (age < 1.2) {
      ctx.strokeStyle = "rgba(255,90,31," + (1 - age / 1.2) * 0.8 + ")";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, sy(c.y), c.r * (0.4 + age * 0.9), Math.PI, Math.PI * 2); ctx.stroke();
    }
  }
  S.craters = S.craters.filter((c) => now - c.t < 1500);

  drawReticleOverlay(now);
  ctx.restore();
}

function drawAnim(now) {
  const a = S.anim;
  const r = a.report;
  const prog = Math.min(1, (now - a.start) / a.flightMs);
  const split = r.events.find((e) => e.type === "split");
  r.paths.forEach((path, pi) => {
    if (!Array.isArray(path) || path.length < 2) return;
    let local = prog;
    if (split && pi > 0) {
      // bomblets fly during second half
      if (prog < 0.5) return;
      local = (prog - 0.5) * 2;
    }
    if (split && pi === 0) local = Math.min(1, prog * 2);
    let idx = Math.min(path.length - 1, Math.floor(local * (path.length - 1)));
    if (!Number.isFinite(idx) || idx < 0) idx = 0;
    ctx.strokeStyle = pi === 0 ? "rgba(255,90,31,0.55)" : "rgba(255,140,70,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= idx; i++) { if (!path[i]) continue; if (i === 0) ctx.moveTo(path[i][0], sy(path[i][1])); else ctx.lineTo(path[i][0], sy(path[i][1])); }
    ctx.stroke();
    if (a.phase === "fly" && local < 1) {
      const p = path[idx];
      if (!p) return;
      ctx.fillStyle = COL.tracer;
      ctx.shadowColor = COL.tracer; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(p[0], sy(p[1]), pi === 0 ? 4 : 3, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  });
  if (a.phase === "boom") {
    const bt = (now - a.boomStart) / 900;
    for (const e of r.events) {
      if (e.type !== "blast") continue;
      const rad = e.radius * (0.3 + bt * 1.1);
      const grd = ctx.createRadialGradient(e.x, sy(e.y), 2, e.x, sy(e.y), rad);
      grd.addColorStop(0, "rgba(255,236,170," + (1 - bt) + ")");
      grd.addColorStop(0.45, "rgba(255,90,31," + (1 - bt) * 0.9 + ")");
      grd.addColorStop(1, "rgba(255,90,31,0)");
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(e.x, sy(e.y), rad, 0, Math.PI * 2); ctx.fill();
      for (const dmgIdx of [0, 1]) {
        if (e.damage[dmgIdx] > 0) {
          const p = S.match.players[dmgIdx];
          ctx.fillStyle = "rgba(255,236,170," + (1 - bt) + ")";
          ctx.font = "bold 20px Menlo, monospace";
          ctx.fillText("−" + e.damage[dmgIdx], p.x - 14, sy(p.y) - 40 - bt * 30);
        }
      }
    }
  }
}

function drawTurret(m, i, now) {
  const p = m.players[i];
  const x = p.x, y = sy(p.y);
  const col = i === 0 ? COL.brass : COL.tracer;
  const dead = p.armor <= 0;
  // bunker base
  ctx.fillStyle = "#1a2a21";
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - 20, y + 2); ctx.lineTo(x - 16, y - 10); ctx.lineTo(x + 16, y - 10); ctx.lineTo(x + 20, y + 2);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = dead ? "#3a3a3a" : "#2c4436";
  ctx.beginPath(); ctx.arc(x, y - 10, 9, Math.PI, 0); ctx.fill(); ctx.stroke();
  // barrel
  let ang = 45;
  const active = m.current === i && !m.over;
  if (active && (S.mode === "local" || i === humanSeat() || (S.mode !== "online" && i === 0))) ang = S.angle;
  else if (S.anim && S.anim.report.shooter === i) ang = S.anim.report.angle;
  const dir = i === 0 ? 1 : -1;
  const rad = (ang * Math.PI) / 180;
  ctx.strokeStyle = dead ? "#666" : col;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + dir * Math.cos(rad) * 26, y - 14 - Math.sin(rad) * 26); ctx.stroke();
  // label + armor
  ctx.fillStyle = col;
  ctx.font = "bold 12px Menlo, monospace";
  ctx.fillText(i === 0 ? "ALPHA" : "BRAVO", x - 18, y - 48);
  ctx.fillStyle = "rgba(8,16,12,0.8)";
  ctx.fillRect(x - 20, y - 44, 40, 5);
  ctx.fillStyle = col;
  ctx.fillRect(x - 20, y - 44, 40 * (p.armor / 100), 5);
  if (active && !S.anim) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    const pulse = 24 + Math.sin(now / 200) * 2;
    ctx.beginPath(); ctx.moveTo(x - pulse, y - 70); ctx.lineTo(x - pulse + 6, y - 70); ctx.moveTo(x + pulse, y - 70); ctx.lineTo(x + pulse - 6, y - 70); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - 70 - 8); ctx.lineTo(x, y - 70 - 2); ctx.stroke();
  }
  if (dead) {
    ctx.fillStyle = "rgba(120,120,120,0.5)";
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + k * 6 - 6, y - 30 - ((now / 30 + k * 20) % 50), 6 + k * 2, 0, Math.PI * 2); ctx.fill(); }
  }
}

function drawReticleOverlay(now) {
  // corner brackets
  ctx.strokeStyle = "rgba(234,179,8,0.55)";
  ctx.lineWidth = 1.5;
  const L = 26, pad = 10;
  const topY = -VIEW_TOP + pad;
  for (const [cx, cy, dx, dy] of [[pad, topY, 1, 1], [WORLD_W - pad, topY, -1, 1], [pad, WORLD_H - pad, 1, -1], [WORLD_W - pad, WORLD_H - pad, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(cx + dx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * L); ctx.stroke();
  }
  // central elevation reticle (subtle)
  ctx.strokeStyle = "rgba(234,179,8,0.22)";
  ctx.lineWidth = 1;
  const cx = WORLD_W / 2, cy = WORLD_H * 0.36;
  ctx.beginPath(); ctx.arc(cx, cy, 46, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 80, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 110, cy); ctx.lineTo(cx - 30, cy); ctx.moveTo(cx + 30, cy); ctx.lineTo(cx + 110, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - 110); ctx.lineTo(cx, cy - 30); ctx.stroke();
  for (let k = -4; k <= 4; k++) {
    if (!k) continue;
    ctx.beginPath(); ctx.moveTo(cx - (k % 2 ? 4 : 8), cy + k * 12); ctx.lineTo(cx + (k % 2 ? 4 : 8), cy + k * 12); ctx.stroke();
  }
  void now;
}

function drawLobby() {
  ctx.fillStyle = "rgba(217,228,214,0.85)";
  ctx.font = "bold 28px Menlo, monospace";
  ctx.textAlign = "center";
  const o = S.online;
  let line1 = "ONLINE ROOM LINK";
  let line2 = "CREATE A ROOM OR ENTER A 4-LETTER CODE";
  if (o && o.status === "waiting") { line1 = "ROOM " + o.code; line2 = "WAITING FOR RIVAL GUNNER TO JOIN…"; }
  else if (o && o.offline) { line1 = "ONLINE ROOMS NEED THE HOSTED SERVER"; line2 = "TRY 2P LOCAL PASS-AND-PLAY INSTEAD"; }
  ctx.fillText(line1, WORLD_W / 2, WORLD_H / 2 - 10);
  ctx.font = "16px Menlo, monospace";
  ctx.fillStyle = COL.brass;
  ctx.fillText(line2, WORLD_W / 2, WORLD_H / 2 + 24);
  ctx.textAlign = "left";
}

function frame(now) {
  drawField(now);
  requestAnimationFrame(frame);
}

// ---------- UI ----------
function setStatus(t) { $("status-line").textContent = t; }

function updateModeUi() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
  $("daily-panel").hidden = S.mode !== "daily";
  $("online-panel").hidden = S.mode !== "online";
  $("btn-new").hidden = S.mode === "daily" || S.mode === "online";
  if (S.mode === "daily") {
    $("daily-date").textContent = "UTC " + S.date;
    $("daily-streak").textContent = "STREAK " + dailyStreak();
  }
  $("ridge-label").textContent = S.seedLabel;
  const names = { bot: "VS BALLISTIC BOT", daily: "DAILY RIDGE · VS BOT", local: "2P PASS-AND-PLAY", online: "ONLINE ROOM DUEL" };
  $("turn-name").textContent = names[S.mode];
}

function syncUi() {
  const m = S.match;
  $("angle-out").textContent = S.angle + "°";
  $("power-out").textContent = S.power + "%";
  $("angle").value = S.angle;
  $("power").value = S.power;
  const seat = m ? m.current : 0;
  const p = m ? m.players[seat] : null;
  document.querySelectorAll(".shell").forEach((b) => {
    const id = b.dataset.shell;
    b.classList.toggle("active", id === S.shell);
    b.setAttribute("aria-checked", id === S.shell ? "true" : "false");
    const ammo = p ? (id === "he" ? "∞" : String(p.ammo[id])) : "–";
    b.querySelector("[data-ammo]").textContent = ammo;
    b.disabled = Boolean(p && !shellAvailable(p, id));
  });
  $("btn-fire").disabled = S.busy || !isHumanTurn();
  if (!m) {
    $("range-readout").textContent = S.online?.code ? "ROOM " + S.online.code + " · " + (S.online.status === "waiting" ? "AWAITING RIVAL" : "LINK") : "NO ROOM LINKED";
    $("wind-val").textContent = "—";
    $("wind-needle").style.width = "0%";
    $("armor-a").style.width = "0%"; $("armor-b").style.width = "0%";
    $("armor-a-val").textContent = "—"; $("armor-b-val").textContent = "—";
    $("turn-kicker").textContent = S.online ? (S.online.status === "waiting" ? "ROOM " + S.online.code + " · STANDBY" : "ROOM LINK") : "ROOM LINK";
    $("revision-pill").textContent = S.online ? "ROOM " + S.online.code : "STANDBY";
    return;
  }
  const a = m.players[0], b = m.players[1];
  $("armor-a").style.width = a.armor + "%"; $("armor-b").style.width = b.armor + "%";
  $("armor-a-val").textContent = String(a.armor); $("armor-b-val").textContent = String(b.armor);
  const w = currentWind(m);
  $("wind-val").textContent = (w > 0 ? "→ " : w < 0 ? "← " : "") + Math.abs(w) + " KT";
  const needle = $("wind-needle");
  const mag = Math.abs(w) / 10 * 50;
  needle.style.width = mag + "%";
  if (w >= 0) { needle.style.left = "50%"; needle.style.right = "auto"; }
  else { needle.style.right = "50%"; needle.style.left = "auto"; }
  $("revision-pill").textContent = "TURN " + String(Math.min(m.turn + 1, 60)).padStart(2, "0");
  let kicker;
  if (m.over) kicker = "CEASE FIRE";
  else if (S.busy && S.anim) kicker = "SHELL IN FLIGHT";
  else if (S.mode === "online") kicker = m.current === S.online?.seat ? "YOUR SHOT · " + (m.current === 0 ? "ALPHA" : "BRAVO") : "RIVAL AIMING…";
  else if ((S.mode === "bot" || S.mode === "daily") && m.current === 1) kicker = "BOT · BRAVO";
  else kicker = (m.current === 0 ? "ALPHA" : "BRAVO") + " TO FIRE";
  $("turn-kicker").textContent = kicker;
  const dx = Math.abs(b.x - a.x), dy = b.y - a.y;
  $("range-readout").textContent = "RNG " + Math.round(dx) + " M · ΔEL " + (dy >= 0 ? "+" : "") + Math.round(dy) + " M";
  if (!m.over) $("banner").hidden = true;
  renderLog();
}

// ---------- online ----------
let pollTimer = null;
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

function applyRoom(room) {
  if (!S.online) return;
  const prevRev = S.online.revision;
  S.online.revision = room.revision;
  S.online.status = room.status;
  if (room.seat !== null && room.seat !== undefined) S.online.seat = room.seat;
  if (room.status === "waiting") { S.match = null; $("room-status").textContent = "Room " + room.code + " — share this code with your rival."; setStatus("ROOM " + room.code + " CREATED · SHARE THE CODE WITH YOUR RIVAL"); syncUi(); return; }
  if (!S.match || room.revision !== prevRev) {
    if (S.match && room.lastShot && room.revision === prevRev + 1 && !S.busy) {
      S.busy = true;
      S.match = room.match; // terrain after shot; animation overlays
      animateShot(room.lastShot).then(() => { S.busy = false; S.match = room.match; afterShotResolved(); });
    } else if (!S.busy) {
      S.match = room.match;
      if (room.status !== "waiting") S.seedLabel = "ONLINE ROOM · " + room.code;
      $("ridge-label").textContent = S.seedLabel;
      afterShotResolved();
    }
  }
  setStatus(room.status === "waiting" ? "ROOM " + room.code + " CREATED · SHARE THE CODE WITH YOUR RIVAL" : $("status-line").textContent);
  $("room-status").textContent = "Room " + room.code + " · you are " + (S.online.seat === 0 ? "ALPHA" : "BRAVO") + " · rev " + room.revision;
  syncUi();
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    if (!S.online || S.mode !== "online") return;
    const r = await api("/api/rooms/" + S.online.code + "?token=" + encodeURIComponent(S.online.token));
    if (r.status === 200 && !S.busy) applyRoom(r.data.room);
  }, 900);
}

async function createRoom() {
  const r = await api("/api/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (r.status !== 200 || !r.data.code) { S.online = { offline: true }; S.match = null; $("room-status").textContent = "Online rooms need the hosted server. Try 2P Local."; syncUi(); return; }
  S.online = { code: r.data.code, token: r.data.token, seat: 0, revision: -1, status: "waiting" };
  lsSet("bunkerblitz_room", S.online);
  S.match = null;
  applyRoom(r.data.room);
  startPolling();
}

async function joinRoom() {
  const code = $("room-input").value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) { $("room-status").textContent = "Enter a 4-letter room code."; return; }
  const saved = lsGet("bunkerblitz_room", null);
  const body = { code };
  if (saved && saved.code === code) body.token = saved.token;
  const r = await api("/api/rooms/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status !== 200) { $("room-status").textContent = r.status === 0 ? "Online rooms need the hosted server." : (r.data.message || "Could not join."); return; }
  S.online = { code, token: r.data.token, seat: r.data.seat, revision: -1, status: r.data.room.status };
  lsSet("bunkerblitz_room", S.online);
  S.match = null;
  applyRoom(r.data.room);
  startPolling();
}

// ---------- events ----------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  sfxClick();
  const mode = b.dataset.mode;
  startMatch(mode);
  if (mode === "online") { S.online = null; syncUi(); }
}));
$("angle").addEventListener("input", (e) => { S.angle = Number(e.target.value); syncUi(); });
$("power").addEventListener("input", (e) => { S.power = Number(e.target.value); syncUi(); });
document.querySelectorAll(".step").forEach((b) => b.addEventListener("click", () => {
  const k = b.dataset.adj, d = Number(b.dataset.d);
  if (k === "angle") S.angle = Math.max(5, Math.min(88, S.angle + d));
  else S.power = Math.max(5, Math.min(100, S.power + d));
  sfxClick(); syncUi();
}));
document.querySelectorAll(".shell").forEach((b) => b.addEventListener("click", () => { if (b.disabled) return; S.shell = b.dataset.shell; sfxClick(); syncUi(); }));
$("btn-fire").addEventListener("click", () => fire());
$("btn-new").addEventListener("click", () => { sfxClick(); startMatch(S.mode); });
$("btn-create").addEventListener("click", () => createRoom());
$("btn-join").addEventListener("click", () => joinRoom());
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  if (sfxMaster && sfxCtx) sfxMaster.gain.setTargetAtTime(muted ? 0 : 0.7, sfxCtx.currentTime, 0.01);
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SPOTTER CARD"; }, 1200); } catch { /* clipboard unavailable */ }
});
window.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT") && e.target.type !== "range") return;
  if (e.key === "ArrowLeft") { S.angle = Math.max(5, S.angle - 1); syncUi(); e.preventDefault(); }
  if (e.key === "ArrowRight") { S.angle = Math.min(88, S.angle + 1); syncUi(); e.preventDefault(); }
  if (e.key === "ArrowUp") { S.power = Math.min(100, S.power + 1); syncUi(); e.preventDefault(); }
  if (e.key === "ArrowDown") { S.power = Math.max(5, S.power - 1); syncUi(); e.preventDefault(); }
  if (e.key === "1") { S.shell = "he"; syncUi(); }
  if (e.key === "2" && S.match && shellAvailable(S.match.players[S.match.current], "cluster")) { S.shell = "cluster"; syncUi(); }
  if (e.key === "3" && S.match && shellAvailable(S.match.players[S.match.current], "buster")) { S.shell = "buster"; syncUi(); }
  if (e.key === " " || e.key === "Enter") { if (e.target?.tagName !== "BUTTON") { fire(); e.preventDefault(); } }
});

// drag on canvas to aim: horizontal = power, vertical = angle
let drag = null;
canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, a: S.angle, p: S.power }; canvas.setPointerCapture?.(e.pointerId); });
canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  S.angle = Math.max(5, Math.min(88, Math.round(drag.a + (drag.y - e.clientY) / 4)));
  S.power = Math.max(5, Math.min(100, Math.round(drag.p + (e.clientX - drag.x) / 4)));
  syncUi();
});
canvas.addEventListener("pointerup", () => { drag = null; });
canvas.addEventListener("pointercancel", () => { drag = null; });

$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";

startMatch("bot");
requestAnimationFrame(frame);

window.__FORGE_SMOKE__ = () => ({
  ok: Boolean(S.match && S.match.terrain.length === WORLD_W + 1),
  mode: S.mode,
  turn: S.match ? S.match.turn : null,
  wind: S.match ? currentWind(S.match) : null,
  armor: S.match ? S.match.players.map((p) => p.armor) : null
});
window.__BUNKER__ = { S, fire, startMatch, createRoom, joinRoom, cloneMatch, terrainAt };
