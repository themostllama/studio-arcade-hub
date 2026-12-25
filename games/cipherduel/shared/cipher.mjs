// CipherDuel isomorphic rules engine (runs in Node and the browser via /shared/cipher.mjs).
// Zero dependencies. 4-slot codes drawn from 6 machined hardware glyphs, duplicates allowed.

export const CODE_LEN = 4;
export const GLYPH_COUNT = 6;
export const MAX_GUESSES = 10;
export const GLYPHS = [
  { id: 0, name: "BOLT", short: "BLT" },
  { id: 1, name: "STAR", short: "STR" },
  { id: 2, name: "HEX", short: "HEX" },
  { id: 3, name: "WAVE", short: "WAV" },
  { id: 4, name: "CROSS", short: "CRS" },
  { id: 5, name: "RING", short: "RNG" }
];

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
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

export function isDateKey(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function utcDateKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function isValidCode(code) {
  return Array.isArray(code) && code.length === CODE_LEN && code.every((g) => Number.isInteger(g) && g >= 0 && g < GLYPH_COUNT);
}

export function randomCode(rng) {
  const out = [];
  for (let i = 0; i < CODE_LEN; i++) out.push(Math.floor(rng() * GLYPH_COUNT));
  return out;
}

/** UTC-seeded Daily Cipher code. */
export function dailyCode(dateKey) {
  if (!isDateKey(dateKey)) throw new Error("Invalid date key");
  return randomCode(mulberry32(hashString("cipherduel::daily::" + dateKey)));
}

export function seededCode(seed) {
  return randomCode(mulberry32(hashString("cipherduel::seed::" + String(seed))));
}

/**
 * Mastermind peg scoring with correct duplicate handling.
 * exact = same glyph in the same slot; near = same glyph in a different slot.
 */
export function scoreGuess(secret, guess) {
  if (!isValidCode(secret) || !isValidCode(guess)) throw new Error("Codes must be 4 glyphs numbered 0-5");
  let exact = 0;
  const sCount = new Array(GLYPH_COUNT).fill(0);
  const gCount = new Array(GLYPH_COUNT).fill(0);
  for (let i = 0; i < CODE_LEN; i++) {
    if (secret[i] === guess[i]) exact++;
    else {
      sCount[secret[i]]++;
      gCount[guess[i]]++;
    }
  }
  let near = 0;
  for (let g = 0; g < GLYPH_COUNT; g++) near += Math.min(sCount[g], gCount[g]);
  return { exact, near, solved: exact === CODE_LEN };
}

/** Feedback LEDs as an ordered 4-slot strip: emerald exacts, amber nears, then dark misses. */
export function feedbackPegs(score) {
  const pegs = [];
  for (let i = 0; i < score.exact; i++) pegs.push("exact");
  for (let i = 0; i < score.near; i++) pegs.push("near");
  while (pegs.length < CODE_LEN) pegs.push("miss");
  return pegs;
}

/** Static Jammer: hides one LED (the rightmost lit LED, else the last slot) for that one probe. */
export function jamPegs(pegs) {
  const out = pegs.slice();
  let idx = -1;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i] !== "miss") { idx = i; break; }
  }
  if (idx < 0) idx = out.length - 1;
  out[idx] = "hidden";
  return { pegs: out, hiddenIndex: idx };
}

export function pegKey(pegs) {
  return pegs.join(",");
}

let ALL = null;
export function allCodes() {
  if (ALL) return ALL;
  ALL = [];
  for (let n = 0; n < GLYPH_COUNT ** CODE_LEN; n++) {
    let x = n;
    const c = new Array(CODE_LEN);
    for (let i = CODE_LEN - 1; i >= 0; i--) { c[i] = x % GLYPH_COUNT; x = Math.floor(x / GLYPH_COUNT); }
    ALL.push(c);
  }
  return ALL;
}

/**
 * Deduction Bot (Knuth-style minimax over the consistent candidate set).
 * history: [{ guess, pegs }] where pegs may contain "hidden" when the bot was jammed.
 */
