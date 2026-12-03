/* Home cards (wizard-ux issue 2174, switch wizard/settings-home, off by default; Miguel, 30 Nov 2026).
 * Every Settings page has a small summary card in the look of Machines on Home: a picture, one value, the page name.
 * The owner pins cards from Settings (Pin to Home at the top of each page, or Appearance › Cards on Home) and Home
 * shows only the pinned cards, in the owner's order: hold a card and drag it to reorder, tap it to open its page.
 * Phone: the cards fill Home (app-home.js). Desktop: under the message box on the empty Home (AI apps:
 * core/chats-threadpaint.js; Desks: desktop/desktop-home.js). AI and Storage are pinned at first; no pins = blank Home.
 *
 * Pins follow the owner to every device: one small file in the owner's Files, Pages/wizard-home/cards.json, through
 * the Agent Service Pages file API that Look sync uses (owner only, versioned, a stale save is a 409 carrying the newer
 * text; no page.json, so it is never listed as a page):   { version: 1, pins: ['ai', 'storage'], updated }
 * A change is kept as an item operation (pin, unpin, move before another card) and replayed on the newest copy before
 * every save, so two devices changing different cards at once both keep their change. No file yet = the default pins
 * (nothing is written until the owner changes something). No Pages on the box (403/404): this device only.
 *
 *   WosHomeCards.on()            the switch is on
 *   WosHomeCards.pins()          the pinned page ids, in order
 *   WosHomeCards.toggle(id)      pin or unpin a page;  .move(id, before) reorder
 *   WosHomeCards.html(kind)      the cards for a Home ('phone' | 'desks' | 'desktop'); empty string while the switch is off
 *   WosHomeCards.deskHtml()      the desktop's cards under the message box (AI apps' new chat)
 *   WosHomeCards.store(opts)     the pin store on its own (tests: two devices, one box)
 *
 * App cards and widgets (wizard-ux issue 2219, switch wizard/home-widgets, off by default; it wears
 * wizard/settings-home with it). A pin may also name an app card: `app:<app id>/<widget id>[:<size>][?<options>]`.
 *   - `app:<id>/card` is the default card every installed app has with no app work: its mark, name, badge and the
 *     newest item of its inbox feed (GET /<app>/api/inbox, WizardOS inbox feed v1); a tap opens the app.
 *   - any other widget id is the app's own widget (GET /<app>/api/widgets, wizard.app-widgets/1, docs/app-widgets.md):
 *     its page, inside the app's own address, drawn in a card-sized app frame attached like a desk window
 *     (WizAppServices.attach: the app kit, the skin's tokens, the browser boundary's sandbox).
 *   Sizes: small (one cell), wide (two cells), tall (two rows). Options chosen on pinning ride in the pin's query.
 * The pins file stays version 1: app pins sit in the same ordered list (hold and drag moves every card), and they are
 * kept in the file while this switch is off (only drawn while it is on), so turning it off and on loses nothing.
 *   WosHomeCards.appsOn()        both switches on;  .appRows(appId) the Pin rows for one app (Settings, the app sheet)
 *   WosHomeCards.rowAct(el)      a tap in those rows;  .repaint(el, html) a Home repaint that keeps widget frames */
