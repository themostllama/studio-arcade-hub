import {
  DT,
  ARENA,
  CAMPAIGN,
  PERKS,
  PERK_IDS,
  createBattle,
  stepBattle,
  botInput,
  recordTick,
  scoreBattle,
  buildShareCard,
  getCampaignArena,
  getDailyArena,
  getEndlessArena,
  parryArcHalf,
  utcDateKey
} from "./shared/combat.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");

// ---------------------------------------------------------------- audio (procedural Web Audio)
const Sfx = (() => {
  let ac = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem("apexvalkyrie_muted") === "1"; } catch {}
  function ensure() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ac;
  }
  function unlock() { const c = ensure(); if (c && c.state === "suspended") c.resume().catch(() => {}); }
  function tone({ type = "square", f0 = 440, f1 = 110, dur = 0.12, gain = 0.25, delay = 0 }) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise({ dur = 0.15, gain = 0.25, f0 = 2000, f1 = 300, q = 1, type = "bandpass", delay = 0 }) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = noiseBuf;
    const flt = c.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt); flt.connect(g); g.connect(master);
    s.start(t); s.stop(t + dur + 0.02);
  }
  const api = {
    unlock,
    rail() { noise({ dur: 0.07, gain: 0.22, f0: 5200, f1: 900, q: 2 }); tone({ type: "sawtooth", f0: 1400, f1: 180, dur: 0.08, gain: 0.12 }); },
    dash() { noise({ dur: 0.26, gain: 0.3, f0: 400, f1: 3800, q: 0.8 }); },
    parry() { tone({ type: "triangle", f0: 2600, f1: 1900, dur: 0.32, gain: 0.28 }); tone({ type: "sine", f0: 3900, f1: 3100, dur: 0.22, gain: 0.14 }); noise({ dur: 0.05, gain: 0.25, f0: 7000, f1: 3000, q: 3 }); },
    hit() { tone({ type: "square", f0: 320, f1: 120, dur: 0.05, gain: 0.08 }); },
    kill() { noise({ dur: 0.22, gain: 0.3, f0: 1800, f1: 120, q: 0.7, type: "lowpass" }); tone({ type: "square", f0: 180, f1: 50, dur: 0.18, gain: 0.12 }); },
    boss() { tone({ type: "sine", f0: 120, f1: 28, dur: 1.1, gain: 0.6 }); noise({ dur: 0.9, gain: 0.45, f0: 900, f1: 40, type: "lowpass" }); tone({ type: "sawtooth", f0: 70, f1: 30, dur: 0.8, gain: 0.2, delay: 0.05 }); },
    hurt() { tone({ type: "sawtooth", f0: 220, f1: 60, dur: 0.25, gain: 0.25 }); noise({ dur: 0.18, gain: 0.2, f0: 1200, f1: 200 }); },
    slash() { noise({ dur: 0.12, gain: 0.25, f0: 6000, f1: 1200, q: 4 }); },
    overdrive() { [440, 660, 880].forEach((f, i) => tone({ type: "square", f0: f, f1: f * 1.01, dur: 0.16, gain: 0.12, delay: i * 0.07 })); },
    ui() { tone({ type: "square", f0: 900, f1: 700, dur: 0.04, gain: 0.08 }); },
    toggle() { muted = !muted; try { localStorage.setItem("apexvalkyrie_muted", muted ? "1" : "0"); } catch {} return muted; },
    isMuted() { return muted; }
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
  return api;
})();

// ---------------------------------------------------------------- state
const S = {
  mode: "campaign",
  sectorId: 1,
  date: utcDateKey(),
  seed: "overdrive",
  arena: null,
  battle: null,
  phase: "menu", // menu | play | pause | over
  log: [],
  revision: 0,
  progress: { levels: [], dailyRuns: [], leaderboard: [] },
  unlocked: 1,
  demo: false,
  autoAim: false,
  acc: 0,
  last: performance.now(),
  shake: 0,
  hitstop: 0,
  fx: [],
  trails: [],
  banner: 0,
  submitted: false,
  shareCard: null,
  lastEventIdx: 0
};

const keys = new Set();
const mouse = { x: 0, y: 0, inside: false, fire: false, parry: false, moved: false };
const touch = { move: { active: false, id: null, dx: 0, dy: 0 }, aim: { active: false, id: null, dx: 0, dy: 0 }, dash: false, parry: false };
let dashLatch = false, parryLatch = false;

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function localProgress() {
  try { return JSON.parse(localStorage.getItem("apexvalkyrie_progress") || "{}"); } catch { return {}; }
}
function saveLocal(key, value) {
  const p = localProgress();
  p[key] = value;
  try { localStorage.setItem("apexvalkyrie_progress", JSON.stringify(p)); } catch {}
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state");
    if (typeof data.revision === "number") S.revision = data.revision;
    if (Array.isArray(data.levels)) S.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) S.progress.dailyRuns = data.dailyRuns;
    if (Array.isArray(data.leaderboard)) S.progress.leaderboard = data.leaderboard;
    if (data.streak !== undefined) S.progress.streak = data.streak;
  } catch {}
  $("revision-pill").textContent = "REV " + S.revision;
  const stk = S.progress.streak;
  $("streak-pill").textContent = "STREAK " + (typeof stk === "number" ? stk : (stk && stk.currentStreak) || 0);
  computeUnlocked();
  renderSide();
}

function starsFor(levelId) {
  const l = S.progress.levels.find((x) => x.levelId === levelId);
  const lp = localProgress()[levelId];
  return Math.max(l ? l.stars || 0 : 0, lp ? lp.stars || 0 : 0);
}
function computeUnlocked() {
  let u = 1;
  for (let i = 1; i <= 6; i++) if (starsFor("campaign:" + i) > 0) u = Math.min(6, i + 1);
  S.unlocked = u;
}

