import { createInterface } from 'node:readline'
import { Writable, type Readable } from 'node:stream'

export interface Credentials {
  email: string
  password: string
}

/** Pergunta e-mail e senha no terminal. A senha é lida sem eco. */
export async function promptCredentials(
  input: Readable = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<Credentials> {
  let muted = false
  const gate = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) output.write(chunk)
      cb()
    },
  })
  const rl = createInterface({ input, output: gate, terminal: false })
  const lines = rl[Symbol.asyncIterator]()
  const ask = async (label: string, hide: boolean): Promise<string> => {
    output.write(label)
    muted = hide
    const { value, done } = await lines.next()
    muted = false
    if (hide) output.write('\n')
    if (done) throw new Error('Entrada encerrada antes de terminar o login.')
    return String(value).trim()
  }
  try {
    const email = await ask('E-mail do PrintHub: ', false)
    const password = await ask('Senha: ', true)
    return { email, password }
  } finally {
    rl.close()
  }
}
