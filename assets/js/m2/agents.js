/**
 * M2 Blueprint — 5-Agent FSM, Zero-Glitch Smooth Re-Routing, R1–R4 Exploration,
 * P1–P5 Signature Behaviors, C1 Typed ◇ Blackboard, C4 Peer-Review Chord,
 * Moving-Parent P7 Swarms, I1–I3 Content & Scroll Reactions, and < 3 KB Persistence.
 */

import {
  AGENT_MIN_SEP,
  AGENT_SPECS,
  CELL,
  CURIOSITY_COOLDOWN_MS,
  CURIOSITY_LINGER_MS,
  L2_MAX_TILES,
  MINI_TRACE_FADE_MS,
  MINI_TRACE_MAX_SEGS,
  PEER_REVIEW_GAP_MAX,
  PEER_REVIEW_GAP_MIN,
  PIN_MAX_COUNT,
  PIN_TTL_MS,
  SHORT_AWAY_MS,
  STORAGE_KEY,
  SWARM_GAP_MAX,
  SWARM_GAP_MIN,
  SWARM_MAX_MINI_TOTAL,
  TRACE_FADE_MS,
  TRACE_MAX_SEGS,
  clamp,
  clamp01,
  contextualVerbForKind,
  detectEssayPage,
  detectRoomMode,
  easeInOutCubic,
  getRoomProfile,
  lerp,
  randRange,
  round4,
  sampleRoomDwell,
  sampleRoomSpecialGap,
  smoothstep,
  weightedPick,
} from './config.js';
import {
  applyCultivatedListToField,
  applyImpulseBurst,
  cellCenterX,
  cellCenterY,
  cellFreshness,
  clampSideCell,
  clampViewportCell,
  cultivateMarginCluster,
  getLiveBlockRect,
  getOuterMarginRange,
  isOpenMarginX,
  markCellVisited,
  measureGutter,
  pickOneStepToward,
  planManhattanPath,
  scanDomBlocks,
  spawnTargetedSpark,
  triggerL1Flip,
} from './world.js';

export function createAgentState(initialSaved) {
  return {
    agents: [],
    memoryPins: [],
    swarms: [],
    swarmIdSeq: 1,
    nextAutoSwarmAt: 0,
    activeSpecial: null,
    nextSpecialAt: 0,
    nextPeerReviewAt: 0,
    lastSpecialType: '',
    lastP1SenderId: -1,
    lastInspectedEl: null,
    shiftPinCycle: 0,

    // I2 content reactions
    citeSight: {
      active: false,
      alpha: 0,
      rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
      loc: '',
      title: '',
      agentId: 2,
      startedAt: 0,
      checkUntil: 0,
    },
    exportPulse: {
      active: false,
      start: 0,
      dur: 480,
      rect: { left: 0, top: 0, right: 0, bottom: 0 },
    },

    // I3 essay scroll-paced reading companion
    scrollCompanion: {
      timer: 0,
      lastHeadingEl: null,
      lastHeadingText: '',
      lastTargetRow: -1,
      lastAgentId: -1,
    },

    // Persistence & multi-tab sync
    myTabId: Math.random().toString(36).slice(2, 7),
    lastSavePerf: 0,
    lastSavedEpoch: initialSaved && initialSaved.savedAt ? initialSaved.savedAt : 0,
    hasInitializedAgents: false,
    initialSaved: initialSaved || null,
  };
}

export function getAgentById(agState, id) {
  for (let i = 0; i < agState.agents.length; i += 1) {
    if (agState.agents[i].id === id) return agState.agents[i];
  }
  return null;
}

export function countTotalMiniAgents(agState) {
  let n = 0;
  for (let i = 0; i < agState.swarms.length; i += 1) {
    n += agState.swarms[i].minis.length;
  }
  return n;
}

export function hasActiveSwarmForParent(agState, parentId) {
  for (let i = 0; i < agState.swarms.length; i += 1) {
    if (agState.swarms[i].parentId === parentId) return true;
  }
  return false;
}

function minDistToOthers(agState, col, row, excludeAgent, includeDest) {
  let best = 1e9;
  for (let i = 0; i < agState.agents.length; i += 1) {
    const o = agState.agents[i];
    if (o === excludeAgent) continue;
    const dCur = Math.hypot(col - o.col, row - o.row);
    if (dCur < best) best = dCur;
    if (includeDest && o.path && o.path.length) {
      const dst = o.path[o.path.length - 1];
      const dDst = Math.hypot(col - dst.col, row - dst.row);
      if (dDst < best) best = dDst;
    }
  }
  return best;
}

function countCrossingAgents(agState, excludeAgent) {
  let n = 0;
  for (let i = 0; i < agState.agents.length; i += 1) {
    const o = agState.agents[i];
    if (o !== excludeAgent && o.crossing) n += 1;
  }
  return n;
}

function countSideAgents(agState, side, excludeAgent) {
  let n = 0;
  for (let i = 0; i < agState.agents.length; i += 1) {
    const o = agState.agents[i];
    if (o !== excludeAgent && o.side === side) n += 1;
  }
  return n;
}

function pickNextVerb(agent) {
  if (agent.id === 2 && detectRoomMode() === 'library') {
    const libVerbs = ['cite', 'index', 'read'];
    const li = Math.floor(Math.random() * libVerbs.length);
    const lPicked = libVerbs[li];
    return lPicked === agent.verb ? libVerbs[(li + 1) % libVerbs.length] : lPicked;
  }
  const verbs = agent.verbs;
  if (!verbs || verbs.length <= 1) return (verbs && verbs[0]) || 'eval';
  const idx = Math.floor(Math.random() * verbs.length);
  const picked = verbs[idx];
  return picked === agent.verb ? verbs[(idx + 1) % verbs.length] : picked;
}

// --- Persistence (< 3 KB localStorage + BroadcastChannel) ---

export function buildPersistPayload(world, agState, paused, nowPerf) {
  const epochNow = Date.now();
  const savedPins = [];
  for (let pi = 0; pi < agState.memoryPins.length && savedPins.length < PIN_MAX_COUNT; pi += 1) {
    const pin = agState.memoryPins[pi];
    if (pin.expiresAt <= epochNow) continue;
    savedPins.push({
      col: pin.col,
      row: pin.row,
      xFrac: round4(clamp01(cellCenterX(world, pin.col) / Math.max(1, world.view.w))),
      yFrac: round4(clamp01(cellCenterY(world, pin.row) / Math.max(1, world.view.h))),
      targetAgentId: pin.targetAgentId,
      expiresAt: Math.round(pin.expiresAt),
    });
  }

  const savedAgents = [];
  for (let ai = 0; ai < agState.agents.length; ai += 1) {
    const a = agState.agents[ai];
    const trailOut = [];
    const startIdx = Math.max(0, a.trace.length - 5);
    for (let ti = startIdx; ti < a.trace.length; ti += 1) {
      const seg = a.trace[ti];
      const age = Math.max(0, Math.round(nowPerf - seg.createdAt));
      if (age >= TRACE_FADE_MS) continue;
      trailOut.push([seg.c0, seg.r0, seg.c1, seg.r1, age]);
    }

    let tgt = null;
    if (a.state === 'move') {
      if (a.path && a.path.length) {
        const lastPt = a.path[a.path.length - 1];
        tgt = [lastPt.col, lastPt.row];
      } else {
        tgt = [a.toCol, a.toRow];
      }
    }

    savedAgents.push({
      id: a.id,
      col: a.col,
      row: a.row,
      xFrac: round4(clamp01(a.x / Math.max(1, world.view.w))),
      yFrac: round4(clamp01(a.y / Math.max(1, world.view.h))),
      side: a.side,
      phase: a.state,
      target: tgt,
      verb: a.verb,
      trail: trailOut,
    });
  }

  const savedCultivated = [];
  for (let ci = 0; ci < world.cultivated.length && savedCultivated.length < L2_MAX_TILES; ci += 1) {
    const ct = world.cultivated[ci];
    savedCultivated.push([ct.col, ct.row, ct.kind, ct.xFrac, ct.yFrac]);
  }

  const out = {
    v: 1,
    noiseSeed: world.sessionSeed,
    savedAt: epochNow,
    tabId: agState.myTabId,
    w: world.view.w,
    h: world.view.h,
    pins: savedPins,
    cultivated: savedCultivated,
    agents: savedAgents,
  };
  if (paused) out.paused = true;
  return out;
}

export function saveState(world, agState, paused, broadcastChannel, nowPerf, forceBroadcast) {
  if (!agState.agents.length) return;
  const payload = buildPersistPayload(world, agState, paused, nowPerf);
  agState.lastSavePerf = nowPerf;
  agState.lastSavedEpoch = payload.savedAt;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {}
  if (broadcastChannel && forceBroadcast) {
    try {
      broadcastChannel.postMessage(payload);
    } catch {}
  }
}

// --- Universal Zero-Glitch Re-Router & Step Primitives ---

export function beginNextStep(world, agent, now) {
  if (!agent.path.length) return false;
  const next = agent.path.shift();
  agent.fromCol = agent.col;
  agent.fromRow = agent.row;
  agent.toCol = next.col;
  agent.toRow = next.row;
  agent.state = 'move';
  agent.stepStart = now;
  const stepMult = agent.summoned ? 1 : getRoomProfile().stepDurMult;
  agent.stepDur = agent.summoned ? randRange(205, 265) : randRange(440, 680) * stepMult;
  return true;
}

// Universal zero-glitch re-router: NEVER snaps/teleports an in-flight mid-step agent!
export function routeAgentSmoothly(world, agState, agent, toCol, toRow, opts, now) {
  const o = opts || {};
  const target = clampViewportCell(world, toCol, toRow);

  if (agent.state === 'move') {
    const tailPath = planManhattanPath(
      world,
      agent.toCol,
      agent.toRow,
      target.col,
      target.row,
      agState.agents,
      agent,
      Boolean(o.isCrossColumn),
      Boolean(o.emitFrontier),
      now
    );
    agent.path = tailPath;
    if (o.side) agent.side = o.side;
    if (typeof o.crossing === 'boolean') agent.crossing = o.crossing;
    if (typeof o.summoned === 'boolean') agent.summoned = o.summoned;
    if (typeof o.contextVerb === 'string') agent.pendingContextVerb = o.contextVerb;
    return true;
  }

  if (agent.col === target.col && agent.row === target.row) {
    agent.path = [];
    if (typeof o.summoned === 'boolean') agent.summoned = o.summoned;
    return false;
  }

  const path = planManhattanPath(
    world,
    agent.col,
    agent.row,
    target.col,
    target.row,
    agState.agents,
    agent,
    Boolean(o.isCrossColumn),
    Boolean(o.emitFrontier),
    now
  );
  if (!path.length) return false;
  if (o.side) agent.side = o.side;
  if (typeof o.crossing === 'boolean') agent.crossing = o.crossing;
  if (typeof o.summoned === 'boolean') agent.summoned = o.summoned;
  if (typeof o.contextVerb === 'string') agent.pendingContextVerb = o.contextVerb;
  agent.path = path;
  beginNextStep(world, agent, now);
  return true;
}

function pushTraceSegment(world, agent, c0, r0, c1, r1, createdAt) {
  agent.trace.push({
    c0,
    r0,
    c1,
    r1,
    x0: cellCenterX(world, c0),
    y0: cellCenterY(world, r0),
    x1: cellCenterX(world, c1),
    y1: cellCenterY(world, r1),
    createdAt,
  });
  if (agent.trace.length > TRACE_MAX_SEGS) agent.trace.shift();
}

