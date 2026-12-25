import {
  CAMPAIGN,
  DISCLAIMER,
  TICK_HZ,
  ZONE_HALF,
  blankOffset,
  buildDailyShareCard,
  getCampaignShift,
  getDailyShift,
  getEndlessShift,
  oracleActions,
  replayShift,
  speedAtTick,
  utcDateKey
} from "./shared/mint.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "llamamint_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);
const canvas = $("press");
const ctx = canvas.getContext("2d");

const state = {
  mode: "campaign",
  shiftId: 1,
  date: utcDateKey(),
  seed: "bullion",
  shift: null,
  prefix: null,
  running: false,
  finished: false,
  tick: 0,
  acc: 0,
  lastTs: 0,
  actions: [],
  revision: 0,
  streak: 0,
  shareText: "",
  ram: 0,
  flash: 0,
  flashColor: "#eab308",
  chute: 0,
  live: null,
  resolved: new Map()
};

function prefixSpeeds(shift) {
  const maxTick = shift.endTick + 8;
  const prefix = new Float64Array(maxTick + 2);
  for (let t = 0; t <= maxTick; t++) prefix[t + 1] = prefix[t] + speedAtTick(shift, t);
  return prefix;
}

function localShift() {
  if (state.mode === "daily") return getDailyShift(state.date);
  if (state.mode === "endless") return getEndlessShift(state.seed);
  return getCampaignShift(state.shiftId);
}

