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
    load({ previews = {}, status = () => 200, hidden = false } = {}) {
      const routed = [], probes = [], listeners = [];
      const win = { WizCore: { appPreviews: () => previews, appMetadata: () => null, refreshPreviews: async () => {}, refreshApps: async () => {},
        deeplink: { route: u => routed.push(u) } } };
      const storeInstall = { ownerRequest: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }), followInstall: async () => {} };
      const ctx = { window: win, CSS: { escape: s => s }, URL, Map, Set, Date, Promise, console, String, Number,
        document: { hidden, addEventListener: (type, fn) => listeners.push(fn), querySelectorAll: () => [] },
        localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
        location: { href: 'https://wizard.example/', pathname: '/' },
        esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
        setTimeout: fn => { Promise.resolve().then(fn); return 0; },
        fetch: async url => { probes.push(url); const s = status(url); if (s === 0) throw new TypeError('Failed to fetch'); return { ok: s >= 200 && s < 300, status: s }; },
        __storeInstall: async () => storeInstall };
      vm.createContext(ctx);
      const body = partBody('threadpaint').replace("import('/wizard-os-home/store/store-install.js')", '__storeInstall()');
      const P = vm.runInContext(`(() => { ${body}\n return { previewFor, pvBar, pvStart, PV }; })()`, ctx);
      const click = key => { for (const fn of listeners) fn({ target: { closest: sel => (sel === '[data-pv-open]' ? { dataset: { pvOpen: key } } : null) } }); };
      return { P, routed, probes, click };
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
