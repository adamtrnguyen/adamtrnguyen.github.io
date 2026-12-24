/**
 * M2 Blueprint — Continuous Muted-Center World, Read-Only DOM/Corridor Scanner,
 * 26px Spatial Lattice, L1/L2 Landscape Edits, Bounded A* Pathfinder, Spring Cell Physics & P6 Sparks.
 */

import {
  ANG_DAMP,
  ANG_STIFF,
  CELL,
  CENTER_WEIGHT,
  CURSOR_GLYPH_R,
  DOT_DAMP,
  DOT_INTERACT_R,
  DOT_STIFF,
  FEATHER_PX,
  FRONTIER_WAVE_MS,
  GLYPH_DECAY_TAU,
  HATCH_INTERACT_R,
  HOVER_DAMPER_MS,
  L1_MAX_FLIPS,
  L1_TTL_MAX,
  L1_TTL_MIN,
  L2_MAX_TILES,
  MAX_HATCH_DEFLECT,
  MEMORY_DECAY_MS,
  PRIMARY_BLOCK_SELECTOR,
  REST_HATCH_ANGLE,
  SECONDARY_BLOCK_SELECTOR,
  SPARK_CASCADE_STAGGER_MS,
  SPARK_DUR_MAX,
  SPARK_DUR_MIN,
  SPARK_INTERVAL_MAX,
  SPARK_INTERVAL_MIN,
  SPARK_MAX_ACTIVE,
  TEXT_WATERMARK_WEIGHT,
  WARMTH_TAU,
  clamp,
  clamp01,
  classifyDomBlock,
  contextualVerbForKind,
  createSimplex2D,
  getRoomProfile,
  lerp,
  randRange,
  round4,
  smoothstep,
  sparkEnvelope,
} from './config.js';

export function createWorldState(initialSeed) {
  const seed = (initialSeed >>> 0) || 1337;
  const world = {
    sessionSeed: seed,
    noise2D: createSimplex2D(seed),
    noiseOffX: ((seed & 0xff) / 255) * 19.3 + 4.7,
    noiseOffY: (((seed >>> 8) & 0xff) / 255) * 19.3 + 11.1,

    view: { w: 1280, h: 800, dpr: 1, left: 0, top: 0 },

    gutter: {
      clearLeft: 320,
      clearRight: 960,
      fadeLeft: 200,
      fadeRight: 1080,
      feather: FEATHER_PX,
      active: true,
    },

    grid: {
      cols: 0,
      rows: 0,
      count: 0,
      originX: 0,
      originY: 0,
      leftMinCol: 1,
      leftMaxCol: -1,
      rightMinCol: 9999,
      rightMaxCol: 0,
      topMinRow: 1,
      bottomMaxRow: 0,
      narrowMode: false,
    },

    // Per-column & per-cell typed arrays
    colWeight: new Float32Array(0),
    cellCx: new Float32Array(0),
    cellCy: new Float32Array(0),
    cellWeight: new Float32Array(0),
    cellNoise: new Float32Array(0),
    cellBaseKind: new Uint8Array(0),
    cellL2Kind: new Uint8Array(0),
    cellKind: new Uint8Array(0),
    cellBaseR: new Float32Array(0),
    cellSparkMask: new Uint8Array(0),
    cellL1Mask: new Uint8Array(0),
    cellVisitedAt: new Float32Array(0),
    cellTextCost: new Uint8Array(0),

    // Reusable A* scratch buffers (zero per-search heap allocations)
    astarG: new Float32Array(0),
    astarParent: new Int32Array(0),
    astarStamp: new Uint32Array(0),
    astarClosed: new Uint32Array(0),
    astarEpoch: 1,

    // Per-cell spring & ink dynamics
    dispX: new Float32Array(0),
    dispY: new Float32Array(0),
    velX: new Float32Array(0),
    velY: new Float32Array(0),
    angOff: new Float32Array(0),
    angVel: new Float32Array(0),
    warmth: new Float32Array(0),
    cellInk: new Uint8Array(0),
    glyphEnergy: new Float32Array(0),
    glyphMode: new Uint8Array(0),

    // Pockets, DOM blocks, corridors, frontier waves, L1/L2 landscape edits, sparks
    leftPockets: [],
    rightPockets: [],
    marginSparkCells: [],
    domBlocks: [],
    corridorRows: [],
    frontierWaves: [],
    l1Flips: [],
    cultivated: [],
    sparks: [],
    nextSparkAt: 0,

    // T3 hover-glance bracket & I4 library cross-link margin tick
    hoverState: {
      targetBlock: null,
      activeBlock: null,
      alpha: 0,
      rect: { left: 0, top: 0, right: 0, bottom: 0 },
      hasRect: false,
      agentId: -1,
      verb: 'read',
    },

    libraryTick: {
      active: false,
      alpha: 0,
      el: null,
      rect: { left: 0, top: 0, right: 0, bottom: 0 },
      label: '',
      subLabel: '',
      side: 'right',
      inkIdx: 2,
    },

    // Cursor state (Exa crosshair loupe + Reading-Lamp + P5 curiosity)
    pointer: {
      active: false,
      rawX: -999,
      rawY: -999,
      lampX: -999,
      lampY: -999,
      lampW: 0,
      loupeW: 0,
      cellCol: -1,
      cellRow: -1,
      cellCx: 0,
      cellCy: 0,
      prevX: -999,
      prevY: -999,
      speed: 0,
      stillAnchorX: -999,
      stillAnchorY: -999,
      stillSince: 0,
      curiosityFiredAt: -9999,
      curiosityAnchorX: -999,
      curiosityAnchorY: -999,
    },
    cursorTrails: [],
    beacons: [],

    // A1 + A2: Slow sunlit canopy drift & in-place ink breathing (100% bolted lattice, zero parallax)
    ambient: {
      t: 0,
      ampScale: 1,
    },
  };
  return world;
}

export function getSunlitWashes(world) {
  const { w, h } = world.view;
  const g = world.gutter;
  const t = world.ambient.t;
  const x1Min = w * 0.05;
  const x1Max = Math.max(w * 0.18, g.clearLeft * 0.80);
  const x2Min = Math.min(w * 0.82, g.clearRight + (w - g.clearRight) * 0.20);
  const x2Max = w * 0.95;

  return [
    {
      x: lerp(x1Min, x1Max, 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / 18.5) + 0.4)),
      y: lerp(h * 0.14, h * 0.72, 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / 23.0) + 1.3)),
      r: 390,
    },
    {
      x: lerp(x2Min, x2Max, 0.5 + 0.5 * Math.cos(t * ((Math.PI * 2) / 22.0) + 0.9)),
      y: lerp(h * 0.18, h * 0.84, 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / 19.5) + 2.6)),
      r: 440,
    },
    {
      x: lerp(x1Min, x2Max, 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / 25.0) + 2.1)),
      y: lerp(h * 0.28, h * 0.88, 0.5 + 0.5 * Math.cos(t * ((Math.PI * 2) / 21.0) + 0.7)),
      r: 470,
    },
  ];
}

export function updateAmbientMotion(world, dt, reducedMotion) {
  const amb = world.ambient;
  if (reducedMotion) {
    amb.t = 0;
    amb.ampScale = 0;
    return;
  }
  amb.t += dt;
  amb.ampScale = getRoomProfile().mode === 'cv' ? 0.45 : 1.0;
}

export function rebuildNoiseFromSeed(world, seed) {
  world.sessionSeed = (seed >>> 0) || 1337;
  world.noise2D = createSimplex2D(world.sessionSeed);
  world.noiseOffX = ((world.sessionSeed & 0xff) / 255) * 19.3 + 4.7;
  world.noiseOffY = (((world.sessionSeed >>> 8) & 0xff) / 255) * 19.3 + 11.1;
}

// --- Grid Coordinate Helpers ---

export function cellCenterX(world, col) {
  return world.grid.originX + (col + 0.5) * CELL;
}

export function cellCenterY(world, row) {
  return world.grid.originY + (row + 0.5) * CELL;
}

export function clampSideCell(world, side, col, row) {
  const minC = side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  return {
    col: clamp(col, minC, maxC),
    row: clamp(row, world.grid.topMinRow, world.grid.bottomMaxRow),
  };
}

