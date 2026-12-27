'use strict';
// Look API: Classic's Home cards for a Look (wizard-ux issue 3204, inside switch wizard/looks), in the real phone and
// desktop shells on a synthetic box (every write answered and recorded here, never sent anywhere). Per window
// (phone 390x844, desktop 1440x900, narrow desktop 900x800):
//  - Terminal (built in) draws its `$ status` line from system.get and ai.usage: "cpu 23% · mem 41% · disk 63% (82 GB
//    free) · claude 34%", and the warning Home flags; a new reading reaches it through system.watch.
//  - An owner's Look asking for every new permission (after Turn on) calls each new op from inside its sandbox: the
//    answers hold only the listed fields (nothing from the fixtures' secret fields), status.counts counts the chats,
//    updates.get says an update waits, settings.open opens the shell's Settings over the Look, and closing it brings
//    the Look back. Nothing a Look does writes to the box.
//  - The switch off: no Look, and nothing reads the new data for a Look.
// QA_WEB=<dir>/web serves another build, QA_OUT=<dir> keeps screenshots, QA_CASES=phone,desktop,narrow picks windows,
// QA_SWITCH=on|off runs one side only.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://cards.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const LOOK_CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; sandbox allow-scripts";
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'SECRET reply text', ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) });
const ROWS = [
  { id: 'qa-w1', title: 'Drafting the newsletter', status: 'running', at: now - 3 * 6e4 },
  { id: 'qa-n1', title: 'Pick a launch date', at: now - 30 * 6e4, attention: { state: 'needs_you', ask: 'Which day?' } },
  { id: 'qa-r1', title: 'Weekend plans', at: now - 60 * 6e4 },
  { id: 'qa-r2', title: 'Press notes', at: now - 2 * 36e5 },
].map(shape);
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
let cpu = 23;
const LOAD = () => ({ cpuLoad: cpu, percentUsedMemory: 41, percentUsed: 63, memoryTotal: 16, diskUsed: 140, diskSize: 222, hostname: 'SECRET-host' });
const DEVICES = { devices: [{ id: 'this', kind: 'this', group: 'agent', name: 'This server', role: 'Wizard runs here', status: 'online', disks: [], ip: '100.64.0.9' },
  { id: 'mac', kind: 'peer', group: 'agent', name: 'Studio Mac', role: 'Runs work', status: 'offline', lastSeen: iso(now - 36e5), disks: [], dnsName: 'SECRET.ts.net' }] };
const AI = { fetchedAt: iso(now), providers: [{ id: 'claude', name: 'Claude', email: 'owner@SECRET.example', plan: 'max', status: 'ok', fetchedAt: iso(now), token: 'SECRET-token',
  limits: [{ id: 'weekly', label: 'Weekly', usedPercent: 34, remainingPercent: 66, resetsAt: iso(now + 3 * 864e5) }] }] };
const UPDATES = { mode: 'ask', chosen: 'ask', installed: '0.9.1', latest: '0.9.2', update_available: true, checked: iso(now), channel: 'latest', token: 'SECRET' };
// The owner's Look that tries every new op from inside its sandbox and writes the answers into its page.
const PROBE_JS = `(async () => {
  const L = WizardLook, out = {};
  for (const [k, f] of Object.entries({ counts: () => L.status.counts(), system: () => L.system.get(), ai: () => L.ai.usage(), notes: () => L.notifications.list(), updates: () => L.updates.get() }))
    out[k] = await f().catch(e => ({ error: e.code }));
  out.badPage = await L.settings.open('nope').catch(e => e.code);
  document.getElementById('out').textContent = JSON.stringify(out);
  document.getElementById('go').addEventListener('click', () => L.settings.open('updates'));
  L.system.watch(d => { document.getElementById('watch').textContent = String(d.cpu); });
  L.ready();
})();`;
const PROBE = { files: { 'index.html': '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="p.css"><button id="go">Updates</button><pre id="out"></pre><p id="watch"></p><script src="look-api.js"></script><script src="p.js"></script>',
  'p.css': 'body{margin:0;padding:80px 20px;font:14px monospace;background:#fff}button{font-size:18px;padding:10px}', 'p.js': PROBE_JS,
  'look-api.js': fs.readFileSync(path.join(web, 'looks/look-api.js'), 'utf8') },
  look: { look: 1, id: 'probe', name: 'Probe', author: 'QA', api: 'wizard.look/1', entry: 'index.html', permissions: ['chats.list', 'system.read', 'ai.read', 'notifications.read'], shells: ['desktop', 'phone'], hash: 'sha256-probe-1' } };
