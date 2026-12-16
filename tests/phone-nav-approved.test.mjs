// Approved phone navigation (humanitylabs-org/wizard-ux#2901, on for everyone since 14 Dec 2026): core/phone-bar.js,
// run in node:vm against a fake page. The four tiles always draw the approved flat shapes (data-pbf-nav) and the orb
// wears the same shape in white. The browser run (sizes against the approved crop, the robot against its reference
// mask, the aura, taps) is tests/qa-phone-nav-approved.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core(tweaks = '') {
  const el = { dataset: tweaks ? { tweaks } : {} };
  const ctx = { window: { WizCore: {} }, document: { documentElement: el }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return { PB: ctx.window.WizCore.phoneBar, el };
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const bar = PB => PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: app('wizard-mail', 'Mail'), badge: id => ({ wizard: '12', messenger: '3' })[id] || '' }), { here: 'apps' });
const glyph = (m, n) => (m.left + m.right).match(new RegExp(`data-pbf="${n}"[^>]*>(.*?)</svg></span>`))[1];

test('robot AI Chats, double Messages, the hat in place, flat in the tile colour; names and badges kept', () => {
  const m = bar(core('wizard/image-zoom').PB), all = m.left + m.right;
  assert.deepEqual([...all.matchAll(/data-pbf="(\w+)" data-pbf-nav=""/g)].map(x => x[1]), ['home', 'chats', 'slot']);
  for (const n of ['home', 'chats', 'slot']) {
    const g = glyph(m, n);
    assert.match(g, /^<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><path [^>]*\/><\/g>$/, `${n}: one flat path`);
    assert.doesNotMatch(g, /linearGradient|<img|<image/, `${n}: no sheen, no picture`);
  }
  const d = n => glyph(m, n).match(/ d="([^"]+)"/)[1];
  assert.equal(d('chats').split('Z').length - 1, 6, 'robot: antenna ball, stem, body, tail, two eye holes');
  // the eye holes are drawn the other way round (sweep 0), so the nonzero fill leaves them open
  assert.equal([...d('chats').matchAll(/A[\d.]+ [\d.]+ 0 1 0 /g)].length, 4);
  assert.equal(d('slot').split('Z').length - 1, 3, 'Messages: the rear bubble\'s short tail (wizard-ux issue 3024), the rear bubble and the front one');
  assert.match(glyph(m, 'home'), /transform="translate\(\.12 -2\.021\) scale\(\.99\)"/);
  assert.deepEqual([...all.matchAll(/<span class="sec-nm">([^<]+)</g)].map(x => x[1]), ['Home', 'AI Chats', 'Messages', 'Mail']);
  assert.match(m.left, /<b class="sec-bg">12<\/b>/); assert.match(m.right, /<b class="sec-bg">3<\/b>/);
  assert.match(m.right, /data-sec="apps" aria-label="Mail" aria-current="page"/);
});

test('the orb wears the lit tile\'s approved shape in white', () => {
  const { PB } = core();
  const on = PB.orbShape('chats');
  assert.match(on, /data-orb-glyph=""><g fill="white" stroke="none"><path d="M10\.337 1\.722/);
  assert.equal(PB.orbOf(PB.tiles({ CHATS_APP }).chats.icon), on, 'a tile\'s icon as the orb draws it');
});
