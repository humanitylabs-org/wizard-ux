/* Wizard UX AI apps view (desktop) › the Wizard switcher menus and the orb: click talks, hold commands. Moved verbatim out of layouts/ai-apps/desktop.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). desktop(api) (layouts/ai-apps/desktop.js)
 * calls this once, where the code used to be, with the names it reads, and keeps the names it returns under their old
 * names. Names desktop.js declares only further down are late-bound: it hands them over through bindLate right after it
 * declares them, before anything here can run. Values desktop.js changes over time (its reassigned lets, like the pane
 * in front and the pins) stay in desktop.js; this code reads and writes them as aadVars.<name>, its get/set accessors
 * on the same variables, so every read and write is live. desktop.js's own imports are imported here again from the
 * same modules. The body below keeps desktop.js's indentation so `git log -L` and patches port over. */
import { HOLD_MS } from '../orb/keys.js';
import { appLayers, gridSlot } from './parts.js';
import { CHATS } from '../apps/chrome.js';
export function voicePart({ aadVars, api, appName, chrome, closeFly, closeMenu, closeWs, cv, desks, doc, fb, homeComposer, host, lit, mainChatWindow, near, one, openWs, orbAt, orbBox, orbBtn, paintFuel, paintWs, pinApps, placeHome, placementOf, placements, plus, rail, refreshPins, root, rWs, scene, wsBtn }) {
  // With two or more saved Wizards the header name opens the shared switcher menu (core/workspaces.js: this Wizard, the registry and the
  // Wizards saved on this device, so a Wizard on a box without the devices registry still lists its way back); alone it keeps this list.
  api.listen(wsBtn, 'click', () => { const W = globalThis.WizWorkspaces; if (W?.visible && W.openMenu) { closeWs(); W.openMenu(wsBtn); return; } aadVars.wsPop ? closeWs() : openWs(); });
  // the rail's switcher: the shared menu (opaque, outside tap and Back close it), anchored under the icon
  const paintRws = () => { const W = globalThis.WizWorkspaces; rWs.hidden = !W?.visible; rWs.setAttribute('aria-label', 'Switch Wizard'); };
  api.listen(rWs, 'click', () => { closeWs(); globalThis.WizWorkspaces?.openMenu?.(rWs); });
  const offRws = globalThis.WizWorkspaces?.subscribe?.(paintRws); paintRws();
  api.listen(globalThis, 'wos:resources', () => { paintWs(); paintFuel(); });
  // a click anywhere else closes the menus (their own popovers, like ChatGPT's)
  api.listen(doc, 'pointerdown', e => {
    const t = e.target;
    if (aadVars.menu && !aadVars.menu.card.contains(t) && !t?.closest?.('.aad-more, .aad-sortb')) closeMenu();
    if (aadVars.wsPop && !aadVars.wsPop.contains(t) && !wsBtn.contains(t)) closeWs();
    if (aadVars.fly && !aadVars.fly.card.contains(t) && !rail.contains(t)) closeFly();
  }, true);

  /* ---------- voice: the orb (click talks, hold commands, drag up = Home) ---------- */
  const MODES = ['idle', 'listen', 'command', 'think', 'paused', 'done', 'agent', 'typing'];
  let eng = null;
  /* wizard-ux issue 2938, on for everyone: one fixed orb below the app, a calm one at rest (no white shine, core or
   * sparkles), and the composer keeps its own flat Record mic; desktop.css draws it */
  api.orb.ready().then(ok => { if (!ok || !scene.isConnected) return; eng = api.orb.create(cv, fb, { R: .64, calm: true }); eng?.setRestingMotion?.(false); mode(api.voice.state()); });
  function mode(v) {
    const m = !v || v.state === 'idle' ? (v?.command ? 'command' : 'idle') : v.command ? 'command' : MODES.includes(v.state) ? v.state : 'listen';
    orbBox.dataset.mode = m; eng?.setMode?.(m);
    if (m === 'idle') delete root.dataset.aadVoice; else root.dataset.aadVoice = m;
    paintRec(v);
  }
  api.on('voice', mode);
  api.orb.onLevel(v => { eng?.setLevel?.(+v || 0); if (root.hasAttribute('data-aad-orb-rec')) orbBox.style.setProperty('--aad-lvl', (Math.min(1, (+v || 0) * 1.6)).toFixed(2)); });

  /* wizard-ux#3145 (Robert's approved mockup, on for everyone): desktop Chats has one record control, the message box's
   * flat mic. The corner orb steps away while that box is in front at rest, and while a take that box started is
   * Listening the same orb (same renderer, same picture fallback) shows centred above the box, a white waveform in it
   * and "Listening · m:ss" under it: feedback, never a button (desktop.css, html[data-aad-orb-rest] / [data-aad-orb-rec]).
   * Paused, sending, cancelled or failed it is gone; the top pill keeps those, as before. */
  // the take the message box started: { thread } ('' = the Home box's new chat), until the take is idle again
  let take = null, asked = null, stopClock = null, recLab = null;
  // (the waveform and the label join the orb the first time it listens there)
  function recParts() {
    if (recLab) return;
    const wave = doc.createElement('span'); wave.className = 'aad-wave'; wave.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 7; i++) wave.append(doc.createElement('i'));
    recLab = doc.createElement('span'); recLab.className = 'aad-reclab'; recLab.setAttribute('aria-hidden', 'true');
    orbBox.append(wave, recLab);
  }
  // (issue 3197: never in the narrower window's bar: its orb stays in the bar's centre slot, like the phone)
  const boxSeen = () => {
    const d = root.dataset; if (d.aadTabs === 'bar') return false;
    if (d.aiFront === 'list' || d.aadOne === 'app' || d.aadSide === 'full' || root.hasAttribute('data-vc-sheet') || root.hasAttribute('data-aad-feed')) return false;
    const row = orbComposer()?.querySelector('.ch-row2');
    return !!row && row.getClientRects().length > 0;
  };
  function placeRec() {
    const r = orbComposer()?.getBoundingClientRect(); if (!r?.width) return;
    orbBox.style.setProperty('--aad-rec-x', Math.round(r.left + r.width / 2) + 'px'); orbBox.style.setProperty('--aad-rec-y', Math.round(r.top) + 'px');
  }
  function clock(on) {
    stopClock?.(); stopClock = null; if (!on) return;
    const tick = () => { const s = Math.floor((+api.voice.state()?.elapsed || 0) / 1000); recLab.textContent = `Listening · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; stopClock = api.after(250, tick); };
    tick();
  }
  function paintRec(v = api.voice.state()) {
    const st = v?.state || 'idle';
    if (st === 'idle' || v.command) take = null;   // (a command take starts as a plain one: never the box's)
    // (a reply names its thread; a take from the Home box has none: the mic's own click just asked for it)
    else if (!take && !v.command && v.mode !== 'dictate') take = v.reply ? { thread: v.reply } : asked && Date.now() - asked.at < 5000 ? { thread: asked.thread } : null;
    if (st !== 'idle') asked = null;
    const seen = boxSeen(), mine = !!take && seen && take.thread === (orbThread()?.thread || '');
    const rest = (st === 'idle' && seen && !root.hasAttribute('data-aad-split')) || mine;
    const rec = mine && st === 'listen' && !v.command;
    if (root.hasAttribute('data-aad-orb-rest') !== rest) root.toggleAttribute('data-aad-orb-rest', rest);
    if (rec) placeRec();
    if (root.hasAttribute('data-aad-orb-rec') === rec) return;
    // the thread gets room at its end while it records (desktop.css): one at its end stays at its end, clear of the orb
    const list = orbComposer()?.closest('.ch-thread')?.querySelector('.ch-msgs');
    const atEnd = !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 8;
    if (rec) recParts();
    root.toggleAttribute('data-aad-orb-rec', rec);
    if (rec && atEnd) list.scrollTop = list.scrollHeight;
    orbBtn.tabIndex = rec ? -1 : 0; if (rec) orbBtn.setAttribute('aria-hidden', 'true'); else orbBtn.removeAttribute('aria-hidden');
    if (!rec) orbBox.style.removeProperty('--aad-lvl');
    clock(rec);
  }
  let press = null;
  // a press: click talks (again = send), hold = a local command (release runs it); on the orb a drag up = Home (the chat)
  function down(e, target, { drag }) {
    const p = { held: false, started: null, cancel: null, x: e.clientX, y: e.clientY, moved: false, drag, target }; press = p;
    try { target.setPointerCapture?.(e.pointerId); } catch (_) {}
    target.classList.add('is-pressed'); if (target === orbBtn) eng?.press?.(true);
    p.cancel = api.after(HOLD_MS, () => { if (press !== p || p.moved || (api.voice.state()?.state || 'idle') !== 'idle') return; p.held = true; p.started = Promise.resolve(api.voice.command()); });
  }
  function move(e) {
    const p = press; if (!p || p.held || p.moved) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; if (Math.hypot(dx, dy) < 48) return;
    p.moved = true; p.cancel?.();
    if (p.drag && dy < 0 && -dy > Math.abs(dx)) plus();
  }
  function up(run) {
    const p = press; press = null; if (!p) return; p.cancel?.(); p.target.classList.remove('is-pressed'); if (p.target === orbBtn) eng?.press?.(false);
    if (!run || p.moved) return;
    if (p.held) p.started.then(r => { if (r === 'voice') api.voice.command(); });
    else talkFromOrb();
  }
  // The orb is visually docked in the Chats composer, but lives outside its window.
  // A companion pane can own keyboard focus: reply to the composer, not that pane.
  const idle = () => (api.voice.state()?.state || 'idle') === 'idle';
  // The Chats window whose thread's message box holds the orb, or null (New chat, Home, an app alone, the list).
  function orbThread() {
    const wid = orbComposer()?.closest('[data-chats]')?.dataset.chats;
    const w = wid && host?.windows().find(w => w.id === wid && w.kind === 'chats');
    return w?.thread && w.thread !== '__new__' ? w : null;
  }
  function talkFromOrb() {
    if (!idle()) return api.voice.talk();
    const w = orbThread(); asked = { thread: w?.thread || '', at: Date.now() };
    return w ? api.voice.reply(w.id, w.thread) : api.voice.talk();
  }
  // Wizard for Mac's orb and Right ⌘ (wizard:orb) start the same reply while an app beside the thread has keyboard focus
  // (wizard-ux issue 1547); with no thread holding the orb they keep the shell's own action (undefined).
  // The narrow window's Chats list in front (data-aad-side="full", the chat folded away behind it): they do what the
  // orb does there, a new chat, never a reply into the thread last open behind the list (wizard-ux issue 2953).
  api.voice.onTap?.(() => { if (!idle()) return undefined; const w = orbThread(); return w ? api.voice.reply(w.id, w.thread) : root.dataset.aadSide === 'full' ? api.voice.talk() : undefined; });
  api.listen(orbBtn, 'pointerdown', e => { if (!e.button) down(e, orbBtn, { drag: true }); });
  api.listen(orbBtn, 'pointermove', move);
  api.listen(orbBtn, 'pointerup', () => up(true)); api.listen(orbBtn, 'pointercancel', () => up(false));
  /* Plain keys belong to the app in front (Miguel, 4 Nov 2026: Space for Music's play/pause started a voice take). A
   * click never parks the keyboard on the orb (the mouse never focuses it, so a later Space can't talk), and a focused
   * orb talks on Enter; on Space only when Tab put it there (:focus-visible). Wizard's voice key stays ⌥Space. */
  api.listen(orbBtn, 'mousedown', e => e.preventDefault());
  const tabbed = n => { try { return n.matches(':focus-visible'); } catch (_) { return false; } };
  api.listen(orbBtn, 'keydown', e => { if (e.key === 'Enter' || (e.key === ' ' && tabbed(orbBtn))) { e.preventDefault(); if (!e.repeat) talkFromOrb(); } });
  api.listen(orbBtn, 'contextmenu', e => e.preventDefault());
  /* issue 2938, on for everyone: the main composer's own mic stands in for the orb that sat in its slot and does exactly
   * what a click on that orb did (talkFromOrb: a reply to the thread, a new voice chat on Home, again = send the take);
   * its look follows the take (desktop.css, html[data-aad-voice]) */
  api.listen(doc, 'click', e => {
    const b = e.target?.closest?.('.ch-mic'), c = b && homeComposer();
    if (!c || !c.contains(b)) return;
    e.preventDefault(); e.stopPropagation(); talkFromOrb();
  }, true);
  /* the composer (round 6, Miguel: the orb replaces the microphone): the orb sits INSIDE it, in the slot where the mic
   * was (desktop.css: the grid's 'orb' column, right, before the round Send that shows with words); off a chat, back to
   * its own spot at the bottom centre of the main area (or the end of an app's bottom row: skin-host via chrome) */
  function orbComposer() {
    if (root.dataset.aiFront === 'list') return null;   // (round 13: Home, a chat and an app tab all float the composer)
    return homeComposer();
  }
  function orbSlot() {
    if (one()) return null;   // (the narrower window's app bar holds the orb at its centre, for Chats too)
    // (issue 2938, on for everyone: an app beside the chat keeps the orb at its own spot, centred below that app)
    if (root.hasAttribute('data-aad-split')) return null;
    const c = orbComposer();
    const row = c?.querySelector('.ch-row2');
    return row ? gridSlot(row, 3) : null;
  }
  // (round 8: placed afresh each time: the orb's own spot moves too, sliding when the chat column or a sidebar changes,
  // while the slot can stay put; a same-slot call would keep a move measured mid-slide)
  // (round 11, Miguel: panels must open smoothly): only when the slot or the orb's own spot really moved. Every call
  // used to clear and re-set the orb's variables on <html>, a whole-page style recalc twice a call, ~20 calls an open.
  // (issue 2938, on for everyone: the composer in front with no app beside it: its own mic talks; since issue 3038 the
  // small corner orb still shows there, desktop.css; data-aad-orb-off only marks the state)
  function composerFront() {
    if (one() || root.hasAttribute('data-aad-split')) return false;
    const row = orbComposer()?.querySelector('.ch-row2');
    return !!row && row.getClientRects().length > 0;
  }
  function placeOrb(force = false) {
    paintRec();
    const rest = composerFront(); if (root.hasAttribute('data-aad-orb-off') !== rest) root.toggleAttribute('data-aad-orb-off', rest);
    if (!force && Date.now() < aadVars.glideUntil) return;   // (mid-glide the boxes are moving: the settle places it)
    const s = orbSlot(), h = chrome.orbHome?.() || null;
    if (!force && orbAt.done && near(s, orbAt.slot) && near(h, orbAt.home)) return;
    Object.assign(orbAt, { done: true, slot: s, home: h }); chrome.orbIn(null); chrome.orbIn(s);
  }
  const syncOrb = () => api.frame(() => { placeOrb(); placeHome(); watchComposer(); });
  /* round 8: the composer moves without a resize of the page (the Chats window laid out again after the sidebars settle,
   * the model chip filled in late): follow its box and its window's, so the orb never sits on the chip */
  let roSeen = null, roAsked = false;
  // (once a frame at most; while a grip is held the orb waits for the release, which places it: round 10)
  const ro = globalThis.ResizeObserver ? new ResizeObserver(() => { if (roAsked || root.dataset.aadResizing) return; roAsked = true; api.frame(() => { roAsked = false; placeOrb(); placeHome(); }); }) : null;
  function watchComposer() {
    if (!ro) return;
    const c = homeComposer();
    if (c === roSeen) return;
    ro.disconnect(); roSeen = c;
    if (c) { ro.observe(c); const slot = c.closest('[data-chats]')?.parentElement; if (slot) ro.observe(slot); const ch = c.querySelector('.ch-mlabel'); if (ch) ro.observe(ch); }
  }
  api.listen(globalThis, 'resize', syncOrb);
  api.listen(orbBox, 'transitionend', syncOrb);
  api.listen(doc, 'input', e => { if (e.target?.closest?.('.ch-compose')) syncOrb(); }, true);
  api.listen(doc, 'focusin', syncOrb, true);

  /* ---------- round 15 (Miguel, 3 Nov 2026: Arc-style): the open apps on the right, the app panel, the docked chat ----------
   * Built on the desks as they are (round 7's thirds): the Chats desk and the app's desk are both shown (desktop.css,
   * data-aad-role on their desks), the chat between the sidebar and the panel, the app docked left of the open-apps
   * column; hiding the panel leaves its app running on its desk. */
  const wsps = () => placements().map(p => p.node);
  const mainChats = () => desks().find(d => d.id === CHATS) || null;
  /** The remaining renderer adapter maps the host's Chats desk to its placement container. */
  const chatsEl = () => { const w = mainChatWindow(); return w ? placementOf(w.desk) : null; };
  /** Retained thread identity comes from the host, not mirrored renderer attributes. */
  const behindThread = () => { const t = mainChatWindow()?.thread || ''; return t && t !== '__new__' ? t : null; };
  /** the right column's rows (round 16): every pin, open or not (its desk, else { desk: null }), in pin order; then the
   * other open desks (Home's own Chats desk aside), badged first, then desk order */
  function vtTabs() {
    refreshPins();
    // (round 16 item 7: parts.js appLayers, the phone's Home too; badged first until he orders them by hand: then his
    // order, i.e. the desks' order; the badge stays on the row)
    const L = appLayers(desks(), aadVars.pins, { main: mainChats()?.desk ?? null, lit, manual: aadVars.manual, names: Object.fromEntries(aadVars.pins.map(id => [id, pinApps().find(a => a.id === id)?.name || appName(id) || id])), chats: CHATS });
    return { pinned: L.pinned, others: L.open };
  }
  return { behindThread, chatsEl, mainChats, offRws, placeOrb, ro, syncOrb, talkFromOrb, vtTabs, wsps };
}
