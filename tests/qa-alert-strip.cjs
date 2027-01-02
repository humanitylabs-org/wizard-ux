'use strict';
// The urgent alert strip over Inbox can be opened and dismissed, with and without an Alerts list (wizard-os#2046), in a
// real browser on a synthetic box that keeps the alert records' state (nothing leaves the page). Phone 390x844, desktop
// 1440x900 and 900x800 (QA_SIZES). Scenes:
//   link      no Alerts list, one alert with a link: the tap opens the app page it names, the alert keeps waiting;
//             × dismisses it on the box, Undo brings it back, × again clears it for good (also after a reload)
//   chat      the link is a chat of this Wizard: that chat opens
//   bare      no Alerts list, no source: a sheet with the alert in full, Dismiss in it
//   many      no Alerts list, two alerts: the sheet lists both; × on the strip shows the next one
//   list      with an Alerts list: one alert opens its source, × dismisses it
//   listmany  with an Alerts list, two alerts: the list opens, and a title there opens its source
//   refused   the box refuses the dismissal: the strip comes back and says so
// QA_WEB=<main>/web shows the bug. Shots and report.json in QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://alert-strip-2046.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'alert-strip-evidence');
const SIZES = (process.env.QA_SIZES || '390x844,1440x900,900x800').split(',').map(s => s.split('x').map(Number));
const SCENES = (process.env.QA_SCENES || 'link,chat,bare,many,list,listmany,refused').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const A1 = 'inbox_' + 'a'.repeat(24), A2 = 'inbox_' + 'b'.repeat(24), TITLE = 'Invoice due today', ASK = 'The water company asks for payment before 18:00 today.';
const alert = (id, title, extra = {}) => ({ id, kind: 'alert', agent: 'hermes', thread_id: 'alert_' + id.slice(-6), title, ask: ASK, severity: 'high', state: 'new', created_at: sec - 120, updated_at: sec - 120, ...extra });
const MAIL = '/mail/?message=7';
const THREADS = { t1: { title: 'Saturday ferry', words: 'The 9:00 sailing has four spots.' }, t2: { title: 'Boiler check', words: 'The boiler pressure dropped to 0.4 bar.' } };
const raw = id => ({ id, title: THREADS[id].title, runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), last_active: now / 1000 - 600, message_count: 2, preview: THREADS[id].words, preview_role: 'assistant' });
const RECORDS = {
  link: [alert(A1, TITLE, { link: MAIL })], chat: [alert(A1, TITLE, { link: '/wizard-os-home/?session=t2' })],
  bare: [alert(A1, TITLE, { link: '/wizard-os-home/?inbox=alerts' })],
  many: [alert(A1, TITLE, { link: MAIL }), alert(A2, 'Front door unlocked', { updated_at: sec - 900 })],
};
RECORDS.list = RECORDS.link; RECORDS.listmany = RECORDS.many; RECORDS.refused = RECORDS.link;

