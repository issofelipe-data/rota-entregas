/* Calculo pesado fora da tela: conferencia de pinos e rota. */
importScripts('nucleo.js');

let carregando = null;
const cache = new Map();

function indice() {
  if (!carregando) {
    carregando = fetch('ruas.json').then(function (r) {
      if (!r.ok) throw new Error('nao consegui carregar o mapa de ruas (' + r.status + ')');
      return r.json();
    }).then(function (ruas) {
      const idx = self.Nucleo.indiceRuas(ruas);
      self.Nucleo.grafo(idx);
      return idx;
    }).catch(function (e) { carregando = null; throw e; });
  }
  return carregando;
}

self.onmessage = async function (ev) {
  const msg = ev.data;
  try {
    const ix = await indice();
    const resp = msg.tipo === 'carregar' ? {} : self.Nucleo.atende(msg, ix, cache);
    self.postMessage(Object.assign({ id: msg.id, tipo: 'ok' }, resp));
  } catch (e) {
    self.postMessage({ id: msg.id, tipo: 'erro', msg: String((e && e.message) || e) });
  }
};
