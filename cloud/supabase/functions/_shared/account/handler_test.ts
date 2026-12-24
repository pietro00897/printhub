import { assertEquals } from 'jsr:@std/assert@1'
import { type DeleteAccountDeps, handleDeleteAccount, USER_BUCKETS } from './handler.ts'

const UID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

function setup(over: Partial<DeleteAccountDeps> = {}) {
  const removed: Array<[string, string[]]> = []
  const deleted: string[] = []
  const deps: DeleteAccountDeps = {
    getUserId: (h) => Promise.resolve(h === 'Bearer ok' ? UID : null),
    listFiles: (bucket, prefix) => Promise.resolve(bucket === 'cams' ? [`${prefix}/p1/latest.jpg`, `${OTHER}/p1/latest.jpg`] : [`${prefix}/a.bin`]),
    removeFiles: (bucket, paths) => {
      removed.push([bucket, paths])
      return Promise.resolve()
    },
    deleteUser: (id) => {
      deleted.push(id)
      return Promise.resolve()
    },
    ...over,
  }
  return { deps, removed, deleted }
}

const post = (body: unknown, auth = 'Bearer ok') =>
  new Request('http://x/delete-account', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) })

Deno.test('apaga os arquivos de todos os buckets e depois a conta', async () => {
  const { deps, removed, deleted } = setup()
  const res = await handleDeleteAccount(post({ confirm: 'EXCLUIR' }), deps)
  assertEquals(res.status, 200)
  assertEquals(removed.map(([b]) => b), [...USER_BUCKETS])
  assertEquals(deleted, [UID])
})

Deno.test('nunca apaga arquivo fora da pasta da própria conta', async () => {
  const { deps, removed } = setup()
  await handleDeleteAccount(post({ confirm: 'EXCLUIR' }), deps)
  const all = removed.flatMap(([, p]) => p)
  assertEquals(all.every((p) => p.startsWith(`${UID}/`)), true)
})

Deno.test('sem login não apaga nada', async () => {
  const { deps, removed, deleted } = setup()
  const res = await handleDeleteAccount(post({ confirm: 'EXCLUIR' }, 'Bearer outro'), deps)
  assertEquals(res.status, 401)
  assertEquals(removed.length + deleted.length, 0)
})

Deno.test('sem a palavra de confirmação não apaga', async () => {
  const { deps, deleted } = setup()
  assertEquals((await handleDeleteAccount(post({}), deps)).status, 400)
  assertEquals((await handleDeleteAccount(post({ confirm: 'excluir' }), deps)).status, 400)
  assertEquals(deleted.length, 0)
})

Deno.test('se um arquivo falha, a conta fica', async () => {
  const { deps, deleted } = setup({ removeFiles: () => Promise.reject(new Error('storage fora')) })
  const res = await handleDeleteAccount(post({ confirm: 'EXCLUIR' }), deps)
  assertEquals(res.status, 500)
  assertEquals(deleted.length, 0)
})
