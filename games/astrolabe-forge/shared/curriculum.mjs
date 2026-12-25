// Astrolabe Forge — curriculum data (100% original copy).
// Inspired by the energy-first, ground-up teaching order:
// Polarity -> Modalities -> Elements -> Sign Deduction -> Planets & Houses -> Synthesis.

export const POLARITIES = {
  active: {
    id: "active",
    name: "Active",
    alt: "Outward",
    verb: "moves energy outward",
    essence: "Expressive, initiating, directed toward the world. It acts, projects, and reaches out.",
    elements: ["Fire", "Air"],
  },
  receptive: {
    id: "receptive",
    name: "Receptive",
    alt: "Inward",
    verb: "draws energy inward",
    essence: "Responsive, absorbing, directed toward inner experience. It receives, holds, and reflects.",
    elements: ["Earth", "Water"],
  },
};

export const MODALITIES = {
  Cardinal: {
    name: "Cardinal",
    verb: "spark & initiate",
    essence: "Cardinal energy starts things. It opens a season, launches a plan, and pushes a new direction into motion.",
    season: "Each Cardinal sign opens a season.",
  },
  Fixed: {
    name: "Fixed",
    verb: "hold & sustain",
    essence: "Fixed energy holds steady. It keeps a season at full strength, maintains what was started, and resists being pushed off course.",
    season: "Each Fixed sign sits in the heart of a season.",
  },
  Mutable: {
    name: "Mutable",
    verb: "adapt & bridge",
    essence: "Mutable energy adjusts and transitions. It closes one season and prepares the bridge into the next.",
    season: "Each Mutable sign closes a season.",
  },
};

export const ELEMENTS = {
  Fire: {
    name: "Fire",
    gift: "will & action",
    essence: "Fire is spark, courage, enthusiasm, and the urge to act. It is good at starting, inspiring, and asserting.",
    polarity: "active",
    color: "#e0762f",
  },
  Earth: {
    name: "Earth",
    gift: "tangible & build",
    essence: "Earth is practical, sensory, and steady. It is good at building, maintaining, and making things real.",
    polarity: "receptive",
    color: "#8a9a4b",
  },
  Air: {
    name: "Air",
    gift: "ideas & connect",
    essence: "Air is thought, language, and exchange. It is good at reasoning, communicating, and linking people and ideas.",
    polarity: "active",
    color: "#d9c27a",
  },
  Water: {
    name: "Water",
    gift: "feeling & depth",
    essence: "Water is emotion, intuition, and empathy. It is good at sensing moods, bonding, and understanding what lies beneath.",
    polarity: "receptive",
    color: "#4f8fa8",
  },
};

// Zodiac order, starting at Aries (index 0).
export const SIGNS = [
  { name: "Aries", glyph: "\u2648", element: "Fire", modality: "Cardinal" },
  { name: "Taurus", glyph: "\u2649", element: "Earth", modality: "Fixed" },
  { name: "Gemini", glyph: "\u264A", element: "Air", modality: "Mutable" },
  { name: "Cancer", glyph: "\u264B", element: "Water", modality: "Cardinal" },
  { name: "Leo", glyph: "\u264C", element: "Fire", modality: "Fixed" },
  { name: "Virgo", glyph: "\u264D", element: "Earth", modality: "Mutable" },
  { name: "Libra", glyph: "\u264E", element: "Air", modality: "Cardinal" },
  { name: "Scorpio", glyph: "\u264F", element: "Water", modality: "Fixed" },
  { name: "Sagittarius", glyph: "\u2650", element: "Fire", modality: "Mutable" },
  { name: "Capricorn", glyph: "\u2651", element: "Earth", modality: "Cardinal" },
  { name: "Aquarius", glyph: "\u2652", element: "Air", modality: "Fixed" },
  { name: "Pisces", glyph: "\u2653", element: "Water", modality: "Mutable" },
].map((s, i) => ({
  ...s,
  index: i,
  polarity: ELEMENTS[s.element].polarity,
}));

export function signPolarity(sign) {
  return ELEMENTS[sign.element].polarity;
}

/** Derive a sign from Element + Modality. Returns the sign object or null. */
export function deriveSign(element, modality) {
  const e = normalizeElement(element);
  const m = normalizeModality(modality);
  if (!e || !m) return null;
  return SIGNS.find((s) => s.element === e && s.modality === m) || null;
}

