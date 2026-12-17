// Saved Wizards live on the box (wizard-ux issue 1237): a Wizard added on one device shows in the switcher of every
// device signed into that box. Real web/core/workspaces.js on top of the real live.js preferences code, two devices on
// one fake Agent Service (tests/two-devices.mjs), plus the Android app's remembered Wizards.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'
import { sharedBox, liveDevice, stale, simultaneous, tick } from './two-devices.mjs'

const source = readFileSync(new URL('../web/core/workspaces.js', import.meta.url), 'utf8')
const plain = x => JSON.parse(JSON.stringify(x))
const archie = { id: 'remote-a', name: 'Archimedes', url: 'https://archimedes.test/' }

// One device: live.js against the box, and the switcher module sharing its localStorage and window events.
function device(box, local = {}, { app = null } = {}) {
  const dev = liveDevice(box, local), win = new EventTarget()
  dev.ctx.window.dispatchEvent = e => { dev.events.push(e.type); win.dispatchEvent(new Event(e.type)) }
  win.WizLive = { prefOps: dev.prefOps }
  win.WosResources = { state: { devices: { this: { wizard: 'Phone box' }, managed: [] } } }
  win.WosSettings = { register: f => { win.settings = f } }
  if (app) win.WizardOSNative = app
  const ctx = { window: win, localStorage: dev.ctx.localStorage, URL, CustomEvent: class extends Event { constructor(k, o) { super(k); this.detail = o?.detail } },
    location: { origin: 'https://here.test', hostname: 'here.test', pathname: '/wizard-os-home/', search: '', hash: '' }, history: { state: null, replaceState() {} },
    crypto: { randomUUID }, AbortSignal, fetch: () => { throw new Error('fixture must not fetch') } }
  vm.runInNewContext(source, ctx)
  const W = win.WizWorkspaces
  return { dev, W, win, names: () => plain(W.snapshot().items.filter(v => v.id !== 'this').map(v => v.name)), store: dev.store, settle: async () => { await tick(); await dev.prefOps([]); await tick() } }
}

test('a Wizard added on desktop shows in the phone switcher; rename and forget on the phone reach desktop', async () => {
  const box = sharedBox({ savedWizards: [] })
  const desktop = device(box); await desktop.settle()
  await desktop.W.add({ url: 'https://archimedes.test', name: 'Archimedes' }); await desktop.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => [w.name, w.url]), [['Archimedes', 'https://archimedes.test/']])
  assert.equal(desktop.store.get('wos.workspaces.v1'), undefined, 'nothing is saved only on this device')
  const phone = device(box); await phone.settle()
  assert.deepEqual(phone.names(), ['Archimedes']); assert.equal(phone.W.visible, true, 'the phone shows the switcher')
  const id = box.state.savedWizards[0].id
  await phone.W.rename(id, 'Archie'); await phone.settle()
  await desktop.dev.pullPrefs(); await tick()
  assert.deepEqual(desktop.names(), ['Archie'])
  await phone.W.remove(id); await phone.settle()
  await desktop.dev.pullPrefs(); await tick()
  assert.deepEqual(desktop.names(), []); assert.equal(desktop.W.visible, false)
})

test('a device\'s old local list is uploaded once, then read from the box (a Wizard forgotten elsewhere stays forgotten)', async () => {
  const box = sharedBox({ savedWizards: [], compact: true })
  const desktop = device(box, { 'wos.workspaces.v1': JSON.stringify([{ ...archie, kind: 'remote' }]) })
  await desktop.settle()
  assert.deepEqual(plain(box.state.savedWizards), [archie]); assert.equal(box.state.compact, true)
  assert.ok(!box.log.includes('PUT'), 'uploaded by item operation, never a whole list')
  // Another device with the same old local entry adds nothing twice.
  const laptop = device(box, { 'wos.workspaces.v1': JSON.stringify([{ ...archie, id: 'remote-other', kind: 'remote' }]) }); await laptop.settle()
  assert.equal(box.state.savedWizards.length, 1)
  const phone = device(box); await phone.settle()
  await phone.W.remove('remote-a'); await phone.settle()
  const again = device(box, Object.fromEntries(desktop.store)); await again.settle() // desktop reloads
  assert.deepEqual(box.state.savedWizards, []); assert.deepEqual(again.names(), [])
})

