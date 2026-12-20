"""Turn a fetched page into a category, content type, tags and a short summary.

Today this is the rule-based categorizer in rules.py (no AI, no network, no cost). Anything with a
`classify(page) -> ClassifyResult` method can replace it, e.g. an LLM-backed classifier later.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

from .fetcher import PageContent


@dataclass
class Insight:
    category: str
    content_type: str
    tags: list[str]
    summary: str
    confidence: str            # high | medium | low


@dataclass
class ClassifyResult:
    insight: Insight
    classifier: str            # which classifier produced it, e.g. "rules-v2"
    # Other likely categories, best first (the apps offer them as one-tap fixes).
    suggestions: list[str] = field(default_factory=list)
    # Why this category was chosen (shown on "why this shelf?").
    reasons: list[str] = field(default_factory=list)


class ClassifierError(RuntimeError):
    """`transient` errors are retried later by the worker with backoff."""

    def __init__(self, msg: str, *, transient: bool = False):
        super().__init__(msg)
        self.transient = transient


class Classifier(Protocol):
    def classify(self, page: PageContent) -> ClassifyResult: ...


class RulesClassifier:
    """Rule-based categorizer (rules.py): known sites, crowd votes, page types, URL words and
    weighted keywords; tags and summary are extracted from the page."""

    name = "rules-v2"

    def __init__(self, domain_prior=None):
        self.domain_prior = domain_prior

    def classify(self, page: PageContent) -> ClassifyResult:
        from . import rules

        v = rules.categorize(page, domain_prior=self.domain_prior or _store_domain_prior)
        tags = rules.extract_tags(page, v.category) or [rules.site_key(rules.host_of(page.final_url or page.url))]
        return ClassifyResult(
            insight=Insight(category=v.category, content_type=v.content_type, tags=tags[:6],
                            summary=rules.extract_summary(page, v.content_type), confidence=v.confidence),
            classifier=self.name, suggestions=v.suggestions, reasons=v.reasons,
        )


def _store_domain_prior(site: str) -> dict[str, int] | None:
    from .store import get_store

    return get_store().get_domain_votes(site)


_cached: Classifier | None = None


def get_classifier() -> Classifier:
    global _cached
    if _cached is None:
        _cached = RulesClassifier()
    return _cached
