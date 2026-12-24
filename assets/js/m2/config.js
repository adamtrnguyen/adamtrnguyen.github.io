/**
 * M2 Blueprint — Configuration, Flexoki 600/400 Palettes, PRNG, 2D Simplex Noise & Room Profiles.
 */

export const CELL = 26;
export const HALF_CELL = 13;
export const DASH_PATTERN = [1, 2];

// Continuous muted center visibility floor & cubic feather span (continuous wash, no cutout mask)
export const CENTER_WEIGHT = 0.26;
export const TEXT_WATERMARK_WEIGHT = 0.24;
export const FEATHER_PX = 120;

// Persistence & cross-tab synchronization (< 3 KB total JSON)
export const STORAGE_KEY = 'm2-sandbox-agents-v1';
export const BROADCAST_CHANNEL_NAME = 'adam-m2-sandbox';
export const SAVE_THROTTLE_MS = 2000;
export const SHORT_AWAY_MS = 30000;

// Lamp & interaction radii
export const CURSOR_LAMP_R = 220;
export const AGENT_LAMP_R = 132;
export const DOT_INTERACT_R = 136;
export const HATCH_INTERACT_R = 160;
export const CURSOR_GLYPH_R = 96;

// Crosshatch geometry & tilt limits
export const REST_HATCH_ANGLE = -Math.PI * 0.25;
export const COUNTER_HATCH_ANGLE = Math.PI * 0.25;
export const HATCH_BASE_LEN = 8;
export const HATCH_EXTRA_LEN = 2.2;
export const MAX_HATCH_DEFLECT = 22 * (Math.PI / 180);

// Damped harmonic spring physics constants
export const DOT_OMEGA = 14.0;
export const DOT_ZETA = 0.68;
export const DOT_STIFF = DOT_OMEGA * DOT_OMEGA;
export const DOT_DAMP = 2 * DOT_ZETA * DOT_OMEGA;

export const ANG_OMEGA = 12.5;
export const ANG_ZETA = 0.76;
export const ANG_STIFF = ANG_OMEGA * ANG_OMEGA;
export const ANG_DAMP = 2 * ANG_ZETA * ANG_OMEGA;

// Timing & traces
export const CURSOR_DAMPER_MS = 85;
export const HOVER_DAMPER_MS = 180;
export const CURSOR_TRAIL_MS = 480;
export const TRACE_MAX_SEGS = 6;
export const TRACE_FADE_MS = 2600;
export const MINI_TRACE_MAX_SEGS = 4;
export const MINI_TRACE_FADE_MS = 1450;
export const BEACON_MS = 850;
export const ARRIVAL_PULSE_MS = 950;
export const FRONTIER_WAVE_MS = 320;
export const GLYPH_DECAY_TAU = 0.34;
export const WARMTH_TAU = 0.16;

// Ambient stochastic cell light-ups (P6)
export const SPARK_INTERVAL_MIN = 1000;
export const SPARK_INTERVAL_MAX = 1700;
export const SPARK_DUR_MIN = 1600;
export const SPARK_DUR_MAX = 2400;
export const SPARK_MAX_ACTIVE = 14;
export const SPARK_CASCADE_STAGGER_MS = 160;

// Restrained special-action scheduler (P1–P4, T1, C4)
export const SPECIAL_REFRACTORY_MIN = 7000;
export const SPECIAL_REFRACTORY_MAX = 11200;
export const PEER_REVIEW_GAP_MIN = 25000;
export const PEER_REVIEW_GAP_MAX = 35000;
export const PIN_MAX_COUNT = 3;
export const PIN_TTL_MS = 15000;

// Moving-parent autonomous mini-agent swarms (P7)
export const SWARM_GAP_MIN = 8000;
export const SWARM_GAP_MAX = 14000;
export const SWARM_MAX_MINI_TOTAL = 10;
export const MINI_SIZE = 11;
export const MINI_HALF = 5.5;

// Landscape modification (L1 transient flips & L2 persistent cultivated ring buffer)
export const L1_MAX_FLIPS = 10;
export const L1_TTL_MIN = 10000;
export const L1_TTL_MAX = 15000;
export const L2_MAX_TILES = 25;

// R2 memory decay & R3 log-normal dwell bounds
export const MEMORY_DECAY_MS = 45000;
export const DWELL_MIN_MS = 1400;
export const DWELL_MAX_MS = 6200;
export const DWELL_MEDIAN_MS = 2600;
export const DWELL_LOG_SIGMA = 0.44;

