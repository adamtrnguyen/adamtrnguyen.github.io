"""Shared offline HTML, asset, URL, and synthetic-site helpers for site tests."""

from __future__ import annotations

import html.parser
import os
import re
import shutil
import struct
import subprocess
import urllib.parse
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SITE_ORIGIN = "https://adamtrnguyen.github.io"
GSC_FILENAME = "googleb87804ec9eda6378.html"

VOID_HTML_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)

VIRTUAL_FILTER_ATTRS = frozenset(
    {
        "data-project-filter",
        "data-pub-venue",
        "data-library-filter",
        "data-note-filter",
    }
)

TIME_FORBIDDEN_CLASSES = frozenset({"cv-entry", "news-item", "pub-item"})
STATIC_OVERLAY_CLASSES = frozenset(
    {"cmdk-backdrop", "keysheet-backdrop", "cite-popover", "m2-swarm-inspector", "m2-inspector"}
)

IGNORED_REF_SCHEMES = ("http://", "https://", "//", "mailto:", "tel:", "data:", "javascript:")

_REFRESH_URL_RE = re.compile(r"url\s*=\s*['\"]?([^'\"\s;]+)['\"]?", re.IGNORECASE)
_JS_IMPORT_RE = re.compile(
    r"""(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]""",
    re.MULTILINE,
)
_CSS_URL_RE = re.compile(r"""url\(\s*['"]?([^)'"\s]+)['"]?\s*\)""", re.IGNORECASE)


@dataclass(frozen=True)
class BuildArtifact:
    site_dir: Path
    stdout: str
    stderr: str


@dataclass(frozen=True)
class HtmlLink:
    tag: str
    attr: str
    value: str
    is_virtual_filter: bool = False
    target: str = ""
    rel: frozenset[str] = frozenset()


@dataclass(frozen=True)
class HtmlImage:
    src: str
    alt: str | None
    width: str
    height: str
    classes: frozenset[str]


@dataclass(frozen=True)
class CiteRef:
    href: str
    title: str
    loc: str
    excerpt: str


@dataclass(frozen=True)
class PageSnapshot:
    rel_path: str
    abs_path: Path
    doctype_seen: bool
    html_lang: str
    charset: str
    viewport: str
    titles: tuple[str, ...]
    meta_descriptions: tuple[str, ...]
    canonicals: tuple[str, ...]
    og: dict[str, str]
    twitter: dict[str, str]
    citation_metas: tuple[str, ...]
    md_alternates: tuple[str, ...]
    atom_alternates: tuple[str, ...]
    refresh_targets: tuple[str, ...]
    jsonld_blocks: tuple[str, ...]
    search_index_raw: str | None
    ids: frozenset[str]
    duplicate_ids: tuple[str, ...]
    links: tuple[HtmlLink, ...]
    images: tuple[HtmlImage, ...]
    cite_refs: tuple[CiteRef, ...]
    page_ref_texts: tuple[str, ...]
    main_count: int
    header_count: int
    footer_count: int
    h1_in_main: int
    h1_in_header: int
    aside_in_p_count: int
    time_in_prose_errors: tuple[str, ...]
    canvas_errors: tuple[str, ...]
    static_overlays: tuple[str, ...]