async function api(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function refreshRevision() {
  try {
    const { data } = await api("/api/bootstrap?date=" + encodeURIComponent(state.date));
    if (Number.isInteger(data.revision)) state.revision = data.revision;
    const streak = data.daily?.streak ?? data.state?.daily?.streak ?? data.dailyStreak;
    if (Number.isFinite(streak)) state.streak = streak;
    $("revision-pill").textContent = "REV " + state.revision;
    $("daily-streak").textContent = "STREAK " + state.streak;
  } catch {
    // Static or offline: local simulation still plays.
  }
}

function tone(kind) {
  if (audio.isMuted()) return;
  audio.unlock();
  if (kind === "strike") audio.play("hardware-click", { pitchShift: 0.45 });
  else if (kind === "mint") audio.play("synth-chime", { step: 2, pitchShift: 1.15 });
  else if (kind === "reject") audio.play("drop-d-pluck", { step: 1 });
  else if (kind === "jam") audio.play("alarm-buzz");
  else audio.play("hardware-click");
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!tone.ctx) tone.ctx = new Ctx();
    const c = tone.ctx;
    if (c.state === "suspended") c.resume().catch(() => {});
    const now = c.currentTime;
    const gain = c.createGain();
    gain.connect(c.destination);
    if (kind === "strike") {
      const osc = c.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(90, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.28, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (kind === "mint") {
      [880, 1320, 1760].forEach((f, i) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.08 / (i + 1), now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(now);
        osc.stop(now + 0.38);
      });
    } else if (kind === "reject" || kind === "jam") {
      const buffer = c.createBuffer(1, Math.floor(c.sampleRate * 0.18), c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const src = c.createBufferSource();
      src.buffer = buffer;
      const filter = c.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = kind === "jam" ? 280 : 1400;
      gain.gain.value = 0.16;
      src.connect(filter);
      filter.connect(gain);
      src.start(now);
    }
  } catch {
    // Audio is optional.
  }
}

function setShift(shift) {
  state.shift = shift;
  state.prefix = prefixSpeeds(shift);
  state.running = false;
  state.finished = false;
  state.tick = 0;
  state.acc = 0;
  state.actions = [];
  state.resolved = new Map();
  state.live = replayShift({ ...shift, blanks: shift.blanks }, []);
  state.ram = 0;
  $("shift-name").textContent = shift.name;
  $("shift-kicker").textContent = (shift.mode === "campaign" ? "SHIFT " + String(shift.id).padStart(2, "0") + " · " : shift.mode.toUpperCase() + " · ") + shift.name.toUpperCase();
  $("shift-brief").textContent = shift.brief;
  $("stat-quota").textContent = String(shift.quota);
  $("banner").hidden = false;
  $("banner").textContent = "PULL LEVER TO START THE BELT";
  $("status-line").textContent = "PULL THE LEVER · STRIKE GOLD · REJECT COUNTERFEITS";
  $("btn-start").textContent = "PULL LEVER";
  updateHud(emptyReplay());
  renderShiftList();
  draw();
}

function emptyReplay() {
  return { score: 0, combo: 0, minted: 0, rejected: 0, jams: 0, marks: [] };
}

function updateHud(replay) {
  const combo = replay.combo || 0;
  const mult = Math.min(8, 1 + Math.floor(Math.max(0, combo - 1) / 4));
  $("stat-score").textContent = String(replay.score || 0);
  $("stat-combo").textContent = "x" + (combo > 0 ? mult : 1);
  $("stat-minted").textContent = String(replay.minted || 0);
  $("stat-rejected").textContent = String(replay.rejected || 0);
  $("stat-jams").textContent = String(replay.jams || 0) + "/" + (state.shift ? state.shift.jamLimit : 0);
  const limit = state.shift ? state.shift.jamLimit + 1 : 1;
  $("jam-fill").style.width = Math.min(100, ((replay.jams || 0) / limit) * 100) + "%";
}

function renderShiftList() {
  const list = $("shift-list");
  list.innerHTML = "";
  const showCampaign = state.mode === "campaign";
  list.hidden = !showCampaign;
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "daily" ? "DAILY STRIKE" : state.mode === "endless" ? "ENDLESS BULLION" : "6-SHIFT MINT CAMPAIGN";
  if (!showCampaign) return;
  for (const spec of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = spec.id === state.shiftId ? "active" : "";
    btn.innerHTML = "0" + spec.id + " · " + spec.name + "<small>" + spec.blanks + " blanks · jam limit " + spec.jamLimit + "</small>";
    btn.addEventListener("click", () => {
      state.shiftId = spec.id;
      setShift(getCampaignShift(spec.id));
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function startRun() {
  if (state.finished) {
    setShift(localShift());
  }
  state.running = true;
  state.finished = false;
  $("banner").hidden = true;
  $("btn-start").textContent = "RESTART";
  $("status-line").textContent = "BELT RUNNING · STRIKE GOLD IN THE ZONE";
  tone("strike");
}

function currentReplay() {
  return replayShift(state.shift, state.actions, state.finished ? null : state.tick);
}

function act(action) {
  if (!state.shift) return;
  if (!state.running) {
    startRun();
    if (action !== "start") {
      // Starting consumes the first press only as the lever, so a late blank is not auto-hit.
    }
    return;
  }
  if (state.finished) return;
  const tick = Math.max(0, Math.floor(state.tick));
  state.actions.push({ tick, action });
  state.ram = action === "strike" ? 1 : 0.35;
  if (action === "reject") state.chute = 1;
  const replay = currentReplay();
  const last = replay.events.filter((e) => e.outcome !== "miss" && e.outcome !== "jam" || e.action).slice(-1)[0];
  const recent = replay.events[replay.events.length - 1];
  if (recent && recent.action) {
    if (recent.outcome === "mint") { tone("mint"); state.flash = 1; state.flashColor = "#eab308"; }
    else if (recent.outcome === "reject") { tone("reject"); state.flash = 1; state.flashColor = "#22e58a"; }
    else if (recent.outcome === "jam") { tone("jam"); state.flash = 1; state.flashColor = "#ef4444"; }
    else tone("strike");
  } else {
    tone(action === "strike" ? "strike" : "reject");
  }
  void last;
  updateHud(replay);
  maybeFinish(replay);
}

function maybeFinish(replay) {
  if (state.finished || !state.shift) return;
  const allDone = state.shift.blanks.every((b) => {
    const u = blankOffset(state.shift, state.prefix, b.arrivalTick, state.tick);
    return u < -ZONE_HALF - 8;
  });
  const endlessDead = state.mode === "endless" && replay.jams >= state.shift.jamLimit + 1;
  if ((state.tick >= state.shift.endTick && allDone) || endlessDead || state.tick > state.shift.endTick + 30) {
    finishRun(replay);
  }
}

async function finishRun(replay) {
  state.finished = true;
  state.running = false;
  const finalReplay = replayShift(state.shift, state.actions);
  updateHud(finalReplay);
  $("banner").hidden = false;
  $("banner").textContent = finalReplay.passed ? "SHIFT CLEARED · " + finalReplay.stars + "★" : "PRESS JAMMED · TRY THE SHIFT AGAIN";
  $("status-line").textContent = finalReplay.passed ? "SHIFT CLEARED" : "SHIFT FAILED";
  $("btn-start").textContent = "RUN AGAIN";
  let share = null;
  if (state.mode === "daily") {
    share = buildDailyShareCard(state.date, finalReplay, state.streak);
    state.shareText = share;
    $("share-card").textContent = share;
  }
  try {
    const payload = {
      expectedRevision: state.revision,
      mode: state.mode,
      shiftId: state.shiftId,
      date: state.date,
      seed: state.seed,
      actions: state.actions,
      timeMs: Math.round((state.tick / TICK_HZ) * 1000)
    };
    let { res, data } = await api("/api/mint/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.status === 409 && Number.isInteger(data.currentRevision)) {
      payload.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/mint/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      }));
    }
    if (data && data.authoritative && data.replay) {
      updateHud(data.replay);
      if (data.shareCard) {
        state.shareText = data.shareCard;
        $("share-card").textContent = data.shareCard;
      }
    }
    if (Number.isInteger(data?.revision)) {
      state.revision = data.revision;
      $("revision-pill").textContent = "REV " + state.revision;
    }
  } catch {
    // Keep the local result if persistence is unavailable.
  }
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(280, Math.floor(rect.width));
  const h = Math.max(240, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawCoin(x, y, r, kind, outcome) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.78, 0, 0, Math.PI * 2);
  if (kind === "lead") {
    ctx.fillStyle = "#8e8b84";
  } else if (kind === "cracked") {
    ctx.fillStyle = "#c6a033";
  } else {
    ctx.fillStyle = outcome === "mint" ? "#f5d15a" : "#eab308";
  }
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = kind === "lead" ? "#5c5a55" : "#8a6414";
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.72, r * 0.54, 0, 0, Math.PI * 2);
  ctx.strokeStyle = kind === "lead" ? "#b7b3aa" : "#f6e08a";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (kind === "cracked") {
    ctx.strokeStyle = "#3b2a10";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.3, y - r * 0.4);
    ctx.lineTo(x - r * 0.05, y);
    ctx.lineTo(x + r * 0.25, y - r * 0.1);
    ctx.lineTo(x + r * 0.15, y + r * 0.42);
    ctx.stroke();
  } else if (kind === "lead") {
    ctx.fillStyle = "#4e4c48";
    ctx.font = "bold " + Math.floor(r * 0.55) + "px Georgia";
    ctx.textAlign = "center";
    ctx.fillText("Pb", x, y + r * 0.18);
  } else {
    ctx.fillStyle = "#6d4e0c";
    ctx.font = "bold " + Math.floor(r * 0.42) + "px Georgia";
    ctx.textAlign = "center";
    ctx.fillText(outcome === "mint" ? "$L" : "◎", x, y + r * 0.16);
  }
  ctx.restore();
}

