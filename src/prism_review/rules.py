"""Small deterministic rules. Each matches diff text only and says what it cannot know."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import PurePosixPath

from .diff import DiffFile, Line


@dataclass(frozen=True)
class Rule:
    name: str
    category: str
    severity: str
    title: str
    scenario: str
    impact: str
    suggestion: str
    learning: str


@dataclass(frozen=True)
class Match:
    rule: Rule
    file: DiffFile
    line: Line
    confidence: str
    severity: str


SECRET = Rule(
    "secret-in-diff", "security", "high", "Possible credential added to source",
    "If this is a live credential, anyone who can read the repository or its history can use it.",
    "Unauthorized access until the credential is revoked; deleting the line does not remove it from history.",
    "Confirm whether it is real. If so, revoke it first, then load it from a secret store.",
    "Git keeps every committed version, so rotation, not deletion, is what ends a credential leak.",
)
TLS = Rule(
    "tls-verification-disabled", "security", "high", "TLS certificate verification disabled",
    "If an attacker or misrouted proxy sits on the network path, the client accepts its certificate.",
    "Requests, including credentials, can be read or altered without an error.",
    "Keep verification on and trust the private CA explicitly if one is in use.",
    "TLS encrypts traffic either way; certificate verification is what proves who is on the other end.",
)
DESTRUCTIVE_SQL = Rule(
    "destructive-sql", "data-integrity", "high", "Destructive schema change",
    "If running instances still use this object during a rolling deploy, their queries fail; "
    "reverting the code does not restore the data.",
    "Possible errors during rollout and permanent data loss without a backup.",
    "Confirm nothing reads it, take a backup, and ship the drop in a release after the code change.",
    "Expand/contract migrations add the new shape, move readers and writers, then drop the old shape "
    "later, so each step can be rolled back.",
)

_TLS = re.compile(
    r"\bverify\s*=\s*False\b|\bInsecureSkipVerify\s*:\s*true\b|\brejectUnauthorized\s*:\s*false\b"
    r"|\bNODE_TLS_REJECT_UNAUTHORIZED\b\W*0|\binsecure-skip-tls-verify\b(?!\s*[=:]\s*false)"
)
_SQL = re.compile(r"\b(?:DROP\s+(?:TABLE|COLUMN|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b", re.I)
_COMMENT = ("#", "//", "--", "*", "/*")

_DEPENDENCY = {
    "package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "go.mod", "go.sum",
    "pyproject.toml", "poetry.lock", "uv.lock", "cargo.toml", "cargo.lock", "pom.xml", "gemfile",
    "gemfile.lock", "requirements.txt",
}
_DOC = {".md", ".rst", ".txt", ".adoc"}
_CONFIG = {".json", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".lock"}
_IAC = {".tf", ".tfvars", ".hcl"}

RELIABILITY = {
    "migration": "If this migration runs before or after the code that depends on it, old and new "
    "versions may disagree on the schema. Check ordering, lock time and a rollback path.",
    "ci": "CI or workflow changes can weaken the checks that gate later changes. "
    "Confirm required jobs still run.",
    "infrastructure": "Infrastructure changes may replace resources rather than update them. "
    "Review the plan output before applying.",
    "dependency": "Dependency changes can alter behavior outside this diff. "
    "Check release notes and lockfile consistency.",
}


def classify(path: str) -> str:
    """Heuristic file kind, from the path alone."""
    p = PurePosixPath(path.lower())
    parts, name = set(p.parts[:-1]), p.name
    if parts & {"example", "examples", "fixture", "fixtures", "testdata"} or p.suffix in {".diff", ".patch"}:
        return "example"
    if parts & {"test", "tests", "__tests__", "spec", "specs"} or re.search(
        r"^test_|_test\.|\.test\.|\.spec\.|_spec\.", name
    ):
        return "test"
    if parts & {"migration", "migrations"}:
        return "migration"
    if ".github" in parts and "workflows" in parts or name in {".gitlab-ci.yml", "jenkinsfile"}:
        return "ci"
    if name in _DEPENDENCY or re.fullmatch(r"requirements[\w.-]*\.txt", name):
        return "dependency"
    if p.suffix in _IAC or parts & {"terraform", "k8s", "kubernetes", "helm", "charts"}:
        return "infrastructure"
    if p.suffix in _DOC:
        return "docs"
    return "config" if p.suffix in _CONFIG else "source"


def run_rules(files: list[DiffFile]) -> list[Match]:
    out = []
    for f in files:
        kind = classify(f.path)
        for line in f.added:
            if line.text.strip().startswith(_COMMENT) or kind == "docs":
                continue
            # Test and example code rarely runs in production: report it, but do not block on it.
            demo = kind in ("test", "example")
            confidence = "medium" if demo else "high"
            if _TLS.search(line.text):
                out.append(Match(TLS, f, line, confidence, "low" if demo else TLS.severity))
            if _SQL.search(line.text) and (kind == "migration" or f.path.lower().endswith(".sql")):
                out.append(Match(DESTRUCTIVE_SQL, f, line, confidence, "low" if demo else DESTRUCTIVE_SQL.severity))
    return out
