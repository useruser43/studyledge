#!/usr/bin/env bash
# Uploads storage/keep/index.html to R2 (files.studyledge.com/keep/index.html):
# the invisible page that asks the browser to keep titles' saved progress.
set -euo pipefail
cd "$(dirname "$0")/.."
npx wrangler r2 object put studyledge-files/keep/index.html --file storage/keep/index.html \
  --content-type 'text/html; charset=utf-8' --cache-control 'public, max-age=3600' --remote
