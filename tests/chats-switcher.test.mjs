// wizard-ux issue 1957: the phone Chats switcher (on for everyone; was switch wizard/chats-switcher). The shell part
// (web/app-chatsswitch.js) runs in node:vm against a fake bar and a fake Chats; the Chats part (web/core/chats-sent.js)
// runs with fake channels. Covered: without the phone's four-section bar nothing changes; tap Chats on Chats opens the sheet (again closes it);
// the title's ▾ opens the same sheet; hold Chats, slide and let go opens the item under the finger (let go on nothing:
// no change); a sideways swipe on the tile flips the last two views and never reaches the bar scrub; the bar's steps;
// Back closes only the sheet; the title and the views the sheet lists; switching views. Browser proof:
// tests/qa-chats-switcher.cjs (phone, Nebula and a light skin).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');

// The bar's double-tap timer as core/phone-bar.js has it (that file run on its own, so the rest of the bar stays fake).
// Its timers are the test's own (setTimeout / clearTimeout handed in), so a test says when the double-tap window has passed.
const barTaps = (setTimeout, clearTimeout) => { const c = { window: { WizCore: {} }, Number, Date, Object, Math, setTimeout, clearTimeout }; c.window.window = c.window; vm.createContext(c); vm.runInContext(read('core/phone-bar.js'), c); const B = c.window.WizCore.phoneBar; return { doubleTap: B.doubleTap, tapWait: B.tapWait, DBL_MS: B.DBL_MS }; };
// A DOM node with just what the parts touch.
function node(extra = {}) {
  const cls = new Set();
  return { listeners: {}, dataset: {}, style: { setProperty() {} }, hidden: false, innerHTML: '', id: '', className: '',
    classList: { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), toggle: (c, on) => (on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c), contains: c => cls.has(c) },
    addEventListener(t, f, cap) { (this.listeners[t] ||= []).push({ f, cap: !!cap }); }, setAttribute() {}, append() {}, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 800, bottom: 915, left: 0, right: 412, width: 412, height: 115 }), setPointerCapture() {}, ...extra };
}
// Dispatch like a browser on #dock: its capture listeners, then (unless one stopped it) its bubble listeners.
function fire(target, type, init = {}) {
  let stopped = false;
  const e = { type, target, pointerId: 1, clientX: 0, clientY: 0, timeStamp: 0, ...init, stopPropagation() { stopped = true; }, preventDefault() {} };
  for (const l of target.dock.listeners[type] || []) if (l.cap) l.f(e);
  if (!stopped) for (const l of target.dock.listeners[type] || []) if (!l.cap) l.f(e);
  return { stopped, e };
}

function shell({ on = true, current = 'chats', recent = null, views = ['inbox', 'sent', 'archived', '#philosopher', '#@agent:claude'], tweaks = '', thread = null, list = {}, leave = true } = {}) {
  const local = new Map(recent ? [['wos.chats.switcher.v1', JSON.stringify({ recent })]] : []), timers = [], calls = { go: [], sections: [], vib: [] };
  const root = { attrs: {}, dataset: { shell: 'phone', tweaks }, getAttribute(k) { return this.attrs[k] ?? null; } };
  const scroller = { scrollTop: 900 }, chatState = { ...list }; calls.clear = 0; calls.picked = [];
  const dock = node(), device = node(), orb = node(), made = [];
  let cur = 'inbox', hotAt = null;
  const w = { id: 'c', app: 'chats', thread };
  const S = { views: () => ({ cur, base: views.filter(k => !k.startsWith('#')).map(key => ({ key, label: key[0].toUpperCase() + key.slice(1) })), grid: views.filter(k => k.startsWith('#')).map(key => ({ key, kind: key.includes('@agent') ? 'agent' : 'tag', label: key, emoji: '#', sigil: '' })) }),
    view: () => cur, go: (win, key) => { calls.go.push(key); (calls.goWin = calls.goWin || []).push(win.id); cur = key; return true; } };
  let section = current;
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { label: () => '6' }, phoneSections: { on: () => on, current: () => section, sections: () => ({ chats: 'dc' }), go: n => { calls.sections.push(n); section = n; } } } },
    document: { documentElement: root, querySelector: s => s.includes('.win[data-win="c"]') && s.includes('.ch-scroll') ? scroller : null, createElement: () => { const e = node(); made.push(e); return e; }, elementFromPoint: (x, y) => hotAt && y < 700 ? { closest: s => s.includes('[data-csview]') ? { dataset: { csview: hotAt } } : null } : null },
    localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
    requestAnimationFrame: f => f(), MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Array, String, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  ctx.window.WizCore.phoneBar = { ...barTaps(ctx.setTimeout, ctx.clearTimeout), thumb: () => true }; // (the bar's shared double-tap timer, core/phone-bar.js; wizard-ux issue 2630: on for everyone on the phone)
  vm.runInContext(read('app-chatsswitch.js'), ctx);
  const back = [];
  const api = ctx.window.WizCore.appParts.chatsswitch({ $: s => ({ '#dock': dock, '#orbWrap': orb })[s] || null, appVars: { desks: [{ id: 'dc', wins: ['c'] }], W: { c: w }, sheet: null }, CHATS: { switcher: S, ch: id => (id === 'app' ? { appList: 'wizard-calendar' } : chatState), isHosted: id => id === 'app', chatsBack: win => { calls.back = (calls.back || 0) + 1; if (leave) win.thread = null; }, openNewDraft: () => { calls.newDraft = (calls.newDraft || 0) + 1; w.thread = '__new__'; }, clearAll: () => { calls.clear++; chatState.q = ''; chatState.filter = ''; } }, CHATS_APP: { id: 'wizard' },
    device, esc: s => String(s), mainChats: x => x === w, phoneBack: { watch: (active, run, name) => back.push({ active, run, name }) }, vib: ms => calls.vib.push(ms) });
  const tile = { dataset: { sec: 'chats' }, setPointerCapture() {}, closest: s => s.includes('[data-sec="chats"]') ? tile : null, dock };
  const other = { dataset: { sec: 'home' }, closest: () => null, dock };
  const runTimers = () => { for (const t of timers.splice(0)) t.f?.(); };
  return { api, S: ctx.window.WizCore.chatsSwitcher, calls, tile, other, dock, runTimers, back, setHot: k => { hotAt = k; }, setCur: k => { cur = k; }, recent: () => JSON.parse(local.get('wos.chats.switcher.v1') || '{}').recent || [], sheet: made[0], setSection: s => { section = s; }, ctx, scroller, chatState, w };
}

