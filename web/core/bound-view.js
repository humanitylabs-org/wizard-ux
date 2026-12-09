/* Bound page provenance and feedback are shared; shell geometry is injected. */
(() => {
 'use strict';
  const BOUND_NOT = /^\/wizard\/(files|attachments|hermes|v1|api)\b|\.(png|jpe?g|gif|webp|avif|bmp|svg|pdf|apk|zip|mp4|mov|webm|mp3|m4a|wav|ogg)$/i;
  // Install and update pages are not views (James, 12 Oct: a WizardOS release reply docked its download page). They
  // are about updating an app on the phone, not something to look at beside the thread. WizardOS's own shell paths
  // are excluded too: the shell is already in front. Matching links are skipped; a later real view still binds.
  const BOUND_INSTALL = /^\/(index\.html)?$|^\/(downloads)\/|^\/reports\/(wizard-os|wizard-lock)(\/|$)|^\/wizard-os-home\/(?!(index|desktop)\.html$)./i;
  function boundAbs(href) {
    try { return window.WizConfig?.localURL ? window.WizConfig.localURL(href) : new URL(href, location.href); }
    catch (_) { return null; }
  }
  // the words of the link itself (what the reply called it), for the card that waits on it (wizard-ux issue 2131)
  const label = a => { const v = String(a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80); return /^[a-z]+:\/\//i.test(v) ? '' : v; };
  // What the latest reply in this painted thread points at: { key, app } or { key, url, title }, else null.
  function target(el, { findApp, APP, linkTitle, appAt }) {
    const all = el.querySelectorAll('.ch-msgs .msg.a'), last = all[all.length - 1]; if (!last) return null;
    const rk = all.length + ':' + last.textContent.length; // which reply this is (a new reply reloads the same view)
    for (const a of last.querySelectorAll('.bub a[href]')) {
      if (a.hasAttribute('data-session') || a.hasAttribute('data-mlink') || a.closest('[data-mi]')) continue;
      const u = boundAbs(a.getAttribute('href')); if (!u || !/^https?:$/.test(u.protocol) || u.origin !== location.origin) continue;
      if (BOUND_NOT.test(u.pathname) || BOUND_INSTALL.test(u.pathname)) continue;
      const DL = window.WizCore.deeplink;
      if (DL && DL.isOwn(u)) {
        const d = DL.parse(u.href), app = d && d.open && !d.video ? (APP[d.open] || findApp(d.open)) : null;
        if (app && app.kind === 'wizard' && app.url) return { key: 'app:' + app.id, win: { app: 'frame', appId: app.id }, rk, label: label(a) };
        continue; // ?session= / ?view= links are this shell's own screens, not a view to review
      }
      const rel = u.pathname + u.search + u.hash;
      const owner = appAt && appAt(rel);
      if (owner) return { key: 'url:' + rel, win: { app: 'frame', appId: owner.id, url: rel, title: owner.name }, rk, label: label(a) };
      return { key: 'url:' + rel, win: { app: 'frame', appId: 'link', url: rel, title: linkTitle(u) }, rk, label: label(a) };
    }
    return null;
  }

 /* Links wait for a tap (wizard-ux issue 2131, switch wizard/link-peek, desktop only: the shell passes H.peek). While
  * on, the view a reply links to is never opened beside the thread by itself: a small card pinned at the screen's right
  * edge (over the margin, nothing reflows) names it, and its Open runs the same open as before. */
 const PEEK = 'wizard/link-peek';
 function peekOn() { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(PEEK); } catch (_) { return false; } }
 function create(H) {
   let busy = false; const off = new Map(), peekGone = new Set();
   const bound = id => H.windows().find(w => w.bound === id);
   // the layout placed a view beside the thread without opening one (apps.routeOpens answered and ran nothing)
   const held = t => { let ran = false; const r = window.WosSkinHost?.routeOpen?.('beside', { url: t.win.url || '', app: t.win.appId || '' }, () => { ran = true; }); return !!r && !ran; };
   function shown(wid, el) {
     if (busy) return; const w = H.win(wid); if (!w || w.app !== 'chats') return;
     busy = true; let peeked = false;
     try {
       const sid = el && w.thread && w.thread !== '__new__' ? w.thread : '';
       let b = bound(wid);
       if (!sid || b && b.bsid !== sid) { if (b) H.close(b.id); off.delete(wid); b = null; if (!sid) return; }
       if (b && el.querySelector('.ch-msgs details.steps.live')) return;
       const t = target(el, H); if (!t) { if (b) H.close(b.id); return; }
       // (wizard-ux issue 2657) a layout that opens nothing beside a thread (AI apps) keeps no view a load before it
       // docked on the thread's own desk: it is saved with the desk and would squeeze the chat on every reload (an app
       // the owner opened from the view's card has a desk of its own and stays)
       if (b && H.sameDesk?.(b.id, wid) && held(t)) { H.close(b.id); return; }
       if (b && b.bkey === t.key) { if (b.brk !== t.rk && !H.visible(b.id)) { b.brk = t.rk; H.reload(b.id); } return; }
       if (off.get(wid) === sid + '|' + t.key || !H.visible(wid)) return;
       // A view James is looking at stays put for the reply it came from; a NEW reply that links somewhere else
       // replaces it (desktop shows it side by side, so it is always visible — James, 19 Oct 2026).
       if (b) { if (H.visible(b.id) && b.brk === t.rk) return; H.close(b.id); }
       let ran = false;
       const go = () => { ran = true; return H.open({ ...t.win, from: Object.freeze({ ...H.from?.(wid), win: wid, sid, title: H.title(w), agent: w.agent || '' }), bound: wid, bsid: sid, bkey: t.key, brk: t.rk }, wid); };
       const place = () => window.WosSkinHost?.routeOpen?.('beside', { url: t.win.url || '', app: t.win.appId || '' }, go);
       // the card's own × / Open: that reply's link waits no more, also after the thread is left and opened again
       const pk = sid + '|' + t.key + '|' + String(t.rk).split(':')[0];
       if (H.peek && peekOn() && peekGone.has(pk)) return;
       if (H.peek && peekOn()) {
         // Open: the view beside the thread as before; a layout with no view beside it (AI apps) opens it as a tap would
         const open = () => {
           peekGone.add(pk); H.peek.hide(wid);
           if (!place()) return go();
           if (!ran) { const x = t.win.url ? window.WosSkinHost.routeOpen('link', { url: t.win.url, title: t.win.title || '', app: t.win.appId === 'link' ? '' : t.win.appId }, go) : window.WosSkinHost.routeOpen('app', { id: t.win.appId, path: '' }, go); if (!x && !ran) go(); }
         };
         H.peek.show(wid, { key: sid + '|' + t.key, url: t.win.url || '', app: t.win.appId || '', appUrl: t.win.url ? '' : H.APP?.[t.win.appId]?.url || '', title: t.label || t.win.title || '', open, dismiss: () => { peekGone.add(pk); H.peek.hide(wid); } });
         peeked = true; return;
       }
       // a layout placing the shell's opens (apps.routeOpens) may want no view beside the thread: links open when tapped
       if (!place()) go();
     } finally { busy = false; if (!peeked) H.peek?.hide(wid); H.changed?.(); }
   }
   return { shown, dismiss(w) { if (w?.bound) off.set(w.bound, w.bsid + '|' + w.bkey); } };
 }
 function feedback(outbox, take, text, audio, files = []) {
   if (!take?.thread || take.thread === '__new__' || !take.route) return false;
   return outbox.enqueue({ kind: 'reply', sessionId: take.thread, text, audio, files, ...take.route, custodyId: take.custodyId, source: 'view-feedback', instructions: take.context || `Feedback on ${take.url || 'the bound page'}.` });
 }
 /* The card itself (wizard-ux issue 2131): one at a time, fixed at the right edge of the screen, so the chat never moves.
  * icon(app) gives the app's sigil html (the shell's own), '' for a page no app owns. Hover or focus shows a small
  * still preview of the page (a scaled frame that takes no input), loaded on the first hover only. */
 function peekCard({ icon = () => '', appName = () => '', doc = globalThis.document } = {}) {
   let card = null, cur = null;
   const esc = v => window.WizCore?.esc ? window.WizCore.esc(v) : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
   function hide(wid) {
     if (!card || (wid != null && cur?.wid !== wid)) return;
     card.remove(); card = null; cur = null;
   }
   function show(wid, p) {
     if (cur && cur.wid === wid && cur.key === p.key) { cur.p = p; return; }
     hide();
     const app = p.app && p.app !== 'link' ? p.app : '', name = p.title || appName(app) || 'Page';
     card = doc.createElement('aside'); card.className = 'wos-link-peek'; card.setAttribute('aria-label', 'Link from this reply');
     card.innerHTML = `<div class="lpk-row"><span class="lpk-ic" aria-hidden="true">${(app && icon(app)) || '<span class="lpk-glyph">↗</span>'}</span>`
       + `<span class="lpk-t"><b>${esc(name)}</b><small>From this reply</small></span>`
       + `<button type="button" class="lpk-x" data-lpk="dismiss" title="Dismiss" aria-label="Dismiss">×</button></div>`
       + `<button type="button" class="lpk-open" data-lpk="open">Open</button><div class="lpk-pv" aria-hidden="true"></div>`;
     cur = { wid, key: p.key, p };
     const mine = cur;
     card.onclick = e => { const b = e.target.closest?.('[data-lpk]'); if (!b || cur !== mine) return; e.stopPropagation(); if (b.dataset.lpk === 'open') mine.p.open(); else mine.p.dismiss(); };
     const preview = () => {
       const box = card?.querySelector('.lpk-pv'), url = mine.p.url || mine.p.appUrl || '';
       if (!box || !url || box.firstChild) return;
       const f = doc.createElement('iframe'); f.src = url; f.tabIndex = -1; f.title = 'Preview'; // under the browser boundary an app's page never gets the shell's origin here either (no allow-same-origin)
       const B = window.WizBrowserBoundary, own = !B?.enabled || B.frameAttributes(url, app || undefined) === '';
       f.setAttribute('sandbox', own ? 'allow-same-origin allow-scripts' : 'allow-scripts'); f.setAttribute('allow', "geolocation 'none'; camera 'none'; microphone 'none'"); f.setAttribute('loading', 'lazy');
       box.appendChild(f);
     };
     card.onpointerenter = preview; card.onfocusin = preview;
     doc.body.appendChild(card);
   }
   // the switch turned off: the card goes once the root's tweaks list no longer names it (wos:tweak-choice fires before)
   const offCheck = () => { if (card && !peekOn()) hide(); };
   try { new MutationObserver(offCheck).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); }
   catch (_) { doc?.defaultView?.addEventListener?.('wos:tweak-choice', () => setTimeout(offCheck, 0)); }
   return { show, hide, get current() { return cur ? { wid: cur.wid, key: cur.key } : null; } };
 }
 window.WosBoundView = { target, create, feedback, peekCard, peekOn, badge: w => w.from?.sid ? `<span class="rv-tag" title="Feedback goes to ${window.WizCore.esc(w.from.title || w.from.sid)}">Review</span>` : '' };
})();
