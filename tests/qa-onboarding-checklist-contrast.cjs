'use strict';
// The setup checklist card in the first chat (web/core/chat-onboarding.css, wizard-ux#2972): each step's description,
// its number and the "0 of N done" count must read at WCAG AA (>= 4.5:1) on the card, in the default dark look (Nebula)
// and the light look (Light), at desktop (1280) and phone (390) size. A real browser on the real shell, as a fresh
// Wizard for Mac opens its "Meet" chat. Contrast is measured on what is painted: the element's text is hidden, its box
// is screenshotted, the median pixel is the background; the computed text colour is composited over it.
// A second card (Import done, Phone skipped, Messages now) checks the title stays the strongest line and that the
// Now / Done / Skipped states still look different.
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] node tests/qa-onboarding-checklist-contrast.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://checklist-contrast.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'checklist-contrast-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z'), t36 = t => Math.round(t).toString(36);
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
// QA_ALL_LOOKS=1 also measures the welcome card in every other shipped look (web/core/skins.js)
const LOOKS = [['dark', null], ['light', 'obsidian-light']];
const MORE = process.env.QA_ALL_LOOKS ? ['grove', 'tide', 'ember', 'signal', 'novairecito', 'sepia', 'obsidian', 'landscapes', 'landscapes-light'] : [];
const SIZES = [['desktop', { width: 1280, height: 860 }, true], ['phone', { width: 390, height: 844 }, false]];
const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const report = { web, runs: [] };

function state(stage) {
  return stage === 'welcome'
    ? { chat: MEET, startedAt: iso(now - 60e3), host: 'mac', at: 'welcome', log: [] }
    : { chat: MEET, startedAt: iso(now - 60e3), host: 'mac', at: 'messenger', paused: false, steps: { importer: 'done', phone: 'skipped' },
      log: [`bot:welcome:${t36(now - 50e3)}`, `me:welcome.start:${t36(now - 45e3)}`, `bot:importer:${t36(now - 44e3)}`, `bot:phone:${t36(now - 42e3)}`, `bot:messenger:${t36(now - 40e3)}`] };
}

