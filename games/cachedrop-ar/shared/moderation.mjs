// CacheDrop AR — Artifact Capsule moderation pre-screen (isomorphic).
// Rejects PII (emails / phone numbers), raw external URLs, and profanity / unsafe text
// BEFORE a drop is ever stored. Clean drops are stored as PENDING_REVIEW for a human moderator.

export const SHELL_COLORS = ["#f5b841", "#14f195", "#2997ff", "#ff7a3d", "#c9d1d9", "#d94f70"];
export const SIGIL_GLYPHS = ["anchor", "compass", "peak", "wave", "star", "spiral", "key", "eye"];

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

// Word list kept deliberately short and focused on slurs/profanity/threats.
const BLOCKED_WORDS = [
  "fuck", "shit", "bitch", "asshole", "bastard", "dick", "cunt", "piss", "slut", "whore",
  "nigger", "nigga", "faggot", "retard", "kike", "spic", "chink", "tranny",
  "kill yourself", "kys", "rape", "porn", "nazi", "suicide"
];

const EMAIL_RE = /[a-z0-9._%+\-]+\s*(?:@|\(at\)|\[at\]|\sat\s)\s*[a-z0-9\-]+\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*[a-z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\s().\-]*){7,}/;
const URL_RE = /(?:https?:\/\/|www\.|\b[a-z0-9\-]+\.(?:com|net|org|io|gg|xyz|co|me|app|dev|info|biz|ly|tv|us|ru|cn)\b|\b(?:t\.me|bit\.ly|discord\.gg)\b)/i;
const HANDLE_CONTACT_RE = /\b(?:snap(?:chat)?|insta(?:gram)?|telegram|whatsapp|kik|discord)\b\s*[:\-]?\s*@?[a-z0-9._]{3,}/i;
const ADDRESS_RE = /\b\d{1,5}\s+[a-z]+\s+(?:st|street|ave|avenue|rd|road|blvd|lane|ln|dr|drive)\b.*\b(?:apt|apartment|unit)\b/i;

export function normalizeForScreen(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$!]/g, (c) => LEET[c] || c);
}

function hasBlockedWord(text) {
  const norm = normalizeForScreen(text);
  const collapsed = norm.replace(/[^a-z ]+/g, "");
  const despaced = collapsed.replace(/\s+/g, "");
  for (const w of BLOCKED_WORDS) {
    if (w.includes(" ")) {
      if (collapsed.includes(w)) return w;
      continue;
    }
    const re = new RegExp("\\b" + w + "(?:s|es|ed|ing|er)?\\b");
    if (re.test(collapsed)) return w;
    // Obfuscated with separators: f.u.c.k
    if (w.length >= 4 && new RegExp(w.split("").join("[^a-z]{0,2}")).test(norm.replace(/\s/g, ""))) return w;
    void despaced;
  }
  return null;
}

export function screenText(text, field = "text") {
  const raw = String(text ?? "");
  const flags = [];
  if (EMAIL_RE.test(raw)) flags.push({ field, code: "PII_EMAIL", message: "Email addresses are not allowed." });
  if (PHONE_RE.test(raw)) flags.push({ field, code: "PII_PHONE", message: "Phone numbers are not allowed." });
  if (ADDRESS_RE.test(raw)) flags.push({ field, code: "PII_ADDRESS", message: "Home addresses are not allowed." });
  if (URL_RE.test(raw)) flags.push({ field, code: "EXTERNAL_URL", message: "External links are not allowed." });
  if (HANDLE_CONTACT_RE.test(raw)) flags.push({ field, code: "OFFSITE_CONTACT", message: "Off-site contact handles are not allowed." });
  const bad = hasBlockedWord(raw);
  if (bad) flags.push({ field, code: "UNSAFE_LANGUAGE", message: "Profanity or unsafe language is not allowed." });
  return flags;
}

export function validateArtifactInput(payload) {
  const errors = [];
  const p = payload && typeof payload === "object" ? payload : {};
  const title = String(p.title ?? "").trim().replace(/\s+/g, " ");
  const lore = String(p.lore ?? "").trim().replace(/\s+/g, " ");
  const hiderHandle = String(p.hiderHandle ?? "FIELD_AGENT").trim().replace(/^@+/, "").replace(/[^A-Za-z0-9_\-]/g, "_").slice(0, 20).toUpperCase() || "FIELD_AGENT";
  const sigil = String(p.sigil ?? "compass");
  const shellColor = String(p.shellColor ?? "#f5b841").toLowerCase();
  const buildingAnchorId = String(p.buildingAnchorId ?? "").trim();

  if (title.length < 3 || title.length > 40) errors.push({ field: "title", code: "LENGTH", message: "Title must be 3-40 characters." });
  if (lore.length < 3 || lore.length > 180) errors.push({ field: "lore", code: "LENGTH", message: "Lore note must be 3-180 characters." });
  if (!SIGIL_GLYPHS.includes(sigil)) errors.push({ field: "sigil", code: "SIGIL", message: "Unknown sigil pattern." });
  if (!SHELL_COLORS.includes(shellColor)) errors.push({ field: "shellColor", code: "COLOR", message: "Unknown capsule shell color." });
  if (!/^[A-Za-z0-9_\-]{4,48}$/.test(buildingAnchorId)) errors.push({ field: "buildingAnchorId", code: "ANCHOR", message: "Pick a scanned building anchor." });

  const flags = [
    ...screenText(title, "title"),
    ...screenText(lore, "lore"),
    ...screenText(hiderHandle, "hiderHandle")
  ];
  return {
    ok: errors.length === 0 && flags.length === 0,
    errors,
    flags,
    clean: { title, lore, hiderHandle, sigil, shellColor, buildingAnchorId }
  };
}