export function clampViewportCell(world, col, row) {
  const minC = world.grid.leftMinCol >= 1 ? world.grid.leftMinCol : 1;
  const maxC = world.grid.rightMaxCol >= minC
    ? world.grid.rightMaxCol
    : Math.max(minC, world.grid.cols - 2);
  return {
    col: clamp(col, minC, maxC),
    row: clamp(row, world.grid.topMinRow, world.grid.bottomMaxRow),
  };
}

export function getOuterMarginRange(world, side) {
  let minC = side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  let maxC = side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  if (maxC - minC >= 3) {
    if (side === 'left') {
      maxC = Math.max(minC, Math.floor((minC + maxC) * 0.5));
    } else {
      minC = Math.min(maxC, Math.ceil((minC + maxC) * 0.5));
    }
  }
  return { minC, maxC };
}

export function isOpenMarginX(world, x) {
  return world.grid.narrowMode || x < world.gutter.clearLeft || x > world.gutter.clearRight;
}

// --- Continuous Central Prose Visibility Weight (continuous wash, no cutout mask) ---

export function measureGutter(world) {
  const w = world.view.w;
  const mainEl = typeof document !== 'undefined'
    ? (document.querySelector('main') || document.querySelector('article'))
    : null;
  const defaultSpan = Math.min(640, w * 0.84);
  let measuredLeft = (w - defaultSpan) * 0.5;
  let measuredRight = measuredLeft + defaultSpan;

  if (mainEl && mainEl.getBoundingClientRect) {
    const r = mainEl.getBoundingClientRect();
    if (r.width >= 180 && r.width < w * 0.98) {
      const cs = typeof window !== 'undefined' && window.getComputedStyle
        ? window.getComputedStyle(mainEl)
        : null;
      const padL = cs ? parseFloat(cs.paddingLeft) || 0 : 0;
      const padR = cs ? parseFloat(cs.paddingRight) || 0 : 0;
      measuredLeft = r.left + Math.min(padL, 28);
      measuredRight = r.right - Math.min(padR, 28);

      const asideEl = document.querySelector('aside');
      if (
        asideEl &&
        asideEl !== mainEl &&
        !asideEl.classList.contains('sidenote') &&
        !asideEl.classList.contains('m2-swarm-inspector') &&
        asideEl.getBoundingClientRect
      ) {
        const ar = asideEl.getBoundingClientRect();
        if (ar.width >= 90 && ar.width <= 360 && ar.height >= 120) {
          const uLeft = Math.min(measuredLeft, ar.left);
          const uRight = Math.max(measuredRight, ar.right);
          if (uLeft >= 110 && w - uRight >= 110) {
            measuredLeft = uLeft;
            measuredRight = uRight;
          }
        }
      }
    }
  }

  const span = measuredRight - measuredLeft;
  if (w >= 960 && span < 640) {
    const grow = (640 - span) * 0.5;
    measuredLeft -= grow;
    measuredRight += grow;
  }

  const minEdge = w >= 900 ? 96 : Math.max(12, w * 0.05);
  const clearLeft = clamp(measuredLeft, minEdge, w * 0.5 - 40);
  const clearRight = clamp(measuredRight, w * 0.5 + 40, w - minEdge);

  const availLeft = clearLeft;
  const availRight = w - clearRight;
  const feather = Math.min(FEATHER_PX, Math.max(24, Math.min(availLeft, availRight)));

  world.gutter.clearLeft = clearLeft;
  world.gutter.clearRight = clearRight;
  world.gutter.feather = feather;
  world.gutter.fadeLeft = Math.max(0, clearLeft - feather);
  world.gutter.fadeRight = Math.min(w, clearRight + feather);
  world.gutter.active = clearRight > clearLeft + 20;
}

export function gutterWeight(world, x) {
  const g = world.gutter;
  if (!g.active) return 1;
  if (x >= g.clearLeft && x <= g.clearRight) return CENTER_WEIGHT;
  if (x < g.clearLeft) {
    return lerp(CENTER_WEIGHT, 1, smoothstep(g.clearLeft, g.fadeLeft, x));
  }
  return lerp(CENTER_WEIGHT, 1, smoothstep(g.clearRight, g.fadeRight, x));
}

export function isPointBehindText(world, x, y) {
  if (x < world.gutter.clearLeft || x > world.gutter.clearRight) return false;
  for (let i = 0; i < world.domBlocks.length; i += 1) {
    const b = world.domBlocks[i];
    if (x >= b.rawLeft - 4 && x <= b.rawRight + 4 && y >= b.rawTop - 2 && y <= b.rawBottom + 2) {
      return true;
    }
  }
  return false;
}

export function agentCrossWeight(world, x, y) {
  const gw = gutterWeight(world, x);
  if (gw >= 0.99) return 1;
  if (x >= world.gutter.clearLeft && x <= world.gutter.clearRight) {
    return isPointBehindText(world, x, y) ? TEXT_WATERMARK_WEIGHT : 0.34;
  }
  return gw;
}

// --- Read-Only DOM Block & Whitespace Corridor Scanner (T1–T3, C2, I4) ---

export function getLiveBlockRect(world, el) {
  if (!el || !el.getBoundingClientRect || (typeof document !== 'undefined' && !document.contains(el))) {
    return null;
  }
  const r = el.getBoundingClientRect();
  if (r.width < 80 || r.height < 12) return null;
  if (r.bottom < 16 || r.top > world.view.h - 16) return null;
  return {
    left: clamp(r.left - world.view.left - 12, 6, world.view.w - 24),
    top: clamp(r.top - world.view.top - 8, 4, world.view.h - 18),
    right: clamp(r.right - world.view.left + 12, 26, world.view.w - 6),
    bottom: clamp(r.bottom - world.view.top + 8, 18, world.view.h - 4),
  };
}

export function rebuildTextCostMap(world) {
  if (!world.cellTextCost.length || !world.grid.count) return;
  world.cellTextCost.fill(1);
  if (!world.domBlocks.length) return;
  const cols = world.grid.cols;
  const rows = world.grid.rows;
  for (let bi = 0; bi < world.domBlocks.length; bi += 1) {
    const b = world.domBlocks[bi];
    const minC = clamp(Math.floor((b.rawLeft - 4 - world.grid.originX) / CELL), 0, cols - 1);
    const maxC = clamp(Math.floor((b.rawRight + 4 - world.grid.originX) / CELL), 0, cols - 1);
    const minR = clamp(Math.floor((b.rawTop - 2 - world.grid.originY) / CELL), 0, rows - 1);
    const maxR = clamp(Math.floor((b.rawBottom + 2 - world.grid.originY) / CELL), 0, rows - 1);
    for (let r = minR; r <= maxR; r += 1) {
      const rOff = r * cols;
      for (let c = minC; c <= maxC; c += 1) {
        world.cellTextCost[rOff + c] = 8;
      }
    }
  }
}

