/* TESTE DO VIDRO: so apaga caches do proprio teste (o app de sempre usa rota-v4 no mesmo site).
   Guarda a pagina, o mapa e a biblioteca de planilha para funcionar sem internet.
   Pagina e codigo: busca na rede primeiro (correcao chega na hora), cache se a rede falhar.
   Mapa, icones e biblioteca de planilha: cache primeiro e atualiza por tras (economiza dados).
   Tudo mora no mesmo site: nada vem de fora. */
const VERSAO = 'rota-teste-v4';
const ARQUIVOS = ['./', './index.html', './nucleo.js', './worker.js', './ruas.json', './manifest.webmanifest',
  './icone-192.png', './icone-512.png', './xlsx.full.min.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.indexOf('rota-teste-') === 0 && k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function guarda(cache, req, resp) {
  if (resp && resp.ok) cache.put(req, resp.clone());
  return resp;
}

// sem copia guardada e sem rede: devolve o erro da rede em vez de uma resposta vazia
function semNada(req) {
  return fetch(req);
}

// so vale resposta da rede que chegou inteira: com sinal fraco o corpo pode cortar no meio
// e o codigo chegaria pela metade; nesse caso falha aqui e a copia guardada entra no lugar
function inteira(r) {
  if (!r.ok) throw new Error('rede respondeu ' + r.status);
  return r.clone().arrayBuffer().then(() => r);
}

function redePrimeiro(cache, req) {
  const tempo = new Promise((res) => setTimeout(res, 4000));
  const rede = fetch(req).then(inteira).then((r) => guarda(cache, req, r));
  rede.catch(() => {});
  return Promise.race([rede, tempo.then(() => null)])
    .then((r) => r || cache.match(req, { ignoreSearch: true }).then((g) => g || rede))
    .catch(() => cache.match(req, { ignoreSearch: true }).then((g) => g || semNada(req)));
}

function cachePrimeiro(cache, req) {
  return cache.match(req, { ignoreSearch: true }).then((g) => {
    const rede = fetch(req).then((r) => guarda(cache, req, r));
    rede.catch(() => {});
    return g || rede;
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const url = new URL(e.request.url);
  const codigo = /\/$|\.(html|js|webmanifest)$/.test(url.pathname) && !/xlsx\.full\.min\.js$/.test(url.pathname);
  e.respondWith(caches.open(VERSAO).then((cache) => (codigo ? redePrimeiro(cache, e.request) : cachePrimeiro(cache, e.request))));
});
