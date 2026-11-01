import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Modal } from './Modal'

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>abrir</button>
      {open && (
        <Modal labelledBy="t" onClose={() => { onClose(); setOpen(false) }}>
          <h2 id="t">Janela</h2>
          <input aria-label="primeiro" />
          <button>último</button>
        </Modal>
      )}
    </>
  )
}

test('abre com foco dentro, prende o Tab, fecha com Esc e devolve o foco', async () => {
  const onClose = vi.fn()
  render(<Harness onClose={onClose} />)
  const opener = screen.getByRole('button', { name: 'abrir' })
  await userEvent.click(opener)
  expect(screen.getByRole('dialog', { name: 'Janela' })).toHaveAttribute('aria-modal', 'true')
  expect(screen.getByLabelText('primeiro')).toHaveFocus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: 'último' })).toHaveFocus()
  await userEvent.tab() // volta ao começo, sem sair da janela
  expect(screen.getByLabelText('primeiro')).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'último' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(opener).toHaveFocus()
})

test('trava a rolagem da página enquanto aberta e restaura ao fechar', async () => {
  document.documentElement.style.overflow = 'scroll'
  render(<Harness onClose={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
  expect(document.documentElement.style.overflow).toBe('hidden')
  await userEvent.keyboard('{Escape}')
  expect(document.documentElement.style.overflow).toBe('scroll')
  document.documentElement.style.overflow = ''
})
