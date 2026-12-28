# PrintHub

App pessoal de orçamento de impressão 3D, estoque de filamento e monitoramento das impressoras. Visão geral e pastas: `README.md`. Produto e usuário: `PRODUCT.md`.

## Comandos (os mesmos do CI, `.github/workflows/ci.yml`)
- App: `cd app` → `npm run lint`, `npm test`, `npm run build`
- Agente: `cd agent` → `npm run lint`, `npm test`, `npx tsc --noEmit`, `npm run build`
- Nuvem: `deno test cloud/supabase/functions/_shared cloud/scripts` e `deno check` nas funções `market-search` e `ai-action`
- Durante o trabalho, rodar só o Vitest do arquivo mexido (`npx vitest run <caminho>`); antes de dizer pronto, lint + testes + build da pasta alterada.

## Regras do projeto
- Interface toda em pt-BR: valores em R$, pesos em g, tempos no formato `4h20`. Uso principal no celular (largura de 360 px).
- Tela nova ou redesenho: seguir `DESIGN.md`; revisar com a skill `critica-ui`.
- Precisa funcionar offline (IndexedDB/Dexie) e sincronizar com o Supabase depois; nada de CDN obrigatória.
- Orçamento enviado fica congelado; mudar exige "Duplicar".
- `shared/` é usado pelo app, pelo agente e pela nuvem: mudou lá, testar os três.
- Release: seguir `docs/release-checklist.md` (a versão muda em 5 lugares, inclusive `build.gradle` e `Cargo.lock`).
- Credenciais: usar `app/.env.example` e `agent/agent.example.json`.
- Git aqui: trabalho em branch própria + PR no GitHub (como os PRs #44 a #46), sempre com pedido explícito. Vale no lugar da regra global de merge no `main` local.

## Estado e memória
- Nota do projeto: Obsidian `Claude-Memory/Projects/printhub.md` (ideias, decisões, próximos passos). Ler antes de começar algo novo.
- Painel: id `printhub` em `Documentos\Geral\painel\projetos.json`.
