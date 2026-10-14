# Fase 2 — Estoque de filamentos: Plano de Implementação

> **Para agentes:** execute uma tarefa por vez, em ordem, com TDD (teste falhando → código → teste passando → commit).
> **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** Rolos de filamento com peso restante derivado de eventos (pesagem, consumo manual, desconto automático por peça impressa),
locais editáveis com movimentação e histórico. Sem NFC nesta fase.

**Spec:** `docs/superpowers/specs/2026-10-14-fase-2-estoque.md` (leia antes de qualquer tarefa).

## Restrições globais

- As mesmas da 1b (`docs/superpowers/plans/2026-10-14-fase-1b-projetos.md`, seção "Restrições globais"): pt-BR, centavos inteiros, estilo do código existente,
  Vitest + Testing Library, `npx vitest run` + `npx tsc -b --noEmit` + `npx oxlint` (zero warnings) antes de cada commit, commit da raiz com mensagem convencional
  e as linhas de atribuição passadas pelo orquestrador.
- Pesos em **gramas** (números; aceite decimais na entrada, arredonde a exibição para inteiro).
- O peso restante é **sempre derivado** dos eventos (spec 3.1). Nunca grave "restante" num campo.
- Gravações concorrentes em registros existentes usam `repo.<kind>.update(id, fn)` (read-modify-write, criado na 1b).
  Eventos são **append-only**: só criação e soft-delete.
- Não mude o comportamento das Fases 1a/1b, exceto onde a tarefa disser.

## Estrutura nova

```
app/src/
  domain/types.ts         (+ Location, Spool, SpoolEvent, SpoolStatus, SpoolEventKind; CostSettings.lowStockG)
  stock/stock.ts          (puro: spoolRemaining, netFromGross, stockByFilament, nextSpoolCode, suggestAllocations, isLowStock)
  stock/stockService.ts   (db: createSpools, weighSpool, consumeSpool, adjustSpool, moveSpool, setSpoolStatus, deductForPart, revertPart, partDeductions)
  db/db.ts                (version 3: locations, spools, spoolEvents)
  db/seeds.ts             (+ locais seed, lowStockG no settings)
  db/deviceLocation.ts    (get/setDeviceLocation em meta)
  stock/useStock.ts       (hook: rolos + eventos + restante, live)
  stock/StockScreen.tsx, SpoolsTab.tsx, SpoolForm.tsx, SpoolActions.tsx (diálogos pesar/consumir/mover), SpoolScreen.tsx
  settings/LocationsSection.tsx
  project/DeductDialog.tsx
```

---

### Task 1: Tipos e regras puras do estoque

**Files:** Modify `app/src/domain/types.ts`. Create `app/src/stock/stock.ts`. Test `app/src/stock/stock.test.ts`.

Tipos exatamente como na spec, seção 3. Em `CostSettings`, acrescente `lowStockG: number` (as telas que criam CostSettings, o seed e os testes que montam settings precisam do campo: use `150` no seed).
Para registros sincronizados antigos sem o campo, a leitura usa `?? 150` (`lowStockOf(settings)`).

```ts
export function spoolRemaining(events: SpoolEvent[]): number | null
// ignora deleted; ordena por `at` (empate: createdAt/updatedAt); base = último create/weigh/adjust; null se não houver base
export function netFromGross(grossG: number, tareG: number): number          // max(0, gross − tare)
export function nextSpoolCode(existing: string[]): string                    // 'R-001'…; maior número em /^R-(\d+)$/ + 1, 3 dígitos mínimo
export function duplicateCodes(spools: Spool[]): Set<string>
export interface SpoolView { spool: Spool; remainingG: number; pct: number }  // remaining = max(0, …) ; pct = remaining / initialNetG (0–1)
export function buildSpoolViews(spools: Spool[], events: SpoolEvent[]): SpoolView[]
export function stockByFilament(views: SpoolView[]): Map<string, number>     // só status 'active', soma remainingG por filamentId
export const lowStockOf = (s: CostSettings) => s.lowStockG ?? 150
export function isLowStock(remainingG: number, settings: CostSettings): boolean
export interface Allocation { filamentId: string; grams: number; spoolId: string | null }
export function suggestAllocations(materials: QuoteMaterial[], copies: number, views: SpoolView[], deviceLocationId: string | null): Allocation[]
// para cada material com grams > 0: grams × copies; rolo = ativo do mesmo filamento, preferindo local do aparelho, depois menor restante > 0; senão null
```

