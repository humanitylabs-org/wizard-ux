// Settings > About & updates > Apps (wizard-ux#1191), on for everyone (its switch wizard/app-updates-list was removed):
// each installed Wizard Store app with its installed version, the App Store's latest and a plain status, read from
// the Store's installed list (the same Runtipi list wizard-app-manager's app updater compares). No switch: always shown.
// Run: node --test tests/os-updates-apps.test.mjs
import test from 'node:test';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const src = read('web/core/os-updates.js');
const tick = () => new Promise(r => setTimeout(r, 0));
const STATUS = { mode: 'auto', chosen: true, installed: '0.3.15', latest: '0.3.15', update_available: false, unpinned: false, checked: true, installing: false };
const row = (id, version, latestVersion, extra = {}) => ({ info: { id, urn: `${id}:wizardapps`, name: extra.name || id }, app: { status: extra.status || 'running', version, ...(extra.ignoredVersion ? { ignoredVersion: extra.ignoredVersion } : {}) }, metadata: { latestVersion } });
const INSTALLED = { installed: [
  row('wizard-messenger', 93, 97, { name: 'Messenger' }),
  row('wizard-notes', 12, 12, { name: 'Notes' }),
  row('wizard-ux', 40, 41, { name: 'Wizard UX' }),
  row('wizard-music', 5, 6, { name: 'Music', ignoredVersion: 6 }),
  row('wizard-photos', 3, 4, { name: 'Photos', status: 'updating' }),
  { info: { id: 'other-app', urn: 'other-app:someone-else', name: 'Elsewhere' }, app: { status: 'running', version: 1 }, metadata: { latestVersion: 9 } },
  { info: { id: 'Bad/Id', name: '<x>' }, app: { version: 1 }, metadata: { latestVersion: 2 } },
] };

async function load({ apps = () => [200, INSTALLED], updates = () => [200, STATUS], mgr = () => [404, { error: 'not found' }], hang = false, post = () => [200, {}] } = {}) {
  const calls = [], listeners = {}, posts = [];
  let refreshes = 0;
  const fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') {
      posts.push({ url, body: JSON.parse(opts.body), headers: opts.headers, credentials: opts.credentials });
      const [status, body] = await post(JSON.parse(opts.body));
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    }
    calls.push(url);
    if (hang && url.endsWith('/_app-updates')) return new Promise(() => {});
    const [status, body] = url.endsWith('/store-data/api/apps/installed') ? apps() : url.endsWith('/_app-updates') ? mgr() : updates();
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  const window = { WosSettings: { register() {}, refresh: () => refreshes++ }, addEventListener: (t, f) => { listeners[t] = f; } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks: '' } } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return { U: window.WosUpdates, calls, posts, document, listeners, refreshes: () => refreshes };
}

