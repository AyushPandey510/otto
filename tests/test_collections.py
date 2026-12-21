from linkvault.sharing import make_slug

from .conftest import signup

MS = "https://martinfowler.com/articles/microservices.html"
FOOD = "https://en.wikibooks.org/wiki/Cookbook:Pancake"


def _two_links(client, hd):
    a = client.post("/api/links", json={"url": MS + "?utm_source=tw&fbclid=abc123", "note": "private thoughts"},
                    headers=hd).json()
    b = client.post("/api/links", json={"url": FOOD}, headers=hd).json()
    return a, b


def test_slug_shape():
    s = make_slug("Weekend reads: Go & Rust!")
    assert s.startswith("weekend-reads-go-rust-") and len(s.rsplit("-", 1)[1]) == 6
    assert len(make_slug("!!!")) == 6 and make_slug("x") != make_slug("x")


def test_create_edit_and_order(client):
    hd = signup(client)
    a, b = _two_links(client, hd)
    c = client.post("/api/collections", json={"title": " Reading list ", "link_ids": [a["id"], a["id"]]}, headers=hd)
    assert c.status_code == 201, c.text
    c = c.json()
    assert c["title"] == "Reading list" and c["count"] == 1 and not c["is_public"]
    assert c["public_url"].endswith("/c/" + c["slug"])
    # Canonical URL only: tracking params from what the owner pasted are gone.
    assert c["items"][0]["url"] == MS
    r = client.post(f"/api/collections/{c['id']}/items", json={"link_id": b["id"], "caption": " Best pancakes "},
                    headers=hd).json()
    assert [i["link_id"] for i in r["items"]] == [a["id"], b["id"]] and r["items"][1]["caption"] == "Best pancakes"
    # Adding twice is a no-op.
    assert client.post(f"/api/collections/{c['id']}/items", json={"link_id": b["id"]}, headers=hd).json()["count"] == 2
    r = client.put(f"/api/collections/{c['id']}/order", json={"link_ids": [b["id"], a["id"]]}, headers=hd).json()
    assert [i["link_id"] for i in r["items"]] == [b["id"], a["id"]]
    assert client.put(f"/api/collections/{c['id']}/order", json={"link_ids": [b["id"]]}, headers=hd).status_code == 422
    r = client.patch(f"/api/collections/{c['id']}/items/{b['id']}", json={"caption": ""}, headers=hd).json()
    assert r["items"][0]["caption"] is None
    r = client.patch(f"/api/collections/{c['id']}", json={"title": "Weekend", "description": "Good stuff"}, headers=hd).json()
    assert r["title"] == "Weekend" and r["slug"] == c["slug"]  # renaming keeps the shared link working
    lst = client.get("/api/collections", headers=hd).json()
    assert len(lst) == 1 and set(lst[0]["link_ids"]) == {a["id"], b["id"]}
    # Deleting a link takes it out of the collection.
    client.delete(f"/api/links/{a['id']}", headers=hd)
    assert client.get(f"/api/collections/{c['id']}", headers=hd).json()["count"] == 1


def test_only_owner_can_see_or_edit(client):
    a, b = signup(client, "a@example.com"), signup(client, "b@example.com")
    la, _ = _two_links(client, a)
    c = client.post("/api/collections", json={"title": "Mine", "link_ids": [la["id"]]}, headers=a).json()
    assert client.get(f"/api/collections/{c['id']}", headers=b).status_code == 404
    assert client.delete(f"/api/collections/{c['id']}", headers=b).status_code == 404
    # B can't add A's link to B's own collection either.
    cb = client.post("/api/collections", json={"title": "B"}, headers=b).json()
    assert client.post(f"/api/collections/{cb['id']}/items", json={"link_id": la["id"]}, headers=b).status_code == 422
    assert client.post("/api/collections", json={"title": "x", "link_ids": [la["id"]]}, headers=b).status_code == 422
    assert client.get("/api/collections").status_code == 401


