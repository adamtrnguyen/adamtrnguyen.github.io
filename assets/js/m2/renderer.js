/**
 * M2 Blueprint — Canvas 2D Rendering Pipeline.
 * 100% continuous multiplicative gutterWeight(x) muting (zero center cutouts),
 * offscreen static drafting grid cache, lamps, L1/L2 tiles, A* whisper frontier wave,
 * T1/T3 brackets, I2 sighting ray & export pulse, I4 clamped library margin tick,
 * P1–P4/C4 signature actions, P7 moving swarms, agents with zero-clip labels, Voronoi & cursor loupe.
 */

import {
  AGENT_GLYPHS,
  AGENT_LAMP_R,
  ARRIVAL_PULSE_MS,
  BEACON_MS,
  CELL,
  CENTER_WEIGHT,
  COUNTER_HATCH_ANGLE,
  CURSOR_GLYPHS,
  CURSOR_LAMP_R,
  CURSOR_TRAIL_MS,
  DASH_PATTERN,
  GLYPH_FONT,
  HALF_CELL,
  HATCH_BASE_LEN,
  HATCH_EXTRA_LEN,
  MINI_GLYPH_FONT,
  MINI_HALF,
  MINI_SIZE,
  MINI_TRACE_FADE_MS,
  REST_HATCH_ANGLE,
  SPARK_GLYPHS,
  TAG_FONT,
  TRACE_FADE_MS,
  clamp,
  clamp01,
  easeInOutCubic,
  lerp,
  pad2,
  smoothstep,
  sparkEnvelope,
} from './config.js';
import {
  agentCrossWeight,
  cellCenterX,
  cellCenterY,
  getLiveBlockRect,
  getSunlitWashes,
  gutterWeight,
  isCoveredByAgent,
  isOpenMarginX,
} from './world.js';
import { getAgentById } from './agents.js';

