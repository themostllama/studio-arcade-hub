// Card-energy mini-games for The Fool's Road.
import { BESPOKE_TYPES, initBespoke, stepBespoke } from "./bespoke.mjs";
export { BESPOKE_TYPES, mandalaSocket } from "./bespoke.mjs";
// Collecting a symbol inside a card's illustrated scene launches a quick (5-10s)
// tactile mini-game expressing THAT card's archetypal energy. The symbol being
// collected applies its own twist: lighter symbols act as power-ups (blessings),
// heavier / shadow symbols act as trials (debuffs). Power-ups already bound in
// the Bindle keep helping in every later mini-game.

export const CARD_MINIGAMES = {
  // Center replayable tutorial stage
  fool: "tutorial",
  // The nine signature games that already carry their card's meaning
  magician: "align",
  chariot: "balance",
  wheel: "pulse",
  justice: "balance",
  strength: "hold",
  temperance: "balance",
  tower: "dodge",
  star: "dodge",
  "hanged-man": "invert",
  // Bespoke Pollack-meaning mechanics
  "high-priestess": "silence",
  empress: "bloom",
  emperor: "keystone",
  hierophant: "echo",
  lovers: "choice",
  hermit: "lantern",
  death: "shed",
  devil: "temptation",
  moon: "mirage",
  sun: "clouds",
  judgement: "trumpet",
  world: "mandala",
};

// Human-readable signature game names.
export const MINIGAME_NAMES = {
  tutorial: "Cliffside First Steps",
  align: "Align & Channel",
  balance: "Balance",
  pulse: "Turning Pulse",
  hold: "Gentle Hold",
  dodge: "Shatter / Catch",
  invert: "Let Go & Invert",
  silence: "Silence & Stillness",
  bloom: "Tend & Bloom",
  keystone: "Lock Keystone",
  echo: "Ritual Echo",
  choice: "Harmonic Choice",
  lantern: "Lantern Sweep",
  shed: "Shed & Sprout",
  temptation: "Temptation Trap",
  mirage: "Mirage Path",
  clouds: "Part the Clouds",
  trumpet: "Trumpet Call",
  mandala: "Mandala Lock",
};

// The High Priestess is the only place progress is saved.
export const SANCTUARY_CARD_ID = "high-priestess";
export function isSanctuaryCard(cardId) {
  return cardId === SANCTUARY_CARD_ID;
}


// Masculine (active / projective) vs feminine (receptive / flowing) polarity.
export const CARD_POLARITY = {
  fool: "active",
  magician: "active",
  emperor: "active",
  hierophant: "active",
  chariot: "active",
  wheel: "active",
  justice: "active",
  devil: "active",
  tower: "active",
  sun: "active",
  judgement: "active",

  "high-priestess": "receptive",
  empress: "receptive",
  lovers: "receptive",
  strength: "receptive",
  hermit: "receptive",
  "hanged-man": "receptive",
  death: "receptive",
  temperance: "receptive",
  star: "receptive",
  moon: "receptive",
  world: "receptive",
};

export function getCardPolarity(cardId) {
  return CARD_POLARITY[cardId] || "active";
}

// How each card's energy is expressed, respecting polarity (receptive cards are never battles).
export const CARD_ENERGY_VERB = {
  fool: "Walk, leap, and gather",
  magician: "Channel the beam",
  "high-priestess": "Be still — hands off",
  empress: "Trace the sprouts to bloom",
  emperor: "Snap the keystones into order",
  hierophant: "Echo the ritual chime",
  lovers: "Choose, and join the twin currents",
  chariot: "Steer the twin forces",
  strength: "Tame with a gentle hold",
  hermit: "Sweep the lantern through the fog",
  wheel: "Catch the turning pulse",
  justice: "Balance the scales",
  "hanged-man": "Let go — stillness inverts the world",
  death: "Clear the husks, let it sprout",
  temperance: "Pour and blend",
  devil: "Resist the bait — slip the loose chain",
  tower: "Shatter the falling stones",
  star: "Catch the starlight",
  moon: "Follow the true moonlit stones",
  sun: "Swipe the clouds apart",
  judgement: "Answer the rising horn",
  world: "Seat the four corners",
};

