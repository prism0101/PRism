//go:build !js

package main

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/sredeepak/PRism/internal/gemini"
	"github.com/sredeepak/PRism/web"
)

const (
	keptReviews   = 50 // the oldest finished report makes room for a new one
	waitingLimit  = 10
	localPolicy   = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
	sendingPrefix = "prism-review: sending" // run writes this just before it asks the model
)

// serve shows the review workspace in a browser on this computer. There is no sign-in, so it answers only to local names.
func serve(ctx context.Context, args []string, stderr io.Writer) int {
	fs := flag.NewFlagSet("prism-review serve", flag.ContinueOnError)
	fs.SetOutput(stderr)
	listen := fs.String("listen", cmp.Or(os.Getenv("PRISM_LISTEN"), "127.0.0.1:8080"), "`address` to listen on (or set PRISM_LISTEN)")
	model := fs.String("model", os.Getenv("PRISM_MODEL"), "send each redacted change to this Claude or Gemini `model` (or set PRISM_MODEL)")
	if err := fs.Parse(args); errors.Is(err, flag.ErrHelp) {
		return 0
	} else if err != nil {
		return 2
	}
	fail := func(err error) int {
		fmt.Fprintln(stderr, "prism-review:", err)
		return 2
	}
	if fs.NArg() > 0 {
		return fail(fmt.Errorf("serve takes no arguments, got %q", fs.Arg(0)))
	}
	if !knownModel(*model) {
		return fail(fmt.Errorf("unknown model %q: only Claude and Gemini models are supported so far", *model))
	}
	listener, err := net.Listen("tcp", *listen)
	if err != nil {
		return fail(err)
	}
	d := newDesk(ctx, *model, stderr)
	server := &http.Server{Handler: d.handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 20 * time.Second, IdleTimeout: time.Minute}
	go func() {
		<-ctx.Done()
		stop, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		server.Shutdown(stop)
	}()
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	fmt.Fprintf(stderr, "prism-review: listening on port %s. Open http://localhost:%s\n", port, port)
	if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		return fail(err)
	}
	return 0
}

// job is one review, named and shaped the way the workspace page expects.
type job struct {
	ID             string          `json:"id"`
	URL            string          `json:"url"`
	Level          string          `json:"level"`
	State          string          `json:"state"` // queued, running, done or failed
	Stage          string          `json:"stage"`
	Title          string          `json:"title"`
	Recommendation string          `json:"recommendation"`
	Error          string          `json:"error"`
	Explains       string          `json:"explains"`
	Created        int64           `json:"created"`
	Report         json.RawMessage `json:"report,omitempty"`
}

// desk runs reviews one at a time and keeps them in memory only.
type desk struct {
	ctx    context.Context
	model  string
	log    io.Writer
	review func(ctx context.Context, args []string, stdout, stderr io.Writer) int
	turn   sync.Mutex // held by the review that is running

	mu   sync.Mutex
	jobs []*job // newest last
}

func newDesk(ctx context.Context, model string, log io.Writer) *desk {
	return &desk{ctx: ctx, model: model, log: log, review: run}
}

func (d *desk) explains() string {
	switch {
	case d.model == "":
		return ""
	case gemini.ValidModel(d.model):
		return "Gemini"
	}
	return "Claude"
}

func (d *desk) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, page)
	})
	mux.HandleFunc("POST /api/auth", d.api)
	sameOrigin := http.NewCrossOriginProtection().Handler(mux)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", localPolicy)
		h.Set("Referrer-Policy", "same-origin")
		h.Set("X-Content-Type-Options", "nosniff")
		// Another website can point its own name at this computer. Its page would then share our origin and could
		// read private reviews, so only names that always mean this computer are answered.
		if !localName(r.Host) {
			http.Error(w, "PRism has no sign-in, so it only answers to localhost.", http.StatusForbidden)
			return
		}
		sameOrigin.ServeHTTP(w, r)
	})
}

func localName(host string) bool {
	if name, _, err := net.SplitHostPort(host); err == nil {
		host = name
	}
	return host == "localhost" || host == "127.0.0.1" || strings.Trim(host, "[]") == "::1"
}

// page is the website's workspace with its placeholders filled in for one local reader.
var page = strings.NewReplacer(
	"<!--account-->", "<strong>On this computer</strong><br>No account needed",
	"<!--initial-->", "P",
	"/*local*/false", "true",
).Replace(web.Workspace)

