// Access levels (wizard-agent-service issue 1089, switch wizard/access-levels): Settings › AI's rows, the Welcome's one
// question and the repair card. All words about what runs and where come from the Agent Service's answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const wait = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
const CLAUDE = { id: 'claude', name: 'Claude', private: false }, GPT = { id: 'chatgpt', name: 'ChatGPT', private: false }, TIN = { id: 'tinfoil', name: 'Tinfoil', private: true };
const level = (name, more = {}) => ({ level: name, agent: null, label: null, ai: null, starts_with: CLAUDE, choices: [GPT, CLAUDE, TIN], kept_by: 'container', ...more });
const state = (more = {}) => ({ schema: 'wizard.access-levels/1', on: true, separate_accounts: false, private_agents: [], levels: [
  level('app-access', { agent: 'hermes', ai: CLAUDE, kept_by: 'shared' }), level('no-app-access'), level('machine-access')], ...more });
const REPAIR = 'repair_' + 'a1'.repeat(12);

function shell({ on = true, answer } = {}) {
  const asked = [], features = [], timers = [];
  const document = { currentScript: null, documentElement: { dataset: { tweaks: on ? 'a/b wizard/access-levels' : 'a/b' } }, visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  const ctx = vm.createContext({ document, location: new URL('https://box.test/wizard-os-home/'), URL, Error, console, AbortController, Event, dispatchEvent() {}, addEventListener() {}, CSS: { escape: String },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (run, ms) => { timers.push({ run, ms }); return timers.length; }, clearTimeout() {}, WosSettings: { register: f => features.push(f), refresh() {} },
    WizCore: { apps: () => [{ id: 'wizard-mail', name: 'Mail' }] },
    fetch: async (url, init = {}) => { const row = { url, method: init.method || 'GET', body: init.body && JSON.parse(init.body) }; asked.push(row); const r = answer(row); if (!r) throw Error('offline'); return { ok: (r.status || 200) < 400, status: r.status || 200, json: async () => r.body }; } });
  ctx.window = ctx;
  for (const f of ['web/core/action-cards.js', 'web/core/access-levels.js']) vm.runInContext(read(f), ctx);
  const [feature] = features;
  return { ctx, asked, feature, page: async () => { feature.html(); await wait(); return feature.html(); },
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

test('an older box, and one that does not answer, say so', async () => {
  assert.match(await shell({ answer: () => ({ body: { on: false } }) }).page(), /Update this Wizard/);
  assert.match(await shell({ answer: () => null }).page(), /isn’t answering/);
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

test('a card for an id the box does not know draws nothing', async () => {
  const s = shell({ answer: () => ({ status: 404, body: { error: 'not_found' } }) }), html = () => s.ctx.WosActionCards.html([`repair/${REPAIR}`]);
  html(); await wait(); assert.match(html(), / hidden><\/div>$/);
});
