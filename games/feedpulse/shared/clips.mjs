// FeedPulse — Viral Short-Form Clip Archetypes, Copycat Trend Succession & LIVE Streams
// Pure ES module (no DOM dependencies)

export const GESTURE_TYPES = {
  LIKE: "like",               // Double-tap inside golden Peak Window
  BOOKMARK: "bookmark",       // Tap Bookmark Ribbon before clip expires
  EYELOCK: "eyelock",         // Hold Gaze Reticle in Focus Ring to 100% watch-through
  SKIP: "skip",               // Swipe up / skip fast before retention tanks
  FASTFORWARD: "fastforward", // Press & hold right edge for 2x speed to reach punchline
  LIVE_TAP: "live_tap"        // LIVE Stream Heart-Goal rapid tap sprint
};

export const WAVE_META = [
  {
    wave: 1,
    code: "OG TREND",
    badge: "WAVE 1 · OG TREND",
    accent: "#c8ff2e",
    speedMult: 1.0,
    windowScale: 1.0,
    description: "Original creators inventing the viral formats."
  },
  {
    wave: 2,
    code: "COPYCATS",
    badge: "WAVE 2 · COPYCAT WAVE",
    accent: "#22e5ff",
    speedMult: 1.16,
    windowScale: 0.88,
    description: "Duets, remixes & copycats riding the exact same trends faster."
  },
  {
    wave: 3,
    code: "PARODY CHAOS",
    badge: "WAVE 3 · PARODY CHAOS",
    accent: "#ff3b5c",
    speedMult: 1.32,
    windowScale: 0.78,
    description: "Saturated knockoffs, cringe brands & high-speed upgraded bangers."
  }
];

export function getWaveMeta(waveNumber) {
  if (waveNumber <= 1) return WAVE_META[0];
  if (waveNumber === 2) return WAVE_META[1];
  const extra = waveNumber - 3;
  return {
    wave: waveNumber,
    code: extra > 0 ? `CHAOS ×${waveNumber}` : "PARODY CHAOS",
    badge: `WAVE ${waveNumber} · PARODY CHAOS`,
    accent: "#ff3b5c",
    speedMult: Math.min(1.65, 1.32 + extra * 0.08),
    windowScale: Math.max(0.62, 0.78 - extra * 0.04),
    description: "Peak algorithm velocity — spot upgraded bangers vs. cringe knockoffs instantly."
  };
}

/**
 * 12 distinct procedural viral clip archetypes based on verified Dec 2026 short-form formats
 * plus 2 LIVE Stream formats mixed into the same endless feed.
 * Each archetype defines OG (Wave 1), Copycat (Wave 2), and Parody/Knockoff (Wave 3+) variants!
 */
