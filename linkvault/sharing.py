"""Collections: hand-picked lists of links that can be shared publicly at /c/<slug>.

A collection belongs to one user and holds links from their vault, in the order they chose, each
with an optional public caption. Turning on `is_public` makes it readable by anyone with the
link, signed in or not. Signed-in visitors can save one link, or the whole collection, into
their own vault.

What a visitor sees is deliberately limited to the shared page data (title, site, summary, image,
the automatic category and tags) plus the owner's title, description and captions. The owner's
private notes, own shelf names, read state and email never leave their account.
"""
from __future__ import annotations

import re
import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from .config import settings
from .pipeline import JobQueue
from .ratelimit import RateLimiter, client_ip
from .store import Collection, Conflict, Link, Page, Store, User, new_id, ts, utcnow
from .urls import url_hash

MAX_COLLECTIONS = 50
MAX_COLLECTION_ITEMS = 200
_SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"  # no 0/o/1/l: readable when typed by hand
_SLUG_RE = re.compile(r"^[a-z0-9-]{3,80}$")


def make_slug(title: str) -> str:
    """"Weekend reads!" -> "weekend-reads-k3x9q2". The random tail keeps links unguessable."""
    words = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40].strip("-")
    tail = "".join(secrets.choice(_SLUG_ALPHABET) for _ in range(6))
    return f"{words}-{tail}" if words else tail


def public_url(slug: str) -> str:
    return f"{settings.public_url}/c/{slug}"


# ---------------------------------------------------------------- schemas

class CollectionIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    is_public: bool = False
    link_ids: list[int] = Field(default_factory=list, max_length=MAX_COLLECTION_ITEMS)


class CollectionPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    is_public: bool | None = None


class ItemIn(BaseModel):
    link_id: int
    caption: str | None = Field(default=None, max_length=500)


class CaptionIn(BaseModel):
    caption: str | None = Field(default=None, max_length=500)


class OrderIn(BaseModel):
    link_ids: list[int] = Field(max_length=MAX_COLLECTION_ITEMS)


class CollectionSummary(BaseModel):
    id: int
    title: str
    description: str | None
    slug: str
    is_public: bool
    public_url: str
    count: int
    copies: int
    link_ids: list[int]          # lets the apps show "already in this collection" ticks
    cover_image: str | None = None
    created_at: datetime
    updated_at: datetime


class PublicItem(BaseModel):
    url: str
    title: str | None
    site_name: str | None
    image_url: str | None
    summary: str | None
    category: str | None
    content_type: str | None
    tags: list[str]
    reading_minutes: int | None
    caption: str | None
    status: str


class OwnerItem(PublicItem):
    link_id: int
    added_at: str | None


class PublicCollection(BaseModel):
    slug: str
    title: str
    description: str | None
    owner_name: str | None = None   # the name the owner chose to be called, if any (never the email)
    count: int
    copies: int
    updated_at: datetime
    items: list[PublicItem]


class CollectionDetail(CollectionSummary):
    items: list[OwnerItem]


class CopyResult(BaseModel):
    saved: int        # links new to the visitor's vault
    already: int      # links they had already


# ---------------------------------------------------------------- helpers

def _item_out(item: dict, page: Page | None) -> dict:
    p = page or Page(key=item["page_key"], url=item["url"])
    ready = p.status == "ready"
    return {
        "url": p.url or item["url"], "title": p.title, "site_name": p.site_name,
        "image_url": p.image_url if ready else None, "summary": p.summary if ready else None,
        "category": p.category, "content_type": p.content_type, "tags": list(p.tags or [])[:8],
        "reading_minutes": p.reading_minutes, "caption": item.get("caption"), "status": p.status,
    }


def _summary(c: Collection, pages: dict[str, Page] | None = None) -> dict:
    cover = None
    for i in c.items:
        p = (pages or {}).get(i["page_key"])
        if p and p.image_url:
            cover = p.image_url
            break
    return {"id": c.id, "title": c.title, "description": c.description, "slug": c.slug,
            "is_public": c.is_public, "public_url": public_url(c.slug), "count": len(c.items),
            "copies": c.copies, "link_ids": [int(i["link_id"]) for i in c.items], "cover_image": cover,
            "created_at": c.created_at or utcnow(), "updated_at": c.updated_at or c.created_at or utcnow()}


