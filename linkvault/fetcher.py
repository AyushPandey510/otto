"""Fetch a saved page and extract its main text and metadata.

Order of attempts, cheapest first:
1. Plain HTTP GET through the SSRF guard (manual redirects, each hop re-checked; byte, time and
   content-type limits). HTML goes through trafilatura; PDFs through pypdf.
2. If that gives almost no text (JS-heavy single-page apps): JSON-LD `articleBody`, then the
   optional headless-browser service (LINKVAULT_RENDER_URL).
3. oEmbed for video/audio/social hosts whose pages have little readable text.
If all of that fails the page is still classified from its URL and title, with low confidence.
"""
from __future__ import annotations

import io
import json
import logging
import re
import time
from dataclasses import dataclass, field
from urllib.parse import quote, urljoin, urlsplit

import httpx
import trafilatura
from trafilatura.utils import decode_file

from .config import settings
from .netguard import GuardedTransport
from .urls import InvalidURL, assert_public_host

log = logging.getLogger("linkvault.fetcher")

HTML_TYPES = ("text/html", "application/xhtml+xml")
TEXT_TYPES = ("text/plain", "text/markdown", "application/xml", "text/xml", "application/rss+xml",
              "application/atom+xml")
PDF_TYPES = ("application/pdf", "application/x-pdf")
_TRANSIENT_STATUS = {408, 425, 429, 500, 502, 503, 504, 522, 524}

# oEmbed endpoints for hosts whose HTML is mostly a JS shell.
OEMBED = {
    "youtube.com": "https://www.youtube.com/oembed?format=json&url={url}",
    "vimeo.com": "https://vimeo.com/api/oembed.json?url={url}",
    "open.spotify.com": "https://open.spotify.com/oembed?url={url}",
    "soundcloud.com": "https://soundcloud.com/oembed?format=json&url={url}",
    "tiktok.com": "https://www.tiktok.com/oembed?url={url}",
    "twitter.com": "https://publish.twitter.com/oembed?omit_script=1&url={url}",
    "x.com": "https://publish.twitter.com/oembed?omit_script=1&url={url}",
}


@dataclass
class PageContent:
    url: str
    final_url: str | None = None
    title: str | None = None
    description: str | None = None
    site_name: str | None = None
    image_url: str | None = None
    text: str = ""
    truncated: bool = False
    fetch_error: str | None = None
    # True when the error is worth retrying later (timeouts, 429, 5xx).
    transient: bool = False
    status_code: int | None = None
    # html, pdf, text, rendered, jsonld, oembed, metadata, none
    extraction: str = "none"
    paywalled: bool = False
    # Extra signals for the categorizer (all optional, best effort).
    keywords: list[str] = field(default_factory=list)      # meta keywords, article:tag, JSON-LD keywords, topics
    sections: list[str] = field(default_factory=list)      # article:section, breadcrumbs, site categories
    schema_types: list[str] = field(default_factory=list)  # JSON-LD @type values, e.g. Recipe, Product
    og_type: str | None = None
    headings: list[str] = field(default_factory=list)      # h1-h3
    lang: str | None = None
    author: str | None = None
    published: str | None = None                            # ISO date string as the page gives it
    scholarly: bool = False                                 # citation_* meta tags (Google Scholar)

    @property
    def word_count(self) -> int:
        return len(self.text.split())


class FetchError(Exception):
    def __init__(self, msg: str, *, transient: bool = False, status: int | None = None):
        super().__init__(msg)
        self.transient, self.status = transient, status


@dataclass
class _Download:
    final_url: str
    content_type: str
    charset: str | None
    body: bytes


def _client(timeout: float) -> httpx.Client:
    return httpx.Client(
        transport=GuardedTransport() if settings.block_private_hosts else httpx.HTTPTransport(trust_env=False),
        follow_redirects=False, trust_env=False,
        timeout=httpx.Timeout(timeout, connect=min(timeout, 5.0)),
        headers={"User-Agent": settings.user_agent,
                 "Accept": "text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8,*/*;q=0.5",
                 "Accept-Language": "en;q=1.0, *;q=0.5"},
    )


