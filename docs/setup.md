# Configuração do PrintHub

## 1. Supabase (uma vez)
1. Crie um projeto gratuito em https://supabase.com (região São Paulo).
2. Em **Authentication → Users → Add user**, crie seu usuário com e-mail e senha.
3. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up** (só você usa o app).
4. Em **Project Settings → API**, copie a **Project URL** e a chave **anon/publishable**.
5. Na raiz do repositório (o `npx supabase db push` pede a senha do banco definida ao criar o projeto):
   ```bash
   cd cloud
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push
   ```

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

## 5. Agente (Fase 1c)

1. Aplique a migration nova: `supabase db push` (cria `agents`, `jobs`, `claim_job` e o bucket `job-files`).
2. Baixe os artefatos `printhub-agent-windows` e `printhub-agent-pi` do workflow **Release** (eles saem na próxima tag).
3. **PC (Casa A) e notebook (Casa B):** descompacte o `.zip` em `C:\PrintHub\agente`, rode `PrintHub Agente.cmd` uma vez e edite o `agent.json` criado
   (nome, `locationId`, URL/anon key do Supabase e caminhos do OrcaSlicer e do Orca-Flashforge). Rode de novo, faça o login na página que abre e marque "Iniciar com o Windows" no menu da bandeja.
4. **Perfis:** no OrcaSlicer e no Orca-Flashforge, exporte os perfis de impressora, processo e filamento (JSON) para `profilesDir/machine`, `profilesDir/process` e `profilesDir/filament`.
   Os nomes aparecem no app em Config → Agentes e nos padrões de cada impressora.
5. **Raspberry Pi:** veja `agent/README.md` (`install-pi.sh`, depois o comando `--login` que ele mostra). O Pi atende as pesquisas de mercado.
   Para fatiar no Pi, instale o OrcaSlicer ARM64 da comunidade e configure em `/etc/printhub-agent.json`.

## 6. Impressoras (Fase 3)

1. `supabase db push` (cria `printer_status`, `print_history`, o bucket `cams` e as permissões do canal ao vivo).
2. No agente de cada casa, configure o bloco `printers` (veja `agent/README.md`, seção "Impressoras") e reinicie o agente.
3. No app, a aba **Impressoras** mostra o status em até 10 s. Na mesma rede, a câmera abre ao vivo. Fora de casa, ela usa fotos a cada 2 s.

## 7. IA e notificações (Fase 4)

1. `supabase db push` (cria `ai_alerts` e as colunas de IA em `printer_status`).
2. `supabase functions deploy ai-action --no-verify-jwt` (é a URL que os botões do ntfy chamam).
3. Em cada agente com impressora: `--download-model` (veja `agent/README.md`, "IA de falhas") e reinicie.
4. No celular, instale o app **ntfy** (Play Store/F-Droid). No PrintHub, em Config → Notificações, toque em "Gerar tópico" e depois em "Abrir no ntfy" para se inscrever. Use "Enviar teste" para conferir.
5. Em Config → Impressoras, ajuste a IA de cada impressora (sensibilidade e "Pausar sozinho após").
