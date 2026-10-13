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
