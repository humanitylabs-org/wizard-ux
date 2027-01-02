// Access levels (wizard-agent-service issue 1089, switch wizard/access-levels): Settings › AI's rows, the Welcome's one
// question and the repair card. All words about what runs and where come from the Agent Service's answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fakeBox, device } from './fixtures/welcome-harness.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const wait = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
const CLAUDE = { id: 'claude', name: 'Claude', private: false }, GPT = { id: 'chatgpt', name: 'ChatGPT', private: false }, TIN = { id: 'tinfoil', name: 'Tinfoil', private: true };
const level = (name, more = {}) => ({ level: name, agent: null, label: null, ai: null, starts_with: CLAUDE, choices: [GPT, CLAUDE, TIN], kept_by: 'container', ...more });
const state = (more = {}) => ({ schema: 'wizard.access-levels/1', on: true, separate_accounts: false, private_agents: [], levels: [
  level('app-access', { agent: 'hermes', ai: CLAUDE, kept_by: 'shared' }), level('no-app-access'), level('machine-access')], ...more });
const REPAIR = 'repair_' + 'a1'.repeat(12);

// The rest of the shell is the real one where a stand-in could behave differently: the write guard every POST goes through
// (core/write-guard.js) and the app registry (core/apps.js), which reads its apps from this device's copy.
function shell({ on = true, answer } = {}) {
  const kept = new Map([['wux.apps.v1', JSON.stringify([{ id: 'wizard-mail', name: 'Mail', url: '/wizard-mail/', kind: 'wizard', source: 'apps.json' }])]]);
  const asked = [], features = [], timers = [], on_ = {};
  const document = { currentScript: null, documentElement: { dataset: { tweaks: on ? 'a/b wizard/access-levels' : 'a/b' } }, visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  const ctx = vm.createContext({ document, location: new URL('https://box.test/wizard-os-home/'), URL, Error, console, AbortController, Event, dispatchEvent() {}, addEventListener: (t, f) => { on_[t] = f; }, CSS: { escape: String },
    localStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: k => kept.delete(k) }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (run, ms) => { timers.push({ run, ms }); return timers.length; }, clearTimeout() {}, WosSettings: { register: f => features.push(f), refresh() {} },
    WizCore: { norm: String }, CustomEvent, Response, crypto,
    fetch: async (url, init = {}) => { if (!/\/wizard\/v1\/(access-levels|repairs)/.test(url)) throw Error('offline'); const row = { url, method: init.method || 'GET', body: init.body && JSON.parse(init.body), key: init.headers?.['Idempotency-Key'] }; asked.push(row); const r = answer(row); if (!r) throw Error('offline'); if (r.hang) return new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason))); return new Response(JSON.stringify(r.body), { status: r.status || 200 }); } });
  ctx.window = ctx;
  for (const f of ['web/core/write-guard.js', 'web/core/apps.js', 'web/core/action-cards.js', 'web/core/access-levels.js']) vm.runInContext(read(f), ctx);
  const [feature] = features;
  return { ctx, asked, feature, timers, flip: async to => { document.documentElement.dataset.tweaks = to ? 'wizard/access-levels' : ''; on_['wos:tweak-choice'](); timers.pop().run(); await wait(); }, skip: ms => vm.runInContext(`{ const was = Date.now; Date.now = () => was() + ${ms}; }`, ctx), page: async () => { feature.html(); await wait(); return feature.html(); },
    tap: async spec => { const r = feature.act({}, { closest: () => ({ dataset: { alPick: spec } }) }); await wait(); return r; } };
}
const row = (html, name) => html.slice(html.indexOf(`data-al-level="${name}"`)).split('</section>')[0];
const picked = html => [...html.matchAll(/aria-checked="true" data-al-pick="([^"]+)"/g)].map(m => m[1]);

test('switch off: no page, and the box is never asked', async () => {
  const s = shell({ on: false, answer: () => ({ body: state() }) });
  assert.equal(s.feature.available(), false); await wait(); assert.equal(s.asked.length, 0);
  s.ctx.WosActionCards.html([`repair/${REPAIR}`]); await wait();
  assert.equal(s.asked.filter(a => a.url.includes('/repairs/')).length, 0);
});

test('one row per level: its AI, what that company could receive, and what really keeps it apart', async () => {
  const s = shell({ answer: () => ({ body: state() }) }), h = await s.page();
  assert.equal((h.match(/data-al-level=/g) || []).length, 3);
  assert.match(row(h, 'app-access'), /Claude will see the app data your assistant uses to answer you\./);
  assert.match(row(h, 'app-access'), /same Linux account as the rest/);
  assert.match(row(h, 'no-app-access'), /Not set up yet\. Tap Claude/);
  assert.deepEqual(picked(h), ['app-access:claude']);
  assert.doesNotMatch(h, /account of its own/);
});

