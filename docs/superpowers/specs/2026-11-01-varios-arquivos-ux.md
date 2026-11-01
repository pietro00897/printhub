# Enviar vários arquivos de uma vez: plano visual (MA1)

Data: 2026-11-01. Autor: ux-ui. Complementa `2026-11-01-varios-arquivos-design.md` (a spec manda; este documento só define a tela).

## 0. Como este plano foi feito

- **Sem capturas.** O app pede login (Supabase) e o Playwright não está instalado no projeto nem na máquina. O diagnóstico saiu do código e das medidas calculadas a partir das classes. Na validação, o QA ou o ux-ui precisa de uma sessão logada (ou de um modo de teste) para tirar os prints.
- Larguras de referência, medidas pelo `AppShell` (trilho de 216 px a partir de 768, `main` com `px-4` no celular e `md:px-10`, `max-w-[1200px]` no orçamento) e pelo `QuickQuoteEditor` (placa de 372 px a partir de 1100, com gap de 32):

| Viewport | Coluna do formulário do orçamento |
|---|---|
| 375 | 343 px |
| 768 | 472 px (o trilho já aparece) |
| 1024 | 728 px (placa embaixo) |
| 1280 | 580 px (placa ao lado) |
| 1440 | 716 px |

  Conclusão: a janela de revisão **não cabe bem dentro da coluna** (580 px no PC, com 5 colunas por linha). Ela tem que ser uma **janela modal sobre a tela**, com largura própria.

## 1. Diagnóstico do que existe hoje (código)

| # | Problema | Prova |
|---|---|---|
| D1 | O botão de remover item tem 36 x 36 px, abaixo do alvo de 44 px. | `ItemEditor.tsx:100` `size-9` |
| D2 | Os links de texto ("Preencher com arquivo fatiado", "Voltar ao preço sugerido", "Trocar", "Remover") têm uns 28 px de altura. | `py-0.5` / `py-1` em `ItemEditor.tsx:79,152` e `ItemImageField.tsx:10` |
| D3 | O remover filamento tem 36 px de largura. | `MaterialsEditor` `w-9` |
| D4 | Não há componente de janela modal acessível. O `ViewerModal` usa `role="dialog"` e `aria-modal`, mas não prende o foco, não fecha com Esc e não devolve o foco. | `ViewerModal.tsx:49-53` |
| D5 | Os dois `input type=file` aceitam um arquivo só, sem `.obj`, e a ajuda diz "Um .stl é fatiado pelo agente", o que deixa de valer com a estimativa. | `QuickQuoteEditor.tsx:214,219`, `ItemEditor.tsx:85` |
| D6 | Com 2 ou mais itens, a caixa tracejada some e não sobra entrada para importar vários arquivos de uma vez. Só existe o link por item. | `QuickQuoteEditor.tsx:209` |
| D7 | O `NumberInput` não tem texto de ajuda nem erro, mas os dois campos novos precisam dos dois. | `fields.tsx:37` |

D1 a D3 não fazem parte do MA1. Corrija só o que a mudança tocar (o remover da linha nova nasce com 44 px) e anote o resto para um cartão de acessibilidade.

## 2. Entradas: botão e área de arrastar

### 2.1 Orçamento com 1 item (caixa tracejada atual, `QuickQuoteEditor.tsx:210`)

- Mesma caixa, mesmas classes, com o texto novo:
  - forte: **"Preencher com arquivos"**;
  - pequeno: **".gcode, .3mf e .gx trazem tempo e gramas exatos. .stl e .obj recebem uma estimativa."**
  - No PC (`@media (pointer: fine)` e `md:`), acrescentar ao pequeno: **" Ou arraste os arquivos para cá."**
- `input`: `multiple`, `accept=".gcode,.gco,.gx,.3mf,.stl,.obj"`, `aria-label="Escolher arquivos"`.

### 2.2 Orçamento com 2 ou mais itens

- Ao lado de "Adicionar item" (`QuickQuoteEditor.tsx:314`), um segundo botão `secondaryButtonCls` com `UploadIcon`: **"Importar arquivos"**. Os dois ficam em `flex flex-wrap gap-2`.
- O link de cada item continua **"Preencher com arquivo fatiado"**. Ele também passa a aceitar `multiple`. Um único fatiado preenche aquele item; o resto abre a janela.
- O alvo do link sobe para 44 px: `min-h-11 inline-flex items-center`.

