// One onboarding on two devices (try-wizard issue 342): a phone paired with a Wizard whose Mac setup is still running
// opens that one setup (on the Wizard's private address under /wizard-setup/) instead of starting a Welcome of its
// own (Name your Wizard, Pick a skin, Say hello: a second onboarding and a second welcome chat). Every other Wizard
// (nothing at that path) keeps its Welcome, and a Mac setup that is done leaves only the box's own answer. Runs the
// real web/core/welcome.js on the shared harness.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeBox, device, PF } from './fixtures/welcome-harness.mjs'

// A box whose /wizard-setup/api/state answers like the Mac setup page (or not at all: macSetup null).
function boxWithMacSetup(macSetup, opts = {}) {
  const box = fakeBox(opts), inner = box.fetch
  box.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/wizard-setup/api/state')) {
      box.calls.push('GET /wizard-setup/api/state')
      if (macSetup === null) return { ok: false, status: 404, json: async () => ({}) }
      if (macSetup === 'html') return { ok: true, status: 200, json: async () => { throw new SyntaxError('not json') } }
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(macSetup)) }
    }
    return inner(url, init)
  }
  return box
}

function phone(box, opts) {
  const d = device(box, opts)
  d.ctx.location.replace = url => { d.ctx.location.replaced = url }
  return d
}

test('a phone paired while the Mac setup runs opens that setup, never a Welcome of its own', async () => {
  const d = phone(boxWithMacSetup({ setup: 'wizard-mac-setup/1', done: false, step: '4' }, { name: 'Wizard', signedIn: true }))
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, '/wizard-setup/')
  assert.equal(d.doc.overlay ?? null, null, 'no Welcome card (no Name your Wizard, no Pick a skin, no Say hello)')
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello/)
})

test('no Mac setup on this Wizard: the Welcome opens as before', async () => {
  for (const answer of [null, 'html', { ok: true }]) {
    const d = phone(boxWithMacSetup(answer, { signedIn: true }))
    await d.boot()
    await d.advance(1000)
    assert.equal(d.ctx.location.replaced, undefined, `no redirect for ${JSON.stringify(answer)}`)
    assert.ok(d.doc.overlay, `the Welcome opens for ${JSON.stringify(answer)}`)
  }
})

test('Mac setup done: no redirect, and the box having seen its first run keeps the Welcome away', async () => {
  const d = phone(boxWithMacSetup({ setup: 'wizard-mac-setup/1', done: true }, { signedIn: true, firstRun: false }))
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined)
  assert.equal(d.doc.overlay ?? null, null, 'a phone paired after setup opens into its chats')
})

test("the Mac's own window never asks (it is showing that setup page itself)", async () => {
  const box = boxWithMacSetup({ setup: 'wizard-mac-setup/1', done: false }, { signedIn: true })
  const d = phone(box)
  d.doc.documentElement.dataset = { nativeChrome: 'mac' }
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined)
  assert.ok(!box.calls.includes('GET /wizard-setup/api/state'))
})

test('an owner already busy (talking) is never pulled away to the setup', async () => {
  const d = phone(boxWithMacSetup({ setup: 'wizard-mac-setup/1', done: false }, { signedIn: true }), { busy: () => true })
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined)
})

// A box that already has a chat (the Mac setup's first chat), still in its first run: the Mac setup is done and its
// page is off the private address (404 there), or the phone pairs later.
function boxWithAChat(opts) {
  const box = boxWithMacSetup(null, { signedIn: true, ...opts }), inner = box.fetch
  box.fetch = async (url, init = {}) => {
    if (/\/wizard\/hermes\/api\/sessions\?/.test(String(url))) {
      box.calls.push('GET sessions')
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 'wizard_first', title: 'Meet Merlin' }] }) }
    }
    return inner(url, init)
  }
  return box
}

