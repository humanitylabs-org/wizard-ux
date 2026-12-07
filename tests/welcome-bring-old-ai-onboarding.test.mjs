// Bring what your old AI knows (wizard-ux issue 2510, switch wizard/bring-old-ai-onboarding, off by default): with the
// switch on the Welcome offers the Importer's own screen as an optional step before Say hello; off, it is today's.
// Runs the real web/core/welcome.js and web/core/config.js against a fake Agent Service (harness from
// welcome-bring-your-ai.test.mjs, with the window's message events and the Importer frame).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const welcome = readFileSync(new URL('../web/core/welcome.js', import.meta.url), 'utf8')
const config = readFileSync(new URL('../web/core/config.js', import.meta.url), 'utf8')
const wait = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 2)) }

function fakeBox({ name = 'Wizard', authenticated = false, failPut = false, live = true } = {}) {
  const box = { settings: { agent: { name, adapter: 'hermes-plugin' }, owner: { name: '' } }, puts: [] }
  const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) })
  box.fetch = async (url, init = {}) => {
    const u = String(url), method = init.method || 'GET'
    if (u.endsWith('/wizard/v1/bootstrap')) return live ? ok({ bootstrap: 1, settings: box.settings, capabilities: {}, endpoints: {} }) : ok({ error: 'down' }, 503)
    if (u.endsWith('/wizard/v1/settings') && method === 'PUT') {
      const input = JSON.parse(init.body); box.puts.push(input)
      if (failPut) return ok({ error: 'unavailable' }, 503)
      box.settings = { ...box.settings, ...input }; return ok({ settings: box.settings })
    }
    if (u.endsWith('/wizard/v1/settings')) return ok({ settings: box.settings })
    if (u.endsWith('/wizard/v1/setup')) return ok({ first_run: true })
    if (u.endsWith('/wizard/hermes/api/model/options')) return ok({ providers: [{ slug: 'anthropic', authenticated }] })
    // The private AI offer (wizard-ux issue 1800) was already answered: these tests are about Bring your AI.
    if (u.endsWith('/wizard/v1/private-first')) return ok({ on: false, private_agent: null, offer: 'declined' })
    return ok({})
  }
  return box
}

// A small DOM: the overlay keeps its handlers and the card keeps its HTML, so a test can read the copy and press buttons.
function device(box, { pointer = 'fine', tweaks = 'wizard/bring-old-ai-onboarding', mac = false } = {}) {
  const handlers = {}, store = new Map(), win = {}
  const frame = { contentWindow: { importer: true }, sandboxed: false, hasAttribute: a => a === 'sandbox' && frame.sandboxed }, nextBtn = { disabled: false, className: '', textContent: '' }
  const input = { value: '', disabled: false, focus() {}, select() {} }
  const card = { _html: '', classList: { toggle() {} }, focus() {},
    set innerHTML(h) { card._html = h; const m = /<input[^>]*value="([^"]*)"/.exec(h); if (m) input.value = m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') },
    get innerHTML() { return card._html },
    querySelector: s => (/input/.test(s) && /<input/.test(card._html) ? input : /h2/.test(s) ? { focus() {} } : null) }
  const overlay = { className: '', id: '', classList: { add() {}, remove() {}, toggle() {} }, set innerHTML(h) {}, get innerHTML() { return '' },
    addEventListener: (t, f) => { handlers[t] = f }, remove() { overlay.removed = true },
    querySelector: s => (s === '.wl-card' ? card : /input/.test(s) && /<input/.test(card._html) ? input : s === 'form' ? { requestSubmit() { handlers.submit({ preventDefault() {} }) } }
      : s === '.wl-embed iframe' && /<iframe/.test(card._html) ? frame : s === '[data-wl="bring-next"]' && /bring-next/.test(card._html) ? nextBtn : null),
    querySelectorAll: () => [] }
  const doc = { createElement: () => overlay, body: { appendChild() {} }, documentElement: { classList: { add() {}, remove() {} }, dataset: mac ? { nativeChrome: 'mac' } : {}, getAttribute: a => (a === 'data-tweaks' ? tweaks : null) }, baseURI: 'https://box.test/wizard-os-home/', activeElement: null, addEventListener() {}, hidden: false }
  const ctx = {
    console, URL, URLSearchParams, Promise, JSON, Date, Math, String, Object, Array, Error, Map, Set,
    fetch: (u, i) => box.fetch(u, i), CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail } },
    setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 5)), clearTimeout,
    AbortController, AbortSignal, requestAnimationFrame: f => setTimeout(f, 0), matchMedia: () => ({ matches: pointer === 'fine' }),
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    addEventListener: (t, f) => { win[t] = f }, removeEventListener: (t, f) => { if (win[t] === f) delete win[t] }, dispatchEvent() {},
    document: doc, location: { href: 'https://box.test/wizard-os-home/desktop.html', origin: 'https://box.test' },
    Intl, navigator: { userAgent: 'test' },
  }
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(config, ctx)
  vm.runInContext(welcome, ctx)
  const W = ctx.WosWelcome
  const press = act => handlers.click({ target: { closest: s => (s === '[data-wl]' ? { dataset: { wl: act } } : null) } })
  const submit = () => handlers.submit({ preventDefault() {} })
  const boot = async (apps = {}) => { W.boot({ app: id => apps[id] || null, deeplinked: () => false, busy: () => false, send: async () => ({ sessionId: 's1' }) }); await wait() }
  const fromImporter = (data, { source = frame.contentWindow, origin = 'https://box.test' } = {}) => win.message?.({ source, data, origin })
  return { W, ctx, card, input, press, submit, boot, html: () => card._html, fromImporter, nextBtn, frame, win }
}

