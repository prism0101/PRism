#!/bin/sh
# Checks that cited lines exist and contain what they are cited for.
#
#   sh check-citations.sh <commit> <<'CITED'
#   src/cache.py:42 get_product
#   CITED
#
# Each input line is path:line, a space, then text copied from that line.
# It only reads the repository's Git objects. It never runs, changes or sends anything.
# It cannot tell whether an explanation is right, only whether the reference is real.

commit=$(git rev-parse --verify --quiet --end-of-options "$1^{commit}") || { echo "Not a commit in this repository: $1"; exit 2; }
total=0 bad=0
problem() { bad=$((bad + 1)); printf 'WRONG  %s  %s\n' "$place" "$1"; }

while read -r place text || [ -n "$place" ]; do
  [ -n "$place" ] || continue
  total=$((total + 1))
  path=${place%:*} line=${place##*:}
  case $place in *:*) ;; *) line= ;; esac
  case $line in '' | 0* | *[!0-9]*) problem 'write it as path:line, with one line number'; continue ;; esac
  [ -n "$text" ] || { problem 'add text copied from that line'; continue; }
  [ "$(git cat-file -t "$commit:$path" 2>/dev/null)" = blob ] || { problem 'no such file at this commit'; continue; }
  if git cat-file blob "$commit:$path" | sed -n "${line}p" | grep -qF -e "$text"; then continue; fi
  found=$(git cat-file blob "$commit:$path" | grep -nF -e "$text" | cut -d: -f1 | head -n 5 | tr '\n' ' ')
  if [ -n "$found" ]; then problem "that text is on line ${found% }"; else problem 'that text is not in the file'; fi
done

[ "$total" -gt 0 ] || { echo 'No citations given.'; exit 2; }
echo "$((total - bad)) of $total citations match ${commit%"${commit#????????}"}"
[ "$bad" -eq 0 ]
