// Smaller phone bar icons (switch wizard/phone-bar-compact, wizard-ux issue 2834, Robert, 11 Dec 2026: "The icons are
// way too large now. Revert them."). The real core/phone-bar.js markup cascaded through the real
// web/core/phone-sections.css and the switch's tweak.css: with the switch off the big bar (wizard-os issue 1223) is
// unchanged; with it on the tiles take the filled bar's sizes again (24 px icon box, .65625rem names), the iPhone strip
// rule in James's skins is undone, the AI chats badge keeps its pull-in for the 24 px bubble, both badges stay at one
// height and a long name keeps its one line in a type sized from its length. The browser run that measures this at 320,
// 393 and 412 px against the shell from just before the big icons is tests/qa-phone-bar-compact.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/phone-bar-compact';
const css = read('web/core/phone-sections.css') + '\n' + read(`web/tweaks/${ID}/tweak.css`);

function bar({ on, ios = false, pinned = false } = {}) {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('web/core/phone-bar.js'), ctx);
  const PB = ctx.window.WizCore.phoneBar;
  const slotApp = pinned ? { id: 'youtube-music', name: 'YouTube Music', url: '/youtube-music/' } : { id: 'messenger', name: 'Messenger', url: '/messenger/' };
  const m = PB.html(PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' }, slotApp, isPinned: pinned, badge: id => ({ wizard: '3', messenger: '12' })[id] || '' }), { here: 'chats' });
  const doc = createDocument(), root = doc.documentElement;
  root.setAttribute('data-shell', 'phone'); root.setAttribute('data-skin', 'nebula');
  if (ios) root.setAttribute('data-phone-nav-ios', '');
  if (on) root.setAttribute('data-tweaks', `wizard/smart-inbox ${ID}`);
  doc.body.innerHTML = `<div id="device" class="device"><div id="dock" class="dock" data-sections="1"><div class="sec-side left">${m.left}</div><div id="orbWrap" class="orb-wrap"></div><div class="sec-side right">${m.right}</div></div></div>`;
  const el = sel => doc.querySelector('#dock ' + sel);
  const st = (sel, p) => cascade(el(sel), css)[p]?.value ?? '';
  return { el, st };
}

test('switch off: the big bar is unchanged', () => {
  const b = bar({ on: false });
  assert.equal(b.st('.sec-tile[data-sec="home"] > .dsg', 'flex'), '0 1 clamp(24px, 45cqi, 36px)');
  assert.match(b.st('.sec-tile[data-sec="home"] > .sec-nm', 'font-size'), /^min\(clamp\(\.6875rem, 16\.5cqi, \.875rem\)/);
  assert.equal(b.st('.sec-tile[data-sec="home"]', 'padding'), '2px 1px 1px');
  assert.equal(bar({ on: false, ios: true }).st('.sec-side.left', 'margin-bottom'), 'calc(-28px + 2px)');
});

test('switch on: 24 px icons and .65625rem names, as before the big icons', () => {
  const b = bar({ on: true });
  for (const sec of ['home', 'chats', 'slot', 'apps']) {
    const ic = `.sec-tile[data-sec="${sec}"] > .dsg`;
    assert.equal(b.st(ic, 'width'), '24px', `${sec}: 24 px icon box`);
    assert.equal(b.st(ic, 'height'), '24px', `${sec}: 24 px icon box`);
    assert.equal(b.st(ic, 'flex'), 'none', `${sec}: the icon box does not grow`);
    assert.equal(b.st(ic + ' > svg', 'width'), '24px', `${sec}: the drawing in its box`);
    assert.equal(b.st(`.sec-tile[data-sec="${sec}"] > .sec-nm`, 'font-size'), 'min(.65625rem, max(.5rem, calc(150cqi / var(--nm-n, 1))))', `${sec}: a 10.5 px name, smaller only when long`);
    assert.equal(b.st(`.sec-tile[data-sec="${sec}"]`, 'padding'), '13.4px 2px 0', `${sec}: the filled bar's tile`);
    assert.equal(b.st(`.sec-tile[data-sec="${sec}"]`, 'padding-inline'), '1px', `${sec}: 1 px sides, room for a long name`);
  }
  assert.equal(b.st('.sec-side.left', 'margin-bottom'), '0', 'the sides keep the bar\'s own bottom');
  assert.equal(bar({ on: true, ios: true }).st('.sec-side.left', 'margin-bottom'), '0', 'iPhone in James\'s skins: no stretch into the bottom strip');
});

test('switch on: both badges at one height, AI chats pulled in for the 24 px bubble', () => {
  const b = bar({ on: true });
  assert.equal(b.st('.sec-tile[data-sec="chats"] > .sec-bg', 'top'), '7.9px');
  assert.equal(b.st('.sec-tile[data-sec="slot"] > .sec-bg', 'top'), '7.9px');
  assert.match(b.st('.sec-tile[data-sec="chats"] > .sec-bg', 'translate'), /^min\(-1\.1px, calc\(100cqi \+ 2px /);
});

test('switch on: a pinned long name keeps its one line', () => {
  const b = bar({ on: true, pinned: true });
  const nm = b.el('.sec-tile[data-sec="slot"] > .sec-nm');
  assert.equal(nm.textContent.trim(), 'YouTube Music');
  assert.equal(b.st('.sec-tile[data-sec="slot"] > .sec-nm', 'white-space'), 'nowrap');
  assert.equal(b.st('.sec-tile[data-sec="slot"]', 'container-type'), 'inline-size', 'the tile measures its name against its own width');
});
