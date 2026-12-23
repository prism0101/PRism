package prism

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Line is one diff line. Old or New is 0 when the line is absent on that side.
type Line struct {
	Kind     byte // '+', '-' or ' '
	Text     string
	Old, New int
}

// DiffFile is one changed file. OldPath or NewPath is empty for added or deleted files.
type DiffFile struct {
	OldPath, NewPath string
	Status           string
	Binary           bool
	Sections         []string
	Lines            []Line

	// Parsed hunk boundaries are presentation metadata, not model or JSON data.
	hunkStarts []int
}

// Path is the head path, or the base path for a deleted file.
func (f *DiffFile) Path() string {
	switch {
	case f.NewPath != "":
		return f.NewPath
	case f.OldPath != "":
		return f.OldPath
	}
	return "(unknown path)"
}

func (f *DiffFile) count(kind byte) int {
	n := 0
	for _, l := range f.Lines {
		if l.Kind == kind {
			n++
		}
	}
	return n
}

var (
	hunkHeader  = regexp.MustCompile(`^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$`)
	quotedPaths = regexp.MustCompile(`^("(?:\\.|[^"\\])*") (.+)$`)
)

// plainHeaders are git header lines that need no action.
var plainHeaders = []string{"index ", "old mode ", "new mode ", "similarity index ", "dissimilarity index "}

type diffParser struct {
	rows     []string
	stray    int // number of the last unexpected row, so a run of them warns once
	i        int // next row, which is also the 1-based number of the current one
	files    []*DiffFile
	warnings []string
}

// parseDiff reads a git unified diff. Malformed or truncated input yields warnings, not errors.
func parseDiff(text string) ([]*DiffFile, []string) {
	p := &diffParser{rows: strings.Split(strings.TrimSuffix(text, "\n"), "\n")}
	var cur *DiffFile
	git := false // the current file has a "diff --git" header, so it can have only one "---" line
	start := func(oldPath, newPath string) {
		cur = &DiffFile{OldPath: oldPath, NewPath: newPath, Status: "modified"}
		p.files = append(p.files, cur)
	}
	for p.i < len(p.rows) {
		row := p.rows[p.i]
		p.i++
		trimmed := strings.TrimRight(row, "\r")
		switch {
		case strings.HasPrefix(row, "diff --git "):
			start(headerPaths(strings.TrimPrefix(trimmed, "diff --git ")))
			git = true
		case strings.HasPrefix(row, "--- ") && p.i < len(p.rows) && strings.HasPrefix(p.rows[p.i], "+++ "):
			if cur == nil || len(cur.Lines) > 0 { // plain unified diff without git headers
				if git {
					p.warnf("Unexpected file header in %s at diff line %d; the diff may be damaged.", cur.Path(), p.i)
				}
				start("", "")
				git = false
			}
			cur.setPaths(row[4:], p.rows[p.i][4:])
			p.i++
		case strings.HasPrefix(row, "@@"):
			if cur == nil || !p.readHunk(trimmed, cur) {
				p.warnf("Malformed hunk header at diff line %d; its content was not reviewed.", p.i)
			}
		case cur != nil:
			// Changed lines beyond the declared count land here. Dropping them silently would hide code.
			if !extendedHeader(trimmed, cur) {
				if p.stray != p.i-1 {
					p.warnf("Unexpected content in %s at diff line %d was not reviewed.", cur.Path(), p.i)
				}
				p.stray = p.i
			}
		case strings.TrimSpace(row) != "":
			p.warnf("Unrecognized content at diff line %d was ignored.", p.i)
		}
	}
	if len(p.files) == 0 {
		p.warnf("No changed files could be parsed from the diff.")
	}
	return p.files, p.warnings
}

func (p *diffParser) warnf(format string, args ...any) {
	p.warnings = append(p.warnings, fmt.Sprintf(format, args...))
}

// readHunk consumes exactly the line counts the header declares, so content such as "--- x"
// inside a hunk is never mistaken for a file header. It reports false for a malformed header.
func (p *diffParser) readHunk(header string, f *DiffFile) bool {
	m := hunkHeader.FindStringSubmatch(header)
	if m == nil {
		return false
	}
	var n [4]int // old start, old count, new start, new count
	for i, s := range m[1:5] {
		if s == "" {
			n[i] = 1 // git omits a count of one
			continue
		}
		v, err := strconv.Atoi(s)
		if err != nil {
			return false
		}
		n[i] = v
	}
	oldNo, oldLeft, newNo, newLeft := n[0], n[1], n[2], n[3]
	f.hunkStarts = append(f.hunkStarts, len(f.Lines))
	if m[5] != "" {
		f.Sections = append(f.Sections, m[5])
	}
	for (oldLeft > 0 || newLeft > 0) && p.i < len(p.rows) {
		kind, text := byte(' '), "" // some tools strip the space from blank context lines
		if row := p.rows[p.i]; row != "" {
			kind, text = row[0], row[1:]
		}
		switch {
		case kind == '+' && newLeft > 0:
			f.Lines = append(f.Lines, Line{Kind: '+', Text: text, New: newNo})
			newNo, newLeft = newNo+1, newLeft-1
		case kind == '-' && oldLeft > 0:
			f.Lines = append(f.Lines, Line{Kind: '-', Text: text, Old: oldNo})
			oldNo, oldLeft = oldNo+1, oldLeft-1
		case kind == ' ' && oldLeft > 0 && newLeft > 0:
			f.Lines = append(f.Lines, Line{Kind: ' ', Text: text, Old: oldNo, New: newNo})
			oldNo, newNo, oldLeft, newLeft = oldNo+1, newNo+1, oldLeft-1, newLeft-1
		case kind == '\\': // "\ No newline at end of file"
		default:
			p.warnf("Truncated or malformed hunk in %s near diff line %d.", f.Path(), p.i)
			return true
		}
		p.i++
	}
	if oldLeft > 0 || newLeft > 0 {
		p.warnf("Truncated or malformed hunk in %s near diff line %d.", f.Path(), p.i)
	}
	return true
}

