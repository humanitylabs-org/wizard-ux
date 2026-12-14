// Cool glowing tag icons in AI chats (humanitylabs-org/wizard-ux#2852, on for everyone since Oscar's yes on Robert's
// behalf, 14 Dec 2026; the switch wizard/cool-chat-icons is gone).
// Runs the real chats-inboxrows.js part (Inbox rows, a tag's list, alerts, waiting tasks; Sent's thread rows are the same
// ibThreadRow): a tag draws the symbol that stands for it (its emoji from the wider set, else its words through the
// shell's keyword list) instead of the generic folder, the folder stays the fallback, and nothing else about a row
// changes (its tint slot, its classes, its words, its marks). The look (cool tints, dark discs, glow, Inbox count
// baseline) is in core/chats-cool-icons.css, measured in a real browser by tests/qa-cool-chat-icons.cjs.
// Run: node --test tests/cool-chat-icons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const NOW = Date.now(), iso = t => new Date(t).toISOString();
const row = (id, title, extra = {}) => ({ id, title, status: 'completed', at: NOW - 60e3, updatedAt: iso(NOW - 60e3), lastAssistantAt: iso(NOW - 60e3), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// Synthetic tags only (no owner's real tag names).
const TAGS = { night: '🌙 Night owl', moon2: '🌛 Quiet hours', home: '🏡 Homestead', house: '🏠 House', idea: '🦄 Ideas', octo: '🐙 Octopus', d1: '📅 Daily', d2: '📅 Daily',
  alerts: '⚠️ Alerts', bare: 'Home', plain: 'Zorblax', sleep: '🫧 Sleep log', tone: '👶🏽 Little one' };
const ROWS = () => [row('night', 'Late thoughts'), row('moon2', 'Wind down'), row('home', 'Fix the gate'), row('house', 'Rent'), row('idea', 'Unicorn ideas'), row('octo', 'Octopus plans'),
  row('d1', 'Morning sweep'), row('d2', 'Evening sweep'), row('alerts', 'Disk almost full'), row('bare', 'Boiler'), row('plain', 'Zorblax notes'), row('sleep', 'Slept 7h'), row('tone', 'Nap times'),
  row('lunch', 'Random question about lunch'), row('wiz', 'WizardOS desktop skins'), row('lead', '🌙 Moonlight plans')];
const NOTES = [{ id: 'n1', title: 'App updates need a look', message: 'Two apps', time: NOW / 1000 - 60, priority: 3 },
  { id: 'n2', title: 'Calendar sync failed', message: 'Retry', time: NOW / 1000 - 90, priority: 3, app: 'wizard-calendar', appName: 'Calendar' }];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

function part() {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: 'wizard/other' } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  ctx.WosTopicEmoji = { get: (key, text, fallback = '💬') => fallback };
  const listeners = {};
  ctx.addEventListener = (t, fn) => { (listeners[t] ||= []).push(fn); };
  const chats = read('web/core/chats.js');
  vm.runInContext(chats.slice(0, chats.indexOf('window.WizCore.chats = function')), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const repaints = [];
  const LIVE = { quietReply: () => false, cardAt: s => iso(s.at), workGroups: groups, chanDaily: { state: () => null }, sentLog: { state: () => ({ ok: true, rows: [] }) }, agentInbox: { needs: () => [] } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: () => false,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => 'ago', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ctx.WizCore.channelFace(n),
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: { archived: true } }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => ({ querySelector: () => ({}) }), esc,
    inChannel: (feed, s) => TAGS[s.id] === feed.name, isWorking: () => false, LIVE, noteAt: n => n.time * 1000, notePlain: s => String(s || ''),
    noteSrcName: it => it.app ? (it.appName || it.app) : it.from ? (it.fromName || it.from) : 'Archimedes',
    renderChatList: w => repaints.push(w), rowAgent: s => s.agent || 'hermes',
    spacesOf: id => TAGS[id] ? [{ name: TAGS[id] }] : [], threadAct: () => {}, toast: () => {}, W: { w: { id: 'w' } }, winAgent: () => '',
  });
  return { api, ctx, listeners, repaints };
}
const wraps = html => Object.fromEntries([...html.matchAll(/<div class="(ch-row-wrap ch-ib-wrap[^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)]
  .map(m => [(/data-ch(?:open|runopen|notif)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));
const draw = (p, rows = ROWS()) => wraps(p.api.inboxRowsBody({ id: 'w' }, rows, { awake: NOTES, later: [] }));
const iconOf = body => (/<span class="ch-ib-av[^"]*"[^>]*>[\s\S]*?data-icon="([^"]+)"/.exec(body) || [])[1];

test('a tag shows the symbol for it, from its emoji or its words; the folder only when nothing fits', () => {
  const r = draw(part());
  const want = { night: 'moon', moon2: 'moon', home: 'house', house: 'house', idea: 'lightbulb', octo: 'folder', d1: 'calendar', alerts: 'triangle-alert', bare: 'house', sleep: 'moon', tone: 'baby' };
  for (const [id, icon] of Object.entries(want)) assert.equal(iconOf(r[id].body), icon, `${id} (${TAGS[id]})`);
  assert.match(r.home.body, /data-tag-icon="house"/, 'the tag circle names its symbol');
  assert.match(r.bare.cls, /\bch-ti ch-ti-\d\b/, 'a tag with no emoji whose word names a symbol is a tinted tag row too');
  assert.doesNotMatch(r.plain.cls, /\bch-ti\b/, 'a tag with no emoji and no matching word keeps today\'s row');
  // Subject discs (untagged rows): the wider set too, still the wand when nothing matches.
  assert.equal(iconOf(r.lead.body), 'moon', 'a title emoji the wider set knows: its symbol');
  assert.equal(iconOf(r.lunch.body), 'wand'); assert.equal(iconOf(r.wiz.body), 'wizard-hat');
  assert.equal(iconOf(r.n1.body), 'bell'); assert.equal(iconOf(r.n2.body), 'calendar');
});

test('every symbol of the wider set is a 1.6 outline with nothing filled; nothing in the set is stored or renamed', () => {
  const T = part().ctx.WizCore.tagIcons;
  assert.ok(T.coolEmoji.length >= 150, 'a wide emoji set');
  for (const e of [...T.coolEmoji, ...T.emoji]) {
    const n = T.cool(e), svg = T.draw(n);
    assert.ok(n && n !== 'folder', `${e} has a symbol`);
    assert.match(svg, /fill="none" stroke="currentColor" stroke-width="1.6"/, e);
    assert.doesNotMatch(svg, /fill="(?!none)/, `${e}: nothing filled`);
    assert.match(svg, /<(path|circle|rect|line|polyline)\b/, `${e}: drawn`);
  }
  assert.equal(T.cool(''), '', 'no emoji, no words: no symbol (the caller keeps its own)');
  assert.equal(T.cool('🐙'), 'folder'); assert.equal(T.cool('🐙', 'Holiday plans'), 'plane', 'words through the shell keyword list');
  assert.equal(T.cool('🐙', 'homework'), 'book-open', 'whole words first (homework is study, not home)');
  // The old muted-neon set still draws (issue 2835; icon() is unaffected by the cool path).
  for (const e of T.emoji) assert.equal(T.icon(e), T.draw(T.wosName(e)), e);
});

test('agent parity: routed rows (host-profile, container, restricted) draw the same symbols as the main agent', () => {
  const p = part(), main = draw(p);
  for (const agent of ['host-profile', 'container', 'restricted']) {
    const routed = draw(p, ROWS().map(s => ({ ...s, agent })));
    for (const id of Object.keys(main)) assert.equal(iconOf(routed[id].body), iconOf(main[id].body), `${agent} ${id}`);
  }
});
