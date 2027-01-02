// Phone icons for AI Chats and Messages in the desktop's Apps column (humanitylabs-org/wizard-ux#2936), on for
// everyone. Runs the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs) with the real core/phone-bar.js
// loaded, so the rows are the ones desktop-tabs.js draws. AI Chats (its wide row and a second Chats desk's row) and
// the first-party Messages row draw the phone bar's own shapes (phoneBar.navMask, one source) on the same tiles and
// colours, and that row reads Messages in its label, tooltip and accessible name where the box still calls it
// Messenger (pinned, and open unpinned); an owner's own name, another app called Messenger from another repo and
// every other row are left alone. The browser run (collapsed and expanded, dark and light skins, 1x and 2x) is
// tests/qa-desktop-nav-icons.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { El, deskWorld, layout, root } from './fixtures/ai-apps-world.mjs';

// the real phone bar, as desktop.html loads it (window.WizCore.phoneBar)
function phoneBar() {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String, encodeURIComponent };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(readFileSync(new URL('web/core/phone-bar.js', root), 'utf8'), ctx);
  return ctx.window.WizCore.phoneBar;
}
const PB = phoneBar();

async function column({ name = 'Messenger', repo = 'humanitylabs-org/wizard-messenger', pins = ['messenger', 'mail'], open = false } = {}) {
  const { w, store } = deskWorld();
  const apps = [{ id: 'messenger', name, repo, url: '/messenger/' }, { id: 'mail', name: 'Mail' }, { id: 'notes', name: 'Notes' }];
  w.api.apps.list = () => apps.map(a => ({ ...a }));
  if (open) w.st.desks.push({ desk: 9, id: 'messenger', name }, { desk: 10, id: 'wizard', name: 'Chats' });
  store.pins = pins;
  const had = globalThis.WizCore?.phoneBar;
  globalThis.WizCore ||= {}; globalThis.WizCore.phoneBar = PB;
  const stage = new El('div'); stage.id = 'stage'; w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  (await layout()).default(w.api);
  const rows = () => w.html.querySelectorAll('.aad-vt .aad-vtab');
  const row = id => rows().find(r => r.getAttribute('data-app') === id);
  const glyph = n => n.querySelector('.aad-tile .sgi');
  return { w, rows, row, glyph, vChats: () => w.html.querySelector('.aad-vt .aad-vchats'), done: () => { if (had) globalThis.WizCore.phoneBar = had; } };
}
const sg = g => g.style.getPropertyValue('--sg');
const words = r => [r.querySelector('.aad-vtn').textContent, r.title, r.getAttribute('aria-label')];

test('the phone bar hands out its own shapes as a mask: one source for phone and desktop', () => {
  for (const n of ['chats', 'slot']) {
    const m = PB.navMask(n), path = /<path d="([^"]+)"/.exec(PB.orbShape(n))[1];
    assert.match(m, /^url\("data:image\/svg\+xml,/);
    const svg = decodeURIComponent(m.slice('url("data:image/svg+xml,'.length, -2));
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24">/, 'the bar\'s own 24 px box, a vector');
    assert.ok(svg.includes(`d="${path}"`), n + ': the very path the phone bar draws');
  }
  assert.equal(PB.navMask('nope'), '');
});

test('AI Chats and Messages wear the phone shapes, Messages is named Messages, the rest unchanged', async () => {
  const c = await column();
  try {
    assert.equal(sg(c.glyph(c.vChats())), PB.navMask('chats'), 'AI Chats: the robot bubble');
    const m = c.row('messenger'), t = m.querySelector('.aad-tile');
    assert.equal(sg(c.glyph(m)), PB.navMask('slot'), 'Messages: the two bubbles');
    assert.match(t.className, /\baad-tile is-vt\b/);
    assert.deepEqual(words(m), ['Messages', 'Messages · not open', 'Messages, pinned, not open']);
    const mail = c.row('mail');
    assert.equal(sg(c.glyph(mail)), '', 'Mail keeps its own icon');
    assert.deepEqual(words(mail), ['Mail', 'Mail · open', 'Mail, pinned, open']);
    const ids = c.rows().map(r => r.getAttribute('data-app') + (r.getAttribute('data-desk') || ''));
    assert.equal(ids[0], 'messenger');
  } finally { c.done(); }
});

