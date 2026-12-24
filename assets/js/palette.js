/* Zero-Animation Command Palette, Quiet Keysheet, Room g-Chords & M2 Bridge (C8) */

(function () {
  "use strict";

  const G_CHORD_MS = 700;
  const root = document.documentElement;

  let cachedSearchEntries = null;
  let cmdkBackdrop = null;
  let cmdkInput = null;
  let cmdkList = null;
  let cmdkVisibleItems = [];
  let cmdkActiveIndex = 0;
  let cmdkReturnFocus = null;

  let keysheetBackdrop = null;
  let keysheetCloseBtn = null;
  let keysheetReturnFocus = null;

  /* ---------------- Shared Helpers ---------------- */

  function onReady(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn, { once: true });
    } else {
      fn();
    }
  }

  function getSiteRoot() {
    const declared = root.dataset ? root.dataset.siteRoot : root.getAttribute("data-site-root");
    if (!declared) return "/";
    return declared.endsWith("/") ? declared : declared + "/";
  }

  function resolveSitePath(relPath) {
    const base = getSiteRoot();
    if (!relPath) return base;
    if (/^(?:https?:)?\/\//i.test(relPath) || relPath.startsWith("/")) return relPath;
    return base + relPath.replace(/^\/+/, "");
  }

  function isEditableTarget(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return Boolean(el.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'));
  }

  /* ---------------- M2 & Site Control Bridges ---------------- */

  function triggerThemeToggle() {
    const origin = { x: window.innerWidth - 36, y: 36 };
    if (typeof window.__a5ToggleTheme === "function") {
      window.__a5ToggleTheme(origin);
      return;
    }
    const btn = document.querySelector("[data-theme-toggle]");
    if (btn) btn.click();
  }

  function triggerCopyMarkdown() {
    if (typeof window.__a5CopyMarkdown === "function") {
      window.__a5CopyMarkdown(null);
      return;
    }
    const trigger = document.querySelector("[data-copy-md]");
    if (trigger) trigger.click();
  }

  function hideOpenCitation() {
    if (typeof window.__a5HideCitePopover === "function") {
      window.__a5HideCitePopover();
    }
  }

  function toggleM2Pause() {
    if (window.__m2Control && typeof window.__m2Control.togglePause === "function") {
      return window.__m2Control.togglePause();
    }
    window.dispatchEvent(new CustomEvent("m2:toggle-pause"));
    return null;
  }

  function spawnM2Swarm() {
    if (window.__m2Control && typeof window.__m2Control.spawnSwarm === "function") {
      return window.__m2Control.spawnSwarm();
    }
    window.dispatchEvent(new CustomEvent("m2:spawn-swarm"));
    return null;
  }

  function toggleM2Inspector() {
    if (window.__m2Control && typeof window.__m2Control.toggleInspector === "function") {
      return window.__m2Control.toggleInspector();
    }
    window.dispatchEvent(new CustomEvent("m2:toggle-inspector"));
    return null;
  }

  /* ---------------- Build-Time Search Index Loader ---------------- */

  function fallbackRoomEntries() {
    return [
      { group: "Rooms", title: "Home", sub: "Bio, publications, and news", url: resolveSitePath(""), hint: "g h", keywords: "home index bio about" },
      { group: "Rooms", title: "Projects", sub: "Systems, serving, and evaluation work", url: resolveSitePath("projects/"), hint: "g p", keywords: "projects pageground hyperloom systems serving" },
      { group: "Rooms", title: "Library", sub: "Desk references, papers, and antilibrary", url: resolveSitePath("library/"), hint: "g l", keywords: "library books reading shelf antilibrary" },
      { group: "Rooms", title: "Notes", sub: "Deep dives and lab TILs", url: resolveSitePath("notes/"), hint: "g n", keywords: "notes writing essays til lab notebook" },
      { group: "Rooms", title: "CV", sub: "Curriculum vitae", url: resolveSitePath("cv/"), hint: "g c", keywords: "cv resume curriculum vitae experience" },
      { group: "Rooms", title: "Colophon", sub: "Now, typography, and shortcuts", url: resolveSitePath("colophon/"), hint: "", keywords: "colophon now flexoki llms feed shortcuts" },
    ];
  }

  function loadSearchEntries() {
    if (cachedSearchEntries) return cachedSearchEntries;
    const indexEl = document.getElementById("site-search-index");
    if (indexEl && indexEl.textContent) {
      try {
        const parsed = JSON.parse(indexEl.textContent);
        if (Array.isArray(parsed) && parsed.length) {
          cachedSearchEntries = parsed
            .filter((entry) => entry && typeof entry.title === "string" && typeof entry.url === "string")
            .map((entry) => ({
              group: String(entry.group || "Pages"),
              title: entry.title,
              sub: String(entry.sub || ""),
              url: entry.url,
              hint: String(entry.hint || ""),
              keywords: String(entry.keywords || ""),
            }));
          if (cachedSearchEntries.length) return cachedSearchEntries;
        }
      } catch (_) {
        /* fall back to built-in rooms */
      }
    }
    cachedSearchEntries = fallbackRoomEntries();
    return cachedSearchEntries;
  }

  function buildCmdkItems() {
    const pageItems = loadSearchEntries().map((entry) => ({
      group: entry.group,
      title: entry.title,
      sub: entry.sub,
      hint: entry.hint,
      keywords: entry.keywords,
      run: () => window.location.assign(entry.url),
    }));

    const actionItems = [
      {
        group: "Actions",
        title: "Toggle desk lamp",
        sub: "Switch light and dark paper",
        hint: "t",
        keywords: "theme dark light lamp mode toggle",
        run: triggerThemeToggle,
      },
      {
        group: "Actions",
        title: "Pause / resume background agents",
        sub: "Freeze or resume ambient canvas",
        hint: "p",
        keywords: "pause resume background agents canvas backdrop m2",
        run: toggleM2Pause,
      },
      {
        group: "Actions",
        title: "Spawn moving mini-swarm",
        sub: "Fan out autonomous margin subagents",
        hint: "s",
        keywords: "spawn swarm mini agents subagents fanout m2",
        run: spawnM2Swarm,
      },
      {
        group: "Actions",
        title: "Toggle Swarm Inspector",
        sub: "Show or hide agent telemetry",
        hint: ".",
        keywords: "swarm inspector telemetry voronoi m2 debug",
        run: toggleM2Inspector,
      },
      {
        group: "Actions",
        title: "Copy page as Markdown",
        sub: "Copy this page's .md mirror",
        hint: "m",
        keywords: "copy markdown md llms clipboard",
        run: triggerCopyMarkdown,
      },
      {
        group: "Actions",
        title: "Keyboard shortcuts",
        sub: "Open shortcut reference",
        hint: "?",
        keywords: "keyboard shortcuts help keysheet",
        keepOverlaySwap: true,
        run: openKeysheet,
      },
    ];

    return pageItems.concat(actionItems);
  }

  /* ---------------- Command Palette DOM & Rendering ---------------- */

  function isCmdkOpen() {
    return Boolean(cmdkBackdrop && cmdkBackdrop.classList.contains("is-open"));
  }

  function isKeysheetOpen() {
    return Boolean(keysheetBackdrop && keysheetBackdrop.classList.contains("is-open"));
  }

  function renderCmdkList(query) {
    if (!cmdkList) return;
    const all = buildCmdkItems();
    const q = (query || "").trim().toLowerCase();
    const filtered = q
      ? all.filter((item) => {
          const hay = (item.title + " " + item.sub + " " + item.group + " " + item.keywords).toLowerCase();
          return hay.includes(q);
        })
      : all;

    cmdkVisibleItems = filtered;
    cmdkActiveIndex = 0;
    cmdkList.textContent = "";

    if (!filtered.length) {
      const empty = document.createElement("li");
      empty.className = "cmdk-empty";
      empty.textContent = "No matching pages or commands.";
      cmdkList.appendChild(empty);
      if (cmdkInput) cmdkInput.removeAttribute("aria-activedescendant");
      return;
    }

    let currentGroup = "";
    filtered.forEach((item, idx) => {
      if (item.group !== currentGroup) {
        currentGroup = item.group;
        const gh = document.createElement("li");
        gh.className = "cmdk-group-head";
        gh.setAttribute("role", "presentation");
        gh.textContent = currentGroup;
        cmdkList.appendChild(gh);
      }

      const li = document.createElement("li");
      li.setAttribute("role", "presentation");

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cmdk-item" + (idx === 0 ? " is-active" : "");
      btn.id = "cmdk-opt-" + idx;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(idx === 0));
      btn.dataset.cmdkIdx = String(idx);

      const main = document.createElement("span");
      main.className = "cmdk-item-main";

      const title = document.createElement("span");
      title.className = "cmdk-item-title";
      title.textContent = item.title;
      main.appendChild(title);

      if (item.sub) {
        const sub = document.createElement("span");
        sub.className = "cmdk-item-sub";
        sub.textContent = item.sub;
        main.appendChild(sub);
      }

      btn.appendChild(main);

      if (item.hint) {
        const kbd = document.createElement("kbd");
        kbd.className = "cmdk-kbd";
        kbd.textContent = item.hint;
        btn.appendChild(kbd);
      }

      btn.addEventListener("mouseenter", () => setCmdkActive(idx, false));
      btn.addEventListener("click", () => executeCmdkItem(idx));

      li.appendChild(btn);
      cmdkList.appendChild(li);
    });

    if (cmdkInput) cmdkInput.setAttribute("aria-activedescendant", "cmdk-opt-0");
  }

  function setCmdkActive(nextIdx, scrollIntoView) {
    if (!cmdkVisibleItems.length || !cmdkList) return;
    const len = cmdkVisibleItems.length;
    cmdkActiveIndex = ((nextIdx % len) + len) % len;

    const buttons = cmdkList.querySelectorAll(".cmdk-item");
    buttons.forEach((btn) => {
      const active = Number(btn.dataset.cmdkIdx) === cmdkActiveIndex;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
      if (active) {
        if (cmdkInput) cmdkInput.setAttribute("aria-activedescendant", btn.id);
        if (scrollIntoView) btn.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function executeCmdkItem(idx) {
    const item = cmdkVisibleItems[idx];
    if (!item) return;
    const swap = Boolean(item.keepOverlaySwap);
    closeCmdk(!swap);
    item.run();
  }

  function ensureCmdk() {
    if (cmdkBackdrop) return cmdkBackdrop;

    const backdrop = document.createElement("div");
    backdrop.className = "cmdk-backdrop";
    backdrop.setAttribute("aria-hidden", "true");

    const dialog = document.createElement("div");
    dialog.className = "cmdk-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "Jump to page or command");

    const inputWrap = document.createElement("div");
    inputWrap.className = "cmdk-input-wrap";

    const input = document.createElement("input");
    input.type = "search";
    input.className = "cmdk-input";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "cmdk-listbox");
    input.setAttribute("aria-label", "Search rooms, notes, papers, library, or actions");
    input.placeholder = "Jump to room, note, paper, or action\u2026";
    input.autocomplete = "off";
    input.spellcheck = false;

    inputWrap.appendChild(input);

    const list = document.createElement("ul");
    list.className = "cmdk-list";
    list.id = "cmdk-listbox";
    list.setAttribute("role", "listbox");

    const foot = document.createElement("div");
    foot.className = "cmdk-foot";
    const hintNav = document.createElement("span");
    hintNav.textContent = "Arrows to move, Enter to open, Esc to close";
    const hintKey = document.createElement("span");
    hintKey.textContent = "Press ? for all shortcuts";
    foot.appendChild(hintNav);
    foot.appendChild(hintKey);

    dialog.appendChild(inputWrap);
    dialog.appendChild(list);
    dialog.appendChild(foot);
    backdrop.appendChild(dialog);

    backdrop.addEventListener("mousedown", (ev) => {
      if (ev.target === backdrop) closeCmdk(true);
    });

    input.addEventListener("input", () => {
      renderCmdkList(input.value);
    });

    input.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown" || (ev.ctrlKey && ev.key === "n")) {
        ev.preventDefault();
        setCmdkActive(cmdkActiveIndex + 1, true);
      } else if (ev.key === "ArrowUp" || (ev.ctrlKey && ev.key === "p")) {
        ev.preventDefault();
        setCmdkActive(cmdkActiveIndex - 1, true);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        executeCmdkItem(cmdkActiveIndex);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        closeCmdk(true);
      }
    });

    document.body.appendChild(backdrop);
    cmdkBackdrop = backdrop;
    cmdkInput = input;
    cmdkList = list;
    return backdrop;
  }

  function openCmdk() {
    if (isKeysheetOpen()) closeKeysheet(false);
    hideOpenCitation();
    cmdkReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = ensureCmdk();
    cmdkInput.value = "";
    renderCmdkList("");
    backdrop.setAttribute("aria-hidden", "false");
    backdrop.classList.add("is-open");
    cmdkInput.focus();
  }

  function closeCmdk(restoreFocus) {
    if (!cmdkBackdrop || !isCmdkOpen()) return;
    if (document.activeElement instanceof HTMLElement && cmdkBackdrop.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    cmdkBackdrop.classList.remove("is-open");
    cmdkBackdrop.setAttribute("aria-hidden", "true");
    if (
      restoreFocus &&
      cmdkReturnFocus &&
      cmdkReturnFocus !== document.body &&
      cmdkReturnFocus !== document.documentElement &&
      cmdkReturnFocus.isConnected &&
      typeof cmdkReturnFocus.focus === "function"
    ) {
      cmdkReturnFocus.focus();
    }
    cmdkReturnFocus = null;
  }

  /* ---------------- Quiet Keyboard Shortcuts Sheet ---------------- */

  function ensureKeysheet() {
    if (keysheetBackdrop) return keysheetBackdrop;

    const backdrop = document.createElement("div");
    backdrop.className = "keysheet-backdrop";
    backdrop.setAttribute("aria-hidden", "true");

    const dialog = document.createElement("div");
    dialog.className = "keysheet-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "keysheet-title");

    const head = document.createElement("div");
    head.className = "keysheet-head";

    const title = document.createElement("h2");
    title.className = "keysheet-title";
    title.id = "keysheet-title";
    title.textContent = "Keyboard shortcuts";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "keysheet-close";
    closeBtn.textContent = "Close (Esc)";
    closeBtn.addEventListener("click", () => closeKeysheet(true));

    head.appendChild(title);
    head.appendChild(closeBtn);

    const list = document.createElement("dl");
    list.className = "keysheet-list";

    const rows = [
      ["\u2318K / /", "Open jump palette"],
      ["g h", "Go to Home"],
      ["g p", "Go to Projects"],
      ["g l", "Go to Library"],
      ["g n", "Go to Notes"],
      ["g c", "Go to CV"],
      ["t", "Toggle desk-lamp theme"],
      ["p", "Pause or resume background agents"],
      [".", "Toggle Swarm Inspector"],
      ["m", "Copy page as Markdown"],
      ["?", "Toggle this shortcuts sheet"],
      ["Esc", "Close open overlay"],
    ];

    rows.forEach((pair) => {
      const row = document.createElement("div");
      row.className = "keysheet-row";
      const dt = document.createElement("dt");
      const kbd = document.createElement("kbd");
      kbd.className = "keysheet-kbd";
      kbd.textContent = pair[0];
      dt.appendChild(kbd);
      const dd = document.createElement("dd");
      dd.textContent = pair[1];
      row.appendChild(dt);
      row.appendChild(dd);
      list.appendChild(row);
    });

    dialog.appendChild(head);
    dialog.appendChild(list);
    backdrop.appendChild(dialog);

    backdrop.addEventListener("mousedown", (ev) => {
      if (ev.target === backdrop) closeKeysheet(true);
    });

    document.body.appendChild(backdrop);
    keysheetBackdrop = backdrop;
    keysheetCloseBtn = closeBtn;
    return backdrop;
  }

  function openKeysheet() {
    if (isCmdkOpen()) closeCmdk(false);
    hideOpenCitation();
    keysheetReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = ensureKeysheet();
    backdrop.setAttribute("aria-hidden", "false");
    backdrop.classList.add("is-open");
    if (keysheetCloseBtn) keysheetCloseBtn.focus();
  }

  function closeKeysheet(restoreFocus) {
    if (!keysheetBackdrop || !isKeysheetOpen()) return;
    if (document.activeElement instanceof HTMLElement && keysheetBackdrop.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    keysheetBackdrop.classList.remove("is-open");
    keysheetBackdrop.setAttribute("aria-hidden", "true");
    if (
      restoreFocus &&
      keysheetReturnFocus &&
      keysheetReturnFocus !== document.body &&
      keysheetReturnFocus !== document.documentElement &&
      keysheetReturnFocus.isConnected &&
      typeof keysheetReturnFocus.focus === "function"
    ) {
      keysheetReturnFocus.focus();
    }
    keysheetReturnFocus = null;
  }

  /* ---------------- Global Keyboard Dispatcher ---------------- */

  function initKeyboardShortcuts() {
    let gPending = false;
    let gTimer = 0;

    function clearGChord() {
      gPending = false;
      if (gTimer) {
        window.clearTimeout(gTimer);
        gTimer = 0;
      }
    }

    const gRoutes = {
      h: "",
      p: "projects/",
      l: "library/",
      n: "notes/",
      c: "cv/",
    };

    document.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;

      // Cmd+K / Ctrl+K toggles command palette from anywhere
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        clearGChord();
        if (isCmdkOpen()) closeCmdk(true);
        else openCmdk();
        return;
      }

      if (ev.key === "Escape") {
        clearGChord();
        if (isCmdkOpen()) {
          ev.preventDefault();
          closeCmdk(true);
          return;
        }
        if (isKeysheetOpen()) {
          ev.preventDefault();
          closeKeysheet(true);
          return;
        }
        return;
      }

      // Guard all bare single-key shortcuts against open palette, modifiers, or editable elements
      if (isCmdkOpen()) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) {
        clearGChord();
        return;
      }
      if (isEditableTarget(ev.target) || isEditableTarget(document.activeElement)) {
        clearGChord();
        return;
      }

      if (ev.key === "?") {
        ev.preventDefault();
        clearGChord();
        if (isKeysheetOpen()) closeKeysheet(true);
        else openKeysheet();
        return;
      }

      if (isKeysheetOpen()) return;
      if (ev.shiftKey) {
        clearGChord();
        return;
      }

      const key = ev.key.toLowerCase();

      if (gPending) {
        clearGChord();
        if (Object.prototype.hasOwnProperty.call(gRoutes, key)) {
          ev.preventDefault();
          window.location.assign(resolveSitePath(gRoutes[key]));
          return;
        }
      }

      if (key === "/") {
        ev.preventDefault();
        openCmdk();
      } else if (key === "g") {
        gPending = true;
        gTimer = window.setTimeout(clearGChord, G_CHORD_MS);
      } else if (key === "t") {
        ev.preventDefault();
        triggerThemeToggle();
      } else if (key === "p") {
        ev.preventDefault();
        toggleM2Pause();
      } else if (key === "m") {
        ev.preventDefault();
        triggerCopyMarkdown();
      }
    });
  }

  /* ---------------- Boot ---------------- */

  onReady(initKeyboardShortcuts);
})();
