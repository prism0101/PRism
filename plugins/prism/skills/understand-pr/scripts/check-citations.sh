#!/bin/sh
# Checks that cited lines exist and contain what they are cited for, in one run.
#
#   sh check-citations.sh <head commit> [<base commit>] <<'CITED'
#   src/cache.py:42 get_product
#   base src/cache.py:40 get_product
#   CITED
#
# Each input line is path:line, a space, then text copied from that line. "base" in front means the version before
# the change. A wrong number comes with the right one, so there is no need to run it again.
# It only reads the repository's Git objects. It never runs or sends anything from the change.
# A line that begins with "note" goes to map.sh, which keeps it only where a person has turned the map on.
# It cannot tell whether an explanation is right, only whether the reference is real.

here=$(cd -- "$(dirname "$0")" && pwd)
find_commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}" || { echo "Not a commit in this repository: $1"; exit 2; }; }
[ "$1" != -C ] || { cd -- "$2" || exit 2; shift 2; }
head=$(find_commit "$1") || { echo "$head"; exit 2; }
base=''
[ $# -lt 2 ] || base=$(find_commit "$2") || { echo "$base"; exit 2; }
total=0 bad=0 notes=''
problem() { bad=$((bad + 1)); printf 'WRONG  %s  %s\n' "$place" "$1"; }

while read -r place text || [ -n "$place" ]; do
  [ -n "$place" ] || continue
  # Notes for the map of this repository, if it has one. See map.sh.
  [ "$place" != note ] || { notes="$notes$text
"; continue; }
  commit=$head total=$((total + 1))
  if [ "$place" = base ]; then
    place=${text%% *}
    case $text in *' '*) text=${text#* } ;; *) text= ;; esac
    [ -n "$base" ] || { problem 'give the base commit after the head commit'; continue; }
    commit=$base
  fi
  path=${place%:*} line=${place##*:}
  case $place in *:*) ;; *) line= ;; esac
  case $line in '' | 0* | *[!0-9]*) problem 'write it as path:line, with one line number'; continue ;; esac
  [ -n "$text" ] || { problem 'add text copied from that line'; continue; }
  [ "$(git cat-file -t "$commit:$path" 2>/dev/null)" = blob ] || { problem 'no such file at this commit'; continue; }
  if git cat-file blob "$commit:$path" | sed -n "${line}p" | grep -qF -e "$text"; then continue; fi
  # The nearest line first: that is nearly always the one that was meant.
  found=$(git cat-file blob "$commit:$path" | grep -nF -e "$text" | cut -d: -f1 | awk -v at="$line" '{ d = $1 - at; print (d < 0 ? -d : d), $1 }' | sort -n | cut -d' ' -f2 | head -n 5 | tr '\n' ' ')
  if [ -n "$found" ]; then problem "that text is on line ${found% }"; else problem 'that text is not in the file'; fi
done

[ -z "$notes" ] || printf '%s' "$notes" | sh "$here/map.sh" save "$head" "${base:-$head}"
[ "$total" -gt 0 ] || { echo 'No citations given.'; exit 2; }
echo "$((total - bad)) of $total citations match ${head%"${head#????????}"}${base:+ and ${base%"${base#????????}"}}"
[ "$bad" -eq 0 ] || echo 'Use the line numbers given above. Leave out what is not in the file. No second run is needed.'
[ "$bad" -eq 0 ]
