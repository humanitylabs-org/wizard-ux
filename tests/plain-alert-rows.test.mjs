// Alerts as chat rows (wizard-ux issue 1941, on for everyone; the switch wizard/plain-alert-rows is gone): a Chats alert
// (a Notifications item routed to Chats) is drawn as the thread row around it, marked only by a small bell before its
// source name; no amber card, yellow tile, pill or time, with no switch on. Runs the real chats-inboxrows.js part (the
// Inbox rows) and the real chats-notes.js part (the classic list).
// Browser proof: tests/qa-chats-plain-alert-rows.cjs (phone + Classic desktop, two skins, QA_ROWS=off).
// Run: node --test tests/plain-alert-rows.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clip = (s, n) => String(s).slice(0, n);
const notePlain = t => String(t || '').replace(/[*`#>]/g, '').replace(/\s+/g, ' ').trim();
const ALERT = { id: 'n1', title: 'System alert', message: 'The nightly **backup** did not finish.', time: NOW / 1000 - 300, priority: 4, read: false };
const FYI = ['a', 'b'].map((k, i) => ({ id: 'f' + k, title: 'FYI ' + k, message: 'Note ' + k, time: NOW / 1000 - 600 - i, priority: 3, read: false }));
const GROUP = { ...FYI[0], group: 'notifications', items: FYI };
const SNOOZED = { id: 's1', title: 'Update ready', message: 'Tonight', time: NOW / 1000 - 7200, priority: 4, read: true };
const APP = { id: 'p1', title: 'New event', message: 'Lunch at 1', time: NOW / 1000 - 60, priority: 3, read: false, app: 'wizard-calendar', appName: 'Calendar' };

function ctxWith(tweaks) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  ctx.WosBell = { icon: '<svg class="bell"></svg>' };
  ctx.WizSigil = { html: meta => `<span class="sgi">${meta.id}</span>` };
  return ctx;
}
/* The real chats-notes.js part (noteRow, noteSrcName, ...), as chats.js gets it. */
function notes(tweaks) {
  const ctx = ctxWith(tweaks);
  vm.runInContext(read('web/core/chats-notes.js'), ctx);
  const n = ctx.WizCore.chatsParts.notes({ ago: () => '5m', clip, esc, LIVE: {}, stiKind: () => '', withNotes: () => '' });
  n.bindLate({ snoozeLast: () => false });
  return { n, ctx };
}
/* The real chats-inboxrows.js part with the real notes part's helpers. */
function inbox(tweaks) {
  const { n, ctx } = notes(tweaks);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const acts = [];
  const LIVE = { quietReply: () => false, cardAt: () => new Date(NOW).toISOString(), workGroups: rows => ({ working: [], ready: rows, deferred: [], archive: [] }), agentInbox: { needs: () => [] } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: () => false,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => '5m', attOf: () => null, chanAt: () => NOW, chanFace: nm => ({ emoji: '💬', label: nm, own: false }), chanStore: () => ({ channels: [] }),
    chatVars: { readyOrder: 'newest', secOpen: { snoozed: true } }, ch: () => ({}), clip, elOf: () => null, esc, isWorking: () => false, LIVE,
    noteAt: n.noteAt, noteIcon: n.noteIcon, notePlain: n.notePlain, noteRow: n.noteRow, noteRowAct: (...a) => acts.push(a), noteSrcName: n.noteSrcName,
    renderChatList: () => {}, rowAgent: () => 'hermes', spacesOf: () => [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return { api, n, acts, ctx };
}
const body = (api, awake, later = []) => api.inboxRowsBody({ id: 'w' }, [{ id: 't1', title: 'Weather', status: 'completed', preview: 'Sunny' }], { awake, later });
const wrapOf = (html, id) => (new RegExp(`<div class="([^"]*)" data-morph-key="[^"]*"><button[^>]*data-chnotif="${id}"[\\s\\S]*?</button></div>`).exec(html) || [])[0] || '';

test('Inbox rows, no switch: an alert is the thread row (avatar, bell + source, time, dot, title; its message the description)', () => {
  const { api } = inbox('wizard/desktop-chats');
  const html = body(api, [ALERT, GROUP, APP], [SNOOZED]);
  const a = wrapOf(html, 'n1');
  assert.match(a, /^<div class="ch-row-wrap ch-ib-wrap ch-ib-slim ch-al-wrap ch-ti ch-ti-\d"/, 'the thread row wrap in the source\'s tint (issue 2324), not the amber card');
  assert.doesNotMatch(html, /ch-notif-wrap|ch-notif-from|ch-notif-ic/, 'no amber card, pill or tile anywhere');
  assert.match(a, /<button type="button" data-part="thread-row" class="ch-row ch-ib-row ch-notif-row unread needs" data-chnotif="n1"/, 'same row button, still an alert row (open, Alert actions); unread (humanitylabs-org/wizard-ux#2895) bolds it too');
  assert.match(a, /aria-haspopup="dialog" aria-keyshortcuts="Shift\+F10"/);
  // Tinted tag icons (wizard-ux issue 2324, on for everyone): an alert with no app mark shows the bell in its tinted
  // circle, so the label line has no second bell.
  assert.match(a, /<span class="ch-ib-av ch-ib-ti" aria-hidden="true" data-tag-icon="bell"><svg class="ch-ti-ic ch-wos-ic" data-icon="bell"/, 'avatar: the bell in a tinted circle');
  assert.match(a, /<span class="ch-ib-from">Wizard<\/span><span class="ch-ib-meta"><time>5m<\/time><span class="ch-ib-mk ch-sm" data-mark="needs"><i class="ch-chan-dot ch-sm-dot"/, 'label line: the source, then the time and the needs-you dot');
  assert.match(a, /<span class="ch-ib-l2"><b class="ch-ib-t">System alert<\/b><\/span>/, 'the title');
  assert.match(a, / aria-description="The nightly backup did not finish\."/, 'the message as the row\'s description (slim rows, issue 2225)');
  assert.doesNotMatch(html, /class="ch-ib-arch"|data-chibnote=|class="ch-ib-pv"/, 'no row Archive button or preview line: Archive is in the Alert actions sheet');
  const g = wrapOf(html, 'fa');
  assert.match(g, /data-chnotif-group="notifications"/);
  assert.match(g, /<b class="ch-ib-t">2 alerts from Wizard<\/b><span class="ch-ib-meta"><time>[^<]*<\/time><span class="ch-ib-mk ch-sm" data-mark="new"><i class="ch-chan-dot ch-sm-dot new"/, 'folded: the title holds the count and the source (issue 2214), then the unread dot');
  assert.match(wrapOf(html, 'p1'), /<span class="ch-ib-av ch-ib-subj" data-tint="\d" aria-hidden="true" data-chat-avatar><svg class="ch-ti-ic ch-wos-ic" data-icon="calendar"/, 'an app\'s alert: an outline for the app, not its sigil (wizard-ux issue 2835)');
  const s = wrapOf(html, 's1');
  assert.match(s, /ch-al-wrap later/, 'snoozed');
  assert.match(s, /class="ch-row ch-ib-row ch-notif-row" data-chnotif="s1"/, 'snoozed: a read row (no unread, no needs)');
  assert.match(s, /data-icon="bell"/, 'snoozed keeps the bell (in its tinted circle, issue 2324)');
  assert.doesNotMatch(s, /ch-chan-dot/, 'snoozed: no dot');
});

test('Inbox rows: no row Archive button to tap (issue 2225; the Alert actions sheet archives the alert or its folded row)', () => {
  const { api, acts } = inbox('');
  const tap = v => ({ target: { closest: sel => sel === '[data-chibnote]' ? { dataset: { chibnote: v } } : null } });
  assert.equal(api.inboxRowsClick(tap('n1'), { id: 'w' }), false);
  assert.deepEqual(JSON.parse(JSON.stringify(acts)), []);
});

test('classic list, no switch: a chat row with the bell + source in its line', () => {
  const on = notes('').n;
  const a = on.noteRow(ALERT);
  assert.match(a, /^<div class="ch-row-wrap ch-al-wrap" data-morph-key="notif:n1"><button type="button" class="ch-row ch-notif-row ch-al-row unread" data-chnotif="n1"/);
  assert.doesNotMatch(a, /ch-notif-wrap|ch-notif-from|ch-notif-ic/);
  assert.match(a, /<span class="emo sti ch-al-ic" aria-hidden="true"><svg class="bell"><\/svg><\/span>/, 'the bell in the status tile every chat row has');
  assert.match(a, /<span class="tp"><b>System alert<\/b><time>5m<\/time><\/span><span class="ch-chan-line ch-al-from"><span class="ch-al-mk"[^]*?<\/span>Wizard<\/span><span class="pv"><span class="ch-chan-tag ch-al-from"><span class="ch-al-mk"[^]*?<\/span>Wizard<\/span> · The nightly backup did not finish\.<\/span>/, 'the source where a thread names its channel (phone line, desktop preview)');
  assert.match(on.noteRow(GROUP), /<b>2 alerts from Wizard<\/b>/, 'folded: the title holds the count and the source (issue 2214)');
  assert.match(a, /<span class="ch-act-ind"><i class="ch-chan-dot" role="img" aria-label="Needs you"><\/i><\/span><\/button><\/div>$/, 'needs-you dot where a thread has its dot');
  assert.match(on.noteRow(GROUP), /<i class="ch-chan-dot new" role="img" aria-label="Unread">/, 'unread dot');
  assert.match(on.noteRow(SNOOZED), /<span class="ch-act-ind" aria-hidden="true"><\/span><\/button>/, 'snoozed: the empty dot slot, like a read thread');
  assert.match(on.noteRow(SNOOZED), /ch-al-wrap later[^]*ch-al-row deferred/, 'snoozed reads as a read (deferred) row');
  assert.doesNotMatch(on.noteRow(SNOOZED) + on.noteRow(GROUP), /ch-notif-wrap|ch-notif-from|ch-notif-ic|ch-notif-n\b|Snoozed:/, 'no amber card parts on any alert row');
});
