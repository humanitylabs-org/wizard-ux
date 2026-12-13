/* Wizard UI kit · the one busy state for a button that starts work (wizard-ux#2879; James on wizard-social#17: "We need a
 * standard visual feedback when something is processing.").
 * Use: button.addEventListener('click', () => WzBusy.run(button, () => fetch('api/import', { method: 'POST' }), { label: 'Importing…' }));
 * In the same tap the button is disabled, gets aria-busy="true" (ui.css draws a spinner in its text colour) and shows
 * the short label. Taps while it works are ignored: run() hands back the same promise. When the work ends the button
 * comes back exactly as it was; when it fails it also shows the error message right under the button
 * (.wz-busy-error, role="alert", or opts.error), cleared on the next try. run() resolves to the work's result, or to
 * undefined when it failed (opts.onError(err) is told). The work starts inside the tap, so calls that need a fresh tap
 * still get one. Needs ui.css. No dependencies. */
(() => {
  'use strict';
  const FALLBACK = 'That did not work. Try again.';
  const live = new WeakMap();

  /** The words to show for a failure: the error's message, or a plain fallback. */
  function message(err) {
    const m = err && typeof err === 'object' ? err.message : err;
    const s = typeof m === 'string' ? m.trim() : '';
    return (s || FALLBACK).slice(0, 300);
  }

  function errorSlot(button, opts, make) {
    if (opts.error) return opts.error;
    const next = button.nextElementSibling;
    if (next && next.classList && next.classList.contains('wz-busy-error')) return next;
    if (!make || !button.ownerDocument || !button.parentNode) return null;
    const p = button.ownerDocument.createElement('p');
    p.className = 'wz-busy-error'; p.setAttribute('role', 'alert');
    button.parentNode.insertBefore(p, button.nextSibling);
    return p;
  }

  function start(button, opts) {
    const was = { disabled: button.disabled, ariaDisabled: button.getAttribute('aria-disabled'), minWidth: button.style.minWidth, kids: null };
    const slot = errorSlot(button, opts, false);
    if (slot) { slot.textContent = ''; slot.hidden = true; }
    const w = button.getBoundingClientRect ? button.getBoundingClientRect().width : 0;
    if (w) button.style.minWidth = w + 'px'; // no jump when the label is shorter than the button's own text
    if (opts.label) {
      was.kids = Array.from(button.childNodes);
      const span = button.ownerDocument.createElement('span');
      span.className = 'wz-busy-label'; span.textContent = String(opts.label);
      button.replaceChildren(span);
    }
    button.setAttribute('aria-busy', 'true');
    if ('disabled' in button) button.disabled = true;
    else button.setAttribute('aria-disabled', 'true');
    return was;
  }

  function stop(button, was) {
    if (was.kids) button.replaceChildren(...was.kids);
    button.removeAttribute('aria-busy');
    if ('disabled' in button) button.disabled = was.disabled;
    if (was.ariaDisabled == null) button.removeAttribute('aria-disabled'); else button.setAttribute('aria-disabled', was.ariaDisabled);
    button.style.minWidth = was.minWidth;
  }

  /** Run work(), showing button as busy until it ends. */
  function run(button, work, opts) {
    opts = opts || {};
    if (!button) return Promise.resolve().then(work);
    if (live.has(button)) return live.get(button);
    const was = start(button, opts);
    let pending;
    try { pending = Promise.resolve(work()); } catch (err) { pending = Promise.reject(err); }
    const done = pending.then(value => { stop(button, was); return value; }, err => {
      stop(button, was);
      const slot = errorSlot(button, opts, true);
      if (slot) { slot.textContent = message(err); slot.hidden = false; }
      if (typeof opts.onError === 'function') { try { opts.onError(err); } catch (_) {} }
      return undefined;
    }).finally(() => { live.delete(button); });
    live.set(button, done);
    return done;
  }

  const api = { run, message, isBusy: button => !!button && live.has(button) };
  if (typeof window !== 'undefined') window.WzBusy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
