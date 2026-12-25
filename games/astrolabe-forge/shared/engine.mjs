// Astrolabe Forge — pure, testable game engine (no DOM).
import {
  POLARITIES, MODALITIES, ELEMENTS, SIGNS, PLANETS, HOUSES, ASPECTS, WORLDS,
  POLARITY_SCENARIOS, MODALITY_SCENARIOS, ELEMENT_SCENARIOS, ELEMENT_INTERACTIONS,
  PLANET_SCENARIOS, HOUSE_SCENARIOS, ASPECT_SCENARIOS,
  deriveSign, explainSign, signByName,
} from "./curriculum.mjs";

export const STORAGE_KEY = "astrolabe-forge-progress-v1";
export const WORLD_COUNT = 6;
export const DAILY_ROUNDS = 10;
export const COMBO_SECONDS = 20; // gentle timer for World 6 / Daily

// ---------- RNG ----------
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

export function rngFromSeed(seed) {
  return mulberry32(typeof seed === "number" ? seed : hashString(seed));
}

export function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

function sampleOthers(pool, excludeFn, n, rng) {
  return shuffle(pool.filter((x) => !excludeFn(x)), rng).slice(0, n);
}

function choice(id, label, sub) { return sub ? { id, label, sub } : { id, label }; }

// ---------- Question generators ----------

function polarityChoices() {
  return [
    choice("active", "Active · Outward", "moves energy outward"),
    choice("receptive", "Receptive · Inward", "draws energy inward"),
  ];
}

export function generateWorld1(rng, count = WORLDS[0].rounds) {
  const scen = shuffle(POLARITY_SCENARIOS, rng);
  const signs = shuffle(SIGNS, rng);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 3 === 2) {
      const s = signs[(i / 3) | 0];
      const pol = POLARITIES[s.polarity];
      out.push({
        id: "w1-sign-" + s.name, world: 1, type: "sign-polarity",
        prompt: "Is " + s.name + " an Active or Receptive sign?",
        detail: s.name + " is a " + s.element + " sign.",
        choices: polarityChoices(), answer: s.polarity,
        clue: s.element + " is " + POLARITIES[ELEMENTS[s.element].polarity].name.toLowerCase() + " energy.",
        explain: s.name + " is " + s.element + ", and " + s.element + " is " + pol.name.toLowerCase() + " (" + pol.alt.toLowerCase() + "). So " + s.name + " " + pol.verb + ".",
        highlight: { sign: s.name, element: s.element, polarity: s.polarity },
      });
    } else {
      const sc = scen[i % scen.length];
      const pol = POLARITIES[sc.answer];
      out.push({
        id: "w1-scn-" + i + "-" + sc.text.slice(0, 12), world: 1, type: "scenario",
        prompt: "Does this moment move energy outward or draw it inward?",
        detail: sc.text,
        choices: polarityChoices(), answer: sc.answer,
        clue: sc.answer === "active" ? "Look for someone projecting, initiating, or reaching out." : "Look for someone absorbing, sensing, or turning inward.",
        explain: pol.name + " (" + pol.alt + ") energy " + pol.verb + ". " + pol.essence,
        highlight: { polarity: sc.answer },
      });
    }
  }
  return out;
}

function modalityChoices() {
  return Object.values(MODALITIES).map((m) => choice(m.name, m.name, m.verb));
}

export function generateWorld2(rng, count = WORLDS[1].rounds) {
  const scen = shuffle(MODALITY_SCENARIOS, rng);
  const signs = shuffle(SIGNS, rng);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 4 === 3) {
      const s = signs[i % signs.length];
      const mo = MODALITIES[s.modality];
      out.push({
        id: "w2-sign-" + s.name, world: 2, type: "sign-modality",
        prompt: "Which modality does " + s.name + " carry?",
        detail: s.name + " sits at position " + (s.index + 1) + " on the wheel.",
        choices: modalityChoices(), answer: s.modality,
        clue: "Modalities cycle Cardinal → Fixed → Mutable around the wheel, starting at Aries (Cardinal).",
        explain: s.name + " is " + s.modality + ": " + mo.essence,
        highlight: { sign: s.name, modality: s.modality },
      });
    } else {
      const sc = scen[i % scen.length];
      const mo = MODALITIES[sc.answer];
      out.push({
        id: "w2-scn-" + i, world: 2, type: "scenario",
        prompt: "Is this energy starting, sustaining, or transitioning?",
        detail: sc.text,
        choices: modalityChoices(), answer: sc.answer,
        clue: "Cardinal = spark/initiate · Fixed = hold/sustain · Mutable = adapt/bridge.",
        explain: mo.name + " (" + mo.verb + "). " + mo.essence,
        highlight: { modality: sc.answer },
      });
    }
  }
  return out;
}

