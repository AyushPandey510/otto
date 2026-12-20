"""AWS Lambda entry points (see template.yaml).

- api:    API Gateway HTTP API -> FastAPI (via Mangum)
- worker: SQS batch -> process_page for each message (partial batch failures reported)
- sweep:  EventBridge schedule -> re-send queued pages whose message was lost or whose worker died
"""
from __future__ import annotations

import json
import logging
import os

from .logging_setup import setup_logging

setup_logging()
log = logging.getLogger("linkvault.lambda")


def _load_secrets() -> None:
    """Read the Anthropic API key from Secrets Manager once per cold start (not from plain env vars)."""
    arn = os.getenv("ANTHROPIC_SECRET_ARN")
    if not arn or os.getenv("ANTHROPIC_API_KEY"):
        return
    import boto3

    value = boto3.client("secretsmanager").get_secret_value(SecretId=arn)["SecretString"]
    try:  # either the raw key or {"ANTHROPIC_API_KEY": "..."}
        value = json.loads(value).get("ANTHROPIC_API_KEY", value)
    except (ValueError, AttributeError):
        pass
    os.environ["ANTHROPIC_API_KEY"] = value.strip()


_load_secrets()

_api = None


def api(event, context):
    global _api
    if _api is None:
        from mangum import Mangum

        from .api import create_app
        _api = Mangum(create_app(), lifespan="off")
    return _api(event, context)


def worker(event, context):
    from .pipeline import Busy, SqsQueue, process_page

    queue = SqsQueue()
    failures = []
    for record in event.get("Records", []):
        try:
            key = json.loads(record["body"])["page"]
            status = process_page(key, queue=queue)
            log.info("page %s -> %s", key[:12], status)
        except Busy:
            failures.append({"itemIdentifier": record["messageId"]})  # SQS redelivers later
        except Exception:  # noqa: BLE001 - other messages in the batch still count
            log.exception("job failed")
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}


def sweep(event, context):
    from .pipeline import SqsQueue
    from .pipeline import sweep as run_sweep

    n = run_sweep(SqsQueue())
    log.info("sweep re-sent %s pages", n)
    return {"resent": n}
