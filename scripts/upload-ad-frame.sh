#!/usr/bin/env bash
# Uploads storage/ad/frame.html to R2 (files.studyledge.com/ad/frame.html).
# Short cache, so a change reaches visitors within 5 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
npx wrangler r2 object put studyledge-files/ad/frame.html --file storage/ad/frame.html \
  --content-type 'text/html; charset=utf-8' --cache-control 'public, max-age=300' --remote