class SiteHtmlInspector(html.parser.HTMLParser):
    """Single-pass HTML5 inspector for links, IDs, metadata, landmarks, and extractor hygiene."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, frozenset[str]]] = []
        self.doctype_seen = False
        self.html_lang = ""
        self.charset = ""
        self.viewport = ""
        self.titles: list[str] = []
        self.meta_descriptions: list[str] = []
        self.canonicals: list[str] = []
        self.og: dict[str, str] = {}
        self.twitter: dict[str, str] = {}
        self.citation_metas: list[str] = []
        self.md_alternates: list[str] = []
        self.atom_alternates: list[str] = []
        self.refresh_targets: list[str] = []
        self.jsonld_blocks: list[str] = []
        self.search_index_raw: str | None = None
        self.ids: set[str] = set()
        self.duplicate_ids: list[str] = []
        self.links: list[HtmlLink] = []
        self.images: list[HtmlImage] = []
        self.cite_refs: list[CiteRef] = []
        self.page_ref_texts: list[str] = []
        self.main_count = 0
        self.header_count = 0
        self.footer_count = 0
        self.h1_in_main = 0
        self.h1_in_header = 0
        self.aside_in_p_count = 0
        self.time_in_prose_errors: list[str] = []
        self.canvas_errors: list[str] = []
        self.static_overlays: list[str] = []

        self._in_title = False
        self._title_buf: list[str] = []
        self._in_jsonld = False
        self._jsonld_buf: list[str] = []
        self._in_search_index = False
        self._search_index_buf: list[str] = []
        self._in_canvas = False
        self._canvas_buf: list[str] = []
        self._page_ref_depth = 0
        self._page_ref_buf: list[str] = []

    def handle_decl(self, decl: str) -> None:
        if decl.strip().lower().startswith("doctype html"):
            self.doctype_seen = True

    def _record_id_and_overlays(self, attrs: dict[str, str], classes: frozenset[str]) -> None:
        elem_id = attrs.get("id", "").strip()
        if elem_id:
            if elem_id in self.ids:
                self.duplicate_ids.append(elem_id)
            self.ids.add(elem_id)
        for cls in sorted(classes & STATIC_OVERLAY_CLASSES):
            self.static_overlays.append(cls)

    def _record_landmark(self, tag: str, attrs: dict[str, str]) -> None:
        if tag == "html":
            self.html_lang = attrs.get("lang", "").strip()
        elif tag == "main":
            self.main_count += 1
        elif tag == "header" and not any(t == "main" for t, _ in self.stack):
            self.header_count += 1
        elif tag == "footer" and not any(t == "main" for t, _ in self.stack):
            self.footer_count += 1
        elif tag == "h1":
            in_main = any(t == "main" for t, _ in self.stack)
            if in_main:
                self.h1_in_main += 1
            elif any(t == "header" for t, _ in self.stack):
                self.h1_in_header += 1

    def _record_extractor_trap(self, tag: str, attrs: dict[str, str]) -> None:
        if tag == "aside" and any(t == "p" for t, _ in self.stack):
            self.aside_in_p_count += 1
        elif tag == "time":
            for _, anc_classes in self.stack:
                bad = anc_classes & TIME_FORBIDDEN_CLASSES
                if bad:
                    self.time_in_prose_errors.append(f"<time> nested inside .{min(bad)}")
                    break
        elif tag == "canvas":
            self._in_canvas = True
            self._canvas_buf = []
            if attrs.get("aria-hidden", "").lower() != "true":
                self.canvas_errors.append('<canvas> missing aria-hidden="true"')

    def _record_meta(self, attrs: dict[str, str]) -> None:
        if "charset" in attrs:
            self.charset = attrs["charset"].strip().lower()
        name_l = attrs.get("name", "").lower().strip()
        prop_l = attrs.get("property", "").lower().strip()
        http_equiv = attrs.get("http-equiv", "").lower().strip()
        content = attrs.get("content", "").strip()

        if name_l == "viewport":
            self.viewport = content
        elif name_l == "description":
            self.meta_descriptions.append(content)
        elif name_l.startswith("citation_"):
            self.citation_metas.append(attrs.get("name", ""))
        elif name_l.startswith("twitter:"):
            self.twitter[name_l] = content

        if prop_l.startswith("og:"):
            self.og[prop_l] = content

        if http_equiv == "refresh":
            match = _REFRESH_URL_RE.search(content)
            if match:
                target = match.group(1).strip()
                self.refresh_targets.append(target)
                self.links.append(HtmlLink(tag="meta", attr="content", value=target))

    def _record_link_tag(self, attrs: dict[str, str]) -> None:
        rels = frozenset(attrs.get("rel", "").lower().split())
        href = attrs.get("href", "").strip()
        link_type = attrs.get("type", "").lower().strip()
        if not href:
            return
        if "canonical" in rels:
            self.canonicals.append(href)
        if "alternate" in rels and link_type == "text/markdown":
            self.md_alternates.append(href)
        if "alternate" in rels and link_type == "application/atom+xml":
            self.atom_alternates.append(href)
        if not (rels & {"canonical", "preconnect", "dns-prefetch"}):
            self.links.append(HtmlLink(tag="link", attr="href", value=href, rel=rels))

    def _record_anchor_tag(self, attrs: dict[str, str], classes: frozenset[str]) -> None:
        href = attrs.get("href", "").strip()
        rels = frozenset(attrs.get("rel", "").lower().split())
        is_virtual = bool(set(attrs.keys()) & VIRTUAL_FILTER_ATTRS) and href.startswith("#")
        if href:
            self.links.append(
                HtmlLink(
                    tag="a",
                    attr="href",
                    value=href,
                    is_virtual_filter=is_virtual,
                    target=attrs.get("target", "").strip(),
                    rel=rels,
                )
            )
        if "cite-ref" in classes:
            self.cite_refs.append(
                CiteRef(
                    href=href,
                    title=attrs.get("data-cite-title", "").strip(),
                    loc=attrs.get("data-cite-loc", "").strip(),
                    excerpt=attrs.get("data-cite-excerpt", "").strip(),
                )
            )

    def _record_media_tag(self, tag: str, attrs: dict[str, str], classes: frozenset[str]) -> None:
        src = attrs.get("src", "").strip()
        if src:
            self.links.append(HtmlLink(tag=tag, attr="src", value=src))
        srcset = attrs.get("srcset", "").strip()
        for entry in srcset.split(",") if srcset else ():
            parts = entry.strip().split()
            if parts:
                self.links.append(HtmlLink(tag=tag, attr="srcset", value=parts[0]))
        if tag == "img":
            self.images.append(
                HtmlImage(
                    src=src,
                    alt=attrs.get("alt"),
                    width=attrs.get("width", "").strip(),
                    height=attrs.get("height", "").strip(),
                    classes=classes,
                )
            )

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        classes = frozenset(attr_map.get("class", "").split())

        self._record_id_and_overlays(attr_map, classes)
        self._record_landmark(tag, attr_map)
        self._record_extractor_trap(tag, attr_map)

        if tag == "title":
            self._in_title = True
            self._title_buf = []
        elif tag == "meta":
            self._record_meta(attr_map)
        elif tag == "link":
            self._record_link_tag(attr_map)
        elif tag == "a":
            self._record_anchor_tag(attr_map, classes)
        elif tag in {"img", "script", "source", "iframe"}:
            self._record_media_tag(tag, attr_map, classes)

        if tag == "script":
            self._start_script_capture(attr_map)
        if "page-ref" in classes:
            self._page_ref_depth += 1
            if self._page_ref_depth == 1:
                self._page_ref_buf = []
        if tag not in VOID_HTML_TAGS:
            self.stack.append((tag, classes))

    def _start_script_capture(self, attr_map: dict[str, str]) -> None:
        script_type = attr_map.get("type", "").lower().strip()
        if script_type == "application/ld+json":
            self._in_jsonld = True
            self._jsonld_buf = []
        elif script_type == "application/json" and attr_map.get("id", "").strip() == "site-search-index":
            self._in_search_index = True
            self._search_index_buf = []

    def _pop_tag_stack(self, tag: str) -> None:
        for idx in range(len(self.stack) - 1, -1, -1):
            open_tag, open_classes = self.stack[idx]
            if open_tag != tag:
                continue
            if "page-ref" in open_classes and self._page_ref_depth > 0:
                self._page_ref_depth -= 1
                if self._page_ref_depth == 0:
                    self.page_ref_texts.append("".join(self._page_ref_buf).strip())
            del self.stack[idx:]
            break

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "title" and self._in_title:
            self._in_title = False
            self.titles.append("".join(self._title_buf).strip())
        elif tag == "script" and self._in_jsonld:
            self._in_jsonld = False
            self.jsonld_blocks.append("".join(self._jsonld_buf).strip())
        elif tag == "script" and self._in_search_index:
            self._in_search_index = False
            self.search_index_raw = "".join(self._search_index_buf).strip()
        elif tag == "canvas" and self._in_canvas:
            self._in_canvas = False
            inner = "".join(self._canvas_buf).strip()
            if inner:
                self.canvas_errors.append(f"<canvas> has non-empty inner text: {inner[:40]!r}")
        self._pop_tag_stack(tag)

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_buf.append(data)
        if self._in_jsonld:
            self._jsonld_buf.append(data)
        if self._in_search_index:
            self._search_index_buf.append(data)
        if self._in_canvas:
            self._canvas_buf.append(data)
        if self._page_ref_depth > 0:
            self._page_ref_buf.append(data)

    def to_snapshot(self, rel_path: str, abs_path: Path) -> PageSnapshot:
        return PageSnapshot(
            rel_path=rel_path,
            abs_path=abs_path,
            doctype_seen=self.doctype_seen,
            html_lang=self.html_lang,
            charset=self.charset,
            viewport=self.viewport,
            titles=tuple(self.titles),
            meta_descriptions=tuple(self.meta_descriptions),
            canonicals=tuple(self.canonicals),
            og=dict(self.og),
            twitter=dict(self.twitter),
            citation_metas=tuple(self.citation_metas),
            md_alternates=tuple(self.md_alternates),
            atom_alternates=tuple(self.atom_alternates),
            refresh_targets=tuple(self.refresh_targets),
            jsonld_blocks=tuple(self.jsonld_blocks),
            search_index_raw=self.search_index_raw,
            ids=frozenset(self.ids),
            duplicate_ids=tuple(self.duplicate_ids),
            links=tuple(self.links),
            images=tuple(self.images),
            cite_refs=tuple(self.cite_refs),
            page_ref_texts=tuple(self.page_ref_texts),
            main_count=self.main_count,
            header_count=self.header_count,
            footer_count=self.footer_count,
            h1_in_main=self.h1_in_main,
            h1_in_header=self.h1_in_header,
            aside_in_p_count=self.aside_in_p_count,
            time_in_prose_errors=tuple(self.time_in_prose_errors),
            canvas_errors=tuple(self.canvas_errors),
            static_overlays=tuple(self.static_overlays),
        )


def parse_html_page(site_dir: Path, html_path: Path) -> PageSnapshot:
    inspector = SiteHtmlInspector()
    inspector.feed(html_path.read_text(encoding="utf-8", errors="ignore"))
    inspector.close()
    rel = html_path.resolve().relative_to(site_dir.resolve()).as_posix()
    return inspector.to_snapshot(rel, html_path.resolve())


def build_jekyll_site(repo_root: Path, dest_dir: Path) -> BuildArtifact:
    """Build the Jekyll site offline into an isolated destination directory."""
    mise_bin = shutil.which("mise")
    cmd = [mise_bin, "exec", "--", "bundle", "exec", "jekyll"] if mise_bin else ["bundle", "exec", "jekyll"]
    cmd.extend(["build", "--destination", str(dest_dir), "--disable-disk-cache"])
    env = {**os.environ, "JEKYLL_ENV": "production"}

    proc = subprocess.run(cmd, cwd=repo_root, env=env, capture_output=True, text=True, check=False)
    assert proc.returncode == 0, (
        f"Offline jekyll build failed (exit {proc.returncode}):\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
    return BuildArtifact(site_dir=dest_dir.resolve(), stdout=proc.stdout, stderr=proc.stderr)


def is_external_or_ignored_ref(url: str) -> bool:
    return url == "" or url.lower().startswith(IGNORED_REF_SCHEMES)


def resolve_internal_target(site_dir: Path, current_page: Path, raw_ref: str) -> tuple[Path | None, str]:
    """Resolve an internal href/src to a path strictly inside site_dir plus optional #fragment."""
    parsed = urllib.parse.urlsplit(raw_ref)
    fragment = urllib.parse.unquote(parsed.fragment)
    raw_path = urllib.parse.unquote(parsed.path)

    if not raw_path:
        return current_page.resolve(), fragment

    site_root = site_dir.resolve()
    candidate = (
        (site_root / raw_path.lstrip("/")).resolve()
        if raw_path.startswith("/")
        else (current_page.parent / raw_path).resolve()
    )

    try:
        candidate.relative_to(site_root)
    except ValueError:
        return None, fragment

    if (
        candidate.is_dir()
        or (raw_path.endswith("/") and not candidate.exists())
        or (not candidate.exists() and (candidate / "index.html").is_file())
    ):
        candidate = candidate / "index.html"

    return candidate, fragment


