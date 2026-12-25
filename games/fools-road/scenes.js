// Hand-crafted HTML5 Canvas Tarot Place & Physical Object Illustrator
// Illuminated psychedelic woodcut / stained-glass palette — all 22 Major Arcana + 18 clickable props

const PALETTES = {
  fool:            { skyTop: "#1f5f8b", skyMid: "#e8b949", skyBot: "#fae192", hill: "#2c6b63", ground: "#8c6239", accent: "#f4c852" },
  magician:        { skyTop: "#2b4d7a", skyMid: "#e6a73c", skyBot: "#fce394", hill: "#2e7356", ground: "#6f4b2b", accent: "#e06d3b" },
  "high-priestess":{ skyTop: "#13294b", skyMid: "#2b5f8a", skyBot: "#73b8d9", hill: "#1d4568", ground: "#2a3b52", accent: "#58c4e8" },
  empress:         { skyTop: "#2b7a78", skyMid: "#e3b341", skyBot: "#f9e39d", hill: "#3b8c5a", ground: "#b88428", accent: "#3cc49c" },
  emperor:         { skyTop: "#5c1a1b", skyMid: "#c4452b", skyBot: "#f09a43", hill: "#7a261e", ground: "#4a241f", accent: "#e8643a" },
  hierophant:      { skyTop: "#233554", skyMid: "#8c5c2a", skyBot: "#e0b760", hill: "#4c3926", ground: "#52463a", accent: "#f2c94c" },
  lovers:          { skyTop: "#1e6b8c", skyMid: "#eb9a52", skyBot: "#fde19c", hill: "#377d5c", ground: "#4d8a4b", accent: "#e06377" },
  chariot:         { skyTop: "#122447", skyMid: "#2b578a", skyBot: "#e3be68", hill: "#2c4b6e", ground: "#6b5a42", accent: "#52d1c6" },
  strength:        { skyTop: "#2e5c78", skyMid: "#e69f38", skyBot: "#fae08c", hill: "#427a4d", ground: "#6e8a3b", accent: "#f09a36" },
  hermit:          { skyTop: "#0e1d36", skyMid: "#1e3d5c", skyBot: "#5c8aa8", hill: "#274763", ground: "#c8dae6", accent: "#f5d76e" },
  wheel:           { skyTop: "#133b5c", skyMid: "#2c7da0", skyBot: "#f0c860", hill: "#1d5b79", ground: "#2a4a63", accent: "#48d1b5" },
  justice:         { skyTop: "#2a1b2e", skyMid: "#8f2d38", skyBot: "#e6b85c", hill: "#54232d", ground: "#6b5d54", accent: "#e8b948" },
  "hanged-man":    { skyTop: "#1d4559", skyMid: "#5b8c7a", skyBot: "#e8ca6b", hill: "#2d5c50", ground: "#4a633b", accent: "#f2c94c" },
  death:           { skyTop: "#1b2438", skyMid: "#7d3c47", skyBot: "#f2b657", hill: "#2c3547", ground: "#3b4240", accent: "#f2a65a" },
  temperance:      { skyTop: "#1e5973", skyMid: "#52a89c", skyBot: "#f5d678", hill: "#2b6e66", ground: "#3e7868", accent: "#52d1c6" },
  devil:           { skyTop: "#1a0d12", skyMid: "#5c1a1b", skyBot: "#b83b24", hill: "#331214", ground: "#241416", accent: "#f05a36" },
  tower:           { skyTop: "#101829", skyMid: "#2c3554", skyBot: "#a8442a", hill: "#22293d", ground: "#2d2a33", accent: "#ffd15c" },
  star:            { skyTop: "#0c1b36", skyMid: "#1b4965", skyBot: "#62b6cb", hill: "#1d4e5e", ground: "#264e5c", accent: "#7ae7ff" },
  moon:            { skyTop: "#0f1c38", skyMid: "#264673", skyBot: "#85a8c4", hill: "#203b5c", ground: "#2e4d4f", accent: "#e8d58a" },
  sun:             { skyTop: "#20759c", skyMid: "#f0b429", skyBot: "#fff0a6", hill: "#4a9147", ground: "#c78d3c", accent: "#ffcf40" },
  judgement:       { skyTop: "#183354", skyMid: "#b55a4a", skyBot: "#f5d07a", hill: "#2b526b", ground: "#2b667d", accent: "#f5b855" },
  world:           { skyTop: "#112b4a", skyMid: "#25757d", skyBot: "#f0c966", hill: "#1d5c63", ground: "#2a4759", accent: "#5ce0c8" },
};

// Natural spatial coordinates (normalized 0..1) for every symbol inside each card's scene
const SYMBOL_SLOTS = {
  "golden-sky":           { x: 0.50, y: 0.24, label: "Golden Sky" },
  "solar-disc":           { x: 0.78, y: 0.25, label: "Solar Disc" },
  "crescent-moon":        { x: 0.24, y: 0.26, label: "Crescent Moon" },
  "winged-presence":      { x: 0.50, y: 0.30, label: "Winged Presence" },
  "infinity-lemniscate":  { x: 0.50, y: 0.32, label: "Lemniscate" },
  "lightning-crown":      { x: 0.62, y: 0.28, label: "Tower Lightning" },
  "distant-mountains":    { x: 0.22, y: 0.44, label: "Mountains" },
  "twin-pillars":         { x: 0.26, y: 0.52, label: "Twin Pillars" },
  "temple-veil":          { x: 0.50, y: 0.48, label: "Temple Veil" },
  "pomegranates":         { x: 0.74, y: 0.52, label: "Pomegranates" },
  "crown-laurel":         { x: 0.50, y: 0.42, label: "Crown & Laurel" },
  "scales-sword":         { x: 0.72, y: 0.54, label: "Scales & Sword" },
  "stone-throne":         { x: 0.50, y: 0.58, label: "Stone Throne" },
  "hermit-lantern":       { x: 0.56, y: 0.46, label: "Hermit's Lantern" },
  "lion-beast":           { x: 0.68, y: 0.62, label: "Golden Lion" },
  "red-rose-white-lily":  { x: 0.34, y: 0.64, label: "Rose & Lily" },
  "flowing-water":        { x: 0.66, y: 0.67, label: "Flowing Water" },
  "iron-chains":          { x: 0.36, y: 0.62, label: "Iron Chains" },
};

