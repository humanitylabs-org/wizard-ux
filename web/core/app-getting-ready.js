/* An app's getting-ready page (core/app-getting-ready.html, wizard-ux issue 2656): ?id=<app id>&name=<its name>.
 * The shell watches for the app's page and takes this window there once it answers (desktop/desktop-importer.js): under
 * the browser boundary this page is an opaque sandbox that can't read the box. When something is in the way the shell
 * sends the words to show, { source, title, text, action, busy } (wizard-ux issue 3467); a tap on the button goes back
 * as { source, event: 'act' } and the shell does the rest. No title = still getting ready. */
(() => {
  'use strict';
  const SOURCE = 'wizard-getting-ready', $ = id => document.getElementById(id);
  const name = (new URLSearchParams(location.search).get('name') || '').replace(/[\u0000-\u001f]/g, '').slice(0, 60);
  if (name) { $('t').textContent = name + ' is getting ready…'; document.title = name + ' · getting ready'; }
  const ready = { title: $('t').textContent, text: $('s').textContent, busy: true };
  const post = event => parent.postMessage({ source: SOURCE, event }, '*');
  const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };   // unchanged words are not read out again
  addEventListener('message', e => {
    if (parent === window || e.source !== parent || e.data?.source !== SOURCE) return;
    const v = e.data.title ? e.data : ready;
    put('t', String(v.title)); put('s', String(v.text || '')); put('a', String(v.action || ''));
    document.querySelector('.spin').hidden = !v.busy;
    $('a').hidden = !v.action;
  });
  $('a').addEventListener('click', () => post('act'));
  post('hello');
})();
