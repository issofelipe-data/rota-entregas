/* Guarda a pagina, o mapa e as bibliotecas para funcionar sem internet.
   Estrategia: responde do cache e atualiza por tras (a versao nova vale na proxima abertura). */
const VERSAO = 'rota-v1';
const ARQUIVOS = ['./', './index.html', './nucleo.js', './worker.js', './ruas.json', './manifest.webmanifest',
  './icone-192.png', './icone-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'];
const DE_FORA = ['https://cdnjs.cloudflare.com/', 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = e.request.url;
  const nosso = url.startsWith(self.registration.scope);
  if (e.request.method !== 'GET' || (!nosso && !DE_FORA.some((p) => url.startsWith(p)))) return;
  e.respondWith(caches.open(VERSAO).then((cache) => cache.match(e.request, { ignoreSearch: nosso }).then((guardado) => {
    const rede = fetch(e.request).then((resp) => {
      if (resp && (resp.ok || resp.type === 'opaque')) cache.put(e.request, resp.clone());
      return resp;
    }).catch(() => guardado);
    return guardado || rede;
  })));
});
