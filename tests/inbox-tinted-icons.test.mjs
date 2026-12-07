// Tinted tag icons in Chats (wizard-ux issue 2324, on for everyone since James's yes, 3 Dec 2026; variant C of Jan's
// board): a tagged row's circle is the tag's line icon in the tag's colour, the sender line that colour. Runs the real
// chats-inboxrows.js part (Inbox, Archived, a tag's list, waiting tasks and alert rows; Sent's thread rows are the same
// ibThreadRow) with no switch, plus the emoji → icon map and the name → tint hash.
// Run: node --test tests/inbox-tinted-icons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/inbox-tinted-icons';
const M = modelContext({}).WizChatsListModel;
const NOW = Date.now(), iso = t => new Date(t).toISOString();
const row = (id, title, extra = {}) => ({ id, title, status: 'completed', at: NOW - 60e3, updatedAt: iso(NOW - 60e3), lastAssistantAt: iso(NOW - 60e3), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
const TAGS = { d1: '📅 Daily', d2: '📅 Daily', launch: '🚀 WizardOS Launch', alerts: '⚠️ Alerts', siren: '🚨 Incidents', idea: '🦄 Ideas', old: '🚀 WizardOS Launch' };
const ROWS = () => [row('d1', 'Morning sweep'), row('d2', 'Evening sweep'), row('launch', 'Launch checklist'), row('alerts', 'Disk almost full'), row('siren', 'Box down'),
  row('idea', 'Unicorn ideas'), row('plain', 'WHOOP recovery check'), row('old', 'Old launch notes', { archived: true })];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

function load() {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  const chats = read('web/core/chats.js');
  vm.runInContext(chats.slice(0, chats.indexOf('window.WizCore.chats = function')), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  return ctx;
}
function part(tweaks, { records = [], notes = [] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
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
    inChannel: (feed, s) => TAGS[s.id] === feed.name, isWorking: () => false, LIVE, noteAt: n => n.time * 1000, noteIcon: it => `<i class="sigil">${it.app || it.from}</i>`, notePlain: s => String(s || ''),
    noteSrcName: it => it.app ? (it.appName || it.app) : it.from ? (it.fromName || it.from) : 'Archimedes',
    renderChatList: (w, el) => repaints.push(w), rowAgent: s => s.agent || 'hermes',
    spacesOf: id => TAGS[id] ? [{ name: TAGS[id] }] : [], threadAct: () => {}, toast: () => {}, W: { w: { id: 'w' } }, winAgent: () => '',
  });
  return { api, ctx, listeners, repaints, draw: () => api.inboxRowsBody({ id: 'w' }, ROWS(), { awake: notes, later: [] }) };
}
const wraps = html => Object.fromEntries([...html.matchAll(/<div class="(ch-row-wrap ch-ib-wrap[^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)]
  .map(m => [(/data-ch(?:open|runopen|notif)="([^"]+)"/.exec(m[2]) || [])[1], { cls: m[1], body: m[2] }]));
const avOf = body => { const m = /<span class="ch-ib-av([^"]*)"([^>]*)>([\s\S]*?)<\/span>(?=<span class="ch-ib-bd">)/.exec(body); return m && { cls: m[1].trim(), attrs: m[2], inner: m[3] }; };
const fromOf = body => (/<span class="ch-ib-from">([\s\S]*?)<\/span><span class="ch-ib-meta">/.exec(body) || [])[1];
const tintOf = cls => (/\bch-ti-(\d|danger)\b/.exec(cls) || [])[1];

test('emoji → icon map: every channel emoji and auto emoji has an outline icon, an unmapped one has none', () => {
  const ctx = load(), T = ctx.WizCore.tagIcons;
  for (const e of [...ctx.WizCore.CHANNEL_EMOJI, ...ctx.WizCore.CHANNEL_AUTO_EMOJI.map(([x]) => x), '#️⃣', '⚠️', '🚨', '🔔']) {
    const svg = T.icon(e);
    assert.match(svg, /^<svg class="ch-ti-ic" data-icon="[a-z0-9-]+" viewBox="0 0 24 24" fill="none" stroke="currentColor"[^>]*aria-hidden="true">(<(path|circle|rect|line|polyline|ellipse|polygon) [^<>]*\/>)+<\/svg>$/, `${e}: ${svg}`);
  }
  const want = { '📅': 'calendar', '🚀': 'rocket', '🎬': 'clapperboard', '⚠️': 'triangle-alert', '⚠': 'triangle-alert', '💬': 'message-circle', '💰': 'wallet', '🏠': 'house', '✈️': 'plane',
    '❤️': 'heart', '💡': 'lightbulb', '🛠️': 'wrench', '🎯': 'target', '📌': 'pin', '🤖': 'bot', '👥': 'users', '⚙️': 'settings', '#️⃣': 'hash', '🔔': 'bell' };
  for (const [e, n] of Object.entries(want)) assert.equal(T.name(e), n, e);
  for (const e of ['🦄', '🐙', '', 'x', '👍🏽', 'toString', '__proto__']) { assert.equal(T.name(e), '', e); assert.equal(T.icon(e), '', e); }
  assert.ok(T.danger('⚠️') && T.danger('🚨') && !T.danger('📅'));
});

test('name → tint hash: one of seven, stable across runs, case and spaces do not matter', () => {
  const a = load().WizCore.tagIcons, b = load().WizCore.tagIcons;
  const names = ['Daily', 'WizardOS Launch', 'Content', 'Alerts', 'Ideas', 'Money', 'Home', 'Trip', 'Health', ''];
  for (const n of names) { assert.ok(Number.isInteger(a.tint(n)) && a.tint(n) >= 0 && a.tint(n) < 7, n); assert.equal(a.tint(n), b.tint(n), n); }
  assert.equal(a.tint('Daily'), a.tint(' daily '));
  // Fixed values: the same colour on every device and in every release.
  assert.deepEqual(['Daily', 'WizardOS Launch', 'Content', 'Ideas'].map(a.tint), [6, 4, 2, 4]);
  assert.notEqual(a.tint('Daily'), a.tint('WizardOS Launch'), 'Daily and WizardOS Launch differ (the issue\'s example)');
  assert.ok(new Set(names.map(a.tint)).size >= 4, 'spread over the tints');
});

test('no switch: the catalog no longer offers wizard/inbox-tinted-icons, and a saved choice for it is cleared', async () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  for (const k of ['tweaks', 'defaults', 'promotedDefaults']) assert.ok(!(cat[k] || []).includes(ID), k);
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { [ID]: true, 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  const now = JSON.parse(storage.get('wos.skin-tweaks.v1'));
  assert.equal(Object.hasOwn(now.mix, ID), false); assert.equal(now.mix['miguel/send-and-go'], true, 'other choices kept');
  assert.ok(!active.includes(ID));
  assert.ok(!window.WosExperience.state.tweaks.some(t => t.id === ID), 'not offered as a switch');
});

test('no switch: the rows show the tag icons with nothing turned on', () => {
  const notes = [{ id: 'n1', title: 'App updates need a look', message: 'Two apps', time: NOW / 1000 - 60, priority: 3 }];
  const r = wraps(part('', { notes }).draw());
  assert.match(avOf(r.d1.body).inner, /data-icon="calendar"/); assert.match(avOf(r.launch.body).inner, /data-icon="rocket"/);
  assert.equal(avOf(r.idea.body).inner, '🦄'); assert.match(avOf(r.plain.body).inner, /ag-sig/);
  assert.match(avOf(r.n1.body).inner, /data-icon="bell"/);
});

test('a tag\'s line icon in its colour, the same colour for the same tag, danger for warnings, an unmapped emoji kept', () => {
  const html = part('wizard/desktop-chats').draw(), r = wraps(html);
  const ic = id => (/data-icon="([^"]+)"/.exec(avOf(r[id].body).inner) || [])[1];
  assert.equal(ic('d1'), 'calendar'); assert.equal(ic('launch'), 'rocket'); assert.equal(ic('alerts'), 'triangle-alert'); assert.equal(ic('siren'), 'siren');
  for (const id of ['d1', 'd2', 'launch', 'alerts', 'idea', 'old']) {
    assert.equal(avOf(r[id].body).cls, 'ch-ib-ti', id); assert.match(avOf(r[id].body).attrs, /aria-hidden="true"/, id);
    assert.match(r[id].cls, /\bch-ti\b/, id);
  }
  assert.equal(fromOf(r.d1.body), 'Daily', 'the sender line text is unchanged');
  assert.equal(tintOf(r.d1.cls), tintOf(r.d2.cls), 'two chats with the same tag have the same colour');
  assert.notEqual(tintOf(r.d1.cls), tintOf(r.launch.cls), 'Daily and WizardOS Launch differ');
  assert.equal(tintOf(r.launch.cls), tintOf(r.old.cls), 'the archived row has its tag\'s colour too');
  assert.equal(tintOf(r.alerts.cls), 'danger'); assert.equal(tintOf(r.siren.cls), 'danger');
  assert.equal(avOf(r.idea.body).inner, '🦄', 'an unmapped emoji stays itself'); assert.match(avOf(r.idea.body).attrs, /data-tag-icon="emoji"/);
  assert.match(avOf(r.plain.body).inner, /ag-sig">hermes/, 'an untagged chat keeps the agent sigil'); assert.doesNotMatch(r.plain.cls, /ch-ti/);
});

test('the same rows in a tag\'s list and in Archived; a tag list takes the list\'s own tag', () => {
  const p = part(''), inbox = wraps(p.draw());
  const tag = wraps(p.api.tagRowsBody({ id: 'w' }, { name: '🚀 WizardOS Launch' }, ROWS()));
  assert.deepEqual(Object.keys(tag).sort(), ['launch', 'old']);
  assert.equal(avOf(tag.launch.body).inner, avOf(inbox.launch.body).inner);
  assert.equal(tintOf(tag.launch.cls), tintOf(inbox.launch.cls));
  const arch = wraps(p.api.archivedRowsBody({ id: 'w' }, ROWS()));
  assert.equal(avOf(arch.old.body).inner, avOf(inbox.launch.body).inner); assert.equal(tintOf(arch.old.cls), tintOf(inbox.launch.cls));
});

test('an alert from the agent shows a bell in a tinted circle and no second bell; an app keeps its sigil', () => {
  const notes = [{ id: 'n1', title: 'App updates need a look', message: 'Two apps', time: NOW / 1000 - 60, priority: 3 },
    { id: 'n2', title: 'Mail keeps crashing', message: 'Restarted', time: NOW / 1000 - 90, priority: 3, app: 'wizard-mail', appName: 'Mail' }];
  const r = wraps(part('', { notes }).draw());
  assert.match(avOf(r.n1.body).inner, /data-icon="bell"/); assert.equal(avOf(r.n1.body).cls, 'ch-ib-ti');
  assert.equal(fromOf(r.n1.body), 'Archimedes', 'no small bell before the name'); assert.match(r.n1.cls, /\bch-ti-\d\b/);
  assert.match(avOf(r.n2.body).inner, /class="sigil">wizard-mail/); assert.match(fromOf(r.n2.body), /^<span class="ch-al-mk"/); assert.doesNotMatch(r.n2.cls, /ch-ti/);
});

test('with wizard/chat-avatars on: an untagged chat shows the icon for its subject emoji, keeping its tint', () => {
  const rec = [{ id: 'inbox_' + 'a'.repeat(24), agent: 'hermes', thread: 'bgw', title: 'Renew WHOOP membership', ask: 'Card expired', updatedAt: NOW }];
  const on = wraps(part('wizard/chat-avatars', { records: rec }).draw());
  assert.match(avOf(on.plain.body).inner, /data-icon="heart"/); assert.match(avOf(on.plain.body).attrs, /data-tint="\d"/, 'its disc keeps its tint');
  assert.match(avOf(on.bgw.body).inner, /data-icon="heart"/, 'a waiting task too');
});

test('agent parity: a routed agent\'s tagged rows (host-profile, container, restricted) get the same icon and colour as the main agent\'s', () => {
  const p = part(''), main = wraps(p.draw());
  for (const agent of ['host-ops', 'box', 'locked']) {
    const rows = ROWS().filter(s => s.id in TAGS).map(s => ({ ...s, agent }));
    const r = wraps(p.api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }));
    for (const id of ['d1', 'launch', 'alerts', 'idea']) {
      assert.equal(avOf(r[id].body).inner, avOf(main[id].body).inner, `${agent} ${id}: the same icon`);
      assert.equal(tintOf(r[id].cls), tintOf(main[id].cls), `${agent} ${id}: the same colour`);
      assert.equal(fromOf(r[id].body), fromOf(main[id].body), `${agent} ${id}: the same sender line`);
    }
    // An untagged routed chat keeps its own agent's sigil, as today.
    const u = wraps(p.api.inboxRowsBody({ id: 'w' }, [row('plain', 'WHOOP recovery check', { agent })], { awake: [], later: [] }));
    assert.match(avOf(u.plain.body).inner, new RegExp(`ag-sig">${agent}<`));
  }
});

// Outline icons for every tag (wizard-ux issue 2515, switch wizard/tag-icon-fallback, off): with the switch on a row's
// circle never shows a raw emoji: the other globes, envelopes and skulls get their outlines, anything else the tag outline.
const FB = 'wizard/tag-icon-fallback';
Object.assign(TAGS, { hs: '🌏 HS', axm: '💀 AXM', mail: '📧 Mail', octo: '🐙 Octopus' });
const MORE = () => [row('hs', 'HS weekly plan'), row('axm', 'AXM numbers'), row('mail', 'Reply to the landlord'), row('octo', 'Octopus plans'), row('idea', 'Unicorn ideas'),
  row('d1', 'Morning sweep'), row('alerts', 'Disk almost full'), row('typed', '🐙 Octopus plans 🦄')];
const drawMore = (p, rows = MORE()) => wraps(p.api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }));
const EMOJI = /\p{Extended_Pictographic}/u;

test('issue 2515 map: off is the 2324 map; on adds globe, envelope and skull variants and the tag outline for the rest', () => {
  const T = load().WizCore.tagIcons;
  const more = { '🌏': 'globe', '🌎': 'globe', '📧': 'mail', '📩': 'mail', '💌': 'mail', '📬': 'mail', '📮': 'mail', '💀': 'skull', '☠️': 'skull', '☠': 'skull' };
  for (const [e, n] of Object.entries(more)) { assert.equal(T.name(e), '', `${e} off`); assert.equal(T.icon(e), '', `${e} off`); assert.equal(T.name(e, true), n, `${e} on`); }
  for (const e of ['🦄', '🐙', '👍🏽', '🏳️‍🌈', 'x', 'toString', '__proto__']) assert.equal(T.name(e, true), 'tag', `${e}: the neutral tag outline`);
  for (const e of ['', ' ', null, undefined]) { assert.equal(T.name(e, true), '', 'no emoji, no icon'); assert.equal(T.icon(e, true), ''); }
  // Every mapped emoji keeps its own icon with the switch on.
  for (const e of [...load().WizCore.CHANNEL_EMOJI, '🌍', '🌐', '✉️', '📨', '⚠️', '🔔']) assert.equal(T.name(e, true), T.name(e), e);
  for (const n of ['globe', 'mail', 'skull', 'tag'])
    assert.match(T.icon({ globe: '🌏', mail: '📧', skull: '💀', tag: '🦄' }[n], true), new RegExp(`^<svg class="ch-ti-ic" data-icon="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor"[^>]*aria-hidden="true">(<(path|circle|rect) [^<>]*\\/>)+<\\/svg>$`), n);
});

test('issue 2515 switch on: HS globe, AXM skull, Mail envelope, a never-seen emoji the tag outline, colours and titles unchanged', () => {
  const off = drawMore(part('')), on = drawMore(part(FB));
  const ic = (r, id) => (/data-icon="([^"]+)"/.exec(avOf(r[id].body).inner) || [])[1];
  for (const [id, e] of [['hs', '🌏'], ['axm', '💀'], ['mail', '📧'], ['idea', '🦄'], ['octo', '🐙']]) assert.equal(avOf(off[id].body).inner, e, `off: ${id} keeps ${e} (unchanged)`);
  assert.deepEqual(['hs', 'axm', 'mail', 'idea', 'octo', 'd1', 'alerts'].map(id => ic(on, id)), ['globe', 'skull', 'mail', 'tag', 'tag', 'calendar', 'triangle-alert']);
  for (const id of Object.keys(off)) {
    assert.ok(!EMOJI.test(avOf(on[id].body).inner.replace(/<[^>]+>/g, '')), `${id}: no emoji in the circle`);
    assert.equal(on[id].cls, off[id].cls, `${id}: the same colour class (tint hash, danger, sizes)`);
    assert.equal(avOf(on[id].body).cls, avOf(off[id].body).cls, `${id}: the same circle`);
    assert.equal(fromOf(on[id].body), fromOf(off[id].body), `${id}: the same sender line`);
    assert.equal(on[id].body.replace(/<span class="ch-ib-av[\s\S]*?<\/span>(?=<span class="ch-ib-bd">)/, ''), off[id].body.replace(/<span class="ch-ib-av[\s\S]*?<\/span>(?=<span class="ch-ib-bd">)/, ''), `${id}: only the circle changes`);
  }
  assert.equal(tintOf(on.alerts.cls), 'danger');
  assert.match(on.typed.body, /<b class="ch-ib-t">🐙 Octopus plans 🦄<\/b>/, 'emoji typed in a title stay');
  assert.match(avOf(on.typed.body).inner, /ag-sig/, 'an untagged chat keeps the agent sigil');
});

