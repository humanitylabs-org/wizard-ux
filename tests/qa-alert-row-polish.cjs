'use strict';
// Alert rows in the phone Inbox look like every other row (wizard-ux issue 2221, polish of switch wizard/alert-cards),
// in a real browser, disposable synthetic box only. Phone 390x844, Nebula (QA_SKINS for more), switch on with the
// switches Miguel's phone has on (QA_MIX, default wizard/header-actions,wizard/tg-sizing,wizard/chat-avatars; QA_MIX=
// for none). Inbox: a 2-alert group from Morning Report and one alert from Mail between normal threads.
//   1. both alert rows show a non-empty avatar (the app's sigil, painted, not a blank circle);
//   2. no border box, no inset: the same x, width and background as a normal row;
//   3. nothing renders below the row's own bottom (no floating outline);
//   4. the group row says its count once and its source name once, no count badge, no chip for 2 alerts;
//   5. both alert rows are as tall as a normal row.
// QA_EXPECT=broken runs the same checks and passes only when at least one of them fails (the baseline on main).
// QA_SWITCH=off: the switch off draws today's joined-title group row.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://alert-row-2221.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-row-2221-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula').split(','), SW = process.env.QA_SWITCH !== 'off', ID = 'wizard/alert-cards';
const BROKEN = process.env.QA_EXPECT === 'broken';
const MIX = (process.env.QA_MIX ?? 'wizard/header-actions,wizard/tg-sizing,wizard/chat-avatars').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const THREADS = {
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 9 * 60 * M, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
};
const notes = () => [
  { id: 'qa-mr1', title: 'Morning report finalized', message: 'Your morning report for today is finalized: 3 meetings, 2 replies waiting.', time: sec - 5 * 3600, source: 'agent', tags: ['app:morning-report'], from: 'morning-report', fromName: 'Morning Report', priority: 3, read: false, archived: false },
  { id: 'qa-mr2', title: 'Morning report ready', message: 'Your morning report is ready to read.', time: sec - 6 * 3600, source: 'agent', tags: ['app:morning-report'], from: 'morning-report', fromName: 'Morning Report', priority: 3, read: false, archived: false },
  { id: 'qa-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting (3 restarts), so the app is down even if it says Started.', time: sec - 4 * 3600, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at) });