test('no switch needed: one read of the Store installed list, then every Wizard Store app with versions and status', async () => {
  const { U, calls } = await load();
  assert.match(U.html(), /<div class="osu-sec" data-osu-apps><span class="osu-lbl">Apps<\/span><p class="st-note" role="status">Checking apps…<\/p><\/div>/);
  await tick(); await tick();
  assert.deepEqual(calls, ['https://box.ts.net/wizard-os-home/store-install/_updates', 'https://box.ts.net/wizard-os-home/store-install/_app-updates', 'https://box.ts.net/wizard-os-home/store-data/api/apps/installed']);
  const h = U.html();
  assert.match(h, /<div class="st-row static" data-osu-app="wizard-messenger" data-osu-app-state="ready"><span class="st-tx"><b>Messenger<\/b><span>Version 93 · latest 97<\/span><\/span><span class="st-val">Update ready<\/span><\/div>/);
  assert.match(h, /data-osu-app="wizard-notes" data-osu-app-state="current"><span class="st-tx"><b>Notes<\/b><span>Version 12<\/span><\/span><span class="st-val">Up to date</);
  assert.match(h, /data-osu-app="wizard-ux" data-osu-app-state="with-os">.*Updates with WizardOS</, 'system apps move with the release, as in the App Manager');
  assert.match(h, /data-osu-app="wizard-music" data-osu-app-state="skipped">.*This version skipped</);
  assert.match(h, /data-osu-app="wizard-photos" data-osu-app-state="busy">.*Updating…</);
  assert.doesNotMatch(h, /other-app|Elsewhere|Bad\/Id|&lt;x&gt;/, 'other stores and bad ids are left out');
  // Most urgent first: update ready, then busy, then the rest.
  assert.deepEqual([...h.matchAll(/data-osu-app="([^"]+)"/g)].map(m => m[1]), ['wizard-messenger', 'wizard-photos', 'wizard-music', 'wizard-ux', 'wizard-notes']);
  assert.match(h, /Installed version and the App Store’s latest, from the App Manager\./);
});

test('older App Manager without server update controls (404): the apps still show (Codex P2)', async () => {
  const { U, calls } = await load({ updates: () => [404, { error: 'not found' }] });
  assert.match(U.html(), /Update controls are not available on this Wizard\./);
  await U.loadApps();
  const h = U.html();
  assert.match(h, /Update controls are not available on this Wizard\.[\s\S]*data-osu-apps[\s\S]*data-osu-app="wizard-messenger" data-osu-app-state="ready"/);
  assert.equal(calls.filter(u => u.endsWith('/apps/installed')).length, 1);
});

test('appRows mirrors the App Manager comparison (latest > installed) and escapes names', async () => {
  const { U } = await load();
  const rows = U.appRows({ installed: [row('a-app', '7', '7'), row('b-app', 7, 8, { name: '<b>B</b>' }), { info: { id: 'c-app' }, app: { version: 2 }, metadata: {} }] });
  assert.deepEqual(rows.map(r => [r.id, r.state, r.label]), [['b-app', 'ready', 'Update ready'], ['c-app', 'unknown', 'Couldn’t check'], ['a-app', 'current', 'Up to date']]);
  assert.equal(rows[0].name, '<b>B</b>');
});

test('a failed read says so plainly and keeps the last good list', async () => {
  let fail = true;
  const { U, calls } = await load({ apps: () => fail ? [502, { error: 'app_data_unavailable' }] : [200, INSTALLED] });
  U.html(); await U.loadApps();
  assert.match(U.html(), /data-osu-apps><span class="osu-lbl">Apps<\/span><p class="st-note" role="status">Couldn’t read the installed apps\.<\/p>/);
  U.html(); U.html(); await U.loadApps();
  assert.equal(calls.filter(u => u.endsWith('/apps/installed')).length, 1, 'a failed read is not retried on every repaint');
  fail = false; await U.loadApps(true);
  assert.match(U.html(), /data-osu-app="wizard-messenger"/);
  fail = true; await U.loadApps(true);
  const h = U.html();
  assert.match(h, /Couldn’t read the installed apps\. Showing the last check\./);
  assert.match(h, /data-osu-app="wizard-messenger"/);
});

test('the switch is gone: no catalog entry, no package, the list shows with nothing in data-tweaks', async () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!JSON.stringify(cat).includes('app-updates-list'));
  assert.throws(() => read('web/tweaks/wizard/app-updates-list/manifest.json'));
  assert.doesNotMatch(src, /app-updates-list'|appsOn/);
  const { U, calls } = await load();
  U.html(); await tick(); await tick();
  assert.equal(calls.filter(u => u.endsWith('/apps/installed')).length, 1);
  assert.match(U.html(), /data-osu-app="wizard-messenger"/);
  // the Apps styles live in Settings, unscoped: the list as drawn, on a page with no tweaks, gets its row actions laid out
  const doc = createDocument(); doc.body.innerHTML = U.html();
  const ready = doc.body.querySelector('[data-osu-apps] [data-osu-app="wizard-messenger"] .st-val');
  assert.ok(ready, 'Messenger shows its new version');
  assert.equal(cascade(ready, read('web/core/settings.css'))['font-weight']?.value, '600', 'styled by settings.css with nothing in data-tweaks');
});

// Slice 2: the App Manager's own app-update state (wizard-app-manager `_app-updates`).
const MGR = { app_mode: 'ask', holds: ['wizard-notes', 'wizard-music', 'wizard-photos-x'],
  failed: { 'wizard-messenger': { to: 97, at: 1762660000, reason: 'a container keeps restarting <b>' }, 'wizard-music': { to: 5, at: 1, reason: 'old' } },
  last: { at: '2026-11-09T04:31:07Z', updated: [], rolled_back: ['wizard-messenger'], failed: [] }, due: [], skipped: [] };

