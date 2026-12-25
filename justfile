# adamtrnguyen.github.io — Local & CI QA task runner
# Requires: just, mise (Ruby 3.3 via .mise.toml), uv, node, deno, gitleaks, prek

set shell := ["bash", "-euo", "pipefail", "-c"]

export PATH := env("HOME") + "/.local/share/mise/shims:" + env("HOME") + "/.local/bin:" + env("PATH")
export RAYON_NUM_THREADS := env("RAYON_NUM_THREADS", "2")

uv_run := if path_exists(".venv/bin/python") == "true" { "uv run --no-sync" } else { "uv run" }

default: qa

# --- setup & site build -----------------------------------------------------------

[group('site')]
[doc("Install pinned Ruby 3.3 (via mise), Bundler gems, and uv dev QA environment")]
setup:
    mise install && mise exec -- bundle install
    uv sync

[group('site')]
[doc("Build production site into _site/")]
build:
    if command -v mise >/dev/null 2>&1; then JEKYLL_ENV=production mise exec -- bundle exec jekyll build; else JEKYLL_ENV=production bundle exec jekyll build; fi

[group('site')]
[doc("Serve locally with LiveReload on 0.0.0.0:4000")]
serve:
    if command -v mise >/dev/null 2>&1; then mise exec -- bundle exec jekyll serve --livereload --host 0.0.0.0 --port 4000; else bundle exec jekyll serve --livereload --host 0.0.0.0 --port 4000; fi

# --- quality assurance (offline, concurrent) --------------------------------------

# Build `_site/` once up front so every downstream gate reads a fresh, consistent tree,
# then run every offline QA gate concurrently and replay output in deterministic order.
[group('quality assurance')]
[doc("Full offline QA: build _site/ then run all 13 QA gates concurrently, naming every failure")]
qa:
    #!/usr/bin/env bash
    set -uo pipefail
    just build || { echo "QA FAILED: build"; exit 1; }
    names=(lint-py fmt-check types complexity dead lint-js lint-css lint-html check-assets check secrets test check-ui)
    logs=$(mktemp -d "${TMPDIR:-/tmp}/site-qa.XXXXXX")
    trap 'rm -rf "$logs"' EXIT
    echo "== qa: ${#names[@]} checks, concurrent (${names[*]}); output replayed in that order =="
    pids=()
    for name in "${names[@]}"; do
        just "$name" >"$logs/$name.out" 2>&1 &
        pids+=("$!")
    done
    # A string, not an array: macOS /bin/bash 3.2 errors on an empty array under set -u.
    failed=""
    for i in "${!pids[@]}"; do
        wait "${pids[$i]}" || failed="$failed ${names[$i]}"
    done
    for name in "${names[@]}"; do
        cat "$logs/$name.out"
        echo ""
    done
    if [ -n "$failed" ]; then
        echo "QA FAILED:$failed"
        exit 1
    fi
    echo "QA passed: ${names[*]}."

[group('quality assurance')]
[doc("Fast inner-loop QA: Python/JS/CSS/asset static checks + secrets + offline pytest (skips build & Playwright)")]
check-fast *args:
    #!/usr/bin/env bash
    set -uo pipefail
    names=(lint-py fmt-check types lint-js lint-css secrets test)
    logs=$(mktemp -d "${TMPDIR:-/tmp}/site-fast.XXXXXX")
    trap 'rm -rf "$logs"' EXIT
    pids=()
    for name in "${names[@]}"; do
        if [ "$name" = "test" ] && [ -n "{{args}}" ]; then
            just test {{args}} >"$logs/$name.out" 2>&1 &
        else
            just "$name" >"$logs/$name.out" 2>&1 &
        fi
        pids+=("$!")
    done
    failed=""
    for i in "${!pids[@]}"; do
        wait "${pids[$i]}" || failed="$failed ${names[$i]}"
    done
    for name in "${names[@]}"; do
        cat "$logs/$name.out"
        echo ""
    done
    if [ -n "$failed" ]; then
        echo "CHECK-FAST FAILED:$failed"
        exit 1
    fi
    echo "check-fast passed: ${names[*]}."

