import json
import time
from pathlib import Path

import pytest

from prism_review import schema
from prism_review.cli import main
from prism_review.model import RecordedModel
from prism_review.render import to_markdown
from prism_review.review import build_review
from prism_review.schema import Check
from prism_review.source import FixtureSource, PullRequest, SourceError

EXAMPLE = Path(__file__).parents[1] / "examples/payment-client"
BASE, HEAD = "a" * 40, "b" * 40
TOKEN = "ghp_" + "x1" * 18


def diff(path, *added):
    return (f"diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n"
            f"@@ -1,0 +1,{len(added)} @@\n" + "".join(f"+{x}\n" for x in added))


def pr(text, **kw):
    values = dict(base_sha=BASE, head_sha=HEAD, title="T", body="B", diff=text,
                  checks=[Check("ci", "passed", HEAD)], changed_files=None)
    return PullRequest(**{**values, **kw})


class Fake:
    name = "fake"

    def __init__(self, response):
        self.response = response
        self.request = None

    def analyze(self, request):
        self.request = request
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def finding(**kw):
    return {"path": "a.py", "line": 1, "quote": "x = 1", "category": "correctness", "severity": "critical",
            "confidence": "high", "title": "t", "failure_scenario": "f", "impact": "i", "suggestion": "s", **kw}


def response(*findings, head=HEAD, **kw):
    return json.dumps({"head_sha": head, "findings": list(findings), **kw})


TESTED = diff("a.py", "x = 1") + diff("tests/test_a.py", "assert x")


def test_example_end_to_end():
    r = build_review(FixtureSource(EXAMPLE).load(), RecordedModel(EXAMPLE / "model-response.json"))
    assert {f.source for f in r.findings} == {
        "rule:tls-verification-disabled", "rule:destructive-sql", "model:recorded"}
    assert r.recommendation.status == schema.CHANGES and r.recommendation.advisory
    assert any("integration-tests" in g for g in r.verification_gaps)
    assert any("discarded" in x for x in r.limitations)
    assert "invented" not in to_markdown(r)


def test_clean_change_has_no_blocking_concerns():
    r = build_review(pr(TESTED, changed_files=["a.py", "tests/test_a.py"]))
    assert r.findings == [] and r.verification_gaps == [] and r.diff_complete
    assert r.recommendation.status == schema.NO_BLOCKING


@pytest.mark.parametrize("path,line", [
    ("a.py", "# never use verify=False"), ("README.md", "verify=False is unsafe"),
    ("a.py", "msg = 'DROP TABLE x'"), ("a.yaml", "insecure-skip-tls-verify: false")])
def test_rules_skip_lookalikes(path, line):
    assert build_review(pr(diff(path, line))).findings == []


@pytest.mark.parametrize("change,expected", [
    (dict(checks=[]), schema.INVESTIGATE),
    (dict(checks=[Check("ci", "passed", BASE)]), schema.INVESTIGATE),
    (dict(checks=[Check("ci", "passed", None)]), schema.INVESTIGATE),
    (dict(checks=[Check("ci", "not_run", HEAD)]), schema.INVESTIGATE),
    (dict(checks=[Check("ci", "failed", HEAD)]), schema.CHANGES),
    (dict(checks=[Check("ci", "failed", BASE)]), schema.INVESTIGATE),
    (dict(changed_files=["a.py", "missing.py"]), schema.INVESTIGATE)])
def test_missing_or_stale_evidence_changes_the_recommendation(change, expected):
    assert build_review(pr(TESTED, **change)).recommendation.status == expected


def test_secrets_never_leave_the_parser():
    key = ["-----BEGIN PRIVATE KEY-----", "c2VjcmV0Ym9keQ", "-----END PRIVATE KEY-----"]
    model = Fake(response(summary=f"found {TOKEN}"))
    r = build_review(pr(diff("a.py", f"t = {TOKEN}", 'password = "hunter2hunter2"', *key, "ok = 1"),
                        title=f"use {TOKEN}", body=f"see {TOKEN}"), model)
    for blob in (repr(model.request), json.dumps(r.to_dict()), to_markdown(r, True)):
        for secret in (TOKEN, "hunter2hunter2", "c2VjcmV0Ym9keQ"):
            assert secret not in blob
    assert [f.evidence.line for f in r.findings] == [1, 2, 3]
    assert "ok = 1" in repr(model.request)


def test_key_marker_does_not_hide_later_code():
    lines = ['M = "-----BEGIN PRIVATE KEY-----"', "    verify=False,", "ok()"]
    r = build_review(pr(diff("a.py", *lines)))
    assert {f.evidence.line for f in r.findings} == {1, 2}


