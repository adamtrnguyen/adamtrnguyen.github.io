"""Offline internal-link, anchor, asset-existence, dead-asset, and JS/CSS graph contract tests."""

from __future__ import annotations

import json
import os
import re
import shutil
import stat
import subprocess
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
import yaml

from site_helpers import (
    GSC_FILENAME,
    REPO_ROOT,
    SITE_ORIGIN,
    PageSnapshot,
    extract_css_urls,
    extract_js_relative_imports,
    is_external_or_ignored_ref,
    parse_jpeg_dimensions,
    parse_png_dimensions,
    resolve_internal_target,
    resolve_same_origin_url,
)

_SAME_ORIGIN_URL_RE = re.compile(r"https://adamtrnguyen\.github\.io[^\s\"'<>`)\]}]*")
_MD_ROOT_LINK_RE = re.compile(r"\]\((/[^)\s]+)\)")
_SCSS_USE_RE = re.compile(r"""@use\s+["']([^"']+)["']""")
_LIQUID_INCLUDE_RE = re.compile(r"""\{%[- ]*include\s+([A-Za-z0-9_./-]+)""")
_FRONTMATTER_LAYOUT_RE = re.compile(r"^layout:\s*([A-Za-z0-9_-]+)\s*$", re.MULTILINE)
_CSS_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
_SCSS_LINE_COMMENT_RE = re.compile(r"(^|[^\S\r\n])//[^\n]*", re.MULTILINE)
_CSS_URL_STRIP_RE = re.compile(r"url\([^)]*\)", re.IGNORECASE)
_ROOT_OR_DARK_BLOCK_RE = re.compile(
    r"(?::root|\[data-theme=(?:\"dark\"|'dark'|dark)\])\s*\{[^{}]*\}",
    re.IGNORECASE,
)
_DECL_LITERAL_HEX_RE = re.compile(
    r":[^;{}]*#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F_-])"
)
_DECL_LITERAL_FUNC_RE = re.compile(r":[^;{}]*\b(?:rgba?|hsla?)\s*\(", re.IGNORECASE)
_TRANSITION_ALL_RE = re.compile(r"transition\s*:\s*all\b", re.IGNORECASE)
_PHONE_RE = re.compile(r"(?<!\d)\(?" + "636" + r"\)?[\s.\-]?" + "236" + r"[\s.\-]?" + "0739" + r"(?!\d)")

_JSONLD_ENTITY_FRAGMENTS = frozenset({"website", "profilepage", "person"})


def _strip_trailing_punct(url: str) -> str:
    cleaned = url.strip()
    while cleaned and cleaned[-1] in ".,;:'\"!?)]}>\\":
        cleaned = cleaned[:-1]
    return cleaned


def _find_literal_colors(css_text: str, *, strip_token_blocks: bool, is_scss: bool) -> list[str]:
    cleaned = _CSS_BLOCK_COMMENT_RE.sub("", css_text)
    if is_scss:
        cleaned = _SCSS_LINE_COMMENT_RE.sub(r"\1", cleaned)
    cleaned = _CSS_URL_STRIP_RE.sub("url()", cleaned)
    if strip_token_blocks:
        cleaned = _ROOT_OR_DARK_BLOCK_RE.sub("", cleaned)

    hits: list[str] = []
    for regex in (_DECL_LITERAL_HEX_RE, _DECL_LITERAL_FUNC_RE):
        hits.extend(" ".join(match.group(0).split())[:80] for match in regex.finditer(cleaned))
    return hits


def _record_asset_ref(built_site: Path, current_page: Path, raw_ref: str, reachable: set[str]) -> None:
    if raw_ref.startswith(f"{SITE_ORIGIN}/"):
        target, _ = resolve_same_origin_url(built_site, raw_ref)
    elif not is_external_or_ignored_ref(raw_ref):
        target, _ = resolve_internal_target(built_site, current_page, raw_ref)
    else:
        return
    if target is not None and target.is_file():
        rel = target.relative_to(built_site).as_posix()
        if rel.startswith("assets/"):
            reachable.add(rel)


