package main

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"
)

const example = "../../examples/payment-client"

func cli(args ...string) (int, string, string) {
	var out, errOut bytes.Buffer
	code := run(context.Background(), args, &out, &errOut)
	return code, out.String(), errOut.String()
}

func TestJSONIsRepeatableAndFlagOrderDoesNotMatter(t *testing.T) {
	code, first, _ := cli(example, "--format", "json")
	var review struct {
		Version string `json:"schema_version"`
	}
	if err := json.Unmarshal([]byte(first), &review); code != 0 || err != nil || review.Version == "" {
		t.Fatal(code, err, first)
	}
	if _, second, _ := cli("--format", "json", example); second != first {
		t.Error("output changed between runs")
	}
}

func TestInvalidInputExitsWith2(t *testing.T) {
	for want, args := range map[string][]string{
		"stale input":            {example, "--expect-head", strings.Repeat("f", 40)},
		"no such file":           {"missing-dir"},
		"not a GitHub":           {"https://example.com/o/r/pull/1"},
		"not a GitLab":           {"https://gitlab.com/g/p/-/issues/1"},
		"unknown format":         {example, "--format", "xml"},
		"Usage":                  {},
		"not both":               {example, "--model", "claude-x", "--model-response", "f"},
		"only Claude and Gemini": {example, "--model", "other"},
		"needs --model":          {example, "--same-risks-as", "f"},
		"not a PRism JSON":       {example, "--model-response", "f", "--same-risks-as", example + "/pr.json"},
		"unknown level":          {example, "--level", "wizard"},
		"unknown effort":         {example, "--effort", "huge"},
		"not defined":            {example, "--nope"},
	} {
		if code, out, errOut := cli(args...); code != 2 || out != "" || !strings.Contains(errOut, want) {
			t.Errorf("%v: exit %d, stderr %q", args, code, errOut)
		}
	}
}

func TestDetailDefaultsAndLegacyOverrides(t *testing.T) {
	const heading = "## What you can learn"
	for _, tc := range []struct {
		args []string
		want bool
	}{
		{nil, true},
		{[]string{"--detail"}, true},
		{[]string{"--detail=false"}, false},
		{[]string{"--detail", "--learn=false"}, false},
		{[]string{"--detail", "--level", "expert"}, true},
		{[]string{"--level", "beginner"}, true},
		{[]string{"--level", "beginner", "--learn=false"}, false},
		{[]string{"--level", "expert"}, false},
		{[]string{"--level", "expert", "--learn"}, true},
	} {
		if code, out, errOut := cli(append(tc.args, example)...); code != 0 || strings.Contains(out, heading) != tc.want {
			t.Errorf("%v: exit %d, %s", tc.args, code, errOut)
		}
	}
}
