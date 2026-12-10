import { modelContext, runWithChatsModel } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/w1-css.mjs';
import { freshDevice } from './fixtures/w1-experience.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs'; // live.js parts moved out verbatim (issue 1665)

const source = readFileSync(new URL('../web/core/status.js', import.meta.url), 'utf8');
const failedProbe = async () => { throw new Error('probe unavailable'); };
const turn = () => new Promise(resolve => setImmediate(resolve));
function setup(online = true, fetch = failedProbe) {
  const events = {}, timers = new Map(), nodes = new Map();
  let tid = 0;
  const element = () => ({ classList: { toggle() {} }, dataset: {}, handlers: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(name, fn) { this.handlers[name] = fn; }, appendChild(el) { nodes.set(el.id, el); } });
  let clock = 1e6;
  const body = element();
  const L = { ok: false, at: 0, error: '', sessions: [], refreshes: 0, listeners: [], refresh() { this.refreshes++; }, onChange(fn) { this.listeners.push(fn); }, emit() { this.listeners.forEach(fn => fn()); } };
  const ctx = { navigator: { onLine: online }, document: { body, documentElement: element(), getElementById(id) { return nodes.get(id); }, createElement: element }, addEventListener(name, fn) { (events[name] ||= []).push(fn); }, setTimeout(fn) { timers.set(++tid, fn); return tid; }, clearTimeout(id) { timers.delete(id); }, setInterval() {}, AbortSignal: { timeout() { return {}; } }, fetch, console, Date: { now: () => clock } };
  ctx.window = ctx; ctx.WizLive = L;
  ctx.WizReach = { calls: 0, opened: 0, checked: 0, failure() { this.calls++; return { message: 'Wizard’s Agent Service isn’t responding.', short: 'Reconnecting…' }; }, open() { this.opened++; },
    async checks() { this.checked++; return { tailnet: true, internet: { state: 'ok', detail: 'Working · 80 ms' }, tailscale: { state: 'bad', detail: 'Can’t reach your Wizard' }, wizard: { state: 'wait', detail: 'Waiting for the connection' } }; } };
  ctx.WosOutbox = { waiting: false, retries: 0, listeners: [], unsent() { return this.waiting ? [{ state: 'waiting' }] : []; }, onChange(fn) { this.listeners.push(fn); }, retryAll() { this.retries++; } };
  runWithChatsModel(source, ctx); ctx.WizCore.status.attach({});
  return { ctx, L, state: () => ctx.WizCore.status.state.net, event(name, event = {}) { (events[name] || []).forEach(fn => fn(event)); }, advance(ms) { clock += ms; }, tap(selector = '[data-app]') { (events.click || []).forEach(fn => fn({ type: 'click', isTrusted: true, button: 0, target: { closest: sel => sel.split(',').includes(selector) ? {} : null } })); }, openPill() { this.banner().handlers.click({ target: { closest: sel => sel === '[data-wxoffopen]' ? {} : null } }); }, success() { L.at++; L.ok = true; L.error = ''; L.emit(); }, settle() { const fns = [...timers.values()]; timers.clear(); for (const fn of fns) fn(); },
    // The pop-up's grace: a failure must last this long before anything covers the screen.
    grace() { clock += 8100; const fns = [...timers.values()]; timers.clear(); for (const fn of fns) fn(); ctx.WizCore.status.refresh(); },
    pop: () => nodes.get('wxOffline'), banner: () => nodes.get('wxBanners'), clickPop(attr) { nodes.get('wxOffline').handlers.click({ target: { closest: sel => sel === attr } }); } };
}

