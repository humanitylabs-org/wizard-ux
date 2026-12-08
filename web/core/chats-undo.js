/* Wizard UX core: Chats › the one Undo after an archive (restore the thread where it was), and the names of a
 * channel's read marks. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.undo = function ({ esc, LIVE, paintListsNow, toast, vib }) {
  /* The one Undo after an archive (issue 1336: "if the user archives something accidentally, how will they find it
   * quickly"): from any surface that archives a thread (row menus, swipe, the thread's own button, Mark done, the
   * alerts' done, the AI apps sidebar); Undo restores it, and the list's own order puts it back where it was. Opaque.
   * It covers nothing (wizard-ux issue 2595; James, 8 Dec 2026: "it blocks the inbox and sent tabs, so I can't
   * navigate those until that disappears"), and it is never a row of the list (wizard-ux issue 2625; James, 9 Dec
   * 2026: "I think it's better at the bottom of the screen. Just do it above the inbox and sent tabs"): every time a
   * pill docked inside its Chats window, right above that window's tab bar (Inbox · Sent), else above the window's
   * bottom edge; re-measured after each paint of that window's list (core/chats-listpaint.js calls undoPainted). It
   * goes after ACT_UNDO_MS, on a tap on a chat or a tab (that tap goes through), or with the next archive.
   * opt: { sel, title, wid }: sel a selector of the row in a list; or opt.place, undoPlace(sel) taken before the row
   * left the list.
   * A sideways swipe puts it away at once (wizard-ux issue 2596; the shared gesture in core/swipe-away.js): the
   * archive stands, and a finger resting on it pauses its timer. Never up or down (the tab bar and the dock are
   * there). */
  const ACT_UNDO_MS = 5000;
  const SWIPE = window.WizCore?.swipeAway || null;
  // The attributes that name a row in every Chats list.
  const ROW_KEYS = ['data-chopen', 'data-chnotif', 'data-chibrecrow', 'data-chsent', 'data-chchan'], ROW_SEL = ROW_KEYS.map(a => `[${a}]`).join(',');
  // The tab bar: the classic .ch-tabbar, or the Inbox · Sent pills (.ch-pbar) inside their dock (.ch-pdock is the taller
  // scrim behind them; measured only when it holds no pills), so the pill sits 8 px over the tabs themselves.
  const AWAY = `[data-chtab], [data-chpill], [data-chtgarch], ${ROW_SEL}`, BARS = '.ch-tabbar, .ch-pdock > .ch-pbar, .ch-pdock';
  const actUndoT = SWIPE?.timer() || (() => { let t = 0; return { set: (f, ms) => { clearTimeout(t); t = setTimeout(f, ms); }, clear: () => clearTimeout(t), hold() {} }; })();
  let actUndoEl = null, cur = null, bound = false;
  const shown = n => { if (!n || !n.isConnected) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== 'hidden'; };
  const css = v => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(v)) : String(v).replace(/["\\]/g, '\\$&'));
  const hostOf = wid => (wid ? document.querySelector(`[data-chats="${css(wid)}"]`) : null);
  // The row's selector and the Chats window its list is in (the one shown, when several lists have it).
  function undoPlace(sel) {
    if (!sel || typeof document.querySelectorAll !== 'function') return null;
    let row = null;
    for (const n of document.querySelectorAll(`.ch-list ${sel}`)) if (!n.closest('.ch-thread') && (!row || (shown(n) && !shown(row)))) row = n;
    return row ? { sel, wid: row.closest('[data-chats]')?.dataset.chats || '' } : null;
  }
  function drop() { actUndoT.clear(); actUndoEl?.remove(); actUndoEl = null; cur = null; }
  // Docked inside its Chats window, right above that window's tab bar (else its bottom edge), so it covers no tab and
  // no other window. No Chats window on screen: the old free place over the screen's bottom.
  function dock() {
    const el = actUndoEl, host = hostOf(cur.place?.wid || cur.wid), box = shown(host) ? host.closest('.win') || host : null;
    if (!box) { el.className = 'ch-undo ch-undo-free'; if (el.hasAttribute?.('style')) el.removeAttribute('style'); if (el.parentElement !== document.body) document.body.append(el); return; }
    el.className = 'ch-undo ch-undo-dock';
    const bar = [...host.querySelectorAll(BARS)].filter(n => shown(n) && !(n.matches('.ch-pdock') && [...n.children].some(c => c.matches('.ch-pbar') && shown(c)))).map(n => n.getBoundingClientRect().top).sort((a, b) => a - b)[0];
    const r = box.getBoundingClientRect(), edge = Math.min(r.bottom, bar ?? r.bottom), inBox = getComputedStyle(box).position !== 'static';
    // (a window that is no positioned box: fixed at the same spot, in the window's own left/right)
    const at = inBox ? `bottom:${Math.round(r.bottom - edge + 8)}px` : `position:fixed;bottom:${Math.round(innerHeight - edge + 8)}px;left:${Math.round(r.left + r.width / 2)}px`;
    if (el.parentElement !== (inBox ? box : document.body)) (inBox ? box : document.body).append(el);
    el.setAttribute('style', `${at};max-width:${Math.max(120, Math.round(r.width - 32))}px`);
  }
  // After each paint of a Chats list: the row is back (its archive failed and was put back, or it came back another
  // way): nothing left to undo. Else the pill follows that window's tab bar (a thread closed, the window resized).
  function undoPainted(wid, el) {
    if (!cur || !actUndoEl) return;
    const p = cur.place, mine = !!p && (!p.wid || p.wid === wid);
    if (mine && el?.querySelector?.(`.ch-list ${p.sel}`)) { drop(); return; }
    dock();
  }
  // A tap on a tab or on any chat never waits on it (nothing covers them): it goes with that tap, which goes through.
  function bindAway() {
    if (bound || typeof document.addEventListener !== 'function') return; bound = true;
    document.addEventListener('click', e => { if (actUndoEl && !actUndoEl.contains(e.target) && e.target.closest?.(AWAY)) drop(); }, true);
  }
  function actUndo(label, undo, opt = {}) {
    if (typeof document.createElement !== 'function' || !document.body) return false;
    drop();
    const place = opt.place || (opt.sel ? undoPlace(opt.sel) : null);
    const el = document.createElement('div'); el.className = 'ch-undo'; el.setAttribute('role', 'status');
    el.setAttribute('data-morph-key', 'ch-undo'); // (keyed: a repaint never reuses it for a node of its own)
    el.innerHTML = `<span>${esc(opt.title ? `${label} · ${opt.title}` : label)}</span><button type="button" data-chundo>Undo</button>`;
    el.querySelector('[data-chundo]').addEventListener('click', () => { if (actUndoEl === el) drop(); else el.remove(); vib(8); undo(); });
    SWIPE?.(el, { x: true, y: 'none', onHold: on => { if (actUndoEl === el) actUndoT.hold(on); },
      onDismiss: () => { if (actUndoEl === el) actUndoT.clear(); el.style.pointerEvents = 'none'; setTimeout(() => { if (actUndoEl === el) drop(); else el.remove(); }, 160); } });
    actUndoEl = el; cur = { place, wid: opt.wid || '' };
    bindAway();
    dock();
    actUndoT.set(() => { if (actUndoEl === el) drop(); else el.remove(); }, ACT_UNDO_MS);
    return true;
  }
  // Undo of a thread's archive: after that archive's write settled (pending: its promise), the restore, then every list.
  async function actRestore(sid, pending) {
    await Promise.resolve(pending).catch(() => {});
    const ok = await LIVE.restore(sid, { source: 'undo' });
    if (!ok) toast('!', 'Couldn’t undo · still archived', 3200);
    paintListsNow();
    return ok;
  }
  /* A channel's read watermark (wizard-ux issue 1316, which supersedes the opening place and New line of 1263 and 1269;
   * James, 12 Nov 2026: "Just track their scroll position in the channel as what they have read. If they've scrolled
   * to the bottom of the channel, mark the whole thing as read"). Slack's model: each channel keeps the newest activity
   * time (chanAt: a post's start or its latest reply) the owner has scrolled past in its feed; the end of the feed is
   * all of it. A post is new for the channel only when it changed after the mark. That alone places the opening and
   * the New line and makes the channel's line bold. A reply never opened keeps its own "● New reply" words
   * (chanUnread), passive only: it never moves the opening, the line or the channel's state.
   * The mark lives on this device (localStorage). A channel never read here counts as read up to when this device first
   * kept marks (since), so nothing old comes back as new. A move forward is written at most once per CHAN_READ_MS.
   * With Channels on (the read point had its own switch until wizard-ux issue 1358; wizard-agent-service issue 471) the marks are also
   * kept on the box (LIVE.chanReads, /wizard/v1/channels/read), so every device of the owner reads the newer of its
   * own mark and the box's: reading a channel to the bottom on the desktop clears it on the phone. */
  const CHAN_READ_KEY = 'wos.chats.channel-read.v1', CHAN_READ_MAX = 300, CHAN_READ_MS = 2000, CHAN_READ_UP_MS = 30e3, chanActs = {};
  // core/chats-listpaint.js and the alerts' archive (core/chats-rowacts.js) read these here (that renderer is also run cut out of its file by tests).
  const WC = window.WizCore = window.WizCore || {}; // (tests run this factory in a window without WizCore)
  WC.chatsUndo = Object.assign(WC.chatsUndo || {}, { painted: undoPainted, place: undoPlace });
  return { actRestore, actUndo, undoPlace, CHAN_READ_KEY, CHAN_READ_MAX, CHAN_READ_MS, CHAN_READ_UP_MS, chanActs };
};
