// Slim chat rows (wizard-ux issue 2225, switch wizard/slim-chat-rows, off by default). Runs the real chats-inboxrows.js
// part: with the switch on every Inbox, Sent and Archived row is two lines (the sender, then the time and the dot at the
// right; the title alone under it), with no Archive / Restore button and no preview line, whose words move to the row's
// tooltip and screen-reader description; with the switch off every row is drawn exactly as before.
// The sizes live in the switch's tweak.css; browser run (sizes, swipe, skins): tests/qa-slim-chat-rows.cjs.
// Run: node --test tests/slim-chat-rows.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/slim-chat-rows', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// A main-agent row (new), a read pinned one, one that needs him (with its ask), a failed one, routed rows for a
// host-profile, container and restricted agent, and a tagged row.
const ROWS = () => [row('new1', 1, { fresh: true }), row('read1', 30), row('needs1', 5, { needs: true, ask: 'Tuesday or "Thursday"?' }), row('fail1', 6, { status: 'failed' }),
  row('host1', 2, { agent: 'host-ops' }), row('box1', 3, { agent: 'box' }), row('locked1', 4, { agent: 'locked' })];
const ARCHIVED = () => [row('arch1', 40, { archived: true }), row('arch2', 50, { archived: true, agent: 'box' })];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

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
  const calls = { archived: [], closed: 0 };
  const chatVars = { readyOrder: 'newest', secOpen: { archived: true }, rowSheet: null };
  const LIVE = { cardAt: s => iso(s.at), workGroups: groups, sentLog: { state: () => ({ ok: true, rows: [{ thread: 'read1', urgent: true }] }) }, agentInbox: { archive: id => { calls.archived.push(id); return Promise.resolve(); }, needs: () => [{ id: 'inbox_' + 'a'.repeat(24), agent: 'hermes', thread: 'bg', title: 'Renew', ask: 'Login?', failed: true, updatedAt: NOW - 0.5 * H }] } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => s.fresh ? 'new' : s.needs ? 'needs' : '', actNeeds: s => !!s.needs, actUnread: s => !!s.fresh,
    AGS: () => AG, agentName: id => names[id || ''] || id, agentRec: id => ({ id }),
    ago: t => t ? '9:41' : '', attOf: s => s.needs ? { state: 'needs_you', ask: s.ask } : null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: [] }), chatVars, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), closeRowSheet: () => { calls.closed++; chatVars.rowSheet = null; }, elOf: () => null, esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, renderChatList: () => {}, rowAgent: s => s.agent || 'hermes',
    spacesOf: id => id === 'new1' ? [{ name: '✈️ Trip' }] : [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return { api, calls, chatVars, inbox: api.inboxRowsBody({ id: 'w' }, ROWS().concat(ARCHIVED()), { awake: [], later: [] }), archived: api.archivedRowsBody({ id: 'w' }, ARCHIVED()) };
}
const rowsOf = html => Object.fromEntries([...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/div>(?=<div class="ch-row-wrap|<\/div>|<button class="ch-more|<\/section>|$)/g)].map(m => [(/data-ch(?:open|runopen)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));
const attr = (body, name) => (new RegExp(` ${name}="([^"]*)"`).exec(body) || [])[1];

test('switch on: Inbox rows are two lines, time and dot at the right of the sender, no preview, no Archive button', () => {
  const { inbox } = part({ tweaks: `wizard/desktop-chats ${ID}` });
  assert.doesNotMatch(inbox, /ch-ib-pv|ch-ib-arch|data-chibarch|data-chibrec="/, 'no preview line and no row Archive button anywhere');
  const r = rowsOf(inbox);
  for (const [id, from] of [['read1', 'Oscar'], ['host1', 'Host'], ['box1', 'Box'], ['locked1', 'Locked'], ['bg', 'Oscar'], ['new1', 'Trip']]) {
    assert.ok(r[id], id + ': drawn');
    assert.match(r[id].cls, / ch-ib-slim/, id + ': marked slim');
    assert.match(r[id].body, new RegExp(`<span class="ch-ib-bd"><span class="ch-ib-l1"><span class="ch-ib-from">(<span class="ch-ib-pin"[^>]*>📌</span>)?${from}</span><span class="ch-ib-meta"><time>9:41</time>(<span class="ch-ib-mk">[\\s\\S]*?</span>)?</span></span><span class="ch-ib-l2"><b class="ch-ib-t">[^<]+</b></span></span></button>$`), id + ': sender + time/dot, then the title alone');
  }
  // The dot sits after the time and still names the state for screen readers.
  assert.match(r.new1.body, /<span class="ch-ib-meta"><time>9:41<\/time><span class="ch-ib-mk"><i class="ch-chan-dot new" role="img" aria-label="Unread"><\/i><\/span><\/span>/);
  assert.match(r.needs1.body, /<time>9:41<\/time><span class="ch-ib-mk"><i class="ch-chan-dot" role="img" aria-label="Needs you"><\/i><\/span>/);
  assert.match(r.bg.body, /aria-label="Needs you"/, 'a waiting task keeps its needs-you dot');
});

test('switch on: the preview words (ask, failure, last words) are the tooltip and the screen-reader description', () => {
  const r = rowsOf(part({ tweaks: ID }).inbox);
  assert.equal(attr(r.needs1.body, 'aria-description'), 'Tuesday or &quot;Thursday&quot;?');
  assert.match(attr(r.needs1.body, 'title'), /^Tuesday or &quot;Thursday&quot;\? · Open thread/);
  assert.match(attr(r.fail1.body, 'aria-description'), /Didn’t finish|finish/);
  assert.equal(attr(r.read1.body, 'aria-description'), 'Reply of read1');
  assert.equal(attr(r.bg.body, 'aria-description'), 'Failed: Login?', 'tags dropped, words kept');
});

test('switch on: Archived (switcher view and folded section) has no Restore or Archive button and looks like Inbox', () => {
  const { archived, inbox } = part({ tweaks: ID });
  assert.doesNotMatch(archived, /class="ch-ib-arch|ch-ib-restore|data-chibrestore|ch-ib-pv/);
  const a = rowsOf(archived);
  assert.match(a.arch1.cls, / ch-ib-slim/);
  assert.match(a.arch2.body, /<span class="ch-ib-from">Box<\/span><span class="ch-ib-meta"><time>9:41<\/time><\/span>/);
  assert.match(inbox, /data-sec="archived"[\s\S]*data-chopen="arch1"/, 'the folded Archived section is drawn');
});

test('switch on, one agent: a row with no sender line has the title, then time and dot on the same line', () => {
  const r = rowsOf(part({ tweaks: `${ID} wizard/single-agent-names`, agents: ['hermes'] }).inbox);
  assert.match(r.read1.cls, / ch-ib-solo/);
  assert.match(r.read1.body, /<span class="ch-ib-bd"><span class="ch-ib-l2"><span class="ch-ib-pin"[^>]*>📌<\/span><b class="ch-ib-t">T read1<\/b><span class="ch-ib-meta"><time>9:41<\/time><\/span><\/span><\/span><\/button>$/);
  assert.match(r.needs1.body, /<b class="ch-ib-t">T needs1<\/b><span class="ch-ib-meta"><time>9:41<\/time><span class="ch-ib-mk"><i class="ch-chan-dot" role="img" aria-label="Needs you">/);
  assert.match(r.new1.body, /<span class="ch-ib-l1"><span class="ch-ib-from">Trip<\/span>/, 'a tag still names itself on line 1');
});

test('switch on with TG style sizing: the sender line stays (no preview to carry it) and the TG sizes class is kept', () => {
  const r = rowsOf(part({ tweaks: `${ID} wizard/tg-sizing` }).inbox);
  assert.match(r.box1.cls, / ch-ib-slim/); assert.match(r.box1.cls, / ch-ib-tg/);
  assert.match(r.box1.body, /<span class="ch-ib-l1"><span class="ch-ib-from">Box<\/span><span class="ch-ib-meta">/);
  assert.doesNotMatch(r.box1.body, /ch-ib-pv|ch-ib-sep/);
});

test('switch off: every row is drawn exactly as before (preview line, Archive and Restore buttons)', () => {
  const { inbox, archived } = part({ tweaks: 'wizard/desktop-chats' });
  assert.doesNotMatch(inbox + archived, /ch-ib-slim|ch-ib-meta|aria-description/);
  const r = rowsOf(inbox);
  assert.match(r.read1.body, /<span class="ch-ib-l1"><span class="ch-ib-from"><span class="ch-ib-pin"[^>]*>📌<\/span>Oscar<\/span><time>9:41<\/time><\/span><span class="ch-ib-l2"><b class="ch-ib-t">T read1<\/b><\/span><span class="ch-ib-pv">Reply of read1<\/span><\/span><\/button><button type="button" class="ch-ib-arch" data-chibarch="read1"/);
  assert.match(archived, /class="ch-ib-arch ch-ib-restore" data-chibrestore="arch1"/);
});

test('switch on: a waiting task row has no Archive button but carries its record for the hold / swipe sheet, whose Archive archives it', async () => {
  const { api, calls, chatVars, inbox } = part({ tweaks: ID });
  const rec = 'inbox_' + 'a'.repeat(24);
  assert.match(inbox, new RegExp(`data-chrunopen="bg" data-chibrecrow="${rec}" aria-haspopup="dialog" aria-keyshortcuts="Shift\\+F10"`));
  // The sheet's Archive (core/chats.js openRecSheet draws it; inboxRowsClick takes the tap).
  chatVars.rowSheet = { wid: 'w', rec };
  const target = { closest: sel => sel === '[data-rsrec]' ? {} : null };
  assert.equal(api.inboxRowsClick({ target }, { id: 'w' }), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual([...calls.archived], [rec], 'the record is archived'); assert.equal(calls.closed, 1, 'the sheet closes');
  // Off: the row keeps its Archive button and no menu marker.
  const off = part({ tweaks: '' }).inbox;
  assert.doesNotMatch(off, /data-chibrecrow/); assert.match(off, new RegExp(`data-chibrec="${rec}"`));
});