def resolve_same_origin_url(site_dir: Path, raw_url: str) -> tuple[Path | None, str]:
    """Resolve an absolute https://adamtrnguyen.github.io/... URL against built site_dir."""
    parsed = urllib.parse.urlsplit(raw_url)
    path = parsed.path or "/"
    ref = f"{path}#{parsed.fragment}" if parsed.fragment else path
    return resolve_internal_target(site_dir, site_dir / "index.html", ref)


def extract_js_relative_imports(js_text: str) -> list[str]:
    return [m.group(1) for m in _JS_IMPORT_RE.finditer(js_text) if m.group(1).startswith(".")]


def extract_css_urls(css_text: str) -> list[str]:
    return [m.group(1) for m in _CSS_URL_RE.finditer(css_text) if not m.group(1).lower().startswith("data:")]


def parse_png_dimensions(png_path: Path) -> tuple[int, int]:
    raw = png_path.read_bytes()
    if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n" or raw[12:16] != b"IHDR":
        msg = f"{png_path} is not a valid PNG file"
        raise ValueError(msg)
    width, height = struct.unpack(">II", raw[16:24])
    return int(width), int(height)


_JPEG_SOF_MARKERS = frozenset({0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF})


def _next_jpeg_marker(raw: bytes, pos: int) -> tuple[int | None, int]:
    while pos < len(raw) and raw[pos] != 0xFF:
        pos += 1
    while pos < len(raw) and raw[pos] == 0xFF:
        pos += 1
    if pos >= len(raw):
        return None, pos
    return raw[pos], pos + 1


