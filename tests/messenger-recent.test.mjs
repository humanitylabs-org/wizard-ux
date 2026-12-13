// wizard-ux issue 2325 (on for everyone; switch wizard/messenger-recent removed): the phone bar's app menu
// (web/app-appspanel.js) always ends Recent with the Messenger slot's own app, with no ×, after every other Recent row, once;
// a pick goes the usual way. No switch is needed, and a saved choice for the old switch is cleared.
// Run in node:vm with the panel's own fixture (tests/fixtures/apps-panel.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { harness } from './fixtures/apps-panel.mjs';

// The shared bar's rule (core/phone-bar.js defaultSlot): Messenger when installed, else nothing here.
function bar(h, { slot = 'messenger', dflt = 'messenger' } = {}) {
  const pins = [], P = h.ctx.window.WizCore.phoneSections;
  h.ctx.window.WizCore.phoneSections = { ...P, slotId: () => slot, pin: id => pins.push(id), menu() {} };
  h.ctx.window.WizCore.phoneBar = { defaultSlot: () => dflt };
  return pins;
}
// Recent's rows (x: with ×), after the Recent heading.
const recent = h => { const r = h.rows(), i = r.indexOf('h:Recent'); return i < 0 ? null : r.slice(i + 1); };
const html = h => h.panel.querySelector('[data-apbody]').innerHTML;

test('a fresh device shows Recent with Messenger as its only row, no ×, marked current while it holds the slot', () => {
  const h = harness({ recent: [], front: '' }); bar(h); // (no app open: an open app is a Recent row, wizard-ux issue 2350)
  h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['messenger']);
  assert.match(html(h), /class="ap-row ap-home ap-cur" data-aprow="messenger"/);
  assert.doesNotMatch(html(h), /data-apx="messenger"/);
});

test('Messenger is the last Recent row after every other recent app, which keep their × (no limit of four, issue 2878)', () => {
  const h = harness({ recent: ['notes', 'music', 'calendar', 'podcasts', 'maps'] }); bar(h, { slot: 'notes' });
  h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'x:music', 'x:calendar', 'x:podcasts', 'x:maps', 'messenger']);
  assert.doesNotMatch(html(h), /ap-row ap-home ap-cur/, 'not current while Notes holds the slot');
  assert.match(html(h), /class="ap-row ap-cur" data-aprow="notes"/);
});

test('never twice: a recent Messenger moves to the bottom (no ×, the others above it), a Pinned one stays under Pinned; a taken-off one still ends Recent', () => {
  let h = harness({ recent: ['messenger', 'notes'] }); bar(h, { slot: 'notes' });
  h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'messenger']);
  // A pinned app the slot can't hold (an agent's chats) takes no Recent place in the slot's menu (Codex P2).
  h = harness({ recent: ['agent:ann', 'notes', 'music', 'calendar', 'podcasts'], favs: ['agent.ann'], extra: [{ id: 'agent:ann', kind: 'chats', agent: 'ann', name: 'Ann Agent', desc: 'Chats with Ann Agent' }] }); bar(h, { slot: 'notes' });
  h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'x:music', 'x:calendar', 'x:podcasts', 'messenger']);
  h = harness({ recent: ['notes', 'messenger', 'music', 'calendar', 'podcasts', 'maps'] }); bar(h, { slot: 'notes' });
  h.A.openFor('apps', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'x:music', 'x:calendar', 'x:podcasts', 'x:maps', 'messenger']);
  h = harness({ recent: ['notes'], favs: ['messenger'] }); bar(h, { slot: 'notes' });
  h.A.openFor('apps', 'tap');
  assert.deepEqual(h.rows().filter(r => r.endsWith('messenger')), ['messenger'], 'once, under Pinned');
  assert.deepEqual(recent(h), ['x:notes']);
  h = harness({ recent: ['notes', 'messenger'], hidden: ['messenger'] }); bar(h, { slot: 'notes' });
  h.A.openFor('apps', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'messenger']);
});

