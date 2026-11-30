/* Wizard UX phone shell › full screen, clearing a desk, and links that open on a desk of their own. Moved out of app.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). The phone shell (app.js) calls this
 * once, where the code used to be, with the names it reads, and keeps the names it returns under their old names.
 * Names app.js declares only further down are late-bound: app.js hands them over through bindLate right after it
 * declares them, before anything here can run. Values app.js changes over time (its reassigned lets, like the window list W and the desks) stay in app.js;
 * this code reads and writes them as appVars.<name>, app.js's get/set accessors on the same variables, so every
 * read and write is live. Loaded just before app.js. The body below keeps app.js's indentation so `git log -L` and
 * patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.linkdesk = function ({ APP, appAt, APPS, appVars, closeDesk, closeSheets, deskOf, device, goDesk, LIVE, openWin, save, store, tourEv, vib, winEl, winTitle }) {
  let armBack, openApp, toast; // late-bound: app.js declares these after the call, see bindLate
  function setZen(on, quiet) {
    on = !!on; if (on === appVars.zen) return; appVars.zen = on;
    device.classList.toggle('zen', on); store.set('zen', on);
    clearTimeout(appVars.zenTipT); device.classList.remove('zen-tip');
    if (on && !quiet) {
      try { armBack(); } catch (e) {}
      void device.offsetWidth; device.classList.add('zen-tip');
      appVars.zenTipT = setTimeout(() => device.classList.remove('zen-tip'), 2400);
      const n = store.get('zenTips', 0);
      if (n < 3) { store.set('zenTips', n + 1); toast('↑', 'Swipe up from the bottom to bring the orb back', 2200); }
    }
    if (!quiet) { vib(on ? 8 : 6); tourEv('zen', { on }); }
  }
  function clearDesk(i) { closeDesk(i); }
  /* Apps open as windows. Views reuse a review window already on this desk. */
  function mountLinks() {
    if (appVars.LINKS || !window.WizLinks) return;
    appVars.LINKS = window.WizLinks.mount({
      // An installed Reader preview paints its loading frame in this tap task, just like desktop previews.
      // Do not send it through the launcher's asynchronous setup check; ordinary app links still use that gate.
      readerApp: () => APP.browser, readerOpen: href => openLinkDesk(href, null, true),
      parent: device, mode: 'sheet',
      onKeep: (url, title) => { const a = APPS.find(x => x.url && x.url.replace(/[#?].*$/, '') === url.replace(/[#?].*$/, '')); if (a) openApp(a); else { const o = appAt(url); openWin({ app: 'frame', url, title: o ? o.name : title, ...(o ? { appId: o.id } : {}) }); } },
      onChange: on => { device.classList.toggle('link-open', on); if (on) { closeSheets(true); armBack(); } },
    });
    // Phone (James, 10 Oct 2026): a tapped link opens on its own desk beside this one (see openLinkDesk).
    appVars.LINKS.route = (href, from) => openLinkDesk(href, from);
    window.WizLinks.intercept(device, appVars.LINKS);
  }
  /* A tapped internal link opens on its own desk right beside the one it came from, full screen at once.
   * Tapped in a Chats thread, that desk is in thread-feedback mode: amber edge, "Review" tag, and the orb sends what
   * James says as feedback to that thread. Back or ✕ closes it and lands on the thread again; Pin keeps it
   * as a normal desk. Links tapped inside a review desk navigate that same window (Back steps back). */
  function linkTitle(u) {
    const seg = decodeURIComponent(u.pathname.replace(/\/+$/, '').split('/').filter(Boolean)[0] || 'Wizard'); // never the bare host (issue 1875)
    const app = APPS.find(x => x.url && u.pathname.startsWith(x.url.replace(/[#?].*$/, '')));
    return app ? app.name : seg.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }
  // Where a tapped link came from: Back or ✕ on what it opened closes that and lands here again.
  function fromOf(srcId) {
    const src = appVars.W[srcId], sid = src?.app === 'chats' && src.thread && src.thread !== '__new__' ? src.thread : '';
    return { desk: appVars.desks[deskOf(srcId)]?.id || appVars.desks[appVars.idx].id, win: srcId || '', sid, title: sid ? (LIVE?.session(sid)?.title || winTitle(src)) : (src ? winTitle(src) : '') };
  }
  function openLinkDesk(href, fromEl, setupChecked = false) {
    let u; try { u = new URL(href, location.href); } catch (e) { return false; }
    if (u.origin !== location.origin) return false;
    const srcId = (fromEl && fromEl.closest ? fromEl.closest('.win')?.dataset.win : '') || appVars.desks[appVars.idx].focus;
    const src = appVars.W[srcId], rel = u.pathname + u.search + u.hash;
    const pageSlug = window.WosPages?.match(href);
    if (pageSlug && typeof linkAppsOn === 'function' && linkAppsOn()) return linkInApps(u, rel, srcId, pageSlug);
    if (pageSlug) return !!openWin({app:'pages', appId:'pages', pageSlug, from:fromOf(srcId)});
    // Without the Pages API preserve the ordinary link sheet, not a privileged frame.
    if (/^\/pages\//.test(u.pathname)) return false;
    const targetApp = appAt(rel);
    if (targetApp && !setupChecked && window.WosAppSetup)
      return window.WosAppSetup.gate(targetApp, () => openLinkDesk(href, fromEl, true));
    // a layout placing the shell's opens (apps.routeOpens): an app's page where it shows that app
    const routed = window.WosSkinHost?.routeOpen?.('link', { url: rel, title: '', app: targetApp ? targetApp.id : '' }, () => linkDesk(u, rel, srcId));
    return routed ? routed.value !== false : linkDesk(u, rel, srcId);
  }
  function linkDesk(u, rel, srcId) {
    if (typeof linkAppsOn === 'function' && linkAppsOn()) return linkInApps(u, rel, srcId);
    const src = appVars.W[srcId];
    if (src && src.from && src.app === 'frame') { const f = winEl(srcId)?.querySelector('iframe'); if (f) { try { window.WizAppServices?.expectLoad?.(f); f.contentWindow.location.href = u.href; } catch (e) { f.src = u.href; } return true; } }
    const open = Object.values(appVars.W).find(w => w.from && w.url === rel); if (open) { goDesk(deskOf(open.id)); return true; }
    const from = fromOf(srcId);
    window.__ovLog = (window.__ovLog || []).concat('link:' + rel).slice(-30);
    const owner = appAt(rel); // a page inside an installed app opens as that app, with its services
    return !!openWin({ app: 'frame', appId: owner ? owner.id : 'link', url: rel, title: owner ? owner.name : linkTitle(u), from });
  }
  /* Links open in Apps (wizard-ux issue 2197, switch wizard/link-apps, off by default; James, 1 Dec 2026: "when it links
   * to something that opens it, it should open it in the app tab and highlight that and make that the focused additional
   * app. Not this weird popover style."). While on, a same-origin link tapped in a thread (or in an app's frame) opens
   * its target as an ordinary window, no review trail: an installed app (or its page) through openApp, reusing its open
   * window, so the sections (app-sections.js) make it the Apps app exactly like a pick from the App selector (the slot
   * app and Chats go to their own sections); any other page as a plain page window. The place it came from is kept as
   * `linkBack`: the first Back from it lands there again (app-back.js). Off: links open on a review desk as before. */
  const LINK_APPS = 'wizard/link-apps';
  function linkAppsOn() { try { const h = document.documentElement; return h.dataset.shell !== 'desktop' && (h.dataset.tweaks || '').split(' ').includes(LINK_APPS); } catch (_) { return false; } }
  const linkLive = w => !!w && !w.from && !w.bound && deskOf(w.id) >= 0;
  function linkBackTo(w, back) {
    if (!w || !back || !back.desk || back.win === w.id) return;
    w.linkBack = { desk: back.desk, win: back.win || '', sid: back.sid || '' }; save();
  }
  // a: an installed app; path: the page of it the link names ('' for the app as it is); back: fromOf(the source window)
  function openInApps(a, path, back) {
    if (!a) return false;
    if (a.kind !== 'wizard' || !a.url) return openApp(a);
    openApp(a, path ? { path } : {}, { setupChecked: true });
    linkBackTo(Object.values(appVars.W).find(w => w.app === 'frame' && w.appId === a.id && linkLive(w)), back);
    return true;
  }
  function linkInApps(u, rel, srcId, pageSlug) {
    const back = fromOf(srcId), mine = pageSlug ? w => w.app === 'pages' && w.pageSlug === pageSlug : w => w.app === 'frame' && w.appId === 'link' && w.url === rel;
    if (!pageSlug) { const owner = appAt(rel); if (owner) return openInApps(owner, rel, back); }
    window.__ovLog = (window.__ovLog || []).concat('link-apps:' + rel).slice(-30);
    const here = Object.values(appVars.W).find(w => linkLive(w) && mine(w));
    if (here) { closeSheets(true); goDesk(deskOf(here.id), true); linkBackTo(here, back); return true; }
    const w = openWin(pageSlug ? { app: 'pages', appId: 'pages', pageSlug } : { app: 'frame', appId: 'link', url: rel, title: linkTitle(u) });
    linkBackTo(w, back); return !!w;
  }
  return { clearDesk, fromOf, linkAppsOn, linkTitle, mountLinks, openInApps, openLinkDesk, setZen, bindLate: v => { if ('armBack' in v) armBack = v.armBack; if ('openApp' in v) openApp = v.openApp; if ('toast' in v) toast = v.toast; } };
};
