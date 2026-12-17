/* Wizard UX phone shell › transcribing a dictation and the quick command (a short tap take is a command).
 * Moved verbatim out of app.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). The phone shell (app.js) calls this
 * once, where the code used to be, with the names it reads, and keeps the names it returns under their old names.
 * Names app.js declares only further down are late-bound: app.js hands them over through bindLate right after it
 * declares them, before anything here can run. Loaded just before app.js. The body below keeps app.js's
 * indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.transcribe = function ({ FIELDS, OUTBOX, recDone, setVoice, showDictationCopy, toast, txHide, V }) {
  /* One take lands its words once (wizard-ux#2132): the ids of takes whose words went into a field are kept across
   * reloads, so a take that reaches the insert again (recovered after a reload before its cleanup, a second stop, a
   * retry) is only cleaned up: no second insert, no copy card for words already in the box. Newest 50 ids. */
  const LANDED_KEY = 'wos.dictation-landed.v1';
  function landed(id, mark) {
    if (!id) return false;
    try {
      const store = window.localStorage, rows = JSON.parse(store.getItem(LANDED_KEY) || '{}');
      if (mark) {
        rows[id] = Date.now();
        store.setItem(LANDED_KEY, JSON.stringify(Object.fromEntries(Object.entries(rows).sort((a, b) => b[1] - a[1]).slice(0, 50))));
      }
      return !!rows[id];
    } catch (_) { return false; }
  }
  window.__wosDictationLanded = id => landed(id);
  const inserting = new Map(); // take id -> its insert still answering (a sandboxed app field answers later)
  async function transcribeDictation(blobs, nid, captureId = null, meeting = false) {
    const epoch = V.captureEpoch, target = V.field, ms = V.acc, take = nid || captureId || '';
    const op = V.dictationOp = { blobs, ms, nid, captureId, meeting, epoch, abort: new AbortController() };
    const live = () => V.captureEpoch === epoch && !V.cancelled && V.dictationOp === op;
    let timer;
    try {
      if (landed(take)) {
        recDone(nid); target?.release(); V.field = null;
        if (live()) { setVoice('idle'); txHide(); }
        return;
      }
      if (ms < 450 || blobs.reduce((n, b) => n + b.size, 0) < 1200) {
        if (live()) { target?.release(); V.field = null; setVoice('idle'); txHide(); toast('◌', 'No speech detected · nothing inserted', 2200, { orb: true }); }
        recDone(nid); return;
      }
      const words = [];
      for (const part of blobs) {
        // WebView can report offline while the configured voice endpoint works.
        // The bounded request below is the evidence; retain audio on real failure.
        const result = await Promise.race([
          window.WizConfig.transcribe(part, { prompt: window.WizConfig.voicePrompt(), language: 'en', signal: op.abort.signal }),
          new Promise((_, reject) => { timer = setTimeout(() => { op.abort.abort(); reject(new Error('Transcription timed out')); }, OUTBOX.TRANSCRIBE_TIMEOUT_MS); }),
        ]);
        clearTimeout(timer);
        if (!live()) return;
        words.push(String(result.text || '').trim());
      }
      const text = words.filter(Boolean).join(' ');
      if (!text) { recDone(nid); target?.release(); V.field = null; setVoice('idle'); txHide(); toast('◌', 'No speech detected · nothing inserted', 2200, { orb: true }); return; }
      // A take already being inserted (a second stop or retry of the same id) never inserts again.
      // A sandboxed field answers later: wait for that first insert, and finish only once it really landed. If it
      // did not, this take goes on below like any other (its own field or its copy card), so nothing is lost.
      const prior = take && inserting.get(take);
      if (prior && await prior.catch(() => false)) landed(take, true);
      if (landed(take)) { recDone(nid); target?.release(); V.field = null; if (live()) { setVoice('idle'); txHide(); } return; }
      const pending = Promise.resolve(FIELDS.insert(target, text));
      if (take) inserting.set(take, pending);
      let inserted;
      try { inserted = await pending; } finally { if (inserting.get(take) === pending) inserting.delete(take); }
      if (inserted) landed(take, true);
      target?.release(); V.field = null;
      if (!inserted) {
        // Never re-resolve a lost field or use the agent outbox as an audio recovery mechanism.
        const kept = await window.WosCancelled.retainWeb(new Blob(blobs, { type: blobs[0]?.type }), ms, text);
        if (kept) { recDone(nid); if (captureId) await OUTBOX.remove(captureId); }
        if (!live()) return;
        setVoice('idle'); showDictationCopy(text, kept, !!nid);
      } else { recDone(nid); setVoice('idle'); txHide(); }
    } catch (error) {
      if (!live()) return;
      target?.release(); V.field = null;
      const kept = await window.WosCancelled.retainWeb(new Blob(blobs, { type: blobs[0]?.type }), ms);
      if (kept) { recDone(nid); if (captureId) await OUTBOX.remove(captureId); } // otherwise native audio remains on disk
      if (!live()) return;
      setVoice('idle'); txHide();
      toast('!', kept ? 'Dictation retained in Settings → Cancelled recordings · transcribe & copy' : nid ? 'Dictation kept on device · reopen recording recovery to retry' : 'Storage unavailable · kept only while this page stays open · retry saving in Settings', 6000);
    } finally { clearTimeout(timer); if (V.dictationOp === op) V.dictationOp = null; }
  }
  /* Quick command (James, 25 Oct 2026): a tap take shorter than QUICK_MS is a command; longer goes to the agent.
   * Only a plain tap take qualifies: replies pinned to a thread composer, app voice input, general takes, review
   * feedback, captures and takes carrying files or composer text stay messages. A quick take with no command match
   * still goes where a tap take always went (so a short "ship it" in a thread still reaches that thread).
   * Opt-in (Orb switcher settings, default off): the live rule stays "a tap on the orb is a message to the agent". */
  const QUICK_MS = 3000;
  function quickTake(kind, snap, replyTo, target, ms) {
    if (!window.WosOrbSwitcher?.active() || !window.WosOrbSwitcher.get().quickTakes) return false; // Orb switcher › "Short takes run as commands" (off: a tap is always a message)
    if (kind !== 'auto' || replyTo || target != null || !snap || snap.general || snap.conversation || snap.meetingEventId || V.meetingLoan) return false;
    if (snap.seal || V.seal || V.files?.length || snap.view?.review || snap.view?.mode === 'capture') return false;
    return (ms || 0) < QUICK_MS;
  }
  return { QUICK_MS, quickTake, transcribeDictation };
};
