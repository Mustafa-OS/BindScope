#!/usr/bin/env bash
# Build a self-contained static copy of the app, with the five measured runs
# baked in as files so it works with no backend. Output: frontend/dist
set -euo pipefail
cd "$(dirname "$0")/.."
VITE_API= npx --prefix frontend vite build --config frontend/vite.config.ts 2>/dev/null || (cd frontend && VITE_API= npx vite build)
python3 scripts/bake_static_api.py
echo "built frontend/dist - deploy that folder"
