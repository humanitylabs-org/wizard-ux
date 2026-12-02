'use strict';
// wizard-ux issue 2295 in a real browser: a photo staged in a chat composer (a thread's box or a channel's box) with
// no typed words keeps the mic beside Send, so the owner can record a voice note that goes out with the photo.
// Typed words still swap the mic for Send. Shells: desktop classic (1440x900) and phone (412x915), each in a thread
// and in a channel's box, for the main agent and for routed agents' threads (host profile, container, restricted:
// `<shell>-thread-<agent>`). Disposable synthetic transport (as tests/qa-thread-voice-reply.cjs): nothing reaches a box,
// a fake microphone records. QA_EXPECT=broken (with QA_WEB=<main>/web) checks the baseline still hides the mic.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://compose-mic.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'compose-mic-evidence');
const CASES = (process.env.QA_CASES || 'desktop-thread,desktop-channel,phone-thread,phone-channel,desktop-thread-host,desktop-thread-container,desktop-thread-restricted,phone-thread-host,phone-thread-container,phone-thread-restricted').split(',');
const BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ROWS = [
  { id: 'qa-t1', title: 'Tracker review', at: now - 20 * 6e4, preview: 'Here is the review.' },
  { id: 'qa-t2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => shape(s));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 } });
// Each routed agent's own thread (listed in the main Chats list, read with sessions?agent=<id>).
const ROUTED = { host: [shape({ id: 'qa-h1', title: 'Host venue', at: now - 30 * 6e4, preview: 'Here is the host plan.' })], container: [shape({ id: 'qa-k1', title: 'Box venue', at: now - 30 * 6e4, preview: 'Here is the box plan.' })], restricted: [shape({ id: 'qa-x1', title: 'Locked venue', at: now - 30 * 6e4, preview: 'Here is the locked plan.' })] };
const ALL = [...ROWS, ...Object.values(ROUTED).flat()];
function shape(s) { return ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview }); }
const SPACES = [{ id: 'apps', name: 'WizardOS Apps', agent: 'hermes', threads: ['qa-t1'], createdAt: iso(now - 9e8) }];
const report = { origin, web, expect: BROKEN ? 'broken' : 'fixed', cases: [] };
const shown = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; }, sel);
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const name of CASES) {
      const [shell, where, agent] = name.split('-'), phone = shell === 'phone', sid = agent ? ROUTED[agent][0].id : 'qa-t1';
      const entry = { name, errors: [], refused: [], uploads: 0, runs: [], seen: {} }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}), serviceWorkers: 'block', permissions: ['microphone'] });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone, chan, spaces }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          const mix = { 'wizard/desktop-chats': true, 'wizard/chat-channels': true };
          const sh = phone ? 'phone' : 'desktop';
          for (const [k, v] of Object.entries({ 'wos.shell': sh, 'wux.shell': sh, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.chats.view.v1': chan ? 'channels' : 'activity', 'wos.chats.spaces.v1': JSON.stringify(spaces),
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, chan: where === 'channel', spaces: SPACES });
        const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: SPACES };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes = (entry.writes || []).concat(method + ' ' + p + u.search);
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'POST' && p === '/wizard/files/upload') { const n = ++entry.uploads; const audio = /audio|webm|ogg/.test(q.headers()['content-type'] || '') || /voice/.test(q.headers()['x-filename'] || ''); return r.fulfill({ json: { file: { id: 'qa-up-' + n, filename: audio ? 'voice.webm' : 'photo.png', mime: audio ? 'audio/webm' : 'image/png', bytes: 10 } } }); }
            if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return r.fulfill({ json: { text: 'Here is the photo I meant', transcript: 'Here is the photo I meant' } });
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs.push(q.postData() || ''); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            // A send into a thread whose run is still going steers it (the synthetic runs never finish).
            if (method === 'POST' && /^\/wizard\/hermes\/v1\/runs\/[^/]+\/steer$/.test(p)) { entry.runs.push(q.postData() || ''); return r.fulfill({ json: { ok: true } }); }
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active, null, { timeout: 20000 });
        await nap(2000);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        // The owner's way in: the Chats tab on the phone, the Chats window on the desktop.
        if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
        else await page.evaluate(() => __wux.openChatsList?.());
        await nap(1500);
        // A channel's feed: the title's view switcher (Inbox ▾), then the channel's tile.
        if (where === 'channel') { await vis('[data-chswitch]').click(); await nap(600); await vis('[data-csview="#apps"]').click({ timeout: 10000 }); }
        else await vis(`[data-chopen="${sid}"]`).click({ timeout: 10000 });
        await nap(1200);
        const form = where === 'channel' ? '.ch-chan-compose' : '.ch-compose:not(.ch-chan-compose)';
        await vis(form + ' textarea').waitFor({ timeout: 10000 });
        const mic = form + ' .ch-mic', send = form + ' .ch-send';
        const state = async () => ({ mic: await shown(page, mic), send: await shown(page, send) });
        entry.seen.empty = await state();
        await page.screenshot({ path: path.join(out, name + '-empty.png') });
        // Stage a photo through the paper clip, as the owner does.
        const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), vis(form + ' [data-chattach]').click()]);
        await chooser.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
        await page.waitForFunction(s => document.querySelector(s + ' .ch-tray'), form, { timeout: 8000 }); await nap(900);
        entry.seen.photo = await state();
        await page.screenshot({ path: path.join(out, name + '-photo' + (BROKEN ? '-before' : '') + '.png') });
        await vis(form + ' textarea').fill('hello'); await vis(form + ' textarea').dispatchEvent('input'); await nap(300);
        entry.seen.words = await state();
        await vis(form + ' textarea').fill(''); await vis(form + ' textarea').dispatchEvent('input'); await nap(300);
        entry.seen.cleared = await state();
        if (BROKEN) { assert.equal(entry.seen.photo.mic, false, 'baseline: the mic is gone with a photo staged'); entry.pass = true; continue; }
        assert.deepEqual(entry.seen.empty, { mic: true, send: false }, 'empty box: mic only');
        assert.deepEqual(entry.seen.photo, { mic: true, send: true }, 'photo staged, no words: mic and Send both show');
        assert.deepEqual(entry.seen.words, { mic: false, send: true }, 'typed words: Send only');
        assert.deepEqual(entry.seen.cleared, { mic: true, send: true }, 'words cleared, photo still staged: mic and Send again');
        // Record a voice note with the photo staged: the one queued send carries the photo and the audio. Routed agents'
        // threads: the composer mic's take never leaves the recorder in this synthetic fixture, on main too and with no
        // photo staged (QA_ROUTED_VOICE=1 tries it anyway), so there the asks above plus Send carrying the photo are checked.
        if (!agent || process.env.QA_ROUTED_VOICE) {
        const runs0 = entry.runs.length;
        await page.evaluate(() => { window.__qaQueued = []; const o = window.WizOutbox || window.WosOutbox; });
        await vis(mic).click();
        await page.waitForFunction(s => document.querySelector(s + '.on'), mic, { timeout: 8000 });
        await nap(1800);
        await page.screenshot({ path: path.join(out, name + '-recording.png') });
        await vis(mic).click();
        for (let i = 0; i < 40 && entry.runs.length === runs0; i++) await nap(300);
        await nap(800);
        await page.screenshot({ path: path.join(out, name + '-sent.png') });
        const sent = entry.runs.slice(runs0).join('\n');
        entry.sent = sent.slice(0, 600);
        assert.ok(entry.runs.length > runs0, 'the voice note was sent');
        const ids = [...sent.matchAll(/"wizard_file_ids":\[([^\]]*)\]/g)].flatMap(m => JSON.parse('[' + m[1] + ']'));
        entry.voiceFiles = ids;
        assert.ok(ids.includes('qa-up-1') && ids.length === 2, 'the one send carries the photo (qa-up-1) and the recording');
        assert.equal(await page.evaluate(s => !!document.querySelector(s + ' .ch-tray'), form), false, 'the tray is empty after the send');
        }
        // Ask 2: a photo staged, Send tapped: the photo goes now, on its own (routed threads: the one staged above).
        await page.waitForFunction(s => !document.querySelector(s + '.on'), mic, { timeout: 15000 }); await nap(600);
        const runs1 = entry.runs.length, up1 = entry.uploads;
        if (!(agent && !process.env.QA_ROUTED_VOICE)) {
        const [chooser2] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), vis(form + ' [data-chattach]').click()]);
        await chooser2.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
        await page.waitForFunction(s => document.querySelector(s + ' .ch-tray'), form, { timeout: 8000 }); await nap(900);
        assert.deepEqual(await state(), { mic: true, send: true }, 'second photo staged: mic and Send');
        }
        await vis(send).click();
        for (let i = 0; i < 40 && entry.runs.length === runs1; i++) await nap(300);
        entry.photoOnly = entry.runs.slice(runs1).join('\n').slice(0, 300);
        assert.ok(entry.runs.length > runs1, 'Send sent the photo');
        if (agent) assert.ok(entry.writes.some(w => /^POST \/wizard\/hermes\/v1\/runs(\/[^/?]+\/steer)?\?agent=/.test(w) && w.endsWith('agent=' + agent)), 'the routed thread\'s send goes to its own agent');
        assert.match(entry.runs.slice(runs1).join('\n'), new RegExp('"qa-up-' + (agent && !process.env.QA_ROUTED_VOICE ? up1 : up1 + 1) + '"'), 'the photo is in that send');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, name + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: report.expect, cases: report.cases.map(c => ({ name: c.name, pass: !!c.pass, seen: c.seen, sent: c.sent, voiceFiles: c.voiceFiles, writes: process.env.QA_DUMP ? c.writes : undefined, photoOnly: c.photoOnly, errors: c.errors, refused: c.refused.filter(x => x.reason === 'unexpected-write'), failure: c.failure && String(c.failure).split('\n').slice(0, 2).join(' | ') })) }, null, 1));
  if (failed.length || report.cases.length !== CASES.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
