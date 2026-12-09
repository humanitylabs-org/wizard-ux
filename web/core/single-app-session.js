/* One registered frontend, existing platform services, zero workspace state. */
(() => {
  'use strict';
  const policy = window.WizHomeScreenPolicy;
  if (!policy?.mode) return;
  const id = policy.id, key = policy.key(location.origin, id), registry = window.WizCore.apps('mobile');
  /* Chats on its own home-screen icon (humanitylabs-org/wizard-os#1103, switch wizard/chats-home-icon, off by default):
   * the Android app's Chats icon opens this page as app-session=wizard (Chats' id, core/apps.js). With the switch on,
   * this window is the real Chats (WizChatsHost: list, threads, composer, voice reply) full screen, with no bottom bar
   * and no orb; it keeps no desks, so the main Wizard's windows are never touched. With it off: App unavailable. */
  const CHATS_ID = 'wizard', CHATS_SWITCH = 'wizard/chats-home-icon';
  const chatsMode = id === CHATS_ID;
  const chatsSwitch = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(CHATS_SWITCH); } catch (_) { return false; } };
  const device = document.getElementById('device');
  device.classList.add('immersive');
  const win = document.createElement('article');
  // Chats uses this DOM identity in selectors; the JSON storage key is not a selector-safe window id.
  const wid = 'single-app';
  win.id = 'singleApp'; win.className = 'win full'; win.dataset.win = wid;
  device.appendChild(win);
  let frame = null, app = null, detach = null, mountedURL = '', loaded = false, cut = 0, top = 0;
  /* Same header in every app (wizard-os issue 1205, on for everyone): an app opened from its own home-screen icon gets the
   * header a phone window gives it, the app's name at the top left and its own buttons on the right (WizAppServices paints
   * them into this .wbar, as in a window). Its look is in core/home-screen-apps.css. Chats' own icon, or no app here:
   * nothing is drawn. */
  let head = null;
  function syncHead() {
    if (chatsMode || !frame?.isConnected || frame.parentNode !== win) { if (head) { head.remove(); head = null; win.classList.remove('has-app-head'); } return; }
    if (!head || head.parentNode !== win) {
      head = document.createElement('header'); head.className = 'wbar wapp-head';
      head.append(document.createElement('span')); head.firstChild.className = 'wt'; win.prepend(head);
      // The app's chats button (core/app-chats.js paints it here): this window is no desk window, so the shell's
      // window-bar clicks (app-cards.js) never reach it; it opens this app's chats itself (wizard-ux#2371).
      head.addEventListener('click', e => { if (e.target.closest?.('[data-wact="appchats"]')) window.WosAppChats?.tapButton(wid); });
      // Buttons the app already gave before the header was drawn: paint them now, as a window's bar has them.
      const box = document.createElement('span'); box.className = 'wtools'; head.append(box);
      let painted = false; try { painted = window.WizAppServices?.titlebar?.render?.(frame, box) === true; } catch (_) {}
      if (painted) head.classList.add('has-tools'); else box.remove();
    }
    head.firstChild.textContent = policy.displayName(app || { id, name: '' });
    win.classList.add('has-app-head'); // the app is presented as in a window (core/appearance-host.js)
  }
  /* Bottom navigation (wizard-ux issue 2648, switch wizard/standalone-app-bottom-navigation, off by default): an app on its
   * own icon gets one bar along the bottom: the places the app itself declares (WizardApp.tabs.set, the contract of
   * wizard-ux#2544; core/app-services.js hands them here instead of drawing its tab bar), split left and right of the
   * orb, which sits in the bar's middle (the exact middle of the safe width), and AI Chats at the far right: the app's
   * chats button (core/app-chats.js paints it, badge and all, into this bar's right side instead of the header). The
   * app's frame ends above the bar, so nothing of the app is under it. Look: core/home-screen-apps.css (.wapp-nav), skin
   * tokens only. An app that declares no places (or none right now) keeps the floating orb. Off: nothing is drawn and
   * the orb floats bottom right as before. Not on Chats' own icon. */
  const NAV_SWITCH = 'wizard/standalone-app-bottom-navigation';
  const navSwitch = () => { try { return (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(NAV_SWITCH); } catch (_) { return false; } };
  let nav = null, navKey = '';
  const navRight = () => (nav?.isConnected ? nav.querySelector(':scope > [data-side="r"]') : null);
  const navTabs = () => { try { return (frame && window.WizAppServices?.tabs?.of(frame)) || []; } catch (_) { return []; } };
  function syncNav() {
    // Only an app that declares places gets the bar (inside a Messenger thread, say, it declares none): otherwise the
    // orb floats bottom right as before, never a bar holding only the orb.
    const tabs = navTabs();
    // tabs.of holds only the places the app was told this bar draws (its own copy hidden on that answer), so the bar
    // follows that answer, not the switch alone: a flip waits for the reload below (restale) and never leaves the app
    // with its places shown twice or nowhere.
    const want = !chatsMode && !!frame?.isConnected && frame.parentNode === win && tabs.length > 0;
    if (!want) {
      if (nav) { nav.remove(); nav = null; navKey = ''; win.classList.remove('has-app-nav'); window.WosAppChats?.refresh?.(); syncAppOrb(); }
      return;
    }
    if (!nav || nav.parentNode !== win) {
      nav = document.createElement('nav'); nav.className = 'wapp-nav'; navKey = '';
      nav.innerHTML = '<div class="wapp-nav-side" data-side="l"></div><span class="wapp-nav-mid" aria-hidden="true"></span><div class="wapp-nav-side" data-side="r"></div>';
      nav.addEventListener('click', e => {
        const b = e.target.closest?.('button'); if (!b || !nav?.contains(b)) return;
        if (b.dataset.wact === 'appchats') window.WosAppChats?.tapButton(wid);
        else if (b.dataset.tab && frame) {
          // With the app's chats list (or a chat from it) over the app, a place first closes it, then opens there.
          if (chats?.isHosted(wid)) chats.closeHosted(wid);
          window.WizAppServices?.tabs?.tap(frame, b.dataset.tab);
        }
      });
      win.append(nav); win.classList.add('has-app-nav');
      // AI Chats is this bar's, not the header's: the header's chats button goes, and app-chats.js paints it here.
      head?.querySelector(':scope > [data-wact="appchats"]')?.remove();
      window.WosAppChats?.refresh?.(); syncAppOrb();
    }
    nav.setAttribute('aria-label', `${policy.displayName(app || { id, name: '' })} places`);
    const key = JSON.stringify(tabs); if (key === navKey) return; navKey = key;
    // The app's places plus AI Chats, half on each side of the orb (AI Chats always last on the right).
    const left = Math.floor((tabs.length + 1) / 2);
    nav.classList.toggle('dense', tabs.length + 1 - left >= 3); // three to a side: a narrower middle and smaller words
    const btn = t => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'wapp-nav-b' + (t.on ? ' on' : ''); b.dataset.tab = t.id;
      if (t.on) b.setAttribute('aria-current', 'page');
      const w = document.createElement('span'); w.className = 'wapp-nav-t'; w.textContent = t.label; b.append(w);
      if (t.count) { const c = document.createElement('i'); c.className = 'wapp-nav-n'; c.textContent = t.count > 99 ? '99+' : String(t.count); b.append(c); }
      b.setAttribute('aria-label', t.label + (t.count ? `, ${t.count}` : ''));
      return b;
    };
    nav.querySelector(':scope > [data-side="l"]').replaceChildren(...tabs.slice(0, left).map(btn));
    const right = navRight(), chatsBtn = right.querySelector(':scope > [data-wact="appchats"]');
    for (const b of [...right.querySelectorAll(':scope > [data-tab]')]) b.remove();
    for (const t of tabs.slice(left)) right.insertBefore(btn(t), chatsBtn);
  }
  // What app-services.js answers an app's WizardApp.tabs.set here: whether this bar draws its places now.
  window.WizAppServices?.tabs?.presenter?.(f => navSwitch() && !chatsMode && !!f && f === frame && f.isConnected && f.parentNode === win);
  // The switch flipped with the app open: the app hid (or kept) its own places on the old answer, so it is reloaded at
  // the place it is on to ask again; while it holds unsaved work (WizardApp.update.hold) it waits until that is released.
  function restale() {
    if (!frame || window.WizAppServices?.tabs?.stale?.(frame) !== true) return;
    window.WizAppServices.expectLoad?.(frame);
    try { frame.contentWindow.location.reload(); } catch (_) { try { frame.src = frame.src; } catch (_) {} }
  }
  addEventListener('wizard:app-tabs', () => syncNav());
  addEventListener('wizard:app-holds', () => restale());
  // An app's window attaches no skin host (only Chats' does, below), so the experience never applied the owner's switch
  // list here and the device's boot guess of it ran out after 20 s (core/skin-host-host.js BOOT_GUESS_MS): this bar's
  // switch dropped off by itself. While it is on, the experience is asked for the real list once it has loaded (the slim
  // page brings it with its extras, core/pin-doc.js) and again on every return to the page (the switch may have been
  // turned off elsewhere meanwhile); with no shell that only paints data-tweaks, no tweak package runs in the app's
  // window. Off: nothing is asked, as before.
  if (!chatsMode) {
    const switches = () => { if (!navSwitch() || !window.WosExperience?.refresh) return; try { void Promise.resolve(window.WosExperience.refresh()).catch(() => {}); } catch (_) {} };
    addEventListener('wos:pin-extras', switches, { once: true });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', switches, { once: true }); else switches();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) switches(); });
  }
  try { new MutationObserver(() => { syncNav(); restale(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  /* Orb in every app (wizard-ux issue 2273, on for everyone; core/app-chats.js): an app opened
   * from its own home-screen icon has no bar, so it gets the orb at the bottom right, in the same spot for every app. A
   * tap talks to this app (tap again to send); the new chat opens over the app. The app's chats open from the header's
   * chats button or a swipe in from the right edge. Not drawn on Chats' own icon. It always shows in a WizardOS window:
   * Android's floating orb is the one that hides there (the window reports itself in front; wizard-ux#2371).
   * wizard-ux issue 2372: the orb floats over the app (no strip under it: the app keeps the whole screen) and is the
   * shell's own orb (web/orb.js), not a CSS drawing. It never leaves an app control untappable: liftOrb() moves it up
   * clear of a control that stays put on the screen under its spot, and steps aside at the end of a list whose last
   * control it would cover. */
  let appOrb = null, orbHost = false, orbGL = null, recBar = null, recTick = 0;
  // The app's chats list (wizard-ux issue 2584) repaints on live changes as Chats' own list
  // does here (chatsMount): this page has no shell loop that repaints a list over the app.
  let appListOn = false;
  // Its views (Inbox, Sent, Archived, tags) switch as Chats' own do on this page (chatsMode below): the same switcher.
  function loadSwitcher(on) {
    return new Promise(done => {
      if (window.WizCore.appParts?.chatsswitchDesk) return done();
      const s = document.createElement('script'), release = document.querySelector('meta[name="wos-release"]')?.content || '';
      const u = new URL('app-chatsswitch.js', document.baseURI); if (release) u.searchParams.set('v', release);
      s.src = u.href; s.onload = s.onerror = () => done(); document.head.appendChild(s);
    }).then(() => {
      const make = window.WizCore.appParts?.chatsswitchDesk;
      if (make && !window.WizCore.chatsSwitcher) window.WizCore.chatsSwitcher = make({ on });
    });
  }
  function appListLive() {
    if (!appListOn) void loadSwitcher(() => !!chats?.isHosted(wid) && !!chats.ch(wid).appList).then(() => {
      const el = win.querySelector(':scope > .hosted-thread.app-chats-list');
      if (el && chats?.isHosted(wid) && !threadWindow.thread) chats.renderChatList(threadWindow, el);
    });
    void Promise.resolve(window.WizLive?.refresh?.()).catch(() => {});
    if (appListOn || !window.WizLive?.onChange) return;
    appListOn = true;
    window.WizLive.onChange(() => {
      const el = win.querySelector(':scope > .hosted-thread.app-chats-list');
      if (el && chats?.isHosted(wid) && !threadWindow.thread && !el.contains(document.activeElement) && !chats.holdList?.(wid)) chats.renderChatList(threadWindow, el);
    });
  }
  const orbFacts = () => !chatsMode && frame?.isConnected && frame.parentNode === win ? { wid, app: app?.id || id, name: policy.displayName(app || { id, name: '' }), el: win, bar: navRight() || head, body: win } : null;
  const orbCtx = () => ({ ...orbFacts(), toast, paint: syncAppOrb,
    openThread: (sid, opts) => chats?.openHosted(wid, frame, sid, opts) === true || slimThread(sid, opts),
    newChat: opts => chats?.openHosted(wid, frame, '__new__', opts) === true || slimThread('__new__', opts) });
  /* The slim pin page never loads orb.js (core/pin-doc.js kind 's'). orb.js draws its main orb on #orb as it loads, so
   * a page without one gets a hidden stand-in put to sleep at once, as core/skin-host-boot.js does for the desktop. */
  let orbLib = null;
  function loadOrbLib() {
    if (typeof window.Orb?.create === 'function') return Promise.resolve(true);
    return orbLib ||= new Promise(done => {
      const standIn = !document.getElementById('orb');
      if (standIn) {
        const c = document.createElement('canvas'); c.id = 'orb'; c.hidden = true; c.width = c.height = 1;
        const f = document.createElement('img'); f.id = 'orbFallback'; f.alt = ''; f.hidden = true;
        const box = document.createElement('div'); box.hidden = true; box.dataset.orbStandIn = ''; box.append(c, f); document.body.append(box);
      }
      const s = document.createElement('script'), release = document.querySelector('meta[name="wos-release"]')?.content || '';
      const u = new URL('orb.js', document.baseURI); if (release) u.searchParams.set('v', release);
      s.src = u.href;
      s.onload = () => { if (standIn) try { window.Orb?.sleep?.(true); } catch (_) {} done(typeof window.Orb?.create === 'function'); };
      s.onerror = () => { orbLib = null; done(false); };
      document.head.appendChild(s);
    });
  }
  const ORB_MODE = { idle: 'idle', listen: 'listen', paused: 'paused', busy: 'think' };
  // Dictating: the main orb's blue modes (type at rest over a focused field, typing while it records).
  const DICT_MODE = { idle: 'type', listen: 'typing', paused: 'paused', busy: 'think' };
  let orbMode = 'idle';
  function drawOrb(btn) {
    const canvas = btn.querySelector('canvas'), pic = btn.querySelector('img');
    loadOrbLib().then(ok => {
      if (!ok || btn !== appOrb || !btn.isConnected) return;
      try {
        orbGL = window.Orb.create(canvas, pic, { R: .5 });
        orbGL.setRestingMotion?.(false); // still at rest, like the phone's dock orb; live while listening or sending
        orbGL.setMode(orbMode);
      } catch (e) { console.warn('app orb', e); }
    });
  }
  /* Lift: a control that stays on the screen while the app scrolls (fixed or sticky, or in a part of the app that
   * doesn't scroll) and sits under the orb's resting spot moves the orb up, clear above it. Read from the app's own
   * page (same-origin frames); a sandboxed app (browser boundary) works it out itself and tells the shell
   * (WizBrowserBoundary.orbSpot / orbLift). A same-origin app reads the space the orb takes above the bottom edge as
   * --wos-orb-inset. */
  /* The orb's spot over an app page (wizard-ux issue 2372), in the page's own coordinates: box = where it rests.
   * A control that stays on the screen while the page scrolls (fixed or sticky, or in a part that doesn't scroll) under
   * it moves the orb up, clear above it (lift, px). A control in a list scrolled to its end, whose middle is under the
   * orb or that has no finger-wide part left beside it, can't be scrolled out from under it: the orb steps aside
   * (aside) until the list scrolls back. The same in core/single-app-session.js and core/browser-boundary-client.js. */
  const ORB_TAPPABLE = 'a[href],button,input:not([type="hidden"]),select,textarea,label,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="switch"],[role="checkbox"],[role="radio"],[role="slider"],[role="textbox"],[role="searchbox"],[role="combobox"],[contenteditable=""],[contenteditable="true"],[onclick],[tabindex]:not([tabindex="-1"])';
  const ORB_FIELD = /^(INPUT|TEXTAREA|SELECT)$/;
  function orbClear(doc, w, box, vw, vh) {
    const scrolls = n => n && n.scrollHeight > n.clientHeight + 1, atEnd = n => n.scrollTop + n.clientHeight >= n.scrollHeight - 2;
    const kind = el => {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = w.getComputedStyle(n);
        if (cs.position === 'fixed' || cs.position === 'sticky') return 'stays';
        // A list that is itself focusable (Messenger's chat, role=log tabindex=0, wizard-ux issue 2476): what sits under
        // the orb is its content, which scrolls away, also while it is still too short to scroll or loading. A text box
        // scrolling its own text stays a control.
        if (n === el && !ORB_FIELD.test(el.tagName || '') && !el.isContentEditable && /(auto|scroll|overlay)/.test(cs.overflowY)) return 'moves';
        if (n !== el && /(auto|scroll|overlay)/.test(cs.overflowY) && scrolls(n)) return atEnd(n) ? 'end' : 'moves';
      }
      const se = doc.scrollingElement;
      return scrolls(se) ? (atEnd(se) ? 'end' : 'moves') : 'stays';
    };
    const max = Math.max(0, box.y - 120);
    let lift = 0, aside = false;
    for (let round = 0; round < 4; round++) {
      const O = { left: box.x, right: box.x + box.w, top: box.y - lift, bottom: box.y - lift + box.h };
      let top = Infinity; aside = false;
      for (const fx of [.15, .5, .85]) for (const fy of [.15, .5, .85]) {
        const x = O.left + box.w * fx, y = O.top + box.h * fy;
        if (x < 0 || y < 0 || x > vw || y > vh) continue;
        let el = null; try { el = doc.elementFromPoint(x, y)?.closest?.(ORB_TAPPABLE); } catch (_) { el = null; }
        const k = el ? kind(el) : 'moves';
        if (k === 'moves') continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (k === 'stays') { top = Math.min(top, r.top); continue; }
        const b = Math.min(r.bottom, vh), cx = (r.left + r.right) / 2, cy = (r.top + b) / 2;
        const free = Math.max(O.left - r.left, r.right - O.right) >= 32 || Math.max(O.top - r.top, b - O.bottom) >= 24;
        if ((cx >= O.left && cx <= O.right && cy >= O.top && cy <= O.bottom) || !free) aside = true;
      }
      if (top === Infinity) break;
      const next = Math.min(max, Math.ceil(box.y + box.h - top + 8));
      if (next <= lift) break;
      lift = next;
    }
    return { lift, aside };
  }
  let orbLift = 0, orbAside = false, liftT = 0, liftDoc = null, liftObs = null, liftInset = '', orbBB = null;
  let liftAt = 0, liftOwnStyle = null;
  function liftOrb() {
    liftT = 0; liftAt = Date.now();
    if (!appOrb?.isConnected || !frame?.isConnected) return;
    let w = null, doc = null;
    try { w = frame.contentWindow; doc = frame.contentDocument; } catch (_) { w = doc = null; }
    // Where the orb rests: its layout box (the lift is a translate, so a lift still under way doesn't move it).
    const fr = frame.getBoundingClientRect(), wr = win.getBoundingClientRect();
    const o = { left: wr.left + appOrb.offsetLeft, top: wr.top + appOrb.offsetTop, width: appOrb.offsetWidth, height: appOrb.offsetHeight };
    const rest = { left: o.left, right: o.left + o.width, top: o.top, bottom: o.top + o.height };
    let lift = 0, aside = false;
    if (nav?.isConnected) { // in the bottom bar (issue 2648): over no part of the app, so nothing to clear
      if (orbAside) { orbAside = false; appOrb.classList.remove('aside'); }
      if (orbLift) { orbLift = 0; win.style.setProperty('--wapp-orb-lift', '0px'); }
      if (liftInset && liftInset !== '0px') { liftInset = '0px'; try { frame.contentDocument?.documentElement.style.setProperty('--wos-orb-inset', '0px'); liftOwnStyle = frame.contentDocument?.documentElement.getAttribute('style') ?? null; } catch (_) {} }
      return;
    }
    const BB = window.WizBrowserBoundary, box = { x: rest.left - fr.left, y: rest.top - fr.top, w: rest.right - rest.left, h: rest.bottom - rest.top };
    if (!doc?.documentElement && BB?.orbSpot && o.width) {
      // A sandboxed app (browser boundary): the app itself works it out and tells the shell (core/browser-boundary-client.js).
      if (!orbBB) orbBB = BB.onOrbLift?.(f => { if (f === frame) liftSoon(0); }) || (() => {});
      BB.orbSpot(frame, box);
      lift = Math.min(Math.max(0, box.y - 120), BB.orbLift?.(frame) || 0); aside = BB.orbAside?.(frame) === true;
    } else if (doc?.documentElement && w && o.width) {
      ({ lift, aside } = orbClear(doc, w, box, fr.width, fr.height));
    }
    if (aside !== orbAside) { orbAside = aside; appOrb.classList.toggle('aside', aside); }
    if (lift !== orbLift) { orbLift = lift; win.style.setProperty('--wapp-orb-lift', lift + 'px'); }
    const inset = Math.max(0, Math.round(fr.bottom - (rest.top - lift))) + 'px';
    if (doc?.documentElement && inset !== liftInset) { liftInset = inset; try { doc.documentElement.style.setProperty('--wos-orb-inset', inset); liftOwnStyle = doc.documentElement.getAttribute('style'); } catch (_) {} }
    watchLift(doc);
  }
  const liftSoon = (ms = 250) => { if (!liftT) liftT = setTimeout(liftOrb, ms); };
  // A page that keeps changing (Wisdom's image-heavy home, wizard-ux issue 2464) is looked at again at most once a
  // second, never for the orb's own --wos-orb-inset write (the root's style still exactly as that write left it; an
  // app's own change of it is looked at), and not while the window is hidden.
  const ORB_CALM_MS = 1000;
  const liftChanged = recs => {
    const root = liftDoc?.documentElement;
    if (document.hidden) return;
    if (recs.every(r => r.type === 'attributes' && r.target === root && r.attributeName === 'style') && root?.getAttribute?.('style') === liftOwnStyle) return;
    liftSoon(Math.max(300, liftAt + ORB_CALM_MS - Date.now()));
  };
  function watchLift(doc) {
    if (doc === liftDoc) return;
    liftObs?.disconnect(); liftObs = null; liftDoc = doc; liftInset = '';
    if (!doc?.documentElement) return;
    try {
      liftObs = new MutationObserver(liftChanged);
      liftObs.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      doc.addEventListener('scroll', () => liftSoon(200), { capture: true, passive: true });
      doc.defaultView?.addEventListener('resize', () => liftSoon(200));
    } catch (_) {}
  }
  try { addEventListener('resize', () => liftSoon(200)); document.addEventListener('visibilitychange', () => { if (!document.hidden) liftSoon(0); }); } catch (_) {}
  /* The orb wears this app's white icon at rest, so it is clear a tap talks to this app (wizard-ux issue 2580, James,
   * 8 Dec 2026: "whatever app is in focus is the icon that appears in the center of the orb", as the phone bar's orb
   * and the desktop's); core/home-screen-apps.css hides it while the orb records, sends or dictates. */
  function paintOrbApp(el, appId) {
    const S = window.WizSigil, a = app || { id: appId };
    if (!el || !S || el.dataset.orbApp === appId) return;
    el.dataset.orbApp = appId; el.innerHTML = a.sgh || S.html(a.sigil || a); S.orb(el);
  }
  function syncAppOrb() {
    const AC = window.WosAppChats;
    if (AC && !orbHost) { orbHost = true; AC.attach({ wins: () => { const f = orbFacts(); return f ? [f] : []; }, front: () => (chats?.isHosted(wid) ? null : orbFacts()),
      openThread: (_, sid, opts) => orbCtx().openThread(sid, opts), newChat: (_, opts) => orbCtx().newChat(opts), appOfWin: w => (w === wid && !chatsMode ? app?.id || id : ''),
      // App chats list (wizard-ux issue 2584): the AI chats list over the app, only its chats.
      openList: (_, appId, sid) => { if (!frame?.isConnected || chats?.openHosted(wid, frame, sid, { appList: appId }) !== true) return false; appListLive(); return true; },
      listOpen: () => !!chats?.isHosted(wid) && !!chats.ch(wid).appList,
      closeList: () => !!chats?.closeHosted(wid) }); }
    if (!AC || !orbFacts()) { orbGL?.sleep?.(true); orbGL = null; appOrb?.remove(); appOrb = null; win.classList?.remove?.('has-app-orb'); if (AC) syncRecBar(AC, 'idle'); return; }
    if (!appOrb || appOrb.parentNode !== win) {
      orbGL?.sleep?.(true); orbGL = null;
      appOrb = document.createElement('button'); appOrb.type = 'button'; appOrb.className = 'wapp-orb';
      appOrb.innerHTML = '<canvas class="wapp-orb-gl" aria-hidden="true" hidden></canvas><img class="wapp-orb-pic" src="orb-still.png" alt="" aria-hidden="true"><span class="wapp-orb-app" aria-hidden="true"></span>';
      // A text field in the app has focus (or a dictation is under way): the tap dictates into it, never to the agent,
      // and the field keeps its focus (and keyboard) through the tap, as on the main orb (app-orbswipe.js). The field is
      // sealed as the finger lands: in an installed web PWA this page is itself a frame (web/install.js) and the tap
      // still moves focus off the field before the click.
      appOrb.addEventListener('pointerdown', e => {
        if (!appOrb?.classList.contains('dictation')) return;
        e.preventDefault();
        if (!dict && (window.WosAppChats?.orbState?.() || 'idle') === 'idle') { armed?.release(); armed = appFields()?.capture() || null; }
      });
      // A touch still sends a mousedown inside a frame (the installed PWA): it must not take the field's focus either.
      appOrb.addEventListener('mousedown', e => { if (armed || appOrb?.classList.contains('dictation')) e.preventDefault(); });
      appOrb.addEventListener('click', () => {
        const seal = armed; armed = null;
        if (dict) dictTap();
        else if (AC.orbState?.() === 'idle' && (seal || appFields()?.refresh())) dictTap(seal);
        else { seal?.release(); AC.orbTap(orbCtx()); }
      });
      win.append(appOrb);
      drawOrb(appOrb);
      liftSoon(0);
    }
    paintOrbApp(appOrb.querySelector('.wapp-orb-app'), orbFacts().app);
    const agent = AC.orbState?.() || 'idle', name = orbFacts().name, F = appFields();
    const typing = !!dict || (agent === 'idle' && !!F?.current), st = dict ? dictState() : agent;
    appOrb.dataset.state = st; appOrb.classList.toggle('dictation', typing);
    orbMode = (typing ? DICT_MODE : ORB_MODE)[st] || 'idle'; orbGL?.setMode(orbMode);
    appOrb.setAttribute('aria-label', typing ? (st === 'idle' ? 'Dictate into focused text field' : st === 'busy' ? 'Transcribing…' : 'Stop dictation and insert text')
      : st === 'listen' ? `Listening · tap to send to ${name}` : st === 'paused' ? `Paused · tap to send to ${name}` : st === 'busy' ? 'Sending…' : `Talk to ${name}`);
    win.classList.add('has-app-orb');
    syncRecBar(AC, st);
    AC.refresh?.();
  }
  /* The recording bar (wizard-podcasts#42): while the app's orb records, the main orb's bar along the bottom, with
   * the same round Cancel and Pause buttons and its "tap the orb to send" line plus a timer. The orb itself sends. */
  const mmss = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  function syncRecBar(AC, st) {
    // Busy is the take starting (no bar yet) or a Pause / Cancel / send under way (the bar stays, its buttons off).
    const on = !!appOrb && (st === 'listen' || st === 'paused' || (st === 'busy' && !!recBar));
    if (!on) { recBar?.remove(); recBar = null; stopRecTick(); return; }
    if (!recBar || recBar.parentNode !== win) {
      recBar?.remove();
      recBar = document.createElement('div'); recBar.className = 'wapp-rec'; recBar.setAttribute('role', 'group'); recBar.setAttribute('aria-label', 'Recording');
      recBar.innerHTML = '<button type="button" class="wapp-rec-b wapp-rec-cancel" data-wapp-rec="cancel" aria-label="Cancel recording"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>'
        + '<button type="button" class="wapp-rec-b wapp-rec-pause" data-wapp-rec="pause" aria-label="Pause recording"><svg viewBox="0 0 24 24" class="i-pause" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg><svg viewBox="0 0 24 24" class="i-play" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg></button>'
        + '<span class="wapp-rec-say" role="status" aria-live="polite"><b></b><small></small></span><time class="wapp-rec-time"></time>';
      recBar.addEventListener('click', e => {
        const act = e.target.closest?.('[data-wapp-rec]')?.dataset.wappRec, A = window.WosAppChats;
        if (dict) { if (act === 'cancel') dictCancel(); else if (act === 'pause') dictPause(); return; }
        if (act === 'cancel') A?.orbCancel?.(orbCtx()); else if (act === 'pause') A?.orbPause?.(orbCtx());
      });
      win.append(recBar);
    }
    const paused = st === 'paused', busy = st === 'busy';
    recBar.dataset.state = st;
    const say = busy ? (dict ? 'Transcribing…' : 'One moment…') : paused ? 'Paused' : dict ? 'Dictating' : 'Listening', sayEl = recBar.querySelector('.wapp-rec-say > b');
    if (sayEl.textContent !== say) sayEl.textContent = say;
    const how = dict ? 'Tap the orb to insert' : 'Tap the orb to send', howEl = recBar.querySelector('.wapp-rec-say > small');
    if (howEl.textContent !== how) howEl.textContent = how;
    const pb = recBar.querySelector('[data-wapp-rec="pause"]'); pb.setAttribute('aria-label', paused ? 'Resume recording' : 'Pause recording');
    for (const b of recBar.querySelectorAll('button')) b.disabled = busy;
    const tick = () => { const t = recBar?.querySelector('.wapp-rec-time'), v = mmss((dict ? dictElapsed() : window.WosAppChats?.orbElapsed?.()) || 0); if (t && t.textContent !== v) t.textContent = v; };
    tick();
    if (st === 'listen' && !recTick) recTick = setInterval(tick, 1000);
    else if (st !== 'listen') stopRecTick();
  }
  function stopRecTick() { if (recTick) { clearInterval(recTick); recTick = 0; } }
  /* Dictation into the app's own text field (wizard-ux issue 2496, a bug: on for everyone). The main phone shell's orb
   * turns blue (type mode) while a text field in an app has focus and a tap dictates into that field; an app opened from
   * its own home-screen icon (an installed app, as Messenger) had only the agent orb, so a tap there sent a voice
   * message to the agent instead. The same shared focused-field rule (core/focused-field.js: plain input/textarea or
   * contenteditable, not password/readonly/disabled/data-no-dictation; a sandboxed app frame reports its field through
   * WizBrowserBoundary) now drives this orb: type mode while a field has focus, a tap records with the shared microphone,
   * the box's transcriber turns it into words, and they go in at the caret. Nothing goes to the agent. The field gone
   * by then: the words are copied instead. Blurred: the orb is the agent's again. */
  const DICT_OWNER = 'wizard-app-dictation';
  let fields = null, dict = null, armed = null;
  function appFields() {
    if (fields || chatsMode || !window.WizCore?.focusedField) return fields;
    fields = window.WizCore.focusedField.create({
      frames: () => (frame?.isConnected && frame.parentNode === win ? [frame] : []),
      admit: (c, el) => !chats?.isHosted(wid) && !!el.getClientRects?.().length,
      controls: el => !!el?.closest?.('.wapp-orb, .wapp-rec'),
      onChange: () => syncAppOrb() });
    bindFields();
    return fields;
  }
  function bindFields() { try { if (fields && frame?.contentDocument) { fields.bind(frame.contentDocument); fields.refresh(); } } catch (_) {} }
  const dictState = () => dict.busy ? 'busy' : dict.paused ? 'paused' : 'listen';
  const dictElapsed = () => dict?.session ? Math.max(0, Math.floor((dict.acc + (dict.paused || dict.busy ? 0 : Date.now() - dict.t0)) / 1000)) : 0;
  function dictEnd(d) { try { d.seal?.release(); } catch (_) {} if (dict === d) dict = null; try { fields?.refresh(); } catch (_) {} syncAppOrb(); }
  async function dictTap(sealed = null) {
    const cap = window.WizAppCapture, cfg = window.WizConfig;
    if (dict?.busy) { sealed?.release(); return; }
    if (!dict) {
      const seal = sealed || fields?.capture(); if (!seal) { syncAppOrb(); return; }
      if (!cap) { seal.release(); toast('!', 'The microphone isn’t available here'); return; }
      const d = dict = { seal, busy: true, paused: false, acc: 0, t0: 0 }; syncAppOrb();
      // While Recorder records a meeting, this short take borrows its microphone (wizard-ux#2498).
      try { d.session = await cap.start(DICT_OWNER, { kind: 'audio', borrow: 'meeting', maxMs: 5 * 60000, meta: { appId: app?.id || id, dictation: true } }); d.busy = false; d.t0 = Date.now(); syncAppOrb(); }
      catch (e) { toast('!', String(e?.message || 'The microphone didn’t start')); dictEnd(d); }
      return;
    }
    const d = dict; if (!d.paused) d.acc += Date.now() - d.t0; d.busy = true; syncAppOrb();
    let row = null;
    try {
      row = await d.session.stop();
      if (!row?.blob?.size || d.acc < 450) { toast('◌', 'No speech detected · nothing inserted'); if (row?.id) await cap.ack(DICT_OWNER, row.id).catch(() => {}); return; }
      // Bounded like the main orb's dictation (WosOutbox.TRANSCRIBE_TIMEOUT_MS): a transcriber that never answers
      // ends in the catch below (recording kept), never in a busy orb.
      const abort = new AbortController(); let timer = 0;
      const heard = await Promise.race([cfg.transcribe(row.blob, { prompt: cfg.voicePrompt?.() || '', language: 'en', signal: abort.signal }),
        new Promise((_, no) => { timer = setTimeout(() => { abort.abort(); no(new Error('Transcription timed out')); }, window.WosOutbox?.TRANSCRIBE_TIMEOUT_MS || 195000); })])
        .finally(() => clearTimeout(timer));
      const text = String(heard?.text || '').trim();
      let keep = true;
      if (!text) toast('◌', 'No speech detected · nothing inserted');
      else if (!(await fields.insert(d.seal, text))) {
        // The field went while it transcribed: the words are copied, and recording and words are kept on this device
        // (the main orb's Cancelled list), so nothing is lost when the clipboard refuses.
        let copied = false; try { await navigator.clipboard.writeText(text); copied = true; } catch (_) {}
        try { keep = !!(await window.WosCancelled?.retainWeb?.(row.blob, d.acc, text)); } catch (_) { keep = false; }
        toast('⧉', copied ? 'The text field closed · your words are copied' : keep ? 'The text field closed · your words are kept' : text);
      }
      if (keep) await cap.ack(DICT_OWNER, row.id).catch(() => {});
    } catch (e) {
      // Transcription failed: the recording is kept on this device (the main orb's Cancelled list), never sent.
      let kept = false; try { kept = !!row?.blob && !!(await window.WosCancelled?.retainWeb?.(row.blob, d.acc)); } catch (_) {}
      if (kept && row?.id) await cap.ack(DICT_OWNER, row.id).catch(() => {});
      toast('!', String(e?.message || 'Couldn’t transcribe') + (kept || row ? ' · recording kept' : ''));
    } finally { dictEnd(d); }
  }
  async function dictPause() {
    const d = dict; if (!d?.session || d.busy) return;
    d.busy = true; syncAppOrb();
    try { if (d.paused) { await d.session.resume(); d.paused = false; d.t0 = Date.now(); } else { await d.session.pause(); d.acc += Date.now() - d.t0; d.paused = true; } }
    catch (e) { toast('!', String(e?.message || 'Couldn’t pause · tap the orb to insert')); }
    finally { d.busy = false; syncAppOrb(); }
  }
  async function dictCancel() {
    const d = dict; if (!d?.session || d.busy) return;
    d.busy = true; syncAppOrb();
    try { await d.session.cancel(); } catch (_) {}
    toast('✕', 'Dictation cancelled · nothing inserted'); dictEnd(d);
  }
  try { addEventListener('wos:app-chats-ready', () => syncAppOrb()); } catch (_) {} // core/app-chats.js comes after this page's first paint
  const read = () => { const durable = policy.presentationRoute?.(); if (durable !== undefined) return durable; try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };
  function toast(icon, text) { const el = document.getElementById('toast'); el.textContent = text; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 1400); }
  // Reuse the shared link/media utilities, but never their desk-placement action.
  // Wisdom's selection Search uses window.open; without this guard it is a dead tap in Android.
  const links = window.WizLinks?.mount({ parent:document.body, mode:'sheet', popups:true, allowURL:u => {
    if (!u || (u.origin === location.origin && (policy.isShell(u.href) || /%(?:2f|5c|2e|25)/i.test(u.pathname)))) {
      toast('!', 'Use your device Home to switch apps'); return false;
    }
    return true;
  } });
  // EXTEND the single-app host, REUSE the real Chats host. No nested shell, workspace or second composer.
  const threadWindow = chatsMode ? { id:wid, app:'chats', thread:null } : { id:wid, appId:id, app:'frame', thread:null };
  // Send to Wizard (core/share-wizard.js, wizard-ux issue 1745): the app's Forward to Wizard sends through this real
  // Chats host and its durable outbox, from a window of its own that is never drawn (so the app's frame stays put).
  const shareWid = 'single-share', shareWindow = { id:shareWid, app:'chats', thread:null };
  let replyVoice = null, chats = null;
  // The phone's own Chats titles (app-windows.js winTitle): the list's view name, else the open thread's title.
  function chatsTitle(w) {
    if (!w?.thread) return chats?.listTitle?.(w) || 'Chats';
    if (w.thread === '__new__') return 'New chat';
    return window.WizLive?.session?.(w.thread)?.title || window.WosOutbox?.forThread?.(w.thread)?.[0]?.title || 'Thread';
  }
  function hostChats() {
    if (chats || !window.WizChatsHost) return;
    replyVoice = window.WizChatsHost?.replyRecorder?.({appId:id, chats:() => chats,
      repaint:() => {
        chats?.refreshCompose(wid);
        chats?.PW?.paintMic(!!replyVoice?.recordingFor(), replyVoice?.recordingFor());
      }, toast}) || null;
    chats = window.WizChatsHost?.create({
      recordReply:(wid, sid) => replyVoice?.recordReply(wid, sid),
      recordingFor:() => replyVoice?.recordingFor(),
      win: value => value === wid ? threadWindow : value === shareWid ? shareWindow : null,
      root: () => win, save: () => checkpoint(), layout() {}, toast,
      title: w => chatsMode ? chatsTitle(w) : policy.displayName(app || {id, name:'Thread'}),
      viewContext: (_, how = 'text') => chatsMode ? `[WizardOS context] ${window.WizConfig?.owner?.() || 'The user'} sent this by ${how} on their phone, in Wizard Chats opened from its own home-screen icon.` : ({kind:'thread', appId:threadWindow.appId}),
      visible: () => frame?.isConnected || (chatsMode && chatsShown()) ? [wid] : [], front: () => wid,
      openLink: url => links?.open(url),
      captureBusy: () => !!window.WizAppCapture?.getState?.()?.active,
    }) || null;
    chats?.bind(win);
  }
  /* Slim pin page (wizard-ux issue 1584): core/pin-doc.js loads the Chats host after the
   * app has loaded (or on first use), so the host is made when it arrives. On app-session.html (the offline host) it is here already.
   * The services an app reads from its first script (parent.WizLive...) are asked for now, and mount() makes the frame
   * only once they have run (issue 1696). */
  const slim = window.WizPinDoc?.active === true;
  if (slim) window.WizPinDoc.services?.();
  hostChats();
  if (slim && !chats) window.WizPinDoc.arrived().then(hostChats);
  // A thread the app asks for before the Chats host has arrived opens once it has (same frame, same thread).
  function slimThread(sid, opts) {
    if (!slim || chats) return false;
    const target = frame;
    window.WizPinDoc.extras().then(() => { hostChats(); if (frame === target && target?.isConnected) chats?.openHosted(wid, target, sid, opts); });
    return true;
  }
  win.addEventListener('click', e => {
    if (!chats?.isHosted(wid) && !(chatsMode && chatsShown())) return;
    if (e.target.closest('[data-chback]') && replyVoice?.back()) return;
    chats.click(e, wid);
  });
  function checkpoint() {
    if (!loaded || !frame || !app) return;
    try {
      const w = frame.contentWindow, href = w.location.href;
      if (!policy.within(href, app.url)) return;
      const state = w.history.state;
      const value = JSON.stringify({ v:1, href, state, at:Date.now(), base:app.url });
      if (value.length < 65536) {
        policy.savePresentationRoute?.(JSON.parse(value));
        try { localStorage.setItem(key, value); } catch (_) {}
      }
      window.WizAppReadingPosition?.flush();
    } catch (_) {}
  }
  function unavailable(text = 'This app is no longer installed on this Wizard.') {
    chats?.forget(wid);
    checkpoint(); detach?.(); detach = null; frame?.remove(); frame = null; loaded = false;
    stopRecTick(); recBar = null; orbGL?.sleep?.(true); orbGL = null; appOrb = null; // the orb goes with the app: no render loop left behind
    win.replaceChildren(); const view = document.createElement('div'); view.className = 'single-unavailable';
    const title = document.createElement('h2'); title.textContent = 'App unavailable';
    const body = document.createElement('p'); body.textContent = text + ' Use your device Home to return to Wizard.';
    const retry = document.createElement('button'); retry.textContent = 'Try again'; retry.onclick = () => location.reload();
    view.append(title, body, retry); win.append(view);
  }
  function safeInsets() {
    // Pinned apps keep Android's status/navigation bars visible. The HOST owns
    // their top clearance, even before mount (also used by notices/link sheets).
    // CSS takes the union with env(safe-area-inset-top), never sums the heights.
    document.documentElement.style.setProperty('--nat-t', top + 'px');
    document.documentElement.style.setProperty('--cut-t', cut + 'px');
    try {
      // James' universal standalone rule: a padded sticky toolbar, cover meta or
      // late/imported CSS cannot protect scrolling content behind the status bar.
      // Clip the whole frame below it and consume the child inset exactly once.
      frame?.contentDocument?.documentElement?.style.setProperty('--wos-cutout', '0px', 'important');
    } catch (_) {}
  }
  window.__wosCutout = px => { cut = Math.max(0, px | 0); safeInsets(); };
  window.__wosTop = px => { top = Math.max(0, px | 0); safeInsets(); };
  try { window.WizardOSNative?.immersive?.(false); cut = +window.WizardOSNative?.cutoutTop?.() || 0; top = +window.WizardOSNative?.insetTop?.() || 0; } catch (_) {}
  safeInsets();
  window.__wosSessionCheckpoint = checkpoint;
  window.__wos = { toast, links, get singleApp() { return id; }, get voice() { return 'idle'; },
    // What the Send to Wizard sheet needs (issue 1745); chatsReady waits for the slim page's late Chats host.
    get chats() { return chats; }, get wins() { return chats ? { [shareWid]: shareWindow } : {}; },
    openWizardThread: sid => { if (frame?.isConnected) chats?.openHosted(wid, frame, sid); },
    chatsReady: () => chats || !slim ? Promise.resolve(!!chats) : window.WizPinDoc.extras().then(() => { hostChats(); return !!chats; }) };
  window.__wosNativeBack = () => {
    // Wizard's own share sheets sit above the app that opened them (a song shared from Now Playing): one Back closes the sheet
    // and leaves the app exactly where it was, as in the full shell (WizEscapeBack owners 'share-wizard', 'share').
    if (window.WizShareWizard?.isOpen) { const r = window.WizShareWizard.back?.(); return typeof r === 'string' && r ? r : 'share-wizard'; }
    if (window.WosShareSheet?.isOpen?.()) { const r = window.WosShareSheet.back(); return typeof r === 'string' && r ? r : 'share'; }
    if (window.WosSelMenu?.back?.()) return 'selection';
    if (window.WosDownloads?.back?.()) return 'downloads';
    if (window.WosChat?.viewer?.close?.()) return 'media';
    if (window.WizLinks?.backMenu?.()) return 'link-menu';
    if (links?.back()) return 'link';
    if (replyVoice?.back()) return 'recording';
    if (chats?.isHosted(wid) && !threadWindow.thread && chats.ch?.(wid)?.appList) { // an app's chats list (issue 2584): as Chats' list
      if (window.WizCore.chatsSwitcher?.isOpen?.()) { window.WizCore.chatsSwitcher.close(); return 'switcher'; }
      if (chats.closeOverlay?.()) return 'chat-overlay';
      if (chats.hasFilter?.(threadWindow) || chats.ch(wid).q) { const did = chats.clearFilter(threadWindow); if (did) return did === 'search' ? 'search' : 'filter'; }
      if (chats.channelBack?.(threadWindow)) return 'channel';
    }
    if (chats?.isHosted(wid)) { if (chats.closeOverlay()) return 'chat-overlay'; if (chats.beforeLeave(wid)) chats.threadBack(threadWindow); return 'thread'; }
    if (chatsMode) return chatsBack();
    if (!frame || !loaded) return 'root';
    const step = window.WizAppServices?.back(frame);
    if (['handled','pending','stay'].includes(step)) { checkpoint(); return 'app'; }
    // A connected frontend's root decision is authoritative. It may have older
    // in-app entries or a root hash such as #for-you: never traverse them after
    // the app explicitly said it is at root. Generic history is only a fallback.
    if (step === 'atRoot') { checkpoint(); return 'root'; }
    try {
      const w = frame.contentWindow, nav = w.navigation;
      // Only traverse an in-app entry. Never pop the containing document or desktops.
      const at = nav?.currentEntry?.index, previous = nav?.entries?.()[at - 1];
      if (previous && policy.within(previous.url, app.url) && previous.url !== w.location.href) { w.history.back(); return 'history'; }
      if (policy.within(w.location.href, app.url) && w.location.href !== new URL(app.url,location.origin).href) { w.location.replace(app.url); return 'app-root'; }
    } catch (_) {}
    return 'root'; // Android always consumes, including repeated root Back.
  };
  window.WizAppServices?.guardBack(() => { window.__wosNativeBack(); return true; }, toast);
  window.WizCore.bridge?.handle({ back:window.__wosNativeBack, dictation: text => { if (chats?.isHosted(wid) || (chatsMode && chatsShown())) chats.insertText(wid, text); } });
  /* App windows (wizard-os issue 650): the Android app opens this window for a link to a page
   * of this app with ?app-path= (a new window) or __wosSessionGo (an open one). Only a page inside the app is followed. */
  let linkPath = ''; try { linkPath = /[?&]app-path=/.test(location.search) ? new URLSearchParams(location.search).get('app-path') || '' : ''; } catch (_) {}
  if (linkPath) { try { const u = new URL(location.href); u.searchParams.delete('app-path'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (_) {} }
  function takeLinkPath(base) {
    const at = linkPath; linkPath = '';
    try { return at && policy.within(at, base) ? new URL(at, location.origin).href : ''; } catch (_) { return ''; }
  }
  window.__wosSessionGo = path => {
    if (!app || !frame || typeof path !== 'string' || !policy.within(path, app.url)) return false;
    checkpoint();
    if (chats?.isHosted(wid)) chats.threadBack(threadWindow);
    try { window.WizAppServices?.expectLoad?.(frame); } catch (_) {}
    frame.src = new URL(path, location.origin).href;
    return true;
  };
  let mountGeneration = 0;
  /* Instant home-screen apps (wizard-ux issue 1830, on for everyone): the Android app does the work. This page only
   * tells it which shell release it runs (so the shell files the app loads are kept per release) and when the app's
   * page has loaded (so the saved picture of the app's last screen can give way to it). An older Android app without
   * the calls: they are not there and nothing happens. */
  const pinNative = (name, ...args) => { try { const n = window.WizardOSNative; if (n && typeof n[name] === 'function') n[name](...args); } catch (_) {} };
  try { const release = document.querySelector('meta[name="wos-release"]')?.content || ''; if (/^[0-9a-f]{12}$/.test(release)) pinNative('pinRelease', release); } catch (_) {}
  function pinShown() { (window.requestAnimationFrame || (f => setTimeout(f, 16)))(() => setTimeout(() => pinNative('pinShown'), 120)); }
  /* ---- Chats on its own icon (wizard-os#1103) ---- */
  function chatsEl() { return win.querySelector(`[data-chats="${wid}"]`); }
  function chatsShown() { return chatsMode && !!chats && !!chatsEl(); }
  function chatsBack() {
    // The phone's Chats Back, one step at a time (app-back.js): an overlay, the open thread, a search or filter, a
    // channel feed, a sort; at the list itself Back stays here (Back never exits).
    if (!chatsShown()) return 'root';
    const w = threadWindow;
    if (window.WizCore.chatsSwitcher?.isOpen?.()) { window.WizCore.chatsSwitcher.close(); return 'switcher'; }
    if (chats.closeOverlay?.()) return 'chat-overlay';
    if (w.thread) { if (chats.beforeLeave(wid)) chats.threadBack(w); return 'thread'; }
    if (chats.hasFilter?.(w) || chats.ch(wid).q) { const did = chats.clearFilter(w); if (did) return did === 'search' ? 'search' : 'filter'; }
    if (chats.channelBack?.(w)) return 'channel';
    if (chats.readyBack?.()) return 'ready-order';
    return 'root';
  }
  let chatsLive = false;
  function chatsMount() {
    if (!chatsSwitch() && !chatsEl()) { unavailable(); return; }
    if (!chats) return;
    if (!chatsEl()) {
      win.replaceChildren();
      const el = document.createElement('div'); el.className = 'chats'; el.dataset.chats = wid; win.append(el);
      document.title = 'Chats';
    }
    chats.renderChats(threadWindow);
    pinShown();
    if (chatsLive) return;
    chatsLive = true;
    // One place reacts to live changes, as the phone shell does (app-deskbar.js): the list repaints unless a finger or
    // the keyboard is on it; an open thread re-reads.
    window.WizLive?.onChange?.(() => {
      const el = chatsEl(); if (!el || !chats) return;
      chats.markVisibleThreadsSeen?.();
      if (!threadWindow.thread) { if (!el.contains(document.activeElement) && !chats.holdList?.(wid)) chats.renderChatList(threadWindow, el); }
      else chats.loadThread(threadWindow);
    });
    const pollOpen = () => { if (!document.hidden && chatsEl() && threadWindow.thread && threadWindow.thread !== '__new__') chats.loadThread(threadWindow); };
    setInterval(pollOpen, 4000); globalThis.WosPoll?.onTick(pollOpen); // the beat: a quiet thread's safety re-read (wizard-ux issue 2332)
    // The list itself: read now and whenever the window comes back to the front (the phone shell's boot does the same).
    void Promise.resolve(window.WizLive?.refresh?.()).catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden && chatsEl()) { void Promise.resolve(window.WizLive?.refresh?.()).catch(() => {}); chats?.markVisibleThreadsSeen?.(); } });
  }
  if (chatsMode) {
    win.innerHTML = `<div class="single-unavailable" role="status">${chatsSwitch() ? 'Loading Chats…' : 'Loading app…'}</div>`;
    // The list's title ▾ opens its views (Inbox, Sent, Archived, tags, agents) the way the phone's Chats does, as the
    // popover the desktop uses (app-chatsswitch.js; the phone's own sheet rises from the bar this window doesn't have).
    const switcher = loadSwitcher(() => chatsShown());
    // The slim pin page brings the Chats host with its later scripts: Chats needs it at once.
    const go = () => { hostChats(); chatsMount(); };
    Promise.all([slim && !chats ? window.WizPinDoc.extras() : null, switcher]).then(go, go).then(() => {
      if (!chatsEl() || !chats) return;
      // Chats wears what the main Chats wears: the owner's switches and the parts built on them (Notifications in Chats,
      // the TG-style looks...) run on the skin host, which needs a shell. This window is that shell for one Chats
      // window: its list, its thread, a new chat and drafts; it has no desks, apps, orb or dock (WosSkinHost guards
      // what a shell leaves out). Attaching makes the experience apply the real switch list (not the 20 s boot guess).
      const w = threadWindow;
      window.WosSkinHost?.attach?.({
        route: () => ({ view: w.thread ? 'thread' : 'list', thread: w.thread || null, desk: 0, app: null, agent: null, beside: 0, home: false }),
        back: () => chatsBack() !== 'root',
        openList: () => { if (w.thread) chats.chatsBack(w); return true; },
        openThread: sid => { chats.openChat(wid, sid); return true; },
        newThread: () => chats.openChat(wid, '__new__'),
        openSessions: () => { if (w.thread) chats.chatsBack(w); return true; },
        sessions: () => null,
        contextDraft: (k, item, words, draft) => { chats.openContextDraft(wid, k, item, draft); chats.renderChats(w); if (words) chats.sendChat(wid, words, 'tapping Resolve this on a notification in Chats'); return true; },
        textDraft: text => { chats.openTextDraft(wid, text); chats.renderChats(w); return true; },
        models: () => chats.tweakModels(wid), model: (choice, alive) => chats.tweakModel(wid, choice, alive),
        root: () => chatsEl(), dock: () => null, locked: () => false, deskCount: () => 1,
        toast: text => toast('◇', String(text ?? '')),
        voiceState: () => ({ state: 'idle', kind: '', agent: '' }),
      });
    });
    // The switch as this device last wore it (core/pin-doc.js paints it first) decides at open; a list arriving later
    // can still turn it on. It never closes an open Chats window: this page's switch list is only a boot guess that the
    // skin host drops after 20 s (core/skin-host-host.js BOOT_GUESS_MS), not the owner turning it off. Off takes effect
    // at the next open.
    if (!chatsSwitch()) {
      const mo = new MutationObserver(() => { if (chatsSwitch()) { mo.disconnect(); go(); } });
      mo.observe(document.documentElement, { attributes:true, attributeFilter:['data-tweaks'] });
    }
    return;
  }
  async function mount() {
    const generation = ++mountGeneration;
    const declared = policy.configure?.(registry.APP[id]?.homeScreen);
    // An app that declared offline: its own reading state is hydrated before any of its scripts can read or write
    // it, and the small host document is prepared before it can announce Ready offline. Others mount at once.
    if (declared?.offline) {
      await policy.preparePresentation();
      if (generation !== mountGeneration) return;
      if (window.WizOfflineSession) await window.WizOfflineSession.ready(registry.APPS);
      if (generation !== mountGeneration) return;
    }
    // Slim pin page: the services an app frame reads at load are there before the frame is made (issue 1696).
    if (slim) {
      await window.WizPinDoc.services?.();
      if (generation !== mountGeneration) return;
    }
    const next = registry.APP[id];
    if (!next || next.kind !== 'wizard' || !next.url || !policy.within(next.url, next.url) || policy.isShell(next.url)) { unavailable(); return; }
    if (frame && mountedURL === next.url) { app = next; if (typeof syncHead === 'function') syncHead(); return; } // (a renamed app: its header follows)
    // Browser boundary: an app that can't run in a sandboxed window (Files, wizard-os#942) is its own page: the pin opens it
    // (at the page a link asked for, ?app-path=, when it is inside Files).
    if (window.WizBrowserBoundary?.ownTab?.(next.id || id, next.url)) { checkpoint(); detach?.(); detach = null; frame?.remove(); frame = null; location.replace(takeLinkPath(next.url) || next.url); return; }
    checkpoint(); chats?.forget(wid); detach?.(); app = next; mountedURL = next.url; loaded = false;
    threadWindow.appId = next.id || id;   // hosted Chats threads are allowed per current app id (ux#1471)
    win.replaceChildren(); frame = document.createElement('iframe'); frame.className = 'appframe'; frame.title = policy.displayName(next);
    frame.setAttribute('allow', window.WizCore?.frameAllow?.('microphone; clipboard-read; clipboard-write; autoplay; fullscreen', { id: next.id || id }) || "microphone; clipboard-read; clipboard-write; autoplay; fullscreen; geolocation 'none'"); frame.referrerPolicy = 'same-origin';
    // Browser owner boundary (wizard-os#133, box switch): the pinned app runs sandboxed like a phone/desktop app window.
    const opaque = !!window.WizBrowserBoundary?.enabled && !window.WizBrowserBoundary.sameOriginApp?.(next.id || id, next.url);
    if (opaque) frame.setAttribute('sandbox', window.WizBrowserBoundary.sandbox);
    // Its saved settings ride along as the frame's name, set before the frame exists (the page reads them as it loads).
    // A pin made before its app was renamed (ux#1471) resolves through the registry's aliases: services use the app's current id.
    if (opaque) { const seed = window.WizBrowserBoundary.storageName?.(next.id || id); if (seed) frame.name = seed; }
    const saved = read();
    // A link opened this window at a page inside the app (Android, wizard-os issue 650): that page, once.
    const linked = takeLinkPath(next.url);
    frame.src = linked || (saved?.v === 1 && saved.base === next.url && policy.within(saved.href, next.url) ? saved.href : next.url);
    // Attach before frontend scripts run: shared capture/share/appearance/reading, not a nested shell.
    win.appendChild(frame); if (typeof syncHead === 'function') syncHead(); // (some tests run this mount on its own)
    if (typeof syncNav === 'function') syncNav();
    if (typeof syncAppOrb === 'function') syncAppOrb();
    const mountedFrame = frame;
    detach = window.WizAppServices?.attach(frame, { appId:next.id || id, path:next.url,
      openThread: (sid, opts) => chats?.openHosted(wid, frame, sid, opts) === true || slimThread(sid, opts),
      isVisible: () => !!frame?.isConnected && !chats?.isHosted(wid) && frame === mountedFrame && document.visibilityState === 'visible',
      isFront:() => frame === mountedFrame && mountedFrame.isConnected && !chats?.isHosted(wid) && document.visibilityState === 'visible' && document.hasFocus(),
      back: () => { window.__wosNativeBack(); return true; }, readingStorage:localStorage });
    frame.addEventListener('load', () => {
      if (frame !== mountedFrame) return;
      pinShown();
      // The app is in: the rest of the pin host comes now, while nobody is waiting for it.
      if (slim) (window.requestIdleCallback || (f => setTimeout(f, 300)))(() => window.WizPinDoc.extras(), { timeout: 1500 });
      // An opaque frame cannot be read: no route restore or save, no in-frame hooks. Back, appearance and dictation go
      // through WizAppServices.attach -> WizBrowserBoundary; a load is simply the app being there.
      if (opaque) { loaded = true; document.title = policy.displayName(app); safeInsets(); return; }
      try {
        if (!policy.within(frame.contentWindow.location.href, app.url)) { unavailable('This app navigated outside its registered view.'); return; }
        loaded = true; document.title = policy.displayName(app);
        // Read again on every frame load, not just mount: Signal reconstructs route/filter
        // from history state, including iframe refresh, while Wisdom follows its hash.
        const latest = read();
        const restore = latest?.v === 1 && latest.base === app.url && policy.within(latest.href,app.url) ? latest : null;
        if (restore && frame.contentWindow.location.href === restore.href && restore.state && typeof restore.state === 'object') {
          const w = frame.contentWindow;
          // A recreated frame has no prior app history. Keep the new SDK mark; app Back falls back to parent/root.
          const state = { ...restore.state, domain:false, depth:0, __wizardApp:w.history.state?.__wizardApp };
          w.history.replaceState(state,'',w.location.href);
          // An app that restores its own route at boot declares the state key it reads (home_screen.route_state);
          // everyone else needs popstate even with a hash, or a filter/route silently resets after frame recreation.
          const own = policy.capabilities?.routeState;
          if (!(own && state[own])) w.dispatchEvent(new w.PopStateEvent('popstate',{state}));
        }
        frame.contentWindow.WizardApp?.ready?.();
        if (policy.presentationFailed) { try { frame.contentWindow.dispatchEvent(new frame.contentWindow.CustomEvent('wizard:presentation-save-failed')); } catch (_) {} }
        safeInsets(); checkpoint(); liftSoon(0); // the orb steps clear of the app's own bottom controls (issue 2372)
        if (typeof bindFields === 'function') bindFields(); // its text fields turn the orb to dictation (issue 2496)
        if (links) window.WizLinks.guardFrame(frame.contentWindow,app.url,links);
        const w = frame.contentWindow;
        if (w.__wosSessionHistory !== w.document) {
          w.__wosSessionHistory = w.document;
          const saveRoute = () => { if (frame === mountedFrame) checkpoint(); };
          // Save route synchronously: Home immediately after a chapter tap must not
          // depend on the 750ms safety timer winning a race against Android process death.
          for (const method of ['pushState','replaceState']) {
            const original = w.history[method];
            w.history[method] = function(...args) { const result = original.apply(this,args); saveRoute(); return result; };
          }
          w.addEventListener('popstate',saveRoute); w.addEventListener('hashchange',saveRoute);
        }
        frame.contentWindow.addEventListener('pagehide', () => { if (frame !== mountedFrame) return; checkpoint(); loaded = false; });
      } catch (_) { unavailable('The app could not be loaded. Check your connection and try again.'); }
    });
  }
  /* Fast pinned open (wizard-ux issue 1558, on for everyone): when this device's last-known app list already has the
   * app, mount it now instead of waiting for bootstrap, preferences and the app list in a row. The fresh list still
   * arrives through appsLoaded() and wizard:apps, and mount() follows a rename, a new URL or a removal from it. A
   * first run with no cached entry waits for the list. */
  const cached = registry.APP[id];
  // The frame replaces this note in the same task, so a cached open never paints it (an offline-declared app still
  // shows it while its reading state is prepared).
  win.innerHTML = '<div class="single-unavailable" role="status">Loading app…</div>';
  if (cached && cached.kind === 'wizard' && cached.url && policy.within(cached.url, cached.url) && !policy.isShell(cached.url)) mount();
  window.WizCore.appsLoaded().then(mount);
  addEventListener('wizard:apps', mount);
  addEventListener('pagehide', checkpoint); addEventListener('beforeunload', checkpoint);
  document.addEventListener('visibilitychange', () => { if (document.hidden) checkpoint(); });
  setInterval(checkpoint, 750);
  /* A new Wizard reaches this window too (wizard-ux issue 2496, a bug: on for everyone). An app's own window (Android's
   * home-screen window, re-opened from its icon without reloading, or an installed web PWA) used to keep the page it
   * first opened for as long as it lived: the main Wizard noticed a new build and offered Update, this window never
   * did, so a fix (the blue dictation orb) never reached it. Now it looks for a new build whenever it comes back to the
   * front and loads it at once (core/web-update.js resume), or loads it while hidden, both only when nothing would be
   * lost: no recording, dictation or agent take in flight, no app hold, no text being typed. No banner here: the app
   * keeps the whole screen. The service worker (sw.js) also tells every app window to look when a release takes over. */
  let keeping = false;
  function keepCurrent() {
    const U = window.WizWebUpdate;
    if (keeping || !U?.init) return;
    keeping = true;
    U.init({ shell: 'app-session', autoApply: true, resume: true, log() {},
      mount: () => document.body,
      busy: () => !!dict || (window.WosAppChats?.orbState?.() || 'idle') !== 'idle',
      beforeReload: checkpoint, toast });
  }
  try {
    // The service worker took over (a new release) or saw traffic: look now; a hidden window loads it if nothing is lost.
    navigator.serviceWorker?.addEventListener('message', e => {
      if (e.data?.type !== 'wos-pin-check' || !keeping) return;
      window.WizWebUpdate.check(true).then(() => window.WizWebUpdate.quiet?.(), () => {});
    });
    navigator.serviceWorker?.startMessages?.();
  } catch (_) {}
  if (slim) window.WizPinDoc.arrived().then(keepCurrent);
  else if (document.readyState === 'complete') setTimeout(keepCurrent, 0);
  else addEventListener('load', () => setTimeout(keepCurrent, 0), { once: true });
})();
