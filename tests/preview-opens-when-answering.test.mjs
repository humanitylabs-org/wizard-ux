// An agent-built app's preview opens beside its chat only once it really answers (humanitylabs-org/wizard-ux#2809).
// Runs the real core/chats-threadpaint.js with fetch, localStorage and the App Manager stubbed:
//  - a first start whose app never answers (403 on every probe) opens nothing and does not spend the "opened once"
//    mark, so a later visit, when the App Manager lists the preview as running and the app answers, opens it once;
//  - Open on a preview that doesn't answer shows the row's plain reason (Try again) instead of the app's raw error page.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { partBody } from './fixtures/chats-parts.mjs';

const SHA = 'e'.repeat(64), SHA_OLD = 'f'.repeat(64);
const link = (id, sha) => `https://wizard.example/wizard-os-home/?view=install&build=${id}&sha256=${sha}`;
const turns = [{ a: { at: 10, text: `Here is Galactic Calculator.\n${link('galactic-calculator', SHA)}` } }];

// One device: localStorage survives page loads; each load() is a fresh page running the real code.
function device() {
  const store = new Map();
  return {
    store,
    load({ previews = {}, status = () => 200, hidden = false, rail = null, bar = false, apps = {} } = {}) {
      const routed = [], probes = [], listeners = [];
      const win = { WosAppRail: rail, WizCore: { apps: () => ({ APP: apps }), appPreviews: () => previews, appMetadata: () => null, refreshPreviews: async () => {}, refreshApps: async () => {},
        deeplink: { route: u => routed.push(u) } } };
      const storeInstall = { ownerRequest: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }), followInstall: async () => {} };
      const ctx = { window: win, CSS: { escape: s => s }, URL, Map, Set, Date, Promise, console, String, Number,
        document: { hidden, documentElement: { dataset: bar ? { aadTabs: 'bar' } : {} }, addEventListener: (type, fn) => listeners.push(fn), querySelectorAll: () => [] },
        localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
        location: { href: 'https://wizard.example/', pathname: '/' },
        esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
        setTimeout: fn => { Promise.resolve().then(fn); return 0; },
        fetch: async url => { probes.push(url); const s = status(url); if (s === 0) throw new TypeError('Failed to fetch'); return { ok: s >= 200 && s < 300, status: s }; },
        __storeInstall: async () => storeInstall };
      vm.createContext(ctx);
      const body = partBody('threadpaint').replace("import('/wizard-os-home/store/store-install.js')", '__storeInstall()');
      const P = vm.runInContext(`(() => { ${body}\n return { previewFor, pvBar, pvStart, pvThread, PV }; })()`, ctx);
      const click = key => { for (const fn of listeners) fn({ target: { closest: sel => (sel === '[data-pv-open]' ? { dataset: { pvOpen: key } } : null) } }); };
      return { P, routed, probes, click, ctx };
    },
  };
}
const settle = async () => { for (let i = 0; i < 200; i++) await new Promise(r => setImmediate(r)); };
const MARK = 'wz.preview-opened:' + SHA;
const running = { 'galactic-calculator': { session: 't1', sha256: SHA } };

test('a first start whose app never answers opens nothing and keeps the "opened once" mark unspent', async () => {
  const d = device();
  const page = d.load({ status: () => 403 });
  page.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.equal(page.P.PV.get('t1\ngalactic-calculator').state, 'failed', 'the row says the preview didn’t start');
  assert.match(page.P.pvBar('t1'), /data-pv-retry=/, 'with Try again');
  assert.ok(page.probes.length > 1, 'it waited for the app to answer');
  assert.deepEqual(page.routed, [], 'nothing opened');
  assert.equal(d.store.get(MARK), undefined, 'the mark is not spent on a start that never opened');
});

