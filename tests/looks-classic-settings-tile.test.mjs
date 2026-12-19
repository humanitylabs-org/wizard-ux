// Classic's Settings with Looks on (wizard-messenger issue 905, switch wizard/looks): every Look keeps Settings in the
// phone's bottom right corner, so Classic's bar adds a Settings tile after Apps there and Home's top right gear steps
// aside (one Settings). Switch off: the bar is the four tabs as before. The browser run (the shell drawing the tile
// only while Looks are on, a tap opening Settings, the Look's cog in the same spot) is tests/qa-looks.cjs (phone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function phoneBar() {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('web/core/phone-bar.js'), ctx);
  const PB = ctx.window.WizCore.phoneBar;
  return { PB, t: PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' }, slotApp: { id: 'messenger', name: 'Messenger', url: '/messenger/' } }) };
}
const secs = m => [...m.matchAll(/data-sec="(\w+)"/g)].map(x => x[1]);

test('without a cog the bar is the four tabs as before', () => {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home' });
  assert.deepEqual([...secs(m.left), ...secs(m.right)], ['home', 'chats', 'slot', 'apps']);
  assert.equal(m.right.includes('sec-cog'), false);
  assert.deepEqual(PB.html(t, { here: 'home', cog: null }), m);
});

test('with a cog, Settings is the last tile on the right, with the gear\'s icon, words and count', () => {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home', cog: { n: 2, label: 'Settings, 2 unsent', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/></svg>' } });
  assert.deepEqual(secs(m.left), ['home', 'chats']);
  assert.deepEqual(secs(m.right), ['slot', 'apps', 'settings']);
  assert.match(m.right, /<button class="sec-tile sec-cog" type="button" data-sec="settings" aria-label="Settings, 2 unsent">/);
  assert.match(m.right, /data-pbf="settings"[^>]*><svg viewBox="0 0 24 24"><circle/);
  assert.match(m.right, /<span class="sec-nm">Settings<\/span><b class="sec-bg">2<\/b><\/button>$/);
  assert.equal(PB.html(t, { cog: { n: 0, label: 'Settings', icon: '' } }).right.includes('sec-bg'), false, 'no count, no badge');
});

// Home's gear and the bar's Settings tile are never both on screen: with the tile there the gear steps aside, and the
// right half shares its width between Messages, Apps and Settings (core/looks.css cascaded on the real markup).
function screen({ looks, cog }) {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home', cog: cog ? { n: 0, label: 'Settings', icon: '<svg></svg>' } : null });
  const doc = createDocument(), root = doc.documentElement;
  root.setAttribute('data-shell', 'phone'); if (looks) root.setAttribute('data-tweaks', 'wizard/other wizard/looks');
  doc.body.innerHTML = `<div id="device" class="device"><nav class="home-tools"><button class="gear" data-act="settings" aria-label="Settings"></button></nav><div id="dock" class="dock" data-sections=""><div class="sec-side left">${m.left}</div><div id="orbWrap"></div><div class="sec-side right">${m.right}</div></div></div>`;
  const st = (sel, prop) => cascade(doc.querySelector(sel), css)[prop]?.value ?? '';
  return { st };
}
const css = [read('web/core/phone-sections.css'), read('web/core/looks.css')];

test('with Looks on, Classic shows one Settings: the bar tile, and Home\'s gear steps aside', () => {
  const on = screen({ looks: true, cog: true });
  assert.equal(on.st('.gear', 'display'), 'none');
  assert.equal(on.st('#dock .sec-side.right', '--sec-p'), 'calc(100% / 3)');
  assert.equal(on.st('#dock .sec-side.right > .sec-tile[data-sec="slot"]', 'margin-left'), '0');
  assert.equal(on.st('#dock .sec-cog > .dsg > svg', 'stroke'), 'currentColor');
  const off = screen({ looks: false, cog: false });
  assert.equal(off.st('.gear', 'display'), '', 'switch off: the gear is as before');
  assert.notEqual(off.st('#dock .sec-side.right', '--sec-p'), 'calc(100% / 3)', 'switch off: the bar keeps its pitch');
});
