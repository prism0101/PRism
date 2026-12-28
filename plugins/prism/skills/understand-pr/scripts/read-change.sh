#!/bin/sh
# Prints what an explanation needs from a change, in one go: its commits, gaps, changed functions with
# their callers, and those functions with line numbers. It leaves out the rest of each file.
#
#   sh read-change.sh [-C <repository>] [--also <repository>]... pr <number>
#   sh read-change.sh [-C <repository>] [--also <repository>]... <base> <head> [page]
#   sh read-change.sh [-C <repository>] show <commit> <path>:<line or name>...
#                                                        only these functions, up to eight
#
# "pr" fetches that change and the main branch from origin, which does not touch the working files.
# Everything else only reads Git objects. Nothing from the change is ever run.

export LC_ALL=C GIT_TERMINAL_PROMPT=0
PAGE=24000 # bytes. Some tools cut off longer output, and then read it again from a file.
here=$(dirname "$0")
also=''
while :; do
  case $1 in
    -C) cd -- "$2" || exit 2; shift 2 ;;
    --also) also="$also$2
"; shift 2 ;;
    *) break ;;
  esac
done
commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}"; }
fail() { echo "$1"; exit 2; }
git rev-parse --git-dir >/dev/null 2>&1 || fail 'This folder is not a Git repository. Name one with -C <folder>.'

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
      else { k = indent(text[s]); for (e = s + 1; e <= NR; e++) { if (text[e] ~ /^[ \t]*$/ || indent(text[e]) > k) continue; if (text[e] ~ /^[ \t]*[])}]/) { if (text[e] ~ /[{:(]$/) continue; break } e--; break } }
      if (e > NR) e = NR
      print path; from = s
      if (e - s > 160) { a = want - 40 > s ? want - 40 : s; for (i = s; i < s + 3 && i < a; i++) printf "%6d  %s\n", i, text[i]; if (a > s + 3) print "     ..."; from = a > s + 3 ? a : (a > s ? s + 3 : s); if (e > a + 110) { cut = e; e = a + 110 } }
      for (i = from; i <= e; i++) printf "%6d  %s\n", i, substr(text[i], 1, 400)
      if (cut) print "     ... to line " cut }'
}

if [ "$1" = show ]; then
  at=$(commit "$2") || fail "Not a commit here: $2"
  shift 2
  for place in "$@"; do
    where=${place%:*} which=${place##*:}
    case $which in *[!0-9]*) function_at "$at" "$where" 0 "$which" ;; *) function_at "$at" "$where" "$which" '' ;; esac
    count=$((count + 1)); [ "$count" -lt 8 ] || break
  done
  exit
fi

main=''
for ref in refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/remotes/origin/develop refs/heads/main refs/heads/master; do
  commit "$ref" >/dev/null && { main=$ref; break; }