[group('quality assurance')]
[doc("ruff lint check over scripts/ and tests/")]
lint-py:
    @echo "== ruff check =="
    @if [ -d tests ]; then {{uv_run}} ruff check scripts tests; else {{uv_run}} ruff check scripts; fi

[group('quality assurance')]
[doc("ruff format --check over scripts/ and tests/ (fix with `just fmt`)")]
fmt-check:
    @echo "== ruff format --check =="
    @if [ -d tests ]; then {{uv_run}} ruff format --check scripts tests; else {{uv_run}} ruff format --check scripts; fi

[group('quality assurance')]
[doc("Format scripts/ and tests/ in place with ruff")]
fmt:
    @if [ -d tests ]; then {{uv_run}} ruff format scripts tests; else {{uv_run}} ruff format scripts; fi

[group('quality assurance')]
[doc("ty strict type check over scripts/ and tests/")]
types:
    @echo "== ty check =="
    @if [ -d tests ]; then {{uv_run}} ty check --extra-search-path tests scripts tests; else {{uv_run}} ty check scripts; fi

[group('quality assurance')]
[doc("complexipy cognitive complexity ceiling (<= 15) over scripts/")]
complexity:
    @echo "== complexipy =="
    {{uv_run}} complexipy scripts --max-complexity-allowed 15

[group('quality assurance')]
[doc("vulture dead-code check over scripts/")]
dead:
    @echo "== vulture =="
    {{uv_run}} vulture && echo "no dead Python"

[group('quality assurance')]
[doc("JS syntax (node --check), relative ES imports, dead exports, no console.log, and deno lint")]
lint-js:
    @echo "== qa_static js =="
    {{uv_run}} python scripts/qa_static.py js
    @echo "== deno lint =="
    deno lint --rules-exclude=no-window,no-window-prefix,no-empty assets/js scripts/check_ui.mjs

[group('quality assurance')]
[doc("SCSS partial graph, dead/undefined CSS tokens, design invariants, and compiled CSS balance")]
lint-css:
    @echo "== qa_static css =="
    {{uv_run}} python scripts/qa_static.py css

[group('quality assurance')]
[doc("Built HTML5 structural contracts, duplicate IDs, Liquid leak scan, and self-domain URL resolution")]
lint-html:
    @echo "== qa_static html =="
    {{uv_run}} python scripts/qa_static.py html --site-dir _site

[group('quality assurance')]
[doc("Dead-asset detection, broken /assets/* references, resume PDF mode, and OG PNG size budget")]
check-assets:
    @echo "== qa_static assets =="
    {{uv_run}} python scripts/qa_static.py assets --site-dir _site

[group('quality assurance')]
[doc("V1 verification gate: YAML, notes, ruby -c, leaks, SEO/JSON-LD, internal links, bot artifacts, sloplint")]
check *args:
    @echo "== verify_site =="
    {{uv_run}} python scripts/verify_site.py {{args}}

[group('quality assurance')]
[doc("gitleaks offline secret scan over the working tree (.gitleaks.toml)")]
secrets:
    @echo "== gitleaks =="
    gitleaks dir --no-banner --config .gitleaks.toml .

[group('quality assurance')]
[doc("Offline pytest contract & property test suite over tests/ (--disable-socket, random order)")]
test *args:
    @echo "== pytest =="
    {{uv_run}} pytest {{args}}

[group('quality assurance')]
[doc("V3 headless Playwright CDP smoke test against _site/ (0px overflow, overlays, M2, print)")]
check-ui *args:
    @echo "== check_ui =="
    node scripts/check_ui.mjs --dir _site {{args}}

# --- online / standalone checks & git hooks ---------------------------------------

[group('online checks')]
[doc("V2 external paper, repo & citation URL checker (online, standalone from offline `just qa`)")]
check-links *args:
    @echo "== check_links =="
    {{uv_run}} python scripts/check_links.py {{args}}

[group('online checks')]
[doc("Supply-chain CVE audit of locked Python dev dependencies (online, standalone from offline `just qa`)")]
qa-sec *args:
    @echo "== uv audit =="
    uv audit --locked {{args}}

[group('tooling')]
[doc("Install prek git hooks (pre-commit + pre-push) from .pre-commit-config.yaml")]
hooks-install:
    prek install -f
