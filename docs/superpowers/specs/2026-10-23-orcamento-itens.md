# Orçamento com vários itens (etapa 1)

Data: 2026-10-23. Aprovado pelo Pedro em conversa.

## Objetivo
Um orçamento passa a ter **vários itens**: cada item tem o seu valor, e o orçamento mostra o total. Os casos de uso são dois:
- o cliente pede várias peças e quer ver o valor de cada uma e o total;
- um produto feito de várias peças (kit) vira itens separados ou, na etapa 2, um item só com os arquivos somados.

Esta é a **etapa 1** de três:
1. orçamento com itens (este documento);
2. enviar vários arquivos de uma vez, com estimativa de peso do STL pelo volume;
3. fatiar os STLs no agente, com a opção "tudo na mesma mesa".

As etapas 2 e 3 terão especificação própria.

## Fora do escopo
- Importar vários arquivos de uma vez e estimar o peso de STL (etapa 2).
- Mudanças no agente (etapa 3).
- Editar o total diretamente. O total é sempre a soma dos itens.

## Modelo de dados
Novo tipo em `app/src/domain/types.ts`:

```ts
export interface QuoteItem {
  id: string
  name: string               // ex.: "Suporte de headset"
  printerId: string
  printHours: number          // por unidade
  laborHours: number          // por unidade (mesma semântica do campo atual do orçamento)
  quantity: number            // ≥ 1
  materials: QuoteMaterial[]  // gramas por unidade
  unitPriceCents: number | null // preço por unidade editado à mão; null = sugerido
}
```

`Quote` ganha `items: QuoteItem[]`. Os campos que hoje descrevem a peça única (`printerId`, `printHours`, `laborHours`, `quantity`, `materials` e `finalPriceCents`) ficam **opcionais e só para leitura de registros antigos**. Registros novos gravam `items`.
- No `Quote` continuam: `customer`, `description` (título opcional do pedido), `channelId`, `packagingCents`, `shippingCents`, `overrides`, `status`, `publicToken`, `pdfUrl`, `snapshot` e `createdAt`.
- **Compatibilidade:** uma função pura `normalizeQuote(q)` (novo `app/src/quote/items.ts`) devolve o orçamento com `items`. Se `items` não existir, ela monta 1 item a partir dos campos antigos:
  - nome = `description`;
  - `unitPriceCents` = `finalPriceCents / quantity`, quando houver preço final editado.

  Todo código que lê orçamentos usa essa função. Não há migração no banco: o registro é JSON em `records.data`.
- **Espelho para apps antigos:** além de `items`, o registro novo também grava `quantity`, `printerId`, `printHours`, `laborHours` e `materials` com os valores do item 1, e `finalPriceCents` com o total do pedido (2+ itens) ou preço unitário editado × quantidade (1 item; `null` se não editado). Esses campos existem só para que versões antigas do app, que ainda leem a peça única ao sincronizar, não quebrem e mostrem o total certo. `normalizeQuote` sempre prefere `items` quando existem.
- A mão de obra passa a ser **por item, por unidade**, como é hoje no orçamento de 1 item. Assim os orçamentos antigos dão exatamente o mesmo valor.

`QuoteSnapshot` ganha `items: { itemId, name, printerName, quantity, materials, costCents, unitPriceCents, subtotalCents }[]`.
- `breakdown` continua sendo o do pedido inteiro.
- Os campos antigos de máquina (`printerName` e `materials`) ficam opcionais.
- O snapshot congela tudo o que o PDF e a tela de orçamento enviado precisam.

## Cálculo
Nova função pura `calculateQuoteItems` (em `app/src/calc/`) que reaproveita `machineCost`:
1. **Custo de cada item:** `custo_i = (filamento + energia + desgaste + mão de obra) × (1 + falha) × quantidade_i`. É a mesma conta do `calculateQuote` de hoje, por item.
2. **Pedido:** `custoTotal = Σ custo_i + embalagem + frete` e `sugeridoTotal = (custoTotal × (1 + margem) + taxaFixa) / (1 − comissão)`. É a fórmula de hoje.
3. **Preço sugerido por item:** `sugerido_i = sugeridoTotal × custo_i / Σ custo_j`.
   - Isso distribui embalagem, frete, mão de obra e taxa fixa do canal na proporção do custo.
   - `unitário_i = round(sugerido_i / quantidade_i)`.
   - Se `Σ custo_j = 0`, a divisão é igual entre os itens.
4. **Preço final de cada item:** `unitPriceCents ?? unitário sugerido`, e `subtotal_i = unitário_i × quantidade_i`.
5. **Total final** = `Σ subtotal_i`. É o que o cliente vê, e sempre bate com a soma dos itens.
6. **Comissão, lucro e margem efetiva:** calculados sobre o total final, com a mesma fórmula de hoje.

