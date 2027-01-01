'use strict';
// Projects (humanitylabs-org/wizard-ux#3317, first #3201; switch wizard/projects, off by default; Miguel, 28 Dec 2026:
// "project-first and as intuitive as Claude Projects"). Real Chromium, disposable synthetic box only. Phone 390x844 and
// desktop 1440x900 (QA_SHELLS=phone,desktop; 900x800 with QA_NARROW=1; QA_DESKVIEW=classic for the Desks view).
// QA_SWITCH=on (default) or off. As a first-time user does it:
//   (wizard-ux#3380) The Projects home holds the cards and no list of other chats: no heading, count or rows, whenever it is
//     looked at. Chats in no project are under Other in the Chats menu.
//   QA_PART=elsewhere (wizard-ux#3380): a one-off chat opens with its messages from Inbox, Sent, Search, Archived and Other, and
//     looking changes no chat's project and archives nothing. QA_SWITCH=off: the same walk with Folders, no Projects home.
//   0 projects: Chats opens on Projects: New project on top, one teaching line, nothing else; New project
//     asks a name and what it is about, and lands in the project (its name on top, "Message <project>").
//   1 project: a message goes to the project's own chat; its instructions are edited in place (one PATCH that keeps the
//     other part another device saved); Back is the Projects home with one card; a new chat can start in the project, and
//     Back from it is the project.
//   3 projects: cards with their description, last activity and what needs you; a project's threads under Needs you,
//     Running and Done open on tap and Back returns to the project; any chat moves to a project from its menu.
//   QA_PART=drafts: a chat started in a project of the main agent, then of a routed one (host profile): list repaints in
//     mid-draft change nothing; a voice note sent after leaving it, with typed words in it, still goes there, on its agent,
//     words first (fake microphone, synthetic transcript); words left in it are under Draft in the project; a one-off moves
//     into a project with its words and back; Stop puts the words back in the same chat.
//   QA_PART=needs (issue 3351): a project's main chat asks something; its yellow Inbox row opens the project on Chat, also
//     after its Threads or Instructions tab was the last one used (here or in another project) and while its page is
//     open; the row stays yellow; a thread's row opens that thread; Back from a thread returns to the Threads tab.
//   QA_PART=hold (wizard-ux#3350): in a project's Threads on the phone a held chat opens the actions menu Inbox gives it, a
//     tap opens the chat, a scroll or a sideways finger opens nothing, the hold's lift picks nothing wherever it lands;
//     Remove from project and Move to project file that chat, on its own agent, and its messages stay. Real touches (CDP).
//     (wizard-ux#3384) On the desktop a right-click or Shift+F10 opens it, a left press of any length opens the chat, Escape or
//     a click outside closes it and changes nothing, and it acts on the clicked row.
//   QA_PART=dots (wizard-ux#3379): a project's yellow dot, Needs you group and numbers are the Inbox row's yellow dot: a
//     result or a failed run in Inbox has none, a question keeps it after it is opened, an answered one loses it.
//   QA_PART=pins (wizard-ux#3368): no pin, Inbox shows no project; projects pinned from their menu stand on top of Inbox,
//     above Drafts and the chats, once each, in pin order; a card is two lines (name and time; chats,
//     need you, running) here and on Projects, whole on one line at the narrowest list; a tap opens the project, Back is
//     Inbox; pins outlive a reload; Unpin takes the card out of Inbox only; the chats and the counts never change.
//     QA_SWITCH=off: the same pins on the box, nothing drawn.
//     (wizard-ux#3377) In Inbox a card has the chat rows' width, height, text edge and their project's own icon, and no pin
//     mark, in every Look; the time stands where it does on Projects; larger text grows the card, it never clips.
//     (wizard-ux#3385) A card's icon has the chat rows' one faint glow, on Projects and in Inbox.
//   QA_PART=pick (wizard-ux#3382): a new chat's Project line. On the desktop it is plain text with a chevron (up while its
//     menu is open) and the menu stands over it, left edges in line, inside the pane, its choices scrolling when there is
//     no room; a click on the words, the chevron or a key opens it; Escape, the line and a click outside close it and
//     change nothing; a project and None are picked with a draft in the box. On the phone the pill and its sheet stay.
//   QA_PART=smart (wizard-ux#3443; QA_INBOX=off, Smart inbox off): with Smart inbox on a project's threads and Other stand
//     in Inbox's order: needs you, running, what is worth a look, then one closed Done line; a chat Auto-archive after took
//     is in Archived and in neither; the line opens and closes, a chat in it opens, Never brings the old one back.
//   off: Chats opens on Inbox, the menu says Folders, nothing is made or claimed.
// QA_WEB=<another checkout>/web with QA_EXPECT=before: the old shell, to compare its lists. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-projects-3317.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'projects-3317-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'research', agent: 'hermes', name: '🔎 Research', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const DRAFTS = process.env.QA_PART === 'drafts', NEEDS = process.env.QA_PART === 'needs', HOLD = process.env.QA_PART === 'hold', PINS = process.env.QA_PART === 'pins', DOTS = process.env.QA_PART === 'dots', PICK = process.env.QA_PART === 'pick', ELSE = process.env.QA_PART === 'elsewhere', SMART = process.env.QA_PART === 'smart', INBOX = SMART && process.env.QA_INBOX !== 'off';
const ASK = 'Which hotel should I book, the Lisboa or the Alfama?';
if (DRAFTS || HOLD) { AGENTS.push({ id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', model: { provider: 'openai-codex', model: 'synthetic-philosopher' }, appearance: { glyph: 'p', hue: 40 } }); CHANNELS.push({ id: 'stoics', agent: 'philosopher', name: '🏛️ Stoics', order: 2, createdAt: iso(now - 8e8), archived: false, pinned: false, coordinator: 'qa-stoics-lead' }); CHANNELS[0].coordinator = 'qa-trip-lead'; }
// QA_PART=pins: pinned on the box already when the switch is off; a long name, and one with two-figure counts.
const LONG = '🏠 The whole kitchen and bathroom renovation with all three contractors';
if (PINS) { CHANNELS.push({ id: 'house', agent: 'hermes', name: LONG, order: 2, createdAt: iso(now - 8e8), archived: false, pinned: false }, { id: 'empty', agent: 'hermes', name: '🌱 Garden', order: 3, createdAt: iso(now - 3e8), archived: false, pinned: false }); if (process.env.QA_SWITCH === 'off') CHANNELS.slice(0, 2).forEach((c, i) => Object.assign(c, { pinned: true, pinOrder: i })); for (const c of CHANNELS.slice(0, 3)) c.note = 'What ' + c.id + ' is about, in the words he typed'; }
const house = () => Object.fromEntries(Array.from({ length: 24 }, (_, i) => ['qa-house' + i, { title: 'House job ' + (i + 1), at: now - (200 + i) * M, tags: ['house'], ...(i < 12 ? { status: 'waiting_for_approval' } : i < 23 ? { status: 'running' } : {}), msgs: [['user', 'Job ' + (i + 1), 0], ['assistant', 'Shall I?', 30]] }]));
const fresh = () => ({
  'qa-both': { title: 'Hotel near the conference', at: now - 20 * M, tags: ['trip', 'research'], msgs: [['user', 'Find a hotel near the venue', 0], ['assistant', 'Three options.', 30]] },
  'qa-trip': { title: 'Weather for the trip', at: now - 40 * M, tags: ['trip'], msgs: [['user', 'Weather in Lisbon tomorrow?', 0], ['assistant', 'Sunny.', 30]] },
  'qa-research': { title: 'Standing desks compared', at: now - 60 * M, tags: ['research'], msgs: [['user', 'Find me a standing desk', 0], ['assistant', 'Here are three.', 30]] },
  'qa-run': { title: 'Booking the flights', at: now - 5 * M, tags: ['trip'], status: 'running', msgs: [['user', 'Book the flights', 0], ['assistant', 'Looking now.', 30]] },
  'qa-none': { title: 'Garden plan', at: now - 90 * M, tags: [], msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
});
// QA_PART=pick: more projects than the menu shows at once.
if (PICK) for (const [i, n] of ['Garden redesign', 'Studio renovation', 'Reading list', 'Trail guide', 'Workshop notes', 'Recipe collection', 'The whole kitchen and bathroom renovation'].entries()) CHANNELS.push({ id: 'p' + i, agent: 'hermes', name: n, order: 5 + i, createdAt: iso(now - 7e8), archived: false, pinned: false });
// Enough threads to scroll (QA_PART=hold), and one of a routed agent's project.
const many = () => ({ 'qa-stoic': { title: 'Reading Seneca', agent: 'philosopher', at: now - 30 * M, tags: ['stoics'], msgs: [['user', 'Where do I start with Seneca?', 0], ['assistant', 'With the letters.', 30]] },
  ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => ['qa-old' + i, { title: 'Trip note ' + (i + 1), at: now - (100 + i) * M, tags: ['trip'], msgs: [['user', 'Note ' + (i + 1), 0], ['assistant', 'Kept.', 30]] }])) });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived, last_assistant_at: iso(s.at),
  ...(s.agent ? { agent: s.agent } : {}), ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.tags[0] ? { channel: s.tags[0] } : {}), tags: s.tags.slice() });
