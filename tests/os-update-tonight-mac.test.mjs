// wizard-os#1672 on a Wizard for Mac: with an App Manager that sends `night`, the Mac's own update banner
// (core/os-update-flow.js) asks Ask me's owner Update now · Tonight · Later; Tonight is saved on the box, so the banner
// then says it installs tonight with only Update now, and Later (saved on the box too) hides it until the morning.
// For testers no longer says "installs soon" there. Runs the real os-updates.js + os-update-flow.js in a vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL(`../web/core/${f}`, import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const NIGHT = { from: 1, to: 5, zone: 'Europe/Lisbon', zone_source: 'box', tonight: false, later: false };
const MAC = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.840', latest: '0.3.843', update_available: true, unpinned: false,
  checked: true, installing: false, by_host: true, auto_installs: 'host', night: NIGHT };

function el(tag = 'div') {
  const e = { tagName: tag, id: '', className: '', innerHTML: '', dataset: {}, style: {}, attrs: {}, handlers: {}, children: [],
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(n, f) { this.handlers[n] = f; }, appendChild(c) { this.children.push(c); nodes.set(c.id, c); },
    prepend(c) { this.appendChild(c); }, remove() { nodes.delete(this.id); }, querySelector: () => null, querySelectorAll: () => [] };
  return e;
}
let nodes;
async function mac(reply) {
  nodes = new Map();
  const posts = [], toasts = [], store = new Map();
  const ctx = {
    console, URL, JSON, Promise, Date, Math, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    location: { href: 'https://box.ts.net/wizard-os-home/' },
    fetch: async (url, o = {}) => {
      const body = o.body ? JSON.parse(o.body) : null; if (body) posts.push(body);
      return { ok: true, status: 200, json: async () => reply(o.method || 'GET', body) };
    },
  };
  ctx.document = { hidden: false, body: el('body'), documentElement: el('html'), currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' },
    getElementById: id => nodes.get(id) || null, createElement: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  ctx.window = ctx;
  ctx.__wos = { toast: (...a) => toasts.push(a) };
  ctx.WosSettings = { register() {}, refresh() {} };
  ctx.dispatchEvent = () => {}; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(read('os-updates.js'), ctx);
  vm.runInContext(read('os-update-flow.js'), ctx);
  await tick(); await tick();
  const banner = () => { ctx.WosUpdateFlow.render?.(); const b = nodes.get('dvOsu'); return b ? { text: /<span class="dv-um">([^<]*)</.exec(b.innerHTML)?.[1], buttons: [...b.innerHTML.matchAll(/data-osuf="([a-z]+)">([^<]+)</g)].map(m => [m[1], m[2]]), el: b } : null; };
  const tap = a => nodes.get('dvOsu').handlers.click({ target: { closest: () => ({ dataset: { osuf: a } }) } });
  const pill = () => { ctx.WosUpdateFlow.render(); return nodes.get('dvOsu')?.innerHTML || ''; };
  return { web: w => { ctx.WizWebUpdate = w; }, minimize: () => { ctx.WosUpdateFlow.back(); }, pill, U: ctx.WosUpdates, F: ctx.WosUpdateFlow, banner, tap, posts, toasts };
}

test('Mac Ask me banner: Later · Tonight · Update now; Tonight is saved on the box and stops the asking', async () => {
  let st = MAC;
  const h = await mac((m, body) => {
    if (body?.action === 'tonight') st = { ...st, night: { ...NIGHT, tonight: true } };
    return st;
  });
  assert.ok(h.F, 'the Mac flow loaded');
  await h.U.load(true); await tick();
  const b = h.banner();
  assert.equal(b.text, 'WizardOS 0.3.843 is ready');
  assert.deepEqual(b.buttons, [['later', 'Later'], ['tonight', 'Tonight'], ['confirm', 'Update now']]);
  h.tap('tonight'); await tick(); await tick(); await tick();
  assert.deepEqual(h.posts, [{ action: 'tonight' }]);
  const t = h.banner();
  assert.equal(t.text, 'WizardOS 0.3.843 installs tonight');
  assert.deepEqual(t.buttons, [['confirm', 'Update now']]);
  const card = h.F.card();
  assert.equal(card.line, '0.3.843 · installs tonight');
  assert.equal(card.more, undefined);
});

test('Mac Ask me: Later is saved on the box and hides the banner; the Settings card keeps all three answers', async () => {
  let st = MAC;
  const h = await mac((m, body) => {
    if (body?.action === 'later') st = { ...st, night: { ...NIGHT, later: true } };
    return st;
  });
  await h.U.load(true); await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.F.card().more)), [['tonight', 'Tonight'], ['later', 'Later']]);
  assert.equal(h.banner().text, 'WizardOS 0.3.843 is ready');
  h.tap('later'); await tick(); await tick(); await tick();
  assert.deepEqual(h.posts, [{ action: 'later' }]);
  assert.equal(h.banner(), null);
});

