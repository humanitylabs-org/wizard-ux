import test from 'node:test';
import assert from 'node:assert/strict';
import { helperWorkingHarness, liveSource } from './helpers/helper-working-harness.mjs';

// wizard-ux issue 2425: the Chats list read carries the device's list overrides in its URL. The box's snooze records
// (thread-dispositions: every snooze, and every un-snooze a reply makes) were all copied into it, so on a well-used
// Wizard the URL passed 8 KB and the phone-facing proxy refused it with HTTP 414. The list then stayed stale on that
// device: a chat started on the other device never showed. Synthetic ids only, no owner content.
const URL_MAX = 8192; // what the ingress refused at (HTTP 414) in the report
const row = id => ({ id, title: 'Synthetic ' + id, source: 'wizard-mobile', status: 'completed', message_count: 2,
  wizard_last_user_at: 100, wizard_last_assistant_at: 200 });
function box({ records = 200, agentRecords = 0, urlMax = URL_MAX, shared = null, slimStatus = 200 } = {}) {
  const start = row('wizard_synth_desktop_old');
  const h = helperWorkingHarness({ source: liveSource(), row: start, detail: { session: start } });
  Object.assign(h.context.WosAgents, { ready: true, load: async () => {} });
  const state = {};
  const now = Date.now();
  for (let i = 0; i < records; i++) state[`direct:wizard_synth_disposition_${String(i).padStart(4, '0')}`] =
    { deferred: i % 10 === 0, updatedAt: new Date(now - i * 60000).toISOString(), agent_id: 'hermes', session_id: `wizard_synth_disposition_${i}` };
  for (let i = 0; i < agentRecords; i++) state[`agent/helper/direct:wizard_synth_helper_${i}`] =
    { deferred: true, updatedAt: new Date(now - i * 60000).toISOString(), agent_id: 'helper', session_id: `wizard_synth_helper_${i}` };
  const rows = shared || [start], urls = [], slim = [];
  h.context.fetch = async (url) => {
    const u = new URL(url, 'https://test.invalid');
    if (u.pathname === '/wizard/hermes/api/sessions') {
      (u.searchParams.get('fields') === 'slim' ? slim : urls).push(String(url));
      if (u.searchParams.get('fields') === 'slim' && slimStatus !== 200) return { ok: false, status: slimStatus, json: async () => ({}) };
      if (String(url).length > urlMax) return { ok: false, status: 414, json: async () => { throw new Error('html body'); } };
      if ((u.searchParams.get('overrides') || '').length > 32000) return { ok: false, status: 400, json: async () => ({ error: { message: 'list overrides too large' } }) };
      if (u.searchParams.get('fields') === 'slim') return { ok: true, status: 200, json: async () => ({ object: 'list', fields: 'slim', build: 'b' + rows.length, account_scope: 'synthetic', snapshot: 's', has_more: false,
        data: rows.map(r => ({ id: r.id, agent: 'hermes', title: r.title, preview: '', status: 'completed', cardTime: new Date(now).toISOString(), archived: false })) }) };
      return { ok: true, status: 200, json: async () => ({ data: structuredClone(rows), list_version: 1, window: 'archive-50', has_more: false, build: 'b' + rows.length, snapshot: 's' }) };
    }
    if (u.pathname === '/wizard/thread-dispositions') return { ok: true, status: 200, json: async () => ({ state: structuredClone(state) }) };
    if (u.pathname === '/wizard/thread-seen') return { ok: true, status: 200, json: async () => ({ state: { initializedAt: now, threads: {} } }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const run = async () => { for (const t of h.timers.splice(0)) if (t.ms === 0) await t.fn(); await new Promise(r => setTimeout(r, 0)); };
  const overridesOf = url => JSON.parse(new URL(url, 'https://test.invalid').searchParams.get('overrides') || '{}');
  return { ...h, rows, urls, slim, run, state, overridesOf };
}
const ids = L => Array.from(L.sessions, s => s.id);

test('a chat started on the other device shows, however many snooze records the box holds', async () => {
  const b = box({ records: 400 });
  await b.L.refresh(); await b.run();
  b.rows.unshift(row('wizard_synth_phone_new')); // started on the phone
  b.advance(15000); await b.L.refresh(); await b.run();
  assert.equal(b.L.error, '', 'the list read is not refused');
  assert.ok(ids(b.L).includes('wizard_synth_phone_new'), 'the new chat is in the list');
  for (const url of [...b.urls, ...b.slim]) assert.ok(url.length <= URL_MAX, `every list URL fits the proxy (${url.length})`);
  assert.ok(b.slim.length >= 1, 'the title index (search) was read too');
});

test('a proxy that refuses a shorter URL still gets a working list and title index (HTTP 414 recovers)', async () => {
  const b = box({ records: 40, urlMax: 1500 });
  await b.L.refresh(); await b.run();
  b.rows.unshift(row('wizard_synth_desktop_new'));
  b.advance(15000); await b.L.refresh(); await b.run();
  assert.equal(b.L.error, '');
  assert.ok(ids(b.L).includes('wizard_synth_desktop_new'));
  const all = () => [...b.urls, ...b.slim];
  assert.ok(all().some(u => u.length > 1500), 'a read was refused on the way');
  const refused = all().filter(u => u.length > 1500).length;
  b.advance(15000); await b.L.refresh(); await b.run();
  assert.equal(all().filter(u => u.length > 1500).length, refused, 'later reads start at the size that worked, nothing is refused again');
  assert.ok(b.urls.slice(-1)[0].length <= 1500 && Object.keys(b.overridesOf(b.urls.slice(-1)[0])).length > 0, 'and still carry the newest overrides');
  assert.ok(b.slim.some(u => u.length <= 1500), 'the title index recovered too');
});

test('overrides keep what only the device knows; the box\'s own main-agent snoozes go last', async () => {
  const b = box({ records: 400, agentRecords: 3 });
  await b.L.refresh(); await b.run();
  const now = new Date().toISOString();
  b.context.localStorage.setItem('wizard.mobile.restored-threads.v1', JSON.stringify({ wizard_synth_local_restore: now }));
  b.advance(15000); await b.L.refresh(); await b.run();
  const o = b.overridesOf(b.urls.slice(-1)[0]);
  assert.ok(o.wizard_synth_local_restore?.restoredAt, 'the device-only restore is sent');
  assert.equal(Object.keys(o).filter(k => k.startsWith('wizard_synth_disposition_')).length < 400, true, 'not every box record rides along');
  // A small set still goes whole, so nothing changes for a Wizard with few snoozes.
  const small = box({ records: 5 });
  await small.L.refresh(); await small.run(); small.advance(15000); await small.L.refresh(); await small.run();
  assert.equal(Object.keys(small.overridesOf(small.urls.slice(-1)[0])).length, 5);
});

test('the Chats list read itself recovers from a 414 when search is not asking first', async () => {
  const b = box({ records: 40, urlMax: 1500, slimStatus: 502 });
  await b.L.refresh(); await b.run();
  b.rows.unshift(row('wizard_synth_desktop_new'));
  b.advance(15000); await b.L.refresh(); await b.run();
  assert.ok(b.urls.some(u => u.length > 1500), 'the list read was refused first');
  assert.equal(b.L.error, '');
  assert.ok(ids(b.L).includes('wizard_synth_desktop_new'));
  assert.ok(b.urls.slice(-1)[0].includes('window=archive-50'), 'still the slim archive window, not the older full list');
});

test('two devices on one box: a chat started on either shows on the other, on refresh and after a reload', async () => {
  const shared = [row('wizard_synth_shared_old')];
  const desktop = box({ records: 400, shared }), phone = box({ records: 400, shared });
  for (const d of [desktop, phone]) { await d.L.refresh(); await d.run(); d.advance(15000); await d.L.refresh(); await d.run(); }
  shared.unshift(row('wizard_synth_from_desktop'));
  await phone.L.refresh(); await phone.run();
  assert.ok(ids(phone.L).includes('wizard_synth_from_desktop'), 'desktop chat on the phone');
  shared.unshift(row('wizard_synth_from_phone'));
  await desktop.L.refresh(); await desktop.run();
  assert.ok(ids(desktop.L).includes('wizard_synth_from_phone'), 'phone chat on the desktop');
  // Reload: a fresh client on the same storage (snapshot + snooze records from the last read) reads the list again.
  const reloaded = box({ records: 400, shared });
  reloaded.L.deferred = structuredClone(desktop.L.deferred);
  await reloaded.L.refresh(); await reloaded.run();
  assert.equal(reloaded.L.error, '');
  assert.deepEqual(ids(reloaded.L).slice(0, 2), ['wizard_synth_from_phone', 'wizard_synth_from_desktop']);
  for (const d of [desktop, phone, reloaded]) for (const u of [...d.urls, ...d.slim]) assert.ok(u.length <= URL_MAX);
});

test('a routed agent over the budget keeps its newest snoozes, whatever order the box lists them in', async () => {
  const start = row('wizard_synth_routed_old');
  const h = helperWorkingHarness({ source: liveSource().replace('window.__wizLiveInternals = {', 'window.__wizLiveInternals = { listOverrides,'), row: start, detail: { session: start } });
  const now = Date.now(), deferred = {};
  // Oldest first, so insertion order alone would keep the stale ones.
  for (let i = 199; i >= 0; i--) deferred[`agent/helper/direct:wizard_synth_routed_${i}`] = { deferred: true, updatedAt: new Date(now - i * 60000).toISOString() };
  h.L.deferred = deferred;
  const o = h.api.listOverrides('helper', 4000);
  assert.ok(o.wizard_synth_routed_0, 'the newest snooze is sent');
  assert.equal(o.wizard_synth_routed_199, undefined, 'the oldest is the one left out');
  assert.ok(encodeURIComponent(JSON.stringify(o)).length <= 4000);
  assert.equal(Object.keys(h.api.listOverrides('')).filter(k => k.startsWith('wizard_synth_routed_')).length, 0, 'never sent with the main list');
});