test('a phone paired after Mac setup opens into its chats: no Pick a skin, no Say hello, first run left as it is', async () => {
  const box = boxWithAChat()
  let sent = 0
  const d = phone(box, { send: async () => { sent++; return { sessionId: 's2' } } })
  await d.boot()
  await d.advance(1000)
  assert.equal(d.doc.overlay ?? null, null, 'no Welcome card')
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello/)
  assert.equal(sent, 0, 'no second welcome chat')
  // try-wizard #346 (reverted in #352) marked the first run seen, which took the private AI offer away from the Mac.
  assert.ok(!box.calls.some(c => c.startsWith('POST /wizard/v1/setup/seen')), 'the box keeps its first run (the Mac still gets its offer)')
})

// Messenger installed on the box, holding these chat accounts (its /api/agent-levels, wizard-messenger#342).
const APPS_M = { 'wizard-claude': { url: '/wizard-claude/' }, 'wizard-chatgpt': { url: '/wizard-chatgpt/' }, messenger: { url: '/messenger/' } }
function withMessenger(box, accounts = [{ network: 'whatsapp', name: 'Ana' }]) {
  const inner = box.fetch
  box.messenger = accounts
  box.fetch = async (url, init = {}) => {
    if (String(url) === '/messenger/api/agent-levels') return { ok: true, status: 200, json: async () => ({ app: 'messenger', accounts: box.messenger, agents: [], levels: [] }) }
    return inner(url, init)
  }
  return box
}
const phoneM = box => phone(box, { apps: APPS_M })

test('a Wizard with a chat: no private AI offer with the first chat; it shows on its own once private data is connected', async () => {
  const box = withMessenger(boxWithAChat({ pf: { ...PF, offer: null } }), [])
  const d = phoneM(box)
  await d.boot()
  await d.advance(1000)
  assert.equal(d.doc.overlay ?? null, null, 'nothing over the first chat (James walkthrough, 9 Dec)')
  box.messenger = [{ network: 'whatsapp', name: 'Ana' }]
  await d.advance(16000)
  assert.match(d.html(), /Want a fully private AI\?/)
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello/)
})

test('a fresh Wizard with no chat yet keeps its Welcome', async () => {
  const d = phone(boxWithMacSetup(null, { signedIn: true }))
  await d.boot()
  await d.advance(1000)
  assert.ok(d.doc.overlay, 'the Welcome opens')
  assert.match(d.html(), /Pick a skin|Say hello/)
})

// ── try-wizard issue 342, Oscar's redo (sprint mode, 8 Dec) ──

// A box whose Mac setup is done: /wizard-setup/api/state stays on the private address and only says where to go.
function boxDoneWithFirstChat(opts) {
  const box = fakeBox({ signedIn: true, ...opts }), inner = box.fetch
  box.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/wizard-setup/api/state')) { box.calls.push('GET /wizard-setup/api/state'); return { ok: true, status: 200, json: async () => ({ setup: 'wizard-mac-setup/1', done: true, firstSessionId: 'wizard_first', target: '/wizard-os-home/?session=wizard_first' }) } }
    if (/\/wizard\/hermes\/api\/sessions\?/.test(u)) { box.calls.push('GET sessions'); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'wizard_first', title: 'Meet Merlin' }] }) } }
    return inner(url, init)
  }
  return box
}

test('a phone paired after Mac setup opens straight into the one first chat', async () => {
  const d = phone(boxDoneWithFirstChat())
  const routed = []
  d.ctx.WizCore = { deeplink: { route: href => { routed.push(href); return true } } }
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined, 'never sent to the setup page')
  assert.equal(routed.length, 1)
  assert.match(routed[0], /\?session=wizard_first$/)
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello/)
})

test('a phone that just left an unreachable setup page keeps today\'s Welcome instead of bouncing back (no stuck screen)', async () => {
  const d = phone(boxWithMacSetup({ setup: 'wizard-mac-setup/1', done: false, step: '2' }, { signedIn: true }))
  const ss = new Map([['wizard.mac-setup-left-at', String(Date.now())]])
  d.ctx.sessionStorage = { getItem: k => ss.get(k) ?? null, setItem: (k, v) => ss.set(k, String(v)) }
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined, 'not sent back to the setup page')
  assert.ok(d.doc.overlay, 'the Welcome opens as before this change')
  assert.ok(d.log().includes('boot:mac-setup:left'))
})

