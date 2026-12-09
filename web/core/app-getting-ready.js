/* An app's getting-ready page (core/app-getting-ready.html, wizard-ux issue 2656): ?id=<app id>&name=<its name>.
 * Only names the app. The shell watches for the app's page and takes this window there once it answers
 * (desktop/desktop-importer.js): under the browser boundary this page is an opaque sandbox that can't read the box. */
(() => {
  'use strict';
  const name = (new URLSearchParams(location.search).get('name') || '').replace(/[\u0000-\u001f]/g, '').slice(0, 60);
  if (name) { document.getElementById('t').textContent = name + ' is getting ready…'; document.title = name + ' · getting ready'; }
})();
