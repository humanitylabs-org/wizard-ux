/* Wizard UX core: deep links (feature/chat-polish). Both shells.
 *
 *   ?session=<id>          open that thread inside the app (same path as the Android ACTION_THREAD handoff)
 *   ?view=<name>[&section] open a screen: work | chats | apps | settings | files | help | tour
 *   ?video=<32 hex>        play a Wizard attachment in the in-app viewer (checked with HEAD: must be video/*)
 *   ?open=<app id>         open an app (the desktop already had this; the phone gets it too)
 *     &page=<rel address>  ...at that page inside it, relative to the app's own address (e.g. `?start=service`);
 *                          the shell knows where each app lives, the app linking to it doesn't (wizard-social#24)
 *   ?agent=<agent id>      open that agent's own Chats (Agents MVP)
 * A session is more specific than a view, so it wins when both are present (legacy deepLink.ts).
 * The params are removed from the address bar once used (history entry and its state are kept), so a
 * reload doesn't replay them and Back walks the app's own stack: thread → Chats list → Home, never out.
 *
 * Shells register handlers once: WizCore.deeplink.handle({ thread(id), view(name, section), video(item), app(id) })
 * then call WizCore.deeplink.consume() when they're ready. Links inside messages to this app's own URL
 * (…/wizard-os-home/?session=…) go through WizCore.deeplink.route(url) instead of reloading the page.
 */