### 2.3 Arrastar e soltar (só no PC, `md:` e ponteiro fino)

- **Alvo:** a coluna do formulário inteira (`div.min-w-0` em `QuickQuoteEditor.tsx:180`), com `relative`. A placa de preço fica de fora.
- **Hover:** quando `dragenter` traz `dataTransfer.types` com `Files`, aparece uma camada `absolute inset-0 z-20 rounded-xl border-2 border-dashed border-orange-600 bg-orange-50/90 dark:border-orange-300 dark:bg-zinc-950/85`. No centro, `UploadIcon` 28 e o texto **"Solte para importar 3 arquivos"**:
  - a contagem vem de `dataTransfer.items.length`;
  - com 1 arquivo: **"Solte para importar o arquivo"**;
  - sem contagem disponível: **"Solte para importar"**.
- **Fade:** 120 ms, nenhum com `prefers-reduced-motion`.
- **Sumir:** a camada some no `dragleave` que sai da coluna (use contador de enter/leave) e no `drop`.
- **Orçamento congelado:** sem camada e `dropEffect = 'none'`.
- **Soltar:** o mesmo caminho do botão (1 fatiado preenche direto, o resto abre a janela).
- **Celular e tablet de toque:** não há área de arrastar. Só o botão.

## 3. Janela "Importar arquivos"

### 3.1 Componente

- **`ImportFilesDialog`:** `<dialog>` nativo aberto com `showModal()`. Ele dá foco preso, Esc, fundo inerte e topo de camada.
  - Se o jsdom 30 não tiver `showModal`, use um polyfill só no setup de teste.
  - Alternativa: o padrão do `ViewerModal` (`fixed inset-0 z-50`) com trava de foco e Esc feitos à mão.
- **Fundo:** `::backdrop` `rgb(20 24 28 / .55)` nos dois temas.
- **Superfície:** `surfaceCls` (papel, borda 1 px, raio 12, sem sombra, pela Flat Ground Rule).
- **Partes:**
  1. **Barra de título** fixa: h2 `h2Cls` **"Importar arquivos"**, subtítulo `text-[13px] text-zinc-500`, por exemplo **"3 arquivos"**, e o botão fechar (`CloseIcon`, 44 x 44, `aria-label="Fechar"`, que vale Cancelar).
  2. **Corpo** com rolagem própria (`overflow-y-auto overscroll-contain`): modo, "Nome do item" e lista de linhas.
  3. **Rodapé** fixo: resumo e botões.

### 3.2 Layout por largura

**Celular (< 768):** tela cheia (`inset-0 h-dvh w-full max-w-none rounded-none border-0`), com o rodapé acima da safe area (`pb-[max(12px,env(safe-area-inset-bottom))]`). As linhas formam uma lista única (`listCls`), com cada linha empilhada:

```
+-----------------------------------------+
| Importar arquivos                    [X]|
| 3 arquivos                              |
+-----------------------------------------+
| Como adicionar                          |
| (o) Itens separados  ( ) Um item só     |
|                                         |
| +-------------------------------------+ |
| | Nome                            [X] | |
| | [suporte_fone____________]          | |
| | suporte_fone.stl                    | |
| | Qtd.   Filamento                    | |
| | [ 1 ]  [(o) PLA Preto - Voolt   v]  | |
| | 68 g - 4h32  (estimado)             | |
| | Fatiar no agente                    | |
| +-------------------------------------+ |
| | ...linha 2...                       | |
+-----------------------------------------+
| 3 arquivos lidos: 1 estimado.           |
| [ Cancelar ]  [ Adicionar ao orçamento ]|
+-----------------------------------------+
```

- Grade da linha: `grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2`. Nome e nome do arquivo ocupam `col-span-2`.
- Remover: no canto do bloco, alinhado ao campo nome.
- Botões: `flex gap-2`, cada um `flex-1`, primário à direita.
- Com 375 de largura e 343 úteis, o "Adicionar ao orçamento" fica com uns 190 px e cabe numa linha (15 px semibold, cerca de 175 px).

