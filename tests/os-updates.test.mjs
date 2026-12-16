// Settings → Updates (Automatic / Ask me, For testers / For everyone, installed vs latest, Update now) over the App Manager's owner-only
// store-install listener, the same path and headers as the Store's Get.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

async function load(reply) {
  const calls = [], registered = [];
  let refreshes = 0;
  const fetch = async (url, opts = {}) => {
    calls.push({ url, ...opts, body: opts.body && JSON.parse(opts.body) });
    const [status, body] = reply(opts.method || 'GET', opts.body && JSON.parse(opts.body));
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  const window = { WosSettings: { register: f => registered.push(f), refresh: () => refreshes++ } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return { U: window.WosUpdates, calls, registered, refreshes: () => refreshes };
}
const btn = osu => ({ closest: sel => (sel === '[data-osu]' ? { dataset: { osu } } : null) });
const ctx = () => { const t = []; return { t, toast: (...a) => t.push(a), render() {}, haptic() {} }; };
const STATUS = { mode: 'auto', always_auto: true, chosen: false, installed: '0.3.15', latest: '0.3.16', update_available: true, unpinned: false, checked: true, installing: false };

test('reads the App Manager through the Store listener and registers one Settings group', async () => {
  const { U, calls, registered } = await load(() => [200, STATUS]);
  assert.equal(calls[0].url, 'https://box.ts.net/wizard-os-home/store-install/_updates');
  assert.equal(calls[0].credentials, 'same-origin');
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'updates');
  assert.equal(registered[0].available(), true);
  const h = U.html();
  assert.match(h, /<div class="osu-card" data-osu-card="behind" role="status"><div class="osu-tx"><b data-osu-title>Update available: 0\.3\.16<\/b><span>Installs tonight when it’s quiet<\/span><\/div><button type="button" class="osu-go" data-osu="apply" >Update now<\/button>/);
  assert.equal(U.cardHtml(), U.card() && h.slice(h.indexOf('<div class="osu-card"'), h.indexOf('</button></div>') + 15), 'the page leads with the same card Settings puts on top');
  assert.doesNotMatch(h, /data-osu="(?:auto|ask)"|Ask me|role="radiogroup" aria-label="Updates"/, 'no Automatic / Ask me choice on an always_auto App Manager');
  assert.match(h, /<div class="osu-sec" data-osu-auto><span class="osu-lbl">Updates<\/span><p class="st-hint">Install by themselves overnight, never during a chat\.<\/p><\/div>/);
});

test('up to date shows installed version and no Update button; a saved Ask me is ignored when updates are always automatic', async () => {
  const { U } = await load(() => [200, { ...STATUS, mode: 'ask', chosen: true, latest: '0.3.15', update_available: false }]);
  const h = U.html();
  assert.equal(U.card(), null); assert.equal(U.cardHtml(), '', 'nothing to do: no card');
  assert.match(h, /<b data-osu-title>WizardOS \(server\) 0\.3\.15<\/b><\/span><span class="st-val">Up to date<\/span>/, 'a quiet value, not an Up to date pill');
  assert.doesNotMatch(h, /data-osu="apply"|osu-card|data-osu="(?:auto|ask)"|Ask me/);
  assert.match(h, /Install by themselves overnight/);
});

test('Automatic / Ask me is back (wizard-app-manager#483): Ask me never installs by itself, Install still works', async () => {
  let state = { ...STATUS, always_auto: undefined, mode: 'ask', chosen: false };
  const { U, calls } = await load((method, body) => {
    if (method === 'GET') return [200, state];
    if (body.action) return [200, { ...state, started: true }];
    state = { ...state, mode: body.mode, chosen: true }; return [200, state];
  });
  const h = U.html();
  assert.match(h, /<div class="osu-sec" data-osu-auto><span class="osu-lbl">Updates<\/span><div class="st-seg" role="radiogroup" aria-label="Updates"><button type="button" data-osu="auto" role="radio" aria-checked="false" >Automatic<\/button><button type="button" data-osu="ask" role="radio" aria-checked="true" >Ask me<\/button><\/div><p class="st-hint">Nothing installs until you tap Update now\.<\/p><\/div>/);
  assert.doesNotMatch(h, /Turn on automatic updates/);
  assert.match(U.cardHtml(), /<b data-osu-title>Update available: 0\.3\.16<\/b><span>Takes 10–20 minutes<\/span>[^]*>Update now<\/button>/, 'Ask me shows the new version and an Update now button, never "tonight"');
  assert.doesNotMatch(U.cardHtml(), /tonight/);
  const c = ctx();
  assert.equal(U.act(btn('auto'), c), true); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').at(-1).body, { mode: 'auto' });
  assert.deepEqual(c.t.at(-1), ['✓', 'Updates: Automatic', 1800]);
  assert.match(U.html(), /data-osu="auto" role="radio" aria-checked="true" >Automatic<[^]*Install by themselves overnight, never during a chat\./);
  assert.match(U.cardHtml(), /Installs tonight when it’s quiet[^]*>Update now<\/button>/);
  assert.equal(U.act(btn('ask'), c), true); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').at(-1).body, { mode: 'ask' }, 'Ask me is sent again');
  assert.deepEqual(c.t.at(-1), ['✓', 'Updates: Ask me', 1800]);
  const posts = calls.filter(x => x.method === 'POST').length;
  assert.equal(U.act(btn('ask'), c), true); await tick();
  assert.equal(calls.filter(x => x.method === 'POST').length, posts, 'tapping the chosen option again sends nothing');
  assert.equal(U.act(btn('apply'), c), true); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').at(-1).body, { action: 'apply' }, 'Install still installs on Ask me');
});

test('an App Manager that reports always_auto (0.3.107) shows no Ask me, because it would not keep it', async () => {
  const { U, calls } = await load(() => [200, { ...STATUS, mode: 'auto', chosen: true }]);
  assert.doesNotMatch(U.html(), /data-osu="(?:auto|ask)"|Ask me/);
  const c = ctx();
  for (const what of ['ask', 'auto']) assert.equal(U.act(btn(what), c), true);
  await tick();
  assert.equal(calls.filter(x => x.method === 'POST').length, 0);
});

test('an unpinned box says it is updated by hand and offers no Update', async () => {
  const { U } = await load(() => [200, { ...STATUS, installed: null, update_available: false, unpinned: true }]);
  const h = U.html();
  assert.match(h, /Updated by hand/);
  assert.doesNotMatch(h, /data-osu="apply"/);
});

test('an unpinned box shows no Automatic / Ask me or channel, says why, and ignores taps on them (wizard-ux#2296)', async () => {
  const state = { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, channel: 'stable', installed: null, update_available: false, unpinned: true };
  const { U, calls } = await load(() => [200, state]);
  const h = U.html();
  assert.match(h, /<span class="st-val">Updated by hand<\/span>/);
  assert.doesNotMatch(h, /data-osu="(?:auto|ask|ch-latest|ch-stable|check|apply)"|data-osu-auto|role="radiogroup"/);
  assert.match(h, /<div class="osu-sec" data-osu-unpinned><span class="osu-lbl">Updates<\/span><p class="st-hint">This Wizard isn’t on a release, so it doesn’t update by itself\. Automatic, Ask me and the channel don’t apply here\.<\/p><\/div>/);
  const n = calls.length;
  for (const k of ['auto', 'ch-latest']) assert.equal(U.act(btn(k), ctx()), true);
  await tick(); await tick();
  assert.equal(calls.filter(c => c.method === 'POST').length, 0, 'nothing is POSTed');
  assert.equal(calls.length, n);
});

test('an unpinned box the App Manager reports as following main says so (wizard-ux#2296)', async () => {
  const { U } = await load(() => [200, { ...STATUS, installed: null, update_available: false, unpinned: true, follows_main: { ref: 'main', at: 1796190000 } }]);
  const h = U.html();
  assert.match(h, /<span class="st-val">Follows main automatically<\/span>/);
  assert.match(h, /This Wizard installs each change from main by itself, not a release\. Automatic, Ask me and the channel don’t apply here\./);
  assert.doesNotMatch(h, /data-osu="(?:auto|ask|ch-latest|ch-stable)"/);
});

test('follows_main means nothing on a pinned box: it looks as before (wizard-ux#2296)', async () => {
  const { U } = await load(() => [200, { ...STATUS, always_auto: undefined, channel: 'latest', follows_main: { ref: 'main', at: 1 } }]);
  const h = U.html();
  assert.match(h, /data-osu="auto"/); assert.match(h, /data-osu="ch-latest"/);
  assert.doesNotMatch(h, /Follows main|data-osu-unpinned/);
});

test('unavailable App Manager route stays visible without unverified install/policy controls', async () => {
  for (const reply of [() => [404, { error: 'no install for that app' }], () => [403, { error: 'owner only' }], () => { throw new Error('offline'); }]) {
    const { U, registered } = await load(reply);
    assert.match(U.html(), /could not be verified/);
    assert.match(U.html(), /data-osu="retry"/);
    assert.doesNotMatch(U.html(), /data-osu="(?:auto|ask|apply)"/);
    assert.equal(registered[0].available(), true);
  }
});

test('Install now POSTs the exact body with the Store headers; never force, never a mode', async () => {
  let state = { ...STATUS };
  const { U, calls } = await load((method, body) => {
    if (method === 'GET') return [200, state];
    return [200, { ...state, started: true }];
  });
  const c = ctx();
  for (const what of ['ask', 'auto']) assert.equal(U.act(btn(what), c), true);
  await tick(); await tick();
  assert.equal(calls.filter(x => x.method === 'POST').length, 0, 'no mode is ever sent when updates are always automatic');
  assert.equal(U.act(btn('apply'), c), true);
  await tick(); await tick();
  const apply = calls.filter(x => x.method === 'POST').at(-1);
  assert.deepEqual(apply.body, { action: 'apply' });
  assert.equal(apply.headers['X-Wizard-Store'], '1');
  assert.equal(apply.headers['Content-Type'], 'application/json');
  assert.equal(U.state.installing, true);
  assert.match(U.html(), /data-osu-card="building"[^]*<b data-osu-title>Updating WizardOS…<\/b>/);
  assert.match(U.html(), /data-osu="apply" disabled>Install now</, 'same card, button disabled while it runs');
  assert.ok(!calls.some(x => x.body && 'force' in x.body));
});

test('a refused write keeps the old state and tells the owner', async () => {
  const { U } = await load((method) => method === 'GET' ? [200, STATUS] : [403, { error: 'only the box owner can install from the Store' }]);
  const c = ctx();
  U.act(btn('apply'), c);
  await tick(); await tick();
  assert.equal(U.state.installing, false);
  assert.deepEqual(c.t.at(-1), ['!', 'only the box owner can install from the Store', 2600]);
});

test('For testers on Linux says soon, not tonight, when the App Manager installs within the hour (wizard-app-manager#1247)', async () => {
  const T = { ...STATUS, always_auto: undefined, chosen: true, channel: 'latest', stable: '0.3.15', auto_installs: 'soon' };
  const { U } = await load(() => [200, T]);
  assert.match(U.cardHtml(), /<b data-osu-title>Update available: 0\.3\.16<\/b><span>Installs soon when it’s quiet<\/span>[^]*>Update now<\/button>/);
  assert.match(U.html(), /<p class="st-hint">Install by themselves soon after they come out, never during a chat\.<\/p>/);
  assert.doesNotMatch(U.html(), /tonight|overnight/);
  const failed = await load(() => [200, { ...T, interrupted: true }]);
  assert.match(failed.U.cardHtml(), /<span>Tries again soon<\/span>/);
  // For everyone keeps the nightly words; an older App Manager (no auto_installs) too.
  const stable = await load(() => [200, { ...T, channel: 'stable', auto_installs: 'tonight' }]);
  assert.match(stable.U.cardHtml(), /Installs tonight when it’s quiet/);
  assert.match(stable.U.html(), /Install by themselves overnight, never during a chat\./);
  const old = await load(() => [200, { ...T, auto_installs: undefined }]);
  assert.match(old.U.cardHtml(), /Installs tonight when it’s quiet/);
});

test('an update cut short by a reboot says interrupted, retrying, and offers Update now again', async () => {
  const { U } = await load(() => [200, { ...STATUS, installing: false, interrupted: true }]);
  const h = U.html();
  assert.match(h, /data-osu-card="failed"[^]*<b data-osu-title>WizardOS update didn’t finish<\/b><span>Tries again tonight<\/span>/);
  assert.match(h, /data-osu="apply" >Try again</);
  const ask = await load(() => [200, { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, interrupted: true }]);
  assert.match(ask.U.html(), /<b data-osu-title>WizardOS update didn’t finish<\/b>[^]*>Try again</);
  const old = await load(() => [200, { ...STATUS }]);              // an App Manager without the field: unchanged
  assert.match(old.U.html(), /<b data-osu-title>Update available: 0\.3\.16<\/b>/);
});

test('channel picker: hidden on an App Manager without channels; For testers / For everyone, ids unchanged', async () => {
  const old = await load(() => [200, STATUS]);
  assert.doesNotMatch(old.U.html(), /Release channel/);
  const { U } = await load(() => [200, { ...STATUS, channel: 'stable', stable: '0.3.16' }]);
  const h = U.html();
  assert.match(h, /<div class="st-seg" role="radiogroup" aria-label="Release channel"><button type="button" data-osu="ch-latest" role="radio" aria-checked="false" >For testers<\/button><button type="button" data-osu="ch-stable" role="radio" aria-checked="true" >For everyone<\/button>/);
  assert.match(h, /Releases testers have used for about 3 days\./);
  assert.doesNotMatch(h, />(?:Stable|Latest)</, 'the old channel names are gone from the screen');
});

test('For testers on an App Manager with Automatic / Ask me (no always_auto) carries no "only For everyone" caveat', async () => {
  const { U } = await load(() => [200, { ...STATUS, always_auto: undefined, channel: 'latest', stable: '0.3.16' }]);
  assert.match(U.html(), /Every new release as soon as it’s out\. Try new features in Appearance\.<\/p>/);
  assert.doesNotMatch(U.html(), /only for For everyone/);
});

test('choosing For testers POSTs only {channel: "latest"} and says For testers', async () => {
  let state = { ...STATUS, channel: 'stable', stable: '0.3.16' };
  const { U, calls } = await load((method, body) => {
    if (method === 'GET') return [200, state];
    state = { ...state, channel: body.channel, latest: '0.3.17' }; return [200, { channel: body.channel, ...state }];
  });
  const c = ctx();
  assert.equal(U.act(btn('ch-latest'), c), true);
  await tick(); await tick();
  const post = calls.find(x => x.method === 'POST');
  assert.deepEqual(post.body, { channel: 'latest' });
  assert.equal(post.headers['X-Wizard-Store'], '1');
  assert.equal(U.state.channel, 'latest');
  assert.match(U.html(), /data-osu="ch-latest" role="radio" aria-checked="true"/);
  assert.match(U.html(), /<p class="st-hint">Every new release as soon as it’s out\. Try new features in Appearance\.<\/p>/);
  assert.deepEqual(c.t[0].slice(0, 2), ['✓', 'Channel: For testers']);
  const n = calls.length;
  U.act(btn('ch-latest'), ctx()); await tick();
  assert.equal(calls.length, n);   // re-tapping the current channel sends nothing
});

test('a release that only swaps the interface image says it takes about 2 minutes (App Manager quick: true)', async () => {
  const { U } = await load((m, b) => m === 'POST' ? [200, { ...STATUS, started: true, quick: true }] : [200, { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, quick: true }]);
  assert.match(U.cardHtml(), /<b data-osu-title>Update available: 0\.3\.16<\/b><span>Takes about 2 minutes<\/span>[^]*>Update now<\/button>/);
  const c = ctx();
  U.act(btn('apply'), c);
  await tick(); await tick();
  assert.deepEqual(c.t[0].slice(0, 2), ['↻', 'Updating WizardOS · takes about 2 minutes']);
  assert.equal(U.card().state, 'building');
  assert.equal(U.card().line, 'Takes about 2 minutes', 'no reconnect promise: only the interface restarts, then it offers Reload');
});

test('without quick (older App Managers, or the full installer) the 10–20 minute words stay', async () => {
  for (const quick of [undefined, false]) {
    const { U } = await load((m) => m === 'POST' ? [200, { ...STATUS, started: true, quick }] : [200, { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, quick }]);
    assert.match(U.cardHtml(), /<span>Takes 10–20 minutes<\/span>/);
    const c = ctx();
    U.act(btn('apply'), c);
    await tick(); await tick();
    assert.deepEqual(c.t[0].slice(0, 2), ['↻', 'Updating WizardOS · takes 10–20 minutes']);
    assert.equal(U.card().line, 'Takes 10–20 minutes · Apps restart; Wizard reconnects by itself');
  }
});

test('the App Manager decides at Install time: a quick:false reply keeps the long words even if the check said quick', async () => {
  const { U } = await load((m) => m === 'POST' ? [200, { ...STATUS, started: true, quick: false }] : [200, { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, quick: true }]);
  const c = ctx();
  U.act(btn('apply'), c);
  await tick(); await tick();
  assert.deepEqual(c.t[0].slice(0, 2), ['↻', 'Updating WizardOS · takes 10–20 minutes']);
});

test('Mac Automatic hint follows the channel: For testers any hour once Wizard is free, For everyone at night (#1748)', async () => {
  let state = { ...STATUS, always_auto: undefined, chosen: true, update_available: false, latest: '0.3.15', by_host: true, channel: 'latest', stable: '0.3.15' };
  const { U } = await load((method, body) => {
    if (method === 'GET') return [200, state];
    state = { ...state, ...body }; return [200, state];
  });
  const hint = () => U.html().match(/data-osu-auto>[^]*?<p class="st-hint">([^<]*)<\/p>/)[1];
  assert.equal(hint(), 'Install by themselves as soon as Wizard is free, after a 5-minute heads-up you can stop. Never during a chat.');
  U.act(btn('ch-stable'), ctx()); await tick(); await tick();
  assert.equal(U.state.channel, 'stable');
  assert.equal(hint(), 'Install by themselves at night (1–5 am), after a 5-minute heads-up you can stop. Never during a chat.');
  U.act(btn('ch-latest'), ctx()); await tick(); await tick();
  assert.match(hint(), /as soon as Wizard is free/, 'switching back to For testers re-renders the any-hour wording');
});

test('Linux boxes keep the overnight hint on both channels; Ask me keeps its wording (#1748)', async () => {
  for (const channel of ['latest', 'stable']) {
    const { U } = await load(() => [200, { ...STATUS, always_auto: undefined, chosen: true, channel, stable: '0.3.15' }]);
    assert.match(U.html(), /<p class="st-hint">Install by themselves overnight, never during a chat\.<\/p>/);
    assert.doesNotMatch(U.html(), /as soon as Wizard is free/);
  }
  for (const channel of ['latest', 'stable']) {
    const { U } = await load(() => [200, { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, by_host: true, channel, stable: '0.3.15' }]);
    assert.match(U.html(), /Nothing installs until you tap Update now\./);
  }
});

// wizard-os#1672: overnight in the owner's time on every channel; Ask me offers Install now, Tonight and Later.
const NIGHT = { from: 1, to: 5, zone: 'America/New_York', zone_source: 'owner', tonight: false, later: false };
const ASK = { ...STATUS, always_auto: undefined, mode: 'ask', chosen: true, channel: 'latest', auto_installs: 'tonight', night: NIGHT };

test('Automatic says overnight in your time on every channel, For testers too (wizard-os#1672)', async () => {
  for (const channel of ['latest', 'stable']) {
    const { U } = await load(() => [200, { ...ASK, mode: 'auto', channel }]);
    assert.match(U.html(), /<p class="st-hint">Install overnight \(1–5 a\.m\. your time\) when you’re not using Wizard\. Never during a chat\.<\/p>/);
    assert.match(U.cardHtml(), /Installs tonight when it’s quiet[^]*>Update now<\/button>/);
    assert.doesNotMatch(U.html() + U.cardHtml(), /Installs soon|soon after/);
  }
});

test('Ask me offers Install now, Tonight and Later, in Settings and on Home (wizard-os#1672)', async () => {
  const { U } = await load(() => [200, ASK]);
  assert.match(U.html(), /<p class="st-hint">Asks first when an update is ready: Install now, Tonight or Later\.<\/p>/);
  const h = U.cardHtml();
  assert.match(h, /<b data-osu-title>Update available: 0\.3\.16<\/b><span>Takes 10–20 minutes<\/span>/);
  assert.deepEqual([...h.matchAll(/data-osu="([a-z]+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]),
    [['apply', 'Install now'], ['tonight', 'Tonight'], ['later', 'Later']]);
  assert.equal(U.popKey(U.card()), 'behind:0.3.16', 'the Home pop-up shows the same three answers');
});

test('Tonight is saved on the box, covers later releases and stops the prompt; Install now stays (wizard-os#1672)', async () => {
  let st = ASK;
  const { U, calls } = await load((method, body) => {
    if (method === 'POST' && body?.action === 'tonight') st = { ...st, night: { ...NIGHT, tonight: true } };
    if (method === 'POST' && body?.action === 'later') st = { ...st, night: { ...NIGHT, later: true } };
    return [200, st];
  });
  const c = ctx();
  assert.equal(U.act(btn('tonight'), c), true);
  await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ action: 'tonight' }]);
  assert.deepEqual(c.t[0].slice(0, 2), ['✓', 'Installs tonight when Wizard is quiet']);
  assert.match(U.cardHtml(), /<span>Installs tonight \(1–5 a\.m\. your time\)<\/span><\/div><button type="button" class="osu-go" data-osu="apply" >Install now<\/button>/);
  assert.equal(U.popKey(U.card()), '', 'no Home prompt while Tonight stands, whatever release comes next');
  st = { ...st, latest: '0.3.17' }; await U.load(true);
  assert.equal(U.popKey(U.card()), '');
  assert.match(U.cardHtml(), /Update available: 0\.3\.17[^]*Install now/);
});

