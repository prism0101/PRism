// Package web shares the hosted workspace with the standalone local server.
package web

import _ "embed"

// Workspace is the HTML shell before deployment-specific controls are added.
//
//go:embed workspace.html
var Workspace string
