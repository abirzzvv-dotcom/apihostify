#!/bin/sh
set -e

cd "$(dirname "$0")"

echo "==> Clearing stale lockfile..."
rm -f pnpm-lock.yaml

echo "==> Installing dependencies..."
pnpm install --ignore-workspace

echo "==> Building..."
node build.mjs

echo ""
echo "Done! Start the server with:"
echo "  node --enable-source-maps dist/index.mjs"
