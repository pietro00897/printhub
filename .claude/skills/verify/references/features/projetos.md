# Projetos

Código: `projects/ProjectsScreen.tsx`, `project/ProjectScreen.tsx`, `project/PartsList.tsx`, `project/PartForm.tsx`, `project/FilesGallery.tsx`, `project/DeductDialog.tsx`.

## O que existe e como chegar
- **Lista** (`#/projetos`): busca, filtro (abre em "Em aberto"), "Novo projeto".
- **Criar de um orçamento salvo**: "Criar projeto". Depois disso o botão vira "Abrir projeto".
- **Projeto** (`#/projeto/:id`): nome, cliente, status, prazo, notas, peças, valores, arquivos e fotos.
- **Peça**: status A imprimir / Imprimindo / Impressa / Falhou, editar, anexar, reimpressão, remover.
- **Desconto do estoque**: abre ao marcar a peça como Impressa.
- **Arquivos**: anexar, tirar foto, abrir em 3D, salvar cópia, "Imprimir em…".

## Como testar
1. **[visto]** Criar projeto do orçamento de R$ 26,38: vem com a peça, preço combinado R$ 26,38 e "0/1 peças" na lista.
2. **[visto]** Com rolo de PLA no estoque, marcar Impressa: abre "Descontar do estoque" com 100 g e o rolo sugerido.
3. **[visto]** Descontar e voltar a peça para "A imprimir": oferece "Estornar" ou "Manter". Conferir o peso do rolo depois, em [estoque.md](estoque.md).
4. **[código]** "Pular" no desconto: a peça fica Impressa e o rolo não muda.
5. **[código]** Marcar Impressa de novo, sem ter estornado: não pode descontar duas vezes.
6. **[código]** Editar nome ou notas, sair do campo e recarregar: ficou.
7. **[código]** Remover uma peça com anexo: o arquivo continua no projeto.
8. **[código]** Excluir projeto: pede Confirmar; Cancelar mantém.

## O que engana
- Nome, cliente e notas só gravam **ao sair do campo**. Ler o banco logo após digitar dá falso negativo.
- Os valores gravam na pausa da digitação ou ao sair do campo.
- O custo da peça (R$ 14,49) é menor que o custo do projeto (R$ 16,49), que ainda soma embalagem.
- Projeto Entregue ou Cancelado fica congelado: mudar o status da peça não abre o desconto.
- Arquivo anexado em outro aparelho mostra "Em outro aparelho" e não abre aqui.
- "Imprimir em…" manda para a impressora real: não acionar em teste.
