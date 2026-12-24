// Command prism-local serves the PRism workspace without a hosted account.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/sredeepak/PRism/internal/github"
	"github.com/sredeepak/PRism/internal/gitlab"
	"github.com/sredeepak/PRism/internal/prism"
	"github.com/sredeepak/PRism/web"
)

//go:embed client.js
var client string

//go:embed controls.html
var controls string

func main() {
	addr := flag.String("listen", "127.0.0.1:8080", "HTTP listen address")
	health := flag.Bool("healthcheck", false, "probe the container's HTTP listener")
	flag.Parse()
	if *health {
		c := http.Client{Timeout: 2 * time.Second}
		res, err := c.Get("http://127.0.0.1:8080/healthz")
		if err != nil || res.StatusCode != 200 {
			os.Exit(1)
		}
		res.Body.Close()
		return
	}
	srv := &http.Server{Addr: *addr, Handler: handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 120 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("PRism local workspace listening on %s", *addr)
	log.Fatal(srv.ListenAndServe())
}

type input struct {
	URL      string `json:"url"`
	Metadata string `json:"metadata"`
	Diff     string `json:"diff"`
}

func load(ctx context.Context, in input) (prism.PullRequest, error) {
	var none prism.PullRequest
	if in.URL == "" {
		if strings.TrimSpace(in.Diff) == "" || in.Metadata == "" {
			return none, errors.New("Select both pr.json and a nonempty change.diff.")
		}
		pr, err := prism.ParseFixture(in.Metadata, in.Diff)
		if err != nil {
			return none, errors.New("Check pr.json for a title, full base_sha and head_sha, and valid checks. Each file must be 5 MB or smaller.")
		}
		return pr, nil
	}
	if in.Metadata != "" || in.Diff != "" || len(in.URL) > 2048 || strings.ContainsAny(in.URL, "?#") {
		return none, errors.New("Use only a public PR or MR link.")
	}
	// Existing adapters enforce fixed upstream hosts and restrict redirects.
	// Do not inherit any developer tokens from the process environment.
	var src prism.Source
	var err error
	if strings.HasPrefix(in.URL, "https://gitlab.com/") {
		src, err = gitlab.New(in.URL, "", io.Discard)
	} else {
		src, err = github.New(in.URL, "", io.Discard)
	}
	if err != nil {
		return none, errors.New("Enter a public GitHub PR or GitLab MR URL.")
	}
	pr, err := src.Load(ctx)
	if err != nil {
		return none, errors.New("Could not load the public change. Check the link, connectivity and host rate limits, or use local files.")
	}
	return pr, nil
}

func localHost(host string) bool {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]"
}

func handler() http.Handler {
	page := strings.NewReplacer("<!--local-form-->", controls, "/*local-client*/", client, "<!--account-->", "Local workspace", "<!--initial-->", "L").Replace(web.Workspace)
	slots := make(chan struct{}, 2)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
		if !localHost(r.Host) {
			http.Error(w, "Use localhost or 127.0.0.1", 403)
			return
		}
		switch r.URL.Path {
		case "/healthz":
			io.WriteString(w, "ok\n")
			return
		case "/":
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.WriteHeader(405)
				return
			}
			h.Set("Content-Type", "text/html; charset=utf-8")
			io.WriteString(w, page)
			return
		case "/api/local":
		default:
			http.NotFound(w, r)
			return
		}
		h.Set("Content-Type", "application/json")
		fail := func(status int, msg string) {
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(map[string]string{"error": msg})
		}
		if r.Method != http.MethodPost {
			fail(405, "POST required.")
			return
		}
		if r.Header.Get("Origin") != "http://"+r.Host {
			fail(403, "Use this local workspace to submit a review.")
			return
		}
		if typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); typ != "application/json" {
			fail(415, "Expected JSON.")
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			fail(429, "Two reviews are in progress. Try again shortly.")
			return
		}
		var in input
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 12_000_000))
		d.DisallowUnknownFields()
		if d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
			fail(400, "Invalid or oversized input. Check your files.")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
		defer cancel()
		pr, err := load(ctx, in)
		if err != nil {
			fail(400, err.Error())
			return
		}
		result := prism.Build(ctx, pr, nil, "")
		if len(result.Files) == 0 {
			fail(422, "No reviewable files found. Use git diff output with file headers.")
			return
		}
		json.NewEncoder(w).Encode(result)
	})
}
