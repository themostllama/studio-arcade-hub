// WordForge client — letterpress word-anvil arcade.
import {
  CAMPAIGN,
  COMBO_WINDOW_MS,
  LETTER_VALUES,
  assignTiles,
  backspace,
  buildLexicon,
  buildShareCard,
  clearSelection,
  comboWindowLeftMs,
  createRun,
  currentWord,
  findWords,
  liveCombo,
  selectTile,
  starsFor,
  submitWord,
  tick,
  typeLetter,
  unselectAt,
  utcDateKey
} from "./shared/wordforge.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "wordforge_muted", masterGain: 0.5 });
const LOCAL_KEY = "wordforge_local_v1";

const ui = {
  tray: $("tray"), stick: $("stick"), placeholder: $("stick-placeholder"),
  time: $("time-val"), timerFill: $("timer-fill"), score: $("score-val"),
  goalLabel: $("goal-label"), goal: $("goal-val"), goalFill: $("goal-fill"),
  combo: $("combo-val"), comboFill: $("combo-fill"), msg: $("press-msg"),
  tierList: $("tier-list"), ledger: $("ledger"), share: $("share-card"),
  leftLabel: $("left-label"), dailyPanel: $("daily-panel"), endlessPanel: $("endless-panel"),
  dailyDate: $("daily-date"), dailyGoal: $("daily-goal"), endlessBest: $("endless-best"),
  streak: $("streak"), mute: $("btn-mute"), flash: $("stamp-flash"),
  result: $("result"), resultTitle: $("result-title"), resultKicker: $("result-kicker"),
  resultStars: $("result-stars"), resultScore: $("result-score"), resultCard: $("result-card"),
  next: $("btn-next")
};

let lex = null;
let run = null;
let mode = "campaign";
let tier = 1;
let revision = 0;
let serverOk = true;
let lastTs = 0;
let freshIdx = new Set();
let submitted = false;
let progress = loadLocal();
let endlessNonce = String(Date.now() % 100000);

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { tiers: {}, daily: {}, endlessBest: 0, streak: 0 };
}
function saveLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(progress)); } catch {}
}

function todayUtc() { return utcDateKey(new Date()); }

