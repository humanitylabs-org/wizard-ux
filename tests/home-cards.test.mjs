// Home cards (humanitylabs-org/wizard-ux#2174, switch wizard/settings-home): the pins follow the owner to every device
// (one Pages file changed by item operation, so two devices editing at once both keep their change), and with the switch
// on Settings lists exactly the new pages, keeps every setting on its page, and puts Pin to Home on every page head.
// Switch off: the page list is today's. Runs the real web/core/home-cards.js and web/core/settings.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const cardsSrc = fs.readFileSync(new URL('../web/core/home-cards.js', import.meta.url), 'utf8');
const settingsSrc = withSettingsParts(fs.readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };

// A fake Agent Service Pages file: versioned, a stale PUT is a 409 carrying the newer text. race(n) holds the next n
// requests until all n arrived, so two devices interleave GET, GET, PUT, PUT.
function pagesBox({ status = 200 } = {}) {
  const box = { text: null, version: 0, log: [], held: 0, waiters: [] };
  const answer = (code, body) => ({ ok: code >= 200 && code < 300, status: code, json: async () => clone(body) });
  box.race = n => { box.held = n; };
  box.req = async (url, init = {}) => {
    const method = init.method || 'GET';
    if (box.held > 0) { box.held--; await new Promise(r => { box.waiters.push(r); if (box.held === 0) box.waiters.splice(0).forEach(f => f()); }); }
    box.log.push(method);
    if (status !== 200) return answer(status, { error: 'forbidden' });
    const cur = box.text == null ? null : String(box.version);
    if (method === 'PUT') {
      const b = JSON.parse(init.body);
      if ((b.version ?? null) !== cur) return answer(409, { error: 'version_conflict', current: { exists: box.text != null, text: box.text, version: cur } });
      box.text = b.text; box.version++; return answer(200, { version: String(box.version) });
    }
    return box.text == null ? answer(404, { error: 'file_not_found' }) : answer(200, { text: box.text, version: cur });
  };
  box.pins = () => box.text == null ? null : JSON.parse(box.text).pins;
  return box;
}
function cardsModule() {
  const ctx = { console, JSON, Promise, Set, Map, Date, setTimeout, clearTimeout, window: {} };
  ctx.window = ctx; ctx.document = undefined;
  vm.runInNewContext(cardsSrc, ctx);
  return ctx.WosHomeCards;
}
function device(box, { local } = {}) {
  const mem = new Map(local ? [['wos.home-cards.v1', JSON.stringify({ pins: local })]] : []);
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  return cardsModule().store({ req: box.req, storage, wait: () => 0 });
}

test('pins: AI and Storage at first, nothing written until the owner changes something', async () => {
  const box = pagesBox(), a = device(box);
  assert.deepEqual([...a.pins()], ['ai', 'storage']);
  await a.read(true);
  assert.deepEqual([...a.pins()], ['ai', 'storage']);
  assert.deepEqual(box.log, ['GET']);
  assert.equal(box.text, null, 'no file until a change');
  a.pin('backups'); await a.save();
  assert.deepEqual(box.pins(), ['ai', 'storage', 'backups']);
  a.unpin('ai'); a.unpin('storage'); a.unpin('backups'); await a.save();
  assert.deepEqual(box.pins(), [], 'unpinning everything is allowed: a blank Home');
  const b = device(box); await b.read(true);
  assert.deepEqual([...b.pins()], [], 'an empty list is kept, never refilled with the defaults');
});

test('item operations: pin keeps its place, move drops before another card, a move of an unpinned card does nothing', () => {
  const { apply } = cardsModule();
  const run = (list, ...ops) => clone(ops.reduce(apply, list));
  assert.deepEqual(run(['ai', 'storage'], { op: 'pin', id: 'ai' }), ['ai', 'storage']);
  assert.deepEqual(run(['ai', 'storage'], { op: 'pin', id: 'backups' }), ['ai', 'storage', 'backups']);
  assert.deepEqual(run(['ai', 'storage', 'backups'], { op: 'move', id: 'backups', before: 'ai' }), ['backups', 'ai', 'storage']);
  assert.deepEqual(run(['ai', 'storage', 'backups'], { op: 'move', id: 'ai', before: '' }), ['storage', 'backups', 'ai']);
  assert.deepEqual(run(['ai', 'storage'], { op: 'move', id: 'backups', before: 'ai' }), ['ai', 'storage']);
  assert.deepEqual(run(['ai', 'storage'], { op: 'unpin', id: 'ai' }), ['storage']);
  assert.deepEqual(run(['ai'], { op: 'pin', id: 'Bad id!' }), ['ai'], 'only page ids');
});