function seedInitialTrace(world, agent, now) {
  const minC = agent.side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = agent.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  let c = agent.col;
  let r = agent.row;
  const dirs = agent.side === 'left'
    ? [[-1, 0], [0, -1], [0, -1]]
    : [[1, 0], [0, 1], [0, 1]];

  const nodes = [{ col: c, row: r }];
  for (let i = 0; i < dirs.length; i += 1) {
    let nc = clamp(c + dirs[i][0], minC, maxC);
    let nr = clamp(r + dirs[i][1], world.grid.topMinRow, world.grid.bottomMaxRow);
    if (nc === c && nr === r) {
      nc = clamp(c - dirs[i][0], minC, maxC);
      nr = clamp(r - dirs[i][1], world.grid.topMinRow, world.grid.bottomMaxRow);
    }
    if (nc !== c || nr !== r) {
      nodes.unshift({ col: nc, row: nr });
      c = nc;
      r = nr;
    }
  }
  agent.trace = [];
  for (let k = 0; k < nodes.length - 1; k += 1) {
    const age = (nodes.length - 1 - k) * 440;
    pushTraceSegment(world, agent, nodes[k].col, nodes[k].row, nodes[k + 1].col, nodes[k + 1].row, now - age);
  }
}

export function pulseEvalNeighbors(world, agent, progress) {
  const offsets = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [-1, -1], [1, -1], [-1, 1],
  ];
  const burstLevel = progress < 0.35 ? 0.36 : progress < 0.72 ? 0.64 : 0.94;
  for (let i = 0; i < offsets.length; i += 1) {
    const c = agent.col + offsets[i][0];
    const r = agent.row + offsets[i][1];
    if (c < 1 || c > world.grid.cols - 2 || r < world.grid.topMinRow || r > world.grid.bottomMaxRow) continue;
    const idx = r * world.grid.cols + c;
    const isCardinal = i < 4;
    if (!isCardinal && world.cellNoise[idx] < 0.46) continue;
    if (Math.random() > (isCardinal ? 0.62 : 0.34)) continue;

    const amp = burstLevel * (isCardinal ? 0.86 : 0.58);
    if (amp > world.glyphEnergy[idx]) {
      world.glyphEnergy[idx] = amp;
      world.glyphMode[idx] = agent.glyphMode;
    }
    if (amp * 0.82 > world.warmth[idx]) {
      world.warmth[idx] = amp * 0.82;
      world.cellInk[idx] = agent.inkIdx;
    }
  }
}

export function triggerArrivalPulse(world, agent, now, checkDur) {
  agent.arrivalPulseStart = now;
  agent.arrivalCheckUntil = now + (typeof checkDur === 'number' ? checkDur : 1500);
  pulseEvalNeighbors(world, agent, 0.95);
}

// --- R1–R4 Target Selection (with I1 Room Personality) ---

export function pickPocketTarget(world, agState, agent, now) {
  const tNow = typeof now === 'number' ? now : performance.now();
  const profile = getRoomProfile();

  // C1: matching specialist prioritizes its typed ◇ pin
  if (agState.memoryPins.length) {
    const epochNow = Date.now();
    for (let pi = 0; pi < agState.memoryPins.length; pi += 1) {
      const pin = agState.memoryPins[pi];
      if (pin.expiresAt <= epochNow + 1200) continue;
      if (pin.targetAgentId !== agent.id) continue;
      if (pin.col === agent.col && pin.row === agent.row) continue;
      if (pin.claimedBy !== -1 && pin.claimedBy !== agent.id) continue;

      const pSide = cellCenterX(world, pin.col) < world.view.w * 0.5 ? 'left' : 'right';
      if (!profile.allowAutonomousCrossColumn && pSide !== agent.side) continue;

      pin.claimedBy = agent.id;
      pin.claimedAt = tNow;
      const specObj = AGENT_SPECS[agent.id] || AGENT_SPECS[0];
      return {
        col: pin.col,
        row: pin.row,
        side: pSide,
        crossing: pSide !== agent.side,
        contextVerb: specObj.claimVerb || 'verify',
        claimingPin: true,
      };
    }
  }

  // R1: ~80% short local hops (2–4 cells), ~20% long transits (10–18 cells / cross-corridor)
  const isLongTransit = Math.random() < 0.20;
  let targetSide = agent.side;
  let isCrossing = false;
  if (
    profile.allowAutonomousCrossColumn &&
    isLongTransit &&
    !world.grid.narrowMode &&
    countCrossingAgents(agState, agent) === 0
  ) {
    const sameCount = countSideAgents(agState, agent.side, agent);
    const crossProb = sameCount >= 3 ? 0.65 : sameCount === 0 ? 0.20 : 0.48;
    if (Math.random() < crossProb) {
      targetSide = agent.side === 'left' ? 'right' : 'left';
      isCrossing = true;
    }
  }

  let minC = targetSide === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  let maxC = targetSide === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  if (profile.outerMarginOnly && !world.grid.narrowMode) {
    const outerRng = getOuterMarginRange(world, targetSide);
    minC = outerRng.minC;
    maxC = outerRng.maxC;
  }
  if (maxC < minC) {
    return { col: agent.col, row: agent.row, side: agent.side, crossing: false };
  }

  // R4: ~35% real visible DOM landmarks (skipped in ultra-quiet /cv/ recruiter mode)
  if (!profile.outerMarginOnly && !world.grid.narrowMode && world.domBlocks.length && Math.random() < 0.35) {
    const domCands = [];
    const marginCol = targetSide === 'left'
      ? Math.max(minC, maxC - (Math.random() < 0.45 ? 1 : 0))
      : Math.min(maxC, minC + (Math.random() < 0.45 ? 1 : 0));

    for (let di = 0; di < world.domBlocks.length; di += 1) {
      const blk = world.domBlocks[di];
      const dRow = clamp(
        Math.floor((blk.midY - world.grid.originY) / CELL),
        world.grid.topMinRow,
        world.grid.bottomMaxRow
      );
      const dist = Math.abs(marginCol - agent.col) + Math.abs(dRow - agent.row);
      if (dist < 2) continue;
      const dIdx = dRow * world.grid.cols + marginCol;
      const fresh = cellFreshness(world, dIdx, tNow);
      const sep = minDistToOthers(agState, marginCol, dRow, agent, true);
      const rep = sep < 2.8 ? 0.02 : smoothstep(2.8, 5.0, sep);
      const semanticBoost = blk.kind === 'prose' ? 0.85 : 1.35;
      const distFit = isLongTransit ? (dist >= 8 ? 1.3 : 0.45) : (dist <= 6 ? 1.35 : 0.55);
      const wDom = semanticBoost * fresh * rep * distFit;
      if (wDom > 0.02) {
        domCands.push({
          col: marginCol,
          row: dRow,
          side: targetSide,
          crossing: isCrossing,
          contextVerb: contextualVerbForKind(blk.kind),
          w: wDom,
        });
      }
    }
    if (domCands.length) return weightedPick(domCands);
  }

  // R4 (~65%): high-noise margin pockets weighted by R1 Lévy band × R2 recency freshness × peer repulsion
  const pockets = targetSide === 'left' ? world.leftPockets : world.rightPockets;
  const weighted = [];
  const fallbackWeighted = [];

  for (let i = 0; i < pockets.length; i += 1) {
    const p = pockets[i];
    if (p.col < minC || p.col > maxC) continue;
    const dSelf = Math.abs(p.col - agent.col) + Math.abs(p.row - agent.row);
    if (dSelf < 2) continue;

    const sepP = minDistToOthers(agState, p.col, p.row, agent, true);
    const repP = sepP < 3.0 ? 0.015 : sepP < AGENT_MIN_SEP ? 0.25 : smoothstep(3.2, 5.4, sepP);
    const freshP = cellFreshness(world, p.idx, tNow);
    const interestP = 0.25 + 0.75 * p.n;
    const baseW = interestP * freshP * repP;

    const inLevyBand = isCrossing
      ? Math.abs(p.row - agent.row) <= 10
      : isLongTransit
        ? dSelf >= 10 && dSelf <= 18
        : dSelf >= 2 && dSelf <= 5;

    if (inLevyBand && sepP >= 3.2) {
      weighted.push({ col: p.col, row: p.row, side: targetSide, crossing: isCrossing, w: baseW });
    } else if (dSelf <= 18) {
      fallbackWeighted.push({ col: p.col, row: p.row, side: targetSide, crossing: isCrossing, w: baseW * 0.5 });
    }
  }

  if (weighted.length) return weightedPick(weighted);
  if (fallbackWeighted.length) return weightedPick(fallbackWeighted);

  const randC = Math.floor(randRange(minC, maxC + 0.99));
  const randR = Math.floor(randRange(world.grid.topMinRow, world.grid.bottomMaxRow + 0.99));
  return {
    col: clamp(randC, minC, maxC),
    row: clamp(randR, world.grid.topMinRow, world.grid.bottomMaxRow),
    side: targetSide,
    crossing: isCrossing,
  };
}

// --- Agent Creation & State Restoration ---

function createAgentFromCell(world, spec, side, cell, verb, now, staggerMs) {
  markCellVisited(world, cell.col, cell.row, now);
  const profile = getRoomProfile();
  return {
    id: spec.id,
    inkIdx: spec.id,
    label: spec.label,
    side,
    verbs: spec.verbs,
    verb: verb || spec.initVerb,
    pendingContextVerb: '',
    briefVerb: '',
    briefVerbUntil: -9999,
    glyphMode: spec.id + 1,
    col: cell.col,
    row: cell.row,
    fromCol: cell.col,
    fromRow: cell.row,
    toCol: cell.col,
    toRow: cell.row,
    x: cellCenterX(world, cell.col),
    y: cellCenterY(world, cell.row),
    state: 'dwell',
    summoned: false,
    crossing: false,
    stepStart: now,
    stepDur: randRange(440, 680) * profile.stepDurMult,
    dwellStart: now - staggerMs,
    dwellDur: sampleRoomDwell(),
    lastEvalPulse: now - 260,
    arrivalPulseStart: -9999,
    arrivalCheckUntil: -9999,
    path: [],
    trace: [],
  };
}

function createFreshAgent(world, agState, spec, tierCount, now, startMoving, staggerMs) {
  const side = spec.homeSide;
  const profile = getRoomProfile();
  let minC = side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  let maxC = side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  if (profile.outerMarginOnly && !world.grid.narrowMode) {
    const outerRng = getOuterMarginRange(world, side);
    minC = outerRng.minC;
    maxC = outerRng.maxC;
  }
  const pockets = side === 'left' ? world.leftPockets : world.rightPockets;

  const bandY = tierCount === 5 ? spec.bandY5 : tierCount === 4 ? spec.bandY4 : spec.bandY2;
  const idealRow = Math.round(lerp(world.grid.topMinRow, world.grid.bottomMaxRow, bandY));
  const idealCol = profile.outerMarginOnly
    ? Math.round(lerp(minC, maxC, side === 'left' ? 0.35 : 0.65))
    : Math.round(lerp(minC, maxC, side === 'left' ? 0.56 : 0.44));

  let best = { col: clamp(idealCol, minC, maxC), row: clamp(idealRow, world.grid.topMinRow, world.grid.bottomMaxRow) };
  let bestScore = 1e9;
  for (let i = 0; i < pockets.length; i += 1) {
    const p = pockets[i];
    if (p.col < minC || p.col > maxC) continue;
    const sep = minDistToOthers(agState, p.col, p.row, null, false);
    const sepPenalty = sep < AGENT_MIN_SEP ? (AGENT_MIN_SEP - sep) * 40 : 0;
    const score = Math.abs(p.col - idealCol) * 1.3 + Math.abs(p.row - idealRow) + sepPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = { col: clamp(p.col, minC, maxC), row: clamp(p.row, world.grid.topMinRow, world.grid.bottomMaxRow) };
    }
  }

  const agent = createAgentFromCell(world, spec, side, best, spec.initVerb, now, staggerMs);
  seedInitialTrace(world, agent, now);

  if (startMoving) {
    const target = pickPocketTarget(world, agState, agent, now);
    routeAgentSmoothly(world, agState, agent, target.col, target.row, {
      side: target.side,
      crossing: target.crossing,
      isCrossColumn: target.crossing,
      contextVerb: target.contextVerb || '',
    }, now);
  }
  return agent;
}