function currentArena() {
  if (S.mode === "daily") return getDailyArena(S.date);
  if (S.mode === "endless") return getEndlessArena(S.seed);
  return getCampaignArena(S.sectorId);
}

function renderSide() {
  const list = $("sector-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const st = starsFor("campaign:" + c.id);
    const locked = c.id > S.unlocked;
    li.className = (c.id === S.sectorId ? "active " : "") + (locked ? "locked" : "");
    li.innerHTML = '<span class="num">' + c.num + '</span><span>' + c.name + '</span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    li.addEventListener("click", () => { if (locked) return; S.sectorId = c.id; Sfx.ui(); prepare(true); });
    list.appendChild(li);
  }
  const cur = CAMPAIGN.find((c) => c.id === S.sectorId);
  $("stepper-name").textContent = cur.num + " " + cur.name;
  $("stepper-brief").textContent = cur.brief;
  $("daily-date").textContent = S.date;
  $("campaign-panel").classList.toggle("hidden", S.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", S.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", S.mode !== "endless");
  const board = $("board");
  board.innerHTML = "";
  const rows = (S.progress.leaderboard || []).slice(0, 6);
  const local = localProgress().endlessBoard || [];
  const all = rows.map((r) => ({ name: r.playerName || r.playerTag || "VALKYRIE", score: r.score })).concat(local).sort((a, b) => b.score - a.score).slice(0, 6);
  if (!all.length) board.innerHTML = "<li>NO RUNS LOGGED</li>";
  for (const r of all) { const li = document.createElement("li"); li.textContent = r.name + " · " + r.score; board.appendChild(li); }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
}

function showOverlay(kicker, title, text, stars, launchLabel, showNext) {
  $("overlay").classList.remove("hidden");
  $("ov-kicker").textContent = kicker;
  $("ov-title").textContent = title;
  $("ov-text").textContent = text;
  $("ov-stars").textContent = stars || "";
  $("btn-launch").textContent = launchLabel || "LAUNCH";
  $("btn-next").classList.toggle("hidden", !showNext);
}
function hideOverlay() { $("overlay").classList.add("hidden"); }

function prepare(showMenu = true) {
  S.arena = currentArena();
  S.battle = createBattle(S.arena);
  S.phase = "menu";
  S.log = [];
  S.fx = [];
  S.trails = [];
  S.submitted = false;
  S.shareCard = null;
  $("perk-overlay").classList.add("hidden");
  $("arena-name").textContent = S.arena.name;
  $("wave-label").textContent = "STANDBY";
  $("rating-line").textContent = S.arena.par ? "PAR " + S.arena.par + "s · 3★ = UNDER PAR + NO HITS" : "SURVIVE · PERKS BETWEEN WAVES";
  $("status-line").textContent = "HANGAR STANDBY · PRESS LAUNCH";
  if (showMenu) showOverlay("VK-07 · PRE-FLIGHT", S.arena.name, S.arena.brief + " Dash through plasma (Space/Shift). Parry bolts back (Right-click/E).", "", "LAUNCH", false);
  renderSide();
  updateHud();
}

function launch(demo = false) {
  S.arena = currentArena();
  S.battle = createBattle(S.arena);
  S.log = [];
  S.fx = [];
  S.phase = "play";
  S.demo = demo;
  S.submitted = false;
  S.acc = 0;
  hideOverlay();
  $("perk-overlay").classList.add("hidden");
  $("status-line").textContent = (demo ? "DEMO PILOT ENGAGED" : "COMBAT LIVE") + " · " + S.arena.name;
  Sfx.ui();
}

// ---------------------------------------------------------------- input
window.addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") dashLatch = true;
  if (e.code === "KeyE") parryLatch = true;
  if (e.code === "Enter" && S.phase !== "play") launch(false);
  if (e.code === "KeyP") togglePause();
  if (S.battle && S.battle.status === "perk" && ["Digit1", "Digit2", "Digit3"].includes(e.code)) choosePerk(PERK_IDS[Number(e.code.slice(5)) - 1]);
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const w = screenToWorld(e.clientX, e.clientY);
  mouse.x = w.x; mouse.y = w.y; mouse.inside = true; mouse.moved = true;
});
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") return;
  Sfx.unlock();
  const w = screenToWorld(e.clientX, e.clientY);
  mouse.x = w.x; mouse.y = w.y; mouse.moved = true;
  if (e.button === 2) { mouse.parry = true; parryLatch = true; }
  else mouse.fire = true;
  if (S.phase === "menu") launch(false);
});
window.addEventListener("pointerup", (e) => {
  if (e.button === 2) mouse.parry = false; else mouse.fire = false;
});

function bindStick(el, stick) {
  const knob = el.querySelector(".knob");
  const set = (e) => {
    const r = el.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    stick.dx = dx; stick.dy = dy;
    knob.style.transform = "translate(" + dx * r.width * 0.3 + "px," + dy * r.height * 0.3 + "px)";
  };
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    Sfx.unlock();
    stick.active = true; stick.id = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch {}
    set(e);
    if (S.phase === "menu") launch(false);
  });
  el.addEventListener("pointermove", (e) => { if (stick.active && e.pointerId === stick.id) set(e); });
  const end = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.active = false; stick.id = null; stick.dx = 0; stick.dy = 0;
    knob.style.transform = "";
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}
bindStick($("stick-move"), touch.move);
bindStick($("stick-aim"), touch.aim);
for (const [id, key] of [["btn-tdash", "dash"], ["btn-tparry", "parry"]]) {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    Sfx.unlock();
    touch[key] = true;
    if (key === "dash") dashLatch = true; else parryLatch = true;
    if (S.phase === "menu") launch(false);
  });
  const up = () => { touch[key] = false; };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", up);
}

