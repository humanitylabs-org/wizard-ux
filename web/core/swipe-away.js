/* WizardOS · swipe a pop-up away (wizard-ux issue 2596; the gesture is the Downloads banner's and sheet's from issue 1343,
 * lifted out of core/downloads.js so every transient pop-up uses one implementation).
 *
 * James, 8 Dec 2026: "Any of these modal pop-ups, I feel like the user should be able to swipe them out of the way.
 * Don't force the user to wait for something that is annoying to them."
 *
 *   WizCore.swipeAway(el, opts) → wasDrag()   a pop-up follows a press that moves past the 8 px tap slop, on the frame
 *     of the move; on release a long drag (> 90 px) or a fast flick (> 30 px at > 0.6 px/ms) flies it out and calls
 *     onDismiss, anything shorter springs back. A drag is never also a tap (wasDrag() is true once for the click that
 *     ends a drag; with eatClick the helper swallows that click itself). Only real presses count (isTrusted).
 *     opts.x        sideways allowed (default true)
 *     opts.y        'up' | 'down' | 'none' | 'edge' (default 'up'): 'edge' is up for a pop-up in the top half of the
 *                   screen, down for one in the bottom half on the desktop, and never down on the phone (the dock)
 *     opts.enabled  () → bool, read at each press (the switch, the shell); off = the press is left alone entirely
 *     opts.onDismiss() hide it: only hides, never the pop-up's action, its × or a cancel
 *     opts.onPress(e) every press, on or off (Downloads stops its banner timer on any press, as before)
 *     opts.onHold(on) a finger is on it (true) / lifted without dismissing (false): pause its auto-hide timer
 *     opts.prop     'translate' (default: composes with the pop-up's own transform) or 'transform'
 *     opts.dragClass a class while dragging (its CSS turns transitions off); without one the helper eases inline
 *     opts.eatClick swallow the click that ends a drag (default true)
 *   WizCore.swipeAway.pull(el, opts) → wasPull()   a bottom sheet's pull down (Downloads; the shell's own sheets use
 *     app.js sheetDrag): opts.panel, opts.scrim, opts.handle(target), opts.enabled, opts.onDismiss, opts.onPress(e), opts.dragClass
 *   WizCore.swipeAway.timer() → { set(fn, ms), clear(), hold(on) }   an auto-hide timer a finger pauses; the release
 *     resumes it with what was left (at least 1.2 s, so it never vanishes under a lifting finger)
 *   WizCore.swipeAway.on()   the switch wizard/swipe-away (off by default) is on
 */
