'use strict';
// wizard-ux issue 2519: on the Android app, Save on a Messenger photo opened Android's share sheet instead of saving.
// The real pinned page (index.html?app-session=messenger) with Messenger's real front end (its static/ folder) and a
// made-up API, at phone size, with the Android app's user agent and a stand-in WizardOSNative bridge:
//   QA_NATIVE=old  (default) the bridge 0.10.111 has: shareFile only, no saveFile;
//   QA_NATIVE=new  0.10.112+: also the Save port (window.wizardSavePort; bytes written to Downloads by the app).
// A photo is opened in Wizard's viewer, then Save (the bar button) and Save in the viewer's long-press menu are
// tapped, then Share. It records every share-sheet call, every DownloadManager hand-off (a download the WebView
// sees) and every saveFile call, and the notice the viewer shows.
// QA_EXPECT=broken checks the bug itself (the share sheet opens on Save). Needs QA_MESSENGER=<wizard-messenger
// checkout>. Optional: QA_WEB=<web dir>, QA_BOUNDARY=1 (the app sandboxed), QA_OUT=<dir> (shots).
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER) : '';
if (!MSG) { console.log('qa-messenger-photo-save-android: set QA_MESSENGER=<wizard-messenger checkout>; skipped'); process.exit(0); }
const NATIVE = process.env.QA_NATIVE === 'new' ? 'new' : 'old', BROKEN = process.env.QA_EXPECT === 'broken';
const app = path.join(MSG, 'static');
const ORIGIN = 'https://messenger-2519.test', PREFIX = '/wizard-os-home/';
const UA = 'Mozilla/5.0 (Linux; Android 15; SM-S938B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 WizardOS-Android/0.10.111';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', kind: 'app', source: 'apps.json', home_screen: {} }];
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), min = 60e3;
const PEOPLE = [{ id: 'kenji', display_name: 'Kenji Tanaka', identities: [{ id: 'kenji-i', network: 'telegram', kind: 'person', label: 'Kenji Tanaka' }], labels: [], unread: 0, muted: false, low_priority: false, last: { text: 'Photo', timestamp: now - min, outgoing: false }, language: '', peer_read_ts: 0 }];
const text = (i, t) => ({ id: `$kenji${i}`, identity_id: 'kenji-i', network: 'telegram', sender: 'kenji', outgoing: false, original: t, timestamp: now - (10 - i) * min, timeline_order: i + 1, msgtype: 'm.text', reactions: [] });
const PHOTO = { id: '$photo1', identity_id: 'kenji-i', network: 'telegram', sender: 'kenji', outgoing: false, original: '', timestamp: now - 2 * min, timeline_order: 9, msgtype: 'm.image', reactions: [],
  media: { mime: 'image/jpeg', thumb: true, w: 3000, h: 2000, size: 0, filename: 'IMG_2519.jpg' } };
const MESSAGES = [text(1, 'Look at this'), text(2, 'From the trip'), PHOTO];

