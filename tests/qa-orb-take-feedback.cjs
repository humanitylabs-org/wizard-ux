'use strict';
// wizard-ux issue 3073 in a real browser: in phone Chats (a new chat and an open thread) a voice take's own feedback sits
// beside the orb that took it, never at the top of the screen: listening/destination ("Listening · tap to send"),
// processing (the Sending pill) and the take's error ("Didn't catch that" right after a too-short take; "No speech
// detected" after an empty transcription). The error stays after the orb is idle again, is put in the one live region
// (#toast) once, and goes when it expires, is swiped away or a new take starts. It covers no composer control, bar
// label, badge or recording control, stays inside the screen, at 360 and 412 px, dark (Nebula) and light
// (obsidian-light), and beside the corner orb of a full-screen app. An ordinary toast still drops in at the top.
//   QA_PLAYWRIGHT=<playwright> node tests/qa-orb-take-feedback.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the place checks must fail there. Shots go to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://orb-feedback.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'orb-feedback-evidence');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const CASES = (process.env.QA_CASES || '360,412').split(',').map(Number);
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const now = Math.floor(Date.now() / 1000), WORDS = 'See you at eight';
const THREADS = Array.from({ length: 27 }, (_, i) => ({ id: 'qa-of-' + i, title: 'Thread ' + i, source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 900, last_active: now - 300 + i, wizard_last_user_at: now - 400, wizard_last_assistant_at: now - 300 + i, preview: 'Reply ' + i }));
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };

async function boot(browser, { width, height, skin, shell = 'phone', mix = null }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: shell === 'phone', hasTouch: true, serviceWorkers: 'block', userAgent: shell === 'phone' ? ANDROID : undefined });
  const held = { list: [], mode: 'empty' };
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, APPS, shell, mix }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.voiceTipSeen': 'true', 'wos.skin': skin };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext(), o = ac.createOscillator(), dst = ac.createMediaStreamDestination(); o.connect(dst); o.start();
      return dst.stream;
    };
    if (mix) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix }));
  }, { skin, APPS, shell, mix });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (/transcribe/.test(p) && !p.endsWith('.js')) {
      if (held.mode === 'fail') return r.fulfill({ status: 400, json: { error: 'bad audio' } });
      if (held.mode === 'empty') return r.fulfill({ json: { text: '' } });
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
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: THREADS, has_more: false, limit: 100, offset: 0, snapshot: 'qa-of' } });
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
// Every toast the screen shows, in order (what the one live region says), from the moment the case starts.
const watchToast = page => page.evaluate(() => { window.__said = []; const t = document.getElementById('toast'); let last = '';
  new MutationObserver(() => { const s = t.classList.contains('show') ? t.textContent : ''; if (s && s !== last) __said.push(s + (t.classList.contains('at-orb') ? ' @orb' : ' @top')); last = s; }).observe(t, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); });
const look = page => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
  const shown = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && +getComputedStyle(el).opacity > 0.5 && el.getBoundingClientRect().width > 0;
  const t = document.getElementById('toast'), orb = document.getElementById('orbWrap'), dev = document.getElementById('device');
  const named = sel => [...document.querySelectorAll(sel)].filter(shown).map(el => ({ name: (el.id || String(el.className).split(' ')[0]) + ':' + (el.textContent || '').trim().slice(0, 14), ...r(el) }));
  const others = named('.ch-compose .ch-field, .ch-compose .ch-attach, .ch-compose .ch-mic, .ch-compose .ch-stop, .ch-compose .ch-send, .sec-tile .sec-nm, .sec-tile .sec-bg, .sec-tile svg, .sec-tile img, #dock .desk-dots > *, #orbBadge, .voice.on .arc');
  const vd = document.getElementById('voiceDestination'), br = document.querySelector('.voice.tx .transcript.brief');
  return { text: shown(t) && t.classList.contains('show') ? t.textContent : '', toast: r(t), atOrb: t.classList.contains('at-orb'), role: t.getAttribute('role'), live: t.getAttribute('aria-live'),
    orb: r(orb), others, dest: shown(vd) ? { text: vd.textContent, ...r(vd) } : null, brief: shown(br) ? { text: br.textContent.trim(), ...r(br) } : null,
    voice: window.__wos.voice, said: window.__said.slice(), vw: innerWidth, vh: innerHeight, corner: dev.classList.contains('orb-corner') };
});
const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
// Beside the orb: centred on it just above it (the bar), or over its top half at the screen's right edge (the corner).
const beside = (x, o, corner) => corner ? x.b <= (o.t + o.b) / 2 + 2 && x.t >= o.t - 60 && x.r >= o.l
  : Math.abs((x.l + x.r) / 2 - (o.l + o.r) / 2) <= 2 && x.t >= o.t - 60 && x.b <= o.t + 24;

