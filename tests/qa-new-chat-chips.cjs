'use strict';
// wizard-ux issue 1965 in a real browser (on for everyone; switch wizard/new-chat-chips removed): a new, empty chat shows a row of quick-link chips
// right above the message box, in this order: Catch me up, What's waiting on me, Plan my day. One tap sends that chip's
// prompt as the owner's message at once (no draft, no confirm), and the chips are gone once the chat has a message. A chat
// that already has messages never shows them, and a device that saved the old switch as off shows them too. Checked on the phone (412 px) and
// the AI apps desktop, in two skins. Synthetic transport only (no box is reached; writes are answered in memory).
// Issue 2150: each tap looks pressed while held, marks the tapped chip as the one sent, and shows Working within 300 ms.
// Issue 3005: the three sit on one row, tops aligned and inside the pane, at 320 and 393 px phones (phone-320, phone-393)
// and a narrow desktop pane (desktop-900), with no clipped words and no smaller type; the second reads What needs me?
// only where the full label can't fit (the wide desktop keeps every full label), and a pane resized narrow then wide
// switches the label back and forth. QA_TEXT=larger runs at the Larger text size: every chip stays whole in the pane.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the baseline instead: no chips in a new chat.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://new-chat-chips.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'new-chat-chips-evidence');
const broken = process.env.QA_EXPECT === 'broken', SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',');
const SHELLS = (process.env.QA_SHELLS || 'phone-320,phone-393,phone,desktop,desktop-900').split(',');
const VIEW = { phone: [412, 915], 'phone-320': [320, 700], 'phone-393': [393, 852], desktop: [1440, 900], 'desktop-900': [900, 800] };
const TEXT = process.env.QA_TEXT || 'default', SHORT = 'What needs me?';
const WORKING_MS = +(process.env.QA_WORKING_MS || 300); // the issue's target; raise only on a host already under heavy load
const OLD_SWITCH = 'wizard/new-chat-chips'; // removed; a saved choice for it must change nothing
const CHIPS = [['Catch me up', 'catch me up'], ['What’s waiting on me', "What's waiting on me?"], ['Plan my day', 'Plan my day']];
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [{ id: 'qa-old', title: 'Weekend plans', at: now - 6e5 }].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, preview: 'Done.' }));
const report = [];

