// An app the owner's agent built installs from its link with one tap (wizard-app-manager issue 997, wizard-ux 1777):
// the link parses, the Store sends the `build` selection, follows the App Manager's job and draws each sheet state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInstallLink } from '../web/store/install-link.js';
import { installRelease, followInstall, jobSelection } from '../web/store/store-install.js';
import { getBuild, buildOperation, buildState, buildSheet, failReason, askText } from '../web/store/store-build.js';

const H = 'ab'.repeat(32), H2 = 'cd'.repeat(32);
const base = new URL('https://wizard.example/wizard-os-home/');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
async function withFetch(fake, fn) {
  const original = globalThis.fetch; globalThis.fetch = fake;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

test('the link `wam build-link` prints parses to the build and its sha256', () => {
  const q = `view=install&build=plus-minus-calc&sha256=${H}`;
  assert.deepEqual(parseInstallLink(new URLSearchParams(q)), { ok: true, build: 'plus-minus-calc', sha256: H });
  assert.deepEqual(parseInstallLink(`https://box.example.ts.net:443/wizard-os-home/?${q}`), { ok: true, build: 'plus-minus-calc', sha256: H });
});

test('a build link with an extra or repeated field, a repository or a short sha256 is refused', () => {
  for (const q of [`view=install&build=a&sha256=${H}&from=x`, `view=install&build=a&repo=o/r&sha256=${H}`,
    `view=install&build=a&build=b&sha256=${H}`, 'view=install&build=a&sha256=abc', 'view=install&build=a']) {
    const r = parseInstallLink(new URLSearchParams(q));
    assert.equal(r.ok, false, q); assert.match(r.error, /unknown or repeated field/, q);
  }
  assert.equal(parseInstallLink(new URLSearchParams(`view=install&build=../../etc&sha256=${H}`)).ok, false);
  // a GitHub install link reads exactly as before
  assert.deepEqual(parseInstallLink(new URLSearchParams('view=install&repo=o/r&from=Jane')), { ok: true, repo: 'o/r', commit: '', from: 'Jane' });
});

test('Install posts the build selection and accepts the job the App Manager names it by', async () => {
  const posts = [];
  await withFetch(async (url, o) => {
    assert.equal(url, new URL('store-install/galaxy-calc', base).href);
    assert.equal(o.headers['X-Wizard-Store'], '1');
    posts.push(JSON.parse(o.body));
    // agent_builds.resolve: the job carries repo local/<id> and the sha256's first 40 characters as its commit
    return Response.json({ state: 'installed', selection: { source: 'build', repo: 'local/galaxy-calc', commit: H.slice(0, 40), operation: 'install' } });
  }, () => installRelease({ id: 'galaxy-calc', source: 'build', build: 'galaxy-calc', sha256: H, operation: 'install' }, { base }));
  assert.deepEqual(posts, [{ source: 'build', build: 'galaxy-calc', sha256: H, operation: 'install' }]);
  assert.deepEqual(jobSelection({ source: 'build', build: 'x', sha256: H, operation: 'update' }), { source: 'build', repo: 'local/x', commit: H.slice(0, 40), operation: 'update' });
});

test('the same build again is `already current`; a job for another build is refused', async () => {
  const sel = { source: 'build', build: 'x', sha256: H, operation: 'update' };
  const j = await followInstall('https://wizard.example/', { state: 'installed', note: 'already current', sha256: H }, sel);
  assert.equal(j.note, 'already current');
  await assert.rejects(followInstall('https://wizard.example/', { state: 'installed', selection: { source: 'build', repo: 'local/x', commit: H2.slice(0, 40), operation: 'update' } }, sel), /different release/);
});

test('a changed build and a failed check come back as the App Manager’s reason', async () => {
  await withFetch(async () => Response.json({ error: 'The app changed since your agent offered it. Ask it for a new link.' }, { status: 409 }),
    () => assert.rejects(installRelease({ id: 'x', source: 'build', build: 'x', sha256: H }, { base }), /changed since your agent offered it/));
  await withFetch(async () => Response.json({ error: 'Not installed: container asks for no host-level access' }, { status: 422 }),
    () => assert.rejects(installRelease({ id: 'x', source: 'build', build: 'x', sha256: H }, { base }), /host-level access/));
});

test('the sheet reads _builds/<id>; a Wizard without that read says it can’t install agent builds yet', async () => {
  const info = { id: 'x', name: 'X', summary: 's', version: '0.2.0', sha256: H, check: 'ok', installed: false };
  assert.deepEqual(await withFetch(async url => { assert.equal(url, new URL('store-install/_builds/x', base).href); return Response.json(info); }, () => getBuild('x', { base })), { info });
  // an older App Manager: the read is not there and its feature-switch read has no install_agent_builds
  assert.deepEqual(await withFetch(async url => String(url).endsWith('_feature-switches') ? Response.json({ switches: [] }) : Response.json({ error: 'no install for that app' }, { status: 404 }), () => getBuild('x', { base })), { unsupported: true });
  // this App Manager, but no agent built that app
  assert.deepEqual(await withFetch(async url => String(url).endsWith('_feature-switches') ? Response.json({ install_agent_builds: true }) : Response.json({ error: 'No agent on this Wizard has built an app called x.' }, { status: 404 }), () => getBuild('x', { base })), { error: 'No agent on this Wizard has built an app called x.' });
});

test('every sheet state shows its words and buttons', () => {
  const link = { build: 'galaxy-calc', sha256: H };
  const info = { id: 'galaxy-calc', name: 'Galaxy Calc', summary: 'A plus/minus calculator.', sha256: H, check: 'ok', installed: false };
  const cases = [
    [{ info }, 'new', /Install Galaxy Calc\?.*Your agent built this app on your Wizard\. It runs here, and only you can open it\..*A plus\/minus calculator\..*data-build-install[^>]*>Install<.*>Not now</s],
    [{ info, busy: true, operation: 'install' }, 'installing', /Installing Galaxy Calc….*This takes about a minute\./s],
    [{ info: { ...info, installed: { sha256: H2, version: '0.2.0' } } }, 'update', /Update Galaxy Calc\?.*Your agent changed this app\. Your saved data stays\..*>Update</s],
    [{ info: { ...info, installed: { sha256: H, version: '0.2.0' } } }, 'current', /Galaxy Calc is up to date.*This is the version you have\..*data-build-open[^>]*>Open</s],
    [{ info: { ...info, sha256: H2 } }, 'stale', /This link is out of date.*The app changed after your agent offered it\. Ask your agent for a new link\..*>OK</s],
    [{ info, stale: true }, 'stale', /This link is out of date/],
    [{ info: { ...info, check: 'failed', problems: ['container asks for no host-level access'] } }, 'failed', /Couldn’t install Galaxy Calc.*container asks for no host-level access.*data-build-ask[^>]*>Ask my agent<.*>Close</s],
    [{ info, failed: 'already installed; ask your agent for a new link to update it' }, 'failed', /already installed/],
    [{ info: { ...info, other_install: true } }, 'failed', /from the App Store is already on this Wizard/],
    [{ unsupported: true }, 'unsupported', /This Wizard can’t install apps your agent builds yet.*It comes with a WizardOS update; nothing to do now\./s],
  ];
  for (const [entry, state, words] of cases) {
    assert.equal(buildState(link, entry), state, JSON.stringify(entry));
    const html = buildSheet(link, entry, esc);
    assert.match(html, new RegExp(`data-build-sheet="${state}"`));
    assert.match(html, words, state);
  }
  // installing shows no Install button (a reload or a second device follows the running job instead)
  assert.doesNotMatch(buildSheet(link, { info, busy: true }, esc), /data-build-install/);
  // names from the box are escaped
  assert.doesNotMatch(buildSheet(link, { info: { ...info, name: '<img src=x>' } }, esc), /<img/);
});

test('Ask my agent drafts the reason for the agent', () => {
  const reason = failReason({ info: { id: 'x', check: 'failed', problems: ['a', 'b'] } });
  assert.equal(reason, 'a; b');
  assert.equal(askText('Galaxy Calc', 'galaxy-calc', reason), 'The app Galaxy Calc (galaxy-calc) you built didn\'t install on my Wizard: a; b Can you fix it and give me a new install link?');
});

test('an app that is here from the App Store: the build previews next to it, with Save; the Store app is never replaced', () => {
  const link = { build: 'wizard-health', sha256: H }, copy = { id: 'wizard-health-preview', name: 'Health (your build)', installed: false };
  const info = { id: 'wizard-health', name: 'Health', sha256: H, check: 'ok', installed: false, other_install: true, copy };
  const running = { ...copy, installed: { sha256: H }, preview: { session: 't1' } }, saved = { ...copy, installed: { sha256: H } }, older = { ...running, installed: { sha256: H2 } };
  const cases = [
    [{ info }, 'beside', /Preview Health \(your build\)\?.*Your Health from the App Store stays as it is\..*data-build-install[^>]*>Preview</s, { operation: 'preview', session: 'store' }],
    [{ info: { ...info, copy: running } }, 'preview', /Health \(your build\) is running as a preview.*data-build-save[^>]*>Save to my apps<.*data-build-open[^>]*>Open</s, null],
    [{ info: { ...info, copy: older } }, 'update', /Update Health \(your build\)\?/, { operation: 'preview', session: 't1' }],
    [{ info: { ...info, copy: { ...saved, installed: { sha256: H2 } } } }, 'update', /Update Health \(your build\)\?/, { operation: 'update' }],
    [{ info: { ...info, copy: saved } }, 'current', /Health \(your build\) is up to date/, null],
    [{ info: { ...info, sha256: H2 } }, 'stale', /out of date/, null],
    // a brand-new app that runs as a preview gets Save on its link too
    [{ info: { ...info, other_install: undefined, copy: undefined, installed: { sha256: H }, preview: { session: 't1' } } }, 'preview', /Health is running as a preview.*Save to my apps/s, null],
  ];
  for (const [entry, state, words, op] of cases) {
    assert.equal(buildState(link, entry), state);
    assert.match(buildSheet(link, entry, esc), words);
    assert.deepEqual(buildOperation(link, entry), op);
  }
});
