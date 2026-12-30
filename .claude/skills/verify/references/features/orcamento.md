# Orçamento

Código: `quote/QuickQuoteScreen.tsx`, `quote/QuickQuoteEditor.tsx`, `quote/PricePlate.tsx`, `quotes/QuotesScreen.tsx`. Cálculo em `calc/`.

## O que existe e como chegar
- **Novo orçamento** (`#/`): cliente, descrição, impressora, tempo, quantidade, canal, filamentos (vários, por "Adicionar cor") e imagem.
- **Vários itens**: "Adicionar item". Cada item ganha nome, mão de obra por unidade, preço unitário e subtotal.
- **Placa de preço**: preço final, lucro, camadas do custo, "Preço final" digitável e "Voltar ao preço sugerido".
- **Ajustes deste orçamento** (recolhido): taxa de falha, margem, mão de obra, embalagem, frete, imagens e estilo do PDF.
- **Ações**: Enviar WhatsApp, PDF, Salvar, Duplicar, Criar projeto / Abrir projeto.
- **Comparar com preços de mercado** (fim da página): Mercado Livre, Shopee e Amazon.
- **Lembrete de apoio por Pix** (`support/`): só no site e só com `VITE_PIX_KEY`. Aparece dentro da placa a cada 5 orçamentos diferentes enviados (WhatsApp ou PDF), com QR, copia e cola, "Agora não" e "Não mostrar mais". Para ver: build com a chave e `localStorage['printhub:apoio'] = {"ids":["a","b","c","d"],"count":4,"muted":false}`, depois enviar um orçamento.
- **Lista** (`#/orcamentos`): busca por cliente ou descrição, status, Duplicar, Excluir (confirmação inline + "Desfazer" por 8 s).
- **Borda amarela** no item depois de preencher por arquivo: marca o que o arquivo não trouxe (impressora, tempo, gramas) e some com fade em 3 s ou ao mexer no campo; o aviso em texto fica.

## Como testar
1. **[visto]** Descrição "Suporte", tempo `4h20`, 100 g, Venda direta, dados de exemplo: preço **R$ 26,38**, custo R$ 16,49, lucro R$ 9,89 (60%). Mudou sem mexer em `calc/` ou nos exemplos? Investigar.
2. **[visto]** Vazio: a placa pede "Preencha tempo e gramas" e Salvar fica bloqueado, com o motivo embaixo.
3. **[visto]** Ir para Clientes e voltar: os campos continuam preenchidos.
4. **[visto]** Salvar: a rota vira `#/orcamento/<id>` e o botão vira "Salvo". Aparece em `#/orcamentos`.
5. **[visto]** Mudar o status para Aprovado na lista e reabrir: "valores congelados", campos desligados, "Duplicar para editar".
6. **[visto]** Duplicar: abre "Suporte (cópia)" como Rascunho.
7. **[visto 30/12]** Excluir na lista → Excluir orçamento: some da lista, aparece "Orçamento X excluído." com Desfazer; recarregar mantém excluído.
7. **[visto]** Tempo `abc`: Salvar recusa com "Não entendi o tempo de impressão de um item."
8. **[código]** Apagar em Config a impressora ou o canal usado: o rascunho mostra "removida: escolha outra", sem trocar sozinho.
9. **[código]** Dois itens: os avisos dizem de qual item são.

## O que engana
- Só **Rascunho** é editável. "Enviar WhatsApp" muda sozinho para Enviado e congela; gerar só o PDF não muda o status.
- Orçamento novo começa com a impressora e o canal do último salvo: conferir o canal antes de comparar preço.
- Congelado mostra os valores gravados: mudar custos na Config não deve mexer nele.
- O preço sobe com animação de 320 ms: esperar antes de ler.
- "Sem mão de obra" é aviso, não erro. "Sem rolo no estoque" também.
- Offline, WhatsApp vai só com texto; PDF fica desligado.
- Orçamento sem imagem sai sempre no estilo Placa.
- No celular, a barra fixa do preço some quando a placa completa está na tela.
