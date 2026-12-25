// GravityDrop client — dual-well mirrored stereo drop.
import * as E from "./shared/engine.mjs";

const API_BASE = new URL(".", location.href).pathname; // works at / and under itch nested paths
const api = (p) => API_BASE + p.replace(/^\//, "");

const $ = (id) => document.getElementById(id);
const canvas = $("scope-canvas");
const ctx = canvas.getContext("2d");
const nextCanvas = $("next-canvas");
const nctx = nextCanvas.getContext("2d");

const COLORS = { L: "#22e58a", R: "#ffb347", bg: "#0c1114" };

// ---------------- Stereo procedural audio ----------------
const Sound = (() => {
  let ac = null, master = null, muted = false;
  try { muted = localStorage.getItem("gravitydrop_muted") === "1"; } catch {}
  function ensure() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
    return ac;
  }
  function unlock() { const c = ensure(); if (c && c.state === "suspended") c.resume().catch(() => {}); }
  function tone({ freq = 440, dur = 0.12, type = "sine", pan = 0, gain = 0.18, slide = 0, delay = 0 }) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let tail = g;
    if (c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      tail = p;
    }
    o.connect(g);
    tail.connect(master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }
  // dual-oscillator stereo voice: emerald channel left, amber channel right, slight detune
  function dual(freq, dur = 0.1, type = "triangle", gain = 0.14) {
    tone({ freq, dur, type, pan: -0.8, gain });
    tone({ freq: freq * 1.006, dur, type, pan: 0.8, gain });
  }
  return {
    unlock,
    move: () => dual(520, 0.05, "square", 0.06),
    rotate: () => { tone({ freq: 660, dur: 0.06, type: "triangle", pan: -0.7, gain: 0.1 }); tone({ freq: 880, dur: 0.06, type: "triangle", pan: 0.7, gain: 0.1, delay: 0.02 }); },
    toggle: (mode) => { dual(mode === "invert" ? 300 : 450, 0.14, "sawtooth", 0.08); },
    lock: () => dual(140, 0.08, "sine", 0.2),
    clearL: (n) => { [0, 1, 2].slice(0, Math.max(1, n)).forEach((i) => tone({ freq: 523.25 * Math.pow(1.26, i), dur: 0.22, type: "triangle", pan: -0.85, gain: 0.16, delay: i * 0.05 })); },
    clearR: (n) => { [0, 1, 2].slice(0, Math.max(1, n)).forEach((i) => tone({ freq: 659.25 * Math.pow(1.26, i), dur: 0.22, type: "triangle", pan: 0.85, gain: 0.16, delay: i * 0.05 })); },
    overdrive: () => { [392, 493.88, 587.33, 783.99].forEach((f, i) => { tone({ freq: f, dur: 0.4, type: "sawtooth", pan: -0.6, gain: 0.1, delay: i * 0.06 }); tone({ freq: f * 1.5, dur: 0.4, type: "square", pan: 0.6, gain: 0.05, delay: i * 0.06 }); }); },
    win: () => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => dual(f, 0.3, "triangle", 0.12)); },
    lose: () => dual(180, 0.5, "sawtooth", 0.12),
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; try { localStorage.setItem("gravitydrop_muted", muted ? "1" : "0"); } catch {} return muted; },
    isMuted: () => muted
  };
})();

// ---------------- State ----------------
const S = {
  mode: "challenge",
  challengeId: 1,
  date: null,
  seed: "endless-sync",
  puzzle: null,
  game: null,
  placements: [],
  snapshots: [],
  revision: 0,
  startedAt: Date.now(),
  hint: null,
  hintIndex: 0,
  state: null,
  submitted: false,
  lastResult: null,
  gravityMs: 800,
  lastTick: 0,
  flash: 0,
  overdriveFlash: 0
};

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("GET " + url + " " + r.status);
  return r.json();
}
async function postJson(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, body: j };
}

