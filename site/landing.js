// Página de apresentação: instalar o app (PWA) e mostrar os passos certos para cada aparelho.
;(() => {
  const nav = window.navigator
  const ua = nav.userAgent
  const standalone = window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
  // Aberto pelo ícone instalado: vai direto para o app.
  if (standalone) {
    window.location.replace('app/')
    return
  }

  if ('serviceWorker' in nav) {
    window.addEventListener('load', () => nav.serviceWorker.register('sw.js').catch(() => {}))
  }

  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)
  const isAndroid = /Android/.test(ua)
  // Navegador de dentro do Instagram, Facebook etc. não instala app.
  const inAppBrowser = /Instagram|FBAN|FBAV|Line\/|TikTok|musical_ly/.test(ua)
  const os = isIos ? 'ios' : isAndroid ? 'android' : 'desktop'

  const current = document.querySelector(`.steps article[data-os="${os}"]`)
  if (current) current.setAttribute('data-current', '')

  const button = document.getElementById('install')
  const note = document.getElementById('install-note')
  if (!isIos && !isAndroid && button) button.textContent = 'Instalar no computador'

  let deferred = null
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    if (note) note.textContent = 'Pronto! O PrintHub está na sua tela inicial.'
  })

  const showSteps = (message) => {
    if (note) note.textContent = message
    document.getElementById('instalar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  button?.addEventListener('click', async () => {
    if (inAppBrowser) {
      showSteps(isIos ? 'Abra esta página no Safari para instalar (menu ••• → Abrir no navegador).' : 'Abra esta página no Chrome para instalar (menu ⋮ → Abrir no navegador).')
      return
    }
    if (deferred) {
      deferred.prompt()
      const choice = await deferred.userChoice.catch(() => null)
      deferred = null
      if (note && choice?.outcome === 'accepted') note.textContent = 'Instalando… o ícone aparece na tela inicial.'
      return
    }
    if (isIos) {
      showSteps('No iPhone, a instalação é pelo botão Compartilhar do Safari. Veja os passos abaixo.')
      return
    }
    showSteps('Seu navegador não mostrou a opção automática. Veja os passos abaixo, ou use direto em "Usar agora".')
  })

  // Pix copia e cola da seção de apoio
  const copy = document.getElementById('copy-pix')
  copy?.addEventListener('click', async () => {
    const code = document.getElementById('pix-code')?.textContent?.trim() ?? ''
    try {
      await nav.clipboard.writeText(code)
      copy.textContent = 'Código copiado'
    } catch {
      copy.textContent = 'Selecione o código e copie'
    }
  })
})()
