'use strict';
// A notice in the message box never moves the draft or its controls (wizard-ux issue 3292). The real shells on a disposable
// synthetic box, phone (390x844), desktop (1440x900) and narrow desktop (900x800), with a multiline draft and a photo in a
// new chat, a reply, and a reply to a host-profile, a container and a restricted agent. A WizardOS update ends (the App
// Manager's own status), so "WizardOS updated" appears in the message box:
//   absent / present / cleared: + , Send and the last line of the draft are inside the box's outline and stay put to the
//   pixel; the notice covers none of them and is no taller than its words; + opens the file picker and Send sends the draft.
//   The restart choices and "Device save failed" follow the same rule. QA_EXPECT=broken (QA_WEB=<main copy>/web) records main.
//   QA_SHELLS=phone,desktop,narrow  QA_WHERE=new chat,reply,host,container,restricted  QA_SKIN=nebula  QA_OUT=<dir>
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://composer-notice.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-composer-notice');
const broken = process.env.QA_EXPECT === 'broken', skin = process.env.QA_SKIN || 'nebula';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const PNG = fs.readFileSync(path.join(repo, 'web', 'robert-thread-orb.png'));
const SIZES = { phone: [390, 844], desktop: [1440, 900], narrow: [900, 800] };
const DRAFT = 'First line of the draft\nSecond line of the draft\nThird line of the draft\nFourth line of the draft';
const now = Date.now() / 1000, SID = 'wizard_1790000000000_aaaaaaaaaaaa', KINDS = ['host', 'container', 'restricted'];
const idOf = kind => KINDS.includes(kind) ? `${SID}_${kind}` : SID;
const AGENTS = ['hermes', ...KINDS].map((id, i) => ({ id, label: 'Agent ' + id, harness: 'hermes', privacy: 'standard', is_default: !i, status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'openai-codex', model: 'gpt-6.1-sol' } }));
const rows = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, session_id: SID, role: i % 2 ? 'assistant' : 'user', content: `Message ${i + 1} of a long chat.`, timestamp: now - 900 + i * 10 }));
const session = { id: SID, source: 'wizard-mobile', model: 'gpt-6.1-sol', provider: 'openai-codex', title: 'A long chat', status: 'completed', archived: false, hidden: false, message_count: rows.length, started_at: now - 900, last_active: now - 60,
  wizard_last_user_at: now - 90, wizard_last_assistant_at: now - 60, wizard_activity_at: now - 60, latest_message: { role: 'assistant', content: 'Message 24 of a long chat.', timestamp: now - 60 }, last_user_message: { role: 'user', content: 'Message 23 of a long chat.', timestamp: now - 90 } };

async function setup(browser, shell, errors) {
  const phone = shell === 'phone', [width, height] = SIZES[shell];
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(([shell, skin]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, [phone ? 'phone' : 'desktop', skin]);
  const box = { installing: false, uploads: 0, runs: [] }, prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/files/upload') { const h = q.headers(); return r.fulfill({ status: 201, json: { file: { id: `up-${++box.uploads}`, filename: h['x-wizard-filename'], mime: h['x-wizard-mime'], bytes: PNG.length } } }); }
    if (/^\/wizard\/files\/[^/]+\/content$/.test(p)) return r.fulfill({ contentType: 'image/png', body: PNG });
    if (!['GET', 'HEAD'].includes(q.method())) {
      if (/\/runs$/.test(p)) { box.runs.push(q.postData() || ''); return r.fulfill({ status: 202, json: { run_id: 'run-' + box.runs.length, status: 'queued' } }); }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'store-install/_updates') return r.fulfill({ json: { mode: 'auto', chosen: true, channel: 'latest', installed: '0.3.835', latest: '0.3.836', update_available: false, unpinned: false, checked: true, installing: box.installing, quick: true, started_at: box.installing ? Math.floor(Date.now() / 1000) - 95 : null } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/health') return r.fulfill({ json: { ok: true, status: 'ok' } });
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [{ slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.1-sol'] }] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const agent = u.searchParams.get('agent') || '', of = id => ({ ...session, id });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: [of(idOf(agent))], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p), sid = m ? decodeURIComponent(m[1]) : '';
    if (m && sid.startsWith(SID)) return r.fulfill({ json: m[2] ? { object: 'list', data: rows.map(x => ({ ...x, session_id: sid })), pagination: { limit: 500, offset: 0, returned: rows.length } } : { session: of(sid) } });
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
// Where the parts of the message box are, and whether + and Send are what a click there hits.
const measure = page => page.evaluate(() => {
  const f = [...document.querySelectorAll('.ch-compose')].find(x => x.getClientRects().length);
  const at = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; };
  const hit = e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)); };
  const parts = { draft: f.querySelector('textarea'), plus: f.querySelector('.ch-attach'), send: f.querySelector('.ch-send'), photo: f.querySelector('.ch-attimg') };
  const note = f.querySelector('[data-restart-notice], [data-custody-notice]'), last = [...f.closest('.ch-thread').querySelectorAll('.ch-msgs .msg')].pop();
  const words = note && (() => { const g = document.createRange(); g.selectNodeContents(note); return g.getBoundingClientRect().height; })();
  return { outline: at(f.querySelector('.ch-row2')), form: at(f), ...Object.fromEntries(Object.entries(parts).map(([k, e]) => [k, at(e)])), hits: hit(parts.plus) && hit(parts.send),
    photoWhole: parts.photo.parentElement.getBoundingClientRect().bottom >= parts.photo.getBoundingClientRect().bottom - 1,
    note: note && { ...at(note), text: note.innerText.trim(), spare: note.getBoundingClientRect().height - words }, last: last && at(last) };
});
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.r <= b.r + 1 && a.b <= b.b + 1;
const apart = (a, b) => a.b <= b.y || b.b <= a.y || a.r <= b.x || b.r <= a.x;
const PARTS = ['draft', 'plus', 'send', 'photo'];
// + and its File entry (where it has a menu) open the file picker.
async function picker(page) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), (async () => {
    await vis(page, '.ch-compose [data-chattach]').click();
    const item = page.getByRole('menuitem', { name: /file/i }).first(); if (await item.isVisible({ timeout: 600 }).catch(() => false)) await item.click();
  })()]);
  return chooser;
}
async function attach(page) {
  await (await picker(page)).setFiles([{ name: 'beach.png', mimeType: 'image/png', buffer: PNG }]);
  await page.waitForFunction(() => document.querySelector('.ch-compose .ch-attimg') && !document.querySelector('.ch-compose .ch-att.up'));
}