const report = { origin, web, switch: SW ? 'on' : 'off', mix: MIX, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const entry = { skin, errors: [], fails: [] }; report.cases.push(entry);
      const NOTES = notes();
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { ...(SW ? { [ID]: true } : {}), ...Object.fromEntries(MIX.map(t => [t, true])) };
        await context.addInitScript(({ skin, mix }) => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            return r.fulfill({ json: {} });
          }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'wizard-mail', name: 'Mail', type: 'app', source: 'apps.json', url: '/wizard-mail/' }, { id: 'morning-report', name: 'Morning Report', type: 'app', source: 'apps.json', url: '/morning-report/' }] } });
          if (/^\/(wizard-mail|morning-report)\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 3, null, { timeout: 15000 }).catch(() => {});
        await page.evaluate(() => __wos.openSheet('inbox'));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chnotif-group]').waitFor({ timeout: 15000 });
        await nap(900); await page.evaluate(() => document.fonts.ready);
        entry.rows = await page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          const rows = [...list.querySelectorAll('.ch-row-wrap')].filter(w => w.getClientRects().length);
          return rows.map((w, i) => {
            const b = w.querySelector('.ch-row'), r = b.getBoundingClientRect(), wr = w.getBoundingClientRect(), av = w.querySelector('.ch-ib-av');
            const next = rows[i + 1]?.getBoundingClientRect();
            const cs = getComputedStyle(b), ws = getComputedStyle(w);
            // the avatar paints something: an emoji/text, an svg, or a sigil mask with a visible background
            let painted = false, avWhy = '';
            if (av) {
              const g = av.querySelector('.sgi, .sglogo, svg, img, .ag-sig');
              if (g) {
                const gc = getComputedStyle(g), gr = g.getBoundingClientRect(), bg = gc.backgroundColor, bgi = gc.backgroundImage;
                const vis = gr.width > 4 && gr.height > 4 && gc.visibility !== 'hidden' && gc.display !== 'none' && +gc.opacity > 0.1;
                const ink = g.tagName === 'svg' || g.tagName === 'IMG' || (bgi && bgi !== 'none') || (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg));
                const sameAsBox = bg === getComputedStyle(av).backgroundColor && (!bgi || bgi === 'none');
                painted = vis && ink && !sameAsBox; avWhy = JSON.stringify({ tag: g.tagName, cls: g.className.baseVal ?? g.className, w: Math.round(gr.width), bg, bgi: bgi.slice(0, 60), boxBg: getComputedStyle(av).backgroundColor });
              } else if (av.textContent.trim()) painted = true;
              else avWhy = 'empty';
            }
            const after = getComputedStyle(w, '::after'), before = getComputedStyle(w, '::before');
            const pseudo = [before, after].filter(s => s.content && s.content !== 'none' && s.display !== 'none').length;
            return { id: b.dataset.chopen || b.dataset.chnotif || '', group: b.dataset.chnotifGroup || '', alert: !!b.dataset.chnotif,
              x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height), wrapH: Math.round(wr.height), gapToNext: next ? Math.round(next.top - wr.bottom) : null, rowBottomToWrapBottom: Math.round(wr.bottom - r.bottom),
              shadow: cs.boxShadow, border: cs.borderTopWidth + ' ' + cs.borderLeftWidth, radius: cs.borderRadius, bg: cs.backgroundColor, wrapBorderB: ws.borderBottomWidth + ' ' + ws.borderBottomStyle, pseudo,
              avatar: !!av, painted, avWhy, text: b.innerText.replace(/\s+/g, ' ').trim(), title: w.querySelector('.ch-ib-t')?.textContent.trim() || '', pv: (w.querySelector('[aria-description]')?.getAttribute('aria-description') || '').trim(),
              badge: w.querySelector('.ch-al-n')?.textContent.trim() || '', chips: [...w.querySelectorAll('.ch-acard-chip')].map(c => c.textContent.trim()) };
          });
        });
        await page.screenshot({ path: path.join(out, `phone-${skin}-${SW ? 'on' : 'off'}-inbox.png`) });
        const rows = entry.rows, grp = rows.find(r => r.group), mail = rows.find(r => r.id === 'qa-mail'), norm = rows.filter(r => !r.alert);
        const check = (ok, msg) => { if (!ok) entry.fails.push(msg); };
        assert.ok(grp && mail && norm.length >= 2, 'rows drawn ' + JSON.stringify(rows.map(r => r.id)));
        if (SW) {
          const n0 = norm[0];
          for (const r of [grp, mail]) {
            const k = r.group ? 'group' : 'single';
            check(r.avatar && r.painted, `1 ${k}: avatar painted ${r.avWhy}`);
            check(r.x === n0.x && r.w === n0.w, `2 ${k}: same x/width as a normal row (${r.x},${r.w} vs ${n0.x},${n0.w})`);
            check(r.shadow === n0.shadow && r.border === n0.border && r.bg === n0.bg, `2 ${k}: no box (shadow ${r.shadow} border ${r.border} bg ${r.bg} vs ${n0.shadow} ${n0.border} ${n0.bg})`);
            check(Math.abs(r.h - n0.h) <= 1, `5 ${k}: height ${r.h} vs normal ${n0.h}`);
            check(r.gapToNext === n0.gapToNext || r.gapToNext === null, `3 ${k}: gap to next row ${r.gapToNext} vs ${n0.gapToNext}`);
            check(r.rowBottomToWrapBottom === n0.rowBottomToWrapBottom, `3 ${k}: nothing below the row (${r.rowBottomToWrapBottom} vs ${n0.rowBottomToWrapBottom})`);
          }
          check(/^2 alerts from Morning Report$/.test(grp.title), '4 group title ' + grp.title);
          check((grp.text.match(/\b2\b/g) || []).length === 1, '4 the count once: ' + grp.text);
          check((grp.text.match(/Morning Report/g) || []).length === 1, '4 the source name once: ' + grp.text);
          check(!grp.badge, '4 no count badge: ' + grp.badge);
          check(grp.chips.length === 0, '4 no chip for 2 alerts: ' + grp.chips);
          check(/Morning report finalized/.test(grp.pv), '4 preview is the newest title: ' + grp.pv);
          check(mail.title === 'wizard-mail keeps crashing', 'single title ' + mail.title);
        } else {
          check(/ · /.test(grp.title) && !grp.chips.length, 'switch off: today\'s joined-title row ' + grp.title);
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        if (BROKEN) assert.ok(entry.fails.length > 0, 'QA_EXPECT=broken but every check passed');
        else assert.deepEqual(entry.fails, [], 'checks');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; }
      finally { fs.writeFileSync(path.join(out, `report-${SW ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', expect: BROKEN ? 'broken' : 'fixed', cases: report.cases.length, passed: report.cases.length - failed.length, fails: report.cases.map(c => c.fails), failed: failed.map(c => c.skin + ': ' + String(c.failure).split('\n')[0]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
