#!/bin/sh
# Installs PRism's understand-pr skill and the prism-pr command for the current user, on macOS, Linux and other Unix systems.
#
#   sh install.sh               from a clone of PRism
#   sh install.sh --uninstall   removes what this script installed
#
# It copies three text files into your home folder. It needs no root access, runs nothing it installs and sends nothing.
set -eu

repo=https://github.com/prism0101/PRism.git
skill=plugins/prism/skills/understand-pr
scripts="functions.sh map.sh read-change.sh check-change.sh check-citations.sh languages.gitattributes"
stop() { echo "install.sh: $1" >&2; exit 1; }

# Everything is inside main, so a download that stops halfway does nothing.
main() {
  [ -n "${HOME:-}" ] || stop 'HOME is not set'
  bin=${PRISM_BIN:-$HOME/.local/bin}
  case ${1:-} in
    '') install_all ;;
    --uninstall) uninstall_all ;;
    *) stop "unknown option $1. Use --uninstall or nothing" ;;
  esac
}

# ~/.agents/skills is shared by Codex, Gemini CLI and others. The rest have a folder of their own, used only if the tool is there.
folders() {
  echo "$HOME/.agents/skills"
  for d in .claude .copilot .cursor; do if [ -d "$HOME/$d" ]; then echo "$HOME/$d/skills"; fi; done
}
ours() { grep -q "$2" "$1" 2>/dev/null; }

install_all() {
  command -v git >/dev/null 2>&1 || stop 'Git is required'
  from=$(dirname -- "$0") tmp=''
  if [ ! -f "$from/$skill/SKILL.md" ] || [ ! -f "$from/cli/prism-pr" ]; then
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/prism.XXXXXX")
    trap 'rm -rf -- "$tmp"' EXIT
    echo "Downloading $repo"
    git clone --quiet --depth 1 ${PRISM_REF:+--branch "$PRISM_REF"} "$repo" "$tmp/PRism"
    from=$tmp/PRism
  fi
  folders | while IFS= read -r dir; do
    to=$dir/understand-pr
    if [ -L "$to" ] || { [ -e "$to/SKILL.md" ] && ! ours "$to/SKILL.md" '^name: understand-pr$'; }; then
      echo "Skipped   $to (it is a link or not PRism's)"; continue
    fi
    mkdir -p "$to/scripts"
    cp "$from/$skill/SKILL.md" "$to/SKILL.md"
    for script in $scripts; do cp "$from/$skill/scripts/$script" "$to/scripts/$script"; done
    echo "Installed $to"
  done
  if [ -e "$bin/prism-pr" ] && ! ours "$bin/prism-pr" '^# prism-pr:'; then stop "$bin/prism-pr exists and is not PRism's"; fi
  mkdir -p "$bin"
  cp "$from/cli/prism-pr" "$bin/prism-pr"
  chmod 755 "$bin/prism-pr"
  echo "Installed $bin/prism-pr"
  echo
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) echo "Add this line to your shell's startup file, such as ~/.zshrc or ~/.bashrc, then open a new terminal:"
       echo "  export PATH=\"$bin:\$PATH\""; echo ;;
  esac
  echo 'In a clone of the repository you review, run: prism-pr 128'
}

uninstall_all() {
  folders | while IFS= read -r dir; do
    to=$dir/understand-pr
    if [ -L "$to" ] || ! ours "$to/SKILL.md" '^name: understand-pr$'; then continue; fi
    rm -f -- "$to/SKILL.md"; for script in $scripts; do rm -f -- "$to/scripts/$script"; done
    rmdir -- "$to/scripts" "$to" 2>/dev/null || true
    echo "Removed $to"
  done
  if ours "$bin/prism-pr" '^# prism-pr:'; then rm -f -- "$bin/prism-pr"; echo "Removed $bin/prism-pr"; fi
}

main "$@"
