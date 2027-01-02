'use strict';
// How fast a phone shows its chats when Wizard is reloaded (wizard-ux#3459). The real shell, prepared exactly as the
// image build prepares it (tools/stamp-assets.sh), is served over a real local HTTP server with the service worker on,
// to a 412x892 phone page whose CPU is slowed 4x. The box's own API is synthetic: one main agent, 900 threads.
//
// Four scenarios, each a median of RUNS: a cold first visit, a warm reload, the first reload after a deploy that
// changed 5 files (100 ms on every shell request), and what each asks the server for. Then, on the same prepared files,
// a meeting recording on the phone page and the desktop page: its microphone module is the script's own address, which a
// script joined with others no longer has (tools/stamp_assets.py OWN_ADDRESS).
// And how a reload looks (look): the orb in three skins before a reload, in its first picture, 20 s after it untouched and
// after a touch is the same orb; the bottom bar never fades; a swipe on the first picture moves the real list.
//
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<main>/web] [QA_TOOLS=<main>/tools] [RUNS=3] [CPU=4] [QA_ONLY=warm,deploy,cold,record,look]
//        [QA_FROM=<the release before>/web (with its tools beside it): also update a phone from that release, drop the
//        browser's own file cache and start with Wizard out of reach: the chats must still be there]
//        [QA_PROFILE=file (a CPU profile of the first warm reload)] [QA_TRACE=file] [QA_TASKS=1 (every long task)]
//        [QA_FILM=dir (every frame of a warm reload, as pictures)]
//        [QA_GPU=1 (draw the page through the pretend graphics card too)]
//        [QA_REPORT=1 (numbers only, no pass/fail: the "before" of another tree)] [QA_OUT=dir] node qa/scripts/qa-reload-speed.cjs
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('../../tools/qa-playwright.cjs');
const { ownerRead } = require('../../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '../..'), prefix = '/wizard-os-home/';
const WEB = process.env.QA_WEB || path.join(repo, 'web'), TOOLS = process.env.QA_TOOLS || path.join(WEB, '../tools');
const RUNS = +process.env.RUNS || 3, CPU = +process.env.CPU || 4, REPORT = process.env.QA_REPORT === '1';
const ONLY = (process.env.QA_ONLY || 'warm,deploy,cold,record,look,update').split(','), OUT = process.env.QA_OUT || '', PROFILE = process.env.QA_PROFILE || '';
const LIMITS = { warmRows: 1200, warmOrb: 1000, taskBeforeRows: 250, warmLastTask: 3000, deployRows: 2500, deployExtra: 15, orbApart: 12 };
// The files the "next release" changes: a small release, as most are (scripts and a stylesheet of the phone page).
const CHANGED = ['app-pinch.js', 'core/browser-boundary.js', 'core/os-update-flow.js', 'core/os-updates.js', 'core/phone-sections.css'];
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2' };
const nap = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

const now = Date.now() / 1000, N = 900;
const THREADS = Array.from({ length: N }, (_, i) => ({ id: `s${i}`, title: `Synthetic thread ${i}`, source: 'wizard-mobile', message_count: 4,
  last_active: now - 600 - i * 1800, started_at: now - 900 - i * 1800, archived: false, hidden: false, status: null, preview: `A synthetic preview line for thread ${i}` }));
const AGENTS = { agents: [{ id: 'hermes', is_default: true, label: 'Hermes', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'spark', hue: 265 } }] };

