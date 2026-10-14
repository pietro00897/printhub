# Fase 1b — Projetos e visualizador 3D: Plano de Implementação

> **Para agentes:** execute uma tarefa por vez, em ordem, com TDD (teste falhando → código → teste passando → commit).
> **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** Projetos com várias peças (custo próprio), arquivos/fotos guardados no aparelho, status fixos
e um visualizador 3D (STL, 3MF, OBJ, G-code com camadas), a partir de um orçamento aprovado ou do zero.

**Spec:** `docs/superpowers/specs/2026-10-14-fase-1b-projetos.md` (leia antes de começar qualquer tarefa).

## Restrições globais (valem para todas as tarefas)

- O texto da interface é em **pt-BR**. Dinheiro vai em **centavos inteiros** e é formatado com `formatBRL` (`app/src/domain/money.ts`).
- Siga o estilo do código existente: TypeScript estrito, sem ponto e vírgula, aspas simples, Tailwind, componentes funcionais,
  comentários curtos em português só onde o porquê não é óbvio.
- Testes com Vitest + Testing Library (`app/src/test/setup.ts` já carrega jest-dom e fake-indexeddb). Rode os comandos em `app/`.
- Antes de cada commit, rode: `npx vitest run`, `npx tsc -b --noEmit` e `npx oxlint`. Tudo verde, **zero warnings** no oxlint.
- O commit sai da raiz do repo, com mensagem convencional (`feat(app): …`, `test(app): …`). Termine a mensagem com as linhas de atribuição que o orquestrador passar.
- **Nunca bloqueia:** um arquivo inválido ou um erro de loader mostra uma mensagem e o projeto continua utilizável.
- O conteúdo de arquivo **nunca** vai para a nuvem. Só os metadados (`FileRef`) sincronizam, dentro do projeto.
- Entidades sincronizáveis têm `id`, `updatedAt` (ISO) e `deleted`. A gravação passa por `repo.<kind>.save()`, que marca `dirty`.
- Não mude o comportamento da Fase 1a. Os testes existentes continuam passando sem alteração (exceto onde a tarefa disser).

## Estrutura de arquivos nova

```
app/src/
  domain/types.ts            (+ Project, Part, FileRef, status, breakdowns)
  calc/machineCost.ts        (extraído de calculateQuote, compartilhado)
  calc/calculateProject.ts
  db/db.ts                   (version 2: projects + localFiles)
  db/repo.ts                 (+ projects)
  db/device.ts               (getDeviceId)
  files/fileStore.ts         (blobs locais)
  files/media.ts             (fileKind, fitWithin, compressImage, makeThumb)
  files/attach.ts            (attachFile, removeAttachment, deleteProjectFiles)
  platform/exportFile.ts
  project/record.ts          (newProject, newPart, projectFromQuote, buildProjectCalcInput, setProjectStatus, partFromParsed, progress)
  project/useProjectContext.ts (reusa useQuoteContext)
  viewer/toolpath.ts         (parseToolpath, puro)
  viewer/toolpath.worker.ts
  viewer/loadToolpath.ts
  viewer/loadModel.ts
  viewer/layers.ts           (layerRange, puro)
  viewer/ModelViewer.tsx, GcodeViewer.tsx, ViewerModal.tsx, webgl.ts
  projects/ProjectsScreen.tsx, filterProjects.ts
  project/ProjectScreen.tsx, PartForm.tsx, PartsList.tsx, ProjectSummary.tsx, FilesGallery.tsx
```

---

### Task 1: Tipos e cálculo do projeto

**Files:**
- Modify: `app/src/domain/types.ts`
- Create: `app/src/calc/machineCost.ts`, `app/src/calc/calculateProject.ts`
- Modify: `app/src/calc/calculateQuote.ts` (passa a usar `machineCost`, mesmo resultado)
- Test: `app/src/calc/calculateProject.test.ts`, `app/src/calc/machineCost.test.ts`

