/* Browser owner boundary, app side (wizard-os#133). Runs only inside a sandboxed (opaque-origin) app frame.
 *
 * core/app-client.js loads this when its document's origin is `null` and it sits in a frame; everywhere else it does
 * nothing. The shell (core/browser-boundary.js) never reads this document. It sends `hello` with a per-load channel;
 * we answer `ready` and from then on take, on that channel only, from the parent window only:
 *  - `back`: run WizardApp's own Back (overlays, registered handlers); reply handled / atRoot.
 *  - `home`: WizardApp's first view (its onHome, else every Back step at once; wizard-ux issue 1332); handled / atRoot.
 *  - `theme`: apply the Appearance v1 context (and the skin layer: stylesheet paths + My skin) through WizardApp's own
 *    validator; ack with `theme.applied`.
 *  - `field.pin` / `field.insert` / `field.release`: seal the focused text field or rich-text (contenteditable) region,
 *    then insert dictated text there only if nobody typed in it meanwhile.
 * And we tell the shell, as one boolean (`field.focus`), whether a text field has focus, so its orb offers dictation.
 * Desktop keys (`input`): a click here (the shell focuses this window), this window losing focus, and only the shell's
 * keys: Esc, bare ⌥ and the ⌥ codes the shell named (`keys`), never plain typing. Esc and those codes are held back
 * from this page, the way the shell's own key handler took them before the boundary; every other ⌥ chord stays this
 * page's alone, and so do ⌥ word moves and, on a Mac, ⌥- / ⌥= typed in a text field.
 * There is no generic request forwarding: request() carries only the methods the shell answers under the boundary:
 * `ready`, `badge.set`, `titlebar.set`, `share.text`, `share.file`, `share.wizard` (the shell opens its own sheet, and
 * only right after a real tap in this page), `voice.transcribe`, `update.hold` / `update.release` and receiving shares
 * (`share.receive`, `share.targets`, `share.pending`, `share.ack`, `share.pick`, for this window's own app only), `audio.duck` and
 * the fingerprint vault (`vault.has`, `vault.seal`, `vault.open`, `vault.forget`, this app's own secret) and Wizard ID
 * (`identity.info`, `identity.sign`, `identity.nip44_encrypt`, `identity.nip44_decrypt`: the phone's own approval
 * sheet asks the owner each time). Holds are this
 * document's: the shell drops them with each channel, so they are placed again on every new channel (the id the app
 * gets stays the same). The last badge and title bar are sent again on every
 * new channel (the shell clears the title bar on each load), and a title-bar tap comes back as `tool` (onTool).
 * The shell's notices come as `notice`: `update` (a new shell is ready: { version } or null, onUpdate) and `refresh`
 * (read your data again, with the reason: onRefresh) and `share` (a share is waiting: onShare pulls it) and `edge` (the iPhone's edge strip over this window: onEdge), the same
 * signals a same-origin app gets as wizard:app:update / wizard:app:refresh / wizard:app:share.
 * App keys (data-wz-key): while the shell's layout presses app keys (`app` in hello / keys), this page reports its live
 * ⌥ keys as `keys.app` (key, label, box in this window), holds back ⌥ + one of them and sends it as `input`, and on
 * `keys.press` WizardApp presses that control itself (only a key that is live here now).
 * Recording (`capture.*`): the shell's one recorder records for this window's app; preparing or starting a new
 * recording needs a real tap here. Its events come as `notice` `capture` (onCapture), and onReady runs after every
 * hello so WizardApp can read the recorder's state again and reattach its sessions on the new channel.
 * Saved settings (`storage.load`, `storage.save`): the page's localStorage stand-in (core/app-client.js) keeps the
 * shell's copy for this window's app up to date.
 * The app's own backend (`net.fetch`): app-client.js sends the page's fetch to this host through the shell, which makes
 * it only inside this window's app path. One open on a channel that is replaced fails instead of being sent again. A
 * streamed answer's body comes as `notice` `net` (onNet: bytes, end, error), and every open one ends on a new channel.
 * The app's own WebSocket (`ws.open`, `ws.send`, `ws.close`) goes the same way: the shell opens it, and the server's
 * messages and close come as `notice` `ws` (onNet with `ws: true`); every socket ends on a new channel. The app's own
 * IndexedDB is kept by the shell (`idb.load`, `idb.commit`, `idb.drop`, `idb.list`); `notice` `idb` (onIdb) says another
 * window of the app changed a database.
 * The shell's orb (`orb.spot`, wizard-ux issue 2372): the shell says where its orb rests over this window; this page
 * answers `orb.lift`: how many px up the orb must move so none of its own controls that stay on the screen sit under
 * it, and whether it should step aside at the end of a list (a number and a yes/no, nothing else), again whenever its
 * page changes them.
 * Links (`link.open`): app-client.js hands a tapped link that leaves this window (a new tab, another site, a page
 * outside `home`, the window's app path from the hello, or window.open) to the shell, which opens it as for a
 * same-origin app; only right after a real tap here.
 */
