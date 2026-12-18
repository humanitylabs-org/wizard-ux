'use strict';
// wizard-ux issue 3130 (James, 18 Dec 2026): "when I use the blue speech-to-text orb and it pastes in the box, the cursor
// is at the end of what I just pasted, but my viewport stays at the beginning." After any dictation insert the field
// shows the caret: in the chat composer (phone orb, the native dictation bridge, the desktop shell wide and narrow) and
// in an app's textarea, input and contenteditable field (same-origin and sandboxed by the browser boundary).
// A caret in the middle of a long draft keeps its own line in view (no jump to the bottom); the person scrolling right
// after the insert is never fought.
// Real phone shell / desktop shell in headless Chromium with a fake microphone, on the made-up box and apps of
// tests/qa-app-orb-chats.cjs (synthetic routes only, never a live API). QA_EXPECT=broken (with QA_WEB=<main>/web)
// asserts the parent build leaves the caret out of view. QA_OUT=<dir> saves shots.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, NOTES, SEARCH, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const out = process.env.QA_OUT || '', broken = process.env.QA_EXPECT === 'broken';
const SAID = 'Add a dentist appointment next Tuesday at nine';
const DRAFT = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of my long draft about the trip.`).join('\n');
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
const only = (process.env.QA_CASES || '').split(',').filter(Boolean), want = n => !only.length || only.includes(n);

// Is the caret on screen inside its field? Measured here on its own (not with the shell's code): a hidden copy of the
// field holding the text up to the caret gives the caret line's top; a contenteditable uses the selection's rectangle.
const caretSeen = (fr, sel) => fr.evaluate(sel => {
  const f = sel ? document.querySelector(sel) : [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop();
  if (!f) return { missing: true };
  if (f.isContentEditable) {
    const s = getSelection(), r = s.rangeCount && s.getRangeAt(0).getClientRects()[0], b = f.getBoundingClientRect();
    if (!r) return { seen: false, why: 'no caret rect' };
    return { seen: r.top >= b.top - 1 && r.bottom <= b.bottom + 1, top: Math.round(r.top), box: [Math.round(b.top), Math.round(b.bottom)], scrollTop: f.scrollTop, max: f.scrollHeight - f.clientHeight };
  }
  const cs = getComputedStyle(f), m = document.createElement('div'), mark = document.createElement('span'), input = f.tagName === 'INPUT';
  for (const k of ['font', 'letterSpacing', 'lineHeight', 'padding', 'textTransform', 'tabSize']) m.style[k] = cs[k];
  Object.assign(m.style, { position: 'absolute', visibility: 'hidden', left: '-9999px', top: 0, boxSizing: 'border-box', border: 0, width: f.clientWidth + 'px', whiteSpace: input ? 'pre' : 'pre-wrap', overflowWrap: 'break-word' });
  m.textContent = f.value.slice(0, f.selectionEnd); mark.textContent = '|'; m.append(mark); document.body.append(m);
  const top = mark.offsetTop, left = mark.offsetLeft, h = mark.offsetHeight; m.remove();
  const seen = input ? left >= f.scrollLeft - 1 && left <= f.scrollLeft + f.clientWidth + 1 : top >= f.scrollTop - 1 && top + h <= f.scrollTop + f.clientHeight + 2;
  return { seen, caret: f.selectionEnd, len: f.value.length, top, left, scrollTop: Math.round(f.scrollTop), scrollLeft: Math.round(f.scrollLeft), max: f.scrollHeight - f.clientHeight, client: f.clientHeight };
}, sel);
// The draft in the field, the caret at `at` (end or the 3rd line), scrolled to `scroll` (top or bottom), as a person
// who scrolled away leaves it.
const prepare = (fr, sel, { at, scroll, rich }) => fr.evaluate(({ sel, at, scroll, rich, DRAFT }) => {
  const f = sel ? document.querySelector(sel) : [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop();
  f.focus();
  if (rich) {
    f.innerHTML = DRAFT.split('\n').map(l => `<div>${l}</div>`).join('');
    const line = at === 'end' ? f.lastChild : f.children[2], r = document.createRange();
    r.selectNodeContents(line); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r);
  } else {
    f.value = f.tagName === 'INPUT' ? DRAFT.replace(/\n/g, ' ') : DRAFT;
    f.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const n = at === 'end' ? f.value.length : f.value.indexOf('\n', f.value.indexOf('\n', f.value.indexOf('\n') + 1) + 1);
    f.setSelectionRange(n, n);
  }
  f.scrollTop = scroll === 'top' ? 0 : f.scrollHeight; f.scrollLeft = scroll === 'top' ? 0 : f.scrollWidth;
}, { sel, at, scroll, rich, DRAFT });
const value = (fr, sel) => fr.evaluate(sel => { const f = sel ? document.querySelector(sel) : [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop(); return f.isContentEditable ? f.textContent : f.value; }, sel);
const waitWords = async (fr, sel, n) => { const end = Date.now() + 15000; while (Date.now() < end) { const v = await value(fr, sel); if (v.split(SAID).length - 1 > n) return true; await nap(150); } return false; };

const fails = [], seen = [];
function judge(tag, r, { mid }) {
  console.log(tag, JSON.stringify(r));
  const bad = !r.seen || (mid && r.max > 0 && r.scrollTop >= r.max - 1 && !r.left);
  seen.push({ tag, ok: !bad });
  if (bad) fails.push(`${tag}: ${!r.seen ? 'the caret is out of view' : 'jumped to the bottom'} ${JSON.stringify(r)}`);
}

async function phoneShell(b, tag, run) {
  const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {}, said: SAID };
  const ctx = await context(b, { skin: 'nebula', entry: e });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', x => errs.push(String(x)));
  await p.setViewportSize({ width: 412, height: 892 });
  await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
  await p.waitForFunction(() => window.__wos && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
  await p.evaluate(() => { __wos.closeSheets?.(true); __wos.openSheet('inbox'); }); await nap(1000);
  await p.locator('[data-chopen="qa-chat-1"]').filter({ visible: true }).first().click(); await nap(2000);
  try { await run(p, e); } finally { assert.deepEqual(errs, [], `${tag}: no page errors`); await ctx.close(); }
}
async function orbTake(p) { await p.locator('#orbWrap').tap(); await nap(2200); await p.locator('#orbWrap').tap(); }

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    // 1-2. The phone shell's chat composer, dictated with the blue orb: caret at the end, and in the 3rd line.
    for (const [at, scroll] of [['end', 'top'], ['mid', 'top']]) {
      const tag = `phone-composer-orb-${at}`; if (!want(tag)) continue;
      await phoneShell(b, tag, async (p, e) => {
        await p.locator('.ch-compose textarea').filter({ visible: true }).last().tap(); await nap(500);
        await prepare(p, null, { at, scroll }); await nap(300);
        await shot(p, `${tag}-1-before`);
        const field = await p.evaluate(() => document.getElementById('device').classList.contains('field-dictation'));
        assert.equal(field, true, `${tag}: the orb is in dictation (blue) mode over the composer`);
        await orbTake(p);
        assert.ok(await waitWords(p, null, 0), `${tag}: the words landed`); await nap(900);
        await shot(p, `${tag}-2-after`);
        judge(tag, await caretSeen(p, null), { mid: at === 'mid' });
        assert.equal(e.runs.length, 0, `${tag}: nothing sent to the agent`);
      });
    }
    // 4. The person scrolling right after the insert keeps their scroll.
    if (want('phone-composer-scroll-after')) await phoneShell(b, 'phone-composer-scroll-after', async p => {
      await p.locator('.ch-compose textarea').filter({ visible: true }).last().tap(); await nap(500);
      await prepare(p, null, { at: 'end', scroll: 'top' });
      await orbTake(p);
      assert.ok(await waitWords(p, null, 0));
      await p.evaluate(() => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop(); t.scrollTop = 40; });
      await nap(900);
      const top = await p.evaluate(() => [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop().scrollTop);
      console.log('phone-composer-scroll-after scrollTop', top);
      if (!broken) assert.equal(top, 40, 'the person scrolled after the insert: the box stays where they put it');
    });
    // The native dictation bridge (Android/iOS shells: wizard:dictation) into the same composer (chats insertText).
    if (want('phone-composer-bridge')) await phoneShell(b, 'phone-composer-bridge', async p => {
      await p.locator('.ch-compose textarea').filter({ visible: true }).last().tap(); await nap(500);
      await prepare(p, null, { at: 'end', scroll: 'top' }); await nap(300);
      await p.evaluate(t => window.dispatchEvent(new CustomEvent('wizard:dictation', { detail: { text: t } })), SAID);
      assert.ok(await waitWords(p, null, 0), 'bridge: the words landed'); await nap(900);
      judge('phone-composer-bridge', await caretSeen(p, null), { mid: false });
    });
    // 3. App fields in an app window of the phone shell: a textarea (Calendar), an input (Search) and a contenteditable (Notes),
    // same-origin, and sandboxed by the browser boundary.
    const FIELDS = [
      { app: CAL, sel: '#qa-draft', add: '<textarea id="qa-draft" rows="3" style="position:fixed;left:12px;top:120px;width:240px;font-size:18px"></textarea>' },
      { app: SEARCH, sel: '#q' },
      { app: NOTES, sel: '#qa-note', rich: true, add: '<div id="qa-note" contenteditable="true" style="position:fixed;left:12px;top:120px;width:240px;height:120px;overflow:auto;background:#fff;color:#111;font-size:18px"></div>' },
    ];
    for (const boundary of [false, true]) for (const c of FIELDS) for (const at of c.app === SEARCH ? ['end'] : ['end', 'mid']) {
      const tag = `app-${c.app.id}${boundary ? '-boundary' : ''}-${at}`; if (!want(tag)) continue;
      const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {}, said: SAID };
      const ctx = await context(b, { skin: 'nebula', entry: e, boundary });
      const q = await ctx.newPage(); await q.setViewportSize({ width: 412, height: 892 });
      await q.goto(`${ORIGIN}${PREFIX}index.html?phone`);
      await q.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
      await q.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
      await q.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), c.app.id);
      await q.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), c.app.url, { timeout: 15000 }); await nap(2000);
      assert.equal(await q.evaluate(url => [...document.querySelectorAll('iframe')].find(f => f.src.includes(url)).hasAttribute('sandbox'), c.app.url), boundary, `${tag}: sandboxed only with the boundary on`);
      const fr = q.frames().find(f => { try { return new URL(f.url()).pathname.startsWith(c.app.url); } catch (_) { return false; } });
      if (c.add) await fr.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), c.add);
      await fr.locator(c.sel).tap(); await nap(700);
      await prepare(fr, c.sel, { at, scroll: 'top', rich: c.rich }); await nap(300);
      await shot(q, `${tag}-1-before`);
      assert.equal(await q.evaluate(() => document.getElementById('device').classList.contains('field-dictation')), true, `${tag}: the orb is in dictation (blue) mode over the field`);
      // The words arrive through the shell's dictation entry (the native bridge: the same focused-field insert the orb's
      // take ends in; headless Chromium's fake microphone gives the app-window recorder an empty take).
      await q.evaluate(t => window.dispatchEvent(new CustomEvent('wizard:dictation', { detail: { text: t } })), SAID);
      assert.ok(await waitWords(fr, c.sel, 0), `${tag}: the words landed`); await nap(900);
      await shot(q, `${tag}-2-after`);
      judge(tag, await caretSeen(fr, c.sel), { mid: at === 'mid' });
      if (c.rich && at === 'end' && !broken) {
        // 4. The person scrolls the note right after the words landed: it stays where they put it.
        await prepare(fr, c.sel, { at, scroll: 'top', rich: true });
        await q.evaluate(t => window.dispatchEvent(new CustomEvent('wizard:dictation', { detail: { text: t } })), SAID);
        assert.ok(await waitWords(fr, c.sel, 0)); await nap(60);
        await fr.evaluate(sel => { document.querySelector(sel).scrollTop = 50; }, c.sel); await nap(900);
        const top = await fr.evaluate(sel => document.querySelector(sel).scrollTop, c.sel);
        console.log(tag, 'scrolled after', top);
        if (top !== 50) fails.push(`${tag}: the person's scroll right after the insert was pulled back (${top})`);
      }
      await ctx.close();
    }
    // 1, 5. The desktop shell, wide and narrow (below 1100 px it shows the phone's bar): the chat composer, dictated
    // through the desktop's dictation entry (the same focused-field insert the orb and Right ⌥ use).
    for (const [w, h] of [[1440, 900], [900, 800]]) for (const at of ['end', 'mid']) {
      const tag = `desktop-${w}-composer-${at}`; if (!want(tag)) continue;
      const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {}, said: SAID };
      const desk = { newContext: o => b.newContext({ ...o, viewport: { width: w, height: h }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: undefined }) };
      const ctx = await context(desk, { skin: 'nebula', entry: e });
      await ctx.addInitScript(() => { if (window === top && !sessionStorage.getItem('qaDesk')) { sessionStorage.setItem('qaDesk', '1'); localStorage.setItem('wos.shell', 'desktop'); localStorage.setItem('wux.shell', 'desktop'); } });
      const p = await ctx.newPage(), errs = []; p.on('pageerror', x => errs.push(String(x)));
      await p.goto(`${ORIGIN}${PREFIX}desktop.html`);
      await p.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
      await p.evaluate(() => { try { window.WosWelcome?.close?.(); } catch (_) {} }); await nap(1200);
      await p.evaluate(() => __wux.openChatsList()); await nap(1000);
      await p.locator('[data-chopen="qa-chat-1"]').filter({ visible: true }).first().click(); await nap(2000);
      await p.locator('.ch-compose textarea').filter({ visible: true }).last().click(); await nap(400);
      await prepare(p, null, { at, scroll: 'top' }); await nap(300);
      await shot(p, `${tag}-1-before`);
      await p.evaluate(t => window.dispatchEvent(new CustomEvent('wizard:dictation', { detail: { text: t } })), SAID);
      assert.ok(await waitWords(p, null, 0), `${tag}: the words landed`); await nap(900);
      await shot(p, `${tag}-2-after`);
      judge(tag, await caretSeen(p, null), { mid: at === 'mid' });
      assert.deepEqual(errs, [], `${tag}: no page errors`);
      await ctx.close();
    }
    console.log(JSON.stringify(seen));
    if (broken) { assert.ok(fails.length, 'the parent build leaves the caret out of view somewhere'); console.log('ok (broken as expected): ' + fails.length + ' cases out of view'); return; }
    assert.deepEqual(fails, [], 'every dictation insert shows the caret');
    console.log(`ok: ${seen.length} dictation inserts show the caret (wizard-ux#3130)`);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
