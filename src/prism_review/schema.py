"""Typed, versioned review output. Bump SCHEMA_VERSION on any shape change."""

from __future__ import annotations

import hashlib
from dataclasses import asdict, dataclass, field
from typing import Any

SCHEMA_VERSION = "0.1"

SEVERITIES = ("critical", "high", "medium", "low", "info")
CONFIDENCES = ("high", "medium", "low")
CHECK_STATUSES = ("passed", "failed", "unavailable", "not_run")

NO_BLOCKING = "no_blocking_concerns_in_reviewed_scope"
INVESTIGATE = "needs_investigation"
CHANGES = "changes_recommended"


@dataclass(frozen=True)
class Evidence:
    """One line of the reviewed diff. side is "head" (added/context) or "base" (removed)."""

    path: str
    line: int
    side: str
    sha: str
    quote: str


@dataclass(frozen=True)
class Finding:
    id: str
    source: str  # "rule:<name>" or "model:<name>"
    category: str
    severity: str
    confidence: str
    title: str
    evidence: Evidence
    failure_scenario: str
    impact: str
    suggestion: str


@dataclass(frozen=True)
class Check:
    name: str
    status: str
    sha: str | None


@dataclass(frozen=True)
class FileChange:
    path: str
    old_path: str | None
    status: str
    kind: str
    added: int
    removed: int
    sections: list[str]
    explanation: str | None = None  # model inference, never author intent


@dataclass(frozen=True)
class Recommendation:
    status: str
    reasons: list[str]
    advisory: bool = True


@dataclass(frozen=True)
class Review:
    base_sha: str
    head_sha: str
    title: str
    stated_intent: str | None
    diff_complete: bool | None  # None: no changed-file list to check against
    files: list[FileChange]
    findings: list[Finding]
    learning: list[str]
    reliability: list[str]
    checks: list[Check]
    verification_gaps: list[str]
    limitations: list[str]
    recommendation: Recommendation
    inferred_summary: str | None = None
    schema_version: str = field(default=SCHEMA_VERSION)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def finding_id(source: str, category: str, path: str, quote: str, occurrence: int) -> str:
    """Stable while the flagged line is unchanged, even if it moves within the file.

    Line numbers, SHAs and model wording are excluded because they vary between runs.
    """
    key = "\0".join((source, category, path, " ".join(quote.split()), str(occurrence)))
    return "PR-" + hashlib.sha256(key.encode()).hexdigest()[:12]
