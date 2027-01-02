/* Wizard UX core: inline action cards in chat (wizard-ux issue 1463, on for everyone; switch wizard/action-cards removed).
 *
 * An app's agent tool prepares an action (a Messenger draft, a mail reply, a calendar event) and keeps it in the app,
 * pending. The agent puts one marker line in its reply:
 *
 *   [WIZARD_ACTION_V1]{"app":"wizard-messenger","id":"draft-42"}[/WIZARD_ACTION_V1]
 *
 * and the thread shows a small card instead: the app's own preview (title, short body, fields), with Approve, Edit
 * and Open in app (and a quiet Reject). The contract is wizard-os spec/APP_ACTIONS.md (`wizard.app-actions/1`):
 *
 *   GET  <app url>api/actions/<id>  -> { schema, id, title, body?, fields?, state, open?, approve_label?, message? }
 *   POST <app url>api/actions/<id>  (X-Wizard-Action: 1, the box Origin) { decision: approve|reject, fields? } -> same
 *
 * The marker names only the app and the item: what the card shows and what Approve does always come from the app
 * itself, read at the app's own same-origin path (the owner's browser, like the app's own page), never from the
 * agent's words. The path is fixed (`api/actions/<id>` under the installed app's url), so a reply can't aim the POST
 * anywhere else. A message is history: the card shows the item's CURRENT state (read when it paints, at most every
 * 15 s, and again when the page shows), so an item already sent from the app or another device reads as done.
 *
 * The marker is always hidden from the text (core/chat-kit.js actionIds/cleanText), like every chat marker. Look:
 * core/action-cards.css. */
