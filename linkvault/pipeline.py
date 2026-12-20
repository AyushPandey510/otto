"""Ingestion pipeline: page -> fetch -> extract -> classify -> store.

A page item is `pending` until a worker claims it with an atomic conditional update, so a page is
never processed twice at once even though SQS delivers at least once. Transient failures
(timeouts, rate limits, 5xx) go back to `pending` and are re-sent with exponential backoff; after
LINKVAULT_MAX_ATTEMPTS the page is `failed` (or, if only the fetch kept failing, classified from
its URL alone). While queued, a page sits in the GSI1 "Q" index, which the sweeper uses to recover
jobs whose message was lost or whose worker crashed.

Queues:
- SqsQueue: AWS. The API sends {"page": key}; the worker Lambda (lambda_handlers.worker) runs it.
- InlineQueue: local dev. Thread pool in the API process, plus a background sweeper.
- SyncQueue: tests. Runs the job inline.
"""
from __future__ import annotations

import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Callable, Protocol

from .classifier import Classifier, ClassifierError, get_classifier
from .config import settings
from .fetcher import PageContent, fetch_page
from .store import get_store, utcnow

log = logging.getLogger("linkvault.pipeline")

Fetcher = Callable[[str], PageContent]


class JobQueue(Protocol):
    def enqueue(self, page_key: str, delay_s: int = 0) -> None: ...


def backoff(attempt: int) -> timedelta:
    """30 s, 2 min, 8 min, then 15 min (the SQS maximum delay)."""
    return timedelta(seconds=min(30 * 4 ** max(attempt - 1, 0), 900))


class Busy(Exception):
    """Another worker holds the page right now; let SQS deliver the message again later."""


def process_page(page_key: str, *, fetcher: Fetcher = fetch_page, classifier: Classifier | None = None,
                 queue: JobQueue | None = None) -> str | None:
    """Process one page if it can be claimed. Returns the resulting status, or None if not due/done."""
    store = get_store()
    now = utcnow()
    page = store.claim_page(page_key, now, now - timedelta(seconds=settings.stuck_after_s))
    if page is None:
        current = store.get_page(page_key)
        if current is not None and current.status == "processing":
            raise Busy(page_key)
        return None
    url, attempts = page.url, page.attempts
    last_try = attempts >= settings.max_attempts

    try:
        content = fetcher(url)
    except Exception as e:  # noqa: BLE001 - a fetcher bug must not wedge the job
        log.exception("fetch crashed for %s", url)
        content = PageContent(url=url, fetch_error=f"internal: {type(e).__name__}", transient=True)

    if content.transient and not last_try:
        return _retry(page_key, attempts, f"fetch: {content.fetch_error}", content, queue)

    try:
        result = (classifier or get_classifier()).classify(content)
    except ClassifierError as e:
        log.warning("classify failed for %s (attempt %s): %s", url, attempts, e)
        if e.transient and not last_try:
            return _retry(page_key, attempts, str(e), content, queue)
        store.update_page(page_key, status="failed", error=str(e), next_attempt_at=None, **_meta(content))
        return "failed"
    except Exception as e:  # noqa: BLE001
        log.exception("classifier crashed for %s", url)
        if not last_try:
            return _retry(page_key, attempts, f"internal: {type(e).__name__}", content, queue)
        store.update_page(page_key, status="failed", error=f"internal: {type(e).__name__}", next_attempt_at=None)
        return "failed"

    i = result.insight
    store.update_page(
        page_key, status="ready", error=None, next_attempt_at=None, claimed_at=None, processed_at=utcnow(),
        category=i.category, content_type=i.content_type, tags=i.tags, summary=i.summary, confidence=i.confidence,
        classifier=result.classifier, input_tokens=result.input_tokens, output_tokens=result.output_tokens,
        suggestions=(result.suggestions or [i.category])[:3], reasons=result.reasons[:8] or None,
        reading_minutes=max(1, round(content.word_count / 230)) if content.word_count >= 50 else None,
        **_meta(content))
    return "ready"


def _retry(page_key: str, attempts: int, error: str, content: PageContent, queue: JobQueue | None) -> str:
    delay = backoff(attempts)
    get_store().update_page(page_key, status="pending", error=error, next_attempt_at=utcnow() + delay,
                            **_meta(content))
    if queue is not None:
        queue.enqueue(page_key, delay_s=int(delay.total_seconds()))
    log.info("page %s retry #%s in %ss: %s", page_key[:12], attempts + 1, int(delay.total_seconds()), error)
    return "pending"


def _meta(c: PageContent) -> dict:
    out = {"fetch_error": c.fetch_error, "extraction": c.extraction, "paywalled": c.paywalled}
    for f in ("final_url", "title", "site_name", "description", "image_url", "author", "published", "lang"):
        v = getattr(c, f)
        if v:
            out[f] = v[:2000]
    return out


def sweep(queue: JobQueue, limit: int = 100) -> int:
    """Re-send queued pages that are due (lost messages, crashed workers). Safe to run any time:
    the claim makes duplicate messages harmless."""
    stuck_cutoff = utcnow() - timedelta(seconds=settings.stuck_after_s)
    n = 0
    for p in get_store().queued_pages(due_before=utcnow(), limit=limit):
        if p.status == "processing" and p.claimed_at and p.claimed_at > stuck_cutoff:
            continue
        queue.enqueue(p.key)
        n += 1
    return n


class SqsQueue:
    def __init__(self, url: str | None = None, client=None):
        import boto3

        self.url = url or settings.queue_url
        self.client = client or boto3.client("sqs")

    def enqueue(self, page_key: str, delay_s: int = 0) -> None:
        self.client.send_message(QueueUrl=self.url, MessageBody=json.dumps({"page": page_key}),
                                 DelaySeconds=max(0, min(delay_s, 900)))


class InlineQueue:
    """Local dev: run jobs in a thread pool inside the API process; delayed retries use timers."""

    def __init__(self, workers: int | None = None, poll_s: float = 30.0, **job_kwargs):
        self.pool = ThreadPoolExecutor(max_workers=workers or settings.worker_threads, thread_name_prefix="lv-worker")
        self.poll_s, self.job_kwargs = poll_s, job_kwargs
        self.stop = threading.Event()

    def enqueue(self, page_key: str, delay_s: int = 0) -> None:
        if delay_s > 0:
            t = threading.Timer(delay_s, self.enqueue, args=(page_key,))
            t.daemon = True
            t.start()
            return
        fut = self.pool.submit(self._run, page_key)
        fut.add_done_callback(lambda f: f.exception() and log.error("job crashed", exc_info=f.exception()))

    def _run(self, page_key: str) -> None:
        try:
            process_page(page_key, queue=self, **self.job_kwargs)
        except Busy:
            pass

    def start(self) -> None:
        def loop():
            while not self.stop.wait(self.poll_s):
                try:
                    sweep(self)
                except Exception:  # noqa: BLE001
                    log.exception("sweep failed")
        threading.Thread(target=loop, name="lv-sweeper", daemon=True).start()

    def shutdown(self) -> None:
        self.stop.set()


class SyncQueue:
    """Runs jobs inline, ignoring delays. Used by tests and the CLI."""

    def __init__(self, **kwargs):
        self.kwargs = kwargs
        self.delayed: list[tuple[str, int]] = []

    def enqueue(self, page_key: str, delay_s: int = 0) -> None:
        if delay_s:
            self.delayed.append((page_key, delay_s))
            return
        try:
            process_page(page_key, queue=self, **self.kwargs)
        except Busy:
            pass


def make_queue() -> JobQueue:
    return SqsQueue() if settings.queue == "sqs" else InlineQueue()
