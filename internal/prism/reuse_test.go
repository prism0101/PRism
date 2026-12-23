package prism

import (
	"context"
	"reflect"
	"strings"
	"testing"
)

var firstReply = `{"head_sha":"` + headSHA + `","level":"intermediate","summary":"s",
"risks":[{"path":"a.py","line":1,"quote":"x = 1","title":"R1","trigger":"t1","impact":"i1","check":"c1"},
{"path":"a.py","line":1,"quote":"x = 1","title":"R2","trigger":"t2","impact":"i2","check":"c2"}],
"findings":[{"path":"a.py","line":1,"quote":"x = 1","category":"correctness","severity":"critical","confidence":"high","title":"F1","failure_scenario":"f","impact":"i","suggestion":"s"}]}`

func earlierReview(t *testing.T) *Review {
	t.Helper()
	r := Build(context.Background(), testPR(tested), &fakeModel{reply: firstReply}, Intermediate)
	out, err := ReadReview(strings.NewReader(toJSON(t, r)))
	if err != nil || len(out.Risks) != 2 || len(out.Findings) != 1 {
		t.Fatal(err, toJSON(t, r))
	}
	return out
}

// Whatever the second reply says, the reader gets the same risks and findings as the first.
func TestAnotherLevelKeepsTheRisks(t *testing.T) {
	start := `{"head_sha":"` + headSHA + `","level":"beginner","summary":"other"`
	for name, tc := range map[string]struct {
		reply, title string
		note         string
	}{
		"reworded": {start + `,"risks":[{"n":2,"title":"B2","trigger":"x","impact":"x","check":"x"},{"n":1,"title":"B1","trigger":"x","impact":"x","check":"x"}],
"findings":[{"n":1,"title":"BF","failure_scenario":"x","impact":"x","suggestion":"x","severity":"info","confidence":"low"}]}`, "B1", ""},
		"dropped":      {start + `,"risks":[],"findings":[]}`, "R1", "3 risk(s) or finding(s) keep the wording"},
		"missing":      {start + `}`, "R1", "3 risk(s) or finding(s) keep the wording"},
		"malformed":    {start + `,"risks":"none","findings":[7]}`, "R1", "3 risk(s) or finding(s) keep the wording"},
		"half a text":  {start + `,"risks":[{"n":1,"title":"B1"}],"findings":[]}`, "R1", "3 risk(s) or finding(s) keep the wording"},
		"extra, twice": {start + `,"risks":[{"n":1,"title":"B1","trigger":"x","impact":"x","check":"x"},{"n":1,"title":"again","trigger":"x","impact":"x","check":"x"},{"n":3,"title":"new","trigger":"x","impact":"x","check":"x"},{"n":0,"title":"zero","trigger":"x","impact":"x","check":"x"}]}`, "B1", "2 risk(s) or finding(s) keep the wording"},
		"no reply":     {"not json", "R1", "not a JSON object"},
	} {
		t.Run(name, func(t *testing.T) {
			earlier := earlierReview(t)
			m := &fakeModel{reply: tc.reply}
			r := BuildLike(context.Background(), testPR(tested), m, Beginner, earlier)
			if !m.seen.Reuse || len(m.seen.Risks) != 2 || len(m.seen.Findings) != 1 {
				t.Fatalf("the model was not given the earlier items: %+v", m.seen)
			}
			if len(r.Risks) != 2 || len(r.Findings) != 1 || r.Risks[0].Title != tc.title {
				t.Fatalf("%+v\n%+v", r.Risks, r.Findings)
			}
			for i := range r.Risks {
				if !reflect.DeepEqual(r.Risks[i].Evidence, earlier.Risks[i].Evidence) {
					t.Error("a risk moved")
				}
			}
			was, is := earlier.Findings[0], r.Findings[0]
			if is.ID != was.ID || is.Severity != was.Severity || is.Confidence != was.Confidence || is.Evidence != was.Evidence || r.Recommendation.Status != earlier.Recommendation.Status {
				t.Errorf("the finding changed: %+v, was %+v", is, was)
			}
			if notes := strings.Join(r.Limitations, "\n"); !strings.Contains(notes, tc.note) || tc.note == "" && strings.Contains(notes, "keep the wording") {
				t.Error(notes)
			}
		})
	}
}

func TestAnEarlierReviewIsCheckedAgain(t *testing.T) {
	for name, tc := range map[string]struct {
		change func(*Review)
		note   string
		risks  int
	}{
		"other commit": {func(r *Review) { r.HeadSHA = baseSHA }, "different commit", 0},
		"no model":     {func(r *Review) { r.ExplainedBy = nil }, "no model explanations", 0},
		"edited line":  {func(r *Review) { r.Risks[0].Evidence.Quote = "invented()" }, "1 item(s) of the earlier review were discarded", 1},
		"edited rank":  {func(r *Review) { r.Findings[0].Severity = "fatal" }, "1 item(s) of the earlier review were discarded", 2},
	} {
		t.Run(name, func(t *testing.T) {
			earlier := earlierReview(t)
			tc.change(earlier)
			r := BuildLike(context.Background(), testPR(tested), &fakeModel{reply: `{"head_sha":"` + headSHA + `"}`}, "", earlier)
			if len(r.Risks) != tc.risks || !strings.Contains(strings.Join(r.Limitations, "\n"), tc.note) {
				t.Errorf("%+v %q", r.Risks, r.Limitations)
			}
		})
	}
	for _, text := range []string{"", "[]", "{}", "words"} {
		if _, err := ReadReview(strings.NewReader(text)); err == nil {
			t.Errorf("%q was accepted", text)
		}
	}
}