**Tipos (em `types.ts`):**
```ts
export type ProjectStatus = 'approved' | 'queued' | 'printing' | 'finishing' | 'ready' | 'delivered' | 'cancelled'
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  approved: 'Aprovado', queued: 'Na fila', printing: 'Imprimindo', finishing: 'Acabamento',
  ready: 'Pronto', delivered: 'Entregue', cancelled: 'Cancelado',
}
export const FROZEN_PROJECT_STATUSES: ProjectStatus[] = ['delivered', 'cancelled']
export type PartStatus = 'todo' | 'printed' | 'failed'
export const PART_STATUS_LABELS: Record<PartStatus, string> = { todo: 'A imprimir', printed: 'Impressa', failed: 'Falhou' }
export type FileKind = 'stl' | '3mf' | 'obj' | 'gcode' | 'photo' | 'other'
export interface Part { id: string; name: string; printerId: string; printHours: number; quantity: number; reprints: number; materials: QuoteMaterial[]; status: PartStatus; fileIds: string[] }
export interface FileRef { id: string; name: string; kind: FileKind; mime: string; sizeBytes: number; thumbDataUrl: string | null; deviceId: string; partId: string | null; createdAt: string }
export interface PartBreakdown { partId: string; filamentCents: number; energyCents: number; wearCents: number; costCents: number }
export interface ProjectBreakdown { parts: PartBreakdown[]; laborCents: number; totalCostCents: number; suggestedPriceCents: number; finalPriceCents: number; commissionCents: number; profitCents: number; effectiveMarginPct: number }
export interface ProjectSnapshot {
  breakdown: ProjectBreakdown
  channelName: string
  parts: { partId: string; printerName: string; materials: { label: string; grams: number; pricePerKgCents: number }[] }[]
  energyCentsPerKwh: number; laborCentsPerHour: number; failureRatePct: number; marginPct: number
}
export interface Project extends Syncable {
  name: string; customer: string; quoteId: string | null; status: ProjectStatus; channelId: string
  laborHours: number; packagingCents: number; shippingCents: number; overrides: QuoteOverrides
  finalPriceCents: number | null; dueDate: string | null; notes: string
  parts: Part[]; files: FileRef[]; snapshot: ProjectSnapshot | null; createdAt: string
}
```

**`machineCost.ts`:**
```ts
export interface MachineInput {
  materials: { grams: number; pricePerKgCents: number }[]
  printHours: number
  printer: { powerW: number; purchaseCents: number; lifeHours: number; maintenanceCentsPerHour: number }
  energyCentsPerKwh: number
}
// valores sem arredondar (centavos fracionários)
export function machineCost(i: MachineInput): { filament: number; energy: number; wear: number }
```
Use as fórmulas que hoje estão em `calculateQuote.ts` (filamento, energia, desgaste com `lifeHours > 0`) e faça `calculateQuote` chamá-la.
Todos os testes de `calculateQuote.test.ts` precisam continuar passando **sem alteração**.

**`calculateProject.ts`:**
```ts
export interface ProjectCalcInput {
  parts: { id: string; copies: number; machine: MachineInput }[]  // copies = quantity + reprints
  laborHours: number; laborCentsPerHour: number
  packagingCents: number; shippingCents: number
  channel: { commissionPct: number; fixedFeeCents: number }
  failureRatePct: number; marginPct: number
  finalPriceCents?: number | null
}
export function calculateProject(i: ProjectCalcInput): ProjectBreakdown
```
- `costPart = (filament + energy + wear) × (1 + falha/100) × copies`
- `labor = laborHours × laborCentsPerHour × (1 + falha/100)`
- `total = Σ costPart + labor + packaging + shipping`
- O preço sugerido, a comissão, o lucro e a margem efetiva seguem as mesmas fórmulas de `calculateQuote`. `commissionPct >= 100` → `throw new CalcError(...)`, reusando `CalcError` de `calculateQuote.ts`.
- O arredondamento (`Math.round`) acontece só nos campos de saída. Em `PartBreakdown`, `filamentCents`, `energyCents` e `wearCents` valem **uma cópia, sem a falha**.
  Já `costCents` vale **todas as cópias, com a falha**.

**Caso conferido à mão (escreva este teste):**
- Peça A: 100 g a 10000 c/kg, 2 h, impressora {300 W, 300000 c, 3000 h, 10 c/h}, quantidade 2, reprints 0.
- Peça B: 50 g a 20000 c/kg, 1 h, impressora {100 W, 0, 0, 0}, quantidade 1.
- Energia 100 c/kWh, falha 10 %, margem 50 %, mão de obra 1 h a 2000 c/h, embalagem 300, frete 0, canal {10 %, 0}.
- Esperado: A {filament 1000, energy 60, wear 220, cost 2816}, B {1000, 10, 0, 1111}, labor 2200, total 6427,
  sugerido 10712, final 10712, comissão 1071, lucro 3214, margem ≈ 50,0 % (`toBeCloseTo(50, 1)`).
