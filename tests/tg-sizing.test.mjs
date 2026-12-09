// Chats sized like TG style (wizard-ux issue 2084, switch wizard/tg-sizing, off by default). Runs the real
// chats-inboxrows.js part: every row is the slim two-line row (issue 2225, on for everyone: the sender with the time,
// then the title, no preview line); with the switch on each row is marked for the TG sizes (a bigger circle), for every
// agent kind and a tag; with the switch off it is not. The sizes live in core/slim-chat-rows.css and the switch's tweak.css.
// Browser run (measures the sizes, the thread bubbles and that every control stays): tests/qa-tg-sizing.cjs.
// Run: node --test tests/tg-sizing.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/tg-sizing', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// A main-agent row, routed rows for a host-profile, container and restricted agent, a tagged row, a pinned row.
// read1: a pinned row (a critical ask; a read chat said urgent is no longer pinned once nothing waits, issue 2326).
const ROWS = () => [row('new1', 1, { fresh: true }), row('read1', 30, { critical: true }), row('host1', 2, { agent: 'host-ops' }), row('box1', 3, { agent: 'box' }), row('locked1', 4, { agent: 'locked' })];
const groups = rows => ({ working: [], ready: rows, deferred: [], archive: [] });

function part({ tweaks = '', agents = ['hermes', 'host-ops', 'box', 'locked'] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const names = { '': 'Oscar', hermes: 'Oscar', 'host-ops': 'Host', box: 'Box', locked: 'Locked' };
  const AG = { ready: true, list: agents.map(id => ({ id, is_default: id === 'hermes' })), sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes', onChange: () => () => {} };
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
  return api.inboxRowsBody({ id: 'w' }, ROWS(), { awake: [], later: [] });
}
const rowsOf = html => Object.fromEntries([...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)].map(m => [(/data-ch(?:open|runopen)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));
const SLIM = from => new RegExp(`<span class="ch-ib-bd"><span class="ch-ib-l1"><span class="ch-ib-from">(<span class="ch-ib-pin"[^>]*>📌</span>)?${from}</span><span class="ch-ib-meta"><time>ago</time>(<span class="ch-ib-mk[^"]*"[^>]*>[\\s\\S]*?</span>)?</span></span><span class="ch-ib-l2"><b class="ch-ib-t">[^<]+</b></span></span>$`);

test('switch on: every row is the slim two-line row, marked for the TG sizes', () => {
  const r = rowsOf(part({ tweaks: `wizard/desktop-chats ${ID}` }));
  for (const [id, from] of [['read1', 'Oscar'], ['host1', 'Host'], ['box1', 'Box'], ['locked1', 'Locked'], ['bg', 'Oscar'], ['new1', 'Trip']]) {
    assert.ok(r[id], id + ': drawn');
    assert.match(r[id].cls, / ch-ib-slim\b/, id + ': a slim row'); assert.match(r[id].cls, / ch-ib-tg\b/, id + ': marked for the TG sizes');
    assert.match(r[id].body, SLIM(from), id + ': the sender with the time, then the title');
    assert.doesNotMatch(r[id].body, /ch-ib-pv|ch-ib-sep/, id + ': no preview line');
  }
});

test('switch off: the same rows, not marked for the TG sizes', () => {
  const off = part({ tweaks: 'wizard/desktop-chats' });
  assert.doesNotMatch(off, /ch-ib-tg|ch-ib-sep|ch-ib-pv/);
  const r = rowsOf(off);
  assert.match(r.read1.body, SLIM('Oscar'));
  assert.match(r.box1.body, /<span class="ch-ib-l1"><span class="ch-ib-from">Box<\/span>/);
});
