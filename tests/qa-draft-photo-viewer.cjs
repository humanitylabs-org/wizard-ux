'use strict';
// A photo attached to a message opens in Wizard's viewer before it is sent (wizard-ux issue 3288). The real shells on a
// disposable synthetic box: phone (390x844, taps), desktop (1440x900) and narrow desktop (900x800, mouse and keyboard), in
// a new chat, a reply, and a reply in a thread of a host-profile, a container and a restricted agent:
//   while it uploads and after, the thumbnail opens the viewer; closing it (Escape / Back / x) leaves the words, the
//   attachments and the chat as they were; the thumbnail's x only removes; a PDF chip opens nothing; a sent photo still opens.
//   QA_EXPECT=broken (QA_WEB=<main copy>/web) records main: the thumbnail does nothing.
//   QA_SHELLS=phone,desktop,narrow  QA_WHERE=new chat,reply,host,container,restricted  QA_SKIN=nebula  QA_OUT=<dir> screenshots
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://draft-photo.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-draft-photo-viewer');
const broken = process.env.QA_EXPECT === 'broken', skin = process.env.QA_SKIN || 'nebula';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const PNG = fs.readFileSync(path.join(repo, 'web', 'robert-thread-orb.png'));
const now = Date.now() / 1000, SID = 'wizard_1790000000000_aaaaaaaaaaaa';
const CHIPS = `\n\n[WIZARD_FILE_CHIPS_V1]\n${JSON.stringify([{ id: 'sent-1', filename: 'sent.png', mime: 'image/png', bytes: PNG.length }])}\n[/WIZARD_FILE_CHIPS_V1]`;
const rows = [{ id: 1, session_id: SID, role: 'user', content: 'Look at this' + CHIPS, timestamp: now - 90 }, { id: 2, session_id: SID, role: 'assistant', content: 'A fine picture.', timestamp: now - 60 }];
const session = { id: SID, source: 'wizard-mobile', model: 'gpt-6.1-sol', provider: 'openai-codex', title: 'A picture', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 100, last_active: now - 60,
  wizard_last_user_at: now - 90, wizard_last_assistant_at: now - 60, wizard_activity_at: now - 60, latest_message: { role: 'assistant', content: 'A fine picture.', timestamp: now - 60 }, last_user_message: { role: 'user', content: 'Look at this', timestamp: now - 90 } };

const KINDS = ['host', 'container', 'restricted'], idOf = kind => KINDS.includes(kind) ? `${SID}_${kind}` : SID;
const AGENTS = ['hermes', ...KINDS].map((id, i) => ({ id, label: 'Agent ' + id, harness: 'hermes', privacy: 'standard', is_default: !i, status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'openai-codex', model: 'gpt-6.1-sol' } }));

