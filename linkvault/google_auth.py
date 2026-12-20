"""Sign in with Google: verify the ID token a Google button hands the web or phone app.

The apps get a signed ID token (a JWT) from Google and post it to /api/auth/google. We check its
signature against Google's published keys, that it was issued for our OAuth client ID (`aud`), by
Google (`iss`), and is unexpired. Nothing is sent back to Google, and we never see a password.

The phone app asks Google for a token for the *web* client ID too, so one client ID covers both.
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass

import jwt

from .config import settings

log = logging.getLogger("linkvault")

GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")


class GoogleTokenError(Exception):
    pass


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str              # Google's stable account id; emails can change, this does not
    email: str
    email_verified: bool
    name: str | None = None


class GoogleVerifier:
    def __init__(self, client_ids: tuple[str, ...], key_for: Callable[[str], object] | None = None):
        if not client_ids:
            raise ValueError("at least one Google client ID is required")
        self.client_ids = client_ids
        if key_for is None:
            # Caches Google's keys in memory (they rotate every few days; unknown kid triggers a refetch).
            jwks = jwt.PyJWKClient(GOOGLE_JWKS_URL, cache_keys=True, lifespan=3600, timeout=5)
            key_for = lambda token: jwks.get_signing_key_from_jwt(token).key  # noqa: E731
        self._key_for = key_for

    def verify(self, id_token: str) -> GoogleIdentity:
        try:
            key = self._key_for(id_token)
            claims = jwt.decode(
                id_token, key, algorithms=["RS256"], audience=list(self.client_ids), issuer=list(GOOGLE_ISSUERS),
                leeway=60, options={"require": ["exp", "iat", "iss", "aud", "sub"]})
        except jwt.PyJWKClientConnectionError as e:
            log.warning("could not fetch Google signing keys: %s", e)
            raise GoogleTokenError("could not reach Google, try again") from None
        except (jwt.PyJWTError, ValueError) as e:
            raise GoogleTokenError(f"invalid Google token: {e}") from None
        email = str(claims.get("email") or "").strip().lower()
        if not email:
            raise GoogleTokenError("Google did not share an email address")
        verified = claims.get("email_verified") in (True, "true")
        return GoogleIdentity(sub=str(claims["sub"]), email=email, email_verified=verified,
                              name=claims.get("name"))


def make_google_verifier() -> GoogleVerifier | None:
    """None when LINKVAULT_GOOGLE_CLIENT_ID is unset: the apps then hide the Google button."""
    return GoogleVerifier(settings.google_client_ids) if settings.google_client_ids else None
