// No agent name on Chats rows for a one-agent owner (wizard-ux issue 2079, switch wizard/single-agent-names, off by
// default). Runs the real chats-inboxrows.js part: with the switch on and one agent, Inbox / Sent / waiting-task rows
// draw no sender line (title first, time beside it, pin before the title); a tag name stays; with two agents, before the
// agent list loads, or with the switch off, every row is drawn exactly as before.
// Browser run: tests/qa-chats-single-agent-names.cjs.  Run: node --test tests/single-agent-names.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/single-agent-names', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// read1: a pinned row (a critical ask; a read chat said urgent is no longer pinned once nothing waits, issue 2326).
const ROWS = () => [row('new1', 1, { fresh: true }), row('read1', 30, { critical: true }), row('ada1', 2, { agent: 'ada' })];
const groups = rows => ({ working: [], ready: rows, deferred: [], archive: [] });

function part({ tweaks = '', agents = ['hermes'], ready = true } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const names = { '': 'Oscar', hermes: 'Oscar', ada: 'Ada' };
  const AG = { ready, list: agents.map(id => ({ id, is_default: id === 'hermes' })), sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes', onChange: () => () => {} };
  AG.others = () => AG.list.filter(a => !a.is_default);
  const LIVE = { cardAt: s => iso(s.at), workGroups: groups, sentLog: { state: () => ({ ok: true, rows: [{ thread: 'read1', urgent: true }] }) }, agentInbox: { needs: () => [{ id: 'inbox_' + 'a'.repeat(24), agent: 'hermes', thread: 'bg', title: 'Renew', ask: 'Login?', updatedAt: NOW - 0.5 * H }] } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => s.fresh ? 'new' : '', actNeeds: () => false, actUnread: s => !!s.fresh,
    AGS: () => AG, agentName: id => names[id || ''] || id, agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, renderChatList: () => {}, rowAgent: s => s.agent || 'hermes',
    spacesOf: id => id === 'new1' ? [{ name: '✈️ Trip' }] : [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return { api, html: api.inboxRowsBody({ id: 'w' }, ROWS(), { awake: [], later: [] }) };
}
const rowsOf = html => Object.fromEntries([...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)].map(m => [(/data-ch(?:open|runopen)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));

test('switch on, one agent: no agent name line; title first with the time beside it; pin before the title; the tag stays', () => {
  const r = rowsOf(part({ tweaks: `wizard/desktop-chats ${ID}` }).html);
  for (const id of ['read1', 'bg']) {
    assert.doesNotMatch(r[id].body, /ch-ib-from|ch-ib-l1|Oscar/, id + ': no sender line');
    assert.match(r[id].cls, / ch-ib-solo/);
    assert.match(r[id].body, /<span class="ch-ib-l2">(<span class="ch-ib-pin"[^>]*>📌<\/span>)?<b class="ch-ib-t">[^<]+<\/b><span class="ch-ib-meta"><time>ago<\/time>(<span class="ch-ib-mk">[\s\S]*?<\/span>)?<\/span><\/span>/, id + ': title then time (and dot, slim rows issue 2225)');
  }
  assert.match(r.read1.body, /<span class="ch-ib-l2"><span class="ch-ib-pin"[^>]*>📌<\/span><b class="ch-ib-t">T read1/, 'pin before the title');
  assert.match(r.new1.body, /<span class="ch-ib-from">Trip<\/span><span class="ch-ib-meta"><time>ago<\/time>/, 'a tag name stays');
  assert.doesNotMatch(r.new1.cls, /ch-ib-solo/);
});

test('two agents, agent list not loaded yet, or switch off: every row is drawn exactly as before', () => {
  const off = part({ tweaks: 'wizard/desktop-chats' }).html;
  assert.equal(part({ tweaks: `wizard/desktop-chats ${ID}`, agents: ['hermes', 'ada'] }).html, off, 'two agents: unchanged');
  assert.equal(part({ tweaks: `wizard/desktop-chats ${ID}`, ready: false }).html, off, 'not loaded yet: unchanged');
  const r = rowsOf(off);
  assert.match(r.read1.body, /<span class="ch-ib-from"><span class="ch-ib-pin"[^>]*>📌<\/span>Oscar<\/span><span class="ch-ib-meta"><time>ago<\/time>/);
  assert.match(r.ada1.body, /<span class="ch-ib-from">Ada<\/span>/);
  assert.match(r.bg.body, /<span class="ch-ib-from">Oscar<\/span>/);
  assert.doesNotMatch(off, /ch-ib-solo/);
});