async function openWhere(page, where) {
  await page.waitForFunction(() => [...document.querySelectorAll('.sec-tile')].some(b => /AI Chats/.test(b.textContent)));
  await page.locator('.sec-tile', { hasText: 'AI Chats' }).first().tap(); await nap(1000);
  if (where === 'thread') await page.evaluate(() => __wos.openWizardThread('qa-of-3'));
  else await page.evaluate(() => { const el = [...document.querySelectorAll('[data-chats]')].find(e => e.offsetParent); __wos.chats.openChat(el.dataset.chats, '__new__'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.ch-compose .ch-field')].some(e => e.offsetParent), null, { timeout: 10000 });
  await nap(900);
}
// A too-short take: the orb starts listening and the take ends at once (a real tap takes longer than 450 ms here).
async function shortTake(page) {
  await tapOrb(page);
  await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000, polling: 10 });
  // The take ends now and counts as too short whatever the machine's speed (the 450 ms rule in onRecStop).
  await page.evaluate(() => { __wos.V.t0 = performance.now(); __wos.finishVoice(); });
  // Shown and done fading/sliding in (it stays 2.2 s).
  await page.waitForFunction(() => { const t = document.getElementById('toast'); return t.classList.contains('show') && getComputedStyle(t).opacity === '1' && !t.getAnimations().length; }, null, { timeout: 8000, polling: 20 });
}

function placeChecks(tag, a, what) {
  ok(!!a.text && a.atOrb, `${tag}: ${what} shows beside the orb, not at the top ${JSON.stringify({ text: a.text, toast: a.toast, atOrb: a.atOrb })}`);
  ok(beside(a.toast, a.orb, a.corner), `${tag}: ${what} sits beside the orb ${JSON.stringify({ toast: a.toast, orb: a.orb })}`);
  const over = a.others.filter(o => hit(a.toast, o));
  ok(!over.length, `${tag}: ${what} covers no composer control, bar label, badge or recording control ${JSON.stringify(over)}`);
  ok(a.toast.l >= 0 && a.toast.r <= a.vw && a.toast.b <= a.vh, `${tag}: ${what} inside the screen ${JSON.stringify(a.toast)}`);
}

async function chatCase(browser, width, skin, where) {
  const tag = `${width} ${skin} ${where}`;
  const { context, page, errors, held } = await boot(browser, { width, height: width === 360 ? 780 : 915, skin });
  try {
    await openWhere(page, where); await watchToast(page);
    // Listening and destination: beside the orb while it listens.
    await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(700);
    const l = await look(page);
    ok(!!l.dest && beside(l.dest, l.orb, false), `${tag}: listening/destination beside the orb ${JSON.stringify(l.dest)}`);
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${where}-listening.png`) });
    // Processing: the Sending pill beside the orb while the transcription is held.
    held.mode = 'hold'; await tapOrb(page);
    await page.waitForFunction(() => { const b = document.querySelector('.voice.tx .transcript.brief'); return b && getComputedStyle(b).opacity === '1' && !b.getAnimations().length; }, null, { timeout: 8000, polling: 20 }).catch(() => {});
    const p = await look(page);
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${where}-processing.png`) });
    ok(!!p.brief && p.brief.b <= p.orb.t + 24 && p.brief.t >= p.orb.t - 80 && !p.said.some(x => x.endsWith('@top')), `${tag}: processing beside the orb, nothing at the top ${JSON.stringify({ brief: p.brief, said: p.said })}`);
    // wizard-ux issue 3084: the Sending pill keeps the Listening label's own slot (same edges as the label it replaces), so it
    // covers nothing the Listening label didn't; it still covers no bar label, badge or recording control.
    if (p.brief) { const over = p.others.filter(o => hit(p.brief, o) && !/^ch-(field|mic|attach|stop|send)/.test(o.name)); ok(!over.length && !!l.dest && Math.abs(p.brief.b - l.dest.b) <= 0.6, `${tag}: processing sits in the Listening slot and covers no bar label, badge or recording control ${JSON.stringify({ brief: p.brief, dest: l.dest, over })}`); }
    held.list.splice(0).forEach(f => f()); await page.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 10000 }).catch(() => {}); await nap(2600);
    await page.evaluate(() => { __said.length = 0; });
    // The take's error, right after a too-short take.
    await shortTake(page);
    const a = await look(page);
    await page.screenshot({ path: path.join(out, `${width}-${skin}-${where}-error.png`) });
    placeChecks(tag, a, '"Didn’t catch that"');
    ok(a.voice === 'idle' && /catch that/.test(a.text), `${tag}: the error stays once the orb is idle ${JSON.stringify({ voice: a.voice, text: a.text })}`);
    ok(a.said.length === 1 && a.said[0].endsWith('@orb') && a.role === 'status' && a.live === 'polite', `${tag}: announced once, in the one live region ${JSON.stringify({ said: a.said, role: a.role })}`);
    // A new take clears it at once.
    await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(150);
    const n = await look(page);
    ok(!n.text, `${tag}: a new take clears it ${JSON.stringify({ text: n.text })}`);
    await page.evaluate(() => __wos.cancelVoice(true)); await nap(600);
    // It expires.
    await shortTake(page); await nap(2400);
    const e = await look(page);
    ok(!e.text, `${tag}: it expires ${JSON.stringify({ text: e.text })}`);
    // A take whose transcription comes back empty: Chats hands it to the outbox (kept in Unsent, said in the thread),
    // so nothing pops up at the top of the screen for it either.
    held.mode = 'empty'; await page.evaluate(() => { __said.length = 0; });
    await tapOrb(page); await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 8000 }); await nap(900); await tapOrb(page);
    await page.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 10000 }).catch(() => {}); await nap(1500);
    const z = await look(page);
    ok(!z.said.some(x => x.endsWith('@top')), `${tag}: nothing about an empty transcription at the top ${JSON.stringify(z.said)}`);
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

