// CipherDuel client. Local, bot and daily modes run fully in-browser (static itch.io safe);
// online room-code matches talk to the Node+SQLite server with per-room revision CAS.
import {
  CODE_LEN, GLYPHS, MAX_GUESSES,
  dailyCode, feedbackPegs, isValidCode, jamPegs, judgeRace, mulberry32, hashString,
  randomCode, scoreGuess, shareCard, utcDateKey
} from "./shared/cipher.mjs";
import { createBot } from "./shared/cipher.mjs";

const $ = (id) => document.getElementById(id);
const GLYPH_SVG = [
  // BOLT
  '<svg viewBox="0 0 24 24"><path d="M13.5 1.5 4 13.2h6.1L8.8 22.5 20 9.8h-6.6z" fill="#1d1c19"/></svg>',
  // STAR
  '<svg viewBox="0 0 24 24"><path d="M12 1.8l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.6l-6.3 3.6 1.5-7.1L1.8 9.2 9 8.4z" fill="#1d1c19"/></svg>',
  // HEX
  '<svg viewBox="0 0 24 24"><path d="M12 1.6 21.2 6.8v10.4L12 22.4 2.8 17.2V6.8z" fill="none" stroke="#1d1c19" stroke-width="3"/><circle cx="12" cy="12" r="2.6" fill="#1d1c19"/></svg>',
  // WAVE
  '<svg viewBox="0 0 24 24"><path d="M1.5 14c2.6-7 5.2-7 7.8 0s5.2 7 7.8 0 4.4-6 5.4-3" fill="none" stroke="#1d1c19" stroke-width="3" stroke-linecap="round"/></svg>',
  // CROSS
  '<svg viewBox="0 0 24 24"><path d="M9 1.8h6V9h7.2v6H15v7.2H9V15H1.8V9H9z" fill="#1d1c19"/></svg>',
  // RING
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4" fill="none" stroke="#1d1c19" stroke-width="3.2"/><circle cx="12" cy="12" r="2.2" fill="#1d1c19"/></svg>'
];

function glyphEl(g, cls = "") {
  const el = document.createElement("span");
  el.className = "glyph " + cls + (g == null ? " empty" : "");
  if (g != null) { el.innerHTML = GLYPH_SVG[g]; el.title = GLYPHS[g].name; el.dataset.glyph = String(g); }
  return el;
}
function ledEl(kind) {
  const el = document.createElement("i");
  el.className = "led " + (kind || "empty");
  return el;
}
function ledsEl(pegs, layout) {
  const box = document.createElement("span");
  box.className = "row-leds";
  if (layout === "line") box.style.gridTemplateColumns = "repeat(4, 10px)";
  for (let i = 0; i < CODE_LEN; i++) box.appendChild(ledEl(pegs ? pegs[i] : null));
  return box;
}

// ---------------- audio: procedural teletype ----------------
const audio = {
  ctx: null,
  muted: localStorage.getItem("cipherduel_muted") === "1",
  unlock() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; } }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  },
  env(node, t, a, d, peak) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  },
  noise(dur) {
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    return src;
  },
  clack() { // heavy teletype key strike: noise burst + low thud
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.noise(0.06);
    const bp = this.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 0.9;
    const g = this.ctx.createGain(); this.env(g, t, 0.002, 0.05, 0.55);
    src.connect(bp).connect(g).connect(this.ctx.destination); src.start(t);
    const o = this.ctx.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
    const og = this.ctx.createGain(); this.env(og, t, 0.003, 0.09, 0.5);
    o.connect(og).connect(this.ctx.destination); o.start(t); o.stop(t + 0.12);
  },
  ping(kind = "exact", delay = 0) { // LED relay ping
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(); o.type = "sine";
    o.frequency.value = kind === "exact" ? 1760 : kind === "near" ? 1174 : 520;
    const g = this.ctx.createGain(); this.env(g, t, 0.004, kind === "miss" ? 0.05 : 0.18, kind === "miss" ? 0.08 : 0.22);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + 0.25);
    const c = this.ctx.createOscillator(); c.type = "square"; c.frequency.value = 90;
    const cg = this.ctx.createGain(); this.env(cg, t, 0.001, 0.02, 0.12);
    c.connect(cg).connect(this.ctx.destination); c.start(t); c.stop(t + 0.04);
  },
  staticBurst() { // jammer
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.noise(0.45);
    const hp = this.ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2400;
    const g = this.ctx.createGain(); this.env(g, t, 0.01, 0.42, 0.3);
    src.connect(hp).connect(g).connect(this.ctx.destination); src.start(t);
  },
  fanfare(win = true) { // code-cracked fanfare
    if (this.muted || !this.ctx) return;
    const notes = win ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [392, 349.23, 311.13, 261.63];
    notes.forEach((f, i) => {
      const t = this.ctx.currentTime + i * 0.11;
      const o = this.ctx.createOscillator(); o.type = "square"; o.frequency.value = f;
      const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600;
      const g = this.ctx.createGain(); this.env(g, t, 0.01, i === notes.length - 1 ? 0.6 : 0.16, 0.16);
      o.connect(lp).connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + 0.8);
    });
  },
  toggle() { this.muted = !this.muted; localStorage.setItem("cipherduel_muted", this.muted ? "1" : "0"); return this.muted; }
};

// ---------------- persistence ----------------
const store = {
  revision: 0,
  read(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch { return fallback; } },
  write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
};
async function api(pathname, { method = "GET", body } = {}) {
  const res = await fetch(pathname, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, ok: res.ok, json };
}
async function refreshRevision() {
  try { const r = await api("/api/state"); if (r.ok && r.json && Number.isInteger(r.json.revision)) { store.revision = r.json.revision; $("rev-label").textContent = "REV " + store.revision; } } catch {}
}
async function saveResult(pathname, payload) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await api(pathname, { method: "POST", body: { ...payload, expectedRevision: store.revision } });
      if (r.status === 409 && r.json && Number.isInteger(r.json.currentRevision)) { store.revision = r.json.currentRevision; continue; }
      if (r.ok && r.json && Number.isInteger(r.json.revision)) { store.revision = r.json.revision; $("rev-label").textContent = "REV " + store.revision; }
      return r;
    } catch { return null; }
  }
  return null;
}

