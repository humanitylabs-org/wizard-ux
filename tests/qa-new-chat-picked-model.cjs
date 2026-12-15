'use strict';
// wizard-ux issue 2950 in a real browser: a new chat whose model was picked (Astra, not the box's default Opus) shows
// that pick on its model chip from the first frame after the send, through Working, and after the reply, on every send
// path (each quick link, the typed Send). The box's list reads the new thread without a model for a while (as a real
// box does before the run's model lock lands), which used to drop the chip to the default (Opus).
// Phone (412 px) and the AI apps desktop. Synthetic transport only (no box is reached; writes are answered in memory).
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the baseline instead: the chip shows Opus at some point.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://new-chat-picked-model.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'new-chat-picked-model-evidence');
const broken = process.env.QA_EXPECT === 'broken', SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
const PATHS = (process.env.QA_PATHS || 'catch,waiting,plan,typed').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SUB = 'claude-subscription-directsdk-experimental';
const OPTIONS = { provider: SUB, model: 'claude-opus-5-5', providers: [
  { slug: SUB, name: 'Claude subscription', authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5'] },
  { slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.3-astra', 'gpt-6.1-sol'] }] };
const OLD = { id: 'qa-old', title: 'Weekend plans', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, messageCount: 2, preview: 'Done.', model: 'claude-opus-5-5', provider: SUB };
const report = [];

async function setup(browser, skin, phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, phone }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const shell = phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : { 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps' };
    for (const [k, v] of Object.entries({ ...shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
  }, { skin, phone });
  // The box: a new thread is listed (running, no model yet) once its session is created; the run's model lock shows in
  // the list only some seconds later (LOCK_MS), and the reply lands after that.
  const LOCK_MS = 4000, prefs = { migrations: { 'launcher-seed-v1': true } }, posts = [], made = new Map();
  const rows = () => [...[...made.values()].map(m => {
    const age = Date.now() - m.at, done = age > LOCK_MS + 1500;
    return { id: m.id, title: m.text, runtime: 'direct', status: done ? 'completed' : 'running', updated_at: iso(m.at), updatedAt: iso(m.at), last_active: m.at / 1000,
      message_count: done ? 2 : 1, messageCount: done ? 2 : 1, preview: done ? 'Here you go.' : m.text, source: 'wizard-mobile',
      ...(age > LOCK_MS ? { model: m.model, provider: m.provider } : {}) };
  }), OLD];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      let body = null; try { body = q.postDataJSON(); } catch (_) { body = q.postData(); }
      posts.push({ method, p, body });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/sessions' && body?.id) { made.set(body.id, { id: body.id, at: Date.now(), text: '', model: body.model || '', provider: body.provider || '' }); return r.fulfill({ json: { ok: true, id: body.id } }); }
      if (p === '/wizard/hermes/v1/runs' && body?.session_id) {
        const m = made.get(body.session_id); if (m) Object.assign(m, { text: String(body.input || '').slice(0, 60), model: body.model || m.model, provider: body.provider || m.provider });
        return r.fulfill({ json: { run_id: 'run-' + body.session_id, id: 'run-' + body.session_id, status: 'running' } });
      }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: OPTIONS });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows(), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = rows().find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      const t = Date.parse(s.updated_at) / 1000;
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: s.title || 'Ask', timestamp: t }, ...(s.status === 'completed' ? [{ role: 'assistant', content: 'Here you go.', timestamp: t + 5 }] : [])] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  return { context, page, errors, posts };
}

const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
async function openNew(page, phone) {
  if (phone) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(500); await vis(page, '.ch-fab').click(); }
  else { await page.locator('body').click({ position: { x: 900, y: 450 } }).catch(() => {}); await vis(page, '.aad-new').click(); }
  await nap(700);
  await vis(page, '.ch-compose textarea').waitFor({ timeout: 10000 });
}
// Every visible model chip/label text (the thread's own), read on each animation frame from now on.
async function watchChips(page) {
  await page.evaluate(() => {
    const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const T = window.__qaChips = { seen: [], frames: 0, stop: false };
    const look = () => {
      const th = [...document.querySelectorAll('.ch-thread')].find(shown);
      for (const b of th ? th.querySelectorAll('[data-chmodel]') : []) if (shown(b)) { const t = b.textContent.replace('▾', '').trim(); if (T.seen[T.seen.length - 1] !== t) T.seen.push(t); }
    };
    // Every frame and every DOM change (a chip painted and replaced between two frames still counts).
    const tick = () => { if (T.stop) return; T.frames++; look(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const mo = new MutationObserver(() => { if (T.stop) mo.disconnect(); else look(); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
const stopChips = page => page.evaluate(() => { window.__qaChips.stop = true; return window.__qaChips; });

async function pickAstra(page) {
  await vis(page, '.ch-compose [data-chmodel], .ch-thread [data-chmodel]').click(); await nap(500);
  await vis(page, '.mrow:has-text("Astra")').click(); await nap(400);
  return (await vis(page, '.ch-thread [data-chmodel]').textContent()).replace('▾', '').trim();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const phone of SHELLS.map(s => s === 'phone')) {
      const stem = `${phone ? 'phone' : 'ai-apps'}-${skin}${broken ? '-before' : ''}`, entry = { stem, paths: [] }; report.push(entry);
      const { context, page, errors, posts } = await setup(browser, skin, phone);
      try {
        for (const [i, how] of PATHS.entries()) {
          await openNew(page, phone);
          const picked = await pickAstra(page);
          assert.match(picked, /Astra/, `${stem} ${how}: the new chat's chip shows the pick before sending (${picked})`);
          await watchChips(page);
          const before = posts.length;
          if (how === 'typed') { const ta = vis(page, '.ch-compose textarea'); await ta.fill('Plan my weekend please'); await ta.dispatchEvent('input'); await vis(page, '.ch-compose .ch-send, .ch-compose [data-chsend], .ch-compose button[type="submit"]').click(); }
          else await vis(page, `.ch-quick button:nth-child(${['catch', 'waiting', 'plan'].indexOf(how) + 1})`).click();
          await nap(1500);
          if (i === 0) await page.screenshot({ path: path.join(out, stem + '-1-working.png') });
          await nap(6500); // past the box's model lock and the reply
          if (i === 0) await page.screenshot({ path: path.join(out, stem + '-2-replied.png') });
          const chipsSeen = await stopChips(page);
          const run = posts.slice(before).find(x => x.p === '/wizard/hermes/v1/runs');
          const sid = run?.body?.session_id || '';
          entry.paths.push({ how, picked, runModel: run?.body?.model, sid, seen: chipsSeen.seen, frames: chipsSeen.frames });
          assert.equal(run?.body?.model, 'gpt-6.3-astra', `${stem} ${how}: the run goes on Astra`);
          const opus = chipsSeen.seen.filter(t => /Opus|Default/i.test(t));
          if (broken) { if (opus.length) entry.brokenSeen = true; continue; }
          assert.ok(chipsSeen.seen.length >= 1, `${stem} ${how}: a chip was on screen after the send (${JSON.stringify(chipsSeen)})`);
          assert.deepEqual(opus, [], `${stem} ${how}: the chip never shows the default after the send (${JSON.stringify(chipsSeen.seen)})`);
          assert.ok(chipsSeen.seen.every(t => /Astra/.test(t)), `${stem} ${how}: Astra the whole time (${JSON.stringify(chipsSeen.seen)})`);
        }
        if (broken) assert.ok(entry.brokenSeen, `${stem}: baseline shows the default at some point`);
        assert.deepEqual(errors, [], `${stem}: no page errors`);
        entry.pass = true;
      } finally { entry.errors = errors; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
})().catch(e => { console.error(e); process.exit(1); });
