// Classic's Settings with Looks on (wizard-ux issue 3174, switch wizard/looks): Settings stays the gear at the top right
// of Home, exactly as with Looks off, and the phone's bar is the four tabs (no Settings tile: an earlier change put one
// bottom right, wizard-messenger issue 905). Every Look's cog sits on that same gear. The browser run (the gear top
// right and on top with Looks on, a tap opening Settings, each Look's cog on it) is tests/qa-looks.cjs (phone).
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

test('the bar is the four tabs, never a Settings tile', () => {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home' });
  assert.deepEqual([...secs(m.left), ...secs(m.right)], ['home', 'chats', 'slot', 'apps']);
  assert.equal(/settings|sec-cog/.test(m.left + m.right), false);
  assert.equal(/sec-cog|data-sec="settings"/.test(read('web/app-sections.js')), false, 'the shell never adds one either');
});

// Home's gear and the bar on the real markup through the real CSS: with Looks on they cascade exactly as with Looks off.
function screen(looks) {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home' });
  const doc = createDocument(), root = doc.documentElement;
  root.setAttribute('data-shell', 'phone'); if (looks) root.setAttribute('data-tweaks', 'wizard/other wizard/looks');
  doc.body.innerHTML = `<div id="device" class="device"><nav class="home-tools"><button class="gear" data-act="settings" aria-label="Settings"></button></nav><div id="dock" class="dock" data-sections=""><div class="sec-side left">${m.left}</div><div id="orbWrap"></div><div class="sec-side right">${m.right}</div></div></div>`;
  const st = (sel, prop) => cascade(doc.querySelector(sel), css)[prop]?.value ?? '';
  return { st };
}
const css = [read('web/core/phone-sections.css'), read('web/core/looks.css')];

test('with Looks on, Home keeps its top right gear and the bar its pitch, as with Looks off', () => {
  const on = screen(true), off = screen(false);
  for (const [sel, prop] of [['.gear', 'display'], ['.gear', 'visibility'], ['#dock .sec-side.right', '--sec-p'], ['#dock .sec-side.right > .sec-tile[data-sec="slot"]', 'margin-left']]) {
    assert.equal(on.st(sel, prop), off.st(sel, prop), `${sel} ${prop}`);
  }
  assert.notEqual(on.st('.gear', 'display'), 'none');
});

// A phone's status bar (wizard-ux issue 3174): the Look's frame starts below the shell's top inset (--safe-t: iOS
// env(safe-area-inset-top) or the Android app's --nat-t), as Classic's own Home does; the browser run with a simulated
// inset is tests/qa-looks.cjs (phone).
test('the Look\'s frame starts below the status bar; the strip above is the Look\'s background', () => {
  const doc = createDocument();
  doc.body.innerHTML = '<div class="wos-look"><iframe class="wos-look-frame"></iframe></div>';
  const st = (sel, prop) => cascade(doc.querySelector(sel), [read('web/core/looks.css')])[prop]?.value ?? '';
  assert.equal(st('.wos-look-frame', '--lk-top'), 'var(--safe-t, env(safe-area-inset-top, 0px))');
  assert.equal(st('.wos-look-frame', 'inset'), 'var(--lk-top) 0 auto');
  assert.equal(st('.wos-look-frame', 'height'), 'calc(100% - var(--lk-top))');
  assert.equal(st('.wos-look', 'background'), 'var(--bg)');
});