**Tablet (768 a 1023):** janela centrada com `w-[min(720px,calc(100vw-48px))] max-h-[90dvh] rounded-xl`. Cada linha ocupa 2 linhas visuais:

```
| [Nome________________________] [Qtd 1]  [X] |
| suporte_fone.stl                            |
| [(o) PLA Preto - Voolt        v]  68 g - 4h32 (estimado) |
|                                   Fatiar no agente       |
```

- Linha 1: `grid-cols-[minmax(0,1fr)_5.5rem_2.75rem]`.
- Linha 2: `grid-cols-[minmax(0,1fr)_minmax(11rem,auto)]`.

**PC (>= 1024):** `w-[min(960px,calc(100vw-64px))] max-h-[85dvh]`. Cada linha cabe numa linha só:

```
Nome                     Qtd.  Filamento               Peso e tempo
[suporte_fone_______]   [ 1 ] [(o) PLA Preto - Voolt v] 68 g - 4h32 (estimado)   [X]
 suporte_fone.stl                                       Fatiar no agente
```

- `grid-cols-[minmax(0,1fr)_5rem_15rem_9.5rem_2.75rem] gap-x-3 items-start`, com 912 px úteis e o nome com cerca de 356 px.
- Cabeçalho de colunas: só no PC, `text-[13px] text-zinc-500`, `aria-hidden`. Os campos têm `aria-label` próprio.
- Rodapé: `flex justify-end gap-2`, com o resumo à esquerda (`mr-auto`).

(Nas prévias ASCII, o "-" faz o papel do "·". Na tela, o separador é "·".)

### 3.3 Topo: modo e "Nome do item"

- `fieldset` com legend **"Como adicionar"** (13 px, mudo) e dois `input type=radio` nativos, desenhados como botões segmentados:
  - cada opção é um `label` com `min-h-11 px-4 rounded-[10px] border`;
  - a marcada leva `border-orange-600 bg-orange-50 text-zinc-950`, ou `dark:border-orange-300 dark:bg-orange-950 dark:text-zinc-100`;
  - foco: `has-[:focus-visible]:outline-2`.
- Opções:
  - **"Itens separados"**, com a dica **"Cada arquivo vira um item com preço próprio."**
  - **"Um item só"**, com a dica **"As peças viram um kit, com peso e tempo somados."**
  - A dica aparece embaixo, em `text-[12.5px] text-zinc-500`, ligada por `aria-describedby`.
- A janela abre sempre em "Itens separados".
- Com "Um item só", aparece logo abaixo o `TextInput` **"Nome do item"** (largura total, até 28rem no PC). O padrão é a descrição do orçamento ou, se ela estiver vazia, o nome da primeira linha.
- **Com 1 linha só** (um modelo cru), o modo e o "Nome do item" ficam escondidos, porque não fazem sentido.

### 3.4 Linha (`<li>` dentro de `<ul aria-label="Arquivos">`)

| Parte | Componente | Detalhe |
|---|---|---|
| Nome | `input` com `inputCls` | `aria-label="Nome de suporte_fone.stl"`. Embaixo, o nome original do arquivo em `text-[12.5px] text-zinc-500 truncate`, com `title` igual ao nome completo. |
| Qtd. | `NumberInput` sem rótulo visível no PC | `aria-label="Quantidade de suporte_fone.stl"`, `inputMode="numeric"`, mínimo 1, arredonda. Aceita até 999. |
| Filamento | select com amostra, igual ao `MaterialsEditor` (bolinha `size-4` em `left-3`, `pl-[38px]`) | `aria-label="Filamento de suporte_fone.stl"`. Num fatiado com várias cores, troca por texto só de leitura: amostras `Swatch size=16` lado a lado e **"2 cores: PLA Preto, PLA Branco"** (`truncate`, `title` completo). |
| Peso e tempo | `p.num` | **"68 g · 4h32"** (`formatG` e `formatHours`). Estimado: o mesmo texto mais `Chip tone="warn"` **"estimado"**. |
| Estado | dentro da célula de peso e tempo | Ver 3.5. |
| Fatiar no agente | botão de texto (`LINK_BTN_CLS` com `min-h-11 inline-flex items-center`) | Só em linha estimada, com o arquivo em memória e o modo "Itens separados" (ou 1 linha). Ver 5. |
| Remover | `button` 44 x 44 (`grid size-11 place-items-center rounded-lg border`), `CloseIcon 16` | `aria-label="Remover suporte_fone.stl da lista"`. É o último da ordem de tabulação da linha. |

