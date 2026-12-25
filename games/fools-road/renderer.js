import { POLLACK_COLUMNS, MAJOR_ARCANA, SYMBOLS_BY_ID, CARDS_BY_ID } from "./shared/data.mjs";
import { RADIAL_COORDS, getCardSceneSymbols, isSymbolSpottedOnCard, getCardGateStatus, getColumnPerspective } from "./shared/engine.mjs";
import { drawCardScene, drawMiniLandmark, drawPhysicalObject, getSceneObjectPlacements, roundRect } from "./scenes.js";

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.t = 0;
    this.particles = [];
    this.flyingRelics = [];
    this.floatingLabels = [];
    this.hitObjects = [];
    this.hitLandmarks = [];
    this.hoveredObjectId = null;
    this.hoveredCardId = null;

    // Live parallax & Fool movement
    this.foolNormX = 0.24;
    this.targetFoolNormX = 0.24;
    this.facing = 1;
    this.walkBob = 0;
    this.pointerParallaxX = 0;
    this.pointerParallaxY = 0;
    this.smoothParallaxX = 0;
    this.smoothParallaxY = 0;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  setPointer(nx, ny) {
    this.pointerParallaxX = Math.max(-1, Math.min(1, (nx - 0.5) * 2));
    this.pointerParallaxY = Math.max(-1, Math.min(1, (ny - 0.5) * 2));
  }

  walkFoolTo(normX) {
    this.targetFoolNormX = Math.max(0.12, Math.min(0.88, normX));
  }

  spawnBurst(x, y, color = "#f5d276", count = 24) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 45 + Math.random() * 145;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        r: 2 + Math.random() * 4,
        color: i % 3 === 0 ? "#52d1c6" : (i % 3 === 1 ? color : "#fff4cc"),
        life: 1,
        decay: 0.75 + Math.random() * 0.65,
      });
    }
  }

  spawnFlyingRelic(startX, startY, endX, endY, symbolId, color = "#f4c852") {
    this.flyingRelics.push({
      startX, startY, endX, endY,
      symbolId, color,
      t: 0,
      duration: 0.78,
    });
  }

  spawnFloatingLabel(x, y, text, color = "#ffe896") {
    this.floatingLabels.push({
      x, y, text, color, life: 1.0,
    });
  }

  hitTest(x, y) {
    // Physical objects in scene have highest priority
    for (let i = this.hitObjects.length - 1; i >= 0; i--) {
      const o = this.hitObjects[i];
      if (Math.hypot(x - o.x, y - o.y) <= o.r + 10) {
        return { kind: "object", ...o };
      }
    }
    // Then landmarks / signposts
    for (let i = this.hitLandmarks.length - 1; i >= 0; i--) {
      const l = this.hitLandmarks[i];
      if (Math.hypot(x - l.x, y - l.y) <= l.r + 8) {
        return { kind: l.action ? "action" : "landmark", ...l };
      }
    }
    return null;
  }

  updateHover(x, y) {
    const hit = this.hitTest(x, y);
    this.hoveredObjectId = hit && hit.kind === "object" ? hit.symbolId : null;
    this.hoveredCardId = hit && hit.kind === "landmark" ? hit.cardId : null;
    this.canvas.style.cursor = hit ? "pointer" : "default";
    return hit;
  }

  render(state, dt) {
    this.t += dt;
    const { w, h } = this.resize();
    const ctx = this.ctx;

    // Smooth Fool walk & parallax blend (walking Fool shifts parallax + pointer subtly shifts it)
    const dx = this.targetFoolNormX - this.foolNormX;
    if (Math.abs(dx) > 0.003) {
      const step = Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.55);
      this.foolNormX += step;
      this.facing = Math.sign(dx);
      this.walkBob += dt * 11;
    } else {
      this.walkBob *= 0.85;
    }

    const combinedPX = Math.max(-1, Math.min(1, (this.foolNormX - 0.5) * 1.15 + this.pointerParallaxX * 0.45));
    this.smoothParallaxX += (combinedPX - this.smoothParallaxX) * Math.min(1, dt * 6);
    this.smoothParallaxY += (this.pointerParallaxY - this.smoothParallaxY) * Math.min(1, dt * 6);

    this.hitObjects = [];
    this.hitLandmarks = [];

    if (state.viewMode === "world") {
      this.renderRadialWorld(ctx, w, h, state);
    } else {
      this.renderCardScene(ctx, w, h, state);
    }

    // Particles, flying relics into Bindle, and floating 2–4 word popups
    this.renderEffects(ctx, dt);
  }

  renderCardScene(ctx, w, h, state) {
    const cardId = state.currentSceneCardId || "fool";
    const columnPersp = cardId === "fool" ? null : getColumnPerspective(cardId);
    const unlockedGates = {};
    for (const c of MAJOR_ARCANA) {
      unlockedGates[c.id] = getCardGateStatus(state, c.id).unlocked;
    }

    const { hitLandmarks } = drawCardScene(ctx, w, h, cardId, {
      t: this.t,
      parallaxX: this.smoothParallaxX,
      columnPersp,
      octaveSight: state.octaveSightCol !== null,
      forgedCards: state.forgedCards,
      unlockedGates,
    });
    this.hitLandmarks = hitLandmarks;

    // Draw clickable physical objects inside this tarot card's illustrated place
    const symbolIds = getCardSceneSymbols(cardId);
    const placements = getSceneObjectPlacements(cardId, symbolIds, w, h, this.smoothParallaxX);
    this.hitObjects = placements;

    // Blind first-time player onboarding target
    const isOnboardingRose = state.onboardingStep === 0 && cardId === "fool" && !isSymbolSpottedOnCard(state, "fool", "red-rose-white-lily");
    const isOnboardingWorld = state.onboardingStep === 1 && cardId === "fool";

    for (const p of placements) {
      const sym = SYMBOLS_BY_ID[p.symbolId];
      const collected = state.bindle.includes(p.symbolId);
      const spottedHere = isSymbolSpottedOnCard(state, cardId, p.symbolId);
      const highlight = isOnboardingRose && p.symbolId === "red-rose-white-lily";

      drawPhysicalObject(ctx, p.x, p.y, p.symbolId, {
        t: this.t,
        collected,
        spottedHere,
        hovered: this.hoveredObjectId === p.symbolId,
        highlight,
        color: sym ? sym.color : "#f4c852",
        label: p.label,
      });

      if (highlight) {
        this.drawOnboardingCue(ctx, p.x, p.y - 42, "Tap the Rose");
      }
    }

    // Step 2 onboarding cue on the Road Signpost to open the Radial World
    if (isOnboardingWorld) {
      const sign = hitLandmarks.find((l) => l.action === "open-world");
      if (sign) {
        this.drawOnboardingCue(ctx, sign.x, sign.y - 34, "Tap Radial World →");
      }
    }

    // Draw Archetype Boss if Boss Encounter is active
    if (state.activeBoss) {
      this.drawBossManifestation(ctx, w, h, state);
    }

    // Draw The Fool with Bindle walking in the foreground
    const foolX = this.foolNormX * w;
    const foolY = h * 0.685 + Math.abs(Math.sin(this.walkBob)) * -5;
    this.drawFoolCharacter(ctx, foolX, foolY, this.facing, state.bindle.length);
  }

  renderRadialWorld(ctx, w, h, state) {
    // Rich psychedelic cosmic-parchment radial canvas
    const cx = w * 0.5;
    const cy = h * 0.49;
    const maxR = Math.min(w * 0.46, h * 0.38);

    const bg = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#3b2c1a");
    bg.addColorStop(0.28, "#1b3a4b");
    bg.addColorStop(0.65, "#10253b");
    bg.addColorStop(1, "#091322");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle rotating stained-glass starfield
    ctx.save();
    for (let i = 0; i < 42; i++) {
      const a = (i * 2.39996) + this.t * 0.015;
      const dist = (0.2 + ((i * 37) % 80) / 100) * Math.max(w, h) * 0.55;
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      ctx.fillStyle = i % 3 === 0 ? "rgba(255, 226, 130, 0.45)" : "rgba(122, 231, 255, 0.35)";
      ctx.beginPath();
      ctx.arc(sx, sy, 1.2 + (i % 3) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Parallax offset per concentric ring (Outer cosmic ring shifts most -> true 3-level depth!)
    const ringScale = { 1: 0.38, 2: 0.68, 3: 0.96 };
    const ringParallax = { 1: 6, 2: 14, 3: 24 };
    const ringColors = {
      1: "rgba(244, 200, 82, 0.42)",
      2: "rgba(88, 184, 230, 0.38)",
      3: "rgba(240, 122, 82, 0.38)",
    };
    const ringLabels = { 1: "OCTAVE I · VALLEY", 2: "OCTAVE II · RIDGE", 3: "OCTAVE III · SKY" };

    // Determine active highlighted column (Octave Sight or hovered landmark or focused card)
    const hoveredMeta = this.hoveredCardId && CARDS_BY_ID[this.hoveredCardId];
    const activeCol = state.octaveSightCol || (hoveredMeta ? hoveredMeta.col : (CARDS_BY_ID[state.focusedCardId]?.col || 1));

    // Draw the 3 concentric elevation rings
    for (let r = 3; r >= 1; r--) {
      const rx = cx + this.smoothParallaxX * ringParallax[r];
      const ry = cy + this.smoothParallaxY * ringParallax[r] * 0.6;
      const rad = maxR * ringScale[r];
      ctx.save();
      ctx.strokeStyle = ringColors[r];
      ctx.lineWidth = r === state.activeAct ? 2.6 : 1.4;
      ctx.setLineDash(r === 2 ? [6, 5] : []);
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle ring tier label at bottom of ring
      ctx.font = "600 9px Georgia, serif";
      ctx.fillStyle = "rgba(244, 228, 188, 0.55)";
      ctx.textAlign = "center";
      ctx.fillText(ringLabels[r], rx, ry + rad + 12);
      ctx.restore();
    }

    // Draw the 7 radial spokes (Pollack columns) connecting center (0 Fool) -> Inner -> Mid -> Outer
    for (const col of POLLACK_COLUMNS) {
      const angle = -Math.PI / 2 + ((col.col - 1) / 7) * Math.PI * 2;
      const isLit = col.col === activeCol;
      const isDim = state.octaveSightCol !== null && !isLit;

      const x0 = cx;
      const y0 = cy;
      const x3 = cx + this.smoothParallaxX * ringParallax[3] + Math.cos(angle) * maxR * ringScale[3];
      const y3 = cy + this.smoothParallaxY * ringParallax[3] * 0.6 + Math.sin(angle) * maxR * ringScale[3];

      ctx.save();
      ctx.strokeStyle = isLit ? col.hue : "rgba(232, 200, 128, 0.22)";
      ctx.globalAlpha = isDim ? 0.14 : (isLit ? 0.92 : 0.45);
      ctx.lineWidth = isLit ? 3.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x3, y3);
      ctx.stroke();
      ctx.restore();
    }

    // Draw all 21 Major Arcana miniature illustrated landmarks on the 3 concentric rings
    const mobile = w < 640;
    const baseScale = mobile ? 0.64 : 0.84;

    for (const card of MAJOR_ARCANA) {
      const rc = RADIAL_COORDS[card.id];
      const pr = ringParallax[card.row];
      const rad = maxR * ringScale[card.row];
      const lx = cx + this.smoothParallaxX * pr + Math.cos(rc.angle) * rad;
      const ly = cy + this.smoothParallaxY * pr * 0.6 + Math.sin(rc.angle) * rad;
      const gate = getCardGateStatus(state, card.id);
      const isColLit = card.col === activeCol;
      const dimmed = state.octaveSightCol !== null && !isColLit;

      drawMiniLandmark(ctx, lx, ly, baseScale * (this.hoveredCardId === card.id ? 1.16 : 1), card.id, {
        forged: gate.forged,
        unlocked: gate.unlocked,
        focused: state.focusedCardId === card.id || isColLit,
        dimmed,
        t: this.t,
        numeral: card.numeral,
        name: card.name,
        showLabel: !mobile || isColLit || this.hoveredCardId === card.id,
      });

      this.hitLandmarks.push({ cardId: card.id, x: lx, y: ly, r: mobile ? 18 : 23 });
    }

    // Draw 0 The Fool at the exact center of the radial mandala!
    drawMiniLandmark(ctx, cx, cy, baseScale * 1.12, "fool", {
      forged: false,
      unlocked: true,
      focused: this.hoveredCardId === "fool" || state.currentSceneCardId === "fool",
      dimmed: false,
      t: this.t,
      numeral: "0",
      name: "The Fool",
      showLabel: true,
    });
    this.hitLandmarks.push({ cardId: "fool", x: cx, y: cy, r: mobile ? 22 : 27 });

    // Onboarding cue in Radial World if player hasn't entered I Magician yet
    if (state.onboardingStep <= 2) {
      const magHit = this.hitLandmarks.find((l) => l.cardId === "magician");
      if (magHit) {
        this.drawOnboardingCue(ctx, magHit.x + 62, magHit.y - 26, "Tap I Magician");
      }
    }
  }

  drawOnboardingCue(ctx, x, y, text) {
    const bob = Math.sin(this.t * 5) * 4;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.font = "bold 12px Georgia, serif";
    const tw = ctx.measureText(text).width + 20;
    ctx.fillStyle = "#f4c852";
    roundRect(ctx, -tw / 2, -13, tw, 24, 12);
    ctx.fill();
    ctx.strokeStyle = "#182334";
    ctx.lineWidth = 2;
    ctx.stroke();
    // Downward pointer triangle
    ctx.fillStyle = "#f4c852";
    ctx.beginPath();
    ctx.moveTo(-6, 11); ctx.lineTo(6, 11); ctx.lineTo(0, 18); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#182334";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, -1);
    ctx.restore();
  }

  drawFoolCharacter(ctx, x, y, facing, bindleCount) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);

    // Soft ground shadow
    ctx.fillStyle = "rgba(10, 16, 26, 0.42)";
    ctx.beginPath(); ctx.ellipse(0, 22, 16, 5, 0, 0, Math.PI * 2); ctx.fill();

    // Bindle stick & glowing bundle over shoulder
    ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-14, -18); ctx.lineTo(14, -4); ctx.stroke();
    ctx.fillStyle = bindleCount > 0 ? "#f4c852" : "#d9823b";
    ctx.beginPath(); ctx.arc(-14, -12, 7.5 + Math.min(3, bindleCount * 0.25), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff1b8"; ctx.lineWidth = 1.2; ctx.stroke();

    // Tunic (illuminated turquoise & gold)
    ctx.fillStyle = "#2b7a8c";
    ctx.beginPath(); ctx.moveTo(-10, 18); ctx.lineTo(-7, -6); ctx.lineTo(8, -6); ctx.lineTo(11, 18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 1.5; ctx.stroke();

    // Head & feathered cap
    ctx.fillStyle = "#f5dcc0";
    ctx.beginPath(); ctx.arc(1, -14, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#e04852"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -21); ctx.quadraticCurveTo(-8, -32, -14, -27); ctx.stroke();

    ctx.restore();
  }

  drawBossManifestation(ctx, w, h, state) {
    const card = CARDS_BY_ID[state.activeBoss.cardId];
    if (!card) return;
    const cx = w * 0.5;
    const cy = h * 0.44;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 4);

    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 115 + pulse * 18);
    g.addColorStop(0, "rgba(255, 226, 130, 0.72)");
    g.addColorStop(0.5, card.hue + "66");
    g.addColorStop(1, "rgba(20, 26, 40, 0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, 115 + pulse * 18, 0, Math.PI * 2); ctx.fill();

    // Rotating sacred geometry boss ring
    ctx.translate(cx, cy);
    ctx.rotate(this.t * 0.5);
    ctx.strokeStyle = "#ffe07a"; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(0, 0, 68, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(-this.t * 0.5);

    ctx.fillStyle = "#142033";
    ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 2.5; ctx.stroke();

    ctx.fillStyle = "#fff1c2";
    ctx.font = "bold 28px Georgia, serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(card.numeral, 0, -2);
    ctx.restore();
  }

  renderEffects(ctx, dt) {
    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= p.decay * dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Flying relics arcing into The Fool's Bindle!
    for (let i = this.flyingRelics.length - 1; i >= 0; i--) {
      const f = this.flyingRelics[i];
      f.t += dt / f.duration;
      if (f.t >= 1) {
        this.spawnBurst(f.endX, f.endY, f.color, 18);
        this.flyingRelics.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - f.t, 3);
      const x = f.startX + (f.endX - f.startX) * ease;
      const arcY = Math.sin(f.t * Math.PI) * -95;
      const y = f.startY + (f.endY - f.startY) * ease + arcY;

      // Golden trail spark
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
        r: 3.5, color: f.color, life: 0.6, decay: 1.8,
      });

      drawPhysicalObject(ctx, x, y, f.symbolId, {
        t: this.t, collected: false, scale: 1 - f.t * 0.35, color: f.color,
      });
    }

    // Floating compact 2-4 word labels
    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const l = this.floatingLabels[i];
      l.life -= dt * 0.72;
      l.y -= dt * 36;
      if (l.life <= 0) { this.floatingLabels.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.min(1, l.life * 1.4);
      ctx.font = "bold 13px Georgia, serif";
      const tw = ctx.measureText(l.text).width + 18;
      ctx.fillStyle = "rgba(15, 25, 40, 0.88)";
      roundRect(ctx, l.x - tw / 2, l.y - 12, tw, 24, 12);
      ctx.fill();
      ctx.strokeStyle = l.color; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = l.color;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(l.text, l.x, l.y);
      ctx.restore();
    }
  }
}
