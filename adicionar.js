/* Aba Adicionar: importar JSON ou digitar uma questão por vez. */
(function () {
  'use strict';
  const QC = window.QC, el = QC.el, QCId = window.QCId;
  const $ = (s, r) => (r || document).querySelector(s);
  const LETRAS = ['A', 'B', 'C', 'D', 'E'];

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

  const MODELO = `[
  {
    "enunciado": "Quanto é 2 + 2?",
    "alternativas": { "A": "3", "B": "4" },
    "gabarito": "B",
    "area": "raciocinio_logico"
  }
]`;
  function secaoJSON() {
    const txt = el('textarea', { id: 'imp-txt', placeholder: 'Cole o JSON aqui' });
    return el('section', { class: 'card' },
      el('h2', { text: 'Importar JSON' }),
      el('p', { class: 'muted', text: 'Aceita um banco.json completo, uma lista de questões ou uma questão só. Questões repetidas são ignoradas.' }),
      el('label', { class: 'arquivo', for: 'imp-arq' }, 'Arquivo .json',
        el('input', { type: 'file', id: 'imp-arq', accept: '.json,application/json', onchange: async (e) => { const f = e.target.files[0]; if (f) await QC.importarTexto(await f.text()); e.target.value = ''; } })),
      el('label', { class: 'campo', for: 'imp-txt', style: 'margin-top:12px' }, 'Ou cole o conteúdo', txt),
      el('div', { class: 'linha', style: 'margin-top:12px' },
        el('button', { class: 'btn primario', type: 'button', onclick: async () => { if (!txt.value.trim()) return QC.aviso('Cole o JSON no campo acima.'); if (await QC.importarTexto(txt.value)) txt.value = ''; } }, 'Importar texto')),
      el('details', { class: 'cola' }, el('summary', { text: 'Ver exemplo de formato' }), el('pre', { class: 'modelo', text: MODELO })));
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
      q.id = QCId.idQuestao(q.enunciado, q.alternativas);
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

  QC.views.adicionar = () => $('#app').replaceChildren(secaoJSON(), secaoManual());
  if (location.hash === '#adicionar') QC.rota();
})();
