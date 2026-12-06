/* The in-shell orb borrows a Recorder meeting that records in another Wizard window (wizard-ux#2498).
 * On the phone every app opens in its own Android window (wizard-os#650), so Recorder's meeting runs in the native
 * meeting service for Recorder's window while Chats is a different page that never started it. The orb there used to
 * call the ordinary native recorder, which refuses a live meeting ("A meeting is recording. Pause or stop it first."),
 * or, when the page loaded during the meeting, refuse with "This recorder cannot hand off its microphone."
 * Real shell, a synthetic model of the native ABI (DeviceBridge handoff v1 + the meeting service's status), synthetic
 * STT/API. Run from the repo root: QA_PLAYWRIGHT=<playwright> node qa/scripts/qa-orb-meeting-elsewhere.cjs
 * Exit 0 = every check passed; a receipt is written to $WIZARD_WORK_ROOT/qa-orb-meeting-elsewhere/receipt.json. */
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..', '..');
const fixture = fs.readFileSync(path.join(__dirname, 'qa-in-app-dictation.cjs'), 'utf8').split('async function cases(browser)')[0];
const { boot, contexts } = new Function('require', '__dirname', 'process', fixture + '\nreturn {boot,contexts};')(require('node:module').createRequire(path.join(__dirname, 'qa-in-app-dictation.cjs')), __dirname, process);
const { chromium } = require('../../tools/qa-playwright.cjs');
const out = require('../../tools/qa-paths.cjs').workPath('qa-orb-meeting-elsewhere', 'receipt.json');
const checks = []; let failed = 0;
function ok(v, name, extra) { checks.push({ pass: !!v, name, extra }); if (!v) failed++; console.log(v ? 'PASS' : 'FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); }

// The native side as the phone has it: a meeting recording for another window, MicOwner refusing an ordinary start.
function otherWindowMeeting() {
  if (window !== window.top) return;
  const MEETING = 'A meeting is recording. Pause or stop it first.';
  const N = window.__qaMeeting = { meetingId: 'recorder-other-window', recording: true, paused: false, borrow: null, calls: [], why: '' };
  window.wizardNative = { meetings: { status: async () => ({ recording: N.recording, paused: N.paused, meetingId: N.recording ? N.meetingId : null, mediaMs: 60000 }),
    start: async () => { throw Object.assign(Error('busy_other_meeting'), { code: 'busy' }); }, stop: async () => ({}), pause: async () => ({}), resume: async () => ({}), pcm: async () => ({}),
    onPcm: () => () => {}, onLevel: () => () => {}, onState: () => () => {} } };
  const install = () => {
    const d = window.WizardOSDevice; if (!d || d.__qaMeeting) return; d.__qaMeeting = true;
    const plainStart = d.recStart.bind(d), plainStop = d.recStop.bind(d), plainCancel = d.recCancel.bind(d);
    const giveBack = (outcome) => { const b = N.borrow; if (!b || !b.open) return; b.open = false; b.outcome = outcome; if (b.pausedByHandoff && N.recording) N.paused = false; N.calls.push('resume:' + outcome); };
    d.recHandoffVersion = () => 1;
    d.recHandoffBegin = (id, meetingId) => { N.calls.push('begin'); if (!N.recording || meetingId !== N.meetingId || (N.borrow && N.borrow.open)) return 'null';
      N.borrow = { id, meetingId, open: true, pausedByHandoff: !N.paused, atMediaMs: 60000, pausedAt: Date.now() }; N.paused = true;
      return JSON.stringify({ ...N.borrow, status: 'paused' }); };
    d.recHandoffEnd = id => { N.calls.push('end'); if (!N.borrow || N.borrow.id !== id) return 'null'; giveBack('cancelled');
      return JSON.stringify({ ...N.borrow, status: N.recording ? (N.paused ? 'paused' : 'recording') : 'stopped' }); };
    d.recHandoffEvents = () => JSON.stringify(N.borrow ? { [N.borrow.id]: JSON.stringify({ ...N.borrow, voiceTakeId: N.borrow.take }) } : {});
    d.recStart = kind => { N.calls.push('start:' + kind); if (N.recording) { N.why = MEETING; return ''; } N.why = ''; return plainStart(kind); };
    d.recStartBorrowed = (kind, id) => { N.calls.push('borrowed:' + kind); if (!N.borrow || N.borrow.id !== id || !N.borrow.open) { N.why = MEETING; return ''; } N.why = ''; const t = plainStart(kind); N.borrow.take = t; return t; };
    d.recStartWhy = () => N.why;
    // The take's file reaching custody returns the meeting's microphone (MicLoan.release), as on the phone.
    d.recStop = id => { const r = plainStop(id); giveBack('captured'); return r; };
    d.recCancel = id => { plainCancel(id); giveBack('cancelled'); };
  };
  install(); Object.defineProperty(window, '__qaInstallMeeting', { value: install });
  // The phone app never opens the page microphone (ux#2106): count any attempt.
  window.__qaPageMic = 0; const gum = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
  if (gum) navigator.mediaDevices.getUserMedia = c => { window.__qaPageMic++; return gum(c); };
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const when of ['meeting started after this page opened', 'page opened while the meeting records']) {
      const f = await boot(browser, true), p = f.p;
      if (when.startsWith('page opened')) {
        await f.context.addInitScript(otherWindowMeeting);
        await p.reload(); await p.waitForFunction(() => window.__wos?.live?.ok); await p.waitForTimeout(800);
      } else { await p.evaluate(otherWindowMeeting); }
      await p.evaluate(() => window.__qaInstallMeeting());
      const events = [];
      await f.context.route('**/mizel-live/orb-events**', async r => { if (r.request().method() === 'PUT') { const ev = r.request().postDataJSON(), i = events.findIndex(e => e.id === ev.id); if (i >= 0) events[i] = ev; else events.push(ev); return r.fulfill({ json: { event: ev } }); }
        return r.fulfill({ json: { events: events.filter(e => e.meetingId === new URL(r.request().url()).searchParams.get('meetingId')) } }); });
      await p.evaluate(async () => { await WosModels.load(); __wos.openWizardThread?.('qa-0'); document.querySelector('#toast').textContent = ''; });
      await p.waitForTimeout(300);
      const before = f.writes.filter(w => /\/v1\/runs$/.test(w.path)).length;
      const t0 = Date.now();
      await p.evaluate(() => __wos.startVoice('auto'));
      await p.waitForFunction(() => __wos.voice === 'listen' && !!__wos.V.native, null, { timeout: 4000 }).catch(() => {});
      const st = await p.evaluate(() => ({ voice: __wos.voice, take: __wos.V.native, loan: __wos.V.meetingLoan?.id || null, toast: document.querySelector('#toast')?.textContent || '', m: { ...window.__qaMeeting, calls: window.__qaMeeting.calls.slice() } }));
      ok(st.voice === 'listen' && st.take && !/meeting is recording|cannot hand off|held by another app|recording/i.test(st.toast), when + ': the orb records instead of refusing', { voice: st.voice, toast: st.toast, calls: st.m.calls, ms: Date.now() - t0 });
      ok(st.m.paused === true && st.m.borrow?.open && st.m.calls.includes('begin') && !st.m.calls.some(c => c.startsWith('start:')), when + ': the meeting paused and lent its mic (no ordinary start)', st.m.calls);
      await p.waitForTimeout(600);
      await p.evaluate(() => __wos.finishVoice());
      const sent = await (async () => { for (let i = 0; i < 60; i++) { if (f.writes.filter(w => /\/v1\/runs$/.test(w.path)).length > before) return true; await p.waitForTimeout(250); } return false; })();
      await p.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 8000 }).catch(() => {});
      const end = await p.evaluate(() => ({ voice: __wos.voice, m: { ...window.__qaMeeting, calls: window.__qaMeeting.calls.slice() }, journal: Object.values(WosOrbHandoff.read()) }));
      ok(sent, when + ': the take is sent', f.writes.filter(w => /\/v1\/runs$/.test(w.path)).length - before);
      ok(end.m.paused === false && end.m.borrow && !end.m.borrow.open, when + ': the meeting has its mic back and records again', { paused: end.m.paused, borrow: end.m.borrow, calls: end.m.calls });
      const row = end.journal.find(r => r.id === st.loan);
      ok(row && row.meetingId === 'recorder-other-window' && row.voiceTakeId === st.take, when + ': the meeting transcript journal notes the interruption', row);
      // A second take works too (the loan was returned, not left open).
      await p.evaluate(() => __wos.startVoice('auto'));
      await p.waitForFunction(() => __wos.voice === 'listen' && !!__wos.V.native, null, { timeout: 4000 }).catch(() => {});
      const again = await p.evaluate(() => ({ voice: __wos.voice, paused: window.__qaMeeting.paused }));
      await p.evaluate(() => __wos.cancelVoice(true)); await p.waitForTimeout(500);
      const cancelled = await p.evaluate(() => ({ voice: __wos.voice, paused: window.__qaMeeting.paused, open: window.__qaMeeting.borrow?.open }));
      ok(again.voice === 'listen' && again.paused && cancelled.voice === 'idle' && cancelled.paused === false && !cancelled.open, when + ': a second take borrows again and cancel hands it back', { again, cancelled });
      await f.context.close();
    }
    // The composer mic in a thread (the main shell): the same loan, pinned to the thread.
    {
      const f = await boot(browser, true), p = f.p;
      await p.evaluate(otherWindowMeeting); await p.evaluate(() => window.__qaInstallMeeting());
      await p.evaluate(async () => { await WosModels.load(); __wos.openWizardThread('qa-0'); });
      const mic = p.locator('[data-chmic]').first(); await mic.waitFor(); await mic.click();
      await p.waitForFunction(() => __wos.voice === 'listen' && !!__wos.V.native, null, { timeout: 4000 }).catch(() => {});
      const st = await p.evaluate(() => ({ voice: __wos.voice, reply: __wos.V.replyTo?.sid, paused: window.__qaMeeting.paused, calls: window.__qaMeeting.calls.slice(), toast: document.querySelector('#toast')?.textContent || '' }));
      ok(st.voice === 'listen' && st.reply === 'qa-0' && st.paused && !st.calls.some(c => c.startsWith('start:')), 'composer mic in a thread: borrows the meeting, pinned to the thread', st);
      await p.evaluate(() => __wos.cancelVoice(true)); await p.waitForTimeout(500);
      ok(await p.evaluate(() => window.__qaMeeting.paused === false), 'composer mic: cancel gives the meeting its mic back');
      await f.context.close();
    }
    // An app's own window (on the phone: its home-screen icon or an app link): its agent orb and its dictation orb.
    for (const kind of ['agent orb', 'dictation orb']) {
      const f = await boot(browser, true), home = f.p.url().split('?')[0];
      await f.context.addInitScript(otherWindowMeeting);
      const p = await f.context.newPage(); // a page of its own, as the app's own Android window is
      p.on('pageerror', e => f.errors.push(String(e)));
      await p.goto(home + '?app-session=qa-iching', { waitUntil: 'commit' });
      await p.locator('.wapp-orb').waitFor({ timeout: 8000 });
      await p.evaluate(() => window.__qaInstallMeeting());
      const frame = p.frameLocator('iframe').first();
      if (kind === 'dictation orb') { await frame.locator('#a').click(); await p.waitForFunction(() => document.querySelector('.wapp-orb')?.classList.contains('dictation'), null, { timeout: 4000 }).catch(() => {}); }
      await p.locator('.wapp-orb').click();
      await p.waitForFunction(() => window.__qaMeeting.paused === true && document.querySelector('.wapp-orb')?.dataset.state === 'listen', null, { timeout: 6000 }).catch(() => {});
      const st = await p.evaluate(() => ({ state: document.querySelector('.wapp-orb')?.dataset.state, paused: window.__qaMeeting.paused, calls: window.__qaMeeting.calls.slice(), toast: document.querySelector('#toast')?.textContent || '' }));
      st.pageMic = await p.evaluate(() => window.__qaPageMic);
      ok(st.state === 'listen' && st.paused && st.calls.includes('borrowed:audio') && st.pageMic === 0 && !/meeting is recording|held by|another window/i.test(st.toast), 'app window ' + kind + ': records natively on the meeting\'s loan (no page mic)', st);
      await p.waitForTimeout(700);
      await p.locator('.wapp-orb').click();
      await p.waitForFunction(() => window.__qaMeeting.paused === false && document.querySelector('.wapp-orb')?.dataset.state === 'idle', null, { timeout: 8000 }).catch(() => {});
      const end = await p.evaluate(() => ({ state: document.querySelector('.wapp-orb')?.dataset.state, paused: window.__qaMeeting.paused, calls: window.__qaMeeting.calls.slice() }));
      if (kind === 'agent orb') for (let i = 0; i < 40 && !f.writes.some(w => /\/v1\/runs$/.test(w.path)); i++) await p.waitForTimeout(250);
      const done = kind === 'dictation orb' ? await frame.locator('#a').inputValue() : f.writes.filter(w => /\/v1\/runs$/.test(w.path)).length;
      end.toast = await p.evaluate(() => document.querySelector('#toast')?.textContent || ''); end.writes = f.writes.map(w => w.path);
      end.released = await p.evaluate(() => window.__qaNativeStore().calls.filter(c => c[0] === 'done').length); // the phone's copy released once delivered
      ok(end.paused === false && end.state === 'idle' && end.released >= 1 && (kind === 'dictation orb' ? /spoken words/.test(done) : done >= 1), 'app window ' + kind + ': the words arrive and the meeting records again', { ...end, done });
      await f.context.close();
    }
    // No meeting: the orb starts as before, with no loan.
    const f = await boot(browser, true), p = f.p;
    await p.evaluate(otherWindowMeeting); await p.evaluate(() => { window.__qaInstallMeeting(); window.__qaMeeting.recording = false; });
    await p.evaluate(() => __wos.startVoice('auto'));
    await p.waitForFunction(() => __wos.voice === 'listen' && !!__wos.V.native, null, { timeout: 4000 }).catch(() => {});
    const plain = await p.evaluate(() => ({ voice: __wos.voice, loan: !!__wos.V.meetingLoan, calls: window.__qaMeeting.calls.slice() }));
    ok(plain.voice === 'listen' && !plain.loan && !plain.calls.includes('begin'), 'no meeting: the orb records normally, no loan', plain);
    await p.evaluate(() => __wos.cancelVoice(true));
    for (const c of contexts) ok(c.errors.length === 0, 'no page errors', c.errors);
  } finally { await browser.close(); }
  fs.writeFileSync(out, JSON.stringify({ issue: 'humanitylabs-org/wizard-ux#2498', fixture: 'synthetic native ABI v1 + meeting status; all requests intercepted', passed: checks.length - failed, failed, checks }, null, 2));
  console.log(`\n${checks.length - failed}/${checks.length} passed · ${out}`); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