test('Messages open but not pinned, and a second Chats desk, take the same shapes and name', async () => {
  const c = await column({ pins: [], open: true });
  try {
    const m = c.row('messenger');
    assert.ok(m, 'the open row is drawn');
    assert.equal(sg(c.glyph(m)), PB.navMask('slot'));
    assert.ok(m.getAttribute('data-desk'), 'open');
    for (const x of words(m)) assert.match(x, /^Messages\b/);
    const chats = c.row('wizard');
    assert.ok(chats, 'a second Chats desk has its own row');
    assert.equal(sg(c.glyph(chats)), PB.navMask('chats'));
  } finally { c.done(); }
});

test('an owner\'s own name stays, and another repo\'s Messenger is neither renamed nor given the glyph', async () => {
  const own = await column({ name: 'Family chat' });
  try {
    assert.equal(own.row('messenger').querySelector('.aad-vtn').textContent, 'Family chat');
    assert.equal(sg(own.glyph(own.row('messenger'))), PB.navMask('slot'));
  } finally { own.done(); }
  const fb = await column({ repo: 'someone/facebook-messenger' });
  try {
    assert.deepEqual(words(fb.row('messenger')), ['Messenger', 'Messenger · not open', 'Messenger, pinned, not open']);
    assert.equal(sg(fb.glyph(fb.row('messenger'))), '');
  } finally { fb.done(); }
});

// wizard-ux issue 2962 ("the header in the messenger has a different icon"): the open app's top bar (.aad-ptop) draws
// the very icon its Apps column row draws, so Messages' bar shows the two bubbles, not the old house mark; any other
// app's bar keeps its own icon (no shape).
test('the open app\'s top bar wears the same icon as its Apps column row', async () => {
  for (const [repo, want] of [['humanitylabs-org/wizard-messenger', PB.navMask('slot')], ['someone/facebook-messenger', '']]) {
    const c = await column({ repo, open: true });
    try {
      const { w } = c;
      const appDesk = new El('div'); appDesk.className = 'wsp'; w.html.querySelector('#stage').append(appDesk);
      const win = new El('div'); win.className = 'win'; win.dataset.win = 'messenger-0'; appDesk.append(win);
      w.st.route = { home: false, thread: null, view: 'desk', desk: 9 }; w.emit('route', w.st.route); w.run();
      const bar = w.html.querySelector('.aad-ptop .aad-pti .aad-tile .sgi');
      assert.ok(bar, 'the open app\'s bar has an icon');
      assert.equal(sg(bar), want, repo + ': the bar draws the row\'s shape');
      assert.equal(sg(bar), sg(c.glyph(c.row('messenger'))), repo + ': bar and row agree');
      assert.equal(bar.className, c.glyph(c.row('messenger')).className);
    } finally { c.done(); }
  }
  const mail = await column();
  try {
    const t = mail.w.html.querySelector('.aad-vt .aad-vtab[data-app="mail"] .aad-tile .sgi');
    assert.equal(sg(t), '', 'Mail keeps its own icon');
  } finally { mail.done(); }
});

// wizard-ux issue 2962, one rule: core/phone-bar.js appMask says which app wears a bar shape on the desktop (the Apps
// column, the open app's top bar, and the stock window bar a desk shows with two windows, desktop/desktop.js winIco).
test('one rule for the Messages shape: the first-party Messages app only', () => {
  const slot = PB.navMask('slot');
  assert.ok(slot.startsWith('url('), 'the bar has a Messages shape');
  assert.equal(PB.appMask({ id: 'messenger', repo: 'humanitylabs-org/wizard-messenger' }), slot);
  assert.equal(PB.appMask({ id: 'messenger' }), slot, 'no repo known yet: still the first-party app');
  assert.equal(PB.appMask({ id: 'messenger', repo: 'someone/facebook-messenger' }), '', 'another app called Messenger keeps its icon');
  assert.equal(PB.appMask({ id: 'mail' }), '', 'every other app keeps its icon');
  assert.equal(PB.appMask(null), '');
});
