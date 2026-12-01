// Choose what buzzes your phone (wizard-os issue 1197, switch wizard/phone-notify-choice, off by default). Miguel: "the
// user could subscribe to whatever notifications they want, Android notifications specifically ... so the mobile
// notifications are as useful as possible." The real notif-bell.js and Settings run in a vm against a fake
// Notifications box that keeps routes and phone levels like notifications mcp/tools.py (one source per write). The
// Android half (AppNotifyPolicy.phoneWants) is JVM-tested in AppNotifyPolicyTest; the box half in notifications
// tests/test_routes.py. Run: node --test tests/phone-notify-choice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';
import { withWebParts } from './fixtures/web-parts.mjs';

const read = p => withWebParts(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const SWITCH = 'wizard/phone-notify-choice';
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
const clone = v => JSON.parse(JSON.stringify(v));

// The Notifications app's routes store: GET returns routes + phone; POST merges each given source (phone or routes).
function notificationsBox({ phone = true } = {}) {
  const box = { routes: {}, phone: {}, posts: [], held: 0, waiters: [] };
  box.race = n => { box.held = n; };
  box.handle = async (url, opts = {}) => {
    const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => clone(body) });
    if (url !== '/notifications/api/routes') return null;
    if (box.gate) await box.gate;
    if (box.held > 0) { box.held--; await new Promise(r => { box.waiters.push(r); if (box.held === 0) box.waiters.splice(0).forEach(f => f()); }); }
    if ((opts.method || 'GET') === 'GET') return json({ routes: box.routes, saved: true, ...(phone ? { phone: box.phone } : {}) });
    const d = JSON.parse(opts.body); box.posts.push(d);
    if (d.phone && !phone) return json({ error: 'give routes as {source: chats|badge|daily|off}' }, 400);
    Object.assign(box.routes, d.routes || {}); Object.assign(box.phone, d.phone || {});
    return json({ ok: true, routes: box.routes, phone: box.phone });
  };
  return box;
}

function device(box, { on = true, storage = new Map(), android = false, native = false } = {}) {
  const calls = [], listeners = {}, sent = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body });
  const fetch = async (url, opts = {}) => {
    calls.push([opts.method || 'GET', url, opts.body ? JSON.parse(opts.body) : null]);
    const got = await box.handle(url, opts); if (got) return got;
    if (url.startsWith('/notifications/api/count')) return json({ unread: 0, needs: 0 });
    if (url.startsWith('/notifications/api/items')) return json({ items: [] });
    if (url === '/messenger/api/inbox') return json({ inbox: 1, items: [{ key: 'chat:1', title: 'Ana', text: 'lunch?', time: 20 }] });
    if (url === '/wizard-calendar/api/inbox') return json({ inbox: 1, items: [] });
    if (url === '/wizard/v1/phone/reply-notes') return { ok: true, status: 202 };
    return json({ error: 'not found' }, 404);
  };
  const root = { dataset: { tweaks: on ? SWITCH : '' } };
  const ctx = {
    WosSkinHost: { inboxList: true }, CSS: { escape: s => s },
    localStorage: { getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)) },
    WizCanOpen: id => ['messenger', 'wizard-calendar', 'notifications'].includes(id),
    WizCore: {
      apps: () => ({ APPS: [
        { id: 'messenger', kind: 'wizard', source: 'apps.json', url: '/messenger/', name: 'Messenger' },
        { id: 'wizard-calendar', kind: 'wizard', source: 'apps.json', url: '/wizard-calendar/', name: 'Calendar' },
      ] }),
      backendApps: () => [{ id: 'notifications', url: '/notifications/', name: 'Notifications' }],
      appMetadata: id => ({ messenger: { name: 'Messenger' }, 'wizard-calendar': { name: 'Calendar' }, notifications: { name: 'Notifications' } })[id],
    },
    WosOutbox: { onSent: fn => sent.push(fn) },
    WizLive: { session: id => ({ id, title: 'Trip plan' }) },
    document: { documentElement: root, querySelectorAll: () => [], addEventListener() {}, hidden: false },
    location: { origin: 'https://wizard.test' },
    addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); },
    dispatchEvent: e => { for (const fn of listeners[e.type] || []) fn(e); return true; },
    CustomEvent: class { constructor(type, o = {}) { this.type = type; this.detail = o.detail; } },
    setTimeout: () => 0, setInterval: () => 0, fetch, calls, listeners, storage,
  };
  if (android) ctx.WizardOSNative = {};
  if (native) ctx.WizardOSDevice = { version: () => '0.10.93', watchRun() {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('web/core/workspace-navigation.js'), ctx);
  vm.runInContext(read('web/core/notif-bell.js'), ctx);
  ctx.flip = v => { root.dataset.tweaks = v ? SWITCH : ''; ctx.dispatchEvent(new ctx.CustomEvent('wos:experience')); };
  ctx.send = (it, res) => sent.forEach(fn => fn(it, res));
  ctx.phonePosts = () => calls.filter(([m, u, b]) => m === 'POST' && u === '/notifications/api/routes' && b?.phone);
  return ctx;
}
const levels = P => JSON.parse(JSON.stringify(Object.fromEntries(P.rows().map(r => [r.id, r.level]))));
const plain = v => JSON.parse(JSON.stringify(v));