def parse_jpeg_dimensions(jpeg_path: Path) -> tuple[int, int]:
    raw = jpeg_path.read_bytes()
    if len(raw) < 4 or raw[:2] != b"\xff\xd8":
        msg = f"{jpeg_path} is not a valid JPEG file"
        raise ValueError(msg)
    pos = 2
    while pos + 4 <= len(raw):
        marker, pos = _next_jpeg_marker(raw, pos)
        if marker is None:
            break
        if marker in {0xD8, 0xD9, 0x01} or 0xD0 <= marker <= 0xD7:
            continue
        if pos + 2 > len(raw):
            break
        seg_len = struct.unpack(">H", raw[pos : pos + 2])[0]
        if marker in _JPEG_SOF_MARKERS and pos + 7 <= len(raw):
            height, width = struct.unpack(">HH", raw[pos + 3 : pos + 7])
            return int(width), int(height)
        pos += seg_len
    msg = f"{jpeg_path} missing JPEG SOF dimension header"
    raise ValueError(msg)


def write_minimal_valid_site(root: Path) -> tuple[Path, Path]:
    """Create a minimal valid synthetic source repo and built _site for fault-injection tests."""
    repo = root / "repo"
    site = repo / "_site"

    for rel_dir in (
        "_data",
        "_notes",
        "_plugins",
        "_sass",
        "assets/css",
        "assets/img",
        "assets/js",
        "assets/pdf",
        "_site/assets/css",
        "_site/assets/img",
        "_site/assets/js",
        "_site/assets/pdf",
        "_site/library",
        "_site/notes/sample-note",
    ):
        (repo / rel_dir).mkdir(parents=True, exist_ok=True)

    (repo / "_config.yml").write_text("title: Adam Nguyen\nurl: https://adamtrnguyen.github.io\n", encoding="utf-8")
    (repo / "_data/socials.yml").write_text(
        "email: adamtruongnguyen@gmail.com\nscholar_userid: YHndY6MAAAAJ\ngithub_username: adamtrnguyen\n",
        encoding="utf-8",
    )
    (repo / "_data/publications.yml").write_text(
        "- id: p1\n"
        "  title: Sample Paper\n"
        "  url: https://arxiv.org/abs/2501.00001\n"
        "  authors: [Adam Nguyen]\n"
        "  year: 2026\n"
        "  cite_title: Sample Paper\n"
        "  cite_loc: EMNLP 2026\n"
        "  cite_excerpt: Sample excerpt.\n",
        encoding="utf-8",
    )
    (repo / "_data/projects.yml").write_text(
        "- id: proj1\n  title: PageGround\n  category: benchmarks\n",
        encoding="utf-8",
    )
    (repo / "_data/library.yml").write_text(
        "shelves:\n"
        "  - id: s1\n    items:\n      - title: Book A\n        page_ref: '(p. 1)'\n"
        "  - id: s2\n    items:\n      - title: Book B\n        page_ref: '(p. 2)'\n"
        "  - id: s3\n    items:\n      - title: Book C\n        page_ref: '(p. 3)'\n",
        encoding="utf-8",
    )
    (repo / "_data/news.yml").write_text("- date: '2026-01-01'\n  html: Update.\n", encoding="utf-8")
    (repo / "_data/cv.yml").write_text(
        "cv:\n  name: Adam Nguyen\n  sections:\n    Education:\n      - institution: UMD\n",
        encoding="utf-8",
    )
    (repo / "_notes/sample-note.md").write_text(
        "---\n"
        "title: Sample Note\n"
        "date: 2026-10-01\n"
        "kind: deep-dive\n"
        "repro_stamp: 'kind: Deep Dive; hardware: CPU'\n"
        "summary: Short summary.\n"
        "---\n\n"
        "## Overview\n\nBody.\n\n## What failed first\n\nInitial attempt.\n",
        encoding="utf-8",
    )
    (repo / "_sass/tokens.scss").write_text(":root { --color-ink: #100F0F; }\n", encoding="utf-8")
    (repo / "_sass/base.scss").write_text("body { color: var(--color-ink); }\n", encoding="utf-8")
    (repo / "assets/css/main.scss").write_text('---\n---\n@use "tokens";\n@use "base";\n', encoding="utf-8")
    (repo / "assets/js/site.js").write_text("(() => true)();\n", encoding="utf-8")
    resume_file = repo / "assets/pdf/Adam_Nguyen_Resume.pdf"
    resume_file.write_bytes(b"%PDF-1.7\n% minimal synthetic pdf\n%%EOF\n")
    resume_file.chmod(0o644)
    (repo / "assets/img/prof_pic.jpg").write_bytes(b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\xff\xd9")
    og_png = (
        b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 1200, 630) + b"\x08\x02\x00\x00\x00"
    )
    (repo / "assets/img/og-card.png").write_bytes(og_png)
    (repo / GSC_FILENAME).write_text(f"google-site-verification: {GSC_FILENAME}\n", encoding="utf-8")

    # Mirror required assets into _site/
    (site / "assets/pdf/Adam_Nguyen_Resume.pdf").write_bytes(resume_file.read_bytes())
    (site / "assets/img/prof_pic.jpg").write_bytes((repo / "assets/img/prof_pic.jpg").read_bytes())
    (site / "assets/img/og-card.png").write_bytes(og_png)
    (site / "assets/js/site.js").write_text("(() => true)();\n", encoding="utf-8")
    (site / "assets/css/main.css").write_text(
        ":root { --color-ink: #100F0F; }\n"
        "body { color: var(--color-ink); }\n"
        "@media print { canvas { display: none; } }\n"
        "@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }\n",
        encoding="utf-8",
    )
    (site / GSC_FILENAME).write_text(f"google-site-verification: {GSC_FILENAME}\n", encoding="utf-8")

    index_html = (
        "<!DOCTYPE html><html lang='en'><head>"
        "<meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        "<title>Adam Nguyen</title>"
        "<meta name='description' content='Home description.'>"
        "<link rel='canonical' href='https://adamtrnguyen.github.io/'>"
        "<meta property='og:image' content='https://adamtrnguyen.github.io/assets/img/og-card.png'>"
        "<link rel='alternate' type='text/markdown' href='/index.md'>"
        "<link rel='stylesheet' href='/assets/css/main.css'>"
        "<script type='application/ld+json'>{"
        '"@context":"https://schema.org","@graph":['
        '{"@type":"WebSite","@id":"https://adamtrnguyen.github.io/#website","name":"Adam Nguyen"},'
        '{"@type":"ProfilePage","mainEntity":{"@id":"https://adamtrnguyen.github.io/#person"} },'
        '{"@type":"Person","@id":"https://adamtrnguyen.github.io/#person","sameAs":["https://scholar.google.com/citations?user=YHndY6MAAAAJ"]}'
        "]}</script></head><body><main>"
        "<h1 id='top'>Adam Nguyen</h1>"
        "<img src='/assets/img/prof_pic.jpg' alt='Adam Nguyen' width='180' height='180'>"
        "<a href='/assets/pdf/Adam_Nguyen_Resume.pdf'>Resume</a>"
        "<a href='/library/#shelf-desk'>Library</a>"
        "<a href='/notes/sample-note/'>Note</a>"
        "<a class='cite-ref' href='https://arxiv.org/abs/2501.00001' "
        "data-cite-title='Sample Paper' data-cite-loc='EMNLP 2026' data-cite-excerpt='Sample excerpt.'>Paper</a>"
        "</main><script src='/assets/js/site.js'></script></body></html>"
    )
    library_html = (
        "<!DOCTYPE html><html lang='en'><head>"
        "<meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        "<title>Library | Adam Nguyen</title>"
        "<meta name='description' content='Library description.'>"
        "<link rel='canonical' href='https://adamtrnguyen.github.io/library/'>"
        "<meta property='og:image' content='https://adamtrnguyen.github.io/assets/img/og-card.png'>"
        "<link rel='alternate' type='text/markdown' href='/library.md'>"
        '<script type=\'application/ld+json\'>{"@context":"https://schema.org","@type":"WebPage"}</script>'
        "</head><body><main><section id='shelf-desk'><h1>Library</h1>"
        "<span class='page-ref'>(ch. 1, p. 1)</span></section></main></body></html>"
    )
    note_html = (
        "<!DOCTYPE html><html lang='en'><head>"
        "<meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        "<title>Sample Note | Adam Nguyen</title>"
        "<meta name='description' content='Sample note description.'>"
        "<link rel='canonical' href='https://adamtrnguyen.github.io/notes/sample-note/'>"
        "<meta property='og:image' content='https://adamtrnguyen.github.io/assets/img/og-card.png'>"
        "<link rel='alternate' type='text/markdown' href='/notes/sample-note.md'>"
        "<script type='application/ld+json'>{"
        '"@context":"https://schema.org","@type":"TechArticle",'
        '"author":{"@type":"Person","@id":"https://adamtrnguyen.github.io/#person"} '
        "}</script></head><body><main><h1>Sample Note</h1></main></body></html>"
    )

    (site / "index.html").write_text(index_html, encoding="utf-8")
    (site / "library/index.html").write_text(library_html, encoding="utf-8")
    (site / "notes/sample-note/index.html").write_text(note_html, encoding="utf-8")
    (site / "index.md").write_text("# Adam Nguyen\n\nHome mirror.\n", encoding="utf-8")
    (site / "library.md").write_text("# Library\n\nLibrary mirror.\n", encoding="utf-8")
    (site / "notes/sample-note.md").write_text("# Sample Note\n\nNote mirror.\n", encoding="utf-8")
    (site / "robots.txt").write_text(
        "User-agent: *\nAllow: /\n\nSitemap: https://adamtrnguyen.github.io/sitemap.xml\n",
        encoding="utf-8",
    )
    (site / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        "<url><loc>https://adamtrnguyen.github.io/</loc></url>"
        "<url><loc>https://adamtrnguyen.github.io/library/</loc></url>"
        "<url><loc>https://adamtrnguyen.github.io/notes/sample-note/</loc></url>"
        "</urlset>\n",
        encoding="utf-8",
    )
    (site / "feed.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>'
        '<feed xmlns="http://www.w3.org/2005/Atom">'
        "<title>Adam Nguyen</title><id>https://adamtrnguyen.github.io/feed.xml</id>"
        "<entry><title>Sample Note</title>"
        "<id>https://adamtrnguyen.github.io/notes/sample-note/</id></entry>"
        "</feed>\n",
        encoding="utf-8",
    )
    (site / "llms.txt").write_text(
        "# Adam Nguyen\n\n> Summary line.\n\n## Core Pages\n\n- [Home](https://adamtrnguyen.github.io/index.md)\n",
        encoding="utf-8",
    )
    (site / "llms-full.txt").write_text(
        "# Adam Nguyen — Full Site Context\n\n" + ("Grounded systems context. " * 12) + "\n",
        encoding="utf-8",
    )

    return repo, site