export function normalizeElement(x) {
  if (!x) return null;
  const k = String(x).trim().toLowerCase();
  return Object.keys(ELEMENTS).find((e) => e.toLowerCase() === k) || null;
}
export function normalizeModality(x) {
  if (!x) return null;
  const k = String(x).trim().toLowerCase();
  return Object.keys(MODALITIES).find((e) => e.toLowerCase() === k) || null;
}

export function signByName(name) {
  const k = String(name || "").trim().toLowerCase();
  return SIGNS.find((s) => s.name.toLowerCase() === k) || null;
}

/** Why a sign is what it is, in plain energy language. */
export function explainSign(sign) {
  const el = ELEMENTS[sign.element];
  const mo = MODALITIES[sign.modality];
  const pol = POLARITIES[sign.polarity];
  return (
    sign.name + " = " + sign.modality + " + " + sign.element + ". " +
    mo.name + " energy (" + mo.verb + ") working through " + el.name + " (" + el.gift + "). " +
    "Because " + el.name + " is " + pol.name.toLowerCase() + ", " + sign.name + " is " + pol.name.toLowerCase() + " too."
  );
}

export const PLANETS = [
  { name: "Sun", glyph: "\u2609", verb: "shine & express the core self", role: "identity, vitality, and what you are here to express", key: "core self" },
  { name: "Moon", glyph: "\u263D", verb: "feel & seek comfort", role: "emotions, instincts, habits, and what makes you feel safe", key: "feelings" },
  { name: "Mercury", glyph: "\u263F", verb: "think & communicate", role: "the mind, speech, learning, and exchanging information", key: "mind" },
  { name: "Venus", glyph: "\u2640", verb: "attract & value", role: "love, beauty, pleasure, and what you find worthwhile", key: "love" },
  { name: "Mars", glyph: "\u2642", verb: "act & assert", role: "drive, desire, courage, and how you go after what you want", key: "drive" },
  { name: "Jupiter", glyph: "\u2643", verb: "expand & seek meaning", role: "growth, optimism, faith, and the search for bigger horizons", key: "growth" },
  { name: "Saturn", glyph: "\u2644", verb: "structure & limit", role: "discipline, responsibility, boundaries, and lessons earned over time", key: "discipline" },
  { name: "Uranus", glyph: "\u2645", verb: "disrupt & liberate", role: "sudden change, originality, rebellion, and the urge to break free", key: "change" },
  { name: "Neptune", glyph: "\u2646", verb: "dream & dissolve", role: "imagination, spirituality, illusion, and dissolving boundaries", key: "dreams" },
  { name: "Pluto", glyph: "\u2647", verb: "transform & empower", role: "deep change, power, endings that lead to rebirth", key: "transformation" },
];

export const HOUSES = [
  { num: 1, name: "1st House", arena: "self & appearance", detail: "identity, body, and how you meet the world", natural: "Aries" },
  { num: 2, name: "2nd House", arena: "money & values", detail: "possessions, income, and what you value", natural: "Taurus" },
  { num: 3, name: "3rd House", arena: "communication & neighbors", detail: "everyday talk, siblings, short trips, and early learning", natural: "Gemini" },
  { num: 4, name: "4th House", arena: "home & roots", detail: "family, home, ancestry, and your private foundation", natural: "Cancer" },
  { num: 5, name: "5th House", arena: "creativity & play", detail: "romance, fun, children, and creative self-expression", natural: "Leo" },
  { num: 6, name: "6th House", arena: "work & health", detail: "daily routines, service, habits, and wellbeing", natural: "Virgo" },
  { num: 7, name: "7th House", arena: "partnership", detail: "one-to-one relationships, marriage, and open rivals", natural: "Libra" },
  { num: 8, name: "8th House", arena: "shared resources & intimacy", detail: "joint finances, deep bonds, and transformation", natural: "Scorpio" },
  { num: 9, name: "9th House", arena: "beliefs & far journeys", detail: "philosophy, higher learning, travel, and worldview", natural: "Sagittarius" },
  { num: 10, name: "10th House", arena: "career & reputation", detail: "public role, ambition, and achievement", natural: "Capricorn" },
  { num: 11, name: "11th House", arena: "friends & community", detail: "groups, allies, networks, and hopes for the future", natural: "Aquarius" },
  { num: 12, name: "12th House", arena: "solitude & the unconscious", detail: "retreat, hidden matters, dreams, and the inner world", natural: "Pisces" },
];