test('a later visit, once the running preview answers, opens it once and only then sets the mark', async () => {
  const d = device();
  d.load({ status: () => 403 }).P.previewFor({ thread: 't1' }, turns);
  await settle();
  const later = d.load({ previews: running, status: () => 200 });
  later.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.deepEqual(later.routed, ['/?open=galactic-calculator'], 'it opens beside the chat by itself');
  assert.ok(later.probes.length >= 1, 'only after the app answered');
  assert.equal(d.store.get(MARK), '1', 'the mark is set after it opened');
  const again = d.load({ previews: running, status: () => 200 });
  again.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.deepEqual(again.routed, [], 'opened once: the next visit shows Open and does not open again');
});

test('a running preview that does not answer yet is not opened blind and keeps the mark unspent', async () => {
  const d = device();
  const page = d.load({ previews: running, status: () => 403 });
  page.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.deepEqual(page.routed, [], 'nothing opened');
  assert.equal(d.store.get(MARK), undefined);
  assert.match(page.P.pvBar('t1'), /can’t open in this window yet/, 'the row says why in plain words');
});

test('a first start that answers opens beside the chat and sets the mark', async () => {
  const d = device();
  const page = d.load({ status: () => 200 });
  page.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.equal(page.P.PV.get('t1\ngalactic-calculator').state, 'ready');
  assert.deepEqual(page.routed, ['/?open=galactic-calculator']);
  assert.equal(d.store.get(MARK), '1');
});

test('Open on a preview that answers 403 shows the failed row and routes nothing', async () => {
  const d = device(); d.store.set(MARK, '1');
  const page = d.load({ previews: running, status: () => 403 });
  page.P.previewFor({ thread: 't1' }, turns);
  page.click('t1\ngalactic-calculator');
  await settle();
  assert.deepEqual(page.routed, [], 'no raw error page');
  const st = page.P.PV.get('t1\ngalactic-calculator');
  assert.equal(st.state, 'failed');
  assert.match(st.error, /This app can’t open in this window yet/);
  assert.match(page.P.pvBar('t1'), /data-pv-retry=/, 'Try again');
});

test('Open on a stopped preview (5xx, 404 or no answer) says it is not answering; on 200 it opens', async () => {
  for (const s of [502, 404, 0]) {
    const d = device(); d.store.set(MARK, '1');
    const page = d.load({ previews: running, status: () => s });
    page.P.previewFor({ thread: 't1' }, turns);
    page.click('t1\ngalactic-calculator');
    await settle();
    assert.deepEqual(page.routed, [], `${s}: nothing opened`);
    assert.match(page.P.PV.get('t1\ngalactic-calculator').error, /The app isn’t answering yet/, `${s}`);
  }
  const d = device(); d.store.set(MARK, '1');
  const page = d.load({ previews: running, status: () => 200 });
  page.P.previewFor({ thread: 't1' }, turns);
  page.click('t1\ngalactic-calculator');
  await settle();
  assert.deepEqual(page.routed, ['/?open=galactic-calculator']);
  assert.equal(page.probes.length, 1, 'one probe, then open');
});

test('Open on an app saved to Apps that does not answer keeps its row (no preview restart) and says why', async () => {
  const d = device();
  const page = d.load({ status: () => 503 });
  page.P.PV.set('t1\ngalactic-calculator', { thread: 't1', id: 'galactic-calculator', sha: SHA_OLD, state: 'saved' });
  page.click('t1\ngalactic-calculator');
  await settle();
  const st = page.P.PV.get('t1\ngalactic-calculator');
  assert.equal(st.state, 'saved');
  assert.match(page.P.pvBar('t1'), /in your apps<em class="pv-err">The app isn’t answering yet/);
  assert.deepEqual(page.routed, []);
});