test('the Android app\'s remembered Wizards are added once with their names, no address typed', async () => {
  const box = sharedBox({ savedWizards: [] }), named = []
  const app = { knownWizards: () => JSON.stringify([{ url: 'https://archimedes.test', name: 'Archimedes' }, { url: 'https://quiet.box.test', name: '' }, { url: 'https://here.test', name: 'Me' }, { url: 'javascript:alert(1)', name: 'x' }]),
    nameThisWizard: n => named.push(n) }
  const phone = device(box, {}, { app }); await phone.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => [w.name, w.url]), [['Archimedes', 'https://archimedes.test/'], ['quiet', 'https://quiet.box.test/']])
  assert.equal(phone.W.visible, true)
  await phone.W.list(); assert.ok(named.includes('Phone box'), 'the app learns this Wizard\'s name for the next Change Wizard')
  await phone.W.remove(box.state.savedWizards[0].id); await phone.settle()
  const reopened = device(box, Object.fromEntries(phone.store), { app }); await reopened.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => w.name), ['quiet'], 'a Wizard the owner forgot is not added back')
})

// wizard-ux issue 3043: the Wizard you came from shows whatever the box's saved list holds or answers.
const mainApp = (answers = null) => { let n = 0; return { knownWizards: () => { n++; return answers && n <= answers ? '[]' : JSON.stringify([{ url: 'https://archimedes.test', name: 'Archimedes' }]) }, nameThisWizard() {} } }
test('a box that refuses the save still lists the Wizard the Android app came from, and tries again next load', async () => {
  const box = sharedBox({ savedWizards: [] }), real = box.req
  box.req = async (url, init = {}) => init.method === 'PATCH' || init.method === 'PUT' ? { ok: false, status: 400, json: async () => ({ error: 'invalid' }) } : real(url, init)
  const phone = device(box, {}, { app: mainApp() }); await phone.settle(); await phone.settle()
  assert.deepEqual(box.state.savedWizards, [], 'the box never took it')
  assert.deepEqual(phone.names(), ['Archimedes']); assert.equal(phone.W.visible, true)
  assert.equal(phone.store.get('wos.workspaces.moved.v1'), undefined, 'not marked uploaded, so the next load tries again')
  box.req = real
  const again = device(box, Object.fromEntries(phone.store), { app: mainApp() }); await again.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => w.name), ['Archimedes'], 'saved once the box takes it')
  assert.deepEqual(again.names(), ['Archimedes'], 'listed once, not twice')
})

test('an address that hosted an earlier box (old saved/uploaded flags) still lists the Wizard you came from', async () => {
  const box = sharedBox({ savedWizards: [] })
  const phone = device(box, { 'wos.workspaces.auto.v1': JSON.stringify(['https://archimedes.test']), 'wos.workspaces.moved.v1': '1', 'wos.workspaces.box.v1': '[]' }, { app: mainApp() })
  await phone.settle()
  assert.deepEqual(phone.names(), ['Archimedes'])
  const s = phone.W.snapshot().items.find(v => v.name === 'Archimedes'); assert.equal(s.url, 'https://archimedes.test/')
})

test('while the app answers [] (Welcome showing) the last Wizards it gave are listed; removing one sticks until added again', async () => {
  const box = sharedBox({ savedWizards: [] })
  const phone = device(box, { 'wos.workspaces.auto.v1': JSON.stringify(['https://archimedes.test']), 'wos.workspaces.moved.v1': '1' }, { app: mainApp() }); await phone.settle()
  const welcome = device(box, Object.fromEntries(phone.store), { app: mainApp(100) }); await welcome.settle()
  assert.deepEqual(welcome.names(), ['Archimedes'])
  const id = welcome.W.snapshot().items.find(v => v.name === 'Archimedes').id
  await welcome.W.remove(id); await welcome.settle()
  assert.deepEqual(welcome.names(), [], 'removed on this device')
  const reopened = device(box, Object.fromEntries(welcome.store), { app: mainApp() }); await reopened.settle()
  assert.deepEqual(reopened.names(), [], 'stays removed'); assert.deepEqual(box.state.savedWizards, [])
  await reopened.W.add({ url: 'https://archimedes.test', name: 'Main' }); await reopened.settle()
  assert.deepEqual(reopened.names(), ['Main'])
})

test('while this device\'s older list is not uploaded yet, Remove and Rename change it too', async () => {
  const box = sharedBox({ savedWizards: [] }), real = box.req
  box.req = async (url, init = {}) => (init.method === 'PATCH' || init.method === 'PUT') && /"add"|savedWizards":\[\{/.test(init.body || '') ? { ok: false, status: 400, json: async () => ({ error: 'invalid' }) } : real(url, init)
  const desk = device(box, { 'wos.workspaces.v1': JSON.stringify([{ ...archie, kind: 'remote' }, { id: 'remote-b', name: 'Bee', url: 'https://bee.test/', kind: 'remote' }]) }); await desk.settle()
  assert.equal(desk.store.get('wos.workspaces.moved.v1'), undefined); assert.deepEqual(desk.names(), ['Archimedes', 'Bee'])
  await desk.W.remove('remote-a'); await desk.settle()
  await desk.W.rename('remote-b', 'Bumble'); await desk.settle()
  assert.deepEqual(desk.names(), ['Bumble'])
})