test('with the App Manager state: failed with its reason, rolled back, held, mode and last run', async () => {
  const INST = { installed: [...INSTALLED.installed, row('wizard-maps', 2, 3, { name: 'Maps' })] };
  const { U } = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: ['wizard-maps', 'wizard-notes', 'wizard-messenger'] }] });
  await U.loadApps();
  const h = U.html();
  assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="failed"><span class="st-tx"><b>Messenger<\/b><span>Version 93 · latest 97<\/span><span data-osu-app-why>Version 97: a container keeps restarting &lt;b&gt;<\/span><\/span><span class="st-val">Rolled back<\/span>/);
  assert.match(h, /data-osu-app="wizard-maps" data-osu-app-state="held">.*<span class="st-val">Held</);
  assert.match(h, /data-osu-app="wizard-notes" data-osu-app-state="held">/, 'a hold shows while up to date too (Codex P2)');
  assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="failed">/, 'a failure wins over a hold');
  assert.match(h, /data-osu-app="wizard-music" data-osu-app-state="skipped">/, 'an old failure for another version is not this one');
  assert.match(h, /<p class="st-hint" data-osu-app-mode>App updates: Ask me · last run 2026-11-09 04:31 UTC<\/p>/);
  assert.deepEqual([...h.matchAll(/data-osu-app="([^"]+)"/g)].map(m => m[1]).slice(0, 3), ['wizard-messenger', 'wizard-photos', 'wizard-maps']);
});

test('failed but not rolled back reads Update failed; never run reads not run yet', async () => {
  const { U } = await load({ mgr: () => [200, { ...MGR, app_mode: 'auto', last: null }] });
  await U.loadApps();
  const h = U.html();
  assert.match(h, /data-osu-app-state="failed">.*<span class="st-val">Update failed</);
  assert.match(h, /App updates: Automatic, every hour · not run yet/);
});

test('older App Manager (404) or a bad answer: the list is as before, with no mode line', async () => {
  for (const mgr of [() => [404, { error: 'not found' }], () => [200, { app_mode: 'sometimes' }], () => { throw new Error('down'); }]) {
    const { U } = await load({ mgr });
    await U.loadApps();
    const h = U.html();
    assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="ready">/);
    assert.doesNotMatch(h, /data-osu-app-mode|data-osu-app-why/);
  }
});

test('a hung App Manager answer never holds up the list (Codex P2)', async () => {
  const { U } = await load({ hang: true });
  const t = Date.now(); await U.loadApps();
  assert.ok(Date.now() - t < 6000);
  const h = U.html();
  assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="ready">/);
  assert.doesNotMatch(h, /data-osu-app-mode/);
});

// Slice 3: the buttons. Update now / Retry, Hold / Unhold and the app Automatic / Ask me choice, all POSTs to the
// App Manager's `_app-updates` route (wizard-app-manager#527), only once that route answered.
const tap = (U, osu, ctx = {}) => U.act({ closest: sel => sel === '[data-osu]' ? { dataset: { osu } } : null }, ctx);
const rowOf = (h, id) => (h.match(new RegExp(`<div class="st-row static" data-osu-app="${id}"[\\s\\S]*?</div>`)) || [''])[0];
const buttons = (h, id) => [...rowOf(h, id).matchAll(/<button type="button" data-osu="([^"]+)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]);

test('buttons per row: Retry for a failure, Update now when ready, Hold / Unhold, none for system or busy apps', async () => {
  const INST = { installed: [...INSTALLED.installed, row('wizard-maps', 2, 3, { name: 'Maps' }), row('wizard-chess', 4, 5, { name: 'Chess' })] };
  const { U } = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: ['wizard-notes', 'wizard-chess'] }] });
  await U.loadApps();
  const h = U.html();
  assert.deepEqual(buttons(h, 'wizard-messenger'), [['app-retry:wizard-messenger', 'Retry'], ['app-hold:wizard-messenger', 'Hold']]);
  assert.deepEqual(buttons(h, 'wizard-maps'), [['app-apply:wizard-maps', 'Update now'], ['app-hold:wizard-maps', 'Hold']]);
  assert.deepEqual(buttons(h, 'wizard-chess'), [['app-apply:wizard-chess', 'Update now'], ['app-unhold:wizard-chess', 'Unhold']], 'Update now overrides a hold, as `wam app-updates --apply <id>` does');
  assert.deepEqual(buttons(h, 'wizard-notes'), [['app-unhold:wizard-notes', 'Unhold']]);
  assert.deepEqual(buttons(h, 'wizard-ux'), [], 'system apps move with the WizardOS release');
  assert.deepEqual(buttons(h, 'wizard-photos'), [], 'nothing while Runtipi is busy with the app');
  assert.match(h, /<div class="st-seg" role="radiogroup" aria-label="App updates" data-osu-app-modes><button type="button" data-osu="app-mode:auto" role="radio" aria-checked="false">Automatic<\/button><button type="button" data-osu="app-mode:ask" role="radio" aria-checked="true">Ask me<\/button><\/div>/);
});

