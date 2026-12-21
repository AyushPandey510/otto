"""DynamoDB storage (single-table design).

Two layers, as in the architecture doc:
- Page is global: one item per canonical URL with fetched metadata and the automatic category, tags and
  summary. A link saved by 1,000 users is fetched and summarized once.
- Link is per user: which user saved which page plus their own category, tags and note. A null
  category/tags means "use the page's automatic category".

Item layout (PK / SK, GSI1PK / GSI1SK):
  User           U#<uid>            PROFILE
  Email -> user  EMAIL#<email>      EMAIL                 (makes emails unique)
  Google -> user GOOGLE#<sub>       GOOGLE                (one LinkVault account per Google account)
  Session token  TOK#<sha256>       TOK                   GSI1: U#<uid>#TOK / <id>      TTL
  Reset token    RESET#<sha256>     RESET                                               TTL
  Category       U#<uid>            CAT#<id>
  Category name  U#<uid>            CATNAME#<lower name>  (makes names unique per user)
  Link           U#<uid>            LINK#<id, 16 digits>  (ids are time-ordered: newest first)
  Link guard     U#<uid>            LP#<url hash>         (one link per user per page)
  Page           P#<url hash>       PAGE                  GSI1: Q / <due time> while queued
  Rate counter   RL#<key>#<bucket>  RL                                                  TTL
  Collection     U#<uid>            COL#<id, 16 digits>   (items embedded, in display order)
  Public slug    CSLUG#<slug>       CSLUG                 (slug -> owner + collection; unique)
IDs are integers (time in ms * 1000 + random) so the existing clients keep working.
"""
from __future__ import annotations

import os
import secrets
import time
from collections.abc import Iterator
from dataclasses import asdict, dataclass, field, fields
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .config import settings

TS_FMT = "%Y-%m-%dT%H:%M:%S.%fZ"


class Conflict(Exception):
    pass


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ts(dt: datetime | None) -> str | None:
    """Fixed-width UTC timestamps, so string order == time order in DynamoDB comparisons."""
    return dt.astimezone(timezone.utc).strftime(TS_FMT) if dt else None


def parse_ts(v: str | None) -> datetime | None:
    return datetime.strptime(v, TS_FMT).replace(tzinfo=timezone.utc) if v else None


def new_id() -> int:
    return int(time.time() * 1000) * 1000 + secrets.randbelow(1000)


def _plain(v: Any) -> Any:
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, list):
        return [_plain(x) for x in v]
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
    return v


class Model:
    """Dataclass <-> DynamoDB item. None values are not stored; datetimes are fixed-width strings."""

    @classmethod
    def from_item(cls, item: dict | None):
        if not item:
            return None
        kw = {}
        for f in fields(cls):
            if f.name in item:
                v = _plain(item[f.name])
                kw[f.name] = parse_ts(v) if f.name.endswith(("_at",)) else v
        return cls(**kw)

    def attrs(self) -> dict:
        out = {}
        for k, v in asdict(self).items():
            if v is None:
                continue
            out[k] = ts(v) if isinstance(v, datetime) else v
        return out


@dataclass
class User(Model):
    id: int
    email: str
    password_hash: str | None = None    # None for accounts that only sign in with Google
    created_at: datetime | None = None
    reset_hash: str | None = None
    reset_expires_at: datetime | None = None
    google_sub: str | None = None       # linked Google account id
    # True once the owner proved they read this inbox (Google said so, or they used a reset link).
    email_verified: bool = False
    # What the user asked to be called (they type it; never taken from the email or Google).
    # Shown in greetings and as "Collected by <name>" on their public collections.
    name: str | None = None


@dataclass
class Token(Model):
    id: int
    token_hash: str
    user_id: int
    label: str = "web"
    user_agent: str | None = None
    created_at: datetime | None = None
    last_used_at: datetime | None = None
    expires_at: datetime | None = None


@dataclass
class Category(Model):
    id: int
    user_id: int
    name: str
    is_default: bool = False


