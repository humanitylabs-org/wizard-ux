/* Notifications bell on the Chats panel: a small bell beside search with the unread count from the installed
 * Notifications app (same origin, /notifications/api/count). Tapping it opens Notifications as an ordinary app
 * window, so it sits on a desk you can swipe to. Hidden entirely when no Notifications app is installed, and
 * hidden while a Notifications window is open: its desk mark already carries the same count as a badge, so the
 * owner sees one or the other, never both. Shells expose WizAppOpen(id) and call WosBell.paint() on window changes.
 *
 * Where each source's notifications go (Settings › Notifications; Miguel, 1–4 Nov 2026: one place per source, never
 * a badge AND a row): Chats · Badge · Morning report · Off, loudest to quietest (see "Routing" below). Chats = its items
 * wait in Chats (yellow threads with Open / Archive / Snooze, counted in Chats' Ready badge) and its icon shows no
 * count; Badge = the count on its own icon, nothing in Chats. Default (Miguel, 3 Nov 2026: "notifications should come
 * in the same place chat threads come in"): Chats, for Notifications' own alerts and for every app that publishes an
 * inbox feed; an app without a feed can only show a badge. Chats needs a package that lists inbox threads
 * (wizard/unified-inbox, on by default); without one everything is a badge. Saved on the box (Notifications
 * /api/routes), the same on every device; this device keeps a copy as the fallback.
 *
 * Where things go is one replaceable part, `notify-routing` (version 1): the stock part below is the levels above.
 * A trusted tweak (skin-host `notify` capability) may replace it whole; core only renders what the part answers and
 * never names a tweak. */