function dailyRecords() { return store.read("cipherduel_daily", {}); }
function computeStreak() {
  const rec = dailyRecords();
  let streak = 0;
  const d = new Date(utcDateKey() + "T00:00:00Z");
  if (!(rec[utcDateKey()] && rec[utcDateKey()].solved)) d.setUTCDate(d.getUTCDate() - 1);
  for (;;) {
    const k = d.toISOString().slice(0, 10);
    if (rec[k] && rec[k].solved) { streak++; d.setUTCDate(d.getUTCDate() - 1); } else break;
  }
  return streak;
}
function renderRecords() {
  const rec = dailyRecords();
  const today = rec[utcDateKey()];
  const bot = store.read("cipherduel_bot", { wins: 0, played: 0 });
  $("records").textContent = "STREAK " + computeStreak() + " · TODAY " + (today ? (today.solved ? today.guesses + "/10" : "FAILED") : "—") + " · BOT WINS " + bot.wins + "/" + bot.played;
  $("daily-tag").textContent = "UTC " + utcDateKey() + (today ? " · DONE" : "");
}

// ---------------- state ----------------
const S = {
  mode: null,          // bot | daily | local | online
  localKind: "duel",   // duel | race
  phase: "menu",
  players: [],         // local sides
  active: 0,
  composer: [],
  cursor: 0,
  armJam: false,
  secretDraft: [],
  secretCursor: 0,
  target: null,        // daily / race code (local)
  bot: null,
  botSide: null,
  daily: utcDateKey(),
  online: null,        // { code, token, seat, room, poll }
  log: [],
  startedAt: 0,
  setupFor: null
};

function setModeLabel(text, wait = false) {
  $("mode-label").textContent = text;
  $("link-lamp").classList.toggle("wait", wait);
}
function show(screen) {
  for (const id of ["screen-menu", "screen-setup", "screen-play"]) $(id).hidden = id !== screen;
}
function logLine(text) {
  S.log.push(text);
  S.log = S.log.slice(-6);
  const t = $("teletype");
  t.innerHTML = "";
  for (const l of S.log) { const d = document.createElement("div"); d.textContent = l; t.appendChild(d); }
}
function codeText(code) { return code.map((g) => GLYPHS[g].short).join(" "); }

// ---------------- menu ----------------
function goMenu() {
  stopPolling();
  S.mode = null; S.phase = "menu";
  $("result").hidden = true; $("curtain").hidden = true;
  show("screen-menu");
  setModeLabel("STANDBY");
  renderRecords();
}

// ---------------- setup screens ----------------
function setupShell(eyebrow, title, text) {
  const el = $("screen-setup");
  el.innerHTML = "";
  const card = document.createElement("div");
  card.className = "setup-card";
  card.innerHTML = '<p class="eyebrow">' + eyebrow + '</p><h3>' + title + '</h3><p>' + text + '</p>';
  el.appendChild(card);
  show("screen-setup");
  return card;
}

function secretPicker(card, onSeal, { randomLabel = "RANDOM CODE" } = {}) {
  S.secretDraft = [];
  S.secretCursor = 0;
  const slots = document.createElement("div");
  slots.className = "setup-slots";
  const rack = document.createElement("div");
  rack.className = "setup-rack";
  const actions = document.createElement("div");
  actions.className = "setup-actions";
  const seal = document.createElement("button"); seal.className = "key transmit"; seal.textContent = "SEAL CODE ▸"; seal.id = "btn-seal";
  const rnd = document.createElement("button"); rnd.className = "key"; rnd.textContent = randomLabel; rnd.id = "btn-random-secret";
  const back = document.createElement("button"); back.className = "key"; back.textContent = "MODES";
  back.onclick = goMenu;
  actions.append(rnd, seal, back);
  card.append(slots, rack, actions);
  const draw = () => {
    slots.innerHTML = "";
    for (let i = 0; i < CODE_LEN; i++) {
      const g = glyphEl(S.secretDraft[i] ?? null, i === S.secretCursor ? "cursor" : "");
      g.onclick = () => { S.secretCursor = i; draw(); };
      slots.appendChild(g);
    }
    seal.disabled = S.secretDraft.filter((x) => x != null).length !== CODE_LEN;
  };
  GLYPHS.forEach((gl, i) => {
    const b = document.createElement("button");
    b.className = "glyph-key";
    b.dataset.glyph = String(i);
    b.innerHTML = GLYPH_SVG[i] + "<small>" + gl.name + "</small><kbd>" + (i + 1) + "</kbd>";
    b.onclick = () => { audio.unlock(); audio.clack(); putSecret(i); };
    rack.appendChild(b);
  });
  function putSecret(i) {
    S.secretDraft[S.secretCursor] = i;
    S.secretCursor = Math.min(CODE_LEN - 1, S.secretCursor + 1);
    const filled = S.secretDraft.filter((x) => x != null).length;
    if (filled < CODE_LEN) { const idx = S.secretDraft.findIndex((x, k) => k < CODE_LEN && x == null); if (idx >= 0) S.secretCursor = idx; }
    draw();
  }
  rnd.onclick = () => { audio.clack(); S.secretDraft = randomCode(Math.random); S.secretCursor = CODE_LEN - 1; draw(); };
  seal.onclick = () => { if (S.secretDraft.filter((x) => x != null).length !== CODE_LEN) return; audio.clack(); onSeal(S.secretDraft.slice()); };
  S.putSecret = putSecret;
  S.sealSecret = () => seal.onclick();
  draw();
}

