/* Aba Adicionar: ler prova + gabarito (PDF ou texto colado), revisar e salvar; ou digitar uma questão. */
(function () {
  'use strict';
  const QC = window.QC, el = QC.el, P = window.QCParser;
  const $ = (s, r) => (r || document).querySelector(s);
  const LETRAS = ['A', 'B', 'C', 'D', 'E'];
  const BANCAS = ['CEBRASPE', 'FGV', 'FCC', 'VUNESP', 'IBFC', 'CONSULPLAN', 'IDECAN', 'QUADRIX', 'FUNDATEC', 'AOCP', 'IADES', 'FUNCAB', 'CESGRANRIO', 'FUMARC', 'OBJETIVA', 'LEGALLE', 'SELECON', 'IBAM', 'FEPESE', 'IBADE', 'CETRO', 'ESAF', 'NUCEPE', 'AVALIA'];

  let rev = null;                       // revisão em andamento
  const F = { titulo: '', banca: '', orgao: '', cargo: '', ano: '', area: '', prova: null, gab: null };

  // ---------------------------------------------------------- áreas
  function mapaAreas() {
    const out = {};
    const tx = ((window.TAXONOMIA || {}).areas) || {};
    for (const [id, a] of Object.entries(tx)) out[id] = { nome: a.nome, subareas: Object.fromEntries(Object.entries(a.subareas || {}).map(([s, v]) => [s, v.nome])) };
    for (const [id, a] of Object.entries(QC.getBanco().areas || {})) out[id] = Object.assign({}, out[id], a);
    if (!out.nao_classificada) out.nao_classificada = { nome: 'Não classificada', subareas: {} };
    return out;
  }
  function selArea(id, valor, comAuto) {
    const m = mapaAreas();
    return el('select', { id }, comAuto ? el('option', { value: '' }, 'Detectar automaticamente') : null,
      Object.entries(m).sort((a, b) => a[1].nome.localeCompare(b[1].nome)).map(([k, a]) => el('option', { value: k, selected: valor === k }, a.nome)));
  }
  function selSub(id, area, valor) {
    const subs = (mapaAreas()[area] || {}).subareas || {};
    return el('select', { id }, el('option', { value: '' }, '(sem subárea)'), Object.entries(subs).map(([k, n]) => el('option', { value: k, selected: valor === k }, n)));
  }

  // ---------------------------------------------------------- PDF -> texto
  function agruparLinhas(itens) {
    itens = itens.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas = []; let atual = null;
    for (const it of itens) {
      if (atual && Math.abs(it.y - atual.y) <= Math.max(2, it.h * 0.45)) atual.itens.push(it);
      else { atual = { y: it.y, h: it.h, itens: [it] }; linhas.push(atual); }
    }
    return linhas.map((l) => {
      l.itens.sort((a, b) => a.x - b.x);
      let s = '', fim = null;
      for (const it of l.itens) {
        if (fim !== null && it.x - fim > 1.2 && !s.endsWith(' ') && !it.s.startsWith(' ')) s += ' ';
        s += it.s; fim = it.x + it.w;
      }
      const larg = l.itens.reduce((a, it) => a + (it.s.trim() ? it.w : 0), 0); // espaços soltos não contam como texto
      const span = Math.max(...l.itens.map((it) => it.x + it.w)) - l.itens[0].x;
      return { y: l.y, h: l.h, t: s.replace(/\s+$/, ''), fill: span > 0 ? Math.min(1, larg / span) : 1 };
    });
  }
  // texto corrido preenche a linha; células de tabela deixam vãos grandes entre si
  function textoCorrido(grupo) {
    const ls = agruparLinhas(grupo);
    return ls.length >= 6 && ls.reduce((a, l) => a + l.fill, 0) / ls.length >= 0.7;
  }
  function paginaParaLinhas(itens, largura) {
    const mid = largura / 2, n = itens.length || 1;
    const cruza = itens.filter((i) => i.x < mid - 4 && i.x + i.w > mid + 4).length;
    const esq = itens.filter((i) => i.x + i.w / 2 < mid), dir = itens.filter((i) => i.x + i.w / 2 >= mid);
    const duasColunas = cruza <= n * 0.03 && esq.length >= n * 0.25 && dir.length >= n * 0.25 && textoCorrido(esq) && textoCorrido(dir);
    const out = [];
    for (const grupo of (duasColunas ? [esq, dir] : [itens])) {
      let prev = null;
      for (const l of agruparLinhas(grupo)) {
        if (prev && prev.y - l.y > Math.max(prev.h, l.h) * 1.9) out.push('');
        out.push(l.t); prev = l;
      }
      out.push('');
    }
    return out;
  }
  async function pdfParaTexto(arquivo, minimo) {
    const lib = window.pdfjsLib;
    if (!lib) throw new Error('O leitor de PDF não carregou. Use "Prefiro colar o texto" abaixo.');
    lib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const pdf = await lib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
    const linhas = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const itens = tc.items.filter((i) => typeof i.str === 'string' && i.str !== '')
        .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || 10 }));
      linhas.push(...paginaParaLinhas(itens, vp.width));
    }
    const texto = linhas.join('\n');
    if (texto.replace(/\s+/g, '').length < (minimo || 200)) {
      throw new Error(arquivo.name + ' parece ser um PDF escaneado (imagem, sem texto). Rode OCR antes ou digite as questões.');
    }
    return texto;
  }

  function inferirMeta(nome) {
    const s = P.norm(nome.replace(/\.pdf$/i, '').replace(/[_\-]+/g, ' '));
    const ano = s.match(/\b(19|20)\d{2}\b/);
    let banca = '';
    for (const b of BANCAS.concat(['CESPE'])) if (new RegExp('\\b' + b.toLowerCase() + '\\b').test(s)) { banca = b === 'CESPE' ? 'CEBRASPE' : b; break; }
    return { ano: ano ? ano[0] : '', banca, titulo: nome.replace(/\.pdf$/i, '').replace(/[_\-]+/g, ' ') };
  }

  // ---------------------------------------------------------- revisão
  function revalidar(it) {
    const alts = Object.entries(it.alternativas).filter(([, v]) => v && v.trim());
    const p = [];
    if ((it.enunciado || '').trim().length < 10) p.push('enunciado vazio ou muito curto');
    if (alts.length < 2) p.push('alternativas não identificadas');
    if (!it.anulada) {
      if (!it.gabarito) p.push('sem gabarito');
      else if (!alts.some(([k]) => k === it.gabarito)) p.push("gabarito '" + it.gabarito + "' não existe nas alternativas");
    }
    it.problemas = p;
    if (p.length) it.incluir = false; else if (!it.desligou) it.incluir = true;
  }
  function atualizaUI(it) {
    const u = it._ui;
    u.pill.textContent = it.problemas.length ? 'Revisar' : 'Pronta';
    u.pill.className = 'pill ' + (it.problemas.length ? 't-warn' : 't-ok');
    u.chk.checked = it.incluir; u.chk.disabled = it.problemas.length > 0;
    u.prob.textContent = it.problemas.length ? 'Problemas: ' + it.problemas.join('; ') + '.' : '';
    u.det.classList.toggle('com-problema', it.problemas.length > 0);
    u.trecho.textContent = (it.enunciado || '(sem enunciado)').replace(/\s+/g, ' ');
    contagem();
  }
  function contagem() {
    if (!rev) return;
    const n = rev.itens.filter((i) => i.incluir).length;
    rev.btn.textContent = 'Adicionar ' + n + (n === 1 ? ' questão' : ' questões') + ' ao banco';
    rev.btn.disabled = n === 0;
  }
  function itemRev(it) {
    const id = 'rv-' + it.numero;
    const areas = mapaAreas();
    const pill = el('span'), prob = el('div', { class: 'detalhe' });
    const chk = el('input', { type: 'checkbox', id: id + '-inc', 'aria-label': 'Incluir questão ' + it.numero, onclick: (e) => e.stopPropagation(), onchange: (e) => { it.incluir = e.target.checked; it.desligou = !e.target.checked; contagem(); } });
    const trecho = el('span', { class: 'trecho' });
    const subSlot = el('label', { class: 'campo', for: id + '-sub' }, 'Subárea');
    const montaSub = () => { subSlot.replaceChildren('Subárea', selSub(id + '-sub', it.area, it.subarea)); $('select', subSlot).addEventListener('change', (e) => { it.subarea = e.target.value || null; }); };
    const alt = (l) => el('div', { class: 'alt-edit' }, el('span', { class: 'bolha', text: l }),
      el('input', { type: 'text', id: id + '-alt' + l, value: it.alternativas[l] || '', 'aria-label': 'Alternativa ' + l, oninput: (e) => { const v = e.target.value; if (v.trim()) it.alternativas[l] = v; else delete it.alternativas[l]; revalidar(it); atualizaUI(it); } }));
    const gabOpcoes = [['', '(escolher)'], ...LETRAS.map((l) => [l, l]), ['ANULADA', 'Anulada']];
    const det = el('details', { class: 'rev-item', open: it.problemas.length > 0 },
      el('summary', {}, chk, el('span', { class: 'num-q', text: 'Q' + it.numero }), pill, trecho, el('span', { class: 'muted', style: 'font-size:12px', text: (areas[it.area] || {}).nome || it.area })),
      el('div', { class: 'rev-corpo' },
        prob,
        el('div', { class: 'form-grid' },
          el('label', { class: 'campo', for: id + '-area' }, 'Área', (() => { const s = selArea(id + '-area', it.area); s.addEventListener('change', (e) => { it.area = e.target.value; it.subarea = null; it.area_origem = 'manual'; montaSub(); }); return s; })()),
          subSlot,
          el('label', { class: 'campo', for: id + '-gab' }, 'Gabarito', el('select', { id: id + '-gab', onchange: (e) => { const v = e.target.value; it.anulada = v === 'ANULADA'; it.gabarito = v && v !== 'ANULADA' ? v : null; revalidar(it); atualizaUI(it); } },
            gabOpcoes.map(([v, t]) => el('option', { value: v, selected: (it.anulada ? 'ANULADA' : it.gabarito || '') === v }, t))))),
        el('label', { class: 'campo', for: id + '-enun' }, 'Enunciado', el('textarea', { id: id + '-enun', oninput: (e) => { it.enunciado = e.target.value; revalidar(it); atualizaUI(it); } }, it.enunciado)),
        it.texto_apoio !== undefined ? el('label', { class: 'campo', for: id + '-apoio' }, 'Texto de apoio', el('textarea', { id: id + '-apoio', oninput: (e) => { it.texto_apoio = e.target.value; } }, it.texto_apoio)) : null,
        el('div', { class: 'alts-edit' }, (it.tipo === 'certo_errado' ? ['C', 'E'] : LETRAS).map(alt))));
    it._ui = { pill, chk, prob, det, trecho };
    montaSub();
    $('textarea', det) && ($('#' + id + '-enun', det).value = it.enunciado);
    atualizaUI(it);
    return det;
  }
  function renderRev(slot) {
    if (!rev) { slot.replaceChildren(); return; }
    const prontas = rev.itens.filter((i) => !i.problemas.length).length;
    rev.btn = el('button', { class: 'btn primario', type: 'button', onclick: salvarRev }, 'Adicionar');
    slot.replaceChildren(el('section', { class: 'card' },
      el('h2', { text: 'Revisão' }),
      el('p', { class: 'muted', text: rev.itens.length + ' questões lidas: ' + prontas + ' prontas e ' + (rev.itens.length - prontas) + ' para revisar. Questões com problema só entram depois de corrigidas.' }),
      rev.avisos.length ? el('div', { class: 'avisos-rev' }, rev.avisos.map((a) => el('div', { text: a }))) : null,
      rev.itens.slice().sort((a, b) => (b.problemas.length > 0) - (a.problemas.length > 0) || a.numero - b.numero).map(itemRev),
      el('div', { class: 'rev-rodape' }, rev.btn, el('button', { class: 'btn', type: 'button', onclick: () => { rev = null; renderRev(slot); } }, 'Descartar'))));
    contagem();
    slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function salvarRev() {
    const escolhidas = rev.itens.filter((i) => i.incluir && !i.problemas.length);
    if (!escolhidas.length) return;
    const titulo = F.titulo.trim() || 'Prova sem título';
    const prova = { id: P.slug(titulo) || 'prova-' + Date.now().toString(36), titulo, banca: F.banca.trim() || undefined, orgao: F.orgao.trim() || undefined,
      cargo: F.cargo.trim() || undefined, ano: F.ano ? parseInt(F.ano, 10) : undefined, fonte: (F.prova && F.prova.name) || 'texto colado' };
    const qs = escolhidas.map((it) => {
      const alternativas = {};
      Object.keys(it.alternativas).sort().forEach((k) => { if (it.alternativas[k] && it.alternativas[k].trim()) alternativas[k] = it.alternativas[k].trim(); });
      const q = { numero: it.numero, enunciado: it.enunciado.trim(), alternativas, gabarito: it.anulada ? null : it.gabarito, anulada: !!it.anulada, tipo: it.tipo,
        area: it.area, subarea: it.subarea || null, area_origem: it.area_origem, prova_id: prova.id };
      if (it.texto_apoio) q.texto_apoio = it.texto_apoio.trim();
      q.id = P.idQuestao(q.enunciado, q.alternativas);
      return q;
    });
    const novas = await QC.adicionarQuestoes(prova, qs);
    const rep = qs.length - novas;
    QC.aviso(novas + ' questões novas adicionadas' + (rep ? ' (' + rep + ' já estavam no banco)' : '') + '. Total: ' + QC.getBanco().questoes.length + '.');
    rev = null; renderRev($('#slot-rev'));
  }

  // ---------------------------------------------------------- views
  function campoTexto(id, rot, chave, extra) {
    return el('label', { class: 'campo', for: id }, rot, el('input', Object.assign({ type: 'text', id, value: F[chave], oninput: (e) => { F[chave] = e.target.value; } }, extra || {})));
  }
  // ---------------------------------------------------------- leitura com IA (Groq)
  const AJ_CHAVE = 'qc_ia_v1';
  function lerAjustes() {
    const base = { chave: '', lembrar: false, modelo: 'openai/gpt-oss-20b', intervalo: 30 };
    try { return Object.assign(base, JSON.parse(localStorage.getItem(AJ_CHAVE) || '{}')); } catch (e) { return base; }
  }
  function salvarAjustes(a) {
    try { localStorage.setItem(AJ_CHAVE, JSON.stringify({ chave: a.lembrar ? a.chave : '', lembrar: a.lembrar, modelo: a.modelo, intervalo: a.intervalo })); } catch (e) { /* sem armazenamento */ }
  }
  function montaIA(slot, status, btnHeuristica) {
    const aj = lerAjustes(), IA = window.QCIA;
    const chave = el('input', { type: 'password', id: 'groq-key', autocomplete: 'off', placeholder: 'gsk_…', value: aj.chave });
    const lembrar = el('input', { type: 'checkbox', id: 'groq-lembrar', checked: aj.lembrar });
    const modelo = el('select', { id: 'groq-modelo' }, IA.MODELOS.map(([v, t]) => el('option', { value: v, selected: aj.modelo === v }, t)));
    const intervalo = el('input', { type: 'number', id: 'groq-intervalo', min: 0, max: 120, value: aj.intervalo });
    const btnIA = el('button', { class: 'btn', type: 'button', id: 'btn-ia' }, 'Ler com IA');
    const btnCancel = el('button', { class: 'btn', type: 'button', id: 'btn-cancelar', hidden: true }, 'Cancelar');
    const prog = el('progress', { id: 'prog-ia', max: 1, value: 0, hidden: true, 'aria-label': 'Progresso da leitura com IA' });
    btnIA.addEventListener('click', async () => {
      const k = chave.value.trim();
      if (!k) { QC.aviso('Cole sua chave gratuita da Groq no campo "Chave da Groq".'); return; }
      if (!F.prova && !$('#txt-prova').value.trim()) { QC.aviso('Escolha o PDF da prova ou cole o texto dela.'); return; }
      salvarAjustes({ chave: k, lembrar: lembrar.checked, modelo: modelo.value, intervalo: +intervalo.value || 0 });
      const ac = new AbortController(); btnCancel.onclick = () => ac.abort();
      btnIA.disabled = btnHeuristica.disabled = true; btnCancel.hidden = false; prog.hidden = false; prog.value = 0;
      status.className = 'status'; status.textContent = 'Lendo o PDF…';
      try {
        const tp = F.prova ? await pdfParaTexto(F.prova, 200) : $('#txt-prova').value;
        const tg = F.gab ? await pdfParaTexto(F.gab, 15) : $('#txt-gab').value;
        const est = IA.estimar(tp, +intervalo.value || 0);
        status.textContent = est.trechos + (est.trechos === 1 ? ' trecho' : ' trechos') + ' para a IA, cerca de ' + Math.max(1, Math.ceil(est.segundos / 60)) + ' min.';
        const r = await IA.extrairComIA({ textoProva: tp, textoGab: tg, chave: k, modelo: modelo.value, base: window.QC_GROQ_BASE, intervalo: +intervalo.value || 0, sinal: ac.signal,
          onProgresso: (m, f) => { status.textContent = m; prog.value = f; } });
        const out = P.utils.montarItens(r.brutas, r.apoios, r.g, F.area || null, r.avisos);
        out.itens.forEach((it) => { it.incluir = it.problemas.length === 0; });
        rev = { itens: out.itens, avisos: out.avisos };
        status.textContent = '';
        renderRev(slot);
      } catch (e) { status.className = 'status erro'; status.textContent = e.message; }
      finally { btnIA.disabled = btnHeuristica.disabled = false; btnCancel.hidden = true; prog.hidden = true; }
    });
    const bloco = el('div', { class: 'ia-bloco' },
      el('h3', { text: 'Leitura com IA (opcional)' }),
      el('p', { class: 'muted', style: 'margin:0 0 10px' }, 'Use quando a leitura automática errar muitas questões. Crie uma chave gratuita em ', el('a', { href: 'https://console.groq.com/keys', target: '_blank', rel: 'noopener' }, 'console.groq.com/keys'),
        '. A chave fica só neste navegador. O plano gratuito limita tokens por minuto e chamadas por dia, então a leitura é espaçada: uma prova de 40 questões leva alguns minutos. Você revisa tudo antes de salvar.'),
      el('div', { class: 'form-grid' },
        el('label', { class: 'campo', for: 'groq-key' }, 'Chave da Groq', chave),
        el('label', { class: 'campo', for: 'groq-modelo' }, 'Modelo', modelo),
        el('label', { class: 'campo', for: 'groq-intervalo' }, 'Segundos entre chamadas', intervalo)),
      el('label', { class: 'chute', for: 'groq-lembrar', style: 'margin-top:8px' }, lembrar, 'Lembrar a chave neste navegador'));
    return { bloco, btnIA, btnCancel, prog };
  }

  function secaoLeitura(slot) {
    const status = el('div', { class: 'status', role: 'status' });
    const btn = el('button', { class: 'btn primario', type: 'button', id: 'btn-ler' }, 'Ler prova');
    const arquivo = (id, rot, chave) => el('label', { class: 'arquivo', for: id }, rot,
      el('input', { type: 'file', id, accept: '.pdf,application/pdf', onchange: (e) => {
        F[chave] = e.target.files[0] || null;
        if (chave === 'prova' && F.prova) { const m = inferirMeta(F.prova.name); for (const k of ['titulo', 'banca', 'ano']) if (!F[k] && m[k]) { F[k] = m[k]; const inp = $('#f-' + k); if (inp) inp.value = m[k]; } }
      } }));
    btn.addEventListener('click', async () => {
      if (!F.prova && !$('#txt-prova').value.trim()) { QC.aviso('Escolha o PDF da prova ou cole o texto dela.'); return; }
      btn.disabled = true; status.className = 'status'; status.textContent = 'Lendo…';
      try {
        const tp = F.prova ? await pdfParaTexto(F.prova, 200) : $('#txt-prova').value;
        const tg = F.gab ? await pdfParaTexto(F.gab, 15) : $('#txt-gab').value;
        const r = P.processarProva(tp, tg, F.area || null);
        r.itens.forEach((it) => { it.incluir = it.problemas.length === 0; });
        rev = { itens: r.itens, avisos: r.avisos };
        const ruins = r.itens.filter((i) => i.problemas.length).length;
        status.textContent = ruins > r.itens.length * 0.3 ? 'A leitura automática teve dificuldade com ' + ruins + ' de ' + r.itens.length + ' questões. Experimente "Ler com IA".' : '';
        renderRev(slot);
      } catch (e) { status.className = 'status erro'; status.textContent = e.message; }
      finally { btn.disabled = false; }
    });
    const blocoIA = montaIA(slot, status, btn);
    return el('section', { class: 'card' },
      el('h2', { text: 'Adicionar prova e gabarito' }),
      el('p', { class: 'muted', text: 'Baixe os PDFs no site do PCI Concursos (ou da banca) e escolha os arquivos abaixo. A leitura normal acontece no seu navegador e nada sai dele. Só a "Leitura com IA" envia o texto da prova à Groq.' }),
      el('div', { class: 'form-grid' },
        campoTexto('f-titulo', 'Título da prova', 'titulo', { placeholder: 'Ex.: Analista Judiciário TJ/RO 2021' }),
        el('label', { class: 'campo', for: 'f-banca' }, 'Banca', el('input', { type: 'text', id: 'f-banca', list: 'lista-bancas', value: F.banca, oninput: (e) => { F.banca = e.target.value; } }), el('datalist', { id: 'lista-bancas' }, BANCAS.map((b) => el('option', { value: b })))),
        campoTexto('f-orgao', 'Órgão', 'orgao'), campoTexto('f-cargo', 'Cargo', 'cargo'),
        el('label', { class: 'campo', for: 'f-ano' }, 'Ano', el('input', { type: 'number', id: 'f-ano', min: 1980, max: 2100, value: F.ano, oninput: (e) => { F.ano = e.target.value; } })),
        el('label', { class: 'campo', for: 'f-area' }, 'Área da prova inteira (opcional)', (() => { const s = selArea('f-area', F.area, true); s.addEventListener('change', (e) => { F.area = e.target.value; }); return s; })())),
      el('div', { class: 'form-grid', style: 'margin-top:14px' }, arquivo('arq-prova', 'PDF da prova', 'prova'), arquivo('arq-gab', 'PDF do gabarito', 'gab')),
      el('details', { class: 'cola' }, el('summary', { text: 'Prefiro colar o texto (PDF escaneado, protegido ou mal lido)' }),
        el('div', { class: 'form-grid', style: 'margin-top:10px' },
          el('label', { class: 'campo', for: 'txt-prova' }, 'Texto da prova', el('textarea', { id: 'txt-prova', style: 'min-height:160px' })),
          el('label', { class: 'campo', for: 'txt-gab' }, 'Texto do gabarito (ex.: 1 A 2 B 3 C ...)', el('textarea', { id: 'txt-gab', style: 'min-height:160px' })))),
      blocoIA.bloco,
      el('div', { class: 'linha', style: 'margin-top:14px' }, btn, blocoIA.btnIA, blocoIA.btnCancel, status),
      blocoIA.prog);
  }

  function secaoManual() {
    const m = { prova: '', area: 'portugues', sub: '' };
    const provas = QC.getBanco().provas;
    const subSlot = el('label', { class: 'campo', for: 'mq-sub' }, 'Subárea');
    const montaSub = () => { subSlot.replaceChildren('Subárea', selSub('mq-sub', m.area, m.sub)); $('select', subSlot).addEventListener('change', (e) => { m.sub = e.target.value; }); };
    const areaSel = selArea('mq-area', m.area); areaSel.addEventListener('change', (e) => { m.area = e.target.value; m.sub = ''; montaSub(); });
    const provaSel = el('select', { id: 'mq-prova', onchange: (e) => { m.prova = e.target.value; } },
      el('option', { value: '' }, 'Questões digitadas (avulsas)'), provas.filter((p) => p.id !== 'digitadas').map((p) => el('option', { value: p.id }, p.titulo || p.id)));
    const alts = LETRAS.map((l) => el('div', { class: 'alt-edit' }, el('span', { class: 'bolha', text: l }), el('input', { type: 'text', id: 'mq-alt-' + l, 'aria-label': 'Alternativa ' + l + (l === 'E' ? ' (opcional)' : '') })));
    const gab = el('select', { id: 'mq-gab' }, el('option', { value: '' }, '(escolher)'), LETRAS.map((l) => el('option', { value: l }, l)));
    const enun = el('textarea', { id: 'mq-enun' }), apoio = el('textarea', { id: 'mq-apoio', style: 'min-height:60px' });
    const salvar = el('button', { class: 'btn primario', type: 'button', onclick: async () => {
      const alternativas = {};
      LETRAS.forEach((l) => { const v = $('#mq-alt-' + l).value.trim(); if (v) alternativas[l] = v; });
      const g = gab.value, e = enun.value.trim();
      if (e.length < 10) return QC.aviso('Escreva o enunciado.');
      if (Object.keys(alternativas).length < 2) return QC.aviso('Preencha pelo menos duas alternativas.');
      if (!g || !alternativas[g]) return QC.aviso('Escolha o gabarito entre as alternativas preenchidas.');
      const b = QC.getBanco();
      let prova = b.provas.find((p) => p.id === (m.prova || 'digitadas'));
      if (!prova) prova = { id: 'digitadas', titulo: 'Questões digitadas', banca: 'Avulsa', fonte: 'digitação' };
      const numero = b.questoes.filter((q) => q.prova_id === prova.id).reduce((mx, q) => Math.max(mx, q.numero || 0), 0) + 1;
      const q = { numero, enunciado: e, alternativas, gabarito: g, anulada: false, tipo: 'multipla_escolha', area: m.area, subarea: m.sub || null, area_origem: 'manual', prova_id: prova.id };
      if (apoio.value.trim()) q.texto_apoio = apoio.value.trim();
      q.id = P.idQuestao(q.enunciado, q.alternativas);
      if (QC.temQuestao(q.id)) return QC.aviso('Essa questão já está no banco.');
      await QC.adicionarQuestoes(prova, [q]);
      QC.aviso('Questão adicionada. O banco agora tem ' + QC.getBanco().questoes.length + ' questões.');
      enun.value = ''; apoio.value = ''; gab.value = ''; LETRAS.forEach((l) => { $('#mq-alt-' + l).value = ''; }); enun.focus();
    } }, 'Salvar questão');
    montaSub();
    return el('section', { class: 'card' },
      el('h2', { text: 'Digitar uma questão' }),
      el('div', { class: 'form-grid' },
        el('label', { class: 'campo', for: 'mq-prova' }, 'Prova', provaSel),
        el('label', { class: 'campo', for: 'mq-area' }, 'Área', areaSel), subSlot,
        el('label', { class: 'campo', for: 'mq-gab' }, 'Gabarito', gab)),
      el('label', { class: 'campo', for: 'mq-enun', style: 'margin-top:12px' }, 'Enunciado', enun),
      el('label', { class: 'campo', for: 'mq-apoio', style: 'margin-top:12px' }, 'Texto de apoio (opcional)', apoio),
      el('div', { class: 'alts-edit', style: 'margin-top:12px' }, alts),
      el('div', { class: 'linha', style: 'margin-top:14px' }, salvar));
  }

  function viewAdicionar() {
    const slot = el('div', { id: 'slot-rev' });
    $('#app').replaceChildren(secaoLeitura(slot), slot, secaoManual());
    if (rev) renderRev(slot);
  }
  QC.views.adicionar = viewAdicionar;
  QC.pdfParaTexto = pdfParaTexto;
  if ((location.hash || '') === '#adicionar') QC.rota();
})();
