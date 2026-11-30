#!/usr/bin/env bash
# Builds the server package of one MARIS release (spec Part 36–37):
#   deploy/package.sh [out-dir] [git-ref]
# -> maris-server-<v>.tar.gz and SHA256SUMS-server-<v>.txt
# The package is the source tree of git-ref (default HEAD) exactly as committed (git archive): no
# node_modules, no .env, no data, nothing that is not in the repository. maris.sh update unpacks it
# into releases/<v> and builds the images on the server. <v> is the version of the root package.json
# at git-ref, and every place of that version must agree (scripts/version.mjs check).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mkdir -p "${1:-$root/dist/release}" && cd "${1:-$root/dist/release}" && pwd)"
ref="${2:-HEAD}"
cd "$root"
for t in git node gzip sha256sum; do command -v "$t" >/dev/null || { echo "cần $t" >&2; exit 1; }; done
git rev-parse --verify -q "$ref^{commit}" >/dev/null || { echo "không thấy $ref trong kho" >&2; exit 1; }

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
git archive --format=tar "$ref" | tar -C "$work" -xf -
node "$work/scripts/version.mjs" check >&2 || { echo "số phiên bản trong $ref không khớp nhau" >&2; exit 1; }
v="$(node -p "require('$work/package.json').version")"
[ -f "$work/deploy/maris.sh" ] && [ -f "$work/deploy/compose.yaml" ] || { echo "$ref thiếu deploy/maris.sh" >&2; exit 1; }

# Same bytes for the same commit: fixed order, owner and times (the commit time), gzip without a name.
mtime="$(git log -1 --format=%cI "$ref")"
tar -C "$work" --sort=name --owner=0 --group=0 --numeric-owner --mtime="$mtime" -cf - . | gzip -n -9 >"$out/maris-server-$v.tar.gz"
( cd "$out" && sha256sum "maris-server-$v.tar.gz" >"SHA256SUMS-server-$v.txt" )
echo "$out/maris-server-$v.tar.gz"
cat "$out/SHA256SUMS-server-$v.txt" >&2
