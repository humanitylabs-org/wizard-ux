/* Wizard notifications in the style of the device (wizard-ux#2528, Jan 7 Dec 2026).
 *
 * Desktop and the Mac window: macOS-style cards at the top right, newest on top, at most three. Phone and narrow
 * windows: iOS-style banners sliding down from the top, full width (core/notify.css).
 *
 * WosNotify.show({ id, icon, title, body, actions: [{ label, primary, disabled, run }], progress, ms, onClick, onClose })
 *   → { update(patch), close() }
 *   id        one card per id: showing the same id again replaces it in place (an update's steps never stack up)
 *   icon      a short glyph or a WizBrand icon name
 *   progress  true (indeterminate) or a number from 0 to 1
 *   ms        closes by itself after ms; omitted = stays until closed
 *   run       an action; returning 'keep' leaves the card open
 * WosNotify.close(id), WosNotify.clear()
 * WosNotify.place(el, at, { first, moved }): how the shell's own banners go on the page (below)
 *
 * Behind the switch wizard/mac-style-notifications (core/core-features.json, off by default), read from <html
 * data-tweaks> like every switch: while it is on, the shell's existing notices join the same stack (`place`) and Wizard
 * for Mac's update bar becomes a card (`claimMac`). Off, WosNotify stays loaded but nothing moves, nothing restyles and
 * the Mac app keeps its bar.
 */
