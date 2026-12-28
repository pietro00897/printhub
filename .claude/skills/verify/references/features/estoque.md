# Estoque e catálogo de filamentos

Código: `stock/SpoolsTab.tsx`, `stock/SpoolScreen.tsx`, `stock/SpoolActions.tsx`, `stock/StockImportScreen.tsx`, `filaments/FilamentsScreen.tsx`.

## O que existe e como chegar
- **Rolos** (`#/estoque`): por local, com busca, filtro de local e status, estoque baixo e total por filamento.
- **Novo rolo**: filamento, local, peso, tara, quantidade (1 a 50).
- **Rolo** (`#/rolo/:id`): Pesar, Consumir, Mover, dados, histórico, Marcar vazio, Arquivar, Excluir.
- **Lançar por texto** (`#/estoque/lancar?modo=texto`): escreve a compra em frase livre.
- **Lançar lista** (`#/estoque/lancar`): cola planilha ou lista.
- **Catálogo** (`#/estoque?aba=catalogo`): marca, tipo, cor, preço por rolo; editar, arquivar, restaurar.

## Como testar
1. **[visto]** Novo rolo de PLA Preto: nasce "R-001", 1.000 g, com "Cadastro" no histórico.
2. **[visto]** Pesar 50 g com tara de 200 g: avisa que é menor que o carretel vazio e só grava com "Gravar 0 g mesmo assim".
3. **[visto]** Texto "comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89": prévia com 1 linha; "Lançar 3 carretéis" cria três rolos seguidos e o filamento PETG Preto (Voolt) a R$ 89,00/kg no catálogo.
4. **[visto]** Consumir 100 g: o rolo cai 100 g e o histórico ganha "Consumo".
5. **[visto]** Quantidade `2,5`: "Use um número inteiro de 1 a 50."
6. **[visto]** Texto sem compra ("bom dia"): a linha entra como "não entendi", com "Ler de novo" e "Descartar", e o lançamento pede para resolver.
7. **[código]** Linha com dúvida: o botão de lançar fica travado e diz o que falta. "Descartar lista" pede confirmação.
8. **[código]** Filamento com preço zero: não salva, porque zeraria o custo nos orçamentos.
9. **[código]** Mesmo filamento com dois preços no lote: avisa que vale o maior.

## O que engana
- **Nada vai ao banco antes de "Lançar"**: a prévia não é prova.
- Durante o envio o botão vira "Lançando…"; esperar "Compras lançadas" ou "Lista lançada".
- A prévia vira tabela só com 896 px ou mais de largura; no celular são cartões. Testar os dois.
- Pesar, Consumir e Mover só existem em rolo ativo.
- Arquivar um local com rolos ativos é bloqueado (Config).
- O limite de "estoque baixo" vem da Config (padrão 150 g).
