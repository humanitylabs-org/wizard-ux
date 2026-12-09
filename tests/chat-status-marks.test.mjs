// Clear status marks in Chats (wizard-ux issue 2354; on for everyone since James's yes, 9 Dec 2026, the switch
// wizard/status-marks is gone). Runs the real list model, the real Inbox rows part (core/chats-inboxrows.js) and the
// real Sent part (core/chats-sent.js) over one fake box on the phone (the AI chats pill bar: Working in Sent): every
// row shows at most one mark. Inbox: amber (needs him), green (finished unread) or none, never the spinner. Sent: the
// open arc (working), the arc with amber inside (working, needs him), the arc with green inside (working, a result
// to read), green, amber, none; amber wins. Bold title = unread. A routed agent's list (host-profile, container,
// restricted: its own Inbox › Working, no Sent) never shows the arc either. core/status-marks.css draws the arc as
// specified (12 px, 1.67 px round stroke, 288 degrees). Browser proof: tests/qa-chat-status-marks.cjs.
// Run: node --test tests/chat-status-marks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sid = c => 'sent_' + c.repeat(24);
const ask = a => ({ state: 'needs_you', ask: a });
// run*: running chats he sent into; d*: finished ones he sent into; ib*: finished ones only Inbox lists.
const sessions = () => [
  { id: 'run', status: 'running', at: NOW - 0.05 * H },
  { id: 'runNeeds', status: 'running', at: NOW - 0.1 * H, attention: ask('Which date?'), lastAssistantAt: iso(NOW - 0.1 * H), fresh: true },
  { id: 'runNew', status: 'running', at: NOW - 0.2 * H, lastAssistantAt: iso(NOW - 0.2 * H), fresh: true },
  { id: 'runBoth', status: 'running', at: NOW - 0.3 * H, attention: ask('Indoor?'), lastAssistantAt: iso(NOW - 0.3 * H), fresh: true },
  // he answered the ask after it came: the run works on his answer, so no amber
  { id: 'runAnswered', status: 'running', at: NOW - 0.35 * H, attention: ask('Indoor?'), lastAssistantAt: iso(NOW - 0.4 * H), lastUserAt: iso(NOW - 0.35 * H) },
  { id: 'dNew', status: 'completed', at: NOW - 1 * H, fresh: true },
  { id: 'dNeeds', status: 'completed', at: NOW - 2 * H, attention: ask('Window or aisle?') },
  { id: 'dRead', status: 'completed', at: NOW - 3 * H },
  { id: 'ibBoth', status: 'completed', at: NOW - 4 * H, attention: ask('9 or 14?'), fresh: true },
].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
const SENT_IDS = ['run', 'runNeeds', 'runNew', 'runBoth', 'runAnswered', 'dNew', 'dNeeds', 'dRead'];
const sentRows = rows => SENT_IDS.map((t, i) => ({ id: sid('0123456789'[i]), at: rows.find(s => s.id === t).at, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: rows.find(s => s.id === t).status === 'running' ? 'running' : 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
const working = s => s.status === 'running';
const groups = rows => ({ working: rows.filter(working), ready: rows.filter(s => !working(s) && !s.archived && !s.deferred), deferred: [], archive: rows.filter(s => s.archived) });

function box({ shell = 'phone', layout = '' } = {}) {
  const rows = sessions(), st = { ok: true, gone: false, rows: sentRows(rows), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}) } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => !working(s)).map(s => s.id)) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { readyOrder: 'newest', secOpen: {}, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, winAgent = w => agentOf[w?.id] || '';
  // The shell's own rules (core/chats-daily.js, core/chats-done.js): needs and unread leave a running chat out.
  const needs = s => !working(s) && s.attention?.state === 'needs_you', unread = s => !working(s) && !!s.fresh;
  let sent;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: working, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    sentTabsOn: w => sent.sentTabsOn(w), spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent,
  });
  sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: s => s.at,
    chanAgentsList: () => [], ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent });
  // Each drawn row: its section, its mark (data-mark), its classes, its markup.
  const parse = html => {
    const out = {};
    for (const sec of html.matchAll(/<section class="[^"]*" data-sec="(\w+)">([\s\S]*?)<\/section>/g)) {
      for (const r of sec[2].split('<div class="ch-row-wrap').slice(1)) {
        const id = /data-chopen="([^"]+)"/.exec(r)?.[1]; if (!id) continue;
        const dm = /class="ch-ib-mk[^"]*" data-mark="([^"]+)"/.exec(r)?.[1];
        out[id] = { sec: sec[1], mark: dm ?? '', cls: /class="ch-row ch-ib-row([^"]*)"/.exec(r)?.[1] || '', html: r };
      }
    }
    return out;
  };
  const inbox = (w = W.main) => parse(ib.inboxRowsBody(w, rows, { awake: [], later: [] }));
  const sentList = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return parse(h); };
  return { rows, inbox, sentList, W, ib };
}

const marks = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.mark]));

