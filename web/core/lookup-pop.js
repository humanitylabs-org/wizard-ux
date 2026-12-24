/* WizardOS · AI Look up popover (ported from the reading app's Look up → "AI explanation").
 *
 * Select words in a chat message, tap Look up in the selection menu (core/sel-menu.js): a compact opaque popover opens
 * under the words (above them when there is no room) and a fast model streams a 1-3 sentence plain explanation of the
 * words as used in that message. Anything from one word to about a paragraph (MAX_CHARS / MAX_WORDS, the server's own
 * limits, issue 2991) is explained whole; a longer selection is cut to its first paragraph-sized part (the rest of it
 * becomes context) and the small line says so. Only the selected words and ≤800 characters of the same message either side go to
 * POST /wizard/v1/lookup/stream (wizard-agent-service docs/lookup.md); never the thread. Private threads never reach it.
 * The box itself reads the thread and may search the Search app for the name (wizard-agent-service issue 988, on for
 * everyone); an answer that used a search carries `source` {url, title, host}, shown as one link.
 * With the owner switch wizard/lookup-own-context on (wizard-agent-service issue 996) the box also reads the thread's
 * agent's notes and its recent chats; `source.kind` then says which one the answer leaned on: a note (tap opens it in
 * Notes), an earlier thread (tap opens it here) or the web (its host, as before).
 *
 *   WosLookup.open({ text, before, after, frame, agent, session, range })  → paints "Explaining…" NOW, then streams
 *   WosLookup.close(opts)   → aborts the fetch, hides it            WosLookup.back() → 'lookup' when Back closed it
 *   WosLookup.isOpen        → bool (selection menu stays out of its way)   WosLookup.contextOf(range) → {before, after}
 *   WosLookup.state         → QA probe { open, status, text, term, model }
 *
 * Rules kept from that port: a newer lookup, Back, an outside tap or close aborts the request and a superseded answer can
 * never paint; deltas are provisional ("…" trails them; a `reset` event drops them when that subscription really failed,
 * and the answer then carries a one-line `note` saying who took over, wizard-agent-service issue 1027) and only the done
 * text is shown as final (trimmed when it runs over the limits), from whichever fast model the server picked (wizard-agent-service issue 885); the answer is selectable
 * and copyable; an error shows the server's plain reason (what is missing) and a compact Retry. No answer is stored.
 */
