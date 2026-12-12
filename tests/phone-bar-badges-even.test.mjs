// Phone bar badges at one height (wizard-ux issue 2538, Robert, 7 Dec 2026: "the badge on the messages app sits too
// high; it should be even with the other badge"). The real core/phone-bar.js markup, with a count on Agents and on
// Messages, cascaded through the real web/core/phone-sections.css: both badges take the same top, each keeps its own
// sideways spot (Agents slides left of the orb on a narrow phone, Messages stays where it was; wizard-ux#2633's
// always-on smaller bubble pulls the Agents slide in proportionally to the real icon box). The browser run that
// measures both centres at 393 and 320 px with each place selected is tests/qa-phone-bar-badges.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const css = read('web/core/phone-sections.css');

function bar({ here = 'chats', counts = { wizard: '12', messenger: '7' } } = {}) {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('web/core/phone-bar.js'), ctx);
  const PB = ctx.window.WizCore.phoneBar;
  const m = PB.html(PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' }, slotApp: { id: 'messenger', name: 'Messenger', url: '/messenger/' }, badge: id => counts[id] || '' }), { here });
  const doc = createDocument();
  doc.documentElement.setAttribute('data-shell', 'phone');
  doc.body.innerHTML = `<div id="device" class="device"><div id="dock" class="dock" data-sections="1"><div class="sec-side left">${m.left}</div><div id="orbWrap" class="orb-wrap"></div><div class="sec-side right">${m.right}</div></div></div>`;
  const badge = sec => doc.querySelector(`#dock .sec-tile[data-sec="${sec}"] > .sec-bg`);
  const st = (sec, p) => cascade(badge(sec), css)[p]?.value ?? '';
  return { badge, st };
}

test('the Messages badge sits as high as the Agents badge, selected and resting', () => {
  for (const here of ['chats', 'slot', 'home']) {
    const b = bar({ here });
    assert.ok(b.badge('chats') && b.badge('slot'), `${here}: both tiles carry their count`);
    assert.equal(b.st('chats', 'top'), '7.9px', `${here}: the Agents badge on its bubble's top right`);
    assert.equal(b.st('slot', 'top'), b.st('chats', 'top'), `${here}: the Messages badge at the Agents badge's height`);
  }
});

test('each badge keeps its own sideways spot and the counts stay independent', () => {
  const b = bar();
  // wizard-ux issue 2834 (phone bar tile sizing, on for everyone since the switch wizard/phone-bar-compact went):
  // every tile's badge sits the same 8 px right of its column centre, on the icon's top right corner, Messages
  // included (it used to sit at 6 px).
  assert.equal(b.st('slot', 'left'), 'calc(50% + 8px)', 'Messages: 8 px right of its column centre, like every tile');
  assert.equal(b.st('slot', 'translate'), '', 'Messages: no slide (it is right of the orb)');
  assert.equal(b.st('chats', 'left'), 'calc(50% + 8px)', 'Agents: still 8 px right of its column centre');
  assert.match(b.st('chats', 'translate'), /^min\(-1\.1px, calc\(100cqi \+ 2px /, 'Agents: still pulls in for the 24 px bubble box');
  const only = bar({ counts: { messenger: '3' } });
  assert.equal(only.badge('chats'), null, 'no Agents count: no Agents badge');
  assert.equal(only.badge('slot').textContent, '3');
  assert.equal(only.st('slot', 'top'), '7.9px', 'a Messages count alone sits at the same height');
});