export const ASPECTS = [
  { name: "Conjunction", glyph: "\u260C", angle: 0, tone: "blend", phrase: "fuse together and amplify each other", kind: "blending" },
  { name: "Sextile", glyph: "\u26B9", angle: 60, tone: "opportunity", phrase: "offer each other an easy opportunity that rewards a little effort", kind: "harmonious" },
  { name: "Square", glyph: "\u25A1", angle: 90, tone: "friction", phrase: "create friction that pushes for action and growth", kind: "challenging" },
  { name: "Trine", glyph: "\u25B3", angle: 120, tone: "flow", phrase: "flow together naturally and easily", kind: "harmonious" },
  { name: "Opposition", glyph: "\u260D", angle: 180, tone: "tug-of-war", phrase: "pull against each other, asking for balance between two sides", kind: "challenging" },
];

export const WORLDS = [
  {
    id: 1, key: "polarity", title: "Divide in Half", subtitle: "Polarity",
    rounds: 8,
    lesson: "Before any sign names, split all energy in two: Active energy moves outward and expresses; Receptive energy draws inward and absorbs. Fire and Air are active. Earth and Water are receptive.",
    goal: "Feel whether a moment pushes outward or draws inward.",
  },
  {
    id: 2, key: "modalities", title: "Divide in Threes", subtitle: "Modalities",
    rounds: 8,
    lesson: "Next, split energy three ways by how it moves through time: Cardinal sparks and initiates, Fixed holds and sustains, Mutable adapts and bridges. Watch the seasons: each begins, holds, then turns.",
    goal: "Spot whether energy is starting, sustaining, or transitioning.",
  },
  {
    id: 3, key: "elements", title: "The Four Elements", subtitle: "Elements",
    rounds: 8,
    lesson: "Now split by what the energy is made of: Fire (will & action), Earth (tangible & build), Air (ideas & connect), Water (feeling & depth). Elements also carry polarity: Fire and Air outward, Earth and Water inward.",
    goal: "Recognize what each element is good at and how elements mix.",
  },
  {
    id: 4, key: "forge", title: "The Sign Forge", subtitle: "Deduction, not memorization",
    rounds: 12,
    lesson: "Every sign is just one Element plus one Modality. Three modalities times four elements gives exactly twelve signs. Set the rings on the astrolabe and read off the sign where they cross. The wheel's order follows from this: modalities cycle Cardinal, Fixed, Mutable while elements cycle Fire, Earth, Air, Water.",
    goal: "Derive all 12 signs from Element + Modality.",
  },
  {
    id: 5, key: "actors", title: "Actors & Stages", subtitle: "Planets & Houses",
    rounds: 10,
    lesson: "Planets are the actors: each is a living verb, like Mars 'to act' or Venus 'to attract'. Houses are the stages: twelve arenas of life, from the 1st (self) to the 10th (career) to the 12th (solitude). A planet shows WHAT is happening; a house shows WHERE in life.",
    goal: "Match planets to their verbs and houses to their life arenas.",
  },
  {
    id: 6, key: "synthesis", title: "Live Chart Synthesis", subtitle: "Boss Reading",
    rounds: 8,
    lesson: "Put it all together. Planet (the actor) + Sign (how it behaves: its element and modality) + House (where in life) + Aspect (how it talks to another planet). Read each piece as energy, then weave them into one plain-English sentence.",
    goal: "Turn Planet + Sign + House + Aspect into an intuitive reading.",
  },
];

// ---------- Scenario banks (original) ----------

