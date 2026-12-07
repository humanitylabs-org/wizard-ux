import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { parseCss, cascade } from './fixtures/mini-css.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { scoped } from './fixtures/r5B-parts.mjs';
import { appClient } from './fixtures/app-client-harness.mjs';

// The shared app kit (James, 23 Oct 2026): one live wizard-ui.css served by the shell, skins layered after the app.
const kit = readFileSync(new URL('../web/kit/wizard-ui.css', import.meta.url), 'utf8');
const client = readFileSync(new URL('../web/core/app-client.js', import.meta.url), 'utf8');

// The real kit stylesheet through a small cascade (tests/fixtures/mini-css.mjs), on the markup an app writes.
const kitRules = parseCss(kit);
function kitEl(html, pick, media = () => false) { const doc = createDocument(); doc.body.innerHTML = html; return cascade(doc.body.querySelector(pick), kitRules, { media }); }
const values = won => Object.fromEntries(Object.entries(won).map(([k, v]) => [k, v.value]));

test('kit is look-only and names the real chat', () => {
  const row = values(kitEl('<div class="wz-app"><div class="wz-field-row"></div></div>', '.wz-field-row')), compose = values(kitEl('<div class="wz-app"><form class="wz-compose"></form></div>', '.wz-compose'));
  assert.equal(row.display, 'flex'); assert.deepEqual(compose, row, 'legacy class names keep their look');
  assert.doesNotMatch(kit, /\.ch-compose|composer:/i);
  // An app opens the real chat through the SDK instead of drawing its own composer (WizardApp.nav.openThread).
  const shell = []; const c = appClient({ service: { nav: { openThread: (id, o) => { shell.push([id, o]); return true; } } } });
  c.api.nav.openThread('s1', { draft: 'hi' }); assert.equal(shell.length, 1); assert.equal(shell[0][0], 's1');
});

// The app client's real skin layer (web/core/app-client.js skinSource + syncSkinLayer) in an app page framed by a
// mini-dom shell page.
function framedApp(vendored = '<link rel="stylesheet" href="vendor/wizard-ui.css">', globals = {}) {
  const shell = scoped(createDocument({ url: 'https://box.test/wizard-os-home/' })), page = scoped(createDocument({ url: 'https://box.test/wizard-music/' }));
  shell.head.innerHTML = '<link rel="stylesheet" href="/wizard-os-home/styles.css"><link rel="stylesheet" href="/wizard-os-home/core/skins.css?v=3"><link rel="stylesheet" data-skin-pkg="grove" href="/wizard-os-home/skins/grove/skin.css"><link rel="stylesheet" data-skin-pkg="old" disabled href="/wizard-os-home/skins/old/skin.css"><style id="wosMySkin">.wz-btn{color:red}</style>';
  for (const l of shell.head.querySelectorAll('link')) l.href = 'https://box.test' + l.getAttribute('href');
  page.head.innerHTML = vendored + '<style class="own">.app{}</style>';
  for (const l of page.head.querySelectorAll('link')) l.href = new URL(l.getAttribute('href'), 'https://box.test/wizard-music/').href;
  const cut = between(client, "  const KIT = '/wizard-os-home/kit/wizard-ui.css'", '  function applyTheme(a, layer) {');
  const ctx = runRecording(`${cut}\nthis.syncSkinLayer = syncSkinLayer;`, { document: page, parent: { document: shell }, location: new URL('https://box.test/wizard-music/'), opaque: false, URL, fetch: undefined, ...globals });
  const heads = () => page.head.children.map(n => n.dataset.wzShared ? `${n.dataset.wzShared}:${new URL(n.href).pathname}` : n.localName === 'style' ? (n.dataset.wzMySkin !== undefined ? `mine:${n.textContent}` : 'own') : 'wzSkinLayer' in n.dataset ? `layer:${new URL(n.href).pathname}` : `vendored${n.disabled ? ':off' : ''}`);
  return { shell, page, ctx, heads };
}
const settle = () => new Promise(r => setTimeout(r, 0));
const loadShared = a => { for (const l of a.page.head.querySelectorAll('[data-wz-shared]')) for (const h of l.listeners.load || []) h.f(); };
test('hosted apps swap the vendored kit and layer the active skin after their own styles', async () => {
  const a = framedApp();
  assert.equal(a.ctx.syncSkinLayer(), true);
  assert.deepEqual(a.heads(), ['vendored', 'tokens:/wizard-os-home/kit/wizard-tokens.css', 'kit:/wizard-os-home/kit/wizard-ui.css', 'own', 'layer:/wizard-os-home/core/skins.css', 'layer:/wizard-os-home/skins/grove/skin.css', 'mine:.wz-btn{color:red}'],
    'the shared kit beside the vendored one; core/skins.css, enabled skin packages, then My skin, after the app\'s own styles (a disabled package is not mirrored)');
  loadShared(a); await settle();
  assert.equal(a.heads()[0], 'vendored:off', 'the vendored copy goes once the shared kit and tokens load');
  a.shell.querySelector('[data-skin-pkg="grove"]').setAttribute('disabled', ''); a.shell.getElementById('wosMySkin').remove();
  a.ctx.syncSkinLayer(); assert.deepEqual(a.heads().slice(3), ['own', 'layer:/wizard-os-home/core/skins.css'], 'a skin change follows: gone package and My skin leave');
  // Every appearance push re-syncs the layer (applyTheme, framed).
  const synced = [], apply = runRecording(`${block(client, '  function applyTheme(a, layer) {')}\nthis.applyTheme = applyTheme;`, { VERSION: 1, TOKENS: ['bg'], PANEL_TOKENS: [], okToken: v => typeof v === 'string', framed: true, currentTheme: null, syncSkinLayer: l => synced.push(l), document: { documentElement: { style: { setProperty() {}, removeProperty() {} }, dataset: {}, setAttribute() {} } }, window: {}, themes: [], notify() {}, dispatchEvent() {}, CustomEvent: class {} });
  for (const revision of [1, 2]) assert.equal(apply.applyTheme({ version: 1, revision, presentation: 'window', colorScheme: 'dark', skin: 'grove', tokens: { bg: '#000' } }, { n: revision }), true);
  assert.deepEqual(synced.map(l => l.n), [1, 2]);
});

