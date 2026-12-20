import pytest

from linkvault.urls import InvalidURL, assert_public_host, canonicalize


@pytest.mark.parametrize("raw,expected", [
    ("https://www.Example.com/a/?utm_source=x&b=2&a=1#section", "https://example.com/a?a=1&b=2"),
    ("example.com", "https://example.com/"),
    ("http://example.com:443/x", "https://example.com/x"),
    ("https://youtu.be/dQw4w9WgXcQ?si=abc", "https://youtube.com/watch?v=dQw4w9WgXcQ"),
    ("https://m.youtube.com/watch?v=abc&fbclid=1", "https://youtube.com/watch?v=abc"),
    ("https://app.example.com/#/inbox/3", "https://app.example.com/#/inbox/3"),
])
def test_canonicalize(raw, expected):
    assert canonicalize(raw) == expected


@pytest.mark.parametrize("bad", ["", "ftp://x.com/f", "javascript:alert(1)", "https://nohost"])
def test_rejects_bad(bad):
    with pytest.raises(InvalidURL):
        canonicalize(bad)


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://localhost:8000/", "http://10.0.0.5/", "http://169.254.169.254/latest"])
def test_ssrf_guard(url):
    with pytest.raises(InvalidURL):
        assert_public_host(url)
