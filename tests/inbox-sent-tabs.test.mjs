// AI chats list on the phone as two tabs, Inbox and Sent (wizard-ux issue 2483, on for everyone since its switch
// wizard/inbox-sent-tabs went). Runs the real code of web/core/chats-sent.js in vm: the pill bar's tabs, Sent's flat
// list and its folded Archived row, and the urgent alert strip. The browser proof (sizes, colours, taps, both skins)
// is tests/qa-inbox-sent-tabs.cjs. Synthetic rows only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { block as fnBlock, between } from './fixtures/source-slice.mjs';

const sent = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The real pill bar, Sent body, Archived row and alert strip in one context.
function part({ rows = [], alerts = [], shell = 'phone', pd = '', two = false, channels = [] } = {}) {
  const document = { documentElement: { dataset: { shell } } };
  const ctx = { document, two, window: { WizCore: {} }, esc, clip: (s, n) => String(s).slice(0, n), chatVars: { secOpen: {} },
    olderShows: () => false, stGroups: st => st.groups, stRow: g => `<a data-k="${g.key}"${g.working ? ' data-w' : ''}></a>`,
    LIVE: { searchRows: () => rows, sessionsFor: () => rows.filter(r => !r.old), agentInbox: { privateDefault: () => pd, alertState: () => ({ records: alerts }), alerts: a => alerts.filter(r => r.agent === a) }, session: id => (id === 'chat1' ? { id } : null), chanStore: { state: () => ({ channels }) } },
    went: [], elOf: () => null, closeRowSheet() {}, csGo: (w, to) => ctx.went.push('list ' + to), openChat: (w, id) => ctx.went.push('chat ' + id), toast: (i, t) => ctx.went.push(t) };
  ctx.window.WizLinks = { follow: (src, link) => { ctx.went.push(link); return true; } };
  ctx.window.document = document;
  vm.createContext(ctx);
  vm.runInContext(`${between(sent, 'window.WizCore.pillBar = window.WizCore.pillBar || (() => {', 'window.WizCore.chatsParts.sent')}
    var WizCore = window.WizCore;
    function topTabs() {}
    ${between(sent, '  const PILLS = [', '\n')}
    topTabs.pillOn = () => true; topTabs.two = () => two;
    ${between(sent, '  const TWO_SIDES = ', '\n')}
    const tagsWord = () => 'Folders';
    ${between(sent, '  topTabs.pills = function', '  const SENT_BUSY')}
    ${between(sent, '  const ST_ARCH', '\n')}
    ${fnBlock(sent, '  function stBody(st) {')}
    this.topTabs = topTabs; this.stBody = stBody; this.alertOpen = alertOpen; this.stripOpen = stripOpen;`, ctx);
  return ctx;
}
const GROUPS = [{ key: 'done1', working: false }, { key: 'run1', working: true }, { key: 'done2', working: false }, { key: 'run2', working: true }];
const ROWS = [{ id: 'a1', archived: true }, { id: 'a2', archived: true }, { id: 'live', archived: false }, { id: 'h', archived: true, hidden: true }, { id: 'old', archived: true, old: true }];

test('the bar is Inbox and Sent only, Sent stays lit on the Archived list, on the phone and the desktop alike', () => {
  const on = part({});
  const pills = html => [...html.matchAll(/class="ch-ppill( on)?" data-chpill="([a-z]+)" aria-selected="(true|false)"/g)].map(m => m[2] + (m[3] === 'true' ? '*' : m[1] ? '+' : ''));
  assert.deepEqual(pills(on.topTabs.pills('inbox')), ['inbox*', 'sent']);
  assert.deepEqual(pills(on.topTabs.pills('sent')), ['inbox', 'sent*']);
  // Archived is under Sent: Sent is lit (+) but not the selected tab, so its tap and a swipe back both go to Sent.
  assert.deepEqual(pills(on.topTabs.pills('archived')), ['inbox', 'sent+'], 'Archived is under Sent');
  // The desktop's AI apps pane draws the same two tabs (wizard-ux issue 2725: one list on desktop and phone).
  for (const v of ['inbox', 'sent', 'archived']) assert.deepEqual(pills(part({ shell: 'desktop' }).topTabs.pills(v)), pills(on.topTabs.pills(v)), v);
  // Chats left, Apps right (its own switch, wizard/two-sidebars) keeps its own four tabs.
  assert.deepEqual(pills(part({ shell: 'desktop', two: true }).topTabs.pills('inbox')), ['inbox*', 'tags', 'working', 'sent']);
});

