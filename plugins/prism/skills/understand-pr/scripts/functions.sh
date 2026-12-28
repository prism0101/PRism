# Finds functions by their text. Read by the other scripts, not run by itself.

# The name a line defines, or nothing. Patterns, not a parser: enough to find functions in common languages.
NAMES='
function defines(s, path,   t) {
  t = s
  if (path ~ /\.go$/) { if (s !~ /^func /) return ""; sub(/^func (\([^)]*\) )?/, "", t) }
  else if (path ~ /\.py$/) { if (s !~ /^[ \t]*(async )?(def|class) /) return ""; sub(/^[ \t]*(async )?(def|class) /, "", t) }
  else if (path ~ /\.rs$/) { if (s !~ /^[ \t]*(pub(\([a-z]*\))? )?((async|const|unsafe) )*(fn|struct|enum|trait) /) return ""; sub(/^.*(fn|struct|enum|trait) /, "", t) }
  else if (path ~ /\.rb$/) { if (s !~ /^[ \t]*(def|class|module) /) return ""; sub(/^[ \t]*(def|class|module) (self\.)?/, "", t) }
  else if (path ~ /\.(js|jsx|mjs|cjs|ts|tsx)$/) {
    if (s ~ /^[ \t]*(if|for|while|switch|catch|return|else|do|try|await|throw|new)[^A-Za-z0-9_]/) return ""
    if (s ~ /^[ \t]*(export |default |async |abstract |declare )*(function\*?|class|interface|enum) ?[A-Za-z_$]/) sub(/^[ \t]*(export |default |async |abstract |declare )*(function\*?|class|interface|enum) ?/, "", t)
    else if (s ~ /^[ \t]*(export )?(const|let|var) [A-Za-z0-9_$]+[^=]*= *(async *)?(\(|function|[A-Za-z0-9_$]+ *=>)/) sub(/^[ \t]*(export )?(const|let|var) /, "", t)
    else if (s ~ /^[ \t]+((async|static|get|set|public|private|protected|readonly|override) |\*)*#?[A-Za-z_$][A-Za-z0-9_$]*(<[^(]*>)?\(.*\{ *$/) sub(/^[ \t]+((async|static|get|set|public|private|protected|readonly|override) |\*)*#?/, "", t)
    else return "" }
  else if (path ~ /\.(java|kt|kts|cs|php|swift|scala|c|cc|cpp|h|hpp)$/) {
    if (s ~ /^[ \t]*(if|for|while|switch|catch|return|else|do|try|throw|new|case)[^A-Za-z0-9_]/ || s ~ /;[ \t]*$/ || s !~ /[A-Za-z_][A-Za-z0-9_]*[ \t]*\(/ || s !~ /^[ \t]*[A-Za-z_@]/) return ""
    if (s !~ /(^|[ \t])(fun|func|def|function|public|private|protected|internal|static|void|override|inline|const|auto|int|bool|template)[ \t<]/ && s !~ /^[A-Za-z_].*[ \t*&]+[A-Za-z_~][A-Za-z0-9_:~]*\(/) return ""
    sub(/[ \t]*\(.*$/, "", t); sub(/^.*[ \t*&>]/, "", t); sub(/^.*::/, "", t) }
  else return ""
  if (!match(t, /^[A-Za-z_$][A-Za-z0-9_$]*/)) return ""
  return substr(t, 1, RLENGTH)
}
function indent(s) { match(s, /^[ \t]*/); return RLENGTH }'

# Prints the function around a line, or with a name, numbered.
function_at() { # commit path line name
  git cat-file blob "$1:$2" 2>/dev/null | awk -v path="$2" -v want="$3" -v name="$4" "$NAMES"'
    { text[NR] = $0 }
    END {
      if (name != "") { for (i = 1; i <= NR; i++) if (defines(text[i], path) == name) { want = i; break } if (!want) { print "No function " name " in " path; exit } }
      for (s = want; s > 0 && !(defines(text[s], path) != "" && (s == want || text[want] ~ /^[ \t]*$/ || indent(text[s]) < indent(text[want]) || text[want] ~ /^[ \t]*[})]/)); s--);
      if (s < 1) { s = want > 10 ? want - 10 : 1; e = want + 10 }
      else { k = indent(text[s]); for (e = s + 1; e <= NR; e++) { if (text[e] ~ /^[ \t]*$/ || indent(text[e]) > k || text[e] ~ /^[ \t]*\{[ \t]*$/) continue; if (text[e] ~ /^[ \t]*[])}]/) { if (text[e] ~ /[{:(]$/) continue; break } e--; break } }
      if (e > NR) e = NR
      print path; from = s
      if (e - s > 160) { a = want - 40 > s ? want - 40 : s; for (i = s; i < s + 3 && i < a; i++) printf "%6d  %s\n", i, text[i]; if (a > s + 3) print "     ..."; from = a > s + 3 ? a : (a > s ? s + 3 : s); if (e > a + 110) { cut = e; e = a + 110 } }
      for (i = from; i <= e; i++) printf "%6d  %s\n", i, substr(text[i], 1, 400)
      if (cut) print "     ... to line " cut
      if (name != "") { for (i = e + 1; i <= NR; i++) if (defines(text[i], path) == name) more = more (more == "" ? "" : ", ") i; if (more != "") print "     " name " is also defined at line " more ". To see one, ask for its line." } }'
}

# How the README begins, without badges, pictures and tables' rules.
readme_start() { # commit
  readme=$(git ls-tree --name-only "$1" | grep -iE '^readme(\.[a-z]+)?$' | head -n 1)
  [ -z "$readme" ] || git cat-file blob "$1:$readme" | grep -vE '^[ \t]*$|^[ \t]*(\[?!\[|<|```|\|?[-: |]+\|?$)' | cut -c1-300 | head -c 1800
}

# What a note in the map is about, as a fingerprint: the note is stale once this changes.
fingerprint() { # commit kind place
  case $2 in
    product) readme_start "$1" | git hash-object --stdin | grep -v e69de29bb2d1d6434b8b29ae775ad8c2e48c5391 ;;
    module) git ls-tree --name-only "$1" -- "$3/" 2>/dev/null | grep . | git hash-object --stdin | grep -v e69de29bb2d1d6434b8b29ae775ad8c2e48c5391 ;;
    function) function_at "$1" "${3%:*}" 0 "${3##*:}" | grep -v '^No function' | sed -n '2,$p' | cut -c9- | git hash-object --stdin | grep -v e69de29bb2d1d6434b8b29ae775ad8c2e48c5391 ;;
  esac
}
