// wizard-ux issue 2363: an app's short name (wizard.md short_name, carried by apps.json and the Agent Service's
// GET /wizard/v1/apps) is what the bottom bar's tiles say while the switch wizard/app-short-names is on, so
// "WizardOS Tracker" reads "Tracker" instead of "WizardOS Tr…". Runs the real core/apps.js and core/phone-bar.js in
// node:vm against a fake page. The browser run is tests/qa-app-short-names.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const appsSrc = readFileSync(new URL('../web/core/apps.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const SW = 'wizard/app-short-names';

function page(apps, tweaks = '') {
  const store = new Map([['wux.apps.v1', JSON.stringify(apps.map(a => ({ url: `/${a.id}/`, source: 'apps.json', kind: 'wizard', ...a })))]]);
  const root = { dataset: { tweaks } };
  const win = {
    WizCore: {}, location: { origin: 'http://x', pathname: '/' }, document: { readyState: 'loading', documentElement: root },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  };
  const ctx = { window: win, document: { addEventListener() {}, hidden: false, documentElement: root }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    localStorage: win.localStorage, location: win.location, addEventListener() {}, fetch: async () => ({ ok: false }), setTimeout, clearTimeout, console, JSON, Object, String };
  ctx.self = win; ctx.globalThis = ctx; win.window = win;
  vm.createContext(ctx); vm.runInContext(appsSrc, ctx); vm.runInContext(barSrc, ctx);
  const { APP } = win.WizCore.apps('mobile');
  return { win, APP, root, PB: win.WizCore.phoneBar };
}
const APPS = [
  { id: 'wizardos-tracker', name: 'WizardOS Tracker', short_name: 'Tracker' },
  { id: 'messenger', name: 'Messenger' },
  { id: 'youtube-music', name: 'YouTube Music Library' },
  { id: 'spaced', name: 'Spaced Out App', short_name: '  Spaced   Out ' },
  { id: 'too-long', name: 'Too Long', short_name: 'A name far too long for any tab' },
  { id: 'two-lines', name: 'Two Lines', short_name: 'Two\nlines' },
  { id: 'listed', name: 'Listed', short_name: ['Tracker'] },
];
const words = html => [...html.matchAll(/<span class="sec-nm">([^<]+)</g)].map(m => m[1]);

test('the app list keeps a valid short name and drops a malformed one, never the app', () => {
  const { APP } = page(APPS);
  assert.equal(APP['wizardos-tracker'].shortName, 'Tracker');
  assert.equal(APP['wizardos-tracker'].name, 'WizardOS Tracker');
  assert.equal(APP.spaced.shortName, 'Spaced Out');
  for (const id of ['messenger', 'youtube-music', 'too-long', 'two-lines', 'listed']) {
    assert.ok(APP[id], id + ' is still listed');
    assert.equal(Object.hasOwn(APP[id], 'shortName'), false, id);
  }
});

test('short names: the bar says Tracker, its spoken name stays WizardOS Tracker; no short name keeps the name', () => {
  const { APP, PB } = page(APPS, SW);
  const CHATS_APP = { id: 'wizard', name: 'Chats' };
  const { left, right } = PB.html(PB.tiles({ CHATS_APP, slotApp: APP['wizardos-tracker'], isPinned: true, appsApp: APP['youtube-music'] }), {});
  assert.deepEqual(words(left + right), ['Home', 'Agents', 'Tracker', 'YouTube Music Library']);
  assert.match(right, /data-sec="slot" aria-label="WizardOS Tracker"/);
  // Messenger not pinned: the slot is still Messages; Home and Agents as they were
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: APP.messenger, appsApp: APP['wizardos-tracker'] }), {});
  assert.deepEqual(words(m.left + m.right), ['Home', 'Agents', 'Messages', 'Tracker']);
  assert.match(m.right, /data-sec="apps" aria-label="WizardOS Tracker"/);
});

test('switch off: the short name goes, the filled bar stays, markup for markup', () => {
  const on = page(APPS, SW), off = page(APPS, '');
  const CHATS_APP = { id: 'wizard', name: 'Chats' };
  const draw = p => JSON.parse(JSON.stringify(p.PB.html(p.PB.tiles({ CHATS_APP, slotApp: p.APP['wizardos-tracker'], isPinned: true, appsApp: p.APP.notes || p.APP.messenger }), { here: 'slot' })));
  const o = draw(off);
  assert.deepEqual(words(o.left + o.right), ['Home', 'Agents', 'WizardOS Tracker', 'Messenger']);
  // today's markup: the same tiles with the full name, whatever short names the apps declare
  const plain = page(APPS.map(({ short_name, ...a }) => a), SW);
  assert.deepEqual(draw(plain), o);
  assert.notDeepEqual(draw(on), o);
  // flipping the page's switch changes the words at the next paint
  on.root.dataset.tweaks = '';
  assert.deepEqual(draw(on), o);
});
