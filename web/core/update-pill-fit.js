/* Desktop top-bar update pills fit the bar (wizard-ux#2614): "Wizard update ready" (#dvWeb, core/web-update.js) and
 * the WizardOS pill (#dvOsu, core/os-update-flow.js).
 * Width: the bar's own layout sizes them (core/update-banner.css, desktop/desktop.css): in the bar the pill is the one
 * thing that shrinks. A narrow window's bar is a row whose right group gives way; a wide window keeps its grid as it
 * is, and only when that grid has no room for the pills at their own width is it marked data-pill-squeeze (the left
 * group keeps what it holds, the right group takes the rest). What a layout draws under the bar's start keeps its room
 * the same way, as the left group's min-width (--bar-keep: the AI apps view's top row, layouts/ai-apps/desktop-barkeep.js).
 * Nothing here adds up neighbours' widths: it only reads whether the layout ran out of room.
 * Words: a pill whose own label the layout left under MIN px would read "W..", so it is marked data-fit~="tight"
 * (button only; the button's title and aria-label name the whole message). Still no room with only buttons: the
 * buttons say it in one word (short); both pills still too wide: "Wizard update ready" steps aside (away); a bar too
 * full even for one button: the pill sits just under the bar, on the right (below). A pill
 * docked in the notification stack (core/notify.js) is not in the bar and is left alone. */
