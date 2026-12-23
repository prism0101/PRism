"""Best-effort secret detection and redaction, run before anything else sees the diff."""

from __future__ import annotations

import re

from .diff import DiffFile, Line

REDACTED = "[REDACTED]"
_KEY_BEGIN = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")
_KEY_END = re.compile(r"-----END [A-Z ]*PRIVATE KEY-----")
# Lines that can be PEM content, allowing for quoting or comment markers around them.
# Anything else ends the key, so a stray BEGIN marker cannot hide later code from the rules.
_KEY_BODY = re.compile(
    r"""[\s"'`+,;#>|-]*(?:[A-Za-z0-9+/]*={0,2}|(?:Proc-Type|DEK-Info):.*)(?:\\n)?[\s"'`+,;)\\]*"""
)
_TOKENS = re.compile(
    r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b"
)
_ASSIGNED = re.compile(
    r"""((?:password|passwd|secret|token|api_?key|access_?key)[\w-]{0,40}["']?\s{0,20}(?:=>|:=|[:=])\s{0,20})"""
    r"""(?:"[^"]{8,}"|'[^']{8,}')""",
    re.I,
)
# Config files often leave values unquoted. References such as ${VAR} are not secrets.
_UNQUOTED = re.compile(
    r"""^(\s*(?:export\s+|-\s+)?[\w.-]{0,60}(?:password|passwd|secret|token|api_?key|access_?key)"""
    r"""\s*[:=]\s*)(?![$<{!&*"'\[|])\S{8,}""",
    re.I,
)
_CONFIG_NAME = re.compile(r"(?:^|/)\.env[^/]*$|\.(?:env|ya?ml|properties|ini|cfg|conf)$", re.I)


def redact(text: str, config: bool = False) -> tuple[str, str | None]:
    """Return (redacted text, confidence of the strongest match or None)."""
    confidence = None
    out, n = _ASSIGNED.subn(lambda m: f'{m[1]}"{REDACTED}"', text)
    if config:
        out, unquoted = _UNQUOTED.subn(lambda m: m[1] + REDACTED, out)
        n += unquoted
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
        config = bool(_CONFIG_NAME.search(f.path))
        for line in f.lines:
            sides = "+-" if line.kind == " " else line.kind
            ends = bool(_KEY_END.search(line.text))
            if any(in_key[s] for s in sides) and (ends or _KEY_BODY.fullmatch(line.text)):
                line.text = REDACTED
                for s in sides:
                    in_key[s] = in_key[s] and not ends
                continue
            for s in sides:
                in_key[s] = False
            begins = bool(_KEY_BEGIN.search(line.text)) and not _KEY_END.search(line.text)
            line.text, confidence = redact(line.text, config)
            if begins:
                for s in sides:
                    in_key[s] = True
            if confidence and line.kind == "+":
                hits.append((f, line, confidence))
    return hits
