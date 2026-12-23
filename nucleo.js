/* Nucleo da rota de entregas: funcoes puras, sem tela.
   Roda no navegador (self.Nucleo), no Web Worker (importScripts) e no Node (require). */
(function (raiz) {
  'use strict';

  const RAIO_SUSPEITO_M = 60;
  const RAIO_SN_M = 10;
  const FATOR_RUA = 1.35;
  const RETANGULO = { sul: -18.93, oeste: -42.02, norte: -18.80, leste: -41.87 };
  const LAT0 = -18.86;
  const MX = 111320 * Math.cos(LAT0 * Math.PI / 180);
  const MY = 110540;

  const TIPOS = {
    r: 'rua', rua: 'rua', av: 'avenida', ave: 'avenida', avenida: 'avenida', tv: 'travessa',
    trav: 'travessa', travessa: 'travessa', pc: 'praca', pca: 'praca', praca: 'praca', al: 'alameda',
    alameda: 'alameda', est: 'estrada', estrada: 'estrada', rod: 'rodovia', rodovia: 'rodovia',
    bc: 'beco', beco: 'beco', lg: 'largo', largo: 'largo'
  };
  const TITULOS = {
    dr: 'doutor', dra: 'doutora', doutor: 'doutor', doutora: 'doutora', cel: 'coronel', coronel: 'coronel',
    ver: 'vereador', vereador: 'vereador', prof: 'professor', profa: 'professora', professor: 'professor',
    professora: 'professora', gov: 'governador', governador: 'governador', pres: 'presidente',
    presidente: 'presidente', sen: 'senador', senador: 'senador', dep: 'deputado', deputado: 'deputado',
    eng: 'engenheiro', engenheiro: 'engenheiro', sto: 'santo', santo: 'santo', sta: 'santa', santa: 'santa',
    mal: 'marechal', marechal: 'marechal', gen: 'general', general: 'general', cap: 'capitao',
    capitao: 'capitao', ten: 'tenente', tenente: 'tenente', pe: 'padre', padre: 'padre', maj: 'major',
    major: 'major', com: 'comendador', comendador: 'comendador', dom: 'dom', frei: 'frei', irma: 'irma'
  };
  const SEM_PESO = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

  /* ---------- texto ---------- */

  function semAcento(t) {
    return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function normaliza(texto) {
    const palavras = semAcento(texto).toLowerCase().replace(/[º°ª]/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    return palavras.map(function (p, i) {
      if (i === 0 && TIPOS[p]) return TIPOS[p];
      return TITULOS[p] || p;
    }).join(' ');
  }

  /* palavras que identificam a rua: sem tipo de via, titulos e "de/da/do" */
  function nucleoNome(nomeNormalizado) {
    const p = nomeNormalizado.split(' ').filter(Boolean);
    if (p.length && Object.values(TIPOS).indexOf(p[0]) >= 0) p.shift();
    const titulos = new Set(Object.values(TITULOS));
    return p.filter(function (x) { return !titulos.has(x) && !SEM_PESO.has(x); });
  }

  function nomesBatem(a, b) {
    if (!a.length || !b.length) return false;
    const curto = a.length <= b.length ? a : b;
    const longo = new Set(a.length <= b.length ? b : a);
    return curto.every(function (x) { return longo.has(x); });
  }

  function separaEndereco(endereco) {
    const s = String(endereco == null ? '' : endereco).trim();
    let m = s.match(/^([^,]+?),\s*(?:n[º°o.]*\s*)?(\d+[a-z]?|s\s*\/\s*n)\b/i);
    if (!m) m = s.match(/^(.+?)[.,]?\s+n[º°o.]*\s*(\d+)/i);
    if (!m) m = s.match(/^([^\d,]+?)[\s,]+(\d+)/);
    const rua = (m ? m[1] : s.split(',')[0]).replace(/[.\s]+$/, '').trim();
    const bruto = m ? m[2] : null;
    const numero = bruto && /^\d/.test(bruto) ? bruto.toLowerCase() : null;
    const ruaNorm = normaliza(rua);
    return { rua: rua, numero: numero, ruaNorm: ruaNorm, chave: numero ? ruaNorm + '|' + numero : null };
  }

  /* ---------- planilha ---------- */

  function paraInteiro(v) {
    if (typeof v === 'number' && isFinite(v)) return Math.trunc(v);
    if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) return parseInt(v, 10);
    return null;
  }

  function paraNumero(v) {
    const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.'));
    return isFinite(n) && n !== 0 ? n : null;
  }

  function colunas(cabecalho) {
    const h = (cabecalho || []).map(function (c) { return normaliza(c); });
    function acha(prefixo, padrao) {
      const i = h.findIndex(function (c) { return c.indexOf(prefixo) === 0; });
      return i >= 0 ? i : padrao;
    }
    return {
      seq: acha('sequence', 1), parada: acha('stop', 2), tn: acha('spx tn', 3),
      endereco: acha('destination address', 4), bairro: acha('bairro', 5), cep: acha('zipcode', 7),
      lat: acha('latitude', 8), lon: acha('longitude', 9)
    };
  }

  function lePlanilha(linhas) {
    if (!Array.isArray(linhas) || linhas.length < 2) return [];
    const c = colunas(linhas[0]);
    const pacotes = [];
    for (let i = 1; i < linhas.length; i++) {
      const r = linhas[i] || [];
      const tn = r[c.tn] == null ? '' : String(r[c.tn]).trim();
      if (!tn) continue;
      pacotes.push({
        tn: tn, parada: paraInteiro(r[c.parada]), seq: paraInteiro(r[c.seq]),
        endereco: String(r[c.endereco] == null ? '' : r[c.endereco]).trim(),
        bairro: String(r[c.bairro] == null ? '' : r[c.bairro]).trim(),
        cep: String(r[c.cep] == null ? '' : r[c.cep]).trim(),
        lat: paraNumero(r[c.lat]), lon: paraNumero(r[c.lon])
      });
    }
    return pacotes;
  }

  /* ---------- geometria ---------- */

  function metros(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function dentroDaArea(lat, lon) {
    return lat != null && lon != null && lat >= RETANGULO.sul && lat <= RETANGULO.norte &&
      lon >= RETANGULO.oeste && lon <= RETANGULO.leste;
  }

  function dezenaDe(parada) {
    return parada ? Math.floor((parada - 1) / 10) * 10 + 1 : null;
  }

  /* ---------- agrupamento ---------- */

  function agrupa(pacotes) {
    const pontos = [];
    const porChave = new Map();
    pacotes.forEach(function (pk) {
      const e = separaEndereco(pk.endereco);
      let ponto = e.chave ? porChave.get(e.chave) : null;
      if (!ponto && !e.chave) {
        ponto = pontos.find(function (p) {
          return !p.numero && p.ruaNorm === e.ruaNorm && pk.lat != null && p.pinos.length > 0 &&
            metros(p.pinos[0][0], p.pinos[0][1], pk.lat, pk.lon) < RAIO_SN_M;
        }) || null;
      }
      if (!ponto) {
        ponto = {
          id: e.chave || ('sn|' + e.ruaNorm + '|' + pk.tn), pacotes: [], pinos: [],
          rua: e.rua, numero: e.numero, ruaNorm: e.ruaNorm, lat: null, lon: null,
          enderecoTexto: e.numero ? e.rua + ', ' + e.numero : e.rua, bairro: pk.bairro, cep: pk.cep
        };
        pontos.push(ponto);
        if (e.chave) porChave.set(e.chave, ponto);
      }
      ponto.pacotes.push(pk);
      if (pk.lat != null && pk.lon != null &&
          !ponto.pinos.some(function (q) { return metros(q[0], q[1], pk.lat, pk.lon) < 1; })) {
        ponto.pinos.push([pk.lat, pk.lon]);
      }
    });
    pontos.forEach(function (p) {
      if (p.pinos.length) { p.lat = p.pinos[0][0]; p.lon = p.pinos[0][1]; }
      const paradas = p.pacotes.map(function (x) { return x.parada; }).filter(Boolean);
      p.paradas = Array.from(new Set(paradas)).sort(function (a, b) { return a - b; });
      p.dezena = p.paradas.length ? dezenaDe(p.paradas[0]) : null;
      const seqs = p.pacotes.map(function (x) { return x.seq; }).filter(Boolean);
      p.seq = seqs.length ? Math.min.apply(null, seqs) : null;
    });
    return pontos;
  }

  /* ---------- indice de ruas ---------- */

  function xy(lat, lon) { return [lon * MX, lat * MY]; }

  function indiceRuas(ruas) {
    const total = ruas.pts.length / 2;
    const lat = new Float64Array(total), lon = new Float64Array(total);
    const x = new Float64Array(total), y = new Float64Array(total);
    for (let i = 0; i < total; i++) {
      lat[i] = ruas.pts[2 * i] / 1e6; lon[i] = ruas.pts[2 * i + 1] / 1e6;
      x[i] = lon[i] * MX; y[i] = lat[i] * MY;
    }
    const linhas = ruas.arestas.map(function (a) {
      const l = [a[0]];
      for (let g = a[5]; g < a[6]; g++) l.push(g);
      l.push(a[1]);
      return l;
    });
    const CEL = 100, grade = new Map(), porNome = new Map();
    linhas.forEach(function (l, e) {
      const nome = ruas.arestas[e][4];
      if (!porNome.has(nome)) porNome.set(nome, []);
      porNome.get(nome).push(e);
      for (let s = 0; s + 1 < l.length; s++) {
        const cx0 = Math.floor(Math.min(x[l[s]], x[l[s + 1]]) / CEL), cx1 = Math.floor(Math.max(x[l[s]], x[l[s + 1]]) / CEL);
        const cy0 = Math.floor(Math.min(y[l[s]], y[l[s + 1]]) / CEL), cy1 = Math.floor(Math.max(y[l[s]], y[l[s + 1]]) / CEL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
          const k = cx + ',' + cy;
          if (!grade.has(k)) grade.set(k, []);
          grade.get(k).push(e, s);
        }
      }
    });
    const tokens = ruas.nomes.map(function (n) { return nucleoNome(normaliza(n)); });
    return { ruas: ruas, lat: lat, lon: lon, x: x, y: y, linhas: linhas, grade: grade, CEL: CEL,
      porNome: porNome, tokens: tokens, cacheNomes: new Map() };
  }

  function distSegmento(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + t * dx, qy = ay + t * dy;
    return { d: Math.hypot(px - qx, py - qy), t: t, qx: qx, qy: qy };
  }

  function melhorNaAresta(idx, e, px, py) {
    const l = idx.linhas[e];
    let melhor = null;
    for (let s = 0; s + 1 < l.length; s++) {
      const r = distSegmento(px, py, idx.x[l[s]], idx.y[l[s]], idx.x[l[s + 1]], idx.y[l[s + 1]]);
      if (!melhor || r.d < melhor.metros) melhor = { aresta: e, seg: s, t: r.t, metros: r.d, qx: r.qx, qy: r.qy };
    }
    return melhor;
  }

  /* aresta mais perto do ponto; filtro opcional por aresta; procura em aneis ate raioMax */
  function maisPerto(idx, lat, lon, filtro, raioMax) {
    const p = xy(lat, lon), cx = Math.floor(p[0] / idx.CEL), cy = Math.floor(p[1] / idx.CEL);
    const limite = Math.ceil((raioMax || 3000) / idx.CEL);
    let melhor = null;
    const vistas = new Set();
    for (let anel = 0; anel <= limite; anel++) {
      for (let i = -anel; i <= anel; i++) for (let j = -anel; j <= anel; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== anel) continue;
        const lista = idx.grade.get((cx + i) + ',' + (cy + j));
        if (!lista) continue;
        for (let k = 0; k < lista.length; k += 2) {
          const e = lista[k];
          if (vistas.has(e) || (filtro && !filtro(e))) continue;
          vistas.add(e);
          const r = melhorNaAresta(idx, e, p[0], p[1]);
          if (!melhor || r.metros < melhor.metros) melhor = r;
        }
      }
      if (melhor && melhor.metros < (anel) * idx.CEL) break;
    }
    if (melhor) { melhor.lat = melhor.qy / MY; melhor.lon = melhor.qx / MX; }
    return melhor;
  }

  function nomesQueBatem(idx, ruaNorm) {
    if (idx.cacheNomes.has(ruaNorm)) return idx.cacheNomes.get(ruaNorm);
    const alvo = nucleoNome(ruaNorm), achados = new Set();
    idx.tokens.forEach(function (t, i) { if (i > 0 && nomesBatem(alvo, t)) achados.add(i); });
    idx.cacheNomes.set(ruaNorm, achados);
    return achados;
  }

  function nomeDaAresta(idx, e) {
    return idx.ruas.nomes[idx.ruas.arestas[e][4]] || '(rua sem nome)';
  }

  /* confere o pino contra a rua escrita: ok | longe | sem_rua | sem_pino */
  function conferePino(ponto, idx) {
    const pinos = (ponto.pinos || []).filter(function (p) { return dentroDaArea(p[0], p[1]); });
    if (!pinos.length) return { status: 'sem_pino', metros: null, ruaDoPino: null, pin: null, naRua: null };
    const nomes = nomesQueBatem(idx, ponto.ruaNorm);
    const arestasDoNome = [];
    nomes.forEach(function (i) { (idx.porNome.get(i) || []).forEach(function (e) { arestasDoNome.push(e); }); });
    let melhor = null;
    pinos.forEach(function (pin) {
      const pxy = xy(pin[0], pin[1]);
      arestasDoNome.forEach(function (e) {
        const r = melhorNaAresta(idx, e, pxy[0], pxy[1]);
        if (!melhor || r.metros < melhor.r.metros) melhor = { r: r, pin: pin };
      });
    });
    const pin = melhor ? melhor.pin : pinos[0];
    const ondeCaiu = maisPerto(idx, pin[0], pin[1]);
    const ruaDoPino = ondeCaiu ? nomeDaAresta(idx, ondeCaiu.aresta) : null;
    if (!melhor) {
      return { status: 'sem_rua', metros: null, ruaDoPino: ruaDoPino, pin: pin, naRua: null };
    }
    const naRua = { lat: melhor.r.qy / MY, lon: melhor.r.qx / MX };
    if (melhor.r.metros > RAIO_SUSPEITO_M) {
      return { status: 'longe', metros: Math.round(melhor.r.metros), ruaDoPino: ruaDoPino, pin: pin, naRua: naRua };
    }
    let espalhado = 0;
    pinos.forEach(function (a) { pinos.forEach(function (b) { espalhado = Math.max(espalhado, metros(a[0], a[1], b[0], b[1])); }); });
    if (espalhado > RAIO_SUSPEITO_M) {
      return { status: 'divergente', metros: Math.round(espalhado), ruaDoPino: ruaDoPino, pin: pin, naRua: naRua, pinos: pinos };
    }
    return { status: 'ok', metros: Math.round(melhor.r.metros), ruaDoPino: ruaDoPino, pin: pin, naRua: naRua };
  }

  const Nucleo = {
    RAIO_SUSPEITO_M: RAIO_SUSPEITO_M, RAIO_SN_M: RAIO_SN_M, FATOR_RUA: FATOR_RUA, RETANGULO: RETANGULO,
    normaliza: normaliza, nucleoNome: nucleoNome, nomesBatem: nomesBatem, separaEndereco: separaEndereco,
    lePlanilha: lePlanilha, metros: metros, dentroDaArea: dentroDaArea, dezenaDe: dezenaDe, agrupa: agrupa,
    indiceRuas: indiceRuas, maisPerto: maisPerto, conferePino: conferePino, nomeDaAresta: nomeDaAresta,
    xy: xy, MX: MX, MY: MY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Nucleo;
  else raiz.Nucleo = Nucleo;
})(typeof self !== 'undefined' ? self : this);
