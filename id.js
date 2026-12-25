/* Identificador estável de cada questão (o mesmo do ingest.py). */
(function () {
  'use strict';
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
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
  window.QCId = { norm, slug, idQuestao };
})();
