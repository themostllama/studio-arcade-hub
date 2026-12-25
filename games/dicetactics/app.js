import {
  CAMPAIGN,
  RELICS,
  SOCKETS,
  applyAction,
  botRelicChoice,
  botTurnActions,
  buildShareCard,
  createRun,
  critThreshold,
  incomingFor,
  lockedSockets,
  previewTurn,
  scoreRun,
  starsFor,
  utcDateKey
} from "./shared/engine.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "dicetactics_muted", masterGain: 0.5 });
const $ = (id) => document.getElementById(id);

const LS_KEY = "dicetactics_local_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { return {}; }
}
function saveLocal(patch) {
  const cur = loadLocal();
  const next = { ...cur, ...patch };
  try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch {}
  return next;
}

const state = {
  mode: "campaign",
  run: null,
  selected: null,
  actions: [],
  revision: 0,
  submitted: false,
  startedAt: Date.now(),
  hint: null,
  server: null,
  endlessSeed: "descent"
};

const PIPS = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
};

function dieEl(v, opts = {}) {
  const el = document.createElement(opts.button === false ? "span" : "button");
  if (opts.button !== false) el.type = "button";
  el.className = "die" + (v >= 5 ? " red" : "") + (opts.cls ? " " + opts.cls : "");
  for (let i = 0; i < 9; i++) {
    const p = document.createElement("i");
    if (PIPS[v] && PIPS[v].includes(i)) p.className = "on";
    el.appendChild(p);
  }
  el.setAttribute("aria-label", "Die showing " + v);
  return el;
}

const ART = {
  rat: '<svg viewBox="0 0 80 80"><ellipse cx="40" cy="50" rx="22" ry="14" fill="#6b5a4a"/><circle cx="56" cy="42" r="10" fill="#7a6856"/><circle cx="52" cy="33" r="5" fill="#8a7663"/><circle cx="62" cy="34" r="5" fill="#8a7663"/><circle cx="60" cy="41" r="2" fill="#d93829"/><path d="M18 52 Q4 50 6 38" stroke="#b9a88f" stroke-width="2" fill="none"/><path d="M64 46 l8 2 M64 49 l8 3" stroke="#f4efe4" stroke-width="1.5"/><path d="M30 62 l-2 6 M46 63 l2 6" stroke="#3a2e24" stroke-width="3"/></svg>',
  skeleton: '<svg viewBox="0 0 80 80"><circle cx="38" cy="20" r="11" fill="#f4efe4"/><circle cx="34" cy="19" r="2.5" fill="#191410"/><circle cx="42" cy="19" r="2.5" fill="#191410"/><path d="M33 26 h10" stroke="#191410" stroke-width="1.5"/><path d="M38 31 v22" stroke="#e6dccb" stroke-width="3"/><path d="M28 36 h20 M29 42 h18 M30 48 h16" stroke="#e6dccb" stroke-width="2.5"/><path d="M38 53 l-7 16 M38 53 l7 16" stroke="#e6dccb" stroke-width="3"/><path d="M62 8 v64" stroke="#8a6526" stroke-width="2.5"/><path d="M58 12 l4 -8 l4 8 z" fill="#c9c1b2"/><path d="M48 40 l14 -2" stroke="#e6dccb" stroke-width="3"/></svg>',
  cultist: '<svg viewBox="0 0 80 80"><path d="M40 8 L60 66 H20 Z" fill="#3b2230"/><path d="M40 8 L50 66 H30 Z" fill="#4a2b3c"/><circle cx="40" cy="26" r="8" fill="#120c0a"/><circle cx="37" cy="26" r="1.6" fill="#d93829"/><circle cx="43" cy="26" r="1.6" fill="#d93829"/><path d="M22 66 h36" stroke="#d4a24c" stroke-width="2"/><circle cx="56" cy="46" r="5" fill="none" stroke="#d4a24c" stroke-width="1.5"/></svg>',
  ghoul: '<svg viewBox="0 0 80 80"><path d="M22 64 Q18 34 40 28 Q62 34 58 64 Z" fill="#6f7a5e"/><circle cx="40" cy="24" r="12" fill="#87926f"/><circle cx="35" cy="23" r="2.4" fill="#d93829"/><circle cx="45" cy="23" r="2.4" fill="#d93829"/><path d="M33 31 l3 3 l3 -3 l3 3 l3 -3" stroke="#f4efe4" stroke-width="1.5" fill="none"/><path d="M22 46 l-10 10 M58 46 l10 10" stroke="#6f7a5e" stroke-width="5" stroke-linecap="round"/></svg>',
  knight: '<svg viewBox="0 0 80 80"><path d="M26 30 Q40 8 54 30 V44 H26 Z" fill="#7d6a5a"/><path d="M31 32 h18" stroke="#191410" stroke-width="3"/><path d="M24 44 h32 l4 24 H20 Z" fill="#6a584a"/><path d="M30 50 h20 M28 58 h24" stroke="#8a4a2a" stroke-width="2"/><path d="M60 20 v48" stroke="#b9a88f" stroke-width="3"/><path d="M54 30 h12" stroke="#b9a88f" stroke-width="3"/><path d="M14 46 q8 8 0 20 q-8 -12 0 -20" fill="#5a3f2c" stroke="#d4a24c" stroke-width="1.5"/></svg>',
  wraith: '<svg viewBox="0 0 80 80"><path d="M24 70 Q16 30 40 12 Q64 30 56 70 L50 62 L44 70 L38 62 L32 70 Z" fill="#bfc6cc" opacity="0.82"/><circle cx="34" cy="34" r="3" fill="#191410"/><circle cx="46" cy="34" r="3" fill="#191410"/><path d="M36 44 q4 4 8 0" stroke="#191410" stroke-width="1.5" fill="none"/></svg>',
  lich: '<svg viewBox="0 0 80 80"><path d="M40 4 l6 8 h-12 z" fill="#d4a24c"/><path d="M28 12 h24 v-4 h-24 z" fill="#d4a24c"/><circle cx="40" cy="26" r="13" fill="#ece4d3"/><circle cx="35" cy="25" r="3.2" fill="#d93829"/><circle cx="45" cy="25" r="3.2" fill="#d93829"/><path d="M34 34 h12" stroke="#191410" stroke-width="1.5"/><path d="M22 42 L40 38 L58 42 L62 74 H18 Z" fill="#2d2238"/><path d="M40 40 v32" stroke="#d4a24c" stroke-width="1.5"/><circle cx="40" cy="54" r="5" fill="#d93829" opacity="0.85"/></svg>'
};

