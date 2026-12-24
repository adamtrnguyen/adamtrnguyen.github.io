# M2 Blueprint Canvas Architecture & Invariants

Owner of the ambient Agentic Sandbox Blueprint canvas under `assets/js/m2/`. All modules are native ES modules loaded via `<script type="module" src="/assets/js/m2/index.js"></script>` with zero third-party dependencies.

## 1. Module Boundaries (`assets/js/m2/`)

Keep the canvas split into 5 cohesive modules — do not collapse back into a 5,000-line monolith and do not over-slice into micro-files:

| Module | Responsibility |
|---|---|
| `assets/js/m2/config.js` | Grid constants (`CELL = 26`), 5 Flexoki agent specs & light/dark 600/400 palettes, timing/physics constants, deterministic PRNG, seeded 2D Simplex noise |
| `assets/js/m2/world.js` | Prose-column measurement & `gutterWeight(x)` feather, read-only DOM/corridor scanner (`T1–T3`), `26px` lattice, `L1` transient & `L2` cultivated tile edits, A* corridor pathfinding (`C2`), spring cell physics & `P6` sparks |
| `assets/js/m2/agents.js` | 5-agent FSM (`R1–R4`), smooth step-handoff invariant (zero teleport), `P1–P4` peer actions (all 5 agents can dispatch `P1`), `C1` `◇` claims, `C4` peer-review chord, moving-parent `P7` autonomous swarms, `localStorage` + `BroadcastChannel` state persistence |
| `assets/js/m2/renderer.js` | Offscreen static grid cache, `gutterWeight` continuous muting, reading lamps, `L1/L2` cell rendering, A* whisper frontier wave, `T1/T3` brackets, agents, `P1` packets, moving swarms, cursor Exa loupe |
| `assets/js/m2/index.js` | `<canvas aria-hidden="true">` lifecycle, DPR capping, `document.hidden` / `prefers-reduced-motion` / `a5:theme-change` observers, pointer & keyboard events, hidden `.` Swarm Inspector (`C3`), `window.__m2Control` bridge |

## 2. Continuous Muted Center & Bolted Lattice Eye-Comfort Invariant (Non-Negotiable)

- Dynamically measure the active reading column (`main`, `article`, fallback `~640px` centered) via read-only `getBoundingClientRect()`.
- Apply a smooth multiplicative visibility weight `gutterWeight(x) ∈ [0.26, 1.0]` across a `120px` cubic feather into the prose column (`TEXT_WATERMARK_WEIGHT = 0.24`).
- **NEVER use `destination-out` or clearRect cutouts** to punch a blank hole down the middle of the page. The sheet must read as one continuous archival drafting surface that quietly hushes behind text while preserving `>= 92%` calm Flexoki paper.
- **NEVER slide the grid or tiles with spatial parallax or ambient dot/hatch wobble:** Spatial scrolling/pointer parallax and ambient tile float/tilt cause moiré shimmer and eye strain next to serif prose. Keep the static `26×26px` lattice 100% bolted at `(0, 0)` (interactive pointer/agent spring deflection on hover remains allowed).
- **Ambient life via `A1 + A2` only (light & opacity move, ink stays bolted):**
  - **`A1` Slow Sunlit Canopy Drift:** 3 wide, soft warm radial washes (`~390–470px`, `gutterWeight`-muted) gliding on slow `~18.5–25s` orbits across left/right margins, softly warming the stationary dots/hatches they cross.
  - **`A2` In-Place Ink Breathing:** Slow `~12s` harmonic opacity wave (`±20%` alpha swell on outer margins, damped `0.35×` in center prose, softened `0.45×` on `/cv/`, and frozen at `0` under `prefers-reduced-motion: reduce`) — zero position shift, zero ambient rotation sway.

## 3. Five Flexoki Agents & Behavior Catalog

Five fountain-pen agents (`ag·1` Orange, `ag·2` Green, `ag·3` Blue, `ag·4` Purple, `ag·5` Yellow) operate on the `26×26px` lattice:

- **`R1–R4` organic exploration:** Lévy-flight step distribution (`R1`), `45s` recency-cooled visited memory map (`R2`), Box-Muller log-normal dwells (`1.4–6.2s`, `R3`), and blended DOM-landmark + Simplex noise pocket targeting (`R4`).
- **`T1–T3` read-only DOM awareness:** Scans `.pub-item`, `.project-item`, `.note-row`, `.library-item`, `.cv-entry`, `.news-item`, `article`, `p`, `h2` strictly read-only to route through whitespace corridors and render quiet hover-glance brackets without mutating layout DOM.
- **`P1–P7` restrained signature behaviors (max 1 special peer action active at a time across `P1–P4`/`C4`):**
  - **`P1` multi-agent handoff:** **ALL 5 main agents** (not only `ag·1` Orange) can dispatch an orthogonal info packet tinted in the **sender's** Flexoki ink to any peer (preferring an opposite-margin or distinct-role peer).
  - **`P2–P4`:** Restrained peer observations, margin handshakes, and calibration pulses under a `7–11.2s` refractory window.
  - **`P5`:** Respectful cursor curiosity after `1.2s` pointer linger (`4.5s` cooldown).
  - **`P6`:** Subtle ambient stochastic cell light-ups with occasional `160ms`-staggered 2-hop cascades (`<= 14` active).
  - **`P7`:** Moving-parent autonomous mini-swarms (detailed in §5).
- **`C1–C4` craft mechanics:**
  - **`C1`:** Typed stigmergic `◇` blackboard claims (`Shift+click`, max `3` pins, `15s` TTL, resolving `◇ -> ✓`).
  - **`C2`:** A* whitespace-corridor pathfinding with a `320ms` whisper frontier wave.
  - **`C3`:** Hidden `.` monospace Swarm Inspector (unboxed, `0px` chrome at rest) with `[v]` Voronoi bisectors, `[s]` spawn swarm, `[p]` pause/resume, and `[r]` reseed.
  - **`C4`:** Two-agent peer-review chord (`25–35s` spacing).
- **`L1–L2` landscape modification:**
  - **`L1` (self-healing tile flips):** Transient cell mutations (`<= 10` cells, `10–15s` TTL) flipping `dot <-> 45° hatch` or counter-hatching into a `1px` `#` crosshatch at calm resting alpha (`~0.28`), healing smoothly when TTL expires.
  - **`L2` (persistent cultivated edits):** Completing a verification (`✓`), `C1` claim, or `C4` peer-review chord refines `1–2` cells in a bounded rolling ring buffer (`<= 25` tiles keyed by `col,row`), persisted inside `localStorage` and wiped back to a fresh seeded sheet on `[r]` reseed.

## 4. Zero Mid-Step Teleport Invariant (Critical Regression Guard)

Across **ALL** re-routing triggers (`P1` handoff arrival from ANY agent, `C1` pin claim, `C4` peer-review chord, click-summon):

- **NEVER overwrite `fromCol`, `fromRow`, `col`, `row`, `stepT`, or snap visual `(px, py)` while an agent is mid-step (`phase === 'moving'` with `stepT ∈ (0, 1)`).**
- Route all target updates through universal `routeAgentSmoothly()`, which splices `path = [currentNextCell, ...newPathFromNextCell]` while preserving active `(fromCol, fromRow, stepStart, x, y)` interpolation (and lets in-flight `P1` packets track live receiver coordinates).
- Emit the `✓` receive pulse cleanly in the receiver's ink without phase thrashing or single-frame position jumps.

## 5. Moving-Parent Autonomous Swarms (`P7`)

- **Parent NEVER freezes:** When any main agent triggers a swarm (organically every `8–14s`, via open-margin `dblclick`, via `[s]` in `.` inspector, or via `window.__m2Control.spawnSwarm()`), the parent keeps walking along its own route/tasks normally.
- **Independent fan-out:** Spawn `4–6` miniature `11×11px` Flexoki-tinted outlined boxes with faint `1px` orthogonal trails and `·` / `✓` micro-status. Each routes independently `3–9` cells away (`180–280ms/cell`), dwells `0.7–1.6s` (optionally triggering an `L1` flip), and transitions to `returning` on a staggered schedule.
- **Dynamic live homing:** Returning mini-agents re-target the parent's **LIVE moving `(col, row)`** each grid step, docking cleanly within `<= 1` cell with a quiet `✓` absorption pulse (and an `L2` refinement pulse when the final mini-agent docks).
- **Concurrency cap:** Allow up to `2` simultaneous swarms on wide viewports, strictly capped at **`<= 10` concurrent mini-agents** across the entire canvas, hushed via `gutterWeight` across prose.