test('Later quiets the Home prompt until the App Manager says the morning came (wizard-os#1672)', async () => {
  let st = ASK;
  const { U } = await load((method, body) => {
    if (method === 'POST' && body?.action === 'later') st = { ...st, night: { ...NIGHT, later: true } };
    return [200, st];
  });
  U.act(btn('later'), ctx()); await tick(); await tick();
  assert.equal(U.popKey(U.card()), '');
  assert.match(U.cardHtml(), />Install now<\/button>/, 'Settings still offers the update');
  st = { ...st, night: NIGHT }; await U.load(true);
  assert.equal(U.popKey(U.card()), 'behind:0.3.16');
});

test('sends this device’s timezone only while the owner has none on the box (wizard-os#1672)', async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const other = zone === 'Asia/Tokyo' ? 'Europe/Paris' : 'Asia/Tokyo';
  const owner = await load(() => [200, { ...ASK, night: { ...NIGHT, zone: other } }]);
  assert.equal(owner.calls.filter(x => x.method === 'POST').length, 0);
  const box = await load(() => [200, { ...ASK, night: { ...NIGHT, zone: other, zone_source: 'box' } }]);
  assert.deepEqual(box.calls.filter(x => x.method === 'POST').map(x => x.body), [{ timezone: zone }]);
  await box.U.load(true);
  assert.equal(box.calls.filter(x => x.method === 'POST').length, 1, 'once');
});