function tierStars(t) { return (progress.tiers[t] && progress.tiers[t].stars) || 0; }
function tierUnlocked(t) { return t === 1 || tierStars(t - 1) >= 1 || tierStars(t) >= 1; }
function starText(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function fmtTime(ms) {
  const s = Math.ceil(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function newRun(opts = {}) {
  const date = todayUtc();
  if (mode === "endless" && opts.reroll) endlessNonce = String(Math.floor(Math.random() * 1e9));
  run = createRun({ mode, tier, date, nonce: endlessNonce, lex });
  freshIdx = new Set();
  submitted = false;
  ui.result.hidden = true;
  setMsg(introText(), "");
  renderAll();
}

function introText() {
  if (mode === "campaign") return "Press " + tier + " · " + run.rules.name + " — tap a letter to start the clock. " + run.rules.brief;
  if (mode === "daily") return "Daily Anvil " + run.date + " — goal " + run.rules.goal + ". Tap a letter to start.";
  return "Endless Press — combo bonuses can stretch the clock to 120s. Tap a letter to start.";
}

function setMsg(text, cls) {
  ui.msg.textContent = text;
  ui.msg.className = "press-msg" + (cls ? " " + cls : "");
}

function renderModes() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  ui.dailyPanel.hidden = mode !== "daily";
  ui.endlessPanel.hidden = mode !== "endless";
  ui.tierList.hidden = mode !== "campaign";
  ui.leftLabel.textContent = mode === "campaign" ? "PRESS CAMPAIGN · 6 TIERS" : mode === "daily" ? "DAILY ANVIL · UTC" : "ENDLESS PRESS";
  ui.dailyDate.textContent = todayUtc();
  ui.dailyGoal.textContent = "GOAL 700 · BEST " + ((progress.daily[todayUtc()] && progress.daily[todayUtc()].score) || 0);
  ui.endlessBest.textContent = "BEST " + (progress.endlessBest || 0);
  ui.streak.textContent = "STREAK " + (progress.streak || 0);
}

function renderTiers() {
  ui.tierList.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const unlocked = tierUnlocked(c.tier);
    b.className = "tier" + (c.tier === tier ? " active" : "") + (unlocked ? "" : " locked");
    b.dataset.tier = String(c.tier);
    b.setAttribute("aria-label", "Press " + c.tier + " " + c.name + (unlocked ? "" : " (locked)"));
    b.innerHTML = '<span class="tier-no">0' + c.tier + '</span><span class="tier-name">' + c.name +
      '<span class="tier-goal">GOAL ' + c.goal + (c.minLen > 3 ? " · " + c.minLen + "+ LETTERS" : "") + '</span></span><span class="tier-stars">' +
      (unlocked ? starText(tierStars(c.tier)) : "LOCK") + "</span>";
    b.addEventListener("click", () => {
      if (!unlocked) { setMsg("Press " + c.tier + " is locked — earn a star on Press " + (c.tier - 1) + " first.", "bad"); audio.play("alarm-buzz"); return; }
      tier = c.tier;
      newRun();
    });
    li.appendChild(b);
    ui.tierList.appendChild(li);
  }
}

function renderTray() {
  ui.tray.innerHTML = "";
  run.tray.forEach((t, i) => {
    const b = document.createElement("button");
    b.type = "button";
    const used = run.selected.includes(i);
    b.className = "tile" + (t.mult > 1 ? " hot" : "") + (t.mult === 3 ? " hot3" : "") + (used ? " used" : "") + (freshIdx.has(i) ? " fresh" : "");
    b.dataset.index = String(i);
    b.disabled = run.over;
    b.setAttribute("aria-label", t.letter.toUpperCase() + (t.mult > 1 ? " hot letter " + t.mult + "x" : "") + (used ? " (in composing stick)" : ""));
    b.innerHTML = (t.mult > 1 ? '<span class="hot-badge">' + t.mult + '×</span>' : "") +
      '<span class="glyph">' + t.letter + '</span><span class="pts">' + LETTER_VALUES[t.letter] + "</span>";
    b.addEventListener("click", () => onTile(i));
    ui.tray.appendChild(b);
  });
  freshIdx = new Set();
}

function renderStick() {
  ui.stick.querySelectorAll(".stick-tile").forEach((n) => n.remove());
  ui.placeholder.hidden = run.selected.length > 0;
  run.selected.forEach((idx, pos) => {
    const t = run.tray[idx];
    const s = document.createElement("button");
    s.type = "button";
    s.className = "stick-tile" + (t.mult > 1 ? " hot" : "");
    s.textContent = t.letter;
    s.title = "Remove letter";
    s.addEventListener("click", () => { unselectAt(run, pos); renderTray(); renderStick(); });
    ui.stick.appendChild(s);
  });
}

function renderGauges() {
  ui.time.textContent = fmtTime(run.timeLeftMs);
  const cap = run.rules.timeCap * 1000;
  ui.timerFill.style.width = Math.max(0, Math.min(100, (run.timeLeftMs / cap) * 100)) + "%";
  ui.time.parentElement.classList.toggle("low", run.timeLeftMs <= 15000 && run.status === "playing");
  ui.score.textContent = String(run.score);
  if (run.rules.goal > 0) {
    ui.goalLabel.textContent = "GOAL";
    ui.goal.textContent = String(run.rules.goal);
    ui.goalFill.style.width = Math.min(100, (run.score / run.rules.goal) * 100) + "%";
  } else {
    ui.goalLabel.textContent = "BEST";
    ui.goal.textContent = String(Math.max(progress.endlessBest || 0, run.score));
    ui.goalFill.style.width = Math.min(100, (run.score / 2400) * 100) + "%";
  }
  const live = run.combo > 0 && comboWindowLeftMs(run) > 0 ? liveCombo(run) : 1;
  ui.combo.textContent = "×" + Math.min(5, run.combo > 0 && comboWindowLeftMs(run) > 0 ? run.combo : 1);
  ui.comboFill.style.width = (comboWindowLeftMs(run) / COMBO_WINDOW_MS) * 100 + "%";
  void live;
}

function renderLedger() {
  ui.ledger.innerHTML = "";
  if (!run.words.length) {
    ui.ledger.innerHTML = '<li class="ledger-empty">No proofs pulled yet.</li>';
  } else {
    for (const w of run.words.slice(-9).reverse()) {
      const li = document.createElement("li");
      li.innerHTML = '<span class="lw' + (w.hotUsed ? " hot" : "") + '">' + w.word + '</span><span class="lc">×' + w.combo + (w.hotUsed ? " · HOT" : "") + '</span><span class="lp">+' + w.points + "</span>";
      ui.ledger.appendChild(li);
    }
  }
  renderBenchFooter();
  ui.share.textContent = run.words.length ? buildShareCard(run) : (mode === "daily" ? "Finish today's Daily Anvil to pull a share proof." : "Finish a run to pull a share proof.");
}

function renderBenchFooter() {
  const row = $("impression-row");
  if (!row) return;
  const last = run.words[run.words.length - 1];
  row.innerHTML = "";
  if (!last) {
    row.innerHTML = '<span class="imp-empty">Pull your first proof to see it pressed here.</span>';
    $("impression-meta").textContent = "COTTON RAG PAPER · IRON PLATEN";
  } else {
    for (const ch of last.word) {
      const d = document.createElement("span");
      d.className = "imp" + (last.hotUsed ? " hot" : "");
      d.textContent = ch;
      row.appendChild(d);
    }
    $("impression-meta").textContent = "+" + last.points + " · COMBO ×" + last.combo + (last.hotUsed ? " · HOT LETTERS " + last.hotUsed : "");
  }
  $("tally-words").textContent = String(run.words.length);
  $("tally-combo").textContent = "×" + Math.max(1, run.bestCombo);
  $("tally-hot").textContent = String(run.hotHits);
}

function renderAll() {
  renderModes();
  renderTiers();
  renderTray();
  renderStick();
  renderGauges();
  renderLedger();
}

function onTile(i) {
  if (run.over) return;
  audio.unlock();
  if (run.selected.includes(i)) {
    unselectAt(run, run.selected.indexOf(i));
  } else {
    selectTile(run, i);
    audio.play("hardware-click", { step: run.selected.length });
  }
  renderTray();
  renderStick();
}

function flash(text) {
  ui.flash.textContent = text;
  ui.flash.classList.remove("show");
  void ui.flash.offsetWidth;
  ui.flash.classList.add("show");
}

function forge() {
  if (run.over) return;
  audio.unlock();
  const before = new Set(run.selected);
  const res = submitWord(run, lex);
  if (!res.ok) {
    const w = (res.word || "").toUpperCase();
    if (res.reason === "short") setMsg((w ? w + " — " : "") + "needs at least " + res.minLen + " letters.", "bad");
    else if (res.reason === "repeat") setMsg(w + " was already printed this run.", "bad");
    else if (res.reason === "unknown") setMsg(w + " is not in the shop dictionary.", "bad");
    audio.play("alarm-buzz");
    ui.stick.classList.remove("shake");
    return;
  }
  freshIdx = before;
  let text = res.word.toUpperCase() + " forged for +" + res.points;
  if (res.combo > 1) text += " · COMBO ×" + res.combo;
  if (res.addedMs > 0) text += " · +" + Math.round(res.addedMs / 100) / 10 + "s";
  if (res.hotUsed) text += " · HOT ×" + res.hotUsed;
  setMsg(text, "good");
  flash(res.combo > 1 ? "+" + res.points + "  ×" + res.combo : "+" + res.points);
  audio.play(res.hotUsed ? "synth-chime" : "pentatonic-marimba", { step: res.combo });
  renderTray();
  renderStick();
  renderGauges();
  renderLedger();
}

async function finishRun() {
  if (submitted) return;
  submitted = true;
  const stars = starsFor(run);
  const card = buildShareCard(run);
  if (mode === "campaign") {
    const prev = progress.tiers[tier] || { stars: 0, score: 0 };
    progress.tiers[tier] = { stars: Math.max(prev.stars, stars), score: Math.max(prev.score, run.score) };
  } else if (mode === "daily") {
    const d = todayUtc();
    const prev = progress.daily[d] || { score: 0, stars: 0 };
    if (!progress.daily[d]) {
      const y = new Date(d + "T00:00:00Z"); y.setUTCDate(y.getUTCDate() - 1);
      const yk = y.toISOString().slice(0, 10);
      progress.streak = progress.daily[yk] ? (progress.streak || 0) + 1 : 1;
    }
    progress.daily[d] = { score: Math.max(prev.score, run.score), stars: Math.max(prev.stars, stars), card };
  } else {
    progress.endlessBest = Math.max(progress.endlessBest || 0, run.score);
  }
  saveLocal();
  const passed = mode === "campaign" ? stars >= 1 : true;
  ui.resultKicker.textContent = mode === "campaign" ? "PRESS " + tier + " · " + run.rules.name.toUpperCase() : mode === "daily" ? "DAILY ANVIL " + run.date : "ENDLESS PRESS";
  ui.resultTitle.textContent = mode === "campaign" ? (passed ? "QUOTA STAMPED" : "SHORT OF QUOTA") : "INK RAN DRY";
  ui.resultStars.textContent = starText(stars);
  ui.resultScore.textContent = String(run.score);
  ui.resultCard.textContent = card;
  ui.next.hidden = !(mode === "campaign" && passed && tier < 6);
  ui.result.hidden = false;
  ui.share.textContent = card;
  audio.play(stars ? "synth-chime" : "drop-d-pluck", { step: stars });
  renderAll();
  ui.result.hidden = false;
  await submitServer(stars, card);
}

async function submitServer(stars, card) {
  if (!serverOk) return;
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: revision, mode, tier, date: todayUtc(), score: run.score,
        words: run.words.length, bestCombo: run.bestCombo, timeMs: run.elapsedMs, shareCard: card, stars
      })
    });
    if (res.status === 409) {
      const boot = await (await fetch("/api/bootstrap")).json();
      revision = boot.revision;
      return;
    }
    if (res.ok) {
      const j = await res.json();
      revision = j.revision;
      if (j.state && j.state.streak) {
        progress.streak = Math.max(progress.streak || 0, j.state.streak.currentStreak || 0);
        saveLocal();
        ui.streak.textContent = "STREAK " + progress.streak;
      }
    }
  } catch { serverOk = false; }
}