test('switch off: no phone choice anywhere, nothing saved, no reply hand-over (nothing changes)', async () => {
  const box = notificationsBox(), w = device(box, { on: false }), B = w.WosBell;
  await B.discover(); await B.refresh(true); await settle();
  assert.equal(B.phone.on(), false);
  assert.deepEqual(plain(B.phone.rows()), []);
  assert.equal(B.phone.hint(), '');
  assert.equal(B.phone.set('messenger', 'none'), false);
  w.send({ sessionId: 't1', text: 'plan my trip' }, { runId: 'run1' }); await settle();
  assert.equal(w.calls.filter(([, u]) => u === '/wizard/v1/phone/reply-notes').length, 0, 'no box hand-over from a computer');
  assert.equal(w.phonePosts().length, 0);
  assert.deepEqual(box.phone, {});
});

test('switch on: Chats, Notifications and each app get All / Needs me / None, with the asked-for defaults', async () => {
  const w = device(notificationsBox()), B = w.WosBell;
  await B.discover(); await B.refresh(true); await settle();
  const rows = B.phone.rows();
  assert.deepEqual(plain(rows.map(r => r.name)), ['Chat replies', 'Notifications', 'Calendar', 'Messenger']);
  assert.deepEqual(levels(B.phone), { chats: 'all', notifications: 'needs', 'wizard-calendar': 'needs', messenger: 'all' }, 'needs-you + direct messages');
  assert.deepEqual(plain(rows[0].choices.map(c => c.label)), ['All replies', 'Needs me', 'None']);
  assert.deepEqual(plain(rows[1].choices.map(c => c.label)), ['Everything', 'Needs you', 'None']);
  assert.deepEqual(plain(rows[2].choices.map(c => c.label)), ['Everything', 'Important', 'None']);
  assert.equal(B.phone.hint(), 'Reaches your Android phone: every chat reply, Notifications that need you, everything from Messenger and important items from Calendar.');
});

test('a choice is saved on the box one source at a time, and the hint follows', async () => {
  const box = notificationsBox(), w = device(box, { android: true }), B = w.WosBell;
  await B.discover(); await B.refresh(true); await settle();
  assert.equal(B.phone.set('messenger', 'needs'), true);
  assert.equal(B.phone.set('chats', 'none'), true);
  await settle(); await B.phone.sync(true); await settle();
  assert.deepEqual(box.phone, { messenger: 'needs', chats: 'none' });
  assert.ok(w.phonePosts().every(([, , b]) => !b.routes && Object.keys(b.phone).length <= 2), 'phone levels only, never the routes');
  assert.equal(B.phone.hint(), 'Reaches this phone: Notifications that need you and important items from Calendar and Messenger.');
  for (const id of ['notifications', 'messenger', 'wizard-calendar']) B.phone.set(id, 'none');
  assert.equal(B.phone.hint(), 'Nothing reaches this phone.');
  assert.equal(B.phone.set('messenger', 'loud'), false);
  assert.equal(B.phone.set('../x', 'all'), false);
});

test('an app set to Off in the routing above can never reach the phone: greyed out and left out of the hint', async () => {
  const w = device(notificationsBox()), B = w.WosBell;
  await B.discover(); await B.refresh(true); await settle();
  B.setRoute('messenger', 'off');
  const m = B.phone.rows().find(r => r.id === 'messenger');
  assert.equal(m.quiet, true);
  assert.doesNotMatch(B.phone.hint(), /Messenger/);
});

