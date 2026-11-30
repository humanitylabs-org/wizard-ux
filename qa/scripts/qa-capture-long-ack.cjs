// Browser QA for wizard-ux#2111: a long phone take (90 min, ~1,078 chunks, ~169 MB) is acknowledged after the
// app verified the server copy. Real Chromium, the real core/app-capture.js, a real IndexedDB seeded the way a
// long Recorder take leaves it (one pending session row plus one blob row per 5 s chunk), and a slowed CPU so the
// phone-side delete is as slow as on Android WebView.
//  - ack() resolves (no "On-device audio storage timed out"), and fast.
//  - afterwards pending() no longer lists the take, so Recorder shows it saved.
//  - every chunk row of the take is gone (the phone's storage is freed), without another tap.
//  - a take whose session row is already gone but whose chunks were left behind (a cleanup cut short) is
//    swept on the next page load on its own.
//   QA_PLAYWRIGHT=<path to playwright> node qa/scripts/qa-capture-long-ack.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there.
//   QA_CHUNKS (default 1078), QA_CHUNK_KB (default 157), QA_CPU (CPU slowdown, default 8).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', '..', 'web');
const CHUNKS = +(process.env.QA_CHUNKS || 1078), KB = +(process.env.QA_CHUNK_KB || 157), CPU = +(process.env.QA_CPU || 8);
const EXPECT_BROKEN = process.env.QA_EXPECT === 'broken';
const PAGE = '<!doctype html><meta charset="utf-8"><title>capture</title><script src="/core/app-capture.js"></script><body>ok</body>';
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/' || url === '/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  const file = path.join(WEB, path.normalize(url).replace(/^\/+/, ''));
  if (!file.startsWith(WEB) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
const seed = ({ id, chunks, kb, session }) => new Promise((resolve, reject) => {
  const req = indexedDB.open('wizard-app-capture-v1', 1);
  req.onupgradeneeded = () => { req.result.createObjectStore('sessions', { keyPath: 'id' }); req.result.createObjectStore('chunks', { keyPath: ['id', 'seq'] }).createIndex('id', 'id'); };
  req.onerror = () => reject(req.error);
  req.onsuccess = async () => {
    const db = req.result, bytes = new Uint8Array(kb * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
    for (let start = 0; start < chunks; start += 100) await new Promise((ok, bad) => {
      const tx = db.transaction(['chunks'], 'readwrite');
      for (let seq = start; seq < Math.min(chunks, start + 100); seq++)
        tx.objectStore('chunks').put({ id, seq, blob: new Blob([bytes], { type: 'audio/wav' }), source: 'me', startMs: seq * 5000 });
      tx.oncomplete = ok; tx.onerror = () => bad(tx.error);
    });
    if (session) await new Promise((ok, bad) => {
      const tx = db.transaction(['sessions'], 'readwrite');
      tx.objectStore('sessions').put({ id, appId: 'mizel', kind: 'meeting', status: 'pending', startedAt: Date.now() - chunks * 5000, durationMs: chunks * 5000,
        seq: chunks, bytes: chunks * kb * 1024, pcm: true, mime: 'audio/wav', meta: { meetingId: 'mt_qa2111' }, tracks: { me: { seq: chunks, bytes: chunks * kb * 1024 } } });
      tx.oncomplete = ok; tx.onerror = () => bad(tx.error);
    });
    db.close(); resolve(true);
  };
});
const count = id => new Promise((resolve, reject) => {
  const req = indexedDB.open('wizard-app-capture-v1', 1);
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result, tx = db.transaction(['sessions', 'chunks'], 'readonly'); let chunks = 0, sessions = 0;
    tx.objectStore('chunks').index('id').count(id).onsuccess = e => { chunks = e.target.result; };
    tx.objectStore('sessions').count().onsuccess = e => { sessions = e.target.result; };
    tx.oncomplete = () => { db.close(); resolve({ chunks, sessions }); };
  };
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
  try {
    await page.goto(origin);
    await page.evaluate(seed, { id: 'qa-2111-long', chunks: CHUNKS, kb: KB, session: true });
    await page.reload(); await page.waitForFunction(() => !!window.WizAppCapture);
    const listed = await page.evaluate(async () => (await WizAppCapture.pending('mizel')).map(t => t.id));
    check('the seeded long take is pending before ack', listed.includes('qa-2111-long'), CHUNKS + ' chunks × ' + KB + ' KB');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    const ack = await page.evaluate(async () => {
      const t = performance.now();
      try { await WizAppCapture.ack('mizel', 'qa-2111-long'); return { ok: true, ms: Math.round(performance.now() - t) }; }
      catch (e) { return { ok: false, ms: Math.round(performance.now() - t), error: e.code + ': ' + e.message }; }
    });
    check('ack of a verified long take resolves', ack.ok, ack.ok ? ack.ms + ' ms at ' + CPU + '× CPU slowdown' : ack.error + ' after ' + ack.ms + ' ms');
    check('ack returns within 5 s', ack.ms < 5000, ack.ms + ' ms');
    const after = await page.evaluate(async () => (await WizAppCapture.pending('mizel')).map(t => t.id));
    check('the take is no longer pending (Recorder shows it saved)', !after.includes('qa-2111-long'));
    let left = await page.evaluate(count, 'qa-2111-long'), waited = 0;
    while (left.chunks && waited < 60000) { await page.waitForTimeout(500); waited += 500; left = await page.evaluate(count, 'qa-2111-long'); }
    check('every chunk of the take is deleted without another tap', left.chunks === 0, left.chunks + ' rows left after ' + waited + ' ms more');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    // A cleanup cut short (page killed mid-delete) leaves chunk rows without their session row.
    await page.evaluate(seed, { id: 'qa-2111-orphan', chunks: Math.min(CHUNKS, 300), kb: KB, session: false });
    await page.reload(); await page.waitForFunction(() => !!window.WizAppCapture);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    let orphan = await page.evaluate(count, 'qa-2111-orphan'); waited = 0;
    while (orphan.chunks && waited < 60000) { await page.waitForTimeout(500); waited += 500; orphan = await page.evaluate(count, 'qa-2111-orphan'); }
    check('chunks left behind by a cut-short cleanup are swept on the next load', orphan.chunks === 0, orphan.chunks + ' rows left after ' + waited + ' ms');
  } finally { await browser.close(); server.close(); }
  const failed = results.filter(r => !r.ok).length;
  if (EXPECT_BROKEN) { console.log(failed ? 'OK: broken as expected (' + failed + ' failing)' : 'UNEXPECTED: all checks passed on the baseline'); process.exit(failed ? 0 : 1); }
  console.log(failed ? failed + ' check(s) failed' : 'all ' + results.length + ' checks passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
