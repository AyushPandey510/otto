"""Fixed-window rate limits.

In-memory for a single dev process; DynamoDB counters on AWS so every Lambda instance shares them
(one small write per check). If the counter store errors, the limiter fails open and logs, so it
never takes the whole API down. API Gateway's own throttling sits in front as a global cap.
"""
from __future__ import annotations

import hmac
import logging
import os
import threading
import time
from dataclasses import dataclass
from typing import Protocol

from fastapi import HTTPException, Request, status

from .config import parse_rate, settings

log = logging.getLogger("linkvault.ratelimit")


@dataclass
class Verdict:
    allowed: bool
    retry_after: int


class Backend(Protocol):
    def hit(self, key: str, limit: int, window: int) -> Verdict: ...


class MemoryBackend:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counts: dict[str, tuple[int, float]] = {}

    def hit(self, key: str, limit: int, window: int) -> Verdict:
        now = time.time()
        bucket = int(now // window)
        k = f"{key}:{bucket}"
        with self._lock:
            if len(self._counts) > 100_000:  # crude bound on memory
                self._counts = {kk: v for kk, v in self._counts.items() if v[1] > now}
            count, _ = self._counts.get(k, (0, 0))
            count += 1
            self._counts[k] = (count, (bucket + 1) * window)
        return Verdict(count <= limit, int((bucket + 1) * window - now) + 1)


class DynamoBackend:
    """Counters in the DynamoDB table (atomic ADD, expired by TTL): shared by every Lambda."""

    def __init__(self, store=None) -> None:
        self._store = store

    def hit(self, key: str, limit: int, window: int) -> Verdict:
        from .store import get_store

        now = time.time()
        try:
            count = (self._store or get_store()).incr_counter(key, window)
        except Exception as e:  # noqa: BLE001 - fail open
            log.warning("rate limiter unavailable, allowing request: %s", e)
            return Verdict(True, 0)
        return Verdict(count <= limit, int((int(now // window) + 1) * window - now) + 1)


class RateLimiter:
    def __init__(self, backend: Backend | None = None, enabled: bool | None = None):
        self.enabled = settings.rate_limits_enabled if enabled is None else enabled
        # Shared DynamoDB counters on AWS; in-memory for a single local process.
        on_aws = bool(os.getenv("AWS_LAMBDA_FUNCTION_NAME")) or settings.queue == "sqs"
        self.backend = backend or (DynamoBackend() if on_aws else MemoryBackend())

    def check(self, name: str, ident: str, spec: str) -> None:
        """Count one hit for (name, ident); raise 429 once the limit for the window is passed."""
        if not self.enabled:
            return
        limit, window = parse_rate(spec)
        v = self.backend.hit(f"{name}:{ident}", limit, window)
        if not v.allowed:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "too many requests, slow down",
                                headers={"Retry-After": str(v.retry_after)})


def client_ip(request: Request) -> str:
    """The caller's IP: API Gateway's source IP on Lambda; else X-Forwarded-For for the configured
    number of trusted proxy hops; else the socket peer."""
    # Behind CloudFront (origin verified by the shared secret header), the viewer's address.
    viewer = request.headers.get("cloudfront-viewer-address")
    if viewer and settings.origin_secret and request.headers.get("x-origin-verify") == settings.origin_secret:
        return viewer.rsplit(":", 1)[0].strip("[]")
    # Behind Vercel's /api proxy, where API Gateway only sees Vercel's own address.
    real_ip = request.headers.get("x-real-ip")
    if real_ip and settings.proxy_secret and hmac.compare_digest(
            request.headers.get("x-linkvault-proxy", "").encode(), settings.proxy_secret.encode()):
        return real_ip.strip()
    event = request.scope.get("aws.event") or {}
    src = (event.get("requestContext", {}).get("http", {}) or {}).get("sourceIp")
    if src:
        return src
    hops = settings.trusted_proxies
    if hops > 0:
        xff = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if len(xff) >= hops:
            return xff[-hops]
    return request.client.host if request.client else "unknown"
