// Cloud switches stay off until the owner turns them on (wizard-os DECISIONS #118, humanitylabs-org/wizard-os#1617).
// A core tweak (web/tweaks/<author>/<id>/manifest.json) or built-in feature (web/core/core-features.json) whose
// feature sends personal data off the box says so with `cloud: {sends, to}`, the same declaration apps make in
// wizard.md (wizard-os docs/APP_SWITCHES.md "Cloud switches"). Such a switch is never a release-wide default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { coreFeatures } from './fixtures/core-features.mjs';
import { read } from './fixtures/tweaks.mjs';
import { cloudProblems } from '../tools/cloud-switches.mjs';

const catalog = JSON.parse(read('web/tweaks/catalog.json'));

function manifests() {
  const out = {};
  for (const author of readdirSync(new URL('../web/tweaks/', import.meta.url), { withFileTypes: true })) {
    if (!author.isDirectory()) continue;
    for (const pkg of readdirSync(new URL(`../web/tweaks/${author.name}/`, import.meta.url), { withFileTypes: true })) {
      const rel = `web/tweaks/${author.name}/${pkg.name}/manifest.json`;
      if (pkg.isDirectory() && existsSync(new URL(`../${rel}`, import.meta.url))) out[`${author.name}/${pkg.name}`] = JSON.parse(read(rel));
    }
  }
  return out;
}

test('no shipped cloud switch is on by default (DECISIONS #118)', () => {
  assert.deepEqual(cloudProblems(catalog, manifests(), coreFeatures), []);
});

test('a cloud tweak in defaults, promotedDefaults or a default-on core feature fails', () => {
  const cloud = { sends: 'the text of your chats', to: 'your AI provider' };
  const pkgs = { 'wizard/summaries': { id: 'wizard/summaries', cloud } };
  assert.deepEqual(cloudProblems({ defaults: [] }, pkgs, {}), []);
  assert.deepEqual(cloudProblems({ defaults: ['wizard/summaries'] }, pkgs, {}), ['wizard/summaries: sends personal data to a cloud, so it is never on by default (DECISIONS #118)']);
  assert.deepEqual(cloudProblems({ promotedDefaults: ['wizard/summaries'] }, pkgs, {}), ['wizard/summaries: sends personal data to a cloud, so it is never on by default (DECISIONS #118)']);
  assert.deepEqual(cloudProblems({}, {}, { 'wizard/core-x': { id: 'wizard/core-x', default: true, cloud } }), ['wizard/core-x: sends personal data to a cloud, so it is never on by default (DECISIONS #118)']);
  assert.deepEqual(cloudProblems({}, {}, { 'wizard/core-x': { id: 'wizard/core-x', default: false, cloud } }), []);
});

test('a cloud declaration says what it sends and where', () => {
  for (const cloud of [true, {}, { sends: 'x' }, { sends: 'x', to: ' ' }, { sends: 'x', to: 'y', extra: 1 }, ['x']]) {
    assert.deepEqual(cloudProblems({}, { 'wizard/x': { cloud } }, {}), ['wizard/x: cloud needs sends and to (one line each)'], JSON.stringify(cloud));
  }
});
