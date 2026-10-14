import { describe, expect, it } from 'vitest'
import { makeIcoBase64 } from './icon'
import { buildMenu } from './tray'

describe('buildMenu', () => {
  it('tooltip por estado', () => {
    expect(buildMenu({ kind: 'idle', job: null }, false).tooltip).toBe('PrintHub Agente — Ocioso')
    expect(buildMenu({ kind: 'working', job: 'peça.stl' }, false).tooltip).toBe('PrintHub Agente — Fatiando peça.stl')
    expect(buildMenu({ kind: 'paused', job: null }, false).tooltip).toBe('PrintHub Agente — Pausado')
    expect(buildMenu({ kind: 'offline', job: null }, false).tooltip).toBe('PrintHub Agente — Sem conexão')
  })

  it('Pausar vira Retomar quando pausado', () => {
    const title = (k: 'idle' | 'paused') => buildMenu({ kind: k, job: null }, false).items.find((i) => i.id === 'toggle-pause')?.title
    expect(title('idle')).toBe('Pausar')
    expect(title('paused')).toBe('Retomar')
  })

  it('itens da spec e checkbox da inicialização', () => {
    const m = buildMenu({ kind: 'idle', job: null }, true)
    expect(m.items.map((i) => i.title).slice(1)).toEqual([
      'Pausar', 'Abrir pasta de logs', 'Abrir configuração', 'Entrar novamente', 'Iniciar com o Windows', 'Sair',
    ])
    expect(m.items.find((i) => i.id === 'toggle-startup')?.checked).toBe(true)
    expect(m.items[0].enabled).toBe(false)
  })
})

describe('makeIcoBase64', () => {
  it('é um .ico 16x16 válido', () => {
    const b = Buffer.from(makeIcoBase64(), 'base64')
    expect(b.readUInt16LE(2)).toBe(1)
    expect(b.readUInt16LE(4)).toBe(1)
    expect(b[6]).toBe(16)
    expect(b.readUInt32LE(14)).toBe(b.length - 22)
    expect(b.readUInt32LE(22)).toBe(40)
  })
})