'use strict';
(() => {
  const SCHEMA = 'wizard.app-actions/1', FRESH_MS = 15000;
  const KEY = /^([a-z0-9][a-z0-9-]{0,62})\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/, FIELD = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
  const DONE = { approved: 'Approved', rejected: 'Rejected', failed: 'Didn’t go through', expired: 'No longer waiting' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  const cards = new Map(); // key -> { doc, at, read, busy, err, gone, fail, edit, draft }
  const cardOf = key => { let c = cards.get(key); if (!c) cards.set(key, c = { doc: null, at: 0, read: null, busy: '', err: '', gone: false, fail: '', edit: false, draft: {} }); return c; };

  // The installed app (the box's own list), its page on this origin. Anything else: no card reads or sends.
  function appOf(app) {
    let a = null;
    try { for (const r of [window.WizCore?.apps?.('mobile'), window.WizCore?.apps?.('desktop')]) { a = r?.APP?.[app] || (r?.APPS || []).find(x => x.id === app) || null; if (a) break; } } catch (_) {}
    const raw = a && a.kind === 'wizard' ? (a.originalUrl || a.url || '') : '';
    if (!raw) return null;
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== location.origin) return null;
      const base = u.pathname.endsWith('/') ? u.pathname : u.pathname.replace(/[^/]*$/, '');
      return { id: app, name: String(a.name || app), base };
    } catch (_) { return null; }
  }
  const apiOf = (a, id) => a.base + 'api/actions/' + encodeURIComponent(id);

  function norm(d, id) {
    if (!d || typeof d !== 'object' || Array.isArray(d) || String(d.id ?? '') !== id) return null;
    if (d.schema !== undefined && d.schema !== SCHEMA) return null;
    const state = d.state === 'pending' || Object.hasOwn(DONE, d.state) ? d.state : 'pending';
    const fields = (Array.isArray(d.fields) ? d.fields : []).filter(f => f && typeof f === 'object' && FIELD.test(String(f.id || ''))).slice(0, 8).map(f => {
      const value = typeof f.value === 'string' ? f.value.slice(0, 4000) : f.value == null ? '' : String(f.value).slice(0, 4000);
      return { id: String(f.id), label: str(f.label, 60) || String(f.id), value, editable: f.editable === true, multiline: f.multiline === true || value.length > 60 || value.includes('\n') };
    });
    return { id, state, title: str(d.title, 140) || 'Proposed action', kind: str(d.kind, 40), body: str(d.body, 600), fields, open: str(d.open, 600), approve: str(d.approve_label, 30) || 'Approve', message: str(d.message, 240) };
  }

  async function call(a, id, body) {
    const r = await window.fetch(apiOf(a, id), { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Wizard-Action': '1' } : { Accept: 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const d = await r.json().catch(() => null);
    return { status: r.status, ok: r.ok, d };
  }
  function read(key, force) {
    const c = cardOf(key), m = KEY.exec(key), a = m && appOf(m[1]);
    if (!a || c.read || c.busy || c.edit || typeof window.fetch !== 'function') return c.read;
    if (!force && c.at && Date.now() - c.at < FRESH_MS) return null;
    c.at = Date.now();
    c.read = call(a, m[2]).then(r => {
      if (c.busy) return; // a decision's answer is newer
      if (r.status === 404) { c.gone = true; c.fail = ''; return; }
      const doc = r.ok ? norm(r.d, m[2]) : null;
      if (doc) { c.doc = doc; c.gone = false; c.fail = ''; } else c.fail = r.status === 401 || r.status === 403 ? 'signin' : 'down';
    }, () => { c.fail = 'down'; }).finally(() => { c.read = null; c.at = Date.now(); paint(); });
    return c.read;
  }

  function buttons(c, a, d) {
    const busy = !!c.busy, dis = busy ? ' disabled' : '';
    const open = a ? `<button type="button" class="ch-act-btn" data-act="open"${dis}>Open in app</button>` : '';
    if (!d || d.state !== 'pending') return open ? `<div class="ch-act-btns">${open}</div>` : '';
    const editable = d.fields.some(f => f.editable);
    if (c.edit) return `<div class="ch-act-btns"><button type="button" class="ch-act-btn pri" data-act="approve"${dis}>${busy && c.busy === 'approve' ? 'Sending…' : esc(d.approve)}</button><button type="button" class="ch-act-btn" data-act="cancel"${dis}>Cancel</button>${open}</div>`;
    return `<div class="ch-act-btns"><button type="button" class="ch-act-btn pri" data-act="approve"${dis}>${busy && c.busy === 'approve' ? 'Sending…' : esc(d.approve)}</button>`
      + `${editable ? `<button type="button" class="ch-act-btn" data-act="edit"${dis}>Edit</button>` : ''}${open}`
      + `<button type="button" class="ch-act-btn no" data-act="reject"${dis}>${busy && c.busy === 'reject' ? 'Rejecting…' : 'Reject'}</button></div>`;
  }
  function fieldsHtml(c, d) {
    if (!d.fields.length) return '';
    const editing = c.edit && d.state === 'pending';
    return `<div class="ch-act-f">${d.fields.map(f => {
      if (editing && f.editable) {
        const v = Object.hasOwn(c.draft, f.id) ? c.draft[f.id] : f.value;
        return `<label class="ch-act-fr"><span>${esc(f.label)}</span>${f.multiline ? `<textarea data-act-field="${esc(f.id)}" rows="3" maxlength="4000">${esc(v)}</textarea>` : `<input data-act-field="${esc(f.id)}" maxlength="4000" value="${esc(v)}">`}</label>`;
      }
      return `<div class="ch-act-fr"><span>${esc(f.label)}</span><p>${esc(f.value)}</p></div>`;
    }).join('')}</div>`;
  }
  // Not an app's action: WizardOS's own cards, an external drive (core/external-drive.js) and a credential request
  // (core/secret-request.js, always) and a repair (core/access-levels.js). One with an on() shows only while its switch is on.
  const own = m => m && [window.WosExternalDrive, window.WosSecretRequest, window.WosAccessLevels?.card].find(D => D && m[1] === D.APP && (!D.on || D.on())) || null;
  function rows(key) {
    const m = KEY.exec(key); if (!m) return '';
    if (own(m)) return own(m).rows(m[2]);
    const c = cardOf(key), a = appOf(m[1]), name = a?.name || m[1];
    const head = sub => `<div class="ch-act-h"><span class="ch-act-app">${esc(name)}${sub ? ` · ${esc(sub)}` : ''}</span></div>`;
    if (!a) return head() + `<p class="ch-act-note">${esc(name)} isn’t installed on this Wizard.</p>`;
    void read(key, false);
    const d = c.doc;
    if (c.gone) return head() + `<p class="ch-act-note">This item is no longer in ${esc(name)}.</p>` + buttons(c, a, null);
    if (!d) return head() + `<p class="ch-act-note">${c.fail === 'signin' ? `Open ${esc(name)} once, then try again.` : c.fail ? `Can’t reach ${esc(name)} right now.` : `Loading from ${esc(name)}…`}</p>` + (c.fail ? buttons(c, a, null) : '');
    const st = d.state === 'pending' ? '' : `<p class="ch-act-st ${d.state === 'approved' ? 'ok' : 'no'}" role="status">${d.state === 'approved' ? '✓ ' : ''}${esc(DONE[d.state])}${d.message ? ` · ${esc(d.message)}` : ''}</p>`;
    return head(d.kind) + `<b class="ch-act-t">${esc(d.title)}</b>${d.body ? `<p class="ch-act-b">${esc(d.body)}</p>` : ''}${fieldsHtml(c, d)}${st}`
      + `${c.err ? `<small class="ch-act-err" role="alert">${esc(c.err)}</small>` : ''}${buttons(c, a, d)}`;
  }
  const keysOf = list => [...new Set((Array.isArray(list) ? list : String(list || '').split(' ')).filter(k => KEY.test(String(k))))].slice(0, 4);
  // The thread's markup for one reply's cards (core/chats-attach.js turnHtml).
  function html(list) {
    return keysOf(list).map(key => { const inner = rows(key); return `<div class="ch-act" data-action-card="${esc(key)}" data-morph-key="act:${esc(key)}" role="group" aria-label="${esc(own(KEY.exec(key))?.label || 'Proposed action')}"${inner ? '' : ' hidden'}>${inner}</div>`; }).join('');
  }
  function paint() {
    let nodes = []; try { nodes = [...(document.querySelectorAll?.('[data-action-card]') || [])]; } catch (_) {}
    for (const n of nodes) {
      const key = n.dataset.actionCard, next = rows(key);
      if (n.__wosAct === next) continue;
      const f = n.contains(document.activeElement) ? document.activeElement : null;
      const field = f?.dataset?.actField, act = f?.dataset?.act, sel = field && typeof f.selectionStart === 'number' ? [f.selectionStart, f.selectionEnd] : null;
      const typed = n.querySelector('[data-act-keep]'); // a field whose text is kept nowhere else stays the same field
      n.innerHTML = next; n.__wosAct = next; n.hidden = !next;
      const slot = typed && n.querySelector('[data-act-keep]');
      if (slot) { slot.replaceWith(typed); if (f === typed) typed.focus({ preventScroll: true }); }
      const back = field ? n.querySelector(`[data-act-field="${CSS.escape(field)}"]`) : act ? n.querySelector(`[data-act="${CSS.escape(act)}"]`) : null;
      if (back) { back.focus({ preventScroll: true }); if (sel) try { back.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
    }
  }

  async function decide(key, decision, toast) {
    const c = cardOf(key), m = KEY.exec(key), a = m && appOf(m[1]);
    if (!a || !c.doc || c.doc.state !== 'pending' || c.busy) return;
    const fields = {};
    if (decision === 'approve' && c.edit) for (const f of c.doc.fields) if (f.editable && Object.hasOwn(c.draft, f.id)) fields[f.id] = String(c.draft[f.id]).slice(0, 4000);
    c.busy = decision; c.err = ''; paint();
    try {
      const r = await call(a, m[2], { decision, ...(Object.keys(fields).length ? { fields } : {}) });
      const doc = norm(r.d, m[2]);
      if (doc) c.doc = doc;
      if (r.ok && doc) { c.edit = false; c.draft = {}; }
      else if (r.status === 404) { c.gone = true; c.edit = false; }
      else if (!doc || doc.state === 'pending') c.err = str(r.d?.message, 200) || str(r.d?.error, 200) || `${a.name} said no (${r.status})`;
      else { c.edit = false; c.draft = {}; }
    } catch (_) { c.err = `Couldn’t reach ${a.name}. Nothing was sent.`; }
    c.busy = ''; c.at = Date.now(); paint();
    if (c.err) toast?.('!', c.err);
  }
  function openIn(key, toast) {
    const m = KEY.exec(key), a = m && appOf(m[1]); if (!a) return;
    const d = cardOf(key).doc;
    let path = '';
    if (d?.open) { try { const u = new URL(d.open, location.origin + a.base); if (u.origin === location.origin && u.pathname.startsWith(a.base)) path = u.pathname + u.search + u.hash; } catch (_) {} }
    const open = window.WizOpenApp;
    if (typeof open === 'function' && ((path && open(a.id, path)) || open(a.id))) return;
    toast?.('!', `Open ${a.name} from Apps`);
  }
  // A tap inside a card (core/chats-bind.js routes [data-act] here). Returns true when it was a card's button.
  function tap(btn, toast, ctx = {}) {
    const card = btn?.closest?.('[data-action-card]'), key = card?.dataset.actionCard, act = btn?.dataset?.act;
    if (!card || !KEY.test(String(key)) || !act || btn.disabled) return false;
    const mine = own(KEY.exec(key)), id = KEY.exec(key)[2];
    if (mine) { mine.tap(act, id, toast, ctx, card); return true; }
    const c = cardOf(key);
    if (act === 'open') openIn(key, toast);
    else if (act === 'approve' || act === 'reject') void decide(key, act, toast);
    else if (act === 'edit' && c.doc?.state === 'pending') {
      c.edit = true; c.err = ''; c.draft = Object.fromEntries(c.doc.fields.filter(f => f.editable).map(f => [f.id, f.value])); paint();
      card.querySelector('[data-act-field]')?.focus({ preventScroll: true });
    } else if (act === 'cancel') { c.edit = false; c.draft = {}; c.err = ''; paint(); }
    return true;
  }
  try {
    document.addEventListener('input', e => {
      const f = e.target?.closest?.('[data-action-card] [data-act-field]'); if (!f) return;
      const c = cardOf(f.closest('[data-action-card]').dataset.actionCard); if (c.edit) c.draft[f.dataset.actField] = String(f.value).slice(0, 4000);
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; for (const n of document.querySelectorAll('[data-action-card]')) void read(n.dataset.actionCard, true);
      for (const sid of new Set([...document.querySelectorAll('.ch-rb.ch-rb-acts[data-rb-sid]')].map(n => n.dataset.rbSid))) void raRead(sid, true); }); // action rows: another device's taps
  } catch (_) {}
  /* ---- Tap-to-answer buttons inside a reply (wizard-ux issue 1889, on for everyone) ----
   * The agent writes [WIZARD_BUTTONS_V1]{"group","buttons":[{"id","label"}]} lines (core/chat-kit.js buttonGroups);
   * the reply draws each group's buttons where its line sits. A tap marks the button picked on the tap frame (the
   * group's others dim) and joins this thread's waiting picks. The rows of one reply are one form (issue 2334): while
   * another group of that reply is still open a tap only selects, with no timer, nothing sent and no Working hold (the
   * owner can leave or reload: the waiting picks are kept on this device per thread, like a draft, RB_STORE). The tap
   * that answers the last open group sends every waiting pick on the tap frame (issue 2149), as ONE ordinary
   * owner message through the thread's own send path (the outbox: retries, routed agents, steering a running reply),
   * readable "Tapped Done · Workout" lines plus [WIZARD_TAPS_V1]{"taps":[{thread,message,group,button,label}]}. The
   * thread draws that message as a machine line (core/chats-attach.js). What is picked is read back from the thread's
   * own history (so a reload and every other device see it) plus this device's taps not landed yet; a group can be
   * changed until the agent has replied after its tap. A typed send in the thread takes the waiting picks along, above
   * its words (replyTake, core/chats-send.js). Once handed to the outbox a tap shows as on its way: the pending Tapped
   * line (replyWaitHtml, drawn by core/chats-threadpaint.js) and its button busy. */
  const RB_LOCAL_MS = 10 * 60e3, RB_STORE = 'wos.reply-picks.v1';
  const rbLocal = new Map(); // `${thread}\n${message}\n${group}` -> { button, label, at } (tapped here, not in the history yet)
  const rbBatch = new Map(); // thread -> { taps: [], send, repaint, toast }: picks made, not sent yet (issue 2334)
  const rbSending = new Map(); // thread -> taps handed to the outbox, until it has saved them
  const rbKey = (sid, msg, group) => `${sid}\n${msg}\n${group}`;
  // The waiting picks on this device, per thread (issue 2334): a reload or a crash keeps them, like a typed draft.
  function rbSave() {
    const all = {};
    for (const [sid, b] of rbBatch) if (b.taps.length) all[sid] = b.taps.map(({ thread, message, group, button, label, at }) => ({ thread, message, group, button, label, at }));
    try { if (Object.keys(all).length) localStorage.setItem(RB_STORE, JSON.stringify(all)); else localStorage.removeItem(RB_STORE); } catch (_) {}
  }
  try {
    const all = JSON.parse(localStorage.getItem(RB_STORE) || '{}') || {};
    for (const [sid, taps] of Object.entries(all)) {
      const ok = (Array.isArray(taps) ? taps : []).filter(t => t && typeof t.message === 'string' && typeof t.group === 'string' && typeof t.button === 'string' && typeof t.label === 'string')
        .map(t => ({ thread: sid, message: t.message, group: t.group, button: t.button, label: t.label, at: Number(t.at) || Date.now() }));
      if (!ok.length) continue;
      rbBatch.set(sid, { taps: ok });
      for (const t of ok) rbLocal.set(rbKey(sid, t.message, t.group), { button: t.button, label: t.label, at: t.at });
    }
  } catch (_) {}
  /* Send N of M (wizard-ux issue 2413, on for everyone): while picks of a reply with several groups wait, a button
   * under its last row sends the picks made so far as that one message (rbSendSome). The reply is then marked on
   * this device (RB_SOME_STORE, kept like the waiting picks): its unanswered groups stay open and a later answer
   * there goes at once as its own message. */
  const RB_SOME_STORE = 'wos.reply-sent-some.v1';
  let rbSkipped = [];
  try { const v = JSON.parse(localStorage.getItem(RB_SOME_STORE) || '[]'); rbSkipped = Array.isArray(v) ? v.filter(k => typeof k === 'string') : []; } catch (_) {}
  // The mark is the route's own (issue 2455): main and a routed agent can share one thread id (live.js sessionFor),
  // so the mark carries the agent the reply's taps are sent to (ctx.agent, the same one core/chats-bind.js hands
  // sendChat); main's ('') keeps the form already saved on devices.
  const rbSkipKey = (sid, msg, agent) => rbKey(sid, msg, '') + (agent ? String(agent) : '');
  const rbSkip = keys => { rbSkipped = [...rbSkipped.filter(k => !keys.includes(k)), ...keys].slice(-200); try { localStorage.setItem(RB_SOME_STORE, JSON.stringify(rbSkipped)); } catch (_) {} };
  const KIT = () => window.WosChat || null;
  /* Set a reminder opens a picker (wizard-ux issue 3230, on for everyone): a plain reply button labelled
   * Set a reminder (or Remind me) opens the date and time picker (core/scheduled-reminders.js WosBoomerang.remind) in
   * the chat instead of being sent; the ask it answers is the reminder's text. Opening or cancelling sends nothing.
   * Once set, the row shows the scheduled time and counts as answered (kept on this device, RM_STORE, like the waiting
   * picks), and another tap makes no second reminder. Nothing goes to the agent. */
  const RM_STORE = 'wos.reply-reminders.v1', RM_LABEL = /^(?:set (?:a )?reminder|remind me)$/i;
  const rmSet = new Map(); // `${thread}\n${message}\n${group}` -> { id, button, label }
  try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(RM_STORE) || '{}') || {})) if (v && typeof v.button === 'string' && typeof v.label === 'string') rmSet.set(k, { id: String(v.id || ''), button: v.button, label: v.label }); } catch (_) {}
  const rmSave = () => { try { localStorage.setItem(RM_STORE, JSON.stringify(Object.fromEntries([...rmSet].slice(-200)))); } catch (_) {} };
  // The reminder set from this group (any copy of it, chat-kit `also`).
  const rmOf = (sid, g) => { if (!sid) return null; for (const msg of [g.msg, ...(Array.isArray(g.also) ? g.also : [])]) { const r = rmSet.get(rbKey(sid, msg, g.group)); if (r) return r; } return null; };
  function rmTap(btn, box, sid, ctx) {
    const msg = box.dataset.rbMsg, group = box.dataset.rbGroup, k = rbKey(sid, msg, group);
    if (!msg || !group) return true;
    const had = rmOf(sid, { msg, group }); if (had) { ctx.toast?.('◷', 'Reminder already set · ' + had.label); return true; }
    const opened = window.WosBoomerang.remind({ sessionId: sid, agent: String(ctx.agent || ''), key: k, text: group, onSet(r) {
      rmSet.delete(k); rmSet.set(k, { id: r.id, button: btn.dataset.rb, label: r.label }); rmSave();
      ctx.toast?.('◷', 'Reminder set · ' + r.label); ctx.repaint?.();
      // This was the reply's last open ask: its waiting answers go now, as the last tap would send them (the reminder
      // itself is never part of that message). The row on screen after the repaint, else the tapped one.
      if (!rbBatch.get(sid)?.taps.some(t => t.message === msg)) return;
      let now = null; try { now = document.querySelector(`.ch-rb[data-rb-msg="${CSS.escape(msg)}"][data-rb-group="${CSS.escape(group)}"]`); } catch (_) {}
      if (!rbOthersOpen(now || box, sid)) void rbFlush(sid);
    } });
    if (!opened) ctx.toast?.('◷', 'Saving that reminder…');
    return true;
  }
  const tapsOfText = s => KIT()?.tapsOf ? KIT().tapsOf(s).taps : [];
  // Thread `sid`'s picks: `${message}\n${group}` -> { button, label, at, locked }. A tap in a turn the agent has answered
  // since is locked; a later tap of the same group wins; this device's newer taps (not landed yet) win over history.
  function rbPicks(turns, sid) {
    const out = new Map();
    for (const tn of Array.isArray(turns) ? turns : []) {
      const own = tn?.u ? (tn.u.taps || tapsOfText(tn.u.text)) : [];
      for (const t of own) out.set(`${t.message}\n${t.group}`, { button: t.button, label: t.label, at: tn.u.at, locked: !!tn.a });
      for (const st of tn?.steers || []) for (const t of st.taps || tapsOfText(st.text)) out.set(`${t.message}\n${t.group}`, { button: t.button, label: t.label, at: st.at, locked: !!(tn.a && isFinite(tn.a.at) && tn.a.at > st.at) });
    }
    const now = Date.now();
    for (const [k, v] of rbLocal) {
      const [s, msg, group] = k.split('\n'); if (s !== String(sid)) continue;
      const h = out.get(`${msg}\n${group}`), waiting = rbBatch.get(s)?.taps.some(t => t.message === msg && t.group === group);
      // A waiting pick whose group was answered and replied to since (another device sent one): the history wins.
      if (waiting && h?.locked) { const b = rbBatch.get(s); b.taps = b.taps.filter(t => !(t.message === msg && t.group === group)); if (!b.taps.length) rbBatch.delete(s); rbSave(); rbLocal.delete(k); continue; }
      if (!waiting && (now - v.at > RB_LOCAL_MS || h?.button === v.button)) { rbLocal.delete(k); continue; } // landed (or stale): history says it
      out.set(`${msg}\n${group}`, { button: v.button, label: v.label, at: v.at, locked: false, local: true });
    }
    out.sid = String(sid || ''); raPicksOf.set(out.sid, out); // the thread these picks are for (action buttons, issue 1973)
    return out;
  }
  // A group drawn once for several copies (chat-kit `also`, issue 1942): the newest pick on any of its messages.
  function rbPick(g, picks) {
    let p = null;
    for (const msg of [g.msg, ...(Array.isArray(g.also) ? g.also : [])]) { const q = picks?.get(`${msg}\n${g.group}`); if (q && (!p || Number(q.at) > Number(p.at))) p = q; }
    return p;
  }
  /* ---- Action buttons (wizard-ux issue 1973, on top of the reply buttons; on for everyone, switch wizard/reply-actions removed) ----
   * A button that declares "action":{"app","tool","args"} acts on that app directly with no agent turn: the tap posts only
   * which button it was (thread, message, group, button) to the Agent Service (POST /wizard/v1/reply-actions), which reads
   * the action from that message in the thread's own history and calls the app on the thread's agent's grant. Its answer
   * (the pick and one machine line, or the failure with Retry) is saved on the box per thread and read back here
   * (GET ?thread=), so a reload and every other device show it. No outbox, no model: a missing model list can't fail it.
   * Buttons without an action keep the reply buttons behaviour above. */
  const RA_FRESH_MS = 30e3, RA_PATH = '/wizard/v1/reply-actions';
  const raThreads = new Map(); // thread -> { at, read, recs: Map(`${message}\n${group}` -> record) }
  const raBusy = new Map(); // `${thread}\n${message}\n${group}` -> button id being run
  const raDefs = new Map(); // `${thread}\n${message}\n${group}` -> the drawn group, for an in-place repaint
  const raAgent = sid => { try { return String(window.WizLive?.agentOf?.(sid) || ''); } catch (_) { return ''; } };
  const raQuery = sid => { const a = raAgent(sid); return `thread=${encodeURIComponent(sid)}${a ? `&agent=${encodeURIComponent(a)}` : ''}`; };
  const raRec = r => r && typeof r === 'object' && typeof r.group === 'string' && typeof r.button === 'string'
    ? { message: String(r.message || ''), group: r.group, button: r.button, ok: r.ok === true, line: str(r.line, 140), error: str(r.error, 200) || 'The app didn’t do it', at: Number(r.at) || 0 } : null;
  const raOf = sid => { let t = raThreads.get(sid); if (!t) raThreads.set(sid, t = { at: 0, read: null, recs: new Map() }); return t; };
  function raRead(sid, force) {
    const t = raOf(sid);
    if (!sid || t.read || typeof window.fetch !== 'function' || (!force && t.at && Date.now() - t.at < RA_FRESH_MS)) return t.read;
    t.at = Date.now();
    t.read = window.fetch(`${RA_PATH}?${raQuery(sid)}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : null)).then(d => {
        if (!Array.isArray(d?.actions)) return;
        for (const r of d.actions.map(raRec).filter(Boolean)) { const k = `${r.message}\n${r.group}`, was = t.recs.get(k); if (!was || r.at >= was.at) t.recs.set(k, r); }
      }, () => {}).finally(() => { t.read = null; t.at = Date.now(); raPaint(); });
    return t.read;
  }
  // The saved outcome for a group drawn once for several copies (chat-kit `also`): the newest on any of its messages.
  function raOutcome(sid, g) {
    const t = raThreads.get(sid); let r = null;
    for (const msg of [g.msg, ...(Array.isArray(g.also) ? g.also : [])]) { const q = t?.recs.get(`${msg}\n${g.group}`); if (q && (!r || q.at > r.at)) r = q; }
    return r;
  }
  function raGroupHtml(g, picks, sid) {
    const key = `${sid}\n${g.msg}\n${g.group}`; raDefs.set(key, g);
    void raRead(sid, false);
    const r = raOutcome(sid, g), busy = raBusy.get(key) || '', p = rbPick(g, picks);
    // What shows as picked: the action this device is running, else the box's saved success, else a plain (agent) tap.
    const pick = busy || (r?.ok ? r.button : '') || (p && !(r && r.at > Number(p.at)) ? p.button : '');
    const btns = g.buttons.map(b => {
      const on = pick === b.id, run = busy === b.id;
      return `<button type="button" class="ch-rb-btn${on ? ' on' : pick ? ' dim' : ''}${b.act ? ' act' : ''}${b.pri ? ' pri' : ''}" data-rb="${esc(b.id)}"${b.act ? ' data-rb-act' : ''} aria-pressed="${on}"${busy ? ' disabled' : ''}${run ? ' aria-busy="true"' : ''}>${on && !run ? '✓ ' : ''}${esc(b.label)}${run ? '<span class="ch-rb-spin" aria-hidden="true">…</span>' : ''}</button>`;
    }).join('');
    const failed = r && !r.ok && !busy ? g.buttons.find(b => b.id === r.button && b.act) : null;
    const note = busy ? '' : r?.ok && r.line ? `<p class="ch-rb-line" role="status">${esc(r.line)}</p>`
      : failed ? `<p class="ch-rb-err" role="alert"><span>${esc(failed.label)} didn’t go through · ${esc(r.error)}</span><button type="button" class="ch-rb-retry" data-rb="${esc(failed.id)}" data-rb-act data-rb-retry>Retry</button></p>` : '';
    return `<div class="ch-rb ch-rb-acts${pick ? ' picked' : ''}" role="group" aria-label="${esc(g.group)}" data-rb-group="${esc(g.group)}" data-rb-msg="${esc(g.msg)}" data-rb-sid="${esc(sid)}" data-morph-key="rb:${esc(g.msg)}:${esc(g.group)}">`
      + `<span class="ch-rb-ask" aria-hidden="true">${esc(g.group)}</span>${btns}${note}</div>`;
  }
  // Repaint the action rows on screen in place once the box answers (a read, a tap's outcome).
  function raPaint() {
    let nodes = []; try { nodes = [...(document.querySelectorAll?.('.ch-rb.ch-rb-acts[data-rb-sid]') || [])]; } catch (_) {}
    for (const n of nodes) {
      const sid = n.dataset.rbSid, g = raDefs.get(`${sid}\n${n.dataset.rbMsg}\n${n.dataset.rbGroup}`); if (!g) continue;
      // A copy under a folded reply's summary (wizard-os issue 1071) keeps its own morph key; focus comes back to the
      // repainted row itself, never to the other copy of the same group.
      const html = raGroupHtml(g, raPicksOf.get(sid) || null, sid), next = String(n.dataset.morphKey || '').startsWith('rbq:') ? html.replace('data-morph-key="rb:', 'data-morph-key="rbq:') : html;
      if (n.outerHTML !== next) { const f = document.activeElement && n.contains(document.activeElement) ? document.activeElement.dataset?.rb : ''; const par = n.parentNode, at = par ? [...par.children].indexOf(n) : -1; n.outerHTML = next; if (f && at >= 0) try { par.children[at]?.querySelector(`[data-rb="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); } catch (_) {} }
    }
  }
  const raPicksOf = new Map(); // thread -> its latest history picks (rbPicks), for raPaint
  async function raTap(btn, ctx, sid) {
    const box = btn.closest('.ch-rb'), msg = box?.dataset.rbMsg, group = box?.dataset.rbGroup, id = btn.dataset.rb;
    if (!msg || !group || !id) return true;
    const key = `${sid}\n${msg}\n${group}`;
    if (raBusy.has(key)) return true;
    const r = raOutcome(sid, raDefs.get(key) || { msg, group }); if (r?.ok && r.button === id) return true; // already done
    raBusy.set(key, id); ctx.repaint?.(); raPaint();
    let rec = null;
    try {
      // One key per tap: Retry right after a failure is a new attempt, never the write guard's copy of the failed answer.
      const attempt = (() => { try { return crypto.randomUUID(); } catch (_) { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; } })();
      const res = await window.fetch(RA_PATH, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': attempt },
        body: JSON.stringify({ thread: sid, message: msg, group, button: id, ...(raAgent(sid) ? { agent: raAgent(sid) } : {}) }) });
      const d = await res.json().catch(() => null);
      rec = raRec(d?.action) || { message: msg, group, button: id, ok: false, error: str(d?.detail, 200) || (res.status === 404 ? 'This Wizard needs an update for this button' : `Wizard said no (${res.status})`), at: Date.now() };
    } catch (_) { rec = { message: msg, group, button: id, ok: false, error: 'Couldn’t reach Wizard · nothing was done', at: Date.now() }; }
    raBusy.delete(key);
    raOf(sid).recs.set(`${msg}\n${group}`, { ...rec, message: msg, at: Math.max(rec.at || 0, Date.now()) });
    ctx.repaint?.(); raPaint();
    return true;
  }
  // This thread's taps handed to the outbox and being saved (issue 2149). Picks still waiting for the reply's other
  // groups are not on their way (issue 2334): nothing has been sent.
  const rbWaiting = sid => [...(rbSending.get(String(sid || '')) || [])];
  const rbOnWay = (sid, g, button) => rbWaiting(sid).some(t => t.button === button && t.group === g.group && [g.msg, ...(Array.isArray(g.also) ? g.also : [])].includes(t.message));
  // Groups of the tapped reply still open: on screen in the same message, not picked, not waiting, not an action row.
  function rbOthersOpen(box, sid) {
    const scope = box.closest?.('.msg') || box.parentNode, b = rbBatch.get(sid);
    let rows = []; try { rows = scope ? [...scope.querySelectorAll('.ch-rb[data-rb-group]')] : []; } catch (_) {}
    return rows.some(n => {
      const group = n.dataset.rbGroup, msg = n.dataset.rbMsg;
      if (group === box.dataset.rbGroup || n.classList.contains('picked') || n.classList.contains('ch-rb-acts')) return false;
      return !rbLocal.has(rbKey(sid, msg, group)) && !b?.taps.some(t => t.group === group && t.message === msg);
    });
  }
  // The thread's waiting taps as the outbox's own pending copy (core/chats-outbox.js pendingHtml), so the Tapped line is
  // there on the tap frame; taps the outbox already shows (`pend`, this thread's outbox items) are left to it.
  function rbWaitHtml(sid, pend) {
    const taps = rbWaiting(sid); if (!taps.length) return '';
    const shown = new Set((Array.isArray(pend) ? pend : []).flatMap(p => p?.text ? tapsOfText(p.text) : []).map(t => `${t.message}\n${t.group}\n${t.button}`));
    const left = taps.filter(t => !shown.has(`${t.message}\n${t.group}\n${t.button}`));
    return left.length ? `<div class="msg u pending queued ch-taps-pending" data-rb-wait><div class="ch-renamed ch-taps" data-rb-taps>${rbLinesHtml(left)}</div><div class="pmeta"><span class="pst">Sending…</span></div></div>` : '';
  }
  /* Stacked questions as radio lists (humanitylabs-org/wizard-ux#3255, on for everyone, switch removed; the phone
   * shell only): in a reply with several ordinary questions, each one with three or more answers is drawn as an
   * indented single-select list. Same rows, picks and taps as the buttons, another markup. A row with a
   * recommended button, an app action or Set a reminder is not an ordinary question and keeps its buttons. */
  const rbListsOn = () => { try { return document.documentElement.dataset.shell !== 'desktop'; } catch (_) { return false; } };
  const rbOrdinary = g => !!g.buttons?.length && !g.buttons.some(b => b.act || b.pri || RM_LABEL.test(b.label));
  // The groups of one reply drawn as lists; empty on the desktop and in a one-question reply.
  function rbListsOf(groups) {
    const plain = rbListsOn() ? (groups || []).filter(rbOrdinary) : [];
    return new Set(plain.length > 1 ? plain.filter(g => g.buttons.length > 2) : []);
  }
  // Whether the text right above a list already asks its question, so the group's name is not repeated under it: a line
  // with the same words, or a question that holds all of them ("Which room?" for the group "Room").
  function rbAsked(said, group) {
    const words = s => String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], want = words(group);
    const near = (a, b) => a === b || (Math.min(a.length, b.length) > 2 && Math.abs(a.length - b.length) < 3 && (a.startsWith(b) || b.startsWith(a)));
    return !!want.length && String(said || '').split('\n').some(line => {
      const have = words(line.replace(/^\s*\d+[.)]\s+/, ''));
      return have.join(' ') === want.join(' ') || (/[?？]|[:：]\W*$/.test(line) && want.every(w => have.some(h => near(h, w))));
    });
  }
  function rbListHtml(g, picks, said) {
    const p = rbPick(g, picks), locked = !!p?.locked, busy = p && !locked && rbOnWay(picks?.sid || '', g, p.button);
    const stop = Math.max(0, g.buttons.findIndex(b => b.id === p?.button)); // the list's one Tab stop; arrows move inside it
    return `<div class="ch-rb ch-rb-list${p ? ' picked' : ''}${locked ? ' locked' : ''}" role="radiogroup" aria-label="${esc(g.group)}" data-rb-group="${esc(g.group)}" data-rb-msg="${esc(g.msg)}" data-morph-key="rb:${esc(g.msg)}:${esc(g.group)}">`
      + (rbAsked(said, g.group) ? '' : `<span class="ch-rb-ask" aria-hidden="true">${esc(g.group)}</span>`)
      + g.buttons.map((b, i) => { const on = p?.button === b.id; return `<button type="button" class="ch-rb-opt${on ? ' on' : ''}" data-rb="${esc(b.id)}" role="radio" aria-checked="${on}" tabindex="${i === stop ? 0 : -1}"${locked ? ' disabled' : ''}${on && busy ? ' aria-busy="true"' : ''}><i class="ch-rb-dot" aria-hidden="true"></i><span class="ch-rb-lab">${esc(b.label)}</span></button>`; }).join('') + '</div>';
  }
  // Arrow keys, Home and End move the focus inside a list; Space or Enter picks (a pick can send, so moving never does).
  function rbListKey(e) {
    const at = e.target?.closest?.('.ch-rb-list [role="radio"]'); if (!at || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = [...at.closest('.ch-rb-list').querySelectorAll('[role="radio"]')], i = all.indexOf(at), n = all.length;
    const to = { ArrowDown: (i + 1) % n, ArrowRight: (i + 1) % n, ArrowUp: (i + n - 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); e.stopPropagation(); at.tabIndex = -1; all[to].tabIndex = 0; all[to].focus();
  }
  // Capture: the phone shell's own arrow keys (app-boot.js) would leave the chat for another desk or the Inbox.
  try { document.addEventListener('keydown', rbListKey, true); } catch (_) {}
  function rbGroupHtml(g, picks) {
    const sid = picks?.sid || '';
    if (sid && g.buttons.some(b => b.act)) return raGroupHtml(g, picks, sid);
    const p = rbPick(g, picks), locked = !!p?.locked, busy = p && !locked && rbOnWay(sid, g, p.button), rm = rmOf(sid, g);
    return `<div class="ch-rb${p || rm ? ' picked' : ''}${locked ? ' locked' : ''}" role="group" aria-label="${esc(g.group)}" data-rb-group="${esc(g.group)}" data-rb-msg="${esc(g.msg)}" data-morph-key="rb:${esc(g.msg)}:${esc(g.group)}">`
      + `<span class="ch-rb-ask" aria-hidden="true">${esc(g.group)}</span>` // the ask this row answers, on screen (issue 1963)
      + g.buttons.map(b => { const on = p?.button === b.id || rm?.button === b.id; return `<button type="button" class="ch-rb-btn${on ? ' on' : p || rm ? ' dim' : ''}${b.pri ? ' pri' : ''}" data-rb="${esc(b.id)}" aria-pressed="${on}"${locked ? ' disabled' : ''}${on && busy ? ' aria-busy="true"' : ''}>${on ? '✓ ' : ''}${esc(b.label)}</button>`; }).join('')
      + (rm ? `<p class="ch-rb-line ch-rb-remind" role="status">Reminder set · ${esc(rm.label)}</p>` : '') + '</div>';
  }
  // A reply's body with its buttons in place: `btext` (chat-kit buttonsText) is cut at each group's token line, every
  // piece goes through the thread's own markdown (`mdOf`, the same media hook), groups not placed follow the text.
  function rbHtml(btext, groups, mdOf, picks) {
    const tok = KIT()?.RB_TOKEN, placed = new Set(); let h = '', buf = [];
    // Send N of M (issue 2413, switch on) goes right under the reply's last form row, wherever that row sits.
    const some = rbSomeHtml(groups, picks), left = new Set(some ? (groups || []).filter(g => !g.buttons?.some(b => b.act)) : []);
    const lists = rbListsOf(groups);
    const row = (g, said) => { let r = lists.has(g) ? rbListHtml(g, picks, said) : rbGroupHtml(g, picks); if (left.delete(g) && !left.size) r += some; return r; };
    const flush = () => { const s = buf.join('\n').trim(); if (s) h += mdOf(s); buf = []; };
    for (const line of String(btext || '').split('\n')) {
      const m = tok && tok.exec(line.trim()), g = m ? groups[Number(m[1])] : null;
      if (!g || g.placed === false) { if (!m) buf.push(line); continue; }
      const said = buf.join('\n'); flush(); h += row(g, said); placed.add(g);
    }
    flush();
    for (const g of groups) if (!placed.has(g)) h += row(g);
    return h + rbFormNote(groups, picks);
  }
  // Send N of M (issue 2413): drawn while this reply's picks wait for its other groups.
  function rbSomeHtml(groups, picks) {
    const sid = picks?.sid || '', form = (groups || []).filter(g => !g.buttons?.some(b => b.act));
    if (!sid || form.length < 2) return '';
    const waiting = rbBatch.get(sid)?.taps || [], waits = g => waiting.some(t => t.group === g.group && [g.msg, ...(Array.isArray(g.also) ? g.also : [])].includes(t.message));
    if (!form.some(waits)) return '';
    const n = form.filter(g => rbPick(g, picks) || rmOf(sid, g)).length;
    return n && n < form.length ? `<button type="button" class="ch-rb-send" data-rb-send="${esc(form[0].msg)}" data-morph-key="rbs:${esc(form[0].msg)}">Send ${n} of ${form.length}</button>` : '';
  }
  // Under a reply whose picks wait for its other groups (issue 2334): how many are answered, and when they go.
  function rbFormNote(groups, picks) {
    const sid = picks?.sid || '', form = (groups || []).filter(g => !g.buttons?.some(b => b.act));
    if (!sid || form.length < 2) return '';
    const waiting = rbBatch.get(sid)?.taps || [], waits = g => waiting.some(t => t.group === g.group && [g.msg, ...(Array.isArray(g.also) ? g.also : [])].includes(t.message));
    if (!form.some(waits)) return '';
    const n = form.filter(g => rbPick(g, picks) || rmOf(sid, g)).length;
    return n < form.length ? `<p class="ch-rb-wait" role="status" data-morph-key="rbw:${esc(form[0].msg)}">${n} of ${form.length} answered · sends when all are answered, or with your next message</p>` : '';
  }
  // The thread's tap message: one quiet line per tap (core/chats-attach.js turnHtml and the outbox's pending copy).
  const rbLinesHtml = taps => taps.map(t => `<span class="ch-rb-tap">${esc(KIT()?.tapLine ? KIT().tapLine(t) : `Tapped ${t.label} · ${t.group}`)}</span>`).join('');
  function rbMessage(taps) {
    const lines = taps.map(t => (KIT()?.tapLine ? KIT().tapLine(t) : `Tapped ${t.label} · ${t.group}`)).join('\n');
    return `${lines}\n[WIZARD_TAPS_V1]${JSON.stringify({ taps: taps.map(({ thread, message, group, button, label }) => ({ thread, message, group, button, label })) })}[/WIZARD_TAPS_V1]`;
  }
  async function rbFlush(sid, only) {
    let b = rbBatch.get(sid); if (!b) return;
    if (only) { // just these messages' picks (Send N of M, issue 2413); the thread's other waiting picks keep waiting
      const take = b.taps.filter(t => only.includes(t.message)), rest = b.taps.filter(t => !only.includes(t.message));
      if (rest.length) { rbBatch.set(sid, { ...b, taps: rest }); b = { ...b, taps: take }; } else rbBatch.delete(sid);
    } else rbBatch.delete(sid);
    rbSave();
    if (!b.taps.length || typeof b.send !== 'function') return;
    let ok = false;
    rbSending.set(sid, [...(rbSending.get(sid) || []), ...b.taps]);
    try { ok = !!(await b.send(rbMessage(b.taps))); } catch (_) { ok = false; }
    const still = (rbSending.get(sid) || []).filter(t => !b.taps.includes(t));
    if (still.length) rbSending.set(sid, still); else rbSending.delete(sid);
    if (!ok) { // nothing was saved: the buttons show what the agent really has
      for (const t of b.taps) { const k = rbKey(sid, t.message, t.group); if (rbLocal.get(k)?.at === t.at) rbLocal.delete(k); }
      b.toast?.('!', 'Couldn’t send that tap · try again');
    }
    b.repaint?.();
  }
  // A tap on a reply button (core/chats-bind.js). ctx: { sid, agent ('' for main), send(text) -> promise of the outbox item (null = not
  // saved), repaint(), toast }. Returns true when it was a reply button.
  function rbTap(btn, ctx = {}) {
    if (btn?.dataset?.rbSend !== undefined) return rbSendSome(btn, ctx);
    const box = btn?.closest?.('.ch-rb'), id = btn?.dataset?.rb, sid = String(ctx.sid || '');
    if (!box || !id || !sid || sid === '__new__') return false;
    if (btn.disabled || typeof ctx.send !== 'function') { ctx.repaint?.(); return true; }
    // An action button: straight to the app through the box, no owner message and no agent turn (issue 1973).
    if (btn.hasAttribute?.('data-rb-act') && box.classList?.contains('ch-rb-acts')) { void raTap(btn, ctx, sid); return true; }
    if (!box.classList?.contains('ch-rb-acts') && RM_LABEL.test(String(btn.textContent || '').replace(/^✓\s*/, '').trim()) && typeof window.WosBoomerang?.remind === 'function') return rmTap(btn, box, sid, ctx);
    const msg = box.dataset.rbMsg, group = box.dataset.rbGroup, label = String(btn.textContent || '').replace(/^✓\s*/, '').trim();
    if (!msg || !group || !label) return true;
    const k = rbKey(sid, msg, group), cur = rbLocal.get(k);
    if (cur?.button === id || ((btn.getAttribute?.('aria-pressed') === 'true' || btn.getAttribute?.('aria-checked') === 'true') && !cur)) return true; // already the pick
    const at = Date.now(), tap = { thread: sid, message: msg, group, button: id, label, at };
    rbLocal.set(k, { button: id, label, at });
    let b = rbBatch.get(sid);
    if (!b) rbBatch.set(sid, b = { taps: [], t: 0, first: at });
    b.taps = [...b.taps.filter(t => !(t.message === msg && t.group === group)), tap];
    b.send = ctx.send; b.repaint = ctx.repaint; b.toast = ctx.toast;
    // Nothing else in this reply is waiting for an answer: send on this frame (issue 2149). The pick paints first.
    // The rest of this reply was skipped with Send N of M (issue 2413): a later answer goes at once as its own
    // message, only this reply's (another reply's waiting picks in the thread keep waiting).
    if (rbSkipped.includes(rbSkipKey(sid, msg, ctx.agent))) { const sent = rbFlush(sid, [msg]); ctx.repaint?.(); void sent; return true; }
    if (!rbOthersOpen(box, sid)) { const sent = rbFlush(sid); ctx.repaint?.(); void sent; return true; }
    // Another group is still open (issue 2334): the tap only selects. No timer, no Working hold, nothing sent; kept.
    rbSave(); ctx.repaint?.();
    return true;
  }
  // Send N of M (issue 2413): the picks of this reply made so far go as its one message, through the same flush as
  // an all-answered reply; its open groups stay open, and the reply is marked so a later answer there goes at once.
  // The button is a reply button for core/chats-bind.js, so ctx is the same.
  function rbSendSome(btn, ctx) {
    const sid = String(ctx.sid || ''), scope = btn?.closest?.('.msg') || btn?.parentNode;
    if (!sid || sid === '__new__') return false;
    if (btn.disabled || typeof ctx.send !== 'function') { ctx.repaint?.(); return true; }
    let msgs = []; try { msgs = [...new Set([...(scope?.querySelectorAll?.('.ch-rb[data-rb-msg]') || [])].map(n => n.dataset.rbMsg))]; } catch (_) {}
    if (!msgs.length) msgs = [String(btn.dataset.rbSend || '')];
    const b = rbBatch.get(sid); if (!b?.taps.some(t => msgs.includes(t.message))) { ctx.repaint?.(); return true; }
    rbSkip(msgs.map(m => rbSkipKey(sid, m, ctx.agent)));
    b.send = ctx.send; b.repaint = ctx.repaint; b.toast = ctx.toast;
    const sent = rbFlush(sid, msgs); ctx.repaint?.(); void sent;
    return true;
  }
  // A typed send in thread `sid` (core/chats-send.js) takes its waiting picks along, above the words, in the same
  // message (issue 2334). Returns null when none wait, else { text, settle(saved) }: settle(false) (the send was not
  // saved) puts the picks back as waiting.
  function rbTake(sid) {
    sid = String(sid || ''); const b = rbBatch.get(sid); if (!b?.taps.length) return null;
    rbBatch.delete(sid); rbSave();
    rbSending.set(sid, [...(rbSending.get(sid) || []), ...b.taps]);
    let open = true;
    return { text: rbMessage(b.taps), taps: b.taps.slice(), settle(saved) {
      if (!open) return; open = false;
      const still = (rbSending.get(sid) || []).filter(t => !b.taps.includes(t));
      if (still.length) rbSending.set(sid, still); else rbSending.delete(sid);
      if (saved) return;
      const now = rbBatch.get(sid), keep = now ? now.taps : [];
      rbBatch.set(sid, { ...b, ...(now || {}), taps: [...b.taps.filter(t => !keep.some(x => x.message === t.message && x.group === t.group)), ...keep] }); rbSave();
    } };
  }
  // Stop on the thread (live.js cancelSend) while taps wait in the batch: they never go, and the buttons show what the
  // agent really has. Taps already handed to the outbox are withdrawn there. Returns true when taps were dropped.
  function rbCancel(sid) {
    sid = String(sid || ''); const b = rbBatch.get(sid); if (!b) return false;
    rbBatch.delete(sid); rbSave();
    for (const t of b.taps) { const k = rbKey(sid, t.message, t.group); if (rbLocal.get(k)?.at === t.at) rbLocal.delete(k); }
    try { b.repaint?.(); } catch (_) {}
    return b.taps.length > 0;
  }
  // Leaving the page sends nothing (issue 2334): waiting picks stay picked on this device until the reply is answered.
  window.WosActionCards = Object.freeze({ SCHEMA, html, paint, tap, keys: keysOf, normalize: norm, _cards: cards,
    replyHtml: rbHtml, replyPicks: rbPicks, replyTap: rbTap, replyFlush: rbFlush, replyMessage: rbMessage, tapLinesHtml: rbLinesHtml, replyWaitHtml: rbWaitHtml, replyCancel: rbCancel, replyTake: rbTake,
    actionsRead: raRead, _actions: raThreads });
})();
