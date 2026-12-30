# Clientes

Código: `clients/ClientsScreen.tsx`, `clients/ClientDialog.tsx`, `clients/PasteDialog.tsx`, regras em `clients/clients.ts`.

## O que existe e como chegar
- **Lista única por prioridade** (`#/clientes`): etapa Orçamento → Fazer → Pronto → Entregue → Pago.
- **Adicionar** pelo campo "Novo cliente"; **Colar lista**, um por linha.
- **Ordem**: arrastar, setas do teclado na alça, ou "Mover para o topo" nos detalhes.
- **Detalhes** (tocar no nome): etapa, pedidos (entregues de total, valor), observações, excluir.
- **Pagos** (recolhido no fim): quem está em Pago sai da lista principal.

## Como testar
1. **[visto]** Lista vazia: mensagem com "Colar lista".
2. **[visto]** Adicionar "João Silva" e depois "joao  silva": não cria outro e oferece "Abrir João Silva".
3. **[visto]** Etapa Pago: some da lista, aparece em "Pagos (1)" e surge "Desfazer". Desfazer devolve à etapa anterior.
4. **[visto]** Colar lista com `- Ana`, `1. Bia`, linha vazia, `ana` e um cliente já cadastrado: "2 serão adicionados · 2 repetidos ignorados", e os dois entram no fim.
5. **[código]** Pedido 45 de 100: a linha mostra o resumo. "Tudo entregue" iguala ao total. Entregues acima do total mostra "Passa do total".
6. **[código]** Reordenar e recarregar: a ordem fica.
7. **[código]** Excluir pede confirmação; "Não" mantém o cliente.

## O que engana
- Comparação de nomes ignora maiúsculas, acentos e espaços extras.
- Voltar de Pago pela etapa põe o cliente no **topo**; pelo Desfazer, no lugar de antes.
- Os detalhes gravam a cada alteração. Fechar por X ou Esc também grava: não existe "cancelar".
- O cliente digitado no orçamento é texto solto; não encontrei ligação dele com esta lista.
