/* Looks (wizard-ux issue 3044, switch wizard/looks, off by default): whole-window Looks in a sandboxed frame.
 *
 * Classic is the shell itself, never a frame. Any other Look is one full-window iframe, sandbox="allow-scripts" only (no
 * allow-same-origin: an opaque origin, no cookies, no storage, no reach into the shell, its app frames or the agent APIs)
 * over the shell. Its files are served with the Look CSP (no network, no frames): built-in Looks from web/looks/<id>/
 * (nginx, packaging/look-static.conf), the owner's and his agent's from Files Look/looks/<id>/ (the Agent Service,
 * GET /wizard/v1/looks and /wizard/v1/looks/<id>/<file>). A Look reaches Wizard only through postMessage
 * { api: 'wizard.look/1', id, op, args }; the shell answers { api, id, ok, result | error } and pushes { api, event, data }.
 * Every op is checked against the Look's look.json `permissions` (OPS below is the one table: the gate, the plain words
 * Settings shows before an owner's own Look runs, and docs/LOOKS.md, written by tools/build-looks-doc.mjs).
 * Opening a chat, an app, the composer, voice or Settings is the shell's own path: the Look steps aside (the shell shows
 * the real thread, app or Settings, in the Look's own `theme` colours) and comes back by itself once that is closed
 * (×, Back, Esc, swipe: whatever closes it). The Look never sees message text without chats.read.
 * One chat list and one app switcher (try-wizard issue 450): a Look that draws the owner's chats (chats.list with
 * chats.open) or his apps (apps.list with apps.open) brings its own, so what it opens shows only that chat or app:
 * <html data-look-own="chats apps"> tells every layout to leave out its own chat list or app switcher while the Look
 * has stepped aside (data-look-away). A Look without them keeps Classic's.
 *
 * Way out (wizard-ux issue 3095): the shell draws its own Settings cog over every Look; Settings › Look lists Classic
 * first, in exactly the place Classic has its cog (measured from the shell under the Look): top right of Home on a phone
 * (wizard-ux issue 3174), the top bar on a desktop. The shell also draws its own Home: bottom left on a phone, where
 * Classic's Home tab is (wizard-messenger issue 905), right beside the cog on a desktop. Home
 * pushes { event: 'home' } so the Look shows its main view again (look-api.js scrolls it to the top by itself). A long press
 * on the cog, or ?look=classic, shows Classic for this load. A Look must run on both the phone and the desktop
 * (look.json `shells` lists both) or it is not listed. No `ready` within 5 s, 3 errors in 60 s, or the frame navigating
 * away: Classic for this load with a one-line notice naming the Look; the choice is kept, so a fixed Look comes back
 * on the next load.
 * The choice (and the Look's options) syncs per owner through core/look-sync.js (`look` in Pages/wizard-look/look.json).
 * Built-in Looks need no tap. An owner's Look needs one Turn on tap per device for its exact folder hash.
 *
 * With the switch off nothing here mounts, registers or fetches: Settings and boot are as they were.
 * Classic's Home cards (wizard-ux issue 3204): system.*, ai.*, status.counts, notifications.*, updates.* and
 * settings.open, read-only and each behind its own permission, answered field by field (systemOf, aiOf, notesOf, ...).
 * Drafts (wizard-ux issue 3217): drafts.list / drafts.watch / drafts.open (permission drafts.read), the unsent drafts
 * Classic's Inbox shows (its Drafts section and the draft marks on chat rows), without their words unless chats.read.
 * Inbox or Sent (wizard-ux issue 3271): each chats.list row's `place` is where Classic's own lists put the chat
 * (WizCore.chatPlaceWord); every Look draws Inbox and Working and keeps Sent behind one button (look-api.js sent.mount).
 *   WosLooks: { API, SWITCH, OPS, PERMS, ownOf(look), on, list(), chosen, active, choose(id, options?), adopt(v), consent(look),
 *               handle(op, args, ctx), chatRows(sessions, live, perms), words(perms), settle() } */