@dataclass
class Page(Model):
    key: str                      # sha256 of the canonical URL
    url: str
    status: str = "pending"       # pending -> processing -> ready | failed
    final_url: str | None = None
    title: str | None = None
    site_name: str | None = None
    description: str | None = None
    image_url: str | None = None
    category: str | None = None
    content_type: str | None = None
    tags: list = field(default_factory=list)
    summary: str | None = None
    confidence: str | None = None
    classifier: str | None = None
    fetch_error: str | None = None
    extraction: str | None = None
    paywalled: bool = False
    error: str | None = None
    suggestions: list = field(default_factory=list)   # likely categories, best first
    reasons: list = field(default_factory=list)       # why the rules chose the category
    reading_minutes: int | None = None
    author: str | None = None
    published: str | None = None
    lang: str | None = None
    attempts: int = 0
    next_attempt_at: datetime | None = None
    claimed_at: datetime | None = None
    processed_at: datetime | None = None
    created_at: datetime | None = None


@dataclass
class Rule(Model):
    """A user's filing rule: links from a site (kind "site") or mentioning a word (kind "keyword")
    go to `category`. Learned site rules become active after `hits` >= 2 consistent corrections."""
    kind: str
    value: str
    category: str
    source: str = "learned"      # learned | manual
    hits: int = 1
    updated_at: datetime | None = None

    @property
    def active(self) -> bool:
        return self.source == "manual" or self.hits >= 2


@dataclass
class Link(Model):
    id: int
    user_id: int
    page_key: str
    original_url: str
    category: str | None = None
    tags: list | None = None
    note: str | None = None
    source: str = "web"
    is_read: bool = False
    created_at: datetime | None = None


@dataclass
class Collection(Model):
    """A hand-picked list of a user's links. When `is_public`, anyone can open it at /c/<slug>.

    Items are embedded (bounded by MAX_COLLECTION_ITEMS, far below DynamoDB's 400 KB item limit):
    {"link_id", "page_key", "url", "caption", "added_at"}. `url` is the canonical page URL, so
    tracking parameters in what the owner pasted never show publicly. `version` guards edits.
    """
    id: int
    user_id: int
    title: str
    slug: str
    description: str | None = None
    is_public: bool = False
    items: list = field(default_factory=list)
    version: int = 0
    copies: int = 0               # how many times visitors saved the whole collection
    created_at: datetime | None = None
    updated_at: datetime | None = None


def _u(uid: int) -> str:
    return f"U#{uid}"


def _link_sk(link_id: int) -> str:
    return f"LINK#{link_id:016d}"


def _col_sk(col_id: int) -> str:
    return f"COL#{col_id:016d}"


QUEUED = ("pending", "processing")


def _bypass_proxy_for(endpoint: str) -> None:
    """Never send DynamoDB Local traffic through an HTTP(S)/SOCKS proxy set in the shell."""
    from urllib.parse import urlsplit
    host = urlsplit(endpoint).hostname or ""
    if host not in {"localhost", "127.0.0.1", "::1", "dynamodb", "host.docker.internal"}:
        return
    for var in ("NO_PROXY", "no_proxy"):
        entries = [e.strip() for e in os.environ.get(var, "").split(",") if e.strip()]
        if host not in entries:
            os.environ[var] = ",".join([*entries, host])


