'use strict';
// Browser QA for humanitylabs-org/wizard-ux#3133 (switch wizard/offline-replies, off by default): reply by text or voice
// while offline, sent on reconnect. The real shell (phone 412x915 = Pixel 7, or desktop 1440x900 / 900x800), the real
// outbox and composer, against a synthetic box. "Offline" is Playwright's offline mode plus every /wizard/* request
// failing like a dropped link; the shell's own files keep loading, as the shell's service worker (web/sw.js) serves
// them from its cache with no connection.
//   1. Offline: 2 text replies (chat A, chat B) and 1 voice note (chat A, composer mic), then reload the page offline:
//      all 3 still queued, each shown "Waiting to send" with its clock; the Chats list says how many will send.
//   2. A queued text reply can be edited (back to the composer) or deleted before it sends.
//   3. Online: each posts exactly once, in the order written, one at a time, and the agent replies; the connection is
//      cut in the middle of the second send (the box took it, its answer was lost): still no duplicates.
// QA_SWITCH=off: the same steps with the switch off (main's wording, nothing new drawn), still no duplicates.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-offline-replies.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://offline-replies-3133.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'offline-replies-evidence');
const ON = (process.env.QA_SWITCH || 'on') !== 'off', SHELL = process.env.QA_SHELL || 'phone', SKIN = process.env.QA_SKIN || 'nebula';
const W = +(process.env.QA_W || (SHELL === 'phone' ? 412 : 1440)), HGT = +(process.env.QA_H || (SHELL === 'phone' ? 915 : 900));
const tag = `${SHELL}-${W}-${SKIN}-${ON ? 'on' : 'off'}`;
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const flat = s => String(s || '').replace(/\s+/g, ' ').trim();
const SESS = [{ id: 'qa-a', title: 'Garden plans', at: now - 36e5 }, { id: 'qa-b', title: 'Trip to Lisbon', at: now - 72e5 }];
const MSGS = Object.fromEntries(SESS.map(s => [s.id, [{ role: 'user', content: 'Synthetic ask for ' + s.title, timestamp: now / 1000 - 4000 }, { role: 'assistant', content: 'Synthetic answer for ' + s.title, timestamp: now / 1000 - 3990 }]]));
const rows = () => SESS.map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: MSGS[s.id].length, messageCount: MSGS[s.id].length, archived: false, preview: MSGS[s.id].at(-1).content }));
const BOOT = { bootstrap: 1, capabilities: { voice: true, files: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} };
const R = { tag, on: ON, errors: [], posts: [], keys: [], dropped: 0, stt: 0, overlap: 0, steps: {} };
let online = true, inFlight = 0, cutSecond = false;