// wizard-ux#2523: the kit is swapped whatever the app named its copy. Money, SimpleFIN and the account pages vendor the
// kit's layout rules as wizard-layout.css, Google vendors the kit itself as ui.css; their old see-through sheets won.
test('hosted apps swap every vendored copy of the kit, under any name, and keep their own styles', async () => {
  const a = framedApp('<link rel="stylesheet" href="wizard-ui.css"><link rel="stylesheet" href="wizard-layout.css"><link rel="stylesheet" href="styles.css">');
  a.ctx.syncSkinLayer(); loadShared(a); await settle();
  assert.deepEqual(a.heads().slice(0, 5), ['vendored:off', 'tokens:/wizard-os-home/kit/wizard-tokens.css', 'kit:/wizard-os-home/kit/wizard-ui.css', 'vendored:off', 'vendored'],
    'the live kit goes after the first copy; wizard-ui.css and wizard-layout.css go off, the app\'s styles.css stays');
  const only = framedApp('<link rel="stylesheet" href="wizard-layout.css"><link rel="stylesheet" href="styles.css">');
  only.ctx.syncSkinLayer(); loadShared(only); await settle();
  assert.deepEqual(only.heads().slice(0, 4), ['vendored:off', 'tokens:/wizard-os-home/kit/wizard-tokens.css', 'kit:/wizard-os-home/kit/wizard-ui.css', 'vendored'], 'a kit vendored only as wizard-layout.css is swapped too');
  const files = { '/wizard-music/ui.css': '/* Wizard UI kit for generated apps (style/ canonical source, v1).\n */\n.wz-sheet{}', '/wizard-music/styles.css': '/* Wizard UI kit */', '/wizard-music/music-ui.css': '/* Music */\n.wz-sheet{background:red}', '/elsewhere.css': '/* Wizard UI kit */' };
  const fetched = [], fetch = async u => { fetched.push(new URL(u).pathname); return { ok: true, text: async () => files[new URL(u).pathname] || '' }; };
  const named = framedApp('<link rel="stylesheet" href="ui.css"><link rel="stylesheet" href="music-ui.css"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="https://cdn.test/elsewhere.css">', { fetch });
  named.ctx.syncSkinLayer(); await settle();
  assert.deepEqual(fetched.sort(), ['/wizard-music/music-ui.css', '/wizard-music/ui.css'], 'only same-origin sheets named like a kit copy are read (never styles.css), once each');
  loadShared(named); await settle();
  assert.deepEqual(named.heads().slice(0, 6), ['vendored:off', 'tokens:/wizard-os-home/kit/wizard-tokens.css', 'kit:/wizard-os-home/kit/wizard-ui.css', 'vendored', 'vendored', 'vendored'],
    'ui.css that opens with the kit\'s own comment is the kit; music-ui.css (the app\'s own), styles.css and another origin\'s sheet stay');
  named.ctx.syncSkinLayer(); await settle(); assert.equal(fetched.length, 2, 'a later appearance push reads nothing again');
  assert.equal(named.page.head.querySelectorAll('[data-wz-shared="kit"]').length, 1, 'one live kit');
  // wizard-layout.css goes off hosted only because the live kit carries every rule of the vendored layout file (v0, as
  // Money, SimpleFIN and the account pages vendor it): the app keeps its layout.
  const carried = sel => kitRules.some(r => r.selectors.includes(sel));
  for (const sel of ['.wz-app', '.wz-scroll', '.wz-grid', '.wz-prose', '.wz-pill', '.wz-pill.ok', '.wz-pill.warn', '.wz-pill.off', '.wz-sheet', '.wz-sheet-x', '.wz-sheet-grip'])
    assert.ok(carried(sel), `the live kit carries ${sel}`);
  assert.equal(kitEl('<main class="wz-app"></main>', '.wz-app').container?.value, 'wz-app / inline-size', 'the layout columns follow the window');
  assert.equal(kitEl('<main class="wz-app"><div class="wz-scroll"></div></main>', '.wz-scroll', m => m === '@container wz-app (min-width: 600px)')['--wz-gutter']?.value, '20px', 'and the gutter grows with it');
});