async function refreshState() {
  try {
    const st = await getJson(api("/api/state"));
    if (!Array.isArray(st.challenges)) {
      // Static host shim: rebuild the challenge list locally and map generic progress.
      st.challenges = E.CHALLENGE_SPECS.map((c) => ({ id: c.id, name: c.name, teaches: c.teaches, drops: c.drops, goal: c.goal }));
      if (!Array.isArray(st.levels)) st.levels = [];
    }
    S.state = st;
    S.revision = st.revision;
    S.date = S.date || st.today;
    $("revision-pill").textContent = "REV " + st.revision;
    renderChallengeList();
    $("daily-streak").textContent = "STREAK " + ((st.streak && st.streak.currentStreak) || 0);
    const lb = st.leaderboard || [];
    if (Array.isArray(lb)) renderLeaderboard(lb);
  } catch (e) {
    $("status").textContent = "Offline deck: progress saved locally.";
  }
}

function renderLeaderboard(lb) {
  const ol = $("leaderboard");
  ol.innerHTML = "";
  lb.slice(0, 5).forEach((e) => {
    const li = document.createElement("li");
    li.textContent = (e.playerName || "OPERATOR") + " · " + e.score;
    ol.appendChild(li);
  });
}

function starsText(n) { return "★★★".slice(0, n) + "☆☆☆".slice(0, 3 - n); }

function renderChallengeList() {
  const ol = $("challenge-list");
  const list = (S.state && S.state.challenges) || [];
  const levels = (S.state && S.state.levels) || [];
  ol.innerHTML = "";
  list.forEach((c) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = c.id;
    if (S.mode === "challenge" && c.id === S.challengeId) b.classList.add("active");
    const lv = levels.find((l) => l.levelId === "challenge:" + c.id);
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="name">' + c.name + '</span><span class="stars">' + starsText(lv ? lv.stars : 0) + "</span>";
    b.title = c.teaches;
    b.addEventListener("click", () => { S.challengeId = c.id; loadPuzzle(); });
    li.appendChild(b);
    ol.appendChild(li);
  });
}

async function loadPuzzle() {
  let url = api("/api/puzzle?mode=" + S.mode);
  if (S.mode === "challenge") url += "&id=" + S.challengeId;
  if (S.mode === "daily") url += "&date=" + (S.date || "");
  if (S.mode === "endless") url += "&seed=" + encodeURIComponent(S.seed);
  $("status").textContent = "Tuning channels…";
  let res;
  try {
    res = await getJson(url);
    if (!res || !res.puzzle || !Array.isArray(res.puzzle.queue)) throw new Error("no puzzle payload");
  } catch {
    // Static host (no API): generate the same deterministic puzzle locally.
    const pz = S.mode === "daily" ? E.getDaily(S.date || E.utcDateKey()) : S.mode === "endless" ? E.getEndless(S.seed) : E.getChallenge(S.challengeId);
    const pub = JSON.parse(JSON.stringify(pz)); delete pub.solution;
    res = { puzzle: pub, revision: S.revision };
  }
  S.puzzle = res.puzzle;
  S.revision = res.revision;
  startGame();
  $("status").textContent = "";
}

function startGame() {
  const p = S.puzzle;
  S.game = E.newGame({
    seed: p.seed,
    queue: p.queue,
    left: p.left,
    right: p.right,
    goal: p.goal,
    dropBudget: p.dropBudget,
    startMode: p.startMode || "sync"
  });
  S.placements = [];
  S.snapshots = [];
  S.startedAt = Date.now();
  S.submitted = false;
  S.lastResult = null;
  S.hint = null;
  S.hintIndex = 0;
  S.gravityMs = 850;
  S.lastTick = performance.now();
  hideBanner();
  document.body.className = "mode-" + S.mode;
  updatePanels();
  render();
}

function updatePanels() {
  const p = S.puzzle;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
  $("challenge-panel").hidden = S.mode !== "challenge";
  $("daily-panel").hidden = S.mode !== "daily";
  $("endless-panel").hidden = S.mode !== "endless";
  $("btn-hint").hidden = S.mode === "endless";
  $("btn-undo").hidden = S.mode === "endless";
  if (S.mode === "challenge") {
    $("obj-title").textContent = "CHALLENGE " + String(p.id).padStart(2, "0") + " · " + p.name.toUpperCase();
  } else if (S.mode === "daily") {
    $("obj-title").textContent = "DAILY DUAL · " + p.date;
    $("daily-date").textContent = p.date + " UTC";
  } else {
    $("obj-title").textContent = "ENDLESS SYNC · " + p.seed.toUpperCase();
  }
  $("obj-goal").textContent = p.goal ? E.goalLabel(p.goal) : "SURVIVE · CHAIN STEREO OVERDRIVES";
  const mt = $("mobile-teach");
  if (mt) mt.textContent = S.mode === "challenge" ? p.teaches : S.mode === "daily" ? "UTC seed · share card on lock" : "Real-time gravity · survive";
  $("foot-seed").textContent = "7-BAG · SEED " + String(p.seed).toUpperCase();
  renderChallengeList();
}

