#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p bin
out="$PWD/bin/prism-request-trace.vsix"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp vscode/package.json vscode/extension.js vscode/README.md LICENSE "$stage/"
cd "$stage"
npm exec --yes --ignore-scripts --package=@vscode/vsce@4.1.1 -- vsce package --no-dependencies --out "$out" --baseContentUrl https://github.com/sredeepak/PRism/blob/main/vscode --baseImagesUrl https://github.com/sredeepak/PRism/raw/main/vscode
