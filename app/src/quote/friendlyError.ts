import { friendlyError as shared } from '../cloud/friendlyError'

export const PDF_UPLOAD_MSG = 'Não foi possível enviar o PDF agora. Tente de novo em instantes.'

/** Erros do orçamento: o tradutor comum, com a frase do PDF para falhas do Storage. */
export function friendlyError(e: unknown): string {
  return shared(e, { storage: PDF_UPLOAD_MSG })
}