async function run(browser, look, skin, size, viewport, mac, stage) {
  const prefs = { migrations: { 'launcher-seed-v1': true }, chatOnboarding: state(stage), launcher: { displayNames: { messenger: 'Messages' } } };
  const sessions = [{ id: MEET, title: 'Meet Wizard', runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000, last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '', wizard_pending_first_send: true }];
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', deviceScaleFactor: 1 });
  const entry = { look, size, stage, errors: [] }; report.runs.push(entry);
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(([skin, mac]) => {
      if (window !== top) return;
      if (mac) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
      try { skin ? localStorage.setItem('wos.skin', skin) : localStorage.removeItem('wos.skin'); } catch (_) {}
    }, [skin, mac]);
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
      if (p === '/wizard/v1/ui-preferences') { if (method === 'PUT' || method === 'PATCH') Object.assign(prefs, body || {}); return r.fulfill({ json: prefs }); }
      if (p === '/wizard/v1/ui-preferences/seed') return r.fulfill({ json: { seeded: false, preferences: prefs } });
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: { step: 'serving', phones: [] } });
      if (p === '/wizard/v1/settings') return r.fulfill({ json: { settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' }, setup: {} } } });
      if (p === '/importer/api/imports') return r.fulfill({ json: { imports: [] } });
      if (p === '/messenger/api/agent-levels') return r.fulfill({ json: { accounts: [] } });
      if (/^\/(importer|messenger|wizard-calendar)\//.test(p)) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="background:#151225;color:#eee">app</body>' });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'none' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', url: `/${id}/` })) } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: true, seen: false } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) return r.fulfill({ json: m[2] ? { messages: [] } : { session: sessions[0] } });
      return r.fulfill({ json: {} });
    });
    const page = await context.newPage();
    page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + '?session=' + MEET);
    const card = page.locator('[data-cob-check]').filter({ visible: true }).last();
    await card.waitFor({ timeout: 30000 });
    await page.waitForTimeout(2500); // the look and the backdrop settle
    await card.scrollIntoViewIfNeeded();
    entry.skin = await page.evaluate(() => document.documentElement.dataset.skin || '(default)');
    const name = `${stage}-${look}-${size}`;
    await card.screenshot({ path: path.join(out, name + '.png') });
    // measure one element: its painted background (text hidden) and its text colour composited over it
    const measure = async sel => {
      const el = card.locator(sel).first();
      if (!(await el.count())) return null;
      const css = await el.evaluate(n => { const s = getComputedStyle(n); return { color: s.color, weight: s.fontWeight, size: s.fontSize }; });
      await el.evaluate(n => { n.dataset.qaColor = n.style.color; n.style.setProperty('color', 'transparent', 'important'); n.querySelectorAll('*').forEach(c => c.style.setProperty('visibility', 'hidden', 'important')); });
      const png = await el.screenshot();
      await el.evaluate(n => { n.style.color = n.dataset.qaColor; n.querySelectorAll('*').forEach(c => c.style.removeProperty('visibility')); });
      const bg = await page.evaluate(async b64 => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data, px = [];
        for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
        px.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
        return px[Math.floor(px.length / 2)];
      }, png.toString('base64'));
      const ink = await page.evaluate(([c, bg]) => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d');
        x.fillStyle = `rgb(${bg.join(',')})`; x.fillRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1);
        return [...x.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      }, [css.color, bg]);
      return { sel, color: css.color, ink, bg, ratio: +ratio(ink, bg).toFixed(2), weight: css.weight, size: css.size };
    };
    entry.m = {};
    if (stage === 'welcome') {
      for (const [k, sel] of [['description', '.cob-item .cob-d'], ['number', '.cob-item .cob-n'], ['count', '.cob-ch span'], ['title', '.cob-item .cob-t']]) entry.m[k] = await measure(sel);
    } else {
      for (const [k, sel] of [['doneNote', '.cob-item.done .cob-s'], ['skippedTitle', '.cob-item.skipped .cob-t'], ['skippedNote', '.cob-item.skipped .cob-s'], ['nowNote', '.cob-item.now .cob-s'], ['nowNumber', '.cob-item.now .cob-n'], ['doneNumber', '.cob-item.done .cob-n'], ['laterNumber', '.cob-item:not(.now):not(.done):not(.skipped) .cob-n'], ['laterDescription', '.cob-item:not(.now):not(.done):not(.skipped) .cob-d'], ['title', '.cob-item.now .cob-t']]) entry.m[k] = await measure(sel);
    }
    return entry;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM || undefined, args: ['--no-sandbox'] });
  const fails = [];
  try {
    for (const [look, skin] of LOOKS) for (const [size, viewport, mac] of SIZES) for (const stage of ['welcome', 'progress']) {
      const e = await run(browser, look, skin, size, viewport, mac, stage);
      const line = Object.entries(e.m).map(([k, v]) => `${k} ${v ? v.ratio : '-'}`).join(', ');
      console.log(`${stage} ${look} (${e.skin}) ${size}: ${line}`);
      const check = (ok, what) => { if (!ok) fails.push(`${stage} ${look} ${size}: ${what}`); };
      check(!e.errors.length, 'page errors ' + e.errors.join('; '));
      if (stage === 'welcome') {
        for (const k of ['description', 'number', 'count']) check(e.m[k] && e.m[k].ratio >= 4.5, `${k} ${e.m[k]?.ratio} < 4.5`);
        check(e.m.title.ratio > e.m.description.ratio && +e.m.title.weight > +e.m.description.weight, 'the title is not the strongest line');
      } else {
        const m = e.m, key = v => v.ink.join();
        check(m.laterDescription.ratio >= 4.5 && m.laterNumber.ratio >= 4.5, 'a waiting step reads below 4.5');
        check(new Set([key(m.doneNote), key(m.skippedNote), key(m.nowNote)]).size === 3, 'Now / Done / Skipped notes share a colour');
        check(new Set([key(m.doneNumber), key(m.nowNumber), key(m.laterNumber)]).size === 3, 'Now / Done / waiting numbers share a colour');
        check(m.skippedTitle.ratio < m.title.ratio, 'a skipped step title is not quieter than the current one');
      }
    }
    for (const skin of MORE) for (const [size, viewport, mac] of SIZES) {
      const e = await run(browser, skin, skin, size, viewport, mac, 'welcome');
      console.log(`welcome ${skin} (${e.skin}) ${size}: ` + Object.entries(e.m).map(([k, v]) => `${k} ${v ? v.ratio : '-'}`).join(', '));
      for (const k of ['description', 'number', 'count']) if (!(e.m[k] && e.m[k].ratio >= 4.5)) fails.push(`welcome ${skin} ${size}: ${k} ${e.m[k]?.ratio} < 4.5`);
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  assert.deepEqual(fails, [], 'checklist contrast');
  console.log('checklist contrast: ok, evidence in ' + out);
})().catch(e => { console.error(e.message); process.exit(1); });