test('without the four-section bar the Chats tile is today\'s (no sheet, nothing stopped, no stepper)', () => {
  const h = shell({ on: false });
  const r = fire(h.tile, 'click');
  assert.equal(r.stopped, false, 'the tap goes on to the sections bar');
  assert.equal(h.S.isOpen(), false);
  assert.equal(fire(h.tile, 'pointerdown').stopped, false, 'the bar scrub still gets the finger');
  assert.equal(h.api.chatsStepper(), null);
});

test('tap Chats while on Chats opens the sheet; Chats again closes it; from elsewhere it goes to Chats with no sheet', () => {
  const h = shell();
  assert.equal(fire(h.tile, 'click').stopped, true);
  assert.equal(h.S.isOpen(), false, 'not yet: the tap waits out the double-tap window (issue 3082)');
  h.runTimers();
  assert.equal(h.S.isOpen(), true, 'the sheet rises');
  assert.match(h.sheet.innerHTML, /data-csview="inbox"[^>]*>.*Inbox.*class="cs-apn">6</s, 'Inbox with its count');
  assert.match(h.sheet.innerHTML, /class="ap-row ap-cur"><button type="button" class="ap-open" role="menuitem" data-csview="inbox"/, 'the view showing is marked');
  assert.match(h.sheet.innerHTML, /data-csview="#philosopher"/); assert.match(h.sheet.innerHTML, /data-csview="#@agent:claude"/);
  fire(h.tile, 'click');
  assert.equal(h.S.isOpen(), false, 'Chats again closes it');
  const g = shell({ current: 'home' });
  assert.equal(fire(g.tile, 'click').stopped, false, 'from Home the tap goes to Chats as before');
  assert.equal(g.S.isOpen(), false, 'no sheet');
});

test('Back with the sheet open closes only the sheet', () => {
  const h = shell();
  fire(h.tile, 'click'); h.runTimers();
  const b = h.back.find(x => x.name === 'chats-switcher');
  assert.ok(b && b.active(), 'Back owns the open sheet');
  assert.equal(b.run({}), 'chats-switcher');
  assert.equal(h.S.isOpen(), false); assert.deepEqual(h.calls.go, [], 'the view is unchanged');
});

test('hold Chats and slide: the sheet under the finger, letting go on an item opens it; on nothing, no change', () => {
  const h = shell();
  assert.equal(fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }).stopped, true, 'the bar scrub never starts from the tile');
  h.runTimers();
  assert.equal(h.S.isOpen(), true, 'held: the sheet is up');
  h.setHot('sent');
  fire(h.tile, 'pointermove', { clientX: 200, clientY: 650 });
  fire(h.tile, 'pointerup', { clientX: 200, clientY: 650 });
  assert.deepEqual(h.calls.go, ['sent'], 'letting go opens Sent'); assert.equal(h.S.isOpen(), false);
  assert.equal(fire(h.tile, 'click').stopped, true, 'the release is no tap');
  const n = shell();
  fire(n.tile, 'pointerdown', { clientX: 120, clientY: 880 }); n.runTimers();
  fire(n.tile, 'pointerup', { clientX: 120, clientY: 880 });
  assert.deepEqual(n.calls.go, [], 'back on the tile: nothing changes'); assert.equal(n.S.isOpen(), false);
});

