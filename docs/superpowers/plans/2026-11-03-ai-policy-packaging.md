# GOAL 02.4 — Política de IA distribuível

**Goal:** corrigir somente R05, sem mudar regras de autorização, e impedir regressão no contexto de coleta da Edge Function.
**Spec:** requisitos do usuário em GOAL 02.4 nesta conversa.
**Base:** b4b72849e1fb7d69666efe2ecbf38f438992c1a3. Main remota avançou para f3391c8: somente importação/orçamento no app, sem sobreposição com IA/cloud/CI. Não integrar essas mudanças neste GOAL.
**Execução:** skills de diagnóstico, TDD, worktree, plano e execução inline; uma revisão independente final. Sem push, PR, merge, migração, produção ou hardware.

## Decisão técnica

A: mover a definição canônica, byte a byte, para `cloud/supabase/functions/_shared/ai/policy.ts`. `shared/aiPolicy.ts` vira somente reexportação, preservando caminhos existentes de Node/frontend. `action.ts` usa import local. Uma definição, sem geração e sem mudanças no watcher, driver ou UI.

B: cópia gerada exigiria sincronização e novos artefatos; desnecessária. C: mudar raiz/configuração de distribuição adicionaria passos e dependência de versão sem benefício frente à relocação. Não atualizar CLI nem introduzir Docker.

Rota definida para o gate: Supabase CLI 2.121.0, `--workdir cloud --use-api`. A documentação existente usa `cloud` e deploy manual, sem CLI fixada nem workflow de deploy de funções. API é a rota esperada e explicitamente exercitada aqui; não se afirma que tenha sido o método histórico de uma implantação real.

## Etapas

- [x] Nova worktree limpa e dependências sem lifecycle; isolamento verificado.
- [x] Gate permanente local de grafo Deno e testes; RED no código anterior.
- [x] Reprodução CLI sintética com proxy que nunca encaminha, após autocheck de barreira e CLI list fictício.
- [x] Relocação da política sem diferença de conteúdo; reexportação compatível e GREEN nos mesmos gates.
- [x] Testes semânticos, regressões S01/R01–R04, tipos/lint/build e suítes completas seguras.
- [x] Documentar rota/gate, inserir verificação sem deploy no job cloud e obter revisão independente.
- [x] Entrega por commit local; verificar worktree limpa depois do commit e preservar referências anteriores.

## Revisão e limites

O gate de CI não executará deploy: valida o grafo local com `deno info --no-remote --no-npm`, dependências locais contidas em cloud, módulo canônico presente e realpaths contidos. Os nós remotos ficam intencionalmente não resolvidos nesse grafo; `deno check` verifica-os separadamente. Testes locais de CLI somente em cópia sintética, projeto/token fictícios e proxy deny-all previamente verificado. Falha de rede após coleta é sucesso da verificação local, nunca implantação bem-sucedida. Preservar TTL=2h, expiração idade>TTL, 0..120min e todas as demais permissões.

Revisar imports transientes, symlinks, módulos ausentes, comparação com conteúdo canônico e preparação sem arquivos privados. Registrar falhas Windows conhecidas e intermitência do app; não reduzir concorrência apenas para apresentar verde. Todo artefato temporário fica fora do repositório.

## Evidências finais — 03/11/2026

Windows, Node 22.23.2, Vitest 5.0.4, Deno 2.9.7 e CLI Supabase 2.121.0. `npm ci --ignore-scripts --no-audit --no-fund` em agent/app; nenhum lockfile alterado. Node com preload que bloqueia rede não loopback, TMP exclusivo, drivers/cloud simulados, relógios virtuais e IndexedDB falso. App usa URL loopback não servida e chave fictícia. Deno usa cache isolado e testes com permissões de rede/read/write/env/run/ffi negadas; obtenção prévia de dependências somente de registros públicos.

Artefatos externos: `%TEMP%/printhub-goal024-validation-t3ic41ff`. Incluem `probe_cli.py`, JSON/logs CLI, grafos antes/depois, logs dos testes e fixture de junction. O probe usa ambiente de processo restrito, sem credenciais herdadas, token/projeto fictícios, proxy deny-all e autocheck HTTP/CONNECT. Uma consulta `functions list` fictícia deve ser negada pelo mesmo proxy antes de qualquer tentativa sintética de coleta. Nenhuma requisição é encaminhada ao provedor real.

