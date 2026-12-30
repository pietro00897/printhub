/* Service worker do site do PrintHub: guarda o app para abrir sem internet. Gerado por site/build.mjs. */
const VERSION = '__VERSION__'
const CACHE = `printhub-${VERSION}`
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('printhub-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

const scope = new URL(self.registration.scope)
const appPage = new URL('app/', scope).href
const homePage = new URL('./', scope).href

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Supabase, WhatsApp e qualquer outro endereço ficam de fora: só os arquivos do próprio site.
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return

  if (req.mode === 'navigate') {
    // Página: tenta a versão nova pela rede; sem internet, abre a guardada.
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(CACHE)
        const fallback = url.href.startsWith(appPage) ? appPage : homePage
        return (await cache.match(req, { ignoreSearch: true })) || (await cache.match(fallback)) || Response.error()
      }),
    )
    return
  }

  // Arquivos com nome versionado: o guardado vale; o que faltar vem da rede.
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)))
})
