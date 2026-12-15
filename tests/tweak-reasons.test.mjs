// Every switch states why it is a switch (wizard-os DECISIONS #119, James, 15 Dec 2026, humanitylabs-org/wizard-os#1663):
// a change ships on for everyone with no switch unless it needs one, and a switch is allowed only for (a) experimental,
// (b) preference or (c) personal-data. A tweak manifest under web/tweaks/<author>/<id>/ with no valid `reason` fails CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../web/tweaks/', import.meta.url);
const REASONS = ['experimental', 'preference', 'personal-data'];
const manifests = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
  .flatMap(a => readdirSync(new URL(`${a.name}/`, root), { withFileTypes: true }).filter(d => d.isDirectory())
    .map(t => new URL(`${a.name}/${t.name}/manifest.json`, root)).filter(u => existsSync(u)))
  .map(u => JSON.parse(readFileSync(u, 'utf8')));

// static-rule: an inventory of every shipped switch's manifest (DECISIONS #119: each states its reason)
test('every shipped tweak manifest states its #119 reason: experimental, preference or personal-data', () => {
  assert.ok(manifests.length > 5, 'found the shipped tweaks');
  const bad = manifests.filter(m => !REASONS.includes(m.reason)).map(m => `${m.id}: ${JSON.stringify(m.reason)}`);
  assert.deepEqual(bad, [], 'a switch with no reason is a bug (DECISIONS #119): add "reason" to its manifest, or ship it on with no switch');
});

// static-rule: an inventory of every shipped switch's manifest (DECISIONS #119: each states its reason)
test('a cloud switch (#118, `cloud` in its manifest) states personal-data, and personal-data is only claimed with a cloud declaration', () => {
  for (const m of manifests) assert.equal(m.reason === 'personal-data', !!m.cloud, m.id);
});

// static-rule: an inventory of every shipped switch's manifest (DECISIONS #119: each states its reason)
test('every catalog tweak has a manifest with a reason', () => {
  const catalog = JSON.parse(readFileSync(new URL('catalog.json', root), 'utf8'));
  const byId = new Map(manifests.map(m => [m.id, m]));
  for (const id of catalog.tweaks) assert.ok(REASONS.includes(byId.get(id)?.reason), id);
});
