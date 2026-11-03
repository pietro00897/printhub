# GOAL 02.2 — Bloqueadores da autorização automática

**Spec:** R01–R04, REV-A–D2 e critérios fornecidos pelo usuário no GOAL 02.2.
**Base:** c00a20f2c78ff5d0efb1639c013a7feb3768753c, equivalente a 0c9ec88 sobre main 2897409; remoto conferido em 03/11/2026.
**Execução:** autônoma, TDD, worktree nova. Sem push, integração, hardware, credenciais ou migrações.

## Decisões

- Identidade somente por arquivo/início é insuficiente; geração observacional no monitor será renovada em transições incompatíveis, troca de arquivo, tempo significativamente regressivo e reinício. Regressão de até 1 segundo é tolerada como um quantum de telemetria em segundos; o máximo observado impede acumular pequenas regressões indefinidamente. Uma amostra antiga significativa também invalida por incerteza, não é declarada prova física de nova impressão.
- Leituras de status do monitor são serializadas por impressora; retornos de uma execução anterior do monitor devem ser descartados. Status fresco para pausa também passa pela observação de identidade. Não modificar histórico/projetos/estoque nem drivers físicos.
- Política canônica compartilhada: validade de duas horas já existente; expiração quando idade > 2h, preservando o limite exato da ação remota. Prazo automático finito de 0 a 120 min. Acima disso, sem autorização; não parcelar temporizadores para um alerta que já estaria expirado.
- Deadline e expiração locais usam duração monotônica e são revalidados no callback e após awaits antes do envio. Criação local anterior ao upload é conservadora; reabertura não renova a validade. Comando já transmitido não é recolhido.
- Normalização conservadora comum a app/agente: bloco sem os campos de autorização explícitos começa em só avisar. Salvar normaliza sem promover permissão. Escolher prazo positivo e IA ligada explicitamente produz contrato reconhecido pelo agente. Campos não físicos, como sensibilidade, mantêm padrões existentes.
- Atualizar checklist, operação do agente e spec histórica com a política de confirmação remota. Nenhuma implantação.

## Plano / registro

- [x] Baseline relevante, dependências sem lifecycle e guard de rede.
- [x] RED: regressões permanentes de execução, deadline/TTL e configuração parcial.
- [x] GREEN: identidade observacional e integração com watcher.
- [x] GREEN: prazo limitado e expiração consistente, sem alterar fila manual.
- [x] GREEN: contrato conservador e confirmação explícita no app/agente.
- [x] Documentação, suítes, tipos, lint, builds e revisão independente.
- [x] Entrega por commit local; preservar todas as referências anteriores e verificar worktree limpa após o commit.

Limite inerente: firmware sem ID de execução pode reiniciar o mesmo arquivo inteiramente entre amostras sem qualquer sinal observável. Não prometer identidade física universal nem revogação instantânea entre Supabase e equipamento.

## Evidências de validação (03/11/2026)

Windows, Node 22.23.2, Vitest 5.0.4. Dependências instaladas com `npm ci --ignore-scripts --no-audit --no-fund`, sem alterar lockfiles. Testes Node usam preload que bloqueia conexões não loopback, TMP próprio, drivers/cloud simulados e IndexedDB falso. Loopback somente para fixtures sintéticas; variáveis Supabase apontam para `http://127.0.0.1:1` com chave fictícia. Modelo real opcional não habilitado. Não foi iniciado nenhum agente, serviço de monitoramento ou procedimento físico.

Arquivos de evidência ficam fora do repositório em `%TEMP%/printhub-goal022-validation-6t0c0wqp` (logs, guard e caches). Dependências Deno foram previamente obtidas do registro público; a execução abaixo ocorreu com cache e permissões negadas.

| Comando / diretório | Resultado final |
|---|---|
| `npm test` em agent | 507 aprovados, 5 falhas preexistentes, 1 ignorado; 513 casos em 46 arquivos |
| `npx vitest run src/ai/aiSettings.authorization.test.ts src/ai/watcher.authorization.test.ts src/ai/aiSettings.safety.test.ts src/ai/watcher.safety.test.ts src/ai/watcher.test.ts src/ai/aiSettings.test.ts src/ai/alerts.test.ts src/printers/monitor.test.ts src/printers/commands.test.ts --maxWorkers=2` em agent | 140 aprovados em 9 arquivos |
| `npm test -- --maxWorkers=2` em app | 902 aprovados em 129 arquivos |
| `npx tsc --noEmit`, `npm run lint`, `npm run build` em agent | Todos com saída 0 |
| `npm run lint`, `npm run build` em app | Ambos com saída 0; build inclui `tsc -b` |
| `deno test --cached-only --no-prompt --deny-net --deny-read --deny-write --deny-env --deny-run --deny-ffi cloud/supabase/functions/_shared` | 35 aprovados, nenhuma falha |
| `deno check cloud/supabase/functions/ai-action/index.ts cloud/supabase/functions/market-search/index.ts` | Ambos aprovados; somente compilação, nenhum handler iniciado |
| Base 2897409: `npx vitest run src/jobs/slice.test.ts src/slicer/profiles.test.ts` em cópia temporária de agent | 25 aprovados e as mesmas 5 falhas Windows |

As cinco falhas são duas em `jobs/slice.test.ts` (caminho baixado e `payload.fileName`) e três em `slicer/profiles.test.ts` (lista, aviso de JSON inválido e `presetNames/findPreset`). Fixtures usam caminhos POSIX com implementação de caminhos Windows; não foram corrigidas. A suíte completa do agente **não** está verde. O caso ignorado exige modelo real opcional, fora desta validação simulada.

Durante a primeira execução completa após as últimas regressões, o app teve 900 aprovações e duas falhas (`PrintToDialog`: arquivo local ausente; `LocationsSection`: reordenação). A execução completa posterior com dois workers passou os 902 casos. Os dois arquivos também passaram na base estável (22 casos), sem reproduzir a falha nessa comparação. Registrar como instabilidade observada sob concorrência, de causa ainda não comprovada; não declarar essas falhas como regressões comprovadas nem como defeitos preexistentes comprovados. Nenhum desses fluxos foi alterado. Avisos de canvas no jsdom e de chunks grandes no build permanecem sem impedir os comandos.

As 33 regressões do GOAL 02 continuam presentes e aprovadas (31 do agente e duas do app). Foram adicionados 32 casos: 15 em watcher.safety, oito em aiSettings.safety, três no monitor e seis na interface. O RED inicial mostrou sete falhas novas no agente e duas no app antes das mudanças de produto. Testes adicionais cobrem confirmação parcial/completa, fronteiras temporais e resposta anterior ao reinício.

Uma revisão independente estática encontrou que NumberInput mantinha o último número ao apagar/digitar texto inválido. O campo de prazo foi isolado com texto controlado e ganhou regressões para vazio, `abc` e `1e309`, sem mudar o componente genérico. A reavaliação não encontrou bloqueadores restantes. Nenhum teste ou revisão em mocks comprova segurança física universal.

Não houve CI remoto do candidato: este GOAL proíbe publicação e integração. A referência remota main permaneceu em 289740993871db7b518ace62e8a709f618d82cb7 na reconferência. Para futura integração, repetir revisão e CI no fluxo de PR protegido, sem implantar agentes. 120 minutos é teto de validade; latência pode fazer expirar antes da emissão e nesse caso a pausa é bloqueada.
