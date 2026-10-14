#!/usr/bin/env bash
# Gera dist/printhub-agent-pi.tar.gz (rode "npm run build" antes, dentro de agent/).
set -euo pipefail
cd "$(dirname "$0")/.."
for f in agent.mjs detectorWorker.mjs; do
  [ -f "dist/$f" ] || { echo "Faltando dist/$f. Rode npm run build." >&2; exit 1; }
done
out=dist/printhub-agent-pi
rm -rf "$out" dist/printhub-agent-pi.tar.gz
mkdir -p "$out"
cp dist/agent.mjs dist/detectorWorker.mjs package.json package-lock.json "$out/"
cp agent.pi.example.json "$out/agent.example.json"
cp scripts/install-pi.sh scripts/printhub-agent.service "$out/"
chmod +x "$out/install-pi.sh"
tar -C dist -czf dist/printhub-agent-pi.tar.gz printhub-agent-pi
echo "Gerado dist/printhub-agent-pi.tar.gz"
