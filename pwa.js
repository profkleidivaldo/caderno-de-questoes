/* Instalação e uso sem internet. */
(function () {
  'use strict';
  const botao = document.getElementById('instalar');
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  let convite = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); convite = e; botao.hidden = false; });
  addEventListener('appinstalled', () => { botao.hidden = true; });
  if (ios && !instalado) botao.hidden = false;
  botao.addEventListener('click', async () => {
    if (convite) { convite.prompt(); await convite.userChoice; convite = null; botao.hidden = true; }
    else window.QC.aviso('No Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início".');
  });
  // pede ao navegador para não apagar o banco e o histórico quando faltar espaço
  if (instalado && navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) {
    const primeira = !navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
      .then(() => { if (primeira) window.QC.aviso('Pronto para usar sem internet.'); })
      .catch(() => {});
  }
})();
