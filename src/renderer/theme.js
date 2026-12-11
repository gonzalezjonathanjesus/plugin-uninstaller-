'use strict';
/* Se carga en <head> para aplicar el tema antes de pintar (sin parpadeo). */
(function () {
  var theme = 'glass';
  try { theme = localStorage.getItem('pu-theme') || 'glass'; } catch (e) {}
  if (theme !== 'glass' && theme !== 'classic') theme = 'glass';
  var root = document.documentElement;
  root.dataset.theme = theme;
  var env = window.env || {};
  root.dataset.platform = env.platform || '';
  if (!env.material) root.classList.add('no-material');
})();
