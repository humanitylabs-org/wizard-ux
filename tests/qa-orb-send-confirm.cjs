'use strict';
// wizard-ux issue 3084 in a real browser (phone): the orb's Listening pill keeps its spot, the red-dot timer under the
// orb wears the same outline and mirrors the pill's gap to the ring, and a tapped take's pill goes Sending… -> Sent
// only on the outbox's confirmed send receipt for that take (no "Waiting to send" flash, no hat in the label). Slow,
// offline/failed and superseded sends never show Sent.
//   QA_PLAYWRIGHT=<playwright> node tests/qa-orb-send-confirm.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there. Shots go to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://orb-send.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'orb-send-evidence');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const CASES = (process.env.QA_CASES || '320,393').split(',').map(Number);
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const INSETS = (process.env.QA_INSETS || '34,0').split(',').map(Number);
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const now = Math.floor(Date.now() / 1000), WORDS = 'See you at eight';
const THREADS = Array.from({ length: 12 }, (_, i) => ({ id: 'qa-sc-' + i, title: 'Thread ' + i, source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 900, last_active: now - 300 + i, wizard_last_user_at: now - 400, wizard_last_assistant_at: now - 300 + i, preview: 'Reply ' + i }));
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };

async function boot(browser, { width, height, skin, inset = 34 }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', userAgent: ANDROID });
  // runs: 'ok' answers at once, 'hold' waits for release(), 'fail' is a 500 (kept, retried later).
  const net = { mode: 'ok', runs: 'ok', heldRuns: [], heldTx: [], runCount: 0 };
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, APPS, inset }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.voiceTipSeen': 'true', 'wos.skin': skin };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext(), o = ac.createOscillator(), dst = ac.createMediaStreamDestination(); o.connect(dst); o.start();
      return dst.stream;
    };
    // The phone's bottom safe inset (a home-indicator phone vs. none).
    document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--qa-inset:${inset}px}`; document.head.append(s); document.documentElement.style.setProperty('--safe-b', inset + 'px'); });
  }, { skin, APPS, inset });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (net.offline && !p.startsWith(prefix)) return r.abort('internetdisconnected');
    if (p.includes('/v1/runs') && method === 'POST') {
      net.runCount++;
      if (net.runs === 'fail') return r.fulfill({ status: 503, json: { error: 'busy' } });
      const answer = () => r.fulfill({ status: 202, json: { run_id: 'run-' + net.runCount, status: 'running' } }).catch(() => {});
      if (net.runs === 'hold') return new Promise(res => net.heldRuns.push(() => res(answer())));
      return answer();
    }
    if (p.includes('/v1/runs')) return r.fulfill({ json: { object: 'list', data: [] } });
    if (/transcribe/.test(p) && !p.endsWith('.js')) {
      if (net.mode === 'hold') return new Promise(res => net.heldTx.push(() => res(r.fulfill({ json: { text: WORDS } }).catch(() => {}))));
      return r.fulfill({ json: { text: WORDS } });
    }
    if (APPS.some(a => p.startsWith(a.url))) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Synthetic', authenticated: true, is_current: true, models: ['fixture-model'] }] } });
    if (p === '/wizard/files/upload' && method === 'POST') return r.fulfill({ json: { file: { id: 'qa-up-' + Math.random().toString(36).slice(2), filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } } });
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true, id: 'x-' + Math.random().toString(36).slice(2), state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: THREADS, has_more: false, limit: 100, offset: 0, snapshot: 'qa-sc' } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.QA_PROBE) { page.on('requestfinished', async q => { if (q.method() !== 'GET') { const r = await q.response(); console.log('REQ', q.method(), new URL(q.url()).pathname, r && r.status()); } }); page.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200))); }
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors, net };
}

const tapOrb = async page => { const b = await page.locator('#orbWrap').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
// Every label the pill above the orb shows, in order, with the time it appeared.
const watchPill = page => page.evaluate(() => {
  window.__pill = []; const tx = document.querySelector('.voice .transcript'), t0 = performance.now(); let last = '';
  const read = () => { const on = tx.classList.contains('brief') && document.querySelector('.voice').classList.contains('tx');
    const s = on ? (document.getElementById('txRouteText').textContent || '').trim() : ''; const hat = on && !!document.querySelector('#txRouteIcon')?.offsetWidth;
    if (s !== last) { __pill.push({ s, hat, t: Math.round(performance.now() - t0) }); last = s; } };
  new MutationObserver(read).observe(document.querySelector('.voice'), { childList: true, subtree: true, attributes: true, characterData: true });
});
const geo = page => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const vd = document.getElementById('voiceDestination'), tm = document.getElementById('timer'), orb = document.getElementById('orb');
  const cs = getComputedStyle(tm), vs = getComputedStyle(vd);
  const wrap = document.getElementById('orbWrap'), dock = document.getElementById('dock');
  return { wrap: r(wrap), dock: r(dock), safeB: getComputedStyle(document.getElementById('device')).getPropertyValue('--safe-b'), vd: r(vd), vdText: vd.textContent, timer: r(tm), timerText: tm.textContent, orb: r(orb), vw: innerWidth, vh: innerHeight,
    timerStyle: { border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor, bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, h: cs.height, vis: cs.visibility, op: cs.opacity },
    vdStyle: { border: vs.borderTopWidth + ' ' + vs.borderTopStyle + ' ' + vs.borderTopColor, bg: vs.backgroundColor, radius: vs.borderTopLeftRadius, h: vs.height } };
});

async function openWhere(page, where) {
  await page.waitForFunction(() => [...document.querySelectorAll('.sec-tile')].some(b => /AI Chats/.test(b.textContent)));
  await page.locator('.sec-tile', { hasText: 'AI Chats' }).first().tap(); await nap(1000);
  if (where === 'thread') await page.evaluate(() => __wos.openWizardThread('qa-sc-3'));
  else await page.evaluate(() => { const el = [...document.querySelectorAll('[data-chats]')].find(e => e.offsetParent); __wos.chats.openChat(el.dataset.chats, '__new__'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.ch-compose .ch-field')].some(e => e.offsetParent), null, { timeout: 10000 });
  await nap(900);
}

// Where the dot's and the digits' ink sit inside the timer (dot blink frozen), from a 4x screenshot of the capsule.
async function timerInk(page) {
  await page.addStyleTag({ content: '#timer::before{animation:none!important;opacity:1!important}' });
  await nap(80);
  const b = await page.locator('#timer').boundingBox();
  const png = await page.screenshot({ clip: { x: b.x, y: b.y, width: b.width, height: b.height } });
  if (process.env.QA_INK) fs.writeFileSync(path.join(out, 'ink-' + Date.now() + '.png'), png);
  return page.evaluate(async ({ src, w, h }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data, k = c.width / w;
    const bg = [d[(Math.round(c.height / 2) * c.width + Math.round(c.width - 3 * k)) * 4], d[(Math.round(c.height / 2) * c.width + Math.round(c.width - 3 * k)) * 4 + 1], d[(Math.round(c.height / 2) * c.width + Math.round(c.width - 3 * k)) * 4 + 2]];
    const red = [], ink = [];
    for (let yy = Math.ceil(2 * k); yy < c.height - 2 * k; yy++) for (let xx = Math.ceil(3 * k); xx < c.width - 3 * k; xx++) {
      const i = (yy * c.width + xx) * 4, r = d[i], g = d[i + 1], bl = d[i + 2];
      if (r > 150 && r - g > 70 && r - bl > 50) red.push(yy);
      // digits only right of the dot and inside the straight part of the rim (the rounded ends show the orb behind them)
      else if (xx > 14 * k && xx < c.width - 9 * k && Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(bl - bg[2]) > 200 && Math.abs(r - g) < 40) ink.push(yy);
    }
    const mid = a => a.length ? (Math.min(...a) + Math.max(...a) + 1) / 2 / k : NaN;
    return { dot: mid(red), digits: mid(ink), h };
  }, { src: 'data:image/png;base64,' + png.toString('base64'), w: b.width, h: b.height });
}

async function listenCase(browser, width, skin, inset) {
  const tag = `${width} ${skin} inset ${inset}`;
  const { context, page, errors } = await boot(browser, { width, height: width === 320 ? 640 : 852, skin, inset });
  try {
    await openWhere(page, 'thread');
    await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(1300);
    const g = await geo(page), oc = (g.orb.t + g.orb.b) / 2, ox = (g.orb.l + g.orb.r) / 2;
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${inset}-listening.png`) });
    ok(Math.abs(g.vd.b - (oc - 28.5)) <= 0.6 && /Listening/.test(g.vdText), `${tag}: Listening pill in its slot, bottom edge 28.5 px above the orb centre ${JSON.stringify({ vd: g.vd, oc })}`);
    if (inset > 0) ok(Math.abs(g.timer.t - (oc + 28.5)) <= 0.6, `${tag}: timer top edge 28.5 px below the orb centre ${JSON.stringify({ top: g.timer.t - oc })}`);
    else ok(g.timer.b <= g.vh - 1 && g.timer.t >= oc - 1, `${tag}: timer fully on screen at zero inset, as close as fits ${JSON.stringify({ top: g.timer.t - oc, bottom: g.timer.b, vh: g.vh })}`);
    ok(g.timer.b <= g.vh, `${tag}: timer not clipped at the bottom ${JSON.stringify(g.timer)}`);
    ok(Math.abs((g.timer.l + g.timer.r) / 2 - ox) <= 0.6, `${tag}: timer centred under the orb`);
    ok(g.timer.h === g.vd.h && g.timerStyle.border === g.vdStyle.border && g.timerStyle.bg === g.vdStyle.bg && g.timerStyle.radius === g.vdStyle.radius,
      `${tag}: timer wears the pill's fill, outline, radius and height ${JSON.stringify({ t: g.timerStyle, p: g.vdStyle, th: g.timer.h, ph: g.vd.h })}`);
    ok(/^\d+:\d\d$/.test(g.timerText), `${tag}: elapsed time shown ${g.timerText}`);
    const blink = await page.evaluate(() => { const s = getComputedStyle(document.getElementById('timer'), '::before'); return { name: s.animationName, w: s.width, bg: s.backgroundColor }; });
    ok(blink.name === 'blink' && blink.w === '4px', `${tag}: the red dot blinks ${JSON.stringify(blink)}`);
    const arcs = await page.evaluate(() => [...document.querySelectorAll('.voice.on .arc')].filter(a => a.getClientRects().length && getComputedStyle(a).visibility !== 'hidden').map(a => { const b = a.getBoundingClientRect(); return { n: a.id, l: b.left, t: b.top, r: b.right, b: b.bottom }; }));
    const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
    ok(arcs.length >= 2 && !arcs.some(a => hit(a, g.timer) || hit(a, g.vd)), `${tag}: no recording control overlaps the timer or pill ${JSON.stringify(arcs.filter(a => hit(a, g.timer) || hit(a, g.vd)))}`);
    let ink = await timerInk(page);
    if (!(Math.abs(ink.dot - ink.digits) <= 0.75)) { await nap(400); ink = await timerInk(page); } // a tick mid-shot
    ok(Math.abs(ink.dot - ink.digits) <= 0.75, `${tag}: the red dot reads level with the digits ${JSON.stringify(ink)}`);
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