test('two devices, one box: simultaneous edits both survive (409 replays the operations on the newer copy)', async () => {
  const box = pagesBox(), a = device(box), b = device(box);
  await a.read(true); await b.read(true);
  a.pin('backups'); b.unpin('storage');
  box.race(2);   // GET, GET held together: both read the same (absent) file, so the second PUT is stale
  await Promise.all([a.save(), b.save()]);
  assert.deepEqual(box.pins(), ['ai', 'backups'], 'A pinned Backups and B unpinned Storage: both kept');
  await a.read(true); await b.read(true);
  assert.deepEqual([...a.pins()], ['ai', 'backups']); assert.deepEqual([...b.pins()], ['ai', 'backups']);
  // A reorder on one device and an unpin of another card on the other, at once.
  a.move('backups', 'ai'); b.pin('network');
  box.race(2);
  await Promise.all([a.save(), b.save()]);
  assert.deepEqual(box.pins(), ['backups', 'ai', 'network']);
});

test('a stale device (its first read never came back) edits from its cached copy without undoing the other one', async () => {
  const box = pagesBox(), a = device(box);
  a.pin('devices'); await a.save();
  assert.deepEqual(box.pins(), ['ai', 'storage', 'devices']);
  const stale = device(box, { local: ['ai', 'storage'] });   // never read the box
  stale.unpin('ai'); await stale.save();
  assert.deepEqual(box.pins(), ['storage', 'devices'], 'its unpin lands on the newest copy; Devices stays pinned');
});

test('no Pages on the box (403): the pins stay on this device and nothing loops', async () => {
  const box = pagesBox({ status: 403 }), a = device(box);
  a.pin('backups'); await a.save(); await a.save();
  assert.deepEqual([...a.pins()], ['ai', 'storage', 'backups']);
  assert.deepEqual(box.log, ['GET'], 'one read, then this device only');
});

test('a save that cannot reach the box (5xx, offline) is kept, tried again later and survives a reload', async () => {
  const box = pagesBox(), mem = new Map(), waits = [];
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  let down = true;
  const req = (url, init = {}) => down && init.method === 'PUT' ? Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'unavailable' }) }) : box.req(url, init);
  const a = cardsModule().store({ req, storage, wait: (fn, ms) => { waits.push(ms); return 0; } });
  a.pin('backups'); waits.length = 0; await a.save();
  assert.equal(box.text, null, 'nothing reached the box');
  assert.equal(waits.length, 1, 'another try is scheduled'); assert.ok(waits[0] >= 5000);
  assert.deepEqual([...a.pins()], ['ai', 'storage', 'backups'], 'the change stays on this device');
  // The page reloads before the box is back: the change is still there and goes out on its own.
  const waits2 = [];
  const b = cardsModule().store({ req: box.req, storage, wait: (fn, ms) => { waits2.push([fn, ms]); return 0; } });
  assert.deepEqual([...b.pins()], ['ai', 'storage', 'backups']);
  assert.equal(waits2.length, 1, 'a reload sends what was left'); await waits2[0][0]();
  assert.deepEqual(box.pins(), ['ai', 'storage', 'backups']);
  assert.equal(JSON.parse(mem.get('wos.home-cards.v1')).ops, undefined, 'nothing left to send');
  down = false;
});

/* ---------- Settings with the switch on and off (the real settings.js) ---------- */
function settings({ on = true, android = false, shell = 'phone' } = {}) {
  const pins = ['ai', 'storage'];
  const s = { console, Map, Set, Date, String, JSON, Promise, CSS: { escape: String }, setTimeout, clearTimeout,
    document: { activeElement: null, documentElement: { dataset: { tweaks: on ? 'wizard/settings-home' : '' } } },
    navigator: { userAgent: android ? 'Android' : 'Desktop' }, location: { host: 'example.test' },
    localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) };
  s.window = s;
  s.WizCore = {};
  s.WosHomeCards = { pins: () => pins.slice(), toggle(id) { const i = pins.indexOf(id); if (i < 0) pins.push(id); else pins.splice(i, 1); } };
  s.WosResources = { bars() {}, rows: () => ({ ai: [] }), backupRows: () => [{ key: 'box-backup', label: 'Backup', status: 'ok', value: 'Last backup 2h ago' }], devicesHtml: () => '<ul></ul>', state: { server: { netRx: 2048, netTx: 1024 } }, watch() {} };
  s.WosSchedules = { available: true };
  s.WosBell = { routes: () => [] };
  vm.runInNewContext(settingsSrc, s);
  // Today's settings on their pages (as the shells register them).
  const reg = (id, page, extra = {}) => s.WosSettings.register({ id, ...(page ? { page } : {}), html: () => `<p>${id}</p>`, ...extra });
  reg('disk-encryption', 'network'); reg('saved-wizards', 'connections');
  reg('private-mode', 'privacy'); reg('updates', null);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true }, outbox: { unsent: () => s.__unsent || [], canRetry: () => true, quarantined: () => false } });
  const names = () => [...root.innerHTML.matchAll(/class="st-category" data-st-page="([^"]+)"[^>]*><span class="st-tx"><b>([^<]+)<\/b>/g)].map(m => m[2]);
  return { s, root, view, names, pins };
}

