// Browser QA for wizard-ux issue 3074 (switch wizard/share-send): share an agent's reply to a Messenger person from a
// Wizard chat, edit it in the send sheet, tap Send; Messenger sends in the background and a slim bar says Sent.
// Real Chromium, the real chat-kit.js + share-sheet.js (+ css), a fake box answering Messenger's owner route
// POST /messenger/api/agent-send (wizard-messenger#877: `preview: true` without a request id sends nothing).
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-share-send-sheet.cjs
//   QA_WEB=<an older web/> QA_EXPECT=broken: the checks must fail there.   QA_SWITCH=off: the switch stays off.
//   QA_PREVIEW=1: Messenger answers `preview: true` (default: it refuses a send without a request id, like wizard-messenger#878).
//   QA_SHOTS=<dir>: phone-size (412 px) shots: sheet.png (send sheet), bar.png (Sent bar); desktop-sheet.png.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '', SWITCH = process.env.QA_SWITCH !== 'off', PREVIEW = process.env.QA_PREVIEW === '1';
const REPLY = 'Lunch moved to 1 pm at Lola. I booked a table for four.';
// Main versus routed threads (AGENTS.md: main, host-profile, container, restricted): the share starts in each kind's own
// chat window; the agent the owner sends as is the one that thread belongs to, never a fixed name.
const ROUTES = [{ kind: 'main', wid: 'w1', thread: 't1', routed: '', agent: 'archimedes', label: 'Archimedes' },
  { kind: 'host-profile', wid: 'w2', thread: 't2', routed: 'oscar', agent: 'oscar', label: 'Oscar' },
  { kind: 'container', wid: 'w3', thread: 't3', routed: 'nova', agent: 'nova', label: 'Nova' },
  { kind: 'restricted', wid: 'w4', thread: 't4', routed: 'private', agent: 'private', label: 'Private' }];
