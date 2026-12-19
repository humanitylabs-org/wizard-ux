/* Wizard UX phone shell › the four sections around the orb (wizard-ux#1929; on for everyone, the switch
 * wizard/phone-sections is gone).
 *
 * The phone's bottom bar is Home · Chats · (orb) · Messenger · Apps instead of a row of desk dots and the desk +. The orb itself is not touched (James, 27 Nov 2026: keep today's orb exactly as it is).
 *
 * Sections are a view over the desks the shell already has, not a second window manager, so every app keeps its
 * place (its window stays loaded, nothing reloads):
 *   Home      desk 0.
 *   Chats     the desk holding the main Chats window (opened when there is none).
 *   Messenger the pinned slot: the desk holding the slot app. The slot is Messenger, else the first chat/messaging app,
 *             or the app the owner picked in the slot's app menu (synced as ui-preferences phoneSlot).
 *   Apps      the desk of the last app picked. The last two app desks stay loaded (a sideways swipe on the tile flips
 *             between them); picking a third closes the oldest.
 * The section desks are kept first in the strip in bar order (desk order is CSS order: nothing re-parents or reloads),
 * so a swipe or the bar scrub steps only through them. A desk that came from another (a link opened from a thread, a
 * view bound to a thread) sits right after the desk it came from and counts as that section.
 * The App selector is the Apps menu (app-appspanel.js), the one menu of both right-hand slots (wizard-ux issue 2232). Back is unchanged: one step inside the section, then Home, then it stays on Home. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.sections = function ({ $, APP, APPS, appVars, appsPanelHold, appsPanelHoldEnd, appsPanelHoldMove, appsPanelOn, appsPanelOpen, appsPanelToggled, appsStep, appsStepping, CHATS_APP, closeSheets, closeWin, esc, gearState, goDesk, HOME, launcher, LIVE, mainChats, openApp, openSheet, paintOrbApp, renderDots, renderLauncher, save, store, syncDesks, toast, vib, winApp }) {
  // The sections in bar order (core/phone-bar.js order(): Home · Chats | Messages · Apps)
  const SEC_ORDER = ['home', 'chats', 'slot', 'apps'];
  const secOrder = () => window.WizCore.phoneBar?.order?.() || SEC_ORDER;
  // Always on in the phone shell; the desktop shell has its own bar.
  function secOn() {
    try { return document.documentElement.dataset.shell !== 'desktop'; } catch (_) { return false; }
  }
  /* This device's Apps history: desk ids, the app in the Apps section first, the one a flip goes back to second. */
  /* var, not let: the shell's tests put this body back into app.js (tests/fixtures/app-parts.mjs), where goDesk may call
   * sectionsArrange before this body has run; secReady is true only once all of it has. */
  var secReady = false;
  var secState = store.get('sections.v1', null); if (!secState || !Array.isArray(secState.apps)) secState = { apps: [] };
  const secKeep = () => store.set('sections.v1', secState);

  /* ---- the Messenger slot ---- */
  // The bar's tiles and the slot's rule are shared with the desktop's narrower window (core/phone-bar.js, wizard-ux
  // issue 2238): one bar, drawn by both shells.
  const secBar = () => window.WizCore.phoneBar;
  const secPinned = () => secBar().pinned(APP);
  const secDefaultSlot = () => secBar().defaultSlot(APP, APPS, CHATS_APP.id);
  const secSlotId = () => secPinned() || secDefaultSlot();
  function secSetPin(id) {
    const v = id && APP[id]?.url ? APP[id].id : '';
    try { localStorage.setItem(secBar().SLOT_KEY, v); } catch (_) {}
    LIVE?.setPhoneSlot?.(v);
    sectionsPaint();
  }

  /* ---- which desk is which section ---- */
  const secW = () => appVars.W, secD = () => appVars.desks;
  const secReal = w => !!w && !w.from && !w.bound;
  function secChatsDesk() { return secD().find(d => !d.home && d.wins.some(id => mainChats(secW()[id]))) || null; }
  function secSlotDesk(chats = secChatsDesk()) {
    const sid = secSlotId(); if (!sid) return null;
    return secD().find(d => !d.home && d !== chats && d.wins.some(id => { const w = secW()[id]; return secReal(w) && w.app === 'frame' && w.appId === sid; })) || null;
  }
  // The desk a link or bound view came from (it is shown as part of that desk's section).
  function secParentOf(d) {
    if (!d || d.home) return null;
    for (const id of d.wins) {
      const w = secW()[id]; if (!w) continue;
      if (w.bound) { const p = secD().find(x => x.wins.includes(w.bound)); if (p && p !== d) return p; }
      if (w.from?.desk) { const p = secD().find(x => x.id === w.from.desk); if (p && p !== d) return p; }
    }
    return null;
  }
  function secAppsDesks(chats, slot) {
    return secState.apps.map(id => secD().find(d => d.id === id)).filter(d => d && !d.home && d !== chats && d !== slot && d.wins.length && !secParentOf(d));
  }
  function secAll() {
    const chats = secChatsDesk(), slot = secSlotDesk(chats), apps = secAppsDesks(chats, slot);
    return { home: secD()[HOME], chats, slot, apps: apps[0] || null, prev: apps[1] || null };
  }
  function sectionOfDesk(d, s = secAll()) {
    for (let k = 0, x = d; x && k < 4; k++, x = secParentOf(x)) for (const name of secOrder()) if (s[name] && s[name] === x) return name;
    return '';
  }
  const secCurrent = () => sectionOfDesk(secD()[appVars.idx]);

  /* A desk whose app records (a meeting, a take, also while it lends its microphone to the orb), has borrowed a
   * meeting's microphone, or plays audio (the phone's player plays it or the owner wants it playing, or its page plays
   * audio or video). Dropping it out of the two-app history is not the owner closing the app: closing its window would
   * stop the recording ("closed means closed", core/app-services.js appsClosed) or the music (wizard-ux#2914), so it
   * stays loaded until that stops. */
  function secPlaysMedia(wid) {
    try {
      // (the same test as an update's reload, core/app-versions.js safe: Music's player is no element in its page)
      const f = document.querySelector(`.win[data-win="${CSS.escape(wid)}"] iframe.appframe`), doc = f?.contentDocument;
      if (!doc) return false;
      if (f.contentWindow.navigator.mediaSession?.playbackState === 'playing') return true;
      return [...doc.querySelectorAll('audio,video')].some(m => !m.paused && !m.ended);
    } catch (_) { return false; } // a frame under the browser boundary can't be read
  }
  function secHoldsAudio(d) {
    let st = null, music = ''; try { st = window.WizAppCapture?.getState?.(); } catch (_) {}
    try { music = window.WizBackgroundAudio?.playingApp?.() || ''; } catch (_) {}
    const ids = new Set([st?.active || st?.recording ? st.appId : null, st?.appLoan?.appId, music].filter(Boolean));
    return d.wins.some(id => ids.has(secW()[id]?.appId) || secPlaysMedia(id));
  }

  /* ---- keeping the strip in bar order ---- */
  var secBusy = false;
  // Called by goDesk (app-desks.js) with the desk it is about to show; returns that desk's index after arranging, or -1.
  function sectionsArrange(to) {
    if (!secReady || secBusy || !secOn() || !to) return -1;
    secBusy = true;
    try {
      let s = secAll();
      // An app desk that is no section yet (just opened from the App selector, by voice, from another app) is the Apps
      // section now; the app that was there is the one a flip goes back to.
      if (!to.home && to.wins.length && !sectionOfDesk(to, s) && !secParentOf(to) && to.wins.some(id => secReal(secW()[id]))) {
        secState.apps = [to.id, ...secState.apps.filter(id => id !== to.id)]; s = secAll();
      }
      const live = new Set(secAppsDesks(s.chats, s.slot).map(d => d.id));
      secState.apps = secState.apps.filter(id => live.has(id));
      // Only the last two apps stay loaded: the third oldest closes (picking another app replaces the pinned one).
      // An app that is recording or playing stays loaded as an extra desk until it stops (wizard-ux issues 2855 and 2914), and
      // dropping one never pauses its music: only the owner closing it does.
      const keep = [];
      for (const id of secState.apps.splice(2)) {
        const d = secD().find(x => x.id === id); if (!d || d === to || secD()[appVars.idx] === d) continue;
        if (secHoldsAudio(d)) keep.push(id); else [...d.wins].forEach(w => closeWin(w, true, true));
      }
      secState.apps.push(...keep);
      secKeep(); s = secAll();
      const order = [], add = d => { if (!d || order.includes(d)) return; order.push(d); for (const x of secD()) if (!order.includes(x) && secParentOf(x) === d) add(x); };
      for (const name of secOrder()) add(s[name]);
      for (const d of secD()) if (!order.includes(d)) order.push(d); // the app a flip goes back to and any older desk, out of the way
      if (order.some((d, i) => secD()[i] !== d)) {
        const cur = secD()[appVars.idx]; appVars.desks = order; appVars.idx = Math.max(0, order.indexOf(cur)); syncDesks(); save();
      }
      // The app coming to the front, however it was opened (a link in a chat, Home, voice, Back, a bar slot or section),
      // is the newest recent app of the Apps menu, and back on Recent if it was taken off (wizard-ux issue 2350).
      const fw = !to.home ? secW()[to.focus] || secW()[to.wins[0]] : null, fid = !fw ? '' : fw.app === 'chats' ? (fw.agent ? 'agent:' + fw.agent : '') : fw.appId || '';
      if (fid) window.WizCore.appsPanelFront?.(fid);
      return secD().indexOf(to);
    } finally { secBusy = false; }
  }
  // The bar scrub's stops: the index of each section desk there is, in bar order.
  function sectionsStops() {
    if (!secReady || !secOn()) return null;
    const s = secAll();
    return secOrder().map(n => s[n]).filter(Boolean).map(d => secD().indexOf(d)).filter(i => i >= 0);
  }

  /* ---- going to a section ---- */
  const secAt = d => secD().indexOf(d);
  // The App selector: the Favorites panel (app-appspanel.js); the Apps sheet only before that part is ready.
  const secSelector = () => { if (!(typeof appsPanelOpen === 'function' && appsPanelOpen())) openSheet('launcher'); };
  function secGo(name, how = 'tap') {
    const s = secAll(), here = secCurrent();
    /* Settings belongs to the desk it was opened on (wizard-ux issue 2307; James, 21 Oct 2026): going to another section
     * leaves it open there, and goDesk (app-desks.js) parks it on the desk you leave, so coming back shows it on the same
     * page and scroll. Only a tap that stays on this desk (Home on Home, a selector or the pin sheet over it) closes it. */
    const keepSt = appVars.sheet === 'settings', stay = () => { if (keepSt) closeSheets(true); };
    if (!keepSt && (name !== 'apps' || appVars.sheet !== 'launcher')) closeSheets(true);
    if (name === 'home') { if (appVars.idx !== HOME) goDesk(HOME); else stay(); return; }
    if (name === 'chats') { if (s.chats) { if (here !== 'chats' || secD()[appVars.idx] !== s.chats) goDesk(secAt(s.chats)); else stay(); } else secOpen(APP[CHATS_APP.id]); return; }
    if (name === 'slot') {
      const sid = secSlotId(); if (!sid) { stay(); secPickFor('slot'); return; }
      if (s.slot) { if (secD()[appVars.idx] !== s.slot) goDesk(secAt(s.slot)); else stay(); } else secOpen(APP[sid]);
      return;
    }
    if (name === 'apps') {
      if (typeof appsPanelOn === 'function' && appsPanelOn() && appsPanelToggled()) return; // the tile again: the panel goes away
      if (appVars.sheet === 'launcher') { closeSheets(); return; } // the tile again: the selector goes away
      // The first tap (no app yet), or a tap while on the app: the App selector, over the running app.
      if (!s.apps || (how === 'tap' && here === 'apps')) { stay(); secSelector(); return; }
      if (how === 'swipe' && here === 'apps') { stay(); return; }
      goDesk(secAt(s.apps));
    }
  }
  // A sideways swipe (the desk area, a flick along the bar, the orb's sideways drag): the next section in bar order.
  function sectionsSwipe(step) {
    if (!secReady || !secOn()) return false;
    window.WizCore.secTapUntil = 0; // a swipe slides, even right after a tap opened a section (secOpen)
    const o = secOrder(), k = o.indexOf(secCurrent() || 'home'), n = o[k + step];
    if (!n) { goDesk(appVars.idx); return true; } // past the end: stay (Back never exits, neither does a swipe)
    if (n === 'apps' && !secAll().apps) { goDesk(appVars.idx); secSelector(); return true; }
    secGo(n, 'swipe'); return true;
  }
  // A sideways swipe on the Apps tile: flip between the last two apps.
  function secFlip() {
    const s = secAll(), a = s.apps, b = s.prev;
    if (!a || !b) { toast('⇄', 'Open a second app to flip between them', 1800); return; }
    secState.apps = [b.id, a.id, ...secState.apps.filter(id => id !== a.id && id !== b.id)]; secKeep();
    if (appVars.sheet !== 'settings') closeSheets(true); goDesk(secAt(b), true); // Settings parks on the desk you leave (issue 2307)
    const nm = d => esc(winApp(secW()[d.focus] || secW()[d.wins[0]]).name);
    toast('⇄', `${nm(b)} ⇄ ${nm(a)}`, 1600); vib(8);
  }

  /* ---- the bar ---- */
  /* One menu on the bar (wizard-ux issue 2232, on for everyone; the switch wizard/slot-menus is gone; James, 1 Dec 2026: "Both
   * Messenger and the apps slot will be able to be used in the same way to switch apps... long pressing either of those
   * will open the same menu, but on a release to select, whereas tap opens it and waits for you to tap again to close
   * it... Same treatment on Chats."). On: the Apps menu (app-appspanel.js) is the one app menu of both right-hand
   * slots, a pick in the Messenger slot's menu pins that app there (secPinTo), the slot tile is held like the Apps tile
   * as well, and the tile whose menu is open is the lit one (secMenu,
   * also for the Chats menu, app-chatsswitch.js). */
  var secMenuFor = '';
  // `name` opened ('chats' | 'slot' | 'apps') or closed its menu.
  function secMenu(name, open) {
    const was = secMenuFor;
    if (open) secMenuFor = name; else if (secMenuFor === name) secMenuFor = '';
    if (was !== secMenuFor) sectionsPaint();
  }
  function secTiles() {
    const s = secAll(), N = window.WizCore.workspaceNav, sid = secSlotId(), slotApp = sid ? APP[sid] : null;
    const appsWin = s.apps ? secW()[s.apps.focus] || secW()[s.apps.wins[0]] : null, appsApp = appsWin ? winApp(appsWin) : null;
    return secBar().tiles({ CHATS_APP, slotApp, isPinned: !!secPinned(), appsApp, badge: id => N?.label(id) || '' });
  }
  /* With Looks on (switch wizard/looks; wizard-messenger issue 905) Settings sits in the bar's bottom right corner, the spot
   * every Look keeps for it, so Classic's Settings is where every other Look's is; Home's gear steps aside then
   * (core/looks.css). Switch off: no tile, the gear stays top right as before. */
  const secCog = () => window.WosLooks?.on ? gearState() : null;
  try { new MutationObserver(() => sectionsPaint()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  addEventListener('wizard:notify-attention', () => sectionsPaint());
  var secPainted = '';
  function sectionsPaint() {
    if (!secReady) return;
    const dock = $('#dock'), orb = $('#orbWrap'); if (!dock || !orb) return;
    if (!secOn()) { dock.querySelectorAll('.sec-side').forEach(el => el.remove()); delete dock.dataset.sections; secPainted = ''; return; }
    let L = $('#secL'), R = $('#secR');
    if (!L) { L = document.createElement('div'); L.id = 'secL'; L.className = 'sec-side left'; orb.before(L); }
    if (!R) { R = document.createElement('div'); R.id = 'secR'; R.className = 'sec-side right'; orb.after(R); }
    dock.dataset.sections = '';
    const t = secTiles(), here = secCurrent(), menu = secMenuFor;
    // the orb wears the lit tile's icon (core/phone-bar.js), so it is painted with the bar (wizard-ux issue 2635)
    if (typeof paintOrbApp === 'function') paintOrbApp();
    if (menu) dock.dataset.secMenu = menu; else delete dock.dataset.secMenu;
    const { left: l, right: r } = secBar().html(t, { here, menu, esc, cog: secCog() });
    if (l + r === secPainted) return;
    secPainted = l + r; secPut(L, l); secPut(R, r);
  }

  // The tiles in place: a tile keeps its element when only its state changed (lit, a menu open), so a finger held on it
  // (its pointer capture, a menu's hold) is not lost by a repaint.
  const secPut = (box, html) => secBar().put(box, html, true);

  /* ---- taps, the slots' long press and the Apps flip ---- */
  var secQuiet = 0, secFlipDrag = null;
  const secTileOf = e => e.target.closest?.('.sec-tile');
  $('#dock').addEventListener('click', e => {
    const b = secTileOf(e); if (!b || !secOn()) return;
    e.stopPropagation();
    if (Date.now() < secQuiet || Date.now() - (appVars.dockSwiped || 0) < 400) return;
    if (b.dataset.sec === 'settings') { vib(6); openSheet('settings'); return; } // (the Looks corner, secCog)
    if (b.dataset.sec === 'home' && secHomeTap?.double()) { vib(6); secSnap(secHomeSettings); return; } // (issue 2647)
    // One menu on the bar: the Messenger slot tapped while it is in front opens its app menu (again: it closes).
    if (b.dataset.sec === 'slot') {
      const A = window.WizCore.appsPanel;
      if (A?.isOpen?.() && A.target?.() === 'slot') { A.close(); return; }
      if (secCurrent() === 'slot' && secSlotId()) { vib(6); secPickFor('slot'); return; }
    }
    vib(6); secSnap(() => secGo(b.dataset.sec));
  });
  /* A tap on a bar tile paints its section in the same frame (wizard-ux issue 2336; James, 2 Dec 2026: "there's a weird
   * sliding animation when I tap between the two tabs. Let's get rid of that."). While the tap runs, WizCore.secTapping
   * is set: a desk move it makes (goDesk, app-desks.js) puts .tab-snap on the device, so the track and Settings riding it
   * jump with no transition (core/phone-sections.css). A tap that moves no desk (Home on Home, the App selector) animates
   * its sheets as before, and a swipe (sectionsSwipe, the desk area, the bar scrub) still slides. */
  function secSnap(fn) {
    const C = window.WizCore; C.secTapping = true;
    try { fn(); } finally { C.secTapping = false; }
  }
  /* A section's first open: an app with a setup gate (WosAppSetup) opens its desk a moment later, after the tap has run,
   * so a tap arms the next desk move for 1.5 s (goDesk takes it once; a swipe clears it, sectionsSwipe). */
  function secOpen(a) {
    if (window.WizCore.secTapping) window.WizCore.secTapUntil = Date.now() + 1500;
    openApp(a);
  }
  // The app menu for a slot: the Apps panel, told which slot it picks for.
  function secPickFor(target) {
    const A = window.WizCore.appsPanel;
    if (A?.openFor?.(target, 'tap')) return true;
    if (target !== 'slot') secSelector();
    return false;
  }
  $('#dock').addEventListener('contextmenu', e => { if (secTileOf(e)) e.preventDefault(); });
  $('#dock').addEventListener('pointerdown', e => {
    const b = secTileOf(e); if (!b || !secOn()) return;
    if (b.dataset.sec === 'home' && e.isPrimary !== false) secHomeDown(e);
    if (b.dataset.sec === 'slot' || b.dataset.sec === 'apps') {
      // Both right-hand slots are held the same way: their app menu (app-appspanel.js), a release picks. The tile's own
      // sideways swipe flips (Apps) or steps a section (Messenger): the bar scrub (app-scrub.js) never starts from it.
      const sec = b.dataset.sec; e.stopPropagation(); secFlipDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, sec };
      try { b.setPointerCapture(e.pointerId); } catch (_) {}
      if (typeof appsPanelHold === 'function') appsPanelHold(e, sec);
    }
  }, true);
  $('#dock').addEventListener('pointermove', e => {
    if (secFlipDrag && e.pointerId === secFlipDrag.id) { e.stopPropagation(); if (typeof appsPanelHoldMove === 'function') appsPanelHoldMove(e); }
  }, true);
  const secFlipEnd = e => {
    if (!secFlipDrag || e.pointerId !== secFlipDrag.id) return;
    const dx = e.clientX - secFlipDrag.x, dy = e.clientY - secFlipDrag.y, sec = secFlipDrag.sec; secFlipDrag = null; e.stopPropagation();
    if (typeof appsPanelHoldEnd === 'function' && appsPanelHoldEnd(e)) { secQuiet = Date.now() + 700; return; } // the held menu had this finger
    if (e.type === 'pointerup' && Math.abs(dx) >= 20 && Math.abs(dx) > Math.abs(dy)) {
      secQuiet = Date.now() + 500;
      if (sec === 'slot') {
        // The Messenger slot swipes as the bar does (app-scrub.js): Chats in front steps one view, Apps in front one
        // app through Recent (wizard-ux#1955: tile, gap and orb), otherwise one section.
        const st = window.WizCore.chatsSwitcher?.stepper?.();
        if (typeof st === 'function') st(-Math.sign(dx));
        else if (typeof appsStepping === 'function' && appsStepping()) appsStep(-Math.sign(dx));
        else sectionsSwipe(-Math.sign(dx));
        return;
      }
      // Apps in front (app-appspanel.js): one app through Recent, left = older; otherwise the flip.
      if (typeof appsStepping === 'function' && appsStepping()) appsStep(dx < 0 ? 1 : -1); else secFlip();
    }
  };
  $('#dock').addEventListener('pointerup', secFlipEnd, true); $('#dock').addEventListener('pointercancel', secFlipEnd, true);

  /* ---- double-tap Home: Settings (wizard-ux issue 2647) ----
   * Settings within thumb reach: two taps on Home within the bar's double-tap window (WizCore.phoneBar.doubleTap, the
   * same timer as AI chats' double tap to Inbox) open the Settings sheet Home's gear opens. The first tap is today's
   * single tap (it goes Home, or on Home closes a sheet); the second lands on Home with every bar menu closed and
   * Settings open. Settings that was already open when the pair began (on Home, or parked on the desk it was opened on)
   * comes back as it was, on the same page and scroll: a double tap never toggles it shut. */
  var secHomeTap = null, secHomeKeep = false;
  function secHomeDown(e) {
    secHomeTap = secHomeTap || secBar()?.doubleTap?.() || null; if (!secHomeTap) return;
    // (the first finger-down of a pair notes whether Settings is open anywhere yet: the first tap may close or park it)
    if (!secHomeTap.down(e)) secHomeKeep = appVars.sheet === 'settings' || !!appVars.stDesk;
  }
  function secHomeSettings() {
    const C = window.WizCore;
    C.chatsSwitcher?.close?.(); if (C.appsPanel?.isOpen?.()) C.appsPanel.close();
    if (appVars.sheet && appVars.sheet !== 'settings') closeSheets(true);
    if (appVars.idx !== HOME) goDesk(HOME); // (Settings open on another desk parks there; openSheet brings it here)
    openSheet('settings', '', { keep: secHomeKeep });
    secHomeKeep = false;
  }

  /* ---- the Messenger slot's app ---- */
  // Put `id` in the Messenger slot ('' or the default app: the default back). The app that held the slot closes: the
  // slot now opens the new app. `go`: show the slot afterwards (the slot's own menu); otherwise only when it was in front.
  function secPinTo(id, { go = false, reset = false } = {}) {
    const old = secAll().slot, wasHere = !!old && secD()[appVars.idx] === old, before = secSlotId();
    secSetPin(!id || id === secDefaultSlot() ? '' : id);
    // (the app picked and the one it replaced are this device's two most recent apps, so the slot's menu offers the
    // old one back in Recent)
    { const now = secSlotId(), r = [now, before].filter(Boolean); store.set('recent', [...new Set([...r, ...store.get('recent', [])])].slice(0, 40)); }
    if (old && old !== secAll().slot) [...old.wins].forEach(w => closeWin(w, true, true)); // (replaced, not closed: music plays on)
    if (wasHere || go) secGo('slot');
    const name = APP[secSlotId()]?.name || 'Messages';
    if (!reset && secSlotId() === before) return; // (the app it already holds: just shown)
    toast('⌂', reset ? `Reset to <b>${esc(name)}</b>` : `<b>${esc(name)}</b> pinned here`, 1600);
  }

  /* ---- staying in step ---- */
  addEventListener('wizard:app-counts', () => sectionsPaint());
  addEventListener('wizard:apps', () => sectionsPaint());
  addEventListener('wizard:app-menu', () => sectionsPaint()); // (the slot app's menu: repaint its tile's badge)
  addEventListener('wos:prefs', () => { secPainted = ''; sectionsPaint(); });
  var secWas = secOn();
  new MutationObserver(() => {
    const now = secOn(); secPainted = '';
    if (now && !secWas) { sectionsArrange(secD()[appVars.idx]); }
    secWas = now; renderDots(); sectionsPaint();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-shell', 'data-tweaks'] }); // (data-tweaks: the bar's own look switches, e.g. wizard/phone-bar-capsule)
  secReady = true;
  if (secOn()) sectionsArrange(secD()[appVars.idx]);
  sectionsPaint();
  // Read-only view for tests and QA (the section desks by id, the one in front, the slot app), plus the flip.
  window.WizCore.phoneSections = Object.freeze({ on: secOn, sections: () => { const s = secAll(); return Object.fromEntries(Object.entries(s).map(([k, d]) => [k, d ? d.id : null])); }, current: secCurrent, slotId: secSlotId, flip: secFlip, go: secGo, apps: () => [...secState.apps], menu: secMenu, menuFor: () => secMenuFor, tileIcon: n => secTiles()[n]?.icon || '', pin: (id, o) => secPinTo(id, { go: true, ...o }) });
  return { sectionsArrange, sectionsPaint, sectionsStops, sectionsSwipe };
};
