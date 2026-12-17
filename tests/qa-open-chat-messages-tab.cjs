'use strict';
// The send sheet's "Sent to Miguel · Open chat" on the phone (wizard-ux issue 3104), in a real browser on a disposable
// synthetic box (every write but Messenger's send is refused). From an AI chat: Share an agent's reply, pick Miguel,
// Send, tap Open chat. The issue's asks:
// 1. the Messages tab is lit and shows Miguel's chat there (Messenger's one window, reused when it was open), and
//    AI Chats afterwards shows the AI chat the share came from, with no Messenger in it;
// 2. Back from that Messenger chat follows the usual rules (it stays in Messages, then Home; it never exits);
// 3. the desktop (AI apps view, wide and narrow) opens Messenger where it always does: its own desk, the chat untouched.
// QA_CASE=cold: Messenger not opened yet; warm: Messenger already open in its tab (its window is reused).
// Usage: QA_PLAYWRIGHT=<module> [QA_SHELL=phone|desktop] [QA_CASE=cold|warm] [QA_W=412] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-open-chat-messages-tab.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://open-chat-tab-3104.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'open-chat-tab-evidence');
const SHELL = process.env.QA_SHELL || 'phone', PHONE = SHELL === 'phone', CASE = process.env.QA_CASE || 'cold';
const W = +(process.env.QA_W || (PHONE ? 412 : 1440)), H = +(process.env.QA_H || (PHONE ? 892 : 860)), STEM = `${SHELL}-${CASE}-${W}`;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Math.floor(Date.now() / 1000), REPLY = 'Lunch moved to 1 pm at Lola.';
const THREAD = { id: 'qa-open-chat-1', title: 'Lunch plans', source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 600, last_active: now - 300, wizard_last_user_at: now - 400, wizard_last_assistant_at: now - 300, preview: REPLY };
const BOX = [{ id: 'notes', name: 'Notes', type: 'view', category: 'app', provides: [] },
  { id: 'messenger', name: 'Messenger', type: 'service', category: 'app', provides: ['messaging'] }];
