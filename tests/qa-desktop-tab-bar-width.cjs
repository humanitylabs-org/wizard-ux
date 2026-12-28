'use strict';
// wizard-ux issue 3293 in a real browser: the desktop AI Chats' bottom tab bar is 288 px wide where its pane has the
// room, its tabs share it equally, and in a narrower pane it gives way without cutting a word or crowding the +.
// Disposable synthetic box (no write leaves this page). Each case: a window, a chats pane width ('' = the default), a
// text size, the Chat tab on or off, and how many chats run (Sent's count).
// Env: QA_WEB (web/ folder, default ./web), QA_OUT (evidence), QA_ONLY (part of a case's name), QA_BAR (the full bar
// width expected, default 288; 224 with QA_WEB=<a checkout before the change>/web).
// Usage: QA_PLAYWRIGHT=<playwright-core> node tests/qa-desktop-tab-bar-width.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), web = path.resolve(process.env.QA_WEB || path.join(repo, 'web'));
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'qa-desktop-tab-bar-width');
const origin = 'https://tab-bar-3293.test', prefix = '/wizard-os-home/', FULL = Number(process.env.QA_BAR || 288);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));

const CASES = [];
for (const chat of [false, true]) {
  for (const running of chat ? [0, 12, 120] : [0, 12]) {
    for (const size of ['default', 'larger']) {
      for (const [w, h] of [[1440, 900], [900, 800]]) {
        for (const side of ['', 320, 350, 440]) CASES.push({ w, h, side, size, chat, running });
      }
    }
  }
}
const nameOf = c => c.phone ? `phone${c.chat ? '-chat' : ''}` : `${c.w}-pane${c.side || 'default'}-${c.size}-run${c.running}${c.chat ? '-chat' : ''}`;
CASES.push({ phone: true, w: 390, h: 844, size: 'default', chat: false, running: 0 }, { phone: true, w: 390, h: 844, size: 'default', chat: true, running: 0 });

const session = (id, status) => ({ id, title: 'Chat ' + id, runtime: 'direct', status, updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000,
  message_count: 2, messageCount: 2, preview: 'An answer.', preview_role: 'assistant', wizard_last_assistant_at: (now - 6e5) / 1000 });

async function open(browser, c) {
  const errors = [], context = await browser.newContext({ viewport: { width: c.w, height: c.h }, isMobile: !!c.phone, hasTouch: !!c.phone, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(seed => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return;
    sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, {
    'wos.shell': c.phone ? 'phone' : 'desktop', 'wux.shell': c.phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1',
    'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.voiceTipSeen': 'true', 'wos.text-size.v1': c.size,
    ...(c.side ? { 'wos.skin.layout:ai-apps.widths': JSON.stringify({ side: c.side }) } : {}),
    'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: c.chat ? { 'wizard/chat-tab': true } : {} }),
  });
  const runs = Array.from({ length: c.running }, (_, i) => 'run' + i), all = [session('qa-thread', 'completed'), ...runs.map(id => session(id, 'running'))];
  const sent = runs.map((id, i) => ({ id: 'sent_' + String(i).padStart(24, '0'), at: now - 6e4 * (i + 1), source: 'orb', text: 'Job ' + id, route: 'agent', decided_by: 'model', state: 'running', thread_id: id, tags: [] }));
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
    }
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: sent, next: null, check: null } });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: u.searchParams.has('channel') ? [] : all, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'A question?', timestamp: now / 1000 - 900 }, { role: 'assistant', content: 'An answer.', timestamp: now / 1000 - 600 }] } : { session: all.find(s => s.id === m[1]) || all[0] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (c.phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos?.chats || window.__wux) && !window.WosWelcome?.active, null, { timeout: 20000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(phone => phone ? __wos.openApp(WizCore.apps('mobile').APPS.find(app => app.id === 'wizard')) : __wux.openChatsList(), !!c.phone);
  const vis = sel => page.locator(sel).filter({ visible: true }).first();
  await vis('.ch-list.ch-pills .ch-pbar').waitFor({ timeout: 15000 });
  if (c.running) await vis('.ch-pbar [data-pbadge="sent"]').waitFor({ timeout: 15000 });
  if (c.chat) await vis('.ch-pbar [data-chpill="chat"]').waitFor({ timeout: 15000 });
  await nap(500);
  return { context, page, errors, vis };
}

const measure = page => page.evaluate(() => {
  const shown = s => [...document.querySelectorAll(s)].find(n => n.getClientRects().length), box = n => { const r = n.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height, cy: (r.top + r.bottom) / 2, b: r.bottom }; };
  const bar = shown('.ch-list.ch-pills > .ch-pdock > .ch-pbar'), plus = shown('.aad-panel .aad-new') || shown('.ch-list > .ch-fab');
  const tabs = [...bar.querySelectorAll('.ch-ppill')].map(n => {
    const g = document.createRange(); g.selectNodeContents(n); const t = g.getBoundingClientRect(), b = n.getBoundingClientRect(), last = n.lastElementChild?.getBoundingClientRect();
    return { k: n.dataset.chpill, w: b.width, roomL: t.left - b.left, roomR: b.right - Math.max(t.right, last?.right || 0), cut: n.scrollWidth > n.clientWidth };
  });
  return { pane: box(bar.parentElement), bar: box(bar), plus: box(plus), tabs };
});

