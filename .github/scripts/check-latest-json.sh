#!/usr/bin/env bash
# Prüft eine latest.json des Tauri-Updaters: Windows, macOS (beide Architekturen) und Linux müssen mit URL und Signatur drin sein.
set -euo pipefail
file="$1"
jq . "$file"
for key in windows-x86_64 darwin-aarch64 darwin-x86_64 linux-x86_64; do
  if [ "$(jq -r --arg k "$key" '.platforms[$k] | (.url // "") != "" and (.signature // "") != ""' "$file")" != "true" ]; then
    echo "::error::latest.json: Plattform $key fehlt oder hat keine Signatur"
    exit 1
  fi
done
echo "latest.json vollständig"
