# adamtrnguyen.github.io: repository map

Personal research, systems, and lab-notebook site for Adam Nguyen (`https://adamtrnguyen.github.io`).
Built on lean Jekyll 4.4, Steph Ango's Flexoki ink-and-paper palette, modular vanilla ES modules (`assets/js/m2/`), and automated machine-readable mirrors (`/llms.txt`, `/llms-full.txt`, `.md` alternates, `/feed.xml`).

This file is a map. It holds architecture pointers and commands — every rule lives in its owner file below.

## Operate

```bash
just setup                                               # mise install (Ruby 3.3) && bundle install
just build                                               # bundle exec jekyll build into _site/
just serve                                               # local preview at http://127.0.0.1:4000 (--livereload)
just check                                               # scripts/verify_site.py (YAML, leaks, SEO, JSON-LD, .md, sloplint)
just check-links                                         # scripts/check_links.py (external paper & citation URLs)
just check-ui                                            # scripts/check_ui.mjs (Playwright CDP smoke + M2 + @media print)
just qa                                                  # full gate: just build && just check && just check-ui
```

## Architecture

| Layer | Paths | Role |
|---|---|---|
| **Core config & CI** | `_config.yml`, `Gemfile`, `Gemfile.lock`, `.mise.toml`, `justfile`, `.github/workflows/deploy.yml`, `robots.txt`, `googleb87804ec9eda6378.html` | Lean Jekyll 4.4 config, Ruby 3.3 parity, CI verify + deploy (`clean: true` to `gh-pages`), crawl & GSC verification |
| **Verification scripts** | `scripts/verify_site.py`, `scripts/check_links.py`, `scripts/check_ui.mjs` | Build/source SEO, leak & JSON-LD gate (`V1`), external link checker (`V2`), Playwright CDP UI smoke (`V3`) |
| **Structured data** | `_data/socials.yml`, `_data/publications.yml`, `_data/news.yml`, `_data/projects.yml`, `_data/library.yml`, `_data/cv.yml` | Single source of truth for rooms, popovers, JSON-LD, search index, `llms*.txt`, and `.md` mirrors |
| **Lab notebook** | `_notes/*.md` | Jekyll collection (`permalink: /notes/:name/`) for Deep Dives and Lab TILs |
| **Room pages** | `index.html`, `projects.html`, `library.html`, `notes.html`, `cv.html`, `colophon.html`, `publications.html`, `news.html`, `404.html` | Semantic HTML templates driven by `_data/*` and `site.notes` |
| **Layouts & partials** | `_layouts/default.html`, `_layouts/note.html`, `_includes/{head,header,footer,publication,sidenote,cite}.html` | Shell, SEO/JSON-LD `@graph`, build-time `#site-search-index`, Kramdown-safe sidenotes/cites |
| **Machine-readable outputs** | `llms.txt`, `llms-full.txt`, `feed.xml`, `_plugins/markdown_mirrors.rb` | Auto-generated `llmstxt.org` index, full context, Atom 1.0 feed, and raw `/<page>.md` mirrors |
| **Styles (Flexoki)** | `_sass/{tokens,base,rooms,craft}.scss`, `assets/css/main.scss` | Compiled single CSS bundle using Flexoki tokens only (`0` literal colors outside `tokens.scss`) |
| **Client craft & M2 canvas** | `assets/js/site.js`, `assets/js/palette.js`, `assets/js/m2/{config,world,agents,renderer,index}.js` | Desk-lamp wash (`C6`), cite popovers/sidenotes (`C7`), `0ms` `⌘K`/`?`/`g`-chords (`C8`), M2 5-agent lattice |
| **Static assets** | `assets/img/prof_pic.jpg`, `assets/img/og-card.png`, `assets/pdf/Adam_Nguyen_Resume.pdf` | Headshot, `1200×630` Flexoki OG social card, and redacted resume PDF (`chmod 644`) |

## Authority

| Question | Owner |
|---|---|
| What are the Flexoki palette tokens, typography scale, restraint invariants, and Hallmark floor? | [`.impeccable.md`](.impeccable.md) |
| What are the CSS token rules, Rauno interaction-frequency timing, pointer-fine popovers, print rules, and `sloplint` gate? | [`.claude/rules/design-and-anti-slop.md`](.claude/rules/design-and-anti-slop.md) |
| How does the modular `assets/js/m2/` canvas work (continuous muted center, 5 agents, `P1–P7`, `L1–L2`, zero-teleport invariant, moving-parent swarms, `.` Inspector)? | [`.claude/rules/m2-blueprint-architecture.md`](.claude/rules/m2-blueprint-architecture.md) |
| What are Adam's profile/claim boundaries, `/notes/` & `/library/` authoring rules, and 2025–2026 SEO + AI-bot/GEO standards? | [`.claude/rules/content-and-seo.md`](.claude/rules/content-and-seo.md) |
| How do I add a note, add a library item, update the CV/resume PDF, run `sloplint` + Playwright verification, or debug deploys? | [`.agents/skills/site-maintenance/SKILL.md`](.agents/skills/site-maintenance/SKILL.md) (mirrored at [`.claude/skills/site-maintenance/SKILL.md`](.claude/skills/site-maintenance/SKILL.md)) |

## Precedence

Current user request, then the owner file in the table above, then skills, then git history. Codex, opencode, and Antigravity start from [`AGENTS.md`](AGENTS.md).
