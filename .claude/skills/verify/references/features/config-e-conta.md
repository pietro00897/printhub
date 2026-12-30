# Config, conta, sincronização e rascunhos

Código: `settings/`, `app/LoginScreen.tsx`, `app/SyncProvider.tsx`, `draft/`, `feedback/`, `db/accountGuard.ts`.

## O que existe e como chegar
Tudo em `#/config`, nesta ordem: Custos, Orçamento em PDF (nome, contato, estilo), Orçamentos antigos (apagar sozinho: Nunca/60/90/180 dias/1 ano; padrão Nunca), Locais, Agentes (com as pastas dos fatiados), Impressoras, Notificações, Canais de venda, Trocar senha, Conta e privacidade (excluir conta), Sair.

- **Links diretos**: `#/config?secao=impressoras`, `#/config?impressora=<id>`, `#/config?senha=nova`.
- **Login**: e-mail e senha, Google, Apple (só no iPhone; não aparece na web), criar conta, reenviar confirmação, esqueci a senha.
- **Reportar problema**: rodapé do menu no PC, topo da tela no celular.

## Como testar
1. **[visto]** `#/config` abre offline com todas as seções; Agentes avisa que precisa de internet.
2. **[visto]** Digitar no orçamento, recarregar e entrar de novo: aparece "Rascunho recuperado" com o texto.
3. **[visto]** "Descartar" na faixa: o campo volta ao valor original e a faixa some.
4. **[visto]** Mudar a margem padrão e salvar: "Custos salvos."; os orçamentos salvos não mudam de preço na lista. **[código]** Um orçamento novo usa a margem nova.
5. **[código]** Apagar um campo de custo e salvar: o campo fica marcado e não diz "Custos salvos."
6. **[código]** Adicionar e remover impressora ou canal: remover pede confirmação.
7. **[código]** Trocar senha: exige 8 caracteres e as duas iguais.
8. **[código]** Offline, "Reportar problema" guarda a mensagem e envia quando a internet volta.
9. **[código]** Sair com alteração não enviada: avisa e oferece "Enviar agora e sair".

## O que engana
- **Excluir conta apaga tudo na nuvem e não tem volta.** Nunca testar com conta real.
- **Entrar com outra conta apaga os dados locais da anterior.** É proposital.
- Cada formulário tem o seu botão Salvar. O estilo do PDF e "Apagar sozinho" são exceção: gravam ao escolher.
- "Agente e IA (opcional)" vem fechado quando a conta não tem agente.
- Senha não vira rascunho. Se aparecer em `localStorage`, é falha de segurança.
- Rascunhos ficam em `localStorage`, chaves `printhub:draft:*`; os dados, no IndexedDB `printhub`.
