package prompt

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/prism0101/PRism/internal/prism"
)

func TestSchemaIsValidJSON(t *testing.T) {
	if !json.Valid(Schema(prism.ModelRequest{})) || !json.Valid(Schema(prism.ModelRequest{Reuse: true})) {
		t.Fatal("invalid schema")
	}
}

func TestReuseAsksOnlyForNewWording(t *testing.T) {
	first, second := prism.ModelRequest{Level: prism.Expert}, prism.ModelRequest{Level: prism.Expert, Reuse: true,
		Risks:    []prism.Risk{{Title: "Stale price", Trigger: "T", Impact: "I", Check: "C"}},
		Findings: []prism.Finding{{Title: "Lost write", Severity: "high"}}}
	if s := Instructions(first); !strings.Contains(s, "quote is that line's exact text") || strings.Contains(s, "It is settled") || strings.Contains(s, "%!") {
		t.Error(s)
	}
	if s := Instructions(second); strings.Contains(s, "quote is that line's exact text") || !strings.Contains(s, "It is settled") || strings.Contains(s, "Stale price") || strings.Contains(s, "%!") {
		t.Error(s)
	}
	text, err := Build(second)
	if err != nil || !strings.Contains(text, "risk n=1") || !strings.Contains(text, "Stale price") || !strings.Contains(text, "finding n=1") {
		t.Error(err, text)
	}
	if strings.Contains(string(Schema(second)), "severity") {
		t.Error("the model may change a severity")
	}
}
