/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  /** Chave Pix para o lembrete de apoio na versão web. Vazia: o lembrete não aparece. */
  readonly VITE_PIX_KEY?: string
  /** Nome e cidade que vão dentro do código Pix (opcionais; o padrão é neutro). */
  readonly VITE_PIX_NAME?: string
  readonly VITE_PIX_CITY?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Versão do app (package.json), definida no vite.config.ts. */
declare const __APP_VERSION__: string