// Per-card bespoke overrides so objects sit naturally on the illustrated props
const CARD_SLOT_OVERRIDES = {
  fool: {
    "red-rose-white-lily": { x: 0.38, y: 0.64 },
    "solar-disc":          { x: 0.78, y: 0.25 },
    "golden-sky":          { x: 0.48, y: 0.24 },
    "distant-mountains":   { x: 0.22, y: 0.45 },
  },
  magician: {
    "golden-sky":          { x: 0.24, y: 0.26 },
    "infinity-lemniscate": { x: 0.50, y: 0.30 },
    "red-rose-white-lily": { x: 0.74, y: 0.60 },
  },
  "high-priestess": {
    "twin-pillars":        { x: 0.24, y: 0.50 },
    "temple-veil":         { x: 0.50, y: 0.42 },
    "pomegranates":        { x: 0.76, y: 0.48 },
    "crescent-moon":       { x: 0.36, y: 0.67 },
    "flowing-water":       { x: 0.68, y: 0.68 },
    "stone-throne":        { x: 0.50, y: 0.58 },
  },
  empress: {
    "golden-sky":          { x: 0.24, y: 0.24 },
    "crown-laurel":        { x: 0.50, y: 0.34 },
    "pomegranates":        { x: 0.76, y: 0.46 },
    "red-rose-white-lily": { x: 0.28, y: 0.64 },
    "flowing-water":       { x: 0.68, y: 0.65 },
  },
  emperor: {
    "distant-mountains":   { x: 0.22, y: 0.40 },
    "crown-laurel":        { x: 0.50, y: 0.32 },
    "stone-throne":        { x: 0.50, y: 0.56 },
    "scales-sword":        { x: 0.76, y: 0.52 },
    "flowing-water":       { x: 0.26, y: 0.67 },
  },
  hermit: {
    "distant-mountains":   { x: 0.26, y: 0.46 },
    "hermit-lantern":      { x: 0.58, y: 0.44 },
  },
  tower: {
    "lightning-crown":     { x: 0.62, y: 0.27 },
    "crown-laurel":        { x: 0.40, y: 0.32 },
    "twin-pillars":        { x: 0.50, y: 0.56 },
    "distant-mountains":   { x: 0.22, y: 0.58 },
  },
  star: {
    "golden-sky":          { x: 0.50, y: 0.24 },
    "crescent-moon":       { x: 0.24, y: 0.28 },
    "flowing-water":       { x: 0.64, y: 0.66 },
  },
};

export function getSceneObjectPlacements(cardId, symbolIds, w, h, parallaxX = 0) {
  const overrides = CARD_SLOT_OVERRIDES[cardId] || {};
  const list = [];
  const used = [];
  const pxShift = parallaxX * Math.min(w * 0.035, 34);
  const mobile = w < 640;

  symbolIds.forEach((symbolId, idx) => {
    const base = overrides[symbolId] || SYMBOL_SLOTS[symbolId] || {
      x: 0.22 + ((idx % 4) * 0.19),
      y: 0.36 + (Math.floor(idx / 4) * 0.20),
      label: symbolId,
    };
    let nx = base.x;
    let ny = base.y;

    // Prevent overlap on cards with 4–6 objects
    for (let attempt = 0; attempt < 8; attempt++) {
      const clash = used.some((u) => Math.hypot((u.nx - nx) * w, (u.ny - ny) * h) < (mobile ? 64 : 84));
      if (!clash) break;
      nx = 0.18 + (((idx * 23 + attempt * 17) % 64) / 100);
      ny = 0.26 + (((idx * 19 + attempt * 13) % 42) / 100);
    }
    used.push({ nx, ny });

    const x = Math.max(46, Math.min(w - 46, nx * w + pxShift));
    const y = Math.max(h * 0.19, Math.min(h * 0.72, ny * h));
    list.push({
      symbolId,
      x,
      y,
      r: mobile ? 27 : 31,
      label: (SYMBOL_SLOTS[symbolId] && SYMBOL_SLOTS[symbolId].label) || symbolId,
    });
  });

  return list;
}

