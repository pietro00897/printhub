# PrintHub Agente

Programa que roda no PC/notebook (Windows) ou no Raspberry Pi e executa os trabalhos pedidos pelo app:
fatiar STL/3MF com o OrcaSlicer ou o Orca-Flashforge e buscar preços na Amazon e na Shopee.

## Instalação no Windows

1. Baixe `printhub-agent-windows.zip` (artefato do workflow de release) e extraia, por exemplo, em `C:\PrintHub\agente`.
2. Abra `PrintHub Agente.cmd`. Na primeira vez ele cria o `agent.json` a partir do exemplo e abre o Bloco de Notas:
   preencha `name`, `supabaseUrl`, `supabaseAnonKey` e os caminhos dos fatiadores.
3. Abra `PrintHub Agente.cmd` de novo. Sem login, o agente abre uma página no navegador: entre com o mesmo e-mail e senha do app.
   Se você criou a conta com o Google, defina antes uma senha no app (Config → Trocar senha).
4. O ícone aparece na bandeja. O menu tem Pausar/Retomar, Abrir pasta de logs, Abrir configuração, Entrar novamente,
   Iniciar com o Windows (liga/desliga) e Sair.
5. O agente roda sem janela: só o ícone na bandeja. O ponto de cor no canto do ícone mostra o estado
   (verde: ocioso, azul: trabalhando, cinza: pausado, vermelho: sem conexão). Para encerrar, use **Sair** no menu da
   bandeja. Dica: arraste o ícone da setinha ^ para a barra de tarefas, para ele ficar sempre visível.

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

**Alternativa sem exportar:** aponte `profilesDir` direto para a pasta de perfis do próprio Orca
(`%APPDATA%\OrcaSlicer\user\<id>`, que tem as subpastas `machine`, `process` e `filament`) e `dataDir` para a pasta de dados
(`%APPDATA%\OrcaSlicer`). Os perfis do usuário herdam (`inherits`) de perfis do sistema, que o Orca guarda em formato binário;
com `dataDir` o agente chama o fatiador com `--datadir` e a herança é resolvida. Assim os perfis ficam sempre iguais aos do Orca,
sem exportar nada. Exemplo (barras duplas no JSON):

```json
"orca": {
  "exe": "C:\Program Files\OrcaSlicer\orca-slicer.exe",
  "profilesDir": "C:\Users\VOCE\AppData\Roaming\OrcaSlicer\user\<id>",
  "dataDir": "C:\Users\VOCE\AppData\Roaming\OrcaSlicer"
}
```

O `dataDir` é opcional; sem ele vale o modo de perfis exportados.

## Impressoras (Fase 3)

Acrescente o bloco `printers` ao `agent.json` do agente da casa onde ficam as impressoras. O `printerId` é o id da impressora no app (Config → Impressoras):

```json
"printers": [
  { "printerId": "ID-DA-IMPRESSORA-NO-APP", "driver": "flashforge", "host": "192.168.0.50", "serialNumber": "SNMOMC...", "checkCode": "12345678" },
  { "printerId": "ID-DE-OUTRA-IMPRESSORA", "driver": "flashforge-readonly", "host": "192.168.0.51" },
  { "printerId": "ID-DE-UMA-IMPRESSORA-KLIPPER", "driver": "moonraker", "host": "192.168.0.60", "apiKey": null }
]
```

- **AD5X com firmware original (`flashforge`):** na tela da impressora, ative o **modo LAN** (Configurações → Rede). O **Check Code** e o **número de série** aparecem na mesma tela (ou em Sobre).
  A AD5X tem home só de todos os eixos e aceita no máximo 265 °C no bico e 100 °C na mesa.