export function scanDomBlocks(world, agents) {
  world.domBlocks = [];
  world.corridorRows = [];

  const rootEl = typeof document !== 'undefined'
    ? (document.querySelector('main') || document.querySelector('article'))
    : null;
  if (!rootEl || !rootEl.querySelectorAll) {
    rebuildTextCostMap(world);
    return;
  }

  const vw = world.view.w;
  const vh = world.view.h;
  const padX = 12;
  const padY = 8;

  const primaryEls = Array.prototype.slice.call(rootEl.querySelectorAll(PRIMARY_BLOCK_SELECTOR));
  const seenEls = [];
  let candidateEls = [];

  function isContainedInSeen(el) {
    for (let i = 0; i < seenEls.length; i += 1) {
      if (seenEls[i] === el || (seenEls[i].contains && seenEls[i].contains(el))) return true;
    }
    return false;
  }

  for (let i = 0; i < primaryEls.length; i += 1) {
    const el = primaryEls[i];
    if (isContainedInSeen(el)) continue;
    seenEls.push(el);
    candidateEls.push(el);
  }

  const secondaryEls = Array.prototype.slice.call(rootEl.querySelectorAll(SECONDARY_BLOCK_SELECTOR));
  for (let j = 0; j < secondaryEls.length; j += 1) {
    const sEl = secondaryEls[j];
    if (isContainedInSeen(sEl)) continue;
    if (sEl.closest && sEl.closest('details:not([open]), .sidenote')) continue;
    candidateEls.push(sEl);
  }

  if (!candidateEls.length) {
    candidateEls = Array.prototype.slice.call(rootEl.querySelectorAll('section'));
  }

  const occupiedBands = [];
  for (let k = 0; k < candidateEls.length; k += 1) {
    const node = candidateEls[k];
    if (!node.getBoundingClientRect) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 110 || r.height < 14) continue;
    if (r.bottom < 16 || r.top > vh - 16) continue;
    if (r.height > vh * 0.85) continue;

    const left = clamp(r.left - world.view.left - padX, 6, vw - 24);
    const right = clamp(r.right - world.view.left + padX, left + 20, vw - 6);
    const top = clamp(r.top - world.view.top - padY, 4, vh - 18);
    const bottom = clamp(r.bottom - world.view.top + padY, top + 14, vh - 4);
    const rawTop = r.top - world.view.top;
    const rawBottom = r.bottom - world.view.top;
    const rawLeft = r.left - world.view.left;
    const rawRight = r.right - world.view.left;

    world.domBlocks.push({
      el: node,
      left,
      top,
      right,
      bottom,
      rawLeft,
      rawTop,
      rawRight,
      rawBottom,
      midY: clamp((top + bottom) * 0.5, 24, vh - 24),
      area: (right - left) * (bottom - top),
      kind: classifyDomBlock(node),
    });
    occupiedBands.push([rawTop, rawBottom]);
  }

  if (occupiedBands.length && world.grid.rows > 0) {
    occupiedBands.sort((a, b) => a[0] - b[0]);
    const merged = [occupiedBands[0].slice()];
    for (let bi = 1; bi < occupiedBands.length; bi += 1) {
      const prev = merged[merged.length - 1];
      const cur = occupiedBands[bi];
      if (cur[0] <= prev[1] + 6) {
        if (cur[1] > prev[1]) prev[1] = cur[1];
      } else {
        merged.push(cur.slice());
      }
    }

    const rowSet = {};
    const addCorridorGap = (gTop, gBot) => {
      if (gBot - gTop < 10) return;
      const yMid = (gTop + gBot) * 0.5;
      if (yMid < 36 || yMid > vh - 30) return;
      const rIdx = clamp(Math.floor((yMid - world.grid.originY) / CELL), world.grid.topMinRow, world.grid.bottomMaxRow);
      if (!rowSet[rIdx]) {
        rowSet[rIdx] = true;
        world.corridorRows.push(rIdx);
      }
    };

    if (merged[0][0] >= 56) addCorridorGap(34, merged[0][0]);
    for (let mi = 0; mi < merged.length - 1; mi += 1) {
      addCorridorGap(merged[mi][1], merged[mi + 1][0]);
    }
    const lastBot = merged[merged.length - 1][1];
    if (vh - lastBot >= 44) addCorridorGap(lastBot, vh - 24);
    world.corridorRows.sort((a, b) => a - b);
  }

  rebuildTextCostMap(world);
  if (world.pointer.active) {
    updateHoveredBlockFromPointer(world, agents, null);
  }
}

export function updateLibraryTickForItem(world, itemEl) {
  const lt = world.libraryTick;
  if (!itemEl || !itemEl.getBoundingClientRect) {
    lt.active = false;
    return;
  }
  const pageRefEl = itemEl.querySelector ? itemEl.querySelector('.page-ref') : null;
  const refText = pageRefEl ? String(pageRefEl.textContent || '').trim() : '';
  const internalLink = itemEl.querySelector
    ? itemEl.querySelector('a[href*="/projects"], a[href*="projects/"], a[href*="/notes"], a[href*="notes/"]')
    : null;
  const linkText = internalLink ? String(internalLink.textContent || '').trim() : '';

  if (!refText && !linkText) {
    lt.active = false;
    return;
  }

  const r = itemEl.getBoundingClientRect();
  if (r.width < 60 || r.height < 12) {
    lt.active = false;
    return;
  }
  const leftX = r.left - world.view.left;
  const rightX = r.right - world.view.left;
  const rightRoom = world.view.w - rightX;
  const leftRoom = leftX;

  lt.el = itemEl;
  lt.rect.left = leftX;
  lt.rect.top = r.top - world.view.top;
  lt.rect.right = rightX;
  lt.rect.bottom = r.bottom - world.view.top;
  lt.label = refText || `\u2197 ${linkText}`;
  lt.subLabel = refText && linkText ? `\u2197 ${linkText}` : '';
  lt.side = rightRoom >= 120 || rightRoom >= leftRoom ? 'right' : 'left';
  lt.inkIdx = 2;
  lt.active = true;
}

export function updateHoveredBlockFromPointer(world, agents, directTargetEl) {
  const pointer = world.pointer;
  const hoverState = world.hoverState;
  if (!pointer.active || !world.domBlocks.length) {
    hoverState.targetBlock = null;
    if (directTargetEl && directTargetEl.closest) {
      updateLibraryTickForItem(world, directTargetEl.closest('.library-item'));
    } else {
      world.libraryTick.active = false;
    }
    return;
  }

  const mx = pointer.rawX;
  const my = pointer.rawY;
  if (mx < world.gutter.clearLeft - 16 || mx > world.gutter.clearRight + 16) {
    hoverState.targetBlock = null;
    world.libraryTick.active = false;
    return;
  }

  let best = null;
  let bestArea = 1e12;
  for (let i = 0; i < world.domBlocks.length; i += 1) {
    const b = world.domBlocks[i];
    if (mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) {
      if (b.area < bestArea) {
        bestArea = b.area;
        best = b;
      }
    }
  }
  hoverState.targetBlock = best;
  if (best) {
    hoverState.activeBlock = best;
    hoverState.verb = contextualVerbForKind(best.kind);
    let nearest = null;
    let bestD = 1e9;
    for (let ai = 0; ai < agents.length; ai += 1) {
      const ag = agents[ai];
      if (!isOpenMarginX(world, ag.x)) continue;
      const edgeX = ag.x < (best.left + best.right) * 0.5 ? best.left : best.right;
      const d = Math.hypot(ag.x - edgeX, ag.y - best.midY);
      if (d < bestD) {
        bestD = d;
        nearest = ag;
      }
    }
    hoverState.agentId = nearest ? nearest.id : -1;
  }

  let libItem = null;
  if (directTargetEl && directTargetEl.closest) {
    libItem = directTargetEl.closest('.library-item');
  }
  if (!libItem && best && best.el && best.el.classList && best.el.classList.contains('library-item')) {
    libItem = best.el;
  }
  updateLibraryTickForItem(world, libItem);
}

export function updateHoverHighlight(world, dt) {
  const hs = world.hoverState;
  const k = 1 - Math.exp(-(dt * 1000) / HOVER_DAMPER_MS);
  const targetAlpha = hs.targetBlock ? 1 : 0;
  hs.alpha += (targetAlpha - hs.alpha) * k;
  if (hs.alpha < 0.004 && targetAlpha === 0) {
    hs.alpha = 0;
    hs.activeBlock = null;
    hs.hasRect = false;
    hs.agentId = -1;
    return;
  }
  if (hs.activeBlock) {
    const liveR = getLiveBlockRect(world, hs.activeBlock.el);
    const srcR = liveR || hs.activeBlock;
    if (!hs.hasRect || hs.alpha < 0.05) {
      hs.rect.left = srcR.left;
      hs.rect.top = srcR.top;
      hs.rect.right = srcR.right;
      hs.rect.bottom = srcR.bottom;
      hs.hasRect = true;
    } else {
      const rK = Math.min(1, k * 1.45);
      hs.rect.left = lerp(hs.rect.left, srcR.left, rK);
      hs.rect.top = lerp(hs.rect.top, srcR.top, rK);
      hs.rect.right = lerp(hs.rect.right, srcR.right, rK);
      hs.rect.bottom = lerp(hs.rect.bottom, srcR.bottom, rK);
    }
  }
}