function elementChoices() {
  return Object.values(ELEMENTS).map((e) => choice(e.name, e.name, e.gift));
}

export function generateWorld3(rng, count = WORLDS[2].rounds) {
  const scen = shuffle(ELEMENT_SCENARIOS, rng);
  const inter = shuffle(ELEMENT_INTERACTIONS, rng);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 4 === 3) {
      const it = inter[((i / 4) | 0) % inter.length];
      if (it.relation === "feed") {
        const feeder = it.a === "Air" ? "Air" : "Water";
        out.push({
          id: "w3-int-" + i, world: 3, type: "interaction",
          prompt: "Which element feeds and energizes " + (feeder === "Air" ? "Fire" : "Earth") + "?",
          detail: feeder === "Air" ? "Think of what fans a flame." : "Think of what helps soil grow.",
          choices: elementChoices(), answer: feeder,
          clue: feeder === "Air" ? "Wind fans flames." : "Rain nourishes soil.",
          explain: it.text, highlight: { element: feeder },
        });
      } else {
        const target = it.a;
        const opp = { Fire: "Water", Water: "Fire", Earth: "Air", Air: "Earth" }[target];
        out.push({
          id: "w3-int-" + i, world: 3, type: "interaction",
          prompt: "Which element most naturally challenges " + target + "?",
          detail: "Opposite temperaments create the most friction.",
          choices: elementChoices(), answer: opp,
          clue: target === "Fire" || target === "Water" ? "Hot action and deep feeling pull in different directions." : "The tangible and the abstract pull in different directions.",
          explain: it.text, highlight: { element: opp },
        });
      }
    } else if (i % 4 === 2) {
      const e = pick(Object.values(ELEMENTS), rng);
      const pol = POLARITIES[e.polarity];
      out.push({
        id: "w3-pol-" + i + "-" + e.name, world: 3, type: "element-polarity",
        prompt: "Is the element " + e.name + " Active (outward) or Receptive (inward)?",
        detail: e.name + ": " + e.gift + ".",
        choices: polarityChoices(), answer: e.polarity,
        clue: "Fire and Air express outward; Earth and Water draw inward.",
        explain: e.name + " is " + pol.name.toLowerCase() + ". " + e.essence,
        highlight: { element: e.name, polarity: e.polarity },
      });
    } else {
      const sc = scen[i % scen.length];
      const el = ELEMENTS[sc.answer];
      out.push({
        id: "w3-scn-" + i, world: 3, type: "scenario",
        prompt: "Which element is at work here?",
        detail: sc.text,
        choices: elementChoices(), answer: sc.answer,
        clue: "Fire = will/action · Earth = tangible/build · Air = ideas/connect · Water = feeling/depth.",
        explain: el.name + " (" + el.gift + "). " + el.essence,
        highlight: { element: sc.answer },
      });
    }
  }
  return out;
}

