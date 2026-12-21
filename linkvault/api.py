"""HTTP API. Runs under uvicorn locally and on AWS Lambda behind API Gateway (lambda_handlers.py).

Run locally:  uvicorn linkvault.api:app --reload
"""
from __future__ import annotations

import hmac
import logging
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field, field_validator

from . import learning
from . import rules as rules_mod
from .auth import (
    burn_password_check,
    check_reset_token,
    consume_reset_token,
    create_reset_token,
    current_token,
    current_user,
    hash_password,
    issue_token,
    verify_password,
)
from .config import settings
from .google_auth import GoogleTokenError, GoogleVerifier, make_google_verifier
from .learning import Personalizer
from .logging_setup import setup_logging
from .mailer import Mailer, make_mailer
from .pipeline import InlineQueue, JobQueue, make_queue
from .ratelimit import RateLimiter, client_ip
from .sharing import make_router as collections_router
from .store import Conflict, Link, Page, Rule, Store, Token, User, get_store, new_id, utcnow
from .taxonomy import CATEGORIES, CONTENT_TYPES
from .urls import InvalidURL, canonicalize, url_hash

log = logging.getLogger("linkvault")
access_log = logging.getLogger("linkvault.access")
SOURCES = {"web", "bookmarklet", "share", "api", "extension", "import"}
# A user's library is filtered in the API (DynamoDB has no text search). Bound the work per request.
MAX_SCAN = 5000

_COMMON_PASSWORDS = {
    "password", "password1", "password123", "12345678", "123456789", "1234567890", "qwertyuiop",
    "11111111", "iloveyou", "sunshine", "princess", "football", "baseball", "welcome1",
    "abc12345", "qwerty123", "linkvault", "letmein1", "trustno1", "00000000", "passw0rd",
}


def _check_password_strength(password: str, email: str | None = None) -> None:
    low = password.lower()
    if low in _COMMON_PASSWORDS or len(set(password)) < 4:
        raise HTTPException(422, "password is too easy to guess")
    if email and low == email.lower().split("@")[0]:
        raise HTTPException(422, "password must not be your email name")



# ---------------------------------------------------------------- schemas

def clean_name(v: str | None) -> str | None:
    """A display name as the user typed it: one line, trimmed, at most 50 characters; empty = none."""
    v = " ".join((v or "").split())[:50]
    return v or None


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=200)
    name: str | None = Field(default=None, max_length=200)


class ProfileIn(BaseModel):
    name: str | None = Field(default=None, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)
    label: str | None = Field(default=None, max_length=100)  # e.g. "iPhone", "Chrome extension"


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class ResetRequest(BaseModel):
    email: EmailStr


class ResetConfirm(BaseModel):
    token: str = Field(min_length=10, max_length=300)
    new_password: str = Field(min_length=8, max_length=200)


class DeleteAccount(BaseModel):
    # Confirm with the password, or (accounts that sign in with Google) a fresh Google ID token.
    password: str | None = Field(default=None, max_length=200)
    google_id_token: str | None = Field(default=None, max_length=4096)


class GoogleIn(BaseModel):
    id_token: str = Field(min_length=20, max_length=4096)
    label: str | None = Field(default=None, max_length=100)


class TokenOut(BaseModel):
    token: str
    email: str
    new_account: bool = False   # True right after a Google sign-in created the account (show onboarding)


class SaveLink(BaseModel):
    url: str = Field(max_length=4000)
    note: str | None = Field(default=None, max_length=5000)
    source: str = "web"

    @field_validator("source")
    @classmethod
    def _src(cls, v: str) -> str:
        return v if v in SOURCES else "api"


class UpdateLink(BaseModel):
    category: str | None = Field(default=None, max_length=80)
    tags: list[str] | None = Field(default=None, max_length=50)
    note: str | None = Field(default=None, max_length=5000)
    is_read: bool | None = None


