'use strict';
// An app opens an AI chat at one reply, and asks first whether that chat is still there (humanitylabs-org/tasks#9).
// Real phone shell in headless Chromium on qa-app-orb-chats.cjs's made-up box (synthetic routes only, never a live API),
// with the browser boundary off and on: WizardApp.nav.hasThread answers true / false / null; openThread with `message`
// lands on that reply (by its id, or the first reply from a moment on) and stays there, not at the end of the chat; without
// it the chat opens as before; `replace` puts the item just tapped in place of one waiting beside the draft, and the
// owner's typed words stay; Back lands on the app. In the desktop shell the chat shows beside the app that opened it
// (1440), or in its place in a narrow window (900), never under it. The main agent's chat, then the host-profile, container
// and restricted agents' own.
// QA_OUT=<dir> saves screenshots; QA_WIDTH=412 for other phone widths; QA_WEB=<web dir> tries another build.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const out = process.env.QA_OUT || '', SID = BASE[0].id, start = Date.now() - 9e6;
const text = n => Array.from({ length: 8 }, (_, i) => `Answer ${n}, line ${i + 1}: a sentence long enough to fill the width of a phone.`).join('\n\n');
const ROWS = Array.from({ length: 12 }, (_, i) => [{ id: 100 + i * 2, role: 'user', content: 'Question ' + i, timestamp: (start + i * 6e5) / 1000 }, { id: 101 + i * 2, role: 'assistant', content: text(i), timestamp: (start + i * 6e5 + 6e4) / 1000 }]).flat();
const back = p => p.evaluate(() => window.__wosNativeBack());

