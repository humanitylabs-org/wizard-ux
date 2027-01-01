'use strict';
// A credential request as a card in the chat (secret-drop issue 3, switch wizard/chat-secret-requests) in a real browser. A
// disposable synthetic transport and a stand-in for the Agent Service's /wizard/v1/secret-requests/<id>; dummy value only.
// Phone 412x915, desktop 1440x900 and a narrow desktop 900x800, on the main agent's chat and on each routed kind.
//   Off: the agent's line is an app that isn't installed, as on main, and the Service is never asked.
//   On: the card names agent and key; what is typed survives a repaint and a failed Submit; Submit posts ciphertext only;
//     the card says submitted and the agent is told; an id the Service doesn't know shows nothing; expired says so.
// Screens in QA_OUT: <shell>-off.png, -pending, -submitted, -expired.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-secret-request.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-secret-request-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(','), SECRET = 'dummy-browser-value-77';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), hex = n => n.toString(16).padStart(2, '0').repeat(32);
const KINDS = [['hermes', 'Wizard QA'], ['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']], UNKNOWN = hex(250);
const AGENTS = KINDS.map(([id, label], i) => ({ id, label, harness: 'hermes', privacy: 'standard', is_default: !i, status: 'running', appearance: { glyph: id[0], hue: 40 * i }, model: { provider: 'anthropic', model: 'claude-opus-4' } }));
const mark = id => `[WIZARD_ACTION_V1]{"app":"secret-drop","id":"${id}"}[/WIZARD_ACTION_V1]`;
const ROWS = Object.fromEntries(KINDS.map(([id, label], i) => [id, { id: 'qa-secret-' + id, title: 'Key for ' + label, runtime: 'direct', status: 'completed', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'I need a key.', request: hex(i + 1) }]));
const report = { web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const on of [false, true]) {
      const phone = shell === 'phone', entry = { shell, on, errors: [], refused: [], asked: [], told: [] }; report.cases.push(entry);
      const requests = Object.fromEntries(KINDS.map(([id, label]) => [ROWS[id].request, { id: ROWS[id].request, key: 'DUMMY_API_KEY', label: 'Dummy API key', requester: label, status: 'pending', expires_at: Math.floor(Date.now() / 1000) + 3600,
        suite: 'HPKE-base/DHKEM-X25519-HKDF-SHA256/HKDF-SHA256/AES-256-GCM', info: `wizard-secret-drop/v1|${ROWS[id].request}|DUMMY_API_KEY`, public_key: Buffer.from([...Array(32).keys()]).toString('base64url') }]));
      let down = true; // the first Submit of a shell finds Secret Drop away
      const context = await browser.newContext({ viewport: { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } }[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.channel.v1': 'latest', 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/chat-secret-requests': true } : {} }) })) localStorage.setItem(k, v);
        }, { shell: phone ? 'phone' : 'desktop', on });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
          const id = /^\/wizard\/v1\/secret-requests\/([0-9a-f]{64})$/.exec(p)?.[1];
          if (id) {
            entry.asked.push({ id, method, body: q.postData() || '' });
            const row = requests[id]; if (!row) return r.fulfill({ status: 404, json: { error: 'not_found' } });
            if (method === 'POST') { if (down) { down = false; return r.fulfill({ status: 503, json: { error: 'secret_drop_unavailable' } }); } row.status = 'submitted'; row.submitted_at = Math.floor(Date.now() / 1000); }
            return r.fulfill({ json: row });
          }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
            if ((q.postData() || '').includes('I submitted')) entry.told.push({ path: p + u.search, body: q.postData() });
            return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json' || p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [ROWS[u.searchParams.get('agent')] || ROWS.hermes], has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p), own = m && Object.values(ROWS).find(x => x.id === decodeURIComponent(m[1]));
          if (m) return !own ? r.fulfill({ status: 404, json: { error: 'missing' } }) : r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Connect it', timestamp: now / 1000 - 70 },
            { role: 'assistant', content: `I need a key.\n\n${mark(own.request)}\n\n${mark(UNKNOWN)}`, timestamp: now / 1000 - 60 }] } : { session: own } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        const shot = n => page.screenshot({ path: path.join(out, `${shell}-${n}.png`) });
        for (const [id, label] of on ? KINDS : KINDS.slice(0, 1)) {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
          const row = page.locator(`[data-chopen="${ROWS[id].id}"]`).filter({ visible: true }).first();
          if (phone && !await row.isVisible()) await page.evaluate(() => window.__wos.back?.());
          await row.click();
          const card = page.locator(`[data-action-card="secret-drop/${ROWS[id].request}"]`).filter({ visible: true }).first(); await card.waitFor({ timeout: 15000 });
          const says = words => card.filter({ hasText: words }).waitFor({ timeout: 20000 });
          assert.doesNotMatch(await page.locator('body').innerText(), /WIZARD_ACTION/, 'the line never shows as text');
          if (!on) { await says(/isn’t installed on this Wizard/); await shot('off'); assert.deepEqual(entry.asked, [], 'off: the Service is never asked'); continue; }
          await says('Dummy API key'); assert.match(await card.innerText(), new RegExp(`${label} ✓ your agent`)); if (id === 'hermes') await shot('pending');
          assert.equal(await page.locator(`[data-action-card="secret-drop/${UNKNOWN}"]`).filter({ visible: true }).count(), 0, 'an unknown id shows nothing');
          await new Promise(r => setTimeout(r, 600)); // the thread has slid in
          const field = card.locator('input.sr-value'), box = await card.evaluate(n => ({ over: n.scrollWidth - n.clientWidth, right: n.getBoundingClientRect().right, wide: innerWidth }));
          assert.ok(box.over <= 0 && box.right <= box.wide, 'the card fits ' + JSON.stringify(box)); assert.equal(await field.getAttribute('type'), 'password');
          await field.click(); await page.keyboard.type(SECRET);
          await page.evaluate(async () => { await window.WizLive.refresh(); window.WosActionCards.paint(); }); assert.equal(await field.inputValue(), SECRET, 'a repaint keeps what is typed');
          if (id === 'hermes') { await card.locator('[data-act="sr-submit"]').click(); await says(/Nothing was sent/); assert.equal(await field.inputValue(), SECRET, 'a failed Submit keeps it'); await field.press('Enter'); }
          else await card.locator('[data-act="sr-submit"]').click();
          await says('✓ Submitted'); assert.equal(await field.count(), 0); if (id === 'hermes') await shot('submitted');
          for (let i = 0; i < 50 && !entry.told.some(t => t.path.includes(ROWS[id].id) || t.body.includes(ROWS[id].id)); i++) await new Promise(r => setTimeout(r, 100));
          const told = entry.told.find(t => t.path.includes(ROWS[id].id) || t.body.includes(ROWS[id].id)); assert.ok(told, `${id}: the agent is told`); if (id !== 'hermes') assert.match(told.path + told.body, new RegExp(`agent(=|":")${id}`));
          requests[ROWS[id].request].status = 'expired'; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await says(/didn’t collect it in time/); if (id === 'hermes') await shot('expired');
        }
        const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.documentElement.outerHTML);
        assert.ok(!(kept + JSON.stringify(entry.asked) + JSON.stringify(entry.told)).includes(SECRET), 'the value is nowhere in the page, storage or a request');
        for (const a of entry.asked.filter(a => a.method === 'POST')) assert.deepEqual(Object.keys(JSON.parse(a.body)).sort(), ['ct', 'enc', 'suite', 'version']);
        assert.deepEqual(entry.errors, [], 'browser errors'); assert.deepEqual(entry.refused, []); entry.pass = true;
      } catch (error) { entry.error = error.message; throw error; } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  console.log(JSON.stringify(report.cases.map(({ shell, on, pass }) => ({ shell, on, pass }))));
})().catch(e => { console.error(e); process.exit(1); });
