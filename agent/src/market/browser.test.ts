import { describe, expect, it } from 'vitest'
import { launchOptions } from './browser'

describe('launchOptions', () => {
  it('usa o canal no Edge/Chrome', () => {
    expect(launchOptions('msedge', 'win32', {})).toEqual({ headless: true, channel: 'msedge' })
  })
  it('usa o executável no Linux', () => {
    expect(launchOptions('chromium', 'linux', {})).toEqual({ headless: true, executablePath: '/usr/bin/chromium' })
  })
  it('respeita PRINTHUB_BROWSER_PATH', () => {
    expect(launchOptions('msedge', 'win32', { PRINTHUB_BROWSER_PATH: '/x' })).toEqual({ headless: true, executablePath: '/x' })
  })
})
