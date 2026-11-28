#!/usr/bin/env bash
# Regenerates public/og-image.png from scripts/og-image.svg.
set -euo pipefail

cd "$(dirname "$0")/.."
rsvg-convert -w 1200 -h 630 scripts/og-image.svg -o public/og-image.png