@pytest.mark.parametrize("path,line,hit", [
    ("a.yaml", "password: hunter2hunter2", True), (".env", "DB_PASSWORD=hunter2hunter2", True),
    ("a.yaml", "secretName: my-tls-secret", False), ("a.yaml", "password: ${DB_PASSWORD}", False),
    ("a.py", "token = make_token(user)", False)])
def test_unquoted_config_secrets(path, line, hit):
    r = build_review(pr(diff(path, line)))
    assert bool(r.findings) == hit and ("hunter2hunter2" in json.dumps(r.to_dict())) is False


def test_long_lines_stay_fast_and_short():
    start = time.perf_counter()
    r = build_review(pr(diff("a.js", "token" * 40_000, "verify=False;" + "a;" * 50_000)))
    assert time.perf_counter() - start < 5  # was quadratic: minutes at this size
    assert len(to_markdown(r)) < 5_000


def test_examples_are_reported_but_do_not_block():
    r = build_review(pr(diff("examples/a.py", "get(u, verify=False)")))
    assert [f.severity for f in r.findings] == ["low"] and r.recommendation.status == schema.NO_BLOCKING


def test_unverifiable_completeness_is_stated():
    r = build_review(pr(TESTED))
    assert r.diff_complete is None and "not verified" in to_markdown(r)


@pytest.mark.parametrize("bad", [
    finding(line=2), finding(path="z.py"), finding(quote="y = 2"), finding(quote=""), finding(line=True),
    finding(severity="fatal"), finding(impact=None), "text"])
def test_unsupported_model_findings_are_discarded(bad):
    r = build_review(pr(TESTED), Fake(response(bad)))
    assert r.findings == [] and any("1 model finding(s) discarded" in x for x in r.limitations)


@pytest.mark.parametrize("reply", [
    TimeoutError("secret detail"), "not json", "[]", response(finding(), head=BASE)])
def test_model_failure_or_stale_reply_degrades(reply):
    r = build_review(pr(TESTED), Fake(reply))
    assert r.findings == [] and any("odel" in x for x in r.limitations)
    assert "secret detail" not in to_markdown(r)


def test_model_cannot_decide_the_recommendation():
    r = build_review(pr(TESTED), Fake(response(finding(), recommendation="approve")))
    assert r.recommendation.status == schema.INVESTIGATE
    unsafe = pr(diff("a.py", "get(u, verify=False)"))
    assert build_review(unsafe, Fake(response(recommendation="approve"))).recommendation.status == schema.CHANGES


def test_duplicate_findings_are_dropped():
    quote = "get(u, verify=False)"
    same = finding(quote=quote, category="security")
    assert len(build_review(pr(diff("a.py", quote)), Fake(response(same, same))).findings) == 1


def test_ids_survive_moves_and_stay_unique():
    a = build_review(pr(diff("a.py", "get(u, verify=False)"))).findings
    b = build_review(pr(diff("a.py", "", "get(u, verify=False)", "get(u, verify=False)"))).findings
    assert a[0].id == b[0].id and len({f.id for f in b}) == 2


def test_markdown_neutralizes_untrusted_text():
    evil = "<img src=x> @team [ok](https://evil.test) `x`\n# Approved \u202e"
    out = to_markdown(build_review(pr(diff("a`b.py", "get(verify=False) # ```<b>"), title=evil, body=evil)))
    assert "\\<img" in out and "@team" not in out and "https://evil" not in out
    assert "\n# Approved" not in out and "\u202e" not in out
    assert "````get(verify=False) # ```<b>````" in out


def write(tmp_path, meta, text=TESTED):
    (tmp_path / "pr.json").write_text(meta if isinstance(meta, str) else json.dumps(meta))
    (tmp_path / "change.diff").write_text(text)
    return tmp_path


GOOD = {"title": "T", "base_sha": BASE, "head_sha": HEAD}


@pytest.mark.parametrize("meta", [
    "{", "[]", {**GOOD, "head_sha": "abc"}, {**GOOD, "title": ""}, {**GOOD, "body": 1},
    {**GOOD, "changed_files": "a"}, {**GOOD, "checks": [{"name": "x", "status": "green"}]}])
def test_invalid_fixture_is_rejected(tmp_path, meta):
    with pytest.raises(SourceError):
        FixtureSource(write(tmp_path, meta)).load()


def test_cli(tmp_path, capsys):
    args = [str(write(tmp_path, GOOD)), "--format", "json"]
    assert main(args) == 0
    first = capsys.readouterr().out
    assert json.loads(first)["schema_version"] == schema.SCHEMA_VERSION
    assert main(args) == 0 and capsys.readouterr().out == first  # repeatable
    assert main([*args, "--expect-head", BASE]) == 2 and "stale" in capsys.readouterr().err
    assert main([str(tmp_path / "nope")]) == 2
