#!/usr/bin/env python3
"""Offline static QA gates for adamtrnguyen.github.io (assets, HTML, CSS, JS).

Zero third-party dependencies (Python 3.12+ stdlib + node for JS syntax check).
Invoked concurrently by `just qa` as independent gates so every failure is named:
  - `assets`: dead-asset detection, broken asset URLs, PDF permissions, OG PNG budget
  - `html`:   HTML5 structural contracts, balanced tags, duplicate IDs, Liquid leaks, self-domain URLs
  - `css`:    SCSS @use partial graph, dead/undefined CSS custom properties, design invariants, built CSS
  - `js`:     node --check on assets/js + scripts/*.mjs, ES relative imports, dead exports, no console.log
"""

from __future__ import annotations

import argparse
import html.parser
import re
import shutil
import subprocess
import sys
import urllib.parse
from dataclasses import dataclass
from pathlib import Path

SITE_ORIGIN = "https://adamtrnguyen.github.io"
GSC_FILENAME = "googleb87804ec9eda6378.html"
RESUME_REL = Path("assets/pdf/Adam_Nguyen_Resume.pdf")
OG_CARD_REL = Path("assets/img/og-card.png")
OG_MAX_BYTES = 250 * 1024
MISE_NODE_FALLBACK = Path.home() / ".local/share/mise/shims/node"

BUILT_TEXT_EXTS = frozenset({".html", ".htm", ".xml", ".txt", ".md", ".css", ".js", ".mjs", ".json"})
SELF_URL_TEXT_EXTS = frozenset({".html", ".htm", ".xml", ".txt", ".md"})
ASSET_REF_RE = re.compile(r"(?:https://adamtrnguyen\.github\.io)?(/assets/[A-Za-z0-9_./-]+)")
SELF_URL_RE = re.compile(r"https://adamtrnguyen\.github\.io([^\s\"'<>`)\]}#]*)")
LIQUID_TAG_RE = re.compile(r"\{\{|\}\}|\{%|%\}")

CSS_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
SCSS_LINE_COMMENT_RE = re.compile(r"(^|[^\S\r\n])//[^\n]*", re.MULTILINE)
SCSS_USE_RE = re.compile(r'^\s*@use\s+["\']([^"\']+)["\']', re.MULTILINE)
CSS_DECL_TOKEN_RE = re.compile(r"(--[a-z0-9-]+)\s*:")
CSS_VAR_ANY_RE = re.compile(r"var\(\s*(--[a-z0-9-]+)")
CSS_VAR_NO_FALLBACK_RE = re.compile(r"var\(\s*(--[a-z0-9-]+)\s*\)")
CSS_TRANSITION_ALL_RE = re.compile(r"\btransition(?:-property)?\s*:\s*[^;{}]*\ball\b", re.IGNORECASE)
CSS_OVERFLOW_X_HIDDEN_RE = re.compile(r"\boverflow-x\s*:\s*hidden\b", re.IGNORECASE)
CSS_100VW_RE = re.compile(r"\b100vw\b", re.IGNORECASE)
CSS_FONT_FAMILY_RE = re.compile(r"\bfont-family\s*:\s*([^;{}]+)", re.IGNORECASE)
ALLOWED_FONT_VALUES = frozenset({"inherit", "initial", "unset", "revert"})

JS_IMPORT_RE = re.compile(
    r"""\b(?:import|export)\s+[^'"]*?\bfrom\s*['"](\.[^'"]+)['"]|\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)"""
)
JS_EXPORT_DECL_RE = re.compile(
    r"^\s*export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)",
    re.MULTILINE,
)
JS_CONSOLE_LOG_RE = re.compile(r"\bconsole\.log\s*\(")
JS_IDENT_RE = re.compile(r"\b[A-Za-z_$][\w$]*\b")

STRUCTURAL_TAGS = frozenset(
    {
        "html",
        "head",
        "body",
        "header",
        "nav",
        "main",
        "footer",
        "article",
        "section",
        "ul",
        "ol",
        "table",
        "figure",
        "details",
        "dl",
    }
)


@dataclass(frozen=True)
class GateReport:
    gate: str
    summary: str
    errors: tuple[str, ...] = ()

    @property
    def ok(self) -> bool:
        return not self.errors