function loop(ts) {
  if (!lastTs) lastTs = ts;
  const dt = Math.min(250, ts - lastTs);
  lastTs = ts;
  if (run && run.status === "playing" && !run.over) {
    const r = tick(run, dt);
    renderGauges();
    if (r.ended) finishRun();
  }
  requestAnimationFrame(loop);
}

async function copyShare() {
  const text = run.words.length ? buildShareCard(run) : "";
  if (!text) { setMsg("Forge at least one word before copying a share card.", "bad"); return; }
  try { await navigator.clipboard.writeText(text); setMsg("Share card copied.", "good"); }
  catch { setMsg("Share card ready in the proof panel.", ""); }
}

function bindUi() {
  document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    newRun();
  }));
  $("btn-forge").addEventListener("click", forge);
  $("btn-clear").addEventListener("click", () => { clearSelection(run); renderTray(); renderStick(); });
  $("btn-back").addEventListener("click", () => { backspace(run); renderTray(); renderStick(); });
  $("btn-new").addEventListener("click", () => newRun({ reroll: true }));
  $("btn-again").addEventListener("click", () => newRun({ reroll: true }));
  $("btn-next").addEventListener("click", () => { tier = Math.min(6, tier + 1); newRun(); });
  $("btn-share").addEventListener("click", copyShare);
  $("btn-copy2").addEventListener("click", copyShare);
  ui.mute.addEventListener("click", () => {
    const m = audio.toggleMute();
    ui.mute.textContent = m ? "SOUND OFF" : "SOUND ON";
    ui.mute.setAttribute("aria-pressed", String(m));
  });
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!run || run.over) return;
    if (e.key === "Enter") { e.preventDefault(); forge(); return; }
    if (e.key === "Backspace") { e.preventDefault(); backspace(run); renderTray(); renderStick(); return; }
    if (e.key === "Escape") { clearSelection(run); renderTray(); renderStick(); return; }
    if (/^[a-zA-Z]$/.test(e.key)) {
      const r = typeLetter(run, e.key);
      if (r.ok) audio.play("hardware-click", { step: run.selected.length });
      else setMsg("No " + e.key.toUpperCase() + " left in the tray.", "bad");
      renderTray();
      renderStick();
    }
  });
  window.addEventListener("pointerdown", () => audio.unlock(), { once: true });
}