(() => {
  'use strict';
  const S = { unread: 0, needs: 0, ok: false, at: 0 };
  const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
  // Installed: openable as an app window, or present as a screenless agent app (its inbox then lives in Chats).
  const installed = () => !!((window.WizCanOpen && window.WizCanOpen('notifications')) || window.WizCore?.backendApps?.().some(a => a.id === 'notifications'));
  const store = (() => { try { return window.localStorage || null; } catch (e) { return null; } })();
  const readJson = (k, d) => { try { const v = JSON.parse(store?.getItem(k) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : d; } catch (e) { return d; } };
  const writeJson = (k, v) => { try { store?.setItem(k, JSON.stringify(v)); } catch (e) {} };

  /* ---- Routing: notification levels, one place per source (Miguel, 2–4 Nov 2026) ----
   * Chats · Badge · Morning report · Off, loudest to quietest. Morning report (stored `daily`) = one line in the next
   * Morning Report (its Overnight section reads Notifications /api/daily); only for Notifications' own alerts and System
   * notices, greyed out for an app's feed (Mail, Messenger), which would lose its point waiting a day. Off = no badge,
   * nothing in Chats, kept in Notifications' own history.
   * System: notices about Wizard itself (app updates, app connections, Wizard updates) come through Notifications but
   * route on their own rows (`system:<kind>`), default Morning report. One that needs the owner (tagged `needs-you`,
   * priority 4+, or a title asking for him) never goes quiet: it routes as Notifications. System notices set to Badge
   * count on the Settings cog; opening Settings › Notifications is seeing them. A notice is System when its sender tags
   * it `wizard-system,<kind>`, else by known title.
   * Saved ON THE BOX (Notifications /notifications/api/routes), so every device shows the same. This device's copy
   * (`wos.notify.route.v1`) is only the fallback: a cold start, Notifications not answering, or no Notifications app. A
   * choice made offline is sent on the next sync. One-time move: a box with nothing saved takes this device's saved
   * choices (the same key the old Badge | Chats picker and the opt-in levels tweak used) once, then the box wins. */
  const ROUTE_KEY = 'wos.notify.route.v1';
  const APPID = /^[a-z0-9][a-z0-9-]{0,63}$/;
  let ROUTES = readJson(ROUTE_KEY, {});
  const TO = ['chats', 'badge', 'daily', 'off'];
  const SYSTEM = [
    { kind: 'app-updates', name: 'App updates', title: /^(\d+ apps? updated|App updates need a look)$/i },
    { kind: 'connections', name: 'App connections', title: /^(App connection added|Connection needs your OK)$/i },
    { kind: 'wizard-updates', name: 'Wizard updates', title: /^(App Manager updated|Wizard ?OS updated|Your release needs you to finish an update)$/i }, // ' ?': notices saved before the one-word name (8 Nov 2026)
  ];
  const SYSID = /^system:([a-z-]{1,40})$/;
  const sysOf = id => { const m = SYSID.exec(String(id || '')); return m ? SYSTEM.find(k => k.kind === m[1]) || null : null; };
  const validId = id => APPID.test(id) || !!sysOf(id);
  const dailyOk = id => id === 'notifications' || !!sysOf(id);
  const LABEL = { chats: 'Chats', badge: 'Badge', daily: 'Morning report', off: 'Off' };
  // The Morning Report's own coffee cup (its house sigil, sigils.css .sg-coffee), so the choice reads as that app.
  const CUP = 'M95 233H349V234Q353 234 357 234Q382 234 399 251Q417 269 417 294Q417 318 399 336Q382 353 357 353Q346 353 337 350C317 389 275 413 222 413C148 413 95 364 95 296ZM244 209C243 206 242 203 241 200L241 198C240 196 240 195 240 192C240 191 240 190 240 189L240 188C240 187 240 187 240 186C240 184 241 182 241 180L242 178C242 176 243 174 244 172L245 170C245 168 246 167 247 165L248 163C248 161 249 160 250 159L252 156C252 155 252 154 253 153L255 149C255 148 256 148 256 147L258 143C258 142 259 142 259 141L261 136C261 136 261 136 261 135L262 130C262 129 262 129 262 129L263 122L263 122C263 122 263 122 263 122L262 115C262 115 262 114 262 114L259 106C259 105 258 105 258 104C258 101 261 99 263 99C265 99 267 100 268 102L272 110C273 110 273 111 273 112L276 119C276 120 276 121 276 122L276 122L277 128C278 129 278 129 278 130C278 130 278 130 278 130C278 131 278 131 278 131L278 137C278 137 278 138 278 138C278 139 278 140 278 140L277 145C277 146 277 146 277 146C277 147 277 148 277 149L276 153C276 155 276 156 275 157L274 161C274 162 274 163 274 164L273 168C273 169 272 170 272 171L272 174C272 175 271 175 271 176L271 179C271 179 271 179 271 180C271 180 271 180 271 181L271 183C271 183 271 184 271 184L272 186C272 186 272 186 272 187L273 189C273 189 274 189 274 190L278 196C280 199 281 202 281 206C281 215 273 223 263 223C257 223 252 220 248 215ZM166 209C164 206 163 203 163 200L163 198C162 196 162 195 162 192C162 191 162 190 162 189L162 188C162 187 162 187 162 186C162 184 162 182 163 180L163 178C164 176 164 174 165 172L166 170C167 168 167 167 168 165L170 163C170 161 171 160 172 159L173 156C174 155 174 154 175 153L177 149C177 148 177 148 178 147L180 143C180 142 180 142 180 141L182 136C182 136 182 136 183 135L184 130C184 129 184 129 184 129L184 122L184 122C184 122 184 122 184 122L183 115C183 115 183 114 183 114L181 106C180 105 180 105 180 104C180 101 182 99 185 99C187 99 189 100 190 102L194 110C194 110 195 111 195 112L197 119C198 120 198 121 198 122L198 122L199 128C199 129 199 130 199 130C199 131 199 131 199 131L200 137C200 137 200 138 200 138C200 139 200 140 199 140L199 145C199 146 199 146 199 146C199 147 199 148 199 149L198 153C198 155 197 156 197 157L196 161C196 162 196 163 195 164L194 168C194 169 194 170 194 171L193 174C193 175 193 175 193 176L193 179C193 179 193 179 193 180C193 180 193 180 193 181L193 183C193 183 193 184 193 184L193 186C194 186 194 186 194 187L195 189C195 189 195 189 196 190L200 196C202 199 203 202 203 206C203 215 195 223 185 223C179 223 173 220 170 215ZM347 322Q352 324 357 324Q370 324 379 315Q388 306 388 294Q388 281 379 272Q370 263 357 263Q353 263 349 264V296C349 305 348 314 347 322Z';
  const ICON = { daily: { viewBox: '0 0 512 512', d: CUP, cls: 'wos-route-mr' }, off: { viewBox: '0 0 16 16', circle: [8, 8, 5.5], d: 'M4.2 11.8l7.6-7.6' } };
  // Which System kind a Notifications item is: the sender's tags (`wizard-system` + kind), else its known title.
  function sysKind(it) {
    if (!it || it.app) return null;
    const tags = Array.isArray(it.tags) ? it.tags.map(String) : [];
    if (tags.includes('wizard-system')) { const k = SYSTEM.find(k => tags.includes(k.kind)); if (k) return k; }
    const t = String(it.title || '').trim();
    return SYSTEM.find(k => k.title.test(t)) || null;
  }
  // Needs the owner: tagged so, high priority, or a title that asks for him. Never silenced by a System row.
  const needsYou = it => (Array.isArray(it.tags) && it.tags.includes('needs-you')) || (Number(it.priority) || 3) >= 4
    || /need(s)? (a look|your OK|you)/i.test(String(it.title || ''));
  /* The app a Notifications item is about (Miguel, 4 Nov 2026: the agent's group held Sniper scans, backups and sales):
   * its sender tags it `app:<id>` (the cron relay's CRON_JOB_APPS, notify's `app`). It is then listed under that app
   * (its name, its mark) and goes where that app's notifications go; one that needs the owner keeps following
   * Notifications' own choice, like System notices. An app this device does not know leaves it the agent's own; a
   * saved choice for that app on the box (Settings › Notifications lists only installed apps) is knowing it, so an app
   * missing from this device's app list still keeps its own items (wizard-ux issue 2553: Messenger = Badge piled 45
   * Messenger messages into Chats as "45 alerts from Oscar"). */
  const APP_TAG = /^app:([a-z0-9][a-z0-9-]{0,63})$/;
  function appInstalled(id) {
    if (!id || id === 'notifications' || id === 'wizard') return false;
    try { if ((window.WizCore?.apps?.('mobile')?.APPS || []).some(a => a && a.id === id)) return true; } catch (e) {}
    try { if ((window.WizCore?.backendApps?.() || []).some(a => a && a.id === id)) return true; } catch (e) {}
    return false;
  }
  function fromOf(it) {
    if (!it || it.app) return '';
    const tag = (Array.isArray(it.tags) ? it.tags : []).map(t => APP_TAG.exec(String(t))?.[1]).find(Boolean);
    const id = tag || (typeof it.from === 'string' && APPID.test(it.from) ? it.from : '');
    return appInstalled(id) || (id && id !== 'notifications' && id !== 'wizard' && own(id) !== undefined) ? id : '';
  }
  // An app this device's list does not name yet still reads as a name: the launcher's display name when it has one
  // ('messenger' -> 'Messages', wizard-messenger#742), else the id capitalised ('wizard-mail' -> 'Wizard mail').
  const launcherName = id => { try { const d = window.WizLauncher?.displayName?.({ id, name: id }); return typeof d === 'string' && d && d !== id ? d : ''; } catch (_) { return ''; } };
  const fromNameOf = id => { const n = appName(id); return n === id ? launcherName(id) || id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ') : n; };
  const LV = { notes: [], snapshot: null, seen: new Set(), sync: { at: 0, pending: {}, busy: false } };
  const unreadNote = i => !i.read && !i.archived && !LV.seen.has(i.id);
  const sourceOfNote = it => { const k = sysKind(it); return k && !needsYou(it) ? 'system:' + k.kind : 'notifications'; };
  const badgedSystem = () => LV.notes.filter(i => unreadNote(i) && sysOf(sourceOfNote(i)) && route(sourceOfNote(i)) === 'badge');
  const recentSystem = () => LV.notes.filter(i => sysKind(i)).sort((a, b) => b.time - a.time).slice(0, 8)
    .map(i => ({ title: i.title || sysKind(i).name, text: String(i.message || '').replace(/^[ \t]*MEDIA:[^\n]*$/gm, '').trim().slice(0, 160), time: i.time, fresh: unreadNote(i), needs: needsYou(i) }));
  /* The box copy: read every 30 s at most (and at once after a pick); a pick made while Notifications is down is kept
   * pending and sent on the next sync. GET/POST /notifications/api/routes only. */
  const ROUTES_URL = '/notifications/api/routes';
  async function getBoxRoutes() { const r = await timed(fetch(ROUTES_URL, { cache: 'no-store', credentials: 'same-origin' })); return r.ok ? r.json() : null; }
  async function saveBoxRoutes(routes) {
    const r = await timed(fetch(ROUTES_URL, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routes }) }));
    return !!r.ok;
  }
  const keepable = (k, v) => validId(k) && TO.includes(v) && (v !== 'daily' || dailyOk(k));
  async function syncRoutes(force) {
    const Y = LV.sync;
    if (!installed() || Y.busy || (!force && Date.now() - Y.at < 30e3)) return;
    Y.busy = true; Y.at = Date.now();
    try {
      const up = Object.keys(Y.pending).length ? { ...Y.pending } : null;
      if (up && await saveBoxRoutes(up)) for (const k of Object.keys(up)) if (Y.pending[k] === up[k]) delete Y.pending[k];
      const d = await getBoxRoutes();
      if (!d || !d.routes || typeof d.routes !== 'object') return;
      if (!d.saved) {
        // One-time move: a box with nothing saved takes this device's choices, then every device follows the box.
        const keep = {}; for (const [k, v] of Object.entries(ROUTES)) if (keepable(k, v)) keep[k] = v;
        if (Object.keys(keep).length) await saveBoxRoutes(keep);
        return;
      }
      HOST.adopt({ ...d.routes, ...Y.pending });
    } catch (e) {} finally { Y.busy = false; }
  }
  /* The stock `notify-routing` part. Every method is pure data; core escapes and renders it. */
  const STOCK = Object.freeze({
    // A source with no saved choice: apps and Notifications' own alerts start in Chats (Chats is the inbox), System in
    // the Morning report. An unknown or no-longer-allowed value reads as Badge, the quietest place that still shows it.
    route: (id, stored) => {
      const r = stored !== undefined ? stored : sysOf(id) ? 'daily' : 'chats';
      return TO.includes(r) && (r !== 'daily' || dailyOk(id)) ? r : 'badge';
    },
    accepts: (id, to) => keepable(id, to),
    choices: (id, name) => TO.map(to => ({ to, label: LABEL[to], ...(ICON[to] ? { icon: ICON[to] } : {}),
      ...(to === 'daily' ? { disabled: !dailyOk(id), title: dailyOk(id) ? 'One line in tomorrow’s Morning Report' : `${name} would lose its point waiting for the Morning Report` } : {}) })),
    quiet: (id, r) => r === 'off' || r === 'daily',   // true = no badge and nothing in Chats (kept in Notifications' history)
    carried: id => !!sysOf(id),                       // a source Notifications carries besides its own alerts
    sourceOf: it => sourceOfNote(it),                 // which source a Notifications item routes as
    name: id => sysOf(id)?.name || '',
    describe(r, off) {
      if (sysOf(r.id)) return r.route === 'daily' ? 'In the Morning Report · once a day' : r.route === 'off' ? 'Off · listed below' : r.route === 'chats' && !off ? 'In Chats' : 'Badge on the Settings cog';
      return r.route === 'daily' ? 'In the Morning Report · once a day' : r.route === 'off' ? 'Off · kept in its own history' : r.route === 'chats' && !off ? 'In Chats · no badge on its icon' : 'Badge on its icon · not in Chats';
    },
    // "Notifications go to", "App updates go to", "Messenger notifications go to" (never "Notifications notifications").
    ask: (id, name) => id === 'notifications' || sysOf(id) ? `${name} go to` : `${name} notifications go to`,
    moved(id, r, from, name) {
      const back = TO.includes(from) && from !== r ? from : r === 'badge' ? 'chats' : 'badge';
      const text = r === 'off' ? `${name} turned off · ` : r === 'daily' ? `${name} moved to the Morning Report · ` : `${name} moved to ${r === 'badge' ? 'badges' : 'Chats'} · `;
      return { back, text };
    },
    intro: () => ({ lead: [['Each app tells you in one place: a thread in '], ['Chats', true], [' that waits with Archive and Snooze, a '], ['Badge', true], [' on its icon, a line in the '], ['Morning report', true], [', or '], ['Off', true], ['. The Chats badge counts everything waiting in Chats.']],
      foot: installed() ? 'Every app listed starts in Chats. Apps not listed here only show badges. The same on every device.' : 'Every app listed starts in Chats. Apps not listed here only show badges. Saved on this device.' }),
    // More Settings groups: [{ key, title, hint, rows: [source ids], list?: { title, items } }]
    groups: () => installed() ? [{ key: 'sys', title: 'System', hint: 'About Wizard itself, not your apps. Anything that needs you, like a failed update, still reaches you as Notifications do.',
      rows: SYSTEM.map(k => 'system:' + k.kind), list: { title: 'Recent', items: LV.snapshot || recentSystem() } }] : [],
    // { n, label, short }: a count on the Settings cog and a row in Settings (System notices set to Badge).
    attention: () => { const n = badgedSystem().length; return n ? { n, label: 'new from Wizard', short: 'new' } : null; },
    readsAll: () => true,        // read Notifications' whole list even while it is not routed to Chats (System rows)
    notes(items) { LV.notes = Array.isArray(items) ? items : []; for (const id of [...LV.seen]) { const i = LV.notes.find(x => x.id === id); if (!i || i.read || i.archived) LV.seen.delete(id); } },
    picked(id, to) { LV.sync.pending = { ...LV.sync.pending, [id]: to }; void syncRoutes(true); },
    tick(force) { void syncRoutes(force); },
    // Opening Settings › Notifications is seeing the System notices: the cog clears, the list keeps their dots.
    entered() {
      LV.snapshot = recentSystem();
      const ids = badgedSystem().map(i => i.id); if (!ids.length) return;
      for (const id of ids) LV.seen.add(id);
      HOST.changed(); void mark(ids, { read: true });
    },
    left() { LV.snapshot = null; },
  });
  const PART = { version: 1, live: null };
  // The part as core calls it: the replacement while one is live, stock when it has no such method or it throws.
  // Hooks: notes(items), picked(id, to), tick(force), entered(), left(); a replacement may also take attach(host).
  const P = new Proxy({}, { get: (_, k) => (...args) => {
    const live = PART.live?.impl;
    if (live) {
      if (typeof live[k] === 'function') { try { return live[k](...args); } catch (e) {} }
      return undefined; // optional hooks belong to the replacement too; never leak into stock IO
    }
    return typeof STOCK[k] === 'function' ? STOCK[k](...args) : undefined;
  } });
  const own = id => Object.prototype.hasOwnProperty.call(ROUTES, id) ? ROUTES[id] : undefined;
  const route = id => { id = String(id || ''); return P.route(id, own(id)); };
  const chatsReady = () => !!window.WosSkinHost?.inboxList;
  // Effective: Chats only when Chats can list it (a package holds the inbox list) and, for an app, it has a feed.
  // Chats itself ('wizard') is the inbox and always keeps its own badge.
  function inChats(id) {
    id = String(id || '');
    if (!id || id === 'wizard' || route(id) !== 'chats' || !chatsReady()) return false;
    // An app's feed must be answering: one that went away or stays offline gets its own badge back (never nowhere).
    return id === 'notifications' || P.carried(id) ? installed() : known()[id]?.s === 'yes' && !FD.down[id];
  }
  // Quiet (a part's Off, say): no badge anywhere and nothing in Chats. Never true for the stock part.
  const isOff = id => { id = String(id || ''); return !!id && id !== 'wizard' && P.quiet(id, route(id)) === true; };
  // The source that decides one item: its app, else what the part says (stock: Notifications').
  const routeIdOf = it => it?.app ? String(it.app) : it?.from && !needsYou(it) ? String(it.from) : String(P.sourceOf(it) || 'notifications');
  // One item in Chats? An item Notifications carries for an app is there while that app is set to Chats and Chats can
  // list it (no feed of the app's own needed); everything else as its source decides.
  function itemInChats(it) {
    const id = routeIdOf(it);
    return it && !it.app && it.from && id === it.from ? route(id) === 'chats' && chatsReady() && installed() : inChats(id);
  }
  // Unread items Notifications carries for an app that are not in Chats (and not Off): they count on that app's badge.
  const carriedHere = i => i.from && !i.read && !i.archived && routeIdOf(i) === i.from && !itemInChats(i) && !isOff(i.from);
  function carriedCounts() {
    const n = {};
    for (const i of NOTES.all) if (carriedHere(i)) n[i.from] = (n[i.from] || 0) + 1;
    return n;
  }
  /* Looking at an app reads what its badge carries (issue 1701: Messenger showed 9 for days while its Inbox said "No
   * unread chats"; the 9 were agent notes nothing inside Messenger shows). app-services.js calls this when an app's
   * window comes into view in front. Needs-you items follow Notifications' own route, so they are never counted here
   * and never touched. A look before Notifications' list has loaded is kept and settled on the first read. */
  const LOOK = new Set();
  function looked(id) {
    id = String(id || ''); if (!appInstalled(id)) return 0;
    if (!NOTES.loaded) { LOOK.add(id); return 0; }
    const ids = NOTES.all.filter(i => i.from === id && carriedHere(i)).map(i => i.id);
    if (!ids.length) return 0;
    // The badge goes at once; a failed write brings it back on the reload mark() does.
    NOTES.all = Object.freeze(NOTES.all.map(i => ids.includes(i.id) ? Object.freeze({ ...i, read: true }) : i));
    paint(); void mark(ids, { read: true });
    return ids.length;
  }
  function setRoute(id, to) {
    id = String(id || ''); if (id === 'wizard' || P.accepts(id, to) !== true) return false;
    if (route(id) === to) return true;
    ROUTES = { ...ROUTES, [id]: to }; writeJson(ROUTE_KEY, ROUTES);
    P.picked(id, to);
    rerouted(); loadItems();
    return true;
  }
  // Something changed what goes where: drop items that no longer belong in Chats at once, recount every badge.
  // Items stay loaded (IN.all) so turning Chats back on shows them at once, with no read and no flicker.
  function rerouted() {
    const keep = Object.freeze(IN.all.filter(itemInChats));
    if (JSON.stringify(keep) !== JSON.stringify(IN.items)) { IN.items = keep; for (const fn of [...IN.subs]) { try { fn(IN.items); } catch (e) {} } }
    window.WizCore?.workspaceNav?.rerouted?.();
    paint();
    window.dispatchEvent(new CustomEvent('wizard:notify-route'));
    inboxChanged(); attentionChanged();
  }
  // What the part puts on the Settings cog; `wizard:notify-attention` fires when it changes.
  let ATT = '';
  function attention() {
    const a = P.attention(); const n = Math.max(0, Math.min(999, Number(a?.n) | 0));
    return n ? Object.freeze({ n, label: String(a.label || 'new').slice(0, 40), short: String(a.short || 'new').slice(0, 20) }) : null;
  }
  function attentionChanged() {
    const a = attention(), k = a ? JSON.stringify(a) : '';
    if (k !== ATT) { ATT = k; window.dispatchEvent(new CustomEvent('wizard:notify-attention', { detail: a })); }
  }
  /* Replace the part (skin-host `notify` capability). Returns a remover, or a reason: 'version' | 'methods' | 'taken'. */
  const REQUIRED = ['route', 'accepts', 'choices', 'quiet', 'carried', 'sourceOf'];
  function replaceRouting(impl, { owner = 'tweak', version } = {}) {
    if (version !== PART.version) return 'version';
    if (!impl || REQUIRED.some(m => typeof impl[m] !== 'function')) return 'methods';
    if (PART.live && PART.live.owner !== owner) return 'taken';
    const live = { impl, owner }; PART.live = live;
    try { impl.attach?.(HOST); } catch (e) {}
    rerouted(); loadItems();
    return () => { if (PART.live !== live) return; PART.live = null; rerouted(); loadItems(); };
  }
  // What a replacement may do back: read this device's saved choices, take the box's, ask for a recount, mark items.
  const HOST = Object.freeze({
    stored: () => ({ ...ROUTES }),
    adopt(next) {
      if (!next || typeof next !== 'object' || Array.isArray(next)) return false;
      const clean = {}; for (const [k, v] of Object.entries(next).slice(0, 200)) if (typeof v === 'string' && k.length <= 80 && v.length <= 20) clean[k] = v;
      if (JSON.stringify(clean) === JSON.stringify(ROUTES)) return false;
      ROUTES = clean; writeJson(ROUTE_KEY, ROUTES); rerouted(); loadItems(); return true;
    },
    route: id => route(id),
    installed: () => installed(),
    changed: () => { paint(); attentionChanged(); window.dispatchEvent(new CustomEvent('wizard:notify-route')); },
    mark: (ids, marks) => mark(ids, marks),
  });

  function html() {
    if (!installed()) return '';
    // Routed to Chats (or its window is open): the count already shows in one place, so no bell. Quiet: nowhere.
    if (inChats('notifications') || isOff('notifications') || (typeof window.WizAppOpen === 'function' && window.WizAppOpen('notifications'))) return '<button type="button" class="ch-bell" data-chbell hidden aria-hidden="true" tabindex="-1"></button>';
    const n = S.unread, lbl = n ? `Notifications, ${n} unread` : 'Notifications';
    return `<button type="button" class="ch-bell${S.needs ? ' needs' : ''}" data-chbell aria-label="${lbl}">${BELL}${n ? `<b>${n > 99 ? '99+' : n}</b>` : ''}</button>`;
  }
  function paint() {
    // The raw count; workspace-navigation shows it as a badge only while Notifications is set to Badge. Items the part
    // routes as another source (none for the stock part) count there instead, never here.
    window.WizCore?.workspaceNav?.setCount('notifications', Math.max(0, S.unread - away()));
    window.WizCore?.workspaceNav?.carry?.(carriedCounts());
    for (const b of document.querySelectorAll('[data-chbell]')) {
      const h = html(); if (!h) { b.remove(); continue; }
      const t = document.createElement('div'); t.innerHTML = h; const nb = t.firstElementChild;
      if (b.outerHTML !== nb.outerHTML) b.replaceWith(nb);
    }
  }
  /* Inbox items for a trusted tweak (skin-host `inbox` capability): newest first, each with read / archived. Fetched only
   * while something watches, on the bell's own cadence. Text stays data; the tweak renders it with textContent.
   * Only what is routed to Chats is listed: Notifications' items, and the items of apps set to Chats. */
  const IN = { items: [], all: [], subs: new Set(), seq: 0 };
  // Notifications' own list as last read (every item, not only what Chats lists), for the part's other sources.
  const NOTES = { all: [], loaded: false };
  const away = () => NOTES.all.reduce((n, i) => n + (!i.read && !i.archived && routeIdOf(i) !== 'notifications' ? 1 : 0), 0);
  function gotNotes(items) {
    NOTES.all = Object.freeze(items.filter(i => i && i.id).map(cleanItem)); NOTES.loaded = true;
    P.notes(NOTES.all); paint(); attentionChanged();
    if (LOOK.size) { const ids = [...LOOK]; LOOK.clear(); for (const id of ids) looked(id); }
  }
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  // The editor's short message is a preview, not the source. Keep the complete original separately, including
  // paragraphs and long diagnostic output. Legacy items without editor details use their complete body.
  const cleanItem = i => Object.freeze({ id: str(i.id, 128), title: str(i.title, 300), message: str(i.message, 8000), details: String(i.details || i.message || ''), time: Number(i.time) || 0, source: str(i.source, 40), priority: Number(i.priority) || 3, link: str(i.link, 2000), read: !!i.read, archived: !!i.archived,
    ...(Array.isArray(i.tags) ? { tags: Object.freeze(i.tags.slice(0, 8).map(t => str(t, 40))) } : {}),
    ...(i.app ? { app: str(i.app, 64), appName: str(i.appName, 80), key: str(i.key, 200), open: str(i.open, 500) } : {}),
    ...(() => { const f = fromOf(i); return f ? { from: f, fromName: str(fromNameOf(f), 80) } : {}; })() });

  /* App inbox feeds (WizardOS inbox feed v1): an installed app that serves GET /<app>/api/inbox → { inbox: 1, items }
   * lists what needs the owner now (what its badge counts), one item per thing. Read only for apps set to Chats (and
   * once per app to learn which apps have one, for the Settings list). A thing handled in the app leaves its feed, so
   * its row clears by itself. Archive / Snooze are inbox marks (Notifications /api/marks, else this device) covering
   * the item's activity time: newer activity brings it back. Only a definite answer (404/405/410, or a 200 that is
   * not a feed) counts as "no feed", asked again after 30 min; an app that was restarting is asked again in 2 min. */
  const FEED_KEY = 'wos.inbox.feeds.v2', MARK_KEY = 'wos.inbox.appmarks.v1', NO_AGAIN = 30 * 60e3, RETRY = 2 * 60e3;
  const FEED_SKIP = new Set(['notifications', 'wizard', 'wizard-agent-service', 'wizard-connection-router', 'wizard-ux', 'setup', 'side-button', 'pages', 'app-store', 'agents', 'troubleshooter']);
  const FD = { known: null, last: {}, marks: null, retry: {}, probing: null, ready: null, more: {}, down: {} };
  const known = () => FD.known || (FD.known = readJson(FEED_KEY, {}));
  const saveKnown = () => writeJson(FEED_KEY, known());
  const hash = t => { let a = 0x811c9dc5, b = 0x01000193; for (const c of String(t)) { const k = c.codePointAt(0); a = Math.imul(a ^ k, 16777619) >>> 0; b = Math.imul(b ^ k, 2246822519) >>> 0; } return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0'); };
  const appItemId = (app, key) => 'a-' + app + '-' + hash(key);
  const timed = (p, ms = 4000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
  function feedApps() {
    const ids = new Set();
    try { for (const a of window.WizCore?.apps?.('mobile')?.APPS || []) if (a && a.kind === 'wizard' && a.source && a.url) ids.add(a.id); } catch (e) {}
    try { for (const a of window.WizCore?.backendApps?.() || []) if (a && (a.url || a.originalUrl)) ids.add(a.id); } catch (e) {}
    return [...ids].filter(id => APPID.test(String(id)) && !FEED_SKIP.has(id));
  }
  const appName = id => { try { return window.WizCore?.appMetadata?.(id)?.name || [...(window.WizCore?.apps?.('mobile')?.APPS || [])].find(a => a.id === id)?.name || id; } catch (e) { return id; } };
  // A feed, null when the app definitely has none, or a throw when it could not answer now (restarting, offline).
  async function getFeed(id) {
    const r = await timed(fetch(`/${id}/api/inbox`, { cache: 'no-store', credentials: 'same-origin', redirect: 'error' }));
    if (!r.ok) { if ([404, 405, 410].includes(r.status)) return null; throw new Error('feed ' + r.status); }
    if (!/json/.test(r.headers?.get?.('content-type') || '')) return null;
    const d = await r.json();
    if (!(d && d.inbox === 1 && Array.isArray(d.items))) return null;
    FD.more[id] = d.more === true || d.items.length > 50; return d.items;
  }
  function fromFeed(app, raw) {
    const key = str(raw && raw.key, 200); if (!key) return null;
    const open = typeof raw.open === 'string' && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(raw.open) ? str(raw.open.replace(/^\/+/, ''), 500) : '';
    const text = str(raw.text, 2000);
    return { id: appItemId(app, key), app, appName: appName(app), key, title: str(raw.title, 300), message: text, details: text, time: Number(raw.time) || 0, source: app,
      priority: Math.max(1, Math.min(5, Number(raw.priority) || 3)), link: '', open };
  }
  async function readFeed(id, now) {
    const k = known()[id];
    if (k && k.s === 'no' && now - k.at < NO_AGAIN) return null;
    if (!(k && k.s === 'yes') && FD.retry[id] && now < FD.retry[id]) return null;
    try {
      const items = await getFeed(id);
      delete FD.retry[id];
      if (!items) { const was = k && k.s === 'yes'; known()[id] = { s: 'no', at: now }; saveKnown(); delete FD.last[id]; delete FD.down[id]; if (was) rerouted(); return null; }
      if (!k || k.s !== 'yes') { known()[id] = { s: 'yes', at: now }; saveKnown(); }
      if (FD.down[id]) { delete FD.down[id]; rerouted(); }
      const list = items.slice(0, 50).map(it => fromFeed(id, it)).filter(Boolean);
      FD.last[id] = { at: now, items: list }; return list;
    } catch (e) {
      if (!(k && k.s === 'yes')) FD.retry[id] = now + RETRY;
      // A feed that stops answering keeps its last items a few minutes (no flicker), then they go and its badge
      // comes back until it answers again.
      if (FD.last[id] && now - FD.last[id].at < 5 * 60e3) return FD.last[id].items;
      if (k && k.s === 'yes' && !FD.down[id]) { FD.down[id] = true; rerouted(); }
      return null;
    }
  }
  const feedList = () => feedApps().filter(id => known()[id]?.s === 'yes');
  /* Which installed apps have a feed (for Settings › Notifications). One probe per app, remembered on the device. */
  function discover() {
    if (FD.probing) return FD.probing;
    const now = Date.now(), want = feedApps().filter(id => { const k = known()[id]; return !k || (k.s === 'no' && now - k.at >= NO_AGAIN); });
    if (!want.length) return Promise.resolve(false);
    const before = JSON.stringify(feedList());
    FD.probing = Promise.all(want.map(id => readFeed(id, now))).then(() => {
      FD.probing = null; const changed = before !== JSON.stringify(feedList());
      if (changed) { rerouted(); loadItems(); }
      return changed;
    }, () => { FD.probing = null; return false; });
    return FD.probing;
  }
  async function loadMarks() {
    if (installed()) try { const r = await timed(fetch('/notifications/api/marks', { cache: 'no-store', credentials: 'same-origin' })); if (r.ok) { const d = await r.json(); if (d && d.marks) { FD.marks = d.marks; return; } } } catch (e) {}
    if (!FD.marks) FD.marks = readJson(MARK_KEY, {});
  }
  const withMarks = list => { const M = FD.marks || {}; return list.map(it => { const m = M[it.id]; const covers = m && Number(m.at) >= it.time; return { ...it, read: !!(covers && (m.read || m.archived)), archived: !!(covers && m.archived) }; }); };
  // Only apps set to Chats are asked for their items; an app on Badge costs nothing here.
  async function loadFeeds() {
    if (!chatsReady()) return [];
    const now = Date.now(), out = [];
    await Promise.all(feedApps().filter(id => route(id) === 'chats').map(async id => { const l = await readFeed(id, now); if (l) out.push(...l); }));
    if (out.length) await loadMarks();
    return withMarks(out.filter(it => inChats(it.app)));
  }
  // A chat reply the box posted for the phone (wizard-ux issue 1619: app:chats + chat-reply) is already its thread's
  // unread reply in Chats: the bell never lists it a second time.
  const chatReply = i => !!i && Array.isArray(i.tags) && i.tags.includes('chat-reply') && (i.from === 'chats' || i.tags.includes('app:chats'));
  const readNotes = () => fetch('/notifications/api/items?view=all&limit=200', { cache: 'no-store', credentials: 'same-origin' }).then(r => r.ok ? r.json() : null, () => null)
    .then(d => d && Array.isArray(d.items) ? { ...d, items: d.items.filter(i => !chatReply(i)) } : d);
  async function loadItems() {
    if (!IN.subs.size) {
      // Nothing lists them, but the part reads the whole list for its own sources (never the stock part).
      if (installed() && P.readsAll() === true) { const d = await readNotes().catch(() => null); if (d && Array.isArray(d.items)) gotNotes(d.items); }
      return;
    }
    const seq = ++IN.seq;
    try {
      const all = P.readsAll() === true, wantNotes = installed() && (all || route('notifications') === 'chats');
      const [notes, apps] = await Promise.all([
        wantNotes ? readNotes() : null,
        loadFeeds().catch(() => []),
      ]);
      if (seq !== IN.seq) return;
      if (wantNotes && notes && Array.isArray(notes.items)) gotNotes(notes.items);
      // A failed Notifications read keeps its last items; Notifications set to Badge lists none. With the whole list
      // read, only what routes to Chats is listed there.
      const got = (notes && Array.isArray(notes.items) ? notes.items : IN.items.filter(i => !i.app)).filter(i => i && i.id).map(cleanItem);
      const base = !wantNotes ? [] : !all ? got : got.filter(i => routeIdOf(i) === 'notifications' ? route('notifications') === 'chats' : itemInChats(i));
      const before = JSON.stringify(IN.items);
      IN.all = Object.freeze([...base, ...apps].filter(i => i && i.id).map(cleanItem).sort((a, b) => b.time - a.time));
      IN.items = Object.freeze(IN.all.filter(itemInChats));
      for (const fn of [...IN.subs]) { try { fn(IN.items); } catch (e) {} }
      if (before !== JSON.stringify(IN.items)) inboxChanged();
    } catch (e) {}
  }
  function watch(fn) {
    if (typeof fn !== 'function') return () => {};
    IN.subs.add(fn); if (IN.items.length) { try { fn(IN.items); } catch (e) {} }
    loadItems();
    return () => { IN.subs.delete(fn); };
  }
  function inboxChanged() { window.dispatchEvent(new CustomEvent('wizard:notifications')); }
  // Same rows as Chats Ready, including quiet/snoozed ones, never completed ones. Apps set to Chats count here too.
  // Chats shows "50+" when an app routed here lists only its newest items (Mail: the newest 50 unread).
  const readyMore = () => !!window.WosSkinHost?.inboxList && Object.keys(FD.more).some(id => FD.more[id] && inChats(id));
  const readyCount = () => window.WosSkinHost?.inboxList ? IN.items.filter(i => !i.archived).length : 0;
  // Badge only: keep Ready's full inventory and all other app routing/count policies unchanged. It counts the unread
  // alert rows Inbox draws, a folded group once (humanitylabs-org/wizard-ux#3046), never more than Inbox shows.
  const unreadCount = () => {
    if (!window.WosSkinHost?.inboxList) return 0;
    const M = window.WizChatsListModel;
    return M?.unreadNoteRows ? M.unreadNoteRows(IN.items) : IN.items.filter(i => !i.archived && !i.read).length;
  };
  async function mark(ids, marks) {
    ids = (ids || []).map(String).filter(Boolean); if (!ids.length) return false;
    const appIds = ids.filter(id => IN.items.some(i => i.id === id && i.app));
    if (!installed() && appIds.length < ids.length) return false;
    // Moves at once; a failed write puts it back on the reload below. Archiving also marks read (the server does too).
    const next = { ...marks, ...(marks.archived ? { read: true } : {}) };
    // An app item's mark covers its activity as of now: newer activity in the app brings it back.
    const at = {}; for (const id of appIds) { const it = IN.items.find(i => i.id === id); at[id] = it ? it.time : Date.now() / 1000; }
    const upd = l => Object.freeze(l.map(i => ids.includes(i.id) ? Object.freeze({ ...i, ...next }) : i));
    IN.all = upd(IN.all); IN.items = upd(IN.items); for (const fn of [...IN.subs]) { try { fn(IN.items); } catch (e) {} }
    inboxChanged();
    if (appIds.length) { FD.marks = { ...(FD.marks || {}) }; for (const id of appIds) FD.marks[id] = { ...(FD.marks[id] || {}), ...next, at: at[id] }; writeJson(MARK_KEY, FD.marks); }
    let ok = !installed();
    try {
      if (installed()) { const r = await fetch('/notifications/api/mark', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, ...marks, ...(appIds.length ? { at } : {}) }) }); ok = r.ok; }
    } catch (e) {}
    await refresh(true); await loadItems();
    return ok;
  }
  // At most one count read every 10 s (60 s after a failure): a burst of registry events must
  // never become a request storm against the Notifications app (26 Oct 2026: ~50 req/s).
  // An owner action (mark) forces a read; one landing during an in-flight read reruns once right after it.
  let inflight = false, nextAt = 0, again = false;
  async function refresh(force) {
    P.tick(force === true);
    void syncPhone(force === true);
    if (!installed()) { if (IN.subs.size && (force === true || Date.now() >= nextAt)) { nextAt = Date.now() + 10000; loadItems(); } return; }
    if (inflight) { if (force === true) again = true; return; }
    if (force !== true && Date.now() < nextAt) return;
    inflight = true; nextAt = Date.now() + 10000;
    loadItems();
    try {
      const r = await fetch('/notifications/api/count', { cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) { nextAt = Date.now() + 60000; return; }
      const d = await r.json();
      const ch = d.unread !== S.unread || d.needs !== S.needs;
      Object.assign(S, { unread: d.unread | 0, needs: d.needs | 0, ok: true, at: Date.now() });
      if (ch) { paint(); window.dispatchEvent(new CustomEvent('wizard:notifications', { detail: { ...S } })); }
    } catch (e) { nextAt = Date.now() + 60000; } finally { inflight = false; if (again) { again = false; refresh(true); } }
  }
  // The Notifications window tells us its count as soon as something is marked read.
  addEventListener('message', e => {
    const d = e.data; if (e.origin !== location.origin || !d || d.type !== 'wizard:notifications:count') return;
    S.unread = d.unread | 0; S.needs = d.needs | 0; paint(); loadItems();
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-chbell]')) return;
    e.preventDefault(); e.stopPropagation();
    if (typeof window.WizOpenApp === 'function') window.WizOpenApp('notifications');
  }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  addEventListener('wizard:apps', () => { refresh(); paint(); });
  // The inbox package came or went (skin-host fires wos:prefs): what Chats can hold changed, so recount.
  // Everything already read moves at once (no request); apps' feeds are read only when Chats can now list them.
  addEventListener('wos:prefs', () => { const on = chatsReady(); if (on !== FD.ready) { FD.ready = on; rerouted(); if (on && feedList().some(id => route(id) === 'chats')) loadItems(); } });
  // Another tab on this device changed a choice.
  addEventListener('storage', e => { if (e && e.key === ROUTE_KEY) { ROUTES = readJson(ROUTE_KEY, {}); rerouted(); loadItems(); } });
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  setTimeout(refresh, 800);
  // The box's saved choices, at once (a device without Notifications keeps its own copy).
  void syncRoutes(true);
  const nameOf = id => { const own = P.name(id); if (own) return String(own); const n = appName(id); return id === 'notifications' && n === 'notifications' ? 'Notifications' : n; };
  /* The list Settings › Notifications shows: Notifications (when installed), then every app with a feed, by name. */
  function routes() {
    const out = [];
    if (installed()) out.push({ id: 'notifications', name: nameOf('notifications'), route: route('notifications'), chats: inChats('notifications') });
    const carried = [...LV.notes.map(fromOf), ...Object.keys(ROUTES)].filter(appInstalled);
    for (const id of [...new Set([...feedList(), ...carried])].sort((a, b) => appName(a).localeCompare(appName(b)))) out.push({ id, name: appName(id), route: route(id), chats: inChats(id) });
    return out;
  }

  /* THE Badge | Chats picker (Miguel, 1 Nov 2026: "one simple design everywhere"). Settings › Notifications and every
   * notification opened in Chats render this one function, and both write the one saved route above, so a change in
   * either place shows in the other at once (`wizard:notify-route`). Badge wears a badge dot, Chats a chat bubble. */
  const ROUTE_ICON = {
    badge: '<svg class="wos-route-ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/></svg>',
    chats: '<svg class="wos-route-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10A1.5 1.5 0 0 1 14.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7.5L4.5 14v-2.5H3A1.5 1.5 0 0 1 1.5 10V4A1.5 1.5 0 0 1 3 2.5z"/></svg>',
  };
  const escH = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // A part's own icon: an optional circle and one path on its own grid (data only; no markup crosses).
  const num = v => Number.isFinite(+v) && +v >= 0 && +v <= 1024 ? String(+v) : null;
  const partIcon = ic => {
    if (!ic || !/^[0-9 .]{3,40}$/.test(String(ic.viewBox || '')) || !/^[MmLlHhVvCcSsQqTtAaZz0-9 ,.\-]{1,4000}$/.test(String(ic.d || ''))) return '';
    const c = Array.isArray(ic.circle) && ic.circle.length === 3 && ic.circle.every(num) ? `<circle cx="${num(ic.circle[0])}" cy="${num(ic.circle[1])}" r="${num(ic.circle[2])}"/>` : '';
    return `<svg class="wos-route-ic${/^[a-z0-9-]{1,30}$/.test(String(ic.cls || '')) ? ' ' + ic.cls : ''}" viewBox="${ic.viewBox}" aria-hidden="true">${c}<path d="${ic.d}"/></svg>`;
  };
  const TOID = /^[a-z][a-z0-9-]{0,19}$/;
  function picker(id, { name, off = false } = {}) {
    id = String(id || ''); const nm = name || nameOf(id), now = route(id), cur = off && now === 'chats' ? 'badge' : now;
    const got = P.choices(id, nm), list = (Array.isArray(got) ? got : STOCK.choices(id, nm)).filter(c => c && TOID.test(String(c.to))).slice(0, 6);
    return `<div class="st-seg st-nr-seg wos-route" role="radiogroup" aria-label="Where ${escH(nm)} notifications go">${list.map(c => { const to = String(c.to); return `<button type="button" role="radio" data-notify-route="${escH(id)}" data-notify-to="${to}" aria-checked="${cur === to}"${(to === 'chats' && off) || c.disabled === true ? ' disabled' : ''}${c.title ? ` title="${escH(String(c.title).slice(0, 200))}"` : ''}>${ROUTE_ICON[to] && !c.icon ? ROUTE_ICON[to] : partIcon(c.icon)}<span>${escH(String(c.label || to).slice(0, 40))}</span></button>`; }).join('')}</div>`;
  }
  /* Picked Badge from inside Chats: its items have already left Chats (setRoute). The shell's own toast says so, with
   * Undo, which puts the app back on Chats. `toast` is the shell's toast(icon, text, ms); the button is added here. */
  function movedToast(id, toast, ms = 5000, from) {
    id = String(id || ''); let m = P.moved(id, route(id), from, nameOf(id));
    if (!m || typeof m.text !== 'string' || !P.accepts(id, m.back)) m = STOCK.moved(id, route(id), from, nameOf(id));
    const back = m.back, text = m.text.slice(0, 200);
    try { toast?.('●', '', ms); } catch (e) {}
    const t = document.getElementById?.('toast'); if (!t) return null;
    const spans = t.querySelectorAll('span'); const tx = spans[spans.length - 1];
    if (tx) tx.textContent = text; else t.append(document.createTextNode(text));
    const b = document.createElement('button'); b.type = 'button'; b.className = 'wos-undo'; b.dataset.wosUndo = id; b.textContent = 'Undo';
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); setRoute(id, back); t.classList.remove('show', 'on'); });
    t.append(b);
    return b;
  }
  /* Settings › Notifications reads these from the part (stock: the Badge | Chats wording, no extra groups). */
  const text = (v, n) => String(v == null ? '' : v).slice(0, n);
  const describe = (r, off) => text(P.describe(r, off) ?? STOCK.describe(r, off), 120);
  const ask = (id, name) => text(P.ask(id, name) || STOCK.ask(id, name), 120);
  function intro() {
    const i = P.intro(); const ok = i && Array.isArray(i.lead) && i.lead.every(x => Array.isArray(x) && typeof x[0] === 'string');
    const v = ok ? i : STOCK.intro();
    return Object.freeze({ lead: v.lead.slice(0, 16).map(([t, b]) => Object.freeze([text(t, 300), b === true])), foot: text(v.foot, 300) });
  }
  function groups() {
    const g = P.groups(); if (!Array.isArray(g)) return [];
    return g.slice(0, 4).filter(x => x && typeof x.title === 'string').map(x => Object.freeze({
      title: text(x.title, 60), hint: text(x.hint, 300), key: /^[a-z][a-z0-9-]{0,19}$/.test(String(x.key || '')) ? x.key : 'more',
      rows: (Array.isArray(x.rows) ? x.rows : []).map(String).filter(id => /^[a-z0-9][a-z0-9:-]{0,80}$/.test(id)).slice(0, 12).map(id => Object.freeze({ id, name: nameOf(id), route: route(id), chats: inChats(id) })),
      list: x.list && Array.isArray(x.list.items) ? Object.freeze({ title: text(x.list.title, 60), items: x.list.items.slice(0, 20).map(i => Object.freeze({ title: text(i?.title, 300), text: text(i?.text, 160), time: Number(i?.time) || 0, fresh: i?.fresh === true, needs: i?.needs === true })) }) : null,
    }));
  }
  /* ---- What buzzes the owner's phone (wizard-os issue 1197, on for everyone) ----
   * Miguel: "the user could subscribe to whatever notifications they want, Android notifications specifically". Per
   * source, one of three levels: all, needs (only what needs the owner) or none. Sources: `chats` (agent replies),
   * `notifications` (the agent's own notes) and each app listed above. Saved on the box beside the routes
   * (Notifications /api/routes `phone`, one source per write), so every device shows the same and the Android app's
   * background reader (AppNotifyPolicy.phoneWants) applies it on its next read; this device keeps a copy. Defaults
   * ("needs-you + direct messages"):
   * every chat reply, Notifications and apps only when they need the owner, messaging apps everything. The routing
   * above still comes first: an app set to Off or the Morning report never reaches the phone. */
  const PHONE_KEY = 'wos.notify.phone.v1', PHONE_TO = ['all', 'needs', 'none'];
  // Same list as android AppNotifyPolicy.PHONE_DM (the same defaults table is tested on both sides).
  const PHONE_DM = ['messenger', 'tg-style', 'telegram'];
  let PHONE = readJson(PHONE_KEY, {});
  const PH = { pending: {}, at: 0, busy: false, again: false };
  const phoneDefault = id => id === 'chats' || PHONE_DM.includes(id) ? 'all' : 'needs';
  const phoneLevel = id => { id = String(id || ''); const v = Object.prototype.hasOwnProperty.call(PHONE, id) ? PHONE[id] : undefined; return PHONE_TO.includes(v) ? v : phoneDefault(id); };
  const phoneChanged = () => window.dispatchEvent(new CustomEvent('wizard:notify-phone'));
  async function syncPhone(force) {
    // Also while a replacement routing part is live: it owns the routes, never the phone levels (sent as {phone} only).
    if (!installed()) return;
    // A choice made while a read is in flight is sent right after it (that read took the pending ones before the tap).
    if (PH.busy) { if (force) PH.again = true; return; }
    if (!force && Date.now() - PH.at < 30e3) return;
    PH.busy = true; PH.at = Date.now();
    try {
      const up = Object.keys(PH.pending).length ? { ...PH.pending } : null;
      if (up) {
        const r = await timed(fetch(ROUTES_URL, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: up }) }));
        if (r.ok) for (const k of Object.keys(up)) if (PH.pending[k] === up[k]) delete PH.pending[k];
      }
      const d = await getBoxRoutes();
      // An older Notifications keeps no phone levels: this device's copy stays what Settings shows.
      if (!d || !d.phone || typeof d.phone !== 'object' || Array.isArray(d.phone)) return;
      const next = {}; for (const [k, v] of Object.entries({ ...d.phone, ...PH.pending }).slice(0, 300)) if (APPID.test(k) && PHONE_TO.includes(v)) next[k] = v;
      if (JSON.stringify(next) !== JSON.stringify(PHONE)) { PHONE = next; writeJson(PHONE_KEY, PHONE); phoneChanged(); }
    } catch (e) {} finally { PH.busy = false; if (PH.again) { PH.again = false; void syncPhone(true); } }
  }
  function setPhone(id, to) {
    id = String(id || ''); if (!APPID.test(id) || !PHONE_TO.includes(to)) return false;
    if (PHONE[id] === to) return true;
    PHONE = { ...PHONE, [id]: to }; writeJson(PHONE_KEY, PHONE);
    PH.pending = { ...PH.pending, [id]: to }; void syncPhone(true);
    phoneChanged();
    return true;
  }
  const PHONE_WORDS = {
    chats: { all: 'All replies', needs: 'Needs me', none: 'None' },
    notifications: { all: 'Everything', needs: 'Needs you', none: 'None' },
    app: { all: 'Everything', needs: 'Important', none: 'None' },
  };
  const phoneWords = id => PHONE_WORDS[id] || PHONE_WORDS.app;
  // The rows Settings shows: Chats, Notifications (when installed), then the apps listed above. quiet: the app is Off
  // or in the Morning report, so nothing of it reaches the phone whatever its level.
  function phoneRows() {
    const rows = [{ id: 'chats', name: 'Chat replies' }, ...routes().map(r => ({ id: r.id, name: r.name }))];
    return rows.map(r => Object.freeze({ ...r, level: phoneLevel(r.id), quiet: r.id !== 'chats' && P.quiet(r.id, route(r.id)) === true,
      choices: PHONE_TO.map(to => Object.freeze({ to, label: phoneWords(r.id)[to] })) }));
  }
  // One line: what reaches the phone now. "this phone" inside the Android app, "your phone" anywhere else.
  function phoneHint() {
    const parts = [], all = [], some = [];
    for (const r of phoneRows()) {
      if (r.quiet || r.level === 'none') continue;
      if (r.id === 'chats') parts.push(r.level === 'all' ? 'every chat reply' : 'chats waiting on you');
      else if (r.id === 'notifications') parts.push(r.level === 'all' ? 'all Notifications' : 'Notifications that need you');
      else (r.level === 'all' ? all : some).push(r.name);
    }
    const list = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
    if (all.length) parts.push('everything from ' + list(all));
    if (some.length) parts.push('important items from ' + list(some));
    const here = window.WizardOSNative ? 'this phone' : 'your Android phone';
    return parts.length ? `Reaches ${here}: ${list(parts)}.` : `Nothing reaches ${here}.`;
  }
  /* Chat replies (All or Needs me) also reach the phone for chats sent from a computer or a browser: the send is handed to the
   * box like the Android app's own (web/device.js, wizard-ux issue 1619), so the Agent Service posts the reply under
   * Chats. Inside the Android app device.js already does this. Routed agents' threads name their agent, as there. */
  const nativeTakes = () => { try { const d = window.WizardOSDevice; return !!(d && typeof d.version === 'function' && typeof d.watchRun === 'function'); } catch (e) { return false; } };
  function phoneReplyWatch(it, res) {
    if (phoneLevel('chats') === 'none' || nativeTakes() || !res?.runId || !it?.sessionId) return false;
    let title = '';
    try { const s = window.WizLive?.session?.(it.sessionId); title = s?.title && s.title !== 'Untitled chat' ? s.title : ''; } catch (e) {}
    title = String(title || it.text || 'Voice note').slice(0, 60);
    void timed(fetch('/wizard/v1/phone/reply-notes', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: it.sessionId, run: res.runId, title, ...(it.agent ? { agent: it.agent } : {}) }) }), 5000).catch(() => {});
    return true;
  }
  try { window.WosOutbox?.onSent?.((it, res) => { phoneReplyWatch(it, res); }); } catch (e) {}
  // Read the box's levels once the page has started (wos:experience), so this device's copy follows other devices.
  let phoneRead = false;
  addEventListener('wos:experience', () => { if (phoneRead) return; phoneRead = true; void syncPhone(true); });
  // on(): always true now; kept for skins and pages that still ask.
  const phone = Object.freeze({ on: () => true, level: phoneLevel, set: setPhone, rows: phoneRows, hint: phoneHint, sync: force => syncPhone(force === true), replyWatch: phoneReplyWatch });
  const routing = Object.freeze({ version: PART.version, replace: replaceRouting, get owner() { return PART.live?.owner || null; } });
  /** The label of where this source goes now (its picker's choice: Chats, Badge, Morning report, Off). */
  function routeLabel(id) { id = String(id || ''); const now = route(id), got = P.choices(id, nameOf(id)), list = Array.isArray(got) ? got : STOCK.choices(id, nameOf(id)); const c = list.find(x => x && String(x.to) === now); return c ? String(c.label || now).slice(0, 40) : ''; }
  /* Alerts look like alerts (humanitylabs-org/wizard-ux#2867, on for everyone since James's yes, 15 Dec 2026): what an
   * alert says it is and where it came from, so it never reads as the agent writing. { word: 'Alert' | 'Reminder',
   * source } or null when the item is not an alert (a chat reply, a message app's item: they keep their sender).
   * Source: the app's name, "Scheduled job" for a cron result, the System kind's name, else "Notifications"; never the
   * agent's name. Same rules as android AppNotifyPolicy.alertKind (the push's sub-text).
   * alertLabelsOn(): always true now; kept for pages that still ask (the switch wizard/alert-labels is gone). */
  const alertLabelsOn = () => true;
  function alertLabel(it) {
    if (!it || typeof it !== 'object') return null;
    const tags = Array.isArray(it.tags) ? it.tags.map(String) : [], app = String(it.app || it.from || '');
    if (app === 'chats' || PHONE_DM.includes(app) || tags.includes('chat-reply')) return null;
    if (tags.includes('reminder') || /^reminder\b/i.test(String(it.title || '').trim())) return { word: 'Reminder', source: '' };
    const k = app ? null : sysKind(it);
    const source = app ? String(it.appName || it.fromName || nameOf(app) || app) : it.source === 'cron' || tags.includes('cron') ? 'Scheduled job' : k ? k.name : 'Notifications';
    return { word: 'Alert', source: source.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Notifications' };
  }
  window.WosBell = { html, refresh, paint, watch, mark, looked, readyCount, unreadCount, readyMore, route, setRoute, inChats, isOff, routeIdOf, itemInChats, routes, discover, picker, routeLabel, movedToast, nameOf, describe, ask, intro, groups, attention, routing, phone, alertLabel, alertLabelsOn,
    entered: () => { P.entered(); }, left: () => { P.left(); },
    get chatsAvailable() { return chatsReady(); }, item: id => IN.items.find(i => i.id === String(id)) || null, items: () => IN.items, icon: BELL, get state() { return { ...S }; } };
})();