# ---------------------------------------------------------------------------
# Shared Utilities
# ---------------------------------------------------------------------------


def _iter_files(root: Path, suffixes: frozenset[str]) -> list[Path]:
    if not root.is_dir():
        return []
    return sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in suffixes)


def _resolve_site_path(site_dir: Path, raw_path: str) -> Path | None:
    site_root = site_dir.resolve()
    cleaned = urllib.parse.unquote(raw_path.split("?", 1)[0].split("#", 1)[0]).strip()
    if not cleaned or cleaned == "/":
        return site_root / "index.html"
    candidate = (site_root / cleaned.lstrip("/")).resolve()
    try:
        candidate.relative_to(site_root)
    except ValueError:
        return None
    if candidate.is_dir() or cleaned.endswith("/"):
        return candidate / "index.html"
    if not candidate.exists() and (candidate / "index.html").is_file():
        return candidate / "index.html"
    return candidate


def _find_node() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    return str(MISE_NODE_FALLBACK) if MISE_NODE_FALLBACK.is_file() else None


def _strip_css_comments(text: str, *, is_scss: bool) -> str:
    cleaned = CSS_BLOCK_COMMENT_RE.sub("", text)
    if is_scss:
        cleaned = SCSS_LINE_COMMENT_RE.sub(r"\1", cleaned)
    return cleaned


def _advance_js_string(source: str, start: int) -> tuple[str, int]:
    quote = source[start]
    i = start + 1
    out = [quote]
    while i < len(source):
        ch = source[i]
        out.append(ch)
        if ch == "\\" and i + 1 < len(source):
            out.append(source[i + 1])
            i += 2
            continue
        i += 1
        if ch == quote:
            break
    return "".join(out), i


def _advance_js_block_comment(source: str, start: int) -> tuple[str, int]:
    end = source.find("*/", start + 2)
    stop = len(source) if end == -1 else end + 2
    replacement = "".join("\n" if ch == "\n" else " " for ch in source[start:stop])
    return replacement, stop


def _strip_js_comments(source: str) -> str:
    out: list[str] = []
    i = 0
    length = len(source)
    while i < length:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < length else ""
        if ch in {"'", '"', "`"}:
            chunk, i = _advance_js_string(source, i)
            out.append(chunk)
        elif ch == "/" and nxt == "/":
            nl = source.find("\n", i + 2)
            stop = length if nl == -1 else nl
            out.append(" " * (stop - i))
            i = stop
        elif ch == "/" and nxt == "*":
            chunk, i = _advance_js_block_comment(source, i)
            out.append(chunk)
        else:
            out.append(ch)
            i += 1
    return "".join(out)


# ---------------------------------------------------------------------------
# Gate 1: Dead Assets, Broken Asset References & Asset Hygiene
# ---------------------------------------------------------------------------


def _check_asset_hygiene(repo_root: Path, asset_files: list[Path]) -> list[str]:
    errors: list[str] = []
    for path in asset_files:
        rel = path.relative_to(repo_root).as_posix()
        if path.stat().st_size == 0:
            errors.append(f"{rel}: zero-byte asset file")

    resume = repo_root / RESUME_REL
    if resume.is_file():
        mode = resume.stat().st_mode
        if (mode & 0o444) != 0o444:
            errors.append(f"{RESUME_REL.as_posix()}: must be world-readable (chmod 644)")
        if (mode & 0o111) != 0:
            errors.append(f"{RESUME_REL.as_posix()}: must not have execute bits set (chmod 644)")

    og_card = repo_root / OG_CARD_REL
    if og_card.is_file():
        raw = og_card.read_bytes()
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            errors.append(f"{OG_CARD_REL.as_posix()}: invalid PNG magic header")
        if len(raw) > OG_MAX_BYTES:
            errors.append(f"{OG_CARD_REL.as_posix()}: {len(raw)} bytes exceeds {OG_MAX_BYTES} byte budget")
    return errors


