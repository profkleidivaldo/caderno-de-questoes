/* Leitor de provas no navegador. Port fiel do ingest.py: mesmas regras, mesmos ids de questão. */
(function () {
  'use strict';

  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const contar = (t, p) => (p ? t.split(p).length - 1 : 0);

  // ---------------------------------------------------------- taxonomia
  function carregarTaxonomia() {
    const bruto = ((window.TAXONOMIA || {}).areas) || {};
    const tax = {};
    for (const [aid, a] of Object.entries(bruto)) {
      const subs = {};
      for (const [sid, s] of Object.entries(a.subareas || {})) subs[sid] = { nome: s.nome, palavras: (s.palavras || []).map(norm) };
      tax[aid] = { nome: a.nome, titulos: (a.titulos || []).map(norm), palavras: (a.palavras || []).map(norm), subareas: subs };
    }
    return tax;
  }
  function areaDoCabecalho(linha, tax) {
    const t = linha.trim();
    if (!t || t.length > 70 || t !== t.toUpperCase() || !/[A-ZÀ-Ý]{4}/.test(t)) return null;
    const n = norm(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    let melhor = null;
    for (const [aid, a] of Object.entries(tax)) {
      for (const titulo of a.titulos) {
        if (n === titulo || n.endsWith(' ' + titulo) || n.startsWith(titulo + ' ')) {
          if (!melhor || titulo.length > melhor[1]) melhor = [aid, titulo.length];
        }
      }
    }
    return melhor ? melhor[0] : null;
  }
  function classificarTexto(texto, tax) {
    const t = norm(texto);
    let melhor = [null, null, 0];
    for (const [aid, a] of Object.entries(tax)) {
      const base = a.palavras.reduce((s, p) => s + contar(t, p), 0);
      let sub = [null, 0];
      for (const [sid, s] of Object.entries(a.subareas)) {
        const pts = s.palavras.reduce((x, p) => x + contar(t, p), 0);
        if (pts > sub[1]) sub = [sid, pts];
      }
      const total = base + sub[1];
      if (total > melhor[2]) melhor = [aid, sub[0], total];
    }
    return melhor;
  }
  function classificarQuestao(q, tax) {
    const corpo = q.enunciado + ' ' + (q.texto_apoio || '') + ' ' + Object.values(q.alternativas || {}).join(' ');
    const [area, sub, pts] = classificarTexto(corpo, tax);
    return pts < 1 ? ['nao_classificada', null] : [area, sub];
  }

  // ---------------------------------------------------------- extração
  const RE_ALT = /^\s*(?:\(([A-Ea-e])\)|([A-Ea-e])\s*[\)\.\-–])\s*(.*)$/;
  const RE_QUEST_A = /^\s*QUEST[ÃA]O\s+(\d{1,3})\b/i;
  const RE_QUEST_B = /^\s*(\d{1,3})\s*[\.\)\-–]\s*(\S.*)?$/;
  const RE_FAIXA = /quest[õo]es?\s*(?:de\s*)?(\d{1,3})\s*(?:a|ao|à|e|até)\s*(\d{1,3})/i;
  const RE_APOIO_PALAVRA = /\b(texto|textos|leia|leitura|consider|respond|base)/i;
  const RE_RUIDO = [/^(p[áa]gina|p[áa]g\.?)\s*\d+(\s*(de|\/)\s*\d+)?$/i, /^\d+\s*(de|\/)\s*\d+$/, /pciconcursos/i];

  function limpar(texto) {
    const linhas = texto.replace(/\f/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
    const cont = new Map();
    for (const l of linhas) { const k = l.trim(); if (k.length >= 8) cont.set(k, (cont.get(k) || 0) + 1); }
    const out = [];
    for (const l of linhas) {
      const k = l.trim();
      if (RE_RUIDO.some((r) => r.test(k))) continue;
      if ((cont.get(k) || 0) >= 4 && !RE_ALT.test(k) && !RE_QUEST_A.test(k)) continue;
      out.push(l);
    }
    return out;
  }
  function juntar(linhas) {
    const pars = []; let atual = '';
    for (let l of linhas) {
      l = l.trim();
      if (!l) { if (atual) { pars.push(atual); atual = ''; } continue; }
      if (atual.endsWith('-') && /^\p{Ll}/u.test(l)) atual = atual.slice(0, -1) + l;
      else atual = (atual + ' ' + l).trim();
    }
    if (atual) pars.push(atual);
    return pars.join('\n\n');
  }
  function dividirEmBlocos(linhas, tax) {
    const preambulo = [], blocos = [], avisos = [];
    let esperado = 1, secao = null, atual = null;
    for (const l of linhas) {
      const cab = areaDoCabecalho(l, tax);
      if (cab) { secao = cab; continue; }
      let m = l.match(RE_QUEST_A), n = null, resto = '';
      if (m) {
        n = parseInt(m[1], 10);
        if (atual === null && n !== esperado && n !== 1) n = null;
        else if (atual !== null && !(esperado <= n && n <= esperado + 3)) n = null;
        if (n !== null && n > esperado) avisos.push(`questões ${esperado}–${n - 1} não encontradas no PDF (salto de numeração)`);
      } else {
        m = l.match(RE_QUEST_B);
        if (m && parseInt(m[1], 10) === esperado) { n = esperado; resto = m[2] || ''; }
      }
      if (n !== null) {
        atual = { numero: n, linhas: resto ? [resto] : [], secao };
        blocos.push(atual); esperado = n + 1;
      } else if (atual === null) preambulo.push(l);
      else atual.linhas.push(l);
    }
    return { preambulo, blocos, avisos };
  }
  function achaApoio(linhas, aPartir) {
    for (let j = aPartir || 0; j < linhas.length; j++) {
      const m = linhas[j].match(RE_FAIXA);
      if (m && RE_APOIO_PALAVRA.test(linhas[j])) return [j, [parseInt(m[1], 10), parseInt(m[2], 10)]];
    }
    return [null, null];
  }
  function parseBloco(bloco) {
    const linhas = bloco.linhas;
    const cands = [];
    linhas.forEach((l, i) => { const m = l.match(RE_ALT); if (m) cands.push([i, (m[1] || m[2]).toUpperCase(), m[3]]); });
    let seq = null;
    for (let k = cands.length - 1; k >= 0 && !seq; k--) {
      if (cands[k][1] !== 'A') continue;
      const achada = [cands[k]]; let pos = k;
      for (const letra of 'BCDE') {
        let prox = -1;
        for (let x = pos + 1; x < cands.length; x++) if (cands[x][1] === letra) { prox = x; break; }
        if (prox < 0) break;
        achada.push(cands[prox]); pos = prox;
      }
      if (achada.length >= 4) seq = achada;
    }
    let apoio = null;
    if (!seq) {
      let corpo = linhas;
      const [j, faixa] = achaApoio(corpo);
      if (j !== null) { apoio = [faixa, corpo.slice(j)]; corpo = corpo.slice(0, j); }
      return [{ numero: bloco.numero, enunciado: juntar(corpo), alternativas: null, secao: bloco.secao }, apoio];
    }
    const enun = juntar(linhas.slice(0, seq[0][0]));
    let fim = linhas.length;
    const [j, faixa] = achaApoio(linhas, seq[seq.length - 1][0]);
    if (j !== null) { apoio = [faixa, linhas.slice(j)]; fim = j; }
    const alts = {};
    seq.forEach(([i, letra, resto], idx) => {
      const f = idx + 1 < seq.length ? seq[idx + 1][0] : fim;
      alts[letra] = juntar([resto].concat(linhas.slice(i + 1, f))).replace(/\n\n/g, ' ');
    });
    return [{ numero: bloco.numero, enunciado: enun, alternativas: alts, secao: bloco.secao }, apoio];
  }

  // ---------------------------------------------------------- gabarito
  function resposta(tok) {
    if (/^[A-E]$/.test(tok)) return tok;
    const u = tok.toUpperCase();
    if (['ANULADA', 'ANULADO', 'ANULADAS', 'ANUL'].includes(u)) return 'ANULADA';
    if (tok === 'CERTO') return 'C';
    if (tok === 'ERRADO') return 'E';
    return null;
  }
  function parseGabarito(texto) {
    const toks = texto.match(/[A-Za-zÀ-ÿ]+|\d+/g) || [];
    const it = toks.map((t) => {
      if (/^\d+$/.test(t)) return ['n', parseInt(t, 10)];
      const r = resposta(t);
      return r ? ['r', r] : ['x', t];
    });
    const pares = []; const n = it.length; let i = 0;
    while (i < n) {
      if (it[i][0] !== 'n') { i++; continue; }
      let j = i;
      while (j + 1 < n && it[j + 1][0] === 'n' && it[j + 1][1] === it[j][1] + 1) j++;
      const tam = j - i + 1;
      let k = j + 1;
      while (k < n && it[k][0] === 'x' && k - j <= 3) k++;
      const seg = it.slice(k, k + tam);
      if (tam >= 3 && seg.length === tam && seg.every((s) => s[0] === 'r')) {
        for (let x = 0; x < tam; x++) pares.push([it[i + x][1], seg[x][1]]);
        i = k + tam; continue;
      }
      if (j + 1 < n && it[j + 1][0] === 'r') { pares.push([it[j][1], it[j + 1][1]]); i = j + 2; continue; }
      i = j + 1;
    }
    const gab = {}; const conflitos = new Set();
    for (const [num, resp] of pares) {
      if (num < 1 || num > 300) continue;
      if (num in gab && gab[num] !== resp) conflitos.add(num);
      if (!(num in gab)) gab[num] = resp;
    }
    return { gab, conflitos: [...conflitos].sort((a, b) => a - b) };
  }

  // ---------------------------------------------------------- id estável (SHA-1 síncrono, igual ao do Python)
  function sha1(str) {
    const m = new TextEncoder().encode(str); const len = m.length;
    const total = ((len + 8) >> 6) + 1; const w = new Uint32Array(total * 16);
    for (let i = 0; i < len; i++) w[i >> 2] |= m[i] << (24 - (i % 4) * 8);
    w[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
    w[total * 16 - 1] = len * 8;
    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const W = new Uint32Array(80);
    for (let b = 0; b < total; b++) {
      for (let t = 0; t < 16; t++) W[t] = w[b * 16 + t];
      for (let t = 16; t < 80; t++) { const x = W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16]; W[t] = (x << 1) | (x >>> 31); }
      let a = h0, bb = h1, c = h2, d = h3, e = h4;
      for (let t = 0; t < 80; t++) {
        let f, k;
        if (t < 20) { f = (bb & c) | (~bb & d); k = 0x5A827999; }
        else if (t < 40) { f = bb ^ c ^ d; k = 0x6ED9EBA1; }
        else if (t < 60) { f = (bb & c) | (bb & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = bb ^ c ^ d; k = 0xCA62C1D6; }
        const tmp = (((a << 5) | (a >>> 27)) + f + e + k + W[t]) | 0;
        e = d; d = c; c = (bb << 30) | (bb >>> 2); bb = a; a = tmp;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
    }
    return [h0, h1, h2, h3, h4].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  function idQuestao(enunciado, alternativas) {
    const base = norm(enunciado).slice(0, 300) + '|' + Object.keys(alternativas).sort().map((k) => norm(alternativas[k]).slice(0, 80)).join('|');
    return 'q_' + sha1(base).slice(0, 12);
  }

  // ---------------------------------------------------------- prova completa -> rascunhos para revisão
  function lerGabarito(textoProva, textoGab, avisos) {
    if (textoGab && textoGab.trim()) return parseGabarito(textoGab);
    const pos = textoProva.match(/\n\s*GABARITO[^\n]*\n/i);
    const g = pos ? parseGabarito(textoProva.slice(pos.index + pos[0].length)) : { gab: {}, conflitos: [] };
    if (!Object.keys(g.gab).length) avisos.push('Gabarito não encontrado: envie o PDF do gabarito ou cole o texto dele.');
    return g;
  }
  function registraApoio(apoios, faixa, ls) {
    const txt = typeof ls === 'string' ? ls : juntar(ls);
    for (let n = faixa[0]; n <= faixa[1]; n++) apoios[n] = txt;
  }
  function processarProva(textoProva, textoGab, areaForcada) {
    const tax = carregarTaxonomia();
    const linhas = limpar(textoProva);
    const { preambulo, blocos, avisos } = dividirEmBlocos(linhas, tax);
    if (!blocos.length) throw new Error('Nenhuma questão encontrada. O formato deste PDF é diferente do esperado: tente "Ler com IA", "Colar texto" ou digite as questões.');
    const g = lerGabarito(textoProva, textoGab, avisos);
    const apoios = {};
    { const [j, faixa] = achaApoio(preambulo); if (j !== null) registraApoio(apoios, faixa, preambulo.slice(j)); }
    const brutas = [];
    for (const bloco of blocos) {
      const [q, apoioCortado] = parseBloco(bloco);
      if (apoioCortado) registraApoio(apoios, apoioCortado[0], apoioCortado[1]);
      brutas.push(q);
    }
    return montarItens(brutas, apoios, g, areaForcada, avisos);
  }

  // brutas: [{numero, enunciado, alternativas|null, secao?, area_ia?, subarea_ia?}] (vindas da heurística ou da IA)
  function montarItens(brutas, apoios, g, areaForcada, avisos) {
    const tax = carregarTaxonomia();
    const itens = [];
    for (const q of brutas) {
      const num = q.numero; const resp = g.gab[num]; const problemas = [];
      if (g.conflitos.includes(num)) problemas.push('gabarito com respostas conflitantes (preliminar x definitivo?)');
      else if (resp === undefined) problemas.push('sem gabarito');
      let tipo = 'multipla_escolha';
      let alternativas = q.alternativas;
      if (!alternativas || !Object.keys(alternativas).length) {
        if (resp === 'C' || resp === 'E') { alternativas = { C: 'Certo', E: 'Errado' }; tipo = 'certo_errado'; }
        else { alternativas = {}; problemas.push('alternativas não identificadas'); }
      } else {
        if (Object.keys(alternativas).sort().join('') === 'CE') tipo = 'certo_errado';
        if (resp && resp !== 'ANULADA' && !(resp in alternativas)) problemas.push(`gabarito '${resp}' não existe nas alternativas`);
      }
      if ((q.enunciado || '').length < 10) problemas.push('enunciado vazio ou muito curto');
      const d = { numero: num, enunciado: q.enunciado || '', alternativas, gabarito: resp === 'ANULADA' ? null : (resp || null), anulada: resp === 'ANULADA', tipo, secao: q.secao || null, problemas };
      if (apoios[num]) d.texto_apoio = apoios[num];
      let area, sub, origem;
      const corpo = d.enunciado + ' ' + Object.values(d.alternativas).join(' ');
      const iaOk = q.area_ia && tax[q.area_ia];
      if (areaForcada) {
        area = areaForcada; origem = 'manual';
        const [a2, s2] = classificarQuestao(d, tax); sub = a2 === area ? s2 : null;
      } else if (d.secao && d.secao !== 'especificos') {
        area = d.secao; origem = 'cabecalho';
        const [a2, s2] = classificarTexto(corpo, tax); sub = a2 === area ? s2 : null;
      } else if (iaOk) {
        area = q.area_ia; origem = 'ia';
        sub = q.subarea_ia && tax[area].subareas[q.subarea_ia] ? q.subarea_ia : null;
      } else {
        [area, sub] = classificarQuestao(d, tax); origem = 'palavras';
        if (area === 'nao_classificada' && d.secao === 'especificos') area = 'especificos';
      }
      d.area = area; d.subarea = sub; d.area_origem = origem;
      itens.push(d);
    }
    return { itens, avisos };
  }

  window.QCParser = { norm, slug, carregarTaxonomia, classificarQuestao, parseGabarito, processarProva, idQuestao, sha1,
    utils: { limpar, areaDoCabecalho, lerGabarito, registraApoio, montarItens, juntar, RE_QUEST_A, RE_QUEST_B } };
})();