export function updateLibraryTick(world, dt) {
  const lt = world.libraryTick;
  const k = 1 - Math.exp(-(dt * 1000) / HOVER_DAMPER_MS);
  const target = lt.active ? 1 : 0;
  lt.alpha += (target - lt.alpha) * k;
  if (lt.alpha < 0.004 && target === 0) {
    lt.alpha = 0;
    lt.el = null;
    return;
  }
  if (lt.el && typeof document !== 'undefined' && document.contains(lt.el) && lt.el.getBoundingClientRect) {
    const r = lt.el.getBoundingClientRect();
    lt.rect.left = r.left - world.view.left;
    lt.rect.top = r.top - world.view.top;
    lt.rect.right = r.right - world.view.left;
    lt.rect.bottom = r.bottom - world.view.top;
  } else if (lt.active) {
    lt.active = false;
  }
}

// --- 26x26px Spatial Lattice & L1/L2 Landscape Edits ---

export function syncEffectiveCellKind(world, idx) {
  if (idx < 0 || idx >= world.grid.count) return;
  const base = world.cellL2Kind[idx] !== 255 ? world.cellL2Kind[idx] : world.cellBaseKind[idx];
  world.cellKind[idx] = base;
  if (base === 1 && world.cellBaseR[idx] < 0.8) {
    world.cellBaseR[idx] = 1.35;
  }
}

export function triggerL1Flip(world, col, row, now) {
  if (col < 1 || col > world.grid.cols - 2 || row < world.grid.topMinRow || row > world.grid.bottomMaxRow) return;
  if (world.colWeight[col] < 0.65) return;
  const idx = row * world.grid.cols + col;
  const under = world.cellL2Kind[idx] !== 255 ? world.cellL2Kind[idx] : world.cellBaseKind[idx];

  for (let i = 0; i < world.l1Flips.length; i += 1) {
    if (world.l1Flips[i].idx === idx) {
      world.l1Flips[i].start = now;
      return;
    }
  }

  let toKind;
  if (under === 1) toKind = Math.random() < 0.65 ? 2 : 3;
  else if (under === 2) toKind = Math.random() < 0.72 ? 3 : 1;
  else if (under === 3) toKind = 2;
  else toKind = Math.random() < 0.5 ? 1 : 2;

  world.l1Flips.push({
    idx,
    col,
    row,
    fromKind: under,
    toKind,
    start: now,
    ttl: randRange(L1_TTL_MIN, L1_TTL_MAX),
  });
  world.cellL1Mask[idx] = 1;

  while (world.l1Flips.length > L1_MAX_FLIPS) {
    const evicted = world.l1Flips.shift();
    if (evicted && evicted.idx < world.cellL1Mask.length) {
      world.cellL1Mask[evicted.idx] = 0;
      syncEffectiveCellKind(world, evicted.idx);
    }
  }
}

export function updateL1Flips(world, now) {
  for (let i = world.l1Flips.length - 1; i >= 0; i -= 1) {
    const f = world.l1Flips[i];
    if (now - f.start >= f.ttl) {
      if (f.idx < world.cellL1Mask.length) {
        world.cellL1Mask[f.idx] = 0;
        syncEffectiveCellKind(world, f.idx);
      }
      world.l1Flips.splice(i, 1);
    }
  }
}

export function applyCultivatedTile(world, col, row, kind) {
  if (col < 1 || col > world.grid.cols - 2 || row < world.grid.topMinRow || row > world.grid.bottomMaxRow) return;
  const idx = row * world.grid.cols + col;
  const xf = round4(clamp01(cellCenterX(world, col) / Math.max(1, world.view.w)));
  const yf = round4(clamp01(cellCenterY(world, row) / Math.max(1, world.view.h)));

  for (let i = 0; i < world.cultivated.length; i += 1) {
    if (world.cultivated[i].col === col && world.cultivated[i].row === row) {
      world.cultivated[i].kind = kind;
      world.cultivated[i].xFrac = xf;
      world.cultivated[i].yFrac = yf;
      world.cellL2Kind[idx] = kind;
      syncEffectiveCellKind(world, idx);
      return;
    }
  }

  world.cultivated.push({ col, row, kind, xFrac: xf, yFrac: yf });
  world.cellL2Kind[idx] = kind;
  syncEffectiveCellKind(world, idx);

  while (world.cultivated.length > L2_MAX_TILES) {
    const old = world.cultivated.shift();
    if (old) {
      const oIdx = old.row * world.grid.cols + old.col;
      if (oIdx >= 0 && oIdx < world.cellL2Kind.length) {
        world.cellL2Kind[oIdx] = 255;
        syncEffectiveCellKind(world, oIdx);
      }
    }
  }
}

export function cultivateMarginCluster(world, centerCol, centerRow, onMutated) {
  const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  let edits = 0;
  const maxEdits = Math.random() < 0.5 ? 2 : 1;
  for (let i = 0; i < offsets.length && edits < maxEdits; i += 1) {
    const c = centerCol + offsets[i][0];
    const r = centerRow + offsets[i][1];
    if (c < 1 || c > world.grid.cols - 2 || r < world.grid.topMinRow || r > world.grid.bottomMaxRow) continue;
    if (world.colWeight[c] < 0.65) continue;
    const idx = r * world.grid.cols + c;
    const cur = world.cellL2Kind[idx] !== 255 ? world.cellL2Kind[idx] : world.cellBaseKind[idx];
    let refined;
    if (cur === 1) refined = Math.random() < 0.65 ? 2 : 3;
    else if (cur === 2) refined = world.cellNoise[idx] >= 0.78 ? 0 : 3;
    else refined = 2;
    applyCultivatedTile(world, c, r, refined);
    edits += 1;
  }
  if (edits > 0 && typeof onMutated === 'function') {
    onMutated();
  }
}

export function applyCultivatedListToField(world) {
  if (!world.cellL2Kind.length) return;
  world.cellL2Kind.fill(255);
  for (let i = 0; i < world.cultivated.length; i += 1) {
    const t = world.cultivated[i];
    if (t.col >= 0 && t.col < world.grid.cols && t.row >= 0 && t.row < world.grid.rows) {
      const idx = t.row * world.grid.cols + t.col;
      world.cellL2Kind[idx] = t.kind;
      syncEffectiveCellKind(world, idx);
    }
  }
}

function collectFallbackPockets(world, minC, maxC, out) {
  for (let r = world.grid.topMinRow; r <= world.grid.bottomMaxRow; r += 2) {
    for (let c = minC; c <= maxC; c += 2) {
      const idx = r * world.grid.cols + c;
      if (world.cellNoise[idx] >= 0.30) {
        out.push({ col: c, row: r, idx, n: world.cellNoise[idx] });
      }
    }
  }
  if (!out.length && maxC >= minC) {
    const midC = Math.floor((minC + maxC) * 0.5);
    const midR = Math.floor((world.grid.topMinRow + world.grid.bottomMaxRow) * 0.5);
    out.push({ col: midC, row: midR, idx: midR * world.grid.cols + midC, n: 0.65 });
  }
}

