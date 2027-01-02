/* Wizard UX core: Chats › row actions: the actions sheet shared by threads, alerts and channel lines, and what its
 * buttons do on a thread or a folded alert row. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.rowacts = function ({ ACT, actRestore, actUndo, attOf, BOOM, ch, CH, closeRowSheet, followUpActive, H, keepThreadOpen, leaveFinishedThread, LIVE, markDone, notifAct, openChannelSheet, openRecSheet, openRowSheet, owner, paintListsNow, rowOf, sentSends, sentSheet, threadBack, toast, vib, W }) {
  let renderChats; // late-bound: chats.js declares these after the call, see bindLate
  // Esc and Back close it like Cancel: one owner in the shared Back registry (chats-bind registerBack 'archive-ask').
  (window.WizCore = window.WizCore || {}).archiveAsk = { sheet: () => (askSheet?.open ? askSheet : null), close: () => { try { askSheet?.close(); } catch (_) {} } };
  async function threadAct(wid, sid, a) {
    wid = owner(wid);
    const s = rowOf(wid, sid); if (sid === '__new__') { notifAct(wid, a); return; } if (a === 'markdone') { markDone(wid, sid); return; } if (!s || !ACT[a]) return;
    // A 4th argument (read from arguments: tests pin this function's three-parameter head): { source, undo, sure }.
    const opt = arguments[3] && typeof arguments[3] === 'object' ? arguments[3] : {};
    // Archive for now (wizard-ux issue 2719, on for everyone): work still underway owes a result that
    // brings the chat back, so it archives without the "Archive anyway?" stop and never tells the agent it is done.
    const forNow = a === 'done' && !!globalThis.WizCore?.contextActions?.underway?.(s);
    if ((a === 'done' || a === 'file') && !opt.sure && !forNow && typeof opt.undo !== 'function' && openAsk(s) && askArchive(s, () => threadAct(wid, sid, a, { ...opt, sure: true }))) return;
    const w = W[wid];
    vib(8);
    if (a === 'unread') {
      closeRowSheet();
      // Hold an open reader's explicit unread marker until navigation; its live repaint must not consume it.
      for (const id of Object.keys(CH)) {
        const x = W[id]; if (!x || x.thread !== sid) continue;
        if (keepThreadOpen()) ch(id).unreadHold = { sid, nav: ch(id).readNav };
        else threadBack(x);
      }
      const write = LIVE.markUnread(sid); paintListsNow();
      const ok = await write;
      toast(ok ? '●' : '!', ok ? 'Marked unread' : 'Couldn’t mark unread', ok ? 1600 : 3200);
      for (const id of Object.keys(CH)) { const x = W[id]; if (x) renderChats(x); } H.changed?.();
      return;
    }
    if (a === 'stop_watch') {
      closeRowSheet();
      const ok = await LIVE.stopWatching(sid, LIVE.ownerOf ? LIVE.ownerOf(s) : undefined);
      toast(ok ? '◉' : '!', ok ? 'Stopped watching' : 'Couldn’t stop watching', ok ? 1600 : 3200);
      for (const id of Object.keys(CH)) { const x = W[id]; if (x) renderChats(x); } H.changed?.();
      return;
    }
    if (a === 'snooze' && window.WosSkinHost?.action('snooze', { sessionId: sid })) return;
    // One-tap Snooze (on for everyone, humanitylabs-org/wizard-ux#2665): no picker; the thread waits at the bottom of the
    // list it lives in until restored or replied (docs/snooze-last.md). An archived thread is restored first.
    if (a === 'snooze') { const B = BOOM(); if (B?.someday) Promise.resolve().then(() => B.someday({ sessionId: sid, restore: true })).catch(e => toast('!', e?.message || 'Couldn’t snooze', 3200)); else toast('!', 'Snooze is still loading', 1600); return; }
    // Archive of the open thread: desktop opens the next chat in the drawn list, the phone returns to the chats list
    // (James, 7 Nov 2026); Snooze lands the same way through the same helper.
    // Archive on a thread still working (wizard-ux issue 1997) never stops its run; the reply brings it back to Inbox.
    // The toast says plain Archived (issue 2063, on for everyone: Archive always holds, never comes back on its own).
    if (a === 'done' && w?.thread === sid) leaveFinishedThread(w, sid);
    else if (!keepThreadOpen() && a !== 'restore' && w && w.thread === sid) threadBack(w);
    const msg = { done: ['✓', followUpActive(s) ? 'Archived · still watching' : forNow ? 'Archived for now · back with the result' : 'Archived'], file: ['▤', 'Filing…'], restore: ['↺', 'Restored to Work'] }[a];
    // With Channels on, an archive offers Undo for about five seconds (issue 1336), in place of the plain toast. Undo
    // waits for the archive's own write to settle (a restore while it is in flight is refused as busy), then restores.
    let archiving = null;
    // Mark done's archive (issue 2166): its Undo also takes the done mark back (a 4th argument { undo }), so Needs you
    // returns. Read from arguments: tests pin this function's three-parameter head.
    const doneUndo = typeof opt.undo === 'function' ? opt.undo : null;
    // The Undo takes the row's own slot in the list while that row is on screen (wizard-ux issue 2595, core/chats-undo.js).
    const rowSel = `[data-chopen="${globalThis.CSS?.escape ? CSS.escape(sid) : sid}"]`;
    if (!(a === 'done' && typeof actUndo === 'function' && actUndo(msg[1], () => { try { doneUndo?.(); } catch (_) {} return actRestore(sid, archiving); }, { sel: rowSel, title: s.title || '', wid })))
      toast(msg[0], msg[1], 1600);
    // Same frame as the tap (James, 7 Nov 2026, reported again): LIVE patches its list synchronously and only then awaits
    // the write, so start it, paint every list now (open sheet / swipe / long-press holds must not defer it), reconcile after.
    const source = typeof opt.source === 'string' ? opt.source : '';
    const write = a === 'done' ? LIVE.archive(sid, source || forNow ? { ...(source ? { source } : {}), ...(forNow ? { forNow } : {}) } : undefined) : a === 'file' ? LIVE.archive(sid, { file: true }) : LIVE.restore(sid, source ? { source } : undefined); archiving = write;
    paintListsNow();
    const ok = await write;
    if (ok && a === 'file') toast('▤', 'Filed in Archive', 1800);
    if (!ok) toast('!', { done: 'Couldn’t archive · thread restored', file: 'Couldn’t close & file · thread restored', restore: 'Couldn’t restore · thread kept where it was' }[a], 3200);
    for (const id of Object.keys(CH)) { const x = W[id]; if (x) renderChats(x); } H.changed?.();
  }
  /* Archive asks first when the chat waits on the owner (wizard-ux issue 2179; James, 30 Nov 2026: "I feel like threads
   * are being silently archived or hidden from me"). An open ask: a pending approval, or a status line of needs_you or
   * check the owner hasn't marked done (attOf, the row's own rule). Archive or Close & file of such a chat, from any
   * surface (header, ⌥E, the Inbox row's icon, the row menu, a swipe, the layouts' rows), opens one small sheet
   * "This is waiting on you. Archive anyway?" with Cancel focused, so a stray Enter archives nothing. A finished chat
   * archives at once, as before; Mark done's own archive (it clears the ask first) never asks. A shell sheet, not
   * window.confirm, so the Mac app and Android show it the same (the os-update sheets' look, update-banner.css). */
  const openAsk = s => !!s && !s.archived && (['waiting_for_approval', 'unknown'].includes(s.status) || ['needs_you', 'check'].includes((typeof attOf === 'function' ? attOf(s) : s.attention)?.state));
  let askSheet = null;
  function askArchive(s, yes) {
    if (typeof document === 'undefined' || !document.createElement) return false;
    if (askSheet) { try { askSheet.close(); } catch (_) {} }
    const d = document.createElement('dialog');
    d.className = 'wz-sheet osu-sheet ch-archask';
    d.setAttribute('aria-label', 'Archive this chat?');
    d.innerHTML = '<h2>This is waiting on you. Archive anyway?</h2><p class="osu-sheet-p"></p><div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-archask="no">Cancel</button><button type="button" class="wz-button" data-archask="yes">Archive anyway</button></div>';
    d.querySelector('.osu-sheet-p').textContent = String(s.title || 'This chat');
    let chose = '';
    d.addEventListener('click', e => { const b = e.target.closest?.('[data-archask]'); if (!b) return; chose = b.dataset.archask; d.close(); });
    d.addEventListener('close', () => { if (askSheet === d) askSheet = null; d.remove(); if (chose === 'yes') yes(); });
    document.body.appendChild(d); askSheet = d;
    if (window.WzSheet?.open) window.WzSheet.open(d); else d.showModal?.();
    d.querySelector('[data-archask="no"]')?.focus?.();
    return true;
  }
  /* Threads and alerts share one actions sheet, dismissal and gesture ownership. */
  // A Sent row whose thread isn't loaded yet (wizard-ux issues 1814, 1880) is a row too: its sheet holds the corrections.
  // A waiting task's row with slim rows (wizard-ux issue 2225: no Archive button) holds its record's Archive.
  const ROW_MENU = '.ch-list [data-chopen], .ch-list .ch-notif-row[data-chnotif], .ch-list [data-chchan], .ch-list [data-chsent], .ch-list [data-chibrecrow], .ch-pjside [data-pjhold]';
  // A chat in a project's Threads (data-pjhold, wizard-ux issues 3350, 3384) is a thread row by another name.
  const rowSid = row => row?.dataset.chopen || row?.dataset.pjthread;
  const threadSheet = (wid, row) => { openRowSheet(wid, rowSid(row), row?.dataset.chnotif); if (row?.dataset.pjthread && chatVars.rowSheet) { chatVars.rowSheet.trigger = row; if (document.documentElement.dataset.shell === 'desktop') projectSheet(wid, chatVars.rowSheet); } };
  /* On the desktop a project's page is one pane beside others (wizard-ux issue 3384): its chats' menu stands over the panel
   * they are listed in (tweak.css), and a press anywhere else in the shell only closes it. That press is taken whole, so it
   * opens or presses nothing under it. A press inside an app's frame shows only as the shell losing focus to it. */
  function projectSheet(wid, rs) {
    const sheet = track.querySelector(`[data-chats="${wid}"] > .ch-sheet`); if (!sheet) return;
    sheet.classList.add('ch-pjmenu');
    const off = new AbortController(), opts = { capture: true, signal: off.signal }; let taken = false;
    const take = e => {
      if (taken ? e.type === 'pointerdown' : chatVars.rowSheet !== rs) { off.abort(); return; }
      if (!taken && (e.type !== 'pointerdown' || sheet.contains(e.target))) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!taken) { taken = true; closeRowSheet(); } else if (e.type === 'pointerup') setTimeout(() => off.abort(), 50); // (its click comes right after)
    };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu']) window.addEventListener(type, take, opts);
    window.addEventListener('blur', () => setTimeout(() => { if (chatVars.rowSheet === rs && document.activeElement?.tagName === 'IFRAME') { rs.trigger = null; closeRowSheet(); } }, 0), opts);
  }
  // A channel line opens the channel sheet; every other row its thread or alert sheet.
  // A thread row in Sent (wizard-ux issue 1880) opens the thread's own sheet plus its sends.
  const rowMenu = (wid, row) => row?.dataset.chibrecrow ? openRecSheet?.(wid, row.dataset.chibrecrow, row) : row?.dataset.chchan ? openChannelSheet(wid, row.dataset.chchan, row) : row?.dataset.chsent ? sentSheet?.(wid, row.dataset.chsent) : (openRowSheet(wid, row?.dataset.chopen, row?.dataset.chnotif), row?.dataset.chsentthread ? sentSends?.(wid, row.dataset.chsentthread) : undefined);
  const NOTE_ACT = { done: ACT.done, snooze: { ...ACT.snooze, label: 'Snooze' }, unread: ACT.unread };
  // On a folded row (several from one app) every action covers the whole fold.
  async function noteRowAct(nid, a, ids) {
    const it = window.WosBell?.item?.(nid);
    if (!it || it.archived || !NOTE_ACT[a]) return;
    vib(8);
    ids = ids && ids.length ? ids : [nid];
    // The Notifications app has read / archived, not a separate done or flag state.
    // Archive marks the alert read and takes it out of Ready; Snooze marks it read and keeps it (the snoozed tail).
    // Where its Undo goes (wizard-ux issue 2595): the alert row's slot, read before the row leaves the list.
    const place = a === 'done' ? window.WizCore?.chatsUndo?.place?.(`[data-chnotif="${globalThis.CSS?.escape ? CSS.escape(nid) : nid}"]`) : null;
    const write = window.WosBell.mark(ids, a === 'unread' ? { read: false } : a === 'snooze' ? { read: true } : { read: true, archived: true });
    paintListsNow(); // mark() patches its items synchronously; the list follows on this frame, not on the 60 ms watcher
    const ok = await write;
    const many = ids.length > 1 ? `${ids.length} ` : '';
    // Archive offers Undo with Channels on (issue 1336): the alerts come back unarchived, still read.
    if (ok && a === 'done' && typeof actUndo === 'function' && actUndo(many ? `${ids.length} done` : 'Done', () => { void window.WosBell.mark(ids, { archived: false }); paintListsNow(); }, { place, title: many ? '' : it.title || '' })) return;
    toast(ok ? '✓' : '!', ok ? (a === 'unread' ? `${many}Marked unread` : a === 'snooze' ? `${many}Snoozed` : many ? `${ids.length} done` : 'Done') : 'Couldn’t save · restored', ok ? 1600 : 3200);
  }
  return { NOTE_ACT, noteRowAct, ROW_MENU, rowMenu, threadAct, bindLate: v => { if ('renderChats' in v) renderChats = v.renderChats; } };
};
