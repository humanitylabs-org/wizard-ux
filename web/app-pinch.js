/* Wizard UX phone shell › pinching a window to fill the screen and the bottom edge in full screen. Moved out of app.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). The phone shell (app.js) calls this
 * once, where the code used to be, with the names it reads, and keeps the names it returns under their old names.
 * Names app.js declares only further down are late-bound: app.js hands them over through bindLate right after it
 * declares them, before anything here can run. Values app.js changes over time (its reassigned lets, like the window list W and the desks) stay in app.js;
 * this code reads and writes them as appVars.<name>, app.js's get/set accessors on the same variables, so every
 * read and write is live. Loaded just before app.js. The body below keeps app.js's indentation so `git log -L` and
 * patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.pinch = function ({ $, appVars, deskOf, device, menuEl, openOverview, setFull, track, winEl }) {
  function closeMenu() { appVars.menuFor = null; menuEl?.classList.remove('open'); }

  /* Pinch a window: spread to fill the screen, pinch in to tile it again. */
  function bindWinPinch(root, fixedId) {
    if (root._wpinch) return; root._wpinch = true;
    let p = null;
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    root.addEventListener('touchstart', e => {
      if (e.touches.length !== 2) return;
      const t0 = e.touches[0].target, el = t0.closest ? t0 : t0.parentElement;
      const id = fixedId || el.closest('.win')?.dataset.win;
      if (!id) { if (el.closest('.desk')) p = { id: null, d0: dist(e.touches[0], e.touches[1]), s: 1 }; return; }
      // A framed app that zooms its own content (maps, photos, PDFs) opts out of the shell's pinch with
      // <meta name="wizard-os-pinch" content="app">; Back and the bottom-edge swipe still leave full screen.
      if (fixedId && pinchClaimed(fixedId)) return;
      p = { id, d0: dist(e.touches[0], e.touches[1]), s: 1 };
    }, { passive: true, capture: true });
    root.addEventListener('touchmove', e => {
      if (!p || e.touches.length !== 2) return;
      // Two fingers on a window belong to the shell: keep a scrolling list from eating the pinch.
      if (e.cancelable) e.preventDefault();
      p.s = dist(e.touches[0], e.touches[1]) / p.d0;
      const we = p.id && winEl(p.id); if (we) we.style.setProperty('--pinch', String(Math.max(.9, Math.min(1.06, 1 + (p.s - 1) * .25))));
    }, { passive: false, capture: true });
    const end = () => {
      if (!p) return; const q = p; p = null;
      if (!q.id) { if (q.s < .75) openOverview(); return; }
      const we = winEl(q.id); if (we) we.style.removeProperty('--pinch');
      const d = appVars.desks[deskOf(q.id)]; if (!d) return;
      if (q.s > 1.25 && !(d.full && d.focus === q.id)) setFull(q.id, true);
      else if (q.s < (device.classList.contains('immersive') ? .72 : .8) && d.full) setFull(q.id, false);
      else if (q.s < .75 && !d.full) openOverview(); // already zoomed out to the desk: one more pinch shows every desk
    };
    root.addEventListener('touchend', e => { if (p && e.touches.length < 2) end(); }, { capture: true });
    root.addEventListener('touchcancel', end, { capture: true });
  }
  bindWinPinch(track);
  function pinchClaimed(id) { try { return winEl(id)?.querySelector('iframe')?.contentDocument?.querySelector('meta[name="wizard-os-pinch"]')?.content === 'app'; } catch (e) { return false; } }

  /* Bottom edge in immersive full screen: swipe up from anywhere along it to leave full screen.
   * The window follows the finger (shrinks a touch), past ~56 px or a quick flick it returns to tiles. */
  const immEdge = document.createElement('div'); immEdge.id = 'immEdge'; immEdge.className = 'imm-edge';
  immEdge.innerHTML = '<i></i>'; immEdge.setAttribute('aria-hidden', 'true'); device.appendChild(immEdge);
  // A click listener makes the strip a real tap target, so the browser's touch adjustment never snaps an
  // edge touch onto the composer just above it.
  immEdge.addEventListener('click', e => e.preventDefault());
  immEdge.addEventListener('touchmove', e => { if (IE && e.cancelable) e.preventDefault(); }, { passive: false });
  let IE = null;
  const immWin = () => { const d = appVars.desks[appVars.idx]; return d && d.full && d.focus ? winEl(d.focus) : null; };
  immEdge.addEventListener('pointerdown', e => {
    if (!device.classList.contains('immersive')) return;
    e.preventDefault(); try { immEdge.setPointerCapture(e.pointerId); } catch (_) {}
    IE = { y: e.clientY, x: e.clientX, t: performance.now(), id: e.pointerId, dy: 0 };
  });
  immEdge.addEventListener('pointermove', e => {
    if (!IE || e.pointerId !== IE.id) return;
    IE.dy = Math.min(0, e.clientY - IE.y);
    const p = Math.min(1, -IE.dy / 160), we = immWin();
    if (we) { we.style.transition = 'none'; we.style.transform = `translateY(${IE.dy * .35}px) scale(${1 - p * .08})`; we.style.borderRadius = `${p * 22}px`; }
    immEdge.classList.toggle('pull', -IE.dy > 12);
  });
  const immEnd = e => {
    if (!IE || e.pointerId !== IE.id) return; const s = IE; IE = null;
    immEdge.classList.remove('pull');
    const we = immWin(); if (we) { we.style.transition = ''; we.style.transform = ''; we.style.borderRadius = ''; }
    const v = s.dy / ((performance.now() - s.t) || 1);
    if (e.type !== 'pointercancel' && (s.dy < -56 || (s.dy < -18 && v < -.45))) { const d = appVars.desks[appVars.idx]; if (d.full && d.focus) setFull(d.focus, false); }
  };
  immEdge.addEventListener('pointerup', immEnd); immEdge.addEventListener('pointercancel', immEnd);
  /* A way out you can see (wizard-ux issue 2300; on for everyone, its switch wizard/full-screen-restyle is gone): a slim
   * capsule at the top with the app's name and an Exit button; after a few seconds it rests as a small glyph chip, and a
   * touch near the top (or on the chip) wakes it. The first entries show a "Swipe up to exit" hint above the bottom handle
   * (app.js syncImmersive sets imm-hint-on). core/phone-sections.css draws both on the phone. Exit leaves exactly like
   * pinch-in, swipe-up and Back (setFull). */
  const immPill = document.createElement('div'); immPill.id = 'immPill'; immPill.className = 'imm-pill'; immPill.dataset.state = 'awake';
  immPill.innerHTML = '<button type="button" class="imm-pill-g" aria-label="Show the full screen controls"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg></button>'
    + '<span class="imm-pill-nm"></span><button type="button" class="imm-pill-x" aria-label="Exit full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg><b>Exit</b></button>';
  const immHint = document.createElement('div'); immHint.id = 'immHint'; immHint.className = 'imm-hint'; immHint.setAttribute('aria-hidden', 'true');
  immHint.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6 11l6-6 6 6"/></svg><span>Swipe up to exit</span>';
  device.append(immPill, immHint);
  let pillT = 0, pillImm = false;
  const PILL_REST_MS = 3500;
  // Keyboard focus on Exit (or the chip) keeps the capsule up and tries again later; a tap's focus does not.
  const kbFocus = () => { try { return !!immPill.querySelector(':focus-visible'); } catch (e) { return immPill.contains(document.activeElement); } };
  const pillRest = () => { clearTimeout(pillT); pillT = setTimeout(() => { if (kbFocus()) pillRest(); else immPill.dataset.state = 'dim'; }, PILL_REST_MS); };
  const pillName = () => {
    const w = immWin(); if (!w) return '';
    if (w.classList.contains('app-chats')) return 'Chats';
    return (w.querySelector('.wbar .wt, .wbar .t')?.textContent || '').trim() || 'Full screen';
  };
  function pillWake() {
    if (!device.classList.contains('immersive')) return;
    immPill.querySelector('.imm-pill-nm').textContent = pillName();
    immPill.dataset.state = 'awake'; pillRest();
  }
  // A press that began on the resting chip only wakes it: the capsule widens under the finger, and the tap must not land
  // on Exit as it grows there (the tester's taps on the chip's right third left full screen).
  let pressDim = false, pressAt = 0;
  immPill.querySelector('.imm-pill-x').addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    const fromChip = pressDim && Date.now() - pressAt < 1500; pressDim = false;
    if (fromChip) return;
    const d = appVars.desks[appVars.idx]; if (d && d.full && d.focus) setFull(d.focus, false);
  });
  immPill.querySelector('.imm-pill-g').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); pillWake(); });
  // A touch in the top band (the capsule's row and a little below it) wakes a resting capsule and keeps an awake one up a
  // while longer; the touch itself goes on.
  device.addEventListener('pointerdown', e => {
    if (!pillImm) return;
    pressDim = immPill.dataset.state === 'dim'; pressAt = Date.now();
    const r = immPill.getBoundingClientRect(); if (e.clientY <= r.bottom + 40) pillWake();
  }, true);
  const pillSync = () => {
    const on = device.classList.contains('immersive');
    if (on === pillImm) return; pillImm = on;
    if (on) pillWake(); else { clearTimeout(pillT); immPill.dataset.state = 'awake'; }
  };
  // The keyboard is up: the bottom edge belongs to the text field, not the shell, in full screen and with the navigation
  // hidden (wizard-ux issue 3348: that handle's strip lay over a draft's last line, + and Send). Checked every 400 ms only
  // then (wizard-ux issue 2331: it ticked 2.5 times a second all day), so a field in an app's frame counts too; a field of
  // the shell counts at once. Leaving one waits for the next check with nothing pressed: a press on Send, which takes the focus, never
  // moves the box from under the finger or the mouse.
  let typingT = 0, pressed = false;
  const typingCheck = () => {
    if (!appVars.immOn && !appVars.zen) return;
    let a = document.activeElement;
    try { if (a && a.tagName === 'IFRAME') a = a.contentDocument?.activeElement; } catch (e) {}
    const on = !!a && (/^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName) || !!a.isContentEditable);
    if (on || !pressed) device.classList.toggle('imm-typing', on);
  };
  const typingSync = () => {
    const on = device.classList.contains('immersive') || device.classList.contains('zen');
    if (on && !typingT) { typingT = setInterval(typingCheck, 400); typingCheck(); }
    else if (!on && typingT) { clearInterval(typingT); typingT = 0; }
  };
  if (typeof MutationObserver === 'function') new MutationObserver(() => { pillSync(); typingSync(); }).observe(device, { attributes: true, attributeFilter: ['class'] });
  else typingT = setInterval(typingCheck, 400);
  document.addEventListener('focusin', e => { if (/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) typingCheck(); });
  for (const t of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(t, () => { pressed = t === 'pointerdown'; }, true);
  typingSync();

  /* ---------------- sheets ---------------- */
  const launcher = $('#launcher'), inboxEl = $('#inbox'), settingsEl = $('#settings');
  return { bindWinPinch, closeMenu, inboxEl, launcher, settingsEl };
};
