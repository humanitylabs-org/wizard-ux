// Alerts look like alerts (humanitylabs-org/wizard-ux#2867, switch wizard/alert-labels, off by default; James, 13 Dec
// 2026: alert pushes and Inbox alert threads read like Archimedes writing to him). Runs the real code:
//   - web/core/notif-bell.js WosBell.alertLabel: what an alert is and where it came from (the same table as the Android
//     push's sub-text, AppNotifyPolicyTest.anAlertsPushNamesItAndItsSourceOnlyWithTheSwitchOn);
//   - the Inbox row (core/chats-inboxrows.js ibNoteRow) and the classic list row (core/chats-notes.js noteRow): off,
//     byte-identical to origin/main; on, an "Alert" chip and the real source where the bell and the agent's name were;
//   - the quote above a chat started from an alert (core/skin-host-tweaks.js inbox.reply, core/chats-tracker.js
//     replyCard): "From alert: <source> · <title>";
//   - core/android-relay.js tells the Android app the switch's state.
// Browser proof: tests/qa-alert-labels.cjs. Run: node --test tests/alert-labels.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { core } from './fixtures/notification-levels.mjs';
import { withWebParts } from './fixtures/web-parts.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';

const SWITCH = 'wizard/alert-labels';
const read = f => withWebParts(fs.readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'));
const mainSrc = f => { try { return withWebParts(execFileSync('git', ['show', 'origin/main:web/' + f], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch (_) { return null; } };
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clip = (t, n) => String(t).slice(0, n);

// The real notif-bell.js, with the switch on or off on <html data-tweaks>.
function bell(on) {
  const root = { dataset: { tweaks: on ? 'wizard/desktop-chats ' + SWITCH : 'wizard/desktop-chats' } };
  const ctx = core({
    WosSkinHost: { inboxList: true }, CSS: { escape: s => s },
    localStorage: { getItem: () => null, setItem() {} }, WizCanOpen: () => true,
    WizCore: { apps: () => ({ APPS: [] }), backendApps: () => [{ id: 'notifications', url: '/notifications/', name: 'Notifications' }], appMetadata: id => ({ 'wizard-mail': { name: 'Mail' } })[id] },
    document: { querySelectorAll: () => [], addEventListener() {}, hidden: false, documentElement: root },
    location: { origin: 'https://wizard.test' }, addEventListener() {}, dispatchEvent: () => true,
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout: () => 0, setInterval: () => 0, fetch: async () => ({ ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) }),
  });
  return { B: ctx.WosBell, root };
}

// Agent note, cron result, System notice, app alert, reminder, message app, chat reply.
const N = {
  agent: { id: 'n-agent', title: 'Disk almost full', message: 'Disk is 92% full.', time: 100, source: 'agent', tags: [], priority: 3 },
  cron: { id: 'n-cron', title: 'Firecrawl credit watch', message: 'Credits low.', time: 99, source: 'cron', tags: ['cron'], priority: 3 },
  sys: { id: 'n-sys', title: 'App updates need a look', message: 'Two apps wait.', time: 98, source: 'agent', tags: [], priority: 3 },
  app: { id: 'n-mail', title: 'Mail keeps crashing', message: 'Restarted twice.', time: 97, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3 },
  reminder: { id: 'n-rem', title: 'Call the bank', message: 'You asked to be reminded.', time: 96, source: 'agent', tags: ['reminder'], priority: 3 },
  dm: { id: 'n-dm', title: 'Carlos', message: 'See you at 5', time: 95, app: 'messenger', appName: 'Messenger', tags: [], priority: 3 },
  reply: { id: 'n-reply', title: 'Archimedes', message: 'Done.', time: 94, tags: ['app:chats', 'chat-reply'], from: 'chats', priority: 3 },
};

test('WosBell.alertLabel names each alert and its source, never the agent; chat replies and messages are not alerts', () => {
  const { B } = bell(true);
  assert.equal(B.alertLabelsOn(), true);
  assert.deepEqual({ ...B.alertLabel(N.agent) }, { word: 'Alert', source: 'Notifications' });
  assert.deepEqual({ ...B.alertLabel(N.cron) }, { word: 'Alert', source: 'Scheduled job' });
  assert.deepEqual({ ...B.alertLabel(N.sys) }, { word: 'Alert', source: 'App updates' });
  assert.deepEqual({ ...B.alertLabel({ ...N.agent, title: 'Restart needed', tags: ['wizard-system', 'wizard-updates'] }) }, { word: 'Alert', source: 'Wizard updates' });
  assert.deepEqual({ ...B.alertLabel(N.app) }, { word: 'Alert', source: 'Mail' });
  assert.deepEqual({ ...B.alertLabel(N.reminder) }, { word: 'Reminder', source: '' });
  assert.deepEqual({ ...B.alertLabel({ ...N.agent, title: 'Reminder: call the bank' }) }, { word: 'Reminder', source: '' });
  assert.equal(B.alertLabel(N.dm), null, 'a message app keeps its sender');
  assert.equal(B.alertLabel(N.reply), null, 'an agent reply keeps its agent name');
  assert.equal(bell(false).B.alertLabelsOn(), false, 'off by default');
});

// The real noteAlert (chats-notes.js) with WosBell's real alertLabel and the switch as given.
function noteAlertOf(on) {
  const notes = read('core/chats-notes.js'), { B } = bell(on);
  return runRecording(`${block(notes, '  function noteAlert(it) {')}\nthis.f = noteAlert;`, { esc, clip, window: { WosBell: B } }).f;
}
const base = () => ({ WizCore: { alertCards: { chips: () => [] } } });
function ibRowOf(src, noteAlert) {
  const ctx = { ...base(), esc, ibSoloNames: () => false, clip, ago: () => '2h', noteAt: i => i.time * 1000, notePlain: t => String(t || ''), noteSrcName: () => 'Archimedes',
    ibRow: x => x, ibMark: () => '', ibTiAv: e => `<av>${e}</av>`, ibWosDisc: (f, e) => `<disc>${f}${e}</disc>`, ibTopic: () => '', ibTiCls: f => 'ti-' + f, IB_BELL: '<bell/>',
    window: { WizChatsListModel: { notificationRow: () => ({ rank: 3 }) } }, ...(noteAlert ? { noteAlert } : {}) };
  return runRecording(`${between(src, '  const ibNoteTitle = ', '\n')}\n${block(src, '  function ibNoteRow(it) {')}\nthis.r = ibNoteRow;`, ctx).r;
}

test('Inbox rows: off, exactly as origin/main draws them; on, an Alert chip and the source instead of the agent\'s name', () => {
  const now = read('core/chats-inboxrows.js'), main = mainSrc('core/chats-inboxrows.js');
  const off = ibRowOf(now, noteAlertOf(false)), on = ibRowOf(now, noteAlertOf(true));
  const all = Object.values(N), group = { ...N.cron, group: 'cron', items: [N.cron, { ...N.cron, id: 'n-cron2', time: 90 }] };
  if (main) { const before = ibRowOf(main); for (const it of [...all, group]) assert.equal(JSON.stringify(off(it)), JSON.stringify(before(it)), `off: ${it.id} unchanged`); }
  const a = on(N.agent);
  assert.equal(a.from, '<span class="ch-al-chip">Alert</span>Notifications', 'the agent\'s note: Alert · Notifications, not Archimedes');
  assert.ok(!a.from.includes('Archimedes'));
  assert.match(a.open, /aria-label="Alert from Notifications: Disk almost full"/);
  assert.equal(on(N.cron).from, '<span class="ch-al-chip">Alert</span>Scheduled job');
  assert.equal(on(N.app).from, '<span class="ch-al-chip">Alert</span>Mail');
  assert.equal(on(N.reminder).from, '<span class="ch-al-chip">Reminder</span>'); assert.match(on(N.reminder).open, /aria-label="Reminder from Reminders: Call the bank"/, 'a reminder never names the agent');
  const g = on(group);
  assert.equal(g.title, '2 alerts from Scheduled job'); assert.equal(g.from, '<span class="ch-al-chip">Alert</span>', 'a pile: the chip, its title names the source');
  assert.equal(on(N.dm).from, off(N.dm).from, 'a message app\'s row is unchanged');
  // A group that folds a scheduled job's result with an agent note (both Notifications') never claims one source.
  const mixed = on({ ...N.cron, group: 'notifications', items: [N.cron, N.agent] });
  assert.equal(mixed.title, '2 alerts from Notifications'); assert.match(mixed.open, /Alert from Notifications: 2 waiting/);
});

test('the classic list row (chats-notes.js noteRow): off unchanged; on, the chip and the source on its sender line', () => {
  const rowOf = (src, on) => {
    const ctx = { ...base(), esc, clip, ago: () => '2h', noteIcon: () => '', window: { WizChatsListModel: { notificationRow: () => ({ rank: 3 }) }, WizConfig: { agent: () => 'Archimedes' }, WosBell: bell(on).B } };
    const parts = [between(src, '  const noteSrcName = ', '\n'), between(src, '  const noteAt = ', '\n'), between(src, '  const notePlain = ', '\n'), between(src, '  const noteTitle = ', '\n'),
      between(src, '  const NOTE_BELL = ', '\n'), block(src, '  function noteInd(it) {'), src.includes('function noteAlert(') ? block(src, '  function noteAlert(it) {') : '', block(src, '  function noteRow(it) {'), 'this.r = noteRow;'];
    return runRecording(parts.join('\n'), ctx).r;
  };
  const now = read('core/chats-notes.js'), main = mainSrc('core/chats-notes.js');
  if (main) for (const it of Object.values(N)) assert.equal(rowOf(now, false)(it), rowOf(main, false)(it), `off: ${it.id} unchanged`);
  const doc = createDocument(); doc.body.innerHTML = rowOf(now, true)(N.agent);
  assert.equal(doc.querySelector('.ch-chan-line .ch-al-chip')?.textContent, 'Alert');
  assert.equal(doc.querySelector('.ch-chan-line')?.textContent, 'AlertNotifications');
  assert.equal(doc.querySelector('.ch-chan-line .ch-al-mk'), null, 'the chip replaces the bell');
  assert.ok(!doc.body.innerHTML.includes('Archimedes'));
});

test('a chat started from an alert quotes it as "From alert: <source> · <title>"; off, as before', () => {
  const host = read('core/skin-host-tweaks.js');
  const replyFn = on => {
    const drafts = [];
    const { B } = bell(on); const items = Object.fromEntries(Object.values(N).map(i => [i.id, i]));
    const W = { WosBell: { item: id => items[id], alertLabelsOn: B.alertLabelsOn, alertLabel: B.alertLabel } };
    const ctx = { window: W, a: { dead: false }, skinHostVars: { shell: { contextDraft: (k, r, w) => { drafts.push([k, r.title, w]); return true; } } } };
    const f = runRecording(`this.o = { ${block(host, '      reply(id, words = \'\') {')} };`, ctx).o;
    return id => { f.reply(id, 'Resolve'); return drafts.at(-1); };
  };
  const on = replyFn(true), off = replyFn(false);
  assert.deepEqual(on('n-cron'), ['notifications:n-cron', 'From alert: Scheduled job · Firecrawl credit watch', 'Resolve']);
  assert.deepEqual(on('n-agent')[1], 'From alert: Notifications · Disk almost full');
  assert.deepEqual(on('n-mail')[1], 'From alert: Mail · Mail keeps crashing');
  assert.deepEqual(on('n-rem')[1], 'From reminder: Call the bank');
  assert.deepEqual(off('n-cron')[1], 'Firecrawl credit watch'); assert.deepEqual(off('n-mail')[1], 'Mail: Mail keeps crashing');

  // The quote card in the thread: "From alert" as the chip, the rest as its title; off, the title as text.
  const tracker = read('core/chats-tracker.js');
  const card = on2 => runRecording(`${block(tracker, '  function replyCard(r) {')}\nthis.c = replyCard;`,
    { esc, clip, KIT: { reply: { preview: r => r.message } }, WosBell: { alertLabelsOn: () => on2 } }).c;
  const r = { title: 'From alert: Scheduled job · Firecrawl credit watch', message: 'Credits low.' };
  const doc = createDocument(); doc.body.innerHTML = card(true)(r);
  assert.equal(doc.querySelector('.ch-rq b .ch-al-chip')?.textContent, 'From alert');
  assert.equal(doc.querySelector('.ch-rq b')?.textContent, 'From alertScheduled job · Firecrawl credit watch');
  doc.body.innerHTML = card(false)(r); assert.equal(doc.querySelector('.ch-al-chip'), null);
});

test('Have <agent> handle all: the one chat quotes them as "From alert: <source> · N alerts"; off, as before', () => {
  const drafts = read('core/chats-drafts.js');
  const handleAll = (on, item, deck) => {
    let got = null;
    const ctx = { W: { w: {} }, owner: x => x, notifOf: () => ({ id: item.id, item, acts: ['resolve'] }), noteDeck: () => deck, noteSrcName: () => 'Archimedes',
      noteTitle: i => i.title, vib() {}, KIT: { drafts: { setReply: (k, rp) => { got = rp; return true; } } }, window: { WosBell: bell(on).B, WosSkinHost: { inboxAct() {} } } };
    assert.equal(runRecording(`${block(drafts, '  function notifHandleAll(wid, nid) {')}\nthis.f = notifHandleAll;`, ctx).f('w', item.id), true);
    return got.title;
  };
  const cron2 = { ...N.cron, id: 'n-cron2', time: 90 }, rem2 = { ...N.reminder, id: 'n-rem2' };
  assert.equal(handleAll(true, N.cron, [N.cron, cron2]), 'From alert: Scheduled job · 2 alerts');
  assert.equal(handleAll(true, N.reminder, [N.reminder, rem2]), 'From reminder: 2 reminders');
  assert.equal(handleAll(false, N.cron, [N.cron, cron2]), '2 alerts from Archimedes');
  assert.equal(handleAll(true, N.cron, [N.cron, N.agent]), 'From alert: Notifications · 2 alerts', 'mixed sources: no one source is claimed');
});

test('the main page tells the Android app the switch\'s state, once per change; app windows and old apps are left alone', () => {
  const run = ({ session = '', native = true } = {}) => {
    const calls = [], timers = [], winListeners = {}; let on = false;
    const root = { dataset: { tweaks: '' }, setAttribute() {} };
    const c = { URL, URLSearchParams, console, JSON, Date, Proxy, Reflect, location: new URL('https://wizard.example/wizard-os-home/' + (session ? '?app-session=' + session : '')),
      document: { readyState: 'complete', hidden: false, documentElement: root, body: { appendChild() {} }, querySelectorAll: () => [], createElement: () => ({}), getElementById: () => null, addEventListener() {} },
      MutationObserver: class { observe() {} }, navigator: {}, dispatchEvent() {}, CustomEvent: class {}, localStorage: { getItem: () => null, setItem() {} },
      setInterval() {}, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, addEventListener: (n, f) => (winListeners[n] ||= []).push(f),
      WosBell: { alertLabelsOn: () => on } };
    c.window = c; c.WizCore = { apps: () => ({ APPS: [], APP: {} }) };
    if (native) c.WizardOSNative = { appNotifySwitch() {}, alertLabelsSwitch: v => calls.push(v) };
    vm.createContext(c);
    for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), c);
    const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
    const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
    return { calls, experience, settle, set: v => { on = v; } };
  };
  const f = run();
  f.experience(); f.settle(); assert.deepEqual(f.calls, [false], 'off: the app keeps its default (off)');
  f.set(true); f.experience(); f.experience(); assert.deepEqual(f.calls, [false, true], 'on: told once');
  f.set(false); f.experience(); assert.deepEqual(f.calls, [false, true, false]);
  const w = run({ session: 'wizard-health' }); w.set(true); w.experience(); w.settle(); assert.deepEqual(w.calls, []);
  assert.doesNotThrow(() => { const g = run({ native: false }); g.experience(); g.settle(); });
});

// Agent parity (main vs routed): alerts are Notifications items, shown in the main agent's Chats only; a window pinned to
// a routed agent (host-profile, container, restricted) never opens one (the real notifOf refuses it), so no chip and
// no From alert quote is drawn there by this feature. A chat started from an alert is a main-agent chat; its sent
// message's quote card is the one shared renderer (chats-tracker.js replyCard), drawn the same for every kind.
for (const kind of ['main', 'host-profile', 'container', 'restricted']) test(`parity (${kind}): alert threads open only in the main agent's window; the From alert card is drawn the same`, () => {
  const drafts = read('core/chats-drafts.js'), tracker = read('core/chats-tracker.js');
  const agent = kind === 'main' ? '' : `parity-${kind}`;
  const ctx = { KIT: { drafts: { get: () => ({ reply: { key: 'notifications:n-cron' } }) } }, winAgent: w => w.agent,
    window: { WosSkinHost: { inboxThreads: () => true }, WosBell: { item: id => Object.values(N).find(i => i.id === id) }, WizCanOpen: () => false } };
  const notifOf = runRecording(`${between(drafts, '  const NOTIF_KEY = ', '\n')}\n${block(drafts, '  function notifOf(w) {')}\nthis.f = notifOf;`, ctx).f;
  const n = notifOf({ thread: '__new__', agent });
  if (kind === 'main') assert.equal(n?.id, 'n-cron'); else assert.equal(n, null, `${kind}: no alert thread`);
  const card = runRecording(`${block(tracker, '  function replyCard(r) {')}\nthis.c = replyCard;`, { esc, clip, KIT: { reply: { preview: r => r.message } }, WosBell: { alertLabelsOn: () => true } }).c;
  const doc = createDocument(); doc.body.innerHTML = card({ title: 'From alert: Scheduled job · Firecrawl credit watch', message: 'Credits low.' });
  assert.equal(doc.querySelector('.ch-rq b .ch-al-chip')?.textContent, 'From alert', `${kind}: the same card`);
});