test('switch on: exactly the new pages, plain names, in order; Resources and Unsent & recovered are not pages', async () => {
  const h = settings();
  await tick(); h.view.render(true);   // Agents (Connections) shows once the App Manager's view answers
  assert.deepEqual(h.names(), ['Appearance', 'Chats', 'Notifications', 'Voice', 'AI', 'Agents', 'Devices', 'Network', 'Storage', 'Backups', 'Security', 'Schedules', 'Updates']);
  const a = settings({ android: true }); await tick(); a.view.render(true);
  assert.equal(a.names().at(-1), 'Phone', 'Phone last, in the Android app only');
});

test('switch off: the page list is exactly today\'s, with no Pin to Home anywhere', () => {
  const h = settings({ on: false });
  assert.deepEqual(h.names(), ['Network & security', 'Appearance', 'Chats & app screens', 'Notifications', 'Voice & typing', 'Privacy', 'Connections', 'Unsent & recovered', 'Resources', 'Schedules', 'About & updates']);
  h.view.focus('look'); assert.doesNotMatch(h.root.innerHTML, /data-st-pin/);
  assert.equal(h.s.WosSettings.pageOf({ id: 'disk-encryption', page: 'network' }), 'network');
});

test('switch on: every setting moves to its page; each page head has Pin to Home (Unpin when pinned)', () => {
  const h = settings(), of = (id, page) => h.s.WosSettings.pageOf({ id, ...(page ? { page } : {}) });
  assert.equal(of('disk-encryption', 'network'), 'security');
  assert.equal(of('private-mode', 'privacy'), 'security');
  assert.equal(of('saved-wizards', 'connections'), 'devices');
  assert.equal(of('wizard-id', 'phone'), 'devices');
  assert.equal(of('phones', 'phones'), 'devices');
  assert.equal(of('connections', 'connections'), 'agents');
  assert.equal(of('notifications-in-chats', 'chats'), 'notifications');
  assert.equal(of('unsent'), 'chats'); assert.equal(of('cancelled'), 'chats');
  assert.equal(of('try-features', 'try-features'), 'try-features', 'its own page, never Updates (wizard-ux issue 2308)');
  assert.equal(of('updates'), 'updates'); assert.equal(of('box-source', 'about'), 'updates');
  assert.equal(of('tweak-miguel-machines-home-store', 'storage'), 'backups', "Machines on Home's backup view goes to Backups");
  assert.equal(of('tweak-miguel-machines-home-map', 'overview'), 'network');
  for (const [id, label] of [['ai', 'Unpin'], ['storage', 'Unpin'], ['backups', 'Pin to Home'], ['security', 'Pin to Home'], ['updates', 'Pin to Home']]) {
    h.view.focus(id);
    assert.match(h.root.innerHTML, new RegExp(`<header class="st-page-head">.*data-st-pin="${id}" aria-pressed="${label === 'Unpin'}">${label}</button></header>`), id);
  }
  // A tap on Pin to Home pins it (and the page head says Unpin).
  h.view.focus('backups');
  h.view.dispatch({ closest: sel => sel === '[data-st-pin]' ? { dataset: { stPin: 'backups' } } : null, classList: { contains: () => false } });
  assert.deepEqual(h.pins, ['ai', 'storage', 'backups']);
  assert.match(h.root.innerHTML, /data-st-pin="backups" aria-pressed="true">Unpin/);
  // Resources' numbers live on AI, Storage and Network; backups on Backups.
  h.view.focus('network'); assert.match(h.root.innerHTML, /Network load[^]*↓ 2.0 KB\/s · ↑ 1.0 KB\/s/);
  h.view.focus('backups'); assert.match(h.root.innerHTML, /Last backup 2h ago/);
  h.view.focus('storage'); assert.match(h.root.innerHTML, /data-rs-groups="hw"/);
  h.view.focus('ai'); assert.match(h.root.innerHTML, /data-rs-groups="ai"/);
});

