"""Hypothesis property-based tests for pure URL, path-resolution, CSS-token, HTML, and PNG parsers."""

from __future__ import annotations

import struct
import urllib.parse

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

import check_links
import verify_site
from site_helpers import SiteHtmlInspector, parse_png_dimensions, resolve_internal_target

_SAFE_LABEL = st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789-", min_size=1, max_size=12).filter(
    lambda s: not s.startswith("-") and not s.endswith("-")
)
_DOMAIN = st.builds(lambda a, b: f"{a}.{b}", _SAFE_LABEL, st.sampled_from(["org", "edu", "dev", "ai", "io", "com"]))
_URL_SEGMENT = st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789._-~", min_size=0, max_size=16)
_TRAILING_PUNCT = st.text(alphabet=".,;:'\"!?)]}>\\", min_size=0, max_size=4)
_HEX_3 = st.text(alphabet="0123456789abcdefABCDEF", min_size=3, max_size=3)
_HEX_6 = st.text(alphabet="0123456789abcdefABCDEF", min_size=6, max_size=6)


@settings(max_examples=80, deadline=None)
@given(
    domain=_DOMAIN,
    path_parts=st.lists(_URL_SEGMENT, min_size=0, max_size=4),
    fragment=_URL_SEGMENT,
    punct=_TRAILING_PUNCT,
)
def test_clean_url_is_idempotent_and_preserves_invariants(
    domain: str,
    path_parts: list[str],
    fragment: str,
    punct: str,
) -> None:
    raw = f"https://{domain}/" + "/".join(path_parts)
    if fragment:
        raw = f"{raw}#{fragment}"
    raw = f"{raw}{punct}"

    cleaned = check_links.clean_url(raw)
    if cleaned is None:
        return

    assert check_links.clean_url(cleaned) == cleaned
    parsed = urllib.parse.urlsplit(cleaned)
    assert parsed.scheme == "https"
    assert parsed.netloc
    assert parsed.fragment == ""
    assert (parsed.hostname or "").lower() not in check_links.SKIP_HOSTS
    assert "{{" not in cleaned
    assert "{%" not in cleaned
    assert cleaned[-1] not in ".,;:'\"!?)]}>\\"


@settings(max_examples=60, deadline=None)
@given(
    host=st.sampled_from(sorted(check_links.SKIP_HOSTS)),
    path=_URL_SEGMENT,
    upper=st.booleans(),
)
def test_clean_url_always_rejects_skip_hosts_and_liquid_templates(host: str, path: str, upper: bool) -> None:
    rendered_host = host.upper() if upper else host
    assert check_links.clean_url(f"https://{rendered_host}/{path}") is None
    assert check_links.clean_url(f"https://example.org/{{{{ {path} }}}}") is None
    assert check_links.clean_url(f"https://example.org/{{% {path} %}}") is None


@settings(max_examples=100, deadline=None)
@given(
    host=st.one_of(
        _DOMAIN,
        st.sampled_from(sorted(check_links.BOT_WALLED_HOSTS)),
        st.sampled_from(sorted(check_links.CRITICAL_HOSTS)),
    ),
    code=st.one_of(st.none(), st.integers(min_value=100, max_value=999)),
    err=st.one_of(st.none(), st.text(min_size=0, max_size=24)),
)
def test_classify_response_invariants(host: str, code: int | None, err: str | None) -> None:
    url = f"https://{host}/paper"
    status, detail = check_links.classify_response(url, code, err)
    assert status in {"PASS", "WARN", "FAIL"}
    assert isinstance(detail, str)

    if code is None:
        assert status == "FAIL"
    elif 200 <= code < 400:
        assert status == "PASS"
    elif code in {404, 410} or 500 <= code < 600:
        assert status == "FAIL"

    if host in check_links.CRITICAL_HOSTS and (code is None or code >= 400):
        assert status == "FAIL"


@settings(max_examples=80, deadline=None)
@given(
    segments=st.lists(
        st.sampled_from(["..", "%2e%2e", ".", "notes", "projects", "index.html", "a", "b", ""]),
        min_size=1,
        max_size=8,
    ),
    leading_slash=st.booleans(),
    fragment=st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789-_", min_size=0, max_size=12),
)
def test_internal_target_resolvers_never_escape_site_root(
    tmp_path_factory: pytest.TempPathFactory,
    segments: list[str],
    leading_slash: bool,
    fragment: str,
) -> None:
    site_dir = tmp_path_factory.mktemp("site-prop")
    (site_dir / "notes").mkdir(exist_ok=True)
    current = site_dir / "notes/index.html"
    current.write_text("<html></html>", encoding="utf-8")

    raw_path = ("/" if leading_slash else "") + "/".join(segments)
    raw_ref = f"{raw_path}#{fragment}" if fragment else raw_path
    site_root = site_dir.resolve()

    for resolver in (resolve_internal_target, verify_site._resolve_internal_target):
        target, parsed_frag = resolver(site_dir, current, raw_ref)
        assert parsed_frag == fragment
        if target is not None:
            # Must stay strictly contained within site_root (no path traversal escape)
            target.resolve().relative_to(site_root)