test('Sent: the six states, one mark each, amber wins, Working / Done kept', () => {
  const s = box().sentList();
  assert.deepEqual(marks(s), { run: 'working', runNeeds: 'working-needs', runNew: 'working-new', runBoth: 'working-needs', runAnswered: 'working' });
  for (const id of ['run', 'runNeeds', 'runNew', 'runBoth', 'runAnswered']) assert.equal(s[id].sec, 'sentAll', id);
  for (const [id, r] of Object.entries(s)) {
    assert.ok((r.html.match(/class="ch-ib-mk/g) || []).length <= 1, id + ': one mark');
    assert.doesNotMatch(r.html, /ch-spin/, id + ': never the old closed ring');
    const arc = (r.html.match(/<svg class="ch-sm-arc"/g) || []).length, inner = (r.html.match(/class="ch-sm-in /g) || []).length, dots = (r.html.match(/ch-chan-dot/g) || []).length;
    assert.equal(arc, r.mark.startsWith('working') ? 1 : 0, id + ': the arc only while working');
    assert.equal(inner, r.mark === 'working-needs' || r.mark === 'working-new' ? 1 : 0, id + ': a dot inside only for the two variants');
    assert.equal(dots, r.mark === 'needs' || r.mark === 'new' ? 1 : 0, id + ': no second dot');
  }
  assert.match(s.runNeeds.html, /class="ch-sm-in ch-sm-needs"/); assert.match(s.runBoth.html, /class="ch-sm-in ch-sm-needs"/, 'amber wins over green');
  assert.match(s.runNew.html, /class="ch-sm-in ch-sm-new"/);
  assert.match(s.run.html, /aria-label="Working"/); assert.match(s.runNeeds.html, /aria-label="Working · needs you"/); assert.match(s.runNew.html, /aria-label="Working · a result is ready"/);
  // Bold title = unread: the unread class on the running chat with a result too; a read row is not bold.
  assert.match(s.runNew.cls, /\bunread\b/);
  assert.doesNotMatch(s.run.cls, /\bunread\b|\bneeds\b/);
  assert.match(s.runBoth.cls, /\bneeds\b/);
});

test('Inbox: amber, green or none, never the arc or a spinner; amber wins', () => {
  const i = box().inbox();
  assert.deepEqual(marks(i), { dNew: 'new', dNeeds: 'needs', dRead: '', ibBoth: 'needs' });
  for (const [id, r] of Object.entries(i)) assert.doesNotMatch(r.html, /ch-sm-arc|ch-spin/, id);
  assert.match(i.dNew.cls, /\bunread\b/);
  // A mixed row (needs him and unread) is bold through its needs class (slim-chat-rows.css: .unread and .needs titles are
  // bold), so the amber mark alone wins and the time keeps its quiet colour, as in the approved screens.
  assert.match(i.ibBoth.cls, /\bneeds\b/); assert.match(i.dNeeds.cls, /\bneeds\b/);
});

test('a routed agent\'s Inbox › Working (host-profile, container, restricted) shows no spinner, only amber / green / none', () => {
  for (const shell of [{ shell: 'phone' }, { shell: 'desktop', layout: 'ai-apps' }]) {
    const f = box(shell);
    for (const w of ['host-ops', 'box', 'locked']) {
      const i = f.inbox(f.W[w]);
      assert.equal(i.run.sec, 'working', w + ' keeps its Working section (list rules untouched)');
      assert.deepEqual({ run: i.run.mark, runNeeds: i.runNeeds.mark, runNew: i.runNew.mark, runBoth: i.runBoth.mark, runAnswered: i.runAnswered.mark }, { run: '', runNeeds: 'needs', runNew: 'new', runBoth: 'needs', runAnswered: '' }, w);
      for (const [id, r] of Object.entries(i)) assert.doesNotMatch(r.html, /ch-sm-arc|ch-spin/, `${w} ${id}`);
    }
  }
});

test('the arc markup centres its dot (geometry: tests/qa-chat-status-marks.cjs measures it in Chromium); scoped, no switch left', () => {
  const svg = box().ib.ibMark('working-new');
  assert.match(svg, /viewBox="0 0 12 12"[^>]*><circle class="ch-sm-track" cx="6" cy="6" r="5.165" pathLength="100"\/><circle class="ch-sm-in ch-sm-new" cx="6" cy="6" r="2.25"\/>/, 'the dot centred in the arc');
  const css = read('web/core/status-marks.css');
  for (const line of css.split('\n').filter(l => /\{/.test(l) && !/^\s*(@keyframes|@media|\/\*| \*)/.test(l) && !/^\s*to \{/.test(l))) assert.ok(line.trim().startsWith('html:root'), 'applies for everyone: ' + line);
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!catalog.tweaks.includes('wizard/status-marks'), 'the switch is gone');
});

test('a saved on/off for the removed switch is cleared from this device, other choices kept', async () => {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { 'wizard/status-marks': true, 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  const now = JSON.parse(storage.get('wos.skin-tweaks.v1'));
  assert.equal(Object.hasOwn(now.mix, 'wizard/status-marks'), false); assert.equal(now.mix['miguel/send-and-go'], true, 'other choices kept');
  assert.ok(!active.includes('wizard/status-marks'));
  assert.ok(!window.WosExperience.state.tweaks.some(t => t.id === 'wizard/status-marks'), 'not offered as a switch');
});
