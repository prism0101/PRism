// Package web holds the review workspace page, so prism-review can serve it without a website.
package web

import _ "embed"

// Workspace is the page in workspace.html, before its placeholders are filled in.
//
//go:embed workspace.html
var Workspace string
