import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { promptCredentials } from './prompt'

describe('promptCredentials', () => {
  it('lê e-mail e senha sem repetir a senha na saída', async () => {
    const input = new PassThrough()
    const output = new PassThrough()
    let shown = ''
    output.on('data', (d: Buffer) => (shown += d.toString()))
    const p = promptCredentials(input, output)
    input.write('eu@ex.com\nsegredo123\n')
    expect(await p).toEqual({ email: 'eu@ex.com', password: 'segredo123' })
    expect(shown).toContain('E-mail')
    expect(shown).toContain('Senha')
    expect(shown).not.toContain('segredo123')
  })
})