const IMPORTER = { importer: { id: 'importer', url: '/importer/' } }
const withSkins = d => { d.ctx.WosSkin = { list: [{ id: 'nebula', name: 'Nebula', t: {} }], current: 'nebula', set() {} }; return d }
const dots = h => (h.match(/class="wl-dots"[^]*?<\/div>/)[0].match(/<i /g) || []).length
const LINE = /Optional\. Used ChatGPT, Claude or another agent\? Ana keeps what it knew as history it can look up\. Nothing is saved until you approve it\./

test('switch off: the Welcome is today\'s, Importer or not (same steps, same dots, no message listener)', async () => {
  for (const tweaks of ['', 'wizard/private-first-setup']) {
    const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true }), { tweaks }))
    await d.boot(IMPORTER)
    assert.match(d.html(), /Pick a skin/)
    assert.equal(dots(d.html()), 3) // AI, skin, hello
    d.press('next')
    assert.match(d.html(), /Say hello/)
    assert.doesNotMatch(d.html(), /Bring what your old AI knows|<iframe/)
    assert.equal(d.W.back(), 'welcome')
    assert.match(d.html(), /Pick a skin/)
    d.W.close(); d.W.open('bring') // an old link to the step still shows Say hello
    assert.doesNotMatch(d.html(), /Bring what your old AI knows|<iframe/)
    assert.match(d.html(), /Say hello/)
  }
})

test('switch on: after Pick a skin the Importer shows inside the card; Not now skips; Back from Say hello returns', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  assert.match(d.html(), /Pick a skin/)
  assert.equal(dots(d.html()), 4) // AI, skin, bring, hello
  d.press('next')
  assert.match(d.html(), /<h2 tabindex="-1">Bring what your old AI knows<\/h2>/)
  assert.match(d.html(), LINE)
  const frame = d.html().match(/<iframe[^>]*>/)[0]
  assert.match(frame, /src="https:\/\/box\.test\/importer\/\?embedded=1"/)
  assert.match(frame, /allow="geolocation 'none'"/)
  assert.match(frame, /aria-label="Importer"/)
  assert.doesNotMatch(frame, /title=/) // a title shows as a tooltip over the Importer
  assert.match(d.html(), /class="wl-skip" data-wl="bring-next">Not now</)
  assert.doesNotMatch(d.html(), /Bring my AI/)
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
  assert.ok(d.W.log.includes('bring:skipped'))
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /Bring what your old AI knows/) // Back from Say hello lands on this step
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /Pick a skin/)
})

