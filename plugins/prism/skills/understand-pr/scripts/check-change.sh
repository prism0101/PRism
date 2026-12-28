#!/bin/sh
# Lists facts about a change that are easy to miss when reading, the same way every time.
#
#   sh check-change.sh <base commit> <head commit>
#
# MERGED   the change is already in the main branch, with the title from the merge, and which of its files changed there since
# PACKAGE  the change imports or needs something that no package list names
# ROUTE    a new route that is missing from a document listing the others
# TEST     new functions that no test names, or code changed without tests
# VALUE    a text that the change no longer compares with, though other code still uses it
# PROMISE  a sentence the change adds to a document that states a limit or guarantee
#
# It only reads the repository's Git objects. It never runs, changes or sends anything.
# It matches text and does not understand code, so open each line before repeating it.

export LC_ALL=C
commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}"; }
base=$(commit "$1") && head=$(commit "$2") || { echo 'Give two commits of this repository: base, then head'; exit 2; }
base=$(git merge-base "$base" "$head") || { echo 'These commits share no history'; exit 2; }

is_test='(^|/)(tests?|__tests__|specs?|testing)/|(^|/)(test_|conftest)[^/]*$|(^|/)(tests?|specs?)[.][A-Za-z]+$|[._-](test|tests|spec)[.][A-Za-z]+$|(Test|Tests|Spec)[.](java|kt|cs|scala)$'
is_doc='[.](md|mdx|rst|txt|adoc)$'
files=$(git ls-tree -r --name-only "$head")
total=0
say() { total=$((total + 1)); printf '%-8s %s  %s\n' "$1" "$2" "$3"; }
some() { [ "$(printf '%s\n' "$1" | grep -c .)" -gt 0 ]; }

# Every added line as path, line number and text, separated by tabs. Hunk sizes are counted, so added text cannot pass for a file name.
added=$(git -c core.quotepath=off diff --no-color --no-ext-diff --no-textconv --no-renames -U0 "$base" "$head" | awk '
  left > 0 || gone > 0 {
    if (substr($0, 1, 1) == "+") { print path "\t" line "\t" substr($0, 2); line++; left-- }
    else if (substr($0, 1, 1) == "-") gone--
    next }
  /^\+\+\+ / { path = substr($0, 7); sub(/\t$/, "", path) }
  /^@@ / { split($2, a, ","); split($3, b, ","); gone = (a[2] == "" ? 1 : a[2]); line = substr(b[1], 2); left = (b[2] == "" ? 1 : b[2]) }')
code=$(printf '%s\n' "$added" | awk -F '\t' -v t="$is_test" -v d="$is_doc" '$1 !~ t && $1 !~ d')
tab=$(printf '\t')

# --- Merged. A squashed or rebased change gets new commits, so it cannot be recognized.
for main in refs/remotes/origin/HEAD refs/remotes/upstream/HEAD refs/remotes/origin/main refs/remotes/origin/master; do
  tip=$(commit "$main") || continue
  git merge-base --is-ancestor "$head" "$tip" || break
  merge=$(git rev-list --merges --ancestry-path "$head..$tip" | tail -n 1)
  say MERGED "${merge:-$head}" "already in ${main#refs/remotes/}. $(git log -1 --format=%B "${merge:-$head}" | grep . | head -n 2 | cut -c1-200 | tr '\n' ' ')"
  since=$(git -c core.quotepath=off diff --name-only --no-renames "$base" "$head" | while IFS= read -r f; do
    [ "$(git rev-parse --verify --quiet "$head:$f")" = "$(git rev-parse --verify --quiet "$tip:$f")" ] || printf '%s, ' "$f"; done)
  [ -z "$since" ] || say MERGED "$tip" "changed there since: ${since%, }"
  break
done

# --- Packages
lists=$(printf '%s\n' "$files" | grep -E '(^|/)(requirements[^/]*\.(txt|in)|requirements/[^/]*|pyproject\.toml|setup\.(py|cfg)|Pipfile|environment\.ya?ml|tox\.ini|noxfile\.py|Makefile|Dockerfile[^/]*|package\.json)$|^\.github/workflows/')
listed() { # is this package named in any list?
  printf '%s\n' "$lists" | while IFS= read -r f; do git cat-file blob "$head:$f"; done | tr 'A-Z_' 'a-z-' |
    grep -qE "(^|[^a-z0-9-])$(printf %s "$1" | tr 'A-Z_' 'a-z-' | sed 's/\./\\./g')([^a-z0-9]|\$)"
}
python=$(printf '%s\n' "$lists" | grep -vE '(package\.json|Makefile|Dockerfile[^/]*)$|^\.github/')
node=$(printf '%s\n' "$lists" | grep -E 'package\.json$')
std=' __future__ abc argparse array ast asyncio atexit base64 bisect builtins bz2 calendar cmath cmd code codecs collections concurrent configparser contextlib contextvars copy copyreg cProfile csv ctypes curses dataclasses datetime decimal difflib dis doctest email encodings enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap msvcrt multiprocessing netrc ntpath numbers operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tarfile tempfile termios textwrap threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo '
if some "$python"; then
  seen=' '
  while IFS="$tab" read -r path line name; do
    [ -n "$name" ] || continue
    case "$seen$std" in *" $name "*) continue ;; esac
    seen="$seen$name "
    printf '%s\n' "$files" | grep -qE "(^|/)$name(\.pyi?|/)" && continue
    case $name in yaml) p=pyyaml ;; PIL) p=pillow ;; cv2) p=opencv ;; bs4) p=beautifulsoup4 ;; sklearn) p=scikit-learn ;; dotenv) p=python-dotenv ;; jwt) p=pyjwt ;; dateutil) p=python-dateutil ;; attr) p=attrs ;; httpx-client) p=httpx ;; *) p=$name ;; esac
    listed "$p" && continue
    case $name in
      httpx-client) say PACKAGE "$path:$line" 'TestClient needs httpx, which no package list names' ;;
      *) say PACKAGE "$path:$line" "$p is used here, but no package list names it" ;;
    esac
  done <<EOF
