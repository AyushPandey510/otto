"""Learning from the user's own corrections (no AI).

When a user moves a link to another category, three things are learned:

1. A site rule for that user ("links from seriouseats.com go to Food & Cooking"). It turns on after
   two consistent corrections, so one odd article doesn't re-file a whole site. Multi-topic
   platforms (YouTube, Medium, Reddit...) never get site rules. Users can also add, change and
   delete rules themselves (kind "site" or "keyword"), which are active at once.
2. A small per-user word model: the words of the link's title and tags count towards the chosen
   category. Low and medium confidence links that clearly match the user's habits follow them.
3. An anonymous crowd vote: the number of users whose rule files a site under each category.
   When most users agree, the rule-based categorizer uses that for everyone (rules.py).

Everything is applied when links are read, so a new rule re-files old links too.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from . import rules
from .store import Link, Page, Rule, Store
from .taxonomy import CATEGORIES

RULE_MIN_HITS = 2
MAX_TOKENS_PER_CATEGORY = 300
_TOKEN = re.compile(r"[a-z][a-z0-9+#-]{2,}")


def link_site(link: Link, page: Page | None) -> str:
    return rules.site_key(rules.host_of((page.final_url if page and page.final_url else None) or link.original_url))


def link_tokens(link: Link, page: Page | None) -> set[str]:
    title = (page.title if page else None) or ""
    tags = link.tags if link.tags is not None else (page.tags if page else []) or []
    words = {w for w in _TOKEN.findall(title.lower()) if w not in rules.STOPWORDS}
    words |= {t.lower() for t in tags if isinstance(t, str) and t}
    return set(list(words)[:25])


def record_correction(st: Store, uid: int, link: Link, page: Page | None, category: str) -> str | None:
    """Learn from the user filing `link` under `category`. Returns a short notice for the app when a
    site rule was just switched on, else None."""
    notice = None
    site = link_site(link, page)
    if site and not rules.is_generic(site):
        old = st.get_rule(uid, "site", site)
        if old and old.source == "manual":
            pass  # the user's own rule wins; this link just keeps its explicit category
        elif old and old.category == category:
            was_active = old.active
            old.hits += 1
            st.put_rule(uid, old)
            if old.active and not was_active:
                notice = f"Links from {site} will now go to {category}."
                _vote(st, site, category, +1)
        else:
            if old and old.active:
                _vote(st, site, old.category, -1)
            st.put_rule(uid, Rule(kind="site", value=site, category=category, hits=1))
    _learn_words(st, uid, link_tokens(link, page), category)
    return notice


def _vote(st: Store, site: str, category: str, delta: int) -> None:
    if category in CATEGORIES:  # only the shared default categories mean the same for everyone
        st.add_domain_vote(site, category, delta)


def _learn_words(st: Store, uid: int, tokens: set[str], category: str) -> None:
    if not tokens:
        return
    model = st.get_learned(uid)
    counts = model.setdefault(category, {})
    for t in tokens:
        counts[t] = counts.get(t, 0) + 1
    if len(counts) > MAX_TOKENS_PER_CATEGORY:
        model[category] = dict(sorted(counts.items(), key=lambda kv: -kv[1])[:MAX_TOKENS_PER_CATEGORY])
    st.put_learned(uid, model)


def forget_category(st: Store, uid: int, category: str) -> None:
    """A category was deleted: drop the rules and learned words that point to it."""
    for r in st.list_rules(uid):
        if r.category == category:
            st.delete_rule(uid, r.kind, r.value)
            if r.kind == "site" and r.active:
                _vote(st, r.value, category, -1)
    model = st.get_learned(uid)
    if category in model:
        model.pop(category)
        st.put_learned(uid, model)


@dataclass
class Placement:
    category: str | None
    source: str             # you | rule | learned | auto
    why: list[str]


class Personalizer:
    """Built once per request from the user's rules and word model."""

    def __init__(self, rules_: list[Rule], model: dict[str, dict[str, int]], categories: set[str] | None = None):
        ok = (lambda c: c in categories) if categories is not None else (lambda c: True)
        self.sites = {r.value: r for r in rules_ if r.kind == "site" and r.active and ok(r.category)}
        self.keywords = [r for r in rules_ if r.kind == "keyword" and ok(r.category)]
        self.model = {c: m for c, m in model.items() if ok(c)}

    @classmethod
    def load(cls, st: Store, uid: int, categories: set[str] | None = None) -> Personalizer:
        return cls(st.list_rules(uid), st.get_learned(uid), categories)

    def place(self, link: Link, page: Page | None) -> Placement:
        auto = page.category if page else None
        if link.category:
            return Placement(link.category, "you", ["You chose this category."])
        if page is None or page.status != "ready":
            return Placement(auto, "auto", [])
        site = link_site(link, page)
        rule = self.sites.get(site)
        if rule:
            how = "your rule" if rule.source == "manual" else "you filed links from this site there before"
            return Placement(rule.category, "rule", [f"Links from {site} go to {rule.category} ({how})."])
        if self.keywords:
            hay = " ".join(filter(None, [page.title, page.description, " ".join(page.tags or [])])).lower()
            for r in self.keywords:
                if re.search(r"(?<!\w)" + re.escape(r.value) + r"(?!\w)", hay):
                    return Placement(r.category, "rule", [f'Mentions "{r.value}", which you file under {r.category}.'])
        if self.model and page.confidence != "high":
            tokens = link_tokens(link, page)
            scores = sorted(((sum(min(m.get(t, 0), 3) for t in tokens), c) for c, m in self.model.items()),
                            reverse=True)
            if scores and scores[0][0] >= 4 and scores[0][1] != auto:
                runner = scores[1][0] if len(scores) > 1 else 0
                if scores[0][0] >= 2 * runner:
                    return Placement(scores[0][1], "learned",
                                     [f"Similar to links you filed under {scores[0][1]}."])
        return Placement(auto, "auto", list(page.reasons or [])[:4])
