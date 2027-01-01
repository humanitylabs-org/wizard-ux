'use strict';
// An external drive for the photos (wizard-os issue 1949, switch wizard/external-drive) in a real browser. A disposable
// synthetic transport and a stand-in owner door (store-install/_external-drive) with one drive. Phone 412x915, desktop
// 1440x900 and a narrow desktop 900x800.
//   Off: the agent's line is an app that isn't installed, as on main, and the door is never asked.
//   On: the card names the drive; Review opens the confirmation (drive, serial number, what is on it, erase warning, Mac);
//     Back closes only the sheet and nothing was approved; the first PIN waits for the drive to be unplugged and plugged
//     back in; the yes carries the ticket once; the card then shows the copy, the read-back and the end; a wrong PIN says so.
// Screens in QA_OUT: <shell>-off.png, -card, -sheet, -pin, -copying, -done.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-external-drive.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-external-drive-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const DRIVE = '53911693f9c70efe', GB = 1e9;
const MARK = `[WIZARD_ACTION_V1]{"app":"external-drive","id":"erase.photos.${DRIVE}.${Math.floor(now / 1000) - 60}"}[/WIZARD_ACTION_V1]`;
const REPLY = `Your SanDisk drive is plugged in and can be used. Tap Review to check it and confirm:\n\n${MARK}`;
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const ROW = { id: 'qa-drive', title: 'External drive', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, archived: false, preview: REPLY };
// The owner door of one box: a drive, a ticket that works once, a PIN, and a job that moves on each time it is read.
function door() {
  const drive = { id: DRIVE, name: 'SanDisk Extreme', serial_end: '949A', size: 1000 * GB, formats: ['Mac (APFS)'], can_erase: true, can_copy: false, opens_on_mac: true };
  const photos = { installed: true, readable: true, files: 1204, bytes: 9.1 * GB }, s = { asked: [], job: null, pin: '', ticket: '', plug: 0 };
  const step = { erasing: 'copying', copying: 'checking', checking: 'done' };
  s.answer = (method, query, body) => {
    s.asked.push({ method, op: body?.op || (query.get('ticket') ? 'ticket' : 'read'), body });
    if (query.get('ticket')) { s.plug++; return [200, { here: s.plug !== 1, replugged: s.plug > 1 }]; }
    if (method === 'GET') {
      const job = s.job && { ...s.job };
      if (s.job && step[s.job.phase]) s.job = { ...s.job, phase: step[s.job.phase], ...(s.job.phase === 'erasing' ? { files_done: 301, bytes_done: 2.3 * GB } : { files_done: 1204, checked: 1204 }),
        message: s.job.phase === 'checking' ? 'All 1204 photos and videos are on the drive. Every one was read back and matches. You can unplug the drive now.' : '' };
      return [200, { able: true, drives: [drive], photos, job }];
    }
    if (body.op === 'review') { s.ticket = 't' + s.asked.length; return [200, { ticket: s.ticket, action: body.action, photos, fits: !s.full, drive, serial: '0123949A', pin: s.pin ? 'enter' : 'create', inside: [{ format: 'Mac (APFS)', label: 'Old Mac', size: 999 * GB, used: null, names: [], more: 0 }, { format: 'exFAT', label: 'STUFF', size: GB, used: 0.4 * GB, names: ['Taxes', 'Trip <b>2019</b>'], more: 3 }] }]; }
    if (body.op !== 'approve' || body.ticket !== s.ticket) return [410, { error: 'expired', message: 'This confirmation is no longer valid. Open it again from the chat.' }];
    if (body.new_pin) s.pin = body.pin; else if (body.pin !== s.pin) return [403, { error: 'pin_wrong', message: 'That PIN is not right.' }];
    s.ticket = ''; s.job = { id: 'j', phase: 'erasing', action: 'erase', photos: true, drive, started: Math.floor(Date.now() / 1000), files: 1204, files_done: 0, bytes: photos.bytes, bytes_done: 0, checked: 0 };
    return [202, { job: s.job }];
  };
  return s;
}
const KINDS = [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']];
for (const [id, label] of KINDS) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const ROUTED = Object.fromEntries(KINDS.map(([id]) => [id, { ...ROW, id: 'qa-drive-' + id, title: 'Drive from ' + id }]));
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const on of [false, true]) {
      const phone = shell === 'phone', box = door(), entry = { shell, on, errors: [], refused: [] }; report.cases.push(entry);
      const size = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } }[shell];
      const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.channel.v1': 'latest', 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/external-drive': true } : {} }) })) localStorage.setItem(k, v);
        }, { shell: phone ? 'phone' : 'desktop', on });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url() }); return r.abort(); }
          if (p === prefix + 'store-install/_external-drive') { const [status, json] = box.answer(method, u.searchParams, method === 'POST' ? q.postDataJSON() : null); return r.fulfill({ status, json }); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [ROUTED[u.searchParams.get('agent')] || ROW], has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          const own = m && [ROW, ...Object.values(ROUTED)].find(x => x.id === decodeURIComponent(m[1]));
          if (m) { if (!own) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Set up my external drive and put my photos on it', timestamp: now / 1000 - 70 }, { role: 'assistant', content: REPLY, timestamp: now / 1000 - 60 }] } : { session: own } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.locator('[data-chopen="qa-drive"]').filter({ visible: true }).first().click();
        const card = page.locator('[data-action-card]').filter({ visible: true }).first(); await card.waitFor({ timeout: 15000 });
        const shot = n => page.screenshot({ path: path.join(out, `${shell}-${n}.png`) }), says = (at, words) => at.filter({ hasText: words }).waitFor({ timeout: 20000 });
        assert.doesNotMatch(await page.locator('body').innerText(), /WIZARD_ACTION/, 'the line never shows as text');
        if (!on) { await says(card, /isn’t installed on this Wizard/); await nap(800); await shot('off'); assert.deepEqual(box.asked, [], 'off: the door is never asked'); assert.deepEqual(entry.errors, []); entry.pass = true; continue; }
        await says(card, /SanDisk Extreme · 1 TB · 1,204 photos and videos/); await shot('card');
        const open = async () => { await card.locator('[data-act="xd-review"]').click(); await page.locator('dialog.xd-sheet').waitFor(); return page.locator('dialog.xd-sheet'); };
        let sheet = await open(); const text = await sheet.innerText();
        for (const words of ['Erase this drive?', 'SanDisk Extreme, 1 TB', '0123949A', 'Old Mac, Mac (APFS): can’t be read here, so it may hold files', 'Taxes, Trip <b>2019</b> and 3 more', 'Everything on this drive will be erased.', 'Will open', 'Your originals stay']) assert.ok(text.includes(words), words);
        const fit = await sheet.evaluate(n => ({ over: n.scrollWidth - n.clientWidth, right: n.getBoundingClientRect().right })); assert.ok(fit.over <= 0 && fit.right <= size.width, 'the sheet fits');
        await shot('sheet');
        if (phone) assert.ok(await page.evaluate(() => !!window.__wizardCloseOverlay())); else await page.keyboard.press('Escape');
        await sheet.waitFor({ state: 'detached' }); assert.ok(await card.isVisible(), 'Back closes only the sheet'); assert.ok(!box.asked.some(a => a.op === 'approve'));
        sheet = await open(); assert.ok(await sheet.locator('[data-xd-yes]').isDisabled(), 'no yes before the drive was plugged back in');
        await says(sheet, 'Now plug it back in.'); await says(sheet, '✓ The drive was plugged back in.');
        await sheet.locator('[data-xd="pin"]').fill('482913'); await sheet.locator('[data-xd="again"]').fill('482914'); await sheet.locator('[data-xd-yes]').click(); await says(sheet, 'The two PINs are not the same.');
        await sheet.locator('[data-xd="again"]').fill('482913'); await sheet.evaluate(n => n.scrollTo(0, n.scrollHeight)); await shot('pin');
        await sheet.locator('[data-xd-yes]').click(); await sheet.waitFor({ state: 'detached' });
        await says(card, /Copying 301 of 1,204/); await shot('copying'); await says(card, /✓ The drive is ready/); await shot('done');
        assert.deepEqual(box.asked.filter(a => a.op === 'approve').map(a => [a.body.pin, a.body.new_pin]), [['482913', true]]);
        // Agent parity: the same card and the same confirmation in a routed thread of each kind; nothing starts by itself.
        for (const [id] of KINDS) {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
          const row = page.locator(`[data-chopen="qa-drive-${id}"]`).filter({ visible: true }).first();
          if (phone && !await row.isVisible()) await page.evaluate(() => window.__wos.back?.());
          await row.click(); const routed = page.locator('[data-action-card]').filter({ visible: true }).last();
          await says(routed, /✓ The drive is ready/); box.job = { ...box.job, phase: 'stopped', message: 'Stopped.' }; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
          await says(routed, /Review again/); const before = box.asked.filter(a => a.op === 'approve').length;
          await routed.locator('[data-act="xd-review"]').click(); sheet = page.locator('dialog.xd-sheet'); await says(sheet, 'Erase this drive?'); await says(sheet, 'Owner PIN');
          await sheet.locator('[data-xd-no]').click(); await sheet.waitFor({ state: 'detached' }); assert.equal(box.asked.filter(a => a.op === 'approve').length, before);
          box.job = { ...box.job, phase: 'done', message: 'You can unplug the drive now.' }; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await says(routed, /✓ The drive is ready/);
          (entry.routed ||= []).push(id);
        }
        // A later card, with the PIN known: a wrong one says so and keeps the sheet; the box is emptied.
        box.job = { ...box.job, phase: 'failed', message: 'The drive didn’t take it.' }; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        const last = page.locator('[data-action-card]').filter({ visible: true }).last(); await says(last, /Review again/); await last.locator('[data-act="xd-review"]').click(); sheet = page.locator('dialog.xd-sheet'); await sheet.waitFor(); await sheet.locator('[data-xd="pin"]').fill('111222'); await page.keyboard.press('Enter'); await says(sheet, 'That PIN is not right.');
        assert.equal(await sheet.locator('[data-xd="pin"]').inputValue(), ''); await shot('wrong-pin');
        // Forgotten: the new PIN waits for the drive again, and the sheet keeps its own close button.
        const closers = await sheet.locator('button').count(); await sheet.locator('[data-xd-forgot]').click(); await says(sheet, 'Choose an owner PIN');
        assert.equal(await sheet.locator('button').count(), closers - 1, 'only I forgot my PIN is gone'); await sheet.locator('[data-xd-no]').click(); await sheet.waitFor({ state: 'detached' });
        // Photos that don't fit, and no PIN yet: it says so, offers no yes and waits for nothing.
        box.full = true; box.pin = ''; await last.locator('[data-act="xd-review"]').click(); await says(sheet, 'Your photos don’t fit on this drive'); const reads = box.asked.filter(a => a.op === 'ticket').length; await nap(2500);
        assert.equal(await sheet.locator('[data-xd-yes]').count(), 0); assert.equal(await sheet.locator('[data-xd-err]').innerText(), ''); assert.equal(box.asked.filter(a => a.op === 'ticket').length, reads);
        assert.deepEqual(entry.errors, [], 'browser errors'); assert.deepEqual(entry.refused.filter(x => !x.path), []); entry.pass = true;
      } catch (error) { entry.error = error.message; throw error; } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  console.log(JSON.stringify(report.cases.map(({ shell, on, pass }) => ({ shell, on, pass }))));
})().catch(e => { console.error(e); process.exit(1); });