export const CLIP_ARCHETYPES = [
  // 1. Finished Drink Pour / Cheese Pull (23x viral format) -> LIKE
  {
    id: "finished-pour",
    visual: "pour",
    trendTag: "#FinishedPour",
    palette: { bg1: "#140b07", bg2: "#2c170b", primary: "#ffb347", accent: "#c8ff2e" },
    og: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@pour_og",
      sound: "♫ Iced Caramel Drip · Original",
      caption: "POV: the exact millisecond the cold foam hits the espresso",
      actionCue: "DOUBLE-TAP ON THE POUR PEAK!",
      peakStart: 0.50,
      peakEnd: 0.78,
      durationMs: 4200,
      comments: [
        { user: "latte_goblin", text: "wait the swirl at 0:03??" },
        { user: "caffeine_iv", text: "instant double tap" },
        { user: "barista_kai", text: "cleanest pour on my fyp" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@duet_barista99",
      copycatOf: "@pour_og",
      copycatLabel: "REMIX OF @pour_og",
      sound: "♫ Iced Caramel Drip (Sped Up 1.2x)",
      caption: "TRYING @pour_og's pour with a 64oz bucket + melted cheese pull",
      actionCue: "DOUBLE-TAP THE REMIX DROP!",
      peakStart: 0.52,
      peakEnd: 0.75,
      durationMs: 3800,
      comments: [
        { user: "duet_police", text: "why is he pouring into a fishbowl" },
        { user: "pour_og", text: "bro stole my whole flow 💀" },
        { user: "snack_lord", text: "WAIT IT ACTUALLY WORKED" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@mega_brand_cafe",
      copycatOf: "@pour_og",
      copycatLabel: "CRINGE BRAND KNOCKOFF",
      sound: "♫ Corporate Ukulele Ad Loop",
      caption: "How do you do fellow kids! Try our $19 beige corporate bean water!",
      actionCue: "CRINGE BRAND AD — SWIPE UP FAST!",
      skipWindowMs: 1350,
      durationMs: 3200,
      comments: [
        { user: "genz_intern", text: "silence, brand" },
        { user: "fyp_medic", text: "SKIP BEFORE IT RUINS UR ALGO" }
      ]
    }
  },

  // 2. Wordless Hack Demo (39x viral format) -> BOOKMARK
  {
    id: "wordless-hack",
    visual: "wordless_hack",
    trendTag: "#WordlessHack",
    palette: { bg1: "#07131a", bg2: "#0d2633", primary: "#22e5ff", accent: "#c8ff2e" },
    og: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@silent_hack",
      sound: "♫ Crisp Paper Fold ASMR (No Talking)",
      caption: "Zero talking. 1 rubber band + charger cable = never tangled again.",
      actionCue: "BOOKMARK BEFORE IT LOOPS!",
      durationMs: 4100,
      comments: [
        { user: "saved_9000", text: "straight to bookmarks never watching again" },
        { user: "no_yap_fan", text: "thank you for not talking for 3 mins" },
        { user: "cable_chaos", text: "WAIT DO THAT AGAIN" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@hack_clone_247",
      copycatOf: "@silent_hack",
      copycatLabel: "COPYCAT OF @silent_hack",
      sound: "♫ Aggressive Clicking ASMR",
      caption: "Doing @silent_hack's knot trick WITH A ZIP TIE + DUCT TAPE",
      actionCue: "SAVE THE REMIX HACK!",
      durationMs: 3500,
      comments: [
        { user: "diy_panic", text: "why is he pointing at it so aggressively" },
        { user: "bookmark_hoarder", text: "saving just in case" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@ultra_silent_guru",
      copycatOf: "@silent_hack",
      copycatLabel: "PARODY UPGRADE",
      sound: "♫ Hypersonic Origami Snap",
      caption: "Folds an entire fitted sheet in 0.4 seconds without blinking.",
      actionCue: "GRAB THE BOOKMARK FAST!",
      durationMs: 3000,
      comments: [
        { user: "laundry_wizard", text: "witchcraft. bookmarked." },
        { user: "mom_approved", text: "WHOA HOLD ON" }
      ]
    }
  },

  // 3. Cute Animal Chaos — Cat Slow-Mo Nudging Mug Off Counter (4.7x reach) -> LIKE
  {
    id: "cat-gravity",
    visual: "cat_mug",
    trendTag: "#CatGravity",
    palette: { bg1: "#12101a", bg2: "#261d14", primary: "#ff9e5e", accent: "#ff3b5c" },
    og: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@cat_gravity",
      sound: "♫ Suspense Violin Pluck · Original",
      caption: "He looked me dead in the eye before nudging my mug off the counter.",
      actionCue: "DOUBLE-TAP AS THE MUG TIPS!",
      peakStart: 0.54,
      peakEnd: 0.82,
      durationMs: 4200,
      comments: [
        { user: "paw_lawyer", text: "my client was testing physics" },
        { user: "mug_rip", text: "the slow paw tap 😭" },
        { user: "orange_cat_hq", text: "zero braincells, 100% malice" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@golden_sideeye",
      copycatOf: "@cat_gravity",
      copycatLabel: "REMIX OF @cat_gravity",
      sound: "♫ Dramatic Vine Boom",
      caption: "Tried @cat_gravity's mug test with my golden retriever + 3 cups",
      actionCue: "DOUBLE-TAP ON THE CHAOS DROP!",
      peakStart: 0.50,
      peakEnd: 0.74,
      durationMs: 3700,
      comments: [
        { user: "doggo_fan", text: "THE SIDE EYE AT 0:02" },
        { user: "cat_gravity", text: "rookie numbers, my cat does plates" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@tiny_menace_hq",
      copycatOf: "@cat_gravity",
      copycatLabel: "TURBO REMIX",
      sound: "♫ 808 Bass Drop Cat Meow",
      caption: "Cat knocks off mug, laptop, AND my entire sense of peace.",
      actionCue: "DOUBLE-TAP THE EXACT TIP!",
      peakStart: 0.54,
      peakEnd: 0.74,
      durationMs: 3200,
      comments: [
        { user: "gravity_wins", text: "he has no regrets" },
        { user: "speedrun_paw", text: "any% table clear" }
      ]
    }
  },

  // 4. Oddly Satisfying Hydraulic Press Crush -> EYELOCK
  {
    id: "hydraulic-press",
    visual: "hydraulic_press",
    trendTag: "#HydraulicPress",
    palette: { bg1: "#0a0e14", bg2: "#16202e", primary: "#c8ff2e", accent: "#22e5ff" },
    og: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@press_lab",
      sound: "♫ 100-Ton Steel Hum + Crunch ASMR",
      caption: "100-ton Hydraulic Press vs. 1,000 Neon Rubber Bands — don't blink!",
      actionCue: "EYE-LOCK THE CRUSH TO 100%!",
      watchTargetMs: 2450,
      durationMs: 4600,
      distractions: [
        { at: 0.35, text: "🎁 FREE IPHONE CLAIM NOW!", x: 0.18, y: 0.24 },
        { at: 0.65, text: "👀 DON'T LOOK HERE!", x: 0.76, y: 0.72 }
      ],
      comments: [
        { user: "brain_massage", text: "my neurons just unlocked" },
        { user: "squish_king", text: "the crunch at the end 🤤" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@press_extreme_tv",
      copycatOf: "@press_lab",
      copycatLabel: "COPYCAT OF @press_lab",
      sound: "♫ Dual Press Sub-Bass",
      caption: "Copying @press_lab with a GLOWING BOWLING BALL + jelly cube",
      actionCue: "HOLD GAZE ON THE MOVING TARGET!",
      watchTargetMs: 2400,
      durationMs: 4300,
      distractions: [
        { at: 0.25, text: "🔥 YOUR EX JUST VIEWED!", x: 0.75, y: 0.22 },
        { at: 0.52, text: "🚨 BATTERY 1% (FAKE)", x: 0.22, y: 0.74 },
        { at: 0.75, text: "💰 CLAIM $999 NOW", x: 0.72, y: 0.68 }
      ],
      comments: [
        { user: "eyes_glued", text: "almost clicked the fake battery alert" },
        { user: "press_lab", text: "hey that's my anvil!!" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@hydraulic_overlord",
      copycatOf: "@press_lab",
      copycatLabel: "PARODY OVERDRIVE",
      sound: "♫ Titanium Hyper-Crunch",
      caption: "Pressing a Nokia brick inside a rainbow slime tornado (NO BLINKING)",
      actionCue: "LOCK EYES THROUGH THE CHAOS!",
      watchTargetMs: 2350,
      durationMs: 4100,
      distractions: [
        { at: 0.20, text: "👾 TAP FOR FREE COINS", x: 0.20, y: 0.22 },
        { at: 0.45, text: "📢 PART 2 DROPPED!", x: 0.78, y: 0.28 },
        { at: 0.68, text: "😱 LOOK LEFT NOW!", x: 0.22, y: 0.72 }
      ],
      comments: [
        { user: "nokia_forever", text: "the press broke first 💀" }
      ]
    }
  },

  // 5. Dramatic Talking-Fruit Serial ("EP 1 — PART 2 IN BIO") -> SKIP
  {
    id: "fruit-drama",
    visual: "talking_fruit",
    trendTag: "#FruitDramaEP1",
    palette: { bg1: "#1a0a10", bg2: "#2e1018", primary: "#ff3b5c", accent: "#ffd166" },
    og: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@fruit_drama",
      sound: "♫ Soap Opera Organ Sting",
      caption: "EP 1: Avocado finds out Mango is his brother — PART 2 IN BIO!!",
      actionCue: "CLIFFHANGER BAIT — SWIPE UP!",
      skipWindowMs: 1450,
      durationMs: 3400,
      comments: [
        { user: "no_part2", text: "there is NEVER a part 2 in bio" },
        { user: "fruit_hater", text: "instant swipe up" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@part47_clickbait",
      copycatOf: "@fruit_drama",
      copycatLabel: "COPYCAT OF @fruit_drama",
      sound: "♫ Looping Airhorn Cliffhanger",
      caption: "EP 47: The Banana whispers the secret... FOLLOW FOR PART 48!",
      actionCue: "PART 47 BAIT — SWIPE UP FAST!",
      skipWindowMs: 1250,
      durationMs: 3000,
      comments: [
        { user: "trapped_viewer", text: "I've been waiting since Episode 3" },
        { user: "algo_guard", text: "DO NOT ENGAGE" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@uncle_miracle_pill",
      copycatOf: "@fruit_drama",
      copycatLabel: "SCAM PARODY",
      sound: "♫ Suspicious Infomercial Synth",
      caption: "DON'T SKIP! My uncle's talking lemon found 1 weird trick!!",
      actionCue: "SCAM BAIT — INSTANT SWIPE UP!",
      skipWindowMs: 1120,
      durationMs: 2800,
      comments: [
        { user: "scam_radar", text: "swipe speedrun WR" }
      ]
    }
  },

  // 6. Moral-Twist Storytime / Slow Intro -> FASTFORWARD (2x Speed)
  {
    id: "storytime-2x",
    visual: "storytime_box",
    trendTag: "#2xStorytime",
    palette: { bg1: "#0c1218", bg2: "#16242d", primary: "#22e5ff", accent: "#c8ff2e" },
    og: {
      gesture: GESTURE_TYPES.FASTFORWARD,
      handle: "@twist_tales",
      sound: "♫ Slow Lo-Fi Ramble -> Chipmunk 2x",
      caption: "So before I open this mystery box, let me tell you about 2014...",
      actionCue: "HOLD RIGHT EDGE FOR 2× SPEED!",
      progressNeededMs: 3800, // At 1x takes 3.8s, clip expires in 3.3s -> MUST use 2x!
      durationMs: 3400,
      comments: [
        { user: "right_thumb", text: "holding 2x the second she said 'so basically'" },
        { user: "just_open_it", text: "GET TO THE BOX!!" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.FASTFORWARD,
      handle: "@betrayal_skit_tv",
      copycatOf: "@twist_tales",
      copycatLabel: "REMIX OF @twist_tales",
      sound: "♫ Dramatic Pause Breath (2x Chipmunk)",
      caption: "WAIT UNTIL YOU HEAR WHAT MY ROOMMATE DID (first, my skincare routine)",
      actionCue: "HOLD RIGHT EDGE 2× TO THE TWIST!",
      progressNeededMs: 3700,
      durationMs: 3150,
      comments: [
        { user: "impatient_pro", text: "2x speed saved my life" },
        { user: "twist_tales", text: "bro dragged the intro even longer" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.FASTFORWARD,
      handle: "@glacial_unboxer",
      copycatOf: "@twist_tales",
      copycatLabel: "PARODY SLOW-MO",
      sound: "♫ 0.25x Tape-Cut ASMR",
      caption: "20-second backstory before cutting ONE strip of cardboard tape...",
      actionCue: "BLAST 2× SPEED RIGHT NOW!",
      progressNeededMs: 3600,
      durationMs: 2950,
      comments: [
        { user: "tape_rage", text: "I need a 4x button for this" }
      ]
    }
  },

  // 7. "How I Got The Result in 4 Steps" (14.7x viral format) -> BOOKMARK
  {
    id: "four-step-reveal",
    visual: "four_steps",
    trendTag: "#4StepReveal",
    palette: { bg1: "#09140d", bg2: "#122b1b", primary: "#c8ff2e", accent: "#22e5ff" },
    og: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@fourstep_pro",
      sound: "♫ Crisp Pop-Pop-Pop-Ding",
      caption: "How I turned $12 thrifted frames into a $300 gallery wall in 4 steps",
      actionCue: "BOOKMARK BEFORE STEP 4 VANISHES!",
      durationMs: 4000,
      comments: [
        { user: "step4_blinked", text: "why is step 4 only 0.2 seconds long" },
        { user: "bookmark_gang", text: "saved so fast I cracked my screen" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@midnight_taco_chef",
      copycatOf: "@fourstep_pro",
      copycatLabel: "REMIX OF @fourstep_pro",
      sound: "♫ Sizzle + Bell Ding",
      caption: "Secret 3-Ingredient Midnight Crispy Taco in 4 rapid steps",
      actionCue: "BOOKMARK THE TACO RECIPE!",
      durationMs: 3450,
      comments: [
        { user: "2am_craving", text: "making this at 2:14am rn" },
        { user: "taco_archivist", text: "instant favorite" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@sigma_grind_bot",
      copycatOf: "@fourstep_pro",
      copycatLabel: "FAKE GURU KNOCKOFF",
      sound: "♫ Overused Phonk Cowbell",
      caption: "4 steps to make $99,999/hr: Step 1 buy my $499 course...",
      actionCue: "FAKE GURU — SWIPE UP FAST!",
      skipWindowMs: 1180,
      durationMs: 2900,
      comments: [
        { user: "course_skeptic", text: "always step 1 lmao" }
      ]
    }
  },

  // 8. "Two Options, Pick the Winner" (5.5x viral format) -> EYELOCK
  {
    id: "two-options",
    visual: "two_options",
    trendTag: "#TwoOptions",
    palette: { bg1: "#0c0f18", bg2: "#161d2e", primary: "#22e5ff", accent: "#ff3b5c" },
    og: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@split_verdict",
      sound: "♫ Versus Synth Pulse",
      caption: "LEFT ($4 street taco) vs RIGHT ($85 gold-leaf taco) — lock onto the winner!",
      actionCue: "EYE-LOCK THE WINNING SIDE!",
      watchTargetMs: 2400,
      durationMs: 4500,
      distractions: [
        { at: 0.32, text: "💎 GOLD LEAF HYPE!", x: 0.78, y: 0.30 },
        { at: 0.62, text: "👆 VOTE IN COMMENTS", x: 0.22, y: 0.72 }
      ],
      comments: [
        { user: "taco_purist", text: "street taco clears every time" },
        { user: "split_fan", text: "my eyes stayed locked on left" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@duel_decider",
      copycatOf: "@split_verdict",
      copycatLabel: "DUET OF @split_verdict",
      sound: "♫ Arcade Versus Beat",
      caption: "Duetting @split_verdict: Neon Sneakers vs. Vintage Boots — hold gaze!",
      actionCue: "HOLD GAZE ON THE MOVING WINNER!",
      watchTargetMs: 2350,
      durationMs: 4200,
      distractions: [
        { at: 0.28, text: "⚡ FLASH SALE 99% OFF", x: 0.20, y: 0.25 },
        { at: 0.58, text: "👀 CHECK PINNED COMMENT", x: 0.78, y: 0.70 }
      ],
      comments: [
        { user: "kick_check", text: "wait they swapped sides!!" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@chaos_poll_tv",
      copycatOf: "@split_verdict",
      copycatLabel: "PARODY SPLIT-SCREEN",
      sound: "♫ Glitch Quiz Buzzer",
      caption: "100 Duck-Sized Horses vs 1 Horse-Sized Duck — track the champ!",
      actionCue: "EYE-LOCK THE CHAMP TO 100%!",
      watchTargetMs: 2300,
      durationMs: 4000,
      distractions: [
        { at: 0.22, text: "🦆 DUCK AGENDA", x: 0.76, y: 0.24 },
        { at: 0.50, text: "🐴 NEIGH ALERT", x: 0.22, y: 0.68 },
        { at: 0.72, text: "🔔 SUBSCRIBE POPUP", x: 0.76, y: 0.74 }
      ],
      comments: [
        { user: "duck_tactics", text: "never underestimate the giant duck" }
      ]
    }
  },

  // 9. Domino Spiral Wave (Oddly Satisfying) -> EYELOCK
  {
    id: "domino-spiral",
    visual: "domino_spiral",
    trendTag: "#DominoSpiral",
    palette: { bg1: "#081214", bg2: "#102428", primary: "#c8ff2e", accent: "#ff3b5c" },
    og: {
      gesture: GESTURE_TYPES.EYELOCK,
      handle: "@domino_zen",
      sound: "♫ 10,000 Tile Clatter Wave",
      caption: "10,000 neon dominos spiraling inward — stay locked on the wavefront!",
      actionCue: "TRACK THE DOMINO WAVE WITH GAZE!",
      watchTargetMs: 2450,
      durationMs: 4600,
      distractions: [
        { at: 0.40, text: "🎁 FREE GIFT BOX!", x: 0.78, y: 0.26 },
        { at: 0.70, text: "😱 WAIT DID ONE MISS?", x: 0.20, y: 0.74 }
      ],
      comments: [
        { user: "clack_asmr", text: "that sound cured my insomnia" },
        { user: "steady_hands", text: "imagine sneezing on tile 9,999" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@domino_remix_kid",
      copycatOf: "@domino_zen",
      copycatLabel: "REMIX OF @domino_zen",
      sound: "♫ Clack-Clack-BOOM Bass Drop",
      caption: "Remixed @domino_zen so the final domino launches a confetti cannon!",
      actionCue: "DOUBLE-TAP THE FINAL BOOM!",
      peakStart: 0.56,
      peakEnd: 0.80,
      durationMs: 3800,
      comments: [
        { user: "confetti_fan", text: "WORTH THE WAIT" },
        { user: "domino_zen", text: "okay that ending was fire" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@never_falls_troll",
      copycatOf: "@domino_zen",
      copycatLabel: "LOOP TROLL KNOCKOFF",
      sound: "♫ Infinite Shepard Tone",
      caption: "WAIT FOR THE LAST DOMINO TO FALL (it's a 1-second loop)",
      actionCue: "FAKE LOOP TROLL — SWIPE UP!",
      skipWindowMs: 1150,
      durationMs: 2900,
      comments: [
        { user: "watched_40s", text: "I watched this 12 times before realizing 😭" }
      ]
    }
  },

  // 10. Kinetic Sand Slice / Pendulum Resonance -> LIKE
  {
    id: "kinetic-slice",
    visual: "kinetic_sand",
    trendTag: "#KineticSlice",
    palette: { bg1: "#140b12", bg2: "#261221", primary: "#ff3b5c", accent: "#22e5ff" },
    og: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@sand_asmr",
      sound: "♫ Hot Knife Crispy Sand Crunch",
      caption: "1000° Glowing Blade vs. Layered Neon Kinetic Sand — hit the crunch!",
      actionCue: "DOUBLE-TAP ON THE CLEAN SLICE!",
      peakStart: 0.52,
      peakEnd: 0.80,
      durationMs: 4100,
      comments: [
        { user: "tingles_hq", text: "the clean split omg" },
        { user: "slice_addict", text: "double tapped automatically" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@pendulum_wave_lab",
      copycatOf: "@sand_asmr",
      copycatLabel: "REMIX OF @sand_asmr",
      sound: "♫ Harmonic Pendulum Chime",
      caption: "Synced 9 glowing pendulums to slice the sand on the exact beat drop!",
      actionCue: "DOUBLE-TAP THE HARMONIC SYNC!",
      peakStart: 0.52,
      peakEnd: 0.74,
      durationMs: 3650,
      comments: [
        { user: "physics_nerd", text: "when all 9 aligned I ascended" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@laser_butter_pro",
      copycatOf: "@sand_asmr",
      copycatLabel: "HYPER-SPEED REMIX",
      sound: "♫ Sub-Bass Laser Crisp",
      caption: "Plasma knife slices rainbow sandcube at 200% speed!",
      actionCue: "DOUBLE-TAP THE PLASMA SPLIT!",
      peakStart: 0.54,
      peakEnd: 0.73,
      durationMs: 3100,
      comments: [
        { user: "crispy_ears", text: "pure dopamine" }
      ]
    }
  },

  // 11. Raccoon Porch Cam Heist -> FASTFORWARD / LIKE
  {
    id: "porch-heist",
    visual: "raccoon_heist",
    trendTag: "#PorchHeist",
    palette: { bg1: "#070c10", bg2: "#101e26", primary: "#c8ff2e", accent: "#22e5ff" },
    og: {
      gesture: GESTURE_TYPES.FASTFORWARD,
      handle: "@porch_cam_tx",
      sound: "♫ 3AM Night-Vision Cricket Hum",
      caption: "Security cam caught 3 raccoons planning a trash-can heist (slow stalk...)",
      actionCue: "HOLD RIGHT EDGE 2× TO THE HEIST!",
      progressNeededMs: 3750,
      durationMs: 3350,
      comments: [
        { user: "trash_panda", text: "they had a lookout and everything" },
        { user: "ring_addict", text: "2x right to when the lid pops" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.LIKE,
      handle: "@rooftop_hoverflip",
      copycatOf: "@porch_cam_tx",
      copycatLabel: "STUNT REMIX",
      sound: "♫ Retro Synth Stunt Horn",
      caption: "Porch raccoon stole my hoverboard and landed a clean backflip!!",
      actionCue: "DOUBLE-TAP THE LANDING PEAK!",
      peakStart: 0.52,
      peakEnd: 0.76,
      durationMs: 3700,
      comments: [
        { user: "skate_judge", text: "10/10 form from the raccoon" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.FASTFORWARD,
      handle: "@cctv_dramatic",
      copycatOf: "@porch_cam_tx",
      copycatLabel: "PARODY CAM",
      sound: "♫ Slow-Mo Mission Impossible Kazoo",
      caption: "Possum takes 45 seconds to decide if a pizza crust is a trap...",
      actionCue: "HOLD 2× SPEED TO THE YOINK!",
      progressNeededMs: 3550,
      durationMs: 2950,
      comments: [
        { user: "pizza_guard", text: "he really weighed his options" }
      ]
    }
  },

  // 12. Secret Midnight Taco / Hidden Code Drop -> BOOKMARK
  {
    id: "secret-drop",
    visual: "secret_drop",
    trendTag: "#SecretDrop",
    palette: { bg1: "#120c07", bg2: "#26190c", primary: "#ffd166", accent: "#c8ff2e" },
    og: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@rare_drop_hq",
      sound: "♫ Vault Unlock Chime",
      caption: "Hidden arcade cheat code + secret menu item flashing for 3 seconds!",
      actionCue: "TAP BOOKMARK TO SAVE THE DROP!",
      durationMs: 3900,
      comments: [
        { user: "vault_hunter", text: "WAIT IT ACTUALLY WORKED" },
        { user: "quick_thumb", text: "bookmarked before it gets deleted" }
      ]
    },
    copycat: {
      gesture: GESTURE_TYPES.BOOKMARK,
      handle: "@secret_menu_plug",
      copycatOf: "@rare_drop_hq",
      copycatLabel: "COPYCAT OF @rare_drop_hq",
      sound: "♫ Cash Register Ding",
      caption: "Verified @rare_drop_hq's trick + added the off-menu crunch glaze!",
      actionCue: "BOOKMARK BEFORE IT EXPIRES!",
      durationMs: 3350,
      comments: [
        { user: "foodie_spy", text: "gatekeep this pls" }
      ]
    },
    parody: {
      gesture: GESTURE_TYPES.SKIP,
      handle: "@fake_drop_bot",
      copycatOf: "@rare_drop_hq",
      copycatLabel: "BOT KNOCKOFF",
      sound: "♫ Glitchy Text-to-Speech",
      caption: "COMMENT 'CODE' 50 TIMES AND FOLLOW 9 ACCOUNTS FOR NOTHING!",
      actionCue: "ENGAGEMENT FARM — SWIPE UP!",
      skipWindowMs: 1120,
      durationMs: 2800,
      comments: [
        { user: "real_human", text: "bot trap, next!!" }
      ]
    }
  }
];

/**
 * LIVE Stream cards mixed occasionally right into the same endless FYP feed!
 */
export const LIVE_ARCHETYPES = [
  {
    id: "live-heart-goal",
    visual: "live_hearts",
    isLive: true,
    viewers: "14.2K",
    trendTag: "#LiveHeartGoal",
    palette: { bg1: "#180710", bg2: "#2d0b1c", primary: "#ff3b5c", accent: "#c8ff2e" },
    gesture: GESTURE_TYPES.LIVE_TAP,
    handle: "@dj_neon_live",
    sound: "♫ LIVE Club Bass Loop",
    caption: "🔴 LIVE BONUS: Mash taps to hit the Heart Goal before the beat drops!",
    actionCue: "TAP FAST FOR THE LIVE HEART GOAL!",
    tapsRequired: 6,
    durationMs: 3900,
    liveChat: [
      { user: "rave_cat", text: "TAPPING LIKE CRAZY 🔥" },
      { user: "synth_kid", text: "ALMOST AT GOAL!!" },
      { user: "neon_vip", text: "DROP THE BASS!!" },
      { user: "vibe_bot", text: "❤️❤️❤️❤️❤️" }
    ]
  },
  {
    id: "live-npc-bait",
    visual: "live_npc",
    isLive: true,
    viewers: "8.9K",
    trendTag: "#NPCLiveBait",
    palette: { bg1: "#141008", bg2: "#2b1d0c", primary: "#ffd166", accent: "#ff3b5c" },
    gesture: GESTURE_TYPES.SKIP,
    handle: "@icecream_npc_99",
    sound: "♫ 'Mmm Ice Cream So Good' Loop",
    caption: "🔴 LIVE: MMM ICE CREAM SO GOOD! GIFT A GALAXY FOR FAKE GIVEAWAY!",
    actionCue: "NPC GIVEAWAY LIVE — SWIPE RIGHT PAST!",
    skipWindowMs: 1350,
    durationMs: 3200,
    liveChat: [
      { user: "confused_dad", text: "why is he holding a hair straightener" },
      { user: "swipe_fast", text: "GET ME OUT OF THIS LIVE" },
      { user: "gang_gang", text: "yes yes yes" }
    ]
  }
];
