"""Local-dev robustness: startup waits for DynamoDB Local and never routes it through a proxy."""
import os

import pytest
from botocore.exceptions import ConnectionClosedError

from linkvault import store as store_mod
from linkvault.store import Store


def test_ensure_table_waits_for_dynamodb_local(store, monkeypatch):
    real = store.client.list_tables
    calls = {"n": 0}

    def flaky():
        calls["n"] += 1
        if calls["n"] < 3:  # what Docker does while DynamoDB Local is still starting
            raise ConnectionClosedError(endpoint_url="http://localhost:8001/")
        return real()

    monkeypatch.setattr(store.client, "list_tables", flaky)
    monkeypatch.setattr(store_mod.time, "sleep", lambda s: None)
    store.ensure_table(wait_seconds=30)  # table already exists: no error, no re-create
    assert calls["n"] == 3


def test_ensure_table_gives_a_clear_error(store, monkeypatch):
    def down():
        raise ConnectionClosedError(endpoint_url="http://localhost:8001/")

    monkeypatch.setattr(store.client, "list_tables", down)
    monkeypatch.setattr(store_mod.time, "sleep", lambda s: None)
    with pytest.raises(RuntimeError, match="docker compose up -d dynamodb"):
        store.ensure_table(wait_seconds=0)


def test_ensure_table_creates_missing_table(store):
    other = Store(table_name="linkvault-other", resource=store.ddb)
    other.ensure_table(wait_seconds=1)
    assert "linkvault-other" in store.client.list_tables()["TableNames"]


def test_local_endpoint_bypasses_proxy(monkeypatch):
    monkeypatch.setenv("NO_PROXY", "example.com")
    monkeypatch.setenv("no_proxy", "")
    store_mod._bypass_proxy_for("http://localhost:8002")
    assert os.environ["NO_PROXY"] == "example.com,localhost"
    assert os.environ["no_proxy"] == "localhost"
    store_mod._bypass_proxy_for("https://dynamodb.ap-south-1.amazonaws.com")
    assert "amazonaws" not in os.environ["NO_PROXY"]