/* One box: `web` is the release it serves now, `delay` is added to every shell file, `hits` is what reached it. */
function serve() {
  const state = { web: '', delay: 0, hits: [] };
  const server = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://box'), p = u.pathname;
    const send = (status, type, body, cache = 'no-cache') => { r.writeHead(status, { 'content-type': type, 'cache-control': cache }); r.end(body); };
    const json = body => send(200, 'application/json', JSON.stringify(body), 'no-store');
    if (state.down) return q.socket.destroy(); // out of reach
    if (!p.startsWith(prefix)) {
      if (!['GET', 'HEAD'].includes(q.method)) return json({});
      if (p === '/wizard/hermes/api/sessions') {
        const off = +u.searchParams.get('offset') || 0, lim = +u.searchParams.get('limit') || 100;
        return json({ object: 'list', data: THREADS.slice(off, off + lim), limit: lim, offset: off, has_more: off + lim < N, total: N, snapshot: 'synthetic' });
      }
      if (p === '/wizard/v1/agents') return json(AGENTS);
      let body = {}; try { body = ownerRead(p) ?? {}; } catch (_) {}
      return json(body);
    }
    if (p === prefix + 'installed-apps.json') return json({ apps: [] });
    const rel = decodeURIComponent(p.slice(prefix.length)) || 'index.html', web = state.oldWorker && !u.search && /^(?:sw|core\/offline-(?:sw|session-config))\.js$/.test(rel) ? state.oldWorker : state.web, abs = path.resolve(web, rel);
    state.hits.push(rel + u.search);
    if (state.delay) await nap(state.delay);
    if (state.hold && rel === state.hold.file) await nap(state.hold.ms);
    if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(404, 'text/plain', 'none', 'no-store');
    send(200, TYPES[abs.split('.').pop()] || 'application/octet-stream', fs.readFileSync(abs)); // no ETag, as the Agent Service
  });
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ state, origin: 'http://127.0.0.1:' + server.address().port,
    down: () => new Promise(r => { server.close(r); server.closeAllConnections(); }) })));
}
// What the image build does to web/ (Dockerfile): placeholders, the stamp, the version file.
function release(dir, edit, web = WEB, tools = TOOLS) {
  fs.cpSync(web, dir, { recursive: true }); edit?.(dir);
  execFileSync('sh', [path.join(tools, 'stamp-assets.sh'), dir]);
  for (const f of ['data.js', 'summaries.js']) if (!fs.existsSync(path.join(dir, f))) fs.writeFileSync(path.join(dir, f), '// empty\n');
  fs.writeFileSync(path.join(dir, 'ux-version.txt'), (edit ? 'b' : 'a').repeat(40));
}

