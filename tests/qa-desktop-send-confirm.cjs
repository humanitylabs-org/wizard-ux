'use strict';
// wizard-ux issue 3084 on the desktop (wizard-os#1668: desktop and phone are one UI): a voice take sent from the desktop
// orb shows plain "Sending…" until the outbox's own send receipt for that take, then plain "Sent"; never "Waiting to
// send" on a healthy send, never a false Sent. Classic desktop 1440x900 and the narrow 900x800 window, Nebula + Light.
// The fake box holds /v1/runs until the check releases it (QA_FAIL=1: the run is refused, so no Sent may show).
//   QA_PLAYWRIGHT=<playwright> node tests/qa-desktop-send-confirm.cjs   (QA_MODE=mic: an open chat's composer mic;
//   QA_WEB=<main web/> for the old look)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://desk-send-confirm.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desk-send-confirm-evidence');
const ROUTER_MS = +(process.env.QA_ROUTER_MS || 400);
const SHELLS = (process.env.QA_SHELLS || 'wide,narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), FAIL = process.env.QA_FAIL === '1', MIC = process.env.QA_MODE === 'mic';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SAID = 'Research flights to Lisbon for next Friday';
const ROWS = [{ id: 'qa-chat-1', title: 'Weekend plans', at: now - 20 * 6e4, preview: 'A walk by the river.' }]
  .map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, preview: s.preview }));
const report = { origin, web, routerMs: ROUTER_MS, cases: [] };
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = false, stem = `${shell}-${skin}${MIC ? '-mic' : ''}`;
      const entry = { stem, errors: [], refused: [], writes: [], routes: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: shell === 'narrow' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}), serviceWorkers: 'block', permissions: ['microphone'] });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true };
        await context.addInitScript(({ phone, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p, at: Date.now() });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'qa-up-' + entry.writes.length, filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } } });
            if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return r.fulfill({ json: { text: SAID, transcript: SAID, ms: 120 } });
            if (method === 'POST' && (p === '/wizard/v1/route' || p === prefix + 'api/route')) {
              const body = q.postDataJSON() || {}; entry.routes.push(body);
              await nap(ROUTER_MS);
              return r.fulfill({ json: { cmd: { route: 'agent', summary: body.text }, ms: ROUTER_MS } });
            }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { (entry.created = entry.created || []).push((q.postDataJSON() || {}).id); return r.fulfill({ json: { session: { id: (q.postDataJSON() || {}).id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs = (entry.runs || 0) + 1; await new Promise(go => { entry.release = go; }); if (FAIL) return r.fulfill({ status: 400, json: { error: 'qa refused' } }); return r.fulfill({ status: 202, json: { run_id: 'run-qa-' + entry.runs } }); }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix) && !p.startsWith(prefix + 'api/')) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(1200);
        // The orb: tap to talk, about 1.6 s of the fake microphone, tap to send.
        // QA_MODE=mic: a voice reply from an open chat's own composer microphone instead of the orb.
        if (MIC) { await page.getByText('Weekend plans').first().click(); await page.locator('.ch-mic').first().waitFor({ state: 'visible', timeout: 8000 }); }
        const orb = async () => { if (MIC) await page.locator('.ch-mic').first().click(); else await page.keyboard.press('Alt+KeyV'); };
        await orb();
        await page.waitForFunction(() => { const v = window.__wos?.voiceState?.() ?? null; return v === 'listen' || document.documentElement.classList.contains('voice-on') || !!document.querySelector('#voice.on, .listening, #voicePill.on, #voicePill:not([hidden])'); }, null, { timeout: 8000 }).catch(() => {});
        await nap(1600);
        await page.evaluate(() => { window.__toastLog = []; const t = document.getElementById('toast'); let last = ''; const look = () => { const s = t.classList.contains('on') ? t.innerText.replace(/\\s+/g, ' ').trim() : ''; if (s !== last) { last = s; window.__toastLog.push({ s, hat: !!t.querySelector('.wizard-brand-mark') }); } }; new MutationObserver(look).observe(t, { attributes: true, childList: true, subtree: true, characterData: true }); });
        await orb();
        await page.waitForFunction(() => window.__toastLog.some(x => x.s), null, { timeout: 8000 });
        await nap(1500);
        await page.screenshot({ path: path.join(out, stem + '-sending.png') });
        const before = await page.evaluate(() => window.__toastLog);
        entry.before = before;
        assert.ok(entry.release, 'the run reached the box and waits there');
        assert.ok(before.filter(x => x.s).every(x => x.s === 'Sending…' && !x.hat), 'only plain Sending… while the box has not answered: ' + JSON.stringify(before));
        entry.release(); await nap(300);
        await page.screenshot({ path: path.join(out, stem + (FAIL ? '-failed.png' : '-sent.png')) });
        await nap(6000);
        const all = await page.evaluate(() => window.__toastLog); entry.all = all;
        if (FAIL) assert.ok(!all.some(x => x.s === 'Sent'), 'no Sent for a refused send: ' + JSON.stringify(all));
        else assert.ok(all.some(x => x.s === 'Sent' && !x.hat) && !all.some(x => /Waiting|waiting/.test(x.s)), 'plain Sent after the receipt, no Waiting to send: ' + JSON.stringify(all));
        assert.deepEqual(entry.errors, [], 'no page errors');
        entry.pass = true;
      } catch (e) {
        entry.pass = false; entry.failure = String(e.stack || e).split('\n').slice(0, 3).join(' ');
        entry.items = await context.pages()[0]?.evaluate(() => [...(window.WosOutbox?._items?.values() || [])].map(it => ({ kind: it.kind, dump: it.dump, dumped: !!it.dumped, state: it.state, agent: it.agent, files: (it.files || []).length, typed: !!it.typed, reply: !!it.reply }))).catch(() => null);
      }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  for (const c of report.cases) console.log(c.stem, c.pass ? 'PASS' : 'FAIL', JSON.stringify(c.all || c.before || []), c.failure || '', c.items ? JSON.stringify(c.items) : '', c.errors.length ? 'errors: ' + c.errors.join(' | ') : '');
  if (report.cases.some(c => !c.pass)) process.exitCode = 1;
})();