def _collect_js_imported_targets(repo_root: Path) -> set[Path]:
    imported: set[Path] = set()
    js_root = repo_root / "assets/js"
    for js_file in _iter_files(js_root, frozenset({".js", ".mjs"})):
        clean = _strip_js_comments(js_file.read_text(encoding="utf-8", errors="ignore"))
        for match in JS_IMPORT_RE.finditer(clean):
            spec = match.group(1) or match.group(2)
            if spec:
                imported.add((js_file.parent / spec).resolve())
    return imported


def _collect_asset_corpus(repo_root: Path, site_dir: Path | None) -> str:
    if site_dir is not None and site_dir.is_dir():
        return "\n".join(
            path.read_text(encoding="utf-8", errors="ignore") for path in _iter_files(site_dir, BUILT_TEXT_EXTS)
        )

    chunks = [
        (repo_root / rel).read_text(encoding="utf-8", errors="ignore")
        for rel in ("_config.yml", "llms.txt", "llms-full.txt", "feed.xml")
        if (repo_root / rel).is_file()
    ]
    source_exts = frozenset({".html", ".yml", ".yaml", ".md", ".rb"})
    for subdir in ("_includes", "_layouts", "_data", "_notes", "_plugins"):
        chunks.extend(
            path.read_text(encoding="utf-8", errors="ignore") for path in _iter_files(repo_root / subdir, source_exts)
        )
    chunks.extend(path.read_text(encoding="utf-8", errors="ignore") for path in sorted(repo_root.glob("*.html")))
    return "\n".join(chunks)


def _check_broken_site_asset_refs(site_dir: Path) -> tuple[list[str], int]:
    errors: list[str] = []
    seen_refs: set[str] = set()
    for path in _iter_files(site_dir, BUILT_TEXT_EXTS):
        rel = path.relative_to(site_dir).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        for match in ASSET_REF_RE.finditer(text):
            asset_ref = match.group(1).rstrip(".,;:'\"!?)]}>")
            seen_refs.add(asset_ref)
            resolved = _resolve_site_path(site_dir, asset_ref)
            if resolved is None or not resolved.is_file():
                errors.append(f"_site/{rel}: broken asset reference {asset_ref!r}")
    return errors, len(seen_refs)


def check_assets(repo_root: Path, site_dir: Path | None) -> GateReport:
    assets_root = repo_root / "assets"
    asset_files = sorted(p for p in assets_root.rglob("*") if p.is_file() and p.suffix.lower() != ".map")
    if not asset_files:
        return GateReport("Assets", "No files found under assets/", ("Expected static assets under assets/",))

    errors = _check_asset_hygiene(repo_root, asset_files)
    corpus = _collect_asset_corpus(repo_root, site_dir)
    js_imported = _collect_js_imported_targets(repo_root)

    for asset in asset_files:
        rel_posix = asset.relative_to(repo_root).as_posix()
        web_path = "/assets/css/main.css" if rel_posix == "assets/css/main.scss" else f"/{rel_posix}"
        is_referenced = web_path in corpus or asset.resolve() in js_imported
        if not is_referenced:
            errors.append(f"{rel_posix}: dead/unreferenced asset (not referenced in site or imported by JS)")

    ref_count = 0
    if site_dir is not None and site_dir.is_dir():
        ref_errors, ref_count = _check_broken_site_asset_refs(site_dir)
        errors.extend(ref_errors)

    detail = f"{len(asset_files)} tracked asset(s) live & hygienic" + (
        f"; {ref_count} unique /assets/* refs resolved" if site_dir else ""
    )
    return GateReport("Assets", detail, tuple(errors))


# ---------------------------------------------------------------------------
# Gate 2: HTML5 Structural Contracts, Liquid Leaks & Self-Domain URLs
# ---------------------------------------------------------------------------


