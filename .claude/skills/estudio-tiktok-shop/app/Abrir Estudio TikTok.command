#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Falta instalar o Node.js: https://nodejs.org"; read; exit 1; }
node server.mjs
