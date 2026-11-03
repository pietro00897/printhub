import { assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { localPackageModules } from './check-ai-package.ts'

const root = new URL('file:///repo/cloud/')
const entry = new URL('supabase/functions/ai-action/index.ts', root).href
const policy = new URL('supabase/functions/_shared/ai/policy.ts', root).href
const module = (specifier: string) => ({ specifier })
const graph = () => ({ version: 1, roots: [entry], modules: [module(entry), module(policy)] })

Deno.test('inclui entrada e a única política local; dependências remotas são verificadas pelo typecheck', () => {
  const g = graph()
  const remote = { specifier: 'jsr:@supabase/supabase-js@2', error: '--no-remote' }
  assertEquals(localPackageModules({ ...g, modules: [...g.modules, remote] }, root), [entry, policy])
})
Deno.test('R05: rejeita dependência transitiva fora de cloud, mesmo com política presente', () => {
  const g = graph()
  g.modules.push(module('file:///repo/shared/aiPolicy.ts'))
  assertThrows(() => localPackageModules(g, root), Error, 'R05: módulo fora de cloud')
})
Deno.test('rejeita diretório com prefixo parecido e caminho com parent normalizado', () => {
  for (const file of ['file:///repo/cloud-extra/policy.ts', 'file:///repo/cloud/../shared/policy.ts']) {
    const g = graph()
    g.modules.push(module(file))
    assertThrows(() => localPackageModules(g, root), Error, 'R05: módulo fora de cloud')
  }
})
Deno.test('não aprova grafo que omite a política ou a entrada', () => {
  for (const missing of [entry, policy]) {
    const g = graph()
    g.modules = g.modules.filter((m) => m.specifier !== missing)
    assertThrows(() => localPackageModules(g, root), Error, 'ausente do pacote')
  }
})
Deno.test('não ignora erro de módulo local', () => {
  const g = graph()
  assertThrows(() => localPackageModules({ ...g, modules: [...g.modules, { specifier: 'file:///repo/cloud/missing.ts', error: 'not found' }] }, root), Error, 'Módulo local ausente')
})
Deno.test('falha com grafo inválido, versão desconhecida ou raiz diferente', () => {
  for (const g of [null, {}, { ...graph(), version: 2 }, { ...graph(), roots: ['file:///other/index.ts'] }]) {
    assertThrows(() => localPackageModules(g, root), Error, 'Grafo ai-action inválido')
  }
})
