/* The iPhone's left-edge back swipe is Wizard's own (wizard-ux issue 3404). Safari and home-screen web apps run their own
 * back swipe over the page's history: they slide in a stored picture of the entry below and keep it over the page for up
 * to 3 s after the finger lifts, until the page's loads settle. Wizard keeps one guard entry there, not one per view, so
 * the picture is blank (or old): Chats and Messages went white for about two seconds. Nothing in the page can lift it.
 * So on iOS a finger that lands on the left edge is kept from Safari (preventDefault on touchstart, the one thing it
 * honours) and a swipe right is one Back step, drawn by the page itself. What preventDefault also takes away is given
 * back here: a tap is a click, an up or down drag scrolls. Text fields, and the few controls that take only the browser's
 * own click (OWN), keep their touches.
 * Runs in the shells and, loaded by app-client.js, in each app's frame. Off everywhere but iOS browsers: the iPhone app
 * (ios/native) and Android have their own Back.
 * API: WizEdgeBack.install({ back, reach }) once per document (reach() = how much of the strip lies over this document,
 * in its own px); reach(frame) = the shell's answer for an app's frame, which can't know it: it may sit mid-screen on an
 * iPad, and Text size zooms it (app-services.js edgeTell sends it); on; follow() = another gesture (thread-swipe-back.js) takes this
 * finger's Back; lately() = a swipe is running or just ended, so a popstate under it is not a second Back. */
