import { POLLACK_COLUMNS, MAJOR_ARCANA, SYMBOLS_BY_ID, CARDS_BY_ID } from "./shared/data.mjs";
import { SPIRAL_COORDS, spiralPointAt, spiralRadius, spiralRoadPath, getActiveQuestTrail, getMapNodeId, cardIndexForId, getCardSceneSymbols, isSymbolSpottedOnCard, getCardGateStatus, getColumnPerspective, dogBesideOffset } from "./shared/engine.mjs";
import { BESPOKE_TYPES, MINIGAME_NAMES } from "./shared/minigames.mjs";
import { targetVisibility, flareBoost } from "./shared/minigames.mjs";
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
    this.mapWalk = null;
    this.mapStep = 0;
    this.mapFacing = { x: 0, y: -1 };
    this.miniGame = null;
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
      this.renderSpiralWorld(ctx, w, h, state, dt);
    } else {
      this.renderCardScene(ctx, w, h, state);
    }

    if (this.miniGame && state.viewMode !== "world") this.drawMiniGame(ctx, w, h, this.miniGame);
    if (this.sanctuaryShimmer > 0) {
      this.sanctuaryShimmer = Math.max(0, this.sanctuaryShimmer - dt);
      this.drawSanctuaryShimmer(ctx, w, h);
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
    // Little white dog trots beside The Fool (to his side, never underfoot)
    drawLittleDog(ctx, foolX - this.facing * (w < 640 ? 34 : 44), foolY + 12, w < 640 ? 0.9 : 1.15, this.t, this.facing);
  }

  // ----- Spiral map geometry helpers -----
  mapLayout(w, h) {
    const mobile = w < 640;
    const topSafe = mobile ? 54 : 60;
    const bottomSafe = mobile ? 156 : 124;
    const availH = Math.max(200, h - topSafe - bottomSafe);
    const availW = Math.max(200, w - (mobile ? 18 : 60));
    const maxR = Math.min(availW, availH) * 0.5 * 0.9;
    return { cx: w * 0.5, cy: topSafe + availH * 0.5, maxR, mobile };
  }

  mapPoint(layout, t) {
    const p = spiralPointAt(t);
    return { x: layout.cx + p.x * layout.maxR, y: layout.cy + p.y * layout.maxR };
  }

  // Walk the handmade Fool along the spiral road from one card index to another.
  startMapWalk(fromIndex, toIndex, onArrive) {
    const pts = spiralRoadPath(fromIndex, toIndex, 14);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const duration = Math.max(0.55, Math.min(3.0, 0.45 + len * 1.35));
    this.mapWalk = { pts, len, duration, elapsed: 0, onArrive, fromIndex, toIndex };
  }

  isMapWalking() {
    return Boolean(this.mapWalk);
  }

  mapWalkerState(dt) {
    const walk = this.mapWalk;
    if (!walk) return null;
    walk.elapsed += dt;
    const u = Math.min(1, walk.elapsed / walk.duration);
    const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const target = walk.len * eased;
    let acc = 0;
    let pos = walk.pts[walk.pts.length - 1];
    let dir = { x: 0, y: 1 };
    for (let i = 1; i < walk.pts.length; i++) {
      const a = walk.pts[i - 1];
      const b = walk.pts[i];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (acc + seg >= target || i === walk.pts.length - 1) {
        const f = seg > 0 ? Math.min(1, (target - acc) / seg) : 0;
        pos = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        if (seg > 0) dir = { x: (b.x - a.x) / seg, y: (b.y - a.y) / seg };
        break;
      }
      acc += seg;
    }
    if (u >= 1) {
      const cb = walk.onArrive;
      this.mapWalk = null;
      if (cb) setTimeout(cb, 120);
    }
    return { pos, dir, u };
  }

  renderSpiralWorld(ctx, w, h, state, dt) {
    const layout = this.mapLayout(w, h);
    const { cx, cy, maxR, mobile } = layout;
    this.mapLayoutCache = layout;

    // Terrain: sunny valley grass at the center -> twilight ridge -> cosmic starfield outward
    const bg = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, Math.max(w, h) * 0.75);
    bg.addColorStop(0, "#6f9a45");
    bg.addColorStop(0.22, "#4f7f3c");
    bg.addColorStop(0.42, "#2f5a45");
    bg.addColorStop(0.62, "#24324f");
    bg.addColorStop(0.82, "#141d3a");
    bg.addColorStop(1, "#080d1f");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Grass tufts near the valley
    ctx.save();
    for (let i = 0; i < 70; i++) {
      const a = i * 2.39996;
      const d = (0.08 + ((i * 53) % 100) / 100 * 0.5) * maxR;
      const gx = cx + Math.cos(a) * d * 1.05;
      const gy = cy + Math.sin(a) * d;
      ctx.strokeStyle = i % 2 ? "rgba(190, 230, 120, 0.35)" : "rgba(40, 90, 40, 0.4)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + 2, gy - 5);
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx - 3, gy - 4);
      ctx.stroke();
    }
    ctx.restore();

    // Twilight ridge stones in the middle band
    ctx.save();
    for (let i = 0; i < 26; i++) {
      const a = i * 1.7 + 0.4;
      const d = maxR * (0.56 + ((i * 29) % 17) / 100);
      const sx = cx + Math.cos(a) * d;
      const sy = cy + Math.sin(a) * d;
      ctx.fillStyle = "rgba(120, 110, 140, 0.38)";
      ctx.beginPath();
      ctx.ellipse(sx, sy, 5 + (i % 3) * 2, 3 + (i % 2) * 2, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Cosmic starfield on the outer reaches
    ctx.save();
    for (let i = 0; i < 90; i++) {
      const a = i * 2.39996 + this.t * 0.01;
      const d = maxR * (0.78 + ((i * 37) % 60) / 100 * 0.9);
      const sx = cx + Math.cos(a) * d * (w / Math.min(w, h)) * 0.8;
      const sy = cy + Math.sin(a) * d * (h / Math.min(w, h)) * 0.8;
      const tw = 0.45 + 0.4 * Math.sin(this.t * 2 + i);
      ctx.fillStyle = i % 3 === 0 ? `rgba(255, 226, 130, ${tw})` : `rgba(160, 220, 255, ${tw * 0.8})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 0.9 + (i % 3) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Active column (Octave Sight, hover, or focused card)
    const hoveredMeta = this.hoveredCardId && CARDS_BY_ID[this.hoveredCardId];
    const activeCol = state.octaveSightCol || (hoveredMeta ? hoveredMeta.col : (CARDS_BY_ID[state.focusedCardId]?.col || 1));

    // 7 radial spoke sightlines, straight through each column's three landmarks
    const outerR = spiralRadius(21) + 0.06;
    for (const col of POLLACK_COLUMNS) {
      const angle = -Math.PI / 2 + ((col.col - 1) / 7) * (Math.PI * 2 / 7);
      const lit = col.col === activeCol;
      const dim = state.octaveSightCol !== null && !lit;
      ctx.save();
      ctx.strokeStyle = lit ? col.hue : "rgba(255, 236, 180, 0.28)";
      ctx.globalAlpha = dim ? 0.12 : (lit ? 0.95 : 0.5);
      ctx.lineWidth = lit ? 3.4 : 1.3;
      if (lit) { ctx.shadowColor = col.hue; ctx.shadowBlur = 14; }
      ctx.setLineDash(lit ? [] : [5, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * maxR * outerR, cy + Math.sin(angle) * maxR * outerR);
      ctx.stroke();
      ctx.restore();
    }

    // Continuous winding spiral road (cobblestone / golden path)
    const road = [];
    for (let i = 0; i <= 21 * 14; i++) road.push(this.mapPoint(layout, (i / 14)));
    const strokeRoad = (width, style) => {
      ctx.beginPath();
      road.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    };
    ctx.save();
    strokeRoad(mobile ? 20 : 26, "rgba(70, 44, 20, 0.55)");
    strokeRoad(mobile ? 15 : 20, "#c9a15a");
    strokeRoad(mobile ? 10 : 14, "#e8c77e");
    // cobble seams
    ctx.setLineDash([2, 9]);
    strokeRoad(mobile ? 9 : 12, "rgba(120, 78, 30, 0.45)");
    ctx.setLineDash([]);
    ctx.restore();

    // Dotted step markers between nodes
    ctx.save();
    for (let n = 0; n < 21; n++) {
      for (let k = 1; k <= 3; k++) {
        const p = this.mapPoint(layout, n + k / 4);
        ctx.fillStyle = "rgba(255, 246, 214, 0.85)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, mobile ? 1.6 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Quest trail: glowing golden path from where the Fool stands to the next quest stop(s)
    const quest = getActiveQuestTrail(state);
    const standingId = getMapNodeId(state);
    const standingIndex = cardIndexForId(standingId);
    if (quest.symbol && quest.remaining.length) {
      const chain = [standingIndex, ...quest.remaining.map((s) => s.cardIndex)];
      ctx.save();
      ctx.lineCap = "round";
      for (let c = 1; c < chain.length; c++) {
        const seg = spiralRoadPath(chain[c - 1], chain[c], 10);
        ctx.beginPath();
        seg.forEach((p, i) => {
          const x = cx + p.x * maxR;
          const y = cy + p.y * maxR;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.strokeStyle = c === 1 ? "rgba(255, 214, 90, 0.95)" : "rgba(255, 214, 90, 0.45)";
        ctx.lineWidth = c === 1 ? (mobile ? 4 : 5) : 3;
        ctx.setLineDash(c === 1 ? [10, 8] : [4, 9]);
        ctx.lineDashOffset = -this.t * 28;
        ctx.shadowColor = "#ffd65a";
        ctx.shadowBlur = c === 1 ? 12 : 4;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Landmarks
    const baseScale = mobile ? 0.56 : 0.8;
    const questNext = new Set(quest.remaining.map((s) => s.cardId));
    const drawNode = (cardId, numeral, name, col) => {
      const sc = SPIRAL_COORDS[cardId];
      const lx = cx + sc.x * maxR;
      const ly = cy + sc.y * maxR;
      const isFool = cardId === "fool";
      const gate = isFool ? { forged: false, unlocked: true } : getCardGateStatus(state, cardId);
      const isColLit = !isFool && col === activeCol;
      const dimmed = state.octaveSightCol !== null && !isFool && !isColLit;
      const isNext = quest.nextCardId === cardId;
      const isQuest = questNext.has(cardId);

      if (isQuest) {
        const pulse = 0.5 + 0.5 * Math.sin(this.t * 4.2);
        ctx.save();
        ctx.strokeStyle = isNext ? "#ffe27a" : "rgba(255, 226, 122, 0.6)";
        ctx.lineWidth = isNext ? 3.2 : 2;
        ctx.shadowColor = "#ffd65a";
        ctx.shadowBlur = isNext ? 18 : 8;
        ctx.beginPath();
        ctx.arc(lx, ly, (mobile ? 20 : 27) + pulse * (isNext ? 7 : 3), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (standingId === cardId) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(lx, ly, mobile ? 24 : 31, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      drawMiniLandmark(ctx, lx, ly, baseScale * (isFool ? 1.05 : 1) * (this.hoveredCardId === cardId ? 1.14 : 1), cardId, {
        forged: gate.forged,
        unlocked: gate.unlocked,
        focused: state.focusedCardId === cardId || isColLit || isNext,
        dimmed,
        t: this.t,
        numeral,
        name,
        showLabel: !mobile || isColLit || isNext || this.hoveredCardId === cardId || isFool,
      });
      this.hitLandmarks.push({ cardId, x: lx, y: ly, r: mobile ? 17 : 22 });
    };

    for (const card of MAJOR_ARCANA) drawNode(card.id, card.numeral, card.name, card.col);
    drawNode("fool", "0", "The Fool", 0);
    // Distinct center tutorial dot: radiant sunburst ring + "Tutorial" tag, always replayable
    {
      const fx = cx, fy = cy;
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
      ctx.save();
      const halo = ctx.createRadialGradient(fx, fy, 4, fx, fy, mobile ? 40 : 56);
      halo.addColorStop(0, "rgba(255, 244, 190, 0.55)");
      halo.addColorStop(1, "rgba(255, 220, 110, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(fx, fy, mobile ? 40 : 56, 0, Math.PI * 2); ctx.fill();
      ctx.translate(fx, fy);
      ctx.rotate(this.t * 0.25);
      ctx.strokeStyle = "rgba(255, 236, 160, 0.9)";
      ctx.lineWidth = 2;
      const rays = 12;
      const r0 = mobile ? 25 : 33;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * (r0 + 6 + pulse * 4), Math.sin(a) * (r0 + 6 + pulse * 4));
        ctx.stroke();
      }
      ctx.rotate(-this.t * 0.25);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "#fff2b2";
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(0, 0, r0 - 2, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      const tag = state.tutorialDone ? "↻ Tutorial" : "✦ Tutorial";
      ctx.save();
      ctx.font = "bold " + (mobile ? 10 : 12) + "px Georgia, serif";
      const tw = ctx.measureText(tag).width + 16;
      const ty = fy - (mobile ? 40 : 52);
      ctx.fillStyle = "rgba(120, 70, 10, 0.9)";
      roundRect(ctx, fx - tw / 2, ty - 10, tw, 20, 10);
      ctx.fill();
      ctx.strokeStyle = "#ffe896"; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = "#fff6d6"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(tag, fx, ty);
      ctx.restore();
    }

    // Handmade overhead Fool sprite + little white dog
    const walker = this.mapWalkerState(dt);
    let spritePos;
    let dir = this.mapFacing || { x: 0, y: 1 };
    let walking = false;
    if (walker) {
      spritePos = { x: cx + walker.pos.x * maxR, y: cy + walker.pos.y * maxR };
      dir = walker.dir;
      this.mapFacing = dir;
      walking = true;
      this.mapStep += dt * 12;
    } else {
      const sc = SPIRAL_COORDS[standingId] || SPIRAL_COORDS.fool;
      spritePos = { x: cx + sc.x * maxR, y: cy + sc.y * maxR };
    }
    this.drawOverheadFool(ctx, spritePos.x + (mobile ? 10 : 14), spritePos.y + (mobile ? 16 : 22), dir, walking, mobile ? 1.25 : 1.6, state.bindle.length);

    // Quest chip: which relic the glowing trail leads to (drawn in-world, no modal)
    if (quest.symbol) {
      const label = `❖ ${quest.symbol.name}  ${quest.spottedCount}/${quest.totalStops}`;
      ctx.save();
      ctx.font = `bold ${mobile ? 11 : 13}px Georgia, serif`;
      const tw = ctx.measureText(label).width + 22;
      const qx = cx;
      const qy = mobile ? 50 : 56;
      // place chip just under the top bar, centered
      ctx.fillStyle = "rgba(18, 26, 40, 0.82)";
      roundRect(ctx, qx - tw / 2, qy - 12, tw, 24, 12);
      ctx.fill();
      ctx.strokeStyle = quest.symbol.color || "#f4c852";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = "#ffe9a8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, qx, qy);
      ctx.restore();
    }

    if (state.onboardingStep <= 2 && !walker) {
      const magHit = this.hitLandmarks.find((l) => l.cardId === "magician");
      if (magHit) this.drawOnboardingCue(ctx, magHit.x + (mobile ? 46 : 64), magHit.y - 8, "Tap I");
    }
  }

  // Overhead handmade Fool: bright tunic, feathered cap, bindle stick, little white dog walking beside him.
  drawOverheadFool(ctx, x, y, dir, walking, scale, bindleCount) {
    const step = walking ? this.mapStep : this.t * 2;
    const bob = walking ? Math.abs(Math.sin(step)) * 2.2 : Math.sin(this.t * 2.2) * 0.8;
    const ang = Math.atan2(dir.y, dir.x) + Math.PI / 2; // sprite faces "up" in local space
    const back = { x: -dir.x, y: -dir.y };

    // Little white dog walks BESIDE the Fool (never behind, never under his feet)
    const hop = walking ? Math.abs(Math.sin(step * 0.9 + 1)) * 3 : Math.abs(Math.sin(this.t * 3)) * 1.2;
    const side = dogBesideOffset(dir, 24 * scale);
    const dx = x + side.x;
    const dy = y + side.y - hop;
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(ang);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(10, 16, 26, 0.3)";
    ctx.beginPath(); ctx.ellipse(0, 6 + hop, 7, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fbf7ee";
    ctx.strokeStyle = "#3a3028";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 1, 5, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -8, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e8dcc8";
    ctx.beginPath(); ctx.ellipse(-4, -8, 1.8, 3.4, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4, -8, 1.8, 3.4, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fbf7ee"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.quadraticCurveTo(5, 12, 3 + Math.sin(step * 2) * 3, 15); ctx.stroke();
    ctx.fillStyle = "#2a211c";
    ctx.fillRect(-2, -12.5, 1.4, 1.4);
    ctx.fillRect(1, -12.5, 1.4, 1.4);
    ctx.restore();

    // Fool
    ctx.save();
    ctx.translate(x, y - bob);
    ctx.rotate(ang);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(10, 16, 26, 0.38)";
    ctx.beginPath(); ctx.ellipse(0, 9 + bob, 11, 5, 0, 0, Math.PI * 2); ctx.fill();

    // feet stepping
    const swing = walking ? Math.sin(step) * 3 : 0;
    ctx.fillStyle = "#6b3f22";
    ctx.beginPath(); ctx.ellipse(-4, 10 + swing, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4, 10 - swing, 3, 4, 0, 0, Math.PI * 2); ctx.fill();

    // bindle stick across the shoulder with bundle
    ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-13, 8); ctx.lineTo(12, -9); ctx.stroke();
    ctx.fillStyle = bindleCount > 0 ? "#f4c852" : "#d9823b";
    ctx.beginPath(); ctx.arc(12, -10, 5.5 + Math.min(2.5, bindleCount * 0.2), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff1b8"; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.strokeStyle = "#8a3b2a"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(9, -13); ctx.lineTo(15, -7); ctx.stroke();

    // bright tunic seen from above (shoulders)
    ctx.fillStyle = "#f2b632";
    ctx.beginPath(); ctx.ellipse(0, 1, 9.5, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#7a4a12"; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.fillStyle = "#2b8fa3";
    ctx.beginPath(); ctx.ellipse(0, 2.5, 6, 5, 0, 0, Math.PI * 2); ctx.fill();
    // arms
    ctx.fillStyle = "#f2b632";
    ctx.beginPath(); ctx.ellipse(-10, 1 - swing * 0.5, 2.6, 4, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10, 1 + swing * 0.5, 2.6, 4, -0.2, 0, Math.PI * 2); ctx.fill();

    // head + feathered cap from above
    ctx.fillStyle = "#d8453f";
    ctx.beginPath(); ctx.arc(0, -6, 6.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#6e1d1a"; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.fillStyle = "#f5dcc0";
    ctx.beginPath(); ctx.arc(0, -10.5, 2.6, 0, Math.PI); ctx.fill();
    // feather
    ctx.strokeStyle = "#fff4cc"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(2, -8); ctx.quadraticCurveTo(9, -16, 14, -20); ctx.stroke();
    ctx.strokeStyle = "#7fd3e6"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(4, -10); ctx.quadraticCurveTo(9, -15, 13, -19); ctx.stroke();
    ctx.restore();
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

  // ----- Card-energy mini-game overlay (lives inside the illustrated scene) -----
  drawMiniGame(ctx, w, h, g) {
    if (!g) return;
    const mobile = w < 640;
    const pw = Math.min(w * 0.92, 520);
    const ph = Math.min(h * 0.56, 420);
    const px = (w - pw) / 2;
    const py = Math.max(64, h * 0.16);
    this.miniGameRect = { x: px, y: py, w: pw, h: ph };

    ctx.save();
    ctx.fillStyle = "rgba(6, 10, 20, 0.55)";
    ctx.fillRect(0, 0, w, h);

    const hue = (CARDS_BY_ID[g.cardId] && CARDS_BY_ID[g.cardId].hue) || "#f4c852";
    const panel = ctx.createLinearGradient(px, py, px, py + ph);
    panel.addColorStop(0, "#1d2c44");
    panel.addColorStop(1, "#101a2c");
    ctx.fillStyle = panel;
    roundRect(ctx, px, py, pw, ph, 22);
    ctx.fill();
    ctx.strokeStyle = g.flash > 0 ? g.flashColor : "#d9a53b";
    ctx.lineWidth = 3;
    ctx.stroke();

    // header: card numeral + symbol glyph, tiny twist badge
    const meta = g.cardId === "fool" ? { numeral: "0", name: "The Fool" } : CARDS_BY_ID[g.cardId];
    ctx.fillStyle = "#ffe9a8";
    ctx.font = `bold ${mobile ? 14 : 17}px Georgia, serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${meta?.numeral || ""} ${meta?.name || ""}`, px + 16, py + 22);
    if (MINIGAME_NAMES[g.type] && !mobile) {
      const nw = ctx.measureText(`${meta?.numeral || ""} ${meta?.name || ""}`).width;
      ctx.font = "italic 12px Georgia, serif";
      ctx.fillStyle = "rgba(255, 236, 190, 0.7)";
      ctx.fillText(`· ${MINIGAME_NAMES[g.type]}`, px + 24 + nw, py + 22);
    }
    const receptive = g.polarity === "receptive";
    ctx.textAlign = "left";
    ctx.font = `${mobile ? 11 : 12}px Georgia, serif`;
    ctx.fillStyle = receptive ? "#b9d4ff" : "#ffd27a";
    ctx.fillText(receptive ? "☽ Receptive" : "☉ Active", px + 16, py + ph - 16);
    if (g.verb) {
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255, 236, 190, 0.85)";
      ctx.fillText(g.verb, px + pw / 2, py + ph - 16);
    }
    const tw = g.twist || {};
    ctx.textAlign = "right";
    ctx.fillStyle = tw.kind === "trial" ? "#ffb0a0" : "#9ff0dc";
    ctx.font = `bold ${mobile ? 11 : 13}px Georgia, serif`;
    ctx.fillText(`${tw.glyph || "❖"} ${tw.label || ""}`, px + pw - 14, py + 22);

    // progress meter
    const mx = px + 16;
    const my = py + 40;
    const mw = pw - 32;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    roundRect(ctx, mx, my, mw, 8, 4);
    ctx.fill();
    ctx.fillStyle = "#f4c852";
    roundRect(ctx, mx, my, Math.max(8, mw * g.progress), 8, 4);
    ctx.fill();

    const ax = px + pw / 2;
    const ay = py + ph * 0.56;
    const R = Math.min(pw, ph) * 0.30;
    const vis = targetVisibility(g);
    const flare = flareBoost(g);

    if (BESPOKE_TYPES.has(g.type)) {
      this.drawBespokeMiniGame(ctx, px, py, pw, ph, g);
    } else if (g.type === "pulse") {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.strokeStyle = "rgba(255, 230, 160, 0.35)";
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
      // sweet spot arc
      ctx.globalAlpha = vis;
      ctx.strokeStyle = "#7ff0d0";
      ctx.lineWidth = 14;
      ctx.shadowColor = "#7ff0d0"; ctx.shadowBlur = 12 * flare;
      ctx.beginPath(); ctx.arc(0, 0, R, g.target - g.window * flare, g.target + g.window * flare); ctx.stroke();
      ctx.shadowBlur = 0;
      if (g.mods.bonusRing && g.bonusAngle != null) {
        ctx.strokeStyle = "#ffe27a";
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(0, 0, R + 16, g.bonusAngle - g.window, g.bonusAngle + g.window); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // hand
      ctx.rotate(g.angle);
      ctx.strokeStyle = "#fff4cc";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R + 6, 0); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(ax, ay, 9, 0, Math.PI * 2); ctx.fill();
      // tap cue
      const cue = 0.5 + 0.5 * Math.sin(g.t * 5);
      ctx.strokeStyle = `rgba(255, 240, 190, ${0.35 + cue * 0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ax, ay + R + 34, 12 + cue * 4, 0, Math.PI * 2); ctx.stroke();
    } else if (g.type === "align") {
      const toA = (v) => -Math.PI / 2 + v * 1.15;
      ctx.save();
      ctx.translate(ax, ay + R * 0.5);
      // channel
      ctx.globalAlpha = vis;
      ctx.strokeStyle = "#7ff0d0";
      ctx.lineWidth = 16 * Math.min(1.4, g.mods.sweet) * flare;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(toA(g.channel)) * R * 1.5, Math.sin(toA(g.channel)) * R * 1.5);
      ctx.stroke();
      if (g.mods.twin) {
        ctx.strokeStyle = "rgba(127, 240, 208, 0.55)";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(toA(-g.channel)) * R * 1.5, Math.sin(toA(-g.channel)) * R * 1.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // beam
      const aligned = Math.abs(g.channel - g.beam) <= g.tol * flare;
      ctx.strokeStyle = aligned ? "#fff4b0" : "#f0a35a";
      ctx.lineWidth = 5;
      ctx.shadowColor = aligned ? "#ffe896" : "transparent";
      ctx.shadowBlur = aligned ? 16 : 0;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(toA(g.beam)) * R * 1.6, Math.sin(toA(g.beam)) * R * 1.6);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f4c852";
      ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (g.type === "balance") {
      const bw = pw * 0.7;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(g.tilt * 0.35 + g.x * 0.12);
      ctx.strokeStyle = "#e8c77e";
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-bw / 2, 0); ctx.lineTo(bw / 2, 0); ctx.stroke();
      // pans
      ctx.fillStyle = "#d9a53b";
      ctx.beginPath(); ctx.arc(-bw / 2, 14, 16, 0, Math.PI); ctx.fill();
      ctx.beginPath(); ctx.arc(bw / 2, 14, 16, 0, Math.PI); ctx.fill();
      // marker
      ctx.globalAlpha = vis;
      const band = g.band * flare;
      ctx.fillStyle = "rgba(127, 240, 208, 0.45)";
      ctx.fillRect(-band * bw / 2, -12, band * bw, 24);
      ctx.globalAlpha = 1;
      ctx.fillStyle = Math.abs(g.x) <= band ? "#fff4b0" : "#ff9a7a";
      ctx.beginPath(); ctx.arc(g.x * bw / 2, -16, 11, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // fulcrum
      ctx.fillStyle = "#8a6230";
      ctx.beginPath(); ctx.moveTo(ax - 18, ay + 46); ctx.lineTo(ax + 18, ay + 46); ctx.lineTo(ax, ay + 4); ctx.closePath(); ctx.fill();
    } else if (g.type === "hold") {
      const breath = g.breath;
      const buck = g.bucking;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.strokeStyle = buck ? "#ff8a7a" : "#7ff0d0";
      ctx.lineWidth = 8;
      ctx.globalAlpha = vis;
      ctx.beginPath(); ctx.arc(0, 0, R * (0.55 + breath * 0.55), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      // creature
      ctx.fillStyle = buck ? "#c9553f" : "#d9a53b";
      ctx.beginPath(); ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#1a140c";
      ctx.beginPath(); ctx.arc(-R * 0.14, -R * 0.06, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(R * 0.14, -R * 0.06, 3.5, 0, Math.PI * 2); ctx.fill();
      if (g.holding) {
        ctx.strokeStyle = "rgba(255, 244, 200, 0.9)";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
      // hold cue ring at bottom
      ctx.strokeStyle = g.pointer.down ? "#ffe896" : "rgba(255, 240, 190, 0.6)";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(ax, py + ph - 36, 16, 0, Math.PI * 2); ctx.stroke();
    } else if (g.type === "dodge") {
      const ix = px + 14;
      const iy = py + 56;
      const iw = pw - 28;
      const ih = ph - 70;
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, ix, iy, iw, ih, 14);
      ctx.clip();
      ctx.fillStyle = "rgba(8, 14, 28, 0.65)";
      ctx.fillRect(ix, iy, iw, ih);
      for (const hz of g.hazards) {
        const hx = ix + hz.x * iw;
        const hy = iy + hz.y * ih;
        if (g.polarity === "receptive") {
          ctx.globalAlpha = Math.max(0.45, vis);
          ctx.fillStyle = g.cardId === "star" ? "#fff1b0" : "#d7c4ff";
          ctx.beginPath(); ctx.arc(hx, hy, 6, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.7)";
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(hx - 9, hy); ctx.lineTo(hx + 9, hy); ctx.moveTo(hx, hy - 9); ctx.lineTo(hx, hy + 9); ctx.stroke();
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = hz.shard ? "#ffd27a" : "#b9c3d6";
          ctx.globalAlpha = hz.shard ? vis : 1;
          ctx.beginPath();
          ctx.moveTo(hx, hy - 9); ctx.lineTo(hx + 8, hy + 6); ctx.lineTo(hx - 8, hy + 6); ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      const fx = ix + g.px * iw;
      const fy = iy + g.py * ih;
      ctx.globalAlpha = g.invuln > 0 ? 0.5 : 1;
      ctx.fillStyle = "#f2b632";
      ctx.beginPath(); ctx.arc(fx, fy, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#d8453f";
      ctx.beginPath(); ctx.arc(fx, fy - 6, 6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // symbol being collected, floating above
    const sym = SYMBOLS_BY_ID[g.symbolId];
    if (sym) {
      drawPhysicalObject(ctx, px + pw - 34, py + ph - 34, g.symbolId, { t: this.t, collected: false, scale: 0.7, color: sym.color });
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Bespoke Major Arcana mini-game art (drawn inside the mini-game panel)
// ---------------------------------------------------------------------------
function star4(ctx, x, y, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * 0.42 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawLittleDog(ctx, x, y, scale, t, flip = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * flip, scale);
  const hop = Math.abs(Math.sin(t * 6)) * 2;
  ctx.translate(0, -hop);
  ctx.fillStyle = "rgba(10,16,26,0.28)";
  ctx.beginPath(); ctx.ellipse(0, 7 + hop, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fbf7ee";
  ctx.strokeStyle = "#3a3028";
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(0, 0, 11, 6.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(10, -6, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#e8dcc8";
  ctx.beginPath(); ctx.ellipse(8, -9, 2, 4.5, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#2a211c";
  ctx.beginPath(); ctx.arc(12, -7, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(15, -5, 1.3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#fbf7ee"; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(-10, -2); ctx.quadraticCurveTo(-16, -8, -13 + Math.sin(t * 9) * 2, -12); ctx.stroke();
  ctx.strokeStyle = "#d8453f"; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(6, -2); ctx.lineTo(13, -1); ctx.stroke();
  ctx.restore();
}

WorldRenderer.prototype.drawBespokeMiniGame = function (ctx, px, py, pw, ph, g) {
  const X = (nx) => px + nx * pw;
  const Y = (ny) => py + ny * ph;
  const S = Math.min(pw, ph);
  const p = g.pointer;
  const t = g.t;
  ctx.save();
  ctx.beginPath();
  roundRect(ctx, px + 6, py + 52, pw - 12, ph - 78, 14);
  ctx.clip();

  if (g.type === "tutorial") {
    // cliffside sky
    const sky = ctx.createLinearGradient(0, py, 0, py + ph);
    sky.addColorStop(0, "#2f6fa8"); sky.addColorStop(0.55, "#f0c65a"); sky.addColorStop(1, "#f8e3a0");
    ctx.fillStyle = sky; ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = "#ffe680";
    ctx.beginPath(); ctx.arc(X(0.82), Y(0.24), S * 0.07, 0, Math.PI * 2); ctx.fill();
    // cliff
    const edge = 0.7;
    ctx.fillStyle = "#5f8f45";
    ctx.beginPath();
    ctx.moveTo(px, Y(0.66)); ctx.lineTo(X(edge), Y(0.64)); ctx.lineTo(X(edge + 0.02), Y(0.95)); ctx.lineTo(px, Y(0.95));
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#7a5230";
    ctx.fillRect(X(edge - 0.01), Y(0.66), pw * 0.03, ph * 0.3);
    // drop
    ctx.fillStyle = "rgba(40, 70, 110, 0.35)";
    ctx.fillRect(X(edge + 0.02), Y(0.7), pw, ph);

    let fx = g.fx;
    let fy = 0.62;
    if (g.phase === "air" || g.phase === "rose" || g.phase === "power") {
      const k = g.phase === "air" ? Math.min(1, g.leapT / 0.7) : 1;
      fx = 0.66 + k * 0.12;
      fy = 0.62 - Math.sin(k * Math.PI) * 0.22 - (g.phase === "air" ? 0 : 0.0);
      if (g.phase !== "air") fy = 0.5;
    }
    // dog walks BESIDE the Fool on the cliff (same ground line, offset to his side)
    const dogX = g.phase === "walk" || g.phase === "leap" ? fx - 0.0 : fx;
    drawLittleDog(ctx, X(fx) - S * 0.11, Y(fy + 0.035), S / 260, t, 1);
    this.drawFoolCharacter(ctx, X(fx), Y(fy) - S * 0.02, 1, 0);

    if (g.phase === "leap") {
      const cue = 0.5 + 0.5 * Math.sin(t * 6);
      ctx.strokeStyle = `rgba(255,255,240,${0.5 + cue * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(0.66), Y(0.4), 16 + cue * 6, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#fff8e0"; ctx.font = "bold 13px Georgia, serif"; ctx.textAlign = "center";
      ctx.fillText("Leap!", X(0.66), Y(0.33));
    }
    if (g.phase === "rose" || g.phase === "power") {
      if (!g.roseTaken) {
        const cue = 0.5 + 0.5 * Math.sin(t * 5);
        ctx.strokeStyle = `rgba(255, 220, 120, ${0.5 + cue * 0.5})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(X(g.rose.x), Y(g.rose.y), 22 + cue * 5, 0, Math.PI * 2); ctx.stroke();
        drawPhysicalObject(ctx, X(g.rose.x), Y(g.rose.y), "red-rose-white-lily", { t, collected: false, scale: 0.8, color: "#e04852" });
      }
    }
    if (g.phase === "power") {
      const k = Math.min(1, g.powerT / 1.1);
      const grd = ctx.createRadialGradient(X(fx), Y(fy), 4, X(fx), Y(fy), S * 0.4 * k + 10);
      grd.addColorStop(0, "rgba(255, 240, 170, 0.85)");
      grd.addColorStop(1, "rgba(255, 200, 80, 0)");
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(X(fx), Y(fy), S * 0.4 * k + 10, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 10; i++) {
        const a = t * 1.5 + i * 0.628;
        star4(ctx, X(fx) + Math.cos(a) * S * 0.2 * k, Y(fy) + Math.sin(a) * S * 0.16 * k, 5, "#fff4b0");
      }
      ctx.fillStyle = "#fff6d0"; ctx.font = "bold 15px Georgia, serif"; ctx.textAlign = "center";
      ctx.fillText("✿ Rose & Lily · calm power", X(0.5), Y(0.24));
    }
  } else if (g.type === "silence") {
    const veil = g.veil || 0;
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#0b1230"); bg.addColorStop(1, "#1a2148");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // moon
    const moonA = 0.25 + veil * 0.75;
    ctx.fillStyle = `rgba(226, 234, 255, ${moonA})`;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.36), S * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(180, 200, 255, ${0.12 * veil})`;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.36), S * 0.16, 0, Math.PI * 2); ctx.fill();
    // pillars
    ctx.fillStyle = "#d8dbe6"; ctx.fillRect(X(0.12), Y(0.3), pw * 0.07, ph * 0.55);
    ctx.fillStyle = "#1b1d28"; ctx.fillRect(X(0.81), Y(0.3), pw * 0.07, ph * 0.55);
    ctx.fillStyle = "#ffe9a8"; ctx.font = "bold 14px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText("B", X(0.155), Y(0.38)); ctx.fillText("J", X(0.845), Y(0.38));
    // veil parts with stillness
    const open = veil * pw * 0.3;
    ctx.fillStyle = "rgba(120, 140, 210, 0.55)";
    ctx.fillRect(X(0.19), Y(0.28), pw * 0.31 - open, ph * 0.56);
    ctx.fillRect(X(0.5) + open, Y(0.28), pw * 0.31 - open, ph * 0.56);
    // pomegranates on veil
    ctx.fillStyle = "rgba(200, 60, 80, 0.8)";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.arc(X(0.24 + i * 0.05) - open * 0.5, Y(0.5 + (i % 2) * 0.12), 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(X(0.62 + i * 0.05) + open * 0.5, Y(0.5 + (i % 2) * 0.12), 4, 0, Math.PI * 2); ctx.fill();
    }
    // moonlight pool settling
    ctx.fillStyle = `rgba(220, 230, 255, ${0.08 + veil * 0.3})`;
    ctx.beginPath(); ctx.ellipse(X(0.5), Y(0.84), pw * (0.1 + veil * 0.25), ph * 0.05, 0, 0, Math.PI * 2); ctx.fill();
    // stillness ring
    ctx.strokeStyle = "rgba(200, 220, 255, 0.8)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.62), S * 0.08, -Math.PI / 2, -Math.PI / 2 + veil * Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#e6eeff"; ctx.font = "italic 14px Georgia, serif";
    ctx.fillText(p.down ? "Stillness returns when you let go" : "Hands off · let the silence settle", X(0.5), Y(0.9));
    if (g.resets > 0 && g.flash > 0) {
      ctx.fillStyle = `rgba(160, 180, 255, ${g.flash * 0.25})`;
      ctx.fillRect(px, py, pw, ph);
    }
  } else if (g.type === "invert") {
    const flip = g.flip || 0;
    ctx.fillStyle = "#1a2440"; ctx.fillRect(px, py, pw, ph);
    ctx.save();
    ctx.translate(X(0.5), Y(0.55));
    ctx.rotate(flip * Math.PI);
    // tree
    ctx.strokeStyle = "#8a6230"; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-pw * 0.3, -ph * 0.28); ctx.lineTo(pw * 0.3, -ph * 0.28); ctx.stroke();
    ctx.strokeStyle = "#d9c27a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -ph * 0.28); ctx.lineTo(0, -ph * 0.12); ctx.stroke();
    // hanging figure
    ctx.fillStyle = "#3d6fb5";
    ctx.fillRect(-8, -ph * 0.12, 16, ph * 0.22);
    ctx.fillStyle = "#f5dcc0";
    ctx.beginPath(); ctx.arc(0, ph * 0.14, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffe896"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, ph * 0.14, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#d8453f";
    ctx.fillRect(-22, -ph * 0.02, 14, 8); ctx.fillRect(8, -ph * 0.02, 14, 8);
    ctx.restore();
    ctx.fillStyle = "#e6e0ff"; ctx.font = "italic 14px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText(p.down ? "Let go" : "Do nothing · the world turns", X(0.5), Y(0.9));
  } else if (g.type === "bloom") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#f3c96b"); bg.addColorStop(0.5, "#9cc46a"); bg.addColorStop(1, "#4f7f3c");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    for (const s of g.sprouts) {
      const b = s.bloom;
      const x = X(s.x), y = Y(s.y);
      ctx.strokeStyle = b > 0.5 ? "#e2c04a" : "#3f7a34";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y + 14); ctx.quadraticCurveTo(x + 2, y, x, y - 10 - b * 26); ctx.stroke();
      if (s.kind === "wheat") {
        ctx.fillStyle = `rgba(240, 205, 80, ${0.3 + b * 0.7})`;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath(); ctx.ellipse(x - 4, y - 12 - b * 26 + k * 6, 3, 5, -0.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(x + 4, y - 12 - b * 26 + k * 6, 3, 5, 0.5, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.fillStyle = `rgba(214, 58, 70, ${0.25 + b * 0.75})`;
        const rr = 4 + b * 9;
        for (let k = 0; k < 5; k++) {
          const a = k * 1.2566;
          ctx.beginPath(); ctx.arc(x + Math.cos(a) * rr * 0.6, y - 14 - b * 26 + Math.sin(a) * rr * 0.6, rr * 0.55, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (b < 1) {
        ctx.fillStyle = "#6fbf5a";
        ctx.beginPath(); ctx.ellipse(x, y + 6, 5, 8, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (p.down) {
      ctx.fillStyle = "rgba(180, 230, 255, 0.8)";
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(X(p.x) + (i - 1.5) * 6, Y(p.y) + 10 + (i % 2) * 5, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (g.type === "keystone") {
    ctx.fillStyle = "#2a2f3d"; ctx.fillRect(px, py, pw, ph);
    // throne silhouette target
    ctx.fillStyle = "rgba(217, 165, 59, 0.18)";
    ctx.fillRect(X(0.14), Y(0.6), pw * 0.72, ph * 0.14);
    ctx.strokeStyle = "#d9a53b"; ctx.lineWidth = 2;
    for (const s of g.slots) {
      ctx.strokeRect(X(s.sx) - pw * 0.05, Y(s.sy) - ph * 0.05, pw * 0.1, ph * 0.1);
      ctx.fillStyle = s.locked ? "#b9b2a4" : "#8d8678";
      const wob = s.locked ? 0 : Math.sin(t * 3 + s.sx * 10) * 1.5;
      ctx.fillRect(X(s.x) - pw * 0.045 + wob, Y(s.y) - ph * 0.045, pw * 0.09, ph * 0.09);
      ctx.strokeStyle = s.locked ? "#ffe896" : "#d9a53b";
      ctx.strokeRect(X(s.x) - pw * 0.045 + wob, Y(s.y) - ph * 0.045, pw * 0.09, ph * 0.09);
    }
    // throne back rises as order is established
    const k = g.progress;
    ctx.fillStyle = "#a83a2e";
    ctx.fillRect(X(0.42), Y(0.58) - ph * 0.3 * k, pw * 0.16, ph * 0.3 * k);
    ctx.fillStyle = "#f4c852";
    if (k > 0.2) { ctx.beginPath(); ctx.moveTo(X(0.42), Y(0.58) - ph * 0.3 * k); ctx.lineTo(X(0.5), Y(0.52) - ph * 0.3 * k); ctx.lineTo(X(0.58), Y(0.58) - ph * 0.3 * k); ctx.fill(); }
  } else if (g.type === "echo") {
    ctx.fillStyle = "#241c33"; ctx.fillRect(px, py, pw, ph);
    // temple columns
    ctx.fillStyle = "rgba(220, 210, 190, 0.25)";
    ctx.fillRect(X(0.08), Y(0.24), pw * 0.06, ph * 0.6);
    ctx.fillRect(X(0.86), Y(0.24), pw * 0.06, ph * 0.6);
    g.keys.forEach((k, i) => {
      const lit = g.litKey === i;
      const x = X(k.x), y = Y(k.y);
      if (lit) {
        ctx.fillStyle = "rgba(255, 226, 130, 0.35)";
        ctx.beginPath(); ctx.arc(x, y, S * 0.13, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = lit ? "#ffe27a" : "#b08a3e";
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 14); ctx.quadraticCurveTo(x - 18, y - 18, x, y - 22); ctx.quadraticCurveTo(x + 18, y - 18, x + 16, y + 14);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#6b4a16";
      ctx.fillRect(x - 20, y + 14, 40, 5);
      ctx.beginPath(); ctx.arc(x, y + 22, 3.5, 0, Math.PI * 2); ctx.fill();
    });
    // crossed keys emblem
    ctx.strokeStyle = "rgba(244, 200, 82, 0.7)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X(0.44), Y(0.3)); ctx.lineTo(X(0.56), Y(0.38)); ctx.moveTo(X(0.56), Y(0.3)); ctx.lineTo(X(0.44), Y(0.38)); ctx.stroke();
    ctx.fillStyle = "#ffe9a8"; ctx.font = "italic 13px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText(g.phase === "show" ? "Listen…" : `Echo ${g.inputIdx}/3`, X(0.5), Y(0.86));
  } else if (g.type === "choice") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#f6d98a"); bg.addColorStop(1, "#6a9a5a");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // angel above
    ctx.fillStyle = "rgba(255, 240, 210, 0.9)";
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.24), S * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(X(0.42), Y(0.25), S * 0.06, S * 0.025, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(X(0.58), Y(0.25), S * 0.06, S * 0.025, 0.3, 0, Math.PI * 2); ctx.fill();
    const join = g.join || 0;
    const lx = g.left.x + (0.5 - g.left.x) * join;
    const rx = g.right.x + (0.5 - g.right.x) * join;
    // two paths
    ctx.strokeStyle = "rgba(255, 246, 214, 0.7)"; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(X(0.22), Y(0.86)); ctx.quadraticCurveTo(X(0.2), Y(0.6), X(g.left.x), Y(g.left.y)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(0.78), Y(0.86)); ctx.quadraticCurveTo(X(0.8), Y(0.6), X(g.right.x), Y(g.right.y)); ctx.stroke();
    const glow = 0.6 + 0.4 * Math.sin(t * 3);
    for (const [cx0, col] of [[lx, "#ff9ab0"], [rx, "#9ad0ff"]]) {
      ctx.fillStyle = col;
      ctx.shadowColor = col; ctx.shadowBlur = 18 * glow;
      ctx.beginPath(); ctx.arc(X(cx0), Y(0.42), S * 0.055, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    if (join > 0.85) {
      // heart chord
      const hx = X(0.5), hy = Y(0.42), r = S * 0.07;
      ctx.fillStyle = "#ff6f8a";
      ctx.beginPath();
      ctx.moveTo(hx, hy + r);
      ctx.bezierCurveTo(hx - r * 1.6, hy - r * 0.2, hx - r * 0.6, hy - r * 1.3, hx, hy - r * 0.4);
      ctx.bezierCurveTo(hx + r * 0.6, hy - r * 1.3, hx + r * 1.6, hy - r * 0.2, hx, hy + r);
      ctx.fill();
    }
    if (p.down && g.draggingFrom) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      const from = g.draggingFrom === "left" ? g.left : g.right;
      ctx.beginPath(); ctx.moveTo(X(from.x), Y(from.y)); ctx.lineTo(X(p.x), Y(p.y)); ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (g.type === "lantern") {
    ctx.fillStyle = "#3a4258"; ctx.fillRect(px, py, pw, ph);
    // mountains
    ctx.fillStyle = "#4a5470";
    ctx.beginPath(); ctx.moveTo(px, Y(0.6)); ctx.lineTo(X(0.3), Y(0.3)); ctx.lineTo(X(0.55), Y(0.58)); ctx.lineTo(X(0.78), Y(0.34)); ctx.lineTo(px + pw, Y(0.6)); ctx.lineTo(px + pw, py + ph); ctx.lineTo(px, py + ph); ctx.fill();
    // relic glow (only where lit)
    const d = Math.hypot(g.lx - g.relic.x, g.ly - g.relic.y);
    const litAmt = Math.max(g.reveal, d < g.lightR ? 1 - d / g.lightR : 0);
    if (litAmt > 0.02) {
      star4(ctx, X(g.relic.x), Y(g.relic.y), 10 + g.reveal * 8, `rgba(255, 236, 160, ${Math.min(1, litAmt + 0.2)})`);
    }
    // fog with lantern hole
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    const lr = g.lightR * pw;
    ctx.arc(X(g.lx), Y(g.ly), lr, 0, Math.PI * 2, true);
    ctx.fillStyle = "rgba(12, 16, 30, 0.86)";
    ctx.fill("evenodd");
    ctx.restore();
    const halo = ctx.createRadialGradient(X(g.lx), Y(g.ly), 2, X(g.lx), Y(g.ly), lr);
    halo.addColorStop(0, "rgba(255, 220, 130, 0.45)");
    halo.addColorStop(1, "rgba(255, 200, 90, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(X(g.lx), Y(g.ly), lr, 0, Math.PI * 2); ctx.fill();
    // lantern
    ctx.fillStyle = "#f4c852";
    ctx.fillRect(X(g.lx) - 7, Y(g.ly) - 10, 14, 18);
    ctx.strokeStyle = "#5a3a12"; ctx.lineWidth = 2;
    ctx.strokeRect(X(g.lx) - 7, Y(g.ly) - 10, 14, 18);
    ctx.beginPath(); ctx.arc(X(g.lx), Y(g.ly) - 12, 5, Math.PI, 0); ctx.stroke();
    star4(ctx, X(g.lx), Y(g.ly), 5, "#fff6cc");
  } else if (g.type === "shed") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#2b2438"); bg.addColorStop(0.6, "#4a3a3a"); bg.addColorStop(1, "#3a2c22");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // rising sun between towers
    ctx.fillStyle = `rgba(255, 210, 110, ${0.3 + g.sprout * 0.7})`;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.36), S * 0.06, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#1d1a26";
    ctx.fillRect(X(0.2), Y(0.26), pw * 0.05, ph * 0.3);
    ctx.fillRect(X(0.75), Y(0.26), pw * 0.05, ph * 0.3);
    ctx.fillStyle = "#2a2018";
    ctx.fillRect(px, Y(0.7), pw, ph * 0.3);
    for (const h of g.husks) {
      if (h.gone >= 1) continue;
      ctx.save();
      ctx.globalAlpha = 1 - h.gone * 0.8;
      ctx.translate(X(h.x) + h.gone * 30, Y(h.y) - h.gone * 10);
      ctx.rotate(h.gone * 1.2);
      ctx.fillStyle = "#8a7458";
      ctx.beginPath(); ctx.ellipse(0, 0, 13, 7, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#5a4632"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-10, 2); ctx.lineTo(10, -2); ctx.stroke();
      ctx.restore();
    }
    if (g.husks.every((h) => h.gone >= 1)) {
      const k = g.sprout;
      ctx.strokeStyle = "#6fdc6a"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(X(0.5), Y(0.72)); ctx.quadraticCurveTo(X(0.5) + 4, Y(0.72) - ph * 0.18 * k, X(0.5), Y(0.72) - ph * 0.26 * k); ctx.stroke();
      ctx.fillStyle = "#8ff08a";
      ctx.beginPath(); ctx.ellipse(X(0.5) - 10 * k, Y(0.72) - ph * 0.2 * k, 10 * k, 5 * k, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(X(0.5) + 10 * k, Y(0.72) - ph * 0.24 * k, 10 * k, 5 * k, 0.5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (g.type === "temptation") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#1a0f14"); bg.addColorStop(1, "#2c1620");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // pedestal
    ctx.fillStyle = "#3a2a30";
    ctx.fillRect(X(0.36), Y(0.8), pw * 0.28, ph * 0.08);
    // devil figure silhouette above
    ctx.fillStyle = "#120a0e";
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.2), S * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X(0.46), Y(0.16)); ctx.lineTo(X(0.44), Y(0.1)); ctx.lineTo(X(0.49), Y(0.15)); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X(0.54), Y(0.16)); ctx.lineTo(X(0.56), Y(0.1)); ctx.lineTo(X(0.51), Y(0.15)); ctx.fill();
    // two bound figures
    const tight = g.chainTight;
    for (const fx of [0.4, 0.6]) {
      ctx.fillStyle = "#c99a78";
      ctx.beginPath(); ctx.arc(X(fx), Y(0.56), S * 0.035, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#7a5a4a";
      ctx.fillRect(X(fx) - S * 0.03, Y(0.6), S * 0.06, ph * 0.18);
    }
    // loose chain loop around their necks — visibly loose, slides down as slipped
    const chainY = 0.6 + g.slipped * 0.2;
    const slack = 0.05 * (1 - tight);
    ctx.strokeStyle = tight > 0.05 ? "#d0d4dc" : "#aeb4c0";
    ctx.lineWidth = 4 + tight * 3;
    ctx.beginPath();
    ctx.moveTo(X(0.4), Y(chainY));
    ctx.quadraticCurveTo(X(0.5), Y(chainY + slack + 0.04), X(0.6), Y(chainY));
    ctx.stroke();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const cx0 = 0.4 + 0.2 * u;
      const cy0 = chainY + Math.sin(u * Math.PI) * (slack + 0.04);
      ctx.strokeStyle = "#e2e6ee"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(X(cx0), Y(cy0), 4, 2.6, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // chain ends hanging loose (not fastened)
    ctx.strokeStyle = "#c8ccd6"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X(0.4), Y(chainY)); ctx.lineTo(X(0.36), Y(chainY + 0.08)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(0.6), Y(chainY)); ctx.lineTo(X(0.64), Y(chainY + 0.08)); ctx.stroke();
    // shiny bait
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    const bx = X(g.bait.x), by = Y(g.bait.y);
    const bg2 = ctx.createRadialGradient(bx, by, 2, bx, by, S * 0.12);
    bg2.addColorStop(0, `rgba(255, 220, 90, ${0.55 + pulse * 0.4})`);
    bg2.addColorStop(1, "rgba(255, 200, 60, 0)");
    ctx.fillStyle = bg2;
    ctx.beginPath(); ctx.arc(bx, by, S * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd24a";
    ctx.beginPath(); ctx.arc(bx, by, S * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff2b0"; ctx.lineWidth = 2; ctx.stroke();
    star4(ctx, bx + S * 0.03, by - S * 0.03, 4 + pulse * 3, "#fffbe0");
    // drag cue on chain
    if (g.slipped < 1) {
      ctx.strokeStyle = "rgba(255, 240, 200, 0.7)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(X(0.5), Y(chainY + 0.08)); ctx.lineTo(X(0.5), Y(chainY + 0.16)); ctx.lineTo(X(0.48), Y(chainY + 0.13)); ctx.moveTo(X(0.5), Y(chainY + 0.16)); ctx.lineTo(X(0.52), Y(chainY + 0.13)); ctx.stroke();
    }
    ctx.fillStyle = "#ffd9c8"; ctx.font = "italic 12px Georgia, serif"; ctx.textAlign = "center";
    ctx.fillText(tight > 0.05 ? "The bait tightened the chains" : "The chains are loose", X(0.5), Y(0.92));
  } else if (g.type === "mirage") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#0c1430"); bg.addColorStop(1, "#1d2a4a");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // moon
    ctx.fillStyle = "#e8eeff";
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.22), S * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0c1430";
    ctx.beginPath(); ctx.arc(X(0.52), Y(0.2), S * 0.05, 0, Math.PI * 2); ctx.fill();
    // twin towers
    ctx.fillStyle = "#6a7088";
    ctx.fillRect(X(0.1), Y(0.34), pw * 0.08, ph * 0.56);
    ctx.fillRect(X(0.82), Y(0.34), pw * 0.08, ph * 0.56);
    // path
    ctx.strokeStyle = "rgba(200, 215, 255, 0.25)"; ctx.lineWidth = 10;
    ctx.beginPath();
    g.stones.forEach((s, i) => (i ? ctx.lineTo(X(s.x), Y(s.y)) : ctx.moveTo(X(s.x), Y(s.y))));
    ctx.stroke();
    for (const d of g.decoys) {
      const shimmer = 0.35 + 0.3 * Math.sin(t * 5 + d.phase);
      ctx.fillStyle = `rgba(150, 160, 200, ${shimmer})`;
      ctx.beginPath(); ctx.ellipse(X(d.x), Y(d.y), pw * 0.045, ph * 0.022, 0, 0, Math.PI * 2); ctx.fill();
    }
    g.stones.forEach((s, i) => {
      const done = i < g.next;
      const next = i === g.next;
      ctx.fillStyle = done ? "#dfe8ff" : (next ? "#f4f7ff" : "#b8c4e6");
      if (next) { ctx.shadowColor = "#dfe8ff"; ctx.shadowBlur = 14; }
      ctx.beginPath(); ctx.ellipse(X(s.x), Y(s.y), pw * 0.05, ph * 0.026, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    });
  } else if (g.type === "clouds") {
    const light = g.sunlight || 0;
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, light > 0.5 ? "#6fc3f0" : "#5a6a80");
    bg.addColorStop(1, "#7fae4a");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // sun
    ctx.fillStyle = `rgba(255, 220, 80, ${0.35 + light * 0.65})`;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.34), S * 0.12, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + t * 0.2;
      ctx.strokeStyle = `rgba(255, 220, 90, ${0.2 + light * 0.7})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(X(0.5) + Math.cos(a) * S * 0.14, Y(0.34) + Math.sin(a) * S * 0.14); ctx.lineTo(X(0.5) + Math.cos(a) * S * 0.19, Y(0.34) + Math.sin(a) * S * 0.19); ctx.stroke();
    }
    // sunflowers
    for (let i = 0; i < 5; i++) {
      const x = X(0.18 + i * 0.16), y = Y(0.78);
      ctx.strokeStyle = "#3f7a34"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y + ph * 0.14); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = `rgba(240, 190, 50, ${0.45 + light * 0.55})`;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 5, 3, a, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#6b4218";
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
    }
    for (const c of g.clouds) {
      if (c.push >= 1) continue;
      const cx0 = X(c.x + c.dir * c.push * 0.55);
      const cy0 = Y(c.y);
      ctx.fillStyle = `rgba(70, 76, 92, ${0.92 - c.push * 0.5})`;
      const r = c.r * pw;
      ctx.beginPath(); ctx.arc(cx0, cy0, r * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx0 - r * 0.6, cy0 + r * 0.15, r * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx0 + r * 0.6, cy0 + r * 0.15, r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  } else if (g.type === "trumpet") {
    const bg = ctx.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, "#3a4f86"); bg.addColorStop(1, "#1c2440");
    ctx.fillStyle = bg; ctx.fillRect(px, py, pw, ph);
    // angel
    ctx.fillStyle = "#f2e6c8";
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.22), S * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e8dcc0";
    ctx.beginPath(); ctx.ellipse(X(0.42), Y(0.25), S * 0.06, S * 0.025, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(X(0.58), Y(0.25), S * 0.06, S * 0.025, 0.4, 0, Math.PI * 2); ctx.fill();
    // horn
    ctx.strokeStyle = "#f4c852"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(X(0.5), Y(0.27)); ctx.lineTo(X(0.5), Y(0.33)); ctx.stroke();
    ctx.fillStyle = "#f4c852";
    ctx.beginPath(); ctx.moveTo(X(0.46), Y(0.36)); ctx.lineTo(X(0.54), Y(0.36)); ctx.lineTo(X(0.52), Y(0.32)); ctx.lineTo(X(0.48), Y(0.32)); ctx.fill();
    // rising wave
    const wy = 0.36 + (g.waveY ?? 1) * 0.46;
    ctx.strokeStyle = "rgba(255, 226, 130, 0.9)"; ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 30; i++) {
      const x = 0.15 + (i / 30) * 0.7;
      const y = wy + Math.sin(i * 0.6 + t * 4) * 0.015;
      if (i) ctx.lineTo(X(x), Y(y)); else ctx.moveTo(X(x), Y(y));
    }
    ctx.stroke();
    // horn target band
    ctx.strokeStyle = "rgba(127, 240, 208, 0.6)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(0.15), Y(0.38)); ctx.lineTo(X(0.85), Y(0.38)); ctx.stroke();
    // figures rising from graves
    for (let i = 0; i < 4; i++) {
      const x = X(0.24 + i * 0.17);
      const rise = g.risen || 0;
      const y = Y(0.86) - rise * ph * 0.12;
      ctx.fillStyle = "#8a8f9e";
      ctx.fillRect(x - 16, Y(0.86), 32, ph * 0.05);
      ctx.fillStyle = "#e8d8c0";
      ctx.beginPath(); ctx.arc(x, y - 14, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(x - 6, y - 8, 12, 16);
      ctx.strokeStyle = "#e8d8c0"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 6, y - 4); ctx.lineTo(x - 14, y - 12 - rise * 8); ctx.moveTo(x + 6, y - 4); ctx.lineTo(x + 14, y - 12 - rise * 8); ctx.stroke();
    }
  } else if (g.type === "mandala") {
    ctx.fillStyle = "#14243a"; ctx.fillRect(px, py, pw, ph);
    ctx.save();
    ctx.translate(X(0.5), Y(0.52));
    ctx.rotate(g.spin);
    ctx.strokeStyle = "#6fbf6a"; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.ellipse(0, 0, pw * 0.27, ph * 0.24, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "#a8e08a"; ctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * pw * 0.27, Math.sin(a) * ph * 0.24, 7, 3, a, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    // dancer
    ctx.strokeStyle = "#e8c8f0"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(X(0.5), Y(0.46), 6, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(0.5), Y(0.49)); ctx.lineTo(X(0.5), Y(0.58)); ctx.moveTo(X(0.5), Y(0.58)); ctx.lineTo(X(0.46), Y(0.64)); ctx.moveTo(X(0.5), Y(0.58)); ctx.lineTo(X(0.55), Y(0.62)); ctx.stroke();
    const glyph = { wand: "|", cup: "∪", sword: "†", pentacle: "★" };
    for (let c = 0; c < 4; c++) {
      const sock = { x: 0.5 + Math.cos(-Math.PI * 0.75 + c * Math.PI / 2) * 0.27, y: 0.52 + Math.sin(-Math.PI * 0.75 + c * Math.PI / 2) * 0.24 };
      ctx.strokeStyle = "rgba(255, 230, 160, 0.7)"; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(X(sock.x), Y(sock.y), S * 0.05, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const s of g.seals) {
      ctx.fillStyle = s.seated ? "#ffe896" : "#f4c852";
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), S * 0.045, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#6b4a16"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = "#2a1c08"; ctx.font = `bold ${Math.round(S * 0.04)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(glyph[s.kind], X(s.x), Y(s.y));
    }
  }
  ctx.restore();
};

WorldRenderer.prototype.drawSanctuaryShimmer = function (ctx, w, h) {
  const k = this.sanctuaryShimmer;
  const a = Math.min(1, k / 0.6) * Math.min(1, (3.2 - k) * 3 + 0.2);
  ctx.save();
  const grd = ctx.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, Math.max(w, h) * 0.6);
  grd.addColorStop(0, "rgba(210, 225, 255, " + (0.28 * a) + ")");
  grd.addColorStop(1, "rgba(160, 190, 255, 0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const ang = i * 2.399 + this.t;
    const d = ((i * 37) % 100) / 100 * Math.min(w, h) * 0.45;
    const x = w / 2 + Math.cos(ang) * d;
    const y = h * 0.45 + Math.sin(ang) * d * 0.7;
    const twk = 0.4 + 0.6 * Math.abs(Math.sin(this.t * 4 + i));
    ctx.fillStyle = "rgba(235, 242, 255, " + (a * twk) + ")";
    ctx.beginPath(); ctx.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2); ctx.fill();
  }
  const label = "\u263e Sanctuary Saved";
  ctx.font = "bold " + (w < 640 ? 18 : 24) + "px Georgia, serif";
  const tw = ctx.measureText(label).width + 40;
  const bx = w / 2 - tw / 2, by = h * 0.42;
  ctx.fillStyle = "rgba(14, 20, 46, " + (0.86 * a) + ")";
  roundRect(ctx, bx, by - 24, tw, 48, 24);
  ctx.fill();
  ctx.strokeStyle = "rgba(210, 225, 255, " + a + ")";
  ctx.lineWidth = 2;
  ctx.stroke();
  const shine = ((this.t * 0.8) % 1) * tw;
  ctx.save();
  roundRect(ctx, bx, by - 24, tw, 48, 24);
  ctx.clip();
  const sg = ctx.createLinearGradient(bx + shine - 30, 0, bx + shine + 30, 0);
  sg.addColorStop(0, "rgba(255,255,255,0)");
  sg.addColorStop(0.5, "rgba(255,255,255," + (0.35 * a) + ")");
  sg.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sg;
  ctx.fillRect(bx, by - 24, tw, 48);
  ctx.restore();
  ctx.fillStyle = "rgba(236, 242, 255, " + a + ")";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, w / 2, by);
  ctx.restore();
};
