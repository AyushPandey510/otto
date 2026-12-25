"""Runtime settings, all from environment variables so the same code runs locally and in production.

Every variable is documented in `.env.example` (dev) and `deploy/.env.production.example` (prod).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _bool(name: str, default: bool) -> bool:
    v = os.getenv(name)
    return default if v is None else v.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    return int(os.getenv(name, str(default)))


def _float(name: str, default: float) -> float:
    return float(os.getenv(name, str(default)))


def _list(name: str, default: str) -> tuple[str, ...]:
    return tuple(o.strip() for o in os.getenv(name, default).split(",") if o.strip())


class ConfigError(RuntimeError):
    pass


@dataclass(frozen=True)
class Settings:
    # "development" or "production". Production refuses to start with unsafe settings.
    env: str = field(default_factory=lambda: os.getenv("LINKVAULT_ENV", "development").lower())
    # DynamoDB table (single-table design, see store.py). The endpoint is only set for
    # DynamoDB Local in development; on AWS it is left empty.
    table_name: str = field(default_factory=lambda: os.getenv("LINKVAULT_TABLE", "linkvault-dev"))
    dynamodb_endpoint: str | None = field(default_factory=lambda: os.getenv("DYNAMODB_ENDPOINT_URL") or None)
    # Create the table on startup if missing (development with DynamoDB Local only).
    create_table: bool = field(default_factory=lambda: _bool("LINKVAULT_CREATE_TABLE", False))
    # How long startup waits for DynamoDB Local to come up before giving up (development only).
    dynamodb_wait_seconds: float = field(default_factory=lambda: _float("LINKVAULT_DYNAMODB_WAIT", 30.0))
    public_url: str = field(default_factory=lambda: os.getenv("LINKVAULT_PUBLIC_URL", "http://localhost:5173").rstrip("/"))

    # ---- categorizing
    # Page text kept for categorizing, tags and summary.
    max_page_chars: int = field(default_factory=lambda: _int("LINKVAULT_MAX_PAGE_CHARS", 24000))

    # ---- fetching
    fetch_timeout_s: float = field(default_factory=lambda: _float("LINKVAULT_FETCH_TIMEOUT_S", 10))
    # Hard wall-clock cap for one fetch including redirects and slow-drip bodies.
    fetch_deadline_s: float = field(default_factory=lambda: _float("LINKVAULT_FETCH_DEADLINE_S", 25))
    max_fetch_bytes: int = field(default_factory=lambda: _int("LINKVAULT_MAX_FETCH_BYTES", 5 * 1024 * 1024))
    max_pdf_bytes: int = field(default_factory=lambda: _int("LINKVAULT_MAX_PDF_BYTES", 15 * 1024 * 1024))
    max_redirects: int = field(default_factory=lambda: _int("LINKVAULT_MAX_REDIRECTS", 5))
    # Block fetches to private/loopback addresses (SSRF guard). Only turn off for local testing.
    block_private_hosts: bool = field(default_factory=lambda: _bool("LINKVAULT_BLOCK_PRIVATE_HOSTS", True))
    user_agent: str = field(default_factory=lambda: os.getenv(
        "LINKVAULT_USER_AGENT", "Mozilla/5.0 (compatible; LinkVaultBot/1.0; +https://linkvault.app/bot)"))
    # Optional headless-browser service for JS-heavy pages (Browserless-compatible `/content`
    # endpoint, e.g. http://renderer:3000/content?token=...). Used only when the plain fetch
    # yields almost no text. Run it on a network with no route to internal services.
    render_url: str | None = field(default_factory=lambda: os.getenv("LINKVAULT_RENDER_URL") or None)
    thin_text_chars: int = field(default_factory=lambda: _int("LINKVAULT_THIN_TEXT_CHARS", 300))

    # ---- jobs
    # "inline": in-process thread pool (local dev). "sqs": the API sends a message to
    # LINKVAULT_QUEUE_URL and the worker Lambda processes it (AWS).
    queue: str = field(default_factory=lambda: os.getenv("LINKVAULT_QUEUE", "inline"))
    queue_url: str | None = field(default_factory=lambda: os.getenv("LINKVAULT_QUEUE_URL") or None)
    worker_threads: int = field(default_factory=lambda: _int("LINKVAULT_WORKER_THREADS", 4))
    max_attempts: int = field(default_factory=lambda: _int("LINKVAULT_MAX_ATTEMPTS", 4))
    # A job "processing" for longer than this is assumed crashed and is reclaimed.
    # Must be longer than the worker Lambda timeout.
    stuck_after_s: int = field(default_factory=lambda: _int("LINKVAULT_STUCK_AFTER_S", 300))
    # Re-process a shared page after this many days (content changes, better rules).
    refresh_after_days: int = field(default_factory=lambda: _int("LINKVAULT_REFRESH_AFTER_DAYS", 30))

    # ---- HTTP / security
    # Comma-separated browser origins allowed to call the API. Native apps are not subject to CORS.
    cors_origins: tuple[str, ...] = field(default_factory=lambda: _list(
        "LINKVAULT_CORS_ORIGINS", "http://localhost:5173,http://localhost:8081"))
    # Number of reverse proxies in front of the API whose X-Forwarded-For we trust (0 = none).
    # On Lambda the caller IP comes from API Gateway's request context instead.
    trusted_proxies: int = field(default_factory=lambda: _int("LINKVAULT_TRUSTED_PROXIES", 0))
    # CloudFront adds this secret header to every request it forwards to API Gateway. When set,
    # requests without it are refused, so nobody can skip CloudFront (and its WAF/rate limits).
    origin_secret: str | None = field(default_factory=lambda: os.getenv("LINKVAULT_ORIGIN_SECRET") or None)
    # Vercel serves the web app and forwards /api/* here, adding this secret in X-LinkVault-Proxy
    # (apps/web/vercel.json). It only proves the visitor IP Vercel reports can be trusted for rate
    # limits; requests without it (the phone app) still work and count by their own IP.
    proxy_secret: str | None = field(default_factory=lambda: os.getenv("LINKVAULT_PROXY_SECRET") or None)
    max_body_bytes: int = field(default_factory=lambda: _int("LINKVAULT_MAX_BODY_BYTES", 256 * 1024))

    # ---- sessions
    token_ttl_days: int = field(default_factory=lambda: _int("LINKVAULT_TOKEN_TTL_DAYS", 90))
    # Sessions unused for this long expire even before the TTL.
    token_idle_days: int = field(default_factory=lambda: _int("LINKVAULT_TOKEN_IDLE_DAYS", 30))
    max_sessions_per_user: int = field(default_factory=lambda: _int("LINKVAULT_MAX_SESSIONS", 20))
    reset_token_minutes: int = field(default_factory=lambda: _int("LINKVAULT_RESET_TOKEN_MINUTES", 30))

    # ---- Sign in with Google
    # The OAuth *web* client ID from Google Cloud (ends in .apps.googleusercontent.com). The web app
    # and the Android app both ask Google for tokens issued to it. Comma-separate to accept more
    # (e.g. an old and a new client during a switch). Empty = Google sign-in is off.
    google_client_ids: tuple[str, ...] = field(default_factory=lambda: _list("LINKVAULT_GOOGLE_CLIENT_ID", ""))

    # ---- rate limits ("count/seconds"), counted in DynamoDB so every Lambda instance shares them.
    rate_limits_enabled: bool = field(default_factory=lambda: _bool("LINKVAULT_RATE_LIMITS", True))
    rl_auth_ip: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_AUTH_IP", "20/60"))
    rl_login_email: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_LOGIN_EMAIL", "10/900"))
    rl_signup_ip: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_SIGNUP_IP", "5/3600"))
    rl_save_user: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_SAVE_USER", "60/60"))
    # Each new page costs a fetch: per-user daily save budget.
    rl_save_user_daily: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_SAVE_USER_DAILY", "500/86400"))
    rl_api_user: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_API_USER", "600/60"))
    # Public collection pages (no sign-in), per visitor IP.
    rl_public_ip: str = field(default_factory=lambda: os.getenv("LINKVAULT_RL_PUBLIC_IP", "120/60"))

    # ---- email (password reset): "ses" (AWS), "smtp", or "log" (dev: printed, not sent).
    mail_provider: str = field(default_factory=lambda: os.getenv("LINKVAULT_MAIL", "log"))
    smtp_host: str | None = field(default_factory=lambda: os.getenv("SMTP_HOST") or None)
    smtp_port: int = field(default_factory=lambda: _int("SMTP_PORT", 587))
    smtp_user: str | None = field(default_factory=lambda: os.getenv("SMTP_USER") or None)
    smtp_password: str | None = field(default_factory=lambda: os.getenv("SMTP_PASSWORD") or None)
    smtp_starttls: bool = field(default_factory=lambda: _bool("SMTP_STARTTLS", True))
    mail_from: str = field(default_factory=lambda: os.getenv("LINKVAULT_MAIL_FROM", "LinkVault <no-reply@linkvault.app>"))

    @property
    def is_production(self) -> bool:
        return self.env in {"prod", "production"}

    def validate(self) -> None:
        """Fail fast on settings that are fine for a laptop but unsafe on the internet."""
        if not self.is_production:
            return
        problems = []
        if self.dynamodb_endpoint:
            problems.append("DYNAMODB_ENDPOINT_URL is for DynamoDB Local only")
        if not self.block_private_hosts:
            problems.append("LINKVAULT_BLOCK_PRIVATE_HOSTS must stay on in production")
        if any(o == "*" or o.startswith("http://") for o in self.cors_origins):
            problems.append("LINKVAULT_CORS_ORIGINS must list your real https origins")
        if not self.public_url.startswith("https://"):
            problems.append("LINKVAULT_PUBLIC_URL must be https in production")
        if self.queue != "sqs" or not self.queue_url:
            problems.append("LINKVAULT_QUEUE=sqs and LINKVAULT_QUEUE_URL are required in production")
        if self.mail_provider == "log":
            problems.append("LINKVAULT_MAIL must be ses or smtp so password-reset emails are sent")
        if any(not c.endswith(".apps.googleusercontent.com") for c in self.google_client_ids):
            problems.append("LINKVAULT_GOOGLE_CLIENT_ID must be OAuth client IDs ending in .apps.googleusercontent.com")
        if problems:
            raise ConfigError("Unsafe production config:\n- " + "\n- ".join(problems))


def parse_rate(spec: str) -> tuple[int, int]:
    count, _, seconds = spec.partition("/")
    return int(count), int(seconds or 60)


settings = Settings()