async function boot(browser, size, scene, errors) {
  const desk = size[0] > 600, records = structuredClone(RECORDS[scene]), patches = [];
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: !desk, isMobile: !desk, serviceWorkers: 'block' });
  await context.addInitScript(shell => {
    if (window !== top || location.protocol === 'about:' || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
  }, desk ? 'desktop' : 'phone');
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, json = (json, status = 200) => r.fulfill({ status, json });
    if (u.origin !== origin) return r.abort();
    const rec = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
    if (rec && q.method() === 'PATCH') {
      const { action } = q.postDataJSON(), it = records.find(x => x.id === rec[1]); patches.push(action);
      if (scene === 'refused') return json({ error: 'busy' }, 500);
      it.state = action === 'archive' ? 'archived' : 'new'; return json({ record: it });
    }
    if (q.method() !== 'GET') return json(p === '/wizard/v1/ui-preferences' ? { ...(q.postDataJSON() || {}) } : { ok: true });
    if (p === '/wizard/v1/agent-inbox') return json({ records: u.searchParams.get('kind') === 'alert' ? records.filter(x => x.state === 'new') : [], check: null, stay: [] });
    if (p.startsWith('/mail/')) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Mail</title><h1>Message ${u.searchParams.get('message') || 'list'}</h1>` });
    if (p === prefix + 'installed-apps.json') return json({ apps: [] });
    if (p.startsWith('/notifications/')) return json({ items: [], marks: {}, unread: 0, needs: 0 });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
    }
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: { owner: { name: 'Robert Example' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json({ apps: [{ id: 'mail', name: 'Mail', url: '/mail/', type: 'app', source: 'apps.json' }] });
    if (p === '/wizard/v1/agents') return json({ agents: [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }] });
    if (p === '/wizard/v1/sent') return json({ rows: [], next: null, check: null });
    if (p === '/wizard/thread-seen') return json({ v: 1, seen: {} });
    if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] });
    if (p === '/wizard/v1/setup') return json({ first_run: false, seen: true });
    if (p === '/wizard/v1/channels') return json({ schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), tags: true, channels: [{ id: 'home', agent: 'hermes', name: 'Home', order: 0 }].concat(scene.startsWith('list') ? [{ id: 'alerts', agent: 'hermes', name: 'Alerts', order: 1, kind: 'alerts' }] : []).map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false, count: 0 })) });
    if (p === '/wizard/v1/channels/read') return json({ schema: 'wizard.channel-reads/1', at: {} });
    if (p === '/wizard/hermes/api/sessions') return json({ data: u.searchParams.has('channel') ? [] : Object.keys(THREADS).map(raw), has_more: false });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return !THREADS[m[1]] ? json({ error: 'missing' }, 404) : json(m[2] ? { messages: [{ role: 'user', content: 'Check it', timestamp: sec - 700 }, { role: 'assistant', content: THREADS[m[1]].words, timestamp: sec - 600 }] } : { session: raw(m[1]) });
    return json(ownerRead(p));
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  const inbox = async () => { // (each time as on a device that never opened Wizard: no window, list or dismissal remembered here)
    if (page.url().startsWith(origin)) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto('about:blank');
    await page.goto(origin + prefix + (desk ? 'desktop.html' : 'index.html?phone'));
    await page.waitForFunction(d => (d ? window.__wux : window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, desk, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(d => d ? window.__wux.openChatsList() : window.__wos.openSheet('inbox'), desk);
    await page.locator('.ch-list [data-chopen="t1"]').filter({ visible: true }).first().waitFor();
    await page.waitForFunction(() => window.WizLive?.agentInbox?.alertState?.().ok); await nap(900);
  };
  await inbox();
  return { context, page, patches, records, inbox };
}

(async () => {
  const browser = await chromium.launch(), report = [];
  for (const size of SIZES) for (const scene of SCENES) {
    const stem = `${size.join('x')}-${scene}`, errors = [], entry = { stem }; report.push(entry);
    const { context, page, patches, records, inbox } = await boot(browser, size, scene, errors);
    const see = sel => page.locator(sel).filter({ visible: true }), hit = async sel => { await see(sel).first().click(); await nap(1000); };
    const strip = async () => (await see('.ch-alstrip').count()) ? (await see('.ch-alstrip').first().innerText()).trim() : '';
    const shot = name => page.screenshot({ path: path.join(out, `${stem}-${name}.png`) });
    const waits = id => records.find(x => x.id === id).state === 'new';
    const mail = () => page.frames().some(f => f.url() === origin + MAIL);
    const words = async t => (await page.evaluate(() => document.body.innerText)).includes(t);
    try {
      assert.match(await strip(), new RegExp(scene.endsWith('many') ? '2 urgent alerts · ' + TITLE : TITLE)); await shot('1-strip');
      const box = await see('.ch-alstrip').first().boundingBox(); assert.ok(Math.abs(box.height - 33) <= 1, '33 px strip');
      if (scene === 'bare' || scene === 'many') {
        await hit('.ch-alstrip'); await shot('2-open');
        const sheet = see('.ch-sheet'); assert.equal(await sheet.count(), 1, 'the alert opens in a sheet');
        const text = await sheet.innerText(); assert.ok(text.includes(TITLE) && text.includes(ASK), 'in full: ' + text);
        if (scene === 'bare') { await hit('.ch-sheet [data-chaldismiss]'); assert.equal(await strip(), ''); assert.ok(!waits(A1)); }
        else {
          assert.ok(text.includes('Front door unlocked'), 'both'); await page.keyboard.press('Escape'); await nap(500);
          await hit('.ch-alstrip [data-chaldismiss]'); assert.equal(await strip(), 'Front door unlocked', 'the next one shows'); assert.ok(!waits(A1) && waits(A2));
          await shot('3-next'); await hit('.ch-alstrip'); await hit('.ch-sheet [data-chaldismiss]'); assert.equal(await strip(), ''); assert.ok(!waits(A2));
        }
      } else if (scene === 'refused') {
        await hit('.ch-alstrip [data-chaldismiss]'); await shot('2-refused');
        assert.equal(await strip(), TITLE, 'back in the strip'); assert.ok(await words('Couldn’t dismiss it'), 'says so'); assert.equal(await see('[data-chundo]').count(), 0, 'nothing to undo');
      } else {
        if (scene === 'listmany') { await hit('.ch-alstrip'); await shot('2-list'); assert.ok(await see('.ch-alerts').count(), 'the Alerts list'); await hit('.ch-alerts [data-chalopen]'); } else await hit('.ch-alstrip');
        await nap(1200); await shot('3-open');
        if (scene === 'chat') assert.ok(await words(THREADS.t2.words), 'the chat is open'); else assert.ok(mail(), 'the mail is open: ' + page.frames().map(f => f.url()));
        assert.ok(waits(A1), 'opening it dismisses nothing');
        await inbox(); assert.ok(await strip(), 'still there');
        await hit('.ch-alstrip [data-chaldismiss]'); await shot('4-dismissed');
        assert.equal(await strip(), scene === 'listmany' ? 'Front door unlocked' : ''); assert.ok(!waits(A1), 'archived on the box');
        await hit('[data-chundo]'); assert.match(await strip(), new RegExp(TITLE), 'Undo'); assert.ok(waits(A1), 'waiting on the box again');
        await hit('.ch-alstrip [data-chaldismiss]'); assert.ok(!waits(A1), 'dismissed again within seconds'); assert.deepEqual(patches, ['archive', 'snooze', 'archive']);
        await inbox(); assert.doesNotMatch(await strip(), new RegExp(TITLE), 'gone for good');
      }
      assert.deepEqual(errors, []); entry.pass = true;
    } catch (e) { entry.failure = String(e.stack).split('\n').slice(0, 8).join(' '); await shot('failure').catch(() => {}); }
    await context.close();
  }
  await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const failed = report.filter(c => !c.pass); console.log(JSON.stringify({ cases: report.length, passed: report.length - failed.length, failed }, null, 1));
  if (failed.length || !report.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
