// Get Wizard on your phone (ux#2573): Mac setup has no phone step any more, so the desktop shows a slim banner until
// a phone has opened this Wizard. Runs the real web/core/phone-banner.js on the real web/core/phone-connect.js with a
// fake box answering /wizard/v1/setup/phone, and checks: when the banner shows (only on a definite "no phone yet"),
// that it goes once a phone is seen or it is dismissed, the sheet's open / Back / close, and that the phone shell
// tells the Wizard a phone opened it (setup.phone_seen_at, once, every other setup field sent back as read).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const banner = fs.readFileSync(new URL('../web/core/phone-banner.js', import.meta.url), 'utf8')
const connect = fs.readFileSync(new URL('../web/core/phone-connect.js', import.meta.url), 'utf8')
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)) }

function el(doc, tag = 'div') {
  const n = {
    tagName: tag.toUpperCase(), className: '', innerHTML: '', dataset: {}, style: {}, isConnected: true, attrs: {}, kids: {},
    listeners: [], classList: { add() {} },
    setAttribute(k, v) { n.attrs[k] = v }, getAttribute(k) { return n.attrs[k] ?? null },
    addEventListener(type, fn) { n.listeners.push(fn) }, removeEventListener() {},
    remove() { n.isConnected = false; doc.body.nodes = doc.body.nodes.filter(x => x !== n) },
    // The banner and its sheet ask for a few named parts; each is a child element of its own.
    querySelector(sel) { if (!/^\.pb-|canvas/.test(sel)) return null; return (n.kids[sel] ||= el(doc, sel === 'canvas' ? 'canvas' : 'div')) },
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ height: 0, bottom: 0 }),
    getClientRects: () => [],
    // A click on a part: what e.target.closest('[data-pb...]') finds.
    click(pb) { const target = { closest: sel => (sel === '[data-pb]' || sel === `[data-pb="${pb}"]`) ? { dataset: { pb } } : null }; n.listeners.forEach(fn => fn({ target })) },
  }
  return n
}

// A shell page with the real phone-connect and phone-banner on it. `step` is what the box's Phone Setup answers
// (a status number for an error); `shell` 'phone' is the phone shell; `protocol` its address.
function page({ step = 'off', status = 200, shell = 'desktop', protocol = 'https:', framed = false, stored = {}, settings, mac = null, pills = [] } = {}) {
  const timers = [], intervals = [], requests = [], store = { ...stored }
  let answer = { step, status }
  // `mac`: what the Mac window's door relays from the setup page's /api/phone (null: no such door, 404).
  let macAnswer = mac
  const box = { settings: settings ? JSON.parse(JSON.stringify(settings)) : null }
  const doc = { readyState: 'complete', visibilityState: 'visible', addEventListener() {}, head: { appendChild() {} },
    documentElement: { dataset: shell ? { shell } : {} },
    getElementById: id => id === 'bar' ? { getBoundingClientRect: () => ({ height: 40, top: 0, bottom: 40 }) } : null,
    querySelectorAll: () => pills.map(r => ({ getBoundingClientRect: () => r })) }
  doc.body = { nodes: [], appendChild(n) { n.isConnected = true; doc.body.nodes.push(n); return n } }
  doc.createElement = tag => el(doc, tag)
  const s = {
    console, JSON, Date, Promise, String, Object, Array, Math, Set, Map, URL, Error, encodeURIComponent, AbortController,
    document: doc, location: { protocol }, devicePixelRatio: 1,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v) } },
    getComputedStyle: () => ({ visibility: 'visible' }), addEventListener() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimeout() {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length }, clearInterval() {},
    fetch: async (url, init = {}) => {
      const method = init.method || 'GET'
      requests.push(method + ' ' + url + (init.body && init.body !== '{}' ? ' ' + init.body : ''))
      if (url === '/wizard/mac-setup/phone' || url === '/wizard/mac-setup/phone/start') {
        if (!macAnswer) return { ok: false, status: 404, json: async () => ({}) }
        if (method === 'POST' && macAnswer.step === 'off') macAnswer = { ...macAnswer, step: 'signin', signin_url: 'https://login.tailscale.com/a/abc123' }
        return { ok: true, status: 200, json: async () => ({ ...macAnswer }) }
      }
      if (url === '/wizard/v1/setup/phone') {
        if (answer.status !== 200) return { ok: false, status: answer.status, json: async () => ({}) }
        return { ok: true, status: 200, json: async () => ({ step: answer.step, phones: answer.step === 'phone_seen' ? [{ name: 'Pixel', os: 'android', online: true }] : [] }) }
      }
      if (url === '/wizard/v1/settings') {
        if (!box.settings) return { ok: false, status: 404, json: async () => ({}) }
        if (method === 'PUT') { const patch = JSON.parse(init.body); Object.assign(box.settings, patch); return { ok: true, status: 200, json: async () => ({}) } }
        return { ok: true, status: 200, json: async () => ({ settings: JSON.parse(JSON.stringify(box.settings)) }) }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    },
  }
  s.window = s
  s.top = framed ? {} : s
  vm.runInNewContext(connect, s)
  vm.runInNewContext(banner, s)
  return {
    s, doc, store, requests, box,
    set step(v) { answer = { step: v, status: 200 } },
    set mac(v) { macAnswer = v },
    get macAnswer() { return macAnswer },
    // Runs the timers the page has set so far whose delay is at most `upTo` ms (the banner's first look, the phone mark).
    // Repeating checks (every minute) run too when `upTo` reaches them.
    async wait(upTo = 5000) {
      const due = timers.splice(0).filter(t => t.ms <= upTo)
      for (const t of due) t.fn()
      for (const t of intervals) if (t.ms <= upTo) t.fn()
      await settle()
    },
    get bar() { return doc.body.nodes.find(n => n.className === 'pb-banner') || null },
    get sheet() { return doc.body.nodes.find(n => n.className === 'pb-scrim') || null },
  }
}

