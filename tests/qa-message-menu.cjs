'use strict';
// wizard-ux issue 2122 in a real browser: with wizard/message-menu on, an open chat shows only the time under each
// message; Copy, Share and Reply move to the message's long-press (phone) / right-click (desktop) menu. The agent's reply
// buttons (WIZARD_BUTTONS) stay as they are. Main (Archimedes) and routed (host profile, container, restricted)
// threads, phone 412x915 (touch long-press) and desktop 1440x900 (right-click), Nebula. Synthetic transport only.
// QA_SWITCH=off runs the same threads with the switch off (today's Copy / Share / Reply row, no menu);
// QA_OUT=<dir> keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://message-menu.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'message-menu-evidence');
const ON = process.env.QA_SWITCH !== 'off';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const GROUP = `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Venue', buttons: [{ id: 'book', label: 'Book the 14th' }, { id: 'later', label: 'Another date' }] })}[/WIZARD_BUTTONS_V1]`;
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_assistant_at: iso(s.at), last_active: s.at / 1000, message_count: 4, messageCount: 4, archived: false, preview: 'Book the 14th?' });
const ROWS = [shape({ id: 'qa-m1', title: 'Launch venue', at: now - 300e3 })];
const ROUTED = { host: [shape({ id: 'qa-h1', title: 'Host venue', at: now - 200e3 })], container: [shape({ id: 'qa-k1', title: 'Box venue', at: now - 200e3 })], restricted: [shape({ id: 'qa-x1', title: 'Locked venue', at: now - 200e3 })] };
const ALL = [...ROWS, ...Object.values(ROUTED).flat()];
const t0 = now / 1000 - 400;
const ANSWER = 'The venue holds the 14th for us until Friday noon.';
const MSGS = [{ id: 11, role: 'user', content: 'Where are we with the venue?', timestamp: t0 }, { id: 12, role: 'assistant', content: 'I called them this morning.', timestamp: t0 + 10 },
  { id: 13, role: 'user', content: 'And the date?', timestamp: t0 + 60 }, { id: 14, role: 'assistant', content: ANSWER + '\n\n' + GROUP, timestamp: t0 + 70 }];
