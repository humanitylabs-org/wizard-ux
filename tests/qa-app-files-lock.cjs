// Browser QA for humanitylabs-org/wizard-os#799 (Settings › Privacy › Installed app files, switch wizard/app-files-lock,
// off by default): the REAL Agent Service (wizard-agent-service checkout at QA_AS, started by tests/qa-privacy-box.mjs)
// behind the real shell in Chromium, in every layout (phone 390x844 and 412 px, desktop 1440x900 and 900x800).
//   off        the switch off: Settings › Privacy has no Installed app files line and nothing asks /wizard/v1/setup
//   fresh      the switch on, a fresh Wizard (agent in its own container): Locked
//   alongside  the switch on, the Agent Service started with WIZARD_SETUP_MODE=alongside (a Wizard installed next to
//              an existing Hermes, as wizard-app-manager wam/alongside.py sets it): Not locked, with why
//   QA_AS=<wizard-agent-service checkout> QA_PLAYWRIGHT=<playwright> node tests/qa-app-files-lock.cjs
//   QA_SHOTS=<dir>: a screenshot per case and layout · QA_WEB=<another web/> (e.g. origin/main's, for a baseline)
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const { chromium } = require('../tools/qa-playwright.cjs');
const SHOTS = process.env.QA_SHOTS || '';
const fails = [];
const check = (k, cond, m, extra) => { if (cond) console.log(`  ✓ ${k}: ${m}`); else { fails.push(`${k}: ${m}`); console.log(`  ✗ ${k}: ${m}${extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 600)}`); } };
const LAYOUTS = [
  { id: 'phone', desktop: false, viewport: { width: 390, height: 844 } },
  { id: 'phone412', desktop: false, viewport: { width: 412, height: 915 } },
  { id: 'desktop-wide', desktop: true, viewport: { width: 1440, height: 900 } },
  { id: 'desktop-narrow', desktop: true, viewport: { width: 900, height: 800 } },
];

function startBox(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'qa-privacy-box.mjs')], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => { out += d; const m = out.match(/READY (\d+) (\S+)/); if (m) resolve({ child, base: `http://127.0.0.1:${m[1]}` }); });
    child.stderr.on('data', d => { if (process.env.QA_DEBUG) process.stderr.write(d); });
    child.on('exit', code => reject(new Error('box exited ' + code + ' ' + out)));
  });
}

async function privacyPage(browser, base, layout, on, box = 'fresh') {
  const ctx = await browser.newContext(layout.desktop ? { viewport: layout.viewport } : { viewport: layout.viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript(on => { if (window !== window.top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); localStorage.setItem('wos.welcome.v1', 'done'); localStorage.setItem('wos.skin', 'nebula');
      localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/app-files-lock': true } : {} })); } catch (e) {} }, on);
  const page = await ctx.newPage(), asked = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (new URL(r.url()).pathname === '/wizard/v1/setup') asked.push(r.url()); });
  const answers = [];
  page.on('response', async r => { if (new URL(r.url()).pathname === '/wizard/v1/setup') answers.push(r.status() + ' ' + (await r.text().catch(() => '')).slice(0, 120)); });
  await page.goto(base + '/wizard-os-home/' + (layout.desktop ? 'desktop.html' : '?open=chats'));
  await page.waitForFunction(() => (window.__wos || window.__wux)?.chats && window.WosSettings, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  // The owner's switches arrive from the box a moment after boot (Try new features keeps them there).
  if (on) await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/app-files-lock'), null, { timeout: 15000 }).catch(() => {});
  const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
  const r = layout.desktop ? '__wux' : '__wos';
  const before = asked.length;
  await page.evaluate(r => window[r].openSettings('privacy'), r);
  await page.waitForTimeout(1500);
  if (on) await page.waitForFunction(() => ['locked', 'open'].includes(document.querySelector('[data-app-files-lock]')?.dataset.appFilesLock), null, { timeout: 12000 }).catch(() => {});
  const seen = await page.evaluate(() => {
    const g = document.querySelector('[data-app-files-lock]'), pm = document.querySelector('[data-pm-group]');
    const box = g?.getBoundingClientRect();
    const small = g?.querySelector('small');
    return { privacy: !!pm, line: !!g, state: g?.dataset.appFilesLock || '', text: g?.innerText || '',
      inView: !!box && box.width > 0 && box.right <= innerWidth + 1, cut: !!small && small.scrollWidth > small.clientWidth + 1 };
  });
  if (SHOTS) { const g = page.locator('[data-app-files-lock]'); if (seen.line) await g.scrollIntoViewIfNeeded().catch(() => {}); await page.screenshot({ path: path.join(SHOTS, `${layout.id}-${box}-${on ? 'on' : 'off'}.png`) }); }
  await ctx.close();
  return { ...seen, answers, tweaks, askedOnOpen: asked.length - before, asked: asked.length, errors };
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const boxes = [];
  try {
    const fresh = await startBox({ WIZARD_SETUP_MODE: '' }); boxes.push(fresh);
    const along = await startBox({ WIZARD_SETUP_MODE: 'alongside' }); boxes.push(along);
    // Off first in every layout: the box keeps the owner's switches (Try new features syncs them), so once a case
    // turned it on, later pages on that box start with it on.
    const offs = {};
    for (const layout of LAYOUTS) {
      const off = await privacyPage(browser, fresh.base, layout, false);
      check(`${layout.id} off`, off.privacy && !off.line && !/Installed app files/.test(off.text), 'Settings › Privacy shows no Installed app files line', off);
      const offA = await privacyPage(browser, along.base, layout, false, 'alongside');
      check(`${layout.id} off alongside`, offA.privacy && !offA.line, 'no line on an alongside box either', offA);
      offs[layout.id] = off;
    }
    for (const layout of LAYOUTS) {
      console.log(`${layout.id} ${layout.viewport.width}x${layout.viewport.height}`);
      const off = offs[layout.id];
      const on = await privacyPage(browser, fresh.base, layout, true);
      check(`${layout.id} fresh`, on.tweaks.split(' ').includes('wizard/app-files-lock') && on.state === 'locked' && /Installed app files/.test(on.text) && /Locked/.test(on.text) && on.askedOnOpen > 0, 'fresh Wizard: Installed app files · Locked', on);
      check(`${layout.id} fresh fits`, on.inView && !on.cut, 'the line fits the window, its reason wraps', on);
      const onA = await privacyPage(browser, along.base, layout, true, 'alongside');
      check(`${layout.id} alongside`, onA.state === 'open' && /Not locked/.test(onA.text) && /directly on this computer/.test(onA.text), 'Hermes on the computer: Not locked, with why', onA);
      for (const [k, v] of [['off', off], ['on', on], ['alongside', onA]]) check(`${layout.id} ${k} errors`, !v.errors.length, 'no page errors', v.errors);
    }
  } finally {
    await browser.close();
    for (const b of boxes) b.child.kill();
  }
  console.log(fails.length ? `FAIL ${fails.length}` : 'PASS');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