- Outros testes: `finalPriceCents` informado muda o lucro; reprints=1 na peça B soma mais uma cópia (cost 2222);
  comissão 100 % lança `CalcError`; projeto sem peças → total = mão de obra + embalagem + frete.

**Commit:** `feat(app): project types and cost calculation`

---

### Task 2: Banco local — projetos, arquivos locais e id do aparelho

**Files:**
- Modify: `app/src/db/db.ts`, `app/src/db/repo.ts`
- Create: `app/src/db/device.ts`, `app/src/files/fileStore.ts`
- Test: `app/src/db/device.test.ts`, `app/src/files/fileStore.test.ts`, mais um caso em `app/src/sync/syncEngine.test.ts`

- `db.ts`: acrescente `'projects'` em `KINDS`. Crie `this.version(2).stores({ projects: \`${syncable}, status, quoteId, createdAt\`, localFiles: 'id, projectId' })`, mantendo a `version(1)` como está.
  As tabelas tipadas são `projects!: Table<Stored<Project>, string>` e `localFiles!: Table<LocalFile, string>`.
- `LocalFile = { id: string; projectId: string; mime: string; data: ArrayBuffer; createdAt: string }`. Guarde **ArrayBuffer**, não Blob, porque o fake-indexeddb e alguns WebViews não clonam Blob de forma confiável.
- `repo.ts`: `projects: createRepo(db.projects)`.
- `device.ts`: `getDeviceId(db = defaultDb): Promise<string>` lê `meta` com a chave `'deviceId'`. Se não houver, gera com `newId()` e grava. Chamadas repetidas devolvem o mesmo id.
- `fileStore.ts` (recebe o `db` como parâmetro opcional, padrão = `db` global):
  - `putLocalFile(projectId: string, data: ArrayBuffer, mime: string, id = newId()): Promise<string>`
  - `getLocalFile(id): Promise<LocalFile | undefined>`
  - `removeLocalFile(id): Promise<void>`
  - `removeProjectFiles(projectId): Promise<void>` (usa o índice `projectId`)
  - `storageEstimate(): Promise<{ usedBytes: number; quotaBytes: number } | null>`: `navigator.storage?.estimate`, ou `null` se não existir.
  - `requestPersistentStorage(): Promise<boolean>`: chama `navigator.storage?.persist()` uma única vez e marca em `meta` (`'persistRequested'`).
- Teste de sync: um projeto `dirty` é enviado em `push` com `kind: 'projects'`, e a `localFiles` **não** aparece no push.
  Siga o padrão de remoto falso que já existe em `syncEngine.test.ts`.

**Commit:** `feat(app): projects table, local file store and device id`

---

### Task 3: Lógica pura do projeto

**Files:**
- Create: `app/src/project/record.ts`
- Test: `app/src/project/record.test.ts`

Use `QuoteContext` (`app/src/quote/form.ts`) como contexto (impressoras, filamentos, canais, configurações).

```ts
export function newPart(ctx: QuoteContext, name = 'Peça 1'): Part
// printerId = 1ª impressora, materiais = [{1º filamento ativo, 0 g}], horas 0, quantidade 1, reprints 0, status 'todo', fileIds []
export function newProject(ctx: QuoteContext, now = nowIso()): Project
// nome '', status 'approved', canal = 1º, embalagem = settings.packagingCents, parts [newPart], files [], snapshot null, quoteId null
export function projectFromQuote(q: Quote, now = nowIso()): Project
// nome = q.description || 'Projeto', cliente, canal, laborHours, packaging, shipping, overrides,
// finalPriceCents = q.finalPriceCents ?? q.snapshot?.breakdown.finalPriceCents ?? null, quoteId = q.id,
// uma peça { name: q.description || 'Peça 1', printerId, printHours, quantity, materials, reprints 0, status 'todo' }
export function buildProjectCalcInput(p: Project, ctx: QuoteContext): ProjectCalcInput | null
// null se o canal não existir; uma peça com impressora inexistente usa {0,0,0,0} (não quebra)
// failure/margin: overrides ?? settings
export function projectBreakdown(p: Project, ctx: QuoteContext): ProjectBreakdown | null
// se p.snapshot → snapshot.breakdown; senão calcula (CalcError → null)
export function setProjectStatus(p: Project, status: ProjectStatus, ctx: QuoteContext): Project
// para delivered/cancelled: grava snapshot (breakdown + nomes + preços/kg, como makeSnapshot de quote/record.ts)
// se sair de delivered/cancelled para outro status: snapshot = null
export function partFromParsed(part: Part, parsed: ParsedSlice, ctx: QuoteContext): Part
// reaproveita applyParsedSlice: monte um QuoteForm mínimo a partir da peça, aplique e copie printerId, horas e materiais de volta
export function progress(p: Project): { printed: number; total: number }  // conta peças (não cópias) com status 'printed'
export function partGrams(part: Part): number                            // Σ gramas por unidade
```