test('an older Agent Service without savedWizards keeps the list on this device, as before', async () => {
  const box = sharedBox({ compact: false })
  const desktop = device(box); await desktop.settle()
  await desktop.W.add({ url: 'https://archimedes.test', name: 'Archimedes' }); await desktop.settle()
  assert.equal(box.state.savedWizards, undefined); assert.ok(!box.log.includes('PATCH'))
  assert.deepEqual(JSON.parse(desktop.store.get('wos.workspaces.v1')).map(w => w.name), ['Archimedes']); assert.deepEqual(desktop.names(), ['Archimedes'])
})

test('a box rolled back to a service without savedWizards drops the cache; this device keeps its own list', async () => {
  const box = sharedBox({ savedWizards: [] })
  const desktop = device(box, { 'wos.workspaces.v1': JSON.stringify([{ ...archie, kind: 'remote' }]) }); await desktop.settle()
  delete box.state.savedWizards
  await desktop.dev.pullPrefs(); await tick()
  assert.equal(desktop.store.get('wos.workspaces.box.v1'), undefined)
  assert.deepEqual(desktop.names(), ['Archimedes'], 'the list from before is shown again')
  await desktop.W.add({ url: 'https://bee.test', name: 'Bee' }); await desktop.settle()
  assert.deepEqual(desktop.names(), ['Archimedes', 'Bee']); assert.equal(box.state.savedWizards, undefined)
})

test('another tab\'s change to the box list shows in this tab', async () => {
  const box = sharedBox({ savedWizards: [] }), tab = device(box); await tab.settle()
  tab.store.set('wos.workspaces.box.v1', JSON.stringify([archie]))
  // The other tab wrote the shared localStorage; browsers tell this tab only through a storage event.
  const e = new Event('storage'); e.key = 'wos.workspaces.box.v1'
  tab.win.dispatchEvent(e)
  assert.deepEqual(tab.names(), ['Archimedes'])
})

// AGENTS.md "Synced across devices": a stale device and two devices editing at the same moment both keep their edit.
for (const patch of [true, false]) for (const [name, run] of [['stale device', stale], ['simultaneous edits', simultaneous]]) {
  test(`saved Wizards, ${name}, ${patch ? 'service with item operations' : 'older service (PUT only)'}: both devices' changes survive`, async () => {
    const other = { id: 'remote-b', name: 'Bee', url: 'https://bee.test/' }
    const box = await run({ patch, initial: { savedWizards: [archie, other] }, local: { 'wos.workspaces.box.v1': JSON.stringify([archie]) },
      first: async a => { await a.prefOps([{ op: 'add', key: 'savedWizards', item: { id: 'remote-c', name: 'Desk', url: 'https://desk.test/' } }]) },
      second: async b => { await b.prefOps([{ op: 'set', key: 'savedWizards/remote-a/name', item: 'Archie' }, { op: 'add', key: 'savedWizards', item: { id: 'remote-d', name: 'Phone', url: 'https://phone.test/' } }]) } })
    assert.deepEqual(plain(box.state.savedWizards).map(w => w.name).sort(), ['Archie', 'Bee', 'Desk', 'Phone'])
  })
}

test('wizard-ux#1670: changing a saved Wizard\'s address and removing one with Undo reach every device through the box', async () => {
  const box = sharedBox({ savedWizards: [{ id: 'remote-f', name: 'Forum', url: 'https://forum-old.test/' }, archie] })
  const phone = device(box); await phone.settle()
  const desktop = device(box); await desktop.settle()
  await phone.W.move('remote-f', 'https://forum-new.test'); await phone.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => [w.id, w.name, w.url]).sort(), [['remote-a', 'Archimedes', 'https://archimedes.test/'], ['remote-f', 'Forum', 'https://forum-new.test/']])
  await desktop.dev.pullPrefs(); await tick()
  assert.equal(desktop.W.snapshot().items.find(v => v.id === 'remote-f').url, 'https://forum-new.test/')
  await assert.rejects(phone.W.move('remote-f', 'https://archimedes.test'), /already/)
  await phone.W.remove('remote-a'); await phone.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => w.id), ['remote-f'])
  await phone.W.restore(archie); await phone.settle()
  assert.deepEqual(plain(box.state.savedWizards).map(w => w.id).sort(), ['remote-a', 'remote-f'])
  await phone.W.restore(archie); await phone.settle()
  assert.equal(box.state.savedWizards.length, 2, 'an Undo after it came back adds nothing twice')
  assert.ok(!box.log.includes('PUT'), 'item operations only')
})