Testes: a base por create, por weigh e por adjust; o consumo antes da pesagem não conta; vários consumos; o evento deleted é ignorado; a chegada fora de ordem ordenada por `at`;
o restante negativo vira 0 na view; `nextSpoolCode` com códigos vazios, sem padrão e com lacunas; `suggestAllocations` com rolo no local, rolo só em outro local, sem rolo e com gramas 0.

**Commit:** `feat(app): stock types and pure rules`

---

### Task 2: Banco, seeds e local do aparelho

**Files:** Modify `app/src/db/db.ts`, `app/src/db/repo.ts`, `app/src/db/seeds.ts`. Create `app/src/db/deviceLocation.ts`. Tests: `seeds.test.ts` (ajustar/estender), `deviceLocation.test.ts` e um caso de sync em `syncEngine.test.ts`.

- `KINDS` += `'locations'`, `'spools'`, `'spoolEvents'`. `this.version(3).stores({ locations: syncable, spools: \`${syncable}, filamentId, locationId, status\`, spoolEvents: \`${syncable}, spoolId, partId, at\` })`.
- `repo.locations`, `repo.spools`, `repo.spoolEvents`.
- Seeds com ids fixos e `EPOCH`: `seed-location-casa-a` "Casa A" (order 0), `seed-location-casa-b` "Casa B" (1), `seed-location-transito` "Em trânsito" (2). `SEED_SETTINGS.lowStockG = 150`.
  `ensureSeeds` inclui as locations na transação.
- `deviceLocation.ts`: `getDeviceLocation(db?) : Promise<string | null>` e `setDeviceLocation(id: string | null, db?)`, em `meta` com a chave `'deviceLocationId'` (local, não sincroniza).
- Sync: um caso com dois bancos ("aparelhos") A e B e um remoto falso compartilhado. Cada um cria um evento `consume` offline para o mesmo rolo. Sincronize A, B e A de novo.
  Os dois bancos terminam com `spoolRemaining` = inicial − (c1 + c2).

**Commit:** `feat(app): stock tables, location seeds and device location`

---

### Task 3: Serviço de estoque

**Files:** Create `app/src/stock/stockService.ts`. Test `app/src/stock/stockService.test.ts`.
Todas as funções recebem `db` opcional (padrão o global), gravam pelo repo (para marcar `dirty`) e devolvem o que criaram.

```ts
createSpools(input: { filamentId; locationId; initialNetG; tareG; notes?; quantity?: number }, now?) : Promise<Spool[]>
// códigos sequenciais via nextSpoolCode (considera os já existentes + os criados no loop), evento 'create' com netG = initialNetG para cada
weighSpool(spoolId, grossG, opts?: { tareG?: number; note?: string; now? }) : Promise<SpoolEvent>
// se tareG vier e for diferente, atualiza spool.tareG via repo.update; evento 'weigh' netG = netFromGross(gross, tare)
consumeSpool(spoolId, grams, opts?: { note?; projectId?; partId?; now? }) : Promise<SpoolEvent>
adjustSpool(spoolId, netG, note?, now?) : Promise<SpoolEvent>
moveSpool(spoolId, toLocationId, now?) : Promise<SpoolEvent>   // update locationId + evento 'move' from/to; no-op (sem evento) se já está lá
setSpoolStatus(spoolId, status) : Promise<void>
partDeductions(projectId, partId) : Promise<SpoolEvent[]>      // consumos não deletados ligados à peça
deductForPart(projectId, partId, allocations: Allocation[], now?) : Promise<SpoolEvent[]>  // só allocations com spoolId e grams > 0
revertPart(projectId, partId) : Promise<number>                 // soft-delete (repo.remove) dos consumos da peça; retorna quantos
```
Testes com fake-indexeddb cobrindo cada função e o restante resultante via `spoolRemaining`. Inclua: criar 3 com códigos R-001..R-003;
pesar com a tara nova; mover para o mesmo local não cria evento; desconto + estorno restaura o restante.