test('a Linux account is named only when the box says so', async () => {
  const levels = state().levels.map(l => ({ ...l, agent: l.agent || l.level, ai: TIN, kept_by: l.level === 'no-app-access' ? 'account' : 'container' }));
  const h = await shell({ answer: () => ({ body: state({ levels, separate_accounts: true }) }) }).page();
  assert.match(row(h, 'no-app-access'), /Runs on a Linux account of its own/);
  assert.match(row(h, 'machine-access'), /no separate Linux account/);
  assert.match(row(h, 'app-access'), /sealed hardware: no company can see the app data/);
});

test('one tap picks; a refusal says why and changes nothing', async () => {
  let refuse = false;
  const s = shell({ answer: r => r.method === 'GET' ? { body: state() } : refuse ? { status: 409, body: { error: 'ai_set_in_hermes' } }
    : { body: state({ levels: state().levels.map(l => l.level === r.body.level ? { ...l, agent: l.level, ai: GPT, status: 'starting' } : l) }) } });
  await s.page(); assert.equal(await s.tap('no-app-access:chatgpt'), true);
  assert.deepEqual(s.asked.at(-1).body, { level: 'no-app-access', ai: 'chatgpt' });
  let h = s.feature.html(); assert.deepEqual(picked(h), ['app-access:claude', 'no-app-access:chatgpt']); assert.match(row(h, 'no-app-access'), /Starting…/);
  const before = s.asked.length; await s.tap('no-app-access:chatgpt'); assert.equal(s.asked.length, before, 'the AI in use is no new pick');
  refuse = true; await s.tap('app-access:chatgpt'); h = s.feature.html();
  assert.deepEqual(picked(h), ['app-access:claude', 'no-app-access:chatgpt']); assert.match(row(h, 'app-access'), /role="alert">Your assistant uses an AI address set in Hermes/);
});

test('an answer asked for before a pick never undoes it', async () => {
  const late = []; let slow = false;
  const s = shell({ answer: r => r.method === 'POST' ? { body: state({ levels: state().levels.map(l => l.level === r.body.level ? { ...l, ai: GPT } : l) }) } : { body: state() } });
  const real = s.ctx.fetch; s.ctx.fetch = (url, init = {}) => slow && !init.method ? new Promise(r => late.push(() => r(real(url, init)))) : real(url, init);
  await s.page(); slow = true; vm.runInContext('const was = Date.now; Date.now = () => was() + 60000', s.ctx);
  s.feature.html(); await wait(); assert.equal(late.length, 1, 'a refresh is under way');
  await s.tap('app-access:chatgpt'); assert.deepEqual(picked(s.feature.html()), ['app-access:chatgpt']);
  late[0](); await wait(); assert.deepEqual(picked(s.feature.html()), ['app-access:chatgpt']);
});

test('a pick with no clear answer: the box is asked which AI it is, never said to be as it was', async () => {
  let made = true, down = false;
  const s = shell({ answer: r => down ? null : r.method === 'POST' ? { status: 502, body: null }
    : { body: state({ levels: state().levels.map(l => made && s?.asked.some(a => a.method === 'POST') && l.level === 'app-access' ? { ...l, ai: GPT } : l) }) } });
  await s.page(); await s.tap('app-access:chatgpt');
  let h = s.feature.html(); assert.deepEqual(picked(h), ['app-access:chatgpt'], 'it was made'); assert.doesNotMatch(h, /role="alert"/);
  made = false; await s.tap('app-access:tinfoil'); h = s.feature.html();
  assert.deepEqual(picked(h), ['app-access:claude']); assert.match(row(h, 'app-access'), /role="alert">No clear answer/); assert.doesNotMatch(h, /as it was/);
  down = true; await s.tap('app-access:chatgpt'); h = s.feature.html();
  assert.match(h, /isn’t answering/); assert.deepEqual(picked(h), [], 'no AI is named while the box is silent');
});

