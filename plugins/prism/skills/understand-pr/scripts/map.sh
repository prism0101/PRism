#!/bin/sh
# A small map of what a repository is for: short notes about the product, its modules and functions.
#
#   sh map.sh start            keep a map here. Until a person does this, nothing is ever written
#   sh map.sh list             show it, and which notes are stale
#   sh map.sh forget           delete it
#   sh map.sh save <head> <base>     notes on standard input: "function src/a.py:save Stores one order."
#   sh map.sh about <base> <head>    what is known about the places on standard input, and what is missing
#   sh map.sh fold             take in notes of changes that reached the main branch, drop old ones
#
# It lives in .prism, a folder in the clone that Git is told to ignore and never commits. Where code is and who
# calls it is not kept: Git answers that, and cannot be out of date. Every note was written by an AI. It has a
# fingerprint of the code it is about, and is stale once that code changes. Notes about code that a change adds
# or alters wait in .prism/changes until that same code is in the main branch.

export LC_ALL=C
here=$(cd -- "$(dirname "$0")" && pwd)
. "$here/functions.sh"
commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}"; }
top=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$top" ] || { echo 'This folder is not in a Git repository.'; exit 2; }
cd -- "$top" || exit 2
map=.prism/map.tsv waiting=.prism/changes
tab=$(printf '\t')

# Lines are: kind, place, fingerprint, commit, day, file, text.
put() { # file line
  key=$(printf '%s' "$2" | cut -f1,2)
  { [ ! -f "$1" ] || awk -F '\t' -v key="$key" '($1 "\t" $2) != key' "$1"; printf '%s\n' "$2"; } > "$1.new" && mv -f -- "$1.new" "$1"
}
# Into the map, unless it would replace a note that still fits the main branch with one that does not.
keep() { # line
  kind=$(printf '%s' "$1" | cut -f1) place=$(printf '%s' "$1" | cut -f2)
  there=$(note_of "$map" "$kind" "$place" | cut -f3)
  if [ -n "$there" ] && [ "$there" != "$(printf '%s' "$1" | cut -f3)" ] && [ "$there" = "$(fingerprint "$(main_tip)" "$kind" "$place")" ]; then return; fi
  put "$map" "$1"
}
note_of() { [ ! -f "$1" ] || awk -F '\t' -v k="$2" -v p="$3" '$1 == k && $2 == p { print; exit }' "$1"; } # file kind place
main_tip() { for ref in refs/remotes/origin/HEAD refs/remotes/origin/main refs/remotes/origin/master refs/heads/main refs/heads/master; do commit "$ref" && return; done; }

