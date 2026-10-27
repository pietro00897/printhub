# PDF do orçamento: imagens por item e estilos

Data: 2026-10-23. Aprovado pelo Pedro em conversa. Depende de "Orçamento com vários itens" (`2026-10-23-orcamento-itens.md`, PR #14).

## Objetivo
- Cada **item** do orçamento pode ter uma **imagem**, enviada pelo Pedro ou gerada a partir do modelo 3D. As imagens aparecem no PDF que o cliente recebe.
- O PDF tem **4 estilos**. O padrão é escolhido nas **Config** por miniaturas, e cada orçamento pode trocar o estilo só para ele.

## Fora do escopo
- Anexar a imagem na mensagem do WhatsApp. O link `wa.me` só leva texto; a imagem vai no PDF do link.
- Guardar o arquivo 3D no orçamento. Ele serve só para gerar a imagem.
- Logotipo próprio e cores personalizadas por estilo.

## Imagem por item

### Dados
- `QuoteItem` ganha `image?: { dataUrl: string; source: 'upload' | 'model' } | null`.
  - `dataUrl` é JPEG com no máximo 800 px no lado maior e qualidade 0,8 (uns 60–100 KB).
  - Ela fica dentro do registro do orçamento, sincroniza como o resto e funciona offline. Não há bucket novo.
- `Quote` ganha `showImages?: boolean`. Quando ausente, vale `true` se algum item tiver imagem.
- `SnapshotItem` ganha `imageDataUrl?: string | null`. O orçamento enviado congela as imagens junto com os valores.
- O espelho de campos antigos (compatibilidade com o app 0.2.0) não muda. A 0.2.0 simplesmente ignora as imagens.

### Tela
Em cada item (no modo de 1 item, logo abaixo dos filamentos) há um campo **"Imagem"**:
- Sem imagem, mostra dois botões:
  - **"Enviar foto"**: abre um `<input type="file" accept="image/*">`, com `capture` no celular para permitir a câmera;
  - **"Gerar do modelo"**: abre um `<input type="file" accept=".stl,.3mf,.obj">`.
- Com imagem, mostra a miniatura (~96 px, com raio) e as ações:
  - **"Trocar"**: volta às duas opções;
  - **"Remover"**;
  - **"Ajustar ângulo"**: só quando `source === 'model'` e o arquivo 3D ainda está na memória da tela. Depois de recarregar a página o arquivo se perde, e para ajustar de novo é preciso escolher o arquivo outra vez.
- **"Gerar do modelo"** renderiza na hora uma vista **3/4 de cima** (mesma direção de câmera do visualizador atual, enquadrando a peça). A peça sai na **cor do primeiro filamento do item** (`colorHex` do filamento), com fundo claro neutro (#EEF0EC) e luz ambiente mais direcional, como no `viewer/Scene.tsx`.
- **"Ajustar ângulo"** abre o visualizador 3D existente (`ViewerModal`) com o modelo e um botão **"Usar esta imagem"**, que captura a vista atual (`toDataURL`) com o mesmo tamanho e compressão.
- A imagem enviada é reduzida e comprimida com as mesmas regras (reaproveite `files/media.ts`).
- **Erros:** um arquivo que não abre ou um aparelho sem WebGL mostram "Não consegui gerar a imagem deste arquivo. Envie uma foto." Uma imagem acima de 15 MB antes da redução mostra "Imagem grande demais."
- Orçamento congelado: as ações ficam desativadas e a imagem vem do snapshot.

### Opção do orçamento
Em "Ajustes deste orçamento" há o switch **"Mostrar imagens no PDF"**. Ele fica ligado sozinho quando o primeiro item ganha imagem, e o Pedro pode desligar.

## Estilos de PDF

### Dados
- `type PdfStyle = 'placa' | 'claro' | 'vitrine' | 'compacto'`.
- `CostSettings` ganha `pdfStyle?: PdfStyle`. Quando ausente, vale `'placa'`.
- `Quote` ganha `pdfStyle?: PdfStyle | null`, onde `null` ou ausente significa usar o padrão das Config. Ao gerar o PDF, o estilo é `quote.pdfStyle ?? settings.pdfStyle ?? 'placa'`.

**Regra do Pedro:** os estilos só valem quando o PDF tem imagens, ou seja, `showImages` ligado e pelo menos um item com imagem. **Sem imagem, o PDF sai sempre no layout atual (Placa com tabela)**, qualquer que seja o estilo escolhido. As miniaturas das Config mostram cada estilo com imagens, e o texto abaixo da grade diz: "Orçamentos sem imagem usam sempre o estilo Placa."

### Os 4 estilos
Todos usam os mesmos dados: nome e contato do cabeçalho, título "Orçamento", data e "Válido até", cliente (omitido se vazio), pedido (título, se houver), itens (nome, quantidade, unitário, subtotal e imagem se `showImages`), total e rodapé com a validade. Nenhum mostra custo nem lucro.

| Estilo | Composição |
|---|---|
| **Placa** (o atual) | Faixa de cabeçalho grafite com a marca de camadas. Com imagens, cada item é um **card** com a imagem de ~50 mm à esquerda e os textos à direita. Sem imagens, é exatamente o PDF atual (tabela), usado por todos os estilos. Faixa do total grafite com filete dourado. |
| **Claro** | Fundo branco, nome no topo em grafite com um filete dourado fino embaixo, sem faixas escuras. Itens em cards (com imagem) ou em tabela, só com filetes. O total em texto grande e bold, alinhado à direita, com um filete acima. |
| **Vitrine** | Cabeçalho como o Claro. Cada item tem a **imagem grande no topo**, na largura útil, com no máximo 90 mm de altura e proporção mantida, e o texto embaixo. Item sem imagem vira um card só de texto. |
| **Compacto** | Cabeçalho grafite fino (metade da altura do Placa). Uma tabela única com a coluna de miniatura (~15 mm, quando `showImages`), Item, Qtd., Unitário e Subtotal. Pensado para caber numa página. |

**Paginação:** um card ou linha nunca é cortado ao meio; se não couber, vai para a página seguinte. O cabeçalho da tabela se repete na nova página, e o rodapé sai em todas as páginas.

### Arquitetura do desenho
Para que as miniaturas das Config mostrem **exatamente** o PDF:
- Os layouts são escritos contra uma pequena interface de desenho, `PdfCanvas`, com `rect`, `line`, `text` (com quebra), `image`, `textWidth`, `pageSize` e `newPage`. Ela tem dois backends:
  - `JsPdfCanvas`, que gera o PDF de verdade;
  - `Canvas2dCanvas`, um `<canvas>` HTML que gera as miniaturas.
- Cada estilo é uma função pura `layoutX(doc: PdfCanvas, data: PdfData)`, em `app/src/share/pdfStyles/`. `generateQuotePdf(data, style)` escolhe o estilo.
- **Fontes:** no PDF, Helvetica (já usada). No canvas, `Arial, Helvetica, sans-serif`, porque a pequena diferença de métrica não aparece na miniatura.

### Config
Em Config, na seção dos dados do orçamento (perto de "Nome no orçamento"), fica a seção **"Estilo do PDF"**:
- uma grade com 4 miniaturas, de ~150 px de largura, desenhadas com `Canvas2dCanvas` a partir de um orçamento de exemplo fixo com 2 itens com imagem (imagens de exemplo empacotadas no app);
- o nome de cada estilo embaixo;
- a escolhida com contorno dourado e o estado "Padrão".

Tocar numa miniatura salva `settings.pdfStyle`. Ela é acessível por teclado: cada miniatura é um botão com `aria-pressed`.

### Por orçamento
Em "Ajustes deste orçamento" há um select **"Estilo do PDF"** com "Padrão (Placa)" e os 4 estilos. Escolher um estilo grava `quote.pdfStyle`, e voltar a "Padrão" grava `null`.

## Validade do link do PDF
`keepsPdf` passa a invalidar o PDF quando mudar qualquer um destes:
- o estilo efetivo;
- `showImages`;
- a imagem de algum item (compare o `dataUrl`; se for longo demais para comparar, guarde no snapshot um hash curto, como os 16 primeiros caracteres de um SHA-1 calculado com `crypto.subtle`).

## Testes (TDD)
- **Dados:**
  - `normalizeQuote` mantém `image`;
  - `buildQuoteRecord` grava `image`, `showImages` e `pdfStyle`, e o snapshot congela `imageDataUrl`;
  - `keepsPdf` invalida ao trocar a imagem, o estilo ou o `showImages`.
- **Imagem:**
  - redução para no máximo 800 px e JPEG;
  - erro de arquivo inválido;
  - fluxo "Gerar do modelo" com o renderizador mockado (sem WebGL no jsdom);
  - "Remover" e "Trocar".
- **Estilos:** cada layout, desenhado num `PdfCanvas` falso que grava as chamadas:
  - desenha o total, os nomes e os valores, e nenhum "Custo" ou "Lucro";
  - com imagens, chama `image` por item;
  - paginação sem cortar card.
- **PDF real:** o texto extraído contém os itens e o total em cada estilo.
- **Config:** as 4 miniaturas, o clique salva `pdfStyle` e a escolhida tem `aria-pressed`.
- **Orçamento:** o select de estilo grava `pdfStyle` e "Padrão" grava `null`.