test('an App Manager without the route: no buttons and no POST', async () => {
  for (const opts of [{}]) {
    const { U, posts } = await load(opts);
    await U.loadApps();
    const h = U.html();
    assert.doesNotMatch(h, /data-osu="app-|data-osu-app-modes|osu-app-acts/);
    for (const k of ['app-apply:wizard-messenger', 'app-retry:wizard-messenger', 'app-hold:wizard-notes', 'app-mode:auto']) assert.equal(tap(U, k), true);
    await tick(); await tick();
    assert.deepEqual(posts, []);
  }
});

test('Retry: one POST {action:"apply", app}, pending while it waits, then done and the row read again from GET', async () => {
  let answer; const toasts = [];
  const { U, posts, calls } = await load({ mgr: () => [200, MGR], post: () => new Promise(ok => { answer = ok; }) });
  await U.loadApps();
  const reads = calls.filter(u => u.endsWith('/_app-updates')).length;
  tap(U, 'app-retry:wizard-messenger', { toast: (...a) => toasts.push(a) });
  assert.deepEqual(posts.map(p => [p.url, p.body, p.headers['X-Wizard-Store'], p.credentials]), [['https://box.ts.net/wizard-os-home/store-install/_app-updates', { action: 'apply', app: 'wizard-messenger' }, '1', 'same-origin']]);
  let h = U.html();
  assert.match(rowOf(h, 'wizard-messenger'), /<button type="button" data-osu="app-retry:wizard-messenger" disabled aria-busy="true">Starting…<\/button>/);
  assert.match(rowOf(h, 'wizard-notes'), /data-osu="app-unhold:wizard-notes" disabled>/, 'one action at a time');
  tap(U, 'app-unhold:wizard-notes'); assert.equal(posts.length, 1);
  answer([200, { started: true }]); await tick(); await tick(); await tick(); await tick();
  h = U.html();
  assert.match(rowOf(h, 'wizard-messenger'), /<span data-osu-app-msg="done" role="status">Update started · Messenger<\/span>/);
  assert.match(rowOf(h, 'wizard-messenger'), /data-osu="app-retry:wizard-messenger">Retry</);
  assert.deepEqual(toasts, [['✓', 'Update started · Messenger', 2200]]);
  assert.ok(calls.filter(u => u.endsWith('/_app-updates')).length > reads, 'read again from GET');
});

test('the App Manager refuses: the row says so in its own words', async () => {
  const toasts = [];
  const { U } = await load({ mgr: () => [200, MGR], post: () => [409, { started: false, error: 'Failed to start transient service unit' }] });
  await U.loadApps();
  tap(U, 'app-apply:wizard-maps');   // not a row here: nothing is sent
  tap(U, 'app-retry:wizard-messenger', { toast: (...a) => toasts.push(a) });
  await tick(); await tick(); await tick();
  assert.match(rowOf(U.html(), 'wizard-messenger'), /<span data-osu-app-msg="failed" role="status">Failed to start transient service unit<\/span>/);
  assert.deepEqual(toasts, [['!', 'Failed to start transient service unit', 2600]]);
  // started:false with 200 is not a success either.
  const b = await load({ mgr: () => [200, MGR], post: () => [200, { started: false }] });
  await b.U.loadApps(); tap(b.U, 'app-retry:wizard-messenger'); await tick(); await tick(); await tick();
  assert.match(rowOf(b.U.html(), 'wizard-messenger'), /data-osu-app-msg="failed" role="status">The App Manager said 200</);
});

test('Hold and Unhold send {hold}/{unhold}; the row follows the App Manager on the next GET', async () => {
  let holds = [];
  const { U, posts } = await load({ mgr: () => [200, { ...MGR, failed: {}, last: null, holds }], post: b => { holds = b.hold ? [b.hold] : []; return [200, { holds }]; } });
  await U.loadApps();
  tap(U, 'app-hold:wizard-messenger'); await tick(); await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(posts.at(-1).body, { hold: 'wizard-messenger' });
  let h = U.html();
  assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="held">/);
  assert.deepEqual(buttons(h, 'wizard-messenger'), [['app-apply:wizard-messenger', 'Update now'], ['app-unhold:wizard-messenger', 'Unhold']]);
  assert.match(rowOf(h, 'wizard-messenger'), /data-osu-app-msg="done" role="status">Held: updates skip this app until you unhold it</);
  tap(U, 'app-unhold:wizard-messenger'); await tick(); await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(posts.at(-1).body, { unhold: 'wizard-messenger' });
  h = U.html();
  assert.match(h, /data-osu-app="wizard-messenger" data-osu-app-state="ready">/);
  assert.match(rowOf(h, 'wizard-messenger'), /Hold removed/);
});

