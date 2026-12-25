// WordForge — isomorphic letterpress word-anvil engine (zero dependencies).
// Runs in Node (tests, server, verify) and in the browser (served at /shared/wordforge.mjs).

export const TRAY_SIZE = 12;
export const ROUND_SECONDS = 90;
export const MIN_WORD = 3;
export const COMBO_WINDOW_MS = 6000;
export const MAX_COMBO_MULT = 5;
export const ENDLESS_TIME_CAP = 120;
// Total seconds a run can earn back from combo bonuses (keeps every run finite).
export const BONUS_BUDGET_S = Object.freeze({ campaign: 15, daily: 15, endless: 30 });
export const DICTIONARY_NOTE = "Offline English dictionary: common words from the public-domain ENABLE list filtered by frequency.";

export const LETTER_VALUES = Object.freeze({
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1, m: 3,
  n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8, y: 4, z: 10
});

const BAG = (
  "eeeeeeeeeeeeaaaaaaaaaiiiiiiiiioooooooonnnnnnrrrrrrttttttllllssssuuuuddddgggbbccmmppffhhvvwwyykjxqz"
).split("");

export const CAMPAIGN = Object.freeze([
  { tier: 1, name: "Apprentice Case", goal: 400, hot2: 1, hot3: 0, minLen: 3, brief: "Learn the tray. Forge any 3+ letter words." },
  { tier: 2, name: "Composing Stick", goal: 600, hot2: 2, hot3: 0, minLen: 3, brief: "Two vermilion 2x hot letters ride the tray." },
  { tier: 3, name: "Ink Roller", goal: 800, hot2: 2, hot3: 1, minLen: 3, brief: "A 3x hot letter joins the chase." },
  { tier: 4, name: "Quoin Lock", goal: 1000, hot2: 2, hot3: 1, minLen: 3, brief: "Longer words and hot letters pay the rent." },
  { tier: 5, name: "Iron Platen", goal: 1200, hot2: 3, hot3: 1, minLen: 4, brief: "Four-letter minimum. Chain combos to keep ink flowing." },
  { tier: 6, name: "Master Press", goal: 1400, hot2: 3, hot3: 1, minLen: 4, brief: "The master run: four-letter minimum, high quota." }
]);

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function addDaysUtc(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

// ---------- Lexicon ----------
export function buildLexicon(text) {
  const words = new Set();
  const prefixes = new Set();
  for (const raw of String(text).split(/\r?\n/)) {
    const w = raw.trim().toLowerCase();
    if (!/^[a-z]{3,12}$/.test(w)) continue;
    words.add(w);
    for (let i = 1; i < w.length; i++) prefixes.add(w.slice(0, i));
  }
  return { words, prefixes, size: words.size };
}

export function isWord(lex, word) {
  return lex.words.has(String(word || "").toLowerCase());
}

export function findWords(trayLetters, lex, minLen = MIN_WORD) {
  const letters = trayLetters.map((t) => (typeof t === "string" ? t : t.letter).toLowerCase());
  const found = new Set();
  const used = new Array(letters.length).fill(false);
  const walk = (prefix) => {
    for (let i = 0; i < letters.length; i++) {
      if (used[i]) continue;
      const next = prefix + letters[i];
      const isWordHit = next.length >= minLen && lex.words.has(next);
      const canExtend = next.length < letters.length && lex.prefixes.has(next);
      if (!isWordHit && !canExtend) continue;
      if (isWordHit) found.add(next);
      if (canExtend) {
        used[i] = true;
        walk(next);
        used[i] = false;
      }
    }
  };
  walk("");
  return [...found].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
}

export function assignTiles(tray, word) {
  const w = String(word).toLowerCase();
  const taken = new Set();
  const picks = [];
  for (const ch of w) {
    let best = -1;
    for (let i = 0; i < tray.length; i++) {
      if (taken.has(i) || tray[i].letter !== ch) continue;
      if (best === -1 || tray[i].mult > tray[best].mult) best = i;
    }
    if (best === -1) return null;
    taken.add(best);
    picks.push(best);
  }
  return picks;
}

export function canSpell(tray, word) {
  return assignTiles(tray, word) !== null;
}

// ---------- Scoring ----------
export function lengthBonus(len) {
  if (len >= 8) return 60;
  if (len === 7) return 40;
  if (len === 6) return 25;
  if (len === 5) return 12;
  return 0;
}

export function comboMultiplier(combo) {
  return Math.min(MAX_COMBO_MULT, Math.max(1, combo));
}

export function comboTimeBonus(combo) {
  if (combo >= 5) return 3;
  if (combo === 4) return 2;
  if (combo === 3) return 2;
  if (combo === 2) return 1;
  return 0;
}

export function scoreTiles(tiles, combo = 1) {
  let base = 0;
  let hotUsed = 0;
  for (const t of tiles) {
    base += (LETTER_VALUES[t.letter] || 0) * (t.mult || 1);
    if ((t.mult || 1) > 1) hotUsed++;
  }
  const len = tiles.length;
  const mult = comboMultiplier(combo);
  const points = Math.round((base + lengthBonus(len)) * mult);
  return { base, len, mult, points, hotUsed, lengthBonus: lengthBonus(len) };
}

// ---------- Tray generation ----------
function drawLetter(rng) {
  return BAG[Math.floor(rng() * BAG.length)];
}

function countVowels(tray) {
  return tray.filter((t) => "aeiou".includes(t.letter)).length;
}

export function applyHotTiles(tray, rng, hot2, hot3) {
  for (const t of tray) t.mult = 1;
  const idx = tray.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  let k = 0;
  for (let n = 0; n < hot3 && k < idx.length; n++, k++) tray[idx[k]].mult = 3;
  for (let n = 0; n < hot2 && k < idx.length; n++, k++) tray[idx[k]].mult = 2;
  return tray;
}

function rebalanceVowels(tray, rng) {
  let guard = 0;
  while (countVowels(tray) < 4 && guard++ < 40) {
    const ci = tray.findIndex((t) => !"aeiou".includes(t.letter));
    tray[ci].letter = "aeiou"[Math.floor(rng() * 5)];
  }
  while (countVowels(tray) > 6 && guard++ < 80) {
    const vi = tray.findIndex((t) => "aeiou".includes(t.letter));
    tray[vi].letter = "tnrslcdpmhgbfwy"[Math.floor(rng() * 15)];
  }
}

export function makeTray(rng, lex, rules) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const tray = [];
    for (let i = 0; i < TRAY_SIZE; i++) tray.push({ letter: drawLetter(rng), mult: 1 });
    rebalanceVowels(tray, rng);
    const words = findWords(tray, lex, rules.minLen);
    const longOnes = words.filter((w) => w.length >= Math.max(5, rules.minLen + 1));
    if (words.length >= 12 && longOnes.length >= 2) {
      applyHotTiles(tray, rng, rules.hot2, rules.hot3);
      return tray;
    }
  }
  const tray = "printersaloe".split("").map((letter) => ({ letter, mult: 1 }));
  applyHotTiles(tray, rng, rules.hot2, rules.hot3);
  return tray;
}