export function buildField(world, agents) {
  const w = world.view.w;
  const h = world.view.h;

  const originX = ((w * 0.5) % CELL) - CELL;
  const originY = ((h * 0.5) % CELL) - CELL;
  const cols = Math.ceil((w - originX) / CELL) + 1;
  const rows = Math.ceil((h - originY) / CELL) + 1;
  const count = cols * rows;

  world.grid.cols = cols;
  world.grid.rows = rows;
  world.grid.count = count;
  world.grid.originX = originX;
  world.grid.originY = originY;

  world.colWeight = new Float32Array(cols);
  world.cellCx = new Float32Array(count);
  world.cellCy = new Float32Array(count);
  world.cellWeight = new Float32Array(count);
  world.cellNoise = new Float32Array(count);
  world.cellBaseKind = new Uint8Array(count);
  world.cellL2Kind = new Uint8Array(count);
  world.cellL2Kind.fill(255);
  world.cellKind = new Uint8Array(count);
  world.cellBaseR = new Float32Array(count);
  world.cellSparkMask = new Uint8Array(count);
  world.cellL1Mask = new Uint8Array(count);
  world.cellVisitedAt = new Float32Array(count);
  world.cellVisitedAt.fill(-MEMORY_DECAY_MS * 2);
  world.cellTextCost = new Uint8Array(count);
  world.cellTextCost.fill(1);
  world.l1Flips = [];

  world.astarG = new Float32Array(count);
  world.astarParent = new Int32Array(count);
  world.astarStamp = new Uint32Array(count);
  world.astarClosed = new Uint32Array(count);
  world.astarEpoch = 1;

  world.dispX = new Float32Array(count);
  world.dispY = new Float32Array(count);
  world.velX = new Float32Array(count);
  world.velY = new Float32Array(count);
  world.angOff = new Float32Array(count);
  world.angVel = new Float32Array(count);
  world.warmth = new Float32Array(count);
  world.cellInk = new Uint8Array(count);
  world.glyphEnergy = new Float32Array(count);
  world.glyphMode = new Uint8Array(count);

  const leftSafeX = Math.max(44, world.gutter.clearLeft - Math.min(64, world.gutter.feather * 0.55));
  const rightSafeX = Math.min(w - 44, world.gutter.clearRight + Math.min(64, world.gutter.feather * 0.55));

  let leftMinCol = 1;
  let leftMaxCol = -1;
  let rightMinCol = cols;
  let rightMaxCol = cols - 2;
  let viewportLeftInsetCol = 1;
  let viewportRightInsetCol = Math.max(1, cols - 2);
  let sawLeftInset = false;

  for (let c0 = 0; c0 < cols; c0 += 1) {
    const cx0 = originX + (c0 + 0.5) * CELL;
    world.colWeight[c0] = gutterWeight(world, cx0);
    if (cx0 >= 36 && !sawLeftInset) {
      viewportLeftInsetCol = c0;
      sawLeftInset = true;
    }
    if (cx0 <= w - 48) {
      viewportRightInsetCol = c0;
    }
    if (cx0 >= 36 && cx0 <= leftSafeX) {
      if (leftMaxCol < 0) leftMinCol = c0;
      leftMaxCol = c0;
    }
    if (cx0 >= rightSafeX && cx0 <= w - 48) {
      if (rightMinCol === cols) rightMinCol = c0;
      rightMaxCol = c0;
    }
  }

  let topMinRow = 1;
  let bottomMaxRow = rows - 2;
  for (let r0 = 0; r0 < rows; r0 += 1) {
    if (originY + (r0 + 0.5) * CELL >= 42) {
      topMinRow = r0;
      break;
    }
  }
  for (let r1 = rows - 1; r1 >= 0; r1 -= 1) {
    if (originY + (r1 + 0.5) * CELL <= h - 36) {
      bottomMaxRow = r1;
      break;
    }
  }

  const hasSpaciousMargins =
    leftMaxCol >= leftMinCol &&
    rightMaxCol >= rightMinCol &&
    leftMaxCol - leftMinCol + 1 >= 2 &&
    rightMaxCol - rightMinCol + 1 >= 2;

  if (!hasSpaciousMargins) {
    world.grid.narrowMode = true;
    const midCol = Math.max(2, Math.floor(cols * 0.5));
    leftMinCol = Math.max(1, viewportLeftInsetCol);
    leftMaxCol = Math.max(leftMinCol, midCol - 1);
    rightMinCol = Math.min(Math.max(leftMaxCol + 1, midCol), Math.max(1, viewportRightInsetCol));
    rightMaxCol = Math.max(rightMinCol, Math.min(cols - 2, viewportRightInsetCol));
  } else {
    world.grid.narrowMode = false;
  }

  world.grid.leftMinCol = leftMinCol;
  world.grid.leftMaxCol = leftMaxCol;
  world.grid.rightMinCol = rightMinCol;
  world.grid.rightMaxCol = rightMaxCol;
  world.grid.topMinRow = topMinRow;
  world.grid.bottomMaxRow = Math.max(topMinRow, bottomMaxRow);

  const rawNoise = new Float32Array(count);
  let minRaw = 1;
  let maxRaw = 0;
  for (let row0 = 0; row0 < rows; row0 += 1) {
    const cyCell = originY + (row0 + 0.5) * CELL;
    const rowOff0 = row0 * cols;
    for (let col0 = 0; col0 < cols; col0 += 1) {
      const idx0 = rowOff0 + col0;
      world.cellCx[idx0] = originX + (col0 + 0.5) * CELL;
      world.cellCy[idx0] = cyCell;
      world.cellWeight[idx0] = world.colWeight[col0];

      const n1 = world.noise2D(col0 * 0.19 + world.noiseOffX, row0 * 0.19 + world.noiseOffY);
      const n2 = world.noise2D(
        col0 * 0.41 + world.noiseOffX * 1.7 + 7.3,
        row0 * 0.41 + world.noiseOffY * 1.7 - 3.1
      );
      const raw = n1 * 0.72 + n2 * 0.28;
      rawNoise[idx0] = raw;
      if (raw < minRaw) minRaw = raw;
      if (raw > maxRaw) maxRaw = raw;
    }
  }

  const rawSpan = Math.max(0.18, maxRaw - minRaw);
  const normLo = minRaw + rawSpan * 0.06;
  const normHi = maxRaw - rawSpan * 0.06;

  world.leftPockets = [];
  world.rightPockets = [];
  world.marginSparkCells = [];

  for (let row = 0; row < rows; row += 1) {
    const rowOff = row * cols;
    const inVertBounds = row >= world.grid.topMinRow && row <= world.grid.bottomMaxRow;
    for (let col = 0; col < cols; col += 1) {
      const idx = rowOff + col;
      const shaped = smoothstep(normLo, normHi, rawNoise[idx]);
      world.cellNoise[idx] = shaped;

      if (shaped < 0.26) {
        world.cellBaseKind[idx] = 0;
        world.cellBaseR[idx] = 0;
      } else if (shaped < 0.66) {
        world.cellBaseKind[idx] = 1;
        const tDot = (shaped - 0.26) / 0.40;
        world.cellBaseR[idx] = 0.8 + 1.3 * Math.pow(tDot, 0.92);
      } else {
        world.cellBaseKind[idx] = 2;
        world.cellBaseR[idx] = 0;
      }
      world.cellKind[idx] = world.cellBaseKind[idx];

      if (inVertBounds) {
        if (world.colWeight[col] >= 0.62 && col >= 1 && col <= cols - 2) {
          world.marginSparkCells.push({ idx, col, row });
        }
        if (col >= leftMinCol && col <= leftMaxCol && shaped >= 0.46) {
          world.leftPockets.push({ col, row, idx, n: shaped });
        } else if (col >= rightMinCol && col <= rightMaxCol && shaped >= 0.46) {
          world.rightPockets.push({ col, row, idx, n: shaped });
        }
      }
    }
  }

  if (world.leftPockets.length < 5 && leftMaxCol >= leftMinCol) {
    collectFallbackPockets(world, leftMinCol, leftMaxCol, world.leftPockets);
  }
  if (world.rightPockets.length < 5 && rightMaxCol >= rightMinCol) {
    collectFallbackPockets(world, rightMinCol, rightMaxCol, world.rightPockets);
  }

  applyCultivatedListToField(world);
  scanDomBlocks(world, agents || []);
}

// --- R2 Recency-Cooled Memory Map ---

export function markCellVisited(world, col, row, now) {
  if (col < 0 || col >= world.grid.cols || row < 0 || row >= world.grid.rows) return;
  const idx = row * world.grid.cols + col;
  world.cellVisitedAt[idx] = now;
  const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const softStamp = now - MEMORY_DECAY_MS * 0.52;
  for (let i = 0; i < adj.length; i += 1) {
    const nc = col + adj[i][0];
    const nr = row + adj[i][1];
    if (nc >= 0 && nc < world.grid.cols && nr >= 0 && nr < world.grid.rows) {
      const nIdx = nr * world.grid.cols + nc;
      if (softStamp > world.cellVisitedAt[nIdx]) world.cellVisitedAt[nIdx] = softStamp;
    }
  }
}

export function cellFreshness(world, idx, now) {
  if (idx < 0 || idx >= world.cellVisitedAt.length) return 1;
  const age = now - world.cellVisitedAt[idx];
  if (age <= 0) return 0.08;
  if (age >= MEMORY_DECAY_MS) return 1.0;
  const u = age / MEMORY_DECAY_MS;
  return 0.08 + 0.92 * ((1 - Math.exp(-3.0 * u)) / (1 - Math.exp(-3.0)));
}

// --- C2 Bounded Grid A* Over DOM Whitespace Corridors ---