test('the app Automatic / Ask me choice sends {mode}; the current choice sends nothing', async () => {
  let mode = 'ask';
  const { U, posts } = await load({ mgr: () => [200, { ...MGR, app_mode: mode }], post: b => { mode = b.mode; return [200, { chosen: true }]; } });
  await U.loadApps();
  tap(U, 'app-mode:ask'); tap(U, 'app-mode:sometimes'); await tick();
  assert.deepEqual(posts, []);
  tap(U, 'app-mode:auto');
  assert.match(U.html(), /data-osu="app-mode:auto" role="radio" aria-checked="false" disabled>/, 'pending while it waits');
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(posts.map(p => p.body), [{ mode: 'auto' }]);
  const h = U.html();
  assert.match(h, /data-osu="app-mode:auto" role="radio" aria-checked="true">Automatic</);
  assert.match(h, /App updates: Automatic, every hour/);
});

test('a forged button for an app or action the row does not offer is never sent', async () => {
  const { U, posts } = await load({ mgr: () => [200, MGR] });
  await U.loadApps();
  for (const k of ['app-apply:wizard-ux', 'app-apply:wizard-photos', 'app-hold:other-app', 'app-apply:../x', 'app-delete:wizard-notes', 'app-unhold:wizard-maps']) tap(U, k);
  await tick(); await tick();
  assert.deepEqual(posts, []);
});

// Slice 4: one line of What's new per version, from the App Manager's `notes` (wizard.md whats_new in the Store copy).
test('What\u2019s new: one line for the version waiting and the version just installed, "no notes" when missing', async () => {
  const INST = { installed: [row('wizard-messenger', 93, 97, { name: 'Messenger' }), row('wizard-maps', 2, 3, { name: 'Maps' }),
    row('wizard-notes', 12, 12, { name: 'Notes' }), row('wizard-clock', 7, 7, { name: 'Clock' }), row('wizard-tasks', 4, 4, { name: 'Tasks' }),
    row('wizard-books', 1, 2, { name: 'Books' }), row('wizard-ux', 40, 41, { name: 'Wizard UX' })] };
  const notes = { 'wizard-messenger': { version: 97, text: 'Replies stay in their <b>thread</b>.' }, 'wizard-notes': { version: 12, text: 'Pinned notes come first.' },
    'wizard-tasks': { version: 4, text: 'Not just installed, so not shown.' }, 'wizard-books': { version: 1, text: 'About an older version.' },
    'wizard-ux': { version: 41, text: 'System app.' } };
  const { U } = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: [], failed: {}, notes,
    last: { at: '2026-11-09T04:31:07Z', updated: ['wizard-notes', 'wizard-clock'], rolled_back: [], failed: [] } }] });
  await U.loadApps();
  const h = U.html();
  assert.match(h, /<b>Messenger<\/b><span>Version 93 · latest 97<\/span><span data-osu-app-news>What’s new in 97: Replies stay in their &lt;b&gt;thread&lt;\/b&gt;\.<\/span>/);
  assert.match(h, /<b>Maps<\/b><span>Version 2 · latest 3<\/span><span data-osu-app-news>What’s new: no notes<\/span>/);
  assert.match(h, /<b>Notes<\/b><span>Version 12<\/span><span data-osu-app-news>What’s new in 12: Pinned notes come first\.<\/span>/, 'just installed by the last run');
  assert.match(h, /<b>Clock<\/b><span>Version 7<\/span><span data-osu-app-news>What’s new: no notes<\/span>/);
  assert.match(h, /<b>Books<\/b><span>Version 1 · latest 2<\/span><span data-osu-app-news>What’s new: no notes<\/span>/, 'a note for another version is not this one');
  assert.match(h, /<b>Tasks<\/b><span>Version 4<\/span><\/span>/, 'up to date but not just installed: no line');
  assert.doesNotMatch(h, /System app\./, 'system apps move with the release: no line');
});