export const MINIGAME_FAMILY = {
  pulse: { name: "Pulse Catch", hint: "tap" },
  align: { name: "Align & Channel", hint: "drag" },
  balance: { name: "Balance", hint: "drag" },
  hold: { name: "Hold & Tame", hint: "hold" },
  dodge: { name: "Dodge & Shatter", hint: "drag" },
};

// kind: "power" (blessing) or "trial" (debuff)
export const SYMBOL_TWISTS = {
  "solar-disc":          { kind: "power", glyph: "☀", label: "Sun · wider sweet spot", sweet: 1.45 },
  "golden-sky":          { kind: "power", glyph: "✦", label: "Golden Sky · clear sight", sweet: 1.15, clarity: true },
  "winged-presence":     { kind: "power", glyph: "✵", label: "Star · radiant flares", flares: true },
  "hermit-lantern":      { kind: "power", glyph: "✧", label: "Lantern · lights hidden targets", lantern: true },
  "red-rose-white-lily": { kind: "power", glyph: "✿", label: "Rose & Lily · calm holds", calmHold: true },
  "crown-laurel":        { kind: "power", glyph: "♛", label: "Laurel · bonus ring", bonusRing: true },
  "flowing-water":       { kind: "power", glyph: "♒", label: "Cup · calms drift", calmDrift: true },

  "lightning-crown":     { kind: "trial", glyph: "⚡", label: "Lightning · sudden surges", surge: true },
  "temple-veil":         { kind: "trial", glyph: "▒", label: "Veil · fading windows", fade: 1.1 },
  "crescent-moon":       { kind: "trial", glyph: "☾", label: "Moon · phase fades", fade: 1.7 },
  "pomegranates":        { kind: "trial", glyph: "●", label: "Pomegranate · flicker fades", fade: 2.6 },
  "scales-sword":        { kind: "trial", glyph: "⚔", label: "Sword · fast, narrow windows", speed: 1.35, sweet: 0.74 },
  "distant-mountains":   { kind: "trial", glyph: "▲", label: "Mountain · heavy inertia", inertia: 0.35 },
  "stone-throne":        { kind: "trial", glyph: "▣", label: "Throne · weight pulls down", weight: true },
  "iron-chains":         { kind: "trial", glyph: "⛓", label: "Chains · tethered pull", tether: true },
  "lion-beast":          { kind: "trial", glyph: "♌", label: "Lion · wild pushback", push: true },
  "twin-pillars":        { kind: "trial", glyph: "‖", label: "Twin Pillars · two gates", twin: true },
  "infinity-lemniscate": { kind: "trial", glyph: "∞", label: "Infinity · figure-eight drift", eight: true },
};