function startBot() {
  S.mode = "bot";
  setModeLabel("VS. DEDUCTION BOT");
  const card = setupShell("SOLO RACE", "SEAL YOUR SECRET CODE", "The Deduction Bot will try to crack this 4-glyph code while you crack its code. Duplicates allowed.");
  secretPicker(card, (secret) => {
    const seed = String(Date.now()) + Math.random();
    const botSecret = randomCode(mulberry32(hashString("botsecret" + seed)));
    S.players = [
      { name: "YOU", target: botSecret, rows: [], solvedAt: null, done: false, jammerUsed: false, jammedNext: false, secret },
      { name: "BOT", target: secret, rows: [], solvedAt: null, done: false, jammerUsed: false, jammedNext: false }
    ];
    S.bot = createBot(seed);
    S.active = 0;
    beginPlay("VS. DEDUCTION BOT");
    logLine("BOT ONLINE. 1296 CANDIDATE CODES.");
  });
}

function startDaily() {
  S.mode = "daily";
  S.daily = utcDateKey();
  S.target = dailyCode(S.daily);
  S.players = [{ name: "YOU", target: S.target, rows: [], solvedAt: null, done: false, jammerUsed: true, jammedNext: false }];
  S.active = 0;
  setModeLabel("DAILY CIPHER " + S.daily);
  beginPlay("DAILY CIPHER");
  logLine("DAILY CIPHER " + S.daily + " LOADED.");
}

function startLocal() {
  S.mode = "local";
  setModeLabel("2P PASS-AND-PLAY");
  const card = setupShell("LOCAL · SAME SCREEN", "2P PASS-AND-PLAY", "Choose the duel format. In a secret duel each agent seals a code for the rival to crack. In a shared-seed race both agents crack the same code in turn.");
  const row = document.createElement("div");
  row.className = "choice-row";
  const duel = document.createElement("button"); duel.className = "key transmit"; duel.textContent = "SECRET DUEL"; duel.id = "btn-local-duel";
  const race = document.createElement("button"); race.className = "key"; race.textContent = "SHARED-SEED RACE"; race.id = "btn-local-race";
  const back = document.createElement("button"); back.className = "key"; back.textContent = "MODES"; back.onclick = goMenu;
  row.append(duel, race, back);
  card.appendChild(row);
  duel.onclick = () => { S.localKind = "duel"; localSeal(0); };
  race.onclick = () => {
    S.localKind = "race";
    const seed = "LOCAL-" + Math.random().toString(36).slice(2, 7).toUpperCase();
    S.target = seededLocal(seed);
    S.players = [0, 1].map((i) => ({ name: "AGENT " + (i ? "B" : "A"), target: S.target, rows: [], solvedAt: null, done: false, jammerUsed: true, jammedNext: false }));
    curtain("PASS TO AGENT A", "Shared seed " + seed + ". Each agent plays the same code on their own turns. Fewest probes wins.", () => { S.active = 0; beginPlay("SHARED-SEED RACE"); });
  };
}
function seededLocal(seed) { return randomCode(mulberry32(hashString("cipherduel::seed::" + seed))); }

function localSeal(idx) {
  const name = idx ? "AGENT B" : "AGENT A";
  curtain("PASS TO " + name, name + " seals a secret 4-glyph code. The other agent must look away.", () => {
    const card = setupShell("SECRET DUEL · " + name, name + ": SEAL YOUR CODE", "Your rival will try to crack this code. You will crack theirs.");
    secretPicker(card, (secret) => {
      S.players[idx] = { name, secret, rows: [], solvedAt: null, done: false, jammerUsed: false, jammedNext: false };
      if (idx === 0) localSeal(1);
      else {
        S.players[0].target = S.players[1].secret;
        S.players[1].target = S.players[0].secret;
        curtain("PASS TO AGENT A", "Both codes are sealed. Agent A transmits the first probe.", () => { S.active = 0; beginPlay("SECRET DUEL"); });
      }
    });
  }, idx === 0);
}

function curtain(title, text, next, immediate = false) {
  if (immediate) { next(); return; }
  $("curtain-title").textContent = title;
  $("curtain-text").textContent = text;
  $("curtain").hidden = false;
  $("curtain-go").onclick = () => { audio.clack(); $("curtain").hidden = true; next(); };
}

// ---------------- online ----------------
function startOnline() {
  S.mode = "online";
  setModeLabel("ONLINE ROOM", true);
  const card = setupShell("2 DEVICES · LIVE", "ONLINE ROOM CODE", "Create a room and share the 4-letter code, or join a rival's room. Secrets stay on the server until the match closes.");
  const row = document.createElement("div");
  row.className = "choice-row";
  const duel = document.createElement("button"); duel.className = "key transmit"; duel.textContent = "CREATE SECRET DUEL"; duel.id = "btn-create-duel";
  const race = document.createElement("button"); race.className = "key"; race.textContent = "CREATE SHARED RACE"; race.id = "btn-create-race";
  row.append(duel, race);
  const joinWrap = document.createElement("div");
  joinWrap.className = "code-input";
  joinWrap.innerHTML = '<input id="join-code" maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code">';
  const join = document.createElement("button"); join.className = "key"; join.textContent = "JOIN ROOM"; join.id = "btn-join";
  joinWrap.appendChild(join);
  const note = document.createElement("p"); note.className = "note"; note.id = "online-note"; note.textContent = "ROOM CODES USE LETTERS A–Z.";
  const back = document.createElement("button"); back.className = "key"; back.textContent = "MODES"; back.onclick = goMenu;
  const backRow = document.createElement("div"); backRow.className = "setup-actions"; backRow.appendChild(back);
  card.append(row, joinWrap, note, backRow);
  duel.onclick = () => createRoom("duel");
  race.onclick = () => createRoom("race");
  join.onclick = () => joinRoom($("join-code").value);
}

