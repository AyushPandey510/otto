"""URL canonicalization (for cross-user dedupe) and SSRF checks (for safe fetching)."""
from __future__ import annotations

import hashlib
import ipaddress
import re
import socket
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

# Query params that only track the click, never change the content.
TRACKING_PARAMS = re.compile(
    r"^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si|ref_src|ref|_hsenc|_hsmi|yclid|spm)$",
    re.I,
)


class InvalidURL(ValueError):
    pass


def canonicalize(raw: str) -> str:
    raw = (raw or "").strip()
    if not raw:
        raise InvalidURL("empty URL")
    if "://" not in raw:
        raw = "https://" + raw
    parts = urlsplit(raw)
    scheme = parts.scheme.lower()
    if scheme not in {"http", "https"}:
        raise InvalidURL(f"unsupported scheme: {scheme}")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host or "." not in host and host != "localhost":
        raise InvalidURL("missing or invalid host")
    if host.startswith("www."):
        host = host[4:]
    if host in {"m.youtube.com", "youtu.be"}:
        # youtu.be/<id> -> youtube.com/watch?v=<id>
        if host == "youtu.be" and parts.path.strip("/"):
            return canonicalize(f"https://youtube.com/watch?v={parts.path.strip('/')}")
        host = "youtube.com"
    port = parts.port
    netloc = host if port in (None, 80, 443) else f"{host}:{port}"
    query = urlencode(sorted((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                             if not TRACKING_PARAMS.match(k)))
    path = parts.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    # Fragments are dropped except hash-routed apps ("#/...", "#!").
    fragment = parts.fragment if parts.fragment.startswith(("/", "!")) else ""
    return urlunsplit(("https" if scheme == "http" else scheme, netloc, path, query, fragment))


def url_hash(canonical: str) -> str:
    return hashlib.sha256(canonical.encode()).hexdigest()


def assert_public_host(url: str) -> None:
    """Raise InvalidURL if the URL's host resolves to any private, loopback, link-local or reserved
    address. A fast, readable pre-check; the binding guarantee is the socket-level guard in
    `netguard.py`, which re-resolves and pins the checked address for the actual connection
    (so DNS rebinding can't slip past this check)."""
    from .netguard import is_public_ip

    parts = urlsplit(url)
    host = parts.hostname or ""
    try:
        infos = socket.getaddrinfo(host, parts.port or 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as e:
        raise InvalidURL(f"cannot resolve host {host}") from e
    for info in infos:
        if not is_public_ip(ipaddress.ip_address(info[4][0].split("%")[0])):
            raise InvalidURL(f"host {host} resolves to a non-public address")