def download(url: str, *, deadline: float | None = None, client: httpx.Client | None = None) -> _Download:
    """GET with manual redirects; every hop must be http(s) and resolve to public addresses."""
    deadline = deadline or time.monotonic() + settings.fetch_deadline_s
    own = client is None
    client = client or _client(settings.fetch_timeout_s)
    try:
        current = url
        for _ in range(settings.max_redirects + 1):
            parts = urlsplit(current)
            if parts.scheme not in ("http", "https"):
                raise FetchError(f"redirect to unsupported scheme: {parts.scheme}")
            if parts.username or parts.password:
                raise FetchError("URLs with credentials are not fetched")
            if settings.block_private_hosts:
                assert_public_host(current)
            with client.stream("GET", current) as r:
                if r.is_redirect:
                    loc = r.headers.get("location")
                    if not loc:
                        raise FetchError(f"redirect without location ({r.status_code})")
                    current = urljoin(current, loc)
                    continue
                if r.status_code >= 400:
                    raise FetchError(f"HTTP {r.status_code}", status=r.status_code,
                                     transient=r.status_code in _TRANSIENT_STATUS)
                ctype = r.headers.get("content-type", "").split(";")[0].strip().lower()
                cap = settings.max_pdf_bytes if ctype in PDF_TYPES else settings.max_fetch_bytes
                declared = r.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > cap and ctype in PDF_TYPES:
                    raise FetchError(f"file too large ({int(declared)} bytes)")
                body = bytearray()
                for chunk in r.iter_bytes():
                    body += chunk
                    if len(body) >= cap:
                        del body[cap:]
                        break
                    if time.monotonic() > deadline:
                        raise FetchError("download took too long", transient=True)
                return _Download(str(r.url), ctype, r.charset_encoding, bytes(body))
        raise FetchError(f"more than {settings.max_redirects} redirects")
    except httpx.TimeoutException as e:
        raise FetchError(f"timeout: {e}", transient=True) from e
    except httpx.ConnectError as e:
        msg = str(e)
        raise FetchError(msg if msg.startswith("blocked") else f"connect: {msg}",
                         transient=not msg.startswith(("blocked", "cannot resolve"))) from e
    except httpx.HTTPError as e:
        raise FetchError(f"{type(e).__name__}: {e}", transient=True) from e
    except InvalidURL as e:
        raise FetchError(str(e)) from e
    finally:
        if own:
            client.close()


def fetch_page(url: str) -> PageContent:
    deadline = time.monotonic() + settings.fetch_deadline_s
    try:
        d = download(url, deadline=deadline)
    except FetchError as e:
        page = PageContent(url=url, fetch_error=str(e), transient=e.transient, status_code=e.status)
        page = _enrich_thin(page, deadline)
        _site_extras(page, deadline)
        return page

    if d.content_type in PDF_TYPES or (not d.content_type and d.body[:5] == b"%PDF-"):
        page = extract_pdf(url, d.body)
    elif d.content_type in HTML_TYPES or not d.content_type or d.content_type.endswith("+xml"):
        html = d.body.decode(d.charset, errors="replace") if d.charset else decode_file(d.body)
        page = extract(url, html)
        page.final_url = d.final_url
        page = _enrich_thin(page, deadline, was_html=True)
        _site_extras(page, deadline)
        return page
    elif d.content_type in TEXT_TYPES or d.content_type.startswith("text/"):
        text = d.body.decode(d.charset or "utf-8", errors="replace")
        page = PageContent(url=url, text=text[: settings.max_page_chars],
                           truncated=len(text) > settings.max_page_chars, extraction="text")
    else:
        page = PageContent(url=url, fetch_error=f"unsupported content type: {d.content_type}",
                           extraction="none")
    page.final_url = d.final_url
    return _enrich_thin(page, deadline)


def _is_thin(page: PageContent) -> bool:
    return len(page.text.strip()) < settings.thin_text_chars


