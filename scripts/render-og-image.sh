#!/usr/bin/env bash
# Regenerates public/og-image.png from the SVG layout plus the official logo.
set -euo pipefail

cd "$(dirname "$0")/.."
tmp_dir="${TMPDIR:-/tmp}/opencode"
mkdir -p "$tmp_dir"

rsvg-convert -w 1200 -h 630 scripts/og-image.svg -o "$tmp_dir/og-base.png"
magick public/Keyping.png -resize 88x88 "$tmp_dir/og-logo.png"
magick "$tmp_dir/og-base.png" "$tmp_dir/og-logo.png" -geometry +84+84 -composite public/og-image.png