Testes: todos os casos acima, incluindo que o snapshot congela (mudar o preço do filamento no ctx depois de `delivered` não muda `projectBreakdown`), que voltar para `ready` limpa o snapshot, `projectFromQuote` com orçamento congelado (pega o preço do snapshot) e `partFromParsed` com um `ParsedSlice` de 2 materiais.

**Commit:** `feat(app): project record helpers`

---

### Task 4: Mídia, anexos e exportação

**Files:**
- Create: `app/src/files/media.ts`, `app/src/files/attach.ts`, `app/src/platform/exportFile.ts`
- Test: `app/src/files/media.test.ts`, `app/src/files/attach.test.ts`, `app/src/platform/exportFile.test.ts`
- Deps: `npm i @capacitor/filesystem@^8 @capacitor/share@^8`

`media.ts`:
```ts
export function fileKind(name: string, mime: string): FileKind
// .stl→stl, .3mf (inclui .gcode.3mf)→3mf, .obj→obj, .gcode/.gco/.gx→gcode, image/*→photo, resto→other
export function fitWithin(w: number, h: number, max: number): { width: number; height: number }  // mantém proporção, nunca aumenta
export async function compressImage(blob: Blob, max = 1600, quality = 0.85): Promise<Blob>   // createImageBitmap + canvas → image/jpeg
export async function makeThumb(source: Blob | HTMLCanvasElement, max = 256): Promise<string> // data URL JPEG
export async function downscaleDataUrl(dataUrl: string, max = 256): Promise<string>
```
O canvas e o `createImageBitmap` não existem no jsdom: nos testes, mocke-os (`vi.stubGlobal`) e teste `fitWithin` e `fileKind` com casos.

`attach.ts`:
```ts
export async function attachFile(project: Project, file: File, opts: { partId?: string | null; deviceId: string }): Promise<Project>
// photo: compressImage → guarda o jpeg comprimido; thumb = makeThumb
// outros: guarda os bytes originais; thumb = null (o visualizador captura depois)
// cria FileRef, adiciona em project.files e, se partId, em part.fileIds; devolve o projeto (NÃO salva no repo)
export async function removeAttachment(project: Project, fileId: string): Promise<Project>  // apaga o blob local e tira dos dois lugares
export function setThumbnail(project: Project, fileId: string, thumbDataUrl: string): Project
export const isLocal = (f: FileRef, deviceId: string) => f.deviceId === deviceId
```

`exportFile.ts`: `exportFile(name: string, mime: string, data: ArrayBuffer): Promise<void>`
- No Capacitor nativo (`Capacitor.isNativePlatform()`): `Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache })` → `Share.share({ files: [uri] })`. Use import dinâmico, como em `openExternal.ts`.
- Nos outros casos: `URL.createObjectURL(new Blob([data], { type: mime }))` + `<a download>` + `revokeObjectURL`.
- Teste os dois caminhos com mocks.

**Commit:** `feat(app): media helpers, attachments and file export`

---

### Task 5: Trajetória do G-code (parser + worker)

**Files:**
- Create: `app/src/viewer/toolpath.ts`, `app/src/viewer/toolpath.worker.ts`, `app/src/viewer/loadToolpath.ts`, `app/src/viewer/layers.ts`
- Test: `app/src/viewer/toolpath.test.ts`, `app/src/viewer/layers.test.ts`