test('picking it in the slot\'s menu puts the default back; in the Apps menu it opens Messenger', () => {
  let h = harness({ recent: [] }); const pins = bar(h, { slot: 'notes' });
  h.A.openFor('slot', 'tap'); h.click({ apopen: 'messenger' });
  assert.deepEqual(pins, ['messenger']); assert.ok(!h.A.isOpen());
  h = harness({ recent: [] }); bar(h);
  h.A.openFor('apps', 'tap'); h.click({ apopen: 'messenger' });
  assert.deepEqual(h.opened, ['tap:messenger']);
});

test('no default slot app (no Messenger installed): nothing extra; no switch is needed, and the old switch is gone', async () => {
  let h = harness({ recent: [], front: '' }); bar(h, { slot: '', dflt: '' });
  h.A.openFor('slot', 'tap');
  assert.equal(recent(h), null, 'no Recent section on a fresh device');
  h = harness({ recent: ['notes'] }); bar(h, { dflt: 'not-installed' });
  h.A.openFor('apps', 'tap'); assert.deepEqual(recent(h), ['x:notes']);
  for (const tweaks of ['', 'wizard/other']) {
    h = harness({ tweaks, recent: [], front: '' }); bar(h);
    h.A.openFor('slot', 'tap'); assert.deepEqual(recent(h), ['messenger'], 'Messenger ends Recent without any switch');
  }
  const cat = JSON.parse(await readFile(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(cat).includes('wizard/messenger-recent'), 'not in Try new features');
});

// owner-correction: humanitylabs-org/wizard-ux#2463 · 2026-12-04 · "Messenger shouldn't appear in this list, why would the user want to open messenger here when it is already open in another tab?"
// wizard-ux issue 2463: a slot's menu never lists, in Recent, the app showing in the other bar slot; the Messenger row
// still ends Recent whenever Messenger is not on the bar.
test('the app in the other bar slot is not in Recent: Apps menu without Messenger, Messenger menu without Notes', () => {
  let h = harness({ recent: ['notes', 'music', 'messenger'], front: 'notes' }); bar(h);
  h.A.openFor('apps', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'x:music'], '1. no Messenger row anywhere in the Apps menu\'s Recent');
  assert.match(html(h), /class="ap-row ap-cur" data-aprow="notes"/, '3. the Apps slot keeps its own app marked');
  h.A.close(); h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['x:music', 'messenger'], '1. no Notes row in the Messenger slot\'s menu');
  assert.match(html(h), /class="ap-row ap-home ap-cur" data-aprow="messenger"/, '3. the slot keeps Messenger marked');
});

test('Messenger off the bar (Notes picked into its slot): Messenger ends the Apps menu\'s Recent and a tap opens it', () => {
  const h = harness({ recent: ['notes', 'music', 'messenger'], front: 'music' }); bar(h, { slot: 'notes' });
  h.A.openFor('apps', 'tap');
  assert.deepEqual(recent(h), ['x:music', 'messenger'], '2. the #2325 row is back; Notes (in the other slot) is not');
  assert.doesNotMatch(html(h), /data-apx="messenger"/, 'no × on it');
  h.click({ apopen: 'messenger' }); assert.deepEqual(h.opened, ['tap:messenger']);
  h.A.openFor('slot', 'tap');
  assert.deepEqual(recent(h), ['x:notes', 'messenger'], 'the slot\'s menu: its own Notes (current), no Music');
  assert.match(html(h), /class="ap-row ap-cur" data-aprow="notes"/);
});

test('Pinned, search and View all apps still list the other slot\'s app', () => {
  const h = harness({ recent: ['notes', 'music'], favs: ['messenger'], front: 'notes' }); bar(h);
  h.A.openFor('apps', 'tap');
  assert.deepEqual(h.rows().slice(0, 2), ['h:Pinned', 'messenger'], '4. Pinned unchanged');
  h.q('mess'); assert.deepEqual(h.rows(), ['messenger'], '4. search unchanged');
  h.q(''); h.click({ apall: '' }); assert.ok(h.rows().includes('messenger'), '4. All apps unchanged');
});
