/* Guarda a pagina, o mapa e as bibliotecas para funcionar sem internet.
   Pagina e codigo: busca na rede primeiro (correcao chega na hora), cache se a rede falhar.
   Mapa, icones e biblioteca: cache primeiro e atualiza por tras (economiza dados). */
const VERSAO = 'rota-v2';
const ARQUIVOS = ['./', './index.html', './nucleo.js', './worker.js', './ruas.json', './manifest.webmanifest',
  './icone-192.png', './icone-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'];
const DE_FORA = ['https://cdnjs.cloudflare.com/'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function guarda(cache, req, resp) {
  if (resp && (resp.ok || resp.type === 'opaque')) cache.put(req, resp.clone());
  return resp;
}

function redePrimeiro(cache, req) {
  const tempo = new Promise((res) => setTimeout(res, 4000));
  const rede = fetch(req).then((r) => guarda(cache, req, r));
  return Promise.race([rede, tempo.then(() => null)])
    .then((r) => r || cache.match(req, { ignoreSearch: true }).then((g) => g || rede))
    .catch(() => cache.match(req, { ignoreSearch: true }));
}

function cachePrimeiro(cache, req, nosso) {
  return cache.match(req, { ignoreSearch: nosso }).then((g) => {
    const rede = fetch(req).then((r) => guarda(cache, req, r)).catch(() => g);
    return g || rede;
  });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const nosso = e.request.url.startsWith(self.registration.scope);
  if (e.request.method !== 'GET' || (!nosso && !DE_FORA.some((p) => e.request.url.startsWith(p)))) return;
  const codigo = nosso && (/\/$|\.(html|js|webmanifest)$/.test(url.pathname));
  e.respondWith(caches.open(VERSAO).then((cache) => (codigo ? redePrimeiro(cache, e.request) : cachePrimeiro(cache, e.request, nosso))));
});
