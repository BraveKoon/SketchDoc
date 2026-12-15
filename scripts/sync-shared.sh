#!/usr/bin/env bash
# Copies /shared (source of truth) into the apps. `--check` only verifies they match (used by CI).
#   shared/*.js, *.d.ts, fonts/*        -> mobile/src/shared, desktop/src/shared      (plain copies)
#   shared/editor/* (the web editor)    -> desktop/src/editor (plain copies) and
#                                          mobile/src/shared/editorHtml.js (one self-contained HTML string, built by
#                                          scripts/build-editor.mjs with esbuild; stamped with a hash of its inputs)
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-}"
targets=(mobile/src/shared desktop/src/shared)
status=0

shopt -s nullglob
files=()
for f in shared/*.js shared/*.d.ts; do files+=("${f#shared/}"); done
fonts=()
for f in shared/fonts/*; do fonts+=("${f#shared/}"); done

for t in "${targets[@]}"; do
  mkdir -p "$t/fonts"
  for f in "${files[@]}" "${fonts[@]}"; do
    if [ "$mode" = "--check" ]; then
      cmp -s "shared/$f" "$t/$f" || { echo "::error::$t/$f is out of sync with shared/$f — run scripts/sync-shared.sh"; status=1; }
    else
      cp "shared/$f" "$t/$f"
    fi
  done
  # files that were removed from shared/ must not linger in the copies
  for old in "$t"/*.js "$t"/*.d.ts "$t"/fonts/*; do
    rel="${old#"$t"/}"
    [ "$rel" = "editorHtml.js" ] && continue
    [ "$rel" = "editorHtml.d.ts" ] && continue
    if [ ! -e "shared/$rel" ]; then
      if [ "$mode" = "--check" ]; then echo "::error::$old no longer exists in shared/ — run scripts/sync-shared.sh"; status=1; else rm -f "$old"; fi
    fi
  done
done

# the web editor: desktop gets the bundled files, mobile gets one HTML string
node scripts/build-editor.mjs ${mode:+"$mode"} || status=1
exit $status
