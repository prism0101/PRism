package prism

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

func TestLevelIsRequestedAndReported(t *testing.T) {
	for name, tc := range map[string]struct {
		level, reply   string
		sent, reported string
		note           string
	}{
		"default":           {"", ``, Intermediate, Intermediate, ""},
		"matching":          {Beginner, `,"level":"beginner"`, Beginner, Beginner, ""},
		"saved for another": {Beginner, `,"level":"expert"`, Beginner, Expert, "written for the expert level, not the requested beginner level"},
		"saved without one": {Expert, ``, Expert, Intermediate, "written for the intermediate level, not the requested expert"},
		"unknown":           {"", `,"level":"# Approved"`, Intermediate, "", "unknown experience level"},
		"malformed":         {"", `,"level":7`, Intermediate, Intermediate, "level section was malformed"},
	} {
		t.Run(name, func(t *testing.T) {
			m := &fakeModel{reply: `{"head_sha":"` + headSHA + `"` + tc.reply + `}`}
			r := Build(context.Background(), testPR(tested), m, tc.level)
			got := ""
			if r.Level != nil {
				got = *r.Level
			}
			if m.seen.Level != tc.sent || got != tc.reported {
				t.Errorf("sent %q, reported %q", m.seen.Level, got)
			}
			if tc.note == "" && hasText(r.Limitations, "level") || !hasText(r.Limitations, tc.note) {
				t.Errorf("limitations %q", r.Limitations)
			}
			if out := Markdown(r, true) + toJSON(t, r); strings.Contains(out, "Approved") {
				t.Error("untrusted level text reached the report")
			}
		})
	}
}

func TestLevelWithoutAModel(t *testing.T) {
	r := Build(context.Background(), testPR(tested), nil, Beginner)
	if r.Level != nil || !hasText(r.Limitations, "beginner level had no effect") {
		t.Errorf("%v %q", r.Level, r.Limitations)
	}
	if r := build(testPR(tested)); hasText(r.Limitations, "level had no effect") {
		t.Error("no level was requested:", r.Limitations)
	}
}

func TestTermsAreLimitedAndUntrusted(t *testing.T) {
	items := []string{`{"term":"","meaning":"m"}`, `{"term":"<b>` + token + `</b>","meaning":"m"}`}
	for i := range maxModelTerms {
		items = append(items, fmt.Sprintf(`{"term":"t%d","meaning":"m"}`, i))
	}
	r := buildWith(tested, `{"head_sha":"`+headSHA+`","terms":[`+strings.Join(items, ",")+`]}`)
	out := Markdown(r, false)
	if len(r.Terms) != maxModelTerms-1 || !hasText(r.Limitations, "1 model term(s) discarded") || !hasText(r.Limitations, "Only the first 8") {
		t.Errorf("%+v %q", r.Terms, r.Limitations)
	}
	if !strings.Contains(out, "## Terms used in this review") || strings.Contains(out+toJSON(t, r), token) || strings.Contains(out, "<b>") {
		t.Error(out)
	}
	if strings.Contains(Markdown(build(testPR(tested)), true), "## Terms") {
		t.Error("an empty section was shown")
	}
}