const SOCKET_LABEL = { strike: "STRIKE", shield: "SHIELD", crit: "CRIT ×2", heal: "HEAL", reroll: "REROLL" };

function newRun(mode = state.mode) {
  state.mode = mode;
  const opts = {};
  if (mode === "daily") opts.date = utcDateKey();
  if (mode === "endless") opts.seed = state.endlessSeed;
  state.run = createRun(mode, opts);
  state.actions = [];
  state.selected = null;
  state.submitted = false;
  state.startedAt = Date.now();
  state.hint = null;
  hideOverlay();
  render();
}

function act(a) {
  const r = applyAction(state.run, a);
  if (!r.ok) {
    flash(r.reason);
    return false;
  }
  state.actions.push(a);
  state.hint = null;
  return true;
}

function flash(msg) {
  const h = $("howto");
  h.textContent = String(msg || "").toUpperCase();
  h.style.color = "#ff8a7a";
  clearTimeout(flash.t);
  flash.t = setTimeout(() => { h.style.color = ""; renderHowto(); }, 1200);
}

function renderHowto() {
  $("howto").textContent = "Tap a die, then tap a brass socket. Tap an enemy to target it. Tap a filled socket to take its die back.";
}

function sfx(kind) {
  try {
    audio.play(kind === "crit" ? "synth-chime" : kind === "threat" ? "drop-d-pluck" : "hardware-click");
  } catch {}
}

function onDie(i) {
  const run = state.run;
  if (run.phase !== "player") return;
  if (run.dice[i].used) return;
  state.selected = state.selected === i ? null : i;
  render();
}

