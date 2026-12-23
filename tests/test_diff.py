from prism_review.diff import parse_diff


def git(path, body, extra=""):
    return f"diff --git a/{path} b/{path}\n{extra}--- a/{path}\n+++ b/{path}\n{body}"


def test_line_numbers_and_header_like_content():
    d = parse_diff(git("a.sql", "@@ -5,3 +5,3 @@ ctx\n keep\n--- old comment\n+++ new\n end\n"))
    assert d.warnings == [] and len(d.files) == 1
    assert [(x.kind, x.text, x.old, x.new) for x in d.files[0].lines] == [
        (" ", "keep", 5, 5), ("-", "-- old comment", 6, None), ("+", "++ new", None, 6), (" ", "end", 7, 7)]


def test_truncated_hunk_is_reported():
    d = parse_diff(git("a.py", "@@ -1,2 +1,9 @@\n x\n+y\n"))
    assert "Truncated" in d.warnings[0] and len(d.files[0].added) == 1


def test_file_after_short_hunk_is_still_parsed():
    d = parse_diff(git("a.py", "@@ -1 +1,5 @@\n x\n") + git("b.py", "@@ -1 +1 @@\n-x\n+y\n"))
    assert [f.path for f in d.files] == ["a.py", "b.py"] and len(d.warnings) == 1


def test_malformed_and_empty_input():
    assert "Malformed" in parse_diff(git("a.py", "@@ nope @@\n+x\n")).warnings[0]
    assert parse_diff("").warnings == ["No changed files could be parsed from the diff."]
    assert parse_diff("garbage").files == []


def test_added_deleted_renamed_binary_and_quoted():
    d = parse_diff(
        "diff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+x\n\\ No newline at end of file\n"
        "diff --git a/d b/d\ndeleted file mode 100644\n--- a/d\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n"
        "diff --git a/o b/r\nsimilarity index 100%\nrename from o\nrename to r\n"
        "diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n"
        'diff --git "a/\\303\\251.py" "b/\\303\\251.py"\nold mode 100644\nnew mode 100755\n')
    assert d.warnings == []
    assert [(f.path, f.status) for f in d.files] == [
        ("n", "added"), ("d", "deleted"), ("r", "renamed"), ("i.png", "modified"), ("é.py", "modified")]
    assert d.files[3].binary and d.files[2].old_path == "o"