test('What\u2019s new: held with a newer version shows it; an App Manager without notes shows no line at all', async () => {
  const INST = { installed: [row('wizard-maps', 2, 3, { name: 'Maps' })] };
  const { U } = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: ['wizard-maps'], failed: {}, notes: { 'wizard-maps': { version: 3, text: 'Offline maps.' } } }] });
  await U.loadApps();
  assert.match(U.html(), /data-osu-app-state="held">.*<span data-osu-app-news>What’s new in 3: Offline maps\.<\/span>/);
  for (const extra of [{}, { notes: ['bad'] }, { notes: 'bad' }]) {
    const r = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: [], failed: {}, ...extra }] });
    await r.U.loadApps();
    assert.doesNotMatch(r.U.html(), /data-osu-app-news/);
  }
  const off = await load({ apps: () => [200, INST] });
  await off.U.loadApps();
  assert.doesNotMatch(off.U.html(), /data-osu-app-news/, 'older App Manager (404): nothing about notes');
});

test('What\u2019s new: an app updated through Update now while held keeps its hold and still shows the new version (Codex P2)', async () => {
  const INST = { installed: [row('wizard-maps', 3, 3, { name: 'Maps' }), row('wizard-books', 2, 2, { name: 'Books' })] };
  const { U } = await load({ apps: () => [200, INST], mgr: () => [200, { ...MGR, holds: ['wizard-maps', 'wizard-books'], failed: {},
    notes: { 'wizard-maps': { version: 3, text: 'Offline maps.' }, 'wizard-books': { version: 2, text: 'Not just installed.' } },
    last: { at: '2026-11-09T04:31:07Z', updated: ['wizard-maps'], rolled_back: [], failed: [] } }] });
  await U.loadApps();
  const h = U.html();
  assert.match(h, /data-osu-app="wizard-maps" data-osu-app-state="held">.*<span data-osu-app-news>What’s new in 3: Offline maps\.<\/span>/);
  assert.match(h, /<b>Books<\/b><span>Version 2<\/span><\/span>/, 'held and up to date but not just updated: no line');
});

// Slice 5: a failed row links to the bug wizard-app-manager#524 filed or found (`failed[id].bug`).
test('a failed row links to its bug report; no link without one, for a bad URL, or for rows that are not failed', async () => {
  const url = 'https://github.com/humanitylabs-org/wizard-messenger/issues/12';
  const withBug = { ...MGR, failed: { ...MGR.failed, 'wizard-messenger': { ...MGR.failed['wizard-messenger'], bug: url },
    'wizard-music': { to: 5, at: 1, reason: 'old', bug: 'https://github.com/humanitylabs-org/wizard-music/issues/3' } } };
  const { U } = await load({ mgr: () => [200, withBug] });
  await U.loadApps();
  const h = U.html();
  assert.match(h, /<span data-osu-app-why>Version 97: a container keeps restarting &lt;b&gt;<\/span><a data-osu-app-bug href="https:\/\/github\.com\/humanitylabs-org\/wizard-messenger\/issues\/12" target="_blank" rel="noopener noreferrer">Bug report<\/a>/);
  assert.equal([...h.matchAll(/data-osu-app-bug/g)].length, 1, 'an old failure for another version gets no link');
  for (const bug of [undefined, 'javascript:alert(1)', 'https://github.com/a/b/pull/3', 'https://evil.test/a/b/issues/1', `${url}" onclick="x`]) {
    const failed = { 'wizard-messenger': { to: 97, at: 1, reason: 'r', ...(bug === undefined ? {} : { bug }) } };
    const r = await load({ mgr: () => [200, { ...MGR, failed }] });
    await r.U.loadApps();
    const hh = r.U.html();
    assert.match(hh, /data-osu-app="wizard-messenger" data-osu-app-state="failed"/);
    assert.doesNotMatch(hh, /data-osu-app-bug|Bug report/, String(bug));
  }
});