function onSocket(s) {
  const run = state.run;
  if (run.phase !== "player") return;
  if (s !== "reroll" && run.slots[s] != null && state.selected == null) {
    if (act({ t: "unplace", s })) render();
    return;
  }
  if (state.selected == null) {
    flash("pick a die first");
    return;
  }
  const d = state.selected;
  if (act({ t: "place", d, s })) {
    state.selected = null;
    sfx("place");
  }
  render();
}

function onEnemy(i) {
  const run = state.run;
  if (run.phase !== "player") return;
  if (act({ t: "target", i })) render();
}

function endTurn() {
  const run = state.run;
  if (run.phase !== "player") return;
  if (act({ t: "end" })) {
    state.selected = null;
    render();
    afterChange();
  }
}

function showHint() {
  const run = state.run;
  if (run.phase !== "player") return;
  const plan = botTurnActions(run).filter((a) => a.t === "place");
  state.hint = plan;
  render();
}

function afterChange() {
  const run = state.run;
  if (run.phase === "relic") showRelicDraft();
  else if (run.phase === "won" || run.phase === "lost") finishRun();
}

function hideOverlay() { $("overlay").hidden = true; }

function showRelicDraft() {
  const run = state.run;
  $("overlay").hidden = false;
  $("overlay-kicker").textContent = "FLOOR " + run.floor + " CLEARED · RELIC DRAFT";
  $("overlay-title").textContent = "Carve one relic into your kit";
  const body = $("overlay-body");
  body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "relic-choices";
  run.relicChoices.forEach((r, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "relic-choice";
    b.innerHTML = "<b></b><span></span>";
    b.querySelector("b").textContent = RELICS[r].name;
    b.querySelector("span").textContent = RELICS[r].text;
    b.addEventListener("click", () => {
      if (act({ t: "relic", i })) {
        hideOverlay();
        render();
        afterChange();
      }
    });
    wrap.appendChild(b);
  });
  body.appendChild(wrap);
  $("overlay-actions").innerHTML = "";
}

async function submitRun(final = false) {
  const run = state.run;
  const body = {
    expectedRevision: state.revision,
    mode: run.mode,
    date: run.date || undefined,
    seed: run.mode === "endless" ? state.endlessSeed : undefined,
    actions: state.actions,
    timeMs: Date.now() - state.startedAt,
    final
  };
  try {
    const r = await fetch("/api/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409) {
      const j = await r.json();
      state.revision = j.currentRevision;
      return submitRun(final);
    }
    if (!r.ok) return null;
    const j = await r.json();
    state.revision = j.revision;
    state.server = j.state;
    return j;
  } catch {
    return null;
  }
}

async function finishRun() {
  const run = state.run;
  if (state.submitted) { showEnd(); return; }
  sfx(state.run.phase === "won" ? "crit" : "threat");
  state.submitted = true;
  const card = buildShareCard(run);
  $("share-card").textContent = card;
  const local = loadLocal();
  const patch = {};
  if (run.mode === "daily") {
    const days = { ...(local.dailyDays || {}) };
    if (run.phase === "won") days[run.date] = true;
    patch.dailyDays = days;
  }
  if (run.mode === "campaign") patch.campaignBest = Math.max(local.campaignBest || 0, scoreRun(run));
  if (run.mode === "endless") patch.endlessBest = Math.max(local.endlessBest || 0, run.floorsCleared);
  saveLocal(patch);
  showEnd();
  await submitRun(run.mode === "endless");
  await refreshServer();
  renderRecords();
}