function draw() {
  const { w, h } = resizeCanvas();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#17130f";
  ctx.fillRect(0, 0, w, h);
  // walnut panels
  ctx.fillStyle = "#241c14";
  ctx.fillRect(0, 0, w, h * 0.18);
  ctx.fillStyle = "#1d1712";
  ctx.fillRect(0, h * 0.78, w, h * 0.22);
  ctx.strokeStyle = "rgba(212,162,76,0.18)";
  for (let x = 0; x < w; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 12, h);
    ctx.stroke();
  }

  const beltY = h * 0.62;
  const centerX = w * 0.5;
  const scale = Math.max(0.55, Math.min(1.15, w / 780));

  // conveyor
  ctx.fillStyle = "#2a241c";
  ctx.fillRect(0, beltY - 18, w, 46);
  ctx.fillStyle = "#3a3126";
  ctx.fillRect(0, beltY - 10, w, 28);
  ctx.strokeStyle = "#d4a24c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, beltY - 18);
  ctx.lineTo(w, beltY - 18);
  ctx.moveTo(0, beltY + 28);
  ctx.lineTo(w, beltY + 28);
  ctx.stroke();
  const rollerShift = (state.tick * 1.7) % 36;
  for (let x = -36; x < w + 36; x += 36) {
    ctx.beginPath();
    ctx.fillStyle = "#6b542c";
    ctx.arc(x + rollerShift, beltY + 34, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#d4a24c";
    ctx.stroke();
  }

  // strike zone
  const zoneW = ZONE_HALF * 2 * scale * 1.15;
  ctx.fillStyle = "rgba(34,229,138,0.12)";
  ctx.fillRect(centerX - zoneW / 2, beltY - 46, zoneW, 78);
  ctx.strokeStyle = "#22e58a";
  ctx.lineWidth = 2;
  ctx.strokeRect(centerX - zoneW / 2, beltY - 46, zoneW, 78);
  ctx.fillStyle = "#22e58a";
  ctx.font = "11px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("STRIKE ZONE", centerX, beltY + 52);

  // scrap chute
  ctx.fillStyle = "#3a1614";
  ctx.beginPath();
  ctx.moveTo(w * 0.08, beltY + 30);
  ctx.lineTo(w * 0.22, beltY + 30);
  ctx.lineTo(w * 0.16, h * 0.96);
  ctx.lineTo(w * 0.02, h * 0.96);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#ef4444";
  ctx.stroke();
  ctx.fillStyle = "#ef4444";
  ctx.fillText("SCRAP", w * 0.11, beltY + 58);

  // blanks
  const shift = state.shift;
  let zoneLabel = "STRIKE ZONE CLEAR";
  if (shift) {
    const replay = currentReplay();
    const outcomeById = new Map();
    for (const ev of replay.events) if (ev.id) outcomeById.set(ev.id, ev.outcome);
    for (const blank of shift.blanks) {
      const u = blankOffset(shift, state.prefix, blank.arrivalTick, state.tick);
      const x = centerX + u * scale * 1.15;
      if (x < -40 || x > w + 40) continue;
      const outcome = outcomeById.get(blank.id);
      if (outcome === "reject" || outcome === "waste") continue;
      let y = beltY;
      if (outcome === "mint") y = beltY - 8;
      drawCoin(x, y, 30 * scale, blank.kind, outcome);
      if (Math.abs(u) <= ZONE_HALF && !outcome) {
        zoneLabel = blank.kind === "gold" ? "GOLD IN ZONE · STRIKE" : "COUNTERFEIT IN ZONE · REJECT";
      }
    }
  }
  $("zone-line").textContent = zoneLabel;

  // hydraulic press: brass columns and a ram that reaches the strike zone
  const ramDrop = state.ram * 28;
  const dieBottom = beltY - 58 + ramDrop;
  ctx.fillStyle = "#2c2418";
  ctx.fillRect(centerX - 78, 10, 156, 26);
  ctx.strokeStyle = "#d4a24c";
  ctx.lineWidth = 2;
  ctx.strokeRect(centerX - 78, 10, 156, 26);
  ctx.fillStyle = "#8a6a32";
  ctx.fillRect(centerX - 70, 36, 12, Math.max(20, dieBottom - 70));
  ctx.fillRect(centerX + 58, 36, 12, Math.max(20, dieBottom - 70));
  ctx.strokeStyle = "#d4a24c";
  ctx.strokeRect(centerX - 70, 36, 12, Math.max(20, dieBottom - 70));
  ctx.strokeRect(centerX + 58, 36, 12, Math.max(20, dieBottom - 70));
  ctx.fillStyle = "#c9963e";
  ctx.fillRect(centerX - 18, 36, 36, Math.max(24, dieBottom - 58));
  ctx.fillStyle = "#eab308";
  ctx.fillRect(centerX - 46, dieBottom - 28, 92, 28);
  ctx.strokeStyle = "#8a6414";
  ctx.strokeRect(centerX - 46, dieBottom - 28, 92, 28);
  ctx.fillStyle = "#1a1408";
  ctx.font = "bold 14px Georgia";
  ctx.textAlign = "center";
  ctx.fillText("$LLAMA", centerX, dieBottom - 9);
  ctx.fillStyle = "#d4a24c";
  ctx.font = "10px ui-monospace, monospace";
  ctx.fillText("HYDRAULIC DIE", centerX, 27);

  if (state.flash > 0) {
    ctx.fillStyle = state.flashColor;
    ctx.globalAlpha = state.flash * 0.18;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }


}