test('switch on: Unsent & recovered shows inside Chats only while something waits', () => {
  const h = settings();
  h.view.focus('chats'); assert.doesNotMatch(h.root.innerHTML, /data-settings-feature="unsent"/);
  h.s.__unsent = [{ id: 'u1', text: 'hello', createdAt: 1, state: 'failed' }];
  h.view.focus('chats'); h.view.render(true);
  assert.match(h.root.innerHTML, /data-settings-feature="unsent"/);
  assert.match(h.root.innerHTML, /<h3 tabindex="-1">Chats<\/h3>/);
});

// wizard-ux#2216 (Miguel, 1 Dec 2026): with Machines on Home filling Settings › AI with its E-to-F fuel meter, that page
// is only the meter and its accounts (no Resources bars, AI usage list or Models above it), and Home's AI card shows that
// same reading with the meter as its picture, not the lowest single account.
test('AI: a package fuel meter replaces the top block on Settings › AI and is the Home AI card', () => {
  const h = settings();
  h.s.WosUsage = { html: () => '<div class="st-group" data-usage>AI usage</div>', load: async () => {} };
  h.s.WosModels = { options: [{ provider: 'claude' }] };
  h.s.WosResources.rows = () => ({ ai: [{ label: 'Claude 3', left: 0 }, { label: 'Claude 1', left: 47 }] });
  h.view.focus('ai');
  assert.match(h.root.innerHTML, /data-st-resources data-rs-groups="ai"/, 'without a meter package the page is as before');
  assert.match(h.root.innerHTML, /data-usage/);
  let reading = { val: '31% left', sub: '31% left (combines Claude oscar, Claude 2 and Claude 3)', meter: 31, stale: false };
  const off = h.s.WosSettings.register({ id: 'tweak-miguel-machines-home-ai', page: 'ai', html: () => '<div class="st-tweak" data-st-tweak></div>', card: () => reading });
  h.view.focus('ai'); h.view.render(true);
  assert.match(h.root.innerHTML, /data-st-tweak/, 'the meter section is on the page');
  for (const gone of [/data-st-resources/, /data-usage/, /data-st-models/, /AI resources/]) assert.doesNotMatch(h.root.innerHTML, gone);
  // Home's AI card, from the real home-cards.js, reading the same Settings.
  const ctx = { console, JSON, Promise, Set, Map, Date, setTimeout, clearTimeout, document: { documentElement: { dataset: { tweaks: 'wizard/settings-home' } } }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.WosSettings = h.s.WosSettings; ctx.WosResources = h.s.WosResources;
  vm.runInNewContext(cardsSrc, ctx);
  const ai = () => { const m = ctx.WosHomeCards.html('phone').match(/<div class="hc-card is-ai[^]*?<\/small><\/div>/); return m ? m[0] : ''; };
  assert.match(ai(), /<b class="hc-val">31% left<\/b>/, 'the card says what the meter says, not 0% left');
  assert.match(ai(), /class="hc-fuel"[^]*?<b>E<\/b>[^]*?<b>F<\/b>/, 'the E-to-F meter is the picture');
  assert.equal((ai().match(/<i class="on"><\/i>/g) || []).length, 3, '31% left = 3 of 10 cells');
  assert.match(ai(), /title="31% left \(combines Claude oscar, Claude 2 and Claude 3\)"/);
  assert.match(ai(), /data-hc-open="ai"/, 'a tap still opens Settings › AI');
  reading = { ...reading, val: '8% left', meter: 8 };
  assert.match(ai(), /hc-card is-ai is-crit/, 'the tone follows the meter');
  let painted = 0; h.s.WosHomeCards = { ...h.s.WosHomeCards, paint: () => painted++ };
  h.s.WosSettings.refresh();
  assert.equal(painted, 1, 'a package refresh (a new meter pick) repaints Home at once');
  // The package goes away (switched off): the page and the card are as before.
  off(); h.view.focus('ai');
  assert.match(h.root.innerHTML, /data-rs-groups="ai"/);
  assert.match(ai(), /<b class="hc-val">0% left<\/b>/);
});
