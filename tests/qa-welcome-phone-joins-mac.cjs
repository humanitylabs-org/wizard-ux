// Browser QA for wizard-ux#3168: a phone paired with a Wizard set up on a Mac never starts a second onboarding.
// Real Chromium, the real phone shell (web/index.html) at phone size (412 px), fresh phone storage, on a fake box shaped
// like a standard Mac guest after Mac setup: the AI is connected, the Agent Service still says first_run true (Mac setup
// never marks it seen), there is no /wizard-setup/ on the private address (Mac setup has no phone step), and the setup's
// "Meet <name>" chat has no Hermes message (the chat onboarding's lines are scripted on the device), so the Service's
// chat list (no state.db on a Mac guest) leaves it out. The box's ui-preferences hold chatOnboarding for that chat.
//   mid:     the owner pairs at the chat onboarding's phone step -> no Welcome; the phone opens the Meet chat at that
//            same step (its phone line shows), and the box still holds one onboarding (no second chat made)
//   after:   the onboarding finished with taps only (still no Hermes message) -> no Welcome, the Meet chat opens
//   chatted: the Meet chat has messages and is listed -> no Welcome, it opens (as before)
//   fresh:   a new Wizard with no chat and no chat onboarding -> the Welcome still opens (unchanged)
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-welcome-phone-joins-mac.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: mid and after must fail there.
//   QA_SHOTS=<dir>: <case>.png per case. QA_CASES=mid,after to pick cases.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const CASES = (process.env.QA_CASES || 'mid,after,chatted,fresh').split(',');
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const now = Date.now(), iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z'), t36 = t => Math.round(t).toString(36);
const MEET = 'wizard_' + (now - 600e3) + '_aaaaaaaaaaaa';
const row = over => ({ id: MEET, title: 'Meet Oscar', source: 'wizard-mobile', started_at: (now - 600e3) / 1000, last_active: (now - 60e3) / 1000, message_count: 0, archived: false, ...over });
const onboarding = at => ({ chat: MEET, startedAt: iso(now - 600e3), host: 'mac', at, paused: false, steps: at === 'done' ? { importer: 'later', phone: 'later', messenger: 'later' } : { importer: 'later' },
  log: at === 'done'
    ? [`bot:welcome:${t36(now - 590e3)}`, `me:welcome.start:${t36(now - 580e3)}`, `bot:importer:${t36(now - 580e3)}`, `me:importer.later:${t36(now - 570e3)}`, `bot:phone:${t36(now - 570e3)}`, `me:phone.later:${t36(now - 560e3)}`, `bot:messenger:${t36(now - 560e3)}`, `me:messenger.later:${t36(now - 550e3)}`, `bot:finish:${t36(now - 550e3)}`, `me:finish.no:${t36(now - 540e3)}`]
    : [`bot:welcome:${t36(now - 590e3)}`, `me:welcome.start:${t36(now - 580e3)}`, `bot:importer:${t36(now - 580e3)}`, `me:importer.later:${t36(now - 570e3)}`, `bot:phone:${t36(now - 570e3)}`] });