// ---------------- Input ----------------
function snapshot() {
  S.snapshots.push({ game: JSON.stringify(S.game), placements: S.placements.slice() });
  if (S.snapshots.length > 60) S.snapshots.shift();
}

function recordAndDrop(kind) {
  const g = S.game;
  if (!g || g.over || g.won) return;
  const L = g.left.active;
  const placement = L ? { mode: g.mode, rot: L.rot, x: L.x } : null;
  if (kind === "hard") snapshot();
  const res = kind === "hard" ? E.hardDrop(g) : kind === "soft" ? E.softDrop(g) : E.gravityTick(g);
  if (res && res.locked) {
    if (placement) S.placements.push(placement);
    afterLock(res);
  } else if (kind !== "gravity") {
    render();
  }
}

function afterLock(res) {
  Sound.lock();
  if (res.clearedL) Sound.clearL(res.clearedL);
  if (res.clearedR) Sound.clearR(res.clearedR);
  if (res.stereo) { Sound.overdrive(); S.overdriveFlash = 1; }
  S.flash = res.clearedL || res.clearedR ? 1 : 0;
  S.hintIndex++;
  const g = S.game;
  if (S.mode === "endless") S.gravityMs = Math.max(140, 850 - g.drops * 12);
  if (g.won) { Sound.win(); showBanner("STEREO LOCKED", "Solved in " + g.drops + " drops · score " + g.score); finish(true); }
  else if (g.over) { Sound.lose(); showBanner("SIGNAL LOST", S.mode === "endless" ? "Score " + g.score + " · " + g.drops + " drops" : "Drop budget spent or well topped out", true); finish(false); }
  render();
}

async function finish(won) {
  if (S.submitted) return;
  S.submitted = true;
  const g = S.game;
  try {
    if (S.mode === "endless") {
      const r = await postJson(api("/api/endless/score"), { expectedRevision: S.revision, score: g.score, drops: g.drops, linesL: g.linesL, linesR: g.linesR, overdriveCount: g.overdriveCount });
      if (r.status === 200) { S.revision = r.body.revision; renderLeaderboard(r.body.leaderboard || []); }
    } else {
      const body = { expectedRevision: S.revision, mode: S.mode, placements: S.placements, timeMs: Date.now() - S.startedAt };
      if (S.mode === "challenge") body.id = S.challengeId; else body.date = S.puzzle.date;
      const r = await postJson(api("/api/submit"), body);
      if (r.status === 200) {
        S.revision = r.body.revision;
        S.lastResult = r.body;
        if (r.body.shareCard) $("share-card").textContent = r.body.shareCard;
        if (r.body.state) { S.state = { ...S.state, ...r.body.state, challenges: S.state ? S.state.challenges : [] }; }
        if (won) $("status").textContent = "Verified by deck · " + r.body.stars + "★ · par " + r.body.par;
      } else if (r.status === 409) {
        await refreshState();
        $("status").textContent = "Revision changed elsewhere; restart to resubmit.";
      }
    }
    $("revision-pill").textContent = "REV " + S.revision;
    renderChallengeList();
  } catch (e) {
    $("status").textContent = "Result kept locally.";
  }
}

function act(a) {
  const g = S.game;
  if (!g) return;
  Sound.unlock();
  if (a === "restart") { startGame(); return; }
  if (g.over || g.won) return;
  if (a === "left" && E.move(g, -1)) Sound.move();
  if (a === "right" && E.move(g, 1)) Sound.move();
  if (a === "rotate" && E.rotate(g, 1)) Sound.rotate();
  if (a === "ccw" && E.rotate(g, -1)) Sound.rotate();
  if (a === "toggle") { if (E.toggleMode(g)) Sound.toggle(g.mode); }
  if (a === "soft") recordAndDrop("soft");
  if (a === "drop") recordAndDrop("hard");
  render();
}