(() => {
  'use strict';
  window.WizCore = window.WizCore || {};
  if (window.WizCore.swipeAway) return;
  const SWITCH = 'wizard/swipe-away', SLOP = 8, MIN_LEFT = 1200;
  const trusted = e => !!e && e.isTrusted === true;   // a real press; a script's dispatchEvent() is false
  const clock = () => { try { return performance.now(); } catch (_) { return Date.now(); } };
  const flung = (d, ms) => d > 90 || (d > 30 && d / (ms || 1) > 0.6);
  const on = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH); } catch (_) { return false; } };
  const desktop = () => { try { return document.documentElement.dataset.shell === 'desktop'; } catch (_) { return false; } };
  const ok = f => { try { return f(); } catch (_) { return false; } };

  function swipeAway(el, { x = true, y = 'up', enabled = () => true, onDismiss = null, onHold = null, onPress = null, prop = 'translate', dragClass = '', eatClick = true } = {}) {
    if (!el || typeof el.addEventListener !== 'function') return () => false;
    let g = null, dragged = false, settle = 0;
    const ease = !dragClass;
    const put = (dx, dy) => {
      if (prop === 'transform') el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
      else el.style.translate = dx || dy ? `${dx}px ${dy}px` : '';
    };
    const paint = (dx, dy) => {
      put(dx, dy);
      const far = Math.max(Math.abs(dx) / Math.max(1, el.offsetWidth || 320), Math.abs(dy) / 120);
      el.style.opacity = dx || dy ? String(Math.max(0.4, 1 - far * 0.5)) : '';
    };
    // Which way it may go up or down, decided once per press from where the pop-up sits.
    const vert = () => {
      if (y !== 'edge') return y;
      let mid = 0; try { const r = el.getBoundingClientRect(); mid = r.top + r.height / 2; } catch (_) {}
      if (mid < (window.innerHeight || 800) / 2) return 'up';
      return desktop() ? 'down' : 'none';
    };
    el.addEventListener('pointerdown', e => {
      dragged = false;
      try { onPress?.(e); } catch (_) {}
      if (!ok(enabled) || !trusted(e) || (e.button || 0) !== 0) { g = null; return; }
      clearTimeout(settle);
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: clock(), on: false, dx: 0, dy: 0, v: vert() };
      // A release anywhere ends the press, also one outside the pop-up before the drag captured the pointer (a mouse
      // that slid off it): otherwise its paused timer would never resume.
      try { window.addEventListener('pointerup', end, true); window.addEventListener('pointercancel', end, true); } catch (_) {}
      try { onHold?.(true); } catch (_) {}
    });
    el.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.on) {
        if (Math.hypot(dx, dy) < SLOP) return;
        g.on = true; if (dragClass) el.classList.add(dragClass);
        if (ease) el.style.transition = 'none';
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
      }
      g.dx = x ? dx : 0;
      g.dy = g.v === 'up' ? Math.min(0, dy) : g.v === 'down' ? Math.max(0, dy) : 0;
      paint(g.dx, g.dy);                                   // on the frame of the move: it is under the finger
    });
    function end(e) {
      if (!g || (e && e.pointerId !== g.id)) return;
      try { window.removeEventListener('pointerup', end, true); window.removeEventListener('pointercancel', end, true); } catch (_) {}
      const was = g; g = null;
      if (!was.on) { try { onHold?.(false); } catch (_) {} return; }   // a tap: its buttons get the click as always
      dragged = true; if (dragClass) el.classList.remove(dragClass);
      if (ease) el.style.transition = 'translate 180ms ease, transform 180ms ease, opacity 150ms ease';
      const side = Math.abs(was.dx) >= Math.abs(was.dy), dist = side ? Math.abs(was.dx) : Math.abs(was.dy);
      if (e?.type !== 'pointercancel' && dist > 0 && flung(dist, clock() - was.t)) {
        const w = Math.max(window.innerWidth || 0, 400);
        if (side) put(was.dx < 0 ? -w : w, was.dy); else put(was.dx, was.dy + (was.dy < 0 ? -160 : 160));
        el.style.opacity = '0';
        try { onDismiss?.(); } catch (_) {}
        // A pop-up that stays in the page (the shell toast) comes back clean next time.
        if (ease) settle = setTimeout(() => { put(0, 0); el.style.opacity = ''; el.style.transition = ''; }, 260);
      } else {
        paint(0, 0);                                       // springs back (eased)
        if (ease) settle = setTimeout(() => { el.style.transition = ''; }, 200);
        try { onHold?.(false); } catch (_) {}
      }
      if (eatClick) setTimeout(() => { dragged = false; }, 400);
    }
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    const wasDrag = () => { const d = dragged; dragged = false; return d; };
    if (eatClick) el.addEventListener('click', e => { if (wasDrag()) { e.stopImmediatePropagation(); e.stopPropagation(); e.preventDefault(); } }, true);
    return wasDrag;
  }

  // A bottom sheet's pull down: the panel follows a pull from its handle, or from its list while the list is at its
  // top; a long pull or a flick closes it, anything shorter springs back. Touch events on the panel (a pull at the
  // list's top must stop the list's own empty scroll); the mouse drags the handle.
  function pull(el, { panel = null, scrim = null, handle = () => false, enabled = () => true, onDismiss = null, onPress = null, dragClass = '' } = {}) {
    let g = null, pulled = false;
    if (!el || !panel) return () => false;
    el.addEventListener('pointerdown', e => { pulled = false; try { onPress?.(e); } catch (_) {} });   // every new press starts clean (also on the scrim)
    const begin = (px, py, fromHandle) => { pulled = false; g = ok(enabled) ? { x: px, y: py, t: clock(), on: false, dy: 0, fromHandle } : null; };
    const move = (px, py) => {
      if (!g) return false;
      const dx = px - g.x, dy = py - g.y;
      if (!g.on) {
        if (Math.hypot(dx, dy) < SLOP) return false;
        // Only a pull DOWN, and from the list only while it is scrolled to its top: otherwise the list just scrolls.
        if (dy <= 0 || Math.abs(dx) > dy || (!g.fromHandle && panel.scrollTop > 0)) { g = null; return false; }
        g.on = true; if (dragClass) el.classList.add(dragClass);
      }
      g.dy = Math.max(0, dy);
      panel.style.transform = g.dy ? `translateY(${g.dy}px)` : '';
      if (scrim) scrim.style.opacity = g.dy ? String(Math.max(0, 1 - g.dy / Math.max(1, panel.offsetHeight || 400))) : '';
      return true;
    };
    const end = cancelled => {
      const was = g; g = null;
      if (!was || !was.on) return;
      pulled = true; if (dragClass) el.classList.remove(dragClass);
      if (!cancelled && flung(was.dy, clock() - was.t)) {
        panel.style.transform = 'translateY(100%)'; if (scrim) scrim.style.opacity = '0';
        try { onDismiss?.(); } catch (_) {}
      } else { panel.style.transform = ''; if (scrim) scrim.style.opacity = ''; }
    };
    panel.addEventListener('touchstart', e => { const t = e.touches?.[0]; if (!t || e.touches.length > 1) { g = null; return; } begin(t.clientX, t.clientY, !!handle(e.target)); }, { passive: true });
    panel.addEventListener('touchmove', e => { const t = e.touches?.[0]; if (t && move(t.clientX, t.clientY) && e.cancelable) e.preventDefault(); }, { passive: false });
    panel.addEventListener('touchend', () => end(false)); panel.addEventListener('touchcancel', () => end(true));
    let mouse = null;
    panel.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || !trusted(e) || !handle(e.target)) return;
      mouse = e.pointerId; begin(e.clientX, e.clientY, true);
      try { panel.setPointerCapture(e.pointerId); } catch (_) {}
    });
    panel.addEventListener('pointermove', e => { if (e.pointerId === mouse) move(e.clientX, e.clientY); });
    const up = e => { if (e.pointerId !== mouse) return; mouse = null; end(e.type === 'pointercancel'); };
    panel.addEventListener('pointerup', up); panel.addEventListener('pointercancel', up);
    return () => { const d = pulled; pulled = false; return d; };
  }

  function timer() {
    let t = 0, fn = null, endAt = 0, left = 0, held = false;
    const fire = () => { const f = fn; t = 0; fn = null; held = false; f?.(); };
    return {
      set(f, ms) { clearTimeout(t); fn = f; held = false; endAt = clock() + ms; t = setTimeout(fire, ms); },
      clear() { clearTimeout(t); t = 0; fn = null; held = false; },
      hold(down) {
        if (!fn) return;
        if (down) { if (held) return; held = true; clearTimeout(t); t = 0; left = endAt - clock(); return; }
        if (!held) return;
        held = false; const ms = Math.max(left, MIN_LEFT); endAt = clock() + ms; t = setTimeout(fire, ms);
      },
    };
  }

  swipeAway.pull = pull; swipeAway.timer = timer; swipeAway.on = on; swipeAway.SWITCH = SWITCH;
  window.WizCore.swipeAway = Object.freeze(swipeAway);
})();