const PEOPLE = [{ id: 'wa-miguel', name: 'Miguel', detail: 'WhatsApp', net: 'whatsapp' }, { id: 'wz-ana', name: 'Ana Ruiz', detail: 'Messenger', net: 'messenger' }, { id: 'tg-ben', name: 'Ben Okafor', detail: 'Telegram', net: 'telegram' }];
const page = () => `<!doctype html><html${SWITCH ? ' data-tweaks="wizard/share-send"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/wizard-os-home/core/base.css"><link rel="stylesheet" href="/wizard-os-home/core/chats.css"><link rel="stylesheet" href="/wizard-os-home/core/share-sheet.css">
</head><body style="margin:0;background:#111;color:#eee;font:15px system-ui"><div id="toast" class="toast" role="status" aria-live="polite"></div>
<div data-chats="w1" style="position:fixed;inset:0;display:flex;flex-direction:column"><div style="flex:1;padding:16px"><div class="msg a"><p>${REPLY}</p>
<button id="share-agent">Share reply</button> <button id="share-own">Share my words</button></div></div>
<div class="ch-compose" style="height:64px;border-top:1px solid #444"><textarea style="width:90%"></textarea></div></div>
${ROUTES.slice(1).map(r => `<div data-chats="${r.wid}" style="position:fixed;left:16px;top:${100 + 40 * ROUTES.indexOf(r)}px;z-index:5"><button id="share-${r.wid}">Share ${r.kind} reply</button></div>`).join('')}
<script>window.WizCore = { apps: () => ({ APP: { messenger: { id: 'messenger', name: 'Messenger', kind: 'wizard', url: '/messenger/' } } }) };
window.WizConfig = { owner: () => 'James', agent: () => 'Wizard' };
const ROUTES = ${JSON.stringify(ROUTES)};
window.WosAgents = { get: id => { const r = ROUTES.find(x => x.agent === id); return r ? { id, label: r.label, kind: r.kind } : null; }, visible: () => [], isPrivate: a => a?.kind === 'restricted', defaultId: () => 'archimedes' };
window.__wos = { wins: Object.fromEntries(ROUTES.map(r => [r.wid, { id: r.wid, app: 'chats', thread: r.thread }])), live: { agentOf: t => ROUTES.find(r => r.thread === t)?.routed || '' }, chats: {} };
window.__opened = []; window.WizOpenApp = (id, p) => { window.__opened.push(p ? id + ' ' + p : id); return true; };
window.WizAppServices = { claimShare: o => { window.__ops = o; return true; } };
localStorage.setItem('wos.share.receivers.v1', JSON.stringify({ messenger: { accepts: ['text', 'url', 'image'], targets: ${JSON.stringify(PEOPLE.map(({ id, name, detail }) => ({ id, name, detail })))} } }));</script>
<script src="/wizard-os-home/core/chat-kit.js"></script><script src="/wizard-os-home/core/share-sheet.js"></script>
<script>document.getElementById('share-agent').onclick = () => { window.__r = WosChat.shareAssistantText(${JSON.stringify(REPLY)}); };
for (const r of ROUTES.slice(1)) document.getElementById('share-' + r.wid).onclick = () => { window.__r = WosChat.shareAssistantText('Routed ' + r.kind + ' reply'); };
document.getElementById('share-own').onclick = () => { window.__r = WosChat.shareText('See you at 1, my treat'); };</script>
</body></html>`;
function serve() {
  const box = { mode: 'ok', calls: [], sent: new Map() };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), json = (s, v) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (u.pathname === '/wizard-os-home/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page()); }
    if (u.pathname === '/messenger/api/agent-send') {
      let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
        const body = JSON.parse(b || '{}'); box.calls.push({ ...body, headers: { send: req.headers['x-wizard-send'], type: req.headers['content-type'] } });
        if (box.mode === 'none') return json(404, { error: 'not found' });
        if (req.headers['x-wizard-send'] !== '1') return json(403, { code: 'send_header_required' });
        if (box.mode === 'locked') return json(403, { ok: false, state: 'failed', error: 'locked', code: 'vault_locked' });
        const p = PEOPLE.find(x => x.id === body.chat_id); if (!p) return json(404, { code: 'unknown_chat' });
        const out = (body.as_agent && p.net !== 'messenger' ? `From ${body.as_agent.name}\n\n` : '') + body.text;
        if (PREVIEW && body.preview === true && !body.request_id) return json(200, { state: 'preview', network: p.net, network_label: p.detail, text: out });
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(body.request_id || '')) return json(400, { ok: false, state: 'failed', error: 'invalid', code: 'invalid_client_id' });
        if (box.mode === 'fail') return json(502, { ok: false, state: 'failed', error: 'network_error', code: 'bridge_down' });
        if (!box.sent.has(body.request_id)) box.sent.set(body.request_id, { chat: p.id, text: out, as: body.as_agent || null });
        return json(200, { state: 'sent', message_id: 'm-' + box.sent.size });
      });
      return;
    }
    if (u.pathname.startsWith('/wizard/v1/pages/')) return json(404, { error: 'file_not_found' });
    if (u.pathname.endsWith('/store-install/_feature-switches')) return json(200, { switches: [], apps: [] });
    const file = path.join(WEB, u.pathname.replace(/^\/wizard-os-home\//, '/'));
    if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : file.endsWith('.png') ? 'image/png' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
  });
  return { server, box };
}
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const state = p => p.evaluate(() => ({
  share: !!document.querySelector('.wos-share:not(.wos-share-send):not(.wos-share-pick).on'), send: !!document.querySelector('.wos-share-send.on'),
  pick: !!document.querySelector('.wos-share-pick.on'), pre: document.querySelector('.wos-share-send.on [data-shsn-pre]:not([hidden])')?.textContent || '',
  as: document.querySelector('.wos-share-send.on [data-shsn-as]')?.textContent || '', net: document.querySelector('.wos-share-send.on [data-shsn-net]')?.textContent || '',
  text: document.querySelector('.wos-share-send.on [data-shsn-text]')?.value || '', ready: document.querySelector('.wos-share-send.on [data-shsn-send]')?.disabled === false,
  bar: document.querySelector('.wos-sent-bar')?.textContent || '', opened: [...window.__opened] }));