test('Sent is one flat list, working chats first, then one folded Archived row with the archived count', () => {
  const html = part({ rows: ROWS }).stBody({ ok: true, rows: [{}], groups: GROUPS });
  assert.doesNotMatch(html, /data-sec="sentWorking"|data-sec="sentProcessed"|>Working<|>Done</, 'no Working or Done heading');
  assert.equal((html.match(/<section /g) || []).length, 2, 'one card and the Archived row');
  assert.deepEqual([...html.matchAll(/data-k="([a-z0-9]+)"/g)].map(m => m[1]), ['run1', 'run2', 'done1', 'done2'], 'working first, newest order kept within each');
  // The Archived row: 3 archived chats (a live row that says archived, two from the title index; hidden ones never count).
  assert.match(html, /<button type="button" class="ch-sec-h" data-sectoggle="sentArchived" aria-expanded="false" aria-label="Archived, 3 chats"><span>Archived<\/span><small>3<\/small>/);
  assert.ok(html.endsWith('</section>'), 'the Archived row is the last thing in Sent');
  assert.doesNotMatch(html, /Archived chats aren’t listed here/, 'no Open Archived line');
  // Nothing archived: no row. An empty Sent keeps its note and the row.
  assert.doesNotMatch(part({ rows: [{ id: 'x', archived: false }] }).stBody({ ok: true, rows: [{}], groups: GROUPS }), /data-sectoggle="sentArchived"/);
  const empty = part({ rows: ROWS }).stBody({ ok: true, rows: [{}], groups: [] });
  assert.match(empty, /^<div class="ch-empty">Nothing here now/); assert.match(empty, /data-sectoggle="sentArchived"/);
});

test('the urgent alert strip: only while an alert waits for the main agent; it names the newest and how many', () => {
  const at = (id, title, extra = {}) => ({ id, agent: 'hermes', title, ...extra });
  assert.equal(part({}).topTabs.alertStrip(), '', 'none waiting: no strip');
  assert.equal(part({ alerts: [{ ...at('r', 'Routed'), agent: 'box' }] }).topTabs.alertStrip(), '', 'another agent\u2019s alert: no strip');
  const one = part({ alerts: [at('a', 'Front door <unlocked>')] }).topTabs.alertStrip();
  assert.match(one, /^<div class="ch-alstrip" role="group"/);
  assert.match(one, /<button type="button" class="ch-alstrip-o" data-chalstrip="a" aria-label=/, 'opens the alert it names');
  assert.match(one, /<button type="button" class="ch-alstrip-x" data-chaldismiss="a" aria-label="Dismiss alert: Front door &lt;unlocked&gt;"/, 'dismisses the alert it names');
  assert.match(one, /<span class="ch-alstrip-t">Front door &lt;unlocked&gt;<\/span>/, 'escaped title');
  assert.equal((one.match(/<svg/g) || []).length, 3, 'warning icon, chevron and dismiss');
  const many = part({ alerts: [at('a', 'Front door'), at('b', 'More alerts today', { collapsed: true, extra: 3 })] }).topTabs.alertStrip();
  assert.match(many, /5 urgent alerts · Front door/, 'a collapsed record counts what it holds');
  // A box whose default agent is private: its alert records keep that agent's id and still make the strip, newest first.
  const priv = part({ pd: 'private', alerts: [{ ...at('p', 'Private alert'), agent: 'private', updatedAt: 9 }, { ...at('m', 'Main alert'), updatedAt: 5 }] }).topTabs.alertStrip();
  assert.match(priv, /2 urgent alerts · Private alert/);
});

test('a tap opens the alert at its source: main agent and every routed kind, with and without an Alerts list (wizard-os#2046)', () => {
  for (const [agent, kind] of [['hermes', 'main'], ['host-ops', 'host profile'], ['box', 'container'], ['locked', 'restricted']]) {
    const c = part({ alerts: [{ id: 'a', agent, title: 'Invoice', link: '/mail/?message=7' }, { id: 'b', agent, title: 'Chat', thread: 'chat1' }, { id: 'c', agent, title: 'No source' }] });
    for (const id of 'abc') c.alertOpen({ id: 'w' }, id);
    assert.deepEqual([...c.went], ['/mail/?message=7', 'chat chat1', 'Couldn\u2019t open it'], kind);
  }
  const strip = (id, many = false) => ({ dataset: { chalstrip: id }, hasAttribute: () => many });
  const list = [{ id: 'chan1', kind: 'alerts', agent: 'hermes' }], mail = { id: 'a', agent: 'hermes', title: 'Invoice', link: '/mail/?message=7' };
  for (const channels of [[], list]) { const c = part({ channels, alerts: [mail] }); c.stripOpen({ id: 'w' }, strip('a')); assert.deepEqual([...c.went], ['/mail/?message=7'], 'the alert itself'); }
  const many = part({ channels: list, alerts: [mail, { ...mail, id: 'b' }] }); many.stripOpen({ id: 'w' }, strip('a', true)); assert.deepEqual([...many.went], ['list #chan1'], 'several: the list');
});