test('a failed timezone write is tried again on the next read (wizard-os#1672)', async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let fail = true, sent = 0;
  const { U } = await load((method, body) => {
    if (body?.timezone) { sent++; if (fail) return [503, { error: 'restarting' }]; }
    return [200, { ...ASK, night: { ...NIGHT, zone: zone === 'Asia/Tokyo' ? 'Europe/Paris' : 'Asia/Tokyo', zone_source: 'box' } }];
  });
  await tick(); assert.equal(sent, 1);
  fail = false; await U.load(true); await tick();
  assert.equal(sent, 2);
});

// Two devices, one box (AGENTS.md "Synced across devices"): Tonight and Later live on the App Manager, never on a device.
function sharedUpdatesBox() {
  const box = { st: ASK, held: 0, waiters: [] };
  box.reply = async (method, body) => {
    if (method === 'POST' && box.held > 0) { box.held--; await new Promise(r => { box.waiters.push(r); if (box.held === 0) box.waiters.splice(0).forEach(f => f()); }); }
    if (body?.action === 'tonight' || body?.action === 'later') box.st = { ...box.st, night: { ...box.st.night, [body.action]: true } };
    return [200, box.st];
  };
  return box;
}
async function device(box) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = opts.body && JSON.parse(opts.body); calls.push(body);
    const [status, b] = await box.reply(opts.method || 'GET', body);
    return { ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(b)) };
  };
  const window = { WosSettings: { register() {}, refresh() {} } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return window.WosUpdates;
}

