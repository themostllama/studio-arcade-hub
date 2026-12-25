/**
 * Groove Ninja — Crash-cam sumi-e renderer.
 * Samurai faces the camera at the upper center; gunmen line the lower foreground and fire upward.
 */
import { getCurrentBeat, PARRY_MIN_PROGRESS } from "./shared/engine.mjs";

export class KazeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.petals = Array.from({ length: 26 }, (_, i) => ({
      x: ((i * 37) % 100) / 100,
      y: ((i * 53) % 100) / 100,
      size: 3.5 + (i % 5) * 1.3,
      vx: -0.02 - (i % 4) * 0.01,
      vy: 0.03 + (i % 3) * 0.014,
      rot: i * 0.7,
      vrot: 0.7 + (i % 4) * 0.4
    }));
    this.stanceVisualX = 0;
    this.stanceVisualY = 0;
    this.time = 0;
    this.selfieVideo = null;
    this.beatPulse = 0;
    this.faceX = 0.5;
    this.faceY = 0.45;
    this.beatIndex = 0;
  }

  setSelfieVideo(video) {
    this.selfieVideo = video || null;
  }

  setBeatPulse(pulse) {
    this.beatPulse = Math.max(0, Math.min(1, pulse || 0));
  }

  setFaceCenter(x, y) {
    if (Number.isFinite(x)) this.faceX = Math.max(0, Math.min(1, x));
    if (Number.isFinite(y)) this.faceY = Math.max(0, Math.min(1, y));
  }

  setBeatIndex(i) {
    this.beatIndex = ((Math.floor(i) % 4) + 4) % 4;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(280, Math.round(rect.width * dpr));
    const h = Math.max(280, Math.round(rect.height * dpr));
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
    const slow = state.slowMoMs > 0 ? 0.22 : 1;
    this.time += dtSec * slow;

    const targetX = state.stance === "left" ? -1 : state.stance === "right" ? 1 : 0;
    const targetY = state.stance === "duck" ? 1 : 0;
    const lerp = Math.min(1, dtSec * 14);
    this.stanceVisualX += (targetX - this.stanceVisualX) * lerp;
    this.stanceVisualY += (targetY - this.stanceVisualY) * lerp;

    ctx.save();
    if (state.screenShake > 0.2) {
      const mag = state.screenShake * (w / 700);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this._drawBackdrop(ctx, w, h, state);
    this._drawPetals(ctx, w, h, dtSec * slow);
    this._drawSamuraiFront(ctx, w, h, state);
    if (this.selfieVideo && this.selfieVideo.readyState >= 2 && this.selfieVideo.videoWidth > 0) {
      this._drawVeilRift(ctx, w, h, state);
    }

    if (state.encounter && state.opponents && state.opponents.length) {
      this._drawGunmen(ctx, w, h, state);
      this._drawUpwardShot(ctx, w, h, state);
      this._drawStrikeRing(ctx, w, h, state);
    }

    if ((state.phase === "CUT_FLASH" || state.phase === "WAVE_CLEAR") && state.lastCut) {
      this._drawCutFX(ctx, w, h, state);
    }

    if (state.phase === "HIT_RECOVERY") {
      ctx.fillStyle = "rgba(201, 42, 42, 0.28)";
      ctx.fillRect(0, 0, w, h);
    }

    this._drawPickups(ctx, w, h, state);
    this._drawStatusCallouts(ctx, w, h, state);
    this._drawLaserEyes(ctx, w, h, state);
    this._drawRhythmHud(ctx, w, h, state);
    this._drawHeadTiltBar(ctx, w, h, state, tiltTracker);
    this._drawTiltMeter(ctx, w, h, state, tiltTracker);
    ctx.restore();
  }

  _drawBackdrop(ctx, w, h, state) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#f6efe2");
    bg.addColorStop(0.55, "#eadfcb");
    bg.addColorStop(1, "#d2c3a8");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(17, 19, 23, 0.04)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const y = (i / 12) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const pulse = this.beatPulse;
    const moonR = Math.min(w, h) * (0.22 + pulse * 0.018);
    const moonX = w * 0.5;
    const moonY = h * 0.22;
    ctx.fillStyle = pulse > 0.55 ? "#b51f1f" : "#c92a2a";
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();
    if (pulse > 0.2) {
      ctx.strokeStyle = "rgba(201, 42, 42," + (0.25 + pulse * 0.45).toFixed(3) + ")";
      ctx.lineWidth = 3 + pulse * 5;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR + 8 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Perspective road rushing toward the viewer / down to the gun line
    ctx.fillStyle = "rgba(17, 19, 23, 0.10)";
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.42);
    ctx.lineTo(w * 0.58, h * 0.42);
    ctx.lineTo(w * 0.98, h);
    ctx.lineTo(w * 0.02, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(17, 19, 23, 0.16)";
    ctx.lineWidth = Math.max(1, w * 0.002);
    for (const o of [-0.7, -0.28, 0.28, 0.7]) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + o * w * 0.06, h * 0.44);
      ctx.lineTo(w * 0.5 + o * w * 0.62, h);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(17, 19, 23, 0.45)";
    ctx.lineWidth = Math.max(3, w * 0.008);
    for (const dir of [-1, 1]) {
      const bx = dir < 0 ? w * 0.05 : w * 0.95;
      ctx.beginPath();
      ctx.moveTo(bx, h);
      ctx.quadraticCurveTo(bx + dir * w * 0.01, h * 0.5, bx + dir * w * 0.02, h * 0.08);
      ctx.stroke();
    }
  }

  _drawPetals(ctx, w, h, dt) {
    for (const p of this.petals) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.x < -0.05) p.x = 1.05;
      if (p.y > 1.05) { p.y = -0.04; p.x = Math.random(); }
      ctx.save();
      ctx.translate(p.x * w, p.y * h);
      ctx.rotate(p.rot);
      ctx.fillStyle = "rgba(201, 72, 72, 0.7)";
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * (w / 640), p.size * 0.5 * (w / 640), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _samuraiAnchor(w, h) {
    const stride = Math.sin(this.time * 7.2) * Math.min(w, h) * 0.006;
    return {
      x: w * 0.5 + this.stanceVisualX * w * 0.16,
      y: h * 0.26 + this.stanceVisualY * h * 0.06 + stride,
      s: Math.min(w, h) * 0.0054
    };
  }

  _drawVeilRift(ctx, w, h, state) {
    const vid = this.selfieVideo;
    if (!this._veilCanvas) {
      this._veilCanvas = document.createElement("canvas");
      this._veilCtx = this._veilCanvas.getContext("2d");
    }
    const vw = Math.max(2, Math.round(w));
    const vh = Math.max(2, Math.round(h * 0.58));
    if (this._veilCanvas.width !== vw || this._veilCanvas.height !== vh) {
      this._veilCanvas.width = vw;
      this._veilCanvas.height = vh;
    }
    const vctx = this._veilCtx;
    vctx.setTransform(1, 0, 0, 1, 0, 0);
    vctx.clearRect(0, 0, vw, vh);
    vctx.save();
    vctx.translate(vw / 2 + this.stanceVisualX * vw * 0.04, vh * 0.52 + this.stanceVisualY * vh * 0.04);
    vctx.scale(-1, 1);
    const srcW = vid.videoWidth;
    const srcH = vid.videoHeight;
    const side = Math.min(srcW, srcH) * 0.78;
    const cx = (1 - this.faceX) * srcW;
    const cy = this.faceY * srcH;
    const sx = Math.max(0, Math.min(srcW - side, cx - side / 2));
    const sy = Math.max(0, Math.min(srcH - side, cy - side / 2));
    const dw = vw * 0.92;
    const dh = vh * 1.05;
    vctx.drawImage(vid, sx, sy, side, side, -dw / 2, -dh / 2, dw, dh);
    vctx.restore();

    // Feathered rift mask: opaque center, soft organic fade at edges
    vctx.globalCompositeOperation = "destination-in";
    const mask = vctx.createRadialGradient(vw * 0.5, vh * 0.48, Math.min(vw, vh) * 0.16, vw * 0.5, vh * 0.50, Math.min(vw, vh) * 0.52);
    mask.addColorStop(0, "rgba(0,0,0,1)");
    mask.addColorStop(0.62, "rgba(0,0,0,0.92)");
    mask.addColorStop(0.82, "rgba(0,0,0,0.38)");
    mask.addColorStop(1, "rgba(0,0,0,0)");
    vctx.fillStyle = mask;
    vctx.fillRect(0, 0, vw, vh);
    vctx.globalCompositeOperation = "source-over";

    ctx.save();
    ctx.drawImage(this._veilCanvas, 0, 0);

    // Broken dimensional tear wisps, pulsing with the beat — not a closed oval
    const pulse = 0.35 + this.beatPulse * 0.65;
    const cx0 = w * 0.5;
    const cy0 = h * 0.27;
    const rx = w * 0.40;
    const ry = h * 0.25;
    ctx.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + this.time * 0.15;
      const span = 0.28 + (i % 3) * 0.06;
      const jag = Math.sin(this.time * 2.2 + i) * 0.04;
      ctx.strokeStyle = i % 2 === 0
        ? "rgba(201, 42, 42," + (0.22 + pulse * 0.38).toFixed(3) + ")"
        : "rgba(212, 155, 39," + (0.18 + pulse * 0.32).toFixed(3) + ")";
      ctx.lineWidth = Math.max(1.6, w * (0.003 + pulse * 0.002));
      ctx.beginPath();
      ctx.ellipse(cx0, cy0, rx * (1 + jag), ry * (1 - jag), 0, ang, ang + span);
      ctx.stroke();
      const tip = ang + span;
      const x1 = cx0 + Math.cos(tip) * rx;
      const y1 = cy0 + Math.sin(tip) * ry;
      ctx.strokeStyle = "rgba(17, 19, 23," + (0.28 + pulse * 0.22).toFixed(3) + ")";
      ctx.lineWidth = Math.max(1.4, w * 0.0035);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(
        x1 + Math.cos(tip) * w * 0.04,
        y1 + Math.sin(tip) * h * 0.03,
        x1 + Math.cos(tip + 0.5) * w * 0.07,
        y1 + Math.sin(tip + 0.35) * h * 0.045
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawSamuraiFront(ctx, w, h, state) {
    const a = this._samuraiAnchor(w, h);
    const s = a.s;
    const duck = this.stanceVisualY;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(this.stanceVisualX * 0.16);
    ctx.scale(1, 1 - duck * 0.12);

    // Kimono body facing camera
    ctx.fillStyle = "#111317";
    ctx.beginPath();
    ctx.moveTo(-58 * s, 18 * s);
    ctx.quadraticCurveTo(-70 * s, 78 * s, -46 * s, 118 * s);
    ctx.lineTo(46 * s, 118 * s);
    ctx.quadraticCurveTo(70 * s, 78 * s, 58 * s, 18 * s);
    ctx.quadraticCurveTo(0, 4 * s, -58 * s, 18 * s);
    ctx.fill();

    // Crimson collar V
    ctx.strokeStyle = "#c92a2a";
    ctx.lineWidth = Math.max(2, 5 * s);
    ctx.beginPath();
    ctx.moveTo(-22 * s, 22 * s);
    ctx.lineTo(0, 52 * s);
    ctx.lineTo(22 * s, 22 * s);
    ctx.stroke();

    // Face plate / selfie. When the veil rift is active, skip the hard oval.
    const faceR = 28 * s;
    const faceY = -8 * s;
    const veilOn = Boolean(this.selfieVideo && this.selfieVideo.readyState >= 2 && this.selfieVideo.videoWidth > 0);
    ctx.save();
    if (!veilOn) {
      ctx.beginPath();
      ctx.ellipse(0, faceY, faceR * 0.86, faceR, 0, 0, Math.PI * 2);
      ctx.clip();
    }
    const vid = this.selfieVideo;
    if (!veilOn && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      const vw = vid.videoWidth;
      const vh = vid.videoHeight;
      const side = Math.min(vw, vh) * 0.72;
      // faceX/faceY are in mirrored selfie space; source video is unmirrored, so flip X.
      const cx = (1 - this.faceX) * vw;
      const cy = this.faceY * vh;
      const sx = Math.max(0, Math.min(vw - side, cx - side / 2));
      const sy = Math.max(0, Math.min(vh - side, cy - side / 2));
      ctx.save();
      ctx.translate(0, faceY);
      ctx.scale(-1, 1);
      ctx.drawImage(vid, sx, sy, side, side, -faceR, -faceR, faceR * 2, faceR * 2);
      ctx.restore();
    } else if (!veilOn) {
      ctx.fillStyle = "#e7d3b0";
      ctx.fillRect(-faceR, faceY - faceR, faceR * 2, faceR * 2);
      ctx.fillStyle = "#111317";
      ctx.beginPath();
      ctx.arc(-9 * s, faceY - 2 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.arc(9 * s, faceY - 2 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#111317";
      ctx.lineWidth = Math.max(1.5, 2 * s);
      ctx.beginPath();
      ctx.moveTo(-7 * s, faceY + 10 * s);
      ctx.quadraticCurveTo(0, faceY + 14 * s, 7 * s, faceY + 10 * s);
      ctx.stroke();
    }
    ctx.restore();

    // Ink outline around face only when selfie veil is off
    if (!veilOn) {
      ctx.strokeStyle = "#111317";
      ctx.lineWidth = Math.max(2, 3.2 * s);
      ctx.beginPath();
      ctx.ellipse(0, faceY, faceR * 0.86, faceR, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shinobi hood framing the face, open at the front so the selfie stays visible
    ctx.fillStyle = "#111317";
    ctx.beginPath();
    ctx.moveTo(-40 * s, 16 * s);
    ctx.quadraticCurveTo(-48 * s, -28 * s, -22 * s, -52 * s);
    ctx.quadraticCurveTo(0, -70 * s, 22 * s, -52 * s);
    ctx.quadraticCurveTo(48 * s, -28 * s, 40 * s, 16 * s);
    ctx.quadraticCurveTo(30 * s, -8 * s, 26 * s, -22 * s);
    ctx.quadraticCurveTo(0, -40 * s, -26 * s, -22 * s);
    ctx.quadraticCurveTo(-30 * s, -8 * s, -40 * s, 16 * s);
    ctx.closePath();
    ctx.fill();

    // Crimson forehead headband
    ctx.fillStyle = "#c92a2a";
    ctx.fillRect(-30 * s, -34 * s, 60 * s, 9 * s);
    ctx.fillStyle = "#fff5d6";
    ctx.fillRect(-6 * s, -32.5 * s, 12 * s, 6 * s);

    // Flowing crimson scarf tails
    const flutter = Math.sin(this.time * 5.5) * 6 * s;
    ctx.fillStyle = "#c92a2a";
    ctx.beginPath();
    ctx.moveTo(28 * s, -28 * s);
    ctx.quadraticCurveTo(62 * s, -22 * s + flutter, 86 * s, -6 * s + flutter);
    ctx.quadraticCurveTo(64 * s, -10 * s, 30 * s, -18 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(26 * s, -24 * s);
    ctx.quadraticCurveTo(58 * s, -4 * s - flutter, 78 * s, 16 * s - flutter);
    ctx.quadraticCurveTo(52 * s, 2 * s, 28 * s, -14 * s);
    ctx.closePath();
    ctx.fill();

    // Katana held forward
    const slashLit = state.phase === "STRIKE_WINDOW" || state.parryPulseMs > 0;
    ctx.strokeStyle = slashLit ? "#fff5d6" : "#efe7d6";
    ctx.lineWidth = Math.max(3, (slashLit ? 6 : 4) * s);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(34 * s, 46 * s);
    ctx.lineTo(78 * s, -8 * s);
    ctx.stroke();
    ctx.strokeStyle = "#c92a2a";
    ctx.lineWidth = Math.max(2, 3 * s);
    ctx.beginPath();
    ctx.moveTo(30 * s, 52 * s);
    ctx.lineTo(42 * s, 38 * s);
    ctx.stroke();

    ctx.restore();
  }

  _slotX(w, slot, count) {
    if (count <= 1) return w * 0.5;
    const span = Math.min(0.78, 0.22 * count);
    const left = 0.5 - span / 2;
    return w * (left + (span * slot) / (count - 1));
  }

  _drawGunmanFigure(ctx, opp, x, y, scale, active, defeatedFlash) {
    ctx.save();
    ctx.translate(x, y);
    const s = scale;
    ctx.globalAlpha = opp.alive ? 1 : 0.28;

    if (defeatedFlash && !opp.alive) {
      ctx.translate(10 * s, -6 * s);
    }

    ctx.fillStyle = "#111317";
    ctx.beginPath();
    ctx.moveTo(-26 * s, -8 * s);
    ctx.lineTo(26 * s, -8 * s);
    ctx.lineTo(34 * s, 62 * s);
    ctx.lineTo(-34 * s, 62 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -24 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();

    if (opp.archetypeId === "ronin-revolver") {
      ctx.beginPath();
      ctx.moveTo(-40 * s, -28 * s);
      ctx.quadraticCurveTo(0, -50 * s, 40 * s, -28 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-6 * s, -16 * s, 10 * s, 28 * s);
    } else if (opp.archetypeId === "high-line-rifleman") {
      ctx.fillStyle = "#c92a2a";
      ctx.fillRect(-30 * s, -8 * s, 22 * s, 6 * s);
      ctx.fillStyle = "#111317";
      ctx.fillRect(-8 * s, -46 * s, 8 * s, 52 * s);
    } else if (opp.archetypeId === "twin-flintlock") {
      ctx.fillRect(-28 * s, -18 * s, 12 * s, 26 * s);
      ctx.fillRect(16 * s, -18 * s, 12 * s, 26 * s);
    } else if (opp.archetypeId === "heavy-cannon") {
      ctx.fillRect(-40 * s, -6 * s, 80 * s, 22 * s);
      ctx.fillStyle = "#d49b27";
      ctx.beginPath();
      ctx.moveTo(-14 * s, -36 * s);
      ctx.lineTo(0, -54 * s);
      ctx.lineTo(14 * s, -36 * s);
      ctx.fill();
    } else if (opp.archetypeId === "tri-shot-sniper") {
      ctx.beginPath();
      ctx.moveTo(-30 * s, -28 * s);
      ctx.lineTo(0, -52 * s);
      ctx.lineTo(30 * s, -28 * s);
      ctx.lineTo(36 * s, 62 * s);
      ctx.lineTo(-36 * s, 62 * s);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.strokeStyle = "#c92a2a";
      ctx.lineWidth = Math.max(2, 4 * s);
      ctx.beginPath();
      ctx.moveTo(-24 * s, -48 * s);
      ctx.quadraticCurveTo(0, -28 * s, 24 * s, -48 * s);
      ctx.stroke();
    }

    if (active && opp.alive) {
      ctx.strokeStyle = "#c92a2a";
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath();
      ctx.ellipse(0, 18 * s, 46 * s, 58 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!opp.alive) {
      ctx.strokeStyle = "#fff5d6";
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath();
      ctx.moveTo(-36 * s, 40 * s);
      ctx.lineTo(36 * s, -20 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawGunmen(ctx, w, h, state) {
    const opps = state.opponents || [];
    const count = opps.length;
    const shot = getCurrentBeat(state);
    const activeId = shot ? shot.shooterId : state.strikeTargetId;
    const scale = Math.min(w, h) * (count >= 4 ? 0.00215 : count === 3 ? 0.00245 : 0.0028);
    for (const opp of opps) {
      const dest = this._slotX(w, opp.slot, count);
      const fromLeft = opp.slot % 2 === 0;
      const startX = fromLeft ? -w * 0.08 : w * 1.08;
      let enter = 1;
      if (state.phase === "APPROACH") {
        enter = 1 - Math.max(0, Math.min(1, state.phaseTimerMs / 640));
      }
      const run = enter * enter * (3 - 2 * enter);
      const bob = opp.alive && enter < 1 ? Math.abs(Math.sin(this.time * 14 + opp.slot)) * h * 0.012 : 0;
      const x = startX + (dest - startX) * run;
      const y = h * 0.84 - bob;
      this._drawGunmanFigure(ctx, opp, x, y, scale, opp.id === activeId || opp.id === state.laserTargetId, state.phase === "CUT_FLASH");
    }
  }

  _drawUpwardShot(ctx, w, h, state) {
    if (state.phase !== "VOLLEY") return;
    const shot = getCurrentBeat(state);
    if (!shot) return;
    const opps = state.opponents || [];
    const originX = this._slotX(w, shot.slot, opps.length);
    const originY = h * 0.78;
    const sam = this._samuraiAnchor(w, h);

    let targetX = sam.x;
    let targetY = sam.y + 10;
    if (shot.lane === "left") targetX = sam.x - w * 0.12;
    else if (shot.lane === "right") targetX = sam.x + w * 0.12;
    else if (shot.lane === "high") targetY = sam.y - h * 0.04;
    else if (shot.lane === "parry") targetY = sam.y + h * 0.02;

    const progress = Math.max(0, Math.min(1, state.beatElapsedMs / shot.durationMs));

    ctx.save();
    if (shot.isFeint) {
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.setLineDash([8, 7]);
    } else if (shot.requiresParry) {
      ctx.strokeStyle = "rgba(212, 155, 39, 0.9)";
    } else {
      ctx.strokeStyle = "rgba(201, 42, 42, 0.78)";
      ctx.setLineDash([10, 6]);
    }
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(targetX, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    if (shot.isFeint) {
      ctx.fillStyle = "#111317";
      ctx.font = "800 " + Math.round(Math.min(w, h) * 0.032) + "px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SILVER FEINT — HOLD", w * 0.5, h * 0.48);
      ctx.restore();
      return;
    }

    const ease = progress * progress;
    const bx = originX + (targetX - originX) * ease;
    const by = originY + (targetY - originY) * ease;
    const bulletR = Math.max(4, Math.min(w, h) * (shot.requiresParry ? 0.028 : 0.018) * (0.45 + ease));

    ctx.strokeStyle = shot.requiresParry ? "#d49b27" : "#c92a2a";
    ctx.lineWidth = bulletR * 1.3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(originX + (targetX - originX) * Math.max(0, ease - 0.16), originY + (targetY - originY) * Math.max(0, ease - 0.16));
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.fillStyle = "#fff5d6";
    ctx.beginPath();
    ctx.arc(bx, by, bulletR, 0, Math.PI * 2);
    ctx.fill();

    if (shot.requiresParry) {
      const ringR = Math.min(w, h) * (0.16 - progress * 0.08);
      ctx.strokeStyle = progress >= PARRY_MIN_PROGRESS ? "#fff5d6" : "#d49b27";
      ctx.lineWidth = progress >= PARRY_MIN_PROGRESS ? 5 : 3;
      ctx.beginPath();
      ctx.arc(sam.x, sam.y, Math.max(16, ringR), 0, Math.PI * 2);
      ctx.stroke();
    }

    const cue = shot.requiresParry
      ? "CENTER + SLASH TO SPLIT"
      : shot.lane === "high"
      ? "DUCK LOW"
      : shot.lane === "left"
      ? "LEAN RIGHT"
      : shot.lane === "right"
      ? "LEAN LEFT"
      : "LEAN LEFT OR RIGHT";
    ctx.fillStyle = shot.requiresParry ? "#8a5a00" : "#9c1c1c";
    ctx.font = "800 " + Math.round(Math.min(w, h) * 0.034) + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(cue, w * 0.5, h * 0.58);
    ctx.restore();
  }

  _drawStrikeRing(ctx, w, h, state) {
    if (state.phase !== "STRIKE_WINDOW") return;
    const opps = state.opponents || [];
    const target = opps.find((o) => o.id === state.strikeTargetId);
    if (!target) return;
    const x = this._slotX(w, target.slot, opps.length);
    const y = h * 0.80;
    const converge = state.strikeConvergeMs || state.strikeDurationMs * 0.68;
    const progress = Math.max(0, Math.min(1.15, state.strikeElapsedMs / Math.max(1, converge)));
    const inner = Math.min(w, h) * 0.055;
    const outer = inner + Math.max(0, 1 - progress) * Math.min(w, h) * 0.16;
    const offset = state.strikeElapsedMs - converge;
    const sweet = Math.abs(offset) <= 70;
    const good = Math.abs(offset) <= 180;

    ctx.save();
    ctx.strokeStyle = sweet ? "#fff5d6" : good ? "#d49b27" : "rgba(212,155,39,0.7)";
    ctx.lineWidth = sweet ? Math.max(5, w * 0.012) : Math.max(3, w * 0.007);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(14, outer), 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 245, 214, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.min(w, h) * 0.055, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#111317";
    ctx.font = "900 " + Math.round(Math.min(w, h) * 0.034) + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    let judge = "GOLDEN TIMING CIRCLE";
    if (sweet) judge = "ON BEAT · PERFECT";
    else if (good) judge = offset < 0 ? "EARLY · GOOD" : "LATE · GOOD";
    else if (progress > 1) judge = "OFF BEAT";
    ctx.fillText(judge, w * 0.5, h * 0.58);
    ctx.restore();
  }

  _drawCutFX(ctx, w, h, state) {
    const cut = state.lastCut;
    if (!cut) return;
    const opps = state.opponents || [];
    const x = this._slotX(w, cut.slot || 0, Math.max(1, opps.length));
    const y = h * 0.82;
    const style = cut.slashStyle;
    ctx.save();
    ctx.lineCap = "round";

    if (style === "twin-shuriken") {
      for (const ox of [-w * 0.05, w * 0.05]) {
        ctx.save();
        ctx.translate(x + ox, y - h * 0.02);
        ctx.rotate(this.time * 8 + ox);
        ctx.fillStyle = "#111317";
        ctx.strokeStyle = "#fff5d6";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          ctx.lineTo(Math.cos(ang) * 22, Math.sin(ang) * 22);
          ctx.lineTo(Math.cos(ang + 0.45) * 8, Math.sin(ang + 0.45) * 8);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (style === "kunai-chain") {
      ctx.strokeStyle = "#d8ccb4";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, h * 0.42);
      ctx.quadraticCurveTo((w * 0.5 + x) / 2, h * 0.62, x, y);
      ctx.stroke();
      ctx.fillStyle = "#111317";
      ctx.beginPath();
      ctx.moveTo(x, y - 18);
      ctx.lineTo(x + 8, y + 10);
      ctx.lineTo(x - 8, y + 10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#fff5d6";
      ctx.stroke();
    } else if (style === "smoke-vanish") {
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = "rgba(17,19,23," + (0.18 + (i % 3) * 0.08) + ")";
        ctx.beginPath();
        ctx.arc(x + Math.cos(i) * 28, y - 10 + Math.sin(i * 1.7) * 18, 16 + i * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "#fff5d6";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 30, y + 16);
      ctx.lineTo(x + 34, y - 28);
      ctx.stroke();
    } else if (style === "crimson-crescent") {
      ctx.strokeStyle = "#c92a2a";
      ctx.lineWidth = Math.max(7, Math.min(w, h) * 0.018);
      ctx.beginPath();
      ctx.arc(x, y, Math.min(w, h) * 0.12, -0.4, Math.PI * 1.45);
      ctx.stroke();
      ctx.strokeStyle = "#fff5d6";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, Math.min(w, h) * 0.12, -0.2, Math.PI * 1.3);
      ctx.stroke();
    } else if (style === "bullet-split") {
      ctx.strokeStyle = "#d49b27";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x, y - h * 0.12);
      ctx.lineTo(x, y + h * 0.08);
      ctx.stroke();
      ctx.fillStyle = "#fff5d6";
      ctx.beginPath();
      ctx.arc(x - 22, y, 10, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + 22, y, 10, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
    } else {
      // Shadow-blink cleave: offset afterimage slash
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = "#111317";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.16, y + 8);
      ctx.lineTo(x + w * 0.12, y - h * 0.08);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#c92a2a";
      ctx.lineWidth = Math.max(6, Math.min(w, h) * 0.018);
      ctx.beginPath();
      ctx.moveTo(x - w * 0.14, y);
      ctx.lineTo(x + w * 0.14, y - h * 0.06);
      ctx.stroke();
      ctx.strokeStyle = "#fff5d6";
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    const label = (cut.grade === "PERFECT" ? "PERFECT · " : "GOOD · ") + cut.cutName;
    ctx.fillStyle = "rgba(17,19,23,0.9)";
    const bw = Math.min(w * 0.86, 460);
    const bh = Math.min(w, h) * 0.075;
    ctx.fillRect(w * 0.5 - bw / 2, h * 0.56, bw, bh);
    ctx.fillStyle = "#fff5d6";
    ctx.font = "900 " + Math.round(bh * 0.38) + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w * 0.5, h * 0.56 + bh / 2);
    ctx.restore();
  }

  _drawPickups(ctx, w, h, state) {
    const p = state.pickup;
    if (!p) return;
    const laneX = p.lane === "left" ? w * 0.22 : p.lane === "right" ? w * 0.78 : w * 0.5;
    const drift = Math.min(1, (p.ageMs || 0) / 900);
    const y = h * (0.92 - drift * 0.28) + (p.lane === "duck" ? h * 0.02 : 0);
    const sw = Math.min(w, h) * 0.078;
    const sh = sw * 1.35;
    const cursed = p.kind === "hex";

    ctx.save();
    ctx.translate(laneX, y);

    // Shared parchment shinobi-scroll silhouette
    ctx.fillStyle = "#f3e6cc";
    ctx.strokeStyle = "#3a3228";
    ctx.lineWidth = Math.max(1.5, sw * 0.06);
    ctx.beginPath();
    ctx.moveTo(-sw * 0.42, -sh * 0.46);
    ctx.lineTo(sw * 0.42, -sh * 0.46);
    ctx.quadraticCurveTo(sw * 0.52, 0, sw * 0.42, sh * 0.46);
    ctx.lineTo(-sw * 0.42, sh * 0.46);
    ctx.quadraticCurveTo(-sw * 0.52, 0, -sw * 0.42, -sh * 0.46);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rolled ends
    ctx.fillStyle = "#e7d3ae";
    ctx.beginPath();
    ctx.ellipse(0, -sh * 0.46, sw * 0.46, sh * 0.08, 0, 0, Math.PI * 2);
    ctx.ellipse(0, sh * 0.46, sw * 0.46, sh * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (cursed) {
      // Frayed dark-charcoal ink seal
      ctx.fillStyle = "#2a2c31";
      ctx.beginPath();
      ctx.moveTo(-sw * 0.48, -sh * 0.06);
      ctx.lineTo(sw * 0.46, -sh * 0.02);
      ctx.lineTo(sw * 0.42, sh * 0.12);
      ctx.lineTo(-sw * 0.40, sh * 0.08);
      ctx.closePath();
      ctx.fill();
      // Jagged crack / tear
      ctx.strokeStyle = "#1a1c20";
      ctx.lineWidth = Math.max(1.5, sw * 0.055);
      ctx.beginPath();
      ctx.moveTo(-sw * 0.18, -sh * 0.34);
      ctx.lineTo(-sw * 0.02, -sh * 0.16);
      ctx.lineTo(-sw * 0.16, -sh * 0.02);
      ctx.lineTo(sw * 0.08, sh * 0.16);
      ctx.lineTo(-sw * 0.04, sh * 0.34);
      ctx.stroke();
      // Faint downward ink wisps
      ctx.strokeStyle = "rgba(28, 30, 36, 0.45)";
      ctx.lineWidth = Math.max(1, sw * 0.04);
      for (const ox of [-sw * 0.16, 0, sw * 0.18]) {
        ctx.beginPath();
        ctx.moveTo(ox, sh * 0.52);
        ctx.quadraticCurveTo(ox + sw * 0.08, sh * 0.72, ox - sw * 0.04, sh * 0.92);
        ctx.stroke();
      }
    } else {
      // Warm gold-vermilion ribbon
      ctx.fillStyle = "#c92a2a";
      ctx.fillRect(-sw * 0.48, -sh * 0.05, sw * 0.96, sh * 0.12);
      ctx.fillStyle = "#d49b27";
      ctx.fillRect(-sw * 0.12, -sh * 0.08, sw * 0.24, sh * 0.18);
      // Subtle upward spark flecks
      ctx.fillStyle = "rgba(212, 155, 39, 0.85)";
      const sparks = [[-sw * 0.22, -sh * 0.62], [sw * 0.08, -sh * 0.74], [sw * 0.28, -sh * 0.58]];
      for (const [sx, sy] of sparks) {
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.4, sw * 0.045), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawStatusCallouts(ctx, w, h, state) {
    if (state.debuff && state.debuff.kind === "ink-fog") {
      ctx.fillStyle = "rgba(17, 19, 23, 0.38)";
      ctx.fillRect(0, h * 0.46, w, h * 0.54);
    }
    let msg = "";
    if (state.armedFinisher) msg = "SCROLL ARMED · " + state.armedFinisher.cutName;
    else if (state.debuff) msg = (state.debuff.label || "CURSED HEX") + " · " + Math.ceil(state.debuff.remainingMs / 1000) + "s";
    if (!msg) return;
    ctx.save();
    ctx.fillStyle = state.debuff && !state.armedFinisher ? "#1c2030" : "#8a5a00";
    ctx.font = "800 " + Math.round(Math.min(w, h) * 0.028) + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(msg, w * 0.5, h * 0.62);
    ctx.restore();
  }

  _drawLaserEyes(ctx, w, h, state) {
    if (!state.laserEnabled && !(state.laserBeamMs > 0)) return;
    const a = this._samuraiAnchor(w, h);
    const s = a.s;
    const charge = Math.max(0, Math.min(1, (state.laserChargeMs || 0) / 350));
    const veilOn = Boolean(this.selfieVideo && this.selfieVideo.readyState >= 2 && this.selfieVideo.videoWidth > 0);
    const eyeY = veilOn ? h * 0.30 : a.y - 8 * s;
    const eyeDX = veilOn ? w * 0.07 : 9 * s;
    ctx.save();
    if (state.laserEnabled && charge > 0.05) {
      for (const dir of [-1, 1]) {
        const ex = a.x + dir * eyeDX;
        const glow = ctx.createRadialGradient(ex, eyeY, 1, ex, eyeY, 10 * s * (0.6 + charge));
        glow.addColorStop(0, "rgba(255,245,214," + (0.55 + charge * 0.4).toFixed(3) + ")");
        glow.addColorStop(0.45, "rgba(201,42,42," + (0.45 + charge * 0.4).toFixed(3) + ")");
        glow.addColorStop(1, "rgba(201,42,42,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(ex, eyeY, 12 * s * (0.5 + charge), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (state.laserBeamMs > 0) {
      const opps = state.opponents || [];
      const target = opps.find((o) => o.id === state.laserFiredId) || opps[0];
      const tx = target ? this._slotX(w, target.slot || 0, Math.max(1, opps.length)) : w * 0.5;
      const ty = h * 0.82;
      ctx.lineCap = "round";
      for (const dir of [-1, 1]) {
        const ex = a.x + dir * eyeDX;
        ctx.strokeStyle = "rgba(201,42,42,0.85)";
        ctx.lineWidth = Math.max(4, w * 0.01);
        ctx.beginPath();
        ctx.moveTo(ex, eyeY);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.strokeStyle = "#fff5d6";
        ctx.lineWidth = Math.max(2, w * 0.004);
        ctx.beginPath();
        ctx.moveTo(ex, eyeY);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawRhythmHud(ctx, w, h, state) {
    const label = state.subdivisionLabel || "1/1 DOWNBEAT";
    ctx.save();
    ctx.fillStyle = "rgba(17,19,23,0.82)";
    const pw = Math.min(w * 0.42, 168);
    ctx.fillRect(w - pw - 10, 10, pw, 28);
    ctx.fillStyle = "#fff5d6";
    ctx.font = "800 12px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w - pw, 24);
    for (let i = 0; i < 4; i++) {
      const on = i === this.beatIndex;
      ctx.beginPath();
      ctx.fillStyle = on ? "#c92a2a" : "rgba(255,245,214,0.45)";
      ctx.arc(w - 18 - (3 - i) * 12, 24, on ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawHeadTiltBar(ctx, w, h, state, tiltTracker) {
    if (!tiltTracker || tiltTracker.mode === "TOUCH") return;
    const a = this._samuraiAnchor(w, h);
    const bw = Math.min(w * 0.28, 120);
    const bh = 10;
    const x = a.x - bw / 2;
    const y = a.y + Math.min(w, h) * 0.20;
    ctx.save();
    ctx.fillStyle = "rgba(17,19,23,0.78)";
    ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = "#fff5d6";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("◀", x - 10, y + 8);
    ctx.fillText("▶", x + bw + 10, y + 8);
    const dot = x + bw * 0.5 + (tiltTracker.tiltNormX || 0) * bw * 0.42;
    ctx.beginPath();
    ctx.fillStyle = state.stance === "duck" ? "#d49b27" : "#c92a2a";
    ctx.arc(dot, y + bh / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawTiltMeter(ctx, w, h, tiltTracker) {
    if (!tiltTracker || tiltTracker.mode === "TOUCH") return;
    const mw = Math.min(w * 0.24, 120);
    const mx = 14;
    const my = 12;
    ctx.fillStyle = "rgba(17,19,23,0.7)";
    ctx.fillRect(mx, my, mw, 10);
    const dotX = mx + mw * 0.5 + (tiltTracker.tiltNormX || 0) * mw * 0.42;
    ctx.fillStyle = "#fff5d6";
    ctx.beginPath();
    ctx.arc(dotX, my + 5, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}
