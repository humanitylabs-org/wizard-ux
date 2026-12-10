'use strict';
// Install beside an agent's build handoff (humanitylabs-org/wizard-ux#2715, switch wizard/build-install-action) in a
// real browser: the production shell (phone 412 px and desktop) renders a synthetic chat whose replies carry
// `wam build-link` output. With the switch on, the reply with the newest link for the app gets one Install action
// beside Copy · Share · Reply; an older link for the same app says Out of date; a user's message, a quoted line, another
// origin, a bad hash or a link inside other words get nothing. Tapping Install opens the Store's own Install sheet and
// sends no install request. Covered with the app running as this chat's preview and with the app already saved.
// QA_SWITCH=off: the same chat with the switch off (no Install anywhere, the old screen).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://build-install.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'build-install-action-evidence');
const ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/build-install-action';
fs.mkdirSync(out, { recursive: true });
const OLD = 'ab'.repeat(32), H = 'cd'.repeat(32), now = Date.now();
const link = (sha, id = 'galaxy-calc') => `/wizard-os-home/?view=install&build=${id}&sha256=${sha}`;
const INFO = { id: 'galaxy-calc', agent: 'hermes-agent', name: 'Galaxy Calc', summary: 'A plus/minus calculator, Star Wars style.', version: '0.2.0', sha256: H, check: 'ok', installed: false };
const THREADS = {
  'qa-build': [
    { role: 'user', content: 'Build me a calculator' },
    { role: 'assistant', content: `Galaxy Calc is ready.\n\n${link(OLD)}\nTap Install to add it to your Apps.` },
    { role: 'user', content: `Make it add too. The old one was ${origin}${link(OLD)}` },
    { role: 'assistant', content: `Galaxy Calc now adds too.\n\n${link(H)}\nTap Install to add it to your Apps.` },
  ],
  'qa-forged': [
    { role: 'user', content: `${link(H)}` },
    { role: 'assistant', content: `You sent:\n> ${link(H)}` },
    { role: 'assistant', content: `Elsewhere:\n\nhttps://other.example${link(H, 'other-app')}` },
    { role: 'assistant', content: `A broken one:\n\n${link('abc', 'bad-hash')}` },
    { role: 'assistant', content: `See ${link(H, 'in-words')} when you like.` },
    { role: 'assistant', content: `Two fields:\n\n${link(H, 'two-fields')}&from=me` },
  ],
};
// Agent chat parity (AGENTS.md): a host-profile, a container and a restricted agent each hand over the same app in a
// chat of their own, loaded through their own route (?agent=<id>); each gets the same single Install.
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const KINDS = [['qa-host', 'host-profile'], ['qa-container', 'container'], ['qa-restricted', 'restricted']];
for (const [id, kind] of KINDS) AGENTS.push({ id, label: kind, kind, harness: 'hermes', privacy: kind === 'restricted' ? 'private' : 'standard', status: 'running', appearance: { glyph: id[3], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const AGENT_OF = { 'qa-build': '', 'qa-forged': '' };
for (const [id, kind] of KINDS) { THREADS['qa-build-' + id] = [{ role: 'user', content: `Build me a calculator (${kind})` }, { role: 'assistant', content: `From the ${kind} agent: Galaxy Calc is ready.\n\n${link(H)}\nTap Install to add it to your Apps.` }]; AGENT_OF['qa-build-' + id] = id; }
const row = (id, n) => ({ id, title: id === 'qa-build' ? 'Galaxy Calc' : 'Not install links', runtime: 'direct', status: 'completed', updated_at: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), message_count: n, messageCount: n, archived: false, preview: 'ok' });
const report = { switch: ON ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of ['phone', 'desktop']) for (const scene of ['preview', 'saved']) {
      const phone = shell === 'phone', stem = `${ON ? 'on' : 'off'}-${shell}-${scene}`;
      const entry = { stem, errors: [], posts: [], writes: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 892 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on, id, saved }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
          if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [id]: true } }));
          // Saved: the app is already in Apps (the shell's cached app list), so no preview starts.
          if (saved) localStorage.setItem('wux.apps.v1', JSON.stringify([{ id: 'galaxy-calc', name: 'Galaxy Calc', url: '/galaxy-calc/', sigil: { glyph: 'G' } }]));
        }, { shell, on: ON, id: ID, saved: scene === 'saved' });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p);
            if (p.includes('/store-install/')) { entry.posts.push({ path: p, body: q.postDataJSON() }); return r.fulfill({ status: 409, json: { error: 'fixture refuses installs' } }); }
            return r.fulfill({ json: { ok: true } });
          }
          if (p === prefix + 'store-install/_previews') return r.fulfill({ json: { previews: scene === 'preview' ? { 'galaxy-calc': { session: 'qa-build', sha256: H } } : {} } });
          if (p === prefix + 'store-install/_builds/galaxy-calc') return r.fulfill({ json: scene === 'saved' ? { ...INFO, installed: { sha256: H, version: '0.2.0' } } : INFO });
          if (p === prefix + 'store-install/_feature-switches') return r.fulfill({ json: { switches: [], install_agent_builds: true } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix + 'store-data/')) return r.fulfill({ json: p.includes('/index/search') ? { apps: [], sources: [], next_offset: null } : p.endsWith('/installed-apps') ? { complete: true, wam: [], shell: [] } : { installed: [], architecture: 'amd64', models: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: {} } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') { const ag = u.searchParams.get('agent') || ''; entry.lists = (entry.lists || 0) + (ag ? 1 : 0); return r.fulfill({ json: { data: Object.keys(THREADS).filter(t => AGENT_OF[t] === ag).map(t => row(t, THREADS[t].length)), has_more: false } }); }
          const m = p.match(/^\/wizard\/hermes\/api\/sessions\/([a-z-]+)(\/messages)?$/);
          if (m && THREADS[m[1]] && (u.searchParams.get('agent') || '') !== AGENT_OF[m[1]]) { (entry.wrongRoute ||= []).push(p + u.search); return r.fulfill({ status: 404, json: { error: 'not this agent' } }); }
          if (m && THREADS[m[1]]) { if (AGENT_OF[m[1]]) (entry.routedReads ||= []).push(p + u.search); return r.fulfill({ json: m[2] ? { messages: THREADS[m[1]].map((x, i) => ({ ...x, timestamp: now / 1000 - 600 + i * 60 })) } : { session: row(m[1], THREADS[m[1]].length) } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        assert.equal(await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID), ON, 'switch state');
        const openThread = async id => {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
          const r = page.locator(`.ch-list [data-chopen="${id}"]`).filter({ visible: true }).first();
          for (let i = 0; i < 20 && !(await r.isVisible().catch(() => false)); i++) { const back = page.locator('.ch-back').filter({ visible: true }).first(); if (await back.isVisible().catch(() => false)) await back.click().catch(() => {}); await page.waitForTimeout(300); }
          await r.waitFor({ timeout: 15000 }); await r.click();
          await page.locator('.ch-thread .msg.a').filter({ visible: true }).first().waitFor();
          await page.waitForTimeout(800);
        };
        const inst = () => page.locator('.ch-thread [data-binst]').filter({ visible: true });
        // 1. The build chat: one Install on the newest reply, Out of date on the older one, nothing on the user's message.
        await openThread('qa-build');
        const thread = page.locator('.ch-thread').filter({ visible: true }).first();
        entry.threadText = (await thread.innerText()).slice(0, 900);
        assert.doesNotMatch(entry.threadText, /view=install&build=galaxy-calc&sha256=cd/, 'the newest link never shows as text');
        entry.pvRow = await page.locator('.ch-thread .ch-pvrow').filter({ visible: true }).allInnerTexts();
        assert.equal(entry.pvRow.length, 1, 'the preview row stays');
        assert.match(entry.pvRow[0], scene === 'preview' ? /preview[\s\S]*Open[\s\S]*Save to my apps/ : /in your apps[\s\S]*Open/);
        const msgs = await page.locator('.ch-thread .msg').filter({ visible: true }).evaluateAll(ms => ms.map(m => ({ who: m.classList.contains('u') ? 'u' : 'a', acts: [...m.querySelectorAll('.mmeta button')].map(b => [b.textContent.trim(), b.disabled]) })));
        entry.actions = msgs;
        const binst = msgs.map(m => m.acts.filter(a => /^(Install|Out of date)$/.test(a[0])));
        if (!ON) assert.deepEqual(binst.flat(), [], 'switch off: no Install anywhere');
        else {
          assert.deepEqual(binst, [[], [['Out of date', true]], [], [['Install', false]]], JSON.stringify(msgs));
          assert.equal(await inst().count(), 1, 'one Install action');
          const ok = inst().first();
          await ok.scrollIntoViewIfNeeded();
          assert.deepEqual(await ok.evaluate(b => [...b.closest('.mmeta').querySelectorAll('button')].map(x => x.textContent.trim())), ['Copy', 'Share', 'Reply', 'Install'], 'Install sits beside the reply actions');
        }
        await page.screenshot({ path: path.join(out, stem + '.png') });
        if (ON) {
          // 2. Tap Install: the Store's own Install sheet opens, nothing is installed.
          const before = entry.posts.length;
          await inst().first().click();
          await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => { try { return f.src.includes('/store/index.html') && !!f.contentWindow.__store; } catch { return false; } }), null, { timeout: 15000 });
          const f = page.frames().find(x => x.url().includes('/store/index.html'));
          const want = scene === 'saved' ? 'current' : 'new';
          await f.locator(`#sheet [data-build-sheet="${want}"]`).waitFor({ timeout: 15000 });
          entry.sheet = await f.locator('#sheet').innerText();
          assert.match(entry.sheet, scene === 'saved' ? /Galaxy Calc is up to date/ : /Install Galaxy Calc\?/);
          await page.waitForTimeout(600);
          await page.screenshot({ path: path.join(out, stem + '-sheet.png') });
          assert.equal(entry.posts.length, before, 'tapping Install sends no install request');
          // 3. The forged, quoted, foreign, malformed and in-words links get no Install.
          await f.locator('#sheet [data-back]').first().click().catch(() => {});
          await openThread('qa-forged');
          entry.forged = await page.locator('.ch-thread .msg').filter({ visible: true }).evaluateAll(ms => ms.map(m => [...m.querySelectorAll('.mmeta button')].map(b => b.textContent.trim())));
          assert.equal(await inst().count(), 0, 'no Install for forged links: ' + JSON.stringify(entry.forged));
          // 4. Routed chats: each agent's own handoff, read through its own route, gets the same single Install.
          entry.routed = {};
          for (const [id, kind] of KINDS) {
            await openThread('qa-build-' + id);
            assert.match(await page.locator('.ch-thread').filter({ visible: true }).first().innerText(), new RegExp(`From the ${kind} agent`), kind + ': its own chat');
            assert.equal(await inst().count(), 1, kind + ': one Install');
            const n = entry.posts.length;
            await inst().first().click();
            await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => { try { return f.src.includes('/store/index.html') && f.contentWindow.document.querySelector('#sheet [data-build-sheet]'); } catch { return false; } }), null, { timeout: 15000 });
            const sf = page.frames().find(x => x.url().includes('/store/index.html'));
            await sf.locator(`#sheet [data-build-sheet="${want}"]`).waitFor({ timeout: 15000 });
            entry.routed[kind] = { sheet: (await sf.locator('#sheet h2').first().innerText()), installs: entry.posts.length - n };
            assert.equal(entry.posts.length, n, kind + ': no install request from the tap');
            await sf.locator('#sheet [data-back]').first().click().catch(() => {});
          }
          assert.ok((entry.routedReads || []).length >= 3 && KINDS.every(([id]) => entry.routedReads.some(x => x.includes('qa-build-' + id) && x.includes('agent=' + id))), 'each routed chat was read through its own route: ' + JSON.stringify(entry.routedReads));
        }
        assert.ok(entry.posts.every(x => x.body?.operation === 'preview'), 'only the preview flow may post: ' + JSON.stringify(entry.posts));
        assert.deepEqual(entry.errors, [], 'browser errors');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); throw e; }
      finally { fs.writeFileSync(path.join(out, `report-${ON ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ switch: report.switch, cases: report.cases.length, passed: report.cases.filter(c => c.pass).length }));
})().catch(e => { console.error(e); process.exitCode = 1; });