function dailyStreak() {
  const local = loadLocal();
  const days = { ...(local.dailyDays || {}) };
  const serverDaily = state.server && state.server.dailyRuns;
  if (Array.isArray(serverDaily)) {
    for (const h of serverDaily) if (h && h.completed && h.dateStr) days[h.dateStr] = true;
  }
  let streak = 0;
  const d = new Date(utcDateKey() + "T00:00:00Z");
  if (!days[d.toISOString().slice(0, 10)]) d.setUTCDate(d.getUTCDate() - 1);
  while (days[d.toISOString().slice(0, 10)]) {
    streak++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return streak;
}

function showEnd() {
  const run = state.run;
  $("overlay").hidden = false;
  const won = run.phase === "won";
  $("overlay-kicker").textContent = run.mode === "daily" ? "UTC DAILY RUN · " + run.date : run.mode === "endless" ? "ENDLESS DESCENT" : "CRYPT CAMPAIGN";
  $("overlay-title").textContent = won ? "The crypt is yours" : "You fell on floor " + run.floor;
  const body = $("overlay-body");
  body.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = "Floors cleared " + run.floorsCleared + " · HP " + run.player.hp + "/" + run.player.maxHp + " · Score " + scoreRun(run) + " · Stars " + "★".repeat(starsFor(run)) + "☆".repeat(3 - starsFor(run));
  const pre = document.createElement("pre");
  pre.className = "share-card";
  pre.textContent = buildShareCard(run);
  body.appendChild(p);
  body.appendChild(pre);
  const actions = $("overlay-actions");
  actions.innerHTML = "";
  const again = document.createElement("button");
  again.type = "button";
  again.className = "btn primary";
  again.textContent = run.mode === "endless" ? "DESCEND AGAIN" : "RUN AGAIN";
  again.addEventListener("click", () => {
    if (run.mode === "endless") state.endlessSeed = "descent-" + Math.floor(Math.random() * 1e6);
    newRun();
  });
  const share = document.createElement("button");
  share.type = "button";
  share.className = "btn shareBtn";
  share.style.width = "auto";
  share.textContent = "COPY SHARE CARD";
  share.addEventListener("click", copyShare);
  actions.appendChild(again);
  actions.appendChild(share);
}

async function copyShare() {
  const text = buildShareCard(state.run);
  try { await navigator.clipboard.writeText(text); flash("share card copied"); } catch { flash("copy unavailable"); }
}

function renderEnemies() {
  const run = state.run;
  const box = $("enemies");
  box.innerHTML = "";
  run.enemies.forEach((e, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "enemy" + (i === run.target && e.alive ? " targeted" : "") + (e.alive ? "" : " dead");
    const intent = e.alive ? incomingFor(run, e) : "SLAIN";
    const calm = e.intent && (e.intent.k === "defend" || e.intent.k === "summon");
    const hex = e.intent && e.intent.k === "hex";
    b.innerHTML = (i === run.target && e.alive ? '<span class="target-tag">TARGET</span>' : "") +
      '<span class="intent' + (calm ? " calm" : "") + (hex ? " hex" : "") + '"></span>' +
      (ART[e.art] || ART.rat) +
      '<div class="ename"></div><div class="ehp mono"></div><div class="ebar"><div></div></div>';
    b.querySelector(".intent").textContent = intent;
    b.querySelector(".ename").textContent = e.name;
    b.querySelector(".ehp").textContent = e.hp + " / " + e.maxHp + (e.block ? " · BLK " + e.block : "") + (e.charged ? " · CHARGED" : "");
    b.querySelector(".ebar div").style.width = Math.max(0, (100 * e.hp) / e.maxHp) + "%";
    b.setAttribute("aria-label", e.name + ", " + intent);
    b.addEventListener("click", () => onEnemy(i));
    box.appendChild(b);
  });
}

function renderSockets() {
  const run = state.run;
  const box = $("sockets");
  box.innerHTML = "";
  const locked = lockedSockets(run);
  for (const s of SOCKETS) {
    const b = document.createElement("button");
    b.type = "button";
    const filled = s !== "reroll" && run.slots[s] != null;
    b.className = "socket" + (filled ? " filled" : "") + (locked.has(s) ? " hexed" : "") + (state.selected != null && !filled && !locked.has(s) ? " eligible" : "");
    if (filled) {
      b.appendChild(dieEl(run.slots[s], { button: false }));
    }
    const name = document.createElement("span");
    name.className = "sname";
    name.textContent = locked.has(s) ? "HEXED" : SOCKET_LABEL[s];
    b.appendChild(name);
    const val = document.createElement("span");
    val.className = "sval";
    if (s === "reroll") val.textContent = run.rerollsLeft + " left";
    else if (s === "crit") val.textContent = critThreshold(run) + "+ doubles";
    else val.textContent = filled ? "tap to lift" : "empty";
    b.appendChild(val);
    b.setAttribute("aria-label", SOCKET_LABEL[s] + " socket" + (filled ? ", die " + run.slots[s] : ""));
    b.addEventListener("click", () => onSocket(s));
    box.appendChild(b);
  }
}

function renderTray() {
  const run = state.run;
  const tray = $("tray");
  tray.innerHTML = "";
  const hintDice = new Set((state.hint || []).map((a) => a.d));
  run.dice.forEach((d, i) => {
    const el = dieEl(d.v, { cls: (d.used ? "used" : "") + (state.selected === i ? " selected" : "") + (hintDice.has(i) && !d.used ? " hint" : "") });
    el.disabled = d.used;
    el.addEventListener("click", () => onDie(i));
    tray.appendChild(el);
  });
}

function renderForecast() {
  const run = state.run;
  const p = previewTurn(run);
  const tgt = run.enemies[run.target];
  $("forecast").innerHTML =
    "STRIKE <b>" + p.strike + "</b>" + (p.crit ? " CRIT" : "") + (tgt && tgt.alive ? " → " + tgt.name : "") +
    " · BLOCK <b>" + p.block + "</b> · HEAL <b>" + p.heal + "</b> · INCOMING <b class=\"bad\">" + p.incoming + "</b>" +
    " · UNBLOCKED <b class=\"" + (p.unblocked > 0 ? "bad" : "good") + "\">" + p.unblocked + "</b>";
  if (state.hint && state.hint.length) {
    const txt = state.hint.map((a) => (run.dice[a.d] ? run.dice[a.d].v : "?") + " → " + a.s.toUpperCase()).join(" · ");
    $("forecast").innerHTML += "<br>HINT: " + txt;
  } else if (state.hint) {
    $("forecast").innerHTML += "<br>HINT: hold — end the turn";
  }
}

function renderFloors() {
  const run = state.run;
  const ol = $("floor-track");
  ol.innerHTML = "";
  const total = run.mode === "endless" ? Math.max(6, run.floor + 1) : 6;
  for (let f = 1; f <= total; f++) {
    const li = document.createElement("li");
    const cleared = f <= run.floorsCleared;
    li.className = (cleared ? "done" : "") + (f === run.floor && !cleared ? " current" : "") + (f === 6 ? " boss" : "");
    const c = CAMPAIGN[f - 1];
    li.innerHTML = '<span class="n">' + f + '</span><span class="nm"></span>';
    li.querySelector(".nm").textContent = c ? c.name : "Descent " + f;
    li.title = c ? c.name : "Descent " + f;
    ol.appendChild(li);
  }
  $("run-label").textContent = run.mode === "daily" ? "UTC DAILY · " + run.date : run.mode === "endless" ? "ENDLESS DESCENT" : "CRYPT CAMPAIGN";
  $("run-note").textContent = run.mode === "daily"
    ? "Everyone plays the same bones today. Clear all 6 floors to extend your streak."
    : run.mode === "endless"
      ? "Past the Lich the descent keeps scaling. How deep can you go?"
      : "Six floors down to the Ossuary Lich. Draft a relic after each floor.";
}

function renderRelics() {
  const run = state.run;
  const ul = $("relic-list");
  ul.innerHTML = "";
  if (!run.relics.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No relics yet — clear a floor to draft one.";
    ul.appendChild(li);
  }
  for (const r of run.relics) {
    const li = document.createElement("li");
    li.innerHTML = "<b></b><span></span>";
    li.querySelector("b").textContent = RELICS[r].name;
    li.querySelector("span").textContent = RELICS[r].text;
    ul.appendChild(li);
  }
}

function renderRecords() {
  const local = loadLocal();
  const lines = [];
  if (local.campaignBest) lines.push("Campaign best " + local.campaignBest);
  if (local.endlessBest) lines.push("Deepest descent " + local.endlessBest + " floors");
  const lv = state.server && state.server.levels;
  if (Array.isArray(lv)) {
    const c = lv.find((l) => l.levelId === "crypt-campaign");
    if (c) lines.push("Server campaign best " + c.bestScore + " · " + "★".repeat(c.stars));
  }
  $("record-text").textContent = lines.length ? lines.join(" · ") : "No finished runs yet.";
  const led = $("ledger");
  led.innerHTML = "";
  const board = (state.server && state.server.leaderboard) || [];
  for (const e of board.slice(0, 5)) {
    const li = document.createElement("li");
    li.textContent = (e.playerName || e.name || "DELVER") + " — " + e.score;
    led.appendChild(li);
  }
  $("streak-pill").textContent = "STREAK " + dailyStreak();
}

function render() {
  const run = state.run;
  $("floor-label").textContent = "FLOOR " + run.floor + (run.mode === "endless" ? "" : " / 6");
  $("floor-name").textContent = run.floorName || "";
  $("turn-chip").textContent = "TURN " + run.turn;
  $("hp-text").textContent = run.player.hp + " / " + run.player.maxHp;
  $("block-text").textContent = "BLOCK " + run.player.block;
  $("hp-fill").style.width = Math.max(0, (100 * run.player.hp) / run.player.maxHp) + "%";
  renderEnemies();
  renderSockets();
  renderTray();
  renderForecast();
  renderFloors();
  renderRelics();
  renderRecords();
  const log = $("log");
  log.innerHTML = "";
  for (const l of run.log) {
    const li = document.createElement("li");
    li.className = l.kind || "";
    li.textContent = l.msg;
    log.appendChild(li);
  }
  $("btn-end").disabled = run.phase !== "player";
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === run.mode));
  if (run.phase === "relic" && $("overlay").hidden) showRelicDraft();
}