export function generateWorld4(rng, count = WORLDS[3].rounds) {
  const signs = shuffle(SIGNS, rng);
  // Every sign is forged at least once per run when count >= 12.
  // 8 forges guarantee every sign is derived on the wheel; the rest mix reverse + order puzzles.
  const types = shuffle(signs.map((_, i) => (i < 8 ? "forge" : i < 10 ? "reverse" : "next-sign")), rng);
  const out = [];
  for (let i = 0; i < count; i++) {
    const s = signs[i % signs.length];
    const type = count >= 12 ? types[i % signs.length] : ["forge", "reverse", "next-sign"][i % 3];
    if (type === "forge") {
      out.push({
        id: "w4-forge-" + s.name, world: 4, type: "forge",
        prompt: "Forge the sign: " + s.modality + " + " + s.element,
        detail: "Set the Modality ring and the Element ring, then lock the forge where they cross.",
        element: s.element, modality: s.modality,
        choices: SIGNS.map((x) => choice(x.name, x.name)), answer: s.name,
        clue: MODALITIES[s.modality].season + " " + seasonHint(s),
        explain: explainSign(s),
        highlight: { sign: s.name, element: s.element, modality: s.modality, polarity: s.polarity },
      });
    } else if (type === "reverse") {
      out.push({
        id: "w4-rev-" + s.name, world: 4, type: "reverse",
        prompt: "Which Element + Modality combine to make " + s.name + "?",
        detail: s.name + " is sign #" + (s.index + 1) + " on the wheel.",
        choices: reverseChoices(s, rng), answer: s.modality + "+" + s.element,
        clue: "Count around the wheel from Aries: modalities go Cardinal, Fixed, Mutable; elements go Fire, Earth, Air, Water.",
        explain: explainSign(s),
        highlight: { sign: s.name, element: s.element, modality: s.modality, polarity: s.polarity },
      });
    } else {
      const next = SIGNS[(s.index + 1) % 12];
      out.push({
        id: "w4-next-" + s.name, world: 4, type: "next-sign",
        prompt: "Which sign comes right after " + s.name + " on the zodiac wheel?",
        detail: "Use the pattern, not memory: modalities cycle Cardinal → Fixed → Mutable, elements cycle Fire → Earth → Air → Water.",
        choices: shuffle([next, ...sampleOthers(SIGNS, (x) => x.name === next.name || x.name === s.name, 3, rng)], rng).map((x) => choice(x.name, x.name)),
        answer: next.name,
        clue: s.name + " is " + s.modality + " " + s.element + ". Step the modality forward one and the element forward one.",
        explain: "After " + s.name + " (" + s.modality + " " + s.element + ") comes " + next.name + " (" + next.modality + " " + next.element + "). " + explainSign(next),
        highlight: { sign: next.name, from: s.name, element: next.element, modality: next.modality, polarity: next.polarity },
      });
    }
  }
  return out;
}

function reverseChoices(s, rng) {
  const combos = [];
  for (const m of Object.keys(MODALITIES)) for (const e of Object.keys(ELEMENTS)) {
    const c = m + "+" + e;
    if (c !== s.modality + "+" + s.element) combos.push(c);
  }
  const picks = [s.modality + "+" + s.element, ...shuffle(combos, rng).slice(0, 3)];
  return shuffle(picks, rng).map((c) => { const [m, e] = c.split("+"); return choice(c, m + " + " + e); });
}

function seasonHint(s) {
  const seasonByElementStart = { Cardinal: "opens", Fixed: "middle of", Mutable: "end of" };
  return "It is the " + s.modality.toLowerCase() + " " + s.element.toLowerCase() + " sign (" + seasonByElementStart[s.modality] + " its season).";
}

export function generateWorld5(rng, count = WORLDS[4].rounds) {
  const ps = shuffle(PLANET_SCENARIOS, rng);
  const hs = shuffle(HOUSE_SCENARIOS, rng);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 2 === 0) {
      const sc = ps[(i / 2) | 0];
      const p = PLANETS.find((x) => x.name === sc.answer);
      const others = sampleOthers(PLANETS, (x) => x.name === p.name, 3, rng);
      out.push({
        id: "w5-planet-" + p.name, world: 5, type: "planet",
        prompt: "Which actor (planet) is this?",
        detail: sc.text,
        choices: shuffle([p, ...others], rng).map((x) => choice(x.name, x.name, x.verb)),
        answer: p.name,
        clue: "This actor's key theme is " + p.key + ".",
        explain: p.name + " is the verb \u201C" + p.verb + "\u201D: " + p.role + ".",
        highlight: { planet: p.name },
      });
    } else {
      const sc = hs[((i - 1) / 2) | 0];
      const h = HOUSES.find((x) => x.num === sc.answer);
      const others = sampleOthers(HOUSES, (x) => x.num === h.num, 3, rng);
      out.push({
        id: "w5-house-" + h.num, world: 5, type: "house",
        prompt: "Which stage (house) of life is this?",
        detail: sc.text,
        choices: shuffle([h, ...others], rng).map((x) => choice(String(x.num), x.name, x.arena)),
        answer: String(h.num),
        clue: "Think about which area of life this belongs to: " + h.arena.split(" ")[0] + "\u2026",
        explain: h.name + " is the arena of " + h.arena + ": " + h.detail + ".",
        highlight: { house: h.num },
      });
    }
  }
  return out;
}

const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];

