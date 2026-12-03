/* Lazy app frames (wizard-ux issue 2099, on for everyone), one policy for both shells: an app window on a desk out of
 * view gets its page only when that desk is first shown; the desk in view and the last desks used on this device load on
 * open. Once loaded an app stays loaded. Each shell keeps only its own adapter (which windows are in view, and putting
 * the frame in): app-windows.js on the phone, desktop/desktop.js. */
'use strict';
(() => {
  const KEEP = 3; // the desk in view and the two used before it
  // A shell's recently used desks, in its own store: read once at boot (they load on open), noted as desks are shown.
  function recent(store) {
    const read = () => { try { const r = store.get('recentDesks', []); return Array.isArray(r) ? r.filter(x => typeof x === 'string').slice(0, KEEP) : []; } catch (_) { return []; } };
    const boot = new Set(read());
    return Object.freeze({
      boot: id => boot.has(id),
      note(id) { const r = read(); if (!id || r[0] === id) return; store.set('recentDesks', [id, ...r.filter(x => x !== id)].slice(0, KEEP)); },
    });
  }
  // Does this window wait? Only when its shell does not want it in view yet.
  const waits = wanted => !wanted;
  window.WosLazyFrames = Object.freeze({ recent, waits });
})();