test('synced across devices: two devices editing at once both keep their edit; a stale device takes the box', async () => {
  const box = notificationsBox();
  const a = device(box), b = device(box);
  for (const w of [a, b]) { await w.WosBell.discover(); await w.WosBell.refresh(true); }
  await settle();
  box.race(2); // both POSTs land together
  a.WosBell.phone.set('chats', 'needs'); b.WosBell.phone.set('messenger', 'none');
  await settle();
  await a.WosBell.phone.sync(true); await b.WosBell.phone.sync(true); await settle();
  assert.deepEqual(box.phone, { chats: 'needs', messenger: 'none' }, 'each device sent only its own source');
  const want = { chats: 'needs', notifications: 'needs', 'wizard-calendar': 'needs', messenger: 'none' };
  assert.deepEqual(levels(a.WosBell.phone), want);
  assert.deepEqual(levels(b.WosBell.phone), want);
  // a third device that cached old levels before, and edits nothing, shows the box's after its sync
  const stale = new Map([['wos.notify.phone.v1', JSON.stringify({ chats: 'all', messenger: 'all' })]]);
  const c = device(box, { storage: stale }); await c.WosBell.discover(); await c.WosBell.phone.sync(true); await settle();
  assert.deepEqual(levels(c.WosBell.phone), want);
});

test('an older Notifications without phone levels keeps the choice on this device', async () => {
  const box = notificationsBox({ phone: false }), w = device(box), B = w.WosBell;
  await B.refresh(true); await settle();
  B.phone.set('chats', 'needs'); await settle(); await B.phone.sync(true); await settle();
  assert.equal(B.phone.level('chats'), 'needs');
  assert.equal(w.storage.get('wos.notify.phone.v1'), JSON.stringify({ chats: 'needs' }));
});

test('chat replies from a computer reach the phone too while Chats is All or Needs me; None or the Android app: no hand-over', async () => {
  const run = async (opts, level) => {
    const w = device(notificationsBox(), opts); await settle();
    if (level) w.WosBell.phone.set('chats', level);
    w.send({ sessionId: 't1', text: 'plan my trip', agent: 'helper' }, { runId: 'run1' }); await settle();
    return w.calls.filter(([, u]) => u === '/wizard/v1/phone/reply-notes').map(c => c[2]);
  };
  assert.deepEqual(plain(await run({})), [{ session: 't1', run: 'run1', title: 'Trip plan', agent: 'helper' }], 'routed agents name their agent');
  assert.equal((await run({}, 'needs')).length, 1, 'the box posts; the phone keeps only a chat waiting on you');
  assert.equal((await run({}, 'none')).length, 0);
  assert.equal((await run({ native: true })).length, 0, 'inside the Android app web/device.js hands it over itself');
  assert.equal((await run({ on: false })).length, 0);
});

test('the main page copies the switch to the Android app: off only once switches settled, then on and off as it flips', async () => {
  const box = notificationsBox(), w = device(box, { on: false, android: true }), seen = [], timers = [];
  w.WizardOSNative = { phoneChoiceSwitch: v => seen.push(v) };
  Object.assign(w, { URL, URLSearchParams, JSON, Date, Proxy, Reflect, navigator: {}, MutationObserver: class { observe() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {} });
  w.location = new URL('https://wizard.test/wizard-os-home/');
  Object.assign(w.document, { readyState: 'complete', body: { appendChild() {} }, createElement: () => ({}), getElementById: () => null });
  w.document.documentElement.setAttribute = () => {};
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), w);
  assert.deepEqual(seen, [], 'a start never sends off before the switches settled');
  for (const t of timers.filter(t => t.ms === 5000)) t.fn();
  assert.deepEqual(seen, [false]);
  w.flip(true); assert.deepEqual(seen, [false, true]);
  w.flip(true); assert.deepEqual(seen, [false, true], 'once per change');
  w.flip(false); assert.deepEqual(seen, [false, true, false]);
});

test('defaults: every chat reply, messaging apps everything, Notifications and other apps only what needs you', async () => {
  // The same table as AppNotifyPolicyTest.defaultsAreRepliesNeedsYouAndMessages (the phone applies these).
  const w = device(notificationsBox()), P = w.WosBell.phone;
  const want = { chats: 'all', messenger: 'all', 'tg-style': 'all', telegram: 'all', notifications: 'needs', 'wizard-calendar': 'needs', 'wizard-mail': 'needs' };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map(id => [id, P.level(id)])), want);
});