test('a setup page that hangs is no answer: the phone keeps its Welcome', async () => {
  const box = fakeBox({ signedIn: true }), inner = box.fetch
  box.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/wizard-setup/api/state')) throw new Error('timed out')
    return inner(url, init)
  }
  const d = phone(box)
  await d.boot()
  await d.advance(1000)
  assert.equal(d.ctx.location.replaced, undefined)
  assert.ok(d.doc.overlay, 'the Welcome opens')
})

// Two devices on one fake Agent Service (its private-first answers are written by POST, as wizard-agent-service does).
function sharedBox(pf) {
  const box = boxWithAChat({ pf }), inner = box.fetch
  box.pfState = { ...pf }; box.offers = []
  box.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/wizard/v1/private-first')) {
      if ((init.method || 'GET') === 'POST') { const { offer } = JSON.parse(init.body); box.offers.push(offer); box.pfState = { ...box.pfState, offer } }
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(box.pfState)) }
    }
    return inner(url, init)
  }
  return box
}

test('the offer is answered once: the Mac answers Later, the phone (stale, same offer open) closes by itself', async () => {
  const box = withMessenger(sharedBox({ ...PF, offer: null }))
  const mac = phoneM(box), ph = phoneM(box)
  await mac.boot(); await ph.boot()
  await mac.advance(1000); await ph.advance(1000)
  assert.match(mac.html(), /Want a fully private AI\?/)
  assert.match(ph.html(), /Want a fully private AI\?/)
  mac.press('offer', { offer: 'later' })
  await mac.advance(1000)
  await ph.advance(4000)
  assert.deepEqual(box.offers, ['later'], 'one answer written')
  assert.equal(ph.doc.overlay ?? null, null, 'the phone closed its copy')
  assert.ok(ph.log().includes('offer:answered-elsewhere'))
})

test('both devices answer at the same moment: each answer lands once, neither device is left with the offer', async () => {
  const box = withMessenger(sharedBox({ ...PF, offer: null }))
  const mac = phoneM(box), ph = phoneM(box)
  await mac.boot(); await ph.boot()
  await mac.advance(1000); await ph.advance(1000)
  mac.press('offer', { offer: 'declined' }); ph.press('offer', { offer: 'later' })
  await mac.advance(5000); await ph.advance(5000)
  assert.deepEqual([...box.offers].sort(), ['declined', 'later'], 'each device wrote its own answer once, nothing more')
  assert.equal(mac.doc.overlay ?? null, null, 'the Mac is not left with the offer')
  assert.equal(ph.doc.overlay ?? null, null, 'the phone is not left with the offer')
})

test('a resumed Later offer (Settings › Finish setting up) stays open while the answer is unchanged', async () => {
  const box = sharedBox({ ...PF, offer: 'later' })
  const d = phone(box)
  await d.boot(); await d.advance(1000)
  assert.equal(d.doc.overlay ?? null, null, 'Later: no offer at boot')
  d.W.open('private')   // what Settings › Privacy › Finish setting up private AI does
  await d.advance(0)
  assert.match(d.html(), /Want a fully private AI\?/)
  await d.advance(10000)
  assert.match(d.html(), /Want a fully private AI\?/, 'unchanged Later is not an answer from elsewhere')
  assert.ok(!d.log().includes('offer:answered-elsewhere'))
})

test('the offer stays while nobody has answered it', async () => {
  const d = phoneM(withMessenger(boxWithAChat({ pf: { ...PF, offer: null } })))
  await d.boot()
  await d.advance(10000)
  assert.match(d.html(), /Want a fully private AI\?/)
})

// ── Miguel, 8 Dec: the phone comes after setup (the chat's Get Wizard on your phone banner) ──

