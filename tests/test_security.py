from datetime import timedelta

import pytest

from linkvault.auth import token_digest
from linkvault.config import ConfigError, Settings
from linkvault.store import get_store, utcnow

from .conftest import signup
from .helpers import override


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def login(c, email="a@example.com", pw="correct-horse", **extra):
    return c.post("/api/auth/login", json={"email": email, "password": pw, **extra})


def test_logout_revokes_only_that_session(client):
    signup(client)
    t1, t2 = login(client).json()["token"], login(client, label="iPhone").json()["token"]
    sessions = client.get("/api/auth/sessions", headers=H(t1)).json()
    assert {s["label"] for s in sessions} >= {"web", "iPhone"} and sum(s["current"] for s in sessions) == 1
    assert client.post("/api/auth/logout", headers=H(t1)).status_code == 204
    assert client.get("/api/me", headers=H(t1)).status_code == 401
    assert client.get("/api/me", headers=H(t2)).status_code == 200
    client.post("/api/auth/logout-all", headers=H(t2))
    assert client.get("/api/me", headers=H(t2)).status_code == 401


def test_expired_and_idle_tokens_rejected(client):
    signup(client)
    st = get_store()
    tok = login(client).json()["token"]
    st._update({"PK": f"TOK#{token_digest(tok)}", "SK": "TOK"}, {"expires_at": utcnow() - timedelta(seconds=1)})
    r = client.get("/api/me", headers=H(tok))
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"
    assert st.get_token(token_digest(tok)) is None  # cleaned up
    tok = login(client).json()["token"]
    st.touch_token(token_digest(tok), utcnow() - timedelta(days=31))
    assert client.get("/api/me", headers=H(tok)).status_code == 401


def test_session_cap_prunes_oldest(client):
    signup(client)
    with override(max_sessions_per_user=3):
        toks = [login(client).json()["token"] for _ in range(5)]
    assert client.get("/api/me", headers=H(toks[-1])).status_code == 200
    uid = client.get("/api/me", headers=H(toks[-1])).json()["id"]
    assert len(get_store().list_tokens(uid)) == 3


def test_change_password_signs_out_other_devices(client):
    signup(client)
    a, b = login(client).json()["token"], login(client).json()["token"]
    assert client.post("/api/auth/password", headers=H(a),
                       json={"current_password": "nope", "new_password": "battery-staple"}).status_code == 401
    assert client.post("/api/auth/password", headers=H(a),
                       json={"current_password": "correct-horse", "new_password": "battery-staple"}).status_code == 204
    assert client.get("/api/me", headers=H(a)).status_code == 200
    assert client.get("/api/me", headers=H(b)).status_code == 401
    assert login(client, pw="battery-staple").status_code == 200


def test_password_reset_flow(client):
    signup(client)
    old = login(client).json()["token"]
    mailer = client.app.state.mailer
    assert client.post("/api/auth/password-reset/request", json={"email": "A@example.com"}).status_code == 202
    assert client.post("/api/auth/password-reset/request", json={"email": "nobody@example.com"}).status_code == 202
    assert len(mailer.outbox) == 1  # no email for unknown accounts, same response
    to, _, body = mailer.outbox[0]
    token = body.split("token=")[1].split()[0]
    assert to == "a@example.com"
    # A weak password is refused without using up the link.
    assert client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "password123"}).status_code == 422
    r = client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "battery-staple"})
    assert r.status_code == 200 and r.json()["token"]
    assert client.get("/api/me", headers=H(old)).status_code == 401  # all old sessions revoked
    # single use
    assert client.post("/api/auth/password-reset/confirm",
                       json={"token": token, "new_password": "another-good-one"}).status_code == 400


def test_reset_token_expires(client):
    signup(client)
    client.post("/api/auth/password-reset/request", json={"email": "a@example.com"})
    token = client.app.state.mailer.outbox[-1][2].split("token=")[1].split()[0]
    uid = int(token.split(".")[0])
    get_store().update_user(uid, reset_expires_at=utcnow() - timedelta(minutes=1))
    assert client.post("/api/auth/password-reset/confirm",
                       json={"token": token, "new_password": "battery-staple"}).status_code == 400


def test_weak_passwords_rejected(client):
    for pw in ("password123", "aaaaaaaa", "alice123"):
        r = client.post("/api/auth/signup", json={"email": "alice123@example.com", "password": pw})
        assert r.status_code == 422, pw


def test_delete_account_removes_user_data(client):
    hd = signup(client)
    client.post("/api/links", json={"url": "https://example.org/x"}, headers=hd)
    uid = client.get("/api/me", headers=hd).json()["id"]
    assert client.request("DELETE", "/api/me", json={"password": "wrong"}, headers=hd).status_code == 401
    assert client.request("DELETE", "/api/me", json={"password": "correct-horse"}, headers=hd).status_code == 204
    st = get_store()
    from boto3.dynamodb.conditions import Key
    assert st.t.query(KeyConditionExpression=Key("PK").eq(f"U#{uid}"))["Items"] == []
    assert st.get_user_by_email("a@example.com") is None and st.list_tokens(uid) == []
    assert login(client).status_code == 401
    assert signup(client)  # the email can be used again


def test_login_rate_limited_per_email(limited_client):
    c = limited_client
    signup(c)
    with override(rl_login_email="3/900", rl_auth_ip="100/60"):
        codes = [login(c, pw="wrong-pass").status_code for _ in range(4)]
    assert codes == [401, 401, 401, 429]


