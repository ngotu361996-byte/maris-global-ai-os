#!/usr/bin/env bash
# Builds the Windows installers of the MARIS Worker (spec Part 36) on Linux, with NSIS:
#   MARIS-Worker-Setup-<v>.exe, MARIS-GPU-Worker-Setup-<v>.exe, MARIS-Code-Runner-Setup-<v>.exe
# Each holds Node.js for Windows (checked against a pinned SHA-256), the built Worker and its
# production dependencies for win32-x64. No key, token, password or server address is inside:
# the person installing enters the server and a one-time pairing string.
#
#   pnpm build && installers/windows/build.sh [out-dir]      (needs makensis, curl, unzip, npm)
set -euo pipefail

NODE_VERSION=22.23.5
NODE_SHA256=4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3

root="$(cd "$(dirname "$0")/../.." && pwd)"
here="$root/installers/windows"
out="$(mkdir -p "${1:-$root/dist/installers}" && cd "${1:-$root/dist/installers}" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
for t in makensis curl unzip npm node; do command -v "$t" >/dev/null || { echo "cần $t" >&2; exit 1; }; done
[ -f "$root/apps/worker/dist/cli.js" ] && [ -f "$root/packages/contracts/dist/index.js" ] || { echo "chạy pnpm build trước" >&2; exit 1; }

pkg() { node -p "require('$1').$2"; }
version="$(pkg "$root/apps/worker/package.json" version)"
sharp="$(pkg "$root/apps/worker/package.json" "dependencies.sharp")"
zod="$(pkg "$root/packages/contracts/package.json" "dependencies.zod")"

# Node.js for Windows, only if the checksum matches the pinned one.
cache="${MARIS_INSTALLER_CACHE:-$HOME/.cache/maris-installers}"; mkdir -p "$cache"
zip="$cache/node-v$NODE_VERSION-win-x64.zip"
if [ ! -f "$zip" ]; then
  curl -fsSL -o "$zip.part" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-win-x64.zip"
  mv "$zip.part" "$zip"
fi
echo "$NODE_SHA256  $zip" | sha256sum -c --quiet - || { rm -f "$zip"; echo "Node.js tải về sai checksum" >&2; exit 1; }

stage="$work/stage"; mkdir -p "$stage/node" "$stage/app"
unzip -q "$zip" -d "$work"
cp "$work/node-v$NODE_VERSION-win-x64/node.exe" "$work/node-v$NODE_VERSION-win-x64/LICENSE" "$stage/node/"

# The Worker and its runtime dependencies for win32-x64 (sharp ships prebuilt Windows binaries).
app="$stage/app"
cp -r "$root/apps/worker/dist" "$app/dist"
# Media AI (sửa ảnh bằng AI): Dockerfile và run.py, dựng trên máy bằng maris-worker media-ai setup.
cp -r "$root/apps/worker/media-ai" "$app/media-ai"
rm -f "$app"/dist/*.test.js "$app"/dist/*.test.d.ts
printf '{"name":"maris-worker","version":"%s","private":true}\n' "$version" >"$app/package.json"
(cd "$app" && npm install --omit=dev --os=win32 --cpu=x64 --no-audit --no-fund --no-package-lock --loglevel=error "sharp@$sharp" "zod@$zod" >/dev/null)
rm -rf "$app/node_modules/@img/sharp-wasm32" "$app/node_modules/@emnapi"
mkdir -p "$app/node_modules/@maris/contracts"
cp -r "$root/packages/contracts/dist" "$root/packages/contracts/package.json" "$app/node_modules/@maris/contracts/"
cp "$here/maris-worker.cmd" "$here/pair.cmd" "$stage/"
cp "$root/docs/WORKER.md" "$stage/HUONG-DAN.md"

for variant in worker gpu code_runner; do
  makensis -V2 -INPUTCHARSET UTF8 -DVARIANT="$variant" -DVERSION="$version" -DSTAGE="$stage" -DOUTDIR="$out" "$here/worker.nsi"
done
( cd "$out" && sha256sum ./*Setup-"$version".exe | sed 's# \./# #' >"SHA256SUMS-$version.txt" )
ls -l "$out"