def _collect_page_asset_refs(built_site: Path, parsed_pages: dict[Path, PageSnapshot], reachable: set[str]) -> None:
    for abs_path, page in parsed_pages.items():
        for link in page.links:
            _record_asset_ref(built_site, abs_path, link.value, reachable)
        for url in (*page.og.values(), *page.twitter.values()):
            if url.startswith(f"{SITE_ORIGIN}/"):
                _record_asset_ref(built_site, abs_path, url, reachable)
        for block in page.jsonld_blocks:
            for match in _SAME_ORIGIN_URL_RE.finditer(block):
                _record_asset_ref(built_site, abs_path, _strip_trailing_punct(match.group(0)), reachable)


def _collect_text_and_css_asset_refs(built_site: Path, reachable: set[str]) -> None:
    text_files = (*sorted(built_site.rglob("*.md")), built_site / "llms.txt", built_site / "llms-full.txt")
    for text_file in text_files:
        if not text_file.is_file():
            continue
        raw = text_file.read_text(encoding="utf-8", errors="ignore")
        for match in _SAME_ORIGIN_URL_RE.finditer(raw):
            _record_asset_ref(built_site, built_site / "index.html", _strip_trailing_punct(match.group(0)), reachable)
        for match in _MD_ROOT_LINK_RE.finditer(raw):
            _record_asset_ref(built_site, built_site / "index.html", match.group(1), reachable)

    main_css = built_site / "assets/css/main.css"
    if main_css.is_file():
        for css_ref in extract_css_urls(main_css.read_text(encoding="utf-8")):
            _record_asset_ref(built_site, main_css, css_ref, reachable)


def _expand_js_module_reachability(built_site: Path, reachable: set[str]) -> None:
    queue = [built_site / rel for rel in sorted(reachable) if rel.endswith(".js")]
    seen_js: set[Path] = set()
    while queue:
        js_path = queue.pop()
        if js_path in seen_js or not js_path.is_file():
            continue
        seen_js.add(js_path)
        for spec in extract_js_relative_imports(js_path.read_text(encoding="utf-8")):
            dep = (js_path.parent / spec).resolve()
            if dep.is_file():
                dep_rel = dep.relative_to(built_site).as_posix()
                if dep_rel not in reachable:
                    reachable.add(dep_rel)
                    queue.append(dep)


def _collect_reachable_assets(built_site: Path, parsed_pages: dict[Path, PageSnapshot]) -> set[str]:
    reachable: set[str] = set()
    _collect_page_asset_refs(built_site, parsed_pages, reachable)
    _collect_text_and_css_asset_refs(built_site, reachable)
    _expand_js_module_reachability(built_site, reachable)
    return reachable


def _audit_page_internal_links(
    built_site: Path,
    abs_path: Path,
    page: PageSnapshot,
    parsed_pages: dict[Path, PageSnapshot],
) -> tuple[int, list[str]]:
    errors: list[str] = []
    checked = 0
    for ref in page.links:
        if is_external_or_ignored_ref(ref.value) or ref.is_virtual_filter:
            continue
        checked += 1
        target, fragment = resolve_internal_target(built_site, abs_path, ref.value)
        if target is None or not target.is_file():
            errors.append(f"{page.rel_path}: broken internal {ref.tag}[{ref.attr}]={ref.value!r}")
            continue
        if fragment:
            target_page = parsed_pages.get(target.resolve())
            if target_page is not None and fragment not in target_page.ids:
                errors.append(
                    f"{page.rel_path}: broken anchor {ref.value!r} (#{fragment} missing on {target_page.rel_path})"
                )
    return checked, errors


