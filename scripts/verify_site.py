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
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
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
MISE_NODE_SHIM = Path.home() / ".local/share/mise/shims/node"
MISE_NODE_INSTALLS = Path.home() / ".local/share/mise/installs/node"

# Construct personal phone patterns dynamically so the script never embeds the raw digits.
_PHONE_PARTS = ("636", "236", "0739")
_PHONE_RE = re.compile(
    r"(?<!\d)\(?" + _PHONE_PARTS[0] + r"\)?[\s.\-]?" + _PHONE_PARTS[1] + r"[\s.\-]?" + _PHONE_PARTS[2] + r"(?!\d)"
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
    ".complexipy_cache",
    ".gitleaks.toml",
    ".hypothesis",
    ".impeccable.md",
    ".pre-commit-config.yaml",
    ".pytest_cache",
    ".ruff_cache",
    ".venv",
    "CLAUDE.md",
    "AGENTS.md",
    "CLAUDE.local.md",
    "pyproject.toml",
    "scripts",
    "tests",
    "uv.lock",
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

IGNORED_WALK_DIRS = {
    ".git",
    "_site",
    ".jekyll-cache",
    ".sass-cache",
    ".bundle",
    ".venv",
    ".ruff_cache",
    ".pytest_cache",
    ".complexipy_cache",
    ".hypothesis",
    "vendor",
    "node_modules",
}

# Source paths that intentionally document repo policies/tooling and are excluded from _site/.
NON_PUBLISHED_SOURCE_ROOTS = {
    *IGNORED_WALK_DIRS,
    ".claude",
    ".agents",
    ".gitleaks.toml",
    ".impeccable.md",
    ".pre-commit-config.yaml",
    "CLAUDE.md",
    "AGENTS.md",
    "CLAUDE.local.md",
    "README.md",
    "pyproject.toml",
    "uv.lock",
    "scripts",
    "tests",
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

SPECIAL_TEXT_FILENAMES = {"robots.txt", "llms.txt", "llms-full.txt"}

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
            f"\nSummary: {counts['PASS']} PASS, {counts['FAIL']} FAIL, {counts['WARN']} WARN, {counts['SKIP']} SKIP"
        )
        print(self._paint(summary, "31;1" if counts["FAIL"] else "32;1"))


# ---------------------------------------------------------------------------
# Tool Discovery & Zero-Dep YAML / PDF Helpers
# ---------------------------------------------------------------------------


def find_node() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    if MISE_NODE_SHIM.is_file():
        return str(MISE_NODE_SHIM)
    if MISE_NODE_INSTALLS.is_dir():
        candidates = sorted(MISE_NODE_INSTALLS.glob("*/bin/node"), reverse=True)
        if candidates:
            return str(candidates[0])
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


def _consume_block_scalar(lines: list[str], start_idx: int) -> tuple[str, int]:
    block: list[str] = []
    idx = start_idx
    while idx < len(lines) and (lines[idx].startswith("  ") or not lines[idx].strip()):
        part = lines[idx].strip()
        if part:
            block.append(part)
        idx += 1
    return " ".join(block), idx


def _strip_matching_quotes(val: str) -> str:
    if len(val) >= 2 and val[0] == val[-1] and val[0] in {'"', "'"}:
        return val[1:-1]
    return val


def _fallback_parse_frontmatter(raw_yaml: str) -> tuple[dict[str, Any], list[str]]:
    """Minimal stdlib YAML frontmatter parser used only when neither PyYAML nor Ruby is present."""
    data: dict[str, Any] = {}
    errors: list[str] = []
    lines = raw_yaml.splitlines()
    idx = 0
    while idx < len(lines):
        line = lines[idx]
        if "\t" in line:
            errors.append(f"tab indentation on frontmatter line {idx + 1}")
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            idx += 1
            continue
        match = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if not match:
            idx += 1
            continue
        key, val = match.group(1), match.group(2).strip()
        if val in (">", ">-", "|", "|-"):
            data[key], idx = _consume_block_scalar(lines, idx + 1)
            continue
        data[key] = _strip_matching_quotes(val)
        idx += 1
    return data, errors


def _fallback_sanity_check_yaml(path: Path) -> tuple[bool, str | None]:
    """Pure-Python syntax sanity check when neither PyYAML nor Ruby is available."""
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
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
        yaml_mod = importlib.import_module("yaml")
        parsed: dict[Path, Any] = {}
        errors: dict[Path, str] = {}
        for path in existing:
            try:
                parsed[path] = yaml_mod.safe_load(path.read_text(encoding="utf-8"))
            except (OSError, ValueError, yaml_mod.YAMLError) as exc:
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
        yaml_mod = importlib.import_module("yaml")
        try:
            return yaml_mod.safe_load(raw_yaml), None
        except (ValueError, yaml_mod.YAMLError) as exc:
            return None, str(exc)
    except ImportError:
        pass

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
        pypdf_mod = importlib.import_module("pypdf")
        reader = pypdf_mod.PdfReader(str(pdf_path))
        chunks = [page.extract_text() or "" for page in reader.pages]
        return "\n".join(chunks), "pypdf"
    except (ImportError, OSError, ValueError):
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


def _validate_socials_yaml(socials: Any) -> list[str]:
    if not isinstance(socials, dict):
        return []
    errors: list[str] = []
    if socials.get("scholar_userid") != EXPECTED_SCHOLAR_ID:
        got = socials.get("scholar_userid")
        errors.append(f"_data/socials.yml: scholar_userid expected '{EXPECTED_SCHOLAR_ID}', got {got!r}")
    if not socials.get("email"):
        errors.append("_data/socials.yml: missing email")
    return errors


def _validate_publications_yaml(pubs: Any) -> list[str]:
    if pubs is None:
        return []
    if not isinstance(pubs, list) or not pubs:
        return ["_data/publications.yml: must be a non-empty list"]
    required = ("id", "title", "url", "authors", "year", "cite_title", "cite_loc", "cite_excerpt")
    errors: list[str] = []
    for idx, pub in enumerate(pubs):
        if not isinstance(pub, dict):
            errors.append(f"_data/publications.yml[{idx}]: entry must be a mapping")
            continue
        pub_id = pub.get("id", "?")
        errors.extend(
            f"_data/publications.yml[{idx}] ({pub_id}): missing '{req}'" for req in required if not pub.get(req)
        )
    return errors


def _validate_projects_yaml(projects: Any) -> list[str]:
    if projects is None:
        return []
    if not isinstance(projects, list) or not projects:
        return ["_data/projects.yml: must be a non-empty list"]
    errors: list[str] = []
    for idx, proj in enumerate(projects):
        if not isinstance(proj, dict):
            errors.append(f"_data/projects.yml[{idx}]: entry must be a mapping")
            continue
        errors.extend(
            f"_data/projects.yml[{idx}]: missing '{req}'" for req in ("id", "title", "category") if not proj.get(req)
        )
    return errors


def _validate_library_yaml(library: Any) -> list[str]:
    if library is None:
        return []
    shelves = library.get("shelves") if isinstance(library, dict) else None
    if not isinstance(shelves, list) or len(shelves) < 3:
        return ["_data/library.yml: expected >= 3 shelves under 'shelves'"]
    errors: list[str] = []
    for shelf in shelves:
        items = shelf.get("items") if isinstance(shelf, dict) else None
        if not isinstance(items, list) or not items:
            shelf_id = shelf.get("id", "?") if isinstance(shelf, dict) else "?"
            errors.append(f"_data/library.yml: shelf {shelf_id!r} has no items")
            continue
        errors.extend(
            f"_data/library.yml: item {item.get('title', '?')!r} missing title or page_ref"
            for item in items
            if not item.get("title") or not item.get("page_ref")
        )
    return errors


def _validate_news_and_cv_yaml(news: Any, cv: Any) -> list[str]:
    errors: list[str] = []
    if news is not None and (not isinstance(news, list) or not news):
        errors.append("_data/news.yml: must be a non-empty list")
    if cv is not None:
        cv_inner = cv.get("cv") if isinstance(cv, dict) else None
        if not isinstance(cv_inner, dict) or not cv_inner.get("name") or not cv_inner.get("sections"):
            errors.append("_data/cv.yml: missing 'cv.name' or 'cv.sections'")
    return errors


def _check_data_yaml(repo_root: Path, reporter: Reporter) -> None:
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
        return

    parsed, parse_errs, backend = load_yaml_files(present)
    errors = [f"{p.relative_to(repo_root)}: {err}" for p, err in parse_errs.items()]
    errors.extend(_validate_socials_yaml(parsed.get(repo_root / "_data/socials.yml")))
    errors.extend(_validate_publications_yaml(parsed.get(repo_root / "_data/publications.yml")))
    errors.extend(_validate_projects_yaml(parsed.get(repo_root / "_data/projects.yml")))
    errors.extend(_validate_library_yaml(parsed.get(repo_root / "_data/library.yml")))
    errors.extend(
        _validate_news_and_cv_yaml(
            parsed.get(repo_root / "_data/news.yml"),
            parsed.get(repo_root / "_data/cv.yml"),
        )
    )

    if errors:
        reporter.failed("Data YAML", f"Validation failed ({backend})", errors)
    else:
        reporter.passed("Data YAML", f"{len(present)} YAML files valid ({backend})")


def _validate_note_file(repo_root: Path, note_path: Path) -> list[str]:
    rel = str(note_path.relative_to(repo_root))
    raw = note_path.read_text(encoding="utf-8")
    fm_match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", raw, re.DOTALL)
    if not fm_match:
        return [f"{rel}: missing YAML frontmatter delimited by ---"]

    fm_raw, body = fm_match.group(1), fm_match.group(2)
    fm_data, fm_err = parse_yaml_string(fm_raw)
    if fm_err or not isinstance(fm_data, dict):
        return [f"{rel}: invalid frontmatter ({fm_err or 'not a mapping'})"]

    errors: list[str] = []
    for key in ("title", "date", "kind", "repro_stamp", "summary"):
        val = fm_data.get(key)
        if val is None or (isinstance(val, str) and not val.strip()):
            errors.append(f"{rel}: missing required frontmatter key '{key}'")

    kind = str(fm_data.get("kind", "")).strip()
    if kind and kind not in {"deep-dive", "til"}:
        errors.append(f"{rel}: kind={kind!r} must be 'deep-dive' or 'til'")

    if "·" in str(fm_data.get("repro_stamp", "")):
        errors.append(f"{rel}: repro_stamp must use semicolons, not middle dot '·'")

    has_failed_first = bool(
        re.search(r"^\s*##\s+What failed first\s*$", body, re.MULTILINE | re.IGNORECASE)
        or re.search(r"<h2\b[^>]*>\s*What failed first\s*</h2>", body, re.IGNORECASE)
    )
    if not has_failed_first:
        errors.append(f"{rel}: missing '## What failed first' (or <h2>What failed first</h2>) section")
    return errors


def _check_notes_frontmatter(repo_root: Path, reporter: Reporter) -> None:
    notes_dir = repo_root / "_notes"
    note_files = sorted(notes_dir.glob("*.md")) if notes_dir.is_dir() else []
    if not note_files:
        reporter.failed("Notes Frontmatter", "No markdown files found in _notes/", ["Expected _notes/*.md"])
        return

    note_errors: list[str] = []
    for note_path in note_files:
        note_errors.extend(_validate_note_file(repo_root, note_path))

    if note_errors:
        reporter.failed("Notes Frontmatter", f"{len(note_errors)} issue(s) across {len(note_files)} notes", note_errors)
    else:
        reporter.passed("Notes Frontmatter", f"{len(note_files)} note(s) verified (frontmatter + What failed first)")


def _check_ruby_plugins(repo_root: Path, reporter: Reporter) -> None:
    plugins_dir = repo_root / "_plugins"
    rb_files = sorted(plugins_dir.glob("*.rb")) if plugins_dir.is_dir() else []
    if not rb_files:
        return
    ruby_bin = shutil.which("ruby")
    if not ruby_bin:
        reporter.skipped("Ruby Plugins", "ruby not found on PATH")
        return

    rb_errs: list[str] = []
    for rb in rb_files:
        proc = subprocess.run([ruby_bin, "-c", str(rb)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            rb_errs.append(f"{rb.relative_to(repo_root)}: {(proc.stderr or proc.stdout).strip()}")

    if rb_errs:
        reporter.failed("Ruby Plugins", "Syntax error in _plugins/*.rb", rb_errs)
    else:
        reporter.passed("Ruby Plugins", f"{len(rb_files)} plugin(s) passed ruby -c")


def check_data_and_frontmatter(repo_root: Path, reporter: Reporter) -> None:
    _check_data_yaml(repo_root, reporter)
    _check_notes_frontmatter(repo_root, reporter)
    _check_ruby_plugins(repo_root, reporter)


# ---------------------------------------------------------------------------
# Gate 2: Profile, Asset & Leak Gate (Source + Built _site + PDF)
# ---------------------------------------------------------------------------


def _is_text_candidate(path: Path) -> bool:
    return path.suffix.lower() in TEXT_EXTENSIONS or path.name in SPECIAL_TEXT_FILENAMES


def _prune_source_dirs(dirs: list[str], rel_root: Path, *, include_governance: bool) -> list[str]:
    pruned: list[str] = []
    for dirname in dirs:
        if dirname in IGNORED_WALK_DIRS:
            continue
        top = rel_root.parts[0] if rel_root.parts else dirname
        if not include_governance and top in NON_PUBLISHED_SOURCE_ROOTS:
            continue
        pruned.append(dirname)
    return sorted(pruned)


def _iter_source_files(repo_root: Path, include_governance: bool) -> list[Path]:
    files: list[Path] = []
    for root, dirs, filenames in os.walk(repo_root):
        rel_root = Path(root).relative_to(repo_root)
        dirs[:] = _prune_source_dirs(dirs, rel_root, include_governance=include_governance)
        for name in sorted(filenames):
            path = Path(root) / name
            rel = path.relative_to(repo_root)
            if not include_governance and rel.parts[0] in NON_PUBLISHED_SOURCE_ROOTS:
                continue
            if include_governance and rel == Path("scripts/verify_site.py"):
                continue
            if _is_text_candidate(path):
                files.append(path)
    return files


def _iter_site_text_files(site_dir: Path) -> list[Path]:
    files: list[Path] = []
    for root, dirs, filenames in os.walk(site_dir):
        dirs[:] = sorted(dirs)
        files.extend(Path(root) / name for name in sorted(filenames) if _is_text_candidate(Path(root) / name))
    return files


def _check_binary_asset(path: Path, rel: Path, magic: bytes, label: str) -> list[str]:
    if not path.is_file():
        return [f"Missing {rel}"]
    errors: list[str] = []
    if not os.access(path, os.R_OK):
        errors.append(f"{rel} is not readable")
    if not path.read_bytes()[: len(magic)].startswith(magic):
        errors.append(f"{rel} is not a valid {label} file")
    return errors


def _check_required_assets(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    asset_errors: list[str] = []
    asset_errors.extend(_check_binary_asset(repo_root / RESUME_REL_PATH, RESUME_REL_PATH, b"%PDF-", "PDF"))
    asset_errors.extend(_check_binary_asset(repo_root / PORTRAIT_REL_PATH, PORTRAIT_REL_PATH, b"\xff\xd8\xff", "JPEG"))

    gsc_path = repo_root / GSC_FILENAME
    if not gsc_path.is_file():
        asset_errors.append(f"Missing root Google Search Console file {GSC_FILENAME}")
    elif GSC_FILENAME not in gsc_path.read_text(encoding="utf-8", errors="ignore"):
        asset_errors.append(f"{GSC_FILENAME} does not contain expected verification token")

    if site_dir is not None:
        required_built = (Path(GSC_FILENAME), RESUME_REL_PATH, PORTRAIT_REL_PATH)
        asset_errors.extend(
            f"Missing {rel} in built {site_dir}" for rel in required_built if not (site_dir / rel).is_file()
        )

    if asset_errors:
        reporter.failed("Required Assets", f"{len(asset_errors)} missing/invalid asset(s)", asset_errors)
    else:
        reporter.passed("Required Assets", "Resume PDF, portrait JPEG, and GSC verification file present")


def _scan_paths_for_phone(paths: list[Path], base_dir: Path, prefix: str) -> list[str]:
    return [
        f"{prefix}:{path.relative_to(base_dir)}: personal phone number detected"
        for path in paths
        if _PHONE_RE.search(path.read_text(encoding="utf-8", errors="ignore"))
    ]


def _check_phone_redaction(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    phone_errors = _scan_paths_for_phone(_iter_source_files(repo_root, include_governance=True), repo_root, "source")
    if site_dir is not None:
        phone_errors.extend(_scan_paths_for_phone(_iter_site_text_files(site_dir), site_dir, "_site"))

    pdf_backend = "none"
    resume_path = repo_root / RESUME_REL_PATH
    if resume_path.is_file():
        pdf_text, pdf_backend = extract_pdf_text(resume_path)
        if _PHONE_RE.search(pdf_text):
            phone_errors.append(f"{RESUME_REL_PATH} ({pdf_backend}): personal phone number detected in PDF!")

    built_resume = (site_dir / RESUME_REL_PATH) if site_dir is not None else None
    if built_resume is not None and built_resume.is_file():
        built_pdf_text, _ = extract_pdf_text(built_resume)
        if _PHONE_RE.search(built_pdf_text):
            phone_errors.append(f"_site/{RESUME_REL_PATH}: personal phone number detected in built PDF!")

    if phone_errors:
        reporter.failed("Phone Redaction", "Personal phone leak detected", phone_errors)
    else:
        reporter.passed("Phone Redaction", f"0 leaks across source, built site, and Resume PDF ({pdf_backend})")


def _scan_paths_for_banned(paths: list[Path], base_dir: Path, prefix: str) -> list[str]:
    errors: list[str] = []
    for path in paths:
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = path.relative_to(base_dir)
        errors.extend(
            f"{prefix}:{rel}: banned string '{label}'" for label, pattern in BANNED_PATTERNS if pattern.search(text)
        )
    return errors


def _check_banned_strings(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    published_source = _iter_source_files(repo_root, include_governance=False)
    banned_errors = _scan_paths_for_banned(published_source, repo_root, "source")
    site_files = _iter_site_text_files(site_dir) if site_dir is not None else []
    if site_dir is not None:
        banned_errors.extend(_scan_paths_for_banned(site_files, site_dir, "_site"))

    if banned_errors:
        reporter.failed("Banned Strings", f"{len(banned_errors)} banned match(es)", banned_errors)
    else:
        scope = f"{len(published_source)} source" + (f" + {len(site_files)} _site" if site_dir else "")
        reporter.passed("Banned Strings", f"0 banned strings across {scope} files")


def _check_private_site_leaks(site_dir: Path | None, reporter: Reporter) -> None:
    if site_dir is None:
        return
    leaked = [rel for rel in PRIVATE_SITE_LEAKS if (site_dir / rel).exists()]
    if leaked:
        reporter.failed(
            "Private Site Leaks",
            f"{len(leaked)} private path(s) leaked into {site_dir}",
            [f"_site/{rel}" for rel in leaked],
        )
    else:
        reporter.passed("Private Site Leaks", f"0 private repo files leaked into {site_dir.name}/")


def check_profile_and_leaks(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    _check_required_assets(repo_root, site_dir, reporter)
    _check_phone_redaction(repo_root, site_dir, reporter)
    _check_banned_strings(repo_root, site_dir, reporter)
    _check_private_site_leaks(site_dir, reporter)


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

    def _record_extractor_traps(self, tag: str, attr_map: dict[str, str], classes: set[str]) -> None:
        if "cmdk-backdrop" in classes:
            self.has_static_cmdk = True
        if tag == "aside" and any(t == "p" for t, _ in self.stack):
            self.aside_in_p_count += 1
        if tag == "time":
            for _, anc_classes in self.stack:
                bad = anc_classes & TIME_FORBIDDEN_CLASSES
                if bad:
                    self.time_in_prose_errors.append(f"<time> nested inside .{min(bad)}")
                    break
        if tag == "canvas":
            self._in_canvas = True
            self._canvas_buf = []
            self._canvas_has_aria_hidden = attr_map.get("aria-hidden", "").lower() == "true"
            if not self._canvas_has_aria_hidden:
                self.canvas_errors.append('<canvas> missing aria-hidden="true"')

    def _handle_meta_tag(self, attr_map: dict[str, str]) -> None:
        name_l = attr_map.get("name", "").lower()
        prop_l = attr_map.get("property", "").lower()
        content = attr_map.get("content", "").strip()
        if name_l == "description":
            self.meta_descriptions.append(content)
        if prop_l == "og:image":
            self.og_images.append(content)
        if name_l.startswith("citation_"):
            self.citation_metas.append(attr_map.get("name", ""))

    def _handle_link_tag(self, attr_map: dict[str, str]) -> None:
        rels = set(attr_map.get("rel", "").lower().split())
        href = attr_map.get("href", "").strip()
        link_type = attr_map.get("type", "").lower().strip()
        if "canonical" in rels and href:
            self.canonicals.append(href)
        if "alternate" in rels and link_type == "text/markdown" and href:
            self.md_alternates.append(href)
        if href and not (rels & {"canonical", "preconnect", "dns-prefetch"}):
            self.links.append(LinkRef(tag="link", attr="href", value=href))

    def _handle_anchor_tag(self, attr_map: dict[str, str], classes: set[str]) -> None:
        href = attr_map.get("href", "").strip()
        is_virtual = bool(set(attr_map) & VIRTUAL_FILTER_ATTRS) and href.startswith("#")
        if href:
            self.links.append(LinkRef(tag="a", attr="href", value=href, is_virtual_filter=is_virtual))
        if "cite-ref" in classes:
            self.cite_refs.append(
                CiteRef(
                    href=href,
                    title=attr_map.get("data-cite-title", "").strip(),
                    loc=attr_map.get("data-cite-loc", "").strip(),
                    excerpt=attr_map.get("data-cite-excerpt", "").strip(),
                )
            )

    def _handle_media_or_script_tag(self, tag: str, attr_map: dict[str, str]) -> None:
        src = attr_map.get("src", "").strip()
        if src:
            self.links.append(LinkRef(tag=tag, attr="src", value=src))
        if tag == "script" and attr_map.get("type", "").lower().strip() == "application/ld+json":
            self._in_jsonld = True
            self._jsonld_buf = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        classes = set(attr_map.get("class", "").split())

        elem_id = attr_map.get("id", "").strip()
        if elem_id:
            self.ids.add(elem_id)

        self._record_extractor_traps(tag, attr_map, classes)

        if tag == "title":
            self._in_title = True
            self._title_buf = []
        elif tag == "meta":
            self._handle_meta_tag(attr_map)
        elif tag == "link":
            self._handle_link_tag(attr_map)
        elif tag == "a":
            self._handle_anchor_tag(attr_map, classes)
        elif tag in {"img", "script", "source", "iframe"}:
            self._handle_media_or_script_tag(tag, attr_map)

        if "page-ref" in classes:
            self._page_ref_depth += 1
            if self._page_ref_depth == 1:
                self._page_ref_buf = []

        if tag not in VOID_HTML_TAGS:
            self.stack.append((tag, classes))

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
        if self._in_canvas:
            self._canvas_buf.append(data)
        if self._page_ref_depth > 0:
            self._page_ref_buf.append(data)


def _node_types(node: Any) -> set[str]:
    if not isinstance(node, dict):
        return set()
    node_type = node.get("@type")
    if isinstance(node_type, str):
        return {node_type}
    if isinstance(node_type, list):
        return {str(item) for item in node_type}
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
    return lower.startswith(("http://", "https://", "//", "mailto:", "tel:", "data:", "javascript:")) or url == ""


def _resolve_internal_target(site_dir: Path, current_page: Path, raw_ref: str) -> tuple[Path | None, str]:
    """Resolve an internal href/src to a file under site_dir plus optional #fragment."""
    parsed = urllib.parse.urlsplit(raw_ref)
    fragment = urllib.parse.unquote(parsed.fragment)
    raw_path = urllib.parse.unquote(parsed.path)

    if not raw_path:
        return current_page, fragment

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


def _parse_built_html_pages(site_dir: Path, html_files: list[Path]) -> dict[Path, PageAuditParser]:
    parsed_pages: dict[Path, PageAuditParser] = {}
    gsc_rel = Path(GSC_FILENAME)
    for html_path in html_files:
        rel = html_path.relative_to(site_dir)
        raw = html_path.read_text(encoding="utf-8", errors="ignore")
        if rel == gsc_rel or (rel.parent == Path() and raw.lstrip().startswith("google-site-verification:")):
            continue
        parser = PageAuditParser()
        parser.feed(raw)
        parser.close()
        parsed_pages[html_path.resolve()] = parser
    return parsed_pages


def _validate_home_jsonld(loaded_docs: list[Any]) -> list[str]:
    graph_nodes: list[dict[str, Any]] = []
    for doc in loaded_docs:
        if isinstance(doc, dict) and isinstance(doc.get("@graph"), list):
            graph_nodes.extend(n for n in doc["@graph"] if isinstance(n, dict))

    types_present: set[str] = set()
    person_nodes: list[dict[str, Any]] = []
    profile_nodes: list[dict[str, Any]] = []
    for node in graph_nodes:
        ntypes = _node_types(node)
        types_present.update(ntypes)
        if "Person" in ntypes:
            person_nodes.append(node)
        if "ProfilePage" in ntypes:
            profile_nodes.append(node)

    errors = [
        f"index.html: JSON-LD @graph missing '{req}'"
        for req in ("WebSite", "ProfilePage", "Person")
        if req not in types_present
    ]
    if person_nodes and not any(_same_as_contains(p.get("sameAs"), EXPECTED_SCHOLAR_ID) for p in person_nodes):
        errors.append(f"index.html: JSON-LD Person.sameAs missing Google Scholar ID '{EXPECTED_SCHOLAR_ID}'")
    if profile_nodes and not any(_ref_contains_person(p.get("mainEntity")) for p in profile_nodes):
        errors.append("index.html: JSON-LD ProfilePage.mainEntity does not reference '#person'")
    return errors


def _validate_note_jsonld(rel_str: str, loaded_docs: list[Any]) -> list[str]:
    nodes: list[dict[str, Any]] = []
    for doc in loaded_docs:
        if not isinstance(doc, dict):
            continue
        if isinstance(doc.get("@graph"), list):
            nodes.extend(n for n in doc["@graph"] if isinstance(n, dict))
        else:
            nodes.append(doc)
    tech_articles = [n for n in nodes if "TechArticle" in _node_types(n)]
    if not tech_articles:
        return [f"{rel_str}: JSON-LD missing 'TechArticle'"]
    if not any(_ref_contains_person(a.get("author")) for a in tech_articles):
        return [f"{rel_str}: JSON-LD TechArticle.author does not reference '#person'"]
    return []


def _validate_canonical_url(rel_str: str, canonicals: list[str]) -> list[str]:
    if not canonicals:
        return [f'{rel_str}: missing <link rel="canonical">']
    canon = canonicals[0]
    errors: list[str] = []
    if not canon.startswith("https://"):
        errors.append(f"{rel_str}: canonical must be absolute HTTPS, got {canon!r}")
    if not canon.endswith("/"):
        errors.append(f"{rel_str}: canonical must end with trailing '/', got {canon!r}")
    if "index.html" in canon:
        errors.append(f"{rel_str}: canonical must not contain 'index.html', got {canon!r}")
    return errors


def _validate_page_head_meta(
    rel_str: str,
    parser: PageAuditParser,
    titles_seen: dict[str, str],
    descs_seen: dict[str, str],
) -> list[str]:
    errors: list[str] = []
    title = parser.titles[0] if parser.titles else ""
    if not title:
        errors.append(f"{rel_str}: missing or empty <title>")
    elif title in titles_seen:
        errors.append(f"{rel_str}: duplicate <title> {title!r} (also on {titles_seen[title]})")
    else:
        titles_seen[title] = rel_str

    desc = parser.meta_descriptions[0] if parser.meta_descriptions else ""
    if not desc:
        errors.append(f'{rel_str}: missing or empty <meta name="description">')
    elif desc in descs_seen:
        errors.append(f"{rel_str}: duplicate meta description (also on {descs_seen[desc]})")
    else:
        descs_seen[desc] = rel_str

    errors.extend(_validate_canonical_url(rel_str, parser.canonicals))
    if not parser.og_images or not parser.og_images[0].startswith("https://"):
        errors.append(f"{rel_str}: missing absolute HTTPS og:image")
    return errors


def _validate_page_jsonld(rel: Path, rel_str: str, parser: PageAuditParser) -> list[str]:
    if not parser.jsonld_blocks:
        return [f'{rel_str}: missing <script type="application/ld+json">']

    errors: list[str] = []
    loaded_docs: list[Any] = []
    for idx, raw_json in enumerate(parser.jsonld_blocks):
        try:
            loaded_docs.append(json.loads(raw_json))
        except json.JSONDecodeError as exc:
            errors.append(f"{rel_str}: invalid JSON-LD block #{idx + 1}: {exc}")

    if rel_str == "index.html" and loaded_docs:
        errors.extend(_validate_home_jsonld(loaded_docs))
    elif len(rel.parts) == 3 and rel.parts[0] == "notes" and rel.parts[2] == "index.html" and loaded_docs:
        errors.extend(_validate_note_jsonld(rel_str, loaded_docs))
    return errors


def _check_seo_and_jsonld(site_dir: Path, parsed_pages: dict[Path, PageAuditParser], reporter: Reporter) -> None:
    seo_errors: list[str] = []
    titles_seen: dict[str, str] = {}
    descs_seen: dict[str, str] = {}
    site_root = site_dir.resolve()

    for abs_path, parser in parsed_pages.items():
        rel = abs_path.relative_to(site_root)
        rel_str = rel.as_posix()
        if rel_str in {"index.html", "publications/index.html"} and parser.citation_metas:
            seo_errors.append(
                f"{rel_str}: forbidden Highwire citation_* meta tag(s) on multi-paper page: {parser.citation_metas}"
            )
        if rel_str == "404.html":
            continue
        seo_errors.extend(_validate_page_head_meta(rel_str, parser, titles_seen, descs_seen))
        seo_errors.extend(_validate_page_jsonld(rel, rel_str, parser))

    if seo_errors:
        reporter.failed("SEO & JSON-LD", f"{len(seo_errors)} SEO/schema error(s)", seo_errors)
    else:
        reporter.passed("SEO & JSON-LD", f"{len(titles_seen)} page(s) verified (titles, canonicals, OG, JSON-LD)")


def _check_extractor_readability(
    site_dir: Path,
    parsed_pages: dict[Path, PageAuditParser],
    reporter: Reporter,
) -> None:
    extractor_errors: list[str] = []
    site_root = site_dir.resolve()
    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_root).as_posix()
        if parser.aside_in_p_count:
            extractor_errors.append(f"{rel_str}: {parser.aside_in_p_count} <aside> nested inside <p>")
        extractor_errors.extend(f"{rel_str}: {err} (trafilatura deletion trap)" for err in parser.time_in_prose_errors)
        extractor_errors.extend(f"{rel_str}: {err}" for err in parser.canvas_errors)
        if parser.has_static_cmdk:
            extractor_errors.append(f"{rel_str}: pre-rendered .cmdk-backdrop modal found in static HTML")

    if extractor_errors:
        reporter.failed("AI-Bot Readability", f"{len(extractor_errors)} extractor trap(s)", extractor_errors)
    else:
        reporter.passed(
            "AI-Bot Readability", "0 extractor traps (<aside>/<p>, <time>, <canvas>, static .cmdk-backdrop)"
        )


def _audit_page_internal_links(
    site_dir: Path,
    abs_path: Path,
    rel_str: str,
    parser: PageAuditParser,
    parsed_pages: dict[Path, PageAuditParser],
) -> tuple[int, list[str]]:
    count = 0
    errors: list[str] = []
    site_root = site_dir.resolve()
    for ref in parser.links:
        if _is_external_or_ignored_ref(ref.value) or ref.is_virtual_filter:
            continue
        count += 1
        target, fragment = _resolve_internal_target(site_dir, abs_path, ref.value)
        if target is None or not target.is_file():
            errors.append(f"{rel_str}: broken internal {ref.tag}[{ref.attr}]={ref.value!r}")
            continue
        if fragment:
            target_parser = parsed_pages.get(target.resolve())
            if target_parser is not None and fragment not in target_parser.ids:
                target_rel = target.relative_to(site_root).as_posix()
                errors.append(f"{rel_str}: broken anchor {ref.value!r} (#{fragment} missing on {target_rel})")
    return count, errors


def _audit_page_cite_refs(rel_str: str, parser: PageAuditParser) -> list[str]:
    errors: list[str] = []
    for cite in parser.cite_refs:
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
            errors.append(f"{rel_str}: a.cite-ref ({cite.href}) missing {', '.join(missing)}")
    return errors


def _check_internal_links_and_cites(
    site_dir: Path,
    parsed_pages: dict[Path, PageAuditParser],
    reporter: Reporter,
) -> None:
    link_errors: list[str] = []
    cite_errors: list[str] = []
    total_internal_links = 0
    total_cite_refs = 0
    site_root = site_dir.resolve()

    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_root).as_posix()
        link_count, page_link_errs = _audit_page_internal_links(site_dir, abs_path, rel_str, parser, parsed_pages)
        total_internal_links += link_count
        link_errors.extend(page_link_errs)
        total_cite_refs += len(parser.cite_refs)
        cite_errors.extend(_audit_page_cite_refs(rel_str, parser))

    lib_parser = parsed_pages.get((site_dir / "library/index.html").resolve())
    lib_refs = [t for t in lib_parser.page_ref_texts if t] if lib_parser is not None else []
    if lib_parser is None:
        cite_errors.append("library/index.html: missing built Library page")
    elif not lib_refs:
        cite_errors.append("library/index.html: no non-empty .page-ref coordinates found")

    if link_errors:
        reporter.failed("Internal Links", f"{len(link_errors)} broken link(s)/anchor(s)", link_errors)
    else:
        reporter.passed("Internal Links", f"{total_internal_links} internal links & #anchors resolved cleanly")

    if cite_errors:
        reporter.failed("Citations & Provenance", f"{len(cite_errors)} citation/page-ref issue(s)", cite_errors)
    else:
        reporter.passed(
            "Citations & Provenance",
            f"{total_cite_refs} .cite-ref links & {len(lib_refs)} library .page-ref spans valid",
        )


def _check_robots_txt(site_dir: Path) -> list[str]:
    robots_path = site_dir / "robots.txt"
    if not robots_path.is_file():
        return ["Missing _site/robots.txt"]

    errors: list[str] = []
    in_star = False
    saw_star = False
    star_disallows_all = False
    has_sitemap = False

    for raw_line in robots_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        low = line.lower()
        if low.startswith("content-signal:"):
            errors.append("robots.txt: contains non-RFC-9309 Content-Signal directive")
        elif low.startswith("user-agent:"):
            in_star = line.split(":", 1)[1].strip() == "*"
            saw_star = saw_star or in_star
        elif in_star and low.startswith("disallow:") and line.split(":", 1)[1].strip() == "/":
            star_disallows_all = True
        elif low.startswith("sitemap:") and line.split(":", 1)[1].strip().startswith("https://"):
            has_sitemap = True

    if not saw_star:
        errors.append("robots.txt: missing 'User-agent: *'")
    if star_disallows_all:
        errors.append("robots.txt: 'User-agent: *' blocks '/' with 'Disallow: /'")
    if not has_sitemap:
        errors.append("robots.txt: missing absolute HTTPS 'Sitemap:' line")
    return errors


def _check_sitemap_xml(site_dir: Path) -> tuple[int, list[str]]:
    sitemap_path = site_dir / "sitemap.xml"
    if not sitemap_path.is_file():
        return 0, ["Missing _site/sitemap.xml"]

    try:
        sm_root = ET.fromstring(sitemap_path.read_text(encoding="utf-8"))  # noqa: S314
    except ET.ParseError as exc:
        return 0, [f"sitemap.xml: invalid XML ({exc})"]

    locs = [(el.text or "").strip() for el in sm_root.iter() if el.tag.endswith("}loc") or el.tag == "loc"]
    if not locs:
        return 0, ["sitemap.xml: contains 0 <loc> entries"]

    errors: list[str] = []
    for loc in locs:
        if "404.html" in loc:
            errors.append(f"sitemap.xml: must not contain 404.html ({loc})")
        if loc.lower().endswith(".md"):
            errors.append(f"sitemap.xml: must not contain .md mirror URL ({loc})")
        if not loc.startswith("https://"):
            errors.append(f"sitemap.xml: non-HTTPS URL ({loc})")
    return len(locs), errors


def _check_feed_xml(site_dir: Path) -> tuple[int, list[str]]:
    feed_path = site_dir / "feed.xml"
    if not feed_path.is_file():
        return 0, ["Missing _site/feed.xml"]

    try:
        feed_root = ET.fromstring(feed_path.read_text(encoding="utf-8"))  # noqa: S314
    except ET.ParseError as exc:
        return 0, [f"feed.xml: invalid XML ({exc})"]

    atom_ns = "{http://www.w3.org/2005/Atom}"
    errors: list[str] = []
    if feed_root.tag != f"{atom_ns}feed":
        errors.append(f"feed.xml: root tag is {feed_root.tag!r}, expected Atom 1.0 '{atom_ns}feed'")

    entries = feed_root.findall(f"{atom_ns}entry")
    if not entries:
        errors.append("feed.xml: Atom feed contains 0 <entry> elements")
    for idx, entry in enumerate(entries):
        if not (entry.findtext(f"{atom_ns}title") or "").strip():
            errors.append(f"feed.xml: entry #{idx + 1} missing <title>")
        if not (entry.findtext(f"{atom_ns}id") or "").strip():
            errors.append(f"feed.xml: entry #{idx + 1} missing <id>")
    return len(entries), errors


def _check_llms_index(site_dir: Path) -> list[str]:
    llms_path = site_dir / "llms.txt"
    if not llms_path.is_file():
        return ["Missing _site/llms.txt"]

    errors: list[str] = []
    llms_raw = llms_path.read_text(encoding="utf-8", errors="ignore")
    if "<!doctype html" in llms_raw.lower() or "<html" in llms_raw.lower():
        errors.append("llms.txt: contains HTML wrapper instead of plain Markdown")
    non_empty = [line.strip() for line in llms_raw.splitlines() if line.strip()]
    h1_idx = next((i for i, line in enumerate(non_empty) if line.startswith("# ")), -1)
    bq_idx = next((i for i, line in enumerate(non_empty) if line.startswith("> ")), -1)
    h2_indices = [i for i, line in enumerate(non_empty) if line.startswith("## ")]
    if h1_idx != 0:
        errors.append("llms.txt: must begin with '# ' H1 heading (llmstxt.org)")
    if bq_idx < 0 or (h2_indices and bq_idx > h2_indices[0]):
        errors.append("llms.txt: missing '> ' blockquote summary before '## ' sections")
    if not h2_indices:
        errors.append("llms.txt: missing '## ' H2 sections")
    return errors


def _check_llms_full(site_dir: Path) -> list[str]:
    llms_full_path = site_dir / "llms-full.txt"
    if not llms_full_path.is_file():
        return ["Missing _site/llms-full.txt"]
    errors: list[str] = []
    full_raw = llms_full_path.read_text(encoding="utf-8", errors="ignore").strip()
    if len(full_raw) < 200:
        errors.append(f"llms-full.txt: unexpectedly small ({len(full_raw)} chars)")
    if "<!doctype html" in full_raw.lower():
        errors.append("llms-full.txt: contains HTML wrapper instead of plain Markdown")
    return errors


def _check_llms_files(site_dir: Path) -> list[str]:
    return _check_llms_index(site_dir) + _check_llms_full(site_dir)


def _validate_markdown_mirror_file(site_root: Path, target: Path) -> list[str]:
    rel = target.relative_to(site_root).as_posix()
    md_raw = target.read_text(encoding="utf-8", errors="ignore")
    low = md_raw.lstrip().lower()
    if not low:
        return [f"{rel}: empty .md mirror"]
    if "<!doctype html" in low or low.startswith("<html"):
        return [f"{rel}: .md mirror wrapped in HTML instead of raw Markdown!"]
    if not re.search(r"^#\s+\S", md_raw, re.MULTILINE):
        return [f"{rel}: .md mirror missing Markdown '# ' heading"]
    return []


def _check_markdown_alternates(site_dir: Path, parsed_pages: dict[Path, PageAuditParser]) -> tuple[int, list[str]]:
    errors: list[str] = []
    checked: set[Path] = set()
    site_root = site_dir.resolve()

    for abs_path, parser in parsed_pages.items():
        rel_str = abs_path.relative_to(site_root).as_posix()
        if rel_str != "404.html" and not parser.md_alternates:
            errors.append(f'{rel_str}: missing <link rel="alternate" type="text/markdown">')
        for md_href in parser.md_alternates:
            target, _ = _resolve_internal_target(site_dir, abs_path, md_href)
            if target is None or not target.is_file():
                errors.append(f"{rel_str}: markdown alternate {md_href!r} does not exist in _site/")
                continue
            if target in checked:
                continue
            checked.add(target)
            errors.extend(_validate_markdown_mirror_file(site_root, target))
    return len(checked), errors


def _check_bot_artifacts(site_dir: Path, parsed_pages: dict[Path, PageAuditParser], reporter: Reporter) -> None:
    bot_errors: list[str] = []
    bot_errors.extend(_check_robots_txt(site_dir))
    sitemap_count, sitemap_errs = _check_sitemap_xml(site_dir)
    bot_errors.extend(sitemap_errs)
    feed_entries, feed_errs = _check_feed_xml(site_dir)
    bot_errors.extend(feed_errs)
    bot_errors.extend(_check_llms_files(site_dir))
    md_count, md_errs = _check_markdown_alternates(site_dir, parsed_pages)
    bot_errors.extend(md_errs)

    if bot_errors:
        reporter.failed("Bot Artifacts", f"{len(bot_errors)} bot-artifact issue(s)", bot_errors)
    else:
        reporter.passed(
            "Bot Artifacts",
            f"robots.txt, sitemap.xml ({sitemap_count} URLs), feed.xml ({feed_entries} entries), "
            f"llms*.txt, {md_count} raw .md mirrors",
        )


def check_built_site(site_dir: Path, reporter: Reporter) -> None:
    html_files = sorted(site_dir.rglob("*.html"))
    if not html_files:
        reporter.failed("Built Site HTML", f"No .html files found in {site_dir}", ["Run 'just build' first"])
        return

    parsed_pages = _parse_built_html_pages(site_dir, html_files)
    _check_seo_and_jsonld(site_dir, parsed_pages, reporter)
    _check_extractor_readability(site_dir, parsed_pages, reporter)
    _check_internal_links_and_cites(site_dir, parsed_pages, reporter)
    _check_bot_artifacts(site_dir, parsed_pages, reporter)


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
        hits.extend(" ".join(match.group(0).split())[:80] for match in regex.finditer(cleaned))
    return hits


def _check_js_syntax(repo_root: Path, node_bin: str | None, *, strict_js: bool, reporter: Reporter) -> None:
    js_root = repo_root / "assets/js"
    js_files = sorted(js_root.rglob("*.js")) if js_root.is_dir() else []
    if not js_files:
        reporter.skipped("JS Syntax", "No .js files found under assets/js/")
        return
    if not node_bin:
        if strict_js:
            reporter.failed("JS Syntax", "node not found (--strict-js)", ["Install Node 18+ or add node to PATH"])
        else:
            reporter.skipped("JS Syntax", f"node not found ({len(js_files)} JS file(s) skipped)")
        return

    js_errors: list[str] = []
    for js_path in js_files:
        proc = subprocess.run([node_bin, "--check", str(js_path)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            js_errors.append(f"{js_path.relative_to(repo_root)}: {(proc.stderr or proc.stdout).strip()}")

    if js_errors:
        reporter.failed("JS Syntax", f"{len(js_errors)} JS syntax failure(s)", js_errors)
    else:
        reporter.passed("JS Syntax", f"{len(js_files)} JS file(s) passed node --check")


def _scan_scss_color_tokens(repo_root: Path) -> tuple[int, list[str]]:
    sass_dir = repo_root / "_sass"
    if not sass_dir.is_dir():
        return 0, []
    checked = 0
    errors: list[str] = []
    for scss_path in sorted(sass_dir.rglob("*.scss")):
        if scss_path.name == "tokens.scss":
            continue
        checked += 1
        raw = scss_path.read_text(encoding="utf-8", errors="ignore")
        rel = scss_path.relative_to(repo_root)
        errors.extend(
            f"{rel}: literal color outside tokens.scss ({hit})"
            for hit in _find_literal_colors(raw, strip_token_blocks=False, is_scss=True)
        )
    return checked, errors


def _check_css_color_tokens(repo_root: Path, site_dir: Path | None, reporter: Reporter) -> None:
    scss_checked, color_errors = _scan_scss_color_tokens(repo_root)
    built_css = (site_dir / "assets/css/main.css") if site_dir is not None else None
    built_css_checked = built_css is not None and built_css.is_file()
    if built_css is not None and built_css_checked:
        raw_css = built_css.read_text(encoding="utf-8", errors="ignore")
        color_errors.extend(
            f"_site/assets/css/main.css: literal color outside :root/[data-theme=dark] ({hit})"
            for hit in _find_literal_colors(raw_css, strip_token_blocks=True, is_scss=False)
        )

    if scss_checked == 0 and not built_css_checked:
        reporter.skipped("CSS Color Tokens", "No _sass/*.scss or built _site/assets/css/main.css found")
    elif color_errors:
        reporter.failed("CSS Color Tokens", f"{len(color_errors)} literal color violation(s)", color_errors)
    else:
        parts = ([f"{scss_checked} SCSS partial(s)"] if scss_checked else []) + (
            ["built main.css"] if built_css_checked else []
        )
        reporter.passed("CSS Color Tokens", f"0 literal colors outside tokens ({' + '.join(parts)})")


def _stage_sloplint_targets(site_dir: Path, stage_dir: Path) -> tuple[list[str], dict[str, str]]:
    """Stage built HTML + CSS with relative stylesheet hrefs so sloplint.mjs resolves main.css."""
    skip_pages = {"404.html", GSC_FILENAME, "news/index.html"}
    staged_targets: list[str] = []
    display_map: dict[str, str] = {}

    built_css = site_dir / "assets/css/main.css"
    staged_css: Path | None = None
    if built_css.is_file():
        staged_css = stage_dir / "assets/css/main.css"
        staged_css.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(built_css, staged_css)
        display_map[str(staged_css)] = f"{site_dir.name}/assets/css/main.css"

    for html_path in sorted(site_dir.rglob("*.html")):
        rel = html_path.relative_to(site_dir)
        rel_str = rel.as_posix()
        if rel_str in skip_pages:
            continue
        staged_html = stage_dir / rel
        staged_html.parent.mkdir(parents=True, exist_ok=True)
        raw_html = html_path.read_text(encoding="utf-8", errors="ignore")
        if staged_css is not None:
            rel_css = os.path.relpath(staged_css, staged_html.parent).replace(os.sep, "/")
            raw_html = raw_html.replace('href="/assets/css/main.css"', f'href="{rel_css}"')
        staged_html.write_text(raw_html, encoding="utf-8")
        staged_targets.append(str(staged_html))
        display_map[str(staged_html)] = f"{site_dir.name}/{rel_str}"

    if staged_css is not None:
        staged_targets.append(str(staged_css))
    return staged_targets, display_map


def _check_hallmark_sloplint(site_dir: Path | None, node_bin: str | None, reporter: Reporter) -> None:
    if not HALLMARK_SLOPLINT.is_file():
        reporter.skipped("Hallmark sloplint", f"Not installed locally ({HALLMARK_SLOPLINT})")
        return
    if not node_bin:
        reporter.skipped("Hallmark sloplint", "node not found on PATH")
        return
    if site_dir is None:
        reporter.skipped("Hallmark sloplint", "Requires built _site/ HTML + CSS")
        return

    with tempfile.TemporaryDirectory(prefix="sloplint-stage-") as tmp_dir:
        lint_targets, display_map = _stage_sloplint_targets(site_dir, Path(tmp_dir))
        if not lint_targets:
            reporter.skipped("Hallmark sloplint", "No built HTML/CSS targets found in _site/")
            return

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
            f"{f.get('grade')} {f.get('gate')} {display_map.get(str(f.get('file')), f.get('file'))}:{f.get('line')} "
            f"{f.get('evidence')}"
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


def check_js_and_design(repo_root: Path, site_dir: Path | None, strict_js: bool, reporter: Reporter) -> None:
    node_bin = find_node()
    _check_js_syntax(repo_root, node_bin, strict_js=strict_js, reporter=reporter)
    _check_css_color_tokens(repo_root, site_dir, reporter)
    _check_hallmark_sloplint(site_dir, node_bin, reporter)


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


def _resolve_site_dir(
    repo_root: Path,
    *,
    source_only: bool,
    raw_site_dir: Path | None,
    reporter: Reporter,
) -> tuple[Path | None, bool]:
    if source_only:
        return None, True
    if raw_site_dir is not None:
        candidate = raw_site_dir if raw_site_dir.is_absolute() else (repo_root / raw_site_dir)
        if not candidate.is_dir():
            reporter.failed(
                "Built Site", f"Requested --site-dir does not exist: {candidate}", ["Run 'just build' first"]
            )
            return None, False
        return candidate.resolve(), True
    default_site = repo_root / "_site"
    return (default_site.resolve() if default_site.is_dir() else None), True


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    repo_root = Path(args.repo_root).resolve()
    raw_site_dir = Path(args.site_dir) if args.site_dir is not None else None
    use_color = not bool(args.no_color) and (
        sys.stdout.isatty() or bool(os.environ.get("FORCE_COLOR")) or os.environ.get("GITHUB_ACTIONS") == "true"
    )
    reporter = Reporter(use_color=use_color)

    site_dir, ok = _resolve_site_dir(
        repo_root,
        source_only=bool(args.source_only),
        raw_site_dir=raw_site_dir,
        reporter=reporter,
    )
    if not ok:
        reporter.render()
        return 1

    check_data_and_frontmatter(repo_root, reporter)
    check_profile_and_leaks(repo_root, site_dir, reporter)

    if site_dir is not None:
        check_built_site(site_dir, reporter)
    else:
        reason = "--source-only requested" if args.source_only else "_site/ not present; run 'just build' for full gate"
        reporter.skipped("Built Site SEO/Bot", reason)

    check_js_and_design(repo_root, site_dir, bool(args.strict_js), reporter)
    reporter.render()
    return 1 if reporter.has_failures() else 0


if __name__ == "__main__":
    raise SystemExit(main())
