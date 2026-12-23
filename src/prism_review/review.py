"""Assemble a Review from a pull request: parse, redact, analyze, validate, recommend."""

from __future__ import annotations

from collections import Counter

from .diff import parse_diff
from .model import ModelRequest, ModelResult, ReviewModel, run_model
from .rules import RELIABILITY, SECRET, Match, classify, run_rules
from .schema import (
    CHANGES, INVESTIGATE, NO_BLOCKING, SEVERITIES,
    Check, Evidence, FileChange, Finding, Recommendation, Review, finding_id,
)
from .secrets import redact, redact_files
from .source import PullRequest


def build_review(pr: PullRequest, model: ReviewModel | None = None) -> Review:
    parsed = parse_diff(pr.diff)
    files = parsed.files
    incomplete = list(parsed.warnings)
    if pr.changed_files is not None:
        missing = sorted(set(pr.changed_files) - {f.path for f in files})
        if missing:
            incomplete.append("Changed files absent from the diff: " + ", ".join(missing))

    # Redact before any other step so rules, models and output never see the raw value.
    # A credential in test or example files can still be live, so only confidence drops there.
    matches = [
        Match(SECRET, f, line, "medium" if classify(f.path) in ("test", "example") else conf, SECRET.severity)
        for f, line, conf in redact_files(files)
    ]
    matches += run_rules(files)
    title = redact(pr.title)[0]
    body = redact(pr.body)[0] if pr.body and pr.body.strip() else None

    result = ModelResult()
    if model:
        result = run_model(model, ModelRequest(pr.base_sha, pr.head_sha, title, body, files))

    findings = _findings(pr.head_sha, matches, result, model.name if model else "")
    changes = [
        FileChange(f.path, f.old_path if f.old_path != f.path else None, f.status, classify(f.path),
                   len(f.added), len(f.removed), list(dict.fromkeys(f.sections)),
                   result.walkthrough.get(f.path))
        for f in files
    ]
    kinds = {c.kind for c in changes}
    gaps = _gaps(pr, changes)
    limitations = incomplete + [f"Binary file not reviewed: {f.path}" for f in files if f.binary]
    limitations += result.problems
    if pr.changed_files is None:
        limitations.append("No changed-file list was supplied, so whole files missing from the diff would go unnoticed.")
    if model is None:
        limitations.append("No model was used: changes are described structurally, not explained semantically.")
    limitations.append("Only diff text was analyzed; callers, runtime behavior and repository history were not.")

    return Review(
        base_sha=pr.base_sha, head_sha=pr.head_sha, title=title, stated_intent=body,
        diff_complete=False if incomplete else None if pr.changed_files is None else True, files=changes, findings=findings,
        learning=list(dict.fromkeys(m.rule.learning for m in matches)),
        reliability=[note for kind, note in RELIABILITY.items() if kind in kinds],
        checks=pr.checks, verification_gaps=gaps, limitations=limitations,
        recommendation=_recommend(pr, findings, gaps, bool(incomplete) or any(f.binary for f in files)),
        inferred_summary=result.summary,
    )


def _findings(sha: str, matches: list[Match], result: ModelResult, model_name: str) -> list[Finding]:
    drafts = [
        dict(source=f"rule:{m.rule.name}", category=m.rule.category, severity=m.severity,
             confidence=m.confidence, title=m.rule.title, path=m.file.path, line=m.line.new,
             quote=m.line.text, failure_scenario=m.rule.scenario, impact=m.rule.impact,
             suggestion=m.rule.suggestion)
        for m in matches
    ]
    # Rules come first, so a model repeating a rule's finding is the one dropped.
    seen = {(d["path"], d["line"], d["category"]) for d in drafts}
    for d in result.findings:
        key = (d["path"], d["line"], d["category"])
        if key not in seen:
            seen.add(key)
            drafts.append({**d, "source": f"model:{model_name}"})

    out, counts = [], Counter()
    for d in sorted(drafts, key=lambda d: (d["path"], d["line"])):
        path, line, quote = d.pop("path"), d.pop("line"), d.pop("quote").strip()
        key = (d["source"], d["category"], path, quote)
        out.append(Finding(id=finding_id(*key, counts[key]),
                           evidence=Evidence(path, line, "head", sha, quote), **d))
        counts[key] += 1
    return sorted(out, key=lambda f: SEVERITIES.index(f.severity))


def _current(check: Check, head: str) -> bool:
    return check.sha == head


def _gaps(pr: PullRequest, changes: list[FileChange]) -> list[str]:
    gaps = []
    if not pr.checks:
        gaps.append("No check results were supplied, so test status is unknown.")
    for c in pr.checks:
        if not _current(c, pr.head_sha):
            gaps.append(f"Check '{c.name}' is not tied to the reviewed head SHA, so its result was not counted.")
        elif c.status in ("unavailable", "not_run"):
            gaps.append(f"Check '{c.name}' has no result ({c.status}).")
    kinds = {c.kind for c in changes if c.status != "deleted"}
    if kinds & {"source", "migration"} and "test" not in kinds:
        gaps.append("Source or migration files changed but no test file did; existing tests may still cover this.")
    gaps += [f"Test file deleted: {c.path}" for c in changes if c.kind == "test" and c.status == "deleted"]
    return gaps


def _recommend(pr: PullRequest, findings: list[Finding], gaps: list[str], unreviewed: bool) -> Recommendation:
    """Fixed policy. Model output can ask for investigation but never decide the outcome."""
    failed = [c.name for c in pr.checks if c.status == "failed" and _current(c, pr.head_sha)]
    serious = [f for f in findings if f.severity in ("critical", "high")
               and f.confidence == "high" and f.source.startswith("rule:")]
    reasons = [f"Check failed on the reviewed head: {name}" for name in failed]
    reasons += [f"{f.title} ({f.id})" for f in serious]
    status = CHANGES if reasons else NO_BLOCKING
    other = [f for f in findings if f not in serious and f.severity in ("critical", "high", "medium")]
    if other:
        reasons.append(f"{len(other)} further finding(s) of medium or higher severity need confirming")
    if unreviewed:
        reasons.append("Part of the change could not be reviewed")
    if gaps:
        reasons.append(f"{len(gaps)} verification gap(s) remain")
    if status == NO_BLOCKING and reasons:
        status = INVESTIGATE
    return Recommendation(status, reasons or ["No rule matched and supplied checks passed; this is not proof of safety"])
