// An app that is already here from the App Store, changed by the agent (humanitylabs-org/wizard-health#42): the App
// Manager runs the build as a copy next to it, and the chat's row shows, opens and saves that copy, never the
// installed app. Runs the real core/chats-threadpaint.js with the App Manager stubbed at its own answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { partBody } from './fixtures/chats-parts.mjs';
import { getBuild } from '../web/store/store-build.js';

const SHA = 'a'.repeat(64), COPY = 'wizard-health-preview';
const link = `https://w.example/wizard-os-home/?view=install&build=wizard-health&sha256=${SHA}`;
const turns = at => [{ a: { at, text: `Health with your change.\n${link}` } }];
const NAMES = { 'wizard-health': 'Health', [COPY]: 'Health (your build)' };

function page({ copy = { id: COPY, name: NAMES[COPY], installed: false }, info = {}, previews = {}, listed = true, thread = 't1', rail = null, answers = true, refuse = '' } = {}) {
  const routed = [], posts = [], listeners = [];
  const box = { previews: { ...previews } };
  const win = { WosAppRail: rail, WizCore: { apps: () => ({ APP: rail ? { [COPY]: {} } : {} }), appPreviews: () => box.previews,
    appMetadata: id => (NAMES[id] && (id === 'wizard-health' || box.previews[id] || copy?.installed) ? { name: NAMES[id] } : null),
    refreshPreviews: async () => {}, refreshApps: async () => {}, deeplink: { route: u => routed.push(u) } } };
  const reply = json => ({ ok: true, status: 200, json: async () => json });
  const ownerRequest = async (path, opts = {}) => {
    if (opts.method !== 'POST') return reply({ id: 'wizard-health', sha256: SHA, check: 'ok', installed: false, other_install: true, ...info, ...(copy ? { copy } : {}) });
    posts.push([path, JSON.parse(JSON.stringify(opts.body))]);
    if (refuse) return { ok: false, status: 400, json: async () => ({ error: refuse }) };
    if (path.endsWith('/save')) box.previews = {};
    else if (listed) box.previews = { [COPY]: { of: 'wizard-health', session: opts.body.session, sha256: opts.body.sha256 } };
    return reply({ state: 'installed' });
  };
  const ctx = { window: win, CSS: { escape: s => s }, URL, Map, Set, Date, Promise, Object, console, String, Number,
    document: { hidden: false, documentElement: { dataset: {} }, addEventListener: (_, fn) => listeners.push(fn), querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {} }, location: { href: 'https://w.example/', pathname: '/' },
    esc: s => String(s), setTimeout: fn => { Promise.resolve().then(fn); return 0; }, fetch: async () => ({ ok: answers, status: answers ? 200 : 502 }),
    __store: async () => ({ ownerRequest, followInstall: async () => {} }),
    // the App Manager's read, through the Store's own getBuild (its request is this box's answer)
    __build: async () => ({ getBuild: id => getBuild(id, { base: new URL('https://w.example/wizard-os-home/'), fetchImpl: async u => ownerRequest(String(u)) }) }) };
  vm.createContext(ctx);
  const body = partBody('threadpaint').replace("import('/wizard-os-home/store/store-install.js')", '__store()').replace("import('/wizard-os-home/store/store-build.js')", '__build()');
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

// Wide AI apps desktop: the chat holds Save, so it is on the left when the copy opens, whatever was in front before.
const fakeRail = (front, split) => { const calls = []; return { calls, state: { split, front, left: split ? front : null, right: split ? 'notes' : null },
  pick: id => calls.push('pick ' + id), openSide: (id, side) => calls.push(`${side} ${id}`), openSplit: id => (calls.push('split ' + id), true) }; };
for (const [what, front, split, calls] of [
  ['Health is open alone', 'wizard-health', false, ['pick wizard', 'split ' + COPY]],
  ['Health and Notes are side by side', 'wizard-health', true, ['left wizard', 'split ' + COPY]],
  ['the chat is in front', 'wizard', false, ['split ' + COPY]],
  ['the chat is on the left already', 'wizard', true, ['split ' + COPY]],
]) test(`${what}: the chat with Save comes left, the copy goes right`, async () => {
  const rail = fakeRail(front, split), p = page({ rail });
  await show(p);
  assert.deepEqual(rail.calls, calls);
  assert.deepEqual(p.routed, [], 'the split shows it, no plain open over the chat');
});

test('Open tapped before the App Manager answered never shows the installed app', async () => {
  for (const at of [Date.now(), Date.now() - 3 * 86400e3]) {
    const p = page();
    p.P.previewFor({ thread: 't1' }, turns(at));
    p.click('open'); await settle();
    assert.deepEqual([...new Set(p.routed)], ['/?open=' + COPY]);
    assert.equal(p.posts.length, 1, 'one start');
  }
  const own = page({ copy: null });
  own.P.previewFor({ thread: 't1' }, turns(Date.now()));
  own.click('open'); await settle();
  assert.deepEqual(own.routed, ['/?open=wizard-health'], 'an app with no copy opens as before');
});

test('a copy that never answers says so with Try again, and the retry asks for the same copy', async () => {
  const p = page({ answers: false });
  assert.match(await show(p), /the preview didn’t start.*did not answer yet.*data-pv-retry/s);
  assert.deepEqual(p.routed, []);
});

test('a copy saved meanwhile in another window: Open shows that copy, never the installed app', async () => {
  const p = page({ refuse: 'this app is already in your Apps; ask your agent for a new link to update it' });
  assert.match(await show(p), /in your apps/);
  p.click('open'); await settle();
  assert.deepEqual(p.routed, ['/?open=' + COPY]);
});

test('a preview started from the link’s page: an older link in a chat leaves it alone, a newer one updates it', async () => {
  const at = Date.now(), started = s => ({ previews: { [COPY]: { of: 'wizard-health', session: 'store', sha256: 'b'.repeat(64), at: Math.floor(at / 1000) + s } } });
  const older = page(started(60));
  assert.match(await show(older, at), /preview in another chat/);
  assert.deepEqual(older.posts, []);
  const newer = page(started(-60));
  assert.match(await show(newer, at), /· preview<.*data-pv-save=/s);
  assert.equal(newer.posts[0][1].sha256, SHA);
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
