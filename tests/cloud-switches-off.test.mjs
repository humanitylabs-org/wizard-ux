// Cloud switches stay off until the owner turns them on (wizard-os DECISIONS #118, humanitylabs-org/wizard-os#1617).
// A core tweak (web/tweaks/<author>/<id>/manifest.json) or built-in feature (web/core/core-features.json) whose
// feature sends personal data off the box says so with `cloud: {sends, to}`, the same declaration apps make in
// wizard.md (wizard-os docs/APP_SWITCHES.md "Cloud switches"). Such a switch is never a release-wide default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { coreFeatures } from './fixtures/core-features.mjs';
import { read } from './fixtures/tweaks.mjs';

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

// Every problem with the shell's cloud switches: a bad declaration, or one that is on for everyone by default.
export function cloudProblems(cat, packages, core) {
  const problems = [];
  const on = new Set([...(cat?.defaults || []), ...(cat?.promotedDefaults || []),
    ...Object.keys(core).filter(id => core[id]?.default === true)]);
  for (const [id, m] of [...Object.entries(packages), ...Object.entries(core)]) {
    if (!m || !Object.hasOwn(m, 'cloud')) continue;
    const c = m.cloud;
    const ok = c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).every(k => k === 'sends' || k === 'to')
      && ['sends', 'to'].every(k => typeof c[k] === 'string' && c[k].trim());
    if (!ok) problems.push(`${id}: cloud needs sends and to (one line each)`);
    if (on.has(id)) problems.push(`${id}: sends personal data to a cloud, so it is never on by default (DECISIONS #118)`);
  }
  return problems;
}

test('no shipped cloud switch is on by default (DECISIONS #118)', () => {
  assert.deepEqual(cloudProblems(catalog, manifests(), coreFeatures), []);
});

test('a cloud tweak in defaults, promotedDefaults or a default-on core feature fails', () => {
  const cloud = { sends: 'the text of your chats', to: 'your AI provider' };
  const pkgs = { 'wizard/summaries': { id: 'wizard/summaries', cloud } };
  assert.deepEqual(cloudProblems({ defaults: [] }, pkgs, {}), []);
  assert.match(cloudProblems({ defaults: ['wizard/summaries'] }, pkgs, {})[0], /never on by default/);
  assert.match(cloudProblems({ promotedDefaults: ['wizard/summaries'] }, pkgs, {})[0], /never on by default/);
  assert.match(cloudProblems({}, {}, { 'wizard/core-x': { id: 'wizard/core-x', default: true, cloud } })[0], /never on by default/);
  assert.deepEqual(cloudProblems({}, {}, { 'wizard/core-x': { id: 'wizard/core-x', default: false, cloud } }), []);
});

test('a cloud declaration says what it sends and where', () => {
  for (const cloud of [true, {}, { sends: 'x' }, { sends: 'x', to: ' ' }, { sends: 'x', to: 'y', extra: 1 }, ['x']]) {
    assert.match(cloudProblems({}, { 'wizard/x': { cloud } }, {})[0] || '', /needs sends and to/, JSON.stringify(cloud));
  }
});