function gatherInput() {
  const b = S.battle;
  if (S.demo) return botInput(b);
  if (b.status === "perk") return S.pendingPerk ? { perk: S.pendingPerk } : {};
  let mx = 0, my = 0;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;
  if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
  if (touch.move.active) { mx = touch.move.dx; my = touch.move.dy; }
  const p = b.player;
  let ax = mouse.x, ay = mouse.y;
  let fire = mouse.fire;
  const aimTouch = touch.aim.active && Math.hypot(touch.aim.dx, touch.aim.dy) > 0.2;
  if (aimTouch) {
    ax = p.x + touch.aim.dx * 300; ay = p.y + touch.aim.dy * 300;
    fire = true;
  }
  const useAuto = S.autoAim || (!mouse.moved && !aimTouch) || (touch.aim.active && !aimTouch);
  if (useAuto) {
    let best = null, bd = Infinity;
    for (const e of b.enemies) {
      if (e.spawnT > 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) { ax = best.x; ay = best.y; }
  } else if (aimTouch === false && touch.aim.active) {
    ax = p.x + Math.cos(p.aim) * 100; ay = p.y + Math.sin(p.aim) * 100;
  }
  if (!mouse.moved && !aimTouch && !best_exists(b)) { ax = p.x + Math.cos(p.aim) * 100; ay = p.y + Math.sin(p.aim) * 100; }
  const dash = dashLatch || keys.has("Space") || keys.has("ShiftLeft") || keys.has("ShiftRight") || touch.dash;
  const parry = parryLatch || keys.has("KeyE") || mouse.parry || touch.parry;
  dashLatch = false; parryLatch = false;
  return { mx, my, ax, ay, fire, dash, parry };
}
function best_exists(b) { return b.enemies.some((e) => e.spawnT <= 0); }

function choosePerk(id) {
  if (!S.battle || S.battle.status !== "perk") return;
  S.pendingPerk = id;
  Sfx.ui();
}

function renderPerks() {
  const row = $("perk-row");
  row.innerHTML = "";
  PERK_IDS.forEach((id, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "perk-card";
    const lvl = S.battle.player.perks[id] || 0;
    btn.innerHTML = "<b>" + PERKS[id].name + " <kbd>" + (i + 1) + "</kbd></b><span>" + PERKS[id].desc + (lvl ? " (owned ×" + lvl + ")" : "") + "</span>";
    btn.addEventListener("click", () => choosePerk(id));
    row.appendChild(btn);
  });
}

// ---------------------------------------------------------------- loop
function frame(now) {
  const dtReal = Math.min(0.1, (now - S.last) / 1000);
  S.last = now;
  const b = S.battle;
  if (b && S.phase === "play") {
    if (S.hitstop > 0) {
      S.hitstop -= dtReal;
    } else {
      S.acc += dtReal;
      let steps = 0;
      while (S.acc >= DT && steps < 6) {
        const before = b.events.length;
        const wasPerk = b.status === "perk";
        const inp = gatherInput();
        if (b.status === "perk" && !inp.perk && !S.demo) { S.acc = 0; break; }
        recordTick(S.log, b.tick, inp);
        stepBattle(b, inp);
        if (inp.perk) S.pendingPerk = null;
        S.acc -= DT;
        steps++;
        handleEvents(b);
        if (b.status === "perk" && !wasPerk) { renderPerks(); $("perk-overlay").classList.remove("hidden"); }
        if (wasPerk && b.status !== "perk") $("perk-overlay").classList.add("hidden");
        if (b.status === "won" || b.status === "lost") { endRun(); break; }
      }
      if (steps >= 6) S.acc = 0;
    }
    updateFx(dtReal);
  }
  draw();
  updateHud();
  requestAnimationFrame(frame);
}

function handleEvents(b) {
  for (const ev of b.events) {
    if (ev.tick !== b.tick && !(b.status === "perk")) continue;
    if (ev._seen) continue;
    ev._seen = true;
    switch (ev.type) {
      case "rail": Sfx.rail(); S.fx.push({ kind: "muzzle", x: b.player.x + Math.cos(b.player.aim) * 30, y: b.player.y + Math.sin(b.player.aim) * 30, a: b.player.aim, t: 0.06, life: 0.06 }); break;
      case "dash": Sfx.dash(); S.trails.push({ x: b.player.x, y: b.player.y, a: b.player.aim, t: 0.3 }); break;
      case "parry": Sfx.parry(); S.fx.push({ kind: "ring", x: b.player.x, y: b.player.y, t: 0.35, life: 0.35, color: "#ffb347" }); S.hitstop = Math.max(S.hitstop, 0.08); S.shake = Math.max(S.shake, 0.35); break;
      case "hit": Sfx.hit(); S.hitstop = Math.max(S.hitstop, 0.03); S.fx.push({ kind: "spark", x: ev.x, y: ev.y, t: 0.18, life: 0.18, color: "#dce3ec" }); break;
      case "reflecthit": Sfx.hit(); S.hitstop = Math.max(S.hitstop, 0.06); S.fx.push({ kind: "spark", x: ev.x, y: ev.y, t: 0.25, life: 0.25, color: "#ffb347" }); S.fx.push({ kind: "text", text: "-" + ev.dmg, x: ev.x, y: ev.y - 20, t: 0.7, life: 0.7, color: "#ffb347" }); break;
      case "slash": Sfx.slash(); S.fx.push({ kind: "slash", x: ev.x, y: ev.y, t: 0.2, life: 0.2 }); break;
      case "kill": Sfx.kill(); S.fx.push({ kind: "boom", x: ev.x, y: ev.y, t: 0.4, life: 0.4, r: 30 }); S.shake = Math.max(S.shake, 0.2); break;
      case "bosskill": Sfx.boss(); S.fx.push({ kind: "boom", x: ev.x, y: ev.y, t: 0.9, life: 0.9, r: 120 }); S.shake = 1; S.hitstop = 0.16; break;
      case "hurt": Sfx.hurt(); S.shake = Math.max(S.shake, 0.6); S.fx.push({ kind: "ring", x: b.player.x, y: b.player.y, t: 0.3, life: 0.3, color: "#ff2e4c" }); break;
      case "overdrive": Sfx.overdrive(); banner("OVERDRIVE"); break;
      case "wave": banner(ev.label); $("wave-label").textContent = ev.label; break;
      case "waveclear": banner("WAVE CLEAR"); break;
      default: break;
    }
  }
  if (b.events.length > 40) b.events.splice(0, b.events.length - 40);
}

function banner(text) {
  const el = $("banner");
  el.textContent = text;
  el.classList.remove("hidden");
  S.banner = 1.2;
}

function updateFx(dt) {
  for (const f of S.fx) f.t -= dt;
  S.fx = S.fx.filter((f) => f.t > 0);
  for (const t of S.trails) t.t -= dt;
  S.trails = S.trails.filter((t) => t.t > 0);
  if (S.battle && S.battle.player.dashT > 0) S.trails.push({ x: S.battle.player.x, y: S.battle.player.y, a: S.battle.player.aim, t: 0.22 });
  S.shake = Math.max(0, S.shake - dt * 3);
  if (S.banner > 0) { S.banner -= dt; if (S.banner <= 0) $("banner").classList.add("hidden"); }
}

async function endRun() {
  const b = S.battle;
  S.phase = "over";
  const local = scoreBattle(b);
  let scoring = local;
  let share = b.mode === "daily" ? buildShareCard(S.arena.date, local) : null;
  if (!S.demo) {
    try {
      const { res, data } = await api("/api/run/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: S.revision, mode: S.mode, sectorId: S.sectorId, date: S.date, seed: S.seed, inputs: S.log, ticks: b.tick })
      });
      if (res.status === 409 && data && typeof data.currentRevision === "number") {
        S.revision = data.currentRevision;
      } else if (data && data.scoring && data.authoritative) {
        scoring = data.scoring;
        if (data.shareCard) share = data.shareCard;
        if (typeof data.revision === "number") S.revision = data.revision;
        if (data.state) {
          if (Array.isArray(data.state.levels)) S.progress.levels = data.state.levels;
          if (Array.isArray(data.state.leaderboard)) S.progress.leaderboard = data.state.leaderboard;
        }
      }
    } catch {}
    if (S.mode === "campaign" && scoring.won) {
      const prev = localProgress()["campaign:" + S.sectorId];
      if (!prev || scoring.stars >= (prev.stars || 0)) saveLocal("campaign:" + S.sectorId, { stars: scoring.stars, score: scoring.score });
      const l = S.progress.levels.find((x) => x.levelId === "campaign:" + S.sectorId);
      if (!l) S.progress.levels.push({ levelId: "campaign:" + S.sectorId, stars: scoring.stars, score: scoring.score });
    }
    if (S.mode === "endless") {
      const lb = localProgress().endlessBoard || [];
      lb.push({ name: "YOU", score: scoring.score });
      saveLocal("endlessBoard", lb.sort((a, c) => c.score - a.score).slice(0, 6));
    }
    if (S.mode === "daily" && scoring.won) saveLocal("daily:" + S.date, { stars: scoring.stars, score: scoring.score });
  }
  S.shareCard = share;
  if (share) $("share-card").textContent = share;
  $("revision-pill").textContent = "REV " + S.revision;
  computeUnlocked();
  renderSide();
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const title = scoring.won ? "SECTOR CLEARED" : S.mode === "endless" ? "OVERDRIVE ENDED" : "FRAME DOWN";
  const text = "Score " + scoring.score + " · " + scoring.time.toFixed(1) + "s · Kills " + scoring.kills + " · Parries " + scoring.parries + " · Max combo x" + scoring.maxCombo + " · Hits taken " + scoring.hitsTaken + (S.mode === "endless" ? " · Waves " + scoring.wavesCleared : "");
  const showNext = S.mode === "campaign" && scoring.won && S.sectorId < 6;
  showOverlay((S.demo ? "DEMO · " : "") + "COMBAT TELEMETRY", title, text, stars, "RELAUNCH", showNext);
  $("status-line").textContent = title + " · SCORE " + scoring.score;
}