```ts
export interface ToolpathLayer { z: number; start: number; count: number }   // em segmentos
export interface Toolpath {
  positions: Float32Array   // 6 floats por segmento: x1 y1 z1 x2 y2 z2
  layers: ToolpathLayer[]
  segmentCount: number
  sampled: boolean          // true se amostrou
  bounds: { min: [number, number, number]; max: [number, number, number] } | null
}
export function parseToolpath(text: string, maxSegments = 2_000_000): Toolpath
```
Regras:
- Ignore o que vem depois de `;`. Comandos sem diferenciar maiúsculas. Estado: x, y, z, e, absoluto XYZ (`G90`/`G91`), absoluto E (`M82`/`M83`, padrão absoluto; `G90`/`G91` também valem para E, como no Marlin/Klipper). `G92` redefine os eixos informados.
- `G0`/`G1`/`G2`/`G3`: atualizam a posição. Arcos viram uma reta até o ponto final (simplificação aceita).
- Um segmento é de **extrusão** quando há delta de E > 0 e movimento em X/Y. Só os segmentos de extrusão entram em `positions`.
- Camada: abre uma nova quando um segmento de extrusão ocorre com `|z − z_da_camada_atual| > 1e-4`. As camadas seguem a ordem de aparição.
- Amostragem: primeira passada conta os segmentos de extrusão. Se `count > maxSegments`, use `k = ceil(count / maxSegments)` e guarde só o segmento de índice `i % k === 0`, com `sampled = true`. Assim a memória não estoura.
- `bounds` cobre só os segmentos guardados (`null` se não houver nenhum).

`layers.ts`: `layerRange(layers, upTo: number, onlyThis: boolean): { start: number; count: number }`
(`upTo` é o índice 0-based da camada. Com `onlyThis` vale só a camada; sem ele, da 0 até `upTo`). Limite os índices fora da faixa.

`toolpath.worker.ts`: recebe `{ buffer: ArrayBuffer, maxSegments }`, decodifica UTF-8 (latin1 se o nome terminar em `.gx`; mande `{ latin1: boolean }`), responde com `postMessage(toolpath, [toolpath.positions.buffer])`.
`loadToolpath.ts`: `loadToolpath(data: ArrayBuffer, opts: { latin1?: boolean; maxSegments?: number }): Promise<Toolpath>`. Usa `new Worker(new URL('./toolpath.worker.ts', import.meta.url), { type: 'module' })` quando `typeof Worker !== 'undefined'`; senão, chama `parseToolpath` direto. Testar só o fallback.

Testes do parser (G-code sintético escrito no teste): 2 camadas com contagem certa de segmentos; o travel `G0` não entra; o modo relativo `M83`; `G92 E0` no meio; a retração (E negativo) não conta; `G91` relativo em XY; a amostragem com `maxSegments` pequeno (`sampled = true`, contagem ≤ máx); arquivo sem extrusão → `bounds = null`, 0 camadas.

**Commit:** `feat(app): gcode toolpath parser and worker`

---

### Task 6: Loaders de modelo 3D

**Files:**
- Deps: `npm i three@^0.186 && npm i -D @types/three@^0.186`
- Create: `app/src/viewer/loadModel.ts`
- Test: `app/src/viewer/loadModel.test.ts`

```ts
export type ModelKind = 'stl' | 'obj' | '3mf'
export interface LoadedModel { object: THREE.Object3D; triangles: number; size: [number, number, number] }
export function loadModel(kind: ModelKind, data: ArrayBuffer): LoadedModel
```
- STL: `STLLoader().parse(data)` → `Mesh` com `MeshStandardMaterial({ color: 0xf97316 })` (laranja do app), com `computeVertexNormals` se faltar.
- OBJ: `OBJLoader().parse(new TextDecoder().decode(data))`. Meshes sem material ganham o mesmo material padrão.
- 3MF: `ThreeMFLoader().parse(data)`. Mantém os materiais/cores do arquivo.
- Normalização: calcule o `Box3` do objeto, desloque para centralizar em X/Y e apoiar em z = 0, **sem rotacionar** (a cena usa Z para cima).
  `size` = dimensões do box em mm. `triangles` = soma de `index.count/3` ou `position.count/3`.
- Erro de parse → `throw new Error('Arquivo 3D inválido ou corrompido.')`.
- Imports: `three/examples/jsm/loaders/STLLoader.js`, `OBJLoader.js` e `3MFLoader.js` (exporta `ThreeMFLoader`).

Testes: um STL ASCII de 1 triângulo, um STL binário de 2 triângulos montado com `DataView`, um OBJ cubo com 12 triângulos
e um 3MF mínimo montado com `zipSync` do `fflate` (já é dependência): `[Content_Types].xml`, `_rels/.rels` e `3D/3dmodel.model` com 1 triângulo.
Conferir os triângulos, o `size` e que `box.min.z === 0` depois da normalização. Um buffer lixo deve lançar a mensagem.

**Commit:** `feat(app): 3D model loaders`

---

### Task 7: Componentes do visualizador