function onlineNote(text, err = false) {
  const n = $("online-note") || $("lobby-note");
  if (n) { n.textContent = text; n.classList.toggle("err", err); }
}

async function createRoom(kind) {
  try {
    const r = await api("/api/rooms/create", { method: "POST", body: { kind } });
    if (r.status !== 201 || !r.json || !r.json.code || !r.json.room) throw new Error("offline");
    S.online = { code: r.json.code, token: r.json.token, seat: 0, room: r.json.room };
    showLobby();
    startPolling();
  } catch {
    onlineNote("ONLINE ROOMS NEED THE CIPHERDUEL SERVER. TRY PASS-AND-PLAY OR THE BOT.", true);
  }
}

async function joinRoom(code) {
  code = String(code || "").trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return onlineNote("ENTER A 4-LETTER ROOM CODE.", true);
  try {
    const info = await api("/api/rooms/" + code);
    if (info.status !== 200 || !info.json || !Number.isInteger(info.json.revision)) throw new Error("offline");
    const r = await api("/api/rooms/join", { method: "POST", body: { code, expectedRevision: info.json.revision } });
    if (r.status !== 200 || !r.json || !r.json.token) return onlineNote((r.json && r.json.message) || "COULD NOT JOIN ROOM.", true);
    S.online = { code, token: r.json.token, seat: r.json.seat, room: r.json.room };
    onOnlineRoom(r.json.room, true);
    startPolling();
  } catch {
    onlineNote("ONLINE ROOMS NEED THE CIPHERDUEL SERVER. TRY PASS-AND-PLAY OR THE BOT.", true);
  }
}

function showLobby() {
  const room = S.online.room;
  const card = setupShell("ROOM " + room.code + " · " + (room.kind === "race" ? "SHARED RACE" : "SECRET DUEL"), "WAITING FOR RIVAL", "Share this room code with the other agent.");
  const rc = document.createElement("div");
  rc.className = "room-code";
  rc.id = "room-code";
  for (const ch of room.code) { const s = document.createElement("span"); s.textContent = ch; rc.appendChild(s); }
  const note = document.createElement("p"); note.className = "note"; note.id = "lobby-note"; note.textContent = "LISTENING FOR SECOND CONSOLE…";
  const back = document.createElement("button"); back.className = "key"; back.textContent = "LEAVE ROOM"; back.onclick = goMenu;
  const row = document.createElement("div"); row.className = "setup-actions"; row.appendChild(back);
  card.append(rc, note, row);
}

function onlineSeal() {
  const card = setupShell("ROOM " + S.online.code + " · SECRET DUEL", "SEAL YOUR SECRET CODE", "The server keeps your code hidden from the rival. Your rival seals a code for you to crack.");
  secretPicker(card, async (secret) => {
    await onlineMutate("secret", { secret });
  });
  const note = document.createElement("p"); note.className = "note"; note.id = "lobby-note";
  card.appendChild(note);
}

async function onlineMutate(action, extra = {}, retried = false) {
  const o = S.online;
  if (!o) return null;
  const r = await api("/api/rooms/" + o.code + "/" + action, { method: "POST", body: { token: o.token, expectedRevision: o.room.revision, ...extra } });
  if (r.status === 409 && r.json && Number.isInteger(r.json.currentRevision) && !retried && /revision/i.test(r.json.message || "")) {
    await pollOnline();
    if (action === "probe") return r; // don't silently replay a probe
    return onlineMutate(action, extra, true);
  }
  if (r.ok && r.json && r.json.room) onOnlineRoom(r.json.room);
  else if (r.json && r.json.message) logLine("SERVER: " + r.json.message.toUpperCase());
  return r;
}

async function pollOnline() {
  const o = S.online;
  if (!o) return;
  try {
    const r = await api("/api/rooms/" + o.code + "?token=" + encodeURIComponent(o.token));
    if (r.ok && r.json && r.json.room && (!o.room || r.json.room.revision !== o.room.revision)) onOnlineRoom(r.json.room);
  } catch {}
}
function startPolling() { stopPolling(); S.online.poll = setInterval(pollOnline, 1200); }
function stopPolling() { if (S.online && S.online.poll) clearInterval(S.online.poll); if (S.online) S.online.poll = null; }

function onOnlineRoom(room, initial = false) {
  const o = S.online;
  o.room = room;
  if (room.status === "lobby") { if (initial || $("screen-setup").hidden) showLobby(); return; }
  if (room.status === "setup") {
    if (!room.you.secretSet) { if (S.phase !== "online-seal") { S.phase = "online-seal"; onlineSeal(); } return; }
    if (S.phase !== "online-wait") {
      S.phase = "online-wait";
      const card = setupShell("ROOM " + room.code, "CODE SEALED", "Waiting for the rival to seal their code.");
      const note = document.createElement("p"); note.className = "note"; note.id = "lobby-note"; note.textContent = "STAND BY…";
      card.appendChild(note);
    }
    return;
  }
  if ($("screen-play").hidden || S.phase !== "online-play") {
    S.phase = "online-play";
    beginPlay(room.kind === "race" ? "ONLINE SHARED RACE" : "ONLINE SECRET DUEL");
    logLine("ROOM " + room.code + " LINKED. RACE LIVE.");
  }
  renderPlay();
  if (room.status === "finished" && $("result").hidden) finishOnline(room);
}

