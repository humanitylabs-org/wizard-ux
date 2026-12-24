'use strict';
// Swap sides in the desktop title bar (wizard-ux issue 3245, switch wizard/swap-sides-button, off by default) in a real
// browser, on the AI apps desktop with a synthetic box (no owner data, every write answered locally):
//   - off: no button, and the bar as it was; on: last in the bar, seen only while Split View shows two panes, with
//     Search and the two view buttons never moving; not in the narrow window or on the phone.
//   - app + app and AI chats + app, either order: the two trade places, the divider holds to the pixel, neither frame
//     loads again, the scroll, page, draft and text focus stay, the same app stays named in the bar; again: as before.
//   - Enter and Space on the focused button; the lock goes with its app; Full screen and Half screen after a swap; a
//     reload keeps the sides; an app picked in the column afterwards.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_BROWSER=webkit] [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-swap-sides-button.cjs
const assert = require('node:assert/strict');
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://swap-sides.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-swap-sides-button');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [['wizard-calendar', 'Calendar', '#4ccca3'], ['wizard-mail', 'Mail', '#4c8ccc'], ['wizard-notes', 'Notes', '#ccaa4c']].map(([id, name, c]) => ({ id, name, type: 'service', url: '/fixture-app/' + id, colors: [c, '#62baf0'] }));
const APP_PAGE = '<!doctype html><title>Synthetic app</title><body style="margin:0;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px;height:4000px"><p>Synthetic app</p><button onclick="location.hash=\'page-two\'">Open page two</button><p style="margin-top:900px"><input aria-label="Synthetic field"></p></main></body>';
const MESSAGES = Array.from({ length: 24 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Synthetic message ${i + 1}. ` + (i === 19 ? Array.from({ length: 16 }, (_, j) => `Paragraph ${j + 1}. ` + 'A few plain words to fill the line. '.repeat(9)).join('\n\n') : 'A few plain words to fill the line. '.repeat(i % 2 ? 12 : 2)), timestamp: Date.now() / 1000 - 6000 + i * 60 }));

async function open(browser, { width, height = 900, phone = false, on = true }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-swap', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ phone, on }) => {
    if (window !== top) return;
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/swap-sides-button': true } : {}, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { phone, on });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith('/fixture-app/')) return r.fulfill({ contentType: 'text/html', body: APP_PAGE });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Nebula' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && (window.__wux || window.__wos), null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}

// what shows: the bar's controls, the two sides, the divider, the active app and each app frame's own state
const read = () => {
  const r = q => { const n = typeof q === 'string' ? document.querySelector(q) : q; if (!n || !n.getClientRects().length || getComputedStyle(n).visibility !== 'visible') return null; const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
  const st = window.WosAppRail?.state, d = document.documentElement.dataset, bar = document.querySelector('.aad-gbar'), swap = bar?.querySelector('.aad-gswap');
  const app = r('#stage > .wsp[data-aad-role="app"]'), app2 = r('#stage > .wsp[data-aad-role="app2"]'), chat = d.appRailChats ? r('#stage > .wsp[data-aad-role="chat"]') : null, side = r('.aad-side');
  const chats = chat && [Math.min(chat[0], side?.[0] ?? chat[0]), Math.max(chat[1], side?.[1] ?? chat[1])];
  const two = [app, app2 || chats].filter(Boolean).sort((a, b) => a[0] - b[0]), frames = {};
  for (const f of document.querySelectorAll('iframe')) {
    let w; try { w = f.contentWindow; if (!w.location.pathname.startsWith('/fixture-app/')) continue; } catch (_) { continue; }
    w.__qaId = w.__qaId || Math.random().toString(36).slice(2);
    const i = w.document.querySelector('input');
    frames[w.location.pathname.split('/').pop()] = { id: w.__qaId, y: w.scrollY, page: w.location.hash, draft: i?.value, caret: i?.selectionStart, typing: w.document.hasFocus() && w.document.activeElement === i };
  }
  const ta = [...document.querySelectorAll('textarea')].find(n => n.getClientRects().length), box = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.scrollHeight > n.clientHeight);
  return {
    left: st?.left || null, right: st?.right || null, split: !!st?.split, lock: st?.lock || null, app: bar?.querySelector('.aad-gapp')?.textContent, rail: r('.aad-vt'),
    panes: two, divider: two.length === 2 ? two[1][0] : null, seam: two.length === 2 ? two[1][0] - two[0][1] : null, list: d.aadSide, chat, side,
    find: r('.aad-gbar .aad-gfind'), modes: ['full', 'half'].map(m => { const n = bar?.querySelector(`[data-mode="${m}"]`); return n ? Math.round(n.getBoundingClientRect().left) : null; }),
    swap: r(swap), inDom: !!swap, label: swap?.getAttribute('aria-label'), title: swap?.title, pressed: swap?.getAttribute('aria-pressed') ?? null, onSwap: !!swap && document.activeElement === swap,
    frames, draft: ta?.value ?? null, typingChat: !!ta && document.activeElement === ta, eye: window.__qaEye?.isConnected ? Math.round(window.__qaEye.getBoundingClientRect().top - box.getBoundingClientRect().top) : null,
  };
};

(async () => {
  const browser = await pw[process.env.QA_BROWSER || 'chromium'].launch(), report = {}, sizes = (process.env.QA_WIDTHS || '1440,1100,1920').split(',').map(Number);
  const same = (a, b, what, keys = ['divider', 'rail', 'find', 'modes', 'swap', 'app', 'frames', 'draft', 'typingChat']) => { for (const k of keys) assert.deepEqual(b[k], a[k], `${what}: ${k}`); assert.ok(Math.abs(b.seam) <= 1, `${what}: no gap or overlap (${b.seam})`); };
  try {
    for (const width of sizes) {
      const say = (k, v) => { report[`${width} ${k}`] = v; return v; };
      const go = async (opts = {}) => {
        const t = await open(browser, { width, ...opts });
        t.see = async k => say(k, await t.page.evaluate(read));
        t.fr = id => t.page.frames().find(f => f.url().includes('/fixture-app/' + id));
        t.app = id => t.page.evaluate(id => { window.__wux.openApp(window.WizCore.apps('desktop').APP[id]); }, id).then(() => nap(1500));
        t.beside = id => t.page.evaluate(id => { window.WosAppRail.openSplit(id); }, id).then(() => nap(1800));
        t.swap = async () => { await t.page.locator('.aad-gswap').click(); await nap(900); };
        t.shot = n => t.page.screenshot({ path: path.join(out, `${width}-${n}.png`) });
        return t;
      };
      // off: as before
      {
        const t = await go({ on: false });
        await t.app('wizard-calendar'); await t.beside('wizard-mail');
        const s = await t.see('off'); await t.shot('off');
        assert.ok(s.split && !s.inDom, 'switch off: no button'); assert.deepEqual(t.errors, []); await t.ctx.close();
      }
      // app + app
      {
        const t = await go();
        await t.app('wizard-calendar');
        const alone = await t.see('alone'); assert.equal(alone.swap, null, 'one app: no button');
        await t.beside('wizard-mail');
        const m = t.fr('wizard-mail');
        await m.click('button'); await m.click('input'); await t.page.keyboard.type('drft'); await t.page.keyboard.press('ArrowLeft'); await nap(700);
        const a = await t.see('two apps'); await t.shot('two-apps');
        assert.ok(a.swap, 'Split View: the button shows');
        assert.deepEqual([a.label, a.title, a.pressed], ['Swap sides', 'Swap sides', null]);
        assert.ok(a.swap[0] > a.modes[1] && a.swap[1] <= width, 'last in the bar');
        assert.deepEqual([a.find, a.modes], [alone.find, alone.modes], 'Search and the view buttons keep their place');
        assert.equal(a.app, 'Mail'); assert.ok(a.frames['wizard-mail'].typing && a.frames['wizard-mail'].y > 0);
        await t.swap();
        const b = await t.see('two apps swapped'); await t.shot('two-apps-swapped');
        assert.deepEqual([b.left, b.right], [a.right, a.left], 'the two apps traded places'); same(a, b, 'two apps swapped');
        await t.page.keyboard.type('a'); await nap(200);
        assert.equal(await m.evaluate(() => document.querySelector('input').value), 'drfat', 'typing goes on where the caret was');
        await t.page.keyboard.press('Backspace');
        await t.swap();
        const c = await t.see('two apps back'); assert.deepEqual([c.left, c.right, c.panes], [a.left, a.right, a.panes], 'swapped back'); same(a, c, 'two apps back');
        // the keyboard: Enter and Space on the focused button
        await t.page.locator('.aad-gswap').focus(); await t.page.keyboard.press('Enter'); await nap(700);
        const e = await t.see('two apps Enter'); assert.deepEqual([e.left, e.app, e.onSwap], ['wizard-mail', 'Mail', true]);
        await t.page.keyboard.press('Space'); await nap(700);
        assert.equal((await t.see('two apps Space')).left, 'wizard-calendar');
        // the lock goes with its app; a click in the column fills the other side, the locked app staying where it is
        await t.page.evaluate(() => { window.WosAppRail.lock('left'); }); await nap(300); await t.swap();
        const l = await t.see('two apps locked'); assert.deepEqual([l.left, l.right, l.lock], ['wizard-mail', 'wizard-calendar', 'right']);
        await t.page.evaluate(() => { window.WosAppRail.pick('wizard-notes'); }); await nap(1800);
        const n = await t.see('two apps picked'); assert.deepEqual([n.left, n.right, n.lock], ['wizard-notes', 'wizard-calendar', 'right']);
        assert.equal(n.divider, a.divider); assert.equal(n.frames['wizard-calendar'].id, a.frames['wizard-calendar'].id);
        await t.page.evaluate(() => { window.WosAppRail.lock('right'); }); await nap(300);
        // Full screen and back
        await t.fr('wizard-calendar').click('input'); await nap(700);
        await t.page.locator('.aad-gbar [data-mode="full"]').click(); await nap(1200);
        const f = await t.see('two apps full'); assert.equal(f.swap, null, 'Full screen: no button'); assert.deepEqual([f.split, f.app], [false, 'Calendar']);
        assert.deepEqual([f.find, f.modes], [a.find, a.modes], 'Full screen: nothing moves');
        await t.page.locator('.aad-gbar [data-mode="half"]').click(); await nap(1800);
        const h = await t.see('two apps half'); assert.deepEqual([h.left, h.right], ['wizard-notes', 'wizard-calendar']); assert.ok(h.swap);
        await t.swap(); const r0 = await t.see('two apps before reload');
        await t.page.reload(); await nap(4500);
        const r1 = await t.see('two apps reloaded'); assert.deepEqual([r1.left, r1.right, r1.divider], [r0.left, r0.right, r0.divider], 'a reload keeps the sides');
        assert.deepEqual(t.errors, []); await t.ctx.close();
      }
      // AI chats + app, starting on either side
      for (const start of ['left', 'right']) {
        const t = await go(), k = `chats ${start}`;
        await t.page.evaluate(() => window.__wux.openThread('qa-swap')); await nap(1500);
        await t.beside('wizard-calendar');
        if (start === 'right') { await t.page.evaluate(() => { window.WosAppRail.openSide('wizard', 'right'); }); await nap(1500); }
        const cal = t.fr('wizard-calendar');
        await cal.click('button'); await cal.click('input'); await t.page.keyboard.type('note'); await nap(500);
        await t.page.locator('textarea').filter({ visible: true }).first().focus(); await t.page.keyboard.type('my draft'); await nap(600);
        const box = await t.page.locator('.ch-msgs').filter({ visible: true }).first().boundingBox();
        await t.page.mouse.move(box.x + 60, box.y + 200); for (let i = 0; i < 5; i++) { await t.page.mouse.wheel(0, -150); await nap(80); } await nap(900);
        const words = await t.page.evaluate(() => {   // the first paragraph that starts in view
          const box = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.scrollHeight > n.clientHeight);
          window.__qaEye = [...box.querySelectorAll('p')].find(n => n.getBoundingClientRect().top >= box.getBoundingClientRect().top); return window.__qaEye?.textContent;
        });
        const a = await t.see(k); await t.shot(`chats-${start}`);
        assert.ok(a.swap && a.split && a.typingChat, `${k}: the button shows, the draft has the keyboard`);
        await t.swap();
        const b = await t.see(`${k} swapped`); await t.shot(`chats-${start}-swapped`);
        assert.deepEqual([b.left, b.right], [a.right, a.left], `${k}: traded places`); same(a, b, `${k} swapped`);
        assert.ok(b.chat[1] - b.chat[0] >= 300, `${k}: the chat keeps a usable width (${b.chat})`);
        assert.ok(a.eye != null && Math.abs(b.eye - a.eye) <= 2, `${k}: the words being read keep their place (${a.eye}, then ${b.eye}: ${words})`);
        await t.swap();
        const c = await t.see(`${k} back`); assert.deepEqual([c.left, c.right, c.panes, c.list, c.side], [a.left, a.right, a.panes, a.list, a.side], `${k}: swapped back`); same(a, c, `${k} back`);
        assert.ok(Math.abs(c.eye - a.eye) <= 2, `${k}: and again (${a.eye}, ${c.eye})`);
        // the app in front: its field keeps the keyboard
        await cal.click('input'); await nap(700); const d = await t.see(`${k} app in front`); assert.equal(d.app, 'Calendar');
        await t.swap(); const e = await t.see(`${k} app in front swapped`); same(d, e, `${k} app in front`); assert.ok(e.frames['wizard-calendar'].typing);
        await t.page.reload(); await nap(5000);
        const r = await t.see(`${k} reloaded`); assert.deepEqual([r.left, r.right, r.divider], [e.left, e.right, e.divider], `${k}: a reload keeps sides and divider`);
        // the divider dragged after a swap follows the pointer, and holds through the next one
        const g = await t.page.locator('.aad-grip[data-grip="app"]').boundingBox(), to = g.x + g.width / 2 + (width > 1200 ? -90 : 0);
        await t.page.mouse.move(g.x + g.width / 2, 400); await t.page.mouse.down(); await t.page.mouse.move(to, 400, { steps: 6 }); await t.page.mouse.up(); await nap(900);
        const m = await t.see(`${k} dragged`); await t.swap(); const o = await t.see(`${k} dragged swapped`); assert.equal(o.divider, m.divider, `${k}: the dragged divider holds`);
        // Full screen and Half screen, then the owner's own hide: a new split has the usual widths again
        await t.page.locator('.aad-gbar [data-mode="full"]').click(); await nap(1200); assert.equal((await t.see(`${k} full`)).swap, null, `${k}: Full screen: no button`);
        await t.page.locator('.aad-gbar [data-mode="half"]').click(); await nap(1800);
        const q = await t.see(`${k} half`); assert.deepEqual([q.left, q.right], [o.left, o.right], `${k}: Half screen: the same sides`);
        await t.page.locator('#stage > .wsp[data-aad-role="app"] .aad-px').click(); await nap(1200); await t.beside('wizard-mail');
        const z = await t.see(`${k} new split`); assert.ok(z.split && z.list === 'open', `${k}: a new split shows the chats list`);
        assert.deepEqual(t.errors, []); await t.ctx.close();
      }
    }
    // the narrow window and the phone: no button
    for (const [width, height, phone] of [[900, 800, false], [390, 844, true]]) {
      const t = await open(browser, { width, height, phone }); const s = report[`${width}`] = await t.page.evaluate(read);
      assert.equal(s.swap, null, `${width}: no button`); assert.deepEqual(t.errors, []); await t.ctx.close();
    }
    console.log('ok: Swap sides trades the two open sides in place');
  } finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1)); await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