async function syncServer() {
  try {
    const res = await fetch("/api/state");
    if (!res.ok) throw new Error("state");
    const j = await res.json();
    revision = j.revision || 0;
    for (const l of j.levels || []) {
      const m = /^press:(\d)$/.exec(l.levelId);
      if (m) {
        const prev = progress.tiers[m[1]] || { stars: 0, score: 0 };
        progress.tiers[m[1]] = { stars: Math.max(prev.stars, l.stars), score: Math.max(prev.score, l.bestScore) };
      }
    }
    for (const d of j.dailyRuns || []) {
      const prev = progress.daily[d.dateStr] || { score: 0, stars: 0 };
      progress.daily[d.dateStr] = { ...prev, score: Math.max(prev.score, d.score), stars: Math.max(prev.stars, d.stars) };
    }
    if (j.streak) progress.streak = Math.max(progress.streak || 0, j.streak.currentStreak || 0);
    for (const e of j.leaderboard || []) progress.endlessBest = Math.max(progress.endlessBest || 0, e.score || 0);
    saveLocal();
  } catch { serverOk = false; }
}

// Demo staging for screenshots: a mid-run Press 3 with proofs, combo, and hot letters.
function stageDemo() {
  mode = "campaign";
  tier = 3;
  run = createRun({ mode, tier, lex });
  run.status = "playing";
  const plan = [0, 2600, 2500, 2800, 2400];
  let forged = 0;
  for (let k = 0; k < plan.length; k++) {
    if (plan[k]) tick(run, plan[k]);
    const words = findWords(run.tray, lex, run.rules.minLen).filter((w) => !run.usedWords.includes(w));
    const pick = words.find((w) => w.length >= 5 && w.length <= 7 && assignTiles(run.tray, w).some((i) => run.tray[i].mult > 1)) || words.find((w) => w.length >= 5) || words[0];
    if (!pick) break;
    for (const i of assignTiles(run.tray, pick)) selectTile(run, i);
    if (submitWord(run, lex).ok) forged++;
  }
  tick(run, 1500);
  // Leave a partial word in the composing stick.
  const words = findWords(run.tray, lex, run.rules.minLen);
  const next = words.find((w) => w.length >= 5) || words[0];
  if (next) for (const i of assignTiles(run.tray, next).slice(0, 3)) selectTile(run, i);
  freshIdx = new Set();
  setMsg(run.words.length ? run.words[run.words.length - 1].word.toUpperCase() + " forged · COMBO ×" + run.combo + " — keep the chain hot!" : introText(), "good");
  renderAll();
  return { forged, score: run.score };
}

