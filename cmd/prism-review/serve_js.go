//go:build js

package main

import (
	"context"
	"fmt"
	"io"
)

// The hosted service runs this command as WebAssembly, where there is no port to listen on.
func serve(_ context.Context, _ []string, stderr io.Writer) int {
	fmt.Fprintln(stderr, "prism-review: serve is not available here")
	return 2
}
