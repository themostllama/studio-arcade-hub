import {
  STAGES, FIXED_DT, ROW_GAP, GAMEPLAY_STATS,
  startCampaign, startDaily, startEndless, launch, moveLane, jump, stepGame,
  laneVisual, jumpHeight, starsFor, dailyStars, drainEvents, buildShareCard, utcDateKey, addDaysUtc
} from "./shared/dash.mjs";
import {
  PACKS, COSMETICS, COSMETIC_IDS, BUNDLE_ID,
  readLocker, writeLocker, addShards, unlockWithShards, equipPack, isOwned, cosmeticFor, getPack
} from "./shared/locker.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "spiredash_muted", masterGain: 0.5 });
const canvas = $("sky");
const ctx = canvas.getContext("2d");

const DAILY_KEY = "spiredash_daily_v1";
const PROGRESS_KEY = "spiredash_progress_v1";

const state = {
  mode: "campaign",
  stageId: 1,
  game: null,
  locker: readLocker(),
  revision: 0,
  progress: loadJson(PROGRESS_KEY, { stars: {}, endlessBest: 0 }),
  daily: loadJson(DAILY_KEY, { lastDate: "", streak: 0, best: {} }),
  particles: [],
  shake: 0,
  flash: 0,
  lastShare: "",
  demo: false,
  acc: 0,
  lastT: 0
};

function loadJson(key, fallback) {
  try { const t = localStorage.getItem(key); return t ? { ...fallback, ...JSON.parse(t) } : fallback; } catch { return fallback; }
}
function saveJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }

// ---------- audio: chime palette follows equipped theme ----------
let actx = null;
function chime(step = 0, kind = "shard") {
  if (audio.isMuted && audio.isMuted()) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!actx) actx = new AC();
    if (actx.state === "suspended") actx.resume();
    const c = cosmeticFor(state.locker).chime;
    const t = actx.currentTime;
    const f = c.notes[Math.abs(step) % c.notes.length] * (kind === "leap" ? 0.5 : 1);
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = c.wave;
    o.frequency.setValueAtTime(f, t);
    o.detune.setValueAtTime(c.detune, t);
    if (kind === "crash") o.frequency.exponentialRampToValueAtTime(Math.max(40, f * 0.3), t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(kind === "slide" ? 0.08 : 0.18, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + c.decay);
    o.connect(g).connect(actx.destination);
    o.start(t);
    o.stop(t + c.decay + 0.05);
  } catch {}
}

function syncMute() {
  const m = audio.isMuted ? audio.isMuted() : false;
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}

// ---------- game setup ----------
function newGame() {
  state.demo = false;
  if (state.mode === "campaign") state.game = startCampaign(state.stageId);
  else if (state.mode === "daily") state.game = startDaily(utcDateKey());
  else state.game = startEndless(String(Date.now() % 100000));
  state.particles = [];
  state.shake = 0;
  showOverlay("ready");
  syncHeader();
}

function stageUnlocked(id) {
  if (id === 1) return true;
  return (state.progress.stars["stage:" + (id - 1)] || 0) > 0;
}

function syncHeader() {
  const g = state.game;
  if (state.mode === "campaign") {
    const s = STAGES.find((x) => x.id === state.stageId);
    $("mode-kicker").textContent = "STAGE 0" + s.id + " / 06";
    $("mode-title").textContent = s.name;
    $("mode-brief").textContent = s.brief;
    $("left-label").textContent = "6-STAGE CAMPAIGN";
  } else if (state.mode === "daily") {
    $("mode-kicker").textContent = "UTC DAILY DASH";
    $("mode-title").textContent = "Daily Dash " + g.date;
    $("mode-brief").textContent = g.spec.brief;
    $("left-label").textContent = "UTC DAILY DASH";
    $("daily-date").textContent = g.date;
    $("daily-streak").textContent = "STREAK " + (state.daily.streak || 0);
    const b = state.daily.best[g.date];
    $("daily-best").textContent = "BEST " + (b ? b.score : "—");
  } else {
    $("mode-kicker").textContent = "ENDLESS RUN";
    $("mode-title").textContent = "Endless Sky-Grid";
    $("mode-brief").textContent = g.spec.brief;
    $("left-label").textContent = "ENDLESS RUN";
    $("endless-best").textContent = "BEST " + (state.progress.endlessBest || 0);
  }
  $("stage-list").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  renderStageList();
}