// P5 respectful cursor curiosity & peer repulsion
export const CURIOSITY_LINGER_MS = 1200;
export const CURIOSITY_COOLDOWN_MS = 4500;
export const AGENT_MIN_SEP = 4.2;

// Read-only DOM scanner selectors (T1–T3, C2)
export const PRIMARY_BLOCK_SELECTOR =
  'article, .pub-item, .project-item, .note-item, .note-row, .library-item, .cv-entry, .cv-item, .news-item, li.entry';
export const SECONDARY_BLOCK_SELECTOR = 'p, h2';
export const INTERACTIVE_SELECTOR =
  'a, button, input, textarea, select, label, summary, [role="button"], .m2-swarm-inspector';

// Typography & proof glyphs
export const GLYPH_FONT =
  '400 12.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
export const MINI_GLYPH_FONT =
  '500 8.5px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
export const TAG_FONT =
  '500 9px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
export const CURSOR_GLYPHS = ['\u00B7', '\u2236', '\u2218', '+'];
export const AGENT_GLYPHS = ['\u00B7', '\u2236', '\u2218', '\u2713'];
export const SPARK_GLYPHS = ['\u00B7', '\u2236', '\u2218'];

// 5 Cohesive Flexoki Fountain-Pen Ink Agent Personas
export const AGENT_SPECS = [
  {
    id: 0,
    label: 'ag\u00B71',
    homeSide: 'left',
    bandY5: 0.22,
    bandY4: 0.28,
    bandY2: 0.34,
    initVerb: 'route',
    claimVerb: 'route',
    verbs: ['batch', 'route', 'trace', 'step', 'sync'],
  },
  {
    id: 1,
    label: 'ag\u00B72',
    homeSide: 'right',
    bandY5: 0.30,
    bandY4: 0.34,
    bandY2: 0.64,
    initVerb: 'verify',
    claimVerb: 'eval',
    verbs: ['eval', 'verify', 'grade', 'check', 'diff'],
  },
  {
    id: 2,
    label: 'ag\u00B73',
    homeSide: 'left',
    bandY5: 0.54,
    bandY4: 0.72,
    bandY2: 0.54,
    initVerb: 'cite',
    claimVerb: 'cite',
    verbs: ['index', 'fetch', 'cite', 'read', 'scan'],
  },
  {
    id: 3,
    label: 'ag\u00B74',
    homeSide: 'right',
    bandY5: 0.70,
    bandY4: 0.74,
    bandY2: 0.70,
    initVerb: 'roll',
    claimVerb: 'roll',
    verbs: ['roll', 'tune', 'rank', 'prune', 'probe'],
  },
  {
    id: 4,
    label: 'ag\u00B75',
    homeSide: 'left',
    bandY5: 0.82,
    bandY4: 0.82,
    bandY2: 0.82,
    initVerb: 'plan',
    claimVerb: 'plan',
    verbs: ['plan', 'grep', 'parse', 'score', 'draft'],
  },
];