async function setup(browser, skin, shell, staleOff) {
  const phone = shell.startsWith('phone'), [width, height] = VIEW[shell];
  const context = await browser.newContext(phone
    ? { viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width, height }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, phone, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const shell = phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : { 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps' };
    for (const [k, v] of Object.entries({ ...shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
  }, { skin, phone, mix: staleOff ? { [OLD_SWITCH]: false } : {} });
  const prefs = { migrations: { 'launcher-seed-v1': true } }, posts = [];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      let body = null; try { body = q.postDataJSON(); } catch (_) { body = q.postData(); }
      posts.push({ method, p, body });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (/\/sessions$/.test(p) || /\/chat/.test(p) || /\/runs?$/.test(p)) return r.fulfill({ json: { ok: true, id: 'qa-new', session_id: 'qa-new', sessionId: 'qa-new', run_id: 'run-1', runId: 'run-1' } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: 'Done.', timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  if (TEXT !== 'default') await page.evaluate(t => window.WosSkin.setTextSize(t), TEXT);
  await nap(800);
  return { context, page, errors, posts };
}

const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
async function openNew(page, phone) {
  if (phone) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(500); await vis(page, '.ch-fab').click(); }
  else { await page.locator('body').click({ position: { x: 900, y: 450 } }).catch(() => {}); await vis(page, '.aad-new').click(); }
  await nap(700);
  await vis(page, '.ch-compose textarea').waitFor({ timeout: 10000 });
}
// The chips shown right now, and where they sit against the visible message box.
const chips = page => page.evaluate(() => {
  const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const row = [...document.querySelectorAll('.ch-quick')].find(shown);
  const box = [...document.querySelectorAll('.ch-compose')].find(f => shown(f) && !f.closest('.ch-chan-compose'));
  if (!row) return { n: 0, labels: [] };
  const r = row.getBoundingClientRect(), b = box?.getBoundingClientRect();
  const bs = [...row.querySelectorAll('button')], pane = (row.closest('.ch-thread') || row.parentElement).getBoundingClientRect();
  const rs = bs.map(x => x.getBoundingClientRect());
  return { n: bs.length, labels: bs.map(x => x.innerText.replace(/\s+/g, ' ').trim()), fit: row.dataset.fit,
    tops: rs.map(x => Math.round(x.top)), oneRow: Math.max(...rs.map(x => x.top)) - Math.min(...rs.map(x => x.top)) <= 1,
    inPane: rs.every(x => x.left >= pane.left - 0.5 && x.right <= pane.right + 0.5 && x.left >= -0.5 && x.right <= innerWidth + 0.5),
    whole: row.scrollWidth <= row.clientWidth + 1 && bs.every(x => x.scrollWidth <= x.clientWidth + 1),
    font: bs.map(x => getComputedStyle(x).fontSize), rootFont: getComputedStyle(document.documentElement).fontSize, prompts: [...row.querySelectorAll('button')].map(x => x.dataset.chquick),
    aboveBox: !!b && r.bottom <= b.top + 1 && b.top - r.bottom < 40, minH: Math.min(...[...row.querySelectorAll('button')].map(x => x.getBoundingClientRect().height)) };
});
// A tap with a held press (wizard-ux issue 2150): its pressed look against a resting chip, whether the tapped chip is marked
// as the one sent right after the shell's click handler, and from the click how many ms until the owner's bubble and the
// thread's live Working row first paint (sampled every frame).
async function tapTimed(page, sel) {
  const btn = vis(page, sel), box = await btn.boundingBox();
  const look = b => { const c = getComputedStyle(b); return [c.backgroundColor, c.borderColor, c.transform].join('|'); };
  await page.evaluate(() => {
    const shown = el => !!el && el.getClientRects().length > 0, T = window.__qaTap = { click: 0, bubble: -1, working: -1, picked: false };
    addEventListener('click', e => { const b = e.target.closest?.('[data-chquick]'); if (b) { T.click = performance.now(); T.picked = b.getAttribute('aria-busy') === 'true'; } }, { once: true });
    const tick = () => {
      if (T.click) {
        const ms = Math.round(performance.now() - T.click), th = [...document.querySelectorAll('.ch-thread')].find(shown);
        if (T.bubble < 0 && [...document.querySelectorAll('.msg.u .bub')].some(shown)) T.bubble = ms;
        if (T.working < 0 && th && [...th.querySelectorAll('.ch-msgs .steps.live')].some(d => shown(d) && /Working/.test(d.textContent))) T.working = ms;
        if (ms > 1500 || (T.bubble >= 0 && T.working >= 0)) return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await nap(80);
  const rest = await btn.evaluate(look); // hovered, not pressed
  await page.mouse.down(); await nap(80);
  const held = await btn.evaluate(look);
  await page.mouse.up(); await nap(400);
  return { ...(await page.evaluate(() => window.__qaTap)), pressed: held !== rest };
}
// Issue 3005: the row as drawn, against the asks (one row, whole, in the pane, same type, full words where they fit).
function oneRow(stem, c, { wide } = {}) {
  assert.ok(c.inPane && c.whole, `${stem}: every chip whole and inside the pane (${JSON.stringify(c)})`);
  assert.ok(c.font.every(f => Math.abs(parseFloat(f) - parseFloat(c.rootFont) * 0.84375) < 0.05), `${stem}: chips keep their type size (${JSON.stringify(c)})`);
  if (TEXT !== 'default') return; // larger text: reachable is the ask, the row may wrap
  assert.ok(c.oneRow, `${stem}: three chips on one row, tops aligned (${JSON.stringify(c)})`);
  assert.deepEqual([c.labels[0], c.labels[2]], [CHIPS[0][0], CHIPS[2][0]], `${stem}: first and last keep their labels`);
  assert.ok([CHIPS[1][0], SHORT].includes(c.labels[1]), `${stem}: second reads the full or short label (${c.labels[1]})`);
  if (wide) assert.deepEqual(c.labels, CHIPS.map(x => x[0]), `${stem}: wide pane keeps every full label`);
}
const sends = posts => posts.filter(x => x.body && typeof x.body === 'object' && JSON.stringify(x.body).match(/catch me up|waiting on me|Plan my day/i));

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const shell of SHELLS) for (const staleOff of broken ? [false] : [false, true]) {
      const phone = shell.startsWith('phone');
      const stem = `${phone ? shell : shell.replace('desktop', 'ai-apps')}-${skin}${TEXT !== 'default' ? '-' + TEXT : ''}${staleOff ? '-saved-off' : ''}${broken ? '-before' : ''}`, entry = { stem }; report.push(entry);
      const { context, page, errors, posts } = await setup(browser, skin, shell, staleOff);
      try {
        await openNew(page, phone);
        entry.empty = await chips(page);
        await page.screenshot({ path: path.join(out, stem + '-1-new-chat.png') });
        if (broken) { assert.equal(entry.empty.n, 0, `${stem}: no chips`); entry.pass = true; continue; }
        assert.equal(entry.empty.n, 3, `${stem}: three chips`);
        oneRow(stem, entry.empty, { wide: shell === 'desktop' });
        // The label follows the pane's room, not the device (issue 3005): the AI apps pane made narrow, then wide again.
        if (shell === 'desktop' && !staleOff) {
          entry.resized = [];
          // 700 px leaves the thread pane about 330 px: too narrow for the full second label in any font.
          for (const [w, h, wide] of [[700, 900, false], [1440, 900, true]]) {
            await page.setViewportSize({ width: w, height: h }); await nap(500);
            const c = await chips(page); entry.resized.push({ w, labels: c.labels, fit: c.fit }); oneRow(`${stem} at ${w} px`, c, { wide });
            if (!wide && TEXT === 'default') assert.equal(c.labels[1], SHORT, `${stem} at ${w} px: the narrow pane shows the short label`);
          }
          assert.ok(entry.resized.length === 2, `${stem}: resized twice`);
        }
        assert.ok(entry.empty.aboveBox, `${stem}: chips sit right above the message box`);
        assert.ok(entry.empty.minH >= 36, `${stem}: chips are big enough to tap`);
        // Typing hides them (a tap would send the chip, not the words); clearing brings them back.
        const ta = vis(page, '.ch-compose textarea');
        await ta.fill('half a thought'); await ta.dispatchEvent('input'); await nap(200);
        entry.typing = (await chips(page)).n;
        assert.equal(entry.typing, 0, `${stem}: hidden while the box has words`);
        await ta.fill(''); await ta.dispatchEvent('input'); await nap(200);
        const back = await chips(page);
        assert.equal(back.n, 3, `${stem}: back once the box is empty`);
        oneRow(`${stem} back`, back, { wide: shell === 'desktop' });
        // Each chip in its own new chat: one tap sends its prompt as the owner's message, nothing left in the box.
        entry.taps = [];
        for (const [i, [label, prompt]] of CHIPS.entries()) {
          if (i) await openNew(page, phone);
          const before = sends(posts).length;
          const timing = await tapTimed(page, `.ch-quick button:nth-child(${i + 1})`);
          await nap(900);
          const sent = sends(posts).slice(before), left = await vis(page, '.ch-compose textarea').inputValue().catch(() => '');
          const bubble = await page.evaluate(p => [...document.querySelectorAll('.msg.u .bub')].some(b => b.getClientRects().length && b.textContent.trim() === p), prompt);
          const after = await chips(page);
          entry.taps.push({ label, sent: sent.map(x => x.p), bubble, left, chipsAfter: after.n, timing });
          // Issue 2150: the press shows on the press itself, the tapped chip stays marked as the one sent, and the new
          // thread shows the agent Working under the bubble within 300 ms of the tap.
          assert.ok(timing.pressed, `${stem}: ${label} looks pressed while held (${JSON.stringify(timing)})`);
          assert.ok(timing.picked, `${stem}: ${label} is marked as the one sent (${JSON.stringify(timing)})`);
          assert.ok(timing.bubble >= 0 && timing.working >= 0 && timing.working <= WORKING_MS, `${stem}: ${label} Working within ${WORKING_MS} ms of the tap (${JSON.stringify(timing)})`);
          assert.ok(timing.working - timing.bubble <= 50, `${stem}: ${label} Working shows with the bubble, not after it (${JSON.stringify(timing)})`);
          if (i === 0) await page.screenshot({ path: path.join(out, stem + '-2-after-tap.png') });
          assert.ok(sent.length >= 1 && sent.some(x => JSON.stringify(x.body).includes(JSON.stringify(prompt).slice(1, -1))), `${stem}: ${label} sent "${prompt}" (${JSON.stringify(sent)})`);
          assert.equal(left, '', `${stem}: ${label} left nothing in the box`);
          assert.equal(after.n, 0, `${stem}: chips gone once the chat has a message`);
        }
        // A chat that already has messages never shows them.
        if (phone) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(400); }
        await vis(page, '[data-chopen="qa-old"], [data-sid="qa-old"], .ch-row:has-text("Weekend plans"), :text("Weekend plans")').click(); await nap(900);
        entry.oldChat = (await chips(page)).n;
        assert.equal(entry.oldChat, 0, `${stem}: an old chat never shows chips`);
        assert.deepEqual(errors, [], `${stem}: no page errors`);
        entry.pass = true;
      } finally { entry.errors = errors; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
})().catch(e => { console.error(e); process.exit(1); });
