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
from dataclasses import dataclass
from pathlib import Path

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
    while url and url[-1] in ".,;:'\"!?)]}>\\":
        url = url[:-1]
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or not parsed.netloc:
        return None
    host = (parsed.hostname or "").lower()
    if not host or host in SKIP_HOSTS:
        return None
    # Strip fragment for HTTP verification
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, parsed.query, ""))


def collect_external_urls(repo_root: Path, site_dir: Path | None) -> dict[str, set[str]]:
    url_sources: dict[str, set[str]] = defaultdict(set)

    def add_url(raw_url: str, source_label: str) -> None:
        cleaned = clean_url(raw_url)
        if cleaned:
            url_sources[cleaned].add(source_label)

    # 1. _data/*.yml
    data_dir = repo_root / "_data"
    if data_dir.is_dir():
        for yml_path in sorted(data_dir.glob("*.yml")):
            rel = yml_path.relative_to(repo_root).as_posix()
            text = yml_path.read_text(encoding="utf-8", errors="ignore")
            for match in URL_RE.finditer(text):
                add_url(match.group(0), rel)
            for match in ARXIV_YAML_RE.finditer(text):
                add_url(f"https://arxiv.org/abs/{match.group(1)}", rel)
            if yml_path.name == "socials.yml":
                for m in SCHOLAR_YAML_RE.finditer(text):
                    add_url(f"https://scholar.google.com/citations?user={m.group(1)}", rel)
                for m in GITHUB_YAML_RE.finditer(text):
                    add_url(f"https://github.com/{m.group(1)}", rel)
                for m in LINKEDIN_YAML_RE.finditer(text):
                    add_url(f"https://www.linkedin.com/in/{m.group(1)}", rel)

    # 2. _notes/*.md
    notes_dir = repo_root / "_notes"
    if notes_dir.is_dir():
        for md_path in sorted(notes_dir.glob("*.md")):
            rel = md_path.relative_to(repo_root).as_posix()
            text = md_path.read_text(encoding="utf-8", errors="ignore")
            for match in URL_RE.finditer(text):
                add_url(match.group(0), rel)

    # 3. Built _site/**/*.html (if present), else root *.html templates
    if site_dir is not None and site_dir.is_dir():
        for html_path in sorted(site_dir.rglob("*.html")):
            rel = f"_site/{html_path.relative_to(site_dir).as_posix()}"
            text = html_path.read_text(encoding="utf-8", errors="ignore")
            for match in URL_RE.finditer(text):
                add_url(match.group(0), rel)
    else:
        for html_path in sorted(repo_root.glob("*.html")):
            rel = html_path.relative_to(repo_root).as_posix()
            text = html_path.read_text(encoding="utf-8", errors="ignore")
            for match in URL_RE.finditer(text):
                add_url(match.group(0), rel)

    return url_sources


def classify_response(url: str, code: int | None, error_msg: str | None) -> tuple[str, str]:
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    is_bot_walled = host in BOT_WALLED_HOSTS or any(host.endswith(f".{h}") for h in BOT_WALLED_HOSTS)
    is_critical = host in CRITICAL_HOSTS or any(host.endswith(f".{h}") for h in CRITICAL_HOSTS)

    if code is not None:
        if 200 <= code < 400:
            return "PASS", f"HTTP {code}"
        if code in (403, 429, 999) and is_bot_walled:
            return "WARN", f"HTTP {code} (bot-walled host)"
        if code == 429 and not is_critical:
            return "WARN", "HTTP 429 (rate-limited)"
        return "FAIL", f"HTTP {code}" + (f" ({error_msg})" if error_msg else "")

    return "FAIL", error_msg or "network error"


