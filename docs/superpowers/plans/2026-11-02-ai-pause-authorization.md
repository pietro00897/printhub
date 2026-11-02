# Autorização da pausa automática — GOAL 02

**Goal:** autorização explícita vigente para a impressão observada, mantendo pausas manuais.
**Base:** 7e494dba815dd056436ec9f08853acadf13a4f55 (origin/main verificada no remoto em 02/11/2026).
**Spec:** R1–R6 e T01–T09 fornecidos pelo usuário. Execução autônoma autorizada.
**Tech stack:** TypeScript/Vitest, sem dependências novas, migração ou hardware.

## Abordagem

Só cancelar o timer não cobre callbacks antigos, cache e troca de impressão. Adotar revalidação localizada antes do comando, token de revisão da autorização por impressora e identidade observável da impressão/alerta. Protocolo novo transacional entre nuvem e firmware exigiria arquitetura fora do escopo e ainda não garantiria atomicidade.

- Permissão física exige enabled explícito e prazo positivo explícito, confirmados na nuvem; disco conserva monitoramento, sem autoridade física.
- Consulta de configuração antes da pausa; falha, alerta ausente/encerrado ou identidade incerta impedem envio.
- Mudanças efetivas invalidam autorização anterior; respostas de consultas concorrentes antigas não podem restaurá-la.
- Revalidar após esperas e imediatamente antes de pause(); callbacks antigos não podem agir sobre novos alertas ou após stop/start.
- Mudança salva offline ainda não está efetiva no agente. Documentar propagação, janela entre última leitura e envio e impossibilidade de recolher comando já transmitido.
- Início observado + arquivo não são UUID universal de execução do firmware; documentar reinício invisível do mesmo arquivo entre observações.
- Pausas automáticas são diretas; fila de comandos manuais mantém comportamento. Sem alterações financeiras/estoque/modelo/firmware.

## Plano

- [x] Baseline, isolamento e dependências sem lifecycle scripts.
- [x] Regressões permanentes T01–T09: RED antes de implementação.
- [x] Configurações: autorização explícita, invalidação e ordenação das leituras.
- [x] Watcher: vínculo à impressão/alerta, cancelamento e revalidação após awaits.
- [x] Padrão seguro no app e documentação de compatibilidade/propagação.
- [x] GREEN, suíte segura do agente, tipos/lint/build e revisão independente.
- [x] Commit local e relatório; sem push, merge ou remoção de worktrees.

## Foco da revisão

T01 zero; T02 IA desabilitada; T03 resolvido/ignorado/ausente; T04 arquivo/início diferentes; T05 autorização válida; T06 driver somente leitura; T07 cache/erro/ausência; T08 mudanças durante refresh/status/upload/inferência; T09 stop/start e duplicações.

## Registro

Preflight: relatório não rastreado preservado na origem. Worktree gerenciada exclusiva, branch codex/goal02-ai-pause-authorization. Escrita local comprovada.


## Evidências de conclusão

- Baseline relevante: 74 testes aprovados antes da correção. RED das primeiras regressões: 15 falhas e 3 aprovações.
- Regressões permanentes: watcher.authorization.test.ts e aiSettings.authorization.test.ts cobrem T01–T09; inclui dois watchers simultâneos e novo ciclo após troca de arquivo.
- Revisão independente encontrou interferência entre refresh simultâneos. Reproduzida em RED, corrigida aguardando consulta vigente, conferida com teste integrado e revisão aprovada. Delta de troca de arquivo também aprovado.
- Aplicativo completo: 846 testes aprovados/0 falhas; configurações: 14 aprovados. Tipos/lint/build aprovados.
- Agente completo: 479 aprovados/5 falhas preexistentes/1 ignorado (modelo real opcional); tipos/lint/build aprovados.
- Mesmas cinco falhas reproduzidas na base 7e494db: jobs/slice.test.ts (2) e slicer/profiles.test.ts (3), fixtures com caminhos POSIX no Windows. Não alteradas por estarem fora do escopo.
- Testes com guard de rede bloqueando conexões fora de loopback; portas locais apenas para servidores fictícios dos testes. TMP isolado; nenhum agente real, slicer real, credencial real ou impressora utilizados. Instalação de dependências com npm ci --ignore-scripts, sem alteração dos lockfiles.
- Limites: mudanças locais/offline ainda dependem de sincronização; consulta remota e comando ao firmware não são atômicos. Comando entregue ao driver não pode ser recolhido. Reinício invisível do mesmo arquivo entre observações pode não ser distinguível sem identidade adicional fornecida pelo firmware. Agentes antigos precisam ser atualizados.
- Estado de entrega: commit somente na branch de trabalho; sem merge, fast-forward, push ou integração. Relatório da auditoria preservado na worktree original.

- Seleção final IA/configuração/alertas/comandos/runtime/limites: 153 aprovados, 1 ignorado (modelo real opcional). Registros de execução em diretório temporário exclusivo.
- Durante a validação, origin/main avançou para b8e7aa8e7d823eecb2c6a020e35513cbeda3217b (2 commits). Diferenças inspecionadas: apenas formulários/importação de orçamentos, sem sobreposição com os arquivos desta correção. Base inicial preservada; nenhuma integração automática. Conferir CI contra a estável vigente antes de integrar.
