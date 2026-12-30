# Arquivos, fatiados e visualizador 3D

Código: `parser/` (leitura), `quote/ImportFilesDialog.tsx`, `quote/SliceControl.tsx`, `sliced/`, `slice/SlicePanel.tsx`, `viewer/`.

## O que existe e como chegar
- **Preencher com arquivos** (topo de `#/`): clicar ou arrastar. Um fatiado preenche o item; vários abrem "Importar arquivos".
- **Janela Importar arquivos**: "Itens separados" ou "Um item só" (kit), com nome, quantidade e filamento por linha.
- **Fatiar no agente / Fatiar a mesa**: em item estimado, troca a estimativa por peso e tempo exatos.
- **Fatiados recentes** (`#/fatiados`, só no menu do PC; ou "Escolher dos fatiados recentes"): marcar e "Criar orçamento".
- **Imagem do item**: foto, "Gerar do modelo" e "Ajustar ângulo".
- **Visualizador 3D**: abre pelo anexo do projeto (ver [projetos.md](projetos.md)).

## Como testar
Nada desta área foi exercitado em 28/12; tudo abaixo é **[código]**. Amostra no repo: só `agent/src/slicer/__fixtures__/curto.gcode`. Para STL, criar um cubo pequeno na pasta temporária.

1. `.gcode`, `.3mf` ou `.gx` fatiado: preenche tempo e gramas exatos.
2. `.stl` ou `.obj`: entra como estimado ("Peso e tempo calculados pelo volume da malha").
3. Dois arquivos em "Itens separados": dois itens com preço próprio. Em "Um item só": um item, com peso e tempo somados.
4. Filamento do arquivo fora do catálogo: a linha diz "Filamento do arquivo não encontrado — confira."
5. Cancelar a janela: o orçamento fica como estava.
6. Arquivo inválido: mensagem de erro, sem preencher 0 g em silêncio.
7. Soltar arquivo fora da área: o navegador não pode abrir o arquivo e sair do orçamento.

## O que engana
- `.3mf` pode ser projeto (sem peso e tempo) ou já fatiado. Testar os dois.
- O arquivo 3D fica só na memória: depois de recarregar, o rascunho volta, mas "Fatiar no agente" some.
- A estimativa usa o "Preenchimento efetivo" e a "Velocidade média" da Config.
- Fatiar exige internet, agente com o fatiador visto nas últimas 24 h e perfis de máquina e processo escolhidos.
- **[visto]** No modo offline com usuário fictício, `#/fatiados` diz "Entre na sua conta para ver os fatiados". É esperado.
- Sem WebGL, o visualizador avisa que o aparelho não suporta.