test('Open whose probe ends after the row changed (saved meanwhile) leaves the current row alone', async () => {
  const d = device(); d.store.set(MARK, '1');
  let release; const gate = new Promise(r => { release = r; });
  const page = d.load({ previews: running, status: () => 403 });
  page.P.previewFor({ thread: 't1' }, turns);
  const slow = page.ctx.fetch; page.ctx.fetch = async url => { await gate; return slow(url); };
  page.click('t1\ngalactic-calculator');
  page.P.PV.set('t1\ngalactic-calculator', { thread: 't1', id: 'galactic-calculator', sha: SHA, state: 'saved' });   // Save landed
  release(); await settle();
  const st = page.P.PV.get('t1\ngalactic-calculator');
  assert.equal(st.state, 'saved', 'the saved row stays saved');
  assert.ok(!st.error, 'and gets no stale reason');
  assert.deepEqual(page.routed, []);
});

// Agent chat parity (AGENTS.md): the same behaviour for the main agent and a host-profile, container and restricted
// agent's chat, each with the SAME thread id; the preview's session is the bare id (main) or `<agent>:<thread>`.
const KINDS = { main: '', 'host-profile': 'qa-host-profile', container: 'qa-container', restricted: 'qa-restricted' };
for (const [kind, agent] of Object.entries(KINDS)) test(`main versus routed: a ${kind} chat opens its preview once it answers, and Open on 403 says why`, async () => {
  const d = device(), w = { thread: 'sid', agent };
  const first = d.load({ status: () => 403 });
  first.P.previewFor(w, turns, agent);
  await settle();
  const own = first.P.pvThread('sid', agent);
  assert.equal(own, agent ? `${agent}:sid` : 'sid');
  assert.equal(first.P.PV.get(own + '\ngalactic-calculator').state, 'failed', `${kind}: the failed start belongs to its own chat`);
  assert.deepEqual(first.routed, [], `${kind}: nothing opened`);
  assert.equal(d.store.get(MARK), undefined, `${kind}: mark unspent`);
  // another kind's running preview of a same-id chat never opens from this chat
  for (const [okind, oagent] of Object.entries(KINDS)) if (okind !== kind) {
    const other = d.load({ previews: { 'galactic-calculator': { session: oagent ? `${oagent}:sid` : 'sid', sha256: SHA } }, status: () => 200 });
    other.P.previewFor(w, turns, agent); await settle();
    assert.deepEqual(other.routed, [], `${kind}: ${okind}'s preview is not opened from this chat`);
    assert.equal(other.P.PV.get(own + '\ngalactic-calculator').state, 'elsewhere');
  }
  const later = d.load({ previews: { 'galactic-calculator': { session: own, sha256: SHA } }, status: () => 200 });
  later.P.previewFor(w, turns, agent); await settle();
  assert.deepEqual(later.routed, ['/?open=galactic-calculator'], `${kind}: its own preview opens once it answers`);
  assert.equal(d.store.get(MARK), '1');
  const stopped = d.load({ previews: { 'galactic-calculator': { session: own, sha256: SHA } }, status: () => 403 });
  stopped.P.previewFor(w, turns, agent);
  stopped.click(own + '\ngalactic-calculator'); await settle();
  assert.deepEqual(stopped.routed, [], `${kind}: Open on 403 routes nothing`);
  assert.match(stopped.P.pvBar(own), /This app can’t open in this window yet\.<\/em><\/span><button type="button" data-pv-retry=/, `${kind}: plain reason with Try again`);
});