function advanceAwaySteps(world, agState, agent, now, reducedMotion) {
  const target = pickPocketTarget(world, agState, agent, now);
  const fullPath = planManhattanPath(
    world,
    agent.col,
    agent.row,
    target.col,
    target.row,
    agState.agents,
    agent,
    false,
    false,
    now
  );
  const steps = Math.min(fullPath.length, 2 + Math.floor(Math.random() * 3));
  agent.trace = [];
  let c = agent.col;
  let r = agent.row;
  for (let i = 0; i < steps; i += 1) {
    const nxt = fullPath[i];
    const age = (steps - i) * 460;
    pushTraceSegment(world, agent, c, r, nxt.col, nxt.row, now - age);
    markCellVisited(world, nxt.col, nxt.row, now - age);
    c = nxt.col;
    r = nxt.row;
  }
  agent.col = c;
  agent.row = r;
  agent.fromCol = c;
  agent.fromRow = r;
  agent.toCol = c;
  agent.toRow = r;
  agent.x = cellCenterX(world, c);
  agent.y = cellCenterY(world, r);
  agent.verb = pickNextVerb(agent);
  if (steps < fullPath.length && !reducedMotion) {
    agent.path = fullPath.slice(steps);
    beginNextStep(world, agent, now);
  } else {
    agent.state = 'dwell';
    agent.dwellStart = now - 500;
    agent.dwellDur = sampleRoomDwell();
  }
}

function restorePinsFromSaved(world, agState, saved, sameSize, tierCount) {
  agState.memoryPins = [];
  if (!saved || !Array.isArray(saved.pins)) return;
  const epochNow = Date.now();
  for (let i = 0; i < saved.pins.length && agState.memoryPins.length < PIN_MAX_COUNT; i += 1) {
    const sp = saved.pins[i];
    if (!sp || typeof sp.expiresAt !== 'number' || sp.expiresAt <= epochNow) continue;
    let mapped;
    if (sameSize && typeof sp.col === 'number' && typeof sp.row === 'number') {
      mapped = clampViewportCell(world, Math.round(sp.col), Math.round(sp.row));
    } else {
      const px = (typeof sp.xFrac === 'number' ? clamp01(sp.xFrac) : 0.85) * world.view.w;
      const py = (typeof sp.yFrac === 'number' ? clamp01(sp.yFrac) : 0.4) * world.view.h;
      mapped = clampViewportCell(
        world,
        Math.floor((px - world.grid.originX) / CELL),
        Math.floor((py - world.grid.originY) / CELL)
      );
    }
    const targetId = typeof sp.targetAgentId === 'number' && sp.targetAgentId >= 0 && sp.targetAgentId < tierCount
      ? sp.targetAgentId
      : (1 < tierCount ? 1 : 0);
    agState.memoryPins.push({
      col: mapped.col,
      row: mapped.row,
      targetAgentId: targetId,
      claimedBy: -1,
      claimedAt: 0,
      createdAt: Math.max(0, sp.expiresAt - PIN_TTL_MS),
      expiresAt: sp.expiresAt,
    });
  }
}

function restoreCultivatedFromSaved(world, saved, sameSize) {
  world.cultivated = [];
  if (saved && Array.isArray(saved.cultivated)) {
    for (let i = 0; i < saved.cultivated.length && world.cultivated.length < L2_MAX_TILES; i += 1) {
      const entry = saved.cultivated[i];
      if (!Array.isArray(entry) || entry.length < 3) continue;
      const kind = clamp(Math.round(entry[2]), 0, 3);
      let mapped;
      if (sameSize) {
        mapped = clampViewportCell(world, Math.round(entry[0]), Math.round(entry[1]));
      } else {
        const px = (typeof entry[3] === 'number' ? clamp01(entry[3]) : 0.12) * world.view.w;
        const py = (typeof entry[4] === 'number' ? clamp01(entry[4]) : 0.5) * world.view.h;
        mapped = clampViewportCell(
          world,
          Math.floor((px - world.grid.originX) / CELL),
          Math.floor((py - world.grid.originY) / CELL)
        );
      }
      world.cultivated.push({
        col: mapped.col,
        row: mapped.row,
        kind,
        xFrac: round4(clamp01(cellCenterX(world, mapped.col) / Math.max(1, world.view.w))),
        yFrac: round4(clamp01(cellCenterY(world, mapped.row) / Math.max(1, world.view.h))),
      });
    }
  }
  applyCultivatedListToField(world);
}

export function applySavedState(world, agState, saved, now, isLiveSync, reducedMotion) {
  const tierCount = world.view.w >= 1400 ? 5 : world.view.w >= 1200 ? 4 : 2;
  const elapsedAway = saved && typeof saved.savedAt === 'number'
    ? Math.max(0, Date.now() - saved.savedAt)
    : 0;
  const sameSize =
    saved &&
    typeof saved.w === 'number' &&
    typeof saved.h === 'number' &&
    Math.abs(saved.w - world.view.w) <= 24 &&
    Math.abs(saved.h - world.view.h) <= 24;

  restorePinsFromSaved(world, agState, saved, sameSize, tierCount);
  restoreCultivatedFromSaved(world, saved, sameSize);

  const savedById = {};
  if (saved && Array.isArray(saved.agents)) {
    for (let si = 0; si < saved.agents.length; si += 1) {
      const sa = saved.agents[si];
      if (sa && typeof sa.id === 'number') savedById[sa.id] = sa;
    }
  }

  agState.agents = [];
  for (let i = 0; i < tierCount; i += 1) {
    const spec = AGENT_SPECS[i];
    const rec = savedById[spec.id];

    if (!rec) {
      const startMoving = !reducedMotion && (i === 0 || i === 3);
      const staggerMs = reducedMotion ? 600 : (i * 520) % 1500;
      agState.agents.push(createFreshAgent(world, agState, spec, tierCount, now, startMoving, staggerMs));
      continue;
    }

    const side = rec.side === 'right' ? 'right' : rec.side === 'left' ? 'left' : spec.homeSide;
    let mappedCell;
    if (sameSize && typeof rec.col === 'number' && typeof rec.row === 'number') {
      mappedCell = clampViewportCell(world, Math.round(rec.col), Math.round(rec.row));
    } else {
      const px = (typeof rec.xFrac === 'number' ? clamp01(rec.xFrac) : (side === 'left' ? 0.14 : 0.86)) * world.view.w;
      const py = (typeof rec.yFrac === 'number' ? clamp01(rec.yFrac) : spec.bandY5) * world.view.h;
      mappedCell = clampViewportCell(
        world,
        Math.floor((px - world.grid.originX) / CELL),
        Math.floor((py - world.grid.originY) / CELL)
      );
    }

    const verb = typeof rec.verb === 'string' && rec.verb.length <= 10 ? rec.verb : spec.initVerb;
    const ag = createAgentFromCell(world, spec, side, mappedCell, verb, now, (i * 420) % 1200);

    if (elapsedAway < SHORT_AWAY_MS) {
      if (sameSize && Array.isArray(rec.trail) && rec.trail.length) {
        for (let ti = 0; ti < rec.trail.length; ti += 1) {
          const tr = rec.trail[ti];
          if (!Array.isArray(tr) || tr.length < 5) continue;
          const adjAge = clamp(tr[4] + Math.min(elapsedAway, 450), 0, TRACE_FADE_MS - 120);
          if (adjAge < TRACE_FADE_MS) {
            const sc0 = clamp(Math.round(tr[0]), 0, world.grid.cols - 1);
            const sr0 = clamp(Math.round(tr[1]), 0, world.grid.rows - 1);
            const sc1 = clamp(Math.round(tr[2]), 0, world.grid.cols - 1);
            const sr1 = clamp(Math.round(tr[3]), 0, world.grid.rows - 1);
            pushTraceSegment(world, ag, sc0, sr0, sc1, sr1, now - adjAge);
          }
        }
      } else if (!isLiveSync) {
        seedInitialTrace(world, ag, now);
      }

      if (!reducedMotion && rec.phase === 'move' && Array.isArray(rec.target) && rec.target.length === 2) {
        const tgtCell = sameSize
          ? clampViewportCell(world, Math.round(rec.target[0]), Math.round(rec.target[1]))
          : clampSideCell(world, side, Math.round(rec.target[0]), Math.round(rec.target[1]));
        const crosses =
          (ag.x < world.gutter.clearLeft && cellCenterX(world, tgtCell.col) > world.gutter.clearRight) ||
          (ag.x > world.gutter.clearRight && cellCenterX(world, tgtCell.col) < world.gutter.clearLeft);
        ag.crossing = crosses;
        ag.path = planManhattanPath(world, ag.col, ag.row, tgtCell.col, tgtCell.row, agState.agents, ag, crosses, false, now);
        if (ag.path.length) beginNextStep(world, ag, now);
      }
    } else {
      advanceAwaySteps(world, agState, ag, now, reducedMotion);
    }

    agState.agents.push(ag);
  }

  agState.hasInitializedAgents = true;
  if (saved && typeof saved.savedAt === 'number' && saved.savedAt > agState.lastSavedEpoch) {
    agState.lastSavedEpoch = saved.savedAt;
  }
}

export function initAgents(world, agState, now, reducedMotion, paused, saveFn) {
  if (!agState.hasInitializedAgents && agState.initialSaved) {
    applySavedState(world, agState, agState.initialSaved, now, false, reducedMotion);
    agState.initialSaved = null;
    if (saveFn) saveFn(now, false);
    return;
  }

  if (agState.hasInitializedAgents && agState.agents.length) {
    const snapshot = buildPersistPayload(world, agState, paused, now);
    applySavedState(world, agState, snapshot, now, true, reducedMotion);
    return;
  }

  agState.agents = [];
  agState.memoryPins = [];
  world.cultivated = [];
  const tierCount = world.view.w >= 1400 ? 5 : world.view.w >= 1200 ? 4 : 2;
  for (let i = 0; i < tierCount; i += 1) {
    const spec = AGENT_SPECS[i];
    const startMoving = !reducedMotion && (i === 0 || i === 3);
    const staggerMs = reducedMotion ? 600 : (i * 520) % 1500;
    agState.agents.push(createFreshAgent(world, agState, spec, tierCount, now, startMoving, staggerMs));
  }
  agState.hasInitializedAgents = true;
  if (saveFn) saveFn(now, false);
}

// --- C1 Typed Stigmergic Blackboard & Click Summon ---

function clearPinForAgent(agState, agent) {
  for (let i = agState.memoryPins.length - 1; i >= 0; i -= 1) {
    const pin = agState.memoryPins[i];
    if (pin.col === agent.col && pin.row === agent.row && (pin.targetAgentId === agent.id || pin.claimedBy === agent.id)) {
      agState.memoryPins.splice(i, 1);
      return true;
    }
  }
  return false;
}

