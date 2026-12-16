'use strict';
// wizard-ux#3012 in the real shell (index.html on the phone, desktop.html on the desktop), synthetic HTTPS origin, no
// owner data, every write refused. Opens a chat's Rename sheet the way the owner does (long-press / right-click ›
// Rename) and checks Cancel is the quiet answer (no fill, readable, 44 px, focus ring) beside the one filled Save; then
// opens the shell's own confirm sheets with their real markup (Archive anyway, OS update, app Allow) in the same page.
// Sizes: phone 320 and 393 (touch), desktop 1440x900 and 900x800; skins Nebula (dark) and Light (obsidian-light).
// Run: QA_PLAYWRIGHT=<playwright> node tests/qa-confirm-pairs-shell.cjs   Optional: QA_OUT=<dir> (screenshots),
// QA_WEB=<web dir> (a main checkout for Before shots), QA_STAGE=baseline (records main's look, no quiet checks).
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const out = process.env.QA_OUT || '', baseline = process.env.QA_STAGE === 'baseline';
if (out) fs.mkdirSync(out, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web'));
const origin = 'https://pairs-3012.test', prefix = '/wizard-os-home/', id = 'synthetic-pairs';
const fails = [];
const check = (name, ok, detail) => { if (ok) console.log('ok  ', name); else { console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); fails.push(name); } };
const SHEETS = {
  archive: '<dialog class="wz-sheet osu-sheet ch-archask" data-qa3012><h2>This is waiting on you. Archive anyway?</h2><p class="osu-sheet-p">Trip plan</p><div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-qa="no">Cancel</button><button type="button" class="wz-button" data-qa="yes">Archive anyway</button></div></dialog>',
  update: '<dialog class="wz-sheet osu-sheet" data-qa3012><h2>Update WizardOS to 0.3.900?</h2><div class="osu-sheet-act"><button type="button" class="wz-button quiet osu-alt">Stop reminding me</button><button type="button" class="wz-button dismiss" data-qa="no">Cancel</button><button type="button" class="wz-button" data-qa="yes">Update now</button></div></dialog>',
  allow: '<dialog class="wz-sheet wos-allow-sheet" data-qa3012><h2>Allow Calendar?</h2><p>Calendar asks Google to:</p><ul><li>Read your events</li></ul><div class="wz-actions"><button type="button" class="wz-button dismiss" data-qa="no">Not now</button><button type="button" class="wz-button" data-qa="yes">Allow</button></div></dialog>',
};
// Shipped markup check: the shell's code really renders these classes (so the injected copies above match).
for (const [f, needle] of [['core/chats-rowacts.js', 'class="wz-button dismiss" data-archask="no"'], ['core/os-update-flow.js', 'class="wz-button dismiss" data-osu-no'], ['core/app-services.js', 'class="wz-button dismiss" data-allow-no']]) {
  if (!baseline) check(`${f} renders the dismiss role`, fs.readFileSync(path.join(web, f), 'utf8').includes(needle));
}
function measure(sel) {
  const rgb = c => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = c => { const [r, g, b] = rgb(c).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  // The nearest painted background: a colour, or the first opaque colour of a panel gradient (--wz-panel).
  const bgOf = el => { for (let n = el; n; n = n.parentElement) { const cs = getComputedStyle(n), c = cs.backgroundColor;
    const g = (cs.backgroundImage.match(/rgba?\([^)]*\)/g) || []).find(x => rgb(x)[3] === undefined || rgb(x)[3] > 0.9);
    if (g) return g; if (rgb(c)[3] !== 0 && c !== 'transparent') return c; } return 'rgb(0, 0, 0)'; };
  const one = el => { const cs = getComputedStyle(el), r = el.getBoundingClientRect(), a = lum(cs.color), b = lum(bgOf(el.parentElement));
    return { text: el.textContent.trim(), bg: cs.backgroundColor, color: cs.color, h: r.height, w: r.width, l: r.left, r: r.right, t: r.top, b: r.bottom,
      clipped: el.scrollWidth > el.clientWidth + 1 || r.right > innerWidth + 0.5 || r.left < -0.5, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }; };
  const [no, yes] = sel.map(s => document.querySelector(s));
  return { no: one(no), yes: one(yes) };
}
const clear = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
function judge(tag, m) {
  check(`${tag}: ${m.yes.text} is filled`, !clear(m.yes.bg), m.yes);
  check(`${tag}: nothing clipped`, !m.no.clipped && !m.yes.clipped, m);
  check(`${tag}: no overlap`, m.no.r <= m.yes.l + 0.5 || m.no.l >= m.yes.r - 0.5 || m.no.b <= m.yes.t + 0.5 || m.no.t >= m.yes.b - 0.5, m);
  if (baseline) return;
  check(`${tag}: ${m.no.text} has no fill`, clear(m.no.bg), m.no);
  check(`${tag}: ${m.no.text} readable (${m.no.contrast.toFixed(1)}:1)`, m.no.contrast >= 4.5, m.no);
  check(`${tag}: ${m.no.text} keeps a 44 px target`, m.no.h >= 44 - 0.5, m.no);
}

