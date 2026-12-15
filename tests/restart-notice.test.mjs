// humanitylabs-org/wizard-os#1650 (switch wizard/restart-notice): a restart the box announced reads as a restart, not
// as "Reconnecting…": who, why, about how long and the time so far; an unplanned drop says since when and offers the
// Troubleshooter only after a few minutes; once back, one line says so. With the switch off nothing changes.
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withWebParts } from './fixtures/web-parts.mjs';

const source = readFileSync(new URL('../web/core/status.js', import.meta.url), 'utf8');
const SWITCH = 'wizard/restart-notice';

function setup({ on = true, store = new Map(), shellWindows = true, clockAt = Date.UTC(2026, 11, 15, 9, 20, 0) } = {}) {
  const events = {}, timers = new Map(), nodes = new Map();
  let tid = 0, clock = clockAt;
  const element = () => ({ classList: { toggle() {} }, dataset: {}, handlers: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(name, fn) { this.handlers[name] = fn; }, appendChild(el) { nodes.set(el.id, el); } });
  const L = { ok: true, at: 1, error: '', sessions: [], listeners: [], refresh() {}, onChange(fn) { this.listeners.push(fn); }, emit() { this.listeners.forEach(fn => fn()); } };
  const root = element(); if (on) root.dataset.tweaks = `wizard/other ${SWITCH}`;
  const ctx = {
    navigator: { onLine: true },
    document: { hidden: false, body: element(), documentElement: root, getElementById(id) { return nodes.get(id); }, createElement: element, addEventListener(name, fn) { (events['doc:' + name] ||= []).push(fn); } },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    addEventListener(name, fn) { (events[name] ||= []).push(fn); },
    setTimeout(fn, ms = 0) { timers.set(++tid, { fn, at: clock + ms }); return tid; }, clearTimeout(id) { timers.delete(id); }, setInterval() {}, clearInterval() {},
    fetch: async () => { throw new Error('unreachable'); }, console,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } },
    WizConfig: { agent: () => 'Oscar' },
  };
  ctx.window = ctx; ctx.WizLive = L;
  ctx.WizReach = { opened: 0, auto: 0, failure: () => ({ message: 'Checking the connection to Wizard.', short: 'Reconnecting…' }), open(o) { this.opened++; if (o?.auto) this.auto++; }, async checks() { return null; } };
  if (shellWindows) ctx.WizOpenApp = () => true;
  runWithChatsModel(source, ctx); ctx.WizCore.status.attach({});
  const h = {
    ctx, L, store,
    html: () => nodes.get('wxBanners')?.innerHTML || '',
    // The visible text: every character outside a tag (a plain scan, not a sanitiser).
    text: () => { let out = '', inTag = false; for (const ch of h.html()) { if (ch === '<') inTag = true; else if (ch === '>') inTag = false; else if (!inTag) out += ch; } return out; },
    event(name, detail) { (events[name] || []).forEach(fn => fn({ detail })); },
    notice(n) { h.event('wos:restart-notice', n); },
    advance(ms) {
      const end = clock + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); clock = Math.max(clock, due[1].at); due[1].fn();
      }
      clock = end; ctx.WizCore.status.refresh();
    },
    down() { L.ok = false; L.error = 'offline'; L.errorAt = clock; L.emit(); },
    up() { L.ok = true; L.error = ''; L.at = clock; L.emit(); },
  };
  return h;
}
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
const NOTICE = { what: 'system', reason: 'System update', expect_s: 120, at: '2026-12-15T09:20:00.000Z' };

