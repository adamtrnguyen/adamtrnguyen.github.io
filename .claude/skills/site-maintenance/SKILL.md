---
name: site-maintenance
description: "Step-by-step maintenance, authoring, verification, and deploy-debugging recipes for adamtrnguyen.github.io (Jekyll 4.4 + Flexoki + M2 blueprint)."
---

# Site Maintenance Skill (`adamtrnguyen.github.io`)

Use this skill whenever adding a note or library item, updating CV/publications/resume PDF, verifying a build with Hallmark `sloplint` and headless Playwright, or troubleshooting GitHub Actions deploys.

Read [`.impeccable.md`](../../../.impeccable.md) and `.claude/rules/content-and-seo.md` before changing copy or design tokens.

---

## 1. Add a New `/notes/<slug>/` Deep Dive or Lab TIL

1. Create `_notes/<kebab-slug>.md` with required YAML frontmatter:
   ```yaml
   ---
   title: "Concise Technical Title"
   date: 2026-12-01
   kind: deep-dive # or: til
   repro_stamp: "Kind: Deep Dive; hardware: H100; stack: vLLM + Inspect AI; commit: abc1234"
   summary: "One-to-two sentence factual summary for /notes/, /feed.xml, and /llms.txt."
   status: published
   ---
   ```
   - Never use middle dots (`·`) inside `repro_stamp` (use semicolons `;`).
2. Follow the Eval-Forensics structure:
   - State the causal claim or sharpest delta within the first ~120 words.
   - Include an explicit `## What failed first` section documenting dead ends or negative results.
   - Use `{% include sidenote.html num=1 text="Margin aside." %}` at **sentence ends only** (never `<aside>` inside `<p>` and never place essential facts solely inside a sidenote).
   - Use `{% include cite.html id="kang2026curation" italic=true %}` (resolves `_data/publications.yml`) or explicit `href`/`label`/`title`/`loc`/`excerpt`/`kind`.
   - For tables, use `<table class="data-table">` with right-aligned `<th scope="col" class="num">` / `<td class="num">`. For diagrams, use static inline `<svg class="inline-figure">` styled only via `currentColor` and `var(--font-mono)`.
3. **Zero extra wiring needed:** Jekyll automatically builds `/notes/<slug>/`, updates `/notes/`, inserts the entry into `/feed.xml`, `/llms.txt`, `/llms-full.txt`, `#site-search-index`, and emits raw `/notes/<slug>.md` via `_plugins/markdown_mirrors.rb`.

---

## 2. Add a `/library/` Item

1. Edit `_data/library.yml` under one of the 3 functional shelves (`shelf-desk`, `shelf-debug`, or `shelf-antilibrary`):
   ```yaml
   - title: "Exact Work Title"
     url: https://canonical.example.com # omit if print book without canonical web edition
     by: "Author(s) (Year)"
     page_ref: "(ch. 4, pp. 91-105)" # or "(§4.2, p. 6)"
     formative: false # set true only for top ~5 desk staples
     reread: false # adds quiet ↻ mark when true
     consequence_html: >-
       One-sentence concrete engineering consequence; applied in
       <a href="/projects/#pageground">PageGround</a>.
     consequence_md: >-
       One-sentence concrete engineering consequence; applied in PageGround (`projects.md`).
   ```
2. For `shelf-debug` (*Papers That Changed How I Debug*), always pair the 1-sentence engineering consequence with a concrete internal link to `/projects/#...` or `/notes/.../`.
3. Verify valid YAML:
   ```bash
   python3 -c 'import yaml; yaml.safe_load(open("_data/library.yml"))'
   ```

---

## 3. Update Publications, News, CV, or Redacted Resume PDF

- **Publications (`_data/publications.yml`):** Add/edit the entry once. It propagates automatically to `/` (Home), `/publications/`, `/cv/`, `{% include cite.html id="..." %}`, `#site-search-index`, `/llms.txt`, `/llms-full.txt`, and `.md` mirrors. Use canonical venue URLs (ACL Anthology / proceedings / arXiv) and never add `citation_*` tags to multi-paper pages.
- **News (`_data/news.yml`):** Add newest item at top with `recent: true` (demote the 6th item to `recent: false` so Home shows 5 recent items directly and older items inside `<details class="news-earlier">`). Supply both `html` and clean `markdown`.
- **CV (`_data/cv.yml`):** Edit structured YAML entries directly; `/cv/`, `/cv.md`, and `/llms-full.txt` read `_data/cv.yml`. Verify no standalone `Research Engineer` title inflation, no pre-start AMD Hyperloom accomplishment claims, no Furong Huang, no personal phone, and no private repo URLs (`slurp`, `omni-rag`).
- **Redacted Resume PDF (`assets/pdf/Adam_Nguyen_Resume.pdf`):**
  1. Confirm phone number and street address are redacted (`pdftotext assets/pdf/Adam_Nguyen_Resume.pdf - | rg -i 'phone|\(\d{3}\)|\d{3}-\d{3}-\d{4}'` returns nothing).
  2. Ensure readable non-executable permissions: `chmod 644 assets/pdf/Adam_Nguyen_Resume.pdf`.
