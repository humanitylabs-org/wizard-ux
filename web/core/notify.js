/* Wizard notifications in the style of the device (Jan, 7 Dec 2026).
 *
 * Desktop and the Mac window: macOS-style banners, top right, newest on top, at most three; a quick confirmation
 * (the shell's toast: "Copied", "Saved ✓", Undo) is the same material as a compact pill there.
 * Phone and narrow windows: iOS-style banners sliding down from the top, full width.
 *
 * WosNotify.show({ id, icon, title, body, actions: [{ label, primary, run }], progress, ms }) → { update(patch), close() }
 *   id        one notification per id: showing the same id again replaces it in place (an update's steps)
 *   icon      a short glyph or WizBrand icon name
 *   progress  true (indeterminate) or 0..1
 *   ms        closes by itself after ms; omitted = stays until closed (anything with actions)
 * WosNotify.close(id), WosNotify.clear()
 * The shell's update banners (.dv-update) and the Home update pop-up (.osu-pop) are moved into the same stack as they
 * appear (below), so every notice on screen is in one place with one look.
 * Native callers (Wizard for Mac's updater) use the same entry point through the trusted page.
 */
(() => {
  'use strict';
  if (window.WosNotify) return;
  const MAX = 3;
  const live = new Map();
  let stack = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = i => { try { return window.WizBrand?.icon ? window.WizBrand.icon(esc(i)) : esc(i); } catch (_) { return esc(i); } };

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
    const p = o.progress === true ? null : typeof o.progress === 'number' ? Math.max(0, Math.min(1, o.progress)) : undefined;
    el.innerHTML = `<button type="button" class="wz-nx-x" aria-label="Close">×</button>`
      + `<span class="wz-nx-ico" aria-hidden="true">${icon(o.icon || '✦')}</span>`
      + `<div class="wz-nx-top"><b>${esc(o.title || '')}</b><small>${esc(o.when || 'now')}</small></div>`
      + (o.body ? `<div class="wz-nx-body">${esc(o.body)}</div>` : '')
      + (o.progress !== undefined && o.progress !== false
        ? `<div class="wz-nx-meter${p === null ? ' busy' : ''}" role="progressbar" aria-label="${esc(o.title || 'Progress')}"${p === null ? '' : ` aria-valuenow="${Math.round(p * 100)}" aria-valuemin="0" aria-valuemax="100"`}><i style="width:${p === null ? 35 : p * 100}%"></i></div>` : '')
      + (o.actions?.length ? `<div class="wz-nx-acts">${o.actions.map((a, i) => `<button type="button" data-a="${i}" class="${a.primary ? 'p' : ''}"${a.disabled ? ' disabled' : ''}>${esc(a.label)}</button>`).join('')}</div>` : '');
    el.querySelector('.wz-nx-x').onclick = e => { e.stopPropagation(); close(n.id); o.onClose?.(); };
    el.querySelectorAll('[data-a]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const a = o.actions[+b.dataset.a];
      let keep = false;
      try { keep = a.run?.() === 'keep'; } catch (_) {}
      if (!keep) close(n.id);
    });
    el.onclick = () => { if (o.onClick) { o.onClick(); close(n.id); } };
    el.classList.toggle('tap', !!o.onClick);
    clearTimeout(n.timer);
    if (o.ms) n.timer = setTimeout(() => close(n.id), o.ms);
  }

  function show(opts) {
    const id = String(opts.id || `n${Date.now()}${Math.random().toString(36).slice(2, 6)}`);
    const had = live.get(id);
    if (had) { had.opts = { ...opts }; paint(had); return handle(id); }
    const el = document.createElement('div');
    el.className = 'wz-nx'; el.dataset.id = id;
    el.setAttribute('role', opts.actions?.length ? 'alertdialog' : 'status');
    const n = { id, el, opts: { ...opts }, timer: 0 };
    live.set(id, n); paint(n);
    host().prepend(el);
    [...live.keys()].slice(0, -MAX).forEach(old => { if (!live.get(old)?.opts.actions?.length) close(old); });
    while (live.size > MAX) close([...live.keys()][0]);
    return handle(id);
  }
  const handle = id => ({
    update: patch => { const n = live.get(id); if (n) { n.opts = { ...n.opts, ...patch }; paint(n); } },
    close: () => close(id),
  });

  window.WosNotify = { show, close, clear: () => [...live.keys()].forEach(close) };

  /* ---- The shell's existing banners join the stack ----
   * The update banners (.dv-update: WizardOS ready/updating/result #dvOsu, "Wizard update ready" #dvWeb, the phone
   * app's own update #dvUpdate) and the Home update pop-up (.osu-pop) keep their code, ids, buttons and behaviour; the
   * moment one is put on the page it moves into this stack, so they all look and stack like notifications. */
  const DOCK = '.dv-update, .osu-pop';
  function dock(el) {
    if (!el?.matches?.(DOCK) || el.parentElement === stack) return;
    el.classList.add('wz-nx-dock');
    host().prepend(el);
  }
  function watch() {
    document.querySelectorAll(DOCK).forEach(dock);
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { dock(n); n.querySelectorAll?.(DOCK).forEach(dock); } })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch, { once: true });

  /* ---- Wizard for Mac's update bar as a notification (try-wizard: `updates.notices`) ----
   * Inside Wizard for Mac the page claims the bar's notice; the app then hides its full-width bar and sends the same
   * notice (text, its button, Later) with every `wizard:app-update`. The notification's buttons call the bar's own
   * (`updates.action` / `updates.later`, with all the app's guards); its × is Later or a plain dismiss. An app that
   * doesn't know `updates.notices` answers nothing, and its bar stays. */
  const MAC_ID = 'wizard-for-mac';
  const ICON = { checking: '⟳', current: '✓', installed: '✓', available: '↓', downloading: '↓', verifying: '↓',
    ready: '↑', 'guest-pending': '↑', installing: '⟳', stopping: '⟳', activating: '⟳', 'guest-activating': '⟳',
    recovering: '⟳', failed: '!', 'host-recovery': '!', busy: '…', manual: '↓' };
  const PROGRESS = new Set(['checking', 'installing', 'stopping', 'activating', 'guest-activating', 'recovering']);
  const isMac = () => { try { const b = window.WizCore?.bridge; return typeof b?.native === 'function' ? b.native() === 'mac' : !!window.webkit?.messageHandlers?.wizardNative; } catch (_) { return false; } };
  const call = (m, p = {}) => { try { return Promise.resolve(window.WizCore?.bridge?.call?.(m, p)).catch(() => null); } catch (_) { return Promise.resolve(null); } };
  let claimed = false;
  function macNotice(st) {
    if (!claimed || !st || typeof st !== 'object' || !st.installed) return;
    const n = st.notice;
    if (!n || typeof n !== 'object' || typeof n.text !== 'string') { close(MAC_ID); return; }
    const state = String(n.state || '');
    const actions = [];
    if (n.later) actions.push({ label: 'Later', disabled: n.laterEnabled === false, run: () => { call('updates.later'); } });
    if (typeof n.button === 'string' && n.button) actions.push({ label: n.button, primary: true, disabled: !n.buttonEnabled, run: () => { call('updates.action').then(macNotice); return 'keep'; } });
    const p = typeof st.progress === 'number' ? st.progress : PROGRESS.has(state) ? true : undefined;
    show({ id: MAC_ID, icon: ICON[state] || '↑', title: 'Wizard for Mac', body: n.text, progress: p, actions,
      onClose: () => { call('updates.dismiss'); } });
  }
  function claimMac() {
    if (!isMac()) return;
    call('updates.notices', { on: true }).then(st => {
      if (!st || typeof st !== 'object' || !st.installed) return;   // an older app: its bar stays
      claimed = true; macNotice(st);
    });
  }
  window.addEventListener?.('wizard:app-update', e => macNotice(e.detail));
  if (document.readyState === 'complete') setTimeout(claimMac, 0); else window.addEventListener('load', () => setTimeout(claimMac, 0), { once: true });
})();
