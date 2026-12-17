'use strict';
// Sent's running-count badge (wizard-ux issue 2873), in a real browser: the whole shell from web/ on a fake origin
// (Playwright routes, no port), every write refused, one chat running so the Sent tab shows its badge. For the counts
// 1, 4, 8, 12 and 99+ at every Text size it measures, at 4x, the digits' ink against the badge's own disc: the ink's
// mid-point sits within TOL px (0.5) of the disc's vertically and TOL + 0.25 across ("1" only vertically: its tabular glyph is
// lopsided), the badge is 16 px high at Default and grows with Text size, it is centred on the Sent pill, and the word Sent
// stays on the same line as Inbox (the badge never pushes it down). wizard-ux issue 3067: the whole disc sits 1 px above
// the pill's middle (Robert's final approved crop), painted only: the Sent pill keeps Inbox's top and height.
// Env: QA_PLAYWRIGHT (playwright, via tools/qa-playwright.cjs), BROWSER (chromium|webkit; QA_WEBKIT: its pw_run.sh), QA_WEB (web/ folder, default ./web),
// MODE=phone|desk, SKIN, W, H, DSF (device pixel ratio, 4), TOL, OUT (a crop of the bar with "4" per skin).
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const engines = require('../tools/qa-playwright.cjs'), BROWSER = process.env.BROWSER || 'chromium', chromium = engines[BROWSER];
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const MODE = process.env.MODE || 'phone', W = +(process.env.W || 390), H = +(process.env.H || 844), SKIN = process.env.SKIN || 'nebula';
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://pill-bar.invalid', prefix = '/wizard-os-home/';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: 'Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const T = {
  't-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Weather in Lisbon tomorrow?'], ['assistant', 'Sunny, 18 C.']] },
  't-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday or Thursday?' }, msgs: [['user', 'Find a dentist slot'], ['assistant', 'Tuesday 10:00 or Thursday 16:00?']] },
  't-run': { title: 'Booking the train', at: now - 2 * M, status: 'running', msgs: [['user', 'Book the 9:10 train to Porto'], ['assistant', 'Looking at seats.']] },
  't-done': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden'], ['assistant', 'Tomatoes by the wall.']] },
  't-arch': { title: 'Old tax question', at: now - 9 * D, archived: true, msgs: [['user', 'Tax deadline?'], ['assistant', 'The 30th.']] },
  't-arch2': { title: 'Archived trip notes', at: now - 11 * D, archived: true, channel: 'trip', msgs: [['user', 'Trip notes'], ['assistant', 'Saved.']] },
};
for (let i = 0; i < 14; i++) T['t-x' + i] = { title: 'Older chat ' + i, at: now - (4 + i) * D, msgs: [['user', 'question ' + i], ['assistant', 'answer ' + i]] };
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  preview: s.msgs[1][1], latest_message: { role: 'assistant', content: s.msgs[1][1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), archived: !!s.archived,
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [
  { id: 'sent_' + 'a'.repeat(24), at: now - 2 * M, source: 'orb', text: 'Book the 9:10 train to Porto', route: 'agent', decided_by: 'model', state: 'running', thread_id: 't-run', tags: [] },
  { id: 'sent_' + 'b'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden', route: 'agent', decided_by: 'model', state: 'done', thread_id: 't-done', tags: [] }], next: null, check: null });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([k]) => k !== 't-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 6e4 }])) } });
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };

