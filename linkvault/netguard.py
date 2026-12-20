"""SSRF protection for outbound fetches of user-supplied URLs.

Checking a hostname before the request is not enough: DNS can answer differently a moment later
(DNS rebinding) and redirects can point anywhere. So the guard sits in the socket layer: every TCP
connection resolves the host itself, refuses if *any* address is non-public, and connects to the
address it checked. TLS still verifies the certificate against the original hostname (SNI).

Defense in depth for production: run the worker in a subnet with no route to internal services
or the cloud metadata endpoint.
"""
from __future__ import annotations

import ipaddress
import socket
import ssl
import typing

import certifi
import httpcore
import httpx

_NAT64 = ipaddress.ip_network("64:ff9b::/96")


class BlockedAddress(httpcore.ConnectError):
    pass


def is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_public_ip(ip.ipv4_mapped)
        if ip in _NAT64:
            return is_public_ip(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF))
        if ip.sixtofour is not None:
            return is_public_ip(ip.sixtofour)
    return ip.is_global and not ip.is_multicast


def resolve_public(host: str, port: int) -> list[str]:
    """Resolve and return addresses, or raise BlockedAddress if any of them is not public."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise httpcore.ConnectError(f"cannot resolve host {host}") from e
    addrs = list(dict.fromkeys(info[4][0] for info in infos))
    for a in addrs:
        if not is_public_ip(ipaddress.ip_address(a.split("%")[0])):
            raise BlockedAddress(f"blocked: host {host} resolves to a non-public address")
    if not addrs:
        raise httpcore.ConnectError(f"cannot resolve host {host}")
    return addrs


class GuardedBackend(httpcore.NetworkBackend):
    def __init__(self, inner: httpcore.NetworkBackend | None = None) -> None:
        self._inner = inner or httpcore.SyncBackend()

    def connect_tcp(self, host: str, port: int, timeout: float | None = None,
                    local_address: str | None = None,
                    socket_options: typing.Iterable | None = None) -> httpcore.NetworkStream:
        last: Exception | None = None
        for addr in resolve_public(host, port):
            try:
                return self._inner.connect_tcp(addr, port, timeout=timeout, local_address=local_address,
                                               socket_options=socket_options)
            except httpcore.ConnectError as e:  # try the next address
                last = e
        raise last or httpcore.ConnectError(f"cannot connect to {host}")

    def connect_unix_socket(self, *args, **kwargs):  # pragma: no cover
        raise BlockedAddress("blocked: unix sockets")

    def sleep(self, seconds: float) -> None:  # pragma: no cover
        self._inner.sleep(seconds)


class GuardedTransport(httpx.HTTPTransport):
    """httpx transport whose every connection goes through GuardedBackend. Never uses proxies."""

    def __init__(self, backend: httpcore.NetworkBackend | None = None, **limits) -> None:
        super().__init__(trust_env=False)
        self._pool = httpcore.ConnectionPool(
            ssl_context=ssl.create_default_context(cafile=certifi.where()),
            network_backend=GuardedBackend(backend),
            max_connections=limits.get("max_connections", 10),
            max_keepalive_connections=limits.get("max_keepalive_connections", 0),
            http1=True, http2=False, retries=0,
        )