test('a sideways swipe on the Chats tile flips the last two views and never reaches the bar scrub', () => {
  const h = shell({ recent: ['inbox', '#philosopher'] });
  assert.equal(fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }).stopped, true);
  assert.equal(fire(h.tile, 'pointermove', { clientX: 90, clientY: 880 }).stopped, true, 'its moves stay on the tile');
  assert.equal(fire(h.tile, 'pointerup', { clientX: 60, clientY: 882 }).stopped, true);
  assert.deepEqual(h.calls.go, ['#philosopher']);
  fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }); fire(h.tile, 'pointerup', { clientX: 180, clientY: 880 });
  assert.deepEqual(h.calls.go, ['#philosopher', 'inbox'], 'and back');
  const one = shell({ recent: ['inbox'] });
  fire(one.tile, 'pointerdown', { clientX: 120, clientY: 880 }); fire(one.tile, 'pointerup', { clientX: 60, clientY: 880 });
  assert.deepEqual(one.calls.go, [], 'with one view used so far it does nothing');
});

test('with Apps in front a sideways swipe on the Chats tile steps one app through Recent, not the Chats flip (ux#1955)', () => {
  const h = shell({ current: 'apps', recent: ['inbox', 'sent'] }), steps = [];
  h.ctx.window.WizCore.appsPanel = { stepping: () => true, step: s => { steps.push(s); return true; } };
  fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }); fire(h.tile, 'pointerup', { clientX: 60, clientY: 880 });
  fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }); fire(h.tile, 'pointerup', { clientX: 180, clientY: 880 });
  assert.deepEqual(steps, [1, -1], 'left: the next older app; right: back toward the newest');
  assert.deepEqual(h.calls.go, [], 'Chats stays in its view'); assert.deepEqual(h.calls.sections, [], 'and Apps stays in front');
  // From Home the tile's swipe is still the Chats flip.
  h.setSection('home'); fire(h.tile, 'pointerdown', { clientX: 120, clientY: 880 }); fire(h.tile, 'pointerup', { clientX: 60, clientY: 880 });
  assert.deepEqual(h.calls.go, ['sent']); assert.deepEqual(steps, [1, -1]);
});

test('the bar and the orb step one view at a time while Chats is in front, stopping at the ends', () => {
  const h = shell();
  const step = h.api.chatsStepper(); assert.equal(typeof step, 'function');
  step(-1); assert.deepEqual(h.calls.go, [], 'the first view: a step back stays');
  step(1); step(1); step(1); step(1);
  assert.deepEqual(h.calls.go, ['sent', 'archived', '#philosopher', '#@agent:claude']);
  step(1); assert.equal(h.calls.go.length, 4, 'the last view: it stays');
  h.setSection('home'); assert.equal(h.api.chatsStepper(), null, 'elsewhere the bar scrubs sections as before');
});

