#!/usr/bin/env bash
# Roda a Luna localmente (sem Docker). Requer Node 18+.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  echo "Falta o .env — copie de .env.example e preencha GEMINI_API_KEY." >&2
  exit 1
fi
exec node server.js
