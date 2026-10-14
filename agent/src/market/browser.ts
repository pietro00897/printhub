import type { AgentConfig } from '../config'

export interface FetchOptions {
  /** Seletor CSS a esperar antes de ler o HTML. */
  waitFor?: string
  signal?: AbortSignal
}

export interface MarketBrowser {
  /** O navegador abre? */
  check(): Promise<boolean>
  fetchHtml(url: string, opts?: FetchOptions): Promise<string>
}

const TIMEOUT_MS = 30_000

export function launchOptions(
  browser: AgentConfig['market']['browser'],
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
): { headless: true; channel?: string; executablePath?: string } {
  const custom = env.PRINTHUB_BROWSER_PATH
  if (custom) return { headless: true, executablePath: custom }
  if (browser === 'msedge' || browser === 'chrome') return { headless: true, channel: browser }
  if (platform === 'linux') return { headless: true, executablePath: '/usr/bin/chromium' }
  return { headless: true }
}

export function createBrowser(config: AgentConfig['market']): MarketBrowser {
  async function launch() {
    const { chromium } = await import('playwright-core')
    return chromium.launch(launchOptions(config.browser))
  }
  return {
    async check() {
      try {
        const b = await launch()
        await b.close()
        return true
      } catch {
        return false
      }
    },
    async fetchHtml(url, opts = {}) {
      const browser = await launch()
      const onAbort = () => void browser.close().catch(() => {})
      opts.signal?.addEventListener('abort', onAbort)
      try {
        // Um contexto novo por busca.
        const context = await browser.newContext({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
        const page = await context.newPage()
        page.setDefaultTimeout(TIMEOUT_MS)
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS })
        if (opts.waitFor) await page.waitForSelector(opts.waitFor, { timeout: 10_000 }).catch(() => {})
        return await page.content()
      } finally {
        opts.signal?.removeEventListener('abort', onAbort)
        await browser.close().catch(() => {})
      }
    },
  }
}