class HtmlContractParser(html.parser.HTMLParser):
    """Lightweight HTML5 structural and accessibility contract parser."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.html_lang = ""
        self.has_utf8_charset = False
        self.has_viewport = False
        self.main_count = 0
        self.h1_count = 0
        self.seen_ids: set[str] = set()
        self.duplicate_ids: list[str] = []
        self.img_errors: list[str] = []
        self.link_errors: list[str] = []
        self.tag_errors: list[str] = []
        self._stack: list[str] = []

    def _record_meta(self, attrs_map: dict[str, str]) -> None:
        if attrs_map.get("charset", "").lower() == "utf-8":
            self.has_utf8_charset = True
        if attrs_map.get("name", "").lower() == "viewport" and attrs_map.get("content", "").strip():
            self.has_viewport = True

    def _check_img(self, attrs_map: dict[str, str]) -> None:
        src = attrs_map.get("src", "?")
        if not attrs_map.get("alt", "").strip():
            self.img_errors.append(f"<img src={src!r}> missing non-empty alt attribute")
        if not attrs_map.get("width", "").isdigit() or not attrs_map.get("height", "").isdigit():
            self.img_errors.append(f"<img src={src!r}> missing explicit numeric width/height (CLS)")

    def _check_anchor(self, attrs_map: dict[str, str]) -> None:
        if attrs_map.get("target", "").lower() != "_blank":
            return
        rels = set(attrs_map.get("rel", "").lower().split())
        if "noopener" not in rels:
            self.link_errors.append(f'<a href={attrs_map.get("href", "?")!r} target="_blank"> missing rel="noopener"')

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        attrs_map = {k.lower(): (v if v is not None else "") for k, v in attrs}

        elem_id = attrs_map.get("id", "").strip()
        if elem_id:
            if elem_id in self.seen_ids:
                self.duplicate_ids.append(elem_id)
            self.seen_ids.add(elem_id)

        if tag_l == "html":
            self.html_lang = attrs_map.get("lang", "").strip().lower()
        elif tag_l == "meta":
            self._record_meta(attrs_map)
        elif tag_l == "main":
            self.main_count += 1
        elif tag_l == "h1":
            self.h1_count += 1
        elif tag_l == "img":
            self._check_img(attrs_map)
        elif tag_l == "a":
            self._check_anchor(attrs_map)

        if tag_l in STRUCTURAL_TAGS:
            self._stack.append(tag_l)

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l not in STRUCTURAL_TAGS:
            return
        if not self._stack or self._stack[-1] != tag_l:
            expected = self._stack[-1] if self._stack else "<none>"
            self.tag_errors.append(f"mismatched </{tag_l}> (open structural tag: <{expected}>)")
            if tag_l in self._stack:
                idx = len(self._stack) - 1 - self._stack[::-1].index(tag_l)
                del self._stack[idx:]
            return
        self._stack.pop()

    def unclosed_tags(self) -> list[str]:
        return list(self._stack)


def _audit_html_page(rel: str, raw: str) -> list[str]:
    errors: list[str] = []
    if not raw.lstrip().lower().startswith("<!doctype html>"):
        errors.append(f"{rel}: missing <!DOCTYPE html> declaration")

    parser = HtmlContractParser()
    parser.feed(raw)
    parser.close()

    if parser.html_lang != "en":
        errors.append(f'{rel}: expected <html lang="en">, got {parser.html_lang!r}')
    if not parser.has_utf8_charset:
        errors.append(f'{rel}: missing <meta charset="utf-8">')
    if not parser.has_viewport:
        errors.append(f'{rel}: missing <meta name="viewport">')
    if parser.main_count != 1:
        errors.append(f"{rel}: expected exactly 1 <main>, found {parser.main_count}")
    if parser.h1_count != 1:
        errors.append(f"{rel}: expected exactly 1 <h1>, found {parser.h1_count}")
    errors.extend(f"{rel}: duplicate id={dup!r}" for dup in parser.duplicate_ids)
    errors.extend(f"{rel}: {err}" for err in parser.img_errors)
    errors.extend(f"{rel}: {err}" for err in parser.link_errors)
    errors.extend(f"{rel}: {err}" for err in parser.tag_errors)
    errors.extend(f"{rel}: unclosed structural <{open_tag}>" for open_tag in parser.unclosed_tags())
    return errors


def _audit_self_urls_and_liquid(site_dir: Path) -> tuple[list[str], int]:
    errors: list[str] = []
    checked_urls: set[str] = set()
    for path in _iter_files(site_dir, SELF_URL_TEXT_EXTS):
        rel = path.relative_to(site_dir).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        if LIQUID_TAG_RE.search(text):
            errors.append(f"_site/{rel}: unrendered Liquid template delimiter found")
        for match in SELF_URL_RE.finditer(text):
            raw_path = match.group(1).rstrip(".,;:'\"!?)]}>") or "/"
            checked_urls.add(raw_path)
            resolved = _resolve_site_path(site_dir, raw_path)
            if resolved is None or not resolved.is_file():
                errors.append(f"_site/{rel}: broken self-domain URL '{SITE_ORIGIN}{raw_path}'")
    return errors, len(checked_urls)


def check_html(site_dir: Path) -> GateReport:
    if not site_dir.is_dir():
        return GateReport("HTML & Self-URLs", f"Missing built site dir: {site_dir}", ("Run 'just build' first",))

    html_files = _iter_files(site_dir, frozenset({".html"}))
    if not html_files:
        return GateReport("HTML & Self-URLs", f"No .html files in {site_dir}", ("Run 'just build' first",))

    errors: list[str] = []
    audited = 0
    for html_path in html_files:
        rel = html_path.relative_to(site_dir).as_posix()
        raw = html_path.read_text(encoding="utf-8", errors="ignore")
        if rel == GSC_FILENAME or raw.lstrip().startswith("google-site-verification:"):
            continue
        audited += 1
        errors.extend(_audit_html_page(rel, raw))

    url_errors, url_count = _audit_self_urls_and_liquid(site_dir)
    errors.extend(url_errors)
    detail = f"{audited} HTML page(s) structurally valid; {url_count} unique self-domain URLs resolved; 0 Liquid leaks"
    return GateReport("HTML & Self-URLs", detail, tuple(errors))


# ---------------------------------------------------------------------------
# Gate 3: CSS / SCSS Discipline, Token Hygiene & Compiled CSS
# ---------------------------------------------------------------------------


def _check_scss_partial_graph(repo_root: Path) -> tuple[list[str], list[Path]]:
    main_scss = repo_root / "assets/css/main.scss"
    sass_dir = repo_root / "_sass"
    partials = sorted(sass_dir.glob("*.scss")) if sass_dir.is_dir() else []
    if not main_scss.is_file():
        return ["Missing assets/css/main.scss"], partials

    used_names = SCSS_USE_RE.findall(main_scss.read_text(encoding="utf-8", errors="ignore"))
    partial_names = {p.stem for p in partials}
    errors = [
        f"assets/css/main.scss: @use {name!r} does not match any _sass/*.scss partial"
        for name in used_names
        if name not in partial_names
    ]
    errors.extend(
        f"_sass/{stem}.scss: orphan/unused SCSS partial (not @use'd by assets/css/main.scss)"
        for stem in sorted(partial_names - set(used_names))
    )
    return errors, partials


def _check_css_tokens(repo_root: Path, partials: list[Path]) -> tuple[list[str], int]:
    tokens_path = repo_root / "_sass/tokens.scss"
    if not tokens_path.is_file():
        return ["Missing _sass/tokens.scss"], 0

    tokens_clean = _strip_css_comments(tokens_path.read_text(encoding="utf-8", errors="ignore"), is_scss=True)
    declared = set(CSS_DECL_TOKEN_RE.findall(tokens_clean))

    scss_chunks = [_strip_css_comments(p.read_text(encoding="utf-8", errors="ignore"), is_scss=True) for p in partials]
    js_chunks = [
        p.read_text(encoding="utf-8", errors="ignore")
        for p in _iter_files(repo_root / "assets/js", frozenset({".js", ".mjs"}))
    ]
    combined_scss = "\n".join(scss_chunks)
    combined_all = combined_scss + "\n" + "\n".join(js_chunks)

    used_any = set(CSS_VAR_ANY_RE.findall(combined_all))
    used_strict = set(CSS_VAR_NO_FALLBACK_RE.findall(combined_scss))

    errors = [
        f"_sass/tokens.scss: dead CSS custom property '{dead_tok}' (0 var() references)"
        for dead_tok in sorted(declared - used_any)
    ]
    errors.extend(
        f"_sass/: undefined CSS custom property '{missing_tok}' (not declared in tokens.scss)"
        for missing_tok in sorted(used_strict - declared)
    )
    return errors, len(declared)


def _check_scss_font_families(rel: str, clean: str) -> list[str]:
    return [
        f"{rel}: literal font-family outside tokens.scss ({val!r})"
        for match in CSS_FONT_FAMILY_RE.finditer(clean)
        if not (val := match.group(1).strip()).startswith("var(--font-") and val.lower() not in ALLOWED_FONT_VALUES
    ]


def _check_scss_invariants(repo_root: Path, partials: list[Path]) -> list[str]:
    errors: list[str] = []
    for path in partials:
        rel = path.relative_to(repo_root).as_posix()
        clean = _strip_css_comments(path.read_text(encoding="utf-8", errors="ignore"), is_scss=True)
        if CSS_TRANSITION_ALL_RE.search(clean):
            errors.append(f"{rel}: forbidden 'transition: all' (animate explicit cheap properties only)")
        if CSS_OVERFLOW_X_HIDDEN_RE.search(clean):
            errors.append(f"{rel}: forbidden 'overflow-x: hidden' (use 'overflow-x: clip')")
        if CSS_100VW_RE.search(clean):
            errors.append(f"{rel}: forbidden '100vw' width (causes scrollbar overflow)")
        if path.name != "tokens.scss":
            errors.extend(_check_scss_font_families(rel, clean))
    return errors


def _check_built_css_balance(css_text: str) -> bool:
    clean = _strip_css_comments(css_text, is_scss=False)
    depth = 0
    for ch in clean:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth < 0:
                return False
    return depth == 0


def _check_built_css(site_dir: Path) -> tuple[list[str], str]:
    built_css = site_dir / "assets/css/main.css"
    if not built_css.is_file():
        return [f"Missing built CSS: {built_css}"], ""
    raw = built_css.read_text(encoding="utf-8", errors="ignore")
    errors: list[str] = []
    if not raw.strip():
        errors.append("_site/assets/css/main.css is empty")
    if not _check_built_css_balance(raw):
        errors.append("_site/assets/css/main.css has unbalanced '{'/'}' braces")
    if "@media print" not in raw:
        errors.append("_site/assets/css/main.css missing @media print rules")
    if "prefers-reduced-motion" not in raw:
        errors.append("_site/assets/css/main.css missing prefers-reduced-motion rules")
    return errors, f" + built main.css ({len(raw)} B)"


def check_css(repo_root: Path, site_dir: Path | None) -> GateReport:
    errors, partials = _check_scss_partial_graph(repo_root)
    token_errors, token_count = _check_css_tokens(repo_root, partials)
    errors.extend(token_errors)
    errors.extend(_check_scss_invariants(repo_root, partials))

    built_note = ""
    if site_dir is not None:
        built_errors, built_note = _check_built_css(site_dir)
        errors.extend(built_errors)

    detail = f"{len(partials)} SCSS partial(s), {token_count} live CSS token(s){built_note}"
    return GateReport("CSS & Tokens", detail, tuple(errors))


# ---------------------------------------------------------------------------
# Gate 4: JS Syntax, Relative Imports, Dead Exports & Console Hygiene
# ---------------------------------------------------------------------------


def _check_js_syntax(repo_root: Path, js_files: list[Path], node_bin: str) -> list[str]:
    errors: list[str] = []
    for path in js_files:
        proc = subprocess.run([node_bin, "--check", str(path)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            rel = path.relative_to(repo_root).as_posix()
            detail = (proc.stderr or proc.stdout).strip().splitlines()[:3]
            errors.append(f"{rel}: {' | '.join(detail)}")
    return errors


def _count_js_identifiers(repo_root: Path, js_files: list[Path]) -> dict[str, int]:
    counts: dict[str, int] = {}
    extra_files = _iter_files(repo_root / "tests", frozenset({".py", ".js", ".mjs"}))
    extra_files.extend(_iter_files(repo_root / "_includes", frozenset({".html"})))
    extra_files.extend(_iter_files(repo_root / "_layouts", frozenset({".html"})))
    extra_files.extend(sorted(repo_root.glob("*.html")))

    for path in [*js_files, *extra_files]:
        raw = path.read_text(encoding="utf-8", errors="ignore")
        text = _strip_js_comments(raw) if path.suffix.lower() in {".js", ".mjs"} else raw
        for match in JS_IDENT_RE.finditer(text):
            ident = match.group(0)
            counts[ident] = counts.get(ident, 0) + 1
    return counts


def _check_js_modules(repo_root: Path, site_js_files: list[Path], all_js_files: list[Path]) -> list[str]:
    errors: list[str] = []
    ident_counts = _count_js_identifiers(repo_root, all_js_files)

    for path in site_js_files:
        rel = path.relative_to(repo_root).as_posix()
        clean = _strip_js_comments(path.read_text(encoding="utf-8", errors="ignore"))
        for match in JS_IMPORT_RE.finditer(clean):
            spec = match.group(1) or match.group(2)
            if spec and not (path.parent / spec).resolve().is_file():
                errors.append(f"{rel}: unresolved relative import {spec!r}")
        for match in JS_EXPORT_DECL_RE.finditer(clean):
            name = match.group(1)
            if ident_counts.get(name, 0) <= 1:
                errors.append(f"{rel}: dead export '{name}' (0 references outside declaration)")
        if JS_CONSOLE_LOG_RE.search(clean):
            errors.append(f"{rel}: stray console.log() in production browser script")
    return errors


def check_js(repo_root: Path) -> GateReport:
    site_js_files = _iter_files(repo_root / "assets/js", frozenset({".js", ".mjs"}))
    script_mjs_files = _iter_files(repo_root / "scripts", frozenset({".mjs"}))
    all_js_files = sorted({*site_js_files, *script_mjs_files})
    if not all_js_files:
        return GateReport("JS Modules", "No JS/MJS files found", ("Expected JS modules under assets/js/",))

    node_bin = _find_node()
    if node_bin is None:
        return GateReport("JS Modules", "node not found on PATH", ("Install Node 18+ to run JS syntax checks",))

    errors = _check_js_syntax(repo_root, all_js_files, node_bin)
    errors.extend(_check_js_modules(repo_root, site_js_files, all_js_files))
    detail = f"{len(all_js_files)} JS/MJS file(s) ok (syntax, relative imports, 0 dead exports, 0 console.log)"
    return GateReport("JS Modules", detail, tuple(errors))


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------


def _parse_args(argv: list[str]) -> tuple[str, Path, Path | None]:
    parser = argparse.ArgumentParser(description="Static QA gates for adamtrnguyen.github.io.")
    parser.add_argument("gate", choices=("assets", "html", "css", "js", "all"))
    parser.add_argument("--repo-root", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--site-dir", type=Path, default=None)
    ns = parser.parse_args(argv)

    repo_root = Path(ns.repo_root).resolve()
    site_dir: Path | None = None
    if ns.site_dir is not None:
        raw_site = Path(ns.site_dir)
        site_dir = raw_site if raw_site.is_absolute() else (repo_root / raw_site)
    elif (repo_root / "_site").is_dir():
        site_dir = repo_root / "_site"
    return str(ns.gate), repo_root, site_dir


def _run_selected_gates(gate: str, repo_root: Path, site_dir: Path | None) -> list[GateReport]:
    reports: list[GateReport] = []
    if gate in {"assets", "all"}:
        reports.append(check_assets(repo_root, site_dir))
    if gate in {"html", "all"}:
        reports.append(check_html(site_dir if site_dir is not None else repo_root / "_site"))
    if gate in {"css", "all"}:
        reports.append(check_css(repo_root, site_dir))
    if gate in {"js", "all"}:
        reports.append(check_js(repo_root))
    return reports


def main(argv: list[str] | None = None) -> int:
    gate, repo_root, site_dir = _parse_args(argv if argv is not None else sys.argv[1:])
    reports = _run_selected_gates(gate, repo_root, site_dir)
    failed = False
    for report in reports:
        badge = "PASS" if report.ok else "FAIL"
        print(f"[{badge}] {report.gate}: {report.summary}")
        for err in report.errors[:25]:
            print(f"       - {err}")
        if len(report.errors) > 25:
            print(f"       - ... and {len(report.errors) - 25} more")
        if not report.ok:
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
