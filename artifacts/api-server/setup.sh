#!/bin/sh
set -e

cd "$(dirname "$0")"

echo "==> Installing dependencies..."
pnpm install --ignore-workspace

echo "==> Approving build scripts (esbuild)..."
pnpm rebuild esbuild 2>/dev/null || true

echo "==> Building..."
node build.mjs

echo ""
echo "Done! Start the server with:"
echo "  node --enable-source-maps dist/index.mjs"