// ---- the Chats part ----
function chats({ shellOn = true } = {}) {
  const W = {}, CH = {}, calls = { focus: [], open: [], rerender: 0, opened: 0 };
  const root = { dataset: {} };
  const ctx = { window: { WizCore: { chatsParts: {}, chatsSwitcher: shellOn ? { on: () => true, open: () => { calls.opened++; } } : undefined } }, document: { documentElement: root }, localStorage: { getItem: () => null, setItem() {} }, Date, Math, JSON, Object, Array, String, Set, Map, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(read('core/chats-sent.js'), ctx);
  const ch = id => (CH[id] ||= {}), chatVars = { chanView: 'activity' };
  const rows = [{ id: 'a', channel: 'philosopher', at: 3 }, { id: 'b', channel: 'trip', at: 9 }, { id: 'c', agent: 'claude', at: 5 }];
  const sp = ctx.window.WizCore.chatsParts.sent({
    agentName: id => ({ claude: 'Claude' })[id] || id, agentRec: id => ({ id }), ago: () => '', AGS: () => ({ defaultId: () => 'hermes', sigil: () => '<i>sig</i>' }), ch, CH, CHAN_AGENT: '@agent:', CHAN_VIEW_KEY: 'k',
    chanAgentsList: () => [{ id: 'hermes', is_default: true }, { id: 'claude' }], chanAt: s => s.at, chanElsewhere: () => false, chanFace: c => ({ philosopher: { emoji: '🧠', label: 'Philosopher' }, trip: { emoji: '✈️', label: 'Trip' } })[c.id] || { emoji: '#', label: c.name },
    chanGenAgent: () => '', chanNeeds: () => false, chanNewCount: () => 0, channelsFor: () => [{ id: 'philosopher', name: '🧠 Philosopher' }, { id: 'trip', name: '✈️ Trip' }],
    chanOpen: w => (W[w.id]?.chan ? { id: W[w.id].chan.id, name: 'x', ...(W[w.id].chan.id === '__archived__' ? { archivedFeed: true, agentFeed: true } : {}) } : null), chanSide: () => false, chanUnreadN: () => 0,
    chatsBack: w => { w.thread = null; }, chatVars, clip: s => s, closeRowSheet() {}, elOf: () => null, esc: s => String(s), H: { win: id => W[id] }, ibMark() {}, ibRow() {}, ibTagFace() {}, ibThreadRow() {},
    inChannel: (c, s) => s.channel === c.id, LIVE: { sentLog: { fresh() {}, read: () => null }, sessionsFor: () => rows, onChange() {} }, openChannel: (w, id) => { calls.open.push(id); W[w.id].chan = { id, prev: W[w.id].focus || null }; return true; },
    openChat() {}, owner: id => id, renderChatList() {}, rerenderList: () => { calls.rerender++; }, rowAgent: s => s.agent || 'hermes', setFocus: (w, f) => { calls.focus.push(f); W[w.id].focus = f; }, toast() {}, W, winAgent: () => '',
  });
  const w = W.c = { id: 'c', app: 'chats' };
  return { sp, w, W, CH, calls, chatVars };
}

test('the title names the view with a ▾ in the phone shell; the ▾ opens the sheet', () => {
  const c = chats();
  assert.equal(c.sp.switcher.on(c.w), true);
  const t = c.sp.titleBar('inbox', { n: 6, pick: true });
  assert.match(t, /<button type="button" class="ch-tbar-pick" data-chswitch[^>]*><span>Inbox<\/span><small class="ch-tbar-n"[^>]*>6<\/small><svg class="ch-tbar-chev"/);
  assert.doesNotMatch(c.sp.titleBar('inbox', { n: 6 }), /data-chswitch/, 'off: today\'s title');
  const hit = c.sp.sentClick({ target: { closest: s => s === '[data-chswitch]' ? {} : null } }, 'c', c.w);
  assert.equal(hit, true); assert.equal(c.calls.opened, 1, 'the ▾ opens the shell\'s sheet');
  assert.match(c.sp.switcher.feedTitle(c.w, { id: 'philosopher', name: '🧠 Philosopher' }), /data-chfeedtitle.*🧠.*Philosopher.*ch-tbar-chev/s);
  assert.match(c.sp.switcher.feedTitle(c.w, { id: '__archived__', archivedFeed: true, agentFeed: true }), /<span>Archived<\/span>/);
  assert.equal(chats({ shellOn: false }).sp.switcher.on(c.w), false, 'desktop (no phone part): the tabs stay');
});

test('the sheet lists Inbox, Sent, the other agents and the tags, each most recently active first (Archived is Sent\'s own fold, issue 2483)', () => {
  const c = chats(), v = JSON.parse(JSON.stringify(c.sp.switcher.views(c.w)));
  assert.equal(v.cur, 'inbox');
  assert.deepEqual(v.base.map(b => b.key), ['inbox', 'sent']);
  assert.deepEqual(v.grid.map(g => g.key), ['#@agent:claude', '#trip', '#philosopher'], 'the other agents first (wizard-ux#2170), then the tags by last activity; the main agent not among them');
  assert.equal(v.grid.find(g => g.key === '#philosopher').emoji, '🧠');
});

test('switching views: a tag opens its own list, Inbox and Sent leave it; Back from a tag is Inbox', () => {
  const c = chats(), go = k => c.sp.switcher.go(c.w, k);
  assert.equal(go('#philosopher'), true); assert.deepEqual(c.calls.open, ['philosopher']); assert.equal(c.sp.switcher.view(c.w), '#philosopher');
  assert.equal(c.chatVars.chanView, 'activity', 'not the Tags page: Back from the tag lands on Inbox');
  assert.equal(go('sent'), true); assert.equal(c.W.c.chan, null, 'the tag list is left'); assert.equal(c.sp.switcher.view(c.w), 'sent');
  assert.equal(go('archived'), true); assert.deepEqual(c.calls.open.at(-1), '__archived__'); assert.equal(c.sp.switcher.view(c.w), 'archived');
  assert.equal(go('inbox'), true); assert.equal(c.sp.switcher.view(c.w), 'inbox');
  c.w.thread = 't1'; go('sent'); assert.equal(c.w.thread, null, 'a thread open on Chats goes back to the list first');
});

// wizard-ux issue 2232 (on for everyone; the switch wizard/slot-menus is gone): the views drawn as the Apps menu's panel
// (rows with an icon and a name, Inbox · Sent · Archived first, then Tags and Agents), the same gestures, the Chats tile lit.
test('one menu on the bar: the Chats menu is the apps menu panel, tap waits, hold and let go picks, the tile lit while it is up', () => {
  const h = shell(), menus = [];
  h.ctx.window.WizCore.phoneSections = { ...h.ctx.window.WizCore.phoneSections, menu: (n, open) => menus.push(`${n}:${open}`) };
  fire(h.tile, 'click'); h.runTimers();
  assert.equal(h.S.isOpen(), true); assert.equal(h.sheet.className, 'ap-panel cs-ap', 'the apps menu\'s panel');
  const html = h.sheet.innerHTML, keys = [...html.matchAll(/class="ap-open" role="menuitem" data-csview="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(keys, ['#philosopher', '#@agent:claude', 'inbox', 'sent', 'archived'], 'Folders and Agents on top (wizard-ux issue 2630, on for everyone), Inbox, Sent, Archived last');
  assert.match(html, /class="ap-row ap-cur"><button type="button" class="ap-open" role="menuitem" data-csview="inbox"/, 'the view showing is marked');
  assert.match(html, /<span class="ap-ht">Folders<\/span>/); assert.match(html, /class="cs-apn">6</, 'Inbox keeps its count');
  assert.match(html, /class="cs-foot" data-csfoot/, 'Inbox, Sent, Archived sit in their own block at the bottom');
  assert.doesNotMatch(html, /cs-grid|cs-big/, 'no grid sheet');
  assert.deepEqual(menus, ['chats:true']);
  fire(h.tile, 'click'); assert.equal(h.S.isOpen(), false); assert.deepEqual(menus, ['chats:true', 'chats:false']);
  // Hold from Home, slide onto Sent, let go: Sent.
  h.setSection('home');
  fire(h.tile, 'pointerdown', { clientX: 50, clientY: 880 }); h.runTimers();
  assert.equal(h.S.isOpen(), true); assert.equal(h.sheet.className, 'ap-panel cs-ap');
  h.setHot('sent'); fire(h.tile, 'pointermove', { clientX: 60, clientY: 600 }); fire(h.tile, 'pointerup', { clientX: 60, clientY: 600 });
  assert.equal(h.S.isOpen(), false); assert.deepEqual(h.calls.go, ['sent']);
});
test('no switch: the phone never draws the old grid sheet', () => {
  const h = shell();
  assert.equal(h.sheet.className, 'ap-panel cs-ap', 'closed: already the panel');
  fire(h.tile, 'click'); h.runTimers();
  assert.equal(h.sheet.className, 'ap-panel cs-ap'); assert.doesNotMatch(h.sheet.innerHTML, /cs-big|cs-grid|cs-tile/);
});

// wizard-ux issue 2272 (on for everyone since the switch wizard/menu-pointer went; core/phone-bar.js point() decides): the Chats menu
// asks for its pointer at the Chats tile, tap and hold.
test('menu-pointer: the Chats menu points at the Chats tile (tap and hold)', () => {
  const h = shell(), calls = [], chatsTile = { id: 'chats-tile' };
  h.dock.querySelector = s => (s === '.sec-tile[data-sec="chats"]' ? chatsTile : null);
  h.ctx.window.WizCore.phoneBar = { point: (panel, tile) => { calls.push({ panel: panel === h.sheet, tile }); return !!tile; } };
  fire(h.tile, 'click');
  assert.equal(h.S.isOpen(), true); assert.deepEqual(calls, [{ panel: true, tile: chatsTile }], 'tap: the Chats tile');
  fire(h.tile, 'click'); calls.length = 0;
  h.setSection('home'); fire(h.tile, 'pointerdown', { clientX: 50, clientY: 880 }); h.runTimers();
  assert.equal(h.S.isOpen(), true); assert.deepEqual(calls, [{ panel: true, tile: chatsTile }], 'hold: the Chats tile');
  fire(h.tile, 'pointerup', { clientX: 50, clientY: 880 });
});

// Double-tap Chats for Inbox (wizard-ux issue 2373, on for everyone). Each tap is a finger down and its click; `at`
// the finger-down time stamp. Browser proof: tests/qa-chats-double-tap.cjs.
const tap = (h, at, t = h.tile) => { fire(t, 'pointerdown', { timeStamp: at, isPrimary: true }); fire(t, 'pointerup', { timeStamp: at + 40 }); return fire(t, 'click', { timeStamp: at + 45 }); };

test('2373: from Sent, a tag or Archived a double tap shows Inbox at the top with no menu left open', () => {
  for (const from of ['sent', '#philosopher', 'archived']) {
    const h = shell(); h.setCur(from);
    tap(h, 1000); assert.equal(h.S.isOpen(), false, 'the first tap waits (issue 3082)');
    const r = tap(h, 1150);
    assert.equal(r.stopped, true); assert.equal(h.S.isOpen(), false, from + ': no menu');
    h.runTimers(); assert.equal(h.S.isOpen(), false, from + ': the menu never comes');
    assert.deepEqual(h.calls.go, ['inbox'], from + ': Inbox'); assert.equal(h.scroller.scrollTop, 0, from + ': scrolled to the top');
    assert.equal(h.chatState.listPlace, null, 'the old list place is not put back');
  }
});

test('2373: on Inbox a double tap only scrolls to the top; a search or filter is cleared', () => {
  const h = shell();
  tap(h, 1000); tap(h, 1100); h.runTimers();
  assert.deepEqual(h.calls.go, [], 'Inbox stays Inbox'); assert.equal(h.scroller.scrollTop, 0); assert.equal(h.S.isOpen(), false); assert.equal(h.calls.clear, 0, 'nothing else changes');
  const q = shell({ list: { q: 'garden', tsearch: true } });
  tap(q, 1000); tap(q, 1100); q.runTimers();
  assert.equal(q.calls.clear, 1, 'the search goes'); assert.equal(q.chatState.q, ''); assert.equal(q.chatState.tsearch, false);
});

test('2373: from another section the first tap goes to Chats as before, the second lands on Inbox', () => {
  const h = shell({ current: 'home' }); h.setCur('sent');
  assert.equal(tap(h, 1000).stopped, false, 'the first tap goes on to the sections bar (Chats opens)');
  h.setSection('chats'); // (app-sections.js went to Chats)
  tap(h, 1200); h.runTimers(); // (the window passed: no third tap)
  assert.deepEqual(h.calls.go, ['inbox']); assert.equal(h.S.isOpen(), false); assert.equal(h.scroller.scrollTop, 0);
});

test('2373: slow taps keep today\'s behaviour; a third quick tap is New chat (issue 2994), not a second Inbox', () => {
  const slow = shell(); slow.setCur('sent');
  tap(slow, 1000); slow.runTimers(); tap(slow, 1500); slow.runTimers();
  assert.equal(slow.S.isOpen(), false, 'two slow taps: open, then close'); assert.deepEqual(slow.calls.go, []);
  const three = shell(); three.setCur('sent');
  tap(three, 1000); tap(three, 1100); three.runTimers(); assert.deepEqual(three.calls.go, ['inbox']);
  tap(three, 1200); assert.equal(three.calls.go.length, 1, 'a third quick tap is no second jump'); assert.equal(three.calls.newDraft, 1);
});

test('2373: main versus routed agents (host-profile, container, restricted): an agent\'s list goes back to the main Inbox, an open chat of any agent closes onto it (issue 2564)', () => {
  for (const [agent, kind] of [['hermes', 'main'], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']]) {
    const view = kind === 'main' ? 'sent' : '#@agent:' + agent;
    const h = shell({ views: ['inbox', 'sent', 'archived', '#@agent:host-ops', '#@agent:box', '#@agent:locked'] }); h.setCur(view);
    tap(h, 1000); tap(h, 1100); h.runTimers();
    assert.deepEqual(h.calls.go, ['inbox'], kind + ': its list -> the main Inbox'); assert.equal(h.scroller.scrollTop, 0, kind);
    const t = shell({ thread: { id: 'qa-' + agent, agent, kind } }); t.setCur(view);
    tap(t, 1000); tap(t, 1100); t.runTimers();
    assert.equal(t.w.thread, null, kind + ': its open chat closes'); assert.deepEqual(t.calls.go, ['inbox'], kind); assert.equal(t.S.isOpen(), false, kind + ': no menu left'); assert.equal(t.scroller.scrollTop, 0, kind);
  }
});

// owner-correction: humanitylabs-org/wizard-ux#2564 · 2026-12-08 · "So double tap for inbox is not working for me."
test('2564: from an open chat a double tap closes it as Back does and shows Inbox at the top', () => {
  for (const from of ['inbox', 'sent', '#philosopher']) {
    const h = shell({ thread: 'qa-read' }); h.setCur(from);
    tap(h, 1000); tap(h, 1200); h.runTimers();
    assert.equal(h.calls.back, 1, from + ': the chat is left the way Back leaves it'); assert.equal(h.w.thread, null);
    assert.deepEqual(h.calls.go, from === 'inbox' ? [] : ['inbox'], from); assert.equal(h.scroller.scrollTop, 0, from + ': at the top'); assert.equal(h.S.isOpen(), false);
  }
  const stay = shell({ thread: 'qa-incognito', leave: false }); stay.setCur('sent'); // (Incognito asks before it closes)
  tap(stay, 1000); tap(stay, 1200); stay.runTimers();
  assert.equal(stay.w.thread, 'qa-incognito', 'a chat that asks first stays'); assert.deepEqual(stay.calls.go, [], 'and nothing moves under it');
});

test('2564: a phone-paced double tap (up to 450 ms finger-down to finger-down) counts; slower is two taps', () => {
  for (const gap of [150, 300, 420, 449]) {
    const h = shell(); h.setCur('sent'); tap(h, 1000); tap(h, 1000 + gap); h.runTimers();
    assert.deepEqual(h.calls.go, ['inbox'], gap + ' ms: Inbox'); assert.equal(h.S.isOpen(), false);
  }
  const slow = shell(); slow.setCur('sent'); tap(slow, 1000); slow.runTimers(); tap(slow, 1460); slow.runTimers();
  assert.deepEqual(slow.calls.go, [], '460 ms: two taps (menu, then closed)'); assert.equal(slow.S.isOpen(), false);
});

test('2564: a quick tap whose finger-up comes in after the hold timer (a busy phone) is still a tap', () => {
  // From Chats on Sent: the first tap opens the menu; the second finger goes down, the page is busy, the hold timer runs
  // before the finger-up is handled. By the touch's own times it was a 40 ms tap: the double tap still lands on Inbox.
  const h = shell(); h.setCur('sent');
  tap(h, 1000); assert.equal(h.S.isOpen(), false, '(the first tap waits, issue 3082)');
  fire(h.tile, 'pointerdown', { timeStamp: 1200, isPrimary: true }); h.runTimers();
  fire(h.tile, 'pointerup', { timeStamp: 1240 });
  const r = fire(h.tile, 'click', { timeStamp: 1245 }); h.runTimers();
  assert.equal(r.stopped, true); assert.deepEqual(h.calls.go, ['inbox']); assert.equal(h.S.isOpen(), false);
  // From Home the late timer even opened the hold menu: it goes again, and a lone quick tap on Chats opens the tap menu.
  const one = shell(); one.setCur('sent');
  fire(one.tile, 'pointerdown', { timeStamp: 5000, isPrimary: true }); one.runTimers(); assert.equal(one.S.isOpen(), true, '(the late hold timer)');
  fire(one.tile, 'pointerup', { timeStamp: 5060 });
  fire(one.tile, 'click', { timeStamp: 5065 }); one.runTimers();
  assert.equal(one.S.isOpen(), true, 'a single quick tap on Chats: its menu, as a tap'); assert.equal(one.sheet.dataset.how, 'tap');
  // A real hold (the finger up 600 ms later) is still the hold.
  const hold = shell(); hold.setCur('sent');
  fire(hold.tile, 'pointerdown', { timeStamp: 1000, isPrimary: true }); hold.runTimers(); hold.setHot('archived');
  fire(hold.tile, 'pointerup', { timeStamp: 1600, clientX: 200, clientY: 650 });
  assert.deepEqual(hold.calls.go, ['archived'], 'hold, slide, let go: picks');
});

// App chats list (wizard-ux issue 2584): the title menu of an app's chats list over its
// app (a hosted window with an app filter) switches that list's own view there, never the main Chats window's, and
// never jumps to the Chats section. The main list's title keeps today's path.
test('an app\'s chats list: its title menu switches its own view over the app, not main Chats', () => {
  const h = shell({ current: 'home' });
  const app = { id: 'app', app: 'frame', thread: null };
  assert.equal(h.S.open('title', { w: app }), true);
  assert.equal(h.S.pick('sent'), true);
  assert.deepEqual(h.calls.goWin, ['app'], 'the app list\'s own window');
  assert.deepEqual(h.calls.sections, [], 'no jump to the Chats section');
  // The menu closed: the next pick is main Chats' again.
  assert.equal(h.S.open('tap'), true);
  h.S.pick('archived');
  assert.deepEqual(h.calls.goWin, ['app', 'c'], 'then main Chats as before');
  assert.deepEqual(h.calls.sections, ['chats']);
});

// wizard-ux issue 3082 (James, 17 Dec 2026: "the single tap should wait however many milliseconds to confirm it's not a
// double tap or a triple tap before displaying the pop-up"): with Chats in front the menu (one tap) and Inbox (two taps)
// wait out the bar's double-tap window (WizCore.phoneBar.tapWait, core/phone-bar.js), so a double tap never shows the
// menu and a triple tap shows neither the menu nor Inbox before its New chat. `seen` is what each event left on screen.
const seen = (h, step) => ({ step, menu: h.S.isOpen(), view: h.S.view(), thread: h.w.thread });
const taps = (h, times) => { const out = []; for (const at of times) { fire(h.tile, 'pointerdown', { timeStamp: at, isPrimary: true }); out.push(seen(h, at + ' down')); fire(h.tile, 'pointerup', { timeStamp: at + 40 }); fire(h.tile, 'click', { timeStamp: at + 45 }); out.push(seen(h, at + ' click')); } return out; };

test('3082: the bar\'s tapWait runs a waiting tap once the window since its finger-down has passed; the next finger-down drops it', () => {
  const timers = [], set = (f, ms) => { timers.push({ f, ms }); return timers.length; }, clear = id => { if (timers[id - 1]) timers[id - 1].f = null; };
  const B = barTaps(set, clear), t = B.tapWait(), ran = [];
  assert.equal(B.DBL_MS, 450);
  t.down({ timeStamp: 1000 }); t.later({ timeStamp: 1045 }, () => ran.push('one'));
  assert.equal(timers.at(-1).ms, 405, 'the rest of the window, by the events\' own times'); assert.equal(t.pending(), true);
  t.down({ timeStamp: 1200 }); assert.equal(t.pending(), false, 'a second finger-down drops it'); assert.equal(t.double(), true);
  timers.splice(0).forEach(x => x.f?.()); assert.deepEqual(ran, [], 'dropped: never runs');
  t.down({ timeStamp: 5000 }); t.later({ timeStamp: 5600 }, () => ran.push('late'));
  assert.equal(timers.at(-1).ms, 0, 'a click a busy phone got after the window: at once'); timers.splice(0).forEach(x => x.f?.()); assert.deepEqual(ran, ['late']);
  t.later({ timeStamp: 6000 }, () => ran.push('x')); assert.equal(t.cancel(), true); assert.equal(t.cancel(), false);
});

test('3082: one tap opens the menu only after the double-tap window; a second finger-down inside it cancels the menu', () => {
  const h = shell(); h.setCur('sent');
  const s = taps(h, [1000]);
  assert.ok(s.every(x => !x.menu), 'no menu while the window runs ' + JSON.stringify(s));
  h.runTimers(); assert.equal(h.S.isOpen(), true, 'the window passed: the menu'); assert.equal(h.sheet.dataset.how, 'tap');
  // (a tap with it up closes it at once, no wait)
  taps(h, [3000]); assert.equal(h.S.isOpen(), false, 'a tap with the menu up closes it at once');
  const c = shell(); c.setCur('sent');
  taps(c, [1000]); fire(c.tile, 'pointerdown', { timeStamp: 1300, isPrimary: true }); c.runTimers();
  assert.equal(c.S.isOpen(), true, '(the finger held: the hold menu, as before)'); assert.equal(c.sheet.dataset.how, 'hold');
});

test('3082: a double tap never shows the menu; Inbox comes once the second tap\'s window has passed', () => {
  for (const from of ['sent', '#philosopher', 'archived']) {
    const h = shell(), opens = []; h.setCur(from);
    h.ctx.window.WizCore.phoneSections = { ...h.ctx.window.WizCore.phoneSections, menu: (n, open) => opens.push(open) };
    const s = taps(h, [1000, 1180]);
    assert.ok(s.every(x => !x.menu && x.view === from), from + ': nothing shows during the taps ' + JSON.stringify(s));
    h.runTimers();
    assert.deepEqual(opens, [], from + ': the menu never opened'); assert.equal(h.S.view(), 'inbox', from + ': Inbox'); assert.equal(h.scroller.scrollTop, 0);
  }
});

test('3082: Back (or another section) before a double tap\'s window ran out drops its Inbox: it never pulls back to Chats', () => {
  const h = shell(); h.setCur('sent');
  taps(h, [1000, 1180]); h.setSection('home'); // (Android Back: app-back.js went Home)
  h.runTimers();
  assert.deepEqual(h.calls.sections, [], 'stays Home'); assert.deepEqual(h.calls.go, [], 'and Chats is left as it was');
});

test('3082: a triple tap goes straight to New chat: no menu and no Inbox step shows first (from a list and from an open chat)', () => {
  for (const thread of [null, 'qa-read']) {
    const h = shell({ thread }), opens = []; h.setCur('sent');
    h.ctx.window.WizCore.phoneSections = { ...h.ctx.window.WizCore.phoneSections, menu: (n, open) => opens.push(open) };
    const s = taps(h, [1000, 1180, 1360]);
    const before = s.slice(0, -1), last = s.at(-1);
    assert.ok(before.every(x => !x.menu && x.view === 'sent' && x.thread === thread), (thread || 'list') + ': neither the menu nor Inbox before the third tap ' + JSON.stringify(s));
    assert.equal(last.thread, '__new__', 'the third tap: New chat'); assert.equal(h.calls.newDraft, 1);
    h.runTimers(); assert.deepEqual(opens, [], 'the menu never opened'); assert.equal(h.w.thread, '__new__', 'nothing waiting comes after it');
    assert.equal(h.S.view(), 'inbox', 'behind it the list is on Inbox, as after the pair before (Back lands there)');
    assert.equal(h.calls.vib.length, 1, 'one buzz, the New chat\'s');
  }
});