- Ordem de tabulação: nome, qtd., filamento, fatiar, remover.
- Ao remover, o foco vai para o remover da linha seguinte; se não houver, para o da anterior; se a lista ficar vazia, para o botão do estado vazio.

### 3.5 Estados

| Estado | Linha | Rodapé (live region `role="status"`) | "Adicionar" |
|---|---|---|---|
| Lendo | Peso e tempo mostra **"Lendo…"** em mudo, a linha com `aria-busy="true"` e os campos editáveis. Sem spinner (texto basta). | **"Lendo 4 de 12…"** | Desativado. |
| Pronto (fatiado) | **"68 g · 4h32"**, sem selo. | - | Ativo. |
| Estimado | **"68 g · 4h32"** + selo **"estimado"**. | - | Ativo. |
| Estimado sem volume | **"0 g · 0h00"** + selo e, embaixo, `text-[12.5px] text-amber-900 dark:text-amber-200` **"Não deu para estimar — informe o peso."** | - | Ativo (entra com 0 g e 0 h). |
| Erro de leitura | Nome só de leitura, sem qtd., filamento nem fatiar. `AlertIcon 16` + **"Não consegui ler este arquivo."** em `errorCls`. A linha não esmaece (texto de erro com contraste cheio) e o remover continua. | - | Não conta. |
| Tipo não aceito (solto pelo arrastar) | Igual ao erro, com **"Este tipo de arquivo não é aceito."** | - | Não conta. |
| Fim da leitura | - | **"3 arquivos lidos: 1 estimado, 1 com erro. O com erro não entra."** (singular e plural certos; as partes zeradas somem) | - |
| Sem linhas válidas | - | **"Nenhum arquivo pode entrar no orçamento. Remova os com erro ou escolha outros."** | Desativado, com `aria-describedby` no resumo. |
| Lista vazia (removeu tudo) | `EmptyState` **"Nenhum arquivo na lista."** com `secondaryButtonCls` **"Escolher arquivos"** (`multiple`, que repõe as linhas). | - | Desativado. |

### 3.6 Quantidade de arquivos

- **1 (modelo cru):** janela com 1 linha, sem o modo, e `max-w-[720px]` também no PC. O título continua "Importar arquivos" e o subtítulo diz **"1 arquivo"**.
- **3:** cabe sem rolar no PC (cada linha tem uns 78 px; o corpo, uns 420 px) e no tablet.
- **12:** o corpo rola e o título e o rodapé ficam fixos.
  - No celular de 667 px de altura, sobram uns 440 px, com cerca de 2,5 linhas visíveis.
  - O modo rola junto (não é fixo), para não roubar altura.
  - As linhas são renderizadas todas (12 é pouco, sem virtualização).
  - A leitura em paralelo atualiza cada linha sozinha. O resumo só anuncia o progresso de 25% em 25% e no fim, para não inundar o leitor de tela.

### 3.7 Rodapé

- Separado do corpo por `border-t`.
- Ordem no DOM: resumo, **"Cancelar"** (`secondaryButtonCls`) e **"Adicionar ao orçamento"** (`buttonCls`).
- Enter dentro de um campo não envia (evita adicionar sem querer). O envio é só pelo botão.
- Esc ou "Fechar" equivalem a "Cancelar", sem confirmação: os arquivos podem ser escolhidos de novo.
- Ao fechar, o foco volta ao gatilho (caixa, "Importar arquivos" ou link do item).
- Depois de "Adicionar":
  - o foco vai para o campo nome do primeiro item novo (o mesmo mecanismo do `focusItemId`);
  - com 1 item, vai para o campo "Descrição";
  - um aviso `role="status"` diz **"3 itens adicionados."** ou **"1 item adicionado."**

