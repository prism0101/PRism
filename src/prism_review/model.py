"""Model boundary. Output is untrusted: it is kept only where it matches the reviewed diff.

A provider adapter implements ReviewModel. The response is a JSON object:
  {"head_sha": str, "summary": str?, "walkthrough": [{"path", "explanation"}]?,
   "findings": [{"path", "line", "quote", "category", "severity", "confidence",
                 "title", "failure_scenario", "impact", "suggestion"}]?}
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from .diff import DiffFile
from .schema import CONFIDENCES, SEVERITIES
from .secrets import redact
from .source import read_limited

MAX_FINDINGS = 20
MAX_TEXT = 1000
_TEXT_FIELDS = ("category", "title", "failure_scenario", "impact", "suggestion")


@dataclass(frozen=True)
class ModelRequest:
    """Everything a model may see. The text is already redacted (best effort)."""

    base_sha: str
    head_sha: str
    title: str
    body: str | None
    files: list[DiffFile]


class ReviewModel(Protocol):
    name: str

    def analyze(self, request: ModelRequest) -> str:
        """Return the JSON response text. Implementations must bound time, cost and retries."""
        ...


class RecordedModel:
    """Replays a saved response, for offline tests and demos. Calls no provider."""

    name = "recorded"

    def __init__(self, path: Path):
        self.path = path

    def analyze(self, request: ModelRequest) -> str:
        return read_limited(self.path)


@dataclass
class ModelResult:
    summary: str | None = None
    walkthrough: dict[str, str] = field(default_factory=dict)
    findings: list[dict[str, Any]] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


def _clean(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    return redact(value.strip())[0][:MAX_TEXT]


def run_model(model: ReviewModel, request: ModelRequest) -> ModelResult:
    result = ModelResult()
    try:
        data = json.loads(model.analyze(request))
    except Exception as e:  # provider boundary: any failure degrades to a partial review
        result.problems.append(f"Model analysis unavailable ({type(e).__name__}); deterministic results only.")
        return result
    if not isinstance(data, dict):
        result.problems.append("Model response was not a JSON object and was discarded.")
        return result
    if data.get("head_sha") != request.head_sha:
        result.problems.append("Model response was for a different head SHA and was discarded.")
        return result

    result.summary = _clean(data.get("summary"))
    paths = {f.path for f in request.files}
    walkthrough = data.get("walkthrough")
    for item in walkthrough if isinstance(walkthrough, list) else []:
        if isinstance(item, dict) and isinstance(item.get("path"), str) and item["path"] in paths:
            if text := _clean(item.get("explanation")):
                result.walkthrough[item["path"]] = text

    head_lines = {(f.path, x.new): x.text for f in request.files for x in f.lines if x.new is not None}
    raw = data.get("findings")
    raw = raw if isinstance(raw, list) else []
    rejected = 0
    for item in raw[:MAX_FINDINGS]:
        finding = _validate(item, head_lines)
        if finding:
            result.findings.append(finding)
        else:
            rejected += 1
    if rejected:
        result.problems.append(
            f"{rejected} model finding(s) discarded: malformed, or the cited line and quote do not match the diff."
        )
    if len(raw) > MAX_FINDINGS:
        result.problems.append(f"Only the first {MAX_FINDINGS} model findings were considered.")
    return result


def _validate(item: Any, head_lines: dict[tuple[str, int | None], str]) -> dict[str, Any] | None:
    if not isinstance(item, dict):
        return None
    path, line, quote = item.get("path"), item.get("line"), item.get("quote")
    if not isinstance(path, str) or type(line) is not int or not isinstance(quote, str):
        return None
    actual = head_lines.get((path, line))
    if actual is None or not quote.strip() or quote.strip() != actual.strip():
        return None
    if item.get("severity") not in SEVERITIES or item.get("confidence") not in CONFIDENCES:
        return None
    text = {k: _clean(item.get(k)) for k in _TEXT_FIELDS}
    if not all(text.values()):
        return None
    return {**text, "path": path, "line": line, "quote": actual,
            "severity": item["severity"], "confidence": item["confidence"]}