window.addEventListener("keydown", (ev) => {
  const k = ev.key;
  const map = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "rotate", x: "rotate", X: "rotate", z: "ccw", Z: "ccw", m: "toggle", M: "toggle", Shift: "toggle", ArrowDown: "soft", " ": "drop", r: "restart", R: "restart" };
  if (map[k]) { ev.preventDefault(); act(map[k]); }
});
document.querySelectorAll(".touch button").forEach((b) => b.addEventListener("click", () => act(b.dataset.act)));
$("btn-mode").addEventListener("click", () => act("toggle"));
$("btn-restart").addEventListener("click", () => act("restart"));
$("btn-undo").addEventListener("click", () => {
  const snap = S.snapshots.pop();
  if (!snap) return;
  S.game = JSON.parse(snap.game);
  S.placements = snap.placements;
  S.submitted = false;
  hideBanner();
  render();
});
$("btn-hint").addEventListener("click", async () => {
  if (S.mode === "endless") return;
  let url = api("/api/hint?mode=" + S.mode + (S.mode === "challenge" ? "&id=" + S.challengeId : "&date=" + S.puzzle.date));
  try {
    const h = await getJson(url);
    S.hint = h.solution;
  } catch {
    S.hint = null;
  }
  if (!S.hint) {
    // static fallback: solve locally
    const sol = E.solve({ ...S.puzzle });
    S.hint = sol.placements;
  }
  const idx = S.game.drops;
  const step = S.hint[idx];
  $("status").textContent = step ? "HINT " + (idx + 1) + ": " + step.mode.toUpperCase() + " · ROT " + step.rot + " · COL " + (step.x + 1) : "No hint for this drop.";
  render();
});
$("btn-mute").addEventListener("click", () => {
  const m = Sound.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
if (Sound.isMuted()) { $("btn-mute").textContent = "SOUND OFF"; $("btn-mute").setAttribute("aria-pressed", "true"); }
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status").textContent = "Share card copied."; } catch { $("status").textContent = "Select the card to copy."; }
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { S.mode = b.dataset.mode; loadPuzzle(); }));

function showBanner(title, sub, over = false) {
  const b = $("banner");
  b.hidden = false;
  b.classList.toggle("over", over);
  b.innerHTML = title + "<small>" + sub + "</small>";
}
function hideBanner() { $("banner").hidden = true; }

// ---------------- Rendering ----------------
function fitCanvas() {
  const scope = canvas.parentElement;
  const rect = scope.getBoundingClientRect();
  const aspect = 760 / 640;
  let h = rect.height, w = h * aspect;
  if (w > rect.width) { w = rect.width; h = w / aspect; }
  canvas.style.width = Math.floor(w) + "px";
  canvas.style.height = Math.floor(h) + "px";
}
window.addEventListener("resize", () => { fitCanvas(); render(); });