## 4. Selo "estimado" no item

- **Faixa de estimativa:** uma linha `col-span-2`, logo antes das células Impressora e Tempo, nos dois modos (single: dentro da grade de `QuickQuoteEditor.tsx:248`, depois de Cliente/Descrição; vários: depois de "Nome do item").

```
(estimado)  Peso e tempo calculados pelo volume da malha.   Fatiar no agente
```

- Classes: `flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-500`. O `Chip tone="warn"` vem primeiro e o botão de texto fica à direita (`ml-auto` no PC; no celular, quebra para a linha de baixo).
- O tempo também marca a origem: a ajuda do `DurationInput` passa de "= 4h32" para **"= 4h32 (estimado)"** enquanto o item tiver `estimated`.
- **Sem `Fatiar no agente`** (arquivo fora da memória ou item de vários arquivos), a faixa fica só com o selo e o texto:
  - **"Peso e tempo calculados pelo volume da malha."**;
  - no item "um só" de vários arquivos, acrescentar **" Para o valor exato, fatie o conjunto no fatiador."**
- **A faixa some** quando o Pedro edita o tempo ou os gramas, ou quando o fatiamento é aplicado.
- **Congelado:** o selo aparece e o botão fica desativado pelo `fieldset disabled`, sem texto extra (o aviso do topo já explica).
- PDF e WhatsApp: nada muda.

## 5. "Fatiar no agente" (linha e item)

- Usa os presets salvos da impressora do item (`slicePresets`) e o `createSliceJob` + `watchJob`. Não abre o `SlicePanel` inteiro.
- **Bloqueios** (mesmos textos do `SlicePanel`): **"Fatiar precisa de internet"** ou **"Nenhum agente com Orca Slicer visto nas últimas 24 h"**. Com bloqueio, o botão fica desativado e o texto aparece ao lado, em `text-[12.5px] text-amber-900 dark:text-amber-200`, ligado por `aria-describedby`.
- **Estados**, todos em `role="status"`:
  - enviando: o botão vira **"Enviando…"**, desativado;
  - na fila: **"Na fila (aguardando agente)"**;
  - fatiando: **"Fatiando no PC-Oficina… 1:23"**, com o botão escondido e **"Cancelar"** de texto no lugar (44 px);
  - pronto: os valores trocam, o selo sai e é anunciado **"Peso e tempo atualizados pelo fatiamento."**
- **Erro** (`role="alert"`, `errorCls`): **"O fatiamento falhou: <motivo>."** com o botão de texto **"Tentar de novo"**. O selo continua.
- **Na janela:** o fatiamento da linha segue o que o Pedro escolher na decisão 2 (seção 9).

## 6. Campos novos

### 6.1 Config > Custos: "Preenchimento efetivo da estimativa (%)"

- **Posição:** no `CostForm`, logo depois de "Estoque baixo abaixo de (g)". Ele fecha o par com esse campo na grade de 2 colunas e empurra "Nome no orçamento" e "Contato no orçamento" para a mesma linha.
- **Ajuda** (`text-[12.5px] text-zinc-500`, por `aria-describedby`): **"Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou."**
- **Valor:** padrão 40 quando ausente; inteiro de 5 a 100.
- **Validação:** fora da faixa ou vazio, o campo leva `aria-invalid` e a ajuda dá lugar ao erro **"Use um número de 5 a 100."** (`text-red-700 dark:text-red-400`). "Salvar custos" não grava e põe o foco no campo.
- **Componente:** estender o `NumberInput` com as props opcionais `help` e `error`, no mesmo padrão do `DurationInput` (`useId`, `aria-describedby`).

### 6.2 Impressora: "Velocidade média (g/h)"

- **Posição:** no `PrinterRow`, logo depois de "Manutenção por hora". Os pares ficam assim: Nome | Potência, Compra | Vida útil, Manutenção | Velocidade, Fatiador | Perfil de máquina, Processo | Filamento.
- **Ajuda:** **"Quantos gramas ela imprime por hora, em média. Serve para estimar o tempo de .stl e .obj."**
- **Valor:** padrão 15 quando ausente (o campo mostra 15); número maior que 0 e até 200, com uma casa decimal permitida.
- **Erro:** **"Use um número de 1 a 200."**, e "Salvar" não grava.

