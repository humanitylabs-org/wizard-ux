// Switch wizard/orb-home-chats-icon (wizard-ux issue 2642, off by default): at rest on Home or in AI chats the phone
// orb wears the lit tile's own icon (Home's hat, AI chats' bubble), drawn white, instead of the mic; off, the mic stays
// (#2580). Runs the real core/phone-bar.js and the real app-desks.js paintOrbApp (tests/fixtures/phone-dock-harness.mjs)
// in node:vm. The browser walk at 320/393/412 px in two skins is tests/qa-orb-home-chats-icon.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { phoneDock } from './fixtures/phone-dock-harness.mjs';

const ID = 'wizard/orb-home-chats-icon';
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function bar(src = barSrc) {
  const ctx = { window: { WizCore: {}, WizSigil: { of: () => ({ color: '#123' }), html: () => '<i class="sgi sg-apps"></i>' } }, document: { documentElement: { dataset: {} } },
    localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.window.WizCore.phoneBar;
}
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const paths = h => [...h.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
// the orb at rest (Home desk, nothing in front) with `section` the lit tile
function rest(section, { tweaks = ID, PB = bar() } = {}) {
  const d = phoneDock({ idx: 0, count: 2, apps: [1], phoneBar: PB, section, tweaks }); d.render();
  return d;
}

test('switch off: Home and AI chats keep the mic (the orb stays empty)', () => {
  for (const sec of ['home', 'chats']) {
    const d = rest(sec, { tweaks: '' });
    assert.equal(d.els.orbApp.innerHTML, '', sec);
    assert.equal(d.els.orbApp.attrs['data-orb-rest'], undefined, sec);
  }
});

test('switch on: the orb draws the lit Home or AI chats tile\'s own shape, in white, and a tap still talks to Wizard', () => {
  const PB = bar(), t = PB.tiles({ CHATS_APP });
  for (const sec of ['home', 'chats']) {
    const d = rest(sec, { PB }), h = d.els.orbApp.innerHTML;
    assert.ok(paths(t[sec].icon).length, sec + ': the tile draws a shape');
    assert.deepEqual(paths(h), paths(t[sec].icon), sec + ': the same path as the lit tile');
    assert.match(h, /<g fill="white"/, sec + ': white in the orb');
    assert.doesNotMatch(h, /linearGradient|id="/, sec + ': no second gradient id in the page');
    assert.equal(d.els.orbApp.attrs['data-orb-rest'], sec);
    assert.equal(d.els.orbApp.attrs['data-orb-app'], undefined, sec + ': not an app, so a take still goes to Wizard');
  }
});

test('switch on: the Messages or Apps tile lit with nothing in front keeps the mic; an app in front keeps its icon', () => {
  for (const sec of ['slot', 'apps', '']) assert.equal(rest(sec).els.orbApp.innerHTML, '', sec || 'no tile');
  const d = phoneDock({ idx: 1, count: 2, apps: [1], phoneBar: bar(), section: 'apps', tweaks: ID }); d.render();
  assert.equal(d.els.orbApp.innerHTML, '<span class="dsg">1</span>', 'the desk\'s app icon, as before');
  assert.equal(d.els.orbApp.attrs['data-orb-app'], 'app1');
});

test('moving between Home and AI chats repaints the orb at once; a changed bar shape reaches the orb too', () => {
  const PB = bar(), t = PB.tiles({ CHATS_APP }), d = rest('home', { PB });
  d.ctx.section = 'chats'; d.render();
  assert.deepEqual(paths(d.els.orbApp.innerHTML), paths(t.chats.icon));
  d.ctx.section = 'home'; d.render();
  assert.deepEqual(paths(d.els.orbApp.innerHTML), paths(t.home.icon));
  const old = /chats: '<path d="([^"]+)"/.exec(barSrc)[1], next = 'M3 3H21V17H8L3 21Z';
  assert.deepEqual(paths(rest('chats', { PB: bar(barSrc.replace(old, next)) }).els.orbApp.innerHTML), [next]);
});
