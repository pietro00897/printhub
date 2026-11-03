/** Gate local: não executa a função, não chama a CLI de deploy nem usa rede. */
interface Graph {
  version: number
  roots: string[]
  modules: Array<{ specifier: string; error?: string }>
}

export function localPackageModules(value: unknown, cloud: URL): string[] {
  const graph = value as Graph | null
  const entry = new URL('supabase/functions/ai-action/index.ts', cloud).href
  const policy = new URL('supabase/functions/_shared/ai/policy.ts', cloud).href
  if (graph?.version !== 1 || !Array.isArray(graph.roots) || !Array.isArray(graph.modules) ||
    graph.roots.length !== 1 || graph.roots[0] !== entry) throw new Error('Grafo ai-action inválido ou incompatível')
  const files: string[] = []
  for (const module of graph.modules) {
    // --no-remote/--no-npm produzem nós remotos não resolvidos por intenção.
    // deno check valida essas dependências separadamente; este gate limita arquivos locais.
    if (!module.specifier.startsWith('file:')) continue
    if (module.error) throw new Error(`Módulo local ausente: ${module.specifier}: ${module.error}`)
    const url = new URL(module.specifier)
    if (!url.href.startsWith(cloud.href)) throw new Error(`R05: módulo fora de cloud: ${url.href}`)
    files.push(url.href)
  }
  if (!files.includes(entry) || !files.includes(policy)) throw new Error('Entrada ou política canônica ausente do pacote')
  return files
}

if (import.meta.main) {
  const cloud = new URL('../', import.meta.url)
  if (Deno.args.length !== 1) throw new Error('Uso: check-ai-package.ts <grafo-local.json>')
  const graph: unknown = JSON.parse((await Deno.readTextFile(Deno.args[0])).replace(/^\uFEFF/, ''))
  const modules = localPackageModules(graph, cloud)
  const normalize = (path: string) => {
    const slash = path.replaceAll('\\', '/')
    return Deno.build.os === 'windows' ? slash.toLowerCase() : slash
  }
  const root = normalize(await Deno.realPath(cloud)) + '/'
  for (const file of modules) {
    // O grafo pode conter um symlink cujo caminho textual parece estar em cloud.
    if (!normalize(await Deno.realPath(new URL(file))).startsWith(root)) throw new Error(`R05: realpath fora de cloud: ${file}`)
    console.log(`Incluído: ${new URL(file).href.slice(cloud.href.length)}`)
  }
  console.log(`ai-action: ${modules.length} módulos locais; política canônica incluída; sem dependência local externa.`)
}