(async () => {
  const browser = await chromium.launch(BROWSER === 'webkit' && process.env.QA_WEBKIT ? { executablePath: process.env.QA_WEBKIT } : {});
  const errors = [], writes = [], desk = MODE === 'desk';
  const ctx = await browser.newContext(desk ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: +(process.env.DSF || 4), serviceWorkers: 'block' }
    : { viewport: { width: W, height: H }, isMobile: BROWSER === 'chromium', hasTouch: true, deviceScaleFactor: +(process.env.DSF || 4), serviceWorkers: 'block', ...(BROWSER === 'chromium' ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    const mix = {}; // the count is on for everyone (DECISIONS #119, wizard-os#1663)
    await ctx.addInitScript(({ mix, skin, desk }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      const kv = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
      if (!desk) { kv['wos.shell'] = 'phone'; kv['wux.shell'] = 'phone'; }
      kv['wos.chats.view.v1'] = 'channels'; // left on Tags last time (a tab switch had it): the bar's lists still show Inbox
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, desk });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        writes.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'fixture refuses writes' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(web + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS, tags: true } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
        const id = u.searchParams.get('channel'), data = Object.entries(T).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
        return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 's', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
      }
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(T).map(([k, s]) => raw(k, s)), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const id = decodeURIComponent(m[1]), s = T[id]; if (!s) return r.fulfill({ status: 404, json: {} }); const t0 = s.at / 1000 - 600;
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content], i) => ({ role, content, timestamp: t0 + i * 30 })) } : { session: raw(id, s) } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    if (desk) {
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 });
      await page.evaluate(() => window.__wux.openChatsList()); await nap(2500);
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 30000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      await page.locator('#dock .sec-tile[data-sec="chats"]').filter({ visible: true }).first().tap(); await nap(1300);
    }
    await page.locator('.ch-pbar [data-pbadge="sent"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(800);
    const measure = async (text, scale) => {
      const info = await page.evaluate(([text, scale]) => {
        const b = [...document.querySelectorAll('.ch-pbar [data-pbadge="sent"]')].find(n => n.getClientRects().length);
        b.textContent = text; if (scale) document.documentElement.dataset.textSize = scale; else delete document.documentElement.dataset.textSize;
        const r = b.getBoundingClientRect(), cs = getComputedStyle(b), p = b.closest('.ch-ppill').getBoundingClientRect();
        // the words' own line: the bottom of "Sent" next to the badge against "Inbox" (no badge) in the same bar
        const word = k => { const n = b.closest('.ch-pbar').querySelector(`[data-chpill="${k}"]`).firstChild, g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); };
        const ip = b.closest('.ch-pbar').querySelector('[data-chpill="inbox"]').closest('.ch-ppill').getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, off: (r.top + r.bottom) / 2 - (p.top + p.bottom) / 2, sentDrop: word('sent').bottom - word('inbox').bottom, pill: [p.top - ip.top, p.height - ip.height],
          font: cs.fontFamily.slice(0, 40), size: cs.fontSize, disp: cs.display };
      }, [text, scale]);
      await nap(200);
      // Three shots of the same integer-aligned area around the badge: as drawn, number hidden, badge hidden. The first
      // pair's difference is the number's ink, the second pair's the badge's own disc, both in the same device pixels.
      const clip = { x: Math.floor(info.x) - 4, y: Math.floor(info.y) - 4, width: Math.ceil(info.w) + 8, height: Math.ceil(info.h) + 8 };
      const hide = async css => { await page.evaluate(css => { const s = document.getElementById('qaInk') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'qaInk' })); s.textContent = css; }, css); await nap(150); return page.screenshot({ clip }); };
      const a = await hide(''), z = await hide('.ch-pbadge{color:transparent!important}'), e = await hide('.ch-pbadge{color:transparent!important;background:transparent!important}');
      await page.evaluate(() => document.getElementById('qaInk')?.remove());
      const box = await page.evaluate(async shots => {
        const load = s => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + s; });
        const imgs = await Promise.all(shots.map(load)), W = imgs[0].width, H = imgs[0].height;
        const px = img => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, W, H).data; };
        const [A, Z, E] = imgs.map(px);
        // weighted by how much each pixel changed, so anti-aliased edges count by their coverage
        const centre = (P, Q) => { let sx = 0, sy = 0, sw = 0, t = H, b = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, d = Math.abs(P[i] - Q[i]) + Math.abs(P[i + 1] - Q[i + 1]) + Math.abs(P[i + 2] - Q[i + 2]);
          if (d > 6) { sx += (x + .5) * d; sy += (y + .5) * d; sw += d; t = Math.min(t, y); b = Math.max(b, y); } } return { x: sx / sw, y: sy / sw, t, b }; };
        // the badge disc: its extent (it is uniform, so the plain mid-point of its bounding box)
        const ext = (P, Q) => { let t = H, b = -1, l = W, r = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (Math.abs(P[i] - Q[i]) + Math.abs(P[i + 1] - Q[i + 1]) + Math.abs(P[i + 2] - Q[i + 2]) > 6) { t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); r = Math.max(r, x); } } return { x: (l + r + 1) / 2, y: (t + b + 1) / 2 }; };
        // ink: mid-point of its bounding box (what the eye centres on), horizontally the weighted centre too
        const ink = (P, Q) => { let t = H, b = -1, l = W, r = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (Math.abs(P[i] - Q[i]) + Math.abs(P[i + 1] - Q[i + 1]) + Math.abs(P[i + 2] - Q[i + 2]) > 60) { t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); r = Math.max(r, x); } } return { x: (l + r + 1) / 2, y: (t + b + 1) / 2, h: b - t + 1 }; };
        return { W, disc: ext(Z, E), ink: ink(A, Z) };
      }, [a, z, e].map(x => x.toString('base64')));
      const k = box.W / clip.width;
      const dy = (box.ink.y - box.disc.y) / k, dx = (box.ink.x - box.disc.x) / k, ink = { h: box.ink.h };
      return { text, scale: scale || 'default', off: +info.off.toFixed(2), pill: info.pill.map(v => +v.toFixed(2)), sentDrop: +info.sentDrop.toFixed(2), w: +info.w.toFixed(2), h: +info.h.toFixed(2), dx: +dx.toFixed(2), dy: +dy.toFixed(2), inkH: +(ink.h / k).toFixed(2), font: info.font, size: info.size, disp: info.disp };
    };
    const TOL = +(process.env.TOL || 0.5), LIFT = +(process.env.LIFT ?? 1);
    const EM = { small: .9, '': 1, large: 1.15, larger: 1.3 };
    for (const scale of ['', 'small', 'large', 'larger']) for (const text of ['1', '4', '8', '12', '99+']) {
      let m = await measure(text, scale);
      if (m.inkH > m.h * .85) m = await measure(text, scale); // a repaint elsewhere in the shot (the list under the bar): once more
      console.log(BROWSER, MODE, SKIN, JSON.stringify(m));
      ok(Math.abs(m.dy) <= TOL, `"${text}" at ${scale || 'default'} text: vertically centred in the badge (within ${TOL} px)`, m);
      ok(text === '1' || Math.abs(m.dx) <= TOL + .25, `"${text}" at ${scale || 'default'} text: horizontally centred (within ${TOL + .25} px: a glyph's own side bearings)`, m);
      ok(Math.abs(m.h - 16 * EM[scale]) <= 0.5 && m.w >= m.h - 0.5, `"${text}" at ${scale || 'default'} text: badge 16 px high at Default, scaled with Text size`, m);
      // Default: 1 px above the pill's middle (issue 3067; main before it: -0.06 px). Other Text sizes grow the words
      // (phone) and the disc around the word's middle, so allow 1.5 px (up to 1 px more at Larger, digits overflowing 16 px).
      // The desktop list sat 0.39 px low before it, hence half a pixel at Default.
      ok(Math.abs(m.off + LIFT) <= (scale ? 1.5 : .5), `"${text}" at ${scale || 'default'} text: badge ${LIFT} px above the Sent pill's middle`, m);
      ok(Math.abs(m.pill[0]) <= .25 && Math.abs(m.pill[1]) <= .25, `"${text}" at ${scale || 'default'} text: the Sent tab keeps Inbox's top and height (layout and hit area unmoved)`, m);
      ok(Math.abs(m.sentDrop) <= .25, `"${text}" at ${scale || 'default'} text: the word Sent stays on Inbox's line (the badge does not push it down)`, m);
    }
    if (OUT) { await page.evaluate(() => { delete document.documentElement.dataset.textSize; const b = [...document.querySelectorAll('.ch-pbar [data-pbadge="sent"]')].find(n => n.getClientRects().length); b.textContent = '4'; });
      await nap(300); const bar = await page.locator('.ch-pbar').filter({ visible: true }).first().boundingBox();
      await page.screenshot({ path: path.join(OUT, `sent-badge-${BROWSER}-${MODE}-${SKIN}.png`), clip: { x: bar.x, y: bar.y, width: bar.width, height: bar.height } }); }
    ok(errors.length === 0, 'no page errors', errors);
    ok(writes.length === 0, 'no unexpected writes', writes);
  } catch (e) { fail.push('threw: ' + e.message); console.log('FAIL threw: ' + e.stack); }
  finally { await ctx.close().catch(() => {}); await browser.close().catch(() => {}); }
  console.log(fail.length ? `RESULT FAIL (${fail.length})` : 'RESULT PASS');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