async function refreshServer() {
  try {
    const r = await fetch("/api/state");
    if (!r.ok) return;
    const j = await r.json();
    state.server = j;
    if (Number.isInteger(j.revision)) state.revision = j.revision;
  } catch {}
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => newRun(b.dataset.mode)));
$("btn-end").addEventListener("click", endTurn);
$("btn-hint").addEventListener("click", showHint);
$("btn-new").addEventListener("click", () => {
  if (state.run.mode === "endless") state.endlessSeed = "descent-" + Math.floor(Math.random() * 1e6);
  newRun();
});
$("btn-share").addEventListener("click", copyShare);
$("btn-mute").addEventListener("click", () => {
  const muted = !audio.isMuted?.();
  if (audio.setMuted) audio.setMuted(muted);
  else if (audio.toggleMute) audio.toggleMute();
  $("btn-mute").textContent = (audio.isMuted && audio.isMuted()) ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(!!(audio.isMuted && audio.isMuted())));
});

window.addEventListener("keydown", (ev) => {
  if (ev.key >= "1" && ev.key <= "5") {
    const i = Number(ev.key) - 1;
    if (state.run.dice[i]) onDie(i);
  } else if (ev.key === "Enter") endTurn();
});

window.__DICETACTICS__ = {
  state,
  newRun,
  act,
  render,
  endTurn,
  showHint,
  playBotTurn() {
    const run = state.run;
    if (run.phase === "relic") {
      act({ t: "relic", i: botRelicChoice(run) });
    } else if (run.phase === "player") {
      for (const a of botTurnActions(run)) act(a);
    }
    hideOverlay();
    render();
    if (run.phase === "relic") showRelicDraft();
  },
  snapshot() {
    const run = state.run;
    return { mode: run.mode, floor: run.floor, phase: run.phase, hp: run.player.hp, dice: run.dice.map((d) => d.v), slots: { ...run.slots }, actions: state.actions.length };
  }
};

window.__FORGE_SMOKE__ = () => {
  const run = createRun("campaign");
  const before = run.dice.map((d) => d.v).join("");
  const free = run.dice.findIndex((d) => !d.used);
  const r1 = applyAction(run, { t: "place", d: free, s: "strike" });
  const placed = run.slots.strike;
  applyAction(run, { t: "end" });
  return { ok: r1.ok && placed != null && run.turn >= 1, dice: before, phase: run.phase, floor: run.floor };
};

newRun("campaign");
refreshServer().then(() => render());
