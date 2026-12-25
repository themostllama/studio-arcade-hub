// FeedPulse — Handmade Felt Puppets & Chunky Costume Creators (60fps Procedural Canvas Renderer)
// Every creator, animal, fruit, and LIVE streamer is rendered as a quirky handmade felt puppet or person
// in a chunky plush costume: stitched seams, padded mittens, button/googly eyes, flapping felt mouths,
// goofy crooked hats/ears, and distinct costume swaps when Copycats imitate OG trends!

import { GESTURE_TYPES, getFocusTarget } from "./shared/engine.mjs";

export class FeedRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.particles = [];
    this.hearts = [];
    this.time = 0;
  }

  spawnHeartBurst(nx = 0.5, ny = 0.5, count = 10, color = "#ff3b5c") {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
      const spd = 70 + Math.random() * 160;
      this.hearts.push({
        x: nx * this.canvas.width + (Math.random() - 0.5) * 24,
        y: ny * this.canvas.height + (Math.random() - 0.5) * 24,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        size: 14 + Math.random() * 18,
        alpha: 1,
        rot: (Math.random() - 0.5) * 0.5,
        color: i % 3 === 0 ? "#c8ff2e" : color
      });
    }
  }

  spawnConfetti(nx = 0.5, ny = 0.5, count = 18) {
    const colors = ["#c8ff2e", "#22e5ff", "#ff3b5c", "#ffd166", "#ffffff"];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 180;
      this.particles.push({
        x: nx * this.canvas.width,
        y: ny * this.canvas.height,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 4 + Math.random() * 6,
        alpha: 1,
        color: colors[i % colors.length]
      });
    }
  }

  resize(width, height) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(240, Math.floor(width * dpr));
    const h = Math.max(420, Math.floor(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(state, gazeMode, dtMs) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.time += dtMs / 1000;

    ctx.clearRect(0, 0, w, h);
    const clip = state.currentClip;
    if (!clip) return;

    let offsetY = 0;
    if (state.transitionMs > 0) {
      const t = 1 - state.transitionMs / 460;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      offsetY = -eased * h;
    }

    ctx.save();
    ctx.translate(0, offsetY);
    this.drawClipScene(ctx, clip, state, gazeMode, w, h);
    ctx.restore();

    if (state.transitionMs > 0 && state.nextClip) {
      ctx.save();
      ctx.translate(0, offsetY + h);
      this.drawClipScene(ctx, state.nextClip, state, gazeMode, w, h, true);
      ctx.restore();
    }

    this.renderEffects(ctx, dtMs / 1000);
  }

  // ---- SIGNATURE HANDMADE FELT PUPPET & CHUNKY COSTUME CHARACTER ENGINE ----
  drawFeltPuppet(ctx, {
    x,
    y,
    scale = 1,
    bodyColor = "#2a7f62",
    headColor = "#e8a87c",
    accentColor = "#c8ff2e",
    eyeStyle = "googly", // "googly" | "button" | "shades"
    hat = "beanie",      // "beanie" | "chef" | "crown" | "goggles" | "cat" | "raccoon" | "bowtie" | "headphones" | "none"
    talkSpeed = 12,
    waveArm = true,
    isCopycat = false,
    propEmoji = null
  }) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    const bob = Math.sin(this.time * (talkSpeed * 0.55)) * 4;
    const jawOpen = 4 + Math.abs(Math.sin(this.time * talkSpeed)) * 13;

    // Wooden puppet control rod peeking slightly from bottom of plush body
    ctx.strokeStyle = "#8a623c";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 62);
    ctx.lineTo(0, 96);
    ctx.stroke();

    // Chunky padded costume torso with felt stitch seam & costume collar
    ctx.fillStyle = bodyColor;
    this.roundRect(ctx, -40, 16 + bob * 0.4, 80, 56, 22);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    this.roundRect(ctx, -35, 21 + bob * 0.4, 70, 46, 18);
    ctx.stroke();
    ctx.setLineDash([]);

    // Costume zipper / felt patch detail down chest
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 22 + bob * 0.4);
    ctx.lineTo(0, 66 + bob * 0.4);
    ctx.stroke();

    // Chunky padded mitten hands waving
    const armSwing = waveArm ? Math.sin(this.time * 9) * 14 : 0;
    ctx.fillStyle = headColor;
    // Left mitten
    ctx.save();
    ctx.translate(-46, 36 + armSwing * 0.4);
    ctx.rotate(-0.35 + armSwing * 0.02);
    this.roundRect(ctx, -14, -12, 26, 24, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    // Right mitten (optionally holding a prop)
    ctx.save();
    ctx.translate(46, 36 - armSwing * 0.4);
    ctx.rotate(0.35 - armSwing * 0.02);
    this.roundRect(ctx, -12, -12, 26, 24, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (propEmoji) {
      ctx.font = "26px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(propEmoji, 10, -14);
    }
    ctx.restore();

    // Oversized plush costume head with crooked tilt
    ctx.save();
    ctx.translate(0, -14 + bob);
    ctx.rotate(Math.sin(this.time * 4.5) * 0.06 + (isCopycat ? 0.08 : -0.04));

    // Plush head base
    ctx.fillStyle = headColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, 44, 38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Felt perimeter stitch ring
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(0, 0, 39, 33, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cheek blush felt circles
    ctx.fillStyle = "rgba(255, 59, 92, 0.30)";
    ctx.beginPath();
    ctx.arc(-24, 4, 8, 0, Math.PI * 2);
    ctx.arc(24, 4, 8, 0, Math.PI * 2);
    ctx.fill();

    // Quirky ears / hats!
    if (hat === "cat") {
      ctx.fillStyle = headColor;
      ctx.beginPath();
      ctx.moveTo(-34, -22); ctx.lineTo(-42, -52); ctx.lineTo(-12, -34);
      ctx.moveTo(14, -34); ctx.lineTo(44, -50); ctx.lineTo(34, -18);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (hat === "raccoon") {
      ctx.fillStyle = "#48525e";
      ctx.beginPath();
      ctx.arc(-28, -32, 13, 0, Math.PI * 2);
      ctx.arc(28, -30, 12, 0, Math.PI * 2);
      ctx.fill();
      // Stitched bandit eye mask
      ctx.fillStyle = "#181d24";
      this.roundRect(ctx, -36, -18, 72, 20, 10);
      ctx.fill();
    } else if (hat === "chef") {
      ctx.fillStyle = "#f4f6fa";
      ctx.beginPath();
      ctx.arc(-16, -42, 15, 0, Math.PI * 2);
      ctx.arc(4, -48, 17, 0, Math.PI * 2);
      ctx.arc(20, -40, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-26, -38, 52, 14);
    } else if (hat === "crown") {
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.moveTo(-24, -30); ctx.lineTo(-28, -54); ctx.lineTo(-8, -40);
      ctx.lineTo(4, -58); ctx.lineTo(16, -40); ctx.lineTo(30, -52); ctx.lineTo(24, -30);
      ctx.closePath();
      ctx.fill();
    } else if (hat === "goggles") {
      ctx.fillStyle = "#22e5ff";
      ctx.strokeStyle = "#11161f";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(-14, -30, 11, 0, Math.PI * 2);
      ctx.arc(14, -30, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (hat === "headphones") {
      ctx.strokeStyle = "#ff3b5c";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, -10, 46, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = "#c8ff2e";
      this.roundRect(ctx, -52, -16, 14, 28, 6); ctx.fill();
      this.roundRect(ctx, 38, -16, 14, 28, 6); ctx.fill();
    } else if (hat === "beanie") {
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(4, -26, 30, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(6, -56, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expressive Googly / Button Eyes (slightly mismatched sizes for handmade puppet charm!)
    if (eyeStyle === "button") {
      for (const [ex, ey, er] of [[-15, -8, 10], [15, -9, 11]]) {
        ctx.fillStyle = "#11151d";
        ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ex - 4, ey - 4); ctx.lineTo(ex + 4, ey + 4);
        ctx.moveTo(ex + 4, ey - 4); ctx.lineTo(ex - 4, ey + 4);
        ctx.stroke();
      }
    } else if (eyeStyle === "shades") {
      ctx.fillStyle = "#07090e";
      ctx.strokeStyle = "#c8ff2e";
      ctx.lineWidth = 3;
      this.roundRect(ctx, -32, -17, 28, 18, 5); ctx.fill(); ctx.stroke();
      this.roundRect(ctx, 4, -17, 28, 18, 5); ctx.fill(); ctx.stroke();
      ctx.fillRect(-4, -11, 8, 4);
    } else {
      const lookX = Math.sin(this.time * 5) * 3;
      const lookY = Math.cos(this.time * 4) * 2;
      for (const [ex, ey, er] of [[-15, -9, 12], [15, -10, 14]]) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#11151d";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#07090e";
        ctx.beginPath(); ctx.arc(ex + lookX, ey + lookY, 5.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Hinged flapping felt puppet mouth (opens in sync with beat/captions!)
    ctx.fillStyle = "#6e1326";
    ctx.beginPath();
    ctx.ellipse(0, 15, 20, jawOpen, 0, 0, Math.PI * 2);
    ctx.fill();
    // Little pink felt tongue inside mouth
    if (jawOpen > 8) {
      ctx.fillStyle = "#ff5c7c";
      ctx.beginPath();
      ctx.ellipse(0, 15 + jawOpen * 0.42, 11, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#11151d";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 15, 20, jawOpen, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  drawClipScene(ctx, clip, state, gazeMode, w, h, isPreview = false) {
    const pal = clip.palette || { bg1: "#07090e", bg2: "#131b26", primary: "#c8ff2e", accent: "#22e5ff" };
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, pal.bg1);
    grad.addColorStop(0.55, pal.bg2);
    grad.addColorStop(1, "#05070b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle felt-stage grain scanlines
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 1);
    }

    const p = isPreview ? 0.08 : Math.min(1, clip.elapsedMs / clip.durationMs);
    const playP = isPreview
      ? 0.08
      : clip.gesture === GESTURE_TYPES.FASTFORWARD
      ? Math.min(1, clip.playProgressMs / Math.max(1, clip.progressNeededMs))
      : p;

    switch (clip.visual) {
      case "pour":
        this.drawPourScene(ctx, w, h, playP, clip);
        break;
      case "wordless_hack":
        this.drawWordlessHackScene(ctx, w, h, playP, clip);
        break;
      case "cat_mug":
        this.drawCatMugScene(ctx, w, h, playP, clip);
        break;
      case "hydraulic_press":
        this.drawHydraulicPressScene(ctx, w, h, playP, clip);
        break;
      case "talking_fruit":
        this.drawTalkingFruitScene(ctx, w, h, playP, clip);
        break;
      case "storytime_box":
        this.drawStorytimeBoxScene(ctx, w, h, playP, clip);
        break;
      case "four_steps":
        this.drawFourStepsScene(ctx, w, h, playP, clip);
        break;
      case "two_options":
        this.drawTwoOptionsScene(ctx, w, h, playP, clip);
        break;
      case "domino_spiral":
        this.drawDominoSpiralScene(ctx, w, h, playP, clip);
        break;
      case "kinetic_sand":
        this.drawKineticSandScene(ctx, w, h, playP, clip);
        break;
      case "raccoon_heist":
        this.drawRaccoonHeistScene(ctx, w, h, playP, clip);
        break;
      case "secret_drop":
        this.drawSecretDropScene(ctx, w, h, playP, clip);
        break;
      case "live_hearts":
        this.drawLiveHeartsScene(ctx, w, h, playP, clip);
        break;
      case "live_npc":
        this.drawLiveNpcScene(ctx, w, h, playP, clip);
        break;
      default:
        this.drawPourScene(ctx, w, h, playP, clip);
    }

    // Wave 2+ Copycat Duet PiP with a distinct felt-puppet costume swap!
    if (clip.copycatOf && !clip.isLive) {
      this.drawCopycatDuetPip(ctx, w, h, clip);
    }

    if (isPreview) return;

    if (clip.gesture === GESTURE_TYPES.LIKE && !clip.resolved) {
      this.drawBeatDropCue(ctx, w, h, p, clip);
    }

    if (clip.gesture === GESTURE_TYPES.FASTFORWARD) {
      this.drawFastForwardOverlay(ctx, w, h, playP, clip);
    }

    if (clip.gesture === GESTURE_TYPES.EYELOCK && !clip.resolved) {
      this.drawEyeLockOverlay(ctx, w, h, p, clip, state);
    }

    if (gazeMode !== "OFF" && (clip.gesture === GESTURE_TYPES.EYELOCK || gazeMode === "CAM")) {
      this.drawGazeReticle(ctx, w, h, state.gaze, clip.gesture === GESTURE_TYPES.EYELOCK);
    }

    if (clip.gesture === GESTURE_TYPES.SKIP && !clip.resolved) {
      const ratio = Math.min(1, clip.elapsedMs / Math.max(1, clip.skipWindowMs));
      ctx.save();
      ctx.strokeStyle = `rgba(255, 59, 92, ${0.35 + ratio * 0.65})`;
      ctx.lineWidth = Math.max(6, w * 0.018);
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.restore();
    }

    if (clip.gesture === GESTURE_TYPES.LIVE_TAP && !clip.resolved) {
      const ratio = Math.min(1, clip.liveTaps / Math.max(1, clip.tapsRequired));
      const bw = w * 0.68;
      const bh = h * 0.028;
      const bx = (w - bw) / 2;
      const by = h * 0.165;
      ctx.fillStyle = "rgba(7,9,14,0.82)";
      this.roundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fill();
      ctx.fillStyle = "#ff3b5c";
      this.roundRect(ctx, bx + 2, by + 2, Math.max(10, (bw - 4) * ratio), bh - 4, bh / 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${Math.round(w * 0.036)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(`HEART GOAL ${clip.liveTaps}/${clip.tapsRequired} ❤️`, w / 2, by - 8);
    }
  }

  // ---- 1. FINISHED DRINK POUR + BARISTA PUPPET (Costume swaps on Copycat/Corporate Parody!) ----
  drawPourScene(ctx, w, h, p, clip) {
    const cx = w * 0.54;
    const cupW = w * 0.34;
    const cupH = h * 0.28;
    const cupTop = h * 0.45;
    const cupBot = cupTop + cupH;
    const isPeak = p >= (clip.peakStart || 0.5) && p <= (clip.peakEnd || 0.78);

    // Barista felt puppet behind counter (swaps costume in Wave 2 Copycat & Wave 3 Corporate Knockoff!)
    this.drawFeltPuppet(ctx, {
      x: w * 0.25,
      y: h * 0.44,
      scale: w / 460,
      bodyColor: clip.wave >= 3 ? "#39485c" : clip.wave === 2 ? "#ff3b5c" : "#1f6f54",
      headColor: clip.wave >= 3 ? "#d8c3a5" : clip.wave === 2 ? "#ffd166" : "#f0b27a",
      accentColor: clip.wave >= 3 ? "#ff3b5c" : "#c8ff2e",
      eyeStyle: clip.wave >= 3 ? "shades" : clip.wave === 2 ? "button" : "googly",
      hat: clip.wave >= 3 ? "crown" : clip.wave === 2 ? "beanie" : "chef",
      talkSpeed: 13,
      isCopycat: Boolean(clip.copycatOf),
      propEmoji: "☕"
    });

    ctx.fillStyle = "#1c130d";
    ctx.fillRect(0, cupBot - 10, w, h - cupBot + 10);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - cupW * 0.5, cupTop);
    ctx.lineTo(cx + cupW * 0.5, cupTop);
    ctx.lineTo(cx + cupW * 0.38, cupBot);
    ctx.lineTo(cx - cupW * 0.38, cupBot);
    ctx.closePath();
    ctx.clip();

    const fillLevel = Math.min(0.95, 0.25 + p * 0.78);
    const liquidY = cupBot - cupH * fillLevel;
    const liqGrad = ctx.createLinearGradient(0, liquidY, 0, cupBot);
    liqGrad.addColorStop(0, isPeak ? "#fff3d6" : "#d9822b");
    liqGrad.addColorStop(0.35, "#8c4a19");
    liqGrad.addColorStop(1, "#2b1408");
    ctx.fillStyle = liqGrad;
    ctx.fillRect(cx - cupW, liquidY, cupW * 2, cupBot - liquidY);

    for (let i = 0; i < 4; i++) {
      const ix = cx - cupW * 0.25 + (i % 2) * cupW * 0.36 + Math.sin(this.time * 4 + i) * 4;
      const iy = liquidY + 18 + Math.floor(i / 2) * 30;
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(ix - 12, iy - 12, 24, 24);
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,0.68)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - cupW * 0.5, cupTop);
    ctx.lineTo(cx + cupW * 0.5, cupTop);
    ctx.lineTo(cx + cupW * 0.38, cupBot);
    ctx.lineTo(cx - cupW * 0.38, cupBot);
    ctx.closePath();
    ctx.stroke();

    const streamW = isPeak ? 18 : 10;
    ctx.fillStyle = isPeak ? "#fff3d6" : "#ffae42";
    ctx.fillRect(cx - streamW / 2, h * 0.20, streamW, cupTop + 30 - h * 0.20);

    if (isPeak) {
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.30, "✨ PEAK SWIRL! ✨", "#c8ff2e", w);
    }
  }

  // ---- 2. WORDLESS HACK DEMO + SILENT FELT PUPPET ----
  drawWordlessHackScene(ctx, w, h, p, clip) {
    const cx = w * 0.52;
    const cy = h * 0.54;

    // Silent hack puppeteer with oversized goggles & button eyes!
    this.drawFeltPuppet(ctx, {
      x: w * 0.5,
      y: h * 0.32,
      scale: w / 460,
      bodyColor: clip.wave >= 2 ? "#ff3b5c" : "#153d54",
      headColor: clip.wave >= 2 ? "#c8ff2e" : "#7ad9f5",
      accentColor: "#c8ff2e",
      eyeStyle: "button",
      hat: clip.wave >= 2 ? "crown" : "goggles",
      talkSpeed: 2, // Silent! Mouth barely moves
      isCopycat: Boolean(clip.copycatOf)
    });

    const neatness = Math.min(1, p * 1.45);
    ctx.strokeStyle = "#22e5ff";
    ctx.lineWidth = Math.max(6, w * 0.018);
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i <= 54; i++) {
      const t = (i / 54) * Math.PI * 4;
      const messyX = Math.sin(t * 2.3 + 1) * w * 0.28 + Math.cos(t * 5) * 24;
      const messyY = Math.cos(t * 1.9) * h * 0.11 + Math.sin(t * 4) * 18;
      const neatX = Math.sin(t) * w * 0.17;
      const neatY = Math.sin(t * 2) * h * 0.07;
      const x = cx + messyX * (1 - neatness) + neatX * neatness;
      const y = cy + messyY * (1 - neatness) + neatY * neatness;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    if (neatness > 0.65) {
      ctx.strokeStyle = "#c8ff2e";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 13, h * 0.05, 0, 0, Math.PI * 2);
      ctx.stroke();
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.69, "ZERO TANGLES ✅ SAVE 👉", "#c8ff2e", w);
    }
  }

  // ---- 3. PERSON IN CHUNKY CAT COSTUME NUDGING MUG OFF COUNTER ----
  drawCatMugScene(ctx, w, h, p, clip) {
    const tableY = h * 0.62;
    const edgeX = w * 0.66;

    ctx.fillStyle = "#3b2c20";
    ctx.fillRect(0, tableY, edgeX, h * 0.05);
    ctx.fillStyle = "#241911";
    ctx.fillRect(0, tableY + h * 0.05, edgeX - 10, h - tableY);

    // Chunky orange felt cat-costume puppet (swaps to golden-retriever plush costume on Copycat!)
    this.drawFeltPuppet(ctx, {
      x: w * 0.30,
      y: tableY - h * 0.12,
      scale: w / 360,
      bodyColor: clip.wave === 2 ? "#d9a043" : "#e67e22",
      headColor: clip.wave === 2 ? "#f2c166" : "#f59638",
      accentColor: "#ffffff",
      eyeStyle: clip.wave >= 3 ? "button" : "googly",
      hat: "cat",
      talkSpeed: 7,
      waveArm: true,
      isCopycat: Boolean(clip.copycatOf)
    });

    const tipPhase = Math.max(0, (p - 0.50) / 0.50);
    const mugX = edgeX - w * 0.16 + Math.min(1, p * 1.45) * w * 0.19;
    const mugY = tableY - 26 + Math.pow(tipPhase, 2) * h * 0.30;
    const mugRot = tipPhase * 2.1;

    ctx.save();
    ctx.translate(mugX, mugY);
    ctx.rotate(mugRot);
    ctx.fillStyle = "#ffffff";
    this.roundRect(ctx, -20, -26, 40, 50, 6);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(22, 0, 12, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.fillStyle = "#ff3b5c";
    ctx.font = "900 13px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("MOM", 0, 6);
    ctx.restore();

    if (p >= (clip.peakStart || 0.54) && p <= (clip.peakEnd || 0.82)) {
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.25, "😱 IT'S TIPPING!!", "#ff3b5c", w);
    } else if (p < 0.5) {
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.25, "DO NOT TOUCH IT...", "#ffd166", w);
    }
  }

  // ---- 4. HYDRAULIC PRESS + LAB-COAT PUPPET ----
  drawHydraulicPressScene(ctx, w, h, p, clip) {
    const cx = w * 0.5;
    const anvilY = h * 0.67;
    const pressY = h * 0.22 + p * h * 0.34;

    // Mad-scientist felt puppet cheering from the side!
    this.drawFeltPuppet(ctx, {
      x: w * 0.18,
      y: h * 0.56,
      scale: w / 520,
      bodyColor: "#e6edf5",
      headColor: clip.wave >= 2 ? "#ff9e5e" : "#88e0a3",
      accentColor: "#22e5ff",
      eyeStyle: "googly",
      hat: "goggles",
      talkSpeed: 10
    });

    ctx.fillStyle = "#263345";
    ctx.fillRect(w * 0.28, h * 0.15, w * 0.06, h * 0.58);
    ctx.fillRect(w * 0.78, h * 0.15, w * 0.06, h * 0.58);

    ctx.fillStyle = "#3a4b63";
    ctx.fillRect(w * 0.30, anvilY, w * 0.52, h * 0.07);

    const squish = Math.min(0.85, p * 0.92);
    const rx = w * (0.12 + squish * 0.12);
    const ry = Math.max(12, h * (0.10 * (1 - squish * 0.82)));
    const ballY = anvilY - ry;
    const colors = ["#c8ff2e", "#22e5ff", "#ff3b5c", "#ffd166"];
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = colors[i % colors.length];
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(w * 0.56, ballY, rx * (1 - i * 0.08), ry * (1 - i * 0.06), (i - 2.5) * 0.18, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = "#9fb3c8";
    ctx.fillRect(w * 0.56 - w * 0.07, h * 0.12, w * 0.14, pressY - h * 0.12);
    ctx.fillStyle = "#c8ff2e";
    ctx.fillRect(w * 0.56 - w * 0.20, pressY, w * 0.40, h * 0.05);
    ctx.fillStyle = "#07090e";
    ctx.font = `900 ${Math.round(w * 0.032)}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(12 + p * 88)} TONS`, w * 0.56, pressY + h * 0.034);
  }

  // ---- 5. TALKING-FRUIT FELT PUPPET SERIAL ("EP 1 — PART 2 IN BIO") ----
  drawTalkingFruitScene(ctx, w, h, p, clip) {
    const cx = w * 0.5;
    const cy = h * 0.47;

    const rad = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.52);
    rad.addColorStop(0, "rgba(255,59,92,0.35)");
    rad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    // Chunky Avocado Felt Costume Puppet!
    this.drawFeltPuppet(ctx, {
      x: cx,
      y: cy,
      scale: w / 300,
      bodyColor: "#2e6b27",
      headColor: clip.wave >= 3 ? "#ffd166" : "#a7df52",
      accentColor: "#6e3e1b",
      eyeStyle: "googly",
      hat: clip.wave >= 2 ? "crown" : "beanie",
      talkSpeed: 20,
      waveArm: true,
      isCopycat: Boolean(clip.copycatOf),
      propEmoji: "🥑"
    });

    const flash = Math.floor(this.time * 10) % 2 === 0;
    this.drawFloatingStamp(
      ctx,
      cx,
      h * 0.23,
      clip.copycatLabel ? `🚨 ${clip.copycatLabel} 🚨` : "🚨 PART 2 IN BIO!! 🚨",
      flash ? "#ff3b5c" : "#ffd166",
      w
    );
    this.drawFloatingStamp(ctx, cx, h * 0.70, "⬆️ SWIPE UP TO SKIP BAIT ⬆️", "#ffffff", w);
  }

  // ---- 6. STORYTIME YAPPING FELT PUPPET + MYSTERY BOX ----
  drawStorytimeBoxScene(ctx, w, h, p, clip) {
    const cx = w * 0.5;
    const cy = h * 0.56;

    // Overly dramatic felt puppet yapping away!
    this.drawFeltPuppet(ctx, {
      x: w * 0.30,
      y: h * 0.48,
      scale: w / 410,
      bodyColor: clip.wave >= 2 ? "#e84a5f" : "#2b5876",
      headColor: clip.wave >= 2 ? "#f9c784" : "#f2a68d",
      accentColor: "#22e5ff",
      eyeStyle: "googly",
      hat: clip.wave >= 2 ? "headphones" : "beanie",
      talkSpeed: clip.fastForwardActive ? 34 : 14,
      waveArm: true
    });

    const open = Math.max(0, (p - 0.72) / 0.28);
    ctx.fillStyle = "#b8844c";
    this.roundRect(ctx, cx - w * 0.04, cy - h * 0.04, w * 0.34, h * 0.14, 8);
    ctx.fill();
    ctx.strokeStyle = "#5c3e1e";
    ctx.lineWidth = 4;
    ctx.stroke();

    if (open > 0.1) {
      ctx.fillStyle = "#c8ff2e";
      ctx.font = `900 ${Math.round(w * 0.09)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText("🤯", cx + w * 0.13, cy - h * 0.06 - open * 36);
    }

    const yapLines = [
      "So basically in 2014...",
      "Wait let me grab water...",
      "Anyway my cousin said...",
      "HERE'S THE TWIST!!"
    ];
    this.drawFloatingStamp(ctx, cx, h * 0.28, `💬 "${yapLines[Math.min(3, Math.floor(p * 4))]}"`, clip.fastForwardActive ? "#c8ff2e" : "#22e5ff", w);
  }

  // ---- 7. 4-STEP CHEF PUPPET REVEAL ----
  drawFourStepsScene(ctx, w, h, p, clip) {
    // Chef puppet peeking from top-right!
    this.drawFeltPuppet(ctx, {
      x: w * 0.78,
      y: h * 0.25,
      scale: w / 560,
      bodyColor: "#1f6f54",
      headColor: "#f5c29b",
      accentColor: "#c8ff2e",
      eyeStyle: "button",
      hat: "chef",
      talkSpeed: 12,
      propEmoji: "🌮"
    });

    const step = Math.min(4, Math.floor(p * 4) + 1);
    const labels = ["1. CRUSH CHIPS", "2. MELT CHEDDAR", "3. FOLD + SEAR", "4. CRUNCH REVEAL!"];
    for (let i = 0; i < 4; i++) {
      const active = i < step;
      const by = h * 0.34 + i * h * 0.09;
      ctx.fillStyle = active ? "rgba(200,255,46,0.18)" : "rgba(255,255,255,0.06)";
      ctx.strokeStyle = active ? "#c8ff2e" : "rgba(255,255,255,0.18)";
      ctx.lineWidth = active ? 3 : 1.5;
      this.roundRect(ctx, w * 0.10, by, w * 0.70, h * 0.07, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? "#ffffff" : "rgba(255,255,255,0.45)";
      ctx.font = `800 ${Math.round(w * 0.04)}px system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(labels[i], w * 0.15, by + h * 0.045);
    }
  }

  // ---- 8. TWO OPTIONS SPLIT SCREEN PUPPET FACE-OFF ----
  drawTwoOptionsScene(ctx, w, h, p, clip) {
    ctx.fillStyle = "rgba(34,229,255,0.12)";
    ctx.fillRect(0, h * 0.16, w * 0.5, h * 0.58);
    ctx.fillStyle = "rgba(255,59,92,0.12)";
    ctx.fillRect(w * 0.5, h * 0.16, w * 0.5, h * 0.58);

    // Left puppet (Street Taco fan) vs Right puppet (Fancy Gold-Leaf snob)
    this.drawFeltPuppet(ctx, {
      x: w * 0.25,
      y: h * 0.52,
      scale: w / 470,
      bodyColor: "#148066",
      headColor: "#f7c873",
      accentColor: "#c8ff2e",
      eyeStyle: "googly",
      hat: "beanie",
      talkSpeed: 10,
      propEmoji: "🌮"
    });
    this.drawFeltPuppet(ctx, {
      x: w * 0.75,
      y: h * 0.52,
      scale: w / 470,
      bodyColor: "#6e2438",
      headColor: "#e6d0b3",
      accentColor: "#ffd166",
      eyeStyle: "shades",
      hat: "crown",
      talkSpeed: 10,
      propEmoji: "✨"
    });

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.16); ctx.lineTo(w * 0.5, h * 0.74); ctx.stroke();

    ctx.fillStyle = "#07090e";
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.45, w * 0.075, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#c8ff2e";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#c8ff2e";
    ctx.font = `900 ${Math.round(w * 0.045)}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText("VS", w * 0.5, h * 0.465);
  }

  // ---- 9. DOMINO SPIRAL WAVE + ZEN PUPPET ----
  drawDominoSpiralScene(ctx, w, h, p) {
    this.drawFeltPuppet(ctx, {
      x: w * 0.80,
      y: h * 0.25,
      scale: w / 580,
      bodyColor: "#1a525c",
      headColor: "#9ee6cf",
      accentColor: "#c8ff2e",
      eyeStyle: "button",
      hat: "beanie",
      talkSpeed: 6
    });

    const cx = w * 0.5;
    const cy = h * 0.49;
    const total = 48;
    const fallenIdx = Math.floor(p * total);
    for (let i = 0; i < total; i++) {
      const frac = i / total;
      const ang = frac * Math.PI * 3.2;
      const rad = w * 0.34 * (1 - frac * 0.58);
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad * 0.85;
      const fallen = i <= fallenIdx;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang + (fallen ? 1.1 : 0));
      ctx.fillStyle = fallen ? "#c8ff2e" : i === fallenIdx + 1 ? "#ff3b5c" : "#22e5ff";
      ctx.fillRect(-5, -13, 10, 26);
      ctx.restore();
    }
  }

  // ---- 10. KINETIC SAND SLICE + ASMR CHEF PUPPET ----
  drawKineticSandScene(ctx, w, h, p, clip) {
    const cx = w * 0.5;
    const cy = h * 0.56;
    const isPeak = p >= (clip.peakStart || 0.52) && p <= (clip.peakEnd || 0.80);
    const split = Math.max(0, (p - 0.52) * 140);

    // ASMR puppet watching intensely with button eyes!
    this.drawFeltPuppet(ctx, {
      x: w * 0.24,
      y: h * 0.34,
      scale: w / 520,
      bodyColor: clip.wave >= 2 ? "#22577a" : "#732043",
      headColor: "#f7b2ad",
      accentColor: "#22e5ff",
      eyeStyle: "button",
      hat: "headphones",
      talkSpeed: 4
    });

    const bands = ["#ff3b5c", "#ffd166", "#c8ff2e", "#22e5ff"];
    const bw = w * 0.24;
    const bh = h * 0.042;
    for (let i = 0; i < bands.length; i++) {
      ctx.fillStyle = bands[i];
      ctx.fillRect(cx - bw - split * 0.5, cy - bh * 2 + i * bh, bw, bh - 2);
      ctx.fillRect(cx + split * 0.5, cy - bh * 2 + i * bh, bw, bh - 2);
    }

    const knifeY = h * 0.26 + Math.min(1, p * 1.35) * h * 0.34;
    ctx.fillStyle = isPeak ? "#ffffff" : "#ff9e5e";
    ctx.shadowColor = "#ff3b5c";
    ctx.shadowBlur = 18;
    ctx.fillRect(cx - 4, knifeY - 56, 8, 82);
    ctx.shadowBlur = 0;

    if (isPeak) {
      this.drawFloatingStamp(ctx, cx, h * 0.24, "🔥 CLEAN CRUNCH! 🔥", "#c8ff2e", w);
    }
  }

  // ---- 11. RACCOON FELT HAND-PUPPET PORCH HEIST ----
  drawRaccoonHeistScene(ctx, w, h, p) {
    ctx.fillStyle = "rgba(30, 80, 45, 0.22)";
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#c8ff2e";
    ctx.font = `700 ${Math.round(w * 0.032)}px ui-monospace, monospace`;
    ctx.textAlign = "left";
    ctx.fillText("PORCH CAM 03 · 03:14 AM", w * 0.06, h * 0.21);

    const canX = w * 0.74;
    const canY = h * 0.58;
    ctx.fillStyle = "#4d5c66";
    this.roundRect(ctx, canX - 28, canY - 38, 56, 78, 6);
    ctx.fill();

    // Sneaky Raccoon Felt Puppet creeping toward the trash can!
    this.drawFeltPuppet(ctx, {
      x: w * 0.20 + p * w * 0.36,
      y: canY - 4,
      scale: w / 460,
      bodyColor: "#5e6c78",
      headColor: "#98a6b3",
      accentColor: "#c8ff2e",
      eyeStyle: "googly",
      hat: "raccoon",
      talkSpeed: 8,
      propEmoji: "🍕"
    });

    if (p > 0.8) {
      ctx.fillStyle = "#c8ff2e";
      ctx.font = `900 ${Math.round(w * 0.048)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText("🦝 HEIST COMPLETE!", w * 0.5, h * 0.33);
    }
  }

  // ---- 12. SECRET DROP + VAULT PUPPET ----
  drawSecretDropScene(ctx, w, h, p, clip) {
    this.drawFeltPuppet(ctx, {
      x: w * 0.5,
      y: h * 0.32,
      scale: w / 470,
      bodyColor: "#2e2412",
      headColor: "#ffd166",
      accentColor: "#c8ff2e",
      eyeStyle: "shades",
      hat: clip.wave >= 2 ? "crown" : "beanie",
      talkSpeed: 12,
      propEmoji: "🔑"
    });

    const cx = w * 0.5;
    const cy = h * 0.57;
    const pulse = 1 + Math.sin(this.time * 12) * 0.04;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = "#1b1408";
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 5;
    this.roundRect(ctx, -w * 0.34, -h * 0.09, w * 0.68, h * 0.18, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffd166";
    ctx.font = `900 ${Math.round(w * 0.038)}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText("🔓 SECRET MENU CODE", 0, -14);
    ctx.fillStyle = "#c8ff2e";
    ctx.font = `900 ${Math.round(w * 0.068)}px ui-monospace, monospace`;
    ctx.fillText("FYP-2026", 0, 26);
    ctx.restore();
  }

  // ---- 13. LIVE HEART GOAL + DJ NEON PUPPET ----
  drawLiveHeartsScene(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.48;
    const beat = 1 + Math.sin(this.time * 14) * 0.09;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = i === 0 ? "#ff3b5c" : i === 1 ? "#c8ff2e" : "#22e5ff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, (w * 0.18 + i * 28) * beat, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.drawFeltPuppet(ctx, {
      x: cx,
      y: cy,
      scale: w / 340,
      bodyColor: "#ff3b5c",
      headColor: "#22e5ff",
      accentColor: "#c8ff2e",
      eyeStyle: "shades",
      hat: "headphones",
      talkSpeed: 18,
      propEmoji: "🎧"
    });
    this.drawFloatingStamp(ctx, cx, h * 0.69, "TAP SCREEN RAPIDLY!! ❤️‍🔥", "#c8ff2e", w);
  }

  // ---- 14. LIVE NPC BAIT PUPPET ----
  drawLiveNpcScene(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.48;
    this.drawFeltPuppet(ctx, {
      x: cx,
      y: cy,
      scale: w / 330,
      bodyColor: "#ff85a2",
      headColor: "#ffe0b5",
      accentColor: "#ffd166",
      eyeStyle: "googly",
      hat: "crown",
      talkSpeed: 22,
      propEmoji: "🍦"
    });
    this.drawFloatingStamp(ctx, cx, h * 0.27, "MMM ICE CREAM SO GOOD!!", "#ffd166", w);
    this.drawFloatingStamp(ctx, cx, h * 0.68, "⬆️ SWIPE PAST THIS LIVE! ⬆️", "#ff3b5c", w);
  }

  // ---- COPYCAT DUET PIP (WITH DISTINCT COSTUME-SWAPPED FELT PUPPET) ----
  drawCopycatDuetPip(ctx, w, h, clip) {
    const pw = w * 0.28;
    const ph = h * 0.15;
    const px = w * 0.04;
    const py = h * 0.145;
    ctx.save();
    ctx.fillStyle = "rgba(7, 9, 14, 0.88)";
    ctx.strokeStyle = clip.wave >= 3 ? "#ff3b5c" : "#22e5ff";
    ctx.lineWidth = 3;
    this.roundRect(ctx, px, py, pw, ph, 10);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    this.roundRect(ctx, px + 2, py + 2, pw - 4, ph - 4, 8);
    ctx.clip();
    this.drawFeltPuppet(ctx, {
      x: px + pw * 0.5,
      y: py + ph * 0.62,
      scale: pw / 170,
      bodyColor: clip.wave >= 3 ? "#ff3b5c" : "#22e5ff",
      headColor: clip.wave >= 3 ? "#ffd166" : "#c8ff2e",
      accentColor: "#ffffff",
      eyeStyle: clip.wave >= 3 ? "shades" : "googly",
      hat: clip.wave >= 3 ? "crown" : "beanie",
      talkSpeed: 16,
      isCopycat: true
    });
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(w * 0.024)}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(clip.wave >= 3 ? "PARODY" : "DUET", px + pw / 2, py + ph - 5);
    ctx.restore();
  }

  drawBeatDropCue(ctx, w, h, p, clip) {
    const inPeak = p >= clip.peakStart && p <= clip.peakEnd;
    const cx = w * 0.5;
    const cy = h * 0.48;
    const distToPeak = Math.max(0, clip.peakStart - p);
    const outerR = w * (0.16 + distToPeak * 0.55);

    ctx.save();
    ctx.strokeStyle = inPeak ? "#c8ff2e" : "rgba(255,255,255,0.35)";
    ctx.lineWidth = inPeak ? 6 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.16, 0, Math.PI * 2);
    ctx.stroke();

    if (!inPeak && p < clip.peakStart) {
      ctx.strokeStyle = "rgba(255, 59, 92, 0.7)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();
    } else if (inPeak) {
      ctx.fillStyle = "rgba(200, 255, 46, 0.16)";
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.18, 0, Math.PI * 2);
      ctx.fill();
      this.drawFloatingStamp(ctx, cx, cy + w * 0.25, "❤️ DOUBLE-TAP NOW! ❤️", "#c8ff2e", w);
    }
    ctx.restore();
  }

  drawFastForwardOverlay(ctx, w, h, playP, clip) {
    ctx.save();
    const active = clip.fastForwardActive;
    const edgeW = w * 0.24;
    const grad = ctx.createLinearGradient(w - edgeW, 0, w, 0);
    grad.addColorStop(0, "rgba(34,229,255,0)");
    grad.addColorStop(1, active ? "rgba(200,255,46,0.32)" : "rgba(34,229,255,0.18)");
    ctx.fillStyle = grad;
    ctx.fillRect(w - edgeW, 0, edgeW, h);

    if (active) {
      ctx.strokeStyle = "rgba(200,255,46,0.45)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        const y = ((this.time * 420 + i * 95) % h);
        ctx.beginPath(); ctx.moveTo(w * 0.65, y); ctx.lineTo(w * 0.96, y); ctx.stroke();
      }
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.20, "⏩ 2× SPEED ACTIVE! ⏩", "#c8ff2e", w);
    } else {
      this.drawFloatingStamp(ctx, w * 0.5, h * 0.20, "HOLD RIGHT EDGE FOR 2× 👉", "#22e5ff", w);
    }

    const bw = w * 0.64;
    const bx = (w - bw) / 2;
    const by = h * 0.68;
    ctx.fillStyle = "rgba(7,9,14,0.8)";
    this.roundRect(ctx, bx, by, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = active ? "#c8ff2e" : "#22e5ff";
    this.roundRect(ctx, bx + 2, by + 2, Math.max(8, (bw - 4) * playP), 8, 4);
    ctx.fill();
    ctx.restore();
  }

  drawEyeLockOverlay(ctx, w, h, p, clip, state) {
    const target = getFocusTarget(clip, p);
    const tx = target.x * w;
    const ty = target.y * h;
    const r = target.radius * Math.min(w, h);
    const watchRatio = Math.min(1, clip.watchMs / Math.max(1, clip.watchTargetMs));

    ctx.save();
    ctx.strokeStyle = state.gaze.locked ? "#c8ff2e" : "#22e5ff";
    ctx.lineWidth = state.gaze.locked ? 6 : 4;
    ctx.setLineDash(state.gaze.locked ? [] : [8, 6]);
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "#c8ff2e";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(tx, ty, r + 9, -Math.PI / 2, -Math.PI / 2 + watchRatio * Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = state.gaze.locked ? "#c8ff2e" : "#ffffff";
    ctx.font = `900 ${Math.round(w * 0.034)}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(
      state.gaze.locked ? `👁️ LOCKED ${Math.round(watchRatio * 100)}%` : "👁️ HOLD GAZE HERE",
      tx,
      ty - r - 14
    );

    for (const d of clip.distractions || []) {
      if (p >= d.at && p <= d.at + 0.34) {
        const dx = d.x * w;
        const dy = d.y * h;
        const pw = w * 0.44;
        const ph = 38;
        ctx.fillStyle = "rgba(255, 59, 92, 0.94)";
        this.roundRect(ctx, Math.max(10, Math.min(w - pw - 10, dx - pw / 2)), dy - ph / 2, pw, ph, 10);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${Math.round(w * 0.028)}px system-ui`;
        ctx.textAlign = "center";
        ctx.fillText(d.text, Math.max(10 + pw / 2, Math.min(w - pw / 2 - 10, dx)), dy + 5);
      }
    }
    ctx.restore();
  }

  drawGazeReticle(ctx, w, h, gaze, emphasize) {
    const gx = gaze.x * w;
    const gy = gaze.y * h;
    ctx.save();
    ctx.strokeStyle = gaze.distracted ? "#ff3b5c" : gaze.locked ? "#c8ff2e" : "#22e5ff";
    ctx.lineWidth = emphasize ? 3 : 2;
    ctx.beginPath();
    ctx.arc(gx, gy, emphasize ? 18 : 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = gaze.locked ? "#c8ff2e" : "#22e5ff";
    ctx.beginPath();
    ctx.arc(gx, gy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawFloatingStamp(ctx, x, y, text, color, w) {
    ctx.save();
    ctx.font = `900 ${Math.round(w * 0.036)}px system-ui, sans-serif`;
    const tw = ctx.measureText(text).width + 26;
    const th = 34;
    ctx.fillStyle = "rgba(7, 9, 14, 0.84)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    this.roundRect(ctx, x - tw / 2, y - th / 2, tw, th, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.fillText(text, x, y + 6);
    ctx.restore();
  }

  renderEffects(ctx, dt) {
    for (let i = this.hearts.length - 1; i >= 0; i--) {
      const h = this.hearts[i];
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.vy += 120 * dt;
      h.alpha -= dt * 1.3;
      if (h.alpha <= 0) {
        this.hearts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, h.alpha);
      ctx.translate(h.x, h.y);
      ctx.rotate(h.rot);
      ctx.fillStyle = h.color;
      ctx.font = `${Math.round(h.size)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText("❤️", 0, 0);
      ctx.restore();
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 280 * dt;
      p.alpha -= dt * 1.5;
      if (p.alpha <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
      ctx.restore();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
