# Content Boundaries, Authoring Standards & 2025–2026 SEO / AI-Bot Rules

Owner of factual claim boundaries, `/notes/` and `/library/` editorial formats, technical SEO, and AI-bot/GEO readability standards for `https://adamtrnguyen.github.io`.

## 1. Profile & Claim Boundaries (Non-Negotiable)

- **No standalone `Research Engineer` title inflation:** Describe Adam accurately as M.S. Computer Science student at the University of Maryland (expected May 2028) and `Incoming AI Agentic/ML System Co-op at AMD (Hyperloom, Jan–Aug 2027)` (San Jose, CA), B.S. CS Virginia Tech (Summa Cum Laude, GPA 3.90 / 4.00). `Team Research Engineer` is verified strictly for Virginia Tech's HokieTokie team in the Amazon Nova AI Challenge (Nov 2024 – Jun 2025).
- **AMD Hyperloom wording:** Always phrase strictly as incoming (`Jan–Aug 2027`, San Jose, CA, focused on research engineering multi-agent systems for `https://github.com/AMD-AGI/Hyperloom`). Zero pre-start accomplishment claims.
- **Forbidden leaks & omissions:**
  - Zero Albert Einstein or `al-folio` template leftovers (`Einstein`, `Podolsky`, `Rosen`, `Planck`, `al-folio` Medium feed, `requirements.txt`).
  - Zero mention of `Furong Huang`.
  - Zero personal phone number or street address (including in the redacted `assets/pdf/Adam_Nguyen_Resume.pdf`, which must stay `chmod 644`).
  - Zero private GitHub repo URLs for `Slurp` or `omni-rag` (describe them factually without linking private repos).
- **Verified public URLs & allowed technical terms:**
  - `FSDP` is explicitly verified and allowed (4x H100 SFT, 8x H100 DPO on AWS EC2 p5).
  - Canonical paper URLs: `https://aclanthology.org/2026.emnlp-main.815/` (`Curation-Bench`, EMNLP 2026), `https://aclanthology.org/2025.emnlp-main.1789/` (`Retracing the Past`, EMNLP 2025), `https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation` (Trusted AI 2025).
  - Public links: `https://github.com/adamtrnguyen/pageground`, `https://reds-lab.github.io/`, `https://ruoxijia.net/`, `https://scholar.google.com/citations?user=YHndY6MAAAAJ`, `https://www.cs.umd.edu/people/adamnguy` (UMD CS Drupal directory; edit via `https://www.cs.umd.edu/cas` → `https://www.cs.umd.edu/user/13596/edit`).
- **Tracked sibling profile targets to keep in sync on major bio/role/photo refreshes:** `adamtrnguyen.github.io`, UMD CS Directory (`https://www.cs.umd.edu/people/adamnguy`), LinkedIn, X (`@adamtrnguyen`), GitHub (`adamtrnguyen`), Hugging Face (`adamtrnguyen`), and Google Scholar (`YHndY6MAAAAJ`).

## 2. Lab Notebook (`/notes/`) Authoring Checklist

Every entry lives in `_notes/<slug>.md` (compiled to `/notes/<slug>/`, raw mirror at `/notes/<slug>.md`, included in `/feed.xml`, `/llms.txt`, `/llms-full.txt`, and `#site-search-index`):

- **Required YAML frontmatter:** `title`, `date` (`YYYY-MM-DD`), `kind` (`deep-dive` or `til`), `repro_stamp` (1-line monospace string with semicolons — **no middle dots `·`**), `summary` (1–2 sentences), and `status`.
- **Structure:**
  1. Sharp causal thesis in the first ~120 words.
  2. Explicit `## What failed first` section documenting real dead ends or negative results.
  3. Optional Tufte `.data-table` (horizontal rules only, right-aligned `.num` `tabular-nums`) or minimal static inline `<svg class="inline-figure">` using `currentColor` and `var(--font-mono)` (zero JS charting libraries).
- **Sidenotes (`C7` + Kramdown/HTML5 + Extractor safety):**
  - Always use `{% include sidenote.html num=N text="..." %}` (emits single-line inline `<span class="sidenote-wrap">...<span class="sidenote" id="sn-N" role="note" data-sidenote-num="N">...</span></span>`; **NEVER `<aside>` inside `<p>`**, which auto-closes `<p>` in HTML5 parsers).
  - Place sidenotes strictly at sentence boundaries (never mid-clause) and keep all essential factual claims in main prose so Readability/Jina/Firecrawl/trafilatura never lose critical facts or splice clauses.
