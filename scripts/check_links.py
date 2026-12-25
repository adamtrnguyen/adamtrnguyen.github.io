#!/usr/bin/env python3
"""V2 external paper, repository & citation URL checker for adamtrnguyen.github.io.

Extracts unique external https:// URLs from _data/*.yml, _notes/*.md, and (when
built) _site/**/*.html, skipping font/schema/XML namespace URIs and self links.

Uses `lychee` automatically when installed on PATH; otherwise falls back to a
built-in stdlib ThreadPoolExecutor + urllib.request checker (HEAD with GET
fallback on 403/405, polite browser UA, retries, 10s timeout). Cleanly
distinguishes bot-walled 403/429/999 domains (e.g., LinkedIn, X) as WARN vs
true 404/5xx/DNS failures on ACL Anthology, arXiv, GitHub, Hugging Face, and
Google Scholar as FAIL.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import importlib
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

SKIP_HOSTS = {
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "schema.org",
    "www.w3.org",
    "w3.org",
    "www.sitemaps.org",
    "sitemaps.org",
    "adamtrnguyen.github.io",
}

# Domains known to block automated crawlers with 403/429/999 even when the URL is valid.
BOT_WALLED_HOSTS = {
    "linkedin.com",
    "www.linkedin.com",
    "x.com",
    "twitter.com",
    "www.twitter.com",
    "anthropic.com",
    "www.anthropic.com",
}

# Academic & code hosts where 404/5xx/DNS/403 must fail hard.
CRITICAL_HOSTS = {
    "aclanthology.org",
    "arxiv.org",
    "github.com",
    "huggingface.co",
    "scholar.google.com",
    "www.amazon.science",
    "reds-lab.github.io",
    "ruoxijia.net",
    "feiyang-k.github.io",
}

URL_RE = re.compile(r"https://[^\s\"'<>`)\]}]+")
ARXIV_YAML_RE = re.compile(r"^\s*arxiv\s*:\s*[\"']?([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)[\"']?\s*$", re.MULTILINE)
SCHOLAR_YAML_RE = re.compile(r"^\s*scholar_userid\s*:\s*[\"']?([A-Za-z0-9_-]+)[\"']?\s*$", re.MULTILINE)
GITHUB_YAML_RE = re.compile(r"^\s*github_username\s*:\s*[\"']?([A-Za-z0-9_-]+)[\"']?\s*$", re.MULTILINE)
LINKEDIN_YAML_RE = re.compile(r"^\s*linkedin_username\s*:\s*[\"']?([A-Za-z0-9_-]+)[\"']?\s*$", re.MULTILINE)

STATUS_SORT_ORDER = {"FAIL": 0, "WARN": 1, "PASS": 2}
HEAD_FALLBACK_CODES = {400, 403, 405, 501, 999}
DEFINITIVE_ERROR_CODES = {404, 410, 999}


@dataclass(frozen=True)
class LinkCheckResult:
    url: str
    status: str  # PASS, WARN, FAIL
    code: int | None
    detail: str
    sources: tuple[str, ...]


def clean_url(raw: str) -> str | None:
    url = raw.strip()
    # Skip unrendered Liquid templates if any appear in source files.
    if "{{" in url or "}}" in url or "{%" in url:
        return None
    url = url.split("#", 1)[0].rstrip(".,;:'\"!?)]}>\\ \t\r\n")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or not parsed.netloc:
        return None
    host = (parsed.hostname or "").lower()
    if not host or host in SKIP_HOSTS:
        return None
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, parsed.query, ""))


def _collect_data_urls(repo_root: Path, add_url: Callable[[str, str], None]) -> None:
    data_dir = repo_root / "_data"
    if not data_dir.is_dir():
        return
    for yml_path in sorted(data_dir.glob("*.yml")):
        rel = yml_path.relative_to(repo_root).as_posix()
        text = yml_path.read_text(encoding="utf-8", errors="ignore")
        for match in URL_RE.finditer(text):
            add_url(match.group(0), rel)
        for match in ARXIV_YAML_RE.finditer(text):
            add_url(f"https://arxiv.org/abs/{match.group(1)}", rel)
        if yml_path.name == "socials.yml":
            _collect_social_profile_urls(text, rel, add_url)


def _collect_social_profile_urls(text: str, rel: str, add_url: Callable[[str, str], None]) -> None:
    patterns = (
        (SCHOLAR_YAML_RE, "https://scholar.google.com/citations?user={}"),
        (GITHUB_YAML_RE, "https://github.com/{}"),
        (LINKEDIN_YAML_RE, "https://www.linkedin.com/in/{}"),
    )
    for pattern, template in patterns:
        for match in pattern.finditer(text):
            add_url(template.format(match.group(1)), rel)


def _collect_note_urls(repo_root: Path, add_url: Callable[[str, str], None]) -> None:
    notes_dir = repo_root / "_notes"
    if not notes_dir.is_dir():
        return
    for md_path in sorted(notes_dir.glob("*.md")):
        rel = md_path.relative_to(repo_root).as_posix()
        text = md_path.read_text(encoding="utf-8", errors="ignore")
        for match in URL_RE.finditer(text):
            add_url(match.group(0), rel)


def _collect_html_urls(
    repo_root: Path,
    site_dir: Path | None,
    add_url: Callable[[str, str], None],
) -> None:
    if site_dir is not None and site_dir.is_dir():
        pairs = ((p, f"_site/{p.relative_to(site_dir).as_posix()}") for p in sorted(site_dir.rglob("*.html")))
    else:
        pairs = ((p, p.relative_to(repo_root).as_posix()) for p in sorted(repo_root.glob("*.html")))
    for html_path, rel in pairs:
        text = html_path.read_text(encoding="utf-8", errors="ignore")
        for match in URL_RE.finditer(text):
            add_url(match.group(0), rel)


def collect_external_urls(repo_root: Path, site_dir: Path | None) -> dict[str, set[str]]:
    url_sources: dict[str, set[str]] = defaultdict(set)

    def add_url(raw_url: str, source_label: str) -> None:
        cleaned = clean_url(raw_url)
        if cleaned:
            url_sources[cleaned].add(source_label)

    _collect_data_urls(repo_root, add_url)
    _collect_note_urls(repo_root, add_url)
    _collect_html_urls(repo_root, site_dir, add_url)
    return url_sources


def _matches_host(host: str, host_set: set[str]) -> bool:
    return host in host_set or any(host.endswith(f".{candidate}") for candidate in host_set)


def classify_response(url: str, code: int | None, error_msg: str | None) -> tuple[str, str]:
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    is_bot_walled = _matches_host(host, BOT_WALLED_HOSTS)
    is_critical = _matches_host(host, CRITICAL_HOSTS)

    if code is None:
        return "FAIL", error_msg or "network error"
    if 200 <= code < 400:
        return "PASS", f"HTTP {code}"
    if code in (403, 429, 999) and is_bot_walled:
        return "WARN", f"HTTP {code} (bot-walled host)"
    if code == 429 and not is_critical:
        return "WARN", "HTTP 429 (rate-limited)"
    suffix = f" ({error_msg})" if error_msg else ""
    return "FAIL", f"HTTP {code}{suffix}"


def _request_once(url: str, method: str, timeout: float, ssl_ctx: ssl.SSLContext) -> tuple[int | None, str | None]:
    if urllib.parse.urlsplit(url).scheme != "https":
        return None, "refused non-HTTPS URL"
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = urllib.request.Request(url, headers=headers, method=method)  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:  # noqa: S310
            status = getattr(resp, "status", None) or resp.getcode()
            if method == "GET":
                # Drain only a tiny chunk so large PDFs never buffer in full.
                resp.read(1024)
            return int(status), None
    except urllib.error.HTTPError as exc:
        return int(exc.code), exc.reason
    except urllib.error.URLError as exc:
        reason = exc.reason
        if isinstance(reason, socket.gaierror):
            return None, f"DNS error: {reason.strerror or reason}"
        return None, f"URL error: {reason}"
    except TimeoutError:
        return None, f"timeout after {timeout:.0f}s"
    except OSError as exc:
        return None, str(exc)


def _probe_with_fallback(
    url: str,
    timeout: float,
    ssl_ctx: ssl.SSLContext,
    *,
    final_attempt: bool,
) -> tuple[int | None, str | None]:
    code, err = _request_once(url, "HEAD", timeout, ssl_ctx)
    # Many hosts reject HEAD with 403/405/400/501; fall back to GET immediately.
    if code in HEAD_FALLBACK_CODES or (code is None and final_attempt):
        get_code, get_err = _request_once(url, "GET", timeout, ssl_ctx)
        if get_code is not None or code is None:
            return get_code, get_err
    return code, err


def check_url_python(
    url: str,
    sources: set[str],
    timeout: float,
    retries: int,
    ssl_ctx: ssl.SSLContext,
) -> LinkCheckResult:
    last_code: int | None = None
    last_err: str | None = None

    for attempt in range(retries + 1):
        last_code, last_err = _probe_with_fallback(
            url,
            timeout,
            ssl_ctx,
            final_attempt=(attempt == retries),
        )
        if last_code is not None and (200 <= last_code < 400 or last_code in DEFINITIVE_ERROR_CODES):
            break
        if attempt < retries:
            time.sleep(0.6 * (attempt + 1))

    status, detail = classify_response(url, last_code, last_err)
    return LinkCheckResult(
        url=url,
        status=status,
        code=last_code,
        detail=detail,
        sources=tuple(sorted(sources)),
    )


def build_ssl_context() -> tuple[ssl.SSLContext, str]:
    """Load a fresh CA bundle (Mozilla NSS via certifi/Homebrew/Linux) before macOS /etc/ssl/cert.pem."""
    try:
        certifi_mod = importlib.import_module("certifi")
        certifi_ca = certifi_mod.where()
        if isinstance(certifi_ca, str) and certifi_ca and Path(certifi_ca).is_file():
            return ssl.create_default_context(cafile=certifi_ca), f"certifi ({certifi_ca})"
    except (ImportError, OSError, AttributeError):
        pass

    for candidate in (
        "/opt/homebrew/etc/ca-certificates/cert.pem",
        "/usr/local/etc/ca-certificates/cert.pem",
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/ssl/cert.pem",
    ):
        if Path(candidate).is_file():
            return ssl.create_default_context(cafile=candidate), candidate

    return ssl.create_default_context(), "system-default"


def run_python_backend(
    url_sources: dict[str, set[str]],
    timeout: float,
    workers: int,
    retries: int,
) -> tuple[list[LinkCheckResult], str]:
    ssl_ctx, ca_source = build_ssl_context()
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {
            pool.submit(check_url_python, url, srcs, timeout, retries, ssl_ctx): url
            for url, srcs in sorted(url_sources.items())
        }
        results = [fut.result() for fut in concurrent.futures.as_completed(futures)]
    return sorted(results, key=lambda r: (STATUS_SORT_ORDER[r.status], r.url)), ca_source


def _extract_lychee_failures(payload: dict[str, Any], tmp_key: str) -> dict[str, tuple[int | None, str | None]]:
    by_url: dict[str, tuple[int | None, str | None]] = {}
    for map_name in ("fail_map", "error_map"):
        entries = payload.get(map_name, {}).get(tmp_key, [])
        for item in entries:
            url = item.get("url")
            if not url:
                continue
            status_obj = item.get("status", {})
            if isinstance(status_obj, dict):
                raw_code = status_obj.get("code")
                code = raw_code if isinstance(raw_code, int) else None
                msg = status_obj.get("text")
            else:
                code = None
                msg = str(status_obj)
            by_url[url] = (code, msg)
    return by_url


def run_lychee_backend(
    lychee_bin: str,
    url_sources: dict[str, set[str]],
    timeout: float,
    retries: int,
) -> list[LinkCheckResult] | None:
    """Delegate HTTP probing to lychee and classify its JSON report uniformly."""
    with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf-8", delete=False) as tmp:
        for url in sorted(url_sources):
            tmp.write(url + "\n")
        tmp_path = Path(tmp.name)

    try:
        proc = subprocess.run(
            [
                lychee_bin,
                "--format",
                "json",
                "--no-progress",
                "--timeout",
                str(int(timeout)),
                "--max-retries",
                str(retries),
                "--user-agent",
                USER_AGENT,
                str(tmp_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    finally:
        tmp_path.unlink(missing_ok=True)

    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return None

    by_url = _extract_lychee_failures(payload, str(tmp_path))
    results: list[LinkCheckResult] = []
    for url, srcs in sorted(url_sources.items()):
        sorted_srcs = tuple(sorted(srcs))
        if url in by_url:
            code, err = by_url[url]
            status, detail = classify_response(url, code, err)
            results.append(LinkCheckResult(url=url, status=status, code=code, detail=detail, sources=sorted_srcs))
        else:
            results.append(LinkCheckResult(url=url, status="PASS", code=200, detail="HTTP 200", sources=sorted_srcs))
    return sorted(results, key=lambda r: (STATUS_SORT_ORDER[r.status], r.url))


def paint(text: str, code: str, use_color: bool) -> str:
    return f"\033[{code}m{text}\033[0m" if use_color else text


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Check external https:// links in adamtrnguyen.github.io.")
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory.",
    )
    parser.add_argument(
        "--site-dir",
        type=Path,
        default=None,
        help="Optional built _site directory to include in URL extraction.",
    )
    parser.add_argument(
        "--backend",
        choices=("auto", "lychee", "python"),
        default="auto",
        help="HTTP checker backend (default: auto -> lychee if installed, else Python stdlib).",
    )
    parser.add_argument("--timeout", type=float, default=10.0, help="Per-request timeout in seconds (default: 10).")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent workers for Python backend (default: 8).")
    parser.add_argument("--retries", type=int, default=2, help="Retries for transient errors (default: 2).")
    parser.add_argument("--strict-warn", action="store_true", help="Exit 1 on WARN results as well as FAIL.")
    parser.add_argument("--no-color", action="store_true", help="Disable ANSI colors.")
    return parser.parse_args(argv)


def _resolve_site_dir(repo_root: Path, raw_site_dir: Path | None) -> Path | None:
    if raw_site_dir is not None:
        return raw_site_dir if raw_site_dir.is_absolute() else (repo_root / raw_site_dir)
    default_site = repo_root / "_site"
    return default_site if default_site.is_dir() else None


def _run_selected_backend(
    backend: str,
    url_sources: dict[str, set[str]],
    timeout: float,
    workers: int,
    retries: int,
) -> tuple[list[LinkCheckResult], str] | None:
    lychee_bin = shutil.which("lychee") if backend in ("auto", "lychee") else None
    if backend == "lychee" and not lychee_bin:
        print("Error: --backend lychee requested, but 'lychee' was not found on PATH.", file=sys.stderr)
        return None

    if lychee_bin:
        lychee_results = run_lychee_backend(lychee_bin, url_sources, timeout, retries)
        if lychee_results is not None:
            return lychee_results, "lychee"

    py_results, ca_source = run_python_backend(url_sources, timeout, workers, retries)
    return py_results, f"python-urllib (CA: {ca_source})"


def _render_results(
    results: list[LinkCheckResult],
    backend_used: str,
    use_color: bool,
    strict_warn: bool,
) -> int:
    print(f"Checked {len(results)} unique external URL(s) via {backend_used}:\n")
    colors = {"PASS": "32", "WARN": "33", "FAIL": "31"}
    for res in results:
        badge = paint(f"[{res.status:4s}]", colors[res.status], use_color)
        extra = f" (+{len(res.sources) - 3})" if len(res.sources) > 3 else ""
        src_preview = ", ".join(res.sources[:3]) + extra
        print(f"{badge} {res.url} — {res.detail}")
        if res.status != "PASS":
            print(f"       referenced in: {src_preview}")

    counts = {k: sum(1 for r in results if r.status == k) for k in ("PASS", "WARN", "FAIL")}
    summary = f"\nSummary: {counts['PASS']} PASS, {counts['WARN']} WARN, {counts['FAIL']} FAIL"
    failed = counts["FAIL"] > 0 or (strict_warn and counts["WARN"] > 0)
    print(paint(summary, "31;1" if failed else "32;1", use_color))
    return 1 if failed else 0


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    repo_root = Path(args.repo_root).resolve()
    raw_site_dir = Path(args.site_dir) if args.site_dir is not None else None
    use_color = not bool(args.no_color) and (
        sys.stdout.isatty() or bool(os.environ.get("FORCE_COLOR")) or os.environ.get("GITHUB_ACTIONS") == "true"
    )

    site_dir = _resolve_site_dir(repo_root, raw_site_dir)
    url_sources = collect_external_urls(repo_root, site_dir)
    if not url_sources:
        print("No external https:// URLs found to check.")
        return 0

    outcome = _run_selected_backend(
        str(args.backend),
        url_sources,
        float(args.timeout),
        int(args.workers),
        int(args.retries),
    )
    if outcome is None:
        return 1
    results, backend_used = outcome
    return _render_results(results, backend_used, use_color, bool(args.strict_warn))


if __name__ == "__main__":
    raise SystemExit(main())
