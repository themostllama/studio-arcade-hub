import {
  PHYSICS, DT, TOWERS, PACKS, COSMETICS, LOCKER_KEY,
  createRun, kick, step, heightMeters, scoreRun, starsFor, buildShareCard, utcDateKey,
  readLocker, writeLocker, ownsPack, equipCosmetic, addShards, resolveLook
} from "./shared/climb.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "spireclimb_muted" });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);
const canvas = $("shaft");
const ctx = canvas.getContext("2d");
const storage = (() => { try { return window.localStorage; } catch { return null; } })();

const PROGRESS_KEY = "spireclimb_progress_v1";
function loadProgress() {
  try { return { stars: {}, daily: {}, endlessBest: 0, streak: 0, lastDaily: null, ...(JSON.parse(storage.getItem(PROGRESS_KEY) || "{}")) }; }
  catch { return { stars: {}, daily: {}, endlessBest: 0, streak: 0, lastDaily: null }; }
}
function saveProgress() { try { storage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch {} }

let progress = loadProgress();
let locker = readLocker(storage);
let revision = 0;
let mode = "campaign";
let towerId = 1;
let run = null;
let acc = 0;
let last = performance.now();
let submitted = false;
let demoLock = false;
const particles = [];

function todayUtc() { return utcDateKey(new Date()); }

function newRun() {
  submitted = false;
  particles.length = 0;
  if (mode === "campaign") run = createRun({ mode, towerId });
  else if (mode === "daily") run = createRun({ mode, date: todayUtc() });
  else run = createRun({ mode: "endless", seed: "spireclimb-endless-" + Date.now() });
  $("banner").hidden = true;
  updateHud();
}

function unlocked(id) {
  if (id === 1) return true;
  return (progress.stars[id - 1] || 0) > 0;
}

function renderTowers() {
  const ol = $("tower-list");
  ol.innerHTML = "";
  for (const t of TOWERS) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const open = unlocked(t.id);
    b.className = (t.id === towerId && mode === "campaign" ? "current " : "") + (open ? "" : "locked");
    const st = progress.stars[t.id] || 0;
    b.innerHTML = '<span class="num">0' + t.id + '</span><span class="nm">' + t.name + '</span><span class="st">' + (open ? "▲".repeat(st) + "△".repeat(3 - st) : "LOCK") + '</span>';
    b.setAttribute("aria-label", "Tower " + t.id + " " + t.name);
    b.addEventListener("click", () => {
      if (!unlocked(t.id)) { flashBanner("LOCKED", "Clear Tower 0" + (t.id - 1) + " to open " + t.name + "."); return; }
      mode = "campaign"; towerId = t.id; syncMode(); newRun();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function renderLocker() {
  locker = readLocker(storage);
  const box = $("locker-list");
  box.innerHTML = "";
  const look = resolveLook(locker);
  for (const p of PACKS) {
    const owned = ownsPack(locker, p.id);
    const div = document.createElement("div");
    div.className = "pack" + (owned ? " owned" : "");
    const sw = COSMETICS[p.id] ? '<span class="swatch" style="background:' + COSMETICS[p.id].body + '"></span>' : '<span class="swatch" style="background:#e0a33a"></span>';
    let acts = "";
    if (p.id !== "spire-all-access") {
      const slots = [["theme", "SKIN"], ["trail", "TRAIL"], ["badge", "BADGE"]];
      acts = slots.map(([slot, label]) => {
        const on = look[slot] === p.id;
        return '<button type="button" data-slot="' + slot + '" data-id="' + p.id + '" class="' + (on ? "on" : "") + '"' + (owned ? "" : " disabled") + '>' + label + '</button>';
      }).join("");
    } else {
      acts = owned ? '<span class="bl">ALL COSMETICS UNLOCKED</span>' : '<span class="bl">STORE CHECKOUT NOT CONNECTED IN THIS BUILD</span>';
    }
    if (!owned && p.id !== "spire-all-access") acts += '<span class="bl">LOCKED · ' + p.priceLabel + '</span>';
    div.innerHTML = '<div class="row"><span class="nm">' + sw + p.name + '</span><span class="pr">' + (owned ? "OWNED" : p.priceLabel) + '</span></div><div class="bl">' + p.blurb + '</div><div class="acts">' + acts + '</div>';
    box.appendChild(div);
  }
  box.querySelectorAll("button[data-slot]").forEach((b) => {
    b.addEventListener("click", () => {
      locker = equipCosmetic(readLocker(storage), b.dataset.slot, b.dataset.id);
      writeLocker(storage, locker);
      audio.play("hardware-click");
      renderLocker();
    });
  });
  $("shard-chip").textContent = "◆ " + locker.shards + " SHARDS";
  $("equipped-readout").textContent = "SKIN " + look.theme.toUpperCase() + " · TRAIL " + look.trail.toUpperCase();
  $("log-look").textContent = look.badgeLabel;
}

function syncMode() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("tower-list").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  $("left-label").textContent = mode === "campaign" ? "SIX TOWERS" : mode === "daily" ? "UTC DAILY SPIRE" : "ENDLESS CLIMB";
  if (mode === "campaign") {
    const t = TOWERS.find((x) => x.id === towerId);
    $("mode-kicker").textContent = "TOWER 0" + t.id;
    $("mode-title").textContent = t.name;
    $("mode-brief").textContent = t.brief;
  } else if (mode === "daily") {
    $("mode-kicker").textContent = "DAILY SPIRE · " + todayUtc();
    $("mode-title").textContent = "Today's Shared Tower";
    $("mode-brief").textContent = "Same saws for every climber today (UTC).";
    $("daily-date").textContent = todayUtc();
    $("daily-streak").textContent = "STREAK " + (progress.streak || 0) + "d";
  } else {
    $("mode-kicker").textContent = "ENDLESS CLIMB";
    $("mode-title").textContent = "No Summit";
    $("mode-brief").textContent = "Climb until the spire takes you.";
    $("endless-best").textContent = "BEST " + (progress.endlessBest || 0) + "m";
  }
  renderTowers();
}

function goalMeters() {
  if (!run || !Number.isFinite(run.goal)) return null;
  return Math.floor((run.goal - PHYSICS.startY) / 10);
}

function updateHud() {
  if (!run) return;
  $("height-readout").textContent = "HEIGHT " + heightMeters(run) + "m";
  const g = goalMeters();
  $("goal-readout").textContent = g === null ? "NO SUMMIT" : "SUMMIT " + g + "m";
  $("run-shards").textContent = "◆ " + run.shardsGot;
  $("log-kicks").textContent = String(run.kicks);
  const total = Object.values(progress.stars).reduce((a, b) => a + b, 0);
  $("log-stars").textContent = total + "★";
  if (mode === "daily") $("daily-target").textContent = "SUMMIT " + g + "m";
}

function flashBanner(title, text) {
  const b = $("banner");
  b.hidden = false;
  b.innerHTML = "<h3>" + title + "</h3><p>" + text + "</p>";
}

function doKick() {
  if (!run) return;
  if (run.status === "dead" || run.status === "won") { newRun(); return; }
  if (kick(run)) {
    audio.play("drop-d-pluck", { step: run.kicks });
    const pl = run.player;
    for (let i = 0; i < 5; i++) particles.push({ x: pl.x, y: pl.y, vx: (Math.random() - 0.5) * 80, vy: -Math.random() * 60, life: 0.35 });
  }
}

async function submitRun() {
  if (submitted) return;
  submitted = true;
  const stars = starsFor(run);
  const meters = heightMeters(run);
  if (mode === "campaign" && run.status === "won") {
    progress.stars[towerId] = Math.max(progress.stars[towerId] || 0, stars);
  }
  if (mode === "daily") {
    const d = run.date;
    progress.daily[d] = Math.max(progress.daily[d] || 0, meters);
    if (run.status === "won" && progress.lastDaily !== d) {
      const prev = progress.lastDaily;
      const yesterday = new Date(d + "T00:00:00Z"); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      progress.streak = prev === yesterday.toISOString().slice(0, 10) ? (progress.streak || 0) + 1 : 1;
      progress.lastDaily = d;
    }
    $("share-card").textContent = buildShareCard(run, progress.streak || 0);
  }
  if (mode === "endless") progress.endlessBest = Math.max(progress.endlessBest || 0, meters);
  saveProgress();
  if (run.shardsGot > 0) {
    locker = addShards(readLocker(storage), run.shardsGot);
    writeLocker(storage, locker);
  }
  renderLocker();
  renderTowers();
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: revision, mode, towerId, date: run.date, completed: run.status === "won", score: scoreRun(run), meters, shards: run.shardsGot, stars, shareCard: mode === "daily" ? buildShareCard(run, progress.streak || 0) : "" })
    });
    if (res.ok) { const j = await res.json(); revision = j.revision; }
    else if (res.status === 409) { const s = await (await fetch("/api/state")).json(); revision = s.revision; }
  } catch { /* offline static build keeps local progress */ }
}

