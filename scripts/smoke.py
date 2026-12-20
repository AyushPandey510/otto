"""End-to-end check of a running local API: sign up, save real links, wait for them to be
filed, correct a category, add a rule, then delete the test account.

    python scripts/smoke.py [http://127.0.0.1:8000]

Exits non-zero on the first failure. Uses only the standard library and ignores shell proxies.
"""
from __future__ import annotations

import json
import secrets
import sys
import time
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
LINKS = [
    "https://github.com/fastapi/fastapi",
    "https://en.wikipedia.org/wiki/Sea_otter",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
token = ""


def call(method: str, path: str, body: dict | None = None, ok: tuple[int, ...] = (200, 201, 204)):
    req = urllib.request.Request(BASE + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with opener.open(req, timeout=40) as r:
            code, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        code, raw = e.code, e.read()
    if code not in ok:
        fail(f"{method} {path} -> HTTP {code}: {raw[:300]!r}")
    return json.loads(raw) if raw else None


def fail(msg: str) -> None:
    print(f"  FAIL  {msg}")
    sys.exit(1)


def step(msg: str) -> None:
    print(f"  ok    {msg}")


def main() -> None:
    global token
    print(f"Checking {BASE}")
    call("GET", "/healthz")
    call("GET", "/readyz")
    step("API is up and DynamoDB answers")

    email = f"smoke-{secrets.token_hex(4)}@example.com"
    password = "Otter-" + secrets.token_urlsafe(12)
    token = call("POST", "/api/auth/signup", {"email": email, "password": password})["token"]
    me = call("GET", "/api/me")
    step(f"signed up as {me.get('email', email)}")
    try:
        run(password)
    finally:
        call("DELETE", "/api/me", {"password": password}, ok=(204, 401))
        step("test account deleted")
    print("All checks passed.")


def run(password: str) -> None:
    ids = [call("POST", "/api/links", {"url": u, "source": "web"})["id"] for u in LINKS]
    step(f"saved {len(ids)} links")
    deadline = time.time() + 90
    links: dict[int, dict] = {}
    while time.time() < deadline:
        links = {i: call("GET", f"/api/links/{i}") for i in ids}
        if all(link["status"] in ("ready", "failed") for link in links.values()):
            break
        time.sleep(2)
    for link in links.values():
        if link["status"] != "ready":
            fail(f"{link['url']} is {link['status']} (page fetch from this machine failed?)")
        print(f"        {link['ai_category'] or '-':<26} {link['confidence'] or '-':<7} {(link['title'] or '')[:60]}")
        if not link["summary"]:
            fail(f"{link['url']} has no summary")
    step("every link was fetched, filed on a shelf and summarized")

    page = call("GET", "/api/links?limit=50")
    if {i["id"] for i in page["items"]} != set(ids):
        fail("library list does not match the saved links")
    step("library lists them")

    first = links[ids[0]]
    cats = [c["name"] for c in call("GET", "/api/categories")]
    target = next(c for c in cats if c != first["ai_category"])
    moved = call("PATCH", f"/api/links/{ids[0]}", {"category": target, "is_read": True})
    if moved["category"] != target or moved["category_source"] != "you":
        fail(f"moving a link did not stick: {moved['category']} / {moved['category_source']}")
    step(f"moved a link to {target} (learning recorded)")

    call("PUT", "/api/rules", {"kind": "keyword", "value": "otter", "category": target})
    rules = call("GET", "/api/rules")
    if not any(r.get("value") == "otter" for r in (rules if isinstance(rules, list) else rules.get("items", []))):
        fail(f"keyword rule not listed: {rules}")
    call("DELETE", "/api/rules/keyword/otter")
    step("added and removed a keyword rule")

    hits = call("GET", "/api/links?q=otter")
    if not hits["items"]:
        fail("search for 'otter' found nothing")
    step("search works")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.URLError as e:
        fail(f"cannot reach {BASE}: {e.reason}. Is the API running (./dev.sh)?")