// Runs in the page before anything else: when the first chat row and the orb can be seen, and every long task.
function probe() {
  if (window !== top) return;
  const seed = { 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done' };
  for (const [k, v] of Object.entries(seed)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  navigator.serviceWorker?.addEventListener('controllerchange', () => { window.__workers = (window.__workers || 0) + 1; });
  const Q = window.__qa = { rows: 0, orb: 0, tasks: [], swaps: 0 };
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) Q.tasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (_) {}
  const seen = el => { const b = el.getBoundingClientRect(); if (b.width < 40 || b.height < 20 || b.top < 0 || b.bottom > innerHeight + 8 || b.left < 0 || b.left >= innerWidth) return false; return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true; };
  // The orb is drawn when its canvas holds a picture, or a still orb stands in for it.
  const orbDrawn = () => {
    const still = [...document.querySelectorAll('.orb-fallback,.orb-kept')].some(i => !i.hidden && i.complete && i.naturalWidth && seen(i.closest('#orbWrap') || i)); if (still) return true;
    return !!window.__qaDrew && seen(document.querySelector('#orbWrap'));
  };
  for (const K of ['WebGLRenderingContext', 'WebGL2RenderingContext']) { const P = window[K]?.prototype; if (!P) continue;
    for (const f of ['drawArrays', 'drawElements']) { const was = P[f]; P[f] = function () { if (this.canvas?.id === 'orb') window.__qaDrew = true; return was.apply(this, arguments); }; } }
  const C2 = CanvasRenderingContext2D.prototype; for (const f of ['drawImage', 'fill', 'fillRect']) { const was = C2[f]; C2[f] = function () { if (this.canvas?.id === 'orb') window.__qaDrew = true; return was.apply(this, arguments); }; }
  const tick = () => {
    if (!Q.rows) { const row = [...document.querySelectorAll('.ch-row')].slice(0, 12).find(seen); if (row) requestAnimationFrame(() => setTimeout(() => { Q.rows ||= performance.now(); Q.first = (row.innerText || '').replace(/\s+/g, ' ').slice(0, 60); })); }
    if (!Q.orb && orbDrawn()) requestAnimationFrame(() => setTimeout(() => { Q.orb ||= performance.now(); }));
    if (!Q.rows || !Q.orb) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const ROWS = () => window.__qa?.rows > 0 && window.__wos && window.WizLive && !WizLive.cached && WizLive.at > 0;
async function measure(page, quiet = 4000) {
  await page.waitForFunction(ROWS, null, { timeout: 90000 });
  // Settled: no long task for `quiet` ms.
  await page.waitForFunction(q => { const t = __qa.tasks.at(-1); return performance.now() - (t ? t[0] + t[1] : 0) > q; }, quiet, { timeout: 90000, polling: 250 });
  return page.evaluate(() => {
    const fp = performance.getEntriesByType('paint').find(e => e.name === 'first-paint')?.startTime || 0, t = __qa.tasks, before = t.filter(x => x[0] < __qa.rows);
    return { paint: Math.round(fp), orb: Math.round(__qa.orb), rows: Math.round(__qa.rows), lastTask: Math.round(Math.max(0, ...t.map(x => x[0] + x[1]))),
      maxBefore: Math.round(Math.max(0, ...before.map(x => x[1]))), busyAfter: Math.round(t.filter(x => x[0] >= __qa.rows).reduce((a, x) => a + x[1], 0)),
      tasks: t.map(x => x.map(Math.round)), first: __qa.first };
  });
}
const summary = (name, list) => {
  const row = {}; for (const k of ['paint', 'orb', 'rows', 'lastTask', 'maxBefore', 'busyAfter', 'cpu', 'requests']) row[k] = median(list.map(x => x[k]));
  console.log(name.padEnd(28), Object.entries(row).map(([k, v]) => `${k} ${v}`).join('  '), ' all rows:', list.map(x => x.rows).join('/'), 'last:', list.map(x => x.lastTask).join('/'));
  if (process.env.QA_TASKS) for (const x of list) console.log('   tasks', x.tasks.map(t => t.join('+')).join(' '));
  return row;
};

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reload-speed-3459-')), A = path.join(tmp, 'a'), B = path.join(tmp, 'b');
  let browser, box, fail = 0; const report = {};
  const ok = (c, n, d = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : REPORT ? 'over' : 'FAIL'} ${n} ${d}`); };
  try {
    release(A); release(B, d => { for (const f of CHANGED) fs.appendFileSync(path.join(d, f), '\n/* next release */\n'); });
    box = await serve(); const home = box.origin + prefix;
    // No graphics card here: WebGL is drawn by the processor, and so is the page, but not through that same pretend card:
    // leaving the old page waited 0.1 to 0.4 s for it, which a phone's own card does at once.
    browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(process.env.QA_GPU === '1' ? [] : ['--disable-gpu-compositing'])] });
    const visit = async () => { // a phone with nothing saved: its first visit, until the worker has saved the shell
      const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', colorScheme: 'dark',
        userAgent: 'Mozilla/5.0 (Linux; Android 16; SM-S938B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript(probe);
      const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU }); await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
      return { ctx, page, cdp, errors };
    };
    const openChats = page => page.evaluate(() => { if (![...document.querySelectorAll('.ch-row')].some(r => { const b = r.getBoundingClientRect(); return b.width && b.left >= 0 && b.left < innerWidth; })) __wos.openApp(WizCore.apps('mobile').APPS.find(a => a.id === 'wizard')); });
    const settle = async page => { // everything the shell saves for next time is saved
      let last = -1; for (let still = 0, i = 0; i < 90 && still < 4; i++) { await nap(1000); const n = await page.evaluate(async () => { const c = await caches.open('wos-shell-v1'); return (await c.keys()).length + (await c.match(location.origin + location.pathname) ? 1000 : 0); }); still = n === last && n > 1000 ? still + 1 : 0; last = n; }
    };
    const ready = async page => { await page.waitForFunction(() => window.__wos && window.WizCore?.apps, null, { timeout: 90000 }); await openChats(page); await page.waitForFunction(ROWS, null, { timeout: 90000 }); };
    // The page's own processor time up to now (main thread, before the 4x): what other work on the machine can't change.
    const cpuOf = async v => { const { metrics } = await v.cdp.send('Performance.getMetrics'); return Math.round(metrics.find(x => x.name === 'TaskDuration').value * 1000); };
    const reload = async (v) => { box.state.hits = []; await v.page.reload({ waitUntil: 'commit' }); const m = await measure(v.page); m.requests = box.state.hits.length; m.cpu = await cpuOf(v); m.files = [...box.state.hits]; return m; };

    // How fast this machine is right now: a fixed piece of work in the slowed page. Other work on the machine makes the
    // page slower than 4x; a warm reload measured then (over 1.3 times the best seen) is measured again, up to 6 times, and the
    // fewest-disturbed one counts. Every sample is printed, so a pass by luck can be seen.
    let best = Infinity; const pace = async v => { const ms = await v.page.evaluate(() => { const all = []; let x = 0; for (let k = 0; k < 5; k++) { const t = performance.now(); for (let i = 0; i < 4e6; i++) x = (x + i * 7) % 1000003; all.push(performance.now() - t); } return all.sort((a, b) => a - b)[2] + x * 0; }); best = Math.min(best, ms); return ms; };
    const calmReload = async v => {
      const tried = [];
      for (let k = 0; k < 6; k++) {
        const before = await pace(v), m = await reload(v), took = Math.max(before, await pace(v)); m.pace = Math.round(took); tried.push(m);
        if (took <= best * 1.3) break; await nap(1500);
      }
      tried.sort((a, b) => a.pace - b.pace); console.log(`   warm samples (fixed work ms: last long task ms) ${tried.map(x => `${x.pace}: ${x.lastTask} cpu ${x.cpu}`).join(', ')}; best ${Math.round(best)}`);
      return tried[0];
    };

    if (ONLY.includes('record')) for (const [name, file, viewport] of [['phone', '', { width: 412, height: 892 }], ['desktop', 'desktop.html?shell=desktop', { width: 1440, height: 900 }]]) {
      box.state.web = A;
      const ctx = await browser.newContext({ viewport, permissions: ['microphone'], serviceWorkers: 'block' }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.goto(home + file); await page.waitForFunction(() => window.WizAppCapture && (window.__wos || window.__wux));
      const got = await page.evaluate(async () => { // (16 kHz, 16 bit: 32 bytes a millisecond)
        let bytes = 0;
        try { const take = await WizAppCapture.start('recorder', { kind: 'meeting', pcm: true }); take.onPcm(e => { bytes += e.pcm.byteLength; }); await new Promise(r => setTimeout(r, 1500)); await take.cancel(); return { bytes }; } catch (e) { return { bytes, error: String(e?.message || e) }; }
      });
      ok(got.bytes > 16000 && !got.error && !errors.length, `${name}: a meeting records from the prepared files`, JSON.stringify({ ...got, errors })); await ctx.close();
    }

    if (ONLY.includes('look')) {
      box.state.web = A; box.state.delay = 0;
      const v = await visit(), { page, cdp } = v;
      // Two pictures of the same place: how far apart they are (mean difference per colour, 0 to 255), and how wide the bright disc is.
      const blank = await v.ctx.newPage(); await blank.goto('about:blank');
      const compare = (a, b) => blank.evaluate(async ([a, b]) => {
        const px = async s => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: c.getImageData(0, 0, i.width, i.height).data }; };
        const A = await px(a), B = await px(b); let sum = 0; for (let i = 0; i < A.d.length; i++) sum += Math.abs(A.d[i] - B.d[i]);
        return sum / (A.w * A.h * 3);
      }, [a.toString('base64'), b.toString('base64')]);
      const orbBox = () => page.evaluate(() => { const b = [...document.querySelectorAll('#orbWrap')].at(-1).getBoundingClientRect(); return { x: b.left - 10, y: b.top - 10, width: b.width + 20, height: b.height + 20 }; });
      // A reload whose first picture stays for a while: the shell's last script has to come from the box again, and takes ms.
      const heldReload = async ms => {
        const file = await page.evaluate(async () => { const src = [...document.scripts].find(s => /(^|\/)app\.js/.test(s.getAttribute('src') || '') || (s.dataset.files || '').split(' ').includes('app.js')).src; for (const n of await caches.keys()) await (await caches.open(n)).delete(src); return new URL(src).pathname; });
        await cdp.send('Network.clearBrowserCache'); box.state.hold = { file: file.slice(prefix.length), ms };
        await page.reload({ waitUntil: 'commit' }); await page.waitForFunction(() => window.WizBootPicture?.shown, null, { timeout: 20000 }).catch(() => {});
      };
      await page.goto(home, { waitUntil: 'commit' }); await ready(page); await settle(page);
      for (const skin of (process.env.QA_SKINS || 'nebula,obsidian,grove').split(',')) {
        await page.evaluate(s => WosSkin.set(s), skin); await nap(3000); await reload(v); await page.mouse.click(206, 5); await nap(5000);
        const clip = await orbBox(), shot = name => page.screenshot({ clip, ...(OUT ? { path: path.join(OUT, `orb-${skin}-${name}.png`) } : {}) });
        if (OUT) fs.mkdirSync(OUT, { recursive: true });
        const before = await shot('1-before');
        // The first picture, held still: the shell's own start waits behind it.
        await heldReload(4000); await nap(1500);
        const first = await shot('2-first');
        await page.waitForFunction(ROWS, null, { timeout: 90000 }); await nap(20000); const rest = await shot('3-untouched');
        await page.touchscreen.tap(206, 5); await nap(5000); const touched = await shot('4-touched');
        const far = { first: await compare(before, first), untouched: await compare(before, rest), touched: await compare(before, touched) };
        ok(Object.values(far).every(x => x < LIMITS.orbApart), `${skin}: the same orb before a reload, in its first picture, 20 s later and after a touch`, JSON.stringify(far));
      }
      // The handover, frame by frame, and a swipe made while only the picture is there.
      await heldReload(3000);
      await page.evaluate(() => { window.__bar = []; const look = () => { const real = document.querySelector('#dock:not([data-boot-picture])'), pic = document.querySelector('#dock[data-boot-picture]'); __bar.push(pic ? 1 : +getComputedStyle(real).opacity); if (__bar.length < 2000) requestAnimationFrame(look); }; look(); });
      const at = () => page.evaluate(() => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].filter(x => { const b = x.getBoundingClientRect(); return b.width && b.left > -1 && b.left < innerWidth; }); return { pic: !!window.WizBootPicture?.shown, top: Math.round(s.at(-1)?.scrollTop ?? -1) }; });
      for (let y = 600; y >= 300; y -= 30) { await cdp.send('Input.dispatchTouchEvent', { type: y === 600 ? 'touchStart' : 'touchMove', touchPoints: [{ x: 206, y }] }); await nap(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await nap(400); const swiped = await at(); await page.waitForFunction(() => window.__wos && !window.WizBootPicture?.shown, null, { timeout: 60000 }); await nap(500);
      const handed = await at(); await page.waitForFunction(ROWS, null, { timeout: 90000 }); await nap(4000); const later = await at();
      ok(swiped.pic && swiped.top > 100 && Math.abs(handed.top - swiped.top) < 30 && Math.abs(later.top - swiped.top) < 30, 'a swipe on the first picture moves the real list', JSON.stringify({ swiped, handed, later }));
      const bar = await page.evaluate(() => Math.min(...__bar)); ok(bar === 1, 'the bottom bar never fades while the real list takes over', bar);
      ok(!v.errors.length, 'look: no page errors', v.errors.slice(0, 3).join(' | ')); await v.ctx.close();
    }

    if (ONLY.includes('update') && process.env.QA_FROM) {
      const from = path.join(tmp, 'from'); release(from, null, process.env.QA_FROM, path.join(process.env.QA_FROM, '../tools'));
      box.state.web = from; const v = await visit(); await v.page.goto(home, { waitUntil: 'commit' }); await ready(v.page); await settle(v.page);
      const saved = () => v.page.evaluate(async () => { const c = await caches.open('wos-shell-v1'), need = [...document.querySelectorAll('script[src],link[rel="stylesheet"][href]')].map(x => x.src || x.href).filter(u => u.startsWith(new URL('./', location.href).href) && u.includes('?v=')); let missing = 0; for (const u of need) if (!await c.match(u)) missing++; return { kept: (await c.keys()).length, need: need.length, missing }; });
      const start = async () => {
        await v.cdp.send('Network.clearBrowserCache'); box.state.down = true;
        await v.page.goto('about:blank'); await v.page.goto(home, { waitUntil: 'commit' }).catch(() => {});
        const rows = await v.page.waitForFunction(() => window.__qa?.rows > 0 && !!window.WizLive, null, { timeout: 30000 }).then(() => true, () => false);
        box.state.down = false; return rows;
      };
      // First the old worker by itself (the box still answers with its files), as it may be for a while; then the new one.
      const before = await saved(); box.state.web = A; box.state.oldWorker = from;
      await reload(v); await settle(v.page); const mid = await saved();
      ok(!mid.missing && mid.kept >= before.kept, 'an update under the old worker keeps every file the new page needs', JSON.stringify({ before, mid }));
      ok(await start(), 'updated, the old worker still there: out of reach, the chats are shown');
      if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await v.page.screenshot({ path: path.join(OUT, 'offline-old-worker.png') }); }
      box.state.oldWorker = ''; await v.page.goto(home, { waitUntil: 'commit' }); await ready(v.page);
      // Asked for 20 s after the start; Chrome lets it take over once the old one has no request open, within five minutes.
      const next = () => v.page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return window.__workers ? 'took over' : r.waiting ? 'waiting' : r.installing ? 'installing' : ''; });
      let state = ''; for (let i = 0; i < 100 && state !== 'took over'; i++) { state = await next(); await nap(500); }
      ok(state, 'the new worker is fetched while the page is open', state); await settle(v.page); const end = await saved();
      ok(!end.missing, 'and still every file is saved', JSON.stringify(end)); ok(await start(), 'out of reach again, the chats are shown');
      if (OUT) await v.page.screenshot({ path: path.join(OUT, 'offline-new-worker.png') });
      await v.ctx.close();
    }

    const cold = [], warm = [], deploy = [], after = [], timed = ONLY.some(x => !['record', 'look', 'update'].includes(x));
    for (let i = 0; timed && i < RUNS; i++) {
      box.state.web = A; box.state.delay = 0; box.state.hits = [];
      const v = await visit();
      await v.page.goto(home, { waitUntil: 'commit' }); await ready(v.page);
      const first = await measure(v.page); await settle(v.page);
      const files = box.state.hits.map(h => h.split('?')[0]), count = new Map(); for (const f of files) count.set(f, (count.get(f) || 0) + 1);
      first.requests = files.length; first.twice = [...count].filter(([f, n]) => n > 1 && f !== 'sw.js' && f !== 'ux-version.txt').map(([f, n]) => `${f} x${n}`); cold.push(first);
      if (ONLY.includes('warm')) { await reload(v); await nap(1500);
        if (PROFILE && !i) { await v.cdp.send('Profiler.enable'); await v.cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await v.cdp.send('Profiler.start'); }
        const traced = !i && process.env.QA_TRACE;
        if (traced) await browser.startTracing(v.page, { path: traced, categories: ['devtools.timeline', 'blink.user_timing', 'loading', 'toplevel', 'cc', 'viz', 'gpu', 'blink', 'disabled-by-default-devtools.timeline'] });
        const m = PROFILE || traced ? await reload(v) : await calmReload(v); warm.push(m);
        if (traced) await browser.stopTracing();
        if (PROFILE && !i) { const { profile } = await v.cdp.send('Profiler.stop'), { metrics } = await v.cdp.send('Performance.getMetrics');
          fs.writeFileSync(PROFILE, JSON.stringify({ profile, nav: metrics.find(x => x.name === 'NavigationStart').value * 1e6, m })); }
        if (process.env.QA_FILM && !i) { // a picture of every frame Chrome draws during one more reload
          fs.mkdirSync(process.env.QA_FILM, { recursive: true }); let n = 0;
          v.cdp.on('Page.screencastFrame', f => { fs.writeFileSync(path.join(process.env.QA_FILM, String(n++).padStart(3, '0') + '-' + Math.round(f.metadata.timestamp * 1000) % 1e6 + '.png'), Buffer.from(f.data, 'base64')); v.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
          await v.cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); await reload(v); await v.cdp.send('Page.stopScreencast');
        }
        if (process.env.QA_EVAL && !i) console.log(JSON.stringify(await v.page.evaluate(fs.readFileSync(process.env.QA_EVAL, 'utf8')), null, 1));
        if (OUT && !i) { fs.mkdirSync(OUT, { recursive: true }); await v.page.screenshot({ path: path.join(OUT, 'warm.png') }); } }
      if (ONLY.includes('deploy')) { await nap(1000); box.state.web = B; box.state.delay = 100; const m = await reload(v); deploy.push(m); box.state.delay = 0; await settle(v.page); after.push(await reload(v)); }
      ok(!v.errors.length, `run ${i + 1}: no page errors`, v.errors.slice(0, 3).join(' | '));
      await v.ctx.close();
    }
    const c = timed ? report.cold = summary('cold first visit', cold) : null;
    if (ONLY.includes('cold')) { const twice = cold.flatMap(x => x.twice); ok(!twice.length, 'cold first visit: each shell file reaches the server at most once', `${c.requests} requests, asked again: ${new Set(twice).size} ${[...new Set(twice)].slice(0, 6).join(', ')}`); }
    if (warm.length) {
      const w = report.warm = summary('warm reload', warm);
      ok(w.rows <= LIMITS.warmRows, `warm reload: chat rows within ${LIMITS.warmRows} ms`, w.rows);
      ok(w.orb > 0 && w.orb <= LIMITS.warmOrb, `warm reload: orb within ${LIMITS.warmOrb} ms`, w.orb);
      ok(w.maxBefore <= LIMITS.taskBeforeRows, `warm reload: no task over ${LIMITS.taskBeforeRows} ms before the rows`, w.maxBefore);
      ok(w.lastTask <= LIMITS.warmLastTask, `warm reload: last long task over by ${LIMITS.warmLastTask} ms`, w.lastTask);
    }
    if (deploy.length) {
      const d = report.deploy = summary('first reload after a deploy', deploy); report.after = summary('the reload after that', after);
      ok(d.requests <= CHANGED.length + LIMITS.deployExtra, `after a deploy of ${CHANGED.length} files: at most ${CHANGED.length + LIMITS.deployExtra} requests`, `${d.requests}: ${deploy[0].files.join(' ')}`);
      ok(d.rows <= LIMITS.deployRows, `after a deploy: chat rows within ${LIMITS.deployRows} ms`, d.rows);
    }
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ cpu: CPU, runs: RUNS, ...report, cold, warm, deploy, after }, null, 2)); }
    console.log(fail ? (REPORT ? `${fail} over the limit (report only)` : `${fail} FAILED`) : 'ALL PASS');
    process.exitCode = fail && !REPORT ? 1 : 0;
  } finally { await browser?.close(); await box?.down(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(2); });