test('no phone connected yet: the desktop shows the banner, which opens the phone-connect sheet', async () => {
  const p = page({ step: 'off' })
  assert.equal(p.bar, null, 'nothing before the first answer')
  await p.wait()
  assert.ok(p.bar, 'banner shown')
  assert.equal(p.s.WizPhoneBanner.shown, true)
  assert.match(p.bar.innerHTML, /Get Wizard on your phone/)
  assert.equal(p.bar.getAttribute('aria-label'), 'Get Wizard on your phone')

  p.bar.click('open')
  assert.equal(p.bar, null, 'the banner gives way to the sheet')
  assert.ok(p.sheet, 'sheet open')
  assert.equal(p.s.WizPhoneBanner.isOpen, true)
  // One QR only (Miguel, 8 Dec): no "Get the app" download code; where the app comes from is one small line.
  assert.ok(!/Get the app|pb-step|pb-qr/.test(p.sheet.innerHTML), 'no download QR, no numbered steps')
  assert.match(p.sheet.innerHTML, /class="pb-get">Don’t have the app yet\? Get it at <a href="https:\/\/aiwizards\.com\/android"/, 'one line with the Android link')
  await settle()
  assert.match(p.sheet.querySelector('.pb-pc').innerHTML, /Connect a device/, 'the shared phone-connect renders inside')

  // Back / Escape closes the sheet (the shared owner list asks back()); the banner comes back.
  assert.equal(p.s.WizPhoneBanner.back(), true)
  assert.equal(p.sheet, null)
  assert.ok(p.bar, 'banner back after closing the sheet')
  assert.equal(p.s.WizPhoneBanner.back(), false, 'nothing left to go back from')
})

test('dismissed with × it stays gone on this device, also after a reload', async () => {
  const p = page({ step: 'off' })
  await p.wait()
  p.bar.click('dismiss')
  assert.equal(p.bar, null)
  assert.equal(p.store['wizard.phone-banner.dismissed'], '1')

  const again = page({ step: 'off', stored: p.store })
  await again.wait()
  assert.equal(again.bar, null, 'no banner after a reload')
  assert.ok(!again.requests.length, 'and no Phone Setup checks once dismissed')
})

test('once a phone has opened this Wizard the banner goes, and an open sheet closes itself', async () => {
  const seen = page({ step: 'phone_seen' })
  await seen.wait()
  assert.equal(seen.bar, null, 'a Wizard whose phone is connected shows no banner')

  const p = page({ step: 'off' })
  await p.wait()
  p.bar.click('open')
  await settle()
  assert.ok(p.sheet)
  p.step = 'phone_seen'                  // the phone opens Wizard while the sheet is up
  await p.wait(60000)                    // the sheet's own next check
  assert.match(p.sheet.querySelector('.pb-pc').innerHTML, /Pixel is connected/, 'the sheet says so first')
  await p.wait(60000)                    // a moment later it closes itself
  assert.equal(p.sheet, null, 'sheet closed')
  assert.equal(p.bar, null, 'and no banner comes back')

  // A desktop left open: the minute check notices the phone and takes the banner away.
  const left = page({ step: 'off' })
  await left.wait()
  assert.ok(left.bar)
  left.step = 'phone_seen'
  await left.wait(60000)
  assert.equal(left.bar, null)
})

test('no definite "no phone yet" answer, no banner: an older box, a refused or failed check, Phone Setup unavailable', async () => {
  for (const opts of [{ status: 404 }, { status: 403 }, { status: 500 }, { step: 'unavailable' }]) {
    const p = page(opts)
    await p.wait()
    assert.equal(p.bar, null, JSON.stringify(opts))
  }
})