case $1 in
  start)
    [ ! -L .prism ] || { echo '.prism is a link, so it is left alone.'; exit 1; }
    if [ -n "$(git ls-files -- .prism | head -n 1)" ]; then echo '.prism is already part of this repository, so it is left alone.'; exit 1; fi
    ignore=$(git rev-parse --git-path info/exclude)
    mkdir -p .prism/changes "$(dirname "$ignore")"
    grep -qxF '/.prism/' "$ignore" 2>/dev/null || printf '%s\n' '/.prism/' >> "$ignore"
    git check-ignore -q .prism/map.tsv || { echo 'Git does not ignore .prism here, so the map stays off.'; rmdir .prism/changes .prism; exit 1; }
    touch "$map"; echo "The map is on, in $top/.prism. Git ignores it. Backup and sync tools may copy it."; exit ;;
  forget) [ ! -L .prism ] && [ -d .prism ] || { echo 'There is no map here.'; exit; }
    rm -f -- .prism/map.tsv .prism/map.tsv.new .prism/changes/*.tsv .prism/changes/*.tsv.new; rmdir .prism/changes .prism 2>/dev/null; echo 'The map is deleted.'; exit ;;
esac
[ -d .prism ] && [ ! -L .prism ] || { [ "$1" = has ] && exit 1; [ "$1" != list ] || echo 'There is no map here. Turn it on with: map.sh start'; exit 0; }
mkdir -p "$waiting"

case $1 in
  save)
    head=$(commit "$2") && base=$(commit "$3") || exit 2
    kept=0 later=0
    while read -r kind place text; do
      case $kind in product) place=. longest=900 ;; module | function) longest=240 ;; *) echo "Not saved, unknown kind: $kind"; continue ;; esac
      text=$(printf '%s' "$text" | tr '\t\r' '  ' | tr -d '\000-\010\013-\037' | cut -c1-$longest)
      [ -n "$text" ] || continue
      # A note never needs a long token. It may be a secret that was copied by mistake.
      if printf '%s' "$text" | grep -qE '[A-Za-z0-9_+=-]{36,}'; then echo "Not saved, it holds something like a key: $kind $place"; continue; fi
      now=$(fingerprint "$head" "$kind" "$place")
      [ -n "$now" ] || { echo "Not saved, no such place: $kind $place"; continue; }
      file=.; [ "$kind" != function ] || file=$(git rev-parse "$head:${place%:*}")
      line="$kind$tab$place$tab$now$tab$(git rev-parse --short=12 "$head")$tab$(date +%Y-%m-%d)$tab$file$tab$text"
      if [ "$now" = "$(fingerprint "$base" "$kind" "$place")" ]; then keep "$line"; kept=$((kept + 1)); else put "$waiting/$head.tsv" "$line"; later=$((later + 1)); fi
    done
    echo "Map: $kept notes saved, $later wait until this change is merged." ;;
  has)
    at=$(commit "$2") || exit 1
    line=$(note_of "$map" "$3" "$4"); [ -n "$line" ] && [ "$(printf '%s' "$line" | cut -f3)" = "$(fingerprint "$at" "$3" "$4")" ] ;;
  about)
    base=$(commit "$2") && head=$(commit "$3") || exit 2
    missing=''
    while IFS="$tab" read -r kind place; do
      line=$(note_of "$waiting/$head.tsv" "$kind" "$place") was=''
      if [ -n "$line" ]; then was='from an earlier review of this change'
      else
        line=$(note_of "$map" "$kind" "$place")
        if [ -n "$line" ]; then
          old=$(printf '%s' "$line" | cut -f3)
          if [ "$old" = "$(fingerprint "$head" "$kind" "$place")" ]; then was='up to date'
          elif [ "$old" = "$(fingerprint "$base" "$kind" "$place")" ]; then was='before this change'; missing="$missing$kind $place
"
          else was='STALE, the code has changed since'; missing="$missing$kind $place
"; fi
        fi
      fi
      if [ -n "$line" ]; then printf '  %s %s [%s] %s\n' "$kind" "$place" "$was" "$(printf '%s' "$line" | cut -f7)"
      elif [ -n "$(fingerprint "$head" "$kind" "$place")" ]; then missing="$missing$kind $place
"; fi
    done
    [ -z "$missing" ] || { echo 'Notes to write, with the citation check, one line each:'; printf '%s' "$missing" | head -n 10 | sed 's/^/  note /; s/$/ .../'; } ;;
  fold)
    tip=$(main_tip); [ -n "$tip" ] || exit 0
    for f in "$waiting"/*.tsv; do
      [ -f "$f" ] || continue
      head=$(basename "$f" .tsv) merged='' left=''
      ! git merge-base --is-ancestor "$head" "$tip" 2>/dev/null || merged=yes
      while IFS= read -r line; do
        # The same code in the main branch means that it was merged, also when the commits were squashed.
        if [ -n "$merged" ] || [ "$(printf '%s' "$line" | cut -f3)" = "$(fingerprint "$tip" "$(printf '%s' "$line" | cut -f1)" "$(printf '%s' "$line" | cut -f2)")" ]; then keep "$line"
        else left="$left$line
"; fi
      done < "$f"
      if [ -z "$left" ]; then rm -f -- "$f"; elif [ -n "$(find "$f" -mtime +30 2>/dev/null)" ]; then rm -f -- "$f"; else printf '%s' "$left" > "$f.new" && touch -r "$f" "$f.new" && mv -f -- "$f.new" "$f"; fi
    done ;;
  list)
    tip=$(main_tip); tip=${tip:-$(commit HEAD)}
    [ -s "$map" ] || echo 'The map is on and still empty. It fills up as changes are explained.'
    sort "$map" 2>/dev/null | while IFS= read -r line; do
      kind=$(printf '%s' "$line" | cut -f1) place=$(printf '%s' "$line" | cut -f2)
      if [ "$(printf '%s' "$line" | cut -f3)" = "$(fingerprint "$tip" "$kind" "$place")" ]; then state=''; else state=' [STALE]'; fi
      printf '%s %s%s\n    %s\n' "$kind" "$place" "$state" "$(printf '%s' "$line" | cut -f7)"
    done
    n=$(cat "$waiting"/*.tsv 2>/dev/null | grep -c .); [ "$n" -eq 0 ] || echo "$n more notes wait for their changes to be merged." ;;
  *) echo 'Use: map.sh start | list | forget'; exit 2 ;;
esac
