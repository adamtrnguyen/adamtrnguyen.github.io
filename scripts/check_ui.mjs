#!/usr/bin/env node
/**
 * V3 headless Patchright CDP smoke test for adamtrnguyen.github.io.
 *
 * Launches an ephemeral local HTTP server over --dir (default: _site) and its
 * own isolated headless Chromium instance (NEVER touches :9333 or :9334!).
 *
 * Usage:
 *   node scripts/check_ui.mjs --dir _site
 *   node scripts/check_ui.mjs --url http://127.0.0.1:4000
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROUTES = [
  "/",
  "/projects/",
  "/library/",
  "/notes/",
  "/notes/eval-forensics/",
  "/cv/",
  "/colophon/",
];

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
  { name: "compact", width: 320, height: 568 },
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

const CAREER_PATCHRIGHT_FALLBACK = "/Users/adam/Research/career/node_modules/patchright";

function parseArgs(argv) {
  const opts = { dir: "_site", url: null, timeout: 15000 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir") opts.dir = argv[++i];
    else if (arg === "--url") opts.url = argv[++i];
    else if (arg === "--timeout") opts.timeout = Number(argv[++i]) || 15000;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node scripts/check_ui.mjs [--dir _site | --url http://127.0.0.1:4000] [--timeout 15000]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return opts;
}

async function loadPatchright() {
  const candidates = [];
  if (process.env.PATCHRIGHT_PATH) candidates.push(process.env.PATCHRIGHT_PATH);
  candidates.push("patchright");
  candidates.push(CAREER_PATCHRIGHT_FALLBACK);

  const req = createRequire(import.meta.url);

  for (const candidate of candidates) {
    try {
      if (candidate === "patchright") {
        return await import("patchright");
      }
      const abs = resolve(candidate);
      if (!existsSync(abs)) continue;
      const st = statSync(abs);
      if (st.isDirectory()) {
        const esmEntry = join(abs, "index.mjs");
        if (existsSync(esmEntry)) {
          return await import(pathToFileURL(esmEntry).href);
        }
        return req(abs);
      }
      return await import(pathToFileURL(abs).href);
    } catch {
      // Try next resolution candidate.
    }
  }

  throw new Error(
    `Could not resolve Patchright. Set PATCHRIGHT_PATH or install patchright (checked env, local node_modules, and ${CAREER_PATCHRIGHT_FALLBACK}).`
  );
}

function startStaticServer(rootDir) {
  const absRoot = resolve(rootDir);
  if (!existsSync(absRoot) || !statSync(absRoot).isDirectory()) {
    throw new Error(`Static directory does not exist: ${absRoot} (run 'just build' first)`);
  }

  return new Promise((resolvePromise, rejectPromise) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath.endsWith("/")) relPath += "index.html";
      const filePath = resolve(absRoot, `.${relPath}`);

      if (!filePath.startsWith(absRoot)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      let target = filePath;
      if (existsSync(target) && statSync(target).isDirectory()) {
        target = join(target, "index.html");
      }

      if (!existsSync(target) || !statSync(target).isFile()) {
        const notFound = join(absRoot, "404.html");
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end(existsSync(notFound) ? readFileSync(notFound) : "Not found");
        return;
      }

      const ext = extname(target).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(readFileSync(target));
    });

    server.on("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolvePromise({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

class CheckRunner {
  constructor() {
    this.results = [];
  }

  pass(name, detail) {
    this.results.push({ status: "PASS", name, detail });
    console.log(`[PASS] ${name}: ${detail}`);
  }

  fail(name, detail) {
    this.results.push({ status: "FAIL", name, detail });
    console.error(`[FAIL] ${name}: ${detail}`);
  }

  get failureCount() {
    return this.results.filter((r) => r.status === "FAIL").length;
  }
}

async function waitFrames(page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise((resolveFrame) => {
        let rem = n;
        function tick() {
          rem -= 1;
          if (rem <= 0) resolveFrame();
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    count
  );
}

// Patchright runs page.evaluate in an isolated world by default; use main world
// when inspecting page-owned window globals (e.g. window.__m2Control).
const evaluateMainWorld = (page, fn, arg) => page.evaluate(fn, arg, undefined, false);

async function runChecks(baseUrl, timeout) {
  const { chromium } = await loadPatchright();
  const runner = new CheckRunner();

  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];
  const localHttpErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "no-preference",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);

    const origin = new URL(baseUrl).origin;
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(`${page.url()}: ${msg.text()}`);
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(`${page.url()}: ${err.message}`);
    });
    page.on("response", (resp) => {
      if (resp.url().startsWith(origin) && resp.status() >= 400) {
        localHttpErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });

    // Single-pass route checks: load each route once with waitUntil:"load",
    // running desktop route-specific checks (overlays, M2, cite popover, print media)
    // alongside 0px horizontal overflow across 1440x900, 390x844, 320x568.
    const overflowFailures = [];
    let currentVp = { width: 1440, height: 900 };
    const ensureViewport = async (width, height) => {
      if (currentVp.width !== width || currentVp.height !== height) {
        await page.setViewportSize({ width, height });
        currentVp = { width, height };
      }
    };

    for (const route of ROUTES) {
      const targetUrl = new URL(route, baseUrl).href;
      await ensureViewport(1440, 900);
      const resp = await page.goto(targetUrl, { waitUntil: "load" });
      if (!resp || resp.status() !== 200) {
        overflowFailures.push(`${route}: HTTP ${resp ? resp.status() : "no response"}`);
        continue;
      }

      // Desktop (1440x900) overflow check first while already at desktop viewport
      await waitFrames(page, route === "/" ? 2 : 1);
      const desktopMetrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (desktopMetrics.scrollWidth > desktopMetrics.innerWidth) {
        overflowFailures.push(
          `${route} @ 1440x900: overflow ${desktopMetrics.scrollWidth - desktopMetrics.innerWidth}px (${desktopMetrics.scrollWidth} > ${desktopMetrics.innerWidth})`
        );
      }

      if (route === "/") {
        await page.waitForFunction(() => Boolean(window.__m2Control));

        // 2. Keyboard overlays (0ms Cmd/Ctrl+K palette + Esc, ? keysheet + Esc, . Swarm Inspector)
        // 0px chrome at rest before pressing '.'
        const restChrome = await page.evaluate(() => {
          const ins = document.querySelector(".m2-swarm-inspector, .m2-inspector");
          const cmdk = document.querySelector(".cmdk-backdrop");
          const ks = document.querySelector(".keysheet-backdrop");
          return {
            inspectorPresent: Boolean(ins),
            inspectorHeight: ins ? ins.getBoundingClientRect().height : 0,
            cmdkPresent: Boolean(cmdk),
            keysheetPresent: Boolean(ks),
          };
        });
        if (
          !restChrome.inspectorPresent &&
          restChrome.inspectorHeight === 0 &&
          !restChrome.cmdkPresent &&
          !restChrome.keysheetPresent
        ) {
          runner.pass("Rest Chrome", "0px chrome at rest (inspector, palette, keysheet lazily unmounted)");
        } else {
          runner.fail("Rest Chrome", `Unexpected overlay mounted at rest: ${JSON.stringify(restChrome)}`);
        }

        // Cmd/Ctrl+K opens 0ms palette & Esc closes
        await page.keyboard.press("Control+k");
        const cmdkOpen = await page.evaluate(() => {
          const backdrop = document.querySelector(".cmdk-backdrop");
          const dialog = document.querySelector(".cmdk-dialog");
          const input = document.querySelector(".cmdk-input");
          const items = document.querySelectorAll(".cmdk-item");
          const durBackdrop = backdrop ? getComputedStyle(backdrop).transitionDuration : "";
          const durDialog = dialog ? getComputedStyle(dialog).transitionDuration : "";
          return {
            open: Boolean(backdrop && backdrop.classList.contains("is-open")),
            focused: document.activeElement === input,
            itemCount: items.length,
            durBackdrop,
            durDialog,
          };
        });
        await page.keyboard.press("Escape");
        const cmdkClosed = await page.evaluate(() => {
          const backdrop = document.querySelector(".cmdk-backdrop");
          return Boolean(
            backdrop && !backdrop.classList.contains("is-open") && backdrop.getAttribute("aria-hidden") === "true"
          );
        });

        const zeroTransition = (dur) => !dur || dur.split(",").every((d) => parseFloat(d) === 0);
        if (
          cmdkOpen.open &&
          cmdkOpen.focused &&
          cmdkOpen.itemCount >= 6 &&
          zeroTransition(cmdkOpen.durBackdrop) &&
          zeroTransition(cmdkOpen.durDialog) &&
          cmdkClosed
        ) {
          runner.pass("Command Palette (⌘K)", `0ms open (${cmdkOpen.itemCount} items), focused input, Esc closes cleanly`);
        } else {
          runner.fail("Command Palette (⌘K)", `open=${JSON.stringify(cmdkOpen)} closed=${cmdkClosed}`);
        }

        // '?' opens keysheet & Esc closes
        await page.keyboard.press("?");
        const keysheetOpen = await page.evaluate(() => {
          const backdrop = document.querySelector(".keysheet-backdrop");
          const rows = document.querySelectorAll(".keysheet-row");
          return {
            open: Boolean(backdrop && backdrop.classList.contains("is-open")),
            rows: rows.length,
          };
        });
        await page.keyboard.press("Escape");
        const keysheetClosed = await page.evaluate(() => {
          const backdrop = document.querySelector(".keysheet-backdrop");
          return Boolean(
            backdrop && !backdrop.classList.contains("is-open") && backdrop.getAttribute("aria-hidden") === "true"
          );
        });
        if (keysheetOpen.open && keysheetOpen.rows >= 6 && keysheetClosed) {
          runner.pass("Keysheet (?)", `opened (${keysheetOpen.rows} rows) and closed via Esc`);
        } else {
          runner.fail("Keysheet (?)", `open=${JSON.stringify(keysheetOpen)} closed=${keysheetClosed}`);
        }

        // '.' toggles Swarm Inspector (0px before, mounted after '.', unmounted after second '.')
        await page.keyboard.press(".");
        await waitFrames(page, 1);
        const insAfterOpen = await evaluateMainWorld(page, () => {
          const el = document.querySelector(".m2-swarm-inspector, .m2-inspector");
          const rect = el ? el.getBoundingClientRect() : null;
          return {
            apiOpen: Boolean(window.__m2Control && window.__m2Control.isInspectorOpen()),
            present: Boolean(el),
            height: rect ? Math.round(rect.height) : 0,
          };
        });
        await page.keyboard.press(".");
        await waitFrames(page, 1);
        const insAfterClose = await evaluateMainWorld(page, () => {
          const el = document.querySelector(".m2-swarm-inspector, .m2-inspector");
          return {
            apiOpen: Boolean(window.__m2Control && window.__m2Control.isInspectorOpen()),
            present: Boolean(el),
          };
        });
        if (
          insAfterOpen.apiOpen &&
          insAfterOpen.present &&
          insAfterOpen.height > 0 &&
          !insAfterClose.apiOpen &&
          !insAfterClose.present
        ) {
          runner.pass(
            "Swarm Inspector (.)",
            `toggled open (${insAfterOpen.height}px) and unmounted cleanly on second '.'`
          );
        } else {
          runner.fail("Swarm Inspector (.)", `open=${JSON.stringify(insAfterOpen)} close=${JSON.stringify(insAfterClose)}`);
        }

        // 3. window.__m2Control: togglePause, spawnSwarm (moving parent), dispatchPacket (zero receiver teleport)
        const m2Report = await evaluateMainWorld(page, async () => {
          const ctrl = window.__m2Control;
          if (!ctrl) return { ok: false, reason: "window.__m2Control is undefined" };

          const requiredFns = [
            "togglePause",
            "isPaused",
            "toggleInspector",
            "isInspectorOpen",
            "reseed",
            "step",
            "spawnSwarm",
            "dispatchPacket",
            "getStatus",
          ];
          const missingFns = requiredFns.filter((fn) => typeof ctrl[fn] !== "function");
          if (missingFns.length) return { ok: false, reason: `missing methods: ${missingFns.join(", ")}` };

          // Verify togglePause
          ctrl.togglePause(true);
          const pausedTrue = ctrl.isPaused() === true;
          ctrl.togglePause(false);
          const pausedFalse = ctrl.isPaused() === false;
          if (!pausedTrue || !pausedFalse) {
            return { ok: false, reason: `togglePause failed (true=${pausedTrue}, false=${pausedFalse})` };
          }

          // Verify spawnSwarm with moving parent
          const preStatus = ctrl.getStatus();
          const movingCandidate = (preStatus.agents || []).find((a) => a.state === "move");
          const preferredParentId = movingCandidate ? movingCandidate.id : 0;
          const swarmRes = ctrl.spawnSwarm(preferredParentId);
          const parentId =
            swarmRes && typeof swarmRes.parentId === "number" ? swarmRes.parentId : preferredParentId;

          const swarmCheck = await new Promise((resolveSwarm) => {
            const start = performance.now();
            let initialParent = null;
            let maxParentMovePx = 0;
            let sawActiveSwarm = false;
            let peakMiniCount = 0;

            function sample() {
              const st = ctrl.getStatus();
              if (st.activeSwarms >= 1 && st.miniAgentCount > 0) {
                sawActiveSwarm = true;
                peakMiniCount = Math.max(peakMiniCount, st.miniAgentCount);
              }
              const parent = (st.agents || []).find((a) => a.id === parentId);
              if (parent) {
                if (!initialParent) {
                  initialParent = { x: parent.x, y: parent.y };
                } else {
                  const dist = Math.hypot(parent.x - initialParent.x, parent.y - initialParent.y);
                  if (dist > maxParentMovePx) maxParentMovePx = dist;
                }
              }
              const elapsed = performance.now() - start;
              if ((sawActiveSwarm && peakMiniCount >= 4 && maxParentMovePx > 2 && elapsed >= 250) || elapsed >= 3200) {
                resolveSwarm({
                  sawActiveSwarm,
                  peakMiniCount,
                  parentId,
                  maxParentMovePx: Math.round(maxParentMovePx * 10) / 10,
                });
                return;
              }
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          });

          // Verify dispatchPacket with zero receiver teleport across frame-by-frame rAF sampling,
          // exiting early once the packet handoff settles.
          const pkt = ctrl.dispatchPacket(0);
          if (!pkt || typeof pkt.receiverId !== "number") {
            return {
              ok: false,
              reason: `dispatchPacket returned invalid payload: ${JSON.stringify(pkt)}`,
              swarmCheck,
            };
          }

          const packetCheck = await new Promise((resolvePkt) => {
            const start = performance.now();
            const prevPos = new Map();
            let receiverMaxDeltaPx = 0;
            let anyAgentMaxDeltaPx = 0;
            let frames = 0;
            let sawActive = false;
            let settledFrames = 0;

            function sample() {
              frames += 1;
              const st = ctrl.getStatus();
              if (st.activeSpecial) {
                sawActive = true;
                settledFrames = 0;
              } else if (sawActive) {
                settledFrames += 1;
              }
              for (const ag of st.agents || []) {
                const prev = prevPos.get(ag.id);
                if (prev) {
                  const d = Math.hypot(ag.x - prev.x, ag.y - prev.y);
                  if (d > anyAgentMaxDeltaPx) anyAgentMaxDeltaPx = d;
                  if (ag.id === pkt.receiverId && d > receiverMaxDeltaPx) receiverMaxDeltaPx = d;
                }
                prevPos.set(ag.id, { x: ag.x, y: ag.y });
              }
              const elapsed = performance.now() - start;
              if ((sawActive && settledFrames >= 3 && elapsed >= 250) || elapsed >= 1500) {
                resolvePkt({
                  senderId: pkt.senderId,
                  receiverId: pkt.receiverId,
                  frames,
                  receiverMaxDeltaPx: Math.round(receiverMaxDeltaPx * 10) / 10,
                  anyAgentMaxDeltaPx: Math.round(anyAgentMaxDeltaPx * 10) / 10,
                });
                return;
              }
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          });

          const ok =
            swarmCheck.sawActiveSwarm &&
            swarmCheck.peakMiniCount >= 4 &&
            swarmCheck.peakMiniCount <= 10 &&
            swarmCheck.maxParentMovePx > 1 &&
            packetCheck.receiverMaxDeltaPx < 18 &&
            packetCheck.anyAgentMaxDeltaPx < 18;

          return { ok, swarmCheck, packetCheck };
        });

        if (m2Report.ok) {
          runner.pass(
            "M2 Control Bridge",
            `togglePause ok; swarm peak=${m2Report.swarmCheck.peakMiniCount} minis, parent moved ${m2Report.swarmCheck.maxParentMovePx}px; P1 packet receiverMaxDelta=${m2Report.packetCheck.receiverMaxDeltaPx}px`
          );
        } else {
          runner.fail("M2 Control Bridge", JSON.stringify(m2Report));
        }
      } else if (route === "/notes/eval-forensics/") {
        // 4. Hovering .cite-ref opens warm-paper popover on /notes/eval-forensics/
        const firstCite = page.locator("a.cite-ref[data-cite-title]").first();
        const citeCount = await page.locator("a.cite-ref[data-cite-title]").count();
        if (citeCount === 0) {
          runner.fail("Cite Popover", "No a.cite-ref[data-cite-title] found on /notes/eval-forensics/");
        } else {
          const expectedTitle = await firstCite.getAttribute("data-cite-title");
          await firstCite.scrollIntoViewIfNeeded();
          await firstCite.hover();
          await page
            .waitForFunction(() => Boolean(document.querySelector(".cite-popover.is-open")), { timeout: 2000 })
            .catch(() => {});
          const popState = await page.evaluate(() => {
            const pop = document.querySelector(".cite-popover");
            if (!pop) return { present: false };
            const style = getComputedStyle(pop);
            const titleEl = pop.querySelector(".cite-popover-title");
            return {
              present: true,
              open: pop.classList.contains("is-open"),
              ariaHidden: pop.getAttribute("aria-hidden"),
              title: titleEl ? titleEl.textContent.trim() : "",
              bg: style.backgroundColor,
              opacity: parseFloat(style.opacity),
            };
          });
          await page.keyboard.press("Escape");
          if (
            popState.present &&
            popState.open &&
            popState.ariaHidden === "false" &&
            popState.title === (expectedTitle || "").trim() &&
            popState.bg &&
            popState.bg !== "rgba(0, 0, 0, 0)"
          ) {
            runner.pass("Cite Popover", `opened warm-paper popover (${popState.bg}) for "${popState.title}"`);
          } else {
            runner.fail(
              "Cite Popover",
              `Unexpected popover state: ${JSON.stringify(popState)} (expected "${expectedTitle}")`
            );
          }
        }
      } else if (route === "/cv/") {
        // 5. @media print emulation hides <canvas> on /cv/
        await page.emulateMedia({ media: "print" });
        await waitFrames(page, 1);
        const printState = await page.evaluate(() => {
          const canvases = Array.from(document.querySelectorAll("canvas"));
          const canvasDetails = canvases.map((c) => {
            const st = getComputedStyle(c);
            const r = c.getBoundingClientRect();
            return { display: st.display, width: r.width, height: r.height };
          });
          const header = document.querySelector(".site-header");
          return {
            canvasCount: canvases.length,
            allCanvasesHidden: canvasDetails.every((d) => d.display === "none" && d.width === 0 && d.height === 0),
            canvasDetails,
            headerHidden: header ? getComputedStyle(header).display === "none" : true,
          };
        });
        await page.emulateMedia({ media: "screen" });
        if (printState.canvasCount >= 1 && printState.allCanvasesHidden && printState.headerHidden) {
          runner.pass("Print Media (/cv/)", `${printState.canvasCount} <canvas> element(s) + chrome hidden under @media print`);
        } else {
          runner.fail("Print Media (/cv/)", JSON.stringify(printState));
        }
      }

      // Check remaining mobile and compact viewports for 0px horizontal overflow
      for (const vp of VIEWPORTS.slice(1)) {
        await ensureViewport(vp.width, vp.height);
        await waitFrames(page, 1);
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        if (metrics.scrollWidth > metrics.innerWidth) {
          overflowFailures.push(
            `${route} @ ${vp.width}x${vp.height}: overflow ${metrics.scrollWidth - metrics.innerWidth}px (${metrics.scrollWidth} > ${metrics.innerWidth})`
          );
        }
      }
    }

    if (overflowFailures.length === 0) {
      runner.pass("Routes & Overflow", `${ROUTES.length} routes x ${VIEWPORTS.length} viewports = 0px horizontal overflow`);
    } else {
      runner.fail("Routes & Overflow", overflowFailures.join("; "));
    }

    // 6. Console errors, page errors & local HTTP errors
    if (consoleErrors.length === 0 && pageErrors.length === 0 && localHttpErrors.length === 0) {
      runner.pass("Console & Runtime", "0 console errors, 0 uncaught pageerrors, 0 local 4xx/5xx responses");
    } else {
      const parts = [];
      if (consoleErrors.length) parts.push(`consoleErrors=${JSON.stringify(consoleErrors)}`);
      if (pageErrors.length) parts.push(`pageErrors=${JSON.stringify(pageErrors)}`);
      if (localHttpErrors.length) parts.push(`localHttpErrors=${JSON.stringify(localHttpErrors)}`);
      runner.fail("Console & Runtime", parts.join(" | "));
    }

    await context.close();
  } finally {
    await browser.close();
  }

  return runner.failureCount;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let serverHandle = null;
  let baseUrl = opts.url;

  try {
    if (!baseUrl) {
      serverHandle = await startStaticServer(opts.dir);
      baseUrl = serverHandle.baseUrl;
    }
    const failures = await runChecks(baseUrl, opts.timeout);
    console.log(`\nUI smoke complete: ${failures === 0 ? "ALL PASSED" : `${failures} FAILURE(S)`}`);
    process.exitCode = failures === 0 ? 0 : 1;
  } catch (err) {
    console.error(`[FAIL] check_ui fatal error: ${err && err.stack ? err.stack : err}`);
    process.exitCode = 1;
  } finally {
    if (serverHandle && serverHandle.server) {
      await new Promise((done) => serverHandle.server.close(done));
    }
  }
}

await main();
