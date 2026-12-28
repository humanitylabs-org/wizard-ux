/* Wizard UX core: the power features of a Chats thread, wired into core/chats.js through small hooks.
 * Shared by every shell. Each feature's data/rendering lives in its own module; this file is the glue.
 *
 *  #11 model picker   header chip → sheet (thread: POST …/sessions/:id/model; new chat: rides with the first send)
 *                     failed thread → “Needs retry” panel: Retry · Choose another model · Dismiss      (chat-models.js)
 *  #12 Errors section failed threads, failed background work (/wizard/attention) and failed voice notes (outbox),
 *                     each with Retry / Dismiss                                                         (chat-errors.js)
 *  #13 composer mic   records a voice reply pinned to THIS thread (the shell's recorder via H.recordReply),
 *                     delivered by the durable outbox with the recording attached                        (sendVoiceTo)
 *  #17 work receipt   one collapsible row per turn: Worked for 3m · 2 of 4 done · named steps         (chat-work.js)
 *  #18 reading place  opens at the start of the latest reply, remembers where you were for an hour,
 *                     “↓ Latest” jump; live replies never pull the reader down (only his own send does)
 *  #23 Files          browse Wizard Files, preview in the media viewer, attach to a chat              (files.js)
 *
 *   const PW = window.WosChatPower(api)   (api: the Chats instance's internals, see chats.js)
 */
