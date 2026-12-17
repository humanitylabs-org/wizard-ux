// Archived expands inside Sent (humanitylabs-org/wizard-ux#3112, switch wizard/archived-in-sent, off by default).
// Runs the real Sent part (core/chats-sent.js) and Inbox rows part (core/chats-inboxrows.js) over one fake box with two
// Sent chats and two archived ones, on the phone and the desktop's AI apps pane. Off: Sent's last row "Archived 2" opens
// the Archived view (data-chtgarch) and Sent draws exactly what origin/main draws. On: the row is a fold (the shared
// section toggle), closed it lists nothing, open it lists the archived chats right under it, newest first, after Sent's
// own rows, which stay as they were. Browser proof: tests/qa-archived-in-sent.cjs. Run: node --test tests/archived-in-sent.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/archived-in-sent';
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
const mainSrc = p => { try { return execFileSync('git', ['show', 'origin/main:' + p], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; } };

function box({ shell = 'phone', layout = '', on = false, src = read, channels = CHANNELS, open = false, app = '' } = {}) {
  const rows = sessions(), st = { ok: true, gone: false, rows: sentRows(), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh,
    chanStore: { state: () => ({ channels }) }, chanDaily: { state: id => DAYS[id] || null } };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}), tweaks: on ? 'miguel/send-and-go ' + SWITCH : 'miguel/send-and-go' } } };
  ctx.localStorage = { setItem() {} };
  ctx.WosAppChats = { appOf: id => id === 'x-new' || id === 'read' ? 'notes' : '' }; // (an app's chats list)
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => s.id !== 'read' && s.id !== 'd1').map(s => s.id)) }; // (read and d1: in Sent)
  vm.runInContext(src('web/core/chats-sent.js'), ctx); // (defines WizCore.pillBar)
  vm.runInContext(src('web/core/chats-inboxrows.js'), ctx);
  const CH = { main: app ? { appList: app } : {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false, ...(open ? { sentArchived: true } : {}) }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null } };
  const feed = null;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: () => false, actUnread: s => !!s.fresh,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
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

test('off: the Archived row opens the Archived view, exactly what origin/main draws', t => {
  for (const sh of SHELLS) for (const open of [false, true]) {
    const b = box({ ...sh, open }), h = b.sentHtml(), f = fold(h);
    assert.match(f, /data-chtgarch/, sh.shell + ': a way to the Archived view');
    assert.doesNotMatch(f, /data-sectoggle/);
    assert.deepEqual(ids(f), [], 'no archived row in Sent');
    const mainSent = mainSrc('web/core/chats-sent.js');
    if (!mainSent) { t.diagnostic('origin/main not fetched: byte compare skipped'); continue; }
    assert.equal(h, box({ ...sh, open, src: p => p.endsWith('chats-sent.js') ? mainSent : read(p) }).sentHtml(), sh.shell + ': off draws what main draws');
  }
});

test('on: the Archived row folds; open, the archived chats are right under it, newest first, Sent rows unchanged', () => {
  // the switch: a Chats tweak, off by default, linked to its issue, with its reason
  const catalog = JSON.parse(read('web/tweaks/catalog.json')), m = JSON.parse(read('web/tweaks/wizard/archived-in-sent/manifest.json'));
  assert.ok(catalog.tweaks.includes(SWITCH)); assert.ok(!catalog.defaults.includes(SWITCH));
  assert.equal(m.id, SWITCH); assert.equal(m.area, 'chats'); assert.equal(m.reason, 'preference');
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#3112']);
  for (const sh of SHELLS) {
    const off = box(sh).sentHtml(), closed = box({ ...sh, on: true }).sentHtml(), opened = box({ ...sh, on: true, open: true }).sentHtml();
    const before = above(off);
    assert.ok(ids(before).length >= 1, 'Sent has rows ' + ids(before));
    assert.equal(above(closed), before, sh.shell + ': closed, Sent is unchanged above it');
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

test('on, in an app’s chats list: the unfolded Archived holds that app’s archived chats only, like its Sent', () => {
  for (const sh of SHELLS) {
    const f = fold(box({ ...sh, on: true, open: true, app: 'notes' }).sentHtml());
    assert.deepEqual(ids(f), ['x-new'], sh.shell);
    assert.match(f, /aria-label="Archived, 1 chat"/);
  }
});
