// Archived expands inside Sent (humanitylabs-org/wizard-ux#3112, on for everyone since show-and-tell 17 Dec 2026;
// switch wizard/archived-in-sent removed). Runs the real Sent part (core/chats-sent.js) and Inbox rows part
// (core/chats-inboxrows.js) over one fake box with two Sent chats and two archived ones, on the phone and the
// desktop's AI apps pane: Sent's last row "Archived 2" is a fold (the shared section toggle), closed it lists
// nothing, open it lists the archived chats right under it, newest first, after Sent's own rows, which stay as they
// were. Browser proof: tests/qa-archived-in-sent.cjs. Run: node --test tests/archived-in-sent.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sessions = () => [
  { id: 'd0', status: 'completed', at: NOW - 0.5 * H, fresh: true, channel: 'daily' },
  { id: 'd1', status: 'completed', at: NOW - 24 * H },
  { id: 'a0', status: 'completed', at: NOW - 2 * H },
  { id: 'new', status: 'completed', at: NOW - 1 * H, fresh: true },
  { id: 'read', status: 'completed', at: NOW - 3 * H },
  { id: 'x-old', status: 'completed', at: NOW - 90 * H, archived: true },
  { id: 'x-new', status: 'completed', at: NOW - 30 * H, archived: true },
].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
const CHANNELS = [{ id: 'daily', kind: 'daily', agent: 'hermes', name: 'Daily' }, { id: 'ops-daily', kind: 'daily', agent: 'host-profile', name: 'Daily' }];
const DAYS = { daily: { ok: true, today: 'd0', days: [{ day: '2026-12-17', sessionId: 'd0' }, { day: '2026-12-16', sessionId: 'd1' }] }, 'ops-daily': { ok: true, today: 'a0', days: [{ day: '2026-12-17', sessionId: 'a0' }] } };
const sentRows = () => ['d1', 'read'].map((t, i) => ({ id: 'sent_' + String(i).repeat(24), at: NOW - 24 * H, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

function box({ shell = 'phone', layout = '', open = false, app = '' } = {}) {
  const rows = sessions(), st = { ok: true, gone: false, rows: sentRows(), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh,
    chanStore: { state: () => ({ channels: CHANNELS }) }, chanDaily: { state: id => DAYS[id] || null } };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}), tweaks: 'miguel/send-and-go' } } };
  ctx.localStorage = { setItem() {} };
  ctx.WosAppChats = { appOf: id => id === 'x-new' || id === 'read' ? 'notes' : '' }; // (an app's chats list)
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => s.id !== 'read' && s.id !== 'd1').map(s => s.id)) }; // (read and d1: in Sent)
  vm.runInContext(read('web/core/chats-sent.js'), ctx); // (defines WizCore.pillBar)
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const CH = { main: app ? { appList: app } : {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false, ...(open ? { sentArchived: true } : {}) }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null } };
  const feed = null;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: () => false, actUnread: s => !!s.fresh,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: CHANNELS }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: s => s.agent || 'hermes',
    sentTabsOn: () => true, sentWorkRows: () => [], spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent: () => '',
  });
  const sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', AGS: () => ({ defaultId: () => 'hermes' }), ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanAt: s => s.at, chanOpen: () => feed, chanAgentsList: () => [],
    ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: () => '',
    openDaily: () => true, toast: () => {} });
  const sentHtml = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return h; };
  return { sentHtml };
}
const SHELLS = [{ shell: 'phone' }, { shell: 'desktop', layout: 'ai-apps' }];
const fold = h => h.slice(above(h).length);
const above = h => h.slice(0, h.lastIndexOf('<section', h.indexOf('data-sec="sentArchived"')));
const ids = h => [...h.matchAll(/data-ch(?:open|sent)="([^"]+)"/g)].map(m => m[1]);

test('the switch is gone from the catalog and the tweak folder', () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!catalog.tweaks.includes('wizard/archived-in-sent'));
  assert.throws(() => read('web/tweaks/wizard/archived-in-sent/manifest.json'));
});

test('the Archived row folds; open, the archived chats are right under it, newest first, Sent rows unchanged', () => {
  for (const sh of SHELLS) {
    const closed = box(sh).sentHtml(), opened = box({ ...sh, open: true }).sentHtml();
    const before = above(closed);
    assert.ok(ids(before).length >= 1, 'Sent has rows ' + ids(before));
    assert.equal(above(opened), before, sh.shell + ': open, Sent is unchanged above it');
    const fc = fold(closed), fo = fold(opened);
    assert.match(fc, /data-sectoggle="sentArchived" aria-expanded="false"/); assert.doesNotMatch(fc, /data-chtgarch/);
    assert.deepEqual(ids(fc), [], 'closed: no archived row');
    assert.match(fo, /data-sectoggle="sentArchived" aria-expanded="true"/);
    assert.match(fo, /aria-label="Archived, 2 chats"/);
    assert.deepEqual(ids(fo), ['x-new', 'x-old'], 'open: the archived chats, newest first');
    assert.ok(!ids(before).some(id => id.startsWith('x-')), 'archived chats stay out of Sent itself');
  }
});

test('in an app\u2019s chats list: the unfolded Archived holds that app\u2019s archived chats only, like its Sent', () => {
  for (const sh of SHELLS) {
    const f = fold(box({ ...sh, open: true, app: 'notes' }).sentHtml());
    assert.deepEqual(ids(f), ['x-new'], sh.shell);
    assert.match(f, /aria-label="Archived, 1 chat"/);
  }
});