(() => {
  'use strict';
  if (window.WosNotify) return;
  const SWITCH = 'wizard/mac-style-notifications';
  const MAX = 3;
  const MAC_ID = 'wizard-for-mac';   // Wizard for Mac's update notice (claimMac below)
  const live = new Map();
  let stack = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const glyph = i => { try { return window.WizBrand?.icon ? window.WizBrand.icon(esc(i)) : esc(i); } catch (_) { return esc(i); } };
  const SWIPE = window.WizCore?.swipeAway || null;
  const timer = () => SWIPE?.timer() || (() => { let t = 0; return { set: (f, ms) => { clearTimeout(t); t = setTimeout(f, ms); }, clear: () => clearTimeout(t), hold() {} }; })();
  const isOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH); } catch (_) { return false; } };

  function host() {
    if (stack?.isConnected) return stack;
    stack = document.createElement('div');
    stack.className = 'wz-notify';
    stack.setAttribute('role', 'region');
    stack.setAttribute('aria-label', 'Notifications');
    (document.getElementById('device') || document.body).appendChild(stack);
    return stack;
  }

  function close(id) {
    const n = live.get(id); if (!n) return;
    live.delete(id); n.timer.clear();
    n.el.classList.add('out');
    setTimeout(() => n.el.remove(), 240);
  }

  function paint(n) {
    const o = n.opts, el = n.el;
    el.setAttribute('role', o.actions?.length ? 'alertdialog' : 'status');
    const busy = o.progress === true, p = typeof o.progress === 'number' ? Math.max(0, Math.min(1, o.progress)) : null;
    el.innerHTML = '<button type="button" class="wz-nx-x" aria-label="Close">×</button>'
      + `<span class="wz-nx-ico" aria-hidden="true">${glyph(o.icon || '✦')}</span>`
      + `<div class="wz-nx-top"><b>${esc(o.title || '')}</b><small>${esc(o.when || 'now')}</small></div>`
      + (o.body ? `<div class="wz-nx-body">${esc(o.body)}</div>` : '')
      + (busy || p !== null
        ? `<div class="wz-nx-meter${busy ? ' busy' : ''}" role="progressbar" aria-label="${esc(o.title || 'Progress')}"${busy ? '' : ` aria-valuenow="${Math.round(p * 100)}" aria-valuemin="0" aria-valuemax="100"`}><i style="width:${busy ? 35 : p * 100}%"></i></div>` : '')
      + (o.actions?.length ? `<div class="wz-nx-acts">${o.actions.map((a, i) => `<button type="button" data-a="${i}"${a.primary ? ' class="p"' : ''}${a.disabled ? ' disabled' : ''}>${esc(a.label)}</button>`).join('')}</div>` : '');
    el.classList.toggle('tap', !!o.onClick);
    if (o.ms) n.timer.set(() => close(n.id), o.ms); else n.timer.clear();
  }

  // One click listener per card (its buttons are redrawn on every update): ×, an action, or the card itself.
  function tap(n, e) {
    const o = n.opts, t = e.target;
    if (t?.closest?.('.wz-nx-x')) { e.stopPropagation?.(); close(n.id); try { o.onClose?.(); } catch (_) {} return; }
    const b = t?.closest?.('[data-a]');
    if (b) {
      e.stopPropagation?.();
      if (b.disabled) return;
      let keep = false;
      try { keep = o.actions?.[+b.dataset.a]?.run?.() === 'keep'; } catch (_) {}
      if (!keep) close(n.id);
      return;
    }
    if (o.onClick) { try { o.onClick(); } catch (_) {} close(n.id); }
  }

  const handle = id => ({
    update: patch => { const n = live.get(id); if (n) { n.opts = { ...n.opts, ...patch }; paint(n); } },
    close: () => close(id),
  });

  function show(opts = {}) {
    const id = String(opts.id || `n${Date.now()}${Math.random().toString(36).slice(2, 6)}`);
    const had = live.get(id);
    if (had) { had.opts = { ...opts }; paint(had); return handle(id); }
    const el = document.createElement('div');
    el.className = 'wz-nx'; el.dataset.id = id;
    const n = { id, el, opts: { ...opts }, timer: timer() };
    el.addEventListener('click', e => tap(n, e));
    // Swipe it away, sideways or up (wizard-ux issue 2596, switch wizard/swipe-away, off by default; the shared gesture
    // in core/swipe-away.js): it only closes, never runs an action or onClose (×); a finger on it pauses its timer.
    SWIPE?.(el, { x: true, y: 'up', enabled: SWIPE.on, onHold: on => n.timer.hold(on), onDismiss: () => close(id) });
    live.set(id, n); paint(n);
    host().prepend(el);
    // At most three cards, docked banners included: the oldest plain notice goes first. One waiting for an answer goes
    // only when WosNotify's own cards alone are over three; docked banners and the Wizard for Mac card never go (they
    // wait for an answer their own code or the app takes; closing them here would lose it).
    for (;;) {
      const older = [...live.keys()].filter(k => k !== id && k !== MAC_ID);
      const plain = older.find(k => !live.get(k).opts.actions?.length);
      if (plain && live.size + dockedShown() > MAX) close(plain);
      else if (older.length && live.size > MAX) close(older[0]);
      else break;
    }
    return handle(id);
  }

  /* ---- The shell's existing notices join the stack (switch on) ----
   * The update banners (.dv-update: WizardOS ready/updating/result #dvOsu in core/os-update-flow.js, "Wizard update
   * ready" #dvWeb in core/web-update.js, the phone app's own update #dvUpdate in device.js) and the Home update pop-up
   * (.osu-pop, core/os-updates.js) keep their code, ids, buttons and click handlers. Each one's own code puts it on the
   * page through WosNotify.place(el, at, { first, moved }) instead of at.append(el): with the switch on it goes into
   * this stack (class wz-nx-dock, drawn as a card by core/notify.css), with it off exactly where its code put it before.
   * Only the code that makes and removes a banner places it, so nothing here ever brings back a banner its code took
   * away (no observer guessing after the fact). Turning the switch moves each one still on the page; `moved` lets its
   * code redo its own placement (the Home pop-up's measured bottom). */
  const placed = new Map();   // a placed notice → { at, first, moved }
  function put(el, h) {
    const on = isOn();
    el.classList.toggle('wz-nx-dock', on);
    if (on) { if (el.parentElement !== host()) stack.prepend(el); }
    else if (el.parentNode !== h.at) { if (h.first) h.at.prepend(el); else h.at.appendChild(el); }
    try { h.moved?.(on); } catch (_) {}
  }
  function place(el, at, { first = false, moved = null } = {}) {
    if (!el || !at) return false;
    for (const k of [...placed.keys()]) if (!k.isConnected && k !== el) placed.delete(k);   // removed by its own code
    const h = { at, first, moved };
    placed.set(el, h); put(el, h);
    return true;
  }
  const docked = el => !!el && el.parentElement === stack && el.classList.contains('wz-nx-dock');
  function dockAll() {
    // Moved only while still on the page: one its own code removed is forgotten, never put back.
    for (const [el, h] of [...placed]) { if (el.isConnected) put(el, h); else placed.delete(el); }
  }
  // The banners shown right now that are in the stack (they wait for an answer: never closed to make room).
  const dockedShown = () => [...placed.keys()].filter(el => el.isConnected && docked(el) && !el.hidden).length;

  /* ---- Wizard for Mac's update bar as a card (try-wizard#335: `updates.notices`) ----
   * Inside Wizard for Mac the page claims the bar's notice; the app then hides its full-width bar and sends the same
   * notice (text, its button, Later) with its status and every `wizard:app-update`. The card's buttons call the bar's
   * own (`updates.action` / `updates.later`, with all the app's guards); its × calls `updates.dismiss`. An app that
   * doesn't know `updates.notices` answers nothing (or no status), and its bar stays. Switched off, the page hands the
   * bar back (`updates.notices {on:false}`). */
  const MAC_ICON = { checking: '⟳', current: '✓', installed: '✓', available: '↓', downloading: '↓', verifying: '↓',
    ready: '↑', 'guest-pending': '↑', installing: '⟳', stopping: '⟳', activating: '⟳', 'guest-activating': '⟳',
    recovering: '⟳', failed: '!', 'host-recovery': '!', busy: '…', manual: '↓' };
  const MAC_BUSY = new Set(['checking', 'installing', 'stopping', 'activating', 'guest-activating', 'recovering']);
  const isMac = () => { try { return window.WizCore?.bridge?.native?.() === 'mac'; } catch (_) { return false; } };
  const call = (m, p = {}) => { try { return Promise.resolve(window.WizCore.bridge.call(m, p)).catch(() => null); } catch (_) { return Promise.resolve(null); } };
  let claimed = false, claiming = false;
  const isStatus = st => !!st && typeof st === 'object' && 'installed' in st;
  function macNotice(st) {
    if (!claimed || !isStatus(st)) return;
    const n = st.notice;
    if (!n || typeof n !== 'object' || typeof n.text !== 'string' || !n.text) { close(MAC_ID); return; }
    const state = String(n.state || '');
    const actions = [];
    if (n.later) actions.push({ label: typeof n.later === 'string' ? n.later : 'Later', disabled: n.laterEnabled === false, run: () => { call('updates.later'); } });
    if (typeof n.button === 'string' && n.button) actions.push({ label: n.button, primary: true, disabled: n.buttonEnabled === false, run: () => { call('updates.action').then(macNotice); return 'keep'; } });
    const progress = typeof st.progress === 'number' ? st.progress : MAC_BUSY.has(state) ? true : undefined;
    show({ id: MAC_ID, icon: MAC_ICON[state] || '↑', title: 'Wizard for Mac', body: n.text, progress, actions, onClose: () => { call('updates.dismiss'); } });
  }
  function claimMac(on) {
    if (!isMac()) return;
    if (!on) {
      if (claimed || claiming) { claimed = false; claiming = false; close(MAC_ID); call('updates.notices', { on: false }); }
      return;
    }
    if (claimed || claiming) return;
    claiming = true;
    call('updates.notices', { on: true }).then(st => {
      if (!claiming) return;   // switched off while asking
      claiming = false;
      if (!isStatus(st)) return;   // an older app: its bar stays
      claimed = true; macNotice(st);
    });
  }
  window.addEventListener?.('wizard:app-update', e => macNotice(e.detail));

  /* ---- The switch ---- */
  let wasOn = false;
  function sync() {
    const on = isOn();
    if (on === wasOn) return;
    wasOn = on;
    dockAll();
    claimMac(on);
  }
  function start() {
    sync();
    try { new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  }
  // clear() leaves the Wizard for Mac card: only the app's own next status (or its ×, which tells the app) closes it.
  window.WosNotify = { show, close, place, clear: () => [...live.keys()].filter(k => k !== MAC_ID).forEach(close), get on() { return isOn(); } };
  // After load: the bridge, the body and the boot's switch list are all there by then.
  if (document.readyState === 'complete') setTimeout(start, 0); else window.addEventListener('load', () => setTimeout(start, 0), { once: true });
})();