(() => {
  'use strict';
  if (window.WizEdgeBack) return;
  const EDGE = 30, SLOP = 10, TAP_MS = 600, LATE_MS = 800;
  const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  // These act only on a trusted click (e.isTrusted), which a given-back tap is not: downloads, sharing, pinning, own views,
  // a player's own buttons. An app marks its own such control data-real-tap.
  const OWN = '.wdl, .wos-share, .wos-sent-bar, .home-pin-backdrop, [data-own-original], [data-own-confirm], [data-own-cancel], audio, video, [data-real-tap]';
  const nav = window.navigator || {}, ua = nav.userAgent || '';
  const ios = (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1))
    && !window.Capacitor && !window.webkit?.messageHandlers?.bridge;
  const now = () => performance.now();
  // The shell's one swipe threshold (swipe-intent.js; an app's sandboxed frame can't import it, a test keeps them equal).
  const commits = (dx, dy, ms) => dy < 50 && dx > dy * 2.5 && (dx > 120 || (dx > 80 && dx / (ms || 1) > .6));
  let g = null, endedAt = -Infinity, glide = 0, pid = null, telling = false, step = null, strip = () => EDGE;

  const claimed = () => !!window.WosSkinHost?.claimedLately?.();
  // The element under the finger that can still scroll the way it pulls.
  function scroller(from, dy) {
    const doc = document.scrollingElement || document.documentElement;
    const room = n => dy < 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0;
    for (let n = from; n && n !== doc && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY) && room(n)) return n;
    }
    return doc;
  }
  function coast(el, v) {
    let last = now();
    const tick = () => {
      const t = now(), dt = Math.min(t - last, 40), was = el.scrollTop; last = t; v *= .998 ** dt;
      el.scrollTop = was - v * dt;
      glide = Math.abs(v) > .03 && (dt < 1 || el.scrollTop !== was) ? requestAnimationFrame(tick) : 0;
    };
    glide = requestAnimationFrame(tick);
  }
  // The browser would cancel the finger for the page here (its swipe or scroll took over): long presses and row swipes end.
  // The touch goes along (its identifier): Chats holds its list still until that finger is gone (chats-select.js).
  function cancel(s, touch) {
    s.cut = true; telling = true;
    try {
      if (s.pid != null) s.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: s.pid, pointerType: 'touch', isPrimary: true }));
      if (touch) { const e = new Event('touchcancel', { bubbles: true }); for (const k of ['touches', 'targetTouches', 'changedTouches']) Object.defineProperty(e, k, { value: k === 'changedTouches' ? [touch] : [] }); s.target.dispatchEvent(e); }
    } finally { telling = false; }
  }
  function start(e) {
    if (glide) { cancelAnimationFrame(glide); glide = 0; }
    g = null;
    const t = e.touches[0], el = e.target;
    if (e.touches.length !== 1 || t.clientX >= strip() || !e.cancelable || el?.nodeType !== 1 || el.closest(FIELD) || el.closest(OWN)) return;
    e.preventDefault();
    // The handle of a view beside a chat (edge-peek.js) is a Back of its own.
    g = { target: el, x: t.clientX, y: t.clientY, at: now(), trail: [[e.timeStamp, t.clientY]], pid, mode: '', near: false, followed: !!el.closest('.bound-grab') };
  }
  function move(e) {
    if (!g || telling) return;
    if (e.touches.length !== 1) { g = null; return; }
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.mode) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) { g.mode = 'scroll'; g.el = scroller(g.target, dy); cancel(g, null); }
      else if (dx > SLOP * 1.6 && dx > Math.abs(dy) * 1.5) {
        if (!g.near) { g.near = true; return; } // one move for a layout's own edge gesture (its drawer) to claim the finger
        if (claimed()) { g = null; return; }
        g.mode = 'back'; if (!g.followed) cancel(g, t);
      } else return;
    }
    if (g.mode === 'scroll') {
      g.el.scrollTop -= t.clientY - g.trail.at(-1)[1];
      g.trail = [...g.trail.filter((p, i, all) => i === all.length - 1 || e.timeStamp - p[0] < 120), [e.timeStamp, t.clientY]]; // the last moves: how fast it lets go
    } else if (!g.followed) e.stopImmediatePropagation();
  }
  function end(e) {
    if (!g || telling) return;
    const s = g, t = e.changedTouches?.[0], ms = now() - s.at; g = null;
    if (s.mode === 'back' && !s.followed) e.stopImmediatePropagation();
    if (e.type === 'touchcancel' || !t) return;
    const dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
    if (s.mode === 'scroll') {
      const from = s.trail[0], last = s.trail.at(-1), v = (last[1] - from[1]) / Math.max(1, last[0] - from[0]);
      if (e.timeStamp - last[0] < 100 && Math.abs(v) > .1) coast(s.el, v);
      return;
    }
    if (s.mode === 'back' || (s.near && !claimed())) {
      if (!commits(dx, dy, ms)) return;
      endedAt = now(); if (!s.followed) step();
      return;
    }
    if (Math.hypot(dx, dy) > SLOP || ms > TAP_MS) return;
    setTimeout(() => { // after the page's own touchend: one that took the tap says so, as for a real click
      if (e.defaultPrevented || !s.target.isConnected) return;
      const typing = document.activeElement; // a tap beside a field puts the keyboard away, as the browser's own tap does
      if (typing?.matches?.(FIELD) && !s.target.closest('button, a, label, summary, [role], [tabindex]')) typing.blur();
      s.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: t.clientX, clientY: t.clientY }));
    }, 0);
  }
  const mute = e => { if (g?.cut && !telling && e.pointerId === g.pid) e.stopImmediatePropagation(); };

  window.WizEdgeBack = Object.freeze({
    on: ios, EDGE,
    install({ back, reach } = {}) {
      if (!ios || step || typeof back !== 'function') return false;
      step = back; if (typeof reach === 'function') strip = reach;
      addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.isPrimary !== false) pid = e.pointerId; }, true);
      for (const type of ['pointermove', 'pointerup']) addEventListener(type, mute, true);
      addEventListener('touchstart', start, { capture: true, passive: false });
      addEventListener('touchmove', move, { capture: true, passive: true });
      for (const type of ['touchend', 'touchcancel']) addEventListener(type, end, { capture: true, passive: true });
      return true;
    },
    reach(frame) {
      const r = frame.getBoundingClientRect(), zoom = parseFloat(getComputedStyle(frame).zoom) || 1;
      return r.width > 0 ? Math.round(Math.min(EDGE, Math.max(0, EDGE - r.left)) / zoom * 10) / 10 : 0;
    },
    follow() { if (g) g.followed = true; return !!g; },
    lately: () => g?.mode === 'back' || now() - endedAt < LATE_MS,
  });
})();
