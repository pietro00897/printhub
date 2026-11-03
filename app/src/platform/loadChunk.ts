/** O pedaço de código (three, jsPDF…) não baixou: sem rede, deploy novo, etc. */
export class ChunkLoadError extends Error {
  constructor(cause?: unknown) {
    super('Não foi possível carregar um pedaço do app.', { cause })
    this.name = 'ChunkLoadError'
  }
}

/**
 * Carrega um módulo sob demanda. Não guarda a rejeição: a próxima chamada
 * refaz o import() (o navegador tenta baixar de novo).
 */
export async function loadChunk<T>(importer: () => Promise<T>): Promise<T> {
  try {
    return await importer()
  } catch (e) {
    throw new ChunkLoadError(e)
  }
}