if (ELSE) CHANNELS[0].coordinator = 'trip-lead';
const report = { origin, web, cases: [] };
const ON = (process.env.QA_SWITCH || 'on') !== 'off', NARROW = process.env.QA_NARROW === '1', AIAPPS = process.env.QA_DESKVIEW !== 'classic';

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}${NARROW && !phone ? '-narrow' : ''}-projects-${ON ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [], runs: [], steps: {} }; report.cases.push(entry);
      const filed = {}, threads = HOLD ? { ...fresh(), ...many() } : PINS ? { ...fresh(), ...house() } : ON ? { 'qa-none': fresh()['qa-none'] } : fresh(), CH = Object.fromEntries((ON && !DRAFTS && !NEEDS && !HOLD && !PINS && !DOTS && !PICK && !ELSE && !SMART ? [] : CHANNELS).map(c => [c.id, structuredClone(c)]));
      if (SMART) {
        const chat = (k, title, age, more = {}) => [k, { title, at: now - age, msgs: [['user', title + '?', 0], ['assistant', more.attention?.ask || 'All set.', 30]], ...more }], say = (state, ask) => ({ attention: { state, ask } });
        for (const k of Object.keys(threads)) delete threads[k];
        for (const [p, tag] of [['p', 'trip'], ['o', '']]) Object.assign(threads, Object.fromEntries([chat(p + '-needs', 'Hotel in Lisbon', 300 * M, say('needs_you', ASK)), chat(p + '-run', 'Booking the flights', 200 * M, { status: 'running' }), chat(p + '-fyi', 'Visa rules', 150 * M, say('fyi', 'No visa needed for a short stay.')),
          chat(p + '-done1', 'Weather for the trip', 10 * M, say('done', 'All set.')), chat(p + '-done2', 'Packing list', 20 * M), chat(p + '-old', 'Travel plugs', 10 * D, say('done', 'All set.')), chat(p + '-arch', 'Phone plan', 2 * D, { archived: true })].map(([k, t]) => [k, { ...t, tags: tag ? [tag] : [] }])));
        threads['trip-lead'] = { title: 'Trip', at: now - 90 * M, tags: ['trip'], msgs: [['user', 'Plan it with me', 0], ['assistant', 'All planned.', 30]] }; CH.trip.coordinator = 'trip-lead';
      }
      if (DOTS) {
        CH.trip.pinned = true; CH.trip.pinOrder = 0; const line = ask => ({ attention: { state: 'needs_you', ask } });
        Object.assign(threads, fresh(), { 'qa-ask': { title: 'Hotel in Lisbon', at: now - 15 * M, tags: ['trip'], ...line(ASK), msgs: [['user', 'Find a hotel', 0], ['assistant', ASK, 30]] },
          'qa-runask': { title: 'Train tickets', at: now - 8 * M, tags: ['trip'], status: 'running', ...line('Window or aisle?'), msgs: [['user', 'Get the tickets', 0], ['assistant', 'Window or aisle?', 30]] },
          'qa-failed': { title: 'Travel insurance', at: now - 25 * M, tags: ['trip'], status: 'failed', msgs: [['user', 'Compare insurance', 0], ['assistant', 'Looking.', 30]] } });
      }
      if (NEEDS) {
        const lead = (tag, title, ask) => ({ title, at: now - 10 * M, tags: [tag], msgs: [['user', 'Plan it with me', 0], ['assistant', ask || 'All planned.', 30]], ...(ask ? { attention: { state: 'needs_you', ask } } : {}) });
        Object.assign(threads, fresh(), { 'trip-lead': lead('trip', 'Trip', ASK), 'research-lead': lead('research', 'Research') });
        for (const id of ['trip', 'research']) Object.assign(CH[id] || {}, { coordinator: id + '-lead', note: 'Notes of ' + id });
      }
      if (ELSE) Object.assign(threads, fresh(), { 'trip-lead': { title: 'Trip', at: now - 10 * M, tags: ['trip'], msgs: [['user', 'Plan it with me', 0], ['assistant', 'All planned.', 30]] },
        'qa-sent': { title: 'Painting the fence', at: now - 15 * M, tags: [], status: 'running', msgs: [['user', 'Price fence paint', 0], ['assistant', 'Comparing three paints.', 30]] },
        'qa-put': { title: 'Old recipe', at: now - 120 * M, tags: [], archived: true, msgs: [['user', 'Save this recipe', 0], ['assistant', 'Saved the lentil soup.', 30]] } });
      const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : NARROW ? { width: 900, height: 800 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on, smart, deskView }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { ...(on ? { 'wizard/projects': true } : {}), ...(smart ? { 'wizard/smart-inbox': true } : {}) } }), 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': deskView, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        }, { shell, on: ON, smart: INBOX, deskView: process.env.QA_DESKVIEW || 'ai-apps' });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (method === 'POST' && p === '/wizard/hermes/v1/runs' && entry.down) return r.abort('internetdisconnected'); // (the box can't be reached: the send waits)
          if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
            const b = q.postDataJSON() || {}, t = threads[b.session_id] || (threads[b.session_id] = { title: String(b.input || '').slice(0, 40), tags: filed[b.session_id] || [], msgs: [] });
            entry.runs.push({ session: b.session_id, input: String(b.input || ''), agent: b.agent || u.searchParams.get('agent') || '' });
            t.at = Date.now(); t.title = t.title || String(b.input || '').slice(0, 40); t.msgs.push(['user', String(b.input || ''), 600], ['assistant', 'On it. I will report back here.', 601]);
            return r.fulfill({ status: 202, json: { run_id: 'run-' + entry.runs.length, status: 'completed' } });
          }
          if (p.includes('/v1/runs')) return r.fulfill({ json: { status: 'completed' } });
          if (!['GET', 'HEAD'].includes(method)) {
            const b = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
            entry.writes.push({ method, path: p, body: b });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: b } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(b || {}) } });
            if (method === 'POST' && p === '/wizard/v1/channels') { const c = { id: 'pj' + (Object.keys(CH).length + 1), agent: b.agent || 'hermes', name: b.name, order: 0, createdAt: iso(Date.now()), archived: false, pinned: false }; CH[c.id] = c; return r.fulfill({ status: 201, json: c }); }
            // The store's move: the new primary replaces the old one; null drops it.
            if (method === 'PUT' && p === '/wizard/v1/channels/membership') {
              filed[b.sessionId] = b.channelId ? [b.channelId] : []; const s = threads[b.sessionId]; if (s) s.tags = filed[b.sessionId]; // (by id, as the store does: it may come before the chat is made)
              return r.fulfill({ json: { sessionId: b.sessionId, agent: 'hermes', channel: b.channelId || null } });
            }
            // Projects: a new (empty) chat, and a channel's note / coordinator claim (the store keeps the first claim).
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { threads[b.id] = { title: '', at: Date.now(), tags: filed[b.id] || [], msgs: [], agent: (b.agent || u.searchParams.get('agent') || '').replace(/^hermes$/, '') }; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'PATCH' && p === '/wizard/v1/channels') {
              const c = CH[b.id]; if (!c) return r.fulfill({ status: 404, json: { error: 'channel_not_found' } });
              if (typeof b.archived === 'boolean') { c.archived = b.archived; if (b.archived) c.archivedAt = iso(Date.now()); else delete c.archivedAt; }
              if (b.pinned === true && !c.pinned) Object.assign(c, { pinned: true, pinOrder: Object.values(CH).filter(x => x.pinned).reduce((m, x) => Math.max(m, x.pinOrder + 1), 0) });
              if (b.pinned === false) { c.pinned = false; delete c.pinOrder; }
              if ('noteWas' in b && b.noteWas !== (c.note || '')) return r.fulfill({ status: 409, json: { error: 'note_changed' } });
              if (typeof b.note === 'string') { if (b.note.trim()) c.note = b.note.trim(); else delete c.note; }
              if (typeof b.claimCoordinator === 'string' && !c.coordinator) c.coordinator = b.claimCoordinator;
              return r.fulfill({ json: c });
            }
            const pt = method === 'PATCH' && /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p); if (pt && threads[pt[1]]) { if (typeof b.archived === 'boolean') threads[pt[1]].archived = b.archived; return r.fulfill({ json: { session: raw(pt[1], threads[pt[1]]) } }); }
            if (method === 'POST' && p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'qa-up-' + entry.writes.length, filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } } });
            if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return r.fulfill({ json: { text: 'said aloud', transcript: 'said aloud' } });
            if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } });
            if (method === 'POST' && p === '/wizard/v1/channel-emoji') return r.fulfill({ status: 503, json: { error: 'channel_emoji_unavailable' } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: Object.values(CH).map(c => ({ ...c, count: Object.values(threads).filter(t => t.tags.includes(c.id)).length })), tags: true, autoTags: true } });
          if (p === '/wizard/v1/channels/covers') return r.fulfill({ json: { id: u.searchParams.get('id'), covers: ['trains'], learned: ['hotel'], not: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t ? t.tags : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            // The store's channel list: every chat carrying that tag, also as its second one.
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.tags.includes(id) && s.msgs.length).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: s.agent || '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(threads).filter(([, s]) => s.msgs.length && (s.agent || '') === (u.searchParams.get('agent') || '').replace(/^hermes$/, '')).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: s.msgs.length ? raw(sid, s) : { id: sid, title: '', message_count: 0, messageCount: 0 } } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && !window.WosWelcome?.active);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(900);
        const S = entry.steps;
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const center = sel => page.evaluate(s => { const n = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); if (!n) throw new Error('not on screen: ' + s); n.scrollIntoView?.({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const tapAt = async sel => { const p = await center(sel); if (phone) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await nap(700); };
        const seen = sel => page.locator(sel).filter({ visible: true });
        // (the desktop opens Other in the pane beside the Projects home: `beside` is that list)
        const list = beside => page.evaluate(beside => { const Ls = [...document.querySelectorAll('.ch-list')].filter(n => n.getClientRects().length), home = Ls.find(n => n.querySelector('.ch-pjh')), L = (beside ? Ls.find(n => n !== home) : home || Ls.find(n => n.querySelector('.ch-tbar-t'))) || Ls[0]; return { title: L?.querySelector('.ch-tbar-t span')?.textContent || '', pills: [...(L?.querySelectorAll('.ch-ppill') || [])].map(n => n.textContent.trim()), on: L?.querySelector('.ch-ppill.on')?.textContent.trim() || '', cards: [...(L?.querySelectorAll('.ch-pjc') || [])].map(n => n.innerText.replace(/\s+/g, ' ').trim()), other: [...(L?.querySelectorAll('[data-chopen]') || [])].map(n => n.dataset.chopen), heading: /Other chats/i.test(L?.innerText || ''), first: L?.querySelector('.ch-scroll button')?.innerText.trim() || '' }; }, beside === true);
        const thread = () => page.evaluate(() => { const T = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length), vis = n => n && n.getClientRects().length ? n.innerText.replace(/\s+/g, ' ').trim() : ''; return T ? { pj: T.classList.contains('ch-pjp'), wide: T.classList.contains('ch-pj-wide'), title: vis(T.querySelector('.ch-head .ti b')) || vis(document.querySelector('.aad-tt')), box: T.querySelector('.ch-compose textarea')?.placeholder || '', words: vis(T), groups: [...T.querySelectorAll('.ch-pjg')].filter(n => n.getClientRects().length).map(n => n.innerText.replace(/\s+/g, ' ').trim()), msgs: [...T.querySelectorAll('.ch-msgs .bub')].filter(n => n.getClientRects().length).map(n => n.innerText.trim()) } : null; });
        const wait = async (fn, ok, what) => { let v; for (let i = 0; i < 60; i++) { v = await fn(); if (ok(v)) return v; await nap(150); } assert.fail(what + ' ' + JSON.stringify(v)); };
        // Back as this shell offers it: the thread's own arrow, the AI apps bar's, else (Desks: no Back, the list is beside it) its project's lit card.
        const back = async () => { if (await seen('.ch-head [data-chback]').count()) await tapAt('.ch-head [data-chback]'); else if (await seen('.aad-cback').count()) await tapAt('.aad-cback'); else await tapAt('.ch-pjc.cur'); };
        const home = async () => { if (phone) await page.waitForFunction(() => !document.querySelector('.toast.show'), null, { timeout: 9000 }); /* (a toast stands over Back) */ for (let i = 0; i < 4 && !(await seen('.ch-pjh').count()); i++) await (await seen('.ch-list .ch-ppill[data-chpill="tags"]').count() ? tapAt('.ch-list .ch-ppill[data-chpill="tags"]') : await seen('.ch-list').count() && !await seen('.ch-pjc.cur').count() && (!AIAPPS || !await seen('.ch-thread').count()) ? view('tags') : back()); /* (Other has no tabs) */ const l = await wait(list, l => l.title === 'Projects', 'the Projects home'); if (process.env.QA_EXPECT !== 'before') assert.deepEqual([l.other, l.heading], [[], false], 'no other chats on the Projects home (issue 3380)'); return l; };
        // A view of the Chats menu, as the owner picks it: the phone's AI Chats tile (on a list), the desktop list's title.
        const view = async key => { if (phone) await page.waitForFunction(() => !document.querySelector('.toast.show'), null, { timeout: 9000 }); await tapAt(phone ? '.sec-tile[data-sec="chats"]' : '.ch-list .ch-tbar [data-chswitch]'); await seen(`#chatsSwitch [data-csview="${key}"]`).waitFor(); await tapAt(`#chatsSwitch [data-csview="${key}"]`); await nap(500); };
        const others = async () => { await home(); await view('#__general__'); return wait(() => list(true), l => l.title !== 'Projects' && l.other.length, 'the Other list'); };
        const tab = async k => { if (await seen(`[data-pjtab="${k}"]`).count()) await tapAt(`[data-pjtab="${k}"]`); };
        const hold = async sel => {
          if (!phone) { const p = await center(sel); await page.mouse.click(p.x, p.y, { button: 'right' }); await nap(700); return; }
          const loc = seen(sel).first(), b = await loc.boundingBox(), at = { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 };
          await loc.dispatchEvent('pointerdown', at); await nap(700); await loc.dispatchEvent('pointerup', at); await nap(500);
        };
        const fits = async where => { const o = await page.evaluate(() => { const W = innerWidth; return [...document.querySelectorAll('.ch-pjh *, .ch-pjside *, .ch-pjtabs *, .ch-pjs *, .ch-pjpick *')].filter(n => n.getClientRects().length).map(n => ({ c: String(n.className?.baseVal ?? n.className), r: n.getBoundingClientRect() })).filter(x => x.r.right > W + 1 || x.r.left < -1).map(x => x.c); }); assert.deepEqual(o, [], where + ': nothing runs off the screen'); };
        const patches = () => entry.writes.filter(x => x.method === 'PATCH' && x.path === '/wizard/v1/channels').map(x => x.body);

        if (phone) { await page.waitForFunction(() => document.querySelector('.sec-tile[data-sec="chats"]')); await tapAt('.sec-tile[data-sec="chats"]'); await nap(900); }
        else await page.evaluate(() => window.__wux?.openChatsList?.());
        await seen(ON ? '.ch-list .ch-pjh' : '.ch-list [data-chopen="qa-none"]').first().waitFor();
        await nap(600);
        assert.equal(await page.evaluate(() => !!window.WizCore.projectsOn?.()), ON, 'the switch is ' + (ON ? 'on' : 'off'));
        if (ELSE) {
          const state = () => JSON.stringify(Object.entries(threads).map(([k, t]) => [k, t.tags, !!t.archived, t.msgs])), was = state(); S.views = {};
          const opens = async (sid, words, where) => {
            await tapAt(`.ch-list [data-chopen="${sid}"]`); const t = await wait(thread, x => x && !x.pj && x.msgs.some(m => words.test(m)), where + ': the chat opens with its messages'); await shot('e-' + where + '-open');
            (S.opened ||= {})[where] = t.msgs; if (!await seen('.ch-list').count()) await back(); await wait(async () => seen('.ch-list').count(), n => n > 0, where + ': Back is the list');
          };
          if (ON) { S.home = await home(); await shot('e-home'); await fits('home'); assert.deepEqual(S.home.cards.map(c => c.split(' ')[0]), ['Trip', 'Research']); }
          for (const [key, name] of [['inbox', 'Inbox'], ['sent', 'Sent'], ['#__general__', ON ? 'Other' : 'General']]) {
            const [sid, words] = key === 'sent' ? ['qa-sent', /Comparing three paints/] : ['qa-none', /Tomatoes by the wall/];
            await view(key); await wait(() => list(true), l => l.other.includes(sid), name + ' lists the chat'); S.views[name] = (await list(true)).other; await shot('e-' + name); await opens(sid, words, name);
            if (key !== 'sent') continue;
            // Archived is Sent's last row (the Desks view: a view of its own in the menu)
            if (phone || AIAPPS) { await view('sent'); await tapAt('.ch-list [data-sectoggle="sentArchived"]'); } else await view('archived'); await wait(() => list(true), l => l.other.includes('qa-put'), 'Archived lists the chat put away'); S.views.Archived = (await list(true)).other; await shot('e-Archived'); await opens('qa-put', /lentil soup/, 'Archived');
          }
          if (ON) await home(); else await view('inbox');
          await tapAt('.ch-list [data-chtbsearch]'); await page.keyboard.type('garden'); await wait(list, l => l.other.includes('qa-none'), 'Search finds it'); await nap(900); S.views.Search = (await list()).other; await shot('e-Search'); await opens('qa-none', /Tomatoes by the wall/, 'Search');
          assert.equal(state(), was, 'history, projects and archive state are as they were');
          S.changed = entry.writes.filter(x => !/thread-seen|channels\/read|ui-preferences/.test(x.path)); assert.deepEqual(S.changed, [], 'looking changed nothing');
        } else if (!ON) {
          S.list = await list(); await shot('1-chats');
          assert.equal(S.list.title, 'Inbox', 'off: Chats opens on Inbox'); assert.ok(!S.list.pills.includes('Projects'));
          assert.equal(await page.locator('.ch-pjh, .ch-pjnew, .ch-pjpick').count(), 0, 'off: nothing of Projects is drawn');
          if (phone) await tapAt('.sec-tile[data-sec="chats"]'); else await tapAt('.ch-list .ch-tbar [data-chswitch]');
          await seen('#chatsSwitch [data-csview]').first().waitFor();
          S.menu = await page.evaluate(() => document.getElementById('chatsSwitch').innerText.replace(/\s+/g, ' ')); await shot('2-menu');
          assert.match(S.menu, /Folders/); assert.match(S.menu, /General/); assert.doesNotMatch(S.menu, /Project/);
          await tapAt('#chatsSwitch [data-csview="#trip"]'); await nap(900); await shot('3-folder');
          assert.equal(await seen('.ch-list .ch-ib-tag [data-chopen]').count(), 3, 'off: a folder is its plain list');
          assert.equal(await page.locator('.ch-pjc').count(), 0, 'off: no project card');
          assert.equal(entry.writes.filter(x => x.method !== 'PUT').length, 0, 'off: nothing made or claimed ' + JSON.stringify(entry.writes));
        } else if (PICK) {
          const field = () => seen('.ch-thread .ch-compose textarea').first(), BTN = '.ch-pjpick button', MENU = '.ch-pjs .ch-space-picker', menus = () => seen(MENU).count();
          const newChat = async () => { await page.evaluate(() => [...document.querySelectorAll('[data-chnew], [data-chfab], .aad-new')].find(n => n.getClientRects().length).click()); await seen(BTN).waitFor(); await nap(500); };
          const look = () => page.evaluate(([B, M]) => {
            const vis = s => [...document.querySelectorAll(s)].find(n => n.getClientRects().length), R = n => { const r = n?.getBoundingClientRect(); return r && { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
            const b = vis(B), m = vis(M), cs = getComputedStyle(b), rows = m?.querySelector('.ch-space-rows'), svg = b.querySelector('svg'), tr = getComputedStyle(svg).transform;
            return { words: b.innerText.replace(/\s+/g, ' ').trim(), label: b.getAttribute('aria-label'), open: b.getAttribute('aria-expanded'), up: /^matrix\(-1/.test(tr), border: parseFloat(cs.borderTopWidth), fill: cs.backgroundColor, btn: R(b), text: R(b.querySelector('span')), box: R(vis('.ch-thread .ch-compose')), pane: R(vis('.ch-thread')), menu: R(m), shade: m && getComputedStyle(m.parentElement).backgroundColor, scrolls: !!rows && rows.scrollHeight > rows.clientHeight + 1, rowsH: rows?.clientHeight };
          }, [BTN, MENU]);
          const stands = (g, where) => {
            const at = where + ' ' + JSON.stringify(g); assert.ok(g.menu, at);
            assert.ok(Math.abs(g.menu.l - g.text.l) <= 1, 'left edges in line: ' + at); const gap = g.btn.t - g.menu.b; assert.ok(gap >= 2 && gap <= 12, 'right over the line, a small gap: ' + at);
            assert.ok(g.menu.t >= g.pane.t && g.menu.l >= g.pane.l && g.menu.r <= g.pane.r && g.menu.b <= g.box.t, 'inside the pane, off the message box: ' + at); assert.ok(g.rowsH >= 44, 'a choice is in view: ' + at);
            assert.equal(g.open, 'true', at); assert.ok(g.up, 'the chevron points up: ' + at);
          };
          const shut = async why => { const g = await look(); assert.equal(await menus(), 0, why + ' closes it'); assert.equal(g.up, false, why + ': the chevron points down'); assert.notEqual(g.open, 'true'); assert.match(g.words, /None/, why + ' changes nothing'); assert.equal(await field().inputValue(), 'plan the garden', why + ': the draft stays'); };
          const spot = async (sel, x = .5) => { if (/pjset/.test(sel)) await seen(sel).first().scrollIntoViewIfNeeded(); const b = await seen(sel).first().boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height / 2); await nap(400); };
          await newChat(); await field().fill('plan the garden'); await nap(300); S.shut = await look(); await shot('p1-line');
          if (phone) {
            assert.equal(S.shut.words, 'Project None', 'the phone keeps its pill'); assert.equal(S.shut.border, 1); await tapAt(BTN); S.open = await look(); await shot('p2-menu');
            assert.ok(S.open.menu.t < 80 && S.open.menu.w > 350, 'and its sheet near the top ' + JSON.stringify(S.open)); assert.equal(S.open.up, false);
            await tapAt('[data-pjset="p0"]'); await wait(look, g => /Garden redesign/.test(g.words), 'picked'); assert.equal(await field().inputValue(), 'plan the garden');
          } else {
            await spot(BTN); S.open = await look(); await shot('p2-menu');
            assert.equal(S.shut.words, 'Project: None'); assert.equal(S.shut.border, 0, 'plain text'); assert.match(S.shut.fill, /rgba\(0, 0, 0, 0\)/); assert.match(S.shut.label, /^Project: None/); assert.equal(S.shut.open, 'false'); assert.equal(S.shut.up, false);
            stands(S.open, 'open'); assert.deepEqual(S.open.box, S.shut.box, 'the message box stays where it is');
            await page.keyboard.press('Escape'); await nap(300); await shut('Escape');
            await spot(BTN, .95); stands(await look(), 'by its chevron'); await spot(BTN, .05); await shut('the line itself');
            await spot(BTN, .05); stands(await look(), 'by its first letter'); const o = (await look()).pane; await page.mouse.click(o.r - 30, o.t + 90); await nap(400); await shut('a click outside');
            await spot(BTN); await spot('[data-pjclose]'); await shut('its x');
            // keys: Tab reaches the line, Enter opens it on the choice in force, Tab stays inside, Escape is back on the line
            await seen(BTN).focus(); await page.keyboard.press('Enter'); await nap(400); stands(await look(), 'by Enter'); assert.equal(await page.evaluate(() => document.activeElement.dataset.pjset), '');
            await page.keyboard.press('Escape'); await nap(300); await shut('Escape'); assert.ok(await page.evaluate(() => document.activeElement.matches('[data-pjpick]')), 'the keys are back on the line');
            await page.keyboard.press('Space'); await nap(400); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await wait(look, g => /Garden redesign/.test(g.words), 'picked by keys'); assert.equal(await field().inputValue(), 'plan the garden'); assert.equal(await menus(), 0);
            await spot(BTN); await shot('p3-in-project'); stands(await look(), 'in a project'); await spot('[data-pjset=""]'); await wait(look, g => g.words === 'Project: None', 'None again'); assert.equal(await field().inputValue(), 'plan the garden');
            // short and narrow windows, also while it is open; the last choice is reached by scrolling
            const full = page.viewportSize(); S.sizes = {};
            for (const [W, HH] of [[full.width, 420], [full.width, 340], [700, 520], [480, 600], [1100, 700], [full.width, full.height]]) {
              await page.setViewportSize({ width: W, height: HH }); await nap(900); await spot(BTN); const g = S.sizes[W + 'x' + HH] = await look(); await shot(`p4-${W}x${HH}`); stands(g, W + 'x' + HH);
              // Tab goes round inside the menu, also when it is so low that its header and x are hidden
              const first = await seen('[data-pjclose]').count() ? 'x' : '', on = () => page.evaluate(() => document.activeElement.dataset.pjset ?? (document.activeElement.matches('[data-pjclose]') ? 'x' : 'out'));
              for (let i = first ? 2 : 1; i; i--) await page.keyboard.press('Shift+Tab'); assert.equal(await on(), 'p4', 'back from the first is the last'); await page.keyboard.press('Tab'); assert.equal(await on(), first, 'and on from the last is the first');
              if (HH < 700) assert.ok(g.scrolls, 'nine projects scroll'); await page.mouse.move(g.menu.l + 60, g.menu.b - 30); await page.mouse.wheel(0, 2000); await nap(300);
              await spot('[data-pjset="p4"]'); await wait(look, x => /Workshop notes/.test(x.words), 'the last one is picked'); assert.equal(await field().inputValue(), 'plan the garden');
              await spot(BTN); await seen('[data-pjset="p6"]').scrollIntoViewIfNeeded(); await spot('[data-pjset="p6"]'); await wait(look, x => /The whole kitchen/.test(x.words), 'a long one is picked'); const n = await look(); assert.ok(n.btn.r <= n.box.r + 1, 'a long name fits ' + JSON.stringify(n)); if (W === 480) await shot('p5-long');
              await spot(BTN); stands(await look(), 'under a long name'); assert.ok(await page.evaluate(M => { const m = [...document.querySelectorAll(M)].find(n => n.getClientRects().length).getBoundingClientRect(), r = document.activeElement.getBoundingClientRect(); return document.activeElement.dataset.pjset === 'p6' && r.bottom > m.top + 30 && r.top < m.bottom - 30; }, MENU), 'the project in force is in view'); await spot('[data-pjset=""]'); await wait(look, x => /None/.test(x.words), 'and None');
            }
            await spot(BTN); await page.setViewportSize({ width: full.width - 200, height: 480 }); await nap(900); stands(await look(), 'a window made smaller under it'); await page.keyboard.press('Escape'); await nap(300); await page.setViewportSize(full); await nap(600); await shut('Escape');
            // a click in the menu's own blank edge does nothing
            await spot(BTN); const g = await look(); await page.mouse.click(g.menu.l + 4, g.menu.t + 4); await nap(300); assert.equal(await menus(), 1); await page.keyboard.press('Escape'); await nap(300);
            // an app open beside the chat, larger text: the same place
            if (AIAPPS && !NARROW) { await page.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP['app-store'])); await page.waitForFunction(() => document.documentElement.hasAttribute('data-aad-split')); await page.evaluate(() => [...document.querySelectorAll('.aad-modes button')].filter(n => n.getClientRects().length).at(-1).click()); await nap(1200); await spot(BTN); const g = S.split = await look(); await shot('p6-app-beside'); stands(g, 'an app beside it'); assert.ok(Math.abs(g.text.l - g.box.l) <= 1, 'in line with the message box ' + JSON.stringify(g)); assert.ok(g.menu.r <= g.box.r + 1, 'off the app ' + JSON.stringify(g)); await page.keyboard.press('Escape'); await nap(300); }
            await page.evaluate(() => WosSkin.setTextSize('larger')); await nap(900); await spot(BTN); await shot('p7-larger'); stands(await look(), 'larger text'); await page.keyboard.press('Escape'); await nap(300);
            // it is sent where the line says
            await spot(BTN); await spot('[data-pjset="p0"]'); await wait(look, x => /Garden redesign/.test(x.words), 'picked'); await spot('.ch-compose .ch-send'); await wait(async () => entry.runs, r => r.length === 1 && r[0].input === 'plan the garden', 'sent'); assert.deepEqual(filed[entry.runs[0].session], ['p0'], 'in that project');
          }
        } else if (PINS && !phone && !AIAPPS) {
          // The Desks view (wizard-ux#3377): the pinned project he opens keeps its outline lit beside its thread.
          Object.assign(CH.trip, { pinned: true, pinOrder: 0 }); await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); }); await nap(700);
          await tapAt('.ch-list .ch-tbar [data-chswitch]'); await seen('#chatsSwitch [data-csview="inbox"]').waitFor(); await tapAt('#chatsSwitch [data-csview="inbox"]');
          await tapAt('.ch-list .ch-pjw > .ch-pjc[data-chchan="trip"]'); await wait(thread, t => t?.pj && /Trip/.test(t.box), 'Trip opens'); await nap(900); await shot('q8-desks-open');
          assert.ok(await seen('.ch-list .ch-pjw > .ch-pjc.cur[data-chchan="trip"]').count(), 'the open project is lit'); assert.equal(await seen('.ch-list .ch-row.cur').count(), 1, 'and nothing else');
          await tapAt('.ch-list .ch-ib-row[data-chopen="qa-none"]'); await nap(900); assert.equal(await seen('.ch-list .ch-pjc.cur').count(), 0, 'another chat opened: the project is not lit'); assert.ok(await seen('.ch-list .cur [data-chopen="qa-none"], .ch-list .cur[data-chopen="qa-none"]').count(), 'that chat is');
        } else if (PINS) {
          const cards = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return [...L.querySelectorAll('.ch-pjc')].map(n => {
            const top = n.querySelector('.ch-pjc-l'), two = n.querySelector('.ch-pjc-s'), t = n.querySelector('time'), r = x => x.getBoundingClientRect(), b = n.querySelector('.ch-pjc-b');
            const ic = n.querySelector('svg.ch-ti-ic');
            return { glow: ic ? getComputedStyle(ic).filter : '', id: n.dataset.chchan, name: n.querySelector('b').textContent, words: two?.innerText.replace(/\s+/g, ' ').trim() || '', pin: !!n.querySelector('.ch-ib-pin')?.getClientRects().length, h: Math.round(r(n).height), w: Math.round(r(n).width), lines: b.children.length, whole: !!two && two.scrollWidth <= two.clientWidth && r(two).height < 26 && [...two.children].every(x => r(x).right <= r(b).right + 1), px: two ? parseFloat(getComputedStyle(two).fontSize) : 0, time: r(t).right <= r(b).right + 1 && !!t.textContent, all: n.innerText }; }); });
          const order = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return [...L.querySelectorAll('.ch-pjc, [data-sec="drafts"], .ch-ib-row')].map(n => (n.matches('.ch-pjc') ? 'project' : n.matches('[data-sec]') ? 'drafts' : 'chat')).filter((x, i, a) => x !== a[i - 1]); });
          const inbox = async () => { for (let i = 0; i < 4 && !(await seen('.ch-list .ch-ppill[data-chpill="inbox"]').count()); i++) await back(); await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); await wait(list, l => l.title === 'Inbox', 'Inbox'); };
          const state = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return { rows: [...L.querySelectorAll('.ch-ib [data-chopen]')].map(n => n.dataset.chopen), pills: [...L.querySelectorAll('.ch-ppill')].map(n => n.textContent.trim()), title: L.querySelector('.ch-tbar-t')?.textContent.replace(/\s+/g, ' ').trim(), badge: window.WizCore.workspaceNav?.chatsCount?.(window.WizLive) }; });
          const pin = async id => { await home(); await hold(`.ch-pjc[data-chchan="${id}"]`); await tapAt('.ch-sheet [data-rschpin]'); };
          const twoLines = (c, where) => { assert.equal(c.lines, 2, where + ' two lines ' + JSON.stringify(c)); assert.ok(c.whole, where + ' counts whole ' + JSON.stringify(c)); assert.ok(c.time && c.px >= 12, where + ' ' + JSON.stringify(c)); assert.doesNotMatch(c.all, /is about, in the words/, where + ' no description'); };
          // a draft, so Drafts stands in Inbox
          await inbox(); await tapAt(phone ? '.ch-list [data-chfab]' : '.aad-new'); await page.locator('.ch-compose textarea').filter({ visible: true }).fill('Ask the plumber'); await nap(500); if (phone) await back(); await inbox();
          await seen('.ch-list [data-sec="drafts"]').waitFor(); S.none = await state(); await shot('q1-no-pins'); assert.deepEqual(await order(), ['drafts', 'chat'], 'no pins: Inbox as it was');
          for (const id of ['research', 'trip', 'house']) await pin(id);
          S.home = await cards(); await shot('q2-projects'); S.home.forEach(c => { twoLines(c, 'Projects ' + c.id); assert.match(c.glow, /^drop-shadow\([^)]*\/ 0\.13\) 0px 0px 1\.25px\)$/, 'the chat rows\' faint glow (3385) ' + c.glow); });
          { const look = await page.evaluate(() => window.WosSkin.current); await page.evaluate(() => window.WosSkin.set('obsidian-light')); await nap(700); S.light = (await cards()).map(c => c.glow); await shot('q2-projects-light'); assert.ok(S.light.every(g => /rgba\(0, 0, 0, 0\)/.test(g)), 'no glow on a light skin (3385) ' + S.light); await page.evaluate(k => window.WosSkin.set(k), look); await nap(700); }
          assert.deepEqual(S.home.map(c => [c.id, c.pin]), [['research', true], ['trip', true], ['house', true], ['empty', false]]);
          await inbox(); S.inbox = await cards(); await shot('q3-inbox'); await fits('inbox');
          assert.deepEqual(S.inbox.map(c => c.id), ['research', 'trip', 'house'], 'once each, in pin order'); S.inbox.forEach(c => { twoLines(c, 'Inbox ' + c.id); assert.equal(c.glow, S.home.find(x => x.id === c.id).glow, 'the same glow in both places (3385)'); assert.ok(!c.pin, 'no pin mark in Inbox (3377)'); });
          assert.deepEqual(S.inbox.map(c => c.words), S.home.slice(0, 3).map(c => c.words), 'the same in both places'); assert.equal(S.inbox[1].words, '3 chats · 1 running'); assert.equal(S.inbox[2].words, '24 chats · 12 need you · 11 running');
          assert.deepEqual(await order(), ['project', 'drafts', 'chat'], 'above Drafts and the chats'); assert.deepEqual(await state(), S.none, 'the chats and every count are as they were');
          // (3377) lined up with the chats: `house` beside its own chat row
          const beside = () => page.evaluate(() => {
            const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length), r = n => { const b = n.getBoundingClientRect(); return [b.left, b.width].map(x => Math.round(x * 10) / 10); }, h = n => Math.round(n.getBoundingClientRect().height * 10) / 10;
            const look = n => { const c = getComputedStyle(n), v = n.firstElementChild, s = getComputedStyle(v); return [n.innerHTML, c.width, c.height, c.borderRadius, c.backgroundColor, c.boxShadow, c.color, s.width, s.height, s.strokeWidth, s.filter].join('|'); };
            const edge = n => { const g = document.createRange(); g.selectNodeContents(n); return Math.round(g.getBoundingClientRect().left * 10) / 10; }, mid = n => { const a = n.querySelector('.ch-ib-av').getBoundingClientRect(), b = n.getBoundingClientRect(); return Math.round((a.top + a.height / 2 - b.top - b.height / 2) * 10) / 10; };
            const side = (n, a, b) => ({ box: r(n), h: h(n), av: r(n.querySelector('.ch-ib-av')), mid: mid(n), look: look(n.querySelector('.ch-ib-av')), name: edge(n.querySelector(a)), two: edge(n.querySelector(b)) });
            const card = L.querySelector('.ch-pjc[data-chchan="house"]'), row = L.querySelector('.ch-ib-row[data-chopen^="qa-house"]'), b = card.querySelector('.ch-pjc-b').getBoundingClientRect(), k = card.getBoundingClientRect();
            return { card: side(card, '.ch-pjc-l b', '.ch-pjc-s'), row: side(row, '.ch-ib-from', '.ch-ib-t'), clip: b.top < k.top || b.bottom > k.bottom || [...card.querySelectorAll('.ch-pjc-s > *')].some(x => x.getBoundingClientRect().right > k.right), one: card.querySelector('.ch-pjc-s').getBoundingClientRect().height < 26, gap: Math.round((card.querySelector('.ch-pjc-s').getBoundingClientRect().top - card.querySelector('.ch-pjc-l').getBoundingClientRect().bottom) * 10) / 10, line: getComputedStyle(card).boxShadow !== 'none' };
          });
          const lined = (b, where, grown = false) => { const { h, ...c } = b.card, { h: rowH, ...row } = b.row; assert.deepEqual(c, row, where + ': width, icon and text edge are the row\'s'); assert.ok(grown ? h >= rowH : h === rowH, where + ': height ' + h + ' beside ' + rowH); assert.ok(!b.clip && b.line && b.gap <= 2, where + ' ' + JSON.stringify(b)); };
          S.beside = await beside(); lined(S.beside, 'Inbox');
          S.looks = {}; const look = await page.evaluate(() => window.WosSkin.current); for (const skin of ['tide', 'sepia', 'landscapes-light', 'obsidian-light']) { await page.evaluate(k => window.WosSkin.set(k), skin); await nap(700); S.looks[skin] = await beside(); await shot('q3-inbox-' + skin); lined(S.looks[skin], skin); } await page.evaluate(k => window.WosSkin.set(k), look); await nap(700);
          S.text = {}; for (const size of ['large', 'larger']) { await page.evaluate(k => window.WosSkin.setTextSize(k), size); await nap(400); S.text[size] = await beside(); await shot('q3-inbox-text-' + size); lined(S.text[size], 'text ' + size, true); } await page.evaluate(() => window.WosSkin.setTextSize('default')); await nap(400);
          // narrow: the smallest phone, the desktop's list as narrow as it goes
          const size = page.viewportSize(); if (phone) await page.setViewportSize({ width: 320, height: 640 }); else { await page.locator('.aad-grip[data-grip="side"]').focus(); for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft'); }
          await nap(700); S.slim = await cards(); assert.ok(S.slim[0].w < 310, 'a narrow list ' + S.slim[0].w); await shot('q4-narrow'); S.slim.forEach(c => twoLines(c, 'narrow ' + c.id)); S.besideSlim = await beside(); lined(S.besideSlim, 'narrow');
          if (phone) for (const w of [360, 412]) { await page.setViewportSize({ width: w, height: 800 }); await nap(500); S['beside' + w] = await beside(); lined(S['beside' + w], w + ' px'); assert.ok(S['beside' + w].one, w + ' px: the counts on one line'); await shot('q4-' + w); }
          if (phone) await page.setViewportSize(size); await nap(500);
          // opens as from Projects; Back is Inbox
          await tapAt('.ch-list .ch-pjc[data-chchan="trip"]'); await wait(thread, t => t?.pj && /Trip/.test(t.box), 'Trip opens'); await shot('q5-open'); if (phone) { await back(); await wait(list, l => l.title === 'Inbox' && l.cards.length === 3, 'Back is Inbox'); }
          await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1500);
          if (phone && !(await seen('.ch-list').count())) await tapAt('.sec-tile[data-sec="chats"]'); else if (!phone) await page.evaluate(() => window.__wux?.openChatsList?.());
          await nap(900); await inbox(); await wait(cards, c => c.map(x => x.id).join() === 'research,trip,house', 'the pins outlive a reload');
          // Unpin from Inbox: only the shortcut goes
          await hold('.ch-list .ch-pjc[data-chchan="trip"]'); S.menu = await seen('.ch-sheet').innerText(); await shot('q6-menu'); assert.match(S.menu, /Unpin/); await tapAt('.ch-sheet [data-rschpin]');
          await wait(cards, c => c.map(x => x.id).join() === 'research,house', 'Unpin takes its card out of Inbox'); await shot('q7-unpinned'); assert.deepEqual((await state()).rows, S.none.rows);
          // pinned on another device meanwhile
          Object.assign(CH.empty, { pinned: true, pinOrder: 9 }); await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); }); await wait(cards, c => c.map(x => x.id).join() === 'research,house,empty', 'a pin from another device'); assert.match((await cards())[2].words, /^No chats yet$/);
          await home(); assert.deepEqual((await cards()).map(c => c.id).sort(), ['empty', 'house', 'research', 'trip'], 'Projects keeps them all');
          assert.deepEqual(patches().filter(x => 'pinned' in x).map(x => [x.id, x.pinned]), [['research', true], ['trip', true], ['house', true], ['trip', false]], 'only pins were written');
        } else if (SMART) {
          const groups = () => page.evaluate(() => [...document.querySelectorAll('.ch-pjg')].filter(n => n.getClientRects().length).map(n => [n.querySelector('h4, .ch-pjo-h').textContent, [...n.querySelectorAll('.ch-pjr')].map(r => r.dataset.pjthread)]));
          const other = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].filter(n => n.getClientRects().length && !n.querySelector('.ch-pjh')).find(n => n.querySelector('.ch-ib')); return [...(L?.querySelectorAll('.ch-sec') || [])].map(n => [n.querySelector('.ch-sec-h')?.textContent || '', [...n.querySelectorAll('[data-chopen]')].map(r => r.dataset.chopen)]); });
          const trip = async () => { await home(); await tapAt('.ch-pjc[data-chchan="trip"]'); await wait(thread, t => t?.pj, 'Trip opens'); await tab('threads'); await seen('.ch-pjg').first().waitFor(); await nap(600); };
          const top = [['Needs you1', ['p-needs']], ['Running1', ['p-run']], ['Updates1', ['p-fyi']]], oTop = ['', ['o-needs', 'o-run', 'o-fyi']];
          await trip(); S.project = await groups(); await shot('m1-project');
          if (!INBOX) {
            assert.deepEqual(S.project.map(g => g[0]), ['Needs you1', 'Running1', 'Done5']); await others(); S.other = await other(); await shot('m2-other');
            assert.deepEqual(S.other, [['', ['o-done1', 'o-done2', 'o-fyi', 'o-run', 'o-needs', 'o-arch', 'o-old']]], 'newest first, as before');
          } else {
            assert.deepEqual(S.project, [...top, ['Done · 2', []]], 'needs you, running, FYI, one Done line');
            await tapAt('[data-pjfold="done"]'); assert.deepEqual(await groups(), [...top, ['Done · 2', ['p-done1', 'p-done2']]], 'open'); await shot('m3-open');
            await tapAt('.ch-pjr[data-pjthread="p-done2"]'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Packing list/.test(m)), 'a done chat opens'); await back(); await wait(thread, t => t?.pj, 'Back is the project'); await tab('threads');
            await tapAt('[data-pjfold="done"]'); assert.deepEqual((await groups()).at(-1), ['Done · 2', []], 'closed again');
            await others(); S.other = await other(); await shot('m2-other'); assert.deepEqual(S.other, [oTop, ['Done · 2', []]]);
            await tapAt('[data-sectoggle="otherDone"]'); assert.deepEqual(await other(), [oTop, ['Done · 2', ['o-done1', 'o-done2']]]); await shot('m4-other-open'); await tapAt('[data-sectoggle="otherDone"]');
            await home(); if (phone || AIAPPS) { await view('sent'); await tapAt('.ch-list [data-sectoggle="sentArchived"]'); } else await view('archived'); S.archived = await wait(() => page.evaluate(() => [...document.querySelectorAll('.ch-list :is([data-sec="sentArchived"], .ch-ib-archived) [data-chopen]')].filter(n => n.getClientRects().length).map(n => n.dataset.chopen)), l => l.length, 'Archived'); await shot('m5-archived');
            assert.deepEqual([...new Set(S.archived)].sort(), ['o-arch', 'o-old', 'p-arch', 'p-old'], 'the old and the archived ones are in Archived');
            // Auto-archive after: Never
            await page.evaluate(() => { window.WizLive.archiveAfterDays = 0; }); await trip(); await wait(groups, g => g.at(-1)[0] === 'Done · 3', 'Never brings the old one back');
            await page.evaluate(() => { window.WizLive.archiveAfterDays = 7; });
          }
        } else if (DOTS) {
          const refresh = async () => { await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); return window.WizLive.refresh?.(); }); await nap(900); };
          const inbox = async () => { for (let i = 0; i < 4 && !(await seen('.ch-list .ch-ppill[data-chpill="inbox"]').count()); i++) await back(); await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); await wait(list, l => l.title === 'Inbox', 'Inbox'); await refresh();
            return page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return { need: L.querySelector('.ch-pjc[data-chchan="trip"] .ch-pjc-need')?.textContent || '', rows: Object.fromEntries([...L.querySelectorAll('.ch-ib-row[data-chopen]')].map(n => [n.dataset.chopen, !!n.querySelector('[data-mark="needs"]')])) }; }); };
          // Trip's threads: group, the dot as it is painted (yellow or not) and its line; the tab's number; the home card's words
          const project = async () => { await home(); await refresh(); const card = (await list()).cards.find(c => /Trip/.test(c)); await tapAt('.ch-pjc[data-chchan="trip"]'); await wait(thread, t => t?.pj, 'Trip opens'); await tab('threads'); await seen('.ch-pjr').first().waitFor(); await nap(500);
            return { card, ...await page.evaluate(() => { const P = [...document.querySelectorAll('.ch-pjp')].find(n => n.getClientRects().length), probe = document.createElement('i'); probe.style.color = 'var(--amber)'; P.append(probe); const amber = getComputedStyle(probe).color; probe.remove();
              return { tab: P.querySelector('[data-pjtab="threads"] small')?.textContent || '', rows: Object.fromEntries([...P.querySelectorAll('.ch-pjr')].map(n => [n.dataset.pjthread, { group: n.closest('.ch-pjg').dataset.pjgroup, yellow: getComputedStyle(n.querySelector('i')).backgroundColor === amber, line: n.querySelector('small').textContent }])) }; }) }; };
          const same = (what, a, b, asks) => {
            const chats = Object.keys(b.rows), yellow = chats.filter(k => b.rows[k].yellow).sort(); (S.dots ||= []).push({ what, inbox: a, project: b });
            for (const k of chats.filter(k => k in a.rows)) assert.equal(b.rows[k].yellow, a.rows[k], `${what}: ${k} has the same dot in both`);
            assert.deepEqual(yellow, asks, what + ': yellow is a pending decision'); assert.deepEqual(chats.filter(k => b.rows[k].group === 'needs').sort(), asks, what + ': and so is Needs you');
            const n = asks.length, say = n ? `${n} need${n === 1 ? 's' : ''} you` : ''; assert.equal(a.need, say); if (n) assert.ok(b.card.includes(say), b.card); else assert.doesNotMatch(b.card, /need/); if (phone || NARROW) assert.equal(b.tab, n ? String(n) : '');
          };
          const read = async what => { const a = await inbox(); await shot(`d-${what}-inbox`); const b = await project(); await shot(`d-${what}-project`); return [a, b]; };
          let [a, b] = await read('before'); S.first = { a, b };
          for (const k of ['qa-trip', 'qa-both', 'qa-ask', 'qa-failed']) assert.ok(k in a.rows, k + ' is in Inbox');
          same('at first', a, b, ['qa-ask', 'qa-runask']); assert.equal(b.rows['qa-run'].group, 'running'); assert.match(b.rows['qa-failed'].line, /Didn’t finish/);
          // opened and read: a decision stays, a result stays without one
          for (const k of ['qa-ask', 'qa-trip']) { await tapAt(`.ch-pjr[data-pjthread="${k}"]`); await wait(thread, t => t && !t.pj, k + ' opens'); await nap(900); await back(); await wait(thread, t => t?.pj, 'Back is the project'); await tab('threads'); }
          [a, b] = await read('opened'); same('after opening it', a, b, ['qa-ask', 'qa-runask']);
          // answered: the agent's next reply asks nothing; the row stays in Inbox
          for (const k of ['qa-ask', 'qa-runask']) { const t = threads[k]; delete t.attention; t.status = 'completed'; t.at = Date.now(); t.msgs.push(['user', 'The first one', 590], ['assistant', 'Booked.', 600]); }
          await wait(async () => (await inbox()).rows['qa-ask'], x => x === false, 'its row stays in Inbox and loses its dot');
          [a, b] = await read('answered'); assert.ok('qa-ask' in a.rows, 'its row is still in Inbox'); same('answered', a, b, []);
        } else if (NEEDS) {
          const ROW = '.ch-list [data-chopen="trip-lead"]';
          const inbox = async () => { for (let i = 0; i < 4 && !(await seen('.ch-list .ch-ppill[data-chpill="inbox"]').count()); i++) await back(); await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); await seen(ROW).first().waitFor(); };
          const shown = () => page.evaluate(() => { const P = [...document.querySelectorAll('.ch-pjp')].find(n => n.getClientRects().length); return { show: P?.dataset.pjshow || '', wide: !!P?.classList.contains('ch-pj-wide') }; });
          // yellow = the row's own Needs you mark, and the box was never told it is done
          const yellow = async () => ({ mark: await seen(ROW).first().evaluate(n => /needs/i.test((n.closest('.ch-ib-wrap') || n).outerHTML)), told: entry.writes.filter(x => /attention|done|handled/i.test(x.path)).length });
          const go = async (id, k) => { await home(); await tapAt(`.ch-pjc[data-chchan="${id}"]`); await wait(thread, t => t?.pj, id + ' opens'); await tab(k); };
          const asks = async what => { const t = await wait(thread, x => x?.pj && /Trip/.test(x.box), what + ': the project opens'), at = await shown(); (S.opened ||= []).push({ what, ...at, msgs: t.msgs }); assert.equal(at.show, 'chat', what + ': on Chat'); assert.ok(t.msgs.some(m => m.includes(ASK)), what + ': the question shows'); assert.ok(await seen('.ch-pjp .ch-compose textarea').count(), what + ': it can be answered there'); };
          await inbox(); S.before = await yellow(); assert.ok(S.before.mark, 'the row needs you'); await shot('n1-inbox');
          for (const [id, k] of [['trip', 'threads'], ['trip', 'notes'], ['research', 'threads']]) {
            const what = `after ${id}'s ${k}`;
            await go(id, k); if (!(await shown()).wide) assert.equal((await shown()).show, k); if (id === 'trip') await shot('n2-' + k);
            await inbox(); await tapAt(ROW); await shot(`n3-${id}-${k}`); await asks(what);
            await inbox(); assert.deepEqual(await yellow(), S.before, what + ': still yellow');
          }
          // the list beside the open project (desktop): the row of the page already open
          if (!phone) { await tapAt(ROW); await asks('open'); await tab('threads'); if (S.beside = await seen(ROW).count()) { await tapAt(ROW); await asks('its own page open on Threads'); } }
          // a thread's row opens that thread; Back from a thread opened in the Threads tab is that tab
          await inbox(); await tapAt('.ch-list [data-chopen="qa-trip"]'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Weather in Lisbon/.test(m)), 'the thread\'s own conversation');
          await go('trip', 'threads'); await tapAt('.ch-pjr[data-pjthread="qa-trip"]'); await wait(thread, t => t && !t.pj, 'the thread opens'); await back(); await wait(thread, t => t?.pj, 'Back is the project');
          if (!(await shown()).wide) assert.equal((await shown()).show, 'threads', 'Back from a thread is the Threads tab');
        } else if (HOLD) {
          const cdp = phone ? await context.newCDPSession(page) : null, touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
          const ROW = sid => `.ch-pjr[data-pjthread="${sid}"]`, sheets = () => page.locator('.ch-sheet').count();
          const at = async sel => { const n = seen(sel).first(); await n.evaluate(e => e.scrollIntoView({ block: 'center' })); await nap(250); const b = await n.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
          const press = async (sel, ms = 900) => { const p = await at(sel); await touch('touchStart', p.x, p.y); await nap(ms); await touch('touchEnd'); await nap(500); };
          const menu = () => page.evaluate(() => [...document.querySelectorAll('.ch-sheet .ch-sheet-b button')].filter(n => n.getClientRects().length).map(n => n.innerText.trim()));
          const shut = async () => { await page.keyboard.press('Escape'); await nap(300); assert.equal(await sheets(), 0, 'Back closes the menu'); };
          const moves = () => entry.writes.filter(x => x.path === '/wizard/v1/channels/membership' && !/-lead$/.test(x.body.sessionId)).map(x => x.body), ids = () => page.evaluate(() => [...document.querySelectorAll('.ch-pjr')].filter(n => n.getClientRects().length).map(n => n.dataset.pjthread));
          const threadsOf = async id => { await home(); await tapAt(`.ch-pjc[data-chchan="${id}"]`); await wait(thread, t => t?.pj, id + ' opens'); await tab('threads'); await seen('.ch-pjr').first().waitFor(); };
          if (!phone) {
            // (wizard-ux#3384) right-click and Shift+F10 open the chat's own menu; a left press, short or slow, opens the chat
            const right = hold, here = async () => { const t = await thread(); return [t?.pj, t?.title, t?.box]; }, page1 = async () => assert.ok((await thread())?.pj, 'still on the project');
            const keep = n => assert.equal(entry.writes.slice(n).filter(x => !/thread-seen|channels\/read/.test(x.path)).length, 0, 'nothing was changed');
            if (AIAPPS) { await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); await right('.ch-list [data-chopen="qa-trip"]'); S.inbox = await menu(); await shot('h0-inbox'); await shut(); } // (the Desks view has no Inbox tab)
            await threadsOf('trip'); const words = (await thread()).wide ? 'half a thought' : ''; if (words) await seen('.ch-pjp .ch-compose textarea').fill(words); const was = await here(); let n = entry.writes.length; await shot('h1-threads');
            await right(ROW('qa-trip')); await shot('h2-menu'); S.menu = await menu(); if (S.inbox) assert.deepEqual(S.menu, S.inbox, 'the same menu as in Inbox'); assert.ok(S.menu.some(x => /^Remove from project · .*Trip/.test(x)) && S.menu.includes('Move to project…'), S.menu.join(' | ')); assert.deepEqual(await here(), was, 'the chat did not open');
            await shut(); assert.equal(await page.evaluate(() => document.activeElement?.dataset.pjthread), 'qa-trip', 'Escape returns to the row'); keep(n); assert.deepEqual(await here(), was);
            await page.keyboard.press('Shift+F10'); await nap(400); assert.deepEqual(await menu(), S.menu, 'Shift+F10 opens it'); await shot('h3-keys');
            // a click outside: beside the menu in the pane, and on the list next to it
            const top = await seen('.ch-sheet').evaluate(n => { const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 12 }; }); await page.mouse.click(top.x, top.y); await nap(400); assert.equal(await sheets(), 0, 'a click outside closes it'); keep(n); assert.deepEqual(await here(), was);
            if (await seen('.ch-list').count()) { await right(ROW('qa-trip')); const l = await seen('.ch-list .ch-pjc[data-chchan="stoics"]').first().boundingBox(); await page.mouse.click(l.x + l.width / 2, l.y + l.height / 2); await nap(600); await shot('h3-beside'); assert.equal(await sheets(), 0, 'so does a click on a card in the list beside it'); assert.deepEqual(await here(), was, 'which opens nothing'); keep(n);
              await page.mouse.click(l.x + l.width / 2, l.y + l.height / 2); await wait(thread, t => t?.pj && /Stoics/.test(t.title), 'the next click opens that project'); await threadsOf('trip'); }
            await page.evaluate(() => { const f = document.createElement('iframe'); f.id = 'qa-app'; f.style.cssText = 'position:fixed;left:0;top:0;width:60px;height:60px;z-index:9999'; f.srcdoc = '<button>app</button>'; document.body.append(f); }); await nap(300);
            await right(ROW('qa-trip')); assert.equal(await sheets(), 1); await page.mouse.click(30, 50); await nap(400); assert.equal(await sheets(), 0, 'and a click in an app\'s own frame'); await page.evaluate(() => document.getElementById('qa-app').remove()); assert.deepEqual(await here(), was);
            if (words) assert.equal(await seen('.ch-pjp .ch-compose textarea').inputValue(), words, 'the words in the message box stay');
            for (const ms of [30, 900]) { const p = await at(ROW('qa-trip')); await page.mouse.move(p.x, p.y); await page.mouse.down(); await nap(ms); await page.mouse.up(); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Weather in Lisbon/.test(m)), `a left press of ${ms} ms opens the chat`); assert.equal(await sheets(), 0); await threadsOf('trip'); }
            // it acts on the row, not on the project's own conversation; the page follows at once
            await right(ROW('qa-trip')); const open = await menu(); assert.ok(open.length, 'the menu'); await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); return window.WizLive.refresh?.(); }); await nap(700); assert.deepEqual(await menu(), open, 'a repaint keeps the menu');
            await tapAt('.ch-sheet [data-rsspace]'); assert.deepEqual(moves(), [{ sessionId: 'qa-trip', channelId: null, agent: 'hermes' }]); await wait(ids, l => l.length && !l.includes('qa-trip') && l.includes('qa-both'), 'out of Threads'); await page1(); await shot('h4-removed');
            await right(ROW('qa-both')); await tapAt('.ch-sheet [data-rsrename]'); S.rename = await seen('.ch-rename input').inputValue(); assert.match(S.rename, /^Hotel near/, 'Rename is for the clicked chat'); await shot('h4-rename'); await shut();
            await right(ROW('qa-both')); await tapAt('.ch-sheet [data-rsspacepicker]'); await seen('.ch-space-picker').waitFor(); await shot('h5-move'); await tapAt('[data-spspace="research"]'); assert.deepEqual(moves().at(-1), { sessionId: 'qa-both', channelId: 'research', agent: 'hermes' }); await wait(ids, l => l.length && !l.includes('qa-both'), 'moved out'); await page1();
            await right(ROW('qa-old1')); await tapAt('.ch-sheet [data-rsact="done"]'); await wait(() => page.evaluate(() => [window.WizLive.session('qa-old1')?.archived, window.WizLive.session('trip-lead')?.archived]), a => a[0] === true && !a[1], 'Archive puts away the clicked chat'); await page1();
            await threadsOf('research'); await wait(ids, l => l.includes('qa-both'), 'and in'); assert.ok((await others()).other.includes('qa-trip'), 'under Other'); await tapAt('.ch-list [data-chopen="qa-trip"]'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Weather in Lisbon/.test(m)) && t.msgs.some(m => /Sunny/.test(m)), 'its history is intact');
            await threadsOf('stoics'); await right(ROW('qa-stoic')); await tapAt('.ch-sheet [data-rsspace]'); assert.deepEqual(moves().at(-1), { sessionId: 'qa-stoic', channelId: null, agent: 'philosopher' }); await wait(async () => page.locator(ROW('qa-stoic')).count(), n => n === 0, 'out of the routed project');
            await threadsOf('trip'); n = entry.writes.length; await tapAt('[data-pjmenu="trip"]'); S.own = await menu(); await shot('h6-own-menu'); assert.ok(S.own.length && !S.own.some(x => /Remove from project/.test(x)), 'the project\'s own menu'); await shut(); keep(n);
          } else {
            // the menu Inbox gives this chat, to compare with
            await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); await press('.ch-list [data-chopen="qa-trip"]'); S.inbox = await menu(); await shot('h0-inbox'); await shut();
            await threadsOf('trip'); await shot('h1-threads'); await press(ROW('qa-trip')); await shot('h2-menu'); S.menu = await menu();
            assert.deepEqual(S.menu, S.inbox, 'the same menu as in Inbox'); assert.ok(S.menu.some(x => /^Remove from project · .*Trip/.test(x)) && S.menu.includes('Move to project…'), S.menu.join(' | ')); assert.equal(moves().length, 0, 'the lift picked nothing'); await shut();
            // wherever the finger lifts, just after the menu opened or long after: nothing is picked, no chat opens
            for (const ms of [490, 530, 600, 1200]) for (const y of [300, 480, 560, 640, 700, 760, 800]) {
              const sel = await page.evaluate(y => { const n = document.elementFromPoint(195, y)?.closest('.ch-pjr'); return n ? n.dataset.pjthread : ''; }, y); if (!sel) continue;
              const n = entry.writes.length; await touch('touchStart', 195, y); await nap(ms); await touch('touchEnd'); await nap(350);
              assert.equal((await menu()).length, S.menu.length, `held ${ms} ms at ${y}: the menu stays`); assert.equal(entry.writes.slice(n).filter(x => !/thread-seen/.test(x.path)).length, 0, `held ${ms} ms at ${y}: nothing picked`); (S.lifts ||= []).push([ms, y, sel]); await shut();
            }
            assert.ok(S.lifts.length >= 12, 'rows under the menu were held');
            // a scroll, a slow drag and a sideways finger open nothing
            const scrolled = () => page.evaluate(() => [...document.querySelectorAll('.ch-pjside')].find(n => n.getClientRects().length).scrollTop);
            const was = await scrolled(); await touch('touchStart', 195, 640); for (let i = 1; i <= 12; i++) { await touch('touchMove', 195, 640 - i * 20); await nap(70); } await nap(500); S.during = await sheets(); await touch('touchEnd'); await nap(400);
            assert.notEqual(await scrolled(), was, 'it scrolled'); assert.equal(S.during + await sheets(), 0, 'a scroll opens no menu'); assert.ok((await thread())?.pj, 'nor a chat');
            await page.evaluate(() => { [...document.querySelectorAll('.ch-pjside')].find(n => n.getClientRects().length).scrollTop = 0; }); const p = await at(ROW('qa-trip'));
            await touch('touchStart', p.x, p.y); for (let i = 1; i <= 8; i++) { await touch('touchMove', p.x - i * 14, p.y); await nap(40); } await nap(500); await touch('touchEnd'); await nap(400); assert.equal(await sheets(), 0, 'a sideways finger opens no menu'); assert.ok((await thread())?.pj);
            // the lists repaint under an open menu: it stays, and still works
            await press(ROW('qa-trip')); await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); return window.WizLive.refresh?.(); }); await nap(700); assert.equal((await menu()).length, S.menu.length, 'a repaint keeps the menu');
            await tapAt('.ch-sheet [data-rsspace]'); assert.deepEqual(moves().at(-1), { sessionId: 'qa-trip', channelId: null, agent: 'hermes' }); assert.equal(moves().length, 1);
            await wait(ids, l => l.length && !l.includes('qa-trip') && l.includes('qa-both'), 'out of Threads, the others stay'); await shot('h3-removed'); assert.ok((await thread())?.pj, 'still on the project');
            S.other = (await others()).other; assert.ok(S.other.includes('qa-trip'), 'under Other'); await shot('h4-other'); await tapAt('.ch-list [data-chopen="qa-trip"]'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Weather in Lisbon/.test(m)) && t.msgs.some(m => /Sunny/.test(m)), 'its history is intact');
            // Move to project
            await threadsOf('trip'); await press(ROW('qa-both')); await tapAt('.ch-sheet [data-rsspacepicker]'); await seen('.ch-space-picker').waitFor(); await shot('h5-move'); await tapAt('[data-spspace="research"]'); assert.deepEqual(moves().at(-1), { sessionId: 'qa-both', channelId: 'research', agent: 'hermes' });
            await wait(ids, l => l.length && !l.includes('qa-both'), 'moved out'); await threadsOf('research'); await wait(ids, l => l.includes('qa-both'), 'and in');
            // a tap still opens the chat, also right after a menu closed; Back is the project
            await press(ROW('qa-both')); await shut(); await tapAt(ROW('qa-both')); await wait(thread, t => t && !t.pj && t.msgs.some(m => /hotel near/.test(m)), 'a tap opens it'); await back(); await wait(thread, t => t?.pj && /Research/.test(t.box), 'Back is the project');
            // the menu's card opens it too
            await tab('threads'); await press(ROW('qa-both')); await tapAt('.ch-sheet .ch-peek'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /hotel near/.test(m)), 'the card opens it'); await back(); await wait(thread, t => t?.pj, 'Back is the project'); await tab('threads');
            // Archive shows on the page at once, not at the next list read
            await threadsOf('trip'); await press(ROW('qa-old1')); await tapAt('.ch-sheet [data-rsact="done"]'); S.archived = (await thread()).groups; await shot('h7-archived'); assert.ok(S.archived.some(g => /^Done ?1.*Trip note 2/.test(g)), S.archived.join(' | '));
            // a routed agent's project: that agent's chat
            await threadsOf('stoics'); await press(ROW('qa-stoic')); await shot('h6-routed'); assert.ok((await menu()).some(x => /^Remove from project · .*Stoics/.test(x))); await tapAt('.ch-sheet [data-rsspace]'); assert.deepEqual(moves().at(-1), { sessionId: 'qa-stoic', channelId: null, agent: 'philosopher' });
            await wait(async () => page.locator(ROW('qa-stoic')).count(), n => n === 0, 'out of the routed project'); assert.ok((await others()).other.includes('qa-stoic'), 'under Other'); await home();
            // the project's own menu, on its card and on its page, as before
            await press('.ch-pjc[data-chchan="trip"]'); S.project = await menu(); assert.ok(S.project.some(x => /What goes here/.test(x))); await shut();
          }
        } else if (DRAFTS) {
          const field = () => page.locator('.ch-thread .ch-compose textarea').filter({ visible: true }).first(), line = async () => (await seen('.ch-pjpick').count() ? seen('.ch-pjpick').innerText() : ''), box = async () => ({ ask: await field().getAttribute('placeholder'), words: await field().inputValue(), project: await line(), hello: await seen('.ch-pj-hello').count() ? await seen('.ch-pj-hello').innerText() : '' });
          const repaint = async () => { for (let i = 0; i < 3; i++) { await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); return window.WizLive.refresh?.(); }); await nap(400); } };
          const chats = () => entry.writes.filter(x => x.method === 'POST' && x.path === '/wizard/hermes/api/sessions').map(x => x.body.id).filter(x => !/-lead$/.test(x)), joined = (sid, id) => assert.ok(entry.writes.some(y => y.path === '/wizard/v1/channels/membership' && y.body.sessionId === sid && y.body.channelId === id), sid + ' is in ' + id);
          const who = r => r.agent.replace(/^hermes$/, ''), sent = async (n, what) => { await wait(async () => entry.runs, x => x.length === n + 1, what); return entry.runs[n]; };
          const page1 = async id => { await home(); await tapAt(`.ch-pjc[data-chchan="${id}"]`); await wait(thread, t => t?.pj, id + ' opens'); await tab('threads'); };
          const open = async id => { await page1(id); await tapAt('[data-pjchat]'); await seen('.ch-pj-hello').filter({ hasText: 'New chat in' }).waitFor(); };
          const send = async () => { if (phone) await tapAt('#orbWrap'); else await page.evaluate(() => { void window.__wux.talk('send'); }); };
          for (const [id, name, agent, label] of [['trip', /Trip/, '', 'Wizard'], ['stoics', /Stoics/, 'philosopher', 'Philosopher']]) {
            // typed, with the lists repainting under it
            await open(id); await field().fill('typed one'); const was = await box(); assert.match(was.ask, new RegExp(label)); assert.match(was.hello, name); if (!agent) assert.match(was.project, name);
            await repaint(); assert.deepEqual(await box(), was, id + ': a repaint changes nothing'); await shot('d1-' + id);
            let n = entry.runs.length; await tapAt('.ch-compose .ch-send'); let r = await sent(n, 'sent'); assert.equal(who(r), agent, id + ': typed, its agent'); joined(r.session, id);
            // spoken: he records, leaves for elsewhere, the lists repaint, then he sends
            await nap(1200); await open(id); await tapAt('.ch-thread [data-chmic]'); await nap(1200); await field().fill('typed two'); await nap(400);
            if (!agent) { await tapAt('[data-pjpick]'); assert.equal(await seen('[data-pjset]').count(), 0, 'the project stays put under a recording'); }
            if (phone) await home(); else { await others(); await tapAt('.ch-list [data-chopen="qa-none"]'); } await repaint(); await shot('d2-' + id); n = entry.runs.length; await send();
            r = S['voice-' + id] = await sent(n, id + ': the voice note is sent'); assert.equal(who(r), agent, id + ': spoken, its agent'); assert.match(r.input, /typed two[\s\S]*said aloud/); joined(r.session, id); await nap(1500);
          }
          assert.equal(chats().length, 4, 'a chat each'); assert.equal(new Set(entry.runs.map(r => r.session)).size, 4);
          // recorded in one project's new chat, sent while another agent's is open: each keeps its own words
          await open('trip'); await tapAt('.ch-thread [data-chmic]'); await nap(1200); await field().fill('words for trip'); await nap(400);
          await open('stoics'); await field().fill('words for stoics'); await nap(400); let k = entry.runs.length; await send();
          S.cross = await sent(k, 'sent from elsewhere'); assert.equal(who(S.cross), ''); assert.match(S.cross.input, /words for trip[\s\S]*said aloud/); assert.doesNotMatch(S.cross.input, /stoics/); joined(S.cross.session, 'trip'); await nap(800);
          // words left in a new chat: under Draft in its project, one tap from going on; the next New chat is empty
          await page1('stoics'); S.draft = await thread(); await shot('d3-draft'); assert.ok(S.draft.groups.some(g => /^Draft ?1.*words for stoics/.test(g)), S.draft.groups.join(' | ')); assert.doesNotMatch(S.draft.words, /words for trip/);
          await tapAt('[data-pjchat]'); await wait(box, b => b.words === '' && /Stoics/.test(b.hello), 'an empty new chat'); await page1('stoics'); await tapAt('.ch-pjg[data-pjgroup="draft"] .ch-pjr'); await wait(box, b => b.words === 'words for stoics', 'the words are there');
          // ... after a reload too, and sent from there they go to that project's agent
          await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1200);
          if (!await seen('.ch-list, .ch-thread').count()) { if (phone) await tapAt('.sec-tile[data-sec="chats"]'); else await page.evaluate(() => window.__wux?.openChatsList?.()); await nap(900); }
          await page1('stoics'); await tapAt('.ch-pjg[data-pjgroup="draft"] .ch-pjr'); await wait(box, b => b.words === 'words for stoics', 'the words are there after a reload'); k = entry.runs.length; await tapAt('.ch-compose .ch-send');
          S.reloaded = await sent(k, 'sent after a reload'); assert.equal(who(S.reloaded), 'philosopher'); joined(S.reloaded.session, 'stoics'); await nap(1200);
          // a one-off (Project: None) moved into a project with its words, and back out
          await home(); await page.evaluate(() => [...document.querySelectorAll('[data-chnew], .aad-new')].find(n => n.getClientRects().length).click());
          await wait(line, t => /None/.test(t), 'a new chat is a one-off'); await field().fill('plan the garden'); await nap(300);
          const pick = async id => { await tapAt('[data-pjpick]'); await tapAt(`[data-pjset="${id}"]`); }; await pick('trip'); await wait(box, b => /Trip/.test(b.project) && b.words === 'plan the garden', 'moved with its words'); await shot('d4-picked');
          await pick(''); await wait(box, b => /None/.test(b.project) && b.words === 'plan the garden', 'and back');
          k = entry.runs.length; const m = entry.writes.filter(x => /membership/.test(x.path)).length; await tapAt('.ch-compose .ch-send'); S.oneoff = await sent(k, 'the one-off is sent'); assert.equal(who(S.oneoff), ''); await nap(800); assert.equal(entry.writes.filter(x => /membership/.test(x.path)).length, m, 'filed nowhere');
          // Stop before a project's first message reaches the box: its words are back in that same chat
          if (!phone) for (const [id, agent] of [['trip', ''], ['stoics', 'philosopher']]) {
            await open(id); await field().fill('stop me ' + id); entry.down = true; await tapAt('.ch-compose .ch-send'); await seen('[data-chstop]').waitFor(); await tapAt('[data-chstop]');
            await wait(box, b => b.words === 'stop me ' + id, 'the words are back'); await shot('d5-stopped-' + id); entry.down = false; await nap(1500); k = entry.runs.length; await tapAt('.ch-compose .ch-send');
            const r = await sent(k, 'sent again'); assert.equal(who(r), agent); joined(r.session, id); await nap(1200);
          }
          await home(); await repaint(); await shot('d6-home'); S.end = await others(); assert.deepEqual(S.end.other.slice().sort(), ['qa-none', S.oneoff.session].sort(), 'only the one-offs are under Other');
        } else {
          // ---- no project yet
          S.zero = await list(); await shot('1-zero'); await fits('zero');
          assert.equal(S.zero.title, 'Projects', 'Chats opens on Projects'); assert.equal(S.zero.first, 'New project', 'New project is the first thing');
          assert.deepEqual([S.zero.other, S.zero.heading], [[], false], 'the one-off chat is not on it (issue 3380)');
          assert.match(await seen('.ch-pj-teach').first().innerText(), /one chat to talk to, its own instructions and memory/);
          await tapAt('[data-pjnew]'); await seen('.ch-pj-form').waitFor(); await fits('sheet');
          assert.ok(await page.locator('.ch-pj-go').isDisabled(), 'no name yet: nothing to create');
          await page.locator('.ch-pj-form [name="name"]').fill('Garden redesign'); await page.locator('.ch-pj-form [name="about"]').fill('Redo the back garden by May. Budget 3000 euros.');
          await shot('2-new-project'); await tapAt('.ch-pj-go');
          S.landed = await wait(thread, t => t?.pj && /report back|reports back/.test(t.words), 'Create lands in the project'); await shot('3-landed'); await fits('landed');
          const made = entry.writes.filter(x => x.method === 'POST' && x.path === '/wizard/hermes/api/sessions'), sid = made[0]?.body?.id;
          assert.equal(made.length, 1); assert.match(S.landed.title, /Garden redesign/); assert.match(S.landed.box, /^Message Garden redesign$/); assert.doesNotMatch(S.landed.words, /Coordinator|folder|channel|Untitled/i);
          assert.deepEqual(patches(), [{ id: 'pj1', note: 'Redo the back garden by May. Budget 3000 euros.', noteWas: '' }, { id: 'pj1', claimCoordinator: sid }], 'what it is about is its instructions');
          if (!phone && AIAPPS && !NARROW) assert.ok(S.landed.wide, 'the panel sits beside the conversation');
          // ---- one project: talk to it
          await page.locator('.ch-pjp .ch-compose textarea').fill('Find three low upkeep plants'); await tapAt('.ch-pjp .ch-compose .ch-send');
          await wait(async () => entry.runs, x => x.length === 1, 'the message is sent'); assert.equal(entry.runs[0].session, sid, 'to the project\'s own chat');
          await nap(1500); if (phone && await seen('.ch-pjh').count()) await tapAt('.ch-pjc'); // (Send and go: back on the home)
          await wait(thread, t => t?.msgs.some(m => /low upkeep plants/.test(m)), 'the message shows in the project'); await shot('4-talked');
          // its instructions, in place; another device saved its memory meanwhile
          await tab('notes'); S.notes = await thread(); assert.match(S.notes.words, /Redo the back garden by May/); await shot('5-instructions');
          CH.pj1.note = 'Redo the back garden by May. Budget 3000 euros.\n\n## Memory\nThe soil is clay.';
          await tapAt('.ch-pjn[data-pjpart="instructions"] header [data-pjedit]'); await page.locator('[data-pjtext]').fill('Redo the back garden by June.'); await shot('6-editing');
          await tapAt('[data-pjsave]'); await wait(async () => patches(), x => x.length === 3, 'one save');
          assert.deepEqual(patches().at(-1), { id: 'pj1', note: 'Redo the back garden by June.\n\n## Memory\nThe soil is clay.', noteWas: 'Redo the back garden by May. Budget 3000 euros.\n\n## Memory\nThe soil is clay.' }, 'the memory another device saved is kept');
          await wait(thread, t => /back garden by June/.test(t.words) && /soil is clay/.test(t.words), 'both parts show'); assert.equal(await page.locator('[data-pjtext]').count(), 0, 'the editor closed');
          await tab('chat');
          S.one = await home(); await shot('7-one'); assert.equal(S.one.cards.length, 1); assert.match(S.one.cards[0], /Garden redesign/); assert.doesNotMatch(S.one.cards[0], /Redo the back garden/, 'its description stays inside the project (issue 3368)');
          // ---- three projects, with threads in every state
          CH.trip = { ...structuredClone(CHANNELS[0]), note: 'Lisbon in April, by train where possible.' }; CH.research = structuredClone(CHANNELS[1]); Object.assign(threads, fresh());
          await page.evaluate(() => { window.WizLive.chanStore.fresh(); window.WizLive.chanStore.pull(); return window.WizLive.refresh?.(); });
          S.three = await wait(list, l => l.cards.length === 3 && l.cards.some(c => /running/.test(c)), 'three cards'); await nap(500); await shot('8-three'); await fits('three');
          const trip = S.three.cards.find(c => /^\W*Trip/.test(c)); assert.match(trip, /3 chats · 1 running$/); assert.doesNotMatch(trip, /Lisbon in April/);
          await tapAt('.ch-pjc[data-chchan="trip"]'); await wait(thread, t => t?.pj && /Trip/.test(t.box), 'Trip opens');
          await tab('threads'); S.trip = await wait(thread, t => t.groups.length === 2, 'its threads'); await shot('9-threads'); await fits('threads');
          assert.match(S.trip.groups[0], /^Running ?1.*Booking the flights/); assert.match(S.trip.groups[1], /^Done ?2/);
          await tapAt('.ch-pjr[data-pjthread="qa-run"]'); await wait(thread, t => t && !t.pj && t.msgs.some(m => /Book the flights/.test(m)), 'the thread opens'); await shot('10-thread');
          await back(); await wait(thread, t => t?.pj && /Trip/.test(t.box), 'Back is the project');
          // a chat started in the project joins it, and Back from it is the project
          await tab('threads'); await tapAt('[data-pjchat]'); await seen('.ch-pjpick').waitFor(); await shot('11-new-chat'); await fits('new chat');
          assert.match(await seen('.ch-pjpick').innerText(), /Project:?\s*✈️ Trip/);
          await tapAt('[data-pjpick]'); await seen('[data-pjset]').first().waitFor(); await shot('12-pick');
          assert.equal(await seen('[data-pjset]').count(), 4, 'None and the three projects'); await tapAt('[data-pjset="research"]'); assert.match(await seen('.ch-pjpick').innerText(), /Research/);
          await page.locator('.ch-compose textarea').filter({ visible: true }).fill('Compare two chairs'); await tapAt('.ch-compose .ch-send');
          await wait(async () => entry.runs, x => x.length === 2, 'sent'); const nid = entry.runs[1].session;
          await wait(async () => entry.writes, x => x.some(y => y.path === '/wizard/v1/channels/membership' && y.body.sessionId === nid && y.body.channelId === 'research'), 'the new chat joins the picked project');
          // a one-off chat moves to a project from its menu
          assert.equal((await others()).other.join(), 'qa-none', 'the new chat is in Research, not under Other'); await hold('.ch-list [data-chopen="qa-none"]'); await shot('13-menu');
          await tapAt('.ch-sheet [data-rsspacepicker]'); await seen('.ch-space-picker').waitFor(); assert.match(await seen('.ch-space-picker').innerText(), /Move to project/); await tapAt('[data-spspace="trip"]');
          await wait(async () => entry.writes, x => x.some(y => y.path === '/wizard/v1/channels/membership' && y.body.sessionId === 'qa-none' && y.body.channelId === 'trip'), 'moved'); await home();
          await hold('.ch-pjc[data-chchan="trip"]'); S.sheet = await seen('.ch-sheet').innerText(); await shot('14-project-menu'); assert.match(S.sheet, /What goes here/);
          await tapAt('.ch-sheet [data-rschcovers]'); await nap(500); S.covers = await seen('.ch-covers').innerText(); await shot('18-what-goes-here'); assert.match(S.covers, /go into this project/); assert.match(S.covers, /Learned from your projects/); assert.doesNotMatch(S.covers, /folder|channel/i); await tapAt('.ch-covers [data-rncancel]'); await hold('.ch-pjc[data-chchan="trip"]'); assert.match(S.sheet, /Archive project/); assert.doesNotMatch(S.sheet, /channel|folder/i); await page.keyboard.press('Escape'); await nap(400);
          // archived from its own page: back on the home, folded under Archived projects, one tap from coming back
          await tapAt('.ch-pjc[data-chchan="research"]'); await wait(thread, t => t?.pj && /Research/.test(t.box), 'Research opens');
          await tapAt('[data-pjmenu]'); await seen('.ch-sheet [data-rscharch]').waitFor(); await shot('17-page-menu'); await tapAt('.ch-sheet [data-rscharch]'); await wait(list, l => l.cards.length === 2, 'archived: its card is gone'); assert.equal(await seen('.ch-pjp').count(), 0, 'its page closed');
          await tapAt('[data-chchanarch]'); await seen('[data-pjrestore="research"]').waitFor(); await shot('16-archived'); await fits('archived');
          await tapAt('[data-pjrestore="research"]'); await wait(list, l => l.cards.length === 3, 'restored'); assert.equal(await seen('[data-chchanarch]').count(), 0);
          // Inbox and Sent stay one tap away, as they were
          if (phone || AIAPPS) { await tapAt('.ch-list .ch-ppill[data-chpill="inbox"]'); S.inbox = await list(); await shot('15-inbox'); assert.equal(S.inbox.title, 'Inbox'); assert.deepEqual(S.inbox.pills.map(x => x.replace(/\d+$/, '')), ['Projects', 'Inbox', 'Sent']); }
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
