'use strict';
// humanitylabs-org/wizard-ux#3055 in a real browser: the paused reply capsule (switch wizard/paused-reply-capsule, off by
// default). The phone shell (index.html?phone, fake microphone) on a made-up box (synthetic routes, every write kept in
// memory): a full-screen thread, scrolled to its end, a take started on the corner orb and paused.
//   closed  one capsule (pause glyph, the take's time, the real orb in its right end); no timer bubble, tip or fan;
//           right edge with Mark done, 16 px above its row (or centred on the last Reply row without one); 44 px
//           targets; Copy / Share / Reply, Snooze / Mark done and the message bar stay where they were and clear of it.
//   open    a tap on the capsule: capsule unmoved, take still paused at the same time; a scrim over the thread (not the
//           message bar); Cancel, Resume, Attach on a quarter arc (radius ~168, 48/51/48 px, labels under them, opaque);
//           a tap on Mark done under the scrim only closes the fan; Back closes only the fan; Attach opens the picker
//           and keeps the take paused; Resume carries on; Cancel ends it and sends nothing; the orb sends (closed + open).
// Cases: a host-profile, container and restricted agent's thread next to the main one; Nebula and obsidian-light at 393 and 320 px, larger type, with and without the Snooze / Mark done row, a long
// timer. QA_SWITCH=off records the off look (QA_WEB=<origin/main web> gives main's; the two files must match).
// QA_PLAYWRIGHT=<playwright> node tests/qa-paused-reply-capsule.cjs; QA_OUT=<dir> keeps the screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://paused-capsule-3055.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'paused-capsule-evidence');
const SWITCH = 'wizard/paused-reply-capsule', OFF = process.env.QA_SWITCH === 'off';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const ASK = 'Pick a colour for the desk lamp';
const row = (id, title, ask) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(now - 3e5), updatedAt: iso(now - 3e5), last_assistant_at: iso(now - 3e5), last_active: (now - 3e5) / 1000,
  message_count: 2, messageCount: 2, archived: false, preview: ask || 'Done.', ...(ask ? { wizard_attention: { state: 'needs_you', ask } } : {}) });
const ROWS = [row('qa-acts', 'Desk lamp', ASK), { ...row('qa-plain', 'Sofa notes', ''), status: 'unknown' }]; // unknown status: no Snooze / Archive row
// Routed agents' threads (host profile, container, restricted): the same thread renderer and the same orb take.
const ROUTED = { host: [row('qa-h1', 'Host lamp', ASK)], container: [row('qa-k1', 'Box lamp', ASK)], restricted: [row('qa-x1', 'Locked lamp', ASK)] };
const ALL = () => [...ROWS, ...Object.values(ROUTED).flat()];
const t0 = now / 1000 - 400;
const msgs = (id, long) => (id = id === 'qa-plain' ? id : 'qa-acts', [{ id: 11, role: 'user', content: 'Can you sort out the room?', timestamp: t0 },
  { id: 12, role: 'assistant', content: 'Here is where we are, with the long version of every step. '.repeat(long ? 40 : 2) + '\n\n' + (id === 'qa-acts' ? ASK : 'All done.'), ...(id === 'qa-acts' ? { wizard_ask: ASK, wizard_state: 'needs_you' } : {}), timestamp: t0 + 10 }]);
