import { assertEquals } from 'jsr:@std/assert@1'
import * as policy from '../supabase/functions/_shared/ai/policy.ts'
import * as nodeAndFrontend from '../../shared/aiPolicy.ts'
import { ALERT_TTL_MS as actionTtl } from '../supabase/functions/_shared/ai/action.ts'

Deno.test('Node/frontend e cloud usam a mesma definição, sem cópia de regras', () => {
  assertEquals(nodeAndFrontend.normalizePrinterAi === policy.normalizePrinterAi, true)
  assertEquals(nodeAndFrontend.validAutoPauseMin === policy.validAutoPauseMin, true)
  assertEquals(nodeAndFrontend.ALERT_TTL_MS, policy.ALERT_TTL_MS)
  assertEquals(actionTtl, policy.ALERT_TTL_MS)
})
Deno.test('validade mantém duas horas e teto de 120 minutos', () => {
  assertEquals(policy.ALERT_TTL_MS, 7_200_000)
  assertEquals(policy.MAX_AUTO_PAUSE_MIN, 120)
})
Deno.test('domínio mantém os limites inclusivos e rejeita valores inválidos', () => {
  for (const value of [0, 5, 119.999, 120]) assertEquals(policy.validAutoPauseMin(value), true)
  for (const value of [-1, 120.001, 40000, NaN, Infinity, null, undefined, '5']) assertEquals(policy.validAutoPauseMin(value), false)
})
Deno.test('blocos ausentes ou parciais não promovem pausa', () => {
  for (const ai of [undefined, null, {}, { autoPauseMin: 5 }, { enabled: true }, { enabled: 'true', autoPauseMin: 5 }]) {
    assertEquals(policy.normalizePrinterAi(ai).autoPauseMin, 0)
  }
})
Deno.test('configurações explícitas preservam suas opções; prazo inválido fica em só avisar', () => {
  assertEquals(policy.normalizePrinterAi({ enabled: true, autoPauseMin: 5, sensitivity: 'alta' }), { enabled: true, autoPauseMin: 5, sensitivity: 'alta' })
  assertEquals(policy.normalizePrinterAi({ enabled: false, autoPauseMin: 5 }).enabled, false)
  assertEquals(policy.normalizePrinterAi({ enabled: true, autoPauseMin: 40000 }).autoPauseMin, 0)
})