window.WosChatPower = function chatPower(A) {
  'use strict';
  const { esc, clip } = window.WizCore;
  const LIVE = window.WizLive, OUTBOX = window.WosOutbox || null;
  const M = window.WosModels || null, WK = window.WosWork || null, E = window.WosErrors || null, F = window.WosFiles || null;
  const { ch, toast, H } = A;
  const scrollBox = A.scrollBox || (nb => nb);
  const agent = () => window.WizConfig.agent();
  const FAILED = new Set(['failed', 'interrupted']);
  const FOLDER_SVG = '<svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/></svg>';

  /* ================= #18 reading position ================= */
  // wizard-mobile ff86db8c readingPosition.ts: same key, one hour, newest 32 threads.
  const RP_KEY = 'wizard.mobile.reading-positions.v1', RP_TTL = 60 * 60 * 1000, RP_MAX = 32;
  let places = null, saveT = 0;
  const RP = {
    all(now = Date.now()) {
      if (!places) {
        try { places = JSON.parse(localStorage.getItem(RP_KEY) || '{}'); } catch (_) {}
        if (!places || typeof places !== 'object' || Array.isArray(places)) places = {};
      }
      for (const [k, v] of Object.entries(places)) {
        if (!v || v.sessionId !== k || typeof v.messageId !== 'string' || !isFinite(v.savedAt)
          || !isFinite(v.scrollTop) || now - v.savedAt >= RP_TTL || v.savedAt > now + RP_TTL) delete places[k];
      }
      return places;
    },
    read(sid) { return sid ? RP.all()[sid] || null : null; },
    save(p) {
      const all = RP.all(p.savedAt); all[p.sessionId] = p;
      places = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, RP_MAX));
      clearTimeout(saveT); saveT = setTimeout(flushPlace, 200);
    },
  };
  function mergePlaces(text) {
    try {
      const other = JSON.parse(text || '{}'); if (!other || typeof other !== 'object' || Array.isArray(other)) return;
      const all = RP.all();
      for (const [sid, p] of Object.entries(other)) if (p?.savedAt > (all[sid]?.savedAt || 0)) all[sid] = p;
      places = Object.fromEntries(Object.entries(RP.all()).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, RP_MAX));
    } catch (_) {}
  }
  const flushPlace = () => { clearTimeout(saveT); if (places) try { mergePlaces(localStorage.getItem(RP_KEY)); localStorage.setItem(RP_KEY, JSON.stringify(RP.all())); } catch (_) {} };
  addEventListener('storage', e => { if (e.key === RP_KEY) mergePlaces(e.newValue); });
  addEventListener('pagehide', flushPlace);
  addEventListener('beforeunload', flushPlace);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPlace(); });
  const latestId = turns => { for (let i = turns.length - 1; i >= 0; i--) if (turns[i].a) return `${i}:${turns[i].a.at ?? ''}`; return ''; };
  const lastReply = nb => { const a = nb.querySelectorAll('.msg.a'); return a.length ? a[a.length - 1] : null; };
  const onScreen = A.threadOnScreen;
  const relTop = (nb, el) => {
    const base = scrollBox(nb) === nb ? nb.getBoundingClientRect().top : nb.closest('.ch-thread').querySelector('.ch-head').getBoundingClientRect().bottom;
    return el.getBoundingClientRect().top - (A.threadViewportTop ? A.threadViewportTop(nb, base) : base);
  };
  const bottomGap = nb => { const s = scrollBox(nb); return s.scrollHeight - s.scrollTop - s.clientHeight; };
  // The thread's own content extent, the same in box and document scrolling (the composer and chrome are outside it).
  // A sticky or fixed row at the end (AI apps' thread actions, .ch-tacts) stays on screen, so it never shows growth: the
  // extent ends at the last row that scrolls (issue 2479: in AI apps no reply growth was seen at all).
  const pinnedRow = e => /^(sticky|fixed)$/.test(globalThis.getComputedStyle?.(e)?.position || '');
  const contentH = nb => { const a = nb.firstElementChild; let b = nb.lastElementChild; while (b && b !== a && pinnedRow(b)) b = b.previousElementSibling;
    return a && b ? b.getBoundingClientRect().bottom - a.getBoundingClientRect().top : 0; };
  const PIN_MS = 1500; // his own send shows his message once, then the reply streams in below without moving him
  function anchorOf(nb) {
    if (!onScreen(nb)) return null;
    const seen = {};
    for (const m of nb.querySelectorAll('[data-morph-key]')) {
      const k = m.dataset.morphKey; seen[k] = (seen[k] || 0) + 1;
      if (m.getBoundingClientRect().height && relTop(nb, m) + m.getBoundingClientRect().height > 1)
        return { key: k, nth: seen[k] - 1, off: relTop(nb, m) };
    }
    return null;
  }
  const placed = new WeakMap(); // pending browser scroll acknowledgements, never a saved reading spot
  function moveTo(nb, top) {
    const s = scrollBox(nb), to = Math.max(0, Math.min(s.scrollHeight - s.clientHeight, top));
    // Even an unchanged assignment kills a handset's momentum fling.
    if (Math.abs(s.scrollTop - to) >= 1) { placed.set(s, to); s.scrollTop = to; }
  }
  // The only restore / stick-to-bottom rule, for open, repaint, app/desk return and layout changes.
  function restore(nb, place) {
    if (!onScreen(nb) || !place) return false;
    if (place.atBottom) moveTo(nb, scrollBox(nb).scrollHeight);
    else {
      let n = -1, m = null;
      if (place.anchor) for (const e of nb.querySelectorAll('[data-morph-key]'))
        if (e.dataset.morphKey === place.anchor.key && ++n === place.anchor.nth) { m = e; break; }
      if (m) moveTo(nb, scrollBox(nb).scrollTop + relTop(nb, m) - place.anchor.off);
      // Migrate the previous hour's latest-reply-relative records without losing them.
      else { const r = lastReply(nb); moveTo(nb, !place.anchor && r && isFinite(place.anchorOffset)
        ? scrollBox(nb).scrollTop + relTop(nb, r) - place.anchorOffset : place.scrollTop); }
    }
    return true;
  }
  function capture(nb) {
    if (!onScreen(nb) || nb.closest('[data-incog-thread]')) return;
    const el = nb.closest('[data-chats]'), w = H.win(el.dataset.chats), c = w && ch(w.id);
    if (c?.placeOptions?.notification) { c.placeOptions.notificationScroll = scrollBox(nb).scrollTop; return; }
    // A first reply still streaming has no latest-reply id yet (lid ''), and his scroll up must still be saved: an unsaved
    // place stayed the opening bottom one, and the next chunk that grew no line pulled him back down (issue 1546).
    if (!w?.thread || w.thread === '__new__' || c.lid == null || c.posFor !== w.thread || settling(c)) return;
    RP.save(c.eyeRec = { sessionId: w.thread, messageId: c.lid, anchor: anchorOf(nb), shown: c.show,
      scrollTop: scrollBox(nb).scrollTop, savedAt: Date.now(), atBottom: c.replyHeld !== w.thread && bottomGap(nb) < 80,
      working: !!A.isWorking?.(LIVE.session?.(w.thread)) });
    c.seenH = contentH(nb); // what the reader has seen; growth past this never pulls him down
  }
  // Jump to the bottom once: his own send (pin: keeps his new message in view while it paints) or ↓ Latest (no pin).
  // sid: the thread the send went to. A send pinned to another thread (a voice take, the orb) never moves or saves the
  // thread this window shows now, and the pin belongs to the thread it was set for (issue 1653: replying in a linked
  // thread then Back pinned the parent to the bottom).
  function follow(wid, pin = true, sid = '') {
    const w = H.win(wid); if (!w?.thread || w.thread === '__new__' || (sid && w.thread !== sid)) return;
    const c = ch(wid); c.pinUntil = pin ? Date.now() + PIN_MS : 0; c.pinFor = w.thread; c.eyeRec = null; c.replyHeld = '';
    RP.save({ ...RP.read(w.thread), sessionId: w.thread, messageId: c.lid || '', anchor: null,
      scrollTop: 0, atBottom: true, savedAt: Date.now(), working: !!A.isWorking?.(LIVE.session?.(w.thread)) });
    const nb = A.elOf?.(wid)?.querySelector('.ch-msgs'); if (nb) { endSettle(c); restore(nb, RP.read(w.thread)); c.seenH = contentH(nb); }
  }
  /* Live repaints and growth never pull a reader who scrolled up (James, 8 Nov 2026: no scroll-yanking while a reply
   * streams; 18 Nov, issue 1546: once he scrolls up, no chunk, repaint or layout change moves him). Only a thread
   * already at the bottom keeps following the stream (issue 1546): its place says bottom and it was at the end just
   * before this growth. A place at the bottom also stays there when the content is unchanged (keyboard, composer,
   * rotation) and just after his own send. Any other growth (his scrolled-up place, or the opening last-reply place
   * clamped at the end) leaves the words he is reading where they are, re-pinned only to his own on-screen eye line,
   * and shows ↓ Latest. Opening a thread still lands as before (position + settle use restore directly). */
  // Growth is all below him, so before it his gap to the end was the gap now less what grew.
  const endBefore = (c, nb, h) => bottomGap(nb) - (h - (c.seenH ?? h)) < 80;
  const following = (c, nb, place, h) => !!place?.atBottom && !place.landed && endBefore(c, nb, h);
  const pinned = (c, w) => Date.now() < (c.pinUntil || 0) && c.pinFor === w?.thread;
  /* Following a reply stops at its first line (James, 5 Dec 2026, issue 2479: "keeping my viewport at the top of the
   * response until I manually scroll"). The reply is the first assistant message after his last own turn; growth
   * moves a bottom place down only until that message's top reaches the top of the visible band (A.jumpBand, both
   * scroll modes). c.replyHeld then makes capture() save the spot as a reading place (not the bottom, also within
   * 80 px of the end), so the rest of the reply grows below and nothing moves until he scrolls (his own scroll, his
   * send and ↓ Latest clear it). A reply shorter than the band
   * still ends at the bottom. His own message last (his send) or no reply yet: the end is followed as before. */
  function newReply(nb) {
    // His turn is a bubble (.msg.u) or, for a reply-button tap without words, a taps row (.ch-taps; Codex P2).
    const all = nb.querySelectorAll('.msg.a, .msg.u, .ch-taps');
    let r = null;
    for (let i = all.length - 1; i >= 0; i--) {
      if (!all[i].classList?.contains('a')) break;
      if (all[i].getBoundingClientRect().height) r = all[i];
    }
    return r;
  }
  function followGrowth(c, w, nb, place) {
    const band = A.jumpBand?.(nb), r = band && newReply(nb);
    if (!r) return restore(nb, place);
    const s = scrollBox(nb), stop = s.scrollTop + r.getBoundingClientRect().top - band.top;
    // It fits, or he was already past its first line (he went to the end himself, e.g. ↓ Latest): the end, as before.
    if (stop >= s.scrollHeight - s.clientHeight || stop < s.scrollTop - 1) return restore(nb, place);
    moveTo(nb, stop); c.replyHeld = w?.thread || '';
    return 'held';
  }
  function hold(nb, place) {
    const el = nb.closest('[data-chats]'), w = el && H.win(el.dataset.chats), c = w && ch(w.id);
    if (!c || !onScreen(nb)) return restore(nb, place);
    // A reply held at its first line keeps that line at the band top through every repaint: rows above it can still
    // change (the Working row goes and the saved reply replaces the stream when the run ends; tester on issue 2479).
    if (c.replyHeld === w.thread) {
      const band = A.jumpBand?.(nb), r = band && newReply(nb);
      if (r) { moveTo(nb, scrollBox(nb).scrollTop + r.getBoundingClientRect().top - band.top); capture(nb); paintLatest(el, nb); return true; }
      c.replyHeld = '';
    }
    const h = contentH(nb), grew = h > (c.seenH ?? h) + 1;
    let done = true;
    if (grew && following(c, nb, place, h)) { done = !!followGrowth(c, w, nb, place); capture(nb); }
    else if (!grew || pinned(c, w)) done = restore(nb, place);
    else {
      // The eye-line record is only trusted when it was captured on this screen (just before the repaint).
      if (place === c.eyeRec && place.anchor) restore(nb, { ...place, atBottom: false });
      capture(nb);
    }
    c.seenH = contentH(nb);
    paintLatest(el, nb);
    return done;
  }
  /* ↓ Latest shows only while the newest message starts below what he sees (James, 4 Dec 2026, issue 2444: "It only
   * appears if I am reading an older post. So it stops at the start of the latest."). Once its first line is in the
   * thread's visible band (A.jumpBand: under the header, above the message box, both scroll modes) or above it, it
   * hides however far the end still is; a new message landing below starts off screen and shows it again. */
  function latestStarted(nb) {
    const band = A.jumpBand?.(nb), all = band ? nb.querySelectorAll('.msg.a, .msg.u') : [];
    for (let i = all.length - 1; i >= 0; i--) { const r = all[i].getBoundingClientRect(); if (r.height) return r.top < band.bottom - 1; }
    return false;
  }
  function paintLatest(el, nb) {
    const b = el.querySelector('[data-chlatest]'), hidden = bottomGap(nb) < 160 || latestStarted(nb);
    if (b && onScreen(nb) && b.hidden !== hidden) b.hidden = hidden;
    A.paintJump?.(el, nb); // the jump-to-Needs-you pills (wizard-ux issue 1359) follow every scroll and repaint
  }
  const unreadAtLatest = () => (document.documentElement?.dataset || {}).shell === 'desktop';
  function position(w, el, nb, o) {
    const c = ch(w.id), sid = w.thread;
    // The options name the turns of ONE thread (issue 1581): a resume after a link or Back must never place the next
    // thread with the previous thread's turns, which saved a fresh place over his reading place.
    c.placeOptions = o; c.placeFor = sid;
    if (!nb) return false;
    if (c.placeWait) { c.placeWait.disconnect(); c.placeWait = null; }
    if (!onScreen(nb)) {
      if (typeof ResizeObserver === 'function') {
        const ro = c.placeWait = new ResizeObserver(() => {
          if (onScreen(nb) && nb.isConnected && w.thread === sid) position(w, el, nb, c.placeOptions);
        });
        ro.observe(nb);
      }
      return true; // never adopt the scroll of a hidden / parked thread
    }
    // A notification is a document to read, not an empty chat to bottom-stick. Reuse the same scroll-box path
    // for browser and native document scrolling, keeping its reading place through repaints and layout changes.
    if (o.notification) { restore(nb, { scrollTop: o.notificationScroll || 0 }); return true; }
    if (sid === '__new__' || !o.turns) { restore(nb, { atBottom: true }); return true; }
    c.lid = latestId(o.turns);
    if (c.posFor !== sid) {
      c.posFor = sid; c.posLid = c.lid; c.readerMoved = false; c.replyHeld = '';
      c.posCached = !(c.loadedFor === sid && c.loadedNav === c.readNav);
      // Every return to a thread (Back from a linked thread, Back to the list and open it again, switching threads and
      // coming back) restores the place he was reading mid-thread, also when a new reply landed there while he was away
      // or the thread turned unread (issue 1653 for Back; James, 26 Nov 2026, issue 1882: "It should remember my scroll
      // position in every thread"). It is anchored on the message he was reading, so the new reply below cannot move it
      // (↓ Latest shows it). A place at the bottom keeps the rules below: an unread thread or a newer reply opens at its
      // newest reply, as does a thread with no place from the last hour.
      // wizard-ux issue 3115 (on for everyone since show-and-tell 17 Dec 2026, switch wizard/unread-at-latest
      // removed): on the desktop a chat that was unread when he opened it from the list opens at its bottom, newest
      // reply in view, over that kept place. The opening place is chosen again when the newest reply lands after the
      // first paint (posCached below), until he scrolls. Back into a thread, read chats and the phone keep the rule
      // above.
      // Unread is read from the window's own row (c.unreadLatest, set by opened()): a routed agent's thread can share its
      // id with a main one.
      const latest = c.unreadLatest === sid && c.backTo !== sid && unreadAtLatest();
      const kept = latest ? null : RP.read(sid);
      const reading = !!kept?.anchor && !kept.atBottom;
      const saved = kept && (reading || (c.unreadOpen !== sid && !(kept.atBottom && kept.working) && kept.messageId === c.lid)) ? kept : null;
      // That kept place also wins over the Needs you landing (needsLand asks keptPlace): Archive or Snooze in a linked
      // thread, Back, or a reopen returns to the message he was reading, not the top of the newest reply that asks him
      // something (James, 29 Nov 2026, issue 2092); the amber jump pill and ↓ Latest still lead to it.
      // An unread chat opened at its latest (desktop) counts as kept too, so the Needs you landing never moves him
      // off the newest reply to an older ask.
      c.keptFor = reading || latest ? sid : '';
      const reply = lastReply(nb), last = o.turns[o.turns.length - 1];
      let place = saved;
      if (!place) {
        const waiting = o.working && !last?.a;
        const key = reply?.dataset.morphKey;
        const nth = reply ? [...nb.querySelectorAll('[data-morph-key]')].filter(e => e.dataset.morphKey === key).indexOf(reply) : 0;
        place = { sessionId: sid, messageId: c.lid, shown: c.show, scrollTop: 0, savedAt: Date.now(),
          atBottom: latest || waiting || !reply, working: o.working,
          anchor: reply ? { key, nth, off: 8 } : null };
        if (saved == null && !place.atBottom) c.atStart = sid;
        RP.save(place);
      }
      c.eyeRec = null; c.pinUntil = 0;
      restore(nb, place);
      c.seenH = contentH(nb);
      settle(c, nb, () => settleTo(c, nb, sid));
      if (!c.posCached) c.unreadOpen = c.unreadLatest = '';
    } else {
      if (c.posCached && c.loadedFor === sid && c.loadedNav === c.readNav) {
        c.posCached = false;
        if (c.lid === c.posLid || c.readerMoved) c.unreadOpen = c.unreadLatest = '';
        if (c.lid !== c.posLid && !c.readerMoved) { endSettle(c); c.posFor = null; return position(w, el, nb, o); }
      }
      if (settling(c)) { const s = c.settle; settle(c, nb, () => settleTo(c, nb, sid), s.until); settleTo(c, nb, sid); }
      else hold(nb, RP.read(sid));
    }
    // Content or chrome can grow without a repaint. Both modes use the same restore rule.
    const nodes = [nb, ...nb.children, nb.closest('.ch-thread')?.querySelector('.ch-compose')].filter(Boolean);
    if (typeof ResizeObserver === 'function' && (!c.placeNodes || nodes.length !== c.placeNodes.length || nodes.some((n, i) => c.placeNodes[i] !== n))) {
      c.placeResize?.disconnect(); c.placeNodes = nodes;
      c.placeResize = new ResizeObserver(() => reflow(nb)); nodes.forEach(n => c.placeResize.observe(n));
    }
    nb.querySelectorAll('img').forEach(im => { if (!im.complete && !im.__placeLoad) {
      im.__placeLoad = true; im.addEventListener('load', () => reflow(nb), { once: true });
    } });
    paintLatest(el, nb);
    return true;
  }
  /* A thread that opens on something to act on (issue 1331: the Needs you line) makes that its reading place. The
   * opening restore and settle (and later repaints) then keep it there instead of pulling back to the saved spot or
   * the bottom (second AI review of 1331: settleTo won the race against the landing). Anchored on the message the
   * node sits on, at its current offset, the same record shape capture() saves (plus `landed`). */
  function landAt(wid, node) {
    const w = H.win(wid), c = w && ch(wid), nb = node?.closest?.('.ch-msgs');
    if (!c || !nb || !w.thread || w.thread === '__new__' || !onScreen(nb)) return false;
    let m = node; while (m && !m.dataset?.morphKey) m = m.nextElementSibling;
    if (!m) return false;
    const key = m.dataset.morphKey, nth = [...nb.querySelectorAll('[data-morph-key]')].filter(e => e.dataset.morphKey === key).indexOf(m);
    if (nth < 0) return false;
    RP.save(c.eyeRec = { sessionId: w.thread, messageId: c.lid || '', anchor: { key, nth, off: relTop(nb, m) }, shown: c.show,
      scrollTop: scrollBox(nb).scrollTop, savedAt: Date.now(), atBottom: false, landed: true, working: !!A.isWorking?.(LIVE.session?.(w.thread)) });
    c.unreadOpen = c.unreadLatest = ''; c.pinUntil = 0; c.seenH = contentH(nb);
    return true;
  }
  // Opening settles onto its place while images/history arrive, but a reply streaming in during those first seconds
  // is still growth below: it keeps the view where it is and shows ↓ Latest (review of this fix), unless the thread
  // opened at the bottom and is still there: then it follows the stream like any bottom place (issue 1546).
  function settleTo(c, nb, sid) {
    const h = contentH(nb), grew = h > (c.seenH ?? h) + 1;
    // A landing (landAt) is anchored on its message, so growth below cannot move it: it is kept also while working (Codex P2).
    const p = RP.read(sid);
    // A reply held at its first line ends the opening settle, so the next pass saves that spot instead of the bottom.
    if (grew && !p?.landed && following(c, nb, p, h)) { if (followGrowth(c, H.win(nb.closest('[data-chats]')?.dataset.chats), nb, p) === 'held') endSettle(c); capture(nb); }
    else if (!grew || !A.isWorking?.(LIVE.session?.(sid)) || p?.landed) restore(nb, p);
    c.seenH = contentH(nb);
    const el = nb.closest('[data-chats]'); if (el) paintLatest(el, nb);
  }
  function resume(nb) {
    const el = nb?.closest('[data-chats]'), w = el && H.win(el.dataset.chats), c = w && ch(w.id);
    if (c?.placeOptions && c.placeFor === w.thread) position(w, el, nb, c.placeOptions);
  }
  function reflow(nb) {
    const el = nb?.closest('[data-chats]'), w = el && H.win(el.dataset.chats), c = w && ch(w.id);
    if (!c || c.placeTouching) return;
    clearTimeout(c.reflowT);
    const wait = 600 - (Date.now() - (c.placeUserAt || 0));
    if (wait > 0) { c.reflowT = setTimeout(() => reflow(nb), wait + 1); return; }
    if (settling(c)) settleTo(c, nb, w.thread); else hold(nb, RP.read(w.thread));
  }
  const SETTLE_MS = 3000;
  function settle(c, nb, apply, until) {
    endSettle(c);
    const s = c.settle = { nb, apply, until: until || Date.now() + SETTLE_MS };
    const stop = () => endSettle(c, s), again = () => { if (settling(c) && c.settle === s) apply(); else stop(); };
    const evs = ['wheel', 'touchstart', 'pointerdown', 'keydown'], host = nb.closest('[data-chats]') || nb;
    evs.forEach(e => host.addEventListener(e, stop, { passive: true }));
    nb.addEventListener('load', again, true);
    if (typeof ResizeObserver === 'function') { s.ro = new ResizeObserver(again); s.ro.observe(nb); }
    s.off = () => { evs.forEach(e => host.removeEventListener(e, stop)); nb.removeEventListener('load', again, true); s.ro?.disconnect(); };
    s.t = setTimeout(stop, Math.max(0, s.until - Date.now()));
  }
  function endSettle(c, s) { const cur = c.settle; if (!cur || (s && cur !== s)) return; c.settle = null; cur.off?.(); clearTimeout(cur.t); }
  const settling = c => !!(c.settle && Date.now() < c.settle.until);
  function onScroll(nb) {
    if (!onScreen(nb)) return;
    const el = nb.closest('[data-chats]'), w = H.win(el.dataset.chats); if (!w?.thread) return;
    const c = ch(w.id), sc = scrollBox(nb), own = placed.has(sc) && Math.abs(sc.scrollTop - placed.get(sc)) < 1;
    placed.delete(sc);
    if (!own && !settling(c)) { c.readerMoved = true; c.placeUserAt = Date.now(); c.pinUntil = 0; c.replyHeld = ''; }
    capture(nb); paintLatest(el, nb);
  }
  // Pick from what's already in Wizard Files (#23), next to the paperclip.
  const filesBtn = () => (F ? `<button type="button" class="ch-fromfiles" data-chfiles aria-label="Attach from Wizard Files" title="From Wizard Files">${FOLDER_SVG}</button>` : '');
  const latestBtn = () => '<button type="button" class="ch-latest" data-chlatest hidden aria-label="Jump to the latest message">↓ Latest</button>';

  /* ================= #17 work receipt ================= */
  const turnKey = tn => `${tn.u?.at ?? tn.at ?? ''}:${(tn.u?.text || '').length}`;
  function workHtml(c, tn, live, helperStatus) {
    if (!WK) return null;
    const key = turnKey(tn);
    // The working clock (wizard-os issue 1614) also counts this turn's open stream: its newest event and answer characters.
    const st = live && !c.stream?.landed ? c.stream : null;
    return WK.html(tn, { live, stopping: live && !!c.stopping, otherChat: live && !!c.otherChat, helperStatus, streamSteps: live && !c.stream?.landed && !c.stream?.terminal ? c.stream?.steps : [], clock: { lastOutput: st?.at, chars: st?.chars || 0 }, open: !!c.wkOpen?.has(key), md: A.md, esc, clip, key });
  }

  /* ================= #11 models ================= */
  function threadModel(s) {
    return M?.currentRoute(s?.id || '') || { model: '', provider: '' };
  }
  // Agents MVP: the agent a window or thread belongs to (null = the main agent).
  const agentOfWin = (w, s) => { const AG = window.WosAgents; const id = s ? (LIVE.agentOf?.(s.id) || (typeof s.agent === 'string' ? s.agent : s.agent?.id) || '') : A.winAgent(w); return AG && id && AG.isOther(id) ? AG.get(id) || { id, label: id, missing: true } : AG?.mainRoute?.(id) || null; };
  function newModel(c, w) {
    if (c.newModel) return c.newModel;
    const ag = agentOfWin(w || H.win(Object.keys(A.CH).find(k => A.CH[k] === c) || ''), null);
    if (ag) { const r = ag.missing ? null : window.WosAgents.route(ag); return r ? { ...r, isDefault: true } : null; }
    return M?.defaultOption() ? { model: M.defaultOption().value, provider: M.defaultOption().provider, isDefault: true } : null;
  }
  // The chip in the thread header: the model this thread (or this new chat) runs on. Tap to change it.
  // pick (a channel box, wizard-ux issue 1309): its own route, null = the default; never the window's New chat pick.
  function modelChip(w, s, pick) {
    if (!M) return '';
    const cur = pick !== undefined ? pick || newModel({}, w) : w.thread === '__new__' ? newModel(ch(w.id), w) : s ? threadModel(s) : null;
    // A new chat in the main Chats on a Private model belongs to that private agent (unified Chats).
    const AG = window.WosAgents;
    const ag = agentOfWin(w, s) || (w.thread === '__new__' && cur?.agent && AG?.isOther(cur.agent) ? AG.get(cur.agent) || null : null);
    const priv = !!ag && AG?.isPrivate(ag);
    const full = cur?.model ? (ag ? AG.modelName(ag, cur.model) : M.name(cur.model, cur.provider)) : 'default';
    // Agents get the same short family name as the main chat (Fable, Opus, GLM 5.3), never a raw id like claude-fable-5-1.
    const short = cur?.model ? (M.short(cur.model, cur.provider || ag?.model?.provider) || full) : M.ready ? 'Default model' : 'Model';
    const label = short;
    const secure = !ag && !!cur?.provider && !!M.ours?.() && !!M.isPrivateRoute?.(cur.provider);
    return `<button type="button" class="ch-model${ag ? ' agent' : ''}${priv || secure ? ' private' : ''}" data-chmodel aria-label="Model: ${esc(full)}${priv ? ', private' : ''}. Change model" title="${esc(cur?.model || '')}">${priv || secure ? (AG?.lock?.() || '') : ''}${esc(label)}<i aria-hidden="true">▾</i></button>`;
  }
  /* The model label inside the message box, bottom-right (James 18 Oct: just the name, small, white; no bubble).
   * Tapping it opens the compact model menu over the right side, just above it. */
  function modelLabel(w, s, pick) {
    const chip = modelChip(w, s, pick); if (!chip) return '';
    return chip.replace('class="ch-model', 'class="ch-mlabel ch-model').replace(/<i aria-hidden="true">▾<\/i>/, '');
  }
  /* Miguel's skins only (Dark, Light, Landscapes; M.ours()): a four-position slide switch (Opus · Astra · Sol · the
   * private Tinfoil model) above the composer, drag or tap; ⋯ opens every model. James's skins keep the model label. */
  const SW_NAMES = ['Opus', 'Astra', 'Sol', '']; // slot 4: the private model's own name (privateName), in the privacy colour
  // An empty slot means its account isn't usable right now: tapping it opens that app at the fix (Reconnect / Connect).
  const SW_FIX = ['/wizard-claude/?reconnect=1', '/wizard-chatgpt/?reconnect=1', '/wizard-chatgpt/?reconnect=1', '/wizard-tinfoil/?connect=1'];
  const SW_FIX_TITLE = ['Claude needs attention · tap to fix', 'ChatGPT needs attention · tap to fix', 'ChatGPT needs attention · tap to fix', 'Set up Tinfoil · tap to connect'];
  function openFix(path) { const app = path.split('/')[1]; if (!window.WizOpenApp?.(app, path)) H.openLink?.(path, app); }
  function switchOpts(w, s) {
    const cur = w.thread === '__new__' ? newModel(ch(w.id), w) : s ? threadModel(s) : null;
    const vis = M && M.ready ? M.visible(cur?.model || '', cur?.provider || '') : [];
    // Match by family in the model id (newest first), so e.g. gpt-6.1-sol still fills the Sol slot.
    const RX = [/opus/i, /astra/i, /-sol(-|$)/i], all = M && M.ready ? M.options.filter(o => !/-900k$/i.test(o.value)) : [];
    const newest = l => l.slice().sort((x, y) => y.value.localeCompare(x.value, 'en', { numeric: true }))[0] || null;
    const standard = o => !M.isPrivateRoute(o.provider);
    const opts = RX.map(rx => vis.find(o => standard(o) && rx.test(o.value)) || newest(all.filter(o => standard(o) && rx.test(o.value))));
    opts.push(M?.tinfoilReady?.() ? (vis.find(o => M.isPrivateRoute(o.provider) && M.family(o.value, o.provider)) || vis.find(o => M.isPrivateRoute(o.provider))) || null : null);
    const at = cur?.model ? opts.findIndex(o => o && o.value === cur.model && (!cur.provider || o.provider === cur.provider)) : -1;
    return { opts, at };
  }
  // Versions come from the actual selectable id, never a display-name guess or a pinned catalogue.
  function switchVersion(id) {
    const v = String(id || '').replace(/\[.*\]$/, '');
    let m = v.match(/^claude-[a-z]+-(\d+)(?:[-.](\d{1,2}))?(?:-\d{8})?$/i);
    if (m) return m[1] + (m[2] ? '.' + m[2] : '');
    m = v.match(/^gpt-([\d.]+)-[a-z]+(?:-900k)?$/i);
    return m ? m[1] : '';
  }
  function modelSwitch(w, s) {
    if (!M || agentOfWin(w, s)) return modelChip(w, s);
    const { opts, at } = switchOpts(w, s);
    const label = at < 0 ? (s ? M.short(threadModel(s).model, threadModel(s).provider) || 'Model' : 'Default') : '';
    const pv = M.privateName ? M.privateName(opts[3]?.value) : { name: '', version: '' };
    const nameAt = i => i === 3 ? (opts[3] ? pv.name : 'Private') : SW_NAMES[i];
    const verAt = i => i === 3 ? pv.version : switchVersion(opts[i]?.value);
    return `<div class="ms${at === 3 ? ' secure-on' : ''}" data-mswid="${esc(w.id)}" style="--ms-i:${at < 0 ? 1 : at}"><div class="ms-track${at < 0 ? ' off' : ''}" role="radiogroup" aria-label="Model">${SW_NAMES.map((n, i) => `<button type="button" role="radio" class="ms-o${i === 3 ? ' secure' : ''}${i === at ? ' on' : ''}" data-msi="${i}" aria-checked="${i === at}"${opts[i] ? '' : ` aria-disabled="true" data-msfix="${SW_FIX[i]}" title="${esc(SW_FIX_TITLE[i])}"`}${i === 3 ? ` aria-label="${esc([nameAt(3), verAt(3)].filter(Boolean).join(' '))}, private"` : ''}><span class="ms-name">${esc(nameAt(i))}</span> <small class="ms-version">${i === 3 && window.WosAgents?.lock ? window.WosAgents.lock() : ''}${esc(verAt(i))}</small></button>`).join('')}<i class="ms-thumb" aria-hidden="true"></i></div><button type="button" class="ms-more" data-chmodel aria-label="All models${label ? ` · now ${esc(label)}` : ''}">${label ? `<small>${esc(label)}</small>` : ''}⋯</button></div>`;
  }
  async function switchTo(wid, i) {
    const w = H.win(wid); if (!w?.thread) return;
    const s = w.thread === '__new__' ? null : LIVE.session(w.thread);
    const o = switchOpts(w, s).opts[i]; if (!o) return;
    await pickModel(o, { wid, sid: w.thread, mode: w.thread === '__new__' ? 'new' : 'thread' });
  }
  (() => { // drag the thumb, or tap a position
    let drag = null;
    document.addEventListener('pointerdown', e => { const tr = e.target.closest?.('.ms-track'); if (!tr) return; const r = tr.getBoundingClientRect(); drag = { tr, r, wid: tr.parentElement.dataset.mswid, moved: false, x0: e.clientX }; tr.setPointerCapture?.(e.pointerId); });
    document.addEventListener('pointermove', e => { if (!drag) return; if (Math.abs(e.clientX - drag.x0) > 6) drag.moved = true; if (!drag.moved) return; const f = Math.max(0, Math.min(1, (e.clientX - drag.r.left) / drag.r.width)); drag.tr.parentElement.style.setProperty('--ms-i', (f * SW_NAMES.length - .5).toFixed(3)); drag.tr.classList.add('dragging'); });
    const end = e => { if (!drag) return; const d = drag; drag = null; d.tr.classList.remove('dragging'); const f = Math.max(0, Math.min(.999, (e.clientX - d.r.left) / d.r.width)); const i = Math.floor(f * SW_NAMES.length); const w = H.win(d.wid); if (!w?.thread) return; const state = switchOpts(w, LIVE.session(w.thread)); if (state.opts[i]) { d.tr.parentElement.style.setProperty('--ms-i', i); switchTo(d.wid, i); } else { d.tr.parentElement.style.setProperty('--ms-i', state.at < 0 ? 1 : state.at); if (!d.moved) openFix(SW_FIX[i]); } };
    document.addEventListener('pointerup', end); document.addEventListener('pointercancel', () => { if (drag) { drag.tr.classList.remove('dragging'); drag = null; } });
  })();

  let modelsAsked = false;
  function ensureModels() {
    if (!M || modelsAsked) return;
    modelsAsked = true;
    const repaint = () => { for (const id of Object.keys(A.CH)) { const w = H.win(id); if (w?.thread) (A.renderThreadLive || A.renderThreadNow)(w); } };
    M.load().then(repaint); // background: waits for a selection
    // A later background reload that changed the catalogue (e.g. ChatGPT's real list replacing Hermes' placeholder).
    window.addEventListener?.('wos:models', repaint);
  }
  async function pickModel(o, direct) {
    const sh = direct || sheet; if (!sh || (!direct && sh.type !== 'model') || (direct?.alive && !direct.alive())) return;
    if (M?.pending?.has(sh.sid) || retrying.has(sh.sid)) return;
    const c = ch(sh.wid), w = H.win(sh.wid); if (!direct) closeSheet();
    // A channel's box keeps its own pick, painted in every box of that channel on this frame (wizard-ux issue 1309).
    // Never falls through to the window's New chat pick: a model the channel refuses (another agent's) changes nothing.
    if (sh.mode === 'new' && sh.chan) { if (A.setChanModel?.(sh.pane, { model: o.value, provider: o.provider, agent: o.agent })) toast('◇', `New posts here on ${o.name}`, 1400); return; }
    // A project's new chat stays with that project's agent, as a channel's box does (core/chats-projects.js).
    if (sh.mode === 'new' && o.agent && A.projects?.spaceNew(w) && o.agent !== A.winAgent(w)) { toast('!', `Set Project to None to chat on ${o.name}`, 2600); A.renderThreadNow(w); return; }
    if (sh.mode === 'new') { c.newModel = { model: o.value, provider: o.provider, ...(o.agent ? { agent: o.agent } : {}) }; toast('◇', o.private ? `New private chat on ${o.name}` : `New chat on ${o.name}`, 1400); if (w) (w.thread ? A.renderThreadNow(w) : A.renderChats(w)); return; }
    const s = LIVE.session(sh.sid); if (!s) return;
    // A Private model picked in a standard thread: a new private chat continues this conversation (quoted context);
    // this thread is left exactly as it is. Private → standard is never offered (a private thread lists only its own).
    if (o.agent && o.private && !LIVE.agentOf?.(sh.sid)) { if (sh.mode === 'thread' && A.continueInAgent) A.continueInAgent(sh.wid, sh.sid, o); return; }
    // A model pick on a failed thread means retry, from the panel or composer.
    if (sh.mode === 'retry' || failedShown(s)) return retryThread(sh.wid, sh.sid, o, sh.retryRunId, direct?.alive);
    const cur = threadModel(s);
    const same = cur.model === o.value && (!o.provider || cur.provider === o.provider);
    if (!same) {
      let route;
      try { route = await M.setThreadModel(sh.sid, o); }
      catch (e) { toast('!', 'Couldn’t change the model · try again', 2600); return; }
      if (direct?.alive && !direct.alive()) return;
      Object.assign(s, route);
    }
    toast('◇', same ? `Already on ${o.name}` : `This thread now uses ${o.name}`, 1600);
    if (w) A.renderThreadNow(w);
  }

  /* ================= #11/#12 failure recovery ================= */
  const failedShown = s => !!s && (FAILED.has(s.status) || (s.status === 'queued' && s.queueReason === 'provider_access')) && !(E && E.dismissed(s));
  /* Saved background result (wizard-agent-service #14): one-tap Continue in its original thread, on for everyone.
   * Showing the panel starts nothing; only the tap does. */
  // The panel says why (the Service's reason) and offers Dismiss (wizard-agent-service issue 469, on for everyone).
  // The main agent's own threads: rows carry no agent, or (since the shell names every agent) the main id hermes.
  const mainThread = s => !!s && (!s.agent || s.agent === 'hermes');
  function backgroundHtml(w, s) {
    const busy = ch(w.id)?.continuing === s.backgroundResult.id;
    const rid = esc(s.backgroundResult.id), gone = ch(w.id)?.dismissing === s.backgroundResult.id;
    return `<section class="ch-fail ch-bg-result ch-bg-reason" role="status" data-bg-result="${rid}"><span class="lb">Needs you</span>
        <p>${esc(s.backgroundResult.reason || 'A helper finished after this chat closed')}. Its result is saved: continue from it, or dismiss it.</p>
        <div class="ch-fail-b"><button type="button" data-background-continue="${rid}" ${busy || gone ? 'disabled' : ''}>${busy ? 'Continuing…' : 'Continue'}</button><button type="button" data-background-dismiss="${rid}" ${busy || gone ? 'disabled' : ''}>${gone ? 'Dismissing…' : 'Dismiss'}</button></div></section>`;
  }

  async function continueBackground(id, sid, rid, button) {
    const c = ch(id);
    const own = LIVE.session(sid);
    if (c.continuing || !mainThread(own) || own.backgroundResult?.id !== rid) return;
    c.continuing = rid; if (button) { button.disabled = true; button.textContent = 'Continuing…'; }
    const ended = ['failed', 'cancelled', 'interrupted'];
    try {
      const r = await fetch(`/wizard/background-results/${encodeURIComponent(rid)}/continue`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: sid }),
      });
      const outcome = await r.json().catch(() => ({}));
      if (!r.ok || ended.includes(outcome.status)) {
        // 409: the thread moved on (a newer message, a gate, a live run). Its latest request stays in charge.
        const stale = r.status === 409 || ended.includes(outcome.status);
        if (stale) { const s = LIVE.session(sid); if (s) s.backgroundResult = null; LIVE.backgroundSettled?.(rid); }
        toast('!', stale ? 'This thread changed · its latest request stays in charge' : 'Couldn’t continue · tap again', 2600);
        LIVE.refresh?.(); return;
      }
      const s = LIVE.session(sid); if (s) s.backgroundResult = null; LIVE.backgroundSettled?.(rid);
      toast('↻', outcome.status === 'completed' ? 'Already continued from the saved result' : 'Continuing from the saved result', 1600);
      LIVE.refresh?.();
    } catch (e) { toast('!', 'Couldn’t reach Wizard · tap Continue again', 2600); }
    finally { c.continuing = ''; rerenderAll(); }
  }
  // Dismiss (issue 469): the Service keeps it on the box, so the Needs you clears on every device.
  async function dismissBackground(id, sid, rid, button) {
    const c = ch(id), own = LIVE.session(sid);
    if (c.dismissing || c.continuing || !mainThread(own) || own.backgroundResult?.id !== rid || !LIVE.dismissBackground) return;
    c.dismissing = rid; if (button) { button.disabled = true; button.textContent = 'Dismissing…'; }
    try {
      const ok = await LIVE.dismissBackground(sid, rid);
      toast(ok ? '✓' : '!', ok ? 'Dismissed' : 'Couldn’t dismiss · tap again', ok ? 1400 : 2600);
      if (ok) LIVE.refresh?.();
    } finally { c.dismissing = ''; rerenderAll(); }
  }
  // Which subscription the failed run used (issue 1500: one rule for every surface). The row's own model wins: an
  // id-only route lookup can read another agent's thread when a routed id equals a main one (Codex P1).
  const failedRoute = s => (s.model || s.provider ? { model: s.model || '', provider: s.provider || '' } : threadModel(s));
  const signedOutFail = (s, busy = '') => (s && M?.signedOutFail ? M.signedOutFail({ ...s, ...failedRoute(s) }, busy || (retrying.has(s.id) ? 'retry' : '')) : null);
  // Issue 3119: the thread draws this failed card (not the background card, not another app's refusal), so the card is
  // the thread's only error: Hermes' generic failed-turn bubble and the "Reply not sent" notice stay out.
  const failCard = s => !!M && failedShown(s) && !M.foreignApp?.(s) && !(s?.backgroundResult && mainThread(s));
  function failureHtml(w, s) {
    // Main agent only: the Service's discovery and Continue routes are scoped to it (agent_id hermes).
    if (s?.backgroundResult && mainThread(s)) return backgroundHtml(w, s);
    // Issue 1235: another app owns this chat, so no retry can ever deliver; the thread shows the clear card instead.
    if (!failCard(s)) return '';
    const busy = retrying.has(s.id) ? 'retry' : E?.busy.get(s.id) || '';
    const req = requestOf(w, s);
    return M.failureHtml({ s: { ...s, ...threadModel(s) }, busy, retryLabel: retrying.get(s.id), canRetry: !!req });
  }
  // Retry and Choose another model stay live on every failed thread. A failed turn the owner didn't type (a
  // coordinator's follow-through note, a photo-only message, a run a watcher started) is retried with a plain
  // "Retry" from the owner, since the thread's history already holds the request. Before, such a thread had no
  // request text, so both buttons stayed grey, also after changing the model, and James typed "Retry" by hand (18 Oct 2026).
  const RETRY_WORD = 'Retry';
  // The open thread's latest turn has no typed words (a note or a later run started it). Only the turn's kind is
  // read here; the words sent are always the freshly hydrated request, never cached turn text.
  function noteTurn(w, s) {
    const c = w && ch(w.id), turns = c && c.loadedFor === s?.id ? c.turns || [] : [];
    for (let i = turns.length - 1; i >= 0; i--) {
      const tn = turns[i];
      if (tn.u?.text) return false;
      if (tn.u || tn.note || tn.later) return true;
    }
    return false;
  }
  function requestOf(w, s) {
    if (s?.status === 'queued' && s.queueReason === 'provider_access') return !!s.retryRunId;
    if (s && FAILED.has(s.status)) return true;
    return !!(s?.request || (w && !noteTurn(w, s) && (ch(w.id)?.turns || []).some(tn => tn.u?.text)));
  }
  // Retry = send the thread's last request again, through the durable outbox, on the same thread
  // (and the same model, unless one was just picked). controller.ts retryServerFailedSession.
  const retrying = new Map();
  async function retryThread(wid, sid, o, sourceId, alive, auto = '') {
    let s = LIVE.session(sid); if (!s || !OUTBOX) return false;
    // Issue 1235: Hermes refuses every reply into a chat another app owns; a resend would only fail the same way.
    if (M?.foreignApp?.(s)) { toast('!', `This chat lives in ${M.foreignApp(s)} · reply there`, 2600); return false; }
    if (retrying.has(sid) || M?.pending?.has(sid) || OUTBOX.unsent?.().some(it => it.sessionId === sid && it.how === 'retry')) return false;
    const savedId = sourceId || s.retryRunId;
    const wasWaiting = s.status === 'queued' && s.queueReason === 'provider_access';
    retrying.set(sid, o ? `Retrying on ${o.name}…` : 'Retrying…');
    const w = H.win(wid), c = w ? ch(wid) : null; if (c) c.retrying = sid;
    // Acknowledge on the selection tap, before detail/model-save/disk can wait.
    try {
      for (const id of Object.keys(A.CH)) { const view = H.win(id); if (view?.thread === sid) A.renderThreadNow(view); }
      // A list/snapshot preview is never retry input, even after an earlier detail read.
      try { s = await LIVE.sessionInfo(sid); } catch (_) { toast('!', 'Couldn’t load the full request · retry when online', 2600); return false; }
      // Recovery may win while the picker or a model PUT is waiting. Never
      // turn that stale card into a fresh send. The server also fences savedId.
      const changed = () => !s || (savedId ? s.retryRunId !== savedId : !FAILED.has(s.status)) || (wasWaiting && !s.retryRunId);
      if (alive && !alive()) return false;
      if (changed()) {
        toast('!', 'This saved request has changed · check the latest reply before retrying', 3000); return false;
      }
      if (o) {
        const cur = threadModel(s);
        if (cur.model !== o.value || (o.provider && cur.provider !== o.provider)) {
          let route;
          try { route = await M.setThreadModel(sid, o); }
          catch (_) { toast('!', 'Couldn’t change the model · try again', 2600); return false; }
          if (alive && !alive()) return false;
          Object.assign(s, route);
          // Saving can take seconds. Hydrate again ONLY across that await; a
          // same-model retry reuses the single fresh preflight above.
          try { s = await LIVE.sessionInfo(sid); } catch (_) { toast('!', 'Couldn’t load the full request · retry when online', 2600); return false; }
          if (alive && !alive()) return false;
          if (changed()) { toast('!', 'This saved request has changed · check the latest reply before retrying', 3000); return false; }
        }
      }
      // Only the freshly hydrated input, never cached turns. A failed note-started turn (the server's request skips
      // follow-through notes, so it is empty or an older request) goes again as a plain "Retry".
      const note = noteTurn(w && w.thread === sid ? w : null, s);
      const text = s?.retryRunId ? s.request || RETRY_WORD : note ? RETRY_WORD : s?.request || (FAILED.has(s?.status) ? RETRY_WORD : '');
      if (!text) { toast('!', 'This thread has no request to send again · open it to reply', 2600); return false; }
      const cur = o ? { model: o.value, provider: o.provider } : threadModel(s);
      await OUTBOX.enqueue({ kind: 'reply', sessionId: sid, agent: s.agent || A.winAgent?.(w) || '', text, retryRunId: s.retryRunId || '', wid: w && w.thread === sid ? wid : '', how: 'retry', source: 'chat',
        instructions: `${auto ? `Wizard is sending this again on its own: the last request failed because the ${auto} sign-in had expired, and ${window.WizConfig.owner() || 'the owner'} has signed ${auto} back in` : `${window.WizConfig.owner() || 'The owner'} pressed Retry on this thread after the last request failed${o ? `, choosing ${o.name}` : ''}`}. ${text === RETRY_WORD ? 'Carry out the last request in this thread again (it may be a follow-through note rather than a typed message).' : 'This is the same request again.'}`,
        ...(cur.model ? { model: cur.model, provider: cur.provider } : {}) });
      E?.cleared.set(sid, Date.now());
      toast('↻', o ? `Retrying on ${o.name}` : auto ? `${auto} is back · sending your saved message` : 'Retrying', 1600);
      if (c) follow(wid);
      return true;
    } catch (e) { toast('!', 'Couldn’t queue the retry', 2400); return false; }
    finally { retrying.delete(sid); if (c) c.retrying = ''; rerenderAll(); }
  }
  // Regeneration is a new, idempotent turn, never a history rewrite. Hydrate the
  // authorized display history so native screenshots and file chips survive too.
  async function regenerateThread(wid, sid) {
    const w = H.win(wid), c = w ? ch(wid) : null;
    if (!w || w.thread !== sid || !OUTBOX || c.regenerating || OUTBOX.unsent?.().some(it => it.sessionId === sid && it.how === 'regenerate')) return false;
    c.regenerating = true;
    try {
      const s = await LIVE.sessionInfo(sid);
      if (!s || LIVE.busy(sid) || ['queued','running','stopping','waiting_for_approval','unknown'].includes(s.status)) return false;
      const turns = window.WosChat.parseRows(await LIVE.messages(sid));
      const u = [...turns].reverse().find(t => t.u)?.u;
      if (!u) throw new Error('No owner request');
      const files = [...u.files];
      for (const [i, url] of (u.images || []).entries()) {
        const m = /^\/wizard\/files\/([A-Za-z0-9._:-]+)\/content$/.exec(url);
        if (m && files.some(f => f.id === m[1])) continue;
        if (!/^data:image\//.test(url) && !/^\/wizard\/(files|attachments)\//.test(url)) throw new Error('Image unavailable');
        const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
        if (!response.ok) throw new Error('Image unavailable');
        const blob = await response.blob();
        if (!blob.size || blob.size > 32 * 1024 * 1024 || !/^image\//.test(blob.type)) throw new Error('Image unavailable');
        files.push(await window.WizUploads.upload(new File([blob], `image-${i + 1}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type })));
      }
      if (!u.text && !files.length && !u.reply) throw new Error('No owner request');
      const cur = threadModel(s);
      await OUTBOX.enqueue({ kind:'reply', sessionId:sid, wid, text:u.text || '', files, ...(u.reply ? { reply:u.reply } : {}),
        how:'regenerate', source:'chat', instructions:'The owner pressed Regenerate on the last response. Answer the same owner request again, using its attached files. Preserve this thread’s selected model.',
        ...(cur.model ? { model:cur.model, provider:cur.provider } : {}) });
      follow(wid); toast('↻','Regenerating',1600); return true;
    } catch (_) { toast('!', 'Couldn’t regenerate · original request kept',2600); return false; }
    finally { c.regenerating = false; rerenderAll(); }
  }
  const RECONNECT_APPS = new Set(['wizard-claude', 'wizard-chatgpt']);
  function openReconnect(appId, installed, runId = '') {
    // Issue 1487: no saved run to recover (the shell saw the signed-out reading itself): open the connection app
    // straight at its Reconnect step (Tinfoil: its Connect step), like Home's Reconnect row.
    if (!runId && (RECONNECT_APPS.has(appId) || appId === 'wizard-tinfoil')) { const path = appId === 'wizard-tinfoil' ? '/wizard-tinfoil/?connect=1' : `/${appId}/?reconnect=1`; if (!window.WizOpenApp?.(appId, path)) location.assign(path); return true; }
    if (!RECONNECT_APPS.has(appId)) return false;
    const provider = appId === 'wizard-claude' ? 'claude' : 'chatgpt';
    if (window.WizOpenApp?.('troubleshooter', `/troubleshoot/?provider=${provider}&run_id=${encodeURIComponent(runId)}`)) return true;
    return !!H.openLink?.(`/troubleshoot/?provider=${provider}&run_id=${encodeURIComponent(runId)}`, 'Fix Wizard');

  }
  // Issue 1488: the card and the header warning go on the same frame; Wizard saves it quietly in the background.
  // The row this window shows: a routed thread may share its id with a main one (rowOf in chats.js).
  const rowFor = (wid, sid) => { const w = H.win(A.owner ? A.owner(wid) : wid), a = w ? A.winAgent?.(w) : ''; return (a && LIVE.sessionFor ? LIVE.sessionFor(sid, a) : null) || LIVE.session(sid); };
  function dismissThread(wid, sid) { E?.dismissFailure(sid, rowFor(wid, sid)); rerenderAll(); }
  function rerenderAll() { for (const id of Object.keys(A.CH)) { const w = H.win(id); if (w) A.renderChats(w); } H.changed?.(); }
  // A subscription signed out or back in (WosUsage reading): failed-send cards switch between Reconnect and Retry.
  // Issue 1799: the sign-in card promises "Sign in to Claude and it will send … on its own". When this device saw a
  // subscription read signed out and now reads it signed in, each chat whose failed send that card holds goes again
  // once, through the same saved retry as the Retry button (wizard_retry_run_id): the box admits one saved retry per
  // failed run, so its own automatic resend or another device doing the same never sends it twice.
  let wasOut = new Set();
  const resentRuns = new Set();
  function resendHeld(back) {
    const rows = [...(LIVE.sessions || []), ...Object.values(LIVE.agentSessions || {}).flat()];
    for (const s of rows) {
      const rc = s?.reconnect;
      if (!rc?.runId || !back.has(rc.provider) || resentRuns.has(rc.runId) || !['failed', 'interrupted'].includes(s.status)) continue;
      // One owner per id, and a routed thread only when its row names its agent (the resend must reach that agent).
      if (s.queueReason === 'provider_access' || E?.dismissed?.(s) || LIVE.session(s.id) !== s || (LIVE.ownerOf?.(s) && s.agent !== LIVE.ownerOf(s))) continue;
      resentRuns.add(rc.runId);
      retryThread('', s.id, null, rc.runId, null, rc.name || 'AI');
    }
  }
  window.addEventListener?.('wos:ai-signin', e => {
    const out = new Set(e?.detail?.signedOut || []), back = new Set((e?.detail?.signedIn || []).filter(f => wasOut.has(f)));
    wasOut = out;
    if (back.size) resendHeld(back);
    rerenderAll();
  });

  /* Errors section extras: background work Wizard flagged (/wizard/attention) and voice notes that didn't send. */
  const voiceFailed = () => (OUTBOX ? OUTBOX.unsent().filter(it => it.state === 'failed' && (it.audio || it.audioFile)) : []);
  let confirmDel = { id: '', at: 0 };
  function errorsFilter(list) { return E ? list.filter(s => !E.dismissed(s)) : list; }
  function errorRow(s, rowHtml) {
    if (!E) return rowHtml;
    const busy = E.busy.get(s.id);
    // Issue 1799: the stored sign-in diagnosis only while that subscription still reads signed out; else Retry.
    const live = M?.reconnect ? M.reconnect(s) : s.reconnect;
    const rc = live ? `<button type="button" data-chreconnect="${esc(live.appId)}" data-recovery-run="${esc(live.runId || '')}">Sign in</button>` : '';
    if (rc) return `<div class="ch-err diagnosed" data-errsid="${esc(s.id)}">${rowHtml}</div>`;
    // Issue 1235: a chat another app owns can't be retried from here; only Dismiss.
    if (M?.foreignApp?.(s)) return `<div class="ch-err diagnosed" data-errsid="${esc(s.id)}">${rowHtml}<div class="ch-err-b"><button type="button" class="ghost" data-errdismiss="${esc(s.id)}" ${busy ? 'disabled' : ''}>${busy === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</button></div></div>`;
    // Issue 1500: the subscription reads signed out or expired: Retry would only fail again, so the row offers
    // Reconnect (the same rule as the thread's card) and Dismiss.
    const out = signedOutFail(s, busy);
    if (out) return `<div class="ch-err diagnosed" data-errsid="${esc(s.id)}" data-chsignedout="${esc(out.provider)}">${rowHtml}<div class="ch-err-b"><button type="button" data-chreconnect="${esc(out.appId)}" data-recovery-run="">Reconnect ${esc(out.name)}</button><button type="button" class="ghost" data-errdismiss="${esc(s.id)}" ${busy ? 'disabled' : ''}>${busy === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</button></div></div>`;
    return `<div class="ch-err" data-errsid="${esc(s.id)}">${rowHtml}<div class="ch-err-b">${rc}<button type="button"${rc ? ' class="ghost"' : ''} data-errretry="${esc(s.id)}" ${busy ? 'disabled' : ''}>Retry</button><button type="button" class="ghost" data-errdismiss="${esc(s.id)}" ${busy ? 'disabled' : ''}>${busy === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</button></div></div>`;
  }
  function errorsExtra() {
    if (!E) return { n: 0, html: '' };
    if (!E.ready && !E.loading) E.load();
    const att = E.items, vf = voiceFailed();
    const html = att.map(a => `<div class="ch-err att" data-errattn="${esc(a.id)}"><div class="ch-err-t"><b>${esc(a.title)}</b><small>${esc(clip(a.detail || 'Recovery controls are available here.', 140))}</small></div><div class="ch-err-b">`
        + `${a.canRetry ? `<button type="button" data-attretry="${esc(a.id)}" ${E.busy.has(a.id) ? 'disabled' : ''}>${E.busy.get(a.id) === 'retry' ? 'Retrying…' : 'Retry'}</button>` : ''}`
        + `${a.sessionId && LIVE.session(a.sessionId) ? `<button type="button" class="ghost" data-chopen="${esc(a.sessionId)}">Open</button>` : ''}`
        + `<button type="button" class="ghost" data-attdismiss="${esc(a.id)}" ${E.busy.has(a.id) ? 'disabled' : ''}>${E.busy.get(a.id) === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</button></div></div>`).join('')
      + vf.map(it => {
        const sure = confirmDel.id === it.id && Date.now() - confirmDel.at < 4000;
        return `<div class="ch-err ch-err-vn" data-errob="${esc(it.id)}"><div class="ch-err-t"><b>${A.MIC_SVG}Voice note${it.text || it.typed ? ` · ${esc(clip(it.text || it.typed, 60))}` : ''}</b><small>Not sent · ${esc(it.error || 'Wizard didn’t take it')}</small></div><div class="ch-err-b">`
          + ` ${OUTBOX.canRetry(it) ? `<button type="button" data-obretry="${esc(it.id)}">Retry</button>` : ''}<button type="button" class="ghost${sure ? ' warn' : ''}" data-obdismiss="${esc(it.id)}">${sure ? 'Delete recording?' : 'Dismiss'}</button></div></div>`;
      }).join('');
    return { n: att.length + vf.length, html };
  }
  if (E) E.onChange(() => rerenderLists());
  function rerenderLists() { for (const id of Object.keys(A.CH)) { const w = H.win(id); if (w && !w.thread) A.renderChats(w); } }

  /* ================= #13 composer mic ================= */
  // On while a take pinned to THIS thread is recording (recordingFor() names the thread the take belongs to).
  // While its take records, the mic IS the send button (arrow, recording ring); otherwise it is the mic.
  const SEND_SVG = '<svg class="snd" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  // The thread a window's composer belongs to: its open thread, or a new chat from a channel's box (wizard-ux issue 1258).
  const boxThread = w => w?.thread || (w && A.chanOpen?.(w) ? '__new__' : '');
  // A channel's own box (its pane draws the feed): its model pick is the box's own (A.chanModel), wizard-ux issue 1309.
  // The pane, not its window: a classic window's list pane shows the feed beside a thread open on its right.
  const chanPane = pane => { const pw = H.win(pane); return !!pw && !pw.thread && !!A.chanBox?.(pane); };
  const chanCur = pane => A.chanModel?.(pane) || newModel({}, H.win(pane));
  const paneThread = pane => chanPane(pane) ? '__new__' : boxThread(H.win(A.owner(pane)));
  // A box-mic take from a channel keeps the channel it started in (its Space; '' = General), per window.
  const boxSpace = new Map();
  const micBtn = wid => { if (!H.recordReply) return ''; const sid = boxThread(H.win(wid)), on = !!sid && H.recordingFor?.() === sid; return `<button type="button" class="ch-mic${on ? ' on' : ''}" data-chmic aria-pressed="${on}" aria-label="${on ? 'Send this voice reply' : 'Record a voice reply to this thread'}" title="${on ? 'Send voice reply' : 'Voice reply to this thread'}">${A.MIC_SVG.replace('<svg ', '<svg class="mc" ')}${SEND_SVG}</button>`; };
  /* A recording made from a thread's composer: always delivered to that thread (pinned when recording started),
   * through the durable outbox, which transcribes it and keeps the recording as a voice note. */
  async function sendVoiceTo(wid, sid, blob, files = [], seal = true, route = null, custodyId = null, captureId = null, capturedRunId = undefined, transcript = '', space = undefined) {
    if (!OUTBOX || !blob || !sid) return null;
    const w = H.win(wid), c = ch(wid);
    const isNew = sid === '__new__';
    const s = isNew ? null : LIVE.session(sid);
    const steerRunId = capturedRunId ?? (A.isWorking(s) && s.runId ? s.runId : '');
    // The channel this take started in: carried by the take (survives a reload), else pinned by the box mic's tap.
    const pins = typeof boxSpace !== 'undefined' ? boxSpace : null, pinned = !isNew ? undefined : typeof space === 'string' ? space : pins?.get(wid); pins?.delete(wid);
    // A channel's take: its box's own pick (issue 1309), and the window's New chat pick is left alone.
    // Started in a project's new chat (core/chats-projects.js): filed there, on that project's agent and the chat's own model.
    const pj = (pinned && A.projects?.rec(pinned)) || null;
    const chanTake = isNew && !pj && (typeof pinned === 'string' || (!!A.chanBox?.(wid) && !w?.thread));
    const nm = route || (isNew ? (chanTake ? A.chanModel?.(wid) : c.newModel) || null : null);
    // The thread's composer rides with the recording as ONE message (legacy H4): the words typed or pasted
    // there (a link, say) go before the transcript, its photos and files with the voice note, and the composer
    // empties. seal: the composer taken at the send tap (chats.js takeComposer); true takes it now; false for the
    // later parts of an interrupted take, so nothing goes twice.
    const sealed = seal === true ? A.takeComposer(wid, sid) : seal || { text: '', files: [], done() {}, putBack() {} };
    const all = [...(files || []), ...sealed.files].filter((f, i, a) => f && f.id && a.findIndex(x => x.id === f.id) === i); // no count cap (James, 6 Nov 2026)
    const wasHere = !!w && w.thread === sid;
    // A take pinned to a channel with its route: that route's agent ('' = the main agent), never the agent this window
    // shows by the time it is saved (wizard-ux issue 1312).
    const chanAgent = pj ? A.projects.agentOf(pj) : route && (typeof pinned === 'string' || (isNew && A.projects?.on?.())) ? route.agent || '' : nm?.agent || A.winAgent(w);
    const heldPick = isNew && !chanTake ? c.newModel : undefined; // cleared once saved (wizard-ux issue 2950, chats-send.js)
    follow(wid, true, sid);
    const instructions = H.viewContext(wid, 'a voice reply recorded in this thread');
    // Send and go: a voice reply steps back one level like a typed send (chats.js), on
    // the tap, not after the recording has been written to the phone's storage (a blob commit can take seconds).
    const hold = !isNew ? LIVE.holdSend?.(sid) || null : null;
    const navAtSend = c.readNav;
    const left = w && A.leaveAfterSend?.(wid, sid, isNew, 'voice reply in this thread');
    if (w) A.renderChats(w);
    let it;
    try {
      it = await OUTBOX.enqueue({ captureId, custodyId, sealKey: sealed.key, kind: isNew ? 'new' : 'reply', sessionId: isNew ? '' : sid, steerRunId, text: transcript ? [sealed.text, transcript].filter(Boolean).join('\n\n') : '', typed: sealed.text, audio: blob,
        instructions, files: all.map(f => ({ id: f.id, name: f.name, mime: f.mime, bytes: f.bytes })), ...(sealed.reply ? { reply: sealed.reply } : {}),
        wid: isNew ? wid : (wasHere ? wid : ''), how: 'voice reply in this thread', source: 'chat', ...(typeof pinned === 'string' ? { space: false } : {}), ...(nm ? { model: nm.model, provider: nm.provider, pickedFor: nm.agent || '' } : {}), ...(isNew && chanAgent ? { agent: chanAgent } : {}) });
    } catch (e) { // not saved anywhere: the words and attachments go back, and so does James if he is still on the list
      if (hold) LIVE.releaseSend?.(hold);
      sealed.putBack();
      if (left) left.restore();
      throw e;
    }
    if (heldPick !== undefined && c.newModel === heldPick) c.newModel = null;
    sealed.done(it);
    if (pinned && it?.sessionId) { if (pj) A.spaceMember?.(pinned, it.sessionId, true, it.agent || chanAgent); else A.spaceMember?.(pinned, it.sessionId, true); }
    // The channel box's own mic (General too): the feed brings the owner's post into view (wizard-ux issue 1291).
    if (typeof pinned === 'string' && it?.sessionId) A.chanOwnPost?.(pinned, it.agent || '');
    if (isNew && !left && it?.sessionId && H.win(wid) === w && w.thread === sid && c.readNav === navAtSend) { if (pj) A.openChat(wid, it.sessionId, { keepTrail: true }); else A.openChat(wid, it.sessionId); A.renderChats(w); }
    return it;
  }
  function paintMic(on, sid) {
    H.root().querySelectorAll('[data-chmic]').forEach(b => { const id = b.closest('[data-chats]')?.dataset.chats, x = !!on && !!sid && boxThread(H.win(id)) === sid; b.classList.toggle('on', x); b.setAttribute('aria-pressed', String(x)); b.setAttribute('aria-label', x ? 'Send this voice reply' : 'Record a voice reply to this thread'); });
  }

  /* ================= sheets: model picker, Files ================= */
  let sheet = null; // { type: 'model'|'files', pane, wid, sid, mode, all, list, q, kind }
  let popOff = null;
  function closeSheet() {
    popOff?.(); popOff = null;
    if (!sheet) return false;
    H.root().querySelectorAll('.ch-psheet').forEach(n => n.remove());
    sheet = null; return true;
  }
  function paint(paneId, el) {
    if (!sheet || sheet.pane !== paneId || !el) return;
    popOff?.(); popOff = null;
    el.querySelectorAll('.ch-psheet').forEach(n => n.remove());
    let html = '';
    if (sheet.type === 'model') {
      const opt = { mode: sheet.mode, cur: sheet.cur, all: sheet.all, title: '', agent: sheet.agent || null, priv: sheet.priv || null };
      const r = sheet.pop && M.popHtml ? M.popHtml(opt) : M.sheetHtml(opt);
      sheet.list = r.list; html = r.html;
    } else if (sheet.type === 'files') {
      const tw = H.win(sheet.wid), c = ch(sheet.wid);
      html = F.panelHtml({ q: sheet.q, kind: sheet.kind, attach: !!tw?.thread, picked: (c.files || []).map(f => f.id).filter(Boolean), when: ms => `${A.KIT.time.day(ms)} ${A.KIT.time.clock(ms)}` });
    }
    el.insertAdjacentHTML('beforeend', html.replace('class="ch-sheet ', 'class="ch-sheet ch-psheet '));
    if (sheet.pop) {
      el.classList.add('ch-model-picking');
      placePop(el);
      const list = el.querySelector('.ch-mpop .msheet-list');
      if (list) list.scrollTop = list.scrollHeight; // current models nearest the thumb on open, not on resize
      const events = new AbortController();
      let frame = 0;
      const queue = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; placePop(el); }); };
      const resize = new ResizeObserver(queue);
      [el, el.querySelector('.ch-compose'), el.querySelector('.ch-swrow'), el.querySelector('.ch-head')].filter(Boolean).forEach(n => resize.observe(n));
      window.addEventListener('resize', queue, { signal: events.signal });
      window.addEventListener('scroll', queue, { capture: true, passive: true, signal: events.signal });
      window.visualViewport?.addEventListener('resize', queue, { signal: events.signal });
      window.visualViewport?.addEventListener('scroll', queue, { signal: events.signal });
      popOff = () => {
        events.abort(); resize.disconnect(); cancelAnimationFrame(frame);
        el.classList.remove('ch-model-picking'); el.style.removeProperty('--mpop-input-max');
      };
    }
  }
  // Bound the card to the visible pane ABOVE the entire composer, not its bottom-right label.
  // The native document-scroller's composer is fixed; its overlay must share viewport coordinates.
  function placePop(el) {
    const pop = el.querySelector('.ch-psheet.ch-mpop'), lab = el.querySelector('.ch-mlabel'); if (!pop || !lab) return;
    const pr = pop.getBoundingClientRect(), lr = lab.getBoundingClientRect(); if (!pr.height) return;
    const vv = window.visualViewport;
    const top = Math.max(pr.top, vv?.offsetTop || 0, el.querySelector('.ch-head')?.getBoundingClientRect().bottom || 0) + 8;
    const occlusion = () => ['.ch-compose', '.ch-swrow'].map(s => el.querySelector(s)?.getBoundingClientRect()).filter(r => r?.height);
    const bottomEdge = () => Math.min(pr.bottom, (vv?.offsetTop || 0) + (vv?.height || innerHeight), lab.getBoundingClientRect().top, ...occlusion().map(r => r.top)) - 6;
    // A keyboard plus native dock can leave less than one row above a tall draft. Temporarily
    // scroll the input in a shorter box; keep its value/selection and restore its height on close.
    const ta = el.querySelector('.ch-compose textarea');
    if (ta) {
      const cap = Math.min(140, Math.max(42, Math.floor(ta.getBoundingClientRect().height + bottomEdge() - top - 112)));
      el.style.setProperty('--mpop-input-max', cap + 'px');
    }
    const bottom = bottomEdge();
    const paneRight = Math.min(pr.right, (vv?.offsetLeft || 0) + (vv?.width || innerWidth));
    // Bound the left side too (issue 1539): in a narrow desktop window the card, pinned beside the label, ran past the
    // window's left edge and the window cut off the model names. Slide it right, then narrow it only if it still can't fit.
    const left = Math.max(Number(pr.left) || 0, vv?.offsetLeft || 0) + 8;
    const width = Math.max(0, Math.min(236, paneRight - 8 - left));
    const right = Math.min(paneRight - 8, Math.max(Math.min(paneRight, lr.right + 6) - 8, left + width));
    pop.style.setProperty('--mpop-w', `${width}px`);
    pop.style.setProperty('--mpop-b', `${Math.max(0, pr.bottom - bottom)}px`);
    pop.style.setProperty('--mpop-r', `${Math.max(8, pr.right - right)}px`);
    pop.style.setProperty('--mpop-h', `${Math.max(0, bottom - top)}px`);
  }
  function openSheet(o) {
    A.closeRowSheet(); closeSheet();
    sheet = o; const el = A.elOf(o.pane); paint(o.pane, el); H.overlay?.(true); A.vib(8);
  }
  function openModels(pane, mode, pop) {
    if (!M) return;
    const wid = A.owner(pane), w = H.win(wid), chan = chanPane(pane), sid = paneThread(pane); if (!w || !sid || (!w.thread && mode !== 'new')) return;
    const s = sid === '__new__' ? null : LIVE.session(sid);
    const cur = chan ? chanCur(pane) : mode === 'new' ? newModel(ch(wid), w) : threadModel(s);
    const agent = agentOfWin(w, s);
    // The owner's main Chats also lists the private agents' models (unified Chats); an agent's own Chats does not.
    const priv = !chan && !agent && !A.winAgent(w) && mode !== 'retry' && w.thread && M.privateOptions ? M.privateOptions() : null; // a channel's box stays with its agent
    openSheet({ type: 'model', pane, wid, sid, mode, chan, cur, retryRunId: s?.retryRunId || '', all: false, agent, priv, pop: !!pop && mode !== 'retry' });
    // Revalidate every open; repaint only if visible choices, the connectors' sign-in state (which rows the menu
    // keeps, issue 1561) or the Claude status note changed.
    // WosModels.options is the catalogue array (never a function): compare the fields the sheet shows.
    const rows = list => (Array.isArray(list) ? list : []).map(o => [o.agent, o.provider, o.value, o.name, o.description, !!o.isGlobalDefault]);
    // Model guidance (wizard-os#1629): a list that arrives after the menu opened repaints it too (guideAt; 0 while off).
    const key = () => JSON.stringify([rows(M.options), rows(M.privateOptions?.()), M.claudeNote?.(), ['claude', 'chatgpt', 'tinfoil'].map(id => !!M.connected?.(id)), M.guideAt || 0]);
    const opened = sheet, before = key();
    Promise.all([M.load(M.ready), M.guideLoad?.()]).then(() => {
      if (sheet !== opened || sheet?.type !== 'model' || paneThread(pane) !== opened.sid) return;
      // A fresh default must agree with what Send will use. An explicit draft choice stays pinned.
      const cur = chan ? chanCur(pane) : mode === 'new' ? newModel(ch(wid), w) : threadModel(LIVE.session(opened.sid));
      if (key() !== before || JSON.stringify(sheet.cur) !== JSON.stringify(cur)) { sheet.cur = cur; paint(sheet.pane, A.elOf(sheet.pane)); }
    });
  }
  function openFiles(pane) {
    if (!F) return;
    openSheet({ type: 'files', pane, wid: A.owner(pane), q: '', kind: 'all' });
    F.load().then(() => { if (sheet?.type === 'files') paint(sheet.pane, A.elOf(sheet.pane)); });
  }
  function attachExisting(f) {
    const sh = sheet; if (!sh) return;
    let w = H.win(sh.wid); if (!w) return;
    if (!w.thread) { A.openChat(sh.wid, '__new__'); w = H.win(sh.wid); }
    const c = ch(sh.wid); c.files = c.files || [];
    const had = c.files.findIndex(x => x.id === f.id);
    if (had >= 0) { c.files.splice(had, 1); toast('✕', 'Removed from this message', 1200); }
    else { c.files.push({ id: f.id, name: f.name, mime: f.mime, bytes: f.bytes, key: Math.random().toString(36).slice(2), preview: f.kind === 'image' ? F.media(f).url : '' }); toast('📎', `Attached · ${f.kind === 'voice' ? 'Voice note' : clip(f.name, 32)}`, 1400); }
    A.saveDraft(sh.wid); A.refreshCompose(sh.wid);
    paint(sh.pane, A.elOf(sh.pane));
  }

  /* ================= clicks, scroll, toggles ================= */
  function click(e, id) {
    const t = e.target;
    if (sheet && sheet.pane === id) {
      if (t.closest('[data-ficlose]') || (t.closest('.ch-psheet') && !t.closest('.ch-sheet-b'))) { closeSheet(); return true; }
      if (sheet.type === 'model') {
        if (t.closest('[data-mprivsetup]')) { closeSheet(); window.WosPrivacy?.open?.('setup'); return true; }
        // Sign in with Claude / ChatGPT: the provider's connection app at its sign-in steps (as Welcome opens it).
        const si = t.closest('[data-msignin]'); if (si) { closeSheet(); const app = si.dataset.msignin, path = `/${app}/?connect=1`; if (!window.WizOpenApp?.(app, path)) location.assign(path); return true; }
        if (t.closest('[data-mall]')) { sheet.all = true; paint(id, A.elOf(id)); if (sheet.pop) { const l = A.elOf(id)?.querySelector('.ch-mpop .msheet-list'); if (l) l.scrollTop = 0; } return true; }
        const p = t.closest('[data-mpick]'); if (p) { const o = sheet.list?.[+p.dataset.mpick]; if (o) pickModel(o); return true; }
      }
      if (sheet.type === 'files') {
        const k = t.closest('[data-fikind]'); if (k) { sheet.kind = k.dataset.fikind; paint(id, A.elOf(id)); return true; }
        const op = t.closest('[data-fiopen]'); if (op) { const f = F.get(op.dataset.fiopen); if (f) { const list = f.kind === 'image' ? F.filter(sheet.q, sheet.kind).filter(x => x.kind === 'image') : [f]; A.KIT.viewer.open(list.map(F.media), Math.max(0, list.indexOf(f))); } return true; }
        const at = t.closest('[data-fiattach]'); if (at) { const f = F.get(at.dataset.fiattach); if (f) attachExisting(f); return true; }
      }
      if (t.closest('.ch-psheet')) return true;
    }
    const w = H.win(id);
    if (t.closest('[data-chfiles]')) { openFiles(id); return true; }
    if (t.closest('[data-chmodel]')) { openModels(id, paneThread(id) === '__new__' ? 'new' : 'thread', !!t.closest('.ch-mlabel')); return true; }
    if (t.closest('[data-chlatest]')) { const nb = A.elOf(id)?.querySelector('.ch-msgs'); if (nb) { follow(id, false); } return true; }
    if (t.closest('[data-chmic]')) {
      const sid = boxThread(w); if (!sid || !H.recordReply) return true;
      if (!H.recordingFor?.()) { const sp = sid === '__new__' ? A.chanSpaceOf?.(w) : null; if (typeof sp === 'string') boxSpace.set(id, sp); else boxSpace.delete(id); }
      const r = H.recordReply(id, sid);
      Promise.resolve(r).then(st => { if (st === 'busy') toast('…', 'Finishing the last recording', 1400); });
      return true;
    }
    // Failed thread panel. Signed out: open the provider's connection app in this shell, or the Store on it.
    const rc = t.closest('[data-chreconnect]'); if (rc) { openReconnect(rc.dataset.chreconnect, rc.dataset.installed !== '0', rc.dataset.recoveryRun || ''); return true; }
    const bg = t.closest('[data-background-continue]');
    if (bg) { if (w?.thread) void continueBackground(w.id, w.thread, bg.dataset.backgroundContinue, bg); return true; }
    const bd = t.closest('[data-background-dismiss]');
    if (bd) { if (w?.thread) void dismissBackground(w.id, w.thread, bd.dataset.backgroundDismiss, bd); return true; }
    // Failed thread panel
    if (t.closest('[data-mregen]') && w?.thread) { regenerateThread(id, w.thread); return true; }
    if (t.closest('[data-chretry]') && w?.thread) { retryThread(id, w.thread); return true; }
    if (t.closest('[data-chretrymodel]') && w?.thread) { openModels(id, 'retry'); if (sheet) sheet.mode = 'retry'; paint(id, A.elOf(id)); return true; }
    if (t.closest('[data-chdismiss]') && w?.thread) { dismissThread(id, w.thread); return true; }
    // Errors section
    const er = t.closest('[data-errretry]'); if (er) { retryThread(A.owner(id), er.dataset.errretry); return true; }
    const ed = t.closest('[data-errdismiss]'); if (ed) { dismissThread(id, ed.dataset.errdismiss); return true; }
    const ar = t.closest('[data-attretry]'); if (ar) { E.retryAttention(ar.dataset.attretry).then(ok => toast(ok ? '↻' : '!', ok ? 'Retrying' : 'Couldn’t retry · try again', ok ? 1400 : 2400)); return true; }
    const ad = t.closest('[data-attdismiss]'); if (ad) { E.dismissAttention(ad.dataset.attdismiss).then(ok => toast(ok ? '✓' : '!', ok ? 'Dismissed' : 'Couldn’t dismiss · try again', ok ? 1400 : 2400)); return true; }
    const od = t.closest('[data-obdismiss]'); if (od) {
      const oid = od.dataset.obdismiss;
      if (confirmDel.id === oid && Date.now() - confirmDel.at < 4000) { if (od.disabled) return true; od.disabled = true; od.textContent = 'Deleting…'; confirmDel = { id: '', at: 0 }; OUTBOX.remove(oid).then(ok => { rerenderLists(); toast(ok ? '✕' : '!', ok ? 'Recording deleted' : 'Deletion not saved · keep Wizard open', 2400); }, () => { od.disabled = false; od.textContent = 'Delete'; toast('!', 'Deletion not saved · original kept', 2400); }); }
      else { confirmDel = { id: oid, at: Date.now() }; rerenderLists(); setTimeout(() => { if (confirmDel.id === oid) { confirmDel = { id: '', at: 0 }; rerenderLists(); } }, 4100); }
      return true;
    }
    return false;
  }
  function bind(root) {
    const contact = e => {
      const nb = e.target.closest?.('[data-chats]')?.querySelector('.ch-msgs');
      if (!onScreen(nb)) return;
      const c = ch(nb.closest('[data-chats]').dataset.chats); placed.delete(scrollBox(nb));
      c.placeTouching = e.type === 'touchstart' || e.type === 'touchmove'; c.placeUserAt = Date.now();
    };
    ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel'].forEach(e => root.addEventListener(e, contact, { capture: true, passive: true }));
    root.addEventListener('scroll', e => { const t = e.target; if (t && t.classList && t.classList.contains('ch-msgs')) onScroll(t); }, true);
    root.addEventListener('toggle', e => {
      const d = e.target; if (!d || !d.matches || !d.matches('details[data-wk]')) return;
      const id = d.closest('[data-chats]')?.dataset.chats; if (!id) return;
      const c = ch(id); c.wkOpen = c.wkOpen || new Set();
      if (d.open) c.wkOpen.add(d.dataset.wk); else c.wkOpen.delete(d.dataset.wk);
    }, true);
    root.addEventListener('input', e => {
      if (!e.target.matches('[data-fiq]') || !sheet || sheet.type !== 'files') return;
      sheet.q = e.target.value; const el = A.elOf(sheet.pane); paint(sheet.pane, el);
      const inp = el?.querySelector('[data-fiq]'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
  }
  // back: the open steps back into a thread he left (threadBack), so its reading place wins (issue 1653).
  // row: the window's own row for sid (chanSeenRow), when it is not the id-only LIVE.session(sid) one (issue 3115).
  // A Chats list pane (the desktop's id::list, the AI apps id::side) opens its thread in the window it belongs to, so the
  // open resets that window's placement (issue 1882: a reopen from the list pane kept the old placement, and the fresh box
  // at the top was saved over his place).
  const opened = (wid, sid, back = false, row = null) => { wid = A.owner ? A.owner(wid) : wid; const c = ch(wid), s = sid && sid !== '__new__' ? LIVE.session(sid) : null; c.unreadOpen = s && LIVE.isNew(s) ? sid : ''; const own = row && typeof row === 'object' ? row : s; c.unreadLatest = own && LIVE.isNew(own) ? sid : ''; c.posFor = ''; c.backTo = back && sid !== '__new__' ? sid : ''; if (sid !== '__new__') c.newModel = null; if (sheet && A.owner(sheet.pane) === wid && sheet.type === 'model') closeSheet(); };
  const holds = id => !!sheet && sheet.pane === id;
  // The thread this window reopened at a kept mid-thread reading place (position), so no landing may move him off it.
  const keptPlace = wid => { const w = H.win(wid), c = w && ch(wid); return c && w.thread && c.keptFor === w.thread && c.posFor === w.thread ? w.thread : ''; };
  async function tweakModels(wid) {
    const w = H.win(wid); if (!w) return [];
    await M.load(); const s = w.thread && w.thread !== '__new__' ? LIVE.session(w.thread) : null;
    const agent = agentOfWin(w, s), cur = s ? threadModel(s) : newModel(ch(wid), w);
    if (agent) return agent.missing ? [] : window.WosAgents.modelOptions(agent);
    return M.visible(cur?.model || '', cur?.provider || '').concat(!w.agent ? M.privateOptions() : []);
  }
  async function tweakModel(wid, choice, alive = () => true) {
    const w = H.win(wid); if (!w) return null;
    const sid = w.thread && w.thread !== '__new__' ? w.thread : '';
    if (!choice) return M.snapshot(sid, sid ? null : newModel(ch(wid), w), sid ? '' : A.winAgent(w));
    const target = w.thread, session = sid ? LIVE.session(sid) : null;
    const sameTarget = () => alive() && H.win(wid) === w && w.thread === target && (!sid || LIVE.session(sid) === session);
    const options = await tweakModels(wid);
    if (!sameTarget()) return null;
    const m = options.find(x => x.value === choice.id && x.provider === choice.provider && (x.agent || '') === (choice.agent || ''));
    if (!m) throw new Error('That model is unavailable');
    await pickModel(m, { wid, sid, alive: sameTarget, mode: sid ? 'thread' : 'new' });
    return sameTarget() ? tweakModel(wid) : null;
  }
  return { tweakModels, tweakModel, position, capture, resume, reflow, follow, restore, anchorOf, landAt, latestBtn, filesBtn, workHtml, modelChip, modelLabel, modelSwitch: (w, s) => M?.ours?.() ? modelSwitch(w, s) : '', ensureModels, failureHtml, failCard, signedOutFail, errorsFilter, errorRow, errorsExtra, micBtn, sendVoiceTo, paintMic,
    paint, closeSheet, sheetOpen: () => !!sheet, click, bind, opened, holds, keptPlace, openFiles, openModels, retryThread, FOLDER_SVG, RP, newModel: c => c.newModel || null };
};