def test_signup_and_save_rate_limits(limited_client):
    c = limited_client
    with override(rl_signup_ip="2/3600"):
        hd = signup(c, "one@example.com")
        signup(c, "two@example.com")
        r = c.post("/api/auth/signup", json={"email": "three@example.com", "password": "correct-horse"})
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    with override(rl_save_user="2/60"):
        codes = [c.post("/api/links", json={"url": f"https://example.org/{i}"}, headers=hd).status_code for i in range(3)]
    assert codes == [201, 201, 429]


def test_forwarded_for_only_trusted_behind_proxy(limited_client):
    c = limited_client
    with override(rl_signup_ip="1/3600"):
        signup(c, "x1@example.com")
        # Spoofed header is ignored without a trusted proxy: still limited.
        r = c.post("/api/auth/signup", json={"email": "x2@example.com", "password": "correct-horse"},
                   headers={"X-Forwarded-For": "1.2.3.4"})
        assert r.status_code == 429
        with override(trusted_proxies=1):
            r = c.post("/api/auth/signup", json={"email": "x3@example.com", "password": "correct-horse"},
                       headers={"X-Forwarded-For": "5.6.7.8"})
            assert r.status_code == 201


def test_security_headers_and_body_limit(client):
    r = client.get("/healthz")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-request-id"]
    hd = signup(client)
    r = client.get("/api/links", headers=hd)
    assert r.headers["cache-control"] == "no-store"
    with override(max_body_bytes=1000):
        r = client.post("/api/links", content=b"{" + b" " * 2000 + b"}", headers={**hd, "Content-Type": "application/json"})
    assert r.status_code == 413
    assert client.get("/readyz").json() == {"ok": True}


def test_lambda_source_ip_used_for_limits():
    from types import SimpleNamespace

    from linkvault.ratelimit import client_ip
    req = SimpleNamespace(scope={"aws.event": {"requestContext": {"http": {"sourceIp": "203.0.113.9"}}}},
                          headers={"x-forwarded-for": "6.6.6.6"}, client=None)
    assert client_ip(req) == "203.0.113.9"


def test_vercel_proxy_ip_needs_the_secret():
    from starlette.requests import Request

    from linkvault.ratelimit import client_ip

    def ip(proxy):
        headers = [(b"x-real-ip", b"198.51.100.7")] + ([(b"x-linkvault-proxy", proxy)] if proxy else [])
        return client_ip(Request({"type": "http", "headers": headers, "client": ("10.0.0.1", 1),
                                  "aws.event": {"requestContext": {"http": {"sourceIp": "203.0.113.9"}}}}))

    with override(proxy_secret="s3cret"):
        assert ip(b"s3cret") == "198.51.100.7"
        assert ip(b"wrong") == ip(b"\xff") == ip(None) == "203.0.113.9"
    with override(proxy_secret=None):
        assert ip(b"") == ip(b"$LINKVAULT_PROXY_SECRET") == "203.0.113.9"


def test_production_config_refuses_unsafe_defaults():
    with pytest.raises(ConfigError) as e:
        Settings(env="production", dynamodb_endpoint="http://localhost:8000").validate()
    msg = str(e.value)
    for needle in ("DynamoDB Local", "CORS", "https", "LINKVAULT_QUEUE", "LINKVAULT_MAIL"):
        assert needle in msg
    Settings(env="production", dynamodb_endpoint=None,
             cors_origins=("https://app.linkvault.app",), public_url="https://app.linkvault.app",
             queue="sqs", queue_url="https://sqs.us-east-1.amazonaws.com/1/q", mail_provider="ses").validate()


def test_dynamo_backend_shared_counters(store):
    from linkvault.ratelimit import DynamoBackend, RateLimiter
    a, b = RateLimiter(DynamoBackend(store), enabled=True), RateLimiter(DynamoBackend(store), enabled=True)
    a.check("t", "u1", "2/60")
    b.check("t", "u1", "2/60")  # a second Lambda instance sees the same count
    with pytest.raises(Exception) as e:
        a.check("t", "u1", "2/60")
    assert e.value.status_code == 429


def test_limiter_fails_open_when_store_errors():
    from linkvault.ratelimit import DynamoBackend, RateLimiter

    class Down:
        def incr_counter(self, *a):
            raise RuntimeError("throttled")
    rl = RateLimiter(DynamoBackend(Down()), enabled=True)
    for _ in range(5):
        rl.check("t", "u", "1/60")


def test_origin_secret_enforced_and_viewer_ip_used(limited_client):
    c = limited_client
    with override(origin_secret="s3cret", rl_signup_ip="1/3600"):
        assert c.get("/api/meta").status_code == 403
        assert c.get("/healthz").status_code == 200
        hv = {"x-origin-verify": "s3cret"}
        r = c.post("/api/auth/signup", json={"email": "v1@example.com", "password": "correct-horse"},
                   headers={**hv, "cloudfront-viewer-address": "203.0.113.5:5123"})
        assert r.status_code == 201
        r = c.post("/api/auth/signup", json={"email": "v2@example.com", "password": "correct-horse"},
                   headers={**hv, "cloudfront-viewer-address": "203.0.113.6:5123"})
        assert r.status_code == 201  # different viewer, separate limit
        r = c.post("/api/auth/signup", json={"email": "v3@example.com", "password": "correct-horse"},
                   headers={**hv, "cloudfront-viewer-address": "203.0.113.6:9999"})
        assert r.status_code == 429
