# Fatiar no agente "tudo na mesma mesa" (etapa 3)

Data: 2026-11-02. Cartão MA2 do quadro. Depende de "Enviar vários arquivos de uma vez" (`2026-11-01-varios-arquivos-design.md`, PR #21).

## Objetivo
Um item criado por "Um item só" na janela "Importar arquivos", com vários modelos crus, pode ser **fatiado no agente numa mesa só**. O peso e o tempo exatos do G-code substituem a estimativa, e o selo "estimado" some.

## Decisões do Pedro (2026-11-02)
- **Arranjo automático.** O OrcaSlicer arruma as peças (`--arrange 1`). O app não tem tela de arranjo.
- **Não cabe:** o app avisa com mensagem própria e oferece **"Separar em itens"**. Esse link refaz o conjunto como itens separados, e cada um pode ser fatiado sozinho. Fatiar em várias mesas fica para depois.
- **Quantidade do item maior que 1:** fatia **1 conjunto** e multiplica pela quantidade do item, como já faz a conta do preço. As cópias de cada peça dentro do conjunto (a quantidade da linha na importação, ex.: suporte ×2) vão juntas na mesa.
- **Rótulo:** "Fatiar a mesa".

## Decisões técnicas
- **Capacidade nova `slice-multi:<slicer>`.** O trabalho da mesa exige essa capacidade, então um agente antigo não pega um trabalho que só fatiaria o primeiro arquivo. O agente novo publica `slice:<k>` e `slice-multi:<k>`. O trabalho de um arquivo só continua com `slice:<k>` e o mesmo payload de hoje.
- **Sem migração.** O `payload` já é `jsonb`.
- **Linhas já fatiadas no conjunto.** Um conjunto pode misturar arquivos fatiados (G-code ou 3mf fatiado, com valor exato) e modelos crus. Só os **modelos crus** vão para a mesa. Ao terminar, o item fica com `exatos das linhas fatiadas + resultado da mesa`. Se o conjunto não tem nenhum modelo cru, não há o que fatiar e o botão não aparece.
- **Sem barra de %.** O Orca não informa o progresso. Fica o relógio que já existe.

## Contrato app ↔ agente
Trabalho da mesa, gravado em `jobs`:
```
kind: 'slice'
requires: 'slice-multi:<slicer>'
payload: {
  slicer, machine, process, filaments: string[], plate: 0,
  inputs: [{ path: string, fileName: string, copies: number }],  // 2 ou mais peças no total
  inputPath: inputs[0].path, fileName: inputs[0].fileName       // só para log e compatibilidade
}
```
- Arquivos em `job-files/<uid>/<jobId>/input-<n>.<ext>` (`n` de 0 em diante). O primeiro segmento continua sendo o uid (RLS).
- Limites no app: cada arquivo até 50 MB (o limite do bucket por objeto) e o total até 150 MB. No agente: de 1 a 50 entradas, `copies` inteiro de 1 a 100, e no máximo 200 peças somadas.
- O agente baixa cada entrada uma vez (nome `<n>-<basename(fileName)>` na pasta temporária) e passa o caminho `copies` vezes ao Orca, com `--arrange 1`. O resultado tem o mesmo formato de hoje (`{ parsed, outputPath, outputName, log }`), e `cleanup` traz todos os `inputs[].path`.
- **Não cabe:** o agente falha o trabalho com a mensagem que começa por `nao-cabe:` (ex.: `nao-cabe: As peças não cabem numa mesa da impressora.`). O app reconhece o prefixo e mostra a mensagem própria. A forma de detectar vem do teste com o Orca real (ver "Detecção de não cabe").

## Detecção de não cabe
Testado em 2026-11-02 com o OrcaSlicer 2.x e o Flash Studio (Orca-Flashforge). O teste usou a AD5X, com mesa de 220×220×220.
- O Orca já posiciona várias peças sozinho ao carregá-las. Mesmo assim, `--arrange 1` não atrapalha, e o trabalho da mesa usa `--arrange 1 --allow-rotations`. Com `--allow-rotations`, uma peça que só cabe na diagonal também é fatiada. Já `--arrange 0` dá erro.
- Quando o mesmo caminho aparece duas vezes, o Orca faz duas cópias.
- **Uma peça maior que a mesa**: código de saída -50, sem saída. No Node, esse código chega como 4294967246, então é preciso normalizar com `| 0`.
- **Uma peça parcialmente fora da mesa**: código -52, sem saída. O Orca não escreve mensagem nenhuma nesse caso.
- **Peças que cabem sozinhas, mas não juntas**: código 0 e nenhum erro. O Orca cria várias placas e grava um `plate_N.gcode` para cada uma no `outputdir`. Como `--slice 0` fatia todas, ler só a primeira subestima o peso.
- **Regra do agente, só no trabalho da mesa:** código -50 ou -52 vira `nao-cabe:`. Código 0 com mais de um `plate_*.gcode` no `outputdir` também vira `nao-cabe:`, sem resultado. O trabalho de um arquivo só não muda.
- O Flash Studio escreve ruído de OpenGL na saída mesmo quando termina com código 0. Quem decide o resultado é o código de saída e a contagem de placas, nunca o texto.

## Tela (plano do ux-ui)
Faixa do item de vários arquivos, dentro do `ItemEditor`, reaproveitando o `SliceControl`:
- Antes: `[estimado] Peso e tempo pelo volume da malha · 3 arquivos, 5 peças numa mesa  [Fatiar a mesa]` e um `<details>` fechado "Ver peças (5)" com `nome ×cópias`. Sai o texto "Para o valor exato, fatie o conjunto no fatiador.".
- Nome acessível do botão: "Fatiar a mesa de {item} (5 peças)".
- Bloqueios: sem internet, sem agente com `slice-multi:<k>`. Se existe agente com `slice:<k>` mas sem `slice-multi:<k>`, o texto é "Atualize o agente para fatiar a mesa.".
- Durante: "Fatiando 5 peças no {agente}… 0:42", com Cancelar. Depois de 60 s na fila, aparece em âmbar: "Nenhum agente pegou o trabalho ainda. Confira se o agente está ligado.". O leitor de tela anuncia só a troca de fase, não cada segundo.
- Pronto: o selo some e a mensagem é "Peso e tempo da mesa com 5 peças, pelo fatiamento.".
- Não cabe (`role=alert`): "As 5 peças não cabem numa mesa da {impressora}. Separe em itens ou escolha outra impressora.", com "Tentar de novo" e "Separar em itens".
- Foco: ao iniciar, vai para Cancelar. Ao terminar, cancelar ou falhar, volta para o botão ou para a mensagem. Nunca cai no `<body>`.
- 375 px: em coluna, com alvos de 44 px e sem rolagem horizontal. 768 px ou mais: o botão vai à direita.

## Fora do escopo
- Arranjo manual, várias mesas, guardar os arquivos no orçamento (depois de recarregar a página, o conjunto não pode ser fatiado de novo, como já acontece com o item de um arquivo).
- Fatiar o conjunto dentro da janela "Importar arquivos". Fatia-se no item, depois de adicionar.
