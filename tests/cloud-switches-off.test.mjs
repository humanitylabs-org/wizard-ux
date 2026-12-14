// Cloud switches stay off until the owner turns them on (wizard-os DECISIONS #118, humanitylabs-org/wizard-os#1617).
// A core tweak (web/tweaks/<author>/<id>/manifest.json) or built-in feature (web/core/core-features.json) whose
// feature sends personal data off the box says so with `cloud: {sends, to}`, the same declaration apps make in
// wizard.md (wizard-os docs/APP_SWITCHES.md "Cloud switches"). Such a switch never starts on by itself.
//
// Which switches start on is not listed here by hand: every way a switch can start on (catalog defaults and
// promotedDefaults, default-on core features, a skin profile's preset, bundles, aliases, the one-time migrations)
// lives in web/core/experience.js, so this test runs that file on a fresh device for every channel, shell and preset
// and reads what it turned on. A new way to start on is covered without changing this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDevice } from './fixtures/w1-experience.mjs';
import { coreFeatures } from './fixtures/core-features.mjs';

const RULE = 'sends personal data to a cloud, so it never starts on without the owner (DECISIONS #118)';
const shippedCatalog = readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8');

// A declaration that is not { sends, to } with one line of text each.
const badCloud = c => !(c && typeof c === 'object' && !Array.isArray(c)
  && Object.keys(c).every(k => k === 'sends' || k === 'to')
  && ['sends', 'to'].every(k => typeof c[k] === 'string' && c[k].trim() && !/[\r\n]/.test(c[k])));

// files: web/-relative fixture files served instead of the shipped ones (see freshDevice).
async function cloudProblems(files = {}) {
  const core = files['core/core-features.json'] || coreFeatures;
  const declared = new Map([...(await freshDevice({ files }).E.installed()), ...Object.values(core)]
    .filter(m => m && Object.hasOwn(m, 'cloud')).map(m => [m.id, m.cloud]));
  const problems = [...declared].filter(([, c]) => badCloud(c)).map(([id]) => `${id}: cloud needs sends and to, one line each`);
  if (!declared.size) return problems;
  const catalog = files['tweaks/catalog.json'] || JSON.parse(shippedCatalog);
  const on = new Map();
  for (const channel of ['latest', 'stable', null]) for (const shell of ['phone', 'desktop']) for (const preset of [null, 'none', ...(catalog.profiles || [])]) {
    const d = freshDevice({ channel, shell, preset, files });
    await d.E.refresh();
    const ids = new Set([...d.active(), ...d.E.state.tweaks.filter(t => t.on).map(t => t.id)]);
    for (const id of ids) if (declared.has(id) && !on.has(id)) on.set(id, `${channel || 'no channel yet'}, ${shell}, preset ${preset || 'fresh'}`);
  }
  for (const [id, where] of on) problems.push(`${id}: ${RULE} (on at start: ${where})`);
  return problems;
}

test('no shipped cloud switch starts on, on any fresh device (DECISIONS #118)', async () => {
  assert.deepEqual(await cloudProblems(), []);
});

// A fixture catalog with one cloud tweak, wizard/x-cloud, plus whatever a case adds.
const CLOUD = { sends: 'the text of your chats', to: 'your AI provider' };
function fixture({ catalog = {}, manifest = {}, profile = null, core = null } = {}) {
  const base = JSON.parse(shippedCatalog);
  const files = {
    'tweaks/catalog.json': { ...base, tweaks: [...base.tweaks, 'wizard/x-cloud'], ...catalog },
    'tweaks/wizard/x-cloud/manifest.json': { id: 'wizard/x-cloud', name: 'Cloud thing', cloud: CLOUD, ...manifest },
  };
  if (profile) files['tweaks/wizard/profile.json'] = { id: 'wizard', name: 'James', version: 1, off: [], ...profile };
  if (core) files['core/core-features.json'] = { ...coreFeatures, ...core };
  return files;
}
const fails = (list, id = 'wizard/x-cloud') => list.some(p => p.startsWith(`${id}: ${RULE}`));

test('a cloud tweak that is off everywhere passes', async () => {
  assert.deepEqual(await cloudProblems(fixture()), []);
});

test('a cloud tweak made a release-wide default or promoted default fails', async () => {
  assert.ok(fails(await cloudProblems(fixture({ catalog: { defaults: ['wizard/x-cloud'] } }))));
  assert.ok(fails(await cloudProblems(fixture({ catalog: { defaults: ['wizard/x-cloud'], promotedDefaults: ['wizard/x-cloud'] } }))));
});

test('a cloud tweak in a skin profile preset fails, unless the preset lists it off', async () => {
  assert.ok(fails(await cloudProblems(fixture({ profile: { tweaks: ['wizard/x-cloud'] } }))));
  assert.deepEqual(await cloudProblems(fixture({ profile: { tweaks: ['wizard/x-cloud'], off: ['wizard/x-cloud'] } })), []);
});

test('a cloud tweak worn by a bundle of a switch that starts on fails', async () => {
  const list = await cloudProblems(fixture({ catalog: { bundles: { 'wizard/unified-inbox': ['wizard/x-cloud'] } } }));
  assert.ok(fails(list), JSON.stringify(list));
  assert.deepEqual(await cloudProblems(fixture({ catalog: { bundles: { 'wizard/smart-inbox': ['wizard/x-cloud'] } } })), [],
    'a bundle of a switch that starts off brings nothing on');
});

test('a default-on core feature that declares cloud fails', async () => {
  const core = { 'wizard/core-cloud': { id: 'wizard/core-cloud', name: 'Core cloud', default: true, cloud: CLOUD } };
  assert.ok(fails(await cloudProblems(fixture({ core })), 'wizard/core-cloud'));
  core['wizard/core-cloud'].default = false;
  assert.deepEqual(await cloudProblems(fixture({ core })), []);
});

test('a cloud declaration says what it sends and where, one line each', async () => {
  for (const cloud of [true, {}, { sends: 'x' }, { sends: 'x', to: ' ' }, { sends: 'x', to: 'y', extra: 1 }, ['x'], { sends: 'a\nb', to: 'y' }]) {
    assert.deepEqual(await cloudProblems(fixture({ manifest: { cloud } })), ['wizard/x-cloud: cloud needs sends and to, one line each'], JSON.stringify(cloud));
  }
});