const cases = (process.env.QA_CASES || 'phone,classic').split(','), threads = (process.env.QA_THREADS || ALL.map(s => s.id).join(',')).split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const sid of threads) {
      const phone = shell === 'phone', stem = `${ON ? 'on' : 'off'}-${shell}-${sid}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        permissions: ['clipboard-read', 'clipboard-write'],
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(ON ? { 'wizard/message-menu': true } : {}) };
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
          // The device share sheet: record what was shared instead of opening one.
          window.__shared = []; try { Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.__shared.push(d); } }); Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }); } catch (e) {}
        }, { shell, mix });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = { initializedAt: 1, threads: {} };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p);
            if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: MSGS } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis(`[data-chopen="${sid}"]`).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), null, { timeout: 15000 });
        await nap(1200);
        // What the owner sees under each message: the visible buttons and how tall the row under the bubble is.
        const look = () => page.evaluate(() => {
          const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.querySelector('.ch-msgs'));
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const msgs = [...th.querySelectorAll('.ch-msgs .msg.u, .ch-msgs .msg.a')].filter(shown);
          return { tweaks: document.documentElement.dataset.tweaks || '', msgs: msgs.map(m => { const meta = m.querySelector(':scope > .mmeta');
            return { kind: m.classList.contains('u') ? 'u' : 'a', time: !!meta?.querySelector('time') && shown(meta.querySelector('time')), buttons: meta ? [...meta.querySelectorAll('button')].filter(b => shown(b) && b.getBoundingClientRect().width > 2).map(b => b.textContent.trim()) : [], metaH: meta ? Math.round(meta.getBoundingClientRect().height) : 0 }; }),
            rb: [...th.querySelectorAll('.ch-rb-btn, [data-rb]')].filter(shown).map(b => b.textContent.trim()),
            menu: [...document.querySelectorAll('.wos-context-menu [role="menuitem"]')].filter(shown).map(b => b.textContent.trim()) };
        });
        const opened = await look(); entry.got.opened = opened;
        await page.screenshot({ path: path.join(out, `${stem}-opened.png`), fullPage: false });
        const main = sid === 'qa-m1';
        assert.ok(opened.msgs.length >= 4, `${stem}: four messages (${opened.msgs.length})`);
        assert.ok(opened.rb.includes('Book the 14th') && opened.rb.includes('Another date'), `${stem}: the reply buttons show (${opened.rb})`);
        for (const m of opened.msgs) assert.ok(m.time, `${stem}: every message shows its time`);
        if (!ON) {
          const a = opened.msgs.filter(m => m.kind === 'a');
          for (const m of a) assert.deepEqual(m.buttons.slice(0, 2), ['Copy', 'Share'], `${stem}: today Copy and Share sit under each reply`);
          if (main) for (const m of opened.msgs) assert.ok(m.buttons.includes('Reply'), `${stem}: today Reply sits under each message`);
          entry.ok = true; continue;
        }
        for (const m of opened.msgs) assert.deepEqual(m.buttons, [], `${stem}: only the time under a ${m.kind} message (${m.buttons})`);
        // Long-press (phone) / right-click (desktop) the last reply's words: the menu offers Copy, Share, Reply.
        const target = async kind => {
          const b = page.locator(`.ch-msgs .msg.${kind}`).filter({ visible: true }).last().locator('.bub p').first();
          const r = await b.boundingBox(); return { x: r.x + Math.min(40, r.width / 2), y: r.y + r.height / 2 };
        };
        const press = async kind => {
          const at = await target(kind);
          if (phone) {
            const cdp = await context.newCDPSession(page);
            await cdp.send('Input.synthesizeTapGesture', { x: at.x, y: at.y, duration: 800, tapCount: 1, gestureSourceType: 'touch' });
            await cdp.detach();
          } else await page.mouse.click(at.x, at.y, { button: 'right' });
          await nap(500);
        };
        const pick = async label => { await page.locator('.wos-context-menu [role="menuitem"]').filter({ visible: true }).filter({ hasText: label }).first().click(); await nap(500); };
        const want = main ? ['Copy', 'Share', 'Reply'] : ['Copy', 'Share'];
        await press('a');
        let menu = (await look()).menu; entry.got.replyMenu = menu;
        await page.screenshot({ path: path.join(out, `${stem}-menu.png`), fullPage: false });
        assert.deepEqual(menu.filter(x => x !== 'Select text'), want, `${stem}: the reply's menu (${menu})`);
        const sel = await page.evaluate(() => String(window.getSelection?.() || ''));
        assert.equal(sel, '', `${stem}: the hold opened the menu, not a text selection`);
        assert.equal(await page.evaluate(() => !!window.WosSelMenu?.state.open), false, `${stem}: no selection menu over it`);
        await pick('Copy');
        const clip = await page.evaluate(() => navigator.clipboard.readText().catch(e => 'ERR ' + e.message));
        entry.got.copied = clip;
        assert.ok(clip.includes(ANSWER), `${stem}: Copy put the reply on the clipboard (${clip})`);
        assert.deepEqual((await look()).menu, [], `${stem}: the menu closes after a choice`);
        await press('a'); await pick('Share');
        // Wizard's own share sheet (people, apps, Other apps…) opens for the reply, as the row's Share does today.
        const sheet = await page.evaluate(() => { const d = [...document.querySelectorAll('.wos-share')].find(n => n.getClientRects().length); return d ? d.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : ''; });
        const shared = await page.evaluate(() => window.__shared.slice());
        entry.got.shared = { sheet, shared };
        await page.screenshot({ path: path.join(out, `${stem}-share.png`), fullPage: false });
        assert.ok(sheet || shared.some(d => String(d.text || '').includes(ANSWER)), `${stem}: Share opens the share sheet for the reply`);
        if (sheet) { await page.keyboard.press('Escape'); await nap(400); }
        if (main) {
          await press('u'); menu = (await look()).menu; entry.got.ownMenu = menu;
          assert.ok(menu.includes('Reply'), `${stem}: your own message offers Reply (${menu})`);
          await pick('Reply');
          const q = await page.evaluate(() => { const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length); return { card: !!th?.querySelector('.ch-compose .rq, .ch-compose [data-rq], .ch-rq, .rq-card'), html: (th?.querySelector('.ch-compose, form')?.textContent || '').slice(0, 200) }; });
          entry.got.quoted = q;
          await page.screenshot({ path: path.join(out, `${stem}-reply.png`), fullPage: false });
          assert.ok(q.html.includes('And the date?'), `${stem}: Reply quotes your message in the reply box (${q.html})`);
        }
        // Touch: Select text selects the reply's words (the hold no longer starts a selection by itself).
        if (phone) {
          await press('a'); await pick('Select text');
          const picked = await page.evaluate(() => String(window.getSelection?.() || ''));
          entry.got.selected = picked.slice(0, 60);
          assert.ok(picked.includes('The venue holds the 14th'), `${stem}: Select text selects the message (${picked})`);
          await page.evaluate(() => window.getSelection().removeAllRanges()); await nap(300);
        }
        // Escape / Back closes the menu without a choice.
        await press('a'); assert.ok((await look()).menu.length, `${stem}: the menu opens again`);
        await page.keyboard.press('Escape'); await nap(300);
        assert.deepEqual((await look()).menu, [], `${stem}: Escape closes the menu`);
        // A hold on one of the agent's reply buttons is not a message press: no message menu, the buttons stay as they are.
        if (phone) {
          const rb = await vis('.ch-rb [data-rb]').boundingBox();
          const cdp = await context.newCDPSession(page);
          await cdp.send('Input.synthesizeTapGesture', { x: rb.x + rb.width / 2, y: rb.y + rb.height / 2, duration: 800, tapCount: 1, gestureSourceType: 'touch' }); await cdp.detach(); await nap(500);
        } else { const rb = await vis('.ch-rb [data-rb]').boundingBox(); await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2, { button: 'right' }); await nap(400); }
        assert.deepEqual((await look()).menu, [], `${stem}: a reply button keeps its own press`);
        await page.keyboard.press('Escape'); await nap(200);
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got));
  }
})().catch(e => { console.error(e); process.exit(1); });
