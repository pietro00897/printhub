---
name: verify
description: Sobe o app do PrintHub e confere no navegador que a mudança funciona de verdade (além de lint/teste/build). Use só quando a mudança afeta a tela ou o uso do app, ou quando pedirem "verifica", "testa no app", "mostra funcionando".
---

# Verificar o PrintHub

Objetivo: provar com evidência (print ou texto da página) que a mudança funciona no app rodando.

Antes de abrir o app, ler `references/features/README.md` (mapa de telas, como entrar sem conta) e só o arquivo da área que a mudança afeta.

1. Lint, testes e build da pasta alterada (comandos no CLAUDE.md): só os que ainda não passaram depois da última edição.
2. Subir o app web: `preview_start` com a config `printhub-app` de `.claude/launch.json` (`npm run dev` em `app/`, Vite na porta 5173). Se o arquivo não existir, criar com essa config. Sem conta de teste, usar a porta 5199 e o modo offline descritos no mapa: a 5173 pode ter dados locais do Pedro.
3. Abrir a tela que a mudança afeta, primeiro no tema escuro, e fazer os passos de "Como testar" da área no mapa. Conferir "O que engana" antes de chamar algo de bug.
4. Ler `read_console_messages` (só erros) e `read_page`/print da tela.
5. Responder com: o que foi feito na tela, o que apareceu (print ou trecho), erros de console. Falhou? Dizer onde e não declarar pronto.
6. Se a mudança criou ou alterou tela, rota ou regra, atualizar o arquivo da área no mapa.

Fora do escopo: impressoras reais, OrcaSlicer e Tauri/Android. Se a mudança depende deles, dizer que não foi verificado ao vivo.

## Barra de prova

- Print de "a tela abriu" não é prova. Fazer o caminho real do usuário (cliques, teclas, menus) até o resultado da mudança e mostrar o gatilho e o estado final.
- Passar pelos casos que a mudança pode afetar: sucesso, cancelar, erro, vazio e persistência (recarregar a página e ver se ficou).
- Conferir o efeito além dos pixels: texto ou atributo da página (`read_page`), chamada de rede (`read_network_requests`), arquivo ou banco gravado.
- Esperar o estado final com `wait` + `until_text`, não com pausa fixa. Algo sumido logo após carregar pode ser animação: esperar antes de chamar de bug.
- Caso que não deu para testar entra na resposta como "não verificado".

## Fora da pasta do projeto

`preview_start` só acha o `.claude/launch.json` da pasta onde a sessão foi aberta. Em outra sessão: subir o mesmo comando no Bash em segundo plano, abrir a URL com `navigate` e parar o processo no fim.