function check(c, m, name) {
  const room = m.plus.l - m.pane.l, left = m.bar.l - m.pane.l, right = m.plus.l - m.bar.r;
  for (const t of m.tabs) {
    assert.ok(Math.abs(t.w - m.bar.w / m.tabs.length) <= 0.6, `${name}: equal tabs ${JSON.stringify(m.tabs)}`);
    assert.ok(!t.cut && t.roomL >= 2 && t.roomR >= 2, `${name}: ${t.k} is not cut ${JSON.stringify(t)}`);
  }
  assert.deepEqual(m.tabs.map(t => t.k), c.chat ? ['inbox', 'sent', 'chat'] : ['inbox', 'sent'], `${name}: tabs`);
  if (c.phone) { assert.equal(Math.round(m.bar.w), 224, `${name}: the phone's bar stays 224 px`); assert.equal(Math.round(m.bar.h), 36); return; }
  assert.ok(Math.abs(m.bar.w - Math.min(FULL, room - 24)) <= 1, `${name}: the bar is ${FULL} px, or the room less 12 px each side: ${m.bar.w} in ${room}`);
  assert.ok(right >= 11.5 && Math.abs(left - right) <= 1, `${name}: centred between the pane's edge and the +, never against it: ${left} / ${right}`);
  assert.equal(Math.round(m.bar.h), 48, `${name}: 48 px high`);
  assert.ok(Math.abs(m.bar.cy - m.plus.cy) <= 1, `${name}: level with the +`);
}

(async () => {
  const browser = await chromium.launch(), bad = [], report = [];
  try {
    for (const c of CASES) {
      const name = nameOf(c); if (process.env.QA_ONLY && !name.includes(process.env.QA_ONLY)) continue;
      let t; try {
        t = await open(browser, c); const m = await measure(t.page); report.push({ name, ...m });
        await t.page.screenshot({ path: path.join(out, name + '.png') });
        console.log(`${name}: pane ${Math.round(m.pane.w)} bar ${Math.round(m.bar.w)} gap ${Math.round(m.plus.l - m.bar.r)} spare ${m.tabs.map(x => x.k + ' ' + Math.min(x.roomL, x.roomR).toFixed(1)).join(', ')}`);
        check(c, m, name);
        // a tap still switches the list
        await t.vis('.ch-pbar [data-chpill="sent"]').click();
        await t.vis('.ch-pbar [data-chpill="sent"][aria-selected="true"]').waitFor({ timeout: 8000 });
        assert.deepEqual(t.errors, [], `${name}: no page errors`);
      } catch (e) { bad.push(name); console.log('FAIL ' + (e.message || e).split('\n')[0]); }
      finally { await t?.context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  assert.ok(report.length, 'at least one case ran');
  assert.deepEqual(bad, []); console.log(`all ${report.length} cases pass`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