// wizard-ux#2906 (James, 11 Dec 2026: "preview should open split screen ... reuse that functionality"): on the wide AI
// apps desktop the preview goes on the right of the split view (WosAppRail.openSplit), AI Chats staying on the left;
// already a side of the split it is only reloaded; the narrower window's app bar, the phone and Desks open it as before.
function fakeRail(state) {
  const r = { calls: [], get state() { return state; }, openSplit: id => { r.calls.push(id); state = { ...state, split: true, left: 'wizard', right: id }; return true; } };
  return r;
}
const calc = { 'galactic-calculator': { id: 'galactic-calculator', name: 'Galactic Calculator' } };
test('wide AI apps desktop: the automatic open and Open put the preview on the right of the split, the chat on the left', async () => {
  const d = device(), rail = fakeRail({ view: 'ai-apps', split: false, left: null, right: null });
  const page = d.load({ status: () => 200, rail, apps: calc });
  page.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.deepEqual(rail.calls, ['galactic-calculator'], 'the automatic open uses the split view');
  assert.deepEqual(page.routed, [], 'no plain open (it would replace the chat)');
  page.click('t1\ngalactic-calculator');
  await settle();
  assert.deepEqual(rail.calls, ['galactic-calculator'], 'Open while it is the right side: nothing moves (only the reload)');
  assert.deepEqual(page.routed, []);
});
test('wide AI apps desktop: Open with another app on the right puts the preview there', async () => {
  const d = device(); d.store.set(MARK, '1');
  const rail = fakeRail({ view: 'ai-apps', split: true, left: 'wizard', right: 'notes' });
  const page = d.load({ previews: running, status: () => 200, rail, apps: calc });
  page.P.previewFor({ thread: 't1' }, turns);
  await settle();
  assert.deepEqual(rail.calls, [], 'opened once already: no automatic open');
  page.click('t1\ngalactic-calculator');
  await settle();
  assert.deepEqual(rail.calls, ['galactic-calculator']);
  assert.deepEqual(page.routed, []);
});
test('narrow window (app bar), phone or an app the registry does not know: opens as before', async () => {
  for (const opts of [{ bar: true, apps: calc }, { rail: null, apps: calc }, { apps: {} }]) {
    const d = device(), rail = fakeRail({ view: 'ai-apps', split: false, left: null, right: null });
    const page = d.load({ status: () => 200, rail: 'rail' in opts ? opts.rail : rail, bar: !!opts.bar, apps: opts.apps });
    page.P.previewFor({ thread: 't1' }, turns);
    await settle();
    assert.deepEqual(rail.calls, [], JSON.stringify(opts) + ': no split');
    assert.deepEqual(page.routed, ['/?open=galactic-calculator'], JSON.stringify(opts) + ': the plain open');
  }
});
// Agent chat parity for the split (wizard-ux#2906): a host-profile, container or restricted agent's chat puts its own
// preview on the right of the split exactly like the main agent's (automatic open and Open), leaving the chat itself
// untouched on the left; another kind's preview of a same-id chat is never put there from this chat.
for (const [kind, agent] of Object.entries(KINDS)) test(`main versus routed: a ${kind} chat opens its preview in the split, its chat staying on the left`, async () => {
  const d = device(), w = { thread: 'sid', agent }, own = agent ? `${agent}:sid` : 'sid';
  const mine = { 'galactic-calculator': { session: own, sha256: SHA } };
  const rail = fakeRail({ view: 'ai-apps', split: false, left: null, right: null });
  const auto = d.load({ previews: mine, status: () => 200, rail, apps: calc });
  auto.P.previewFor(w, turns, agent); await settle();
  assert.deepEqual(rail.calls, ['galactic-calculator'], `${kind}: the automatic open uses the split`);
  assert.deepEqual(auto.routed, [], `${kind}: no plain open replacing the chat`);
  const rail2 = fakeRail({ view: 'ai-apps', split: true, left: 'wizard', right: 'notes' });
  const open = d.load({ previews: mine, status: () => 200, rail: rail2, apps: calc });
  open.P.previewFor(w, turns, agent); await settle();
  open.click(own + '\ngalactic-calculator'); await settle();
  assert.deepEqual(rail2.calls, ['galactic-calculator'], `${kind}: Open puts it on the right`);
  assert.deepEqual(open.routed, []);
  for (const [okind, oagent] of Object.entries(KINDS)) if (okind !== kind) {
    const rail3 = fakeRail({ view: 'ai-apps', split: false, left: null, right: null });
    const other = d.load({ previews: { 'galactic-calculator': { session: oagent ? `${oagent}:sid` : 'sid', sha256: SHA } }, status: () => 200, rail: rail3, apps: calc });
    other.P.previewFor(w, turns, agent); await settle();
    assert.deepEqual([rail3.calls, other.routed], [[], []], `${kind}: ${okind}'s preview is not put beside this chat`);
  }
});
