/**
 * M2 Blueprint — Production Self-Booting Entrypoint.
 * Mounts empty <canvas aria-hidden="true" data-backdrop-layer="m2">, binds ResizeObserver,
 * theme/motion observers, pointer/keyboard/content events, lazy `.` Swarm Inspector (0px at rest),
 * and exposes window.__m2Control.
 */

import {
  BEACON_MS,
  BROADCAST_CHANNEL_NAME,
  CELL,
  CURSOR_DAMPER_MS,
  CURSOR_TRAIL_MS,
  INTERACTIVE_SELECTOR,
  PALETTES,
  SAVE_THROTTLE_MS,
  STORAGE_KEY,
  detectEssayPage,
  detectRoomMode,
  formatSeedHex,
  getRoomProfile,
  isEditableOrModalFocused,
  pad2,
  randRange,
  readPersistedState,
} from './config.js';
import {
  buildField,
  cellCenterX,
  cellCenterY,
  clampViewportCell,
  createWorldState,
  isOpenMarginX,
  measureGutter,
  rebuildNoiseFromSeed,
  scanDomBlocks,
  seedInitialSparks,
  updateAmbientMotion,
  updateCellPhysics,
  updateHoverHighlight,
  updateHoveredBlockFromPointer,
  updateL1Flips,
  updateLibraryTick,
  updateSparks,
} from './world.js';
import {
  applySavedState,
  buildPersistPayload,
  countTotalMiniAgents,
  createAgentState,
  dropInteractiveSpecialistPin,
  getAgentById,
  handleContentEvent,
  hasActiveSwarmForParent,
  initAgents,
  runScrollCompanion,
  saveState,
  shiftAgentAndWorldTimestamps,
  spawnMovingSwarm,
  startP1Handoff,
  summonAgentTo,
  triggerContentSyncReaction,
  updateAgents,
  updateCiteSight,
  updateCursorCuriosity,
  updateSpecialScheduler,
  updateSwarms,
} from './agents.js';
import { createRenderer } from './renderer.js';

const LAYER_STYLE_ID = '__m2_backdrop_layer_style__';

