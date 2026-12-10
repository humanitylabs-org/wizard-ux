/* Wizard UX desktop shell › the Importer once beside the first chat (Miguel, 9 Dec 2026, wizard-ux issue 2656). The
 * Importer left onboarding (Mac setup and the Welcome): it is on the disk, pinned in the Apps column, and opens by itself
 * once per box, on the right of the chat, right after the owner's first message. Moved out of desktop.js and made
 * reliable for a fresh Wizard for Mac (Miguel, 9 Dec 2026: "100% reliable for every new user"):
 *   - Any owner send counts (core/outbox.js 'wizard:owner-send'): typed in the composer or the Welcome's Say hello,
 *     a voice reply, the orb, a suggested prompt, a new chat or a reply in setup's first chat. Never an orb take that
 *     is only being routed, a recording made elsewhere, or a send to another agent than the box's default one.
 *   - "A box with history never gets it": the box may hold at most one other chat of the owner's. Chats the box makes
 *     itself (scheduled jobs such as the Morning Report, the Tips thread, reminders, app and agent chats, background
 *     work, setup's wake-up check) are not the owner's history, and the chat just sent into is not counted either.
 *   - The box's chat list or app list not read yet when the message goes (a fresh window): it waits for both.
 *   - The Importer still installing or starting (listed without its page, the Store installing it, or its page not
 *     answering yet): it opens anyway, on its getting-ready page (core/app-getting-ready.html), which turns into the
 *     Importer once its page answers.
 *   - Once = the box's ui-preferences migration marker 'importer-beside-once', read before it opens and claimed only
 *     after the pane is on screen (a failed open tries again on the next message; no other device or reload opens it
 *     again once it showed). The claim is atomic on the box: two devices sending at the same moment may both open it,
 *     and the one whose claim loses closes its own pane again, so it stays open on one. After a close it comes back
 *     only from the Apps column.
 *   - The getting-ready page is watched from here, not from inside it (under the browser boundary an app window is an
 *     opaque sandbox that can read neither the shell nor the box): once the box lists the Importer's page and that page
 *     answers, the window goes to it and follows the registry again.
 *   - Placed like a reply's link view (core/bound-view.js): the AI apps view's split (WosAppRail.openSplit), else the
 *     beside route, else a window beside the chat. Links waiting for a tap (wizard-ux issue 2131, on for everyone) is
 *     about a reply's links; this one first-run open is Miguel's own call and opens with it on (it once skipped there,
 *     and making that switch permanent removed this open altogether).
 * Loaded just before desktop.js, which calls it once with the names it reads. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.desktopParts = window.WizCore.desktopParts || {};
window.WizCore.desktopParts.importer = function ({ APP, C, closeWin, desktopVars, focusWin, LIVE, newWin, save, winEl, wsOf }) {
  const ID = 'importer', MARKER = 'importer-beside-once', READY = 'core/app-getting-ready.html';
  const PREFS = '/wizard/v1/ui-preferences', SEED = PREFS + '/seed';
  // Chats the box makes by itself (agent-service: scheduler wizard_schedule_, onboarding wizard_tips_, app and agent
  // chats, cron deliveries such as the Morning Report), never the owner's history.
  const BOX_MADE = /^(?:cron_|wizard_(?:schedule|tips|app|agent)_)/;
  const ownerChat = s => !!s && typeof s.id === 'string' && !s.synthetic && !s.optimistic && !s.hidden && !s.background && !s.backgroundResult
    && s.source !== 'cron' && s.source !== 'wizard-setup' && !BOX_MADE.test(s.id);
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const log = s => { window.__importerOnceLog = (window.__importerOnceLog || []).concat(s).slice(-40); };
  let busy = false, done = false;
  const readyUrl = to => { const u = new URL(READY, location.href); u.searchParams.set('id', ID); if (to) u.searchParams.set('to', to); u.searchParams.set('name', APP[ID]?.name || 'Importer'); return u.pathname + u.search; };
  const isReady = u => typeof u === 'string' && u.includes(READY);
  const mine = () => Object.values(desktopVars.W).find(x => x.app === 'frame' && x.appId === ID && wsOf(x.id) >= 0) || null;
  const known = () => !!APP[ID] || (C.backendApps?.() || []).some(a => a?.id === ID) || (C.installs?.list?.() || []).some(r => r?.id === ID && r.state === 'installing');
  async function until(ok, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (ok()) return true; await nap(250); } return ok(); }
  async function answers(url) {
    try { const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(5000) }); return r.ok; } catch (_) { return false; }
  }
  async function marked() {
    const r = await fetch(PREFS, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw new Error('preferences ' + r.status);
    return Object.hasOwn((await r.json())?.migrations || {}, MARKER);
  }
  const claim = () => fetch(SEED, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marker: MARKER, launcher: {} }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  // Open it on the right of the chat. With no page yet (or one that doesn't answer), the registry's record is lent the
  // getting-ready page for this one open, so every placement (the split, the beside route, a window) runs as for any app.
  // (An app's first open may wait on its setup check, core/app-setup.js gate, so the loan lasts until its window exists;
  // the window then keeps the getting-ready page as its own address, which a rebuilt registry can't take away.)
  async function place(url) {
    const real = APP[ID], lend = !real?.url || url !== real.url;
    const lent = lend ? { ...(real || (C.backendApps?.() || []).find(a => a?.id === ID) || { id: ID, name: 'Importer', kind: 'wizard' }), id: ID, url } : null;
    if (lent) APP[ID] = lent;
    try {
      if (!(window.WosAppRail?.state && window.WosAppRail.openSplit(ID))) {
        let ran = false;
        const focus = desktopVars.ws[desktopVars.cur]?.focus, go = () => { ran = true; newWin({ app: 'frame', appId: ID, ...(lend ? { url } : {}) }, {}); if (desktopVars.W[focus]) focusWin(focus, { scroll: false }); return true; };
        window.WosSkinHost?.routeOpen?.('beside', { url: '', app: ID }, go);
        if (!ran && !mine()) go();
      }
      await until(mine, 6000);
    } finally {
      if (lent && APP[ID] === lent) { if (real) APP[ID] = real; else delete APP[ID]; }
      const w = mine();
      if (lend && w) {
        if (!w.url || !w.title) { w.url ||= url; w.title ||= lent.name || 'Importer'; save(); }   // its name, never the address, in its header
        const f = winEl(w.id)?.querySelector('iframe');
        if (f && !isReady(f.getAttribute('src') || '')) f.src = url;
      }
    }
  }
  // While its window shows the getting-ready page: the box's app list is read again now and then, and once it names the
  // Importer's page and that page answers, the window goes there.
  let watching = false;
  async function watchReady() {
    if (watching) return; watching = true;
    try {
      for (let i = 0, last = 0; i < 400; i++) {
        const w = mine(); if (!w || !isReady(w.url)) return;
        if (!APP[ID]?.url && Date.now() - last > 6000) { last = Date.now(); await Promise.resolve(C.refreshApps?.()).catch(() => {}); }
        const page = APP[ID]?.url || new URL(w.url, location.href).searchParams.get('to') || '';
        if (page && !isReady(page) && await answers(page)) {
          const f = winEl(w.id)?.querySelector('iframe');
          delete w.url; save();
          if (f) f.src = page;
          log('ready'); return;
        }
        await nap(i < 30 ? 2000 : 5000);
      }
    } finally { watching = false; }
  }
  const onScreen = () => { const w = mine(), el = w && winEl(w.id); return !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 80; };
  async function once(d) {
    if (busy || done) return;
    busy = true;
    try {
      // a fresh window: the box's chats and its app list may not be read yet
      if (!await until(() => LIVE?.ok && Array.isArray(LIVE.sessions), 30000)) { log('no-chats'); return; }
      let t; await Promise.race([Promise.resolve(C.appsLoaded?.()).catch(() => {}), new Promise(r => { t = setTimeout(r, 20000); })]); clearTimeout(t);
      const others = LIVE.sessions.filter(s => ownerChat(s) && s.id !== d.sessionId);
      if (others.length > 1) { log('history:' + others.length); done = true; return; }
      if (!known()) { await Promise.resolve(C.refreshApps?.()).catch(() => {}); if (!known()) { log('not-installed'); return; } }
      if (await marked()) { log('marked'); done = true; return; }
      if (mine()) { log('already-open'); done = true; await claim(); return; }
      const page = APP[ID]?.url || '';
      const url = page && await answers(page) ? page : readyUrl(page);
      log('open:' + (url === page ? 'page' : 'getting-ready'));
      await place(url);
      if (!await until(onScreen, 8000)) { log('not-shown'); return; }
      if (isReady(mine()?.url)) watchReady();
      const j = await claim(); done = true; log('claimed:' + !!j?.seeded);
      // another device claimed it a moment before: it stays open there, this one closes its own again
      if (j && j.seeded === false) { const w = mine(); if (w) closeWin(w.id, true); log('lost-claim'); }
    } catch (e) { log('error:' + (e?.message || e)); }
    finally { busy = false; }
  }
  document.addEventListener('wizard:owner-send', e => { const d = e.detail || {}; if (d.agent) return; once(d); });
  // Mac setup sends the owner's first message itself ('Start chatting' creates the "Meet <name>" chat and its first
  // message from the setup page), so no 'wizard:owner-send' fires in this window for it (Miguel, 10 Dec 2026: the
  // Importer never showed on the right after setup). A fresh box, whose only owner chat is one made in the last day,
  // gets it as soon as that chat is on the list; the once marker still keeps it to one time per box.
  (async () => {
    for (let i = 0; i < 240 && !done; i++) {
      await nap(i < 20 ? 1500 : 5000);
      if (busy || done || !LIVE?.ok || !Array.isArray(LIVE.sessions)) continue;
      const mineChats = LIVE.sessions.filter(ownerChat);
      if (mineChats.length > 1) { log('fresh:history'); return; }
      const first = mineChats[0];
      if (!first) continue;
      const t = first.startedAt ?? first.started_at ?? first.createdAt ?? first.created_at, born = typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t || '') || 0;
      if (!born || Date.now() - born > 864e5) { log('fresh:old-chat'); return; }
      log('fresh:first-chat'); await once({ sessionId: first.id });
      return;
    }
  })();
  // a reload while it is still getting ready
  setTimeout(() => { if (isReady(mine()?.url)) watchReady(); }, 3000);
  return { once };
};
