'use strict';
// Access levels (wizard-agent-service issue 1089, switch wizard/access-levels) in a real browser: the real shells on a
// stand-in box. Phones 360 and 412 px, desktop 1440 px.
//   Off: Settings has no row for it, the Welcome is Connect your AI as on main, the box is never asked.
//   On, Settings › AI: a row per level; one tap on another AI moves that level only and its sentence names the new one.
//   On, what goes wrong: a level whose start failed is tapped again and again, each tap reaches the box; an answer that is
//     lost after the box made the pick shows the new AI; the switch turned on while Settings is open draws the rows.
//   On, a chat with a repair in it: the card names the app, Approve runs it once, and says what came out.
//   On, a fresh Wizard: the Welcome asks for the assistant's AI only, a private one first; signing in makes it the assistant's.
// Nothing is wider than the screen and every AI button is at least 44 px high.
//   QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-access-levels.cjs
//   QA_BOX=http://127.0.0.1:<port>: a real Agent Service answers /wizard/v1/access-levels instead of the stand-in.
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const WEB = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), OUT = process.env.QA_OUT || path.join(__dirname, '..', 'access-levels-evidence'), BOX = process.env.QA_BOX || '';
const SHELLS = (process.env.QA_SHELLS || 'phone360,phone412,desktop').split(',');
const ID = 'wizard/access-levels', HOME = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const AIS = { claude: { id: 'claude', name: 'Claude', private: false }, chatgpt: { id: 'chatgpt', name: 'ChatGPT', private: false }, tinfoil: { id: 'tinfoil', name: 'Tinfoil', private: true } };
const APPS = Object.values(AIS).map(a => ({ id: 'wizard-' + a.id, name: a.name, url: `/wizard-${a.id}/`, kind: 'wizard', source: 'apps.json', status: 'running' }));
const SLUG = { claude: 'anthropic', chatgpt: 'openai-codex', tinfoil: 'wizard-tinfoil' };
const REPAIR = 'repair_' + 'a1'.repeat(12), T0 = Date.now() / 1000;
APPS.push({ id: 'wizard-mail', name: 'Mail', url: '/wizard-mail/', kind: 'wizard', source: 'apps.json', status: 'running' });
const CHAT = { id: 'qa-repair', title: 'Mail is stuck', runtime: 'direct', status: 'completed', updated_at: new Date(T0 * 1000).toISOString(), last_active: T0, message_count: 2, archived: false, preview: 'I can restart it.' };
let box;
const fresh = (on, ready) => ({ on, signed: new Set(ready ? Object.keys(AIS) : []), ai: { 'app-access': ready ? 'claude' : '', 'no-app-access': '', 'machine-access': '' }, asked: [], picks: [], refuse: 0, fail: '', lose: false, repair: { id: REPAIR, command: 'restart', app: 'wizard-mail', status: 'waiting' }, answers: [] });
const levels = () => ({ schema: 'wizard.access-levels/1', on: true, separate_accounts: false, private_agents: [], levels: Object.entries(box.ai).map(([level, ai]) => ({ level, agent: ai ? (level === 'app-access' ? 'hermes' : level) : null, label: level,
  ai: AIS[ai] || null, model: 'm-1', ...(ai ? {} : { starts_with: AIS[box.ai['app-access']] || null }), choices: [...box.signed].map(x => AIS[x]), kept_by: level === 'app-access' ? 'shared' : 'container', status: box.fail === level ? 'error' : 'running' })) });
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname, chunks = [];
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  req.on('data', c => chunks.push(c)).on('end', async () => {
    const body = Buffer.concat(chunks).toString();
    if (p.startsWith(HOME)) {
      const f = path.join(WEB, decodeURIComponent(p.slice(HOME.length)) || 'index.html');
      if (p === HOME + 'installed-apps.json') return json(200, { apps: APPS });
      if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return json(404, {});
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); return fs.createReadStream(f).pipe(res);
    }
    if (p === '/wizard/v1/access-levels') {
      box.asked.push(req.method); if (req.method === 'POST') box.picks.push(JSON.parse(body));
      if (BOX && box.signed.size) { const r = await fetch(BOX + p, { method: req.method, headers: { 'content-type': 'application/json' }, body: body || undefined }); return json(r.status, await r.json()); }
      if (req.method === 'POST') { const { level, ai } = JSON.parse(body); if (box.refuse-- > 0) return json(409, { error: 'ai_set_in_hermes' }); if (!box.signed.has(ai)) return json(409, { error: 'ai_not_connected' }); box.ai[level] = ai; if (box.lose) { box.lose = false; return req.socket.destroy(); } }
      if (!box.on) return json(200, { schema: 'wizard.access-levels/1', on: false });
      return json(200, levels());
    }
    if (p === '/wizard/v1/repairs/' + REPAIR) {
      if (req.method === 'POST') { const { approve } = JSON.parse(body); box.answers.push(approve); box.repair = { ...box.repair, status: approve ? 'running' : 'declined' }; setTimeout(() => { if (approve) box.repair = { ...box.repair, status: 'done', output: 'Mail restarted' }; }, 1000); }
      return json(200, box.repair);
    }
    if (p === '/wizard/hermes/api/sessions') return json(200, { data: [CHAT], has_more: false });
    if (p.startsWith('/wizard/hermes/api/sessions/' + CHAT.id)) return json(200, p.endsWith('/messages') ? { messages: [{ role: 'user', content: 'Mail is stuck', timestamp: T0 - 70 }, { role: 'assistant', content: `I can restart it.\n\n[WIZARD_ACTION_V1]{"app":"repair","id":"${REPAIR}"}[/WIZARD_ACTION_V1]`, timestamp: T0 - 60 }] } : { session: CHAT });
    if (APPS.some(a => a.url === p)) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><h1>Stand-in sign-in</h1>'); }
    if (p === '/wizard/v1/bootstrap') return json(200, { bootstrap: 1, settings: { agent: { name: 'Oscar' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json(200, { apps: APPS });
    if (p === '/wizard/v1/setup') return json(200, { first_run: !box.ai['app-access'] && !box.signed.size });
    if (p === '/wizard/v1/private-first') return json(200, { schema: 'wizard.private-first/1', on: false, standard_agent: 'hermes', private_agent: null, standard_on: true, offer: null });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return json(404, {});
    if (p === '/wizard/hermes/api/model/options') { const first = [...box.signed][0]; return json(200, { provider: first ? SLUG[first] : '', model: first ? 'm-1' : '', providers: [...box.signed].map(x => ({ slug: SLUG[x], name: AIS[x].name, authenticated: true, auth_type: 'oauth', models: ['m-1'] })) }); }
    if (!['GET', 'HEAD'].includes(req.method)) return json(405, {});
    json(200, ownerRead(p) ?? {});
  });
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(), errors = [];
  const device = async (shell, { on, done }) => {
    const phone = shell !== 'desktop', ctx = await browser.newContext({ viewport: phone ? { width: +shell.slice(5), height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
    await ctx.addInitScript(({ on, done, ID }) => { if (window !== top || sessionStorage.qa) return; sessionStorage.qa = 1;
      for (const [k, v] of Object.entries({ 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.skin': 'nebula', ...(done ? { 'wos.welcome.v1': 'done' } : {}), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [ID]: true } : {} }) })) localStorage.setItem(k, v); }, { on, done, ID });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(`${shell}: ${e.message}`));
    await page.goto(base + HOME + (phone ? 'index.html?phone' : 'desktop.html'));
    await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    return { ctx, page };
  };
  const fits = async (page, sel) => { const bad = await page.$$eval(sel, n => n.filter(x => x.offsetParent && (x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > innerWidth + 1 || x.getBoundingClientRect().left < -1)).map(x => x.className + ': ' + x.textContent.slice(0, 40))); assert.deepEqual(bad, [], 'fits the screen'); };
  try {
    for (const shell of SHELLS) for (const on of [false, true]) {
      box = fresh(on, true);
      const { ctx, page } = await device(shell, { on, done: true }), shot = n => page.screenshot({ path: path.join(OUT, `${shell}-${n}.png`) });
      await page.evaluate(() => (window.__wos?.openSettings || window.__wux?.openSettings)?.('ai')); await page.waitForTimeout(1200);
      const row = name => page.locator(`[data-al-level="${name}"]`).filter({ visible: true }).first();
      if (!on) { assert.equal(await page.locator('[data-al-levels]').count(), 0); assert.deepEqual(box.asked, [], 'off: the box is never asked'); await shot('settings-off'); await ctx.close(); continue; }
      await row('app-access').waitFor({ timeout: 10000 }); await page.waitForTimeout(500); await shot('settings-on');
      assert.match(await row('app-access').innerText(), /(Claude|ChatGPT) will see the app data your assistant uses/);
      const before = await row('app-access').innerText();
      const other = row('no-app-access').locator('[data-al-pick$=":chatgpt"]'); assert.ok((await other.boundingBox()).height >= 44, 'easy to tap');
      await other.click(); await row('no-app-access').locator('[aria-checked="true"][data-al-pick$=":chatgpt"]').waitFor(); await page.waitForFunction(() => !document.querySelector('[data-al-pick][disabled]'), null, { timeout: 60000 });
      assert.match(await row('no-app-access').innerText(), /ChatGPT will see what you type/); assert.equal(await row('app-access').innerText(), before, 'the other rows stay');
      assert.deepEqual(box.picks, [{ level: 'no-app-access', ai: 'chatgpt' }]);
      await fits(page, '.al-row, .al-row p, .al-ai'); await row('machine-access').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot('settings-picked'); await ctx.close();
    }
    if (!BOX) for (const shell of SHELLS) {
      box = fresh(false, true);
      const { ctx, page } = await device(shell, { on: false, done: true }), phone = shell !== 'desktop', shot = n => page.screenshot({ path: path.join(OUT, `${shell}-${n}.png`) });
      const row = name => page.locator(`[data-al-level="${name}"]`).filter({ visible: true }).first(), chip = (name, ai) => row(name).locator(`[data-al-pick="${name}:${ai}"]`);
      const idle = () => page.waitForFunction(() => !document.querySelector('[data-al-pick][disabled]'), null, { timeout: 20000 });
      // Turned on while Settings is open; the box reads the switch a moment later.
      await page.evaluate(() => (window.__wos?.openSettings || window.__wux?.openSettings)?.('ai')); await page.waitForTimeout(800);
      await page.evaluate(ID => window.WosExperience.toggle(ID), ID); await page.locator('[data-al-levels]').filter({ visible: true }).filter({ hasText: 'Turning it on' }).waitFor({ timeout: 15000 });
      assert.doesNotMatch(await page.locator('[data-al-levels]').first().innerText(), /Update this Wizard/); box.on = true;
      await row('app-access').waitFor({ timeout: 15000 });
      // A start that fails: every tap on the same AI is a new try.
      box.fail = 'no-app-access'; await chip('no-app-access', 'chatgpt').click(); await row('no-app-access').filter({ hasText: 'Tap its AI to try again' }).waitFor(); await idle();
      for (let n = 2; n <= 4; n++) { await chip('no-app-access', 'chatgpt').click(); await page.waitForTimeout(400); await idle(); assert.equal(box.picks.length, n, `tap ${n} reaches the box`); }
      await shot('settings-failed'); box.fail = ''; await chip('no-app-access', 'chatgpt').click(); await row('no-app-access').filter({ hasText: 'Runs in a container of its own' }).waitFor();
      // The box made the pick and its answer got lost.
      box.lose = true; await chip('app-access', 'tinfoil').click(); await row('app-access').locator('[aria-checked="true"][data-al-pick$=":tinfoil"]').waitFor(); await idle();
      assert.match(await row('app-access').innerText(), /Tinfoil runs in sealed hardware/); assert.equal(await row('app-access').locator('[role="alert"]').count(), 0);
      await ctx.close();

      box = fresh(true, true);
      const chat = await device(shell, { on: true, done: true });
      await chat.page.evaluate(phone => phone ? window.__wos.openSheet('inbox') : window.__wux.openChatsList(), phone);
      const line = chat.page.locator(`[data-chopen="${CHAT.id}"]`).filter({ visible: true }).first(); await chat.page.waitForTimeout(800);
      if (phone && !await line.isVisible()) await chat.page.evaluate(() => window.__wos.back?.());
      await line.click(); const card = chat.page.locator(`[data-action-card="repair/${REPAIR}"]`).filter({ visible: true }).first();
      await card.filter({ hasText: 'Restart Mail' }).waitFor({ timeout: 15000 }); assert.deepEqual(box.answers, [], 'nothing runs before Approve'); await chat.page.waitForTimeout(600);
      await fits(chat.page, '[data-action-card]'); await chat.page.screenshot({ path: path.join(OUT, `${shell}-repair.png`) });
      await card.locator('[data-act="rp-yes"]').click(); await card.filter({ hasText: '✓ Done' }).waitFor({ timeout: 15000 }); assert.deepEqual(box.answers, [true]);
      assert.match(await card.innerText(), /What it printed/); await chat.ctx.close();
    }
    if (!BOX) for (const shell of SHELLS) for (const on of [false, true]) {
      box = fresh(on, false);
      const { ctx, page } = await device(shell, { on, done: false }), title = () => page.locator('.wl-card h2').textContent();
      await page.waitForFunction(() => window.WosWelcome?.active, null, { timeout: 25000 }); await page.waitForTimeout(500);
      if (/^Name your/.test(await title())) await page.locator('.wl-card [data-wl="skip-name"]').click();
      await page.waitForTimeout(400); await page.screenshot({ path: path.join(OUT, `${shell}-welcome-${on ? 'on' : 'off'}.png`) });
      const choices = await page.$$eval('.wl-card [data-wl="provider"]', b => b.map(x => x.dataset.app));
      if (!on) { assert.equal(await title(), 'Connect your AI'); assert.deepEqual(choices, ['wizard-claude', 'wizard-chatgpt']); assert.deepEqual(box.asked, []); await ctx.close(); continue; }
      assert.equal(await title(), 'Which AI should be your assistant?'); assert.deepEqual(choices, ['wizard-tinfoil', 'wizard-claude', 'wizard-chatgpt']);
      await fits(page, '.wl-choice, .wl-head p');
      await page.locator('[data-wl="provider"][data-app="wizard-claude"]').click(); await page.waitForSelector('.wl-frame iframe'); box.refuse = 1; box.signed.add('claude');
      await page.locator('.wl-card [role="alert"]').filter({ hasText: 'set in Hermes' }).waitFor({ timeout: 15000 }); assert.equal(await title(), 'Which AI should be your assistant?', 'a refusal keeps the question');
      box.picks = []; await page.locator('[data-wl="provider"][data-app="wizard-claude"]').click();
      await page.waitForFunction(() => document.querySelector('.wl-card h2')?.textContent === 'Pick a skin', null, { timeout: 15000 });
      assert.deepEqual(box.picks, [{ level: 'app-access', ai: 'claude' }], 'one question, one answer'); await ctx.close();
    }
    assert.deepEqual(errors, []); console.log('access levels: ok');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