- **AD5X sem modo LAN (`flashforge-readonly`):** só `printerId` e `host`, sem serial nem Check Code. O agente **só lê**: status, progresso, temperaturas e luz pela porta TCP 8899 (comandos `M115`, `M27`, `M119`, `M105`, uma conexão por consulta) e a câmera MJPEG em `http://IP:8080/?action=stream`. Pausar, cancelar, enviar arquivo e mover continuam só no Flash Studio e no celular; o app esconde esses controles. O tempo restante não é informado por esse canal.
- **AD5X com zMod ou Neptune 4 Pro (`moonraker`):** use o IP da impressora. Coloque `apiKey` só se o Moonraker exigir.
  A luz usa por padrão `SET_LED LED=chamber_light WHITE=1/0`. Para trocar, use `"lightGcode": { "on": "...", "off": "..." }`. Com `"lightGcode": null`, o botão de luz some.
  A câmera é detectada em `/server/webcams/list`. Para forçar, use `"camera": { "snapshotUrl": "...", "streamUrl": "..." }`.
  **Sem IP fixo:** troque o `host` por `"discover": { "hostname": "mkspi" }` (o `hostname` que o Moonraker informa em `/printer/info`; nas placas MKS costuma ser `mkspi`). O agente varre a rede local (interfaces IPv4 de `/22` a `/30`; maiores, só o `/24` do PC), nas portas 80 e 7125, só com `GET /printer/info` e sem API key. Se a impressora mudar de IP, ele a reencontra sozinho, no máximo uma vez por minuto. Com `host` e `discover` juntos, o `host` é a primeira tentativa e a busca só entra quando ele não responde. Se mais de uma impressora tiver o mesmo hostname, o agente usa a de menor IP e avisa no log.
  As URLs de `camera` podem ser caminhos relativos ao host atual, por exemplo `"camera": { "snapshotUrl": "/webcam/?action=snapshot", "streamUrl": "/webcam/?action=stream" }`.
  Para conferir na rede real sem subir o agente: `node scripts/moonraker-discover-check.mjs mkspi`.
- O Check Code e a API key ficam **só** neste arquivo e nunca vão para a nuvem.
- Para reduzir o tamanho das fotos ao vivo, o agente usa o `sharp`, se estiver instalado (`npm i sharp` na pasta do agente). Sem ele, as fotos grandes são puladas.

## IA de falhas (Fase 4)

- O detector é o modelo de falhas do **Obico** (ONNX, licença AGPL, uso pessoal). Ele **não** vem no pacote. Baixe uma vez:
  - Windows: `node.exe agent.mjs --download-model` na pasta do agente;
  - Pi: `sudo -u printhub env STATE_DIRECTORY=/var/lib/printhub-agent node /opt/printhub-agent/agent.mjs --config /etc/printhub-agent.json --download-model`.
  
  O download confere o SHA-256. Se der erro, o arquivo é apagado.
- Bloco opcional no `agent.json`: `"ai": { "enabled": true, "intervalS": 15, "threads": 2 }`. No Pi, use `intervalS` 20–30 se a CPU ficar alta.
- Sem modelo, o agente continua funcionando, e o app mostra "IA: com erro" com a dica para rodar `--download-model`.
- As notificações saem pelo **ntfy**. O tópico é gerado no app (Config → Notificações), e o agente lê sozinho.

### Autorização de pausa automática (GOAL 02/02.2)

- Monitoramento e pausa são permissões distintas. Sem opções explícitas na impressora, o padrão é **só avisar**. Para permitir pausa, salve `ai.enabled: true` e `ai.autoPauseMin > 0` em Config → Impressoras. Opções positivas explicitamente persistidas continuam válidas; nenhum registro é migrado. Um bloco antigo/incompleto não concede permissão por padrão.
- Salvar no app grava primeiro no aparelho. Offline, a alteração ainda não chegou ao agente. A revogação torna-se efetiva para o agente quando uma consulta aplica a nova configuração do Supabase. O agente consulta periodicamente (60 s) e novamente antes de cada pausa automática. O disco mantém monitoramento e notificações durante indisponibilidade, mas não autoriza sozinho uma nova pausa. Falha na consulta ou alerta não verificável impede a ação física.
- Cada alerta fica vinculado à revisão de autorização e à impressão observada (impressora, início e arquivo). Revogação, mudança de prazo, perda de confirmação ou identidade incompatível invalida a pausa anterior, inclusive em callbacks atrasados. Reativar a opção não rearma esse alerta: resolva-o e permita um novo ciclo de detecção. Reiniciar o watcher descarta timers e esperas antigos; não recupera autorização de alertas antigos.
- Antes do envio, são conferidos configuração explícita vigente, capacidade `pause`, estado `printing`, identidade observada, status fresco do driver e alerta confirmado `open`. Logs distinguem autorização, revogação e envio, sem incluir tokens ou credenciais. Não há fila de comandos automáticos: o watcher chama o driver diretamente. A fila de pausas manuais do app/ntfy mantém seu comportamento; mudar para só avisar não cancela pedidos manuais já confirmados pelo usuário.
- Não existe transação atômica entre Supabase e firmware. Uma alteração remota ocorrida depois da última leitura só pode ser conhecida em consulta posterior; um comando já entregue ao driver não pode ser recolhido. A identidade disponível não é um UUID universal do firmware: um reinício do mesmo arquivo inteiramente entre observações pode ser indistinguível. Nome/início ausentes impedem pausa automática; regressão do tempo decorrido, quando informado pelo driver, também bloqueia a ação.
- A implantação exige atualizar o agente de cada local, além do aplicativo. App atualizado com agente antigo não oferece as novas garantias. Os testes de regressão usam drivers simulados e relógio virtual; não constituem validação em equipamento físico.