// Draw each of the 18 recurring tarot symbols as a tangible, hand-illustrated clickable object
export function drawPhysicalObject(ctx, x, y, symbolId, opts = {}) {
  const {
    t = 0,
    collected = false,
    spottedHere = false,
    hovered = false,
    highlight = false,
    scale = 1,
    color = "#f4c852",
    label = "",
  } = opts;

  const bob = Math.sin(t * 2.4 + x * 0.02) * (collected ? 1.2 : 3.2);
  const pulse = 0.5 + 0.5 * Math.sin(t * 4.2 + y * 0.02);
  const s = scale * (hovered ? 1.15 : 1);

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);

  // Living aura behind uncollected objects so players immediately spot clickable props
  if (!collected) {
    const auraR = (highlight ? 44 : 34) + pulse * 8;
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, auraR);
    g.addColorStop(0, highlight ? "rgba(255, 224, 112, 0.72)" : "rgba(250, 214, 115, 0.45)");
    g.addColorStop(0.55, spottedHere ? "rgba(82, 209, 198, 0.25)" : "rgba(244, 180, 65, 0.16)");
    g.addColorStop(1, "rgba(244, 180, 65, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle pulsing gold ring
    ctx.strokeStyle = highlight
      ? `rgba(255, 232, 130, ${0.55 + pulse * 0.45})`
      : `rgba(244, 200, 82, ${0.28 + pulse * 0.35})`;
    ctx.lineWidth = highlight ? 2.5 : 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 25 + pulse * (highlight ? 8 : 4), 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Soft emerald-gold bound glow
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
    g.addColorStop(0, "rgba(82, 209, 198, 0.28)");
    g.addColorStop(1, "rgba(82, 209, 198, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark parchment medallion backing for silhouette legibility against rich art
  ctx.fillStyle = collected ? "rgba(18, 38, 52, 0.52)" : "rgba(22, 34, 54, 0.68)";
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = collected ? "#52d1c6" : (hovered ? "#fff1b8" : "#e8b948");
  ctx.lineWidth = hovered ? 2.4 : 1.6;
  ctx.stroke();

  // Bespoke illustrated tarot prop for each of the 18 symbols
  drawSymbolArt(ctx, symbolId, t, color);

  // Orbiting tiny golden motes on uncollected objects
  if (!collected) {
    for (let i = 0; i < 3; i++) {
      const a = t * 1.6 + (i * Math.PI * 2) / 3;
      const mx = Math.cos(a) * 26;
      const my = Math.sin(a) * 22;
      ctx.fillStyle = i === 0 ? "#fff5cc" : "#f4c852";
      ctx.beginPath();
      ctx.arc(mx, my, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Small bound check jewel
    ctx.fillStyle = "#52d1c6";
    ctx.beginPath();
    ctx.arc(15, -15, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0e2230";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(12, -15);
    ctx.lineTo(14.5, -12.5);
    ctx.lineTo(18.5, -17.5);
    ctx.stroke();
  }

  // Compact floating label only on hover or active onboarding highlight
  if ((hovered || highlight) && label) {
    ctx.font = "600 11px Georgia, serif";
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(16, 26, 42, 0.88)";
    roundRect(ctx, -tw / 2, 26, tw, 20, 10);
    ctx.fill();
    ctx.strokeStyle = "rgba(244, 200, 82, 0.7)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#fdf4dc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 36);
  }

  ctx.restore();
}

function drawSymbolArt(ctx, id, t, color) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (id) {
    case "red-rose-white-lily": {
      // Stems
      ctx.strokeStyle = "#4caf6e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, 13); ctx.quadraticCurveTo(-8, 2, -6, -4);
      ctx.moveTo(6, 13); ctx.quadraticCurveTo(8, 2, 6, -4);
      ctx.stroke();
      // Red Rose (left)
      ctx.fillStyle = "#e04852";
      ctx.beginPath(); ctx.arc(-7, -5, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ff9ea3"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(-7, -5, 3.5, 0.2, Math.PI * 1.6); ctx.stroke();
      // White Lily (right)
      ctx.fillStyle = "#fcf8ec";
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
        ctx.beginPath();
        ctx.ellipse(7 + Math.cos(a) * 3.8, -4 + Math.sin(a) * 3.8, 3.6, 1.8, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(7, -4, 2, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "golden-sky": {
      // Radiant sun-arch rays
      ctx.strokeStyle = "#ffd966";
      ctx.lineWidth = 1.8;
      for (let i = -3; i <= 3; i++) {
        const a = -Math.PI / 2 + i * 0.34;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 8, 6 + Math.sin(a) * 8);
        ctx.lineTo(Math.cos(a) * 15, 6 + Math.sin(a) * 15);
        ctx.stroke();
      }
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(0, 6, 7.5, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#fff3c4"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-14, 8); ctx.lineTo(14, 8); ctx.stroke();
      break;
    }
    case "solar-disc": {
      ctx.strokeStyle = "#ffb830";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 12; i++) {
        const a = t * 0.4 + (i * Math.PI * 2) / 12;
        const r2 = i % 2 === 0 ? 15 : 12;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
        ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.fillStyle = "#ffe066";
      ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#d97b1e";
      ctx.beginPath(); ctx.arc(-2.5, -1, 1, 0, Math.PI * 2); ctx.arc(2.5, -1, 1, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "crescent-moon": {
      ctx.fillStyle = "#eef4ff";
      ctx.beginPath(); ctx.arc(2, 0, 11, 0.35, Math.PI * 2 - 0.35); ctx.fill();
      ctx.fillStyle = "#1a2b45";
      ctx.beginPath(); ctx.arc(6.5, -1, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd966";
      ctx.beginPath(); ctx.arc(-10, -8, 1.8, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "flowing-water": {
      ctx.strokeStyle = "#52d1e6";
      ctx.lineWidth = 2.4;
      for (let r = -6; r <= 6; r += 6) {
        ctx.beginPath();
        ctx.moveTo(-13, r);
        ctx.bezierCurveTo(-7, r - 4, -2, r + 4, 4, r);
        ctx.bezierCurveTo(8, r - 3, 11, r + 2, 13, r);
        ctx.stroke();
      }
      break;
    }
    case "distant-mountains": {
      ctx.fillStyle = "#5d82a8";
      ctx.beginPath();
      ctx.moveTo(-14, 10); ctx.lineTo(-4, -9); ctx.lineTo(5, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#88b2d9";
      ctx.beginPath();
      ctx.moveTo(-2, 10); ctx.lineTo(7, -12); ctx.lineTo(15, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(7, -12); ctx.lineTo(3.5, -4); ctx.lineTo(7, -6); ctx.lineTo(10.5, -4); ctx.closePath(); ctx.fill();
      break;
    }
    case "twin-pillars": {
      // Black Boaz (left) & White Jachin (right)
      ctx.fillStyle = "#1b2433";
      ctx.strokeStyle = "#d9a53b"; ctx.lineWidth = 1.2;
      ctx.fillRect(-12, -11, 7, 22); ctx.strokeRect(-12, -11, 7, 22);
      ctx.fillStyle = "#f4efe2";
      ctx.fillRect(5, -11, 7, 22); ctx.strokeRect(5, -11, 7, 22);
      ctx.font = "bold 8px Georgia, serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = "#f4c852"; ctx.fillText("B", -8.5, 0);
      ctx.fillStyle = "#1b2433"; ctx.fillText("J", 8.5, 0);
      break;
    }
    case "crown-laurel": {
      ctx.fillStyle = "#f4c852";
      ctx.beginPath();
      ctx.moveTo(-12, 6); ctx.lineTo(-10, -7); ctx.lineTo(-4, 0); ctx.lineTo(0, -10);
      ctx.lineTo(4, 0); ctx.lineTo(10, -7); ctx.lineTo(12, 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e04852";
      ctx.beginPath(); ctx.arc(0, 2, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#56c97a"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(0, 4, 12, 0.25, Math.PI - 0.25); ctx.stroke();
      break;
    }
    case "stone-throne": {
      ctx.fillStyle = "#b8b0a4";
      ctx.strokeStyle = "#4d453d"; ctx.lineWidth = 1.2;
      ctx.fillRect(-9, -12, 18, 22); ctx.strokeRect(-9, -12, 18, 22);
      ctx.fillStyle = "#8a7f74";
      ctx.fillRect(-13, -1, 5, 11); ctx.fillRect(8, -1, 5, 11);
      ctx.fillStyle = "#d9a53b";
      ctx.beginPath(); ctx.arc(0, -6, 3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "winged-presence": {
      ctx.fillStyle = "#fae7b5";
      ctx.strokeStyle = "#e09f3e"; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 4); ctx.quadraticCurveTo(-15, -12, -14, -2); ctx.quadraticCurveTo(-10, 8, 0, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 4); ctx.quadraticCurveTo(15, -12, 14, -2); ctx.quadraticCurveTo(10, 8, 0, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffcf40";
      ctx.beginPath(); ctx.arc(0, -2, 3.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "lion-beast": {
      // Golden lion mane + face
      ctx.fillStyle = "#d97b24";
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f5c558";
      ctx.beginPath(); ctx.arc(0, 1, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4a2511";
      ctx.beginPath(); ctx.arc(-2.6, -1, 1.2, 0, Math.PI * 2); ctx.arc(2.6, -1, 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-2, 3); ctx.lineTo(2, 3); ctx.lineTo(0, 5.5); ctx.closePath(); ctx.fill();
      break;
    }
    case "scales-sword": {
      ctx.strokeStyle = "#e8f0f8"; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, 12); ctx.stroke();
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-12, -5); ctx.lineTo(12, -5); ctx.stroke();
      ctx.beginPath(); ctx.arc(-10, 4, 4.5, 0, Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(10, 4, 4.5, 0, Math.PI); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-10, -5); ctx.lineTo(-14, 4); ctx.moveTo(-10, -5); ctx.lineTo(-6, 4);
      ctx.moveTo(10, -5); ctx.lineTo(6, 4); ctx.moveTo(10, -5); ctx.lineTo(14, 4);
      ctx.stroke();
      break;
    }
    case "infinity-lemniscate": {
      ctx.strokeStyle = "#ffe066";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-6, -10, -16, -8, -14, 0);
      ctx.bezierCurveTo(-16, 8, -6, 10, 0, 0);
      ctx.bezierCurveTo(6, -10, 16, -8, 14, 0);
      ctx.bezierCurveTo(16, 8, 6, 10, 0, 0);
      ctx.stroke();
      break;
    }
    case "pomegranates": {
      ctx.fillStyle = "#c92a3e";
      ctx.beginPath(); ctx.arc(0, 2, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#c92a3e";
      ctx.beginPath(); ctx.moveTo(-4, -7); ctx.lineTo(-2, -12); ctx.lineTo(0, -8); ctx.lineTo(2, -12); ctx.lineTo(4, -7); ctx.closePath(); ctx.fill();
      // Ruby seeds gleam
      ctx.fillStyle = "#ff8598";
      ctx.beginPath();
      ctx.arc(-3, 1, 1.8, 0, Math.PI * 2);
      ctx.arc(3, 1, 1.8, 0, Math.PI * 2);
      ctx.arc(0, 5, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "hermit-lantern": {
      ctx.strokeStyle = "#d9a53b"; ctx.lineWidth = 1.8;
      ctx.strokeRect(-7, -7, 14, 17);
      ctx.beginPath(); ctx.arc(0, -9, 4, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = "#fff199";
      ctx.beginPath(); ctx.arc(0, 1.5, 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ff9f1c"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 7); ctx.moveTo(-5, 1.5); ctx.lineTo(5, 1.5); ctx.stroke();
      break;
    }
    case "temple-veil": {
      ctx.fillStyle = "#2b5f8a";
      ctx.fillRect(-11, -11, 22, 22);
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 1.5;
      ctx.strokeRect(-11, -11, 22, 22);
      ctx.fillStyle = "#e04852";
      ctx.beginPath(); ctx.arc(-5, -3, 2.5, 0, Math.PI * 2); ctx.arc(5, -3, 2.5, 0, Math.PI * 2); ctx.arc(0, 5, 2.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "iron-chains": {
      ctx.strokeStyle = "#e87846"; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(-6, -2, 6, 4, -0.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 1, 6, 4, 0.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(6, -2, 6, 4, -0.5, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    case "lightning-crown": {
      ctx.fillStyle = "#ffe047";
      ctx.beginPath();
      ctx.moveTo(4, -13); ctx.lineTo(-6, 1); ctx.lineTo(1, 1);
      ctx.lineTo(-4, 13); ctx.lineTo(8, -2); ctx.lineTo(1, -2);
      ctx.closePath(); ctx.fill();
      break;
    }
    default: {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

// Recognizable miniature illustrated landmark for ANY of the 22 Major Arcana
// Used on BOTH the Radial 3-Ring Overworld AND the Receding Column Horizon inside Card Scenes!
export function drawMiniLandmark(ctx, x, y, scale, cardId, opts = {}) {
  const {
    forged = false,
    unlocked = false,
    focused = false,
    dimmed = false,
    t = 0,
    numeral = "",
    name = "",
    showLabel = true,
  } = opts;

  const pal = PALETTES[cardId] || PALETTES.fool;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (dimmed) ctx.globalAlpha = 0.32;

  // Glow halo
  if (focused || forged || unlocked) {
    const r = focused ? 38 : 30;
    const g = ctx.createRadialGradient(0, -4, 4, 0, -4, r);
    g.addColorStop(0, forged ? "rgba(82, 224, 198, 0.65)" : (focused ? "rgba(255, 220, 110, 0.72)" : "rgba(244, 196, 82, 0.42)"));
    g.addColorStop(1, "rgba(244, 196, 82, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -4, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Circular illustrated tarot cameo medallion
  const R = 21;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.clip();

  // Mini sky
  const sg = ctx.createLinearGradient(0, -R, 0, R);
  sg.addColorStop(0, pal.skyTop);
  sg.addColorStop(0.55, pal.skyMid);
  sg.addColorStop(1, pal.ground);
  ctx.fillStyle = sg;
  ctx.fillRect(-R, -R, R * 2, R * 2);

  // Bespoke miniature landmark silhouette inside the cameo
  drawMiniPlaceSilhouette(ctx, cardId, R, pal, t);
  ctx.restore();

  // Ornate illuminated ring frame
  ctx.strokeStyle = forged ? "#52e0c6" : (focused ? "#fff2b2" : (unlocked ? "#f4c852" : "rgba(232, 198, 128, 0.75)"));
  ctx.lineWidth = focused ? 3 : 2;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();

  // Numeral badge at top
  if (numeral) {
    ctx.fillStyle = forged ? "#13423c" : "#152338";
    ctx.beginPath();
    ctx.arc(0, -R - 1, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = forged ? "#52e0c6" : "#f4c852";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = "#fdf4dc";
    ctx.font = "bold 9px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(numeral, 0, -R - 0.5);
  }

  // Short name pill below
  if (showLabel && name) {
    const shortName = name.replace(/^The /, "");
    ctx.font = "600 9.5px Georgia, serif";
    const tw = ctx.measureText(shortName).width + 10;
    ctx.fillStyle = "rgba(14, 24, 38, 0.82)";
    roundRect(ctx, -tw / 2, R + 3, tw, 14, 7);
    ctx.fill();
    ctx.fillStyle = focused ? "#ffe896" : "#f4ead2";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(shortName, 0, R + 10.5);
  }

  ctx.restore();
}

function drawMiniPlaceSilhouette(ctx, id, R, pal, t) {
  ctx.fillStyle = pal.hill;
  ctx.beginPath();
  ctx.moveTo(-R, R);
  ctx.lineTo(-R, 4);
  ctx.quadraticCurveTo(0, -3, R, 6);
  ctx.lineTo(R, R);
  ctx.closePath();
  ctx.fill();

  switch (id) {
    case "fool":
      // Sun + cliff + white dog
      ctx.fillStyle = "#ffe066";
      ctx.beginPath(); ctx.arc(10, -10, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#7a5230";
      ctx.beginPath(); ctx.moveTo(-R, R); ctx.lineTo(-R, 0); ctx.lineTo(4, 2); ctx.lineTo(-2, R); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(-4, -2, 3.5, 0, Math.PI * 2); ctx.fill();
      break;
    case "magician":
      // Altar + lemniscate + roses
      ctx.fillStyle = "#a63a2b"; ctx.fillRect(-11, 5, 22, 10);
      ctx.strokeStyle = "#ffe066"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(-4, -8, 4, 2.5, 0, 0, Math.PI * 2); ctx.ellipse(4, -8, 4, 2.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#e04852"; ctx.beginPath(); ctx.arc(-12, -2, 3, 0, Math.PI * 2); ctx.arc(12, -2, 3, 0, Math.PI * 2); ctx.fill();
      break;
    case "high-priestess":
      ctx.fillStyle = "#141d2b"; ctx.fillRect(-14, -10, 6, 26);
      ctx.fillStyle = "#f4efe2"; ctx.fillRect(8, -10, 6, 26);
      ctx.fillStyle = "#e04852"; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
      break;
    case "empress":
      ctx.fillStyle = "#f0be43"; ctx.fillRect(-R, 6, R * 2, 16);
      ctx.fillStyle = "#52d1e6"; ctx.fillRect(4, -4, 6, 24);
      ctx.fillStyle = "#fff199"; ctx.beginPath(); ctx.arc(0, -10, 3.5, 0, Math.PI * 2); ctx.fill();
      break;
    case "emperor":
      ctx.fillStyle = "#7a201a";
      ctx.beginPath(); ctx.moveTo(-R, 14); ctx.lineTo(-4, -10); ctx.lineTo(10, 14); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#b5aba0"; ctx.fillRect(-6, -2, 12, 18);
      break;
    case "hierophant":
      ctx.fillStyle = "#d9a53b"; ctx.fillRect(-13, -10, 4, 26); ctx.fillRect(9, -10, 4, 26);
      ctx.beginPath(); ctx.arc(0, -6, 6, 0, Math.PI * 2); ctx.fill();
      break;
    case "lovers":
      ctx.fillStyle = "#ffe066"; ctx.beginPath(); ctx.arc(0, -9, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#2d7d46"; ctx.beginPath(); ctx.arc(-11, 4, 7, 0, Math.PI * 2); ctx.arc(11, 4, 7, 0, Math.PI * 2); ctx.fill();
      break;
    case "chariot":
      ctx.fillStyle = "#274773"; ctx.fillRect(-11, -11, 22, 18);
      ctx.fillStyle = "#161d29"; ctx.beginPath(); ctx.arc(-8, 11, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f2ede2"; ctx.beginPath(); ctx.arc(8, 11, 5, 0, Math.PI * 2); ctx.fill();
      break;
    case "strength":
      ctx.fillStyle = "#e88a2a"; ctx.beginPath(); ctx.arc(2, 6, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f7d060"; ctx.beginPath(); ctx.arc(2, 6, 5.5, 0, Math.PI * 2); ctx.fill();
      break;
    case "hermit":
      ctx.fillStyle = "#d9e8f2";
      ctx.beginPath(); ctx.moveTo(-R, R); ctx.lineTo(0, -6); ctx.lineTo(R, R); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff199"; ctx.beginPath(); ctx.arc(4, -8, 5, 0, Math.PI * 2); ctx.fill();
      break;
    case "wheel":
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.moveTo(0, -11); ctx.lineTo(0, 11); ctx.stroke();
      break;
    case "justice":
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(0, 11); ctx.moveTo(-10, -4); ctx.lineTo(10, -4); ctx.stroke();
      break;
    case "hanged-man":
      ctx.strokeStyle = "#5c3d22"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(-12, -8); ctx.lineTo(12, -8); ctx.moveTo(0, -8); ctx.lineTo(0, 14); ctx.stroke();
      ctx.fillStyle = "#ffe066"; ctx.beginPath(); ctx.arc(0, 6, 5, 0, Math.PI * 2); ctx.fill();
      break;
    case "death":
      ctx.fillStyle = "#ffe066"; ctx.beginPath(); ctx.arc(0, 6, 8, Math.PI, 0); ctx.fill();
      ctx.fillStyle = "#2b3342"; ctx.fillRect(-13, -4, 5, 16); ctx.fillRect(8, -4, 5, 16);
      break;
    case "temperance":
      ctx.fillStyle = "#52d1e6"; ctx.fillRect(-R, 8, R * 2, 14);
      ctx.strokeStyle = "#ffe066"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-7, -4); ctx.quadraticCurveTo(0, 2, 7, 6); ctx.stroke();
      break;
    case "devil":
      ctx.fillStyle = "#1c0e12"; ctx.fillRect(-10, -4, 20, 20);
      ctx.strokeStyle = "#f05a36"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(-6, 6, 4, 0, Math.PI * 2); ctx.arc(6, 6, 4, 0, Math.PI * 2); ctx.stroke();
      break;
    case "tower":
      ctx.fillStyle = "#4c5163"; ctx.fillRect(-6, -6, 12, 24);
      ctx.strokeStyle = "#ffe047"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(12, -16); ctx.lineTo(2, -4); ctx.lineTo(8, -2); ctx.lineTo(-2, 6); ctx.stroke();
      break;
    case "star":
      ctx.fillStyle = "#3ba8c4"; ctx.fillRect(-R, 8, R * 2, 14);
      ctx.fillStyle = "#ffe875";
      drawStar(ctx, 0, -6, 8, 9, 3.5);
      break;
    case "moon":
      ctx.fillStyle = "#f2e394"; ctx.beginPath(); ctx.arc(0, -8, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#2d3c54"; ctx.fillRect(-15, 0, 6, 16); ctx.fillRect(9, 0, 6, 16);
      break;
    case "sun":
      ctx.fillStyle = "#ffe047"; ctx.beginPath(); ctx.arc(0, -6, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#b56936"; ctx.fillRect(-R, 8, R * 2, 14);
      break;
    case "judgement":
      ctx.fillStyle = "#3b829c"; ctx.fillRect(-R, 8, R * 2, 14);
      ctx.fillStyle = "#fae08c"; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(-10, 0); ctx.lineTo(10, 0); ctx.closePath(); ctx.fill();
      break;
    case "world":
      ctx.strokeStyle = "#4cd68c"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, 0, 10, 14, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#ffe066"; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
      break;
  }
}

// Draw the full illustrated tarot place for ANY of the 22 Major Arcana
// Returns clickable hitboxes for receding vertical-column landmarks & Fool's road signpost
export function drawCardScene(ctx, w, h, cardId, opts = {}) {
  const {
    t = 0,
    parallaxX = 0,
    columnPersp = null,
    octaveSight = false,
    forgedCards = [],
    unlockedGates = {},
  } = opts;

  const pal = PALETTES[cardId] || PALETTES.fool;
  const hitLandmarks = [];

  // 1. Rich Illuminated Tarot Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(0.54, pal.skyMid);
  skyGrad.addColorStop(1, pal.skyBot);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle psychedelic stained-glass sunbeams / mandala rays
  ctx.save();
  ctx.translate(w * 0.5 + parallaxX * 14, h * 0.34);
  ctx.globalAlpha = 0.11;
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI * 2) / 16 + t * 0.03;
    ctx.fillStyle = i % 2 === 0 ? "#ffe799" : pal.accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, Math.max(w, h) * 0.85, a, a + 0.11);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 2. Far Horizon Mountains / Cosmic Peaks (slow parallax 0.22x)
  const pFar = parallaxX * Math.min(w * 0.025, 22);
  ctx.fillStyle = pal.hill;
  ctx.globalAlpha = 0.52;
  ctx.beginPath();
  ctx.moveTo(-40, h * 0.68);
  for (let i = 0; i <= 8; i++) {
    const mx = (w * i) / 8 + pFar;
    const my = h * (0.48 + Math.sin(i * 1.7 + cardId.length) * 0.065);
    ctx.lineTo(mx, my);
  }
  ctx.lineTo(w + 40, h * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // 3. LIVE 3-LEVEL VERTICAL COLUMN PERSPECTIVE HORIZON (Thomas's steering update!)
  // Shows the actual illustrated landmarks of the OTHER TWO cards in this Pollack column
  // receding in depth along the radial spoke, snapping into vertical alignment as you move!
  if (columnPersp && columnPersp.others && columnPersp.others.length) {
    const aligned = Math.abs(parallaxX) < 0.22 || octaveSight;
    const centerX = w * 0.5;

    // Sort other two cards by depth (Octave III farthest/highest, Octave II mid, Octave I lower)
    const tiers = [
      { card: columnPersp.octave3, yFrac: 0.25, pMult: 0.18, sc: 0.78, tag: "Octave III" },
      { card: columnPersp.octave2, yFrac: 0.37, pMult: 0.42, sc: 0.90, tag: "Octave II" },
      { card: columnPersp.octave1, yFrac: 0.48, pMult: 0.68, sc: 0.98, tag: "Octave I" },
    ].filter((tier) => tier.card && tier.card.id !== cardId);

    // Draw luminous vertical perspective sightline when aligned or Octave Sight is active
    if (aligned) {
      ctx.save();
      const beamG = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.72);
      beamG.addColorStop(0, "rgba(255, 228, 132, 0.55)");
      beamG.addColorStop(0.5, "rgba(82, 224, 198, 0.35)");
      beamG.addColorStop(1, "rgba(255, 228, 132, 0.05)");
      ctx.strokeStyle = beamG;
      ctx.lineWidth = octaveSight ? 4 : 2.2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(centerX + parallaxX * 12, h * 0.19);
      ctx.lineTo(centerX + parallaxX * 36, h * 0.72);
      ctx.stroke();
      ctx.restore();
    }

    // Place the two receding column landmarks slightly offset right/center-aligned in perspective
    for (const tier of tiers) {
      const lx = centerX + parallaxX * Math.min(w * 0.12, 95) * tier.pMult;
      const ly = h * tier.yFrac;
      drawMiniLandmark(ctx, lx, ly, tier.sc * (w < 640 ? 0.82 : 0.95), tier.card.id, {
        forged: forgedCards.includes(tier.card.id),
        unlocked: Boolean(unlockedGates[tier.card.id]),
        focused: aligned,
        t,
        numeral: tier.card.numeral,
        name: `${tier.card.name} (${tier.tag})`,
        showLabel: true,
      });
      hitLandmarks.push({ cardId: tier.card.id, x: lx, y: ly, r: 26 });
    }
  }

  // 4. Midground Ridge (medium parallax 0.5x)
  const pMid = parallaxX * Math.min(w * 0.045, 40);
  ctx.fillStyle = pal.hill;
  ctx.beginPath();
  ctx.moveTo(-60, h);
  ctx.lineTo(-60, h * 0.62);
  ctx.quadraticCurveTo(w * 0.25 + pMid, h * 0.53, w * 0.55 + pMid, h * 0.61);
  ctx.quadraticCurveTo(w * 0.82 + pMid, h * 0.55, w + 60, h * 0.64);
  ctx.lineTo(w + 60, h);
  ctx.closePath();
  ctx.fill();

  // 5. Foreground Illustrated Tarot Place Architecture & Terrain (1.0x parallax)
  const pFg = parallaxX * Math.min(w * 0.06, 54);
  const groundY = h * 0.66;
  const gg = ctx.createLinearGradient(0, groundY - 20, 0, h);
  gg.addColorStop(0, pal.ground);
  gg.addColorStop(1, "#141d29");
  ctx.fillStyle = gg;
  ctx.fillRect(0, groundY, w, h - groundY);

  // Bespoke Tarot Card Set-Piece Art
  drawCardSetPiece(ctx, w, h, cardId, pFg, t, pal, hitLandmarks);

  return { hitLandmarks };
}

function drawCardSetPiece(ctx, w, h, id, pFg, t, pal, hitLandmarks) {
  ctx.save();
  const cx = w * 0.5 + pFg;
  const gy = h * 0.66;

  switch (id) {
    case "fool": {
      // Sunlit cliff ledge on left-center overlooking misty valley
      ctx.fillStyle = "#9c6f44";
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, gy - 32);
      ctx.lineTo(w * 0.56 + pFg, gy - 18);
      ctx.lineTo(w * 0.64 + pFg, gy + 12);
      ctx.lineTo(w * 0.52 + pFg, h);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, gy - 32); ctx.lineTo(w * 0.56 + pFg, gy - 18); ctx.stroke();

      // Leaping White Dog barking joyfully beside The Fool!
      const dogX = w * 0.50 + pFg;
      const dogY = gy - 26 + Math.abs(Math.sin(t * 4.5)) * -8;
      ctx.fillStyle = "#fcfaf2";
      ctx.beginPath(); ctx.ellipse(dogX, dogY, 15, 9, -0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(dogX + 12, dogY - 10, 7.5, 0, Math.PI * 2); ctx.fill();
      // Ears & tail
      ctx.beginPath(); ctx.ellipse(dogX + 8, dogY - 16, 3, 6, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#fcfaf2"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(dogX - 13, dogY - 2); ctx.quadraticCurveTo(dogX - 22, dogY - 14, dogX - 16, dogY - 18); ctx.stroke();
      ctx.fillStyle = "#1c2430"; ctx.beginPath(); ctx.arc(dogX + 15, dogY - 11, 1.5, 0, Math.PI * 2); ctx.fill();

      // Glowing Wooden Road Signpost pointing into the Radial World -> I Magician
      const sx = w * 0.78 + pFg * 0.6;
      const sy = gy - 18;
      ctx.fillStyle = "#5c3c20";
      ctx.fillRect(sx - 4, sy - 42, 8, 66);
      ctx.fillStyle = "#d9a53b";
      ctx.beginPath();
      ctx.moveTo(sx - 56, sy - 38); ctx.lineTo(sx + 44, sy - 38); ctx.lineTo(sx + 60, sy - 24);
      ctx.lineTo(sx + 44, sy - 10); ctx.lineTo(sx - 56, sy - 10); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#fff1b8"; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = "#1a140c";
      ctx.font = "bold 11px Georgia, serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("RADIAL WORLD", sx - 4, sy - 24);
      hitLandmarks.push({ action: "open-world", x: sx + 4, y: sy - 24, r: 44 });
      break;
    }
    case "magician": {
      // Rose & Lily Garden Archway
      ctx.strokeStyle = "#2d7a4f"; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.arc(cx, gy + 10, Math.min(w * 0.34, 240), Math.PI, 0); ctx.stroke();
      for (let i = 0; i < 9; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        const rx = cx + Math.cos(a) * Math.min(w * 0.34, 240);
        const ry = gy + 10 + Math.sin(a) * Math.min(w * 0.34, 240);
        ctx.fillStyle = i % 2 === 0 ? "#e04852" : "#fcf8ec";
        ctx.beginPath(); ctx.arc(rx, ry, 7, 0, Math.PI * 2); ctx.fill();
      }
      // Magician's Crimson-and-Gold Altar Table with 4 Elemental Tools
      ctx.fillStyle = "#7a2c24";
      ctx.fillRect(cx - 110, gy - 28, 220, 48);
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2.5;
      ctx.strokeRect(cx - 110, gy - 28, 220, 48);
      // Wand, Cup, Sword, Pentacle resting on altar
      ctx.strokeStyle = "#e8b948"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 78, gy - 34); ctx.lineTo(cx - 56, gy - 48); ctx.stroke(); // Wand
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(cx - 24, gy - 38, 8, 0, Math.PI); ctx.fill(); // Cup
      ctx.strokeStyle = "#e2edf7"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cx + 12, gy - 34); ctx.lineTo(cx + 42, gy - 34); ctx.stroke(); // Sword
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(cx + 76, gy - 38, 9, 0, Math.PI * 2); ctx.fill(); // Pentacle
      break;
    }
    case "high-priestess": {
      // Twin Pillars (Black Boaz & White Jachin) + Pomegranate Veil
      const pw = Math.min(w * 0.28, 210);
      // Veil
      ctx.fillStyle = "rgba(43, 95, 138, 0.82)";
      ctx.fillRect(cx - pw, gy - 175, pw * 2, 175);
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2;
      ctx.strokeRect(cx - pw, gy - 175, pw * 2, 175);
      // Black Boaz (B)
      ctx.fillStyle = "#141d2b";
      ctx.fillRect(cx - pw - 36, gy - 200, 44, 225);
      ctx.strokeStyle = "#d9a53b"; ctx.strokeRect(cx - pw - 36, gy - 200, 44, 225);
      // White Jachin (J)
      ctx.fillStyle = "#f2ede2";
      ctx.fillRect(cx + pw - 8, gy - 200, 44, 225);
      ctx.strokeStyle = "#d9a53b"; ctx.strokeRect(cx + pw - 8, gy - 200, 44, 225);
      ctx.font = "bold 22px Georgia, serif"; ctx.textAlign = "center";
      ctx.fillStyle = "#f4c852"; ctx.fillText("B", cx - pw - 14, gy - 90);
      ctx.fillStyle = "#141d2b"; ctx.fillText("J", cx + pw + 14, gy - 90);
      break;
    }
    case "empress": {
      // Golden Wheat Field + Cascading Waterfall
      ctx.fillStyle = "#3fc1d9";
      ctx.beginPath();
      ctx.moveTo(cx + 45, gy - 120);
      ctx.quadraticCurveTo(cx + 85, gy - 40, cx + 65, h);
      ctx.lineTo(cx + 125, h);
      ctx.quadraticCurveTo(cx + 120, gy - 40, cx + 80, gy - 120);
      ctx.closePath();
      ctx.fill();
      // Swaying golden wheat stalks
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2;
      for (let i = -12; i <= 12; i++) {
        const wx = cx + i * 24;
        const sway = Math.sin(t * 2.2 + i * 0.6) * 6;
        ctx.beginPath(); ctx.moveTo(wx, h); ctx.quadraticCurveTo(wx + sway, gy + 10, wx + sway * 1.4, gy - 22); ctx.stroke();
      }
      break;
    }
    case "emperor": {
      // Crimson Mountain Throne
      ctx.fillStyle = "#6e231c";
      ctx.beginPath(); ctx.moveTo(cx - 220, gy + 20); ctx.lineTo(cx - 80, gy - 150); ctx.lineTo(cx + 70, gy + 20); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#8f857a";
      ctx.fillRect(cx - 58, gy - 130, 116, 150);
      ctx.strokeStyle = "#d9a53b"; ctx.lineWidth = 2.5;
      ctx.strokeRect(cx - 58, gy - 130, 116, 150);
      break;
    }
    case "hermit": {
      // Snowy mountain summit
      ctx.fillStyle = "#d9eaf5";
      ctx.beginPath();
      ctx.moveTo(0, h); ctx.lineTo(w * 0.15, gy + 10); ctx.lineTo(cx, gy - 75);
      ctx.lineTo(w * 0.85, gy + 15); ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
      // Warm golden lantern pool on snow
      const lg = ctx.createRadialGradient(cx + 30, gy - 80, 6, cx + 30, gy - 80, 150);
      lg.addColorStop(0, "rgba(255, 232, 128, 0.48)");
      lg.addColorStop(1, "rgba(255, 232, 128, 0)");
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(cx + 30, gy - 80, 150, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "tower": {
      // Storm-lashed stone spire
      ctx.fillStyle = "#3f4457";
      ctx.fillRect(cx - 44, gy - 190, 88, 220);
      ctx.strokeStyle = "#1b1f2e"; ctx.lineWidth = 2;
      ctx.strokeRect(cx - 44, gy - 190, 88, 220);
      // Glowing fire windows
      ctx.fillStyle = "#ff9636";
      ctx.fillRect(cx - 22, gy - 140, 14, 24);
      ctx.fillRect(cx + 8, gy - 140, 14, 24);
      ctx.fillRect(cx - 8, gy - 85, 16, 28);
      break;
    }
    case "star": {
      // Moonlit reflecting pool + 8-pointed starlight
      const poolG = ctx.createLinearGradient(0, gy - 10, 0, h);
      poolG.addColorStop(0, "#3898b8"); poolG.addColorStop(1, "#0d293d");
      ctx.fillStyle = poolG;
      ctx.beginPath(); ctx.ellipse(cx, gy + 55, w * 0.42, 75, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffe875";
      drawStar(ctx, cx, h * 0.24, 8, 22, 8);
      break;
    }
    case "sun": {
      // Brick garden wall & giant sunflowers
      ctx.fillStyle = "#b06538";
      ctx.fillRect(0, gy - 34, w, 46);
      ctx.strokeStyle = "#7a4020"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, gy - 12); ctx.lineTo(w, gy - 12); ctx.stroke();
      for (let i = -3; i <= 3; i++) {
        const fx = cx + i * 78;
        ctx.fillStyle = "#ffcf33"; ctx.beginPath(); ctx.arc(fx, gy - 54, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#5c3317"; ctx.beginPath(); ctx.arc(fx, gy - 54, 9, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case "wheel": {
      // Rotating Alchemical Wheel in cosmic clouds
      ctx.save();
      ctx.translate(cx, gy - 95);
      ctx.rotate(t * 0.25);
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 74, Math.sin(a) * 74); ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case "hanged-man": {
      // Living T-shaped World Tree
      ctx.fillStyle = "#593b21";
      ctx.fillRect(cx - 10, gy - 165, 20, 185);
      ctx.fillRect(cx - 95, gy - 175, 190, 18);
      ctx.fillStyle = "#4fa85b";
      ctx.beginPath(); ctx.arc(cx - 88, gy - 172, 22, 0, Math.PI * 2); ctx.arc(cx + 88, gy - 172, 22, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "moon": {
      // Winding path between twin moonlit towers
      ctx.fillStyle = "#2b3b54";
      ctx.fillRect(cx - 160, gy - 135, 52, 155);
      ctx.fillRect(cx + 108, gy - 135, 52, 155);
      ctx.strokeStyle = "#d9c27e"; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(cx, h); ctx.quadraticCurveTo(cx - 32, gy + 15, cx, gy - 45); ctx.stroke();
      break;
    }
    case "world": {
      // Giant floating Laurel Wreath Mandala
      ctx.strokeStyle = "#47c982"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.ellipse(cx, gy - 85, 78, 108, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(cx, gy - 85, 78, 108, 0, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    default: {
      // Illuminated stone sanctuary terrace for remaining cards (Hierophant, Lovers, Chariot, Strength, Justice, Death, Temperance, Devil, Judgement)
      ctx.fillStyle = "rgba(255, 232, 170, 0.14)";
      ctx.beginPath();
      ctx.ellipse(cx, gy + 18, Math.min(w * 0.36, 260), 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 2;
      ctx.stroke();
      // Twin decorative temple obelisks framing the terrace
      ctx.fillStyle = "rgba(20, 32, 48, 0.55)";
      ctx.fillRect(cx - Math.min(w * 0.32, 220), gy - 115, 26, 130);
      ctx.fillRect(cx + Math.min(w * 0.32, 220) - 26, gy - 115, 26, 130);
      break;
    }
  }
  ctx.restore();
}

function drawStar(ctx, x, y, points, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points - Math.PI / 2;
    const sx = x + Math.cos(a) * r;
    const sy = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
