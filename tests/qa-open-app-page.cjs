// wizard-social#24 (James, 14 Dec 2026: "YouTube doesn't work, got stuck here"): Wizard Social's "Switch on YouTube"
// button must land on the Google app's Switch on YouTube step, wherever the box serves Google. Social can't know that
// address (an owner route such as /google/, /wizard-google/ or a port of its own); the shell can, so Social links
// `/wizard-os-home/?open=wizard-google&page=?start=service%26service=youtube`. Here, in both shells, with Social at the
// owner route /social/ and Google at /google/: the link Wizard is opened with, and a tap on Social's button inside
// Wizard, both open Google's window at `/google/?start=service&service=youtube`; a page that leaves the app opens the
// app's home. Fixture-only: no live data, installs or network.
// Usage: node tests/qa-open-app-page.cjs   (QA_OUT=<dir> keeps screenshots; QA_CHROME=<binary> optional)
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(__dirname, '../web'), out = process.env.QA_OUT || path.resolve('qa/open-app-page');
const origin = 'http://open-app-page.qa', prefix = '/wizard-os-home/';
const google = { id: 'wizard-google', name: 'Google', kind: 'wizard', url: '/google/', source: 'apps.json' };
const social = { id: 'wizard-social', name: 'Social', kind: 'wizard', url: '/social/', source: 'apps.json' };
const STEP = '?start=service&service=youtube', LINK = prefix + '?open=wizard-google&page=' + encodeURIComponent(STEP);
let passes = 0;
const check = (c, t) => { assert.ok(c, t); passes++; console.log('PASS', t); };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

async function shell(browser, page0, desktop) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }
    : { viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(({ tiles }) => {
    localStorage.setItem('wos.tour.done', '1'); localStorage.setItem('wos.tour.v1', 'true'); localStorage.setItem('wos.coached', 'true');
    localStorage.setItem('wux.apps.v1', JSON.stringify(tiles));
  }, { tiles: [google, social] });
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.startsWith(prefix + 'store-data/')) return json(r, { apps: [], installed: [], wam: [], complete: true, ready: true, providers: [] });
    if (p === '/wizard/v1/bootstrap') return json(r, { bootstrap: 1, settings: { owner: {}, agent: { name: 'Wizard' }, clock: {}, voice: {} }, endpoints: { apps: '/fixture/apps' }, capabilities: {} });
    if (p === '/fixture/apps') return json(r, { apps: [google, social] });
    if (p === '/wizard/v1/agents') return json(r, { agents: [] });
    if (p === '/google/') return r.fulfill({ contentType: 'text/html', body: '<h1 id="g">Google</h1><p id="at"></p><script>document.getElementById("at").textContent=location.pathname+location.search</script>' });
    if (p === '/social/') return r.fulfill({ contentType: 'text/html', body: `<h1>Social</h1><a id="yt" href="${LINK}" target="_blank" rel="noopener" style="display:block;padding:20px">Switch on YouTube</a>` });
    const rel = p.startsWith(prefix) ? p.slice(prefix.length) || 'index.html' : '';
    const f = path.resolve(web, rel);
    if (rel && f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    if (p.endsWith('/data.js') || p.endsWith('/summaries.js')) return r.fulfill({ contentType: 'text/javascript', body: '' });
    return json(r, {}, 404);
  });
  const page = await ctx.newPage();
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : '') + page0);
  return { ctx, page };
}
// What the Google frame shows (its own pathname + search), once it is up.
async function googleAt(page) {
  for (let i = 0; i < 80; i++) {
    for (const f of page.frames()) {
      if (!f.url().startsWith(origin + '/google/')) continue;
      const t = await f.locator('#at').textContent({ timeout: 500 }).catch(() => '');
      if (t) return t;
    }
    await page.waitForTimeout(100);
  }
  return '';
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true, ...(process.env.QA_CHROME ? { executablePath: process.env.QA_CHROME } : {}) });
  try {
    for (const desktop of [false, true]) {
      const name = desktop ? 'desktop' : 'phone';
      // 1. The link Wizard is opened with (Social on its own port opens the shell in a new tab).
      let { ctx, page } = await shell(browser, LINK.slice(prefix.length), desktop);
      check(await googleAt(page) === '/google/' + STEP, `${name}: ?open=wizard-google&page= opens Google at its Switch on YouTube step`);
      check(!new URL(page.url()).searchParams.has('page'), `${name}: the address bar forgets page= once used`);
      await page.screenshot({ path: path.join(out, name + '-cold.png') });
      await ctx.close();
      // 2. A tap on Social's button inside Wizard (Social at the owner route /social/).
      ({ ctx, page } = await shell(browser, '?open=wizard-social', desktop));
      let socialFrame = null;
      for (let i = 0; i < 80 && !socialFrame; i++) { socialFrame = page.frames().find(f => f.url().startsWith(origin + '/social/')); if (!socialFrame) await page.waitForTimeout(100); }
      check(!!socialFrame, `${name}: Social opens at /social/`);
      await socialFrame.locator('#yt').click();
      check(await googleAt(page) === '/google/' + STEP, `${name}: Social's Switch on YouTube tap lands on Google's step`);
      await page.screenshot({ path: path.join(out, name + '-tap.png') });
      await ctx.close();
      // 3. A page that would leave the app: Google opens at its home, as an old ?open= link does.
      ({ ctx, page } = await shell(browser, '?open=wizard-google&page=' + encodeURIComponent('../social/'), desktop));
      check(await googleAt(page) === '/google/', `${name}: a page outside the app opens the app's home`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`qa-open-app-page: ${passes} passed`);
})().catch(e => { console.error(e); process.exit(1); });
