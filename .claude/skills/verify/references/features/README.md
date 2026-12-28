# Mapa de features do PrintHub

Feito em 2026-12-28 a partir da `main` do GitHub, commit `3406fad` (app 0.4.4 + mudanças de 28/12).
Clone mais antigo que isso não tem tudo o que está aqui: conferir com `git log -1` antes de chamar uma falta de bug.

Marcas: **[visto]** = exercitado no app rodando em 28/12, offline. **[código]** = lido no código, não exercitado.

## Áreas

| Arquivo | Rotas (`#/...`) | Código em `app/src/` |
|---|---|---|
| [orcamento.md](orcamento.md) | `/`, `/orcamento/:id`, `/orcamentos` | `quote/`, `quotes/`, `calc/`, `share/`, `market/` |
| [arquivos-e-fatiados.md](arquivos-e-fatiados.md) | `/fatiados` e a janela de importar | `parser/`, `sliced/`, `slice/`, `viewer/`, `files/` |
| [clientes.md](clientes.md) | `/clientes` | `clients/` |
| [projetos.md](projetos.md) | `/projetos`, `/projeto/:id` | `projects/`, `project/` |
| [estoque.md](estoque.md) | `/estoque`, `/estoque?aba=catalogo`, `/estoque/lancar`, `/rolo/:id` | `stock/`, `filaments/` |
| [impressoras.md](impressoras.md) | `/impressoras`, `/impressora/:id` | `printers/`, `agents/` |
| [config-e-conta.md](config-e-conta.md) | `/config`, tela de login | `settings/`, `app/`, `sync/`, `draft/`, `feedback/`, `db/`, `legal/` |

`/filamentos` redireciona para `/estoque?aba=catalogo`. Rota desconhecida volta para `/`.

## Ordem de varredura

1. A área da mudança, inteira.
2. As vizinhas que usam o mesmo dado:
   - `calc/` ou custos em Config → orçamento e projetos.
   - `stock/` → aviso de rolo no orçamento, desconto na peça do projeto, rolo carregado na impressora.
   - `draft/` → orçamento, peça, rolo, filamento e formulários da Config.
   - `db/` ou `sync/` → abrir todas as telas e recarregar.
3. Varredura completa (antes de release): orçamento → projetos → estoque → clientes → arquivos → impressoras → config.

## Entrar no app sem conta (modo offline)

Tudo fica atrás do login. Para telas que não dependem da nuvem, dá para usar o modo offline do próprio app, com um usuário fictício e os dados de exemplo.

1. Se `app/node_modules` não existir, rodar `npm ci` em `app/`.
2. Subir numa porta só para teste: em `app/`, `npx vite --port 5199 --strictPort`. **Não usar a 5173**: os dados locais são por porta, e entrar com outro usuário apaga os que estavam lá (`db/accountGuard.ts`), inclusive o que não sincronizou.
3. Abrir `http://localhost:5199/` e rodar na página:

```js
localStorage.setItem('printhub:lastUser', JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', email: 'teste@local.test' }))
Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
window.dispatchEvent(new Event('online'))
```

O app abre com "Offline" no rodapé do menu. **Recarregar a página volta ao login**: repetir as duas últimas linhas; os dados continuam lá.

Dados de exemplo: impressora "Bambu Lab A1 Mini (exemplo)", PLA Preto (Genérico) a R$ 100/kg, canais Venda direta, Mercado Livre e Shopee, local "Principal".

Não dá para testar assim: login, sincronização, PDF, fatiados recentes, comparação de mercado, agente, câmera e controles. Precisam de `app/.env.local` e de conta de teste; sem isso, a resposta sai como "não verificado". Não pedir nem usar a conta real do Pedro.

## O que engana em qualquer tela

- `ERR_CONNECTION_REFUSED` no console é esperado sem Supabase. Qualquer outro erro conta.
- No celular (menos de 768 px) o menu mostra nomes curtos: Orçar, Orçados, Máquinas. **Fatiados não aparece** nesse menu. O nome inteiro está no `aria-label`.
- Trocar de aba guarda o que foi digitado, em silêncio. A faixa "Rascunho recuperado" só aparece depois de recarregar ou reabrir. Rascunho vale 7 dias.
- Conferir a 360 px sem rolagem lateral, e primeiro no tema escuro.

## Manter o mapa

Mudou tela, rota ou regra: atualizar o arquivo da área na mesma mudança. Rota nova em `app/src/App.tsx` entra na tabela.