RED: gate rejeitou o módulo fora de cloud; CLI falhou em `../shared/aiPolicy.ts: invalid argument`. GREEN: gate e CLI enumeram entry/action/policy, todos contidos em cloud; CLI chega ao erro deliberado `unexpected deploy status 403: R05_AUDIT_EGRESS_DENIED`, sem implantação. A saída não é declarada sucesso de deploy. A primeira asserção do probe esperava um nome JSON de erro; foi ajustada ao erro textual efetivamente emitido, sem alterar o produto ou o isolamento.

Conteúdo canônico: mesmo blob Git `9b10b2a9210eebb22585e9aaf047d0e1c7de6daf` e mesmo SHA256 LF `ae1847962371f187663170bb623153e922a9a5517f50bc68cb4ecd13f98a5693`. Não foram alterados watcher, settings do agente, monitor, drivers, UI, fórmulas, estoque, projetos ou release. Testes comprovam também identidade das funções exportadas pela entrada compatível e pela política canônica.

| Comando / verificação | Resultado |
|---|---|
| `npm test` em agent | 507 aprovados, 5 falhas Windows conhecidas, 1 ignorado; 513 casos/46 arquivos |
| `npx vitest run src/ai/aiSettings.authorization.test.ts src/ai/watcher.authorization.test.ts src/ai/aiSettings.safety.test.ts src/ai/watcher.safety.test.ts src/ai/watcher.test.ts src/ai/aiSettings.test.ts src/ai/alerts.test.ts src/printers/monitor.test.ts src/printers/commands.test.ts` em agent | 140 aprovados/9 arquivos, incluindo S01 e R01–R04 |
| `npm test` em app | 902 aprovados/129 arquivos, concorrência padrão, sem alterar workers |
| `npx tsc --noEmit`, `npm run lint`, `npm run build` em agent | Todos saída 0 |
| `npm run lint`, `npm run build` em app | Ambos saída 0; build inclui `tsc -b` |
| `deno test --cached-only --no-prompt --deny-net --deny-read --deny-write --deny-env --deny-run --deny-ffi cloud/supabase/functions/_shared cloud/scripts` | 46 aprovados: 35 anteriores + 11 novos |
| `deno check --cached-only cloud/supabase/functions/ai-action/index.ts cloud/supabase/functions/market-search/index.ts cloud/scripts/check-ai-package.ts` | Aprovado |
| `deno lint cloud/scripts cloud/supabase/functions/_shared/ai/policy.ts shared/aiPolicy.ts` | 5 arquivos, aprovado |
| Gate com permissões de leitura limitadas equivalentes ao novo passo CI | 3 módulos locais e política canônica, aprovado |
| Fixture temporária com junction em cloud apontando para fora | Rejeitada por realpath, como esperado |
| Cópia temporária da base b4b7284: `npx vitest run src/jobs/slice.test.ts src/slicer/profiles.test.ts` | Mesmas 5 falhas e 25 aprovações |

As cinco falhas são duas em jobs/slice e três em slicer/profiles, relacionadas a paths POSIX no Windows; não foram corrigidas nem atribuídas a R05. O ignorado exige modelo ONNX real opcional. A suíte completa do agente não está verde. Não houve falha intermitente do app nesta execução; resultados históricos continuam limitados aos respectivos relatos. Avisos de canvas/jsdom e tamanho de chunks não impediram os comandos.

Revisão independente: sem achados acionáveis; 11 testes puros também aprovados pelo revisor. Ele confirmou equivalência do corpo, separação entre typecheck remoto e gate local e ausência de deploy no CI. A fixture de junction foi executada pelo implementador após essa revisão, sem mudança de código.

A main remota avançou durante a sessão para e2209510ec279a1403e654706e551825d92fae19. O segundo avanço foi inspecionado: custos/PDF e imagens do app, inclusive SettingsScreen fora do bloco PrinterRow/IA; sem mudança na política, cloud ou CI. Nenhuma dessas alterações foi incorporada, sobrescrita ou reescrita. `origin/main` local permanece em 2897409; main local antiga permanece intocada. O futuro gate de integração precisa atualizar a base e revalidar a composição; este GOAL termina no commit local, sem publicação nem CI remoto.