test('idle background outage lasting 20 seconds shows only the existing pill', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.grace();
  h.advance(20000); h.L.emit(); h.ctx.WizCore.status.refresh();
  assert.equal(h.pop(), undefined); assert.equal(h.ctx.WizReach.checked, 0);
  assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  assert.match(h.banner().innerHTML, /Reconnecting…/); assert.match(h.banner().innerHTML, /data-wxoffopen/);
  h.success(); assert.equal(h.state(), 'restored'); assert.match(h.banner().innerHTML, /Back online/);
});
test('capture, recording, mic holds and shell voice keep the pill from opening the checks, with no deferred reopening', () => {
  for (const state of [{ active: true }, { recording: true }, { hold: true }, { voice: 'listen' }, { voice: 'paused' }]) {
    const h = setup(); h.success();
    if (state.voice) h.ctx.__wos = { voice: state.voice };
    else h.ctx.WizAppCapture = { getState: () => state };
    h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill(); h.event('wizreachexplain');
    assert.equal(h.pop(), undefined);
    h.ctx.__wos = { voice: 'idle' }; h.ctx.WizAppCapture = { getState: () => ({}) };
    h.ctx.WizCore.status.refresh(); assert.equal(h.pop(), undefined);
  }
});
test('starting shared or shell voice capture immediately tucks open checks into the pill', () => {
  for (const event of ['wizard-app-capture-state', 'wizard-voice-state']) {
    const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill();
    assert.equal(h.pop().hidden, false);
    h.ctx.WizAppCapture = { getState: () => ({ active: event === 'wizard-app-capture-state' }) };
    h.event(event, { detail: { state: 'listen' } });
    assert.equal(h.pop().hidden, true); assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
    h.ctx.WizAppCapture = { getState: () => ({}) }; h.event(event, { detail: { state: 'idle' } });
    assert.equal(h.pop().hidden, true);
  }
});
test('an outside tap closes the nonblocking checks without consuming the underlying navigation', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill();
  h.tap('[data-app]'); assert.equal(h.pop().hidden, true);
});
test('fresh Wizard reads override a false offline flag at boot and remain online', () => {
  const h = setup(false); assert.equal(h.state(), 'offline');
  h.grace(); h.success(); assert.equal(h.state(), 'restored');
  h.settle(); h.L.emit(); assert.equal(h.state(), 'online');
  assert.equal(h.ctx.navigator.onLine, false);
});
test('offline event probes Wizard; cached and optimistic events cannot clear it', () => {
  const h = setup(); h.success();
  h.ctx.navigator.onLine = false; h.event('offline');
  assert.equal(h.L.refreshes, 1); assert.equal(h.state(), 'offline');
  h.L.emit(); assert.equal(h.state(), 'offline');
  h.grace(); h.success(); assert.equal(h.state(), 'restored');
  h.settle(); assert.equal(h.state(), 'online');
  h.event('offline'); h.L.emit(); assert.equal(h.state(), 'offline');
});
test('real network failure stays offline, recovery requires a fresh successful read', () => {
  const h = setup(); h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  h.L.error = 'offline'; h.L.emit(); assert.equal(h.state(), 'offline'); h.grace();
  h.ctx.navigator.onLine = true; h.event('online'); assert.equal(h.state(), 'reconnecting');
  h.success(); assert.equal(h.state(), 'restored'); h.settle(); assert.equal(h.state(), 'online');
});
test('server failure while browser is online still shows reconnecting', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit();
  assert.equal(h.state(), 'reconnecting'); h.grace(); h.success(); assert.equal(h.state(), 'restored');
});
test('stale successful read never overrides a subsequent failed read', () => {
  const h = setup(false); h.success(); h.settle();
  h.L.error = 'offline'; h.L.emit(); assert.equal(h.state(), 'offline');
});
test('a short blip shows nothing and comes back silently', () => {
  const h = setup(); h.success();
  h.L.error = 'offline'; h.L.emit();
  assert.equal(h.state(), 'reconnecting');
  assert.equal(h.banner().hidden, true, 'no pill during the grace');
  assert.equal(h.pop(), undefined, 'no pop-up during the grace');
  h.success(); assert.equal(h.state(), 'online', 'no "Back online" for a blip nobody was told about');
  assert.equal(h.banner().hidden, true);
});
test('owner navigation during a lasting failure opens checks; X tucks them into a pill that brings them back', async () => {
  const h = setup(); h.success(); assert.equal(h.ctx.WizReach.calls, 0);
  h.L.error = 'offline'; h.L.emit(); h.grace();
  assert.equal(h.pop(), undefined, 'background failure is pill-only');
  h.openPill();
  assert.equal(h.pop().hidden, false); assert.equal(h.pop().attrs['aria-modal'], 'false');
  assert.equal(h.ctx.WizCore.status.state.offline, 'open');
  await turn(); await turn();
  assert.equal(h.ctx.WizReach.checked, 1);
  const html = h.pop().innerHTML;
  assert.match(html, /Can’t reach your Wizard/); assert.match(html, /data-wxck="internet"/); assert.match(html, /data-wxck="tailscale"/); assert.match(html, /data-wxck="wizard"/);
  assert.match(html, /wx-ck bad" data-wxck="tailscale"/); assert.match(html, /Open the Tailscale app/);
  assert.match(html, /saved on this device still open/); assert.match(html, /data-wxoffhelp/, 'local Troubleshooter is always available');
  assert.equal(h.ctx.WizCore.status.back(), 'offline', 'Back/Esc hides it');
  assert.equal(h.pop().hidden, true); assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  assert.match(h.banner().innerHTML, /data-wxnet="reconnecting"/); assert.match(h.banner().innerHTML, /data-wxoffopen/);
  h.banner().handlers.click({ target: { closest: sel => sel === '[data-wxoffopen]' } });
  assert.equal(h.pop().hidden, false, 'the pill brings the checks back');
  h.clickPop('[data-wxoffcheck]'); assert.equal(h.ctx.WosOutbox.retries, 1, 'Check again also retries saved messages');
  h.success(); h.settle();
  assert.equal(h.pop().hidden, true, 'recovery closes it by itself');
});
test('opening moves focus to an enabled control inside the dialog; hiding returns it', async () => {
  const h = setup(); h.success();
  const before = { focused: 0, focus() { this.focused++; } };
  h.ctx.document.activeElement = before;
  const x = { focused: 0, focus() { this.focused++; } };
  h.ctx.document.querySelector = sel => sel === '#wxOffline [data-wxoffx]' ? x : null;
  h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill(); h.settle();
  assert.equal(x.focused, 1, 'the always-enabled close button, not the busy Check again');
  h.ctx.WizCore.status.back();
  assert.equal(before.focused, 1, 'focus goes back where it was');
});
test('an explicit Troubleshoot request opens the real app, never the checks pop-up', () => {
  const h = setup(); h.success();
  h.ctx.dispatch = null; h.event('wizreachexplain');
  assert.equal(h.ctx.WizReach.opened, 1); assert.equal(h.pop(), undefined);
});
test('a retryable saved message never turns healthy chat reads into a connection warning', () => {
  const h = setup(); h.success(); const O = h.ctx.WosOutbox;
  O.canRetry = () => true; O.waiting = true; O.listeners.forEach(fn => fn());
  assert.equal(h.state(), 'online');
  assert.equal(h.ctx.document.getElementById('wxBanners').hidden, true);
  assert.equal(h.ctx.WizReach.calls, 0, 'a healthy connection does not start failure probes');
  assert.equal(O.waiting, true, 'the saved message is not dismissed, sent or otherwise changed');
  assert.equal(O.retries, 0, 'rendering never replays a saved message');
  O.waiting = false; O.listeners.forEach(fn => fn());
  const banner = h.ctx.document.getElementById('wxBanners');
  assert.equal(banner.hidden, true); assert.equal(banner.innerHTML, '');
  assert.equal(h.ctx.WizReach.calls, 0);
});
test('connection failure still warns with a saved message, until fresh recovery evidence', () => {
  const h = setup(); h.success(); const O = h.ctx.WosOutbox;
  O.waiting = true; O.canRetry = () => false; O.listeners.forEach(fn => fn());
  assert.equal(h.ctx.document.getElementById('wxBanners').hidden, true);
  h.L.error = 'offline'; h.L.emit(); h.grace(); h.ctx.WizCore.status.back();
  assert.match(h.ctx.document.getElementById('wxBanners').innerHTML, /data-wxnet="reconnecting"/);
  O.canRetry = () => true; O.listeners.forEach(fn => fn());
  assert.match(h.ctx.document.getElementById('wxBanners').innerHTML, /data-wxnet="reconnecting"/);
  h.success(); h.settle();
  assert.equal(h.ctx.document.getElementById('wxBanners').hidden, true);
  assert.equal(O.waiting, true, 'connection recovery does not discard the saved message');
});
test('Retry queues a fresh verification when a stale degraded probe is still in flight', async () => {
  let calls = 0, resolveFirst;
  const fetch = () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { resolveFirst = resolve; });
    return Promise.resolve({ ok: true, json: async () => ({ overall: 'ok' }) });
  };
  const h = setup(true, fetch); h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  assert.equal(calls, 1); assert.equal(h.state(), 'offline');
  h.grace(); h.openPill(); h.clickPop('[data-wxoffcheck]');
  assert.equal(calls, 1);
  resolveFirst({ ok: true, json: async () => ({ overall: 'degraded' }) });
  await turn(); await turn();
  assert.equal(calls, 2); assert.equal(h.state(), 'restored');
});
test('a probe from before a newer offline event cannot clear the newer failure', async () => {
  let calls = 0, resolveProbe;
  const fetch = () => { calls++; return new Promise(resolve => { resolveProbe = resolve; }); };
  const h = setup(true, fetch); h.success(); h.ctx.navigator.onLine = false;
  h.event('offline'); h.event('offline');
  resolveProbe({ ok: true, json: async () => ({ overall: 'ok' }) });
  await turn(); await turn();
  assert.equal(calls, 1); assert.equal(h.state(), 'offline');
});
test('a probe from before a newer failed live read cannot hide that failure', async () => {
  let calls = 0, resolveProbe;
  const fetch = () => { calls++; return new Promise(resolve => { resolveProbe = resolve; }); };
  const h = setup(true, fetch); h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  h.ctx.navigator.onLine = true;
  // Like web/live.js: a failed read sets errorAt and leaves `at` (last success) unchanged.
  h.L.errorAt = Date.now() + 1; h.L.ok = false; h.L.error = 'offline'; h.L.emit();
  assert.equal(h.state(), 'reconnecting');
  resolveProbe({ ok: true, json: async () => ({ overall: 'ok' }) });
  await turn(); await turn();
  assert.equal(calls, 1); assert.equal(h.state(), 'reconnecting');
});
// The real live.js list read against a box that answers 503 or 403 (no DOM; timers inert).
async function failedRead(status) {
  const storage = new Map();
  const c = { console, AbortSignal, AbortController, URL, URLSearchParams, document: { documentElement: { dataset: {} }, readyState: 'loading', hidden: false, addEventListener() {} }, navigator: {},
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    setInterval() {}, setTimeout() {}, clearTimeout() {}, addEventListener() {}, dispatchEvent() {}, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    WizConfig: { dayStart: n => n - n % 864e5 }, location: { origin: 'https://box.test', search: '' },
    fetch: async () => ({ ok: false, status, json: async () => ({}), text: async () => '' }) };
  c.window = c; modelContext(c);
  vm.runInContext(withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8')), c);
  const L = c.WizLive; L.at = 5;
  const before = Date.now();
  await L.refresh(true);
  return { L, before };
}
test('live.js stamps failed reads so status can order them against probes', async () => {
  const { L, before } = await failedRead(503);
  assert.equal(L.error, 'offline');
  assert.ok(L.errorAt >= before, 'the failure carries its own time');
  assert.equal(L.at, 5, 'the last success time is left alone');
  assert.equal((await failedRead(403)).L.error, 'access');
});
test('a healthy probe survives later non-network live emits while the browser still says offline', async () => {
  const fetch = async () => ({ ok: true, json: async () => ({ overall: 'ok' }) });
  const h = setup(true, fetch); h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  await turn(); await turn();
  assert.equal(h.state(), 'online', 'verified inside the grace: nobody was told, so no Back online');
  h.L.emit(); // e.g. a thread marked read; no new read, no failure
  assert.equal(h.state(), 'online');
  h.event('offline'); // a genuinely newer offline event still wins
  assert.equal(h.state(), 'offline');
});
test('the probe works without AbortSignal.timeout (iOS 16.0-16.3)', async () => {
  let opts;
  const fetch = async (url, o) => { opts = o; return { ok: true, json: async () => ({ overall: 'ok' }) }; };
  const h = setup(true, fetch); delete h.ctx.AbortSignal;
  h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  await turn(); await turn();
  assert.ok(opts); assert.equal(h.state(), 'online');
});
test('the checks never open by themselves: idle outage, navigation taps, Enter on links and scrolling show only the pill', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.grace();
  for (const selector of ['[data-chopen]', '[data-app]', '#logo', '[data-goto]', 'a[href]']) { h.tap(selector); h.advance(500); h.L.emit(); }
  h.event('keydown', { type: 'keydown', key: 'Enter', isTrusted: true, target: { closest: () => ({}) } });
  h.settle(); h.ctx.WizCore.status.refresh();
  assert.equal(h.pop(), undefined); assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  assert.match(h.banner().innerHTML, /data-wxoffopen/);
});
test('a short outage shows nothing: the pill waits 8 s on a slow server and 3 s when the device says it is offline', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.advance(3500); h.settle(); h.ctx.WizCore.status.refresh();
  assert.equal(h.ctx.WizCore.status.state.offline, '', 'slow server: nothing yet at 3.5 s');
  h.advance(5000); h.settle(); h.ctx.WizCore.status.refresh(); assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  const d = setup(false); d.advance(3500); d.settle(); d.ctx.WizCore.status.refresh();
  assert.equal(d.ctx.WizCore.status.state.offline, 'pill', 'device offline: short wait');
});
test('an alerted device outage stays visible when the browser hint becomes online, then resets for a new outage', () => {
  const h = setup(false); h.advance(3500); h.settle(); h.ctx.WizCore.status.refresh();
  assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  h.ctx.navigator.onLine = true; h.event('online');
  assert.equal(h.ctx.WizCore.status.state.offline, 'pill', 'online hint cannot retract the pill');
  h.success(); assert.equal(h.state(), 'restored', 'confirmed recovery still reports Back online');
  h.L.error = 'offline'; h.L.emit(); h.advance(3500); h.settle(); h.ctx.WizCore.status.refresh();
  assert.equal(h.ctx.WizCore.status.state.offline, '', 'a new server outage gets a fresh grace');
});
test('tapping the pill opens the checks; an outside tap, X and capture tuck them back; recovery clears them', () => {
  const h = setup(); h.success(); h.L.error = 'offline'; h.L.emit(); h.grace();
  h.openPill(); assert.equal(h.pop().hidden, false);
  h.tap('[data-app]'); assert.equal(h.pop().hidden, true); assert.equal(h.ctx.WizCore.status.state.offline, 'pill');
  h.openPill(); assert.equal(h.pop().hidden, false);
  h.ctx.WizAppCapture = { getState: () => ({ active: true }) }; h.event('wizard-app-capture-state', { detail: { state: 'listen' } });
  assert.equal(h.pop().hidden, true);
  h.openPill(); assert.equal(h.pop().hidden, true, 'no checks while capturing');
});
test('calm offline card (miguel/calm-offline): one dotted path, one short next step, quiet retry; stock card unchanged', async () => {
  const stock = setup(); stock.success(); stock.L.error = 'offline'; stock.L.emit(); stock.grace(); stock.openPill(); await turn(); await turn();
  assert.match(stock.pop().innerHTML, /wz-list/); assert.doesNotMatch(stock.pop().innerHTML, /wx-calm/, 'off by default: the stock rows and pills');
  const h = setup(); h.ctx.clearInterval = () => {}; h.ctx.getComputedStyle = () => ({ getPropertyValue: k => k === '--wos-calm-offline' ? ' on' : '' });
  h.success(); h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill(); await turn(); await turn();
  const html = h.pop().innerHTML;
  assert.match(html, /class="wz-card wx-off-card wx-calm"/);
  assert.equal((html.match(/class="wx-step /g) || []).length, 3, 'Internet · Tailscale · Wizard as three steps');
  assert.match(html, /wx-step ok" data-wxck="internet"/); assert.match(html, /wx-step bad" data-wxck="tailscale"/); assert.match(html, /wx-step wait" data-wxck="wizard"/);
  assert.doesNotMatch(html, /wz-pill|wz-list|>[^<]*\d+ ms/, "no pills, rows or visible timings (timing stays in the hover title)");
  assert.match(html, /Turn on Tailscale on this device\.<small>/, 'one short step, detail muted');
  assert.match(html, /data-wxoffcheck/); assert.match(html, /data-wxoffnext/);
  h.clickPop('[data-wxoffcheck]'); assert.equal(h.ctx.WosOutbox.retries, 1, 'Check again still retries saved messages');
});

test('calm offline opt-in stays off in author presets and its text panel is fully opaque', async () => {
  // every author's published set, worn on a device (core/experience.js): the calm card never comes on with it
  const { profiles } = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  for (const who of profiles) {
    const d = freshDevice({ preset: who }); await d.E.refresh();
    assert.ok(!d.active().includes('miguel/calm-offline'), who + "'s preset leaves it off");
    if (who === 'miguel') assert.ok(d.active().includes('miguel/send-and-go'), 'while the rest of the preset runs');
  }
  // the card status.js really draws, under the switch, through the cascade
  const h = setup(); h.ctx.clearInterval = () => {}; h.ctx.getComputedStyle = () => ({ getPropertyValue: k => k === '--wos-calm-offline' ? ' on' : '' });
  h.success(); h.L.error = 'offline'; h.L.emit(); h.grace(); h.openPill(); await turn(); await turn();
  const doc = createDocument(); doc.documentElement.setAttribute('data-tweaks', 'miguel/calm-offline');
  doc.body.innerHTML = `<div class="wx-off">${h.pop().innerHTML}</div>`;
  const css = readFileSync(new URL('../web/tweaks/miguel/calm-offline/tweak.css', import.meta.url), 'utf8');
  const panel = cascade(doc.querySelector('.wz-card.wx-calm'), css);
  assert.equal(panel.background.value, 'var(--wz-base)', 'an opaque skin base, never the window glass');
  assert.equal(panel['backdrop-filter'].value, 'none'); assert.equal(panel['-webkit-backdrop-filter'].value, 'none');
});

test('calm card keeps keyboard focus when its asynchronous check repaints it', async () => {
 const h=setup();h.ctx.clearInterval=()=>{};h.ctx.getComputedStyle=()=>({getPropertyValue:k=>k==='--wos-calm-offline'?'on':''});
 let finish;h.ctx.WizReach.checks=()=>new Promise(resolve=>{finish=resolve});
 h.success();h.L.error='offline';h.L.emit();h.grace();h.openPill();
 const pop=h.pop();let html=pop.innerHTML,focused=0;
 const card={attributes:[],classList:{contains:n=>n==='wx-calm'},focus(){focused++;h.ctx.document.activeElement=card}};
 pop.contains=n=>n===card;pop.querySelector=sel=>sel==='.wx-calm'?card:null;
 Object.defineProperty(pop,'innerHTML',{get:()=>html,set(v){html=v;h.ctx.document.activeElement=h.ctx.document.body}});
 h.ctx.document.activeElement=card;
 finish({internet:{state:'ok'},tailscale:{state:'bad'},wizard:{state:'wait'}});
 await turn();await turn();
 assert.ok(focused>0,'the replacement production card receives focus');
 assert.equal(h.ctx.document.activeElement,card,'focus never falls back to the document');
});
test('a full disk alone proves Wizard reachable and shows its own storage warning, never the pill (issue 2689)', async () => {
  const disk = { overall: 'degraded', checks: [{ id: 'gateway', ok: true }, { id: 'disk', ok: false, detail: '96% full, 37 GB free.' }] };
  const h = setup(true, async () => ({ ok: true, json: async () => disk }));
  let seen = null;
  // The rule lives in core/reach.js (tests/reach.test.mjs); status.js must ask it and pass every report on.
  Object.assign(h.ctx.WizReach, { reachable: b => b.checks.every(c => c.ok || c.id === 'disk'), noteStatus(b) { seen = b.checks.find(c => !c.ok) || null; }, resource: () => seen && { id: 'disk', title: 'Your Wizard’s storage is almost full', detail: seen.detail } });
  h.success(); h.ctx.navigator.onLine = false; h.event('offline');
  assert.equal(h.state(), 'offline');
  await turn(); await turn();
  assert.equal(h.state(), 'online', 'the Troubleshooter answered: reachable');
  h.ctx.WizCore.status.refresh();
  const html = h.banner().innerHTML;
  assert.match(html, /data-wxres\b/); assert.match(html, /storage is almost full/); assert.match(html, /96% full, 37 GB free\./);
  assert.doesNotMatch(html, /Reconnecting|data-wxnet/);
  h.banner().handlers.click({ target: { closest: sel => sel === '[data-wxres]' ? {} : null } });
  assert.equal(h.ctx.WizReach.opened, 1, 'tap opens the Troubleshooter');
  h.banner().handlers.click({ target: { closest: sel => sel === '[data-wxres-x]' ? {} : null } });
  assert.doesNotMatch(h.banner().innerHTML, /data-wxres\b/, '× hides it until the report changes');
  // Without the shared rule (an older reach.js) only overall ok proves it, as before.
  const old = setup(true, async () => ({ ok: true, json: async () => disk }));
  old.success(); old.ctx.navigator.onLine = false; old.event('offline'); await turn(); await turn();
  assert.equal(old.state(), 'offline');
});
