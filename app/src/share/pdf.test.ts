import { expect, test } from 'vitest'
import { generateQuotePdf } from './pdf'

test('gera um PDF', () => {
  const blob = generateQuotePdf({
    headerName: 'PrintHub 3D', headerContact: '(11) 99999-0000', customer: 'Ana', description: 'Vaso',
    quantity: 1, finalPriceCents: 4990, validityDays: 7, createdAt: '2026-10-13T12:00:00.000Z',
  })
  expect(blob.type).toBe('application/pdf')
  expect(blob.size).toBeGreaterThan(500)
})
