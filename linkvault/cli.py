"""Operator commands.

    python -m linkvault.cli create-table            # create the DynamoDB table (DynamoDB Local / dev)
    python -m linkvault.cli classify URL [URL ...]  # fetch + classify live, print JSON (no database)
"""
from __future__ import annotations

import argparse
import json
import sys
import time

from .classifier import ClassifierError, get_classifier
from .fetcher import fetch_page
from .logging_setup import setup_logging


def cmd_classify(urls: list[str]) -> int:
    clf = get_classifier()
    print(f"# classifier: {type(clf).__name__}", file=sys.stderr)
    rc = 0
    for url in urls:
        t0 = time.perf_counter()
        page = fetch_page(url)
        t1 = time.perf_counter()
        out = {"url": url, "final_url": page.final_url, "title": page.title, "extraction": page.extraction,
               "paywalled": page.paywalled, "fetch_error": page.fetch_error, "text_chars": len(page.text),
               "fetch_s": round(t1 - t0, 2)}
        try:
            r = clf.classify(page)
            out.update(r.insight.model_dump(), model=r.classifier, input_tokens=r.input_tokens,
                       output_tokens=r.output_tokens, classify_s=round(time.perf_counter() - t1, 2))
        except ClassifierError as e:
            out["error"] = str(e)
            rc = 1
        print(json.dumps(out, ensure_ascii=False))
    return rc


def main(argv: list[str] | None = None) -> int:
    setup_logging()
    ap = argparse.ArgumentParser(prog="linkvault")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("create-table")
    c = sub.add_parser("classify")
    c.add_argument("urls", nargs="+")

    args = ap.parse_args(argv)
    if args.cmd == "create-table":
        from .store import get_store
        st = get_store()
        st.create_table()
        print(f"created table {st.table_name}")
        return 0
    if args.cmd == "classify":
        return cmd_classify(args.urls)
    return 2


if __name__ == "__main__":
    sys.exit(main())
