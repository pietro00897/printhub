# Configuração do PrintHub

## 1. Supabase (uma vez)
1. Crie um projeto gratuito em https://supabase.com (região São Paulo).
2. Em **Authentication → Sign In / Providers**, deixe **Allow new users to sign up** ligado (qualquer pessoa pode criar conta).
   Em **Email**, deixe **Confirm email** ligado: a conta só entra depois do link de confirmação.
3. Em **Authentication → URL Configuration**, adicione em **Redirect URLs**:
   - `com.pietro.printhub://login-callback` (volta do login no app do Windows e do Android)
   - `https://pietro00897.github.io/printhub/**` (site instalável, passo 4.1)
   - o endereço onde você roda a versão web local, se tiver (ex.: `http://localhost:5173`).
   Em **Site URL**, use `https://pietro00897.github.io/printhub/app/` (é para onde vai o link de confirmação de e-mail).
4. Em **Project Settings → API**, copie a **Project URL** e a chave **anon/publishable**.
5. Na raiz do repositório (o `npx supabase db push` pede a senha do banco definida ao criar o projeto):
   ```bash
   cd cloud
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push
   ```

### Login com Google
1. No [Google Cloud Console](https://console.cloud.google.com/), crie (ou escolha) um projeto e configure a
   **Tela de consentimento OAuth** como **Externo**, com o nome do app e um e-mail de suporte.
2. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**, escolha **Aplicativo da Web**.
   Em **URIs de redirecionamento autorizados**, cole a **Callback URL** que o Supabase mostra em
   **Authentication → Sign In / Providers → Google** (algo como `https://SEU-PROJETO.supabase.co/auth/v1/callback`).
3. Copie o **ID do cliente** e a **Chave secreta** para o provedor **Google** no Supabase e ligue o provedor.
4. Enquanto a tela de consentimento estiver em **Teste**, só os e-mails cadastrados como testadores conseguem entrar.
   Publique o app no Google Cloud para abrir para todo mundo. O Google pede a página inicial e a política
   de privacidade: `https://pietro00897.github.io/printhub/` e `https://pietro00897.github.io/printhub/privacidade.html`,
   e o domínio autorizado `pietro00897.github.io`.

O app abre o login do Google no navegador do sistema e volta pelo link `com.pietro.printhub://login-callback`.
Quem entra pelo Google e quer usar o agente define uma senha no app em **Config → Trocar senha**.

### Reportar problema (aviso pelo ntfy)
O botão **Reportar problema** grava o relato na tabela `feedback` (só leitura pelo painel do Supabase) e avisa pelo ntfy.
1. Escolha um tópico difícil de adivinhar (ex.: gere um em Config → Notificações → Gerar tópico) e inscreva-se nele no app ntfy.
2. Na pasta `cloud`:
   ```bash
   npx supabase secrets set FEEDBACK_NTFY_TOPIC=SEU_TOPICO
   # opcionais: FEEDBACK_NTFY_SERVER=https://seu-servidor-ntfy  FEEDBACK_NTFY_TOKEN=token-de-acesso
   npx supabase functions deploy feedback
   ```
Sem `FEEDBACK_NTFY_TOPIC`, os relatos são gravados do mesmo jeito, só sem aviso.

## 2. App
Crie `app/.env.local` a partir de `app/.env.example`, com a URL e a chave do passo 1.4.

## 3. Mercado Livre (pesquisa de preço)
1. Crie um app em https://developers.mercadolivre.com.br/devcenter (qualquer URL de redirect serve, ex. `https://localhost`).
2. Copie o **Client ID** e o **Client Secret**.
3. Na pasta `cloud`:
   ```bash
   npx supabase secrets set ML_CLIENT_ID=SEU_ID ML_CLIENT_SECRET=SEU_SECRET
   npx supabase functions deploy market-search
   ```

## 4. GitHub Actions (builds de release)
```bash
gh secret set VITE_SUPABASE_URL
gh secret set VITE_SUPABASE_ANON_KEY
```

### 4.1 Site instalável (GitHub Pages, grátis)
O workflow `pages.yml` publica em `https://pietro00897.github.io/printhub/` a cada push na `main`:
a página de apresentação (`site/`), o app em `/printhub/app/` (instalável como app no celular e no PC,
abre sem internet) e a política de privacidade em `/printhub/privacidade.html`.
1. **Settings → Pages → Build and deployment → Source: GitHub Actions** (uma vez).
2. Usa os mesmos secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do passo 4.
3. Pix de apoio: a chave aleatória já está no `pages.yml`. Para trocar, em **Settings → Secrets and variables → Actions → Variables**,
   crie `PIX_KEY` com outra chave aleatória. `PIX_NAME` e `PIX_CITY` são opcionais (o padrão é "PrintHub" e "BRASIL", sem dado pessoal).
   Sem chave, o lembrete e a seção de apoio não aparecem. O lembrete aparece só no site, a cada 5 orçamentos
   diferentes enviados, e tem "Não mostrar mais".
4. Para testar a montagem na sua máquina: `cd app && npm run build -- --base=./ && cd .. && node site/build.mjs app/dist _site`.

### 4.2 Manter o Supabase ativo
O plano grátis pausa o projeto depois de 7 dias sem uso. O workflow `supabase-ativo.yml` faz uma consulta leve
a cada 3 dias com a chave pública (sem ler dado nenhum). O GitHub desliga agendamentos de repositório sem commits
por 60 dias: se isso acontecer, é só reativar em **Actions → Manter o Supabase ativo → Enable workflow**.

## 5. Agente (Fase 1c)

1. Aplique a migration nova: `supabase db push` (cria `agents`, `jobs`, `claim_job` e o bucket `job-files`).
2. Baixe os artefatos `printhub-agent-windows` e `printhub-agent-pi` do workflow **Release** (eles saem na próxima tag).
3. **Em cada computador com agente:** descompacte o `.zip` em `C:\PrintHub\agente`, rode `PrintHub Agente.cmd` uma vez e edite o `agent.json` criado
   (nome, `locationId`, URL/anon key do Supabase e caminhos do OrcaSlicer e do Orca-Flashforge). Rode de novo, faça o login na página que abre e marque "Iniciar com o Windows" no menu da bandeja.
4. **Perfis:** no OrcaSlicer e no Orca-Flashforge, exporte os perfis de impressora, processo e filamento (JSON) para `profilesDir/machine`, `profilesDir/process` e `profilesDir/filament`.
   Os nomes aparecem no app em Config → Agentes e nos padrões de cada impressora.
5. **Raspberry Pi:** veja `agent/README.md` (`install-pi.sh`, depois o comando `--login` que ele mostra). O Pi atende as pesquisas de mercado.
   Para fatiar no Pi, instale o OrcaSlicer ARM64 da comunidade e configure em `/etc/printhub-agent.json`.

## 6. Impressoras (Fase 3)

1. `supabase db push` (cria `printer_status`, `print_history`, o bucket `cams` e as permissões do canal ao vivo).
2. No agente de cada local, configure o bloco `printers` (veja `agent/README.md`, seção "Impressoras") e reinicie o agente.
3. No app, a aba **Impressoras** mostra o status em até 10 s. Na mesma rede, a câmera abre ao vivo. Fora de casa, ela usa fotos a cada 2 s.

## 7. IA e notificações (Fase 4)

1. `supabase db push` (cria `ai_alerts` e as colunas de IA em `printer_status`).
2. Em uma implantação futura autorizada, na pasta `cloud`, a rota de distribuição validada para coleta é `npx supabase@2.121.0 functions deploy ai-action --use-api --no-verify-jwt` (é a URL que os botões do ntfy chamam). O projeto e as credenciais reais são exclusivos desse procedimento de implantação, nunca de testes.
3. Em cada agente com impressora: `--download-model` (veja `agent/README.md`, "IA de falhas") e reinicie.
4. No celular, instale o app **ntfy** (Play Store/F-Droid). No PrintHub, em Config → Notificações, toque em "Gerar tópico" e depois em "Abrir no ntfy" para se inscrever. Use "Enviar teste" para conferir.
5. Em Config → Impressoras, ajuste a IA de cada impressora (sensibilidade e "Pausar sozinho após").

### Verificação local do pacote de IA (sem implantação)

A política canônica fica em `cloud/supabase/functions/_shared/ai/policy.ts`; `shared/aiPolicy.ts` apenas a reexporta para o agente e o app. Não criar uma segunda definição. A Edge Function usa o import local, dentro de `cloud`, para não gerar nomes `../shared/...` rejeitados pela rota API da CLI 2.121.0. Nenhuma atualização de CLI ou Docker é necessária para essa correção.

Na raiz do repositório, em PowerShell:

```powershell
$graph = Join-Path $env:TEMP 'printhub-ai-action-graph.json'
deno info --json --no-remote --no-npm --no-config --no-lock cloud/supabase/functions/ai-action/index.ts > $graph
deno run --no-remote --no-npm --no-prompt --deny-net --deny-write --deny-env --deny-run --deny-ffi --allow-read cloud/scripts/check-ai-package.ts $graph
```

O gate exige a política no grafo e verifica caminhos locais e realpaths dentro de `cloud`. Não executa código da função nem comandos de deploy; `--no-remote --no-npm` evita consultas a registros na geração desse grafo local. A resolução das dependências remotas é verificada separadamente por `deno check` no job cloud. O CI também executa os testes de consistência da política e do gate.

A coleta com a CLI 2.121.0 foi verificada em árvore sintética com token/projeto fictícios e barreira HTTP/HTTPS que nunca encaminha. O bloqueio deliberado de rede depois da coleta não comprova implantação. Nenhum teste deve reutilizar projeto vinculado, configuração ou credenciais reais. O merge do código não autoriza deploy nem atualização de agentes; agentes antigos exigem atualização futura separadamente autorizada.
