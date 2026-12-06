/* Wizard UX core: Chats › shell events the list follows (skin switch, pins, drafts storage full, Snooze and
 * Boomerang), the after-action setting, the Auto-archive picker and the Working order. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.events = function ({ attOf, ch, CH, deferredOf, H, holdList, isWorking, leaveFinishedThread, LIVE, renderThreadNow, toast, topicOn, W }) {
  let renderChats, snoozeLast; // late-bound: chats.js declares these after the call, see bindLate
  // Switching to or from Novairecito swaps topic emojis and status icons without a reload.
  if (typeof MutationObserver === 'function') {
    let wasTopic = topicOn();
    new MutationObserver(() => { const on = topicOn(); if (on === wasTopic) return; wasTopic = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] });
    // One reply card (wizard-ux issue 2064): an open thread repaints when its switch turns on or off, also when the
    // switch is applied after the thread first painted. Reply buttons on the folded reply (wizard-os issue 1071, switch
    // wizard/reply-card-buttons) repaint the same way.
    const cardOn = () => { try { const t = (document.documentElement.dataset.tweaks || '').split(' '); return `${t.includes('wizard/reply-card')}${t.includes('wizard/reply-card-buttons')}${t.includes('wizard/reply-card-swap')}`; } catch (_) { return ''; } };
    let wasCard = cardOn();
    new MutationObserver(() => { const on = cardOn(); if (on === wasCard) return; wasCard = on; for (const id of Object.keys(CH)) if (W[id]?.thread && W[id].thread !== '__new__') renderThreadNow(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // TG style list header (wizard-ux issue 2082, switch wizard/tg-list-header): the lists repaint when it turns on or off.
    const tghOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/tg-list-header'); } catch (_) { return false; } };
    let wasTgh = tghOn();
    new MutationObserver(() => { const on = tghOn(); if (on === wasTgh) return; wasTgh = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Inbox once (wizard-ux issue 2121, switch wizard/inbox-once with wizard/top-tabs): every list (any tab, also an
    // empty one) repaints its title and Inbox section row when it takes effect or stops.
    const onceOn = () => { try { const t = (document.documentElement.dataset.tweaks || '').split(' '); return t.includes('wizard/inbox-once') && t.includes('wizard/top-tabs'); } catch (_) { return false; } };
    let wasOnce = onceOn();
    new MutationObserver(() => { const on = onceOn(); if (on === wasOnce) return; wasOnce = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Tags only once you add one (wizard-os issue 1145, switch wizard/tags-when-added): every list hides or shows its Tags
    // tab the moment the switch flips.
    const taOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/tags-when-added'); } catch (_) { return false; } };
    let wasTa = taOn();
    new MutationObserver(() => { const on = taOn(); if (on === wasTa) return; wasTa = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Search behind a small icon (wizard-os issue 1113, switch wizard/search-icon): every list hides or shows its search
    // row at once.
    const spOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/search-icon'); } catch (_) { return false; } };
    let wasSp = spOn();
    new MutationObserver(() => { const on = spOn(); if (on === wasSp) return; wasSp = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Plain plus on New chat (wizard-ux issue 2502, switch wizard/new-chat-plus): every list redraws its New chat button
    // the moment the switch flips.
    const npOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/new-chat-plus'); } catch (_) { return false; } };
    let wasNp = npOn();
    new MutationObserver(() => { const on = npOn(); if (on === wasNp) return; wasNp = on; for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // AI and Humans in the phone bar (wizard-ux issue 2163, switch wizard/phone-chat-bar): every list takes or drops the
    // one fitted row the moment the switch flips (or the shell changes).
    const pbOn = () => !!window.WizCore?.rowFit?.on?.();
    let wasPb = pbOn();
    new MutationObserver(() => { const on = pbOn(); if (on === wasPb) return; wasPb = on; window.WizCore?.rowFit?.close?.(); for (const id of Object.keys(CH)) if (W[id] && !W[id].thread) renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks', 'data-shell'] });
    // Twin chats (wizard-ux issue 2160, switch wizard/twin-chats): a list repaints its one-row header and the window's
    // AI chats name the moment the switch flips, and an open chat its window's name (AI chats, or the agent's).
    const twinOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/twin-chats'); } catch (_) { return false; } };
    let wasTwin = twinOn();
    new MutationObserver(() => { const on = twinOn(); if (on === wasTwin) return; wasTwin = on; for (const id of Object.keys(CH)) if (W[id] && W[id].thread !== '__new__') renderChats(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Apps the agent built (switch wizard/agent-build-previews): an open chat shows or drops its preview rows and the
    // reply's build link the moment the switch flips.
    let wasPv = !!window.WizCore?.previewsOn?.();
    new MutationObserver(() => { const on = !!window.WizCore?.previewsOn?.(); if (on === wasPv) return; wasPv = on; for (const id of Object.keys(CH)) if (W[id]?.thread && W[id].thread !== '__new__') renderThreadNow(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
    // Archive and Snooze in the header (wizard-ux issue 2080): an open chat or alert moves its buttons the moment the
    // switch turns on or off.
    let wasHead = !!window.WizCore?.headActsOn?.();
    new MutationObserver(() => { const on = !!window.WizCore?.headActsOn?.(); if (on === wasHead) return; wasHead = on; for (const id of Object.keys(CH)) if (W[id]?.thread) renderThreadNow(W[id]); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
  }
  // A pin changed here, on another tab, or on another device (pulled through the shared preferences).
  // The device refused to store drafts (storage full): say so, the words stay in the box on screen (issue 1444).
  window.addEventListener('wos:drafts-unsaved', () => toast('!', 'Couldn’t save your draft on this device · storage is full, keep this box open or send it', 4200));
  window.addEventListener('wos:chat-pins', () => { for (const id of Object.keys(CH)) { const w = W[id]; if (w && !w.thread && !holdList(id)) renderChats(w); } });
  // The Snooze toast carries the return time. After-actions (keepThreadOpen) governs send, unread, restore and filing;
  // Archive and Snooze share leaveFinishedThread instead.
  const keepThreadOpen = () => H.keepThreadOpen || window.WizConfig?.chatAfterAction?.() !== 'list';
  window.addEventListener('wos:boomerang-set', e => {
    toast('◷', e.detail.label, 3200);
    leaveSnoozed(e.detail.session);
  });
  window.addEventListener('wos:snooze-someday', e => {
    if (!e.detail.quiet) leaveSnoozed(e.detail.session); // a timed Snooze already left the thread on wos:boomerang-set
    if (!e.detail.quiet) toast('◷', snoozeLast() ? 'Snoozed · bottom of Ready' : 'Snoozed · out of your list', 2400); H.changed?.();
  });
  // Snooze of an open thread lands exactly where Archive does (James, 8 Nov 2026): same leaveFinishedThread, any setting, either shell.
  const leaveSnoozed = sid => { if (sid) for (const id of Object.keys(CH)) leaveFinishedThread(W[id], sid); };
  window.addEventListener('wos:snooze-chosen', e => leaveSnoozed(e.detail.session)); // the commit tap itself, before any request returns
  // A scheduled Snooze was set, changed or came back: list markers, the thread banner and the Ready place follow.
  let boomPaint = 0;
  window.addEventListener('wos:boomerang', () => { clearTimeout(boomPaint); boomPaint = setTimeout(() => { for (const id of Object.keys(CH)) { const w = W[id]; if (!w) continue; if (w.thread) { if (!ch(id).held) renderThreadNow(w); } else if (!holdList(id)) renderChats(w); } }, 60); });
  // Show the exact message a Boomerang was set on: scroll it into the middle and mark it briefly.
  function showBoomMessage(el, at) {
    const m = el?.querySelector(`.ch-msgs [data-boom-at="${CSS.escape(String(at))}"]`); if (!m) return false;
    m.scrollIntoView({ block: 'center' }); m.classList.add('boom-flash'); setTimeout(() => m.classList.remove('boom-flash'), 2400); return true;
  }
  window.addEventListener('wos:prefs-error', () => toast('!', 'Saved on this device only — box preferences unavailable', 4000));
  const waitsOn = s => !window.WizChatsListModel.isListWorking(s) && !(snoozeLast() && deferredOf(s) && !isWorking(s)) && (['waiting_for_approval', 'unknown'].includes(s.status) || (!deferredOf(s) && ['needs_you', 'check'].includes(attOf(s)?.state)));
  // Every Sort uses the same row model; By subject orders its rows by Priority.
  const ARCH_OPTS = [[1, '1 day'], [3, '3 days'], [7, '1 week'], [14, '2 weeks'], [30, '1 month'], [0, 'Never']];
  const archSel = () => { const cur = LIVE.archiveAfterDays; return `<label class="ch-arch-sel">Auto-archive after <select data-archafter>${ARCH_OPTS.map(([d, l]) => `<option value="${d}"${d === cur ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`; };
  // Opinionated: tapping Newest again flips it to Oldest (same button, no fourth option).
  const workingOrdered = list => window.WizChatsListModel.workingSort((list || []).map(s => ({ title: s.title || 'New chat', at: window.WizChatsListModel.workingAt(s, LIVE), value: s })), LIVE.workingOrder?.()).map(r => r.value);
  return { archSel, keepThreadOpen, showBoomMessage, waitsOn, workingOrdered, bindLate: v => { if ('renderChats' in v) renderChats = v.renderChats; if ('snoozeLast' in v) snoozeLast = v.snoozeLast; } };
};
