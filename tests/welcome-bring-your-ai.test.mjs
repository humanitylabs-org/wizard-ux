// Bring what your old AI knows (Jan, 4 Dec 2026): an optional Welcome step before Say hello that shows the Importer
// app's own screen (installed on tap when the box doesn't have it). Not now skips it; Continue once something came in.
// It stays on Setup's Get set up list too. Runs the real web/core/welcome.js and web/core/config.js against a fake
// Agent Service (harness from welcome-name.test.mjs).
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
function device(box, { pointer = 'fine' } = {}) {
  const handlers = {}, store = new Map(), win = {}
  const frame = { contentWindow: { importer: true } }, nextBtn = { disabled: false, className: '', textContent: '' }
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
  const doc = { createElement: () => overlay, body: { appendChild() {} }, documentElement: { classList: { add() {}, remove() {} } }, baseURI: 'https://box.test/wizard-os-home/', activeElement: null, addEventListener() {}, hidden: false }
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
  const fromImporter = (data, source = frame.contentWindow) => win.message?.({ source, data })
  return { W, ctx, card, input, press, submit, boot, html: () => card._html, fromImporter, nextBtn }
}

const IMPORTER = { importer: { id: 'importer', url: '/importer/' } }
const withSkins = d => { d.ctx.WosSkin = { list: [{ id: 'nebula', name: 'Nebula', t: {} }], current: 'nebula', set() {} }; return d }
const dots = h => (h.match(/class="wl-dots"[^]*?<\/div>/)[0].match(/<i /g) || []).length

test('after Pick a skin the Welcome offers to bring what the old AI knew; Not now goes on to Say hello', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  assert.match(d.html(), /Pick a skin/)
  assert.equal(dots(d.html()), 4) // skin, bring, hello (+ AI before)
  d.press('next')
  assert.match(d.html(), /Bring what your old AI knows/)
  assert.match(d.html(), /Ana keeps what it knew as history it can look up\. Nothing is saved until you approve it\./)
  assert.match(d.html(), /data-wl="bring">Bring my AI</)
  assert.match(d.html(), /class="wl-skip" data-wl="bring-next">Not now</)
  assert.match(d.html(), /You can do this later in Setup\./)
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /Bring what your old AI knows/) // Back from Say hello returns to this step
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /Pick a skin/)
})

test('Bring my AI shows the Importer\'s own screen in the card; Back closes it, the step stays', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  d.press('next'); d.press('bring')
  assert.match(d.html(), /<iframe src="https:\/\/box\.test\/importer\/\?embedded=1"[^>]*title="Importer"/)
  assert.match(d.html(), /class="wl-frame wl-embed"/)
  assert.match(d.html(), /data-wl="bring-next">Not now</)
  assert.equal(d.W.back(), 'welcome')
  assert.doesNotMatch(d.html(), /<iframe/)
  assert.match(d.html(), /Bring my AI/)
})

test('Continue waits while the Importer reads or imports, and turns primary once something came in', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot(IMPORTER)
  d.press('next'); d.press('bring')
  d.fromImporter({ source: 'wizard-importer', view: 'scanning', imported: 0 })
  assert.equal(d.nextBtn.disabled, true)
  assert.equal(d.W.back(), 'welcome')
  assert.match(d.html(), /<iframe/) // Back never leaves a running scan
  d.fromImporter({ source: 'wizard-importer', view: 'importing', imported: 0 })
  assert.equal(d.nextBtn.disabled, true)
  d.fromImporter({ source: 'wizard-importer', view: 'done', imported: 1 })
  assert.deepEqual([d.nextBtn.disabled, d.nextBtn.className, d.nextBtn.textContent], [false, 'wl-primary', 'Continue'])
  // A message from any other page changes nothing.
  d.fromImporter({ source: 'wizard-importer', view: 'scanning', imported: 0 }, { other: true })
  assert.equal(d.nextBtn.disabled, false)
  d.fromImporter({ source: 'wizard-importer', view: 'home', imported: 1 })
  assert.equal(d.W.back(), 'welcome') // the Importer's Done goes back: the step says Continue now
  assert.match(d.html(), /data-wl="bring">Bring more</)
  assert.match(d.html(), /class="wl-primary" data-wl="bring-next">Continue</)
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
  assert.ok(d.W.log.includes('bring:done'))
})

test('without the Importer, Bring my AI installs it first; a Store without it says so plainly and Not now still works', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  await d.boot({})
  d.press('next')
  assert.match(d.html(), /Bring what your old AI knows/)
  d.press('bring')
  assert.match(d.html(), /Getting the Importer ready/)
  await wait(40)
  assert.match(d.html(), /The Importer isn\u2019t in the App Store right now\. Try again later from Setup\./)
  assert.doesNotMatch(d.html(), /AI app/)
  d.press('bring-next')
  assert.match(d.html(), /Say hello/)
})

test('Reconnect your AI never offers it', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: false })))
  d.ctx.fetch = async (u, i) => String(u).endsWith('/wizard/v1/setup') ? { ok: true, status: 200, json: async () => ({ first_run: false }) } : fakeBox({ name: 'Ana' }).fetch(u, i)
  await d.boot(IMPORTER)
  assert.match(d.html(), /Reconnect your AI/)
  assert.doesNotMatch(d.html(), /Bring/)
})

test('in the Mac window it never shows: Mac setup already offered it with what it found on the Mac', async () => {
  const d = withSkins(device(fakeBox({ name: 'Ana', authenticated: true })))
  d.ctx.document.documentElement.dataset = { nativeChrome: 'mac' }
  await d.boot(IMPORTER)
  assert.equal(dots(d.html()), 3)
  d.press('next')
  assert.match(d.html(), /Say hello/)
})