function renderStageList() {
  const ol = $("stage-list");
  ol.innerHTML = "";
  for (const s of STAGES) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = state.progress.stars["stage:" + s.id] || 0;
    const unlocked = stageUnlocked(s.id);
    b.className = (s.id === state.stageId ? "active " : "") + (unlocked ? "" : "locked");
    b.innerHTML = '<span class="st-name">0' + s.id + " · " + s.name + '</span><span class="st-meta"><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span> " + (unlocked ? s.rows + " ROWS" : "LOCKED") + "</span>";
    b.addEventListener("click", () => {
      if (!unlocked) return;
      state.stageId = s.id;
      newGame();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function showOverlay(kind) {
  const o = $("overlay");
  const g = state.game;
  o.hidden = false;
  if (kind === "ready") {
    $("overlay-kicker").textContent = "READY";
    $("overlay-title").textContent = "SPIREDASH";
    $("overlay-text").textContent = "Dodge barriers, leap energy gaps, grab Spire Shards. Swipe or arrows to change lanes; swipe up, tap LEAP, or Space to jump.";
    $("btn-launch").textContent = "LAUNCH";
  } else if (kind === "won") {
    const st = g.mode === "daily" ? dailyStars(g) : starsFor(g);
    $("overlay-kicker").textContent = "GATE CLEARED · " + "★".repeat(st) + "☆".repeat(3 - st);
    $("overlay-title").textContent = "SCORE " + g.score;
    $("overlay-text").textContent = "Shards " + g.shards + "/" + g.shardsTotal + " · Leaps " + g.leaps + " · Dodges " + g.dodges + ". +" + g.shards + " Spire Shards banked to SpireLocker.";
    $("btn-launch").textContent = g.mode === "campaign" && state.stageId < 6 ? "NEXT STAGE" : "RUN AGAIN";
  } else if (kind === "crashed") {
    $("overlay-kicker").textContent = g.crash && g.crash.cause === "gap" || (g.crash && g.crash.type === "gap") ? "FELL INTO AN ENERGY GAP" : "CLIPPED A BARRIER";
    $("overlay-title").textContent = "SCORE " + g.score;
    $("overlay-text").textContent = "Distance " + Math.round(g.dist) + " m · Shards " + g.shards + ". +" + g.shards + " Spire Shards banked to SpireLocker.";
    $("btn-launch").textContent = "RETRY";
  }
}

function doLaunch() {
  const g = state.game;
  if (state.demo) { state.demo = false; newGame(); }
  if (g.status === "ready") {
    launch(g);
    $("overlay").hidden = true;
    chime(0, "leap");
    return;
  }
  if (g.status === "won" && state.mode === "campaign" && state.stageId < 6 && stageUnlocked(state.stageId + 1)) {
    state.stageId++;
  }
  newGame();
  launch(state.game);
  $("overlay").hidden = true;
}

async function submitRun(g) {
  try {
    const body = {
      expectedRevision: state.revision,
      mode: g.mode,
      stageId: g.stageId,
      date: g.date,
      score: g.score,
      stars: g.mode === "daily" ? dailyStars(g) : starsFor(g),
      won: g.status === "won",
      timeMs: Math.round(g.time * 1000),
      distance: Math.round(g.dist),
      shareCard: state.lastShare
    };
    const r = await fetch("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) { const j = await r.json(); if (Number.isInteger(j.revision)) state.revision = j.revision; }
    else if (r.status === 409) {
      const b = await (await fetch("./api/bootstrap")).json();
      if (Number.isInteger(b.revision)) state.revision = b.revision;
    }
  } catch {}
}

function finishRun(g) {
  // Bank collected shards into the unified SpireLocker.
  state.locker = writeLocker(addShards(state.locker, g.shards));
  syncLockerUi();
  if (g.mode === "campaign" && g.status === "won") {
    const k = "stage:" + g.stageId;
    state.progress.stars[k] = Math.max(state.progress.stars[k] || 0, starsFor(g));
    saveJson(PROGRESS_KEY, state.progress);
  }
  if (g.mode === "endless") {
    state.progress.endlessBest = Math.max(state.progress.endlessBest || 0, g.score);
    saveJson(PROGRESS_KEY, state.progress);
  }
  if (g.mode === "daily") {
    const today = g.date;
    if (g.status === "won" && state.daily.lastDate !== today) {
      const yesterday = addDaysUtc(today, -1);
      state.daily.streak = state.daily.lastDate === yesterday ? (state.daily.streak || 0) + 1 : 1;
      state.daily.lastDate = today;
    }
    const prev = state.daily.best[today];
    if (!prev || g.score > prev.score) state.daily.best[today] = { score: g.score, won: g.status === "won" };
    saveJson(DAILY_KEY, state.daily);
    state.lastShare = buildShareCard(g, today, state.daily.streak || 0);
    $("share-card").textContent = state.lastShare;
  }
  syncHeader();
  showOverlay(g.status === "won" ? "won" : "crashed");
  submitRun(g);
}

// ---------- input ----------
function act(kind) {
  const g = state.game;
  if (!g) return;
  if (g.status === "ready") { launch(g); $("overlay").hidden = true; }
  if (g.status !== "running") return;
  if (kind === "left") moveLane(g, -1);
  else if (kind === "right") moveLane(g, 1);
  else if (kind === "jump") jump(g);
}

function bind() {
  document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((x) => x.classList.toggle("active", x === b));
    state.mode = b.dataset.mode;
    newGame();
  }));
  $("btn-left").addEventListener("pointerdown", (e) => { e.preventDefault(); act("left"); });
  $("btn-right").addEventListener("pointerdown", (e) => { e.preventDefault(); act("right"); });
  $("btn-jump").addEventListener("pointerdown", (e) => { e.preventDefault(); act("jump"); });
  $("btn-launch").addEventListener("click", doLaunch);
  $("btn-restart").addEventListener("click", () => newGame());
  $("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
  $("btn-locker").addEventListener("click", openLocker);
  $("btn-locker-close").addEventListener("click", closeLocker);
  $("locker-modal").addEventListener("click", (e) => { if (e.target === $("locker-modal")) closeLocker(); });
  $("btn-share").addEventListener("click", async () => {
    const text = state.lastShare || $("share-card").textContent;
    try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch {}
  });
  window.addEventListener("keydown", (e) => {
    if (!$("locker-modal").hidden) { if (e.key === "Escape") closeLocker(); return; }
    const k = e.key;
    if (k === "ArrowLeft" || k === "a" || k === "A") { e.preventDefault(); act("left"); }
    else if (k === "ArrowRight" || k === "d" || k === "D") { e.preventDefault(); act("right"); }
    else if (k === "ArrowUp" || k === "w" || k === "W" || k === " ") {
      if (e.target && e.target.tagName === "BUTTON" && e.target.id !== "btn-jump") return;
      e.preventDefault();
      if (!e.repeat) act("jump");
    } else if (k === "Enter" && state.game.status !== "running") { e.preventDefault(); doLaunch(); }
    else if (k === "r" || k === "R") newGame();
  });
  let sx = 0, sy = 0, st = 0, tracking = false;
  canvas.addEventListener("pointerdown", (e) => { tracking = true; sx = e.clientX; sy = e.clientY; st = performance.now(); });
  canvas.addEventListener("pointerup", (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < 18) {
      if (state.game.status !== "running" && state.game.status !== "ready") return;
      act("jump");
      return;
    }
    if (ax > ay) act(dx < 0 ? "left" : "right");
    else if (dy < 0) act("jump");
  });
  canvas.addEventListener("pointercancel", () => { tracking = false; });
  window.addEventListener("resize", resizeCanvas);
  // Cross-game sync: another Spire game (or tab) may update the shared vault.
  window.addEventListener("storage", (e) => {
    if (e.key === "spire_locker_v1") { state.locker = readLocker(); syncLockerUi(); }
  });
}

// ---------- SpireLocker UI ----------
function openLocker() { renderPacks(); $("locker-modal").hidden = false; }
function closeLocker() { $("locker-modal").hidden = true; }

function syncLockerUi() {
  const l = state.locker;
  $("head-shards").textContent = String(l.shards);
  $("locker-shards").textContent = String(l.shards);
  const p = getPack(l.equipped.theme);
  $("eq-name").textContent = (p ? p.name : l.equipped.theme).toUpperCase();
  const c = COSMETICS[l.equipped.theme] || COSMETICS["standard-steel"];
  $("eq-swatch").style.background = c.deck;
  $("eq-swatch").style.borderBottomColor = c.rail;
  if (!$("locker-modal").hidden) renderPacks();
}

function renderPacks() {
  const grid = $("pack-grid");
  const l = state.locker;
  grid.innerHTML = "";
  for (const p of PACKS) {
    const card = document.createElement("div");
    const owned = isOwned(l, p.id);
    const equipped = !p.bundle && l.equipped.theme === p.id && l.equipped.trail === p.id && l.equipped.badge === p.id;
    card.className = "pack" + (equipped ? " equipped" : "");
    card.dataset.pack = p.id;
    const cos = COSMETICS[p.bundle ? "solar-flare" : p.id];
    const price = p.free ? "FREE · INCLUDED" : "$" + p.priceUsd.toFixed(2) + (p.shardCost ? " · " + p.shardCost + " SHARDS" : " · BUNDLE");
    card.innerHTML = '<div class="pack-preview"><div class="pv-deck" style="background:' + cos.deck + ';border-bottom:3px solid ' + cos.rail + '"></div><div class="pv-trail" style="background:' + cos.trail[1] + '"></div></div>' +
      "<h3>" + p.name + "</h3>" + '<div class="price">' + price + "</div>" + '<p class="blurb">' + p.blurb + "</p>";
    const row = document.createElement("div");
    row.className = "row";
    if (p.bundle) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = owned ? "ALL PACKS OWNED" : "BUNDLE · VIA STORE";
      b.disabled = true;
      row.appendChild(b);
      if (owned) {
        for (const id of COSMETIC_IDS) void id;
      }
    } else if (!owned) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "primary";
      b.textContent = "UNLOCK · " + p.shardCost + " SHARDS";
      b.disabled = l.shards < p.shardCost;
      b.addEventListener("click", () => {
        const r = unlockWithShards(state.locker, p.id);
        if (r.ok) {
          state.locker = writeLocker(r.locker);
          const eq = equipPack(state.locker, p.id);
          if (eq.ok) state.locker = writeLocker(eq.locker);
          chime(2);
          syncLockerUi();
        }
      });
      row.appendChild(b);
    } else {
      const b = document.createElement("button");
      b.type = "button";
      b.className = equipped ? "" : "primary";
      b.textContent = equipped ? "EQUIPPED" : "EQUIP";
      b.disabled = equipped;
      b.addEventListener("click", () => {
        const eq = equipPack(state.locker, p.id);
        if (eq.ok) { state.locker = writeLocker(eq.locker); chime(1); syncLockerUi(); }
      });
      row.appendChild(b);
    }
    card.appendChild(row);
    grid.appendChild(card);
  }
  $("locker-shards").textContent = String(l.shards);
}