class LinkOut(BaseModel):
    id: int
    url: str
    status: str
    title: str | None
    site_name: str | None
    image_url: str | None
    category: str | None
    ai_category: str | None      # the automatic category (name kept for app compatibility)
    # Who decided the category: you (set by hand), rule (your site/keyword rule),
    # learned (matches links you filed before), auto (the categorizer).
    category_source: str = "auto"
    # Other likely categories for one-tap fixes, best first (excludes the current one).
    suggestions: list[str] = []
    why: list[str] = []
    reading_minutes: int | None = None
    author: str | None = None
    content_type: str | None
    tags: list[str]
    summary: str | None
    confidence: str | None
    note: str | None
    source: str
    is_read: bool
    paywalled: bool = False
    error: str | None
    created_at: datetime
    # Set after a correction that switched on a site rule ("Links from x.com will now go to Food").
    notice: str | None = None


class LinkPage(BaseModel):
    items: list[LinkOut]
    next_cursor: int | None


class RuleIn(BaseModel):
    kind: str = Field(pattern="^(site|keyword)$")
    value: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=80)

    def normalized_value(self) -> str:
        v = " ".join(self.value.strip().lower().split())
        if self.kind == "site":
            host = rules_mod.host_of(v if "://" in v else "https://" + v)
            return rules_mod.site_key(host)
        return v[:60]


class RuleOut(BaseModel):
    kind: str
    value: str
    category: str
    source: str
    hits: int
    active: bool

    @classmethod
    def of(cls, r: Rule) -> RuleOut:
        return cls(kind=r.kind, value=r.value, category=r.category, source=r.source, hits=r.hits, active=r.active)


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


def to_out(link: Link, p: Page | None, pers: Personalizer | None = None) -> LinkOut:
    p = p or Page(key=link.page_key, url=link.original_url)
    place = (pers or Personalizer([], {})).place(link, p)
    return LinkOut(
        id=link.id, url=link.original_url, status=p.status, title=p.title, site_name=p.site_name,
        image_url=p.image_url, category=place.category, ai_category=p.category,
        category_source=place.source, why=place.why,
        suggestions=[c for c in (p.suggestions or []) if c != place.category][:3],
        reading_minutes=p.reading_minutes, author=p.author,
        content_type=p.content_type, tags=link.tags if link.tags is not None else (p.tags or []),
        summary=p.summary, confidence=p.confidence, note=link.note, source=link.source,
        is_read=link.is_read, paywalled=bool(p.paywalled),
        error=p.error if p.status == "failed" else None, created_at=link.created_at or utcnow(),
    )


def _matches(out: LinkOut, category, tag, content_type, unread, q) -> bool:
    if category and out.category != category:
        return False
    if content_type and out.content_type != content_type:
        return False
    if unread and out.is_read:
        return False
    if tag and tag.lower() not in [t.lower() for t in out.tags]:
        return False
    if q:
        hay = " ".join(filter(None, [out.title, out.summary, out.note, out.url, out.site_name, " ".join(out.tags)])).lower()
        return all(word in hay for word in q.lower().split())
    return True


# ---------------------------------------------------------------- app