test('Not now is disabled while the Importer reads or imports; Continue (primary) once something came in', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  d.press('next')
  d.fromImporter({ source: 'wizard-importer', view: 'scanning', imported: 0 })
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.textContent], [true, 'Not now'])
  d.press('bring-next') // a disabled button's click never skips
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /Bring what your old AI knows/) // Back never leaves a running read
  d.fromImporter({ source: 'wizard-importer', view: 'importing', imported: 0 })
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.textContent], [true, 'Not now'])
  d.fromImporter({ source: 'wizard-importer', view: 'done', imported: 0 })
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.className, d.nextBtn.textContent], [false, 'wl-primary', 'Continue'])
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
  assert.ok(d.W.log.includes('bring:done'))
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /class="wl-primary" data-wl="bring-next">Continue</) // what came in still counts
})

test('imported > 0 alone turns it into Continue', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  d.press('next')
  d.fromImporter({ source: 'wizard-importer', view: 'home', imported: 2 })
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.className, d.nextBtn.textContent], [false, 'wl-primary', 'Continue'])
})

test('messages from another origin, another source or another window are ignored', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  d.press('next')
  d.fromImporter({ source: 'wizard-importer', view: 'importing', imported: 0 }, { origin: 'https://evil.test' })
  d.fromImporter({ source: 'wizard-importer', view: 'importing', imported: 0 }, { origin: 'null' }) // not sandboxed: never null
  d.fromImporter({ source: 'something-else', view: 'importing', imported: 0 })
  d.fromImporter({ source: 'wizard-importer', view: 'done', imported: 4 }, { source: { other: true } })
  d.fromImporter(null)
  d.fromImporter('wizard-importer')
  assert.match(d.html(), /class="wl-skip" data-wl="bring-next">Not now</)
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.textContent], [false, ''])
  // The browser owner boundary sandboxes the frame: its messages come with the opaque origin and count from it only.
  d.frame.sandboxed = true
  d.fromImporter({ source: 'wizard-importer', view: 'importing', imported: 0 }, { origin: 'null' })
  assert.equal(d.nextBtn.disabled, true)
  d.fromImporter({ source: 'wizard-importer', view: 'done', imported: 1 }, { origin: 'null', source: { other: true } })
  assert.equal(d.nextBtn.disabled, true)
})

test('the Importer not installed: the step installs it the Store\'s way and says so; Not now still works', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot({})
  d.press('next')
  assert.match(d.html(), /Bring what your old AI knows/)
  assert.match(d.html(), /Getting the Importer ready\u2026 This takes a minute the first time\./)
  assert.match(d.html(), /class="wl-skip" data-wl="bring-next">Not now</)
  await wait(40) // this fake Store has no Importer
  assert.match(d.html(), /The Importer isn\u2019t in the App Store right now\. You can bring it later from Setup\./)
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
})

test('Reconnect your AI never offers it', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: false })))
  d.ctx.fetch = async (u, i) => String(u).endsWith('/wizard/v1/setup') ? { ok: true, status: 200, json: async () => ({ first_run: false }) } : fakeBox({ name: 'Ana' }).fetch(u, i)
  await d.boot(IMPORTER)
  assert.match(d.html(), /Reconnect your AI/)
  assert.doesNotMatch(d.html(), /Bring what your old AI knows/)
})

test('switch on, Mac window: never shown (Mac setup already offered it)', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true }), { mac: true }))
  await d.boot(IMPORTER)
  assert.equal(dots(d.html()), 3)
  d.press('next')
  assert.match(d.html(), /Say hello/)
  assert.doesNotMatch(d.html(), /Bring what your old AI knows/)
})

test('closing the Welcome stops listening to the Importer', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  assert.equal(typeof d.win.message, 'function')
  d.W.close()
  assert.equal(d.win.message, undefined)
})