function loop(ts) {
  if (!state.lastTs) state.lastTs = ts;
  const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.running && !state.finished) {
    state.acc += dt;
    const step = 1 / TICK_HZ;
    while (state.acc >= step) {
      state.tick += 1;
      state.acc -= step;
    }
    const replay = currentReplay();
    updateHud(replay);
    maybeFinish(replay);
  }
  state.ram = Math.max(0, state.ram - dt * 3.2);
  state.flash = Math.max(0, state.flash - dt * 2.4);
  state.chute = Math.max(0, state.chute - dt * 2);
  draw();
  requestAnimationFrame(loop);
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((btn) => btn.classList.toggle("active", btn.dataset.mode === mode));
  if (mode === "daily") $("daily-date").textContent = "UTC " + state.date;
  setShift(localShift());
}

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});
$("btn-strike").addEventListener("click", () => act("strike"));
$("btn-reject").addEventListener("click", () => act("reject"));
$("btn-start").addEventListener("click", () => {
  if (state.finished || state.running) setShift(localShift());
  else startRun();
});
canvas.addEventListener("pointerdown", (ev) => {
  if (ev.button === 2) return;
  act("strike");
});
canvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  act("reject");
});
window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space") {
    ev.preventDefault();
    act("strike");
  } else if (ev.key === "x" || ev.key === "X") {
    act("reject");
  } else if (ev.key === "Enter") {
    if (!state.running) startRun();
  }
});
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); } catch { /* clipboard may be blocked */ }
  $("btn-share").textContent = "COPIED";
  setTimeout(() => { $("btn-share").textContent = "COPY TICKER CARD"; }, 900);
});

window.__FORGE_SMOKE__ = async () => {
  const shift = getCampaignShift(1);
  const replay = replayShift(shift, oracleActions(shift));
  setMode("campaign");
  startRun();
  act("strike");
  const daily = getDailyShift(state.date);
  const card = buildDailyShareCard(state.date, replayShift(daily, oracleActions(daily)), 1);
  return {
    ok: replay.passed === true && card.includes("Fictional Arcade Points") && card.includes("$LLAMA"),
    minted: replay.minted,
    score: replay.score,
    disclaimer: DISCLAIMER
  };
};

$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
setShift(getCampaignShift(1));
refreshRevision();
requestAnimationFrame(loop);
window.addEventListener("resize", draw);
