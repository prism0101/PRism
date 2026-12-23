"""Best-effort secret detection and redaction, run before anything else sees the diff."""

from __future__ import annotations

import re

from .diff import DiffFile, Line

REDACTED = "[REDACTED]"
_KEY_BEGIN = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")
_KEY_END = re.compile(r"-----END [A-Z ]*PRIVATE KEY-----")
_TOKENS = re.compile(
    r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b"
)
_ASSIGNED = re.compile(
    r"""((?:password|passwd|secret|token|api_?key|access_?key)[\w-]*["']?\s*(?:[:=]|=>|:=)\s*)"""
    r"""(?:"[^"]{8,}"|'[^']{8,}')""",
    re.I,
)


def redact(text: str) -> tuple[str, str | None]:
    """Return (redacted text, confidence of the strongest match or None)."""
    confidence = None
    out, n = _ASSIGNED.subn(lambda m: f'{m[1]}"{REDACTED}"', text)
    if n:
        confidence = "medium"
    out, n = _TOKENS.subn(REDACTED, out)
    if n:
        confidence = "high"
    if _KEY_BEGIN.search(out):
        out, confidence = _redact_keys(out), "high"
    return out, confidence


def _redact_keys(text: str) -> str:
    # An unterminated key is redacted to the end of the text.
    return re.sub(
        r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)",
        REDACTED,
        text,
        flags=re.S,
    )


def redact_files(files: list[DiffFile]) -> list[tuple[DiffFile, Line, str]]:
    """Redact in place. Returns added lines that held a likely secret, with confidence."""
    hits = []
    for f in files:
        f.sections = [redact(s)[0] for s in f.sections]
        in_key = {"+": False, "-": False}
        for line in f.lines:
            sides = "+-" if line.kind == " " else line.kind
            if any(in_key[s] for s in sides):
                ends = bool(_KEY_END.search(line.text))
                line.text = REDACTED
                for s in sides:
                    in_key[s] = in_key[s] and not ends
                continue
            begins = bool(_KEY_BEGIN.search(line.text)) and not _KEY_END.search(line.text)
            line.text, confidence = redact(line.text)
            if begins:
                for s in sides:
                    in_key[s] = True
            if confidence and line.kind == "+":
                hits.append((f, line, confidence))
    return hits
