# Impressoras, agente e IA de falhas

Código: `printers/`, `agents/`. O agente fica em `agent/` e a fila de trabalhos no Supabase.

## O que existe e como chegar
- **Lista** (`#/impressoras`): estado, progresso, foto e alerta. "Adicionar ou editar impressoras" leva à Config.
- **Baixa de impressões terminadas** (topo da lista): Descontar ou Pular. O número no menu conta baixas e alertas pendentes.
- **Impressora** (`#/impressora/:id`): câmera, controles (pausar, retomar, cancelar, temperatura, luz, eixos), rolos carregados, alertas da IA e histórico.
- **Rolos carregados**: marcar qual rolo está em cada bico ou slot.
- **Alerta da IA**: "Pausar agora", "Está tudo bem" e contagem para a pausa automática.

## Como testar
1. **[visto]** Offline, a lista e a tela da impressora abrem com "Sem internet: o estado aparece quando a conexão voltar."
2. **[visto]** Sem dados: "Nenhum rolo marcado", "Nenhum alerta.", "Nenhuma impressão registrada."
3. **[código]** Marcar rolo no bico, trocar e remover: funciona sem agente, com rolo ativo no estoque.
4. **[código]** "Editar custos e nome" abre a Config já na impressora certa.
5. Controles, câmera, baixa e alertas: usar os testes de `printers/*.test.tsx` e do agente (`cd agent && npm test`). Na resposta, escrever "não verificado ao vivo".

## O que engana
- **Nunca acionar pausar, cancelar, temperatura, eixos ou "Imprimir em…" numa impressora real sem pedido do Pedro.** O comando é físico.
- A Flashforge AD5X pode estar em modo só leitura: controle ausente não é bug.
- Estado velho aparece como offline mesmo com a impressora ligada.
- A câmera cai para a última foto salva quando fica 15 s sem imagem.
- Impressão cancelada gera baixa com gramas estimadas e não muda o status da peça.
- Repetir a baixa da mesma impressão não deve duplicar o desconto.