export function placementText(pl) {
  let t = pl.planet + " in " + pl.sign + " in the " + ORDINALS[pl.house];
  if (pl.aspect) t += ", " + pl.aspect.toLowerCase() + " " + pl.aspectTarget;
  return t;
}

/** Build the correct plain-English reading for a placement. */
export function readingFor(pl) {
  const p = PLANETS.find((x) => x.name === pl.planet);
  const s = signByName(pl.sign);
  const h = HOUSES.find((x) => x.num === pl.house);
  const el = ELEMENTS[s.element];
  const mo = MODALITIES[s.modality];
  let t = "The urge to " + p.verb + " (" + p.name + ") expresses itself in a " + s.modality.toLowerCase() + " " + s.element.toLowerCase() +
    " way (" + s.name + ": " + mo.verb + ", " + el.gift + "), played out in the arena of " + h.arena + " (" + h.name + ")";
  if (pl.aspect) {
    const a = ASPECTS.find((x) => x.name === pl.aspect);
    const tp = PLANETS.find((x) => x.name === pl.aspectTarget);
    t += ", while it and the urge to " + tp.verb + " (" + tp.name + ") " + a.phrase;
  }
  return t + ".";
}

function wrongReading(pl, rng, variant) {
  // Swap exactly one component so the reading is plausibly wrong.
  const alt = { ...pl };
  const which = variant % (pl.aspect ? 4 : 3);
  if (which === 0) alt.planet = pick(PLANETS.filter((x) => x.name !== pl.planet), rng).name;
  else if (which === 1) alt.sign = pick(SIGNS.filter((x) => x.name !== pl.sign), rng).name;
  else if (which === 2) alt.house = pick(HOUSES.filter((x) => x.num !== pl.house), rng).num;
  else {
    const others = ASPECTS.filter((x) => x.name !== pl.aspect);
    alt.aspect = pick(others, rng).name;
  }
  return readingFor(alt);
}

export function randomPlacement(rng, withAspect = true) {
  const planet = pick(PLANETS, rng).name;
  const sign = pick(SIGNS, rng).name;
  const house = pick(HOUSES, rng).num;
  const pl = { planet, sign, house };
  if (withAspect) {
    pl.aspect = pick(ASPECTS, rng).name;
    pl.aspectTarget = pick(PLANETS.filter((x) => x.name !== planet), rng).name;
  }
  return pl;
}

export function generateWorld6(rng, count = WORLDS[5].rounds) {
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 4 === 3) {
      const sc = ASPECT_SCENARIOS[i % ASPECT_SCENARIOS.length];
      const a = ASPECTS.find((x) => x.name === sc.answer);
      out.push({
        id: "w6-aspect-" + i, world: 6, type: "aspect",
        prompt: "Which aspect is described?",
        detail: sc.text,
        choices: shuffle(ASPECTS, rng).map((x) => choice(x.name, x.name, x.angle + "\u00B0 \u00B7 " + x.tone)),
        answer: a.name,
        clue: "Angles: conjunction 0\u00B0, sextile 60\u00B0, square 90\u00B0, trine 120\u00B0, opposition 180\u00B0.",
        explain: a.name + " (" + a.angle + "\u00B0): the two planets " + a.phrase + ".",
        highlight: { aspect: a.name }, timed: true,
      });
      continue;
    }
    const pl = randomPlacement(rng, i % 2 === 1 || i >= 4);
    const correct = readingFor(pl);
    const wrongs = [];
    let v = 0;
    while (wrongs.length < 2 && v < 30) {
      const w = wrongReading(pl, rng, v++);
      if (w !== correct && !wrongs.includes(w)) wrongs.push(w);
    }
    const s = signByName(pl.sign);
    const p = PLANETS.find((x) => x.name === pl.planet);
    const h = HOUSES.find((x) => x.num === pl.house);
    const opts = shuffle([correct, ...wrongs], rng);
    out.push({
      id: "w6-read-" + i, world: 6, type: "reading",
      prompt: "Read this placement in plain English:",
      detail: placementText(pl),
      placement: pl,
      choices: opts.map((t, k) => choice("r" + k, t)),
      answer: "r" + opts.indexOf(correct),
      clue: p.name + " = to " + p.verb + ". " + s.name + " = " + s.modality + " " + s.element + " (" + MODALITIES[s.modality].verb + ", " + ELEMENTS[s.element].gift + "). " + h.name + " = " + h.arena + "." +
        (pl.aspect ? " " + pl.aspect + " = " + ASPECTS.find((x) => x.name === pl.aspect).tone + "." : ""),
      explain: placementText(pl) + " \u2192 " + correct,
      highlight: { sign: s.name, element: s.element, modality: s.modality, polarity: s.polarity, planet: p.name, house: h.num, aspect: pl.aspect || null },
      timed: true,
    });
  }
  return out;
}