// Authentic Flexoki 600 (Light #FFFCF0) / 400 (Dark #100F0F) archival fountain-pen inks
export const PALETTES = {
  light: {
    gridRgb: '92, 76, 58',
    gridAlpha: 0.125,
    solidGridRgb: '124, 78, 44',
    solidGridAlpha: 0.25,
    agentSolidAlpha: 0.15,
    lampRgb: '222, 168, 92',
    lampAlpha: 0.085,
    sunlitRgb: '224, 174, 96',
    sunlitAlpha: 0.048,
    dotRest: [108, 90, 72],
    dotBaseAlpha: 0.28,
    hatchRest: [102, 84, 66],
    hatchBaseAlpha: 0.27,
    ochre: [173, 131, 1],
    terra: [188, 82, 21],
    terraRgb: '188, 82, 21',
    inks: [
      { hex: '#BC5215', arr: [188, 82, 21], rgb: '188, 82, 21', lampRgb: '212, 132, 74' },
      { hex: '#66800B', arr: [102, 128, 11], rgb: '102, 128, 11', lampRgb: '132, 156, 62' },
      { hex: '#205EA6', arr: [32, 94, 166], rgb: '32, 94, 166', lampRgb: '82, 132, 188' },
      { hex: '#5E409D', arr: [94, 64, 157], rgb: '94, 64, 157', lampRgb: '134, 108, 184' },
      { hex: '#AD8301', arr: [173, 131, 1], rgb: '173, 131, 1', lampRgb: '204, 168, 66' },
    ],
    cursorRailRgb: '164, 74, 28',
    cursorRailAlpha: 0.42,
    cursorFillAlpha: 0.13,
    cursorStrokeAlpha: 0.48,
    cursorTagAlpha: 0.56,
    agentFillAlpha: 0.11,
    agentStrokeAlpha: 0.58,
    agentCornerAlpha: 0.86,
    agentRailAlpha: 0.21,
    agentLampAlpha: 0.055,
    agentTraceAlpha: 0.44,
    agentTagAlpha: 0.68,
    glyphPeakAlpha: 0.78,
    sparkBorderMult: 1.75,
    sparkGlyphPeak: 0.62,
    inspectWashAlpha: 0.025,
    inspectDashAlpha: 0.15,
    inspectCornerAlpha: 0.36,
    inspectRailAlpha: 0.30,
    hoverWashAlpha: 0.030,
    hoverDashAlpha: 0.19,
    hoverCornerAlpha: 0.38,
    hoverRailAlpha: 0.24,
    voronoiAlpha: 0.11,
  },
  dark: {
    gridRgb: '218, 206, 190',
    gridAlpha: 0.115,
    solidGridRgb: '226, 178, 134',
    solidGridAlpha: 0.23,
    agentSolidAlpha: 0.145,
    lampRgb: '220, 141, 99',
    lampAlpha: 0.10,
    sunlitRgb: '216, 152, 92',
    sunlitAlpha: 0.040,
    dotRest: [208, 196, 178],
    dotBaseAlpha: 0.24,
    hatchRest: [210, 198, 182],
    hatchBaseAlpha: 0.24,
    ochre: [208, 162, 21],
    terra: [218, 112, 44],
    terraRgb: '218, 112, 44',
    inks: [
      { hex: '#DA702C', arr: [218, 112, 44], rgb: '218, 112, 44', lampRgb: '226, 136, 78' },
      { hex: '#879A39', arr: [135, 154, 57], rgb: '135, 154, 57', lampRgb: '150, 168, 86' },
      { hex: '#4385BE', arr: [67, 133, 190], rgb: '67, 133, 190', lampRgb: '96, 152, 202' },
      { hex: '#8B7EC8', arr: [139, 126, 200], rgb: '139, 126, 200', lampRgb: '156, 145, 208' },
      { hex: '#D0A215', arr: [208, 162, 21], rgb: '208, 162, 21', lampRgb: '216, 178, 72' },
    ],
    cursorRailRgb: '218, 128, 76',
    cursorRailAlpha: 0.44,
    cursorFillAlpha: 0.16,
    cursorStrokeAlpha: 0.54,
    cursorTagAlpha: 0.60,
    agentFillAlpha: 0.14,
    agentStrokeAlpha: 0.64,
    agentCornerAlpha: 0.90,
    agentRailAlpha: 0.23,
    agentLampAlpha: 0.068,
    agentTraceAlpha: 0.48,
    agentTagAlpha: 0.72,
    glyphPeakAlpha: 0.82,
    sparkBorderMult: 1.85,
    sparkGlyphPeak: 0.68,
    inspectWashAlpha: 0.032,
    inspectDashAlpha: 0.17,
    inspectCornerAlpha: 0.40,
    inspectRailAlpha: 0.32,
    hoverWashAlpha: 0.038,
    hoverDashAlpha: 0.21,
    hoverCornerAlpha: 0.42,
    hoverRailAlpha: 0.26,
    voronoiAlpha: 0.115,
  },
};

// --- Math & Distribution Helpers ---

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(edge0, edge1, x) {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / span);
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) * 0.5;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

export function sampleLogNormalDwell() {
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  const ms = Math.exp(Math.log(DWELL_MEDIAN_MS) + DWELL_LOG_SIGMA * z);
  return clamp(Math.round(ms), DWELL_MIN_MS, DWELL_MAX_MS);
}

export function sampleSpecialGap() {
  const expTail = -Math.log(Math.max(0.06, Math.random())) * 2000;
  return clamp(Math.round(SPECIAL_REFRACTORY_MIN + expTail), SPECIAL_REFRACTORY_MIN, SPECIAL_REFRACTORY_MAX);
}

