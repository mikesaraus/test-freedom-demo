#!/usr/bin/env bash
# Builds the demo from the portal's member screens into the top of this repo (index.html, site.html, assets/, brand/).
#   source/build.sh                          the portal is expected next to this repo, with its packages installed
#   PORTAL=/path/to/portal source/build.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
export PORTAL="${PORTAL:-$(dirname "$root")/test-freedom-portal}"
[ -d "$PORTAL/apps/web/src" ] || { echo "No portal at $PORTAL"; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export DEMO_OUT="$tmp/out"
"$PORTAL/apps/web/node_modules/.bin/vite" build --config "$here/vite.config.mjs"

# Nothing of the staff side, of this computer or of a real account may be in the files.
if grep -rlE '/admin/[a-z]|localhost:[0-9]|demo\.local|sk_(live|test)_|whsec_' "$DEMO_OUT"; then echo "!! Those files have something a public demo can't have. Nothing was changed."; exit 1; fi

rsync -a --delete "$DEMO_OUT/assets/" "$root/assets/"
rsync -a --delete "$PORTAL/apps/web/public/brand/" "$root/brand/"
cp "$DEMO_OUT/index.html" "$DEMO_OUT/site.html" "$root/"
echo "Built from the portal at $(git -C "$PORTAL" rev-parse --short HEAD). Look at it with: python3 -m http.server 5190 -d \"$root\""