test('Settings › Notifications shows On your phone with the hint, and a tap saves the level', async () => {
  for (const on of [false, true]) {
    const w = device(notificationsBox(), { on }), B = w.WosBell; await B.discover(); await B.refresh(true); await settle();
    const doc = createDocument(), root = doc.createElement('div'); doc.body.appendChild(root);
    if (!('attributes' in root)) Object.defineProperty(Object.getPrototypeOf(root), 'attributes', { configurable: true, get() { return [...this.attrs].map(([name, value]) => ({ name, value })); } });
    const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Desktop' }, document: doc, location: { host: 'x.test' }, WizCore: {}, WosBell: B, addEventListener() {}, removeEventListener() {} };
    s.window = s;
    vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
    s.WosSettings.mount(root, { shell: 'desktop', live: { ok: true } }).focus('notifications');
    const group = root.querySelector('.st-phone-buzz');
    if (!on) { assert.equal(group, null, 'switch off: Settings › Notifications is as before'); assert.ok(root.querySelector('[data-notify-app="messenger"]')); continue; }
    assert.equal(group.querySelector('h4').textContent, 'On your phone');
    assert.match(group.querySelector('[data-phone-hint]').textContent, /^Reaches your Android phone: every chat reply/);
    const seg = id => root.querySelectorAll(`[data-phone-src="${id}"]`).map(b => `${b.dataset.phoneTo}:${b.getAttribute('aria-checked')}`);
    assert.deepEqual(seg('chats'), ['all:true', 'needs:false', 'none:false']);
    root.querySelector('[data-phone-src="messenger"][data-phone-to="none"]').click();
    assert.equal(B.phone.level('messenger'), 'none');
    assert.deepEqual(seg('messenger'), ['all:false', 'needs:false', 'none:true'], 'drawn again');
    assert.doesNotMatch(root.querySelector('[data-phone-hint]').textContent, /Messenger/);
  }
});

test('inside the Android app, chat replies set to None: neither the box nor the phone follows a sent chat', async () => {
  const src = read('web/device.js');
  const handover = src.slice(src.indexOf('  /* Chat replies as Chats notifications'), src.indexOf('  /* Reading a thread anywhere'));
  const run = async (phone, box = 202) => {
    const watched = [], posted = []; let sent = null;
    const c = { JSON, console, Promise, AbortController, setTimeout: () => 0, clearTimeout: () => {},
      DEV: () => ({ version: () => '0.10.93', watchRun: (...a) => watched.push(a), appNotifyOn: () => true }),
      W$: () => ({ live: { session: id => ({ id, title: 'Trip plan' }) } }), log: () => {},
      OUTBOX: { onSent: fn => { sent = fn; } },
      fetch: async (url, init) => { posted.push(url); return { status: box }; } };
    c.window = { WosBell: { phone } };
    vm.createContext(c); vm.runInContext(handover, c);
    await sent({ sessionId: 't1', text: 'hi' }, { runId: 'run1' });
    return { watched: watched.length, posted: posted.length };
  };
  const P = level => ({ on: () => true, level: () => level });
  assert.deepEqual(await run(P('none')), { watched: 0, posted: 0 });
  assert.deepEqual(await run(P('needs')), { watched: 0, posted: 1 }, 'the box follows it; the phone keeps only a chat waiting on you');
  assert.deepEqual(await run({ on: () => false, level: () => 'none' }), { watched: 0, posted: 1 }, 'switch off: as before');
  assert.deepEqual(await run(undefined), { watched: 0, posted: 1 });
  // the box refuses (an older Service): All keeps the native watcher as before; Needs me never starts it (it posts every reply)
  assert.deepEqual(await run(P('all'), 404), { watched: 1, posted: 1 });
  assert.deepEqual(await run(P('needs'), 404), { watched: 0, posted: 1 });
  assert.deepEqual(await run({ on: () => false, level: () => 'needs' }, 404), { watched: 1, posted: 1 }, 'switch off: as before');
});

test('a choice made while a sync is in flight is still sent right after it', async () => {
  const box = notificationsBox(), w = device(box), B = w.WosBell;
  await B.refresh(true); await settle();
  let open; box.gate = new Promise(r => { open = r; });
  const first = B.phone.sync(true);         // a forced sync is in flight (Settings just opened)
  await settle();
  B.phone.set('messenger', 'none');         // the owner taps meanwhile
  box.gate = null; open();
  await first; await settle(); await settle();
  assert.equal(box.phone.messenger, 'none', 'saved on the box without waiting for the next poll');
});
