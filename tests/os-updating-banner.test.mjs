// wizard-ux#2367: while WizardOS updates itself the shell says "Your Wizard is updating. Back in a minute." over every
// screen (core/status.js) instead of a Reconnecting pill or the Troubleshooter, from core/os-updates.js `updating`
// (the App Manager's `installing`; never on a Mac, whose core/os-update-flow.js has its own panel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';

const updatesSrc = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const statusSrc = readFileSync(new URL('../web/core/status.js', import.meta.url), 'utf8');
const WORDS = 'Your Wizard is updating. Back in a minute.';
const tick = () => new Promise(r => setTimeout(r, 0));
const STATUS = { mode: 'auto', chosen: true, installed: '0.3.558', latest: '0.3.578', update_available: true, unpinned: false, checked: true, installing: true };

async function updates(reply) {
  let body = reply, down = false; const events = [];
  const fetch = async () => { if (down) throw new Error('App Manager restarting'); return { ok: true, status: 200, json: async () => body }; };
  const window = { WosSettings: { register() {}, refresh() {} }, dispatchEvent: e => events.push(e.type) };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  new Function('window', 'document', 'fetch', 'location', 'Event', updatesSrc)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, class { constructor(t) { this.type = t; } });
  await tick(); await tick();
  return { U: window.WosUpdates, events, set: b => { body = b; }, down: v => { down = v; } };
}

test('updating follows the App Manager, holds while it restarts, and tells the shell', async () => {
  const h = await updates(STATUS);
  assert.equal(h.U.updating, true);
  assert.ok(h.events.includes('wos:os-update'), 'the shell hears about it');
  assert.equal(h.U.card().line, 'Takes 10–20 minutes · Apps restart; Wizard reconnects by itself');
  h.down(true); await h.U.load(true); await tick();
  assert.equal(h.U.updating, true, 'the App Manager restarting mid-update is still an update');
  h.down(false); h.set({ ...STATUS, installing: false, update_available: false, installed: '0.3.578' }); await h.U.load(true); await tick();
  assert.equal(h.U.updating, false);
});

test('no update, or a Mac (its own Updating panel): not updating', async () => {
  assert.equal((await updates({ ...STATUS, installing: false })).U.updating, false);
  assert.equal((await updates({ ...STATUS, by_host: true })).U.updating, false);
});

function shell(updating) {
  const events = {}, timers = new Map(), nodes = new Map();
  let tid = 0, clock = 1e6;
  const element = () => ({ classList: { toggle() {} }, dataset: {}, handlers: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(name, fn) { this.handlers[name] = fn; }, appendChild(el) { nodes.set(el.id, el); } });
  const L = { ok: false, at: 0, error: '', sessions: [], listeners: [], refresh() {}, onChange(fn) { this.listeners.push(fn); }, emit() { this.listeners.forEach(fn => fn()); } };
  const ctx = {
    navigator: { onLine: true },
    document: { hidden: false, body: element(), documentElement: element(), getElementById(id) { return nodes.get(id); }, createElement: element, addEventListener(name, fn) { (events['doc:' + name] ||= []).push(fn); } },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener(name, fn) { (events[name] ||= []).push(fn); },
    setTimeout(fn) { timers.set(++tid, fn); return tid; }, clearTimeout(id) { timers.delete(id); }, setInterval() {}, clearInterval() {},
    fetch: async () => { throw new Error('unreachable'); }, console,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } },
  };
  ctx.window = ctx; ctx.WizLive = L; ctx.WizOpenApp = () => true;
  ctx.WosUpdates = { updating, loads: 0, load() { this.loads++; } };
  ctx.WizReach = { auto: 0, failure: () => ({ message: 'Can’t reach Wizard.', short: 'Can’t reach Wizard' }), open(o) { if (o?.auto) this.auto++; }, async checks() { return null; } };
  runWithChatsModel(statusSrc, ctx); ctx.WizCore.status.attach({});
  const h = {
    ctx, banner: () => nodes.get('wxBanners'),
    event(name) { (events[name] || []).forEach(fn => fn({})); },
    advance(ms) { clock += ms; const fns = [...timers.values()]; timers.clear(); for (const fn of fns) fn(); ctx.WizCore.status.refresh(); },
    down() { L.ok = true; L.at = 1; L.emit(); L.ok = false; L.error = 'offline'; L.errorAt = 2; L.emit(); },
  };
  return h;
}
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

test('mid-update the banner says Wizard is updating, never Reconnecting, and the Troubleshooter stays shut', async () => {
  const h = shell(true);
  h.event('wos:os-update');
  assert.match(h.banner().innerHTML, /data-wxupd/); assert.ok(h.banner().innerHTML.includes(WORDS)); assert.equal(h.banner().hidden, false);
  h.down();
  assert.equal(h.ctx.WosUpdates.loads, 1, 'an outage asks the App Manager whether it is an update');
  for (let i = 0; i < 20; i++) { h.advance(10e3); await flush(); }
  assert.ok(h.banner().innerHTML.includes(WORDS));
  assert.doesNotMatch(h.banner().innerHTML, /data-wxnet|Troubleshoot/);
  assert.equal(h.ctx.WizReach.auto, 0, 'no Troubleshooter pop-up for an update');
  // Finished, but Wizard still unreachable: the usual connection pill comes back.
  h.ctx.WosUpdates.updating = false; h.event('wos:os-update');
  assert.doesNotMatch(h.banner().innerHTML, /data-wxupd/); assert.match(h.banner().innerHTML, /data-wxnet="reconnecting"/);
});

test('no update: nothing changes, the outage shows the connection pill as before', async () => {
  const h = shell(false);
  h.down(); h.advance(10e3);
  assert.doesNotMatch(h.banner().innerHTML, /data-wxupd/); assert.match(h.banner().innerHTML, /data-wxnet="reconnecting"/);
});