const ROUTED = ['host', 'container', 'restricted'], sidOf = agent => `qa-${agent}-chat`;
async function box(b, boundary) {
  const routed = Object.fromEntries(ROUTED.map(a => [a, [{ ...BASE[0], id: sidOf(a), title: a + ' work' }]]));
  const ctx = await context(b, { skin: 'nebula', entry: { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed }, boundary });
  await ctx.route(u => u.pathname.startsWith('/wizard/hermes/api/sessions/'), r => {
    const [, id, messages] = /sessions\/([^/]+)(\/messages)?$/.exec(new URL(r.request().url()).pathname) || [];
    if (r.request().method() !== 'GET') return r.fulfill({ json: {} });
    if (id === 'flaky') return r.fulfill({ status: 502, json: {} });
    const agent = new URL(r.request().url()).searchParams.get('agent') || '';
    if (id !== (ROUTED.includes(agent) ? sidOf(agent) : SID)) return r.fulfill({ status: 404, json: { error: 'not found' } });
    return r.fulfill({ json: messages ? { data: ROWS, pagination: { returned: ROWS.length } } : { session: { ...BASE[0], id, ...(agent ? { agent_id: agent } : {}), wizard_retry_input: 'Question 11' } } });
  });
  return ctx;
}
async function desktop(b, width) {
  const ctx = await box({ newContext: () => b.newContext({ viewport: { width, height: 850 }, serviceWorkers: 'block' }) }, false);
  await ctx.addInitScript(() => { if (window === top) for (const k of ['wux.shell', 'wos.shell']) localStorage.setItem(k, 'desktop'); });
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}${PREFIX}desktop.html?shell=desktop&open=${CAL.id}`);
  await p.waitForFunction(url => window.__wux && [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), CAL.url, { timeout: 30000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(3500);
  assert.equal(await p.frames().find(f => f.url().includes(CAL.url)).evaluate(id => WizardApp.nav.openThread(id, { message: { id: '107' }, reply: { key: 'qa-calendar:t', title: 'Task 1', message: 'Body' } }), SID), true);
  await nap(3000); if (out) await p.screenshot({ path: path.join(out, `desktop-${width}.png`) });
  const seen = await p.evaluate(url => { const on = n => { const r = n?.getBoundingClientRect(), hit = r?.width && document.elementFromPoint(r.left + r.width / 2, r.top + 12); return !!hit && (n.contains(hit) || hit.contains(n)) && hit.tagName !== 'SECTION'; }; return { chat: on(document.querySelector('.ch-compose')), app: on([...document.querySelectorAll('iframe')].find(f => f.src.includes(url))) }; }, CAL.url);
  assert.deepEqual(seen, { chat: true, app: width >= 1100 }, `desktop ${width}: ${JSON.stringify(seen)}`);
  assert.deepEqual(errors, []); await ctx.close();
}
async function run(b, boundary) {
  const ctx = await box(b, boundary), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => { if (!(boundary && /Failed to read the 'serviceWorker' property/.test(String(e)))) errors.push(String(e)); });
  await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
  await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(1500);
  await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), CAL.id);
  await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), CAL.url, { timeout: 15000 });
  await nap(2500);
  const app = () => p.frames().find(f => f.url().includes(CAL.url)), tag = boundary ? 'boundary' : 'phone';
  const has = (id, opts) => app().evaluate(([id, opts]) => WizardApp.nav.hasThread(id, opts), [id, opts]);
  assert.equal(await has(SID), true, tag + ': the chat is there');
  assert.equal(await has('gone-chat'), false, tag + ': a deleted chat is not');
  assert.equal(await has('flaky'), null, tag + ': no answer is not a no');
  assert.equal(await has(SID, { agent: 'nobody' }), false, tag + ': an agent that is not here');
  assert.equal(await has('__new__'), null, tag + ': not a chat');
  const place = () => p.evaluate(() => {
    const top = document.querySelector('.hosted-thread .ch-head')?.getBoundingClientRect().bottom || 0;
    const on = [...document.querySelectorAll('.hosted-thread .msg')].filter(m => m.getBoundingClientRect().bottom > top + 40).map(m => m.dataset.mid);
    return { thread: !!document.querySelector('.hosted-thread .ch-thread'), first: on[0] || '', card: document.querySelector('.hosted-thread .ch-compose')?.innerText || '', words: document.querySelector('.hosted-thread .ch-compose textarea')?.value || '' };
  });
  const open = async (opts, name, sid = SID) => {
    assert.equal(await app().evaluate(([id, o]) => WizardApp.nav.openThread(id, o), [sid, opts]), true);
    await nap(2600); const at = await place(); // past the opening settle
    if (out) await p.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
    return at;
  };
  const item = n => ({ key: `${CAL.id}:task-${n}`, title: `Task ${n}`, message: `Body ${n}` }), close = async () => { await back(p); await nap(900); };
  const cold = await open({ message: { id: '105' } }, 'cold'); await close();
  assert.equal(cold.first, '105', `${tag}: also the very first time this chat is read ${JSON.stringify(cold)}`);
  const plain = await open({}, 'plain'); await close();
  assert.ok(plain.thread && plain.first !== '107', `${tag}: without a message it opens as before ${JSON.stringify(plain)}`);
  const byId = await open({ message: { id: '107' }, reply: item(1) }, 'by-id');
  assert.equal(byId.first, '107', `${tag}: opens on the reply it names ${JSON.stringify(byId)}`);
  assert.match(byId.card, /Task 1/);
  await p.locator('.hosted-thread .ch-compose textarea').fill('Keep 2, but name the call.');
  await close();
  assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${tag}: Back lands on the app`);
  const byTime = await open({ message: { at: start + 5 * 6e5 + 3e4 }, reply: item(2) }, 'by-time');
  assert.equal(byTime.first, '111', `${tag}: the first reply from that moment on ${JSON.stringify(byTime)}`);
  assert.match(byTime.card, /Task 1/, tag + ': a waiting item is kept unless the owner tapped another');
  await close();
  const swapped = await open({ message: { at: Date.now() + 9e6 }, reply: item(2), replace: true }, 'replaced');
  assert.match(swapped.card, /Task 2/); assert.doesNotMatch(swapped.card, /Task 1/);
  assert.equal(swapped.words, 'Keep 2, but name the call.', tag + ': his words stay');
  assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /no longer in this thread/, tag + ': a reply still being written is not a lost one');
  await close();
  for (const agent of ROUTED) {
    const sid = sidOf(agent), at = tag + ' ' + agent; assert.equal(await has(sid, { agent }), true, at + ': the chat is there');
    for (const [message, want] of [[{ id: '105' }, '105'], [{ at: start + 6 * 6e5 + 3e4 }, '113']]) {
      const seen = await open({ agent, message, reply: item(3), replace: true }, `${agent}-${want}`, sid); await close();
      assert.equal(seen.first, want, `${at}: opens on the reply ${JSON.stringify(seen)}`); assert.match(seen.card, /Task 3/);
    }
  }
  assert.deepEqual(errors, [], tag + ': no page errors');
  await ctx.close();
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  try { for (const boundary of [false, true]) await run(b, boundary); for (const width of [1440, 900]) await desktop(b, width); console.log('ok: an app opens a chat at one reply (tasks#9)'); } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
