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

test('a phone paired after Mac setup opens into its chats: no Pick a skin, no Say hello, the box hears seen', async () => {
  const box = boxWithAChat()
  let sent = 0
  const d = phone(box, { send: async () => { sent++; return { sessionId: 's2' } } })
  await d.boot()
  await d.advance(1000)
  assert.equal(d.doc.overlay ?? null, null, 'no Welcome card')
  assert.doesNotMatch(d.html(), /Name your|Pick a skin|Say hello/)
  assert.equal(sent, 0, 'no second welcome chat')
  assert.ok(box.calls.some(c => c.startsWith('POST /wizard/v1/setup/seen')), 'no other device starts a Welcome either')
})

test('a Wizard with a chat whose private AI offer is still open shows only that offer', async () => {
  const d = phone(boxWithAChat({ pf: { ...PF, offer: null } }))
  await d.boot()
  await d.advance(1000)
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