function dropTypedMemoryPin(agState, col, row, targetAgentId) {
  const epochNow = Date.now();
  for (let i = 0; i < agState.memoryPins.length; i += 1) {
    if (agState.memoryPins[i].col === col && agState.memoryPins[i].row === row) {
      agState.memoryPins[i].targetAgentId = targetAgentId;
      agState.memoryPins[i].expiresAt = epochNow + PIN_TTL_MS;
      return agState.memoryPins[i];
    }
  }
  const pin = {
    col,
    row,
    targetAgentId,
    claimedBy: -1,
    claimedAt: 0,
    createdAt: epochNow,
    expiresAt: epochNow + PIN_TTL_MS,
  };
  agState.memoryPins.push(pin);
  while (agState.memoryPins.length > PIN_MAX_COUNT) agState.memoryPins.shift();
  return pin;
}

function pickSpecialistForDrop(agState, dropperId) {
  const mode = detectRoomMode();
  const preferred = mode === 'library'
    ? [2, 1, 3, 4, 0]
    : mode === 'projects'
      ? [0, 3, 1, 2, 4]
      : mode === 'notes'
        ? [2, 1, 0, 3, 4]
        : [1, 2, 3, 4, 0];
  const cands = [];
  for (let i = 0; i < preferred.length; i += 1) {
    const id = preferred[i];
    if (id === dropperId) continue;
    if (getAgentById(agState, id)) cands.push(id);
  }
  if (!cands.length) return dropperId >= 0 ? dropperId : 0;
  if (mode === 'library' && cands[0] === 2 && Math.random() < 0.72) return 2;
  if (cands.length >= 2 && Math.random() < 0.68) return cands[Math.random() < 0.5 ? 0 : 1];
  return cands[Math.floor(Math.random() * cands.length)];
}

export function dropInteractiveSpecialistPin(world, agState, mx, my, now, saveFn) {
  if (!agState.agents.length) return;
  const rawCol = Math.floor((mx - world.grid.originX) / CELL);
  const rawRow = Math.floor((my - world.grid.originY) / CELL);
  const target = clampViewportCell(world, rawCol, rawRow);

  const order = [1, 2, 3, 4, 0];
  const available = [];
  for (let i = 0; i < order.length; i += 1) {
    if (getAgentById(agState, order[i])) available.push(order[i]);
  }
  const specialistId = available[agState.shiftPinCycle % available.length];
  agState.shiftPinCycle += 1;

  const pin = dropTypedMemoryPin(agState, target.col, target.row, specialistId);
  const specialist = getAgentById(agState, specialistId);
  const tx = cellCenterX(world, target.col);
  const ty = cellCenterY(world, target.row);

  world.beacons.push({ col: target.col, row: target.row, x: tx, y: ty, start: now, inkIdx: specialistId });
  if (world.beacons.length > 6) world.beacons.shift();

  applyImpulseBurst(world, tx, ty, specialistId, specialistId + 1, 120);

  if (
    specialist &&
    !(agState.activeSpecial && (agState.activeSpecial.agentId === specialist.id || agState.activeSpecial.peerId === specialist.id))
  ) {
    pin.claimedBy = specialist.id;
    pin.claimedAt = now;
    const pSide = tx < world.view.w * 0.5 ? 'left' : 'right';
    const crosses =
      (specialist.x < world.gutter.clearLeft && tx > world.gutter.clearRight) ||
      (specialist.x > world.gutter.clearRight && tx < world.gutter.clearLeft);
    const specObj = AGENT_SPECS[specialist.id] || AGENT_SPECS[0];
    routeAgentSmoothly(world, agState, specialist, target.col, target.row, {
      side: pSide,
      crossing: crosses,
      isCrossColumn: crosses,
      emitFrontier: true,
      contextVerb: specObj.claimVerb || 'verify',
    }, now);
  }
  if (saveFn) saveFn(now, false);
}

export function summonAgentTo(world, agState, mx, my, now) {
  if (!agState.agents.length) return;
  const rawCol = Math.floor((mx - world.grid.originX) / CELL);
  const rawRow = Math.floor((my - world.grid.originY) / CELL);
  const target = clampViewportCell(world, rawCol, rawRow);

  let chosen = null;
  let bestScore = 1e9;
  for (let i = 0; i < agState.agents.length; i += 1) {
    const ag = agState.agents[i];
    const dist = Math.abs(ag.col - target.col) + Math.abs(ag.row - target.row);
    const busyPenalty = ag.summoned ? 5 : 0;
    if (dist + busyPenalty < bestScore) {
      bestScore = dist + busyPenalty;
      chosen = ag;
    }
  }
  if (!chosen) return;

  const tx = cellCenterX(world, target.col);
  const ty = cellCenterY(world, target.row);
  world.beacons.push({ col: target.col, row: target.row, x: tx, y: ty, start: now, inkIdx: chosen.inkIdx });
  if (world.beacons.length > 6) world.beacons.shift();

  applyImpulseBurst(world, tx, ty, chosen.inkIdx, chosen.glyphMode, 145);

  if (chosen.state === 'dwell' && chosen.col === target.col && chosen.row === target.row) {
    chosen.path = [];
    chosen.summoned = false;
    chosen.crossing = false;
    chosen.verb = pickNextVerb(chosen);
    chosen.dwellStart = now;
    chosen.dwellDur = 2400;
    triggerArrivalPulse(world, chosen, now);
    return;
  }

  const targetSide = tx < world.view.w * 0.5 ? 'left' : 'right';
  const crossesCenter =
    (chosen.x < world.gutter.clearLeft && tx > world.gutter.clearRight) ||
    (chosen.x > world.gutter.clearRight && tx < world.gutter.clearLeft);

  routeAgentSmoothly(world, agState, chosen, target.col, target.row, {
    side: targetSide,
    crossing: crossesCenter,
    isCrossColumn: crossesCenter,
    emitFrontier: true,
    summoned: true,
  }, now);
}

// --- P7 Moving-Parent Autonomous Mini-Agent Swarms ---

export function spawnMovingSwarm(world, agState, parentAgent, now, focusCell, desiredCount, reducedMotion) {
  if (!parentAgent || reducedMotion) return null;

  const maxSwarms = world.view.w >= 1200 ? 2 : 1;
  let count = typeof desiredCount === 'number' ? clamp(desiredCount, 4, 6) : (4 + Math.floor(Math.random() * 3));

  let budget = SWARM_MAX_MINI_TOTAL - countTotalMiniAgents(agState);
  if (budget < 4) {
    if (!focusCell && !desiredCount) return null;
    while (agState.swarms.length && SWARM_MAX_MINI_TOTAL - countTotalMiniAgents(agState) < count) {
      agState.swarms.shift();
    }
    budget = SWARM_MAX_MINI_TOTAL - countTotalMiniAgents(agState);
  }
  if (agState.swarms.length >= maxSwarms) {
    if (!focusCell && !desiredCount) return null;
    while (agState.swarms.length >= maxSwarms) agState.swarms.shift();
  }
  count = Math.min(count, Math.max(0, SWARM_MAX_MINI_TOTAL - countTotalMiniAgents(agState)));
  if (count < 2) return null;

  // Parent NEVER freezes — ensure it keeps walking normally!
  if (parentAgent.state === 'dwell' && !parentAgent.path.length) {
    const nextWalk = pickPocketTarget(world, agState, parentAgent, now);
    routeAgentSmoothly(world, agState, parentAgent, nextWalk.col, nextWalk.row, {
      side: nextWalk.side,
      crossing: nextWalk.crossing,
      isCrossColumn: nextWalk.crossing,
      contextVerb: nextWalk.contextVerb || '',
    }, now);
  }

  const anchorC = focusCell ? focusCell.col : parentAgent.col;
  const anchorR = focusCell ? focusCell.row : parentAgent.row;
  let minC = parentAgent.side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  let maxC = parentAgent.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  if (focusCell) {
    const fSide = cellCenterX(world, focusCell.col) < world.view.w * 0.5 ? 'left' : 'right';
    minC = fSide === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
    maxC = fSide === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  }

  const targets = [];
  if (focusCell && (focusCell.col !== parentAgent.col || focusCell.row !== parentAgent.row)) {
    targets.push({ col: focusCell.col, row: focusCell.row });
  }

  const swarmProfile = getRoomProfile();
  let attempts = 0;
  while (targets.length < count && attempts < 60) {
    attempts += 1;
    const allowCorridorPeek =
      swarmProfile.allowAutonomousCrossColumn && !world.grid.narrowMode && attempts > 12 && Math.random() < 0.20;
    const angle = Math.random() * Math.PI * 2;
    const dist = randRange(3.2, 8.8);
    let candC = Math.round(anchorC + Math.cos(angle) * dist);
    let candR = Math.round(anchorR + Math.sin(angle) * dist);

    if (allowCorridorPeek && world.corridorRows.length) {
      candR = world.corridorRows[Math.floor(Math.random() * world.corridorRows.length)];
      candC = clamp(candC, 1, Math.max(1, world.grid.cols - 2));
    } else {
      candC = clamp(candC, minC, maxC);
      candR = clamp(candR, world.grid.topMinRow, world.grid.bottomMaxRow);
    }

    if (Math.abs(candC - parentAgent.col) + Math.abs(candR - parentAgent.row) < 3) continue;

    let dup = false;
    for (let ti = 0; ti < targets.length; ti += 1) {
      if (Math.abs(targets[ti].col - candC) + Math.abs(targets[ti].row - candR) < 2) {
        dup = true;
        break;
      }
    }
    if (dup) continue;
    targets.push({ col: candC, row: candR });
  }

  const fallbacks = [[3, -2], [-3, 2], [3, 2], [-3, -2], [0, -4], [0, 4]];
  for (let fi = 0; fi < fallbacks.length && targets.length < count; fi += 1) {
    const fc = clampViewportCell(world, parentAgent.col + fallbacks[fi][0], parentAgent.row + fallbacks[fi][1]);
    if (fc.col !== parentAgent.col || fc.row !== parentAgent.row) targets.push(fc);
  }
  if (!targets.length) return null;

  const minis = [];
  for (let mi = 0; mi < targets.length; mi += 1) {
    const tgt = targets[mi];
    const mPath = planManhattanPath(world, parentAgent.col, parentAgent.row, tgt.col, tgt.row, agState.agents, null, false, false, now);
    if (!mPath.length) continue;
    const firstStep = mPath.shift();
    minis.push({
      phase: 'outbound',
      col: parentAgent.col,
      row: parentAgent.row,
      fromCol: parentAgent.col,
      fromRow: parentAgent.row,
      toCol: firstStep.col,
      toRow: firstStep.row,
      x: parentAgent.x,
      y: parentAgent.y,
      stepStart: now + mi * 45,
      stepDur: randRange(180, 280),
      dwellStart: 0,
      dwellDur: randRange(700, 1600),
      didFlip: false,
      path: mPath,
      trace: [],
    });
  }
  if (!minis.length) return null;

  agState.swarms.push({
    id: agState.swarmIdSeq++,
    parentId: parentAgent.id,
    inkIdx: parentAgent.inkIdx,
    minis,
    spawnedAt: now,
  });
  return { parentId: parentAgent.id, count: minis.length, totalMiniAgents: countTotalMiniAgents(agState) };
}