(() => {
  'use strict';
  const C = window.WizCore = window.WizCore || {};
  const SESSION_ID = /^(?!\.{1,2}$)[A-Za-z0-9._:-]{1,180}$/;
  const VIDEO_ID = /^[a-f0-9]{32}$/;
  const VIEWS = new Set(['home', 'work', 'chats', 'apps', 'store', 'install', 'agents', 'settings', 'files', 'usage', 'help', 'tour', 'skin']);
  const SECTIONS = new Set(['errors', 'working', 'ready', 'yesterday', 'pastWeek', 'deferred', 'archive', 'drafts']);
  const KEYS = ['session', 'view', 'section', 'video', 'open', 'page', 'agent', 'iw'];
  // &page= with ?open=: a relative address only (no scheme, no leading slash or backslash, no `..` step, no spaces).
  const PAGE = /^(?![/\\])(?![a-z][a-z0-9+.-]*:)[^\s\\]{1,1024}$/i;
  let H = null;
  const log = s => { window.__deeplinkLog = (window.__deeplinkLog || []).concat(s).slice(-30); };

  function parse(href) {
    let u; try { u = new URL(href, location.href); } catch (e) { return null; }
    const q = u.searchParams, out = {};
    const installing=q.get('view')==='install' || (u.protocol==='wizard:' && u.hostname==='install');
    const sid = q.get('session') || ''; if (!installing && SESSION_ID.test(sid)) out.session = sid;
    const view = u.protocol==='wizard:' && u.hostname==='install' ? 'install' : (q.get('view') || '').trim(); if (!out.session && (VIEWS.has(view) || window.WosFeatures?.has(view) || window.WosSettings?.features.some(f => f.aliases.includes(view)) || window.WosSettings?.systemPages?.includes(view))) { out.view = view; const s = q.get('section') || ''; if (SECTIONS.has(s)) out.section = s === 'deferred' ? 'ready' : s; } // Deferred lives at the bottom of Ready
    if (out.view === 'install') { const q=new URLSearchParams(u.search), shell=q.has('shell'); q.delete('shell'); out.install=u.protocol==='wizard:'?u.href:shell?'?'+q:u.search; }
    const vid = (q.get('video') || '').trim().toLowerCase(); if (VIDEO_ID.test(vid)) out.video = vid;
    const open = (q.get('open') || '').trim(); if (!out.session && !out.view && (/^[a-z0-9-]{1,64}$/i.test(open) || /^agent:[a-z0-9][a-z0-9-]{0,40}$/.test(open))) out.open = open;
    // iw=1 (wizard-ux issue 2713): an app's own icon handed this app to the main Wizard at this link (AppWindows
    // .inWizardPath), not a true outside link (a notification's Open): never ask the native bridge for the app's
    // own window either (Codex P1, wizard-ux#2778), even on a cold boot that looks the same as one.
    if (out.open && q.get('iw') === '1') out.fromIcon = true;
    const page = q.get('page') || '';
    if (out.open && !out.open.startsWith('agent:') && PAGE.test(page) && !/(^|\/)\.\.?(\/|[?#]|$)/.test(page)) out.page = page;
    // ?agent=<id>: that agent's own Chats (Agents MVP).
    const agent = (q.get('agent') || '').trim(); if (!out.session && !out.view && !out.open && /^[a-z0-9][a-z0-9-]{0,40}$/.test(agent)) out.agent = agent;
    return Object.keys(out).length ? out : null;
  }
  // Is this a link to this app (the Wizard UX page itself), as opposed to another app on the origin?
  function isOwn(u) {
    if(u?.protocol==='wizard:' && u.hostname==='install') return true;
    if (!u || u.origin !== location.origin) return false;
    // Thread links and app links (`?open=<app>`) own the old launcher roots; other root parameters and attachments are not shell routes.
    if ((u.pathname === '/' || u.pathname === '/wizard/') && SESSION_ID.test(u.searchParams.get('session') || '')) return true;
    // `/?open=<app>` (the link the app builder hands the owner, wizard-ux issue 1875) opens that app in Wizard, never
    // Wizard inside a link window titled with the host.
    if ((u.pathname === '/' || u.pathname === '/wizard/') && /^[a-z0-9-]{1,64}$/i.test(u.searchParams.get('open') || '')) return true;
    const here = location.pathname.replace(/[^/]*$/, ''); // …/wizard-os-home/
    return u.pathname === here || u.pathname === here + 'index.html' || u.pathname === here + 'desktop.html';
  }
  async function playVideo(id) {
    const url = `/wizard/attachments/${id}`;
    try {
      const r = await fetch(url, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
      const mime = (r.headers.get('content-type') || '').split(';')[0].trim();
      if (!r.ok || !mime.startsWith('video/')) { log('video:unavailable'); H?.toast?.('▶', 'That video isn’t available', 2200); return false; }
      const cd = r.headers.get('content-disposition') || '';
      const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/i) || [])[1] || '') || (cd.match(/filename="?([^";]+)"?/i) || [])[1] || 'Video';
      log('video:open');
      return !!H?.video?.({ url, mime, name, kind: 'video', id });
    } catch (e) { log('video:error'); return false; }
  }
  /* An app's icon hand-off is a jump, not a navigation (wizard-ux issue 2791, James, 10 Dec 2026: "direct might be
   * stronger"). While <html data-icon-jump> is set, the shell's slides and window moves paint in one frame (core/base.css),
   * and on a cold boot at the icon's link ("cold") the screen Wizard was last on stays hidden, so the first screen shown is
   * the app. The shell says when the app is in front (shown(), asked every frame; 3 s at most). It stays a moment longer
   * (SETTLE_MS, longer than the shell's own entrance animations: ai-apps' 320 ms, winIn's 380 ms) so none of them starts
   * over when it goes. */
  const JUMP_MS = 3000, SETTLE_MS = 500;
  let jumpT = 0;
  function jump(shown) {
    const h = document.documentElement, t = ++jumpT, until = performance.now() + JUMP_MS;
    if (!h.dataset.iconJump) h.dataset.iconJump = 'warm';
    const done = () => { if (t === jumpT) delete h.dataset.iconJump; };
    const tick = () => {
      if (t !== jumpT) return;
      let ok = false; try { ok = !!shown(); } catch (_) {}
      if (ok || performance.now() > until) setTimeout(done, SETTLE_MS);
      else requestAnimationFrame(tick);
    };
    tick();
  }
  if (parse(location.href)?.fromIcon) {
    document.documentElement.dataset.iconJump = 'cold';
    setTimeout(() => { if (!jumpT) delete document.documentElement.dataset.iconJump; }, 4 * JUMP_MS); // a shell that never took the link
  }
  // outside: the page's own link (Wizard opened with it, e.g. an Android notification's Open), not a tap inside Wizard.
  function run(d, src, outside = false) {
    if (!d || !H) return false;
    if (d.session) { log('session:' + d.session); H.thread(d.session); }
    else if (d.view) { log('view:' + d.view); H.view(d.view, d.section || '', d.install || ''); }
    // fromIcon: the hand-off is a jump, not a navigation (wizard-ux issue 2791): the shell passes jump() what shows the app.
    else if (d.open) { log('open:' + d.open); H.app?.(d.open, src || null, outside && !d.fromIcon, d.fromIcon ? jump : null, d.page || ''); }
    else if (d.agent) { log('agent:' + d.agent); H.agent?.(d.agent); }
    if (d.video) playVideo(d.video);
    return true;
  }
  function strip() {
    const u = new URL(location.href); let had = false;
    if (u.searchParams.get('view') === 'install') for(const k of ['repo','commit','from','build','sha256']) u.searchParams.delete(k);
    for (const k of KEYS) if (u.searchParams.has(k)) { u.searchParams.delete(k); had = true; }
    if (had) history.replaceState(history.state, '', u.pathname + (u.searchParams.toString() ? '?' + u.searchParams : '') + u.hash);
  }
  /* `&page=` of an app link, resolved against that app's own address: its same-origin path (or the whole address for an
   * app on another origin), or '' when there is none or it would leave the app (another origin, above its folder). */
  function pageOf(app, page) {
    if (!page || !app?.url) return '';
    let base, u; try { base = new URL(app.url, location.href); u = new URL(page, base); } catch (e) { return ''; }
    const dir = base.pathname.replace(/[^/]*$/, '');
    if (u.origin !== base.origin || !u.pathname.startsWith(dir) || /%(?:2f|5c|2e)/i.test(u.pathname)) return '';
    return u.origin === location.origin ? u.pathname + u.search + u.hash : u.href;
  }
  C.deeplink = {
    parse, isOwn, pageOf,
    // Normal Store window creation/reuse stays with each shell. Deliver without reloading its previous view.
    // store.js awaits WosAppSetup.ready before it sets window.__store, so the frame's own 'load' event can fire
    // first (wizard-ux#2715: about 1 in 3 taps opened the Store home with the link silently dropped); poll for
    // __store too, so a late-ready Store still gets the link once it appears.
    installInFrame(frame, query) {
      if(!frame) return false;
      let done=false;
      const send=()=>{ if(done) return true; const s=frame.contentWindow?.__store; if(!s) return false; done=true; s.openInstallLink(query); return true; };
      if(send()) return true;
      const start=Date.now();
      const poll=()=>{ if(send() || Date.now()-start>10000) return; setTimeout(poll,50); };
      frame.addEventListener('load',send,{once:true});
      poll();
      return true;
    },
    handle(h) { H = h; },
    /* Use the page's own deep link once, then take it out of the address bar. */
    consume() { const d = parse(location.href); strip(); if (d) run(d, null, true); return d; },
    /* A link clicked inside the app. True when it was ours and is now open in-app. src = the tapped link, so
     * an app it opens knows where it came from (Back closes it and lands there again). */
    route(href, src) { let u; try { u = new URL(href, location.href); } catch (e) { return false; } if (!isOwn(u)) return false; if (!H && C.oneAppLink) { C.oneAppLink(u); return true; } /* an app's own window has no shell handlers (wizard-ux issue 3410, core/single-app-session.js) */ const d = parse(u.href); if (!d) return !/[?&](session|view|video|open|agent)=/.test(u.search); /* a plain link to this shell: we are already here, never open Wizard inside Wizard */ run((u.pathname === '/' || u.pathname === '/wizard/') && d.session ? { session: d.session } : d, src); return true; },
    // A shell has registered its handlers (the Android app asks before routing an app icon's link: wizard-ux#2713).
    get ready() { return !!H; },
    get log() { return window.__deeplinkLog || []; },
  };
})();
