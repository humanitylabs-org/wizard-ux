/* AI apps view (desktop) › the top row's start stays clear of the stock bar's notices (wizard-ux issue 2614).
 * Here the stock bar (#bar) is a see-through layer over the top row (.aad-top): a docked chat's ‹ back and title, an
 * app's icon and name. Only notices stay in that bar (the update pills, core/update-pill-fit.js), on its right, and a
 * narrow window let them grow over the app's name (James, 8 Dec 2026: "Bug, width of update banner and small widths").
 * So this view tells the bar how much of its start is taken: the end of what is drawn there (the words themselves,
 * not their stretched boxes), as --bar-keep on #bar, which becomes the bar's left group's min-width (desktop.css). The
 * bar's own layout then gives the notices the rest; nothing is measured on the notices' side. */
const START = '.aad-cback, .aad-tt, .aad-pti, .aad-ptn';
const GAP = 12;   // px between the name and a notice

export function barkeepPart({ api, doc, rows, root }) {
  const bar = doc.getElementById?.('bar');
  if (!bar || typeof bar.getBoundingClientRect !== 'function') return { fit() {}, off() {} };
  const view = doc.defaultView || globalThis;
  if (typeof view.getComputedStyle !== 'function') return { fit() {}, off() {} };   // (no layout to measure)
  let last = null, asked = false;
  // Where a start item's ink ends: a name's box is stretched (flex: 1), so its words are measured, never past its box.
  function inkEnd(n) {
    const box = n.getBoundingClientRect();
    if (!n.matches('.aad-tt, .aad-ptn') || !n.textContent.trim() || typeof doc.createRange !== 'function') return box.right;
    const range = doc.createRange(); range.selectNodeContents(n);
    const words = range.getBoundingClientRect();
    return words.width ? Math.min(box.right, words.right) : box.left;
  }
  function fit() {
    asked = false;
    const b = bar.getBoundingClientRect(), s = view.getComputedStyle(bar), from = b.left + (parseFloat(s.paddingLeft) || 0);
    let end = from;
    for (const row of rows) {
      if (!row?.isConnected) continue;
      for (const n of [row, ...row.querySelectorAll(START)]) {
        if (!n.matches(START)) continue;
        if (!n.getClientRects().length || view.getComputedStyle(n).visibility !== 'visible') continue;
        const r = n.getBoundingClientRect();
        // (only what sits under the bar: the same strip of the window, and right of its start)
        if (!r.width || r.bottom <= b.top || r.top >= b.bottom || r.right <= from || r.left >= b.right) continue;
        end = Math.max(end, inkEnd(n));
      }
    }
    const keep = end > from ? Math.ceil(end - from + GAP) : 0;
    if (keep === last) return;
    last = keep;
    if (keep) bar.style.setProperty('--bar-keep', keep + 'px'); else bar.style.removeProperty('--bar-keep');
  }
  const soon = () => { if (asked) return; asked = true; api.frame ? api.frame(fit) : api.after(0, fit); };
  let ro = null, mo = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(soon); ro.observe(bar); for (const row of rows) if (row) ro.observe(row); }
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(soon);
    for (const row of rows) if (row) mo.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    mo.observe(root, { attributes: true, attributeFilter: ['data-aad-split', 'data-aad-chat', 'data-aad-mode', 'data-aad-side', 'data-aad-tabs', 'data-aad-one'] });
  }
  api.listen(globalThis, 'resize', soon);
  try { doc.fonts?.ready?.then(soon); } catch (_) {}
  soon();
  const off = () => { ro?.disconnect(); mo?.disconnect(); bar.style.removeProperty('--bar-keep'); last = null; };
  return { fit: soon, off };
}