function drawWell(ox, oy, cell, board, active, color, label, ghost) {
  const wpx = E.W * cell, hpx = E.H * cell;
  // bezel
  ctx.fillStyle = "#060a0c";
  ctx.fillRect(ox - 10, oy - 26, wpx + 20, hpx + 40);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(ox - 10, oy - 26, wpx + 20, hpx + 40);
  ctx.fillStyle = color;
  ctx.font = "bold 13px " + getComputedStyle(document.body).fontFamily;
  ctx.textAlign = "left";
  ctx.fillText(label, ox - 4, oy - 9);
  // screen
  ctx.fillStyle = "#081012";
  ctx.fillRect(ox, oy, wpx, hpx);
  // CRT reticle grid
  ctx.strokeStyle = "rgba(150, 210, 190, 0.10)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= E.W; x++) { ctx.beginPath(); ctx.moveTo(ox + x * cell + 0.5, oy); ctx.lineTo(ox + x * cell + 0.5, oy + hpx); ctx.stroke(); }
  for (let y = 0; y <= E.H; y++) { ctx.beginPath(); ctx.moveTo(ox, oy + y * cell + 0.5); ctx.lineTo(ox + wpx, oy + y * cell + 0.5); ctx.stroke(); }
  ctx.strokeStyle = color + "55";
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(ox + wpx / 2, oy); ctx.lineTo(ox + wpx / 2, oy + hpx); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ox, oy + hpx / 2); ctx.lineTo(ox + wpx, oy + hpx / 2); ctx.stroke();
  ctx.setLineDash([]);
  // tick marks on center lines (reticle)
  ctx.strokeStyle = color + "88";
  for (let x = 0; x <= E.W; x++) { ctx.beginPath(); ctx.moveTo(ox + x * cell, oy + hpx / 2 - 4); ctx.lineTo(ox + x * cell, oy + hpx / 2 + 4); ctx.stroke(); }

  const drawCell = (x, y, fill, alpha = 1, outline = false) => {
    if (y < 0) return;
    ctx.globalAlpha = alpha;
    const px = ox + x * cell, py = oy + y * cell;
    if (outline) {
      ctx.strokeStyle = fill; ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
    } else {
      ctx.fillStyle = fill;
      ctx.fillRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(px + 3, py + 3, cell - 6, 2);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(px + 3, py + cell - 5, cell - 6, 2);
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
    }
    ctx.globalAlpha = 1;
  };

  for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) {
    if (board[y][x]) drawCell(x, y, board[y][x] === 2 ? "#9fb8b0" : color);
  }
  if (active) {
    // landing ghost
    let gy = active.y;
    while (!E.collides(board, active.type, active.rot, active.x, gy + 1)) gy++;
    for (const [cx, cy] of E.cellsOf(active.type, active.rot)) drawCell(active.x + cx, gy + cy, color, 0.55, true);
    for (const [cx, cy] of E.cellsOf(active.type, active.rot)) drawCell(active.x + cx, active.y + cy, "#eafff5");
    for (const [cx, cy] of E.cellsOf(active.type, active.rot)) {
      const px = ox + (active.x + cx) * cell, py = oy + (active.y + cy) * cell;
      if (active.y + cy < 0) continue;
      ctx.fillStyle = color;
      ctx.fillRect(px + 5, py + 5, cell - 10, cell - 10);
    }
  }
  if (ghost) {
    for (const [cx, cy] of E.cellsOf(ghost.type, ghost.rot)) drawCell(ghost.x + cx, ghost.y + cy, "#ffffff", 0.8, true);
  }
  // scanlines
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  for (let y = oy; y < oy + hpx; y += 3) ctx.fillRect(ox, y, wpx, 1);
}

function drawPhaseScope(cx, top, hgt, g) {
  // center column: Lissajous-style phase scope comparing left/right stack heights
  const w = 70;
  const x0 = cx - w / 2;
  ctx.fillStyle = "#060a0c";
  ctx.fillRect(x0, top, w, hgt);
  ctx.strokeStyle = "#22343a";
  ctx.strokeRect(x0, top, w, hgt);
  const hl = E.columnHeights(g.left.board), hr = E.columnHeights(g.right.board);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(34,229,138,0.85)";
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const a = hl[Math.min(6, Math.floor(t * 7))] / E.H;
    const px = x0 + w / 2 + Math.sin(t * Math.PI * 2 * 2) * (w / 2 - 6) * (0.3 + a);
    const py = top + 10 + t * (hgt - 20);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,179,71,0.85)";
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const a = hr[Math.min(6, Math.floor(t * 7))] / E.H;
    const px = x0 + w / 2 + Math.sin(t * Math.PI * 2 * 2 + Math.PI / 2 + (g.mode === "invert" ? Math.PI : 0)) * (w / 2 - 6) * (0.3 + a);
    const py = top + 10 + t * (hgt - 20);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.fillStyle = "#7f9794";
  ctx.font = "9px " + getComputedStyle(document.body).fontFamily;
  ctx.textAlign = "center";
  ctx.fillText("X-Y", cx, top + hgt - 4);
}

