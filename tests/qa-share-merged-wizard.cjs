// Browser QA for wizard-ux issue 3099 (bug, on for everyone): an agent's reply shared to a merged Messenger contact
// that replies on Wizard (Miguel: "Wizard · Telegram · Slack") goes out labelled, with no "From <agent>" line, and
// exactly once, whatever the box's Messenger answers to the send sheet's preview call.
// Real Chromium, the real chat-kit.js + share-sheet.js (+ css), a fake box playing three Messengers on
// POST /messenger/api/agent-send:
//   ignore:  Messenger 0.2.0-unified.16.280 (wizard-messenger#889): ignores `preview` and sends on any call.
//   refuse:  can't preview (refuses a call without a request id, like wizard-messenger#878): the sheet guesses.
//   preview: answers `preview: true` with the words for the chat's "Replying on" channel and sends nothing.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-share-merged-wizard.cjs
//   QA_SHOTS=<dir>: phone-size (412 px) shots of the send sheet (<mode>-sheet.png) and the bar (<mode>-bar.png).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const REPLY = 'Lunch moved to 1 pm at Lola. I booked a table for four.';
// Merged contacts: the first network is the one the chat replies on (Messenger's own order).
const PEOPLE = [{ id: 'mg-miguel', name: 'Miguel', detail: 'Wizard · Telegram · Slack', reply: 'wizard' },
  { id: 'mg-ben', name: 'Ben', detail: 'Telegram · Wizard', reply: 'telegram' }];
