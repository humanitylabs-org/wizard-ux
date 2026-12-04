'use strict';
// wizard-ux issue 2445 in a real browser: after a focused-field dictation take, the "Transcribing…" label sits where the
// "Listening · tap to send" pill sits (centred just above the orb, same pill look), never over a bar tab, its badge or
// its label, and clears once the words are in the field. Phones 360 and 412 px, Nebula and Light (obsidian-light),
// the phone bar and the immersive corner orb (an app in full screen). A real take: a same-origin app frame with a
// textarea, a tap on the orb (fake microphone), a second tap to stop, and a transcription the fake box holds until the
// check has measured. Also: a cancel and a failed transcription clear it. (The desktop shell, desktop.html, has no
// #dictationStatus and is not touched.)
//   QA_PLAYWRIGHT=<playwright> node tests/qa-dictation-status-place.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the place checks must fail there. Shots go to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://dictation-status.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'dictation-status-evidence');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const CASES = (process.env.QA_CASES || '360,412').split(',').map(Number);
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const now = Math.floor(Date.now() / 1000), WORDS = 'See you at eight';
const THREADS = Array.from({ length: 27 }, (_, i) => ({ id: 'qa-ds-' + i, title: 'Thread ' + i, source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 900, last_active: now - 300 + i, wizard_last_user_at: now - 400, wizard_last_assistant_at: now - 300 + i, preview: 'Reply ' + i }));
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };

async function boot(browser, { width, height, skin, shell = 'phone' }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: shell === 'phone', hasTouch: true, serviceWorkers: 'block', userAgent: shell === 'phone' ? ANDROID : undefined });
  const held = { list: [], mode: 'hold' };
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, APPS, shell }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.voiceTipSeen': 'true', 'wos.skin': skin };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext(), o = ac.createOscillator(), dst = ac.createMediaStreamDestination(); o.connect(dst); o.start();
      return dst.stream;
    };
  }, { skin, APPS, shell });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (/transcribe/.test(p) && !p.endsWith('.js')) {
      if (held.mode === 'fail') return r.fulfill({ status: 400, json: { error: 'bad audio' } });
      return new Promise(res => held.list.push(() => res(r.fulfill({ json: { text: WORDS } }).catch(() => {}))));
    }
    if (APPS.some(a => p.startsWith(a.url))) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#26324d;color:#fff;font:18px system-ui"><h1 style="margin:16px">${p.split('/')[1]}</h1><textarea id="ta" style="margin:16px;width:80%;height:120px;font:18px system-ui"></textarea></body>` });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Synthetic', authenticated: true, is_current: true, models: ['fixture-model'] }] } });
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: THREADS, has_more: false, limit: 100, offset: 0, snapshot: 'qa-ds' } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'index.html' + (shell === 'phone' ? '?phone' : '?desktop'));
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors, held };
}

const tapOrb = async page => { const b = await page.locator('#orbWrap').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
// What a person sees: the label's box, the pill's spot, and every bar tab / badge / label it could cover.
const look = page => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const shown = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  const ds = document.getElementById('dictationStatus'), orb = document.getElementById('orbWrap'), dev = document.getElementById('device');
  const tabs = [...document.querySelectorAll('.sec-tile, .sec-tile .sec-nm, .sec-tile .sec-bg, #dock .desk-dots > *, #orbBadge')].filter(shown).map(el => ({ name: (el.className || el.id) + ':' + (el.textContent || '').trim().slice(0, 12), ...r(el) }));
  const st = shown(ds) && ds.textContent ? r(ds) : null, o = r(orb), cs = getComputedStyle(ds);
  // The "Listening · tap to send" pill's spot: show the real #voiceDestination with the same words for one measure.
  const vd = document.getElementById('voiceDestination'), was = { hidden: vd.hidden, text: vd.textContent };
  vd.hidden = false; vd.textContent = ds.textContent || 'Transcribing…'; const pill = r(vd); vd.hidden = was.hidden; vd.textContent = was.text;
  return { text: ds.textContent, st, pill, orb: o, tabs, cls: dev.className, voice: dev.dataset.voice || '', field: document.querySelector('iframe.appframe')?.contentDocument?.getElementById('ta')?.value ?? null,
    bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopStyle, radius: cs.borderTopLeftRadius, vw: innerWidth };
});
const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

async function openMessenger(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('.sec-tile')].some(b => /Messenger/.test(b.textContent)));
  await page.locator('.sec-tile', { hasText: 'Messenger' }).first().tap();
  await page.waitForFunction(() => document.querySelector('#track .win iframe.appframe')?.contentDocument?.getElementById('ta'), null, { timeout: 10000 });
  await nap(600);
}
async function take(page, held) {
  const fr = page.frameLocator('#track .win iframe.appframe').first();
  await fr.locator('#ta').tap(); await nap(400);
  await tapOrb(page);
  await page.waitForFunction(() => document.getElementById('device').classList.contains('dictation-recording') && __wos.voice === 'listen', null, { timeout: 8000 });
  await nap(1200);
  await tapOrb(page);
  await page.waitForFunction(() => __wos.voice === 'think', null, { timeout: 8000 });
  await nap(400);
}