test('Mac For testers on Automatic says tonight, never soon, once the App Manager sends `night`', async () => {
  const h = await mac(() => ({ ...MAC, mode: 'auto' }));
  await h.U.load(true); await tick();
  assert.equal(h.banner().text, 'WizardOS 0.3.843 installs tonight');
  assert.match(h.U.html(), /Installs between 1 and 5 a\.m\. your time, when you’re not using your Mac, after a 5-minute heads-up you can stop\./);
  const old = await mac(() => ({ ...MAC, mode: 'auto', night: undefined }));   // an older App Manager: as before
  await old.U.load(true); await tick();
  assert.equal(old.banner().text, 'WizardOS 0.3.843 installs soon');
});

test('Mac banner with an App Manager that keeps Skip and Off: Skip · Tonight · Update now, once a day; Off never asks (wizard-os#1672)', async () => {
  const N2 = { ...NIGHT, quiet_minutes: 30, check_minutes: 30, skip: null, asked_today: false };
  let st = { ...MAC, night: N2, prompt: { show: true, version: '0.3.843' } };
  const h = await mac((method, body) => {
    if (body?.action === 'skip') st = { ...st, night: { ...N2, skip: body.version, asked_today: true }, prompt: { show: false, version: '0.3.843' } };
    return st;
  });
  await h.U.load(true); await tick();
  assert.deepEqual(h.banner().buttons, [['skip', 'Skip'], ['tonight', 'Tonight'], ['confirm', 'Update now']]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.F.card().more)), [['tonight', 'Tonight'], ['skip', 'Skip']]);
  h.tap('skip'); await tick(); await tick(); await tick();
  assert.deepEqual(h.posts, [{ action: 'skip', version: '0.3.843' }]);
  assert.equal(h.banner(), null);
  assert.equal(h.F.card().line, '0.3.843 · skipped');
  const off = await mac(() => ({ ...MAC, mode: 'off', night: N2, prompt: { show: false, version: '0.3.843' } }));
  await off.U.load(true); await tick();
  assert.equal(off.banner(), null, 'Off never asks');
});

test('Mac: while it updates the Settings card names the pill\'s own step with its spinner, never "Wizard update ready" (wizard-ux#3391)', async () => {
  const at = () => Math.floor(Date.now() / 1000), up = phase => ({ host_update: { id: 'u1', phase, target: '0.3.843', result: null, reason: null, at: at() } });
  const DOWN = { error: 'down' };
  let st = MAC; const h = await mac(() => st);
  h.web({ pending: true, version: 'v:abc', reloadStatus: () => ({}), render() {} });
  assert.equal(h.U.card().state, 'reload', 'nothing runs: the interface is offered');
  // In the order a Mac goes through them; `away` = nothing answers while WizardOS restarts.
  for (const [status, word, away] of [[{ host_pending: { target: '0.3.843' } }, 'Backing up'], [up('stopping'), 'Backing up'], [up('stopping'), 'Restarting', true], [up('updating'), 'Installing'], [{ installing: true }, 'Installing'], [up('verifying'), 'Verifying']]) {
    st = away ? DOWN : { ...MAC, ...status }; await h.U.load(true);
    const c = h.U.card(), html = h.U.cardHtml(), row = h.U.html({ aboutTab: 'system' });
    assert.deepEqual([c.state, c.title, c.line, c.action], ['building', 'Updating WizardOS', `0.3.843 · ${word}…`, ''], word);
    assert.match(html, /<i class="osu-ring"/); assert.match(row, new RegExp(`osu-ring[^]*0\\.3\\.843 · ${word}…`)); assert.doesNotMatch(html + row, /Wizard update ready|osu="reload"/);
    h.minimize(); assert.match(h.pill(), new RegExp(`class="osu-ring"[^]*Updating WizardOS · ${word}…`), 'the same word in the pill');
  }
  st = { ...MAC, ...up('restoring') }; await h.U.load(true);
  assert.deepEqual([h.U.card().state, h.U.card().title, h.U.card().line], ['building', 'Putting WizardOS back', 'The update didn’t finish']);
  st = { ...MAC, host_update: { id: 'u1', phase: 'done', target: '0.3.843', result: 'failed', reason: 'installer', at: at() } }; await h.U.load(true);
  assert.equal(h.U.card().state, 'reload', 'over: the interface is offered again');
});

test('Mac banner: an update that would start by itself but is stuck says on hold (wizard-app-manager#2034)', async () => {
  const check_stuck = { since: 1, what: 'x', why: 'y' }, hold = /^WizardOS update on hold/;
  const text = async s => (await mac(() => ({ ...MAC, check_stuck, ...s }))).banner().text;
  assert.match(await text({ mode: 'auto' }), hold);
  assert.match(await text({ night: { ...NIGHT, tonight: true } }), hold);
  assert.match(await text({ when_idle: { target: '0.3.843', requested_at: 'x' } }), hold);
  assert.match(await text({}), /is ready$/);
  assert.match(await text({ mode: 'auto', check_stuck: null }), /installs tonight/);
});