async function main() {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = await browser.newContext({ viewport: { width: W, height: HGT }, ...(SHELL === 'phone' ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: 'block', permissions: ['microphone'] });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ on, shell, skin }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      const mix = on ? { 'wizard/offline-replies': true } : {};
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { on: ON, shell: SHELL, skin: SKIN });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p.startsWith(prefix) && ['GET', 'HEAD'].includes(method)) {
        if (p === prefix + 'installed-apps.json') return online ? r.fulfill({ json: { apps: [] } }) : r.abort('internetdisconnected');
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (!online) return r.abort('internetdisconnected');
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: BOOT });
      if (p === '/wizard/health') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/voice/status') return r.fulfill({ json: { ready: true, provider: 'local', name: 'Transcriber', model: 'whisper' } });
      if (method === 'POST' && p === '/wizard/voice/transcribe') { R.stt++; return r.fulfill({ json: { text: 'Voice words about the roses', ms: 5, model: 'whisper' } }); }
      if (method === 'POST' && p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'wf_take_' + R.stt, filename: 'wizard-voice.webm', mime: 'audio/webm', bytes: 9000 } } });
      if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; return r.fulfill({ json: { session: { id: b.id } } }); }
      if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
        const b = q.postDataJSON() || {}, key = q.headers()['idempotency-key'] || '';
        R.keys.push(key);
        if (inFlight) R.overlap++;
        inFlight++;
        try {
          // The box answers a repeated Idempotency-Key with the same run (it never posts twice).
          let post = R.posts.find(x => x.key && x.key === key);
          if (!post) {
            const input = typeof b.input === 'string' ? b.input : JSON.stringify(b.input);
            post = { key, session: b.session_id, input, run: 'run-' + (R.posts.length + 1), at: Date.now() };
            R.posts.push(post);
            const t = Date.now() / 1000;
            MSGS[b.session_id]?.push({ role: 'user', content: input, timestamp: t }, { role: 'assistant', content: 'Agent got: ' + flat(input).slice(0, 40), timestamp: t + 1 });
          }
          await nap(400);
          // Cut the connection halfway: the box took the second message, its answer never reaches the phone.
          if (cutSecond && R.posts.length === 2 && !R.dropped) { R.dropped++; online = false; await context.setOffline(true); return r.abort('connectionreset'); }
          return r.fulfill({ status: 202, json: { run_id: post.run, status: 'running' } });
        } finally { inFlight--; }
      }
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows(), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = rows().find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        return r.fulfill({ json: m[2] ? { messages: MSGS[s.id] } : { session: s } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => R.errors.push(e.message));
    const url = origin + prefix + (SHELL === 'phone' ? 'index.html?phone' : 'desktop.html');
    const ready = () => page.waitForFunction(() => (window.__wos || window.__wux) && window.WosOutbox && window.WizConfig && !window.WosWelcome?.active, null, { timeout: 30000 });
    await page.goto(url); await ready(); await nap(9000); // (online long enough to read the model list once)
    const openThread = id => page.evaluate(id => window.__wos ? __wos.openWizardThread(id) : __wux.openThread(id), id);
    const back = () => page.evaluate(() => window.__wos ? __wos.onBack?.() : __wux.openChatsList?.());
    const composer = () => page.locator('[data-chats] .ch-compose textarea').filter({ visible: true }).last();
    const vis = sel => page.locator(sel).filter({ visible: true });
    async function typeReply(id, text) {
      await openThread(id); await nap(1500);
      await composer().fill(text); await nap(200);
      await vis('[data-chats] .ch-compose .ch-send').last().click(); await nap(1200);
    }
    const queued = () => page.evaluate(() => WosOutbox.unsent().filter(it => ['new', 'reply'].includes(it.kind)).map(it => ({ id: it.id, sid: it.sessionId, state: it.state, text: it.text, voice: !!(it.audio || it.audioFile || it.audioType), at: it.createdAt })));
    // ---- 1. Offline: write 2 text replies and 1 voice note in two chats ----
    R.steps.models = await page.evaluate(() => ({ tweaks: document.documentElement.dataset.tweaks || '', kept: !!localStorage.getItem('wos.models.offline.v1'), n: window.WosModels?.options.length, ready: window.WosModels?.ready, err: window.WosModels?.error, rs: document.readyState }));
    online = false; await context.setOffline(true);
    await typeReply('qa-a', 'First offline reply for the garden');
    await typeReply('qa-b', 'Second offline reply about Lisbon');
    await openThread('qa-a'); await nap(1200);
    await vis('[data-chats] .ch-compose [data-chmic]').last().click(); await nap(2200);
    await vis('[data-chats] .ch-compose [data-chmic]').last().click(); await nap(2500);
    R.steps.written = await queued();
    await openThread('qa-a'); await nap(1500);
    await page.screenshot({ path: path.join(out, `${tag}-thread-offline.png`) });
    // ---- close and reopen the page offline ----
    await page.reload(); await ready(); await nap(3500);
    R.steps.reopened = await queued();
    await openThread('qa-a'); await nap(2500);
    const bubbles = async () => (await vis('[data-chats] .msg.u.pending').allInnerTexts()).map(flat);
    R.steps.bubblesA = await bubbles();
    R.steps.clockA = await vis('[data-chats] .msg.u.pending .pst .ob-clock').count();
    await page.screenshot({ path: path.join(out, `${tag}-thread-reopened.png`) });
    await back(); await nap(1500);
    if (SHELL === 'phone') { await page.evaluate(() => __wos.openSheet?.('inbox')); await nap(2000); }
    R.steps.pill = flat(await vis('.ch-pill[data-sendpill]').first().innerText().catch(() => ''));
    await page.screenshot({ path: path.join(out, `${tag}-list-offline.png`) });
    // ---- 2. Edit and delete a queued reply (switch on) ----
    if (ON) {
      await openThread('qa-b'); await nap(1500);
      R.steps.bubblesB = await bubbles();
      const b = vis('[data-chats] .msg.u.pending').first();
      R.steps.editBtn = await b.locator('[data-obqedit]').count(); R.steps.deleteBtn = await b.locator('[data-obqdelete]').count();
      R.steps.editRoute = await page.evaluate(() => { const it = WosOutbox.unsent().find(x => x.sessionId === 'qa-b'); let snap = null; try { snap = WosModels.snapshot('qa-b', null, it?.agent || ''); } catch (e) { snap = String(e); } return { model: it?.model, provider: it?.provider, agent: it?.agent, snap, n: WosModels.options.length, err: WosModels.error }; }).catch(e => String(e));
      await b.locator('[data-obqedit]').click(); await nap(400);
      R.steps.editToast = flat(await page.evaluate(() => [...document.querySelectorAll('#toast, .toast, [role="status"]')].filter(e => e.getClientRects().length).map(e => e.innerText).join(' | ')).catch(() => ''));
      await nap(1100);
      R.steps.afterEditDraft = await composer().inputValue().catch(() => '');
      R.steps.afterEdit = await queued();
      await composer().fill('Second offline reply about Lisbon, edited'); await nap(200);
      await vis('[data-chats] .ch-compose .ch-send').last().click(); await nap(1500);
      // a throwaway reply, then Delete it
      await composer().fill('Throwaway reply to delete'); await nap(200);
      await vis('[data-chats] .ch-compose .ch-send').last().click(); await nap(1500);
      const t = vis('[data-chats] .msg.u.pending').filter({ hasText: 'Throwaway reply to delete' }).first();
      await t.locator('[data-obqdelete]').click(); await nap(1500);
      R.steps.afterDelete = await queued();
      R.steps.bubblesB2 = await bubbles();
      await page.screenshot({ path: path.join(out, `${tag}-thread-b-edited.png`) });
      await back(); await nap(800);
    }
    // ---- 3. Online again, the connection cut halfway ----
    const before = await queued(), want = before.length; R.steps.beforeOnline = before;
    cutSecond = true; online = true; await context.setOffline(false);
    for (let i = 0; i < 120 && !R.dropped; i++) await nap(250);
    await nap(3000);
    online = true; await context.setOffline(false);
    for (let i = 0; i < 240; i++) { if ((await queued()).every(it => it.state === 'sent') && R.posts.length >= want) break; await nap(500); }
    await nap(2500);
    R.steps.final = await queued();
    await openThread('qa-a'); await nap(3000);
    R.steps.threadA = flat(await vis('[data-chats] .ch-thread, [data-chats] .ch-msgs').first().innerText().catch(() => ''));
    await page.screenshot({ path: path.join(out, `${tag}-thread-online.png`) });
    R.want = want;
    // ---- checks ----
    const w = R.steps.written, re = R.steps.reopened;
    // Switch off (main): a voice reply's Send needs the box's model list, so offline it isn't saved; the texts are.
    const n = ON ? 3 : 2;
    assert.equal(w.length, n, 'replies saved: ' + JSON.stringify(w));
    assert.deepEqual(w.map(x => x.sid), ['qa-a', 'qa-b', 'qa-a'].slice(0, n));
    if (ON) assert.ok(w[2].voice, 'the third is a voice note');
    assert.equal(re.length, n, 'all still queued after reopening offline');
    assert.ok(re.every(x => x.state !== 'sent'));
    if (ON) {
      assert.equal(R.steps.bubblesA.length, 2, 'chat A shows its two queued replies: ' + JSON.stringify(R.steps.bubblesA));
      assert.ok(R.steps.bubblesA.every(t => /Waiting to send/.test(t)), JSON.stringify(R.steps.bubblesA));
      assert.equal(R.steps.clockA, 2, 'each with its clock');
      assert.match(R.steps.pill, /3 replies will send when you’re back online/);
      assert.equal(R.steps.editBtn, 1); assert.equal(R.steps.deleteBtn, 1);
      assert.equal(R.steps.afterEditDraft, 'Second offline reply about Lisbon');
      assert.equal(R.steps.afterEdit.length, 2, 'Edit took the reply out of the queue');
      assert.equal(R.steps.afterDelete.length, 3, 'Delete removed the throwaway: ' + JSON.stringify(R.steps.afterDelete));
      assert.ok(!R.steps.afterDelete.some(x => /Throwaway/.test(x.text)));
    } else {
      assert.ok(R.steps.bubblesA.every(t => !/Waiting to send/.test(t)), 'switch off: main wording ' + JSON.stringify(R.steps.bubblesA));
      assert.doesNotMatch(R.steps.pill, /will send when you’re back online/);
    }
    assert.equal(R.dropped, 1, 'the connection was cut during the second send');
    assert.equal(R.posts.length, want, 'each reply posted exactly once: ' + JSON.stringify(R.posts));
    assert.equal(new Set(R.posts.map(x => x.key)).size, want, 'one Idempotency-Key per reply');
    assert.deepEqual(R.steps.final, [], 'nothing left unsent: ' + JSON.stringify(R.steps.final));
    if (ON) {
      const written = [...R.steps.beforeOnline].sort((a, b) => a.at - b.at).map(x => x.id);
      assert.deepEqual(R.posts.map(x => x.key), written, 'posted in the order written');
      assert.equal(R.overlap, 0, 'one at a time');
    }
    assert.match(R.steps.threadA, /Agent got: First offline reply/, 'the agent replied');
    assert.deepEqual(R.errors, []);
    R.pass = true;
  } catch (e) { R.failure = String(e.stack || e); } finally { await context.close(); await browser.close(); }
  fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(R, null, 2));
  console.log(JSON.stringify({ tag, pass: !!R.pass, posts: R.posts.map(p => [p.session, flat(p.input).slice(0, 40)]), keys: R.keys.length, dropped: R.dropped, overlap: R.overlap, steps: R.steps, errors: R.errors, failure: R.failure && R.failure.slice(0, 700) }, null, 1));
  if (!R.pass) process.exitCode = 1;
}
main();
