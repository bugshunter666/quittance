#!/usr/bin/env bash
# Record one end-to-end run for the demo video.
#
#   ./script/record.sh
#
# Writes report/quittance.cast (asciinema) and report/quittance.txt (plain text).
# It records the real run: nothing is stubbed, so a failed run records its failure.
set -euo pipefail
cd "$(dirname "$0")/.."
ASCIINEMA="$(command -v asciinema || echo "$HOME/.local/bin/asciinema")"
mkdir -p report
KEY_FILE="${KEY_FILE:-$HOME/.keys/deployer.key}" "$ASCIINEMA" rec --overwrite --idle-time-limit 2 --command "cd app && KEY_FILE=$KEY_FILE node script/e2e.mjs" report/quittance.cast
"$ASCIINEMA" cat report/quittance.cast | sed "s/\x1b\[[0-9;]*m//g" > report/quittance.txt
echo "recorded report/quittance.cast and report/quittance.txt"