(async () => {
  const b = await chromium.launch({ headless: true });
  try {
    // Three real JPEGs of different sizes: the original, the 1600 px view copy and the thumbnail.
    const maker = await b.newPage();
    const jpg = async (w, h) => Buffer.from(await maker.evaluate(([w, h]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${(i * 37) % 360},70%,${30 + (i % 40)}%)`; x.fillRect((i * 97) % w, (i * 61) % h, w / 9, h / 9); }
      return c.toDataURL('image/jpeg', 0.95).split(',')[1];
    }, [w, h]), 'base64');
    const IMG = { orig: await jpg(3000, 2000), view: await jpg(1600, 1067), thumb: await jpg(320, 213) };
    await maker.close();
    const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', userAgent: UA, acceptDownloads: true });
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(native => {
      if (location.protocol === 'about:') return;
      if (window === top) for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
      // The Android app's bridge (MainActivity's WizardOSNative), recorded in the top window.
      const log = (...a) => { try { (top.__qaNative = top.__qaNative || []).push(a); } catch (_) {} };
      const bridge = { shareFile: (b64, name, mime) => log('shareFile', name, mime, b64.length), shareText: (t) => log('shareText', t), haptic() {}, selection() {} };
      window.WizardOSNative = bridge;
      // 0.10.112+: the Save port, answered only for the shell's main frame (MainActivity.installSavePort).
      if (native === 'new') {
        const fns = [];
        window.wizardSavePort = {
          postMessage(m) {
            const [, id, name, mime, b64] = String(m).split('\n');
            if (window !== top) return; // the app answers only the main frame
            log('saveFile', decodeURIComponent(name), decodeURIComponent(mime), Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0));
            setTimeout(() => fns.forEach(f => f({ data: JSON.stringify({ v: 1, id, result: 'saved-downloads' }) })), 50);
          },
          addEventListener(t, f) { if (t === 'message') fns.push(f); },
        };
      }
    }, NATIVE);
    const served = [];
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== ORIGIN) return r.abort();
      const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (p.startsWith('/messenger/')) {
        const rel = p.slice('/messenger/'.length), ok = result => json({ ok: true, result });
        const media = /^api\/unified\/media\/([^/]+)$/.exec(rel);
        if (media) {
          const kind = u.searchParams.get('kind') || 'orig', body = IMG[kind] || IMG.orig;
          served.push(kind);
          return r.fulfill({ status: 200, contentType: 'image/jpeg', body, headers: kind === 'orig' && u.searchParams.has('dl') ? { 'content-disposition': 'attachment; filename="IMG_2519.jpg"' } : {} });
        }
        if (rel === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
        if (rel === 'api/status') return ok({ state: 'ready', account_configured: true });
        if (rel === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), display_name: 'Owner' } });
        if (rel === 'api/contacts') return ok({ contacts: [] });
        if (rel === 'api/invites') return ok({ invites: [] });
        if (rel === 'api/dms') return ok({ dms: [] });
        if (rel === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
        if (rel === 'api/unified/groups') return ok({ groups: [], seq: 5 });
        if (/^api\/unified\/people\/kenji$/.test(rel)) return ok({ person: PEOPLE[0], messages: MESSAGES, has_more: false, next_cursor: null, seq: 5, typing: [] });
        if (rel.startsWith('api/unified/updates')) { await nap(20000); return ok({ seq: 5 }); }
        if (rel.startsWith('api/')) return ok({});
        const f = path.resolve(app, rel || 'index.html');
        if (!f.startsWith(app) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      }
      if (!['GET', 'HEAD'].includes(q.method())) return json({});
      if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
      if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
      if (p === '/wizard/v1/apps') return json({ apps: APPS });
      if (p === PREFIX + 'installed-apps.json') return json({ apps: [] });
      if (p.startsWith(PREFIX)) {
        const rel = decodeURIComponent(p.slice(PREFIX.length)) || 'index.html', f = path.resolve(web, rel);
        if (!f.startsWith(web + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
        let body = fs.readFileSync(f);
        if (process.env.QA_BOUNDARY && rel === 'index.html') body = String(body).replace('<meta name="wizard-shell-token" content="off">', '<meta name="wizard-shell-token" content="' + 'a'.repeat(64) + '">');
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body });
      }
      return json({});
    });
    const pg = await ctx.newPage(), errs = [], downloads = [];
    pg.on('pageerror', e => { if (!/serviceWorker.*sandboxed/.test(e.message)) errs.push(e.message); });
    // What Android's DownloadManager gets: the WebView's download of a real address (MainActivity DownloadListener).
    pg.on('download', d => downloads.push({ url: d.url(), name: d.suggestedFilename() }));
    await pg.goto(`${ORIGIN}${PREFIX}index.html?app-session=messenger`, { waitUntil: 'commit' });
    await pg.waitForSelector('#singleApp iframe', { timeout: 20000 });
    const fl = pg.frameLocator('#singleApp iframe');
    await fl.locator('.u-person', { hasText: 'Kenji' }).first().click();
    await fl.locator('.u-media img').first().waitFor({ timeout: 15000 });
    await nap(1500); // the chat reads its photos' view copies ahead (blob: URLs, issue 348)
    await fl.locator('.u-media').first().click();
    await pg.waitForSelector('.mviewer', { timeout: 10000 });
    await nap(1200);
    const item = await pg.evaluate(() => window.WosChat?.viewer?.state || null).catch(() => null);
    const notices = async () => pg.evaluate(() => [...document.querySelectorAll('.toast, .wos-toast, [role=status], .notice, .k-notify')].map(n => n.textContent.trim()).filter(Boolean).join(' | '));
    const reset = () => pg.evaluate(() => { top.__qaNative = []; });
    const calls = () => pg.evaluate(() => (top.__qaNative || []).map(a => a.slice()));
    const result = {};
    const shot = async name => { if (out) { fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: path.join(out, name) }); } };
    await shot(`viewer-${NATIVE}.png`);
    // 1. Save on the viewer's bar.
    await reset(); downloads.length = 0;
    const saveBtn = pg.locator('.mviewer .mv-bar [data-mv="save"]').first();
    await saveBtn.click();
    let button = '';
    for (let t = 0; t < 1500 && !/Saved ✓|Can’t|Couldn’t/.test(button); t += 100) { await nap(100); button = await saveBtn.textContent(); }
    const notice = await notices();
    await shot(`after-save-${NATIVE}.png`);
    await nap(600);
    result.bar = { calls: await calls(), downloads: downloads.slice(), button, notice };
    await nap(2200);
    // 2. Save in the long-press menu (press and hold the picture).
    await reset(); downloads.length = 0;
    const stage = await pg.locator('.mviewer .mv-stage').first().boundingBox();
    const cx = stage.x + stage.width / 2, cy = stage.y + stage.height / 2;
    const cdp = await ctx.newCDPSession(pg);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
    await nap(900);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await nap(400);
    const menuSave = pg.locator('.mviewer .mv-menu [data-mvm="save"]').first();
    result.menuShown = await menuSave.count() > 0 && await menuSave.isVisible();
    if (result.menuShown) {
      await shot(`menu-${NATIVE}.png`);
      await menuSave.click(); await nap(1500);
      result.menu = { calls: await calls(), downloads: downloads.slice() };
    }
    await nap(2200);
    // 3. Share still opens the share sheet.
    await reset();
    await pg.locator('.mviewer .mv-bar [data-mv="share"]').first().click();
    await nap(1200);
    // Wizard's own Share sheet first (agents, apps), whose "Other apps…" is Android's share sheet.
    const other = pg.locator('[data-shs-other]').first();
    const wizardSheet = await other.count() > 0 && await other.isVisible();
    if (wizardSheet) { await shot(`share-${NATIVE}.png`); await other.click(); await nap(1200); }
    result.share = { wizardSheet, calls: await calls() };
    result.served = served.slice();
    console.log(JSON.stringify({ native: NATIVE, item, ...result, errs }, null, 1));
    const sheet = c => c.filter(a => a[0] === 'shareFile' || a[0] === 'shareText');
    if (BROKEN) {
      assert.ok(sheet(result.bar.calls).length > 0, 'broken: Save on the bar opened the share sheet');
      console.log('qa-messenger-photo-save-android: bug seen (QA_EXPECT=broken)');
      return;
    }
    for (const [label, r] of [['bar', result.bar], ['menu', result.menu]]) {
      if (!r) { assert.ok(label === 'menu', 'the bar Save ran'); continue; }
      assert.deepEqual(sheet(r.calls), [], `${label}: Save never opens the share sheet`);
      const orig = IMG.orig.length;
      if (NATIVE === 'old') {
        assert.equal(r.downloads.length, 1, `${label}: Save hands the original's address to Android's downloads (DownloadManager)`);
        assert.match(r.downloads[0].url, /\/messenger\/api\/unified\/media\/%24photo1(\?|$)(?!.*kind=)/, `${label}: the address is the full-size original, not the view copy`);
      } else {
        const saves = r.calls.filter(a => a[0] === 'saveFile'), got = r.downloads.length;
        assert.ok(got === 1 || saves.length === 1, `${label}: Save saves exactly once (download ${got}, saveFile ${saves.length})`);
        if (got) assert.doesNotMatch(r.downloads[0].url, /kind=/, `${label}: the original is saved`);
        if (saves.length) assert.equal(saves[0][3], orig, `${label}: the original's bytes are saved`);
      }
    }
    assert.match(result.bar.button || '', /Saved ✓/, 'the Save button says Saved ✓');
    assert.ok(sheet(result.share.calls).length === 1, 'Share still opens the share sheet');
    assert.deepEqual(errs, []);
    console.log(`qa-messenger-photo-save-android (${NATIVE} app): Save saves the original, no share sheet; Share opens the sheet`);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
