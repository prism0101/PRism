// Command prism-review reviews a local PR fixture. It is read-only: it never posts, approves or merges.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"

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
	learn := fs.Bool("learn", false, "add learning notes (JSON always has them)")
	response := fs.String("model-response", "", "replay a saved model response from this `file`")
	head := fs.String("expect-head", "", "fail if the fixture is for another head `SHA`")
	fs.Usage = func() {
		fmt.Fprintln(stderr, "Usage: prism-review [options] DIR\n\nDIR holds pr.json and change.diff.")
		fs.PrintDefaults()
	}

	// The flag package stops at the first positional argument; keep going so order does not matter.
	var dirs []string
	for rest := args; ; {
		if err := fs.Parse(rest); errors.Is(err, flag.ErrHelp) {
			return 0
		} else if err != nil {
			return 2
		}
		if fs.NArg() == 0 {
			break
		}
		dirs, rest = append(dirs, fs.Arg(0)), fs.Args()[1:]
	}
	fail := func(err error) int {
		fmt.Fprintln(stderr, "prism-review:", err)
		return 2
	}
	if len(dirs) != 1 {
		fs.Usage()
		return 2
	}
	if *format != "markdown" && *format != "json" {
		return fail(fmt.Errorf("unknown format %q", *format))
	}

	pr, err := prism.FixtureSource{Dir: dirs[0]}.Load()
	if err != nil {
		return fail(err)
	}
	if *head != "" && *head != pr.HeadSHA {
		return fail(fmt.Errorf("stale input: fixture head is %s, expected %s", pr.HeadSHA, *head))
	}
	var model prism.Model
	if *response != "" {
		model = prism.RecordedModel{Path: *response}
	}
	review := prism.Build(ctx, pr, model)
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
