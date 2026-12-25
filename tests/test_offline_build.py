"""Offline Jekyll build, artifact completeness, leak-prevention, and determinism tests."""

from __future__ import annotations

import re
from pathlib import Path

from site_helpers import (
    GSC_FILENAME,
    REPO_ROOT,
    BuildArtifact,
    PageSnapshot,
    build_jekyll_site,
)

CORE_HTML_ROUTES: tuple[str, ...] = (
    "index.html",
    "projects/index.html",
    "library/index.html",
    "notes/index.html",
    "cv/index.html",
    "colophon/index.html",
    "publications/index.html",
    "news/index.html",
    "404.html",
)

CORE_MD_MIRRORS: tuple[str, ...] = (
    "index.md",
    "projects.md",
    "library.md",
    "notes.md",
    "cv.md",
    "colophon.md",
)

BOT_ARTIFACTS: tuple[str, ...] = (
    "robots.txt",
    "sitemap.xml",
    "feed.xml",
    "llms.txt",
    "llms-full.txt",
    GSC_FILENAME,
)

FORBIDDEN_BUILT_PATHS: tuple[str, ...] = (
    ".agents",
    ".bundle",
    ".claude",
    ".complexipy_cache",
    ".gitleaks.toml",
    ".hypothesis",
    ".impeccable.md",
    ".mise.toml",
    ".pre-commit-config.yaml",
    ".pytest_cache",
    ".ruff_cache",
    ".venv",
    "AGENTS.md",
    "CLAUDE.local.md",
    "CLAUDE.md",
    "Gemfile",
    "Gemfile.lock",
    "LICENSE",
    "README.md",
    "_data",
    "_includes",
    "_layouts",
    "_notes",
    "_plugins",
    "_sass",
    "assets/json/resume.json",
    "justfile",
    "node_modules",
    "pyproject.toml",
    "requirements.txt",
    "scripts",
    "tests",
    "uv.lock",
    "vendor",
)

_LIQUID_ERROR_RE = re.compile(r"Liquid\s+(?:Exception|Warning|syntax\s+error)", re.IGNORECASE)
_UNRENDERED_LIQUID_RE = re.compile(r"\{\{|\}\}|\{%|%\}")
_BUILT_TEXT_SUFFIXES = frozenset({".html", ".xml", ".txt", ".md", ".css"})


def _note_slugs() -> list[str]:
    notes_dir = REPO_ROOT / "_notes"
    return sorted(p.stem for p in notes_dir.glob("*.md"))


def test_jekyll_builds_offline_without_liquid_errors(built_site_artifact: BuildArtifact) -> None:
    combined = f"{built_site_artifact.stdout}\n{built_site_artifact.stderr}"
    assert built_site_artifact.site_dir.is_dir()
    assert not _LIQUID_ERROR_RE.search(combined), f"Liquid warning/error during offline build:\n{combined}"


def test_expected_canonical_routes_mirrors_and_bot_artifacts_exist(built_site: Path) -> None:
    missing: list[str] = []

    for rel in (*CORE_HTML_ROUTES, *CORE_MD_MIRRORS, *BOT_ARTIFACTS, "assets/css/main.css"):
        target = built_site / rel
        if not target.is_file() or target.stat().st_size == 0:
            missing.append(rel)

    slugs = _note_slugs()
    assert slugs, "Expected at least one note in _notes/*.md"
    for slug in slugs:
        for rel in (f"notes/{slug}/index.html", f"notes/{slug}.md"):
            target = built_site / rel
            if not target.is_file() or target.stat().st_size == 0:
                missing.append(rel)

    assert not missing, f"Missing or empty built site artifacts: {missing}"


def test_zero_unrendered_liquid_tags_in_built_artifacts(built_site: Path) -> None:
    leaks: list[str] = []
    for path in sorted(built_site.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in _BUILT_TEXT_SUFFIXES:
            continue
        text = path.read_text(encoding="utf-8")
        match = _UNRENDERED_LIQUID_RE.search(text)
        if match:
            rel = path.relative_to(built_site).as_posix()
            leaks.append(f"{rel}: unrendered Liquid token {match.group(0)!r}")

    assert not leaks, "Unrendered Liquid tags found in built output:\n" + "\n".join(leaks)


def test_no_private_or_qa_files_leak_into_built_site(built_site: Path) -> None:
    leaked = [rel for rel in FORBIDDEN_BUILT_PATHS if (built_site / rel).exists()]
    assert not leaked, f"Private/QA/source files leaked into built site: {leaked}"


def test_markdown_mirrors_are_raw_markdown_with_h1(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    md_files = sorted(built_site.rglob("*.md"))
    assert md_files, "Expected generated .md mirrors in built site"

    errors: list[str] = []
    for md_path in md_files:
        rel = md_path.relative_to(built_site).as_posix()
        raw = md_path.read_text(encoding="utf-8")
        low = raw.lstrip().lower()
        if not low:
            errors.append(f"{rel}: empty .md mirror")
        elif "<!doctype html" in low or low.startswith("<html"):
            errors.append(f"{rel}: wrapped in HTML instead of raw Markdown")
        elif not re.search(r"^#\s+\S", raw, re.MULTILINE):
            errors.append(f"{rel}: missing Markdown '# ' H1 heading")
        if "{%" in raw or "{{" in raw:
            errors.append(f"{rel}: contains raw Liquid tag")

    declared_mirrors: set[Path] = set()
    for page in parsed_pages.values():
        if page.rel_path == "404.html":
            continue
        assert page.md_alternates, f"{page.rel_path}: missing <link rel='alternate' type='text/markdown'>"
        for href in page.md_alternates:
            target = (built_site / href.lstrip("/")).resolve()
            assert target.is_file(), f"{page.rel_path}: declared markdown mirror {href!r} missing"
            declared_mirrors.add(target)

    built_set = {p.resolve() for p in md_files}
    undeclared = sorted(p.relative_to(built_site).as_posix() for p in (built_set - declared_mirrors))
    assert not undeclared, f"Orphaned .md mirror(s) not declared by any page: {undeclared}"
    assert not errors, "Invalid .md mirrors:\n" + "\n".join(errors)


def test_offline_build_is_byte_deterministic(built_site: Path, tmp_path: Path) -> None:
    second = build_jekyll_site(REPO_ROOT, tmp_path / "second-build").site_dir

    first_files = {p.relative_to(built_site).as_posix(): p for p in built_site.rglob("*") if p.is_file()}
    second_files = {p.relative_to(second).as_posix(): p for p in second.rglob("*") if p.is_file()}

    assert set(first_files) == set(second_files), (
        f"Non-deterministic file set: only_first={sorted(set(first_files) - set(second_files))}, "
        f"only_second={sorted(set(second_files) - set(first_files))}"
    )

    diffs = [rel for rel in sorted(first_files) if first_files[rel].read_bytes() != second_files[rel].read_bytes()]
    assert not diffs, f"Non-deterministic build bytes in: {diffs}"
