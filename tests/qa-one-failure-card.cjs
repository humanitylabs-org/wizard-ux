'use strict';
// wizard-ux issue 3119 in a real browser: one failed reply showed three errors on the phone (Hermes' generic
// "Your request was not processed" bubble, a "Reply not sent" notice and the "Needs retry" card). It shows one card,
// with the clearest reason and "Your message is saved", on the phone (412x915) and the desktop (1440x900, 900x800);
// still one after reopening the chat; a reply that worked shows no card. Synthetic transport only (no box).
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old three-errors behaviour instead, as the baseline.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://one-failure-card.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'one-failure-card-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const GENERIC = 'Your request was not processed. Send it again if you still want me to carry it out.';
// The Agent Service's words for a failure it has no named reason for (run-error.mjs unnamedFailureCopy).
const UNNAMED = 'Stopped with this error: “HTTP 400: invalid_request_error: messages.3: tool_use ids must be unique”. Your message is saved: tap Retry, or choose another model.';
const NETWORK = 'Stopped with this error: “Connection reset by peer”. Your message is saved: tap Retry, or choose another model.';
const base = (id, title, extra) => ({ id, title, source: 'wizard-mobile', model: 'claude-opus-4-6', provider: 'anthropic', updated_at: iso(now - 6e5), last_active: (now - 6e5) / 1000,
  message_count: 2, preview: title, wizard_run_id: `run_${id}`, wizard_last_run_id: `run_${id}`, wizard_last_user_at: (now - 6e5) / 1000, ...extra });
const THREADS = {
  'qa-400': base('qa-400', 'Plan my week', { status: 'failed', wizard_last_run_status: 'failed', wizard_safe_error: UNNAMED }),
  'qa-net': base('qa-net', 'Weather', { status: 'failed', wizard_last_run_status: 'failed', wizard_safe_error: NETWORK }),
  'qa-ok': base('qa-ok', 'Say hi', { status: 'idle', wizard_last_run_status: 'completed' }),
};
const MSGS = {
  'qa-400': [['user', 'Plan my week'], ['assistant', GENERIC]],
  'qa-net': [['user', 'What is the weather?'], ['assistant', GENERIC]],
  'qa-ok': [['user', 'Say hi'], ['assistant', 'Hi there!']],
};
const LAYOUTS = [['phone', 412, 915], ['wide', 1440, 900], ['narrow', 900, 800]];
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const [lay, width, height] of LAYOUTS) {
      const phone = lay === 'phone';
      const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      const errors = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone }) => {
          if (window !== top || sessionStorage.getItem('qa.seeded')) return;
          sessionStorage.setItem('qa.seeded', '1');
          for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', ...(phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : {}) })) localStorage.setItem(k, v);
        }, { phone });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.has('channel') ? [] : Object.values(THREADS), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid];
            if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: MSGS[sid].map(([role, content], i) => ({ role, content, timestamp: now / 1000 - 600 + i * 10 })) } : { session: s } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        const open = async sid => {
          await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
          await page.waitForFunction(() => (window.__wux || window.__wos) && window.WizLive?.session?.('qa-400'), null, { timeout: 20000 });
          await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          await page.evaluate(() => window.WosWelcome?.close?.());
          await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, sid]);
          await page.locator('.ch-thread .msg.u').filter({ visible: true }).first().waitFor({ timeout: 15000 });
          await nap(1500);
        };
        const state = () => page.evaluate(GEN => {
          const seen = el => !!el && el.getClientRects().length > 0;
          const all = sel => [...document.querySelectorAll(sel)].filter(seen);
          const cards = all('.ch-fail');
          return {
            generic: all('.ch-thread .msg').filter(m => m.textContent.includes(GEN.slice(0, 30))).length,
            notSent: all('.ch-thread .appr').filter(m => /Reply not sent/.test(m.textContent)).length,
            cards: cards.length,
            label: cards[0]?.querySelector('.lb')?.textContent.trim() || '',
            text: cards[0]?.textContent.replace(/\s+/g, ' ').trim() || '',
            buttons: cards[0] ? [...cards[0].querySelectorAll('button')].filter(seen).map(b => b.textContent.trim()) : [],
          };
        }, GENERIC);
        const entry = { lay, errors };
        for (const sid of ['qa-400', 'qa-net']) {
          await open(sid);
          entry[sid] = await state();
          await page.screenshot({ path: path.join(out, `${lay}-${sid}${broken ? '-before' : ''}.png`) });
          await open(sid); // reopening the chat (a fresh load)
          entry[sid + '-reopened'] = await state();
        }
        await open('qa-ok');
        entry['qa-ok'] = await state();
        report.push(entry);
        if (broken) {
          const e = entry['qa-400'];
          assert.equal(e.generic + e.notSent + e.cards, 3, `${lay}: main shows three errors ${JSON.stringify(e)}`);
          continue;
        }
        for (const sid of ['qa-400', 'qa-net']) for (const k of [sid, sid + '-reopened']) {
          const e = entry[k];
          assert.deepEqual({ generic: e.generic, notSent: e.notSent, cards: e.cards }, { generic: 0, notSent: 0, cards: 1 }, `${lay} ${k}: one card only ${JSON.stringify(e)}`);
          assert.match(e.text, /Your message is saved/, `${lay} ${k}: the message is saved`);
          assert.equal(e.buttons.at(-1), 'Dismiss', `${lay} ${k}: Dismiss stays`);
        }
        assert.match(entry['qa-400'].text, /tool_use ids must be unique/, `${lay}: the card names the box's reason`);
        assert.deepEqual(entry['qa-400'].buttons, ['Choose another model', 'Retry', 'Dismiss'], `${lay}: a rejected request offers another model first`);
        assert.match(entry['qa-net'].text, /Connection reset by peer/, `${lay}: the card names the box's reason`);
        assert.deepEqual(entry['qa-net'].buttons, ['Retry', 'Choose another model', 'Dismiss'], `${lay}: a passing fault offers Retry first`);
        assert.deepEqual({ generic: entry['qa-ok'].generic, notSent: entry['qa-ok'].notSent, cards: entry['qa-ok'].cards }, { generic: 0, notSent: 0, cards: 0 }, `${lay}: a reply that worked shows no error`);
        assert.deepEqual(errors, [], `${lay}: no page errors`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
})().catch(e => { console.error(e); process.exit(1); });
