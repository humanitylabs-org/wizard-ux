// AI chats list on the phone as two tabs, Inbox and Sent (wizard-ux issue 2483, switch wizard/inbox-sent-tabs, off by
// default). Runs the real code of web/core/chats-sent.js in vm: the pill bar's tabs, Sent's flat list and its folded
// Archived row, and the urgent alert strip, each with the switch on and off (off: today's markup, byte for byte). The
// browser proof (sizes, colours, taps, both skins) is tests/qa-inbox-sent-tabs.cjs. Synthetic rows only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { block as fnBlock, between } from './fixtures/source-slice.mjs';

const sent = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The real pill bar, Sent body, Archived row and alert strip in one context; `on` puts the switch on the page.
function part({ on, rows = [], alerts = [], shell = 'phone', pd = '' } = {}) {
  const document = { documentElement: { dataset: { shell, tweaks: on ? 'wizard/inbox-sent-tabs' : '' } } };
  const ctx = { document, window: { WizCore: {} }, esc, clip: (s, n) => String(s).slice(0, n), chatVars: { secOpen: {} },
    olderShows: () => false, stGroups: st => st.groups, stRow: g => `<a data-k="${g.key}"${g.working ? ' data-w' : ''}></a>`,
    LIVE: { searchRows: () => rows, sessionsFor: () => rows.filter(r => !r.old), agentInbox: { privateDefault: () => pd, alerts: a => alerts.filter(r => r.agent === a) } } };
  ctx.window.document = document;
  vm.createContext(ctx);
  vm.runInContext(`${between(sent, 'window.WizCore.pillBar = window.WizCore.pillBar || (() => {', '/* One top row')}
    var WizCore = window.WizCore;
    function topTabs() {}
    ${between(sent, '  const PILLS = [', '\n')}
    topTabs.pillOn = () => true; topTabs.two = () => false;
    ${between(sent, '  topTabs.pills = function', '  // After each paint of a list')}
    ${between(sent, '  const ST_ARCH', '\n')}
    ${fnBlock(sent, '  function stBody(st) {')}
    this.topTabs = topTabs; this.stBody = stBody;`, ctx);
  return ctx;
}
const GROUPS = [{ key: 'done1', working: false }, { key: 'run1', working: true }, { key: 'done2', working: false }, { key: 'run2', working: true }];
const ROWS = [{ id: 'a1', archived: true }, { id: 'a2', archived: true }, { id: 'live', archived: false }, { id: 'h', archived: true, hidden: true }, { id: 'old', archived: true, old: true }];

test('switch on: the bar is Inbox and Sent only, Sent stays lit on the Archived list; off: the three pills as today', () => {
  const on = part({ on: true }), off = part({ on: false });
  const pills = html => [...html.matchAll(/class="ch-ppill( on)?" data-chpill="([a-z]+)" aria-selected="(true|false)"/g)].map(m => m[2] + (m[3] === 'true' ? '*' : m[1] ? '+' : ''));
  assert.deepEqual(pills(on.topTabs.pills('inbox')), ['inbox*', 'sent']);
  assert.deepEqual(pills(on.topTabs.pills('sent')), ['inbox', 'sent*']);
  // Archived is under Sent: Sent is lit (+) but not the selected tab, so its tap and a swipe back both go to Sent.
  assert.deepEqual(pills(on.topTabs.pills('archived')), ['inbox', 'sent+'], 'Archived is under Sent');
  assert.deepEqual(pills(off.topTabs.pills('archived')), ['inbox', 'sent', 'archived*']);
  assert.deepEqual(pills(off.topTabs.pills('inbox')), ['inbox*', 'sent', 'archived']);
  // The desktop's AI apps pane never takes it.
  assert.deepEqual(pills(part({ on: true, shell: 'desktop' }).topTabs.pills('inbox')), ['inbox*', 'sent', 'archived']);
});