class Store:
    def __init__(self, table_name: str | None = None, resource=None):
        self.table_name = table_name or settings.table_name
        if resource is None and settings.dynamodb_endpoint:
            _bypass_proxy_for(settings.dynamodb_endpoint)
        self.ddb = resource or boto3.resource(
            "dynamodb", endpoint_url=settings.dynamodb_endpoint,
            config=Config(retries={"max_attempts": 5, "mode": "standard"}, connect_timeout=3, read_timeout=5))
        self.t = self.ddb.Table(self.table_name)
        self.client = self.ddb.meta.client

    # ------------------------------------------------------------ schema (dev/tests; prod uses SAM)

    def ensure_table(self, wait_seconds: float = 30.0) -> None:
        """Dev/tests: wait for DynamoDB Local to answer, then create the table if it is missing.

        DynamoDB Local takes a few seconds to start after `docker compose up`, and while it
        starts Docker accepts the TCP connection and then resets it. Retry instead of crashing.
        """
        deadline = time.monotonic() + wait_seconds
        while True:
            try:
                names = self.client.list_tables()["TableNames"]
                break
            except (BotoCoreError, ConnectionError) as e:
                if time.monotonic() >= deadline:
                    raise RuntimeError(
                        f"DynamoDB is not answering at {settings.dynamodb_endpoint or 'AWS'} after "
                        f"{wait_seconds:.0f}s ({type(e).__name__}). Start it with `docker compose up -d dynamodb` "
                        "and check that DYNAMODB_ENDPOINT_URL uses the port in docker-compose.yml "
                        "(`docker compose port dynamodb 8001` shows it), or just run ./dev.sh") from e
                time.sleep(1)
        if self.table_name not in names:
            self.create_table()

    def create_table(self) -> None:
        self.client.create_table(
            TableName=self.table_name, BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("PK", "SK", "GSI1PK", "GSI1SK")],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
            GlobalSecondaryIndexes=[{
                "IndexName": "GSI1",
                "KeySchema": [{"AttributeName": "GSI1PK", "KeyType": "HASH"}, {"AttributeName": "GSI1SK", "KeyType": "RANGE"}],
                "Projection": {"ProjectionType": "ALL"},
            }],
        )
        self.client.get_waiter("table_exists").wait(TableName=self.table_name)
        try:
            self.client.update_time_to_live(TableName=self.table_name,
                                            TimeToLiveSpecification={"Enabled": True, "AttributeName": "ttl"})
        except ClientError:  # DynamoDB Local may not support TTL
            pass

    def ping(self) -> bool:
        self.t.get_item(Key={"PK": "PING", "SK": "PING"})
        return True

    # ------------------------------------------------------------ helpers

    def _query_all(self, **kw) -> Iterator[dict]:
        while True:
            r = self.t.query(**kw)
            yield from r.get("Items", [])
            if "LastEvaluatedKey" not in r:
                return
            kw["ExclusiveStartKey"] = r["LastEvaluatedKey"]

    def _update(self, key: dict, values: dict, remove: tuple[str, ...] = (), condition=None,
                return_new: bool = False) -> dict | None:
        names, vals, sets = {}, {}, []
        for i, (k, v) in enumerate(values.items()):
            if v is None:
                remove = (*remove, k)
                continue
            names[f"#lva{i}"] = k
            vals[f":lvv{i}"] = ts(v) if isinstance(v, datetime) else v
            sets.append(f"#lva{i} = :lvv{i}")
        rems = []
        for j, k in enumerate(dict.fromkeys(remove)):
            names[f"#lvr{j}"] = k
            rems.append(f"#lvr{j}")
        expr = (("SET " + ", ".join(sets)) if sets else "") + ((" REMOVE " + ", ".join(rems)) if rems else "")
        kw: dict[str, Any] = {"Key": key, "UpdateExpression": expr.strip(), "ExpressionAttributeNames": names}
        if vals:
            kw["ExpressionAttributeValues"] = vals
        if condition is not None:
            kw["ConditionExpression"] = condition
        if return_new:
            kw["ReturnValues"] = "ALL_NEW"
        r = self.t.update_item(**kw)
        return r.get("Attributes")

    # ------------------------------------------------------------ users

    def create_user(self, email: str, password_hash: str | None, default_categories: list[str],
                    google_sub: str | None = None, name: str | None = None) -> User:
        user = User(id=new_id(), email=email, password_hash=password_hash, created_at=utcnow(),
                    google_sub=google_sub, email_verified=google_sub is not None, name=name)
        items = [
            {"Put": {"TableName": self.table_name, "Item": {"PK": f"EMAIL#{email}", "SK": "EMAIL", "user_id": user.id},
                     "ConditionExpression": "attribute_not_exists(PK)"}},
            {"Put": {"TableName": self.table_name, "Item": {"PK": _u(user.id), "SK": "PROFILE", **user.attrs()}}},
        ]
        if google_sub:
            items.append({"Put": {"TableName": self.table_name,
                                  "Item": {"PK": f"GOOGLE#{google_sub}", "SK": "GOOGLE", "user_id": user.id},
                                  "ConditionExpression": "attribute_not_exists(PK)"}})
        try:
            self.client.transact_write_items(TransactItems=items)
        except ClientError as e:
            if e.response["Error"]["Code"] == "TransactionCanceledException":
                raise Conflict("email already registered") from None
            raise
        base = new_id()
        with self.t.batch_writer() as bw:
            for i, name in enumerate(default_categories):
                c = Category(id=base + i, user_id=user.id, name=name, is_default=True)
                bw.put_item(Item={"PK": _u(user.id), "SK": f"CAT#{c.id:016d}", **c.attrs()})
                bw.put_item(Item={"PK": _u(user.id), "SK": f"CATNAME#{name.lower()}", "category_id": c.id})
        return user

    def get_user(self, uid: int) -> User | None:
        return User.from_item(self.t.get_item(Key={"PK": _u(uid), "SK": "PROFILE"}).get("Item"))

    def get_user_by_email(self, email: str) -> User | None:
        item = self.t.get_item(Key={"PK": f"EMAIL#{email}", "SK": "EMAIL"}).get("Item")
        return self.get_user(int(item["user_id"])) if item else None

    def get_user_by_google(self, sub: str) -> User | None:
        item = self.t.get_item(Key={"PK": f"GOOGLE#{sub}", "SK": "GOOGLE"}).get("Item")
        return self.get_user(int(item["user_id"])) if item else None

    def link_google(self, user: User, sub: str, clear_password: bool = False) -> None:
        """Attach a Google account to an existing user. Conflict if either side is already linked."""
        names = {"#g": "google_sub", "#v": "email_verified"}
        expr = "SET #g = :g, #v = :v"
        if clear_password:
            names["#p"] = "password_hash"
            expr += " REMOVE #p"
        try:
            self.client.transact_write_items(TransactItems=[
                {"Put": {"TableName": self.table_name,
                         "Item": {"PK": f"GOOGLE#{sub}", "SK": "GOOGLE", "user_id": user.id},
                         "ConditionExpression": "attribute_not_exists(PK)"}},
                {"Update": {"TableName": self.table_name, "Key": {"PK": _u(user.id), "SK": "PROFILE"},
                            "UpdateExpression": expr, "ExpressionAttributeNames": names,
                            "ExpressionAttributeValues": {":g": sub, ":v": True},
                            "ConditionExpression": "attribute_exists(PK) AND attribute_not_exists(#g)"}},
            ])
        except ClientError as e:
            if e.response["Error"]["Code"] == "TransactionCanceledException":
                raise Conflict("Google account already linked") from None
            raise

    def update_user(self, uid: int, **values) -> None:
        self._update({"PK": _u(uid), "SK": "PROFILE"}, values)

    def delete_user(self, uid: int) -> None:
        user = self.get_user(uid)
        if user is None:
            return
        self.delete_tokens(uid)
        slugs = [c.slug for c in self.list_collections(uid)]
        keys = [{"PK": i["PK"], "SK": i["SK"]} for i in self._query_all(
            KeyConditionExpression=Key("PK").eq(_u(uid)), ProjectionExpression="PK, SK")]
        with self.t.batch_writer() as bw:
            for slug in slugs:  # public links stop working with the account
                bw.delete_item(Key={"PK": f"CSLUG#{slug}", "SK": "CSLUG"})
            for k in keys:
                bw.delete_item(Key=k)
            bw.delete_item(Key={"PK": f"EMAIL#{user.email}", "SK": "EMAIL"})
            if user.google_sub:
                bw.delete_item(Key={"PK": f"GOOGLE#{user.google_sub}", "SK": "GOOGLE"})

    # ------------------------------------------------------------ sessions

    def put_token(self, tok: Token) -> None:
        self.t.put_item(Item={"PK": f"TOK#{tok.token_hash}", "SK": "TOK", "GSI1PK": f"{_u(tok.user_id)}#TOK",
                              "GSI1SK": f"{tok.id:016d}", "ttl": int(tok.expires_at.timestamp()), **tok.attrs()})

    def get_token(self, token_hash: str) -> Token | None:
        return Token.from_item(self.t.get_item(Key={"PK": f"TOK#{token_hash}", "SK": "TOK"}).get("Item"))

    def touch_token(self, token_hash: str, when: datetime) -> None:
        self._update({"PK": f"TOK#{token_hash}", "SK": "TOK"}, {"last_used_at": when})

    def delete_token(self, token_hash: str) -> None:
        self.t.delete_item(Key={"PK": f"TOK#{token_hash}", "SK": "TOK"})

    def list_tokens(self, uid: int) -> list[Token]:
        return [Token.from_item(i) for i in self._query_all(
            IndexName="GSI1", KeyConditionExpression=Key("GSI1PK").eq(f"{_u(uid)}#TOK"))]

    def delete_tokens(self, uid: int, keep_hash: str | None = None) -> int:
        n = 0
        with self.t.batch_writer() as bw:
            for tok in self.list_tokens(uid):
                if tok.token_hash != keep_hash:
                    bw.delete_item(Key={"PK": f"TOK#{tok.token_hash}", "SK": "TOK"})
                    n += 1
        return n

    # ------------------------------------------------------------ categories

    def list_categories(self, uid: int) -> list[Category]:
        return [Category.from_item(i) for i in self._query_all(
            KeyConditionExpression=Key("PK").eq(_u(uid)) & Key("SK").begins_with("CAT#"))]

    def add_category(self, uid: int, name: str) -> Category:
        c = Category(id=new_id(), user_id=uid, name=name)
        try:
            self.client.transact_write_items(TransactItems=[
                {"Put": {"TableName": self.table_name,
                         "Item": {"PK": _u(uid), "SK": f"CATNAME#{name.lower()}", "category_id": c.id},
                         "ConditionExpression": "attribute_not_exists(PK)"}},
                {"Put": {"TableName": self.table_name, "Item": {"PK": _u(uid), "SK": f"CAT#{c.id:016d}", **c.attrs()}}},
            ])
        except ClientError as e:
            if e.response["Error"]["Code"] == "TransactionCanceledException":
                raise Conflict("category exists") from None
            raise
        return c

    def get_category(self, uid: int, cat_id: int) -> Category | None:
        return Category.from_item(self.t.get_item(Key={"PK": _u(uid), "SK": f"CAT#{cat_id:016d}"}).get("Item"))

    def delete_category(self, c: Category) -> None:
        with self.t.batch_writer() as bw:
            bw.delete_item(Key={"PK": _u(c.user_id), "SK": f"CAT#{c.id:016d}"})
            bw.delete_item(Key={"PK": _u(c.user_id), "SK": f"CATNAME#{c.name.lower()}"})

    # ------------------------------------------------------------ pages

    def get_page(self, key: str) -> Page | None:
        return Page.from_item(self.t.get_item(Key={"PK": f"P#{key}", "SK": "PAGE"}).get("Item"))

    def get_pages(self, keys: list[str]) -> dict[str, Page]:
        out: dict[str, Page] = {}
        todo = [{"PK": f"P#{k}", "SK": "PAGE"} for k in dict.fromkeys(keys)]
        while todo:
            batch, todo = todo[:100], todo[100:]
            req = {self.table_name: {"Keys": batch}}
            for _ in range(8):
                r = self.ddb.batch_get_item(RequestItems=req)
                for item in r["Responses"].get(self.table_name, []):
                    p = Page.from_item(item)
                    out[p.key] = p
                req = r.get("UnprocessedKeys") or {}
                if not req:
                    break
                time.sleep(0.05)
        return out

    def create_page(self, key: str, url: str) -> tuple[Page, bool]:
        """Create the page if new. Returns (page, created)."""
        now = utcnow()
        p = Page(key=key, url=url, status="pending", created_at=now)
        try:
            self.t.put_item(Item={"PK": f"P#{key}", "SK": "PAGE", "GSI1PK": "Q", "GSI1SK": ts(now), **p.attrs()},
                            ConditionExpression="attribute_not_exists(PK)")
            return p, True
        except ClientError as e:
            if e.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
        return self.get_page(key), False

    def update_page(self, key: str, **values) -> Page:
        """Update fields; keeps the queue index (GSI1) in step with the status."""
        status = values.get("status")
        remove: tuple[str, ...] = ()
        if status in QUEUED:
            due = values.get("next_attempt_at") or values.get("claimed_at") or utcnow()
            values.update(GSI1PK="Q", GSI1SK=ts(due))
        elif status is not None:
            remove = ("GSI1PK", "GSI1SK")
        return Page.from_item(self._update({"PK": f"P#{key}", "SK": "PAGE"}, values, remove=remove, return_new=True))

    def requeue_page(self, key: str, from_statuses: tuple[str, ...]) -> bool:
        """Put a ready/failed page back in the queue with a fresh attempt budget."""
        try:
            self._update(
                {"PK": f"P#{key}", "SK": "PAGE"},
                {"status": "pending", "attempts": 0, "GSI1PK": "Q", "GSI1SK": ts(utcnow())},
                remove=("next_attempt_at",),
                condition=Attr("status").is_in(list(from_statuses)))
            return True
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def claim_page(self, key: str, now: datetime, stuck_before: datetime) -> Page | None:
        """Atomically move a due page to `processing`. None if someone else has it or it's not due."""
        cond = ((Attr("status").eq("pending") & (Attr("next_attempt_at").not_exists() | Attr("next_attempt_at").lte(ts(now))))
                | (Attr("status").eq("processing") & Attr("claimed_at").lt(ts(stuck_before))))
        try:
            item = self.t.update_item(
                Key={"PK": f"P#{key}", "SK": "PAGE"},
                UpdateExpression="SET #s = :p, claimed_at = :now, GSI1SK = :now ADD attempts :one",
                ConditionExpression=cond,
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":p": "processing", ":now": ts(now), ":one": 1},
                ReturnValues="ALL_NEW")["Attributes"]
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return None
            raise
        return Page.from_item(item)

    def queued_pages(self, due_before: datetime, limit: int = 100) -> list[Page]:
        """Pages waiting in the queue whose time has come (pending and due, or processing and stuck)."""
        r = self.t.query(IndexName="GSI1", KeyConditionExpression=Key("GSI1PK").eq("Q") & Key("GSI1SK").lte(ts(due_before)),
                         Limit=limit)
        return [Page.from_item(i) for i in r.get("Items", [])]

    # ------------------------------------------------------------ links

    def create_link(self, link: Link) -> tuple[Link, bool]:
        """One link per (user, page). Returns (link, created)."""
        uid = link.user_id
        for _ in range(5):
            try:
                self.client.transact_write_items(TransactItems=[
                    {"Put": {"TableName": self.table_name,
                             "Item": {"PK": _u(uid), "SK": f"LP#{link.page_key}", "link_id": link.id},
                             "ConditionExpression": "attribute_not_exists(PK)"}},
                    {"Put": {"TableName": self.table_name, "Item": {"PK": _u(uid), "SK": _link_sk(link.id), **link.attrs()},
                             "ConditionExpression": "attribute_not_exists(PK)"}},
                ])
                return link, True
            except ClientError as e:
                if e.response["Error"]["Code"] != "TransactionCanceledException":
                    raise
                reasons = [r.get("Code") for r in e.response.get("CancellationReasons", [])]
                if len(reasons) == 2 and reasons[0] == "None" and reasons[1] == "ConditionalCheckFailed":
                    link.id = new_id()  # id collision (same millisecond): pick another
                    continue
                break
        guard = self.t.get_item(Key={"PK": _u(uid), "SK": f"LP#{link.page_key}"}, ConsistentRead=True)["Item"]
        return self.get_link(uid, int(guard["link_id"])), False

    def get_link(self, uid: int, link_id: int) -> Link | None:
        return Link.from_item(self.t.get_item(Key={"PK": _u(uid), "SK": _link_sk(link_id)}).get("Item"))

    def update_link(self, uid: int, link_id: int, values: dict, remove: tuple[str, ...] = ()) -> Link:
        return Link.from_item(self._update({"PK": _u(uid), "SK": _link_sk(link_id)}, values, remove=remove,
                                           condition=Attr("PK").exists(), return_new=True))

    def delete_link(self, link: Link) -> None:
        with self.t.batch_writer() as bw:
            bw.delete_item(Key={"PK": _u(link.user_id), "SK": _link_sk(link.id)})
            bw.delete_item(Key={"PK": _u(link.user_id), "SK": f"LP#{link.page_key}"})

    def iter_links(self, uid: int, before_id: int | None = None, page_size: int = 100,
                   projection: str | None = None) -> Iterator[Link]:
        """A user's links, newest first."""
        hi = _link_sk(before_id - 1) if before_id else "LINK#9999999999999999"
        kw: dict[str, Any] = {"KeyConditionExpression": Key("PK").eq(_u(uid)) & Key("SK").between("LINK#", hi),
                              "ScanIndexForward": False, "Limit": page_size}
        if projection:
            kw["ProjectionExpression"] = projection
        for item in self._query_all(**kw):
            yield Link.from_item(item)

    # ------------------------------------------------------------ collections

    def create_collection(self, c: Collection) -> Collection:
        """Reserve the slug and write the collection in one transaction. Conflict if the slug is taken."""
        c.created_at = c.updated_at = c.created_at or utcnow()
        try:
            self.client.transact_write_items(TransactItems=[
                {"Put": {"TableName": self.table_name,
                         "Item": {"PK": f"CSLUG#{c.slug}", "SK": "CSLUG", "user_id": c.user_id, "collection_id": c.id},
                         "ConditionExpression": "attribute_not_exists(PK)"}},
                {"Put": {"TableName": self.table_name,
                         "Item": {"PK": _u(c.user_id), "SK": _col_sk(c.id), **c.attrs()},
                         "ConditionExpression": "attribute_not_exists(PK)"}},
            ])
        except ClientError as e:
            if e.response["Error"]["Code"] == "TransactionCanceledException":
                raise Conflict("slug taken") from None
            raise
        return c

    def get_collection(self, uid: int, col_id: int) -> Collection | None:
        return Collection.from_item(self.t.get_item(Key={"PK": _u(uid), "SK": _col_sk(col_id)},
                                                    ConsistentRead=True).get("Item"))

    def get_collection_by_slug(self, slug: str) -> Collection | None:
        ref = self.t.get_item(Key={"PK": f"CSLUG#{slug}", "SK": "CSLUG"}).get("Item")
        if not ref:
            return None
        return self.get_collection(int(ref["user_id"]), int(ref["collection_id"]))

    def list_collections(self, uid: int) -> list[Collection]:
        return [Collection.from_item(i) for i in self._query_all(
            KeyConditionExpression=Key("PK").eq(_u(uid)) & Key("SK").begins_with("COL#"))]

    def save_collection(self, c: Collection) -> Collection:
        """Write back an edited collection. Conflict if someone else changed it since it was read."""
        expected = c.version
        c.version = expected + 1
        c.updated_at = utcnow()
        try:
            self.t.put_item(Item={"PK": _u(c.user_id), "SK": _col_sk(c.id), **c.attrs()},
                            ConditionExpression=Attr("version").eq(expected))
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                c.version = expected
                raise Conflict("collection changed meanwhile") from None
            raise
        return c

    def add_collection_copy(self, c: Collection) -> None:
        self.t.update_item(Key={"PK": _u(c.user_id), "SK": _col_sk(c.id)}, UpdateExpression="ADD copies :one",
                           ConditionExpression=Attr("PK").exists(), ExpressionAttributeValues={":one": 1})

    def delete_collection(self, c: Collection) -> None:
        with self.t.batch_writer() as bw:
            bw.delete_item(Key={"PK": _u(c.user_id), "SK": _col_sk(c.id)})
            bw.delete_item(Key={"PK": f"CSLUG#{c.slug}", "SK": "CSLUG"})

    def remove_link_from_collections(self, uid: int, link_id: int) -> None:
        """A deleted link leaves every collection it was in (retries once on a concurrent edit)."""
        for c in self.list_collections(uid):
            for _ in range(3):
                if not any(int(i["link_id"]) == link_id for i in c.items):
                    break
                c.items = [i for i in c.items if int(i["link_id"]) != link_id]
                try:
                    self.save_collection(c)
                    break
                except Conflict:
                    c = self.get_collection(uid, c.id)
                    if c is None:
                        break

    # ------------------------------------------------------------ learning from corrections

    def list_rules(self, uid: int) -> list[Rule]:
        return [Rule.from_item(i) for i in self._query_all(
            KeyConditionExpression=Key("PK").eq(_u(uid)) & Key("SK").begins_with("RULE#"))]

    def get_rule(self, uid: int, kind: str, value: str) -> Rule | None:
        return Rule.from_item(self.t.get_item(Key={"PK": _u(uid), "SK": f"RULE#{kind}#{value}"}).get("Item"))

    def put_rule(self, uid: int, rule: Rule) -> Rule:
        rule.updated_at = utcnow()
        self.t.put_item(Item={"PK": _u(uid), "SK": f"RULE#{rule.kind}#{rule.value}", **rule.attrs()})
        return rule

    def delete_rule(self, uid: int, kind: str, value: str) -> bool:
        r = self.t.delete_item(Key={"PK": _u(uid), "SK": f"RULE#{kind}#{value}"}, ReturnValues="ALL_OLD")
        return bool(r.get("Attributes"))

    def get_learned(self, uid: int) -> dict[str, dict[str, int]]:
        item = self.t.get_item(Key={"PK": _u(uid), "SK": "LEARN"}).get("Item") or {}
        return _plain(item.get("model") or {})

    def put_learned(self, uid: int, model: dict[str, dict[str, int]]) -> None:
        self.t.put_item(Item={"PK": _u(uid), "SK": "LEARN", "model": model, "updated_at": ts(utcnow())})

    def get_domain_votes(self, site: str) -> dict[str, int]:
        """How many users currently file this site under each category (anonymous counts)."""
        item = self.t.get_item(Key={"PK": f"SITE#{site}", "SK": "VOTES"}).get("Item") or {}
        return {k[2:]: int(v) for k, v in item.items() if k.startswith("c:") and int(v) > 0}

    def add_domain_vote(self, site: str, category: str, delta: int = 1) -> None:
        self.t.update_item(Key={"PK": f"SITE#{site}", "SK": "VOTES"}, UpdateExpression="ADD #c :d",
                           ExpressionAttributeNames={"#c": f"c:{category}"},
                           ExpressionAttributeValues={":d": delta})

    # ------------------------------------------------------------ rate limiting

    def incr_counter(self, key: str, window: int) -> int:
        now = time.time()
        bucket = int(now // window)
        r = self.t.update_item(
            Key={"PK": f"RL#{key}#{bucket}", "SK": "RL"},
            UpdateExpression="ADD n :one SET #ttl = if_not_exists(#ttl, :exp)",
            ExpressionAttributeNames={"#ttl": "ttl"},
            ExpressionAttributeValues={":one": 1, ":exp": (bucket + 1) * window + 60},
            ReturnValues="UPDATED_NEW")
        return int(r["Attributes"]["n"])


_store: Store | None = None


def get_store() -> Store:
    global _store
    if _store is None:
        _store = Store()
    return _store


def set_store(s: Store | None) -> None:
    global _store
    _store = s