export function runGridAStar(
  world,
  fromCol,
  fromRow,
  toCol,
  toRow,
  agents,
  excludeAgent,
  emitFrontier,
  inkIdx,
  now
) {
  const cols = world.grid.cols;
  const rows = world.grid.rows;
  if (!cols || !rows || world.astarG.length !== world.grid.count) return null;

  world.astarEpoch += 1;
  if (world.astarEpoch >= 0xfffffff0) {
    world.astarStamp.fill(0);
    world.astarClosed.fill(0);
    world.astarEpoch = 1;
  }
  const ep = world.astarEpoch;

  const pad = 6;
  const minC = clamp(Math.min(fromCol, toCol) - pad, 1, Math.max(1, cols - 2));
  const maxC = clamp(Math.max(fromCol, toCol) + pad, minC, Math.max(1, cols - 2));
  const minR = clamp(Math.min(fromRow, toRow) - pad, world.grid.topMinRow, world.grid.bottomMaxRow);
  const maxR = clamp(Math.max(fromRow, toRow) + pad, minR, world.grid.bottomMaxRow);

  const startIdx = fromRow * cols + fromCol;
  const goalIdx = toRow * cols + toCol;

  const heapF = [];
  const heapIdx = [];
  const heapPush = (f, idx) => {
    let pos = heapF.length;
    heapF.push(f);
    heapIdx.push(idx);
    while (pos > 0) {
      const par = (pos - 1) >> 1;
      if (heapF[par] <= heapF[pos]) break;
      const tf = heapF[par]; heapF[par] = heapF[pos]; heapF[pos] = tf;
      const ti = heapIdx[par]; heapIdx[par] = heapIdx[pos]; heapIdx[pos] = ti;
      pos = par;
    }
  };
  const heapPop = () => {
    const top = heapIdx[0];
    const lastF = heapF.pop();
    const lastI = heapIdx.pop();
    if (heapF.length) {
      heapF[0] = lastF;
      heapIdx[0] = lastI;
      let pos = 0;
      const len = heapF.length;
      while (true) {
        const l = pos * 2 + 1;
        const r = l + 1;
        let best = pos;
        if (l < len && heapF[l] < heapF[best]) best = l;
        if (r < len && heapF[r] < heapF[best]) best = r;
        if (best === pos) break;
        const tf = heapF[pos]; heapF[pos] = heapF[best]; heapF[best] = tf;
        const ti = heapIdx[pos]; heapIdx[pos] = heapIdx[best]; heapIdx[best] = ti;
        pos = best;
      }
    }
    return top;
  };

  world.astarStamp[startIdx] = ep;
  world.astarG[startIdx] = 0;
  world.astarParent[startIdx] = -1;
  heapPush(Math.abs(toCol - fromCol) + Math.abs(toRow - fromRow), startIdx);

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const explored = emitFrontier ? [] : null;
  let expansions = 0;
  const maxExpansions = 560;
  let found = false;

  while (heapF.length && expansions < maxExpansions) {
    const cur = heapPop();
    if (world.astarClosed[cur] === ep) continue;
    world.astarClosed[cur] = ep;
    expansions += 1;

    const cRow = Math.floor(cur / cols);
    const cCol = cur - cRow * cols;
    if (explored && explored.length < 150) {
      explored.push({ col: cCol, row: cRow, idx: cur, order: expansions });
    }
    if (cur === goalIdx) {
      found = true;
      break;
    }

    const par = world.astarParent[cur];
    let prevDc = 0;
    let prevDr = 0;
    if (par >= 0) {
      const pRow = Math.floor(par / cols);
      const pCol = par - pRow * cols;
      prevDc = cCol - pCol;
      prevDr = cRow - pRow;
    }

    for (let d = 0; d < 4; d += 1) {
      const nc = cCol + dirs[d][0];
      const nr = cRow + dirs[d][1];
      if (nc < minC || nc > maxC || nr < minR || nr > maxR) continue;
      const nIdx = nr * cols + nc;
      if (world.astarClosed[nIdx] === ep) continue;

      let stepCost = world.cellTextCost[nIdx] || 1;
      if (par >= 0 && (dirs[d][0] !== prevDc || dirs[d][1] !== prevDr)) {
        stepCost += 0.14;
      }
      if (excludeAgent && agents) {
        for (let ai = 0; ai < agents.length; ai += 1) {
          const o = agents[ai];
          if (o !== excludeAgent && Math.abs(nc - o.col) + Math.abs(nr - o.row) <= 1) {
            stepCost += 1.8;
            break;
          }
        }
      }

      const candG = world.astarG[cur] + stepCost;
      if (world.astarStamp[nIdx] !== ep || candG < world.astarG[nIdx]) {
        world.astarStamp[nIdx] = ep;
        world.astarG[nIdx] = candG;
        world.astarParent[nIdx] = cur;
        const hScore = Math.abs(toCol - nc) + Math.abs(toRow - nr);
        heapPush(candG + hScore, nIdx);
      }
    }
  }

  if (!found) return null;

  const path = [];
  let traceIdx = goalIdx;
  let safety = 0;
  while (traceIdx !== startIdx && traceIdx >= 0 && safety < 400) {
    const rOut = Math.floor(traceIdx / cols);
    const cOut = traceIdx - rOut * cols;
    path.push({ col: cOut, row: rOut });
    traceIdx = world.astarParent[traceIdx];
    safety += 1;
  }
  path.reverse();

  if (emitFrontier && explored && explored.length > 2) {
    const maxOrd = Math.max(1, expansions);
    const waveCells = [];
    for (let wi = 0; wi < explored.length; wi += 1) {
      waveCells.push({
        col: explored[wi].col,
        row: explored[wi].row,
        idx: explored[wi].idx,
        u: explored[wi].order / maxOrd,
      });
    }
    world.frontierWaves.push({
      cells: waveCells,
      inkIdx: typeof inkIdx === 'number' ? inkIdx : 0,
      start: typeof now === 'number' ? now : performance.now(),
      dur: FRONTIER_WAVE_MS,
    });
    if (world.frontierWaves.length > 3) world.frontierWaves.shift();
  }

  return path;
}

function buildLPath(fromCol, fromRow, toCol, toRow, mode) {
  const path = [];
  let c = fromCol;
  let r = fromRow;
  if (mode === 'horiz') {
    while (c !== toCol) { c += c < toCol ? 1 : -1; path.push({ col: c, row: r }); }
    while (r !== toRow) { r += r < toRow ? 1 : -1; path.push({ col: c, row: r }); }
  } else {
    while (r !== toRow) { r += r < toRow ? 1 : -1; path.push({ col: c, row: r }); }
    while (c !== toCol) { c += c < toCol ? 1 : -1; path.push({ col: c, row: r }); }
  }
  return path;
}

export function planManhattanPath(
  world,
  fromCol,
  fromRow,
  toCol,
  toRow,
  agents,
  excludeAgent,
  isCrossColumn,
  emitFrontier,
  now
) {
  const target = clampViewportCell(world, toCol, toRow);
  const tc = target.col;
  const tr = target.row;
  if (fromCol === tc && fromRow === tr) return [];

  const inkIdx = excludeAgent ? excludeAgent.inkIdx : 0;
  const shouldEmit = Boolean(emitFrontier || isCrossColumn);
  const astarPath = runGridAStar(world, fromCol, fromRow, tc, tr, agents, excludeAgent, shouldEmit, inkIdx, now);
  if (astarPath && astarPath.length) return astarPath;

  return buildLPath(fromCol, fromRow, tc, tr, Math.random() < 0.5 ? 'horiz' : 'vert');
}

export function pickOneStepToward(world, fromCol, fromRow, targetCol, targetRow) {
  const dc = targetCol - fromCol;
  const dr = targetRow - fromRow;
  if (dc === 0 && dr === 0) return null;

  const stepH = dc !== 0 ? { col: fromCol + (dc > 0 ? 1 : -1), row: fromRow } : null;
  const stepV = dr !== 0 ? { col: fromCol, row: fromRow + (dr > 0 ? 1 : -1) } : null;
  if (stepH && !stepV) return stepH;
  if (stepV && !stepH) return stepV;

  const costH = world.cellTextCost[stepH.row * world.grid.cols + stepH.col] || 1;
  const costV = world.cellTextCost[stepV.row * world.grid.cols + stepV.col] || 1;
  if (costH !== costV) return costH < costV ? stepH : stepV;
  return Math.abs(dc) >= Math.abs(dr) ? stepH : stepV;
}