test('wizard-app-manager#764: an update asked for while another runs is queued; the row says Queued, not a refusal', async () => {
  const toasts = [];
  let queued = [];
  const { U, posts } = await load({ mgr: () => [200, { ...MGR, queued }],
    post: b => { queued = [{ app: b.app, at: 1762660000, name: 'Messenger' }]; return [200, { started: false, queued: [b.app], note: 'queued behind the update that is running' }]; } });
  await U.loadApps();
  tap(U, 'app-retry:wizard-messenger', { toast: (...a) => toasts.push(a) });
  for (let i = 0; i < 8; i++) await tick();
  assert.deepEqual(posts.at(-1).body, { action: 'apply', app: 'wizard-messenger' });
  assert.deepEqual(toasts, [['✓', 'Queued · Messenger: updates after the one running', 2200]]);
  const h = U.html();
  assert.match(rowOf(h, 'wizard-messenger'), /data-osu-app-state="busy">.*data-osu-app-msg="done" role="status">Queued · Messenger: updates after the one running<\/span>.*<span class="st-val">Queued<\/span>/);
  assert.doesNotMatch(rowOf(h, 'wizard-messenger'), /data-osu="app-/, 'no second Update now while it waits');
  // "Update all" queued (app null): every app with an update ready waits too, up-to-date ones don't.
  const all = await load({ mgr: () => [200, { ...MGR, holds: [], failed: {}, queued: [{ app: null, at: 1, name: 'All apps' }, 'junk'] }] });
  await all.U.loadApps();
  const ha = all.U.html();
  assert.match(rowOf(ha, 'wizard-messenger'), /<span class="st-val">Queued<\/span>/);
  assert.match(rowOf(ha, 'wizard-notes'), /<span class="st-val">Up to date<\/span>/);
});

test('wizard-app-manager#1618: with wizard/quiet-app-updates on, the App Manager history lists Recently updated; off, nothing', async () => {
  const history = [{ id: 'wizard-messenger', name: 'Messenger', from: 252, to: 253, version: '0.2.0-unified.16.253', at: 1797260400 },
    { id: 'cinequeue', name: 'Movies', moved: true, at: 1797256800 }, { id: 'wizard-notes', name: '<b>', at: 1797253200 },
    { id: 'bad', at: 'x' }, 'junk', null];
  const off = await load({ mgr: () => [200, { ...MGR, history }] });
  await off.U.loadApps();
  assert.doesNotMatch(off.U.html(), /Recently updated|data-osu-app-recent/, 'switch off: Settings as before');
  const on = await load({ mgr: () => [200, { ...MGR, history }] });
  on.document.documentElement.dataset.tweaks = 'wizard/update-bug-reports wizard/quiet-app-updates';
  await on.U.loadApps();
  const h = on.U.html();
  assert.match(h, /<span class="osu-lbl" data-osu-app-recent-lbl>Recently updated<\/span><div class="st-row static" data-osu-app-recent="wizard-messenger"><span class="st-tx"><b>Messenger<\/b><span>Updated to 0.2.0-unified.16.253 · 2026-12-14 15:00 UTC<\/span><\/span><\/div>/);
  assert.match(h, /data-osu-app-recent="cinequeue"><span class="st-tx"><b>Movies<\/b><span>Moved to its new release · 2026-12-14 14:00 UTC</);
  assert.match(h, /data-osu-app-recent="wizard-notes"><span class="st-tx"><b>&lt;b&gt;<\/b><span>Updated · 2026-12-14 13:00 UTC<\/span>/);
  assert.deepEqual([...h.matchAll(/data-osu-app-recent="([^"]+)"/g)].map(m => m[1]), ['wizard-messenger', 'cinequeue', 'wizard-notes']);
  const none = await load({ mgr: () => [200, MGR] });
  none.document.documentElement.dataset.tweaks = 'wizard/quiet-app-updates';
  await none.U.loadApps();
  assert.doesNotMatch(none.U.html(), /Recently updated/, 'an App Manager without history: nothing');
});