- **Inline citations (`C7`):** Use `{% include cite.html id="<pub_id>" %}` (resolves from `_data/publications.yml`) or `{% include cite.html href="..." label="..." title="..." loc="..." excerpt="..." kind="..." %}`.

## 3. Library (`/library/`) Authoring Checklist

Single source of truth is `_data/library.yml`:

- **Three functional RE shelves (never generic `Reading/Finished/Queued` tabs):**
  1. `Desk References` (`#shelf-desk`)
  2. `Papers That Changed How I Debug` (`#shelf-debug`) — every item pairs a 1-sentence *engineering consequence* with an internal link to `/projects/#...` or `/notes/.../`
  3. `Antilibrary and Active Queue` (`#shelf-antilibrary`, Umberto Eco honesty cue)
- **Provenance & emphasis:** Mark formative desk staples with `formative: true` and `reread: true` (`↻`, Collison two-ink emphasis). Append exact monospace `page_ref` coordinates (`(ch. 9, pp. 342-348)`, `(§4.2, p. 6)`) echoing `PageGround`'s `(document_id, pdf_page)` habit.

## 4. Technical SEO & AI-Bot / GEO Standards (2025–2026 Verified)

### Must-Have for GitHub Pages

1. **Preserve Verification & Indexed Routes:**
   - Keep `googleb87804ec9eda6378.html` untouched at repository root (Google Search Console).
   - Keep `/publications/` live (`publications.html`, off top nav) and `/news/` redirecting to `/#news-heading` (`news.html`, `sitemap: false`) so previously indexed Google URLs never 404.