test('a pick that times out may have been made too: the box is asked', async () => {
  let made = true, hung = false;
  const s = shell({ answer: r => { if (r.method === 'POST') { hung = true; return { hang: true }; } return { body: state({ levels: state().levels.map(l => hung && made && l.level === 'app-access' ? { ...l, ai: GPT } : l) }) }; } });
  await s.page();
  const late = async spec => { s.timers.length = 0; await s.tap(spec); s.timers.find(t => t.ms === 120000).run(); await wait(); return s.feature.html(); };
  let h = await late('app-access:chatgpt'); assert.deepEqual(picked(h), ['app-access:chatgpt']); assert.doesNotMatch(h, /role="alert"/);
  made = false; h = await late('app-access:tinfoil'); assert.deepEqual(picked(h), ['app-access:claude']); assert.match(h, /role="alert">No clear answer/);
});

test('an older box, and one that does not answer, say so', async () => {
  assert.match(await shell({ answer: () => ({ body: { on: false } }) }).page(), /Update this Wizard/);
  assert.match(await shell({ answer: () => null }).page(), /isn’t answering/);
});

test('the switch just turned on: the box sees it a moment later, so nobody is told to update', async () => {
  let box = false; const repair = { id: REPAIR, command: 'restart', app: 'wizard-mail', status: 'waiting' };
  const s = shell({ on: false, answer: r => r.url.includes('/repairs/') ? (box ? { body: repair } : { status: 404, body: { error: 'not_found' } }) : { body: box ? state() : { on: false } } });
  const card = () => s.ctx.WosActionCards.html([`repair/${REPAIR}`]);
  await s.flip(true); assert.match(await s.page(), /Turning it on/); card(); await wait(); assert.doesNotMatch(card(), /Approve/);
  box = true; s.skip(3000); assert.match((await s.page(), await wait(), s.feature.html()), /data-al-level=|Turning it on/);
  s.skip(16000); await s.page(); assert.match(s.feature.html(), /Claude will see the app data/); card(); await wait(); assert.match(card(), /Restart Mail/);
  // A box that never turns it on is an older one.
  const old = shell({ on: false, answer: () => ({ status: 404, body: { error: 'not_found' } }) });
  await old.flip(true); await old.page(); old.skip(20000); assert.match(await old.page(), /Update this Wizard/);
});

test('an agent that did not start: the same AI can be tapped again; one that runs is no new pick', async () => {
  const s = shell({ answer: () => ({ body: state({ levels: state().levels.map(l => l.level === 'no-app-access' ? { ...l, agent: l.level, ai: GPT, status: 'error' } : l) }) }) });
  assert.match(row(await s.page(), 'no-app-access'), /Tap its AI to try again/);
  await s.tap('no-app-access:chatgpt'); await s.tap('app-access:claude');
  const posts = () => s.asked.filter(a => a.method === 'POST');
  assert.deepEqual(posts().map(a => a.body.level), ['no-app-access']);
  // It failed again: every further tap reaches the box, each with a key of its own, also within the guard's 10 s and 10 min.
  for (const later of [0, 11000, 1000, 60000]) { s.skip(later); await s.tap('no-app-access:chatgpt'); }
  assert.equal(posts().length, 5); assert.equal(new Set(posts().map(a => a.key).filter(Boolean)).size, 5);
});

test('starting, then not running, then running again: the page follows to the end', async () => {
  let status = 'starting';
  const s = shell({ answer: () => ({ body: state({ levels: state().levels.map(l => l.level === 'no-app-access' ? { ...l, agent: l.level, ai: GPT, status } : l) }) }) });
  s.ctx.document.querySelector = q => q === '[data-al-levels]' ? {} : null;
  const next = async () => { const t = s.timers.at(-1); s.timers.length = 0; t.run(); await wait(); return row(s.feature.html(), 'no-app-access'); };
  assert.match(row(await s.page(), 'no-app-access'), /Starting…/);
  status = 'error'; assert.match(await next(), /Not running right now/);
  status = 'running'; assert.match(await next(), /container of its own/);
});

test('"the same AI as your assistant" only when it is', async () => {
  const levels = state().levels.map(l => l.level === 'app-access' ? { ...l, ai: TIN } : l);
  const h = row(await shell({ answer: () => ({ body: state({ levels }) }) }).page(), 'no-app-access');
  assert.doesNotMatch(h, /same AI as your assistant/); assert.match(h, /Not set up yet\. Pick its AI/);
});

test('after a pick the model list is read again, also when an older read was under way', async () => {
  const s = shell({ answer: r => ({ body: state({ levels: state().levels.map(l => r.method === 'POST' && l.level === 'app-access' ? { ...l, ai: GPT } : l) }) }) }); let done; const reads = [];
  s.ctx.WosModels = { loading: new Promise(r => { done = r; }), load(force) { reads.push(force); return Promise.resolve([]); } };
  await s.page(); await s.tap('app-access:chatgpt'); assert.deepEqual(reads, []); done(); await wait(); assert.deepEqual(reads, [true]);
});

