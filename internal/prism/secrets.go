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
	// No word boundaries: file names put tokens beside underscores.
	tokens = regexp.MustCompile(`(?:AKIA|ASIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}`)
	// Key text sharing a line with code: whole quoted chunks, and runs longer than rule keywords.
	keyChunk = regexp.MustCompile(`"[A-Za-z0-9+/]{7,}={0,2}(?:\\n)?"|'[A-Za-z0-9+/]{7,}={0,2}(?:\\n)?'|[A-Za-z0-9][A-Za-z0-9+/]{19,}={0,2}`)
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
		var blocks [2]keyBlockState // on the old and new side of the diff
		reported := false           // the current key block already has a hit
		for i := range f.Lines {
			l := &f.Lines[i]
			sides := blocks[:]
			if l.Kind == '+' {
				sides = blocks[1:]
			} else if l.Kind == '-' {
				sides = blocks[:1]
			}
			begins := keyBegin.MatchString(l.Text) && !keyEnd.MatchString(l.Text)
			confidence := ""
			if state := max(sides[0], sides[len(sides)-1]); state != noKey {
				var material bool
				l.Text, material, state = redactKeyLine(l.Text, state)
				if material && !reported {
					confidence = "high" // the BEGIN line may be unchanged, so new key text counts on its own
				}
				for i := range sides {
					sides[i] = state
				}
			}
			if begins {
				for i := range sides {
					sides[i] = inKey
				}
				reported = false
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

// keyBlockState says where a line is relative to a private key. Higher values redact more.
type keyBlockState int

const (
	noKey   keyBlockState = iota
	nearKey               // after BEGIN, but the last line was not pure key text
	inKey                 // every line so far was key text
)

// redactKeyLine redacts a line between BEGIN and END but keeps any code or comment marker beside
// the key, so a reader still sees them. Only END closes the block, because code can build a key
// piece by piece. material reports whether the line held real key text.
func redactKeyLine(text string, state keyBlockState) (out string, material bool, next keyBlockState) {
	key, rest := text, ""
	end := keyEnd.FindStringIndex(text)
	if end != nil {
		key, rest = text[:end[0]], redacted+text[end[1]:]
	}
	material = keyMaterial.MatchString(key)
	pure := keyBody.MatchString(key) && (state == inKey || keyChunk.MatchString(key))
	switch {
	case end != nil && pure:
		return keyRun.ReplaceAllString(key, redacted) + rest, material, noKey
	case end != nil:
		return keyChunk.ReplaceAllString(key, redacted) + rest, material, noKey
	case pure:
		return redacted, material, inKey
	}
	return keyChunk.ReplaceAllString(key, redacted), material, nearKey
}
