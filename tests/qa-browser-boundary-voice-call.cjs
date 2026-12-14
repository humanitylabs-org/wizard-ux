// Browser QA for a live voice call from a sandboxed app (humanitylabs-org/wizard-thai#4, switch wizard/voice-call).
// Real Chromium with a fake microphone: a shell page with the boundary on and the real core/browser-boundary.js,
// core/app-services.js and core/voice-call.js; an app window whose page loads the real core/app-client.js and calls
// WizardApp.voice.call({offerUrl}) from a tap. The app's own backend answers the offer by asking a second page, the
// stand-in voice model, for a real WebRTC answer, so the call really connects: the model hears the microphone, the
// app gets the model's data-channel events (also a tool call) and sends events back, barge-in clears the model's
// queued audio, and End on the shell's mic bar ends it. With the switch off nothing opens.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-browser-boundary-voice-call.cjs
//   QA_SHOT=<file.png>: the app window with the mic bar during the call (412 px wide).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOT = process.env.QA_SHOT || '';
const APP = `<!doctype html><html><head><meta charset="utf-8"><script src="/wizard-os-home/core/app-client.js"></script>
<style>body{margin:0;padding:18px;font:15px system-ui}button{font:inherit;padding:10px 16px}</style></head>
<body><button id="go">Talk</button><p id="out">Ready</p><script>
  window.events = []; window.states = [];
  document.getElementById('go').onclick = () => {
    window.started = WizardApp.voice.call({ offerUrl: 'api/call', session: { topic: 'food' }, label: 'Talk test',
      onEvent: ev => { events.push(ev); if (ev.type === 'response.function_call_arguments.done') call.then(c => c.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: ev.call_id, output: '{"ok":true}' } })); },
      onState: s => { states.push(s); document.getElementById('out').textContent = s.state; } })
      .then(c => { window.theCall = c; return { id: c.id }; }, e => ({ error: e.code || e.message }));
    window.call = window.started.then(() => window.theCall);
  };
</script></body></html>`;
const SHELL = on => `<!doctype html><html${on ? ' data-tweaks="wizard/voice-call"' : ''}><head><meta charset="utf-8">
<script>window.WizShellBoundary = Object.freeze({ on: true, header: 'X-Wizard-Shell-Token' });</script>
<link rel="stylesheet" href="/wizard-os-home/kit/shell-tokens.css"><link rel="stylesheet" href="/wizard-os-home/tweaks/wizard/voice-call/tweak.css">
<script src="/wizard-os-home/core/browser-boundary.js"></script>
<script>const APPS = [{ id: 'talk', kind: 'wizard', url: '/talk/', name: 'Talk' }];
  window.WizCore = { apps: () => ({ APPS }), workspaceNav: { setCount() {} } }; window.WizConfig = { stripAddress: s => s };</script>
<script src="/wizard-os-home/core/voice-call.js"></script>
<script src="/wizard-os-home/core/app-services-windows.js"></script><script src="/wizard-os-home/core/app-services-boundary.js"></script><script src="/wizard-os-home/core/app-services.js"></script>
<style>body{margin:0;min-height:100vh}iframe{width:100%;height:260px;border:0;display:block}</style></head>
<body><div id="desk"></div><script>
  const B = window.WizBrowserBoundary;
  window.openWin = (id, url, p) => {
    const w = document.createElement('div'); w.innerHTML = '<iframe class="appframe" ' + B.frameAttributes(url, id) + ' src="' + url + '"></iframe>';
    document.getElementById('desk').appendChild(w);
    WizAppServices.attach(w.querySelector('iframe'), { appId: id, path: p, isVisible: () => true });
  };
</script></body></html>`;
// The stand-in voice model: answers an offer, hears the microphone, sends events and records what it got.
const MODEL = `<!doctype html><html><body><script>
  window.got = []; window.answer = async sdp => {
    const pc = new RTCPeerConnection(); window.pc = pc;
    pc.ontrack = e => { window.heard = e.track.kind; };
    const ctx = new AudioContext(), dest = ctx.createMediaStreamDestination(), osc = ctx.createOscillator(); osc.connect(dest); osc.start();
    pc.addTrack(dest.stream.getAudioTracks()[0], dest.stream);
    pc.ondatachannel = e => { const dc = e.channel; window.dc = dc; dc.onmessage = m => got.push(JSON.parse(m.data)); };
    await pc.setRemoteDescription({ type: 'offer', sdp }); const a = await pc.createAnswer(); await pc.setLocalDescription(a);
    await new Promise(r => { if (pc.iceGatheringState === 'complete') r(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 3000); });
    return pc.localDescription.sdp;
  };
</script></body></html>`;
let model = null, offers = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), chunks = []; req.on('data', c => chunks.push(c));
  req.on('end', async () => {
    const html = b => { res.setHeader('content-type', 'text/html'); res.end(b); };
    if (u.pathname === '/') return html(SHELL(u.searchParams.get('on') === '1'));
    if (u.pathname === '/model') return html(MODEL);
    if (u.pathname === '/talk/') return html(APP);
    if (u.pathname === '/talk/api/call' && req.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString()); offers.push(body);
      const sdp = await model.evaluate(s => window.answer(s), body.sdp);
      res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ sdp }));
    }
    if (u.pathname.startsWith('/wizard-os-home/')) {
      const file = path.join(WEB, u.pathname.slice('/wizard-os-home/'.length));
      if (file.startsWith(WEB) && fs.existsSync(file)) { res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(file)); }
    }
    res.statusCode = 404; res.end('');
  });
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 412, height: 400 }, permissions: ['microphone'] });
  model = await context.newPage(); await model.goto(base + '/model');
  const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };
  const open = async on => {
    const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + '/?on=' + (on ? 1 : 0)); await page.evaluate(() => openWin('talk', '/talk/', '/talk/'));
    const frame = await (await page.waitForSelector('iframe.appframe')).contentFrame();
    await frame.waitForFunction(() => window.WizardApp && document.getElementById('go'));
    await page.waitForTimeout(400);
    return { page, frame, errors };
  };
  // Off: the app cannot open anything.
  let w = await open(false);
  ok(await w.frame.evaluate(() => WizardApp.voice.callable()) === false, 'switch off: voice.callable() is false');
  await w.frame.click('#go');
  ok((await w.frame.evaluate(() => window.started))?.error === 'unavailable', 'switch off: voice.call refuses with unavailable');
  ok(offers.length === 0 && await w.page.locator('.wz-voice-call').count() === 0, 'switch off: no offer, no mic bar');
  await w.page.close();
  // On: a page alone cannot start a call; a tap can.
  w = await open(true);
  ok(await w.frame.evaluate(() => WizardApp.voice.callable()) === true, 'switch on: voice.callable() is true');
  const noTap = await w.frame.evaluate(() => new Promise(r => setTimeout(() => WizardApp.voice.call({ offerUrl: 'api/call' }).then(() => r('opened'), e => r(String(e.message))), 5600)));
  ok(noTap === 'A voice call needs a tap in the app' && offers.length === 0, 'no tap: no call (' + noTap + ')');
  await w.frame.click('#go');
  const started = await w.frame.evaluate(() => window.started);
  ok(!!started?.id, 'a tap starts the call: ' + JSON.stringify(started));
  ok(offers.length === 1 && offers[0].sdp.startsWith('v=') && offers[0].session?.topic === 'food', 'the app\'s backend got {sdp, session} from Wizard');
  await w.frame.waitForFunction(() => states.some(s => s.state === 'live'), null, { timeout: 15000 }).catch(() => {});
  ok(await w.frame.evaluate(() => states.some(s => s.state === 'live')), 'the call connects (state live)');
  await model.waitForFunction(() => window.heard === 'audio' && window.dc?.readyState === 'open', null, { timeout: 10000 }).catch(() => {});
  ok(await model.evaluate(() => window.heard) === 'audio', 'the model hears the microphone');
  ok(await w.page.locator('.wz-voice-call').isVisible(), 'the shell shows the mic bar');
  ok(/Mic on · Talk test/.test(await w.page.locator('.wz-voice-call-text').textContent()), 'the mic bar names the app');
  await model.evaluate(() => { dc.send(JSON.stringify({ type: 'response.output_audio_transcript.done', transcript: 'สวัสดีครับ' })); dc.send(JSON.stringify({ type: 'response.function_call_arguments.done', name: 'new_word', call_id: 'c1', arguments: '{"word":"ข้าว"}' })); });
  await w.frame.waitForFunction(() => events.length >= 2, null, { timeout: 5000 }).catch(() => {});
  ok(await w.frame.evaluate(() => events.map(e => e.type).join(',')) === 'response.output_audio_transcript.done,response.function_call_arguments.done', 'the app gets the model\'s events, also its tool call');
  await model.waitForFunction(() => got.some(g => g.type === 'conversation.item.create'), null, { timeout: 5000 }).catch(() => {});
  ok(await model.evaluate(() => got.some(g => g.item?.call_id === 'c1')), 'the app\'s function result reaches the model (call.send)');
  await model.evaluate(() => dc.send(JSON.stringify({ type: 'input_audio_buffer.speech_started' })));
  await model.waitForFunction(() => got.some(g => g.type === 'output_audio_buffer.clear'), null, { timeout: 5000 }).catch(() => {});
  ok(await model.evaluate(() => got.some(g => g.type === 'output_audio_buffer.clear')), 'barge-in: talking over the model clears its queued audio');
  const playing = await w.page.evaluate(() => { const a = document.querySelector('audio[data-voice-call]'); return !!a && !a.paused && a.srcObject?.getAudioTracks().length > 0; });
  ok(playing, 'the shell plays the model\'s voice');
  if (SHOT) await w.page.screenshot({ path: SHOT });
  await w.page.click('.wz-voice-call-end');
  await w.frame.waitForFunction(() => states.some(s => s.state === 'ended'), null, { timeout: 5000 }).catch(() => {});
  ok(await w.frame.evaluate(() => states.at(-1)?.state === 'ended' && states.at(-1)?.reason === 'owner'), 'End on the mic bar ends the call and tells the app');
  ok(await w.page.locator('.wz-voice-call').count() === 0 && await w.page.locator('audio[data-voice-call]').count() === 0, 'the mic bar and the player are gone');
  ok(w.errors.length === 0, 'no page errors ' + w.errors.join(' | '));
  await browser.close(); server.close();
  if (fails.length) { console.log(fails.length + ' failed'); process.exit(1); }
  console.log('all passed');
})().catch(e => { console.error(e); process.exit(1); });
