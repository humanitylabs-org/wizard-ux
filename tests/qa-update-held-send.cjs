'use strict';
// wizard-ux issue 3393 in a real browser: a message WizardOS's update holds (a voice take sent into a new chat on a Mac
// Wizard) said "Sending · New chat" in Chats, "awaiting receipt" in Settings and "not sent" beside it. It must say that
// it waits for the update, in the pill, the list, the thread and Settings, then send by itself once. Real shells, real
// outbox and the real Updating panel (core/os-update-flow.js), from a stood-in App Manager status; synthetic box.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-update-held-send.cjs        (QA_EXPECT=broken on main)
//   QA_CASES=phone-take,phone-reply,phone-two,phone-delete,phone-box-away,desktop-take…  QA_WEB=<web folder>  QA_OUT=<dir>
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://update-held-3393.test', prefix = '/wizard-os-home/';
const broken = process.env.QA_EXPECT === 'broken', out = process.env.QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'update-held-'));
fs.mkdirSync(out, { recursive: true });
const ALL = ['phone', 'desktop', 'narrow'].flatMap(s => ['take', 'typed', 'reply', 'two', 'delete', 'box-away'].map(k => `${s}-${k}`));
const CASES = (process.env.QA_CASES || ALL.join(',')).split(',');
const LINE = 'Waiting while WizardOS updates · sends when it’s done';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const flat = s => String(s || '').replace(/\s+/g, ' ').trim();
const row = { id: 'qa-thread', title: 'Flight options', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, messageCount: 2, preview: 'Two flights on Friday.', preview_role: 'assistant' };
const STATUS = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.242', latest: '0.3.243', stable: '0.3.240', update_available: true, checked: true, installing: false, interrupted: false, failed: false,
  by_host: true, host_pending: null, host_headsup: null, receipt: 'pinned', host_update: null, impact: { impact: 'service', interrupts: 'os', reload: false }, waiting_for: [], when_idle: null };
const host = (phase, result = null) => ({ id: 'u1', phase, target: '0.3.243', result, reason: null, at: Math.floor(Date.now() / 1000) });

