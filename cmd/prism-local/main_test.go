package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/sredeepak/PRism/internal/prism"
)

const origin = "http://localhost:8099"

func TestLocalWorkspace(t *testing.T) {
	serve := handler()
	for _, test := range []struct {
		path, body string
		status     int
	}{
		{"/", "id=\"files-form\"", 200}, {"/healthz", "ok", 200}, {"/api/auth?action=login", "", 404}, {"/../../go.mod", "", 404}, {"/api/local", "", 405},
	} {
		rr := httptest.NewRecorder()
		serve.ServeHTTP(rr, httptest.NewRequest("GET", origin+test.path, nil))
		if rr.Code != test.status || !strings.Contains(rr.Body.String(), test.body) || rr.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("unexpected response to %s: %d", test.path, rr.Code)
		}
	}
}

func TestLocalReview(t *testing.T) {
	h := handler()
	file := func(name string) string {
		b, err := os.ReadFile("../../examples/payment-client/" + name)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	body, err := json.Marshal(input{Metadata: file("pr.json"), Diff: file("change.diff")})
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, base, from, typ, body string
		status                      int
	}{
		{"same origin", origin, origin, "application/json", string(body), 200},
		{"cross site", origin, "https://example.org", "application/json", string(body), 403},
		{"other port", origin, "http://localhost:9000", "application/json", string(body), 403},
		{"missing origin", origin, "", "application/json", string(body), 403},
		{"wrong host", "http://example.org", "http://example.org", "application/json", string(body), 403},
		{"form", origin, origin, "text/plain", string(body), 415},
		{"bad metadata", origin, origin, "application/json", `{"metadata":"{}","diff":"not a patch"}`, 400},
		{"local path", origin, origin, "application/json", `{"url":"/tmp/secret"}`, 400},
		{"other host", origin, origin, "application/json", `{"url":"https://example.org/a/b/pull/1"}`, 400},
		{"extra object", origin, origin, "application/json", string(body) + "{}", 400},
		{"mixed", origin, origin, "application/json", `{"url":"https://github.com/a/b/pull/1","diff":"abc"}`, 400},
	} {
		t.Run(test.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, test.base+"/api/local", strings.NewReader(test.body))
			req.Header.Set("Origin", test.from)
			req.Header.Set("Content-Type", test.typ)
			rr := httptest.NewRecorder()
			h.ServeHTTP(rr, req)
			if rr.Code != test.status {
				t.Fatalf("want %d, got %d", test.status, rr.Code)
			}
			if rr.Code == 200 {
				var report prism.Review
				if err := json.Unmarshal(rr.Body.Bytes(), &report); err != nil || len(report.Findings) == 0 || report.ExplainedBy != nil {
					t.Fatalf("invalid local report: %v", err)
				}
			}
		})
	}
}