function togglePause() {
  if (S.phase === "play") { S.phase = "pause"; showOverlay("PAUSED", "SYSTEMS HOLD", "Press P or Resume to continue.", "", "RESUME", false); }
  else if (S.phase === "pause") { S.phase = "play"; hideOverlay(); }
}

// ---------------------------------------------------------------- rendering
let view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const fit = Math.min(w / ARENA.w, h / ARENA.h);
  const canvasAspect = w / h;
  let scale = fit;
  let camX = ARENA.w / 2, camY = ARENA.h / 2;
  // Portrait/tall stages: zoom so the arena fills the height, follow the mech horizontally.
  if (canvasAspect < ARENA.w / ARENA.h - 0.05) {
    scale = Math.max(fit, Math.min(h / ARENA.h, (w / ARENA.w) * 2.1));
    const p = S.battle ? S.battle.player : { x: camX, y: camY };
    const halfW = w / scale / 2, halfH = h / scale / 2;
    camX = halfW * 2 >= ARENA.w ? ARENA.w / 2 : Math.max(halfW, Math.min(ARENA.w - halfW, p.x));
    camY = halfH * 2 >= ARENA.h ? ARENA.h / 2 : Math.max(halfH, Math.min(ARENA.h - halfH, p.y));
  }
  view = { scale, fit, ox: w / 2 - camX * scale, oy: h / 2 - camY * scale, w, h, dpr, camX, camY };
}
window.addEventListener("resize", resize);

