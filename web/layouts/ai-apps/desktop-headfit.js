/* Wizard UX AI apps view (desktop) › the chats pane's top row always shows the box name in full (wizard-ux issue 2359;
 * James, 3 Dec 2026: the row read "A ▾ | E ▮▮▮▮▮▮▮▮▮▮ F | ⚙ | 🔒 | ✕ | ◫" at a 330 px pane, so the owner could not see
 * which box he was on). desktop(api) (layouts/ai-apps/desktop.js) calls this once, after the AI fuel gauge has moved
 * into the header, with the header's own nodes:
 *   - the fuel gauge is a small ring next to the name: the same level and green / amber / red; hovering it, or tapping
 *     it (Enter / Space from the keyboard), shows the full E…F bar under it, with the same readout and the same tap
 *     (Settings › AI usage);
 *   - the cog has left the row (Settings is in the menu the name opens, desktop.js paintWsPop and core/workspaces.js;
 *     ⌥S is unchanged): its count (System notices) shows as a dot on the name's ▾;
 *   - when the row is too narrow for the full name, the icons on its right (the split view's lock and ✕, ◫, anything
 *     else there) fold one by one, from the left, into a ⋯ menu; only with all of them folded (and the ring last) may
 *     the name end in an ellipsis. */
export function headfitPart({ api, doc, el, icon, head, wsBtn, wsName, fuel, setBtn, scene }) {
  const FOLD = 'aadFold', root = doc.documentElement;
  /* ---------- the fuel ring ---------- */
  const ring = el('button', 'aad-fring', { type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'true' });
  const pop = el('div', 'aad-fpop');
  let offPop = null;
  const gauge = () => fuel.querySelector('.vw-gauge');
  function closePop() { if (!fuel.classList.contains('is-open')) return; fuel.classList.remove('is-open'); ring.setAttribute('aria-expanded', 'false'); offPop?.(); offPop = null; }
  function openPop() { fuel.classList.add('is-open'); ring.setAttribute('aria-expanded', 'true'); if (!offPop) offPop = api.back.push(closePop); }
  api.listen(ring, 'click', () => { if (fuel.classList.contains('is-open')) closePop(); else openPop(); });
  // (the bar's own click opens Settings › AI usage, layouts/ai-apps/parts.js gaugeInto; the bar goes with it)
  api.listen(pop, 'click', () => closePop());
  // The level and colour of the bar the view just drew (gaugeInto puts a fresh bar in the box on every change).
  function paintRing() {
    const g = gauge(); if (!g) { closePop(); return; }
    if (g.parentNode !== pop) pop.replaceChildren(g);
    if (ring.parentNode !== fuel || pop.parentNode !== fuel) fuel.replaceChildren(ring, pop);
    const cells = g.querySelectorAll('.mh-g-cells i').length, on = g.querySelectorAll('.mh-g-cells i.on').length;
    const lvl = cells ? Math.round(100 * on / cells) : 0, s = g.getAttribute('data-s') || 'ok';
    ring.style?.setProperty?.('--aad-fl', lvl + '%');
    if (ring.dataset.s !== s) ring.dataset.s = s;
    const t = g.getAttribute('title') || g.getAttribute('aria-label') || 'AI fuel';
    ring.title = t; ring.setAttribute('aria-label', `${t}. Show the fuel gauge`);
  }

  /* ---------- the Settings count, on the name's ▾ ---------- */
  const dot = el('b', 'aad-wsdot', { 'aria-hidden': 'true' }); dot.hidden = true;
  wsBtn.append(dot);
  const count = () => setBtn.querySelector?.('.aad-setn');
  function paintDot() { const c = count(), n = c && !c.hidden ? c.textContent : ''; if (dot.hidden !== !n) dot.hidden = !n; }
  paintDot();
  let watchCog = null;
  if (typeof MutationObserver === 'function') { watchCog = new MutationObserver(paintDot); watchCog.observe(setBtn, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] }); }

  /* ---------- the ⋯ menu and the fit ---------- */
  const more = el('button', 'aad-ib aad-shmore', { type: 'button', 'aria-label': 'More', title: 'More', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  more.append(icon('more'));
  head.append(more);
  // what may fold: every control right of the name and the ring (the search field and its Cancel replace the name while
  // searching, and never fold)
  const foldable = () => [...head.children].filter(n => n !== wsBtn && n !== fuel && n !== more && !n.matches?.('.aad-search, .aad-cancel'));
  const shown = n => !n.hidden && !!n.getClientRects?.().length;
  const fits = () => wsName.scrollWidth - wsName.clientWidth <= 1;
  let asked = false;
  function fit() {
    asked = false;
    if (typeof wsName.scrollWidth !== 'number') return;   // (no layout to measure)
    const want = new Set();
    for (const n of [...foldable(), fuel]) if (n.dataset[FOLD] != null) delete n.dataset[FOLD];
    if (!wsBtn.hidden && head.getClientRects?.().length) {
      if (more.dataset[FOLD] == null) more.dataset[FOLD] = '';
      if (!fits()) {
        const items = [...foldable().filter(shown), ...(shown(fuel) ? [fuel] : [])];
        if (items.length) delete more.dataset[FOLD];
        for (const n of items) { n.dataset[FOLD] = ''; want.add(n); if (fits()) break; }
      }
    }
    if (!want.size) { if (more.dataset[FOLD] == null) more.dataset[FOLD] = ''; closeMore(); }
    else if (moreCard) paintMore();
  }
  // (not while a grip is held: the release fits once, data-aad-resizing going away)
  const soon = () => { if (asked || root.dataset?.aadResizing != null) return; asked = true; api.frame ? api.frame(fit) : api.after(0, fit); };
  more.dataset[FOLD] = '';
  let ro = null, mo = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(soon); ro.observe(head); }
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(soon); mo.observe(head, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    mo.observe(root, { attributes: true, attributeFilter: ['data-aad-resizing'] });
  }
  try { doc.fonts?.ready?.then(soon); } catch (_) {}

  let moreCard = null, offMore = null;
  const labelOf = n => n === fuel ? (gauge()?.getAttribute('title') || 'AI fuel') : (n.getAttribute('aria-label') || n.title || n.textContent.trim());
  function paintMore() {
    const items = [...head.querySelectorAll(':scope > [data-aad-fold]')].filter(n => n !== more);
    moreCard.replaceChildren(...items.map(n => {
      const it = el('button', 'aad-pop-i', { type: 'button', role: 'menuitem' });
      let mark = null;
      if (n === fuel) { mark = el('span', 'aad-fring is-mark', { 'aria-hidden': 'true' }); mark.dataset.s = ring.dataset.s || 'ok'; mark.style?.setProperty?.('--aad-fl', ring.style?.getPropertyValue?.('--aad-fl') || '0%'); }
      else { const svg = n.querySelector('svg'); mark = svg ? svg.cloneNode(true) : null; mark?.setAttribute?.('class', 'aad-ico'); }
      if (mark) it.append(mark);
      it.append(el('span', '', { text: labelOf(n) }));
      if (n.getAttribute('aria-pressed') === 'true') it.setAttribute('aria-checked', 'true');
      // (the folded control does what it always does: its own click)
      api.listen(it, 'click', () => { closeMore(); (n === fuel ? gauge() : n)?.click(); api.after(0, () => { more.focus?.({ preventScroll: true }); }); });
      return it;
    }));
    const r = more.getBoundingClientRect(), W = globalThis.innerWidth || 1440, w = moreCard.offsetWidth || 220;
    moreCard.style.left = Math.round(Math.max(8, Math.min(r.right - w, W - w - 8))) + 'px';
    moreCard.style.top = Math.round(r.bottom + 4) + 'px';
  }
  function openMore() {
    if (moreCard) return;
    moreCard = el('div', 'aad-pop aad-shpop', { role: 'menu', 'aria-label': 'More' });
    scene.append(moreCard); paintMore();
    more.setAttribute('aria-expanded', 'true'); offMore = api.back.push(closeMore);
    api.after(0, () => moreCard?.querySelector('button')?.focus?.({ preventScroll: true }));
  }
  function closeMore() { if (!moreCard) return; moreCard.remove(); moreCard = null; more.setAttribute('aria-expanded', 'false'); offMore?.(); offMore = null; }
  api.listen(more, 'click', () => { if (moreCard) closeMore(); else openMore(); });
  // a press anywhere else closes the menu and the ring's bar
  api.listen(doc, 'pointerdown', e => {
    const t = e.target;
    if (moreCard && !moreCard.contains(t) && !more.contains(t)) closeMore();
    if (fuel.classList.contains('is-open') && !fuel.contains(t)) closePop();
  }, true);
  // (the keyboard leaving the ring and its bar hides the bar)
  api.listen(fuel, 'focusout', e => { if (fuel.classList.contains('is-open') && !fuel.contains(e.relatedTarget)) closePop(); });
  api.listen(fuel, 'keydown', e => { if (e.key === 'Escape' && fuel.classList.contains('is-open')) { e.stopPropagation(); closePop(); ring.focus?.({ preventScroll: true }); } });
  api.listen(globalThis, 'resize', () => { closeMore(); soon(); });
  soon();
  const off = () => { ro?.disconnect(); mo?.disconnect(); watchCog?.disconnect(); closeMore(); closePop(); };
  return { fit: soon, paintRing, closeMore, off };
}
