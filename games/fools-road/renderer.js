import { POLLACK_COLUMNS, MAJOR_ARCANA, SYMBOLS_BY_ID, CARDS_BY_ID } from "./shared/data.mjs";
import { SPIRAL_COORDS, spiralPointAt, spiralRadius, spiralRoadPath, getActiveQuestTrail, getMapNodeId, cardIndexForId, getCardSceneSymbols, isSymbolSpottedOnCard, getCardGateStatus, getColumnPerspective } from "./shared/engine.mjs";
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

  // Overhead handmade Fool: bright tunic, feathered cap, bindle stick, white dog hopping behind.
  drawOverheadFool(ctx, x, y, dir, walking, scale, bindleCount) {
    const step = walking ? this.mapStep : this.t * 2;
    const bob = walking ? Math.abs(Math.sin(step)) * 2.2 : Math.sin(this.t * 2.2) * 0.8;
    const ang = Math.atan2(dir.y, dir.x) + Math.PI / 2; // sprite faces "up" in local space
    const back = { x: -dir.x, y: -dir.y };

    // Dog hops behind
    const hop = walking ? Math.abs(Math.sin(step * 0.9 + 1)) * 4 : Math.abs(Math.sin(this.t * 3)) * 1.2;
    const dx = x + back.x * 22 * scale - dir.y * 6 * scale;
    const dy = y + back.y * 22 * scale + dir.x * 6 * scale - hop;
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

    if (g.type === "pulse") {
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