// --- P6 Ambient Sparks + 2-Hop Orthogonal Cascades ---

export function isCoveredByAgent(agents, cx, cy) {
  for (let ai = 0; ai < agents.length; ai += 1) {
    if (Math.abs(cx - agents[ai].x) < 12 && Math.abs(cy - agents[ai].y) < 12) return true;
  }
  return false;
}

function hasSparkAt(world, col, row) {
  for (let i = 0; i < world.sparks.length; i += 1) {
    if (world.sparks[i].col === col && world.sparks[i].row === row) return true;
  }
  return false;
}

export function spawnTargetedSpark(world, col, row, inkIdx, now) {
  if (world.grid.count === 0) return;
  const c = clamp(col, 1, Math.max(1, world.grid.cols - 2));
  const r = clamp(row, world.grid.topMinRow, world.grid.bottomMaxRow);
  const idx = r * world.grid.cols + c;
  if (idx < 0 || idx >= world.grid.count) return;
  if (world.sparks.length >= SPARK_MAX_ACTIVE) world.sparks.shift();
  world.sparks.push({
    idx,
    col: c,
    row: r,
    cx: world.cellCx[idx],
    cy: world.cellCy[idx],
    inkIdx: clamp(inkIdx || 0, 0, 4),
    start: now,
    dur: randRange(1250, 1750),
    peakWash: 0.13,
    hopsLeft: 0,
    hopped: true,
  });
}

function spawnAmbientSpark(world, agents, now, initialAge) {
  if (world.grid.count === 0 || world.sparks.length >= SPARK_MAX_ACTIVE) return;
  const profile = getRoomProfile();
  const marginProb = profile.outerMarginOnly ? 0.94 : 0.76;
  const preferMargin = world.marginSparkCells.length > 0 && Math.random() < marginProb;

  for (let attempt = 0; attempt < 14; attempt += 1) {
    let col;
    let row;
    let idx;
    if (preferMargin && attempt < 10) {
      const pick = world.marginSparkCells[Math.floor(Math.random() * world.marginSparkCells.length)];
      idx = pick.idx;
      col = pick.col;
      row = pick.row;
    } else {
      col = clamp(Math.floor(randRange(1, Math.max(2, world.grid.cols - 1))), 1, Math.max(1, world.grid.cols - 2));
      row = clamp(
        Math.floor(randRange(world.grid.topMinRow, world.grid.bottomMaxRow + 0.99)),
        world.grid.topMinRow,
        world.grid.bottomMaxRow
      );
      idx = row * world.grid.cols + col;
    }

    const cx = world.cellCx[idx];
    const cy = world.cellCy[idx];
    if (isCoveredByAgent(agents, cx, cy)) continue;

    let tooClose = false;
    for (let si = 0; si < world.sparks.length; si += 1) {
      const ex = world.sparks[si];
      if (Math.abs(ex.col - col) + Math.abs(ex.row - row) < 4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const hops = !initialAge && Math.random() < 0.32 ? (Math.random() < 0.45 ? 2 : 1) : 0;
    world.sparks.push({
      idx,
      col,
      row,
      cx,
      cy,
      inkIdx: Math.floor(Math.random() * 5),
      start: now - (initialAge || 0),
      dur: randRange(SPARK_DUR_MIN, SPARK_DUR_MAX),
      peakWash: randRange(0.09, 0.14),
      hopsLeft: hops,
      hopped: false,
    });
    return;
  }
}

function spawnCascadeHop(world, agents, parentSpark, now) {
  if (world.sparks.length >= SPARK_MAX_ACTIVE) return;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let i = dirs.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = dirs[i]; dirs[i] = dirs[j]; dirs[j] = tmp;
  }

  for (let d = 0; d < dirs.length; d += 1) {
    const nc = parentSpark.col + dirs[d][0];
    const nr = parentSpark.row + dirs[d][1];
    if (nc < 1 || nc > world.grid.cols - 2 || nr < world.grid.topMinRow || nr > world.grid.bottomMaxRow) continue;
    if (hasSparkAt(world, nc, nr)) continue;
    const nIdx = nr * world.grid.cols + nc;
    const nCx = world.cellCx[nIdx];
    const nCy = world.cellCy[nIdx];
    if (isCoveredByAgent(agents, nCx, nCy)) continue;

    world.sparks.push({
      idx: nIdx,
      col: nc,
      row: nr,
      cx: nCx,
      cy: nCy,
      inkIdx: parentSpark.inkIdx,
      start: now,
      dur: Math.max(1350, parentSpark.dur * 0.90),
      peakWash: Math.max(0.075, parentSpark.peakWash * 0.86),
      hopsLeft: parentSpark.hopsLeft - 1,
      hopped: false,
    });
    return;
  }
}

export function seedInitialSparks(world, agents, now) {
  world.sparks = [];
  world.cellSparkMask.fill(0);
  const count = world.view.w >= 1200 ? 3 : 2;
  const ages = [460, 820, 1180];
  for (let i = 0; i < count; i += 1) {
    spawnAmbientSpark(world, agents, now, ages[i % ages.length]);
  }
  world.nextSparkAt = now + randRange(SPARK_INTERVAL_MIN, SPARK_INTERVAL_MAX) * getRoomProfile().sparkGapMult;
}

export function updateSparks(world, agents, now) {
  for (let ci = 0; ci < world.sparks.length; ci += 1) {
    const cIdx = world.sparks[ci].idx;
    if (cIdx < world.cellSparkMask.length) world.cellSparkMask[cIdx] = 0;
  }

  for (let i = world.sparks.length - 1; i >= 0; i -= 1) {
    if (now - world.sparks[i].start >= world.sparks[i].dur) {
      world.sparks.splice(i, 1);
    }
  }

  const currentLen = world.sparks.length;
  for (let hi = 0; hi < currentLen; hi += 1) {
    const sp = world.sparks[hi];
    if (sp.hopsLeft > 0 && !sp.hopped && now - sp.start >= SPARK_CASCADE_STAGGER_MS) {
      sp.hopped = true;
      spawnCascadeHop(world, agents, sp, now);
    }
  }

  if (now >= world.nextSparkAt) {
    const profile = getRoomProfile();
    const batch = !profile.outerMarginOnly && Math.random() < 0.42 ? 2 : 1;
    for (let b = 0; b < batch; b += 1) {
      spawnAmbientSpark(world, agents, now, 0);
    }
    world.nextSparkAt = now + randRange(SPARK_INTERVAL_MIN, SPARK_INTERVAL_MAX) * profile.sparkGapMult;
  }

  for (let mi = 0; mi < world.sparks.length; mi += 1) {
    const s = world.sparks[mi];
    const env = sparkEnvelope((now - s.start) / s.dur);
    if (env > 0.14 && s.idx < world.cellSparkMask.length) {
      world.cellSparkMask[s.idx] = 1;
    }
  }
}

// --- Unified Cell Spring Micro-Physics (Dots + Tilting Hatches + Proof Glyphs) ---

export function applyImpulseBurst(world, cx, cy, inkIdx, gMode, radius) {
  const minCol = Math.max(0, Math.floor((cx - radius - world.grid.originX) / CELL));
  const maxCol = Math.min(world.grid.cols - 1, Math.ceil((cx + radius - world.grid.originX) / CELL));
  const minRow = Math.max(0, Math.floor((cy - radius - world.grid.originY) / CELL));
  const maxRow = Math.min(world.grid.rows - 1, Math.ceil((cy + radius - world.grid.originY) / CELL));
  const rSq = radius * radius;

  for (let r = minRow; r <= maxRow; r += 1) {
    const rOff = r * world.grid.cols;
    for (let c = minCol; c <= maxCol; c += 1) {
      const idx = rOff + c;
      const dx = world.cellCx[idx] - cx;
      const dy = world.cellCy[idx] - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq >= rSq) continue;
      const dist = Math.sqrt(dSq);
      const falloff = 1 - dist / radius;
      const fallSq = falloff * falloff;

      if (world.cellKind[idx] === 1 && dist > 0.5) {
        const push = 110 * fallSq;
        world.velX[idx] += (dx / dist) * push;
        world.velY[idx] += (dy / dist) * push;
      } else if (world.cellKind[idx] === 2 || world.cellKind[idx] === 3) {
        const toPt = Math.atan2(-dy, -dx);
        world.angVel[idx] += Math.sin(2 * (toPt - REST_HATCH_ANGLE)) * 5.2 * fallSq;
      }

      if (fallSq * 0.95 > world.warmth[idx]) {
        world.warmth[idx] = fallSq * 0.95;
        world.cellInk[idx] = inkIdx;
      }
      if (dist < radius * 0.58) {
        const gAmp = clamp01(1 - dist / (radius * 0.58)) * 0.92;
        if (gAmp > world.glyphEnergy[idx]) {
          world.glyphEnergy[idx] = gAmp;
          world.glyphMode[idx] = gMode;
        }
      }
    }
  }
}

