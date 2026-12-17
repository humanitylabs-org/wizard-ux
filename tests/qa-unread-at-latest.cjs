'use strict';
// humanitylabs-org/wizard-ux#3115 in a real browser (switch wizard/unread-at-latest). He reads a long reply half way,
// leaves the chat, a new reply lands there (the row turns unread) and he opens it again from the list.
//   newreply   On, desktop: it opens at the bottom with the newest reply in view. Off, or the phone: at his place.
//   late       the same, but the thread's messages still come without the new reply when it first paints; the reply
//              lands a moment later: on, desktop: it ends at the bottom with that reply in view.
//   late-scroll  like late, but he scrolls up before the reply arrives: nothing pulls him down.
//   read       no new reply (a read chat): his place, switch on or off.
//   back       he opens a link in the reply, the new reply lands, Back (Esc / header Back): his place, on or off.
//   needs      like newreply, and the chat has an open Needs you ask: on, desktop, the newest reply still wins.
//   routed     like newreply, but the chats are a routed Claude agent's (Channels on): the same as newreply.
// Shells: desktop (classic, 1440x900), narrow (classic, 900x800), aiapps (AI apps, 1440x900), phone (412x915).
// QA_CASES, QA_KINDS, QA_MODES (on,off), QA_OUT=<dir> keeps the screenshots. QA_WEB=<main>/web runs another tree.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-activity.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'unread-at-latest-evidence');
fs.mkdirSync(out, { recursive: true });
const SWITCH = 'wizard/unread-at-latest';
const AGENTS = [
  { id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
];
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const para = (n, tag) => Array.from({ length: n }, (_, i) => `${tag} ${i + 1}: the ready list needs a short look at each thread before we decide what to keep and what to close today.`).join('\n\n');
const reply = `Here is the triage.\n\n${para(10, 'Before')}\n\nOpen [Press notes](${origin}${prefix}?session=qa-b) and check the draft.\n\n${para(14, 'After')}`;
const SIZES = { desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 }, aiapps: { width: 1440, height: 900 }, phone: { width: 412, height: 915 } };
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.count || 2, messageCount: s.count || 2, archived: false, preview: s.preview || 'Done.', ...(s.attention ? { wizard_attention: s.attention } : {}) });
const cases = (process.env.QA_CASES || 'desktop,narrow,aiapps,phone').split(','), kinds = (process.env.QA_KINDS || 'newreply,late,late-scroll,read,back').split(',');
const modes = (process.env.QA_MODES || 'on,off').split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const kind of kinds) for (const mode of modes) {
      const phone = shell === 'phone', on = mode === 'on', stem = `${shell}-${kind}-${mode}`, entry = { stem, errors: [] }; report.push(entry);
      const routed = kind === 'routed', needs = kind === 'needs';
      if (kind === 'back' && shell === 'aiapps') { entry.skipped = 'AI apps has no Back into a linked thread by key'; continue; }
      const msgsA = [];
      for (let i = 0; i < 4; i++) msgsA.push({ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: now / 1000 - 9000 + i * 600 }, { role: 'assistant', content: para(4, 'Old'), timestamp: now / 1000 - 8990 + i * 600 });
      msgsA.push({ role: 'user', content: 'Triage the ready list', timestamp: now / 1000 - 400 }, { role: 'assistant', content: reply, timestamp: now / 1000 - 390 });
      const ROWS = [
        { id: 'qa-a', title: 'Ready list triage', at: now - 6 * 6e4, preview: 'Here is the triage.', count: msgsA.length, ...(needs ? { attention: { state: 'needs_you', ask: 'Pick the threads to close' } } : {}) },
        { id: 'qa-b', title: 'Press notes', at: now - 60 * 6e4, preview: 'The draft is ready.' },
        { id: 'qa-c', title: 'Weekend plans', at: now - 2 * 36e5 },
      ].map(shape);
      const CLAUDE = routed ? ROWS.filter(s => s.id === 'qa-a' || s.id === 'qa-b') : [];
      if (routed) for (const s of CLAUDE) ROWS.splice(ROWS.indexOf(s), 1);
      const ALL = () => [...ROWS, ...CLAUDE];
      const seen = { version: 1, threads: {} };
      for (const s of ALL()) seen.threads['direct:' + s.id] = { seenAt: now, updatedAt: s.updated_at, assistantActivityAt: s.updated_at, messageCount: s.message_count, status: s.status };
      let serveOld = false; // late: qa-a's messages still come without the new reply
      const context = await browser.newContext({ viewport: SIZES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on, SWITCH, routed }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic',
            'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true, ...(routed ? { 'wizard/chat-channels': true } : {}), ...(on ? { [SWITCH]: true } : {}) } }) })) localStorage.setItem(k, v);
        }, { shell, on, SWITCH, routed });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (process.env.QA_DEBUG && /qa-a|sessions/.test(u.href)) console.log('req', Date.now() % 100000, method, u.pathname + u.search);
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') { const b = q.postDataJSON() || {}; if (b.threads) Object.assign(seen.threads, b.threads); return r.fulfill({ json: { ok: true, state: seen } }); }
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: routed ? AGENTS : [] } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'oldest', channel_total: 0, view: 'list', list_version: 1 } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') === 'claude' ? CLAUDE : u.searchParams.get('agent') ? [] : ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const s = ALL().find(x => x.id === decodeURIComponent(m[1]) && (!CLAUDE.includes(x) || u.searchParams.get('agent') === 'claude')); if (!s) return r.fulfill({ status: 404, json: {} });
            if (m[2] && s.id === 'qa-a' && serveOld) { entry.oldServed = (entry.oldServed || 0) + 1; return r.fulfill({ json: { messages: msgsA.slice(0, -1) } }); }
            return r.fulfill({ json: m[2] ? { messages: s.id === 'qa-a' ? msgsA : [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 3600 }, { role: 'assistant', content: s.preview + '\n\n' + para(3, 'Note'), timestamp: now / 1000 - 3590 }] } : { session: s } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (shell === 'aiapps') { await page.mouse.move(900, 500); await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 }); await nap(2500); }
        else await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        entry.tweakOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), SWITCH);
        assert.equal(entry.tweakOn, on, `${stem}: switch state`);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        if (routed) await page.waitForFunction(() => WizLive.agentOf?.('qa-a') === 'claude', null, { timeout: 15000 });
        const H = SIZES[shell].height, mid = H / 2, X = phone ? 206 : shell === 'narrow' ? 600 : 900;
        await vis('[data-chopen="qa-a"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .bub a')].some(a => a.getClientRects().length && /Press notes/.test(a.textContent)), null, { timeout: 15000 });
        await nap(3500); // past the opening settle
        const linkY = () => page.evaluate(() => { const a = [...document.querySelectorAll('.ch-msgs .bub a')].find(x => x.getClientRects().length && /Press notes/.test(x.textContent)); return a ? Math.round(a.getBoundingClientRect().top) : null; });
        for (let i = 0; i < 40; i++) { const y = await linkY(); if (Math.abs(y - mid) < 30) break; await page.mouse.move(X, mid); await page.mouse.wheel(0, Math.max(-400, Math.min(400, y - mid))); await nap(120); }
        await nap(800);
        entry.before = await linkY();
        await page.screenshot({ path: path.join(out, `${stem}-1-reading.png`) });
        // Leave the chat: Back to the list (classic desktop: Esc; AI apps: open another chat; phone: Back), or a link (back).
        if (kind === 'back') {
          await vis('.ch-msgs .bub a:has-text("Press notes")').click();
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-head .ti b')].some(b => b.getClientRects().length && /Press notes/.test(b.textContent)), null, { timeout: 15000 });
          await nap(1200);
        } else if (shell === 'aiapps') { await vis('[data-chopen="qa-c"]').click(); await nap(1200); }
        else if (phone) { await vis('[data-chback]').click(); await nap(900); }
        else { await page.keyboard.press('Escape'); await nap(900); }
        // A new reply lands in qa-a while he is away (not for read): the row turns unread.
        // late: the list says unread, but the thread's messages come without the new reply until 1.5 s after he opens
        // it (the reply lands after the first paint).
        if (kind === 'late' || kind === 'late-scroll') serveOld = true;
        if (kind !== 'read') {
          msgsA.push({ role: 'assistant', content: 'One more thing: ' + para(3, 'Later'), timestamp: Date.now() / 1000 });
          const a = ALL().find(x => x.id === 'qa-a'); Object.assign(a, { updated_at: iso(Date.now()), updatedAt: iso(Date.now()), last_active: Date.now() / 1000, message_count: msgsA.length, messageCount: msgsA.length, preview: 'One more thing' });
          await page.evaluate(() => WizLive.refresh?.()).catch(() => {});
          await page.waitForFunction(() => !!WizLive.isNew(WizLive.session('qa-a')), null, { timeout: 15000 });
        }
        await nap(600);
        entry.unreadAtOpen = await page.evaluate(() => !!WizLive.isNew(WizLive.session('qa-a')));
        if (kind === 'back') { if (phone) await vis('[data-chback]').click(); else await page.keyboard.press('Escape'); }
        else { if (process.env.QA_DEBUG) console.log('click', Date.now() % 100000); await vis('[data-chopen="qa-a"]').click(); }
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length && /Triage the ready list/.test(n.textContent)), null, { timeout: 15000 });
        if (kind === 'late' || kind === 'late-scroll') {
          await nap(700); entry.paintedBefore = await page.evaluate(() => [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length && /Press notes/.test(n.textContent) && !/One more thing/.test(n.textContent)));
        }
        if (kind === 'late-scroll') {
          await page.mouse.move(X, mid); await page.mouse.wheel(0, -500); await nap(900); entry.scrolledTo = await linkY();
        }
        if (kind === 'late' || kind === 'late-scroll') {
          await nap(kind === 'late' ? 800 : 200); serveOld = false;
          const a = ALL().find(x => x.id === 'qa-a'), t = Date.now(); Object.assign(a, { updated_at: iso(t), updatedAt: iso(t), last_active: t / 1000 });
          await page.evaluate(() => WizLive.refresh?.()).catch(() => {});
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length && /One more thing/.test(n.textContent)), null, { timeout: 15000 }).catch(() => { entry.neverArrived = true; });
        }
        // Where it rests: the gap to the end of the thread's scroller, the newest reply on screen, the old reading spot.
        const where = () => page.evaluate(() => {
          const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length); if (!nb) return null;
          let s = nb; while (s && s !== document.documentElement && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
          s = s || document.scrollingElement;
          const last = [...nb.querySelectorAll('.msg.a')].filter(n => n.getClientRects().length).pop();
          const a = [...nb.querySelectorAll('.bub a')].find(x => x.getClientRects().length && /Press notes/.test(x.textContent));
          const r = last?.getBoundingClientRect();
          return { gap: Math.round(s.scrollHeight - s.scrollTop - s.clientHeight), newest: !!last && /One more thing/.test(last.textContent), newestTop: r ? Math.round(r.top) : null, newestBottom: r ? Math.round(r.bottom) : null, link: a ? Math.round(a.getBoundingClientRect().top) : null, vh: innerHeight };
        });
        entry.samples = []; for (let i = 0; i < 12; i++) { entry.samples.push(await where()); await nap(400); }
        await page.screenshot({ path: path.join(out, `${stem}-2-open.png`) });
        const last = entry.samples.at(-1), desk = !phone;
        const atBottom = last && last.newest && last.gap <= 4 && last.newestBottom <= last.vh && last.newestBottom > 0;
        const atPlace = last && last.link != null && Math.abs(last.link - entry.before) <= 24;
        if (kind === 'read') entry.ok = atPlace;
        else if (kind === 'back') entry.ok = atPlace && entry.unreadAtOpen;
        else if (kind === 'late-scroll') entry.ok = on && desk ? !atBottom && last.link != null && Math.abs(last.link - entry.scrolledTo) <= 24 && entry.paintedBefore : atPlace || (last.link != null && Math.abs(last.link - entry.scrolledTo) <= 24);
        else entry.ok = entry.unreadAtOpen && (on && desk ? atBottom : atPlace);
        if (kind === 'late' || kind === 'late-scroll') entry.ok = entry.ok && entry.oldServed > 0 && entry.paintedBefore && !entry.neverArrived;
        if (entry.errors.length) entry.ok = false;
      } catch (e) { entry.ok = false; entry.errors.push(String(e.message || e)); } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.skipped ? 'SKIP ' + e.skipped : e.ok ? 'OK' : 'FAIL', e.before, '->', JSON.stringify(e.samples?.at(-1)), e.errors.join(' | ').slice(0, 300));
  }
  const bad = report.filter(e => !e.skipped && !e.ok).map(e => e.stem);
  assert.deepEqual(bad, [], 'cases that failed');
})().catch(e => { console.error(e); process.exit(1); });
