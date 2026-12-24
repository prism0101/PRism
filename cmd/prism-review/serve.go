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

	"github.com/sredeepak/PRism/internal/claude"
	"github.com/sredeepak/PRism/internal/gemini"
	"github.com/sredeepak/PRism/internal/prism"
	"github.com/sredeepak/PRism/web"
)

const (
	keptReviews   = 50 // the oldest finished report makes room for a new one
	waitingLimit  = 10
	requestLimit  = 12_000_000    // two files of up to 5 MB each, as JSON
	fromFiles     = "Local files" // shown where a link would be
	localPolicy   = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
	sendingPrefix = "prism-review: sending" // run writes this just before it asks the model
)

// serve shows the review workspace in a browser on this computer. There is no sign-in, so it answers only to local names.
func serve(ctx context.Context, args []string, stderr io.Writer) int {
	fs := flag.NewFlagSet("prism-review serve", flag.ContinueOnError)
	fs.SetOutput(stderr)
	listen := fs.String("listen", cmp.Or(os.Getenv("PRISM_LISTEN"), "127.0.0.1:8080"), "`address` to listen on (or set PRISM_LISTEN)")
	model := fs.String("model", os.Getenv("PRISM_MODEL"), "send each redacted change to this Claude or Gemini `model` (or set PRISM_MODEL)")
	check := fs.Bool("check", false, "ask the server that is already listening whether it works, then exit")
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
	if *check {
		return answers(*listen, fail)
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

// answers is the container's health check. The image has no other program that could ask.
func answers(listen string, fail func(error) int) int {
	_, port, err := net.SplitHostPort(listen)
	if err != nil {
		return fail(err)
	}
	client := http.Client{Timeout: 2 * time.Second}
	reply, err := client.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/")
	if err != nil {
		return fail(err)
	}
	reply.Body.Close()
	if reply.StatusCode != http.StatusOK {
		return fail(errors.New("the server answered " + reply.Status))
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
	LocalFile      bool            `json:"localFile"`
	Report         json.RawMessage `json:"report,omitempty"`

	files prism.PullRequest // the change itself when it came from files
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
	var in struct{ Do, ID, URL, Metadata, Diff string }
	status, reply := http.StatusBadRequest, any(problem("This is not available when PRism runs on your computer."))
	if r.URL.Query().Get("action") == "review" {
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, requestLimit)).Decode(&in); err != nil {
			reply = problem("The request could not be read. Each file can be up to 5 MB.")
		} else if in.Do == "submit" && (in.Metadata != "" || in.Diff != "") {
			status, reply = d.submitFiles(in.Metadata, in.Diff)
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
	return d.queue(&job{URL: url})
}

func (d *desk) submitFiles(metadata, diff string) (int, any) {
	if strings.TrimSpace(metadata) == "" || strings.TrimSpace(diff) == "" {
		return http.StatusBadRequest, problem("Choose both pr.json and a change.diff that is not empty.")
	}
	change, err := prism.ParseFixture(metadata, diff)
	if err != nil {
		return http.StatusBadRequest, problem("These files cannot be reviewed: " + err.Error() + ".")
	}
	return d.queue(&job{URL: fromFiles, LocalFile: true, files: change})
}

func (d *desk) queue(j *job) (int, any) {
	d.mu.Lock()
	defer d.mu.Unlock()
	waiting := 0
	for _, other := range d.jobs {
		if other.State == "queued" || other.State == "running" {
			if waiting++; other.URL == j.URL && !j.LocalFile {
				return http.StatusOK, map[string]string{"id": other.ID}
			}
		}
	}
	if waiting >= waitingLimit {
		return http.StatusTooManyRequests, problem("Too many reviews are waiting. Start another when one finishes.")
	}
	if len(d.jobs) >= keptReviews {
		for i, old := range d.jobs {
			if old.State == "done" || old.State == "failed" {
				d.jobs = append(d.jobs[:i:i], d.jobs[i+1:]...)
				break
			}
		}
	}
	j.ID, j.Level, j.State, j.Explains, j.Created = rand.Text(), prism.Intermediate, "queued", d.explains(), time.Now().UnixMilli()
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
	var out, log bytes.Buffer
	watch := io.MultiWriter(d.log, &log, writerFunc(func(p []byte) {
		if bytes.HasPrefix(p, []byte(sendingPrefix)) {
			set(func() { j.Stage = "explaining" })
		}
	}))
	code := 0
	if j.LocalFile {
		review := prism.Build(d.ctx, j.files, explainer(d.model, claude.DefaultEffort, watch), j.Level)
		if len(review.Files) == 0 {
			fmt.Fprintln(watch, "prism-review: no changed files were found; use the output of git diff")
			code = 2
		}
		json.NewEncoder(&out).Encode(review)
	} else {
		args := []string{"--format", "json", "--level", j.Level}
		if d.model != "" {
			args = append(args, "--model", d.model)
		}
		code = d.review(d.ctx, append(args, j.URL), &out, watch)
	}
	var report struct {
		Title          string
		Recommendation struct{ Status string }
	}
	err := json.Unmarshal(out.Bytes(), &report)
	set(func() {
		j.Stage, j.files = "", prism.PullRequest{}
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