export function filterCandidates(candidates, entry) {
  const observed = pegKey(entry.pegs);
  const jammed = entry.pegs.includes("hidden");
  return candidates.filter((c) => {
    const truth = feedbackPegs(scoreGuess(c, entry.guess));
    const shown = jammed ? jamPegs(truth).pegs : truth;
    return pegKey(shown) === observed;
  });
}

export function createBot(seed = "bot") {
  const rng = mulberry32(hashString("cipherduel::bot::" + seed));
  let candidates = allCodes().slice();
  const history = [];
  return {
    get candidates() { return candidates; },
    get history() { return history; },
    observe(guess, pegs) {
      history.push({ guess: guess.slice(), pegs: pegs.slice() });
      candidates = filterCandidates(candidates, { guess, pegs });
      return candidates.length;
    },
    nextGuess() {
      if (history.length === 0) return [0, 0, 1, 1];
      if (candidates.length <= 2) return candidates[0].slice();
      // Knuth-style minimax, but only re-rank once the candidate set is small; earlier turns
      // use a deterministic stride pick so bot turns stay instant in the browser.
      if (candidates.length > 24) {
        const idx = Math.floor(rng() * candidates.length);
        return candidates[idx].slice();
      }
      const pool = candidates;
      let best = null;
      let bestScore = Infinity;
      const candSet = new Set(candidates.map((c) => c.join("")));
      for (const g of pool) {
        const buckets = new Map();
        for (const c of candidates) {
          const k = pegKey(feedbackPegs(scoreGuess(c, g)));
          buckets.set(k, (buckets.get(k) || 0) + 1);
        }
        let worst = 0;
        for (const v of buckets.values()) worst = Math.max(worst, v);
        const tie = candSet.has(g.join("")) ? 0 : 1;
        const score = worst * 2 + tie;
        if (score < bestScore) { bestScore = score; best = g; }
      }
      return best.slice();
    }
  };
}

/** Deterministic solver used by verification: returns guesses needed to crack code. */
export function solveCode(secret, maxGuesses = MAX_GUESSES) {
  const bot = createBot("solver");
  for (let n = 1; n <= maxGuesses; n++) {
    const g = bot.nextGuess();
    const s = scoreGuess(secret, g);
    if (s.solved) return { solved: true, guesses: n };
    bot.observe(g, feedbackPegs(s));
    if (bot.candidates.length === 0) return { solved: false, guesses: n, reason: "contradiction" };
  }
  return { solved: false, guesses: maxGuesses };
}

/**
 * Decide a head-to-head race.
 * a/b: { solvedAt: number|null, guesses: number, done: boolean }
 * Returns null while the race is still live, else { winner: "a"|"b"|"draw", reason }.
 */
export function judgeRace(a, b) {
  const aSolved = Number.isInteger(a.solvedAt);
  const bSolved = Number.isInteger(b.solvedAt);
  if (aSolved && bSolved) {
    if (a.solvedAt === b.solvedAt) return { winner: "draw", reason: "Both cracked in " + a.solvedAt };
    return a.solvedAt < b.solvedAt ? { winner: "a", reason: "Cracked in fewer probes" } : { winner: "b", reason: "Cracked in fewer probes" };
  }
  if (aSolved) {
    // b still gets to match a's probe count
    if (b.guesses >= a.solvedAt || b.done) return { winner: "a", reason: "First to crack" };
    return null;
  }
  if (bSolved) {
    if (a.guesses >= b.solvedAt || a.done) return { winner: "b", reason: "First to crack" };
    return null;
  }
  if (a.done && b.done) return { winner: "draw", reason: "Neither console cracked the code" };
  return null;
}

/** Spoiler-free peg-grid share card. rows: [{ pegs, jammed }] */
export function shareCard({ title, rows, solved, streak = null }) {
  const lines = [title + "  " + (solved ? rows.length + "/" + MAX_GUESSES : "X/" + MAX_GUESSES)];
  for (const r of rows) {
    lines.push(r.pegs.map((p) => (p === "exact" ? "🟩" : p === "near" ? "🟨" : p === "hidden" ? "⬛" : "⬜")).join("") + (r.jammed ? " ⚡" : ""));
  }
  if (streak) lines.push("Streak " + streak);
  lines.push("cipherduel · spy-console code race");
  return lines.join("\n");
}
