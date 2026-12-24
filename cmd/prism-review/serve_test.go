package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

const link = "https://github.com/shop/payments/pull/7"

// ask sends one request to the workspace and returns the status and body.
func ask(d *desk, method, path, body string, change func(*http.Request)) (int, string) {
	r := httptest.NewRequest(method, "http://localhost:8080"+path, strings.NewReader(body))
	if change != nil {
		change(r)
	}
	w := httptest.NewRecorder()
	d.handler().ServeHTTP(w, r)
	return w.Code, w.Body.String()
}

func reviewCall(t *testing.T, d *desk, body string) (int, map[string]any) {
	t.Helper()
	code, text := ask(d, "POST", "/api/auth?action=review", body, nil)
	var got map[string]any
	if err := json.Unmarshal([]byte(text), &got); err != nil {
		t.Fatal(err, text)
	}
	return code, got
}

func waitFor(t *testing.T, d *desk, id, state string) map[string]any {
	t.Helper()
	for range 200 {
		if _, got := reviewCall(t, d, `{"do":"read","id":"`+id+`"}`); got["state"] == state {
			return got
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("never reached", state)
	return nil
}

// fixtureDesk reviews the payment example, whatever the link, so tests need no network.
func fixtureDesk(t *testing.T) *desk {
	d := newDesk(t.Context(), "", io.Discard)
	d.review = func(ctx context.Context, args []string, stdout, stderr io.Writer) int {
		return run(ctx, append(args[:len(args)-1:len(args)-1], example), stdout, stderr)
	}
	return d
}

func TestServeShowsTheWorkspaceWithoutAnAccount(t *testing.T) {
	code, page := ask(fixtureDesk(t), "GET", "/", "", nil)
	if code != 200 || !strings.Contains(page, "const LOCAL=true;") || !strings.Contains(page, "No account needed") {
		t.Error(code, "the page is not in local mode")
	}
	for _, left := range []string{"<!--account-->", "<!--initial-->", "/*local*/"} {
		if strings.Contains(page, left) {
			t.Error("not filled in:", left)
		}
	}
}

func TestServeReviewsALink(t *testing.T) {
	d := fixtureDesk(t)
	code, got := reviewCall(t, d, `{"do":"submit","url":"`+link+`"}`)
	if code != 202 {
		t.Fatal(code, got)
	}
	id := got["id"].(string)
	done := waitFor(t, d, id, "done")
	if done["title"] == "" || done["report"].(map[string]any)["findings"] == nil {
		t.Error("incomplete review:", done)
	}
	_, list := reviewCall(t, d, `{"do":"list"}`)
	rows := list["reviews"].([]any)
	if row := rows[0].(map[string]any); len(rows) != 1 || row["id"] != id || row["recommendation"] == "" || row["report"] != nil {
		t.Error("unexpected list:", rows)
	}
}

func TestServeReportsAFailure(t *testing.T) {
	d := newDesk(t.Context(), "", io.Discard)
	d.review = func(_ context.Context, _ []string, _, stderr io.Writer) int {
		fmt.Fprintln(stderr, "prism-review: not found on GitHub, or private")
		return 2
	}
	_, got := reviewCall(t, d, `{"do":"submit","url":"`+link+`"}`)
	if failed := waitFor(t, d, got["id"].(string), "failed"); failed["error"] != "not found on GitHub, or private" {
		t.Error(failed)
	}
}

func TestServeShowsWhenTheModelIsAsked(t *testing.T) {
	d := newDesk(t.Context(), "claude-test", io.Discard)
	release := make(chan struct{})
	d.review = func(_ context.Context, args []string, _, stderr io.Writer) int {
		if !strings.Contains(strings.Join(args, " "), "--model claude-test") {
			t.Error("model not passed on:", args)
		}
		fmt.Fprintf(stderr, "prism-review: sending the redacted change to the Claude API (%s)\n", "claude-test")
		<-release
		return 2
	}
	_, first := reviewCall(t, d, `{"do":"submit","url":"`+link+`"}`)
	id := first["id"].(string)
	waitFor(t, d, id, "running")
	for range 200 {
		if _, got := reviewCall(t, d, `{"do":"read","id":"`+id+`"}`); got["stage"] == "explaining" {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if _, got := reviewCall(t, d, `{"do":"read","id":"`+id+`"}`); got["stage"] != "explaining" || got["explains"] != "Claude" {
		t.Error(got)
	}
	// Asking twice must not pay the model twice.
	if code, again := reviewCall(t, d, `{"do":"submit","url":"`+link+`"}`); code != 200 || again["id"] != id {
		t.Error("started a second review", code, again)
	}
	for i := range waitingLimit {
		code, _ := reviewCall(t, d, fmt.Sprintf(`{"do":"submit","url":"https://github.com/shop/a/pull/%d"}`, i+1))
		if want := map[bool]int{true: 202, false: 429}[i < waitingLimit-1]; code != want {
			t.Errorf("review %d: %d, want %d", i, code, want)
		}
	}
	close(release)
}

func TestServeRefusesOtherSitesAndLocalFiles(t *testing.T) {
	d := fixtureDesk(t)
	const list = `{"do":"list"}`
	for name, change := range map[string]func(*http.Request){
		"another name for this computer": func(r *http.Request) { r.Host = "evil.example" },
		"name that starts the same":      func(r *http.Request) { r.Host = "localhost.evil.example:8080" },
		"address on the network":         func(r *http.Request) { r.Host = "192.168.1.5:8080" },
		"form on another site":           func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") },
		"other local port":               func(r *http.Request) { r.Header.Set("Origin", "http://localhost:3000") },
	} {
		if code, _ := ask(d, "POST", "/api/auth?action=review", list, change); code != 403 {
			t.Errorf("%s: %d", name, code)
		}
	}
	for _, host := range []string{"localhost", "localhost:9000", "127.0.0.1:8080", "[::1]:8080", "[::1]"} {
		if code, _ := ask(d, "POST", "/api/auth?action=review", list, func(r *http.Request) { r.Host = host }); code != 200 {
			t.Errorf("%s: %d", host, code)
		}
	}
	for _, url := range []string{"", example, "/etc", "--help", "file:///etc", "https://example.com/o/r/pull/1", "http://github.com/o/r/pull/1"} {
		body, _ := json.Marshal(map[string]string{"do": "submit", "url": url})
		if code, _ := reviewCall(t, d, string(body)); code != 400 {
			t.Errorf("%q: %d", url, code)
		}
	}
	if code, _ := reviewCall(t, d, `{"do":"read","id":"missing"}`); code != 404 {
		t.Error("missing review:", code)
	}
	if code, _ := reviewCall(t, d, strings.Repeat(" ", requestLimit)+list); code != 400 {
		t.Error("large request:", code)
	}
	if code, _ := ask(d, "POST", "/api/auth?action=ticket", "{}", nil); code != 400 {
		t.Error("ticket:", code)
	}
	if code, _ := ask(d, "GET", "/etc/passwd", "", nil); code != 404 {
		t.Error("unknown path:", code)
	}
}

func TestServeDropsTheOldestReview(t *testing.T) {
	d := fixtureDesk(t)
	for i := range keptReviews {
		d.jobs = append(d.jobs, &job{ID: fmt.Sprint(i), State: "done"})
	}
	if code, got := reviewCall(t, d, `{"do":"submit","url":"`+link+`"}`); code != 202 {
		t.Fatal(code, got)
	}
	if code, _ := d.read("0"); code != 404 || len(d.jobs) != keptReviews {
		t.Error("kept", len(d.jobs))
	}
}

func TestServeStopsAndRejectsBadOptions(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if code := serve(ctx, []string{"--listen", "127.0.0.1:0"}, io.Discard); code != 0 {
		t.Error("stop:", code)
	}
	for _, args := range [][]string{{"extra"}, {"--model", "other"}, {"--listen", "nowhere"}, {"--nope"}} {
		if code := serve(ctx, args, io.Discard); code != 2 {
			t.Errorf("%v: %d", args, code)
		}
	}
}

func TestServeReviewsFiles(t *testing.T) {
	d := newDesk(t.Context(), "", io.Discard)
	d.review = func(context.Context, []string, io.Writer, io.Writer) int {
		t.Error("files must not go through a code host")
		return 2
	}
	files := map[string]string{"do": "submit"}
	for key, name := range map[string]string{"metadata": "pr.json", "diff": "change.diff"} {
		data, err := os.ReadFile(example + "/" + name)
		if err != nil {
			t.Fatal(err)
		}
		files[key] = string(data)
	}
	send := func(change map[string]string) (int, map[string]any) {
		in := maps.Clone(files)
		maps.Copy(in, change)
		body, _ := json.Marshal(in)
		return reviewCall(t, d, string(body))
	}
	code, got := send(nil)
	if code != 202 {
		t.Fatal(code, got)
	}
	done := waitFor(t, d, got["id"].(string), "done")
	if done["localFile"] != true || len(done["report"].(map[string]any)["findings"].([]any)) == 0 {
		t.Error("incomplete review:", done)
	}
	// The same review as the command line gives.
	_, out, _ := cli("--format", "json", "--level", "intermediate", example)
	var want map[string]any
	if err := json.Unmarshal([]byte(out), &want); err != nil || !reflect.DeepEqual(done["report"], want) {
		t.Error("differs from the command line", err)
	}
	for name, change := range map[string]map[string]string{
		"no diff":      {"diff": ""},
		"no metadata":  {"metadata": " "},
		"bad metadata": {"metadata": "{}"},
		"too large":    {"diff": strings.Repeat("x", 5_000_001)},
		"request size": {"diff": strings.Repeat("x", requestLimit)},
	} {
		if code, got := send(change); code != 400 || got["error"] == "" {
			t.Errorf("%s: %d %v", name, code, got)
		}
	}
	_, got = send(map[string]string{"diff": "not a patch"})
	waitFor(t, d, got["id"].(string), "failed")
}

func TestServeCheck(t *testing.T) {
	server := httptest.NewServer(fixtureDesk(t).handler())
	address := server.Listener.Addr().String()
	if code := serve(t.Context(), []string{"--check", "--listen", address}, io.Discard); code != 0 {
		t.Error("working server:", code)
	}
	server.Close()
	if code := serve(t.Context(), []string{"--check", "--listen", address}, io.Discard); code == 0 {
		t.Error("stopped server passed the check")
	}
}