(() => {
  'use strict';
  const SWITCH = 'wizard/settings-home', PATH = '/wizard/v1/pages/wizard-home/cards.json', LOCAL = 'wos.home-cards.v1';
  const DEFAULT = Object.freeze(['ai', 'storage']), PAGE_ID = /^[a-z][a-z0-9-]{0,31}$/;
  // An app pin (wizard-ux issue 2219): app:<installed app id>/<widget id>[:small|wide|tall][?<the options chosen>].
  const APP_PIN = /^app:([a-z0-9][a-z0-9-]{0,63})\/([a-z0-9][a-z0-9-]{0,31})(?::(small|wide|tall))?(?:\?([A-Za-z0-9._~%=&+-]{1,200}))?$/;
  const ID = Object.freeze({ test: x => typeof x === 'string' && (PAGE_ID.test(x) || (x.length <= 300 && APP_PIN.test(x))) });
  const WIDGETS = 'wizard/home-widgets';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const on = () => { try { return (document.documentElement?.dataset?.tweaks || '').split(' ').includes(SWITCH); } catch (_) { return false; } };
  const appsOn = () => { try { const t = (document.documentElement?.dataset?.tweaks || '').split(' '); return t.includes(SWITCH) && t.includes(WIDGETS); } catch (_) { return false; } };

  /* ---------- the pins: one owner file, changed by item operation ---------- */
  const clean = list => [...new Set((Array.isArray(list) ? list : []).filter(x => typeof x === 'string' && ID.test(x)))].slice(0, 48);
  function parse(text) {
    try { const j = JSON.parse(text); if (j && j.version === 1 && Array.isArray(j.pins)) return clean(j.pins); } catch (_) {}
    return null;
  }
  // One operation on a list: pin (at the end, unless already there), unpin, move (before another card, or last).
  function apply(list, op) {
    if (!op || !ID.test(op.id)) return list;
    if (op.op === 'pin' && list.includes(op.id)) return list;
    if (op.op === 'move' && !list.includes(op.id)) return list;   // unpinned elsewhere meanwhile: stays unpinned
    const out = list.filter(x => x !== op.id);
    if (op.op === 'unpin') return out;
    const at = op.before && op.before !== op.id && out.includes(op.before) ? out.indexOf(op.before) : out.length;
    out.splice(at, 0, op.id);
    return out;
  }
  function store({ req = (...a) => window.fetch(...a), storage = (() => { try { return window.localStorage; } catch (_) { return null; } })(), changed = () => {}, wait = (fn, ms) => setTimeout(fn, ms) } = {}) {
    const P = { box: null, known: false, gone: false, version: null, ops: [], busy: false, reading: null, at: 0, timer: null, retry: 0 };
    const saved = () => { try { return JSON.parse(storage?.getItem(LOCAL) || 'null') || null; } catch (_) { return null; } };
    const cached = () => { const v = saved(); return Array.isArray(v?.pins) ? clean(v.pins) : null; };
    const base = () => P.known ? (P.box || DEFAULT.slice()) : (cached() || DEFAULT.slice());
    const pins = () => P.ops.reduce(apply, base());
    // The device's copy and the changes not on the box yet: a reload (or going offline) keeps them, and sends them later.
    const keep = () => { try { storage?.setItem(LOCAL, JSON.stringify({ pins: pins(), ...(P.ops.length && !P.gone ? { ops: P.ops } : {}) })); } catch (_) {} };
    { const v = saved(); if (Array.isArray(v?.ops)) P.ops = v.ops.filter(o => o && ['pin', 'unpin', 'move'].includes(o.op) && ID.test(o.id)).map(o => ({ op: o.op, id: o.id, ...(o.op === 'move' || (o.op === 'pin' && o.before) ? { before: ID.test(o.before || '') ? o.before : '' } : {}) })).slice(0, 64); }
    // A save that could not reach the box (offline, a 5xx) tries again, waiting longer each time (up to 5 minutes).
    const again = () => { if (!P.ops.length || P.gone) return; clearTimeout(P.timer); P.timer = wait(save, Math.min(300000, 5000 * 2 ** Math.min(P.retry++, 6))); };
    async function read(force = false) {
      if (P.gone) return;
      if (P.reading) return P.reading;
      if (!force && Date.now() - P.at < 10000) return;
      const before = JSON.stringify(pins());
      P.reading = (async () => {
        try {
          const r = await req(PATH, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
          const j = await r.json().catch(() => null);
          if (r.status === 200 && typeof j?.text === 'string') { P.box = parse(j.text); P.version = typeof j.version === 'string' ? j.version : null; P.known = true; }
          else if (r.status === 404 && j?.error === 'file_not_found') { P.box = null; P.version = null; P.known = true; }
          else if (r.status === 404 || r.status === 403) P.gone = true;   // no Pages here, or not the owner: this device only
        } catch (_) { /* offline: the last copy stays */ } finally { P.at = Date.now(); P.reading = null; }
        if (P.known) keep();
        if (JSON.stringify(pins()) !== before) changed();
      })();
      return P.reading;
    }
    async function save() {
      if (P.busy) { P.timer = wait(save, 1500); return; }
      if (P.gone) { keep(); return; }
      P.busy = true;
      try {
        for (let i = 0; i < 5 && P.ops.length; i++) {
          if (i === 0 || !P.known) await read(true);
          if (P.gone) { keep(); return; }   // no Pages: kept on this device
          if (!P.known) { again(); return; }   // offline: kept, sent again shortly
          const sent = P.ops.slice(), next = sent.reduce(apply, P.box || DEFAULT.slice());
          const text = JSON.stringify({ version: 1, pins: next, updated: new Date().toISOString() }, null, 1) + '\n';
          const r = await req(PATH, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, version: P.version }) });
          const j = await r.json().catch(() => null);
          if (r.ok && typeof j?.version === 'string') { P.box = next; P.version = j.version; P.ops = P.ops.slice(sent.length); P.at = Date.now(); P.retry = 0; keep(); continue; }
          // Stale: the newer copy comes back with the 409; the same operations go again on top of it.
          if (r.status === 409 && j?.current && typeof j.current === 'object') { P.box = j.current.exists ? parse(j.current.text) : null; P.version = typeof j.current.version === 'string' ? j.current.version : null; continue; }
          if (r.status === 404 || r.status === 403) { P.gone = true; keep(); return; }
          again(); return;   // a 5xx or anything else: kept, sent again shortly
        }
      } catch (_) { again(); /* offline: kept, sent again shortly */ } finally { P.busy = false; }
    }
    function change(op) {
      const before = JSON.stringify(pins());
      P.ops.push(op); keep();
      if (JSON.stringify(pins()) !== before) changed();
      clearTimeout(P.timer); P.timer = wait(save, 300);
      return pins();
    }
    if (P.ops.length) P.timer = wait(save, 1000);   // changes a reload left behind
    return {
      pins, read, save, state: P,
      toggle: id => change({ op: pins().includes(id) ? 'unpin' : 'pin', id }),
      // before: a new pin takes that card's place (a widget's size changed: the new pin goes where the old one was).
      pin: (id, before) => change({ op: 'pin', id, ...(before ? { before } : {}) }), unpin: id => change({ op: 'unpin', id }),
      move: (id, before) => change({ op: 'move', id, before: before || '' }),
    };
  }

  /* ---------- the cards ---------- */
  const SVG = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d.map(p => `<path d="${p}"/>`).join('')}</svg>`;
  const ICON = {
    appearance: SVG(['M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.3-1.7-.4-1.1.3-2.3 1.5-2.3H17a4 4 0 0 0 4-4c0-5-4-10-9-10Z', 'M7.5 11h.01M10 7h.01M15 7h.01']),
    chats: SVG(['M4 5h16v11H9l-5 4z']),
    notifications: SVG(['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 20a2 2 0 0 0 4 0']),
    voice: SVG(['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M5 11a7 7 0 0 0 14 0M12 18v3']),
    ai: SVG(['M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z', 'M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z']),
    agents: SVG(['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2', 'M17 11.5a2.4 2.4 0 1 0 0-4.8', 'M15.6 14.6c2.6-.3 4.4 1.4 4.9 4.4']),
    devices: SVG(['M7 3h10v18H7z', 'M11 18h2']),
    network: SVG(['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z']),
    storage: SVG(['M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z', 'M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3']),
    backups: SVG(['M4 12a8 8 0 1 0 2.4-5.7L4 8.5', 'M4 4v4.5h4.5', 'M12 8v4l3 2']),
    security: SVG(['M12 3l7 3v6c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z', 'M9 12l2 2 4-4']),
    schedules: SVG(['M4 6h16v14H4z', 'M4 10h16M8 3v5M16 3v5']),
    updates: SVG(['M12 4v11M7 10l5 5 5-5', 'M5 20h14']),
    phone: SVG(['M7 3h10v18H7z', 'M11 18h2']),
    // Try new features (wizard-os#1202, switch wizard/try-features-menu): a flask
    'try-features': SVG(['M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3', 'M7.5 15h9']),
  };
  const pct = v => v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100, Math.round(Number(v))));
  const level = left => left == null ? '' : left < 10 ? ' is-crit' : left < 25 ? ' is-low' : '';
  const bars = list => `<span class="hc-bars">${list.map(b => `<i class="hc-bar${level(b.left)}" title="${esc(b.title || '')}"><i style="width:${pct(b.left) ?? 0}%"></i></i>`).join('')}</span>`;
  const dots = (n, cls) => Array.from({ length: Math.max(0, Math.min(8, n)) }, () => `<i class="hc-dot ${cls}"></i>`).join('');
  // An E-to-F fuel meter: ten cells, one per tenth left (the look of Machines on Home's meter).
  const fuel = (left, stale) => { const on = Math.round((pct(left) ?? 0) / 10); return `<span class="hc-fuel${level(left)}${stale ? ' is-stale' : ''}" aria-hidden="true"><b>E</b><span class="hc-fuel-cells">${Array.from({ length: 10 }, (_, i) => `<i${i < on ? ' class="on"' : ''}></i>`).join('')}</span><b>F</b></span>`; };
  const rate = n => n == null ? '' : n < 1024 ? `${Math.round(n)} B/s` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB/s` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB/s`;
  const subOf = id => { try { return String(window.WosSettings?.pageSubtitle?.(id) || ''); } catch (_) { return ''; } };
  const R = () => window.WosResources;
  // Each page's card: { val, sub (the words for the tooltip and screen readers), viz (a small picture), tone }.
  const CARDS = {
    appearance() {
      const S = window.WosSkin; if (!S) return {};
      const name = S.list?.find(k => k.id === S.current)?.name || '';
      const own = window.WosMySkin?.active;
      const fam = S.families?.find(f => f.id === S.familyOf?.(S.current));
      const ids = own ? [] : (fam?.palettes || []).filter(id => !/^landscapes/.test(id)).slice(0, 5);
      const swatch = ids.map(id => S.list.find(k => k.id === id)).filter(Boolean).map(k => `<button type="button" class="hc-swatch" data-hc-skin="${esc(k.id)}" aria-pressed="${k.id === S.current}" aria-label="${esc(k.name)}" title="${esc(k.name)}" style="--c:${esc(k.accent || k.t?.violet || '')};--b:${esc(k.bg || k.t?.bg || '')}"></button>`).join('');
      return { val: '', sub: own ? own.name : name, viz: swatch ? `<span class="hc-swatches">${swatch}</span>` : ICON.appearance };
    },
    chats() {
      const L = window.WizLive; if (!L?.ok) return { sub: 'Connecting' };
      let ready = 0, working = 0;
      try { ready = window.WizCore?.workspaceNav?.chatsCount?.(L) || 0; working = (L.workGroups?.().working || []).length; } catch (_) {}
      return { val: String(ready), sub: `${ready} unread · ${working} working`, viz: ready || working ? `<span class="hc-dots">${dots(working, 'work')}${dots(Math.min(ready, 8 - Math.min(working, 8)), 'ready')}</span>` : ICON.chats };
    },
    notifications() {
      const B = window.WosBell, at = B?.attention?.(), inChats = (B?.routes?.() || []).filter(r => r.chats).length;
      return at?.n ? { val: String(at.n), sub: `${at.n} ${at.label}`, tone: ' is-low' } : { val: '', sub: inChats ? `${inChats} in Chats` : 'Badges on app icons' };
    },
    voice() {
      const st = window.WizCore?.voiceStatus?.state;
      return st?.ready === false ? { val: 'Off', sub: 'Voice unavailable', tone: ' is-low' } : { val: '', sub: 'Speech to text ready' };
    },
    ai() {
      // A package's own fuel meter (Machines on Home's E-to-F meter, its Settings › AI section) is the reading: Home
      // shows exactly what that page shows (wizard-ux issue 2216), never a second per-account calculation.
      const own = window.WosSettings?.featureCard?.('ai');
      if (own) return { val: own.val, sub: own.sub || 'AI', viz: own.meter == null ? ICON.ai : fuel(own.meter, own.stale), tone: own.meter == null ? '' : level(own.meter) };
      const rows = (R()?.rows?.().ai || []).filter(r => !r.extra);
      if (!rows.length) return { sub: 'No AI account read yet' };
      const low = rows.filter(r => r.left != null).sort((a, b) => a.left - b.left)[0];
      return { val: low ? `${low.left}% left` : '', sub: rows.map(r => `${r.label} ${r.signin ? 'sign in' : r.left == null ? '' : r.left + '% left'}`).join(' · '), viz: bars(rows.slice(0, 3).map(r => ({ left: r.left, title: r.label }))), tone: low ? level(low.left) : '' };
    },
    agents() { const n = (window.WosAgents?.list || []).length; return { val: n ? String(n) : '', sub: n ? `${n} ${n === 1 ? 'agent' : 'agents'}` : 'Agents and what each may use' }; },
    devices() {
      const d = window.WosSettings?.phonesOnline?.(); if (!d) return { sub: subOf('devices') };
      return { val: d.on ? String(d.online) : 'Off', sub: d.on ? `${d.online} of ${d.n} ${d.n === 1 ? 'device' : 'devices'} online` : 'Device access is off', viz: d.on && d.n ? `<span class="hc-dots">${dots(d.online, 'ready')}${dots(Math.min(d.n - d.online, 8 - Math.min(d.online, 8)), 'off')}</span>` : '' };
    },
    network() {
      const s = R()?.state?.server, list = R()?.state?.devices?.devices;
      const machines = Array.isArray(list) ? list.filter(d => (d.group || 'agent') === 'agent').length || 1 : null;
      if (s && s.netRx != null) return { val: `↓${rate(s.netRx)}`, sub: `Network load ↓ ${rate(s.netRx)} · ↑ ${rate(s.netTx)}${machines ? ` · ${machines} ${machines === 1 ? 'machine' : 'machines'}` : ''}` };
      return { val: machines ? String(machines) : '', sub: machines ? `${machines} ${machines === 1 ? 'machine' : 'machines'}` : 'Your network' };
    },
    storage() {
      const s = R()?.state?.server; if (!s) return { sub: 'Reading the server' };
      const disk = pct(s.disk), cpu = pct(s.cpu), mem = pct(s.memory);
      return { val: disk == null ? '' : `${disk}% used`, sub: [disk != null ? `Disk ${disk}% used${s.diskUsed != null && s.diskSize != null ? ` (${s.diskSize - s.diskUsed} GB free)` : ''}` : '', cpu != null ? `CPU ${cpu}%` : '', mem != null ? `Memory ${mem}%` : ''].filter(Boolean).join(' · '),
        viz: bars([{ left: disk == null ? null : 100 - disk, title: 'Disk' }, { left: cpu == null ? null : 100 - cpu, title: 'CPU' }]), tone: disk == null ? '' : level(100 - disk) };
    },
    backups() {
      const rows = R()?.backupRows?.() || [], b = rows.find(r => /backup/i.test(r.key || '') && !/agent/i.test(r.key || '')) || rows[0];
      if (!b) return { sub: 'No backup read yet' };
      const ago = String(b.value || '').match(/(just now|\d+\s*(?:min|h|days?)\s*ago)/i)?.[1] || '';
      return { val: ago.replace(/\s*ago$/i, '').replace(/\s+/g, '') || (b.status === 'ok' ? '✓' : '!'), sub: [b.label, b.value].filter(Boolean).join(' · '), tone: b.status === 'error' ? ' is-crit' : b.status === 'warn' ? ' is-low' : '' };
    },
    security() { const c = window.WosSettings?.featureCard?.('security'); return c || { sub: 'Disk encryption, device access and privacy' }; },
    schedules() { const n = window.WosSchedules?.count; return n == null ? { sub: 'Schedules' } : { val: String(n), sub: `${n} ${n === 1 ? 'schedule' : 'schedules'}` }; },
    updates() {
      let c = null; try { c = window.WosUpdates?.card?.(); } catch (_) {}
      return c ? { val: c.label || 'Install', sub: [c.title, c.line].filter(Boolean).join(' · '), tone: ' is-low' } : { val: 'Up to date', sub: 'Up to date' };
    },
    phone() { const s = subOf('phone'); return { val: s ? 'On' : '', sub: s || 'Android app' }; },
    'try-features'() { const s = subOf('try-features'); return { val: s ? String(parseInt(s, 10) || '') : '', sub: s ? `${s} · Try new features` : 'Try new features' }; },
  };
  function cardHtml(page) {
    let c = {}; try { c = CARDS[page.id]?.() || {}; } catch (_) { c = {}; }
    const sub = c.sub || subOf(page.id) || page.title, viz = c.viz || ICON[page.id] || '';
    return `<div class="hc-card is-${esc(page.id)}${c.tone || ''}" data-hc-card="${esc(page.id)}"><button type="button" class="hc-hit" data-hc-open="${esc(page.id)}" aria-label="${esc(`${page.title}: ${sub}. Open ${page.title} settings`)}" title="${esc(sub)}"></button><span class="hc-viz">${viz}</span><b class="hc-val">${esc(c.val || '')}</b><small class="hc-lab">${esc(page.title)}</small></div>`;
  }
  /* ---------- app cards and widgets (wizard-ux issue 2219, switch wizard/home-widgets) ---------- */
  const SIZES = ['small', 'wide', 'tall'], APP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/, W_ID = /^[a-z0-9][a-z0-9-]{0,31}$/, OPT_ID = /^[a-z][a-z0-9_-]{0,23}$/;
  const WKEY = 'wos.home-widgets.v1', NO_AGAIN = 30 * 60e3, AGAIN = 10 * 60e3, FEED_EVERY = 60e3;
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const parsePin = id => { const m = typeof id === 'string' && id.length <= 300 ? APP_PIN.exec(id) : null; return m ? { id, app: m[1], widget: m[2], size: m[3] || '', query: m[4] || '' } : null; };
  const pinFor = (app, widget, size, query) => `app:${app}/${widget}${size ? ':' + size : ''}${query ? '?' + query : ''}`;
  const lsGet = k => { try { return JSON.parse(window.localStorage?.getItem(k) || 'null'); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { window.localStorage?.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const shellKind = () => { try { return document.documentElement?.dataset?.shell === 'desktop' ? 'desktop' : 'mobile'; } catch (_) { return 'mobile'; } };
  // Every installed app with a page of its own (what the box's list installed, the owner's links too), by name.
  function apps() {
    let list = [];
    try { list = window.WizCore?.apps?.(shellKind())?.APPS || []; } catch (_) {}
    return list.filter(a => a && a.kind === 'wizard' && a.url && a.source && APP_ID.test(String(a.id)))
      .sort((x, y) => String(x.name).localeCompare(String(y.name), undefined, { sensitivity: 'base' }));
  }
  const appOf = id => apps().find(a => a.id === id) || null;
  // The app's own address: a widget page and an options list must stay under it.
  const appBase = a => { try { const u = new URL(a.url, location.origin); return u.origin === location.origin ? u.pathname.replace(/[^/]*$/, '') : ''; } catch (_) { return ''; } };
  function inApp(a, page) {
    const base = appBase(a); if (!base || base.length < 2 || typeof page !== 'string' || !page || page.length > 500) return '';
    try { const u = new URL(page, location.origin + base); return u.origin === location.origin && u.pathname.startsWith(base) && !/\/\.\.?(\/|$)/.test(u.pathname) ? u.pathname + u.search : ''; } catch (_) { return ''; }
  }
  // wizard.app-widgets/1: { schema, widgets: [{ id, name, sizes, page, options? }] } (a bare list is read the same way).
  function cleanWidgets(a, body) {
    const list = Array.isArray(body) ? body : body && Array.isArray(body.widgets) ? body.widgets : null;
    if (!list) return null;
    const out = [];
    for (const w of list.slice(0, 12)) {
      if (!w || !W_ID.test(String(w.id)) || w.id === 'card' || out.some(x => x.id === w.id)) continue;
      const page = inApp(a, w.page); if (!page) continue;
      const sizes = [...new Set((Array.isArray(w.sizes) ? w.sizes : []).filter(x => SIZES.includes(x)))];
      const options = (Array.isArray(w.options) ? w.options : []).filter(o => o && OPT_ID.test(String(o.id)) && o.id !== 'size').slice(0, 4).map(o => ({
        id: o.id, name: str(o.name || o.id, 40),
        choices: (Array.isArray(o.choices) ? o.choices : []).filter(c => c && (typeof c.id === 'string' || typeof c.id === 'number') && String(c.id).length <= 80).slice(0, 100).map(c => ({ id: String(c.id), name: str(c.name || c.id, 60) })),
        from: inApp(a, o.from) }));
      out.push({ id: w.id, name: str(w.name || w.id, 40), sizes: sizes.length ? sizes : ['small'], page, options });
    }
    return out;
  }
  // What each app offers, kept on the device so Home draws its widgets at once: { [app]: { at, list } | { at, none } }.
  const W = { known: lsGet(WKEY) || {}, asking: new Map(), feeds: {}, feedAsking: new Set(), choices: {} };
  const timed = (p, ms = 5000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
  const getJson = async url => { const r = await timed(window.fetch(url, { cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers: { Accept: 'application/json' } })); return { status: r.status, ok: r.ok, json: /json/.test(r.headers?.get?.('content-type') || '') ? await r.json().catch(() => null) : null }; };
  function widgetsOf(appId, { ask = true } = {}) {
    const k = W.known[appId], a = appOf(appId);
    if (ask && a && (!k || Date.now() - k.at > (k.none ? NO_AGAIN : AGAIN)) && !W.asking.has(appId)) {
      W.asking.set(appId, (async () => {
        try {
          const r = await getJson(`/${appId}/api/widgets`);
          const list = r.ok ? cleanWidgets(a, r.json) : null;
          if (list) W.known[appId] = { at: Date.now(), list };
          else if ([404, 405, 410].includes(r.status) || r.ok) W.known[appId] = { at: Date.now(), none: true };
          else return;   // restarting: asked again on the next paint
          lsSet(WKEY, W.known); soon(); try { window.WosSettings?.refresh?.(); } catch (_) {} window.dispatchEvent?.(new Event('wos:home-widgets'));
        } catch (_) { /* offline: the device's copy stays */ } finally { W.asking.delete(appId); }
      })());
    }
    return k && Array.isArray(k.list) ? k.list : [];
  }
  // A default card's live line: the newest item of the app's inbox feed and how many there are.
  function feedOf(appId) {
    const f = W.feeds[appId];
    if ((!f || Date.now() - f.at > (f.none ? NO_AGAIN : FEED_EVERY)) && !W.feedAsking.has(appId)) {
      W.feedAsking.add(appId);
      getJson(`/${appId}/api/inbox`).then(r => {
        const d = r.json, ok = r.ok && d && d.inbox === 1 && Array.isArray(d.items);
        if (!ok && !(r.ok || [404, 405, 410].includes(r.status))) return;
        const items = ok ? d.items.filter(i => i && typeof i === 'object') : [];
        const top = items.slice().sort((x, y) => (Number(y.time) || 0) - (Number(x.time) || 0))[0];
        const next = ok ? { at: Date.now(), n: items.length, more: d.more === true, top: top ? str(top.title || top.text, 160) : '' } : { at: Date.now(), none: true };
        const was = JSON.stringify({ ...W.feeds[appId], at: 0 }); W.feeds[appId] = next;
        if (was !== JSON.stringify({ ...next, at: 0 })) soon();
      }, () => {}).finally(() => W.feedAsking.delete(appId));
    }
    return f && !f.none ? f : null;
  }
  const badgeOf = (appId, feed) => { let t = ''; try { t = String(window.WizCore?.workspaceNav?.label?.(appId) || ''); } catch (_) {} return t || (feed?.n ? (feed.more || feed.n > 50 ? '50+' : String(feed.n)) : ''); };
  const markOf = a => { try { return window.WizSigil ? window.WizSigil.box('span', 'hc-mark', a) : ''; } catch (_) { return ''; } };
  const optLabel = (p, w) => { const q = new URLSearchParams(p.query); return (w?.options || []).map(o => { const v = q.get(o.id); if (v == null) return ''; const c = [...o.choices, ...(W.choices[`${p.app}/${w.id}/${o.id}`] || [])].find(x => x.id === v); return c ? c.name : v; }).filter(Boolean).join(' · '); };
  // The name a pin goes by in Settings (Cards on Home, Apps on Home): the app, and the widget with what it shows.
  function pinName(id) {
    const p = parsePin(id); if (!p) return id;
    const a = appOf(p.app), app = a ? a.name : p.app;
    if (p.widget === 'card') return app;
    const w = widgetsOf(p.app, { ask: false }).find(x => x.id === p.widget), more = optLabel(p, w);
    return `${app} · ${w ? w.name : p.widget}${more ? ` · ${more}` : ''}`;
  }
  function appCardHtml(p, a) {
    const feed = feedOf(a.id), badge = badgeOf(a.id, feed), line = feed?.top || '';
    const sub = [badge ? `${badge} new` : '', line].filter(Boolean).join(' · ') || a.desc || a.name;
    return `<div class="hc-card hc-app" data-hc-card="${esc(p.id)}" data-morph-key="${esc(p.id)}"><button type="button" class="hc-hit" data-hc-app="${esc(a.id)}" aria-label="${esc(`${a.name}${sub ? ': ' + sub : ''}. Open ${a.name}`)}" title="${esc(sub)}"></button><span class="hc-viz">${markOf(a)}${badge ? `<i class="hc-badge">${esc(badge)}</i>` : ''}</span><b class="hc-val hc-line">${esc(line)}</b><small class="hc-lab">${esc(a.name)}</small></div>`;
  }
  // The widget's page with what Home adds: the size it is drawn at and the options chosen when it was pinned.
  function widgetUrl(p, w, size) {
    const u = new URL(w.page, location.origin), q = new URLSearchParams(p.query);
    for (const o of w.options) { const v = q.get(o.id); if (v != null) u.searchParams.set(o.id, v); }
    u.searchParams.set('size', size);
    return u.pathname + u.search;
  }
  function widgetHtml(p, a) {
    const w = widgetsOf(a.id).find(x => x.id === p.widget);
    const size = w ? (w.sizes.includes(p.size) ? p.size : w.sizes[0]) : (p.size || 'small');
    const head = `<span class="hc-whead"><button type="button" class="hc-hit" data-hc-app="${esc(a.id)}" aria-label="Open ${esc(a.name)}"></button>${markOf(a)}<small class="hc-lab">${esc(w ? (optLabel(p, w) || w.name) : a.name)}</small></span>`;
    if (!w) return `<div class="hc-card hc-w is-${size}" data-hc-card="${esc(p.id)}" data-morph-key="${esc(p.id)}">${head}<span class="hc-wwait">${esc(a.name)}</span></div>`;
    const url = widgetUrl(p, w, size), B = window.WizBrowserBoundary;
    return `<div class="hc-card hc-w is-${size}" data-hc-card="${esc(p.id)}" data-morph-key="${esc(p.id)}">${head}<iframe class="hc-wframe" allow="${esc(window.WizCore?.frameAllow?.('clipboard-write', { id: a.id }) || "clipboard-write; geolocation 'none'")}" data-hc-wframe="${esc(p.id)}" data-own-app="${esc(a.id)}"${B?.enabled ? ' ' + B.frameAttributes(url, a.id) : ''} src="${esc(url)}" title="${esc(`${a.name}: ${w.name}`)}" referrerpolicy="same-origin" loading="lazy"></iframe></div>`;
  }
  // A widget frame is a window of its app: the app kit connects, the skin's tokens and the boundary apply, and it goes
  // away with its card.
  const FRAMES = new Set();
  function bindFrames() {
    for (const f of FRAMES) if (!f.isConnected) { FRAMES.delete(f); try { f.__hcOff?.(); } catch (_) {} f.__hcOff = null; }
    if (!appsOn()) return;
    for (const f of document.querySelectorAll?.('iframe[data-hc-wframe]') || []) {
      if (f.__hcOff !== undefined && f.__hcOff !== null) continue;
      // Attached as its installed app (the app's registered address, as desk windows are); the widget page itself was
      // already checked to sit inside that address (inApp).
      const a = appOf(f.dataset.ownApp);
      f.__hcOff = (a && window.WizAppServices?.attach?.(f, { appId: a.id, path: a.url, isFront: () => false, isVisible: () => !!f.getClientRects().length, back: () => false })) || (() => {});
      FRAMES.add(f);
    }
  }
  // The pinned cards that can be drawn here (a pin for a page this device doesn't show, like Phone on a desktop, or
  // for an app that is not installed, waits). App pins only while wizard/home-widgets is on.
  function shown() {
    const pages = window.WosSettings?.homePages?.() || [], withApps = appsOn();
    return api.pins().map(id => {
      const page = pages.find(x => x.id === id); if (page) return { page };
      const p = withApps ? parsePin(id) : null, a = p && appOf(p.app);
      return a ? { pin: p, app: a } : null;
    }).filter(Boolean);
  }
  function gridHtml() { return shown().map(c => c.page ? cardHtml(c.page) : c.pin.widget === 'card' ? appCardHtml(c.pin, c.app) : widgetHtml(c.pin, c.app)).join(''); }
  function html(kind = 'phone') {
    if (!on()) return '';
    return `<div class="hc-wrap" data-hc-host="${esc(kind)}"><div class="hc-grid" role="group" aria-label="Home cards">${gridHtml()}</div></div>`;
  }
  const deskHtml = () => on() ? html('desktop') : '';

  /* ---------- painting: every Home holding cards repaints when what they show changes ---------- */
  let drag = null, painting = 0;
  const WATCHED = new WeakSet();   // Homes already registered with the readings poll (WosResources.watch)
  function paint() {
    if (drag?.id || !on()) return;
    const hosts = document.querySelectorAll?.('[data-hc-host]') || [];
    if (!hosts.length) return;
    const next = gridHtml();
    for (const host of hosts) {
      const grid = host.querySelector('.hc-grid'); if (!grid) continue;
      if (grid.__hc !== next) {
        // A widget frame stays loaded through a repaint (only what changed around it is patched).
        if (!(grid.querySelector('iframe[data-hc-wframe]') && window.WosMorph?.morph(grid, `<div class="hc-grid" role="group" aria-label="Home cards">${next}</div>`))) grid.innerHTML = next;
        grid.__hc = next;
      }
      // Keeps the readings fresh while a Home shows them. Only a Home not registered yet, or no poll under way, starts
      // the readings poll: every poll ends in wos:resources, which repaints here, so starting it on each repaint kept
      // an idle Home repainting about 16 times a second (and asking a failing reading as often; wizard-ux issue 2347).
      if (host.getClientRects?.().length) {
        const st = R()?.state;
        if (!WATCHED.has(host) || !(st?.timer || st?.busy)) { WATCHED.add(host); R()?.watch?.(host); }
      }
    }
    bindFrames();
  }
  /* A shell repainting a whole Home (app-cards.js, desktop-home.js, WosSkinHost.paintHome): while a widget frame is
   * up, the new markup is patched in (WosMorph) so the frame is not reloaded; true = done, false = the shell paints. */
  function repaint(el, html) {
    if (!appsOn() || !el?.querySelector?.('[data-hc-host] iframe[data-hc-wframe]') || !window.WosMorph || el.childElementCount !== 1) return false;
    const done = window.WosMorph.morph(el.firstElementChild, String(html).trim(), { keep: n => n.matches?.('[data-slot="home-main"]') && n.childNodes.length > 0 });
    if (done) bindFrames();
    return done;
  }
  const soon = () => { if (painting) return; painting = setTimeout(() => { painting = 0; paint(); }, 60); };
  const pinStore = store({ changed: () => { soon(); try { window.WosSettings?.refresh?.(); } catch (_) {} } });
  /* ---------- pinning apps: Settings › Appearance › Apps on Home, and the app's long-press sheet ---------- */
  function optionSelect(a, w, o) {
    const key = `${a.id}/${w.id}/${o.id}`, list = [...o.choices, ...(W.choices[key] || [])];
    if (o.from && !W.choices[key] && !W.asking.has(key)) {
      W.asking.set(key, getJson(o.from).then(r => { const l = Array.isArray(r.json) ? r.json : Array.isArray(r.json?.choices) ? r.json.choices : []; W.choices[key] = l.filter(c => c && (typeof c.id === 'string' || typeof c.id === 'number') && String(c.id).length <= 80).slice(0, 200).map(c => ({ id: String(c.id), name: str(c.name || c.id, 60) })); try { window.WosSettings?.refresh?.(); } catch (_) {} window.dispatchEvent?.(new Event('wos:home-widgets')); }, () => { W.choices[key] = []; }).finally(() => W.asking.delete(key)));
    }
    return `<label class="hc-opt"><span>${esc(o.name)}</span><select data-hc-opt="${esc(o.id)}">${list.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') || '<option value="">Loading…</option>'}</select></label>`;
  }
  // One app's rows: its card, then each widget (with its options) and each copy of it already on Home.
  function appRows(appId) {
    const a = appOf(appId); if (!a || !appsOn()) return '';
    const pins = api.pins(), card = pinFor(a.id, 'card');
    const btn = (id, pinned) => `<button type="button" class="st-pin" data-st-pin="${esc(id)}" data-hc-pin="${esc(id)}" aria-pressed="${pinned}">${pinned ? 'Unpin' : 'Pin to Home'}</button>`;
    let out = `<div class="st-row st-hc-row st-hc-app" data-hc-row="${esc(card)}">${markOf(a)}<span class="st-tx"><b>${esc(a.name)}</b><small>Its card: badge and newest item</small></span>${btn(card, pins.includes(card))}</div>`;
    for (const w of widgetsOf(a.id)) {
      const mine = pins.map(parsePin).filter(p => p && p.app === a.id && p.widget === w.id);
      for (const p of mine) {
        const size = w.sizes.includes(p.size) ? p.size : w.sizes[0];
        out += `<div class="st-row st-hc-row st-hc-w" data-hc-row="${esc(p.id)}"><span class="st-tx"><b>${esc(w.name)}${optLabel(p, w) ? ` · ${esc(optLabel(p, w))}` : ''}</b><small>On Home · ${esc(size)}</small></span>${w.sizes.length > 1 ? `<button type="button" class="st-pin" data-hc-size="${esc(p.id)}">Size: ${esc(size)}</button>` : ''}${btn(p.id, true)}</div>`;
      }
      const can = w.options.length || !mine.length;   // a widget with options can be pinned again with other choices
      if (can) out += `<div class="st-row st-hc-row st-hc-w" data-hc-widget="${esc(a.id + '/' + w.id)}"><span class="st-tx"><b>${esc(w.name)}</b><small>Widget · ${esc(w.sizes.join(', '))}</small></span>${w.options.map(o => optionSelect(a, w, o)).join('')}<button type="button" class="st-pin" data-hc-add="${esc(a.id + '/' + w.id)}" aria-pressed="false">Pin to Home</button></div>`;
    }
    return out;
  }
  function appsHtml() {
    if (!appsOn()) return '';
    const list = apps();
    return `<div class="st-group" data-hc-apps><h4>Apps on Home</h4>${list.map(a => appRows(a.id)).join('') || '<div class="st-empty">No apps installed yet.</div>'}<p class="st-hint">Every app has a card; some apps also offer widgets of their own.</p></div>`;
  }
  // A tap in those rows (Pin to Home / Unpin go through data-st-pin in Settings; here for the app sheet too).
  function rowAct(el) {
    if (!appsOn() || !el?.closest) return false;
    const pin = el.closest('[data-hc-pin]');
    if (pin) { api.toggle(pin.dataset.hcPin); return true; }
    const add = el.closest('[data-hc-add]');
    if (add) {
      const [appId, wid] = add.dataset.hcAdd.split('/'), w = widgetsOf(appId, { ask: false }).find(x => x.id === wid); if (!w) return true;
      const q = new URLSearchParams();
      for (const s of add.closest('[data-hc-widget]')?.querySelectorAll('select[data-hc-opt]') || []) if (s.value) q.set(s.dataset.hcOpt, s.value);
      const id = pinFor(appId, wid, '', q.toString());
      if (ID.test(id)) pinStore.pin(id);
      return true;
    }
    const sz = el.closest('[data-hc-size]');
    if (sz) {
      const p = parsePin(sz.dataset.hcSize), w = p && widgetsOf(p.app, { ask: false }).find(x => x.id === p.widget); if (!w) return true;
      const cur = w.sizes.includes(p.size) ? p.size : w.sizes[0], size = w.sizes[(w.sizes.indexOf(cur) + 1) % w.sizes.length];
      const next = pinFor(p.app, p.widget, size === w.sizes[0] ? '' : size, p.query);
      if (next !== p.id && !api.pins().includes(next)) { pinStore.pin(next, p.id); pinStore.unpin(p.id); }
      return true;
    }
    return false;
  }
  const api = { on, appsOn, pins: () => pinStore.pins(), toggle: id => pinStore.toggle(id), move: (id, before) => pinStore.move(id, before), html, deskHtml, store, paint, apply, repaint, appRows, appsHtml, rowAct, pinName, isAppPin: id => !!parsePin(id), cleanWidgets };
  window.WosHomeCards = api;

  if (typeof document === 'undefined' || !document.addEventListener) return;
  // Cards open their page; the colour dots on Appearance change the colour in place.
  function openPage(id) {
    const shell = window.__wos || window.__wux;
    if (shell?.openSettings) shell.openSettings(id);
  }
  document.addEventListener('click', e => {
    if (!on()) return;
    if (drag?.picked || Date.now() < (drag?.until || 0)) { e.preventDefault(); e.stopPropagation(); return; }
    const sw = e.target.closest?.('[data-hc-skin]');
    if (sw && sw.closest('[data-hc-host]')) {
      e.preventDefault(); e.stopPropagation();
      const S = window.WosSkin, id = sw.dataset.hcSkin;
      if (S?.set && id !== S.current) { S.set(id); void window.WosExperience?.chooseSkin?.(); try { window.WosSettings?.refresh?.(); } catch (_) {} soon(); }
      return;
    }
    const app = e.target.closest?.('[data-hc-app]');
    if (app && app.closest('[data-hc-host]')) { e.preventDefault(); e.stopPropagation(); if (appsOn()) window.WizOpenApp?.(app.dataset.hcApp); return; }
    const b = e.target.closest?.('[data-hc-open]');
    if (!b || !b.closest('[data-hc-host]')) return;
    e.preventDefault(); e.stopPropagation(); openPage(b.dataset.hcOpen);
  }, true);
  // Hold and drag to reorder (listened on window, capture, so no shell gesture takes the moves first): a press held still for a moment picks the card up; it follows the finger or pointer and
  // drops before the card it is over. Moving first is a scroll or a swipe, never a drag.
  const HOLD = 380;
  // A shell may repaint its Home mid-gesture (a new reading, a chat): the held card is found again by its page id.
  const liveCard = id => [...document.querySelectorAll(`[data-hc-host] [data-hc-card="${CSS.escape(id)}"]`)].find(c => c.getClientRects().length) || null;
  const unmark = () => document.querySelectorAll('[data-hc-host] :is(.is-picked, .is-sorting, .is-target)').forEach(n => { n.classList.remove('is-picked', 'is-sorting', 'is-target'); n.style.transform = ''; });
  const mark = d => { const c = liveCard(d.id) || d.card; d.card = c; c.classList.add('is-picked'); c.closest('.hc-grid')?.classList.add('is-sorting'); return c; };
  // A press whose end this page never saw (wizard-ux issue 2347): the finger was let go over a widget frame after a
  // repaint took the pressed card away, so the pointerup went to the frame's own page. A held card left like that took
  // every later click in the shell and stopped scrolling until the app was closed. A new press, or the page losing
  // focus or going to the background, means that press is over.
  const endStale = () => {
    const d = drag; if (!d?.id) return;
    clearTimeout(d.timer); drag = null;
    if (d.picked) { unmark(); soon(); }
  };
  window.addEventListener('pointerdown', e => {
    endStale();
    if (!on() || e.button > 0) return;
    const card = e.target.closest?.('[data-hc-host] [data-hc-card]'); if (!card || e.target.closest('[data-hc-skin]')) return;
    const at = { x: e.clientX, y: e.clientY, card, id: card.dataset.hcCard, pointer: e.pointerId, picked: false, moved: false };
    at.timer = setTimeout(() => { if (drag !== at) return; at.picked = true; mark(at); try { navigator.vibrate?.(8); } catch (_) {} }, HOLD);
    drag = at;
  }, true);
  window.addEventListener('pointermove', e => {
    const d = drag; if (!d?.id || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.picked) { if (Math.hypot(dx, dy) > 8) { clearTimeout(d.timer); drag = null; } return; }
    e.preventDefault(); d.moved = true;
    const card = mark(d), grid = card.closest('.hc-grid');
    card.style.transform = `translate(${dx}px, ${dy}px)`;
    const over = [...(grid?.querySelectorAll('[data-hc-card]') || [])].filter(c => c !== card).find(c => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
    grid?.querySelectorAll('.is-target').forEach(c => c.classList.remove('is-target'));
    if (over) {
      over.classList.add('is-target');
      const r = over.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
      let next = over.nextElementSibling; if (next === card) next = next.nextElementSibling;   // never "before itself"
      d.target = after ? next?.dataset?.hcCard || '' : over.dataset.hcCard; d.over = over.dataset.hcCard;
    }
  }, { capture: true, passive: false });
  // While a card is held, the page must not scroll or swipe under it (touch moves are not passive here for that).
  window.addEventListener('touchmove', e => { if (drag?.picked) e.preventDefault(); }, { capture: true, passive: false });
  const drop = e => {
    const d = drag; if (!d?.id || (e.pointerId != null && e.pointerId !== d.pointer)) return;
    clearTimeout(d.timer);
    if (!d.picked) { drag = null; return; }
    unmark();
    if (d.moved && d.over && e.type === 'pointerup') pinStore.move(d.id, d.target === d.id ? '' : d.target);
    const done = drag = { until: Date.now() + 400 };   // the click that ends the press opens nothing
    setTimeout(() => { if (drag === done) drag = null; soon(); }, 420);
  };
  window.addEventListener('pointerup', drop, true);
  window.addEventListener('pointercancel', drop, true);
  window.addEventListener('contextmenu', e => { if (on() && e.target.closest?.('[data-hc-host] [data-hc-card]') && drag?.id) e.preventDefault(); }, true);
  window.addEventListener('blur', endStale);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') endStale(); });

  // What the cards show changes: readings, chats, pins on another device, the switch itself.
  window.addEventListener?.('wos:resources', soon);
  window.addEventListener?.('wos:prefs', soon);
  // A feature switch flipped: the Try new features card counts the ones on (wizard-os#1202).
  window.addEventListener?.('wos:experience', () => { if (on()) soon(); });
  window.addEventListener?.('wizard:notify-attention', soon);
  // App cards: an app's badge changed, the box's app list changed, a widget frame (re)loaded.
  window.addEventListener?.('wizard:app-counts', () => { if (appsOn()) soon(); });
  window.addEventListener?.('wizard:apps', () => { if (appsOn()) soon(); });
  document.addEventListener('load', e => {
    if (!e.target?.matches?.('iframe[data-hc-wframe]')) return;
    bindFrames();
    // A press that ends over the widget's own page ends there (wizard-ux issue 2347): its release never reaches Home.
    try { for (const t of ['pointerup', 'pointercancel']) e.target.contentWindow.addEventListener(t, endStale, true); } catch (_) {}
  }, true);
  window.addEventListener?.('focus', () => { if (on()) void pinStore.read(true); });
  document.addEventListener('visibilitychange', () => { if (on() && document.visibilityState !== 'hidden') { void pinStore.read(true); soon(); } });
  try { window.WizLive?.onChange?.(soon); } catch (_) {}
  setInterval(() => { if (on() && document.visibilityState !== 'hidden' && document.querySelector('[data-hc-host]')?.getClientRects().length) { soon(); void pinStore.read(); } }, 15000);
  let was = on() + ':' + appsOn();
  // Switched while a Home is showing: off takes the cards away at once; on, each Home paints them (app-home.js and
  // desktop-pickany.js listen for wos:home-cards), and the AI apps' empty Home gets them under its message box now
  // (its next repaint draws the same markup from chats-threadpaint.js).
  const follow = () => {
    const state = on() + ':' + appsOn(); if (state === was) return; was = state;
    const now = on();
    if (!now) { document.querySelectorAll('[data-hc-host]').forEach(n => n.remove()); bindFrames(); }
    else {
      void pinStore.read(true);
      for (const form of document.querySelectorAll('.ch-thread .ch-compose')) if (form.closest('.ch-thread').querySelector('.ch-newchat') && !form.parentElement.querySelector(':scope > [data-hc-host]')) form.insertAdjacentHTML('afterend', deskHtml());
    }
    window.dispatchEvent?.(new Event('wos:home-cards'));
  };
  try { new MutationObserver(follow).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  if (on()) void pinStore.read(true);
})();