test('two devices: a stale phone sees the Tonight answered on the laptop and stops asking (wizard-os#1672)', async () => {
  const box = sharedUpdatesBox();
  const laptop = await device(box), phone = await device(box);
  assert.equal(phone.popKey(phone.card()), 'behind:0.3.16');
  laptop.act(btn('tonight'), ctx()); await tick(); await tick();
  assert.equal(phone.popKey(phone.card()), 'behind:0.3.16', 'stale until it reads the box');
  await phone.load(true);
  assert.equal(phone.card().state, 'tonight');
  assert.equal(phone.popKey(phone.card()), '');
});

test('two devices: Tonight and Later at the same moment both land on the box; both devices show its answer (wizard-os#1672)', async () => {
  const box = sharedUpdatesBox();
  const a = await device(box), b = await device(box);
  box.held = 2;   // both answers reach the box before either is answered
  a.act(btn('tonight'), ctx()); b.act(btn('later'), ctx());
  for (let i = 0; i < 6; i++) await tick();
  assert.deepEqual({ tonight: box.st.night.tonight, later: box.st.night.later }, { tonight: true, later: true });
  await a.load(true); await b.load(true);
  for (const d of [a, b]) {
    assert.equal(d.card().state, 'tonight', 'Tonight wins on every device: the night installs it');
    assert.equal(d.popKey(d.card()), '');
  }
});

