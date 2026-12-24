#!/usr/bin/env python3
"""V1 site verification gate for adamtrnguyen.github.io.

Zero third-party Python dependencies required (uses stdlib; leverages PyYAML,
Ruby Psych, pdftotext, pypdf, node, and Hallmark sloplint automatically when
available).

Works in both modes:
  - Source-only:  python3 scripts/verify_site.py --source-only
  - Built _site:  python3 scripts/verify_site.py --site-dir _site
  - Auto-detect:  python3 scripts/verify_site.py  (checks _site/ if present)
"""

from __future__ import annotations

import argparse
import html.parser
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import xml.etree.ElementTree as ET
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Constants & Policy Definitions
# ---------------------------------------------------------------------------

EXPECTED_SCHOLAR_ID = "YHndY6MAAAAJ"
GSC_FILENAME = "googleb87804ec9eda6378.html"
RESUME_REL_PATH = Path("assets/pdf/Adam_Nguyen_Resume.pdf")
PORTRAIT_REL_PATH = Path("assets/img/prof_pic.jpg")
HALLMARK_SLOPLINT = Path.home() / ".claude/skills/hallmark/scripts/sloplint.mjs"
MISE_NODE_FALLBACK = Path.home() / ".local/share/mise/installs/node/26.13.1/bin/node"

# Construct personal phone patterns dynamically so the script never embeds the raw digits.
_PHONE_PARTS = ("636", "236", "0739")
_PHONE_RE = re.compile(
    r"(?<!\d)\(?"
    + _PHONE_PARTS[0]
    + r"\)?[\s.\-]?"
    + _PHONE_PARTS[1]
    + r"[\s.\-]?"
    + _PHONE_PARTS[2]
    + r"(?!\d)"
)

# (label, compiled_pattern)
BANNED_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Furong Huang", re.compile(r"Furong\s+Huang", re.IGNORECASE)),
    ("Albert Einstein", re.compile(r"Albert\s+Einstein", re.IGNORECASE)),
    ("einstein", re.compile(r"einstein", re.IGNORECASE)),
    ("Podolsky", re.compile(r"Podolsky", re.IGNORECASE)),
    ("al-folio", re.compile(r"al-folio", re.IGNORECASE)),
    ("medium.com/@al-folio", re.compile(r"medium\.com/@al-folio", re.IGNORECASE)),
    ("github.com/adamtrnguyen/slurp", re.compile(r"github\.com/adamtrnguyen/slurp", re.IGNORECASE)),
    ("github.com/adamtrnguyen/omni-rag", re.compile(r"github\.com/adamtrnguyen/omni-rag", re.IGNORECASE)),
    ("localhost:4400", re.compile(r"localhost:4400", re.IGNORECASE)),
    ("data-hub-link", re.compile(r"data-hub-link", re.IGNORECASE)),
    ("ambient-backdrop.js", re.compile(r"ambient-backdrop\.js", re.IGNORECASE)),
    ("Open to Fall", re.compile(r"Open\s+to\s+Fall", re.IGNORECASE)),
    ("PolyScribe", re.compile(r"PolyScribe", re.IGNORECASE)),
    # Case-sensitive whole-word match so HTML <th scope="col"> / _config.yml scope: never false-fails.
    ("SCOPE", re.compile(r"\bSCOPE\b")),
]

PRIVATE_SITE_LEAKS: tuple[str, ...] = (
    ".claude",
    ".agents",
    ".impeccable.md",
    "CLAUDE.md",
    "AGENTS.md",
    "CLAUDE.local.md",
    "scripts",
    "justfile",
    ".mise.toml",
    "requirements.txt",
    "Gemfile",
    "Gemfile.lock",
    "README.md",
    ".bundle",
    "vendor",
    "node_modules",
    "assets/json/resume.json",
    "_data",
    "_notes",
    "_layouts",
    "_includes",
    "_plugins",
    "_sass",
)

# Source paths that intentionally document repo policies/tooling and are excluded from _site/.
NON_PUBLISHED_SOURCE_ROOTS = {
    ".git",
    "_site",
    ".jekyll-cache",
    ".sass-cache",
    ".bundle",
    "vendor",
    "node_modules",
    ".claude",
    ".agents",
    ".impeccable.md",
    "CLAUDE.md",
    "AGENTS.md",
    "CLAUDE.local.md",
    "README.md",
    "scripts",
    "justfile",
    ".mise.toml",
    "Gemfile",
    "Gemfile.lock",
    "LICENSE",
}

TEXT_EXTENSIONS = {
    ".html",
    ".htm",
    ".md",
    ".markdown",
    ".txt",
    ".xml",
    ".yml",
    ".yaml",
    ".json",
    ".scss",
    ".css",
    ".js",
    ".mjs",
    ".rb",
    ".svg",
    ".toml",
}

