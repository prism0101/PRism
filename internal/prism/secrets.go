package prism

import "regexp"

const redacted = "[REDACTED]"

var (
	keyBegin = regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----`)
	keyEnd   = regexp.MustCompile(`-----END [A-Z ]*PRIVATE KEY-----`)
	// An unterminated key is redacted to the end of the text.
	keyBlock = regexp.MustCompile(`(?s)-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\z)`)
	// Lines that can be PEM content, allowing for quoting or comment markers around them (\x60 is a
	// backtick). Anything else ends the key, so a stray BEGIN cannot hide later code from the rules.
	keyBody = regexp.MustCompile(`^[\s"'\x60+,;#>|-]*(?:[A-Za-z0-9+/]*={0,2}|(?:Proc-Type|DEK-Info):.*)(?:\\n)?[\s"'\x60+,;)\\]*$`)
	tokens  = regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b`)
	// name = "value" in code or config.
	assigned = regexp.MustCompile(`(?i)((?:password|passwd|secret|token|api_?key|access_?key)[\w-]{0,40}["']?\s{0,20}(?:=>|:=|[:=])\s{0,20})(?:"[^"]{8,}"|'[^']{8,}')`)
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
			text, confidence = re.ReplaceAllString(text, with), level
		}
	}
	replace(assigned, `${1}"`+redacted+`"`, "medium")
	if config {
		replace(unquoted, `${1}`+redacted, "medium")
	}
	replace(tokens, redacted, "high")
	replace(keyBlock, redacted, "high")
	return text, confidence
}

func redactText(text string) string {
	out, _ := redact(text, false)
	return out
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
		for i := range f.Lines {
			l := &f.Lines[i]
			onOld, onNew := l.Kind != '+', l.Kind != '-'
			ends := keyEnd.MatchString(l.Text)
			if (onOld && inOld || onNew && inNew) && (ends || keyBody.MatchString(l.Text)) {
				l.Text = redacted
				if ends {
					inOld, inNew = inOld && !onOld, inNew && !onNew
				}
				continue
			}
			begins := keyBegin.MatchString(l.Text) && !ends
			if onOld {
				inOld = begins
			}
			if onNew {
				inNew = begins
			}
			var confidence string
			l.Text, confidence = redact(l.Text, config)
			if confidence != "" && l.Kind == '+' {
				hits = append(hits, secretHit{f, *l, confidence})
			}
		}
	}
	return hits
}