test('names from the box are text', async () => {
  const bad = { id: 'x', name: '<img src=x>', private: false };
  const h = await shell({ answer: () => ({ body: state({ levels: [level('app-access', { agent: 'hermes', ai: bad, choices: [bad] })], private_agents: [{ id: 'p', label: '<b>' }] }) }) }).page();
  assert.doesNotMatch(h, /<img|<b>\s*stays/);
});

test('a repair waits for Approve, answers once and shows what came out', async () => {
  let doc = { id: REPAIR, command: 'restart', app: 'wizard-mail', status: 'waiting' };
  const s = shell({ answer: r => { if (r.method === 'POST') doc = r.body.approve ? { ...doc, status: 'done', output: 'token <ok>' } : { ...doc, status: 'declined' }; return { body: doc }; } });
  const card = () => s.ctx.WosActionCards.html([`repair/${REPAIR}`]);
  card(); await wait(); assert.match(card(), /Restart Mail/); assert.equal(s.asked.filter(a => a.method === 'POST').length, 0);
  const tap = async act => { s.ctx.WosActionCards.tap({ dataset: { act }, closest: () => ({ dataset: { actionCard: `repair/${REPAIR}` } }) }, () => {}); await wait(); };
  await tap('rp-yes'); await tap('rp-yes');
  assert.deepEqual(s.asked.filter(a => a.method === 'POST').map(a => a.body), [{ approve: true }]);
  assert.match(card(), /✓ Done[\s\S]*token &lt;ok&gt;/);
});

test('a repair read before Approve never brings the question back', async () => {
  let doc = { id: REPAIR, command: 'restart', app: 'wizard-mail', status: 'waiting' }, slow = false; const late = [];
  const s = shell({ answer: r => { if (r.method === 'POST') doc = { ...doc, status: 'done' }; return { body: doc }; } });
  const real = s.ctx.fetch; s.ctx.fetch = async (url, init = {}) => { const r = await real(url, init); if (slow && !init.method) await new Promise(go => late.push(go)); return r; };
  const card = () => s.ctx.WosActionCards.html([`repair/${REPAIR}`]);
  card(); await wait(); slow = true; vm.runInContext('const was = Date.now; Date.now = () => was() + 60000', s.ctx);
  card(); await wait(); assert.equal(late.length, 1, 'a refresh is under way');
  s.ctx.WosActionCards.tap({ dataset: { act: 'rp-yes' }, closest: () => ({ dataset: { actionCard: `repair/${REPAIR}` } }) }, () => {}); await wait();
  assert.match(card(), /✓ Done/); late[0](); await wait(); assert.match(card(), /✓ Done/);
});

// The Welcome, run against the fake box: signing in to Claude or Tinfoil, then what the levels' answer does.
const welcome = async ({ answer, pf } = {}) => {
  const picks = [], box = fakeBox(pf ? { pf } : {}), d = device(box, { apps: { 'wizard-claude': { id: 'wizard-claude', url: '/wizard-claude/' }, 'wizard-tinfoil': { id: 'wizard-tinfoil', url: '/wizard-tinfoil/' } } });
  const real = box.fetch; box.fetch = async (u, i = {}) => { if (!String(u).endsWith('/wizard/v1/access-levels')) return real(u, i);
    if (i.method === 'POST') picks.push(JSON.parse(i.body)); const r = await answer(i.method || 'GET'); return new Response(JSON.stringify(r.body), { status: r.status }); };
  Object.assign(d.ctx, { crypto, WosSettings: { register() {}, refresh() {} } }); d.doc.documentElement.dataset = { tweaks: 'wizard/access-levels' };
  for (const f of ['web/core/write-guard.js', 'web/core/access-levels.js']) vm.runInContext(read(f), d.ctx); await d.boot();
  return { d, picks, title: () => /<h2[^>]*>([^<]*)/.exec(d.html())?.[1], order: () => [...d.html().matchAll(/data-wl="provider" data-app="([^"]+)"/g)].map(m => m[1]),
    sign: async (app, slug) => { d.press('provider', { app }); await d.advance(0); box.providers.push({ slug, authenticated: true }); await d.advance(60000); } };
};

test('the Welcome asks for the assistant’s AI only, a private one first, and makes the pick', async () => {
  const w = await welcome({ answer: () => ({ status: 200, body: state() }) });
  assert.equal(w.title(), 'Which AI should be your assistant?'); assert.deepEqual(w.order(), ['wizard-tinfoil', 'wizard-claude', 'wizard-chatgpt']);
  await w.sign('wizard-claude', 'anthropic'); assert.deepEqual(w.picks, [{ level: 'app-access', ai: 'claude' }]); assert.notEqual(w.title(), 'Which AI should be your assistant?');
});