async function phoneCase(browser, width, skin, corner) {
  const tag = `${width} ${skin}${corner ? ' corner' : ''}`;
  const { context, page, errors, held } = await boot(browser, { width, height: width === 360 ? 780 : 915, skin });
  try {
    await openMessenger(page); const id = await page.evaluate(() => __wos.desks[__wos.idx].focus);
    if (corner) { await page.evaluate(id => __wos.setFull(id, true), id); await nap(900); }
    await take(page, held);
    const a = await look(page);
    if (process.env.QA_DUMP) console.log(JSON.stringify({ tabs: a.tabs, orb: a.orb, pill: a.pill, bar: await page.evaluate(() => { const b = document.getElementById('dock').getBoundingClientRect(); const v = document.querySelector('.sec-tile')?.parentElement?.getBoundingClientRect(); return { dock: [b.top, b.bottom], tiles: v && [v.top, v.bottom], orbCanvas: (c => [c.top, c.bottom])(document.getElementById('orb').getBoundingClientRect()) }; }) }));
    await page.screenshot({ path: path.join(out, `${width}-${skin}${corner ? '-corner' : ''}-transcribing.png`) });
    ok(a.text === 'Transcribing…' && !!a.st, `${tag}: Transcribing… is shown during the held transcription ${JSON.stringify({ text: a.text, st: a.st })}`);
    if (a.st) {
      const cx = (a.st.l + a.st.r) / 2, ocx = (a.orb.l + a.orb.r) / 2, d = k => Math.abs(a.st[k] - a.pill[k]);
      ok(['l', 't', 'r', 'b'].every(k => d(k) <= 1), `${tag}: at the "Listening · tap to send" pill's spot ${JSON.stringify({ st: a.st, pill: a.pill })}`);
      // The corner orb sits at the screen's right edge, so there the pill (like "Listening · tap to send") is right-aligned
      // over the orb's top half instead of centred (a centred pill would run off the screen).
      ok(corner ? a.st.t <= a.orb.t && a.st.b < (a.orb.t + a.orb.b) / 2 : Math.abs(cx - ocx) <= 2 && a.st.t < a.orb.t && a.st.b <= a.orb.t + 24,
        `${tag}: above the orb${corner ? ' (corner)' : ', centred on it'} ${JSON.stringify({ cx, ocx, stT: a.st.t, stB: a.st.b, orbT: a.orb.t, orbB: a.orb.b })}`);
      const over = a.tabs.filter(t => hit(a.st, t));
      ok(!over.length, `${tag}: zero overlap with any bar tab, badge or label ${JSON.stringify(over.map(t => t.name))}`);
      ok(a.st.l >= 0 && a.st.r <= a.vw, `${tag}: inside the screen ${JSON.stringify(a.st)}`);
      ok(a.radius !== '0px' && a.border.startsWith('1px solid') && a.bg !== 'rgba(0, 0, 0, 0)', `${tag}: pill look (border, radius, background) ${JSON.stringify({ bg: a.bg, border: a.border, radius: a.radius })}`);
    }
    held.list.splice(0).forEach(f => f());
    await page.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 10000 }).catch(() => {});
    await nap(500);
    const b = await look(page);
    ok(!b.st && b.text === '' && b.field && b.field.includes(WORDS), `${tag}: clears on insertion and the words are in the field ${JSON.stringify({ text: b.text, field: b.field })}`);
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

async function clearsOn(browser, how) {
  const { context, page, held } = await boot(browser, { width: 412, height: 915, skin: 'nebula' });
  try {
    await openMessenger(page);
    if (how === 'error') held.mode = 'fail';
    await take(page, held).catch(() => {});
    if (how === 'cancel') await page.evaluate(() => __wos.cancelVoice());
    await page.waitForFunction(() => __wos.voice === 'idle' || __wos.voice === 'paused', null, { timeout: 10000 }).catch(() => {});
    await nap(600);
    const a = await look(page);
    ok(!a.st && a.text === '', `412 nebula: clears on ${how} ${JSON.stringify({ text: a.text, voice: a.voice })}`);
    held.list.splice(0).forEach(f => f());
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of CASES) for (const skin of SKINS) await phoneCase(browser, width, skin, false);
    for (const width of CASES) await phoneCase(browser, width, 'nebula', true);
    await clearsOn(browser, 'cancel');
    await clearsOn(browser, 'error');
  } finally { await browser.close(); }
  console.log(`\n${fails.length ? 'FAILED ' + fails.length : 'ALL PASSED'} · shots in ${out}`);
  if (process.env.QA_EXPECT === 'broken') process.exit(fails.length ? 0 : 1);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
