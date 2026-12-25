"""Session-scoped offline Jekyll build and parsed-page fixtures."""

from __future__ import annotations

from pathlib import Path

import pytest

from site_helpers import GSC_FILENAME, REPO_ROOT, BuildArtifact, PageSnapshot, build_jekyll_site, parse_html_page


@pytest.fixture(scope="session")
def built_site_artifact(tmp_path_factory: pytest.TempPathFactory) -> BuildArtifact:
    dest = tmp_path_factory.mktemp("jekyll-site")
    return build_jekyll_site(REPO_ROOT, dest)


@pytest.fixture(scope="session")
def built_site(built_site_artifact: BuildArtifact) -> Path:
    return built_site_artifact.site_dir


@pytest.fixture(scope="session")
def parsed_pages(built_site: Path) -> dict[Path, PageSnapshot]:
    pages: dict[Path, PageSnapshot] = {}
    for html_path in sorted(built_site.rglob("*.html")):
        rel = html_path.relative_to(built_site)
        raw = html_path.read_text(encoding="utf-8", errors="ignore")
        if rel == Path(GSC_FILENAME) or (rel.parent == Path() and raw.lstrip().startswith("google-site-verification:")):
            continue
        pages[html_path.resolve()] = parse_html_page(built_site, html_path)
    return pages
