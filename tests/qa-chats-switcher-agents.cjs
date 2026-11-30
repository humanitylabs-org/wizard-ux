'use strict';
// Chats switcher: other agents are never hidden (wizard-ux issue 2170) in a real browser, disposable synthetic box only.
// Phone 360x740 (Android), Nebula and a light skin. Three boxes:
//   agents: 8 tags busier than every agent, agents Philosopher, Hermes Lite and Router besides the main one. Each agent
//     has a tile inside the sheet's visible part with no scrolling, and tapping each (a host-profile, a container and a
//     restricted agent) opens that agent's own chats.
//   many:   12 tags and the three agents. The grid shows it continues (a partly shown next row that fades out), and
//     scrolled to its end the fade goes.
//   main:   7 tags (and General) and only the main agent: no agent tiles, two whole rows and no empty row.
// Every box: the sheet fits above the bar inside the screen, four per row, the bottom row stays whole.
// QA_WEB=<another web dir> runs the same steps against another build (QA_EXPECT=broken: the agents box must fail).
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-switcher-agents-2170.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-switcher-agents-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), BOXES = (process.env.QA_BOXES || 'agents,many,main').split(',');
const EXPECT_BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const TAGS = ['📝 Content', '📊 Reports', '📅 Daily', '🚀 WizardOS Launch', '💬 WizardOS Chats', '🔔 Alerts', '🐚 WizardOS Shell', '🗂 General', '💰 Money', '🏡 Home', '📚 Reading', '🎵 Music'];
const MAIN = { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } };
// One routed agent of each runtime kind (wizard-agent-service qa/agent-parity: host-profile, container, restricted);
// the shell lists them alike, each with its own thread read from its own list (agent=<id>).
const OTHERS = [
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
  { id: 'hermes-lite', label: 'Hermes Lite', route: 'container', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'h', hue: 120 } },
  { id: 'router', label: 'Router', route: 'restricted', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'r', hue: 200 } },
];
const BOX = { agents: { tags: 8, agents: true }, many: { tags: 12, agents: true }, main: { tags: 7, agents: false } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: false, last_assistant_at: iso(s.at),
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }), ...(s.agent ? { agent: s.agent } : {}) });
const report = { origin, web, expect: EXPECT_BROKEN ? 'broken' : 'fixed', cases: [] };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const box of BOXES) for (const skin of SKINS) {
      const cfg = BOX[box], stem = `${box}-${skin}`, entry = { stem, box, skin, errors: [], refused: [], steps: {} }; report.cases.push(entry);
      const channels = TAGS.slice(0, cfg.tags).map((name, i) => ({ id: 'tag' + i, agent: 'hermes', name, order: i, createdAt: iso(now - 9e8), archived: false, pinned: false }));
      // Every tag has a chat newer than any agent's.
      const threads = Object.fromEntries(channels.map((c, i) => ['qa-' + c.id, { title: 'About ' + c.name.slice(3), at: now - (i + 1) * 5 * M, channel: c.id, msgs: [['user', 'Note for ' + c.name.slice(3), 0], ['assistant', 'Noted.', 30]] }]));
      const agentThreads = Object.fromEntries(OTHERS.map((a, i) => [a.id, { title: a.label + ' chat', at: now - (i + 3) * D, agent: a.id, msgs: [['user', a.id === 'philosopher' ? 'Can an agent have free will?' : 'Hello ' + a.label, 0], ['assistant', 'In a sense.', 60]] }]));
      const AGENTS = cfg.agents ? [MAIN, ...OTHERS] : [MAIN];
      const context = await browser.newContext({ viewport: { width: +(process.env.QA_W || 360), height: +(process.env.QA_H || 740) }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { skin });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: channels.map(c => ({ ...c, count: 1 })), tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if (ag && ag !== 'hermes') { const s = agentThreads[ag]; return r.fulfill({ json: { data: s ? [raw('qa-agent-' + ag, s)] : [], has_more: false } }); }
            return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = threads[sid] || agentThreads[sid.replace(/^qa-agent-/, '')]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await nap(900);
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const tapAt = async sel => { const p = await center(sel); await page.touchscreen.tap(p.x, p.y); await nap(700); };
        // What a person sees in the open sheet: each tile and whether it is inside the grid's visible part.
        const look = () => page.evaluate(() => {
          const sheet = document.querySelector('#chatsSwitch'), g = sheet?.querySelector('.cs-grid'), dock = document.querySelector('#dock').getBoundingClientRect();
          const open = !!sheet && !sheet.hidden && WizCore.chatsSwitcher.isOpen();
          if (!open) return { open, view: WizCore.chatsSwitcher.view() };
          const sr = sheet.getBoundingClientRect(), gr = g ? g.getBoundingClientRect() : null, cs = g ? getComputedStyle(g) : null;
          // The grid's visible part: its padding box, minus a bottom fade where it is see-through.
          const vis = gr ? { top: gr.top + parseFloat(cs.borderTopWidth), bottom: gr.bottom - parseFloat(cs.borderBottomWidth) } : null;
          const tiles = g ? [...g.querySelectorAll('[data-csview]')].map(b => { const r = b.getBoundingClientRect(); return { key: b.dataset.csview, label: b.querySelector('.cs-nm')?.textContent || '', top: Math.round(r.top), bottom: Math.round(r.bottom),
            whole: r.top >= vis.top - 2 && r.bottom <= vis.bottom + 2 && r.top >= sr.top && r.bottom <= sr.bottom } }) : [];
          const firstTop = tiles[0]?.top;
          return { open, view: WizCore.chatsSwitcher.view(), tiles, grid: gr ? { top: Math.round(gr.top), height: Math.round(gr.height), scrollTop: Math.round(g.scrollTop), scrolls: g.scrollHeight > g.clientHeight + 2, mask: cs.maskImage || cs.webkitMaskImage || 'none', more: g.classList.contains('cs-more') } : null,
            perRow: tiles.filter(t => t.top === firstTop).length, sheet: [sr.left, sr.top, sr.width, sr.height].map(Math.round), aboveBar: Math.round(dock.top - sr.bottom), inScreen: sr.top >= 0 && sr.bottom <= innerHeight,
            base: [...sheet.querySelectorAll('.cs-base [data-csview]')].map(b => { const r = b.getBoundingClientRect(); return { key: b.dataset.csview, whole: r.height >= 44 && r.bottom <= sr.bottom + 1 }; }),
            bg: getComputedStyle(sheet).backgroundImage + ' ' + getComputedStyle(sheet).backgroundColor };
        });
        const S = entry.steps;
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen]'), null, { timeout: 15000 }); await nap(600);
        await tapAt('.sec-tile[data-sec="chats"]'); S.sheet = await look(); await shot('1-sheet');
        const v = S.sheet;
        assert.ok(v.open, 'tap Chats on Chats opens the sheet');
        assert.equal(v.perRow, 4, 'four per row'); assert.ok(v.inScreen, 'the sheet fits the 360x740 screen ' + JSON.stringify(v.sheet));
        assert.ok(v.aboveBar >= 0 && v.aboveBar <= 30, 'the sheet sits on the bar ' + v.aboveBar);
        assert.deepEqual(v.base.map(b => b.key), ['inbox', 'sent', 'archived']); assert.ok(v.base.every(b => b.whole), 'Inbox · Sent · Archived stay whole');
        const agentTiles = v.tiles.filter(t => t.key.startsWith('#@agent:'));
        if (box === 'main') {
          assert.equal(agentTiles.length, 0, 'only the main agent: no agent tiles');
          assert.equal(v.tiles.length, 8); assert.ok(v.tiles.every(t => t.whole), 'two full rows, nothing cut ' + JSON.stringify(v.tiles));
          assert.ok(!v.grid.scrolls, 'nothing to scroll'); assert.ok(!v.grid.more && v.grid.mask === 'none', 'no fade');
          assert.ok(v.grid.height >= 152 && v.grid.height <= 160, 'two whole rows, no empty row ' + v.grid.height);
        } else {
          for (const id of ['philosopher', 'hermes-lite', 'router']) {
            const t = v.tiles.find(x => x.key === '#@agent:' + id);
            assert.ok(t, 'a tile for ' + id + ' ' + JSON.stringify(v.tiles.map(x => x.key)));
            assert.ok(t.whole, id + ' is inside the visible part with no scrolling ' + JSON.stringify({ t, grid: v.grid }));
          }
          assert.equal(v.grid.scrollTop, 0, 'no scrolling');
          if (box === 'many') {
            assert.ok(v.grid.scrolls, '16 tiles: the grid scrolls');
            const cut = v.tiles.filter(t => !t.whole && t.top < v.grid.top + v.grid.height - 8);
            assert.ok(cut.length >= 1, 'the next row partly shows ' + JSON.stringify({ grid: v.grid, tiles: v.tiles }));
            assert.ok(v.grid.more && /gradient/.test(v.grid.mask), 'it fades at the lower edge ' + v.grid.mask);
            await page.evaluate(() => { const g = document.querySelector('#chatsSwitch .cs-grid'); g.scrollTop = g.scrollHeight; g.dispatchEvent(new Event('scroll')); }); await nap(300);
            S.scrolled = await look(); await shot('2-scrolled');
            assert.ok(!S.scrolled.grid.more && S.scrolled.grid.mask === 'none', 'at the end the fade goes');
            assert.ok(S.scrolled.tiles.at(-1).whole, 'the last tile shows whole at the end');
            await page.evaluate(() => { const g = document.querySelector('#chatsSwitch .cs-grid'); g.scrollTop = 0; g.dispatchEvent(new Event('scroll')); }); await nap(200);
          }
          // Main versus routed (AGENTS.md, Agent chat parity): each other agent's tile (host-profile, container and
          // restricted alike) opens that agent's own list with its own thread, from the main agent's sheet.
          const listNow = () => page.evaluate(() => { const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return { view: WizCore.chatsSwitcher.view(), title: list?.querySelector('.ch-tbar-t')?.innerText.replace(/\s+/g, ' ').trim() || '', text: list?.innerText.slice(0, 600) || '' }; });
          for (const a of OTHERS) {
            if (a.id !== 'philosopher') { await tapAt('.sec-tile[data-sec="chats"]'); await nap(300); if (!(await look()).open) { await tapAt('.sec-tile[data-sec="chats"]'); } }
            await tapAt(`#chatsSwitch [data-csview="#@agent:${a.id}"]`);
            const mark = a.id === 'philosopher' ? 'free will' : 'Hello ' + a.label;
            await page.waitForFunction(m => [...document.querySelectorAll('.ch-list')].some(n => n.getClientRects().length && n.innerText.includes(m)), mark, { timeout: 10000 }).catch(() => {});
            const seen = S['open-' + a.id] = await listNow();
            if (a.id === 'philosopher') { S.phil = seen; await shot('3-philosopher'); }
            assert.equal(seen.view, '#@agent:' + a.id, a.route + ' agent ' + a.label + ' opens from its tile');
            assert.match(seen.title, new RegExp(a.label), a.label + ' names its list');
            assert.ok(seen.text.includes(mark), a.route + ' agent ' + a.label + '\'s own thread is listed ' + seen.text);
            for (const b of OTHERS) if (b !== a) assert.ok(!seen.text.includes(b.id === 'philosopher' ? 'free will' : 'Hello ' + b.label), 'no other agent\'s thread in ' + a.label + '\'s list');
          }
        }
        assert.ok(!/none/.test(v.bg.split(' ')[0]) || !/rgba\([^)]*, 0\)/.test(v.bg), 'opaque panel ' + v.bg);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: report.expect, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (EXPECT_BROKEN) { if (!failed.some(c => c.box === 'agents')) process.exitCode = 1; }
  else if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