(async () => {
  const browser = await chromium.launch();
  try {
    const T = Math.floor(Date.now() / 1000) - 600;
    const row = { id, title: 'Trip plan', source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: T - 1000, last_active: T, wizard_last_user_at: T - 500, wizard_last_assistant_at: T };
    for (const [name, width, height, phone] of [['phone-320', 320, 700, true], ['phone-393', 393, 852, true], ['desktop-wide', 1440, 900, false], ['desktop-narrow', 900, 800, false]]) {
      for (const skin of ['nebula', 'obsidian-light']) for (const big of [false, true]) {
        const tag = `${skin}${big ? ' larger-text' : ''} ${name}`;
        const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', deviceScaleFactor: 2 });
        await context.routeWebSocket('**/*', ws => ws.close());
        await context.addInitScript(({ phone, skin, big }) => {
          for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.shell': phone ? 'mobile' : 'desktop', ...(big ? { 'wos.text-size.v1': 'larger' } : {}) })) localStorage.setItem(k, v);
        }, { phone, skin, big });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url());
          if (u.origin !== origin || u.pathname.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic read-only fixture' } });
          if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (u.pathname === '/wizard/v1/agents') return r.fulfill({ json: { agents: [{ id: 'hermes', is_default: true, label: 'Wizard', privacy: 'standard', status: 'running' }] } });
          if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
          if (u.pathname === `/wizard/hermes/api/sessions/${id}`) return r.fulfill({ json: row });
          if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
          if (u.pathname.startsWith(prefix)) {
            const file = path.resolve(web, u.pathname.slice(prefix.length) || 'index.html');
            if (file.startsWith(web + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return r.fulfill({ path: file });
          }
          return r.fulfill({ status: 404, body: '' });
        });
        const page = await context.newPage();
        await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
        await page.waitForFunction(() => window.WizLive?.ok && window.WosExperience && !WosExperience.state.busy, null, { timeout: 60000 });
        await page.evaluate(() => document.getElementById('wosWelcome')?.remove());
        if (phone) await page.evaluate(() => __wos.openApp(WizCore.apps('mobile').APPS.find(a => a.id === 'wizard')));
        const selector = phone ? `.ch-row[data-chopen="${id}"]` : `.aad-chan .ch-row[data-chopen="${id}"]`;
        await page.locator(selector).first().waitFor({ state: 'visible', timeout: 30000 });
        if (phone) await page.locator(selector).first().dispatchEvent('contextmenu'); else await page.locator(selector).first().click({ button: 'right' });
        await page.getByRole('button', { name: 'Rename', exact: true }).or(page.getByRole('menuitem', { name: 'Rename', exact: true })).click();
        await page.locator('.ch-rename-b [data-rncancel]').waitFor({ state: 'visible' });
        await page.mouse.move(1, 1); await page.waitForTimeout(400);
        judge(`${tag} rename sheet`, await page.evaluate(measure, ['.ch-rename-b [data-rncancel]', '.ch-rename-b .go']));
        if (out && !big) await page.screenshot({ path: path.join(out, `${baseline ? 'before' : 'after'}-rename-${skin}-${name}.png`) });
        if (!phone && !baseline) {
          await page.locator('.ch-rename-b [data-rncancel]').focus();
          await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
          const ring = await page.evaluate(() => { const a = document.activeElement, cs = getComputedStyle(a); return [a.matches('[data-rncancel]'), cs.outlineStyle, cs.outlineWidth]; });
          check(`${tag} rename sheet: keyboard focus on Cancel shows a ring`, ring[0] && ring[1] !== 'none' && parseFloat(ring[2]) >= 2, ring);
        }
        await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
        for (const [k, html] of Object.entries(SHEETS)) {
          await page.evaluate(html => { document.querySelectorAll('[data-qa3012]').forEach(d => d.remove()); document.body.insertAdjacentHTML('beforeend', html); document.querySelector('[data-qa3012]').showModal(); }, html);
          await page.mouse.move(1, 1); await page.waitForTimeout(150); // no hover left over from the last tap
          judge(`${tag} ${k} sheet`, await page.evaluate(measure, ['[data-qa3012] [data-qa="no"]', '[data-qa3012] [data-qa="yes"]']));
          if (out && !big && (k === 'archive' || name === 'phone-393')) await page.screenshot({ path: path.join(out, `${baseline ? 'before' : 'after'}-${k}-${skin}-${name}.png`) });
        }
        await context.close();
      }
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} FAILED` : 'PASS: shell confirm pairs');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
