// Private agent ready ahead (wizard-agent-service issue 809, switch wizard/private-agent-ahead, off by default): Tinfoil's
// Connect no longer waits for the private agent's build, so the Welcome goes on at once while the Agent Service names
// the build (`private_agent_ready` false while it builds). The next steps say it is getting ready, then that it is
// ready, and Send waits for it instead of failing. An Agent Service that names no build (switch off) changes nothing.
// Runs the real web/core/welcome.js and web/core/config.js against a fake Agent Service (welcome-standard-first harness).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const welcome = readFileSync(new URL('../web/core/welcome.js', import.meta.url), 'utf8')
const config = readFileSync(new URL('../web/core/config.js', import.meta.url), 'utf8')
const wait = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 2)) }
const until = async (f, n = 600) => { for (let i = 0; i < n && !f(); i++) await new Promise(r => setTimeout(r, 2)); return f() }

function fakeBox({ pf }) {
  const box = { settings: { agent: { name: 'Ana', adapter: 'hermes-plugin' }, owner: { name: '' } }, pf, providers: [], offers: [] }
  const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) })
  box.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/wizard/v1/bootstrap')) return ok({ bootstrap: 1, settings: box.settings, capabilities: {}, endpoints: {} })
    if (u.endsWith('/wizard/v1/settings')) return ok({ settings: box.settings })
    if (u.endsWith('/wizard/v1/setup')) return ok({ first_run: true })
    if (u.endsWith('/wizard/v1/private-first')) {
      if (init.method === 'POST') { const { offer } = JSON.parse(init.body); box.offers.push(offer); box.pf = { ...box.pf, offer, on: offer === 'setup' ? true : box.pf.on } }
      return ok(box.pf)
    }
    if (u.endsWith('/wizard/hermes/api/model/options')) return ok({ providers: box.providers })
    return ok({})
  }
  return box
}

function device(box, { tweaks = '' } = {}) {
  const handlers = {}, sent = [], polls = []
  // The status line the Welcome keeps up to date in place (data-wl-ready), and the hello box.
  const line = { className: '', textContent: '', removed: false, remove() { line.removed = true } }
  const textarea = { value: '' }
  const card = { _html: '', classList: { toggle() {} }, focus() {},
    set innerHTML(h) { card._html = h; const m = h.match(/<p class="([^"]*)" role="status" data-wl-ready>([^<]*)</); line.removed = !m; if (m) { line.className = m[1]; line.textContent = m[2] } },
    get innerHTML() { return card._html },
    querySelector: s => (/h2/.test(s) ? { focus() {} } : s === '[data-wl-ready]' ? (line.removed ? null : line) : null) }
  let shown = false
  const overlay = { className: '', id: '', classList: { add() {}, remove() {}, toggle() {} }, set innerHTML(h) {}, get innerHTML() { return '' },
    addEventListener: (t, f) => { handlers[t] = f }, remove() { shown = false },
    querySelector: s => (s === '.wl-card' ? card : s === '[data-wl-ready]' ? (line.removed ? null : line) : s === 'textarea' ? textarea : null), querySelectorAll: () => [] }
  const doc = { createElement: () => overlay, body: { appendChild() { shown = true } }, documentElement: { getAttribute: n => (n === 'data-tweaks' ? tweaks : null), classList: { add() {}, remove() {} } },
    baseURI: 'https://box.test/wizard-os-home/', activeElement: null, addEventListener() {}, hidden: false }
  const ctx = {
    console, URL, URLSearchParams, Promise, JSON, Date, Math, String, Object, Array, Error, Map, Set,
    fetch: (u, i) => box.fetch(u, i), CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail } },
    setTimeout: (f, ms) => { polls.push(ms); return setTimeout(f, Math.min(ms || 0, 5)) }, clearTimeout,
    AbortController, AbortSignal, requestAnimationFrame: f => setTimeout(f, 0), matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    document: doc, location: { href: 'https://box.test/wizard-os-home/desktop.html', origin: 'https://box.test' },
    Intl, navigator: { userAgent: 'test' },
    WosSkin: { list: [{ id: 'nebula', name: 'Nebula', t: {} }], current: 'nebula', set() {} },
    WosSettings: { register: () => () => {}, refresh() {} },
  }
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(config, ctx)
  vm.runInContext(welcome, ctx)
  const W = ctx.WosWelcome
  const press = (act, data = {}) => handlers.click({ target: { closest: s => (s === '[data-wl]' ? { dataset: { wl: act, ...data } } : null) } })
  const submit = () => handlers.submit({ preventDefault() {} })
  const apps = { 'wizard-tinfoil': { url: '/tinfoil/' }, 'wizard-claude': { url: '/claude/' }, 'wizard-chatgpt': { url: '/chatgpt/' } }
  const boot = async () => { W.boot({ app: id => apps[id] || null, deeplinked: () => false, busy: () => false, send: async (text) => { sent.push(text); return { sessionId: 's1' } } }); await wait() }
  return { press, submit, boot, html: () => card._html, line, textarea, sent, polls, shown: () => shown }
}

