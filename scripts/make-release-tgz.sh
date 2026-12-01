#!/usr/bin/env bash
# Build a distributable Local add-on tarball (.tgz) for "Install from disk".
#
# Output: dist/local-addon-wp-hydrate-<version>.tgz
# Contents: standard npm tarball (top-level "package/" folder) with package.json,
# icon.svg, manifest.json, README.md, freshly compiled lib/, and bundled runtime
# node_modules (extract-zip + transitive deps, via bundledDependencies).
#
# Usage: npm run package
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="$PWD/dist"

# 1. Fresh compile from src/ -> lib/
npm run build

# 2. Clean dist/ and pack a standard gzipped npm tarball (.tgz)
rm -rf "$OUT"
mkdir -p "$OUT"
TARBALL=$(npm pack --silent --cache "${TMPDIR:-/tmp}/npm-pack-cache" --pack-destination "$OUT" | tail -n 1)

echo "Built $OUT/$TARBALL ($(du -h "$OUT/$TARBALL" | cut -f1))"
