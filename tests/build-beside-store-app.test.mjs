// An app that is already here from the App Store, changed by the agent (humanitylabs-org/wizard-health#42): the App
// Manager runs the build as a copy next to it, and the chat's row shows, opens and saves that copy, never the
// installed app. Runs the real core/chats-threadpaint.js with the App Manager stubbed at its own answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { partBody } from './fixtures/chats-parts.mjs';

const SHA = 'a'.repeat(64), COPY = 'wizard-health-preview';
const link = `https://w.example/wizard-os-home/?view=install&build=wizard-health&sha256=${SHA}`;
const turns = at => [{ a: { at, text: `Health with your change.\n${link}` } }];
const NAMES = { 'wizard-health': 'Health', [COPY]: 'Health (your build)' };

function page({ copy = { id: COPY, name: NAMES[COPY], installed: false }, info = {}, previews = {}, listed = true, thread = 't1' } = {}) {
  const routed = [], posts = [], listeners = [];
  const box = { previews: { ...previews } };
  const win = { WosAppRail: null, WizCore: { apps: () => ({ APP: {} }), appPreviews: () => box.previews,
    appMetadata: id => (NAMES[id] && (id === 'wizard-health' || box.previews[id] || copy?.installed) ? { name: NAMES[id] } : null),
    refreshPreviews: async () => {}, refreshApps: async () => {}, deeplink: { route: u => routed.push(u) } } };
  const reply = json => ({ ok: true, status: 200, json: async () => json });
  const ownerRequest = async (path, opts = {}) => {
    if (opts.method !== 'POST') return reply({ id: 'wizard-health', sha256: SHA, check: 'ok', installed: false, other_install: true, ...info, ...(copy ? { copy } : {}) });
    posts.push([path, JSON.parse(JSON.stringify(opts.body))]);
    if (path.endsWith('/save')) box.previews = {};
    else if (listed) box.previews = { [COPY]: { of: 'wizard-health', session: opts.body.session, sha256: opts.body.sha256 } };
    return reply({ state: 'installed' });
  };
  const ctx = { window: win, CSS: { escape: s => s }, URL, Map, Set, Date, Promise, Object, console, String, Number,
    document: { hidden: false, documentElement: { dataset: {} }, addEventListener: (_, fn) => listeners.push(fn), querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {} }, location: { href: 'https://w.example/', pathname: '/' },
    esc: s => String(s), setTimeout: fn => { Promise.resolve().then(fn); return 0; }, fetch: async () => ({ ok: true, status: 200 }),
    __store: async () => ({ ownerRequest, followInstall: async () => {} }) };
  vm.createContext(ctx);
  const body = partBody('threadpaint').replace("import('/wizard-os-home/store/store-install.js')", '__store()');
  const P = vm.runInContext(`(() => { ${body}\n return { previewFor, pvBar, PV }; })()`, ctx);
  const click = attr => { for (const fn of listeners) fn({ target: { closest: sel => (sel === `[data-pv-${attr}]` ? { dataset: { [`pv${attr[0].toUpperCase()}${attr.slice(1)}`]: `${thread}\nwizard-health` } } : null) } }); };
  return { P, routed, posts, click, box };
}
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(r => setImmediate(r)); };
const show = async (p, at = Date.now()) => { p.P.previewFor({ thread: 't1' }, turns(at)); await settle(); return p.P.pvBar('t1'); };

test('a new build of the installed Health previews as its own copy, with Save, and opens that copy', async () => {
  const p = page(), bar = await show(p);
  assert.match(bar, /<b>Health \(your build\)<\/b> · preview/);
  assert.match(bar, /data-pv-save=/);
  assert.deepEqual(p.posts, [['store-install/wizard-health', { source: 'build', build: 'wizard-health', sha256: SHA, operation: 'preview', session: 't1' }]]);
  assert.deepEqual(p.routed, ['/?open=' + COPY]);
  p.click('open'); await settle();
  assert.deepEqual(p.routed, ['/?open=' + COPY, '/?open=' + COPY], 'Open never shows the installed Health');
  p.click('save'); await settle();
  assert.equal(p.posts[1][0], `store-install/_previews/${COPY}/save`);
  assert.match(p.P.pvBar('t1'), /in your apps/);
});

