'use strict';
// Open chat header like the Chats title bar (wizard-ux issue 2330, on for everyone; switch wizard/thread-title-bar
// removed) in a real browser, disposable synthetic box only. Phone 412x915 and Classic desktop 1440x960, Nebula and the
// Light skin:
//   the open chat's header has the list title bar's height, title type and round icon buttons (Back, and
//   Archive/Snooze when wizard/header-actions is on), no rule under it, an opaque background; no coloured status tile;
//   status the way rows show it (nothing when done, an amber dot + "Needs you" when it waits on the owner, the spinner
//   while it works); a long title ends in an ellipsis and the mark and buttons stay whole inside the header; tapping
//   the title opens Rename and Back returns to the list.
//   The mark sits at the right end of the title area, just left of the header buttons, for a short and a long title
//   alike (wizard-ux issue 2441), on one line, and the Rename button's tap area stops before it.
//   QA_STAGE=baseline with QA_WEB=<a tree from before the change>/web: the old header (the tile, the rule).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://thread-title-bar-2330.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'thread-title-bar-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SW = process.env.QA_STAGE !== 'baseline', HA = process.env.QA_HEADER_ACTIONS === '1';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const LONG = 'Dentist slot for the whole family before the school holidays start next week, and the car service too';
let THREADS;
const fresh = () => ({
  'qa-done': { title: 'Garden plan', at: now - 3 * D, attention: { state: 'done', ask: 'Planted.' }, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: LONG, at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-needs-short': { title: 'Dentist', at: now - 40 * M, attention: { state: 'needs_you', ask: 'Which day?' }, msgs: [['user', 'Book the dentist', 0], ['assistant', 'Which day suits you best?', 60]] },
  'qa-working': { title: 'Summarise the report', at: now - 2 * M, status: 'running', msgs: [['user', 'Summarise the quarterly report', 0]] },
  'qa-plain': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.archived ? { archived: true } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const report = { origin, web, stage: SW ? 'candidate' : 'baseline', headerActions: HA, cases: [] };
// Opaque: the header's own background, or the first painted ancestor's, has alpha 1.
const alphaOf = c => { const m = /rgba?\(([^)]+)\)/.exec(c) || /color\(srgb ([^)]+)\)/.exec(c); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], heads: {} }; report.cases.push(entry);
      THREADS = fresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = HA ? { 'wizard/header-actions': true } : {};
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) { const s = THREADS[decodeURIComponent(pm[1])], b = q.postDataJSON() || {}; if ('archived' in b) s.archived = !!b.archived; if (b.title) s.title = b.title; return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), s) } }); }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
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
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis('.ch-list [data-chopen="qa-plain"]').waitFor({ timeout: 20000 });
        await nap(800);
        // The list's own title bar, as the yardstick.
        entry.tbar = await page.evaluate(() => {
          const t = [...document.querySelectorAll('.ch-tbar')].find(n => n.getClientRects().length); if (!t) return null;
          const tt = t.querySelector('.ch-tbar-t'), b = t.querySelector('.ch-tbar-b'), cs = getComputedStyle(tt), bs = b && getComputedStyle(b);
          return { h: Math.round(t.getBoundingClientRect().height), font: cs.fontSize, weight: cs.fontWeight, family: cs.fontFamily, color: cs.color, btn: b ? { w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height), radius: bs.borderRadius, color: bs.color } : null };
        });
        await shot('1-list');
        // The open chat's header, as a person sees it.
        const head = () => page.evaluate(() => {
          const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.getBoundingClientRect().width), h = th?.querySelector('.ch-head'); if (!h) return null;
          const hr = h.getBoundingClientRect(), cs = getComputedStyle(h), ti = h.querySelector('.ti b'), tcs = ti && getComputedStyle(ti), back = h.querySelector('.ch-back'), bcs = back && getComputedStyle(back);
          const inside = n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.left >= hr.left - 0.5 && r.right <= hr.right + 0.5 && r.top >= hr.top - 0.5 && r.bottom <= hr.bottom + 0.5; };
          const box = n => { const r = n?.getBoundingClientRect(); return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height } : null; };
          const tiA = h.querySelector('.ti'), ren = h.querySelector('.ti [data-chrename]'), after = tiA?.nextElementSibling ? [...tiA.parentElement.children].slice([...tiA.parentElement.children].indexOf(tiA) + 1).find(n => n.getClientRects().length && n.getBoundingClientRect().width) : null;
          const mk = h.querySelector('.ch-head-mk'), dot = mk?.querySelector('.ch-chan-dot'), spin = mk?.querySelector('.ch-spin');
          let bg = cs.backgroundColor; for (let n = h; n && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
          return { h: Math.round(hr.height), ownBg: cs.backgroundColor, bg, rule: cs.borderBottomWidth + ' ' + cs.borderBottomStyle, tile: [...h.querySelectorAll('.ch-head-sti, .emo.sti')].filter(n => n.getClientRects().length).map(n => n.className),
            title: ti ? { text: ti.textContent, font: tcs.fontSize, weight: tcs.fontWeight, family: tcs.fontFamily, color: tcs.color, cut: ti.scrollWidth > ti.clientWidth + 1, ellipsis: tcs.textOverflow, inside: inside(ti) } : null,
            back: back ? { w: Math.round(back.getBoundingClientRect().width), h: Math.round(back.getBoundingClientRect().height), radius: bcs.borderRadius, color: bcs.color, inside: inside(back) } : null,
            area: box(tiA), rename: box(ren), next: box(after),
            mark: mk ? { box: box(mk), font: parseFloat(getComputedStyle(mk).fontSize), text: mk.textContent.trim(), dot: dot ? getComputedStyle(dot).backgroundColor : '', spin: !!spin && !!spin.getClientRects().length, color: getComputedStyle(mk).color, inside: inside(mk), label: [...mk.querySelectorAll('[aria-label]')].map(n => n.getAttribute('aria-label')).join(' ') } : null,
            acts: [...h.querySelectorAll('.ch-hact')].filter(n => n.getClientRects().length).map(n => ({ a: n.dataset.chact, w: Math.round(n.getBoundingClientRect().width), h: Math.round(n.getBoundingClientRect().height), radius: getComputedStyle(n).borderRadius, inside: inside(n) })),
            slot: !!h.querySelector('[data-slot="thread-header-actions"]') };
        });
        const amber = await page.evaluate(() => { const i = document.createElement('i'); i.style.color = 'var(--amber)'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
        const open = async (sid, words) => {
          await page.evaluate(sid => window.__wos ? __wos.openWizardThread(sid) : __wux.openThread(sid), sid);
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText(words).first().waitFor({ timeout: 10000 }); await nap(900);
        };
        const back = async () => { await vis('.ch-thread .ch-back').click(); await nap(700); };
        const CASES = [['qa-done', 'Tomatoes by the wall', 'done'], ['qa-needs', 'Two slots are free', 'needs'], ['qa-needs-short', 'Which day suits you', 'needs-short'], ['qa-working', 'Summarise the quarterly report', 'working'], ['qa-plain', 'Sunny, 18', 'plain']];
        for (const [sid, words, k] of CASES) {
          await open(sid, words); const h = entry.heads[k] = await head(); await shot(`2-${k}`);
          if (k === 'needs') fs.writeFileSync(path.join(out, `${SW ? 'candidate' : 'baseline'}-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-thread .ch-head')].filter(n => n.getClientRects().length).map(n => n.outerHTML).join('\n')));
          assert.ok(h, k + ': a header');
          if (SW) {
            assert.deepEqual(h.tile, [], k + ': no coloured status tile');
            assert.equal(h.rule.split(' ')[0], '0px', k + ': no rule under the header ' + h.rule);
            assert.equal(alphaOf(h.ownBg), 1, k + ': the header paints an opaque background ' + h.ownBg);
            if (entry.tbar) {
              assert.equal(h.h, entry.tbar.h, k + ': the title bar height ' + JSON.stringify([h.h, entry.tbar.h]));
              assert.deepEqual([h.title.font, h.title.weight, h.title.family], [entry.tbar.font, entry.tbar.weight, entry.tbar.family], k + ': the title bar type');
              if (phone) assert.deepEqual([h.back.w, h.back.h, h.back.radius], [entry.tbar.btn.w, entry.tbar.btn.h, entry.tbar.btn.radius], k + ': Back is a title bar button');
            }
            assert.ok((!phone || h.back.inside) && h.title.inside, k + ': Back and title whole inside the header');
            for (const a of h.acts) { assert.ok(a.inside, k + ': ' + a.a + ' whole inside the header'); if (entry.tbar) assert.deepEqual([a.w, a.h, a.radius], [entry.tbar.btn.w, entry.tbar.btn.h, entry.tbar.btn.radius], k + ': ' + a.a + ' is a title bar button'); }
            if (k === 'needs' || k === 'needs-short') {
              assert.ok(h.mark && h.mark.text === 'Needs you' && h.mark.dot === amber && h.mark.color === amber && h.mark.inside, k + ': amber dot + Needs you in amber, whole ' + JSON.stringify(h.mark));
              if (k === 'needs') assert.ok(h.title.cut && h.title.ellipsis === 'ellipsis', 'needs: the long title ends in an ellipsis');
              else assert.ok(!h.title.cut, 'needs-short: the short title is whole');
            } else if (k === 'working') assert.ok(h.mark && h.mark.spin && h.mark.inside && h.mark.label === 'Working', 'working: the spinner ' + JSON.stringify(h.mark));
            else assert.equal(h.mark, null, k + ': no mark');
            if (h.mark) {
              const mb = h.mark.box;
              // wizard-ux issue 2441: right-aligned in the title area, next to the buttons, one line, outside Rename's tap area
              assert.ok(Math.abs(mb.r - h.area.r) <= 1, k + ': the mark ends at the title area\'s right end ' + JSON.stringify([mb, h.area]));
              if (h.next) assert.ok(mb.r <= h.next.l + 0.5 && h.next.l - mb.r <= 12, k + ': the mark sits just left of the header buttons ' + JSON.stringify([mb, h.next]));
              assert.ok(mb.h < h.mark.font * 2, k + ': the mark stays on one line ' + JSON.stringify(mb));
              if (h.rename) assert.ok(h.rename.r <= mb.l + 0.5, k + ': Rename\'s tap area stops before the mark ' + JSON.stringify([h.rename, mb]));
              entry.marks = { ...(entry.marks || {}), [k]: { markRight: Math.round(mb.r), areaRight: Math.round(h.area.r), next: h.next && Math.round(h.next.l), titleRight: h.rename && Math.round(h.rename.r) } };
            }
            if (HA && k !== 'working') assert.ok(h.acts.length >= 1, k + ': header actions in the bar ' + JSON.stringify(h.acts));
          } else {
            assert.equal(h.mark, null, k + ': baseline: no new mark');
            if (k === 'needs' || k === 'done' || k === 'working') assert.equal(h.tile.length, 1, k + ': baseline: the old status tile');
          }
          assert.ok(h.slot, k + ': the thread-header-actions slot is still there');
          // Back returns to the list (the phone; the desktop window keeps its list beside the chat and draws no Back).
          if (phone) { await back(); await vis('.ch-list [data-chopen="qa-plain"]').waitFor({ timeout: 10000 }); }
        }
        // Tap the title to rename (and Back still returns to the list, above).
        await open('qa-done', 'Tomatoes by the wall');
        await vis('.ch-thread .ch-head [data-chrename]').click(); await nap(500);
        entry.rename = await page.locator('.ch-rename input').filter({ visible: true }).count();
        assert.equal(entry.rename, 1, 'tapping the title opens Rename');
        await shot('3-rename');
        assert.deepEqual(entry.errors, [], 'no page errors');
        assert.deepEqual(entry.refused.filter(x => x.reason !== 'external'), [], 'no unexpected writes');
        entry.pass = true;
      } catch (e) {
        entry.failure = String(e.message || e).slice(0, 1500);
        try { const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, `${stem}-failure.png`) }); } catch (_) {}
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const failed = report.cases.filter(c => !c.pass).map(c => `${c.stem}: ${c.failure}`);
  console.log(JSON.stringify({ stage: report.stage, headerActions: HA, cases: report.cases.length, passed: report.cases.length - failed.length, failed }, null, 1));
  process.exitCode = failed.length ? 1 : 0;
})();