## 7. Acessibilidade

1. **Janela:**
   - `aria-labelledby` no h2 "Importar arquivos" e `aria-describedby` no subtítulo;
   - foco inicial no primeiro campo nome (no celular, no h2 com `tabIndex=-1`, para não abrir o teclado);
   - foco preso, Esc fecha e o foco volta ao gatilho;
   - o fundo fica inerte (o `showModal` garante).
2. **Lista:**
   - `ul aria-label="Arquivos"`, uma `li` por arquivo;
   - todo controle tem nome com o arquivo ("Quantidade de suporte_fone.stl");
   - o cabeçalho de colunas visual fica com `aria-hidden`.
3. **Avisos:**
   - uma única região `role="status"` no rodapé para o progresso e o resumo;
   - o erro de cada linha não usa `role="alert"` (12 alertas seriam ruído) e entra por `aria-describedby` no nome da linha.
4. **Modo:** radios nativos num `fieldset`/`legend`, com setas entre as opções e ligação às dicas.
5. **Alvos:** todos os botões e opções novos com >= 44 x 44 px, inclusive remover, fechar, botões de texto "Fatiar no agente", "Cancelar" e "Tentar de novo", e o link "Preencher com arquivo fatiado" tocado pela mudança.
6. **Contraste:**
   - selo `warn`: amber-900 #78350f sobre amber-100 #fef3c7, cerca de 8:1; no escuro, amber-200 sobre amber-950, cerca de 10:1;
   - mudo: #59616a sobre #fafbf8, cerca de 6:1; no escuro, #a3abb3 sobre #2b3238, cerca de 6:1;
   - botão de texto orange-700 #85601a sobre papel, cerca de 5,6:1;
   - a borda tracejada dourada da área de arrastar fica perto de 2,8:1, abaixo de 3:1, mas não é a única pista, porque o texto "Solte para importar" carrega a informação.
7. **Nada só por cor:** o estimado tem a palavra "estimado"; o erro tem ícone e texto.
8. **Movimento:** o fade da área de arrastar e a entrada da janela (opacidade, 150 ms) somem com `prefers-reduced-motion`. Sem animação de linha.
9. **Zoom de 200%** em 1280: equivale a 640 px, então vale o layout do celular, em tela cheia, sem rolagem horizontal.
10. **Arrastar tem alternativa:** o botão de escolher (WCAG 2.5.7).

## 8. Critérios de aceite (para o qa-senior)

1. **Arquivos aceitos:** em 375, 768 e 1280, nos temas claro e escuro, o input de arquivo do orçamento e o do item têm `multiple` e `accept=".gcode,.gco,.gx,.3mf,.stl,.obj"`.
2. **Um fatiado só:** escolher 1 `.gcode` preenche o item sem abrir a janela, como hoje.
3. **Abrir a janela:** escolher 1 `.stl` abre a janela com 1 linha e sem o modo. Escolher 3 arquivos (gcode, stl e um corrompido) mostra 3 linhas: uma com valores sem selo, uma com o selo "estimado" e uma com "Não consegui ler este arquivo.".
4. **Tamanho da janela:**
   - em 375 ocupa a viewport inteira (`getBoundingClientRect` com width 375 e height igual a `innerHeight`);
   - em 768 tem 720 px +/- 1;
   - em 1280 tem 960 px +/- 1;
   - em nenhuma largura há rolagem horizontal (`scrollWidth <= clientWidth` no corpo).
5. **Linha no PC:** em 1280, cada linha válida ocupa uma única fileira. O topo do nome, da qtd., do filamento e do peso fica igual +/- 2 px.
6. **12 arquivos:** o título e o rodapé ficam visíveis enquanto o corpo rola (o top do rodapé é constante ao rolar).
7. **Enquanto lê:** "Adicionar ao orçamento" fica `disabled` enquanto alguma linha está em "Lendo…" e quando todas as linhas restantes são erro. A região de status mostra o texto de 3.5.
8. **Modo:** escolher "Um item só" mostra "Nome do item", preenchido com a descrição ou o nome da primeira linha. A janela reabre sempre em "Itens separados".
9. **Filamento:** trocar o filamento de uma linha estimada de PLA para ABS reduz os gramas (a densidade cai de 1,24 para 1,04).
10. **Remover:** remover uma linha leva o foco ao remover vizinho. Remover todas mostra "Nenhum arquivo na lista." com "Escolher arquivos".
11. **Teclado:** dá para fazer tudo pelo teclado:
    - Tab percorre só a janela;
    - Esc fecha e o foco volta ao gatilho;
    - depois de adicionar, o foco fica no nome do primeiro item novo.
