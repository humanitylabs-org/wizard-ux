// wizard-ux issue 2339: Smart inbox and the attention vote are one idea under one switch. wizard/attention-votes is gone
// (wizard-ux issue 2112, on for everyone), and its issues are folded into wizard/smart-inbox, which carries the vote's
// move; Smart inbox stays off by default and Attention triage stays its own switch. Both are owner settings in
// Settings › Chats (wizard-ux issue 2409, James 9 Dec 2026), not Try new features switches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { switches } from '../tools/build-agent-manual.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('one Smart inbox owner setting (off by default) that says what the vote does; no attention-votes', () => {
  const all = switches(ROOT), byId = new Map(all.map(s => [s.id, s]));
  assert.ok(!byId.has('wizard/attention-votes'), 'no separate vote switch');
  const smart = byId.get('wizard/smart-inbox');
  assert.equal(smart?.kind, 'setting', 'an owner setting in Settings › Chats, off unless turned on (wizard-ux issue 2409)');
  assert.equal(smart.name, 'Smart inbox: only what needs you');
  assert.match(smart.description, /Didn't need me under a chat in Inbox takes it to Sent/);
  assert.match(smart.description, /off, the tap only records your vote and moves nothing/);
  assert.equal(byId.get('wizard/attention-triage')?.kind, 'setting', 'attention triage stays its own owner setting, off (Settings › Chats, wizard-agent-service#771)');
  assert.equal(all.filter(s => /smart inbox/i.test(s.name)).length, 1, 'one Smart inbox row');
});

// static-rule: the manifest's issues list is data the Tracker reads to find this switch's items, no code renders it
test('smart-inbox lists the folded vote issues (plus its own)', () => {
  const smart = JSON.parse(readFileSync(new URL('../web/tweaks/wizard/smart-inbox/manifest.json', import.meta.url), 'utf8'));
  for (const i of ['humanitylabs-org/wizard-ux#1883', 'humanitylabs-org/wizard-ux#2112', 'humanitylabs-org/wizard-agent-service#746',
    'humanitylabs-org/wizard-ux#2182', 'humanitylabs-org/wizard-ux#2183']) assert.ok(smart.issues.includes(i), i);
  assert.equal(new Set(smart.issues).size, smart.issues.length, 'no duplicates');
});
