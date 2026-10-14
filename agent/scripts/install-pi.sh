#!/usr/bin/env bash
# Instala o PrintHub Agente num Raspberry Pi (arm64). Rode como root, de dentro da pasta extraída do tar.gz.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode como root: sudo ./install-pi.sh" >&2
  exit 1
fi

arch="$(uname -m)"
if [ "$arch" != "aarch64" ] && [ "$arch" != "arm64" ]; then
  echo "Arquitetura não suportada: $arch (precisa de arm64)." >&2
  exit 1
fi

src="$(cd "$(dirname "$0")" && pwd)"
dest=/opt/printhub-agent

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "Instalando o Node 22 (NodeSource)..."
  apt-get update
  apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "Instalando o Chromium..."
apt-get install -y chromium

id printhub >/dev/null 2>&1 || useradd --system --home-dir /var/lib/printhub-agent --shell /usr/sbin/nologin printhub

mkdir -p "$dest"
cp "$src/agent.mjs" "$src/detectorWorker.mjs" "$src/package.json" "$src/package-lock.json" "$src/agent.example.json" "$dest/"
# ONNXRUNTIME_NODE_INSTALL=skip: só CPU, sem baixar binários CUDA opcionais do onnxruntime-node.
(cd "$dest" && ONNXRUNTIME_NODE_INSTALL=skip npm ci --omit=dev --no-audit --no-fund)

if [ ! -f /etc/printhub-agent.json ]; then
  cp "$src/agent.example.json" /etc/printhub-agent.json
  echo "Criado /etc/printhub-agent.json: edite com a URL e a chave do Supabase."
fi
chmod 644 /etc/printhub-agent.json

mkdir -p /var/lib/printhub-agent
chown -R printhub:printhub /var/lib/printhub-agent

cp "$src/printhub-agent.service" /etc/systemd/system/printhub-agent.service
systemctl daemon-reload
systemctl enable printhub-agent

# Modelo de IA (detecção de falhas, ~100 MB). O baixado é conferido pelo SHA-256 do agent.json/padrão.
if [ ! -f /var/lib/printhub-agent/models/failure.onnx ]; then
  answer=n
  if [ -t 0 ]; then
    read -r -p "Baixar agora o modelo de IA de detecção de falhas? [s/N] " answer || answer=n
  fi
  case "$answer" in
    s|S|y|Y)
      sudo -u printhub env STATE_DIRECTORY=/var/lib/printhub-agent node "$dest/agent.mjs" --download-model --config /etc/printhub-agent.json \
        || echo "Não consegui baixar o modelo. Tente depois com --download-model." >&2
      ;;
    *)
      echo "Modelo não baixado. Para baixar depois:"
      echo "  sudo -u printhub env STATE_DIRECTORY=/var/lib/printhub-agent node $dest/agent.mjs --download-model --config /etc/printhub-agent.json"
      ;;
  esac
fi

cat <<MSG

Instalação concluída.
1. Edite /etc/printhub-agent.json (nome, supabaseUrl, supabaseAnonKey).
2. Entre UMA vez com a sua conta (o login fica salvo e o programa sai ao terminar):
     sudo -u printhub env STATE_DIRECTORY=/var/lib/printhub-agent node $dest/agent.mjs --login --config /etc/printhub-agent.json
3. Inicie o serviço:
     sudo systemctl start printhub-agent
Logs: journalctl -u printhub-agent -f  e  /var/lib/printhub-agent/logs/
MSG