**Files:**
- Deps: `npm i @react-three/fiber@^9 @react-three/drei@^10`
- Create: `app/src/viewer/webgl.ts`, `ModelViewer.tsx`, `GcodeViewer.tsx`, `ViewerModal.tsx`
- Test: `app/src/viewer/ViewerModal.test.tsx`

- `webgl.ts`: `hasWebGL(): boolean`, que tenta `canvas.getContext('webgl2') || getContext('webgl')` dentro de try/catch.
- Cena comum: `<Canvas camera={{ up: [0, 0, 1], position: [180, -180, 160], fov: 45 }} gl={{ preserveDrawingBuffer: true }}>`,
  `ambientLight` + `directionalLight`, um `Grid` do drei de 256 mm no plano XY (rotacione a grade para o XY, já que ela nasce em XZ),
  `OrbitControls` (drei, `makeDefault`) e `Bounds` do drei (`fit clip observe`) envolvendo o objeto.
- `ModelViewer({ kind, data, onThumbnail? })`: `useMemo(() => loadModel(kind, data))` (try/catch → mensagem de erro).
  Mostra o tamanho `X × Y × Z mm` e os triângulos.
  Se `onThumbnail` vier, captura uma vez depois de 2 frames (`useFrame` com contador) com `gl.domElement.toDataURL('image/jpeg')`
  → `downscaleDataUrl` (Task 4) → `onThumbnail`.
- `GcodeViewer({ data, latin1, onThumbnail? })`: `loadToolpath` em `useEffect` (com estado de carregando/erro),
  `<lineSegments>` com `BufferGeometry` (atributo `position` = `toolpath.positions`) e `setDrawRange(start*2, count*2)` vindo de `layerRange`.
  Abaixo do canvas: um slider `input type="range"` com rótulo acessível "Camada", o texto "Camada N de M · Z = x mm", o checkbox "Só esta camada"
  e o aviso "Arquivo grande: mostrando 1 de cada k segmentos" quando `sampled`. O slider começa na última camada.
- `ViewerModal({ file: FileRef, data: ArrayBuffer, onClose, onThumbnail? })`: diálogo em tela cheia (`role="dialog"`, `aria-label={file.name}`)
  com o botão "Fechar". Escolhe pelo `file.kind`: stl/obj/3mf → ModelViewer; gcode → GcodeViewer (`latin1` se o nome terminar em `.gx`);
  photo → `<img>` com object URL; other → "Sem visualização para este tipo".
  Sem WebGL → "Este aparelho não suporta visualização 3D." Os viewers são carregados com `React.lazy(() => import('./ModelViewer'))`
  dentro de `Suspense` ("Carregando visualizador…"), para o three.js sair do bundle inicial.
- Testes (jsdom não tem WebGL): mocke `./webgl` e os módulos `./ModelViewer`/`./GcodeViewer` com componentes falsos.
  Teste o roteamento por tipo, a mensagem sem WebGL, a foto e o botão Fechar.
  Teste o slider num teste separado do GcodeViewer, mockando `@react-three/fiber` (Canvas renderiza os filhos nulos) e `./loadToolpath` (devolve um toolpath de 3 camadas):
  ele começa em "Camada 3 de 3", e mover para 1 mostra "Camada 1 de 3".

**Commit:** `feat(app): 3D viewer for models and gcode`

---

### Task 8: Lista de projetos e navegação

**Files:**
- Create: `app/src/projects/filterProjects.ts`, `app/src/projects/ProjectsScreen.tsx`
- Modify: `app/src/app/AppShell.tsx` (link "Projetos" entre "Orçamentos" e "Filamentos"), `app/src/App.tsx` (rotas `projetos`, `projeto/:id`. A tela de projeto entra na Task 9; por enquanto use um placeholder simples, que a Task 9 troca)
- Test: `app/src/projects/filterProjects.test.ts`, `app/src/projects/ProjectsScreen.test.tsx`, ajuste `AppShell.test.tsx` se ele contar os links

- `filterProjects(projects, term, status: ProjectStatus | 'open' | 'all')`: busca no nome e no cliente, sem diferenciar maiúsculas.
  `'open'` = tudo menos delivered/cancelled. Ordena por prazo (com prazo primeiro, mais próximo antes) e depois por `createdAt` desc.
- Tela: o título "Projetos", o botão "Novo projeto" (cria `newProject(ctx)`, salva e navega para `/projeto/:id`), a busca e um select "Status" (Em aberto [padrão], Todos e cada status).
  Cada item tem o link com nome (ou "Sem nome"), cliente, status, prazo formatado `dd/mm` (em vermelho se vencido e não entregue) e o progresso "2/3 peças".
  Lista vazia: "Nenhum projeto ainda. Crie um ou promova um orçamento aprovado."