def test_public_page_hides_private_data_and_follows_the_switch(client):
    hd = signup(client)
    a, b = _two_links(client, hd)
    cat = client.post("/api/categories", json={"name": "Secret shelf"}, headers=hd)
    assert cat.status_code == 201
    client.patch(f"/api/links/{a['id']}", json={"category": "Secret shelf", "tags": ["mytag"]}, headers=hd)
    c = client.post("/api/collections", json={"title": "Picks", "link_ids": [a["id"], b["id"]]}, headers=hd).json()
    # Private: looks exactly like a missing collection, signed in or not.
    assert client.get(f"/api/public/collections/{c['slug']}").status_code == 404
    assert client.get(f"/api/public/collections/{c['slug']}", headers=hd).status_code == 404
    client.patch(f"/api/collections/{c['id']}", json={"is_public": True}, headers=hd)
    r = client.get(f"/api/public/collections/{c['slug']}")
    assert r.status_code == 200
    # Not cached anywhere, so switching it back to private takes effect at once.
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert body["title"] == "Picks" and body["count"] == 2
    item = body["items"][0]
    assert item["url"] == MS and item["title"] == "Microservices" and item["summary"]
    assert item["category"] == "Technology & Engineering"   # the automatic one, not the owner's shelf
    text = r.text
    for private in ("private thoughts", "Secret shelf", "mytag", "a@example.com", "fbclid", "utm_source", "link_id",
                    "is_read", "note"):
        assert private not in text, private
    client.patch(f"/api/collections/{c['id']}", json={"is_public": False}, headers=hd)
    assert client.get(f"/api/public/collections/{c['slug']}").status_code == 404
    assert client.get("/api/public/collections/NOT a slug!").status_code == 404
    assert client.get("/api/public/collections/nope-abcdef").status_code == 404


def test_visitor_saves_whole_collection(client):
    owner, visitor = signup(client, "a@example.com"), signup(client, "b@example.com")
    a, b = _two_links(client, owner)
    c = client.post("/api/collections", json={"title": "Picks", "is_public": True, "link_ids": [a["id"], b["id"]]},
                    headers=owner).json()
    assert client.post(f"/api/public/collections/{c['slug']}/save").status_code == 401
    client.post("/api/links", json={"url": FOOD}, headers=visitor)
    r = client.post(f"/api/public/collections/{c['slug']}/save", headers=visitor).json()
    assert r == {"saved": 1, "already": 1}
    mine = client.get("/api/links", headers=visitor).json()["items"]
    assert {i["url"] for i in mine} == {MS, FOOD}
    assert all(i["note"] is None for i in mine)  # the owner's note did not travel
    assert client.get(f"/api/public/collections/{c['slug']}").json()["copies"] == 1
    again = client.post(f"/api/public/collections/{c['slug']}/save", headers=visitor).json()
    assert again == {"saved": 0, "already": 2}


def test_delete_collection_and_account_free_the_link(client):
    hd = signup(client)
    a, _ = _two_links(client, hd)
    c = client.post("/api/collections", json={"title": "P", "is_public": True, "link_ids": [a["id"]]}, headers=hd).json()
    assert client.delete(f"/api/collections/{c['id']}", headers=hd).status_code == 204
    assert client.get(f"/api/public/collections/{c['slug']}").status_code == 404
    c2 = client.post("/api/collections", json={"title": "Q", "is_public": True}, headers=hd).json()
    assert client.get(f"/api/public/collections/{c2['slug']}").status_code == 200
    assert client.request("DELETE", "/api/me", json={"password": "correct-horse"}, headers=hd).status_code == 204
    assert client.get(f"/api/public/collections/{c2['slug']}").status_code == 404


def test_public_page_is_rate_limited(limited_client):
    from tests.helpers import override
    hd = signup(limited_client)
    c = limited_client.post("/api/collections", json={"title": "P", "is_public": True}, headers=hd).json()
    with override(rl_public_ip="3/60"):
        codes = [limited_client.get(f"/api/public/collections/{c['slug']}").status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


def test_user_name_set_at_signup_editable_and_shown_publicly(client):
    r = client.post("/api/auth/signup", json={"email": "n@example.com", "password": "correct-horse", "name": "  Sushil   P "})
    hd = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/me", headers=hd).json()["name"] == "Sushil P"
    c = client.post("/api/collections", json={"title": "Picks", "is_public": True}, headers=hd).json()
    assert client.get(f"/api/public/collections/{c['slug']}").json()["owner_name"] == "Sushil P"
    assert client.patch("/api/me", json={"name": "Otto Fan"}, headers=hd).json()["name"] == "Otto Fan"
    assert client.patch("/api/me", json={"name": "   "}, headers=hd).json()["name"] is None
    body = client.get(f"/api/public/collections/{c['slug']}").json()
    assert body["owner_name"] is None and "n@example.com" not in str(body)
    # No name given at signup: none is invented from the email.
    hd2 = signup(client, "maria.lopez@example.com")
    assert client.get("/api/me", headers=hd2).json()["name"] is None
