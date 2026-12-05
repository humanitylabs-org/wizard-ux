// wizard-agent-service issue 761 (round 15): an open Working chat is re-read every 3.5 s. Each re-read used to fetch
// every page of 500 from the start; within a minute of the last full read it now starts at the last two pages, and
// still reads the whole chat again when the page it starts on no longer begins with the same row, or after a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { helperWorkingHarness, liveSource } from './helpers/helper-working-harness.mjs';

const row = { id: 'wizard_tail_761', title: 'Synthetic long chat', source: 'wizard-mobile', status: 'running', message_count: 1800,
  wizard_last_user_at: 100, wizard_last_assistant_at: 200, wizard_activity_at: 200 };

function setup(agent = '') {
  const h = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, agent });
  let transcript = Array.from({ length: 1800 }, (_, i) => ({ id: i + 1, role: i % 2 ? 'assistant' : 'user', content: `Synthetic row ${i + 1}`, timestamp: i }));
  const original = h.context.fetch, offsets = [];
  h.context.fetch = async (url, init) => {
    const u = new URL(String(url), 'https://fixture.invalid');
    if (u.pathname.endsWith('/messages')) {
      const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
      offsets.push({ offset, agent: u.searchParams.get('agent') || '' });
      const data = structuredClone(transcript.slice(offset, offset + limit));
      return { ok: true, json: async () => ({ data, pagination: { returned: data.length } }) };
    }
    return original(url, init);
  };
  return { ...h, offsets, set: (f) => { transcript = f(transcript); }, rows: () => transcript };
}
const read = async (h) => { h.offsets.length = 0; const rows = await h.L.messages(row.id); return { rows, offsets: h.offsets.map(x => x.offset) }; };

test('a re-read of a long chat starts at its last two pages and still returns the whole chat', async () => {
  const h = setup(); await h.poll();
  const first = await read(h);
  assert.deepEqual(first.offsets, [0, 500, 1000, 1500]);
  assert.equal(first.rows.length, 1800);
  h.set(t => [...t, { id: 1801, role: 'user', content: 'Synthetic new question', timestamp: 1801 }, { id: 1802, role: 'assistant', content: 'Synthetic new answer', timestamp: 1802 }]);
  h.advance(3500);
  const again = await read(h);
  assert.deepEqual(again.offsets, [1000, 1500]);
  assert.deepEqual(Array.from(again.rows, r => r.id), h.rows().map(r => r.id));
  assert.equal(again.rows.at(-1).content, 'Synthetic new answer');
});

test('a change before the kept pages, and the minute after a full read, read the whole chat again', async () => {
  const h = setup(); await h.poll();
  await read(h);
  h.set(t => t.slice(1)); // a row near the start went away: every later page moved
  h.advance(3500);
  const moved = await read(h);
  assert.deepEqual(moved.offsets, [1000, 0, 500, 1000, 1500]);
  assert.deepEqual(Array.from(moved.rows, r => r.id), h.rows().map(r => r.id));
  h.set(t => t.map(r => r.id === 5 ? { ...r, content: 'Synthetic edited early row' } : r)); // same-size boundaries, an old row edited
  h.advance(3500);
  assert.deepEqual((await read(h)).offsets, [1000, 1500]);
  h.advance(60000);
  const full = await read(h);
  assert.deepEqual(full.offsets, [0, 500, 1000, 1500]);
  assert.equal(full.rows.find(r => r.id === 5).content, 'Synthetic edited early row');
});

test('a short chat is read whole every time, and a forgotten chat starts from the beginning', async () => {
  const h = setup(); await h.poll();
  h.set(t => t.slice(0, 900));
  assert.deepEqual((await read(h)).offsets, [0, 500]);
  h.advance(3500);
  assert.deepEqual((await read(h)).offsets, [0, 500]);
  h.set(t => [...t, ...Array.from({ length: 900 }, (_, i) => ({ id: 2000 + i, role: 'assistant', content: 'Synthetic more', timestamp: 2000 + i }))]);
  h.advance(3500);
  assert.deepEqual((await read(h)).offsets, [0, 500, 1000, 1500]);
  await h.L.forgetMessages(row.id);
  h.advance(3500);
  assert.deepEqual((await read(h)).offsets, [0, 500, 1000, 1500]);
});

for (const agent of ['synthetic-profile', 'synthetic-container', 'synthetic-restricted']) test(`a ${agent} chat re-reads its tail in its own scope`, async () => {
  const h = setup(agent); await h.poll();
  await read(h);
  h.advance(3500);
  h.offsets.length = 0;
  const rows = await h.L.messages(row.id);
  assert.deepEqual(h.offsets.map(x => x.offset), [1000, 1500]);
  assert.ok(h.offsets.every(x => x.agent === agent));
  assert.equal(rows.length, 1800);
});
