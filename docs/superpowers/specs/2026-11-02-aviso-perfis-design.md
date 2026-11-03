# AG2: avisar antes de fatiar quando a impressora não tem perfis

## Problema
Impressora sem perfis de fatiamento (`PrinterProfile.slicePresets`) manda o trabalho e
ele falha depois no agente com `Trabalho inválido: falta "machine".`
(agent/src/jobs/slice.ts). O agente exige `machine` e `process`; `filament` é opcional.

## Decisões do Pedro (2026-11-02)
- O aviso traz um link **"Escolher em Config ↗"** que abre a Config **em nova aba**, já
  rolada até a impressora, para não perder os arquivos importados e a mesa (que ficam só
  na memória da tela de orçamento).
- Perfil escolhido que não aparece em nenhum agente **bloqueia** o botão. Agente que não
  publicou a lista (antigo, ou lista vazia daquele tipo) não bloqueia.

## Regra (uma mensagem só, a primeira que valer)
1. Falta `machine` e/ou `process` na impressora (dado local, vale offline):
   - os dois: `A {Impressora} está sem perfis de fatiamento`
   - um: `A {Impressora} está sem perfil de máquina` / `… sem perfil de processo`
   - link: `Escolher em Config`
2. Sem internet: `Fatiar precisa de internet` (como hoje).
3. Sem agente / agente antigo: mensagens atuais (24 h / `Atualize o agente para fatiar a mesa.`).
4. Perfil (máquina, processo ou filamento, se escolhido) que não está na lista publicada
   (`agents.presets[fatiador]`, via `presetOptions`) quando essa lista não é vazia:
   `O perfil “{nome}” não está em nenhum agente` · link `Trocar em Config`.

As mensagens novas não têm ponto final: a janela de importar monta
`Fatiar no agente indisponível: {motivo}.` (a função `blockerText` não pode deixar `..` nem
pôr o nome da impressora em minúscula — o artigo "A" resolve o segundo caso).

No `SlicePanel` (que tem os campos de perfil na própria tela) a regra 1 olha o valor da
tela e diz `Escolha o perfil de máquina acima` (ou `de processo`), sem link.

## Compatibilidade
Nada muda no agente. A lista de perfis já é publicada em `agents.presets` desde antes da
v0.3.0; se faltar, a regra 4 não se aplica.

## Link
`#/config?impressora={id}` em nova aba (`target="_blank" rel="noopener"`). A Config rola até o
form da impressora e põe o foco no primeiro perfil vazio. `aria-label`:
`Escolher perfis da {Impressora} em Config (abre em nova aba)`; ícone ↗ `aria-hidden`;
alvo ≥ 44 px (`min-h-11`).
