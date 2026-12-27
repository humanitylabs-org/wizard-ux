// Working chats at the bottom of Inbox (humanitylabs-org/wizard-ux#2799, switch wizard/working-in-inbox, off by default).
// Runs the real list model, the real Inbox rows part (core/chats-inboxrows.js) and the real Sent part
// (core/chats-sent.js) over one fake box, on the phone and the desktop's AI apps pane. Off: Inbox is byte-identical to
// origin's code (Working only in Sent). On: Inbox ends with a "Working N" section of exactly Sent's working rows (the arc
// marks, Sent's row keys) of the chats this Inbox lists, after its items and before the Snoozed fold; Inbox's own rows
// and Sent are unchanged; a
// chat that finishes leaves it and comes up into Inbox. A routed agent's list (host-profile, container, restricted:
// no Sent, its own Working on top) is untouched, so nothing is listed twice there.
// Browser proof: tests/qa-working-in-inbox.cjs. Run: node --test tests/working-in-inbox.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/working-in-inbox';
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sid = c => 'sent_' + c.repeat(24);
const ask = a => ({ state: 'needs_you', ask: a });
// run*: running chats he sent into; agentRun: a run the agent started (no Sent row); d*: finished ones.
const sessions = () => [
  { id: 'run', status: 'running', at: NOW - 0.05 * H },
  { id: 'runNeeds', status: 'running', at: NOW - 0.1 * H, attention: ask('Which date?'), lastAssistantAt: iso(NOW - 0.1 * H), fresh: true },
  { id: 'agentRun', status: 'running', at: NOW - 0.15 * H },
  { id: 'dNew', status: 'completed', at: NOW - 1 * H, fresh: true },
  { id: 'dNeeds', status: 'completed', at: NOW - 2 * H, attention: ask('Window or aisle?') },
  { id: 'dRead', status: 'completed', at: NOW - 3 * H },
].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
const SENT_IDS = ['run', 'runNeeds', 'dNew', 'dNeeds', 'dRead'];
const sentRows = rows => SENT_IDS.filter(t => rows.some(s => s.id === t)).map((t, i) => ({ id: sid('0123456789'[i]), at: rows.find(s => s.id === t).at, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: rows.find(s => s.id === t).status === 'running' ? 'running' : 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
const working = s => s.status === 'running';
const groups = rows => ({ working: rows.filter(working), ready: rows.filter(s => !working(s) && !s.archived && !s.deferred), deferred: [], archive: rows.filter(s => s.archived) });
const mainSrc = p => { try { return execFileSync('git', ['show', 'origin/main:' + p], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; } };

function box({ shell = 'phone', layout = '', on = false, src = read, secOpen = {}, rows = sessions() } = {}) {
  const st = { ok: true, gone: false, rows: sentRows(rows), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}), tweaks: on ? 'miguel/send-and-go ' + SWITCH : 'miguel/send-and-go' } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => !working(s)).map(s => s.id)) };
  vm.runInContext(src('web/core/chats-inboxrows.js'), ctx);
  vm.runInContext(src('web/core/chats-sent.js'), ctx);
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false, ...secOpen }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, winAgent = w => agentOf[w?.id] || '';
  const needs = s => !working(s) && s.attention?.state === 'needs_you', unread = s => !working(s) && !!s.fresh;
  let sent;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: working, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    sentTabsOn: w => sent.sentTabsOn(w), sentWorkRows: (...a) => sent.sentWorkRows?.(...a), spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent,
  });
  sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: s => s.at,
    chanAgentsList: () => [], ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent });
  const inboxHtml = (w = W.main, list = rows) => ib.inboxRowsBody(w, list, { awake: [], later: [] });
  const sentHtml = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return h; };
  return { rows, W, inboxHtml, sentHtml };
}
// Each drawn row: its section and its markup (in list order).
function parse(html) {
  const out = [];
  for (const sec of html.matchAll(/<section class="[^"]*" data-sec="(\w+)">([\s\S]*?)<\/section>/g))
    for (const r of sec[2].split('<div class="ch-row-wrap').slice(1)) { const id = /data-chopen="([^"]+)"/.exec(r)?.[1]; if (id) out.push({ id, sec: sec[1], html: '<div class="ch-row-wrap' + r }); }
  return out;
}
const ids = (list, sec) => list.filter(r => !sec || r.sec === sec).map(r => r.id);
const SHELLS = [{ shell: 'phone' }, { shell: 'desktop', layout: 'ai-apps' }];

