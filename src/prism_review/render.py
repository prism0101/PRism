"""Markdown output. All PR and model text is untrusted and neutralized here."""

from __future__ import annotations

import re
import unicodedata

from .schema import CHANGES, INVESTIGATE, NO_BLOCKING, Review

_STATUS = {
    NO_BLOCKING: "No blocking concerns found in the reviewed scope",
    INVESTIGATE: "Needs investigation",
    CHANGES: "Changes recommended",
}
_BIDI = set("\u200e\u200f\u061c\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
MAX_INTENT = 600
MAX_QUOTE = 300
_COMPLETE = {True: "no known gaps", False: "**no**", None: "not verified"}


def _visible(value: str) -> str:
    """One line, with control and text-reordering characters made visible."""
    value = " ".join(value.split())
    return "".join(
        f"(U+{ord(c):04X})" if c in _BIDI or unicodedata.category(c) == "Cc" else c for c in value
    )


def text(value: str) -> str:
    """Escape markup and HTML, and break mentions and autolinks."""
    value = re.sub(r"([\\`*_\[\]<>|#~!&])", r"\\\1", _visible(value))
    return value.replace("@", "@\u200b").replace("://", ":\u200b//").replace("www.", "www\u200b.")


def code(value: str) -> str:
    value = _visible(value)
    fence = "`" * (max((len(m) for m in re.findall(r"`+", value)), default=0) + 1)
    pad = " " if value.startswith("`") or value.endswith("`") else ""
    return f"{fence}{pad}{value}{pad}{fence}" if value else "(blank line)"


def _bullets(items: list[str], empty: str) -> list[str]:
    return [f"- {text(i)}" for i in items] or [empty]


def to_markdown(r: Review, learn: bool = False) -> str:
    rec = r.recommendation
    out = [
        f"# PRism review: {text(r.title)}", "",
        f"**Advisory: {_STATUS[rec.status]}.** The merge decision is yours.", "",
        *_bullets(rec.reasons, ""), "",
        f"Reviewed {code(r.base_sha[:12])} → {code(r.head_sha[:12])}. "
        f"Diff complete: {_COMPLETE[r.diff_complete]}.", "",
        "## Summary", "",
        f"- **Size:** {len(r.files)} file(s), +{sum(f.added for f in r.files)} "
        f"−{sum(f.removed for f in r.files)}",
    ]
    if r.stated_intent:
        intent = r.stated_intent
        intent = intent[:MAX_INTENT] + "…" if len(intent) > MAX_INTENT else intent
        out.append(f"- **Author's stated intent (not verified):** {text(intent)}")
    else:
        out.append("- **Author's stated intent:** unknown, no description given")
    if r.inferred_summary:
        out.append(f"- **Model's inferred summary (not verified):** {text(r.inferred_summary)}")

    out += ["", "## Walkthrough", ""]
    for f in r.files:
        moved = f" (from {code(f.old_path)})" if f.old_path else ""
        out.append(f"- {code(f.path)}{moved}: {f.status} {f.kind} file, +{f.added} −{f.removed}")
        if f.sections:
            out.append("  - In: " + ", ".join(code(s) for s in f.sections[:5]))
        if f.explanation:
            out.append(f"  - Inferred: {text(f.explanation)}")

    out += ["", "## Findings", ""]
    if not r.findings:
        out.append("None. This is not a guarantee of quality.")
    for x in r.findings:
        e = x.evidence
        quote = e.quote[:MAX_QUOTE] + "…" if len(e.quote) > MAX_QUOTE else e.quote
        out += [
            f"### {text(x.title)}", "",
            f"{x.severity} severity, {x.confidence} confidence, {text(x.category)}. "
            f"{code(x.id)} from {code(x.source)}", "",
            f"- **Evidence:** {code(f'{e.path}:{e.line}')} at {code(e.sha[:12])}: {code(quote)}",
            f"- **Failure scenario:** {text(x.failure_scenario)}",
            f"- **Impact:** {text(x.impact)}",
            f"- **Suggested next step:** {text(x.suggestion)}", "",
        ]

    out += ["", "## Reliability", "", *_bullets(r.reliability, "No path-based considerations. Blast radius was not assessed.")]
    out += ["", "## Verification", ""]
    for c in r.checks:
        where = "reviewed head" if c.sha == r.head_sha else "**not the reviewed head**"
        out.append(f"- {text(c.name)}: {c.status.replace('_', ' ')} ({where})")
    out += [f"- Gap: {text(g)}" for g in r.verification_gaps]
    if learn:
        out += ["", "## Learning", "", *_bullets(r.learning, "No learning notes for this change.")]
    out += ["", "## Limitations", "", *_bullets(r.limitations, "")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)) + "\n"
