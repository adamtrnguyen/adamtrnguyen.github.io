# adamtrnguyen.github.io — Local & CI task runner
# Requires: just, mise (Ruby 3.3 via .mise.toml), bundle, python3, node

set shell := ["bash", "-euo", "pipefail", "-c"]

# List available recipes
default:
    @just --list

# Install pinned Ruby 3.3 (via mise) and Bundler gems
setup:
    mise install && mise exec -- bundle install

# Build production site into _site/
build:
    if command -v mise >/dev/null 2>&1; then JEKYLL_ENV=production mise exec -- bundle exec jekyll build; else JEKYLL_ENV=production bundle exec jekyll build; fi

# Serve locally with LiveReload on 0.0.0.0:4000
serve:
    if command -v mise >/dev/null 2>&1; then mise exec -- bundle exec jekyll serve --livereload --host 0.0.0.0 --port 4000; else bundle exec jekyll serve --livereload --host 0.0.0.0 --port 4000; fi

# Run V1 verification gate (checks _site/ if built, else source-only + JS/CSS)
check *args:
    python3 scripts/verify_site.py {{args}}

# Run V2 external paper & citation URL checker
check-links *args:
    python3 scripts/check_links.py {{args}}

# Run V3 headless Playwright CDP smoke test against _site/
check-ui *args:
    node scripts/check_ui.mjs --dir _site {{args}}

# Full local QA gate: build + V1 verify + V3 Playwright UI smoke
qa: build check check-ui