**Commit:** `feat(app): stock service`

---

### Task 4: Tela Estoque (rolos + catálogo) e navegação

**Files:** Create `app/src/stock/useStock.ts`, `StockScreen.tsx`, `SpoolsTab.tsx`, `SpoolForm.tsx`. Modify `app/src/App.tsx`, `app/src/app/AppShell.tsx` (+ testes). Tests `StockScreen.test.tsx`, `SpoolForm.test.tsx`.

- `useStock()`: `useLiveQuery` que lê rolos, eventos não deletados, locais e filamentos e devolve `{ views: SpoolView[]; locations; filaments; byFilament } | undefined`.
- Navegação: o link "Filamentos" vira **"Estoque"** (`/estoque`). A rota `/filamentos` passa a ser `<Navigate to="/estoque?aba=catalogo" replace />`.
- `StockScreen`: título "Estoque" e as sub-abas (botões com `aria-pressed`) **Rolos** | **Catálogo**, via `?aba=` (padrão rolos). O Catálogo renderiza o `FilamentsScreen` existente sem alterar o comportamento dele
  (se o `h1` dele duplicar o título, aceite um prop `embedded` que esconde o `h1`; os testes da 1a continuam passando).
- `SpoolsTab`: o resumo ("N rolos · X,X kg", só ativos); filtros Local (select: Todos + locais não arquivados), Busca (tipo/cor/marca/código) e Status (Ativos/Vazios/Arquivados);
  a lista agrupada por local (na ordem `order`), com o cabeçalho do grupo "Casa A · 3 rolos · 2,1 kg".
  Linha do rolo: a bolinha da cor, o código (com o selo "código repetido" se duplicado), `filamentLabel`, a barra (`role="progressbar"` com aria-valuenow em %), "640 g" e o selo "estoque baixo".
  A linha é um link para `/rolo/:id`. Os botões Pesar/Consumir/Mover entram na Task 5, então deixe um slot `actions?: (v: SpoolView) => ReactNode`.
  A seção "Total por filamento" é recolhível (`<details>`) e lista os filamentos com rolos ativos, com o total e o selo de estoque baixo.
  Vazio: "Nenhum rolo cadastrado. Toque em Novo rolo."
- `SpoolForm` ("Novo rolo"): Filamento (select dos ativos), Local (padrão = `getDeviceLocation()` ou o primeiro), Peso líquido inicial (padrão `filament.spoolWeightG`, que muda junto quando troca o filamento, se o usuário não editou),
  Tara (padrão 200 ou a tara do último rolo do mesmo filamento), Quantidade (1–50) e Notas. Salvar → `createSpools` → fecha.

**Commit:** `feat(app): stock screen with spools list and new spool form`

---

### Task 5: Ações e página do rolo

**Files:** Create `app/src/stock/SpoolActions.tsx`, `app/src/stock/SpoolScreen.tsx`. Modify `SpoolsTab.tsx` (liga as ações) e `App.tsx` (rota `rolo/:id`). Tests `SpoolActions.test.tsx`, `SpoolScreen.test.tsx`.

- `SpoolActions({ view, locations })`: três botões que abrem diálogos inline (um por vez):
  - **Pesar:** "Peso na balança (g)" (bruto) e "Tara (g)" (pré-preenchida). Mostra ao vivo "Líquido: X g (Δ ±Y g do calculado)". Confirmar → `weighSpool`.
  - **Consumir:** "Gramas" e "Nota". Confirmar → `consumeSpool`. Valida > 0.
  - **Mover:** os botões de cada local não arquivado (o atual desabilitado), com "Em trânsito" primeiro se existir. Clique → `moveSpool`.
  - Depois de pesar/consumir, se o restante ficar ≤ 0: o banner "Rolo acabou? [Marcar vazio] [Não]".
