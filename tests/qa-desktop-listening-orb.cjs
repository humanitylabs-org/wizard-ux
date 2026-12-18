'use strict';
// The listening orb above the desktop Chats message box (wizard-ux#3145, Robert's approved mockup, on for everyone).
// Browser QA of the real desktop shell on a read-only synthetic origin (no owner data; every write refused), the AI apps
// view, a dark and a light skin, a wide (1440x900) and a narrow (900x800) window, and the split view (chat beside an
// app). Each case checks the three pictured states and the way back:
//   rest: no corner orb while the message box is in front; its flat mic shows; typed words swap it for Send;
//   recording: one orb, 44 px, on the box's horizontal centre and above its top edge, "Listening · m:ss" between them,
//     a white waveform in it, no mic glyph, no clicks, out of the Tab order; the box did not move; no message, chip
//     or control under the orb, label or glow; the reply stays bound to its chat after focus moves;
//   paused (and sending, cancelled, failed): no orb and no Listening; resume brings it back; Send and Cancel end at rest;
//   the keyboard: the mic focused, Enter starts the take and Enter on the same button sends it;
//   an app in front (not Chats): the corner orb as before, 16 px in, wearing the app's icon.
// QA_NOWEBGL=1 runs the picture fallback (WebGL off). QA_EXPECT=old asserts the old build fails (baseline).
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_WEB=<web>] [QA_SKINS=nebula,obsidian-light]
// [QA_SIZES=1440x900,900x800] node tests/qa-desktop-listening-orb.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const ROOT = path.resolve(__dirname, '..'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-desktop-listening-orb');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SIZES = (process.env.QA_SIZES || '1440x900,900x800').split(',').map(s => s.split('x').map(Number));
const OLD = process.env.QA_EXPECT === 'old';
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'wizard-calendar', name: 'Calendar' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const now = Date.now() / 1000;
const ROW = { id: 'qa-a', title: 'Synthetic chat', runtime: 'direct', status: 'completed', updated_at: new Date(Date.now() - 36e5).toISOString(), last_active: now - 3600, message_count: 12, archived: false, preview: 'Done.' };
const MSGS = []; for (let i = 0; i < 6; i++) MSGS.push({ role: 'user', content: 'Synthetic question ' + i + ' with enough words to wrap across the line of the chat.', timestamp: now - 3700 + i * 10 }, { role: 'assistant', content: 'Synthetic answer ' + i + '. Nothing here is owner data; it only fills the transcript down to the message box.', timestamp: now - 3695 + i * 10 });
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') return send({ error: 'read-only fixture' }, 'application/json', 405);
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Listening orb' } }, capabilities: { voice: true }, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p === '/wizard/v1/ui-preferences') return send({ migrations: { 'launcher-seed-v1': true } });
  if (p === '/wizard/hermes/api/sessions') return send({ data: [ROW], sessions: [ROW], has_more: false });
  if (p === '/wizard/hermes/api/sessions/qa-a') return send({ session: ROW });
  if (p === '/wizard/hermes/api/sessions/qa-a/messages') return send({ messages: MSGS });
  if (p.startsWith('/fixture-app/')) return send('<!doctype html><html><title>Synthetic app</title><body style="margin:0;height:100vh;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px">Synthetic app · no owner data</main></body></html>', 'text/html');
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send(MODEL_OPTIONS);
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (p.endsWith('/config')) return send({ settings: { agent: { name: 'Listening orb' } } });
    if (/\/agents\/?$/.test(p)) return send({ agents: [] });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({});
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(file));
  } catch { return send({}, 'application/json', 404); }
});