const pillLog = page => page.evaluate(() => __pill.slice());
async function take(page) {
  await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(900);
  await tapOrb(page);
}
async function sendCase(browser, width, skin, where) {
  const tag = `${width} ${skin} ${where}`;
  const { context, page, errors, net } = await boot(browser, { width, height: width === 320 ? 640 : 852, skin, inset: 34 });
  try {
    if (where === 'home') await page.waitForFunction(() => [...document.querySelectorAll('.sec-tile')].some(b => /AI Chats/.test(b.textContent)));
    else await openWhere(page, where);
    await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(900);
    const slot = (await geo(page)).vd;
    await watchPill(page); net.runs = 'hold';
    await tapOrb(page);
    await page.waitForFunction(() => __pill.some(p => p.s === 'Sending…'), null, { timeout: 8000 });
    await page.waitForFunction(() => { const b = document.querySelector('.voice.tx .transcript.brief'); return b && !b.getAnimations().length; }, null, { timeout: 4000 }).catch(() => {});
    await nap(300);
    const sending = await page.evaluate(() => { const b = document.querySelector('.voice.tx .transcript.brief').getBoundingClientRect(); return { t: b.top, b: b.bottom, cx: (b.left + b.right) / 2, orb: Orb.mode, voice: __wos.voice }; });
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${where}-sending.png`) });
    ok(Math.abs(sending.b - slot.b) <= 0.6 && Math.abs(sending.t - slot.t) <= 0.6 && Math.abs(sending.cx - (slot.l + slot.r) / 2) <= 0.6, `${tag}: Sending… sits in the Listening slot ${JSON.stringify({ sending, slot })}`);
    ok(sending.orb === 'think', `${tag}: the orb keeps its fast blue spin while sending ${JSON.stringify(sending)}`);
    await nap(1500); // the box still hasn't answered
    const before = await pillLog(page);
    ok(net.heldRuns.length === 1, `${tag}: the send is waiting on the box ${net.heldRuns.length}`);
    ok(before.every(p => p.s === 'Sending…' || p.s === '') && before.some(p => p.s === 'Sending…') && !before.some(p => p.hat), `${tag}: only plain Sending… before the receipt (no Sent, no Waiting to send, no hat) ${JSON.stringify(before)}`);
    const tr = Date.now(); net.heldRuns.splice(0).forEach(f => f());
    await page.waitForFunction(() => __pill.some(p => p.s === 'Sent'), null, { timeout: 5000 }).catch(() => {});
    const sentAt = Date.now() - tr;
    const sentG = await page.evaluate(() => { const b = document.querySelector('.voice.tx .transcript.brief'); const r = b?.getBoundingClientRect(); return r ? { t: r.top, b: r.bottom, text: document.getElementById('txRouteText').textContent.trim(), orb: Orb.mode } : null; });
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${where}-sent.png`) });
    ok(!!sentG && sentG.text === 'Sent' && Math.abs(sentG.b - slot.b) <= 0.6, `${tag}: plain Sent in the same slot once the box confirmed it (${sentAt} ms) ${JSON.stringify(sentG)}`);
    ok(sentG?.orb === 'idle', `${tag}: the orb eases back to rest on Sent ${JSON.stringify(sentG)}`);
    await nap(2200);
    const all = await pillLog(page);
    ok(!all.some(p => /Waiting|Sent to|To /.test(p.s)) && !all.some(p => p.hat) && all[all.length - 1].s === '', `${tag}: Sending… -> Sent -> gone, nothing else ${JSON.stringify(all)}`);
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