let box = null;
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    if (req.method !== 'GET' && req.method !== 'HEAD') box.writes.push(`${req.method} ${p}`);
    if (p === '/') { res.writeHead(302, { location: '/wizard-os-home/' }); return res.end(); }
    if (p.startsWith('/wizard-os-home/')) {
      let f = path.join(WEB, decodeURIComponent(p.slice('/wizard-os-home/'.length)) || 'index.html');
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/wizard/v1/bootstrap') return json(res, 200, { bootstrap: 1, settings: { agent: { name: 'Oscar' }, owner: { name: 'Sam' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json(res, 200, { apps: [] });
    if (p === '/wizard/hermes/api/model/options') return json(res, 200, { provider: 'claude-subscription-directsdk-experimental', providers: [
      { slug: 'claude-subscription-directsdk-experimental', name: 'Claude', authenticated: true, auth_type: 'external' }] });
    if (p === '/wizard/v1/setup') return json(res, 200, { first_run: true, items: [] });
    if (p === '/wizard/v1/private-first') return json(res, 200, { schema: 'wizard.private-first/1', on: false, private_agent: null, standard_on: true, offer: 'open' });
    if (p === '/wizard/v1/setup/seen') return json(res, 200, { ok: true });
    if (p === '/wizard/v1/ui-preferences') {
      if (req.method === 'PUT' || req.method === 'PATCH') { try { Object.assign(box.prefs, JSON.parse(raw || '{}')); } catch (e) {} }
      return json(res, 200, box.prefs);
    }
    if (p === '/wizard/v1/setup/phone') return json(res, 200, { step: 'phone_seen' });
    if (p === '/wizard/hermes/api/sessions' && req.method === 'GET') return json(res, 200, { data: box.sessions });
    if (p === `/wizard/hermes/api/sessions/${MEET}/messages`) return json(res, 200, { data: box.messages });
    if (p === `/wizard/hermes/api/sessions/${MEET}`) return json(res, 200, { session: row({ message_count: box.messages.length }) });
    if (p === '/wizard/hermes/api/sessions' && req.method === 'POST') { box.newChats++; return json(res, 200, { session: { id: 'wizard_new' } }); }
    if (process.env.QA_DEBUG) console.log('404', req.method, p);
    json(res, 404, { error: 'not here' });
  });
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const fails = [], notes = [];
  const fail = (k, m) => fails.push(`${k}: ${m}`);
  for (const k of CASES) {
    const chatted = k === 'chatted', fresh = k === 'fresh';
    box = {
      prefs: fresh ? {} : { chatOnboarding: onboarding(k === 'mid' ? 'phone' : 'done') },
      sessions: chatted ? [row({ message_count: 2 })] : [],
      messages: chatted ? [{ role: 'user', content: 'Hi', timestamp: now / 1000 - 300 }, { role: 'assistant', content: 'Hello Sam!', timestamp: now / 1000 - 295 }] : [],
      writes: [], newChats: 0,
    };
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', e => notes.push(`${k} pageerror: ${e.message}`));
    await page.goto(base + '/wizard-os-home/');
    await page.waitForFunction(() => (window.__welcomeLog || []).some(s => /^boot:/.test(s) && s !== 'boot:busy'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3500);
    const st = await page.evaluate(() => ({ welcome: !!window.WosWelcome?.active, title: document.querySelector('.wl-card h2')?.textContent?.trim() || '',
      log: (window.__welcomeLog || []).join(' '), href: location.href, text: document.body.innerText.slice(0, 4000) }));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${k}.png`) }); }
    if (fresh) {
      if (!st.welcome) fail(k, `a new Wizard got no Welcome (log ${st.log})`);
      else notes.push(`${k}: the Welcome opens ("${st.title}") as before`);
    } else {
      if (st.welcome) fail(k, `the phone started a second onboarding: "${st.title}" (log ${st.log})`);
      else {
        const inMeet = st.href.includes(encodeURIComponent(MEET)) || st.href.includes(MEET) || /Meet Oscar/.test(st.text);
        if (!inMeet) fail(k, `no Welcome, but the Meet chat did not open (href ${st.href}, log ${st.log})`);
        else if (k === 'mid' && !/Use Wizard on the go/.test(st.text)) fail(k, 'the Meet chat opened without the onboarding at its phone step');
        else notes.push(`${k}: no Welcome; the Meet chat opened${k === 'mid' ? ' at the phone step' : ''} (log ${st.log})`);
      }
      if (box.newChats) fail(k, `${box.newChats} new chat(s) made on the box`);
      if (box.writes.includes('POST /wizard/v1/setup/seen')) fail(k, 'the phone marked the first run seen (that takes the private AI offer from the Mac)');
    }
    await ctx.close();
  }
  await browser.close(); server.close();
  for (const n of notes) console.log('ok  ', n);
  for (const f of fails) console.log('FAIL', f);
  if (BROKEN) {
    const want = CASES.filter(c => c === 'mid' || c === 'after');
    const broke = want.filter(c => fails.some(f => f.startsWith(c + ':')));
    console.log(broke.length === want.length ? `broken as expected: ${broke.join(', ')}` : `NOT broken on this web/: ${want.filter(c => !broke.includes(c)).join(', ')}`);
    process.exit(broke.length === want.length ? 0 : 1);
  }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
