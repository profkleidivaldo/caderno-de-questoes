/* Caderno de questões: quiz + diagnóstico sobre um banco JSON (gerado por ingest.py). */
(function () {
  'use strict';

  // ------------------------------------------------------------ utilidades
  const $ = (s, r) => (r || document).querySelector(s);
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return n;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    return n;
  }
  const pct = (x) => Math.round(x * 100) + '%';
  const mem = {};
  function lsGet(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : (mem[k] !== undefined ? mem[k] : def); }
    catch (e) { return mem[k] !== undefined ? mem[k] : def; }
  }
  function lsSet(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
  function idb() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open('caderno-questoes', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  async function idbGet(k) {
    try {
      const db = await idb();
      return await new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    } catch (e) { return undefined; }
  }
  async function idbSet(k, v) {
    try {
      const db = await idb();
      await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
      return true;
    } catch (e) { return false; }
  }
  let avisoTimer;
  function aviso(msg) {
    const a = $('#aviso'); a.textContent = msg; a.hidden = false;
    clearTimeout(avisoTimer); avisoTimer = setTimeout(() => { a.hidden = true; }, 4200);
  }

  // ------------------------------------------------------------ estado
  let banco = { areas: {}, provas: [], questoes: [] };
  let hist = lsGet('qc_hist_v1', []);
  let meta = lsGet('qc_meta_v1', { ignorar_provas: [] });
  let idx = new Map();
  let tentativas = new Map();
  const cfg = { modo: 'inteligente', n: 10, banca: '', areas: new Set() };
  let Z = null; // quiz em andamento

  const MODOS = [
    ['inteligente', 'Treino inteligente', 'Prioriza o que você erra e revisa o que já acertou, com intervalos.'],
    ['aleatorio', 'Aleatório', 'Sorteia dentro das áreas escolhidas.'],
    ['erradas', 'Só as que errei', 'Refaz questões cuja última resposta foi errada.'],
    ['novas', 'Ainda não vistas', 'Apenas questões que você nunca respondeu.'],
  ];

  function validaQ(q) {
    return q && typeof q.id === 'string' && typeof q.enunciado === 'string' && q.alternativas && typeof q.alternativas === 'object'
      && (q.anulada || (typeof q.gabarito === 'string' && q.alternativas[q.gabarito] !== undefined));
  }
  function mesclar(dest, src) {
    const ign = new Set(meta.ignorar_provas || []);
    dest.areas = Object.assign({}, dest.areas || {}, src.areas || {});
    const provas = new Map((dest.provas || []).map((p) => [p.id, p]));
    for (const p of src.provas || []) if (!ign.has(p.id)) provas.set(p.id, Object.assign({}, provas.get(p.id), p));
    dest.provas = [...provas.values()];
    const qs = new Map((dest.questoes || []).map((q) => [q.id, q]));
    let novas = 0;
    for (const q of src.questoes || []) {
      if (!validaQ(q) || ign.has(q.prova_id) || qs.has(q.id)) continue;
      qs.set(q.id, q); novas++;
    }
    dest.questoes = [...qs.values()];
    dest.atualizado_em = src.atualizado_em || dest.atualizado_em;
    return novas;
  }
  function reindexar() {
    idx = new Map(banco.questoes.map((q) => [q.id, q]));
    tentativas = new Map();
    for (const h of hist) { if (!tentativas.has(h.q)) tentativas.set(h.q, []); tentativas.get(h.q).push(h); }
    for (const l of tentativas.values()) l.sort((a, b) => a.ts - b.ts);
    $('#marca-sub').textContent = banco.questoes.length + ' questões · ' + banco.provas.length + (banco.provas.length === 1 ? ' prova' : ' provas');
  }
  async function salvarBanco() { const ok = await idbSet('banco', banco); if (!ok) aviso('Banco grande demais para salvar neste navegador. Importe o banco.json de novo na próxima visita.'); }
  function salvarHist() { lsSet('qc_hist_v1', hist); }
  function salvarMeta() { lsSet('qc_meta_v1', meta); }

  const nomeArea = (a) => (banco.areas[a] && banco.areas[a].nome) || a;
  const nomeSub = (a, s) => (s && banco.areas[a] && banco.areas[a].subareas && banco.areas[a].subareas[s]) || s || '';
  const provaDe = (q) => banco.provas.find((p) => p.id === q.prova_id) || {};
  const rotuloProva = (q) => { const p = provaDe(q); return [p.banca, p.orgao, p.ano].filter(Boolean).join(' · ') || p.titulo || q.prova_id; };

  // ------------------------------------------------------------ estatísticas
  const pontos = (h) => (h.ok ? (h.c ? 0.5 : 1) : 0);
  function resumo(lista) {
    const ult = lista.slice().sort((a, b) => a.ts - b.ts).slice(-30);
    const n = ult.length;
    if (!n) return { n: 0, dom: null, acc: null, tmed: null };
    return {
      n,
      dom: ult.reduce((s, h) => s + pontos(h), 0) / n,
      acc: ult.filter((h) => h.ok).length / n,
      tmed: ult.reduce((s, h) => s + (h.t || 0), 0) / n,
    };
  }
  function nivel(r, minimo) {
    if (r.n < (minimo || 5)) return ['t-none', 'Poucos dados'];
    if (r.dom >= 0.75) return ['t-ok', 'Facilidade'];
    if (r.dom >= 0.5) return ['t-warn', 'Em evolução'];
    return ['t-bad', 'Dificuldade'];
  }
  function porAreaSub() {
    const areas = new Map();
    const get = (a) => { if (!areas.has(a)) areas.set(a, { id: a, lista: [], subs: new Map(), total: 0 }); return areas.get(a); };
    for (const q of banco.questoes) get(q.area).total++;
    for (const h of hist) {
      const q = idx.get(h.q); if (!q) continue;
      const A = get(q.area); A.lista.push(h);
      const s = q.subarea || '_';
      if (!A.subs.has(s)) A.subs.set(s, []);
      A.subs.get(s).push(h);
    }
    return [...areas.values()].map((A) => ({
      id: A.id, total: A.total, r: resumo(A.lista),
      subs: [...A.subs.entries()].map(([s, l]) => ({ id: s, r: resumo(l) })),
    }));
  }
  const dominioArea = (stats, a) => { const x = stats.find((s) => s.id === a); return x && x.r.n ? x.r.dom : 0.5; };

  // ------------------------------------------------------------ seleção de questões
  function candidatas() {
    let qs = banco.questoes.filter((q) => !q.anulada && q.gabarito);
    if (cfg.banca) qs = qs.filter((q) => provaDe(q).banca === cfg.banca);
    if (cfg.areas.size) qs = qs.filter((q) => cfg.areas.has(q.area));
    return qs;
  }
  function sortear(itens, pesos, k) {
    const out = []; const it = itens.slice(); const w = pesos.slice();
    while (out.length < k && it.length) {
      const tot = w.reduce((a, b) => a + b, 0);
      let r = Math.random() * tot, i = 0;
      while (i < w.length - 1 && r > w[i]) { r -= w[i]; i++; }
      out.push(it[i]); it.splice(i, 1); w.splice(i, 1);
    }
    return out;
  }
  function montarFila() {
    let qs = candidatas(); const stats = porAreaSub(); const agora = Date.now();
    const ultimaErrada = (q) => { const l = tentativas.get(q.id); return l && !l[l.length - 1].ok; };
    if (cfg.modo === 'erradas') qs = qs.filter(ultimaErrada);
    if (cfg.modo === 'novas') qs = qs.filter((q) => !tentativas.has(q.id));
    let pesos;
    if (cfg.modo === 'inteligente') {
      pesos = qs.map((q) => {
        const l = tentativas.get(q.id) || [];
        let w;
        if (!l.length) w = 1.2;
        else {
          const ult = l[l.length - 1];
          let seq = 0; for (let i = l.length - 1; i >= 0 && l[i].ok; i--) seq++;
          const dias = (agora - ult.ts) / 864e5;
          const intervalo = [0, 1, 3, 7, 16, 35][Math.min(seq, 5)];
          w = !ult.ok ? 4 : (dias >= intervalo ? 1.5 : 0.12);
        }
        return w * (1 + 2 * (1 - dominioArea(stats, q.area)));
      });
    } else pesos = qs.map(() => 1);
    return sortear(qs, pesos, cfg.n);
  }

  // ------------------------------------------------------------ navegação
  const main = $('#app');
  function aba(nome) {
    document.querySelectorAll('.abas a').forEach((a) => { if (a.dataset.aba === nome) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function rota() {
    const h = (location.hash || '#inicio').slice(1);
    if (Z && !Z.fim && h === 'inicio') { return viewQuiz(); }
    if (h === 'diagnostico') { aba('diagnostico'); return viewDiagnostico(); }
    if (h === 'adicionar') { aba('adicionar'); const v = window.QC && window.QC.views.adicionar; return v ? v() : undefined; }
    if (h === 'banco') { aba('banco'); return viewBanco(); }
    aba('inicio');
    if (Z && Z.fim) return viewResultado();
    return viewInicio();
  }
  window.addEventListener('hashchange', rota);

  // ------------------------------------------------------------ início
  function viewInicio() {
    const stats = porAreaSub();
    const total = hist.length;
    const geral = resumo(hist);
    const bancas = [...new Set(banco.provas.map((p) => p.banca).filter(Boolean))].sort();
    const areasComQ = [...new Set(banco.questoes.map((q) => q.area))];
    const contaArea = (a) => banco.questoes.filter((q) => q.area === a && !q.anulada).length;
    const disp = candidatas().length;

    const painelModos = el('div', { class: 'modos' }, MODOS.map(([id, nome, desc]) =>
      el('button', { class: 'modo', type: 'button', 'aria-pressed': String(cfg.modo === id), onclick: () => { cfg.modo = id; viewInicio(); } }, el('b', { text: nome }), el('span', { text: desc }))));
    const chips = el('div', { class: 'chips' }, areasComQ.sort((a, b) => nomeArea(a).localeCompare(nomeArea(b))).map((a) =>
      el('button', { class: 'chip', type: 'button', 'aria-pressed': String(cfg.areas.has(a)), onclick: () => { cfg.areas.has(a) ? cfg.areas.delete(a) : cfg.areas.add(a); viewInicio(); } },
        nomeArea(a), el('small', { text: String(contaArea(a)) }))));
    const selN = el('select', { id: 'cfg-n', onchange: (e) => { cfg.n = +e.target.value; } }, [5, 10, 20, 30, 50].map((n) => el('option', { value: n, selected: cfg.n === n }, n + ' questões')));
    const selB = el('select', { id: 'cfg-banca', onchange: (e) => { cfg.banca = e.target.value; viewInicio(); } },
      el('option', { value: '' }, 'Todas as bancas'), bancas.map((b) => el('option', { value: b, selected: cfg.banca === b }, b)));

    const fracas = stats.filter((s) => s.r.n >= 3).sort((a, b) => a.r.dom - b.r.dom).slice(0, 3).filter((s) => s.r.dom < 0.75);

    main.replaceChildren(
      el('section', { class: 'card' },
        el('h2', { text: 'Seu momento' }),
        total ? el('div', { class: 'grade' },
          metrica(total, 'questões respondidas'),
          metrica(pct(geral.dom), 'domínio nas últimas 30'),
          metrica(new Set(hist.map((h) => new Date(h.ts).toDateString())).size, 'dias de estudo'))
          : el('p', { class: 'muted', text: 'Você ainda não respondeu nenhuma questão. Monte um quiz abaixo; o diagnóstico aparece depois das primeiras respostas.' })),
      fracas.length ? el('section', { class: 'card' },
        el('h3', { text: 'Onde vale reforçar agora' }),
        fracas.map((s) => el('div', { class: 'linha', style: 'justify-content:space-between;padding:6px 0' },
          el('span', {}, el('b', { text: nomeArea(s.id) }), ' ', el('span', { class: 'muted num', text: pct(s.r.dom) + ' de domínio em ' + s.r.n + ' respostas' })),
          el('button', { class: 'btn mini', type: 'button', onclick: () => { cfg.areas = new Set([s.id]); cfg.modo = 'inteligente'; iniciar(); } }, 'Treinar')))) : null,
      el('section', { class: 'card' },
        el('h2', { text: 'Montar quiz' }),
        el('div', { class: 'linha', style: 'flex-direction:column;align-items:stretch;gap:16px' },
          painelModos,
          el('div', {}, el('div', { class: 'muted', style: 'font-size:13px;margin-bottom:8px', text: 'Áreas (nenhuma marcada = todas)' }), chips),
          el('div', { class: 'linha' },
            el('label', { class: 'campo', for: 'cfg-n' }, 'Quantidade', selN),
            el('label', { class: 'campo', for: 'cfg-banca' }, 'Banca', selB)),
          el('div', { class: 'linha' },
            el('button', { class: 'btn primario', type: 'button', disabled: disp === 0, onclick: iniciar }, 'Começar quiz'),
            el('span', { class: 'muted', text: disp + ' questões disponíveis com esses filtros' })))));
  }
  function metrica(v, rot) { return el('div', { class: 'metrica' }, el('b', { text: String(v) }), el('span', { text: rot })); }

  // ------------------------------------------------------------ quiz
  function iniciar() {
    const fila = montarFila();
    if (!fila.length) { aviso('Nenhuma questão encontrada com esses filtros. Troque o modo ou as áreas.'); return viewInicio(); }
    Z = { fila, i: 0, escolha: null, ok: false, chute: false, t0: Date.now(), res: [], sess: Date.now().toString(36), fim: false, confirmado: false };
    location.hash = '#inicio';
    aba('inicio');
    viewQuiz();
  }
  function viewQuiz() {
    const q = Z.fila[Z.i];
    const alts = Object.entries(q.alternativas);
    const nav = (txt, fn, primario) => el('button', { class: 'btn' + (primario ? ' primario' : ''), type: 'button', onclick: fn }, txt);

    const lista = el('div', { class: 'alts', role: 'radiogroup', 'aria-label': 'Alternativas' }, alts.map(([letra, txt]) => {
      const b = el('button', { class: 'alt', type: 'button', role: 'radio', 'aria-checked': String(Z.escolha === letra), 'data-letra': letra, disabled: Z.confirmado, onclick: () => { Z.escolha = letra; viewQuiz(); } },
        el('span', { class: 'bolha', text: letra }), el('span', { class: 'alt-txt', text: txt }));
      if (Z.confirmado) {
        if (letra === q.gabarito) { b.classList.add('certa'); b.append(el('span', { class: 'rotulo', text: 'Correta' })); }
        else if (letra === Z.escolha) { b.classList.add('errada'); b.append(el('span', { class: 'rotulo', text: 'Sua resposta' })); }
      }
      return b;
    }));

    const ultimo = Z.i === Z.fila.length - 1;
    main.replaceChildren(
      el('div', { class: 'quiz-topo' },
        el('span', { class: 'num', text: 'Questão ' + (Z.i + 1) + ' de ' + Z.fila.length }),
        el('button', { class: 'btn mini', type: 'button', onclick: () => { if (Z.res.length) finalizar(); else { Z = null; viewInicio(); } } }, Z.res.length ? 'Encerrar e ver resultado' : 'Cancelar')),
      el('div', { class: 'progresso', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': Z.fila.length, 'aria-valuenow': Z.i }, el('i', { style: 'width:' + (Z.i / Z.fila.length * 100) + '%' })),
      el('article', { class: 'caderno' },
        el('div', { class: 'q-meta', text: [nomeArea(q.area), nomeSub(q.area, q.subarea)].filter(Boolean).join(' › ') + '  ·  ' + rotuloProva(q) }),
        q.texto_apoio ? el('div', { class: 'apoio', text: q.texto_apoio }) : null,
        el('div', { class: 'enun', text: q.enunciado }),
        lista,
        Z.confirmado ? el('div', { class: 'retorno ' + (Z.ok ? 'ok' : 'erro'), text: Z.ok ? 'Certo.' + (Z.chute ? ' Marcada como chute: conta meio ponto no diagnóstico.' : '') : 'Errado. A alternativa correta é ' + q.gabarito + '.' }) : null,
        el('div', { class: 'acoes' },
          Z.confirmado ? el('span') : el('label', { class: 'chute' }, el('input', { type: 'checkbox', id: 'chute', checked: Z.chute, onchange: (e) => { Z.chute = e.target.checked; } }), 'Chutei esta resposta'),
          Z.confirmado ? nav(ultimo ? 'Ver resultado' : 'Próxima', proxima, true) : el('button', { class: 'btn primario', type: 'button', disabled: !Z.escolha, onclick: confirmar }, 'Confirmar'))));
    const foco = main.querySelector(Z.confirmado ? '.acoes .btn' : '.alt');
    if (foco && !Z.escolha) foco.focus({ preventScroll: true });
  }
  function confirmar() {
    const q = Z.fila[Z.i];
    Z.chute = !!($('#chute') && $('#chute').checked);
    Z.ok = Z.escolha === q.gabarito;
    Z.confirmado = true;
    const t = Math.round((Date.now() - Z.t0) / 1000);
    const reg = { q: q.id, ok: Z.ok, t, c: Z.chute, ts: Date.now(), s: Z.sess, r: Z.escolha };
    hist.push(reg); salvarHist();
    if (!tentativas.has(q.id)) tentativas.set(q.id, []);
    tentativas.get(q.id).push(reg);
    Z.res.push(reg);
    viewQuiz();
  }
  function proxima() {
    if (Z.i >= Z.fila.length - 1) return finalizar();
    Z.i++; Z.escolha = null; Z.ok = false; Z.chute = false; Z.confirmado = false; Z.t0 = Date.now();
    viewQuiz();
  }
  function finalizar() { Z.fim = true; viewResultado(); }

  document.addEventListener('keydown', (e) => {
    if (!Z || Z.fim || e.target.matches('input,select,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((location.hash || '#inicio') !== '#inicio') return;
    const q = Z.fila[Z.i]; const letras = Object.keys(q.alternativas);
    const k = e.key.toUpperCase();
    if (!Z.confirmado && (letras.includes(k) || (/^[1-5]$/.test(k) && letras[+k - 1]))) {
      Z.escolha = letras.includes(k) ? k : letras[+k - 1]; viewQuiz(); e.preventDefault();
    } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
      if (Z.confirmado) proxima(); else if (Z.escolha) confirmar();
      e.preventDefault();
    }
  });

  // ------------------------------------------------------------ resultado
  function viewResultado() {
    const res = Z.res; const acertos = res.filter((r) => r.ok).length;
    const porArea = new Map();
    for (const r of res) { const q = idx.get(r.q); const a = q.area; if (!porArea.has(a)) porArea.set(a, [0, 0]); const x = porArea.get(a); x[1]++; if (r.ok) x[0]++; }
    const erradas = res.filter((r) => !r.ok);
    main.replaceChildren(
      el('section', { class: 'card' },
        el('h2', { text: 'Resultado do quiz' }),
        el('div', { class: 'grade' },
          metrica(acertos + '/' + res.length, 'acertos'),
          metrica(res.length ? pct(acertos / res.length) : '–', 'aproveitamento'),
          metrica(res.length ? Math.round(res.reduce((s, r) => s + r.t, 0) / res.length) + ' s' : '–', 'tempo médio por questão'))),
      el('section', { class: 'card' },
        el('h3', { text: 'Por área neste quiz' }),
        el('div', { class: 'rolagem' }, el('table', { class: 'tabela' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Área' }), el('th', { text: 'Acertos' }), el('th', { text: '%' }))),
          el('tbody', {}, [...porArea.entries()].map(([a, [ok, n]]) => el('tr', {}, el('td', { text: nomeArea(a) }), el('td', { class: 'n', text: ok + '/' + n }), el('td', { class: 'n', text: pct(ok / n) }))))))),
      erradas.length ? el('section', { class: 'card' },
        el('h3', { text: 'Questões erradas (' + erradas.length + ')' }),
        erradas.map((r) => { const q = idx.get(r.q); return el('div', { class: 'erro-item' },
          el('div', { class: 'q-meta', text: nomeArea(q.area) + (q.subarea ? ' › ' + nomeSub(q.area, q.subarea) : '') }),
          el('div', { class: 'enun', text: q.enunciado }),
          el('div', { class: 'detalhe' }, 'Você marcou ', el('b', { text: r.r }), ': ', q.alternativas[r.r], el('br'), 'Correta ', el('b', { text: q.gabarito }), ': ', q.alternativas[q.gabarito])); })) : null,
      el('div', { class: 'linha' },
        el('button', { class: 'btn primario', type: 'button', onclick: () => { Z = null; cfg.modo = 'inteligente'; iniciar(); } }, 'Outro quiz inteligente'),
        erradas.length ? el('button', { class: 'btn', type: 'button', onclick: () => { Z = null; cfg.modo = 'erradas'; iniciar(); } }, 'Refazer erradas') : null,
        el('a', { class: 'btn', href: '#diagnostico', style: 'text-decoration:none', onclick: () => { Z = null; } }, 'Ver diagnóstico'),
        el('button', { class: 'btn', type: 'button', onclick: () => { Z = null; viewInicio(); } }, 'Voltar ao início')));
  }

  // ------------------------------------------------------------ diagnóstico
  function sparkline(valores) {
    const W = 420, H = 90, P = 12;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', role: 'img', 'aria-label': 'Aproveitamento nos últimos quizes: ' + valores.map(pct).join(', ') });
    [0, 0.5, 1].forEach((g) => { const y = H - P - g * (H - 2 * P); s.append(svg('line', { x1: P, x2: W - P, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': '.15' })); });
    const pts = valores.map((v, i) => [P + (valores.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (valores.length - 1)), H - P - v * (H - 2 * P)]);
    s.append(svg('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round' }));
    const [lx, ly] = pts[pts.length - 1];
    s.append(svg('circle', { cx: lx, cy: ly, r: 4.5, fill: 'currentColor' }));
    const t = svg('text', { x: Math.min(lx, W - 34), y: Math.max(ly - 9, 11), 'font-size': 12, fill: 'currentColor', 'font-family': 'IBM Plex Mono, monospace' });
    t.textContent = pct(valores[valores.length - 1]); s.append(t);
    return s;
  }
  function viewDiagnostico() {
    const stats = porAreaSub();
    const geral = resumo(hist);
    if (!hist.length) {
      main.replaceChildren(el('section', { class: 'card' }, el('h2', { text: 'Diagnóstico' }),
        el('p', { class: 'muted', text: 'Responda alguns quizes para ver suas facilidades e dificuldades por área e subárea.' }),
        el('a', { class: 'btn primario', href: '#inicio', style: 'text-decoration:none;display:inline-block;margin-top:8px' }, 'Montar um quiz')));
      return;
    }
    // insights
    const com = stats.filter((s) => s.r.n >= 5);
    const ins = [];
    const piores = com.slice().sort((a, b) => a.r.dom - b.r.dom);
    if (piores.length && piores[0].r.dom < 0.75) ins.push(['bad', el('span', {}, 'Maior dificuldade: ', el('b', { text: nomeArea(piores[0].id) }), ' com ' + pct(piores[0].r.dom) + ' de domínio em ' + piores[0].r.n + ' respostas.')]);
    const subs = [];
    for (const A of stats) for (const S of A.subs) if (S.id !== '_' && S.r.n >= 3) subs.push({ a: A.id, s: S.id, r: S.r });
    subs.sort((x, y) => x.r.dom - y.r.dom);
    if (subs.length && subs[0].r.dom < 0.6) ins.push(['warn', el('span', {}, 'Reforço pontual: ', el('b', { text: nomeSub(subs[0].a, subs[0].s) }), ' (' + nomeArea(subs[0].a) + ') com ' + pct(subs[0].r.dom) + ' em ' + subs[0].r.n + ' respostas.')]);
    const melhores = com.slice().sort((a, b) => b.r.dom - a.r.dom);
    if (melhores.length && melhores[0].r.dom >= 0.75) ins.push(['ok', el('span', {}, 'Ponto forte: ', el('b', { text: nomeArea(melhores[0].id) }), ' com ' + pct(melhores[0].r.dom) + '. Basta revisar de vez em quando.')]);
    const chutes = hist.filter((h) => h.ok && h.c).length;
    if (chutes >= 3) ins.push(['warn', 'Você acertou ' + chutes + ' questões chutando. Elas contam meio ponto, porque o acerto pode não se repetir.']);
    const lentas = com.filter((s) => s.r.tmed > geral.tmed * 1.4 && s.r.tmed > 45).sort((a, b) => b.r.tmed - a.r.tmed);
    if (lentas.length) ins.push(['warn', el('span', {}, 'Tempo: você leva ' + Math.round(lentas[0].r.tmed) + ' s por questão em ', el('b', { text: nomeArea(lentas[0].id) }), ', contra ' + Math.round(geral.tmed) + ' s na média geral.')]);
    if (!ins.length) ins.push(['', 'Ainda há poucas respostas por área (mínimo de 5) para apontar facilidades e dificuldades. Continue treinando.']);

    // sessões
    const sess = new Map();
    for (const h of hist) { if (!sess.has(h.s)) sess.set(h.s, []); sess.get(h.s).push(h); }
    const serie = [...sess.values()].filter((l) => l.length >= 3).sort((a, b) => a[0].ts - b[0].ts).slice(-12).map((l) => l.filter((h) => h.ok).length / l.length);

    // áreas
    const ordenadas = stats.slice().sort((a, b) => {
      if (!a.r.n && !b.r.n) return b.total - a.total;
      if (!a.r.n) return 1; if (!b.r.n) return -1;
      return a.r.dom - b.r.dom;
    });
    const linhaBarra = (cls, nome, r, extra) => {
      const [t, rot] = nivel(r, cls === 'sub' ? 3 : 5);
      return el('div', { class: cls + ' ' + t },
        el('span', { class: cls === 'sub' ? '' : 'area-nome', text: nome }),
        el('div', { class: 'barra', role: 'img', 'aria-label': r.n ? 'Domínio ' + pct(r.dom) : 'Sem respostas' }, el('i', { style: 'width:' + (r.n ? r.dom * 100 : 0) + '%' })),
        el('span', {}, el('span', { class: 'num', text: r.n ? pct(r.dom) + ' ' : '' }), el('span', { class: 'pill', text: rot })), extra);
    };
    const blocoAreas = ordenadas.map((A) => el('div', { class: 'area' },
      linhaBarra('area-cab', nomeArea(A.id), A.r),
      el('div', { class: 'detalhe num', text: A.r.n ? A.r.n + ' respostas · ' + pct(A.r.acc) + ' de acerto · ' + Math.round(A.r.tmed) + ' s por questão · ' + A.total + ' no banco' : A.total + ' questões no banco, nenhuma respondida' }),
      A.subs.filter((S) => S.id !== '_').length ? el('div', { class: 'subs' }, A.subs.filter((S) => S.id !== '_').sort((x, y) => x.r.dom - y.r.dom).map((S) => linhaBarra('sub', nomeSub(A.id, S.id), S.r))) : null,
      A.r.n ? el('div', { style: 'margin-top:8px' }, el('button', { class: 'btn mini', type: 'button', onclick: () => { cfg.areas = new Set([A.id]); cfg.modo = 'inteligente'; iniciar(); } }, 'Treinar ' + nomeArea(A.id))) : null));

    // bancas
    const porBanca = new Map();
    for (const h of hist) { const q = idx.get(h.q); if (!q) continue; const b = provaDe(q).banca || 'Sem banca'; if (!porBanca.has(b)) porBanca.set(b, []); porBanca.get(b).push(h); }

    main.replaceChildren(
      el('section', { class: 'card' },
        el('h2', { text: 'Diagnóstico' }),
        el('div', { class: 'grade', style: 'margin-bottom:16px' },
          metrica(hist.length, 'questões respondidas'), metrica(pct(geral.dom), 'domínio (últimas 30)'), metrica(Math.round(geral.tmed) + ' s', 'tempo médio por questão')),
        el('ul', { class: 'insights' }, ins.map(([c, t]) => el('li', { class: c }, t)))),
      serie.length >= 2 ? el('section', { class: 'card' }, el('h3', { text: 'Aproveitamento nos últimos quizes' }), sparkline(serie)) : null,
      el('section', { class: 'card' },
        el('h3', { text: 'Por área e subárea' }),
        el('p', { class: 'detalhe', style: 'margin-top:-6px;margin-bottom:6px', text: 'Domínio considera as últimas 30 respostas de cada item; acertos chutados valem meio ponto. A classificação precisa de 5 respostas por área e 3 por subárea.' }),
        blocoAreas),
      el('section', { class: 'card' },
        el('h3', { text: 'Por banca' }),
        el('div', { class: 'rolagem' }, el('table', { class: 'tabela' },
          el('thead', {}, el('tr', {}, ['Banca', 'Respostas', 'Acerto', 'Tempo médio'].map((t) => el('th', { text: t })))),
          el('tbody', {}, [...porBanca.entries()].sort((a, b) => b[1].length - a[1].length).map(([b, l]) => { const r = resumo(l); return el('tr', {}, el('td', { text: b }), el('td', { class: 'n', text: String(l.length) }), el('td', { class: 'n', text: pct(r.acc) }), el('td', { class: 'n', text: Math.round(r.tmed) + ' s' })); }))))));
  }

  // ------------------------------------------------------------ banco
  function caixaExport(titulo, objeto, arquivo) {
    const ta = el('textarea', { readonly: true, 'aria-label': titulo }); ta.value = JSON.stringify(objeto);
    const baixar = window.claude ? null : el('button', { class: 'btn mini', type: 'button', onclick: () => {
      const a = el('a', { href: URL.createObjectURL(new Blob([ta.value], { type: 'application/json' })), download: arquivo || 'dados.json' });
      document.body.append(a); a.click(); a.remove();
    } }, 'Baixar arquivo');
    return el('div', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:10px' }, ta,
      el('div', { class: 'linha' },
        el('button', { class: 'btn mini', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(ta.value); aviso('Copiado.'); } catch (e) { ta.select(); aviso('Selecione e copie o texto (Ctrl+C).'); } } }, 'Copiar'),
        baixar,
        el('span', { class: 'muted', style: 'font-size:13px', text: Math.round(ta.value.length / 1024) + ' KB' })));
  }
  // Aceita banco completo, lista de questões, uma questão ou progresso exportado.
  async function importarTexto(texto) {
    let d;
    try { d = JSON.parse(texto.replace(/^\uFEFF/, '')); } catch (e) { aviso('JSON inválido: confira vírgulas e aspas.'); return false; }
    if (d && d.tipo === 'progresso' && Array.isArray(d.historico)) {
      const chaves = new Set(hist.map((h) => h.q + '|' + h.ts));
      let n = 0; for (const h of d.historico) if (h && h.q && h.ts && !chaves.has(h.q + '|' + h.ts)) { hist.push(h); n++; }
      salvarHist(); reindexar(); aviso(n + ' respostas importadas.'); rota(); return true;
    }
    const lista = Array.isArray(d) ? d : d && Array.isArray(d.questoes) ? d.questoes : d && d.enunciado ? [d] : null;
    if (!lista) { aviso('Formato não reconhecido. Use um banco.json, uma lista de questões ou um progresso exportado.'); return false; }
    const provas = new Map((Array.isArray(d.provas) ? d.provas : []).map((p) => [p.id, p]));
    const validas = [];
    for (const o of lista) {
      if (!o || typeof o.enunciado !== 'string' || !o.alternativas || typeof o.alternativas !== 'object') continue;
      const q = Object.assign({}, o);
      q.alternativas = Object.fromEntries(Object.entries(o.alternativas).map(([k, v]) => [k, String(v)]));
      q.id = typeof q.id === 'string' ? q.id : window.QCId.idQuestao(q.enunciado, q.alternativas);
      q.area = q.area || 'nao_classificada';
      q.prova_id = q.prova_id || 'importadas';
      if (!validaQ(q)) continue;
      if (!provas.has(q.prova_id)) provas.set(q.prova_id, banco.provas.find((p) => p.id === q.prova_id)
        || { id: q.prova_id, titulo: q.prova_id === 'importadas' ? 'Questões importadas' : q.prova_id });
      validas.push(q);
    }
    if (!validas.length) { aviso('Nenhuma questão válida. Cada uma precisa de enunciado, alternativas e gabarito.'); return false; }
    const usadas = new Set(validas.map((q) => q.prova_id));
    meta.ignorar_provas = (meta.ignorar_provas || []).filter((x) => !usadas.has(x)); salvarMeta();
    const novas = mesclar(banco, { areas: d.areas, atualizado_em: new Date().toISOString(), provas: [...provas.values()].filter((p) => usadas.has(p.id)), questoes: validas });
    reindexar(); await salvarBanco();
    const ruins = lista.length - validas.length;
    aviso(novas + ' questões novas. Total: ' + banco.questoes.length + '.' + (ruins ? ' ' + ruins + ' ignoradas por estarem incompletas.' : ''));
    rota(); return true;
  }
  function viewBanco() {
    const porArea = new Map();
    for (const q of banco.questoes) porArea.set(q.area, (porArea.get(q.area) || 0) + 1);
    const anuladas = banco.questoes.filter((q) => q.anulada).length;
    let boxBanco = null, boxProg = null;
    const slotBanco = el('div'), slotProg = el('div');
    const apagar = el('button', { class: 'btn perigo', type: 'button' }, 'Apagar histórico de respostas');
    let armado = null;
    apagar.addEventListener('click', () => {
      if (!armado) { apagar.textContent = 'Clique de novo para confirmar'; armado = setTimeout(() => { armado = null; apagar.textContent = 'Apagar histórico de respostas'; }, 4000); return; }
      clearTimeout(armado); hist = []; salvarHist(); reindexar(); aviso('Histórico apagado.'); viewBanco();
    });
    const temExemplo = banco.provas.some((p) => p.id === 'exemplo-2026');

    main.replaceChildren(
      el('section', { class: 'card' },
        el('h2', { text: 'Banco de questões' }),
        el('div', { class: 'grade', style: 'margin-bottom:12px' }, metrica(banco.questoes.length, 'questões'), metrica(banco.provas.length, 'provas'), metrica(anuladas, 'anuladas (fora dos quizes)')),
        el('p', { class: 'detalhe', text: 'Atualizado em ' + (banco.atualizado_em || '–') }),
        el('div', { class: 'rolagem' }, el('table', { class: 'tabela' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Área' }), el('th', { text: 'Questões' }))),
          el('tbody', {}, [...porArea.entries()].sort((a, b) => b[1] - a[1]).map(([a, n]) => el('tr', {}, el('td', { text: nomeArea(a) }), el('td', { class: 'n', text: String(n) }))))))),
      el('section', { class: 'card' },
        el('h3', { text: 'Provas no banco' }),
        el('div', { class: 'rolagem' }, el('table', { class: 'tabela' },
          el('thead', {}, el('tr', {}, ['Prova', 'Banca', 'Ano', 'Questões'].map((t) => el('th', { text: t })))),
          el('tbody', {}, banco.provas.map((p) => el('tr', {}, el('td', { text: p.titulo || p.id }), el('td', { text: p.banca || '–' }), el('td', { class: 'n', text: p.ano || '–' }), el('td', { class: 'n', text: String(banco.questoes.filter((q) => q.prova_id === p.id).length) }))))))),
      el('section', { class: 'card' },
        el('h3', { text: 'Cópia do banco' }),
        el('div', { class: 'linha', style: 'margin-top:12px' },
          el('button', { class: 'btn', type: 'button', onclick: () => slotBanco.replaceChildren(caixaExport('Banco em JSON', banco, 'banco.json')) }, 'Exportar banco'),
          temExemplo ? el('button', { class: 'btn', type: 'button', onclick: async () => { meta.ignorar_provas = [...new Set([...(meta.ignorar_provas || []), 'exemplo-2026'])]; salvarMeta(); banco.questoes = banco.questoes.filter((q) => q.prova_id !== 'exemplo-2026'); banco.provas = banco.provas.filter((p) => p.id !== 'exemplo-2026'); reindexar(); await salvarBanco(); aviso('Simulado de exemplo removido.'); if (location.hash === '#banco') viewBanco(); } }, 'Remover simulado de exemplo') : null),
        slotBanco),
      el('section', { class: 'card' },
        el('h3', { text: 'Seu progresso' }),
        el('p', { class: 'muted', text: 'O histórico fica salvo neste navegador. Exporte para guardar uma cópia ou levar para outro aparelho; importe o arquivo aqui.' }),
        el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Importar progresso', style: 'margin-bottom:12px;max-width:100%', onchange: async (e) => { if (e.target.files[0]) await importarTexto(await e.target.files[0].text()); } }),
        el('div', { class: 'linha' },
          el('button', { class: 'btn', type: 'button', onclick: () => slotProg.replaceChildren(caixaExport('Progresso em JSON', { tipo: 'progresso', versao: 1, historico: hist }, 'progresso.json')) }, 'Exportar progresso ('+ hist.length + ' respostas)'),
          apagar),
        slotProg));
  }

  // ------------------------------------------------------------ API para outros módulos (aba Adicionar)
  async function adicionarQuestoes(prova, questoes) {
    meta.ignorar_provas = (meta.ignorar_provas || []).filter((x) => x !== prova.id); salvarMeta();
    const antes = banco.questoes.length;
    mesclar(banco, { areas: {}, provas: [prova], questoes });
    const n = banco.questoes.filter((q) => q.prova_id === prova.id).length;
    const p = banco.provas.find((x) => x.id === prova.id);
    if (p && !n) banco.provas = banco.provas.filter((x) => x.id !== prova.id); // só duplicadas: não cria prova vazia
    else if (p) p.n_questoes = n;
    banco.atualizado_em = new Date().toISOString();
    reindexar(); await salvarBanco();
    return banco.questoes.length - antes;
  }
  window.QC = { el, aviso, views: {}, rota, getBanco: () => banco, adicionarQuestoes, temQuestao: (id) => idx.has(id), importarTexto };

  // ------------------------------------------------------------ início da aplicação
  async function iniciarApp() {
    const salvo = await idbGet('banco');
    banco = salvo && Array.isArray(salvo.questoes) ? salvo : { areas: {}, provas: [], questoes: [] };
    if (window.BANCO_INICIAL) {
      const novas = mesclar(banco, window.BANCO_INICIAL);
      if (novas || !salvo) await salvarBanco();
    }
    reindexar();
    rota();
  }
  iniciarApp();
})();
