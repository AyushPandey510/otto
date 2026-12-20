"""Email + password accounts with opaque, expiring bearer tokens. Stdlib crypto only (scrypt, secrets).
Google sign-in (google_auth.py) issues the same tokens.

Session model: each login issues a random token; only its SHA-256 is stored. Tokens expire after
LINKVAULT_TOKEN_TTL_DAYS (DynamoDB TTL also deletes them), or sooner when unused for
LINKVAULT_TOKEN_IDLE_DAYS. Changing or resetting the password revokes every other session.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings
from .store import Store, Token, User, get_store, new_id, utcnow

_SCRYPT = dict(n=2**14, r=8, p=1, dklen=32, maxmem=64 * 1024 * 1024)
bearer = HTTPBearer(auto_error=False)
# Only write last_used_at this often, so reads don't turn into a write per request.
_TOUCH_EVERY = timedelta(minutes=5)
_DUMMY_HASH: str | None = None


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:  # account signs in with Google only
        burn_password_check(password)
        return False
    try:
        _, salt_hex, dk_hex = stored.split("$")
    except ValueError:
        return False
    dk = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), **_SCRYPT)
    return hmac.compare_digest(dk.hex(), dk_hex)


def burn_password_check(password: str) -> None:
    """Verify against a throwaway hash so an unknown email takes as long as a wrong password."""
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_hex(8))
    verify_password(password, _DUMMY_HASH)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _alive(tok: Token, now) -> bool:
    if tok.expires_at is None or tok.expires_at <= now:
        return False
    return now - (tok.last_used_at or tok.created_at) < timedelta(days=settings.token_idle_days)


def issue_token(store: Store, user: User, label: str = "web", user_agent: str | None = None) -> str:
    token = "lv_" + secrets.token_urlsafe(32)
    now = utcnow()
    store.put_token(Token(id=new_id(), token_hash=token_digest(token), user_id=user.id, label=label[:100],
                          user_agent=(user_agent or "")[:300] or None, created_at=now, last_used_at=now,
                          expires_at=now + timedelta(days=settings.token_ttl_days)))
    # Keep at most N live sessions per user: drop expired ones and the least recently used extras.
    toks = sorted(store.list_tokens(user.id), key=lambda t: (t.last_used_at or t.created_at, t.id), reverse=True)
    for i, t in enumerate(toks):
        if i >= settings.max_sessions_per_user or not _alive(t, now):
            store.delete_token(t.token_hash)
    return token


def current_token(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> Token:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token",
                            headers={"WWW-Authenticate": "Bearer"})
    store = get_store()
    digest = token_digest(creds.credentials)
    tok = store.get_token(digest)
    now = utcnow()
    if tok is None or not _alive(tok, now):
        if tok is not None:
            store.delete_token(digest)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid or expired token",
                            headers={"WWW-Authenticate": "Bearer"})
    if now - (tok.last_used_at or tok.created_at) > _TOUCH_EVERY:
        store.touch_token(digest, now)
    request.state.user_id = tok.user_id
    return tok


def current_user(tok: Token = Depends(current_token)) -> User:
    user = get_store().get_user(tok.user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")
    return user


# ---------------------------------------------------------------- password reset
# One live reset link per user: its hash sits on the user item, so a newer link replaces it.

def create_reset_token(store: Store, user: User) -> str:
    token = f"{user.id}.{secrets.token_urlsafe(32)}"
    store.update_user(user.id, reset_hash=token_digest(token),
                      reset_expires_at=utcnow() + timedelta(minutes=settings.reset_token_minutes))
    return token


def check_reset_token(store: Store, token: str) -> User | None:
    """The user the reset token belongs to, if it is valid. Does not use it up."""
    uid_s, _, _ = token.partition(".")
    if not uid_s.isdigit():
        return None
    user = store.get_user(int(uid_s))
    if (user is None or not user.reset_hash or not user.reset_expires_at
            or not hmac.compare_digest(user.reset_hash, token_digest(token)) or user.reset_expires_at <= utcnow()):
        return None
    return user


def consume_reset_token(store: Store, user: User, token: str) -> bool:
    """Use the token up (single use). False if it was already used or replaced meanwhile."""
    from boto3.dynamodb.conditions import Attr
    from botocore.exceptions import ClientError

    try:
        store._update({"PK": f"U#{user.id}", "SK": "PROFILE"}, {}, remove=("reset_hash", "reset_expires_at"),
                      condition=Attr("reset_hash").eq(token_digest(token)))
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return False
        raise
    return True
