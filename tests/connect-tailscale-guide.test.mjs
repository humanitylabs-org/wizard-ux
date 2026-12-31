import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// The connect screens' Tailscale guide: iPhone (ios/www/tailscale-guide.js) and Android (TailscaleGuide.java).
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const box = { window: {} }; box.window = box;
vm.runInNewContext(read('ios/www/tailscale-guide.js'), box);
const G = box.WizardTailscaleGuide;
const steps = h => [...h.matchAll(/data-gstep="(\d)" data-state="(\w+)"/g)].map(m => m[2]).join(',');

test('only Wizards on a Tailscale address get the guide; the network name comes from the address', () => {
  assert.equal(G.tailnet('wizard.example-tailnet.ts.net'), 'example-tailnet.ts.net');
  assert.equal(G.tailnet('Wizard.Example-Tailnet.ts.net:8443'), 'example-tailnet.ts.net');
  for (const host of ['ts.net', 'wizard.example.com', 'wizard.ts.net.evil.example', '']) { assert.equal(G.applies(host), false, host); assert.equal(G.tailnet(host), ''); }
});

test('the step needed now follows what the phone shows; the button sits on that step', () => {
  const off = G.html({ host: 'wizard.example-tailnet.ts.net', on: false });
  assert.equal(steps(off), 'now,todo,todo');
  assert.match(off, /Tailscale isn’t running on this phone yet\./);
  assert.match(off, /data-guide="tailscale">[^]*Get Tailscale<\/button>/);
  assert.match(off, /<div class="chip">example-tailnet\.ts\.net<\/div>/);
  assert.match(off, /Add VPN Configurations/);
  assert.equal((off.match(/data-guide="tailscale"/g) || []).length, 1);
  // Tailscale on, the Wizard's name doesn't exist from this phone: another account, or removed from the network.
  const wrong = G.html({ host: 'wizard.example-tailnet.ts.net', on: true, missing: true });
  assert.equal(steps(wrong), 'done,now,todo');
  assert.match(wrong, /Tailscale is on, but this phone isn’t on your Wizard’s network\./);
  assert.match(wrong, /removed from yours/);
  assert.match(wrong, /Open Tailscale<\/button>/);
  // Tailscale on, the name exists, nothing answers: the Wizard's computer is off or asleep. The phone is fine.
  const quiet = G.html({ host: 'wizard.example-tailnet.ts.net', on: true, missing: false });
  // wizard-ux issue 2312: with Tailscale on, the guide never leads with Open Tailscale. Step 3 (is your Wizard on?) is
  // the current step; step 2 isn't ticked (a stale Tailscale can't be told apart) and its tip is kept, without a button.
  assert.equal([...G.steps({ on: true, missing: false })].join(','), 'done,todo,now', 'no tick on step 2, and only step 3 is active');
  assert.equal(steps(quiet), 'now', 'only the current step is drawn');
  assert.match(quiet, /turn Tailscale off and on again and log in if it asks/);
  assert.doesNotMatch(quiet, /Open Tailscale<\/button>/, 'Tailscale is on: no Open Tailscale button leads');
  assert.doesNotMatch(quiet, /Add VPN Configurations/, 'no first-time VPN tip: Tailscale is already on');
  assert.match(quiet, /Tailscale is on, but your Wizard isn’t answering this phone\./);

  assert.match(quiet, /Check your Wizard is on/);
  assert.match(quiet, /<h1>wizard isn’t answering<\/h1>/);
  assert.doesNotMatch(quiet, /removed from yours/, 'doesn’t claim the phone is on another network');
  const unsure = G.html({ host: 'wizard.example-tailnet.ts.net', on: true });
  assert.equal(steps(unsure), 'done,checking,todo', 'step 2 spins; step 3 waits');
  assert.match(unsure, /Checking that this phone is on your Wizard’s network/);
  assert.match(unsure, /<h1>Connecting to your Wizard<\/h1>/, 'not "isn’t on your network" before that is confirmed');
  assert.doesNotMatch(unsure, /Turn it on|Installed and on/, 'no second "Tailscale is on" step');
  // Steps complete in order in every state.
  for (const on of [false, true]) for (const missing of [null, true, false]) for (const installed of [null, false, true]) {
    const s = G.steps({ on, missing, installed });
    assert.equal(s.length, 3);
    for (let i = 1; i < 3; i++) if (s[i] === 'done') assert.equal(s[i - 1], 'done', JSON.stringify({ on, missing, installed }));
    assert.ok(s.filter(x => x === 'now' || x === 'checking').length <= 1, 'one active step at most: ' + s);
  }
  const android = G.html({ host: 'wizard.example-tailnet.ts.net', on: false, installed: true, platform: 'android' });
  assert.equal(steps(android), 'done,now,todo');
  assert.match(android, /data-gstep="2"[^]*Open Tailscale<\/button>/);
  assert.match(android, /Android asks to set up a VPN connection/);
  assert.doesNotMatch(G.html({ host: 'wizard.example.com' }), /class="chip"/, 'no network name without a tailnet');
  assert.doesNotMatch(G.html({ host: '<img src=x onerror=alert(1)>.ts.net' }), /<img/, 'the host is escaped');
});

