// owner-correction: humanitylabs-org/wizard-ux#3360 · 2026-12-30 · "Philosopher chats dont seem to be loading cached when Tailscale is off"
// The real web/core/agents.js and web/live.js in a vm, on one device (localStorage + IndexedDB) that outlives a relaunch,
// with a box that can go out of reach while the device itself stays online.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { liveSource } from './helpers/helper-working-harness.mjs';
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';

const agentsSource = readFileSync(new URL('../web/core/agents.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await tick(10); } assert.fail('never: ' + what); };
const AGENTS = [{ id: 'hermes', label: 'Wizard', privacy: 'standard', is_default: true, status: 'running' },
  { id: 'philosopher', label: 'Philosopher', privacy: 'standard', status: 'running', appearance: { hue: 40 } },
  { id: 'diary', label: 'Diary', privacy: 'private', status: 'running' }];

// The one IndexedDB store the thread cache uses, kept for the device's whole life.
const fakeIdb = kept => {
  const later = (r, result) => { queueMicrotask(() => { r.result = result; r.onsuccess?.(); }); return r; };
  const st = { getAll: () => later({}, [...kept.values()].map(v => structuredClone(v))), put: v => { kept.set(v.id, structuredClone(v)); }, delete: id => { kept.delete(id); } };
  return { open: () => later({}, { transaction: () => ({ objectStore: () => st }) }) };
};

function device({ agents = AGENTS, main = 1, status = 'completed' } = {}) {
  const now = Date.now(), storage = new Map(), kept = new Map();
  const box = { up: true, agents, agentsWait: null, legacy: false, unnamed: false, reads: [], lists: {
    '': Array.from({ length: main }, (_, i) => 'main-' + i), philosopher: ['ph-1', 'ph-2'], diary: ['diary-1'] } };
  const raw = (id, agent) => ({ id, title: 'Title ' + id, source: 'wizard-mobile', status, message_count: 2, agent: agent || 'hermes',
    wizard_last_user_at: now / 1000 - 90, wizard_last_assistant_at: now / 1000 - 60, wizard_activity_at: now / 1000 - 60 });
  const ownerOf = id => Object.keys(box.lists).find(a => box.lists[a].includes(id));
  // Starts the app: a new page on the same device.
  const hides = []; // the page's pagehide listeners
  const launch = (between = () => {}) => {
    hides.length = 0;
    const ctx = {
      console, AbortSignal, AbortController, URL, URLSearchParams, setTimeout, clearTimeout, queueMicrotask, structuredClone, setInterval() {}, indexedDB: fakeIdb(kept),
      document: { documentElement: { dataset: {} }, readyState: 'complete', hidden: false, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
      location: { origin: 'https://box.invalid' }, navigator: { onLine: true }, crypto: { randomUUID: () => 'id-' + Math.random() },
      localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
      addEventListener(type, fn) { if (type === 'pagehide') hides.push(fn); }, WizConfig: { dayStart: n => n - n % 864e5 },
      async fetch(url, init = {}) {
        const u = new URL(String(url), 'https://box.invalid'), p = u.pathname, agent = (u.searchParams.get('agent') || '').replace('hermes', '');
        if (!box.up) throw new TypeError('Failed to fetch');
        let value = {}, code = 200;
        const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
        if (p === '/wizard/v1/agents') { if (box.agentsWait) await box.agentsWait; value = { agents: box.agents }; }
        else if (p === '/wizard/hermes/api/sessions' && agent && agent === box.failAgent) code = 502;
        else if (p === '/wizard/hermes/api/sessions') value = { data: (box.lists[agent] || []).map(id => raw(id, agent)), ...(box.legacy ? {} : { list_version: 1, window: 'archive-50' }), has_more: false };
        else if (m?.[2]) { box.reads.push(m[1]); value = { data: [{ id: 1, role: 'user', content: 'Q ' + m[1], timestamp: 1 }, { id: 2, role: 'assistant', content: 'A ' + m[1], timestamp: 2 }], has_more: false }; }
        else if (m) value = { session: { ...raw(m[1], ownerOf(m[1])), wizard_retry_input: '' } };
        else if (p === '/wizard/thread-seen') value = { state: { initializedAt: 1, threads: {} } };
        if (box.unnamed && value.session) delete value.session.agent; // (a box whose thread detail names no agent)
        return { ok: code === 200, status: code, json: async () => structuredClone(value) };
      },
    };
    ctx.window = ctx; vm.createContext(ctx);
    vm.runInContext(agentsSource, ctx);
    const run = () => { runWithChatsModel(liveSource(), ctx); return { L: ctx.WizLive, A: ctx.WosAgents, ctx }; };
    const wait = between(ctx); return wait ? wait.then(run) : run();
  };
  return { box, storage, kept, launch, hide: () => hides.forEach(fn => fn()) };
}
const answer = saved => saved?.rows?.at(-1)?.content;
const listed = L => [...L.sessionsFor('')].map(s => s.id);

test('opened online, then the box is out of reach: the copy is there on the same page and after a relaunch, with its row', async () => {
  const d = device(), page = d.launch();
  await page.L.refresh(); await page.L.messages('ph-1'); await page.L.messages('main-0'); await page.L.messages('diary-1');
  await until(() => d.kept.has('ph-1') && d.kept.has('main-0'), 'copies stored');
  d.box.up = false; await page.L.refresh();
  assert.equal(page.L.downKnown(), true);
  assert.equal(answer(page.L.savedMessages('ph-1')), 'A ph-1');

  const again = d.launch(), { L, A } = again; await L.savedLoaded;
  const check = when => {
    assert.ok(listed(L).includes('ph-1') && listed(L).includes('main-0'), `${when}: listed in Chats: ${listed(L)}`);
    assert.ok([...L.sessionsFor('philosopher')].some(s => s.id === 'ph-1'), `${when}: in Philosopher's own list`);
    assert.equal(L.agentOf('ph-1'), 'philosopher'); assert.equal(A.get('philosopher')?.label, 'Philosopher');
    assert.equal(answer(L.savedMessages('ph-1')), 'A ph-1', when); assert.equal(answer(L.savedMessages('main-0')), 'A main-0', when);
    assert.equal(L.cachedMessages('ph-1'), null, `${when}: a stored list never vouches for a copy as current`);
  };
  check('at launch');
  await L.refresh(); await L.refreshAgents(); // both reads fail
  check('after the failed reads');
  assert.equal(L.downKnown(), true);
  // Nothing of the private agent's was kept, in either store.
  assert.ok(!listed(L).includes('diary-1')); assert.equal(L.savedMessages('diary-1'), null); assert.equal(d.kept.has('diary-1'), false);
  assert.ok(![...d.storage.entries()].some(([k, v]) => /snapshot/.test(k) && /diary/i.test(v)), 'the stored lists name no private agent');
  // Wizard answers again: the live lists replace the stored ones, private agent included.
  d.box.up = true; await tick(5); await L.refresh();
  await until(() => listed(L).includes('diary-1'), 'the live agents list is read again by itself'); assert.equal(A.restored, false); assert.equal(!!L.statusFor('philosopher').cached, false);
});

test('the agents read fails before live.js has run: the stored lists still come back, and the live one once the box answers', async () => {
  const d = device(), page = d.launch();
  await page.L.refresh(); await page.L.messages('ph-1'); await until(() => d.kept.has('ph-1'), 'copy stored');
  d.box.up = false;
  const { L, A } = await d.launch(ctx => ctx.WosAgents.load()); await L.savedLoaded;
  assert.equal(A.ready, true); assert.ok(A.error); assert.ok(listed(L).includes('ph-1')); assert.equal(answer(L.savedMessages('ph-1')), 'A ph-1');
  d.box.up = true; await tick(5); await L.refresh();
  await until(() => listed(L).includes('diary-1') && !A.restored, 'read again by itself');
});

test('with no agents list and no chat list at all after a relaunch, the copy still serves its thread', async () => {
  const d = device(), page = d.launch();
  await page.L.refresh(); await page.L.messages('ph-1'); await until(() => d.kept.has('ph-1'), 'copy stored');
  d.box.up = false; d.storage.clear();
  const { L } = d.launch(); await L.savedLoaded;
  assert.equal(L.agentOf('ph-1'), ''); assert.equal(answer(L.savedMessages('ph-1')), 'A ph-1');
});

test('a thread read before the agents list loaded is stored once that list says its agent is not private', async () => {
  const d = device(); let land; d.box.agentsWait = new Promise(r => { land = r; });
  const { L } = d.launch();
  assert.equal(answer({ rows: await L.messages('ph-1') }), 'A ph-1'); await L.messages('diary-1');
  await tick(20); assert.equal(d.kept.size, 0, 'nobody can say yet whether these agents are private');
  land(); await L.refresh();
  await until(() => d.kept.has('ph-1'), 'the held read stored');
  assert.equal(d.kept.get('ph-1').agent, 'philosopher');
  await tick(50); assert.equal(d.kept.has('diary-1'), false, 'the private agent\'s is dropped');
});

test('an agent turned private since: a stored record never vouches for it, and its copies and rows go', async () => {
  const d = device(), page = d.launch(); d.box.lists.philosopher = ['ph-1'];
  await page.L.refresh(); await page.L.messages('ph-1'); await until(() => d.kept.has('ph-1'), 'copy stored');
  d.box.lists.philosopher = ['ph-1', 'ph-2'];
  d.box.agents = AGENTS.map(a => a.id === 'philosopher' ? { ...a, privacy: 'private' } : a);
  let land; d.box.agentsWait = new Promise(r => { land = r; });
  const { L } = d.launch(); await L.savedLoaded; await L.messages('ph-2'); await tick(20);
  assert.equal(d.kept.has('ph-2'), false, 'read under the stored record: held, not stored');
  land(); await L.refresh(); await until(() => !d.kept.has('ph-1'), 'the old copy removed');
  await tick(50); assert.equal(d.kept.has('ph-2'), false); assert.equal(L.savedMessages('ph-1'), null);
  assert.ok(![...d.storage.entries()].some(([k, v]) => /agents-snapshot/.test(k) && /ph-1/.test(v)), 'its rows left the stored list');
});

test('Ready threads of a standard agent are saved ahead like main ones, a private agent\'s never', async () => {
  const d = device(), { L } = d.launch();
  await L.refresh(); await until(() => d.kept.has('ph-1') && d.kept.has('ph-2') && d.kept.has('main-0'), 'saved ahead');
  await tick(300); assert.ok(!d.box.reads.includes('diary-1')); assert.equal(d.kept.has('diary-1'), false);
});

test('reads of other threads never push out the threads opened last by hand; at most 40 copies stay', async () => {
  const d = device({ main: 60 }), { L } = d.launch();
  d.box.lists.philosopher = ['ph-1']; await L.refresh(); await L.messages('ph-1'); await until(() => d.kept.has('ph-1'), 'copy stored');
  for (let i = 0; i < 60; i++) { await L.peekMessages('main-' + i); await tick(1); }
  await tick(50); assert.ok(d.kept.size <= 40, `${d.kept.size} copies`);
  assert.ok(d.kept.has('ph-1'), 'the thread opened by hand kept its copy');
  assert.ok(d.kept.has('main-59'), 'the newest reads stay too');
});

// wizard-ux issue 3362: a private agent's chat reopened after a restart is read by its id before any list says whose it is.
for (const legacy of [true, false]) test(`a private agent's chat reopened after an offline restart is never written to the device (${legacy ? 'whole' : 'windowed'} list)`, async () => {
  const d = device(), written = () => JSON.stringify([...d.storage]) + JSON.stringify([...d.kept.values()]);
  d.box.legacy = legacy; d.box.unnamed = true; d.box.lists[''].push('old-main');
  const first = d.launch(); await first.L.refresh(); await first.L.messages('diary-1'); d.hide();
  d.box.up = false;
  let land; d.box.agentsWait = new Promise(r => { land = r; });
  const { L } = d.launch(); await L.savedLoaded; await L.refresh();
  // The box answers again: the main list first, then the open chat by its id, the agents' lists last.
  d.box.up = true; d.box.lists[''] = ['main-0']; const reading = L.refresh(); await until(() => L.at && !L.cached, 'the main list read');
  if (legacy) assert.ok(!L.windows.hermes);
  await L.messages('diary-1'); await L.messages('old-main'); await L.messages('ph-1');
  await tick(20); d.hide();
  assert.match(written(), /Title main-0/, 'the main list is stored');
  assert.doesNotMatch(written(), /Title diary-1|A diary-1/, 'nobody can say yet whose it is');
  land(); await reading; await L.refresh(); await until(() => d.kept.has('ph-1') && d.kept.has('old-main'), 'the others are stored once the lists are in');
  d.hide(); await tick(20);
  assert.doesNotMatch(written(), /Title diary-1|A diary-1/); assert.equal(d.kept.has('diary-1'), false);
  assert.ok(![...L.sessions].some(s => s.id === 'diary-1'), 'not in the main agent\'s list'); assert.equal(L.agentOf('diary-1'), 'diary');
  assert.equal([...L.unified()].filter(s => s.id === 'diary-1').length, 1); assert.equal(L.session('diary-1').agent, 'diary');
});

test('while the private agent\'s list cannot be read, a chat known only by its id stays unwritten; a wrong copy kept earlier goes', async () => {
  const d = device(), store = () => JSON.stringify([...d.storage]); d.box.legacy = d.box.unnamed = true;
  d.kept.set('diary-1', { id: 'diary-1', rows: [{ id: 1, role: 'assistant', content: 'A diary-1' }], rev: '', at: 1 });
  const { L } = d.launch(); d.box.failAgent = 'diary'; await L.refresh(); await L.sessionInfo('diary-1'); await L.refresh(); d.hide();
  assert.doesNotMatch(store(), /Title diary-1/);
  d.box.failAgent = ''; await L.refreshAgents(L.deferred, 'diary'); await until(() => !d.kept.has('diary-1'), 'the wrong copy removed'); d.hide();
  assert.doesNotMatch(store(), /Title diary-1/);
});
