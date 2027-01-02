// Browser QA for wizard-ux issue 3440 (on for everyone): sharing an agent's reply to a Messenger person takes one
// picker, suggests the people the owner really shares to, and sends as the agent from every pick.
// Real Chromium, the real chat-kit.js + share-sheet.js (+ css). A fake box: 40 Messenger chats (10 busy groups on top
// of the list Messenger publishes), Messenger's own chat directory and owner send route, and the Pages file API.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-share-one-picker.cjs
//   QA_WEB=<an older web/> QA_EXPECT=broken: prints what the older share sheet does, and fails if it already works.
//   QA_SHOTS=<dir>: phone-size (412 px) shots: share.png, pick.png, search.png, send.png.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '', BROKEN = process.env.QA_EXPECT === 'broken';
const REPLY = 'Lunch moved to 1 pm at Lola. I booked a table for four.';
const ROUTES = [{ kind: 'main', wid: 'w1', thread: 't1', routed: '', agent: 'archimedes', label: 'Archimedes' },
  { kind: 'host-profile', wid: 'w2', thread: 't2', routed: 'oscar', agent: 'oscar', label: 'Oscar' },
  { kind: 'container', wid: 'w3', thread: 't3', routed: 'nova', agent: 'nova', label: 'Nova' },
  { kind: 'restricted', wid: 'w4', thread: 't4', routed: 'private', agent: 'private', label: 'Private' }];
const NOW = Date.now(), LABEL = { messenger: 'Wizard', telegram: 'Telegram', whatsapp: 'WhatsApp' };
const chat = (id, name, network, last, group = false) => ({ id, display_name: name, group, identities: [{ network, kind: group ? 'group' : 'person' }], last: last ? { timestamp: last, text: 'x' } : undefined });
const CHATS = [...Array.from({ length: 10 }, (_, i) => chat('g' + i, 'Busy group ' + (i + 1), 'telegram', NOW - i * 1000, true)),
  ...Array.from({ length: 27 }, (_, i) => chat('p' + i, 'Person ' + String(i + 1).padStart(2, '0'), 'whatsapp', NOW - 3600e3 - i * 60e3)),
  chat('wz-miguel', 'Miguel', 'messenger', NOW - 20 * 864e5), chat('tg-ben', 'Ben Okafor', 'telegram', NOW - 30 * 864e5), chat('wa-ana', 'Ana Ruiz', 'whatsapp', 0)];