// Miguel's refinements on wizard-os#1672: the captions word for word, Skip instead of Later, at most one prompt a day
// for the newest release, and Off (only in Settings). An App Manager that sends night.quiet_minutes keeps all of it.
const NIGHT2 = { ...NIGHT, quiet_minutes: 30, check_minutes: 30, skip: null, asked_today: false };
const ASK2 = { ...ASK, night: NIGHT2, prompt: { show: true, version: '0.3.16' } };
const hintOf = U => U.html().match(/data-osu-auto>[^]*?<p class="st-hint">([^<]*)<\/p>/)[1];

test('the three modes say exactly what they do: Automatic, Ask me and Off (wizard-os#1672)', async () => {
  let st = ASK2;
  const { U, calls } = await load((method, body) => {
    if (method === 'POST' && body?.mode) st = { ...st, mode: body.mode, chosen: true, prompt: { show: body.mode === 'ask', version: '0.3.16' } };
    return [200, st];
  });
  assert.deepEqual([...U.html().matchAll(/data-osu="(auto|ask|off)" role="radio" aria-checked="(true|false)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2], m[3]]),
    [['auto', 'false', 'Automatic'], ['ask', 'true', 'Ask me'], ['off', 'false', 'Off']]);
  assert.equal(hintOf(U), 'Nothing installs until you tap Install.');
  U.act(btn('auto'), ctx()); await tick(); await tick();
  assert.equal(hintOf(U), 'Installs between 1 and 5 a.m. your time, once Wizard has been quiet for 30 minutes.');
  const c = ctx();
  U.act(btn('off'), c); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ mode: 'auto' }, { mode: 'off' }]);
  assert.deepEqual(c.t[0].slice(0, 2), ['✓', 'Updates: Off']);
  assert.equal(hintOf(U), 'Never checks or asks. Use Check for updates when you want one.');
});

