from linkvault.classifier import ClassifierError
from linkvault.pipeline import process_page
from linkvault.store import get_store
from linkvault.urls import url_hash

from .conftest import FETCHES, signup

MS = "https://martinfowler.com/articles/microservices.html"


def test_signup_login_and_auth(client):
    signup(client)
    assert client.post("/api/auth/signup", json={"email": "A@example.com", "password": "correct-horse"}).status_code == 409
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong-pass"}).status_code == 401
    tok = client.post("/api/auth/login", json={"email": "a@example.com", "password": "correct-horse"}).json()["token"]
    assert client.get("/api/me", headers={"Authorization": f"Bearer {tok}"}).json()["email"] == "a@example.com"
    assert client.get("/api/links").status_code == 401


def test_save_classifies_and_summarizes(client):
    hd = signup(client)
    r = client.post("/api/links", json={"url": MS + "?utm_source=tw", "note": "for the design review"}, headers=hd)
    assert r.status_code == 201
    link = client.get(f"/api/links/{r.json()['id']}", headers=hd).json()
    assert link["status"] == "ready"
    assert link["category"] == "Technology & Engineering"
    assert link["summary"] and link["tags"]
    assert link["note"] == "for the design review"


def test_page_is_shared_across_users_and_fetched_once(client):
    a, b = signup(client, "a@example.com"), signup(client, "b@example.com")
    la = client.post("/api/links", json={"url": MS}, headers=a).json()
    lb = client.post("/api/links", json={"url": "https://www." + MS[8:] + "?fbclid=z"}, headers=b).json()
    assert FETCHES == [MS]
    assert la["id"] != lb["id"] and lb["status"] == "ready"
    assert get_store().get_page(url_hash(MS)) is not None
    # Saving the same link twice is idempotent per user.
    again = client.post("/api/links", json={"url": MS}, headers=a).json()
    assert again["id"] == la["id"]
    # Users can't see each other's links.
    assert client.get(f"/api/links/{la['id']}", headers=b).status_code == 404
    assert len(client.get("/api/links", headers=b).json()["items"]) == 1


def test_search_filter_and_override(client):
    hd = signup(client)
    client.post("/api/links", json={"url": MS}, headers=hd)
    food = client.post("/api/links", json={"url": "https://en.wikibooks.org/wiki/Cookbook:Pancake"}, headers=hd).json()
    assert client.get("/api/links", params={"category": "Food & Cooking"}, headers=hd).json()["items"][0]["id"] == food["id"]
    assert len(client.get("/api/links", params={"q": "architecture"}, headers=hd).json()["items"]) == 1
    # Unknown category is rejected until created.
    assert client.patch(f"/api/links/{food['id']}", json={"category": "Weekend"}, headers=hd).status_code == 422
    cat = client.post("/api/categories", json={"name": "Weekend"}, headers=hd).json()
    r = client.patch(f"/api/links/{food['id']}", json={"category": "Weekend", "tags": ["Brunch", "brunch", " eggs "]}, headers=hd).json()
    assert r["category"] == "Weekend" and r["ai_category"] == "Food & Cooking" and r["tags"] == ["brunch", "eggs"]
    assert client.get("/api/links", params={"tag": "brunch"}, headers=hd).json()["items"][0]["id"] == food["id"]
    counts = {c["name"]: c["count"] for c in client.get("/api/categories", headers=hd).json()}
    assert counts["Weekend"] == 1 and counts["Food & Cooking"] == 0
    # Deleting the category falls back to the AI suggestion.
    client.delete(f"/api/categories/{cat['id']}", headers=hd)
    assert client.get(f"/api/links/{food['id']}", headers=hd).json()["category"] == "Food & Cooking"


def test_unfetchable_page_still_classified_low_confidence(client):
    hd = signup(client)
    link = client.post("/api/links", json={"url": "https://example.org/some-article"}, headers=hd).json()
    assert link["status"] == "ready" and link["confidence"] == "low"


def test_classifier_failure_marks_failed_and_reprocess(client):
    hd = signup(client)

    class Boom:
        def classify(self, page):
            raise ClassifierError("refused")

    client.app.state.queue.kwargs["classifier"] = Boom()
    link = client.post("/api/links", json={"url": MS}, headers=hd).json()
    link = client.get(f"/api/links/{link['id']}", headers=hd).json()
    assert link["status"] == "failed" and link["error"] == "refused"
    from linkvault.classifier import HeuristicClassifier
    client.app.state.queue.kwargs["classifier"] = HeuristicClassifier()
    assert client.post(f"/api/links/{link['id']}/reprocess", headers=hd).json()["status"] == "ready"


def test_job_claim_is_idempotent(client):
    hd = signup(client)
    client.post("/api/links", json={"url": MS}, headers=hd).json()
    n = len(FETCHES)
    assert process_page(url_hash(MS)) is None  # already ready -> no-op
    assert len(FETCHES) == n


def test_invalid_url_and_pagination(client):
    hd = signup(client)
    assert client.post("/api/links", json={"url": "javascript:alert(1)"}, headers=hd).status_code == 422
    for i in range(5):
        client.post("/api/links", json={"url": f"https://example.org/p{i}"}, headers=hd)
    p1 = client.get("/api/links", params={"limit": 3}, headers=hd).json()
    p2 = client.get("/api/links", params={"limit": 3, "cursor": p1["next_cursor"]}, headers=hd).json()
    assert len(p1["items"]) == 3 and len(p2["items"]) == 2 and p2["next_cursor"] is None


def test_cors_for_react_dev_server(client):
    r = client.options("/api/links", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
                                              "Access-Control-Request-Headers": "authorization,content-type"})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "http://localhost:5173"
