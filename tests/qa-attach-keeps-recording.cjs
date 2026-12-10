// Browser QA for wizard-ux#2785 (James, 10 Dec 2026): opening Attach while the orb records must not pause the take.
// "when I enter the attachment menu when this is recording, apparently the voice recording pauses in the background.
// So I'm speaking over it and it's not capturing what I'm saying." Real Chromium at phone size, the real served shell
// (web/), every request answered here.
//   Phone (fake Android bridge, Android user agent): record, tap Attach, pick Photo or video, keep the photo picker
//     open 10+ s, choose an image → the phone recorder was never paused (no recPause), the take stays Recording,
//     its timer kept running, and the image joined the same take.
//   Phone: open the Attach menu and dismiss it without a choice; open the picker and cancel it → still recording.
//   Browser: Attach opens the file dialog straight away; the page recorder stays recording the whole time.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-attach-keeps-recording.cjs
//   QA_WEB_DIR=<another checkout> runs the same checks against that tree (main before the fix: every check fails).
const QA_ROOT = require('node:path').resolve(__dirname, '..');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path');
const ORIGIN = require('../tools/qa-paths.cjs').origin();
const URL_ = ORIGIN + '/wizard-os-home/';
const WEB = process.env.QA_WEB_DIR || QA_ROOT;
const SHOTS = process.env.QA_SHOTS || path.join(process.env.TMPDIR || require('os').tmpdir(), 'qa-attach-keeps-recording-2785');
const HOLD_MS = Number(process.env.QA_HOLD_MS || 10500); // the issue: speaking for 10+ s while the picker is open
let pass = 0, fail = 0;
const assertOk = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 17; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';

async function boot(b, { native = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['microphone'], ...(native ? { userAgent: ANDROID_UA } : {}) });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.hostname !== new URL(ORIGIN).hostname) return r.abort();
    const json = (o, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const m = u.pathname.match(/^\/wizard-os-home\/(.*)$/);
    if (m && q.method() === 'GET' && !m[1].startsWith('api/')) {
      const f = m[1] || 'index.html', p = path.join(WEB, 'web', f);
      if (f === 'ux-changes.json' || f === 'ux-version.txt') return r.fulfill({ status: 404, body: '' });
      if (!fs.existsSync(p) || /^(data|summaries)\.js$/.test(f)) return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      const ct = f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/javascript';
      return r.fulfill({ status: 200, contentType: ct, body: fs.readFileSync(p) });
    }
    if (u.pathname === '/wizard/hermes/api/sessions' && q.method() === 'GET') return json({ data: [], has_more: false });
    // An AI is connected, so no Reconnect your AI screen covers the orb.
    if (u.pathname === '/wizard/hermes/api/model/options') return json({ provider: 'anthropic', providers: [{ slug: 'anthropic', authenticated: true }] });
    if (u.pathname === '/wizard/thread-seen') return json({ state: { initializedAt: Date.now(), threads: {} } });
    if (u.pathname === '/wizard/thread-dispositions') return json({ state: {} });
    return json({});
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(({ native }) => {
    try { for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v); } catch (e) {}
    if (!native || location.protocol === 'about:') return;
    // Stand-in for the Android WizardOSDevice bridge (same names and JSON shapes as qa/scripts/qa-device.cjs). Its
    // recorder runs in a foreground service, so it keeps capturing while another screen (the photo picker) is in front.
    const S = window.__dev = { calls: [], take: null };
    window.WizardOSNative = { platform: () => 'android:qa', unsent: () => '[]', everywhere: () => '{}', appUnsent() {}, haptic() {}, keepAwake() {} };
    window.WizardOSDevice = {
      version: () => 1,
      recStart(kind) { S.calls.push('recStart:' + kind); const id = 'rec-qa-' + Date.now(); S.take = { id, kind, startedAt: Date.now(), paused: false }; return id; },
      recPause(on) { S.calls.push('recPause:' + on); if (S.take) S.take.paused = !!on; },
      recLevel: () => 35,
      recActive() { return S.take ? JSON.stringify({ id: S.take.id, ms: Date.now() - S.take.startedAt, paused: S.take.paused, source: 'qa' }) : 'null'; },
      recCancel(id) { S.calls.push('recCancel:' + id); S.take = null; },
      recStop(id) { S.calls.push('recStop:' + id); S.take = null; return 'null'; },
      recClaim: () => 'null', recRead: () => 'null', recDone() {}, recPending: () => '[]',
      cancelledList: () => '[]', cancelledRead: () => 'null', cancelledDelete() {},
      notifications: () => JSON.stringify({ allowed: true, watching: 0 }),
      updateState: () => JSON.stringify({ state: 'idle', installed: '0.5.1' }),
    };
  }, { native }).catch(() => {});
  return { ctx, p, errs };
}
async function open(p) {
  await p.goto(URL_, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__wos && window.__wos.live && window.__wos.outbox, null, { timeout: 30000 });
  await sleep(800);
}
async function record(p) {
  await p.evaluate(() => window.__wos.startVoice('auto'));
  await p.waitForFunction(() => window.__wos.voice === 'listen', null, { timeout: 8000 });
  await p.waitForFunction(() => !!(window.__wos.V.native || window.__wos.V.rec), null, { timeout: 8000 }).catch(() => {});
  await sleep(700);
}
// What the take looks like right now: the shell's state, the page recorder's, the phone recorder's.
const take = p => p.evaluate(() => {
  const V = window.__wos.V, dev = window.__dev;
  return { voice: V.state, rec: V.rec?.state || null, native: !!V.native, phonePaused: dev ? !!dev.take?.paused : null,
    pauses: dev ? dev.calls.filter(c => c.startsWith('recPause')) : [], files: (V.files || []).map(f => f.name),
    pauseLabel: document.querySelector('#arcPause small')?.textContent || '',
    timerMs: Math.round((V.acc || 0) + (V.state === 'listen' ? performance.now() - V.t0 : 0)) }; // the recording bar's timer
});
const recording = t => t.voice === 'listen' && !t.pauses.length && (t.native ? t.phonePaused === false : t.rec === 'recording');
const menuItems = p => p.$$eval('.wos-context-menu [role=menuitem]', b => b.map(x => x.textContent.trim()));