function finishOnline(room) {
  stopPolling();
  const seat = o_seat();
  const won = room.winner === seat;
  const draw = room.winner === "draw";
  audio.fanfare(won || draw);
  const you = room.you;
  saveResult("/api/result", { mode: "online", guesses: you.rows.length, solved: you.solvedAt != null, won });
  showResult({
    stamp: "ROOM " + room.code + " CLOSED",
    title: draw ? "DEAD HEAT" : won ? "YOU WIN THE RACE" : "RIVAL CRACKED FIRST",
    text: (room.reason || "") + ". Your probes: " + you.rows.length + ". Rival probes: " + (room.rival ? room.rival.probes : 0) + ".",
    reveals: [
      { label: "CODE YOU CRACKED", code: room.revealedTarget },
      room.kind === "duel" ? { label: "YOUR SEALED CODE", code: you.ownSecret } : null
    ].filter(Boolean),
    rows: you.rows,
    share: shareCard({ title: "CIPHERDUEL ROOM " + room.code, rows: you.rows, solved: you.solvedAt != null })
  });
}
function o_seat() { return S.online ? S.online.seat : 0; }

// ---------------- play ----------------
function beginPlay(label) {
  S.composer = [];
  S.cursor = 0;
  S.armJam = false;
  S.log = [];
  S.startedAt = Date.now();
  if (S.mode !== "online") S.phase = "play";
  show("screen-play");
  setModeLabel(label);
  renderRack();
  renderPlay();
}

function currentSide() {
  if (S.mode === "online") return null;
  return S.players[S.active];
}

function renderRack() {
  const rack = $("glyph-rack");
  rack.innerHTML = "";
  GLYPHS.forEach((gl, i) => {
    const b = document.createElement("button");
    b.className = "glyph-key";
    b.dataset.glyph = String(i);
    b.setAttribute("aria-label", "Glyph " + gl.name);
    b.innerHTML = GLYPH_SVG[i] + "<small>" + gl.name + "</small><kbd>" + (i + 1) + "</kbd>";
    b.onclick = () => { audio.unlock(); audio.clack(); putGlyph(i); };
    rack.appendChild(b);
  });
}

function putGlyph(g) {
  if ($("screen-play").hidden || !$("result").hidden || !$("curtain").hidden) return;
  S.composer[S.cursor] = g;
  let next = S.cursor + 1;
  if (next >= CODE_LEN) {
    const empty = [0, 1, 2, 3].find((i) => S.composer[i] == null);
    next = empty == null ? CODE_LEN - 1 : empty;
  }
  S.cursor = next;
  renderPlay();
}

function composerFull() { return [0, 1, 2, 3].every((i) => S.composer[i] != null); }

function viewModel() {
  // Normalizes local/bot/daily/online into one render model.
  if (S.mode === "online") {
    const room = S.online.room;
    const rival = room.rival;
    return {
      name: "YOU",
      rows: room.you.rows,
      done: room.you.done || room.status === "finished",
      jammerUsed: room.you.jammerUsed,
      jammedNext: room.you.jammedNext,
      jammerAllowed: room.kind === "duel" || room.kind === "race",
      targetLabel: room.kind === "race" ? "TARGET: SHARED CIPHER" : "TARGET: RIVAL CODE",
      ownSecret: room.you.ownSecret,
      rivalName: rival ? rival.name : "RIVAL",
      rivalRows: rival ? rival.rows : [],
      rivalProbes: rival ? rival.probes : 0,
      rivalSolved: rival ? rival.solvedAt : null,
      rivalJammed: room.you.jammedNext,
      finished: room.status === "finished"
    };
  }
  const side = S.players[S.active];
  const rival = S.players.length > 1 ? S.players[1 - S.active] : null;
  return {
    name: side.name,
    rows: side.rows,
    done: side.done,
    jammerUsed: side.jammerUsed,
    jammedNext: side.jammedNext,
    jammerAllowed: S.mode !== "daily" && !(S.mode === "local" && S.localKind === "race"),
    targetLabel: S.mode === "daily" ? "TARGET: DAILY CIPHER" : S.mode === "local" && S.localKind === "race" ? "TARGET: SHARED SEED" : "TARGET: RIVAL CODE",
    ownSecret: side.secret || null,
    rivalName: rival ? rival.name : null,
    rivalRows: rival ? rival.rows : [],
    rivalProbes: rival ? rival.rows.length : 0,
    rivalSolved: rival ? rival.solvedAt : null,
    finished: false
  };
}