- Contexto: `useQuoteContext()` (mostra "Carregando…" enquanto `undefined`).

**Commit:** `feat(app): projects list screen and navigation`

---

### Task 9: Tela do projeto (cabeçalho, peças, resumo)

**Files:**
- Create: `app/src/project/ProjectScreen.tsx`, `PartForm.tsx`, `PartsList.tsx`, `ProjectSummary.tsx`
- Modify: `app/src/App.tsx` (rota `projeto/:id` → `ProjectScreen`)
- Test: `app/src/project/ProjectScreen.test.tsx`, `app/src/project/PartForm.test.tsx`

- `ProjectScreen`: carrega com `useLiveQuery(() => repo.projects.get(id))` e o contexto. "Projeto não encontrado." se não existir.
  Edição otimista: cada mudança chama `save(next)` = `repo.projects.save(next)` + `requestSync()` (`useSync` de `app/syncContext`).
  Campos de texto (nome, cliente e notas) salvam no `onBlur`, para não gravar a cada tecla. Status, prazo (`input type="date"`) e selects salvam na mudança.
  - **Status:** o select com `PROJECT_STATUS_LABELS` usa `setProjectStatus`. Projeto congelado (delivered/cancelled) mostra o aviso
    "Projeto {status}: valores congelados. Mude o status para editar." e desabilita a edição de peças, valores e anexos, com um `fieldset disabled`.
  - **Peças** (`PartsList`): cada linha tem nome, impressora, horas (`formatHours`), gramas (`partGrams`), "×quantidade (+reprints)", o select de status e o custo da peça (do breakdown).
    "Editar" abre o `PartForm` no lugar. Também tem "Remover" (com confirmação inline Confirmar/Cancelar, como em Filamentos) e "Adicionar peça" (`newPart(ctx, 'Peça N')`).
    Ao mudar uma peça para "Falhou", aparece o botão "+1 reimpressão" naquela linha.
  - **`PartForm`** (`{ part, ctx, onSave, onCancel }`): nome, impressora (select), horas (texto aceito por `parseHoursInput`), quantidade, reprints e o `MaterialsEditor`
    (`app/src/quote/MaterialsEditor.tsx`). Tem também o campo "Preencher com arquivo fatiado (.gcode, .3mf, .gx)", que chama `parseSlicedFile` → `partFromParsed`
    e mostra os avisos de `PARSE_WARNING_LABELS`. Salvar fica desabilitado sem nome ou com quantidade < 1.
  - **`ProjectSummary`**: custo total, preço sugerido, preço combinado (`MoneyInput`; congelado = texto), o botão "Usar preço sugerido" quando sobrescrito,
    o lucro (margem %) e um `<details>` "Detalhamento" com a lista por peça (filamento, energia, desgaste e custo), mão de obra, embalagem e frete.
    Também mostra os campos do projeto mão de obra (h), embalagem e frete (`NumberInput`/`MoneyInput`) e o canal (select).
    Erro de cálculo (canal ausente ou comissão inválida) → a mensagem no lugar dos números.
  - **Ações:** o link "Abrir orçamento de origem" (`/orcamento/:quoteId`) se houver, e "Excluir projeto" com confirmação inline,
    que faz `removeProjectFiles(id)` + `repo.projects.remove(id)` → navega para `/projetos`.
- Testes: renderizar com um projeto salvo (via `projectFromQuote` de um orçamento montado como em `quote/record.test.ts`), mostrar o custo,
  adicionar a peça, editar as gramas e ver o custo mudar, mudar o status para Entregue → aviso de congelado e botões desabilitados,
  falhou → "+1 reimpressão" incrementa reprints, excluir → some do banco. No `PartForm`: preencher com um G-code sintético
  (cabeçalho no formato que `parser/gcode.test.ts` já usa) → horas e gramas preenchidas.

**Commit:** `feat(app): project screen with parts and summary`

---

### Task 10: Arquivos e fotos na tela do projeto

**Files:**
- Create: `app/src/project/FilesGallery.tsx`
- Modify: `app/src/project/ProjectScreen.tsx` (inclui a galeria), `app/src/project/PartsList.tsx` (contagem de anexos por peça e o botão "Anexar" por peça)
- Test: `app/src/project/FilesGallery.test.tsx`

