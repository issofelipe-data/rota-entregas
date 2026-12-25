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
    if (!m) m = s.split(',')[0].match(/^(.*?\D)\s+(\d+[a-z]?)\s*$/i); // "Rua 7 de Setembro 100": ultimo numero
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
      at: acha('at id', 0), seq: acha('sequence', 1), parada: acha('stop', 2), tn: acha('spx tn', 3),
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
        at: String(r[c.at] == null ? '' : r[c.at]).trim(),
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

  /* ---------- posicao pelo numero da casa ----------
     A rua escrita vira uma linha medida em metros. Entregas da mesma rua com pino bom
     (de hoje, guardadas de outros dias ou corrigidas a mao) mostram onde cada numero fica,
     e o numero procurado e interpolado entre os vizinhos. Sem vizinho nao ha estimativa:
     "numero = metros desde o inicio da rua" errou demais na planilha de 22/12. */

  const PERTO_DA_LINHA_M = 40; // referencia mais longe que isso da linha e de outra rua
  const JUNTA_PONTAS_M = 50;   // trechos de mesmo nome separados por menos que isso viram uma linha so
  const PINO_BOM_M = 30;       // pino ok a ate essa distancia da rua serve de referencia

  /* trechos da rua escrita, cada um uma linha {x, y, s (metros acumulados), total} */
  function linhasDaRua(idx, ruaNorm) {
    if (!idx.cacheLinhas) idx.cacheLinhas = new Map();
    if (idx.cacheLinhas.has(ruaNorm)) return idx.cacheLinhas.get(ruaNorm);
    const viz = new Map();
    function liga(u, v, e, c) { if (!viz.has(u)) viz.set(u, []); viz.get(u).push([v, e, c]); }
    nomesQueBatem(idx, ruaNorm).forEach(function (i) {
      (idx.porNome.get(i) || []).forEach(function (e) {
        const a = idx.ruas.arestas[e];
        liga(a[0], a[1], e, a[2]); liga(a[1], a[0], e, a[2]);
      });
    });
    // menor caminho dentro do trecho (poucos nos: busca simples basta)
    function distancias(origem) {
      const d = new Map([[origem, 0]]), veio = new Map(), aberto = new Set([origem]);
      while (aberto.size) {
        let u = null;
        aberto.forEach(function (v) { if (u === null || d.get(v) < d.get(u)) u = v; });
        aberto.delete(u);
        viz.get(u).forEach(function (t) {
          const nd = d.get(u) + t[2];
          if (!d.has(t[0]) || nd < d.get(t[0]) - 1e-9) { d.set(t[0], nd); veio.set(t[0], [u, t[1]]); aberto.add(t[0]); }
        });
      }
      return { d: d, veio: veio };
    }
    function maisLonge(r) { let m = null; r.d.forEach(function (x, k) { if (m === null || x > r.d.get(m)) m = k; }); return m; }
    const visto = new Set(), linhas = [];
    viz.forEach(function (_, n0) {
      if (visto.has(n0)) return;
      const r0 = distancias(n0);
      r0.d.forEach(function (_, k) { visto.add(k); });
      // o caminho mais comprido do trecho (duas buscas) vira a linha da rua
      const ini = maisLonge(r0), r = distancias(ini), fim = maisLonge(r);
      const passos = [];
      for (let w = fim; w !== ini; w = r.veio.get(w)[0]) passos.push([r.veio.get(w)[0], r.veio.get(w)[1]]);
      passos.reverse();
      if (!passos.length) passos.push([idx.ruas.arestas[viz.get(ini)[0][1]][0], viz.get(ini)[0][1]]);
      const L = { x: [], y: [] };
      function poe(i) {
        const n = L.x.length;
        if (n && Math.abs(L.x[n - 1] - idx.x[i]) < 1e-6 && Math.abs(L.y[n - 1] - idx.y[i]) < 1e-6) return;
        L.x.push(idx.x[i]); L.y.push(idx.y[i]);
      }
      passos.forEach(function (p) {
        const l = idx.linhas[p[1]];
        if (idx.ruas.arestas[p[1]][0] === p[0]) l.forEach(poe);
        else for (let k = l.length - 1; k >= 0; k--) poe(l[k]);
      });
      linhas.push(L);
    });
    // junta trechos com pontas proximas (praca ou rotatoria no meio da rua)
    for (let mudou = true; mudou;) {
      mudou = false;
      for (let i = 0; i < linhas.length && !mudou; i++) {
        for (let j = i + 1; j < linhas.length && !mudou; j++) {
          const A = linhas[i], B = linhas[j], ua = A.x.length - 1, ub = B.x.length - 1;
          let m = null;
          [[0, true], [ua, false]].forEach(function (pa) {
            [[0, false], [ub, true]].forEach(function (pb) {
              const d = Math.hypot(A.x[pa[0]] - B.x[pb[0]], A.y[pa[0]] - B.y[pb[0]]);
              if (!m || d < m.d) m = { d: d, virA: pa[1], virB: pb[1] };
            });
          });
          if (m.d >= JUNTA_PONTAS_M) continue;
          const ax = m.virA ? A.x.slice().reverse() : A.x, ay = m.virA ? A.y.slice().reverse() : A.y;
          const bx = m.virB ? B.x.slice().reverse() : B.x, by = m.virB ? B.y.slice().reverse() : B.y;
          linhas[i] = { x: ax.concat(bx), y: ay.concat(by) };
          linhas.splice(j, 1);
          mudou = true;
        }
      }
    }
    linhas.forEach(function (L) {
      L.s = [0];
      for (let k = 1; k < L.x.length; k++) L.s.push(L.s[k - 1] + Math.hypot(L.x[k] - L.x[k - 1], L.y[k] - L.y[k - 1]));
      L.total = L.s[L.s.length - 1];
    });
    idx.cacheLinhas.set(ruaNorm, linhas);
    return linhas;
  }

  /* onde o ponto cai na linha: s em metros desde o inicio e d = distancia ate a linha */
  function projetaNaLinha(L, lat, lon) {
    const p = xy(lat, lon);
    let m = null;
    for (let k = 0; k + 1 < L.x.length; k++) {
      const r = distSegmento(p[0], p[1], L.x[k], L.y[k], L.x[k + 1], L.y[k + 1]);
      if (!m || r.d < m.d) m = { d: r.d, s: L.s[k] + r.t * (L.s[k + 1] - L.s[k]) };
    }
    return m || { d: Infinity, s: 0 };
  }

  function pontoNaLinha(L, s) {
    s = Math.max(0, Math.min(L.total, s));
    let k = 0;
    while (k + 2 < L.s.length && L.s[k + 1] < s) k++;
    const seg = L.s[k + 1] - L.s[k], t = seg ? (s - L.s[k]) / seg : 0;
    return { lat: (L.y[k] + t * (L.y[k + 1] - L.y[k])) / MY, lon: (L.x[k] + t * (L.x[k + 1] - L.x[k])) / MX };
  }

  function numeroDe(v) { const n = parseInt(v, 10); return isFinite(n) && n > 0 ? n : null; }

  function soDigitos(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }

  /* mesmo CEP, ou mesmo bairro (rua longa tem um CEP por faixa de numero);
     sem bairro de um dos lados, quem decide e a distancia ate a linha */
  function mesmaRegiao(a, b) {
    const ca = soDigitos(a.cep), cb = soDigitos(b.cep);
    if (ca && cb && ca === cb) return true;
    if (a.bairro && b.bairro) return normaliza(a.bairro) === normaliza(b.bairro);
    return true;
  }

  /* marcas: [{s, n}] da mesma linha; devolve {s, como, de, ate} */
  function interpola(marcas, n, total) {
    const porN = new Map();
    marcas.forEach(function (m) { if (!porN.has(m.n)) porN.set(m.n, []); porN.get(m.n).push(m.s); });
    const u = Array.from(porN.keys()).sort(function (a, b) { return a - b; }).map(function (k) {
      const v = porN.get(k);
      return { n: k, s: v.reduce(function (a, b) { return a + b; }, 0) / v.length };
    });
    function limita(s) { return Math.max(0, Math.min(total, s)); }
    const igual = u.find(function (x) { return x.n === n; });
    if (igual) return { s: igual.s, como: 'mesmo', de: n, ate: n };
    let lo = null, hi = null;
    u.forEach(function (x) { if (x.n < n) lo = x; else if (!hi) hi = x; });
    if (lo && hi) return { s: lo.s + (hi.s - lo.s) * (n - lo.n) / (hi.n - lo.n), como: 'entre', de: lo.n, ate: hi.n };
    const ref = lo || hi;
    if (u.length === 1) {
      // um vizinho so: numero = metros, no sentido em que o inicio da numeracao cai perto de uma ponta
      const dir = Math.abs(ref.s - ref.n) <= Math.abs(total - ref.s - ref.n) ? 1 : -1;
      return { s: limita(ref.s + dir * (n - ref.n)), como: 'uma', de: ref.n, ate: ref.n };
    }
    // fora da faixa conhecida: sentido dos dois vizinhos mais proximos, de 0,5 a 3 m por numero
    const par = lo ? u.slice(-2) : u.slice(0, 2);
    let b = (par[1].s - par[0].s) / (par[1].n - par[0].n);
    b = (b < 0 ? -1 : 1) * Math.min(3, Math.max(0.5, Math.abs(b)));
    return { s: limita(ref.s + b * (n - ref.n)), como: 'fora', de: ref.n, ate: ref.n };
  }

  /* onde fica o numero do alvo na rua escrita, pelas referencias da mesma rua.
     alvo: {ruaNorm, numero, bairro, cep, pinos}; refs: [{ruaNorm, numero, bairro, cep, lat, lon}]
     devolve {lat, lon, como: mesmo | entre | fora | uma, de, ate, refs} ou null */
  function porNumero(idx, alvo, refs) {
    const n = numeroDe(alvo.numero);
    if (!n) return null;
    const linhas = linhasDaRua(idx, alvo.ruaNorm);
    if (!linhas.length) return null;
    const nome = nucleoNome(alvo.ruaNorm);
    const validas = (refs || []).filter(function (r) {
      return numeroDe(r.numero) && r.lat != null && r.lon != null && mesmaRegiao(alvo, r) &&
        nomesBatem(nome, nucleoNome(r.ruaNorm || ''));
    });
    if (!validas.length) return null;
    const pin = (alvo.pinos || [])[0];
    let melhor = null;
    linhas.forEach(function (L) {
      const marcas = [];
      validas.forEach(function (r) {
        const pr = projetaNaLinha(L, r.lat, r.lon);
        if (pr.d <= PERTO_DA_LINHA_M) marcas.push({ s: pr.s, n: numeroDe(r.numero) });
      });
      if (!marcas.length) return;
      // mais referencias ganha; empate: o trecho mais perto do pino
      const dPin = pin ? projetaNaLinha(L, pin[0], pin[1]).d : 0;
      if (!melhor || marcas.length > melhor.marcas.length || (marcas.length === melhor.marcas.length && dPin < melhor.dPin)) {
        melhor = { L: L, marcas: marcas, dPin: dPin };
      }
    });
    if (!melhor) return null;
    const est = interpola(melhor.marcas, n, melhor.L.total);
    const p = pontoNaLinha(melhor.L, est.s);
    return { lat: p.lat, lon: p.lon, como: est.como, de: est.de, ate: est.ate, refs: melhor.marcas.length };
  }

  /* distancia (sem arredondar) do ponto ate qualquer trecho da rua escrita */
  function distanciaDaRua(idx, ruaNorm, lat, lon) {
    const p = xy(lat, lon);
    let m = Infinity;
    nomesQueBatem(idx, ruaNorm).forEach(function (i) {
      (idx.porNome.get(i) || []).forEach(function (e) { m = Math.min(m, melhorNaAresta(idx, e, p[0], p[1]).metros); });
    });
    return m;
  }

  /* ---------- grafo, encaixe e matriz de distancias por rua ---------- */

  const A_PE_M = 50; // pontos mais perto que isso: vale estacionar e ir a pe

  function grafo(idx) {
    if (idx.adj) return idx.adj;
    const n = idx.ruas.n, ar = idx.ruas.arestas;
    const ini = new Int32Array(n + 1);
    ar.forEach(function (a) { ini[a[0] + 1]++; if (!a[3]) ini[a[1] + 1]++; });
    for (let i = 0; i < n; i++) ini[i + 1] += ini[i];
    const m = ini[n];
    const para = new Int32Array(m), de = new Int32Array(m), custo = new Float64Array(m);
    const aresta = new Int32Array(m), direto = new Uint8Array(m), pos = ini.slice(0, n);
    function poe(u, v, e, dir, c) { const k = pos[u]++; para[k] = v; de[k] = u; custo[k] = c; aresta[k] = e; direto[k] = dir; }
    ar.forEach(function (a, e) {
      poe(a[0], a[1], e, 1, a[2]);
      if (!a[3]) poe(a[1], a[0], e, 0, a[2]);
    });
    idx.adj = { n: n, ini: ini, para: para, de: de, custo: custo, aresta: aresta, direto: direto };
    return idx.adj;
  }

  /* ---------- ruas fechadas pelo Felipe ("aqui nao passa carro") ----------
     a chave e a posicao das duas pontas da aresta: continua valendo se o mapa for refeito */
  function chaveAresta(idx, e) {
    const a = idx.ruas.arestas[e];
    const p = [a[0], a[1]].map(function (i) { return idx.lat[i].toFixed(6) + ',' + idx.lon[i].toFixed(6); }).sort();
    return p[0] + '|' + p[1];
  }

  function arestasDasChaves(idx, chaves) {
    if (!idx.porChave) {
      idx.porChave = new Map();
      idx.ruas.arestas.forEach(function (_, e) {
        const k = chaveAresta(idx, e);
        if (!idx.porChave.has(k)) idx.porChave.set(k, []);
        idx.porChave.get(k).push(e);
      });
    }
    const out = [];
    (chaves || []).forEach(function (k) { (idx.porChave.get(k) || []).forEach(function (e) { out.push(e); }); });
    return out;
  }

  /* aplica a lista de ruas fechadas; devolve true se mudou (o cache de Dijkstra fica velho) */
  function fechaRuas(idx, chaves) {
    const marca = (chaves || []).slice().sort().join(';');
    if ((idx.marcaFechadas || '') === marca) return false;
    idx.marcaFechadas = marca;
    const lista = arestasDasChaves(idx, chaves);
    idx.fechada = lista.length ? new Uint8Array(idx.ruas.arestas.length) : null;
    lista.forEach(function (e) { idx.fechada[e] = 1; });
    return true;
  }

  function encaixa(lat, lon, idx) {
    const fechada = idx.fechada;
    const r = maisPerto(idx, lat, lon, fechada ? function (e) { return !fechada[e]; } : null, 3000);
    if (!r) return null;
    const l = idx.linhas[r.aresta];
    let total = 0, ate = 0;
    for (let s = 0; s + 1 < l.length; s++) {
      const d = Math.hypot(idx.x[l[s + 1]] - idx.x[l[s]], idx.y[l[s + 1]] - idx.y[l[s]]);
      if (s < r.seg) ate += d; else if (s === r.seg) ate += d * r.t;
      total += d;
    }
    const a = idx.ruas.arestas[r.aresta], frac = total ? ate / total : 0;
    return { aresta: r.aresta, a: a[0], b: a[1], dupla: a[3] === 0, frac: frac, seg: r.seg,
      dA: frac * a[2], dB: (1 - frac) * a[2], metros: r.metros, lat: r.lat, lon: r.lon };
  }

  /* devolve distancia e, por no, a ligacao (indice de adj) usada para chegar nele; -1 = partida */
  function dijkstra(adj, fontes, fechada) {
    const dist = new Float64Array(adj.n).fill(Infinity);
    const prev = new Int32Array(adj.n).fill(-1);
    const hd = [], hv = [];
    function sobe(i) {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (hd[p] <= hd[i]) break;
        [hd[p], hd[i]] = [hd[i], hd[p]]; [hv[p], hv[i]] = [hv[i], hv[p]]; i = p;
      }
    }
    function desce(i) {
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < hd.length && hd[l] < hd[m]) m = l;
        if (r < hd.length && hd[r] < hd[m]) m = r;
        if (m === i) break;
        [hd[m], hd[i]] = [hd[i], hd[m]]; [hv[m], hv[i]] = [hv[i], hv[m]]; i = m;
      }
    }
    function poe(d, v) { hd.push(d); hv.push(v); sobe(hd.length - 1); }
    fontes.forEach(function (f) { if (f[1] < dist[f[0]]) { dist[f[0]] = f[1]; poe(f[1], f[0]); } });
    while (hd.length) {
      const d = hd[0], v = hv[0];
      const ud = hd.pop(), uv = hv.pop();
      if (hd.length) { hd[0] = ud; hv[0] = uv; desce(0); }
      if (d > dist[v]) continue;
      for (let k = adj.ini[v]; k < adj.ini[v + 1]; k++) {
        if (fechada && fechada[adj.aresta[k]]) continue;
        const w = adj.para[k], nd = d + adj.custo[k];
        if (nd < dist[w]) { dist[w] = nd; prev[w] = k; poe(nd, w); }
      }
    }
    return { dist: dist, prev: prev };
  }

  /* encaixe e Dijkstra de cada local; cache (Map opcional) guarda por coordenada para refazer rapido */
  function prepara(locais, idx, cache) {
    const adj = grafo(idx);
    return locais.map(function (p) {
      const k = p.lat.toFixed(6) + ',' + p.lon.toFixed(6);
      let c = cache && cache.get(k);
      if (!c) {
        const e = encaixa(p.lat, p.lon, idx);
        let d = null;
        if (e) {
          const f = [[e.b, e.dB]];
          if (e.dupla) f.push([e.a, e.dA]);
          d = dijkstra(adj, f, idx.fechada);
        }
        c = { enc: e, dist: d && d.dist, prev: d && d.prev };
        if (cache) cache.set(k, c);
      }
      return c;
    });
  }

  /* custo de ir de i a j e por onde: 'a' ou 'b' (no de chegada), 'mesma' (mesma rua), 'reta' */
  function perna(ii, ij, pi, pj) {
    const ei = ii.enc, ej = ij.enc, reta = metros(pi.lat, pi.lon, pj.lat, pj.lon);
    let c = Infinity, via = 'reta';
    if (ii.dist && ej) {
      const ca = ii.dist[ej.a] + ej.dA;
      if (ca < c) { c = ca; via = 'a'; }
      if (ej.dupla && ii.dist[ej.b] + ej.dB < c) { c = ii.dist[ej.b] + ej.dB; via = 'b'; }
      if (ej.aresta === ei.aresta) {
        if (ej.frac >= ei.frac && ej.dA - ei.dA < c) { c = ej.dA - ei.dA; via = 'mesma'; }
        if (ei.dupla && Math.abs(ej.dA - ei.dA) < c) { c = Math.abs(ej.dA - ei.dA); via = 'mesma'; }
      }
    }
    if (!isFinite(c)) { c = reta * FATOR_RUA; via = 'reta'; }
    if (reta < A_PE_M && reta < c) { c = reta; via = 'reta'; }
    return { c: c, via: via };
  }

  /* matriz dirigida em metros; locais[0] = partida */
  function matriz(locais, idx, cache, info) {
    const inf = info || prepara(locais, idx, cache);
    return locais.map(function (pi, i) {
      const linha = new Float64Array(locais.length);
      locais.forEach(function (pj, j) { if (i !== j) linha[j] = perna(inf[i], inf[j], pi, pj).c; });
      return linha;
    });
  }

  /* desenho do caminho pelas ruas de i ate j: [lat, lon, lat, lon, ...] */
  function caminho(idx, ii, ij, pi, pj) {
    const adj = grafo(idx), via = perna(ii, ij, pi, pj).via, ei = ii.enc, ej = ij.enc;
    const out = [pi.lat, pi.lon];
    function poe(k) { out.push(idx.lat[k], idx.lon[k]); }
    if (via === 'reta' || !ei || !ej) { out.push(pj.lat, pj.lon); return arredonda(out); }
    out.push(ei.lat, ei.lon);
    if (via === 'mesma') {
      const l = idx.linhas[ei.aresta];
      if (ej.frac >= ei.frac) for (let s = ei.seg + 1; s <= ej.seg; s++) poe(l[s]);
      else for (let s = ei.seg; s > ej.seg; s--) poe(l[s]);
    } else {
      const ligacoes = [];
      let v = via === 'a' ? ej.a : ej.b, guarda = 0;
      while (ii.prev[v] >= 0 && guarda++ < adj.n) { ligacoes.push(ii.prev[v]); v = adj.de[ii.prev[v]]; }
      const l0 = idx.linhas[ei.aresta];
      if (v === ei.b) for (let s = ei.seg + 1; s < l0.length; s++) poe(l0[s]);
      else for (let s = ei.seg; s >= 0; s--) poe(l0[s]);
      ligacoes.reverse().forEach(function (k) {
        const l = idx.linhas[adj.aresta[k]];
        if (adj.direto[k]) for (let s = 1; s < l.length; s++) poe(l[s]);
        else for (let s = l.length - 2; s >= 0; s--) poe(l[s]);
      });
      const l1 = idx.linhas[ej.aresta];
      if (via === 'a') for (let s = 1; s <= ej.seg; s++) poe(l1[s]);
      else for (let s = l1.length - 2; s > ej.seg; s--) poe(l1[s]);
    }
    out.push(ej.lat, ej.lon, pj.lat, pj.lon);
    return arredonda(out);
  }

  function arredonda(v) { return v.map(function (x) { return Math.round(x * 1e6) / 1e6; }); }

  /* ---------- ordem da rota ---------- */

  function soltos(pontos, maiorDezenaEntregue) {
    const s = new Set();
    pontos.forEach(function (p) { if (p.dezena != null && p.dezena < (maiorDezenaEntregue || 0)) s.add(p.id); });
    return s;
  }

  /* dezena que vale na regra dos sacos para cada local (0 = partida, i+1 = pontos[i]) */
  function dezenasDaRota(pontos, opcoes) {
    const sl = opcoes.soltos || new Set();
    return [null].concat(pontos.map(function (p) {
      return opcoes.sacos && p.dezena != null && !sl.has(p.id) ? p.dezena : null;
    }));
  }

  function valida(r, dz) {
    let ult = 0;
    for (let i = 0; i < r.length; i++) {
      const d = dz[r[i]];
      if (d == null) continue;
      if (d < ult) return false;
      ult = d;
    }
    return true;
  }

  function custoRota(M, r) {
    let c = 0;
    for (let i = 0; i + 1 < r.length; i++) c += M[r[i]][r[i + 1]];
    return c;
  }

  function sorteio(semente) {
    let a = semente >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function constroi(M, dz, rnd) {
    const r = [0], resta = new Set();
    for (let i = 1; i < M.length; i++) resta.add(i);
    let atual = 0;
    while (resta.size) {
      let menor = Infinity;
      resta.forEach(function (v) { if (dz[v] != null && dz[v] < menor) menor = dz[v]; });
      const cand = [];
      resta.forEach(function (v) { if (dz[v] == null || dz[v] === menor) cand.push(v); });
      cand.sort(function (a, b) { return M[atual][a] - M[atual][b]; });
      const v = cand[Math.min(cand.length - 1, Math.floor(rnd() * rnd() * 3))];
      r.push(v); resta.delete(v); atual = v;
    }
    return r;
  }

  function melhora(M, r, dz) {
    let c = custoRota(M, r), mudou = true;
    while (mudou) {
      mudou = false;
      const m = r.length, F = new Float64Array(m), B = new Float64Array(m);
      for (let k = 1; k < m; k++) { F[k] = F[k - 1] + M[r[k - 1]][r[k]]; B[k] = B[k - 1] + M[r[k]][r[k - 1]]; }
      dois: for (let i = 1; i < m - 1; i++) {
        for (let j = i + 1; j < m; j++) {
          let d = M[r[i - 1]][r[j]] - M[r[i - 1]][r[i]] + (B[j] - B[i]) - (F[j] - F[i]);
          if (j + 1 < m) d += M[r[i]][r[j + 1]] - M[r[j]][r[j + 1]];
          if (d > -1e-6) continue;
          const nr = r.slice(0, i).concat(r.slice(i, j + 1).reverse(), r.slice(j + 1));
          if (!valida(nr, dz)) continue;
          r = nr; c = custoRota(M, r); mudou = true;
          break dois;
        }
      }
      if (mudou) continue;
      ou: for (let len = 1; len <= 3; len++) {
        for (let i = 1; i + len <= r.length; i++) {
          const s0 = r[i], s1 = r[i + len - 1], ant = r[i - 1], prox = i + len < r.length ? r[i + len] : -1;
          const tira = prox >= 0 ? M[ant][prox] - M[ant][s0] - M[s1][prox] : -M[ant][s0];
          const resto = r.slice(0, i).concat(r.slice(i + len));
          for (let p = 1; p <= resto.length; p++) {
            if (p === i) continue;
            const x = resto[p - 1], y = p < resto.length ? resto[p] : -1;
            const poe = y >= 0 ? M[x][s0] + M[s1][y] - M[x][y] : M[x][s0];
            if (tira + poe > -1e-6) continue;
            const nr = resto.slice(0, p).concat(r.slice(i, i + len), resto.slice(p));
            if (!valida(nr, dz)) continue;
            r = nr; c = custoRota(M, r); mudou = true;
            break ou;
          }
        }
      }
    }
    return { ordem: r, metros: c };
  }

  /* Regra dos sacos com bom senso: entrega de dezena futura que fica no caminho
     (desvio ate `limite` metros) e economiza distancia e feita na passagem.
     O ponto antecipado fica livre da regra. */
  function pegaNoCaminho(M, r, dz, limite) {
    dz = dz.slice();
    const pegos = [];
    let mudou = true;
    while (mudou) {
      mudou = false;
      for (let j = 2; j < r.length && !mudou; j++) {
        const v = r[j];
        if (dz[v] == null) continue;
        const ant = r[j - 1], prox = j + 1 < r.length ? r[j + 1] : -1;
        const ganho = M[ant][v] + (prox >= 0 ? M[v][prox] - M[ant][prox] : 0);
        for (let i = 1; i < j && !mudou; i++) {
          const x = r[i - 1], y = r[i];
          const extra = M[x][v] + M[v][y] - M[x][y];
          if (extra <= limite && extra < ganho - 1) {
            r = r.slice(0, i).concat([v], r.slice(i, j), r.slice(j + 1));
            dz[v] = null; pegos.push(v); mudou = true;
          }
        }
      }
    }
    return { ordem: r, dz: dz, pegos: pegos };
  }

  /* rota aberta a partir do local 0; devolve indices de M */
  function otimiza(M, dz, opcoes) {
    const o = opcoes || {};
    if (M.length <= 2) return { ordem: M.length === 2 ? [0, 1] : [0], metros: M.length === 2 ? M[0][1] : 0, pegos: [] };
    const rnd = sorteio(o.semente || 11);
    let melhor = null;
    const recomecos = o.recomecos || 30;
    for (let k = 0; k < recomecos; k++) {
      const r = melhora(M, constroi(M, dz, k === 0 ? function () { return 0; } : rnd), dz);
      if (!melhor || r.metros < melhor.metros) melhor = r;
    }
    melhor.pegos = [];
    const limite = o.pegaNoCaminho == null ? 80 : o.pegaNoCaminho;
    if (limite > 0 && dz.some(function (d) { return d != null; })) {
      const p = pegaNoCaminho(M, melhor.ordem, dz, limite);
      if (p.pegos.length) {
        const r = melhora(M, p.ordem, p.dz);
        if (r.metros < melhor.metros) { r.pegos = p.pegos; melhor = r; }
      }
    }
    return melhor;
  }

  /* ---------- Google Maps ---------- */

  const CIDADE = 'Governador Valadares - MG';

  function destinoMaps(ponto, conferencia, correcao) {
    if (correcao) return correcao[0].toFixed(7) + ',' + correcao[1].toFixed(7);
    const st = conferencia && conferencia.status;
    if ((st && st !== 'ok') || ponto.lat == null || ponto.lon == null) {
      const partes = [ponto.enderecoTexto];
      if (ponto.bairro) partes.push(ponto.bairro);
      partes.push(CIDADE);
      if (ponto.cep) partes.push(ponto.cep);
      return encodeURIComponent(partes.join(', '));
    }
    return ponto.lat.toFixed(7) + ',' + ponto.lon.toFixed(7);
  }

  function linksMaps(destinos) {
    const links = [];
    for (let i = 0; i < destinos.length; i += 10) {
      const bloco = destinos.slice(i, i + 10), fim = bloco.pop();
      let url = 'https://www.google.com/maps/dir/?api=1&destination=' + fim + '&travelmode=driving';
      if (bloco.length) url += '&waypoints=' + bloco.join('%7C');
      links.push(url);
    }
    return links;
  }

  /* ---------- pedidos da tela (usado pelo worker e, sem worker, pela propria pagina) ---------- */

  /* confere os pinos e, nos suspeitos, estima a posicao pelo numero da casa.
     msg.pontos: [{id, ruaNorm, numero, bairro, cep, pinos}]
     msg.refs: pinos bons guardados de outros dias [{ruaNorm, numero, bairro, cep, lat, lon}]
     msg.correcoes: {id: [lat, lon, origem]}; origem 'm' = tocada no mapa, 'n' = aceita pelo numero.
     Correcao sem origem em cima da linha da rua veio do antigo "Usar a rua escrita"
     (ponto da rua mais perto do pino errado): volta em `antigas` para sair de uso. */
  function conferir(msg, idx) {
    const pontos = msg.pontos || [], cor = msg.correcoes || {};
    const conf = pontos.map(function (p) { return conferePino(p, idx); });
    const porId = new Map(pontos.map(function (p) { return [p.id, p]; }));
    const refs = (msg.refs || []).slice(), antigas = [], valem = new Set();
    Object.keys(cor).forEach(function (id) {
      const v = cor[id], partes = id.split('|');
      if (!Array.isArray(v) || partes.length !== 2 || partes[0] === 'sn') return;
      if (v.length < 3 && distanciaDaRua(idx, partes[0], v[0], v[1]) < 0.05) { antigas.push(id); return; }
      valem.add(id);
      if (v[2] === 'n') return; // estimativa nao vira referencia
      const p = porId.get(id) || {};
      refs.push({ ruaNorm: partes[0], numero: partes[1], bairro: p.bairro, cep: p.cep, lat: v[0], lon: v[1] });
    });
    pontos.forEach(function (p, i) {
      const c = conf[i];
      if (c.status === 'ok' && c.metros <= PINO_BOM_M && p.numero && !valem.has(p.id)) {
        refs.push({ ruaNorm: p.ruaNorm, numero: p.numero, bairro: p.bairro, cep: p.cep, lat: c.pin[0], lon: c.pin[1] });
      }
    });
    conf.forEach(function (c, i) {
      if (c.status === 'ok' || c.status === 'sem_rua') return;
      const n = porNumero(idx, pontos[i], refs);
      if (n) c.numero = n;
    });
    return { conf: conf, antigas: antigas };
  }

  function atende(msg, idx, cache) {
    if (msg.tipo === 'conferir') return conferir(msg, idx);
    if (msg.tipo === 'rota') {
      if (fechaRuas(idx, msg.fechadas) && cache) cache.clear();
      if (cache && cache.size > 400) cache.clear();
      const locais = [msg.partida].concat(msg.pontos.map(function (p) { return { lat: p.lat, lon: p.lon }; }));
      const info = prepara(locais, idx, cache);
      const M = matriz(locais, idx, null, info);
      const dz = dezenasDaRota(msg.pontos, { sacos: !!msg.sacos, soltos: new Set(msg.soltos || []) });
      const r = otimiza(M, dz, { recomecos: msg.recomecos || 30, pegaNoCaminho: msg.pegaNoCaminho });
      const trechos = r.ordem.slice(1).map(function (v, k) { return M[r.ordem[k]][v]; });
      const caminhos = r.ordem.slice(1).map(function (v, k) {
        const u = r.ordem[k];
        return caminho(idx, info[u], info[v], locais[u], locais[v]);
      });
      return { ordem: r.ordem, metros: r.metros, trechos: trechos, pegos: r.pegos, caminhos: caminhos };
    }
    throw new Error('pedido desconhecido: ' + msg.tipo);
  }

  const Nucleo = {
    atende: atende, A_PE_M: A_PE_M, prepara: prepara, chaveAresta: chaveAresta, arestasDasChaves: arestasDasChaves, fechaRuas: fechaRuas, caminho: caminho, grafo: grafo, encaixa: encaixa, matriz: matriz, soltos: soltos,
    dezenasDaRota: dezenasDaRota, valida: valida, custoRota: custoRota, otimiza: otimiza,
    destinoMaps: destinoMaps, linksMaps: linksMaps,
    RAIO_SUSPEITO_M: RAIO_SUSPEITO_M, RAIO_SN_M: RAIO_SN_M, FATOR_RUA: FATOR_RUA, RETANGULO: RETANGULO,
    normaliza: normaliza, nucleoNome: nucleoNome, nomesBatem: nomesBatem, separaEndereco: separaEndereco,
    lePlanilha: lePlanilha, metros: metros, dentroDaArea: dentroDaArea, dezenaDe: dezenaDe, agrupa: agrupa,
    indiceRuas: indiceRuas, maisPerto: maisPerto, conferePino: conferePino, nomeDaAresta: nomeDaAresta,
    xy: xy, MX: MX, MY: MY,
    linhasDaRua: linhasDaRua, projetaNaLinha: projetaNaLinha, pontoNaLinha: pontoNaLinha, porNumero: porNumero,
    distanciaDaRua: distanciaDaRua, conferir: conferir, PINO_BOM_M: PINO_BOM_M
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Nucleo;
  else raiz.Nucleo = Nucleo;
})(typeof self !== 'undefined' ? self : this);