test('switch on: Sent is one flat list, working chats first, then one folded Archived row with the archived count', () => {
  const html = part({ on: true, rows: ROWS }).stBody({ ok: true, rows: [{}], groups: GROUPS });
  assert.doesNotMatch(html, /data-sec="sentWorking"|data-sec="sentProcessed"|>Working<|>Done</, 'no Working or Done heading');
  assert.equal((html.match(/<section /g) || []).length, 2, 'one card and the Archived row');
  assert.deepEqual([...html.matchAll(/data-k="([a-z0-9]+)"/g)].map(m => m[1]), ['run1', 'run2', 'done1', 'done2'], 'working first, newest order kept within each');
  // The Archived row: 3 archived chats (a live row that says archived, two from the title index; hidden ones never count).
  assert.match(html, /<button type="button" class="ch-sec-h" data-chtgarch data-chfold="archived" aria-label="Archived, 3 chats"><span>Archived<\/span><small>3<\/small>/);
  assert.ok(html.endsWith('</section>'), 'the Archived row is the last thing in Sent');
  assert.doesNotMatch(html, /Archived chats aren’t listed here/, 'no Open Archived line');
  // Nothing archived: no row. An empty Sent keeps its note and the row.
  assert.doesNotMatch(part({ on: true, rows: [{ id: 'x', archived: false }] }).stBody({ ok: true, rows: [{}], groups: GROUPS }), /data-chfold/);
  const empty = part({ on: true, rows: ROWS }).stBody({ ok: true, rows: [{}], groups: [] });
  assert.match(empty, /^<div class="ch-empty">Nothing here now/); assert.match(empty, /data-chfold="archived"/);
});

test('switch off: Sent draws exactly today\u2019s Working and Done sections and the Open Archived line', () => {
  const html = part({ on: false, rows: ROWS }).stBody({ ok: true, rows: [{}], groups: GROUPS });
  assert.match(html, /^<section class="ch-sec ch-act ch-ib ch-sr ch-st open" data-sec="sentWorking">/);
  assert.match(html, /data-sec="sentProcessed"><button class="ch-sec-h" data-sectoggle="sentProcessed" aria-expanded="true"><span>Done<\/span>/);
  assert.match(html, /Archived chats aren’t listed here/); assert.doesNotMatch(html, /data-chfold/);
});

test('the urgent alert strip: only while an alert waits for the main agent; it names the newest and how many', () => {
  const at = (id, title, extra = {}) => ({ id, agent: 'hermes', title, ...extra });
  assert.equal(part({ on: true }).topTabs.alertStrip(), '', 'none waiting: no strip');
  assert.equal(part({ on: true, alerts: [{ ...at('r', 'Routed'), agent: 'box' }] }).topTabs.alertStrip(), '', 'another agent\u2019s alert: no strip');
  const one = part({ on: true, alerts: [at('a', 'Front door <unlocked>')] }).topTabs.alertStrip();
  assert.match(one, /^<button type="button" class="ch-alstrip" data-chalstrip/);
  assert.match(one, /<span class="ch-alstrip-t">Front door &lt;unlocked&gt;<\/span>/, 'escaped title');
  assert.equal((one.match(/<svg/g) || []).length, 2, 'warning icon and chevron');
  const many = part({ on: true, alerts: [at('a', 'Front door'), at('b', 'More alerts today', { collapsed: true, extra: 3 })] }).topTabs.alertStrip();
  assert.match(many, /5 urgent alerts · Front door/, 'a collapsed record counts what it holds');
  // A box whose default agent is private: its alert records keep that agent's id and still make the strip, newest first.
  const priv = part({ on: true, pd: 'private', alerts: [{ ...at('p', 'Private alert'), agent: 'private', updatedAt: 9 }, { ...at('m', 'Main alert'), updatedAt: 5 }] }).topTabs.alertStrip();
  assert.match(priv, /2 urgent alerts · Private alert/);
});
