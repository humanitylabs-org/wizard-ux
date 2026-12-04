// wizard-ux issue 2339: Smart inbox and the attention vote are one idea under one switch. wizard/attention-votes is gone
// (wizard-ux issue 2112, on for everyone), and its issues are folded into wizard/smart-inbox, which carries the vote's
// move; Smart inbox stays off by default and Attention triage stays its own switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const catalog = JSON.parse(read('web/tweaks/catalog.json'));
const smart = JSON.parse(read('web/tweaks/wizard/smart-inbox/manifest.json'));

test('one switch: smart-inbox in the catalog, attention-votes gone', () => {
  assert.ok(catalog.tweaks.includes('wizard/smart-inbox'));
  assert.ok(!catalog.tweaks.includes('wizard/attention-votes'));
  assert.ok(!existsSync(new URL('../web/tweaks/wizard/attention-votes', import.meta.url)), 'no tweak folder');
  assert.ok(catalog.tweaks.includes('wizard/attention-triage'), 'attention triage stays its own switch');
});

test('smart-inbox lists the folded vote issues (plus its own)', () => {
  for (const i of ['humanitylabs-org/wizard-ux#1883', 'humanitylabs-org/wizard-ux#2112', 'humanitylabs-org/wizard-agent-service#746',
    'humanitylabs-org/wizard-ux#2182', 'humanitylabs-org/wizard-ux#2183']) assert.ok(smart.issues.includes(i), i);
  assert.equal(new Set(smart.issues).size, smart.issues.length, 'no duplicates');
  assert.match(smart.description, /Didn't need me/);
  assert.match(smart.description, /Should've notified me/);
});

test('smart-inbox and attention-triage stay off by default', () => {
  for (const k of ['defaults', 'promotedDefaults']) {
    const list = catalog[k];
    if (Array.isArray(list)) { assert.ok(!list.includes('wizard/smart-inbox'), k); assert.ok(!list.includes('wizard/attention-triage'), k); }
  }
});