// Everything the checks read, in the page: the orb, its label and waveform, the chat's message box and what is near.
const look = () => {
  const vis = n => { if (!n) return false; const s = getComputedStyle(n); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .05 && n.getClientRects().length > 0; };
  const R = n => { const b = n.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const o = document.querySelector('.aad-orb'), btn = o.querySelector('.aad-orbbtn'), lab = o.querySelector('.aad-reclab'), wave = o.querySelector('.aad-wave');
  const box = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose')].find(vis) || null;
  const mic = box?.querySelector('.ch-mic'), sendB = box?.querySelector('.ch-send');
  const ob = R(o), cx = ob.l + ob.w / 2, cy = ob.t + ob.h / 2, hit = document.elementFromPoint(cx, cy);
  const wv = wave && vis(wave) ? [...wave.children].map(i => { const s = getComputedStyle(i); return { h: i.getBoundingClientRect().height, bg: s.backgroundColor }; }) : [];
  // the painted orb (glow included, 52 px) and its label against anything a person reads or clicks
  const zones = [{ l: cx - 26, r: cx + 26, t: cy - 26, b: cy + 26 }]; if (lab && vis(lab)) { const L = R(lab); zones.push({ l: L.l - 2, r: L.r + 2, t: L.t - 2, b: L.b + 2 }); }
  const covered = [];
  for (const n of document.querySelectorAll('button, a[href], input, textarea, [role="button"], .ch-compose, .ch-chip, .msg .bub, .msg, .ch-swrow > *')) {
    if (n.closest('.aad-orb') || !vis(n)) continue;
    const b = n.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    for (const P of zones) {
      if (!(b.right > P.l && b.left < P.r && b.bottom > P.t && b.top < P.b)) continue;
      const mx = (Math.max(b.left, P.l) + Math.min(b.right, P.r)) / 2, my = (Math.max(b.top, P.t) + Math.min(b.bottom, P.b)) / 2;
      const top = document.elementsFromPoint(mx, my).find(e => !e.closest('.aad-orb'));
      if (top && (top === n || n.contains(top))) { covered.push((n.tagName + '.' + String(n.className || '').split(' ')[0]).slice(0, 40) + ` ${Math.round(b.left)},${Math.round(b.top)}-${Math.round(b.right)},${Math.round(b.bottom)}`); break; }
    }
  }
  return {
    voice: document.documentElement.dataset.aadVoice || 'idle', shown: vis(o), orb: ob, hitOrb: !!hit?.closest?.('.aad-orb'), tab: btn.tabIndex, ariaHidden: btn.getAttribute('aria-hidden'),
    glyph: vis(o.querySelector('.aad-mic')), app: o.querySelector('.aad-mic')?.dataset.orbApp || '', label: lab && vis(lab) ? lab.textContent : '', labRect: lab && vis(lab) ? R(lab) : null, wave: wv,
    box: box ? R(box) : null, mic: vis(mic), send: vis(sendB), covered, right: Math.round(innerWidth - ob.r), bottom: Math.round(innerHeight - ob.b),
    split: document.documentElement.hasAttribute('data-aad-split'), front: document.documentElement.dataset.aiFront || '',
  };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const report = { cases: [], errors: [], failures: [] };
  const args = ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.QA_NOWEBGL ? ['--disable-webgl', '--disable-3d-apis'] : [])];
  const browser = await chromium.launch({ headless: true, args });
  try {
    for (const skin of SKINS) for (const [w, h] of SIZES) for (const split of w >= 1100 ? [false, true] : [false]) {
      const tag = `${skin}-${w}x${h}${split ? '-split' : ''}${process.env.QA_NOWEBGL ? '-nowebgl' : ''}`;
      const fail = (step, why, row) => report.failures.push({ tag, step, why, row: row && JSON.stringify(row).slice(0, 600) });
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wux.shell': 'desktop', 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
        }, { skin });
        const page = await ctx.newPage(); page.setDefaultTimeout(15000);
        page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/desktop.html', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active && !window.WosExperience?.state.busy && document.querySelector('.ch-compose'), null, { timeout: 30000 });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('desktop').APP?.['wizard-calendar'] && window.__wux);
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(900);
        await page.evaluate(() => window.__wux.openThread?.('qa-a')); await page.waitForTimeout(1200);
        if (split) { await page.evaluate(() => window.WosAppRail?.openSplit?.('wizard-calendar')); await page.waitForTimeout(2500); }
        const shot = step => page.screenshot({ path: path.join(OUT, `${tag}-${step}.png`) });
        const state = async step => { await page.mouse.move(Math.round(w * .62), 120); await page.waitForTimeout(400); const s = await page.evaluate(look); report.cases.push({ tag, step, ...s, covered: s.covered.length ? s.covered : undefined }); await shot(step); return s; };
        const micAt = () => page.evaluate(() => { const b = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose .ch-mic')].find(n => n.getClientRects().length); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(() => null);

        // 1. rest
        const rest = await state('rest');
        if (!rest.box || !rest.mic) fail('rest', 'the chat message box shows its mic', rest);
        if (!split && rest.shown) fail('rest', 'no idle corner orb while the message box is in front', rest);
        if (split && (!rest.shown || rest.app !== 'wizard-calendar')) fail('rest', 'split: the app beside the chat keeps its corner orb (its icon)', rest);
        // an app in front (not Chats): the corner orb as before
        if (!split) {
          await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-calendar']));
          await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.src.includes('wizard-calendar') && f.getClientRects().length));
          await page.waitForTimeout(1500);
          const app = await state('app');
          if (!app.shown || !app.hitOrb || app.app !== 'wizard-calendar' || Math.abs(app.right - 16) > 4 || Math.abs(app.bottom - 16) > 4 || Math.abs(app.orb.w - 44) > 1) fail('app', 'an app in front keeps the corner orb (16 px in, 44 px, its icon, clickable)', app);
          await page.evaluate(() => document.querySelector('.aad-vt .aad-vchats')?.click()); await page.evaluate(() => window.__wux.openThread?.('qa-a')); await page.waitForTimeout(1500);
        }
        // 2. recording: a click on the mic
        const m = await micAt(); await page.mouse.click(m.x, m.y);
        await until(() => document.documentElement.dataset.aadVoice === 'listen'); await page.waitForTimeout(1600);
        const rec = await state('recording');
        const checkRec = (step, s) => {
          if (s.voice !== 'listen') return fail(step, 'a click on the mic starts a take', s);
          if (!s.shown) return fail(step, 'the orb shows while Listening', s);
          if (Math.abs(s.orb.w - 44) > 1 || Math.abs(s.orb.h - 44) > 1) fail(step, 'a 44 px orb', s);
          if (Math.abs((s.orb.l + s.orb.r) / 2 - (s.box.l + s.box.r) / 2) > 1.5) fail(step, "on the message box's horizontal centre", s);
          if (!(s.orb.b < s.box.t - 20)) fail(step, 'above the box, clear of its border', s);
          if (!/^Listening · \d+:\d\d$/.test(s.label)) fail(step, 'a "Listening · m:ss" label', s);
          else if (!(s.labRect.t >= s.orb.b + 4 && s.labRect.b <= s.box.t - 4)) fail(step, 'the label between the orb and the box', s);
          if (s.hitOrb) fail(step, 'not clickable (a click there reaches what is under it)', s);
          if (s.tab !== -1 || s.ariaHidden !== 'true') fail(step, 'not focusable', s);
          if (s.glyph) fail(step, 'no mic glyph in the orb', s);
          if (s.wave.length !== 7 || s.wave.some(b => !/255, 255, 255/.test(b.bg) || b.h < 2)) fail(step, 'a white waveform in the orb', s);
          if (Math.abs(s.box.t - rest.box.t) > 1 || Math.abs(s.box.l - rest.box.l) > 1 || Math.abs(s.box.w - rest.box.w) > 1) fail(step, 'the message box stays in place', s);
          if (s.covered.length) fail(step, 'clear of messages and controls: ' + s.covered.join(' | '), s);
        };
        checkRec('recording', rec);
        // the reply stays bound to its chat after focus moves elsewhere (here: the chat list's search, then the page)
        await page.evaluate(() => { document.activeElement?.blur?.(); document.querySelector('.aad-side input, .aad-side button')?.focus?.(); });
        await page.waitForTimeout(500);
        const moved = await state('focus-moved');
        const to = await page.evaluate(() => document.getElementById('voiceText')?.textContent || '');
        if (!/Synthetic chat/.test(to)) fail('focus-moved', 'the reply stays bound to its chat (the pill names it): ' + to, moved);
        checkRec('focus-moved', moved);
        // paused: no orb, no Listening; resumed: back
        await page.evaluate(() => document.getElementById('voicePause')?.click());
        await until(() => document.documentElement.dataset.aadVoice === 'paused');
        const paused = await state('paused');
        if (paused.voice !== 'paused') fail('paused', 'Pause pauses', paused);
        if (paused.shown || paused.label) fail('paused', 'no orb and no Listening while paused', paused);
        await page.evaluate(() => document.getElementById('voicePause')?.click());
        await until(() => document.documentElement.dataset.aadVoice === 'listen'); await page.waitForTimeout(400);
        checkRec('resumed', await state('resumed'));
        // send with the box's own arrow (the same button): the take ends (this fixture refuses the write: a failure path)
        const s1 = await micAt(); await page.mouse.click(s1.x, s1.y);
        await page.waitForTimeout(150);
        const sending = await state('sending');
        if (sending.label || (sending.shown && !split)) fail('sending', 'no orb and no Listening once sent', sending);
        await until(() => !document.documentElement.dataset.aadVoice); await page.waitForTimeout(600);
        const after = await state('after-send');
        // (this fixture refuses every write, so the take fails and its recovery card shows, as before)
        // (it can sit over the mic: the later starts press the mic button itself)
        if (after.voice !== 'idle') fail('after-send', 'back to rest after Send', after);
        if ((!split && after.shown) || after.label) fail('after-send', 'rest after Send: no orb', after);
        // cancel: start again, Cancel in the pill
        await page.evaluate(() => [...document.querySelectorAll('.win .dchats .pane-main .ch-compose .ch-mic')].find(n => n.getClientRects().length).click());
        await until(() => document.documentElement.dataset.aadVoice === 'listen'); await page.waitForTimeout(600);
        checkRec('recording-2', await state('recording-2'));
        await page.evaluate(() => document.getElementById('voiceCancel')?.click());
        await until(() => !document.documentElement.dataset.aadVoice); await page.waitForTimeout(600);
        const cancelled = await state('cancelled');
        if (cancelled.voice !== 'idle' || (!split && cancelled.shown) || cancelled.label) fail('cancelled', 'rest after Cancel: no orb, no Listening', cancelled);
        // the keyboard: focus the mic, Enter starts, Enter on the same button sends
        await page.evaluate(() => [...document.querySelectorAll('.win .dchats .pane-main .ch-compose .ch-mic')].find(n => n.getClientRects().length).focus());
        await page.keyboard.press('Enter');
        await until(() => document.documentElement.dataset.aadVoice === 'listen'); await page.waitForTimeout(600);
        const kb = await state('keyboard');
        checkRec('keyboard', kb);
        const focusOnMic = await page.evaluate(() => !!document.activeElement?.closest?.('.ch-mic'));
        if (!focusOnMic) fail('keyboard', 'focus stays on the message box button while recording', kb);
        await page.keyboard.press('Enter');
        await until(() => !document.documentElement.dataset.aadVoice);
        await page.waitForTimeout(400);
        const kb2 = await state('keyboard-sent');
        if (kb2.voice !== 'idle' || kb2.label) fail('keyboard-sent', 'Enter on the send arrow ends the take', kb2);
        // a typed draft: Send instead of the mic, still no corner orb
        await page.evaluate(() => { const t = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose textarea')].find(n => n.getClientRects().length); t.focus(); document.execCommand('insertText', false, 'Typed draft'); });
        await page.waitForTimeout(300);
        const typed = await state('typed');
        if (!typed.send || typed.mic) fail('typed', 'typed words swap the mic for Send (no mic beside Send)', typed);
        if (!split && typed.shown) fail('typed', 'no corner orb with a draft', typed);
        await page.evaluate(() => { const t = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose textarea')].find(n => n.getClientRects().length); t.select(); document.execCommand('delete'); t.blur(); });
        await page.waitForTimeout(300);

      } catch (e) { report.failures.push({ tag, why: e.stack }); } finally { await ctx.close(); }
    }
  } finally { await browser.close(); server.close(); }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ cases: report.cases.map(c => `${c.tag}/${c.step}: ${c.voice} ${c.shown ? 'orb ' + Math.round(c.orb.w) + '@' + Math.round(c.orb.l) + ',' + Math.round(c.orb.t) : 'no-orb'}${c.box ? ' box ' + Math.round(c.box.l) + ',' + Math.round(c.box.t) + ' w' + Math.round(c.box.w) : ''}${c.label ? ' "' + c.label + '"' : ''}${c.covered ? ' COVERS ' + c.covered.length : ''}`), errors: report.errors, failures: report.failures }, null, 1));
  if (OLD) { if (!report.failures.length) { console.log('FAIL: expected the old build to fail'); process.exitCode = 1; } else console.log('PASS (old build fails as expected: ' + report.failures.length + ')'); return; }
  if (report.failures.length || report.errors.length) process.exitCode = 1; else console.log('PASS listening orb (' + SKINS.join(',') + ' · ' + SIZES.map(s => s.join('x')).join(',') + ')');
})();
