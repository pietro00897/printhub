let cached: boolean | undefined

// Testa uma vez e solta o contexto de sonda (os navegadores limitam contextos WebGL vivos).
export function hasWebGL(): boolean {
  if (cached !== undefined) return cached
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null
    cached = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    cached = false
  }
  return cached
}

// só para testes
export function resetWebGLCache(): void {
  cached = undefined
}