def _new_item(st: Store, link: Link, caption: str | None) -> dict:
    # The canonical page URL, never what the owner pasted (it may carry tracking or session params).
    page = st.get_page(link.page_key)
    url = page.url if page is not None else link.original_url
    item = {"link_id": link.id, "page_key": link.page_key, "url": url, "added_at": ts(utcnow())}
    if caption and caption.strip():
        item["caption"] = caption.strip()
    return item


def make_router(user_dep, db, rl, q) -> APIRouter:
    r = APIRouter()

    def own(st: Store, user: User, col_id: int) -> Collection:
        c = st.get_collection(user.id, col_id)
        if c is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "collection not found")
        return c

    def edit(st: Store, user: User, col_id: int, change) -> Collection:
        """Read, apply `change(c)`, write; retries when another device edited it at the same time."""
        for _ in range(3):
            c = own(st, user, col_id)
            change(c)
            try:
                return st.save_collection(c)
            except Conflict:
                continue
        raise HTTPException(status.HTTP_409_CONFLICT, "collection is being edited elsewhere; try again")

    def detail(st: Store, c: Collection) -> CollectionDetail:
        pages = st.get_pages([i["page_key"] for i in c.items])
        items = [OwnerItem(**_item_out(i, pages.get(i["page_key"])), link_id=int(i["link_id"]),
                           added_at=i.get("added_at")) for i in c.items]
        return CollectionDetail(**_summary(c, pages), items=items)

    # ---- owner

    @r.get("/api/collections", response_model=list[CollectionSummary])
    def list_collections(user: User = Depends(user_dep), st: Store = Depends(db)):
        cols = st.list_collections(user.id)
        firsts = [i["page_key"] for c in cols for i in c.items[:3]]
        pages = st.get_pages(firsts) if firsts else {}
        cols.sort(key=lambda c: c.updated_at or c.created_at or utcnow(), reverse=True)
        return [_summary(c, pages) for c in cols]

    @r.post("/api/collections", response_model=CollectionDetail, status_code=201)
    def create_collection(body: CollectionIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        if len(st.list_collections(user.id)) >= MAX_COLLECTIONS:
            raise HTTPException(422, f"too many collections (max {MAX_COLLECTIONS})")
        items, seen = [], set()
        for lid in body.link_ids:
            if lid in seen:
                continue
            seen.add(lid)
            link = st.get_link(user.id, lid)
            if link is None:
                raise HTTPException(422, f"link {lid} not found")
            items.append(_new_item(st, link, None))
        title = body.title.strip()
        for _ in range(5):
            c = Collection(id=new_id(), user_id=user.id, title=title, slug=make_slug(title),
                           description=(body.description or "").strip() or None, is_public=body.is_public,
                           items=items)
            try:
                st.create_collection(c)
                return detail(st, c)
            except Conflict:
                continue
        raise HTTPException(status.HTTP_409_CONFLICT, "try again")

    @r.get("/api/collections/{col_id}", response_model=CollectionDetail)
    def get_collection(col_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        return detail(st, own(st, user, col_id))

    @r.patch("/api/collections/{col_id}", response_model=CollectionDetail)
    def update_collection(col_id: int, body: CollectionPatch, user: User = Depends(user_dep),
                          st: Store = Depends(db)):
        data = body.model_dump(exclude_unset=True)

        def change(c: Collection):
            if data.get("title"):
                c.title = data["title"].strip()
            if "description" in data:
                c.description = (data["description"] or "").strip() or None
            if data.get("is_public") is not None:
                c.is_public = data["is_public"]
        return detail(st, edit(st, user, col_id, change))

    @r.delete("/api/collections/{col_id}", status_code=204)
    def delete_collection(col_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        st.delete_collection(own(st, user, col_id))

    @r.post("/api/collections/{col_id}/items", response_model=CollectionDetail)
    def add_item(col_id: int, body: ItemIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        link = st.get_link(user.id, body.link_id)
        if link is None:
            raise HTTPException(422, "link not found")
        item = _new_item(st, link, body.caption)

        def change(c: Collection):
            if any(int(i["link_id"]) == link.id for i in c.items):
                return  # already there: adding twice is harmless
            if len(c.items) >= MAX_COLLECTION_ITEMS:
                raise HTTPException(422, f"a collection holds at most {MAX_COLLECTION_ITEMS} links")
            c.items.append(item)
        return detail(st, edit(st, user, col_id, change))

    @r.patch("/api/collections/{col_id}/items/{link_id}", response_model=CollectionDetail)
    def set_caption(col_id: int, link_id: int, body: CaptionIn, user: User = Depends(user_dep),
                    st: Store = Depends(db)):
        def change(c: Collection):
            for i in c.items:
                if int(i["link_id"]) == link_id:
                    cap = (body.caption or "").strip()
                    if cap:
                        i["caption"] = cap
                    else:
                        i.pop("caption", None)
                    return
            raise HTTPException(status.HTTP_404_NOT_FOUND, "link is not in this collection")
        return detail(st, edit(st, user, col_id, change))

    @r.delete("/api/collections/{col_id}/items/{link_id}", response_model=CollectionDetail)
    def remove_item(col_id: int, link_id: int, user: User = Depends(user_dep), st: Store = Depends(db)):
        def change(c: Collection):
            c.items = [i for i in c.items if int(i["link_id"]) != link_id]
        return detail(st, edit(st, user, col_id, change))

    @r.put("/api/collections/{col_id}/order", response_model=CollectionDetail)
    def reorder(col_id: int, body: OrderIn, user: User = Depends(user_dep), st: Store = Depends(db)):
        def change(c: Collection):
            by_id = {int(i["link_id"]): i for i in c.items}
            if sorted(set(body.link_ids)) != sorted(by_id) or len(body.link_ids) != len(by_id):
                raise HTTPException(422, "link_ids must list every link in the collection exactly once")
            c.items = [by_id[lid] for lid in body.link_ids]
        return detail(st, edit(st, user, col_id, change))

    # ---- public

    def public(request: Request, limiter: RateLimiter, st: Store, slug: str) -> Collection:
        limiter.check("public-ip", client_ip(request), settings.rl_public_ip)
        c = st.get_collection_by_slug(slug) if _SLUG_RE.match(slug) else None
        # Same answer for "no such link" and "made private": a private collection doesn't exist publicly.
        if c is None or not c.is_public:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "collection not found")
        return c

    @r.get("/api/public/collections/{slug}", response_model=PublicCollection)
    def read_public(slug: str, request: Request, limiter: RateLimiter = Depends(rl),
                    st: Store = Depends(db)):
        c = public(request, limiter, st, slug)
        pages = st.get_pages([i["page_key"] for i in c.items])
        owner = st.get_user(c.user_id)
        return PublicCollection(slug=c.slug, title=c.title, description=c.description,
                                owner_name=owner.name if owner else None, count=len(c.items),
                                copies=c.copies, updated_at=c.updated_at or c.created_at or utcnow(),
                                items=[PublicItem(**_item_out(i, pages.get(i["page_key"]))) for i in c.items])

    @r.post("/api/public/collections/{slug}/save", response_model=CopyResult)
    def save_all(slug: str, request: Request, user: User = Depends(user_dep), limiter: RateLimiter = Depends(rl),
                 queue: JobQueue = Depends(q), st: Store = Depends(db)):
        """Copy every link of a public collection into the caller's vault (their own shelves apply)."""
        c = public(request, limiter, st, slug)
        limiter.check("save", str(user.id), settings.rl_save_user)
        saved = already = 0
        for i in c.items:
            key = i["page_key"]
            page, created_page = st.create_page(key, i["url"])
            if url_hash(page.url) != key:  # defensive: never trust a mismatched item
                continue
            if created_page:
                limiter.check("save-day", str(user.id), settings.rl_save_user_daily)
                queue.enqueue(key)
            _, created = st.create_link(Link(id=new_id(), user_id=user.id, page_key=key, original_url=page.url,
                                             source="import", created_at=utcnow()))
            saved += created
            already += not created
        if saved and c.user_id != user.id:
            st.add_collection_copy(c)
        return CopyResult(saved=saved, already=already)

    return r