- Props: `{ project, deviceId, disabled, onChange(next: Project) }`. O `deviceId` vem de `getDeviceId()`, carregado na `ProjectScreen`.
- Dois inputs escondidos com labels-botão: **"Anexar arquivo"** (`accept=".stl,.3mf,.obj,.gcode,.gco,.gx,image/*"`, `multiple`)
  e **"Tirar foto"** (`accept="image/*" capture="environment"`). Cada arquivo → `attachFile` → `onChange`. O erro de um arquivo aparece numa linha
  `role="alert"` e não impede os outros.
- Arquivo G-code/3MF anexado **a uma peça** (pelo botão da `PartsList`): depois de anexar, o banner "Preencher a peça com este arquivo?" com Sim/Não.
  Sim → `parseSlicedFile` → `partFromParsed`.
- Grade de cartões: a miniatura (`thumbDataUrl`, ou um ícone/sigla do tipo: STL, 3MF, OBJ, GCODE, FOTO), o nome, o tamanho (KB/MB) e a peça ligada.
  - Local (`isLocal`): o clique abre o `ViewerModal` com os bytes de `getLocalFile`. `onThumbnail` → `setThumbnail` → `onChange` (só se ainda não tiver thumb).
    Os botões são "Salvar cópia" (`exportFile`) e "Remover" (confirmação inline → `removeAttachment`).
  - Outro aparelho: o cartão aparece esmaecido com o selo "Em outro aparelho", sem abrir. "Remover" só tira a referência (o blob não existe aqui).
  - O `FileRef` é local mas o blob sumiu (dados do navegador limpos): "Arquivo não encontrado neste aparelho" e Remover.
- Rodapé: "Espaço usado no aparelho: X MB de Y MB" via `storageEstimate()` (oculto se `null`).
  Na primeira anexação, chame `requestPersistentStorage()`.
- Testes: anexar um `.stl` (`new File([...])`) → o cartão aparece com STL e o blob fica no banco; anexar uma foto com `compressImage`/`makeThumb` mockados → a miniatura aparece;
  um FileRef com outro `deviceId` → o selo aparece e o clique não abre o modal; remover → some e o blob é apagado; `ViewerModal` mockado.

**Commit:** `feat(app): project files and photos gallery`

---

### Task 11: Orçamento → projeto

**Files:**
- Modify: `app/src/quote/QuickQuoteScreen.tsx` (e `QuoteActions.tsx` se for o lugar natural do botão)
- Test: `app/src/quote/QuoteActions.test.tsx` (novos casos) ou `app/src/quote/QuickQuoteScreen.test.tsx` (novo)

- Busque o projeto ligado com `useLiveQuery(() => db.projects.where('quoteId').equals(id).filter(p => !p.deleted).first(), [id])`.
- Orçamento com status `approved`: o botão **"Criar projeto"** → `repo.projects.save(projectFromQuote(quote))` → `requestSync()` → navega para `/projeto/:id`.
  Se já existe: o botão **"Abrir projeto"** → navega. Para os outros status, não mostra nada.
- O botão fica junto das ações do orçamento e funciona offline.
- Testes: aprovado sem projeto → "Criar projeto" cria um projeto com `quoteId` e navega; com projeto → "Abrir projeto"; rascunho → nenhum dos dois.

**Commit:** `feat(app): promote approved quote to project`

---

### Task 12: Documentação, checklist e verificação final

**Files:**
- Modify: `docs/release-checklist.md` (roteiro manual da 1b: os itens do critério de pronto da spec, seção 11), `docs/setup.md` (se algo mudou: nada de nuvem, mas citar que os arquivos ficam no aparelho), `README.md` se existir
- Modify: `docs/superpowers/specs/2026-10-13-printhub-design.md`: no Roadmap, marque a 1b como entregue e aponte para a spec da 1b.

- Rode `npm run build` e confira que o three.js ficou num chunk separado (o `dist/assets` tem um chunk do viewer, e o `index-*.js` não cresceu mais de ~60 KB gzip em relação à main).
  Se cresceu, ajuste os imports para que só `ViewerModal` → `lazy` puxe three/fiber/drei.
- Rode `npx cap sync android` **só se o Android SDK existir**. Senão, deixe para o CI e anote no PR que o `@capacitor/filesystem`/`share` entram no `cap sync` do workflow de release.
- `npx vitest run`, `npx tsc -b --noEmit`, `npx oxlint` (zero warnings) e `npm run build`.

**Commit:** `docs: phase 1b release checklist and roadmap`
