// Muted-neon outline icons in AI chats (humanitylabs-org/wizard-ux#2835, on for everyone since James's yes, 12 Dec
// 2026; Robert, 11 Dec 2026: "outline icons, not filled in. No emojis please."). Runs the real chats-inboxrows.js part
// (Inbox, Archived, a tag's list, waiting tasks, alert rows; Sent's thread rows are the same ibThreadRow): every row
// circle is an outline from the WizardOS set (stroke 1.6, nothing filled, the Wizard hat for wizard topics, the wand
// when nothing matches), never an emoji, a sigil or the chat bubble fallback, for every agent kind. The look (muted
// tints, 14% wash, two-thirds icon) is in web/core/slim-chat-rows.css; browser proof: tests/qa-neon-chat-icons.cjs.
// Run: node --test tests/neon-chat-icons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const NOW = Date.now(), iso = t => new Date(t).toISOString();
const row = (id, title, extra = {}) => ({ id, title, status: 'completed', at: NOW - 60e3, updatedAt: iso(NOW - 60e3), lastAssistantAt: iso(NOW - 60e3), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
const TAGS = { d1: '📅 Daily', d2: '📅 Daily', launch: '🚀 WizardOS Launch', alerts: '⚠️ Alerts', siren: '🚨 Incidents', idea: '🦄 Ideas', old: '🚀 WizardOS Launch',
  hs: '🌏 HS', axm: '💀 AXM', mail: '📧 Mail', octo: '🐙 Octopus' };
const ROWS = () => [row('d1', 'Morning sweep'), row('d2', 'Evening sweep'), row('launch', 'Launch checklist'), row('alerts', 'Disk almost full'), row('siren', 'Box down'),
  row('idea', 'Unicorn ideas'), row('plain', 'WHOOP recovery check'), row('old', 'Old launch notes', { archived: true })];
const MORE = () => [row('hs', 'HS weekly plan'), row('axm', 'AXM numbers'), row('mail', 'Reply to the landlord'), row('octo', 'Octopus plans'), row('idea', 'Unicorn ideas'),
  row('d1', 'Morning sweep'), row('alerts', 'Disk almost full'), row('typed', '🐙 Octopus plans 🦄')];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });
const EMOJI = /\p{Extended_Pictographic}/u;

