# Publicar o PrintHub na Google Play e na App Store

Checklist do que o app já tem e do que falta. Passos marcados **(você)** precisam da sua conta,
pagamento ou aceite de termos.

## Google Play

| Exigência | Situação |
| --- | --- |
| Target SDK 36 (obrigatório desde 31/08/2026) | Pronto (`app/android/variables.gradle`) |
| Pacote `.aab` assinado | Pronto no workflow de release, quando os secrets da chave de upload existirem |
| Exclusão de conta dentro do app | Pronto (Configurações → Conta e privacidade) |
| Exclusão de conta por página na web | Pronto em `docs/privacidade.md`, falta pôr o e-mail de contato |
| Política de privacidade com URL pública | `docs/privacidade.md` (URL do GitHub depois do merge na main) |
| Formulário de segurança dos dados | Respostas abaixo, preencher no Play Console **(você)** |
| Classificação de conteúdo (IARC) | Questionário no Play Console **(você)**; app de produtividade, sem conteúdo sensível → Livre |
| Conta de desenvolvedor (taxa única de US$ 25) | **(você)** |
| Teste fechado com 12 testadores por 14 dias seguidos | Obrigatório para conta pessoal nova antes de liberar a produção **(você)** |
| Ícone 512×512, imagem de destaque 1024×500, 2+ prints de celular | A preparar |

### Chave de upload (você)

1. No PC: `keytool -genkeypair -v -keystore printhub-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`
2. Guarde o `.jks` e as senhas fora do repositório (gerenciador de senhas).
3. No GitHub → Settings → Secrets → Actions, crie:
   `ANDROID_UPLOAD_KEYSTORE_BASE64` (o `.jks` em base64), `ANDROID_UPLOAD_STORE_PASSWORD`,
   `ANDROID_UPLOAD_KEY_ALIAS` (`upload`) e `ANDROID_UPLOAD_KEY_PASSWORD`.
4. Ative a "Assinatura de apps do Google Play" ao criar o app. Se a chave de upload vazar ou sumir, o Google troca.

### Formulário de segurança dos dados (respostas sugeridas)

- Coleta dados: **Sim**. Compartilha com terceiros: **Não** (Supabase e ntfy são prestadores de serviço).
- Criptografia em trânsito: **Sim**. Pedido de exclusão: **Sim** (no app e por e-mail).
- Tipos coletados:
  - Informações pessoais → E-mail e Nome (conta Google): funcionalidade do app, gerenciamento de conta. Obrigatório.
  - Arquivos e documentos (PDFs, 3MF, G-code): funcionalidade do app. Opcional.
  - Fotos (câmera da impressora): funcionalidade do app. Opcional.
  - Outro conteúdo gerado pelo usuário (orçamentos, clientes, relatos de problema): funcionalidade do app. Opcional.
  - Informações e desempenho do app → Registros de falhas e Diagnóstico (só no relato de problema): análise. Opcional.
- Sem publicidade, sem ID de publicidade, sem localização.

## App Store (iPhone)

| Exigência | Situação |
| --- | --- |
| Projeto iOS do Capacitor (`app/ios`) | Falta criar (`npx cap add ios`) |
| Build sem Mac | Runner `macos-latest` do GitHub Actions com certificado e perfil nos secrets |
| Entrar com a Apple (diretriz 4.8: obrigatório quando há login do Google) | Falta: botão no app + provedor Apple no Supabase |
| Exclusão de conta dentro do app (diretriz 5.1.1(v)) | Pronto (mesma tela do Android) |
| Política de privacidade e "rótulos de privacidade" no App Store Connect | Política pronta; rótulos com as mesmas respostas da Play **(você)** |
| Apple Developer Program (US$ 99 por ano) | **(você)** |
| Deep link do login (`com.pietro.printhub://login-callback`) no `Info.plist` | Falta, junto com o projeto iOS |

## Supabase em produção (você, no painel)

- Authentication → Providers → Email: confirmação de e-mail ligada, senha mínima 8, proteção contra senha vazada ligada.
- Authentication → Rate limits: manter os padrões.
- Publicar as funções `feedback`, `delete-account` e `market-search` e rodar `supabase db push`.
- Acompanhar o uso do Storage e do banco: com cadastro aberto, qualquer pessoa pode criar conta e subir arquivos.