// ---------- Run rules ----------
export function rulesFor(mode, tier = 1) {
  if (mode === "campaign") {
    const c = CAMPAIGN.find((x) => x.tier === Number(tier)) || CAMPAIGN[0];
    return { mode: "campaign", tier: c.tier, name: c.name, goal: c.goal, hot2: c.hot2, hot3: c.hot3, minLen: c.minLen, brief: c.brief, timeCap: ROUND_SECONDS };
  }
  if (mode === "daily") {
    return { mode: "daily", tier: 0, name: "Daily Anvil", goal: 700, hot2: 2, hot3: 1, minLen: 3, brief: "One shared UTC anvil per day.", timeCap: ROUND_SECONDS };
  }
  return { mode: "endless", tier: 0, name: "Endless Press", goal: 0, hot2: 2, hot3: 1, minLen: 3, brief: "Combo time bonuses can stretch the clock to 120s.", timeCap: ENDLESS_TIME_CAP };
}

export function seedFor(mode, { tier = 1, date = utcDateKey(), nonce = "0" } = {}) {
  if (mode === "campaign") return "wordforge-press-" + (CAMPAIGN.find((x) => x.tier === Number(tier)) || CAMPAIGN[0]).tier;
  if (mode === "daily") return "wordforge-anvil-" + date;
  return "wordforge-endless-" + nonce;
}

