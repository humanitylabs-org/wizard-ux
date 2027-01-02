'use strict';
// humanitylabs-org/wizard-ux#3475 in a real browser: Reply on any message (switch wizard/reply-any-message, off by
// default). The real shells on a made-up box (synthetic routes, writes kept in memory): a chat of the main agent and of
// a host-profile, container and restricted agent, with a message sent while the agent worked.
//   on   Reply under every message; a tap shows the quote above the box (× takes it off), the sent message carries the
//        quote and the plain sentence to that agent, and a tap on a quote card goes to the quoted message, also one sent
//        while the agent worked; no message row runs off the screen.
//   off  Reply only where it was: the main agent's chats, not under a message sent while it worked.
// QA_PLAYWRIGHT=<playwright> node tests/qa-reply-any-message.cjs; QA_OUT=<dir> keeps screenshots; QA_CASES narrows.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const origin = 'https://reply-any-3475.test', prefix = '/wizard-os-home/', ID = 'wizard/reply-any-message';
const web = process.env.QA_WEB || path.resolve(__dirname, '../web'), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const agentRow = (id, label) => ({ id, label, harness: 'hermes', privacy: 'standard', is_default: id === 'hermes', status: 'running', appearance: { glyph: 'a', hue: 200 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const AGENTS = [agentRow('hermes', 'Archimedes'), agentRow('host', 'Host ops'), agentRow('container', 'Box'), agentRow('restricted', 'Locked')];
const row = id => ({ id, title: 'Lamp plans', runtime: 'direct', status: 'completed', model: 'claude-opus-4', provider: 'anthropic', updated_at: iso(now - 3e5), last_assistant_at: iso(now - 3e5), last_active: (now - 3e5) / 1000, message_count: 7, archived: false, preview: 'Done.' });
const sidOf = agent => 'qa-lamp-' + agent, t0 = now / 1000 - 900;
const steer = s => `[OUT-OF-BAND USER MESSAGE - not tool output]\n${s}\n[/OUT-OF-BAND USER MESSAGE]`;
const mark = (id, excerpt, role) => `[WIZARD_REPLY_TO_V1]${JSON.stringify({ message_id: id, item: null, excerpt, at: 0, role })}[/WIZARD_REPLY_TO_V1]`;
const MSGS = [{ id: 11, role: 'user', content: 'Which lamps could go on the desk?' }, { id: 12, role: 'assistant', content: 'Three would fit: the **green** one, the blue one and the brass one.' },
  { id: 13, role: 'user', content: 'And for the hall?' }, { id: 14, role: 'assistant', content: '', tool_calls: [{ id: 'c', function: { name: 'terminal', arguments: '{}' } }] },
  { id: 15, role: 'user', display_kind: 'steer', content: steer('Only ones with a dimmer') }, { id: 16, role: 'assistant', content: 'The tall paper one has a dimmer. ' + 'It stands by the door and lights the stairs too. '.repeat(30) },
  { id: 17, role: 'user', content: `Is it bright?\n\n${mark(15, 'Only ones with a dimmer', 'user')}` }, { id: 18, role: 'assistant', content: 'Yes, 800 lumen.' }].map((m, i) => ({ ...m, timestamp: t0 + i * 20 }));
const CASES = (process.env.QA_CASES || 'on:393:host,on:320:restricted,on:393:hermes,on:1440:container,on:900:hermes,off:393:hermes,off:393:host,off:1440:container').split(',');

(async () => {
  const browser = await chromium.launch(); let failed = 0;
  for (const c of CASES) {
    const [sw, w, agent] = c.split(':'), W = +w, on = sw === 'on', phone = W < 700, sid = sidOf(agent), sent = [], errors = [];
    const ok = (cond, name, extra) => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'} ${c} ${name}${cond || extra === undefined ? '' : ' ' + JSON.stringify(extra)}`); };
    const context = await browser.newContext({ viewport: { width: W, height: phone ? 852 : 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
    try {
      await context.routeWebSocket('**/*', s => s.close());
      await context.addInitScript(({ mix, shell }) => { if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': shell, 'wos.coached': 'true', 'wos.voiceTipSeen': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
      }, { mix: on ? { [ID]: true } : {}, shell: phone ? 'phone' : 'desktop' });
      await context.route('**/*', r => {
        const q = r.request(), u = new URL(q.url()), p = u.pathname;
        if (u.origin !== origin) return r.abort();
        if (!['GET', 'HEAD'].includes(q.method())) {
          if (/\/v1\/runs/.test(p)) { sent.push({ path: p, body: q.postDataJSON() }); return r.fulfill({ json: { run_id: 'run-qa', status: 'queued' } }); }
          return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? { migrations: { 'launcher-seed-v1': true } } : { ok: true, accepted: true } });
        }
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        if (p.startsWith(prefix)) { const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html')); return f.startsWith(path.resolve(web) + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: 'none' }); }
        if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
        if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: {} });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
        if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row(sidOf(u.searchParams.get('agent') || 'hermes'))], has_more: false } });
        const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
        if (m) return r.fulfill({ json: m[2] ? { messages: MSGS } : { session: row(m[1]) } });
        return r.fulfill({ json: ownerRead(p) });
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
      await page.waitForFunction(() => (window.__wos || window.__wux) && window.WizLive && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 60000 });
      await nap(1200);
      await page.evaluate(([id, a]) => window.__wux ? __wux.openThread(id, undefined, a) : __wos.openWizardThread(id, a), [sid, agent === 'hermes' ? '' : agent]);
      const msg = id => page.locator(`.msg[data-mid="${id}"]`).filter({ visible: true }).last(), press = l => phone ? l.tap() : l.click();
      await msg(18).waitFor({ timeout: 20000 }); await nap(1500);
      const shot = async name => { if (out) await page.screenshot({ path: path.join(out, `${c.replace(/:/g, '-')}-${name}.png`) }); };
      const seen = await page.evaluate(() => [...document.querySelectorAll('.msg.u, .msg.a')].filter(n => n.getClientRects().length).map(n => ({ text: n.querySelector('.bub').innerText.slice(0, 40), steer: n.classList.contains('steer'), reply: !!n.querySelector('[data-mquote]'), wide: [...n.querySelectorAll('.mmeta > *')].some(x => { const b = x.getBoundingClientRect(), s = n.closest('.ch-msgs').getBoundingClientRect(); return b.width && (b.left < s.left - 1 || b.right > s.right + 1); }) })));
      ok(seen.length === 7, 'the whole chat shows', seen);
      ok(seen.every(m => !m.wide), 'no message row runs off the screen', seen.filter(m => m.wide));
      const want = m => on || (agent === 'hermes' && !m.steer);
      ok(seen.every(m => m.reply === want(m)), on ? 'Reply under every message' : 'Reply only where it was', seen);
      await page.evaluate(() => document.querySelector('.msg[data-mid="12"]').scrollIntoView({ block: 'center' })); await nap(400); await shot('1-messages');
      if (on) {
        const box = () => page.evaluate(() => [...document.querySelectorAll('.ch-compose .ch-reply')].filter(n => n.getClientRects().length).map(n => n.innerText.replace(/\s+/g, ' ').trim()));
        const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
        // Tapping the quote of the message sent meanwhile goes to it.
        await press(msg(17).locator('.ch-rq-q')); await nap(1500);
        ok(await msg(15).evaluate(n => { const b = n.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), 'the quote card goes to the message sent while the agent worked');
        await ta.fill('Words already here');
        await press(msg(15).locator('[data-mquote]')); await nap(400);
        ok(/^You Only ones with a dimmer/.test((await box())[0] || ''), 'the quote shows above the box', await box()); await shot('2-quote');
        ok(await ta.inputValue() === 'Words already here', 'the words in the box stay');
        await press(page.locator('.ch-compose [data-chreplyx]').filter({ visible: true }).last()); await nap(300);
        ok(!(await box()).length && await ta.inputValue() === 'Words already here', '× takes only the quote off');
        await page.evaluate(() => document.querySelector('.msg[data-mid="12"]').scrollIntoView({ block: 'center' })); await nap(300);
        await press(msg(12).locator('[data-mquote]')); await nap(400); await ta.fill('Go with this one');
        await press(page.locator('.ch-compose .ch-send').filter({ visible: true }).last());
        for (let i = 0; i < 40 && !sent.length; i++) await nap(200);
        const input = String(sent[0]?.body.input || '');
        ok(input.startsWith('Go with this one\n\n[WIZARD_REPLY_TO_V1]{"message_id":"12"') && input.includes('Replying to your earlier message: "Three would fit: the green one, the blue one and the brass one.".'), 'the agent gets the words, the quote and the plain sentence', input);
        ok((sent[0]?.body.agent || 'hermes') === agent && sent[0]?.body.session_id === sid, 'in that chat, to that agent', sent[0]?.body);
        await nap(600); await shot('3-sent');
      }
      ok(!errors.length, 'no page errors', errors);
    } catch (e) { ok(false, String(e.stack || e)); } finally { await context.close(); }
  }
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASS'); assert.equal(failed, 0);
})().catch(e => { console.error(e); process.exit(1); });