test('the Welcome says what it waits for while the pick is under way', async () => {
  let done; const w = await welcome({ answer: m => m === 'GET' ? { status: 200, body: state() } : new Promise(go => { done = () => go({ status: 200, body: state() }); }) });
  await w.sign('wizard-claude', 'anthropic'); assert.match(w.d.html(), /Claude is connected\. Making it your assistant’s AI/);
  done(); await wait(); await w.d.advance(0); assert.doesNotMatch(w.d.html(), /Making it/); await w.d.advance(5000); assert.notEqual(w.title(), 'Sign in to Claude');
});

test('the Welcome: Back right after a pick; the AI in use is marked and the other one can be picked again', async () => {
  const w = await welcome({ answer: () => ({ status: 200, body: state() }) });
  const pick = async (app, slug) => { const n = w.picks.length; w.d.press('provider', { app }); w.d.box.providers.push({ slug, authenticated: true }); for (let i = 0; i < 60 && w.picks.length === n; i++) await w.d.advance(250); };
  await pick('wizard-claude', 'anthropic');
  const again = () => { w.d.press('back'); return Object.fromEntries([...w.d.html().matchAll(/data-app="([^"]+)"( disabled)?>.*?<\/button>/g)].map(m => [m[1], [!!m[2], /Your assistant<|Connected</.exec(m[0])?.[0].slice(0, -1) || '']])); };
  assert.deepEqual(again()['wizard-claude'], [true, 'Your assistant']);
  await pick('wizard-tinfoil', 'wizard-tinfoil'); const now = again();
  assert.deepEqual(now['wizard-tinfoil'], [true, 'Your assistant']); assert.deepEqual(now['wizard-claude'], [false, 'Connected']);
  await pick('wizard-claude', 'anthropic'); assert.deepEqual(w.picks.map(p => p.ai), ['claude', 'tinfoil', 'claude']);
});

test('the Welcome: a refusal that comes after Back still says why', async () => {
  let no; const w = await welcome({ answer: m => m === 'GET' ? { status: 200, body: state() } : new Promise(go => { no = () => go({ status: 409, body: { error: 'ai_set_in_hermes' } }); }) });
  await w.sign('wizard-claude', 'anthropic'); w.d.press('back'); assert.doesNotMatch(w.d.html(), /role="alert"/);
  no(); await wait(); await w.d.advance(0); assert.match(w.d.html(), /role="alert">Your assistant uses an AI address set in Hermes/); assert.match(w.d.html(), /Connected</);
});

test('the Welcome: a refusal keeps the question with why; a box without levels goes on', async () => {
  const no = await welcome({ answer: () => ({ status: 409, body: { error: 'ai_set_in_hermes' } }) });
  await no.sign('wizard-claude', 'anthropic'); assert.equal(no.title(), 'Which AI should be your assistant?'); assert.match(no.d.html(), /set in Hermes/);
  assert.match(no.d.html(), /Connected<[\s\S]*>Continue</, 'it is signed in all the same'); assert.doesNotMatch(no.d.html(), /Your assistant</);
  for (const [status, error] of [[404, 'not_found'], [409, 'access_levels_off']]) {
    const old = await welcome({ answer: () => ({ status, body: { error } }) });
    await old.sign('wizard-claude', 'anthropic'); assert.equal(old.picks.length, 1); assert.notEqual(old.title(), 'Which AI should be your assistant?', error);
  }
});

test('the Welcome with private first: Tinfoil becomes the assistant’s unless the box has a private agent', async () => {
  const pf = own => ({ schema: 'wizard.private-first/1', on: true, standard_agent: 'hermes', private_agent: own ? 'private' : null, standard_on: true, offer: null });
  for (const own of [true, false]) {
    const w = await welcome({ answer: () => ({ status: 200, body: state() }), pf: pf(own) });
    await w.sign('wizard-tinfoil', 'wizard-tinfoil'); assert.deepEqual(w.picks, own ? [] : [{ level: 'app-access', ai: 'tinfoil' }]); assert.notEqual(w.title(), 'Which AI should be your assistant?');
  }
});

test('a card for an id the box does not know draws nothing', async () => {
  const s = shell({ answer: () => ({ status: 404, body: { error: 'not_found' } }) }), html = () => s.ctx.WosActionCards.html([`repair/${REPAIR}`]);
  html(); await wait(); assert.match(html(), / hidden><\/div>$/);
});
