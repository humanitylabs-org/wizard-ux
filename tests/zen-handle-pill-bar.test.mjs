// wizard-ux issue 3003: with the phone's navigation hidden (distraction-free, the .zen-edge swipe-up handle in
// web/styles.css), AI chats' Inbox · Sent bar, its + , the not-sent pill and the list's end padding rise by the handle's
// strip (24 px + the bottom safe area), so its line and its gesture strip never sit on them. The normal phone layout,
// the corner-orb full screen and the desktop keep their values. The bar's markup is the real core/chats-sent.js
// pillBar (node:vm), the values the real stylesheets through mini-css. The browser check with real touches at 0 and
// 34 px safe areas is tests/qa-zen-handle-pill-bar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const sheets = [read('styles.css'), read('core/chats.css'), read('core/phone-sections.css')];
function pillBar() {
  const ctx = { window: { WizCore: { chatsParts: {} } }, document: { documentElement: { dataset: {} } }, String, Object, Array, Math, Set, WeakSet, WeakMap };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('core/chats-sent.js'), ctx);
  return ctx.window.WizCore.pillBar;
}
function shell({ zen = false, corner = false, shell = 'phone' } = {}) {
  const doc = createDocument(), html = doc.documentElement; html.setAttribute('data-shell', shell);
  const dock = pillBar().html({ items: [['inbox', 'Inbox'], ['sent', 'Sent', 2]], cur: 'inbox', label: 'Chats' });
  doc.body.innerHTML = `<div class="device${zen ? ' zen' : ''}${corner ? ' orb-corner' : ''}" id="device"><div class="tiles"><div class="win solo app-chats${corner ? ' full' : ''}">` +
    `<div class="ch-list ch-pills"><div class="ch-scroll"></div>${dock}<div class="ch-pill">1 not sent</div><button class="ch-fab"></button></div></div>` +
    `<div class="win app-x"><div class="ch-pdock wapp-tabs"><nav class="ch-pbar"></nav></div></div></div><div class="zen-edge" id="zenEdge"><i></i></div></div>`;
  const q = s => doc.querySelector(s), v = (el, p) => cascade(el, sheets)[p]?.value ?? '';
  return { v, device: q('#device'), list: q('.ch-list'), bar: q('.ch-list .ch-pbar'), dock: q('.ch-list > .ch-pdock'), fab: q('.ch-fab'), pill: q('.ch-list > .ch-pill'),
    scroll: q('.ch-scroll'), tabsDock: q('.wapp-tabs'), tabsBar: q('.wapp-tabs > .ch-pbar'), edge: q('#zenEdge') };
}
const norm = s => s.replace(/\s+/g, ' ').trim();

test('hidden navigation lifts the bar, its count, the +, the not-sent pill and the list end by the handle strip', () => {
  const z = shell({ zen: true });
  assert.ok(z.bar.querySelector('[data-pbadge="sent"]'), 'the real bar draws Sent with its count');
  // the strip is the handle's own height: 24 px + the bottom safe area
  assert.equal(norm(z.v(z.edge, 'height')), 'calc(24px + var(--safe-b))');
  assert.equal(norm(z.v(z.device, '--zen-strip')), 'calc(var(--safe-b, 0px) + 24px)');
  assert.equal(norm(z.v(z.bar, 'bottom')), 'calc(25px + var(--zen-strip))');
  assert.equal(norm(z.v(z.fab, 'bottom')), 'calc(16px + var(--zen-strip))', 'the + keeps its row with the bar');
  assert.equal(norm(z.v(z.dock, 'height')), 'calc(96px + var(--zen-strip))', 'the fade under the bar rises with it');
  assert.equal(norm(z.v(z.pill, 'bottom')), 'calc(80px + var(--zen-strip))');
  assert.equal(norm(z.v(z.scroll, 'padding-bottom')), 'calc(96px + var(--zen-strip))', 'the last row still scrolls clear of the bar');
  assert.equal(norm(z.v(z.tabsBar, 'bottom')), 'calc(25px + var(--zen-strip))', "an app's own tabs (the same bar) rise too");
  assert.equal(norm(z.v(z.tabsDock, 'height')), 'calc(96px + var(--zen-strip))');
});

test('normal phone navigation, the corner-orb full screen and the desktop keep their places', () => {
  const n = shell();
  assert.equal(n.v(n.bar, 'bottom'), '25px'); assert.equal(n.v(n.fab, 'bottom'), '16px'); assert.equal(n.v(n.dock, 'height'), '96px');
  assert.equal(n.v(n.pill, 'bottom'), '80px'); assert.equal(n.v(n.scroll, 'padding-bottom'), '96px'); assert.equal(n.v(n.device, '--zen-strip'), '');
  const c = shell({ zen: true, corner: true });
  assert.match(norm(c.v(c.bar, 'bottom')), /^calc\(var\(--safe-b, 0px\) \+ var\(--corner-b\) \+ var\(--corner-orb\) \+ 23px\)$/, 'corner orb: already above the safe area');
  assert.equal(c.v(c.device, '--zen-strip'), '');
  const d = shell({ zen: true, shell: 'desktop' });
  assert.equal(d.v(d.device, '--zen-strip'), ''); assert.doesNotMatch(d.v(d.bar, 'bottom'), /zen-strip/); assert.doesNotMatch(d.v(d.fab, 'bottom'), /zen-strip/);
});