const detail = c => (c.group ? 'Group' : c.identities.map(i => i.network[0].toUpperCase() + i.network.slice(1)).join(' · '));
const PUBLISHED = CHATS.slice(0, 12).map(c => ({ id: c.id, name: c.display_name, detail: detail(c), lastActivity: c.last.timestamp }));
const page = () => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/wizard-os-home/core/base.css"><link rel="stylesheet" href="/wizard-os-home/core/chats.css"><link rel="stylesheet" href="/wizard-os-home/core/share-sheet.css">
</head><body style="margin:0;background:#111;color:#eee;font:15px system-ui"><div id="toast" class="toast" role="status" aria-live="polite"></div>
${ROUTES.map((r, i) => `<div data-chats="${r.wid}" style="position:fixed;left:16px;top:${60 + 50 * i}px"><button id="share-${r.wid}">Share ${r.kind} reply</button></div>`).join('')}
<button id="share-own" style="position:fixed;left:16px;top:300px">Share my words</button><button id="share-photo" style="position:fixed;left:16px;top:350px">Share photo</button>
<script>window.WizCore = { apps: () => ({ APP: { messenger: { id: 'messenger', name: 'Messenger', kind: 'wizard', url: '/messenger/' } } }) };
window.WizConfig = { owner: () => 'James', agent: () => 'Wizard' };
const ROUTES = ${JSON.stringify(ROUTES)};
window.WosAgents = { get: id => { const r = ROUTES.find(x => x.agent === id); return r ? { id, label: r.label, kind: r.kind } : null; }, visible: () => [], isPrivate: a => a?.kind === 'restricted', defaultId: () => 'archimedes' };
window.__wos = { wins: Object.fromEntries(ROUTES.map(r => [r.wid, { id: r.wid, app: 'chats', thread: r.thread }])), live: { agentOf: t => ROUTES.find(r => r.thread === t)?.routed || '' }, chats: {} };
window.__opened = []; window.WizOpenApp = (id, p) => { window.__opened.push(p ? id + ' ' + p : id); return true; };
window.WizAppServices = { claimShare: o => { window.__ops = o; return true; } };</script>
<script src="/wizard-os-home/core/chat-kit.js"></script><script src="/wizard-os-home/core/share-sheet.js"></script>
<script>for (const r of ROUTES) document.getElementById('share-' + r.wid).onclick = () => { window.__r = WosChat.shareAssistantText(${JSON.stringify(REPLY)}); };
document.getElementById('share-own').onclick = () => { window.__r = WosChat.shareText('See you at 1, my treat'); };
document.getElementById('share-photo').onclick = () => { window.__r = WosShareSheet.show({ file: new File([new Uint8Array([137, 80, 78, 71])], 'p.png', { type: 'image/png' }) }, () => 'unsupported'); };</script>
</body></html>`;
function serve() {
  const box = { mode: 'ok', sessionAsks: 0, sent: new Map(), files: new Map(), n: 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), json = (s, v) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    const body = f => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => f(JSON.parse(b || '{}'))); };
    if (u.pathname === '/wizard-os-home/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page()); }
    if (u.pathname === '/messenger/api/unified/directory') {
      if (box.mode !== 'ok') return json(401, { error: 'Open Messages from Wizard to reconnect', code: 'unauthorized' });
      const rows = g => CHATS.filter(c => c.group === g).map(({ group, last, ...c }) => c);
      return json(200, { ok: true, result: { people: rows(false), groups: rows(true) } });
    }
    if (u.pathname === '/messenger/api/view/session') {
      box.sessionAsks++; if (box.mode === 'locked') return json(401, { code: 'session_unlock_required' });
      box.mode = 'ok'; return json(200, { ok: true, result: { authenticated: true } });
    }
    if (u.pathname === '/messenger/api/agent-send') return body(b => {
      if (req.headers['x-wizard-send'] !== '1') return json(403, { code: 'send_header_required' });
      const c = CHATS.find(x => x.id === b.chat_id); if (!c) return json(404, { ok: false, state: 'failed', error: 'not_found' });
      const net = c.identities[0].network, out = (b.as_agent && net !== 'messenger' ? `From ${b.as_agent.name}\n\n` : '') + b.text;
      if (b.preview === true) return json(200, { state: 'preview', network: net, network_label: LABEL[net], text: out });
      if (!box.sent.has(b.request_id)) box.sent.set(b.request_id, { chat: c.id, text: out, as: b.as_agent || null });
      return json(200, { state: 'sent', message_id: 'm' + box.sent.size });
    });
    const file = /^\/wizard\/v1\/pages\/wizard-share\/([a-z]+\.json)$/.exec(u.pathname)?.[1];
    if (file) {
      const f = box.files.get(file);
      if (req.method === 'GET') return f ? json(200, f) : json(404, { error: 'file_not_found' });
      return body(b => {
        if ((b.version ?? null) !== (f?.version ?? null)) return json(409, { error: 'stale_version', current: { text: f?.text || '', version: f?.version ?? null, exists: !!f } });
        box.files.set(file, { text: b.text, version: 'v' + (++box.n) }); json(200, { version: 'v' + box.n });
      });
    }
    const p = path.join(WEB, u.pathname.replace(/^\/wizard-os-home\//, '/'));
    if (!p.startsWith(WEB) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(p).pipe(res);
  });
  return { server, box };
}
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const settle = p => p.waitForTimeout(350);
const names = (p, sel) => p.$$eval(sel, els => els.map(e => e.querySelector('.shs-nm, .shsn-nm')?.textContent || '').filter(Boolean));
const people = p => names(p, '.wos-share [data-shs-people] .shs-person');
const picks = p => names(p, '.wos-share-pick.on [data-shsn-pick]');
const shot = (p, name) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, name + '.png') }) : null);
const openPicker = async (p, button) => { await p.click(button); await settle(p); await p.click('.wos-share [data-shs-apps] [data-shs-app="messenger"]'); await settle(p); };
async function sendTo(p, button, name) {
  await openPicker(p, button);
  await p.fill('.wos-share-pick [data-shsn-find]', name); await settle(p);
  await p.click('.wos-share-pick.on [data-shsn-pick]:visible'); await settle(p);
  await p.click('.wos-share-send.on [data-shsn-send]'); await settle(p);
}
const TOP = ['Ana Ruiz', 'Ben Okafor', 'Miguel'], three = l => JSON.stringify(l.slice(0, 3).sort()) === JSON.stringify(TOP);
async function device(browser, base, layout) {
  const ctx = await browser.newContext({ viewport: layout.vp, ...(layout.phone ? { isMobile: true, hasTouch: true } : {}) }), p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(base); await p.waitForFunction(() => !!window.WosShareSheet);
  if (layout.desktop) await p.evaluate(() => { document.documentElement.dataset.shell = 'desktop'; });
  return { ctx, p };
}
const publish = p => p.evaluate(t => { window.__ops.register('messenger', { accepts: ['text', 'url', 'image', 'file'] }); window.__ops.setTargets('messenger', t); }, PUBLISHED);
async function run(browser, layout) {
  const { server, box } = serve(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/wizard-os-home/index.html`, tag = layout.name;
  const { ctx, p } = await device(browser, base, layout), all = [ctx];
  try {
    await publish(p);
    if (BROKEN) {
      await p.click('#share-w1'); await settle(p); const row = await people(p);
      await p.click('.wos-share [data-shs-apps] [data-shs-app="messenger"]'); await settle(p); const list = await picks(p);
      const search = await p.$('.wos-share-pick [data-shsn-find]');
      console.log(`${tag}: People row: ${row.join(', ')}\n${tag}: Send to…: ${list.length} of ${CHATS.length} chats, search: ${!!search}, Miguel: ${list.includes('Miguel')}`);
      if (await p.$('[data-shsn-more]')) await p.click('[data-shsn-more]');
      await settle(p); const handed = await p.evaluate(() => window.__ops.pending('messenger').map(x => x.text));
      console.log(`${tag}: "Another chat in Messenger…" hands Messenger's own picker the plain text ${JSON.stringify(handed)}`);
      ok(!search && !list.includes('Miguel') && /^From \w+:/.test(handed[0] || ''), `${tag}: the older share sheet is broken as reported`);
      return;
    }
    // Ask 1: one searchable picker with every chat, in two steps after Share.
    await openPicker(p, '#share-w1'); let list = await picks(p);
    ok(list.length === CHATS.length && new Set(list).size === list.length, `${tag}: Messenger in Apps lists all ${CHATS.length} chats once (${list.length})`);
    ok(!(await p.$('[data-shsn-more]')), `${tag}: no "Another chat in Messenger…"`);
    await p.fill('.wos-share-pick [data-shsn-find]', 'migu'); await settle(p); list = await p.$$eval('.wos-share-pick.on [data-shsn-pick]', e => e.filter(x => x.offsetParent).map(x => x.textContent));
    ok(list.length === 1 && /Miguel/.test(list[0]), `${tag}: searching finds Miguel (${list})`);
    if (layout.shot) await shot(p, 'search');
    await p.click('.wos-share-pick.on [data-shsn-pick]:visible'); await settle(p);
    const sheet = await p.evaluate(() => ({ as: document.querySelector('.wos-share-send.on [data-shsn-as]')?.textContent, text: document.querySelector('.wos-share-send.on [data-shsn-text]')?.value, opened: window.__opened.length }));
    ok(sheet.as === 'Sends as Archimedes · James’s agent' && sheet.text === REPLY && !sheet.opened, `${tag}: picking him opens the Send sheet as the agent, Messenger is not opened (${JSON.stringify(sheet)})`);
    if (layout.shot) await shot(p, 'send');
    // Ask 2: only a real send counts. Cancel first: nobody is suggested for a pick that was not sent.
    await p.click('.wos-share-send.on [data-shsn-cancel]'); await settle(p); await p.evaluate(() => WosShareSheet.back()); await settle(p);
    await p.click('#share-w1'); await settle(p); ok(!(await people(p)).includes('Miguel'), `${tag}: a cancelled pick is not counted`);
    await p.evaluate(() => WosShareSheet.back()); await settle(p);
    // Ask 3: each agent kind's reply goes out as that agent; a Wizard chat gets the field, a bridged one the From line.
    for (const r of ROUTES) await sendTo(p, '#share-' + r.wid, r.kind === 'container' ? 'Ben' : 'Miguel');
    const sent = [...box.sent.values()];
    ok(sent.length === 4 && sent.every((s, i) => s.as?.name === ROUTES[i].label && s.as.owner === 'James'), `${tag}: main, host-profile, container and restricted replies go as their own agent (${JSON.stringify(sent.map(s => s.as?.name))})`);
    ok(sent[0].text === REPLY && sent[2].text === 'From Nova\n\n' + REPLY && sent.every(s => !/^From [^\n]+:/.test(s.text)), `${tag}: the Wizard chat gets the words alone, Telegram gets Messenger's From line, never "From Archimedes:"`);
    for (const n of ['Ben', 'Ben', 'Ana', 'Ana', 'Ana']) await sendTo(p, '#share-own', n);
    ok([...box.sent.values()].at(-1).as === null, `${tag}: the owner's own words go as his own`);
    await p.click('#share-w1'); await settle(p); list = await people(p); if (layout.shot) await shot(p, 'share');
    ok(three(list), `${tag}: the People row starts with the 3 he shares to (${list.join(', ')})`);
    await p.click('.wos-share [data-shs-apps] [data-shs-app="messenger"]'); await settle(p); list = await picks(p); if (layout.shot) await shot(p, 'pick');
    ok(three(list) && list.length === CHATS.length, `${tag}: Send to… starts with the same 3 (${list.slice(0, 5).join(', ')})`);
    await p.waitForTimeout(2200); // the count reaches the box about 2 s after a send
    await publish(p); // Messenger publishes its busy groups again: the 3 stay on top
    // Every device agrees: a browser that never shared.
    const b = await device(browser, base, layout); all.push(b.ctx); await publish(b.p); await settle(b.p);
    await b.p.click('#share-w1'); await settle(b.p); list = await people(b.p);
    ok(three(list), `${tag}: a second device shows the same 3 (${list.slice(0, 4).join(', ')})`);
    await b.p.evaluate(() => WosShareSheet.back()); await settle(b.p);
    // Pictures keep today's path: Messenger opens and asks who.
    await b.p.click('#share-photo'); await settle(b.p); await b.p.click('.wos-share [data-shs-apps] [data-shs-app="messenger"]'); await settle(b.p);
    let st = await b.p.evaluate(() => ({ opened: window.__opened, pend: window.__ops.pending('messenger').map(x => x.kind), pick: !!document.querySelector('.wos-share-pick.on') }));
    ok(st.opened.length === 1 && st.pend[0] === 'image' && !st.pick, `${tag}: a picture is handed to Messenger as today (${JSON.stringify(st)})`);
    // A browser where Messenger has no session yet: opening the picker signs it in the way Messenger's own page does.
    box.mode = 'nosession'; const c = await device(browser, base, layout); all.push(c.ctx); await publish(c.p);
    await openPicker(c.p, '#share-w1'); list = await picks(c.p);
    ok(list.length === CHATS.length && box.sessionAsks === 1, `${tag}: with no Messenger session yet the full list still loads (${list.length})`);
    // Locked with a passphrase: the known people stay, one button opens Messenger, and choosing goes on as the agent.
    box.mode = 'locked'; const d = await device(browser, base, layout); all.push(d.ctx); await publish(d.p);
    await openPicker(d.p, '#share-w1'); ok((await picks(d.p)).length >= 12 && !!(await d.p.$('.wos-share-pick.on [data-shsn-unlock]')), `${tag}: locked: known people plus "Open Messenger"`);
    await d.p.click('.wos-share-pick.on [data-shsn-unlock]'); await settle(d.p);
    st = await d.p.evaluate(() => ({ opened: window.__opened, pend: window.__ops.pending('messenger').length, bar: document.querySelector('.wos-sent-bar')?.textContent }));
    ok(st.opened.length === 1 && st.pend === 0 && /Choose/.test(st.bar || ''), `${tag}: it opens Messenger with nothing pasted, and offers to choose (${JSON.stringify(st)})`);
    box.mode = 'ok'; await d.p.click('.wos-sent-bar [data-wsb="choose"]'); await settle(d.p);
    await d.p.fill('.wos-share-pick [data-shsn-find]', 'miguel'); await settle(d.p); await d.p.click('.wos-share-pick.on [data-shsn-pick]:visible'); await settle(d.p);
    await d.p.click('.wos-share-send.on [data-shsn-send]'); await settle(d.p);
    const end = [...box.sent.values()].at(-1); ok(end.chat === 'wz-miguel' && end.as?.name === 'Archimedes' && end.text === REPLY, `${tag}: after unlocking it still goes out as the agent`);
    ok([p, b.p, c.p, d.p].every(x => !x.errs.length), `${tag}: no page errors (${[p, b.p, c.p, d.p].flatMap(x => x.errs)})`);
  } finally { for (const x of all) await x.close(); server.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const l of [{ name: 'phone 412', vp: { width: 412, height: 915 }, phone: true, shot: true }, { name: 'phone 390', vp: { width: 390, height: 844 }, phone: true },
      { name: 'window 900', vp: { width: 900, height: 800 }, desktop: true }, { name: 'desktop 1440', vp: { width: 1440, height: 900 }, desktop: true }]) await run(browser, l);
  } finally { await browser.close(); }
  console.log(fails.length ? `\n${fails.length} failed` : '\nall passed'); process.exit(fails.length ? 1 : 0);
})();
