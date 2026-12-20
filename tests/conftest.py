import os

# Must be set before linkvault modules are imported.
os.environ.update({
    "LINKVAULT_CLASSIFIER": "heuristic", "LINKVAULT_TABLE": "linkvault-test", "LINKVAULT_QUEUE": "inline",
    "AWS_DEFAULT_REGION": "us-east-1", "AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing",
    "AWS_SESSION_TOKEN": "testing",
})
for _v in ("DYNAMODB_ENDPOINT_URL", "ANTHROPIC_SECRET_ARN"):
    os.environ.pop(_v, None)

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from linkvault.api import create_app
from linkvault.classifier import HeuristicClassifier
from linkvault.fetcher import PageContent
from linkvault.mailer import LogMailer
from linkvault.pipeline import SyncQueue
from linkvault.ratelimit import MemoryBackend, RateLimiter
from linkvault.store import Store, set_store

FETCHES: list[str] = []

PAGES = {
    "https://martinfowler.com/articles/microservices.html": PageContent(
        url="", title="Microservices", site_name="martinfowler.com", extraction="html",
        text="Microservices is a software architecture style. Each service runs in its own process "
             "and talks over an API. Developers deploy services to the cloud with kubernetes."),
    "https://en.wikibooks.org/wiki/Cookbook:Pancake": PageContent(
        url="", title="Cookbook:Pancake", extraction="html",
        text="A pancake recipe. Cook the batter in a pan. Bake or fry. Food."),
}


def fake_fetch(url: str) -> PageContent:
    FETCHES.append(url)
    base = PAGES.get(url)
    if base is None:
        return PageContent(url=url, fetch_error="ConnectError: offline test")
    return PageContent(**{**base.__dict__, "url": url, "final_url": url})


@pytest.fixture()
def store():
    with mock_aws():
        st = Store()
        st.create_table()
        set_store(st)
        yield st
        set_store(None)


def make_client(limits: bool = False):
    FETCHES.clear()
    app = create_app(queue=SyncQueue(fetcher=fake_fetch, classifier=HeuristicClassifier()),
                     limiter=RateLimiter(MemoryBackend(), enabled=limits), mailer=LogMailer())
    return TestClient(app)


@pytest.fixture()
def client(store):
    with make_client() as c:
        yield c


@pytest.fixture()
def limited_client(store):
    with make_client(limits=True) as c:
        yield c


def signup(c, email="a@example.com"):
    r = c.post("/api/auth/signup", json={"email": email, "password": "correct-horse"})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
