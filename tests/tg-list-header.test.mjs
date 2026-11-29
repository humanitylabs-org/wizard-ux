// Chats header like TG style (wizard-ux issue 2082, switch wizard/tg-list-header, off by default): the real Chats part
// (core/chats-sent.js titleBar / sentClick) run on a stand-in Chats, plus the switch's package and the list painter's
// gate. Browser proof (phone 412 px, Classic desktop, AI apps sidebar; switch on and off): tests/qa-tg-list-header.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

function part({ tweaks = '' } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' }, opened = [];
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state, more: async () => state, correct: async () => ({ changed: false }) }, onChange() {} };
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: {}, addEventListener() {} }, localStorage: { setItem() {} }, CustomEvent: class {}, console };
  vm.createContext(ctx);
  vm.runInContext(read('../web/core/chats-sent.js'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChannel: (w, id) => { opened.push([w.id, id]); return true; }, openChat() {}, owner: id => id, renderChatList() {}, rerenderList() {}, setFocus() {}, toast() {}, W, winAgent: w => agentOf[w.id] || '' });
  return { p, W, CH, chatVars, opened };
}
const target = sel => ({ target: { closest: s => (s === sel ? {} : null) } });

test('switch off: the bar is today\'s (search and filter icons, no Catch me up, no Archived button)', () => {
  const { p } = part();
  const bar = p.titleBar('inbox', { n: 4 });
  assert.match(bar, /data-chtbsearch/);
  assert.match(bar, /data-chfbtn/);
  assert.ok(!/data-chtgcatchup|data-chtgarch|ch-tgh/.test(bar));
});

test('switch on: title left, Catch me up and Archived on the right, no search or filter icon in the bar', () => {
  const { p } = part({ tweaks: 'wizard/tg-list-header' });
  const bar = p.titleBar('inbox', { n: 4, tg: true, catchup: true, archive: true });
  assert.match(bar, /class="ch-top ch-tbar ch-tgh"/);
  assert.match(bar, /<h2 class="ch-tbar-t"><span>Inbox<\/span><small class="ch-tbar-n"[^>]*>4<\/small><\/h2><button type="button" class="ch-tgh-cu" data-chtgcatchup[^>]*>[\s\S]*Catch me up<\/span><\/button><button type="button" class="ch-tbar-b ch-tgh-arch" data-chtgarch aria-label="Archived chats"/);
  assert.ok(!/data-chtbsearch|data-chfbtn/.test(bar), 'search and filter leave the bar (the list draws the field)');
  const tags = p.titleBar('tags', { tg: true, catchup: false, archive: true });
  assert.ok(!/data-chtgcatchup/.test(tags) && /data-chtgarch/.test(tags), 'Tags: Archived only');
  assert.ok(!/data-chtgarch/.test(p.titleBar('inbox', { tg: true, catchup: true, archive: false })), 'no Archived button where the Archived view does not exist');
  // The phone's switcher title keeps its ▾ button.
  assert.match(p.titleBar('inbox', { tg: true, catchup: true, archive: true, pick: true }), /data-chswitch[\s\S]*data-chtgcatchup/);
});

test('the Archived button opens the Archived view (Back: Inbox), clearing a search left from Inbox', () => {
  const f = part({ tweaks: 'wizard/tg-list-header' });
  f.CH.main.q = 'dentist'; f.CH.main.tsearch = true; f.CH.main.sheet = 'status';
  assert.equal(f.p.sentClick(target('[data-chtgarch]'), 'main', f.W.main), true);
  assert.deepEqual(f.opened, [['main', '__archived__']]);
  assert.equal(f.CH.main.q, ''); assert.equal(f.CH.main.sheet, false);
  assert.equal(f.chatVars.chanView, 'activity', 'Back from it goes to Inbox');
});

test('a routed agent (host-profile, container, restricted) never gets the bar, so never the new header (main versus routed)', () => {
  const f = part({ tweaks: 'wizard/tg-list-header' });
  assert.equal(f.p.titleBarTab(f.W.main), 'inbox');
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.titleBarTab(f.W[id]), '', id);
});

test('the list painter reads the switch inline and passes it to the bar; off keeps every old path', () => {
  const src = read('../web/core/chats-listpaint.js');
  assert.match(src, /includes\('wizard\/tg-list-header'\)/);
  assert.match(src, /const tbFind = !!tbTab && tbTab !== 'sent' && \(tgh \|\| !!\(c\.tsearch \|\| c\.q \|\| c\.focus \|\| F\)\);/);
  assert.match(src, /\$\{tgh && tbTab \? fbtn : ''\}/, 'the filter button beside the field');
  assert.match(src, /tg: tgh, catchup: tgh && tbTab === 'inbox' && !n, archive: tgh && tgArch/);
  assert.match(src, /noArchive: csw \|\| \(tgh && tgArch\)/);
  const bind = read('../web/core/chats-bind.js');
  assert.match(bind, /\[data-chtgcatchup\][\s\S]{0,400}openNewDraft\(o, ''\); if \(W\[o\]\?\.thread === '__new__'\) void sendChat\(o, 'catch me up'/);
});

test('the switch is an off-by-default tweak linked to its issue', () => {
  const cat = JSON.parse(read('../web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes('wizard/tg-list-header'));
  assert.ok(!cat.defaults.includes('wizard/tg-list-header'));
  const man = JSON.parse(read('../web/tweaks/wizard/tg-list-header/manifest.json'));
  assert.equal(man.id, 'wizard/tg-list-header'); assert.equal(man.area, 'chats');
  assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2082']);
  for (const line of read('../web/tweaks/wizard/tg-list-header/tweak.css').split('\n').filter(l => l.includes('{') && !l.trim().startsWith('/*'))) assert.match(line, /^html\[data-tweaks~="wizard\/tg-list-header"\](\[data-layout="ai-apps"\])? /, line);
});
