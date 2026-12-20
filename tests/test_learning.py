"""Learning from the user's corrections: site rules, keyword rules, word habits, crowd votes."""
import pytest

from linkvault.fetcher import PageContent
from linkvault.store import get_store

from .conftest import PAGES, signup

A1 = "https://quietblog.example/posts/sunday-thoughts"
A2 = "https://quietblog.example/posts/monday-notes"
A3 = "https://quietblog.example/posts/tuesday-ideas"
YT1 = "https://youtube.com/watch?v=aaa"
YT2 = "https://youtube.com/watch?v=bbb"
YT3 = "https://youtube.com/watch?v=ccc"


@pytest.fixture(autouse=True)
def pages():
    extra = {
        A1: PageContent(url="", title="Sunday thoughts", text="A slow day at home, some notes.", extraction="html"),
        A2: PageContent(url="", title="Monday notes", text="Another day, more notes from the week.", extraction="html"),
        A3: PageContent(url="", title="Tuesday ideas", text="Ideas that came up today.", extraction="html"),
        YT1: PageContent(url="", title="Sourdough starter from scratch", extraction="oembed"),
        YT2: PageContent(url="", title="Sourdough shaping and scoring", extraction="oembed"),
        YT3: PageContent(url="", title="My sourdough starter failed - fixes", extraction="oembed"),
    }
    PAGES.update(extra)
    yield
    for k in extra:
        PAGES.pop(k, None)


def save(c, hd, url):
    r = c.post("/api/links", json={"url": url}, headers=hd)
    assert r.status_code == 201, r.text
    return r.json()


def move(c, hd, link_id, category):
    r = c.patch(f"/api/links/{link_id}", json={"category": category}, headers=hd)
    assert r.status_code == 200, r.text
    return r.json()


def test_two_corrections_make_a_site_rule_that_refiles_old_and_new_links(client):
    hd = signup(client)
    l1, l2, l3 = save(client, hd, A1), save(client, hd, A2), save(client, hd, A3)
    assert l3["category"] != "Lifestyle & Home" and l3["category_source"] == "auto"

    first = move(client, hd, l1["id"], "Lifestyle & Home")
    assert first["category_source"] == "you" and first["notice"] is None
    assert client.get(f"/api/links/{l3['id']}", headers=hd).json()["category_source"] == "auto"

    second = move(client, hd, l2["id"], "Lifestyle & Home")
    assert second["notice"] == "Links from quietblog.example will now go to Lifestyle & Home."
    third = client.get(f"/api/links/{l3['id']}", headers=hd).json()
    assert (third["category"], third["category_source"]) == ("Lifestyle & Home", "rule")
    assert "quietblog.example" in third["why"][0]

    rules = client.get("/api/rules", headers=hd).json()
    assert rules == [{"kind": "site", "value": "quietblog.example", "category": "Lifestyle & Home",
                      "source": "learned", "hits": 2, "active": True}]
    # Filters and category counts follow the rule.
    listed = client.get("/api/links", params={"category": "Lifestyle & Home"}, headers=hd).json()["items"]
    assert {x["id"] for x in listed} == {l1["id"], l2["id"], l3["id"]}
    counts = {c["name"]: c["count"] for c in client.get("/api/categories", headers=hd).json()}
    assert counts["Lifestyle & Home"] == 3
    # One anonymous crowd vote for the site.
    assert get_store().get_domain_votes("quietblog.example") == {"Lifestyle & Home": 1}


def test_rules_are_per_user(client):
    a, b = signup(client, "a@example.com"), signup(client, "b@example.com")
    for url in (A1, A2):
        move(client, a, save(client, a, url)["id"], "Lifestyle & Home")
    other = save(client, b, A3)
    assert client.get(f"/api/links/{other['id']}", headers=b).json()["category_source"] == "auto"
    assert client.get("/api/rules", headers=b).json() == []


def test_generic_sites_learn_words_not_site_rules(client):
    hd = signup(client)
    y1, y2, y3 = save(client, hd, YT1), save(client, hd, YT2), save(client, hd, YT3)
    move(client, hd, y1["id"], "Food & Cooking")
    out = move(client, hd, y2["id"], "Food & Cooking")
    assert out["notice"] is None
    assert client.get("/api/rules", headers=hd).json() == []
    third = client.get(f"/api/links/{y3['id']}", headers=hd).json()
    assert (third["category"], third["category_source"]) == ("Food & Cooking", "learned")


def test_manual_site_and_keyword_rules(client):
    hd = signup(client)
    l1 = save(client, hd, A1)
    r = client.put("/api/rules", json={"kind": "site", "value": "https://www.QuietBlog.example/x",
                                       "category": "Business & Career"}, headers=hd)
    assert r.status_code == 200 and r.json()["value"] == "quietblog.example" and r.json()["active"]
    got = client.get(f"/api/links/{l1['id']}", headers=hd).json()
    assert (got["category"], got["category_source"]) == ("Business & Career", "rule")

    y = save(client, hd, YT1)
    assert client.put("/api/rules", json={"kind": "site", "value": "youtube.com", "category": "Food & Cooking"},
                      headers=hd).status_code == 422
    assert client.put("/api/rules", json={"kind": "keyword", "value": "Sourdough", "category": "Food & Cooking"},
                      headers=hd).status_code == 200
    got = client.get(f"/api/links/{y['id']}", headers=hd).json()
    assert got["category"] == "Food & Cooking" and "sourdough" in got["why"][0]
    assert client.put("/api/rules", json={"kind": "keyword", "value": "x", "category": "Nope"},
                      headers=hd).status_code == 422

    assert client.delete("/api/rules/keyword/sourdough", headers=hd).status_code == 204
    assert client.delete("/api/rules/keyword/sourdough", headers=hd).status_code == 404
    assert client.get(f"/api/links/{y['id']}", headers=hd).json()["category_source"] == "auto"


def test_deleting_a_category_drops_its_rules(client):
    hd = signup(client)
    cat = client.post("/api/categories", json={"name": "Weekend"}, headers=hd).json()
    client.put("/api/rules", json={"kind": "site", "value": "quietblog.example", "category": "Weekend"}, headers=hd)
    assert len(client.get("/api/rules", headers=hd).json()) == 1
    assert client.delete(f"/api/categories/{cat['id']}", headers=hd).status_code == 204
    assert client.get("/api/rules", headers=hd).json() == []


def test_suggestions_and_reading_time(client):
    hd = signup(client)
    link = save(client, hd, "https://martinfowler.com/articles/microservices.html")
    got = client.get(f"/api/links/{link['id']}", headers=hd).json()
    assert got["category"] == "Technology & Engineering" and got["category_source"] == "auto"
    assert got["category"] not in got["suggestions"]
    assert got["why"]


def test_cors_preflight_allows_put_for_rules(client):
    from linkvault.config import settings
    origin = settings.cors_origins[0] if settings.cors_origins else "http://localhost:5173"
    r = client.options("/api/rules", headers={"Origin": origin, "Access-Control-Request-Method": "PUT"})
    assert r.status_code == 200 and "PUT" in r.headers.get("access-control-allow-methods", "")