function screenToWorld(cx, cy) {
  const r = canvas.getBoundingClientRect();
  return { x: (cx - r.left - view.ox) / view.scale, y: (cy - r.top - view.oy) / view.scale };
}

function drawFloor() {
  const { w, h, ox, oy, scale } = view;
  ctx.fillStyle = "#0e1116";
  ctx.fillRect(0, 0, w, h);
  // world extents in screen space; grid continues across margins
  const left = ox, top = oy, right = ox + ARENA.w * scale, bottom = oy + ARENA.h * scale;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#1c232d";
  ctx.beginPath();
  const step = 80 * scale;
  for (let x = left % step; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
  for (let y = top % step; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
  ctx.stroke();
  // major plates
  ctx.strokeStyle = "#232c38";
  ctx.beginPath();
  const big = 320 * scale;
  for (let x = left % big; x < w; x += big) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
  for (let y = top % big; y < h; y += big) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
  ctx.stroke();
  // plate labels
  ctx.fillStyle = "#26303c";
  ctx.font = Math.max(9, 16 * scale) + "px " + "monospace";
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    ctx.fillText("BAY " + String.fromCharCode(65 + j) + (i + 1), left + (i * 320 + 14) * scale, top + (j * 320 + 30) * scale);
  }
  // arena boundary with hazard corners
  const pad = ARENA.pad * scale;
  ctx.strokeStyle = "#3a4654";
  ctx.lineWidth = 2;
  ctx.strokeRect(left + pad, top + pad, (ARENA.w - 2 * ARENA.pad) * scale, (ARENA.h - 2 * ARENA.pad) * scale);
  ctx.strokeStyle = "#ff2e4c";
  ctx.lineWidth = 3;
  const L = 46 * scale;
  const corners = [[left + pad, top + pad, 1, 1], [right - pad, top + pad, -1, 1], [left + pad, bottom - pad, 1, -1], [right - pad, bottom - pad, -1, -1]];
  ctx.beginPath();
  for (const [cx, cy, sx, sy] of corners) { ctx.moveTo(cx + sx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * L); }
  ctx.stroke();
  // center hex landing pad
  const ccx = left + (ARENA.w / 2) * scale, ccy = top + (ARENA.h / 2) * scale;
  ctx.strokeStyle = "#232c38";
  ctx.lineWidth = 2;
  for (const rr of [120, 150]) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; const x = ccx + Math.cos(a) * rr * scale, y = ccy + Math.sin(a) * rr * scale; if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.closePath(); ctx.stroke();
  }
  ctx.fillStyle = "#232c38";
  ctx.font = Math.max(8, 13 * scale) + "px monospace";
  ctx.fillText("VK-07 LAUNCH PAD", ccx - 52 * scale, ccy + 6 * scale);
}