function renderPlay() {
  if ($("screen-play").hidden) return;
  const v = viewModel();
  $("left-title").textContent = window.innerWidth <= 980 ? v.name + " · LOG" : v.name + " · INTERCEPT LOG";
  $("left-sub").textContent = v.targetLabel;
  $("turn-label").textContent = "PROBE " + Math.min(MAX_GUESSES, v.rows.length + 1) + " / " + MAX_GUESSES;

  const ts = $("target-strip");
  ts.innerHTML = "";
  if (v.ownSecret) {
    const lab = document.createElement("span"); lab.textContent = "YOUR SEALED CODE"; ts.appendChild(lab);
    v.ownSecret.forEach((g) => ts.appendChild(glyphEl(g)));
  } else {
    const lab = document.createElement("span"); lab.textContent = v.targetLabel + " · HIDDEN UNTIL MATCH CLOSE"; ts.appendChild(lab);
    for (let i = 0; i < CODE_LEN; i++) { const g = glyphEl(null); g.classList.add("sealed"); ts.appendChild(g); }
  }
  if (v.jammedNext) { const j = document.createElement("span"); j.style.color = "var(--amber)"; j.textContent = "⚡ NEXT READOUT JAMMED"; ts.appendChild(j); }

  const board = $("board");
  board.innerHTML = "";
  for (let i = 0; i < MAX_GUESSES; i++) {
    const row = document.createElement("div");
    const r = v.rows[i];
    const active = !r && i === v.rows.length && !v.done;
    row.className = "probe-row" + (active ? " active" : "") + (r && r.pegs.every((p) => p === "exact") ? " solved" : "");
    const no = document.createElement("span"); no.className = "row-no"; no.textContent = String(i + 1).padStart(2, "0");
    const gl = document.createElement("span"); gl.className = "row-glyphs";
    for (let k = 0; k < CODE_LEN; k++) {
      if (r) gl.appendChild(glyphEl(r.guess[k]));
      else if (active) gl.appendChild(glyphEl(S.composer[k] ?? null, k === S.cursor ? "cursor" : ""));
      else gl.appendChild(glyphEl(null));
    }
    row.append(no, gl, ledsEl(r ? r.pegs : null));
    board.appendChild(row);
  }

  const comp = $("composer");
  comp.innerHTML = "";
  for (let k = 0; k < CODE_LEN; k++) {
    const g = glyphEl(S.composer[k] ?? null, k === S.cursor ? "cursor" : "");
    g.onclick = () => { S.cursor = k; renderPlay(); };
    comp.appendChild(g);
  }
  $("btn-transmit").disabled = !composerFull() || v.done;

  const jam = $("btn-jam");
  jam.hidden = !v.jammerAllowed;
  jam.disabled = v.jammerUsed || v.done;
  jam.setAttribute("aria-pressed", S.armJam ? "true" : "false");
  $("jam-state").textContent = v.jammerUsed ? "CHARGE SPENT" : S.armJam ? "ARMED · FIRES WITH THIS PROBE" : "1 CHARGE · ARMS RIVAL'S NEXT READOUT";

  // rival panel
  const rs = $("rival-stats");
  const rb = $("rival-board");
  rs.innerHTML = ""; rb.innerHTML = "";
  if (S.mode === "daily") {
    $("right-title").textContent = "DAILY DOSSIER";
    $("right-sub").textContent = S.daily;
    const rec = dailyRecords();
    const stats = [["STREAK", computeStreak()], ["PROBES", v.rows.length], ["LEFT", MAX_GUESSES - v.rows.length]];
    for (const [k, val] of stats) rs.appendChild(statEl(k, val));
    const past = Object.keys(rec).sort().reverse().slice(0, 10);
    for (const d of past) {
      const row = document.createElement("div"); row.className = "rival-row";
      row.innerHTML = '<span class="row-no">' + (rec[d].solved ? "✓" : "×") + '</span><span>' + d + " · " + (rec[d].solved ? rec[d].guesses + "/10" : "FAILED") + "</span>";
      rb.appendChild(row);
    }
    if (!past.length) { const p = document.createElement("div"); p.className = "rival-row"; p.innerHTML = '<span class="row-no">·</span><span>NO PRIOR DAILY RUNS</span>'; rb.appendChild(p); }
  } else {
    $("right-title").textContent = (v.rivalName || "RIVAL") + " · TRAFFIC";
    $("right-sub").textContent = S.mode === "online" && !v.finished ? "GLYPHS CLASSIFIED" : "PROBE LOG";
    const stats = [["PROBES", v.rivalProbes], ["BEST EXACT", bestExact(v.rivalRows)], ["STATUS", v.rivalSolved ? "CRACKED" : "WORKING"]];
    for (const [k, val] of stats) rs.appendChild(statEl(k, val));
    for (let i = 0; i < MAX_GUESSES; i++) {
      const r = v.rivalRows[i];
      const row = document.createElement("div"); row.className = "rival-row";
      const no = document.createElement("span"); no.className = "row-no"; no.textContent = String(i + 1).padStart(2, "0");
      const gl = document.createElement("span"); gl.className = "row-glyphs";
      for (let k = 0; k < CODE_LEN; k++) {
        if (r && r.guess) gl.appendChild(glyphEl(r.guess[k]));
        else { const s = glyphEl(null); if (r) s.classList.add("sealed"); gl.appendChild(s); }
      }
      row.append(no, gl, ledsEl(r ? r.pegs : null, "line"));
      rb.appendChild(row);
    }
  }
}

function statEl(k, val) {
  const d = document.createElement("div"); d.className = "stat";
  d.innerHTML = "<b>" + val + "</b><small>" + k + "</small>";
  return d;
}
function bestExact(rows) {
  let b = 0;
  for (const r of rows || []) { const e = (r.pegs || []).filter((p) => p === "exact").length; b = Math.max(b, e); }
  return b;
}

function pegSummary(pegs) {
  const e = pegs.filter((p) => p === "exact").length;
  const n = pegs.filter((p) => p === "near").length;
  if (pegs.includes("hidden")) return "READOUT JAMMED";
  return e + " EXACT · " + n + " NEAR";
}
function soundPegs(pegs) {
  pegs.forEach((p, i) => audio.ping(p === "hidden" ? "miss" : p, 0.08 + i * 0.09));
}

async function transmit() {
  if (!composerFull() || $("screen-play").hidden) return;
  audio.unlock(); audio.clack();
  const guess = S.composer.slice();
  if (S.mode === "online") {
    const jam = S.armJam;
    S.composer = []; S.cursor = 0; S.armJam = false;
    const r = await onlineMutate("probe", { guess, jam });
    if (r && r.ok && r.json && r.json.room) {
      const rows = r.json.room.you.rows;
      const last = rows[rows.length - 1];
      if (last) { soundPegs(last.pegs); logLine("TX " + codeText(guess) + " → " + pegSummary(last.pegs)); }
    }
    renderPlay();
    return;
  }
  const side = currentSide();
  if (side.done) return;
  S.composer = []; S.cursor = 0;
  applyProbe(side, guess, S.armJam);
  S.armJam = false;
  renderPlay();
  afterLocalProbe();
}

