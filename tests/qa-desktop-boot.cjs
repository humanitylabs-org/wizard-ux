'use strict';
// Shared desktop boot helper for browser QA scripts: a synthetic box (no owner reads or writes reach a real one)
// with a synthetic Messenger app and a synthetic Notes app, serving the real desktop shell. Used by several
// tests/qa-*.cjs files that each boot the desktop and assert their own thing.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-boot.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-boot-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [
  { id: 'qa-1', title: 'Launch checklist', at: now - 5 * 36e5, preview: 'Which date works?' },
  { id: 'qa-2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview, model: 'synthetic-hotkeys', provider: 'openai-codex' }));
const MESSENGER = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Messenger</title><style>
body{margin:0;font:15px system-ui;background:#101018;color:#eee}#list,#thread{position:absolute;inset:0;padding:12px}
.row{padding:12px;border-bottom:1px solid #333;cursor:pointer}#thread{display:none}
@media (min-width:700px){#list{right:auto;width:300px;border-right:1px solid #333}#thread{display:block;left:324px}}
body.open #list{display:none}body.open #thread{display:block}@media (min-width:700px){body.open #list{display:block}}
</style></head><body><div id="list"><h3>Messenger</h3><div class="row" data-t="Anna">Anna</div><div class="row" data-t="Ben">Ben</div></div>
<div id="thread"><button id="back">Back</button><h3 id="who">Pick a chat</h3></div>
<script>for(const r of document.querySelectorAll('.row'))r.onclick=()=>{document.body.classList.add('open');who.textContent=r.dataset.t};back.onclick=()=>document.body.classList.remove('open');</script></body></html>`;
const NOTES = '<!doctype html><html><head><title>Notes</title></head><body style="margin:0;font:15px system-ui;background:#fdf6e3"><h3 id="page">Notes</h3><script>page.textContent = "Notes " + location.pathname</script></body></html>';
async function boot(browser, { view, width = 1440, height = 900, dsf = 1, more = {}, init = null, apps = null }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, ...more };
  await context.addInitScript(({ view, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: view === 'ai-apps' ? 'miguel/ai-apps' : '' } }), })) localStorage.setItem(k, v);
  }, { view, mix });
  if (init) await context.addInitScript(init);
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps' && apps) return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', repo: 'humanitylabs-org/wizard-notes' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: MESSENGER, contentType: 'text/html' });
    if (p.startsWith('/notes/')) return r.fulfill({ body: NOTES, contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask about ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview + (s.id === 'qa-1' ? ' Open [today in Notes](' + origin + '/notes/today) to see it.' : ''), timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.messenger, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return { context, page, entry };
}
module.exports = { boot, nap, out, origin };