export function createRun({ mode = "campaign", tier = 1, date = utcDateKey(), nonce = "0", lex }) {
  const rules = rulesFor(mode, tier);
  const seed = seedFor(mode, { tier, date, nonce });
  const rng = mulberry32(hashString(seed));
  const tray = makeTray(rng, lex, rules);
  return {
    mode: rules.mode,
    tier: rules.tier,
    date: rules.mode === "daily" ? date : null,
    seed,
    rules,
    rng,
    lex,
    tray,
    selected: [],
    score: 0,
    words: [],
    usedWords: [],
    combo: 0,
    bestCombo: 0,
    lastForgeMs: null,
    elapsedMs: 0,
    timeLeftMs: ROUND_SECONDS * 1000,
    timeBonusMs: 0,
    bonusBudgetMs: (BONUS_BUDGET_S[rules.mode] || 15) * 1000,
    hotHits: 0,
    rejected: 0,
    status: "ready",
    over: false
  };
}

export function currentWord(run) {
  return run.selected.map((i) => run.tray[i].letter).join("");
}

export function selectTile(run, index) {
  if (run.over) return { ok: false, reason: "over" };
  if (!Number.isInteger(index) || index < 0 || index >= run.tray.length) return { ok: false, reason: "range" };
  if (run.selected.includes(index)) return { ok: false, reason: "used" };
  if (run.status === "ready") run.status = "playing";
  run.selected.push(index);
  return { ok: true, word: currentWord(run) };
}

export function typeLetter(run, ch) {
  const letter = String(ch || "").toLowerCase();
  if (!/^[a-z]$/.test(letter)) return { ok: false, reason: "not-letter" };
  let pick = -1;
  for (let i = 0; i < run.tray.length; i++) {
    if (run.tray[i].letter !== letter || run.selected.includes(i)) continue;
    if (pick === -1 || run.tray[i].mult > run.tray[pick].mult) pick = i;
  }
  if (pick === -1) return { ok: false, reason: "unavailable", letter };
  return selectTile(run, pick);
}

export function backspace(run) {
  if (!run.selected.length) return { ok: false };
  run.selected.pop();
  return { ok: true, word: currentWord(run) };
}

export function clearSelection(run) {
  run.selected = [];
  return { ok: true };
}

export function unselectAt(run, pos) {
  if (pos < 0 || pos >= run.selected.length) return { ok: false };
  run.selected.splice(pos, 1);
  return { ok: true, word: currentWord(run) };
}

export function liveCombo(run) {
  if (run.lastForgeMs === null) return 1;
  return run.elapsedMs - run.lastForgeMs <= COMBO_WINDOW_MS ? run.combo + 1 : 1;
}

export function comboWindowLeftMs(run) {
  if (run.lastForgeMs === null || run.combo < 1) return 0;
  return Math.max(0, COMBO_WINDOW_MS - (run.elapsedMs - run.lastForgeMs));
}

function refill(run, indices) {
  const lex = run.lex;
  for (const i of indices) run.tray[i] = { letter: drawLetter(run.rng), mult: 1 };
  rebalanceVowels(run.tray, run.rng);
  let guard = 0;
  while (lex && findWords(run.tray, lex, run.rules.minLen).length < 8 && guard++ < 12) {
    for (let i = 0; i < TRAY_SIZE; i++) run.tray[i] = { letter: drawLetter(run.rng), mult: 1 };
    rebalanceVowels(run.tray, run.rng);
  }
  applyHotTiles(run.tray, run.rng, run.rules.hot2, run.rules.hot3);
}

export function submitWord(run, lex) {
  if (lex) run.lex = lex;
  lex = run.lex;
  if (run.over) return { ok: false, reason: "over" };
  const word = currentWord(run);
  if (word.length < run.rules.minLen) {
    run.rejected++;
    return { ok: false, reason: "short", word, minLen: run.rules.minLen };
  }
  if (run.usedWords.includes(word)) {
    run.rejected++;
    return { ok: false, reason: "repeat", word };
  }
  if (!isWord(lex, word)) {
    run.rejected++;
    return { ok: false, reason: "unknown", word };
  }
  if (run.status === "ready") run.status = "playing";
  const combo = liveCombo(run);
  const tiles = run.selected.map((i) => run.tray[i]);
  const s = scoreTiles(tiles, combo);
  const bonusSec = comboTimeBonus(combo);
  run.score += s.points;
  run.combo = combo;
  run.bestCombo = Math.max(run.bestCombo, combo);
  run.lastForgeMs = run.elapsedMs;
  run.hotHits += s.hotUsed;
  run.words.push({ word, points: s.points, combo, hotUsed: s.hotUsed, len: word.length });
  run.usedWords.push(word);
  let addedMs = 0;
  if (bonusSec > 0) {
    const before = run.timeLeftMs;
    const budgetLeft = Math.max(0, run.bonusBudgetMs - run.timeBonusMs);
    run.timeLeftMs = Math.min(run.rules.timeCap * 1000, run.timeLeftMs + Math.min(bonusSec * 1000, budgetLeft));
    addedMs = run.timeLeftMs - before;
    run.timeBonusMs += addedMs;
  }
  const used = [...run.selected];
  run.selected = [];
  refill(run, used);
  const goalMet = run.rules.goal > 0 && run.score >= run.rules.goal;
  return { ok: true, word, points: s.points, combo, hotUsed: s.hotUsed, bonusSec, addedMs, goalMet };
}