// setPaths applies the "---" and "+++" lines. A blank path is damage, not an added or deleted
// file, so it keeps whatever the git header said.
func (f *DiffFile) setPaths(oldRaw, newRaw string) {
	oldPath, newPath := sidePath(oldRaw), sidePath(newRaw)
	switch {
	case isDevNull(oldRaw):
		f.Status, f.OldPath, f.NewPath = "added", "", newPath
	case isDevNull(newRaw):
		f.Status, f.OldPath, f.NewPath = "deleted", oldPath, ""
	default:
		f.OldPath, f.NewPath = cmp.Or(oldPath, f.OldPath), cmp.Or(newPath, f.NewPath)
	}
}

func isDevNull(raw string) bool { return strings.TrimRight(raw, "\r\t") == "/dev/null" }

// extendedHeader applies a git header line and reports whether the row was expected.
func extendedHeader(row string, f *DiffFile) bool {
	if f.Binary || strings.TrimSpace(row) == "" || strings.HasPrefix(row, `\ No newline`) {
		return true
	}
	if len(f.Lines) > 0 { // headers come before hunks
		return false
	}
	switch {
	case strings.HasPrefix(row, "new file mode"):
		f.Status, f.OldPath = "added", ""
	case strings.HasPrefix(row, "deleted file mode"):
		f.Status, f.NewPath = "deleted", ""
	case strings.HasPrefix(row, "rename from "):
		f.Status, f.OldPath = "renamed", unquote(row[12:])
	case strings.HasPrefix(row, "rename to "):
		f.Status, f.NewPath = "renamed", unquote(row[10:])
	case strings.HasPrefix(row, "copy from "):
		f.Status, f.OldPath = "copied", unquote(row[10:])
	case strings.HasPrefix(row, "copy to "):
		f.Status, f.NewPath = "copied", unquote(row[8:])
	case strings.HasPrefix(row, "Binary files "), strings.HasPrefix(row, "GIT binary patch"):
		f.Binary = true
	default:
		return slices.ContainsFunc(plainHeaders, func(p string) bool { return strings.HasPrefix(row, p) })
	}
	return true
}

// headerPaths reads paths from a "diff --git" line. Ambiguous names are left for later headers.
func headerPaths(rest string) (oldPath, newPath string) {
	if strings.HasPrefix(rest, `"`) {
		if m := quotedPaths.FindStringSubmatch(rest); m != nil {
			return sidePath(m[1]), sidePath(m[2])
		}
		return "", ""
	}
	half := len(rest) / 2
	if half < 2 || rest[half] != ' ' {
		return "", ""
	}
	o, okOld := strings.CutPrefix(rest[:half], "a/")
	n, okNew := strings.CutPrefix(rest[half+1:], "b/")
	if okOld && okNew && o == n {
		return o, n
	}
	return "", ""
}

func sidePath(raw string) string {
	path := unquote(strings.TrimSuffix(strings.TrimRight(raw, "\r"), "\t"))
	if path == "/dev/null" {
		return ""
	}
	if strings.HasPrefix(path, "a/") || strings.HasPrefix(path, "b/") {
		return path[2:]
	}
	return path
}

// unquote decodes git's C-style quoting, used for non-ASCII and special characters.
func unquote(raw string) string {
	if len(raw) < 2 || raw[0] != '"' || raw[len(raw)-1] != '"' {
		return raw
	}
	escapes := map[byte]byte{'n': '\n', 't': '\t', 'r': '\r', 'a': '\a', 'b': '\b', 'f': '\f', 'v': '\v'}
	s := raw[1 : len(raw)-1]
	var out strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] != '\\' || i+1 == len(s) {
			out.WriteByte(s[i])
			continue
		}
		i++
		if i+3 <= len(s) {
			if v, err := strconv.ParseUint(s[i:i+3], 8, 8); err == nil {
				out.WriteByte(byte(v))
				i += 2
				continue
			}
		}
		if c, ok := escapes[s[i]]; ok {
			out.WriteByte(c)
		} else {
			out.WriteByte(s[i])
		}
	}
	return strings.ToValidUTF8(out.String(), "\uFFFD")
}