export function updateSwarms(world, agState, now, reducedMotion, saveFn) {
  const profile = getRoomProfile();
  if (profile.allowAutonomousSwarms && now >= agState.nextAutoSwarmAt && agState.agents.length && !reducedMotion) {
    const maxSwarms = world.view.w >= 1200 ? 2 : 1;
    if (agState.swarms.length < maxSwarms && countTotalMiniAgents(agState) <= SWARM_MAX_MINI_TOTAL - 4) {
      const eligible = [];
      const preferredEligible = [];
      for (let ai = 0; ai < agState.agents.length; ai += 1) {
        const ag = agState.agents[ai];
        if (!hasActiveSwarmForParent(agState, ag.id) && isOpenMarginX(world, ag.x)) {
          eligible.push(ag);
          if (profile.preferredAgents && profile.preferredAgents.includes(ag.id)) {
            preferredEligible.push(ag);
          }
        }
      }
      if (eligible.length) {
        const sPool = preferredEligible.length && Math.random() < 0.74 ? preferredEligible : eligible;
        const chosenParent = sPool[Math.floor(Math.random() * sPool.length)];
        spawnMovingSwarm(world, agState, chosenParent, now, null, null, reducedMotion);
      }
    }
    agState.nextAutoSwarmAt = now + randRange(SWARM_GAP_MIN, SWARM_GAP_MAX) * profile.swarmGapMult;
  }

  for (let si = agState.swarms.length - 1; si >= 0; si -= 1) {
    const sw = agState.swarms[si];
    const parent = getAgentById(agState, sw.parentId);
    if (!parent) {
      agState.swarms.splice(si, 1);
      continue;
    }

    const liveParentCol = parent.state === 'move' ? parent.toCol : parent.col;
    const liveParentRow = parent.state === 'move' ? parent.toRow : parent.row;

    for (let mi = sw.minis.length - 1; mi >= 0; mi -= 1) {
      const m = sw.minis[mi];
      while (m.trace.length && now - m.trace[0].createdAt > MINI_TRACE_FADE_MS) m.trace.shift();

      if (now < m.stepStart) {
        m.x = parent.x;
        m.y = parent.y;
        continue;
      }

      if (m.phase === 'outbound') {
        const rawOut = (now - m.stepStart) / Math.max(1, m.stepDur);
        if (rawOut >= 1) {
          m.trace.push({
            x0: cellCenterX(world, m.fromCol),
            y0: cellCenterY(world, m.fromRow),
            x1: cellCenterX(world, m.toCol),
            y1: cellCenterY(world, m.toRow),
            createdAt: now,
          });
          if (m.trace.length > MINI_TRACE_MAX_SEGS) m.trace.shift();

          m.col = m.toCol;
          m.row = m.toRow;
          m.x = cellCenterX(world, m.col);
          m.y = cellCenterY(world, m.row);

          if (m.path.length) {
            const nxt = m.path.shift();
            m.fromCol = m.col;
            m.fromRow = m.row;
            m.toCol = nxt.col;
            m.toRow = nxt.row;
            m.stepStart = now;
            m.stepDur = randRange(180, 280);
          } else {
            m.phase = 'dwell';
            m.dwellStart = now;
            const mIdx = m.row * world.grid.cols + m.col;
            if (mIdx >= 0 && mIdx < world.grid.count) {
              world.warmth[mIdx] = Math.max(world.warmth[mIdx], 0.72);
              world.cellInk[mIdx] = sw.inkIdx;
            }
          }
        } else {
          const outT = easeInOutCubic(rawOut);
          m.x = lerp(cellCenterX(world, m.fromCol), cellCenterX(world, m.toCol), outT);
          m.y = lerp(cellCenterY(world, m.fromRow), cellCenterY(world, m.toRow), outT);
        }
      } else if (m.phase === 'dwell') {
        const dElapsed = now - m.dwellStart;
        if (!m.didFlip && dElapsed >= m.dwellDur * 0.55) {
          m.didFlip = true;
          if (Math.random() < 0.35) triggerL1Flip(world, m.col, m.row, now);
        }
        if (dElapsed >= m.dwellDur) {
          m.phase = 'returning';
          const firstBack = pickOneStepToward(world, m.col, m.row, liveParentCol, liveParentRow);
          if (firstBack) {
            m.fromCol = m.col;
            m.fromRow = m.row;
            m.toCol = firstBack.col;
            m.toRow = firstBack.row;
            m.stepStart = now;
            m.stepDur = randRange(180, 260);
          }
        }
      } else {
        const distPx = Math.hypot(m.x - parent.x, m.y - parent.y);
        if (distPx <= CELL * 0.95) {
          sw.minis.splice(mi, 1);
          if (sw.minis.length === 0) {
            triggerArrivalPulse(world, parent, now, 950);
            cultivateMarginCluster(world, parent.col, parent.row, () => saveFn && saveFn(now, false));
          } else {
            parent.arrivalPulseStart = now;
            parent.arrivalCheckUntil = Math.max(parent.arrivalCheckUntil, now + 420);
          }
          continue;
        }

        const rawBack = (now - m.stepStart) / Math.max(1, m.stepDur);
        if (rawBack >= 1) {
          m.trace.push({
            x0: cellCenterX(world, m.fromCol),
            y0: cellCenterY(world, m.fromRow),
            x1: cellCenterX(world, m.toCol),
            y1: cellCenterY(world, m.toRow),
            createdAt: now,
          });
          if (m.trace.length > MINI_TRACE_MAX_SEGS) m.trace.shift();

          m.col = m.toCol;
          m.row = m.toRow;
          m.x = cellCenterX(world, m.col);
          m.y = cellCenterY(world, m.row);

          if (Math.abs(m.col - liveParentCol) + Math.abs(m.row - liveParentRow) <= 1) {
            m.fromCol = m.col;
            m.fromRow = m.row;
            m.toCol = liveParentCol;
            m.toRow = liveParentRow;
            m.stepStart = now;
            m.stepDur = 180;
          } else {
            const nextHome = pickOneStepToward(world, m.col, m.row, liveParentCol, liveParentRow);
            if (nextHome) {
              m.fromCol = m.col;
              m.fromRow = m.row;
              m.toCol = nextHome.col;
              m.toRow = nextHome.row;
              m.stepStart = now;
              m.stepDur = randRange(180, 260);
            } else {
              sw.minis.splice(mi, 1);
              parent.arrivalPulseStart = now;
            }
          }
        } else {
          const backT = easeInOutCubic(rawBack);
          const isFinalApproach = Math.abs(m.toCol - liveParentCol) + Math.abs(m.toRow - liveParentRow) <= 1;
          const goalX = isFinalApproach ? parent.x : cellCenterX(world, m.toCol);
          const goalY = isFinalApproach ? parent.y : cellCenterY(world, m.toRow);
          m.x = lerp(cellCenterX(world, m.fromCol), goalX, backT);
          m.y = lerp(cellCenterY(world, m.fromRow), goalY, backT);
        }
      }
    }

    if (!sw.minis.length) agState.swarms.splice(si, 1);
  }
}

// --- Restrained Signature Behaviors (P1–P4, T1, C4 — Max 1 Active Special) ---

export function startP1Handoff(world, agState, sender, now) {
  if (!sender || agState.agents.length < 2) return false;
  const oppPeers = [];
  const allPeers = [];
  for (let i = 0; i < agState.agents.length; i += 1) {
    if (agState.agents[i] !== sender && !agState.agents[i].summoned) {
      allPeers.push(agState.agents[i]);
      if (agState.agents[i].side !== sender.side) oppPeers.push(agState.agents[i]);
    }
  }
  if (!allPeers.length) return false;
  const pool = oppPeers.length && Math.random() < 0.78 ? oppPeers : allPeers;
  const receiver = pool[Math.floor(Math.random() * pool.length)];
  const sx = sender.x;
  const sy = sender.y;
  const rx = receiver.x;
  const ry = receiver.y;

  const horizFirst = Math.random() < 0.5;
  const bendX = horizFirst ? rx : sx;
  const bendY = horizFirst ? sy : ry;
  const seg1 = Math.hypot(bendX - sx, bendY - sy);
  const seg2 = Math.hypot(rx - bendX, ry - bendY);
  const totalLen = Math.max(1, seg1 + seg2);

  const sendVerbs = ['sync', 'diff', 'cite', 'rank', 'draft'];
  sender.verb = sendVerbs[sender.id] || 'sync';
  if (sender.state === 'dwell') {
    sender.dwellStart = now;
    sender.dwellDur = Math.max(sender.dwellDur, 2200);
  }
  agState.lastP1SenderId = sender.id;

  const travelDur = clamp(totalLen * 1.45, 950, 1650);
  agState.activeSpecial = {
    type: 'P1',
    agentId: sender.id,
    receiverId: receiver.id,
    inkIdx: sender.inkIdx,
    start: now,
    travelDur,
    dur: travelDur + 520,
    sx,
    sy,
    rx,
    ry,
    horizFirst,
    bendX,
    bendY,
    seg1,
    totalLen,
    delivered: false,
  };
  return true;
}

function startP2Rollout(world, agState, agent, now) {
  if (!agent) return false;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let i = dirs.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = dirs[i]; dirs[i] = dirs[j]; dirs[j] = tmp;
  }

  const minC = agent.side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = agent.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  const branches = [];

  for (let d = 0; d < dirs.length && branches.length < 3; d += 1) {
    const dc = dirs[d][0];
    const dr = dirs[d][1];
    const len = 2 + Math.floor(Math.random() * 3);
    const steps = [];
    let c = agent.col;
    let r = agent.row;
    for (let s = 0; s < len; s += 1) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < minC || nc > maxC || nr < world.grid.topMinRow || nr > world.grid.bottomMaxRow) break;
      c = nc;
      r = nr;
      steps.push({ col: c, row: r });
    }
    if (steps.length >= 2) {
      const tip = steps[steps.length - 1];
      const score = world.cellNoise[tip.row * world.grid.cols + tip.col] +
        Math.min(4, minDistToOthers(agState, tip.col, tip.row, agent, false)) * 0.2;
      branches.push({ steps, tip, score });
    }
  }
  if (branches.length < 2) return false;

  let winIdx = 0;
  for (let bi = 1; bi < branches.length; bi += 1) {
    if (branches[bi].score > branches[winIdx].score) winIdx = bi;
  }

  agent.state = 'dwell';
  agent.path = [];
  agent.verb = 'roll';
  agent.dwellStart = now;
  agent.dwellDur = 2700;

  agState.activeSpecial = {
    type: 'P2',
    agentId: agent.id,
    inkIdx: agent.inkIdx,
    start: now,
    dur: 2550,
    originCol: agent.col,
    originRow: agent.row,
    branches,
    winIdx,
    prunedSwitched: false,
    committed: false,
  };
  return true;
}

function startP3BracketScan(world, agState, agent, now) {
  if (!agent) return false;
  let bw = Math.random() < 0.55 ? 3 : 2;
  const bh = 2;
  const minC = agent.side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = agent.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  if (maxC - minC + 1 < bw) bw = 2;
  if (maxC - minC + 1 < 2 || world.grid.bottomMaxRow - world.grid.topMinRow + 1 < 2) return false;

  let c0 = clamp(agent.col - Math.floor(bw * 0.5), minC, Math.max(minC, maxC - bw + 1));
  let r0 = clamp(agent.row - 1, world.grid.topMinRow, Math.max(world.grid.topMinRow, world.grid.bottomMaxRow - bh + 1));
  if (agent.col < c0) c0 = agent.col;
  if (agent.col > c0 + bw - 1) c0 = Math.max(minC, agent.col - bw + 1);
  if (agent.row < r0) r0 = agent.row;
  if (agent.row > r0 + bh - 1) r0 = Math.max(world.grid.topMinRow, agent.row - bh + 1);

  agent.state = 'dwell';
  agent.path = [];
  agent.verb = 'scan';
  agent.dwellStart = now;
  agent.dwellDur = 2900;

  agState.activeSpecial = {
    type: 'P3',
    agentId: agent.id,
    inkIdx: agent.inkIdx,
    start: now,
    dur: 2600,
    c0,
    r0,
    bw,
    bh,
    lastSweptCol: -1,
  };
  return true;
}