// wizard-ux issue 3374: the saved Wizard was shut down and the owner found no way to his other one.
test('a Wizard that isn’t answering is named; the way out comes first, then the one step, then the folded help', () => {
  const page = (host, more) => G.html({ host, on: true, missing: false, ...more });
  const host = 'attic.example-tailnet.ts.net', away = page(host);
  assert.match(away, /<h1>attic isn’t answering<\/h1>/);
  assert.match(page('Attic.Example-Tailnet.ts.net:8443'), /<h1>attic isn’t answering<\/h1>/);
  assert.doesNotMatch(page('<img src=x onerror=alert(1)>'), /<img/, 'the host is escaped');
  const at = text => { const i = away.indexOf(text); assert.ok(i >= 0, text); return i; };
  const order = [at('<h1>'), at(`<span class="addr">${host}</span>`), at('data-guide="other"'), at('data-gstep="3"'), at('data-fold="help"'), at(G.text.same), at('class="chip"'), at(G.text.stuck), at('data-fold="about"')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'name, address and way out, step, Tailscale help');
  assert.match(away, /<details data-fold="help"><summary>Still not connecting\?<\/summary>/, 'closed by default');
  assert.equal((away.match(/data-guide="other"/g) || []).length, 1);
  assert.match(away, /class="link" data-guide="other"/, 'a text line, never a button beside the step');
  assert.doesNotMatch(away, /class="btn/);
  assert.match(away, /Open Wizard on that computer and keep it awake\. This phone connects by itself/);
  // The other states keep their three steps, with the way out at the end.
  for (const [on, missing] of [[false, null], [true, true], [true, null]]) {
    const h = G.html({ host, on, missing });
    assert.equal(steps(h).split(',').length, 3);
    assert.ok(h.indexOf('data-guide="other"') > h.indexOf('data-gstep="3"'));
    assert.doesNotMatch(h, /data-fold="help"/);
  }
});

test('Android calls only TailscaleGuide members that exist', () => {
  const guide = read('android/app/src/main/java/ai/wizards/os/TailscaleGuide.java');
  for (const f of ['TailscaleGuideView', 'ReachScreen', 'ConnectActivity', 'MainActivity']) {
    const src = read(`android/app/src/main/java/ai/wizards/os/${f}.java`);
    for (const [, name] of src.matchAll(/TailscaleGuide\.([A-Za-z_]+)/g)) {
      if (name === 'Step') continue;
      assert.match(guide, new RegExp(`(static [^=(]*\\b${name}\\s*[(=,]|, ${name} =)`), `${f} uses TailscaleGuide.${name}`);
    }
  }
});

test('iPhone and Android say the same words', () => {
  const java = read('android/app/src/main/java/ai/wizards/os/TailscaleGuide.java');
  const constant = name => { const m = java.match(new RegExp(`\\b${name} = "([^"]*)"`)); assert.ok(m, name); return m[1]; };
  const pairs = { eyebrow: 'EYEBROW', title: 'TITLE', titleAway: 'TITLE_AWAY', titleChecking: 'TITLE_CHECKING', off: 'OFF', wrong: 'WRONG', lead: 'LEAD', get: 'GET', signin: 'SIGN_IN',
    back: 'BACK', quiet: 'QUIET', unsure: 'UNSURE', wake: 'WAKE', wakeBody: 'WAKE_BODY', still: 'STILL', stuck: 'STUCK', free: 'FREE', installed: 'INSTALLED', same: 'SAME', network: 'NETWORK', removed: 'REMOVED',
    vpnAndroid: 'VPN', auto: 'AUTO', checking: 'CHECKING', about: 'ABOUT', about1: 'ABOUT1', about2: 'ABOUT2', about3: 'ABOUT3', other: 'OTHER' };
  for (const [js, name] of Object.entries(pairs)) assert.equal(constant(name), G.text[js], name);
});

test('the iPhone connect screen loads the guide and connects by itself once the Wizard answers', () => {
  const page = read('ios/www/index.html');
  assert.ok(page.indexOf('<script src="tailscale-guide.js"></script>') > 0 && page.indexOf('tailscale-guide.js') < page.indexOf('const G = window.WizardTailscaleGuide'));
  assert.match(page, /<section class="card" id="guide"[^>]*hidden><\/section>/);
  assert.match(page, /call\('check', \{ address: g\.address \}\)/);
  assert.match(page, /e\.code === 'offline' && G\.applies/, 'only a Wizard that never answered gets the guide');
  assert.match(page, /if \(r && r\.offline && on && \(await tailscaleOn\(\)\)\)/, 'only answers found with Tailscale on count');
  assert.match(page, /if \(g\.on !== undefined && on !== g\.on\) \{ g\.missing = null; g\.notFound = 0; \}/, 'a reason found while Tailscale was off does not carry over');
  assert.match(page, /else if \(g\.notFound >= 2\) paintGuide\(on, true\)/, '"not on your network" needs two in a row');
  const swift = read('ios/native/App/App/WizardViewController.swift');
  for (const method of ['tailscale', 'check', 'openTailscale']) assert.match(swift, new RegExp(`CAPPluginMethod\\(name: "${method}"`));
  assert.match(swift, /apps\.apple\.com\/app\/tailscale\/id1470499037/);
  // A Wizard that hangs (Tailscale off, its computer off) must not leave a black screen: a watchdog shows the guide.
  assert.match(swift, /func watchUnreachable\(/);
  assert.match(swift, /hopeless \? 1\.5 : 10/);
  // No black screen meanwhile: the connect page's own full-screen loader covers the web view from launch.
  assert.match(swift, /showLoadingCover\(over: web, host: WizardOrigin\.host\(wizard\)\)/);
  assert.match(swift, /parts\.fragment = "loading=" \+/);
  assert.match(page, /get\('loading'\);\n\s+if \(loading !== null\)/);
  assert.match(swift, /if !connectMode \{ watchUnreachable\(web\) \}/);
  assert.match(swift, /"changing": connectMode && WizardAddress\.current != nil && !unreachableMode/, 'the guide, not Change Wizard');
});

test('a check still running for a guide the owner left doesn’t stop the next guide’s checks', () => {
  const page = read('ios/www/index.html');
  assert.doesNotMatch(page, /guideBusy/, 'no page-wide busy flag');
  assert.match(page, /if \(!guide \|\| guide\.busy\) return;/);
  assert.match(page, /g\.busy = true;[^]*finally \{ g\.busy = false; \}/);
});
