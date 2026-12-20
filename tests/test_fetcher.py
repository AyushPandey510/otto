import ipaddress
import socket
import time

import pytest

from linkvault import fetcher, netguard
from linkvault.fetcher import fetch_page

from .helpers import override, serve, tiny_pdf

ARTICLE = "<html><head><title>Deep dive into Postgres indexes</title>" \
          "<meta name='description' content='B-trees, GIN and BRIN explained'></head><body><article>" \
          + "<p>Postgres supports several index types. A B-tree index is the default and fits most queries. " \
            "GIN indexes speed up JSONB and full-text search, while BRIN suits huge append-only tables.</p>" * 8 \
          + "</article></body></html>"
SPA = """<html><head><title>Paywalled story</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"NewsArticle",
"isAccessibleForFree":"False","articleBody":"%s"}]}</script></head>
<body><div id="root"></div><script src="/app.js"></script></body></html>""" % ("The council approved the new tram line today. " * 12)


def html(body):
    return (200, {"Content-Type": "text/html; charset=utf-8"}, body)


ROUTES = {
    "/article": html(ARTICLE),
    "/spa": html(SPA),
    "/redirect": (302, {"Location": "/article"}, b""),
    "/redirect-meta": (301, {"Location": "http://169.254.169.254/latest/meta-data/"}, b""),
    "/redirect-ftp": (302, {"Location": "ftp://example.com/x"}, b""),
    "/loop": (302, {"Location": "/loop"}, b""),
    "/pdf": (200, {"Content-Type": "application/pdf"}, tiny_pdf("Attention is all you need transformer paper")),
    "/png": (200, {"Content-Type": "image/png"}, b"\x89PNG...."),
    "/busy": (503, {"Content-Type": "text/html"}, b"try later"),
    "/gone": (404, {"Content-Type": "text/html"}, b"nope"),
    "/big": (200, {"Content-Type": "text/html"}, lambda h: [h.wfile.write(b"<p>" + b"x" * 65536 + b"</p>") for _ in range(200)]),
    "/slow": (200, {"Content-Type": "text/html"}, lambda h: time.sleep(3)),
    "/latin1": (200, {"Content-Type": "text/html"},
                ("<html><head><meta charset='iso-8859-1'><title>Caf\xe9 cr\xe8me</title></head><body><p>"
                 + "Un caf\xe9 cr\xe8me tr\xe8s agr\xe9able au bord du lac. " * 20 + "</p></body></html>").encode("latin-1")),
}


@pytest.fixture()
def site(monkeypatch):
    """Local server, with 127.0.0.1 treated as public so the guard's other rules can be tested."""
    real = netguard.is_public_ip

    def fake_public(ip):
        return ip == ipaddress.ip_address("127.0.0.1") or real(ip)
    monkeypatch.setattr(netguard, "is_public_ip", fake_public)
    with serve(ROUTES) as base:
        yield base


def test_html_article(site):
    p = fetch_page(site + "/article")
    assert p.fetch_error is None and p.extraction == "html"
    assert p.title == "Deep dive into Postgres indexes" and "GIN indexes" in p.text
    assert p.final_url == site + "/article"


def test_redirect_followed_and_final_url_recorded(site):
    p = fetch_page(site + "/redirect")
    assert p.final_url == site + "/article" and "B-tree" in p.text


def test_redirect_to_metadata_endpoint_blocked(site):
    p = fetch_page(site + "/redirect-meta")
    assert "non-public" in p.fetch_error and p.text == "" and not p.transient


def test_redirect_to_other_scheme_and_loops_refused(site):
    assert "unsupported scheme" in fetch_page(site + "/redirect-ftp").fetch_error
    with override(max_redirects=3):
        assert "redirects" in fetch_page(site + "/loop").fetch_error


def test_js_shell_uses_jsonld_and_detects_paywall(site):
    p = fetch_page(site + "/spa")
    assert p.extraction in ("html", "jsonld") and "tram line" in p.text and p.paywalled


def test_pdf_text_extracted(site):
    p = fetch_page(site + "/pdf")
    assert p.extraction == "pdf" and "transformer" in p.text


def test_unsupported_type_and_http_errors(site):
    assert "unsupported content type" in fetch_page(site + "/png").fetch_error
    busy = fetch_page(site + "/busy")
    assert busy.transient and busy.status_code == 503
    gone = fetch_page(site + "/gone")
    assert not gone.transient and gone.status_code == 404


def test_size_cap(site):
    with override(max_fetch_bytes=200_000):
        d = fetcher.download(site + "/big")
    assert len(d.body) == 200_000


def test_timeout_is_transient(site):
    with override(fetch_timeout_s=0.5):
        p = fetch_page(site + "/slow")
    assert p.transient and "timeout" in p.fetch_error


def test_charset_from_meta_tag(site):
    p = fetch_page(site + "/latin1")
    assert p.title == "Café crème" and "très" in p.text


def test_loopback_blocked_without_override():
    with serve(ROUTES) as base:
        p = fetch_page(base + "/article")
    assert "non-public" in p.fetch_error


def test_dns_rebinding_blocked_at_connect(site, monkeypatch):
    """Pre-check sees a public IP, the connection-time lookup gets a private one: must refuse."""
    port = int(site.rsplit(":", 1)[1])
    answers = iter([[("x", "x", "x", "", ("93.184.216.34", port))]])
    real = socket.getaddrinfo

    def flip(host, *a, **k):
        if host == "rebind.test":
            return next(answers, [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.7", port))])
        return real(host, *a, **k)
    monkeypatch.setattr(socket, "getaddrinfo", flip)
    p = fetch_page(f"http://rebind.test:{port}/article")
    assert "non-public" in p.fetch_error and p.text == ""


def test_oembed_fallback_for_video_hosts(monkeypatch):
    calls = []

    def fake_download(url, **kw):
        calls.append(url)
        if "oembed" in url:
            return fetcher._Download(url, "application/json", "utf-8",
                                     b'{"type":"video","title":"Rust in 100 seconds","author_name":"Fireship",'
                                     b'"provider_name":"YouTube","thumbnail_url":"https://i.ytimg.com/x.jpg"}')
        raise fetcher.FetchError("HTTP 429", transient=True, status=429)
    monkeypatch.setattr(fetcher, "download", fake_download)
    p = fetch_page("https://youtube.com/watch?v=5C_HPTJg5ek")
    assert p.extraction == "oembed" and p.title == "Rust in 100 seconds" and "Fireship" in p.text
    assert not p.transient  # good enough; don't retry the page
    assert calls[1].startswith("https://www.youtube.com/oembed")


def test_render_service_used_for_thin_pages(site, monkeypatch):
    rendered = []
    monkeypatch.setattr(fetcher, "render", lambda url: rendered.append(url) or ARTICLE)
    with override(render_url="http://renderer.internal/content"):
        assert fetch_page(site + "/png").extraction == "none"
        assert rendered == []  # non-HTML is never sent to the renderer
        thin = html("<html><head><title>App</title></head><body><div id=root></div></body></html>")
        with serve({"/app": thin}) as other:
            p = fetch_page(other + "/app")
    assert p.extraction == "rendered" and "BRIN" in p.text and p.title
