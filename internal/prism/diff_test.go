package prism

import (
	"reflect"
	"strings"
	"testing"
)

func gitDiff(path, body string) string {
	return "diff --git a/" + path + " b/" + path + "\n--- a/" + path + "\n+++ b/" + path + "\n" + body
}

func TestHeaderLikeContentAndLineNumbers(t *testing.T) {
	files, warnings := parseDiff(gitDiff("a.sql", "@@ -5,3 +5,3 @@ ctx\n keep\n--- old comment\n+++ new\n end\n"))
	want := []Line{{' ', "keep", 5, 5}, {'-', "-- old comment", 6, 0}, {'+', "++ new", 0, 6}, {' ', "end", 7, 7}}
	if len(warnings) != 0 || len(files) != 1 || !reflect.DeepEqual(files[0].Lines, want) {
		t.Fatalf("files %+v, warnings %q", files, warnings)
	}
}

func TestDamagedDiffsWarn(t *testing.T) {
	for name, tc := range map[string]struct {
		diff, warning string
		files         int
	}{
		"truncated hunk":    {gitDiff("a.py", "@@ -1,2 +1,9 @@\n x\n+y\n"), "Truncated", 1},
		"short then a file": {gitDiff("a.py", "@@ -1 +1,5 @@\n x\n") + gitDiff("b.py", "@@ -1 +1 @@\n-x\n+y\n"), "Truncated", 2},
		"bad hunk header":   {gitDiff("a.py", "@@ nope @@\n+x\n"), "Malformed", 1},
		"huge line number":  {gitDiff("a.py", "@@ -1 +99999999999999999999 @@\n+x\n"), "Malformed", 1},
		"empty":             {"", "No changed files", 0},
		"garbage":           {"garbage", "Unrecognized", 0},
	} {
		t.Run(name, func(t *testing.T) {
			files, warnings := parseDiff(tc.diff)
			if len(files) != tc.files || len(warnings) == 0 || !strings.Contains(warnings[0], tc.warning) {
				t.Fatalf("%d files, warnings %q", len(files), warnings)
			}
		})
	}
}

func TestFileStatuses(t *testing.T) {
	files, warnings := parseDiff("diff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+x\n\\ No newline at end of file\n" +
		"diff --git a/d b/d\ndeleted file mode 100644\n--- a/d\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n" +
		"diff --git a/o b/r\nsimilarity index 100%\nrename from o\nrename to r\n" +
		"diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n" +
		`diff --git "a/\303\251.py" "b/\303\251.py"` + "\nold mode 100644\nnew mode 100755\n" +
		"diff --git a/k b/k\n--- \n+++ b/k\n@@ -0,0 +1 @@\n+x\n")
	var got [][2]string
	for _, f := range files {
		got = append(got, [2]string{f.Path(), f.Status})
	}
	want := [][2]string{{"n", "added"}, {"d", "deleted"}, {"r", "renamed"}, {"i.png", "modified"}, {"é.py", "modified"}, {"k", "modified"}}
	if len(warnings) != 0 || !reflect.DeepEqual(got, want) || !files[3].Binary || files[2].OldPath != "o" {
		t.Fatalf("got %v, warnings %q", got, warnings)
	}
}

func TestContentAfterAHunkIsReported(t *testing.T) {
	for name, tc := range map[string]struct {
		diff string
		want int
	}{
		"undercounted hunk": {gitDiff("a.py", "@@ -0,0 +1 @@\n+x=1\n+get(u, verify=False)\n+more\n"), 1},
		"stray file header": {gitDiff("a.py", "@@ -0,0 +1 @@\n+x=1\n--- a/z\n+++ b/z\n"), 1},
		"no newline marker": {gitDiff("a.py", "@@ -0,0 +1 @@\n+x=1\n\\ No newline at end of file\n"), 0},
		"git headers":       {"diff --git a/a b/a\nold mode 100644\nnew mode 100755\nindex 1..2\n--- a/a\n+++ b/a\n@@ -0,0 +1 @@\n+x\n", 0},
		"binary patch":      {"diff --git a/i b/i\nindex 1..2\nGIT binary patch\nliteral 3\nKcmZ\n\nliteral 0\nHcmV\n", 0},
		"plain diff":        {"--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+x\n--- a/y\n+++ b/y\n@@ -0,0 +1 @@\n+y\n", 0},
	} {
		t.Run(name, func(t *testing.T) {
			if _, warnings := parseDiff(tc.diff); len(warnings) != tc.want {
				t.Fatalf("warnings %q", warnings)
			}
		})
	}
}