def create_app(queue: JobQueue | None = None, limiter: RateLimiter | None = None,
               mailer: Mailer | None = None, store: Store | None = None,
               google: GoogleVerifier | None = None) -> FastAPI:
    setup_logging()
    settings.validate()
    if store is not None:
        from .store import set_store
        set_store(store)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if settings.create_table:
            get_store().ensure_table(settings.dynamodb_wait_seconds)
        if isinstance(app.state.queue, InlineQueue):
            app.state.queue.start()
        yield
        if isinstance(app.state.queue, InlineQueue):
            app.state.queue.shutdown()

    prod = settings.is_production
    app = FastAPI(title="LinkVault", version="1.0.0", lifespan=lifespan,
                  docs_url=None if prod else "/docs", redoc_url=None,
                  openapi_url=None if prod else "/openapi.json")
    app.state.queue = queue or make_queue()
    app.state.limiter = limiter or RateLimiter()
    app.state.mailer = mailer or make_mailer()
    app.state.google = google or make_google_verifier()
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                       allow_headers=["Authorization", "Content-Type"], max_age=600)

    @app.middleware("http")
    async def edge(request: Request, call_next):
        rid = request.headers.get("x-request-id", "")[:64] or uuid.uuid4().hex[:16]
        start = time.perf_counter()
        length = request.headers.get("content-length")
        if (settings.origin_secret and request.url.path != "/healthz"
                and not hmac.compare_digest(request.headers.get("x-origin-verify", ""), settings.origin_secret)):
            response = JSONResponse({"detail": "forbidden"}, status_code=403)
        elif length and (not length.isdigit() or int(length) > settings.max_body_bytes):
            response = JSONResponse({"detail": "request body too large"}, status_code=413)
        else:
            try:
                response = await call_next(request)
            except Exception:
                log.exception("unhandled error", extra={"request_id": rid})
                response = JSONResponse({"detail": "internal error", "request_id": rid}, status_code=500)
        h = response.headers
        h["X-Request-ID"] = rid
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("X-Frame-Options", "DENY")
        if request.url.path.startswith("/api/"):
            h.setdefault("Cache-Control", "no-store")
            h.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        if prod:
            h.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
        if request.url.path not in ("/healthz", "/readyz"):
            access_log.info("%s %s %s", request.method, request.url.path, response.status_code, extra={
                "request_id": rid, "method": request.method, "path": request.url.path,
                "status": response.status_code, "ms": round((time.perf_counter() - start) * 1000, 1),
                "user_id": getattr(request.state, "user_id", None)})
        return response

    def q(request: Request) -> JobQueue:
        return request.app.state.queue

    def rl(request: Request) -> RateLimiter:
        return request.app.state.limiter

    def db() -> Store:
        return get_store()

    def user_dep(request: Request, user: User = Depends(current_user)) -> User:
        """Authenticated user, with the general per-user API rate limit applied."""
        request.app.state.limiter.check("api", str(user.id), settings.rl_api_user)
        return user

    def ua(request: Request) -> str | None:
        return request.headers.get("user-agent")

    # ---- auth

    @app.post("/api/auth/signup", response_model=TokenOut, status_code=201)
    def signup(body: Credentials, request: Request, limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        ip = client_ip(request)
        limiter.check("auth-ip", ip, settings.rl_auth_ip)
        limiter.check("signup-ip", ip, settings.rl_signup_ip)
        email = body.email.strip().lower()
        _check_password_strength(body.password, email)
        try:
            user = st.create_user(email, hash_password(body.password), list(CATEGORIES), name=clean_name(body.name))
        except Conflict:
            raise HTTPException(status.HTTP_409_CONFLICT, "email already registered") from None
        return TokenOut(token=issue_token(st, user, user_agent=ua(request)), email=user.email)

    @app.post("/api/auth/login", response_model=TokenOut)
    def login(body: LoginIn, request: Request, limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        email = body.email.strip().lower()
        limiter.check("auth-ip", client_ip(request), settings.rl_auth_ip)
        limiter.check("login-email", email, settings.rl_login_email)  # slows credential stuffing
        user = st.get_user_by_email(email)
        if user is None:
            burn_password_check(body.password)
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "wrong email or password")
        if not verify_password(body.password, user.password_hash):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "wrong email or password")
        token = issue_token(st, user, label=body.label or "web", user_agent=ua(request))
        return TokenOut(token=token, email=user.email)

    def google_identity(request: Request, id_token: str):
        verifier: GoogleVerifier | None = request.app.state.google
        if verifier is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Google sign-in is not set up on this server")
        try:
            ident = verifier.verify(id_token)
        except GoogleTokenError as e:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(e)) from None
        if not ident.email_verified:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Google has not verified this email address")
        return ident

    @app.post("/api/auth/google", response_model=TokenOut)
    def google_sign_in(body: GoogleIn, request: Request, limiter: RateLimiter = Depends(rl),
                       st: Store = Depends(db)):
        """Sign in or sign up with a Google ID token. Links to an existing account with the same email."""
        ip = client_ip(request)
        limiter.check("auth-ip", ip, settings.rl_auth_ip)
        ident = google_identity(request, body.id_token)
        label = body.label or "web"
        user = st.get_user_by_google(ident.sub)
        if user is not None:
            return TokenOut(token=issue_token(st, user, label=label, user_agent=ua(request)), email=user.email)
        user = st.get_user_by_email(ident.email)
        if user is None:
            limiter.check("signup-ip", ip, settings.rl_signup_ip)
            try:
                user = st.create_user(ident.email, None, list(CATEGORIES), google_sub=ident.sub)
            except Conflict:  # a parallel request created it first
                user = st.get_user_by_google(ident.sub) or st.get_user_by_email(ident.email)
                if user is None or user.google_sub != ident.sub:
                    raise HTTPException(status.HTTP_409_CONFLICT, "try again") from None
            else:
                return TokenOut(token=issue_token(st, user, label=label, user_agent=ua(request)),
                                email=user.email, new_account=True)
        elif user.google_sub and user.google_sub != ident.sub:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                "this email is already linked to a different Google account")
        elif not user.google_sub:
            # Same email, password account: link them. If nobody ever proved they own this inbox, the
            # password may have been set by someone else squatting on the address (account
            # pre-hijacking), so Google wins: the password is removed and every session signed out.
            # The owner can set a new password with "Forgot password".
            untrusted = not user.email_verified
            try:
                st.link_google(user, ident.sub, clear_password=untrusted)
            except Conflict:
                raise HTTPException(status.HTTP_409_CONFLICT, "try again") from None
            if untrusted:
                st.delete_tokens(user.id)
            log.info("linked Google account", extra={"user_id": user.id, "password_cleared": untrusted})
        return TokenOut(token=issue_token(st, user, label=label, user_agent=ua(request)), email=user.email)

    @app.post("/api/auth/logout", status_code=204)
    def logout(tok: Token = Depends(current_token), st: Store = Depends(db)):
        st.delete_token(tok.token_hash)

    @app.post("/api/auth/logout-all", status_code=204)
    def logout_all(tok: Token = Depends(current_token), st: Store = Depends(db)):
        st.delete_tokens(tok.user_id)

    @app.get("/api/auth/sessions")
    def sessions(tok: Token = Depends(current_token), st: Store = Depends(db)):
        rows = sorted(st.list_tokens(tok.user_id), key=lambda t: t.last_used_at or t.created_at, reverse=True)
        return [{"id": t.id, "label": t.label, "user_agent": t.user_agent, "created_at": t.created_at,
                 "last_used_at": t.last_used_at, "expires_at": t.expires_at, "current": t.id == tok.id}
                for t in rows]

    @app.delete("/api/auth/sessions/{session_id}", status_code=204)
    def revoke_session(session_id: int, tok: Token = Depends(current_token), st: Store = Depends(db)):
        match = [t for t in st.list_tokens(tok.user_id) if t.id == session_id]
        if not match:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "session not found")
        st.delete_token(match[0].token_hash)

    @app.post("/api/auth/password", status_code=204)
    def change_password(body: PasswordChange, request: Request, tok: Token = Depends(current_token),
                        limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        limiter.check("auth-ip", client_ip(request), settings.rl_auth_ip)
        user = st.get_user(tok.user_id)
        if not verify_password(body.current_password, user.password_hash):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "current password is wrong")
        _check_password_strength(body.new_password, user.email)
        st.update_user(user.id, password_hash=hash_password(body.new_password))
        st.delete_tokens(user.id, keep_hash=tok.token_hash)  # sign out every other device

    @app.post("/api/auth/password-reset/request", status_code=202)
    def reset_request(body: ResetRequest, request: Request, limiter: RateLimiter = Depends(rl),
                      st: Store = Depends(db)):
        email = body.email.strip().lower()
        limiter.check("auth-ip", client_ip(request), settings.rl_auth_ip)
        limiter.check("reset-email", email, "3/3600")
        user = st.get_user_by_email(email)
        if user is not None:
            token = create_reset_token(st, user)
            link = f"{settings.public_url}/reset-password?token={token}"
            try:
                request.app.state.mailer.send(user.email, "Reset your LinkVault password", (
                    "Someone asked to reset the password for your LinkVault account.\n\n"
                    f"Choose a new password here (the link works for {settings.reset_token_minutes} "
                    f"minutes, once):\n{link}\n\nIf this wasn't you, ignore this email."))
            except Exception:  # noqa: BLE001 - never reveal whether the account exists
                log.exception("password reset email failed")
        return {"ok": True}  # same answer whether or not the account exists

    @app.post("/api/auth/password-reset/confirm", response_model=TokenOut)
    def reset_confirm(body: ResetConfirm, request: Request, limiter: RateLimiter = Depends(rl),
                      st: Store = Depends(db)):
        limiter.check("auth-ip", client_ip(request), settings.rl_auth_ip)
        user = check_reset_token(st, body.token)
        if user is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "reset link is invalid or has expired")
        # Check the new password before using up the link, so a weak password can be retried.
        _check_password_strength(body.new_password, user.email)
        if not consume_reset_token(st, user, body.token):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "reset link is invalid or has expired")
        # Opening the emailed link proves they own the inbox.
        st.update_user(user.id, password_hash=hash_password(body.new_password), email_verified=True)
        st.delete_tokens(user.id)
        return TokenOut(token=issue_token(st, user, user_agent=ua(request)), email=user.email)

    @app.get("/api/me")
    def me(user: User = Depends(user_dep)):
        return {"id": user.id, "email": user.email, "name": user.name, "created_at": user.created_at,
                "has_password": bool(user.password_hash), "google": bool(user.google_sub)}

    @app.patch("/api/me")
    def update_me(body: ProfileIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        """Set or clear the name the user wants to be called."""
        st.update_user(user.id, name=clean_name(body.name))
        return me(st.get_user(user.id))

    @app.delete("/api/me", status_code=204)
    def delete_account(body: DeleteAccount, request: Request, user: User = Depends(user_dep),
                       limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        limiter.check("auth-ip", client_ip(request), settings.rl_auth_ip)
        if body.google_id_token:
            if not user.google_sub or google_identity(request, body.google_id_token).sub != user.google_sub:
                raise HTTPException(status.HTTP_401_UNAUTHORIZED, "that Google account is not linked to this one")
        elif not verify_password(body.password or "", user.password_hash):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "password is wrong")
        # Links, categories and sessions go; shared page items stay (they hold no personal data).
        st.delete_user(user.id)

    # ---- links

    @app.post("/api/links", response_model=LinkOut, status_code=201)
    def save_link(body: SaveLink, user: User = Depends(user_dep), queue: JobQueue = Depends(q),
                  limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        limiter.check("save", str(user.id), settings.rl_save_user)
        limiter.check("save-day", str(user.id), settings.rl_save_user_daily)
        try:
            canon = canonicalize(body.url)
        except InvalidURL as e:
            raise HTTPException(422, str(e)) from None
        key = url_hash(canon)
        page, enqueue = st.create_page(key, canon)
        if not enqueue and (page.status == "failed" or (
                page.status == "ready" and page.processed_at is not None
                and page.processed_at < utcnow() - timedelta(days=settings.refresh_after_days))):
            # Retry failures; refresh stale summaries when someone saves the page again.
            enqueue = st.requeue_page(key, ("failed", "ready"))
        link, created = st.create_link(Link(id=new_id(), user_id=user.id, page_key=key,
                                            original_url=body.url.strip(), note=body.note,
                                            source=body.source, created_at=utcnow()))
        if not created and body.note:
            link = st.update_link(user.id, link.id, {"note": body.note})
        if enqueue:
            queue.enqueue(key)
        return to_out(link, st.get_page(key))

    @app.get("/api/links", response_model=LinkPage)
    def list_links(user: User = Depends(user_dep), st: Store = Depends(db),
                   q_: str | None = Query(default=None, alias="q", max_length=200),
                   category: str | None = Query(default=None, max_length=80),
                   tag: str | None = Query(default=None, max_length=80),
                   content_type: str | None = Query(default=None, max_length=40), unread: bool = False,
                   cursor: int | None = None, limit: int = Query(default=30, ge=1, le=100)):
        filtered = any([q_, category, tag, content_type, unread])
        pers = Personalizer.load(st, user.id)
        found: list[LinkOut] = []
        batch: list[Link] = []
        scanned = 0
        more = False

        def flush() -> bool:
            pages = st.get_pages([lk.page_key for lk in batch])
            for lk in batch:
                out = to_out(lk, pages.get(lk.page_key), pers)
                if not filtered or _matches(out, category, tag, content_type, unread, q_):
                    found.append(out)
                    if len(found) > limit:
                        return True
            batch.clear()
            return False

        for lk in st.iter_links(user.id, before_id=cursor, page_size=limit + 1 if not filtered else 100):
            batch.append(lk)
            scanned += 1
            if len(batch) >= (limit + 1 if not filtered else 100) and flush():
                more = True
                break
            if scanned >= MAX_SCAN:
                break
        if not more and batch and flush():
            more = True
        items = found[:limit]
        if scanned >= MAX_SCAN and not more and items:
            more = True  # stopped early on a huge library; let the client keep paging
        return LinkPage(items=items, next_cursor=items[-1].id if more and items else None)

    def _own(st: Store, user: User, link_id: int) -> Link:
        link = st.get_link(user.id, link_id)
        if link is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "link not found")
        return link

    @app.get("/api/links/{link_id}", response_model=LinkOut)
    def get_link(link_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        link = _own(st, user, link_id)
        return to_out(link, st.get_page(link.page_key), Personalizer.load(st, user.id))

    @app.patch("/api/links/{link_id}", response_model=LinkOut)
    def update_link(link_id: int, body: UpdateLink, user: User = Depends(user_dep), st: Store = Depends(db)):
        link = _own(st, user, link_id)
        data = body.model_dump(exclude_unset=True)
        if "category" in data and data["category"] is not None:
            names = {c.name for c in st.list_categories(user.id)}
            if data["category"] not in names:
                raise HTTPException(422, "unknown category; create it first")
        if "tags" in data and data["tags"] is not None:
            data["tags"] = list(dict.fromkeys(t.strip().lower()[:40] for t in data["tags"] if t.strip()))[:20]
        if "is_read" in data and data["is_read"] is None:
            data.pop("is_read")
        page = st.get_page(link.page_key)
        notice = None
        if data.get("category") and data["category"] != link.category:
            # A correction (or a confirmation of the suggested category): learn from it.
            notice = learning.record_correction(st, user.id, link, page, data["category"])
        if data:
            link = st.update_link(user.id, link.id, data)
        out = to_out(link, page, Personalizer.load(st, user.id))
        out.notice = notice
        return out

    @app.delete("/api/links/{link_id}", status_code=204)
    def delete_link(link_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        link = _own(st, user, link_id)
        st.delete_link(link)
        st.remove_link_from_collections(user.id, link.id)

    @app.post("/api/links/{link_id}/reprocess", response_model=LinkOut)
    def reprocess(link_id: int, user: User = Depends(user_dep), queue: JobQueue = Depends(q),
                  limiter: RateLimiter = Depends(rl), st: Store = Depends(db)):
        limiter.check("save-day", str(user.id), settings.rl_save_user_daily)  # re-fetches the page
        link = _own(st, user, link_id)
        if st.requeue_page(link.page_key, ("ready", "failed")):
            queue.enqueue(link.page_key)
        return to_out(link, st.get_page(link.page_key))

    # ---- categories

    @app.get("/api/categories")
    def list_categories(user: User = Depends(user_dep), st: Store = Depends(db)):
        links = list(st.iter_links(user.id, projection="id, user_id, page_key, original_url, category, tags"))
        need = [lk.page_key for lk in links if not lk.category]
        pages = st.get_pages(need) if need else {}
        pers = Personalizer.load(st, user.id)
        counts: dict[str, int] = {}
        for lk in links:
            name = lk.category or pers.place(lk, pages.get(lk.page_key)).category
            if name:
                counts[name] = counts.get(name, 0) + 1
        cats = sorted(st.list_categories(user.id), key=lambda c: c.id)
        return [{"id": c.id, "name": c.name, "is_default": c.is_default, "count": counts.get(c.name, 0)}
                for c in cats]

    @app.post("/api/categories", status_code=201)
    def add_category(body: CategoryIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        if len(st.list_categories(user.id)) >= 100:
            raise HTTPException(422, "too many categories (max 100)")
        try:
            c = st.add_category(user.id, body.name.strip())
        except Conflict:
            raise HTTPException(status.HTTP_409_CONFLICT, "category exists") from None
        return {"id": c.id, "name": c.name, "is_default": False, "count": 0}

    @app.delete("/api/categories/{cat_id}", status_code=204)
    def delete_category(cat_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        c = st.get_category(user.id, cat_id)
        if c is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "category not found")
        # Links manually filed here fall back to the automatic category.
        for lk in st.iter_links(user.id):
            if lk.category == c.name:
                st.update_link(user.id, lk.id, {}, remove=("category",))
        learning.forget_category(st, user.id, c.name)
        st.delete_category(c)

    # ---- filing rules (learned from corrections, or added by the user)

    @app.get("/api/rules")
    def list_rules(user: User = Depends(user_dep), st: Store = Depends(db)):
        return sorted((RuleOut.of(r) for r in st.list_rules(user.id)), key=lambda r: (not r.active, r.kind, r.value))

    @app.put("/api/rules", response_model=None)
    def put_rule(body: RuleIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        if body.category not in {c.name for c in st.list_categories(user.id)}:
            raise HTTPException(422, "unknown category; create it first")
        value = body.normalized_value()
        if not value:
            raise HTTPException(422, "value is empty")
        if body.kind == "site" and rules_mod.is_generic(value):
            raise HTTPException(422, f"{value} hosts every kind of topic, so a site rule would misfile links; "
                                     "use a keyword rule instead")
        old = st.get_rule(user.id, body.kind, value)
        if body.kind == "site" and old and old.active and old.category != body.category:
            learning._vote(st, value, old.category, -1)
        if body.kind == "site" and not (old and old.active and old.category == body.category):
            learning._vote(st, value, body.category, +1)
        return RuleOut.of(st.put_rule(user.id, Rule(kind=body.kind, value=value, category=body.category,
                                                     source="manual", hits=max(old.hits if old else 0, 2))))

    @app.delete("/api/rules/{kind}/{value}", status_code=204)
    def delete_rule(kind: str, value: str, user: User = Depends(user_dep), st: Store = Depends(db)):
        old = st.get_rule(user.id, kind, value)
        if old is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "rule not found")
        st.delete_rule(user.id, kind, value)
        if kind == "site" and old.active:
            learning._vote(st, value, old.category, -1)

    # ---- collections (hand-picked lists, optionally public at /c/<slug>)

    app.include_router(collections_router(user_dep, db, rl, q))

    @app.get("/api/meta")
    def meta(request: Request):
        google: GoogleVerifier | None = request.app.state.google
        # The apps read the Google client ID from here, so it is configured in one place (the API).
        return {"categories": list(CATEGORIES), "content_types": CONTENT_TYPES,
                "google_client_id": google.client_ids[0] if google else None}

    @app.get("/healthz", include_in_schema=False)
    def health():
        """Liveness: the process is up."""
        return {"ok": True}

    @app.get("/readyz", include_in_schema=False)
    def ready():
        """Readiness: DynamoDB answers."""
        try:
            get_store().ping()
        except Exception:  # noqa: BLE001
            return JSONResponse({"ok": False}, status_code=503)
        return {"ok": True}

    return app


app = create_app()