export function updateCellPhysics(world, agents, dt) {
  const substeps = dt > 0.022 ? 2 : 1;
  const h = dt / substeps;
  const glyphDecay = Math.exp(-dt / GLYPH_DECAY_TAU);
  const warmthBlend = 1 - Math.exp(-dt / WARMTH_TAU);

  const sources = [];
  if (world.pointer.lampW > 0.02) {
    sources.push({
      x: world.pointer.lampX,
      y: world.pointer.lampY,
      strength: world.pointer.lampW,
      dotR: DOT_INTERACT_R,
      hatchR: HATCH_INTERACT_R,
      glyphR: CURSOR_GLYPH_R,
      inkIdx: 0,
      glyphMode: 0,
      speedBoost: Math.min(1.5, 0.7 + world.pointer.speed * 0.0014),
    });
  }
  for (let ai = 0; ai < agents.length; ai += 1) {
    const ag = agents[ai];
    sources.push({
      x: ag.x,
      y: ag.y,
      strength: ag.state === 'move' ? 0.86 : 0.70,
      dotR: 98,
      hatchR: 118,
      glyphR: ag.state === 'move' ? 52 : 0,
      inkIdx: ag.inkIdx,
      glyphMode: ag.glyphMode,
      speedBoost: ag.state === 'move' ? 0.82 : 0.52,
    });
  }

  const nSources = sources.length;
  const maxDefl = 24 * (Math.PI / 180);
  const amb = world.ambient;
  const sunlit = amb.ampScale > 0 ? getSunlitWashes(world) : null;

  for (let idx = 0; idx < world.grid.count; idx += 1) {
    const kind = world.cellKind[idx];
    const cx = world.cellCx[idx];
    const cy = world.cellCy[idx];
    const cw = world.cellWeight[idx];
    const calmScale = 0.45 + 0.55 * cw;

    let tDispX = 0;
    let tDispY = 0;
    let tAng = 0;
    let tWarm = 0;
    let bestInk = world.cellInk[idx];
    let bestInfluence = 0;

    // A1: Gentle sunlit canopy warming on stationary outer-margin dots & hatches (light moves, ink stays bolted)
    if (sunlit && cw >= 0.60 && (kind === 1 || kind === 2 || kind === 3)) {
      for (let wi = 0; wi < sunlit.length; wi += 1) {
        const sw = sunlit[wi];
        const sdx = cx - sw.x;
        const sdy = cy - sw.y;
        const warmR = sw.r * 0.62;
        if (Math.abs(sdx) > warmR || Math.abs(sdy) > warmR) continue;
        const sdSq = sdx * sdx + sdy * sdy;
        if (sdSq < warmR * warmR) {
          const uSun = 1 - Math.sqrt(sdSq) / warmR;
          const sunW = uSun * uSun * 0.24 * amb.ampScale;
          if (sunW > tWarm) {
            tWarm = sunW;
            bestInfluence = sunW;
            bestInk = 4; // Flexoki Ochre Yellow sunlit warmth
          }
        }
      }
    }

    for (let si = 0; si < nSources; si += 1) {
      const src = sources[si];
      const dx = cx - src.x;
      const dy = cy - src.y;
      const maxR = src.hatchR;
      if (Math.abs(dx) > maxR || Math.abs(dy) > maxR) continue;
      const dSq = dx * dx + dy * dy;
      if (dSq >= maxR * maxR) continue;
      const dist = Math.sqrt(dSq);
      const srcStrength = src.strength * calmScale;

      if (kind === 1 && dist < src.dotR) {
        const uDot = 1 - dist / src.dotR;
        const easeDot = uDot * uDot * (3 - 2 * uDot);
        const mag = 7.2 * easeDot * srcStrength * src.speedBoost;
        if (dist > 0.5) {
          tDispX += (dx / dist) * mag;
          tDispY += (dy / dist) * mag;
        }
        const wDot = easeDot * src.strength;
        if (wDot > tWarm) tWarm = wDot;
        if (wDot > bestInfluence) {
          bestInfluence = wDot;
          bestInk = src.inkIdx;
        }
      }

      if ((kind === 2 || kind === 3) && dist < src.hatchR) {
        const uH = 1 - dist / src.hatchR;
        const easeH = uH * uH * (3 - 2 * uH);
        const toSrc = Math.atan2(-dy, -dx);
        const coreTaper = dist / Math.sqrt(dSq + 144);
        tAng += MAX_HATCH_DEFLECT * Math.sin(2 * (toSrc - REST_HATCH_ANGLE)) * coreTaper * easeH * srcStrength;
        const wH = easeH * src.strength;
        if (wH > tWarm) tWarm = wH;
        if (wH > bestInfluence) {
          bestInfluence = wH;
          bestInk = src.inkIdx;
        }
      }

      if (src.glyphR > 0 && dist < src.glyphR) {
        const uG = 1 - dist / src.glyphR;
        const gVal = uG * uG * src.strength * (src.glyphMode === 0 ? 0.94 : 0.40);
        if (gVal > world.glyphEnergy[idx]) {
          world.glyphEnergy[idx] = gVal;
          world.glyphMode[idx] = src.glyphMode;
        }
        if (gVal * 0.9 > tWarm) {
          tWarm = gVal * 0.9;
          if (gVal > bestInfluence) {
            bestInfluence = gVal;
            bestInk = src.inkIdx;
          }
        }
      }
    }

    if (tAng > maxDefl) tAng = maxDefl;
    else if (tAng < -maxDefl) tAng = -maxDefl;

    if (kind === 1) {
      let ox = world.dispX[idx];
      let oy = world.dispY[idx];
      let vx = world.velX[idx];
      let vy = world.velY[idx];
      if (
        Math.abs(ox - tDispX) > 0.015 ||
        Math.abs(oy - tDispY) > 0.015 ||
        Math.abs(vx) > 0.05 ||
        Math.abs(vy) > 0.05
      ) {
        for (let s1 = 0; s1 < substeps; s1 += 1) {
          const ax = DOT_STIFF * (tDispX - ox) - DOT_DAMP * vx;
          const ay = DOT_STIFF * (tDispY - oy) - DOT_DAMP * vy;
          vx += ax * h;
          vy += ay * h;
          ox += vx * h;
          oy += vy * h;
        }
        world.dispX[idx] = ox;
        world.dispY[idx] = oy;
        world.velX[idx] = vx;
        world.velY[idx] = vy;
      } else {
        world.dispX[idx] = tDispX;
        world.dispY[idx] = tDispY;
        world.velX[idx] = 0;
        world.velY[idx] = 0;
      }
    }

    if (kind === 2 || kind === 3) {
      let ang = world.angOff[idx];
      let av = world.angVel[idx];
      if (Math.abs(ang - tAng) > 0.0015 || Math.abs(av) > 0.005) {
        for (let s2 = 0; s2 < substeps; s2 += 1) {
          const aa = ANG_STIFF * (tAng - ang) - ANG_DAMP * av;
          av += aa * h;
          ang += av * h;
        }
        world.angOff[idx] = ang;
        world.angVel[idx] = av;
      } else {
        world.angOff[idx] = tAng;
        world.angVel[idx] = 0;
      }
    }

    world.warmth[idx] += (tWarm - world.warmth[idx]) * warmthBlend;
    if (world.warmth[idx] < 0.002 && tWarm === 0) world.warmth[idx] = 0;
    if (bestInfluence > 0.025) world.cellInk[idx] = bestInk;

    if (world.glyphEnergy[idx] > 0) {
      const nextG = world.glyphEnergy[idx] * glyphDecay - dt * 0.04;
      world.glyphEnergy[idx] = nextG > 0.004 ? nextG : 0;
    }
  }
}
