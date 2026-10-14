# PrintHub — Fase 2: Estoque de filamentos

- **Data:** 2026-10-14
- **Status:** Decisões do Pedro tomadas. A NFC/TigerTag fica para uma fase seguinte ("2b"), e esta fase usa só entrada manual.
- **Base:** `2026-10-13-printhub-design.md`, Fases 1a e 1b entregues.

## 1. Objetivo

Saber quantos rolos existem, quanto resta em cada um e onde eles estão (Casa A, Casa B, em trânsito ou outros locais).
O peso é atualizado pela balança e descontado automaticamente quando uma peça do projeto é impressa.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Peso restante | **As duas formas.** Pesagem na balança (peso bruto − tara do carretel) e desconto automático ao marcar uma peça como Impressa. Consumo manual também. |
| Catálogo | **O rolo aponta para o filamento.** O filamento da 1a continua sendo o tipo, a marca, a cor e o preço. O rolo é a unidade física. Os orçamentos não mudam. |
| Locais | **Editáveis.** Seed com Casa A, Casa B e Em trânsito. Dá para criar, renomear, ordenar e arquivar. |
| NFC | **Fora desta fase.** O rolo já nasce com o campo `tagUid: string \| null` reservado para a 2b. |

## 3. Modelo de dados

Três kinds sincronizáveis novos (tabela genérica `records`, sem migration):

```ts
interface Location extends Syncable { name: string; order: number; archived: boolean }

type SpoolStatus = 'active' | 'empty' | 'archived'
interface Spool extends Syncable {
  filamentId: string
  locationId: string
  code: string               // etiqueta curta para escrever no rolo, ex.: "R-007" (próximo número livre; editável. Dois aparelhos offline podem repetir, e a lista avisa códigos duplicados)
  initialNetG: number        // filamento num rolo novo (padrão = filament.spoolWeightG)
  tareG: number              // carretel vazio (padrão 200 g, editável)
  status: SpoolStatus
  tagUid: string | null      // reservado para NFC (2b)
  notes: string
  createdAt: string
}

type SpoolEventKind = 'create' | 'weigh' | 'consume' | 'move' | 'adjust'
interface SpoolEvent extends Syncable {
  spoolId: string
  kind: SpoolEventKind
  at: string                 // quando aconteceu (ISO)
  netG: number | null        // weigh/create: peso líquido medido; adjust: novo valor
  deltaG: number | null      // consume: gramas consumidas (> 0); pode ser negativo para estorno
  fromLocationId: string | null
  toLocationId: string | null
  projectId: string | null   // consumo automático
  partId: string | null
  note: string
}
```

### 3.1 Peso restante derivado de eventos

O peso restante **não** é um campo editado. Ele é **calculado a partir dos eventos**, o que evita conflito entre as duas casas offline:

```
base      = último evento (por `at`) de tipo create/weigh/adjust → netG
restante  = base − Σ deltaG dos eventos consume com at > at_da_base   (eventos deleted ignorados)
```

- Dois aparelhos consumindo offline do mesmo rolo: cada um cria o seu evento, o sync junta tudo e a soma bate.
- Pesar "zera a conta": uma pesagem nova vira a base, e o consumo anterior a ela deixa de contar.
- O restante pode ficar negativo; nesse caso, a UI mostra 0 com um aviso "confira na balança".
- O local atual do rolo é `spool.locationId`, atualizado no move junto com o evento `move` (histórico).

## 4. Fluxos

- **Novo rolo:** escolher o filamento (do catálogo), o local, o peso líquido inicial (padrão do filamento) e a tara (padrão 200 g, ou a última tara usada para aquele filamento/marca).
  O app cria o rolo e o evento `create`. A opção "Quantidade" cadastra N rolos iguais de uma vez.
- **Pesar:** digitar o peso **bruto** da balança. O app mostra o líquido (bruto − tara) e a diferença em relação ao calculado, e grava o evento `weigh`.
  Dá para corrigir a tara no mesmo diálogo.
