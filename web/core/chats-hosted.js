/* Wizard UX core: Chats › an app's thread opened over its window (what it brings along, closing it), the
 * per-window state and the document-scrolling check. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Values chats.js changes over time (its
 * reassigned lets) stay in chats.js; this code reads and writes them as chatVars.<name>, chats.js's get/set
 * accessors on the same variables, so every read and write is live. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.hosted = function ({ hosted, LIVE, saveDraft }) {
  let KIT; // late-bound: chats.js declares these after the call, see bindLate
  // What an app's thread brings along, wherever it opens (over the app, or the main Chats for a layout that keeps
  // chats apart from apps): its agent, and its item as the reply beside the thread's draft. False = not allowed.
  function prepThread(sid, opts = {}) {
    const rp = opts?.reply ? KIT.reply.clean(opts.reply) : null;
    // A newly-created agent thread may not be in the next session-list refresh yet.
    if (opts?.agent != null) {
      const a = typeof opts.agent === 'string' ? window.WosAgents?.get(opts.agent) : null;
      if (!a || a.status !== 'running' || !window.WosAgents.isOther(opts.agent) || typeof LIVE.pinAgent !== 'function') return false;
      if (opts.draft && !KIT.drafts.admit('direct:' + sid, opts.draft.text, rp)) return false;
      LIVE.pinAgent(sid, opts.agent);
    }
    else if (opts.draft && !KIT.drafts.admit('direct:' + sid, opts.draft.text, rp)) return false;
    // An app item (Wisdom passage) rides beside this thread's draft as its reply, framed only into the next message.
    // It never replaces one already waiting there, and the composer stays the owner's own words.
    const toTask = !!globalThis.WizCore?.taskLinks?.take(sid, rp, opts.replace); // Reply to task (issue 3378): the message box goes to that task, beside the chat's own draft
    // `replace`: the owner tapped Reply on this item itself, so his next message goes to it; his words stay.
    if (!toTask && rp && sid !== '__new__' && (opts.replace === true || !KIT.drafts.get('direct:' + sid).reply)) KIT.drafts.setReply('direct:' + sid, rp);
    landing = opts?.message ? { sid, message: opts.message, until: Date.now() + 30000 } : null; // this opening's own, never an earlier one's
    return true;
  }
  // The message an app opened a chat at (humanitylabs-org/tasks#9): handed out once, when that chat's history is read.
  let landing = null;
  function takeLanding(sid) {
    if (!landing || landing.sid !== sid) return null;
    const { message, until } = landing; landing = null;
    return Date.now() < until ? message : null;
  }
  function closeHosted(wid) {
    const entry = hosted.get(wid); if (!entry) return false;
    landing = null; // closed before its history was read
    saveDraft(wid); const c = ch(wid); c.readNav = (c.readNav || 0) + 1; c.appList = ''; // (an app's chats list, issue 2584)
    c.trail = []; c.loadedFor = ''; c.draftFor = '';
    try { window.WizCore?.chatStayOpen?.(wid, null); } catch (_) {} // Chats closed: its open chat takes its normal place (core/chats-ready.js)
    hosted.delete(wid); entry.layer.remove(); entry.frame.inert = false; entry.frame.style.visibility = '';
    entry.container.style.position = entry.oldPosition;
    if (entry.previous) Object.defineProperty(entry.w, 'thread', entry.previous); else delete entry.w.thread;
    try { document.dispatchEvent(new CustomEvent('wizard:hosted-thread', { detail: { wid, open: false } })); } catch (_) {} // the orb follows (app-desks.js)
    return entry; // truthy: it was open; its onBack is where a Back out of it lands (wizard-ux issue 2583)
  }
  const isHosted = wid => hosted.has(wid);
  const CH = {}; // per window: { q, turns, loadedFor, loading, pending, err, at, show, files }
  const ch = id => (CH[id] = CH[id] || { q: '', turns: null, loadedFor: '', pending: [], at: 0 });
  // Android's built-in WebView capture scrolls the DOCUMENT, never an overflow div.
  // Keep the real thread and delegated events in their existing shell DOM.
  // Document scrolling needs an APK that dropped the custom scroll capture and scroll proxy; such APKs
  // say so in their user agent. Older APKs (any version line) keep inner-div scrolling.
  const androidDocument = /\bWizardOS-DocScroll\b/.test(navigator.userAgent);
  return { androidDocument, ch, CH, closeHosted, isHosted, prepThread, takeLanding, bindLate: v => { if ('KIT' in v) KIT = v.KIT; } };
};