test('off: Inbox is unchanged (byte-identical to origin/main\'s parts), Working only in Sent', t => {
  // the switch: a plain Chats tweak, off by default, linked to its issue
  const catalog = JSON.parse(read('web/tweaks/catalog.json')), m = JSON.parse(read('web/tweaks/wizard/working-in-inbox/manifest.json'));
  assert.ok(catalog.tweaks.includes(SWITCH)); assert.ok(!catalog.defaults.includes(SWITCH));
  assert.equal(m.id, SWITCH); assert.equal(m.area, 'chats'); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2799']);
  for (const sh of SHELLS) {
    const off = box(sh).inboxHtml();
    assert.doesNotMatch(off, /inboxWorking/, 'no Working section');
    assert.deepEqual(ids(parse(off)), ['dNew', 'dNeeds', 'dRead'], 'Inbox lists only finished chats');
    const main = mainSrc('web/core/chats-inboxrows.js'), mainSent = mainSrc('web/core/chats-sent.js');
    if (!main || !mainSent) { t.diagnostic('origin/main not fetched: byte compare skipped'); continue; }
    if (main === read('web/core/chats-inboxrows.js')) { t.diagnostic('already on main'); continue; }
    const base = box({ ...sh, src: p => p.endsWith('chats-inboxrows.js') ? main : mainSent }).inboxHtml();
    // Icon rendering is now always the WizardOS outline set (wizard-ux issue 2835, on for everyone), independent of
    // this switch: strip svg icon markup before the structural byte compare. Clearer unread rows and a waiting mark
    // (wizard-ux#3278, on for everyone, unconditional) also draw independently of this switch: strip its additions
    // (the ch-ib-cu / ch-ib-cr look class, the old green/new dot) too.
    const stripIcons = html => html.replace(/<svg[^>]*>[\s\S]*?<\/svg>/g, '<svg/>');
    const stripMarks = html => html.replace(/<span class="ch-ib-mk ch-sm" data-mark="new">[\s\S]*?<\/span>/g, '').replace(/ ch-ib-c[ur]/g, '')
      // A working chat never carries a second (needs) mark inside its arc any more (wizard-ux#3278, on for
      // everyone): normalize the merged working-needs mark and its row class so this compare, which is about the
      // working-in-inbox switch, is not tripped by the unrelated always-on clear-marks change.
      .replace(/data-mark="working-needs"/g, 'data-mark="working"').replace(/aria-label="Working · needs you"/g, 'aria-label="Working"')
      .replace(/(needs|unread) ch-ib-u/g, 'X ch-ib-u');
    const strip = html => stripMarks(stripIcons(html));
    assert.equal(strip(off), strip(base), `${sh.shell}: off draws exactly what main draws`);
    // and the switch has no effect on main's code (it never read it), or, once main has the switch, it draws there
    // what it draws here
    const onMain = box({ ...sh, on: true, src: p => p.endsWith('chats-inboxrows.js') ? main : mainSent }).inboxHtml();
    assert.equal(strip(onMain), strip(main.includes('function workTail(') ? box({ ...sh, on: true }).inboxHtml() : base));
  }
});