function endBanner() {
  const meters = heightMeters(run);
  if (run.status === "won") {
    const stars = starsFor(run);
    audio.play("synth-chime", { step: 2 });
    flashBanner("SUMMIT REACHED", "▲".repeat(stars) + "△".repeat(3 - stars) + " · " + meters + "m · ◆ " + run.shardsGot + " shards banked. Tap to climb again.");
  } else {
    audio.play("alarm-buzz");
    const why = run.cause === "fall" ? "Fell out of the shaft" : run.cause === "gear-saw" ? "Caught by a gear-saw" : "Hit a wall saw";
    flashBanner("FALLEN", why + " at " + meters + "m · ◆ " + run.shardsGot + " shards banked. Tap to retry.");
  }
}

// ---------- rendering ----------
function drawSaw(x, y, r, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = "#8d8f92";
  ctx.beginPath();
  const teeth = 10;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.72;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#3a332c";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#c8402f";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawTrail(look, sx, sy) {
  const pts = run.trail;
  if (pts.length < 2) return;
  const style = look.trailStyle.trail;
  const col = look.trailStyle.trailColor;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = i / pts.length;
    const x = sx(p.x), y = sy(p.y);
    ctx.globalAlpha = 0.25 + a * 0.75;
    ctx.fillStyle = col;
    if (style === "chalk") {
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
    } else if (style === "ribbon") {
      ctx.fillRect(x - 5 * a, y - 1.5, 10 * a, 3);
    } else if (style === "ember") {
      ctx.beginPath(); ctx.arc(x + Math.sin(i * 1.7) * 4, y, 1.5 + a * 3, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.save(); ctx.translate(x, y); ctx.rotate(i * 0.6); ctx.fillRect(-3 * a, -3 * a, 6 * a, 6 * a); ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

function drawClimber(look, x, y, side, attached) {
  const c = look.body;
  ctx.save();
  ctx.translate(x, y);
  const face = side === "right" ? -1 : 1;
  if (!attached) ctx.rotate(face * 0.25);
  // limbs
  ctx.strokeStyle = c.trim;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-face * 5, 9); ctx.lineTo(-face * 16, attached ? 17 : 6);
  ctx.moveTo(face * 4, -8); ctx.lineTo(face * 15, attached ? -17 : -2);
  ctx.stroke();
  // body
  ctx.fillStyle = c.body;
  ctx.strokeStyle = "#0d0b09";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-11, -15, 22, 30, 5);
  ctx.fill(); ctx.stroke();
  // trim band
  ctx.fillStyle = c.trim;
  ctx.fillRect(-11, 2, 22, 4);
  // head
  ctx.fillStyle = c.body;
  ctx.beginPath(); ctx.arc(face * 1, -21, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = c.visor;
  ctx.fillRect(face > 0 ? 0 : -8, -23, 8, 4);
  // badge
  ctx.fillStyle = c.accent;
  ctx.fillRect(-4, -8, 8, 7);
  ctx.restore();
}

function render() {
  const W = canvas.width, H = canvas.height;
  const p = PHYSICS;
  const scale = W / (p.shaftW + 120);
  const wallPx = 60 * scale;
  const shaftPx = p.shaftW * scale;
  const sx = (x) => wallPx + x * scale;
  const sy = (y) => H - (y - run.camBottom) * scale * (H / (p.viewH * scale)) ;
  const yScale = H / p.viewH;
  const syy = (y) => H - (y - run.camBottom) * yScale;
  const look = resolveLook(locker);

  // backdrop
  ctx.fillStyle = "#17130f";
  ctx.fillRect(0, 0, W, H);

  // shaft interior stone
  ctx.fillStyle = "#2a241e";
  ctx.fillRect(wallPx, 0, shaftPx, H);
  ctx.strokeStyle = "rgba(241,231,214,0.05)";
  ctx.lineWidth = 1;
  const brick = 34;
  const off = (run.camBottom * yScale) % (brick * 2);
  for (let yy = -brick * 2 + off; yy < H + brick; yy += brick) {
    ctx.beginPath(); ctx.moveTo(wallPx, yy); ctx.lineTo(wallPx + shaftPx, yy); ctx.stroke();
  }

  // height ticks
  ctx.fillStyle = "rgba(224,163,58,0.55)";
  ctx.font = "11px ui-monospace, monospace";
  const firstM = Math.floor(run.camBottom / 100) * 100;
  for (let hy = firstM; hy < run.camBottom + p.viewH + 100; hy += 100) {
    const y = syy(hy);
    ctx.fillRect(wallPx + 4, y, 10, 1.5);
    ctx.fillRect(wallPx + shaftPx - 14, y, 10, 1.5);
  }

  // walls
  for (const side of ["left", "right"]) {
    const x0 = side === "left" ? 0 : wallPx + shaftPx;
    ctx.fillStyle = "#5b5044";
    ctx.fillRect(x0, 0, wallPx, H);
    ctx.fillStyle = "#6d6154";
    for (let yy = -40 + off; yy < H + 40; yy += 40) {
      ctx.fillRect(x0 + 6, yy + 4, wallPx - 12, 30);
      ctx.fillStyle = "#3a332c";
      for (const rx of [x0 + 10, x0 + wallPx - 12]) for (const ry of [yy + 8, yy + 30]) { ctx.beginPath(); ctx.arc(rx, ry, 1.6, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = "#6d6154";
    }
    ctx.fillStyle = "#8a7a66";
    if (side === "left") ctx.fillRect(wallPx - 4, 0, 4, H); else ctx.fillRect(wallPx + shaftPx, 0, 4, H);
  }

  // goal line
  if (Number.isFinite(run.goal)) {
    const gy = syy(run.goal);
    if (gy > -20 && gy < H + 20) {
      ctx.fillStyle = "#e0a33a";
      for (let x = wallPx; x < wallPx + shaftPx; x += 16) ctx.fillRect(x, gy, 9, 4);
      ctx.fillStyle = "#f1e7d6";
      ctx.fillText("SUMMIT", wallPx + shaftPx / 2 - 22, gy - 8);
    }
  }

  // wall saws
  const spin = run.tick * 0.08;
  for (const s of run.wallSaws) {
    const top = syy(s.y1), bot = syy(s.y0);
    if (bot < -40 || top > H + 40) continue;
    const x = s.side === "left" ? sx(0) + 6 : sx(p.shaftW) - 6;
    ctx.fillStyle = "#3a1d16";
    ctx.fillRect(s.side === "left" ? sx(0) : sx(p.shaftW) - 12, top, 12, bot - top);
    const n = Math.max(1, Math.round((s.y1 - s.y0) / 30));
    for (let i = 0; i < n; i++) {
      const yy = s.y0 + (i + 0.5) * ((s.y1 - s.y0) / n);
      drawSaw(x, syy(yy), p.sawR * scale * 0.95, spin * (s.side === "left" ? 1 : -1));
    }
  }
  for (const f of run.floats) {
    const y = syy(f.y);
    if (y < -40 || y > H + 40) continue;
    ctx.strokeStyle = "#4a4036";
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(sx(f.x), y); ctx.lineTo(f.x < p.shaftW / 2 ? sx(0) : sx(p.shaftW), y); ctx.stroke();
    drawSaw(sx(f.x), y, f.r * scale, spin + f.spin);
  }

  // shards
  for (const s of run.shards) {
    if (s.taken) continue;
    const y = syy(s.y);
    if (y < -20 || y > H + 20) continue;
    const x = sx(s.x);
    const bob = Math.sin(run.tick * 0.05 + s.y) * 2;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#e0a33a";
    ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = "#fff1c2";
    ctx.fillRect(-3, -3, 4, 4);
    ctx.restore();
  }

  drawTrail(look, sx, syy);

  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life / 0.35);
    ctx.fillStyle = look.trailStyle.trailColor;
    ctx.fillRect(sx(pt.x) - 2, syy(pt.y) - 2, 4, 4);
  }
  ctx.globalAlpha = 1;

  const pl = run.player;
  drawClimber(look, sx(pl.x), syy(pl.y), pl.side || (pl.vx > 0 ? "left" : "right"), pl.attached);

  // badge tag
  ctx.fillStyle = "rgba(20,17,14,0.75)";
  ctx.fillRect(wallPx + 8, 8, 74, 18);
  ctx.fillStyle = look.body.accent;
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillText("◆ " + look.badgeLabel, wallPx + 14, 21);

  if (run.status === "ready") {
    ctx.fillStyle = "rgba(20,17,14,0.72)";
    ctx.fillRect(wallPx + 20, H * 0.55, shaftPx - 40, 64);
    ctx.strokeStyle = "#e0a33a";
    ctx.strokeRect(wallPx + 20, H * 0.55, shaftPx - 40, 64);
    ctx.fillStyle = "#f1e7d6";
    ctx.font = "bold 16px ui-monospace, monospace";
    ctx.fillText("TAP TO KICK", wallPx + shaftPx / 2 - 52, H * 0.55 + 28);
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillStyle = "#b3a38e";
    ctx.fillText("Kick off the wall to cross", wallPx + shaftPx / 2 - 72, H * 0.55 + 48);
  }
}

function frame(now) {
  const dtReal = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (run && !demoLock) {
    if (run.status === "playing") {
      acc += dtReal;
      let guard = 0;
      while (acc >= DT && guard++ < 30) {
        const before = run.shardsGot;
        step(run);
        if (run.shardsGot > before) audio.play("pentatonic-marimba", { step: run.shardsGot });
        acc -= DT;
      }
    }
    for (const pt of particles) { pt.x += pt.vx * dtReal; pt.y += pt.vy * dtReal; pt.life -= dtReal; }
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
    if ((run.status === "dead" || run.status === "won") && !submitted) { endBanner(); submitRun(); }
  }
  if (run) { render(); updateHud(); }
  requestAnimationFrame(frame);
}

// ---------- input ----------
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") { e.preventDefault(); audio.unlock(); doKick(); }
  if (e.code === "KeyR") newRun();
});
canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); doKick(); });
$("btn-kick").addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); doKick(); });
$("btn-restart").addEventListener("click", () => newRun());
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; syncMode(); newRun(); }));
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); }
  catch { $("btn-share").textContent = "SELECT CARD TO COPY"; }
});
window.addEventListener("storage", (e) => { if (e.key === LOCKER_KEY) renderLocker(); });

async function boot() {
  try {
    const s = await (await fetch("/api/state")).json();
    revision = s.revision || 0;
  } catch { revision = 0; }
  syncMode();
  renderLocker();
  newRun();
  requestAnimationFrame(frame);
}

window.__FORGE_SMOKE__ = () => {
  const r = createRun({ mode: "campaign", towerId: 1 });
  r.status = "playing";
  for (let i = 0; i < 600; i++) { if (r.player.attached) kick(r); step(r); }
  return { ok: r.status !== "dead" && r.maxY > 300, status: r.status, height: heightMeters(r) };
};

window.__SPIRECLIMB__ = {
  stageDemo() {
    demoLock = true;
    mode = "campaign"; towerId = 1; syncMode();
    run = createRun({ mode: "campaign", towerId: 1 });
    run.status = "playing";
    for (let i = 0; i < 820; i++) { if (run.player.attached) kick(run); step(run); }
    $("banner").hidden = true;
    render(); updateHud();
    return { status: run.status, height: heightMeters(run), shards: run.shardsGot };
  },
  getRun: () => run,
  getLocker: () => readLocker(storage)
};

boot();
