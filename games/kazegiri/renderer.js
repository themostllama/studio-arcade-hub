/**
 * KazeGiri (Blade Slip) — Sumi-e Ink Wash & Crimson Moon Canvas Renderer
 * Palette: Parchment #efe7d6, Sumi Ink #111317, Vermilion Blood Moon #c92a2a, Gold Flash #fff5d6
 */
import { getCurrentBeat, PARRY_MIN_PROGRESS } from "./shared/engine.mjs";

export class KazeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.petals = Array.from({ length: 28 }, (_, i) => ({
      x: (i * 37) % 100 / 100,
      y: (i * 53) % 100 / 100,
      size: 3.5 + (i % 5) * 1.4,
      vx: -0.025 - (i % 4) * 0.012,
      vy: 0.032 + (i % 3) * 0.015,
      rot: i * 0.7,
      vrot: 0.8 + (i % 4) * 0.45
    }));
    this.stanceVisualX = 0;
    this.stanceVisualY = 0;
    this.time = 0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.round(rect.width * dpr));
    const h = Math.max(300, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(state, tiltTracker, dtSec) {
    this.resize();
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const slowFactor = state.slowMoMs > 0 ? 0.2 : 1.0;
    this.time += dtSec * slowFactor;

    // Smooth samurai foreground lean animation
    const targetX = state.stance === "left" ? -1 : state.stance === "right" ? 1 : 0;
    const targetY = state.stance === "duck" ? 1 : 0;
    const lerp = Math.min(1, dtSec * 16);
    this.stanceVisualX += (targetX - this.stanceVisualX) * lerp;
    this.stanceVisualY += (targetY - this.stanceVisualY) * lerp;

    ctx.save();
    if (state.screenShake > 0.2) {
      const mag = state.screenShake * (w / 700);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this._drawBackdrop(ctx, w, h, state);
    this._drawPetals(ctx, w, h, dtSec * slowFactor);

    if (state.encounter) {
      this._drawEnemy(ctx, w, h, state);
      this._drawBulletAndTelegraph(ctx, w, h, state);
    } else {
      this._drawTitleSilhouette(ctx, w, h);
    }

    this._drawPlayerSamurai(ctx, w, h, state);

    if (state.phase === "BULLET_TIME" && state.lastCut) {
      this._drawCounterCutFX(ctx, w, h, state);
    }

    if (state.phase === "HIT_RECOVERY") {
      const a = Math.min(0.42, (state.phaseTimerMs / 700) * 0.45);
      ctx.fillStyle = `rgba(201, 42, 42, ${a.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    this._drawTiltMeter(ctx, w, h, state, tiltTracker);
    ctx.restore();
  }

  _drawBackdrop(ctx, w, h, state) {
    // Warm sumi-e parchment wash (NO purple gradients)
    const isSlowMo = state.phase === "BULLET_TIME";
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.34, w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    if (isSlowMo) {
      bg.addColorStop(0, "#f5ead6");
      bg.addColorStop(0.62, "#e4d2b4");
      bg.addColorStop(1, "#2a1d1a");
    } else {
      bg.addColorStop(0, "#f4ede0");
      bg.addColorStop(0.68, "#e6dbc6");
      bg.addColorStop(1, "#cbbca2");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle rice-paper horizontal brush texture lines
    ctx.strokeStyle = "rgba(17, 19, 23, 0.035)";
    ctx.lineWidth = Math.max(1, h * 0.002);
    for (let i = 0; i < 14; i++) {
      const y = (i / 14) * h + Math.sin(i * 1.9) * 8;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Giant Vermilion Blood Moon
    const moonR = Math.min(w, h) * (isSlowMo ? 0.27 : 0.23);
    const moonX = w * 0.5;
    const moonY = h * 0.33;
    ctx.save();
    ctx.fillStyle = isSlowMo ? "#b51f1f" : "#c92a2a";
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    // Ink-wash mist band crossing the lower moon
    ctx.fillStyle = "rgba(239, 231, 214, 0.22)";
    ctx.fillRect(moonX - moonR * 1.2, moonY + moonR * 0.34, moonR * 2.4, moonR * 0.22);
    ctx.restore();

    // Distant sumi-e mountains & Torii gate horizon
    const horizonY = h * 0.56;
    ctx.fillStyle = "rgba(17, 19, 23, 0.16)";
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.quadraticCurveTo(w * 0.22, horizonY - h * 0.11, w * 0.44, horizonY - h * 0.02);
    ctx.quadraticCurveTo(w * 0.72, horizonY - h * 0.13, w, horizonY - h * 0.03);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Ground ink wash plane with 3D perspective dojo floor lines
    const floorGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    floorGrad.addColorStop(0, "rgba(17, 19, 23, 0.14)");
    floorGrad.addColorStop(1, "rgba(17, 19, 23, 0.34)");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    ctx.strokeStyle = "rgba(17, 19, 23, 0.14)";
    ctx.lineWidth = Math.max(1, w * 0.002);
    for (const offset of [-0.9, -0.45, 0, 0.45, 0.9]) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + offset * w * 0.12, horizonY);
      ctx.lineTo(w * 0.5 + offset * w * 0.68, h);
      ctx.stroke();
    }

    // Bamboo silhouettes framing left and right edges
    this._drawBambooCluster(ctx, w * 0.06, h, 1, w);
    this._drawBambooCluster(ctx, w * 0.94, h, -1, w);
  }

  _drawBambooCluster(ctx, baseX, h, dir, w) {
    ctx.save();
    ctx.strokeStyle = "rgba(17, 19, 23, 0.55)";
    const sway = Math.sin(this.time * 1.1) * (w * 0.008);
    for (let s = 0; s < 2; s++) {
      const bx = baseX + dir * s * (w * 0.03);
      ctx.lineWidth = Math.max(3, w * (0.011 - s * 0.003));
      ctx.beginPath();
      ctx.moveTo(bx, h);
      ctx.quadraticCurveTo(bx + sway, h * 0.5, bx + dir * w * 0.015 + sway * 1.6, h * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPetals(ctx, w, h, dt) {
    ctx.save();
    for (const p of this.petals) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.x < -0.05) p.x = 1.05;
      if (p.y > 1.05) {
        p.y = -0.05;
        p.x = Math.random();
      }
      ctx.save();
      ctx.translate(p.x * w, p.y * h);
      ctx.rotate(p.rot);
      ctx.fillStyle = "rgba(217, 72, 72, 0.72)";
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * (w / 620), p.size * 0.52 * (w / 620), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawTitleSilhouette(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.54;
    const s = Math.min(w, h) * 0.0022;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#111317";
    // Iconic lone ronin standing before the blood moon
    ctx.beginPath();
    ctx.ellipse(0, -56 * s, 38 * s, 9 * s, 0, 0, Math.PI * 2); // wide kasa hat
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18 * s, -44 * s);
    ctx.lineTo(18 * s, -44 * s);
    ctx.lineTo(28 * s, 40 * s);
    ctx.lineTo(-28 * s, 40 * s);
    ctx.closePath();
    ctx.fill();
    // Katana across hip
    ctx.strokeStyle = "#fff5d6";
    ctx.lineWidth = Math.max(2, 3 * s);
    ctx.beginPath();
    ctx.moveTo(-48 * s, 8 * s);
    ctx.lineTo(44 * s, -12 * s);
    ctx.stroke();
    ctx.restore();
  }

  _drawEnemy(ctx, w, h, state) {
    const enc = state.encounter;
    const cx = w * 0.5;
    const cy = h * 0.52;
    const scale = Math.min(w, h) * 0.0025;
    const isCut = state.phase === "BULLET_TIME";
    const splitOffset = isCut ? (1 - state.phaseTimerMs / 880) * 26 * scale : 0;

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle approach slide-in
    if (state.phase === "APPROACH") {
      const t = Math.max(0, state.phaseTimerMs / 520);
      ctx.globalAlpha = 1 - t * 0.85;
      ctx.scale(0.85 + (1 - t) * 0.15, 0.85 + (1 - t) * 0.15);
    }

    const drawHalf = (clipTop, dx, dy) => {
      ctx.save();
      ctx.translate(dx, dy);
      if (isCut) {
        ctx.beginPath();
        if (clipTop) ctx.rect(-140 * scale, -140 * scale, 280 * scale, 138 * scale);
        else ctx.rect(-140 * scale, -2 * scale, 280 * scale, 145 * scale);
        ctx.clip();
      }

      ctx.fillStyle = "#111317";
      // Torso & cloak
      ctx.beginPath();
      ctx.moveTo(-22 * scale, -44 * scale);
      ctx.lineTo(22 * scale, -44 * scale);
      ctx.lineTo(34 * scale, 48 * scale);
      ctx.lineTo(-34 * scale, 48 * scale);
      ctx.closePath();
      ctx.fill();

      // Head
      ctx.beginPath();
      ctx.arc(0, -56 * scale, 13 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Distinct silhouette headgear & weapon per gunman archetype
      if (enc.archetypeId === "ronin-revolver") {
        // Wide straw kasa hat + outstretched revolver
        ctx.beginPath();
        ctx.moveTo(-42 * scale, -60 * scale);
        ctx.quadraticCurveTo(0, -82 * scale, 42 * scale, -60 * scale);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(14 * scale, -30 * scale, 34 * scale, 8 * scale);
      } else if (enc.archetypeId === "high-line-rifleman") {
        // Flowing scarf + long elevated rifle
        ctx.fillStyle = "#c92a2a";
        ctx.fillRect(-38 * scale, -42 * scale, 26 * scale, 7 * scale);
        ctx.fillStyle = "#111317";
        ctx.fillRect(-46 * scale, -48 * scale, 96 * scale, 7 * scale);
      } else if (enc.archetypeId === "twin-flintlock") {
        // Crossed crimson bandolier + twin flintlocks
        ctx.strokeStyle = "#c92a2a";
        ctx.lineWidth = Math.max(2, 4 * scale);
        ctx.beginPath();
        ctx.moveTo(-20 * scale, -42 * scale);
        ctx.lineTo(20 * scale, 16 * scale);
        ctx.stroke();
        ctx.fillStyle = "#111317";
        ctx.fillRect(-52 * scale, -28 * scale, 30 * scale, 8 * scale);
        ctx.fillRect(22 * scale, -28 * scale, 30 * scale, 8 * scale);
      } else if (enc.archetypeId === "heavy-cannon") {
        // Broad armored kabuto shoulders + massive siege hand-cannon
        ctx.fillRect(-44 * scale, -42 * scale, 88 * scale, 24 * scale);
        ctx.fillStyle = "#d49b27";
        ctx.beginPath();
        ctx.moveTo(-18 * scale, -66 * scale);
        ctx.lineTo(0, -84 * scale);
        ctx.lineTo(18 * scale, -66 * scale);
        ctx.fill();
        ctx.fillStyle = "#111317";
        ctx.beginPath();
        ctx.arc(0, -18 * scale, 18 * scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (enc.archetypeId === "tri-shot-sniper") {
        // High collar cloak + hooded sniper silhouette
        ctx.beginPath();
        ctx.moveTo(-36 * scale, -56 * scale);
        ctx.lineTo(0, -82 * scale);
        ctx.lineTo(36 * scale, -56 * scale);
        ctx.lineTo(44 * scale, 48 * scale);
        ctx.lineTo(-44 * scale, 48 * scale);
        ctx.closePath();
        ctx.fill();
      } else {
        // Shogunate Crimson Captain — horned kabuto crest
        ctx.strokeStyle = "#c92a2a";
        ctx.lineWidth = Math.max(2, 4 * scale);
        ctx.beginPath();
        ctx.moveTo(-28 * scale, -84 * scale);
        ctx.quadraticCurveTo(0, -58 * scale, 28 * scale, -84 * scale);
        ctx.stroke();
        ctx.fillStyle = "#111317";
        ctx.fillRect(-44 * scale, -32 * scale, 88 * scale, 10 * scale);
      }

      ctx.restore();
    };

    if (isCut) {
      drawHalf(true, splitOffset, -splitOffset * 0.45);
      drawHalf(false, -splitOffset * 0.55, splitOffset * 0.2);
    } else {
      drawHalf(true, 0, 0);
    }

    ctx.restore();
  }

  _drawBulletAndTelegraph(ctx, w, h, state) {
    if (state.phase !== "TELEGRAPH") return;
    const beat = getCurrentBeat(state);
    if (!beat) return;

    const progress = Math.max(0, Math.min(1, state.beatElapsedMs / beat.durationMs));
    const originX = w * 0.5;
    const originY = h * 0.46;

    // Target coordinates in foreground for each lane
    let targetX = w * 0.5;
    let targetY = h * 0.78;
    if (beat.lane === "left") targetX = w * 0.28;
    else if (beat.lane === "right") targetX = w * 0.72;
    else if (beat.lane === "high") targetY = h * 0.58;
    else if (beat.lane === "parry") targetY = h * 0.73;

    // 1. Telegraphed sightline / laser trajectory
    ctx.save();
    if (beat.isFeint) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
      ctx.setLineDash([8, 8]);
    } else if (beat.requiresParry) {
      ctx.strokeStyle = "rgba(212, 155, 39, 0.85)";
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = "rgba(201, 42, 42, 0.72)";
      ctx.setLineDash([10, 6]);
    }
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(targetX, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Danger lane highlight zone in foreground so player reads the dodge instantaneously
    const zoneR = Math.min(w, h) * (beat.requiresParry ? 0.13 : 0.095);
    if (beat.isFeint) {
      // Silver muzzle glint only (no real bullet!)
      const glintR = (1 - Math.abs(progress - 0.5) * 2) * Math.min(w, h) * 0.09;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(originX - glintR, originY);
      ctx.lineTo(originX + glintR, originY);
      ctx.moveTo(originX, originY - glintR);
      ctx.lineTo(originX, originY + glintR);
      ctx.stroke();

      ctx.fillStyle = "#111317";
      ctx.font = `700 ${Math.round(Math.min(w, h) * 0.032)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("SILVER FEINT — HOLD!", w * 0.5, h * 0.2);
      ctx.restore();
      return;
    }

    // Golden shrinking Parry Ring for Heavy Cannon / Bullet-Split
    if (beat.requiresParry) {
      const ringRadius = zoneR * (2.2 - progress * 1.25);
      const inWindow = progress >= PARRY_MIN_PROGRESS;
      ctx.strokeStyle = inWindow ? "#fff5d6" : "#d49b27";
      ctx.lineWidth = inWindow ? Math.max(4, w * 0.01) : Math.max(2, w * 0.005);
      ctx.beginPath();
      ctx.arc(targetX, targetY, Math.max(12, ringRadius), 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(212, 155, 39, 0.5)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(targetX, targetY, zoneR * 0.95, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Crimson target reticle showing where the shot will strike
      ctx.strokeStyle = "rgba(201, 42, 42, 0.58)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(targetX, targetY, zoneR * (1.25 - progress * 0.45), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. 3D Perspective Rushing Bullet Streak
    const ease = progress * progress; // Accelerating toward camera
    const bx = originX + (targetX - originX) * ease;
    const by = originY + (targetY - originY) * ease;
    const tailEase = Math.max(0, (progress - 0.18) * (progress - 0.18));
    const tx = originX + (targetX - originX) * tailEase;
    const ty = originY + (targetY - originY) * tailEase;
    const bulletR = Math.max(3, Math.min(w, h) * (beat.requiresParry ? 0.042 : 0.025) * (0.2 + ease * 1.1));

    const streakGrad = ctx.createLinearGradient(tx, ty, bx, by);
    streakGrad.addColorStop(0, "rgba(255, 245, 214, 0)");
    streakGrad.addColorStop(0.6, beat.requiresParry ? "rgba(212, 155, 39, 0.9)" : "rgba(201, 42, 42, 0.9)");
    streakGrad.addColorStop(1, "#fff5d6");
    ctx.strokeStyle = streakGrad;
    ctx.lineWidth = bulletR * 1.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.fillStyle = "#fff5d6";
    ctx.beginPath();
    ctx.arc(bx, by, bulletR, 0, Math.PI * 2);
    ctx.fill();

    // Crisp action cue banner at top of arena
    const cueText = beat.requiresParry
      ? "⚔ CENTER + TAP PARRY!"
      : beat.lane === "high"
      ? "↓ DUCK LOW!"
      : beat.lane === "left"
      ? "LEAN RIGHT →"
      : beat.lane === "right"
      ? "← LEAN LEFT"
      : "← LEAN LEFT OR RIGHT →";

    ctx.fillStyle = beat.requiresParry ? "#8a5a00" : "#9c1c1c";
    ctx.font = `800 ${Math.round(Math.min(w, h) * 0.036)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(cueText, w * 0.5, h * 0.16);
    ctx.restore();
  }

  _drawPlayerSamurai(ctx, w, h, state) {
    const baseX = w * 0.5 + this.stanceVisualX * (w * 0.22);
    const baseY = h * 0.95 + this.stanceVisualY * (h * 0.13);
    const s = Math.min(w, h) * 0.0028;

    ctx.save();
    ctx.translate(baseX, baseY);
    ctx.rotate(this.stanceVisualX * 0.22);

    // Samurai hakama shoulders silhouette (foreground third-person)
    ctx.fillStyle = "#111317";
    ctx.beginPath();
    ctx.moveTo(-64 * s, 28 * s);
    ctx.quadraticCurveTo(-48 * s, -48 * s, 0, -54 * s);
    ctx.quadraticCurveTo(48 * s, -48 * s, 64 * s, 28 * s);
    ctx.closePath();
    ctx.fill();

    // Crimson haori collar trim
    ctx.strokeStyle = "#c92a2a";
    ctx.lineWidth = Math.max(2, 5 * s);
    ctx.beginPath();
    ctx.moveTo(-22 * s, -46 * s);
    ctx.lineTo(0, -18 * s);
    ctx.lineTo(22 * s, -46 * s);
    ctx.stroke();

    // Head & straw kasa rim
    ctx.fillStyle = "#111317";
    ctx.beginPath();
    ctx.arc(0, -76 * s, 20 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -86 * s, 46 * s, 10 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Raised katana guard (glows white-gold when Parry Pulse is armed!)
    const parryLit = state.parryPulseMs > 0;
    ctx.strokeStyle = parryLit ? "#fff5d6" : "#d8ccb4";
    ctx.lineWidth = Math.max(3, (parryLit ? 7 : 4.5) * s);
    ctx.lineCap = "round";
    ctx.beginPath();
    if (parryLit) {
      ctx.moveTo(-54 * s, -42 * s);
      ctx.lineTo(54 * s, -96 * s);
    } else {
      ctx.moveTo(26 * s, -14 * s);
      ctx.lineTo(68 * s, -68 * s);
    }
    ctx.stroke();

    if (parryLit) {
      ctx.strokeStyle = "rgba(255, 245, 214, 0.7)";
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath();
      ctx.arc(0, -68 * s, 54 * s, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawCounterCutFX(ctx, w, h, state) {
    const cut = state.lastCut;
    const t = 1 - Math.max(0, state.phaseTimerMs / 880); // 0 -> 1
    const alpha = Math.max(0, 1 - Math.pow(t, 1.8));
    const cx = w * 0.5;
    const cy = h * 0.49;

    ctx.save();
    ctx.lineCap = "round";

    const drawSlashArc = (x1, y1, x2, y2, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    const sw = Math.max(6, Math.min(w, h) * 0.022 * (1 - t * 0.45));
    const gold = `rgba(255, 245, 214, ${alpha.toFixed(3)})`;
    const crimson = `rgba(201, 42, 42, ${(alpha * 0.85).toFixed(3)})`;

    if (cut.slashStyle === "horizontal-iai" || cut.slashStyle === "thunder-step") {
      drawSlashArc(w * 0.08, cy + 8, w * 0.92, cy - 12, crimson, sw * 1.9);
      drawSlashArc(w * 0.08, cy + 8, w * 0.92, cy - 12, gold, sw * 0.85);
    } else if (cut.slashStyle === "rising-uppercut") {
      drawSlashArc(w * 0.24, h * 0.78, w * 0.76, h * 0.16, crimson, sw * 2.0);
      drawSlashArc(w * 0.24, h * 0.78, w * 0.76, h * 0.16, gold, sw * 0.9);
    } else if (cut.slashStyle === "crimson-x") {
      drawSlashArc(w * 0.18, h * 0.24, w * 0.82, h * 0.72, crimson, sw * 1.8);
      drawSlashArc(w * 0.82, h * 0.24, w * 0.18, h * 0.72, crimson, sw * 1.8);
      drawSlashArc(w * 0.18, h * 0.24, w * 0.82, h * 0.72, gold, sw * 0.75);
      drawSlashArc(w * 0.82, h * 0.24, w * 0.18, h * 0.72, gold, sw * 0.75);
    } else if (cut.slashStyle === "bullet-split") {
      // Vertical cleave + two glowing split bullet halves flying outward!
      drawSlashArc(cx, h * 0.12, cx, h * 0.86, crimson, sw * 2.1);
      drawSlashArc(cx, h * 0.12, cx, h * 0.86, gold, sw * 1.0);
      const sep = t * w * 0.26;
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(cx - sep, cy + sep * 0.25, Math.min(w, h) * 0.024, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + sep, cy + sep * 0.25, Math.min(w, h) * 0.024, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
    } else {
      // Eclipse Whirlwind / Moonlight Sever / Blossom Tempest circular moon-ring slash
      const r = Math.min(w, h) * (0.2 + t * 0.16);
      ctx.strokeStyle = crimson;
      ctx.lineWidth = sw * 1.7;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -0.4, Math.PI * 1.75);
      ctx.stroke();
      ctx.strokeStyle = gold;
      ctx.lineWidth = sw * 0.75;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -0.2, Math.PI * 1.65);
      ctx.stroke();
    }

    // Calligraphy Hanko Seal Stamp (right flank, clear of top banner)
    const stampW = Math.min(w, h) * 0.115;
    const stampH = stampW * 2.1;
    const sx = w * 0.88 - stampW * 0.5;
    const sy = h * 0.30;
    ctx.fillStyle = `rgba(201, 42, 42, ${Math.min(0.95, alpha * 1.2).toFixed(3)})`;
    ctx.fillRect(sx, sy, stampW, stampH);
    ctx.strokeStyle = `rgba(255, 245, 214, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 4, sy + 4, stampW - 8, stampH - 8);

    ctx.fillStyle = `rgba(255, 245, 214, ${alpha.toFixed(3)})`;
    const kSize = Math.round(stampW * 0.55);
    ctx.font = `800 ${kSize}px "Noto Serif JP", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const chars = Array.from(cut.cutKanji || "斬");
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, sx + stampW * 0.5, sy + stampH * ((idx + 0.6) / chars.length));
    });

    // Cut Name & Timing Grade Banner (centered high, never overlapping hanko stamp)
    ctx.fillStyle = `rgba(17, 19, 23, ${Math.min(0.92, alpha * 1.25).toFixed(3)})`;
    const bw = Math.min(w * 0.66, 320 * (w / 480));
    const bh = Math.min(w, h) * 0.105;
    const by = h * 0.15;
    ctx.fillRect(cx - bw * 0.5, by - bh * 0.5, bw, bh);
    ctx.fillStyle = "#fff5d6";
    ctx.font = `900 ${Math.round(bh * 0.44)}px system-ui, sans-serif`;
    ctx.fillText(cut.cutName, cx, by - bh * 0.1);
    ctx.fillStyle = cut.grade === "PERFECT" ? "#ffd460" : "#e6dbc6";
    ctx.font = `700 ${Math.round(bh * 0.28)}px system-ui, sans-serif`;
    ctx.fillText(`${cut.grade} SLIP · +${cut.points}`, cx, by + bh * 0.28);

    ctx.restore();
  }

  _drawTiltMeter(ctx, w, h, state, tiltTracker) {
    if (!tiltTracker || tiltTracker.mode === "TOUCH") return;
    // Live Head-Cam / Gyro balance bar at top-left of arena
    const mw = Math.min(w * 0.28, 130);
    const mh = 12;
    const mx = 16;
    const my = 16;
    ctx.save();
    ctx.fillStyle = "rgba(17, 19, 23, 0.72)";
    ctx.fillRect(mx, my, mw, mh);
    const dotX = mx + mw * 0.5 + tiltTracker.tiltNormX * (mw * 0.44);
    ctx.fillStyle = state.stance === "duck" ? "#d49b27" : "#fff5d6";
    ctx.beginPath();
    ctx.arc(dotX, my + mh * 0.5, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