$(printf '%s\n' "$added" | awk -F '\t' -v t="$is_test" '$1 ~ /\.py$/ {
  s = $3
  if (s ~ /^[ \t]*(from|import)[ \t]+(fastapi|starlette)\.testclient/) print $1 "\t" $2 "\thttpx-client"
  if (s ~ /^(from|import)[ \t]+[A-Za-z_]/) { split(s, w, /[ \t.,;]+/); if (w[2] ~ /^[A-Za-z_][A-Za-z0-9_]*$/) print $1 "\t" $2 "\t" w[2] }
  if (s ~ /^(async )?def test_/ && $1 ~ t) print $1 "\t" $2 "\tpytest" }')
EOF
fi
if some "$node"; then
  seen=' '
  while IFS="$tab" read -r path line name; do
    [ -n "$name" ] || continue
    case "$seen assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys test timers tls trace_events tty url util v8 vm wasi worker_threads zlib vscode bun deno " in *" $name "*) continue ;; esac
    seen="$seen$name "
    printf '%s\n' "$node" | while IFS= read -r f; do git cat-file blob "$head:$f"; done | grep -qF "\"$name\"" && continue
    say PACKAGE "$path:$line" "$name is used here, but no package.json names it"
  done <<EOF
$(printf '%s\n' "$added" | awk -F '\t' '$1 ~ /\.(js|jsx|ts|tsx|mjs|cjs|mts|cts)$/ {
  s = $3
  if (s !~ /^[ \t]*(import|export|}|const|let|var)/) next
  if (s ~ /^[ \t]*(const|let|var)/) { if (!match(s, /(require|import)\([ \t]*["\047][^"\047]+["\047]/)) next }
  else if (!match(s, /(from|^[ \t]*import)[ \t]*["\047][^"\047]+["\047]/)) next
  m = substr(s, RSTART, RLENGTH); sub(/^[^"\047]*["\047]/, "", m); sub(/["\047]$/, "", m)
  if (m !~ /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][A-Za-z0-9._-]*(\/|$)/) next
  n = split(m, w, "/"); print $1 "\t" $2 "\t" (m ~ /^@/ ? w[1] "/" w[2] : w[1]) }')
EOF
fi

# --- Routes. {id}, :id and <int:id> are the same thing to a reader.
plain_route='function norm(p) { gsub(/<[^>]*>|\{[^}]*\}|:[A-Za-z_][A-Za-z0-9_]*/, "{}", p); sub(/\/$/, "", p); return p == "" ? "/" : p }'
routes=$(printf '%s\n' "$code" | awk -F '\t' "$plain_route"'
  { s = $3; how = ""
    if (match(s, /(@|^|[^A-Za-z0-9_])(app|api|router|server|bp|blueprint|mux|r|e|g|group|[a-z_]+_(app|router|bp|api))\.(get|post|put|patch|delete|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)\([ \t]*["\047`]\//)) { how = substr(s, RSTART, RLENGTH); sub(/\([^(]*$/, "", how); sub(/.*\./, "", how) }
    else if (match(s, /@(Get|Post|Put|Patch|Delete)Mapping\([^"]*"\//)) { how = substr(s, RSTART + 1); sub(/Mapping.*/, "", how) }
    else if (match(s, /Handle(Func)?\([ \t]*"(GET|POST|PUT|PATCH|DELETE) \//)) { how = substr(s, RSTART, RLENGTH); sub(/ \/$/, "", how); sub(/.*"/, "", how) }
    if (how == "") next
    p = substr(s, RSTART + RLENGTH - 1); sub(/["\047`].*/, "", p)
    if (p !~ /^\/[A-Za-z0-9_\/{}:<>.*-]*$/) next
    print $1 "\t" $2 "\t" toupper(how) "\t" p "\t" norm(p) }')
if some "$routes"; then
  docs=$(printf '%s\n' "$files" | grep -E "$is_doc" | head -n 200 | while IFS= read -r f; do
    git cat-file blob "$head:$f" | awk -v f="$f" "$plain_route"'{ s = $0
      while (match(s, /(GET|POST|PUT|PATCH|DELETE)[ \t|`*]+\/[A-Za-z0-9_\/{}:<>.*-]*/)) {
        m = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH); i = index(m, "/")
        how = m; sub(/[^A-Z].*/, "", how); print f "\t" FNR "\t" how "\t" norm(substr(m, i)) } }'
  done)
  while IFS="$tab" read -r path line how shown p; do
    [ -n "$p" ] || continue
    # A document counts as a list of routes when it names at least two.
    lacks=$(printf '%s\n' "$docs" | awk -F '\t' -v h="$how" -v p="$p" '$1 != "" { n[$1]++; if (!($1 in at)) at[$1] = $2; if ($3 == h && $4 == p) has[$1] = 1 }
      END { for (f in n) if (n[f] > 1 && !(f in has)) print f ":" at[f] }' | sort | head -n 3 | tr '\n' ' ')
    [ -z "$lacks" ] || say ROUTE "$path:$line" "$how $shown is not in the routes listed at ${lacks% }"
  done <<EOF
$routes
EOF
fi

# --- Tests
if some "$(printf '%s\n' "$code" | grep -E '^[^	]*\.(py|js|jsx|ts|tsx|mjs|cjs|go|rs|java|kt|rb|php|cs|c|cc|cpp|h|hpp|swift|scala|ex|exs)	')"; then
  changed=$(git -c core.quotepath=off diff --name-only --no-renames "$base" "$head")
  # Rust keeps tests beside the code.
  if ! printf '%s\n' "$changed" | grep -qE "$is_test" && ! printf '%s\n' "$added" | grep -qE '#\[(tokio::)?test\]'; then say TEST - 'code changed, but no test file did'; fi
fi
tests=$(printf '%s\n' "$files" | grep -E "$is_test")
if some "$tests"; then
  first='' names=''
  while IFS="$tab" read -r path line name; do
    [ -n "$name" ] || continue
    git grep -I -l -w -F -e "$name" "$head" | sed 's/^[^:]*://' | grep -qE "$is_test" && continue
    [ -n "$first" ] || first=$path:$line
    names="$names, $name"
  done <<EOF
$(printf '%s\n' "$code" | awk -F '\t' '
  { s = $3; name = ""
    if ($1 ~ /\.py$/ && s ~ /^[ \t]*(async )?def [a-z]/ && !(last ~ /^[ \t]*@/)) { name = s; sub(/.*def /, "", name) }
    else if ($1 ~ /\.go$/ && s ~ /^func /) { name = s; sub(/^func (\([^)]*\) )?/, "", name) }
    else if ($1 ~ /\.(js|jsx|ts|tsx|mjs|cjs)$/ && s ~ /^(export )?(default )?(async )?function [A-Za-z]/) { name = s; sub(/.*function /, "", name) }
    else if ($1 ~ /\.rs$/ && s ~ /^[ \t]*pub (async )?fn /) { name = s; sub(/.*fn /, "", name) }
    last = s
    sub(/[^A-Za-z0-9_].*/, "", name)
    if (name != "" && name != "main" && name != "init" && !(name in seen)) { seen[name] = 1; if (n++ < 12) print $1 "\t" $2 "\t" name } }')
EOF
  [ -z "$first" ] || say TEST "$first" "no test names these new functions, though callers may cover them: ${names#, }"
fi

# --- Values. When a change drops the handling of a value, whoever still writes that value matters.
gone=$(git -c core.quotepath=off diff --no-color --no-ext-diff --no-textconv --no-renames -U0 "$base" "$head" | awk -v t="$is_test" -v d="$is_doc" '
  left > 0 || gone > 0 {
    c = substr($0, 1, 1); s = substr($0, 2)
    if (c == "+") { left--; if (code) now = now "\n" s; next }
    if (c != "-") next
    gone--
    if (!code || s !~ /[=!]=|equals|case |matches|contains|includes|indexOf|strcmp| in /) next
    while (match(s, /"[^"\\]+"|\047[^\047\\]+\047/)) {
      v = substr(s, RSTART + 1, RLENGTH - 2); s = substr(s, RSTART + RLENGTH)
      if (length(v) > 2 && length(v) < 41 && v ~ /^[A-Za-z0-9_.:\/-]+$/ && !((v) in at)) { at[v] = path; order[++n] = v } }
    next }
  /^--- / { was = substr($0, 7); next }
  /^\+\+\+ / { path = ($0 == "+++ /dev/null") ? was : substr($0, 7); sub(/\t$/, "", path); code = (path !~ t && path !~ d); next }
  /^@@ / { split($2, a, ","); split($3, b, ","); gone = (a[2] == "" ? 1 : a[2]); left = (b[2] == "" ? 1 : b[2]) }
  END { for (i = 1; i <= n && i <= 6; i++) if (!index(now, "\"" order[i] "\"") && !index(now, "\047" order[i] "\047")) print at[order[i]] "\t" order[i] }')
while IFS="$tab" read -r path value; do
  [ -n "$value" ] || continue
  uses=$(git grep -I -n -F -e "\"$value\"" -e "'$value'" "$head" -- 2>/dev/null | sed 's/^[^:]*://' | grep -E '^[^:]*[.](py|js|jsx|ts|tsx|mjs|cjs|go|rs|java|kt|rb|php|cs|c|cc|cpp|h|hpp|swift|scala):' | awk -F: -v t="$is_test" '$1 !~ t' | grep -vE '^[^:]*(^|/)(dist|vendor|node_modules|generated|single_include)/|^[^:]*:[0-9]*:[ \t]*(//|#|[*])' | cut -d: -f1,2)
  count=$(printf '%s\n' "$uses" | grep -c .)
  [ "$count" -gt 0 ] && [ "$count" -le 15 ] || continue
  say VALUE "$path" "no longer compares with \"$value\", which is still used at $(printf '%s\n' "$uses" | head -n 6 | tr '\n' ' ')"
done <<EOF
$gone
EOF

# --- Promises in documents
while IFS="$tab" read -r path line text; do
  [ -n "$text" ] || continue
  say PROMISE "$path:$line" "$text"
done <<EOF
$(printf '%s\n' "$added" | awk -F '\t' -v d="$is_doc" '$1 ~ d && $1 !~ /(^|\/)(requirements[^\/]*|LICENSE[^\/]*|robots)\.txt$/ {
  s = tolower($3)
  if (s ~ /(^|[^a-z])(never|always|guarantee[sd]?|at most|at least|exactly once|only once|no longer|expires?|cannot|must not|up to [0-9]+|within [0-9]+|after [0-9a-z]+ (seconds?|minutes?|hours?|days?)|(seconds?|minutes?|hours?|days?) pass)([^a-z]|$)/ ||
      s ~ /(^|[^a-z0-9])([0-9]+|one|two|three|five|seven|ten|thirty) (seconds?|minutes?|hours?|days?|weeks?|attempts?|retries|times)([^a-z]|$)/) {
    t = $3; gsub(/[^ -~]/, "", t); sub(/^[ \t]+/, "", t)
    if (length(t) > 220) { low = tolower(t); at = match(low, /never|always|guarantee|at most|at least|once|no longer|expire|cannot|must not|up to [0-9]|within [0-9]/); if (!at) at = match(low, /(second|minute|hour|day|week|attempt|time)s?[^a-z]/); from = at > 110 ? at - 110 : 1; t = (from > 1 ? "..." : "") substr(t, from, 220) "..." }
    if (n++ < 10) print $1 "\t" $2 "\t" t } }')
EOF

echo "$total found between ${base%"${base#????????}"} and ${head%"${head#????????}"}. Open each line first: this matches text and can be wrong."
