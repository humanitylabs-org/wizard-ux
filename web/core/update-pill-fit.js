/* Desktop top-bar update pills fit the bar (wizard-ux#2614): "Wizard update ready" (#dvWeb, core/web-update.js) and
 * the WizardOS pill (#dvOsu, core/os-update-flow.js).
 * Width: the room the bar really has free (its width less everything else in it), not a share of the window; two
 * pills split it, the smaller keeping what it needs. Words: when that room leaves a pill's label under MIN px it
 * would read "W..", so the pill is marked data-fit~="tight" (core/update-banner.css) and shows only its main button,
 * whose title and aria-label name the whole message. Re-measured whenever the window, the bar or a pill changes; a
 * pill docked in the notification stack (core/notify.js) is not in the bar and is left alone. */
(() => {
  'use strict';
  const MIN = 80;   // px of label: about 12 characters at the pill's 12 px, well over the 8 a person can read
  const SLACK = 4;  // px kept free so rounding never pushes the last bar button out
  const pills = () => [...document.querySelectorAll('#bar .bar-r > .dv-update[data-shell="desktop"]')];
  // The button the pill is for (Update, Update now, Cancel, Getting ready…); none for a pill with only × or a spinner.
  const mainButton = el => [...el.querySelectorAll(':scope > button, :scope > .dv-wtop > button')].filter(b => !b.classList.contains('later')).pop() || null;
  const px = v => parseFloat(v) || 0;
  const shown = el => !!el && el.getClientRects().length > 0;
  const outer = el => { const s = getComputedStyle(el); return el.getBoundingClientRect().width + px(s.marginLeft) + px(s.marginRight); };
  // Width the boxes in `box` take side by side, gaps included (the box itself can be a stretched grid column).
  function used(box, skip = []) {
    const kids = [...box.children].filter(k => shown(k) && !skip.includes(k) && getComputedStyle(k).position !== 'absolute');
    return kids.reduce((n, k) => n + outer(k), 0) + px(getComputedStyle(box).columnGap) * Math.max(0, kids.length - 1);
  }
  // Room for the pills (margins and gaps taken off): the bar's inside less its left and centre groups and the other
  // buttons on the right.
  function room(bar, right, list) {
    // The bar's own items; a group drawn as display: contents (the centre on a narrow window) counts by its children.
    const s = getComputedStyle(bar), cols = [...bar.children].flatMap(c => getComputedStyle(c).display === 'contents' ? [...c.children] : [c])
      .filter(c => shown(c) && getComputedStyle(c).position !== 'absolute');
    let free = bar.clientWidth - px(s.paddingLeft) - px(s.paddingRight) - px(s.columnGap) * Math.max(0, cols.length - 1);
    // The left group can be a stretched grid column: what it holds counts, not its width.
    for (const c of cols) if (c !== right) free -= c.classList.contains('bar-l') ? used(c) : outer(c);
    const others = [...right.children].filter(k => shown(k) && !list.includes(k) && getComputedStyle(k).position !== 'absolute');
    free -= used(right, list) + px(getComputedStyle(right).columnGap) * (others.length ? list.length : list.length - 1);
    for (const p of list) { const m = getComputedStyle(p); free -= px(m.marginLeft) + px(m.marginRight); }
    return Math.max(0, free - SLACK);
  }
  // Fair shares: each pill gets what it needs when that is under an equal share of what is left; the rest split it.
  function shares(need, total) {
    const cap = need.map(() => Infinity), open = need.map((_, i) => i);
    let left = total;
    for (;;) {
      const share = left / open.length, small = open.filter(i => need[i] <= share);
      if (!small.length || small.length === open.length) { if (!small.length) for (const i of open) cap[i] = share; return cap; }
      for (const i of small) { left -= need[i]; open.splice(open.indexOf(i), 1); }
    }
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
  const cut = el => { const um = el.querySelector('.dv-um'); return !!um && shown(um) && um.scrollWidth > um.clientWidth + 0.5 && um.clientWidth < MIN && !!mainButton(el); };
  // data-fit holds the steps taken: tight (button only), short (one-word button), away (stepped aside), card (the
  // reason why Update waits drawn under the bar).
  const mark = (el, ...steps) => { el.dataset.fit = [...new Set([...(el.dataset.fit || '').split(' ').filter(Boolean), ...steps])].join(' '); };
  function reset(el) { delete el.dataset.fit; el.style.removeProperty('--dv-room'); el.querySelectorAll('[data-short]').forEach(b => delete b.dataset.short); }
  function fit() {
    const bar = document.getElementById('bar'), right = bar?.querySelector('.bar-r'), list = pills();
    // A pill that left the bar (docked in the notification stack) keeps nothing of its fit.
    for (const el of document.querySelectorAll('.dv-update[data-fit], .dv-update[style*="--dv-room"]')) if (!list.includes(el)) { reset(el); name(el, false); }
    if (!right || !list.length) return;
    // Each pill at its natural width, words shown. Where the bar clips what grows out of it (a narrow window scrolls it
    // sideways), the reason why Update waits is drawn as a card under the bar from the start.
    const clips = getComputedStyle(bar).overflowY !== 'visible';
    for (const el of list) { reset(el); if (clips) mark(el, 'card'); }
    const need = list.map(el => { const um = el.querySelector('.dv-um'); return outer(el) - px(getComputedStyle(el).marginLeft) - px(getComputedStyle(el).marginRight) + (um ? Math.max(0, um.scrollWidth - um.clientWidth) : 0); });
    const total = room(bar, right, list), tight = new Set();
    // Cap the pills to their shares; one whose words would be cut short shows its button only, and frees its room.
    for (let pass = 0; pass <= list.length; pass++) {
      const open = list.map((_, i) => i).filter(i => !tight.has(i));
      const freeNow = total - [...tight].reduce((n, i) => n + list[i].getBoundingClientRect().width, 0);
      const cap = shares(open.map(i => need[i]), Math.max(0, freeNow));
      open.forEach((i, k) => { if (need[i] > cap[k]) list[i].style.setProperty('--dv-room', Math.floor(cap[k]) + 'px'); else list[i].style.removeProperty('--dv-room'); });
      const more = open.filter(i => cut(list[i]));
      if (!more.length) break;
      for (const i of more) { tight.add(i); mark(list[i], 'tight', 'card'); list[i].style.removeProperty('--dv-room'); }
    }
    // Still too wide with only their buttons (a window a few hundred px wide): the buttons say it in one word.
    const width = () => list.reduce((n, el) => n + el.getBoundingClientRect().width, 0);
    if (tight.size && width() > total + 0.5) for (const i of tight) { const go = mainButton(list[i]); go.dataset.short = short(go.textContent.trim()); mark(list[i], 'short'); }
    // Both pills in a window that narrow: the WizardOS one stays; "Wizard update ready" waits (the desktop loads a new
    // interface by itself once nobody is using it, and the pill comes back as soon as there is room).
    const web = list.find(el => el.id === 'dvWeb');
    if (list.length > 1 && web && width() > total + 0.5) mark(web, 'away');
    list.forEach((el, i) => name(el, tight.has(i)));
  }
  let queued = false, sized = null;
  function schedule() {
    if (queued) return; queued = true;
    // A pill's size also follows its neighbours (another pill, the voice pill); one pass settles it.
    requestAnimationFrame(() => { queued = false; for (const el of pills()) sized?.observe(el); fit(); });
  }
  function start() {
    const bar = document.getElementById('bar'); if (!bar) return;
    // Pills come and go and repaint their words (childList/characterData); the bar's width follows the window.
    new MutationObserver(schedule).observe(bar, { childList: true, subtree: true, characterData: true });
    if (window.ResizeObserver) { new ResizeObserver(schedule).observe(bar); sized = new ResizeObserver(schedule); }
    addEventListener('resize', schedule);
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  window.WizUpdatePillFit = Object.freeze({ fit: schedule, MIN, _shares: shares, _short: short });
})();
