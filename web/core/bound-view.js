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
    // which reply this is (a new reply reloads the same view); the card inside the reply (wizard-ux issue 3036; on
    // for everyone) is not it
    const rk = all.length + ':' + (last.textContent.length - (last.querySelector?.('.wos-link-peek')?.textContent.length || 0));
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

 /* Links wait for a tap (wizard-ux issue 2131, on for everyone, desktop only: the shell passes H.peek). The view a
  * reply links to is never opened beside the thread by itself: a small card inside the reply (wizard-ux issue 3036)
  * names it, and its Open runs the same open as before. */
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
       if (H.peek && peekGone.has(pk)) return;
       if (H.peek) {
         // Open: the view beside the thread as before; a layout with no view beside it (AI apps) opens it as a tap would
         const open = () => {
           peekGone.add(pk); H.peek.hide(wid);
           if (!place()) return go();
           if (!ran) { const x = t.win.url ? window.WosSkinHost.routeOpen('link', { url: t.win.url, title: t.win.title || '', app: t.win.appId === 'link' ? '' : t.win.appId }, go) : window.WosSkinHost.routeOpen('app', { id: t.win.appId, path: '' }, go); if (!x && !ran) go(); }
         };
         H.peek.show(wid, { key: sid + '|' + t.key, url: t.win.url || '', app: t.win.appId || '', appUrl: t.win.url ? '' : H.APP?.[t.win.appId]?.url || '', title: t.label || t.win.title || '', at: el, open, dismiss: () => { peekGone.add(pk); H.peek.hide(wid); } });
         peeked = true; return;
       }
       // the phone shell passes no peek hook: a link still opens the view beside the thread by itself there
       if (!place()) go();
     } finally { busy = false; if (!peeked) H.peek?.hide(wid); H.changed?.(); }
   }
   return { shown, dismiss(w) { if (w?.bound) off.set(w.bound, w.bsid + '|' + w.bkey); } };
 }
 function feedback(outbox, take, text, audio, files = []) {
   if (!take?.thread || take.thread === '__new__' || !take.route) return false;
   return outbox.enqueue({ kind: 'reply', sessionId: take.thread, text, audio, files, ...take.route, pickedFor: take.route.agent || '', custodyId: take.custodyId, source: 'view-feedback', instructions: take.context || `Feedback on ${take.url || 'the bound page'}.` });
 }
 /* The card itself (wizard-ux issue 2131; moved inside the reply by wizard-ux issue 3036, James approved, on for
  * everyone): one at a time, inside the latest reply (.msg.a) after its text and above its time/Copy/Share row, one
  * row (sigil, the link's words, "Opens beside this chat", a filled Open, ×), and it scrolls with the reply; nothing
  * is position: fixed and the transcript gets no right margin. Hover or focus shows a small still preview of the
  * page (a scaled frame that takes no input, loaded on the first hover only) as a popover above the card, at the
  * card's width, with the pointer aimed at the card; below it when there is too little room above inside the
  * transcript, not drawn at all when neither fits (the card and its Open stay). A live repaint keeps the same card
  * (core/dom-morph.js `stay`). icon(app) gives the app's sigil html (the shell's own), '' for a page no app owns. */
 function peekCard({ icon = () => '', appName = () => '', doc = globalThis.document } = {}) {
   let card = null, cur = null, sized = false, ro = null, watched = null;
   const esc = v => window.WizCore?.esc ? window.WizCore.esc(v) : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
   const seen = x => !!(x && x.isConnected && x.getClientRects().length);
   function place() {
     if (!card) return;
     const st = card.style, at = seen(cur?.p?.at) ? cur.p.at : null, msgs = at && [...at.querySelectorAll('.ch-msgs')].find(seen);
     if (!msgs) return;
     const win = doc.defaultView || globalThis;
     if (watched !== msgs && win.ResizeObserver) { ro ||= new win.ResizeObserver(() => place()); ro.disconnect(); ro.observe(msgs); watched = msgs; }
     const all = msgs.querySelectorAll('.msg.a'), last = all[all.length - 1];
     if (!last) return;
     const meta = [...last.children].find(n => n !== card && n.classList.contains('mmeta')) || null;
     if (card.parentElement !== last || card.nextElementSibling !== meta) {
       // a transcript read at its end stays at its end with the card in it
       const bottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 4;
       last.insertBefore(card, meta);
       if (bottom) msgs.scrollTop = msgs.scrollHeight;
     }
     // the preview's room inside the transcript: above the card, else below it (down to the composer), else none
     const m = msgs.getBoundingClientRect(), c = card.getBoundingClientRect();
     const comp = [...(msgs.parentElement || at).querySelectorAll('.ch-compose')].find(seen);
     const floor = Math.min(m.bottom, win.innerHeight, comp ? comp.getBoundingClientRect().top : Infinity), ceil = Math.max(0, m.top);
     const up = Math.floor(c.top - 12 - (ceil + 8)), down = Math.floor(floor - 8 - (c.bottom + 12));
     const dir = up >= 160 ? 'up' : down >= 160 ? 'down' : '';
     card.toggleAttribute('data-nopv', !dir);
     if (dir) card.dataset.pv = dir; else delete card.dataset.pv;
     st.setProperty('--lpk-pvh', Math.max(0, Math.min(186, dir === 'up' ? up : down)) + 'px');
     st.setProperty('--lpk-scale', String(Math.round((c.width + 2) / 1080 * 1e4) / 1e4));
   }
   function hide(wid) {
     if (!card || (wid != null && cur?.wid !== wid)) return;
     card.remove(); card = null; cur = null; ro?.disconnect(); watched = null;
   }
   function show(wid, p) {
     if (cur && cur.wid === wid && cur.key === p.key) { cur.p = p; place(); return; }
     hide();
     if (!sized && doc.defaultView?.addEventListener) { sized = true; doc.defaultView.addEventListener('resize', () => place()); }
     const app = p.app && p.app !== 'link' ? p.app : '', name = p.title || appName(app) || 'Page';
     const ic = `<span class="lpk-ic" aria-hidden="true">${(app && icon(app)) || '<span class="lpk-glyph">↗</span>'}</span>`;
     const x = `<button type="button" class="lpk-x" data-lpk="dismiss" title="Dismiss" aria-label="Dismiss">×</button>`;
     card = doc.createElement('aside'); card.className = 'wos-link-peek'; card.setAttribute('aria-label', 'Link from this reply');
     card.innerHTML = `<div class="lpk-row">${ic}<span class="lpk-t"><b>${esc(name)}</b><small>Opens beside this chat</small></span>`
       + `<button type="button" class="lpk-open" data-lpk="open">Open</button>${x}</div><div class="lpk-pv" aria-hidden="true"></div>`;
     cur = { wid, key: p.key, p };
     const mine = cur;
     card.onclick = e => { const b = e.target.closest?.('[data-lpk]'); if (!b || cur !== mine) return; e.stopPropagation(); if (b.dataset.lpk === 'open') mine.p.open(); else mine.p.dismiss(); };
     const preview = () => {
       const box = card?.querySelector('.lpk-pv'), url = mine.p.url || mine.p.appUrl || '';
       place();
       if (!box || !url || box.firstChild || card.hasAttribute('data-nopv')) return;
       // a label strip in the panel's fill that the pointer grows out of (wizard-ux issue 2927)
       const h = doc.createElement('b'); h.className = 'lpk-pvh'; h.textContent = appName(app) || 'Preview'; box.appendChild(h);
       const f = doc.createElement('iframe'); f.src = url; f.tabIndex = -1; f.title = 'Preview'; // under the browser boundary an app's page never gets the shell's origin here either (no allow-same-origin)
       const B = window.WizBrowserBoundary, own = !B?.enabled || B.frameAttributes(url, app || undefined) === '';
       f.setAttribute('sandbox', own ? 'allow-same-origin allow-scripts' : 'allow-scripts'); f.setAttribute('allow', "geolocation 'none'; camera 'none'; microphone 'none'"); f.setAttribute('loading', 'lazy');
       box.appendChild(f);
     };
     card.onpointerenter = preview; card.onfocusin = preview;
     place();
   }
   return { show, hide, get current() { return cur ? { wid: cur.wid, key: cur.key } : null; } };
 }
 window.WosBoundView = { target, create, feedback, peekCard, badge: w => w.from?.sid ? `<span class="rv-tag" title="Feedback goes to ${window.WizCore.esc(w.from.title || w.from.sid)}">Review</span>` : '' };
})();
