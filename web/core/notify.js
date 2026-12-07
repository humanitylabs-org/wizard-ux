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
 *
 * Behind the switch wizard/mac-style-notifications (core/core-features.json, off by default), read from <html
 * data-tweaks> like every switch: while it is on, the shell's existing notices join the same stack (`dock`) and Wizard
 * for Mac's update bar becomes a card (`claimMac`). Off, WosNotify stays loaded but nothing moves, nothing restyles and
 * the Mac app keeps its bar.
 */
(() => {
  'use strict';
  if (window.WosNotify) return;
  const SWITCH = 'wizard/mac-style-notifications';
  const MAX = 3;
  const live = new Map();
  let stack = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const glyph = i => { try { return window.WizBrand?.icon ? window.WizBrand.icon(esc(i)) : esc(i); } catch (_) { return esc(i); } };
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
    live.delete(id); clearTimeout(n.timer);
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
    clearTimeout(n.timer);
    if (o.ms) n.timer = setTimeout(() => close(n.id), o.ms);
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
    const n = { id, el, opts: { ...opts }, timer: 0 };
    el.addEventListener('click', e => tap(n, e));
    live.set(id, n); paint(n);
    host().prepend(el);
    // At most three: the oldest plain notice goes first; one waiting for an answer goes only when nothing else can.
    while (live.size > MAX) {
      const older = [...live.keys()].filter(k => k !== id);
      close(older.find(k => !live.get(k).opts.actions?.length) ?? older[0]);
    }
    return handle(id);
  }

  /* ---- The shell's existing notices join the stack (switch on) ----
   * The update banners (.dv-update: WizardOS ready/updating/result #dvOsu, "Wizard update ready" #dvWeb, the phone
   * app's own update #dvUpdate) and the Home update pop-up (.osu-pop) keep their code, ids, buttons and click handlers;
   * while the switch is on, the moment one is put on the page it moves into this stack (class wz-nx-dock) and
   * core/notify.css draws it as a card. Switched off, each goes back where its own code put it. */
  const DOCK = '.dv-update, .osu-pop';
  const home = new WeakMap();   // a docked notice → where its own code put it { parent, next }
  let bodyWatch = null, docked = new Set();
  function dock(el) {
    // isConnected: an observer batch can name a notice its own code already took away again (added and removed in one
    // go, e.g. web-update.js removing #dvWeb when the Home pop-up carries the reload); never bring that one back.
    if (!el?.matches?.(DOCK) || !el.isConnected || el.parentElement === stack) return;
    home.set(el, { parent: el.parentNode, next: el.nextSibling });
    el.classList.add('wz-nx-dock');
    host().prepend(el); docked.add(el);
  }
  function undock(el) {
    el.classList.remove('wz-nx-dock');
    if (el.parentElement !== stack) return;
    const h = home.get(el); home.delete(el);
    if (h?.parent?.isConnected) h.parent.insertBefore(el, h.next?.parentNode === h.parent ? h.next : null); else el.remove();
  }
  function dockAll(on) {
    if (on && !bodyWatch && document.body && typeof MutationObserver === 'function') {
      document.querySelectorAll(DOCK).forEach(dock);
      bodyWatch = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { dock(n); n.querySelectorAll?.(DOCK).forEach(dock); } });
      bodyWatch.observe(document.body, { childList: true, subtree: true });
    } else if (!on && bodyWatch) {
      bodyWatch.disconnect(); bodyWatch = null;
      const was = docked; docked = new Set(); was.forEach(undock);
    }
  }

  /* ---- Wizard for Mac's update bar as a card (try-wizard#335: `updates.notices`) ----
   * Inside Wizard for Mac the page claims the bar's notice; the app then hides its full-width bar and sends the same
   * notice (text, its button, Later) with its status and every `wizard:app-update`. The card's buttons call the bar's
   * own (`updates.action` / `updates.later`, with all the app's guards); its × calls `updates.dismiss`. An app that
   * doesn't know `updates.notices` answers nothing (or no status), and its bar stays. Switched off, the page hands the
   * bar back (`updates.notices {on:false}`). */
  const MAC_ID = 'wizard-for-mac';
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
    dockAll(on);
    claimMac(on);
  }
  function start() {
    sync();
    try { new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  }
  window.WosNotify = { show, close, clear: () => [...live.keys()].forEach(close), get on() { return isOn(); } };
  // After load: the bridge, the body and the boot's switch list are all there by then.
  if (document.readyState === 'complete') setTimeout(start, 0); else window.addEventListener('load', () => setTimeout(start, 0), { once: true });
})();