export function getCardMiniGameType(cardId) {
  return CARD_MINIGAMES[cardId] || "pulse";
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Build the combined modifier set from the collected symbol + Bindle blessings.
export function buildModifiers(symbolId, bindle = [], pass = 0) {
  const twist = SYMBOL_TWISTS[symbolId] || { kind: "power", glyph: "❖", label: "" };
  const m = {
    sweet: 1,
    speed: 1,
    inertia: 1,       // 1 = instant follow, lower = heavier
    drift: 1,
    fade: 0,
    surge: false,
    weight: false,
    tether: false,
    push: false,
    twin: false,
    eight: false,
    flares: false,
    lantern: false,
    calmHold: false,
    bonusRing: false,
    clarity: false,
  };
  const apply = (tw, scale = 1) => {
    if (!tw) return;
    if (tw.sweet) m.sweet *= 1 + (tw.sweet - 1) * scale;
    if (tw.speed && scale >= 1) m.speed *= tw.speed;
    if (tw.inertia && scale >= 1) m.inertia = Math.min(m.inertia, tw.inertia);
    if (tw.fade && scale >= 1) m.fade = Math.max(m.fade, tw.fade);
    for (const k of ["surge", "weight", "tether", "push", "twin", "eight"]) if (tw[k] && scale >= 1) m[k] = true;
    for (const k of ["flares", "lantern", "calmHold", "bonusRing", "clarity"]) if (tw[k]) m[k] = true;
    if (tw.calmDrift) m.drift *= 1 - 0.6 * scale;
  };
  apply(twist, 1);
  // Blessings already in the Bindle keep helping (gentler, half strength), never re-apply trials.
  for (const id of bindle) {
    if (id === symbolId) continue;
    const tw = SYMBOL_TWISTS[id];
    if (tw && tw.kind === "power") apply(tw, 0.5);
  }
  // Repeat visits scale speed subtly so replays stay lively.
  m.speed *= 1 + Math.min(4, pass) * 0.07;
  m.sweet = Math.max(0.55, Math.min(1.9, m.sweet));
  return { twist, mods: m };
}

export function createMiniGame({ cardId, symbolId, bindle = [], pass = 0, seed }) {
  const type = getCardMiniGameType(cardId);
  const polarity = getCardPolarity(cardId);
  const { twist, mods } = buildModifiers(symbolId, bindle, pass);
  const rng = mulberry(seed ?? hashStr(cardId + ":" + symbolId + ":" + pass));
  const g = {
    type,
    polarity,
    verb: CARD_ENERGY_VERB[cardId] || "",
    cardId,
    symbolId,
    twist,
    mods,
    pass,
    t: 0,
    progress: 0,       // 0..1
    goal: 1,
    won: false,
    wonAt: null,
    mistakes: 0,
    flash: 0,
    flashColor: "#ffe896",
    pointer: { down: false, x: 0.5, y: 0.5, justDown: false, justUp: false, touched: false, moved: 0, downX: 0.5, downY: 0.5 },
    rng,
    pulseFlashT: 0,
  };

  if (type === "pulse") {
    g.angle = -Math.PI / 2;
    g.omega = (polarity === "receptive" ? 1.7 : 2.15) * mods.speed;
    g.target = -Math.PI / 2 + 1.2;
    g.hits = 0;
    g.needed = 5;
    g.window = 0.34 * mods.sweet;
  } else if (type === "align") {
    g.beam = 0.8;
    g.channel = -0.6;
    g.channelSpeed = (polarity === "receptive" ? 0.38 : 0.55) * mods.speed;
    g.channelDir = 1;
    g.tol = 0.16 * mods.sweet;
    g.aligned = 0;
    g.needed = 5.4;
  } else if (type === "balance") {
    g.x = 0;
    g.v = 0;
    g.tilt = 0;
    g.band = 0.26 * mods.sweet;
    g.stable = 0;
    g.needed = 5.6;
  } else if (type === "hold") {
    g.calm = 0;
    g.needed = 4.0;
    g.phase = rng() * 6;
    g.breath = 0;
    g.holding = false;
  } else if (type === "dodge") {
    g.px = 0.5;
    g.py = 0.72;
    g.hazards = [];
    g.spawnT = 0.4;
    g.survived = 0;
    g.needed = polarity === "receptive" ? 99 : 6.4;
    g.caught = 0;
    g.catchNeeded = 7;
    g.hitsTaken = 0;
    g.invuln = 0;
  }
  initBespoke(g, rng, mods);
  return g;
}

export function miniGamePointer(g, kind, nx, ny) {
  if (!g) return;
  const p = g.pointer;
  if (kind === "down") {
    p.down = true; p.justDown = true; p.touched = true;
    if (typeof nx === "number") { p.downX = nx; p.downY = ny; }
    p.moved = 0;
  }
  if (kind === "move" && p.down && typeof nx === "number") {
    p.moved = (p.moved || 0) + Math.hypot(nx - p.x, ny - p.y);
  }
  if (kind === "up") { p.down = false; p.justUp = true; }
  if (typeof nx === "number") p.x = nx;
  if (typeof ny === "number") p.y = ny;
}

function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Is the target visible right now? Fades are trials; lantern/clarity keep it readable.
export function targetVisibility(g) {
  if (!g.mods.fade) return 1;
  const wave = 0.5 + 0.5 * Math.sin(g.t * g.mods.fade * 2.2);
  const floor = g.mods.lantern ? 0.55 : (g.mods.clarity ? 0.4 : 0.08);
  return Math.max(floor, wave);
}

export function flareBoost(g) {
  if (!g.mods.flares) return 1;
  const pulse = Math.max(0, Math.sin(g.t * 2.4));
  return 1 + pulse * 0.45;
}

function surgeFactor(g) {
  if (!g.mods.surge) return 1;
  return Math.sin(g.t * 1.7) > 0.82 ? 2.1 : 1;
}

function succeed(g, amount) {
  g.progress = Math.min(1, g.progress + amount);
  g.flash = 1;
  g.flashColor = "#ffe896";
}

export function stepMiniGame(g, dt) {
  if (!g || g.won) return g;
  dt = Math.min(0.05, Math.max(0, dt));
  g.t += dt;
  g.flash = Math.max(0, g.flash - dt * 3);
  const m = g.mods;
  const p = g.pointer;
  const surge = surgeFactor(g);

  if (BESPOKE_TYPES.has(g.type)) {
    stepBespoke(g, dt);
  } else if (g.type === "pulse") {
    g.angle += g.omega * surge * dt;
    if (m.bonusRing) g.bonusAngle = (g.bonusAngle ?? Math.PI / 2) + dt * 0.9;
    if (p.justDown) {
      const hitMain = Math.abs(angDiff(g.angle, g.target)) <= g.window * flareBoost(g);
      const hitBonus = m.bonusRing && Math.abs(angDiff(g.angle, g.bonusAngle)) <= g.window * 0.9;
      if (hitMain || hitBonus) {
        g.hits += 1;
        succeed(g, 1 / g.needed);
        g.target = g.angle + 1.6 + g.rng() * 1.6;
      } else {
        g.mistakes += 1;
        g.flash = 1;
        g.flashColor = "#ff8a7a";
        g.hits = Math.max(0, g.hits - 0); // gentle: no progress loss
      }
    }
  } else if (g.type === "align") {
    // Channel drifts side to side; drag sets beam angle (-1..1 mapped from x)
    g.channel += g.channelDir * g.channelSpeed * surge * dt;
    if (m.eight) g.channel = Math.sin(g.t * 0.9 * m.speed) * 0.85;
    if (g.channel > 0.85) { g.channel = 0.85; g.channelDir = -1; }
    if (g.channel < -0.85) { g.channel = -0.85; g.channelDir = 1; }
    const desired = (p.x - 0.5) * 2.2;
    const follow = m.inertia < 1 ? Math.min(1, dt * (2.2 + 6 * m.inertia)) : 1;
    if (p.down) g.beam += (desired - g.beam) * follow;
    if (m.tether) g.beam += (0 - g.beam) * dt * 0.9;
    if (m.weight) g.beam += dt * 0.25;
    if (m.drift < 1) g.channelSpeed = Math.min(g.channelSpeed, 0.55 * m.speed * 0.7);
    const tol = g.tol * flareBoost(g);
    const twinOk = !m.twin || Math.abs(-g.channel - g.beam) <= tol * 1.6 || Math.abs(g.channel - g.beam) <= tol;
    if (Math.abs(g.channel - g.beam) <= tol && twinOk) {
      g.aligned += dt;
      g.progress = Math.min(1, g.aligned / g.needed);
    } else {
      g.aligned = Math.max(0, g.aligned - dt * 0.35);
      g.progress = Math.min(1, g.aligned / g.needed);
    }
  } else if (g.type === "balance") {
    // Drag left/right tilts the scale; keep the marker inside the center band.
    const targetTilt = p.down ? (p.x - 0.5) * 2 : 0;
    const follow = m.inertia < 1 ? Math.min(1, dt * (2 + 5 * m.inertia)) : Math.min(1, dt * 12);
    g.tilt += (targetTilt - g.tilt) * follow;
    let drift = Math.sin(g.t * 1.3 * m.speed) * 0.55 * m.drift;
    if (m.eight) drift += Math.sin(g.t * 2.1) * Math.cos(g.t * 1.05) * 0.8;
    if (m.push) drift += Math.sin(g.t * 3.1) > 0.6 ? 1.1 * Math.sign(Math.sin(g.t * 0.7)) : 0;
    if (m.weight) drift += 0.35;
    g.v += (g.tilt * 2.4 + drift - g.v * 1.6) * dt * surge;
    if (m.tether) g.v += -g.x * dt * 1.2;
    g.x += g.v * dt;
    if (g.x > 1) { g.x = 1; g.v *= -0.3; }
    if (g.x < -1) { g.x = -1; g.v *= -0.3; }
    const band = g.band * flareBoost(g) * (m.twin ? 0.85 : 1);
    const inBand = Math.abs(g.x) <= band && (!m.twin || Math.abs(g.v) < 0.9);
    if (inBand) g.stable += dt;
    else g.stable = Math.max(0, g.stable - dt * 0.5);
    g.progress = Math.min(1, g.stable / g.needed);
  } else if (g.type === "hold") {
    // Breath rhythm: hold while the creature is calm (ring wide/green), release when it bucks.
    g.breath = 0.5 + 0.5 * Math.sin(g.t * 1.6 * m.speed * surge + g.phase);
    const bucking = g.breath < 0.32 || (m.push && Math.sin(g.t * 4.2) > 0.75);
    g.holding = p.down;
    if (p.down && !bucking) {
      const rate = m.calmHold ? 1.35 : 1;
      g.calm += dt * rate;
    } else if (p.down && bucking) {
      g.calm = Math.max(0, g.calm - dt * (m.calmHold ? 0.6 : 1.2));
      g.flash = 0.6; g.flashColor = "#ff8a7a";
    } else if (!p.down && !bucking) {
      g.calm = Math.max(0, g.calm - dt * 0.12);
    }
    if (m.twin && p.down && Math.sin(g.t * 0.8) < -0.3) {
      // second force asks for release
      g.calm = Math.max(0, g.calm - dt * 0.5);
    }
    g.progress = Math.min(1, g.calm / g.needed);
    g.bucking = bucking;
  } else if (g.type === "dodge") {
    // Drag the Fool's light; dodge falling hazards, tap shards to shatter them.
    const follow = m.inertia < 1 ? Math.min(1, dt * (2.5 + 6 * m.inertia)) : Math.min(1, dt * 14);
    if (p.down) {
      g.px += (p.x - g.px) * follow;
      g.py += (p.y - g.py) * follow;
    }
    if (m.tether) { g.px += (0.5 - g.px) * dt * 0.8; g.py += (0.72 - g.py) * dt * 0.8; }
    if (m.weight) g.py += dt * 0.08;
    g.px = Math.max(0.08, Math.min(0.92, g.px));
    g.py = Math.max(0.2, Math.min(0.9, g.py));
    g.spawnT -= dt * surge;
    if (g.spawnT <= 0) {
      g.spawnT = Math.max(0.28, 0.62 / m.speed);
      g.hazards.push({ x: 0.1 + g.rng() * 0.8, y: -0.05, vy: 0.32 + g.rng() * 0.18 * m.speed, r: 0.035, dead: false, shard: g.rng() < 0.45 });
    }
    if (p.justDown) {
      for (const hz of g.hazards) {
        if (!hz.dead && hz.shard && Math.hypot(hz.x - p.x, hz.y - p.y) < 0.09 * m.sweet * flareBoost(g)) {
          hz.dead = true;
          g.flash = 0.8;
        }
      }
    }
    g.invuln = Math.max(0, g.invuln - dt);
    for (const hz of g.hazards) {
      hz.y += hz.vy * dt;
      if (!hz.dead && Math.hypot(hz.x - g.px, hz.y - g.py) < hz.r + (g.polarity === "receptive" ? 0.07 * m.sweet : 0.045)) {
        if (g.polarity === "receptive") {
          hz.dead = true;
          g.caught += 1;
          g.flash = 0.7; g.flashColor = "#ffe896";
        } else if (g.invuln <= 0) {
          hz.dead = true;
          g.hitsTaken += 1;
          g.invuln = 0.6;
          g.survived = Math.max(0, g.survived - 0.8);
          g.flash = 1; g.flashColor = "#ff8a7a";
        }
      }
    }
    g.hazards = g.hazards.filter((hz) => hz.y < 1.1 && !hz.dead);
    g.survived += dt;
    g.progress = g.polarity === "receptive" ? Math.min(1, g.caught / g.catchNeeded) : Math.min(1, g.survived / g.needed);
  }

  p.justDown = false;
  p.justUp = false;

  if (g.progress >= 1) {
    g.won = true;
    g.wonAt = g.t;
  }
  return g;
}
