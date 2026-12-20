"""Lambda entry points: API Gateway HTTP API event -> FastAPI, SQS batch -> worker, sweeper."""
import json

import boto3

from linkvault import classifier as clf_mod
from linkvault import lambda_handlers, pipeline
from linkvault.classifier import HeuristicClassifier
from linkvault.store import get_store
from linkvault.urls import url_hash

from .conftest import fake_fetch

MS = "https://martinfowler.com/articles/microservices.html"


def http_event(method, path, body=None, token=None, ip="198.51.100.7"):
    headers = {"content-type": "application/json", "user-agent": "pytest"}
    if token:
        headers["authorization"] = f"Bearer {token}"
    return {
        "version": "2.0", "routeKey": "$default", "rawPath": path, "rawQueryString": "",
        "headers": headers, "isBase64Encoded": False, "body": json.dumps(body) if body is not None else None,
        "requestContext": {"http": {"method": method, "path": path, "sourceIp": ip, "protocol": "HTTP/1.1",
                                    "userAgent": "pytest"},
                           "requestId": "r1", "stage": "$default", "domainName": "api.example.com",
                           "accountId": "1", "apiId": "a", "domainPrefix": "api", "time": "", "timeEpoch": 0},
    }


def test_api_and_worker_over_sqs(store, monkeypatch):
    sqs = boto3.client("sqs")
    url = sqs.create_queue(QueueName="lv-jobs")["QueueUrl"]
    object.__setattr__(pipeline.settings, "queue", "sqs")
    object.__setattr__(pipeline.settings, "queue_url", url)
    monkeypatch.setattr(lambda_handlers, "_api", None)
    monkeypatch.setattr(pipeline, "fetch_page", fake_fetch)
    monkeypatch.setattr(clf_mod, "_cached", HeuristicClassifier())
    try:
        r = lambda_handlers.api(http_event("POST", "/api/auth/signup",
                                           {"email": "l@example.com", "password": "correct-horse"}), None)
        assert r["statusCode"] == 201, r
        token = json.loads(r["body"])["token"]
        r = lambda_handlers.api(http_event("POST", "/api/links", {"url": MS}, token), None)
        assert r["statusCode"] == 201 and json.loads(r["body"])["status"] == "pending"

        msgs = sqs.receive_message(QueueUrl=url, MaxNumberOfMessages=10)["Messages"]
        assert [json.loads(m["Body"]) for m in msgs] == [{"page": url_hash(MS)}]
        records = [{"messageId": m["MessageId"], "body": m["Body"]} for m in msgs]
        records.append({"messageId": "bad", "body": "not json"})
        out = lambda_handlers.worker({"Records": records}, None)
        assert out == {"batchItemFailures": [{"itemIdentifier": "bad"}]}
        assert get_store().get_page(url_hash(MS)).status == "ready"
        # duplicate delivery of a finished job is a no-op
        assert lambda_handlers.worker({"Records": records[:1]}, None) == {"batchItemFailures": []}
        assert lambda_handlers.sweep({}, None) == {"resent": 0}

        r = lambda_handlers.api(http_event("GET", "/api/links", token=token), None)
        assert json.loads(r["body"])["items"][0]["category"] == "Technology & Engineering"
        assert r["headers"]["x-content-type-options"] == "nosniff"
    finally:
        object.__setattr__(pipeline.settings, "queue", "inline")
        object.__setattr__(pipeline.settings, "queue_url", None)


def test_secret_loaded_from_secrets_manager(store, monkeypatch):
    sm = boto3.client("secretsmanager")
    arn = sm.create_secret(Name="lv/anthropic", SecretString='{"ANTHROPIC_API_KEY": "sk-ant-xyz"}')["ARN"]
    monkeypatch.setenv("ANTHROPIC_SECRET_ARN", arn)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    lambda_handlers._load_secrets()
    import os
    assert os.environ["ANTHROPIC_API_KEY"] == "sk-ant-xyz"
    monkeypatch.delenv("ANTHROPIC_API_KEY")