12. **Alvos de 44 px:** remover, fechar, radios do modo, "Fatiar no agente", "Cancelar" e "Adicionar" medem >= 44 px de altura (e o remover e o fechar, de largura).
13. **Arrastar no PC:** em 1280, arrastar 3 arquivos sobre a coluna do formulário mostra a camada com "Solte para importar 3 arquivos". Sair da coluna esconde a camada; soltar abre a janela. Em orçamento congelado, a camada não aparece.
14. **Selo no item:** um item com `estimated` mostra a faixa com "estimado" antes de Impressora/Tempo e a ajuda "= Xh (estimado)". Editar o tempo ou os gramas remove os dois. O selo não sai no PDF nem no texto do WhatsApp.
15. **Fatiar no item:** "Fatiar no agente" aparece só em item estimado de 1 arquivo em memória.
    - Sem internet, fica desativado com "Fatiar precisa de internet".
    - Na falha, mostra "O fatiamento falhou: …" e "Tentar de novo".
    - No sucesso, o selo sai e o status anuncia a atualização.
16. **Config:** "Preenchimento efetivo da estimativa (%)" aparece depois de "Estoque baixo…", com a ajuda exata da spec. O valor ausente mostra 40; 3 ou 101 mostram "Use um número de 5 a 100." e não salvam.
17. **Impressora:** "Velocidade média (g/h)" aparece depois de "Manutenção por hora", com padrão 15. O valor 0 mostra o erro e não salva.
18. **Contraste:** o selo, o texto mudo e os erros têm contraste >= 4,5:1 nos dois temas (medir com axe ou à mão). O axe roda sem violações sérias na janela aberta com 3 linhas.
19. **Zoom de 200% em 1280:** a janela fica em tela cheia, sem corte de botão.

## 9. Decisões do Pedro

**1. Tom do selo "estimado".**
- A) `warn` (âmbar), que chama atenção sem parecer erro. **Recomendo.**
- B) `neutral` (cinza), mais discreto, mas fácil de passar batido numa lista de 12 itens.
- C) `gold`, que choca com a regra do dourado raro (dourado é ação e lucro).

**2. Fatiar dentro da janela.**
- A) O fatiamento começa na janela e "Adicionar" continua ativo. Se o Pedro adicionar antes de terminar, o item entra estimado e o resultado chega nele depois. **Recomendo:** com 12 STLs, ele não fica parado esperando. O custo é acompanhar o job além da janela, já que o editor guarda `itemId -> File`.
- B) "Adicionar" espera os fatiamentos em andamento. É mais simples, mas trava a janela por minutos.

```
A)  suporte_fone   [1] [PLA Preto v]  Fatiando no PC-Oficina... 0:42   [X]
    [Cancelar] [Adicionar ao orçamento]   <- ativo
B)  ...mesma linha...
    [Cancelar] [Adicionar ao orçamento]   <- desativado até terminar
```

**3. Onde soltar os arquivos no PC.**
- A) A coluna do formulário inteira, com camada tracejada por cima. **Recomendo:** é um alvo grande e acerta o "arrastar para a área do orçamento" da spec.
- B) Só a caixa tracejada (some com 2 ou mais itens, então precisaria de outra caixa).
- C) A janela do app toda, inclusive a placa de preço.
## Decisões do Pedro (2026-11-01)
1. Selo "estimado" em **âmbar**.
2. "Fatiar no agente" dentro da janela **não bloqueia** "Adicionar": os itens entram estimados e o resultado do agente chega depois, no item.
3. Arrastar e soltar no PC: **a coluna do formulário inteira**.