(() => {
  'use strict';
  if (window.WizBoundaryClient) return;
  let framed = false; try { framed = parent !== window; } catch (_) { framed = true; }
  if (!framed || globalThis.origin !== 'null') return;
  const TYPE = 'wizard:boundary', VERSION = 1, METHODS = ['ready', 'badge.set', 'titlebar.set', 'share.text', 'share.file', 'share.wizard', 'voice.transcribe', 'lookup.explain', 'update.hold', 'update.release',
    'share.receive', 'share.targets', 'share.pending', 'share.ack', 'share.pick', 'audio.duck', 'access.allow', 'vault.has', 'vault.seal', 'vault.open', 'vault.forget',
    'identity.info', 'identity.sign', 'identity.nip44_encrypt', 'identity.nip44_decrypt',
    'capture.sync', 'capture.prepare', 'capture.release', 'capture.start', 'capture.call', 'capture.settle', 'capture.pending', 'capture.ack', 'capture.confirm', 'voice.call',
    'storage.load', 'storage.save', 'idb.load', 'idb.commit', 'idb.drop', 'idb.list', 'net.fetch', 'net.abort', 'net.ack', 'ws.open', 'ws.send', 'ws.close', 'link.open',
    'media.view', 'nav.back', 'nav.openThread', 'nav.hasThread', 'nav.openContextDraft', 'agents.read', 'agents.set', 'tabs.set', 'menu.set', 'chat.actions'], STICKY = ['badge.set', 'titlebar.set', 'tabs.set', 'menu.set', 'chat.actions'];
  // The shell's origin: our URL's own origin (the frame was loaded from the shell's host; only the document is opaque).
  const SHELL = location.origin;
  // home: this window's own app path from the shell's hello (e.g. /notes/), so app-client.js knows which links leave it.
  let home = '', channel = '', back = null, toHome = null, applyTheme = null, onTool = null, onUpdate = null, onRefresh = null, onShare = null, onEdge = null, onCapture = null, onVoice = null, onReady = null, onNet = null, onIdb = null, serial = 0, claimed = new Set();
  // App keys (data-wz-key): WizardApp's own live list and press (core/app-client.js keys), used only while the shell's
  // layout presses app keys (`app` in hello / keys).
  let appKeys = null, appPress = null, appOn = false, appSent = '', appQueued = false, appKeyNow = [];
  const CAPTURE_EVENTS = ['level', 'pcm', 'chunk', 'state', 'warn', 'info', 'current'];
  const sticky = new Map();   // the last badge / title bar this document asked for, sent again on a new channel
  const waiters = new Set();   // requests made before the first hello wait for it (up to their own timeout)
  const seals = new Map(), requests = new Map();
  // Backend calls the page has stopped (net.abort, by key): such a call is never sent again on a new channel.
  const stopped = new Set();
  const holds = new Map();   // the app's hold id -> { reason, shell: the shell's id on the current channel, placing }
  const error = (code, message) => Object.assign(new Error(message), { code });
  const send = data => { try { parent.postMessage({ ...data, type: TYPE, version: VERSION, channel }, SHELL); } catch (_) {} };
  function release(id) { const s = seals.get(id); if (s) { s.el.removeEventListener('input', s.changed); s.observer?.disconnect(); seals.delete(id); } }
  function clear() {
    for (const id of [...seals.keys()]) release(id);
    for (const wait of requests.values()) { clearTimeout(wait.timer); wait.reject(error('denied', 'App document changed')); }
    requests.clear();
  }
  addEventListener('pagehide', () => { clear(); sticky.clear(); holds.clear(); channel = ''; });
  const PLAIN = 'textarea,input[type=text],input[type=search],input[type=url],input[type=tel],input[type=email],input:not([type])';
  const plain = el => el.matches(PLAIN);
  // The dictation target for a focused element: a plain text field, or the root of the rich-text (contenteditable)
  // region it sits in, the same rule as the shell's own dictation (core/focused-field.js) for a same-origin app.
  const editable = el => {
    if (!el?.isConnected || typeof el.matches !== 'function' || el.closest('[inert],[data-no-dictation],[aria-disabled="true"]')) return null;
    if (plain(el)) return !el.disabled && !el.readOnly && typeof el.selectionStart === 'number' ? el : null;
    if (el.isContentEditable !== true) return null;
    let root = el;
    while (root.parentElement?.isContentEditable) root = root.parentElement;
    return root;
  };
  // Only whether a dictation-ready field has focus: never which field, its name or its text.
  // When the shell takes focus (the orb, a key on a shell control) this document's activeElement falls back to <body>,
  // so the last focused field is remembered until focus moves to something else inside this document.
  const deepActive = () => { let a = document.activeElement; for (let i = 0; i < 4 && a?.shadowRoot?.activeElement; i++) a = a.shadowRoot.activeElement; return a; };
  // A region inside an open shadow root keeps its caret in that root's selection (Chromium), else the document's.
  const selectionOf = el => { const root = el.getRootNode?.(); return (root && root !== document && root.getSelection?.()) || document.getSelection?.() || null; };
  // Any field that opens the on-screen keyboard, also one dictation can't fill (a number, an email, a password): the phone
  // shell moves its bars out of the way for it (wizard-ux issue 3454, app-pinch.js).
  const typed = el => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable === true || (el.tagName === 'INPUT' && !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/.test(el.type)));
  let fieldSent = null, typingSent = null, lastField = null;
  const away = () => typeof document.hasFocus === 'function' && !document.hasFocus();
  const field = () => editable(deepActive()) || (away() && editable(lastField)) || null;
  const reportField = force => {
    if (!channel) return;
    const on = !!field(), typing = typed(deepActive());
    if (!force && on === fieldSent && typing === typingSent) return;
    fieldSent = on; typingSent = typing; send({ op: 'field.focus', editable: on, typing });
  };
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('focusin', () => { lastField = editable(deepActive()); reportField(true); }, true);
    document.addEventListener('focusout', () => setTimeout(() => { if (!away()) lastField = editable(deepActive()); reportField(false); }, 0), true);
  }
  // A field that turns read-only, disabled, inert or no-dictation, or leaves the page, without a focus event: say so,
  // so the shell never offers a take that would be refused at the end.
  if (typeof MutationObserver === 'function' && document.documentElement) {
    let queued = false;
    new MutationObserver(() => { if (queued || !fieldSent) return; queued = true; setTimeout(() => { queued = false; reportField(false); }, 0); })
      .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['readonly', 'disabled', 'inert', 'data-no-dictation', 'type', 'contenteditable', 'aria-disabled'] });
  }
  // Desktop keys and clicks for the shell (see the header). The field flag is only whether a text field has focus.
  const MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');
  function setKeys(list, app) {
    claimed = new Set(Array.isArray(list) ? list.filter(c => typeof c === 'string' && c.length <= 24).slice(0, 64) : []);
    const was = appOn; appOn = app === true;
    if (appOn !== was) { appSent = ''; appKeyNow = []; }
    reportKeys(true);
  }
  /* App keys for the shell: which of this page's ⌥ keys are live and where each control sits in this window (only key,
   * a short label and a box; never the control itself). Sent when the page changes, scrolls or resizes, and on ⌥. */
  const APP_PUNCT = { Slash: '/', Comma: ',', Period: '.', Semicolon: ';' };
  const appKeyOf = code => { const m = /^Key([A-Z])$/.exec(String(code || '')); return m ? m[1].toLowerCase() : APP_PUNCT[code] || ''; };
  function reportKeys(now) {
    if (!channel || (!appOn && !appSent)) return;
    if (!now) { if (!appQueued) { appQueued = true; setTimeout(() => { appQueued = false; reportKeys(true); }, 60); } return; }
    let list = [];
    if (appOn && typeof appKeys === 'function') {
      try { list = appKeys() || []; } catch (_) { list = []; }
      list = [...list].slice(0, 24).map(t => { const r = t.el.getBoundingClientRect(); return { key: t.key, label: String(t.label || '').slice(0, 64), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })
        .filter(t => t.w > 0 && t.h > 0 && t.y + t.h > 0 && t.x + t.w > 0 && t.y < (globalThis.innerHeight || Infinity) && t.x < (globalThis.innerWidth || Infinity));
    }
    appKeyNow = list.map(t => t.key);
    const sig = JSON.stringify(list); if (sig === appSent) return;
    appSent = list.length ? sig : ''; send({ op: 'keys.app', keys: list });
  }
  if (typeof MutationObserver === 'function' && document.documentElement) {
    new MutationObserver(() => { if (appOn) reportKeys(false); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['data-wz-key', 'data-wz-key-label', 'aria-label', 'hidden', 'disabled', 'aria-disabled', 'inert', 'aria-hidden', 'aria-modal', 'open', 'class', 'style'] });
  }
  addEventListener('scroll', () => { if (appOn) reportKeys(false); }, { capture: true, passive: true });
  addEventListener('resize', () => { if (appOn) reportKeys(false); });
  // Android paste (wizard-ux#1480): Chrome places a framed field's Paste bubble from the frame's pre-keyboard geometry
  // until the app document lays out once more. The shell nudges a same-origin app's body after each frame resize
  // (core/app-services.js pasteRelayout); it can't reach this opaque document, so this page does the same nudge itself.
  let pasteNudge = null;
  addEventListener('resize', () => {
    try {
      const b = document.body; if (!b || pasteNudge || typeof requestAnimationFrame !== 'function') return;
      pasteNudge = { b, was: b.style.minHeight }; b.style.minHeight = '1px';
      requestAnimationFrame(() => { const p = pasteNudge; pasteNudge = null; if (p) p.b.style.minHeight = p.was; });
    } catch (_) { pasteNudge = null; }
  });
  const textField = el => !!el && (el.isContentEditable === true || /^(INPUT|TEXTAREA)$/.test(el.tagName || '')
    && !(el.tagName === 'INPUT' && /^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/i.test(el.type || '')));
  // Mirrors the shell's own pass-throughs (desktop onKey): ⌥← / ⌥→ word moves, ⌥⇧ arrows selecting in a field,
  // and on a Mac ⌥- / ⌥= typing – — ≠ ± in an editable field.
  function shellTakes(e, field, readOnly) {
    const c = e.code;
    if (!claimed.has(c)) return false;
    if ((c === 'ArrowLeft' || c === 'ArrowRight') && (!e.shiftKey || field)) return false;
    if ((c === 'ArrowUp' || c === 'ArrowDown') && e.shiftKey && field) return false;
    if (MAC && field && !readOnly && (c === 'Minus' || c === 'Equal')) return false;
    return true;
  }
  // ⌥ + one of this page's live app keys while the shell presses them: the shell presses it (and may first take the
  // key back for Wizard), as before the boundary. ⇧ is never an app key; on a Mac ⌥E/U/I in a field stay accents.
  function appTakes(e, field) {
    if (!appOn || e.shiftKey || !e.altKey || e.metaKey || e.ctrlKey) return false;
    if (MAC && field && /^(KeyE|KeyU|KeyI)$/.test(e.code)) return false;
    reportKeys(true);
    return appKeyNow.includes(appKeyOf(e.code));
  }
  const sendKey = (type, e, field, readOnly) => send({ op: 'input', kind: 'key', event: type, key: String(e.key || '').slice(0, 32), code: String(e.code || '').slice(0, 32),
    altKey: !!e.altKey, shiftKey: !!e.shiftKey, metaKey: !!e.metaKey, ctrlKey: !!e.ctrlKey, repeat: !!e.repeat, field, readOnly });
  const bareAlt = e => e.key === 'Alt' && !e.metaKey && !e.ctrlKey;
  addEventListener('keydown', e => {
    if (!channel) return;
    const esc = e.key === 'Escape';
    if (esc && (e.isComposing || e.keyCode === 229)) return;
    if (!esc && !bareAlt(e) && !(e.altKey && !e.metaKey && !e.ctrlKey)) return;
    const el = deepActive(), field = textField(el), readOnly = !!el?.readOnly;
    if (bareAlt(e)) reportKeys(true);   // the shell's keys guide is about to show: where the keys sit now
    if (esc || shellTakes(e, field, readOnly) || appTakes(e, field)) { e.preventDefault(); e.stopImmediatePropagation(); } else if (!bareAlt(e)) return;
    sendKey('keydown', e, field, readOnly);
  }, true);
  addEventListener('keyup', e => { if (channel && bareAlt(e)) sendKey('keyup', e, false, false); }, true);
  addEventListener('blur', () => { if (channel) send({ op: 'input', kind: 'blur' }); });
  // A tap gives this window focus, as it does without the boundary, also when the page keeps focus where it is
  // (mousedown preventDefault on a toolbar button, e.g. Outline's Go Live): the shell takes a recording, share or
  // link only after a tap in the focused window, and a tap that never focused it would be refused.
  // Window's own focus, taken now: an app's own global named `focus` must not stand in for it (Codex P2).
  const winFocus = typeof globalThis.focus === 'function' ? globalThis.focus : null;
  addEventListener('pointerdown', e => {
    if (e.isTrusted && winFocus && typeof document.hasFocus === 'function' && !document.hasFocus()) { try { winFocus.call(globalThis); } catch (_) {} }
    if (channel) send({ op: 'input', kind: 'pointer' });
  }, true);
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
  let orbSpot = null, orbSent = '', orbT = 0, orbWatch = null, orbAt = 0;
  function orbLift() {
    orbT = 0; orbAt = Date.now();
    if (!orbSpot || !channel) return;
    const { lift, aside } = orbClear(document, globalThis, orbSpot, innerWidth, innerHeight), now = lift + (aside ? '/aside' : '');
    if (now !== orbSent) { orbSent = now; send({ op: 'orb.lift', px: lift, aside }); }
  }
  const orbSoon = (ms = 250) => { if (orbSpot && !orbT) orbT = setTimeout(orbLift, ms); };
  function orbWatching(on) {
    if (on && !orbWatch) {
      try {
        // A page that keeps changing is looked at again at most once a second (wizard-ux issue 2464), not while hidden.
        orbWatch = new MutationObserver(() => { if (!document.hidden) orbSoon(Math.max(300, orbAt + 1000 - Date.now())); });
        orbWatch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      } catch (_) { orbWatch = null; }
      addEventListener('scroll', onOrbMove, { capture: true, passive: true }); addEventListener('resize', onOrbMove);
    } else if (!on && orbWatch) {
      orbWatch.disconnect(); orbWatch = null;
      removeEventListener('scroll', onOrbMove, { capture: true }); removeEventListener('resize', onOrbMove);
    }
  }
  function onOrbMove() { orbSoon(200); }
  try { document.addEventListener('visibilitychange', () => { if (!document.hidden) orbSoon(0); }); } catch (_) {}
  addEventListener('message', e => {
    const d = e.data;
    if (e.source !== parent || e.origin !== SHELL || !d || typeof d !== 'object' || d.type !== TYPE || d.version !== VERSION) return;
    if (d.op === 'hello') {
      if (typeof d.channel !== 'string' || !d.channel || d.channel.length > 80) return;
      // A new channel in the same document (the shell saw a load or reattached): seals end, open requests are asked
      // again on the new channel. Only a new document (pagehide) drops them.
      for (const id of [...seals.keys()]) release(id);
      home = typeof d.home === 'string' && d.home.length <= 512 && /^\/(?:(?!\.\.?\/)[^/?#\\]+\/)+$/.test(d.home) && !/%(?:2f|5c|2e|25)/i.test(d.home) ? d.home : '';
      channel = d.channel; appSent = ''; orbSent = ''; send({ op: 'ready', href: String(location.href || '').slice(0, 2048) }); setKeys(d.keys, d.app); reportField(true);
      // The backend calls the shell had taken on the old channel and not answered yet (`took`, ids only).
      const took = Array.isArray(d.took) ? new Set(d.took.slice(0, 256).filter(x => typeof x === 'string')) : null;
      for (const [id, wait] of requests) {
        // An app's own backend call may already have reached its server on the old channel: never send it twice (a
        // POST would run twice). It fails like a dropped connection, and the app retries if it wants to.
        // A socket's open and its messages likewise: the shell closed its sockets with the old channel.
        // A backend call the shell says it never took (it came after the shell had moved on, e.g. one the page made while
        // it was still loading, before the shell's load hello) never reached the server, so it goes again on the new channel.
        if (took && wait.method === 'net.fetch' && !took.has(id) && !stopped.has(String(wait.args?.key))) {
          send({ op: 'service.request', id, method: wait.method, args: wait.args });
          continue;
        }
        if (wait.method === 'net.fetch' || wait.method.startsWith('ws.')) { clearTimeout(wait.timer); requests.delete(id); wait.reject(error('failed', 'Connection to the app server was interrupted')); continue; }
        send({ op: 'service.request', id, method: wait.method, args: wait.args });
      }
      // Streamed answers and sockets end with the old channel too (the shell stopped them).
      try { onNet?.({ event: 'reset' }); } catch (_) {}
      for (const go of [...waiters]) go();
      // Holds: the shell dropped them with the old channel. One still being placed is re-sent above with the requests.
      for (const h of holds.values()) { h.shell = null; if (!h.placing) place(h); }
      for (const [method, args] of sticky) {
        if (![...requests.values()].some(w => w.method === method)) send({ op: 'service.request', id: 'wbs-' + (++serial), method, args });
      }
      try { onReady?.(); } catch (_) {}
      return;
    }
    // The frame fired load: are we still the document the shell was talking to? We prove it with our channel; a new
    // document has none and asks for its hello.
    if (d.op === 'still') {
      if (channel) send({ op: 'still', ask: d.ask, href: String(location.href || '').slice(0, 2048) });
      else try { parent.postMessage({ type: TYPE, version: VERSION, op: 'boot' }, SHELL); } catch (_) {}
      return;
    }
    if (!channel || d.channel !== channel) return;
    if (d.op === 'keys') { setKeys(d.keys, d.app); return; }
    if (d.op === 'orb.spot') {
      const b = d.box, ok = b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(b[k])) && b.w > 0 && b.h > 0;
      orbSpot = ok ? { x: b.x, y: b.y, w: b.w, h: b.h } : null; orbSent = ''; orbWatching(!!orbSpot);
      if (orbSpot) orbSoon(0);
      return;
    }
    if (d.op === 'keys.press') {
      // Only a key this page has live now; WizardApp presses its own control (a field as the target takes focus).
      if (!appOn || typeof d.key !== 'string' || typeof appPress !== 'function') return;
      reportKeys(true);
      if (appKeyNow.includes(d.key)) { try { appPress(d.key); } catch (_) {} }
      return;
    }
    if (d.op === 'tool') {
      if (typeof d.tool !== 'string' || d.tool.length > 32 || (d.value !== undefined && typeof d.value !== 'string')) return;
      try { onTool?.({ id: d.tool, value: d.value, ...(d.rect && typeof d.rect === 'object' ? { rect: d.rect } : {}) }); } catch (_) {}
      return;
    }
    if (d.op === 'notice') {
      if (d.kind === 'refresh' && ['visible', 'focus', 'poll', 'agent'].includes(d.reason)) { try { onRefresh?.(d.reason); } catch (_) {} }
      if (d.kind === 'edge' && typeof d.px === 'number') { try { onEdge?.(d.px); } catch (_) {} }
      if (d.kind === 'share') { try { onShare?.(); } catch (_) {} }
      if (d.kind === 'idb' && typeof d.name === 'string' && d.name.length <= 256) { try { onIdb?.(d.name); } catch (_) {} }
      if (d.kind === 'capture' && CAPTURE_EVENTS.includes(d.event) && (d.id === undefined || (typeof d.id === 'string' && d.id.length <= 128))) {
        try { onCapture?.({ event: d.event, id: d.id, value: d.value, info: d.info && typeof d.info === 'object' ? d.info : undefined }); } catch (_) {}
      }
      if (d.kind === 'voice' && ['state', 'event'].includes(d.event) && typeof d.id === 'string' && d.id.length <= 128) { try { onVoice?.({ id: d.id, event: d.event, value: d.value }); } catch (_) {} }
      if (d.kind === 'net' && typeof d.key === 'string' && d.key.length <= 64 && ['chunk', 'end', 'error'].includes(d.event)
        && (d.event !== 'chunk' || Object.prototype.toString.call(d.chunk) === '[object ArrayBuffer]')) {
        try { onNet?.({ key: d.key, event: d.event, chunk: d.event === 'chunk' ? d.chunk : undefined, message: typeof d.message === 'string' ? d.message.slice(0, 200) : '' }); } catch (_) {}
      }
      // The app's own socket (ws.open): a message from its server, or its close.
      if (d.kind === 'ws' && typeof d.key === 'string' && d.key.length <= 64) {
        if (d.event === 'message' && (typeof d.data === 'string' || Object.prototype.toString.call(d.data) === '[object ArrayBuffer]')) { try { onNet?.({ ws: true, key: d.key, event: 'message', data: d.data }); } catch (_) {} }
        if (d.event === 'close' && Number.isInteger(d.code)) { try { onNet?.({ ws: true, key: d.key, event: 'close', code: d.code, reason: typeof d.reason === 'string' ? d.reason.slice(0, 123) : '', wasClean: d.wasClean === true }); } catch (_) {} }
      }
      if (d.kind === 'update' && (d.available === null || (d.available && typeof d.available === 'object' && typeof d.available.version === 'string'))) {
        try { onUpdate?.(d.available ? Object.freeze({ version: d.available.version.slice(0, 128) }) : null); } catch (_) {}
      }
      return;
    }
    if (d.op === 'service.reply') {
      const wait = requests.get(d.id); if (!wait) return;
      clearTimeout(wait.timer); requests.delete(d.id);
      if (d.error) wait.reject(error(String(d.error.code || 'failed'), String(d.error.message || 'App request failed'))); else wait.resolve(d.value);
      return;
    }
    const reply = (status, extra = {}) => send({ ...extra, op: 'reply', id: d.id, status });
    if (d.op === 'theme') {
      let ok = false; try { ok = applyTheme?.(d.appearance, d.layer) === true; } catch (_) {}
      if (ok) send({ op: 'theme.applied', revision: d.appearance.revision });
      return;
    }
    if (d.op === 'back') {
      if (!back) return reply('refused');
      let did = false; try { did = back() === true; } catch (_) { return reply('refused'); }
      return reply(did ? 'handled' : 'atRoot');
    }
    // Home (wizard-ux issue 1332): WizardApp's first view, every Back step at once; an older WizardApp has none
    if (d.op === 'home') {
      if (!toHome) return reply('refused');
      let did = false; try { did = toHome() === true; } catch (_) { return reply('refused'); }
      return reply(did ? 'handled' : 'atRoot');
    }
    if (d.op === 'field.pin') {
      const el = field();
      if (!el || seals.size >= 4) return reply('refused');
      const id = crypto.randomUUID ? crypto.randomUUID() : 'seal-' + Math.random().toString(36).slice(2);
      let s;
      if (plain(el)) s = { el, value: el.value, start: el.selectionStart, end: el.selectionEnd };
      else {
        // Rich text: the caret (or selection) must sit inside the region; any change to it before the words land
        // (typing, an editor's own update) ends the seal, as the shell does for a same-origin contenteditable.
        const sel = selectionOf(el), range = sel?.rangeCount ? sel.getRangeAt(0) : null;
        if (!range || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return reply('refused');
        s = { el, rich: true, value: el.innerHTML, range: range.cloneRange() };
        if (typeof MutationObserver === 'function') {
          s.observer = new MutationObserver(() => release(id));
          s.observer.observe(el, { subtree: true, childList: true, characterData: true });
        }
      }
      s.changed = () => release(id);
      el.addEventListener('input', s.changed); seals.set(id, s);
      return reply('pinned', { seal: id });
    }
    if (d.op === 'field.release') { release(d.seal); return; }
    if (d.op === 'field.insert') {
      const s = seals.get(d.seal);
      if (!s || editable(s.el) !== s.el || typeof d.text !== 'string' || d.text.length > 100000) { release(d.seal); return reply('stale'); }
      if (s.rich) { const ok = insertRich(s, d.seal, d.text); if (ok) showCaret(s.el); return reply(ok ? 'inserted' : 'stale'); }
      if (s.value !== s.el.value) { release(d.seal); return reply('stale'); }
      release(d.seal);
      let text = d.text;
      const before = s.value.slice(0, s.start).slice(-1), after = s.value.slice(s.end, s.end + 1);
      if (before && !/\s/.test(before) && /^[^\s.,;:!?)]/.test(text)) text = ' ' + text;
      if (after && !/\s/.test(after) && !/[\s(]$/.test(text)) text += ' ';
      s.el.setRangeText(text, s.start, s.end, 'end');
      s.el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: d.text }));
      showCaret(s.el);
      return reply('inserted');
    }
  });
  // The words just landed: show the caret, the shell's one rule (core/composer-input.js, which core/app-client.js
  // loads in every app; wizard-ux#3130).
  function showCaret(el) { try { window.WizComposerInput?.showCaret?.(el); } catch (_) { /* never fails an insert */ } }
  // Dictated words into a sealed rich-text region, the way the shell does it for a same-origin app: through the
  // browser's own editing pipeline (beforeinput + input, so editors and an attached keyboard stay in sync), with a
  // manual insert only as the fallback. Never if the region changed or the sealed caret left it.
  function insertRich(s, id, words) {
    const el = s.el, r = s.range;
    const ok = s.value === el.innerHTML && el.contains(r.startContainer) && el.contains(r.endContainer);
    release(id);
    if (!ok) return false;
    const selection = selectionOf(el);
    if (!selection) return false;
    let t = words, native = false;
    const was = deepActive();
    try {
      // Same neighbour spacing as plain fields; only the caret's own text node counts, so a new line never gains a space.
      const c = r.startContainer, o = r.startOffset, prev = c.nodeType === 3 ? c : c.childNodes[o - 1];
      const before = c.nodeType === 3 ? (o ? c.data[o - 1] : '') : prev?.nodeType === 3 ? prev.data.slice(-1) : '';
      if (before && !/\s/.test(before) && /^[^\s.,;:!?)]/.test(t)) t = ' ' + t;
      if (!el.contains(deepActive())) el.focus({ preventScroll: true });
      selection.removeAllRanges(); selection.addRange(r);
      native = !!document.execCommand('insertText', false, t);
    } catch (_) { native = false; }
    if (was && was !== document.body && !el.contains(was) && was.isConnected) { try { was.focus({ preventScroll: true }); } catch (_) {} }
    if (native) return true; // the browser already fired input; never add a second
    try {
      r.deleteContents();
      const node = document.createTextNode(t); r.insertNode(node); r.setStartAfter(node); r.collapse(true);
      selection.removeAllRanges(); selection.addRange(r);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: words }));
      return true;
    } catch (_) { return false; }
  }
  // Asks the shell for one hold. A reply always comes on the channel that is current when it arrives (the shell drops
  // answers for an old one, and an open request is re-sent with each hello). If the app released the hold meanwhile,
  // the shell's id is let go at once.
  function place(h) {
    h.placing = true;
    const p = send1('update.hold', { reason: h.reason });
    p.then(id => {
      h.placing = false;
      if (typeof id !== 'string') return;
      if ([...holds.values()].includes(h) && !h.shell) h.shell = id;
      else send1('update.release', { id }).catch(() => {});
    }, () => { h.placing = false; });
    return p;
  }
  function send1(method, args, timeout = 15000) {
    if (requests.size + waiters.size >= 32) return Promise.reject(error('busy', 'Too many pending app requests'));
    const id = 'wbs-' + (++serial);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiters.delete(go); requests.delete(id); reject(error('timeout', 'Shared app request timed out')); }, timeout);
      function go() { waiters.delete(go); requests.set(id, { resolve, reject, timer, method, args }); send({ op: 'service.request', id, method, args }); }
      if (channel) go(); else waiters.add(go);
    });
  }
  function hold(args) {
    if (holds.size >= 64) return Promise.reject(error('busy', 'Too many update holds'));
    const key = 'hold-' + (++serial), h = { reason: String(args?.reason || 'Unsaved work').slice(0, 160), shell: null, placing: false };
    holds.set(key, h);
    return place(h).then(() => key, err => { holds.delete(key); throw err; });
  }
  function unhold(args) {
    const h = holds.get(args?.id); if (!h) return Promise.resolve(false);
    holds.delete(args.id);
    if (h.shell) send1('update.release', { id: h.shell }).catch(() => {});
    return Promise.resolve(true);
  }
  window.WizBoundaryClient = Object.freeze({
    // WizardApp hands over its own Back and theme functions; then we ask the shell for a hello on a fresh channel.
    connect({ onBack, onHome, onTheme, onTool: tap, onUpdate: upd, onRefresh: fresh, onShare: shared, onEdge: edge, onCapture: recording, onVoice: voice, onReady: hello, onNet: net, onIdb: idb, keys: listKeys, press } = {}) {
      onNet = typeof net === 'function' ? net : null; onIdb = typeof idb === 'function' ? idb : null;
      appKeys = typeof listKeys === 'function' ? listKeys : null; appPress = typeof press === 'function' ? press : null;
      onCapture = typeof recording === 'function' ? recording : null; onVoice = typeof voice === 'function' ? voice : null; onReady = typeof hello === 'function' ? hello : null;
      back = typeof onBack === 'function' ? onBack : null; toHome = typeof onHome === 'function' ? onHome : null; applyTheme = typeof onTheme === 'function' ? onTheme : null;
      onTool = typeof tap === 'function' ? tap : null;
      onUpdate = typeof upd === 'function' ? upd : null; onRefresh = typeof fresh === 'function' ? fresh : null;
      onShare = typeof shared === 'function' ? shared : null;
      onEdge = typeof edge === 'function' ? edge : null;
      try { parent.postMessage({ type: TYPE, version: VERSION, op: 'boot' }, SHELL); } catch (_) {}
    },
    get ready() { return !!channel; },
    get home() { return home; },
    request(method, args, timeout = 15000) {
      if (!METHODS.includes(method)) return Promise.reject(error('unavailable', 'Not available inside the browser boundary yet'));
      if (method === 'update.hold') return hold(args);
      if (method === 'update.release') return unhold(args);
      // The shell can't read this page's address; relative title-bar links resolve against it (and are still checked).
      if (method === 'titlebar.set' || method === 'share.text' || method === 'link.open' || method === 'media.view') args = { ...(args && typeof args === 'object' ? args : {}), base: String(location.href || '').slice(0, 2048) };
      if (STICKY.includes(method)) sticky.set(method, args);
      if (method === 'net.abort' && args?.key) { stopped.add(String(args.key)); if (stopped.size > 256) stopped.delete(stopped.values().next().value); }
      return send1(method, args, timeout);
    },
  });
})();
