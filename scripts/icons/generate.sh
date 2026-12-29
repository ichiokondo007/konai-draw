#!/usr/bin/env bash
# Requires ImageMagick 7 with SVG support.
set -euo pipefail
cd "$(dirname "$0")/../.."
assets=src/assets
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
magick -background none -density 288 scripts/icons/kd-draw.svg \
  -resize 1024x1024 -depth 8 -strip "PNG32:$assets/kd-draw.png"
for size in 16 32 48 180; do
  magick "$assets/kd-draw.png" -resize "${size}x$size" -strip "PNG32:$tmp/$size.png"
done
cp "$tmp/180.png" "$assets/apple-touch-icon.png"
magick "$tmp/48.png" "$tmp/32.png" "$tmp/16.png" "$assets/favicon.ico"
