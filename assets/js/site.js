/* Core Site Controls & Craft (C6 Desk-Lamp Wash, C7 Citations & Sidenotes, C10/C11 Filters, C12 .md Copy, I2 Content Events) */

(function () {
  "use strict";

  const THEME_KEY = "a5-flexoki-theme";
  const WASH_DURATION_MS = 340;
  const WASH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
  const CITE_BRIDGE_MS = 120;
  const COPY_FEEDBACK_MS = 1500;
  const root = document.documentElement;

  /* ---------------- Shared Helpers ---------------- */

  function onReady(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn, { once: true });
    } else {
      fn();
    }
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (_) {
        /* fall through to textarea fallback */
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (!ok) throw new Error("Copy failed");
  }

  function emitContentEvent(detail) {
    try {
      window.dispatchEvent(new CustomEvent("a5:content-event", { detail: detail }));
    } catch (_) {}
  }

  /* ---------------- C6: Desk-Lamp Circular Wash Theme Toggle ---------------- */

  function getPreferredTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "dark" || saved === "light") return saved;
    } catch (_) {}
    return "light";
  }

  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    const isDark = theme === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(isDark));
      const label = isDark ? "Switch to light paper theme" : "Switch to dark lamp theme";
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    });
  }

  function commitTheme(theme) {
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (_) {}
    try {
      window.dispatchEvent(new CustomEvent("a5:theme-change", { detail: { theme: theme } }));
    } catch (_) {}
  }

  function toggleTheme(origin) {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    const canTransition = typeof document.startViewTransition === "function" && !prefersReducedMotion();

    if (!canTransition) {
      commitTheme(next);
      return;
    }

    let x = window.innerWidth - 36;
    let y = 36;
    if (origin && origin instanceof Element) {
      const rect = origin.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
    } else if (origin && typeof origin.x === "number" && typeof origin.y === "number") {
      x = origin.x;
      y = origin.y;
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    let transition;
    try {
      transition = document.startViewTransition(() => {
        commitTheme(next);
      });
    } catch (_) {
      commitTheme(next);
      return;
    }

    if (transition && transition.ready) {
      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: [
                "circle(0px at " + x + "px " + y + "px)",
                "circle(" + endRadius + "px at " + x + "px " + y + "px)",
              ],
            },
            {
              duration: WASH_DURATION_MS,
              easing: WASH_EASING,
              pseudoElement: "::view-transition-new(root)",
            }
          );
        })
        .catch(() => {});
    }
  }

  function initThemeToggle() {
    applyTheme(getPreferredTheme());
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleTheme(btn);
      });
    });
  }

  /* ---------------- Mobile Nav & Publication Drawers ---------------- */

  function initMobileNav() {
    const btn = document.getElementById("nav-mobile-btn");
    const menu = document.getElementById("nav-links");
    if (!btn || !menu) return;
    btn.addEventListener("click", () => {
      const open = menu.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(open));
    });
  }

  function initDrawers() {
    document.querySelectorAll("[data-drawer-toggle]").forEach((trigger) => {
      trigger.addEventListener("click", (ev) => {
        ev.preventDefault();
        const targetId = trigger.getAttribute("data-drawer-toggle");
        const panel = targetId ? document.getElementById(targetId) : null;
        if (!panel) return;
        const isOpen = panel.classList.toggle("is-open");
        trigger.classList.toggle("is-active", isOpen);
        trigger.setAttribute("aria-expanded", String(isOpen));
      });
    });

    document.querySelectorAll("[data-copy-target]").forEach((trigger) => {
      trigger.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const targetId = trigger.getAttribute("data-copy-target");
        const codeEl = targetId ? document.getElementById(targetId) : null;
        if (!codeEl) return;
        const text = codeEl.textContent || "";
        const original = trigger.dataset.copyOrig || trigger.textContent;
        trigger.dataset.copyOrig = original;
        try {
          await copyTextToClipboard(text);
          trigger.textContent = "Copied";
        } catch (_) {
          trigger.textContent = "Copy failed";
        }
        window.clearTimeout(Number(trigger.dataset.copyTimer || 0));
        trigger.dataset.copyTimer = String(
          window.setTimeout(() => {
            trigger.textContent = original;
          }, COPY_FEEDBACK_MS)
        );
      });
    });
  }

  /* ---------------- Room Filters (Publications, Projects, Notes C10) ---------------- */

  function initPublicationsFilter() {
    const searchInput = document.getElementById("bib-search");
    const links = document.querySelectorAll("[data-pub-venue]");
    const entries = document.querySelectorAll("[data-pub-entry]");
    if (!entries.length) return;

    let activeVenue = "all";

    function applyFilter() {
      const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
      let visibleCount = 0;

      entries.forEach((entry) => {
        const venue = (entry.getAttribute("data-venue") || "").toLowerCase();
        const hay = (entry.textContent || "").toLowerCase();
        const show = (activeVenue === "all" || venue === activeVenue) && (!query || hay.includes(query));
        entry.classList.toggle("is-filtered-out", !show);
        if (show) visibleCount += 1;
      });

      document.querySelectorAll("[data-year-group]").forEach((group) => {
        const anyVisible = group.querySelector("[data-pub-entry]:not(.is-filtered-out)");
        group.style.display = anyVisible ? "" : "none";
      });

      const empty = document.getElementById("pub-empty");
      if (empty) empty.classList.toggle("is-visible", visibleCount === 0);
    }

    if (searchInput) searchInput.addEventListener("input", applyFilter);

    links.forEach((link) => {
      link.addEventListener("click", (ev) => {
        ev.preventDefault();
        activeVenue = link.getAttribute("data-pub-venue") || "all";
        links.forEach((other) => {
          const on = other === link;
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-current", on ? "true" : "false");
        });
        applyFilter();
      });
    });
  }

  function initProjectFilter() {
    const links = document.querySelectorAll("[data-project-filter]");
    const items = document.querySelectorAll("[data-project-card]");
    if (!links.length || !items.length) return;

    links.forEach((link) => {
      link.addEventListener("click", (ev) => {
        ev.preventDefault();
        const wanted = link.getAttribute("data-project-filter") || "all";
        links.forEach((other) => {
          const on = other === link;
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-current", on ? "true" : "false");
        });

        let visibleCount = 0;
        items.forEach((item) => {
          const tokens = (item.getAttribute("data-tags") || "").split(/\s+/).filter(Boolean);
          const show = wanted === "all" || tokens.includes(wanted);
          item.classList.toggle("is-filtered-out", !show);
          if (show) visibleCount += 1;
        });

        const empty = document.getElementById("project-empty");
        if (empty) empty.classList.toggle("is-visible", visibleCount === 0);
      });
    });
  }

  function initNotesFilter() {
    const buttons = document.querySelectorAll(".notes-filter [data-note-filter]");
    const items = document.querySelectorAll("[data-note-kind]");
    if (!buttons.length || !items.length) return;

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const wanted = btn.getAttribute("data-note-filter") || "all";
        buttons.forEach((other) => {
          other.setAttribute("aria-pressed", String(other === btn));
        });

        let visibleCount = 0;
        items.forEach((item) => {
          const kind = (item.getAttribute("data-note-kind") || "").trim();
          const show = wanted === "all" || kind === wanted;
          item.classList.toggle("is-filtered-out", !show);
          if (show) visibleCount += 1;
        });

        const empty = document.getElementById("notes-empty");
        if (empty) empty.classList.toggle("is-visible", visibleCount === 0);

        emitContentEvent({ type: "notes-filter", filter: wanted });
      });
    });
  }

  /* ---------------- C7: Page-Grounded Hover Citation Popovers ---------------- */

  let citePopoverEl = null;
  let citeActiveTrigger = null;
  let citeHideTimer = 0;

  function ensureCitePopover() {
    if (citePopoverEl) return citePopoverEl;
    const pop = document.createElement("div");
    pop.className = "cite-popover";
    pop.setAttribute("role", "tooltip");
    pop.setAttribute("aria-hidden", "true");

    const head = document.createElement("div");
    head.className = "cite-popover-head";

    const titleLink = document.createElement("a");
    titleLink.className = "cite-popover-title";

    const locSpan = document.createElement("span");
    locSpan.className = "cite-popover-loc";

    head.appendChild(titleLink);
    head.appendChild(locSpan);

    const excerptEl = document.createElement("p");
    excerptEl.className = "cite-popover-excerpt";

    const kindEl = document.createElement("span");
    kindEl.className = "cite-popover-kind";

    pop.appendChild(head);
    pop.appendChild(excerptEl);
    pop.appendChild(kindEl);

    pop.addEventListener("mouseenter", cancelCiteHide);
    pop.addEventListener("mouseleave", scheduleCiteHide);
    pop.addEventListener("focusin", cancelCiteHide);
    pop.addEventListener("focusout", scheduleCiteHide);

    document.body.appendChild(pop);
    citePopoverEl = pop;
    return pop;
  }

  function cancelCiteHide() {
    if (citeHideTimer) {
      window.clearTimeout(citeHideTimer);
      citeHideTimer = 0;
    }
  }

  function hideCitePopover() {
    cancelCiteHide();
    const wasOpen = Boolean(
      citeActiveTrigger || (citePopoverEl && citePopoverEl.classList.contains("is-open"))
    );
    citeActiveTrigger = null;
    if (citePopoverEl) {
      citePopoverEl.classList.remove("is-open");
      citePopoverEl.setAttribute("aria-hidden", "true");
    }
    if (wasOpen) emitContentEvent({ type: "cite-leave" });
  }

  function scheduleCiteHide() {
    cancelCiteHide();
    citeHideTimer = window.setTimeout(() => {
      const active = document.activeElement;
      if (
        citePopoverEl &&
        (citePopoverEl.matches(":hover") || (active && citePopoverEl.contains(active)))
      ) {
        return;
      }
      if (
        citeActiveTrigger &&
        (citeActiveTrigger.matches(":hover") || active === citeActiveTrigger)
      ) {
        return;
      }
      hideCitePopover();
    }, CITE_BRIDGE_MS);
  }

  function showCitePopover(trigger) {
    cancelCiteHide();
    const title = trigger.getAttribute("data-cite-title") || "";
    if (!title) return;
    const loc = trigger.getAttribute("data-cite-loc") || "";
    const excerpt = trigger.getAttribute("data-cite-excerpt") || "";
    const kind = trigger.getAttribute("data-cite-kind") || "";
    const href = trigger.getAttribute("href") || "";

    const pop = ensureCitePopover();
    const titleLink = pop.querySelector(".cite-popover-title");
    const locSpan = pop.querySelector(".cite-popover-loc");
    const excerptEl = pop.querySelector(".cite-popover-excerpt");
    const kindEl = pop.querySelector(".cite-popover-kind");

    titleLink.textContent = title;
    if (href) {
      titleLink.setAttribute("href", href);
      const target = trigger.getAttribute("target");
      if (target) {
        titleLink.setAttribute("target", target);
        titleLink.setAttribute("rel", trigger.getAttribute("rel") || "noopener noreferrer");
      } else {
        titleLink.removeAttribute("target");
        titleLink.removeAttribute("rel");
      }
    } else {
      titleLink.removeAttribute("href");
    }

    locSpan.textContent = loc;
    locSpan.style.display = loc ? "" : "none";

    excerptEl.textContent = excerpt;
    excerptEl.style.display = excerpt ? "" : "none";

    kindEl.textContent = kind;
    kindEl.style.display = kind ? "" : "none";

    citeActiveTrigger = trigger;

    // Measure unscaled layout dimensions so clamping and transform-origin stay exact
    pop.style.left = "0px";
    pop.style.top = "0px";
    const popW = pop.offsetWidth || pop.getBoundingClientRect().width;
    const popH = pop.offsetHeight || pop.getBoundingClientRect().height;
    const rect = trigger.getBoundingClientRect();
    const margin = 12;
    const gap = 8;

    const anchorCenterX = rect.left + rect.width / 2;
    let left = anchorCenterX - popW / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));

    let top = rect.top - popH - gap;
    let oy = "100%";
    if (top < margin) {
      top = rect.bottom + gap;
      oy = "0%";
      if (top + popH > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - popH - margin);
      }
    }

    const ox = Math.max(12, Math.min(anchorCenterX - left, popW - 12));
    pop.style.left = Math.round(left) + "px";
    pop.style.top = Math.round(top) + "px";
    pop.style.setProperty("--pop-ox", Math.round(ox) + "px");
    pop.style.setProperty("--pop-oy", oy);

    pop.setAttribute("aria-hidden", "false");
    pop.classList.add("is-open");
    emitContentEvent({ type: "cite-hover", rect: rect, loc: loc, title: title });
  }

  function initCitePopovers() {
    const refs = document.querySelectorAll("a.cite-ref[data-cite-title]");
    if (!refs.length || !window.matchMedia) return;

    const fineHoverMql = window.matchMedia("(hover: hover) and (pointer: fine)");

    refs.forEach((ref) => {
      ref.addEventListener("mouseenter", () => {
        if (!fineHoverMql.matches) return;
        showCitePopover(ref);
      });
      ref.addEventListener("mouseleave", () => {
        if (!fineHoverMql.matches) return;
        scheduleCiteHide();
      });
      ref.addEventListener("focus", () => {
        if (!fineHoverMql.matches) return;
        showCitePopover(ref);
      });
      ref.addEventListener("blur", () => {
        if (!fineHoverMql.matches) return;
        scheduleCiteHide();
      });
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && citeActiveTrigger) {
        hideCitePopover();
      }
    });

    window.addEventListener(
      "scroll",
      () => {
        if (citeActiveTrigger) hideCitePopover();
      },
      { passive: true }
    );
    window.addEventListener("resize", () => {
      if (citeActiveTrigger) hideCitePopover();
    });
  }

  /* ---------------- C7: Unboxed Gutter Marginalia / Sidenotes ---------------- */

  function findSidenoteForToggle(toggle) {
    const controlsId = toggle.getAttribute("aria-controls");
    if (controlsId) {
      const byId = document.getElementById(controlsId);
      if (byId) return byId;
    }
    const wrap = toggle.closest(".sidenote-wrap");
    if (wrap) {
      const inside = wrap.querySelector(".sidenote");
      if (inside) return inside;
    }
    const numEl = toggle.querySelector(".sidenote-num");
    const num = numEl ? numEl.textContent.trim() : "";
    if (num) {
      return document.querySelector('.sidenote[data-sidenote-num="' + num + '"]');
    }
    return null;
  }

  function initSidenotes() {
    document.querySelectorAll(".sidenote-toggle").forEach((toggle) => {
      toggle.addEventListener("click", () => {
        const note = findSidenoteForToggle(toggle);
        if (!note) return;
        const open = note.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", String(open));
      });
    });
  }

  /* ---------------- C12: Inline .md Mirror Copy ---------------- */

  function getMarkdownAlternateUrl(triggerEl) {
    const linkEl = document.querySelector('link[rel="alternate"][type="text/markdown"]');
    if (linkEl && linkEl.getAttribute("href")) {
      return linkEl.href;
    }
    if (triggerEl && triggerEl.getAttribute && triggerEl.getAttribute("href")) {
      return triggerEl.href || triggerEl.getAttribute("href");
    }
    const fallback = document.querySelector("[data-copy-md]");
    if (fallback && fallback.getAttribute("href")) {
      return fallback.href || fallback.getAttribute("href");
    }
    return null;
  }

  async function copyPageMarkdown(triggerEl) {
    const url = getMarkdownAlternateUrl(triggerEl);
    if (!url) return false;

    const labelEl = triggerEl || document.querySelector("[data-copy-md]");
    const original = labelEl ? labelEl.dataset.copyOrig || labelEl.textContent : "";
    if (labelEl) labelEl.dataset.copyOrig = original;

    try {
      const resp = await fetch(url, {
        headers: { Accept: "text/markdown, text/plain;q=0.9, */*;q=0.1" },
      });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const md = await resp.text();
      await copyTextToClipboard(md);
      emitContentEvent({ type: "md-copy" });
      if (labelEl) {
        labelEl.textContent = "copied .md";
        window.clearTimeout(Number(labelEl.dataset.copyTimer || 0));
        labelEl.dataset.copyTimer = String(
          window.setTimeout(() => {
            labelEl.textContent = original;
          }, COPY_FEEDBACK_MS)
        );
      }
      return true;
    } catch (_) {
      if (labelEl) {
        labelEl.textContent = "copy failed";
        window.clearTimeout(Number(labelEl.dataset.copyTimer || 0));
        labelEl.dataset.copyTimer = String(
          window.setTimeout(() => {
            labelEl.textContent = original;
          }, COPY_FEEDBACK_MS)
        );
      }
      return false;
    }
  }

  function initCopyMarkdown() {
    document.querySelectorAll("[data-copy-md]").forEach((trigger) => {
      trigger.addEventListener("click", (ev) => {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        ev.preventDefault();
        copyPageMarkdown(trigger);
      });
    });
  }

  /* ---------------- Public Bridge for palette.js ---------------- */

  window.__a5ToggleTheme = toggleTheme;
  window.__a5CopyMarkdown = copyPageMarkdown;
  window.__a5HideCitePopover = hideCitePopover;

  /* ---------------- Boot ---------------- */

  onReady(() => {
    initThemeToggle();
    initMobileNav();
    initDrawers();
    initPublicationsFilter();
    initProjectFilter();
    initNotesFilter();
    initCitePopovers();
    initSidenotes();
    initCopyMarkdown();
  });
})();