test('issue 2515 switch on: Sent-style, Archived and a tag\'s list draw the same circle; subject avatars use the outline too', () => {
  const p = part(FB), inbox = drawMore(p);
  const tag = wraps(p.api.tagRowsBody({ id: 'w' }, { name: '💀 AXM' }, MORE()));
  assert.equal(avOf(tag.axm.body).inner, avOf(inbox.axm.body).inner); assert.equal(tintOf(tag.axm.cls), tintOf(inbox.axm.cls));
  const arch = wraps(p.api.archivedRowsBody({ id: 'w' }, [row('hs', 'Old HS notes', { archived: true })]));
  assert.equal(avOf(arch.hs.body).inner, avOf(inbox.hs.body).inner);
  const av = drawMore(part(`${FB} wizard/chat-avatars`), [row('typed', '🐙 Octopus plans')]);
  assert.match(avOf(av.typed.body).inner, /data-icon="tag"/, 'subject avatar: the 🐙 subject is the tag outline'); assert.match(avOf(av.typed.body).attrs, /data-tint="\d"/);
  assert.equal(avOf(drawMore(part('wizard/chat-avatars'), [row('typed', '🐙 Octopus plans')]).typed.body).inner, '🐙', 'switch off: the subject emoji as before');
});

test('issue 2515 agent parity: routed rows (host-profile, container, restricted) get the same outlines as the main agent\'s', () => {
  const p = part(FB), main = drawMore(p);
  for (const agent of ['host-ops', 'box', 'locked']) {
    const r = drawMore(p, MORE().map(s => ({ ...s, agent })));
    for (const id of ['hs', 'axm', 'mail', 'idea']) { assert.equal(avOf(r[id].body).inner, avOf(main[id].body).inner, `${agent} ${id}`); assert.equal(tintOf(r[id].cls), tintOf(main[id].cls)); }
  }
});

test('issue 2515: flipping the switch repaints the open list (live), and the switch is offered off by default', () => {
  const p = part('');
  p.ctx.document.documentElement.dataset.tweaks = FB; for (const fn of p.listeners['wos:experience'] || []) fn();
  assert.equal(p.repaints.length, 1, 'switch on repaints once');
  for (const fn of p.listeners['wos:experience'] || []) fn();
  assert.equal(p.repaints.length, 1, 'no change, no repaint');
  p.ctx.document.documentElement.dataset.tweaks = ''; for (const fn of p.listeners['wos:experience'] || []) fn();
  assert.equal(p.repaints.length, 2, 'switch off repaints again');
  const cat = JSON.parse(read('web/tweaks/catalog.json')), m = JSON.parse(read('web/tweaks/wizard/tag-icon-fallback/manifest.json'));
  assert.ok(cat.tweaks.includes(FB)); for (const k of ['defaults', 'promotedDefaults']) assert.ok(!(cat[k] || []).includes(FB), k);
  assert.equal(m.id, FB); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2515']);
});
