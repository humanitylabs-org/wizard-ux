// Browser QA for wizard-ux#2429: a dictation take that finishes while the Agent Service restarts (Caddy answers 502 for
// a few seconds) waits the outage out and lands its words in the field, instead of going to Cancelled recordings.
// Real Chromium, the real web/core/config.js (WizConfig.transcribe, real fetch) and the real web/app-transcribe.js
// against a local stand-in for the box: GET /wizard/v1/bootstrap and POST /wizard/voice/transcribe, which answers 502
// while "the service is down". The field is a page textarea; Cancelled recordings and the toast are recorded stand-ins.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-dictation-service-restart.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const WORDS = 'See you at eight';
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script src="/wizard-os-home/core/config.js"></script>
<script src="/wizard-os-home/app-transcribe.js"></script></head><body><textarea id="box"></textarea><script>
  window.log = []; window.toasts = []; window.retained = 0;
  window.WosCancelled = { retainWeb: async () => { retained++; log.push('retained'); return true; } };
  const box = document.getElementById('box');
  const FIELDS = { insert: (seal, text) => { box.value += text; log.push('inserted'); return true; } };
  const V = { captureEpoch: 1, acc: 2400, field: null };
  const T = WizCore.appParts.transcribe({ V, FIELDS, OUTBOX: { TRANSCRIBE_TIMEOUT_MS: 195000, remove: async () => {} },
    recDone: id => log.push('done:' + id), setVoice: v => log.push('voice:' + v), showDictationCopy: () => log.push('copy'),
    toast: (i, t) => toasts.push(t), txHide() {} });
  window.take = async id => { box.value = ''; log = []; toasts = []; retained = 0; V.field = { release() {} };
    const t0 = performance.now(); await T.transcribeDictation([new Blob(['x'.repeat(33000)], { type: 'audio/aac' })], id);
    return { ms: Math.round(performance.now() - t0), value: box.value, log, toasts, retained }; };
</script></body></html>`;
let downUntil = 0, status = 502, hits = 0, drop = false;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end(PAGE); }
  if (u.pathname === '/wizard/v1/bootstrap') { res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ bootstrap: 1, capabilities: { voice: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} })); }
  if (u.pathname === '/wizard/voice/transcribe') {
    hits++; req.resume();
    return req.on('end', () => {
      if (Date.now() < downUntil && drop) return req.socket.destroy(); // the service is gone: no answer at all
      if (Date.now() < downUntil) { res.statusCode = status; return res.end(status === 502 ? '' : JSON.stringify({ error: 'bad audio' })); }
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ text: WORDS }));
    });
  }
  if (u.pathname.startsWith('/wizard-os-home/')) {
    const file = path.join(WEB, u.pathname.slice('/wizard-os-home/'.length));
    if (file.startsWith(WEB) && fs.existsSync(file)) { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(file)); }
  }
  res.statusCode = 404; res.end('');
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 300 } });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };
  await page.goto(base + '/');
  await page.evaluate(() => WizConfig.ready);
  // 1. The service restarts: down for 8 s when the take finishes, then back.
  downUntil = Date.now() + 8000; status = 502; hits = 0;
  const a = await page.evaluate(() => take('take-restart'));
  ok(a.value === WORDS && a.retained === 0 && !a.toasts.length && hits > 1,
    `a take during an 8 s restart lands its words once, not in Cancelled recordings: ${JSON.stringify({ ...a, hits })}`);
  // 2. Up all along: one request, no delay.
  downUntil = 0; hits = 0;
  const b = await page.evaluate(() => take('take-up'));
  ok(b.value === WORDS && hits === 1 && b.ms < 2000, `with the service up a take lands at once on one request: ${JSON.stringify({ ms: b.ms, hits })}`);
  // 3. Down longer than the retry budget: the audio is kept and the existing toast shows, within about 20 s.
  downUntil = Date.now() + 60000; status = 502; hits = 0;
  const c = await page.evaluate(() => take('take-long'));
  ok(c.value === '' && c.retained === 1 && /Cancelled recordings/.test(c.toasts[0] || '') && c.ms >= 15000 && c.ms < 30000,
    `a longer outage still keeps the audio in Cancelled recordings with the toast after the retry budget: ${JSON.stringify({ ...c, hits })}`);
  // 4. A real refusal (4xx) is not retried.
  downUntil = Date.now() + 60000; status = 400; hits = 0;
  const d = await page.evaluate(() => take('take-bad'));
  ok(d.retained === 1 && hits === 1 && d.ms < 2000, `a 400 is kept at once, never retried: ${JSON.stringify({ ms: d.ms, hits, retained: d.retained })}`);
  // 5. No answer at all for 5 s (the connection drops): also a blip, retried until it answers.
  downUntil = Date.now() + 5000; drop = true; hits = 0;
  const e = await page.evaluate(() => take('take-drop'));
  drop = false;
  ok(e.value === WORDS && e.retained === 0 && hits > 1, `a dropped connection during a restart is retried and the words land: ${JSON.stringify({ ...e, hits })}`);
  ok(!errors.length, 'no page errors ' + (errors.length ? JSON.stringify(errors) : ''));
  await browser.close(); server.close();
  if (process.env.QA_EXPECT === 'broken') {
    console.log(fails.length ? `EXPECTED: ${fails.length} checks fail on this build` : 'UNEXPECTED: every check passed');
    process.exit(fails.length ? 0 : 1);
  }
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
