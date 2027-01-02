// Who can read an imported history (wizard-agent-service issue 1103, switch wizard/separate-history): the sheet the Importer
// opens (core/history-access.js). An agent's settings (agents/agents.js) offer the same choice.
// Main and every routed kind are rows of one list: the answer's agents, whatever they run on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ID = 'abcdefabcdef';
const wait = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const agents = [{ id: 'private', label: 'Private <b>', private: true, can_read: true }, { id: 'hermes', label: 'Wizard', private: false, can_read: true, company: 'Anthropic' },
  { id: 'second', label: 'Second private', private: true, can_read: true }, { id: 'repair', label: 'Repairs', private: false, can_read: false }];
const doc = (readers = []) => ({ on: true, agents, histories: [{ id: ID, source: 'Hermes', agent: agents[0], readers: readers.map(id => ({ id })), counts: {} }] });

function shell({ on = true } = {}) {
  let readers = [], removed = false, el = null, heard; const asked = [], told = [], back = [], frame = { postMessage: (d, to) => back.push([d, to]) };
  const document = { documentElement: { dataset: { tweaks: on ? 'wizard/separate-history' : '' } }, activeElement: null, body: { appendChild() {} },
    querySelectorAll: q => q === 'iframe[data-own-app="importer"]' ? [{ contentWindow: frame }] : q === 'iframe' ? [{ contentWindow: { postMessage: d => told.push(d.type) } }] : [],
    createElement: () => { const on_ = {}; return el = { open: false, innerHTML: '', setAttribute() {}, contains: () => false, querySelector: () => null, remove() {}, addEventListener: (t, f) => { on_[t] = f; }, showModal() { this.open = true; }, close() { this.open = false; on_.close(); }, on_ }; } };
  const ctx = vm.createContext({ document, location: { origin: 'https://box.test' }, console, crypto, AbortSignal, CSS: { escape: String }, addEventListener: (t, f) => { heard = f; },
    fetch: async (url, init = {}) => { asked.push({ url, key: init.headers?.['Idempotency-Key'], body: init.body && JSON.parse(init.body) });
      if (url.endsWith('/remove')) { removed = true; return { ok: true, json: async () => ({ ...doc(), histories: [] }) }; }
      if (init.body) { const b = JSON.parse(init.body); readers = readers.filter(r => r !== b.agent).concat(b.read ? b.agent : []); } return { ok: true, json: async () => removed ? { ...doc(), histories: [] } : doc(readers) }; } });
  ctx.window = ctx; vm.runInContext(fs.readFileSync(new URL('../web/core/history-access.js', import.meta.url), 'utf8'), ctx);
  const tell = async (data, more = {}) => { heard({ origin: 'null', source: frame, data: { source: 'wizard-importer', event: 'history-access', id: ID, ...data }, ...more }); await wait(); };
  const tap = async dataset => { el.on_.click({ target: { closest: () => ({ dataset }) } }); await wait(); };
  return { ctx, asked, told, back, tell, tap, get html() { return el?.innerHTML || ''; }, get el() { return el; } };
}
const row = (html, id) => html.split(`data-ha-agent="${id}"`)[1]?.split('</div>')[0] || '';

test('only the Importer opens it, and only while the switch is on', async () => {
  const off = shell({ on: false }); await off.tell(); assert.equal(off.el, null); assert.equal(off.asked.length, 0);
  const s = shell();
  await s.tell({}, { source: {} }); await s.tell({}, { origin: 'https://evil.test' }); await s.tell({ id: '../x' }); await s.tell({ event: 'walk-done' });
  assert.equal(s.el, null); assert.equal(s.asked.length, 0);
  await s.tell(); assert.equal(s.ctx.WosHistoryAccess.sheetOpen, true);
  assert.equal(s.ctx.WosHistoryAccess.closeSheet(), 'history-access'); assert.equal(s.ctx.WosHistoryAccess.sheetOpen, false);
});

test('letting an agent in and shutting it out; a standard agent and a private history ask first', async () => {
  const s = shell(); await s.tell();
  assert.match(s.html, /belongs to Private &lt;b&gt;/); assert.doesNotMatch(row(s.html, 'private'), /<button/);
  assert.match(row(s.html, 'repair'), /can’t read a history/); assert.doesNotMatch(row(s.html, 'repair'), /<button/);
  await s.tap({ haSet: 'hermes' });
  assert.match(s.html, /Wizard isn’t private\. What it reads in this history goes to Anthropic\./); assert.equal(s.asked.length, 1, 'nothing changed yet');
  await s.tap({ haNo: '' }); assert.doesNotMatch(s.html, /isn’t private/); assert.equal(s.asked.length, 1);
  await s.tap({ haSet: 'hermes' }); await s.tap({ haYes: 'hermes' });
  assert.deepEqual(s.asked[1].body, { agent: 'hermes', read: true }); assert.match(row(s.html, 'hermes'), /Can read this history.*Stop/s);
  await s.tap({ haSet: 'hermes' });
  assert.deepEqual(s.asked[2].body, { agent: 'hermes', read: false }); assert.match(row(s.html, 'hermes'), /Can’t read it.*Allow/s);
  assert.notEqual(s.asked[1].key, s.asked[2].key);
  assert.deepEqual(s.told, ['wizard:histories-changed', 'wizard:histories-changed'], 'an open Agents page reads it again');
  await s.tap({ haSet: 'second' }); assert.deepEqual(s.asked[3].body, { agent: 'second', read: true }, 'another private agent needs no warning');
});

test('the Importer\'s Undo asks here: nothing goes before the owner says so, then the Importer hears it', async () => {
  const s = shell({ on: false }); await s.tell({ remove: true }); // also with the switch off again: the history is still there
  assert.match(s.html, /Remove your Hermes history\?/); assert.match(s.html, /can’t be undone/); assert.doesNotMatch(s.html, /backup file/);
  assert.equal(s.asked.length, 1, 'only looked'); assert.deepEqual(s.back, []);
  await s.tap({ haRemove: '' });
  assert.equal(s.asked[1].url, `/wizard/v1/history-stores/${ID}/remove`); assert.ok(s.asked[1].key);
  const heard = [[{ source: 'wizard-history', event: 'history-removed', id: ID }, '*']];
  assert.equal(JSON.stringify(s.back), JSON.stringify(heard)); assert.equal(s.ctx.WosHistoryAccess.sheetOpen, false);
  await s.tell({ remove: true }); // gone already: the Importer only has its own line left to clear
  assert.equal(s.back.length, 2); assert.equal(s.asked.length, 3); assert.equal(s.ctx.WosHistoryAccess.sheetOpen, false);
});