@settings(max_examples=60, deadline=None)
@given(fragment=st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789-_", min_size=1, max_size=18))
def test_fragment_only_reference_resolves_to_current_page(
    tmp_path_factory: pytest.TempPathFactory,
    fragment: str,
) -> None:
    site_dir = tmp_path_factory.mktemp("frag-prop")
    current = (site_dir / "index.html").resolve()
    current.write_text("<html></html>", encoding="utf-8")

    for resolver in (resolve_internal_target, verify_site._resolve_internal_target):
        target, parsed_frag = resolver(site_dir, current, f"#{fragment}")
        assert target == current
        assert parsed_frag == fragment


@settings(max_examples=80, deadline=None)
@given(
    hex_color=st.one_of(_HEX_3, _HEX_6),
    r=st.integers(min_value=0, max_value=255),
    g=st.integers(min_value=0, max_value=255),
    b=st.integers(min_value=0, max_value=255),
)
def test_literal_color_detector_catches_raw_colors_and_ignores_tokens_and_comments(
    hex_color: str,
    r: int,
    g: int,
    b: int,
) -> None:
    bad_css = f"a {{ color: #{hex_color}; background: rgb({r}, {g}, {b}); }}"
    hits = verify_site._find_literal_colors(bad_css, strip_token_blocks=True, is_scss=False)
    assert len(hits) >= 2

    safe_css = (
        f"/* #{hex_color} rgb({r}, {g}, {b}) */\n"
        f":root {{ --c1: #{hex_color}; --c2: rgb({r}, {g}, {b}); }}\n"
        f'[data-theme="dark"] {{ --c1: #{hex_color}; --c2: rgba({r}, {g}, {b}, 0.5); }}\n'
        f"body {{ color: var(--c1); background-image: url('data:image/svg+xml,%23{hex_color}'); }}\n"
    )
    assert verify_site._find_literal_colors(safe_css, strip_token_blocks=True, is_scss=False) == []

    safe_scss = f"// #{hex_color} rgb({r}, {g}, {b})\nbody {{ color: var(--c1); }}\n"
    assert verify_site._find_literal_colors(safe_scss, strip_token_blocks=False, is_scss=True) == []


@settings(max_examples=80, deadline=None)
@given(
    ids=st.lists(st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789-_", min_size=1, max_size=12), max_size=8),
    has_aside_in_p=st.booleans(),
    has_time_in_news=st.booleans(),
)
def test_html_parsers_track_ids_and_extractor_traps_consistently(
    ids: list[str],
    has_aside_in_p: bool,
    has_time_in_news: bool,
) -> None:
    spans = "".join(f'<span id="{elem_id}">x</span>' for elem_id in ids)
    aside_html = "<p><aside>note</aside></p>" if has_aside_in_p else "<p>clean</p><aside>outside</aside>"
    time_html = (
        '<li class="news-item"><time>2026</time></li>' if has_time_in_news else "<header><time>2026</time></header>"
    )
    doc = f"<!DOCTYPE html><html lang='en'><body><main>{spans}{aside_html}{time_html}</main></body></html>"

    inspector = SiteHtmlInspector()
    inspector.feed(doc)
    inspector.close()

    audit = verify_site.PageAuditParser()
    audit.feed(doc)
    audit.close()

    expected_ids = set(ids)
    assert inspector.ids == expected_ids
    assert audit.ids == expected_ids
    assert (inspector.aside_in_p_count > 0) == has_aside_in_p
    assert (audit.aside_in_p_count > 0) == has_aside_in_p
    assert bool(inspector.time_in_prose_errors) == has_time_in_news
    assert bool(audit.time_in_prose_errors) == has_time_in_news


@settings(max_examples=60, deadline=None)
@given(
    width=st.integers(min_value=1, max_value=8192),
    height=st.integers(min_value=1, max_value=8192),
)
def test_png_dimension_parser_round_trips_valid_ihdr(
    tmp_path_factory: pytest.TempPathFactory,
    width: int,
    height: int,
) -> None:
    tmp_dir = tmp_path_factory.mktemp("png-prop")
    png_path = tmp_dir / "sample.png"
    header = (
        b"\x89PNG\r\n\x1a\n"
        + struct.pack(">I", 13)
        + b"IHDR"
        + struct.pack(">II", width, height)
        + b"\x08\x02\x00\x00\x00"
    )
    png_path.write_bytes(header)
    assert parse_png_dimensions(png_path) == (width, height)

    bad_path = tmp_dir / "bad.png"
    bad_path.write_bytes(b"NOT_A_PNG_HEADER_AT_ALL")
    with pytest.raises(ValueError, match="not a valid PNG"):
        parse_png_dimensions(bad_path)