- **Zero viewport-edge clipping:** Keep right-margin agent column bounds inset from the viewport edge (`cx0 <= w - 48`) and flip agent label alignment (`textAlign = 'right'`) when near `view.w` so `ag·N · <verb>` tags never clip off-screen.

## 6. Content-Reactive Room & Interaction Hooks (`I1–I4`)

- **`I1` (Room-Aware Personality from `window.location.pathname`):**
  - `/projects/`: Biases special-action and swarm picks toward `ag·1` Orange and `ag·4` Purple.
  - `/library/`: Biases toward `ag·3` Blue (`cite`/`index`/`read`) with calm `P3` shelf scans and `◇` reading pins.
  - `/notes/` and `/notes/<slug>/`: Slows step/special cadence by `~30%` and disables autonomous cross-column center hops on essay pages so long-form prose remains undisturbed while `ag·2` Green (Moss) and `ag·3` Blue quietly accompany from outer margins.
  - `/cv/` ("recruiter mode"): Ultra-quiet `0.55×` pace in far outer margins only; suppresses autonomous swarms, rollouts, and peer-review chords while explicit user click, `dblclick`, and `.` Inspector remain responsive.
- **`I2` (Content-Action Reactions via `a5:content-event` & `<details>` toggle):**
  - Listens on `window` for `a5:content-event` emitted by `assets/js/site.js` (`cite-hover`, `cite-leave`, `notes-filter`, `md-copy`) plus passive capture `toggle` on `<details>` drawers:
    - `cite-hover` (`{ rect, loc, title }`): `ag·3` Blue draws a calm `1px` sighting hairline from its box to the hovered `.cite-ref`'s rect and briefly shows `cite ✓` (never snaps/teleports `ag·3`); cleared on `cite-leave`.
    - `<details>` toggle or `notes-filter`: Rescans DOM blocks immediately; nearest 1–2 margin agents flash a gentle `sync`/`grep` pulse and subtle 1-cell spark.
    - `md-copy`: Emits one subtle outward `1px` Flexoki hairline pulse from the `.page` edge (`export ✓`, `~450ms`).
- **`I3` (Scroll-Paced Reading Companion on `/notes/<slug>/`):**
  - On essay pages (`.note-back` present or `/notes/.+`), `250ms` after scroll settles, gently guides ONE outer-margin agent (`ag·3` Blue or `ag·2` Green) via `routeAgentSmoothly()` to pace vertically beside the active `h2`/`h1` in the upper viewport third (strictly outer margin, zero teleport).
- **`I4` (Library/Project Cross-Link Margin Tick on `/library/`):**
  - Hovering a `.library-item` with a `.page-ref` or internal project/note link draws a quiet `1px` hairline tick from the item edge into the margin showing its `.page-ref` text, clamped cleanly inside the viewport so it never clips.

## 7. Persistence, Performance & Control Bridge

- **Persistence:** Persist agent positions, memory, and `L2` cultivated ring buffer (`<= 25` tiles) in `localStorage["m2-sandbox-agents-v1"]` (throttled `2s`, strictly **`< 3 KB` JSON**) and sync across tabs via `BroadcastChannel("adam-m2-sandbox")` + `storage` events.
- **Performance & CWV (`INP <= 200ms`):** Cap `devicePixelRatio <= 2`; cache the static drafting grid on an offscreen canvas; pause `requestAnimationFrame` cleanly when `document.visibilityState === "hidden"`; render a poised static archival snapshot with **`0 rAF`** under `prefers-reduced-motion: reduce`; keep `<canvas aria-hidden="true">` empty and hidden in `@media print`.
- **Control bridge (`window.__m2Control`):** Expose `{ togglePause, isPaused, toggleInspector, isInspectorOpen, reseed, step, spawnSwarm, dispatchPacket, getRoomMode, getStatus }` used by `assets/js/palette.js`, `assets/js/site.js`, and automated Playwright checks.