done
[ "$main" != refs/remotes/origin/HEAD ] || main=$(git symbolic-ref --quiet "$main" || echo "$main")
page=1
if [ "$1" = pr ]; then
  n=$2
  case $n in '' | *[!0-9]*) fail 'Give the number of the pull or merge request' ;; esac
  case $(git remote get-url origin 2>/dev/null) in *gitlab*) refs="merge-requests/$n/head pull/$n/head" ;; *) refs="pull/$n/head merge-requests/$n/head" ;; esac
  head=''
  for ref in $refs; do
    case $main in refs/remotes/origin/*) update="+refs/heads/${main#refs/remotes/origin/}:$main" ;; *) update='' ;; esac
    if git fetch --quiet --no-tags origin "$ref" ${update:+"$update"} 2>/dev/null; then head=$(commit FETCH_HEAD); break; fi
  done
  [ -n "$head" ] || fail "Could not fetch $n from origin. Check the network and sign-in, or fetch it yourself and give two commits."
  if git merge-base --is-ancestor "$head" "$main" 2>/dev/null; then
    merge=$(git rev-list --merges --ancestry-path "$head..$main" | tail -n 1)
    base=$(git merge-base "${merge:-$head}^1" "$head")
  else base=$(git merge-base "$main" "$head") || fail "No common commit with $main. Give base and head."
  fi
  title="Change $n"
else
  base=$(commit "$1") && head=$(commit "$2") || fail 'Give "pr <number>", or a base and a head commit'
  base=$(git merge-base "$base" "$head") || fail 'These commits share no history'
  page=${3:-1} title='Change'
fi
case $page in '' | *[!0-9]*) page=1 ;; esac

JS='!^[ \t]*(if|for|while|switch|catch|return|else|do|try|await|throw|new)[^A-Za-z0-9_]
^[ \t]*((export |default |async |abstract |declare )*(function|class|interface|enum) ?.*)$
^[ \t]*((export )?(const|let|var) [A-Za-z0-9_$]+[^=]*= *(async *)?(\(|function|[A-Za-z0-9_$]+ *=>).*)$
^[ \t]+((async |static |get |set |public |private |protected |override )*#?[A-Za-z_$][A-Za-z0-9_$]*\(.*\{) *$'
compare() { git -c core.quotepath=off -c "core.attributesFile=$here/languages.gitattributes" -c "diff.prismjs.xfuncname=$JS" diff --no-color --no-ext-diff --no-textconv --no-renames "$@"; }
is_test='(^|/)(tests?|__tests__|specs?|testing)/|(^|/)(test_|conftest)[^/]*$|(^|/)(tests?|specs?)[.][A-Za-z]+$|[._-](test|tests|spec)[.][A-Za-z]+$|(Test|Tests|Spec)[.](java|kt|cs|scala)$'
is_doc='[.](md|mdx|rst|txt|adoc)$'
is_made='(^|/)(package-lock[.]json|yarn[.]lock|pnpm-lock[.]yaml|go[.]sum|Cargo[.]lock|poetry[.]lock|uv[.]lock|composer[.]lock|Gemfile[.]lock)$|[.](min[.]js|map|snap|pb[.]go|svg|png|jpg|gif|ico|pdf|lock)$|(^|/)(dist|vendor|node_modules|generated|single_include)/'
paths=$(git -c core.quotepath=off diff --name-only --no-renames "$base" "$head")

# Numbers each line. "+" and " " count in the new version, "-" in the old one. Far from a change, lines are left out.
numbered() { awk -v near="$1" "$NAMES"'
  function flush(   i, j, on, gap) {
    for (i = 1; i <= n; i++) if (mark[i] != " ") for (j = i - near; j <= i + near; j++) on[j] = 1
    for (i = 1; i <= n; i++) if (on[i] || (near > 3 && defines(body[i], path) != "" && indent(body[i]) < 9 && i < last)) { printf "%s%6d  %s\n", mark[i], num[i], substr(body[i], 1, 400); gap = 0 } else if (!gap++) print "     ..."
    n = 0; last = 0 }
  left > 0 || gone > 0 {
    c = substr($0, 1, 1); if (c == "\\") next
    n++; mark[n] = c; body[n] = substr($0, 2)
    if (c == "-") { num[n] = old++; gone-- } else { num[n] = new++; left--; if (c != "+") { old++; gone-- } }
    if (c != " ") last = n
    if (left <= 0 && gone <= 0) flush()
    next }
  /^\+\+\+ / { path = substr($0, 7); sub(/\t$/, "", path); if ($0 == "+++ /dev/null") path = was " (deleted)"; print "\n== " path; next }
  /^--- / { was = substr($0, 7); next }
  /^@@ / { split($2, a, ","); split($3, b, ","); old = substr(a[1], 2); new = substr(b[1], 2); gone = (a[2] == "" ? 1 : a[2]); left = (b[2] == "" ? 1 : b[2]) }'; }
select_paths() { printf '%s\n' "$paths" | grep . | grep -vE "$is_made" | case $1 in code) grep -vE "$is_test|$is_doc" ;; doc) grep -E "$is_doc" | grep -vE "$is_test" ;; test) grep -E "$is_test" ;; esac; }
diff_of() { # kind, near, options
  kind=$1 near=$2; shift 2
  select_paths "$kind" | { set -- "$@" "$base" "$head" --; while IFS= read -r f; do set -- "$@" ":(literal)$f"; done; [ "${*##*-- }" = "$*" ] || compare "$@"; } | numbered "$near"
}

everything() {
  echo "$title: base $base, head $head"
  git log --reverse --format='commit %h by %an: %s%n%w(0,2,2)%b' "$base..$head" | grep -v '^ *$' | cut -c1-300 | head -n 30
  echo; echo '# Files'; git -c core.quotepath=off diff --stat=100 --no-renames "$base" "$head" | sed 's/^ //'
  readme=$(git ls-tree --name-only "$head" | grep -iE '^readme(\.[a-z]+)?$' | head -n 1)
  [ -z "$readme" ] || { echo; echo "# How $readme begins"; git cat-file blob "$head:$readme" | grep -vE '^[ \t]*$|^[ \t]*(\[?!\[|<|```|\|?[-: |]+\|?$)' | cut -c1-300 | head -c 1800 | sed 's/^/  /'; echo; }
  echo; echo '# Gaps to look at, found by matching text'; sh "$here/check-change.sh" "$base" "$head"
  code=$(diff_of code 9 -W)
  changed=$(printf '%s\n' "$code" | awk "$NAMES"'
    /^== / { path = substr($0, 4); def = ""; next }
    /^     \.\.\.$/ { next }
    { m = substr($0, 1, 1); no = substr($0, 2, 6) + 0; s = substr($0, 10); name = defines(s, path)
      if (name != "" && m != "-") { def = name; at = no; fresh = (m == "+"); depth = indent(s) }
      else if (def != "" && s !~ /^[ \t]*$/ && s !~ /^[ \t]*[])}]/ && indent(s) <= depth && m != "-") def = ""
      if ((m == "+" || m == "-") && def != "" && s ~ /[^ \t]/ && !((path, def, at) in seen)) { seen[path, def, at] = 1; print path "\t" at "\t" def "\t" (fresh ? "new" : "changed") } }')
  echo; echo '# Changed functions, and who uses each name (git grep, so check that it is the same one)'
  printf '%s\n' "$changed" | head -n 40 | while IFS='	' read -r path at name how; do
    [ -n "$name" ] || continue
    printf '%s %s:%s %s\n' "$how" "$path" "$at" "$name"
    uses=$(git grep -I -n -w -F -e "$name" "$head" -- 2>/dev/null | sed 's/^[^:]*://' | grep -vF -e "$path:$at:" | grep -vE "^[^:]*($is_doc):" | cut -c1-170)
    count=$(printf '%s\n' "$uses" | grep -c .)
    [ "$count" -le 60 ] || { echo "    $count uses, too common a word to list"; continue; }
    printf '%s\n' "$uses" | grep . | grep -vE "^[^:]*(/|^)[^:]*[._-]?(test|spec)" | head -n 5 | sed 's/^/    /'
    tests=$(printf '%s\n' "$uses" | grep -E "^[^:]*(test|spec)" | head -n 2 | cut -d: -f1,2 | tr '\n' ' ')
    [ -z "$tests" ] || echo "    in tests: $tests"
  done
  if [ -n "$also" ]; then
    echo; echo '# Other repositories open beside this one that contain a changed name, route or setting'
    words=$( { printf '%s\n' "$changed" | cut -f3; printf '%s\n' "$code" | grep -E '^[+-]' | grep -oE "[\"'\`]/[A-Za-z0-9_/{}:.-]{4,}[\"'\`]|[A-Z][A-Z0-9]+(_[A-Z0-9]+)+" | tr -d "\"'\`"; } | awk 'length($0) > 5 && !seen[$0]++' | head -n 40)
    # "/customers/{id}" is "/customers/${id}" elsewhere, so the fixed beginning of a route counts too.
    starts=$(printf '%s\n' "$words" | grep -E '^/.*[{:<]' | sed 's/[{:<].*//' | awk 'length($0) > 5 && !seen[$0]++')
    printf '%s' "$also" | while IFS= read -r repo; do
      git -C "$repo" rev-parse --git-dir >/dev/null 2>&1 || { echo "$repo: not a Git repository"; continue; }
      hits=$( { printf '%s\n' "$words" | git -C "$repo" grep -I -n -F -w -f - HEAD --; [ -z "$starts" ] || printf '%s\n' "$starts" | git -C "$repo" grep -I -n -F -f - HEAD --; } 2>/dev/null | sort -u | sed 's/^HEAD://' | grep -vE "^[^:]*($is_made):" | cut -c1-170)
      echo "$repo: $(printf '%s\n' "$hits" | grep -c .) lines"
      printf '%s\n' "$hits" | grep . | head -n 12 | sed 's/^/    /'
    done
  fi
  echo; echo '# Changed code. Numbers after + and blank are lines at head, after - lines at base. "..." marks unchanged lines left out.'
  printf '%s\n' "$code"
  echo; echo '# Changed documents'; diff_of doc 0 -U0
  echo; echo '# Changed tests, their names only. Use "show" to read one.'
  diff_of test 0 -U0 | awk "$NAMES"'/^== / { print; path = substr($0, 4); next } /^\+/ { s = substr($0, 10); if (defines(s, path) != "" || s ~ /^[ \t]*(it|test|describe)[.(]|#\[(tokio::)?test\]/) print substr($0, 1, 170) }' | head -n 60
  made=$(printf '%s\n' "$paths" | grep -E "$is_made" | head -n 8 | tr '\n' ' ')
  [ -z "$made" ] || { echo; echo "# Generated or binary, not shown: $made"; }
}

everything | awk -v size="$PAGE" -v page="$page" -v again="$base $head" '
  { if (used + length($0) + 1 > size && used) { p++; used = 0 } used += length($0) + 1; if (p + 1 == page) print }
  END { pages = p + 1
    if (page < pages) print "\n-- Page " page " of " pages "." (page == 1 ? " Read the others together, one command each: the same command with " again " and the page number 2" (pages > 2 ? " to " pages : "") : "")
    else if (page > pages) print "There are " pages " pages."
    else print "\n-- End, page " page " of " pages "." }'
