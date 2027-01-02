/* Wizard UX core: Attention triage, the shell half (wizard-ux issue 2195; switch wizard/attention-triage, off by default
 * and independent of wizard/smart-inbox; the box half is wizard-agent-service issue 771). James, 30 Nov 2026: "Just
 * opening my phone and having the 3 most important things that need me, continuously triaged."
 *
 * The box ranks everything that waits on the owner (GET /wizard/v1/attention: { top, waiting, count, next_batch_at },
 * each { thread, rank, tier, why }), keeps the quiet feed (GET /wizard/v1/attention/feed: { feed: [{ thread, line, link,
 * at }] }), and paces the pings. This module reads both while the switch is on and Chats paints (on every change of
 * the threads the Inbox shows, when the app comes back to the front and every minute while it is in front), so the
 * Inbox (core/chats-inboxrows.js) can draw its rows as one ranked list: the top 3, one "N more waiting" row that opens
 * the rest, and the quiet feed. It also tells the box which chat is open in front and when the owner last typed or
 * talked (POST /wizard/v1/attention/presence), which the box needs for "the chat you're in now" and the break line.
 *
 * Off, or a box without these routes (404), or a read that failed: nothing is read or sent, plan() is null and every
 * list draws exactly as before. */
window.WizCore = window.WizCore || {};
window.WizCore.attentionTriage = (() => {
  const ID = 'wizard/attention-triage', PATH = '/wizard/v1/attention', TOP = 3;
  const READ_MS = 60e3, GAP_MS = 1500, GONE_MS = 15e3, FRONT_MS = 4 * 60e3, TYPED_MS = 60e3, TICK_MS = 30e3;
  const on = () => { try { return (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(ID); } catch (_) { return false; } };
  const visible = () => { try { return document.visibilityState !== 'hidden'; } catch (_) { return true; } };
  // The last good read: { ranked: [{ thread, rank, tier, why, title }], feed: [{ thread, line, title, at }] } or null.
  const S = { data: null, at: 0, busy: null, again: false, goneAt: 0, sig: '', liveSig: '', gapT: 0, lastRead: 0 };
  /* The last list on this device, so opening the app draws the top 3 at once instead of today's whole pile first
   * (read again right away). Dropped when the switch is off. */
  const KEEP = 'wos.attention-triage.v1';
  try { const k = JSON.parse(localStorage.getItem(KEEP) || 'null'); if (k && Array.isArray(k.ranked) && Array.isArray(k.feed)) S.data = { ranked: k.ranked, feed: k.feed }; } catch (_) {}
  const keep = d => { try { if (d) localStorage.setItem(KEEP, JSON.stringify(d)); else localStorage.removeItem(KEEP); } catch (_) {} };
  const get = path => window.fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const str = v => (typeof v === 'string' ? v : '');
  function clean(list, feed) {
    const items = [...(Array.isArray(list?.top) ? list.top : []), ...(Array.isArray(list?.waiting) ? list.waiting : [])]
      .filter(i => i && typeof i.thread === 'string' && i.thread)
      .map(i => ({ thread: i.thread, rank: Number(i.rank) || 0, tier: Number(i.tier) || 0, why: str(i.why), title: str(i.title) }));
    const lines = (Array.isArray(feed?.feed) ? feed.feed : []).filter(f => f && typeof f.thread === 'string' && f.thread)
      .map(f => ({ thread: f.thread, line: str(f.line) || str(f.title), title: str(f.title), at: str(f.at) }));
    return { ranked: items, feed: lines };
  }
  /* The Inbox is on screen now: the app is in front, a drawn Inbox list is visible and no chat is open over it. Only
   * then does a read say ?seen=1 (the owner has looked, which opens the box's last batch ping); a refresh while he
   * reads a chat, Settings or another app never does. */
  function inboxShown() {
    if (!visible()) return false;
    try {
      if (frontNow()) return false;
      for (const el of document.querySelectorAll?.('.ch-list .ch-ib') || []) if (el.getClientRects().length && el.getBoundingClientRect().width > 0) return true;
    } catch (_) {}
    return false;
  }
  const tell = () => { try { window.WizLive?.emit?.(); } catch (_) {} };
  /* One read of the list and the feed. `seen`: the Inbox is on screen now, which opens the box's last batch ping (it
   * never stacks a second one on an unopened ping). A read already out answers for this one; one more runs after it. */
  function read(seen = false) {
    if (!on() || typeof window.fetch !== 'function') return null;
    if (S.busy) { S.again = true; return S.busy; }
    if (S.goneAt && Date.now() - S.goneAt < GONE_MS) return null;
    S.lastRead = Date.now();
    S.busy = Promise.all([get(PATH + (seen && inboxShown() ? '?seen=1' : '')), get(PATH + '/feed')]).then(async ([l, f]) => {
      if (l.status === 404 || f.status === 404) { S.goneAt = Date.now(); return null; } // switch not on at the box yet, or an older box
      if (!l.ok || !f.ok) return S.data ? undefined : null; // keep the last good list through a blip
      S.goneAt = 0;
      return clean(await l.json(), await f.json());
    }).then(d => {
      if (d === undefined) return;
      S.data = d; S.at = Date.now(); keep(d);
      const sig = d ? JSON.stringify([d.ranked.map(i => [i.thread, i.why]), d.feed.map(i => [i.thread, i.line])]) : '';
      if (sig !== S.sig) { S.sig = sig; tell(); }
    }, () => {}).finally(() => { S.busy = null; if (S.again) { S.again = false; soon(); } });
    return S.busy;
  }
  // Soon, at most one read per GAP_MS: a burst of changes (a reply landing, an archive) is one read.
  function soon() {
    if (S.gapT || !on()) return;
    const wait = Math.max(0, GAP_MS - (Date.now() - S.lastRead));
    S.gapT = setTimeout(() => { S.gapT = 0; void read(true); }, wait);
  }
  // The data to draw with, read again when it is older than a minute.
  function data() {
    if (!on()) { if (S.data) { S.data = null; S.sig = ''; keep(null); } return null; }
    if (!S.busy && Date.now() - S.at > READ_MS) soon();
    return S.data;
  }
  /* The Inbox as one ranked list (pure but for data()). `items` are the rows Inbox draws today, in today's order
   * ({ id, s } for a thread, else a background task or an alert); `alive(id)` -> the thread's row when it can be drawn
   * in Inbox now (not archived, snoozed, hidden or running), else null. Returns null (draw as today), or
   * { list, feed }: the box's ranked threads first in rank order (each with `att`: { rank, tier, why }), then every other
   * row Inbox has today in today's order, so nothing drops; a thread the box put in the quiet feed is in the feed and
   * not in the list, so every result is in exactly one place. */
  function arrange(items, d, alive) {
    if (!d) return null;
    const byId = new Map((items || []).filter(x => x && x.s && !x.r && !x.n).map(x => [x.s.id, x]));
    const list = [], used = new Set();
    for (const r of d.ranked) {
      if (used.has(r.thread)) continue;
      let x = byId.get(r.thread);
      if (!x) { const s = alive(r.thread); if (!s) continue; x = { id: s.id, s, pin: 0, at: 0, needs: false }; }
      else if (!alive(r.thread)) continue;
      used.add(r.thread); list.push({ ...x, att: { tier: r.tier, why: r.why } });
    }
    const feedIds = new Set(d.feed.map(f => f.thread));
    for (const x of items || []) {
      const sid = x?.s && !x.r && !x.n ? x.s.id : '';
      if (sid && (used.has(sid) || (feedIds.has(sid) && !window.WizCore.backgroundLists?.holds?.(x.s)))) continue; // (put in Inbox by him, or its background task asks: issue 3383)
      list.push(x);
    }
    const listed = new Set(list.map(x => (x.s && !x.r && !x.n ? x.s.id : '')));
    // A feed line whose thread was archived or hidden here since the read leaves at once.
    const feed = d.feed.filter(f => !listed.has(f.thread) && !gone(f.thread));
    return { list, feed };
  }
  function gone(id) { try { const s = window.WizLive?.session?.(id); return !!(s && (s.archived || s.hidden)); } catch (_) { return false; } }
  /* The plan for a list window: only the main agent's Inbox (the box ranks the main agent's threads; a routed agent's
   * list stays as today). */
  function plan(items, { agent = '', alive = () => null, peek = false } = {}) {
    if (agent && agent !== 'hermes') return null;
    return arrange(items, peek ? (on() ? S.data : null) : data(), alive);
  }
  // The threads the ranked list holds now (core/chats-ready.js inboxIds: Sent leaves them out) and the feed's threads.
  function listedIds() { const d = on() ? S.data : null; return d ? d.ranked.map(i => i.thread) : []; }
  function feedIds() { const d = on() ? S.data : null; return d ? d.feed.map(i => i.thread) : []; }
  const active = () => on() && !!S.data;

  /* ---------- presence: the chat open in front, typing and talking ---------- */
  const P = { sid: null, at: 0, typed: 0, spoke: 0, sentTyped: 0, sentSpoke: 0, busy: false, shown: new Map() };
  // core/chats-threadpaint.js renderThread calls this with the thread it drew and its window element.
  function shown(sid, el) {
    if (!on() || !el) return;
    P.shown.set(el, String(sid || ''));
    if (P.shown.size > 20) P.shown.delete(P.shown.keys().next().value);
    if (frontNow() !== P.sid) queuePresence();
  }
  // The thread open in front: a drawn thread view that is on screen while the app is in front; '' when none.
  function frontNow() {
    if (!visible()) return '';
    for (const [el, sid] of P.shown) {
      try {
        if (!el.isConnected) { P.shown.delete(el); continue; }
        const t = el.querySelector?.('.ch-thread');
        if (sid && sid !== '__new__' && t && t.getClientRects().length && t.getBoundingClientRect().width > 0) return sid;
      } catch (_) {}
    }
    return '';
  }
  let presT = 0;
  function queuePresence() { if (presT || !on()) return; presT = setTimeout(() => { presT = 0; void presence(); }, 250); }
  async function presence(force = false) {
    if (!on() || P.busy || typeof window.fetch !== 'function') return;
    if (S.goneAt && Date.now() - S.goneAt < GONE_MS) return;
    const sid = frontNow(), now = Date.now();
    const typed = P.typed > P.sentTyped ? P.typed : 0, spoke = P.spoke > P.sentSpoke ? P.spoke : 0;
    const changed = sid !== P.sid, stale = !!sid && now - P.at >= FRONT_MS;
    if (!force && !changed && !stale && !typed && !spoke) return;
    const body = { thread: sid || null };
    if (typed) body.typed_at = new Date(typed).toISOString();
    if (spoke) body.spoke_at = new Date(spoke).toISOString();
    P.busy = true;
    try {
      const r = await window.fetch(PATH + '/presence', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 404) S.goneAt = Date.now();
      else if (r.ok) { P.sid = sid; P.at = now; if (typed) P.sentTyped = typed; if (spoke) P.sentSpoke = spoke; if (changed && sid) soon(); }
    } catch (_) {} finally { P.busy = false; }
  }
  // Typing in a chat's composer, at most one presence per minute for it (the box counts typed moments per quarter hour).
  function typedNow() { if (!on()) return; P.typed = Date.now(); if (P.typed - P.sentTyped >= TYPED_MS) queuePresence(); }
  function spokeNow() { if (!on()) return; P.spoke = Date.now(); if (P.spoke - P.sentSpoke >= TYPED_MS) queuePresence(); }

  /* ---------- wiring (guarded: tests load this file in a bare vm) ---------- */
  try {
    document.addEventListener('input', e => { try { if (e.target?.closest?.('.ch-compose, [data-chform], .ch-chan-box')) typedNow(); } catch (_) {} }, true);
    // The orb or the composer's mic started or sent a voice message (core/bridge.js answers wizard:orb-state).
    window.addEventListener('wizard:orb-state', e => { if (['voice', 'sent'].includes(e?.detail?.state)) spokeNow(); });
    window.addEventListener('wizard:dictation', () => spokeNow());
    document.addEventListener('visibilitychange', () => { if (!on()) return; if (visible()) { void read(true); queuePresence(); } else void presence(); });
    // The switch flipped: read at once (on) or drop what was read (off); either way the lists repaint.
    window.addEventListener('wos:experience', () => { if (on()) { S.goneAt = 0; void read(true); } else if (S.data) { S.data = null; S.sig = ''; keep(null); tell(); } });
    setInterval(() => { if (!on() || !visible()) return; if (Date.now() - S.at >= READ_MS) void read(true); void presence(); }, TICK_MS);
  } catch (_) {}
  /* Re-rank on every change of what Inbox could show: a reply landing, a run finishing, an archive or snooze anywhere.
   * The list's own repaints (WizLive.emit with nothing changed) don't count, so this never loops. */
  function liveSig(L) {
    let out = '';
    for (const s of L?.sessions || []) out += `${s.id}:${s.lastAssistantAt || s.previewAt || ''}:${s.status || ''}:${s.archived ? 1 : 0}:${s.deferred ? 1 : 0}:${s.attention?.state || ''}|`;
    return out;
  }
  let hooked = false;
  function hook() {
    if (hooked) return; const L = window.WizLive; if (!L?.onChange) return;
    hooked = true;
    L.onChange(() => { if (!on()) return; const sig = liveSig(L); if (sig === S.liveSig) return; const first = !S.liveSig; S.liveSig = sig; if (!first || !S.data) soon(); });
  }
  try { hook(); if (!hooked) window.addEventListener('wizard:ready', hook); setTimeout(hook, 2000); } catch (_) {}
  return { ID, TOP, on, active, read, soon, data, arrange, plan, listedIds, feedIds, shown, presence, typedNow, spokeNow, frontNow, hook };
})();