- **Consumir (manual):** informar as gramas e uma nota opcional, e o app grava o evento `consume`.
- **Mover:** escolher o destino. O app atualiza `locationId` e grava o evento `move`. O atalho "Mover para Em trânsito" fica a um toque.
- **Vazio:** marcar como vazio (`status: 'empty'`) sai da lista principal (filtro "Vazios"). O app sugere isso quando o restante fica ≤ 0 depois de um evento.
- **Desconto automático (projetos):** ao mudar uma peça para **Impressa**, abre o diálogo "Descontar do estoque".
  Para cada material da peça, ele mostra as gramas × (quantidade + reimpressões) e um select de rolo. O padrão é o rolo ativo daquele filamento
  no **local deste aparelho**, com menor restante (gastar primeiro o rolo aberto). Sem rolo no local, vale qualquer local.
  Confirmar grava os eventos `consume` com `projectId`/`partId`. "Pular" não desconta.
  Ao tirar a peça de Impressa, o app pergunta "Estornar o desconto?" e, se sim, apaga (soft-delete) esses eventos.
- **Local deste aparelho:** configuração **local** (não sincroniza, fica em `meta`), em Config. Serve para os padrões de desconto e de novo rolo.

## 5. Telas

1. **Estoque** (aba que substitui "Filamentos" na navegação; `/filamentos` redireciona):
   - Sub-abas **Rolos** | **Catálogo**. Catálogo é a tela de Filamentos da 1a, sem mudança de comportamento.
   - **Rolos:** um resumo no topo ("12 rolos · 8,4 kg"). Filtros: local (Todos/cada local), filamento (busca por tipo/cor/marca) e status (Ativos [padrão]/Vazios/Arquivados).
     A lista é agrupada por local, e cada rolo mostra: bolinha da cor, código, rótulo do filamento, barra do restante (% do inicial), "640 g", e o aviso de estoque baixo
     (restante < limite de estoque baixo, padrão 150 g, em Config).
     Ações rápidas por rolo: Pesar, Consumir, Mover. O botão é "Novo rolo".
   - **Por filamento:** o bloco "Total por filamento" (soma do restante dos rolos ativos) com os avisos de estoque baixo.
2. **Rolo** (`/rolo/:id`): os dados do rolo (editar o filamento, a tara, o inicial, o código e as notas), o restante, as ações, o **histórico** (eventos do mais novo para o mais antigo, com o link para o projeto quando for consumo automático),
   e as ações Marcar vazio, Arquivar e Excluir (com confirmação).
3. **Config:** a seção **Locais** (adicionar, renomear, subir/descer, arquivar; não deixa arquivar um local com rolos ativos), o campo **"Este aparelho fica em"** e o **limite de estoque baixo** (g), em `CostSettings`.
4. **Projeto (1b):** o diálogo de desconto/estorno da seção 4.
5. **Orçamento/peça (MaterialsEditor):** abaixo de cada material, "em estoque: 640 g", ou o aviso âmbar "estoque insuficiente" quando as gramas pedidas passam do total disponível.

## 6. Testes

- Cálculo do restante: base por create/weigh/adjust; consumo antes e depois da pesagem; eventos deleted; eventos fora de ordem de chegada (ordenar por `at`); negativo.
- Sugestão de rolos para o desconto (local do aparelho, menor restante, sem rolo).
- Serviço de estoque com fake-indexeddb: criar N rolos, pesar, consumir, mover, desconto e estorno de peça.
- Sync: dois "aparelhos" consumindo offline do mesmo rolo → restante correto depois do sync.
- UI (Testing Library): lista agrupada e filtros, novo rolo, pesar, mover, histórico, locais em Config, desconto ao marcar como Impressa e o aviso no MaterialsEditor.

## 7. Fora da Fase 2

- NFC/TigerTag (leitura e gravação): fase 2b.
- Leitura de tags de fábrica, baixa automática pela impressora (Fase 3) e compra/reposição.

## 8. Critério de pronto

- Cadastrar 3 rolos na Casa A pelo PC, pesar um deles no celular e ver o restante atualizado no PC.
- Marcar uma peça como Impressa → o desconto sai do rolo da casa onde está o aparelho.
- Mover um rolo para "Em trânsito" e depois para a Casa B; o histórico mostra o caminho.
- Os dois aparelhos consumindo offline do mesmo rolo → depois do sync, o restante soma os dois consumos.