function applyProbe(side, guess, useJam) {
  const s = scoreGuess(side.target, guess);
  const truth = feedbackPegs(s);
  const jammed = side.jammedNext && !s.solved;
  side.jammedNext = false;
  const pegs = jammed ? jamPegs(truth).pegs : truth;
  side.rows.push({ guess: guess.slice(), pegs, jammed, truth });
  if (s.solved) { side.solvedAt = side.rows.length; side.done = true; }
  else if (side.rows.length >= MAX_GUESSES) side.done = true;
  soundPegs(pegs);
  if (jammed) audio.staticBurst();
  logLine(side.name + " TX " + codeText(guess) + " → " + pegSummary(pegs));
  const rival = S.players.length > 1 ? S.players[1 - S.players.indexOf(side)] : null;
  if (useJam && !side.jammerUsed && rival) {
    side.jammerUsed = true;
    if (!rival.done) rival.jammedNext = true;
    audio.staticBurst();
    logLine(side.name + " FIRED STATIC JAMMER.");
  }
  return s;
}

function sideState(p) { return { solvedAt: p.solvedAt, guesses: p.rows.length, done: p.done }; }

function afterLocalProbe() {
  if (S.mode === "daily") {
    const me = S.players[0];
    if (me.done) finishDaily();
    return;
  }
  if (S.mode === "bot") {
    const me = S.players[0];
    const bot = S.players[1];
    // Bot answers with one probe of its own unless the race is already decided.
    if (!bot.done && judgeRace(sideState(me), sideState(bot)) == null) botTurn();
    else if (!bot.done && me.solvedAt && bot.rows.length < me.solvedAt) botTurn();
    renderPlay();
    const verdict = judgeRace(sideState(me), sideState(bot));
    if (verdict) finishRace(verdict);
    return;
  }
  // local pass and play
  const a = S.players[0], b = S.players[1];
  const verdict = judgeRace(sideState(a), sideState(b));
  if (verdict) { finishRace(verdict); return; }
  const next = 1 - S.active;
  if (!S.players[next].done) {
    const nn = S.players[next].name;
    curtain("PASS TO " + nn, nn + ", take the console. " + S.players[S.active].name + ", look away.", () => { S.active = next; S.composer = []; S.cursor = 0; S.armJam = false; renderPlay(); });
  } else {
    renderPlay();
  }
}

function botTurn() {
  const bot = S.players[1];
  const guess = S.bot.nextGuess();
  let useJam = false;
  if (!bot.jammerUsed && bot.rows.length >= 2 && S.players[0].rows.length >= 2 && !S.players[0].done) useJam = Math.random() < 0.5;
  const s = applyProbe(bot, guess, useJam);
  if (!s.solved && !bot.done) {
    const last = bot.rows[bot.rows.length - 1];
    S.bot.observe(guess, last.pegs);
    logLine("BOT NARROWED TO " + S.bot.candidates.length + " CANDIDATES.");
  }
}

function finishDaily() {
  const me = S.players[0];
  const solved = me.solvedAt != null;
  const rec = dailyRecords();
  rec[S.daily] = { solved, guesses: me.rows.length };
  store.write("cipherduel_daily", rec);
  const streak = computeStreak();
  audio.fanfare(solved);
  saveResult("/api/daily/complete", { dateKey: S.daily, solved, guesses: me.rows.length, rows: me.rows.map((r) => ({ pegs: r.pegs, jammed: r.jammed })), timeMs: Date.now() - S.startedAt });
  showResult({
    stamp: "DAILY CIPHER " + S.daily,
    title: solved ? "CIPHER CRACKED IN " + me.rows.length : "CIPHER HELD",
    text: (solved ? "Solved with " + (MAX_GUESSES - me.rows.length) + " probes to spare. " : "Out of probes. ") + "Streak " + streak + ".",
    reveals: [{ label: "DAILY CODE", code: S.target }],
    rows: me.rows,
    share: shareCard({ title: "CIPHERDUEL DAILY " + S.daily, rows: me.rows, solved, streak })
  });
}

function finishRace(verdict) {
  const a = S.players[0], b = S.players[1];
  let title, win;
  if (S.mode === "bot") {
    win = verdict.winner === "a";
    title = verdict.winner === "draw" ? "DEAD HEAT WITH THE BOT" : win ? "YOU BEAT THE BOT" : "BOT CRACKED FIRST";
    const rec = store.read("cipherduel_bot", { wins: 0, played: 0 });
    rec.played++; if (win) rec.wins++;
    store.write("cipherduel_bot", rec);
    saveResult("/api/result", { mode: "bot", guesses: a.rows.length, solved: a.solvedAt != null, won: win });
  } else {
    win = verdict.winner !== "draw";
    title = verdict.winner === "draw" ? "DEAD HEAT" : S.players[verdict.winner === "a" ? 0 : 1].name + " WINS";
    saveResult("/api/result", { mode: "local", guesses: a.rows.length, solved: a.solvedAt != null, won: verdict.winner === "a" });
  }
  audio.fanfare(S.mode === "bot" ? win : true);
  const reveals = [{ label: a.name + " CRACKED", code: a.target }];
  if (b) reveals.push({ label: b.name + " CRACKED", code: b.target });
  showResult({
    stamp: "MATCH CLOSED",
    title,
    text: verdict.reason + ". " + a.name + ": " + (a.solvedAt ? a.solvedAt + " probes" : a.rows.length + " probes, unsolved") + (b ? " · " + b.name + ": " + (b.solvedAt ? b.solvedAt + " probes" : b.rows.length + " probes, unsolved") : ""),
    reveals,
    rows: a.rows,
    share: shareCard({ title: "CIPHERDUEL " + (S.mode === "bot" ? "VS BOT" : "2P"), rows: a.rows, solved: a.solvedAt != null })
  });
}