const settle = p => p.waitForTimeout(350);
async function openTo(p, button, person) {
  await p.click(button); await settle(p);
  await p.click(`.wos-share [data-shs-target="${person}"]`); await settle(p);
}
async function run(browser, layout) {
  const { server, box } = serve(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/wizard-os-home/index.html`;
  const tag = layout.name, ctx = await browser.newContext({ viewport: layout.vp, ...(layout.phone ? { isMobile: true, hasTouch: true } : {}) });
  try {
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(base); await p.waitForFunction(() => !!window.WosShareSheet);
    if (layout.desktop) await p.evaluate(() => { document.documentElement.dataset.shell = 'desktop'; });
    // 1. An agent's reply to a WhatsApp person: the send sheet over the share sheet, with the From line.
    await openTo(p, '#share-agent', 'wa-miguel'); let s = await state(p);
    if (!SWITCH) { ok(!s.send && s.opened.includes('messenger'), `${tag}: switch off: picking Miguel opens Messenger as before (${JSON.stringify(s)})`); return; }
    ok(s.send && s.share, `${tag}: picking Miguel opens the send sheet over the share sheet, the chat is not left (${JSON.stringify({ send: s.send, share: s.share, opened: s.opened })})`);
    ok(s.opened.length === 0, `${tag}: Messenger is not opened`);
    ok(s.pre === 'From Archimedes' && s.text === REPLY, `${tag}: the sheet shows "From Archimedes" then the reply (${JSON.stringify([s.pre, s.text])})`);
    ok(s.as === 'Sends as Archimedes · James’s agent' && s.net === 'WhatsApp', `${tag}: says who it goes out as and the network (${JSON.stringify([s.as, s.net])})`);
    ok(s.ready, `${tag}: Send is ready once Messenger answered the preview`);
    ok(box.calls.length === 1 && box.calls[0].preview === true && !box.calls[0].request_id && box.sent.size === 0, `${tag}: the preview carries no request id and sends nothing`);
    if (SHOTS && layout.shot) await p.screenshot({ path: path.join(SHOTS, layout.shot + '-sheet.png') });
    // A script's click on Send never sends.
    await p.evaluate(() => document.querySelector('.wos-share-send [data-shsn-send]').click()); await settle(p);
    ok(box.sent.size === 0 && (await state(p)).send, `${tag}: a script's click on Send sends nothing`);
    // Edit a word, tap Send.
    await p.fill('.wos-share-send [data-shsn-text]', REPLY.replace('four', 'five'));
    await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600); s = await state(p);
    ok(!s.send && !s.share, `${tag}: Send closes both sheets at once`);
    const sent = [...box.sent.values()];
    ok(sent.length === 1 && sent[0].chat === 'wa-miguel' && sent[0].text === 'From Archimedes\n\n' + REPLY.replace('four', 'five'), `${tag}: Messenger got it once, with the edit and the From line (${JSON.stringify(sent)})`);
    ok(PREVIEW ? sent[0]?.as?.name === 'Archimedes' && sent[0]?.as?.owner === 'James' : sent[0]?.as === null, `${tag}: ${PREVIEW ? 'as the agent (Messenger adds the line)' : 'the shown From line is part of the words'} (${JSON.stringify(sent[0]?.as)})`);
    ok(/^Sent to Miguel/.test(s.bar) && /Open chat/.test(s.bar) && /Dismiss/.test(s.bar), `${tag}: the bar says Sent to Miguel · Open chat · Dismiss (${s.bar})`);
    const geo = await p.evaluate(() => { const b = document.querySelector('.wos-sent-bar').getBoundingClientRect(), c = document.querySelector('.ch-compose').getBoundingClientRect(); return { bar: b.bottom, comp: c.top, h: b.height, under: document.elementFromPoint(20, 30)?.closest('.wos-share, .wos-sent-bar') ? 'covered' : 'chat' }; });
    ok(geo.bar <= geo.comp && geo.h < 64, `${tag}: a slim bar above the composer (${JSON.stringify(geo)})`);
    ok(geo.under === 'chat', `${tag}: no scrim over the chat`);
    if (SHOTS && layout.shot) await p.screenshot({ path: path.join(SHOTS, layout.shot + '-bar.png') });
    await p.click('.wos-sent-bar [data-wsb="open"]'); s = await state(p);
    ok(s.opened.includes('messenger /messenger/#chat=wa-miguel'), `${tag}: Open chat opens Messenger in that chat (${JSON.stringify(s.opened)})`);
    // The bar fades by itself after about 6 s.
    await openTo(p, '#share-agent', 'wa-miguel'); await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600);
    ok(/^Sent to Miguel/.test((await state(p)).bar), `${tag}: second send shows the bar`);
    await p.waitForTimeout(6200); ok(!(await state(p)).bar, `${tag}: the bar is gone after about 6 s`);
    // 2. A Wizard (Marmot) contact: no From line; the agent label is Messenger's.
    const before = box.sent.size;
    await openTo(p, '#share-agent', 'wz-ana'); s = await state(p);
    ok(s.send && s.pre === '' && /Sends as Archimedes/.test(s.as) && s.net === 'Messenger', `${tag}: Wizard contact: no From line, sends as Archimedes (${JSON.stringify([s.pre, s.as, s.net])})`);
    await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600);
    const ana = [...box.sent.values()].at(-1); ok(box.sent.size === before + 1 && ana.text === REPLY && ana.as?.name === 'Archimedes', `${tag}: Wizard contact gets the plain text with the agent field (${JSON.stringify(ana)})`);
    // 3. James's own words: no label, no From line.
    await openTo(p, '#share-own', 'wa-miguel'); s = await state(p);
    ok(s.send && s.pre === '' && s.as === '' && s.text === 'See you at 1, my treat', `${tag}: own words: no label, no From line (${JSON.stringify([s.pre, s.as, s.text])})`);
    await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600);
    const own = [...box.sent.values()].at(-1); ok(own.text === 'See you at 1, my treat' && own.as === null, `${tag}: own words go as plain owner text (${JSON.stringify(own)})`);
    // 4. Cancel, Back and an outside tap send nothing and return to the share sheet.
    const n = box.sent.size;
    await openTo(p, '#share-agent', 'tg-ben'); await p.click('.wos-share-send [data-shsn-cancel]'); await settle(p); s = await state(p);
    ok(!s.send && s.share, `${tag}: Cancel returns to the share sheet`);
    await p.click('.wos-share [data-shs-target="tg-ben"]'); await settle(p);
    const back = await p.evaluate(() => window.WosShareSheet.back()); await settle(p); s = await state(p);
    ok(back === 'share-send' && !s.send && s.share, `${tag}: Back unwinds one layer to the share sheet (${back})`);
    await p.click('.wos-share [data-shs-target="tg-ben"]'); await settle(p);
    await p.mouse.click(5, 5); await settle(p); s = await state(p);
    ok(!s.send && s.share, `${tag}: an outside tap returns to the share sheet`);
    await p.click('.wos-share [data-shs-target="tg-ben"]'); await settle(p); await p.keyboard.press('Escape'); await settle(p);
    await p.evaluate(() => window.WosShareSheet.isOpen() && window.WosShareSheet.back()); await settle(p);
    await p.evaluate(() => window.WosShareSheet.isOpen() && window.WosShareSheet.back()); await settle(p);
    ok(box.sent.size === n && !(await state(p)).share, `${tag}: Cancel, Back and outside taps sent nothing`);
    // 5. Messenger locked: the bar says so; Unlock opens Messenger; one more tap of Send sends.
    box.mode = 'locked';
    await openTo(p, '#share-agent', 'wa-miguel'); await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600); s = await state(p);
    ok(/^Messenger is locked/.test(s.bar) && /Unlock/.test(s.bar) && box.sent.size === n, `${tag}: locked: the bar says Messenger is locked · Unlock, nothing sent (${s.bar})`);
    await p.click('.wos-sent-bar [data-wsb="unlock"]'); await settle(p); s = await state(p);
    ok(s.opened.at(-1) === 'messenger' && /Send to Miguel/.test(s.bar), `${tag}: Unlock opens Messenger and keeps the message (${JSON.stringify([s.opened.at(-1), s.bar])})`);
    ok(box.sent.size === n, `${tag}: nothing sent on unlock by itself`);
    box.mode = 'ok'; await p.click('.wos-sent-bar [data-wsb="again"]'); await p.waitForTimeout(600); s = await state(p);
    ok(box.sent.size === n + 1 && [...box.sent.values()].at(-1).text === 'From Archimedes\n\n' + REPLY && /^Sent to Miguel/.test(s.bar), `${tag}: one more tap of Send sends it once (${s.bar})`);
    // 6. A send that fails: the bar says so and Open chat stages the exact text in that chat (nothing lost).
    box.mode = 'fail';
    await openTo(p, '#share-agent', 'wa-miguel'); await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(600); s = await state(p);
    ok(/^Couldn’t send to Miguel/.test(s.bar), `${tag}: failure: Couldn't send to Miguel · Open chat (${s.bar})`);
    await p.click('.wos-sent-bar [data-wsb="stage"]'); await settle(p);
    const pend = await p.evaluate(() => window.__ops.pending('messenger').map(x => ({ target: x.target, text: x.text })));
    ok(pend.length === 1 && pend[0].target === 'wa-miguel' && pend[0].text === 'From Archimedes\n\n' + REPLY, `${tag}: Open chat stages the text in Miguel's chat (${JSON.stringify(pend)})`);
    await p.evaluate(() => window.__ops.pending('messenger').forEach(x => window.__ops.ack('messenger', x.id)));
    // 7. Messenger in the Apps row: its people, then the same send sheet.
    box.mode = 'ok';
    await p.click('#share-agent'); await settle(p); await p.click('.wos-share [data-shs-apps] [data-shs-app="messenger"]'); await settle(p); s = await state(p);
    ok(s.pick && !s.send, `${tag}: Messenger in Apps lists its people`);
    await p.click('.wos-share-pick [data-shsn-pick="tg-ben"]'); await settle(p); s = await state(p);
    ok(s.send && s.pre === 'From Archimedes' && s.net === 'Telegram', `${tag}: picking Ben opens the send sheet (${JSON.stringify([s.pre, s.net])})`);
    if (SHOTS && layout.desktop) await p.screenshot({ path: path.join(SHOTS, layout.name + '-sheet.png') });
    await p.evaluate(() => window.WosShareSheet.back()); await p.evaluate(() => window.WosShareSheet.back()); await settle(p);
    // 8. Main versus routed threads: each sends as its own agent (Wizard contact: the agent field; WhatsApp: the From line).
    for (const r of ROUTES.slice(1)) {
      for (const who of ['wz-ana', 'wa-miguel']) {
        await openTo(p, '#share-' + r.wid, who); s = await state(p);
        ok(s.send && s.as === `Sends as ${r.label} · James’s agent` && (who === 'wz-ana' ? s.pre === '' : s.pre === 'From ' + r.label), `${tag}: ${r.kind} thread to ${who}: sends as ${r.label} (${JSON.stringify([s.as, s.pre])})`);
        await p.click('.wos-share-send [data-shsn-send]'); await p.waitForTimeout(500);
        const got = [...box.sent.values()].at(-1), words = 'Routed ' + r.kind + ' reply';
        ok(who === 'wz-ana' ? got.as?.name === r.label && got.text === words : got.text === `From ${r.label}\n\n${words}`, `${tag}: ${r.kind} thread: Messenger got ${r.label}'s identity (${JSON.stringify(got)})`);
      }
    }
    // 9. An older Messenger without the route: today's handoff.
    box.mode = 'none'; const opened = (await state(p)).opened.length;
    await openTo(p, '#share-agent', 'wa-miguel'); await p.waitForTimeout(400); s = await state(p);
    const pend2 = await p.evaluate(() => window.__ops.pending('messenger').map(x => x.target));
    ok(!s.send && s.opened.length === opened + 1 && pend2[0] === 'wa-miguel', `${tag}: an older Messenger gets today's handoff (${JSON.stringify([s.opened.at(-1), pend2])})`);
    ok(errs.length === 0, `${tag}: no page errors (${errs.join(' | ')})`);
  } finally { await ctx.close(); server.close(); }
}
(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const layout of [{ name: 'phone', vp: { width: 412, height: 915 }, phone: true, shot: 'phone' }, { name: 'desktop-wide', vp: { width: 1440, height: 900 }, desktop: true }, { name: 'desktop-narrow', vp: { width: 900, height: 800 }, desktop: true }]) {
      try { await run(browser, layout); } catch (e) { ok(false, `${layout.name}: the run stopped: ${String(e.message || e).split('\n')[0]}`); }
    }
  } finally { await browser.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(broken ? (fails.length ? 0 : 1) : (fails.length ? 1 : 0));
})();
