/* The chats at once on a reload (wizard-ux#3459; James, 2 Jan 2027: "reloading Wizard shows only the blank nebula
 * background for several seconds, then the orb alone"). A reload has to load and start the whole shell before it can
 * draw the list, so the phone keeps the last list it drew and index.html shows that first, with the bottom bar and the
 * orb, in the very first paint; the shell starts behind it and takes its place in one step.
 *
 * What is kept: the AI Chats list in front (its rows a good half screen past the bottom, for a first swipe) and the bottom bar, as drawn.
 * Only chats that are already in the stored list (live.js writeSnap) keep their row, so a private agent's chats are
 * never written; no list in front (Home, an open chat, an app): the bar and the orb only. On this device only.
 * It is a picture: nothing in it acts. A tap on a chat in it opens that chat as soon as the shell is up.
 *   WizBootPicture.save(ids)   keep what is on screen now; ids: a Set of the chats allowed in it, null: keep nothing
 *   WizBootPicture.shown / short / take(url)   for the shell's own start, below
 *   WizBootPicture.done()      the shell drew itself (app.js): take the picture away in the next frame */
(() => {
  'use strict';
  const KEY = 'wos.boot-picture.v1', ORB = 'wos.boot-orb.v1', MAX = 250e3, root = document.documentElement;
  let device = null;
  const phone = () => root.dataset.shell === 'phone' && !window.WizHomeScreenPolicy?.mode;
  const read = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  // The desk the shell will open on (app.js reads the same two).
  const place = () => `${read('wos.idxDesk')}|${read('wos.idx4')}`;
  let shown = null, tapped = '', top = 0, short = false, orb = null, count = 0; const reads = new Map();

  function show() {
    if (!phone() || location.search || location.hash) return; // a link opens something else
    let p; try { p = JSON.parse(read(KEY)); } catch (_) { return; }
    if (!p || p.v !== 1 || p.w !== innerWidth || typeof p.dock !== 'string') return;
    const box = document.createElement('template');
    box.innerHTML = (p.place === place() && p.h === innerHeight ? p.desks || '' : '') + p.dock;
    for (const el of box.content.querySelectorAll('script,iframe,object,embed,link,style,base,form')) el.remove();
    for (const el of box.content.querySelectorAll('*')) for (const a of el.getAttributeNames()) if (/^on/i.test(a) || /^\s*javascript:/i.test(el.getAttribute(a))) el.removeAttribute(a);
    // What the look's own scripts set on the page a moment later, so the picture is not drawn without it.
    for (const [k, v] of Object.entries(p.root || {})) if (/^data-(?:skin|skin-frame|tweaks|text-size|look)$/.test(k) && !root.hasAttribute(k)) root.setAttribute(k, v);
    for (const [k, v] of p.vars || []) if (/^--[\w-]+$/.test(k) && !root.style.getPropertyValue(k)) root.style.setProperty(k, v);
    // (the icon on the orb is styled by its id: the shell finds its own, still empty, where it would make it: app-desks.js)
    if (box.content.querySelector('#orbApp') && !document.getElementById('orbApp')) { const own = document.createElement('span'); own.id = 'orbApp'; own.className = 'orb-app'; own.hidden = true; document.getElementById('orbWrap')?.append(own); }
    // The shell finds its own parts by id: one it has yet to make (the bar's tiles) must not be found in here.
    for (const el of box.content.querySelectorAll('[id]')) if (!document.getElementById(el.id)) el.removeAttribute('id');
    // The orb: its own last resting frame (orb.js). Without one for this skin and width its place stays empty and the live orb
    // starts right away; a phone that draws no live orb shows the shell's usual picture, as it did.
    const at = box.content.querySelector('.orb-kept'), kept = at && readOrb();
    if (kept) { at.setAttribute('src', kept.src); orb = kept; } else at?.remove();
    for (const el of box.content.querySelectorAll('.orb-fallback')) el.setAttribute('src', window.WizFileVersions?.add('orb-still.png') || 'orb-still.png');
    shown = [...box.content.children];
    for (const el of shown) { el.dataset.bootPicture = ''; el.setAttribute('aria-hidden', 'true'); }
    device.classList.add('boot-picture', 'boot-drawn'); device.append(...shown);
    count = p.place === place() && +p.count || 0;
    const sc = shown[0].querySelector('.ch-scroll'); top = p.top || 0; if (sc && top) sc.scrollTop = top;
    if (!top && shown[0].querySelector('.ch-list')) {
      short = true; let due = 0;
      const on = { pointerdown: () => soon(), keydown: () => soon(), wheel: () => soon(), scroll: e => { if (e.target?.scrollTop > 0) grow(); } };
      const grow = () => { if (!short) return; clearTimeout(due); short = false; for (const t in on) removeEventListener(t, on[t], true); dispatchEvent(new Event('wos:list-whole')); };
      const soon = () => { due ||= setTimeout(grow, 250); }; // (a tap's own work first)
      for (const t in on) addEventListener(t, on[t], true);
    }
    device.addEventListener('click', tap, true);
    // Read by every start, one after the other, once all scripts have run (core/experience.js): asked for now.
    // A read that hangs ends after 6 s, as experience.js's own: it then asks again itself.
    for (const f of ['tweaks/catalog.json', 'core/core-features.json', 'core/slots.json']) {
      const url = window.WizFileVersions?.add(f) || f, p = fetch(url, { cache: /[?&]v=/.test(url) ? 'default' : 'no-cache', signal: AbortSignal.timeout(6000) }).then(r => { if (!r.ok) throw new Error('not read'); return r.json(); });
      p.catch(() => {}); reads.set(url, p);
    }
    for (const t of ['touchstart', 'touchend', 'touchcancel']) addEventListener(t, finger, { capture: true, passive: true });
    device.addEventListener('scroll', finger, true);
    addEventListener('load', () => setTimeout(clear, 1000)); // a shell that never said done()
  }
  function readOrb() {
    try { const o = JSON.parse(read(ORB)); return o.w === innerWidth && Number.isFinite(o.t) && typeof o.look === 'string' && o.skin === (root.dataset.skin || '') && /^data:image\/png;base64,[\w+/=]+$/.test(o.src) ? o : null; } catch (_) { return null; }
  }
  function keepOrb({ src, t, look }) {
    if (!phone() || src.length > MAX) return;
    try { localStorage.setItem(ORB, JSON.stringify({ src, t, look, w: innerWidth, skin: root.dataset.skin || '' })); } catch (_) {}
  }
  /* A swipe on the picture scrolls it. The picture then stays until the finger is off and the list has come to rest (3 s at
   * most), and the shell's own list goes on from the same place. */
  let down = false, swiped = false, scrolledAt = -1e9, heldSince = 0;
  function finger(e) {
    if (e.type === 'touchstart') down = true;
    else if (e.type !== 'scroll') down = e.touches?.length > 0;
    else if (shown?.[0].contains(e.target) && (down || swiped)) { swiped = true; scrolledAt = performance.now(); }
  }
  function moving() {
    if (!down && performance.now() - scrolledAt > 120) return false;
    heldSince ||= performance.now();
    return performance.now() - heldSince < 3000;
  }
  function tap(e) {
    if (!shown?.some(el => el.contains(e.target))) return;
    e.preventDefault(); e.stopPropagation(); tapped = e.target.closest('[data-chopen]')?.dataset.chopen || '';
  }
  function clear() {
    if (!shown) return;
    if (moving()) { requestAnimationFrame(clear); return; }
    const at = swiped ? shown[0].querySelector('.ch-scroll')?.scrollTop : null;
    for (const el of shown) el.remove();
    shown = null; device.classList.remove('boot-picture'); setTimeout(() => device.classList.remove('boot-drawn'), 4000); device.removeEventListener('click', tap, true); device.removeEventListener('scroll', finger, true);
    for (const t of ['touchstart', 'touchend', 'touchcancel']) removeEventListener(t, finger, true);
    const list = at === null ? null : inFront().sc; if (list) list.scrollTop = at;
    const row = tapped ? [...document.querySelectorAll('#desks [data-chopen]')].find(r => r.dataset.chopen === tapped) : null; tapped = '';
    row?.click();
  }
  const done = () => { if (shown) requestAnimationFrame(clear); };

  /* ---- keeping it ---- */
  const inFront = () => {
    const win = [...document.querySelectorAll('#desks:not([data-boot-picture]) .win.app-chats.solo')].find(w => { const b = w.getBoundingClientRect(); return b.width && b.left > -1 && b.right < innerWidth + 1; });
    const list = win?.querySelector('.chats > .ch-list'); return { win, list, sc: list?.querySelector(':scope > .ch-scroll') };
  };
  // Where the owner is, as far as the picture shows it: the desk, and how far the list is scrolled (-1: no list in front).
  let kept = '';
  const spot = () => `${place()}|${Math.round(inFront().sc?.scrollTop ?? -1)}`;
  function listPicture(ids) {
    const { win, list, sc } = inFront();
    // A sheet, a search or a selection in progress is not what a reload opens on.
    if (!sc || list.querySelector('input,textarea,.ch-sheet') || document.querySelector('#device > .sheet.open')) return null;
    const bottom = sc.getBoundingClientRect().bottom, desk = win.closest('.desk'), main = document.getElementById('desks');
    const rows = [...sc.querySelectorAll('.ch-row-wrap')], keep = new Set();
    rows.forEach((r, i) => { const id = r.querySelector('[data-chopen]')?.dataset.chopen; if (ids.has(id) && r.getBoundingClientRect().top < bottom + 600) keep.add(i); });
    if (!keep.size) return null;
    const copy = desk.cloneNode(true), el = copy.querySelector('.ch-list'), body = el.querySelector(':scope > .ch-scroll');
    [...body.querySelectorAll('.ch-row-wrap')].forEach((r, i) => { if (!keep.has(i)) r.remove(); });
    for (const r of body.querySelectorAll('[data-chopen]')) if (!ids.has(r.dataset.chopen)) r.remove();
    for (const x of copy.querySelectorAll('.glance > *,.ch-sync,img[src^="blob:"]')) x.remove();
    // Said as the stored list itself says it (core/chats-listpaint.js): this is the last list, the latest is on its way.
    const now = document.createElement('div'); now.className = 'ch-sync'; now.innerHTML = '<i class="ch-spin" aria-hidden="true"></i><span>Updating…</span>';
    el.querySelector(':scope > .ch-ptr')?.before(now);
    const outer = main.cloneNode(false), track = document.getElementById('track').cloneNode(false);
    track.style.transform = 'none'; copy.style.order = '0'; track.append(copy); outer.append(track);
    return { html: outer.outerHTML, count: +list.querySelector('.ch-tbar-n')?.textContent || 0, top: Math.round(sc.scrollTop) };
  }
  function dockPicture() {
    const d = document.getElementById('dock').cloneNode(true), fallback = d.querySelector('#orbFallback');
    d.querySelector('.orb-kept')?.remove();
    const still = document.createElement('img'); still.className = 'orb orb-kept'; still.alt = ''; // (its src comes with show(): set here it would be fetched)
    if (fallback && !fallback.hidden) d.querySelector('#orb')?.remove(); else { d.querySelector('#orb')?.replaceWith(still); fallback?.remove(); }
    return d.outerHTML;
  }
  function save(ids) {
    try {
      if (!ids) { localStorage.removeItem(KEY); return; }
      if (!device || shown || !phone() || !innerWidth || device.dataset.voice && device.dataset.voice !== 'idle') return;
      const list = listPicture(ids), style = root.style, looks = {};
      for (const a of root.attributes) if (a.name.startsWith('data-')) looks[a.name] = a.value;
      const text = JSON.stringify({ v: 1, w: innerWidth, h: innerHeight, place: place(), desks: list?.html || '', top: list?.top || 0, count: list?.count || 0, dock: dockPicture(), root: looks,
        vars: [...style].filter(k => k.startsWith('--')).map(k => [k, style.getPropertyValue(k)]) });
      kept = spot();
      if (text.length < MAX) localStorage.setItem(KEY, text); else localStorage.removeItem(KEY);
    } catch (_) { try { localStorage.removeItem(KEY); } catch (_) {} }
  }
  window.WizBootPicture = Object.freeze({ save, done, moved: () => kept !== spot(), get shown() { return !!shown; }, keepOrb,
    // How many chats the list's title said. The stored list holds the newest only, so until the first read it would say fewer.
    get count() { return count; },
    // This phone's orb as it last rested, while the picture shows it: orb.js goes on from it.
    get orb() { return shown ? orb : null; },
    // The list is shown from its top: the shell's first drawing behind it needs a screenful of rows, no more.
    // It stays so until he touches or scrolls: growing it at the repaint after the first read was that repaint's largest part.
    get short() { return short; },
    // A file this page asked for at its very start, once (core/experience.js).
    take(url) { const p = reads.get(url); reads.delete(url); return p || null; } });
  // As soon as the page's own #device is there, before its first paint: the parser hands over between two scripts.
  const ready = () => { device ||= document.getElementById('device'); return !!device && !!document.getElementById('scrim'); };
  if (ready()) show();
  else { const seen = new MutationObserver(() => { if (ready()) { seen.disconnect(); show(); } }); seen.observe(root, { childList: true, subtree: true }); }
})();