func (d *desk) api(w http.ResponseWriter, r *http.Request) {
	var in struct{ Do, ID, URL string }
	status, reply := http.StatusBadRequest, any(problem("This is not available when PRism runs on your computer."))
	if r.URL.Query().Get("action") == "review" {
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4000)).Decode(&in); err != nil {
			reply = problem("The request could not be read.")
		} else if in.Do == "submit" {
			status, reply = d.submit(in.URL)
		} else if in.Do == "read" {
			status, reply = d.read(in.ID)
		} else if in.Do == "list" {
			status, reply = d.list()
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(reply)
}

func problem(text string) map[string]string { return map[string]string{"error": text} }

func (d *desk) submit(url string) (int, any) {
	// Only links: a path here would let the page read files on this computer.
	url = strings.TrimSpace(url)
	if !strings.HasPrefix(url, "https://") {
		return http.StatusBadRequest, problem("Enter a GitHub pull request or GitLab merge request link.")
	}
	if _, err := open(url, io.Discard); err != nil {
		return http.StatusBadRequest, problem("This is " + err.Error() + ".")
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	waiting := 0
	for _, j := range d.jobs {
		if j.State == "queued" || j.State == "running" {
			if waiting++; j.URL == url {
				return http.StatusOK, map[string]string{"id": j.ID}
			}
		}
	}
	if waiting >= waitingLimit {
		return http.StatusTooManyRequests, problem("Too many reviews are waiting. Start another when one finishes.")
	}
	if len(d.jobs) >= keptReviews {
		for i, j := range d.jobs {
			if j.State == "done" || j.State == "failed" {
				d.jobs = append(d.jobs[:i:i], d.jobs[i+1:]...)
				break
			}
		}
	}
	j := &job{ID: rand.Text(), URL: url, Level: "intermediate", State: "queued", Explains: d.explains(), Created: time.Now().UnixMilli()}
	d.jobs = append(d.jobs, j)
	go d.work(j)
	return http.StatusAccepted, map[string]string{"id": j.ID}
}

func (d *desk) read(id string) (int, any) {
	d.mu.Lock()
	defer d.mu.Unlock()
	for _, j := range d.jobs {
		if j.ID == id {
			return http.StatusOK, *j
		}
	}
	return http.StatusNotFound, problem("This review was not found. Reviews are kept until PRism stops.")
}

func (d *desk) list() (int, any) {
	d.mu.Lock()
	defer d.mu.Unlock()
	rows := make([]job, 0, len(d.jobs))
	for _, j := range d.jobs {
		row := *j
		row.Report = nil
		rows = append(rows, row)
	}
	return http.StatusOK, map[string]any{"explains": d.explains(), "reviews": rows}
}

// work runs the same command a terminal would, so both give the same report.
func (d *desk) work(j *job) {
	d.turn.Lock()
	defer d.turn.Unlock()
	set := func(change func()) {
		d.mu.Lock()
		defer d.mu.Unlock()
		change()
	}
	set(func() { j.State = "running" })
	args := []string{"--format", "json", "--level", j.Level}
	if d.model != "" {
		args = append(args, "--model", d.model)
	}
	var out, log bytes.Buffer
	code := d.review(d.ctx, append(args, j.URL), &out, io.MultiWriter(d.log, &log, writerFunc(func(p []byte) {
		if bytes.HasPrefix(p, []byte(sendingPrefix)) {
			set(func() { j.Stage = "explaining" })
		}
	})))
	var report struct {
		Title          string
		Recommendation struct{ Status string }
	}
	err := json.Unmarshal(out.Bytes(), &report)
	set(func() {
		j.Stage = ""
		if code != 0 || err != nil {
			lines := strings.Split(strings.TrimSpace(log.String()), "\n")
			j.State, j.Error = "failed", cmp.Or(strings.TrimPrefix(lines[len(lines)-1], "prism-review: "), "The review did not finish.")
			return
		}
		j.State, j.Title, j.Recommendation, j.Report = "done", report.Title, report.Recommendation.Status, out.Bytes()
	})
}

type writerFunc func([]byte)

func (f writerFunc) Write(p []byte) (int, error) { f(p); return len(p), nil }
