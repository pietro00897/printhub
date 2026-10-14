# Checklist de release

1. `cd app && npm test && npm run lint` sem falhas.
2. Atualize a versão em `app/package.json` e `app/src-tauri/tauri.conf.json`.
3. `git tag vX.Y.Z && git push --tags` e aguarde o workflow **Release**.
4. Baixe os artefatos `printhub-windows` e `printhub-android` da execução.
5. PC: instale o `.exe`, faça login, escolha um `.gcode` real e confira o preço.
6. Celular: instale o `.apk`, faça login e confira que o orçamento do passo 5 aparece.
7. No celular: "Comparar" → "Enviar WhatsApp". A mensagem chega com o link, e o PDF abre sem login.
8. Modo avião no celular: gere um orçamento e envie pelo WhatsApp (só texto). Desligue o modo avião e confira que ele aparece no PC.
9. Critério de pronto: do celular, escolher arquivo → preço → comparar → WhatsApp em menos de 1 minuto.

## Fase 1b — Projetos e visualizador 3D

10. No PC, num orçamento, mude o status para **Aprovado** → "Criar projeto". O projeto abre com uma peça igual ao orçamento.
11. Em "Adicionar peça", use "Preencher com arquivo fatiado" com um `.gcode` real. Horas e gramas aparecem, e o custo total e o lucro mudam.
12. Anexe um STL, um 3MF, um OBJ e um G-code. Abra cada um no visualizador: o modelo fica sobre a mesa, "Girar 90°" funciona e o G-code tem o slider de camadas. Depois de abrir, a miniatura aparece no cartão.
13. No celular, abra o mesmo projeto, use "Tirar foto" e veja a foto na lista. Os arquivos do PC aparecem como "Em outro aparelho".
14. No PC, depois do sync, a miniatura da foto aparece como "Em outro aparelho".
15. Marque uma peça como "Falhou" → "+1 reimpressão": o custo sobe.
16. Mude o status até **Entregue**: o aviso de congelado aparece, e mudar o preço de um filamento não altera o projeto.
17. "Salvar cópia" de um arquivo: no PC baixa, e no Android abre o compartilhamento.

## Fase 2 — Estoque

18. Em Config, defina "Este aparelho fica em": Casa A no PC e Casa B no celular.
19. No PC, em Estoque → Novo rolo, cadastre 3 rolos de um filamento na Casa A (Quantidade 3). Os códigos saem R-001 a R-003.
20. No celular, abra um desses rolos e use Pesar com o peso bruto da balança. Depois do sync, o restante aparece atualizado no PC.
21. Num projeto, marque uma peça como Impressa → Descontar. O rolo sugerido é o do local do aparelho, e o restante cai. Desmarque e use Estornar: o restante volta.
22. Mova um rolo para Em trânsito e depois para a Casa B. O histórico do rolo mostra os dois movimentos.
23. Modo avião nos dois aparelhos: consuma do mesmo rolo em cada um, religue e sincronize. O restante desconta os dois consumos.
24. No orçamento, use mais gramas do que há em estoque: aparece "estoque insuficiente".
