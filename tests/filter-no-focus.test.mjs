// Chats Filter has no Focus section (humanitylabs-org/wizard-ux#3088): the Inbox ▾ menu picks channels and agents, so
// Filter keeps Sort (the `top` group), Status and View. Runs the real filterSheet() from web/core/chats-tracker.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../web/core/chats-tracker.js', import.meta.url), 'utf8');

function tracker({ agents = ['hermes', 'archie'], spaces = [{ id: 'trip', name: 'Trip', agent: 'hermes', threads: [] }] } = {}) {
  const window = { WizCore: { chatsParts: {} }, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({ window, document: { documentElement: {} }, localStorage: { getItem: () => null }, getComputedStyle: () => ({ getPropertyValue: () => '' }) });
  vm.runInContext(code, ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const dep = new Proxy({
    esc, agentRec: id => ({ id, label: id }), AGS: () => null, focusOf: () => null, focusedAgent: () => '', focusAgents: () => agents.map(id => ({ id, label: id })),
    spaces: () => spaces, visibleSpaces: () => spaces, spaceAgent: s => s?.agent || 'hermes', pinsOn: () => false, focusUseful: () => true, // (two agents and a channel: the old sheet drew Focus here)
    statusEntries: () => [['needs', { label: 'Needs you' }], ['failed', { label: 'Failed' }]],
    LIVE: { unified: () => [], workGroups: () => ({ archive: [] }), isNew: () => false }, matchesFocus: () => true, W: {}, CH: {}, track: null,
  }, { get: (t, k) => k in t ? t[k] : () => null, has: () => true });
  return window.WizCore.chatsParts.tracker(dep);
}

test('Filter shows Sort, Status and View only: no Focus heading and no agent or channel chips', () => {
  const t = tracker();
  const html = t.filterSheet({ id: 'w1' }, { filter: '' }, '<h5>Sort</h5><div class="ch-fopts"></div>');
  const heads = [...html.matchAll(/<h5>([^<]*)<\/h5>/g)].map(m => m[1]);
  assert.deepEqual(heads, ['Sort', 'Status', 'View']);
  assert.doesNotMatch(html, /data-chfocusopt|ch-focus-group|ch-space-nested/);
  assert.match(html, /data-chfopt="status:needs"/);
  assert.match(html, /data-chcompact/);
  assert.match(html, /data-chpins/);
});

test('the focus options stay for the desktop sidebar pills and the strip', () => {
  const t = tracker();
  assert.deepEqual(Array.from(t.focusOptions(), o => `${o.kind}:${o.key}`), ['all:', 'agent:hermes', 'agent:archie', 'space:trip']);
  assert.match(t.focusOption({ id: 'w1' }, t.focusOptions()[3]), /data-chfocusopt="space:trip"/);
});
