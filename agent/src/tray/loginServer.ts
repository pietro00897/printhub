import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface LoginRequest {
  method: string
  /** Caminho + query, como em `req.url`. */
  url: string
  host?: string
  body?: string
}

export interface LoginResponse {
  status: number
  body: string
  /** Verdadeiro quando o login deu certo (o servidor pode fechar). */
  success?: boolean
}

export interface LoginHandlerDeps {
  token: string
  login(email: string, password: string): Promise<void>
  /** `host:porta` esperado no cabeçalho Host (protege contra DNS rebinding). */
  host?: string
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function loginPage(token: string, error?: string): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>PrintHub Agente</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:360px;margin:15vh auto;padding:0 16px}
input,button{display:block;width:100%;box-sizing:border-box;padding:10px;margin:8px 0;font-size:16px}
.erro{color:#b00020}</style></head><body>
<h1>PrintHub Agente</h1>
<p>Entre com a mesma conta do app.</p>
${error ? `<p class="erro">${esc(error)}</p>` : ''}
<form method="post" action="/login?t=${encodeURIComponent(token)}">
<input name="email" type="email" placeholder="E-mail" autocomplete="username" required>
<input name="password" type="password" placeholder="Senha" autocomplete="current-password" required>
<button type="submit">Entrar</button>
</form></body></html>`
}

function donePage(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>PrintHub Agente</title></head>
<body style="font-family:system-ui,sans-serif;max-width:360px;margin:15vh auto;padding:0 16px">
<h1>Pronto!</h1><p>O agente está logado. Você já pode fechar esta janela.</p></body></html>`
}

/** Lógica pura do servidor de login: sem rede, recebe a requisição e devolve a resposta. */
export function createLoginHandler(deps: LoginHandlerDeps): (req: LoginRequest) => Promise<LoginResponse> {
  return async (req) => {
    if (deps.host && req.host !== deps.host) return { status: 403, body: 'Host inválido.' }
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.searchParams.get('t') !== deps.token) return { status: 403, body: 'Link inválido.' }

    if (req.method === 'GET' && url.pathname === '/') return { status: 200, body: loginPage(deps.token) }

    if (req.method === 'POST' && url.pathname === '/login') {
      const form = new URLSearchParams(req.body ?? '')
      const email = (form.get('email') ?? '').trim()
      const password = form.get('password') ?? ''
      if (email === '' || password === '') {
        return { status: 400, body: loginPage(deps.token, 'Informe o e-mail e a senha.') }
      }
      try {
        await deps.login(email, password)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        return { status: 401, body: loginPage(deps.token, `Não foi possível entrar: ${msg}`) }
      }
      return { status: 200, body: donePage(), success: true }
    }
    return { status: 404, body: 'Não encontrado.' }
  }
}

export interface LoginServer {
  /** URL (com token) para abrir no navegador. */
  url: string
  /** Resolve quando o login deu certo; rejeita se o servidor for fechado antes. */
  done: Promise<void>
  close(): Promise<void>
}

const MAX_BODY = 16 * 1024

export async function startLoginServer(
  login: (email: string, password: string) => Promise<void>,
  token: string = randomBytes(16).toString('hex'),
): Promise<LoginServer> {
  let handle: ((req: LoginRequest) => Promise<LoginResponse>) | null = null
  let resolveDone!: () => void
  let rejectDone!: (e: Error) => void
  const done = new Promise<void>((res, rej) => {
    resolveDone = res
    rejectDone = rej
  })
  done.catch(() => {})
  let closed = false

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) req.destroy()
      else chunks.push(c)
    })
    req.on('end', () => {
      void (async () => {
        const r = await handle!({
          method: req.method ?? 'GET',
          url: req.url ?? '/',
          host: req.headers.host,
          body: Buffer.concat(chunks).toString('utf8'),
        })
        res.writeHead(r.status, {
          'content-type': r.status === 200 || r.status === 400 || r.status === 401 ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        })
        res.end(r.body, () => {
          if (r.success) resolveDone()
        })
      })()
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = (server.address() as AddressInfo).port
  handle = createLoginHandler({ token, login, host: `127.0.0.1:${port}` })

  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    rejectDone(new Error('Servidor de login fechado.'))
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  return { url: `http://127.0.0.1:${port}/?t=${token}`, done, close }
}
