/* An app's getting-ready page (core/app-getting-ready.html, wizard-ux issue 2656). ?id=<app id>&name=<its name>
 * [&to=<its page>]: waits for the app's page and then becomes it. The page is the one the box's app list names (read
 * from the shell's registry in the window around this frame, refreshed now and then), else `to`; it counts as ready
 * once it answers OK. Same origin only. Tells the shell when it leaves ({type:'wizard:app-ready', id}). */
(() => {
  'use strict';
  const q = new URLSearchParams(location.search), id = q.get('id') || '', name = (q.get('name') || '').slice(0, 60);
  const sameOrigin = u => { try { const x = new URL(u, location.href); return x.origin === location.origin ? x.pathname + x.search + x.hash : ''; } catch (_) { return ''; } };
  if (name) { document.getElementById('t').textContent = name + ' is getting ready…'; document.title = name + ' · getting ready'; }
  const shell = () => { try { return window.parent !== window ? window.parent.WizCore || null : null; } catch (_) { return null; } };
  const listed = () => { try { const C = shell(); return C?.apps?.('desktop')?.APP?.[id]?.url || ''; } catch (_) { return ''; } };
  let tries = 0, refreshedAt = 0;
  async function tick() {
    tries++;
    const C = shell();
    if (C && !listed() && Date.now() - refreshedAt > 6000) { refreshedAt = Date.now(); try { C.refreshApps?.({ afterPending: true }); } catch (_) {} }
    const to = sameOrigin(listed() || q.get('to') || '');
    if (to && !to.includes('app-getting-ready')) {
      try {
        const r = await fetch(to, { credentials: 'same-origin', cache: 'no-store' });
        if (r.ok) {
          try { window.parent.postMessage({ type: 'wizard:app-ready', id }, location.origin); } catch (_) {}
          location.replace(to); return;
        }
      } catch (_) {}
    }
    if (tries === 60) document.getElementById('s').textContent = 'Still starting. It opens right here as soon as it’s ready.';
    setTimeout(tick, tries < 30 ? 2000 : 5000);
  }
  if (/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) tick();
})();