test('Off: no prompt anywhere; what Check for updates found offers only Install now (wizard-os#1672)', async () => {
  const { U, calls } = await load(() => [200, { ...ASK2, mode: 'off', prompt: { show: false, version: '0.3.16' } }]);
  const h = U.cardHtml();
  assert.deepEqual([...h.matchAll(/data-osu="([a-z]+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]), [['apply', 'Install now']]);
  assert.equal(U.popKey(U.card()), '', 'Off never asks on Home');
  U.act(btn('apply'), ctx()); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ action: 'apply' }]);
  const idle = await load(() => [200, { ...ASK2, mode: 'off', update_available: false, latest: null, prompt: { show: false, version: null } }]);
  assert.match(idle.U.html(), /data-osu="check"[^>]*>Check for updates</, 'nothing found yet: Check for updates is there');
});

test('an App Manager without Off keeps two modes and the Later answer (wizard-os#1672)', async () => {
  const { U } = await load(() => [200, ASK]);
  assert.doesNotMatch(U.html(), /data-osu="off"/);
  assert.equal(U.act(btn('off'), ctx()), true);
});

test('Ask me offers Install now, Tonight and Skip; Skip names the release and the next one asks again (wizard-os#1672)', async () => {
  let st = ASK2;
  const { U, calls } = await load((method, body) => {
    if (method === 'POST' && body?.action === 'skip') st = { ...st, night: { ...NIGHT2, skip: body.version, asked_today: true }, prompt: { show: false, version: '0.3.16' } };
    return [200, st];
  });
  const h = U.cardHtml();
  assert.deepEqual([...h.matchAll(/data-osu="([a-z]+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]),
    [['apply', 'Install now'], ['tonight', 'Tonight'], ['skip', 'Skip']]);
  assert.equal(U.popKey(U.card()), 'behind:0.3.16');
  const c = ctx();
  U.act(btn('skip'), c); await tick(); await tick();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ action: 'skip', version: '0.3.16' }]);
  assert.deepEqual(c.t[0].slice(0, 2), ['✓', 'Skipped 0.3.16 · the next update asks again']);
  assert.equal(U.popKey(U.card()), '');
  assert.match(U.cardHtml(), /Skipped · the next update asks again<\/span><\/div><button type="button" class="osu-go" data-osu="apply" >Install now<\/button>/);
  st = { ...st, latest: '0.3.17', prompt: { show: true, version: '0.3.17' } }; await U.load(true);   // the next release
  assert.equal(U.popKey(U.card()), 'behind:0.3.17');
});

test('Ask me asks at most once a day, for the newest release (wizard-os#1672)', async () => {
  let st = { ...ASK2, prompt: { show: false, version: '0.3.18' }, latest: '0.3.18', night: { ...NIGHT2, asked_today: true } };
  const { U } = await load(() => [200, st]);
  assert.equal(U.popKey(U.card()), '', 'answered earlier today: ten releases, one prompt');
  assert.match(U.cardHtml(), /Update available: 0\.3\.18[^]*>Install now</, 'Settings still offers it');
  st = { ...st, prompt: { show: true, version: '0.3.18' }, night: NIGHT2 }; await U.load(true);   // the next day
  assert.equal(U.popKey(U.card()), 'behind:0.3.18');
});