// Messenger's page: says which chat it shows (its hash), so a shot proves Miguel's chat is the one in front.
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name} · <b id="c"></b></p>
<script>const s = () => { document.getElementById('c').textContent = (location.hash.match(/chat=([^&]+)/) || [, 'chat list'])[1]; }; s(); addEventListener('hashchange', s);</script></body>`;
const report = { origin, web, shell: SHELL, case: CASE, width: W, steps: {} };
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [], sent: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce',
    ...(PHONE ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ shell }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, ...(shell === 'desktop' ? { 'wos.desktop-view.v1': 'ai-apps' } : {}), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }),
        'wos.share.receivers.v1': JSON.stringify({ messenger: { accepts: ['text', 'url', 'image'], targets: [{ id: 'wa-miguel', name: 'Miguel', detail: 'WhatsApp' }] } }) })) localStorage.setItem(k, v);
    }, { shell: SHELL });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p === '/messenger/api/agent-send' && method === 'POST') {
        const b = q.postDataJSON() || {};
        if (!b.request_id) return r.fulfill({ status: 400, json: { ok: false, state: 'failed', code: 'invalid_client_id' } });
        entry.sent.push({ chat: b.chat_id, text: b.text }); return r.fulfill({ json: { state: 'sent', message_id: 'm-' + entry.sent.length } });
      }
      const app = BOX.find(a => p.startsWith(`/${a.id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app.name) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: BOX.map(a => ({ ...a, url: `/${a.id}/`, source: 'apps.json', repo: `humanitylabs-org/${a.id === 'messenger' ? 'wizard-messenger' : a.id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: [THREAD], has_more: false, limit: 100, offset: 0, snapshot: 'qa-3104' } });
      if (/^\/wizard\/hermes\/api\/sessions\/[^/]+\/messages$/.test(p)) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: THREAD.id, role: 'user', content: 'Where is lunch?', timestamp: now - 400 }, { id: 2, session_id: THREAD.id, role: 'assistant', content: REPLY, timestamp: now - 300 }] } });
      if (/^\/wizard\/hermes\/api\/sessions\/[^/]+$/.test(p)) return r.fulfill({ json: { session: THREAD } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + (PHONE ? 'index.html?phone' : 'desktop.html'));
    await page.waitForFunction(phone => (phone ? window.__wos && window.WizCore?.phoneSections : window.__wux) && !window.WosWelcome?.active && window.WosExperience && !window.WosExperience.state.busy, PHONE, { timeout: 30000 });
    await page.waitForFunction(() => window.WizCanOpen?.('messenger'), null, { timeout: 15000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(800);
    const shot = async name => { await nap(300); await page.screenshot({ path: path.join(out, `${STEM}-${name}.png`) }); };
    // Where things are: the shell's windows, the lit tab (phone), the window in front, each Messenger window's chat.
    const where = () => page.evaluate(phone => {
      const X = phone ? window.__wos : window.__wux, Wn = X.wins, d = phone ? X.desks[X.idx] : X.ws[X.cur];
      const name = w => !w ? null : w.app === 'chats' ? 'chats:' + (w.thread || '') : w.appId || w.app;
      const msgr = Object.values(Wn).filter(w => w?.appId === 'messenger').map(w => { const f = document.querySelector(`[data-win="${w.id}"] iframe`); let hash = ''; try { hash = f?.contentWindow?.location?.hash || ''; } catch (_) {} return { id: w.id, from: !!w.from, hash }; });
      const chats = Object.values(Wn).find(w => w?.app === 'chats' && !w.agent);
      const S = window.WizCore.phoneSections;
      return { section: phone ? S.current() : null, lit: phone ? [...document.querySelectorAll('#dock .sec-tile.on, #dock .sec-tile[aria-current="page"]')].map(b => b.dataset.sec) : null,
        front: d ? d.wins.map(id => name(Wn[id])) : [], focus: name(Wn[d?.focus]), msgr, chatsThread: chats?.thread || null, home: phone ? X.idx === X.HOME : !!X.homeOpen };
    }, PHONE);
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(900); };
    const goChats = async () => { if (PHONE) return tap('chats'); await page.evaluate(() => { const X = __wux, i = X.ws.findIndex(d => d.wins.some(id => X.wins[id]?.app === 'chats')); if (i >= 0) X.goWs(i); }); await nap(800); };
    if (CASE === 'warm') { if (PHONE) await tap('slot'); else { await page.evaluate(() => WizOpenApp('messenger')); await nap(1200); } report.steps.warm = await where(); }
    // The AI chat the owner shares from.
    if (PHONE) { await goChats(); await page.evaluate(id => __wos.openWizardThread(id), THREAD.id); } else { await page.evaluate(id => __wux.openThread(id), THREAD.id); }
    await page.waitForFunction(t => [...document.querySelectorAll('.msg')].some(m => m.textContent.includes(t)), REPLY, { timeout: 15000 });
    await nap(600);
    report.steps.chat = await where();
    assert.equal(report.steps.chat.chatsThread, THREAD.id, 'the AI chat is open');
    // Share the reply, pick Miguel, Send.
    await page.evaluate(t => { window.__shareR = WosChat.shareAssistantText(t); }, REPLY);
    await page.locator('.wos-share [data-shs-target="wa-miguel"]').click(); await nap(500);
    await page.locator('.wos-share-send [data-shsn-send]').click();
    await page.waitForSelector('.wos-sent-bar[data-state="sent"]', { timeout: 15000 });
    report.steps.sent = entry.sent;
    assert.equal(entry.sent.length, 1, 'Messenger sent it once');
    await shot('sent-bar');
    // 1. Open chat.
    await page.locator('.wos-sent-bar [data-wsb="open"]').click(); await nap(1600);
    const open = report.steps.open = await where();
    await shot('open-chat');
    const mine = open.msgr.filter(m => m.hash === '#chat=wa-miguel');
    assert.equal(open.msgr.length, 1, '1. one Messenger window (its own, reused when it was open) ' + JSON.stringify(open.msgr));
    assert.equal(mine.length, 1, "1. Messenger shows Miguel's chat " + JSON.stringify(open.msgr));
    assert.equal(mine[0].from, false, '1. it is Messenger itself, not a page opened inside the chat');
    assert.equal(open.focus, 'messenger', '1. Messenger is in front');
    assert.ok(!open.front.some(x => /^chats/.test(x || '')), '1. not on the AI chat desk ' + JSON.stringify(open.front));
    if (PHONE) { assert.equal(open.section, 'slot', '1. the Messages tab is the one showing'); assert.deepEqual(open.lit, ['slot'], '1. the Messages tab is lit ' + JSON.stringify(open.lit)); }
    // 1. Back to AI Chats: the AI chat as it was, no Messenger in it.
    await goChats();
    const back = report.steps.aiChats = await where();
    await shot('ai-chats');
    assert.deepEqual(back.front, ['chats:' + THREAD.id], '1. AI Chats shows the AI chat, no Messenger in it ' + JSON.stringify(back.front));
    if (PHONE) assert.deepEqual(back.lit, ['chats'], '1. AI Chats is lit');
    if (PHONE) {
      // 2. Back from Messenger's chat: the usual rules (inside the section, then Home; never out of the app).
      await tap('slot');
      const steps = [];
      for (let i = 0; i < 3; i++) { await page.evaluate(() => __wos.onBack()); await nap(700); const s = await where(); steps.push({ section: s.section, home: s.home }); }
      report.steps.back = steps;
      assert.ok(steps.every(s => s.section === 'slot' || s.home), '2. Back stays in Messages, then Home ' + JSON.stringify(steps));
      assert.ok(steps.at(-1).home, '2. Back ends on Home (never exits) ' + JSON.stringify(steps));
      await tap('chats');
      assert.deepEqual((await where()).front, ['chats:' + THREAD.id], '2. the AI chat is still there after Back');
    }
    report.steps.errors = entry.errors;
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) {
    report.ok = false; report.error = String(e && e.stack || e);
    try { if (page) await page.screenshot({ path: path.join(out, `${STEM}-fail.png`) }); } catch (_) {}
  } finally {
    fs.writeFileSync(path.join(out, `${STEM}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }
})();