2. **JSON-LD `@graph` (`_includes/head.html`):**
   - **Homepage `/` ONLY:** Emit `@graph` linking `WebSite` (`@id: https://adamtrnguyen.github.io/#website`, `name: "Adam Nguyen"` — critical on `*.github.io` so Google Site Names renders `"Adam Nguyen"` instead of `"GitHub"`), `ProfilePage` (`@id: ...#profilepage`, `dateModified`, required `mainEntity: {"@id": "...#person"}`), and `Person` (`@id: ...#person`, `name`, `url`, absolute `image`, `description`, `sameAs` from `_data/socials.yml`, `affiliation`, `alumniOf`, `knowsAbout` matching visible page text strictly per Google's visible-content policy).
   - **Standalone notes `/notes/<slug>/`:** Emit `TechArticle` (`headline`, `description`, `image`, `datePublished`, `dateModified`, `url`, `mainEntityOfPage`, `author` linked to `@id: ...#person` + `url` + `sameAs`).
   - **Google Scholar hygiene:** Link directly to canonical ACL Anthology / Amazon Science / arXiv URLs. **Never place `citation_*` meta tags on `/` or `/publications/`** (Google Scholar strictly requires one paper per unique URL; multi-paper pages break parser rules).
3. **Canonical, Sitemap & RFC 9309 `robots.txt`:**
   - Emit absolute trailing-slash `<link rel="canonical" href="https://adamtrnguyen.github.io/.../">` on every page (strip `index.html`). Align internal links, `og:url`, and `sitemap.xml` on trailing slashes.
   - Keep `robots.txt` minimal RFC 9309 (`User-agent: *`, `Allow: /`, `Sitemap: https://adamtrnguyen.github.io/sitemap.xml`, comment pointing to `/llms.txt`). Allowing all search/retrieval bots (`OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Googlebot`, `bingbot`, `Applebot`) AND training crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`, `CCBot`) maximizes accurate researcher recall without RFC 9309 specific-block inheritance hazards.
   - List **only `200 OK` canonical HTML URLs** in `sitemap.xml` (`sitemap: false` on `404.html`, `news.html`, `llms.txt`, `llms-full.txt`, `feed.xml`, `robots.txt`, and all generated `.md` mirrors). Use truthful `date` / `last_modified_at` frontmatter — never fake build-time timestamps (and watch `actions/checkout@v4` `fetch-depth: 1` if ever deriving git mtimes).
4. **HTML Readability & Extractor Cleanliness (`Readability.js`, `defuddle`, `trafilatura`, Jina, Firecrawl):**
   - Put `<h1>`, bio, and core page content strictly inside `<main>` (restrict `<header>` to site nav).
   - **`<time>` trap (`trafilatura` deletes `<time>` body text):** Use `<time datetime="YYYY-MM-DD">` ONLY for post/note header publication timestamps (`_layouts/note.html`). Render inline dates in News, Notes index, CV, and Publications as `<span>` or plain text!
   - Keep essential publication metadata visible outside collapsed drawers; wrap BibTeX in `<pre class="bibtex-code"><code>...</code></pre>` so extractors emit clean fenced code blocks.
   - Keep decorative `<canvas aria-hidden="true">` empty; mount `⌘K` palette and `?` keysheet lazily in JS (0 static DOM bytes).
   - **Anti-hallucination GEO writing:** Lead `/` with a self-contained BLUF paragraph (full name, degree/school, incoming role + exact dates, research areas, flagship venues), write explicit absolute dates/venues adjacent to claims, and keep stable semantic anchors (`#publications-heading`, `#kang2026curation`, `#pageground`, etc.).
5. **Auto-Generated Machine-Readable Outputs (Zero Manual Drift):**
   - `/llms.txt` (`llmstxt.org` exact grammar: `# H1` → `> blockquote` → compact facts → `##` link groups → `## Optional`).
   - `/llms-full.txt` (single-file Liquid context built from `_data/*` + `site.notes`).
   - `_plugins/markdown_mirrors.rb` (raw `/index.md`, `/projects.md`, `/library.md`, `/notes.md`, `/cv.md`, `/colophon.md`, `/notes/<slug>.md`, `sitemap: false`, `<link rel="alternate" type="text/markdown">`).
   - `/feed.xml` (valid Atom 1.0 over `site.notes` + `<link rel="alternate" type="application/atom+xml">`).
6. **Social Cards & Core Web Vitals:**
   - Use static `1200×630` Flexoki social OG card (`https://adamtrnguyen.github.io/assets/img/og-card.png`, `< 250 KB`, safe zone `1080×600`) for `og:image` / `twitter:image` (`og:image:width`, `og:image:height`, `og:image:alt`, `twitter:card: summary_large_image`), while keeping `Person.image` in JSON-LD pointed to `https://adamtrnguyen.github.io/assets/img/prof_pic.jpg`.
   - Keep both Google Fonts `preconnect` links (`fonts.googleapis.com` + `fonts.gstatic.com crossorigin`), `&display=swap`, explicit `width`/`height` on `prof_pic.jpg`, deferred scripts (`site.js`, `palette.js`, `type="module"` `m2/index.js`), `DPR <= 2`, and offscreen grid caching for `INP <= 200ms`.

### Overkill / Explicitly Skip on GitHub Pages

- **IndexNow:** Google does not support it; `sitemap.xml` + Bing Webmaster Tools (GSC import) suffices for a small researcher site.
- **Deprecated Schema types:** Skip `SearchAction` (retired Nov 2024), `FAQPage` (removed May 2026), `Course`/`ClaimReview`/`Book`/`SpecialAnnouncement`, and `ScholarlyArticle` claiming this site is the canonical publisher of ACL/arXiv papers.
- **Non-standard `robots.txt` directives:** Skip `Content-Signal:` (triggers GSC warnings), `Crawl-delay` (ignored by Googlebot), and 20+ redundant `User-agent:` allow blocks.
- **Sitemap fluff:** Skip `<changefreq>`, `<priority>`, and Google's dead ping endpoint.
- **Redundant formats & heavy infra:** Skip JSON Feed (`/feed.json`), Cloudflare `Accept: text/markdown` proxy negotiation (unsupported on plain `*.github.io`), CI-generated per-page OG images (keeps CI ~25s Ruby-only), SVG/AVIF `og:image`, and `OffscreenCanvas` Web Workers.

### Primary Source References

- Google Search Central (`ProfilePage`, `Article`, `Site Names`, `Canonicalization`, `Sitemaps`, `robots.txt`, `AI Features`): `https://developers.google.com/search/docs/appearance/structured-data/profile-page`, `https://developers.google.com/search/docs/appearance/structured-data/article`, `https://developers.google.com/search/docs/appearance/site-names`, `https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap`, `https://developers.google.com/search/docs/appearance/ai-features`
- Google Scholar Inclusion Guidelines: `https://scholar.google.com/intl/en/scholar/inclusion.html`
- RFC 9309 (`robots.txt`): `https://www.rfc-editor.org/rfc/rfc9309`
- AI Crawlers: `https://platform.openai.com/docs/bots`, `https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler`, `https://docs.perplexity.ai/resources/perplexity-crawlers`, `https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers`
- `llms.txt` & Princeton GEO: `https://llmstxt.org/`, `https://arxiv.org/abs/2311.09735`
- Core Web Vitals & Open Graph: `https://web.dev/articles/vitals`, `https://ogp.me/`, `https://www.linkedin.com/post-inspector/`