function poly(x, y, r, n, rot = 0) {
  ctx.beginPath();
  for (let k = 0; k < n; k++) { const a = rot + (k / n) * Math.PI * 2; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.closePath();
}

function drawMech(p, b) {
  // dash afterimages
  for (const t of S.trails) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, t.t / 0.3) * 0.35;
    ctx.translate(t.x, t.y);
    ctx.rotate(t.a);
    ctx.fillStyle = "#dce3ec";
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-14, -14); ctx.lineTo(-8, 0); ctx.lineTo(-14, 14); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  const z = spriteZoom();
  ctx.scale(z, z);
  // thruster glow
  const moving = Math.hypot(p.vx, p.vy) > 40;
  if (moving) {
    const va = Math.atan2(p.vy, p.vx);
    ctx.save();
    ctx.rotate(va + Math.PI);
    const fl = p.dashT > 0 ? 46 : 22 + Math.sin(b.tick * 0.8) * 4;
    const g = ctx.createLinearGradient(10, 0, 10 + fl, 0);
    g.addColorStop(0, "rgba(255,179,71,.9)"); g.addColorStop(1, "rgba(255,179,71,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(12, -6); ctx.lineTo(12 + fl, 0); ctx.lineTo(12, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.rotate(p.aim);
  // legs / feet
  ctx.fillStyle = "#6f7b8a";
  ctx.fillRect(-16, -20, 12, 7);
  ctx.fillRect(-16, 13, 12, 7);
  // shoulders
  ctx.fillStyle = "#aab5c2";
  ctx.strokeStyle = "#f2f5f9";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-6, -22); ctx.lineTo(10, -18); ctx.lineTo(8, -10); ctx.lineTo(-10, -12); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-6, 22); ctx.lineTo(10, 18); ctx.lineTo(8, 10); ctx.lineTo(-10, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
  // rail cannon
  ctx.fillStyle = "#c7d0db";
  ctx.fillRect(8, -3.5, 30, 7);
  ctx.fillStyle = "#ff2e4c";
  ctx.fillRect(32, -3.5, 4, 7);
  // torso
  const body = ctx.createLinearGradient(-16, -14, 18, 14);
  body.addColorStop(0, "#f4f7fa"); body.addColorStop(0.5, "#dce3ec"); body.addColorStop(1, "#8f9baa");
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(6, -14); ctx.lineTo(-14, -12); ctx.lineTo(-18, 0); ctx.lineTo(-14, 12); ctx.lineTo(6, 14); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#4a5664"; ctx.lineWidth = 1.5; ctx.stroke();
  // signal stripe + visor
  ctx.fillStyle = "#ff2e4c";
  ctx.fillRect(-12, -2, 8, 4);
  ctx.fillStyle = "#22e58a";
  ctx.fillRect(6, -4, 6, 8);
  ctx.restore();

  // shield ring
  ctx.save();
  ctx.strokeStyle = p.hurtT > 0 && Math.floor(b.tick / 3) % 2 ? "#ff2e4c" : "rgba(34,229,138,.75)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.shield / p.maxShield)); ctx.stroke();
  ctx.restore();

  if (p.dashT > 0) {
    ctx.strokeStyle = "rgba(220,227,236,.8)";
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 31, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (p.parryT > 0) {
    const half = parryArcHalf(p);
    ctx.save();
    ctx.strokeStyle = "#ffb347";
    ctx.lineWidth = 6;
    ctx.shadowColor = "#ffb347"; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(p.x, p.y, 44, p.aim - half, p.aim + half); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#fff1d6";
    ctx.beginPath(); ctx.arc(p.x, p.y, 50, p.aim - half, p.aim + half); ctx.stroke();
    ctx.restore();
  }
}

function spriteZoom() {
  return Math.max(1, Math.min(1.8, 0.78 / Math.max(0.01, view.scale)));
}

function drawEnemy(e, b) {
  ctx.save();
  ctx.translate(e.x, e.y);
  const z = spriteZoom();
  ctx.save();
  ctx.scale(z, z);
  if (e.spawnT > 0) {
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = "#ff2e4c";
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2;
    poly(0, 0, e.r + 14 + e.spawnT * 30, 6, b.tick * 0.05);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.restore();
    return;
  }
  const flash = e.flash > 0;
  const red = flash ? "#ffffff" : "#ff2e4c";
  ctx.rotate(e.facing);
  if (e.type === "drone") {
    ctx.fillStyle = flash ? "#fff" : "#3a0d16";
    ctx.strokeStyle = red; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(e.r + 4, 0); ctx.lineTo(0, -e.r); ctx.lineTo(-e.r, 0); ctx.lineTo(0, e.r); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#ff8a9b";
    ctx.beginPath(); ctx.arc(2, 0, 4, 0, Math.PI * 2); ctx.fill();
    // rotor ticks
    ctx.strokeStyle = "rgba(255,46,76,.5)";
    ctx.beginPath(); ctx.moveTo(-e.r, -e.r - 4); ctx.lineTo(-e.r + 8, -e.r - 4); ctx.moveTo(-e.r, e.r + 4); ctx.lineTo(-e.r + 8, e.r + 4); ctx.stroke();
  } else if (e.type === "sniper") {
    ctx.fillStyle = flash ? "#fff" : "#2a0a11";
    ctx.strokeStyle = red; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(e.r + 6, 0); ctx.lineTo(-e.r, -e.r * 0.9); ctx.lineTo(-e.r * 0.4, 0); ctx.lineTo(-e.r, e.r * 0.9); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#ff8a9b"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(e.r + 22, 0); ctx.stroke();
  } else if (e.type === "heavy") {
    ctx.fillStyle = flash ? "#fff" : "#3b0d17";
    ctx.strokeStyle = red; ctx.lineWidth = 3;
    ctx.fillRect(-e.r, -e.r * 0.85, e.r * 1.7, e.r * 1.7);
    ctx.strokeRect(-e.r, -e.r * 0.85, e.r * 1.7, e.r * 1.7);
    ctx.fillStyle = "#ff8a9b";
    ctx.fillRect(e.r * 0.3, -5, e.r * 0.9, 10);
    ctx.fillStyle = "#ff2e4c";
    ctx.fillRect(-e.r * 0.6, -e.r * 0.4, 8, e.r * 0.8);
    if (e.shieldBroken <= 0) {
      ctx.strokeStyle = "#ffb3bf";
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, e.r + 10, -Math.PI * 0.45, Math.PI * 0.45); ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(255,179,71,.6)";
      ctx.setLineDash([3, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, e.r + 10, -Math.PI * 0.45, Math.PI * 0.45); ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (e.type === "turret") {
    ctx.fillStyle = "#1a212a";
    ctx.strokeStyle = "#8d99a8"; ctx.lineWidth = 2;
    poly(0, 0, e.r, 8, Math.PI / 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = red;
    ctx.fillRect(0, -4, e.r + 16, 8);
    ctx.fillStyle = "#ff8a9b";
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
  } else if (e.type === "boss") {
    ctx.fillStyle = flash ? "#fff" : "#2b0a12";
    ctx.strokeStyle = "#ff5470"; ctx.lineWidth = 4;
    poly(0, 0, e.r, 6, 0); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#ff2e4c"; ctx.lineWidth = 2;
    poly(0, 0, e.r * 0.65, 6, Math.PI / 6); ctx.stroke();
    ctx.fillStyle = "#ffb347";
    ctx.beginPath(); ctx.arc(e.r * 0.25, 0, 9, 0, Math.PI * 2); ctx.fill();
    // shoulder cannons
    ctx.fillStyle = "#8d1a2c";
    ctx.fillRect(-10, -e.r - 12, 34, 12);
    ctx.fillRect(-10, e.r, 34, 12);
  }
  ctx.restore();
  ctx.restore();
  // hp bar for non-drones
  if (e.type !== "drone" && e.hp < e.maxHp) {
    const w = e.r * 2.2;
    ctx.fillStyle = "#0b0e12";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 16, w, 5);
    ctx.fillStyle = "#ff2e4c";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 16, w * Math.max(0, e.hp / e.maxHp), 5);
  }
  // telegraph
  if (e.telegraph > 0) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,46,76," + (0.35 + 0.5 * (1 - e.telegraph / 0.85)) + ")";
    ctx.lineWidth = e.telegraph < 0.25 ? 3 : 1.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.tx, e.ty); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#ff2e4c";
    ctx.beginPath(); ctx.arc(e.tx, e.ty, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

function drawBolts(b) {
  for (const bolt of b.bolts) {
    const a = Math.atan2(bolt.vy, bolt.vx);
    ctx.save();
    ctx.translate(bolt.x, bolt.y);
    ctx.rotate(a);
    if (bolt.owner === "enemy") {
      ctx.fillStyle = bolt.kind === "heavy" || bolt.kind === "boss" ? "#ff5470" : "#ff2e4c";
      ctx.shadowColor = "#ff2e4c"; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.ellipse(0, 0, bolt.r * 1.8, bolt.r, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd0d7";
      ctx.beginPath(); ctx.arc(bolt.r * 0.4, 0, bolt.r * 0.45, 0, Math.PI * 2); ctx.fill();
    } else if (bolt.reflected) {
      ctx.fillStyle = "#ffb347";
      ctx.shadowColor = "#ffb347"; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.ellipse(0, 0, bolt.r * 2.4, bolt.r, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff6e6";
      ctx.fillRect(-bolt.r, -1.5, bolt.r * 2, 3);
    } else {
      ctx.fillStyle = "#eaf6ff";
      ctx.shadowColor = "#9fd8ff"; ctx.shadowBlur = 8;
      ctx.fillRect(-26, -2.4, 36, 4.8);
    }
    ctx.restore();
  }
}

function drawFx() {
  for (const f of S.fx) {
    const k = f.t / f.life;
    ctx.save();
    ctx.globalAlpha = Math.max(0, k);
    if (f.kind === "ring") {
      ctx.strokeStyle = f.color; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(f.x, f.y, 30 + (1 - k) * 50, 0, Math.PI * 2); ctx.stroke();
    } else if (f.kind === "spark") {
      ctx.strokeStyle = f.color; ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const r0 = 4 + (1 - k) * 10, r1 = r0 + 8; ctx.beginPath(); ctx.moveTo(f.x + Math.cos(a) * r0, f.y + Math.sin(a) * r0); ctx.lineTo(f.x + Math.cos(a) * r1, f.y + Math.sin(a) * r1); ctx.stroke(); }
    } else if (f.kind === "boom") {
      ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1 - k) + 6, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "rgba(255,46,76," + 0.5 * k + ")";
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.6 * k, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === "muzzle") {
      ctx.translate(f.x, f.y); ctx.rotate(f.a);
      ctx.fillStyle = "#eaf6ff";
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(18, 0); ctx.lineTo(0, 6); ctx.closePath(); ctx.fill();
    } else if (f.kind === "slash") {
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, 26, -1.2, 1.2); ctx.stroke();
    } else if (f.kind === "text") {
      ctx.fillStyle = f.color; ctx.font = "bold 18px monospace";
      ctx.fillText(f.text, f.x - 12, f.y - (1 - k) * 24);
    }
    ctx.restore();
  }
}

function draw() {
  resize();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  const b = S.battle;
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * 8 * S.shake, (Math.random() - 0.5) * 8 * S.shake);
  drawFloor();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  if (b) {
    for (const e of b.enemies) drawEnemy(e, b);
    drawBolts(b);
    drawMech(b.player, b);
    drawFx();
    // boss bar
    const boss = b.enemies.find((e) => e.type === "boss");
    if (boss) {
      const w = 520, x = ARENA.w / 2 - w / 2, y = ARENA.h - 30;
      ctx.fillStyle = "rgba(11,14,18,.85)"; ctx.fillRect(x - 4, y - 18, w + 8, 26);
      ctx.fillStyle = "#3a4654"; ctx.fillRect(x, y, w, 8);
      ctx.fillStyle = "#ff2e4c"; ctx.fillRect(x, y, w * Math.max(0, boss.hp / boss.maxHp), 8);
      ctx.fillStyle = "#dce3ec"; ctx.font = "12px monospace";
      ctx.fillText("SECTOR COMMAND MECH", x, y - 5);
    }
    if (b.overdriveT > 0) {
      ctx.strokeStyle = "rgba(255,179,71,.8)"; ctx.lineWidth = 6;
      ctx.strokeRect(ARENA.pad, ARENA.pad, ARENA.w - 2 * ARENA.pad, ARENA.h - 2 * ARENA.pad);
    }
    drawOffscreenMarkers(b);
    // combo callout
    if (b.combo >= 3) {
      ctx.fillStyle = "#ffb347"; ctx.font = "bold 28px monospace";
      ctx.fillText("COMBO x" + b.combo, ARENA.pad + 20, ARENA.pad + 44);
    }
  }
  ctx.restore();
  // HUD scanlines subtle
  ctx.fillStyle = "rgba(255,255,255,.015)";
  for (let y = 0; y < view.h; y += 4) ctx.fillRect(0, y, view.w, 1);
}