export const POLARITY_SCENARIOS = [
  { text: "At a party, Jordan walks straight into the room, starts conversations, and pulls people onto the dance floor.", answer: "active" },
  { text: "After a long day, Sam curls up with tea, replays the day's conversations, and quietly sorts out how they feel.", answer: "receptive" },
  { text: "A coach shouts encouragement from the sideline and rallies the whole team before the final play.", answer: "active" },
  { text: "A gardener kneels in the soil, feels its moisture, and waits to see what the plants need.", answer: "receptive" },
  { text: "Riley pitches a brand-new idea in the meeting and volunteers to lead it before anyone else speaks.", answer: "active" },
  { text: "A listener nods, takes in every word, and reflects back what the other person meant.", answer: "receptive" },
  { text: "A street performer leaps onto a crate and belts out a song to a passing crowd.", answer: "active" },
  { text: "Someone sits by a lake at dusk, letting the stillness settle their thoughts.", answer: "receptive" },
  { text: "A debater jumps in with a bold claim and pushes the argument forward.", answer: "active" },
  { text: "A nurse notices a patient's small wince and gently adjusts the pillow without being asked.", answer: "receptive" },
  { text: "An entrepreneur launches a pop-up shop overnight and hands flyers to everyone on the block.", answer: "active" },
  { text: "A potter slowly shapes clay, responding to how it moves under their hands.", answer: "receptive" },
  { text: "A kid races to the front of the line to be first on the roller coaster.", answer: "active" },
  { text: "A friend keeps a secret safe and holds space while you cry.", answer: "receptive" },
  { text: "A hiker charges up the ridge, eager to reach the summit and shout from the top.", answer: "active" },
  { text: "A chef tastes the sauce, pauses, and adjusts the seasoning by feel.", answer: "receptive" },
];

export const MODALITY_SCENARIOS = [
  { text: "On the first morning of spring, someone plants the very first seeds and kicks off the garden project.", answer: "Cardinal" },
  { text: "Midsummer, the gardener waters every day without fail, keeping the garden thriving through the heat.", answer: "Fixed" },
  { text: "As summer fades, the gardener harvests, composts old plants, and prepares the beds for autumn.", answer: "Mutable" },
  { text: "A founder launches a startup from a napkin sketch and rallies the first hires.", answer: "Cardinal" },
  { text: "A manager keeps the same reliable process running smoothly for five years, refusing to let standards slip.", answer: "Fixed" },
  { text: "A consultant parachutes into a messy handover and reshapes the plan to fit whatever the new team needs.", answer: "Mutable" },
  { text: "Someone calls the first meeting, sets the agenda, and gets the group moving.", answer: "Cardinal" },
  { text: "A friend stays loyal through thick and thin, showing up the same way every single week.", answer: "Fixed" },
  { text: "A traveler's flight is cancelled, so they shrug, reroute through two cities, and enjoy the detour.", answer: "Mutable" },
  { text: "The opening whistle blows and the striker sprints forward to start the attack.", answer: "Cardinal" },
  { text: "A goalkeeper holds the line for ninety minutes, steady and immovable.", answer: "Fixed" },
  { text: "A midfielder switches roles constantly, defending one minute and attacking the next.", answer: "Mutable" },
  { text: "New Year's Day: someone announces a fresh goal and signs up for the class that afternoon.", answer: "Cardinal" },
  { text: "A sculptor works the same block of stone for months, patient and determined.", answer: "Fixed" },
  { text: "A translator shifts tone and phrasing to suit each new audience.", answer: "Mutable" },
  { text: "Someone proposes a new tradition and hosts the very first gathering.", answer: "Cardinal" },
  { text: "A librarian guards the archive carefully, keeping every record exactly in order.", answer: "Fixed" },
  { text: "At the end of a project, a team lead wraps up loose ends and hands off smoothly to the next phase.", answer: "Mutable" },
];

export const ELEMENT_SCENARIOS = [
  { text: "A daredevil grabs the mic, fires up the crowd, and charges ahead on pure enthusiasm.", answer: "Fire" },
  { text: "A builder measures twice, lays each brick carefully, and finishes a wall that will last decades.", answer: "Earth" },
  { text: "Two friends debate an idea for hours, trading arguments and connecting concepts.", answer: "Air" },
  { text: "A poet writes about grief so honestly that readers feel their own hearts open.", answer: "Water" },
  { text: "Someone volunteers first for the risky climb because the challenge excites them.", answer: "Fire" },
  { text: "A cook kneads dough, smells the herbs, and cares about texture and taste.", answer: "Earth" },
  { text: "A journalist asks sharp questions and explains a complicated story clearly.", answer: "Air" },
  { text: "A counselor senses the sadness behind a client's smile and responds with compassion.", answer: "Water" },
  { text: "An athlete's competitive spark turns a boring practice into a personal contest.", answer: "Fire" },
  { text: "A saver tracks every expense and builds a steady emergency fund.", answer: "Earth" },
  { text: "A host introduces strangers at a dinner party and keeps the conversation flowing.", answer: "Air" },
  { text: "A musician plays a slow song that makes the whole room go quiet and teary.", answer: "Water" },
  { text: "A leader's bold vision and courage inspire others to take action.", answer: "Fire" },
  { text: "A carpenter sands a table until the grain feels perfectly smooth.", answer: "Earth" },
  { text: "A student maps out a theory with diagrams, logic, and clear definitions.", answer: "Air" },
  { text: "A friend dreams vividly and trusts gut feelings about people.", answer: "Water" },
];

