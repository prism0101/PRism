// Command prism-review reviews a GitHub pull request, a GitLab merge request or a local fixture. It is read-only: it never
// posts, approves or merges. It uses the network only for a URL or when --model is given.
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

	"github.com/sredeepak/PRism/internal/claude"
	"github.com/sredeepak/PRism/internal/gemini"
	"github.com/sredeepak/PRism/internal/github"
	"github.com/sredeepak/PRism/internal/gitlab"
	"github.com/sredeepak/PRism/internal/prism"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	os.Exit(run(ctx, os.Args[1:], os.Stdout, os.Stderr))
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
		fmt.Fprintln(stderr, "Usage: prism-review [options] URL|DIR\n\nURL is https://github.com/OWNER/REPO/pull/NUMBER or\nhttps://gitlab.com/GROUP/PROJECT/-/merge_requests/NUMBER. DIR holds pr.json and change.diff.")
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
	case *modelName != "" && !strings.HasPrefix(*modelName, "claude-") && !gemini.ValidModel(*modelName):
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
		if u, _ := url.Parse(inputs[0]); u != nil && strings.HasSuffix(u.Host, "gitlab.com") {
			source, err = gitlab.New(inputs[0], os.Getenv("GITLAB_TOKEN"), stderr)
		} else {
			token := cmp.Or(os.Getenv("GH_TOKEN"), os.Getenv("GITHUB_TOKEN")) // same order as the gh CLI
			source, err = github.New(inputs[0], token, stderr)
		}
		if err != nil {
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
	} else if gemini.ValidModel(*modelName) {
		fmt.Fprintf(stderr, "prism-review: sending the redacted change to the Gemini API (%s)\n", *modelName)
		model = gemini.New(*modelName, *effort, os.Getenv("GEMINI_API_KEY"), stderr)
	} else if *modelName != "" {
		fmt.Fprintf(stderr, "prism-review: sending the redacted change to the Claude API (%s)\n", *modelName)
		model = claude.New(*modelName, *effort, stderr)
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