test('an older link starts nothing by itself: its row offers the preview', async () => {
  const p = page(), bar = await show(p, Date.now() - 3 * 86400e3);
  assert.match(bar, /<b>Health<\/b> · your agent’s build<\/span><button type="button" data-pv-retry="[^"]*">Preview<\/button>/);
  assert.deepEqual(p.posts, []);
  p.click('retry'); await settle();
  assert.match(p.P.pvBar('t1'), /<b>Health \(your build\)<\/b> · preview/);
});

test('a saved copy, a changed build, a build that is the owner’s own app and an older App Manager start nothing', async () => {
  const saved = page({ copy: { id: COPY, name: NAMES[COPY], installed: { sha256: SHA } } });
  assert.match(await show(saved), /<b>Health \(your build\)<\/b> · in your apps/);
  saved.click('open'); await settle();
  assert.deepEqual(saved.routed, ['/?open=' + COPY]);
  for (const o of [{ info: { sha256: 'b'.repeat(64) } }, { info: { check: 'failed' } }, { copy: null }]) {
    const p = page(o);
    assert.match(await show(p), /<b>Health<\/b> · in your apps/);
    assert.deepEqual(p.posts, []);
  }
});

test('a preview started from the link’s own page shows in the chat that built it; another chat’s stays that chat’s', async () => {
  const mine = await show(page({ previews: { [COPY]: { of: 'wizard-health', session: 'store', sha256: SHA } } }));
  assert.match(mine, /<b>Health \(your build\)<\/b> · preview<.*data-pv-save=/s);
  const other = await show(page({ previews: { [COPY]: { of: 'wizard-health', session: 't2', sha256: SHA } } }));
  assert.match(other, /<b>Health \(your build\)<\/b> · preview in another chat/);
  assert.doesNotMatch(other, /data-pv-save/);
});

test('the preview list can’t be read after the start: the row still opens and saves the copy, never the installed app', async () => {
  const p = page({ listed: false });
  await show(p);
  assert.deepEqual(p.routed, ['/?open=' + COPY]);
  p.click('save'); await settle();
  assert.equal(p.posts[1][0], `store-install/_previews/${COPY}/save`);
});

// Agent chat parity (AGENTS.md): the same thread id in the main agent's chat and in each kind of routed agent's chat.
const KINDS = { main: '', 'host-profile': 'qa-host-profile', container: 'qa-container', restricted: 'qa-restricted' };
for (const [kind, agent] of Object.entries(KINDS)) test(`main versus routed: a ${kind} chat starts, opens and saves its own copy; another agent's same-id chat only opens it`, async () => {
  const own = agent ? `${agent}:sid` : 'sid', p = page({ thread: own });
  p.P.previewFor({ thread: 'sid' }, turns(Date.now()), agent); await settle();
  assert.equal(p.posts[0][1].session, own);
  assert.match(p.P.pvBar(own), /<b>Health \(your build\)<\/b> · preview<.*data-pv-save=/s);
  assert.deepEqual(p.routed, ['/?open=' + COPY]);
  for (const [other, oagent] of Object.entries(KINDS)) if (other !== kind) {
    p.P.previewFor({ thread: 'sid' }, turns(Date.now()), oagent); await settle();
    const bar = p.P.pvBar(oagent ? `${oagent}:sid` : 'sid');
    assert.match(bar, /preview in another chat/, other); assert.doesNotMatch(bar, /data-pv-save/, other);
  }
  assert.equal(p.posts.length, 1, 'one start');
  p.click('save'); await settle();
  assert.equal(p.posts[1][0], `store-install/_previews/${COPY}/save`);
});