// wizard-ux#2523: the opaque panel colours ride with the theme; an older shell that does not send them leaves the app's
// own fallback in place.
test('the app client applies the opaque panel tokens when the shell sends them', () => {
  const set = new Map(), apply = runRecording(`${between(client, "  const PANEL_TOKENS", "  const KIT = ")}\n${block(client, '  function applyTheme(a, layer) {')}\nthis.applyTheme = applyTheme;`, { VERSION: 1, TOKENS: ['bg'], framed: false, currentTheme: null, document: { documentElement: { style: { setProperty: (k, v) => set.set(k, v), removeProperty: k => set.delete(k) }, dataset: {}, setAttribute() {} } }, window: {}, themes: [], notify() {}, dispatchEvent() {}, CustomEvent: class {} });
  const theme = (revision, tokens) => apply.applyTheme({ version: 1, revision, presentation: 'window', colorScheme: 'dark', skin: 'nebula', tokens: { bg: '#000', ...tokens } });
  assert.equal(theme(1, { panel: 'rgb(20 17 28)', 'panel-raised': 'rgb(38 35 46)' }), true);
  assert.equal(set.get('--wz-panel'), 'rgb(20 17 28)'); assert.equal(set.get('--wz-panel-raised'), 'rgb(38 35 46)');
  assert.equal(theme(2, {}), true, 'a theme without panel tokens (an older shell) still applies');
  assert.equal(set.has('--wz-panel'), false, 'and leaves the app\'s own --wz-panel fallback');
  assert.equal(theme(3, { panel: 'red;}x{', 'panel-raised': 'url(x)' }), true); assert.equal(set.has('--wz-panel'), false, 'a bad panel value is never applied');
});

