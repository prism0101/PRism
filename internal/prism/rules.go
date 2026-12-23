package prism

import (
	"path"
	"regexp"
	"slices"
	"strings"
)

// rule is a small deterministic check. Each matches diff text only, one line at a time.
type rule struct {
	name, category, severity                      string
	title, scenario, impact, suggestion, learning string
}

type match struct {
	rule                 rule
	file                 *DiffFile
	line                 *Line // points into file, so later redaction applies to it
	severity, confidence string
}

var (
	secretRule = rule{
		name: "secret-in-diff", category: "security", severity: "high",
		title:      "Possible credential added to source",
		scenario:   "If this is a live credential, anyone who can read the repository or its history can use it.",
		impact:     "Unauthorized access until the credential is revoked; deleting the line does not remove it from history.",
		suggestion: "Confirm whether it is real. If so, revoke it first, then load it from a secret store.",
		learning:   "Git keeps every committed version, so rotation, not deletion, is what ends a credential leak.",
	}
	tlsRule = rule{
		name: "tls-verification-disabled", category: "security", severity: "high",
		title:      "TLS certificate verification disabled",
		scenario:   "If an attacker or misrouted proxy sits on the network path, the client accepts its certificate.",
		impact:     "Requests, including credentials, can be read or altered without an error.",
		suggestion: "Keep verification on and trust the private CA explicitly if one is in use.",
		learning:   "TLS encrypts traffic either way; certificate verification is what proves who is on the other end.",
	}
	sqlRule = rule{
		name: "destructive-sql", category: "data-integrity", severity: "high",
		title:      "Destructive schema change",
		scenario:   "If running instances still use this object during a rolling deploy, their queries fail; reverting the code does not restore the data.",
		impact:     "Possible errors during rollout and permanent data loss without a backup.",
		suggestion: "Confirm nothing reads it, take a backup, and ship the drop in a release after the code change.",
		learning:   "Expand/contract migrations add the new shape, move readers and writers, then drop the old shape later, so each step can be rolled back.",
	}
)

var (
	tlsOff = regexp.MustCompile(`\bverify\s*=\s*False\b|\bInsecureSkipVerify\s*:\s*true\b|\brejectUnauthorized\s*:\s*false\b|\bNODE_TLS_REJECT_UNAUTHORIZED\b\W*0`)
	// Go regexps have no lookahead, so the flag and its value are captured and compared.
	tlsFlag        = regexp.MustCompile(`\binsecure-skip-tls-verify\b(?:\s*[=:]\s*(\w+))?`)
	destructiveSQL = regexp.MustCompile(`(?i)\b(?:DROP\s+(?:TABLE|COLUMN|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b`)
	testName       = regexp.MustCompile(`^test_|_test\.|\.test\.|\.spec\.|_spec\.`)
	requirements   = regexp.MustCompile(`^requirements[\w.-]*\.txt$`)

	commentPrefixes = []string{"#", "//", "--", "*", "/*"}
	dependencyFiles = []string{"cargo.lock", "cargo.toml", "gemfile", "gemfile.lock", "go.mod", "go.sum", "package-lock.json", "package.json", "pnpm-lock.yaml", "poetry.lock", "pom.xml", "pyproject.toml", "requirements.txt", "uv.lock", "yarn.lock"}
)

// reliabilityNotes apply when a file of that kind changes.
var reliabilityNotes = []struct{ kind, note string }{
	{"migration", "If this migration runs before or after the code that depends on it, old and new versions may disagree on the schema. Check ordering, lock time and a rollback path."},
	{"ci", "CI or workflow changes can weaken the checks that gate later changes. Confirm required jobs still run."},
	{"infrastructure", "Infrastructure changes may replace resources rather than update them. Review the plan output before applying."},
	{"dependency", "Dependency changes can alter behavior outside this diff. Check release notes and lockfile consistency."},
}

func disablesTLS(text string) bool {
	if tlsOff.MatchString(text) {
		return true
	}
	for _, m := range tlsFlag.FindAllStringSubmatch(text, -1) {
		if m[1] != "false" {
			return true
		}
	}
	return false
}

// classify guesses the kind of file from its path alone.
func classify(filePath string) string {
	p := strings.ToLower(filePath)
	name := path.Base(p)
	ext := path.Ext(strings.TrimPrefix(name, "."))
	dirs := strings.Split(path.Dir(p), "/")
	in := func(names ...string) bool {
		return slices.ContainsFunc(dirs, func(d string) bool { return slices.Contains(names, d) })
	}
	switch {
	case in("example", "examples", "fixture", "fixtures", "testdata"), ext == ".diff", ext == ".patch":
		return "example"
	case in("test", "tests", "__tests__", "spec", "specs"), testName.MatchString(name):
		return "test"
	case in("migration", "migrations"):
		return "migration"
	case in(".github") && in("workflows"), name == ".gitlab-ci.yml", name == "jenkinsfile":
		return "ci"
	case slices.Contains(dependencyFiles, name), requirements.MatchString(name):
		return "dependency"
	case slices.Contains([]string{".tf", ".tfvars", ".hcl"}, ext), in("terraform", "k8s", "kubernetes", "helm", "charts"):
		return "infrastructure"
	case slices.Contains([]string{".md", ".rst", ".txt", ".adoc"}, ext):
		return "docs"
	case slices.Contains([]string{".json", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".lock"}, ext):
		return "config"
	}
	return "source"
}

// isDemo reports code that rarely runs in production: matches are shown but do not block.
func isDemo(kind string) bool { return kind == "test" || kind == "example" }

// runRules expects files that are already redacted.
// runRules reads the original text, so redaction cannot hide a problem from it. Callers must redact
// files before using the matches: only fixed rule text and the redacted line may leave this package.
func runRules(files []*DiffFile) []match {
	var out []match
	for _, f := range files {
		kind := classify(f.Path())
		if kind == "docs" {
			continue
		}
		sql := kind == "migration" || strings.HasSuffix(strings.ToLower(f.Path()), ".sql")
		for i := range f.Lines {
			l := &f.Lines[i]
			trimmed := strings.TrimSpace(l.Text)
			if l.Kind != '+' || slices.ContainsFunc(commentPrefixes, func(c string) bool { return strings.HasPrefix(trimmed, c) }) {
				continue
			}
			add := func(r rule) {
				m := match{rule: r, file: f, line: l, severity: r.severity, confidence: "high"}
				if isDemo(kind) {
					m.severity, m.confidence = "low", "medium"
				}
				out = append(out, m)
			}
			if disablesTLS(l.Text) {
				add(tlsRule)
			}
			if sql && destructiveSQL.MatchString(l.Text) {
				add(sqlRule)
			}
		}
	}
	return out
}
