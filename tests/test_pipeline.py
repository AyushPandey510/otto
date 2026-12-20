from datetime import timedelta

import pytest

from linkvault.classifier import ClassifierError, HeuristicClassifier
from linkvault.fetcher import PageContent
from linkvault.pipeline import Busy, SyncQueue, backoff, process_page, sweep
from linkvault.store import get_store, utcnow
from linkvault.urls import url_hash

from .conftest import fake_fetch, signup
from .helpers import override

MS = "https://martinfowler.com/articles/microservices.html"
KEY = url_hash(MS)


def _make_due(key):
    get_store().update_page(key, status="pending", next_attempt_at=utcnow() - timedelta(seconds=1))


class Flaky:
    def __init__(self, fails):
        self.fails, self.calls = fails, 0

    def classify(self, page):
        self.calls += 1
        if self.calls <= self.fails:
            raise ClassifierError("rate_limited", transient=True)
        return HeuristicClassifier().classify(page)


def test_transient_classifier_error_retries_with_backoff(client):
    hd = signup(client)
    q = client.app.state.queue
    flaky = Flaky(fails=2)
    q.kwargs["classifier"] = flaky
    link = client.post("/api/links", json={"url": MS}, headers=hd).json()
    assert link["status"] == "pending"
    assert q.delayed == [(KEY, 30)]  # re-sent with a delay
    p = get_store().get_page(KEY)
    assert p.attempts == 1 and p.error == "rate_limited" and p.next_attempt_at > utcnow()
    assert process_page(KEY, fetcher=fake_fetch, classifier=flaky) is None  # not due yet
    _make_due(KEY)
    assert process_page(KEY, fetcher=fake_fetch, classifier=flaky, queue=q) == "pending"
    assert q.delayed[-1] == (KEY, 120)
    _make_due(KEY)
    assert process_page(KEY, fetcher=fake_fetch, classifier=flaky) == "ready"
    assert get_store().get_page(KEY).attempts == 3
    out = client.get(f"/api/links/{link['id']}", headers=hd).json()
    assert out["status"] == "ready" and out["error"] is None


def test_gives_up_after_max_attempts(client):
    hd = signup(client)
    always = Flaky(fails=99)
    client.app.state.queue.kwargs["classifier"] = always
    with override(max_attempts=2):
        link = client.post("/api/links", json={"url": MS}, headers=hd).json()
        _make_due(KEY)
        assert process_page(KEY, fetcher=fake_fetch, classifier=always) == "failed"
    out = client.get(f"/api/links/{link['id']}", headers=hd).json()
    assert out["status"] == "failed" and out["error"] == "rate_limited"


def test_transient_fetch_error_retries_then_classifies_from_url(client):
    hd = signup(client)

    def down(url):
        return PageContent(url=url, fetch_error="HTTP 503", transient=True, status_code=503)
    client.app.state.queue.kwargs["fetcher"] = down
    key = url_hash("https://example.org/report")
    with override(max_attempts=2):
        assert client.post("/api/links", json={"url": "https://example.org/report"}, headers=hd).json()["status"] == "pending"
        _make_due(key)
        # Last attempt: stop waiting for the site and classify from the URL.
        assert process_page(key, fetcher=down, classifier=HeuristicClassifier()) == "ready"
    assert get_store().get_page(key).confidence == "low"


def test_stuck_job_is_reclaimed_and_busy_job_is_redelivered(client):
    hd = signup(client)
    client.app.state.queue = SyncQueue(fetcher=lambda u: (_ for _ in ()).throw(AssertionError("not yet")))
    client.app.state.queue.enqueue = lambda key, delay_s=0: None  # message "lost"
    client.post("/api/links", json={"url": MS}, headers=hd)
    st = get_store()
    st.update_page(KEY, status="processing", claimed_at=utcnow())
    with pytest.raises(Busy):  # a duplicate SQS delivery while another worker runs it
        process_page(KEY, fetcher=fake_fetch, classifier=HeuristicClassifier())
    st.update_page(KEY, status="processing", claimed_at=utcnow() - timedelta(hours=1))
    sent = SyncQueue(fetcher=fake_fetch, classifier=HeuristicClassifier())
    assert sweep(sent) == 1
    assert st.get_page(KEY).status == "ready"


def test_sweeper_resends_lost_pending_jobs(client):
    hd = signup(client)
    client.app.state.queue.enqueue = lambda key, delay_s=0: None  # SQS send "failed"
    link = client.post("/api/links", json={"url": MS}, headers=hd).json()
    assert link["status"] == "pending"
    assert sweep(SyncQueue(fetcher=fake_fetch, classifier=HeuristicClassifier())) == 1
    assert client.get(f"/api/links/{link['id']}", headers=hd).json()["status"] == "ready"
    assert get_store().queued_pages(utcnow()) == []  # ready pages leave the queue index


def test_backoff_schedule():
    assert [backoff(n).total_seconds() for n in (1, 2, 3, 4, 5)] == [30, 120, 480, 900, 900]


def test_failed_page_is_retried_when_saved_again(client):
    hd = signup(client)

    class Boom:
        def classify(self, page):
            raise ClassifierError("refused")
    client.app.state.queue.kwargs["classifier"] = Boom()
    assert client.post("/api/links", json={"url": MS}, headers=hd).json()["status"] == "failed"
    client.app.state.queue.kwargs["classifier"] = HeuristicClassifier()
    other = signup(client, "b@example.com")
    assert client.post("/api/links", json={"url": MS}, headers=other).json()["status"] == "ready"