def test_all_html_internal_links_assets_and_anchors_resolve(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    errors: list[str] = []
    checked = 0
    for abs_path, page in parsed_pages.items():
        page_count, page_errors = _audit_page_internal_links(built_site, abs_path, page, parsed_pages)
        checked += page_count
        errors.extend(page_errors)

    assert checked >= 100, f"Expected broad internal link coverage, only checked {checked}"
    assert not errors, "Broken internal links/assets/anchors:\n" + "\n".join(errors)


def test_no_duplicate_html_ids_on_any_page(parsed_pages: dict[Path, PageSnapshot]) -> None:
    errors = [
        f"{page.rel_path}: duplicate id(s) {sorted(set(page.duplicate_ids))}"
        for page in parsed_pages.values()
        if page.duplicate_ids
    ]
    assert not errors, "Duplicate HTML IDs break anchor and ARIA targeting:\n" + "\n".join(errors)


def _audit_same_origin_urls_in_text(
    built_site: Path,
    rel: str,
    text: str,
    parsed_pages: dict[Path, PageSnapshot],
) -> tuple[int, list[str]]:
    errors: list[str] = []
    checked = 0
    for match in _SAME_ORIGIN_URL_RE.finditer(text):
        url = _strip_trailing_punct(match.group(0))
        checked += 1
        target, fragment = resolve_same_origin_url(built_site, url)
        if target is None or not target.is_file():
            errors.append(f"{rel}: broken same-origin URL {url!r}")
            continue
        if fragment and fragment not in _JSONLD_ENTITY_FRAGMENTS:
            target_page = parsed_pages.get(target.resolve())
            if target_page is not None and fragment not in target_page.ids:
                errors.append(f"{rel}: broken same-origin anchor {url!r} on {target_page.rel_path}")
    return checked, errors


def _audit_markdown_root_links(
    built_site: Path,
    rel: str,
    text: str,
    parsed_pages: dict[Path, PageSnapshot],
) -> tuple[int, list[str]]:
    errors: list[str] = []
    checked = 0
    for match in _MD_ROOT_LINK_RE.finditer(text):
        raw_ref = match.group(1)
        checked += 1
        target, fragment = resolve_internal_target(built_site, built_site / "index.html", raw_ref)
        if target is None or not target.is_file():
            errors.append(f"{rel}: broken root-relative markdown link {raw_ref!r}")
            continue
        if fragment:
            target_page = parsed_pages.get(target.resolve())
            if target_page is not None and fragment not in target_page.ids:
                errors.append(f"{rel}: broken markdown anchor {raw_ref!r} on {target_page.rel_path}")
    return checked, errors


def test_all_same_origin_urls_and_markdown_links_resolve_in_built_site(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    errors: list[str] = []
    checked = 0
    artifact_files = [
        *sorted(built_site.rglob("*.html")),
        *sorted(built_site.rglob("*.md")),
        built_site / "sitemap.xml",
        built_site / "feed.xml",
        built_site / "robots.txt",
        built_site / "llms.txt",
        built_site / "llms-full.txt",
    ]

    for path in artifact_files:
        if not path.is_file():
            continue
        rel = path.relative_to(built_site).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        c_urls, e_urls = _audit_same_origin_urls_in_text(built_site, rel, text, parsed_pages)
        checked += c_urls
        errors.extend(e_urls)
        if path.suffix == ".md" or path.name in {"llms.txt", "llms-full.txt"}:
            c_md, e_md = _audit_markdown_root_links(built_site, rel, text, parsed_pages)
            checked += c_md
            errors.extend(e_md)

    assert checked >= 50, f"Expected >= 50 same-origin URLs checked, got {checked}"
    assert not errors, "Broken same-origin URLs or markdown links:\n" + "\n".join(errors)


def _validate_search_index_entries(
    built_site: Path,
    entries: list[object],
    parsed_pages: dict[Path, PageSnapshot],
) -> tuple[set[str], list[str]]:
    errors: list[str] = []
    indexed_urls: set[str] = set()
    for idx, entry in enumerate(entries):
        if not isinstance(entry, dict):
            errors.append(f"entry[{idx}]: expected object")
            continue
        errors.extend(
            f"entry[{idx}]: missing non-empty {key!r}"
            for key in ("group", "title", "url")
            if not isinstance(entry.get(key), str) or not entry[key].strip()
        )
        url = str(entry.get("url", ""))
        indexed_urls.add(url)
        target, fragment = resolve_internal_target(built_site, built_site / "index.html", url)
        if target is None or not target.is_file():
            errors.append(f"entry[{idx}] ({entry.get('title')}): broken url {url!r}")
            continue
        if fragment:
            target_page = parsed_pages.get(target.resolve())
            if target_page is not None and fragment not in target_page.ids:
                errors.append(
                    f"entry[{idx}] ({entry.get('title')}): missing anchor #{fragment} on {target_page.rel_path}"
                )
    return indexed_urls, errors


def test_search_index_json_is_valid_complete_and_resolvable(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    index_page = parsed_pages[(built_site / "index.html").resolve()]
    assert index_page.search_index_raw, "index.html: missing #site-search-index JSON block"
    entries = json.loads(index_page.search_index_raw)
    assert isinstance(entries, list), "#site-search-index must be a JSON array"
    assert entries, "#site-search-index must not be empty"

    for page in parsed_pages.values():
        assert page.search_index_raw is not None, f"{page.rel_path}: missing #site-search-index"
        assert json.loads(page.search_index_raw) == entries, f"{page.rel_path}: search index drifted from index.html"

    indexed_urls, errors = _validate_search_index_entries(built_site, entries, parsed_pages)

    expected_urls = [
        "/",
        "/projects/",
        "/library/",
        "/notes/",
        "/cv/",
        "/colophon/",
        *(f"/notes/{note_file.stem}/" for note_file in sorted((REPO_ROOT / "_notes").glob("*.md"))),
        *(
            f"/#{pub['id']}"
            for pub in yaml.safe_load((REPO_ROOT / "_data/publications.yml").read_text(encoding="utf-8"))
        ),
        *(
            f"/projects/#{p['id']}"
            for p in yaml.safe_load((REPO_ROOT / "_data/projects.yml").read_text(encoding="utf-8"))
        ),
        *(
            f"/library/#{shelf['id']}"
            for shelf in yaml.safe_load((REPO_ROOT / "_data/library.yml").read_text(encoding="utf-8"))["shelves"]
        ),
    ]
    missing = [u for u in expected_urls if u not in indexed_urls]
    assert not missing, f"#site-search-index missing canonical target(s): {missing}"
    assert not errors, "Invalid #site-search-index entries:\n" + "\n".join(errors)


def _find_js_import_cycles(graph: dict[Path, list[Path]]) -> list[str]:
    visiting: set[Path] = set()
    visited: set[Path] = set()
    cycles: list[str] = []

    def walk(node: Path, stack: list[Path]) -> None:
        visiting.add(node)
        for nxt in graph.get(node, ()):
            if nxt in visiting:
                cycle = " -> ".join(p.relative_to(REPO_ROOT).as_posix() for p in (*stack, nxt))
                cycles.append(f"circular JS ES module import: {cycle}")
            elif nxt not in visited:
                walk(nxt, [*stack, nxt])
        visiting.remove(node)
        visited.add(node)

    for node in sorted(graph):
        if node not in visited:
            walk(node, [node])
    return cycles


def _check_js_node_syntax(js_files: list[Path]) -> list[str]:
    node_bin = shutil.which("node")
    if not node_bin:
        return []
    errors: list[str] = []
    for js_path in js_files:
        proc = subprocess.run([node_bin, "--check", str(js_path)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            rel = js_path.relative_to(REPO_ROOT).as_posix()
            errors.append(f"{rel}: node --check failed: {(proc.stderr or proc.stdout).strip()}")
    return errors


def test_js_es_module_graph_syntax_and_acyclic_imports(built_site: Path) -> None:
    js_files = sorted((REPO_ROOT / "assets/js").rglob("*.js"))
    assert js_files, "Expected JS files under assets/js/"

    graph: dict[Path, list[Path]] = {}
    errors: list[str] = []
    for js_path in js_files:
        rel = js_path.relative_to(REPO_ROOT).as_posix()
        if not (built_site / rel).is_file():
            errors.append(f"{rel}: missing in built site")
        deps: list[Path] = []
        for spec in extract_js_relative_imports(js_path.read_text(encoding="utf-8")):
            dep = (js_path.parent / spec).resolve()
            if dep.is_file():
                deps.append(dep)
            else:
                errors.append(f"{rel}: broken relative ES import {spec!r}")
        graph[js_path.resolve()] = deps

    errors.extend(_find_js_import_cycles(graph))
    errors.extend(_check_js_node_syntax(js_files))
    assert not errors, "JS module graph / syntax failures:\n" + "\n".join(errors)


def test_css_and_scss_token_discipline_and_zero_orphan_partials(built_site: Path) -> None:
    main_scss = (REPO_ROOT / "assets/css/main.scss").read_text(encoding="utf-8")
    used_partials = set(_SCSS_USE_RE.findall(main_scss))
    all_partials = {p.stem.lstrip("_") for p in (REPO_ROOT / "_sass").glob("*.scss")}
    orphaned_partials = sorted(all_partials - used_partials)
    missing_partials = sorted(used_partials - all_partials)
    assert not orphaned_partials, f"Dead/unimported _sass/*.scss partial(s): {orphaned_partials}"
    assert not missing_partials, f"assets/css/main.scss @use references missing partial(s): {missing_partials}"

    color_errors: list[str] = []
    transition_errors: list[str] = []
    for scss_path in sorted((REPO_ROOT / "_sass").rglob("*.scss")):
        raw = scss_path.read_text(encoding="utf-8")
        rel = scss_path.relative_to(REPO_ROOT).as_posix()
        if _TRANSITION_ALL_RE.search(raw):
            transition_errors.append(f"{rel}: forbidden 'transition: all'")
        if scss_path.name != "tokens.scss":
            color_errors.extend(
                f"{rel}: literal color outside tokens.scss ({hit})"
                for hit in _find_literal_colors(raw, strip_token_blocks=False, is_scss=True)
            )

    built_css_path = built_site / "assets/css/main.css"
    built_css = built_css_path.read_text(encoding="utf-8")
    color_errors.extend(
        f"_site/assets/css/main.css: literal color outside :root/[data-theme=dark] ({hit})"
        for hit in _find_literal_colors(built_css, strip_token_blocks=True, is_scss=False)
    )
    if _TRANSITION_ALL_RE.search(built_css):
        transition_errors.append("_site/assets/css/main.css: forbidden 'transition: all'")

    css_url_errors: list[str] = []
    for ref in extract_css_urls(built_css):
        if is_external_or_ignored_ref(ref):
            continue
        target, _ = resolve_internal_target(built_site, built_css_path, ref)
        if target is None or not target.is_file():
            css_url_errors.append(f"assets/css/main.css: broken url({ref!r})")

    first_three = "\n".join(built_css.splitlines()[:3])
    assert "Hallmark" in first_three, "Compiled main.css must preserve Hallmark stamp in lines 1-3"
    assert "@media print" in built_css
    assert "canvas" in built_css
    assert "prefers-reduced-motion: reduce" in built_css
    assert not color_errors, "CSS color token violations:\n" + "\n".join(color_errors)
    assert not transition_errors, "CSS transition violations:\n" + "\n".join(transition_errors)
    assert not css_url_errors, "Broken CSS url() assets:\n" + "\n".join(css_url_errors)


def test_zero_dead_or_unreferenced_static_assets(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    source_assets: set[str] = set()
    for path in sorted((REPO_ROOT / "assets").rglob("*")):
        if not path.is_file() or path.name == ".DS_Store":
            continue
        rel = path.relative_to(REPO_ROOT).as_posix()
        if rel == "assets/css/main.scss":
            source_assets.add("assets/css/main.css")
        else:
            source_assets.add(rel)

    reachable = _collect_reachable_assets(built_site, parsed_pages)
    dead_assets = sorted(source_assets - reachable)
    assert not dead_assets, f"Unreferenced/dead static asset(s) under assets/: {dead_assets}"


def test_zero_orphaned_includes_or_layouts() -> None:
    template_sources = [
        *REPO_ROOT.glob("*.html"),
        *(REPO_ROOT / "_layouts").glob("*.html"),
        *(REPO_ROOT / "_includes").glob("*.html"),
        *(REPO_ROOT / "_notes").glob("*.md"),
        REPO_ROOT / "_config.yml",
    ]
    combined = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in template_sources if p.is_file())

    used_includes = set(_LIQUID_INCLUDE_RE.findall(combined))
    all_includes = {p.name for p in (REPO_ROOT / "_includes").glob("*.html")}
    dead_includes = sorted(all_includes - used_includes)
    assert not dead_includes, f"Unused _includes/*.html partial(s): {dead_includes}"

    used_layouts = set(_FRONTMATTER_LAYOUT_RE.findall(combined))
    used_layouts.update(
        re.findall(r"layout:\s*([A-Za-z0-9_-]+)", (REPO_ROOT / "_config.yml").read_text(encoding="utf-8"))
    )
    all_layouts = {p.stem for p in (REPO_ROOT / "_layouts").glob("*.html")}
    dead_layouts = sorted(all_layouts - used_layouts)
    assert not dead_layouts, f"Unused _layouts/*.html template(s): {dead_layouts}"


def test_required_binary_assets_integrity_dimensions_and_redaction(built_site: Path) -> None:
    og_path = built_site / "assets/img/og-card.png"
    assert og_path.is_file(), "Missing built assets/img/og-card.png"
    og_w, og_h = parse_png_dimensions(og_path)
    assert (og_w, og_h) == (1200, 630), f"og-card.png must be 1200x630, got {og_w}x{og_h}"
    assert og_path.stat().st_size < 250 * 1024, f"og-card.png exceeds 250 KB budget ({og_path.stat().st_size} bytes)"

    portrait_path = built_site / "assets/img/prof_pic.jpg"
    assert portrait_path.is_file(), "Missing built assets/img/prof_pic.jpg"
    pic_w, pic_h = parse_jpeg_dimensions(portrait_path)
    assert pic_w >= 180, f"prof_pic.jpg width unexpectedly small: {pic_w}"
    assert pic_h >= 180, f"prof_pic.jpg height unexpectedly small: {pic_h}"

    src_pdf = REPO_ROOT / "assets/pdf/Adam_Nguyen_Resume.pdf"
    built_pdf = built_site / "assets/pdf/Adam_Nguyen_Resume.pdf"
    assert src_pdf.is_file()
    assert built_pdf.is_file()
    assert src_pdf.read_bytes().startswith(b"%PDF-")
    assert built_pdf.read_bytes().startswith(b"%PDF-")
    assert os.access(src_pdf, os.R_OK)
    mode = stat.S_IMODE(src_pdf.stat().st_mode)
    assert mode & stat.S_IROTH, f"Resume PDF must remain world-readable (chmod 644), got {oct(mode)}"

    pdftotext = shutil.which("pdftotext")
    if pdftotext:
        proc = subprocess.run([pdftotext, str(built_pdf), "-"], capture_output=True, text=True, check=False)
        assert proc.returncode == 0
        assert not _PHONE_RE.search(proc.stdout), "Personal phone number leaked inside built Resume PDF!"

    gsc = built_site / GSC_FILENAME
    assert gsc.is_file()
    assert GSC_FILENAME in gsc.read_text(encoding="utf-8")


def test_sitemap_and_feed_urls_resolve_to_existing_built_files(built_site: Path) -> None:
    sitemap = ET.fromstring((built_site / "sitemap.xml").read_text(encoding="utf-8"))  # noqa: S314
    locs = [(el.text or "").strip() for el in sitemap.iter() if el.tag.endswith("}loc") or el.tag == "loc"]
    assert locs, "sitemap.xml has 0 <loc> entries"
    for loc in locs:
        target, _ = resolve_same_origin_url(built_site, loc)
        assert target is not None, f"sitemap.xml URL outside built site: {loc}"
        assert target.is_file(), f"sitemap.xml URL does not exist in built site: {loc}"

    feed = ET.fromstring((built_site / "feed.xml").read_text(encoding="utf-8"))  # noqa: S314
    atom = "{http://www.w3.org/2005/Atom}"
    for link in feed.findall(f".//{atom}link"):
        href = (link.attrib.get("href") or "").strip()
        if href.startswith(SITE_ORIGIN):
            target, _ = resolve_same_origin_url(built_site, href)
            assert target is not None, f"feed.xml link outside built site: {href}"
            assert target.is_file(), f"feed.xml link does not exist in built site: {href}"


@pytest.mark.parametrize(
    ("raw_url", "expected_rel"),
    [
        (f"{SITE_ORIGIN}/", "index.html"),
        (f"{SITE_ORIGIN}/projects/", "projects/index.html"),
        (f"{SITE_ORIGIN}/assets/pdf/Adam_Nguyen_Resume.pdf", "assets/pdf/Adam_Nguyen_Resume.pdf"),
        (f"{SITE_ORIGIN}/llms.txt", "llms.txt"),
    ],
)
def test_same_origin_resolver_maps_canonical_urls(built_site: Path, raw_url: str, expected_rel: str) -> None:
    target, fragment = resolve_same_origin_url(built_site, raw_url)
    assert fragment == ""
    assert target == (built_site / expected_rel).resolve()
    assert urllib.parse.urlsplit(raw_url).scheme == "https"
