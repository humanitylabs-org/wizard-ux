/* WosMorph: repaint a live view by patching only what changed.
 *
 * Chats rebuilt its whole list (80+ rows) or open thread with innerHTML on every live tick: a "1m 30s" helper timer,
 * a relative time ("11m" -> "12m") or one Working row's preview. Each rebuild threw away every node, so every spinner
 * and status pip restarted, entry animations replayed, loaded media re-decoded and a scrolled list or thread was put
 * back by hand. On a phone that reads as constant flicker (James, 23 Oct 2026). WosMorph keeps every node whose tag
 * and key still match and only edits the text and attributes that differ, so an unchanged row is never touched.
 *
 * morph(oldRoot, html, opts) -> true when it patched oldRoot in place (false: caller should fall back to innerHTML).
 *   html's first element must be the same tag and data-part as oldRoot.
 *   opts.keep(node, fresh) -> true leaves that live node and its subtree exactly as is (e.g. a focused composer field).
 *   opts.own(node, attr) -> true keeps a live attribute the markup leaves out (one the page sets after painting).
 *   opts.stay(node) -> true keeps a live node the markup leaves out where it is (one the page puts in after painting,
 *     e.g. the reply's link card, wizard-ux issue 3036); fresh children are matched around it.
 * Keys: data-chopen, data-sec, data-morph-key, id. Keyed children are matched by key (rows can reorder);
 * unkeyed ones by position and tag. Form fields keep their live value. Every agent kind's Chats uses the same path.
 */
(() => {
  'use strict';
  const KEYS = ['data-chopen', 'data-sec', 'data-morph-key', 'id'];
  const keyOf = n => { if (n.nodeType !== 1) return null; for (const k of KEYS) { const v = n.getAttribute(k); if (v !== null && v !== '') return k + '=' + v; } return null; };
  const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

  // opts.own(node, name) -> true: the page sets that attribute after painting (a measured style, a cache key), so the
  // markup leaving it out never removes it; removing it only for the page to put it back is a DOM change on every
  // repaint of an unchanged view (wizard-ux issue 2331).
  function syncAttrs(o, f, own) {
    for (const a of [...o.attributes]) if (!f.hasAttribute(a.name) && !(own && own(o, a.name))) o.removeAttribute(a.name);
    for (const a of f.attributes) if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value);
  }
  function patch(o, f, opts) {
    if (o.nodeType !== 1) { if (o.nodeValue !== f.nodeValue) o.nodeValue = f.nodeValue; return; }
    if (opts.keep && opts.keep(o, f)) return;
    syncAttrs(o, f, opts.own);
    // A field's live value is the owner's: the attribute/default text is only the first paint's value.
    if (o.nodeName === 'TEXTAREA' || o.nodeName === 'INPUT' || o.nodeName === 'SELECT') return;
    kids(o, f, opts);
  }
  function kids(op, fp, opts) {
    // Siblings may share a key (a post's header button and its words both carry data-chopen; wizard-ux issue 1287):
    // each key holds its live nodes in order and a fresh child takes the first one of its own tag. Keeping only the
    // first node per key left the second one unmatched, so a copy was inserted beside it on every repaint.
    const byKey = new Map();
    for (let c = op.firstChild; c; c = c.nextSibling) { const k = keyOf(c); if (k) { const l = byKey.get(k); if (l) l.push(c); else byKey.set(k, [c]); } }
    const stay = n => !!(opts.stay && n.nodeType === 1 && opts.stay(n));
    let cur = op.firstChild;
    for (let f = fp.firstChild; f; f = f.nextSibling) {
      while (cur && stay(cur)) cur = cur.nextSibling;
      const k = keyOf(f);
      let m = null;
      if (k) { const l = byKey.get(k), i = l ? l.findIndex(c => c.nodeName === f.nodeName) : -1; if (i >= 0) m = l.splice(i, 1)[0]; }
      else if (cur && alike(cur, f)) m = cur;
      else {
        // A removed unkeyed node (a day divider, a sync bar) must not shift every later node onto the wrong partner.
        let n = cur && cur.nextSibling, i = 0;
        while (n && i < 4 && !keyOf(n)) { if (alike(n, f)) { m = n; break; } n = n.nextSibling; i++; }
        if (m) while (cur !== m) { const nx = cur.nextSibling; if (!keyOf(cur) && !stay(cur)) cur.remove(); cur = nx; }
      }
      if (m) {
        if (m === cur) cur = cur.nextSibling; else op.insertBefore(m, cur);
        patch(m, f, opts);
      } else op.insertBefore(document.importNode(f, true), cur); // inert template node -> live (only new nodes load media)
    }
    while (cur) { const nx = cur.nextSibling; if (!stay(cur)) cur.remove(); cur = nx; }
    // A keyed node no fresh child claimed is gone, wherever it sits: the unkeyed look-ahead above steps over keyed
    // nodes, so one can be left before cur (a stale row kept beside its replacement, out of order; 23 Oct 2026).
    for (const l of byKey.values()) for (const c of l) if (c.parentNode === op) c.remove();
  }
  function morph(oldRoot, html, opts = {}) {
    if (!oldRoot || !oldRoot.isConnected) return false;
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const fresh = tpl.content.firstElementChild;
    if (!fresh || fresh.nodeName !== oldRoot.nodeName || fresh.getAttribute('data-part') !== oldRoot.getAttribute('data-part')) return false;
    patch(oldRoot, fresh, opts);
    return true;
  }
  window.WosMorph = Object.freeze({ morph });
})();