// App design rules v0 (wizard-os#265, style/APP-DESIGN-RULES.md): the window is the page, one sheet that closes five ways.
test('kit follows the app design rules: no frame cap, container columns, the one sheet', () => {
  const frame = kitEl('<main class="wz-app"></main>', '.wz-app');
  assert.equal(frame['max-width'], undefined, 'rule 1: no max-width on the app frame');
  assert.equal(frame.container?.value, 'wz-app / inline-size', 'rule 2: layout follows the window, not the device');
  const grid = media => kitEl('<main class="wz-app"><div class="wz-grid"></div></main>', '.wz-grid', media)['grid-template-columns']?.value;
  assert.equal(grid(() => false), '1fr'); assert.equal(grid(m => m === '@container wz-app (min-width: 600px)'), 'repeat(2, minmax(0, 1fr))', 'two columns in a wide window');
  const sheet = media => kitEl('<dialog class="wz-sheet"></dialog>', '.wz-sheet', media).width?.value;
  assert.equal(sheet(() => false), 'min(520px, calc(100% - 24px))'); assert.equal(sheet(m => m === '@media (max-width: 599px)'), '100%', 'narrow windows get a bottom sheet');
  // The real sheet script (web/kit/wizard-sheet.js): grip and × added, closes by ×, Back and a swipe down on the grip.
  const doc = scoped(createDocument()), window = {};
  runRecording(readFileSync(new URL('../web/kit/wizard-sheet.js', import.meta.url), 'utf8'), { window });
  const mk = () => { const d = doc.createElement('dialog'); d.className = 'wz-sheet'; d.innerHTML = '<h2>T</h2>'; d.showModal = () => { d.open = true; }; d.close = () => { d.open = false; d.dispatchEvent({ type: 'close' }); }; doc.body.appendChild(d); return d; };
  const d1 = window.WzSheet.open(mk()); assert.equal(d1.open, true);
  assert.deepEqual(d1.children.map(c => c.className), ['wz-sheet-grip', 'wz-sheet-x', ''], 'grip and × added');
  d1.querySelector('.wz-sheet-x').click(); assert.equal(d1.open, false, '× closes');
  const d2 = window.WzSheet.open(mk()), d3 = window.WzSheet.open(mk());
  assert.equal(window.__wizardCloseOverlay(), true); assert.equal(d3.open, false); assert.equal(d2.open, true, 'Back closes the top sheet first');
  const grip = d2.querySelector('.wz-sheet-grip'); grip.setPointerCapture = () => {};
  const drag = dy => { for (const [type, y] of [['pointerdown', 0], ['pointermove', dy], ['pointerup', dy]]) grip.dispatchEvent({ type, clientY: y, pointerId: 1 }); };
  drag(40); assert.equal(d2.open, true, 'a short drag springs back'); drag(90); assert.equal(d2.open, false, 'swipe down on the grip closes');
  assert.equal(window.__wizardCloseOverlay(), false, 'nothing left open');
});

// Browser boundary (wizard-os#133): a sandboxed app cannot read the shell, so the layer comes with the theme. The app
// takes only same-origin stylesheet paths and a bounded My skin.
test('sandboxed app: the skin layer comes from the theme message, same-origin .css paths only', () => {
  const src = client.slice(client.indexOf('  function skinSource(layer) {'), client.indexOf('  function syncSkinLayer(layer) {'));
  const origin = 'https://box.example.ts.net';
  const g = { URL, opaque: true, location: { origin }, parent: { get document() { throw new Error('cross-origin'); } } };
  vm.createContext(g); vm.runInContext(src, g);
  const out = v => JSON.parse(JSON.stringify(g.skinSource(v)));
  assert.equal(g.skinSource(undefined), null, 'no layer: nothing to mirror, never reads the parent');
  assert.deepEqual(out({ sheets: ['/wizard-os-home/core/skins.css', '/wizard-os-home/skins/grove/skin.css?v=2', '/wizard-os-home/core/skins.css',
    'https://evil.example/x.css', '//evil.example/x.css', '/wizard-os-home/core/app.js', 7], mine: '.wz-btn{color:red}' }), {
    want: [origin + '/wizard-os-home/core/skins.css', origin + '/wizard-os-home/skins/grove/skin.css?v=2'], css: '.wz-btn{color:red}' });
  assert.equal(out({ sheets: [], mine: 'x'.repeat(65537) }).css, '', 'an oversized My skin is dropped');
  g.opaque = false;
  assert.equal(g.skinSource({ sheets: ['/wizard-os-home/core/skins.css'] }), null, 'same-origin apps read their parent, never the message');
});