export const GENERATORS = {
  1: generateWorld1, 2: generateWorld2, 3: generateWorld3,
  4: generateWorld4, 5: generateWorld5, 6: generateWorld6,
};

export function generateWorldQuestions(world, seed) {
  const gen = GENERATORS[world];
  if (!gen) throw new Error("Unknown world " + world);
  return gen(rngFromSeed(seed == null ? "world-" + world + "-" + Math.random() : seed));
}

// ---------- Daily sprint ----------
export function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dailySeed(dateKey) {
  return "DAILY-ASTROLABE-FORGE-" + dateKey;
}

export function generateDailySprint(dateKey, unlockedWorlds = [1]) {
  const pool = (unlockedWorlds && unlockedWorlds.length ? unlockedWorlds : [1]).filter((w) => w >= 1 && w <= 6).sort((a, b) => a - b);
  const rng = rngFromSeed(dailySeed(dateKey));
  const banks = {};
  for (const w of pool) banks[w] = GENERATORS[w](rngFromSeed(dailySeed(dateKey) + "-w" + w), 12);
  const order = shuffle(pool, rng);
  const out = [];
  const cursors = {};
  for (let i = 0; i < DAILY_ROUNDS; i++) {
    const w = order[i % order.length];
    cursors[w] = cursors[w] || 0;
    const bank = banks[w];
    const q = bank[cursors[w] % bank.length];
    cursors[w]++;
    out.push({ ...q, id: "daily-" + i + "-" + q.id, dailyIndex: i });
  }
  return out;
}

// ---------- Scoring ----------
export function comboMultiplier(streak) {
  if (streak >= 8) return 3;
  if (streak >= 5) return 2;
  if (streak >= 3) return 1.5;
  return 1;
}

/**
 * Score one answer.
 * correct: bool, streak: streak BEFORE this answer, hintUsed, timeLeftRatio (0..1 or null), timed
 */
export function scoreAnswer({ correct, streak = 0, hintUsed = false, timeLeftRatio = null, timed = false }) {
  if (!correct) return { points: 0, xp: 0, streak: 0, multiplier: 1, timeBonus: 0 };
  const newStreak = streak + 1;
  const mult = comboMultiplier(newStreak);
  let base = 100;
  if (hintUsed) base = 50;
  let timeBonus = 0;
  if (timed && timeLeftRatio != null) timeBonus = Math.round(50 * Math.max(0, Math.min(1, timeLeftRatio)));
  if (hintUsed) timeBonus = Math.round(timeBonus / 2);
  const points = Math.round(base * mult) + timeBonus;
  return { points, xp: points, streak: newStreak, multiplier: mult, timeBonus };
}

export function starsFor({ correct, total, hintsUsed = 0 }) {
  if (!total) return 0;
  const acc = correct / total;
  if (acc < 0.6) return 0;
  if (acc >= 1 && hintsUsed === 0) return 3;
  if (acc >= 0.8) return 2;
  return 1;
}

// ---------- Hints ----------
export const HINTS_PER_RUN = 3;

export function useHint(run) {
  if (run.hintsLeft <= 0) return { ok: false, clue: null, run };
  if (run.hintUsedThisQuestion) return { ok: true, clue: currentQuestion(run).clue, run };
  const next = { ...run, hintsLeft: run.hintsLeft - 1, hintUsedThisQuestion: true, hintsUsed: run.hintsUsed + 1 };
  return { ok: true, clue: currentQuestion(run).clue, run: next };
}

// ---------- Progress ----------
export function defaultProgress() {
  const worlds = {};
  for (let w = 1; w <= WORLD_COUNT; w++) worlds[w] = { stars: 0, bestScore: 0, plays: 0 };
  return { version: 1, xp: 0, worlds, daily: {}, muted: false };
}