(() => {
  'use strict';
  const API = 'wizard.look/1', SWITCH = 'wizard/looks', CLASSIC = 'classic';
  const STORE = 'wos.look.v1', CONSENT = 'wos.look.consent.v1', OWN_URL = '/wizard/v1/looks';
  const READY_MS = 5000, ERRORS = 3, ERROR_WINDOW = 60000, LONG_PRESS = 650, CLOSE_SETTLE_MS = 120;
  const COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9., %]{5,40}\))$/;
  const LOOK_ID = /^[a-z0-9][a-z0-9-]{0,47}$/, OPT_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isDoc = typeof document !== 'undefined';

  // settings.open pages: the names a Look may use, and the Settings page (or deep link) each opens. Nothing else opens.
  const SETTINGS_PAGES = Object.freeze({ look: 'appearance', updates: 'updates', network: 'network', ai: 'ai', notifications: 'notifications',
    storage: 'storage', resources: 'usage', about: 'about', chats: 'chats', voice: 'voice', devices: 'phones', privacy: 'privacy', connections: 'connections' });
  /* The Look API, version 1. perm: the look.json permission the op needs (null: every Look may). */
  const OPS = Object.freeze([
    { op: 'ready', perm: null, args: '', returns: '{ look, shell }', does: 'Say the Look has drawn. Send it within 5 seconds of loading, or Wizard shows Classic for this load.' },
    { op: 'error', perm: null, args: '{ message }', returns: 'true', does: 'Report an uncaught error (look-api.js sends them for you). Three in a minute and Wizard shows Classic for this load.' },
    { op: 'chats.list', perm: 'chats.list', args: '', returns: '[{ id, title, status, place, unread, time }]', does: 'The owner\'s chats, newest first: status is ready, working, needs-you or snoozed; place is inbox or sent, exactly as Classic\'s own list places the chat (show inbox and working chats on the main screen, sent ones behind one button: `WizardLook.sent.mount`); time is ms since 1970. No message text (with chats.read each row also has `last`).' },
    { op: 'chats.watch', perm: 'chats.watch', args: '', returns: 'true', does: 'From now on the shell pushes { event: "chats", data: rows } whenever the chats change (rows as chats.list).' },
    { op: 'chats.open', perm: 'chats.open', args: '{ id, anchor? }', returns: 'true', does: 'The shell opens the real thread in its own window over the Look, placed and styled by look.json `windows`; anchor { x, y } (the tapped spot) makes it grow from there. The Look does not see it.' },
    { op: 'compose.open', perm: 'compose.open', args: '{ text? }', returns: 'true', does: 'The shell opens its composer with the text as an unsent draft. The Look never sends.' },
    { op: 'apps.list', perm: 'apps.list', args: '', returns: '[{ id, name, icon, badge, open }]', does: 'The owner\'s apps; icon is a URL on this Wizard, badge a short count or empty, open true while the app has a window (on any desk).' },
    { op: 'apps.watch', perm: 'apps.list', args: '', returns: 'true', does: 'From now on the shell pushes { event: "apps", data: rows } when the apps change (an app opens or closes; a badge that changed rides along with the next push; rows as apps.list), at most about twice a second.' },
    { op: 'apps.open', perm: 'apps.open', args: '{ id, anchor? }', returns: 'true', does: 'The shell opens the real app window over the Look (placed as chats.open). The Look never gets the app frame.' },
    { op: 'voice.start', perm: 'voice.start', args: '', returns: 'true', does: 'Starts the shell\'s own talk / command path (the orb), over the Look.' },
    { op: 'options.get', perm: null, args: '', returns: '{ <option id>: value }', does: 'This Look\'s options as the owner set them in Settings › Look (defaults filled in). Pushed again as { event: "options" } on change.' },
    { op: 'theme.get', perm: null, args: '', returns: '{ skin, mode, colors: { bg, ink, accent, line }, wallpaper, wallpapers }', does: 'The owner\'s skin and colours, to match them if the Look wants to; wallpaper is his wallpaper as an image URL on this Wizard (\'\' when it is not a picture) and wallpapers are Wizard\'s own scenes.' },
    { op: 'key', perm: null, args: '{ type, key, code, alt, shift, ctrl, meta, repeat }', returns: 'true', does: 'look-api.js sends this for you: a keydown or keyup with ⌥ (Option / Alt) held, so Wizard\'s own ⌥ keys work while the Look has the keyboard, exactly as in Classic (⌥ held shows the keys of Home and Settings). A key the Look handles itself (it calls preventDefault) stays the Look\'s; plain keys never leave it. Only keys that open or move: ⌥N (needs compose.open), ⌥K (chats.list), ⌥↓ ⌥↑ (chats.open), ⌥O ⌥A ⌥Space ⌥1-0 (apps.open) and the window keys; keys that speak or act on a chat never cross.' },
    { op: 'look.exit', perm: null, args: '', returns: 'true', does: 'Back to Classic (the owner\'s choice becomes Classic).' },
    // Classic's Home cards for a Look (wizard-ux issue 3204): read-only, each field copied by name (SERIALIZE below).
    { op: 'status.counts', perm: 'chats.list', args: '', returns: '{ ready, working, needs_you, snoozed, inbox, sent }', does: 'How many of the owner\'s chats are in each state (the rows chats.list gives, counted), and how many are in his Inbox and in Sent (a working chat counts in neither).' },
    { op: 'system.get', perm: 'system.read', args: '', returns: '{ cpu, memory, disk: { usedPct, freeGB, totalGB }, warnings: [{ level, text, open }], machines: [{ name, role, online }], at }', does: 'The server reading Home\'s Server card shows: cpu and memory are percent used (null when unknown), warnings are what Home flags (level warn or error; open is the Settings page to pass to settings.open), machines are the computers the Wizard runs work on, as Home names them. No addresses, paths or processes. at is ms since 1970 (0: no reading yet).' },
    { op: 'system.watch', perm: 'system.read', args: '', returns: 'true', does: 'From now on the shell pushes { event: "system", data } (data as system.get) when the reading changes, at most once every 2 seconds.' },
    { op: 'ai.usage', perm: 'ai.read', args: '', returns: '[{ provider, service, account_label, used_pct, unlimited, state, resets_at, at }]', does: 'Each AI subscription as Home\'s AI card shows it: used_pct is the share of this week\'s limit used (null when unknown), unlimited is true with no weekly limit, state is ok, stale (Home shows it as the last known reading), unavailable or signed-out, resets_at and at are ms since 1970 (0: unknown). account_label is the name Home shows; never a key, token or full address.' },
    { op: 'ai.watch', perm: 'ai.read', args: '', returns: 'true', does: 'From now on the shell pushes { event: "ai", data } (data as ai.usage) when it changes, at most once every 2 seconds.' },
    { op: 'notifications.list', perm: 'notifications.read', args: '', returns: '[{ key, app, title, time, priority }]', does: 'The notifications waiting in the owner\'s Chats, newest first: the title only (never the message), app is the app it came from (\'\' for Wizard\'s own), priority 1 to 5.' },
    { op: 'notifications.watch', perm: 'notifications.read', args: '', returns: 'true', does: 'From now on the shell pushes { event: "notifications", data } (rows as notifications.list) when they change, at most once every 2 seconds.' },
    { op: 'notifications.open', perm: 'notifications.read', args: '{ key }', returns: 'true', does: 'The shell opens that notification the way its Chats row does, over the Look. The Look does not see it.' },
    { op: 'drafts.list', perm: 'drafts.read', args: '', returns: '[{ id, chat_id, title, time }]', does: 'The unsent drafts Classic\'s Inbox shows, newest first: a new chat\'s draft (chat_id \'\', title \'New chat\') and a draft in a chat (chat_id that chat\'s id, title its title). Never the words (with chats.read each row also has `text`).' },
    { op: 'drafts.watch', perm: 'drafts.read', args: '', returns: 'true', does: 'From now on the shell pushes { event: "drafts", data } (rows as drafts.list) when they change, at most once every 2 seconds.' },
    { op: 'drafts.open', perm: 'drafts.read', args: '{ id }', returns: 'true', does: 'The shell opens that draft over the Look the way Classic\'s Inbox does: its chat with the words in the composer, or the new chat holding them. The Look does not see it.' },
    { op: 'updates.get', perm: 'system.read', args: '', returns: '{ available, version, latest, channel }', does: 'Whether a WizardOS update is waiting: version is the one installed, latest the newest on this box\'s channel (everyone or testers; \'\' when unknown).' },
    { op: 'updates.open', perm: 'system.read', args: '', returns: 'true', does: 'The shell opens Settings › About & updates over the Look. The owner installs from there; a Look never does.' },
    { op: 'settings.open', perm: null, args: '{ page? }', returns: 'true', does: 'The shell opens its Settings over the Look, at a page when one is named: ' + Object.keys(SETTINGS_PAGES).join(', ') + '.' },
  ].map(Object.freeze));
  // Permissions a look.json may ask for, in the plain words Settings shows before an owner's own Look runs.
  const PERMS = Object.freeze({
    'chats.list': 'See your chat titles and whether each is working, ready or needs you',
    'chats.watch': 'Notice when your chats change',
    'chats.read': 'Can read your chats',
    'chats.open': 'Open a chat for you',
    'compose.open': 'Start a message for you to check and send',
    'apps.list': 'See which apps you have',
    'apps.open': 'Open your apps',
    'voice.start': 'Start talking to Wizard',
    'system.read': 'See your server\'s CPU, memory, disk and machine status, and whether an update is waiting',
    'ai.read': 'See how much of your AI plans you have used this week',
    'notifications.read': 'See the titles of the notifications waiting in your Chats',
    'drafts.read': 'See that you have unsent drafts and which chat each is in (not what they say)',
  });
  const words = perms => (Array.isArray(perms) ? perms : []).filter(p => Object.hasOwn(PERMS, p)).map(p => PERMS[p]);
  // What a Look brings its own of (try-wizard issue 450): 'chats' when it lists and opens chats, 'apps' when it lists and
  // opens apps. The shell leaves its own chat list / app switcher out of what the Look opens.
  const ownOf = look => { const p = Array.isArray(look?.permissions) ? look.permissions : []; return ['chats', 'apps'].filter(k => p.includes(k + '.list') && p.includes(k + '.open')); };

  /* look.json `windows` (wizard-ux issue 3127): how the shell's own windows look and where they sit while the Look is
   * worn (a chat, the composer, an app, Settings opened from it). One table: windowsOf() keeps only these keys and
   * values, paintTheme() turns them into rules scoped to html[data-look="<id>"], and docs/LOOKS.md lists them. A Look
   * never sends CSS or selectors; anything else is dropped. */
  const PLACES = ['full', 'center-card', 'side-left', 'side-right', 'sheet'];
  const shade = p => `color-mix(in srgb, black ${p}%, transparent)`;
  const SHADOWS = Object.freeze({ none: 'none', soft: `0 18px 48px ${shade(35)}`, deep: `0 30px 90px ${shade(60)}`, pixel: `6px 6px 0 ${shade(55)}`, glow: '0 0 0 1px var(--violet), 0 0 40px color-mix(in srgb, var(--violet) 45%, transparent)' });
  const FALLBACKS = Object.freeze({ sans: 'ui-sans-serif, system-ui, sans-serif', serif: 'Georgia, \'Times New Roman\', serif', mono: 'ui-monospace, Menlo, monospace', rounded: 'ui-rounded, \'Nunito\', system-ui, sans-serif' });
  const BARS = ['plain', 'banner', 'tab'], LINES = ['solid', 'dashed', 'dotted', 'double', 'none'], SHAPES = ['round', 'square', 'pill'];
  const FONT_FILE = /\.(woff2?|ttf|otf)$/i, IMAGE_FILE = /\.(png|jpe?g|webp|gif|svg)$/i;
  const WINDOWS = Object.freeze([
    { key: 'font', values: 'a .woff2, .woff, .ttf or .otf file in the Look\'s folder', does: 'The type of every window (titles, chat, composer, Settings).' },
    { key: 'fontFallback', values: Object.keys(FALLBACKS).join(' / '), does: 'The kind of type to use while the font loads, or without one.' },
    { key: 'radius', values: '0 to 40 (px)', does: 'Corner roundness of the window and its parts.' },
    { key: 'border', values: '{ width: 0 to 6, color, style: ' + LINES.join(' / ') + ' }', does: 'The window\'s edge.' },
    { key: 'shadow', values: Object.keys(SHADOWS).join(' / '), does: 'The shadow under the window (pixel: a hard offset block).' },
    { key: 'titlebar', values: BARS.join(' / '), does: 'Window title bars: plain (no line), banner (filled with the accent colour) or tab (a coloured tab under the title).' },
    { key: 'bubbles', values: '{ shape: ' + SHAPES.join(' / ') + ', owner: { bg, ink }, agent: { bg, ink } }', does: 'Chat bubbles: their shape, and the owner\'s and the agent\'s colours (the agent\'s replies get a bubble when agent is set).' },
    { key: 'background', values: 'a .png, .jpg, .webp, .gif or .svg file in the Look\'s folder', does: 'A picture behind the chat and Settings.' },
    { key: 'place', values: PLACES.join(' / ') + ', or { desktop, phone }', does: 'Where an opened window sits: full (today), center-card (a card with the Look around it), side-left / side-right (a panel beside the Look), sheet (rising from the bottom, the Look above it). Phones take sheet or full; a window too small for a card takes full.' },
  ].map(Object.freeze));
  function windowsOf(w, base) {
    if (!isObj(w)) return null;
    const out = {}, file = (v, re) => relPath(v) && re.test(v) ? base + v : '';
    const num = (v, hi) => typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(0, v))) : null;
    const color = v => typeof v === 'string' && COLOR.test(v.trim()) ? v.trim() : '';
    const pair = v => isObj(v) && color(v.bg) && color(v.ink) ? Object.freeze({ bg: color(v.bg), ink: color(v.ink) }) : null;
    if (file(w.font, FONT_FILE)) out.font = file(w.font, FONT_FILE);
    if (Object.hasOwn(FALLBACKS, w.fontFallback)) out.fontFallback = w.fontFallback;
    if (num(w.radius, 40) !== null) out.radius = num(w.radius, 40);
    if (isObj(w.border) && num(w.border.width, 6) !== null) out.border = Object.freeze({ width: num(w.border.width, 6), color: color(w.border.color) || 'var(--line-2)', style: LINES.includes(w.border.style) ? w.border.style : 'solid' });
    if (Object.hasOwn(SHADOWS, w.shadow)) out.shadow = w.shadow;
    if (BARS.includes(w.titlebar)) out.titlebar = w.titlebar;
    if (isObj(w.bubbles)) {
      const b = { shape: SHAPES.includes(w.bubbles.shape) ? w.bubbles.shape : '', owner: pair(w.bubbles.owner), agent: pair(w.bubbles.agent) };
      if (b.shape || b.owner || b.agent) out.bubbles = Object.freeze(b);
    }
    if (file(w.background, IMAGE_FILE)) out.background = file(w.background, IMAGE_FILE);
    const p = isObj(w.place) ? w.place : { desktop: w.place, phone: w.place };
    const place = { desktop: PLACES.includes(p.desktop) ? p.desktop : 'full', phone: p.phone === 'sheet' ? 'sheet' : 'full' };
    if (place.desktop !== 'full' || place.phone !== 'full') out.place = Object.freeze(place);
    return Object.keys(out).length ? Object.freeze(out) : null;
  }

  // A look.json read from the shell (built in) or the Agent Service (the owner's): anything malformed is no Look.
  const relPath = p => typeof p === 'string' && p.length <= 200 && /^[A-Za-z0-9._/-]+$/.test(p) && !p.startsWith('/') && !p.split('/').some(x => x === '..' || x === '' || x.startsWith('.'));
  function manifest(j, { id, base, own = false, hash = '' } = {}) {
    if (!isObj(j) || j.look !== 1 || j.api !== API || typeof j.id !== 'string' || !LOOK_ID.test(j.id) || j.id === CLASSIC || (id && j.id !== id)) return null;
    const entry = j.entry === undefined ? 'index.html' : j.entry;
    if (!relPath(entry) || (j.preview !== undefined && !relPath(j.preview))) return null;
    const text = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
    const options = (Array.isArray(j.options) ? j.options : []).filter(o => isObj(o) && OPT_ID.test(o.id || '') && (o.type === 'toggle' || (o.type === 'choice' && Array.isArray(o.values) && o.values.length && o.values.every(v => typeof v === 'string' && v.length <= 64)))).slice(0, 24)
      .map(o => Object.freeze({ id: o.id, label: text(o.label, 60) || o.id, type: o.type, ...(o.type === 'choice' ? { values: o.values.slice(0, 12) } : {}), default: o.type === 'toggle' ? o.default === true : (o.values.includes(o.default) ? o.default : o.values[0]) }));
    // Every Look works on every screen size (wizard-ux issue 3095): a phone-only or desktop-only Look is no Look.
    const shells = (Array.isArray(j.shells) ? j.shells : []).filter(s => s === 'desktop' || s === 'phone');
    if (!shells.includes('desktop') || !shells.includes('phone')) return null;
    // The colours the shell's own windows wear while one is open from this Look (bg, ink, accent; all three or none).
    const t = isObj(j.theme) ? j.theme : null;
    const theme = t && ['bg', 'ink', 'accent'].every(k => typeof t[k] === 'string' && COLOR.test(t[k].trim())) ? Object.freeze({ bg: t.bg.trim(), ink: t.ink.trim(), accent: t.accent.trim() }) : null;
    return Object.freeze({ id: j.id, name: text(j.name, 40) || j.id, author: text(j.author, 40), description: text(j.description, 300), own, hash: String(hash || '').slice(0, 128),
      permissions: Object.freeze([...new Set((Array.isArray(j.permissions) ? j.permissions : []).filter(p => Object.hasOwn(PERMS, p)))]),
      options: Object.freeze(options), shells: Object.freeze(shells), theme, windows: windowsOf(j.windows, base), entry: base + entry, preview: j.preview ? base + j.preview : '' });
  }
  const optionsOf = (look, saved = {}) => Object.fromEntries((look?.options || []).map(o => {
    const v = saved?.[o.id];
    return [o.id, o.type === 'toggle' ? (typeof v === 'boolean' ? v : o.default) : (o.values.includes(v) ? v : o.default)];
  }));

  /* chats.list rows from the shell's live list: titles and states only. `last` (the newest message preview) only with
   * chats.read. Archived and hidden threads are not on the owner's list, so they are not on a Look's either.
   * place (wizard-ux issue 3271): 'inbox' or 'sent', the word Classic's own lists give the chat (core/chats-inboxrows.js
   * ibPlaceWord over WizCore.inboxIds). Without Chats on the page every chat is Inbox: nothing is ever tucked away unasked.
   * At most ROWS rows; what is in Inbox or working is never the part left out. */
  const ROWS = 200, onMain = r => r.place === 'inbox' || r.status === 'working';
  const NEEDS = ['waiting_for_approval', 'unknown', 'failed', 'interrupted'];
  function chatRows(sessions, live, perms) {
    const read = (perms || []).includes('chats.read'), M = globalThis.WizChatsListModel;
    const rows = [], C = globalThis.WizCore;
    let ids = null; try { ids = C?.chatPlaceWord && C.inboxIds ? C.inboxIds(live) : null; } catch (_) {}
    for (const s of Array.isArray(sessions) ? sessions : []) {
      if (!isObj(s) || typeof s.id !== 'string' || !s.id || s.hidden || s.archived) continue;
      try { if (C?.autoArchived?.(s)) continue; } catch (_) {} // in Archived for its age (Smart inbox, wizard-ux issue 3395)
      let status = 'ready';
      try { if (M?.isListWorking?.(s)) status = 'working'; else if (NEEDS.includes(s.status) || s.critical || s.attention?.state === 'needs_you') status = 'needs-you'; else if (s.deferred || live?.dispositionOf?.(s)?.deferred) status = 'snoozed'; } catch (_) {}
      let unread = false; try { unread = !!live?.isNew?.(s); } catch (_) {}
      const time = Date.parse(s.activityAt || s.updatedAt || s.createdAt || '') || 0;
      let place = 'inbox'; try { if (ids && C.chatPlaceWord(s, ids) === 'Sent') place = 'sent'; } catch (_) {}
      const row = { id: s.id, title: String(s.title || 'New chat').slice(0, 120), status, place, unread, time };
      if (read) row.last = String(s.preview || '').slice(0, 400);
      rows.push(row);
    }
    const newest = (a, b) => b.time - a.time; rows.sort(newest);
    return rows.length <= ROWS ? rows : [...rows.filter(onMain), ...rows.filter(r => !onMain(r))].slice(0, ROWS).sort(newest);
  }

  /* Classic's Home cards for a Look (wizard-ux issue 3204). Every answer is built field by field from the shell's own
   * readings (core/resources.js WosResources, core/usage.js WosUsage, core/notif-bell.js WosBell, core/os-updates.js
   * WosUpdates), so a field added upstream never reaches a Look by accident, and nothing here changes anything. */
  const num = v => typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  const pctOf = v => { const n = num(v); return n == null || n < 0 || n > 100 ? null : Math.round(n); };
  const gbOf = v => { const n = num(v); return n == null || n < 0 ? null : Math.round(n * 10) / 10; };
  const msOf = v => { const t = typeof v === 'number' ? v : Date.parse(typeof v === 'string' ? v : ''); return Number.isFinite(t) && t > 0 ? t : 0; };
  const plain = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  function countsOf(rows) {
    const out = { ready: 0, working: 0, needs_you: 0, snoozed: 0, inbox: 0, sent: 0 };
    for (const r of Array.isArray(rows) ? rows : []) {
      const k = r?.status === 'needs-you' ? 'needs_you' : r?.status; if (Object.hasOwn(out, k)) out[k]++;
      if (k !== 'working') out[r?.place === 'sent' ? 'sent' : 'inbox']++;
    }
    return out;
  }
  // R: WosResources. Home's Server card: this server's reading, what it flags, and the machines the Wizard works on.
  function systemOf(R) {
    const st = isObj(R?.state) ? R.state : {}, j = isObj(st.server) ? st.server : {};
    const used = gbOf(j.diskUsed), total = gbOf(j.diskSize);
    let alerts = []; try { alerts = R?.alerts?.() || []; } catch (_) {}
    const warnings = (Array.isArray(alerts) ? alerts : []).filter(a => isObj(a) && typeof a.text === 'string' && a.text.trim()).slice(0, 20)
      .map(a => ({ level: a.level === 'error' ? 'error' : 'warn', text: plain(a.text, 160), open: 'resources' }));
    const devs = Array.isArray(st.devices?.devices) ? st.devices.devices : [];
    const machines = devs.filter(d => isObj(d) && (d.group || 'agent') === 'agent' && typeof d.name === 'string').slice(0, 40)
      .map(d => ({ name: plain(d.name, 60), role: plain(d.role, 60), online: d.kind === 'this' ? !!st.server && !st.serverError : d.status === 'online' || d.status === 'stale' }));
    return { cpu: pctOf(j.cpu), memory: pctOf(j.memory), disk: { usedPct: pctOf(j.disk), freeGB: used != null && total != null ? Math.max(0, Math.round((total - used) * 10) / 10) : null, totalGB: total },
      warnings, machines, at: msOf(st.serverAt) };
  }
  // R: WosResources, U: WosUsage. Home's AI card: one row per subscription it shows, with the label it shows.
  function aiOf(R, U) {
    const snap = R?.state?.ai || U?.snap || null;
    let list = [];
    try { list = U?.homeAccounts ? U.homeAccounts(snap).providers : snap?.providers; } catch (_) { list = snap?.providers; }
    const weekly = p => { try { return R?.weekly ? R.weekly(p) : null; } catch (_) { return null; } };
    // Stale as Home's AI card says it (resources.js staleAI): the last read failed, or the reading is over 5 minutes old.
    const stale = p => !!R?.state?.aiError || p.status === 'stale' || !msOf(p.fetchedAt) || Date.now() - msOf(p.fetchedAt) > 300000;
    return (Array.isArray(list) ? list : []).filter(p => isObj(p) && p.id).slice(0, 40).map(p => {
      const q = weekly(p), bad = p.status === 'unavailable', rem = num(q?.remainingPercent);
      const email = typeof p.email === 'string' ? p.email : '';
      return { provider: plain(String(p.provider || p.id).split(':')[0], 40), service: plain(p.providerName || p.service, 40),
        account_label: plain(email ? email.split('@')[0] : p.name, 60), used_pct: bad || rem == null ? null : Math.max(0, Math.min(100, Math.round(100 - rem))),
        unlimited: !bad && !q, state: p.signedOut ? 'signed-out' : bad ? 'unavailable' : stale(p) ? 'stale' : 'ok', resets_at: msOf(q?.resetsAt), at: msOf(p.fetchedAt) };
    });
  }
  // B: WosBell. The notifications waiting in Chats: their titles, never their message.
  function notesOf(B) {
    let items = []; try { items = B?.items?.() || []; } catch (_) {}
    return (Array.isArray(items) ? items : []).filter(i => isObj(i) && typeof i.id === 'string' && i.id && !i.archived).slice(0, 200)
      .map(i => ({ key: i.id.slice(0, 128), app: plain(i.app || i.from || '', 64), title: plain(i.title, 160), time: num(i.time) || 0, priority: Math.max(1, Math.min(5, Math.round(num(i.priority) || 3))) }))
      .sort((a, b) => b.time - a.time);
  }
  /* D: WosChat.drafts (core/chat-kit.js), S: the live sessions. The drafts Classic's Inbox shows (wizard-ux issue 3217):
   * its Drafts section (unsent new chats: the 'new' and saved 'new:<id>' slots, core/chats-drafts.js newDrafts) and the
   * draft mark on a chat row ('direct:<id>' of a chat on the owner's list). A reply waiting on a notification is shown by
   * that notification's thread while a package lists them (WosSkinHost.inboxThreads), so it is not a draft there either.
   * The words only with chats.read. */
  const NEW_DRAFT = /^new(:[a-z0-9]{4,40})?$/;
  function draftsOf(D, sessions, perms) {
    let all = {}; try { all = D?.all?.() || {}; } catch (_) {}
    const read = (perms || []).includes('chats.read'), rows = [];
    const chats = new Map((Array.isArray(sessions) ? sessions : []).filter(s => isObj(s) && typeof s.id === 'string' && s.id && !s.hidden && !s.archived).map(s => [s.id, s]));
    const inbox = !!globalThis.WosSkinHost?.inboxThreads;
    for (const k of Object.keys(isObj(all) ? all : {}).slice(0, 400)) {
      const raw = all[k], d = (() => { try { return D.get(k); } catch (_) { return null; } })();
      if (!isObj(raw) || !d) continue;
      const text = String(d.text || ''), files = Array.isArray(d.files) ? d.files.length : 0, rp = d.reply;
      let chat = '', title = '';
      if (NEW_DRAFT.test(k)) {
        if (!(text.trim() || files || (rp && !rp.quote && !(inbox && /^notifications:/.test(rp.key || ''))))) continue;
        title = 'New chat';
      } else if (k.startsWith('direct:') && chats.has(k.slice(7))) {
        if (!(text.trim() || files || rp)) continue;
        chat = k.slice(7); title = plain(chats.get(chat).title || 'New chat', 120);
      } else continue;
      const row = { id: k.slice(0, 200), chat_id: chat, title, time: msOf(raw.at) };
      if (read) row.text = plain(text, 200);
      rows.push(row);
    }
    return rows.sort((a, b) => b.time - a.time).slice(0, 100);
  }
  // d: WosUpdates' status. Whether a WizardOS update is waiting, and on which channel.
  function updatesOf(d) {
    const v = x => typeof x === 'string' ? x.slice(0, 40) : '';
    return { available: d?.update_available === true, version: v(d?.installed), latest: v(d?.latest), channel: d?.channel === 'latest' ? 'testers' : d?.channel === 'stable' ? 'everyone' : '' };
  }

  /* One op, answered for one Look. ctx: { look, options, shell, live, theme, away(kind, id), opened(), back(), exit(), watch() }.
   * away(kind, id): the Look steps aside for what the shell opens; opened(): it is open now; the Look comes back when the
   * shell reports it closed. */
  async function handle(op, args, ctx) {
    const def = OPS.find(o => o.op === op);
    if (!def) return { ok: false, error: 'unknown-op' };
    if (def.perm && !ctx.look.permissions.includes(def.perm)) return { ok: false, error: 'permission', permission: def.perm };
    const sh = ctx.shell?.();
    const id = isObj(args) && typeof args.id === 'string' ? args.id.slice(0, 200) : '';
    switch (op) {
      case 'ready': return { ok: true, result: { look: ctx.look.id, shell: ctx.shellType || '' } };
      case 'error': return { ok: true, result: true };
      case 'chats.list': return { ok: true, result: chatRows(ctx.live?.()?.sessions, ctx.live?.(), ctx.look.permissions) };
      case 'chats.watch': ctx.watch?.(); return { ok: true, result: true };
      case 'options.get': return { ok: true, result: ctx.options() };
      case 'theme.get': return { ok: true, result: ctx.theme?.() || {} };
      case 'look.exit': ctx.exit?.(); return { ok: true, result: true };
      case 'status.counts': return { ok: true, result: countsOf(chatRows(ctx.live?.()?.sessions, ctx.live?.(), [])) };
      case 'system.get': { const src = ctx.sources?.() || {}; await ctx.fresh?.('system'); return { ok: true, result: systemOf(src.resources) }; }
      case 'ai.usage': { const src = ctx.sources?.() || {}; await ctx.fresh?.('ai'); return { ok: true, result: aiOf(src.resources, src.usage) }; }
      case 'notifications.list': return { ok: true, result: notesOf(ctx.sources?.()?.bell) };
      case 'drafts.list': return { ok: true, result: draftsOf(ctx.sources?.()?.drafts, ctx.live?.()?.sessions, ctx.look.permissions) };
      case 'updates.get': { let d = null; try { const U = ctx.sources?.()?.updates; d = U ? await U.load() : null; } catch (_) {} return { ok: true, result: updatesOf(d) }; }
      case 'system.watch': case 'ai.watch': case 'notifications.watch': case 'drafts.watch': ctx.feed?.(op.split('.')[0]); return { ok: true, result: true };
    }
    if (op === 'settings.open' || op === 'updates.open') {
      const page = op === 'updates.open' ? 'updates' : isObj(args) && args.page != null ? args.page : '';
      if (page !== '' && !(typeof page === 'string' && Object.hasOwn(SETTINGS_PAGES, page))) return { ok: false, error: 'bad-args' };
      if (!sh) return { ok: false, error: 'not-ready' };
      ctx.away?.('settings');
      try { sh.settings(page ? SETTINGS_PAGES[page] : undefined); } catch (_) { ctx.back?.(); return { ok: false, error: 'failed' }; }
      return { ok: true, result: true };
    }
    if (op === 'notifications.open') {
      const key = isObj(args) && typeof args.key === 'string' ? args.key : '';
      if (!key) return { ok: false, error: 'bad-args' };
      if (!notesOf(ctx.sources?.()?.bell).some(n => n.key === key)) return { ok: false, error: 'not-found' };
      if (!sh) return { ok: false, error: 'not-ready' };
      ctx.away?.('thread', '');
      let done = false; try { done = !!sh.openNote?.(key); } catch (_) {}
      if (!done) { ctx.back?.(); return { ok: false, error: 'failed' }; }
      ctx.opened?.(); return { ok: true, result: true };
    }
    if (op === 'drafts.open') {
      if (!id) return { ok: false, error: 'bad-args' };
      const d = draftsOf(ctx.sources?.()?.drafts, ctx.live?.()?.sessions, []).find(r => r.id === id);
      if (!d) return { ok: false, error: 'not-found' };
      if (!sh) return { ok: false, error: 'not-ready' };
      // A chat's draft: that chat, whose composer holds it (as Classic's row); a new chat's: the new chat holding it.
      ctx.away?.(d.chat_id ? 'thread' : 'compose', d.chat_id || '');
      let done = false; try { if (d.chat_id) { sh.openThread(d.chat_id); done = true; } else done = !!sh.openDraft?.(d.id); } catch (_) {}
      if (!done) { ctx.back?.(); return { ok: false, error: 'failed' }; }
      ctx.opened?.(); return { ok: true, result: true };
    }
    if ((op === 'chats.open' || op === 'apps.open') && !id) return { ok: false, error: 'bad-args' };
    // Only a chat chats.list could have named (not hidden or archived).
    if (op === 'chats.open' && !(ctx.live?.()?.sessions || []).some(s => s?.id === id && !s.hidden && !s.archived)) return { ok: false, error: 'not-found' };
    if (!sh) return { ok: false, error: 'not-ready' };
    if (op === 'apps.list') return { ok: true, result: appRows(sh) };
    if (op === 'apps.watch') { ctx.watchApps?.(); return { ok: true, result: true }; }
    // { anchor: { x, y } }: where in the Look it was tapped (the Look's own pixels), so the window grows from there.
    const an = isObj(args) && isObj(args.anchor) ? args.anchor : null;
    const anchor = an && [an.x, an.y].every(v => typeof v === 'number' && Number.isFinite(v)) ? { x: Math.round(an.x), y: Math.round(an.y) } : null;
    ctx.away?.(op === 'chats.open' ? 'thread' : op === 'apps.open' ? 'app' : op === 'compose.open' ? 'compose' : 'voice', id, anchor);
    let done = false;
    try {
      if (op === 'chats.open') { sh.openThread(id); done = true; }
      else if (op === 'apps.open') done = !!sh.openApp(id);
      else if (op === 'compose.open') { const text = isObj(args) && typeof args.text === 'string' ? args.text.slice(0, 2000) : ''; done = text ? !!sh.draft(ctx.look, text) : !!sh.newChat(); }
      else if (op === 'voice.start') { sh.talk(); done = true; }
    } catch (_) { done = false; }
    if (!done) ctx.back?.(); else ctx.opened?.();
    return done ? { ok: true, result: true } : { ok: false, error: 'failed' };
  }
  /* apps.list rows: only these fields (open: the app has a window now, the shell's own list, wizard-ux issue 3206). */
  function appRows(sh) {
    const label = x => { try { return String(globalThis.WizCore?.workspaceNav?.label?.(x) || ''); } catch (_) { return ''; } };
    const list = (() => { try { return sh.apps() || []; } catch (_) { return []; } })();
    const open = new Set((() => { try { const l = sh.openApps?.(); return Array.isArray(l) ? l : []; } catch (_) { return []; } })());
    return list.filter(a => isObj(a) && typeof a.id === 'string').slice(0, 200).map(a => ({ id: a.id, name: String(globalThis.WizCore?.listName?.(a) || a.name || a.id).slice(0, 60), icon: appIcon(a), badge: label(a.id).slice(0, 8), open: open.has(a.id) }));
  }
  /* An app's picture as an image URL a Look's <img> may load: its logo or own icon file on this Wizard, else its sigil's
   * mask as a data: SVG (the shell's own rows carry icon markup, never a URL). '' when there is none. */
  function appIcon(a) {
    try {
      const s = globalThis.WizSigil?.of?.({ id: a.id, name: a.name }) || {};
      if (s.logo || s.img) return iconUrl(s.logo || s.img);
      if (s.glyph && isDoc && /^[a-z0-9-]{1,40}$/.test(s.glyph)) {
        const i = document.createElement('i'); i.className = 'sgi sg-' + s.glyph; i.hidden = true; document.body.append(i);
        const v = getComputedStyle(i).getPropertyValue('--sg'); i.remove();
        const m = /url\(\s*['"]?(data:image\/svg\+xml[^'")]+)['"]?\s*\)/.exec(v || '');
        return m ? m[1] : '';
      }
    } catch (_) {}
    return '';
  }
  // App icons are files on this Wizard: an absolute URL the Look's img may load ('self'); anything else is dropped.
  function iconUrl(v) {
    if (typeof v !== 'string' || !v || !isDoc) return '';
    try { const u = new URL(v, document.baseURI); return u.origin === location.origin ? u.href : (u.protocol === 'data:' ? v : ''); } catch (_) { return ''; }
  }

  /* ---- state: the choice, the installed Looks, consent ---- */
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (_) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const on = () => isDoc && (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH);
  const forcedClassic = (() => { try { return new URLSearchParams(location.search).get('look') === CLASSIC; } catch (_) { return false; } })();
  const shellType = () => { try { return /desktop\.html$/.test(location.pathname) || window.__wux ? 'desktop' : 'phone'; } catch (_) { return 'phone'; } };
  const subs = new Set();
  const state = { chosen: (() => { const v = read(STORE, null); return isObj(v) && typeof v.id === 'string' && (v.id === CLASSIC || LOOK_ID.test(v.id)) ? { id: v.id, at: +v.at || 0, options: isObj(v.options) ? v.options : {} } : { id: CLASSIC, at: 0, options: {} }; })(),
    looks: null, gallery: new Set(), loading: null, error: '', skipped: forcedClassic ? 'link' : '', notice: '', active: null };
  const emit = () => { for (const f of subs) try { f(state); } catch (_) {} try { window.WosSettings?.refresh?.(); } catch (_) {} };

  async function list(force = false) {
    if (state.looks && !force) return state.looks;
    if (state.loading) return state.loading;
    state.loading = (async () => {
      const out = [];
      const base = new URL('looks/', document.baseURI).href;
      // index.json: `looks` come pre-installed (the curated list, in order); `gallery` Looks ship too but wait under
      // More Looks in Settings until the owner picks one (humanitylabs-org/morning-report#48; wizard-os#1743 pre-installs them all).
      const gallery = new Set();
      try {
        const idx = await (await fetch(base + 'index.json', { cache: 'no-cache' })).json();
        const ids = v => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && LOOK_ID.test(x)).slice(0, 40);
        for (const id of ids(idx?.gallery)) gallery.add(id);
        for (const id of [...new Set([...ids(idx?.looks).filter(x => !gallery.has(x)), ...gallery])]) {
          try { const m = manifest(await (await fetch(`${base}${id}/look.json`, { cache: 'no-cache' })).json(), { id, base: `${base}${id}/` }); if (m) out.push(m); } catch (_) {}
        }
      } catch (_) {}
      state.gallery = gallery;
      // The owner's and his agent's Looks (Files Look/looks/<id>/), when this Wizard's Agent Service serves them.
      try {
        const r = await fetch(OWN_URL, { cache: 'no-store', credentials: 'same-origin' });
        const j = r.ok ? await r.json() : null;
        for (const x of (Array.isArray(j?.looks) ? j.looks : []).slice(0, 60)) {
          const m = isObj(x) && typeof x.hash === 'string' && x.hash && LOOK_ID.test(x.id || '') ? manifest(x, { id: x.id, base: new URL(`${OWN_URL}/${x.id}/`, location.origin).href, own: true, hash: x.hash }) : null;
          if (m && !out.some(l => l.id === m.id)) out.push(m);
        }
      } catch (_) {}
      state.looks = out; state.loading = null; return out;
    })();
    return state.loading;
  }
  const consented = look => !look.own || read(CONSENT, {})?.[look.id] === look.hash;
  function consent(look) {
    if (!look?.own || !look.hash) return;
    write(CONSENT, { ...read(CONSENT, {}), [look.id]: look.hash });
    state.notice = ''; emit(); void settle();
  }
  // The owner picked a Look (Settings): saved here, sent to his other devices, worn now.
  function choose(id, options) {
    if (typeof id !== 'string' || !(id === CLASSIC || LOOK_ID.test(id))) return;
    const keep = id === state.chosen.id ? state.chosen.options : {};
    state.chosen = { id, at: Date.now(), options: isObj(options) ? options : keep };
    write(STORE, state.chosen);
    state.skipped = ''; state.notice = '';
    try { window.dispatchEvent(new CustomEvent('wos:look-choice', { detail: { id, options: state.chosen.options } })); } catch (_) {}
    emit(); void settle();
  }
  function setOption(key, value) {
    if (!OPT_ID.test(key)) return;
    state.chosen = { ...state.chosen, at: Date.now(), options: { ...state.chosen.options, [key]: value } };
    write(STORE, state.chosen);
    try { window.dispatchEvent(new CustomEvent('wos:look-choice', { detail: { id: state.chosen.id, options: state.chosen.options } })); } catch (_) {}
    if (cur) post({ event: 'options', data: optionsOf(cur.look, state.chosen.options) });
    emit();
  }
  // Another device's choice (core/look-sync.js): worn here without being sent back.
  function adopt(v) {
    if (!isObj(v) || typeof v.id !== 'string' || !(v.id === CLASSIC || LOOK_ID.test(v.id))) return;
    const next = { id: v.id, at: +v.at || 0, options: isObj(v.options) ? v.options : {} };
    if (JSON.stringify(next.options) === JSON.stringify(state.chosen.options) && next.id === state.chosen.id) return;
    const was = state.chosen.id;
    state.chosen = next; write(STORE, next);
    if (cur && was === next.id) post({ event: 'options', data: optionsOf(cur.look, next.options) });
    emit(); void settle();
  }

  /* ---- the frame ---- */
  let cur = null, watching = false, lastRows = '', liveOff = null, appsOff = null, lastApps = '';
  const post = m => { try { cur?.frame.contentWindow?.postMessage({ api: API, ...m }, '*'); } catch (_) {} };
  const shellAdapter = () => {
    const s = window.WosSkinHost?.looksShell;
    return s || null;
  };
  function theme() {
    const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
    let mode = 'dark'; try { mode = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (_) {}
    const out = { skin: String(window.WosSkin?.current || ''), mode: document.documentElement.dataset.mode || mode, colors: { bg: v('--bg'), ink: v('--ink'), accent: v('--violet'), line: v('--line') } };
    return { ...out, ...walls(out.mode) };
  }
  /* The owner's wallpaper and Wizard's own scenes as image URLs on this Wizard (Glass draws its cards over them,
   * humanitylabs-org/morning-report#48). Only same-origin files: the Look's CSP lets it load nothing else. */
  const SCENES = ['lake', 'valley', 'moonrise', 'sea', 'clouds', 'glass'];
  function walls(mode) {
    const shape = shellType() === 'phone' ? 'tall' : 'wide', light = mode === 'light' ? '-light' : '';
    const scene = id => iconUrl(new URL(`core/skins/wizard/${id}${light}-${shape}.webp`, document.baseURI).href);
    let wallpaper = '';
    try {
      const id = String(window.WosSkin?.wallpaper || '');
      if (SCENES.includes(id)) wallpaper = scene(id);
      else if (id === 'custom') wallpaper = iconUrl(window.WosSkin?.wallpaperThumb?.('custom') || '');
    } catch (_) {}
    return { wallpaper, wallpapers: SCENES.map(scene).filter(Boolean) };
  }
  function notice(text) {
    state.notice = text; emit();
    if (!isDoc) return;
    let n = document.querySelector('.wos-look-notice');
    if (!n) { n = document.createElement('div'); n.className = 'wos-look-notice'; n.setAttribute('role', 'status'); document.body.append(n); }
    n.textContent = text; n.hidden = false;
    clearTimeout(notice.t); notice.t = setTimeout(() => { n.hidden = true; }, 8000);
  }
  function fail(look, why) {
    unmount();
    state.skipped = 'failed';
    notice(`${look.name} ${why}, so Wizard is showing Classic for now.`);
  }
  /* ---- stepping aside: what the shell opened from the Look, and the way back once it is closed ----
   * No guessing from the outside: every way the shell closes something (phone Back, Android Back, browser Back, Esc,
   * a window's ×, Settings closing, a chat's ‹; WosSkinHost.closed) tells the Look, and only then the Look asks whether
   * what it opened is still in front. Nothing polls to find out what closed. */
  const appOf = x => x?.app || x?.panelApp || null;
  const realThread = r => !!r.thread && r.thread !== '__new__';
  // A new chat with words in it (a draft the Look or Settings opened, or one he is writing): still something open.
  const draftUp = r => {
    if (r.thread !== '__new__' || !isDoc) return false;
    try { const el = document.activeElement; return !!el && !el.closest?.('.wos-look') && !!el.matches?.('textarea, input:not([type]), input[type="text"], [contenteditable="true"]') && String(el.value ?? el.textContent ?? '').trim() !== ''; } catch (_) { return false; }
  };
  // Is what the Look opened (w) still in front? The AI apps desktop rests on an empty new-chat composer and the phone on
  // its list or Home: neither is something the Look opened.
  function inFront(w, sh) {
    let r = {}; try { r = sh?.route?.() || {}; } catch (_) {}
    let st = false; try { st = !!sh?.settingsOpen?.(); } catch (_) {}
    const before = w.before || {};
    // Settings, or where an action in it went (a chat, an app or a draft it opened, e.g. Privacy's Ask my Wizard).
    if (w.kind === 'settings') return st || (realThread(r) && r.thread !== before.thread) || draftUp(r) || (r.thread === '__new__' && before.thread !== '__new__') || (!!appOf(r) && appOf(r) !== 'settings' && appOf(r) !== appOf(before) && !(w.apps || []).includes(appOf(r)));
    if (st) return true; // Settings opened on top of what the Look opened: still away
    if (r.home) return false; // Home (the phone's Home tab, Back to Home, the desktop's Home): the Look is Home
    // A Wizard ⌥ key pressed in the Look (relayKey): whatever it put in front, until that is gone again.
    // (an app that had a window already, in front once that closes, is not what the key opened)
    if (w.kind === 'key') return (w.layers != null && layersOf(sh) > w.layers) || (realThread(r) && r.thread !== before.thread) || draftUp(r) || (!!appOf(r) && appOf(r) !== appOf(before) && !(w.apps || []).includes(appOf(r)));
    // The tapped chat, or another one he went on to from it; not the chat that was already open behind the Look.
    if (w.kind === 'thread') return (!!w.id && r.thread === w.id) || (realThread(r) && r.thread !== before.thread) || draftUp(r);
    if (w.kind === 'compose') return (realThread(r) && r.thread !== before.thread) || draftUp(r);
    // An app: the app that was in front once it opened (an app that is a chats window has no app id: its thread).
    if (w.kind === 'app') { const S = w.snap || {}; return appOf(S) ? appOf(r) === appOf(S) : (!!appOf(r) || realThread(r) || r.view === 'list'); }
    let v = ''; try { v = String(sh?.voice?.() || ''); } catch (_) {}
    return (!!v && v !== 'idle') || realThread(r) || draftUp(r);
  }
  // The shell closed something: after its repaint, the Look comes back when what it opened is gone.
  // The owner is done with what the Look opened: a Back or Esc step the shell had nothing left for ('back:' + its step:
  // '' or 'root'; 'mono' only leaves full screen), or his own tap on a window's × or hide ('window:x', whichever window:
  // the windows behind a Look are Classic's). The Look comes back; an app keeps running behind it, as Classic leaves it.
  // Any other report (a step inside it, the shell closing something) asks what is in front. Settings closes by itself,
  // and a new chat he is writing stays.
  // A layout's own Back ('back:surface') that changed nothing in front, with no step inside the app ('back:handled'),
  // is a Back at the app's root too.
  const DONE = new Set(['back:', 'back:root', 'back:mono', 'window:x']), INNER = new Set(['back:handled', 'back:hosted']);
  const same = (a = {}, b = {}) => appOf(a) === appOf(b) && a.thread === b.thread && a.desk === b.desk && a.view === b.view;
  function hearClosed() { if (cur && !cur.offClosed) try { cur.offClosed = shellAdapter()?.onClosed?.(onShellClosed) || null; } catch (_) {} }
  function onShellClosed(how) {
    const mine = cur, w = mine?.aside, h = String(how || '');
    // Back with the Look itself in front: the Look closes the list it has open (look-api.js, its Sent list), if any.
    if (!w) { if (mine && !mine.away && h.startsWith('back:')) post({ event: 'back', data: null }); return; }
    clearTimeout(w.t);
    if (w.kind !== 'settings' && DONE.has(h)) w.done = true; // a report right after it (closeWin's) keeps it
    if (INNER.has(h)) w.inner = true;
    if (h === 'back:surface' && w.kind === 'app') w.surface = true;
    w.t = setTimeout(() => {
      if (cur !== mine || mine.aside !== w) return;
      const sh = shellAdapter();
      let st = false, r = {}; try { st = !!sh?.settingsOpen?.(); r = sh?.route?.() || {}; } catch (_) {}
      const done = w.done || (w.surface && !w.inner && !!w.snap && same(r, w.snap));
      if ((done && !st && !draftUp(r)) || !inFront(w, sh)) back();
      w.done = w.inner = w.surface = false;
    }, CLOSE_SETTLE_MS);
  }
  // The overlays open in the shell's Back order (a layout's menu or pop, looksShell.layers).
  const layersOf = sh => { try { const n = sh?.layers?.(); return Number.isFinite(n) ? n : 0; } catch (_) { return 0; } };
  // <html data-look-own>: the chat list / app switcher this Look brings its own of (ownOf).
  function ownMark(look) {
    if (!isDoc) return;
    const own = ownOf(look);
    if (own.length) document.documentElement.dataset.lookOwn = own.join(' '); else delete document.documentElement.dataset.lookOwn;
  }
  function away(kind = 'voice', id = '', anchor = null, pre = null, keyed = false) {
    if (!cur) return;
    // A Wizard key played from the Look (relayKey, kind 'key' or the Settings it opened) asked for Classic's own UI, which
    // may be the chat list or app switcher the Look brings its own of (⌥K's search, ⌥O, ⌥A): while stepped aside for
    // it, Classic keeps them, exactly as on Classic (data-look-own off until the Look is back).
    if (keyed) { if (isDoc) delete document.documentElement.dataset.lookOwn; } else if (cur.keyed) ownMark(cur.look);
    cur.keyed = !!keyed;
    cur.away = true; cur.root.dataset.away = 'true'; if (isDoc) document.documentElement.dataset.lookAway = 'true';
    paintPlace(anchor);
    // The tap in the Look's frame was the owner's gesture: the phone's Back guard is armed now, so Back from what opens
    // comes back here instead of leaving Wizard.
    try { shellAdapter()?.armBack?.(); } catch (_) {}
    // Keys go to the shell now (Esc closes what opened), not to the hidden Look frame the tap came from.
    // (Focus moves to the shell's own cog first, as a tap on it does, so the keyboard really leaves the frame.)
    try { if (document.activeElement === cur.frame) { cur.frame.blur(); cur.root.querySelector('.wos-look-cog')?.focus({ preventScroll: true }); } } catch (_) {}
    clearTimeout(cur.aside?.t);
    const sh = shellAdapter();
    let before = pre || {}; if (!pre) try { before = sh?.route?.() || {}; } catch (_) {}
    // (and the apps that had a window already: one of them in front once Settings closes is not where Settings went)
    let apps = []; try { apps = sh?.openApps?.() || []; } catch (_) {}
    const w = { kind, id, before, apps, snap: null, t: 0 };
    cur.aside = w; keycaps(false);
    hearClosed();
    paintCog();
  }
  // The shell has opened what the Look asked for: what is in front now is what closing must take away.
  function opened() {
    const w = cur?.aside; if (!w) return;
    try { w.snap = shellAdapter()?.route?.() || {}; } catch (_) { w.snap = {}; }
  }
  function back() {
    if (!cur) return;
    clearTimeout(cur.aside?.t); cur.aside = null;
    cur.away = false; delete cur.root.dataset.away; if (isDoc) delete document.documentElement.dataset.lookAway;
    if (cur.keyed) { cur.keyed = false; ownMark(cur.look); }
    paintPlace();
    // Nothing the shell opened stays in front of (or behind) the Look: Settings left open closes.
    try { const sh = shellAdapter(); if (sh?.settingsOpen?.()) sh.closeSettings?.(); } catch (_) {}
    paintCog(); try { cur.frame.focus(); } catch (_) {}
  }
  /* The Settings cog: the shell's own button, drawn over the Look in exactly the place Classic has it (wizard-ux issue
   * 3095). It is measured from the shell under the Look (phone: top right of Home; desktop: where the worn layout keeps
   * it), so it never moves whatever the Look draws; a Look cannot reach it (it is outside the sandboxed frame). */
  const COG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  // What the copy keeps of the shell's button (its type and ink) and of each part of its cog icon, as drawn now. Only the
  // icon is copied, never the button's own box: in AI apps the shell's Settings is a full-width panel row (icon in a
  // tinted square, a label), and a copy of that row over a Look was a long empty bar (try-wizard issue 451).
  const BOX = ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'color'];
  const PART = ['display', 'width', 'height', 'color', 'fill', 'stroke', 'strokeWidth', 'opacity', 'maskImage', 'webkitMaskImage', 'maskSize', 'webkitMaskSize', 'maskPosition', 'webkitMaskPosition', 'maskRepeat', 'webkitMaskRepeat'];
  const cogAt = {};
  function shellCog() {
    if (!isDoc) return null;
    try {
      for (const b of document.querySelectorAll('button[aria-label^="Settings"], #settingsBtn')) {
        if (b.closest('.wos-look, .st-root, [hidden], [inert]')) continue;
        // Wholly on screen only: a cog on a phone tab that is sliding or scrolled aside (Home while Messages is in
        // front) is not Classic's spot, so the last good spot (or Classic's own) is kept instead.
        const r = b.getBoundingClientRect?.(); if (!r || r.width < 12 || r.height < 12 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) continue;
        const cs = getComputedStyle(b); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
        return { b, r, cs };
      }
    } catch (_) {}
    return null;
  }
  // The cog is one compact round button everywhere (phone, desktop top bar, the AI apps panel): as tall as the shell's
  // button, 32 to 44 px, centred on the shell's own icon, so it sits exactly where Classic's cog icon is.
  function cogCircle(r, icon) {
    const size = Math.round(Math.min(44, Math.max(32, Math.min(r.width, r.height), (icon ? Math.max(icon.width, icon.height) : 0) + 12)));
    const cx = icon ? icon.left + icon.width / 2 : r.left + r.width / 2, cy = icon ? icon.top + icon.height / 2 : r.top + r.height / 2;
    const vw = globalThis.innerWidth || 0, vh = globalThis.innerHeight || 0;
    const left = Math.round(vw ? Math.min(Math.max(0, cx - size / 2), vw - size) : cx - size / 2);
    const top = Math.round(vh ? Math.min(Math.max(0, cy - size / 2), vh - size) : cy - size / 2);
    return { left, top, width: size, height: size };
  }
  function cogIcon(b) {
    const svg = b.querySelector('svg'); if (!svg) return null;
    const ir = svg.getBoundingClientRect?.(); if (!ir || ir.width < 4 || ir.height < 4) return null;
    const parts = [svg, ...svg.querySelectorAll('*')].map(n => { const s = getComputedStyle(n); return Object.fromEntries(PART.map(k => [k, s[k] || ''])); });
    return { html: svg.outerHTML, rect: ir, parts };
  }
  function placeCog() {
    const c = cur?.root.querySelector('.wos-look-cog'); if (!c) return;
    const type = shellType(), dock = type === 'phone';
    // Phone: the cog sits on Classic's gear, top right of Home, the same spot in every Look (wizard-ux issue 3174: never
    // bottom right), drawn like Home in the Look's own ink, not copied from Classic's paint, so it stays readable on any
    // Look (Classic's grey was 2.3:1 on Retro 98's grey disc, wizard-messenger issue 905). A desktop copies the shell's
    // own cog, icon, ink and place.
    const found = shellCog();
    if (found) {
      const { b, r, cs } = found, key = `${b.innerHTML}|${r.left}|${r.top}|${r.width}|${r.height}|${cs.color}|${cs.fontSize}`;
      if (cogAt[type]?.key !== key) {
        const icon = cogIcon(b);
        cogAt[type] = dock ? { key, ...cogCircle(r, icon?.rect), html: COG_SVG } : { key, ...cogCircle(r, icon?.rect), html: icon?.html || COG_SVG, box: Object.fromEntries(BOX.map(k => [k, cs[k] || ''])), parts: icon?.parts || null };
      }
    }
    // Before the shell has drawn its cog once: Classic's own spots (phone top right of Home, desktop top bar).
    const vw = globalThis.innerWidth || 0;
    const at = cogAt[type] || (type === 'phone' ? { left: vw - 56, top: 8, width: 44, height: 44, html: COG_SVG } : { left: vw - 73, top: 0, width: 32, height: 32, html: COG_SVG });
    if (c.__key !== (at.key || at.html)) {
      c.__key = at.key || at.html;
      c.innerHTML = at.html;
      for (const n of c.querySelectorAll('[id]')) n.removeAttribute('id');
      // The shell's own cog drawing and paint, part by part (a skin may draw it filled, as a line or as a mask).
      if (at.parts) [...c.querySelectorAll('*')].forEach((n, i) => { const s = at.parts[i]; if (s) for (const [k, v] of Object.entries(s)) if (v) n.style[k] = v; });
      c.classList.toggle('wos-look-cog-plain', !at.parts);
    }
    for (const k of BOX) c.style[k] = at.box?.[k] || ''; // (a phone has none: a desktop's box never stays on it)
    Object.assign(c.style, { left: at.left + 'px', top: at.top + 'px', width: at.width + 'px', height: at.height + 'px' });
    // Home: bottom left on a phone, by the Look's bottom menu (looks.css), right beside the cog on a desktop (on its inner
    // side, so both stay in the corner the desktop keeps free).
    const h = cur.root.querySelector('.wos-look-home'); if (!h) return;
    h.classList.toggle('wos-look-dock', dock);
    const hl = at.left + at.width / 2 > vw / 2 ? at.left - at.width - 8 : at.left + at.width + 8;
    Object.assign(h.style, dock ? { left: '', top: '', width: '', height: '' } : { left: hl + 'px', top: at.top + 'px', width: at.width + 'px', height: at.height + 'px' });
  }
  function paintCog() {
    const c = cur?.root.querySelector('.wos-look-cog'); if (!c) return;
    c.hidden = !!cur.away; // stepped aside: the shell's own screen (and its own cog) is in front
    const h = cur.root.querySelector('.wos-look-home');
    if (h) h.hidden = !!cur.away;
    if (!cur.away) placeCog();
  }
  // Home over a Look: the Look is Home, so the shell asks it to show its main view again.
  const HOME_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 3l9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>';
  function goHome() { if (cur && !cur.away) post({ event: 'home', data: null }); }
  function openSettings() {
    away('settings');
    try { shellAdapter()?.settings('appearance'); } catch (_) { back(); }
  }
  // While a Look is worn, the shell's own windows wear its colours (look.json `theme`): one rule that beats the skin's.
  function paintTheme(look) {
    if (!isDoc) return;
    let el = document.getElementById('wos-look-theme');
    const t = look?.theme, rules = look ? windowRules(look) : '';
    lookFont(look);
    if (!t && !rules) { el?.remove(); return; }
    if (!el) { el = document.createElement('style'); el.id = 'wos-look-theme'; document.head.append(el); }
    if (!t) { el.textContent = rules; return; } // a windows block without colours: the skin's colours, the Look's shape
    const { bg, ink, accent } = t, mix = (a, p, b) => `color-mix(in srgb, ${a} ${p}%, ${b})`;
    const vars = { bg, ink, 'ink-2': mix(ink, 74, bg), 'ink-3': mix(ink, 52, bg), line: mix(ink, 14, 'transparent'), 'line-2': mix(ink, 24, 'transparent'),
      violet: accent, 'violet-2': mix(accent, 72, ink), glass: mix(bg, 80, 'transparent'), 'glass-2': mix(bg, 90, ink), 'sk-win': mix(bg, 94, 'transparent'),
      'sk-dock': mix(bg, 96, 'black'), 'sk-dock-line': mix(ink, 10, 'transparent'), 'sk-dim': mix(bg, 75, 'transparent'), 'sk-space': '0', 'wz-base': bg, 'wz-panel': bg };
    el.textContent = `html[data-look="${look.id}"]{${Object.entries(vars).map(([k, v]) => `--${k}:${v} !important`).join(';')}}` + rules;
  }
  // The Look's own font file (windows.font), added to the page's fonts as "wos-look-<id>" while the Look is worn.
  let fontFace = null;
  function lookFont(look) {
    try {
      if (fontFace) { document.fonts?.delete(fontFace); fontFace = null; }
      const f = look?.windows?.font;
      if (!f || typeof FontFace !== 'function' || !document.fonts) return;
      fontFace = new FontFace(`wos-look-${look.id}`, cssUrl(f), { display: 'swap' });
      document.fonts.add(fontFace); fontFace.load().catch(() => {});
    } catch (_) { fontFace = null; }
  }
  /* look.json `windows` as rules (wizard-ux issue 3127), from the sanitised values only. They apply while the Look has
   * stepped aside for what it opened (data-look-away), so the cog over the Look stays the shell's own, unrestyled; the
   * card chrome (radius, edge, shadow) is the placed window's (data-look-place) and a desktop window's. */
  const cssUrl = u => `url("${String(u).replace(/["\\\n\r()]/g, c => encodeURIComponent(c))}")`;
  function windowRules(look) {
    const w = look.windows; if (!w) return '';
    const S = `html[data-look="${look.id}"][data-look-away]`, card = `html[data-look="${look.id}"][data-look-place] body,${S} .win`, bar = `${S} :is(.ch-head,.wbar,.st-page-head,.aad-ctop)`;
    const out = [];
    if (w.font || w.fontFallback) {
      const fam = (w.font ? `"wos-look-${look.id}",` : '') + FALLBACKS[w.fontFallback || 'sans'];
      out.push(`${S}{--wz-font-ui:${fam};--wz-font-display:${fam}}${S} body{font-family:var(--wz-font-ui) !important}${S} body :is(button,input,textarea,select){font-family:var(--wz-font-ui)}`);
    }
    const chrome = [];
    if (w.radius !== undefined) { chrome.push(`border-radius:${w.radius}px`); out.push(`${S}{--wz-radius:${Math.min(w.radius, 18)}px}`); }
    if (w.border) chrome.push(`border:${w.border.width}px ${w.border.style} ${w.border.color}`);
    if (w.shadow) chrome.push(`box-shadow:${SHADOWS[w.shadow]}`);
    if (chrome.length) out.push(`${card}{${chrome.map(c => c + ' !important').join(';')}}`);
    if (w.titlebar === 'plain') out.push(`${bar}{background:transparent !important;border-bottom-color:transparent !important}`);
    if (w.titlebar === 'banner') out.push(`${bar}{background:var(--violet) !important;border-bottom-color:transparent !important}${bar},${bar} :is(b,h3,span,button,.ti){color:var(--bg) !important}`);
    if (w.titlebar === 'tab') out.push(`${bar}{background:color-mix(in srgb,var(--violet) 16%,transparent) !important;border-bottom:3px solid var(--violet) !important}`);
    const b = w.bubbles;
    if (b?.shape) {
      const r = { round: ['18px', '6px'], square: ['4px', '4px'], pill: ['24px', '24px'] }[b.shape];
      out.push(`${S} .msg .bub{border-radius:${r[0]} !important}${S} .msg.u .bub{border-bottom-right-radius:${r[1]} !important}${S} .msg.a .bub{border-bottom-left-radius:${r[1]} !important}`);
    }
    if (b?.owner) out.push(`${S} .msg.u .bub{background:${b.owner.bg} !important;color:${b.owner.ink} !important;border-color:transparent !important;--wz-owner-message:${b.owner.bg};--wz-on-owner-message:${b.owner.ink}}`); // parts drawn on the bubble (the voice note's button) follow it too
    if (b?.agent) out.push(`${S} .msg.a .bub{background:${b.agent.bg} !important;color:${b.agent.ink} !important;padding:10px 13px !important;max-width:88% !important}`);
    if (w.background) out.push(`${S} :is(.ch-msgs,.st-root){background-image:${cssUrl(w.background)} !important;background-size:cover !important;background-position:center !important}`);
    return out.join('');
  }
  // Where an opened window sits now (look.json windows.place for this shell): a phone takes sheet or full; a window too
  // small for a card or a panel takes full, and one too narrow for a side panel takes a card.
  // Where the desktop turns from its narrow layout (the phone's bar) to its wide one: ONE.from in layouts/ai-apps/desktop.js.
  const WIDE_FROM = 1100;
  const docScroll = () => { try { return /\bWizardOS-DocScroll\b/.test(navigator.userAgent); } catch (_) { return false; } };
  // The real window (never the placed one below: <html> stays the whole window).
  const screenSize = () => { const h = isDoc ? document.documentElement : null; return { vw: h?.clientWidth || globalThis.innerWidth || 0, vh: h?.clientHeight || globalThis.innerHeight || 0 }; };
  function placeNow(look) {
    const p = look?.windows?.place; if (!p) return 'full';
    const { vw, vh } = screenSize();
    // The Android app's chats scroll the whole document (WizardOS-DocScroll: html.wos-doc-scroll body is height:auto),
    // which a sheet cannot hold: the window stays full there (the style still applies).
    if (shellType() === 'phone') return vh >= 560 && !docScroll() ? p.phone : 'full';
    if (p.desktop === 'sheet') return vh >= 560 ? 'sheet' : 'full';
    if (vw < 760 || vh < 520) return 'full';
    // A wide window keeps the wide desktop inside the placed one (never narrower than WIDE_FROM inside its edge, where the
    // desktop's CSS and its layout would disagree): a side panel needs room for it and the Look beside it, else a card.
    if (vw >= WIDE_FROM && vw < WIDE_FROM + 44) return 'full';
    return (p.desktop === 'side-left' || p.desktop === 'side-right') && vw < WIDE_FROM + 300 ? 'center-card' : p.desktop;
  }
  /* The shell's layouts size themselves by the window (innerWidth / innerHeight: the desktop's window manager and the AI
   * apps panes and sizes, layouts/ai-apps desktop-sizes.js and desktop.js, the phone bar below 1100 px ONE.from, menus
   * kept on screen). While it is drawn as a placed window, the window it lays out in is that window, so it reads the
   * placed size and gets a resize; the real values come back (and another resize) once it is full again, or the Look is
   * gone. Only while placed; CSS (vw, media queries) keeps the real window, and the card clips what reaches past it. */
  let sized = null, resizing = false;
  function windowSize(on) {
    if (!isDoc || (!on && !sized)) return;
    try {
      if (on && !sized) {
        const b = document.body, own = k => Object.getOwnPropertyDescriptor(window, k);
        sized = { innerWidth: own('innerWidth'), innerHeight: own('innerHeight') };
        Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => b.clientWidth });
        Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => b.clientHeight });
      } else if (!on) {
        for (const [k, d] of Object.entries(sized)) { if (d) Object.defineProperty(window, k, d); else delete window[k]; }
        sized = null;
      }
      resizing = true; window.dispatchEvent(new Event('resize'));
    } catch (_) {} finally { resizing = false; }
  }
  function paintPlace(anchor) {
    if (!isDoc || !cur) return;
    const html = document.documentElement, place = cur.away ? placeNow(cur.look) : 'full';
    if (place === 'full') { delete cur.root.dataset.place; delete html.dataset.lookPlace; html.style?.removeProperty?.('--lk-min'); }
    else { cur.root.dataset.place = place; html.dataset.lookPlace = place; if (shellType() === 'desktop' && screenSize().vw >= WIDE_FROM) html.style?.setProperty?.('--lk-min', WIDE_FROM + 12 + 'px'); else html.style?.removeProperty?.('--lk-min'); }
    windowSize(place !== 'full');
    if (!anchor) return;
    // The window grows from the tapped spot (measured on the placed window, so it starts under the finger).
    try {
      // The Look's pixels start below the status bar (looks.css --lk-top); read as a style, since the frame's box is
      // 0 x 0 while the Look is aside.
      const r = document.body.getBoundingClientRect(), dy = parseFloat(getComputedStyle(cur.frame).top) || 0;
      html.style.setProperty('--look-from', `${anchor.x - r.left}px ${anchor.y + dy - r.top}px`);
      html.dataset.lookGrow = 'true';
      clearTimeout(paintPlace.t); paintPlace.t = setTimeout(() => { delete html.dataset.lookGrow; html.style.removeProperty('--look-from'); }, 450);
    } catch (_) {}
  }
  function mount(look) {
    if (!isDoc || cur?.look.id === look.id) return;
    unmount();
    const root = document.createElement('div'); root.className = 'wos-look'; root.dataset.look = look.id;
    const frame = document.createElement('iframe');
    frame.className = 'wos-look-frame';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('allow', "geolocation 'none'; camera 'none'; microphone 'none'");
    frame.title = look.name;
    const cog = document.createElement('button');
    cog.type = 'button'; cog.className = 'wos-look-cog'; cog.setAttribute('aria-label', 'Settings'); cog.title = 'Settings';
    let press = 0, long = false;
    cog.addEventListener('pointerdown', () => { long = false; clearTimeout(press); press = setTimeout(() => { long = true; state.skipped = 'door'; unmount(); notice(`Classic for now. ${look.name} comes back next time.`); }, LONG_PRESS); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) cog.addEventListener(t, () => clearTimeout(press));
    cog.addEventListener('click', () => { if (!long) openSettings(); });
    cog.addEventListener('contextmenu', e => e.preventDefault());
    const home = document.createElement('button');
    home.type = 'button'; home.className = 'wos-look-home'; home.setAttribute('aria-label', 'Home'); home.title = 'Home';
    home.innerHTML = HOME_SVG; home.addEventListener('click', goHome);
    root.append(frame, home, cog);
    cur = { look, root, frame, ready: false, errors: [], loads: 0, away: false, aside: null, timer: 0, offClosed: null, feeds: {}, viewer: false };
    const mine = cur;
    frame.addEventListener('blur', () => { if (cur === mine) keycaps(false); });
    frame.addEventListener('load', () => { if (++mine.loads > 1 && cur === mine) fail(look, 'tried to leave its page'); });
    mine.timer = setTimeout(() => { if (cur === mine && !mine.ready) fail(look, 'did not start'); }, READY_MS);
    frame.src = look.entry;
    // Beside <body>, not in it: a placed window (look.json windows.place) is the shell's whole page drawn as a card over
    // the Look, so the Look must sit outside that page.
    document.documentElement.append(root);
    document.documentElement.dataset.look = look.id;
    ownMark(look);
    paintTheme(look);
    // The cog follows the shell's own one (a layout repaint, a resize, the phone turning).
    mine.cogTick = setInterval(() => { if (cur === mine && !mine.away && !document.hidden) placeCog(); }, 1500);
    paintCog();
    state.active = look.id; emit();
  }
  function unmount() {
    if (!cur) return;
    clearTimeout(cur.timer); clearInterval(cur.cogTick); clearTimeout(cur.aside?.t); unfeed(cur); try { cur.offClosed?.(); } catch (_) {} cur.root.remove(); cur = null; watching = false; lastRows = '';
    if (liveOff) { try { liveOff(); } catch (_) {} liveOff = null; }
    if (appsOff) { try { appsOff(); } catch (_) {} appsOff = null; } lastApps = '';
    if (isDoc) { delete document.documentElement.dataset.look; delete document.documentElement.dataset.lookOwn; delete document.documentElement.dataset.lookAway; delete document.documentElement.dataset.lookPlace; delete document.documentElement.dataset.lookGrow; document.documentElement.style?.removeProperty?.('--lk-min'); }
    windowSize(false); // gone while a window was placed (Classic picked from Settings, the switch off): the real window again
    paintTheme(null);
    state.active = null; emit();
  }
  function watch() {
    if (watching) return; watching = true;
    const L = window.WizLive; if (!L?.onChange) return;
    let t = 0;
    const push = () => { if (!cur || !watching) return; const rows = chatRows(L.sessions, L, cur.look.permissions), key = JSON.stringify(rows); if (key === lastRows) return; lastRows = key; post({ event: 'chats', data: rows }); };
    liveOff = L.onChange(() => { clearTimeout(t); t = setTimeout(push, 400); });
  }
  /* apps.watch (wizard-ux issue 3206): the apps rows again whenever the shell reports a change (a desk or window came or
   * went), sent only when they differ, at most every APPS_MS. */
  const APPS_MS = 500;
  function watchApps() {
    if (appsOff || !cur) return;
    const sh = shellAdapter(); if (!sh?.onChanged) return;
    const mine = cur;
    lastApps = JSON.stringify(appRows(sh));
    let t = 0, at = 0;
    const push = () => { t = 0; if (cur !== mine) return; at = Date.now(); const rows = appRows(shellAdapter() || sh), key = JSON.stringify(rows); if (key === lastApps) return; lastApps = key; post({ event: 'apps', data: rows }); };
    appsOff = sh.onChanged(() => { if (!t) t = setTimeout(push, Math.max(120, APPS_MS - (Date.now() - at))); });
  }
  /* Wizard's ⌥ keys inside a Look (wizard-ux issue 3206). The Look's frame is an opaque origin, so a key pressed in it never
   * reaches the shell: look-api.js sends each keydown / keyup that carries ⌥ (and ⌥ itself), and the shell plays it into
   * its own key handling as if it had been pressed in Classic. Only while the frame has the keyboard and the Look is in
   * front, and a ⌥ + key only with the browser's user activation (a real key press in the frame activates the shell, a
   * page that only posts messages never does). Settings and Home are the Look's own two buttons over it: their keys do
   * what those buttons do, and while ⌥ is held each shows its key. Esc: nothing of the shell is in front of the Look, so
   * it only puts the keycaps away (Classic's Esc there would close a window the owner cannot see). Whatever a played key
   * puts in front (the composer, Settings, a chat, an app), the Look steps aside for and comes back after. */
  const word = v => (typeof v === 'string' && v.length <= 32 ? v : '');
  const lookKeys = () => {
    if (shellType() === 'phone') return null;
    return window.WosSkinHost?.layout === 'ai-apps' ? { settings: ['KeyS', 'S'], home: ['KeyH', 'H'] } : { settings: ['Comma', ','], home: ['Backquote', '`'] };
  };
  function keycaps(on) {
    if (!cur) return;
    clearTimeout(keycaps.t);
    const k = on ? lookKeys() : null;
    for (const [sel, name] of [['.wos-look-cog', 'settings'], ['.wos-look-home', 'home']]) { const b = cur.root.querySelector(sel); if (b) { if (k) b.dataset.key = k[name][1]; else delete b.dataset.key; } }
    if (k) cur.root.dataset.keys = 'true'; else delete cur.root.dataset.keys;
  }
  /* The Wizard keys a Look may press (wizard-ux issue 3206), and the permission each would use; null = it only moves
   * between and around the owner's own windows (the browser boundary's list). Keys that speak (⌥V C D, ⌥S on the
   * desktop), send, or act on a chat (archive, snooze, …: with the Look in front no chat is in front) never cross. */
  const KEY_PERMS = Object.freeze({
    KeyN: 'compose.open', KeyK: 'chats.list', ArrowDown: 'chats.open', ArrowUp: 'chats.open', KeyO: 'apps.open', KeyA: 'apps.open', Space: 'apps.open',
    ...Object.fromEntries(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'].map(d => [d, 'apps.open'])),
    ...Object.fromEntries(['Backquote', 'BracketLeft', 'BracketRight', 'KeyF', 'KeyT', 'KeyW', 'KeyL', 'KeyR', 'KeyH', 'Minus', 'Equal', 'Slash'].map(k => [k, null])),
  });
  const keyAllowed = (look, code, ctrl, meta) => {
    if (ctrl || meta || !Object.prototype.hasOwnProperty.call(KEY_PERMS, code)) return false;
    const need = KEY_PERMS[code];
    return !need || (Array.isArray(look?.permissions) && look.permissions.includes(need));
  };
  function relayKey(a) {
    const c = cur; if (!c || !isObj(a) || !isDoc) return false;
    const type = a.type === 'keydown' || a.type === 'keyup' ? a.type : '', key = word(a.key);
    let code = word(a.code);
    if (!type || !key) return false;
    try { if (document.activeElement !== c.frame || (typeof document.hasFocus === 'function' && !document.hasFocus())) return false; } catch (_) { return false; }
    const bare = key === 'Alt', alt = a.alt === true || bare, shift = a.shift === true, ctrl = a.ctrl === true, meta = a.meta === true, repeat = a.repeat === true;
    // The frame can make a key up (user activation only says some input happened), so only the keys in KEY_PERMS cross,
    // each only for a Look holding the permission it would use; ⌥ itself always comes as the left one (⌥Space is the
    // picker then, never voice), as the browser boundary does for a sandboxed app (desktop/desktop-boundarykeys.js).
    if (bare) code = 'AltLeft';
    else if (alt && key !== 'Escape' && !(Object.values(lookKeys() || {}).some(k => k[0] === code)) && !keyAllowed(c.look, code, ctrl, meta)) return false;
    // Stepped aside with the keyboard still in the hidden frame: Esc is the shell's, to close what is in front.
    if (c.away) { if (key === 'Escape' && !alt && (type === 'keyup' || navigator.userActivation?.isActive === true)) try { (document.body || document.documentElement).dispatchEvent(new KeyboardEvent(type, { key, code, repeat, bubbles: true, cancelable: true })); } catch (_) {} return key === 'Escape'; }
    if (key === 'Escape') { if (type === 'keydown') keycaps(false); return true; }
    if (!alt) return false;
    if (bare) { if (type === 'keyup') keycaps(false); else if (!repeat && !shift && !ctrl && !meta) { clearTimeout(keycaps.t); keycaps.t = setTimeout(() => { if (cur === c && !c.away) keycaps(true); }, 300); } }
    else if (type === 'keydown') {
      keycaps(false);
      if (navigator.userActivation?.isActive !== true) return false;
      const k = lookKeys();
      if (k && !shift && !ctrl && !meta && (code === k.settings[0] || code === k.home[0])) { if (!repeat) { if (code === k.settings[0]) openSettings(); else goHome(); } return true; }
    }
    const sh = shellAdapter();
    let before = {}, st = false; const layers = layersOf(sh); try { before = sh?.route?.() || {}; st = !!sh?.settingsOpen?.(); } catch (_) {}
    try { (document.body || document.documentElement).dispatchEvent(new KeyboardEvent(type, { key, code, altKey: alt, shiftKey: shift, ctrlKey: ctrl, metaKey: meta, repeat, bubbles: true, cancelable: true, composed: true })); } catch (_) { return false; }
    if (type !== 'keydown' || bare) return true;
    setTimeout(() => {
      if (cur !== c || c.away) return;
      let r = {}, now = false; try { r = sh?.route?.() || {}; now = !!sh?.settingsOpen?.(); } catch (_) {}
      const el = document.activeElement, moved = !!el && el !== c.frame && el !== document.body && !c.root.contains(el);
      if (now && !st) { away('settings', '', null, before, true); opened(); }
      else if ((!r.home && !same(r, before)) || moved || layersOf(sh) > layers) { away('key', '', null, before, true); if (cur.aside) cur.aside.layers = layers; opened(); }
      else if (r.home && !before.home) goHome();
    }, CLOSE_SETTLE_MS);
    return true;
  }
  /* Home's readings for a Look (wizard-ux issue 3204). The Look's frame counts as a viewer of them (WosResources.watch),
   * so while it is on screen they refresh at Home's own pace; no polling of its own. A *.watch push goes only when the
   * answer changed (a new reading time alone is no change), at most once every FEED_GAP. */
  const FEED_GAP = 2000, FRESH_MS = { system: 20000, ai: 70000 };
  const sources = () => ({ resources: window.WosResources, usage: window.WosUsage, bell: window.WosBell, updates: window.WosUpdates, drafts: window.WosChat?.drafts });
  function viewer(c) {
    if (!c || c.viewer) return; c.viewer = true;
    try { window.WosResources?.watch?.(c.frame); } catch (_) {}
  }
  function fresh(kind) {
    const R = window.WosResources; if (!R || !cur) return;
    viewer(cur);
    const st = R.state || {}, at = kind === 'ai' ? st.aiAt : st.serverAt;
    if (Date.now() - (at || 0) < FRESH_MS[kind]) return;
    return Promise.race([Promise.resolve().then(() => R.update?.(true)).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
  }
  const FEEDS = { system: () => systemOf(window.WosResources), ai: () => aiOf(window.WosResources, window.WosUsage), notifications: () => notesOf(window.WosBell),
    drafts: () => draftsOf(window.WosChat?.drafts, window.WizLive?.sessions, cur?.look?.permissions) };
  const feedKey = d => JSON.stringify(d, (k, v) => k === 'at' ? undefined : v);
  function feed(kind) {
    const c = cur; if (!c || c.feeds[kind] || !FEEDS[kind]) return;
    const f = c.feeds[kind] = { last: feedKey(FEEDS[kind]()), sent: 0, t: 0, off: null };
    const push = () => {
      f.t = 0; if (cur !== c) return;
      const d = FEEDS[kind](), k = feedKey(d); if (k === f.last) return;
      const wait = f.sent + FEED_GAP - Date.now(); if (wait > 0) { f.t = setTimeout(push, wait); return; }
      f.last = k; f.sent = Date.now(); post({ event: kind, data: d });
    };
    const poke = () => { if (!f.t) push(); };
    if (kind === 'notifications') { try { f.off = window.WosBell?.watch?.(poke) || null; } catch (_) {} return; }
    // A draft saved or sent here (chat-kit's wos:drafts-keys), on another tab (storage), or its chat renamed or gone.
    if (kind === 'drafts') {
      const st = e => { if (!e || e.key == null || e.key === 'wos.chat.drafts.v1') poke(); };
      window.addEventListener('wos:drafts-keys', poke); window.addEventListener('storage', st);
      let live = null; try { live = window.WizLive?.onChange?.(poke) || null; } catch (_) {}
      f.off = () => { window.removeEventListener?.('wos:drafts-keys', poke); window.removeEventListener?.('storage', st); try { live?.(); } catch (_) {} };
      return;
    }
    viewer(c);
    window.addEventListener('wos:resources', poke);
    f.off = () => window.removeEventListener?.('wos:resources', poke);
  }
  function unfeed(c) { for (const f of Object.values(c?.feeds || {})) { clearTimeout(f.t); try { f.off?.(); } catch (_) {} } }
  if (isDoc) window.addEventListener('resize', () => { if (resizing) return; if (cur && !cur.away) placeCog(); else if (cur) paintPlace(); });
  if (isDoc) window.addEventListener('message', async e => {
    const c = cur; if (!c || e.source !== c.frame.contentWindow) return;
    const m = e.data; if (!isObj(m) || m.api !== API || typeof m.op !== 'string') return;
    const msgId = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
    if (m.op === 'ready') { c.ready = true; clearTimeout(c.timer); hearClosed(); }
    if (m.op === 'key') { relayKey(m.args); return; } // no answer: a key is fire and forget
    if (m.op === 'error') {
      const now = Date.now(); c.errors = c.errors.filter(t => now - t < ERROR_WINDOW); c.errors.push(now);
      if (c.errors.length >= ERRORS) return fail(c.look, 'kept failing');
    }
    const r = await handle(m.op, m.args, { look: c.look, shellType: shellType(), options: () => optionsOf(c.look, state.chosen.options), shell: shellAdapter, live: () => window.WizLive, theme, away, opened, back, exit: () => choose(CLASSIC), watch, sources, fresh, feed, watchApps, key: relayKey });
    if (cur === c && msgId !== null) post({ id: msgId, ...r });
  });

  /* What this load should wear: the chosen Look when the switch is on, it is installed, allowed here and consented. */
  let settling = false;
  async function settle() {
    if (!on() || pinnedSession()) { unmount(); return; }
    const id = state.chosen.id;
    if (id === CLASSIC || state.skipped) { unmount(); return; }
    if (settling) return; settling = true;
    try {
      const looks = await list();
      const look = looks.find(l => l.id === state.chosen.id);
      if (!on() || state.skipped || !look || !look.shells.includes(shellType()) || !consented(look)) { unmount(); return; }
      mount(look);
    } finally { settling = false; }
  }

  /* ---- Settings › Look: the Looks grid first (Classic, then each installed Look), then the picked Look's options ---- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function card(id, name, by, preview, pressed) {
    const img = preview ? `<img src="${esc(preview)}" alt="" loading="lazy">` : '<span class="lk-classic" aria-hidden="true"></span>';
    return `<button type="button" class="skp-card lk-card" data-look-pick="${esc(id)}" aria-pressed="${pressed}" aria-label="${esc(name)}${by ? ' by ' + esc(by) : ''}"><span class="skp-mini lk-mini" aria-hidden="true">${img}</span><span class="skp-nm">${esc(name)}</span>${by ? `<small class="lk-by">by ${esc(by)}</small>` : ''}</button>`;
  }
  function settingsHtml() {
    if (!state.looks) { void list().then(emit); return '<div class="lk-looks"><h4>Looks</h4><p class="st-note">Loading Looks…</p></div>'; }
    const chosen = state.chosen.id, look = state.looks.find(l => l.id === chosen);
    const fits = state.looks.filter(l => l.shells.includes(shellType()));
    // A gallery Look (index.json `gallery`) joins the grid once the owner wears it; until then it waits under More Looks.
    const more = fits.filter(l => state.gallery.has(l.id) && l.id !== chosen);
    // Classic's colours ride on its card as dots (wizard-ux issue 3192): one Look page, no Classic sub-page.
    const dots = window.WosSettings?.classicColoursHtml?.() || '', classic = card(CLASSIC, 'Classic', '', new URL('looks/classic-preview.png', document.baseURI).href, chosen === CLASSIC || !look);
    const cards = [dots ? `<div class="lk-classic-cell">${classic}${dots}</div>` : classic,
      ...fits.filter(l => !more.includes(l)).map(l => card(l.id, l.name, l.author, l.preview, l.id === chosen))].join('');
    const moreHtml = more.length ? `<div class="lk-more"><h4>More Looks</h4><p class="st-note">Not installed. Tap one to wear it.</p><div class="skp lk-grid" role="group" aria-label="More Looks">${more.map(l => card(l.id, l.name, l.author, l.preview, false)).join('')}</div></div>` : '';
    let below = '';
    if (look && !consented(look)) {
      const can = words(look.permissions);
      below += `<div class="lk-consent st-group" data-look-consent="${esc(look.id)}"><h4>Turn on ${esc(look.name)}?</h4><p class="st-note">${esc(look.name)}${look.author ? ' by ' + esc(look.author) : ''} is your own Look. It runs walled off from Wizard${can.length ? ' and can only:' : ' and can do nothing beyond drawing itself.'}</p>${can.length ? `<ul class="lk-can">${can.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}<button type="button" class="st-wide wz-button secondary" data-look-consent-go="${esc(look.id)}">Turn on on this device</button></div>`;
    }
    if (look && look.options.length) {
      const vals = optionsOf(look, state.chosen.options);
      below += `<div class="st-group lk-options"><h4>${esc(look.name)}</h4>${look.options.map(o => o.type === 'toggle'
        ? `<button type="button" class="st-row tw-row" role="switch" aria-checked="${vals[o.id]}" data-look-toggle="${esc(o.id)}"><span class="st-tx"><b>${esc(o.label)}</b></span></button>`
        : `<label class="st-row wz-row"><span class="st-tx"><b>${esc(o.label)}</b></span><select data-look-option="${esc(o.id)}" aria-label="${esc(o.label)}">${o.values.map(v => `<option value="${esc(v)}"${v === vals[o.id] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`).join('')}</div>`;
    }
    if (state.skipped === 'failed' && state.notice) below += `<p class="st-note lk-notice">${esc(state.notice)}</p>`;
    return `<div class="lk-looks"><h4>Looks</h4><div class="skp lk-grid" role="group" aria-label="Looks">${cards}</div>${below}${moreHtml}</div>`;
  }
  // After a pick: once the Look is on screen, Settings closes (it never stays open under or over the Look).
  function closeSettingsFor(id) {
    const sh = shellAdapter();
    let n = 0;
    const t = setInterval(() => {
      if (++n > 40 || state.chosen.id !== id) return clearInterval(t);
      if (cur?.look.id !== id) return; // still loading the list or the frame
      clearInterval(t);
      try { if (sh?.settingsOpen?.()) sh.closeSettings?.(); } catch (_) {}
      if (cur.away) back();
    }, 100);
  }
  // Registered only while the switch is on, so with it off Settings is exactly as it was (no entry, no search words).
  let unregister = null;
  function register() {
    if (!on()) { if (unregister) { const u = unregister; unregister = null; u(); } return; }
    if (unregister || !window.WosSettings?.register) return;
    unregister = window.WosSettings.register({ id: 'looks', page: 'appearance', aliases: ['looks', 'look-picker'], available: () => on(),
      html: () => settingsHtml(),
      enter() { void list(true).then(emit); },
      act(ctx, el) {
        // Picking a Look closes Settings and shows the Look (wizard-ux issue 3095); Classic keeps Settings where it is.
        // A colour dot on Classic's card wears that colour, and Classic with it; Settings stays on Look.
        const dot = el.closest('[data-classic-colour], [data-classic-ownskin]');
        if (dot) { if (state.chosen.id !== CLASSIC) choose(CLASSIC); if (dot.dataset.classicOwnskin) window.WosSettings.wearOwnSkin(dot.dataset.classicOwnskin, ctx); else window.WosSettings.wearColour(dot.dataset.classicColour, ctx); return true; }
        const pick = el.closest('[data-look-pick]'); if (pick) { const id = pick.dataset.lookPick; choose(id); if (id !== CLASSIC) closeSettingsFor(id); return true; }
        const go = el.closest('[data-look-consent-go]'); if (go) { consent(state.looks?.find(l => l.id === go.dataset.lookConsentGo)); return true; }
        const t = el.closest('[data-look-toggle]'); if (t) { setOption(t.dataset.lookToggle, t.getAttribute('aria-checked') !== 'true'); return true; }
        return false;
      },
      input(ctx, el) { if (el.matches?.('[data-look-option]')) setOption(el.dataset.lookOption, el.value); },
    });
  }

  window.WosLooks = { API, SWITCH, CLASSIC, OPS, PERMS, WINDOWS, PLACES, SETTINGS_PAGES, words, ownOf, manifest, optionsOf, chatRows, handle,
    countsOf, systemOf, aiOf, notesOf, draftsOf, updatesOf,
    get on() { return on(); }, get chosen() { return { ...state.chosen }; },
    get chosenName() { return state.chosen.id === CLASSIC ? 'Classic' : state.looks?.find(l => l.id === state.chosen.id)?.name || ''; }, get active() { return state.active; }, get state() { return { chosen: { ...state.chosen }, active: state.active, skipped: state.skipped, notice: state.notice, looks: state.looks?.map(l => l.id) || null }; },
    list, choose, adopt, consent, settle, setOption, subscribe: fn => { subs.add(fn); return () => subs.delete(fn); } };
  // A pinned app session (core/pin-doc.js) is one app, never a Look: no boot here, and settle() (also reached through
  // look-sync's adopt() or a choose()) never mounts one.
  function pinnedSession() {
    return window.WizPinDoc?.active === true || /[?&]app-session=/.test(location.search || '') || /app-session\.html$/.test(location.pathname || '');
  }
  if (!isDoc || pinnedSession()) return;
  // The switch lives on <html data-tweaks> (core/skin-host.js): settle whenever it changes, and once the page is up.
  const boot = () => { register(); void settle(); };
  try { new MutationObserver(() => { register(); void settle(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