## Logs

- Windows: pasta `logs\` ao lado do `agent.json` (menu da bandeja → Abrir pasta de logs).
- Pi: `/var/lib/printhub-agent/logs/` e `journalctl -u printhub-agent`.

Um arquivo por dia (`agent-AAAA-MM-DD.log`), mantidos por 7 dias.

## Desenvolvimento

```bash
npm ci
npm test && npx tsc --noEmit && npx oxlint
npm run build                           # dist/agent.mjs + dist/detectorWorker.mjs (worker da IA; sempre juntos)
node scripts/package-win.mjs --dry-run  # monta a pasta sem baixar o Node
bash scripts/package-pi.sh              # dist/printhub-agent-pi.tar.gz
```

#### Identidade, prazo e validade (GOAL 02.2)

O agente mantém uma geração observacional por impressora. Troca de arquivo, transição incompatível, perda confirmada de identidade, reinício do monitor ou regressão relevante do tempo invalidam a geração anterior. Até um segundo de variação é tratado como quantização da telemetria em segundos; o máximo observado evita acumular pequenos recuos. Uma leitura significativa fora de ordem também torna a identidade incerta e bloqueia o ticket, sem afirmar que houve uma nova execução física. A leitura fresca anterior à pausa passa pela mesma verificação.

Os alertas autorizam no máximo duas horas, contadas conservadoramente desde a criação local anterior ao upload; reabrir alerta não renova esse limite. Idade igual ao limite é válida e idade maior é expirada, em conformidade com a ação remota. Prazos de pausa válidos vão de 0 a 120 minutos. O aplicativo bloqueia salvar prazos inválidos; o agente trata dados inválidos/legados de modo conservador, sem autorização. O prazo e a validade são conferidos em relógio monotônico antes do envio, após as operações assíncronas. Um callback antecipado apenas agenda o tempo restante, sem emitir pausa.

120 minutos é o teto da validade, não uma garantia de envio: latência de timer, driver ou consultas pode ultrapassar o vencimento e impedir a pausa. O agente não prolonga a validade para compensar atrasos.

Blocos parciais, como `ai: { autoPauseMin: 5 }`, aparecem como só avisar e são salvos sem conceder permissão. Uma escolha deliberada de prazo positivo com IA ligada gera configuração completa; blocos completos válidos continuam funcionando. Não há migração nem concessão implícita a partir de valores visuais.

Continuam os limites de propagação e a impossibilidade de recolher comando entregue ao driver. Sem ID universal do firmware, reinício do mesmo arquivo inteiramente entre observações e sem mudança perceptível continua indistinguível. A correção não modifica a fila manual, parâmetros físicos, firmware ou o detector ONNX. Atualize aplicativo e agentes somente numa implantação futura autorizada; nenhuma validação em mock certifica hardware real.

## Catálogo de fatiados (`watchFolders`)

O agente vigia as pastas onde os fatiadores deixam o arquivo fatiado, copia o arquivo na hora (o Flash Studio apaga e sobrescreve a cada envio), lê gramas, tempo e filamentos com o mesmo leitor do app e registra tudo no catálogo da nuvem (tabela `sliced_files`, bucket privado `sliced-files`). O mesmo conteúdo (SHA-256) nunca entra duas vezes.

- **Copias locais:** `fatiados/` ao lado do `agent.json` (índice e pendentes em `fatiados/index.json`). Sem login ou sem nuvem, a cópia fica guardada e o envio é refeito na varredura seguinte (a cada 30 s). Cópias já enviadas há mais de 30 dias são apagadas.
- **Padrão no Windows** (quando o campo não existe no `agent.json`): `%TEMP%\orca-flashforge\slice` (Flash Studio, `.3mf`, com o log em `%APPDATA%\Orca-Flashforge\log` para o nome do projeto e os slots do IFS) e `%TEMP%\orcaslicer_model` (OrcaSlicer, recursivo, `.gcode`). Fora do Windows o padrão é nenhuma pasta. `"watchFolders": []` desliga (use no Pi).
- **Campos de cada pasta:** `path` (aceita `%VAR%`; variável inexistente deixa a pasta indisponível, com aviso no log), `source` (`flash-studio`, `orcaslicer` ou `folder`, padrão `folder`), `recursive` (padrão `false`), `extensions` (minúsculas, com ponto; padrão `[".3mf", ".gcode", ".gx"]`) e `logDir` (só `flash-studio`; padrão `null`).
- O log do Flash Studio não é uma API: a leitura dele é melhor esforço, e o arquivo entra no catálogo mesmo que o log não seja entendido.
