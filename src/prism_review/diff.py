"""Deterministic git unified-diff parser. Malformed or truncated input yields warnings."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$")
_ESCAPES = {"n": 10, "t": 9, "r": 13, "a": 7, "b": 8, "f": 12, "v": 11, '"': 34, "\\": 92}


@dataclass
class Line:
    kind: str  # "+", "-" or " "
    text: str
    old: int | None
    new: int | None


@dataclass
class DiffFile:
    old_path: str | None = None
    new_path: str | None = None
    status: str = "modified"
    binary: bool = False
    sections: list[str] = field(default_factory=list)
    lines: list[Line] = field(default_factory=list)

    @property
    def path(self) -> str:
        return self.new_path or self.old_path or "(unknown path)"

    @property
    def added(self) -> list[Line]:
        return [x for x in self.lines if x.kind == "+"]

    @property
    def removed(self) -> list[Line]:
        return [x for x in self.lines if x.kind == "-"]


@dataclass
class ParsedDiff:
    files: list[DiffFile]
    warnings: list[str]


def _unquote(raw: str) -> str:
    """Decode git's C-style quoting, used for non-ASCII and special characters."""
    if not (len(raw) >= 2 and raw[0] == raw[-1] == '"'):
        return raw
    out = bytearray()
    for m in re.finditer(r"\\([0-7]{3})|\\(.)|([^\\]+)", raw[1:-1], re.S):
        if m[1]:
            out.append(int(m[1], 8) & 0xFF)
        elif m[2]:
            out += bytes([_ESCAPES[m[2]]]) if m[2] in _ESCAPES else m[2].encode()
        else:
            out += m[3].encode()
    return out.decode("utf-8", "replace")


def _side_path(raw: str) -> str | None:
    path = _unquote(raw.rstrip("\r").removesuffix("\t"))
    if path == "/dev/null":
        return None
    return path[2:] if path[:2] in ("a/", "b/") else path


def _header_paths(rest: str) -> tuple[str | None, str | None]:
    """Paths from 'diff --git'. Ambiguous names are left for later header lines."""
    if rest.startswith('"'):
        m = re.fullmatch(r'("(?:\\.|[^"\\])*") (.+)', rest)
        return (_side_path(m[1]), _side_path(m[2])) if m else (None, None)
    half = len(rest) // 2
    old, new = rest[:half], rest[half + 1 :]
    if rest[half : half + 1] == " " and old[:2] == "a/" and new[:2] == "b/" and old[2:] == new[2:]:
        return old[2:], new[2:]
    return None, None


def parse_diff(text: str) -> ParsedDiff:
    files: list[DiffFile] = []
    warnings: list[str] = []
    current: DiffFile | None = None
    # Not splitlines(): that also breaks on form feeds and U+2028 inside source lines.
    rows = text.split("\n")
    if rows and rows[-1] == "":
        rows.pop()
    i = 0
    while i < len(rows):
        row = rows[i]
        i += 1
        if row.startswith("diff --git "):
            old, new = _header_paths(row[11:].rstrip("\r"))
            current = DiffFile(old, new)
            files.append(current)
        elif row.startswith("--- ") and i < len(rows) and rows[i].startswith("+++ "):
            if current is None or current.lines:  # plain unified diff without git headers
                current = DiffFile()
                files.append(current)
            current.old_path, current.new_path = _side_path(row[4:]), _side_path(rows[i][4:])
            if current.old_path is None:
                current.status = "added"
            elif current.new_path is None:
                current.status = "deleted"
            i += 1
        elif row.startswith("@@"):
            m = _HUNK.match(row.rstrip("\r"))
            if current is None or m is None:
                warnings.append(f"Malformed hunk header at diff line {i}; its content was not reviewed.")
                continue
            i = _read_hunk(rows, i, m, current, warnings)
        elif current is not None:
            _extended_header(row.rstrip("\r"), current)
        elif row.strip():
            warnings.append(f"Unrecognized content at diff line {i} was ignored.")
    if not files:
        warnings.append("No changed files could be parsed from the diff.")
    return ParsedDiff(files, warnings)


def _extended_header(row: str, f: DiffFile) -> None:
    if row.startswith("new file mode"):
        f.status, f.old_path = "added", None
    elif row.startswith("deleted file mode"):
        f.status, f.new_path = "deleted", None
    elif row.startswith("rename from "):
        f.status, f.old_path = "renamed", _unquote(row[12:])
    elif row.startswith("rename to "):
        f.status, f.new_path = "renamed", _unquote(row[10:])
    elif row.startswith("copy from "):
        f.status, f.old_path = "copied", _unquote(row[10:])
    elif row.startswith("copy to "):
        f.status, f.new_path = "copied", _unquote(row[8:])
    elif row.startswith(("Binary files ", "GIT binary patch")):
        f.binary = True


def _read_hunk(rows: list[str], i: int, m: re.Match[str], f: DiffFile, warnings: list[str]) -> int:
    """Consume exactly the line counts the header declares, so content such as
    '--- x' inside a hunk is never mistaken for a file header."""
    old, new = int(m[1]), int(m[3])
    old_left = int(m[2]) if m[2] is not None else 1
    new_left = int(m[4]) if m[4] is not None else 1
    if m[5]:
        f.sections.append(m[5])
    while (old_left > 0 or new_left > 0) and i < len(rows):
        row = rows[i]
        kind, text = (row[0], row[1:]) if row else (" ", "")  # some tools strip blank context
        if kind == "+" and new_left:
            f.lines.append(Line("+", text, None, new))
            new, new_left = new + 1, new_left - 1
        elif kind == "-" and old_left:
            f.lines.append(Line("-", text, old, None))
            old, old_left = old + 1, old_left - 1
        elif kind == " " and old_left and new_left:
            f.lines.append(Line(" ", text, old, new))
            old, new, old_left, new_left = old + 1, new + 1, old_left - 1, new_left - 1
        elif kind != "\\":
            break
        i += 1
    if old_left or new_left:
        warnings.append(f"Truncated or malformed hunk in {f.path} near diff line {i}.")
    return i
