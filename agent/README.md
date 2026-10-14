# PrintHub Agente

Programa que roda no PC/notebook (Windows) ou no Raspberry Pi e executa os trabalhos pedidos pelo app:
fatiar STL/3MF com o OrcaSlicer ou o Orca-Flashforge e buscar preços na Amazon e na Shopee.

## Instalação no Windows

1. Baixe `printhub-agent-windows.zip` (artefato do workflow de release) e extraia, por exemplo, em `C:\PrintHub\agente`.
2. Abra `PrintHub Agente.cmd`. Na primeira vez ele cria o `agent.json` a partir do exemplo e abre o Bloco de Notas:
   preencha `name`, `supabaseUrl`, `supabaseAnonKey` e os caminhos dos fatiadores.
3. Abra `PrintHub Agente.cmd` de novo. Sem login, o agente abre uma página no navegador: entre com a mesma conta do app.
4. O ícone aparece na bandeja. O menu tem Pausar/Retomar, Abrir pasta de logs, Abrir configuração, Entrar novamente,
   Iniciar com o Windows (liga/desliga) e Sair.

Não precisa instalar o Node: o `node.exe` vai dentro do zip.

## Instalação no Raspberry Pi (arm64)

```bash
tar xzf printhub-agent-pi.tar.gz
cd printhub-agent-pi
sudo ./install-pi.sh
```

O script instala o Node 22 e o Chromium, copia o agente para `/opt/printhub-agent`, cria `/etc/printhub-agent.json`
e habilita o serviço `printhub-agent` (modo `--headless`). Depois:

1. Edite `/etc/printhub-agent.json`.
2. Entre uma vez: `sudo -u printhub env STATE_DIRECTORY=/var/lib/printhub-agent node /opt/printhub-agent/agent.mjs --login --config /etc/printhub-agent.json`
   (o programa pede e-mail e senha, salva a sessão e sai).
3. `sudo systemctl start printhub-agent`.

No Pi não há fatiador: ele atende só as buscas de mercado (Amazon e Shopee).

## Perfis do Orca / Orca-Flashforge

No fatiador, exporte os perfis (máquina, processo e filamento) como `.json` para as pastas indicadas em `slicers.<fatiador>.profilesDir`
do `agent.json` (por exemplo `C:\PrintHub\perfis\orca` e `C:\PrintHub\perfis\orca-flashforge`). Reinicie o agente: os nomes
aparecem no app, em Config → Agentes, e nos seletores de perfil.

## Logs

- Windows: pasta `logs\` ao lado do `agent.json` (menu da bandeja → Abrir pasta de logs).
- Pi: `/var/lib/printhub-agent/logs/` e `journalctl -u printhub-agent`.

Um arquivo por dia (`agent-AAAA-MM-DD.log`), mantidos por 7 dias.

## Desenvolvimento

```bash
npm ci
npm test && npx tsc --noEmit && npx oxlint
npm run build                           # dist/agent.mjs
node scripts/package-win.mjs --dry-run  # monta a pasta sem baixar o Node
bash scripts/package-pi.sh              # dist/printhub-agent-pi.tar.gz
```