// owner-correction: humanitylabs-org/wizard-ux#2785 · 2026-12-10 · "when I enter the attachment menu when this is recording, apparently the voice recording pauses in the background. So I'm speaking over it and it's not capturing what I'm saying."
(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  fs.mkdirSync(SHOTS, { recursive: true });
  try {
    /* ---- phone: Attach → Photo or video → 10+ s in the picker → an image chosen ---- */
    {
      const { ctx, p, errs } = await boot(b, { native: true });
      await open(p);
      await record(p);
      await p.click('#arcAttach');
      await p.waitForSelector('.wos-context-menu', { timeout: 5000 });
      const items = await menuItems(p);
      const inMenu = await take(p);
      await p.screenshot({ path: path.join(SHOTS, 'phone-attach-menu.png') });
      const t0 = await p.evaluate(() => performance.now());
      const [chooser] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('.wos-context-menu [role=menuitem]:has-text("Photo or video")')]);
      await sleep(HOLD_MS); // speaking while the photo picker is in front
      const inPicker = await take(p);
      await chooser.setFiles({ name: 'screenshot.png', mimeType: 'image/png', buffer: PNG });
      await p.waitForFunction(() => (window.__wos.V.files || []).length > 0, null, { timeout: 5000 }).catch(() => {});
      await sleep(600);
      const back = await take(p);
      const held = await p.evaluate(t0 => performance.now() - t0, t0);
      await p.screenshot({ path: path.join(SHOTS, 'phone-after-pick.png') });
      assertOk(items.includes('Photo or video') && recording(inMenu), 'phone: still recording with the Attach menu open', JSON.stringify({ items, inMenu }));
      assertOk(held >= 10000 && recording(inPicker) && inPicker.timerMs >= held, `phone: still recording after ${Math.round(held / 1000)} s in the photo picker`, JSON.stringify({ inPicker }));
      assertOk(recording(back) && back.files.includes('screenshot.png') && back.pauseLabel === 'Pause', 'phone: back from the picker the image joined the same take, still recording', JSON.stringify({ back, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
    /* ---- phone: menu dismissed without a choice; picker opened and cancelled ---- */
    {
      const { ctx, p, errs } = await boot(b, { native: true });
      await open(p);
      await record(p);
      await p.click('#arcAttach');
      await p.waitForSelector('.wos-context-menu', { timeout: 5000 });
      await p.mouse.click(206, 120); // a tap outside closes the menu
      await p.waitForSelector('.wos-context-menu', { state: 'detached', timeout: 5000 }).catch(() => {});
      await sleep(400);
      const dismissed = await take(p);
      assertOk(recording(dismissed), 'phone: Attach menu dismissed without a choice, still recording', JSON.stringify({ dismissed }));
      await p.click('#arcAttach');
      await p.waitForSelector('.wos-context-menu', { timeout: 5000 });
      await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('.wos-context-menu [role=menuitem]:has-text("File")')]);
      await sleep(1500);
      await p.evaluate(() => document.querySelector('input[data-voice-files]').dispatchEvent(new Event('cancel'))); // the picker's Back
      await sleep(400);
      const cancelled = await take(p);
      assertOk(recording(cancelled) && !cancelled.files.length, 'phone: picker cancelled, still recording, nothing attached', JSON.stringify({ cancelled, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
    /* ---- browser: Attach opens the file dialog; the page recorder keeps recording ---- */
    {
      const { ctx, p, errs } = await boot(b);
      await open(p);
      await record(p);
      const [chooser] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('#arcAttach')]);
      await sleep(2000);
      const inDialog = await take(p);
      await chooser.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
      await p.waitForFunction(() => (window.__wos.V.files || []).length > 0, null, { timeout: 5000 }).catch(() => {});
      await sleep(400);
      const back = await take(p);
      assertOk(recording(inDialog) && recording(back) && back.files.includes('photo.png'), 'browser: still recording through the file dialog, file joined the take', JSON.stringify({ inDialog, back, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
  } finally { await b.close(); }
  console.log(`${pass} passed, ${fail} failed · shots in ${SHOTS}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
