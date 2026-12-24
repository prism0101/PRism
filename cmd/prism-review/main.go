// Command prism-review reviews a GitHub pull request, a GitLab merge request or a local fixture. It is read-only: it never
// posts, approves or merges. It uses the network only for a URL or when --model is given. "prism-review serve" shows the same
// reviews in a browser on this computer.
package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/signal"
	"slices"
	"strings"
	"syscall"

	"github.com/prism0101/PRism/internal/claude"
	"github.com/prism0101/PRism/internal/gemini"
	"github.com/prism0101/PRism/internal/github"
	"github.com/prism0101/PRism/internal/gitlab"
	"github.com/prism0101/PRism/internal/prism"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if len(os.Args) > 1 && os.Args[1] == "serve" {
		os.Exit(serve(ctx, os.Args[2:], os.Stderr))
	}
	os.Exit(run(ctx, os.Args[1:], os.Stdout, os.Stderr))
}

// open picks the code host from the link.
func open(link string, log io.Writer) (prism.Source, error) {
	if u, _ := url.Parse(link); u != nil && strings.HasSuffix(u.Host, "gitlab.com") {
		return gitlab.New(link, os.Getenv("GITLAB_TOKEN"), log)
	}
	token := cmp.Or(os.Getenv("GH_TOKEN"), os.Getenv("GITHUB_TOKEN")) // same order as the gh CLI
	return github.New(link, token, log)
}

// explainer returns the model to ask, or nil without a name. It says what is sent where before anything is.
func explainer(name, effort string, log io.Writer) prism.Model {
	switch {
	case name == "":
		return nil
	case gemini.ValidModel(name):
		fmt.Fprintf(log, "prism-review: sending the redacted change to the Gemini API (%s)\n", name)
		return gemini.New(name, effort, os.Getenv("GEMINI_API_KEY"), log)
	}
	fmt.Fprintf(log, "prism-review: sending the redacted change to the Claude API (%s)\n", name)
	return claude.New(name, effort, log)
}

func knownModel(name string) bool {
	return name == "" || strings.HasPrefix(name, "claude-") || gemini.ValidModel(name)
}

// run returns 0 whenever a review is produced, whatever it recommends, and 2 for invalid input.
func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("prism-review", flag.ContinueOnError)
	fs.SetOutput(stderr)
	format := fs.String("format", "markdown", "output format: markdown or json")
	detail := fs.Bool("detail", true, "include available learning notes in the Markdown walkthrough by default")
	learn := fs.Bool("learn", false, "legacy override for --detail (JSON always includes available notes)")
	level := fs.String("level", "", "who the model explains to: "+strings.Join(prism.Levels, ", ")+" (default "+prism.Intermediate+"); it does not change the risks it is asked for")
	response := fs.String("model-response", "", "replay a saved model response from this `file`")
	modelName := fs.String("model", "", "send the redacted change to this Claude or Gemini `model`")
	same := fs.String("same-risks-as", "", "keep the risks and findings of this earlier JSON review `file` of the same commit, and only reword them; - reads standard input")
	effort := fs.String("effort", claude.DefaultEffort, "how hard the model thinks: "+strings.Join(claude.Efforts, ", "))
	head := fs.String("expect-head", "", "fail if the change is at another head `SHA`")
	fs.Usage = func() {
		fmt.Fprintln(stderr, "Usage: prism-review [options] URL|DIR\n       prism-review serve [--listen ADDRESS] [--model MODEL]\n\nURL is https://github.com/OWNER/REPO/pull/NUMBER or\nhttps://gitlab.com/GROUP/PROJECT/-/merge_requests/NUMBER. DIR holds pr.json and change.diff.")
		fs.PrintDefaults()
	}

	// The flag package stops at the first positional argument; keep going so order does not matter.
	var inputs []string
	for rest := args; ; {
		if err := fs.Parse(rest); errors.Is(err, flag.ErrHelp) {
			return 0
		} else if err != nil {
			return 2
		}
		if fs.NArg() == 0 {
			break
		}
		inputs, rest = append(inputs, fs.Arg(0)), fs.Args()[1:]
	}
	fail := func(err error) int {
		fmt.Fprintln(stderr, "prism-review:", err)
		return 2
	}
	if len(inputs) != 1 {
		fs.Usage()
		return 2
	}
	if *format != "markdown" && *format != "json" {
		return fail(fmt.Errorf("unknown format %q", *format))
	}

	switch {
	case *modelName != "" && *response != "":
		return fail(errors.New("use either --model or --model-response, not both"))
	case !knownModel(*modelName):
		return fail(fmt.Errorf("unknown model %q: only Claude and Gemini models are supported so far", *modelName))
	case *same != "" && *modelName == "" && *response == "":
		return fail(errors.New("--same-risks-as needs --model or --model-response"))
	case *level != "" && !slices.Contains(prism.Levels, *level):
		return fail(fmt.Errorf("unknown level %q: use %s", *level, strings.Join(prism.Levels, ", ")))
	case !claude.ValidEffort(*effort):
		return fail(fmt.Errorf("unknown effort %q", *effort))
	}

	// Preserve explicit legacy level and learn flags for existing scripts.
	var hasLearn, hasDetail bool
	fs.Visit(func(f *flag.Flag) {
		hasLearn = hasLearn || f.Name == "learn"
		hasDetail = hasDetail || f.Name == "detail"
	})
	if !hasLearn {
		*learn = *detail
		if !hasDetail && *level != "" {
			*learn = *level == prism.Beginner
		}
	}

	var earlier *prism.Review
	if *same != "" {
		file := os.Stdin
		if *same != "-" {
			var err error
			if file, err = os.Open(*same); err != nil {
				return fail(err)
			}
			defer file.Close()
		}
		var err error
		if earlier, err = prism.ReadReview(file); err != nil {
			return fail(err)
		}
	}

	var source prism.Source = prism.FixtureSource{Dir: inputs[0]}
	if strings.Contains(inputs[0], "://") {
		var err error
		if source, err = open(inputs[0], stderr); err != nil {
			return fail(err)
		}
	}
	pr, err := source.Load(ctx)
	if err != nil {
		return fail(err)
	}
	if *head != "" && *head != pr.HeadSHA {
		return fail(fmt.Errorf("stale input: head is %s, expected %s", pr.HeadSHA, *head))
	}
	var model prism.Model
	if *response != "" {
		model = prism.RecordedModel{Path: *response}
	} else {
		model = explainer(*modelName, *effort, stderr)
	}
	review := prism.BuildLike(ctx, pr, model, *level, earlier)
	if *format == "json" {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		err = enc.Encode(review)
	} else {
		_, err = io.WriteString(stdout, prism.Markdown(review, *learn))
	}
	if err != nil {
		return fail(err)
	}
	return 0
}
