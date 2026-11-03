# Checklist de release

1. `cd app && npm test && npm run lint` sem falhas.
2. Atualize a versão em `app/package.json` (e `package-lock.json`), `app/src-tauri/tauri.conf.json`, `Cargo.toml` e `Cargo.lock`, `app/android/app/build.gradle` (`versionName` e `versionCode` + 1) e `agent/package.json` (e `package-lock.json`).
3. Escreva as notas em `docs/releases/vX.Y.Z.md` (português, pelo que muda para quem usa). Depois do merge, `git tag vX.Y.Z <commit do merge> && git push origin vX.Y.Z` e aguarde o workflow **Release**: ele publica a Release do GitHub com os instaladores e o agente.
4. Baixe os instaladores da página da Release.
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

## Fase 1c — Agente

25. Config → Agentes mostra o PC, o notebook e o Pi online, com as capacidades e os perfis.
26. No celular, escolha um `.stl` num orçamento com a AD5X → Fatiar. Em menos de 2 min o PC devolve horas e gramas (log do agente: Orca-Flashforge). Repita com a Neptune: sai pelo OrcaSlicer.
27. "Baixar G-code" abre o arquivo fatiado. Na peça do projeto, "Anexar G-code ao projeto" coloca o arquivo na galeria.
28. Comparar o preço mostra Mercado Livre, Shopee e Amazon. Pause todos os agentes: a Amazon vira só o link "Ver na Amazon".
29. Durante um fatiamento, feche o agente pela bandeja. Em até 3 min o job volta para a fila e termina quando o agente voltar.
30. No Pi (headless), `systemctl status printhub-agent` fica ativo e ele atende as pesquisas de mercado.

## Fase 3 — Impressoras

31. Fora de casa (4G), abra Impressoras: as duas aparecem com status e foto. No detalhe, a foto atualiza a cada ~2 s.
32. Em casa (mesma Wi-Fi), o detalhe mostra "Ao vivo (rede local)" com o vídeo da Neptune e da AD5X.
33. Pause e retome uma impressão na AD5X (driver Flashforge) e na Neptune (Moonraker).
34. Fatie um STL de 2 cores no agente → "Imprimir em AD5X" com os slots 1 e 3 → a impressão começa e a peça vira "Imprimindo".
35. Ao terminar, o banner pergunta e desconta as gramas do rolo da casa da impressora.
36. Mover eixos fica bloqueado durante a impressão, e temperatura fora do limite é recusada pelo agente.

## Fase 4 — IA de monitoramento

37. Em Config → Notificações, use "Enviar teste": a notificação chega no ntfy.
38. Durante uma impressão real, o detalhe da impressora mostra "IA: observando" com o score mudando.
39. Simule uma falha (um emaranhado de filamento na frente da câmera). A notificação chega com a foto, e "Pausar agora" no ntfy pausa a impressora.
40. Repita e toque em "Está tudo bem": ela não volta a avisar a cada foto.
41. Em ambiente de teste isolado, use mocks e relógio virtual para confirmar: sem resposta, com permissão explícita vigente, alerta válido e confirmação remota disponível, a pausa é solicitada depois do prazo. Desligar a confirmação remota deve impedir nova pausa automática e manter os avisos possíveis; não esperar pausa offline baseada apenas no cache.
42. Antes de uma futura implantação, confirme que aplicativo e todos os agentes foram atualizados juntos. O aplicativo novo não corrige agentes antigos. Salvar offline ainda depende de sincronização; a revogação é efetiva no agente ao aplicar a consulta atual. Nenhum checklist autoriza teste físico ou atualização dos agentes sem planejamento próprio.