function isDarkMode() {
  if (typeof document === 'undefined' || !document.documentElement) return false;
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function prefersReducedMotion() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function ensureBackdropLayerStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(LAYER_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = LAYER_STYLE_ID;
  style.textContent = [
    'canvas[data-backdrop-layer="m2"] {',
    '  position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; pointer-events: none;',
    '}',
    ':where(body > :not([data-backdrop-layer]):not(script):not(style):not(link):not(template)) {',
    '  position: relative; z-index: 1;',
    '}',
  ].join('\n');
  document.head.appendChild(style);
}

export function mountM2() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return () => {};
  }

  ensureBackdropLayerStyle();

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-backdrop-layer', 'm2');
  document.body.insertBefore(canvas, document.body.firstChild);

  const initialSaved = readPersistedState();
  const initialSeed = initialSaved && typeof initialSaved.noiseSeed === 'number'
    ? (initialSaved.noiseSeed >>> 0)
    : (((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1337);

  const world = createWorldState(initialSeed);
  const agState = createAgentState(initialSaved);
  const renderer = createRenderer(canvas, world);

  if (!renderer.ok) {
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    return () => {};
  }

  let broadcastChannel = null;
  if (typeof BroadcastChannel === 'function') {
    try {
      broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    } catch {
      broadcastChannel = null;
    }
  }

  let destroyed = false;
  let palette = isDarkMode() ? PALETTES.dark : PALETTES.light;
  let paused = Boolean(initialSaved && initialSaved.paused === true);

  const uiState = {
    inspectorOpen: false,
    voronoiEnabled: false,
    highlightedAgentId: -1,
  };

  let inspectorEl = null;
  let inspectorAgentBtns = [];
  let inspectorMetaSpan = null;
  let inspectorSeedSpan = null;
  let inspectorPauseBtn = null;
  let inspectorVoronoiBtn = null;
  let lastInspectorSyncPerf = 0;
  let lastExternalPauseTs = -9999;
  let lastExternalInspectorTs = -9999;

  let raf = 0;
  let lastNow = 0;
  let simClock = 0;
  let hiddenAt = 0;
  let domScanDirty = false;
  let domScanTimer = 0;
  let lastObservedW = 0;
  let lastObservedH = 0;

  function persistNow(nowPerf, forceBroadcast) {
    if (destroyed) return;
    saveState(world, agState, paused, broadcastChannel, nowPerf, forceBroadcast);
  }

  function drawFrame(now) {
    if (destroyed) return;
    renderer.render(palette, agState, uiState, now);
  }

  function scheduleDomScan() {
    domScanDirty = true;
    if (domScanTimer) return;
    domScanTimer = window.setTimeout(() => {
      domScanTimer = 0;
      if (!destroyed) {
        domScanDirty = false;
        scanDomBlocks(world, agState.agents);
        if (prefersReducedMotion() || paused) drawFrame(simClock || performance.now());
      }
    }, 65);
  }

  // --- C3 Hidden `.` Monospace Swarm Inspector (styled by _sass/craft.scss, 0px chrome at rest) ---

  function applyInspectorTheme() {
    if (!inspectorEl) return;
    for (let i = 0; i < inspectorAgentBtns.length; i += 1) {
      const ink = palette.inks[i] || palette.inks[0];
      inspectorAgentBtns[i].style.color = ink.hex;
    }
  }

  function updateInspectorText() {
    if (!uiState.inspectorOpen || !inspectorEl) return;
    for (let i = 0; i < inspectorAgentBtns.length; i += 1) {
      const btn = inspectorAgentBtns[i];
      const ag = getAgentById(agState, i);
      if (!ag) {
        btn.style.display = 'none';
        continue;
      }
      btn.style.display = '';
      const actionTxt = ag.state === 'move' ? 'move' : ag.verb;
      btn.textContent = `${ag.label} ${actionTxt} [${pad2(ag.col)}\u00B7${pad2(ag.row)}]`;
      btn.setAttribute('data-active', uiState.highlightedAgentId === ag.id ? 'true' : 'false');
    }

    if (inspectorMetaSpan) {
      const parts = [];
      if (agState.memoryPins.length) parts.push(`\u25C7${agState.memoryPins.length}`);
      const miniN = countTotalMiniAgents(agState);
      if (miniN) parts.push(`swarm:${miniN}`);
      if (world.cultivated.length) parts.push(`L2:${world.cultivated.length}`);
      if (agState.activeSpecial) parts.push(agState.activeSpecial.type);
      if (paused) parts.push('paused');
      inspectorMetaSpan.textContent = parts.length ? `\u00B7 ${parts.join(' \u00B7 ')}` : '';
    }

    if (inspectorSeedSpan) {
      inspectorSeedSpan.textContent = `seed #${formatSeedHex(world.sessionSeed)}`;
    }
    if (inspectorPauseBtn) {
      inspectorPauseBtn.textContent = paused ? '[space] play' : '[space] pause';
      inspectorPauseBtn.setAttribute('data-active', paused ? 'true' : 'false');
    }
    if (inspectorVoronoiBtn) {
      inspectorVoronoiBtn.setAttribute('data-active', uiState.voronoiEnabled ? 'true' : 'false');
    }
  }

  function mountInspectorDom() {
    if (inspectorEl || !document.body) return;
    const el = document.createElement('aside');
    el.className = 'm2-swarm-inspector';
    el.setAttribute('aria-label', 'Swarm Inspector');

    const line1 = document.createElement('div');
    line1.className = 'm2-ins-line';
    const line2 = document.createElement('div');
    line2.className = 'm2-ins-line';
    const line3 = document.createElement('div');
    line3.className = 'm2-ins-line';

    inspectorAgentBtns = [];
    for (let id = 0; id < 5; id += 1) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-agent-id', String(id));
      b.addEventListener('click', () => {
        uiState.highlightedAgentId = uiState.highlightedAgentId === id ? -1 : id;
        updateInspectorText();
        drawFrame(simClock || performance.now());
      });
      inspectorAgentBtns.push(b);
      if (id < 3) line1.appendChild(b);
      else line2.appendChild(b);
    }

    inspectorMetaSpan = document.createElement('span');
    line2.appendChild(inspectorMetaSpan);

    inspectorSeedSpan = document.createElement('span');
    line3.appendChild(inspectorSeedSpan);

    const makeCtrlBtn = (label, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', onClick);
      return btn;
    };

    inspectorPauseBtn = makeCtrlBtn('[space] pause', () => { togglePause(); });
    const stepBtn = makeCtrlBtn('[n] step', () => { stepOnce(); });
    const swarmBtn = makeCtrlBtn('[s] swarm', () => { triggerControlSwarm(); });
    const reseedBtn = makeCtrlBtn('[r] reseed', () => { reseed(); });
    inspectorVoronoiBtn = makeCtrlBtn('[v] voronoi', () => {
      uiState.voronoiEnabled = !uiState.voronoiEnabled;
      updateInspectorText();
      drawFrame(simClock || performance.now());
    });
    const hideBtn = makeCtrlBtn('[.] hide', () => { toggleInspector(false); });

    line3.appendChild(inspectorPauseBtn);
    line3.appendChild(stepBtn);
    line3.appendChild(swarmBtn);
    line3.appendChild(reseedBtn);
    line3.appendChild(inspectorVoronoiBtn);
    line3.appendChild(hideBtn);

    el.appendChild(line1);
    el.appendChild(line2);
    el.appendChild(line3);
    document.body.appendChild(el);
    inspectorEl = el;
    applyInspectorTheme();
    updateInspectorText();
  }

  function unmountInspectorDom() {
    if (inspectorEl && inspectorEl.parentNode) {
      inspectorEl.parentNode.removeChild(inspectorEl);
    }
    inspectorEl = null;
    inspectorAgentBtns = [];
    inspectorMetaSpan = null;
    inspectorSeedSpan = null;
    inspectorPauseBtn = null;
    inspectorVoronoiBtn = null;
  }

  // --- Controls & Bridge API ---

  function stopLoop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function startLoop() {
    if (raf || destroyed || document.hidden || paused || prefersReducedMotion()) return;
    lastNow = 0;
    raf = requestAnimationFrame(step);
  }

  function togglePause(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !paused;
    if (next === paused) return paused;
    paused = next;
    const now = simClock || performance.now();
    if (paused) {
      stopLoop();
      persistNow(now, false);
      drawFrame(now);
    } else {
      persistNow(now, false);
      if (!document.hidden && !prefersReducedMotion()) startLoop();
      else drawFrame(now);
    }
    updateInspectorText();
    return paused;
  }

  function toggleInspector(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !uiState.inspectorOpen;
    if (next === uiState.inspectorOpen) return uiState.inspectorOpen;
    uiState.inspectorOpen = next;
    if (uiState.inspectorOpen) {
      mountInspectorDom();
    } else {
      uiState.highlightedAgentId = -1;
      unmountInspectorDom();
    }
    drawFrame(simClock || performance.now());
    return uiState.inspectorOpen;
  }

  function triggerControlSwarm(agentId) {
    if (!agState.agents.length) return null;
    const now = simClock || performance.now();
    let chosen = typeof agentId === 'number' ? getAgentById(agState, agentId) : null;
    if (!chosen) {
      for (let i = 0; i < agState.agents.length; i += 1) {
        if (!hasActiveSwarmForParent(agState, agState.agents[i].id)) {
          chosen = agState.agents[i];
          break;
        }
      }
      if (!chosen) chosen = agState.agents[0];
    }
    const res = spawnMovingSwarm(world, agState, chosen, now, null, 5, prefersReducedMotion());
    updateInspectorText();
    if (paused) drawFrame(now);
    return res;
  }

  function triggerControlPacket(senderId) {
    if (agState.agents.length < 2) return null;
    const now = simClock || performance.now();
    let sender = typeof senderId === 'number'
      ? getAgentById(agState, senderId)
      : agState.agents[(agState.lastP1SenderId + 1) % agState.agents.length];
    if (!sender) sender = agState.agents[0];
    agState.activeSpecial = null;
    const ok = startP1Handoff(agState, sender, now);
    if (!ok || !agState.activeSpecial) return null;
    updateInspectorText();
    if (paused) drawFrame(now);
    return {
      senderId: agState.activeSpecial.agentId,
      receiverId: agState.activeSpecial.receiverId,
      inkIdx: agState.activeSpecial.inkIdx,
    };
  }

  function reseed() {
    let nextSeed = (((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1337);
    if (nextSeed === world.sessionSeed) nextSeed = (nextSeed + 2654435761) >>> 0;
    rebuildNoiseFromSeed(world, nextSeed);
    world.cultivated = [];
    world.l1Flips = [];
    agState.swarms = [];
    const now = simClock || performance.now();
    const snap = buildPersistPayload(world, agState, paused, now);
    snap.noiseSeed = world.sessionSeed;
    snap.cultivated = [];
    buildField(world, agState.agents);
    renderer.rebuildStaticGrid(palette);
    applySavedState(world, agState, snap, now, true, prefersReducedMotion());
    persistNow(now, true);
    updateInspectorText();
    drawFrame(now);
    return world.sessionSeed;
  }

  function advanceSimulation(now, dt) {
    const ptr = world.pointer;
    const k = 1 - Math.exp(-(dt * 1000) / CURSOR_DAMPER_MS);
    const targetLampW = ptr.active ? 1 : 0;
    ptr.lampW += (targetLampW - ptr.lampW) * k;
    ptr.loupeW += (targetLampW - ptr.loupeW) * k;
    if (ptr.active) {
      if (ptr.lampW < 0.04) {
        ptr.lampX = ptr.rawX;
        ptr.lampY = ptr.rawY;
      } else {
        ptr.lampX += (ptr.rawX - ptr.lampX) * Math.min(1, k * 1.35);
        ptr.lampY += (ptr.rawY - ptr.lampY) * Math.min(1, k * 1.35);
      }
    }
    ptr.speed *= Math.exp(-dt * 8);

    for (let ti = world.cursorTrails.length - 1; ti >= 0; ti -= 1) {
      if (now - world.cursorTrails[ti].start >= CURSOR_TRAIL_MS) world.cursorTrails.splice(ti, 1);
    }
    for (let bi = world.beacons.length - 1; bi >= 0; bi -= 1) {
      if (now - world.beacons[bi].start >= BEACON_MS) world.beacons.splice(bi, 1);
    }
    for (let fi = world.frontierWaves.length - 1; fi >= 0; fi -= 1) {
      if (now - world.frontierWaves[fi].start >= world.frontierWaves[fi].dur) world.frontierWaves.splice(fi, 1);
    }

    updateAmbientMotion(world, dt, prefersReducedMotion());
    updateHoverHighlight(world, dt);
    updateLibraryTick(world, dt);
    updateCiteSight(agState, dt);
    updateSparks(world, agState.agents, now);
    updateL1Flips(world, now);
    updateSpecialScheduler(world, agState, now, persistNow);
    updateCursorCuriosity(world, agState, now);
    updateAgents(world, agState, now, persistNow);
    updateSwarms(world, agState, now, prefersReducedMotion(), persistNow);
    updateCellPhysics(world, agState.agents, dt);
  }

  function stepOnce() {
    if (!paused) togglePause(true);
    const stepMs = 160;
    simClock = (simClock || performance.now()) + stepMs;
    advanceSimulation(simClock, stepMs / 1000);
    drawFrame(simClock);
    updateInspectorText();
    persistNow(simClock, false);
  }

  function getStatus() {
    return {
      paused,
      inspectorOpen: uiState.inspectorOpen,
      voronoiEnabled: uiState.voronoiEnabled,
      noiseSeed: world.sessionSeed,
      roomMode: detectRoomMode(),
      isEssayPage: detectEssayPage(),
      agentCount: agState.agents.length,
      agents: agState.agents.map((a) => ({
        id: a.id,
        col: a.col,
        row: a.row,
        x: Math.round(a.x * 10) / 10,
        y: Math.round(a.y * 10) / 10,
        state: a.state,
        verb: a.verb,
      })),
      activeSwarms: agState.swarms.length,
      miniAgentCount: countTotalMiniAgents(agState),
      pinCount: agState.memoryPins.length,
      l1Count: world.l1Flips.length,
      l2Count: world.cultivated.length,
      activeSpecial: agState.activeSpecial ? agState.activeSpecial.type : null,
      citeSightActive: Boolean(agState.citeSight.active || agState.citeSight.alpha > 0.05),
      libraryTickActive: Boolean(world.libraryTick.active || world.libraryTick.alpha > 0.05),
      libraryTickText: world.libraryTick.active ? world.libraryTick.label : '',
      exportPulseActive: agState.exportPulse.active,
      scrollCompanionAgentId: agState.scrollCompanion.lastAgentId,
      scrollCompanionHeading: agState.scrollCompanion.lastHeadingText,
      ambientT: Math.round(world.ambient.t * 100) / 100,
      ambientAmpScale: world.ambient.ampScale,
      parallaxGrid: [0, 0],
      parallaxField: [0, 0],
    };
  }

  function syncFromExternalState(ext, now) {
    if (!ext || typeof ext !== 'object') return;
    if (ext.tabId && ext.tabId === agState.myTabId) return;
    if (typeof ext.savedAt === 'number' && ext.savedAt <= agState.lastSavedEpoch) return;

    if (typeof ext.noiseSeed === 'number' && (ext.noiseSeed >>> 0) !== world.sessionSeed) {
      rebuildNoiseFromSeed(world, ext.noiseSeed);
      buildField(world, agState.agents);
      renderer.rebuildStaticGrid(palette);
    }
    agState.activeSpecial = null;
    applySavedState(world, agState, ext, now, true, prefersReducedMotion());
    updateInspectorText();
    drawFrame(now);
  }

  function step(now) {
    raf = 0;
    if (destroyed || document.hidden || paused || prefersReducedMotion()) return;

    const dt = lastNow ? Math.min(0.05, Math.max(0, (now - lastNow) / 1000)) : 0;
    lastNow = now;
    simClock = now;

    if (domScanDirty) {
      domScanDirty = false;
      scanDomBlocks(world, agState.agents);
    }

    if (dt > 0) {
      advanceSimulation(now, dt);
      if (now - agState.lastSavePerf >= SAVE_THROTTLE_MS) {
        persistNow(now, false);
      }
      if (uiState.inspectorOpen && now - lastInspectorSyncPerf >= 180) {
        lastInspectorSyncPerf = now;
        updateInspectorText();
      }
    }

    drawFrame(now);
    raf = requestAnimationFrame(step);
  }

  // --- Resize & Event Handlers ---

  function resize() {
    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 800);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };

    lastObservedW = vw;
    lastObservedH = vh;
    world.view.w = vw;
    world.view.h = vh;
    world.view.dpr = dpr;
    world.view.left = rect.left || 0;
    world.view.top = rect.top || 0;

    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);

    measureGutter(world);
    buildField(world, agState.agents);
    renderer.rebuildStaticGrid(palette);

    const now = performance.now();
    simClock = now;
    world.pointer.active = false;
    world.pointer.lampW = 0;
    world.pointer.loupeW = 0;
    world.pointer.cellCol = -1;
    world.pointer.cellRow = -1;
    world.hoverState.targetBlock = null;
    world.hoverState.activeBlock = null;
    world.hoverState.alpha = 0;
    world.hoverState.hasRect = false;
    world.libraryTick.active = false;
    world.libraryTick.alpha = 0;
    world.libraryTick.el = null;
    agState.citeSight.active = false;
    agState.citeSight.alpha = 0;
    agState.exportPulse.active = false;
    world.cursorTrails.length = 0;
    world.beacons.length = 0;
    world.frontierWaves.length = 0;
    agState.swarms.length = 0;
    agState.activeSpecial = null;

    initAgents(world, agState, now, prefersReducedMotion(), paused, persistNow);
    seedInitialSparks(world, agState.agents, now);
    updateSparks(world, agState.agents, now);

    const profile = getRoomProfile();
    updateAmbientMotion(world, 0, prefersReducedMotion());
    agState.nextSpecialAt = now + randRange(3600, 5600) * profile.specialGapMult;
    agState.nextPeerReviewAt = now + randRange(14000, 22000) * profile.specialGapMult;
    agState.nextAutoSwarmAt = now + randRange(5000, 8500) * profile.swarmGapMult;
    updateInspectorText();
    drawFrame(now);
  }

  function onLeave() {
    const ptr = world.pointer;
    if (ptr.active && ptr.cellCol >= 0) {
      world.cursorTrails.push({ col: ptr.cellCol, row: ptr.cellRow, start: performance.now() });
      if (world.cursorTrails.length > 16) world.cursorTrails.shift();
    }
    ptr.active = false;
    ptr.prevX = -999;
    ptr.prevY = -999;
    world.hoverState.targetBlock = null;
    world.libraryTick.active = false;
  }

  function onPointerMove(ev) {
    if (destroyed || document.hidden || paused || prefersReducedMotion()) return;
    if (ev.pointerType === 'touch') return;

    const mx = ev.clientX - world.view.left;
    const my = ev.clientY - world.view.top;
    if (mx < 0 || my < 0 || mx > world.view.w || my > world.view.h) {
      onLeave();
      return;
    }

    const now = performance.now();
    const ptr = world.pointer;
    if (ptr.prevX > -500) {
      ptr.speed = Math.min(1800, Math.hypot(mx - ptr.prevX, my - ptr.prevY) * 35);
    }
    ptr.prevX = mx;
    ptr.prevY = my;
    ptr.rawX = mx;
    ptr.rawY = my;
    ptr.active = true;

    if (Math.hypot(mx - ptr.stillAnchorX, my - ptr.stillAnchorY) > 12) {
      ptr.stillAnchorX = mx;
      ptr.stillAnchorY = my;
      ptr.stillSince = now;
    }

    updateHoveredBlockFromPointer(world, agState.agents, ev.target);

    const col = Math.floor((mx - world.grid.originX) / CELL);
    const row = Math.floor((my - world.grid.originY) / CELL);
    if (col >= 0 && col < world.grid.cols && row >= 0 && row < world.grid.rows) {
      if (col !== ptr.cellCol || row !== ptr.cellRow) {
        if (ptr.cellCol >= 0) {
          world.cursorTrails.push({ col: ptr.cellCol, row: ptr.cellRow, start: now });
          if (world.cursorTrails.length > 16) world.cursorTrails.shift();
        }
        ptr.cellCol = col;
        ptr.cellRow = row;
        ptr.cellCx = cellCenterX(world, col);
        ptr.cellCy = cellCenterY(world, row);
      }
    }
  }

  function onPointerDown(ev) {
    if (destroyed || document.hidden || prefersReducedMotion()) return;
    if (typeof ev.button === 'number' && ev.button > 0) return;
    if (ev.target && ev.target.closest && ev.target.closest(INTERACTIVE_SELECTOR)) return;

    const mx = ev.clientX - world.view.left;
    const my = ev.clientY - world.view.top;
    if (mx < 0 || my < 0 || mx > world.view.w || my > world.view.h) return;

    const now = simClock || performance.now();
    if (ev.shiftKey) {
      dropInteractiveSpecialistPin(world, agState, mx, my, now, persistNow);
      if (paused) drawFrame(now);
      return;
    }
    if (paused) return;
    summonAgentTo(world, agState, mx, my, now);
  }

  function onDoubleClick(ev) {
    if (destroyed || document.hidden || paused || prefersReducedMotion()) return;
    if (ev.target && ev.target.closest && ev.target.closest(INTERACTIVE_SELECTOR)) return;

    const mx = ev.clientX - world.view.left;
    const my = ev.clientY - world.view.top;
    if (mx < 0 || my < 0 || mx > world.view.w || my > world.view.h) return;
    if (!isOpenMarginX(world, mx)) return;

    const now = simClock || performance.now();
    const target = clampViewportCell(
      world,
      Math.floor((mx - world.grid.originX) / CELL),
      Math.floor((my - world.grid.originY) / CELL)
    );

    let chosen = null;
    let bestD = 1e9;
    for (let i = 0; i < agState.agents.length; i += 1) {
      const d = Math.abs(agState.agents[i].col - target.col) + Math.abs(agState.agents[i].row - target.row);
      if (d < bestD) {
        bestD = d;
        chosen = agState.agents[i];
      }
    }
    if (!chosen) return;

    spawnMovingSwarm(world, agState, chosen, now, target, 5, prefersReducedMotion());
    updateInspectorText();
    persistNow(now, false);
  }

  function onKeyDown(ev) {
    if (destroyed || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isEditableOrModalFocused()) return;

    const key = ev.key;
    if (key === '.') {
      const capturedTs = performance.now();
      window.setTimeout(() => {
        if (!destroyed && performance.now() - lastExternalInspectorTs > 40 && capturedTs - lastExternalInspectorTs > 40) {
          toggleInspector();
        }
      }, 0);
      return;
    }

    if (key === 'p' || key === 'P') {
      if (ev.shiftKey) return;
      const capP = performance.now();
      window.setTimeout(() => {
        if (!destroyed && performance.now() - lastExternalPauseTs > 40 && capP - lastExternalPauseTs > 40) {
          togglePause();
        }
      }, 0);
      return;
    }

    if (!uiState.inspectorOpen) return;

    if (key === 'Escape') {
      toggleInspector(false);
    } else if (ev.code === 'Space' || key === ' ') {
      ev.preventDefault();
      togglePause();
    } else if (key === 'n' || key === 'N') {
      ev.preventDefault();
      stepOnce();
    } else if (key === 's' || key === 'S') {
      ev.preventDefault();
      triggerControlSwarm();
    } else if (key === 'r' || key === 'R') {
      ev.preventDefault();
      reseed();
    } else if (key === 'v' || key === 'V') {
      ev.preventDefault();
      uiState.voronoiEnabled = !uiState.voronoiEnabled;
      updateInspectorText();
      drawFrame(simClock || performance.now());
    }
  }

  function onDocumentClickCapture(ev) {
    if (destroyed) return;
    const anchor = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (anchor) persistNow(simClock || performance.now(), true);
    if (
      ev.target &&
      ev.target.closest &&
      ev.target.closest('summary, [data-drawer-toggle], [data-project-filter], [data-note-filter]')
    ) {
      scheduleDomScan();
    }
  }

  function onDocumentToggleCapture(ev) {
    if (destroyed) return;
    if (ev && ev.target && ev.target.tagName === 'DETAILS') {
      const dRect = ev.target.getBoundingClientRect ? ev.target.getBoundingClientRect() : null;
      const now = simClock || performance.now();
      triggerContentSyncReaction(world, agState, dRect, 'sync', now, scheduleDomScan);
      if (paused) drawFrame(now);
    } else {
      scheduleDomScan();
    }
  }

  function onContentEvent(ev) {
    if (destroyed || !ev || !ev.detail) return;
    const now = simClock || performance.now();
    const immediateRender = paused || prefersReducedMotion() ? drawFrame : null;
    handleContentEvent(world, agState, ev.detail, now, scheduleDomScan, immediateRender);
  }

  function onScroll() {
    if (destroyed) return;
    scheduleDomScan();
    if (detectEssayPage() && !paused && !prefersReducedMotion()) {
      if (agState.scrollCompanion.timer) window.clearTimeout(agState.scrollCompanion.timer);
      agState.scrollCompanion.timer = window.setTimeout(() => {
        if (!destroyed && !paused && !prefersReducedMotion()) {
          runScrollCompanion(world, agState, simClock || performance.now());
        }
      }, 250);
    }
  }

  function onPointerOut(ev) {
    if (!ev.relatedTarget) onLeave();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      hiddenAt = performance.now();
      stopLoop();
      persistNow(hiddenAt, true);
    } else if (!destroyed && !prefersReducedMotion()) {
      const now = performance.now();
      lastNow = 0;
      const fresh = readPersistedState();
      if (fresh && typeof fresh.savedAt === 'number' && fresh.savedAt > agState.lastSavedEpoch && fresh.tabId !== agState.myTabId) {
        syncFromExternalState(fresh, now);
      } else if (hiddenAt > 0) {
        shiftAgentAndWorldTimestamps(world, agState, now - hiddenAt);
      }
      hiddenAt = 0;
      scheduleDomScan();
      if (!paused) startLoop();
    }
  }

  function onPagePersist() {
    persistNow(simClock || performance.now(), true);
  }

  function onStorageEvent(ev) {
    if (destroyed || !ev || ev.key !== STORAGE_KEY || !ev.newValue) return;
    try {
      syncFromExternalState(JSON.parse(ev.newValue), performance.now());
    } catch {}
  }

  function onBroadcastMessage(ev) {
    if (destroyed || !ev || !ev.data) return;
    syncFromExternalState(ev.data, performance.now());
  }

  function onExternalTogglePause() {
    lastExternalPauseTs = performance.now();
    togglePause();
  }

  function onExternalToggleInspector() {
    lastExternalInspectorTs = performance.now();
    toggleInspector();
  }

  function onExternalSpawnSwarm() {
    triggerControlSwarm();
  }

  function onThemeOrMotionChange() {
    if (destroyed) return;
    palette = isDarkMode() ? PALETTES.dark : PALETTES.light;
    applyInspectorTheme();
    renderer.rebuildStaticGrid(palette);

    const now = performance.now();
    if (prefersReducedMotion()) {
      stopLoop();
      updateAmbientMotion(world, 0, true);
      agState.activeSpecial = null;
      agState.swarms.length = 0;
      world.pointer.active = false;
      world.pointer.lampW = 0;
      world.pointer.loupeW = 0;
      world.hoverState.targetBlock = null;
      world.hoverState.activeBlock = null;
      world.hoverState.alpha = 0;
      world.libraryTick.active = false;
      world.libraryTick.alpha = 0;
      agState.citeSight.active = false;
      agState.citeSight.alpha = 0;
      agState.exportPulse.active = false;
      world.cursorTrails.length = 0;
      world.beacons.length = 0;
      world.frontierWaves.length = 0;
      world.dispX.fill(0);
      world.dispY.fill(0);
      world.velX.fill(0);
      world.velY.fill(0);
      world.angOff.fill(0);
      world.angVel.fill(0);
      world.warmth.fill(0);
      world.glyphEnergy.fill(0);
      for (let i = 0; i < agState.agents.length; i += 1) {
        agState.agents[i].state = 'dwell';
        agState.agents[i].path = [];
        agState.agents[i].x = cellCenterX(world, agState.agents[i].col);
        agState.agents[i].y = cellCenterY(world, agState.agents[i].row);
      }
      seedInitialSparks(world, agState.agents, now);
      updateSparks(world, agState.agents, now);
      drawFrame(now);
    } else {
      drawFrame(now);
      if (!paused) startLoop();
    }
  }

  // --- Shared Control Bridge (palette.js, site.js & Playwright QA) ---

  const controlApi = {
    togglePause(force) {
      lastExternalPauseTs = performance.now();
      return togglePause(force);
    },
    isPaused() { return paused; },
    toggleInspector(force) {
      lastExternalInspectorTs = performance.now();
      return toggleInspector(force);
    },
    isInspectorOpen() { return uiState.inspectorOpen; },
    reseed,
    step: stepOnce,
    spawnSwarm: triggerControlSwarm,
    dispatchPacket: triggerControlPacket,
    getRoomMode: detectRoomMode,
    getStatus,
  };
  window.__m2Control = controlApi;

  // Bind observers & listeners
  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    try {
      resizeObserver = new ResizeObserver(() => {
        if (destroyed) return;
        const vw = Math.max(320, window.innerWidth || 1280);
        const vh = Math.max(320, window.innerHeight || 800);
        if (Math.abs(vw - lastObservedW) > 1 || Math.abs(vh - lastObservedH) > 1) {
          resize();
        } else {
          measureGutter(world);
          scheduleDomScan();
        }
      });
      const observeTarget = document.querySelector('main') || document.body;
      if (observeTarget) resizeObserver.observe(observeTarget);
    } catch {
      resizeObserver = null;
    }
  }

  let themeObserver = null;
  if (typeof MutationObserver === 'function' && document.documentElement) {
    try {
      themeObserver = new MutationObserver(onThemeOrMotionChange);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    } catch {
      themeObserver = null;
    }
  }

  let motionMql = null;
  if (typeof window.matchMedia === 'function') {
    try {
      motionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (typeof motionMql.addEventListener === 'function') {
        motionMql.addEventListener('change', onThemeOrMotionChange);
      }
    } catch {
      motionMql = null;
    }
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('dblclick', onDoubleClick, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerout', onPointerOut);
  window.addEventListener('blur', onLeave);
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('pagehide', onPagePersist);
  window.addEventListener('beforeunload', onPagePersist);
  window.addEventListener('storage', onStorageEvent);
  window.addEventListener('a5:theme-change', onThemeOrMotionChange);
  window.addEventListener('a5:content-event', onContentEvent);
  window.addEventListener('m2:toggle-pause', onExternalTogglePause);
  window.addEventListener('m2:toggle-inspector', onExternalToggleInspector);
  window.addEventListener('m2:spawn-swarm', onExternalSpawnSwarm);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('click', onDocumentClickCapture, true);
  document.addEventListener('toggle', onDocumentToggleCapture, { capture: true, passive: true });
  if (broadcastChannel) broadcastChannel.addEventListener('message', onBroadcastMessage);

  resize();

  if (!prefersReducedMotion() && !document.hidden && !paused) {
    startLoop();
  }

  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready.then(() => {
      if (destroyed) return;
      const prevLeft = world.gutter.clearLeft;
      const prevRight = world.gutter.clearRight;
      measureGutter(world);
      if (Math.abs(world.gutter.clearLeft - prevLeft) > 4 || Math.abs(world.gutter.clearRight - prevRight) > 4) {
        const now = performance.now();
        const snap = buildPersistPayload(world, agState, paused, now);
        buildField(world, agState.agents);
        renderer.rebuildStaticGrid(palette);
        applySavedState(world, agState, snap, now, true, prefersReducedMotion());
        seedInitialSparks(world, agState.agents, now);
        updateSparks(world, agState.agents, now);
      } else {
        renderer.rebuildStaticGrid(palette);
        scanDomBlocks(world, agState.agents);
      }
      drawFrame(simClock || performance.now());
    });
  }

  return function destroy() {
    persistNow(simClock || performance.now(), false);
    destroyed = true;
    stopLoop();
    unmountInspectorDom();
    if (domScanTimer) {
      window.clearTimeout(domScanTimer);
      domScanTimer = 0;
    }
    if (agState.scrollCompanion.timer) {
      window.clearTimeout(agState.scrollCompanion.timer);
      agState.scrollCompanion.timer = 0;
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch {}
      resizeObserver = null;
    }
    if (themeObserver) {
      try { themeObserver.disconnect(); } catch {}
      themeObserver = null;
    }
    if (motionMql && typeof motionMql.removeEventListener === 'function') {
      try { motionMql.removeEventListener('change', onThemeOrMotionChange); } catch {}
      motionMql = null;
    }
    if (window.__m2Control === controlApi) {
      try { delete window.__m2Control; } catch { window.__m2Control = undefined; }
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('dblclick', onDoubleClick);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pointerout', onPointerOut);
    window.removeEventListener('blur', onLeave);
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('pagehide', onPagePersist);
    window.removeEventListener('beforeunload', onPagePersist);
    window.removeEventListener('storage', onStorageEvent);
    window.removeEventListener('a5:theme-change', onThemeOrMotionChange);
    window.removeEventListener('a5:content-event', onContentEvent);
    window.removeEventListener('m2:toggle-pause', onExternalTogglePause);
    window.removeEventListener('m2:toggle-inspector', onExternalToggleInspector);
    window.removeEventListener('m2:spawn-swarm', onExternalSpawnSwarm);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('click', onDocumentClickCapture, true);
    document.removeEventListener('toggle', onDocumentToggleCapture, true);
    if (broadcastChannel) {
      try {
        broadcastChannel.removeEventListener('message', onBroadcastMessage);
        broadcastChannel.close();
      } catch {}
      broadcastChannel = null;
    }
    renderer.destroy();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    world.cursorTrails.length = 0;
    world.beacons.length = 0;
    world.frontierWaves.length = 0;
    world.sparks.length = 0;
    world.l1Flips.length = 0;
    world.domBlocks.length = 0;
    world.corridorRows.length = 0;
    agState.swarms.length = 0;
    agState.memoryPins.length = 0;
    agState.agents.length = 0;
  };
}

function bootM2() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__m2Booted) return;
  window.__m2Booted = true;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { mountM2(); }, { once: true });
  } else {
    mountM2();
  }
}

bootM2();