(async () => {
  const browser = await chromium.launch(); let n = 0; const errors = [];
  const ok = (v, what) => { assert.ok(v, what); n++; console.log('ok  ', what); };
  try {
    for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',')) for (const where of (process.env.QA_WHERE || 'new chat,reply,host,container,restricted').split(',')) {
      const phone = shell === 'phone', at = `${shell}, ${where}:`, { context, page, box } = await setup(browser, shell, errors);
      const shot = name => page.screenshot({ path: path.join(out, `${shell}-${where.replace(' ', '-')}-${name}${broken ? '-before' : ''}.png`) });
      await page.evaluate(phone => { if (phone) { __wos.closeSheets(true); __wos.openSheet('inbox'); } else __wux.openChatsList(); }, phone); await nap(500);
      if (where === 'new chat') await vis(page, '.ch-fab, .aad-new').click(); else await vis(page, `[data-chopen="${idOf(where)}"]`).click();
      await nap(900);
      await vis(page, '.ch-compose textarea').fill(DRAFT); await attach(page); await nap(400);
      const absent = await measure(page); await shot('absent');
      ok(!absent.note && absent.hits && PARTS.slice(0, 3).every(k => inside(absent[k], absent.outline)), `${at} no notice: the draft, + and Send are inside the outline`);
      // The update runs, then ends.
      const update = async on => { box.installing = on; await page.evaluate(() => window.WosUpdates.load(true)); };
      await update(true); await nap(500); await update(false);
      await page.locator('.ch-compose [data-restart-notice]').filter({ hasText: 'WizardOS updated' }).waitFor(); await nap(300);
      const here = await measure(page); await shot('present');
      const holds = (m, what) => {
        ok(PARTS.slice(0, 3).every(k => inside(m[k], m.outline)) && m.photoWhole, `${at} ${what}: the draft, + and Send are inside the outline, the photo is whole`);
        ok(PARTS.every(k => ['x', 'y', 'r', 'b'].every(e => Math.abs(m[k][e] - absent[k][e]) < 1)), `${at} ${what}: nothing moved`);
        if (!m.note) return;
        ok(PARTS.every(k => apart(m.note, m[k])) && m.hits && inside(m.note, m.form), `${at} ${what}: it covers nothing`);
        ok(m.note.spare < 30, `${at} ${what}: it is as tall as its words`);
        if (absent.last) ok(m.last.b <= m.form.y + 1, `${at} ${what}: the last message is still in view`);
      };
      if (broken) {
        ok(here.draft.y < absent.draft.y - 40 && (phone || (!inside(here.send, here.outline) && !inside(here.plus, here.outline))), `${at} on this build the draft jumps up${phone ? '' : ', and + and Send fall out of the outline'}`);
        await context.close(); continue;
      }
      holds(here, '"WizardOS updated"');
      ok(await picker(page), `${at} + opens the file picker beside the notice`); await nap(300);
      await page.evaluate(() => WizReach.noteBack('')); await nap(300); // its two minutes are over
      const cleared = await measure(page); await shot('cleared');
      ok(!cleared.note, `${at} the notice clears`); holds(cleared, 'cleared');
      // The other notices that share the place.
      await page.evaluate(() => { WosOutbox._items.set('qa-lost', { id: 'qa-lost', kind: 'text', state: 'held', durable: false }); WosOutbox.paintNotice(); }); await nap(200);
      const saved = await measure(page); await shot('device-save'); holds(saved, '"Device save failed"');
      await page.evaluate(() => { WosOutbox._items.delete('qa-lost'); WosOutbox.paintNotice(); WizReach.noteBack('WizardOS updated (2 min)', 120000); }); await nap(300);
      await vis(page, '.ch-compose .ch-send').click();
      for (let i = 0; i < 50 && !box.runs.length; i++) await nap(200);
      ok(box.runs.length === 1 && box.runs[0].includes('Fourth line of the draft') && box.runs[0].includes('"up-1"'), `${at} Send beside the notice sends the draft and the photo once`);
      await context.close();
    }
    assert.deepEqual(errors, []); console.log(`${n} checks passed`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