function render() {
  const g = S.game;
  if (!g) return;
  fitCanvas();
  const Wc = canvas.width, Hc = canvas.height;
  ctx.clearRect(0, 0, Wc, Hc);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, Wc, Hc);
  const mobileView = window.innerWidth <= 900;
  const wantW = mobileView ? 680 : 760, wantH = mobileView ? 800 : 640;
  if (canvas.width !== wantW || canvas.height !== wantH) { canvas.width = wantW; canvas.height = wantH; }
  const cell = mobileView ? 40 : 38;
  const wellW = E.W * cell;
  const gap = mobileView ? 64 : 96;
  const total = wellW * 2 + gap;
  const ox = (Wc - total) / 2;
  const oy = 44;
  let ghostL = null, ghostR = null;
  if (S.hint && S.hint[g.drops] && !g.over && !g.won) {
    const hp = S.hint[g.drops];
    const type = g.queue[g.index];
    const ly = E.dropY(g.left.board, type, hp.rot, hp.x);
    if (ly !== null) ghostL = { type, rot: hp.rot, x: hp.x, y: ly };
    const rp = E.rightPiece(type, hp.rot, hp.x, hp.mode);
    const ry = E.dropY(g.right.board, rp.type, rp.rot, rp.x);
    if (ry !== null) ghostR = { ...rp, y: ry };
  }
  drawWell(ox, oy, cell, g.left.board, g.left.locked ? null : g.left.active, COLORS.L, "CH L · EMERALD", ghostL);
  drawWell(ox + wellW + gap, oy, cell, g.right.board, g.right.locked ? null : g.right.active, COLORS.R, "CH R · AMBER", ghostR);
  drawPhaseScope(ox + wellW + gap / 2 - 10, oy + 60, E.H * cell - 120, g);

  // mode badge in center
  ctx.textAlign = "center";
  ctx.font = "bold 12px " + getComputedStyle(document.body).fontFamily;
  ctx.fillStyle = g.mode === "invert" ? COLORS.R : COLORS.L;
  ctx.fillText(g.mode === "invert" ? "INVERT" : "SYNC", ox + wellW + gap / 2 - 10, oy + 36);
  ctx.fillStyle = "#7f9794";
  ctx.font = "10px " + getComputedStyle(document.body).fontFamily;
  ctx.fillText(g.mode === "invert" ? "⇄ MIRROR" : "⇉ LINKED", ox + wellW + gap / 2 - 10, oy + E.H * cell - 36);

  if (S.overdriveFlash > 0) {
    ctx.fillStyle = "rgba(255, 243, 196," + (S.overdriveFlash * 0.18).toFixed(3) + ")";
    ctx.fillRect(0, 0, Wc, Hc);
    ctx.fillStyle = "#fff3c4";
    ctx.font = "bold 26px " + getComputedStyle(document.body).fontFamily;
    ctx.fillText("STEREO OVERDRIVE ×" + (1 + g.overdrive), Wc / 2, Hc - 14);
  }

  updateHud();
  drawNext();
}

function updateHud() {
  const g = S.game;
  $("stat-score").textContent = g.score;
  $("stat-drops").textContent = g.drops + " / " + (g.dropBudget ?? "∞");
  $("stat-par").textContent = S.puzzle && S.puzzle.par ? S.puzzle.par : "–";
  $("stat-ll").textContent = g.linesL;
  $("stat-lr").textContent = g.linesR;
  $("stat-od").textContent = "×" + g.overdriveCount;
  const sw = $("stereo-window");
  sw.innerHTML = "";
  const log = g.dropLog.slice(-3);
  for (let i = 0; i < 3; i++) {
    const d = log[i];
    const slot = document.createElement("div");
    slot.className = "slot" + (d && d.stereo ? " stereo" : "");
    slot.innerHTML = d ? '<i class="' + (d.clearedL ? "l" : "") + '"></i><i class="' + (d.clearedR ? "r" : "") + '"></i>' + (d.stereo ? "⚡" : "") : "·";
    sw.appendChild(slot);
  }
  const mt = $("btn-mode");
  mt.classList.toggle("invert", g.mode === "invert");
  mt.setAttribute("aria-pressed", String(g.mode === "invert"));
  $("touch-toggle").textContent = g.mode === "invert" ? "INVERT" : "SYNC";
  $("mode-note").textContent = g.mode === "invert" ? "INVERT: right channel mirrors — shifts and spins reverse." : "SYNC: both channels move together.";
  // phase meter: difference of aggregate heights
  const hl = E.columnHeights(g.left.board).reduce((a, b) => a + b, 0);
  const hr = E.columnHeights(g.right.board).reduce((a, b) => a + b, 0);
  const diff = Math.max(-1, Math.min(1, (hl - hr) / 20));
  $("phase-needle").style.left = 50 + diff * 46 + "%";
  $("phase-needle").style.background = g.mode === "invert" ? COLORS.R : COLORS.L;
  const deg = Math.round(Math.abs(hl - hr) * 9) * (g.mode === "invert" ? -1 : 1);
  $("phase-readout").textContent = (g.mode === "invert" ? "INV " : "SYNC ") + (deg > 0 ? "+" : "") + deg + "°";
}

