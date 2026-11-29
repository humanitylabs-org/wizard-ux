/* Lazy app frames (switch wizard/lazy-desk-frames, off by default; wizard-ux issue 2099), one policy for both shells:
 * with the switch on, an app window on a desk out of view gets its page only when that desk is first shown; the desk in
 * view and the last desks used on this device load on open. Once loaded an app stays loaded. Each shell keeps only its
 * own adapter (which windows are in view, and putting the frame in): app-windows.js on the phone, desktop/desktop.js.
 * With the switch off every app loads at once, as before, and switching it off loads every window still waiting. */
'use strict';
(() => {
  const ID = 'wizard/lazy-desk-frames', KEEP = 3; // the desk in view and the two used before it
  const on = () => { try { return String(document.documentElement.dataset.tweaks || '').split(/\s+/).includes(ID); } catch (_) { return false; } };
  // A shell's recently used desks, in its own store: read once at boot (they load on open), noted as desks are shown.
  function recent(store) {
    const read = () => { try { const r = store.get('recentDesks', []); return Array.isArray(r) ? r.filter(x => typeof x === 'string').slice(0, KEEP) : []; } catch (_) { return []; } };
    const boot = new Set(read());
    return Object.freeze({
      boot: id => boot.has(id),
      note(id) { const r = read(); if (!id || r[0] === id) return; store.set('recentDesks', [id, ...r.filter(x => x !== id)].slice(0, KEEP)); },
    });
  }
  // Does this window wait? Only while the switch is on, and only when its shell does not want it in view yet.
  const waits = wanted => on() && !wanted;
  // Switched off (wos:experience fires once data-tweaks is applied): the shell wakes every window still waiting.
  function whenOff(fn) { try { window.addEventListener('wos:experience', () => { if (!on()) fn(); }); } catch (_) {} }
  window.WosLazyFrames = Object.freeze({ ID, on, recent, waits, whenOff });
})();