export function loadProgress(storage) {
  try {
    const raw = storage && storage.getItem(STORAGE_KEY);
    if (!raw) return defaultProgress();
    const p = JSON.parse(raw);
    const d = defaultProgress();
    return { ...d, ...p, worlds: { ...d.worlds, ...(p.worlds || {}) }, daily: { ...(p.daily || {}) } };
  } catch {
    return defaultProgress();
  }
}

export function saveProgress(storage, progress) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(progress)); return true; } catch { return false; }
}

export function isWorldUnlocked(progress, world) {
  if (world <= 1) return true;
  const prev = progress.worlds[world - 1];
  return !!prev && prev.stars >= 1;
}

export function unlockedWorlds(progress) {
  const out = [];
  for (let w = 1; w <= WORLD_COUNT; w++) if (isWorldUnlocked(progress, w)) out.push(w);
  return out;
}

export function totalStars(progress) {
  return Object.values(progress.worlds).reduce((a, w) => a + (w.stars || 0), 0);
}

export function levelForXp(xp) {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 150));
}

// ---------- Run state ----------
export function createRun({ mode = "world", world = 1, questions, dateKey = null }) {
  return {
    mode, world, dateKey, questions, index: 0,
    score: 0, xp: 0, streak: 0, bestStreak: 0,
    correct: 0, answered: 0,
    hintsLeft: HINTS_PER_RUN, hintsUsed: 0, hintUsedThisQuestion: false,
    results: [], finished: false,
  };
}

export function currentQuestion(run) { return run.questions[run.index]; }

export function answerCurrent(run, choiceId, opts = {}) {
  if (run.finished) return { run, correct: false, score: null };
  const q = run.questions[run.index];
  const correct = String(choiceId) === String(q.answer);
  const sc = scoreAnswer({ correct, streak: run.streak, hintUsed: run.hintUsedThisQuestion, timeLeftRatio: opts.timeLeftRatio ?? null, timed: !!q.timed || run.mode === "daily" });
  const next = {
    ...run,
    score: run.score + sc.points,
    xp: run.xp + sc.xp,
    streak: sc.streak,
    bestStreak: Math.max(run.bestStreak, sc.streak),
    correct: run.correct + (correct ? 1 : 0),
    answered: run.answered + 1,
    results: [...run.results, { id: q.id, world: q.world, correct, hint: run.hintUsedThisQuestion, points: sc.points }],
  };
  return { run: next, correct, score: sc, question: q };
}

export function advance(run) {
  const idx = run.index + 1;
  if (idx >= run.questions.length) return { ...run, finished: true };
  return { ...run, index: idx, hintUsedThisQuestion: false };
}

export function summarizeRun(run) {
  const total = run.questions.length;
  const stars = run.mode === "world" ? starsFor({ correct: run.correct, total, hintsUsed: run.hintsUsed }) : 0;
  return { total, correct: run.correct, score: run.score, xp: run.xp, stars, bestStreak: run.bestStreak, hintsUsed: run.hintsUsed, passed: run.mode !== "world" || stars >= 1 };
}

export function applyRunToProgress(progress, run) {
  const sum = summarizeRun(run);
  const p = { ...progress, worlds: { ...progress.worlds }, daily: { ...progress.daily }, xp: progress.xp + sum.xp };
  if (run.mode === "world") {
    const w = progress.worlds[run.world] || { stars: 0, bestScore: 0, plays: 0 };
    p.worlds[run.world] = { stars: Math.max(w.stars, sum.stars), bestScore: Math.max(w.bestScore, sum.score), plays: (w.plays || 0) + 1 };
  } else if (run.mode === "daily" && run.dateKey) {
    const d = progress.daily[run.dateKey] || { bestScore: 0, plays: 0 };
    p.daily[run.dateKey] = { bestScore: Math.max(d.bestScore, sum.score), plays: d.plays + 1, correct: Math.max(d.correct || 0, sum.correct) };
  }
  return p;
}

export function dailyShareText(run, dateKey) {
  const sum = summarizeRun(run);
  const squares = run.results.map((r) => (r.correct ? (r.hint ? "\u{1F506}" : "\u2B50") : "\u25AA\uFE0F")).join("");
  return "Astrolabe Forge \u00B7 Daily Astro-Sprint " + dateKey + "\n" + squares + "\n" + sum.correct + "/" + sum.total + " correct \u00B7 " + sum.score + " pts \u00B7 best streak " + sum.bestStreak;
}

export { deriveSign };
