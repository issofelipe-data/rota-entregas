/* Calculo pesado fora da tela: conferencia de pinos e rota. */
importScripts('nucleo.js');

let idx = null;
const cache = new Map();

async function indice() {
  if (idx) return idx;
  const r = await fetch('ruas.json');
  if (!r.ok) throw new Error('nao consegui carregar o mapa de ruas (' + r.status + ')');
  idx = self.Nucleo.indiceRuas(await r.json());
  self.Nucleo.grafo(idx);
  return idx;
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