VOID_HTML_TAGS = {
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

VIRTUAL_FILTER_ATTRS = {
    "data-project-filter",
    "data-pub-venue",
    "data-library-filter",
    "data-note-filter",
}

TIME_FORBIDDEN_CLASSES = {"cv-entry", "news-item", "pub-item"}


# ---------------------------------------------------------------------------
# Reporting Utilities
# ---------------------------------------------------------------------------


@dataclass
class CheckResult:
    gate: str
    status: str  # PASS, FAIL, WARN, SKIP
    detail: str
    errors: list[str] = field(default_factory=list)


class Reporter:
    def __init__(self, use_color: bool) -> None:
        self.use_color = use_color
        self.results: list[CheckResult] = []

    def _paint(self, text: str, code: str) -> str:
        if not self.use_color:
            return text
        return f"\033[{code}m{text}\033[0m"

    def add(self, gate: str, status: str, detail: str, errors: list[str] | None = None) -> None:
        self.results.append(CheckResult(gate=gate, status=status, detail=detail, errors=errors or []))

    def passed(self, gate: str, detail: str) -> None:
        self.add(gate, "PASS", detail)

    def failed(self, gate: str, detail: str, errors: list[str]) -> None:
        self.add(gate, "FAIL", detail, errors)

    def warned(self, gate: str, detail: str, notes: list[str] | None = None) -> None:
        self.add(gate, "WARN", detail, notes or [])

    def skipped(self, gate: str, detail: str) -> None:
        self.add(gate, "SKIP", detail)

    def has_failures(self) -> bool:
        return any(r.status == "FAIL" for r in self.results)

    def render(self) -> None:
        colors = {"PASS": "32", "FAIL": "31", "WARN": "33", "SKIP": "36"}
        for res in self.results:
            badge = self._paint(f"[{res.status:4s}]", colors.get(res.status, "0"))
            print(f"{badge} {res.gate}: {res.detail}")
            for err in res.errors[:25]:
                print(f"       - {err}")
            if len(res.errors) > 25:
                print(f"       - ... and {len(res.errors) - 25} more")

        counts = {k: sum(1 for r in self.results if r.status == k) for k in ("PASS", "FAIL", "WARN", "SKIP")}
        summary = (
            f"\nSummary: {counts['PASS']} PASS, {counts['FAIL']} FAIL, "
            f"{counts['WARN']} WARN, {counts['SKIP']} SKIP"
        )
        print(self._paint(summary, "31;1" if counts["FAIL"] else "32;1"))


# ---------------------------------------------------------------------------
# Tool Discovery & Zero-Dep YAML / PDF Helpers
# ---------------------------------------------------------------------------


def find_node() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    if MISE_NODE_FALLBACK.is_file():
        return str(MISE_NODE_FALLBACK)
    return None


def _parse_yaml_with_ruby(paths: list[Path]) -> tuple[dict[Path, Any], dict[Path, str]]:
    """Parse multiple YAML files in a single Ruby Psych invocation (Ruby 2.6+ & 3.x)."""
    ruby_bin = shutil.which("ruby")
    if not ruby_bin or not paths:
        return {}, {}

    ruby_script = r"""
require 'yaml'
require 'json'
require 'date'
out = {}
errs = {}
ARGV.each do |p|
  begin
    raw = File.read(p, encoding: 'UTF-8')
    data = begin
      YAML.safe_load(raw, permitted_classes: [Date, Time], aliases: true)
    rescue ArgumentError
      YAML.safe_load(raw, [Date, Time], [], true)
    end
    out[p] = data
  rescue Exception => e
    errs[p] = "#{e.class}: #{e.message}"
  end
end
puts JSON.generate({ "ok" => out, "err" => errs })
"""
    proc = subprocess.run(
        [ruby_bin, "-e", ruby_script, *[str(p) for p in paths]],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        return {}, {}
    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return {}, {}

    parsed = {Path(k): v for k, v in payload.get("ok", {}).items()}
    errors = {Path(k): str(v) for k, v in payload.get("err", {}).items()}
    return parsed, errors


def _fallback_parse_frontmatter(raw_yaml: str) -> tuple[dict[str, Any], list[str]]:
    """Minimal stdlib YAML frontmatter parser used only when neither PyYAML nor Ruby is present."""
    data: dict[str, Any] = {}
    errors: list[str] = []
    lines = raw_yaml.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if "\t" in line:
            errors.append(f"tab indentation on frontmatter line {i + 1}")
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            i += 1
            continue
        match = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if not match:
            i += 1
            continue
        key, val = match.group(1), match.group(2).strip()
        if val in (">", ">-", "|", "|-"):
            block: list[str] = []
            i += 1
            while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
                block.append(lines[i].strip())
                i += 1
            data[key] = " ".join(part for part in block if part)
            continue
        if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
            val = val[1:-1]
        data[key] = val
        i += 1
    return data, errors


def _fallback_sanity_check_yaml(path: Path) -> tuple[bool, str | None]:
    """Pure-Python syntax sanity check when neither PyYAML nor Ruby is available."""
    try:
        text = path.read_text(encoding="utf-8")
    except Exception as exc:
        return False, f"cannot read UTF-8: {exc}"
    if not text.strip():
        return False, "empty YAML file"
    for lineno, line in enumerate(text.splitlines(), start=1):
        if re.match(r"^\s*\t", line):
            return False, f"tab indentation at line {lineno}"
    return True, None


def load_yaml_files(paths: list[Path]) -> tuple[dict[Path, Any], dict[Path, str], str]:
    """Load YAML files via PyYAML -> Ruby Psych -> stdlib fallback."""
    existing = [p for p in paths if p.is_file()]
    if not existing:
        return {}, {}, "none"

    try:
        import yaml  # type: ignore[import-not-found]

        parsed: dict[Path, Any] = {}
        errors: dict[Path, str] = {}
        for path in existing:
            try:
                parsed[path] = yaml.safe_load(path.read_text(encoding="utf-8"))
            except Exception as exc:
                errors[path] = str(exc)
        return parsed, errors, "pyyaml"
    except ImportError:
        pass

    ruby_parsed, ruby_errors = _parse_yaml_with_ruby(existing)
    if ruby_parsed or ruby_errors:
        return ruby_parsed, ruby_errors, "ruby-psych"

    parsed = {}
    errors = {}
    for path in existing:
        ok, err = _fallback_sanity_check_yaml(path)
        if ok:
            parsed[path] = None
        else:
            errors[path] = err or "YAML sanity check failed"
    return parsed, errors, "stdlib-fallback"


def parse_yaml_string(raw_yaml: str) -> tuple[Any, str | None]:
    """Parse a YAML string (used for Markdown frontmatter)."""
    try:
        import yaml  # type: ignore[import-not-found]

        return yaml.safe_load(raw_yaml), None
    except ImportError:
        pass
    except Exception as exc:
        return None, str(exc)

    ruby_bin = shutil.which("ruby")
    if ruby_bin:
        ruby_script = r"""
require 'yaml'
require 'json'
require 'date'
raw = STDIN.read
data = begin
  YAML.safe_load(raw, permitted_classes: [Date, Time], aliases: true)
rescue ArgumentError
  YAML.safe_load(raw, [Date, Time], [], true)
end
puts JSON.generate(data)
"""
        proc = subprocess.run(
            [ruby_bin, "-e", ruby_script],
            input=raw_yaml,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            try:
                return json.loads(proc.stdout), None
            except json.JSONDecodeError as exc:
                return None, f"ruby YAML JSON decode error: {exc}"
        return None, (proc.stderr.strip() or "ruby YAML parse error")

    data, errs = _fallback_parse_frontmatter(raw_yaml)
    if errs:
        return None, "; ".join(errs)
    return data, None


def extract_pdf_text(pdf_path: Path) -> tuple[str, str]:
    """Extract searchable text from PDF via pdftotext -> pypdf -> stdlib stream scan."""
    pdftotext = shutil.which("pdftotext")
    if pdftotext:
        proc = subprocess.run(
            [pdftotext, str(pdf_path), "-"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout, "pdftotext"

    try:
        import pypdf  # type: ignore[import-not-found]

        reader = pypdf.PdfReader(str(pdf_path))
        chunks = [page.extract_text() or "" for page in reader.pages]
        return "\n".join(chunks), "pypdf"
    except Exception:
        pass

    raw = pdf_path.read_bytes()
    parts: list[str] = [raw.decode("latin-1", errors="ignore")]
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw, re.DOTALL):
        blob = match.group(1)
        for wbits in (zlib.MAX_WBITS, -zlib.MAX_WBITS):
            try:
                decompressed = zlib.decompress(blob, wbits)
                parts.append(decompressed.decode("latin-1", errors="ignore"))
                break
            except zlib.error:
                continue
    return "\n".join(parts), "stdlib-stream-scan"


# ---------------------------------------------------------------------------
# Gate 1: Data, Frontmatter & Ruby Plugin Gate
# ---------------------------------------------------------------------------


def check_data_and_frontmatter(repo_root: Path, reporter: Reporter) -> None:
    yaml_targets = [
        repo_root / "_config.yml",
        repo_root / "_data/socials.yml",
        repo_root / "_data/publications.yml",
        repo_root / "_data/projects.yml",
        repo_root / "_data/library.yml",
        repo_root / "_data/news.yml",
        repo_root / "_data/cv.yml",
    ]
    present = [p for p in yaml_targets if p.is_file()]
    if not present:
        reporter.failed("Data YAML", "No expected YAML files found", ["Missing _config.yml and _data/*.yml"])
    else:
        parsed, parse_errs, backend = load_yaml_files(present)
        errors: list[str] = [f"{p.relative_to(repo_root)}: {err}" for p, err in parse_errs.items()]

        # Semantic checks when structured data was parsed
        socials = parsed.get(repo_root / "_data/socials.yml")
        if isinstance(socials, dict):
            if socials.get("scholar_userid") != EXPECTED_SCHOLAR_ID:
                errors.append(
                    f"_data/socials.yml: scholar_userid expected '{EXPECTED_SCHOLAR_ID}', got {socials.get('scholar_userid')!r}"
                )
            if not socials.get("email"):
                errors.append("_data/socials.yml: missing email")

        pubs = parsed.get(repo_root / "_data/publications.yml")
        if pubs is not None:
            if not isinstance(pubs, list) or not pubs:
                errors.append("_data/publications.yml: must be a non-empty list")
            else:
                for idx, pub in enumerate(pubs):
                    if not isinstance(pub, dict):
                        errors.append(f"_data/publications.yml[{idx}]: entry must be a mapping")
                        continue
                    for req in ("id", "title", "url", "authors", "year", "cite_title", "cite_loc", "cite_excerpt"):
                        if not pub.get(req):
                            errors.append(f"_data/publications.yml[{idx}] ({pub.get('id', '?')}): missing '{req}'")

        projects = parsed.get(repo_root / "_data/projects.yml")
        if projects is not None:
            if not isinstance(projects, list) or not projects:
                errors.append("_data/projects.yml: must be a non-empty list")
            else:
                for idx, proj in enumerate(projects):
                    if not isinstance(proj, dict):
                        errors.append(f"_data/projects.yml[{idx}]: entry must be a mapping")
                        continue
                    for req in ("id", "title", "category"):
                        if not proj.get(req):
                            errors.append(f"_data/projects.yml[{idx}]: missing '{req}'")

        library = parsed.get(repo_root / "_data/library.yml")
        if library is not None:
            shelves = library.get("shelves") if isinstance(library, dict) else None
            if not isinstance(shelves, list) or len(shelves) < 3:
                errors.append("_data/library.yml: expected >= 3 shelves under 'shelves'")
            else:
                for shelf in shelves:
                    items = shelf.get("items") if isinstance(shelf, dict) else None
                    if not isinstance(items, list) or not items:
                        errors.append(f"_data/library.yml: shelf {shelf.get('id', '?')!r} has no items")
                        continue
                    for item in items:
                        if not item.get("title") or not item.get("page_ref"):
                            errors.append(
                                f"_data/library.yml: item {item.get('title', '?')!r} missing title or page_ref"
                            )

        news = parsed.get(repo_root / "_data/news.yml")
        if news is not None and (not isinstance(news, list) or not news):
            errors.append("_data/news.yml: must be a non-empty list")

        cv = parsed.get(repo_root / "_data/cv.yml")
        if cv is not None:
            cv_inner = cv.get("cv") if isinstance(cv, dict) else None
            if not isinstance(cv_inner, dict) or not cv_inner.get("name") or not cv_inner.get("sections"):
                errors.append("_data/cv.yml: missing 'cv.name' or 'cv.sections'")

        if errors:
            reporter.failed("Data YAML", f"Validation failed ({backend})", errors)
        else:
            reporter.passed("Data YAML", f"{len(present)} YAML files valid ({backend})")

    # _notes/*.md frontmatter & structural invariants
    notes_dir = repo_root / "_notes"
    note_files = sorted(notes_dir.glob("*.md")) if notes_dir.is_dir() else []
    if not note_files:
        reporter.failed("Notes Frontmatter", "No markdown files found in _notes/", ["Expected _notes/*.md"])
    else:
        note_errors: list[str] = []
        for note_path in note_files:
            rel = str(note_path.relative_to(repo_root))
            raw = note_path.read_text(encoding="utf-8")
            fm_match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", raw, re.DOTALL)
            if not fm_match:
                note_errors.append(f"{rel}: missing YAML frontmatter delimited by ---")
                continue
            fm_raw, body = fm_match.group(1), fm_match.group(2)
            fm_data, fm_err = parse_yaml_string(fm_raw)
            if fm_err or not isinstance(fm_data, dict):
                note_errors.append(f"{rel}: invalid frontmatter ({fm_err or 'not a mapping'})")
                continue

            for key in ("title", "date", "kind", "repro_stamp", "summary"):
                val = fm_data.get(key)
                if val is None or (isinstance(val, str) and not val.strip()):
                    note_errors.append(f"{rel}: missing required frontmatter key '{key}'")

            kind = str(fm_data.get("kind", "")).strip()
            if kind and kind not in {"deep-dive", "til"}:
                note_errors.append(f"{rel}: kind={kind!r} must be 'deep-dive' or 'til'")

            repro_stamp = str(fm_data.get("repro_stamp", ""))
            if "·" in repro_stamp:
                note_errors.append(f"{rel}: repro_stamp must use semicolons, not middle dot '·'")

            has_failed_first = bool(
                re.search(r"^\s*##\s+What failed first\s*$", body, re.MULTILINE | re.IGNORECASE)
                or re.search(r"<h2\b[^>]*>\s*What failed first\s*</h2>", body, re.IGNORECASE)
            )
            if not has_failed_first:
                note_errors.append(f"{rel}: missing '## What failed first' (or <h2>What failed first</h2>) section")

        if note_errors:
            reporter.failed("Notes Frontmatter", f"{len(note_errors)} issue(s) across {len(note_files)} notes", note_errors)
        else:
            reporter.passed("Notes Frontmatter", f"{len(note_files)} note(s) verified (frontmatter + What failed first)")

    # Ruby plugins syntax check
    plugins_dir = repo_root / "_plugins"
    rb_files = sorted(plugins_dir.glob("*.rb")) if plugins_dir.is_dir() else []
    if rb_files:
        ruby_bin = shutil.which("ruby")
        if not ruby_bin:
            reporter.skipped("Ruby Plugins", "ruby not found on PATH")
        else:
            rb_errs: list[str] = []
            for rb in rb_files:
                proc = subprocess.run([ruby_bin, "-c", str(rb)], capture_output=True, text=True, check=False)
                if proc.returncode != 0:
                    rb_errs.append(f"{rb.relative_to(repo_root)}: {(proc.stderr or proc.stdout).strip()}")
            if rb_errs:
                reporter.failed("Ruby Plugins", "Syntax error in _plugins/*.rb", rb_errs)
            else:
                reporter.passed("Ruby Plugins", f"{len(rb_files)} plugin(s) passed ruby -c")


# ---------------------------------------------------------------------------
# Gate 2: Profile, Asset & Leak Gate (Source + Built _site + PDF)
# ---------------------------------------------------------------------------


def _iter_source_files(repo_root: Path, include_governance: bool) -> list[Path]:
    files: list[Path] = []
    for root, dirs, filenames in os.walk(repo_root):
        rel_root = Path(root).relative_to(repo_root)
        # Prune ignored directories in-place
        pruned: list[str] = []
        for d in dirs:
            top = rel_root.parts[0] if rel_root.parts else d
            if d in {".git", "_site", ".jekyll-cache", ".sass-cache", ".bundle", "vendor", "node_modules"}:
                continue
            if not include_governance and top in NON_PUBLISHED_SOURCE_ROOTS:
                continue
            pruned.append(d)
        dirs[:] = sorted(pruned)

        for name in sorted(filenames):
            path = Path(root) / name
            rel = path.relative_to(repo_root)
            top = rel.parts[0]
            if not include_governance and top in NON_PUBLISHED_SOURCE_ROOTS:
                continue
            if include_governance and rel == Path("scripts/verify_site.py"):
                continue
            if path.suffix.lower() in TEXT_EXTENSIONS or name in {"robots.txt", "llms.txt", "llms-full.txt"}:
                files.append(path)
    return files


def _iter_site_text_files(site_dir: Path) -> list[Path]:
    files: list[Path] = []
    for root, dirs, filenames in os.walk(site_dir):
        dirs[:] = sorted(dirs)
        for name in sorted(filenames):
            path = Path(root) / name
            if path.suffix.lower() in TEXT_EXTENSIONS or name in {"robots.txt", "llms.txt", "llms-full.txt"}:
                files.append(path)
    return files


def check_profile_and_leaks(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    # 1. Required static assets & root files
    asset_errors: list[str] = []
    resume_path = repo_root / RESUME_REL_PATH
    if not resume_path.is_file():
        asset_errors.append(f"Missing {RESUME_REL_PATH}")
    else:
        if not os.access(resume_path, os.R_OK):
            asset_errors.append(f"{RESUME_REL_PATH} is not readable")
        head = resume_path.read_bytes()[:8]
        if not head.startswith(b"%PDF-"):
            asset_errors.append(f"{RESUME_REL_PATH} does not start with %PDF- magic header")

    portrait_path = repo_root / PORTRAIT_REL_PATH
    if not portrait_path.is_file():
        asset_errors.append(f"Missing {PORTRAIT_REL_PATH}")
    elif not portrait_path.read_bytes()[:3].startswith(b"\xff\xd8\xff"):
        asset_errors.append(f"{PORTRAIT_REL_PATH} is not a valid JPEG file")

    gsc_path = repo_root / GSC_FILENAME
    if not gsc_path.is_file():
        asset_errors.append(f"Missing root Google Search Console file {GSC_FILENAME}")
    elif GSC_FILENAME not in gsc_path.read_text(encoding="utf-8", errors="ignore"):
        asset_errors.append(f"{GSC_FILENAME} does not contain expected verification token")

    if site_dir is not None:
        built_gsc = site_dir / GSC_FILENAME
        if not built_gsc.is_file():
            asset_errors.append(f"Missing {GSC_FILENAME} in built {site_dir}")
        if not (site_dir / RESUME_REL_PATH).is_file():
            asset_errors.append(f"Missing {RESUME_REL_PATH} in built {site_dir}")
        if not (site_dir / PORTRAIT_REL_PATH).is_file():
            asset_errors.append(f"Missing {PORTRAIT_REL_PATH} in built {site_dir}")

    if asset_errors:
        reporter.failed("Required Assets", f"{len(asset_errors)} missing/invalid asset(s)", asset_errors)
    else:
        reporter.passed("Required Assets", "Resume PDF, portrait JPEG, and GSC verification file present")

    # 2. Personal phone leak check across ALL source text, built _site, and Resume PDF
    phone_errors: list[str] = []
    source_all_text = _iter_source_files(repo_root, include_governance=True)
    for path in source_all_text:
        text = path.read_text(encoding="utf-8", errors="ignore")
        if _PHONE_RE.search(text):
            phone_errors.append(f"source:{path.relative_to(repo_root)}: personal phone number detected")

    if site_dir is not None:
        for path in _iter_site_text_files(site_dir):
            text = path.read_text(encoding="utf-8", errors="ignore")
            if _PHONE_RE.search(text):
                phone_errors.append(f"_site:{path.relative_to(site_dir)}: personal phone number detected")

    pdf_backend = "none"
    if resume_path.is_file():
        pdf_text, pdf_backend = extract_pdf_text(resume_path)
        if _PHONE_RE.search(pdf_text):
            phone_errors.append(f"{RESUME_REL_PATH} ({pdf_backend}): personal phone number detected in PDF!")

    if site_dir is not None and (site_dir / RESUME_REL_PATH).is_file():
        built_pdf_text, _ = extract_pdf_text(site_dir / RESUME_REL_PATH)
        if _PHONE_RE.search(built_pdf_text):
            phone_errors.append(f"_site/{RESUME_REL_PATH}: personal phone number detected in built PDF!")

    if phone_errors:
        reporter.failed("Phone Redaction", "Personal phone leak detected", phone_errors)
    else:
        reporter.passed("Phone Redaction", f"0 leaks across source, built site, and Resume PDF ({pdf_backend})")

    # 3. Banned strings check across published source files AND all built _site files
    banned_errors: list[str] = []
    published_source = _iter_source_files(repo_root, include_governance=False)
    for path in published_source:
        text = path.read_text(encoding="utf-8", errors="ignore")
        for label, pattern in BANNED_PATTERNS:
            if pattern.search(text):
                banned_errors.append(f"source:{path.relative_to(repo_root)}: banned string '{label}'")

    site_scanned = 0
    if site_dir is not None:
        for path in _iter_site_text_files(site_dir):
            site_scanned += 1
            text = path.read_text(encoding="utf-8", errors="ignore")
            for label, pattern in BANNED_PATTERNS:
                if pattern.search(text):
                    banned_errors.append(f"_site:{path.relative_to(site_dir)}: banned string '{label}'")

    if banned_errors:
        reporter.failed("Banned Strings", f"{len(banned_errors)} banned match(es)", banned_errors)
    else:
        scope = f"{len(published_source)} source" + (f" + {site_scanned} _site" if site_dir else "")
        reporter.passed("Banned Strings", f"0 banned strings across {scope} files")

    # 4. Private repo files must never leak into _site/
    if site_dir is not None:
        leaked = [rel for rel in PRIVATE_SITE_LEAKS if (site_dir / rel).exists()]
        if leaked:
            reporter.failed(
                "Private Site Leaks",
                f"{len(leaked)} private path(s) leaked into {site_dir}",
                [f"_site/{rel}" for rel in leaked],
            )
        else:
            reporter.passed("Private Site Leaks", f"0 private repo files leaked into {site_dir.name}/")


# ---------------------------------------------------------------------------
# Gate 3: Built _site SEO, Citations, Extractor Hygiene & Bot Artifacts
# ---------------------------------------------------------------------------


@dataclass
class LinkRef:
    tag: str
    attr: str
    value: str
    is_virtual_filter: bool = False


@dataclass
class CiteRef:
    href: str
    title: str
    loc: str
    excerpt: str


class PageAuditParser(html.parser.HTMLParser):
    """Single-pass HTML5 audit parser for SEO, JSON-LD, links, anchors, and extractor traps."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, set[str]]] = []
        self.ids: set[str] = set()
        self.titles: list[str] = []
        self._in_title = False
        self._title_buf: list[str] = []

        self.meta_descriptions: list[str] = []
        self.canonicals: list[str] = []
        self.og_images: list[str] = []
        self.citation_metas: list[str] = []
        self.md_alternates: list[str] = []
        self.links: list[LinkRef] = []
        self.cite_refs: list[CiteRef] = []
        self.page_ref_texts: list[str] = []
        self._page_ref_depth = 0
        self._page_ref_buf: list[str] = []

        self.jsonld_blocks: list[str] = []
        self._in_jsonld = False
        self._jsonld_buf: list[str] = []

        self.aside_in_p_count = 0
        self.time_in_prose_errors: list[str] = []
        self.canvas_errors: list[str] = []
        self._in_canvas = False
        self._canvas_buf: list[str] = []
        self._canvas_has_aria_hidden = False
        self.has_static_cmdk = False

    def handle_starttag(self, tag: str, attrs_list: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attrs = {k.lower(): (v if v is not None else "") for k, v in attrs_list}
        classes = set(attrs.get("class", "").split())

        if "id" in attrs and attrs["id"].strip():
            self.ids.add(attrs["id"].strip())

        if "cmdk-backdrop" in classes:
            self.has_static_cmdk = True

        # Extractor trap #1: <aside> inside <p>
        if tag == "aside" and any(t == "p" for t, _ in self.stack):
            self.aside_in_p_count += 1

        # Extractor trap #2: <time> inside .cv-entry / .news-item / .pub-item
        if tag == "time":
            for _, anc_classes in self.stack:
                bad = anc_classes & TIME_FORBIDDEN_CLASSES
                if bad:
                    self.time_in_prose_errors.append(f"<time> nested inside .{sorted(bad)[0]}")
                    break

        # Extractor trap #3: decorative <canvas> must have aria-hidden="true" and empty inner text
        if tag == "canvas":
            self._in_canvas = True
            self._canvas_buf = []
            self._canvas_has_aria_hidden = attrs.get("aria-hidden", "").lower() == "true"
            if not self._canvas_has_aria_hidden:
                self.canvas_errors.append('<canvas> missing aria-hidden="true"')

        if tag == "title":
            self._in_title = True
            self._title_buf = []

        if tag == "meta":
            name_l = attrs.get("name", "").lower()
            prop_l = attrs.get("property", "").lower()
            content = attrs.get("content", "").strip()
            if name_l == "description":
                self.meta_descriptions.append(content)
            if prop_l == "og:image":
                self.og_images.append(content)
            if name_l.startswith("citation_"):
                self.citation_metas.append(attrs.get("name", ""))

        if tag == "link":
            rels = set(attrs.get("rel", "").lower().split())
            href = attrs.get("href", "").strip()
            link_type = attrs.get("type", "").lower().strip()
            if "canonical" in rels and href:
                self.canonicals.append(href)
            if "alternate" in rels and link_type == "text/markdown" and href:
                self.md_alternates.append(href)
            if href and not (rels & {"canonical", "preconnect", "dns-prefetch"}):
                self.links.append(LinkRef(tag="link", attr="href", value=href))

        if tag == "a":
            href = attrs.get("href", "").strip()
            is_virtual = bool(set(attrs.keys()) & VIRTUAL_FILTER_ATTRS) and href.startswith("#")
            if href:
                self.links.append(LinkRef(tag="a", attr="href", value=href, is_virtual_filter=is_virtual))
            if "cite-ref" in classes:
                self.cite_refs.append(
                    CiteRef(
                        href=href,
                        title=attrs.get("data-cite-title", "").strip(),
                        loc=attrs.get("data-cite-loc", "").strip(),
                        excerpt=attrs.get("data-cite-excerpt", "").strip(),
                    )
                )

        if tag in {"img", "script", "source", "iframe"}:
            src = attrs.get("src", "").strip()
            if src:
                self.links.append(LinkRef(tag=tag, attr="src", value=src))

        if tag == "script" and attrs.get("type", "").lower().strip() == "application/ld+json":
            self._in_jsonld = True
            self._jsonld_buf = []

        if "page-ref" in classes:
            self._page_ref_depth += 1
            if self._page_ref_depth == 1:
                self._page_ref_buf = []

        if tag not in VOID_HTML_TAGS:
            self.stack.append((tag, classes))

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "title" and self._in_title:
            self._in_title = False
            self.titles.append("".join(self._title_buf).strip())

        if tag == "script" and self._in_jsonld:
            self._in_jsonld = False
            self.jsonld_blocks.append("".join(self._jsonld_buf).strip())

        if tag == "canvas" and self._in_canvas:
            self._in_canvas = False
            inner = "".join(self._canvas_buf).strip()
            if inner:
                self.canvas_errors.append(f"<canvas> has non-empty inner text: {inner[:40]!r}")

        # Pop matching tag from stack
        for idx in range(len(self.stack) - 1, -1, -1):
            open_tag, open_classes = self.stack[idx]
            if open_tag == tag:
                if "page-ref" in open_classes and self._page_ref_depth > 0:
                    self._page_ref_depth -= 1
                    if self._page_ref_depth == 0:
                        self.page_ref_texts.append("".join(self._page_ref_buf).strip())
                del self.stack[idx:]
                break

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_buf.append(data)
        if self._in_jsonld:
            self._jsonld_buf.append(data)
        if self._in_canvas:
            self._canvas_buf.append(data)
        if self._page_ref_depth > 0:
            self._page_ref_buf.append(data)


def _node_types(node: Any) -> set[str]:
    if not isinstance(node, dict):
        return set()
    t = node.get("@type")
    if isinstance(t, str):
        return {t}
    if isinstance(t, list):
        return {str(x) for x in t}
    return set()


def _ref_contains_person(val: Any) -> bool:
    if isinstance(val, str):
        return "#person" in val
    if isinstance(val, dict):
        if "#person" in str(val.get("@id", "")):
            return True
        return any(_ref_contains_person(v) for v in val.values())
    if isinstance(val, list):
        return any(_ref_contains_person(item) for item in val)
    return False


def _same_as_contains(val: Any, needle: str) -> bool:
    if isinstance(val, str):
        return needle in val
    if isinstance(val, list):
        return any(needle in str(item) for item in val)
    return False


def _is_external_or_ignored_ref(url: str) -> bool:
    lower = url.lower()
    return (
        lower.startswith(("http://", "https://", "//", "mailto:", "tel:", "data:", "javascript:"))
        or url == ""
    )


def _resolve_internal_target(site_dir: Path, current_page: Path, raw_ref: str) -> tuple[Path | None, str]:
    """Resolve an internal href/src to a file under site_dir plus optional #fragment."""
    parsed = urllib.parse.urlsplit(raw_ref)
    fragment = urllib.parse.unquote(parsed.fragment)
    raw_path = urllib.parse.unquote(parsed.path)

    if not raw_path:
        return current_page, fragment

    site_root = site_dir.resolve()
    if raw_path.startswith("/"):
        candidate = (site_root / raw_path.lstrip("/")).resolve()
    else:
        candidate = (current_page.parent / raw_path).resolve()

    try:
        candidate.relative_to(site_root)
    except ValueError:
        return None, fragment

    if candidate.is_dir():
        candidate = candidate / "index.html"
    elif raw_path.endswith("/") and not candidate.exists():
        candidate = candidate / "index.html"
    elif not candidate.exists() and (candidate / "index.html").is_file():
        candidate = candidate / "index.html"

    return candidate, fragment


def check_built_site(site_dir: Path, reporter: Reporter) -> None:
    html_files = sorted(site_dir.rglob("*.html"))
    if not html_files:
        reporter.failed("Built Site HTML", f"No .html files found in {site_dir}", ["Run 'just build' first"])
        return

    parsed_pages: dict[Path, PageAuditParser] = {}
    gsc_rel = Path(GSC_FILENAME)

    for html_path in html_files:
        rel = html_path.relative_to(site_dir)
        raw = html_path.read_text(encoding="utf-8", errors="ignore")
        if rel == gsc_rel or (rel.parent == Path(".") and raw.lstrip().startswith("google-site-verification:")):
            continue
        parser = PageAuditParser()
        parser.feed(raw)
        parser.close()
        parsed_pages[html_path.resolve()] = parser

    # 1. Per-page SEO, JSON-LD & Google Scholar citation_* gate
    seo_errors: list[str] = []
    titles_seen: dict[str, str] = {}
    descs_seen: dict[str, str] = {}

    for abs_path, parser in parsed_pages.items():
        rel = abs_path.relative_to(site_dir.resolve())
        rel_str = rel.as_posix()
        is_404 = rel_str == "404.html"

        # Multi-paper pages must have ZERO citation_* meta tags
        if rel_str in {"index.html", "publications/index.html"} and parser.citation_metas:
            seo_errors.append(
                f"{rel_str}: forbidden Highwire citation_* meta tag(s) on multi-paper page: {parser.citation_metas}"
            )

        if is_404:
            continue

        title = parser.titles[0] if parser.titles else ""
        if not title:
            seo_errors.append(f"{rel_str}: missing or empty <title>")
        elif title in titles_seen:
            seo_errors.append(f"{rel_str}: duplicate <title> {title!r} (also on {titles_seen[title]})")
        else:
            titles_seen[title] = rel_str

        desc = parser.meta_descriptions[0] if parser.meta_descriptions else ""
        if not desc:
            seo_errors.append(f"{rel_str}: missing or empty <meta name=\"description\">")
        elif desc in descs_seen:
            seo_errors.append(f"{rel_str}: duplicate meta description (also on {descs_seen[desc]})")
        else:
            descs_seen[desc] = rel_str

        if not parser.canonicals:
            seo_errors.append(f"{rel_str}: missing <link rel=\"canonical\">")
        else:
            canon = parser.canonicals[0]
            if not canon.startswith("https://"):
                seo_errors.append(f"{rel_str}: canonical must be absolute HTTPS, got {canon!r}")
            if not canon.endswith("/"):
                seo_errors.append(f"{rel_str}: canonical must end with trailing '/', got {canon!r}")
            if "index.html" in canon:
                seo_errors.append(f"{rel_str}: canonical must not contain 'index.html', got {canon!r}")

        if not parser.og_images or not parser.og_images[0].startswith("https://"):
            seo_errors.append(f"{rel_str}: missing absolute HTTPS og:image")

        # JSON-LD parsing & schema assertions
        if not parser.jsonld_blocks:
            seo_errors.append(f"{rel_str}: missing <script type=\"application/ld+json\">")
        else:
            loaded_docs: list[Any] = []
            for idx, raw_json in enumerate(parser.jsonld_blocks):
                try:
                    loaded_docs.append(json.loads(raw_json))
                except json.JSONDecodeError as exc:
                    seo_errors.append(f"{rel_str}: invalid JSON-LD block #{idx + 1}: {exc}")

            if rel_str == "index.html" and loaded_docs:
                graph_nodes: list[dict[str, Any]] = []
                for doc in loaded_docs:
                    if isinstance(doc, dict) and isinstance(doc.get("@graph"), list):
                        graph_nodes.extend(n for n in doc["@graph"] if isinstance(n, dict))
                types_present: set[str] = set()
                person_nodes: list[dict[str, Any]] = []
                profile_nodes: list[dict[str, Any]] = []
                for node in graph_nodes:
                    ntypes = _node_types(node)
                    types_present |= ntypes
                    if "Person" in ntypes:
                        person_nodes.append(node)
                    if "ProfilePage" in ntypes:
                        profile_nodes.append(node)
                for req_type in ("WebSite", "ProfilePage", "Person"):
                    if req_type not in types_present:
                        seo_errors.append(f"index.html: JSON-LD @graph missing '{req_type}'")
                if person_nodes and not any(_same_as_contains(p.get("sameAs"), EXPECTED_SCHOLAR_ID) for p in person_nodes):
                    seo_errors.append(
                        f"index.html: JSON-LD Person.sameAs missing Google Scholar ID '{EXPECTED_SCHOLAR_ID}'"
                    )
                if profile_nodes and not any(_ref_contains_person(p.get("mainEntity")) for p in profile_nodes):
                    seo_errors.append("index.html: JSON-LD ProfilePage.mainEntity does not reference '#person'")

            # Standalone notes: /notes/<slug>/index.html
            if len(rel.parts) == 3 and rel.parts[0] == "notes" and rel.parts[2] == "index.html" and loaded_docs:
                nodes: list[dict[str, Any]] = []
                for doc in loaded_docs:
                    if isinstance(doc, dict):
                        if isinstance(doc.get("@graph"), list):
                            nodes.extend(n for n in doc["@graph"] if isinstance(n, dict))
                        else:
                            nodes.append(doc)
                tech_articles = [n for n in nodes if "TechArticle" in _node_types(n)]
                if not tech_articles:
                    seo_errors.append(f"{rel_str}: JSON-LD missing 'TechArticle'")
                elif not any(_ref_contains_person(a.get("author")) for a in tech_articles):
                    seo_errors.append(f"{rel_str}: JSON-LD TechArticle.author does not reference '#person'")

    if seo_errors:
        reporter.failed("SEO & JSON-LD", f"{len(seo_errors)} SEO/schema error(s)", seo_errors)
    else:
        reporter.passed("SEO & JSON-LD", f"{len(titles_seen)} page(s) verified (titles, canonicals, OG, JSON-LD)")

    # 2. Extractor readability hygiene (#283)
    extractor_errors: list[str] = []
    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_dir.resolve()).as_posix()
        if parser.aside_in_p_count:
            extractor_errors.append(f"{rel_str}: {parser.aside_in_p_count} <aside> nested inside <p>")
        for err in parser.time_in_prose_errors:
            extractor_errors.append(f"{rel_str}: {err} (trafilatura deletion trap)")
        for err in parser.canvas_errors:
            extractor_errors.append(f"{rel_str}: {err}")
        if parser.has_static_cmdk:
            extractor_errors.append(f"{rel_str}: pre-rendered .cmdk-backdrop modal found in static HTML")

    if extractor_errors:
        reporter.failed("AI-Bot Readability", f"{len(extractor_errors)} extractor trap(s)", extractor_errors)
    else:
        reporter.passed("AI-Bot Readability", "0 extractor traps (<aside>/<p>, <time>, <canvas>, static .cmdk-backdrop)")

    # 3. Internal links, #anchors, .cite-ref & /library/ .page-ref
    link_errors: list[str] = []
    cite_errors: list[str] = []
    total_internal_links = 0
    total_cite_refs = 0

    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_dir.resolve()).as_posix()

        for ref in parser.links:
            if _is_external_or_ignored_ref(ref.value):
                continue
            if ref.is_virtual_filter:
                continue
            total_internal_links += 1
            target, fragment = _resolve_internal_target(site_dir, abs_path, ref.value)
            if target is None or not target.is_file():
                link_errors.append(f"{rel_str}: broken internal {ref.tag}[{ref.attr}]={ref.value!r}")
                continue
            if fragment:
                target_parser = parsed_pages.get(target.resolve())
                if target_parser is not None and fragment not in target_parser.ids:
                    link_errors.append(
                        f"{rel_str}: broken anchor {ref.value!r} (#{fragment} missing on {target.relative_to(site_dir.resolve()).as_posix()})"
                    )

        for cite in parser.cite_refs:
            total_cite_refs += 1
            missing = [
                attr
                for attr, val in (
                    ("data-cite-title", cite.title),
                    ("data-cite-loc", cite.loc),
                    ("data-cite-excerpt", cite.excerpt),
                )
                if not val
            ]
            if missing:
                cite_errors.append(f"{rel_str}: a.cite-ref ({cite.href}) missing {', '.join(missing)}")

    # Verify /library/ contains .page-ref coordinates
    library_path = (site_dir / "library/index.html").resolve()
    lib_parser = parsed_pages.get(library_path)
    if lib_parser is None:
        cite_errors.append("library/index.html: missing built Library page")
    else:
        non_empty_refs = [t for t in lib_parser.page_ref_texts if t]
        if not non_empty_refs:
            cite_errors.append("library/index.html: no non-empty .page-ref coordinates found")

    if link_errors:
        reporter.failed("Internal Links", f"{len(link_errors)} broken link(s)/anchor(s)", link_errors)
    else:
        reporter.passed("Internal Links", f"{total_internal_links} internal links & #anchors resolved cleanly")

    if cite_errors:
        reporter.failed("Citations & Provenance", f"{len(cite_errors)} citation/page-ref issue(s)", cite_errors)
    else:
        lib_count = len([t for t in lib_parser.page_ref_texts if t]) if lib_parser else 0
        reporter.passed("Citations & Provenance", f"{total_cite_refs} .cite-ref links & {lib_count} library .page-ref spans valid")

    # 4. Bot artifacts: robots.txt, sitemap.xml, feed.xml, llms.txt, llms-full.txt, .md mirrors
    bot_errors: list[str] = []

    # robots.txt
    robots_path = site_dir / "robots.txt"
    if not robots_path.is_file():
        bot_errors.append("Missing _site/robots.txt")
    else:
        robots_txt = robots_path.read_text(encoding="utf-8", errors="ignore")
        in_star = False
        saw_star = False
        star_disallows_all = False
        has_sitemap = False
        for raw_line in robots_txt.splitlines():
            line = raw_line.split("#", 1)[0].strip()
            if not line:
                continue
            low = line.lower()
            if low.startswith("content-signal:"):
                bot_errors.append("robots.txt: contains non-RFC-9309 Content-Signal directive")
            if low.startswith("user-agent:"):
                agent = line.split(":", 1)[1].strip()
                in_star = agent == "*"
                if in_star:
                    saw_star = True
            elif in_star and low.startswith("disallow:"):
                val = line.split(":", 1)[1].strip()
                if val == "/":
                    star_disallows_all = True
            elif low.startswith("sitemap:"):
                val = line.split(":", 1)[1].strip()
                if val.startswith("https://"):
                    has_sitemap = True
        if not saw_star:
            bot_errors.append("robots.txt: missing 'User-agent: *'")
        if star_disallows_all:
            bot_errors.append("robots.txt: 'User-agent: *' blocks '/' with 'Disallow: /'")
        if not has_sitemap:
            bot_errors.append("robots.txt: missing absolute HTTPS 'Sitemap:' line")

    # sitemap.xml
    sitemap_path = site_dir / "sitemap.xml"
    sitemap_count = 0
    if not sitemap_path.is_file():
        bot_errors.append("Missing _site/sitemap.xml")
    else:
        try:
            sm_root = ET.fromstring(sitemap_path.read_text(encoding="utf-8"))
            locs = [
                (el.text or "").strip()
                for el in sm_root.iter()
                if el.tag.endswith("}loc") or el.tag == "loc"
            ]
            sitemap_count = len(locs)
            if not locs:
                bot_errors.append("sitemap.xml: contains 0 <loc> entries")
            for loc in locs:
                if "404.html" in loc:
                    bot_errors.append(f"sitemap.xml: must not contain 404.html ({loc})")
                if loc.lower().endswith(".md"):
                    bot_errors.append(f"sitemap.xml: must not contain .md mirror URL ({loc})")
                if not loc.startswith("https://"):
                    bot_errors.append(f"sitemap.xml: non-HTTPS URL ({loc})")
        except ET.ParseError as exc:
            bot_errors.append(f"sitemap.xml: invalid XML ({exc})")

    # feed.xml
    feed_path = site_dir / "feed.xml"
    feed_entries = 0
    if not feed_path.is_file():
        bot_errors.append("Missing _site/feed.xml")
    else:
        try:
            feed_root = ET.fromstring(feed_path.read_text(encoding="utf-8"))
            atom_ns = "{http://www.w3.org/2005/Atom}"
            if feed_root.tag != f"{atom_ns}feed":
                bot_errors.append(f"feed.xml: root tag is {feed_root.tag!r}, expected Atom 1.0 '{atom_ns}feed'")
            entries = feed_root.findall(f"{atom_ns}entry")
            feed_entries = len(entries)
            if not entries:
                bot_errors.append("feed.xml: Atom feed contains 0 <entry> elements")
            for idx, entry in enumerate(entries):
                if not (entry.findtext(f"{atom_ns}title") or "").strip():
                    bot_errors.append(f"feed.xml: entry #{idx + 1} missing <title>")
                if not (entry.findtext(f"{atom_ns}id") or "").strip():
                    bot_errors.append(f"feed.xml: entry #{idx + 1} missing <id>")
        except ET.ParseError as exc:
            bot_errors.append(f"feed.xml: invalid XML ({exc})")

    # llms.txt (llmstxt.org grammar: # H1 -> > blockquote -> ## H2s)
    llms_path = site_dir / "llms.txt"
    if not llms_path.is_file():
        bot_errors.append("Missing _site/llms.txt")
    else:
        llms_raw = llms_path.read_text(encoding="utf-8", errors="ignore")
        if "<!doctype html" in llms_raw.lower() or "<html" in llms_raw.lower():
            bot_errors.append("llms.txt: contains HTML wrapper instead of plain Markdown")
        non_empty = [line.strip() for line in llms_raw.splitlines() if line.strip()]
        h1_idx = next((i for i, l in enumerate(non_empty) if l.startswith("# ")), -1)
        bq_idx = next((i for i, l in enumerate(non_empty) if l.startswith("> ")), -1)
        h2_indices = [i for i, l in enumerate(non_empty) if l.startswith("## ")]
        if h1_idx != 0:
            bot_errors.append("llms.txt: must begin with '# ' H1 heading (llmstxt.org)")
        if bq_idx < 0 or (h2_indices and bq_idx > h2_indices[0]):
            bot_errors.append("llms.txt: missing '> ' blockquote summary before '## ' sections")
        if not h2_indices:
            bot_errors.append("llms.txt: missing '## ' H2 sections")

    # llms-full.txt
    llms_full_path = site_dir / "llms-full.txt"
    if not llms_full_path.is_file():
        bot_errors.append("Missing _site/llms-full.txt")
    else:
        full_raw = llms_full_path.read_text(encoding="utf-8", errors="ignore").strip()
        if len(full_raw) < 200:
            bot_errors.append(f"llms-full.txt: unexpectedly small ({len(full_raw)} chars)")
        if "<!doctype html" in full_raw.lower():
            bot_errors.append("llms-full.txt: contains HTML wrapper instead of plain Markdown")

    # Raw .md alternates declared in <link rel="alternate" type="text/markdown">
    md_targets_checked: set[Path] = set()
    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_dir.resolve()).as_posix()
        if rel_str != "404.html" and not parser.md_alternates:
            bot_errors.append(f"{rel_str}: missing <link rel=\"alternate\" type=\"text/markdown\">")
        for md_href in parser.md_alternates:
            target, _ = _resolve_internal_target(site_dir, abs_path, md_href)
            if target is None or not target.is_file():
                bot_errors.append(f"{rel_str}: markdown alternate {md_href!r} does not exist in _site/")
                continue
            if target in md_targets_checked:
                continue
            md_targets_checked.add(target)
            md_raw = target.read_text(encoding="utf-8", errors="ignore")
            low = md_raw.lstrip().lower()
            if not low:
                bot_errors.append(f"{target.relative_to(site_dir.resolve()).as_posix()}: empty .md mirror")
            elif "<!doctype html" in low or low.startswith("<html"):
                bot_errors.append(
                    f"{target.relative_to(site_dir.resolve()).as_posix()}: .md mirror wrapped in HTML instead of raw Markdown!"
                )
            elif not re.search(r"^#\s+\S", md_raw, re.MULTILINE):
                bot_errors.append(
                    f"{target.relative_to(site_dir.resolve()).as_posix()}: .md mirror missing Markdown '# ' heading"
                )

    if bot_errors:
        reporter.failed("Bot Artifacts", f"{len(bot_errors)} bot-artifact issue(s)", bot_errors)
    else:
        reporter.passed(
            "Bot Artifacts",
            f"robots.txt, sitemap.xml ({sitemap_count} URLs), feed.xml ({feed_entries} entries), llms*.txt, {len(md_targets_checked)} raw .md mirrors",
        )


# ---------------------------------------------------------------------------
# Gate 4: JS Syntax, CSS Token Discipline & Hallmark sloplint
# ---------------------------------------------------------------------------


_CSS_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
_SCSS_LINE_COMMENT_RE = re.compile(r"(^|[^\S\r\n])//[^\n]*", re.MULTILINE)
_CSS_URL_RE = re.compile(r"url\([^)]*\)", re.IGNORECASE)
_ROOT_OR_DARK_BLOCK_RE = re.compile(
    r"(?::root|\[data-theme=(?:\"dark\"|'dark'|dark)\])\s*\{[^{}]*\}",
    re.IGNORECASE,
)
_DECL_LITERAL_HEX_RE = re.compile(
    r":[^;{}]*#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F_-])"
)
_DECL_LITERAL_FUNC_RE = re.compile(r":[^;{}]*\b(?:rgba?|hsla?)\s*\(", re.IGNORECASE)


def _find_literal_colors(css_text: str, *, strip_token_blocks: bool, is_scss: bool) -> list[str]:
    cleaned = _CSS_BLOCK_COMMENT_RE.sub("", css_text)
    if is_scss:
        cleaned = _SCSS_LINE_COMMENT_RE.sub(r"\1", cleaned)
    cleaned = _CSS_URL_RE.sub("url()", cleaned)
    if strip_token_blocks:
        cleaned = _ROOT_OR_DARK_BLOCK_RE.sub("", cleaned)

    hits: list[str] = []
    for regex in (_DECL_LITERAL_HEX_RE, _DECL_LITERAL_FUNC_RE):
        for match in regex.finditer(cleaned):
            snippet = " ".join(match.group(0).split())[:80]
            hits.append(snippet)
    return hits


def check_js_and_design(repo_root: Path, site_dir: Path | None, strict_js: bool, reporter: Reporter) -> None:
    node_bin = find_node()

    # 1. JS syntax gate (node --check on every assets/js/**/*.js)
    js_root = repo_root / "assets/js"
    js_files = sorted(js_root.rglob("*.js")) if js_root.is_dir() else []
    if not js_files:
        reporter.skipped("JS Syntax", "No .js files found under assets/js/")
    elif not node_bin:
        if strict_js:
            reporter.failed("JS Syntax", "node not found (--strict-js)", ["Install Node 18+ or add node to PATH"])
        else:
            reporter.skipped("JS Syntax", f"node not found ({len(js_files)} JS file(s) skipped)")
    else:
        js_errors: list[str] = []
        for js_path in js_files:
            proc = subprocess.run([node_bin, "--check", str(js_path)], capture_output=True, text=True, check=False)
            if proc.returncode != 0:
                js_errors.append(f"{js_path.relative_to(repo_root)}: {(proc.stderr or proc.stdout).strip()}")
        if js_errors:
            reporter.failed("JS Syntax", f"{len(js_errors)} JS syntax failure(s)", js_errors)
        else:
            reporter.passed("JS Syntax", f"{len(js_files)} JS file(s) passed node --check")

    # 2. CSS color-token discipline (source _sass/*.scss outside tokens.scss + built main.css)
    color_errors: list[str] = []
    scss_checked = 0
    sass_dir = repo_root / "_sass"
    if sass_dir.is_dir():
        for scss_path in sorted(sass_dir.rglob("*.scss")):
            if scss_path.name == "tokens.scss":
                continue
            scss_checked += 1
            raw = scss_path.read_text(encoding="utf-8", errors="ignore")
            for hit in _find_literal_colors(raw, strip_token_blocks=False, is_scss=True):
                color_errors.append(f"{scss_path.relative_to(repo_root)}: literal color outside tokens.scss ({hit})")

    built_css_checked = False
    if site_dir is not None:
        built_css = site_dir / "assets/css/main.css"
        if built_css.is_file():
            built_css_checked = True
            raw_css = built_css.read_text(encoding="utf-8", errors="ignore")
            for hit in _find_literal_colors(raw_css, strip_token_blocks=True, is_scss=False):
                color_errors.append(f"_site/assets/css/main.css: literal color outside :root/[data-theme=dark] ({hit})")

    if scss_checked == 0 and not built_css_checked:
        reporter.skipped("CSS Color Tokens", "No _sass/*.scss or built _site/assets/css/main.css found")
    elif color_errors:
        reporter.failed("CSS Color Tokens", f"{len(color_errors)} literal color violation(s)", color_errors)
    else:
        parts = []
        if scss_checked:
            parts.append(f"{scss_checked} SCSS partial(s)")
        if built_css_checked:
            parts.append("built main.css")
        reporter.passed("CSS Color Tokens", f"0 literal colors outside tokens ({' + '.join(parts)})")

    # 3. Hallmark sloplint.mjs --genre editorial (when installed locally & _site is built)
    if not HALLMARK_SLOPLINT.is_file():
        reporter.skipped("Hallmark sloplint", f"Not installed locally ({HALLMARK_SLOPLINT})")
    elif not node_bin:
        reporter.skipped("Hallmark sloplint", "node not found on PATH")
    elif site_dir is None:
        reporter.skipped("Hallmark sloplint", "Requires built _site/ HTML + CSS")
    else:
        built_css = site_dir / "assets/css/main.css"
        lint_targets: list[str] = []
        for html_path in sorted(site_dir.rglob("*.html")):
            rel_str = html_path.relative_to(site_dir).as_posix()
            if rel_str in {"404.html", GSC_FILENAME, "news/index.html"}:
                continue
            lint_targets.append(str(html_path))
        if built_css.is_file():
            lint_targets.append(str(built_css))

        if not lint_targets:
            reporter.skipped("Hallmark sloplint", "No built HTML/CSS targets found in _site/")
        else:
            proc = subprocess.run(
                [node_bin, str(HALLMARK_SLOPLINT), *lint_targets, "--genre", "editorial", "--json"],
                capture_output=True,
                text=True,
                check=False,
            )
            try:
                payload = json.loads(proc.stdout)
            except json.JSONDecodeError:
                err_out = (proc.stderr or proc.stdout).strip()
                reporter.failed("Hallmark sloplint", f"Non-JSON output (exit {proc.returncode})", [err_out[:300]])
                return

            summary = payload.get("summary", {})
            fails = int(summary.get("fails", 0))
            reflex = int(summary.get("reflex", 0))
            warns = int(summary.get("warns", 0))
            waived = int(summary.get("waived", 0))
            if fails > 0 or reflex > 0 or warns > 0:
                findings = [
                    f"{f.get('grade')} {f.get('gate')} {f.get('file')}:{f.get('line')} {f.get('evidence')}"
                    for f in payload.get("findings", [])
                    if f.get("grade") in {"FAIL", "REFLEX", "WARN"}
                ]
                reporter.failed(
                    "Hallmark sloplint",
                    f"{fails} FAIL, {reflex} REFLEX, {warns} WARN across {len(lint_targets)} files",
                    findings,
                )
            else:
                extra = f", {waived} WAIVED" if waived else ""
                reporter.passed(
                    "Hallmark sloplint",
                    f"0 FAIL, 0 REFLEX, 0 WARN{extra} across {len(lint_targets)} files (--genre editorial)",
                )


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Verify adamtrnguyen.github.io data, leaks, SEO/JSON-LD, AI-bot artifacts, JS, and design tokens."
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory (default: parent of scripts/).",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--source-only",
        action="store_true",
        help="Run source/data/leak/JS/SCSS gates only (skip built _site checks).",
    )
    mode.add_argument(
        "--site-dir",
        type=Path,
        default=None,
        help="Built static site directory to verify (e.g., _site). Fails if missing.",
    )
    parser.add_argument(
        "--strict-js",
        action="store_true",
        help="Fail if node is missing when assets/js/**/*.js files are present.",
    )
    parser.add_argument("--no-color", action="store_true", help="Disable ANSI color output.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    repo_root = args.repo_root.resolve()
    use_color = not args.no_color and (
        sys.stdout.isatty() or bool(os.environ.get("FORCE_COLOR")) or os.environ.get("GITHUB_ACTIONS") == "true"
    )
    reporter = Reporter(use_color=use_color)

    site_dir: Path | None = None
    if args.source_only:
        site_dir = None
    elif args.site_dir is not None:
        candidate = args.site_dir if args.site_dir.is_absolute() else (repo_root / args.site_dir)
        if not candidate.is_dir():
            reporter.failed("Built Site", f"Requested --site-dir does not exist: {candidate}", ["Run 'just build' first"])
            reporter.render()
            return 1
        site_dir = candidate.resolve()
    else:
        default_site = repo_root / "_site"
        if default_site.is_dir():
            site_dir = default_site.resolve()

    check_data_and_frontmatter(repo_root, reporter)
    check_profile_and_leaks(repo_root, site_dir, reporter)

    if site_dir is not None:
        check_built_site(site_dir, reporter)
    else:
        reason = "--source-only requested" if args.source_only else "_site/ not present; run 'just build' for full gate"
        reporter.skipped("Built Site SEO/Bot", reason)

    check_js_and_design(repo_root, site_dir, args.strict_js, reporter)
    reporter.render()
    return 1 if reporter.has_failures() else 0


if __name__ == "__main__":
    raise SystemExit(main())