function drawNext() {
  drawNextOn(nctx, nextCanvas.width, nextCanvas.height, false);
  const mc = $("next-canvas-m");
  if (mc) drawNextOn(mc.getContext("2d"), mc.width, mc.height, true);
}

function drawNextOn(nctx, nw, nh, compact) {
  const g = S.game;
  nctx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  nctx.fillStyle = "#070b0d";
  nctx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  const size = compact ? 11 : 14;
  for (let i = 1; i <= 3; i++) {
    const type = g.queue[g.index + i];
    if (!type) break;
    const cells = E.cellsOf(type, 0);
    const rp = E.rightPiece(type, 0, 0, g.mode);
    const rc = E.cellsOf(rp.type, rp.rot);
    const bx = compact ? 6 + (i - 1) * 72 : 12 + (i - 1) * 70;
    nctx.fillStyle = "#7f9794";
    nctx.font = "10px monospace";
    if (compact) {
      const by = 8;
      for (const [x, y] of cells) { nctx.fillStyle = COLORS.L; nctx.fillRect(bx + x * size, by + y * size, size - 2, size - 2); }
      for (const [x, y] of rc) { nctx.fillStyle = COLORS.R; nctx.fillRect(bx + 36 + x * size, by + y * size, size - 2, size - 2); }
    } else {
      nctx.fillText("+" + i, bx, 14);
      for (const [x, y] of cells) { nctx.fillStyle = COLORS.L; nctx.fillRect(bx + x * size, 26 + y * size, size - 2, size - 2); }
      for (const [x, y] of rc) { nctx.fillStyle = COLORS.R; nctx.fillRect(bx + x * size, 74 + y * size, size - 2, size - 2); }
    }
  }
}

// ---------------- Loop ----------------
function loop(now) {
  const g = S.game;
  if (g && S.mode === "endless" && !g.over && !g.won) {
    if (now - S.lastTick > S.gravityMs) {
      S.lastTick = now;
      recordAndDrop("gravity");
      render();
    }
  }
  if (S.overdriveFlash > 0) { S.overdriveFlash = Math.max(0, S.overdriveFlash - 0.02); render(); }
  requestAnimationFrame(loop);
}

window.__GRAVITYDROP__ = {
  state: S,
  act,
  loadPuzzle,
  startGame,
  drop: () => recordAndDrop("hard"),
  applyHint: async () => {
    const sol = E.solve({ ...S.puzzle });
    S.hint = sol.placements;
    render();
    return sol.placements;
  },
  playSolution: async (n = 99) => {
    const sol = E.solve({ ...S.puzzle });
    for (let i = 0; i < Math.min(n, sol.placements.length); i++) {
      const p = sol.placements[S.game.drops];
      if (!p || S.game.won || S.game.over) break;
      snapshot();
      const L = S.game.left.active;
      const r = E.applyPlacement(S.game, p);
      if (r.locked) { S.placements.push(p); afterLock(r); }
    }
    render();
    return { drops: S.game.drops, won: S.game.won };
  },
  setMode: (m) => { S.mode = m; return loadPuzzle(); }
};

window.__FORGE_SMOKE__ = () => {
  const g = S.game;
  if (!g) return { ok: false, reason: "no game" };
  const before = g.left.active ? g.left.active.x : -1;
  E.move(g, -1);
  E.rotate(g, 1);
  render();
  return { ok: true, mode: S.mode, mirror: g.mode, piece: g.queue[g.index], before, drops: g.drops };
};

(async function boot() {
  await refreshState();
  await loadPuzzle();
  requestAnimationFrame(loop);
})();