test('switch on: a planned restart says who, why and about how long, counts the time, and says when it is back', async () => {
  const h = setup();
  h.notice(NOTICE);
  // Shown at once, while the box still answers: nothing waits for the connection grace.
  assert.match(h.text(), /Oscar is restarting · System updateUsually back in about 2 min · 0:00/);
  assert.match(h.html(), /data-wxnet="restarting"/);
  assert.doesNotMatch(h.text(), /Reconnecting/);
  assert.ok(h.store.get('wos.restart-notice.v1'), 'kept on this device for while the box is gone');
  h.down();
  h.advance(45e3);
  assert.match(h.text(), /Oscar is restarting · System updateUsually back in about 2 min · 0:45/);
  h.advance(30e3); await flush();
  assert.match(h.text(), /1:15$/);
  assert.doesNotMatch(h.html(), /data-wxtroubleshoot/, 'no Troubleshoot while the restart is on time');
  assert.equal(h.ctx.WizReach.auto, 0, 'the Troubleshooter does not pop up for a planned restart');
  h.advance(45e3); h.up();
  assert.match(h.text(), /^✓Back after a restart \(system update, 2 min\)$/);
  assert.equal(h.store.has('wos.restart-notice.v1'), false);
  h.advance(8100);
  assert.equal(h.html(), '', 'the line goes by itself');
  // A late health read of the same notice does not start it again.
  h.notice(NOTICE);
  assert.equal(h.html(), '');
});

test('switch on: a restart that runs long says so and offers the Troubleshooter', async () => {
  const h = setup();
  h.notice({ ...NOTICE, expect_s: 60 });
  h.down();
  h.advance(150e3); await flush();
  assert.doesNotMatch(h.html(), /data-wxtroubleshoot/);
  h.advance(40e3); await flush(); h.advance(10); await flush();
  assert.match(h.text(), /Oscar is restarting · System update.*Taking longer than usual · 3:10/);
  assert.match(h.html(), /<button type="button" data-wxtroubleshoot[^>]*>Troubleshoot<\/button>/);
  assert.equal(h.ctx.WizReach.auto, 1, 'now it may pop up');
});