function startP4MemoryPin(world, agState, agent, now, saveFn) {
  if (!agent) return false;
  const targetSpecialistId = pickSpecialistForDrop(agState, agent.id);
  dropTypedMemoryPin(agState, agent.col, agent.row, targetSpecialistId);
  agent.verb = agent.id === 1 ? 'check' : 'route';
  agent.dwellStart = now;
  agent.dwellDur = Math.max(agent.dwellDur, 2200);
  if (saveFn) saveFn(now, false);

  agState.activeSpecial = {
    type: 'P4',
    agentId: agent.id,
    inkIdx: targetSpecialistId,
    start: now,
    dur: 1150,
    col: agent.col,
    row: agent.row,
  };
  return true;
}

function startT1SectionInspect(world, agState, now) {
  if (world.grid.narrowMode || !world.domBlocks.length || !agState.agents.length) return false;

  const idleAgents = [];
  for (let ai = 0; ai < agState.agents.length; ai += 1) {
    const ag = agState.agents[ai];
    if (ag.state === 'dwell' && !ag.summoned && isOpenMarginX(world, ag.x)) idleAgents.push(ag);
  }
  if (!idleAgents.length) return false;

  const blkPool = [];
  for (let bi = 0; bi < world.domBlocks.length; bi += 1) {
    const b = world.domBlocks[bi];
    if (b.el === agState.lastInspectedEl && world.domBlocks.length > 1) continue;
    if (b.bottom - b.top < 18) continue;
    blkPool.push(b);
  }
  if (!blkPool.length) return false;

  let bestPair = null;
  let bestCost = 1e9;
  for (let k = 0; k < blkPool.length; k += 1) {
    const blk = blkPool[k];
    const bRow = clamp(
      Math.floor((blk.midY - world.grid.originY) / CELL),
      world.grid.topMinRow,
      world.grid.bottomMaxRow
    );
    for (let j = 0; j < idleAgents.length; j += 1) {
      const candAg = idleAgents[j];
      const dRow = Math.abs(candAg.row - bRow);
      const semanticBonus = blk.kind === 'prose' ? 0 : -1.5;
      const cost = dRow + semanticBonus + Math.random() * 2.5;
      if (cost < bestCost) {
        bestCost = cost;
        bestPair = { ag: candAg, blk, bRow };
      }
    }
  }
  if (!bestPair) return false;

  const agent = bestPair.ag;
  const targetBlk = bestPair.blk;
  let anchorCol = agent.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMinCol;
  const anchorRow = bestPair.bRow;
  let path = planManhattanPath(world, agent.col, agent.row, anchorCol, anchorRow, agState.agents, agent, false, false, now);
  if (path.length > 6) {
    anchorCol = agent.col;
    path = planManhattanPath(world, agent.col, agent.row, anchorCol, anchorRow, agState.agents, agent, false, false, now);
  }

  const verb = contextualVerbForKind(targetBlk.kind);
  const holdDur = randRange(2400, 3400);
  agState.lastInspectedEl = targetBlk.el;

  if (path.length) {
    agent.path = path;
    agent.pendingContextVerb = verb;
    beginNextStep(world, agent, now);
  } else {
    agent.state = 'dwell';
    agent.verb = verb;
    agent.dwellStart = now;
    agent.dwellDur = holdDur + 400;
  }

  agState.activeSpecial = {
    type: 'T1',
    agentId: agent.id,
    inkIdx: agent.inkIdx,
    blockEl: targetBlk.el,
    verb,
    phase: path.length ? 'approach' : 'inspect',
    start: now,
    inspectStart: path.length ? 0 : now,
    holdDur,
    dur: holdDur + 5500,
    checked: false,
  };
  return true;
}

function startC4PeerReview(world, agState, now) {
  if (world.grid.narrowMode || !world.domBlocks.length || agState.agents.length < 2) return false;

  const leftIdle = [];
  const rightIdle = [];
  for (let i = 0; i < agState.agents.length; i += 1) {
    const a = agState.agents[i];
    if (a.state !== 'dwell' || a.summoned || !isOpenMarginX(world, a.x)) continue;
    if (a.side === 'left') leftIdle.push(a);
    else rightIdle.push(a);
  }
  if (!leftIdle.length || !rightIdle.length) return false;

  const semanticBlocks = world.domBlocks.filter((b) => b.kind !== 'prose');
  const blkPool = semanticBlocks.length ? semanticBlocks : world.domBlocks;
  const blk = blkPool[Math.floor(Math.random() * blkPool.length)];

  const idealY = blk.rawTop >= 48 ? blk.rawTop - 8 : blk.rawBottom + 8;
  let chordRow = clamp(
    Math.floor((idealY - world.grid.originY) / CELL),
    world.grid.topMinRow,
    world.grid.bottomMaxRow
  );
  if (world.corridorRows.length) {
    let bestCorr = chordRow;
    let bestDist = 1e9;
    for (let ci = 0; ci < world.corridorRows.length; ci += 1) {
      const d = Math.abs(world.corridorRows[ci] - chordRow);
      if (d < bestDist) {
        bestDist = d;
        bestCorr = world.corridorRows[ci];
      }
    }
    if (bestDist <= 4) chordRow = bestCorr;
  }

  leftIdle.sort((x, y) => Math.abs(x.row - chordRow) - Math.abs(y.row - chordRow));
  rightIdle.sort((x, y) => Math.abs(x.row - chordRow) - Math.abs(y.row - chordRow));
  const leftAg = leftIdle[0];
  const rightAg = rightIdle[0];

  const lPath = planManhattanPath(world, leftAg.col, leftAg.row, world.grid.leftMaxCol, chordRow, agState.agents, leftAg, false, false, now);
  const rPath = planManhattanPath(world, rightAg.col, rightAg.row, world.grid.rightMinCol, chordRow, agState.agents, rightAg, false, false, now);
  if (lPath.length > 7 || rPath.length > 7) return false;

  const verbL = leftAg.id === 2 ? 'cite' : contextualVerbForKind(blk.kind);
  const verbR = rightAg.id === 1 ? 'verify' : 'eval';
  const syncDur = 2400;

  if (lPath.length) {
    leftAg.path = lPath;
    leftAg.pendingContextVerb = verbL;
    beginNextStep(world, leftAg, now);
  } else {
    leftAg.state = 'dwell';
    leftAg.verb = verbL;
    leftAg.dwellStart = now;
    leftAg.dwellDur = syncDur + 600;
  }
  if (rPath.length) {
    rightAg.path = rPath;
    rightAg.pendingContextVerb = verbR;
    beginNextStep(world, rightAg, now);
  } else {
    rightAg.state = 'dwell';
    rightAg.verb = verbR;
    rightAg.dwellStart = now;
    rightAg.dwellDur = syncDur + 600;
  }

  agState.activeSpecial = {
    type: 'C4',
    agentId: leftAg.id,
    peerId: rightAg.id,
    inkIdx: leftAg.inkIdx,
    peerInkIdx: rightAg.inkIdx,
    chordRow,
    verbL,
    verbR,
    phase: (lPath.length || rPath.length) ? 'approach' : 'sync',
    start: now,
    syncStart: (lPath.length || rPath.length) ? 0 : now,
    syncDur,
    dur: syncDur + 6000,
    checked: false,
  };
  agState.nextPeerReviewAt = now + randRange(PEER_REVIEW_GAP_MIN, PEER_REVIEW_GAP_MAX);
  return true;
}