async function run(browser, name) {
  const phone = name.startsWith('phone'), kind = name.replace(/^(phone|desktop|narrow)-/, ''), e = { name, errors: [], runs: [], stt: 0 };
  let status = { ...STATUS, host_update: kind === 'box-away' ? null : host('updating') }, away = kind === 'box-away';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : name.startsWith('narrow') ? { width: 900, height: 800 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(shell => { if (window === top) for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v); }, phone ? 'phone' : 'desktop');
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, post = q.method() === 'POST';
      if (u.origin !== origin) return r.abort();
      if (p === prefix + 'store-install/_updates') return r.fulfill({ json: status });
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, capabilities: { voice: true, files: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} } });
      if (p === '/wizard/health') return away ? r.abort('connectionrefused') : r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/voice/status') return r.fulfill({ json: { ready: true, provider: 'local', name: 'Transcriber', model: 'whisper' } });
      if (post && p === '/wizard/voice/transcribe') { e.stt++; return away ? r.abort('connectionrefused') : r.fulfill({ json: { text: 'Plan the weekend in Lisbon', ms: 5, model: 'whisper' } }); }
      if (post && p === '/wizard/files/upload') return away ? r.abort('connectionrefused') : r.fulfill({ json: { file: { id: 'wf_take', filename: 'wizard-voice.aac', mime: 'audio/aac', bytes: 9000 } } });
      if (post && p === '/wizard/hermes/v1/runs') { if (away) return r.abort('connectionrefused'); e.runs.push(q.headers()['idempotency-key'] || ''); return r.fulfill({ status: 202, json: { run_id: 'wizardq_' + e.runs.length, status: 'running' } }); }
      if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.has('channel') ? [] : [row], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) return m[1] !== row.id ? r.fulfill({ status: 404, json: { error: 'missing' } }) : r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'What flights are there on Friday?', timestamp: now / 1000 - 900 }, { role: 'assistant', content: row.preview, timestamp: now / 1000 - 600 }] } : { session: row } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', x => e.errors.push(x.message));
    await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
    await page.waitForFunction(() => (window.__wos?.chats || window.__wux) && window.WosOutbox && window.WosUpdates?.state && !window.WosWelcome?.active, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const vis = sel => page.locator(sel).filter({ visible: true }).first();
    if (!away) { // the real panel, minimized as the owner does to keep using Wizard
      await page.waitForFunction(() => window.WosUpdateFlow.paused, null, { timeout: 15000 });
      await vis('#wosUpdating .osu-min').click();
    }
    const send = o => page.evaluate(async o => (await WosOutbox.enqueue({ model: 'qa-model', provider: 'qa', source: 'orb', ...o,
      ...(o.take ? { audio: new Blob([new Uint8Array(9000)], { type: 'audio/aac' }) } : {}) })).id, o);
    const list = async () => { await page.evaluate(ph => ph ? __wos.openSheet('inbox') : __wux.openChatsList(), phone); await nap(900); };
    const pill = async () => page.evaluate(() => { const n = [...document.querySelectorAll('.ch-pill')].find(x => x.getClientRects().length); return n ? { text: n.innerText.replace(/\s+/g, ' ').trim(), dots: !!n.querySelector('.dots'), clock: !!n.querySelector('.ob-clock'), buttons: [...n.querySelectorAll('button')].map(b => b.textContent), cut: n.querySelector('.pl > span')?.scrollWidth > n.querySelector('.pl > span')?.clientWidth + 1 } : null; });
    const shot = n => page.screenshot({ path: path.join(out, `${name}-${n}${broken ? '-before' : ''}.png`) });
    const reply = { kind: 'reply', sessionId: row.id, text: 'Book the early one' };
    await list();
    e.id = await send(kind === 'reply' ? reply : kind === 'typed' ? { kind: 'new', text: 'Plan the weekend in Lisbon' } : { kind: 'new', take: true, dump: true });
    if (kind === 'two') await send(reply);
    if (kind === 'box-away') await page.waitForFunction(id => WosOutbox.get(id).state === 'waiting', e.id, { timeout: 60000 });
    await nap(1500); e.pill = await pill(); await shot('list');
    e.list = flat(await vis('.ch-list').innerText());
    if (kind === 'box-away') {
      assert.match(e.pill.text, /retrying|Reconnecting/); assert.ok(e.pill.dots); assert.ok(e.pill.buttons.includes('Retry now'));
      assert.doesNotMatch(e.pill.text, /updates/); assert.deepEqual(e.errors, []); e.pass = true; return e;
    }
    // Sent lists it too, as waiting and never as Working (a take the box still routes has no row yet, only the pill).
    await vis('[data-chpill="sent"]').click(); await nap(700); e.sent = flat(await vis('.ch-list').innerText()); await shot('sent');
    if (!broken) { assert.doesNotMatch(e.sent, /Sending|Working|Sent ?\d/); if (['reply', 'typed'].includes(kind)) assert.match(e.sent, kind === 'reply' ? /Flight options/ : /Plan the weekend/); }
    const sid = await page.evaluate(id => WosOutbox.get(id).sessionId, e.id);
    if (kind !== 'delete') { await page.evaluate(({ phone, sid }) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), { phone, sid }); await nap(1500);
      e.thread = flat(await vis('.ch-thread, .ch-msgs').innerText()); await shot('thread'); }
    await page.evaluate(ph => (ph ? __wos : __wux).openSettings('unsent'), phone); await nap(1200);
    e.row = flat(await vis(`[data-ubid="${e.id}"]`).innerText()); await shot('unsent');
    if (phone) { await page.evaluate(() => __wos.openSettings()); await nap(900); await shot('settings'); }
    e.attention = await page.evaluate(() => [...document.querySelectorAll('[data-st-attention="unsent"]')].filter(n => n.getClientRects().length).map(n => n.firstChild.textContent.trim()));
    if (broken) { assert.match(e.pill?.text || e.thread, /Sending/); assert.match(e.row, /awaiting receipt/); e.pass = true; return e; }
    assert.equal(e.pill.text, kind === 'two' ? '2 messages · sends when it’s done' : LINE);
    assert.ok(e.pill.clock && !e.pill.dots && !e.pill.cut, 'the clock, no dots, whole words'); assert.deepEqual(e.pill.buttons, []);
    assert.doesNotMatch(e.list, /Sending|Working/);
    assert.ok(e.row.includes(LINE), e.row); assert.doesNotMatch(e.row, /awaiting receipt|Retry/);
    assert.equal(e.runs.length + e.stt, 0, 'nothing leaves the device while WizardOS updates');
    if (kind === 'delete') {
      await list();
      e.flash = await page.evaluate(async id => { const seen = []; const look = () => { for (const n of document.querySelectorAll('.ch-pill')) if (n.getClientRects().length) seen.push(n.innerText.trim()); };
        const t = setInterval(look, 40); await WosOutbox.remove(id); await new Promise(r => setTimeout(r, 2200)); clearInterval(t); look(); return [...new Set(seen)]; }, e.id);
      assert.ok(!e.flash.some(t => /Sent/.test(t)), `no Sent flash: ${e.flash}`); assert.equal(await pill(), null);
      assert.deepEqual(e.errors, []); e.pass = true; return e;
    }
    assert.ok(e.thread.includes(LINE), e.thread); assert.doesNotMatch(e.thread, /Sending|Working/);
    assert.ok(e.attention.length && e.attention.every(t => /waiting to send$/.test(t)), JSON.stringify(e.attention));
    // The update ends: the held messages go by themselves, once each.
    status = { ...STATUS, installed: '0.3.243', update_available: false, host_update: host('done', 'ok') };
    await page.evaluate(() => WosUpdates.load(true)); const n = kind === 'two' ? 2 : 1;
    for (let i = 0; i < 80 && e.runs.length < n; i++) await nap(250);
    await nap(1500); await page.evaluate(() => dispatchEvent(new CustomEvent('wos:sending-paused', { detail: { paused: false } }))); await nap(800);
    assert.equal(e.runs.length, n, 'sent once the update is over'); assert.equal(new Set(e.runs).size, n);
    assert.deepEqual(e.errors, []); e.pass = true;
  } catch (x) { e.failure = String(x.stack || x).slice(0, 900); } finally { await context.close(); }
  return e;
}
(async () => {
  const browser = await chromium.launch(), all = [];
  try { for (const c of CASES) { const e = await run(browser, c); all.push(e); console.log(`${e.pass ? 'PASS' : 'FAIL'} ${JSON.stringify(e)}`); } } finally { await browser.close(); }
  console.log(`${all.filter(e => e.pass).length}/${all.length} pass · ${out}`);
  if (all.some(e => !e.pass)) process.exitCode = 1;
})();