test('never inside a frame (a pinned app session)', async () => {
  const p = page({ step: 'off', framed: true })
  await p.wait()
  assert.equal(p.bar, null)
  assert.deepEqual(p.requests, [])
})

test('the phone shell over https tells the Wizard a phone opened it, once, keeping every other setup field', async () => {
  const settings = { setup: { seen_at: '2026-12-01T10:00:00.000Z', phone_started_at: '2026-12-01T10:05:00.000Z' }, other: { keep: true } }
  const p = page({ shell: 'phone', settings })
  await p.wait()
  assert.equal(p.bar, null, 'no banner on the phone itself')
  const put = p.requests.filter(r => r.startsWith('PUT '))
  assert.equal(put.length, 1)
  const sent = JSON.parse(put[0].slice('PUT /wizard/v1/settings '.length))
  assert.deepEqual(Object.keys(sent), ['setup'], 'only the setup section is written')
  assert.equal(sent.setup.seen_at, settings.setup.seen_at)
  assert.equal(sent.setup.phone_started_at, settings.setup.phone_started_at)
  assert.ok(!Number.isNaN(Date.parse(sent.setup.phone_seen_at)), 'phone_seen_at is a timestamp')
  assert.equal(p.store['wizard.phone-seen-marked'], '1')

  // Next boot on that phone: nothing is asked or written again.
  const again = page({ shell: 'phone', settings: p.box.settings, stored: p.store })
  await again.wait()
  assert.deepEqual(again.requests, [])
})

test('the phone shell leaves an already recorded phone visit alone, and never marks over plain http', async () => {
  const stamp = '2026-12-02T08:00:00.000Z'
  const p = page({ shell: 'phone', settings: { setup: { phone_seen_at: stamp } } })
  await p.wait()
  assert.deepEqual(p.requests, ['GET /wizard/v1/settings'])
  assert.equal(p.box.settings.setup.phone_seen_at, stamp)
  assert.equal(p.store['wizard.phone-seen-marked'], '1')

  const http = page({ shell: 'phone', protocol: 'http:', settings: { setup: {} } })
  await http.wait()
  assert.deepEqual(http.requests, [], 'a local (http) address is not the phone joining over its private address')
})

test('fresh Mac before the Tailscale sign-in: the Service says unavailable, the Mac setup page can start it: banner shows', async () => {
  // 8 Dec, Try Wizard 0.8.71: the guest has no private-access helper, so the Agent Service answers 'unavailable'
  // until `wam links` publishes the shell after the sign-in. The setup page (through the window's door) answers 'off'.
  const p = page({ step: 'unavailable', mac: { step: 'off', this_device: 'wizard', phones: [] } })
  await p.wait()
  assert.ok(p.bar, 'banner shown before Tailscale is signed in')
  assert.ok(p.requests.includes('GET /wizard/mac-setup/phone'))
  p.bar.click('open')
  await settle()
  assert.match(p.sheet.querySelector('.pb-pc').innerHTML, /Connect a device/, 'first step: join Tailscale')
  assert.match(p.sheet.innerHTML, /href="https:\/\/aiwizards\.com\/android"/, 'Android link is aiwizards.com/android')
  // Start goes to the setup page, which drives the guest's Tailscale: the sheet shows the sign-in.
  const pcEl = p.sheet.querySelector('.pb-pc'); pcEl.contains = () => true
  pcEl.listeners.forEach(fn => fn({ preventDefault() {}, target: { closest: () => ({ dataset: { pc: 'start' }, getAttribute: () => null }) } }))
  await settle(); await p.wait(2000)
  assert.ok(p.requests.includes('POST /wizard/mac-setup/phone/start'), JSON.stringify(p.requests))
  assert.ok(!p.requests.includes('POST /wizard/v1/setup/phone/start'), 'not the Service, which cannot start it here')
})

test('Service unavailable and no Mac door (a dev box): still no banner', async () => {
  const p = page({ step: 'unavailable', mac: null })
  await p.wait()
  assert.equal(p.bar, null)
  const q = page({ step: 'unavailable', mac: { step: 'unavailable' } })
  await q.wait()
  assert.equal(q.bar, null)
})

test('the banner sits below a WizardOS update pill at the top, never under it', async () => {
  const p = page({ step: 'off', pills: [{ height: 44, top: 40, bottom: 84 }] })
  await p.wait()
  assert.ok(p.bar)
  assert.equal(p.bar.style.top, '92px')
  const plain = page({ step: 'off' })
  await plain.wait()
  assert.equal(plain.bar.style.top, '48px', 'just under the top bar without a pill')
})