export function round4(v) {
  return Math.round(v * 10000) / 10000;
}

export function pad2(n) {
  const v = Math.abs(Math.floor(n)) % 100;
  return v < 10 ? `0${v}` : String(v);
}

export function formatSeedHex(seed) {
  let h = (seed >>> 0).toString(16);
  while (h.length < 4) h = `0${h}`;
  return h.slice(-6);
}

export function sparkEnvelope(p) {
  if (p <= 0 || p >= 1) return 0;
  if (p < 0.28) return smoothstep(0, 0.28, p);
  const tail = (p - 0.28) / 0.72;
  return Math.pow(1 - smoothstep(0, 1, tail), 1.15);
}

export function weightedPick(items) {
  let total = 0;
  for (let i = 0; i < items.length; i += 1) total += items[i].w;
  if (total <= 0) return items[Math.floor(Math.random() * items.length)];
  let r = Math.random() * total;
  for (let j = 0; j < items.length; j += 1) {
    r -= items[j].w;
    if (r <= 0) return items[j];
  }
  return items[items.length - 1];
}

export function readPersistedState() {
  try {
    const raw = typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.noiseSeed !== 'number' || !Number.isFinite(parsed.noiseSeed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function classifyDomBlock(el) {
  if (!el || !el.classList) return 'prose';
  if (el.classList.contains('pub-item')) return 'pub';
  if (el.classList.contains('project-item')) return 'project';
  if (el.classList.contains('note-item') || el.classList.contains('note-row')) return 'note';
  if (el.classList.contains('library-item')) return 'library';
  const tag = el.tagName ? el.tagName.toLowerCase() : '';
  if (tag === 'h2') return 'heading';
  if (tag === 'article') return 'note';
  return 'prose';
}

export function contextualVerbForKind(kind) {
  if (kind === 'pub') return 'cite';
  if (kind === 'project') return 'eval';
  if (kind === 'library') return 'scan';
  if (kind === 'heading') return 'route';
  return 'read';
}

export function isEditableOrModalFocused() {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (el) {
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
      return true;
    }
    if (el.closest && el.closest('[role="dialog"], .cmdk-backdrop, .keysheet-backdrop')) {
      return true;
    }
  }
  if (document.querySelector) {
    const openModal = document.querySelector(
      '.cmdk-backdrop.is-open, .keysheet-backdrop.is-open, .cmdk-backdrop:not([hidden])[aria-hidden="false"], .keysheet-backdrop:not([hidden])[aria-hidden="false"], [data-cmdk-open="true"]'
    );
    if (openModal) return true;
  }
  return false;
}

// --- I1: Room-Aware Personality from window.location.pathname ---

export function detectRoomMode() {
  let p = '';
  try {
    p = typeof window !== 'undefined' && window.location && window.location.pathname
      ? String(window.location.pathname).toLowerCase()
      : '';
  } catch {
    p = '';
  }
  p = p.replace(/\/index\.html$/, '/');
  if (/(^|\/)projects(\/|$)/.test(p)) return 'projects';
  if (/(^|\/)library(\/|$)/.test(p)) return 'library';
  if (/(^|\/)notes(\/|$)/.test(p)) return 'notes';
  if (/(^|\/)cv(\/|$)/.test(p)) return 'cv';
  return 'home';
}

export function detectEssayPage() {
  try {
    if (typeof document !== 'undefined' && document.querySelector && document.querySelector('.note-back')) {
      return true;
    }
    const p = typeof window !== 'undefined' && window.location && window.location.pathname
      ? String(window.location.pathname).toLowerCase().replace(/\/index\.html$/, '/').replace(/\/+$/, '')
      : '';
    if (/(^|\/)notes\/[^/]+$/.test(p)) return true;
  } catch {}
  return false;
}

export function getRoomProfile() {
  const mode = detectRoomMode();
  const essay = mode === 'notes' && detectEssayPage();
  if (mode === 'projects') {
    return {
      mode: 'projects',
      isEssay: false,
      stepDurMult: 1.0,
      dwellDurMult: 1.0,
      specialGapMult: 1.0,
      swarmGapMult: 1.0,
      sparkGapMult: 1.0,
      allowAutonomousSpecials: true,
      allowAutonomousSwarms: true,
      allowAutonomousCrossColumn: true,
      outerMarginOnly: false,
      preferredAgents: [0, 3],
    };
  }
  if (mode === 'library') {
    return {
      mode: 'library',
      isEssay: false,
      stepDurMult: 1.04,
      dwellDurMult: 1.05,
      specialGapMult: 1.04,
      swarmGapMult: 1.15,
      sparkGapMult: 1.0,
      allowAutonomousSpecials: true,
      allowAutonomousSwarms: true,
      allowAutonomousCrossColumn: true,
      outerMarginOnly: false,
      preferredAgents: [2],
    };
  }
  if (mode === 'notes') {
    return {
      mode: 'notes',
      isEssay: essay,
      stepDurMult: 1.30,
      dwellDurMult: 1.20,
      specialGapMult: 1.30,
      swarmGapMult: 1.30,
      sparkGapMult: 1.25,
      allowAutonomousSpecials: true,
      allowAutonomousSwarms: true,
      allowAutonomousCrossColumn: !essay,
      outerMarginOnly: false,
      preferredAgents: [1, 2],
    };
  }
  if (mode === 'cv') {
    return {
      mode: 'cv',
      isEssay: false,
      stepDurMult: 1 / 0.55,
      dwellDurMult: 1 / 0.55,
      specialGapMult: 1 / 0.55,
      swarmGapMult: 1 / 0.55,
      sparkGapMult: 1 / 0.55,
      allowAutonomousSpecials: false,
      allowAutonomousSwarms: false,
      allowAutonomousCrossColumn: false,
      outerMarginOnly: true,
      preferredAgents: [1, 2],
    };
  }
  return {
    mode: 'home',
    isEssay: false,
    stepDurMult: 1.0,
    dwellDurMult: 1.0,
    specialGapMult: 1.0,
    swarmGapMult: 1.0,
    sparkGapMult: 1.0,
    allowAutonomousSpecials: true,
    allowAutonomousSwarms: true,
    allowAutonomousCrossColumn: true,
    outerMarginOnly: false,
    preferredAgents: null,
  };
}

export function sampleRoomDwell() {
  return Math.round(sampleLogNormalDwell() * getRoomProfile().dwellDurMult);
}

export function sampleRoomSpecialGap() {
  return Math.round(sampleSpecialGap() * getRoomProfile().specialGapMult);
}

// --- Seeded PRNG & 2D Simplex Noise ---

export function createSeededRng(seed) {
  let s = (seed >>> 0) || 1337;
  return function nextRand() {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createSimplex2D(seed) {
  const nextRand = createSeededRng(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) p[i] = i;
  for (let j = 255; j > 0; j -= 1) {
    const k = Math.floor(nextRand() * (j + 1));
    const tmp = p[j];
    p[j] = p[k];
    p[k] = tmp;
  }

  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  for (let m = 0; m < 512; m += 1) {
    perm[m] = p[m & 255];
    permMod12[m] = perm[m] % 12;
  }

  const grad3 = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [1, 0], [-1, 0],
    [0, 1], [0, -1], [0, 1], [0, -1],
  ];
  const F2 = 0.5 * (Math.sqrt(3) - 1);
  const G2 = (3 - Math.sqrt(3)) / 6;

  return function noise2D(xin, yin) {
    let n0 = 0;
    let n1 = 0;
    let n2 = 0;
    const skew = (xin + yin) * F2;
    const ix = Math.floor(xin + skew);
    const iy = Math.floor(yin + skew);
    const t = (ix + iy) * G2;
    const x0 = xin - (ix - t);
    const y0 = yin - (iy - t);

    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = ix & 255;
    const jj = iy & 255;

    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      t0 *= t0;
      const g0 = grad3[permMod12[ii + perm[jj]]];
      n0 = t0 * t0 * (g0[0] * x0 + g0[1] * y0);
    }

    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      t1 *= t1;
      const g1 = grad3[permMod12[ii + i1 + perm[jj + j1]]];
      n1 = t1 * t1 * (g1[0] * x1 + g1[1] * y1);
    }

    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      t2 *= t2;
      const g2 = grad3[permMod12[ii + 1 + perm[jj + 1]]];
      n2 = t2 * t2 * (g2[0] * x2 + g2[1] * y2);
    }

    return clamp01(0.5 + 35.0 * (n0 + n1 + n2));
  };
}