test('a phone joining a set-up Wizard opens straight into its chat: no Welcome, no private AI offer', async () => {
  for (const firstRun of [true, false]) {
    const d = phone(boxWithAChat({ firstRun, pf: { ...PF, offer: null } }))
    d.doc.documentElement.dataset = { shell: 'phone' }
    const routed = []
    d.ctx.WizCore = { deeplink: { route: href => { routed.push(href); return true } } }
    await d.boot()
    await d.advance(1000)
    assert.equal(d.doc.overlay ?? null, null, `no Welcome card (first run ${firstRun})`)
    assert.doesNotMatch(d.html(), /Want a fully private AI\?|Name your|Pick a skin|Say hello/)
    assert.equal(routed.length, 1, `opened the chat (first run ${firstRun})`)
    assert.match(routed[0], /\?session=wizard_first$/)
  }
})

test('a phone on a brand-new Wizard (no chat yet) keeps its Welcome', async () => {
  const d = phone(boxWithMacSetup(null, { signedIn: true }))
  d.doc.documentElement.dataset = { shell: 'phone' }
  await d.boot()
  await d.advance(1000)
  assert.ok(d.doc.overlay, 'the Welcome opens')
})

// ── wizard-ux#3168: the chat onboarding's Meet chat has no Hermes message, so a box without state.db (the Mac guest)
// lists no chat at all; the box's chatOnboarding ui-preference still says the Wizard has its first chat ──

function boxWithOnboarding(chatOnboarding, opts = {}) {
  const box = boxWithMacSetup(null, { signedIn: true, pf: { ...PF, offer: null }, ...opts }), inner = box.fetch
  box.fetch = async (url, init = {}) => {
    const u = String(url)
    if (/\/wizard\/hermes\/api\/sessions\?/.test(u)) { box.calls.push('GET sessions'); return { ok: true, status: 200, json: async () => ({ data: opts.listed ? [{ id: 'wizard_newest', title: 'Later chat' }] : [] }) } }
    if (u.endsWith('/wizard/v1/ui-preferences')) { box.calls.push('GET ui-preferences'); return { ok: true, status: 200, json: async () => (chatOnboarding ? { chatOnboarding } : {}) } }
    return inner(url, init)
  }
  return box
}
function joiningPhone(box) {
  const d = phone(box)
  d.doc.documentElement.dataset = { shell: 'phone' }
  d.routed = []
  d.ctx.WizCore = { deeplink: { route: href => { d.routed.push(href); return true } } }
  return d
}

test('a phone paired mid chat onboarding (Meet chat not listed) opens that chat at the same step, no Welcome', async () => {
  const box = boxWithOnboarding({ chat: 'wizard_meet', host: 'mac', at: 'phone', log: ['bot:welcome:1'] })
  const d = joiningPhone(box)
  await d.boot()
  await d.advance(1000)
  assert.equal(d.doc.overlay ?? null, null, 'no Welcome card')
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello|Want a fully private AI\?/)
  assert.deepEqual(d.routed.map(h => h.replace(/^.*\?/, '?')), ['?session=wizard_meet'])
  assert.ok(!box.calls.some(c => /setup\/seen|POST .*sessions/.test(c)), 'first run left as it is, no chat made')
})

test('a phone paired after the onboarding finished opens into the chats: the newest one, or the Meet chat when none is listed', async () => {
  for (const listed of [false, true]) {
    const d = joiningPhone(boxWithOnboarding({ chat: 'wizard_meet', host: 'mac', at: 'done', log: ['bot:welcome:1'] }, { listed }))
    await d.boot()
    await d.advance(1000)
    assert.equal(d.doc.overlay ?? null, null, `no Welcome card (listed ${listed})`)
    assert.deepEqual(d.routed.map(h => h.replace(/^.*\?/, '?')), [listed ? '?session=wizard_newest' : '?session=wizard_meet'])
  }
})

test('a brand-new Wizard with no chat and no chat onboarding keeps its Welcome', async () => {
  const d = joiningPhone(boxWithOnboarding(null))
  await d.boot()
  await d.advance(1000)
  assert.ok(d.doc.overlay, 'the Welcome opens')
})