- **Sibling profile sync target (UMD CS Directory):** Whenever updating headshot, bio, website, or Scholar ID, also keep `https://www.cs.umd.edu/people/adamnguy` in sync (sign in via UMD CAS `https://www.cs.umd.edu/cas`, edit at `https://www.cs.umd.edu/user/13596/edit`; linked bidirectionally via `_data/socials.yml` `umd_cs_url` → JSON-LD `sameAs`).

---

## 4. Local Build, Automated QA (`just`), Hallmark `sloplint` & Headless Playwright Verification

Standard task runner commands (defined in `justfile`, pinned to Ruby 3.3 via `.mise.toml`):

```bash
just setup        # mise install && bundle install
just build        # bundle exec jekyll build
just serve        # bundle exec jekyll serve --livereload --host 0.0.0.0 --port 4000
just check        # python3 scripts/verify_site.py (YAML, leaks, SEO/JSON-LD, .md mirrors, sloplint)
just check-links  # python3 scripts/check_links.py (external ACL/arXiv/GitHub/Scholar URLs)
just check-ui     # node scripts/check_ui.mjs --dir _site (Playwright CDP smoke + M2 + print)
just qa           # full local gate: just build && just check && just check-ui
```

What the automated verification suite enforces:

1. **Static syntax, data & leak gate (`just check` / `scripts/verify_site.py`):**
   - Validates `_config.yml`, `_data/*.yml`, and `_notes/*.md` frontmatter + `## What failed first`.
   - Verifies zero leaked phone numbers, private repo URLs, or legacy template strings across source, `_site/`, and `assets/pdf/Adam_Nguyen_Resume.pdf`.
   - Verifies `ruby -c _plugins/markdown_mirrors.rb` and `node --check` on every file under `assets/js/`.
2. **Production build & machine-readable outputs (`just build` + `just check`):**
   - `_site/sitemap.xml` lists canonical HTML URLs only (no `404.html`, `/news/`, or `.md` mirrors).
   - `_site/feed.xml` parses as valid Atom 1.0 XML; `_site/llms.txt` follows `llmstxt.org` grammar; `_site/llms-full.txt` is non-empty.
   - Raw mirrors (`_site/index.md`, `_site/notes/*.md`, etc.) contain raw Markdown with zero HTML wrapper.
   - `_site/googleb87804ec9eda6378.html` is present at root; every page has valid JSON-LD and absolute canonical/`og:image` tags.
3. **Hallmark `sloplint` (must pass `0 FAIL, 0 WARN`):**
   ```bash
   node ~/.claude/skills/hallmark/scripts/sloplint.mjs \
     _site/index.html _site/projects/index.html _site/library/index.html \
     _site/notes/index.html _site/notes/*/index.html _site/cv/index.html \
     _site/colophon/index.html _site/assets/css/main.css --genre editorial
   ```
4. **External links & headless Playwright CDP (`just check-links` & `just check-ui`):**
   - `just check-links` checks external paper and repository URLs (distinguishing bot-walled 403/429 hosts from true 404/5xx failures).
   - `just check-ui` launches ephemeral local HTTP + Playwright CDP across `/`, `/projects/`, `/library/`, `/notes/`, `/notes/eval-forensics/`, `/cv/`, `/colophon/` checking `0` console/page errors, `0px` horizontal overflow (`1440×900`, `390×844`, `320×568`), `⌘K`/`?`/`.` controls, `window.__m2Control` (`togglePause`, `spawnSwarm`, `dispatchPacket` zero-teleport), `.cite-ref` hover popover, and `@media print` canvas hiding.

---

## 5. Troubleshooting GitHub Actions Deploys

- **Workflow file:** `.github/workflows/deploy.yml` runs on `ubuntu-24.04` with `ruby/setup-ruby@v1` (`ruby-version: "3.3"`, `bundler-cache: true`), runs `JEKYLL_ENV=production bundle exec jekyll build`, gates deployment on `python3 scripts/verify_site.py --site-dir _site`, and deploys `_site` to the `gh-pages` branch via `JamesIves/github-pages-deploy-action@v4` with `clean: true` and `single-commit: true`.
- **Stale `gh-pages` files:** `clean: true` wipes removed legacy files automatically on deploy. If an old file persists, verify Repo Settings → Pages → Source is still set to **Deploy from a branch (`gh-pages` / `/ (root)`)**.
- **Bundler / gem lock drift:** `Gemfile.lock` is tracked (not gitignored) for deterministic CI and fast `bundler-cache` hits. Refresh via `bundle lock --add-platform x86_64-linux` when changing Ruby/gem constraints.
- **Post-deploy live checks:**
  - Validate structured data on `/` and `/notes/eval-forensics/` using Google Rich Results Test (`https://search.google.com/test/rich-results`) and Schema Markup Validator (`https://validator.schema.org/`).
  - Verify social card unfurl with LinkedIn Post Inspector (`https://www.linkedin.com/post-inspector/`).
  - Confirm `curl -I https://adamtrnguyen.github.io/index.md` returns `200` with `text/markdown; charset=utf-8` and `curl -I https://adamtrnguyen.github.io/googleb87804ec9eda6378.html` returns `200`.