async function boot() {
  const dictText = await (await fetch("./dictionary.txt")).text();
  lex = buildLexicon(dictText);
  bindUi();
  await syncServer();
  newRun();
  requestAnimationFrame(loop);
  window.__WORDFORGE__ = {
    stageDemo,
    getRun: () => run,
    forgeWord: (w) => { clearSelection(run); for (const i of assignTiles(run.tray, w) || []) selectTile(run, i); forge(); },
    findWords: () => findWords(run.tray, lex, run.rules.minLen),
    setMode: (m, t) => { mode = m; if (t) tier = t; newRun(); }
  };
  window.__FORGE_SMOKE__ = () => {
    const before = run.score;
    const words = findWords(run.tray, lex, run.rules.minLen);
    if (!words.length) return { ok: false, reason: "no words on tray" };
    clearSelection(run);
    for (const i of assignTiles(run.tray, words[0])) selectTile(run, i);
    const res = submitWord(run, lex);
    renderAll();
    const tiles = document.querySelectorAll("#tray .tile").length;
    return { ok: Boolean(res.ok && run.score > before && tiles === 12 && lex.size > 10000), word: res.word, score: run.score, tiles, dictionary: lex.size };
  };
}

boot().catch((err) => {
  setMsg("Could not load the shop dictionary: " + err.message, "bad");
  console.error(err);
});