export const ELEMENT_INTERACTIONS = [
  { a: "Fire", b: "Air", relation: "feed", text: "Air feeds Fire: ideas and conversation fan the flames of enthusiasm, so these two tend to energize each other." },
  { a: "Earth", b: "Water", relation: "feed", text: "Water nourishes Earth: feeling and care help practical things grow, so these two tend to support each other." },
  { a: "Fire", b: "Water", relation: "challenge", text: "Fire and Water can clash: hot action meets deep feeling, and steam rises until each learns the other's pace." },
  { a: "Earth", b: "Air", relation: "challenge", text: "Earth and Air can clash: practical, tangible needs meet abstract ideas, and each has to translate for the other." },
  { a: "Fire", b: "Earth", relation: "differ", text: "Fire wants to leap and act; Earth wants to test and build slowly. Together they can turn sparks into lasting results." },
  { a: "Air", b: "Water", relation: "differ", text: "Air processes through thinking; Water processes through feeling. Together they can put words to emotions." },
];

export const PLANET_SCENARIOS = [
  { text: "The part of you that wants to shine, be recognized, and express who you truly are.", answer: "Sun" },
  { text: "The instinct that craves comfort, reacts emotionally, and remembers childhood habits.", answer: "Moon" },
  { text: "The urge to ask questions, write messages, and figure out how things work.", answer: "Mercury" },
  { text: "The pull toward beauty, affection, and the things you find pleasant and worthwhile.", answer: "Venus" },
  { text: "The drive to compete, pursue a goal, and assert yourself when challenged.", answer: "Mars" },
  { text: "The optimism that seeks growth, adventure, and a bigger sense of meaning.", answer: "Jupiter" },
  { text: "The voice that says 'do the work, respect the limit, earn it over time.'", answer: "Saturn" },
  { text: "The sudden jolt that breaks routine, sparks invention, and demands freedom.", answer: "Uranus" },
  { text: "The dreamy haze of imagination, music, and spiritual longing that blurs hard edges.", answer: "Neptune" },
  { text: "The deep force that tears something down so it can be reborn, transformed.", answer: "Pluto" },
];

export const HOUSE_SCENARIOS = [
  { text: "Choosing a new haircut and deciding how you want to come across on a first impression.", answer: 1 },
  { text: "Checking your bank balance and deciding what your paycheck is really worth to you.", answer: 2 },
  { text: "Texting your sibling and chatting with the neighbor about the street's news.", answer: 3 },
  { text: "Renovating the family kitchen and looking through old photos of your grandparents.", answer: 4 },
  { text: "Painting for fun, going on a first date, and playing games with kids.", answer: 5 },
  { text: "Organizing your daily schedule, meal-prepping, and booking a check-up.", answer: 6 },
  { text: "Negotiating with a business partner or planning a wedding with your spouse.", answer: 7 },
  { text: "Sorting out a shared loan, an inheritance, and the deepest emotional bonds.", answer: 8 },
  { text: "Booking a trip abroad and studying philosophy at university.", answer: 9 },
  { text: "Giving a keynote, earning a promotion, and building your public reputation.", answer: 10 },
  { text: "Joining a community club and brainstorming hopes for the future with friends.", answer: 11 },
  { text: "Retreating alone to meditate, process dreams, and rest away from the world.", answer: 12 },
];

export const ASPECT_SCENARIOS = [
  { text: "Two planets sit in the same spot of the wheel, blending into one combined voice.", answer: "Conjunction" },
  { text: "Two planets are 60° apart, offering a friendly opening that pays off with a little effort.", answer: "Sextile" },
  { text: "Two planets are 90° apart, rubbing against each other and creating tension that demands action.", answer: "Square" },
  { text: "Two planets are 120° apart, cooperating so naturally it feels effortless.", answer: "Trine" },
  { text: "Two planets face each other across the wheel, 180° apart, pulling in opposite directions.", answer: "Opposition" },
];
