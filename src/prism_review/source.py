"""Pull request sources. Host adapters implement PullRequestSource; only a local fixture exists."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from .schema import CHECK_STATUSES, Check

MAX_BYTES = 5_000_000
_SHA = re.compile(r"[0-9a-f]{40}(?:[0-9a-f]{24})?")


class SourceError(ValueError):
    """The pull request input is missing or invalid."""


@dataclass(frozen=True)
class PullRequest:
    base_sha: str
    head_sha: str
    title: str
    body: str | None
    diff: str
    checks: list[Check]
    changed_files: list[str] | None  # host's own list, used to detect a truncated diff


class PullRequestSource(Protocol):
    def load(self) -> PullRequest: ...


def read_limited(path: Path) -> str:
    try:
        with path.open("rb") as fh:
            data = fh.read(MAX_BYTES + 1)
    except OSError as e:
        raise SourceError(f"Cannot read {path}: {e.strerror}") from e
    if len(data) > MAX_BYTES:
        raise SourceError(f"{path} is larger than the {MAX_BYTES} byte limit")
    return data.decode("utf-8", "replace")


class FixtureSource:
    """A directory holding pr.json (metadata) and change.diff (git unified diff)."""

    def __init__(self, directory: Path):
        self.directory = directory

    def load(self) -> PullRequest:
        try:
            meta = json.loads(read_limited(self.directory / "pr.json"))
        except (json.JSONDecodeError, RecursionError) as e:
            raise SourceError(f"pr.json is not valid JSON: {e}") from e
        if not isinstance(meta, dict):
            raise SourceError("pr.json must contain an object")
        body, changed = meta.get("body"), meta.get("changed_files")
        if body is not None and not isinstance(body, str):
            raise SourceError("body must be a string or null")
        if changed is not None and not (
            isinstance(changed, list) and all(isinstance(p, str) for p in changed)
        ):
            raise SourceError("changed_files must be a list of paths")
        title = meta.get("title")
        if not isinstance(title, str) or not title.strip():
            raise SourceError("title must be a non-empty string")
        return PullRequest(
            base_sha=_sha(meta, "base_sha"),
            head_sha=_sha(meta, "head_sha"),
            title=title,
            body=body,
            diff=read_limited(self.directory / "change.diff"),
            checks=_checks(meta.get("checks", [])),
            changed_files=changed,
        )


def _sha(meta: dict[str, Any], key: str) -> str:
    value = meta.get(key)
    if not isinstance(value, str) or not _SHA.fullmatch(value):
        raise SourceError(f"{key} must be a full lowercase commit SHA")
    return value


def _checks(raw: Any) -> list[Check]:
    if not isinstance(raw, list):
        raise SourceError("checks must be a list")
    out = []
    for c in raw:
        if not isinstance(c, dict) or not isinstance(c.get("name"), str):
            raise SourceError("each check needs a name")
        if c.get("status") not in CHECK_STATUSES:
            raise SourceError(f"check status must be one of {', '.join(CHECK_STATUSES)}")
        sha = c.get("sha")
        if sha is not None and not isinstance(sha, str):
            raise SourceError("check sha must be a string or null")
        out.append(Check(c["name"], c["status"], sha))
    return out