(() => {
  'use strict';
  const MIN = 80;   // px of label: about 12 characters at the pill's 12 px, well over the 8 a person can read
  const pills = () => [...document.querySelectorAll('#bar .bar-r > .dv-update[data-shell="desktop"]')];
  // The button the pill is for (Update, Update now, Cancel, Getting ready…); none for a pill with only × or a spinner.
  const mainButton = el => [...el.querySelectorAll(':scope > button, :scope > .dv-wtop > button')].filter(b => !b.classList.contains('later')).pop() || null;
  const shown = el => !!el && el.getClientRects().length > 0;
  // The layout ran out of room (a pill under the bar, data-fit~="below", is out of its row): the bar scrolls sideways, its right group sticks out of the bar, or something in that
  // group sticks out of it (a full grid track overflows towards its start, so both edges count) or out of its pill.
  function over(bar, right) {
    if (bar.scrollWidth > bar.clientWidth + 0.5) return true;
    const b = bar.getBoundingClientRect(), s = getComputedStyle(bar), r = right.getBoundingClientRect();
    if (r.left < b.left + (parseFloat(s.paddingLeft) || 0) - 0.5 || r.right > b.right - (parseFloat(s.paddingRight) || 0) + 0.5) return true;
    return [...right.children].some(k => {
      if (!shown(k) || ['absolute', 'fixed'].includes(getComputedStyle(k).position)) return false;
      const x = k.getBoundingClientRect();
      // (a pill squeezed narrower than its own buttons counts too: they would spill onto its neighbours)
      return x.width > 0 && (x.left < r.left - 0.5 || x.right > r.right + 0.5 || (k.classList.contains('dv-update') && k.scrollWidth > k.clientWidth + 0.5));
    });
  }
  function name(el, tight) {
    const um = el.querySelector('.dv-um'), go = mainButton(el); if (!go) return;
    const msg = (um?.textContent || '').trim();
    if (tight && msg) {
      if (!('fitTitle' in go.dataset)) go.dataset.fitTitle = go.getAttribute('title') ?? '';
      go.title = msg; go.setAttribute('aria-label', `${go.textContent.trim()}: ${msg}`);
    } else if ('fitTitle' in go.dataset) {
      if (go.dataset.fitTitle) go.title = go.dataset.fitTitle; else go.removeAttribute('title');
      go.removeAttribute('aria-label'); delete go.dataset.fitTitle;
    }
  }
  // One word for a button: "Update now" -> "Update"; a wait ("Getting ready…") -> "Wait…".
  const short = t => /…$/.test(t) && /\s/.test(t) ? 'Wait…' : t.split(/\s+/)[0];
  // The label the layout gave this pill is too short to read, and its words do not fit in it.
  const cut = el => { const um = el.querySelector('.dv-um'); return !!um && shown(um) && um.scrollWidth > um.clientWidth + 0.5 && um.clientWidth < MIN && !!mainButton(el); };
  // data-fit holds the steps taken: tight (button only), short (one-word button), away (stepped aside), below (under
  // the bar), card (the
  // reason why Update waits drawn under the bar).
  const mark = (el, ...steps) => { el.dataset.fit = [...new Set([...(el.dataset.fit || '').split(' ').filter(Boolean), ...steps])].join(' '); };
  function reset(el) { delete el.dataset.fit; el.querySelectorAll('[data-short]').forEach(b => delete b.dataset.short); }
  function fit() {
    const bar = document.getElementById('bar'), right = bar?.querySelector(':scope > .bar-r'), list = pills();
    // A pill that left the bar (docked in the notification stack) keeps nothing of its fit.
    for (const el of document.querySelectorAll('.dv-update[data-fit]')) if (!list.includes(el)) { reset(el); name(el, false); }
    if (!bar) return;
    // Start from the bar as its layout draws it with every pill at its own width (all of this runs before a paint).
    for (const el of list) reset(el);
    if (bar.hasAttribute('data-pill-squeeze')) bar.removeAttribute('data-pill-squeeze');
    if (!right || !list.length) { list.forEach(el => name(el, false)); return; }
    if (getComputedStyle(bar).display === 'grid' && over(bar, right)) bar.setAttribute('data-pill-squeeze', '');
    // Where the bar clips what grows out of it (a narrow window scrolls it sideways), the reason why Update waits is
    // drawn as a card under the bar from the start.
    if (getComputedStyle(bar).overflowY !== 'visible') for (const el of list) mark(el, 'card');
    // A label the layout left too short: that pill shows its button only, which frees room for the other one.
    const tight = new Set();
    for (let pass = 0; pass < list.length; pass++) {
      const more = list.filter(el => !tight.has(el) && cut(el));
      if (!more.length) break;
      for (const el of more) { tight.add(el); mark(el, 'tight', 'card'); }
    }
    // Two pills cut at once: the room one of them freed may now hold the other's words; give them back where they fit.
    if (tight.size > 1) for (const el of [...tight].reverse()) {
      el.dataset.fit = el.dataset.fit.split(' ').filter(s => s !== 'tight').join(' ');
      if (cut(el) || over(bar, right)) mark(el, 'tight'); else tight.delete(el);
    }
    // Still no room (a window a few hundred px wide): every pill its button only, then in one word.
    if (over(bar, right)) for (const el of list) if (!tight.has(el) && mainButton(el) && el.querySelector('.dv-um')) { tight.add(el); mark(el, 'tight', 'card'); }
    if (over(bar, right)) for (const el of tight) { const go = mainButton(el); go.dataset.short = short(go.textContent.trim()); mark(el, 'short'); }
    // Both pills in a window that narrow: one steps aside until there is room. Usually "Wizard update ready" (the desktop
    // loads a new interface by itself once nobody is using it); but once Update was tapped and waits (Cancel, Getting
    // ready…), a reload is pending and its Cancel must stay in reach, so the WizardOS pill steps aside instead.
    const web = list.find(el => el.id === 'dvWeb');
    const waiting = !!web && (!!window.WizWebUpdate?.armed || !!web.querySelector('.wos-reload-detail'));
    const aside = waiting ? list.find(el => el !== web) : web;
    if (list.length > 1 && aside && over(bar, right)) mark(aside, 'away');
    // A bar still too full even for one button (a narrow Classic bar with its desks, voice and status buttons): the pill
    // leaves the bar's row and sits just under it, on the right, rather than over the bar's other buttons.
    // There it has the window's width, so it says it in full again. Never where the bar keeps its notices in its own row
    // (data-pills-stay: the AI apps view's global title bar, wizard-ux#3227): under that bar is a pane's header, so a
    // notice stays in the row there, its words cut with an ellipsis and its buttons (× included) in reach.
    if (over(bar, right) && !bar.hasAttribute('data-pills-stay')) for (const el of list) {
      if ((el.dataset.fit || '').split(' ').includes('away')) continue;
      el.dataset.fit = el.dataset.fit.split(' ').filter(s => s !== 'tight' && s !== 'short').join(' ');
      el.querySelectorAll('[data-short]').forEach(b => delete b.dataset.short);
      tight.delete(el); mark(el, 'below');
      if (cut(el)) { tight.add(el); mark(el, 'tight'); }
    }
    for (const el of list) name(el, tight.has(el));
  }
  let queued = false, sized = null;
  const watched = new WeakSet();
  function schedule() {
    if (queued) return; queued = true;
    // A pill's size also follows its neighbours (another pill, the voice pill); one pass settles it.
    requestAnimationFrame(() => {
      queued = false;
      for (const el of pills()) if (sized && !watched.has(el)) { watched.add(el); sized.observe(el); }
      fit();
    });
  }
  function start() {
    const bar = document.getElementById('bar'); if (!bar) return;
    // Pills come and go and repaint their words (childList/characterData); a layout's --bar-keep is on the bar's style.
    new MutationObserver(schedule).observe(bar, { childList: true, subtree: true, characterData: true });
    new MutationObserver(schedule).observe(bar, { attributes: true, attributeFilter: ['style'] });
    if (window.ResizeObserver) {
      sized = new ResizeObserver(schedule); sized.observe(bar);
      for (const g of bar.querySelectorAll(':scope > .bar-l, :scope > .bar-r')) sized.observe(g);
    }
    addEventListener('resize', schedule);
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
