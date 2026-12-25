"""Fault-injection and offline unit/contract tests for scripts/verify_site.py and scripts/check_links.py."""

from __future__ import annotations

from pathlib import Path

import pytest

import check_links
import qa_static
import verify_site
from site_helpers import write_minimal_valid_site


def _failed_gates(reporter: verify_site.Reporter) -> dict[str, list[str]]:
    return {r.gate: r.errors for r in reporter.results if r.status == "FAIL"}


def test_verify_site_passes_cleanly_on_minimal_valid_site(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    reporter = verify_site.Reporter(use_color=False)

    verify_site.check_data_and_frontmatter(repo, reporter)
    verify_site.check_profile_and_leaks(repo, site, reporter)
    verify_site.check_built_site(site, reporter)
    verify_site.check_js_and_design(repo, site, strict_js=False, reporter=reporter)

    non_sloplint_failures = {g: e for g, e in _failed_gates(reporter).items() if g != "Hallmark sloplint"}
    assert not non_sloplint_failures, f"Unexpected failures on valid synthetic site: {non_sloplint_failures}"


@pytest.mark.parametrize(
    ("fault_html", "expected_substr"),
    [
        ("<a href='/does-not-exist/'>Broken</a>", "broken internal a[href]"),
        ("<a href='/library/#missing-anchor'>Bad anchor</a>", "broken anchor"),
        ("<img src='/assets/img/dead.png' alt='dead'>", "broken internal img[src]"),
        ("<script src='/assets/js/dead.js'></script>", "broken internal script[src]"),
    ],
)
def test_verify_site_catches_broken_internal_links_and_dead_assets(
    tmp_path: Path,
    fault_html: str,
    expected_substr: str,
) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    index_path = site / "index.html"
    index_path.write_text(
        index_path.read_text(encoding="utf-8").replace("</main>", f"{fault_html}</main>"),
        encoding="utf-8",
    )

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_built_site(site, reporter)
    failures = _failed_gates(reporter)
    assert "Internal Links" in failures
    assert any(expected_substr in err for err in failures["Internal Links"])


def test_verify_site_catches_missing_and_html_wrapped_markdown_mirrors(tmp_path: Path) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    (site / "library.md").unlink()
    (site / "index.md").write_text("<!DOCTYPE html><html><body>wrong</body></html>", encoding="utf-8")

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_built_site(site, reporter)
    failures = _failed_gates(reporter)
    assert "Bot Artifacts" in failures
    joined = "\n".join(failures["Bot Artifacts"])
    assert "does not exist" in joined
    assert "wrapped in HTML" in joined


def test_verify_site_catches_private_leaks_phone_leaks_and_banned_strings(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    (site / "CLAUDE.md").write_text("internal doc\n", encoding="utf-8")
    (site / "scripts").mkdir(parents=True, exist_ok=True)
    (site / "scripts/leak.py").write_text("x = 1\n", encoding="utf-8")

    # Dynamically constructed secrets/banned tokens so test source contains zero raw hits
    phone = "-".join(("636", "236", "0739"))
    banned = "al-" + "folio"
    (site / "index.html").write_text(
        (site / "index.html").read_text(encoding="utf-8").replace("</main>", f"<p>{phone} {banned}</p></main>"),
        encoding="utf-8",
    )

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_profile_and_leaks(repo, site, reporter)
    failures = _failed_gates(reporter)
    assert "Private Site Leaks" in failures
    assert "Phone Redaction" in failures
    assert "Banned Strings" in failures


def test_verify_site_catches_seo_jsonld_and_scholar_citation_faults(tmp_path: Path) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    index_path = site / "index.html"
    index_html = index_path.read_text(encoding="utf-8")
    # Inject forbidden citation_title on homepage + break canonical trailing slash + corrupt JSON-LD
    mutated = index_html.replace(
        "<link rel='canonical' href='https://adamtrnguyen.github.io/'>",
        "<link rel='canonical' href='https://adamtrnguyen.github.io/index.html'>"
        "<meta name='citation_title' content='Forbidden Multi-Paper Tag'>",
    ).replace('"@context":"https://schema.org"', '"@context": BROKEN_JSON')
    index_path.write_text(mutated, encoding="utf-8")

    # Also duplicate <title> on library page
    lib_path = site / "library/index.html"
    lib_path.write_text(
        lib_path.read_text(encoding="utf-8").replace("Library | Adam Nguyen", "Adam Nguyen"),
        encoding="utf-8",
    )

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_built_site(site, reporter)
    failures = _failed_gates(reporter)
    assert "SEO & JSON-LD" in failures
    joined = "\n".join(failures["SEO & JSON-LD"])
    assert "citation_title" in joined
    assert "index.html" in joined
    assert "invalid JSON-LD" in joined
    assert "duplicate <title>" in joined


def test_verify_site_catches_ai_extractor_traps(tmp_path: Path) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    traps = (
        "<p>Bad <aside>nested</aside></p>"
        "<li class='news-item'><time>2026-01-01</time></li>"
        "<canvas>fallback text</canvas>"
        "<div class='cmdk-backdrop'></div>"
    )
    index_path = site / "index.html"
    index_path.write_text(
        index_path.read_text(encoding="utf-8").replace("</main>", f"{traps}</main>"),
        encoding="utf-8",
    )

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_built_site(site, reporter)
    failures = _failed_gates(reporter)
    assert "AI-Bot Readability" in failures
    joined = "\n".join(failures["AI-Bot Readability"])
    assert "<aside>" in joined
    assert "<time>" in joined
    assert "<canvas>" in joined
    assert ".cmdk-backdrop" in joined


def test_verify_site_catches_malformed_bot_artifacts(tmp_path: Path) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    (site / "robots.txt").write_text("User-agent: *\nDisallow: /\nContent-Signal: search=yes\n", encoding="utf-8")
    (site / "sitemap.xml").write_text(
        '<?xml version="1.0"?><urlset><url><loc>https://adamtrnguyen.github.io/404.html</loc></url></urlset>',
        encoding="utf-8",
    )
    (site / "feed.xml").write_text("<not-atom></not-atom>", encoding="utf-8")
    (site / "llms.txt").write_text("Missing heading and blockquote\n", encoding="utf-8")

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_built_site(site, reporter)
    failures = _failed_gates(reporter)
    assert "Bot Artifacts" in failures
    joined = "\n".join(failures["Bot Artifacts"])
    assert "robots.txt" in joined
    assert "sitemap.xml" in joined
    assert "feed.xml" in joined
    assert "llms.txt" in joined


def test_verify_site_catches_bad_note_frontmatter_and_literal_css_colors(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    (repo / "_notes/sample-note.md").write_text(
        "---\ntitle: Bad Note\ndate: 2026-10-01\nkind: blog\nrepro_stamp: 'a \u00b7 b'\nsummary: S\n---\nNo section.\n",
        encoding="utf-8",
    )
    (repo / "_sass/base.scss").write_text("body { color: #ff0000; }\n", encoding="utf-8")
    (site / "assets/css/main.css").write_text(
        ":root { --ok: #100F0F; }\nbody { background: rgba(10, 20, 30, 0.5); }\n",
        encoding="utf-8",
    )

    reporter = verify_site.Reporter(use_color=False)
    verify_site.check_data_and_frontmatter(repo, reporter)
    verify_site.check_js_and_design(repo, site, strict_js=False, reporter=reporter)
    failures = _failed_gates(reporter)
    assert "Notes Frontmatter" in failures
    assert "CSS Color Tokens" in failures
    assert len(failures["CSS Color Tokens"]) >= 2


def test_verify_site_cli_source_only_and_missing_site_dir(tmp_path: Path) -> None:
    repo, _ = write_minimal_valid_site(tmp_path)
    assert verify_site.main(["--repo-root", str(repo), "--source-only", "--no-color"]) == 0
    assert verify_site.main(["--repo-root", str(repo), "--site-dir", str(tmp_path / "missing"), "--no-color"]) == 1


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://arxiv.org/abs/2606.04261.", "https://arxiv.org/abs/2606.04261"),
        ("https://github.com/adamtrnguyen/pageground#readme,", "https://github.com/adamtrnguyen/pageground"),
        ("https://adamtrnguyen.github.io/projects/", None),
        ("https://fonts.googleapis.com/css2?family=Newsreader", None),
        ("https://schema.org/Person", None),
        ("https://example.com/{{ page.slug }}", None),
        ("http://example.com/insecure", None),
        ("/relative/path", None),
    ],
)
def test_check_links_clean_url_cases(raw: str, expected: str | None) -> None:
    assert check_links.clean_url(raw) == expected


@pytest.mark.parametrize(
    ("url", "code", "err", "expected_status"),
    [
        ("https://aclanthology.org/2026.emnlp-main.815/", 200, None, "PASS"),
        ("https://arxiv.org/abs/2606.04261", 302, None, "PASS"),
        ("https://aclanthology.org/2026.emnlp-main.815/", 404, "Not Found", "FAIL"),
        ("https://arxiv.org/abs/2606.04261", 403, "Forbidden", "FAIL"),
        ("https://github.com/adamtrnguyen/pageground", 429, "Too Many Requests", "FAIL"),
        ("https://www.linkedin.com/in/adamtrnguyen", 999, "Request denied", "WARN"),
        ("https://x.com/adamtrnguyen", 403, "Forbidden", "WARN"),
        ("https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents", 403, "Forbidden", "WARN"),
        ("https://www.linkedin.com/in/adamtrnguyen", 404, "Not Found", "FAIL"),
        ("https://example.org/doc", 429, "Rate limited", "WARN"),
        ("https://example.org/doc", None, "DNS error", "FAIL"),
    ],
)
def test_check_links_classify_response_matrix(
    url: str,
    code: int | None,
    err: str | None,
    expected_status: str,
) -> None:
    status, _ = check_links.classify_response(url, code, err)
    assert status == expected_status


def test_check_links_collect_external_urls_expands_yaml_notes_and_built_html(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    (repo / "_data/publications.yml").write_text(
        "- id: p1\n  arxiv: '2606.04261'\n  url: https://aclanthology.org/2026.emnlp-main.815/\n",
        encoding="utf-8",
    )
    (repo / "_data/socials.yml").write_text(
        "scholar_userid: YHndY6MAAAAJ\ngithub_username: adamtrnguyen\nlinkedin_username: adamtrnguyen\n",
        encoding="utf-8",
    )
    (repo / "_notes/sample-note.md").write_text(
        "See https://hamel.dev/blog/posts/evals-faq/#intro.\n",
        encoding="utf-8",
    )

    collected = check_links.collect_external_urls(repo, site)
    assert "https://arxiv.org/abs/2606.04261" in collected
    assert "https://aclanthology.org/2026.emnlp-main.815/" in collected
    assert "https://scholar.google.com/citations?user=YHndY6MAAAAJ" in collected
    assert "https://github.com/adamtrnguyen" in collected
    assert "https://www.linkedin.com/in/adamtrnguyen" in collected
    assert "https://hamel.dev/blog/posts/evals-faq/" in collected
    assert all("adamtrnguyen.github.io" not in u for u in collected)


def test_check_links_cli_handles_empty_repo_offline(tmp_path: Path) -> None:
    empty_repo = tmp_path / "empty"
    empty_repo.mkdir()
    assert check_links.main(["--repo-root", str(empty_repo), "--no-color"]) == 0


def test_qa_static_passes_cleanly_on_minimal_valid_site(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    assert qa_static.check_assets(repo, site).ok
    assert qa_static.check_html(site).ok
    assert qa_static.check_css(repo, site).ok
    assert qa_static.check_js(repo).ok
    assert qa_static.main(["all", "--repo-root", str(repo), "--site-dir", str(site)]) == 0


def test_qa_static_catches_dead_assets_and_broken_asset_refs(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    (repo / "assets/img/unused-stale.png").write_bytes(b"\x89PNG\r\n\x1a\n1234")
    (site / "index.html").write_text(
        (site / "index.html")
        .read_text(encoding="utf-8")
        .replace("</main>", "<img src='/assets/img/ghost.png'></main>"),
        encoding="utf-8",
    )

    report = qa_static.check_assets(repo, site)
    assert not report.ok
    joined = "\n".join(report.errors)
    assert "dead/unreferenced asset" in joined
    assert "broken asset reference" in joined


def test_qa_static_catches_html_structural_liquid_and_self_url_faults(tmp_path: Path) -> None:
    _, site = write_minimal_valid_site(tmp_path)
    mutated = (
        (site / "index.html")
        .read_text(encoding="utf-8")
        .replace(
            "</main>",
            "<span id='top'>dup</span><section><p>{{ site.broken }} "
            "https://adamtrnguyen.github.io/nonexistent-page/</p></main>",
        )
    )
    (site / "index.html").write_text(mutated, encoding="utf-8")

    report = qa_static.check_html(site)
    assert not report.ok
    joined = "\n".join(report.errors)
    assert "duplicate id='top'" in joined
    assert "unrendered Liquid" in joined
    assert "broken self-domain URL" in joined


def test_qa_static_catches_dead_css_tokens_invariants_and_js_hygiene(tmp_path: Path) -> None:
    repo, site = write_minimal_valid_site(tmp_path)
    (repo / "_sass/tokens.scss").write_text(":root { --color-ink: #100F0F; --dead-token: 1px; }\n", encoding="utf-8")
    (repo / "_sass/base.scss").write_text(
        "body { color: var(--color-ink); transition: all 200ms; width: 100vw; }\n",
        encoding="utf-8",
    )
    (repo / "assets/js/site.js").write_text(
        "import { ghost } from './missing-module.js';\nexport const deadExport = ghost;\nconsole.log('debug');\n",
        encoding="utf-8",
    )

    css_report = qa_static.check_css(repo, site)
    assert not css_report.ok
    css_joined = "\n".join(css_report.errors)
    assert "--dead-token" in css_joined
    assert "transition: all" in css_joined
    assert "100vw" in css_joined

    js_report = qa_static.check_js(repo)
    assert not js_report.ok
    js_joined = "\n".join(js_report.errors)
    assert "unresolved relative import" in js_joined
    assert "dead export 'deadExport'" in js_joined
    assert "console.log()" in js_joined