export function updateSpecialScheduler(world, agState, now, saveFn) {
  const epochNow = Date.now();
  for (let pi = agState.memoryPins.length - 1; pi >= 0; pi -= 1) {
    if (agState.memoryPins[pi].expiresAt <= epochNow) agState.memoryPins.splice(pi, 1);
  }

  if (agState.activeSpecial) {
    const sp = agState.activeSpecial;

    if (sp.type === 'T1') {
      const tAg = getAgentById(agState, sp.agentId);
      const liveR = getLiveBlockRect(world, sp.blockEl);
      if (!tAg || !liveR || tAg.summoned || now - sp.start >= sp.dur) {
        agState.lastSpecialType = 'T1';
        agState.activeSpecial = null;
        agState.nextSpecialAt = now + sampleRoomSpecialGap();
        return;
      }
      if (sp.phase === 'approach') {
        if (tAg.state === 'dwell' && !tAg.path.length) {
          sp.phase = 'inspect';
          sp.inspectStart = now;
          tAg.verb = sp.verb;
          tAg.dwellStart = now;
          tAg.dwellDur = sp.holdDur + 200;
        }
      } else {
        const inspP = clamp01((now - sp.inspectStart) / Math.max(1, sp.holdDur));
        if (inspP >= 0.82 && !sp.checked) {
          sp.checked = true;
          tAg.arrivalCheckUntil = now + 520;
        }
        if (inspP >= 1) {
          agState.lastSpecialType = 'T1';
          agState.activeSpecial = null;
          agState.nextSpecialAt = now + sampleRoomSpecialGap();
        }
      }
      return;
    }

    if (sp.type === 'C4') {
      const lAg = getAgentById(agState, sp.agentId);
      const rAg = getAgentById(agState, sp.peerId);
      if (!lAg || !rAg || lAg.summoned || rAg.summoned || now - sp.start >= sp.dur) {
        agState.lastSpecialType = 'C4';
        agState.activeSpecial = null;
        agState.nextSpecialAt = now + sampleRoomSpecialGap();
        return;
      }
      if (sp.phase === 'approach') {
        if (lAg.state === 'dwell' && !lAg.path.length && rAg.state === 'dwell' && !rAg.path.length) {
          sp.phase = 'sync';
          sp.syncStart = now;
          lAg.verb = sp.verbL;
          rAg.verb = sp.verbR;
          lAg.dwellStart = now;
          rAg.dwellStart = now;
          lAg.dwellDur = sp.syncDur + 300;
          rAg.dwellDur = sp.syncDur + 300;
        }
      } else {
        const syncP = clamp01((now - sp.syncStart) / Math.max(1, sp.syncDur));
        if (syncP >= 0.72 && !sp.checked) {
          sp.checked = true;
          triggerArrivalPulse(world, lAg, now, 1100);
          triggerArrivalPulse(world, rAg, now, 1100);
          cultivateMarginCluster(world, rAg.col, rAg.row, () => saveFn && saveFn(now, false));
        }
        if (syncP >= 1) {
          agState.lastSpecialType = 'C4';
          agState.activeSpecial = null;
          agState.nextSpecialAt = now + sampleRoomSpecialGap();
        }
      }
      return;
    }

    const p = clamp01((now - sp.start) / Math.max(1, sp.dur));

    if (sp.type === 'P1') {
      const recvLive = getAgentById(agState, sp.receiverId);
      if (recvLive && !sp.delivered) {
        sp.rx = recvLive.x;
        sp.ry = recvLive.y;
        sp.bendX = sp.horizFirst ? sp.rx : sp.sx;
        sp.bendY = sp.horizFirst ? sp.sy : sp.ry;
        sp.seg1 = Math.hypot(sp.bendX - sp.sx, sp.bendY - sp.sy);
        sp.totalLen = Math.max(1, sp.seg1 + Math.hypot(sp.rx - sp.bendX, sp.ry - sp.bendY));
      }
      const travelP = clamp01((now - sp.start) / Math.max(1, sp.travelDur));
      if (travelP >= 1 && !sp.delivered) {
        sp.delivered = true;
        if (recvLive) {
          triggerArrivalPulse(world, recvLive, now, 900);
          const nextTgt = pickPocketTarget(world, agState, recvLive, now);
          routeAgentSmoothly(world, agState, recvLive, nextTgt.col, nextTgt.row, {
            side: nextTgt.side,
            crossing: nextTgt.crossing,
            isCrossColumn: nextTgt.crossing,
            contextVerb: nextTgt.contextVerb || '',
          }, now);
        }
      }
    } else if (sp.type === 'P2') {
      const ag4 = getAgentById(agState, sp.agentId);
      if (p >= 0.42 && !sp.prunedSwitched && ag4) {
        sp.prunedSwitched = true;
        ag4.verb = 'prune';
      }
      if (p >= 0.86 && !sp.committed && ag4) {
        sp.committed = true;
        const win = sp.branches[sp.winIdx];
        if (win && win.steps.length && ag4.state === 'dwell') {
          ag4.path = win.steps.slice();
          beginNextStep(world, ag4, now);
        }
      }
    } else if (sp.type === 'P3') {
      if (p >= 0.22 && p <= 0.78) {
        const sweepU = (p - 0.22) / 0.56;
        const curCol = sp.c0 + Math.min(sp.bw - 1, Math.floor(sweepU * sp.bw));
        if (curCol !== sp.lastSweptCol) {
          sp.lastSweptCol = curCol;
          for (let rr = sp.r0; rr < sp.r0 + sp.bh; rr += 1) {
            const idx = rr * world.grid.cols + curCol;
            if (idx >= 0 && idx < world.grid.count) {
              world.glyphEnergy[idx] = Math.max(world.glyphEnergy[idx], 0.72);
              world.glyphMode[idx] = sp.inkIdx + 1;
              world.warmth[idx] = Math.max(world.warmth[idx], 0.75);
              world.cellInk[idx] = sp.inkIdx;
            }
          }
        }
      }
    }

    if (p >= 1) {
      agState.lastSpecialType = sp.type;
      agState.activeSpecial = null;
      agState.nextSpecialAt = now + sampleRoomSpecialGap();
    }
    return;
  }

  const profile = getRoomProfile();
  if (!profile.allowAutonomousSpecials) return;
  if (now < agState.nextSpecialAt || !agState.agents.length) return;

  if (
    profile.allowAutonomousCrossColumn &&
    now >= agState.nextPeerReviewAt &&
    !world.grid.narrowMode &&
    world.domBlocks.length &&
    agState.agents.length >= 2
  ) {
    if (startC4PeerReview(world, agState, now)) return;
  }

  const candidates = [];
  const a1 = getAgentById(agState, 0);
  const a2 = getAgentById(agState, 1);
  const a3 = getAgentById(agState, 2);
  const a4 = getAgentById(agState, 3);

  if (profile.allowAutonomousCrossColumn && agState.agents.length >= 2) {
    const p1Senders = agState.agents.filter((a) => a.state === 'dwell' && !a.summoned);
    if (p1Senders.length) {
      const prefSenders = profile.preferredAgents
        ? p1Senders.filter((a) => profile.preferredAgents.includes(a.id))
        : [];
      const baseSenders = prefSenders.length && Math.random() < 0.72 ? prefSenders : p1Senders;
      const nonRepeat = baseSenders.filter((a) => a.id !== agState.lastP1SenderId);
      const sPool = nonRepeat.length ? nonRepeat : baseSenders;
      const p1Ag = sPool[Math.floor(Math.random() * sPool.length)];
      const p1W = profile.mode === 'projects' && (p1Ag.id === 0 || p1Ag.id === 3) ? 2.6 : 1.0;
      candidates.push({ type: 'P1', ag: p1Ag, w: p1W });
    }
  }
  if (agState.memoryPins.length < PIN_MAX_COUNT) {
    const dropper = profile.mode === 'library'
      ? (a3 && a3.state === 'dwell' && !a3.summoned ? a3 : a2 && a2.state === 'dwell' && !a2.summoned ? a2 : a1)
      : (a1 && a1.state === 'dwell' && !a1.summoned && Math.random() < 0.5 ? a1 : a2);
    if (dropper && dropper.state === 'dwell' && !dropper.summoned) {
      const p4W = profile.mode === 'library' ? 2.5 : (profile.mode === 'projects' && dropper.id === 0 ? 1.8 : 1.0);
      candidates.push({ type: 'P4', ag: dropper, w: p4W });
    }
  }
  if (a3 && a3.state === 'dwell' && !a3.summoned) {
    const p3W = profile.mode === 'library' ? 3.2 : profile.mode === 'notes' ? 2.4 : 1.0;
    candidates.push({ type: 'P3', ag: a3, w: p3W });
  }
  if (a4 && a4.state === 'dwell' && !a4.summoned) {
    const p2W = profile.mode === 'projects' ? 3.0 : profile.mode === 'notes' ? 0.5 : 1.0;
    candidates.push({ type: 'P2', ag: a4, w: p2W });
  }
  if (!world.grid.narrowMode && world.domBlocks.length) {
    const t1W = profile.mode === 'notes' ? 2.0 : profile.mode === 'library' ? 1.6 : 1.0;
    candidates.push({ type: 'T1', ag: null, w: t1W });
  }

  if (!candidates.length) {
    agState.nextSpecialAt = now + Math.round(1200 * profile.specialGapMult);
    return;
  }

  const filtered = candidates.filter((c) => c.type !== agState.lastSpecialType);
  const pool = filtered.length ? filtered : candidates;
  const pick = weightedPick(pool);

  let ok = false;
  if (pick.type === 'P1') ok = startP1Handoff(world, agState, pick.ag, now);
  else if (pick.type === 'P2') ok = startP2Rollout(world, agState, pick.ag, now);
  else if (pick.type === 'P3') ok = startP3BracketScan(world, agState, pick.ag, now);
  else if (pick.type === 'P4') ok = startP4MemoryPin(world, agState, pick.ag, now, saveFn);
  else if (pick.type === 'T1') ok = startT1SectionInspect(world, agState, now);

  if (!ok) {
    agState.nextSpecialAt = now + Math.round(1800 * profile.specialGapMult);
  }
}

// --- P5 Respectful Cursor Curiosity & Core Agent FSM Tick ---

export function updateCursorCuriosity(world, agState, now) {
  const ptr = world.pointer;
  if (!ptr.active || ptr.cellCol < 0) return;
  if (!isOpenMarginX(world, ptr.rawX)) return;
  if (now - ptr.stillSince < CURIOSITY_LINGER_MS) return;
  if (now - ptr.curiosityFiredAt < CURIOSITY_COOLDOWN_MS) return;
  if (Math.hypot(ptr.rawX - ptr.curiosityAnchorX, ptr.rawY - ptr.curiosityAnchorY) < 48) return;

  const cursorSide = ptr.rawX < world.view.w * 0.5 ? 'left' : 'right';
  let chosen = null;
  let bestDist = 1e9;
  for (let i = 0; i < agState.agents.length; i += 1) {
    const ag = agState.agents[i];
    if (ag.state !== 'dwell' || ag.summoned || ag.side !== cursorSide) continue;
    if (agState.activeSpecial && (agState.activeSpecial.agentId === ag.id || agState.activeSpecial.peerId === ag.id)) continue;
    const d = Math.hypot(ag.col - ptr.cellCol, ag.row - ptr.cellRow);
    if (d <= 3.5) return;
    if (d < bestDist && d <= 16) {
      bestDist = d;
      chosen = ag;
    }
  }
  if (!chosen) return;

  const minC = cursorSide === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = cursorSide === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  const ring = [
    [3, 0], [-3, 0], [0, 3], [0, -3],
    [2, 2], [-2, 2], [2, -2], [-2, -2],
    [3, 1], [-3, -1], [1, 3], [-1, -3],
  ];
  let bestPt = null;
  let bestScore = -1e9;
  for (let ri = 0; ri < ring.length; ri += 1) {
    const vc = ptr.cellCol + ring[ri][0];
    const vr = ptr.cellRow + ring[ri][1];
    if (vc < minC || vc > maxC || vr < world.grid.topMinRow || vr > world.grid.bottomMaxRow) continue;
    const sep = minDistToOthers(agState, vc, vr, chosen, true);
    if (sep < 3.5) continue;
    const travel = Math.abs(vc - chosen.col) + Math.abs(vr - chosen.row);
    const sc = sep * 0.6 - travel * 0.35;
    if (sc > bestScore) {
      bestScore = sc;
      bestPt = { col: vc, row: vr };
    }
  }
  if (!bestPt) return;

  ptr.curiosityFiredAt = now;
  ptr.curiosityAnchorX = ptr.rawX;
  ptr.curiosityAnchorY = ptr.rawY;
  routeAgentSmoothly(world, agState, chosen, bestPt.col, bestPt.row, {}, now);
}

export function updateAgents(world, agState, now, saveFn) {
  for (let i = 0; i < agState.agents.length; i += 1) {
    const a = agState.agents[i];
    while (a.trace.length && now - a.trace[0].createdAt > TRACE_FADE_MS) a.trace.shift();

    if (a.state === 'move') {
      const elapsed = now - a.stepStart;
      const rawT = elapsed / Math.max(1, a.stepDur);
      if (rawT >= 1) {
        pushTraceSegment(world, a, a.fromCol, a.fromRow, a.toCol, a.toRow, now);
        a.col = a.toCol;
        a.row = a.toRow;
        a.x = cellCenterX(world, a.col);
        a.y = cellCenterY(world, a.row);
        markCellVisited(world, a.col, a.row, now);

        if (world.colWeight[a.col] >= 0.72 && Math.random() < 0.16) {
          triggerL1Flip(world, a.col, a.row, now);
        }

        if (a.path.length) {
          beginNextStep(world, a, now);
        } else {
          a.state = 'dwell';
          a.crossing = false;
          a.dwellStart = now;
          a.verb = a.pendingContextVerb || pickNextVerb(a);
          a.pendingContextVerb = '';

          const clearedPin = clearPinForAgent(agState, a);
          if (clearedPin) {
            const specObj = AGENT_SPECS[a.id] || AGENT_SPECS[0];
            a.verb = specObj.claimVerb || 'verify';
            a.dwellDur = sampleRoomDwell();
            triggerArrivalPulse(world, a, now);
            cultivateMarginCluster(world, a.col, a.row, () => saveFn && saveFn(now, false));
            if (saveFn) saveFn(now, false);
          } else if (a.summoned) {
            a.summoned = false;
            a.dwellDur = clamp(sampleRoomDwell(), 2100, 3600);
            triggerArrivalPulse(world, a, now);
          } else {
            a.dwellDur = sampleRoomDwell();
            a.lastEvalPulse = now - 260;
          }
        }
      } else {
        const moveT = easeInOutCubic(rawT / 0.72);
        a.x = lerp(cellCenterX(world, a.fromCol), cellCenterX(world, a.toCol), moveT);
        a.y = lerp(cellCenterY(world, a.fromRow), cellCenterY(world, a.toRow), moveT);
      }
    } else {
      const lockedBySpecial =
        agState.activeSpecial &&
        (agState.activeSpecial.agentId === a.id || agState.activeSpecial.peerId === a.id) &&
        (agState.activeSpecial.type === 'P2' ||
          agState.activeSpecial.type === 'P3' ||
          agState.activeSpecial.type === 'T1' ||
          agState.activeSpecial.type === 'C4');

      const dElapsed = now - a.dwellStart;
      const dProg = clamp01(dElapsed / Math.max(1, a.dwellDur));

      if (!lockedBySpecial && now - a.lastEvalPulse >= 460 && dElapsed < a.dwellDur - 260) {
        a.lastEvalPulse = now;
        pulseEvalNeighbors(world, a, dProg);
      }

      if (!lockedBySpecial && dElapsed >= a.dwellDur) {
        const curIdx = a.row * world.grid.cols + a.col;
        if (
          curIdx >= 0 &&
          curIdx < world.grid.count &&
          world.colWeight[a.col] >= 0.72 &&
          world.cellNoise[curIdx] >= 0.56 &&
          Math.random() < 0.24
        ) {
          cultivateMarginCluster(world, a.col, a.row, () => saveFn && saveFn(now, false));
        }

        const nextTarget = pickPocketTarget(world, agState, a, now);
        routeAgentSmoothly(world, agState, a, nextTarget.col, nextTarget.row, {
          side: nextTarget.side,
          crossing: nextTarget.crossing,
          isCrossColumn: nextTarget.crossing,
          emitFrontier: Boolean(nextTarget.claimingPin || nextTarget.crossing),
          contextVerb: nextTarget.contextVerb || '',
        }, now);
        if (a.state === 'dwell') {
          a.dwellStart = now;
          a.dwellDur = sampleRoomDwell();
        }
      }
    }
  }
}