let lastShare = "";
function showResult({ stamp, title, text, reveals, rows, share }) {
  $("result-stamp").textContent = stamp;
  $("result-title").textContent = title;
  $("result-text").textContent = text;
  const rev = $("result-reveal");
  rev.innerHTML = "";
  for (const r of reveals) {
    if (!r.code) continue;
    const b = document.createElement("div"); b.className = "reveal-block";
    const s = document.createElement("small"); s.textContent = r.label; b.appendChild(s);
    const g = document.createElement("div"); r.code.forEach((x) => g.appendChild(glyphEl(x, "small"))); b.appendChild(g);
    rev.appendChild(b);
  }
  const sg = $("share-card");
  sg.innerHTML = "";
  if (rows && rows.length) {
    sg.hidden = false;
    for (const r of rows) {
      const line = document.createElement("div"); line.className = "sg-row";
      for (const p of r.pegs) { const i = document.createElement("i"); i.className = "sg-" + p; line.appendChild(i); }
      sg.appendChild(line);
    }
  } else sg.hidden = true;
  lastShare = share || "";
  $("btn-copy").hidden = !share;
  $("result").hidden = false;
  $("curtain").hidden = true;
}

// ---------------- wiring ----------------
document.querySelectorAll(".mode-plate").forEach((b) => {
  b.addEventListener("click", () => {
    audio.unlock(); audio.clack();
    const m = b.dataset.mode;
    if (m === "bot") startBot();
    else if (m === "daily") startDaily();
    else if (m === "local") startLocal();
    else startOnline();
  });
});
$("btn-transmit").onclick = transmit;
$("btn-clear").onclick = () => { audio.clack(); S.composer = []; S.cursor = 0; renderPlay(); };
$("btn-back").onclick = () => {
  audio.clack();
  if (S.composer[S.cursor] != null) S.composer[S.cursor] = null;
  else { S.cursor = Math.max(0, S.cursor - 1); S.composer[S.cursor] = null; }
  renderPlay();
};
$("btn-jam").onclick = () => {
  audio.unlock();
  if ($("btn-jam").disabled) return;
  S.armJam = !S.armJam;
  if (S.armJam) audio.staticBurst(); else audio.clack();
  renderPlay();
};
$("btn-menu").onclick = goMenu;
$("btn-home").onclick = goMenu;
$("btn-again").onclick = () => {
  $("result").hidden = true;
  const m = S.mode;
  stopPolling(); S.online = null; S.players = []; S.phase = "menu";
  if (m === "bot") startBot(); else if (m === "daily") startDaily(); else if (m === "local") startLocal(); else startOnline();
};
$("btn-copy").onclick = async () => {
  try { await navigator.clipboard.writeText(lastShare); $("btn-copy").textContent = "COPIED ✓"; }
  catch {
    const ta = document.createElement("textarea"); ta.value = lastShare; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); $("btn-copy").textContent = "COPIED ✓"; } catch {}
    ta.remove();
  }
  setTimeout(() => { $("btn-copy").textContent = "COPY SHARE CARD"; }, 1500);
};
function syncMute() { $("btn-mute").textContent = audio.muted ? "SOUND OFF" : "SOUND ON"; $("btn-mute").setAttribute("aria-pressed", audio.muted ? "true" : "false"); }
$("btn-mute").onclick = () => { audio.unlock(); audio.toggle(); syncMute(); };
$("btn-help").onclick = () => { $("briefing").hidden = false; };
$("brief-close").onclick = () => { $("briefing").hidden = true; };
syncMute();

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target && e.target.tagName) || "";
  if (tag === "INPUT") { if (e.key === "Enter" && e.target.id === "join-code") joinRoom(e.target.value); return; }
  const k = e.key.toLowerCase();
  if (k === "m") { audio.unlock(); audio.toggle(); syncMute(); return; }
  if (!$("briefing").hidden) { if (k === "escape" || k === "enter") $("briefing").hidden = true; return; }
  if (!$("curtain").hidden) { if (k === "enter" || k === " ") { e.preventDefault(); $("curtain-go").click(); } return; }
  const setupVisible = !$("screen-setup").hidden;
  if (/^[1-6]$/.test(k)) {
    audio.unlock(); audio.clack();
    if (setupVisible && S.putSecret && $("btn-seal")) S.putSecret(Number(k) - 1);
    else putGlyph(Number(k) - 1);
    return;
  }
  if (k === "enter") {
    if (setupVisible && S.sealSecret && $("btn-seal")) S.sealSecret();
    else transmit();
    return;
  }
  if (!$("screen-play").hidden) {
    if (k === "backspace") { e.preventDefault(); $("btn-back").click(); }
    else if (k === "arrowleft") { S.cursor = Math.max(0, S.cursor - 1); renderPlay(); }
    else if (k === "arrowright") { S.cursor = Math.min(CODE_LEN - 1, S.cursor + 1); renderPlay(); }
    else if (k === "j") $("btn-jam").click();
  }
});

function tickClock() {
  const d = new Date();
  $("clock-label").textContent = "UTC " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
tickClock(); setInterval(tickClock, 30000);

// Debug / capture hooks
window.__CIPHERDUEL__ = {
  S, scoreGuess, dailyCode,
  startBot, startDaily, startLocal, startOnline,
  putGlyph, transmit,
  seal: (code) => { S.secretDraft = code.slice(); S.secretCursor = 3; if (S.sealSecret) S.sealSecret(); },
  solveFor(target) {
    const bot = createBot("hint");
    const out = [];
    for (let i = 0; i < MAX_GUESSES; i++) {
      const g = bot.nextGuess();
      out.push(g);
      const s = scoreGuess(target, g);
      if (s.solved) break;
      bot.observe(g, feedbackPegs(s));
    }
    return out;
  }
};
window.__FORGE_SMOKE__ = async () => {
  const ok = typeof scoreGuess === "function" && scoreGuess([0, 1, 2, 3], [0, 1, 2, 3]).exact === 4 && document.querySelectorAll(".mode-plate").length === 4;
  return { ok, game: "cipherduel", modes: document.querySelectorAll(".mode-plate").length };
};

refreshRevision();
renderRecords();
isValidCode([0, 0, 0, 0]);
