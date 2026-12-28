'use strict';
/* Settings › Resources shows what is left (wizard-ux issue 3318, switch wizard/resources-left), in the real phone and
 * desktop shells on a synthetic box. Opens Settings › Resources at each size and skin, reads what is on screen, raises
 * the usage and checks the meters drain. QA_ONLY=phone-412 (one size), QA_SKINS=a,b, QA_OUT=<dir for the shots>,
 * QA_WEB=<another web/ dir>, QA_EXPECT=old (that build has no switch: only the old page's shots). About 2 minutes. */
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), origin = 'https://resources-left.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'resources-left-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-dark,obsidian-light,landscapes,sepia').split(',');
const SIZES = [['phone-320', 320, 640], ['phone-390', 390, 844], ['phone-412', 412, 915], ['desktop-1440', 1440, 900], ['desktop-900', 900, 800]]
  .filter(([n]) => !process.env.QA_ONLY || n === process.env.QA_ONLY);
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
fs.mkdirSync(out, { recursive: true });
const week = left => [{ id: 'session', label: 'Session', remainingPercent: 99 }, { id: 'weekly', label: 'Weekly', remainingPercent: left }];
const ai = aiLeft => { const fetchedAt = iso(Date.now()); return { fetchedAt, providers: [
  { id: 'claude:a', provider: 'claude', providerName: 'Claude', name: 'Claude', status: 'ok', fetchedAt, limits: week(aiLeft) },
  { id: 'chatgpt:a', provider: 'chatgpt', providerName: 'ChatGPT', name: 'ChatGPT', status: 'unavailable', signedOut: true, limits: [], error: { code: 'signed_out', message: "ChatGPT isn't signed in." } },
  { id: 'tinfoil', provider: 'tinfoil', providerName: 'Tinfoil', name: 'Tinfoil', status: 'ok', fetchedAt, limits: [], paid: { type: 'credits', balanceMinor: 700, limitMinor: 1000, exponent: 2, currency: 'USD' } }] }; };
const BOX = { id: 'this', kind: 'this', group: 'agent', name: 'Wizard box', status: 'online', cpus: 4, memoryTotalGB: 16, disks: [] };
const TWO = [BOX, { id: 'mini', kind: 'peer', group: 'agent', name: 'Studio Mac', status: 'online', cpus: 8, memoryTotalGB: 32, cpu: 25, memory: 95, disks: [{ label: 'Disk', pct: 40, sizeGB: 1800, freeGB: 1080 }], readAt: iso(Date.now()) }];
const load = (cpu, mem, disk) => ({ cpuLoad: cpu, percentUsedMemory: mem, percentUsed: disk, memoryTotal: 16, diskUsed: Math.round(disk * 2), diskSize: 200 });
const LOW = { load: load(12, 50, 90), ai: ai(64), devices: [BOX] };
const HIGH = { load: load(93, 88, 97), ai: ai(6), devices: [BOX] };
const MISSING = { load: { cpuLoad: 12, memoryTotal: 16, diskSize: 200 }, ai: ai(null), devices: [BOX] };