async function cornerCase(browser, width) {
  const tag = `${width} nebula corner orb`;
  const { context, page, errors } = await boot(browser, { width, height: 915, skin: 'nebula' });
  try {
    // The corner orb: an open Chats thread in full screen.
    await openWhere(page, 'thread');
    await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(900);
    await watchToast(page); await shortTake(page).catch(async e => { console.log('corner debug', JSON.stringify(await page.evaluate(() => ({ said: __said, v: __wos.voice, log: window.__voiceLog, kind: __wos.V.kind, cls: document.getElementById('device').className })))); throw e; });
    const a = await look(page);
    await page.screenshot({ path: path.join(out, `${width}-corner-error.png`) });
    ok(a.corner, `${tag}: the corner orb is up`);
    placeChecks(tag, a, '"Didn’t catch that"');
    ok(!errors.length, `${tag}: no page errors ${JSON.stringify(errors)}`);
  } finally { await context.close(); }
}

// With the Mac-style notifications switch on (its phone toast is a full-width card at the top), a take note still sits
// beside the orb.
async function macStyleCase(browser) {
  const { context, page } = await boot(browser, { width: 412, height: 915, skin: 'nebula', mix: { 'wizard/mac-style-notifications': true } });
  try {
    await openWhere(page, 'thread'); await watchToast(page); await shortTake(page);
    const a = await look(page);
    placeChecks('412 nebula mac-style notifications', a, '"Didn’t catch that"');
  } finally { await context.close(); }
}

async function genericCase(browser) {
  const { context, page } = await boot(browser, { width: 412, height: 915, skin: 'nebula' });
  try {
    await openWhere(page, 'thread'); await watchToast(page); await shortTake(page);
    await page.evaluate(() => __wos.toast('✓', 'Saved')); await nap(500);
    const a = await look(page);
    ok(a.text.includes('Saved') && !a.atOrb && a.toast.t < 120, `412 nebula: an ordinary toast still drops in at the top ${JSON.stringify({ text: a.text, toast: a.toast, atOrb: a.atOrb })}`);
  } finally { await context.close(); }
}

// Every note a take puts beside the orb fits its one-line pill uncut on the narrowest phone (360 px).
const NOTES = ['Didn’t catch that', 'Hold, speak, release', 'The microphone gave no sound · nothing sent', 'Save failed · recording retained here', 'Audio not joined · originals kept · retry Send',
  'Manager recording kept in Recordings', 'Save failed · original kept here · meeting still paused', 'No speech heard · nothing sent',
  'No speech detected · kept in Unsent', 'The microphone didn’t start · allow it, tap the orb', 'The microphone didn’t start · tap the orb again',
  'Mic interrupted · your recording is kept', 'The mic stopped · tap the orb to send what you have', 'The mic is busy · tap the orb to send what you have', 'No speech detected · nothing inserted',
  'This recording belongs to another app', 'Could not read recording · original kept on phone', 'Storage unavailable · dictation kept on the device',
  'Dictation retained · could not read recording', 'Storage unavailable · recording remains on device', 'Could not read recording · original kept on device', 'Recording retained · could not read audio'];
async function fitCase(browser) {
  const { context, page } = await boot(browser, { width: 360, height: 780, skin: 'nebula' });
  try {
    await openWhere(page, 'thread');
    const cut = await page.evaluate(NOTES => NOTES.filter(n => { __wos.toast('◌', n, 2200, { orb: true }); const s = document.querySelector('#toast > span:last-child'); return s.scrollWidth > s.clientWidth + 1; }), NOTES);
    ok(!cut.length, `360 nebula: every take note fits its pill uncut ${JSON.stringify(cut)}`);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of CASES) for (const skin of SKINS) for (const where of ['new', 'thread']) await chatCase(browser, width, skin, where);
    for (const width of CASES) await cornerCase(browser, width);
    await genericCase(browser);
    await macStyleCase(browser);
    await fitCase(browser);
  } finally { await browser.close(); }
  console.log(`\n${fails.length ? 'FAILED ' + fails.length : 'ALL PASSED'} · shots in ${out}`);
  if (process.env.QA_EXPECT === 'broken') process.exit(fails.length ? 0 : 1);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