function updateHud() {
  const b = S.battle;
  if (!b) return;
  const p = b.player;
  $("clock-pill").textContent = "T+" + b.time.toFixed(1) + "s";
  $("t-shield").textContent = Math.round(p.shield) + "%";
  $("bar-shield").style.width = Math.max(0, p.shield) + "%";
  $("t-od").textContent = b.overdriveT > 0 ? "ACTIVE" : Math.round(b.overdrive) + "%";
  $("bar-od").style.width = Math.round(b.overdrive) + "%";
  $("stat-combo").textContent = "x" + b.combo;
  $("stat-score").textContent = String(scoreBattle(b).score);
  $("stat-kills").textContent = String(b.stats.kills);
  $("stat-parries").textContent = String(b.stats.parries);
  $("stat-hits").textContent = String(b.stats.hitsTaken);
  const maxC = p.perks.twin ? 2 : 1;
  $("stat-dash").textContent = "◆".repeat(p.dashCharges) + "◇".repeat(Math.max(0, maxC - p.dashCharges));
  $("stat-parrycd").textContent = p.parryT > 0 ? "ACTIVE" : p.parryCd > 0 ? "COOL" : "READY";
  const st = scoreBattle(b).stars;
  $("stat-stars").textContent = "★".repeat(st) + "☆".repeat(3 - st);
  const pl = $("perk-list");
  const owned = PERK_IDS.filter((k) => p.perks[k]);
  pl.innerHTML = owned.length ? owned.map((k) => "<li>" + PERKS[k].name + (p.perks[k] > 1 ? " ×" + p.perks[k] : "") + "</li>").join("") : '<li class="none">STOCK LOADOUT</li>';
  if (b.waveLabel && S.phase === "play") $("wave-label").textContent = b.waveLabel + (b.mode === "endless" ? "" : " / " + b.arena.waves.length);
  $("btn-mute").textContent = Sfx.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(Sfx.isMuted()));
}