- `SpoolScreen` (`/rolo/:id`): o cabeçalho com a cor, o código, o filamento, o local e o restante/inicial; as `SpoolActions`;
  a edição (filamento, código, inicial, tara e notas → `repo.spools.update`); o **Histórico** (mais novo primeiro). Cada evento tem a data/hora `pt-BR`, o tipo em português
  (Cadastro, Pesagem, Consumo, Movimentação, Ajuste), o valor ("−35 g", "= 820 g", "Casa A → Em trânsito"), a nota e o link "projeto" para `/projeto/:projectId` quando houver.
  Também tem os botões Marcar vazio/Reativar, Arquivar e Excluir (confirmação inline; excluir = `repo.spools.remove` + navegar para `/estoque`). Rolo inexistente: "Rolo não encontrado."

**Commit:** `feat(app): spool actions and spool page with history`

---

### Task 6: Locais e "este aparelho" em Config

**Files:** Create `app/src/settings/LocationsSection.tsx`. Modify `app/src/settings/SettingsScreen.tsx` (inclui a seção e o campo de estoque baixo no `CostForm`). Test `LocationsSection.test.tsx` (+ ajuste em `SettingsScreen.test.tsx` se preciso).

- A lista de locais não arquivados em ordem, cada um com o nome editável (salva no blur), ↑/↓ (troca `order` com o vizinho) e Arquivar. Arquivar fica bloqueado com a mensagem
  "Mova os N rolos ativos antes de arquivar" se houver rolos ativos ali. Também tem "Adicionar local" (nome obrigatório, `order` = max+1) e a seção recolhível "Arquivados" com Restaurar.
- O select **"Este aparelho fica em"** (Nenhum + locais) → `setDeviceLocation`.
- `CostForm`: o campo "Estoque baixo abaixo de (g)" → `lowStockG`.

**Commit:** `feat(app): locations and device location settings`

---

### Task 7: Desconto automático nos projetos e estoque no editor de materiais

**Files:** Create `app/src/project/DeductDialog.tsx`. Modify `app/src/project/PartsList.tsx` (ou `ProjectScreen.tsx`, onde o status da peça muda) e `app/src/quote/MaterialsEditor.tsx`. Tests `DeductDialog.test.tsx` e casos novos em `ProjectScreen.test.tsx` e no teste do editor de orçamento.

- Ao mudar o status de uma peça **para `printed`** (e o projeto não congelado): grava o status normalmente e abre o `DeductDialog` para a peça.
  O diálogo lista os materiais com gramas × (quantidade + reimpressões) e um select de rolo (os ativos do filamento, com o restante; mais "Não descontar").
  O padrão vem de `suggestAllocations` com `getDeviceLocation()`. Os botões são **Descontar** (→ `deductForPart`) e **Pular**.
  Se a peça já tem consumos (`partDeductions`), o diálogo não abre (não desconta duas vezes).
- Ao mudar uma peça **de `printed` para outro status** com consumos registrados: o banner "Estornar o desconto do estoque (N g)? [Estornar] [Manter]" → `revertPart`.
- `MaterialsEditor`: abaixo de cada linha com filamento, "em estoque: 640 g" (o total ativo daquele filamento via `useStock`). Se `grams × quantidade` (o editor recebe a quantidade como prop opcional; sem ela, use 1) passa do total,
  aparece o aviso âmbar "estoque insuficiente". Sem rolos cadastrados para o filamento, nada aparece (para não poluir quem não usa o estoque).
  Não pode quebrar os testes da 1a: o editor continua funcionando sem rolos.

**Commit:** `feat(app): deduct stock when parts are printed`

---

### Task 8: Documentação e verificação final

- `docs/release-checklist.md`: a seção "Fase 2 — Estoque" com os itens do critério de pronto (spec, seção 8).
- `docs/superpowers/specs/2026-10-13-printhub-design.md`: no Roadmap, a Fase 2 fica marcada como entregue (manual). A NFC/TigerTag vira a linha "2b" pendente, apontando para a spec da Fase 2.
- Rode `npx vitest run`, `npx tsc -b --noEmit`, `npx oxlint` e `npm run build`. Confira que o bundle principal não cresceu mais do que ~15 kB gzip.

**Commit:** `docs: phase 2 release checklist and roadmap`
