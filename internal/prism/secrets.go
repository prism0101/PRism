package prism

import (
	"cmp"
	"fmt"
	"regexp"
	"strings"
)

const redacted = "[REDACTED]"

var (
	keyBegin = regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----`)
	keyEnd   = regexp.MustCompile(`-----END [A-Z ]*PRIVATE KEY-----`)
	// An unterminated key is redacted to the end of the text.
	keyBlock = regexp.MustCompile(`(?s)-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\z)`)
	// Lines that can be PEM content, allowing for quoting or comment markers around them (\x60 is a
	// backtick). Anything else ends the key, so a stray BEGIN does not blank out the code after it.
	keyBody = regexp.MustCompile(`^[\s"'\x60+,;#>|-]*(?:[A-Za-z0-9+/]*={0,2}|(?:Proc-Type|DEK-Info):.*)(?:\\n)?[\s"'\x60+,;)\\]*$`)
	tokens  = regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b`)
	// Key text sharing a line with code: whole quoted chunks, and runs longer than rule keywords.
	keyChunk = regexp.MustCompile(`"[A-Za-z0-9+/]+={0,2}(?:\\n)?"|'[A-Za-z0-9+/]+={0,2}(?:\\n)?'|[A-Za-z0-9][A-Za-z0-9+/]{19,}={0,2}`)
	// Any key text on a line that holds nothing else, leaving comment markers and quotes in place.
	keyRun = regexp.MustCompile(`[A-Za-z0-9][A-Za-z0-9+/]*={0,2}`)
	// Enough encoded text to be a key rather than an ordinary identifier.
	keyMaterial = regexp.MustCompile(`[A-Za-z0-9+/]{40,}`)
	// name = "value" in code or config. Escaped quotes stay inside the value, and a value with no
	// closing quote is redacted to the end of its line.
	assigned = regexp.MustCompile(`(?im)((?:password|passwd|secret|token|api_?key|access_?key)[\w-]{0,40}["']?\s{0,20}(?:=>|:=|[:=])\s{0,20})(?:"(?:[^"\\]|\\(?s:.)){8,}"|'(?:[^'\\]|\\(?s:.)){8,}'|"(?:[^"\\\n]|\\.){8,}\\?$|'(?:[^'\\\n]|\\.){8,}\\?$)`)
	// Config files often leave values unquoted. References such as ${VAR} are not secrets.
	unquoted   = regexp.MustCompile(`(?i)^(\s*(?:export\s+|-\s+)?[\w.-]{0,60}(?:password|passwd|secret|token|api_?key|access_?key)\s*[:=]\s*)[^\s$<{!&*"'\[|]\S{7,}`)
	configName = regexp.MustCompile(`(?i)(?:^|/)\.env[^/]*$|\.(?:env|ya?ml|properties|ini|cfg|conf)$`)
)

type secretHit struct {
	file       *DiffFile
	line       Line
	confidence string
}

// redact returns the text without likely secrets, and the confidence of the strongest match, or "".
func redact(text string, config bool) (string, string) {
	confidence := ""
	replace := func(re *regexp.Regexp, with, level string) {
		if re.MatchString(text) {
			text = re.ReplaceAllString(text, with)
			if confidence != "high" {
				confidence = level
			}
		}
	}
	replace(keyBlock, redacted, "high") // first, before another pattern can consume its BEGIN marker
	replace(assigned, `${1}"`+redacted+`"`, "medium")
	if config {
		replace(unquoted, `${1}`+redacted, "medium")
	}
	replace(tokens, redacted, "high")
	return text, confidence
}

func redactText(text string) string {
	out, _ := redact(text, false)
	return out
}

// redactPaths replaces credentials in file names and reports how many names it changed. Different
// names stay different, so a citation still points at one file.
func redactPaths(files []*DiffFile) int {
	taken, aliases := map[string]bool{}, map[string]string{}
	for _, f := range files {
		taken[f.OldPath], taken[f.NewPath] = true, true
	}
	alias := func(path string) string {
		safe := redactText(path)
		if safe == path {
			return path
		}
		if aliases[path] == "" {
			name := safe
			for n := 2; taken[name]; n++ {
				name = strings.Replace(safe, redacted, fmt.Sprintf("[REDACTED-%d]", n), 1) // keeps the file extension
			}
			taken[name], aliases[path] = true, name
		}
		return aliases[path]
	}
	for _, f := range files {
		f.OldPath, f.NewPath = alias(f.OldPath), alias(f.NewPath)
	}
	return len(aliases)
}

// redactFiles redacts in place and returns the added lines that held a likely secret.
func redactFiles(files []*DiffFile) []secretHit {
	var hits []secretHit
	for _, f := range files {
		for i, s := range f.Sections {
			f.Sections[i] = redactText(s)
		}
		config := configName.MatchString(f.Path())
		inOld, inNew := false, false // inside a key block on each side of the diff
		reported := false            // the current key block already has a hit
		for i := range f.Lines {
			l := &f.Lines[i]
			onOld, onNew := l.Kind != '+', l.Kind != '-'
			confidence := ""
			body := false // the line continues the key block
			if onOld && inOld || onNew && inNew {
				var material bool
				l.Text, material, body = redactKeyLine(l.Text)
				if material && !reported {
					confidence = "high" // the BEGIN line may be unchanged, so new key text counts on its own
				}
			}
			if !body {
				begins := keyBegin.MatchString(l.Text) && !keyEnd.MatchString(l.Text)
				if onOld {
					inOld = begins
				}
				if onNew {
					inNew = begins
				}
				if begins {
					reported = false
				}
			}
			var found string
			l.Text, found = redact(l.Text, config)
			confidence = cmp.Or(confidence, found)
			if confidence != "" && l.Kind == '+' {
				hits = append(hits, secretHit{f, *l, confidence})
				reported = true
			}
		}
	}
	return hits
}

// redactKeyLine redacts a line inside a key block but keeps any code or comment marker beside the
// key, so a reader still sees them. It reports whether the line held real key text, and whether
// the block goes on after it.
func redactKeyLine(text string) (out string, material, goesOn bool) {
	key, rest := text, ""
	end := keyEnd.FindStringIndex(text)
	if end != nil {
		key, rest = text[:end[0]], redacted+text[end[1]:]
	}
	material = keyMaterial.MatchString(key)
	if !keyBody.MatchString(key) {
		return keyChunk.ReplaceAllString(key, redacted) + rest, material, material && end == nil
	}
	if end == nil {
		return redacted, material, true
	}
	return keyRun.ReplaceAllString(key, redacted) + rest, material, false
}