const VARIANTS = { phone: { w: 390, h: 844, phone: true }, phone412: { w: 412, h: 892, phone: true }, desktop: { w: 1440, h: 900 }, narrow: { w: 900, h: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const sides = (process.env.QA_SWITCH || 'on,off').split(',');
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.webp') ? 'image/webp' : 'application/octet-stream';

async function shell(browser, name, { on, look }) {
  const v = VARIANTS[name], phone = !!v.phone;
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ phone, on, look }) => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/looks': true } : {} }) })) localStorage.setItem(k, v);
    localStorage.setItem('wos.look.v1', JSON.stringify({ id: look, at: 1, options: {} }));
    localStorage.setItem('wos.look.consent.v1', JSON.stringify({ probe: 'sha256-probe-1' }));
  }, { phone, on, look });
  const log = { reads: [], writes: [], errors: [] };
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    log.reads.push(method + ' ' + p);
    if (!['GET', 'HEAD'].includes(method)) {
      log.writes.push(method + ' ' + p);
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ json: { version: 'v' + log.writes.length } });
      return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    }
    if (p.endsWith('/store-install/_updates')) return r.fulfill({ json: UPDATES });
    if (p.endsWith('/store-install/_backup-health')) return r.fulfill({ status: 404, json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      let rel; try { rel = decodeURIComponent(p.slice(prefix.length) || 'index.html'); } catch (_) { return r.fulfill({ status: 404, body: 'none' }); }
      const abs = path.resolve(web, rel);
      if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'none' });
      const headers = p.startsWith(prefix + 'looks/') ? { 'content-security-policy': LOOK_CSP } : {};
      return r.fulfill({ body: fs.readFileSync(abs), contentType: type(abs), headers });
    }
    if (p === '/api/system/load') return r.fulfill({ json: LOAD() });
    if (p === '/api/system/devices') return r.fulfill({ json: DEVICES });
    if (p === '/api/system/health') return r.fulfill({ json: { available: true, checkedAt: iso(now), status: 'error', checks: [{ key: 'backups', label: 'Backups', status: 'error', value: 'failed', detail: 'SECRET detail' }] } });
    if (p === '/wizard/ai-usage') return r.fulfill({ json: AI });
    if (p === '/wizard/v1/looks') return r.fulfill({ json: { looks: [PROBE.look] } });
    const own = /^\/wizard\/v1\/looks\/probe\/(.+)$/.exec(p);
    if (own) { const f = PROBE.files[own[1]]; return f ? r.fulfill({ body: f, contentType: type(own[1]), headers: { 'content-security-policy': LOOK_CSP } }) : r.fulfill({ status: 404, body: '' }); }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const page = await context.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.waitForFunction(() => window.WizLive?.ok, null, { timeout: 15000 }).catch(() => {});
  return { context, page, log, phone };
}
const lookFrame = page => page.frames().find(f => f !== page.mainFrame() && /\/looks\//.test(f.url()));
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const check = async (label, fn) => { try { await fn(); console.log('ok   ' + label); } catch (e) { failed++; console.log('FAIL ' + label + ': ' + e.message.split('\n')[0]); } };
  try {
    for (const name of cases) {
      if (sides.includes('on')) {
        await check(`${name} on: Terminal draws its $ status line, kept live by system.watch`, async () => {
          cpu = 23;
          const { context, page, log } = await shell(browser, name, { on: true, look: 'terminal' });
          await page.waitForFunction(() => window.WosLooks?.active === 'terminal', null, { timeout: 15000 });
          let f; for (let i = 0; i < 40 && !(f = lookFrame(page)); i++) await nap(250);
          assert.ok(f, 'the Terminal frame');
          await nap(2500); await shot(page, `terminal-${name}.png`);
          await f.waitForFunction(() => !document.getElementById('sys').hidden && /cpu 23%/.test(document.getElementById('sys-line').textContent), null, { timeout: 15000 });
          const line = await f.evaluate(() => document.getElementById('sys-line').textContent), warn = await f.evaluate(() => document.getElementById('sys-warn').textContent);
          assert.equal(line, 'cpu 23% · mem 41% · disk 63% (82\u00a0GB free) · claude 34%');
          assert.match(warn, /Studio Mac offline/); assert.match(warn, /Backups failed/);
          assert.ok(!/SECRET/.test(line + warn));
          cpu = 88;
          await page.evaluate(() => window.WosResources.update(true));
          await f.waitForFunction(() => /cpu 88%/.test(document.getElementById('sys-line').textContent), null, { timeout: 8000 });
          assert.deepEqual(log.errors, []);
          assert.deepEqual(log.writes.filter(w => !/thread-seen|ui-preferences|wizard-look/.test(w)), [], 'nothing written');
          await context.close();
        });
        await check(`${name} on: an owner's Look reads every new op inside its sandbox, and settings.open opens Settings over it`, async () => {
          cpu = 23;
          const { context, page, log } = await shell(browser, name, { on: true, look: 'probe' });
          await page.waitForFunction(() => window.WosLooks?.active === 'probe', null, { timeout: 15000 });
          let f; for (let i = 0; i < 40 && !(f = lookFrame(page)); i++) await nap(250);
          assert.ok(f, 'the probe frame');
          await f.waitForFunction(() => document.getElementById('out').textContent.length > 2, null, { timeout: 15000 });
          const got = JSON.parse(await f.evaluate(() => document.getElementById('out').textContent));
          const s = JSON.stringify(got);
          assert.ok(!/SECRET|100\.64|@/.test(s), 'no secret field reached the Look: ' + s.slice(0, 300));
          assert.deepEqual(got.counts, { ready: 2, working: 1, needs_you: 1, snoozed: 0, inbox: 3, sent: 0 });
          assert.equal(got.system.cpu, 23); assert.deepEqual(got.system.disk, { usedPct: 63, freeGB: 82, totalGB: 222 });
          assert.deepEqual(got.system.machines, [{ name: 'This server', role: 'Wizard runs here', online: true }, { name: 'Studio Mac', role: 'Runs work', online: false }]);
          assert.ok(got.system.warnings.some(w => w.level === 'error' && /Backups failed/.test(w.text)));
          assert.equal(got.ai.length, 1); assert.equal(got.ai[0].account_label, 'owner'); assert.equal(got.ai[0].used_pct, 34);
          assert.deepEqual(got.updates, { available: true, version: '0.9.1', latest: '0.9.2', channel: 'testers' });
          assert.equal(got.badPage, 'bad-args');
          await f.click('#go');
          await page.waitForFunction(() => document.documentElement.dataset.lookAway === 'true' && [...document.querySelectorAll('[data-settings-feature="updates"]')].some(n => n.getClientRects().length), null, { timeout: 10000 });
          await nap(600); await shot(page, `probe-settings-${name}.png`);
          // Closing Settings (phone Back, desktop Esc, then its ×) brings the Look back.
          let backed = false;
          for (let i = 0; i < 4 && !backed; i++) {
            if (await page.evaluate(() => !!window.__wos)) await page.evaluate(() => window.__wos.onBack()); else if (i < 2) await page.keyboard.press('Escape'); else await page.locator('button[aria-label^="Close"]:visible').first().click().catch(() => {});
            backed = await page.waitForFunction(() => !document.documentElement.dataset.lookAway, null, { timeout: 1500 }).then(() => true, () => false);
          }
          assert.ok(backed, 'closing Settings brings the Look back');
          assert.deepEqual(log.errors, []);
          assert.deepEqual(log.writes.filter(w => !/thread-seen|ui-preferences|wizard-look/.test(w)), [], 'nothing written');
          await context.close();
        });
      }
      if (sides.includes('off')) {
        await check(`${name} off: no Look, Classic as before`, async () => {
          const { context, page, log } = await shell(browser, name, { on: false, look: 'terminal' });
          await nap(1500);
          assert.equal(await page.evaluate(() => document.querySelectorAll('.wos-look').length), 0);
          const lookReads = log.reads.filter(r => /\/looks\/|\/wizard\/v1\/looks/.test(r) && !/\/tweaks\//.test(r)); // (the switch list's own manifest is read either way)
          assert.deepEqual(lookReads, [], 'no Look file read: ' + lookReads.join(' '));
          await shot(page, `off-${name}.png`);
          await context.close();
        });
      }
    }
  } finally { await browser.close(); }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