test('on: Inbox ends with Working N, Sent\'s own working rows, after Inbox\'s items; Inbox rows and Sent unchanged', () => {
  for (const sh of SHELLS) {
    const off = box(sh), on = box({ ...sh, on: true });
    const html = on.inboxHtml(), list = parse(html);
    assert.deepEqual(ids(list), ['dNew', 'dNeeds', 'dRead', 'run', 'runNeeds', 'agentRun'], `${sh.shell}: Inbox first, Working at the bottom`);
    assert.deepEqual(ids(list, 'inboxWorking'), ['run', 'runNeeds', 'agentRun'], 'the running chats, his and the agent\'s own');
    assert.match(html, /data-sectoggle="inboxWorking" aria-expanded="true"><span>Working<\/span><small>3<\/small>/, 'a Working heading with its count, open');
    assert.ok(html.indexOf('data-sec="inboxWorking"') > html.lastIndexOf('data-chopen="dRead"'), 'after the last Inbox row');
    // the same rows as Sent's Working (marks, keys), not a new kind of row
    const sentRows = parse(on.sentHtml()).filter(r => ['run', 'runNeeds', 'agentRun'].includes(r.id));
    assert.deepEqual(list.filter(r => r.sec === 'inboxWorking').map(r => r.html), sentRows.map(r => r.html), 'identical to Sent\'s working rows');
    assert.match(list.find(r => r.id === 'run').html, /data-mark="working"/); assert.match(list.find(r => r.id === 'runNeeds').html, /data-mark="working"/, 'never a second dot inside the arc (wizard-ux#3278)');
    // Inbox's own part and Sent are what they are with the switch off
    const offHtml = off.inboxHtml();
    assert.equal(html.slice(0, html.indexOf('<section class="ch-sec ch-act ch-ib ch-sr ch-st ch-ib-work')), offHtml, 'Inbox\'s items unchanged');
    assert.equal(on.sentHtml(), off.sentHtml(), 'Sent unchanged');
  }
});

test('on: a chat that finishes leaves Working and comes up into Inbox', () => {
  const rows = sessions(), f = box({ on: true, rows });
  assert.ok(ids(parse(f.inboxHtml()), 'inboxWorking').includes('runNeeds'));
  Object.assign(rows.find(s => s.id === 'runNeeds'), { status: 'completed' });
  const list = parse(f.inboxHtml());
  assert.deepEqual(ids(list, 'inboxWorking'), ['run', 'agentRun']);
  assert.ok(list.some(r => r.id === 'runNeeds' && r.sec !== 'inboxWorking'), 'now an Inbox row');
  for (const s of rows) s.status = 'completed';
  assert.doesNotMatch(f.inboxHtml(), /inboxWorking/, 'nothing running: no section');
});

test('on: a scoped Inbox (Focus, Space, agent, search) lists only its own running chats in Working', () => {
  const f = box({ on: true });
  // the list painter hands Inbox only the rows its Focus / Space / search keeps: here every chat but `run` and `agentRun`
  const scoped = f.rows.filter(s => s.id !== 'run' && s.id !== 'agentRun');
  assert.deepEqual(ids(parse(f.inboxHtml(f.W.main, scoped)), 'inboxWorking'), ['runNeeds']);
  assert.doesNotMatch(f.inboxHtml(f.W.main, scoped.filter(s => !working(s))), /inboxWorking/, 'no running chat in scope: no section');
});

test('on: the section folds (its own saved key) and shows under an empty Inbox', () => {
  const folded = box({ on: true, secOpen: { inboxWorking: false } }).inboxHtml();
  assert.match(folded, /data-sectoggle="inboxWorking" aria-expanded="false"><span>Working<\/span><small>3<\/small>/);
  assert.deepEqual(ids(parse(folded), 'inboxWorking'), [], 'folded: heading only');
  const rows = sessions().filter(s => working(s));
  const html = box({ on: true, rows }).inboxHtml();
  assert.match(html, /Nothing needs you/, 'Inbox still says nothing needs him');
  assert.deepEqual(ids(parse(html), 'inboxWorking'), ['run', 'runNeeds', 'agentRun']);
});

test('a routed agent\'s list (host-profile, container, restricted) is untouched: its Working stays on top, nothing twice', () => {
  for (const sh of SHELLS) for (const w of ['host-ops', 'box', 'locked']) {
    const off = box(sh), on = box({ ...sh, on: true });
    const html = on.inboxHtml(on.W[w]);
    assert.equal(html, off.inboxHtml(off.W[w]), `${sh.shell} ${w}: same as off`);
    assert.doesNotMatch(html, /inboxWorking/);
    const list = parse(html);
    assert.deepEqual(ids(list, 'working'), ['run', 'runNeeds', 'agentRun'], `${w}: its own Working`);
    assert.equal(new Set(ids(list)).size, ids(list).length, 'each chat once');
  }
});