(() => {
  'use strict';
  const URL_ = '/wizard/v1/lookup/stream';
  const MODEL = 'claude-haiku-4-5'; // the usual fast model: its name is not repeated under the answer
  const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
  const SIDE = 800, MAX_CHARS = 1200, MAX_WORDS = 200, DEADLINE = 45000, CACHE_MAX = 60;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = () => window.__wos || window.__wux;
  let el = null, serial = 0, ctl = null, req = null, status = 'closed', term = '', shown = '', model = '', source = null, note = '', range = null, box = null, raf = 0, cut = false;
  const cache = new Map();
  const sel = () => { try { return window.getSelection(); } catch (e) { return null; } };
  const inside = n => !!(el && n && el.contains(n.nodeType === 1 ? n : n.parentNode));
  // A native selection inside the popover (the reader is copying) belongs to the reader: nothing may dismiss it.
  const selectionInside = () => { const s = sel(); return !!(s && !s.isCollapsed && s.rangeCount && inside(s.getRangeAt(0).commonAncestorContainer)); };

  /* ---- context: the selected words in their message, nothing wider ---- */
  const ROOT = '.msg .bub, .msg .an-body, .msg .rc-body, .note-line, .appr pre, .cx-text, .wk-steps li, .wk-plan li, .msg, p, li';
  const flat = s => String(s).replace(/\s+/g, ' ');
  function contextOf(r) {
    const a = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const rootEl = a && a.closest(ROOT); if (!rootEl) return { before: '', after: '' };
    const b = document.createRange(), f = document.createRange();
    try {
      b.selectNodeContents(rootEl); b.setEnd(r.startContainer, r.startOffset);
      f.selectNodeContents(rootEl); if (rootEl.contains(r.endContainer)) f.setStart(r.endContainer, r.endOffset); else f.collapse(false);
    } catch (e) { return { before: '', after: '' }; }
    return { before: flat(b.toString()).slice(-SIDE), after: flat(f.toString()).slice(0, SIDE) };
  }
  // The port trims quotes and punctuation round the term; what is trimmed goes back to the context so the passage reads whole.
  function normalise(rawText, before, after) {
    const m = /^([\s"'“‘(\[]*)([\s\S]*?)([\s"'”’)\],.;:!?]*)$/.exec(flat(rawText));
    const text = (m ? m[2] : flat(rawText)).trim();
    return { text, before: (before + (m ? m[1] : '')).slice(-SIDE), after: ((m ? m[3] : '') + after).slice(0, SIDE) };
  }
  const sameRange = r => !range || (r.startContainer === range.startContainer && r.startOffset === range.startOffset && r.endContainer === range.endContainer && r.endOffset === range.endOffset);
  /* A selection past the limits keeps its first MAX_CHARS / MAX_WORDS, ending on a sentence when one ends in the last
   * part of it, else on a word; what is cut off leads the after-context (still at most SIDE characters). */
  function fit(n) {
    const head = headOf(n.text, MAX_CHARS, MAX_WORDS);
    if (head === n.text) return { ...n, cut: false };
    return { text: head, before: n.before, after: (n.text.slice(head.length) + n.after).slice(0, SIDE), cut: true };
  }
  function headOf(text, maxChars, maxWords) {
    const words = text.split(/\s+/);
    if (text.length <= maxChars && words.length <= maxWords) return text;
    let head = words.slice(0, maxWords).join(' ').slice(0, maxChars + 1);
    const space = head.lastIndexOf(' ');
    if (head.length > maxChars) head = space > 0 ? head.slice(0, space) : head.slice(0, maxChars);
    const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    if (!/[.!?]$/.test(head) && stop > head.length * 0.6) head = head.slice(0, stop + 1);
    return head.trim();
  }

  /* ---- popover ---- */
  function mount() {
    if (el) return el;
    el = document.createElement('div'); el.className = 'wos-lookup'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'AI explanation'); el.hidden = true;
    // The selection under it must survive a tap on it (a press never moves focus), but its own words stay selectable.
    for (const t of ['pointerdown', 'mousedown']) el.addEventListener(t, e => { e.stopPropagation(); if (e.target.closest('[data-lk-retry]') && e.cancelable) e.preventDefault(); });
    el.addEventListener('click', e => {
      if (e.target.closest('[data-lk-retry]')) { e.preventDefault(); e.stopPropagation(); retry(); return; }
      // A note or an earlier thread opens inside Wizard (core/deeplink.js), never as a reload (issue 996).
      const own = e.target.closest('a[data-lk-own]');
      // The chat the words were selected in is the source, so Back from Notes or the thread returns to it.
      if (!own) return;
      let from = null; try { const n = range && range.startContainer; from = n ? (n.nodeType === 1 ? n : n.parentNode) : null; } catch (err) { from = null; }
      if (window.WizCore?.deeplink?.route?.(own.getAttribute('href'), from && from.isConnected ? from : own)) { e.preventDefault(); close(); }
    });
    document.body.appendChild(el);
    return el;
  }
  function paint(body, kind) {
    const p = mount(); status = kind; shown = body;
    p.dataset.state = kind;
    const src = kind === 'done' && source ? ` · ${sourceHtml(source)}` : '';
    p.innerHTML = `<div class="lk-term" lang="">${esc(term)}</div><p class="lk-body">${esc(body)}${kind === 'error' && req ? ` <button type="button" class="lk-retry" data-lk-retry>Retry</button>` : ''}</p>${kind === 'done' && note ? `<p class="lk-note">${esc(note)}</p>` : ''}<small>AI explanation${cut ? ' · first part only' : ''}${model && model !== MODEL ? ' · ' + esc(model) : ''}${src}</small>`;
    p.hidden = false; place();
  }
  function rectOf() {
    if (range) { try { if (range.commonAncestorContainer.isConnected) { const rs = [...range.getClientRects()].filter(r => r.width || r.height); if (rs.length) { box = rs.reduce((a, b) => ({ top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) })); } } } catch (e) {} }
    return box;
  }
  function place() {
    if (!el || el.hidden) return;
    const q = rectOf() || { top: 80, bottom: 100, left: 12, right: 40 };
    const W = window.innerWidth, H = window.innerHeight, w = Math.min(340, W - 24);
    el.style.width = w + 'px';
    const h = el.offsetHeight, cx = (q.left + q.right) / 2;
    let top = q.bottom + 10; if (top + h > H - 12) top = q.top - 10 - h;
    top = Math.max(12 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0), Math.min(top, H - 12 - h));
    el.style.left = Math.round(Math.min(W - 12 - w, Math.max(12, cx - w / 2))) + 'px'; el.style.top = Math.round(top) + 'px';
  }

  /* ---- request ---- */
  async function stream(payload, onDelta, signal, onReset = () => {}) {
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(payload), signal });
    if (!res.ok) { let d = {}; try { d = await res.json(); } catch (e) {} throw Object.assign(new Error(d.detail || d.error || 'Unable to connect'), { status: res.status, detail: d.detail }); }
    const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '', bytes = 0;
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      bytes += value.length; if (bytes > 65536) throw new Error('Oversized explanation');
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const ln = buf.slice(0, i); buf = buf.slice(i + 1); if (!ln.trim()) continue;
        const ev = JSON.parse(ln);
        if (ev.type === 'delta' && typeof ev.text === 'string') onDelta(ev.text);
        else if (ev.type === 'reset') onReset();
        else if (ev.type === 'done') return ev;
        else if (ev.type === 'error') throw Object.assign(new Error(ev.error || 'Unavailable'), { status: ev.status, detail: ev.error });
        else throw new Error('Invalid explanation stream');
      }
    }
    throw new Error('Incomplete explanation');
  }
  // The one source link of an answer that used a web search (issue 988): an http(s) URL and its host, else none.
  const sourceOf = r => {
    const v = r && r.source; if (v && (v.kind === 'note' || v.kind === 'thread')) return ownSourceOf(v);
    if (!v || typeof v.url !== 'string' || v.url.length > 500) return null;
    let u; try { u = new URL(v.url); } catch (e) { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return { url: u.href, host: String(v.host || u.hostname).replace(/^www\./, '').slice(0, 80), title: String(v.title || '').slice(0, 120) };
  };
  // One line when another subscription took over an answer that broke part-way (wizard-agent-service issue 1027).
  const noteOf = r => (typeof r.note === 'string' ? flat(r.note).trim().slice(0, 160) : '');
  // A source from the agent's own notes or chats (issue 996): a note {agent, path, title} or an earlier thread
  // {session, title, date}, each checked like a deep link; anything else is a web source or none.
  const AGENT_ID = /^[a-z][a-z0-9-]{0,30}$/, SESSION = /^(?!\.{1,2}$)[A-Za-z0-9._:-]{1,180}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
  const ownSourceOf = v => {
    if (v.kind === 'note' && AGENT_ID.test(v.agent || '') && typeof v.path === 'string' && v.path.length <= 500 && /\.(md|txt)$/i.test(v.path) && !/(^|\/)\.\.?(\/|$)/.test(v.path)) {
      return { kind: 'note', agent: v.agent, path: v.path, title: String(v.title || v.path.split('/').pop()).slice(0, 120) };
    }
    if (v.kind === 'thread' && SESSION.test(v.session || '')) return { kind: 'thread', session: v.session, title: String(v.title || 'Earlier chat').slice(0, 120), date: DAY.test(v.date || '') ? v.date : '' };
    return null;
  };
  const sourceHtml = s => {
    const here = (typeof location !== 'undefined' && location.pathname || '/').replace(/[^/]*$/, '');
    if (s.kind === 'note') {
      const page = `?source=${encodeURIComponent(s.agent)}&note=${encodeURIComponent(s.path)}`;
      return `<a class="lk-src" data-lk-own="note" href="${esc(`${here}?open=wizard-notes&page=${encodeURIComponent(page)}`)}" title="Open this note">${esc(s.title)}</a>`;
    }
    if (s.kind === 'thread') return `<a class="lk-src" data-lk-own="thread" href="${esc(`${here}?session=${encodeURIComponent(s.session)}`)}" title="Open this chat">${esc(s.title)}${s.date ? ` · ${esc(s.date)}` : ''}</a>`;
    return `<a class="lk-src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.title)}">${esc(s.host)}</a>`;
  };
  // The own-context switch changes what the box answers, so a cached answer from before the flip is not reused.
  const ownOn = () => { try { return ` ${document.documentElement.dataset.tweaks || ''} `.includes(' wizard/lookup-own-context '); } catch (e) { return false; } };
  // The answer to show, or '' for none. One that runs over the limits is trimmed, never thrown away (wizard-agent-service issue 1027).
  const finalText = r => r && typeof r.model === 'string' && MODEL_ID.test(r.model) && typeof r.text === 'string' ? headOf(r.text.trim(), 700, 70) : '';

  function abort() { serial++; if (ctl) { ctl.abort(); ctl = null; } if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  async function run() {
    const q = req; if (!q) return;
    abort(); const mine = serial;
    const current = () => mine === serial && status !== 'closed';
    const key = JSON.stringify([q, ownOn()]), hit = cache.get(key);
    if (hit) { model = hit.model; source = hit.source; note = ''; paint(hit.text, 'done'); return; }
    model = ''; source = null; note = ''; paint('Explaining…', 'loading');
    const c = new AbortController(), timer = setTimeout(() => c.abort(), DEADLINE); ctl = c;
    let partial = '';
    const draw = () => { raf = 0; if (current() && partial.trim()) paint(partial.trim() + ' …', 'streaming'); };
    try {
      const done = await stream(q, piece => { if (!current()) return; partial += piece; if (!raf) raf = requestAnimationFrame(draw); }, c.signal,
        () => { if (!current()) return; partial = ''; if (raf) { cancelAnimationFrame(raf); raf = 0; } paint('Explaining…', 'loading'); });
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      const text = finalText(done);
      if (!text) throw new Error('Invalid explanation');
      cache.set(key, { text, model: done.model, source: sourceOf(done) }); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      if (current()) { model = done.model; source = sourceOf(done); note = noteOf(done); paint(text, 'done'); }
    } catch (err) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      // The server says what is missing ("Look up needs a connected Claude or ChatGPT subscription…"); a plain network
      // failure or a bad answer keeps the short generic line.
      const said = typeof err.detail === 'string' ? err.detail.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
      if (current()) paint(err.status === 400 ? 'Select a word or short phrase to explain.' : said || 'AI explanation unavailable.', 'error');
    } finally { clearTimeout(timer); if (ctl === c) ctl = null; }
  }
  function retry() { if (status === 'error' && req) { void run(); } }

  /* An app's own Look up (WizardApp.lookup.explain through core/app-services.js): the same system route, one validated
   * answer and no popover. Only the words and their passage cross; an app never names an agent or a thread. Resolves
   * {text, model} or {unavailable:true, reason} (the server's plain reason: what is missing); bad input rejects. */
  async function explain(o, signal) {
    const n = fit(normalise(String(o?.text ?? ''), typeof o?.before === 'string' ? flat(o.before).slice(-SIDE) : '', typeof o?.after === 'string' ? flat(o.after).slice(0, SIDE) : ''));
    if (!n.text) throw Object.assign(new Error('Select a word or short phrase to explain.'), { status: 400 });
    const c = new AbortController(), timer = setTimeout(() => c.abort(), DEADLINE), stop = () => c.abort();
    signal?.addEventListener?.('abort', stop, { once: true });
    try {
      const done = await stream({ text: n.text, before: n.before, after: n.after }, () => {}, c.signal);
      const text = finalText(done);
      if (!text) return { unavailable: true, reason: 'AI explanation unavailable. Tap Ask AI again to retry.' };
      return { text, model: done.model };
    } catch (err) {
      if (err.status === 400) throw Object.assign(new Error('Select a word or short phrase to explain.'), { status: 400 });
      const said = typeof err.detail === 'string' ? err.detail.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
      return { unavailable: true, reason: said || 'AI explanation unavailable. Tap Ask AI again to retry.' };
    } finally { clearTimeout(timer); signal?.removeEventListener?.('abort', stop); }
  }

  function open(o) {
    const text = String(o?.text || '').trim(); if (!text) return false;
    abort(); // a newer lookup supersedes the last one
    range = o.range || null; box = null; if (range) { try { range = range.cloneRange(); } catch (e) { range = null; } }
    term = text; model = ''; source = null; note = '';
    const n = fit(normalise(text, o.before || '', o.after || '')); cut = n.cut;
    req = { text: n.text, before: n.before, after: n.after, ...(o.frame ? { frame: String(o.frame).slice(0, 80) } : {}), ...(o.agent ? { agent: o.agent } : {}), ...(o.session ? { session: o.session } : {}) };
    if (!n.text) { req = null; paint('Select a word or short phrase to explain.', 'error'); return true; }
    paint('Explaining…', 'loading'); // same frame as the tap, before any request
    status = 'loading';
    void run();
    return true;
  }
  function close(opts) {
    if (status === 'closed' && (!el || el.hidden)) return false;
    abort(); status = 'closed'; req = null; range = null; box = null; cut = false;
    if (el) { if (selectionInside()) { try { sel().removeAllRanges(); } catch (e) {} } el.hidden = true; el.innerHTML = ''; }
    // Back leaves the words selected, so their menu comes back (one layer at a time); an outside tap ends the selection itself.
    if (opts?.menu) { const s = sel(); if (s && !s.isCollapsed) window.WosSelMenu?.show?.(); }
    return true;
  }
  const back = () => close({ menu: true }) ? 'lookup' : '';

  function bind() {
    if (bind.done) return; bind.done = true;
    // Tap outside closes it (a press inside, including text selection handles, never does).
    document.addEventListener('pointerdown', e => { if (status === 'closed' || !el || el.hidden) return; if (el.contains(e.target) || selectionInside()) return; close(); }, true);
    // A newer selection (or none) closes it; the words being copied out of the popover itself do not.
    let held = false; // the reader had words of the popover selected (copying): letting go of them is not "outside"
    document.addEventListener('selectionchange', () => {
      if (status === 'closed') { held = false; return; }
      if (selectionInside()) { held = true; return; }
      const s = sel(), t = s && !s.isCollapsed ? String(s).replace(/\s+/g, ' ').trim() : '';
      if (!t && held) { held = false; return; }
      held = false;
      // Still the same words only when it is the very same place in the page (same text elsewhere is a newer selection).
      if (!t || t !== flat(term).trim() || !sameRange(s.getRangeAt(0))) close();
    });
    document.addEventListener('scroll', () => { if (status !== 'closed') place(); }, true);
    window.addEventListener('resize', () => { if (status !== 'closed') place(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  window.WosLookup = { open, close, back, retry, explain, contextOf, normalise, MODEL, clearCache: () => cache.clear(), holds: n => inside(n),
    get isOpen() { return status !== 'closed' && !!el && !el.hidden; },
    get state() { return { open: status !== 'closed' && !!el && !el.hidden, status, term, text: shown, model, source: source ? { ...source } : null, note, cut, request: req ? { ...req } : null, selectable: !!el && getComputedStyle(el).userSelect !== 'none' }; } };
})();