// --- I2 Content Reactions & I3 Essay Scroll Companion ---

export function updateCiteSight(agState, dt) {
  const cs = agState.citeSight;
  const tau = cs.active ? 130 : 210;
  const k = 1 - Math.exp(-(dt * 1000) / tau);
  const target = cs.active ? 1 : 0;
  cs.alpha += (target - cs.alpha) * k;
  if (cs.alpha < 0.004 && target === 0) cs.alpha = 0;
}

export function triggerContentSyncReaction(world, agState, focusRect, verbName, now, scheduleDomScan) {
  measureGutter(world);
  scanDomBlocks(world, agState.agents);
  if (scheduleDomScan) scheduleDomScan();
  if (!agState.agents.length) return;

  const focusY = focusRect && typeof focusRect.top === 'number'
    ? clamp((focusRect.top + (focusRect.height || 0) * 0.5) - world.view.top, 24, world.view.h - 24)
    : world.view.h * 0.34;

  const ranked = agState.agents
    .map((ag) => ({ ag, score: Math.abs(ag.y - focusY) + (isOpenMarginX(world, ag.x) ? 0 : 180) }))
    .sort((a, b) => a.score - b.score);

  const count = Math.min(2, ranked.length);
  for (let k = 0; k < count; k += 1) {
    const chosen = ranked[k].ag;
    chosen.briefVerb = verbName;
    chosen.briefVerbUntil = now + 1750;
    chosen.arrivalPulseStart = now;
    pulseEvalNeighbors(world, chosen, 0.72);
    const sparkDc = chosen.side === 'left' ? -1 : 1;
    let sparkCol = clamp(
      chosen.col + sparkDc,
      world.grid.leftMinCol || 1,
      world.grid.rightMaxCol || Math.max(1, world.grid.cols - 2)
    );
    if (sparkCol === chosen.col) sparkCol = clamp(chosen.col - sparkDc, 1, Math.max(1, world.grid.cols - 2));
    spawnTargetedSpark(world, sparkCol, chosen.row, chosen.inkIdx, now);
  }
}

export function handleContentEvent(world, agState, detail, now, scheduleDomScan, immediateRender) {
  if (!detail || typeof detail !== 'object') return;
  const cs = agState.citeSight;
  const ep = agState.exportPulse;

  if (detail.type === 'cite-hover') {
    const r = detail.rect;
    if (!r || typeof r.left !== 'number' || typeof r.top !== 'number') return;
    const rightVal = typeof r.right === 'number' ? r.right : r.left + (r.width || 0);
    const bottomVal = typeof r.bottom === 'number' ? r.bottom : r.top + (r.height || 0);
    const sightAg = getAgentById(agState, 2) || getAgentById(agState, 1) || agState.agents[0];
    cs.agentId = sightAg ? sightAg.id : 2;
    cs.rect.left = r.left - world.view.left;
    cs.rect.top = r.top - world.view.top;
    cs.rect.right = rightVal - world.view.left;
    cs.rect.bottom = bottomVal - world.view.top;
    cs.rect.width = Math.max(0, rightVal - r.left);
    cs.rect.height = Math.max(0, bottomVal - r.top);
    cs.loc = typeof detail.loc === 'string' ? detail.loc : '';
    cs.title = typeof detail.title === 'string' ? detail.title : '';
    cs.startedAt = now;
    cs.checkUntil = now + 2200;
    cs.active = true;
    if (immediateRender) {
      cs.alpha = 1;
      immediateRender(now);
    }
  } else if (detail.type === 'cite-leave') {
    cs.active = false;
    if (immediateRender) {
      cs.alpha = 0;
      immediateRender(now);
    }
  } else if (detail.type === 'notes-filter') {
    const filterEl = typeof document !== 'undefined'
      ? (document.querySelector('.notes-filter') || document.querySelector('main'))
      : null;
    const fRect = filterEl && filterEl.getBoundingClientRect ? filterEl.getBoundingClientRect() : null;
    triggerContentSyncReaction(world, agState, fRect, 'grep', now, scheduleDomScan);
    if (immediateRender) immediateRender(now);
  } else if (detail.type === 'md-copy') {
    const pageEl = typeof document !== 'undefined'
      ? (document.querySelector('.page') || document.querySelector('main') || document.querySelector('article'))
      : null;
    if (pageEl && pageEl.getBoundingClientRect) {
      const pr = pageEl.getBoundingClientRect();
      ep.rect.left = clamp(pr.left - world.view.left, 16, world.view.w - 40);
      ep.rect.right = clamp(pr.right - world.view.left, ep.rect.left + 40, world.view.w - 16);
      ep.rect.top = clamp(Math.max(24, pr.top - world.view.top), 20, world.view.h - 60);
      ep.rect.bottom = clamp(Math.min(world.view.h - 20, pr.bottom - world.view.top), ep.rect.top + 40, world.view.h - 16);
    } else {
      ep.rect.left = world.gutter.clearLeft;
      ep.rect.right = world.gutter.clearRight;
      ep.rect.top = 36;
      ep.rect.bottom = world.view.h - 36;
    }
    ep.start = now;
    ep.dur = 480;
    ep.active = true;
    if (immediateRender) immediateRender(now + 120);
  }
}

export function runScrollCompanion(world, agState, now) {
  agState.scrollCompanion.timer = 0;
  if (!agState.agents.length || !detectEssayPage()) return;
  const rootEl = typeof document !== 'undefined'
    ? (document.querySelector('article') || document.querySelector('main'))
    : null;
  if (!rootEl || !rootEl.querySelectorAll) return;

  const headings = rootEl.querySelectorAll('h2, h1');
  if (!headings.length) return;

  const targetBandY = world.view.h * 0.24;
  let activeHeading = null;
  let bestInUpper = 1e9;
  let lastAbove = null;

  for (let i = 0; i < headings.length; i += 1) {
    const hEl = headings[i];
    if (!hEl.getBoundingClientRect) continue;
    const hr = hEl.getBoundingClientRect();
    if (hr.height <= 0) continue;
    if (hr.top >= 12 && hr.top <= world.view.h * 0.42) {
      const dUpper = Math.abs(hr.top - targetBandY);
      if (dUpper < bestInUpper) {
        bestInUpper = dUpper;
        activeHeading = hEl;
      }
    } else if (hr.top < 12) {
      lastAbove = hEl;
    }
  }
  if (!activeHeading) activeHeading = lastAbove || headings[0];
  if (!activeHeading || !activeHeading.getBoundingClientRect) return;

  const aRect = activeHeading.getBoundingClientRect();
  const anchorY = aRect.top >= 12 && aRect.top <= world.view.h - 48
    ? (aRect.top + aRect.height * 0.5 - world.view.top)
    : targetBandY;
  const targetRow = clamp(
    Math.floor((anchorY - world.grid.originY) / CELL),
    world.grid.topMinRow,
    world.grid.bottomMaxRow
  );

  let companion = getAgentById(agState, 2) || getAgentById(agState, 1) || agState.agents[0];
  if (!companion || companion.summoned) return;
  if (agState.activeSpecial && (agState.activeSpecial.agentId === companion.id || agState.activeSpecial.peerId === companion.id)) {
    const alt = companion.id === 2 ? getAgentById(agState, 1) : getAgentById(agState, 2);
    if (alt && !alt.summoned) companion = alt;
  }

  const minC = companion.side === 'left' ? world.grid.leftMinCol : world.grid.rightMinCol;
  const maxC = companion.side === 'left' ? world.grid.leftMaxCol : world.grid.rightMaxCol;
  const targetCol = clamp(companion.col, minC, maxC);

  agState.scrollCompanion.lastAgentId = companion.id;
  agState.scrollCompanion.lastHeadingEl = activeHeading;
  agState.scrollCompanion.lastHeadingText = String(activeHeading.textContent || '').trim().slice(0, 48);
  agState.scrollCompanion.lastTargetRow = targetRow;

  if (Math.abs(companion.row - targetRow) >= 1 || companion.col !== targetCol) {
    routeAgentSmoothly(world, agState, companion, targetCol, targetRow, {
      side: companion.side,
      crossing: false,
      isCrossColumn: false,
      contextVerb: companion.id === 2 ? 'read' : 'verify',
    }, now);
  }
}

export function shiftAgentAndWorldTimestamps(world, agState, deltaMs) {
  if (deltaMs <= 0) return;
  world.nextSparkAt += deltaMs;
  agState.nextSpecialAt += deltaMs;
  agState.nextPeerReviewAt += deltaMs;
  agState.nextAutoSwarmAt += deltaMs;
  if (agState.citeSight.startedAt > 0) agState.citeSight.startedAt += deltaMs;
  if (agState.citeSight.checkUntil > 0) agState.citeSight.checkUntil += deltaMs;
  if (agState.exportPulse.active) agState.exportPulse.start += deltaMs;
  if (agState.activeSpecial) {
    agState.activeSpecial.start += deltaMs;
    if (agState.activeSpecial.inspectStart > 0) agState.activeSpecial.inspectStart += deltaMs;
    if (agState.activeSpecial.syncStart > 0) agState.activeSpecial.syncStart += deltaMs;
  }
  for (let vi = 0; vi < world.cellVisitedAt.length; vi += 1) {
    if (world.cellVisitedAt[vi] > 0) world.cellVisitedAt[vi] += deltaMs;
  }
  for (let li = 0; li < world.l1Flips.length; li += 1) world.l1Flips[li].start += deltaMs;
  for (let si = 0; si < world.sparks.length; si += 1) world.sparks[si].start += deltaMs;
  for (let ti = 0; ti < world.cursorTrails.length; ti += 1) world.cursorTrails[ti].start += deltaMs;
  for (let bi = 0; bi < world.beacons.length; bi += 1) world.beacons[bi].start += deltaMs;
  for (let fi = 0; fi < world.frontierWaves.length; fi += 1) world.frontierWaves[fi].start += deltaMs;
  for (let swi = 0; swi < agState.swarms.length; swi += 1) {
    const sw = agState.swarms[swi];
    sw.spawnedAt += deltaMs;
    for (let mi = 0; mi < sw.minis.length; mi += 1) {
      const m = sw.minis[mi];
      m.stepStart += deltaMs;
      if (m.dwellStart > 0) m.dwellStart += deltaMs;
      for (let mt = 0; mt < m.trace.length; mt += 1) m.trace[mt].createdAt += deltaMs;
    }
  }
  for (let ai = 0; ai < agState.agents.length; ai += 1) {
    const a = agState.agents[ai];
    a.stepStart += deltaMs;
    a.dwellStart += deltaMs;
    a.lastEvalPulse += deltaMs;
    if (a.arrivalPulseStart > 0) a.arrivalPulseStart += deltaMs;
    if (a.arrivalCheckUntil > 0) a.arrivalCheckUntil += deltaMs;
    if (a.briefVerbUntil > 0) a.briefVerbUntil += deltaMs;
    for (let k = 0; k < a.trace.length; k += 1) a.trace[k].createdAt += deltaMs;
  }
}
