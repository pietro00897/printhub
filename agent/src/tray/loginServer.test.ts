import { describe, expect, it, vi } from 'vitest'
import { createLoginHandler, startLoginServer } from './loginServer'

const form = (o: Record<string, string>) => new URLSearchParams(o).toString()

describe('createLoginHandler', () => {
  const mk = (login = vi.fn(async () => {})) => ({ login, h: createLoginHandler({ token: 'tok', login, host: '127.0.0.1:9' }) })

  it('GET com token devolve o formulário pt-BR', async () => {
    const r = await mk().h({ method: 'GET', url: '/?t=tok', host: '127.0.0.1:9' })
    expect(r.status).toBe(200)
    expect(r.body).toContain('Entrar')
    expect(r.body).toContain('action="/login?t=tok"')
  })

  it('token errado ou ausente: 403, sem login', async () => {
    const t = mk()
    expect((await t.h({ method: 'GET', url: '/?t=x', host: '127.0.0.1:9' })).status).toBe(403)
    expect((await t.h({ method: 'POST', url: '/login', host: '127.0.0.1:9', body: form({ email: 'a@b.c', password: 'p' }) })).status).toBe(403)
    expect(t.login).not.toHaveBeenCalled()
  })

  it('Host diferente: 403', async () => {
    expect((await mk().h({ method: 'GET', url: '/?t=tok', host: 'evil.com' })).status).toBe(403)
  })

  it('POST válido chama o login e sinaliza sucesso', async () => {
    const t = mk()
    const r = await t.h({ method: 'POST', url: '/login?t=tok', host: '127.0.0.1:9', body: form({ email: ' a@b.c ', password: 'p w' }) })
    expect(t.login).toHaveBeenCalledWith('a@b.c', 'p w')
    expect(r).toMatchObject({ status: 200, success: true })
  })

  it('falha no login: 401 com a mensagem escapada, sem sucesso', async () => {
    const t = mk(vi.fn(async () => Promise.reject(new Error('Senha <errada>'))))
    const r = await t.h({ method: 'POST', url: '/login?t=tok', host: '127.0.0.1:9', body: form({ email: 'a@b.c', password: 'p' }) })
    expect(r.status).toBe(401)
    expect(r.success).toBeUndefined()
    expect(r.body).toContain('Senha &lt;errada&gt;')
  })

  it('campos vazios: 400', async () => {
    const t = mk()
    const r = await t.h({ method: 'POST', url: '/login?t=tok', host: '127.0.0.1:9', body: form({ email: '', password: '' }) })
    expect(r.status).toBe(400)
    expect(t.login).not.toHaveBeenCalled()
  })

  it('rota desconhecida: 404', async () => {
    expect((await mk().h({ method: 'GET', url: '/x?t=tok', host: '127.0.0.1:9' })).status).toBe(404)
  })
})

describe('startLoginServer', () => {
  it('serve em 127.0.0.1, resolve done após o login e fecha', async () => {
    const login = vi.fn(async () => {})
    const s = await startLoginServer(login, 'abc')
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?t=abc$/)
    const page = await fetch(s.url)
    expect(page.status).toBe(200)
    const origin = new URL(s.url).origin
    const r = await fetch(`${origin}/login?t=abc`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({ email: 'a@b.c', password: 'p' }),
    })
    expect(r.status).toBe(200)
    await s.done
    expect(login).toHaveBeenCalledOnce()
    await s.close()
  })
})
