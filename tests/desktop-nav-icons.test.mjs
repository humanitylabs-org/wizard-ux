// Phone icons for AI Chats and Messages in the desktop's Apps column (humanitylabs-org/wizard-ux#2936, switch
// wizard/desktop-nav-icons, off by default). Runs the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs) with
// the real core/phone-bar.js loaded, so the rows are the ones desktop-tabs.js draws. On: AI Chats (its wide row and a
// second Chats desk's row) and the first-party Messages row draw the phone bar's own shapes (phoneBar.navMask, one
// source) on the same tiles and colours, and that row reads Messages in its label, tooltip and accessible name where the
// box still calls it Messenger (pinned, and open unpinned); an owner's own name, another app called Messenger from
// another repo and every other row are left alone. Off: drawn as before. The browser run (collapsed and expanded,
// dark and light skins, 1x and 2x, the switch flipped live) is tests/qa-desktop-nav-icons.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { El, deskWorld, layout, root } from './fixtures/ai-apps-world.mjs';

const SWITCH = 'wizard/desktop-nav-icons';
// the real phone bar, as desktop.html loads it (window.WizCore.phoneBar)
function phoneBar() {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String, encodeURIComponent };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(readFileSync(new URL('web/core/phone-bar.js', root), 'utf8'), ctx);
  return ctx.window.WizCore.phoneBar;
}
const PB = phoneBar();

async function column({ on = false, name = 'Messenger', repo = 'humanitylabs-org/wizard-messenger', pins = ['messenger', 'mail'], open = false } = {}) {
  const { w, store } = deskWorld();
  const apps = [{ id: 'messenger', name, repo, url: '/messenger/' }, { id: 'mail', name: 'Mail' }, { id: 'notes', name: 'Notes' }];
  w.api.apps.list = () => apps.map(a => ({ ...a }));
  if (open) w.st.desks.push({ desk: 9, id: 'messenger', name }, { desk: 10, id: 'wizard', name: 'Chats' });
  store.pins = pins;
  const had = globalThis.WizCore?.phoneBar;
  globalThis.WizCore ||= {}; globalThis.WizCore.phoneBar = PB;
  const stage = new El('div'); stage.id = 'stage'; w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  if (on) w.html.setAttribute('data-tweaks', 'wizard/image-zoom ' + SWITCH);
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

test('switch off: the Apps column is drawn as before', async () => {
  const c = await column({ open: true });
  try {
    assert.equal(sg(c.glyph(c.vChats())), '', 'AI Chats keeps the old glyph');
    assert.match(c.glyph(c.vChats()).className, /\bsg-chats\b/);
    for (const r of c.rows()) assert.equal(sg(c.glyph(r)), '', r.getAttribute('data-app') + ': no new shape');
    assert.deepEqual(words(c.row('messenger')), ['Messenger', 'Messenger', 'Messenger, pinned']);
  } finally { c.done(); }
});

test('switch on: AI Chats and Messages wear the phone shapes, Messages is named Messages, the rest unchanged', async () => {
  const c = await column({ on: true });
  try {
    assert.equal(sg(c.glyph(c.vChats())), PB.navMask('chats'), 'AI Chats: the robot bubble');
    const m = c.row('messenger'), t = m.querySelector('.aad-tile');
    assert.equal(sg(c.glyph(m)), PB.navMask('slot'), 'Messages: the two bubbles');
    const off = await column(); off.done();
    assert.equal(t.style.getPropertyValue('--c'), off.row('messenger').querySelector('.aad-tile').style.getPropertyValue('--c'), 'on its own tile colour, as with the switch off');
    assert.match(t.className, /\baad-tile is-vt\b/);
    assert.deepEqual(words(m), ['Messages', 'Messages · not open', 'Messages, pinned, not open']);
    const mail = c.row('mail');
    assert.equal(sg(c.glyph(mail)), '', 'Mail keeps its own icon');
    assert.deepEqual(words(mail), ['Mail', 'Mail', 'Mail, pinned']);
    const ids = x => x.rows().map(r => r.getAttribute('data-app') + (r.getAttribute('data-desk') || ''));
    assert.deepEqual(ids(c), ids(off), 'the same rows in the same order as with the switch off');
    assert.equal(ids(c)[0], 'messenger');
  } finally { c.done(); }
});

test('switch on: Messages open but not pinned, and a second Chats desk, take the same shapes and name', async () => {
  const c = await column({ on: true, pins: [], open: true });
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

test('switch on: an owner\'s own name stays, and another repo\'s Messenger is neither renamed nor given the glyph', async () => {
  const own = await column({ on: true, name: 'Family chat' });
  try {
    assert.equal(own.row('messenger').querySelector('.aad-vtn').textContent, 'Family chat');
    assert.equal(sg(own.glyph(own.row('messenger'))), PB.navMask('slot'));
  } finally { own.done(); }
  const fb = await column({ on: true, repo: 'someone/facebook-messenger' });
  try {
    assert.deepEqual(words(fb.row('messenger')), ['Messenger', 'Messenger · not open', 'Messenger, pinned, not open']);
    assert.equal(sg(fb.glyph(fb.row('messenger'))), '');
  } finally { fb.done(); }
});
