"""HTML5 semantics, SEO/OpenGraph, JSON-LD, AI-bot artifact, and data-parity contract tests."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import yaml

from site_helpers import REPO_ROOT, SITE_ORIGIN, PageSnapshot

EXPECTED_SCHOLAR_ID = "YHndY6MAAAAJ"

_PHONE_RE = re.compile(r"(?<!\d)\(?" + "636" + r"\)?[\s.\-]?" + "236" + r"[\s.\-]?" + "0739" + r"(?!\d)")

_BANNED_TERMS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Furong Huang", re.compile("Furong\\s+" + "Huang", re.IGNORECASE)),
    ("Albert Einstein", re.compile("Albert\\s+" + "Einstein", re.IGNORECASE)),
    ("einstein", re.compile("ein" + "stein", re.IGNORECASE)),
    ("Podolsky", re.compile("Podo" + "lsky", re.IGNORECASE)),
    ("al-folio", re.compile("al-" + "folio", re.IGNORECASE)),
    ("localhost:4400", re.compile("localhost:" + "4400", re.IGNORECASE)),
    ("data-hub-link", re.compile("data-hub-" + "link", re.IGNORECASE)),
    ("ambient-backdrop.js", re.compile("ambient-backdrop\\.js", re.IGNORECASE)),
    ("Open to Fall", re.compile("Open\\s+to\\s+" + "Fall", re.IGNORECASE)),
    ("PolyScribe", re.compile("Poly" + "Scribe", re.IGNORECASE)),
    ("private slurp URL", re.compile("github\\.com/adamtrnguyen/" + "slurp", re.IGNORECASE)),
    ("private omni-rag URL", re.compile("github\\.com/adamtrnguyen/" + "omni-rag", re.IGNORECASE)),
    ("SCOPE", re.compile(r"\b" + "SC" + "OPE\b")),
)


def _node_types(node: Any) -> set[str]:
    if not isinstance(node, dict):
        return set()
    raw_type = node.get("@type")
    if isinstance(raw_type, str):
        return {raw_type}
    if isinstance(raw_type, list):
        return {str(item) for item in raw_type}
    return set()


def _contains_person_ref(val: Any) -> bool:
    if isinstance(val, str):
        return "#person" in val
    if isinstance(val, dict):
        if "#person" in str(val.get("@id", "")):
            return True
        return any(_contains_person_ref(v) for v in val.values())
    if isinstance(val, list):
        return any(_contains_person_ref(item) for item in val)
    return False


def _load_jsonld_nodes(page: PageSnapshot) -> list[dict[str, Any]]:
    assert page.jsonld_blocks, f"{page.rel_path}: missing <script type='application/ld+json'>"
    nodes: list[dict[str, Any]] = []
    for idx, raw in enumerate(page.jsonld_blocks):
        doc = json.loads(raw)
        assert isinstance(doc, dict), f"{page.rel_path}: JSON-LD block #{idx + 1} must be an object"
        assert doc.get("@context") == "https://schema.org", f"{page.rel_path}: unexpected JSON-LD @context"
        graph = doc.get("@graph")
        if isinstance(graph, list):
            nodes.extend(n for n in graph if isinstance(n, dict))
        else:
            nodes.append(doc)
    return nodes


def _check_page_landmarks(page: PageSnapshot) -> list[str]:
    rel = page.rel_path
    checks = (
        (page.doctype_seen, f"{rel}: missing <!DOCTYPE html>"),
        (page.html_lang == "en", f"{rel}: expected <html lang='en'>, got {page.html_lang!r}"),
        (page.charset == "utf-8", f"{rel}: expected <meta charset='utf-8'>, got {page.charset!r}"),
        ("width=device-width" in page.viewport, f"{rel}: missing responsive viewport meta"),
        (page.main_count == 1, f"{rel}: expected exactly 1 <main>, got {page.main_count}"),
        (page.header_count == 1 and page.footer_count == 1, f"{rel}: expected 1 site <header> and 1 <footer>"),
        (page.h1_in_main == 1 and page.h1_in_header == 0, f"{rel}: expected 1 <h1> in <main> and 0 in <header>"),
    )
    return [msg for ok, msg in checks if not ok]


def _check_unique_text(
    rel: str,
    label: str,
    value: str,
    seen: dict[str, str],
) -> str | None:
    if not value:
        return f"{rel}: missing {label}"
    if value in seen:
        return f"{rel}: duplicate {label} {value!r} (also on {seen[value]})"
    seen[value] = rel
    return None


def test_html_document_structure_landmarks_and_unique_titles(parsed_pages: dict[Path, PageSnapshot]) -> None:
    titles_seen: dict[str, str] = {}
    descs_seen: dict[str, str] = {}
    errors: list[str] = []

    for page in parsed_pages.values():
        errors.extend(_check_page_landmarks(page))
        if page.rel_path == "404.html":
            continue
        title_err = _check_unique_text(page.rel_path, "<title>", page.titles[0] if page.titles else "", titles_seen)
        desc_err = _check_unique_text(
            page.rel_path,
            "<meta name='description'>",
            page.meta_descriptions[0] if page.meta_descriptions else "",
            descs_seen,
        )
        errors.extend(err for err in (title_err, desc_err) if err)

    assert not errors, "HTML structure/landmark failures:\n" + "\n".join(errors)


def test_images_have_alt_portrait_has_dimensions_and_blank_links_have_noopener(
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    errors: list[str] = []

    for page in parsed_pages.values():
        for img in page.images:
            if not img.alt or not img.alt.strip():
                errors.append(f"{page.rel_path}: <img src={img.src!r}> missing non-empty alt text")
            if "portrait" in img.classes and (not img.width.isdigit() or not img.height.isdigit()):
                errors.append(
                    f"{page.rel_path}: .portrait image must declare integer width/height, got {img.width!r}x{img.height!r}"
                )

        errors.extend(
            f"{page.rel_path}: target='_blank' link {link.value!r} missing rel='noopener'"
            for link in page.links
            if link.tag == "a" and link.target == "_blank" and "noopener" not in link.rel
        )

    assert not errors, "Accessibility / link security failures:\n" + "\n".join(errors)


def test_zero_ai_extractor_traps_across_all_pages(parsed_pages: dict[Path, PageSnapshot]) -> None:
    errors: list[str] = []
    for page in parsed_pages.values():
        if page.aside_in_p_count:
            errors.append(f"{page.rel_path}: {page.aside_in_p_count} <aside> nested inside <p>")
        errors.extend(f"{page.rel_path}: {err}" for err in page.time_in_prose_errors)
        errors.extend(f"{page.rel_path}: {err}" for err in page.canvas_errors)
        if page.static_overlays:
            errors.append(f"{page.rel_path}: pre-rendered static overlay class(es): {page.static_overlays}")
    assert not errors, "AI-bot extractor hygiene failures:\n" + "\n".join(errors)


def _check_page_seo_meta(page: PageSnapshot, expected_og_image: str) -> list[str]:
    rel = page.rel_path
    errors: list[str] = []
    if rel in {"index.html", "publications/index.html"} and page.citation_metas:
        errors.append(f"{rel}: forbidden Highwire citation_* meta tag(s): {page.citation_metas}")
    if rel == "404.html":
        return errors
    if not page.canonicals:
        return [*errors, f"{rel}: missing <link rel='canonical'>"]

    canon = page.canonicals[0]
    expected_type = "article" if rel.startswith("notes/") and rel != "notes/index.html" else "website"
    checks = (
        (
            canon.startswith(f"{SITE_ORIGIN}/") and canon.endswith("/") and "index.html" not in canon,
            f"{rel}: canonical must be trailing-slash HTTPS without index.html, got {canon!r}",
        ),
        (
            page.og.get("og:type") == expected_type,
            f"{rel}: og:type expected {expected_type!r}, got {page.og.get('og:type')!r}",
        ),
        (page.og.get("og:url") == canon, f"{rel}: og:url ({page.og.get('og:url')!r}) != canonical ({canon!r})"),
        (
            page.og.get("og:image") == expected_og_image,
            f"{rel}: og:image expected {expected_og_image!r}, got {page.og.get('og:image')!r}",
        ),
        (
            page.og.get("og:image:width") == "1200" and page.og.get("og:image:height") == "630",
            f"{rel}: og:image dimensions must be 1200x630",
        ),
        (bool(page.og.get("og:image:alt")), f"{rel}: missing og:image:alt"),
        (
            page.twitter.get("twitter:card") == "summary_large_image",
            f"{rel}: twitter:card must be 'summary_large_image'",
        ),
        (page.twitter.get("twitter:image") == expected_og_image, f"{rel}: twitter:image must match og:image"),
    )
    errors.extend(msg for ok, msg in checks if not ok)
    return errors


def test_canonical_og_twitter_and_google_scholar_metadata_contracts(parsed_pages: dict[Path, PageSnapshot]) -> None:
    expected_og_image = f"{SITE_ORIGIN}/assets/img/og-card.png"
    errors: list[str] = []
    for page in parsed_pages.values():
        errors.extend(_check_page_seo_meta(page, expected_og_image))
    assert not errors, "SEO / OpenGraph / Twitter metadata failures:\n" + "\n".join(errors)


def test_jsonld_graph_contracts_across_home_notes_and_rooms(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    socials = yaml.safe_load((REPO_ROOT / "_data/socials.yml").read_text(encoding="utf-8"))

    # Homepage @graph contract
    home = parsed_pages[(built_site / "index.html").resolve()]
    home_nodes = _load_jsonld_nodes(home)
    by_type = {t: [n for n in home_nodes if t in _node_types(n)] for t in ("WebSite", "ProfilePage", "Person")}
    assert by_type["WebSite"], "index.html JSON-LD missing WebSite node"
    assert by_type["WebSite"][0].get("name") == "Adam Nguyen"
    assert by_type["ProfilePage"], "index.html JSON-LD missing ProfilePage node"
    assert _contains_person_ref(by_type["ProfilePage"][0].get("mainEntity"))
    assert by_type["Person"], "index.html JSON-LD missing Person node"

    person = by_type["Person"][0]
    assert person.get("image") == f"{SITE_ORIGIN}/assets/img/prof_pic.jpg"
    same_as = set(person.get("sameAs") or [])
    assert f"https://scholar.google.com/citations?user={EXPECTED_SCHOLAR_ID}" in same_as
    assert f"https://github.com/{socials['github_username']}" in same_as
    assert socials["huggingface"]["url"] in same_as
    assert socials["x"]["url"] in same_as
    assert f"https://www.linkedin.com/in/{socials['linkedin_username']}" in same_as
    if socials.get("umd_cs_url"):
        assert socials["umd_cs_url"] in same_as

    # Standalone notes TechArticle contract & other rooms WebPage contract
    for page in parsed_pages.values():
        if page.rel_path in {"index.html", "404.html"}:
            continue
        nodes = _load_jsonld_nodes(page)
        parts = Path(page.rel_path).parts
        if len(parts) == 3 and parts[0] == "notes" and parts[2] == "index.html":
            articles = [n for n in nodes if "TechArticle" in _node_types(n)]
            assert articles, f"{page.rel_path}: JSON-LD missing TechArticle"
            article = articles[0]
            assert article.get("headline"), f"{page.rel_path}: TechArticle missing headline"
            assert article.get("datePublished"), f"{page.rel_path}: TechArticle missing datePublished"
            assert article.get("url"), f"{page.rel_path}: TechArticle missing url"
            assert _contains_person_ref(article.get("author")), f"{page.rel_path}: TechArticle.author missing #person"
        else:
            webpages = [n for n in nodes if "WebPage" in _node_types(n)]
            assert webpages, f"{page.rel_path}: JSON-LD missing WebPage"
            assert _contains_person_ref(webpages[0].get("author"))


def test_sitemap_robots_feed_and_llms_contracts(built_site: Path) -> None:
    # robots.txt (RFC 9309 clean)
    robots_lines = [
        line.split("#", 1)[0].strip()
        for line in (built_site / "robots.txt").read_text(encoding="utf-8").splitlines()
        if line.split("#", 1)[0].strip()
    ]
    lower_lines = [line.lower() for line in robots_lines]
    assert "user-agent: *" in lower_lines
    assert "disallow: /" not in lower_lines
    assert not any(line.startswith(("content-signal:", "crawl-delay:")) for line in lower_lines)
    assert f"sitemap: {SITE_ORIGIN}/sitemap.xml" in lower_lines

    # sitemap.xml
    sm_root = ET.fromstring((built_site / "sitemap.xml").read_text(encoding="utf-8"))  # noqa: S314
    locs = {(el.text or "").strip() for el in sm_root.iter() if el.tag.endswith("}loc") or el.tag == "loc"}
    for required_room in ("/", "/projects/", "/library/", "/notes/", "/cv/", "/colophon/", "/publications/"):
        assert f"{SITE_ORIGIN}{required_room}" in locs, f"sitemap.xml missing canonical route {required_room}"
    for note_file in (REPO_ROOT / "_notes").glob("*.md"):
        assert f"{SITE_ORIGIN}/notes/{note_file.stem}/" in locs
    for loc in locs:
        assert loc.startswith(f"{SITE_ORIGIN}/")
        assert "404.html" not in loc
        assert not loc.endswith("/news/")
        assert not loc.endswith((".md", "llms.txt", "llms-full.txt", "feed.xml", "robots.txt"))

    # feed.xml (Atom 1.0 parity with _notes/*.md)
    feed_root = ET.fromstring((built_site / "feed.xml").read_text(encoding="utf-8"))  # noqa: S314
    atom = "{http://www.w3.org/2005/Atom}"
    assert feed_root.tag == f"{atom}feed"
    entries = feed_root.findall(f"{atom}entry")
    note_slugs = sorted(p.stem for p in (REPO_ROOT / "_notes").glob("*.md"))
    assert len(entries) == len(note_slugs)
    entry_ids = {(e.findtext(f"{atom}id") or "").strip() for e in entries}
    for slug in note_slugs:
        assert f"{SITE_ORIGIN}/notes/{slug}/" in entry_ids
    for entry in entries:
        for tag in ("title", "id", "published", "updated", "summary", "content"):
            assert (entry.findtext(f"{atom}{tag}") or "").strip(), f"feed.xml entry missing <{tag}>"

    # llms.txt (llmstxt.org exact grammar)
    llms_raw = (built_site / "llms.txt").read_text(encoding="utf-8")
    assert "<html" not in llms_raw.lower()
    assert "<!doctype" not in llms_raw.lower()
    non_empty = [line.strip() for line in llms_raw.splitlines() if line.strip()]
    assert non_empty[0].startswith("# ")
    bq_idx = next((i for i, line in enumerate(non_empty) if line.startswith("> ")), -1)
    h2_idx = next((i for i, line in enumerate(non_empty) if line.startswith("## ")), -1)
    assert 0 < bq_idx < h2_idx, "llms.txt must place '> ' blockquote summary between '# ' H1 and first '## ' section"
    for slug in note_slugs:
        assert f"{SITE_ORIGIN}/notes/{slug}.md" in llms_raw

    # llms-full.txt
    llms_full = (built_site / "llms-full.txt").read_text(encoding="utf-8")
    assert len(llms_full.strip()) >= 1000
    assert "<!doctype" not in llms_full.lower()
    assert "<html" not in llms_full.lower()


def test_data_to_rendered_parity_citations_and_notes_schema(
    built_site: Path,
    parsed_pages: dict[Path, PageSnapshot],
) -> None:
    pubs = yaml.safe_load((REPO_ROOT / "_data/publications.yml").read_text(encoding="utf-8"))
    projects = yaml.safe_load((REPO_ROOT / "_data/projects.yml").read_text(encoding="utf-8"))
    library = yaml.safe_load((REPO_ROOT / "_data/library.yml").read_text(encoding="utf-8"))

    home_page = parsed_pages[(built_site / "index.html").resolve()]
    pubs_page = parsed_pages[(built_site / "publications/index.html").resolve()]
    projects_page = parsed_pages[(built_site / "projects/index.html").resolve()]
    library_page = parsed_pages[(built_site / "library/index.html").resolve()]
    cv_html = (built_site / "cv/index.html").read_text(encoding="utf-8")
    llms_full = (built_site / "llms-full.txt").read_text(encoding="utf-8")

    for pub in pubs:
        assert pub["id"] in home_page.ids, f"index.html missing publication anchor #{pub['id']}"
        assert pub["id"] in pubs_page.ids, f"publications/index.html missing anchor #{pub['id']}"
        assert pub["title"] in cv_html, f"cv/index.html missing publication {pub['title']!r}"
        assert pub["title"] in llms_full, f"llms-full.txt missing publication {pub['title']!r}"

    for proj in projects:
        assert proj["id"] in projects_page.ids, f"projects/index.html missing project anchor #{proj['id']}"
        assert proj["title"] in llms_full, f"llms-full.txt missing project {proj['title']!r}"

    shelves = library["shelves"]
    assert len(shelves) >= 3
    total_items = sum(len(shelf["items"]) for shelf in shelves)
    for shelf in shelves:
        assert shelf["id"] in library_page.ids, f"library/index.html missing shelf anchor #{shelf['id']}"
        if shelf["id"] == "shelf-debug":
            for item in shelf["items"]:
                assert "/projects/" in item["consequence_html"] or "/notes/" in item["consequence_html"], (
                    f"shelf-debug item {item['title']!r} must link to /projects/ or /notes/"
                )
    assert len([t for t in library_page.page_ref_texts if t]) == total_items

    # All .cite-ref elements across built site carry complete popover attributes
    cite_total = 0
    for page in parsed_pages.values():
        for cite in page.cite_refs:
            cite_total += 1
            assert cite.title, f"{page.rel_path}: a.cite-ref ({cite.href}) missing data-cite-title"
            assert cite.loc, f"{page.rel_path}: a.cite-ref ({cite.href}) missing data-cite-loc"
            assert cite.excerpt, f"{page.rel_path}: a.cite-ref ({cite.href}) missing data-cite-excerpt"
    assert cite_total >= 10

    # _notes/*.md frontmatter & What failed first structural invariant
    for note_path in sorted((REPO_ROOT / "_notes").glob("*.md")):
        raw = note_path.read_text(encoding="utf-8")
        fm_match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", raw, re.DOTALL)
        assert fm_match is not None, f"{note_path.name}: missing YAML frontmatter"
        fm = yaml.safe_load(fm_match.group(1))
        body = fm_match.group(2)
        for req in ("title", "date", "kind", "repro_stamp", "summary"):
            assert fm.get(req), f"{note_path.name}: missing frontmatter key {req!r}"
        assert fm["kind"] in {"deep-dive", "til"}
        assert "\u00b7" not in str(fm["repro_stamp"]), (
            f"{note_path.name}: repro_stamp must use semicolons, not middle dot"
        )
        assert re.search(r"^\s*##\s+What failed first\s*$", body, re.MULTILINE | re.IGNORECASE), (
            f"{note_path.name}: missing '## What failed first' section"
        )


def test_redaction_and_claim_boundaries_across_built_site(built_site: Path) -> None:
    text_suffixes = {".html", ".md", ".txt", ".xml", ".css", ".js", ".json"}
    leaks: list[str] = []

    for path in sorted(built_site.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in text_suffixes:
            continue
        rel = path.relative_to(built_site).as_posix()
        text = path.read_text(encoding="utf-8", errors="ignore")
        if _PHONE_RE.search(text):
            leaks.append(f"{rel}: personal phone number detected")
        for label, pattern in _BANNED_TERMS:
            if pattern.search(text):
                leaks.append(f"{rel}: banned term {label!r}")

    assert not leaks, "Redaction / claim-boundary violations in built site:\n" + "\n".join(leaks)