// ---------------------------------------------------------------- buttons
document.querySelectorAll(".mode").forEach((btn) => btn.addEventListener("click", () => { S.mode = btn.dataset.mode; Sfx.ui(); prepare(true); }));
$("btn-launch").addEventListener("click", () => { if (S.phase === "pause") togglePause(); else launch(false); });
$("btn-next").addEventListener("click", () => { S.sectorId = Math.min(6, S.sectorId + 1); prepare(false); launch(false); });
$("btn-restart").addEventListener("click", () => launch(false));
$("btn-pause").addEventListener("click", togglePause);
$("btn-demo").addEventListener("click", () => launch(true));
$("btn-auto").addEventListener("click", () => {
  S.autoAim = !S.autoAim;
  $("btn-auto").textContent = S.autoAim ? "AUTO-AIM ON" : "AUTO-AIM OFF";
  $("btn-auto").setAttribute("aria-pressed", String(S.autoAim));
});
$("btn-mute").addEventListener("click", () => { Sfx.toggle(); updateHud(); });
$("btn-prev-sector").addEventListener("click", () => { S.sectorId = Math.max(1, S.sectorId - 1); prepare(true); });
$("btn-next-sector").addEventListener("click", () => { if (S.sectorId + 1 <= S.unlocked) S.sectorId++; prepare(true); });
$("btn-share").addEventListener("click", async () => {
  const text = S.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "TELEMETRY CARD COPIED"; } catch { $("status-line").textContent = "COPY UNAVAILABLE · CARD SHOWN"; }
});

// debug / capture hooks
window.__APEX__ = {
  state: S,
  launch,
  prepare,
  choosePerk,
  score: () => scoreBattle(S.battle),
  setMode(mode, id) { S.mode = mode; if (id) S.sectorId = id; prepare(true); },
  stepTicks(n, demo = true) {
    const b = S.battle;
    for (let i = 0; i < n; i++) {
      if (b.status === "won" || b.status === "lost") break;
      const inp = demo ? botInput(b) : gatherInput();
      recordTick(S.log, b.tick, inp);
      stepBattle(b, inp);
      handleEvents(b);
    }
    if (b.status === "perk") { renderPerks(); $("perk-overlay").classList.remove("hidden"); }
  },
  poseParry() {
    const b = S.battle;
    b.player.parryT = 0.2;
    S.phase = "pause";
  },
  metrics() {
    return { sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, phase: S.phase, status: S.battle && S.battle.status, enemies: S.battle ? S.battle.enemies.length : 0, bolts: S.battle ? S.battle.bolts.length : 0, tick: S.battle ? S.battle.tick : 0 };
  }
};

prepare(true);
loadProgress();
requestAnimationFrame(frame);

function drawOffscreenMarkers(b) {
  const { w, h, ox, oy, scale } = view;
  const x0 = -ox / scale, y0 = -oy / scale, x1 = (w - ox) / scale, y1 = (h - oy) / scale;
  if (x0 <= 0 && y0 <= 0 && x1 >= ARENA.w && y1 >= ARENA.h) return;
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  const mark = (wx, wy, color, size) => {
    const sx = ox + wx * scale, sy = oy + wy * scale;
    if (sx >= 6 && sx <= w - 6 && sy >= 6 && sy <= h - 6) return;
    const cx = Math.max(14, Math.min(w - 14, sx)), cy = Math.max(14, Math.min(h - 14, sy));
    const a = Math.atan2(sy - cy, sx - cx);
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(a);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(size, 0); ctx.lineTo(-size * 0.7, -size * 0.7); ctx.lineTo(-size * 0.7, size * 0.7); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  for (const e of b.enemies) mark(e.x, e.y, e.type === "boss" ? "#ffb347" : "#ff2e4c", e.type === "boss" ? 11 : 7);
  for (const bolt of b.bolts) if (bolt.owner === "enemy") mark(bolt.x, bolt.y, "rgba(255,46,76,.7)", 4);
  ctx.restore();
}
