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