const page = () => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/wizard-os-home/core/base.css"><link rel="stylesheet" href="/wizard-os-home/core/chats.css"><link rel="stylesheet" href="/wizard-os-home/core/share-sheet.css">
</head><body style="margin:0;background:#111;color:#eee;font:15px system-ui"><div id="toast" class="toast" role="status" aria-live="polite"></div>
<div data-chats="w1" style="position:fixed;inset:0;display:flex;flex-direction:column"><div style="flex:1;padding:16px"><div class="msg a"><p>${REPLY}</p>
<button id="share-agent">Share reply</button></div></div>
<div class="ch-compose" style="height:64px;border-top:1px solid #444"><textarea style="width:90%"></textarea></div></div>
<script>window.WizCore = { apps: () => ({ APP: { messenger: { id: 'messenger', name: 'Messenger', kind: 'wizard', url: '/messenger/' } } }) };
window.WizConfig = { owner: () => 'James', agent: () => 'Wizard' };
window.WosAgents = { get: id => (id === 'archimedes' ? { id, label: 'Archimedes', kind: 'main' } : null), visible: () => [], isPrivate: () => false, defaultId: () => 'archimedes' };
window.__wos = { wins: { w1: { id: 'w1', app: 'chats', thread: 't1' } }, live: { agentOf: () => '' }, chats: {} };
window.__opened = []; window.WizOpenApp = (id, p) => { window.__opened.push(p ? id + ' ' + p : id); return true; };
window.WizAppServices = { claimShare: o => { window.__ops = o; return true; } };
window.__warn = []; const w = console.warn; console.warn = (...a) => { window.__warn.push(a.join(' ')); w.apply(console, a); };
localStorage.setItem('wos.share.receivers.v1', JSON.stringify({ messenger: { accepts: ['text', 'url'], targets: ${JSON.stringify(PEOPLE.map(({ id, name, detail }) => ({ id, name, detail })))} } }));</script>
<script src="/wizard-os-home/core/chat-kit.js"></script><script src="/wizard-os-home/core/share-sheet.js"></script>
<script>document.getElementById('share-agent').onclick = () => { window.__r = WosChat.shareAssistantText(${JSON.stringify(REPLY)}); };</script>
</body></html>`;
function serve() {
  const box = { mode: 'ignore', calls: [], sent: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), json = (s, v) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (u.pathname === '/wizard-os-home/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page()); }
    if (u.pathname === '/messenger/api/agent-send') {
      let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        const body = JSON.parse(b || '{}'); box.calls.push(body);
        const p = PEOPLE.find(x => x.id === body.chat_id); if (!p) return json(404, { ok: false, state: 'failed', error: 'not_found' });
        // What goes out on the chat's "Replying on" channel: Wizard carries the signed agent field, a bridge the From line.
        const wire = () => (p.reply === 'wizard' ? { text: body.text, as: body.as_agent || null } : { text: (body.as_agent ? `From ${body.as_agent.name}\n\n` : '') + body.text, as: null });
        if (box.mode === 'ignore') { box.sent.push({ chat: p.id, ...wire() }); return json(200, { ok: true, state: 'sent', message_id: 'm' + box.sent.length }); }
        if (body.preview === true && !body.request_id) {
          if (box.mode === 'refuse') return json(400, { ok: false, state: 'failed', error: 'invalid', code: 'invalid_client_id' });
          return json(200, { ok: true, state: 'preview', network: p.reply, network_label: p.reply === 'wizard' ? 'Wizard' : 'Telegram', text: p.reply === 'wizard' ? body.text : wire().text });
        }
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(body.request_id || '')) return json(400, { ok: false, state: 'failed', error: 'invalid' });
        box.sent.push({ chat: p.id, ...wire() }); return json(200, { ok: true, state: 'sent', message_id: 'm' + box.sent.length });
      });
      return;
    }
    if (u.pathname.startsWith('/wizard/v1/pages/')) return json(404, { error: 'file_not_found' });
    if (u.pathname.endsWith('/store-install/_feature-switches')) return json(200, { switches: [], apps: [] });
    const file = path.join(WEB, u.pathname.replace(/^\/wizard-os-home\//, '/'));
    if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
  });
  return { server, box };
}
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const state = p => p.evaluate(() => ({
  share: !!document.querySelector('.wos-share:not(.wos-share-send):not(.wos-share-pick).on'), send: !!document.querySelector('.wos-share-send.on'),
  pre: document.querySelector('.wos-share-send.on [data-shsn-pre]:not([hidden])')?.textContent || '',
  as: document.querySelector('.wos-share-send.on [data-shsn-as]')?.textContent || '', ready: document.querySelector('.wos-share-send.on [data-shsn-send]')?.disabled === false,
  bar: document.querySelector('.wos-sent-bar')?.textContent || '', warn: [...window.__warn] }));
const settle = p => p.waitForTimeout(400);
async function run(browser, layout) {
  const { server, box } = serve(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/wizard-os-home/index.html`, tag = layout.name;
  const ctx = await browser.newContext({ viewport: layout.vp, ...(layout.phone ? { isMobile: true, hasTouch: true } : {}) });
  try {
    for (const mode of ['ignore', 'refuse', 'preview']) {
      for (const who of PEOPLE) {
        box.mode = mode; box.sent = []; box.calls = [];
        const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
        if (layout.desktop) await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.shell = 'desktop'; }); });
        await p.goto(base); await p.waitForFunction(() => !!window.WosShareSheet);
        await p.click('#share-agent'); await settle(p);
        await p.click(`.wos-share [data-shs-target="${who.id}"]`); await settle(p);
        let s = await state(p); const t = `${tag} ${mode} ${who.name} (${who.detail}, replies on ${who.reply})`;
        const wiz = who.reply === 'wizard';
        if (mode === 'ignore') {
          // The preview call already sent it: the sheet must not offer a second Send.
          ok(!s.send && !s.share && /^Sent to /.test(s.bar), `${t}: Messenger sent on the preview: no second Send, the bar says Sent (${JSON.stringify([s.send, s.bar])})`);
          if (SHOTS && layout.phone && wiz) await p.screenshot({ path: path.join(SHOTS, `${mode}-bar.png`) });
          await p.click('.wos-share-send [data-shsn-send]', { timeout: 800 }).catch(() => {}); await settle(p);
          ok(box.sent.length === 1, `${t}: exactly one message arrived (${JSON.stringify(box.sent)})`);
          ok(s.warn.some(w => /preview/i.test(w)), `${t}: logged that Messenger ignored the preview (${JSON.stringify(s.warn)})`);
        } else {
          ok(s.send && s.ready, `${t}: the send sheet is ready`);
          ok(wiz ? s.pre === '' : s.pre === 'From Archimedes', `${t}: ${wiz ? 'no From line' : 'the From line'} (${JSON.stringify(s.pre)})`);
          ok(/Sends as Archimedes/.test(s.as), `${t}: says it goes out as Archimedes (${s.as})`);
          if (SHOTS && layout.phone && wiz) await p.screenshot({ path: path.join(SHOTS, `${mode}-sheet.png`) });
          await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(700); s = await state(p);
          const got = box.sent;
          ok(got.length === 1, `${t}: exactly one message arrived (${JSON.stringify(got)})`);
          ok(wiz ? got[0]?.text === REPLY && got[0]?.as?.name === 'Archimedes' : got[0]?.text === 'From Archimedes\n\n' + REPLY,
            `${t}: ${wiz ? 'arrives labelled Archimedes, no From line' : 'arrives with the From line'} (${JSON.stringify(got[0])})`);
          ok(/^Sent to /.test(s.bar), `${t}: the bar says Sent (${s.bar})`);
        }
        ok(errs.length === 0, `${t}: no page errors (${errs.join(' | ')})`);
        await p.close();
      }
    }
  } finally { await ctx.close(); server.close(); }
}
(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const layout of [{ name: 'phone', vp: { width: 412, height: 915 }, phone: true }, { name: 'desktop', vp: { width: 1440, height: 900 }, desktop: true }]) {
      try { await run(browser, layout); } catch (e) { ok(false, `${layout.name}: the run stopped: ${String(e.message || e).split('\n')[0]}`); }
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