export function tick(run, dtMs) {
  if (run.over || run.status !== "playing") return { ended: run.over };
  const dt = Math.max(0, dtMs);
  run.elapsedMs += dt;
  run.timeLeftMs = Math.max(0, run.timeLeftMs - dt);
  if (run.lastForgeMs !== null && run.elapsedMs - run.lastForgeMs > COMBO_WINDOW_MS) run.combo = 0;
  if (run.timeLeftMs <= 0) {
    run.over = true;
    run.status = "over";
    run.selected = [];
    return { ended: true };
  }
  return { ended: false };
}

export function starsFor(run) {
  const goal = run.rules.goal;
  if (run.mode === "endless") {
    if (run.score >= 2400) return 3;
    if (run.score >= 1500) return 2;
    return run.score >= 700 ? 1 : 0;
  }
  if (run.score >= goal * 2.2) return 3;
  if (run.score >= goal * 1.5) return 2;
  return run.score >= goal ? 1 : 0;
}

export function buildShareCard(run) {
  const stars = starsFor(run);
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const blocks = run.words.slice(-12).map((w) => (w.hotUsed ? "🟥" : w.combo >= 3 ? "🟧" : "🟨")).join("");
  const head = run.mode === "daily"
    ? "WORDFORGE · DAILY ANVIL " + run.date
    : run.mode === "campaign"
      ? "WORDFORGE · PRESS " + run.tier + " " + run.rules.name.toUpperCase()
      : "WORDFORGE · ENDLESS PRESS";
  const goalLine = run.rules.goal > 0 ? " · GOAL " + run.rules.goal : "";
  return [
    head,
    "SCORE " + run.score + goalLine + " " + starStr,
    "WORDS " + run.words.length + " · BEST COMBO ×" + run.bestCombo + " · HOT HITS " + run.hotHits,
    blocks || "▫",
    "Letterpress word-anvil · 90 seconds"
  ].join("\n");
}

// Greedy bot: every paceMs, forge the candidate with the best points (keeping combos alive).
export function simulateBot(run, lex, { paceMs = 4000, maxSteps = 200 } = {}) {
  run.lex = lex;
  run.status = "playing";
  const log = [];
  let steps = 0;
  while (!run.over && steps++ < maxSteps) {
    tick(run, paceMs);
    if (run.over) break;
    const candidates = findWords(run.tray, lex, run.rules.minLen).filter((w) => !run.usedWords.includes(w));
    let best = null;
    const combo = liveCombo(run);
    for (const w of candidates) {
      const picks = assignTiles(run.tray, w);
      if (!picks) continue;
      const s = scoreTiles(picks.map((i) => run.tray[i]), combo);
      if (!best || s.points > best.points) best = { w, picks, points: s.points };
    }
    if (!best) { log.push({ t: run.elapsedMs, word: null }); continue; }
    for (const i of best.picks) selectTile(run, i);
    const res = submitWord(run, lex);
    log.push({ t: run.elapsedMs, word: best.w, ok: res.ok, points: res.points, combo: res.combo, score: run.score });
  }
  return { score: run.score, words: run.words.length, bestCombo: run.bestCombo, stars: starsFor(run), log };
}

export function snapshot(run) {
  return {
    mode: run.mode, tier: run.tier, seed: run.seed, score: run.score,
    tray: run.tray.map((t) => t.letter + (t.mult > 1 ? "*" + t.mult : "")).join(" "),
    words: run.words.map((w) => w.word), timeLeftMs: run.timeLeftMs
  };
}