// ---------- rendering: isometric sky-grid ----------
const VIEW_AHEAD = 78;
const VIEW_BEHIND = 16;

function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(280, Math.round(rect.width));
  const h = Math.round(w * 4 / 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function projector(W, H, dist) {
  const horizon = H * 0.2;
  const py = H * 0.78;
  const cx = W / 2;
  const camD = 14;
  const camBack = 7; // camera sits behind the rider so passed objects stay in front of the lens
  const depth = (rel) => camD + camBack + Math.max(rel, -VIEW_BEHIND);
  const k0 = camD / depth(VIEW_AHEAD);
  const kP = camD / depth(0);
  const scale = (py - horizon) / (kP - k0);
  const laneW = W * 0.27;
  return {
    horizon, py, cx, laneW,
    pt(lane, rel) {
      const kk = camD / depth(rel);
      return { x: cx + (lane - 1) * laneW * (kk / kP), y: horizon + (kk - k0) * scale, k: kk / kP };
    }
  };
}

function quad(p1, p2, p3, p4, fill) {
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawBackground(W, H, P, g) {
  const sky = ctx.createLinearGradient(0, 0, 0, P.horizon + 40);
  sky.addColorStop(0, "#0a1517");
  sky.addColorStop(0.7, "#163033");
  sky.addColorStop(1, "#2a4a47");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // distant spires
  const drift = (g.dist * 0.15) % 60;
  ctx.fillStyle = "#0c1c1e";
  for (let i = -1; i < 9; i++) {
    const x = i * 60 - drift;
    const h = 30 + ((i * 37) % 5) * 14;
    ctx.fillRect(x, P.horizon - h, 26, h + 4);
    ctx.fillStyle = "#0c1c1e";
    ctx.beginPath(); ctx.moveTo(x, P.horizon - h); ctx.lineTo(x + 13, P.horizon - h - 16); ctx.lineTo(x + 26, P.horizon - h); ctx.fill();
    ctx.fillStyle = "rgba(217,139,43,0.55)";
    for (let y = P.horizon - h + 6; y < P.horizon - 4; y += 9) ctx.fillRect(x + 6, y, 3, 4);
    ctx.fillStyle = "#0c1c1e";
  }
  // the Spire
  ctx.fillStyle = "#0a1719";
  ctx.beginPath();
  ctx.moveTo(W * 0.5, P.horizon - H * 0.17);
  ctx.lineTo(W * 0.56, P.horizon + 2);
  ctx.lineTo(W * 0.44, P.horizon + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(159,227,255,0.8)";
  ctx.fillRect(W * 0.5 - 1.5, P.horizon - H * 0.15, 3, H * 0.12);
  // void below horizon
  ctx.fillStyle = "#071012";
  ctx.fillRect(0, P.horizon, W, H - P.horizon);
}

function drawTrack(W, H, P, g) {
  const far = VIEW_AHEAD, near = -VIEW_BEHIND;
  // deck slab
  const fl = P.pt(-0.5, far), fr = P.pt(3.5 - 1, far), nl = P.pt(-0.5, near), nr = P.pt(2.5, near);
  quad(fl, fr, nr, nl, "#14292b");
  // lane surfaces alternating subtle
  for (let l = 0; l < 3; l++) {
    const a = P.pt(l - 0.5, far), b = P.pt(l + 0.5, far), c = P.pt(l + 0.5, near), d = P.pt(l - 0.5, near);
    quad(a, b, c, d, l === 1 ? "#183133" : "#152c2e");
  }
  // side walls thickness
  const drop = 16;
  quad(nl, P.pt(-0.5, far), { x: P.pt(-0.5, far).x, y: P.pt(-0.5, far).y + 4 }, { x: nl.x, y: nl.y + drop }, "#0b1a1b");
  quad(nr, P.pt(2.5, far), { x: P.pt(2.5, far).x, y: P.pt(2.5, far).y + 4 }, { x: nr.x, y: nr.y + drop }, "#0b1a1b");
  // copper edge rails
  ctx.strokeStyle = "#c8763a";
  ctx.lineWidth = 2;
  for (const l of [-0.5, 2.5]) {
    const a = P.pt(l, far), b = P.pt(l, near);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // lane dividers
  ctx.strokeStyle = "rgba(230,225,211,0.28)";
  ctx.lineWidth = 1.2;
  for (const l of [0.5, 1.5]) {
    const a = P.pt(l, far), b = P.pt(l, near);
    ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = -(g.dist * 3) % 22;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  // cross ties moving toward camera
  const first = Math.floor((g.dist - VIEW_BEHIND) / (ROW_GAP / 3));
  for (let i = first; i < first + 40; i++) {
    const z = i * (ROW_GAP / 3);
    const rel = z - g.dist;
    if (rel < near || rel > far) continue;
    const a = P.pt(-0.5, rel), b = P.pt(2.5, rel);
    ctx.strokeStyle = "rgba(159,227,255," + (0.05 + 0.08 * a.k).toFixed(3) + ")";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
}

function drawBarrier(P, lane, rel) {
  const a = P.pt(lane - 0.42, rel + 0.9), b = P.pt(lane + 0.42, rel + 0.9);
  const c = P.pt(lane + 0.42, rel - 0.9), d = P.pt(lane - 0.42, rel - 0.9);
  const hgt = 46 * a.k;
  const up = (p) => ({ x: p.x, y: p.y - hgt });
  quad(d, c, up(c), up(d), "#b8351f");
  quad(c, b, up(b), up(c), "#7d2214");
  quad(up(a), up(b), up(c), up(d), "#ff6a45");
  // hazard stripes on front face
  ctx.save();
  ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(c.x, c.y); ctx.lineTo(up(c).x, up(c).y); ctx.lineTo(up(d).x, up(d).y); ctx.closePath(); ctx.clip();
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = Math.max(1.5, 5 * a.k);
  for (let i = -2; i < 5; i++) {
    const x = d.x + i * 14 * a.k;
    ctx.beginPath(); ctx.moveTo(x, d.y + 2); ctx.lineTo(x + 12 * a.k, d.y - hgt - 2); ctx.stroke();
  }
  ctx.restore();
  // warning lamp
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath(); ctx.arc((up(a).x + up(b).x) / 2, up(a).y - 3 * a.k, Math.max(1.5, 3.5 * a.k), 0, Math.PI * 2); ctx.fill();
}

function drawGap(P, lane, rel, t) {
  const a = P.pt(lane - 0.46, rel + 3.2), b = P.pt(lane + 0.46, rel + 3.2);
  const c = P.pt(lane + 0.46, rel - 3.2), d = P.pt(lane - 0.46, rel - 3.2);
  quad(a, b, c, d, "#020607");
  ctx.strokeStyle = "rgba(159,227,255,0.9)";
  ctx.lineWidth = Math.max(1, 2 * a.k);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  // energy arcs
  ctx.strokeStyle = "rgba(120,200,255," + (0.35 + 0.25 * Math.sin(t * 9 + rel)).toFixed(3) + ")";
  for (let i = 1; i <= 3; i++) {
    const rr = rel - 3.2 + i * 1.6;
    const p = P.pt(lane - 0.4, rr), q = P.pt(lane + 0.4, rr);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
}

function drawShard(P, lane, rel, t) {
  const p = P.pt(lane, rel);
  const s = 13 * p.k;
  const bob = Math.sin(t * 5 + rel) * 3 * p.k;
  const cy = p.y - 20 * p.k + bob;
  ctx.save();
  ctx.translate(p.x, cy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#9fe3ff";
  ctx.shadowColor = "#9fe3ff";
  ctx.shadowBlur = 12 * p.k;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-s / 4, -s / 4, s / 2, s / 2);
  ctx.restore();
}

function drawFinish(P, rel) {
  const a = P.pt(-0.5, rel), b = P.pt(2.5, rel);
  const h = 70 * a.k;
  ctx.fillStyle = "#c8763a";
  ctx.fillRect(a.x - 6 * a.k, a.y - h, 6 * a.k, h);
  ctx.fillRect(b.x, b.y - h, 6 * a.k, h);
  const cols = 12;
  for (let i = 0; i < cols; i++) {
    const x0 = a.x + (b.x - a.x) * (i / cols), x1 = a.x + (b.x - a.x) * ((i + 1) / cols);
    ctx.fillStyle = i % 2 ? "#e6e1d3" : "#0d1a1c";
    ctx.fillRect(x0, a.y - h, x1 - x0 + 0.5, 12 * a.k);
  }
}

function drawRider(W, H, P, g, t) {
  const look = cosmeticFor(state.locker);
  const theme = look.theme, trail = look.trail, badge = look.badge;
  const lane = laneVisual(g);
  const p = P.pt(lane, 0);
  const jh = jumpHeight(g);
  const lift = jh * 70;
  const baseY = p.y - lift;
  const crashed = g.status === "crashed";

  // shadow on deck
  ctx.fillStyle = "rgba(0,0,0," + (0.45 - jh * 0.25).toFixed(3) + ")";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 4, 40 * (1 - jh * 0.3), 11 * (1 - jh * 0.3), 0, 0, Math.PI * 2);
  ctx.fill();

  // trail particles
  for (const pt of state.particles) {
    const q = P.pt(pt.lane, pt.rel);
    const alpha = Math.max(0, 1 - pt.age / pt.life);
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = pt.color;
    if (pt.shape === "crystal") {
      ctx.save(); ctx.translate(q.x, q.y - 6 - pt.rise); ctx.rotate(Math.PI / 4 + pt.age * 4); ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size); ctx.restore();
    } else if (pt.shape === "ember") {
      ctx.beginPath(); ctx.arc(q.x, q.y - 4 - pt.rise, pt.size * 0.5, 0, Math.PI * 2); ctx.fill();
    } else if (pt.shape === "ribbon") {
      ctx.fillRect(q.x - pt.size * 1.6, q.y - 5 - pt.rise, pt.size * 3.2, pt.size * 0.6);
    } else {
      ctx.fillRect(q.x - pt.size * 0.35, q.y - 4 - pt.rise, pt.size * 0.7, pt.size * 2.2);
    }
  }
  ctx.globalAlpha = 1;

  // hover glow
  const glow = ctx.createRadialGradient(p.x, p.y - 2, 2, p.x, p.y - 2, 46);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = 0.55 + 0.15 * Math.sin(t * 12);
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(p.x, p.y - 2, 48, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  ctx.save();
  const RS = Math.max(1.15, Math.min(1.7, W / 330));
  ctx.translate(p.x, p.y);
  ctx.scale(RS, RS);
  ctx.translate(-p.x, -p.y);
  if (crashed) { ctx.translate(p.x, baseY); ctx.rotate(0.5); ctx.translate(-p.x, -baseY); }
  // deck body (isometric plank)
  const w = 70, h = 17;
  const y0 = baseY - 12;
  ctx.fillStyle = theme.deckEdge;
  ctx.beginPath();
  ctx.moveTo(p.x - w * 0.36, y0 - h); ctx.lineTo(p.x + w * 0.5, y0 - h * 0.8);
  ctx.lineTo(p.x + w * 0.36, y0 + 6); ctx.lineTo(p.x - w * 0.5, y0 + 4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = theme.deck;
  ctx.beginPath();
  ctx.moveTo(p.x - w * 0.34, y0 - h - 5); ctx.lineTo(p.x + w * 0.5, y0 - h * 0.8 - 5);
  ctx.lineTo(p.x + w * 0.34, y0 + 1); ctx.lineTo(p.x - w * 0.5, y0 - 1);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(4,10,11,0.9)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = theme.rail;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(p.x - w * 0.5, y0 - 1); ctx.lineTo(p.x + w * 0.34, y0 + 1);
  ctx.stroke();
  // badge
  ctx.fillStyle = badge.badge;
  ctx.beginPath(); ctx.arc(p.x + 4, y0 - 4, 4.5, 0, Math.PI * 2); ctx.fill();

  // rider: outlined silhouette so the figure reads against the dark deck
  const rx = p.x - 2, ry = y0 - h - 4;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(3,8,9,0.95)";
  ctx.lineWidth = 3;
  ctx.fillStyle = theme.rider;
  ctx.beginPath();
  ctx.moveTo(rx - 9, ry); ctx.lineTo(rx + 9, ry + 1); ctx.lineTo(rx + 6, ry - 26); ctx.lineTo(rx - 5, ry - 27);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // legs crouched on the deck
  ctx.strokeStyle = theme.rider; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(rx - 5, ry - 2); ctx.lineTo(rx - 12, ry + 3); ctx.moveTo(rx + 5, ry - 1); ctx.lineTo(rx + 12, ry + 4); ctx.stroke();
  ctx.strokeStyle = "rgba(3,8,9,0.95)";
  // scarf / arm trailing
  ctx.strokeStyle = trail.trail[1];
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx - 4, ry - 22); ctx.quadraticCurveTo(rx - 16, ry - 20 + Math.sin(t * 14) * 3, rx - 24, ry - 14 + Math.sin(t * 14 + 1) * 4); ctx.stroke();
  // head + visor
  ctx.fillStyle = theme.rider;
  ctx.beginPath(); ctx.arc(rx + 1, ry - 34, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = theme.rail;
  ctx.beginPath(); ctx.arc(rx + 1, ry - 34, 8.5, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
  ctx.fillStyle = theme.visor;
  ctx.fillRect(rx - 2, ry - 37, 11, 4);
  ctx.restore();
}

function spawnTrail(g, dt) {
  if (g.status !== "running" && g.status !== "ready") return;
  const look = cosmeticFor(state.locker);
  const lane = laneVisual(g);
  const n = g.status === "running" ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const colors = look.trail.trail;
    state.particles.push({
      lane: lane + (Math.random() - 0.5) * 0.25,
      rel: -1.5 - Math.random(),
      age: 0,
      life: 0.55 + Math.random() * 0.3,
      size: 5 + Math.random() * 5,
      rise: jumpHeight(g) * 60,
      color: colors[Math.floor(Math.random() * colors.length)],
      shape: look.trail.trailShape
    });
  }
  for (const p of state.particles) { p.age += dt; p.rel -= (g.speedNow || 15) * dt * 0.9; }
  state.particles = state.particles.filter((p) => p.age < p.life && p.rel > -VIEW_BEHIND);
}

function burst(g, color) {
  for (let i = 0; i < 12; i++) {
    state.particles.push({ lane: laneVisual(g) + (Math.random() - 0.5) * 0.8, rel: -Math.random() * 3, age: 0, life: 0.5, size: 4 + Math.random() * 4, rise: 10 + Math.random() * 30, color, shape: "ember" });
  }
}

function render(t) {
  const g = state.game;
  const W = canvas.clientWidth || 540;
  const H = canvas.clientHeight || 720;
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  const P = projector(W, H, g.dist);
  drawBackground(W, H, P, g);
  drawTrack(W, H, P, g);

  // collect drawables from far to near
  const items = [];
  for (let k = Math.max(0, g.nextRow - 3); k < g.rows.length; k++) {
    const row = g.rows[k];
    const rel = row.z - g.dist;
    if (rel > VIEW_AHEAD) break;
    if (rel < -VIEW_BEHIND + 2) continue;
    for (let l = 0; l < 3; l++) {
      const c = row.lanes[l];
      if (c === "barrier" || c === "gap" || c === "shard") items.push({ rel: c === "gap" ? rel + 0.01 : rel, kind: c, lane: l });
    }
  }
  if (Number.isFinite(g.finishZ)) {
    const rel = g.finishZ - g.dist;
    if (rel < VIEW_AHEAD && rel > -VIEW_BEHIND) items.push({ rel, kind: "finish" });
  }
  items.sort((a, b) => b.rel - a.rel);
  let riderDrawn = false;
  for (const it of items) {
    if (!riderDrawn && it.rel < -1.2) { drawRider(W, H, P, g, t); riderDrawn = true; }
    if (it.kind === "barrier") drawBarrier(P, it.lane, it.rel);
    else if (it.kind === "gap") drawGap(P, it.lane, it.rel, t);
    else if (it.kind === "shard") drawShard(P, it.lane, it.rel, t);
    else if (it.kind === "finish") drawFinish(P, it.rel);
  }
  if (!riderDrawn) drawRider(W, H, P, g, t);

  if (state.flash > 0) {
    ctx.fillStyle = "rgba(255,90,60," + (state.flash * 0.35).toFixed(3) + ")";
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function handleEvents(g) {
  for (const e of drainEvents(g)) {
    if (e.type === "shard") { chime(g.shards); burst(g, "#9fe3ff"); }
    else if (e.type === "leap") chime(1, "leap");
    else if (e.type === "slide") chime(0, "slide");
    else if (e.type === "jump") audio.play("hardware-click");
    else if (e.type === "crash") { chime(0, "crash"); state.shake = 14; state.flash = 1; }
    else if (e.type === "finish") { chime(3); chime(2); }
  }
}

function syncHud() {
  const g = state.game;
  $("stat-score").textContent = String(g.score);
  $("stat-shards").textContent = g.shards + (g.mode === "endless" ? "" : "/" + g.shardsTotal);
  $("stat-leaps").textContent = String(g.leaps);
  $("stat-dodges").textContent = String(g.dodges);
  $("speed-readout").textContent = "SPD " + (g.speedNow || g.spec.speed).toFixed(1);
  $("dist-readout").textContent = Math.round(g.dist) + " m";
  $("lane-readout").textContent = "LANE " + (g.lane + 1);
  if (Number.isFinite(g.finishZ)) {
    const pct = Math.max(0, Math.min(100, (g.dist / g.finishZ) * 100));
    $("goal-fill").style.width = pct.toFixed(1) + "%";
    $("goal-text").textContent = pct.toFixed(0) + "%";
    $("goal-label").textContent = "DISTANCE TO GATE";
  } else {
    const pct = Math.min(100, (g.speedNow / GAMEPLAY_STATS.maxSpeed) * 100);
    $("goal-fill").style.width = pct.toFixed(1) + "%";
    $("goal-text").textContent = "SPEED " + pct.toFixed(0) + "% OF MAX";
    $("goal-label").textContent = "ENDLESS VELOCITY";
  }
}

let prevStatus = "ready";
function frame(now) {
  const t = now / 1000;
  const dt = Math.min(0.05, state.lastT ? (now - state.lastT) / 1000 : 0.016);
  state.lastT = now;
  const g = state.game;
  if (state.demo && g.status === "ready") launch(g);
  if (g.status === "running") {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= FIXED_DT && guard++ < 12) {
      if (state.demo) demoPilot(g);
      stepGame(g, FIXED_DT);
      state.acc -= FIXED_DT;
      handleEvents(g);
      if (g.status !== "running") break;
    }
  }
  if (g.status !== prevStatus && (g.status === "won" || g.status === "crashed")) {
    if (!state.demo) finishRun(g);
  }
  prevStatus = g.status;
  spawnTrail(g, dt);
  state.shake = Math.max(0, state.shake - dt * 30);
  state.flash = Math.max(0, state.flash - dt * 2.5);
  render(t);
  syncHud();
  requestAnimationFrame(frame);
}

// Demo pilot for screenshots: plays the safe route.
async function demoPilotModule() { return import("./shared/dash.mjs"); }
let botThinkFn = null;
demoPilotModule().then((m) => { botThinkFn = m.botThink; });
function demoPilot(g) {
  if (!botThinkFn) return;
  const a = botThinkFn(g);
  if (a) { if (a.type === "move") moveLane(g, a.dir); else jump(g); }
}

function stageDemo(opts = {}) {
  state.demo = true;
  state.mode = opts.mode || "campaign";
  state.stageId = opts.stageId || 4;
  document.querySelectorAll(".mode").forEach((x) => x.classList.toggle("active", x.dataset.mode === state.mode));
  if (opts.locker) { state.locker = writeLocker(opts.locker); syncLockerUi(); }
  state.game = state.mode === "daily" ? startDaily(utcDateKey()) : state.mode === "endless" ? startEndless("demo") : startCampaign(state.stageId);
  state.particles = [];
  launch(state.game);
  // advance deterministically to a lively moment
  const target = opts.seconds || 9;
  let t = 0;
  while (state.game.status === "running" && t < target) { demoPilot(state.game); stepGame(state.game, FIXED_DT); drainEvents(state.game); t += FIXED_DT; }
  $("overlay").hidden = true;
  syncHeader();
  prevStatus = state.game.status;
  for (let i = 0; i < 30; i++) spawnTrail(state.game, 0.016);
  render(performance.now() / 1000);
  syncHud();
  return { status: state.game.status, dist: state.game.dist, score: state.game.score };
}

window.__SPIREDASH__ = { stageDemo, state, act, openLocker, closeLocker, newGame };
window.__FORGE_SMOKE__ = () => {
  try {
    const r = stageDemo({ seconds: 6 });
    state.demo = true;
    return { ok: Boolean(state.game && state.game.rows.length > 10 && document.getElementById("sky") && r.status === "running"), status: r.status, dist: Math.round(r.dist) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
};

async function boot() {
  syncMute();
  resizeCanvas();
  bind();
  newGame();
  syncLockerUi();
  try {
    const r = await fetch("./api/state");
    if (r.ok) {
      const j = await r.json();
      if (Number.isInteger(j.revision)) state.revision = j.revision;
      if (Array.isArray(j.levels)) {
        for (const lv of j.levels) if (lv.levelId && lv.levelId.startsWith("stage:")) state.progress.stars[lv.levelId] = Math.max(state.progress.stars[lv.levelId] || 0, lv.stars || 0);
      }
      renderStageList();
    }
  } catch {}
  requestAnimationFrame(frame);
}
boot();
void BUNDLE_ID;
