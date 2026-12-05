#!/usr/bin/env sh
# Carsystem MVP: instala, crea la base, carga los CSV y levanta la API. Requiere Node.js 22.13+.
set -e
cd "$(dirname "$0")"
npm install --omit=dev --no-fund --no-audit
node scripts/preparar.js
echo "Abre http://localhost:3000  (Ctrl+C para detener)"
exec node --env-file=.env src/server.js
