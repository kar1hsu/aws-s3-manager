#!/bin/bash
set -euo pipefail

# Export every representation from the original artwork, never from the 256px web icon.
cd "$(dirname "$0")/../.."
temp=$(mktemp -d)
iconset="$temp/S3Manager.iconset"
mkdir "$iconset"
trap 'rm -f "$iconset"/icon_*.png; rmdir "$iconset" "$temp"' EXIT
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    pixels=$((size * scale))
    suffix=""
    if [[ $scale == 2 ]]; then suffix="@2x"; fi
    sips --resampleHeightWidth "$pixels" "$pixels" assets/icons/app-icon-source.png \
      --out "$iconset/icon_${size}x${size}${suffix}.png" >/dev/null
  done
done
iconutil --convert icns --output public/icon.icns "$iconset"

cp "$iconset/icon_256x256.png" public/icon.png
for size in 24 48; do
  sips --resampleHeightWidth "$size" "$size" assets/icons/app-icon-source.png \
    --out "$iconset/icon_${size}x${size}.png" >/dev/null
done

# Windows accepts a PNG payload for each entry in the ICO directory.
node - "$iconset" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const directory = Buffer.alloc(6 + sizes.length * 16)
directory.writeUInt16LE(1, 2)
directory.writeUInt16LE(sizes.length, 4)
let offset = directory.length
const images = sizes.map((size, index) => {
  const name = size === 64 ? 'icon_32x32@2x.png' : `icon_${size}x${size}.png`
  const png = fs.readFileSync(path.join(process.argv[2], name))
  const entry = 6 + index * 16
  // A zero dimension represents 256 pixels in ICO.
  directory[entry] = directory[entry + 1] = size % 256
  directory.writeUInt16LE(1, entry + 4)
  directory.writeUInt16LE(32, entry + 6)
  directory.writeUInt32LE(png.length, entry + 8)
  directory.writeUInt32LE(offset, entry + 12)
  offset += png.length
  return png
})
fs.writeFileSync('public/icon.ico', Buffer.concat([directory, ...images]))
NODE