for (const patch of [true, false]) for (const [name, run] of [['stale device', stale], ['simultaneous edits', simultaneous]]) {
  test(`wizard-ux#1670: address change, ${name}, ${patch ? 'service with item operations' : 'older service (PUT only)'}: both devices' changes survive`, async () => {
    const other = { id: 'remote-b', name: 'Bee', url: 'https://bee.test/' }
    const box = await run({ patch, initial: { savedWizards: [archie, other] }, local: { 'wos.workspaces.box.v1': JSON.stringify([archie, other]) },
      first: async a => { await a.prefOps([{ op: 'remove', key: 'savedWizards', item: 'remote-a' }, { op: 'add', key: 'savedWizards', item: { ...archie, url: 'https://archie-new.test/' } }]) },
      second: async b => { await b.prefOps([{ op: 'set', key: 'savedWizards/remote-b/name', item: 'Bea' }]) } })
    assert.deepEqual(plain(box.state.savedWizards).map(w => [w.name, w.url]).sort(), [['Archimedes', 'https://archie-new.test/'], ['Bea', 'https://bee.test/']])
  })
}

// wizard-ux issue 3118: a removal lives on the box (ui-preferences forgottenWizards). The owner's agent removes a dead
// Wizard with one op; every device leaves it out whatever remembered it, and the Android app forgets it too.
const deadKnown = [['https://wizard-1.test', 'wizard-1'], ['https://forum.test', 'forum'], ['https://wizard-james-private-1.test', 'wizard-james-private-1'], ['https://wizard-james-private.test', 'wizard-james-private']]
function phoneApp() {
  let known = deadKnown.map(([url, name]) => ({ url, name }))
  const told = []
  return { told, knownWizards: () => JSON.stringify(known), nameThisWizard() {},
    forgetWizards: j => { const gone = JSON.parse(j); told.push(gone); known = known.filter(k => !gone.includes(new URL(k.url).origin)); return 'ok' } }
}
test('issue 3118: the agent forgets dead Wizards on the box; the phone, its app and the desktop all drop them', async () => {
  const box = sharedBox({ savedWizards: [], forgottenWizards: [] }), app = phoneApp()
  const phone = device(box, {}, { app }); await phone.settle()
  assert.deepEqual(phone.names(), ['wizard-1', 'forum', 'wizard-james-private-1', 'wizard-james-private'])
  const desktop = device(box); await desktop.settle()
  assert.equal(desktop.names().length, 4, 'the phone copied them to the box list')
  // The owner's agent: one op per dead Wizard, straight on the box (as PATCH /wizard/v1/ui-preferences would).
  box.state = box.apply(box.state, ['https://forum.test', 'https://wizard-james-private-1.test', 'https://wizard-james-private.test'].map(item => ({ op: 'add', key: 'forgottenWizards', item })))
  assert.deepEqual(plain(box.state.savedWizards).map(w => w.name), ['wizard-1'], 'forgetting drops the saved entry too')
  await phone.dev.pullPrefs(); await tick(); await desktop.dev.pullPrefs(); await tick()
  assert.deepEqual(phone.names(), ['wizard-1']); assert.deepEqual(desktop.names(), ['wizard-1'])
  assert.deepEqual(app.told.at(-1), ['https://forum.test', 'https://wizard-james-private-1.test', 'https://wizard-james-private.test'], 'the app is told')
  // A fresh load of the phone (any of its Wizards' shells) never brings them back.
  const again = device(box, {}, { app }); await again.settle()
  assert.deepEqual(again.names(), ['wizard-1']); assert.deepEqual(plain(box.state.savedWizards).map(w => w.name), ['wizard-1'])
})
test('issue 3118: Remove on one device reaches every device and the box list; adding it again clears it', async () => {
  const box = sharedBox({ savedWizards: [], forgottenWizards: [] }), app = phoneApp()
  const phone = device(box, {}, { app }); await phone.settle()
  const laptop = device(box); await laptop.settle()
  const forum = phone.W.snapshot().items.find(v => v.name === 'forum')
  await phone.W.remove(forum.id); await phone.settle()
  assert.deepEqual(plain(box.state.forgottenWizards), ['https://forum.test'])
  await laptop.dev.pullPrefs(); await tick()
  assert.ok(!laptop.names().includes('forum'), 'gone on the laptop too')
  // An app-only entry removed on a second phone Wizard's shell (another origin, own localStorage) stays removed there.
  const other = device(box, {}, { app: phoneApp() }); await other.settle()
  assert.ok(!other.names().includes('forum'))
  await laptop.W.add({ url: 'https://forum.test', name: 'Forum back' }); await laptop.settle()
  assert.deepEqual(plain(box.state.forgottenWizards), [], 'added again: no longer forgotten')
  await phone.dev.pullPrefs(); await tick()
  assert.ok(phone.names().includes('Forum back'))
})
test('issue 3118: a managed entry the box forgot is left out too; a box without the field keeps the device list', async () => {
  const box = sharedBox({ savedWizards: [], forgottenWizards: ['https://gone-managed.test'] })
  const d = device(box); d.win.WosResources.state.devices.managed = [{ id: 'gm', name: 'Old managed', url: 'https://gone-managed.test/' }, { id: 'ok', name: 'Kept', url: 'https://kept.test/' }]
  await d.settle(); await d.W.list()
  assert.deepEqual(d.names(), ['Kept'])
  const older = sharedBox({ savedWizards: [] }), dev = device(older, {}, { app: phoneApp() }); await dev.settle()
  const forum = dev.W.snapshot().items.find(v => v.name === 'forum')
  await dev.W.remove(forum.id); await dev.settle()
  assert.equal(older.state.forgottenWizards, undefined, 'no op the older box can\'t take')
  assert.ok(!dev.names().includes('forum'), 'still removed on this device')
})
// The tester's first receipt (issue 3118): with an app that checks, dead Wizards never land on the box's list, and the
// desktop (whose page can't check) still sees which ones are dead through the box's wizardReach.
test('issue 3118: only Wizards that answered from the phone are saved to the box; the desktop reads the phone\'s checks', async () => {
  const box = sharedBox({ savedWizards: [], forgottenWizards: [], wizardReach: {} }), app = phoneApp(), asked = []
  app.checkWizards = j => { asked.push(JSON.parse(j)); return 'started' }
  deadKnown.push(['https://studio.test', 'Studio'])
  try {
    const phone = device(box, {}, { app: { ...app, knownWizards: () => JSON.stringify(deadKnown.map(([url, name]) => ({ url, name }))) } }); await phone.settle()
    assert.deepEqual(box.state.savedWizards, [], 'nothing copied before a check')
    // The app's answer: only Studio answers.
    const e = new Event('wos-wizard-reach'); e.detail = { results: Object.fromEntries(deadKnown.map(([u]) => [u, u === 'https://studio.test'])) }
    phone.win.dispatchEvent(e); await phone.settle()
    assert.deepEqual(plain(box.state.savedWizards).map(w => w.name), ['Studio'], 'only the one that answered is shared')
    assert.equal(Object.keys(box.state.wizardReach).length, 5, 'every result reaches the box')
    const desktop = device(box); await desktop.settle()
    assert.deepEqual(desktop.names(), ['Studio'])
    // A Wizard saved on the box that the phone finds dead folds on the desktop too.
    box.state = box.apply(box.state, [{ op: 'add', key: 'savedWizards', item: { id: 'remote-x', name: 'Old box', url: 'https://old-box.test/' } }])
    await phone.dev.pullPrefs(); await tick()
    const again = new Event('wos-wizard-reach'); again.detail = { results: { 'https://old-box.test': false } }
    phone.win.dispatchEvent(again); await phone.settle()
    await desktop.dev.pullPrefs(); await tick()
    assert.match(desktop.win.settings.html(), /old-box\.test · Not reachable/)
  } finally { deadKnown.pop() }
})

test('issue 3118: a refused address change forgets nothing (the Wizard stays on every device)', async () => {
  const box = sharedBox({ savedWizards: [{ id: 'remote-f', name: 'Forum', url: 'https://forum.test/' }, archie], forgottenWizards: [] })
  const phone = device(box); await phone.settle()
  await assert.rejects(phone.W.move('remote-f', 'https://archimedes.test'), /already/)
  await assert.rejects(phone.W.move('remote-f', 'ftp://nope.test'), /http/)
  await phone.settle()
  assert.deepEqual(plain(box.state.forgottenWizards), []); assert.deepEqual(plain(box.state.savedWizards).map(w => w.id), ['remote-f', 'remote-a'])
  await phone.W.move('remote-f', 'https://forum-new.test'); await phone.settle()
  assert.deepEqual(plain(box.state.forgottenWizards), ['https://forum.test'], 'the old address is forgotten once the move is taken')
  assert.equal(box.state.savedWizards.find(w => w.id === 'remote-f').url, 'https://forum-new.test/')
})