Saída: o `CalcBreakdown` do pedido (filamento, energia, desgaste e mão de obra somados de todos os itens, para a placa de camadas), mais a lista por item com `costCents`, `suggestedUnitCents`, `unitPriceCents` e `subtotalCents`.

**Garantia:** com 1 item e sem preço editado, o total é igual ao `calculateQuote` de hoje, salvo arredondamento de centavos por unidade quando a quantidade é maior que 1. Os testes cobrem isso.

`priceLayers` passa a receber os totais do pedido. As camadas somam os itens, e Embalagem e frete continua uma camada só.

## Tela de orçamento
- **Cabeçalho do pedido:** cliente, título (o atual "Descrição", agora opcional) e canal.
- **Seção Itens:** um bloco por item com nome, impressora, tempo (`DurationInput`), quantidade, filamentos (`MaterialsEditor`) e mão de obra, além do **preço do item**:
  - unitário e subtotal;
  - o unitário é editável, com "Voltar ao preço sugerido" quando editado.
- **Botões:** "Adicionar item" no fim da lista e "Remover item" em cada bloco, só quando houver mais de um.
- **Com 1 item:** a tela fica como hoje. O bloco não tem borda nem título de item, e o nome do item usa o campo "Descrição".
- **Ajustes do orçamento:** taxa de falha, margem, embalagem e frete continuam no nível do pedido.
- **Placa de preço:** mostra o **total** e as camadas do pedido. Abaixo vem a lista "Itens", com nome, quantidade e subtotal. O campo "Preço final" da placa sai quando há mais de 1 item, porque o preço se edita no item; com 1 item, continua editando o unitário desse item.
- **Barra de preço do celular:** mostra o total.
- **Orçamento enviado:** fica congelado como hoje. Os campos dos itens ficam desativados, e o preço vem do snapshot.
- **Validação:** cada item precisa de impressora, tempo e filamento, como hoje. O destaque de campo faltando aponta para o item certo.

## O que o cliente recebe
- **PDF** (`app/src/share/pdf.ts`):
  - com 1 item, o layout atual;
  - com vários, uma tabela "Item · Qtd. · Unitário · Subtotal" com filetes finos, seguida da faixa do total.
  - O cliente vazio continua omitido. Nenhum dado de custo aparece.
- **WhatsApp** (`app/src/share/whatsapp.ts`): uma linha por item, `• 4× Pé da mesa: R$ 40,00`, e depois o total. Com 1 item, mantém o texto atual.
- **Validade do link do PDF** (`keepsPdf`): o PDF continua válido só se cliente, título e, para cada item, nome, quantidade e subtotal não mudaram.

## Outras telas
- **Lista de Orçamentos:**
  - título = `description`, ou o nome do primeiro item mais " e mais N itens";
  - mostra o total;
  - a busca considera os nomes dos itens.
- **"Criar projeto"** (`projectFromQuote`): uma peça por item.
  - A peça leva nome, impressora, horas, quantidade e materiais do item.
  - O projeto soma a mão de obra (horas por unidade × quantidade de cada item).
  - O `finalPriceCents` do projeto é o total final do orçamento.
- **Duplicar:** copia os itens com ids novos.
- **Arquivo fatiado** (o "Preencher com o arquivo fatiado" atual): preenche o item que está sendo editado. Com 1 item, preenche esse item.
- **Comparar (mercado):** usa o título ou o nome do primeiro item como palavras-chave.

## Erros e casos-limite
- Item com quantidade 0 ou vazia: mesma regra de hoje (mínimo 1).
- Remover o último item: não é permitido.
- Filamento arquivado ou removido num item: mesmo comportamento atual (rótulo "Filamento removido" no snapshot).
- Registro antigo sem `items` e sem `materials`: `normalizeQuote` cria 1 item vazio e a validação pede os campos.

## Testes (TDD)
- **`calculateQuoteItems`:**
  - a soma dos subtotais é igual ao total;
  - a divisão é proporcional ao custo;
  - com custo zero, a divisão é igual;
  - o preço editado de um item muda o total e o lucro;
  - com 1 item, é igual ao `calculateQuote` atual.
- **`normalizeQuote`:** registro antigo vira 1 item com os mesmos valores, e o preço final antigo vira unitário.
- **`priceLayers`:** soma os itens e continua somando o total final.
- **Tela:**
  - adicionar, remover e editar item;
  - editar o preço de um item;
  - com 1 item, a tela fica igual à atual (os testes atuais continuam passando);
  - o orçamento enviado fica congelado com os itens.
- **PDF e WhatsApp:** a lista de itens e o total, e 1 item igual ao formato atual.
- **`projectFromQuote`:** uma peça por item e o preço igual ao total.
