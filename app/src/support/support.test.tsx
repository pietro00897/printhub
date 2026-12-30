import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SupportNudge } from './SupportNudge'
import { EVERY, recordQuoteShared, resetSupportForTest, supportEnabled, supportVisible } from './support'

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AA==') }, toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AA==') }))

beforeEach(() => {
  resetSupportForTest()
  vi.stubEnv('VITE_PIX_KEY', '123e4567-e89b-12d3-a456-426614174000')
})

afterEach(() => {
  vi.unstubAllEnvs()
  resetSupportForTest()
})

const share = (n: number, prefix = 'q') => act(() => { for (let i = 1; i <= n; i++) recordQuoteShared(`${prefix}${i}`) })

test('sem chave Pix configurada o lembrete nunca aparece', () => {
  vi.stubEnv('VITE_PIX_KEY', '')
  expect(supportEnabled()).toBe(false)
  share(10)
  expect(supportVisible()).toBe(false)
})

test(`aparece no ${EVERY}º orçamento diferente enviado, não antes`, () => {
  share(EVERY - 1)
  expect(supportVisible()).toBe(false)
  share(1, 'novo')
  expect(supportVisible()).toBe(true)
})

test('reenviar o mesmo orçamento não conta de novo', () => {
  act(() => { for (let i = 0; i < 10; i++) recordQuoteShared('mesmo') })
  expect(supportVisible()).toBe(false)
})

test('"Agora não" esconde e volta só depois de mais 5', async () => {
  render(<SupportNudge />)
  share(EVERY)
  expect(await screen.findByRole('complementary', { name: 'Apoiar o PrintHub' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByRole('complementary', { name: 'Apoiar o PrintHub' })).not.toBeInTheDocument()
  share(EVERY - 1, 'b')
  expect(screen.queryByRole('complementary', { name: 'Apoiar o PrintHub' })).not.toBeInTheDocument()
  share(1, 'c')
  expect(screen.getByRole('complementary', { name: 'Apoiar o PrintHub' })).toBeInTheDocument()
})

test('"Não mostrar mais" vale para sempre neste aparelho', async () => {
  render(<SupportNudge />)
  share(EVERY)
  await userEvent.click(await screen.findByRole('button', { name: 'Não mostrar mais' }))
  share(EVERY * 3, 'z')
  expect(screen.queryByRole('complementary', { name: 'Apoiar o PrintHub' })).not.toBeInTheDocument()
})

test('mostra o QR e copia o Pix copia e cola', async () => {
  const user = userEvent.setup()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  render(<SupportNudge />)
  share(EVERY)
  expect(await screen.findByRole('img', { name: /QR code do Pix/ })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Copiar Pix copia e cola' }))
  expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^000201.*br\.gov\.bcb\.pix.*6304[0-9A-F]{4}$/))
  expect(screen.getByRole('button', { name: 'Código copiado' })).toBeInTheDocument()
})
