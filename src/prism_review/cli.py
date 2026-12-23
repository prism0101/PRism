"""Command line: review a local PR fixture. Read-only; never posts, approves or merges."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .model import RecordedModel
from .render import to_markdown
from .review import build_review
from .source import FixtureSource, SourceError


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="prism-review", description=__doc__)
    p.add_argument("fixture", type=Path, help="directory with pr.json and change.diff")
    p.add_argument("--format", choices=("markdown", "json"), default="markdown")
    p.add_argument("--learn", action="store_true", help="add learning notes (JSON always has them)")
    p.add_argument("--model-response", type=Path, metavar="FILE", help="replay a saved model response")
    p.add_argument("--expect-head", metavar="SHA", help="fail if the fixture is for another head SHA")
    args = p.parse_args(argv)
    try:
        pr = FixtureSource(args.fixture).load()
        if args.expect_head and args.expect_head != pr.head_sha:
            raise SourceError(f"stale input: fixture head is {pr.head_sha}, expected {args.expect_head}")
    except SourceError as e:
        print(f"prism-review: {e}", file=sys.stderr)
        return 2
    review = build_review(pr, RecordedModel(args.model_response) if args.model_response else None)
    if args.format == "json":
        print(json.dumps(review.to_dict(), indent=2))
    else:
        sys.stdout.write(to_markdown(review, args.learn))
    return 0