def _request_once(url: str, method: str, timeout: float, ssl_ctx: ssl.SSLContext) -> tuple[int | None, str | None]:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = urllib.request.Request(url, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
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
    except Exception as exc:
        return None, str(exc)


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
        code, err = _request_once(url, "HEAD", timeout, ssl_ctx)
        # Many hosts reject HEAD with 403/405/400/501; fall back to GET immediately.
        if code in (400, 403, 405, 501, 999) or (code is None and attempt == retries):
            get_code, get_err = _request_once(url, "GET", timeout, ssl_ctx)
            if get_code is not None or code is None:
                code, err = get_code, get_err

        last_code, last_err = code, err
        if code is not None and 200 <= code < 400:
            break
        # Don't waste retries on definitive 404/410 or bot-walled 999.
        if code in (404, 410, 999):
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
        import certifi  # type: ignore[import-not-found]

        certifi_ca = certifi.where()
        if certifi_ca and Path(certifi_ca).is_file():
            return ssl.create_default_context(cafile=certifi_ca), f"certifi ({certifi_ca})"
    except Exception:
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
    results: list[LinkCheckResult] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {
            pool.submit(check_url_python, url, srcs, timeout, retries, ssl_ctx): url
            for url, srcs in sorted(url_sources.items())
        }
        for fut in concurrent.futures.as_completed(futures):
            results.append(fut.result())
    return sorted(results, key=lambda r: ({"FAIL": 0, "WARN": 1, "PASS": 2}[r.status], r.url)), ca_source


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

    by_url: dict[str, tuple[int | None, str | None]] = {}
    for item in payload.get("fail_map", {}).get(str(tmp_path), []):
        u = item.get("url")
        if u:
            st = item.get("status", {})
            code = st.get("code") if isinstance(st, dict) else None
            msg = st.get("text") if isinstance(st, dict) else str(st)
            by_url[u] = (int(code) if isinstance(code, int) else None, msg)
    for item in payload.get("error_map", {}).get(str(tmp_path), []):
        u = item.get("url")
        if u:
            st = item.get("status", {})
            code = st.get("code") if isinstance(st, dict) else None
            msg = st.get("text") if isinstance(st, dict) else str(st)
            by_url[u] = (int(code) if isinstance(code, int) else None, msg)

    results: list[LinkCheckResult] = []
    for url, srcs in sorted(url_sources.items()):
        if url in by_url:
            code, err = by_url[url]
            status, detail = classify_response(url, code, err)
            results.append(LinkCheckResult(url=url, status=status, code=code, detail=detail, sources=tuple(sorted(srcs))))
        else:
            results.append(LinkCheckResult(url=url, status="PASS", code=200, detail="HTTP 200", sources=tuple(sorted(srcs))))
    return sorted(results, key=lambda r: ({"FAIL": 0, "WARN": 1, "PASS": 2}[r.status], r.url))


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


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    repo_root = args.repo_root.resolve()
    use_color = not args.no_color and (
        sys.stdout.isatty() or bool(os.environ.get("FORCE_COLOR")) or os.environ.get("GITHUB_ACTIONS") == "true"
    )

    site_dir: Path | None = None
    if args.site_dir is not None:
        site_dir = args.site_dir if args.site_dir.is_absolute() else (repo_root / args.site_dir)
    elif (repo_root / "_site").is_dir():
        site_dir = repo_root / "_site"

    url_sources = collect_external_urls(repo_root, site_dir)
    if not url_sources:
        print("No external https:// URLs found to check.")
        return 0

    lychee_bin = shutil.which("lychee") if args.backend in ("auto", "lychee") else None
    if args.backend == "lychee" and not lychee_bin:
        print("Error: --backend lychee requested, but 'lychee' was not found on PATH.", file=sys.stderr)
        return 1

    backend_used = "python-urllib"
    results: list[LinkCheckResult] | None = None
    if lychee_bin:
        results = run_lychee_backend(lychee_bin, url_sources, args.timeout, args.retries)
        if results is not None:
            backend_used = "lychee"

    if results is None:
        results, ca_source = run_python_backend(url_sources, args.timeout, args.workers, args.retries)
        backend_used = f"python-urllib (CA: {ca_source})"

    print(f"Checked {len(results)} unique external URL(s) via {backend_used}:\n")
    colors = {"PASS": "32", "WARN": "33", "FAIL": "31"}
    for res in results:
        badge = paint(f"[{res.status:4s}]", colors[res.status], use_color)
        src_preview = ", ".join(res.sources[:3]) + (f" (+{len(res.sources) - 3})" if len(res.sources) > 3 else "")
        print(f"{badge} {res.url} — {res.detail}")
        if res.status != "PASS":
            print(f"       referenced in: {src_preview}")

    counts = {k: sum(1 for r in results if r.status == k) for k in ("PASS", "WARN", "FAIL")}
    summary = f"\nSummary: {counts['PASS']} PASS, {counts['WARN']} WARN, {counts['FAIL']} FAIL"
    failed = counts["FAIL"] > 0 or (args.strict_warn and counts["WARN"] > 0)
    print(paint(summary, "31;1" if failed else "32;1", use_color))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