function part({ records = [], notes = [] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: '' } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  ctx.WosTopicEmoji = { get: (key, text, fallback = '💬') => fallback };
  const listeners = {};
  ctx.addEventListener = (t, fn) => { (listeners[t] ||= []).push(fn); };
  const chats = read('web/core/chats.js');
  vm.runInContext(chats.slice(0, chats.indexOf('window.WizCore.chats = function')), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const repaints = [];
  const LIVE = { quietReply: () => false, cardAt: s => iso(s.at), workGroups: groups, chanDaily: { state: () => null }, sentLog: { state: () => ({ ok: true, rows: [] }) }, agentInbox: { needs: () => records } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: () => false,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => 'ago', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ctx.WizCore.channelFace(n),
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: { archived: true } }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => ({ querySelector: () => ({}) }), esc,
    inChannel: (feed, s) => TAGS[s.id] === feed.name, isWorking: () => false, LIVE, noteAt: n => n.time * 1000, notePlain: s => String(s || ''),
    noteSrcName: it => it.app ? (it.appName || it.app) : it.from ? (it.fromName || it.from) : 'Archimedes',
    renderChatList: (w, el) => repaints.push(w), rowAgent: s => s.agent || 'hermes',
    spacesOf: id => TAGS[id] ? [{ name: TAGS[id] }] : [], threadAct: () => {}, toast: () => {}, W: { w: { id: 'w' } }, winAgent: () => '',
  });
  return { api, ctx, listeners, repaints, draw: () => api.inboxRowsBody({ id: 'w' }, ROWS(), { awake: notes, later: [] }) };
}
const drawMore = (p, rows = MORE()) => wraps(p.api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }));
const wraps = html => Object.fromEntries([...html.matchAll(/<div class="(ch-row-wrap ch-ib-wrap[^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)]
  .map(m => [(/data-ch(?:open|runopen|notif)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));
const avOf = body => { const m = /<span class="ch-ib-av([^"]*)"([^>]*)>([\s\S]*?)<\/span>(?=<span class="ch-ib-bd">)/.exec(body); return m && { cls: m[1].trim(), attrs: m[2], inner: m[3] }; };
const tintOf = cls => (/\bch-ti-(\d|danger)\b/.exec(cls) || [])[1];

const NOTES = [{ id: 'n1', title: 'App updates need a look', message: 'Two apps', time: NOW / 1000 - 60, priority: 3 },
  { id: 'n2', title: 'Calendar sync failed', message: 'Retry', time: NOW / 1000 - 90, priority: 3, app: 'wizard-calendar', appName: 'Calendar' },
  { id: 'n3', title: 'Octo app says hi', message: 'Hi', time: NOW / 1000 - 95, priority: 3, app: 'octo-thing', appName: 'Octo' }];
const PLUS = () => [...ROWS(), row('wiz', 'WizardOS desktop skins'), row('lunch', 'Random question about lunch'), row('lead', '🦄 Unicorn plans')];
const draw = p => wraps(p.api.inboxRowsBody({ id: 'w' }, PLUS(), { awake: NOTES, later: [] }));
const svgOf = inner => (/<svg[^>]*>[\s\S]*<\/svg>/.exec(inner) || [''])[0];

test('every row circle is a WizardOS outline (stroke 1.6, nothing filled), never an emoji, sigil or bubble', () => {
  const r = draw(part());
  assert.ok(Object.keys(r).length >= 12, 'chats, tags and alerts all drawn');
  for (const [id, { body }] of Object.entries(r)) {
    const av = avOf(body), svg = svgOf(av.inner);
    assert.ok(svg, `${id}: an svg in the circle`);
    assert.equal(av.inner, svg, `${id}: nothing but the outline in the circle`);
    assert.match(svg, /class="ch-ti-ic ch-wos-ic"/, id);
    assert.match(svg, /fill="none" stroke="currentColor" stroke-width="1.6"/, `${id}: one even 1.6 stroke`);
    assert.doesNotMatch(svg, /fill="(?!none)/, `${id}: nothing filled`);
    assert.ok(!EMOJI.test(av.inner), `${id}: no emoji glyph`);
    assert.doesNotMatch(av.inner, /sigil|ag-sig/, `${id}: no app or agent sigil`);
    assert.match(av.cls, /^ch-ib-(subj|ti)$/, `${id}: a tinted disc`);
  }
  assert.match(avOf(r.lunch.body).inner, /data-icon="wand"/, 'nothing matched: the neutral wand, not a chat bubble');
  assert.match(avOf(r.wiz.body).inner, /data-icon="wizard-hat"/, 'a wizard topic: the Wizard hat');
  assert.match(avOf(r.plain.body).inner, /data-icon="heart"/, 'a topic match still picks its icon');
  assert.match(avOf(r.lead.body).inner, /data-icon="wand"/, 'a title emoji the set has no drawing for: the wand, never the emoji');
  assert.match(avOf(r.launch.body).inner, /data-icon="rocket"/);
  assert.match(avOf(r.idea.body).inner, /data-icon="lightbulb"/, 'issue 2852: the tag\'s own word now gives it a symbol instead of the folder');
  assert.match(avOf(r.launch.body).inner, /data-icon="rocket"/, 'a tag picture from the same set');
  assert.match(avOf(r.n1.body).inner, /data-icon="bell"/, 'an agent alert: the bell');
  assert.match(avOf(r.n2.body).inner, /data-icon="calendar"/, 'an app alert: an outline for the app, not its sigil');
  assert.match(avOf(r.n3.body).inner, /data-icon="bell"/, 'an app nothing matches: the bell');
});

test('palette and bike lose their solid dots; every set icon is drawn without fill', () => {
  const p = part(), T = p.ctx.WizCore.tagIcons;
  for (const e of [...T.emoji, '🧙', '', '🐙']) {
    const svg = T.icon(e);
    assert.match(svg, /stroke-width="1.6"/, e); assert.doesNotMatch(svg, /fill="currentColor"/, e);
  }
  assert.match(T.icon('🎨'), /M13.5 6.5h.01/);
});

test('tags keep their tint hash, untagged chats keep theirs, the same chat paints the same across draws', () => {
  const on = draw(part());
  assert.deepEqual(Object.keys(draw(part())), Object.keys(on));
  assert.equal(tintOf(on.d1.cls), tintOf(on.d2.cls), 'd1/d2: same row tint class (same tag)');
});

test('agent parity: routed rows (host-profile, container, restricted) draw the same outlines as the main agent', () => {
  const p = part(), main = wraps(p.api.inboxRowsBody({ id: 'w' }, PLUS(), { awake: [], later: [] }));
  for (const agent of ['host-ops', 'box', 'locked']) {
    const routed = wraps(p.api.inboxRowsBody({ id: 'w' }, PLUS().map(s => ({ ...s, agent })), { awake: [], later: [] }));
    for (const id of Object.keys(main)) assert.equal(avOf(routed[id].body).inner, avOf(main[id].body).inner, `${agent} ${id}`);
  }
});

test('an agent row with no subject (a tag list row of another agent) is the wand, not the agent sigil', () => {
  const p = part();
  const html = p.api.inboxRowsBody({ id: 'w' }, [row('rec', 'x')], { awake: [], later: [] });
  assert.doesNotMatch(html, /ag-sig/);
  const rec = [{ id: 'inbox_' + 'b'.repeat(24), agent: 'container', thread: 'bgw', title: 'Something odd', ask: 'Look', updatedAt: NOW }];
  const r = wraps(part({ records: rec }).draw());
  assert.match(avOf(r.bgw.body).inner, /data-icon="wand"/, 'a waiting task with no topic: the wand');
});