export function createRenderer(canvas, world) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const gridCanvas = document.createElement('canvas');
  const gridCtx = gridCanvas.getContext('2d', { alpha: true });

  if (!ctx) {
    return {
      ok: false,
      rebuildStaticGrid() {},
      render() {},
      destroy() {},
    };
  }

  function snapPx(val) {
    return (Math.round(val * world.view.dpr) + 0.5) / world.view.dpr;
  }

  function measureLabelWidth(text) {
    if (!text) return 0;
    const measured = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : 0;
    const est = text.length * 6.2 + 4;
    return Math.max(measured || 0, est);
  }

  function truncateLabelToWidth(text, maxW) {
    if (!text || maxW <= 12) return '';
    if (measureLabelWidth(text) <= maxW) return text;
    let out = text;
    while (out.length > 3 && measureLabelWidth(`${out}\u2026`) > maxW) {
      out = out.slice(0, -1);
    }
    return out.length > 1 ? `${out.trim()}\u2026` : '';
  }

  function makeGutterStrokeGradient(targetCtx, rgb, baseAlpha) {
    const w = Math.max(1, world.view.w);
    const grad = targetCtx.createLinearGradient(0, 0, w, 0);
    const fL = clamp01(world.gutter.fadeLeft / w);
    const cL = clamp01(world.gutter.clearLeft / w);
    const cR = clamp01(world.gutter.clearRight / w);
    const fR = clamp01(world.gutter.fadeRight / w);

    let lastStop = -1;
    const addStop = (pos, weight) => {
      let p = clamp01(pos);
      if (p < lastStop) p = lastStop;
      lastStop = p;
      grad.addColorStop(p, `rgba(${rgb},${(baseAlpha * weight).toFixed(4)})`);
    };

    const steps = 8;
    addStop(0, 1);
    addStop(fL, 1);
    for (let i = 1; i < steps; i += 1) {
      const u = i / steps;
      addStop(lerp(fL, cL, u), lerp(1, CENTER_WEIGHT, u * u * (3 - 2 * u)));
    }
    addStop(cL, CENTER_WEIGHT);
    addStop(cR, CENTER_WEIGHT);
    for (let j = 1; j < steps; j += 1) {
      const v = j / steps;
      addStop(lerp(cR, fR, v), lerp(CENTER_WEIGHT, 1, v * v * (3 - 2 * v)));
    }
    addStop(fR, 1);
    addStop(1, 1);
    return grad;
  }

  function rebuildStaticGrid(palette) {
    if (!gridCtx) return;
    const { w, h, dpr } = world.view;
    gridCanvas.width = canvas.width;
    gridCanvas.height = canvas.height;
    gridCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gridCtx.clearRect(0, 0, w, h);

    const phys1 = 1 / dpr;
    gridCtx.lineWidth = phys1;
    gridCtx.setLineDash(DASH_PATTERN);
    gridCtx.strokeStyle = makeGutterStrokeGradient(gridCtx, palette.gridRgb, palette.gridAlpha);

    gridCtx.beginPath();
    for (let c = 0; c <= world.grid.cols; c += 1) {
      const sx = snapPx(world.grid.originX + c * CELL);
      gridCtx.moveTo(sx, 0);
      gridCtx.lineTo(sx, h);
    }
    for (let r = 0; r <= world.grid.rows; r += 1) {
      const sy = snapPx(world.grid.originY + r * CELL);
      gridCtx.moveTo(0, sy);
      gridCtx.lineTo(w, sy);
    }
    gridCtx.stroke();
    gridCtx.setLineDash([]);
  }

  function drawSunlitDrifts(palette) {
    const washes = getSunlitWashes(world);
    const amp = world.ambient.ampScale > 0 ? (0.55 + 0.45 * world.ambient.ampScale) : 0.65;
    const baseA = palette.sunlitAlpha * amp;
    if (baseA <= 0.002) return;
    for (let i = 0; i < washes.length; i += 1) {
      const sw = washes[i];
      drawLampWash(sw.x, sw.y, sw.r, palette.sunlitRgb, baseA);
    }
  }

  function drawLampWash(x, y, radius, rgb, alpha) {
    const effAlpha = alpha * gutterWeight(world, x);
    if (effAlpha <= 0.002) return;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, `rgba(${rgb},${effAlpha.toFixed(4)})`);
    grad.addColorStop(0.45, `rgba(${rgb},${(effAlpha * 0.52).toFixed(4)})`);
    grad.addColorStop(0.78, `rgba(${rgb},${(effAlpha * 0.14).toFixed(4)})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function radialGridFalloff(u) {
    if (u >= 1) return 0;
    if (u <= 0.5) return lerp(1, 0.55, u / 0.5);
    return lerp(0.55, 0, (u - 0.5) / 0.5);
  }

  function drawSolidifiedGridPool(x, y, radius, rgb, peakAlpha) {
    if (peakAlpha <= 0.004) return;
    const minC = Math.max(0, Math.floor((x - radius - world.grid.originX) / CELL));
    const maxC = Math.min(world.grid.cols, Math.ceil((x + radius - world.grid.originX) / CELL));
    const minR = Math.max(0, Math.floor((y - radius - world.grid.originY) / CELL));
    const maxR = Math.min(world.grid.rows, Math.ceil((y + radius - world.grid.originY) / CELL));

    const yStart = Math.max(0, y - radius);
    const yEnd = Math.min(world.view.h, y + radius);
    const xStart = Math.max(0, x - radius);
    const xEnd = Math.min(world.view.w, x + radius);

    ctx.setLineDash([]);
    ctx.lineWidth = 1 / world.view.dpr;

    const inPureOuter =
      !world.gutter.active ||
      x + radius <= world.gutter.fadeLeft ||
      x - radius >= world.gutter.fadeRight;
    const inPureCenter =
      world.gutter.active &&
      x - radius >= world.gutter.clearLeft &&
      x + radius <= world.gutter.clearRight;

    if (inPureOuter || inPureCenter) {
      const pA = peakAlpha * (inPureCenter ? CENTER_WEIGHT : 1);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, `rgba(${rgb},${pA.toFixed(4)})`);
      grad.addColorStop(0.50, `rgba(${rgb},${(pA * 0.55).toFixed(4)})`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      ctx.strokeStyle = grad;
      ctx.beginPath();
      for (let c0 = minC; c0 <= maxC; c0 += 1) {
        const sx0 = snapPx(world.grid.originX + c0 * CELL);
        ctx.moveTo(sx0, yStart);
        ctx.lineTo(sx0, yEnd);
      }
      for (let r0 = minR; r0 <= maxR; r0 += 1) {
        const sy0 = snapPx(world.grid.originY + r0 * CELL);
        ctx.moveTo(xStart, sy0);
        ctx.lineTo(xEnd, sy0);
      }
      ctx.stroke();
      return;
    }

    const rSq = radius * radius;
    for (let c = minC; c <= maxC; c += 1) {
      const vx = world.grid.originX + c * CELL;
      const dx = Math.abs(vx - x);
      if (dx >= radius) continue;
      const halfY = Math.sqrt(rSq - dx * dx);
      const ya = Math.max(0, y - halfY);
      const yb = Math.min(world.view.h, y + halfY);
      if (yb <= ya + 0.5) continue;
      const linePeak = peakAlpha * radialGridFalloff(dx / radius) * gutterWeight(world, vx);
      if (linePeak <= 0.004) continue;
      const vGrad = ctx.createLinearGradient(0, ya, 0, yb);
      vGrad.addColorStop(0, `rgba(${rgb},0)`);
      vGrad.addColorStop(0.5, `rgba(${rgb},${linePeak.toFixed(4)})`);
      vGrad.addColorStop(1, `rgba(${rgb},0)`);
      const sx = snapPx(vx);
      ctx.strokeStyle = vGrad;
      ctx.beginPath();
      ctx.moveTo(sx, ya);
      ctx.lineTo(sx, yb);
      ctx.stroke();
    }

    for (let r = minR; r <= maxR; r += 1) {
      const vy = world.grid.originY + r * CELL;
      const dy = Math.abs(vy - y);
      if (dy >= radius) continue;
      const halfX = Math.sqrt(rSq - dy * dy);
      const xa = Math.max(0, x - halfX);
      const xb = Math.min(world.view.w, x + halfX);
      if (xb <= xa + 0.5) continue;
      const hGrad = ctx.createLinearGradient(xa, 0, xb, 0);
      for (let s = 0; s <= 4; s += 1) {
        const t = s / 4;
        const px = lerp(xa, xb, t);
        const dist = Math.hypot(px - x, dy);
        const a = peakAlpha * radialGridFalloff(dist / radius) * gutterWeight(world, px);
        hGrad.addColorStop(t, `rgba(${rgb},${a.toFixed(4)})`);
      }
      const sy = snapPx(vy);
      ctx.strokeStyle = hGrad;
      ctx.beginPath();
      ctx.moveTo(xa, sy);
      ctx.lineTo(xb, sy);
      ctx.stroke();
    }
  }

  function drawWeightedHorizontalRails(cx, sy0, sy1, railR, rgb, baseAlpha) {
    const xA = Math.max(0, cx - railR);
    const xB = Math.min(world.view.w, cx + railR);
    if (xB <= xA + 1) return;

    const grad = ctx.createLinearGradient(xA, 0, xB, 0);
    const samples = 10;
    for (let i = 0; i <= samples; i += 1) {
      const t = i / samples;
      const px = lerp(xA, xB, t);
      const u = clamp01(Math.abs(px - cx) / railR);
      const radF = u <= 0.14
        ? lerp(1, 0.85, u / 0.14)
        : u <= 0.50
          ? lerp(0.85, 0.32, (u - 0.14) / 0.36)
          : lerp(0.32, 0, (u - 0.50) / 0.50);
      const a = baseAlpha * radF * gutterWeight(world, px);
      grad.addColorStop(t, `rgba(${rgb},${a.toFixed(4)})`);
    }
    ctx.strokeStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xA, sy0);
    ctx.lineTo(xB, sy0);
    ctx.moveTo(xA, sy1);
    ctx.lineTo(xB, sy1);
    ctx.stroke();
  }

  function drawWeightedVerticalRails(sx0, sx1, cy, railR, rgb, baseAlpha, gw) {
    const yA = Math.max(0, cy - railR);
    const yB = Math.min(world.view.h, cy + railR);
    if (yB <= yA + 1) return;

    const peak = baseAlpha * gw;
    const grad = ctx.createLinearGradient(0, yA, 0, yB);
    const midT = clamp01((cy - yA) / Math.max(1, yB - yA));
    grad.addColorStop(0, `rgba(${rgb},0)`);
    grad.addColorStop(clamp01(midT * 0.5), `rgba(${rgb},${(peak * 0.32).toFixed(4)})`);
    grad.addColorStop(midT, `rgba(${rgb},${peak.toFixed(4)})`);
    grad.addColorStop(clamp01(lerp(midT, 1, 0.5)), `rgba(${rgb},${(peak * 0.32).toFixed(4)})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);

    ctx.strokeStyle = grad;
    ctx.beginPath();
    ctx.moveTo(sx0, yA);
    ctx.lineTo(sx0, yB);
    ctx.moveTo(sx1, yA);
    ctx.lineTo(sx1, yB);
    ctx.stroke();
  }

  function drawVoronoiOverlay(palette, agents, uiState) {
    if (!uiState.inspectorOpen || !uiState.voronoiEnabled || agents.length < 2) return;
    const { w, h, dpr } = world.view;
    const n = agents.length;

    ctx.save();
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1 / dpr;
    ctx.strokeStyle = makeGutterStrokeGradient(ctx, palette.gridRgb, palette.voronoiAlpha);
    ctx.beginPath();

    for (let i = 0; i < n; i += 1) {
      const ax = agents[i].x;
      const ay = agents[i].y;
      const aSq = ax * ax + ay * ay;
      for (let j = i + 1; j < n; j += 1) {
        const bx = agents[j].x;
        const by = agents[j].y;
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;

        const mx = (ax + bx) * 0.5;
        const my = (ay + by) * 0.5;
        const dirX = -dy / len;
        const dirY = dx / len;
        let tMin = -4000;
        let tMax = 4000;

        const clipHalfPlane = (nx, ny, rhs) => {
          const a = nx * dirX + ny * dirY;
          const b = rhs - (nx * mx + ny * my);
          if (Math.abs(a) < 1e-7) {
            if (b < 0) tMin = tMax + 1;
            return;
          }
          const t = b / a;
          if (a > 0) {
            if (t < tMax) tMax = t;
          } else if (t > tMin) {
            tMin = t;
          }
        };

        clipHalfPlane(-1, 0, 0);
        clipHalfPlane(1, 0, w);
        clipHalfPlane(0, -1, 0);
        clipHalfPlane(0, 1, h);

        for (let k = 0; k < n && tMin < tMax; k += 1) {
          if (k === i || k === j) continue;
          const cx = agents[k].x;
          const cy = agents[k].y;
          const cSq = cx * cx + cy * cy;
          clipHalfPlane(cx - ax, cy - ay, (cSq - aSq) * 0.5);
        }

        if (tMin < tMax) {
          ctx.moveTo(mx + tMin * dirX, my + tMin * dirY);
          ctx.lineTo(mx + tMax * dirX, my + tMax * dirY);
        }
      }
    }

    ctx.stroke();
    ctx.restore();
  }

  function drawFrontierWaves(palette, now) {
    if (!world.frontierWaves.length) return;
    const phys1 = 1 / world.view.dpr;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = phys1;

    for (let wi = 0; wi < world.frontierWaves.length; wi += 1) {
      const w = world.frontierWaves[wi];
      const p = (now - w.start) / Math.max(1, w.dur);
      if (p <= 0 || p >= 1) continue;
      const ink = palette.inks[w.inkIdx] || palette.inks[0];
      const globalFade = p > 0.65 ? 1 - (p - 0.65) / 0.35 : 1;

      for (let ci = 0; ci < w.cells.length; ci += 1) {
        const cell = w.cells[ci];
        const lead = p * 1.15 - cell.u;
        if (lead <= 0 || lead > 0.65) continue;
        const localEnv = Math.sin(clamp01(lead / 0.65) * Math.PI) * globalFade;
        const gw = cell.idx < world.cellWeight.length ? world.cellWeight[cell.idx] : 1;
        const fillA = 0.055 * localEnv * gw;
        if (fillA <= 0.002) continue;

        const x0 = world.grid.originX + cell.col * CELL;
        const y0 = world.grid.originY + cell.row * CELL;
        ctx.fillStyle = `rgba(${ink.rgb},${fillA.toFixed(4)})`;
        ctx.fillRect(x0, y0, CELL, CELL);
        ctx.strokeStyle = `rgba(${ink.rgb},${(0.09 * localEnv * gw).toFixed(4)})`;
        ctx.strokeRect(snapPx(x0), snapPx(y0), CELL, CELL);
      }
    }
    ctx.restore();
  }

  function drawSparks(palette, now) {
    if (!world.sparks.length) return;
    const phys1 = 1 / world.view.dpr;
    ctx.setLineDash([]);
    ctx.lineWidth = phys1;
    ctx.font = GLYPH_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < world.sparks.length; i += 1) {
      const s = world.sparks[i];
      const p = (now - s.start) / s.dur;
      const env = sparkEnvelope(p);
      if (env <= 0.01) continue;

      const gw = world.cellWeight[s.idx];
      const ink = palette.inks[s.inkIdx];
      const x0 = world.grid.originX + s.col * CELL;
      const y0 = world.grid.originY + s.row * CELL;

      ctx.fillStyle = `rgba(${ink.rgb},${(s.peakWash * env * gw).toFixed(4)})`;
      ctx.fillRect(x0, y0, CELL, CELL);

      const borderA = Math.min(0.28, s.peakWash * palette.sparkBorderMult) * env * gw;
      ctx.strokeStyle = `rgba(${ink.rgb},${borderA.toFixed(4)})`;
      ctx.strokeRect(snapPx(x0), snapPx(y0), CELL, CELL);

      const gIdx = env >= 0.68 ? 2 : env >= 0.34 ? 1 : 0;
      const glyphA = lerp(0.16, palette.sparkGlyphPeak, env) * gw;
      ctx.fillStyle = `rgba(${ink.rgb},${glyphA.toFixed(4)})`;
      ctx.fillText(SPARK_GLYPHS[gIdx], s.cx, s.cy);
    }
  }

  // A2: 100% stationary bolted lattice with subtle ~12s in-place opacity breathing (zero spatial wobble!)
  function drawFieldCells(palette, agents) {
    const dRest = palette.dotRest;
    const hRest = palette.hatchRest;
    const dBaseA = palette.dotBaseAlpha;
    const hBaseA = palette.hatchBaseAlpha;
    const cols = world.grid.cols;
    const rows = world.grid.rows;
    const t = world.ambient.t;
    const ampScale = world.ambient.ampScale;
    const restHx = Math.cos(REST_HATCH_ANGLE) * (HATCH_BASE_LEN * 0.5);
    const restHy = Math.sin(REST_HATCH_ANGLE) * (HATCH_BASE_LEN * 0.5);
    const cntHx = Math.cos(COUNTER_HATCH_ANGLE) * (HATCH_BASE_LEN * 0.5);
    const cntHy = Math.sin(COUNTER_HATCH_ANGLE) * (HATCH_BASE_LEN * 0.5);
    const weightSpan = Math.max(1e-4, 1 - CENTER_WEIGHT);

    const energized = [];
    const BUCKETS = 8;
    const B_MIN = 0.15;
    const B_SPAN = 1.08;
    const dotBuckets = Array.from({ length: BUCKETS }, () => []);
    const hatchBuckets = Array.from({ length: BUCKETS }, () => []);

    for (let r = 0; r < rows; r += 1) {
      const rOff = r * cols;
      for (let c = 0; c < cols; c += 1) {
        const idx = rOff + c;
        if (world.cellSparkMask[idx] || world.cellL1Mask[idx]) continue;
        const k = world.cellKind[idx];
        if (k === 0 && world.glyphEnergy[idx] <= 0.14) continue;

        const cx = world.cellCx[idx];
        const cy = world.cellCy[idx];
        if (isCoveredByAgent(agents, cx, cy)) continue;

        if (
          world.glyphEnergy[idx] > 0.14 ||
          world.warmth[idx] > 0.025 ||
          Math.abs(world.dispX[idx]) > 0.08 ||
          Math.abs(world.dispY[idx]) > 0.08 ||
          Math.abs(world.angOff[idx]) > 0.005
        ) {
          energized.push(idx);
          continue;
        }

        const cw = world.colWeight[c];
        const centerDamp = lerp(0.35, 1.0, clamp01((cw - CENTER_WEIGHT) / weightSpan));
        const breath = ampScale > 0
          ? (0.65 * Math.sin(c * 0.19 + r * 0.13 - t * 0.52) + 0.35 * Math.sin(c * 0.11 - r * 0.16 + t * 0.34)) * ampScale
          : 0;
        const effW = cw * (1 + breath * 0.20 * centerDamp);
        const bIdx = clamp(Math.floor(((effW - B_MIN) / B_SPAN) * BUCKETS), 0, BUCKETS - 1);

        if (k === 1) {
          const baseRad = world.cellBaseR[idx] >= 0.8 ? world.cellBaseR[idx] : 1.35;
          dotBuckets[bIdx].push(cx, cy, baseRad);
        } else if (k === 2 || k === 3) {
          hatchBuckets[bIdx].push(cx - restHx, cy - restHy, cx + restHx, cy + restHy);
          if (k === 3) {
            hatchBuckets[bIdx].push(cx - cntHx, cy - cntHy, cx + cntHx, cy + cntHy);
          }
        }
      }
    }

    for (let bi = 0; bi < BUCKETS; bi += 1) {
      const arr = dotBuckets[bi];
      if (!arr.length) continue;
      const bucketW = B_MIN + ((bi + 0.5) / BUCKETS) * B_SPAN;
      ctx.fillStyle = `rgba(${dRest[0]},${dRest[1]},${dRest[2]},${Math.min(1, dBaseA * bucketW).toFixed(4)})`;
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 3) {
        const dxp = arr[i];
        const dyp = arr[i + 1];
        const dr = arr[i + 2];
        ctx.moveTo(dxp + dr, dyp);
        ctx.arc(dxp, dyp, dr, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';

    for (let hi = 0; hi < BUCKETS; hi += 1) {
      const hArr = hatchBuckets[hi];
      if (!hArr.length) continue;
      const bucketW = B_MIN + ((hi + 0.5) / BUCKETS) * B_SPAN;
      ctx.strokeStyle = `rgba(${hRest[0]},${hRest[1]},${hRest[2]},${Math.min(1, hBaseA * bucketW).toFixed(4)})`;
      ctx.beginPath();
      for (let i = 0; i < hArr.length; i += 4) {
        ctx.moveTo(hArr[i], hArr[i + 1]);
        ctx.lineTo(hArr[i + 2], hArr[i + 3]);
      }
      ctx.stroke();
    }

    if (!energized.length) return;

    ctx.font = GLYPH_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let k = 0; k < energized.length; k += 1) {
      const idx2 = energized[k];
      const r2 = Math.floor(idx2 / cols);
      const c2 = idx2 - r2 * cols;
      const cx2 = world.cellCx[idx2];
      const cy2 = world.cellCy[idx2];
      const gw = world.cellWeight[idx2];
      const centerDamp = lerp(0.35, 1.0, clamp01((gw - CENTER_WEIGHT) / weightSpan));
      const breath = ampScale > 0
        ? (0.65 * Math.sin(c2 * 0.19 + r2 * 0.13 - t * 0.52) + 0.35 * Math.sin(c2 * 0.11 - r2 * 0.16 + t * 0.34)) * ampScale
        : 0;
      const wm2 = clamp01(world.warmth[idx2]);
      const gE2 = clamp01(world.glyphEnergy[idx2]);
      const accent = (palette.inks[world.cellInk[idx2]] || palette.inks[0]).arr;
      const knd = world.cellKind[idx2];

      if (gE2 > 0.14) {
        const gM = world.glyphMode[idx2];
        const gSet = gM === 0 ? CURSOR_GLYPHS : AGENT_GLYPHS;
        const gIdx = gE2 >= 0.72 ? 3 : gE2 >= 0.46 ? 2 : gE2 >= 0.25 ? 1 : 0;

        let gr;
        let gg;
        let gb;
        if (gM >= 1) {
          const gInk = (palette.inks[gM - 1] || palette.inks[0]).arr;
          const blendG = Math.pow(gE2, 0.75);
          gr = Math.round(lerp(dRest[0], gInk[0], blendG));
          gg = Math.round(lerp(dRest[1], gInk[1], blendG));
          gb = Math.round(lerp(dRest[2], gInk[2], blendG));
        } else if (gE2 <= 0.5) {
          const t1 = gE2 / 0.5;
          gr = Math.round(lerp(dRest[0], palette.ochre[0], t1));
          gg = Math.round(lerp(dRest[1], palette.ochre[1], t1));
          gb = Math.round(lerp(dRest[2], palette.ochre[2], t1));
        } else {
          const t2 = (gE2 - 0.5) / 0.5;
          gr = Math.round(lerp(palette.ochre[0], palette.terra[0], t2));
          gg = Math.round(lerp(palette.ochre[1], palette.terra[1], t2));
          gb = Math.round(lerp(palette.ochre[2], palette.terra[2], t2));
        }

        const gAlpha = lerp(0.24, palette.glyphPeakAlpha, Math.pow(gE2, 0.72)) * gw;
        ctx.fillStyle = `rgba(${gr},${gg},${gb},${gAlpha.toFixed(4)})`;
        ctx.fillText(gSet[gIdx], cx2 + world.dispX[idx2] * 0.25, cy2 + world.dispY[idx2] * 0.25);
        continue;
      }

      if (knd === 1) {
        const cr = Math.round(lerp(dRest[0], accent[0], Math.pow(wm2, 0.8)));
        const cg = Math.round(lerp(dRest[1], accent[1], Math.pow(wm2, 0.8)));
        const cb = Math.round(lerp(dRest[2], accent[2], Math.pow(wm2, 0.8)));
        const alphaD = clamp01(lerp(dBaseA, 0.72, wm2) * (1 + breath * 0.20 * centerDamp)) * gw;
        const rad2 = (world.cellBaseR[idx2] >= 0.8 ? world.cellBaseR[idx2] : 1.35) + 0.55 * wm2;
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${alphaD.toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(cx2 + world.dispX[idx2], cy2 + world.dispY[idx2], rad2, 0, Math.PI * 2);
        ctx.fill();
      } else if (knd === 2 || knd === 3) {
        const hr = Math.round(lerp(hRest[0], accent[0], Math.pow(wm2, 0.82)));
        const hg = Math.round(lerp(hRest[1], accent[1], Math.pow(wm2, 0.82)));
        const hb = Math.round(lerp(hRest[2], accent[2], Math.pow(wm2, 0.82)));
        const alphaH = clamp01(lerp(hBaseA, 0.76, wm2) * (1 + breath * 0.20 * centerDamp)) * gw;
        const ang2 = REST_HATCH_ANGLE + world.angOff[idx2];
        const halfL = (HATCH_BASE_LEN + HATCH_EXTRA_LEN * wm2) * 0.5;
        const dxh = Math.cos(ang2) * halfL;
        const dyh = Math.sin(ang2) * halfL;

        ctx.lineWidth = 1 + 0.3 * wm2;
        ctx.strokeStyle = `rgba(${hr},${hg},${hb},${alphaH.toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(cx2 - dxh, cy2 - dyh);
        ctx.lineTo(cx2 + dxh, cy2 + dyh);
        if (knd === 3) {
          const angC = COUNTER_HATCH_ANGLE + world.angOff[idx2];
          const dxc = Math.cos(angC) * halfL;
          const dyc = Math.sin(angC) * halfL;
          ctx.moveTo(cx2 - dxc, cy2 - dyc);
          ctx.lineTo(cx2 + dxc, cy2 + dyc);
        }
        ctx.stroke();
      }
    }
  }

  function drawL1Flips(palette, agents, now) {
    if (!world.l1Flips.length) return;
    const dRest = palette.dotRest;
    const hRest = palette.hatchRest;
    const halfL = HATCH_BASE_LEN * 0.5;
    const dx1 = Math.cos(REST_HATCH_ANGLE) * halfL;
    const dy1 = Math.sin(REST_HATCH_ANGLE) * halfL;
    const dx2 = Math.cos(COUNTER_HATCH_ANGLE) * halfL;
    const dy2 = Math.sin(COUNTER_HATCH_ANGLE) * halfL;

    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';

    const drawGlyphKind = (kind, cx, cy, alpha, rad) => {
      if (alpha <= 0.006 || kind === 0) return;
      if (kind === 1) {
        ctx.fillStyle = `rgba(${dRest[0]},${dRest[1]},${dRest[2]},${alpha.toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, rad || 1.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 2) {
        ctx.strokeStyle = `rgba(${hRest[0]},${hRest[1]},${hRest[2]},${alpha.toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(cx - dx1, cy - dy1);
        ctx.lineTo(cx + dx1, cy + dy1);
        ctx.stroke();
      } else if (kind === 3) {
        ctx.strokeStyle = `rgba(${hRest[0]},${hRest[1]},${hRest[2]},${alpha.toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(cx - dx1, cy - dy1); ctx.lineTo(cx + dx1, cy + dy1);
        ctx.moveTo(cx - dx2, cy - dy2); ctx.lineTo(cx + dx2, cy + dy2);
        ctx.stroke();
      }
    };

    for (let i = 0; i < world.l1Flips.length; i += 1) {
      const f = world.l1Flips[i];
      const elapsed = now - f.start;
      if (elapsed < 0 || elapsed >= f.ttl) continue;
      const cx = world.cellCx[f.idx];
      const cy = world.cellCy[f.idx];
      if (isCoveredByAgent(agents, cx, cy) || world.cellSparkMask[f.idx]) continue;

      const gw = world.cellWeight[f.idx];
      let blend;
      if (elapsed < 600) blend = smoothstep(0, 600, elapsed);
      else if (elapsed > f.ttl - 1400) blend = 1 - smoothstep(f.ttl - 1400, f.ttl, elapsed);
      else blend = 1;

      const baseAlpha = 0.28 * gw;
      const rad = world.cellBaseR[f.idx] >= 0.8 ? world.cellBaseR[f.idx] : 1.35;
      drawGlyphKind(f.fromKind, cx, cy, baseAlpha * (1 - blend), rad);
      drawGlyphKind(f.toKind, cx, cy, baseAlpha * blend, rad);
    }
    ctx.restore();
  }

  function drawSectionBracketAndLeader(rect, agent, rgb, alpha, washA, dashA, cornerA, railA) {
    if (alpha <= 0.01) return;
    const phys1 = 1 / world.view.dpr;
    const x0 = rect.left;
    const y0 = rect.top;
    const x1 = rect.right;
    const y1 = rect.bottom;
    const sx0 = snapPx(x0);
    const sy0 = snapPx(y0);
    const sx1 = snapPx(x1);
    const sy1 = snapPx(y1);

    ctx.save();
    ctx.fillStyle = `rgba(${rgb},${(washA * alpha).toFixed(4)})`;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

    ctx.setLineDash([2, 4]);
    ctx.lineWidth = phys1;
    ctx.strokeStyle = `rgba(${rgb},${(dashA * alpha).toFixed(4)})`;
    ctx.strokeRect(sx0, sy0, x1 - x0, y1 - y0);
    ctx.setLineDash([]);

    const cLen = Math.min(10, (x1 - x0) * 0.2, (y1 - y0) * 0.35);
    ctx.strokeStyle = `rgba(${rgb},${(cornerA * alpha).toFixed(4)})`;
    ctx.lineWidth = Math.max(1, phys1);
    ctx.beginPath();
    ctx.moveTo(sx0, sy0 + cLen); ctx.lineTo(sx0, sy0); ctx.lineTo(sx0 + cLen, sy0);
    ctx.moveTo(sx1 - cLen, sy0); ctx.lineTo(sx1, sy0); ctx.lineTo(sx1, sy0 + cLen);
    ctx.moveTo(sx0, sy1 - cLen); ctx.lineTo(sx0, sy1); ctx.lineTo(sx0 + cLen, sy1);
    ctx.moveTo(sx1 - cLen, sy1); ctx.lineTo(sx1, sy1); ctx.lineTo(sx1, sy1 - cLen);
    ctx.stroke();

    if (agent) {
      const onLeft = agent.x < (x0 + x1) * 0.5;
      const edgeX = onLeft ? x0 : x1;
      const edgeY = clamp(agent.y, y0 + 10, y1 - 10);
      const agentEdgeX = onLeft ? agent.x + HALF_CELL : agent.x - HALF_CELL;

      ctx.lineWidth = phys1;
      ctx.strokeStyle = `rgba(${rgb},${(railA * alpha).toFixed(4)})`;
      ctx.beginPath();
      if (Math.abs(agent.y - edgeY) <= 4) {
        ctx.moveTo(snapPx(agentEdgeX), snapPx(edgeY));
        ctx.lineTo(snapPx(edgeX), snapPx(edgeY));
      } else {
        const elbowX = lerp(agentEdgeX, edgeX, 0.55);
        ctx.moveTo(snapPx(agentEdgeX), snapPx(agent.y));
        ctx.lineTo(snapPx(elbowX), snapPx(agent.y));
        ctx.lineTo(snapPx(elbowX), snapPx(edgeY));
        ctx.lineTo(snapPx(edgeX), snapPx(edgeY));
      }
      ctx.stroke();

      ctx.fillStyle = `rgba(${rgb},${(cornerA * 1.1 * alpha).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(edgeX, edgeY, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHoverHighlight(palette, agState) {
    const hs = world.hoverState;
    if (hs.alpha <= 0.01 || !hs.hasRect) return;
    const agent = hs.agentId >= 0 ? getAgentById(agState, hs.agentId) : null;
    const ink = agent ? (palette.inks[agent.inkIdx] || palette.inks[0]) : palette.inks[0];
    drawSectionBracketAndLeader(
      hs.rect,
      agent,
      ink.rgb,
      hs.alpha,
      palette.hoverWashAlpha,
      palette.hoverDashAlpha,
      palette.hoverCornerAlpha,
      palette.hoverRailAlpha
    );
  }

  // I4: Library/Project cross-link tick on /library/ (clamped inside viewport, zero clip)
  function drawLibraryCrossLinkTick(palette) {
    const lt = world.libraryTick;
    if (lt.alpha <= 0.01 || !lt.label) return;
    const r = lt.rect;
    if (r.bottom < 16 || r.top > world.view.h - 16) return;

    const phys1 = 1 / world.view.dpr;
    const ink = palette.inks[lt.inkIdx] || palette.inks[2] || palette.inks[0];
    const a = lt.alpha;
    const yMid = clamp(r.top + Math.min((r.bottom - r.top) * 0.30, 16), 22, world.view.h - 22);
    const sy = snapPx(yMid);

    const rightRoom = world.view.w - (r.right + 12) - 12;
    const leftRoom = r.left - 12 - 12;
    let side = lt.side;
    if (side === 'right' && rightRoom < 72 && leftRoom > rightRoom) side = 'left';
    if (side === 'left' && leftRoom < 72 && rightRoom > leftRoom) side = 'right';
    const availRoom = side === 'right' ? rightRoom : leftRoom;
    if (availRoom < 48) return;

    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = phys1;
    ctx.font = TAG_FONT;

    const tickLen = Math.min(20, Math.max(10, availRoom * 0.16));
    const xStart = side === 'right' ? Math.min(world.view.w - 30, r.right + 10) : Math.max(30, r.left - 10);
    const xEnd = side === 'right' ? xStart + tickLen : xStart - tickLen;
    const textX = side === 'right' ? xEnd + 6 : xEnd - 6;
    const maxTextW = side === 'right' ? world.view.w - 12 - textX : textX - 12;
    if (maxTextW < 34) {
      ctx.restore();
      return;
    }

    const primaryText = truncateLabelToWidth(lt.label, maxTextW);
    if (!primaryText) {
      ctx.restore();
      return;
    }

    ctx.strokeStyle = `rgba(${ink.rgb},${(0.52 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.moveTo(snapPx(xStart), sy);
    ctx.lineTo(snapPx(xEnd), sy);
    ctx.moveTo(snapPx(xEnd), sy - 3);
    ctx.lineTo(snapPx(xEnd), sy + 3);
    ctx.stroke();

    ctx.fillStyle = `rgba(${ink.rgb},${(0.64 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.arc(xStart, yMid, 1.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = side === 'right' ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(${ink.rgb},${(palette.agentTagAlpha * 0.96 * a).toFixed(4)})`;
    ctx.fillText(primaryText, textX, yMid);

    if (lt.subLabel && yMid + 14 < world.view.h - 12) {
      const subText = truncateLabelToWidth(lt.subLabel, maxTextW);
      if (subText) {
        ctx.fillStyle = `rgba(${ink.rgb},${(palette.agentTagAlpha * 0.68 * a).toFixed(4)})`;
        ctx.fillText(subText, textX, yMid + 12);
      }
    }
    ctx.restore();
  }

  // I2: ag·3 Blue calm 1px sighting hairline to hovered .cite-ref
  function drawCiteSighting(palette, agState) {
    const cs = agState.citeSight;
    if (cs.alpha <= 0.01) return;
    const ag = getAgentById(agState, cs.agentId) || getAgentById(agState, 2) || agState.agents[0];
    if (!ag) return;

    const r = cs.rect;
    if (r.width <= 0 && r.height <= 0) return;

    const phys1 = 1 / world.view.dpr;
    const ink = palette.inks[ag.inkIdx] || palette.inks[2] || palette.inks[0];
    const a = cs.alpha;
    const agOnLeft = ag.x < (r.left + r.right) * 0.5;
    const startX = agOnLeft ? ag.x + HALF_CELL : ag.x - HALF_CELL;
    const startY = ag.y;
    const targetX = clamp(agOnLeft ? r.left - 4 : r.right + 4, 8, world.view.w - 8);
    const targetY = clamp((r.top + r.bottom) * 0.5, 10, world.view.h - 10);
    const elbowX = agOnLeft
      ? clamp(world.gutter.clearLeft - 10, startX + 8, targetX)
      : clamp(world.gutter.clearRight + 10, targetX, startX - 8);

    ctx.save();
    ctx.lineWidth = phys1;
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(${ink.rgb},${(0.50 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.moveTo(snapPx(startX), snapPx(startY));
    ctx.lineTo(snapPx(elbowX), snapPx(startY));
    ctx.lineTo(snapPx(elbowX), snapPx(targetY));
    ctx.stroke();

    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = `rgba(${ink.rgb},${(0.30 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.moveTo(snapPx(elbowX), snapPx(targetY));
    ctx.lineTo(snapPx(targetX), snapPx(targetY));
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(${ink.rgb},${(0.62 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.arc(targetX, targetY, 1.8, 0, Math.PI * 2);
    ctx.fill();

    const tickDir = agOnLeft ? 1 : -1;
    ctx.strokeStyle = `rgba(${ink.rgb},${(0.46 * a).toFixed(4)})`;
    ctx.beginPath();
    ctx.moveTo(snapPx(targetX + tickDir * 3), snapPx(targetY - 4));
    ctx.lineTo(snapPx(targetX), snapPx(targetY - 4));
    ctx.lineTo(snapPx(targetX), snapPx(targetY + 4));
    ctx.lineTo(snapPx(targetX + tickDir * 3), snapPx(targetY + 4));
    ctx.stroke();
    ctx.restore();
  }

  // I2: Outward 1px Flexoki hairline pulse from .page edge on md-copy ("export ✓", ~480ms)
  function drawExportPulse(palette, agState, now) {
    const ep = agState.exportPulse;
    if (!ep.active) return;
    const p = (now - ep.start) / Math.max(1, ep.dur);
    if (p >= 1) {
      ep.active = false;
      return;
    }
    if (p < 0) return;

    const ease = 1 - Math.pow(1 - p, 2.6);
    const fade = Math.sin(Math.min(1, p) * Math.PI);
    if (fade <= 0.01) return;

    const phys1 = 1 / world.view.dpr;
    const ink = palette.inks[1] || palette.inks[0];
    const pad = 2 + ease * 14;
    const r = ep.rect;
    const lx = clamp(r.left - pad, 8, world.view.w - 20);
    const rx = clamp(r.right + pad, 20, world.view.w - 8);
    const ty = clamp(r.top, 20, world.view.h - 48);
    const by = clamp(r.bottom, ty + 24, world.view.h - 16);
    const arm = 18;

    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = phys1;
    ctx.strokeStyle = `rgba(${ink.rgb},${(0.52 * fade).toFixed(4)})`;

    ctx.beginPath();
    ctx.moveTo(snapPx(lx + arm), snapPx(ty));
    ctx.lineTo(snapPx(lx), snapPx(ty));
    ctx.lineTo(snapPx(lx), snapPx(by));
    ctx.lineTo(snapPx(lx + arm), snapPx(by));

    ctx.moveTo(snapPx(rx - arm), snapPx(ty));
    ctx.lineTo(snapPx(rx), snapPx(ty));
    ctx.lineTo(snapPx(rx), snapPx(by));
    ctx.lineTo(snapPx(rx - arm), snapPx(by));
    ctx.stroke();

    ctx.font = TAG_FONT;
    const tag = 'export \u2713';
    const tw = measureLabelWidth(tag);
    const alignRight = rx + 6 + tw > world.view.w - 10;
    const tagX = alignRight ? Math.min(world.view.w - 10, rx - 4) : rx + 6;
    ctx.textAlign = alignRight ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = `rgba(${ink.rgb},${(0.78 * fade).toFixed(4)})`;
    ctx.fillText(tag, tagX, ty + 2);
    ctx.restore();
  }

  function drawMemoryPins(palette, agState) {
    if (!agState.memoryPins.length) return;
    const epochNow = Date.now();
    const phys1 = 1 / world.view.dpr;

    ctx.save();
    ctx.lineWidth = phys1;
    for (let i = 0; i < agState.memoryPins.length; i += 1) {
      const pin = agState.memoryPins[i];
      const rem = pin.expiresAt - epochNow;
      if (rem <= 0) continue;
      const age = Math.max(0, epochNow - pin.createdAt);
      const fadeIn = clamp01(age / 350);
      const fadeOut = clamp01(rem / 2200);
      const px = cellCenterX(world, pin.col);
      const py = cellCenterY(world, pin.row);
      const gw = gutterWeight(world, px);
      const a = 0.62 * fadeIn * fadeOut * gw;
      if (a <= 0.015) continue;

      const rgb = (palette.inks[pin.targetAgentId] || palette.inks[1]).rgb;
      const r = 4.4;
      ctx.fillStyle = `rgba(${rgb},${(0.075 * fadeIn * fadeOut * gw).toFixed(4)})`;
      ctx.fillRect(px - HALF_CELL, py - HALF_CELL, CELL, CELL);

      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${rgb},${a.toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.stroke();

      if (pin.claimedBy >= 0) {
        ctx.setLineDash([1.5, 2.5]);
        ctx.strokeStyle = `rgba(${rgb},${(0.55 * fadeOut * gw).toFixed(4)})`;
        ctx.strokeRect(snapPx(px - HALF_CELL + 2), snapPx(py - HALF_CELL + 2), CELL - 4, CELL - 4);
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  function drawActiveSpecial(palette, agState, now) {
    const sp = agState.activeSpecial;
    if (!sp) return;
    const phys1 = 1 / world.view.dpr;
    const rgb = (palette.inks[sp.inkIdx] || palette.inks[0]).rgb;

    if (sp.type === 'T1') {
      if (sp.phase !== 'inspect') return;
      const tAg = getAgentById(agState, sp.agentId);
      const liveR = getLiveBlockRect(world, sp.blockEl);
      if (!tAg || !liveR) return;
      const inspP = clamp01((now - sp.inspectStart) / Math.max(1, sp.holdDur));
      let env = inspP < 0.12 ? smoothstep(0, 0.12, inspP) : inspP > 0.86 ? 1 - smoothstep(0.86, 1, inspP) : 1;
      if (world.hoverState.activeBlock && world.hoverState.activeBlock.el === sp.blockEl) {
        env *= 1 - world.hoverState.alpha;
      }
      drawSectionBracketAndLeader(
        liveR,
        tAg,
        rgb,
        env,
        palette.inspectWashAlpha,
        palette.inspectDashAlpha,
        palette.inspectCornerAlpha,
        palette.inspectRailAlpha
      );
      return;
    }

    if (sp.type === 'C4') {
      if (sp.phase !== 'sync') return;
      const lAg = getAgentById(agState, sp.agentId);
      const rAg = getAgentById(agState, sp.peerId);
      if (!lAg || !rAg) return;
      const syncP = clamp01((now - sp.syncStart) / Math.max(1, sp.syncDur));
      const sEnv = syncP < 0.14 ? smoothstep(0, 0.14, syncP) : syncP > 0.88 ? 1 - smoothstep(0.88, 1, syncP) : 1;
      const xA = lAg.x + HALF_CELL;
      const xB = rAg.x - HALF_CELL;
      const yChord = cellCenterY(world, sp.chordRow);
      const syChord = snapPx(yChord);
      const lRgb = (palette.inks[sp.inkIdx] || palette.inks[0]).rgb;
      const rRgb = (palette.inks[sp.peerInkIdx] || palette.inks[1]).rgb;

      ctx.save();
      ctx.lineWidth = phys1;
      ctx.setLineDash([2, 3]);
      const cGrad = ctx.createLinearGradient(xA, 0, xB, 0);
      cGrad.addColorStop(0, `rgba(${lRgb},${(0.46 * sEnv).toFixed(4)})`);
      cGrad.addColorStop(0.28, `rgba(${lRgb},${(0.24 * sEnv).toFixed(4)})`);
      cGrad.addColorStop(0.50, `rgba(${palette.gridRgb},${(0.28 * sEnv).toFixed(4)})`);
      cGrad.addColorStop(0.72, `rgba(${rRgb},${(0.24 * sEnv).toFixed(4)})`);
      cGrad.addColorStop(1, `rgba(${rRgb},${(0.46 * sEnv).toFixed(4)})`);
      ctx.strokeStyle = cGrad;
      ctx.beginPath();
      ctx.moveTo(snapPx(xA), syChord);
      ctx.lineTo(snapPx(xB), syChord);
      ctx.stroke();
      ctx.setLineDash([]);

      const midX = (xA + xB) * 0.5;
      const chordGlyph = syncP >= 0.72 ? '\u2713' : syncP >= 0.36 ? '\u2236' : '\u00B7';
      ctx.font = GLYPH_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(${rRgb},${(0.48 * sEnv).toFixed(4)})`;
      ctx.fillText(chordGlyph, midX, yChord);
      ctx.restore();
      return;
    }

    const p = clamp01((now - sp.start) / Math.max(1, sp.dur));
    ctx.save();

    if (sp.type === 'P1') {
      const travelP = clamp01((now - sp.start) / Math.max(1, sp.travelDur));
      const fadeOut = p > 0.78 ? 1 - (p - 0.78) / 0.22 : 1;
      const eased = easeInOutCubic(travelP);
      const dist = eased * sp.totalLen;
      let dotX;
      let dotY;
      if (dist <= sp.seg1) {
        const f1 = sp.seg1 > 0.5 ? dist / sp.seg1 : 1;
        dotX = lerp(sp.sx, sp.bendX, f1);
        dotY = lerp(sp.sy, sp.bendY, f1);
      } else {
        const l2 = Math.max(1, sp.totalLen - sp.seg1);
        const f2 = clamp01((dist - sp.seg1) / l2);
        dotX = lerp(sp.bendX, sp.rx, f2);
        dotY = lerp(sp.bendY, sp.ry, f2);
      }

      ctx.setLineDash([2, 3]);
      ctx.lineWidth = phys1;
      ctx.strokeStyle = makeGutterStrokeGradient(ctx, rgb, 0.34 * fadeOut);
      ctx.beginPath();
      ctx.moveTo(snapPx(sp.sx), snapPx(sp.sy));
      ctx.lineTo(snapPx(sp.bendX), snapPx(sp.bendY));
      ctx.lineTo(snapPx(sp.rx), snapPx(sp.ry));
      ctx.stroke();
      ctx.setLineDash([]);

      if (travelP < 1) {
        const tailDist = Math.max(0, dist - 28);
        let tailX;
        let tailY;
        if (tailDist <= sp.seg1) {
          const tf1 = sp.seg1 > 0.5 ? tailDist / sp.seg1 : 1;
          tailX = lerp(sp.sx, sp.bendX, tf1);
          tailY = lerp(sp.sy, sp.bendY, tf1);
        } else {
          const tl2 = Math.max(1, sp.totalLen - sp.seg1);
          const tf2 = clamp01((tailDist - sp.seg1) / tl2);
          tailX = lerp(sp.bendX, sp.rx, tf2);
          tailY = lerp(sp.bendY, sp.ry, tf2);
        }
        const dGw = gutterWeight(world, dotX);
        const tailGrad = ctx.createLinearGradient(tailX, tailY, dotX, dotY);
        tailGrad.addColorStop(0, `rgba(${rgb},0)`);
        tailGrad.addColorStop(1, `rgba(${rgb},${(0.68 * dGw).toFixed(4)})`);
        ctx.lineWidth = Math.max(1.25, phys1 * 1.4);
        ctx.strokeStyle = tailGrad;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        if (tailDist < sp.seg1 && dist > sp.seg1) ctx.lineTo(sp.bendX, sp.bendY);
        ctx.lineTo(dotX, dotY);
        ctx.stroke();

        ctx.lineWidth = phys1;
        ctx.fillStyle = `rgba(${rgb},${(0.86 * dGw).toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(dotX, dotY, 2.35, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(${rgb},${(0.36 * dGw).toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(dotX, dotY, 5.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (sp.type === 'P2') {
      const ox = cellCenterX(world, sp.originCol);
      const oy = cellCenterY(world, sp.originRow);
      const growU = clamp01(p / 0.32);
      const pruneU = p > 0.36 ? clamp01((p - 0.36) / 0.38) : 0;
      const tailFade = p > 0.84 ? 1 - (p - 0.84) / 0.16 : 1;

      ctx.lineWidth = phys1;
      ctx.font = GLYPH_FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let bi = 0; bi < sp.branches.length; bi += 1) {
        const br = sp.branches[bi];
        const isWin = bi === sp.winIdx;
        const alphaScale = isWin ? tailFade : (1 - pruneU) * tailFade;
        if (alphaScale <= 0.015) continue;

        const tipX = cellCenterX(world, br.tip.col);
        const tipY = cellCenterY(world, br.tip.row);
        const curX = lerp(ox, tipX, easeInOutCubic(growU));
        const curY = lerp(oy, tipY, easeInOutCubic(growU));
        const bGw = gutterWeight(world, (ox + tipX) * 0.5);

        ctx.setLineDash(isWin && pruneU > 0.5 ? [] : [2, 3]);
        ctx.strokeStyle = `rgba(${rgb},${((isWin ? 0.50 : 0.32) * alphaScale * bGw).toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(snapPx(ox), snapPx(oy));
        ctx.lineTo(snapPx(curX), snapPx(curY));
        ctx.stroke();
        ctx.setLineDash([]);

        if (growU > 0.85) {
          const tipGw = gutterWeight(world, tipX);
          if (isWin && p >= 0.34) {
            ctx.fillStyle = `rgba(${rgb},${(0.12 * alphaScale * tipGw).toFixed(4)})`;
            ctx.fillRect(tipX - HALF_CELL, tipY - HALF_CELL, CELL, CELL);
            ctx.fillStyle = `rgba(${rgb},${(0.82 * alphaScale * tipGw).toFixed(4)})`;
            ctx.fillText('\u2713', tipX, tipY + 0.5);
          } else {
            ctx.fillStyle = `rgba(${rgb},${(0.52 * alphaScale * tipGw).toFixed(4)})`;
            ctx.fillText('\u2218', tipX, tipY);
          }
        }
      }
    } else if (sp.type === 'P3') {
      const ag3 = getAgentById(agState, sp.agentId);
      if (ag3) {
        const expandU = p < 0.22
          ? easeInOutCubic(p / 0.22)
          : p > 0.78
            ? 1 - easeInOutCubic((p - 0.78) / 0.22)
            : 1;
        const rx0 = world.grid.originX + sp.c0 * CELL;
        const ry0 = world.grid.originY + sp.r0 * CELL;
        const rx1 = rx0 + sp.bw * CELL;
        const ry1 = ry0 + sp.bh * CELL;

        const x0 = lerp(ag3.x - HALF_CELL, rx0, expandU);
        const y0 = lerp(ag3.y - HALF_CELL, ry0, expandU);
        const x1 = lerp(ag3.x + HALF_CELL, rx1, expandU);
        const y1 = lerp(ag3.y + HALF_CELL, ry1, expandU);
        const gw = gutterWeight(world, (x0 + x1) * 0.5);

        ctx.fillStyle = `rgba(${rgb},${(0.055 * expandU * gw).toFixed(4)})`;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

        const cLen = 7;
        const sx0 = snapPx(x0);
        const sy0 = snapPx(y0);
        const sx1 = snapPx(x1);
        const sy1 = snapPx(y1);
        ctx.setLineDash([]);
        ctx.lineWidth = phys1;
        ctx.strokeStyle = `rgba(${rgb},${(0.68 * expandU * gw).toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0 + cLen); ctx.lineTo(sx0, sy0); ctx.lineTo(sx0 + cLen, sy0);
        ctx.moveTo(sx1 - cLen, sy0); ctx.lineTo(sx1, sy0); ctx.lineTo(sx1, sy0 + cLen);
        ctx.moveTo(sx0, sy1 - cLen); ctx.lineTo(sx0, sy1); ctx.lineTo(sx0 + cLen, sy1);
        ctx.moveTo(sx1 - cLen, sy1); ctx.lineTo(sx1, sy1); ctx.lineTo(sx1, sy1 - cLen);
        ctx.stroke();

        if (p >= 0.22 && p <= 0.78) {
          const swU = (p - 0.22) / 0.56;
          const swX = lerp(rx0 + 2, rx1 - 2, swU);
          ctx.strokeStyle = `rgba(${rgb},${(0.58 * gutterWeight(world, swX)).toFixed(4)})`;
          ctx.beginPath();
          ctx.moveTo(snapPx(swX), ry0 + 2);
          ctx.lineTo(snapPx(swX), ry1 - 2);
          ctx.stroke();
        }
      }
    } else if (sp.type === 'P4') {
      const px = cellCenterX(world, sp.col);
      const py = cellCenterY(world, sp.row);
      const pEase = 1 - Math.pow(1 - p, 2.2);
      const pFade = Math.pow(1 - p, 1.5) * gutterWeight(world, px);
      const rad = 4.5 + pEase * 10;
      ctx.setLineDash([]);
      ctx.lineWidth = phys1;
      ctx.strokeStyle = `rgba(${rgb},${(0.56 * pFade).toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(px, py - rad);
      ctx.lineTo(px + rad, py);
      ctx.lineTo(px, py + rad);
      ctx.lineTo(px - rad, py);
      ctx.closePath();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawClickBeacons(palette, now) {
    if (!world.beacons.length) return;
    const phys1 = 1 / world.view.dpr;
    ctx.setLineDash([]);

    for (let i = 0; i < world.beacons.length; i += 1) {
      const b = world.beacons[i];
      const p = (now - b.start) / BEACON_MS;
      if (p <= 0 || p >= 1) continue;

      const ease = 1 - Math.pow(1 - p, 2.5);
      const fade = Math.pow(1 - p, 1.7) * gutterWeight(world, b.x);
      const ink = palette.inks[b.inkIdx] || palette.inks[0];

      const pad = ease * 14;
      const bx0 = b.x - HALF_CELL - pad;
      const by0 = b.y - HALF_CELL - pad;
      const span = CELL + pad * 2;

      ctx.lineWidth = phys1;
      ctx.strokeStyle = `rgba(${ink.rgb},${(0.58 * fade).toFixed(4)})`;
      ctx.strokeRect(snapPx(bx0), snapPx(by0), span, span);

      ctx.fillStyle = `rgba(${ink.rgb},${(0.14 * fade).toFixed(4)})`;
      ctx.fillRect(b.x - HALF_CELL, b.y - HALF_CELL, CELL, CELL);
    }
  }

  function drawSwarms(palette, agState, now) {
    if (!agState.swarms.length) return;
    const phys1 = 1 / world.view.dpr;

    ctx.save();
    ctx.font = MINI_GLYPH_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let si = 0; si < agState.swarms.length; si += 1) {
      const sw = agState.swarms[si];
      const rgb = (palette.inks[sw.inkIdx] || palette.inks[4]).rgb;
      const parent = getAgentById(agState, sw.parentId);

      for (let mi = 0; mi < sw.minis.length; mi += 1) {
        const m = sw.minis[mi];
        if (now < m.stepStart) continue;

        ctx.setLineDash([]);
        ctx.lineWidth = phys1;
        for (let ti = 0; ti < m.trace.length; ti += 1) {
          const seg = m.trace[ti];
          const age = now - seg.createdAt;
          if (age >= MINI_TRACE_FADE_MS) continue;
          const tFade = Math.pow(clamp01(1 - age / MINI_TRACE_FADE_MS), 1.5);
          const segGw = agentCrossWeight(world, (seg.x0 + seg.x1) * 0.5, (seg.y0 + seg.y1) * 0.5);
          const segA = 0.34 * tFade * segGw;
          if (segA < 0.008) continue;
          ctx.strokeStyle = `rgba(${rgb},${segA.toFixed(4)})`;
          ctx.beginPath();
          ctx.moveTo(snapPx(seg.x0), snapPx(seg.y0));
          ctx.lineTo(snapPx(seg.x1), snapPx(seg.y1));
          ctx.stroke();
        }

        if (m.phase === 'returning' && parent) {
          const dPar = Math.hypot(m.x - parent.x, m.y - parent.y);
          if (dPar <= CELL * 3.5) {
            const hGw = agentCrossWeight(world, (m.x + parent.x) * 0.5, (m.y + parent.y) * 0.5);
            ctx.setLineDash([2, 3]);
            ctx.strokeStyle = `rgba(${rgb},${(0.28 * hGw).toFixed(4)})`;
            ctx.beginPath();
            ctx.moveTo(snapPx(m.x), snapPx(m.y));
            ctx.lineTo(snapPx(parent.x), snapPx(parent.y));
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        const gw = agentCrossWeight(world, m.x, m.y);
        const x0 = m.x - MINI_HALF;
        const y0 = m.y - MINI_HALF;
        const x1 = m.x + MINI_HALF;
        const y1 = m.y + MINI_HALF;
        const sx0 = snapPx(x0);
        const sy0 = snapPx(y0);
        const sx1 = snapPx(x1);
        const sy1 = snapPx(y1);

        ctx.fillStyle = `rgba(${rgb},${(0.14 * gw).toFixed(4)})`;
        ctx.fillRect(x0, y0, MINI_SIZE, MINI_SIZE);

        ctx.strokeStyle = `rgba(${rgb},${(0.64 * gw).toFixed(4)})`;
        ctx.lineWidth = phys1;
        ctx.strokeRect(sx0, sy0, MINI_SIZE, MINI_SIZE);

        const cLen = 2.2;
        ctx.strokeStyle = `rgba(${rgb},${(0.86 * gw).toFixed(4)})`;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0 + cLen); ctx.lineTo(sx0, sy0); ctx.lineTo(sx0 + cLen, sy0);
        ctx.moveTo(sx1 - cLen, sy0); ctx.lineTo(sx1, sy0); ctx.lineTo(sx1, sy0 + cLen);
        ctx.moveTo(sx0, sy1 - cLen); ctx.lineTo(sx0, sy1); ctx.lineTo(sx0 + cLen, sy1);
        ctx.moveTo(sx1 - cLen, sy1); ctx.lineTo(sx1, sy1); ctx.lineTo(sx1, sy1 - cLen);
        ctx.stroke();

        const showCheck =
          m.phase === 'returning' ||
          (m.phase === 'dwell' && now - m.dwellStart >= m.dwellDur * 0.55);
        ctx.fillStyle = `rgba(${rgb},${(0.86 * gw).toFixed(4)})`;
        ctx.fillText(showCheck ? '\u2713' : '\u00B7', m.x, m.y + 0.5);
      }
    }
    ctx.restore();
  }

  function drawAgent(palette, agState, uiState, agent, now) {
    const phys1 = 1 / world.view.dpr;
    const rgb = (palette.inks[agent.inkIdx] || palette.inks[0]).rgb;
    const ax = agent.x;
    const ay = agent.y;
    const gw = agentCrossWeight(world, ax, ay);
    const isHighlighted = uiState.inspectorOpen && uiState.highlightedAgentId === agent.id;
    const traceBoost = isHighlighted ? 1.55 : 1.0;

    const x0 = ax - HALF_CELL;
    const y0 = ay - HALF_CELL;
    const x1 = ax + HALF_CELL;
    const y1 = ay + HALF_CELL;
    const sx0 = snapPx(x0);
    const sy0 = snapPx(y0);
    const sx1 = snapPx(x1);
    const sy1 = snapPx(y1);

    ctx.setLineDash([]);
    ctx.lineWidth = isHighlighted ? Math.max(1.25, phys1 * 1.4) : phys1;
    ctx.lineCap = 'round';

    const tLen = agent.trace.length;
    for (let i = 0; i < tLen; i += 1) {
      const seg = agent.trace[i];
      const age = now - seg.createdAt;
      if (age >= TRACE_FADE_MS) continue;
      const timeFade = Math.pow(clamp01(1 - age / TRACE_FADE_MS), 1.55);
      const rankFade = 0.35 + 0.65 * ((i + 1) / Math.max(1, tLen));
      const segGw = agentCrossWeight(world, (seg.x0 + seg.x1) * 0.5, (seg.y0 + seg.y1) * 0.5);
      const segAlpha = Math.min(0.88, palette.agentTraceAlpha * timeFade * rankFade * segGw * traceBoost);
      if (segAlpha < 0.008) continue;

      ctx.strokeStyle = `rgba(${rgb},${segAlpha.toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(snapPx(seg.x0), snapPx(seg.y0));
      ctx.lineTo(snapPx(seg.x1), snapPx(seg.y1));
      ctx.stroke();

      const dotAlpha = Math.min(
        0.92,
        palette.agentTraceAlpha * timeFade * rankFade * 1.15 * agentCrossWeight(world, seg.x0, seg.y0) * traceBoost
      );
      ctx.fillStyle = `rgba(${rgb},${dotAlpha.toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(seg.x0, seg.y0, isHighlighted ? 2.1 : 1.65, 0, Math.PI * 2);
      ctx.fill();
    }

    if (agent.state === 'move') {
      const fx = cellCenterX(world, agent.fromCol);
      const fy = cellCenterY(world, agent.fromRow);
      const liveGw = agentCrossWeight(world, (fx + ax) * 0.5, (fy + ay) * 0.5);
      ctx.strokeStyle = `rgba(${rgb},${Math.min(0.9, palette.agentTraceAlpha * 1.05 * liveGw * traceBoost).toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(snapPx(fx), snapPx(fy));
      ctx.lineTo(snapPx(ax), snapPx(ay));
      ctx.stroke();

      ctx.fillStyle = `rgba(${rgb},${Math.min(0.92, palette.agentTraceAlpha * 1.15 * agentCrossWeight(world, fx, fy) * traceBoost).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.75, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isHighlighted) {
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = phys1;
      ctx.strokeStyle = `rgba(${rgb},${(0.62 * gw).toFixed(4)})`;
      ctx.strokeRect(snapPx(x0 - 4), snapPx(y0 - 4), CELL + 8, CELL + 8);
      if (agent.path && agent.path.length) {
        ctx.beginPath();
        ctx.moveTo(snapPx(ax), snapPx(ay));
        for (let pi = 0; pi < agent.path.length; pi += 1) {
          ctx.lineTo(snapPx(cellCenterX(world, agent.path[pi].col)), snapPx(cellCenterY(world, agent.path[pi].row)));
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    const railR = 150;
    ctx.lineWidth = phys1;
    drawWeightedHorizontalRails(ax, sy0, sy1, railR, rgb, palette.agentRailAlpha);
    drawWeightedVerticalRails(sx0, sx1, ay, railR, rgb, palette.agentRailAlpha, gw);

    const arrivalAge = now - agent.arrivalPulseStart;
    if (arrivalAge >= 0 && arrivalAge < ARRIVAL_PULSE_MS) {
      const ap = arrivalAge / ARRIVAL_PULSE_MS;
      const aEase = 1 - Math.pow(1 - ap, 2.4);
      const aFade = Math.pow(1 - ap, 1.6) * gw;
      const aPad = aEase * 12;
      ctx.strokeStyle = `rgba(${rgb},${(0.64 * aFade).toFixed(4)})`;
      ctx.lineWidth = phys1;
      ctx.strokeRect(snapPx(x0 - aPad), snapPx(y0 - aPad), CELL + aPad * 2, CELL + aPad * 2);
    }

    const dwellBoost = agent.state === 'dwell' ? 1.15 : 1.0;
    ctx.fillStyle = `rgba(${rgb},${(palette.agentFillAlpha * dwellBoost * gw).toFixed(4)})`;
    ctx.fillRect(x0, y0, CELL, CELL);

    ctx.strokeStyle = `rgba(${rgb},${(palette.agentStrokeAlpha * gw).toFixed(4)})`;
    ctx.lineWidth = phys1;
    ctx.strokeRect(sx0, sy0, CELL, CELL);

    const cLen = 3.5;
    ctx.strokeStyle = `rgba(${rgb},${(palette.agentCornerAlpha * gw).toFixed(4)})`;
    ctx.lineWidth = Math.max(1, phys1);
    ctx.beginPath();
    ctx.moveTo(sx0, sy0 + cLen); ctx.lineTo(sx0, sy0); ctx.lineTo(sx0 + cLen, sy0);
    ctx.moveTo(sx1 - cLen, sy0); ctx.lineTo(sx1, sy0); ctx.lineTo(sx1, sy0 + cLen);
    ctx.moveTo(sx0, sy1 - cLen); ctx.lineTo(sx0, sy1); ctx.lineTo(sx0 + cLen, sy1);
    ctx.moveTo(sx1 - cLen, sy1); ctx.lineTo(sx1, sy1); ctx.lineTo(sx1, sy1 - cLen);
    ctx.stroke();

    const dwellProg = agent.state === 'dwell'
      ? clamp01((now - agent.dwellStart) / Math.max(1, agent.dwellDur))
      : 0;
    const showCheck = now < agent.arrivalCheckUntil || (agent.state === 'dwell' && dwellProg >= 0.78);

    if (showCheck) {
      ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(${rgb},${(0.84 * gw).toFixed(4)})`;
      ctx.fillText('\u2713', ax, ay + 0.5);
    } else {
      ctx.fillStyle = `rgba(${rgb},${(0.58 * gw).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(ax, ay, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const isHoverGlancing =
      world.hoverState.alpha > 0.25 &&
      world.hoverState.agentId === agent.id &&
      !(agState.activeSpecial && (agState.activeSpecial.agentId === agent.id || agState.activeSpecial.peerId === agent.id));
    const isCiteSighting =
      agState.citeSight.alpha > 0.15 &&
      agent.id === agState.citeSight.agentId &&
      (agState.citeSight.active || now < agState.citeSight.checkUntil);
    const hasBriefVerb = agent.briefVerb && now < agent.briefVerbUntil;

    let statusText = agent.label;
    if (isCiteSighting) statusText = `${agent.label} \u00B7 cite \u2713`;
    else if (hasBriefVerb) statusText = `${agent.label} \u00B7 ${agent.briefVerb}`;
    else if (showCheck) statusText = `${agent.label} \u00B7 \u2713`;
    else if (isHoverGlancing) statusText = `${agent.label} \u00B7 ${world.hoverState.verb}`;
    else if (agent.state === 'dwell') statusText = `${agent.label} \u00B7 ${agent.verb}`;

    ctx.font = TAG_FONT;
    ctx.fillStyle = `rgba(${rgb},${(palette.agentTagAlpha * gw).toFixed(4)})`;
    const placeBelow = y0 < 18;
    const textW = measureLabelWidth(statusText);
    let alignRight = x0 + textW > world.view.w - 14 || ax >= world.view.w - 104;
    if (!alignRight && ax < world.gutter.clearLeft && x0 + textW > world.gutter.clearLeft + 8 && x1 - textW > 10) {
      alignRight = true;
    }
    let labelX;
    if (alignRight) {
      labelX = Math.min(world.view.w - 10, x1);
      if (labelX - textW < 10) {
        alignRight = false;
        labelX = Math.max(10, Math.min(x0, world.view.w - 10 - textW));
      }
    } else {
      labelX = Math.max(10, x0);
      if (labelX + textW > world.view.w - 10) {
        alignRight = true;
        labelX = Math.min(world.view.w - 10, x1);
      }
    }
    ctx.textAlign = alignRight ? 'right' : 'left';
    ctx.textBaseline = placeBelow ? 'top' : 'bottom';
    ctx.fillText(statusText, labelX, placeBelow ? y1 + 3 : y0 - 3);
  }

  function drawCursorLoupe(palette, now) {
    const phys1 = 1 / world.view.dpr;
    const ptr = world.pointer;

    if (world.cursorTrails.length) {
      ctx.setLineDash([]);
      ctx.lineWidth = phys1;
      for (let ti = 0; ti < world.cursorTrails.length; ti += 1) {
        const tr = world.cursorTrails[ti];
        const p = (now - tr.start) / CURSOR_TRAIL_MS;
        if (p <= 0 || p >= 1) continue;
        const fade = Math.pow(1 - p, 2.2) * gutterWeight(world, cellCenterX(world, tr.col));
        const tx0 = world.grid.originX + tr.col * CELL;
        const ty0 = world.grid.originY + tr.row * CELL;
        ctx.fillStyle = `rgba(${palette.terraRgb},${(palette.cursorFillAlpha * 0.65 * fade).toFixed(4)})`;
        ctx.fillRect(tx0, ty0, CELL, CELL);
        ctx.strokeStyle = `rgba(${palette.terraRgb},${(palette.cursorStrokeAlpha * 0.45 * fade).toFixed(4)})`;
        ctx.strokeRect(snapPx(tx0), snapPx(ty0), CELL, CELL);
      }
    }

    if (ptr.loupeW <= 0.008 || ptr.cellCol < 0) return;

    const gw = gutterWeight(world, ptr.cellCx);
    const proseYield = world.hoverState.alpha > 0.05 && !isOpenMarginX(world, ptr.cellCx)
      ? lerp(1, 0.52, world.hoverState.alpha)
      : 1;
    const wgt = ptr.loupeW * gw * proseYield;
    if (wgt <= 0.008) return;

    const ax0 = world.grid.originX + ptr.cellCol * CELL;
    const ay0 = world.grid.originY + ptr.cellRow * CELL;
    const ax1 = ax0 + CELL;
    const ay1 = ay0 + CELL;
    const acx = ax0 + HALF_CELL;
    const acy = ay0 + HALF_CELL;
    const sax0 = snapPx(ax0);
    const sax1 = snapPx(ax1);
    const say0 = snapPx(ay0);
    const say1 = snapPx(ay1);

    const railR = Math.min(460, 0.44 * Math.max(world.view.w, world.view.h));
    ctx.setLineDash([]);
    ctx.lineWidth = phys1;
    drawWeightedHorizontalRails(acx, say0, say1, railR, palette.cursorRailRgb, palette.cursorRailAlpha * ptr.loupeW * proseYield);
    drawWeightedVerticalRails(sax0, sax1, acy, railR, palette.cursorRailRgb, palette.cursorRailAlpha * ptr.loupeW * proseYield, gw);

    ctx.fillStyle = `rgba(${palette.terraRgb},${(palette.cursorFillAlpha * wgt).toFixed(4)})`;
    ctx.fillRect(ax0, ay0, CELL, CELL);
    ctx.strokeStyle = `rgba(${palette.terraRgb},${(palette.cursorStrokeAlpha * wgt).toFixed(4)})`;
    ctx.strokeRect(sax0, say0, CELL, CELL);

    if (wgt > 0.08) {
      const label = `[${pad2(ptr.cellCol)}\u00B7${pad2(ptr.cellRow)}]`;
      ctx.font = TAG_FONT;
      ctx.fillStyle = `rgba(${palette.terraRgb},${(palette.cursorTagAlpha * wgt).toFixed(4)})`;
      const labelW = measureLabelWidth(label);
      const placeLeft = ax1 + 6 + labelW > world.view.w - 10;
      const placeBelow = ay0 < 18;
      const lx = placeLeft ? Math.max(10 + labelW, Math.min(world.view.w - 10, ax0 - 4)) : Math.max(10, ax1 + 4);
      ctx.textAlign = placeLeft ? 'right' : 'left';
      ctx.textBaseline = placeBelow ? 'top' : 'bottom';
      ctx.fillText(label, lx, placeBelow ? ay1 + 3 : ay0 - 3);
    }
  }

  function render(palette, agState, uiState, now) {
    const { w, h, dpr } = world.view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Two slow Komorebi sunlit drift washes + Reading-Lamp & 5-Ink Agent lantern washes
    drawSunlitDrifts(palette);
    if (world.pointer.lampW > 0.01) {
      drawLampWash(world.pointer.lampX, world.pointer.lampY, CURSOR_LAMP_R, palette.lampRgb, palette.lampAlpha * world.pointer.lampW);
    }
    for (let li = 0; li < agState.agents.length; li += 1) {
      const al = agState.agents[li];
      const alInk = palette.inks[al.inkIdx] || palette.inks[0];
      drawLampWash(al.x, al.y, AGENT_LAMP_R, alInk.lampRgb, palette.agentLampAlpha);
    }

    // 2. Bolted 26x26px DPR-snapped [1, 2] dashed Exa grid (100% locked at 0, 0 — zero parallax)
    if (gridCtx && gridCanvas.width > 0 && gridCanvas.height > 0) {
      ctx.drawImage(gridCanvas, 0, 0, w, h);
    }

    // 3. Lamp-brightened solid warm ink grid lines inside cursor & agent pools
    if (world.pointer.lampW > 0.01) {
      drawSolidifiedGridPool(world.pointer.lampX, world.pointer.lampY, CURSOR_LAMP_R, palette.solidGridRgb, palette.solidGridAlpha * world.pointer.lampW);
    }
    for (let gi = 0; gi < agState.agents.length; gi += 1) {
      const agGrid = agState.agents[gi];
      const agInk = palette.inks[agGrid.inkIdx] || palette.inks[0];
      drawSolidifiedGridPool(agGrid.x, agGrid.y, AGENT_LAMP_R, agInk.rgb, palette.agentSolidAlpha);
    }

    // 4. C3 optional Voronoi bisectors & C2 320ms A* whisper frontier wave
    drawVoronoiOverlay(palette, agState.agents, uiState);
    drawFrontierWaves(palette, now);

    // 5. P6 ambient sparks + 2-hop cascades
    drawSparks(palette, now);

    // 6. Spatial noise pockets (incl. L2 persistent cultivated tiles) + L1 self-healing flips
    drawFieldCells(palette, agState.agents);
    drawL1Flips(palette, agState.agents, now);

    // 7. T3 Hover Bracket, I4 Library Tick, I2 Sighting & Export Pulse, C1 ◇ Pins & Active Special
    drawHoverHighlight(palette, agState);
    drawLibraryCrossLinkTick(palette);
    drawCiteSighting(palette, agState);
    drawExportPulse(palette, agState, now);
    drawMemoryPins(palette, agState);
    drawActiveSpecial(palette, agState, now);

    // 8. Click beacons & P7 moving-parent mini-agent swarms
    drawClickBeacons(palette, now);
    drawSwarms(palette, agState, now);

    // 9. 5 Flexoki ink agents (with zero-clip labels)
    for (let ai = 0; ai < agState.agents.length; ai += 1) {
      drawAgent(palette, agState, uiState, agState.agents[ai], now);
    }

    // 10. Cursor Exa crosshair loupe
    drawCursorLoupe(palette, now);
  }

  function destroy() {
    gridCanvas.width = 0;
    gridCanvas.height = 0;
  }

  return {
    ok: true,
    rebuildStaticGrid,
    render,
    destroy,
  };
}