const cases = (process.env.QA_CASES || 'nebula:393:acts:long:host,nebula:393:acts:long:container,nebula:320:acts:long:restricted,nebula:393:acts:long,nebula:320:acts:long,obsidian-light:393:acts:long,obsidian-light:320:plain:long,nebula:393:acts:short,nebula:320:acts:larger,nebula:393:plain:long').split(',');
const ratioOk = c => { const m = /rgba?\(([^)]+)\)/.exec(c) || /color\(srgb ([^)]+)\)/.exec(c); if (!m) return false; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length < 4 || Number(p[3]) >= 0.99; };

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = [], offLook = {};
  let failed = 0;
  try {
    for (const c of cases) {
      const [skin, w, rows, type, agent = ''] = c.split(':'), W = Number(w), sid = agent ? ROUTED[agent][0].id : rows === 'acts' ? 'qa-acts' : 'qa-plain', entry = { case: c, writes: [], errors: [], checks: [] };
      report.push(entry);
      const ok = (cond, name, extra) => { entry.checks.push((cond ? 'PASS ' : 'FAIL ') + name + (cond || extra === undefined ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };
      const context = await browser.newContext({ viewport: { width: W, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', permissions: ['microphone'], reducedMotion: 'reduce',
        userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', s => s.close());
        await context.addInitScript(({ skin, mix, type }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.voiceTipSeen': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
          window.__qaPick = 0; const click = HTMLInputElement.prototype.click;
          HTMLInputElement.prototype.click = function () { if (this.type === 'file') { window.__qaPick++; return; } return click.call(this); };
        }, { skin, mix: OFF ? {} : { [SWITCH]: true }, type });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, m = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(m)) {
            if (!/thread-seen|ui-preferences/.test(p)) entry.writes.push(m + ' ' + p + (u.search || '') + ' ' + (q.headers()['x-file-name'] || q.headers()['x-wizard-file'] || '') + ' ' + String(q.postData() || '').slice(0, 80).replace(/[^ -~]/g, '.'));
            if (/\/transcribe$/.test(p)) return r.fulfill({ json: { text: 'qa reply', ms: 5 } });
            if (/\/route$/.test(p)) return r.fulfill({ json: { cmd: { route: 'agent' }, ms: 5 } });
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? { migrations: { 'launcher-seed-v1': true } } : { ok: true, accepted: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: {} });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          // (model options: the fixture's own answer)
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
          const mm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (mm) { const s = ALL().find(x => x.id === decodeURIComponent(mm[1])); if (!s) return r.fulfill({ status: 404, json: {} }); return r.fulfill({ json: mm[2] ? { messages: msgs(s.id, type !== 'short') } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 60000 });
        if (type === 'larger') await page.evaluate(() => window.WosSkin?.setTextSize?.('larger'));
        await page.evaluate(id => __wos.openWizardThread(id), sid); await nap(1200);
        await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(1200);
        await page.evaluate(() => { const s = document.querySelector('.win.full .ch-msgs'); if (s) s.scrollTop = 1e6; }); await nap(500);
        const shot = name => page.screenshot({ path: path.join(out, `${OFF ? 'off-' : ''}${c.replace(/:/g, '-')}-${name}.png`) });
        const look = () => page.evaluate(() => {
          const shown = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && Number(getComputedStyle(n).opacity) > 0.05;
          const box = n => { if (!n) return null; const b = n.getBoundingClientRect(); return { l: Math.round(b.left * 10) / 10, t: Math.round(b.top * 10) / 10, r: Math.round(b.right * 10) / 10, b: Math.round(b.bottom * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
          const sc = document.querySelector('.win.full .ch-msgs'), acts = [...(sc?.querySelectorAll('.ch-tacts') || [])].filter(shown).pop();
          const last = [...(sc?.querySelectorAll('.msg') || [])].pop(), meta = last?.querySelector('.mmeta');
          const cap = document.getElementById('recCap'), arcs = ['arcCancel', 'arcPause', 'arcAttach'].map(id => document.getElementById(id));
          const scrim = document.querySelector('.rec-scrim');
          return { voice: __wos.voice, timer: document.getElementById('timer').textContent, cls: document.getElementById('device').className,
            cap: shown(cap) ? { ...box(cap), text: cap.textContent.trim(), label: cap.getAttribute('aria-label'), expanded: cap.getAttribute('aria-expanded'), bg: getComputedStyle(cap).backgroundColor } : null,
            orb: box(document.getElementById('orbWrap')), markDone: box(acts?.querySelector('[data-chmarkdone]')), acts: box(acts), compose: box(document.querySelector('.win.full .ch-compose')),
            metaBox: box(meta), metaBtns: meta ? [...meta.querySelectorAll('button, time, span')].filter(shown).map(box) : [], reply: box(meta?.querySelector('[data-mquote]')),
            timerShown: shown(document.getElementById('timer')), tipShown: shown(document.getElementById('voiceDestination')),
            arcs: arcs.map(a => shown(a) ? { ...box(a), label: a.querySelector('small')?.textContent.trim(), labelBox: box(a.querySelector('small')), bg: getComputedStyle(a).backgroundColor, bgImg: getComputedStyle(a).backgroundImage } : null),
            scrim: shown(scrim) ? { ...box(scrim), filter: getComputedStyle(scrim).backdropFilter } : null, picks: window.__qaPick, back: (window.__backLog || []).slice(-1)[0] || '' };
        });
        const hit = (x, y) => page.evaluate(([x, y]) => { const n = document.elementFromPoint(x, y); return n?.closest('#recCap') ? 'cap' : n?.closest('#orbWrap') ? 'orb' : n?.closest('.arc')?.id || n?.className?.toString?.() || ''; }, [x, y]);
        const tap = async b => { await page.touchscreen.tap(b.l + b.w / 2, b.t + b.h / 2); await nap(600); };
        const startPaused = async () => {
          const o = (await look()).orb; await tap(o);
          await page.waitForFunction(() => __wos.voice === 'listen', null, { timeout: 10000 }).catch(() => {}); await nap(1300);
          await page.evaluate(() => document.getElementById('arcPause').click()); await nap(800);
        };
        const before = await look(); await shot('0-thread');
        if (agent) ok(await page.evaluate(id => !!document.querySelector('.win.full .ch-thread .ch-msgs') && [...document.querySelectorAll('.win.full .ch-head')].some(h => /lamp/i.test(h.textContent)) && __wos.wins[__wos.desks[__wos.idx].focus]?.thread === id, sid), `the ${agent} agent's thread is open full screen`);
        await startPaused();
        const P = await look(); await shot('1-paused');
        ok(P.voice === 'paused', 'the take is paused', P.voice);
        if (OFF) {
          ok(!P.cap && !/rec-cap/.test(P.cls), 'switch off: no capsule', P.cls);
          offLook[c] = { orb: P.orb, timerShown: P.timerShown, tipShown: P.tipShown, arcs: P.arcs.map(a => a && { l: a.l, t: a.t, w: a.w, label: a.label }), markDone: P.markDone, compose: P.compose, reply: P.reply };
          continue;
        }
        // Closed.
        ok(!!P.cap, 'one capsule shows', P.cls);
        if (!P.cap) continue;
        ok(/^\d+:\d\d$/.test(P.cap.text) && P.cap.text === P.timer, 'the capsule shows the take\'s own time', [P.cap.text, P.timer]);
        ok(/paused at/i.test(P.cap.label || '') && P.cap.expanded === 'false', 'the capsule is labelled for screen readers and says it is closed', P.cap.label);
        ok(!P.timerShown && !P.tipShown, 'no timer bubble or destination tip beside it', [P.timerShown, P.tipShown]);
        ok(P.arcs.every(a => !a), 'the fan is folded away', P.arcs);
        ok(P.cap.h >= 33 && P.cap.h <= 35 && (type !== 'short' && type !== 'long' || (P.cap.w >= 100 && P.cap.w <= 118)), 'about 108 x 34', [P.cap.w, P.cap.h]);
        ok(ratioOk(P.cap.bg), 'the capsule is opaque', P.cap.bg);
        ok(P.orb.l >= P.cap.l + P.cap.w / 2 && P.orb.r <= P.cap.r + 1 && P.orb.t >= P.cap.t - 1 && P.orb.b <= P.cap.b + 1, 'the real orb sits in the capsule\'s right end', [P.orb, P.cap]);
        ok(await hit(P.orb.l + P.orb.w / 2, P.orb.t + P.orb.h / 2 - 21) === 'orb' && await hit(P.orb.l + P.orb.w / 2, P.orb.t + P.orb.h / 2 + 20) === 'orb', 'the orb keeps a 44 px target');
        const capHit = [await hit(P.cap.l + 20, P.cap.t - 4), await hit(P.cap.l + 20, P.cap.b + 4)];
        ok(capHit.every(h => h === 'cap'), 'the capsule has a 44 px target', capHit);
        if (P.markDone) {
          ok(Math.abs(P.cap.r - P.markDone.r) <= 1, 'right-aligned with Mark done', [P.cap.r, P.markDone.r]);
          ok(Math.abs(P.acts.t - P.cap.b - 16) <= 1, '16 px from the capsule\'s bottom edge to the Snooze / Mark done row', P.acts.t - P.cap.b);
          ok(Math.abs(P.markDone.t - before.markDone.t) <= 0.5 && Math.abs(P.markDone.l - before.markDone.l) <= 0.5, 'Snooze / Mark done stays in place', [before.markDone, P.markDone]);
        } else if (P.acts) ok(Math.abs(P.acts.t - P.cap.b - 16) <= 1 && Math.abs(P.cap.r - P.acts.r) <= 1, '16 px above the thread\'s action row, right-aligned with it', [P.acts, P.cap]);
        else if (P.metaBox) ok(Math.abs((P.metaBox.t + P.metaBox.b) / 2 - (P.cap.t + P.cap.b) / 2) <= 2 || Math.abs(P.compose.t - 8 - P.cap.b) <= 1, 'no action row: centred on the last Copy / Share / Reply row (held 8 px above the message bar)', [P.metaBox, P.cap, P.compose]);
        ok(Math.abs(P.compose.t - before.compose.t) <= 0.5 && P.compose.h === before.compose.h, 'the message bar stays in place', [before.compose, P.compose]);
        const overlap = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
        ok(P.metaBtns.length >= 3 && P.metaBtns.every(b => !overlap(b, P.cap)), 'time, Copy, Share and Reply stay clear of the capsule', P.metaBtns);
        ok(!overlap(P.acts, { ...P.cap, t: P.cap.t - 5, b: P.cap.b + 5 }), 'the capsule\'s target stays off the Snooze / Mark done row');
        // Open.
        await tap({ l: P.cap.l + 8, t: P.cap.t, w: 30, h: P.cap.h });
        const O = await look(); await shot('2-open');
        ok(O.voice === 'paused' && O.timer === P.timer && !entry.writes.length, 'opening keeps the take paused at the same time and sends nothing', [O.voice, O.timer, entry.writes]);
        ok(JSON.stringify([O.cap.l, O.cap.t, O.cap.w]) === JSON.stringify([P.cap.l, P.cap.t, P.cap.w]) && O.cap.expanded === 'true', 'the capsule does not move and says it is open', [P.cap, O.cap]);
        ok(!!O.scrim && O.scrim.t <= 0 && Math.abs(O.scrim.b - O.compose.t) <= 1 && /blur/.test(O.scrim.filter), 'a soft scrim covers the thread down to the message bar, not over it', [O.scrim, O.compose]);
        ok(JSON.stringify(O.compose) === JSON.stringify(P.compose), 'the message bar is unchanged');
        const [ca, re, at] = O.arcs;
        ok(ca && re && at, 'Cancel, Resume and Attach show', O.arcs);
        if (ca && re && at) {
          const oc = { x: O.orb.l + O.orb.w / 2, y: O.orb.t + O.orb.h / 2 }, cen = a => ({ x: a.l + a.w / 2, y: a.t + a.h / 2 });
          const rad = [ca, re, at].map(a => Math.hypot(cen(a).x - oc.x, cen(a).y - oc.y)), ang = [ca, re, at].map(a => Math.atan2(oc.y - cen(a).y, oc.x - cen(a).x) * 180 / Math.PI);
          ok(rad.every(r => r >= 160 && r <= 176), 'on one arc around the orb (radius ~168)', rad);
          ok(ang[0] < ang[1] && ang[1] < ang[2] && ang[0] >= 0 && ang[2] <= 95 && Math.abs((ang[1] - ang[0]) - (ang[2] - ang[1])) <= 3, 'a quarter arc above-left, evenly spaced, Cancel lowest to Attach highest', ang);
          ok([ca.w, re.w, at.w].join() === '48,51,48', '48 / 51 / 48 px discs', [ca.w, re.w, at.w]);
          ok([ca, re, at].every(a => a.l >= 0 && a.t >= 0), 'every button on screen');
          ok([ca.label, re.label, at.label].join() === 'Cancel,Resume,Attach', 'sentence-case labels', [ca.label, re.label, at.label]);
          ok([ca, re, at].every(a => a.labelBox.t >= a.b && Math.abs((a.labelBox.l + a.labelBox.r) / 2 - (a.l + a.r) / 2) <= 2), 'each label centred under its disc');
          ok(ratioOk(ca.bg) && ratioOk(at.bg) && /gradient/.test(re.bgImg), 'opaque discs, Resume filled', [ca.bg, at.bg, re.bgImg]);
        }
        // A tap on Mark done under the scrim only closes the fan.
        if (P.markDone) {
          await tap(P.markDone); const T = await look();
          ok(!T.scrim && T.cap && T.cap.expanded === 'false' && T.voice === 'paused' && !entry.writes.some(x => /thread-done|sessions/.test(x)), 'a tap on Mark done under the fan only closes the fan', [T.voice, entry.writes]);
        } else { await tap({ l: 20, t: 200, w: 10, h: 10 }); const T = await look(); ok(!T.scrim && T.voice === 'paused', 'an outside tap only closes the fan', T.voice); }
        // Back closes only the fan.
        await tap({ l: P.cap.l + 8, t: P.cap.t, w: 30, h: P.cap.h });
        await page.evaluate(() => __wos.onBack()); await nap(500); let B = await look();
        ok(B.back === 'rec-fan' && !B.scrim && B.voice === 'paused' && /orb-corner/.test(B.cls) && B.timer === P.timer, 'Back closes only the fan; the thread and the paused take stay', [B.back, B.voice, B.timer]);
        // Attach opens the picker and keeps the take paused.
        await tap({ l: P.cap.l + 8, t: P.cap.t, w: 30, h: P.cap.h }); B = await look();
        if (B.arcs[2]) { await tap(B.arcs[2]); B = await look(); ok(B.picks >= 1 && B.voice === 'paused', 'Attach opens the file picker and the take stays paused', [B.picks, B.voice]); }
        await page.evaluate(() => __wos.onBack()); await nap(400);
        // Resume carries on; pausing again folds it back with the time kept.
        await tap({ l: P.cap.l + 8, t: P.cap.t, w: 30, h: P.cap.h }); B = await look();
        if (B.arcs[1]) { await tap(B.arcs[1]); await nap(1300); B = await look(); ok(B.voice === 'listen' && !B.cap, 'Resume carries on recording', B.voice); }
        await page.evaluate(() => document.getElementById('arcPause').click()); await nap(700); B = await look();
        ok(B.voice === 'paused' && !!B.cap && B.cap.text >= P.cap.text, 'pausing again shows the capsule with the time carried on', [B.cap?.text, P.cap.text]);
        // A multi-line draft grows the message bar: the capsule moves up with the rows and never covers the bar.
        const ta = page.locator('.win.full .ch-compose textarea').first();
        if (await ta.count()) {
          await ta.evaluate(t => { t.value = 'one\ntwo\nthree\nfour'; t.dispatchEvent(new Event('input', { bubbles: true })); }); await nap(700);
          const G = await look();
          ok(G.compose.h > P.compose.h && G.cap && G.cap.b <= G.compose.t - 8, 'a taller message bar moves the capsule up, never over the bar', [P.compose, G.compose, G.cap]);
          await ta.evaluate(t => { t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); t.blur(); }); await nap(700);
          const H = await look();
          ok(H.cap && Math.abs(H.cap.t - P.cap.t) <= 3 && H.voice === 'paused', 'clearing it brings the capsule back (the bar keeps a pixel or two after a draft, as on main)', [P.cap, H.cap]);
        }
        // A long take: the capsule widens and the Reply row still stays clear.
        await page.evaluate(() => { const t = document.getElementById('timer'), d = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent'); Object.defineProperty(t, 'textContent', { configurable: true, get() { return d.get.call(this); }, set() { d.set.call(this, '12:34'); } }); t.textContent = ''; }); await nap(600); B = await look(); await shot('3-long-timer');
        ok(B.cap.text === '12:34' && B.metaBtns.every(b => !overlap(b, B.cap)) && B.cap.l > 0, 'a long timer fits and nothing overlaps', [B.cap, B.metaBtns, await page.evaluate(() => { const m = [...document.querySelectorAll('.win.full .ch-msgs .msg .mmeta')].pop(); return [document.getElementById('device').style.cssText, m && getComputedStyle(m).paddingRight, m && getComputedStyle(m).display, m && m.getBoundingClientRect().right]; })]);
        // The orb keeps its gesture (James, 20 Oct: a tap on a paused take resumes it; the next tap sends), also from the open fan.
        await tap({ l: B.cap.l + 8, t: B.cap.t, w: 30, h: B.cap.h }); B = await look();
        await tap(B.orb); await nap(900); B = await look();
        ok(B.voice === 'listen' && !B.cap && !B.scrim && !entry.writes.length, 'the orb tap from the open fan resumes the take (its usual gesture), nothing sent', [B.voice, entry.writes]);
        await tap(B.orb); await nap(1500); B = await look();
        ok(B.voice !== 'listen' && B.voice !== 'paused' && entry.writes.length > 0, 'the next orb tap sends the take', [B.voice, entry.writes]);
        await page.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 15000 }).catch(() => {}); await nap(3000); // the sent take's upload lands
        // Cancel ends a new take and sends nothing.
        const sent = entry.writes.length;
        await startPaused(); B = await look();
        ok(!!B.cap, 'a new paused take shows the capsule again');
        if (B.cap) await tap({ l: B.cap.l + 8, t: B.cap.t, w: 30, h: B.cap.h }); B = await look();
        if (B.arcs[0]) { await tap(B.arcs[0]); await nap(600); B = await look(); ok(B.voice === 'idle' && !B.cap && !B.scrim && entry.writes.slice(sent).every(x => x.startsWith('POST /wizard/files/upload')), 'Cancel ends the take and sends nothing (the shell only keeps the original recording, as on main)', [B.voice, entry.writes.slice(sent)]); }
        else ok(false, 'Cancel shows');
        ok(!entry.errors.length, 'no page errors', entry.errors);
      } catch (e) { entry.checks.push('FAIL ' + (e.stack || e)); failed++; } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  for (const e of report) { console.log(`== ${e.case}`); for (const x of e.checks) console.log('  ' + x); }
  fs.writeFileSync(path.join(out, OFF ? 'off-look.json' : 'report.json'), JSON.stringify(OFF ? offLook : report, null, 1));
  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  assert.equal(failed, 0);
})().catch(e => { console.error(e); process.exit(1); });