const OFF = { schema: 'wizard.private-first/1', on: false, standard_agent: 'hermes', private_agent: null, standard_on: true, offer: null }
const title = html => (html.match(/<h2[^>]*>([^<]*)</) || [])[1]

async function connectTinfoil(box, d, made) {
  await d.boot()
  d.press('skip-ai')
  d.press('offer', { offer: 'setup' })
  assert.ok(await until(() => /Sign in to Tinfoil/.test(d.html())))
  box.pf = { ...box.pf, private_agent: 'private', standard_on: false, ...made }
  assert.ok(await until(() => title(d.html()) === 'Pick a skin'), 'the Welcome goes on once the private agent is written')
}

// Pick a skin → (Bring what your old AI knows: Not now) → Say hello.
const toHello = d => { d.press('next'); if (/Bring what your old AI knows/.test(d.html())) d.press('bring-next') }

test('switch on: the Welcome goes on while the private agent builds, says when it is ready, and Send waits for it', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box, { tweaks: 'wizard/private-agent-ahead' })
  await connectTinfoil(box, d, { private_agent_ready: false })
  assert.match(d.html(), /role="status" data-wl-ready>Your private agent is getting ready\. Carry on: your first message waits for it\./)
  toHello(d)
  assert.equal(title(d.html()), 'Say hello')
  assert.match(d.html(), /Your private agent is getting ready/)
  d.textarea.value = 'Hi there'
  d.submit()
  assert.ok(await until(() => /Waiting for your private agent/.test(d.html())), 'Send says it waits')
  await wait(40)
  assert.deepEqual(d.sent, [], 'nothing is sent while the agent builds')
  box.pf = { ...box.pf, private_agent_ready: true }
  assert.ok(await until(() => d.sent.length === 1))
  assert.deepEqual(d.sent, ['Hi there'])
  assert.ok(await until(() => !d.shown()), 'the Welcome finishes as before')
})

test('switch on: the line turns to "ready" in place, without a repaint', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box, { tweaks: 'wizard/private-agent-ahead' })
  await connectTinfoil(box, d, { private_agent_ready: false })
  const before = d.html()
  box.pf = { ...box.pf, private_agent_ready: true }
  assert.ok(await until(() => d.line.textContent === 'Your private agent is ready.'))
  assert.equal(d.line.className, 'wl-status ok')
  assert.equal(d.html(), before, 'the card is not repainted (words typed in the box stay)')
  toHello(d)
  assert.match(d.html(), /wl-status ok" role="status" data-wl-ready>Your private agent is ready\./)
  d.submit()
  assert.ok(await until(() => d.sent.length === 1))
})

test('switch on: a read that fails while the agent builds never counts as ready', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box, { tweaks: 'wizard/private-agent-ahead' })
  await connectTinfoil(box, d, { private_agent_ready: false })
  toHello(d)
  const real = box.fetch
  box.fetch = async (url, init) => (String(url).endsWith('/wizard/v1/private-first') ? { ok: false, status: 502, json: async () => ({}) } : real(url, init))
  d.submit()
  await wait(60)
  assert.deepEqual(d.sent, [], 'still waiting after failed reads')
  assert.match(d.line.textContent, /getting ready/)
  box.fetch = real
  box.pf = { ...box.pf, private_agent_ready: true }
  assert.ok(await until(() => d.sent.length === 1))
})

test('switch on: a failed build stops the wait, and Send goes as before', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box, { tweaks: 'wizard/private-agent-ahead' })
  await connectTinfoil(box, d, { private_agent_ready: false })
  toHello(d)
  d.submit()
  assert.ok(await until(() => /Waiting for your private agent/.test(d.html())))
  box.pf = { ...box.pf, private_agent_error: 'install_missing' }
  assert.ok(await until(() => d.sent.length === 1))
})

test('switch on: the Tinfoil sign-in is checked every second', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box, { tweaks: 'wizard/private-agent-ahead' })
  await d.boot(); d.press('skip-ai'); d.press('offer', { offer: 'setup' })
  assert.ok(await until(() => /Sign in to Tinfoil/.test(d.html())))
  await wait(20)
  assert.ok(d.polls.includes(1000))
  assert.ok(!d.polls.includes(3000))
  box.pf = { ...box.pf, private_agent: 'private', private_agent_ready: true }
  assert.ok(await until(() => title(d.html()) === 'Pick a skin'))
})

test('switch off (no build named): no line, Send goes at once and the sign-in is checked every 3 s as before', async () => {
  const box = fakeBox({ pf: OFF }), d = device(box)
  await d.boot(); d.press('skip-ai'); d.press('offer', { offer: 'setup' })
  assert.ok(await until(() => /Sign in to Tinfoil/.test(d.html())))
  await wait(20)
  assert.ok(d.polls.includes(3000)); assert.ok(!d.polls.includes(1000))
  box.pf = { ...box.pf, private_agent: 'private', standard_on: false }
  assert.ok(await until(() => title(d.html()) === 'Pick a skin'))
  assert.doesNotMatch(d.html(), /data-wl-ready|private agent is/)
  toHello(d)
  assert.doesNotMatch(d.html(), /data-wl-ready|private agent is/)
  d.submit()
  assert.ok(await until(() => d.sent.length === 1))
})