async function setup(browser, shell, errors) {
  const phone = shell === 'phone';
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: shell === 'narrow' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(([shell, skin]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, [phone ? 'phone' : 'desktop', skin]);
  const box = { gate: null, uploads: 0 }, prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/files/upload') { if (box.gate) await box.gate; const h = q.headers(); return r.fulfill({ status: 201, json: { file: { id: `up-${++box.uploads}`, filename: h['x-wizard-filename'], mime: h['x-wizard-mime'], bytes: PNG.length } } }); }
    if (/^\/wizard\/files\/[^/]+\/content$/.test(p)) return r.fulfill({ contentType: 'image/png', body: PNG });
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [{ slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.1-sol'] }] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const agent = u.searchParams.get('agent') || '', of = id => ({ ...session, id });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: [of(idOf(agent))], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p), sid = m ? decodeURIComponent(m[1]) : '';
    if (m && sid.startsWith(SID)) return r.fulfill({ json: m[2] ? { object: 'list', data: rows.map(x => ({ ...x, session_id: sid })), pagination: { limit: 500, offset: 0, returned: 2 } } : { session: of(sid) } });
    if (/^\/wizard\/hermes\/api\/sessions\/[^/]+/.test(p)) return r.fulfill({ status: 404, json: { error: 'missing' } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  return { context, page, box };
}
const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
const THUMB = '.ch-compose .ch-attimg', viewer = page => page.evaluate(() => { const s = WosChat.viewer.state, im = document.querySelector('.mviewer .mv-stage img'); return { open: s.open, n: s.n, name: s.name, drawn: im?.naturalWidth > 0 }; });
const draft = page => page.evaluate(() => { const f = [...document.querySelectorAll('.ch-compose')].find(x => x.offsetParent); return { text: f?.querySelector('textarea')?.value, chips: [...(f?.querySelectorAll('[data-attkey]') || [])].map(x => x.dataset.attkey) }; });
const file = (name, mimeType = 'image/png') => ({ name, mimeType, buffer: mimeType === 'image/png' ? PNG : Buffer.from('%PDF-1.4') });

async function attach(page, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), (async () => {
    await vis(page, '.ch-compose [data-chattach]').click();
    const item = page.getByRole('menuitem', { name: /file/i }).first(); if (await item.isVisible({ timeout: 600 }).catch(() => false)) await item.click();
  })()]);
  await chooser.setFiles(files);
}

(async () => {
  const browser = await chromium.launch(); let n = 0; const errors = [];
  const ok = (v, what) => { assert.ok(v, what); n++; console.log('ok  ', what); };
  try {
    for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',')) for (const where of (process.env.QA_WHERE || 'new chat,reply,host,container,restricted').split(',')) {
      const phone = shell === 'phone', at = `${shell}, ${where}:`, { context, page, box } = await setup(browser, shell, errors);
      const shot = name => page.screenshot({ path: path.join(out, `${shell}-${where.replace(' ', '-')}-${name}${broken ? '-before' : ''}.png`) });
      const press = l => phone ? l.tap() : l.click();
      await page.evaluate(phone => { if (phone) { __wos.closeSheets(true); __wos.openSheet('inbox'); } else __wux.openChatsList(); }, phone); await nap(500);
      if (where === 'new chat') await vis(page, '.ch-fab, .aad-new').click(); else await vis(page, `[data-chopen="${idOf(where)}"]`).click();
      await nap(900);
      await shot('opened');
      const ta = vis(page, '.ch-compose textarea'); await ta.fill('What is in these?');
      let release; box.gate = new Promise(r => { release = r; });
      await attach(page, [file('beach.png'), file('hill.png'), file('notes.pdf', 'application/pdf')]);
      await page.locator(THUMB).nth(1).waitFor();
      const before = await draft(page); assert.equal(before.chips.length, 3);
      if (broken) {
        release(); await page.waitForFunction(() => !document.querySelector('.ch-compose .ch-att.up')); await press(page.locator(`${THUMB} img`).first()); await nap(400);
        ok(!(await viewer(page)).open, `${at} on this build the thumbnail does nothing`); await shot('tapped'); await context.close(); continue;
      }
      // While it uploads; the upload finishes behind the open viewer.
      await press(page.locator(THUMB).nth(1)); await page.waitForFunction(() => document.querySelector('.mviewer .mv-stage img')?.naturalWidth > 0);
      let v = await viewer(page); ok(v.open && v.n === 2 && v.name === 'hill.png', `${at} a photo still uploading opens, among the draft's two photos`);
      release(); await page.waitForFunction(() => !document.querySelector('.ch-compose .ch-att.up'));
      await page.keyboard.press('Escape'); await nap(200);
      ok(!(await viewer(page)).open && JSON.stringify(await draft(page)) === JSON.stringify(before), `${at} closing it returns to the same words and attachments`);
      ok(await page.evaluate(k => document.activeElement?.dataset.attopen === k, before.chips[1]), `${at} focus is back on that photo`);
      // After the upload.
      await shot('draft');
      await press(page.locator(THUMB).first()); await page.waitForFunction(() => document.querySelector('.mviewer .mv-stage img')?.naturalWidth > 0); await nap(300);
      v = await viewer(page); ok(v.open && v.name === 'beach.png', `${at} an uploaded photo opens`); await shot('viewer');
      if (phone) await page.goBack().catch(() => {}); else await page.locator('.mviewer [data-mv="close"]').click();
      await nap(400);
      ok(!(await viewer(page)).open && JSON.stringify(await draft(page)) === JSON.stringify(before), `${at} ${phone ? 'Back' : 'the viewer\'s ×'} returns to the same draft`);
      if (!phone) for (const key of ['Enter', 'Space']) {
        await ta.focus(); let on = '';
        for (let i = 0; i < 12 && on !== before.chips[1]; i++) { await page.keyboard.press('Shift+Tab'); on = await page.evaluate(() => document.activeElement?.dataset.attopen || ''); }
        ok(on === before.chips[1], `${at} Tab reaches the photo`); if (key === 'Enter') await shot('focus');
        await page.keyboard.press(key); await nap(300); ok((await viewer(page)).name === 'hill.png', `${at} ${key} opens it`);
        await page.keyboard.press('Escape'); await nap(200); ok(!(await viewer(page)).open && JSON.stringify(await draft(page)) === JSON.stringify(before), `${at} Escape returns to the draft`);
      }
      await press(page.locator('.ch-compose .ch-att:not(.ch-attimg) .nm')); await nap(300); ok(!(await viewer(page)).open, `${at} a PDF waiting to go opens nothing`);
      await press(page.locator(`${THUMB} .ch-attrm`).first()); await nap(300);
      const after = await draft(page); ok(!(await viewer(page)).open && after.text === before.text && after.chips.join() === before.chips.slice(1).join(), `${at} × only removes its own photo`);
      if (where !== 'new chat') { await press(vis(page, '.mimg')); await nap(400); ok((await viewer(page)).name === 'sent.png', `${at} a sent photo still opens`); }
      await context.close();
    }
    assert.deepEqual(errors, []); console.log(`${n} checks passed`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
