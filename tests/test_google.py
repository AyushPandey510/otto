"""Sign in with Google. Tokens are signed with a local RSA key standing in for Google's."""
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from linkvault.api import create_app
from linkvault.classifier import RulesClassifier
from linkvault.google_auth import GoogleVerifier
from linkvault.mailer import LogMailer
from linkvault.pipeline import SyncQueue
from linkvault.ratelimit import MemoryBackend, RateLimiter
from linkvault.store import get_store

from .conftest import fake_fetch, signup

CLIENT_ID = "123-web.apps.googleusercontent.com"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def gtoken(sub="g-1", email="a@example.com", verified=True, aud=CLIENT_ID, iss="https://accounts.google.com",
           exp_in=600, key=KEY):
    now = int(time.time())
    claims = {"sub": sub, "email": email, "email_verified": verified, "aud": aud, "iss": iss,
              "iat": now, "exp": now + exp_in, "name": "Ada"}
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test"})


@pytest.fixture()
def gclient(store):
    verifier = GoogleVerifier((CLIENT_ID,), key_for=lambda _t: KEY.public_key())
    app = create_app(queue=SyncQueue(fetcher=fake_fetch, classifier=RulesClassifier()),
                     limiter=RateLimiter(MemoryBackend(), enabled=False), mailer=LogMailer(), google=verifier)
    with TestClient(app) as c:
        yield c


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def google(c, **kw):
    return c.post("/api/auth/google", json={"id_token": gtoken(**kw), "label": "Pixel"})


def test_meta_exposes_client_id(gclient, client):
    assert gclient.get("/api/meta").json()["google_client_id"] == CLIENT_ID
    # Not configured: the apps hide the button and the endpoint says so.
    assert client.get("/api/meta").json()["google_client_id"] is None
    assert client.post("/api/auth/google", json={"id_token": gtoken()}).status_code == 404


def test_google_signup_then_sign_in_again(gclient):
    r = google(gclient)
    assert r.status_code == 200 and r.json()["new_account"] is True and r.json()["email"] == "a@example.com"
    me = gclient.get("/api/me", headers=H(r.json()["token"])).json()
    assert me["google"] is True and me["has_password"] is False
    # Default shelves were created like a normal signup.
    assert gclient.get("/api/categories", headers=H(r.json()["token"])).json()
    again = google(gclient, email="renamed@example.com")  # same Google account, email changed at Google
    assert again.json()["new_account"] is False
    assert gclient.get("/api/me", headers=H(again.json()["token"])).json()["id"] == me["id"]
    sessions = gclient.get("/api/auth/sessions", headers=H(again.json()["token"])).json()
    assert {s["label"] for s in sessions} == {"Pixel"} and len(sessions) == 2


@pytest.mark.parametrize("kw", [
    {"aud": "someone-else.apps.googleusercontent.com"},
    {"iss": "https://evil.example.com"},
    {"exp_in": -3600},
    {"key": OTHER_KEY},
    {"verified": False},
])
def test_bad_tokens_rejected(gclient, kw):
    r = google(gclient, **kw)
    assert r.status_code == 401, r.text
    assert get_store().get_user_by_email("a@example.com") is None


def test_garbage_token_rejected(gclient):
    assert gclient.post("/api/auth/google", json={"id_token": "x" * 40}).status_code == 401


def test_google_only_account_cannot_password_login(gclient):
    google(gclient)
    r = gclient.post("/api/auth/login", json={"email": "a@example.com", "password": "anything-at-all"})
    assert r.status_code == 401


def test_links_unverified_password_account_and_drops_its_password(gclient):
    old = signup(gclient)  # password account; nobody proved they own the inbox
    r = google(gclient)
    assert r.status_code == 200 and r.json()["new_account"] is False
    assert gclient.get("/api/me", headers=old).status_code == 401  # squatter's sessions are gone
    me = gclient.get("/api/me", headers=H(r.json()["token"])).json()
    assert (me["google"], me["has_password"]) == (True, False)
    assert gclient.post("/api/auth/login", json={"email": "a@example.com", "password": "correct-horse"}).status_code == 401


def test_links_verified_password_account_and_keeps_password(gclient):
    old = signup(gclient)
    uid = gclient.get("/api/me", headers=old).json()["id"]
    get_store().update_user(uid, email_verified=True)  # e.g. they used a reset link once
    r = google(gclient)
    me = gclient.get("/api/me", headers=H(r.json()["token"])).json()
    assert (me["id"], me["google"], me["has_password"]) == (uid, True, True)
    assert gclient.get("/api/me", headers=old).status_code == 200
    assert gclient.post("/api/auth/login", json={"email": "a@example.com", "password": "correct-horse"}).status_code == 200


def test_email_linked_to_other_google_account(gclient):
    google(gclient, sub="g-1")
    r = google(gclient, sub="g-2")
    assert r.status_code == 409


def test_reset_link_marks_email_verified(gclient):
    signup(gclient)
    st = get_store()
    from linkvault.auth import create_reset_token
    user = st.get_user_by_email("a@example.com")
    token = create_reset_token(st, user)
    r = gclient.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "battery-staple"})
    assert r.status_code == 200
    assert st.get_user(user.id).email_verified is True


def test_google_only_user_can_set_password_via_reset(gclient):
    google(gclient)
    st = get_store()
    from linkvault.auth import create_reset_token
    token = create_reset_token(st, st.get_user_by_email("a@example.com"))
    tok = gclient.post("/api/auth/password-reset/confirm",
                       json={"token": token, "new_password": "battery-staple"}).json()["token"]
    assert gclient.get("/api/me", headers=H(tok)).json()["has_password"] is True
    assert gclient.post("/api/auth/login", json={"email": "a@example.com", "password": "battery-staple"}).status_code == 200


def test_delete_google_account_needs_fresh_google_token(gclient):
    tok = google(gclient).json()["token"]
    r = gclient.request("DELETE", "/api/me", headers=H(tok), json={"password": "whatever-1"})
    assert r.status_code == 401
    r = gclient.request("DELETE", "/api/me", headers=H(tok), json={"google_id_token": gtoken(sub="g-other")})
    assert r.status_code == 401
    r = gclient.request("DELETE", "/api/me", headers=H(tok), json={"google_id_token": gtoken()})
    assert r.status_code == 204
    st = get_store()
    assert st.get_user_by_email("a@example.com") is None and st.get_user_by_google("g-1") is None
    # The same Google account can start over.
    assert google(gclient).json()["new_account"] is True