def _enrich_thin(page: PageContent, deadline: float, was_html: bool = False) -> PageContent:
    """Fallbacks for pages whose HTML had little readable text."""
    if not _is_thin(page):
        return page
    if settings.render_url and was_html:
        rendered = render(page.final_url or page.url)
        if rendered:
            better = extract(page.url, rendered)
            if len(better.text) > len(page.text):
                better.final_url, better.extraction = page.final_url, "rendered"
                better.paywalled = better.paywalled or page.paywalled
                for f in ("title", "description", "site_name", "image_url"):
                    setattr(better, f, getattr(better, f) or getattr(page, f))
                page = better
    if _is_thin(page) and time.monotonic() < deadline:
        _apply_oembed(page)
    return page


# ---------------------------------------------------------------- extractors

_JSONLD = re.compile(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', re.S | re.I)
_PAYWALL = re.compile(r'"isAccessibleForFree"\s*:\s*"?(false|False|FALSE)"?')


def _jsonld_objects(html: str):
    for block in _JSONLD.findall(html)[:10]:
        try:
            data = json.loads(block.strip())
        except ValueError:
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            obj = stack.pop()
            if isinstance(obj, dict):
                yield obj
                if isinstance(obj.get("@graph"), list):
                    stack.extend(obj["@graph"])
            elif isinstance(obj, list):
                stack.extend(obj)


def extract(url: str, html: str) -> PageContent:
    meta = trafilatura.extract_metadata(html)
    text = trafilatura.extract(html, include_comments=False, include_tables=False) or ""
    extraction = "html"
    ld = list(_jsonld_objects(html))
    if len(text) < settings.thin_text_chars:
        # Many JS-rendered news/blog pages still ship the article in JSON-LD.
        body = max((o.get("articleBody") for o in ld if isinstance(o.get("articleBody"), str)), key=len, default="")
        if len(body) > len(text):
            text, extraction = body, "jsonld"
    limit = settings.max_page_chars
    page = PageContent(
        url=url,
        title=getattr(meta, "title", None),
        description=getattr(meta, "description", None),
        site_name=getattr(meta, "sitename", None),
        image_url=getattr(meta, "image", None),
        text=text[:limit],
        truncated=len(text) > limit,
        extraction=extraction if text else ("metadata" if getattr(meta, "title", None) else "none"),
        paywalled=bool(_PAYWALL.search(html)),
        author=getattr(meta, "author", None),
        published=getattr(meta, "date", None),
        lang=getattr(meta, "language", None),
    )
    _add_signals(page, html, ld, meta)
    return page


def _clean_list(values, limit: int, max_len: int = 60) -> list[str]:
    out: list[str] = []
    for v in values:
        if not isinstance(v, str):
            continue
        v = re.sub(r"\s+", " ", v).strip(" |>/-\u203a\u00bb")
        if v and len(v) <= max_len and v.lower() not in (o.lower() for o in out):
            out.append(v)
        if len(out) >= limit:
            break
    return out


def _split_keywords(v) -> list[str]:
    if isinstance(v, list):
        return [x for item in v for x in _split_keywords(item)]
    if isinstance(v, str):
        return [k for k in re.split(r"[,;|]", v) if k.strip()]
    return []


def _add_signals(page: PageContent, html: str, ld: list[dict], meta) -> None:
    """Keywords, sections, schema.org types, og:type and headings. Never raises."""
    keywords: list[str] = list(getattr(meta, "tags", None) or [])
    sections: list[str] = list(getattr(meta, "categories", None) or [])
    types: list[str] = []
    for o in ld:
        t = o.get("@type")
        types += [t] if isinstance(t, str) else [x for x in t if isinstance(x, str)] if isinstance(t, list) else []
        keywords += _split_keywords(o.get("keywords"))
        sections += _split_keywords(o.get("articleSection")) + _split_keywords(o.get("genre"))
        if o.get("@type") == "BreadcrumbList" and isinstance(o.get("itemListElement"), list):
            for el in o["itemListElement"]:
                if not isinstance(el, dict):
                    continue
                item = el.get("item")
                name = el.get("name") or (item.get("name") if isinstance(item, dict) else None)
                if isinstance(name, str):
                    sections.append(name)
    try:
        import lxml.html

        doc = lxml.html.fromstring(html[:2_000_000])
        for m in doc.iter("meta"):
            key = (m.get("name") or m.get("property") or "").lower()
            val = m.get("content") or ""
            if key in ("keywords", "news_keywords", "article:tag", "video:tag", "book:tag"):
                keywords += _split_keywords(val)
            elif key in ("article:section", "section", "category"):
                sections.append(val)
            elif key == "og:type" and val:
                page.og_type = val.strip().lower()[:40]
            elif key.startswith("citation_"):
                page.scholarly = True
            elif key in ("author", "article:author") and not page.author and val and "://" not in val:
                page.author = val.strip()[:120]
            elif key == "article:published_time" and not page.published:
                page.published = val.strip()[:40]
        page.headings = _clean_list((h.text_content() for h in doc.iter("h1", "h2", "h3")), 15, 140)
        if not page.lang:
            page.lang = (doc.get("lang") or "").split("-")[0].lower() or None
    except Exception as e:  # noqa: BLE001 - signals are optional
        log.debug("signal extraction failed: %s", e)
    page.keywords = _clean_list(keywords, 25, 40)
    page.sections = [s for s in _clean_list(sections, 10, 60) if s.lower() not in {"home", "homepage", "index"}]
    page.schema_types = _clean_list(types, 10, 60)


def extract_pdf(url: str, data: bytes) -> PageContent:
    from pypdf import PdfReader

    limit = settings.max_page_chars
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            reader.decrypt("")
        title = (reader.metadata.title if reader.metadata else None) or None
        parts, size = [], 0
        for page in reader.pages[:30]:
            t = page.extract_text() or ""
            parts.append(t)
            size += len(t)
            if size > limit:
                break
        text = "\n".join(parts).strip()
    except Exception as e:  # noqa: BLE001 - malformed PDFs are common
        return PageContent(url=url, fetch_error=f"pdf: {e}", extraction="none")
    if not title and text:
        title = text.splitlines()[0][:200]
    return PageContent(url=url, title=title, text=text[:limit], truncated=len(text) > limit,
                       extraction="pdf" if text else "none")


def render(url: str) -> str | None:
    """Ask the headless-browser service for the rendered HTML (Browserless `/content` API)."""
    try:
        with httpx.Client(timeout=30, trust_env=False) as c:
            r = c.post(settings.render_url, json={
                "url": url,
                "gotoOptions": {"waitUntil": "networkidle2", "timeout": 20000},
                "rejectResourceTypes": ["image", "media", "font"],
            })
            r.raise_for_status()
            return r.text[: settings.max_fetch_bytes]
    except httpx.HTTPError as e:
        log.info("render failed for %s: %s", url, e)
        return None


def _oembed_endpoint(url: str) -> str | None:
    host = (urlsplit(url).hostname or "").lower()
    host = host[4:] if host.startswith("www.") else host
    host = "youtube.com" if host in {"m.youtube.com", "youtu.be", "music.youtube.com"} else host
    tmpl = OEMBED.get(host)
    return tmpl.format(url=quote(url, safe="")) if tmpl else None


def _apply_oembed(page: PageContent) -> None:
    endpoint = _oembed_endpoint(page.final_url or page.url)
    if not endpoint:
        return
    try:
        d = download(endpoint, deadline=time.monotonic() + 8)
        data = json.loads(d.body)
    except (FetchError, ValueError) as e:
        log.info("oembed failed for %s: %s", page.url, e)
        return
    page.title = page.title or data.get("title")
    page.site_name = page.site_name or data.get("provider_name")
    page.image_url = page.image_url or data.get("thumbnail_url")
    bits = [f"{data.get('type', 'media')} by {data['author_name']}" if data.get("author_name") else "",
            data.get("title") or "", re.sub(r"<[^>]+>", " ", data.get("html") or "") if "twitter" in endpoint else ""]
    text = "\n".join(b.strip() for b in bits if b and b.strip())
    if len(text) > len(page.text):
        page.text = text[: settings.max_page_chars]
    page.extraction = "oembed"
    # The page itself failed but oEmbed answered: good enough, not worth retrying.
    if page.fetch_error:
        page.transient = False


# ---------------------------------------------------------------- site extras
# Cheap public JSON endpoints that say more about a page than its HTML does. Best effort: any
# failure leaves the page as it was. All requests go through `download` (SSRF guard, size caps).

_GITHUB_REPO = re.compile(r"^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)(?:/|$)")
_GITHUB_RESERVED = {"orgs", "settings", "marketplace", "topics", "collections", "trending", "features",
                    "sponsors", "about", "pricing", "login", "join", "explore", "notifications", "search"}
_REDDIT_SUB = re.compile(r"^/r/([A-Za-z0-9_]{2,30})(?:/|$)")


def _json(url: str, deadline: float) -> dict | list | None:
    if time.monotonic() > deadline:
        return None
    try:
        d = download(url, deadline=min(deadline, time.monotonic() + 6))
        return json.loads(d.body)
    except (FetchError, ValueError) as e:
        log.info("site extra failed for %s: %s", url, e)
        return None


def _site_extras(page: PageContent, deadline: float) -> None:
    parts = urlsplit(page.final_url or page.url)
    host = (parts.hostname or "").lower().removeprefix("www.")
    try:
        if host == "github.com":
            _github(page, parts.path, deadline)
        elif host in ("reddit.com", "old.reddit.com", "np.reddit.com"):
            _reddit(page, parts.path, deadline)
    except Exception as e:  # noqa: BLE001 - extras must never break a fetch
        log.info("site extras crashed for %s: %s", page.url, e)


def _github(page: PageContent, path: str, deadline: float) -> None:
    m = _GITHUB_REPO.match(path)
    if not m or m.group(1).lower() in _GITHUB_RESERVED:
        return
    data = _json(f"https://api.github.com/repos/{m.group(1)}/{m.group(2)}", deadline)
    if not isinstance(data, dict) or "full_name" not in data:
        return
    topics = [t for t in data.get("topics") or [] if isinstance(t, str)]
    lang = data.get("language")
    page.keywords = _clean_list(topics + ([lang] if isinstance(lang, str) else []) + page.keywords, 25, 40)
    if "SoftwareSourceCode" not in page.schema_types:
        page.schema_types.append("SoftwareSourceCode")
    desc = data.get("description")
    if isinstance(desc, str) and desc.strip():
        page.description = page.description or desc.strip()
        if _is_thin(page):
            page.text = (desc.strip() + "\n" + page.text).strip()
    page.title = page.title or data["full_name"]
    page.site_name = page.site_name or "GitHub"
    if page.fetch_error:
        page.fetch_error, page.transient, page.extraction = None, False, "api"


def _reddit(page: PageContent, path: str, deadline: float) -> None:
    m = _REDDIT_SUB.match(path)
    if not m:
        return
    sub = m.group(1)
    page.sections = _clean_list([f"r/{sub}"] + page.sections, 10, 60)
    page.keywords = _clean_list([sub.lower()] + page.keywords, 25, 40)
    if not _is_thin(page) or "/comments/" not in path:
        return
    data = _json(f"https://www.reddit.com{path.rstrip('/')}.json?limit=1&raw_json=1", deadline)
    try:
        post = data[0]["data"]["children"][0]["data"]  # type: ignore[index]
    except (TypeError, KeyError, IndexError):
        return
    page.title = page.title or post.get("title")
    body = "\n".join(x for x in (post.get("title"), post.get("selftext")) if isinstance(x, str) and x)
    if len(body) > len(page.text):
        page.text = body[: settings.max_page_chars]
        page.extraction = "api"
    page.site_name = page.site_name or "Reddit"
    if page.fetch_error and page.text:
        page.fetch_error, page.transient = None, False