// Slow, failed and superseded sends never show Sent. Each in its own fresh page (a second take into the same thread
// would steer the first one's run).
async function troubleCase(browser, what) {
  const tag = `393 nebula ${what}`;
  const { context, page, errors, net } = await boot(browser, { width: 393, height: 852, skin: 'nebula', inset: 34 });
  try {
    await openWhere(page, what === 'superseded' ? 'new' : 'thread');
    await watchPill(page);
    if (what === 'failed') {
      net.runs = 'fail'; await take(page); await nap(4000);
      const log = await pillLog(page);
      ok(!log.some(p => p.s === 'Sent') && log.some(p => /Waiting to send/.test(p.s)), `${tag}: no Sent, the delay note instead ${JSON.stringify(log)}`);
      const it = await page.evaluate(() => [...WosOutbox._items.values()].map(i => i.state));
      ok(it.some(s => ['waiting', 'failed', 'unconfirmed'].includes(s)), `${tag}: the take is kept for retry as before ${JSON.stringify(it)}`);
    }
    if (what === 'offline') {
      net.offline = true; await context.setOffline(true); await take(page); await nap(6500);
      const log = await pillLog(page);
      ok(!log.some(p => p.s === 'Sent'), `${tag}: no Sent while offline ${JSON.stringify(log)}`);
      ok(log.some(p => /Waiting to send/.test(p.s)), `${tag}: the delay note instead ${JSON.stringify(log)}`);
      net.offline = false; await context.setOffline(false);
    }
    if (what === 'slow') {
      net.runs = 'hold'; await take(page); await nap(6500);
      let log = await pillLog(page);
      ok(!log.some(p => p.s === 'Sent') && log.some(p => /Waiting to send/.test(p.s)), `${tag}: Sending… then Waiting to send, never Sent ${JSON.stringify(log)}`);
      net.heldRuns.splice(0).forEach(f => f()); await nap(1500);
      log = await pillLog(page);
      ok(!log.some(p => p.s === 'Sent'), `${tag}: the late receipt shows no stale Sent ${JSON.stringify(log)}`);
    }
    if (what === 'superseded') {
      net.runs = 'hold'; await take(page);
      await page.waitForFunction(() => __pill.some(p => p.s === 'Sending…')); await nap(500);
      await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 });
      net.heldRuns.splice(0).forEach(f => f()); await nap(1200);
      const mid = await page.evaluate(() => ({ voice: __wos.voice, orb: Orb.mode, pill: __pill.slice(), tx: document.querySelector('.voice').classList.contains('tx') }));
      ok(mid.voice === 'listen' && mid.orb === 'listen' && !mid.pill.some(p => p.s === 'Sent') && !mid.tx, `${tag}: the old receipt leaves the new take alone ${JSON.stringify(mid)}`);
      await page.evaluate(() => __wos.cancelVoice(true)); await nap(800);
    }
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (process.env.QA_GEO) for (const [w, i] of [[393, 34], [393, 0], [320, 34], [320, 0]]) {
      const { context, page } = await boot(browser, { width: w, height: w === 320 ? 640 : 852, skin: 'nebula', inset: i });
      await openWhere(page, 'thread'); await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen'); await nap(800);
      console.log(w, i, JSON.stringify(await geo(page)));
      await page.screenshot({ path: path.join(out, `geo-${w}-${i}.png`) });
      await context.close();
    }
    const only = process.env.QA_ONLY || 'listen,send,trouble';
    if (only.includes('listen')) for (const width of CASES) for (const skin of SKINS) for (const inset of INSETS) await listenCase(browser, width, skin, inset);
    if (only.includes('send')) for (const width of CASES) for (const skin of SKINS) for (const where of ['new', 'thread', 'home']) await sendCase(browser, width, skin, where);
    if (only.includes('trouble')) for (const what of ['failed', 'offline', 'slow', 'superseded']) await troubleCase(browser, what);
  } finally { await browser.close(); }
  console.log(`\n${fails.length ? 'FAILED ' + fails.length : 'ALL PASSED'} · shots in ${out}`);
  if (process.env.QA_EXPECT === 'broken') process.exit(fails.length ? 0 : 1);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