test('switch on: an unplanned drop says since when and offers the Troubleshooter only after a few minutes', async () => {
  const h = setup();
  h.down();
  h.advance(8100);
  const since = new Date(Date.UTC(2026, 11, 15, 9, 20, 0)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  assert.equal(h.text(), `Can’t reach your server since ${since} · retrying`);
  assert.doesNotMatch(h.html(), /data-wxtroubleshoot/);
  h.advance(90e3); await flush(); h.advance(10); await flush();
  assert.equal(h.ctx.WizReach.auto, 0, 'no pop-up after one minute');
  h.advance(90e3); await flush(); h.advance(10); await flush();
  assert.match(h.html(), /data-wxtroubleshoot/, 'offered after three minutes');
  assert.equal(h.ctx.WizReach.auto, 1);
  h.up();
  assert.match(h.text(), /Back online/, 'an unplanned drop comes back as before');
});

test('switch on: the notice survives a reload while the box is gone', () => {
  const store = new Map();
  const a = setup({ store });
  a.notice(NOTICE); a.down(); a.advance(30e3);
  const b = setup({ store, clockAt: Date.UTC(2026, 11, 15, 9, 21, 0) });
  b.down(); b.advance(10);
  assert.match(b.text(), /Oscar is restarting · System updateUsually back in about 2 min · 1:00/);
});

test('switch on: a restart the box stays up for (Hermes) ends when the box drops the notice', () => {
  const h = setup();
  h.notice({ what: 'hermes', reason: 'Hermes update', expect_s: 60, at: '2026-12-15T09:30:00.000Z' });
  assert.match(h.text(), /Oscar is restarting · Hermes updateUsually back in about 1 min/);
  h.advance(40e3);
  h.notice(null);
  assert.match(h.text(), /Back after a restart \(Hermes update, 1 min\)/);
});

test('switch on: a WizardOS update is told as WizardOS updating while the agent answers (issue 2956)', () => {
  const h = setup();
  h.ctx.WosUpdates = { updating: true };
  h.event('wos:os-update');
  assert.match(h.text(), /^WizardOS is updatingUsually done in about 6 min · 0:00$/);
  h.notice(null);
  assert.match(h.text(), /WizardOS is updating/, 'a health read without a notice does not end an update');
  // The agent's health read fails during the update: now it is the agent restarting.
  h.event('wos:health-miss');
  assert.match(h.text(), /Oscar is restarting · WizardOS updateUsually back in about 6 min/);
  h.notice(null);
  assert.match(h.text(), /^WizardOS is updating/, 'answering again');
  h.advance(70e3);
  h.ctx.WosUpdates = { updating: false };
  h.event('wos:os-update');
  assert.match(h.text(), /Back after a restart \(WizardOS update, 1 min\)/, 'the agent was gone for part of it');
});

test('switch on: an update the agent stayed up through ends as "WizardOS updated"; a quick one says about 2 min', () => {
  const h = setup();
  h.ctx.WosUpdates = { updating: true, read: true, state: { installing: true, quick: true } };
  h.event('wos:os-update');
  assert.match(h.text(), /^WizardOS is updatingUsually done in about 2 min · 0:00$/);
  h.advance(70e3);
  h.ctx.WosUpdates = { updating: false, read: true, state: { installing: false } };
  h.event('wos:os-update');
  assert.match(h.text(), /^✓WizardOS updated \(1 min\)$/);
});

test('switch on: the clock counts from the App Manager\'s started_at, on every device (issue 2956)', () => {
  const clockAt = Date.UTC(2026, 11, 15, 6, 8, 0), started = Date.UTC(2026, 11, 15, 6, 5, 48) / 1000;
  const h = setup({ clockAt });
  h.ctx.WosUpdates = { updating: true, read: true, state: { installing: true, quick: false, started_at: started } };
  h.event('wos:os-update');
  assert.match(h.text(), /WizardOS is updatingUsually done in about 6 min · 2:12$/);
  // Another device with nothing stored opens a minute later: the same clock.
  const b = setup({ clockAt: clockAt + 60e3 });
  b.ctx.WosUpdates = { updating: true, read: true, state: { installing: true, started_at: started } };
  b.event('wos:os-update');
  assert.match(b.text(), /· 3:12$/);
  // A notice kept from before the App Manager said when it started moves to that start.
  const store = new Map();
  const c = setup({ store, clockAt });
  c.ctx.WosUpdates = { updating: true, read: true, state: { installing: true } };
  c.event('wos:os-update');
  assert.match(c.text(), /· 0:00$/);
  c.ctx.WosUpdates = { updating: false, read: false };
  const d = setup({ store, clockAt: clockAt + 5e3 });
  d.ctx.WosUpdates = { updating: true, read: true, state: { installing: true, started_at: started } };
  d.event('wos:os-update');
  assert.match(d.text(), /· 2:17$/);
});

test('switch on: a reload during an update keeps its clock when the health read beats the first updates read (issue 2956)', () => {
  const store = new Map(), clockAt = Date.UTC(2026, 11, 15, 6, 6, 0);
  const a = setup({ store, clockAt });
  a.ctx.WosUpdates = { updating: true, read: true, state: { installing: true } };
  a.event('wos:os-update'); a.advance(40e3);
  assert.match(a.text(), /· 0:40$/);
  const since = JSON.parse(store.get('wos.restart-notice.v1')).since;
  // The page reloads: os-updates.js has not read the App Manager yet, and /wizard/health answers with no notice.
  const r = setup({ store, clockAt: clockAt + 45e3 });
  r.ctx.WosUpdates = { updating: false, read: false };
  r.notice(null);
  assert.match(r.text(), /^WizardOS is updatingUsually done in about 6 min · 0:45$/, 'not ended before the updates status is known');
  assert.doesNotMatch(r.text(), /Back after a restart|WizardOS updated/);
  r.advance(3e3);
  r.ctx.WosUpdates = { updating: true, read: true, state: { installing: true } };
  r.event('wos:os-update');
  assert.match(r.text(), /· 0:48$/, 'the clock goes on from where it was');
  assert.equal(JSON.parse(store.get('wos.restart-notice.v1')).since, since);
  // With no os-updates.js at all, the stored update ends on a health read only after a minute.
  const s = setup({ store, clockAt: clockAt + 50e3 });
  s.notice(null);
  assert.match(s.text(), /WizardOS is updating/);
  s.advance(61e3); s.notice(null);
  assert.match(s.text(), /WizardOS updated/);
});

test('switch off: a notice changes nothing, stores nothing, and the drop reads as before', async () => {
  const h = setup({ on: false });
  h.notice(NOTICE);
  assert.equal(h.html(), '');
  assert.equal(h.store.size, 0);
  h.down(); h.advance(8100);
  assert.match(h.text(), /^Reconnecting…Troubleshoot$/);
  h.advance(60e3); await flush(); h.advance(10); await flush();
  assert.equal(h.ctx.WizReach.auto, 1, 'the Troubleshooter pops up after a minute, as before');
});

test('switch on: every WizardOS update is told, and one that ended during a reload does not stay', () => {
  const store = new Map();
  const h = setup({ store });
  h.ctx.WosUpdates = { updating: true };
  h.event('wos:os-update'); h.advance(70e3);
  h.ctx.WosUpdates = { updating: false }; h.event('wos:os-update');
  assert.match(h.text(), /WizardOS updated \(1 min\)/);
  h.advance(9000);
  h.ctx.WosUpdates = { updating: true }; h.event('wos:os-update');
  assert.match(h.text(), /WizardOS is updating/, 'a second update in the same session');
  // The page reloads mid-update; the update ends while it loads, so no update event reaches it.
  const r = setup({ store, clockAt: Date.UTC(2026, 11, 15, 9, 25, 0) });
  r.ctx.WosUpdates = { updating: false, read: true };
  assert.match(r.text(), /WizardOS is updating/);
  r.notice(null);
  assert.match(r.text(), /WizardOS updated/);
  assert.equal(store.has('wos.restart-notice.v1'), false);
});

test('switch off: "Back online" still never shows beside the WizardOS update banner', () => {
  const h = setup({ on: false });
  h.down(); h.advance(8100);
  h.ctx.WosUpdates = { updating: true }; h.event('wos:os-update');
  h.up();
  assert.match(h.html(), /data-wxupd/);
  assert.doesNotMatch(h.html(), /Back online/);
});

test('switch on: once back, the line sits in the open chat (not the top pill) when a chat or the dock can show it', () => {
  const h = setup();
  const lines = [];
  h.ctx.WizReach.noteBack = (text, ms) => { lines.push([text, ms]); return !!text; };
  h.notice(NOTICE);
  assert.deepEqual(lines, [['', undefined]], 'a new restart clears the last one\'s back line');
  h.down(); h.advance(90e3); h.up();
  assert.deepEqual(lines.at(-1), ['Back after a restart (system update, 2 min)', 180e3]);
  assert.doesNotMatch(h.text(), /Back after a restart/, 'no second copy in the top pill');
  assert.equal(h.html(), '');
});

// core/reach.js owns the note beside the message box (the graceful restart note's place): the back line uses it too.
test('reach.js noteBack: the back line is painted where the restart note sits and leaves by itself', () => {
  const reachSource = withWebParts(readFileSync(new URL('../web/core/reach.js', import.meta.url), 'utf8'));
  const kids = [], timers = [];
  const host = { children: kids, appendChild(c) { c.parentElement = host; kids.push(c); return c; }, querySelector: sel => (sel === '[data-restart-notice]' ? kids.find(c => 'restartNotice' in c.dataset) || null : null) };
  const el = () => ({ dataset: {}, classList: { toggle() {} }, innerHTML: '', setAttribute() {}, addEventListener() {}, remove() { kids.splice(kids.indexOf(this), 1); } });
  const document = { hidden: true, documentElement: { dataset: {} }, body: {}, createElement: el, addEventListener() {},
    querySelectorAll: sel => (sel === '[data-restart-notice]' ? kids.filter(c => 'restartNotice' in c.dataset) : []) };
  const ctx = { document, navigator: { onLine: true }, location: { hostname: 'wizard.example.com' }, Event, AbortController, console,
    Date: { now: () => 0 }, dispatchEvent() {}, addEventListener() {}, fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    setTimeout(fn, ms) { timers.push([fn, ms]); return timers.length; }, clearTimeout() {} };
  ctx.window = ctx; ctx.globalThis = ctx; vm.runInNewContext(reachSource, ctx);
  const api = ctx.WizReach;
  api.paintRestart([host]);
  assert.equal(kids.length, 0, 'nothing without a restart or a back line');
  api.noteBack('Back after a restart (system update, 2 min)', 180e3);
  api.paintRestart([host]);
  assert.equal(kids.length, 1);
  assert.match(kids[0].innerHTML, /data-restart-back>✓ Back after a restart \(system update, 2 min\)</);
  const [clear, ms] = timers.at(-1);
  assert.equal(ms, 180e3);
  clear(); api.paintRestart([host]);
  assert.equal(kids.length, 0, 'gone after a few minutes');
});