async function open(browser, [name, width, height], skin, on) {
  const phone = name.startsWith('phone'), shell = phone ? 'phone' : 'desktop', box = { now: LOW }, errors = [];
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, shell, on }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return;
    sessionStorage.setItem('qa.seeded', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/resources-left': true } : {} }) })) localStorage.setItem(k, v);
  }, { skin, shell, on });
  await context.route('**/*', r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/ai-usage') return r.fulfill({ json: box.now.ai });
    if (p === '/api/system/load') return r.fulfill({ json: box.now.load });
    if (p === '/api/system/devices') return r.fulfill({ json: { devices: box.now.devices } });
    if (p === '/api/system/health') return r.fulfill({ json: { available: true, checkedAt: iso(Date.now()), status: 'ok', counts: { ok: 0 }, checks: [] } });
    if (p === '/v1/setup' || p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true } } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => window.WosResources && window.WosExperience && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.waitForFunction(() => { (window.__wos?.openSettings || window.__wux?.openSettings)?.(); return [...document.querySelectorAll('.st-index [data-st-page="usage"]')].some(b => b.getClientRects().length); });
  await page.evaluate(() => [...document.querySelectorAll('.st-index [data-st-page="usage"]')].find(b => b.getClientRects().length).click());
  await page.waitForFunction(() => document.querySelector('[data-st-resources] [data-k="hw:mem"]'));
  const set = async state => { box.now = state; await page.evaluate(() => window.WosResources.update(true)); await nap(300); };
  return { context, page, set, errors, shot: n => page.screenshot({ path: path.join(out, `${name}-${skin}-${n}.png`) }) };
}
/* What the page shows: each row's words, lit cells and whether everything fits and stays apart. */
const read = page => page.evaluate(() => {
  const host = [...document.querySelectorAll('[data-st-resources]')].find(e => e.getClientRects().length), box = host.getBoundingClientRect();
  const rows = [...host.querySelectorAll('[data-k]')].map(r => {
    const q = s => r.querySelector(s), b = e => e?.getBoundingClientRect(), v = b(q('.rs-lv')), l = b(q('.rs-ll')), m = b(q('.rs-lm')), rr = b(r);
    const hit = (a, c) => a && c && a.width && c.width && a.left < c.right - .5 && c.left < a.right - .5 && a.top < c.bottom - .5 && c.top < a.bottom - .5;
    const cs = getComputedStyle(r);
    return { k: r.dataset.k, label: q('.rs-ll')?.textContent, value: q('.rs-lv')?.textContent, aria: r.getAttribute('aria-label'), cells: r.querySelectorAll('.mh-g-cells i').length, on: r.querySelectorAll('.mh-g-cells i.on').length,
      s: q('.rs-lm')?.dataset.s, by: q('.rs-lby')?.textContent || '', height: rr.height, bg: cs.backgroundColor, border: cs.borderLeftWidth, top: cs.borderTopWidth, onColor: q('i.on') && getComputedStyle(q('i.on')).backgroundColor,
      fits: rr.right <= box.right + .5 && [v, l, m].every(x => !x || (x.right <= rr.right + .5 && x.left >= rr.left - .5)) && q('.rs-lv').scrollWidth <= q('.rs-lv').clientWidth + 1 && q('.rs-ll').scrollWidth <= q('.rs-ll').clientWidth + 1,
      apart: !hit(v, l) && !hit(v, m) && !hit(l, m), oneLine: v && v.height < 24 };
  });
  return { rows, heads: [...host.querySelectorAll('.rs-gh')].map(h => h.textContent), text: host.textContent, wide: document.documentElement.scrollWidth <= innerWidth };
});
(async () => {
  const browser = await chromium.launch(), old = process.env.QA_EXPECT === 'old';
  try {
    for (const size of SIZES) for (const skin of SKINS) {
      const tag = `${size[0]} ${skin}`;
      const off = await open(browser, size, skin, false);
      assert.equal(await off.page.evaluate(() => document.querySelectorAll('[data-st-resources] .rs-br').length), 6, `${tag}: switch off keeps the old bars`);
      assert.match(await off.page.evaluate(() => document.querySelector('[data-st-resources]').textContent), /Disk/, `${tag}: switch off still says Disk`);
      await off.shot('off'); await off.context.close();
      if (old) continue;
      const t = await open(browser, size, skin, true);
      const by = rows => Object.fromEntries(rows.map(r => [r.k, r])), sane = (r, when) => { for (const x of r.rows) assert.ok(x.fits && x.apart && x.oneLine, `${tag} ${when}: ${x.k} fits ${JSON.stringify(x)}`); assert.ok(r.wide, `${tag} ${when}: no sideways scroll`); };
      await t.set(LOW);
      const a = await read(t.page), A = by(a.rows); await t.shot('on'); sane(a, 'low use');
      assert.equal(A['hw:mem'].label, 'Memory'); assert.equal(A['hw:mem'].value, '50% left · 8/16 GB free'); assert.equal(A['hw:mem'].on, 5);
      assert.equal(A['hw:disk'].label, 'Storage'); assert.equal(A['hw:disk'].value, '10% left · 20/200 GB free'); assert.equal(A['hw:disk'].on, 1);
      assert.equal(A['hw:cpu'].on, 9); assert.match(A['hw:cpu'].value, /^88% available/);
      assert.equal(A['ai:claude:a'].value, '64% left'); assert.equal(A['ai:claude:a'].on, 6);
      assert.equal(A['ai:chatgpt:a'].value, 'Sign in'); assert.equal(A['ai:chatgpt:a'].on, 0);
      assert.equal(A['fuel:tinfoil'].value, '$7 left'); assert.equal(A['fuel:tinfoil'].on, 7);
      assert.doesNotMatch(a.text, /used|Disk/i, `${tag}: nothing says used or Disk`);
      assert.ok(a.rows.every(r => r.border === '0px' && /, 0\)$|transparent|\/ 0\)$/.test(r.bg)), `${tag}: rows have no box`);
      await t.set(HIGH);
      const h = await read(t.page), H = by(h.rows); await t.shot('on-high'); sane(h, 'high use');
      for (const k of ['hw:mem', 'hw:cpu', 'ai:claude:a']) assert.ok(H[k].on < A[k].on, `${tag}: ${k} drains as use rises (${A[k].on} to ${H[k].on})`);
      assert.equal(H['hw:disk'].s, 'no'); assert.equal(H['hw:mem'].s, 'tight'); assert.equal(H['ai:claude:a'].s, 'no');
      await t.set(MISSING);
      const m = await read(t.page), M = by(m.rows); await t.shot('on-missing'); sane(m, 'no readings');
      for (const k of ['hw:mem', 'hw:disk']) { assert.equal(M[k].value, 'No reading', `${tag}: ${k}`); assert.equal(M[k].s, 'none'); assert.equal(M[k].on, 0); }
      assert.doesNotMatch(m.text, /\b0% /, `${tag}: a missing reading is never 0%`);
      await t.set({ ...LOW, devices: TWO });
      const w = await read(t.page), W = by(w.rows); await t.shot('on-two'); sane(w, 'two machines');
      assert.equal(W['hw:mem'].value, '20% left · 10/48 GB free'); assert.match(W['hw:mem'].by, /Wizard box 50% left.*Studio Mac 5% left/);
      // The row still opens the Home pop-up, and closing it comes back to the row.
      await t.set(LOW);
      await t.page.evaluate(() => document.querySelector('[data-st-resources] [data-k="hw:mem"]').click());
      assert.ok(await t.page.evaluate(() => !!window.WosResources.state.panel), `${tag}: a row still opens Resources`);
      await t.page.evaluate(() => window.WosResources.back());
      assert.equal(await t.page.evaluate(() => document.activeElement?.dataset.k), 'hw:mem', `${tag}: focus back on the row`);
      // Settings opened again: its menu names the lowest reading in the same words.
      await t.page.reload(); await t.page.waitForFunction(() => window.WosResources && window.WosExperience && !window.WosExperience.state.busy);
      await t.page.waitForFunction(async () => { await window.WosResources.update(true); (window.__wos?.openSettings || window.__wux?.openSettings)?.(); return /Storage 10% left/.test(document.querySelector('.st-index [data-st-page="usage"]')?.textContent || ''); }, null, { polling: 500 });
      assert.deepEqual(t.errors, [], `${tag}: no page errors`);
      await t.context.close(); console.log('ok', tag);
    }
  } finally { await browser.close(); }
  console.log('PASS'); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
