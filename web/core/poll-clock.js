/* WosPoll: one clock for the shell's background reads (wizard-ux issue 2332: the open phone app made ~42 requests in
 * ~6 separate bursts a minute, on unaligned clocks, and kept polling after WizardOS went to the background).
 * Loaded right after core/shell-token.js in both shells, before any module starts a timer.
 *
 * 1. Visibility gate. Every setInterval the shell starts stops while the page is hidden and starts again when it is
 *    visible, so a hidden shell runs no interval callbacks. A timer that must keep running while hidden (an incognito
 *    chat's lease, a recording's status) wraps its callback in WosPoll.awake(fn). Never WebView.pauseTimers(): it is
 *    process-wide and would also freeze the floating orb's page.
 * 2. Shared wall clock. Intervals of 5 s or more fire on shared boundaries (anchored when the page shows), so a 15 s, a
 *    30 s and a 60 s poller send their requests together, in one burst. onTick(fn) is the 30 s beat for slow reads;
 *    beat() is true while its subscribers run.
 * 3. Change number (Agent Service GET /wizard/v1/changes, docs/changes.md there). One long-poll, re-asked on the beat,
 *    answers as soon as a part (sessions, seen, inbox, schedules, preferences, workspaces, agents, channels, restart)
 *    changed;
 *    on(part, fn) runs fn then. A box without the route (404) is `absent`: readers keep their own cadence.
 *    onQuiet(part, fn) runs fn once the part has stopped moving: the box may answer the read a change asks for with its
 *    previous list while it builds the new one, and nothing moves after the last change (wizard-ux issue 3462).
 * 4. Device offline (wizard-ux issue 3140: airplane mode spun "Can't reach your server · retrying" and kept asking).
 *    offline() is the phone's own network: the Android app's signal (WizardOSNative.deviceOnline(), pushed back
 *    through WosPoll.net(on)) wins, because a VPN such as Tailscale keeps navigator.onLine true in airplane mode;
 *    elsewhere navigator.onLine === false. While offline, intervals stop as when hidden, the change long-poll stops,
 *    and a fetch to the box's own reads (/wizard/…, any /…/api/…) fails at once without touching the network. Back
 *    online, the shell's usual 'online' listeners run at once (the native signal sends the event itself). A browser
 *    that says offline with no native signal is checked once every 2 minutes, so a wrong "offline" never sticks.
 * Short timeouts (setTimeout) are never touched: sends, debounces and animations behave as before. */
(() => {
  'use strict';
  if (window.WosPoll) return;
  const W = window, D = document;
  const TICK = 30e3, ALIGN = 5e3, AWAKE = Symbol.for('wos.poll.awake');
  // The boundaries are anchored where the page last became visible (or loaded): that moment is itself a burst (the
  // catch-up), so the next shared reads go out one period later instead of a few seconds after it.
  let OFFSET = Date.now();
  const realSetInterval = W.setInterval, realClearInterval = W.clearInterval;
  const realSetTimeout = W.setTimeout, realClearTimeout = W.clearTimeout;
  const hidden = () => D.visibilityState === 'hidden';
  /* ---- 4: device offline ---- */
  const realFetch = typeof W.fetch === 'function' ? W.fetch.bind(W) : null;
  const nativeAsk = () => { try { const v = W.WizardOSNative?.deviceOnline?.(); return v === 'online' ? true : v === 'offline' ? false : null; } catch (_) { return null; } };
  let nativeNet = nativeAsk(), browserWrong = false;
  const browserOffline = () => typeof navigator === 'object' && navigator.onLine === false;
  const offline = () => (nativeNet !== null ? !nativeNet : browserOffline() && !browserWrong);
  const gated = input => {
    try {
      const u = new URL(typeof input === 'string' ? input : input?.url || String(input), location.href);
      return u.origin === location.origin && (u.pathname.startsWith('/wizard/') || /\/api\//.test(u.pathname));
    } catch (_) { return false; }
  };
  const untilBoundary = (ms, now = Date.now()) => ms - (((now - OFFSET) % ms) + ms) % ms;
  const log = [];
  const note = (...a) => { log.push([Date.now(), ...a]); if (log.length > 40) log.shift(); };

  /* ---- 1 + 2: gated, aligned intervals ---- */
  const recs = new Map();
  let nextId = 0x3fff0000; // far above the ids the browser hands out, so ours never collide with a real timer's
  const paused = r => !r.awake && (hidden() || offline());
  function fire(r) {
    if (paused(r)) return;
    try { r.fn.apply(W, r.args); } catch (e) { (W.reportError || console.error)(e); }
  }
  function arm(r) {
    if (r.t || paused(r)) return;
    if (r.ms >= ALIGN) {
      // Re-aimed at the next boundary on every fire, so the shared clock never drifts apart.
      let wait = untilBoundary(r.ms);
      if (wait < 1000) wait += r.ms;
      r.t = realSetTimeout.call(W, () => { r.t = 0; arm(r); fire(r); }, wait); r.kind = 'timeout';
    } else { r.t = realSetInterval.call(W, () => fire(r), r.ms); r.kind = 'interval'; }
  }
  function disarm(r) {
    if (!r.t) return;
    if (r.kind === 'timeout') realClearTimeout.call(W, r.t); else realClearInterval.call(W, r.t);
    r.t = 0;
  }
  W.setInterval = function setInterval(fn, ms, ...args) {
    if (typeof fn !== 'function') return realSetInterval.call(W, fn, ms, ...args);
    const r = { id: ++nextId, fn, args, ms: Math.max(0, Number(ms) || 0), t: 0, kind: '', awake: fn[AWAKE] === true };
    recs.set(r.id, r); arm(r);
    return r.id;
  };
  // Browsers share one id pool for both kinds, and some code clears an interval with clearTimeout.
  W.clearInterval = function clearInterval(id) { const r = recs.get(id); if (r) { disarm(r); recs.delete(id); } else realClearInterval.call(W, id); };
  W.clearTimeout = function clearTimeout(id) { const r = recs.get(id); if (r) { disarm(r); recs.delete(id); } else realClearTimeout.call(W, id); };

  /* ---- the 30 s beat ---- */
  const ticks = new Set();
  let beating = false;
  function tick() {
    beating = true;
    try { for (const fn of [...ticks]) { try { fn(); } catch (e) { (W.reportError || console.error)(e); } } }
    finally { beating = false; }
  }
  W.setInterval(tick, TICK);

  /* ---- 3: the change number ---- */
  const PARTS = ['sessions', 'seen', 'inbox', 'schedules', 'preferences', 'workspaces', 'agents', 'channels', 'restart'];
  const feed = { state: 'unknown', rev: '', parts: null, at: 0, fails: 0 };
  const subs = new Map(), stateSubs = new Set(), quietSubs = new Map();
  // After a part's last change. The box builds a new list only when one is asked for and its last is 3 s old, so the
  // first of these can still get the old one (and starts the new one), the second gets the new one, and the third is for
  // a box that was slow to build it. A working run moves every 2-4 s, which puts them off.
  const QUIET = [3200, 5000, 12000];
  let quietTs = [], quietParts = new Set();
  function settleLater(changed) {
    const mine = changed.filter(p => quietSubs.get(p)?.size); if (!mine.length) return;
    for (const p of mine) quietParts.add(p);
    for (const t of quietTs) realClearTimeout.call(W, t);
    quietTs = QUIET.map((ms, i) => realSetTimeout.call(W, () => {
      const parts = [...quietParts]; if (i === QUIET.length - 1) quietParts = new Set();
      if (hidden() || offline()) return; // showing the page and coming back online read everything again
      for (const fn of new Set(parts.flatMap(p => [...(quietSubs.get(p) || [])]))) { try { fn(parts); } catch (e) { (W.reportError || console.error)(e); } }
    }, ms));
  }
  let running = false, ctrl = null, wakeSleep = null, started = false;
  const sleep = ms => new Promise(res => { const t = realSetTimeout.call(W, () => { wakeSleep = null; res(); }, ms); wakeSleep = () => { realClearTimeout.call(W, t); wakeSleep = null; res(); }; });
  function tellState() { for (const fn of [...stateSubs]) { try { fn(feed.state); } catch (e) { (W.reportError || console.error)(e); } } }
  function dispatch(changed) {
    note('changed', changed.join(','));
    const seen = new Set();
    for (const part of changed) for (const fn of subs.get(part) || []) {
      if (seen.has(fn)) continue; seen.add(fn); // one call per reader, even when two of its parts moved
      try { fn(changed); } catch (e) { (W.reportError || console.error)(e); }
    }
    settleLater(changed);
  }
  async function loop() {
    if (running || !started || feed.state === 'absent' || hidden() || offline()) return;
    running = true;
    try {
      while (!hidden() && !offline() && feed.state !== 'absent') {
        // The first read answers at once (it learns the number). Later ones wait until the next beat, so an idle phone
        // asks again exactly when its other slow reads go out.
        let wait = 0;
        if (feed.parts) { wait = Math.round(untilBoundary(TICK) / 1000); if (wait < 3) wait += TICK / 1000; wait = Math.min(30, wait); }
        const ac = ctrl = new AbortController(), asked = Date.now();
        const deadline = realSetTimeout.call(W, () => ac.abort(), (wait + 10) * 1000);
        try {
          const r = await fetch(`/wizard/v1/changes?since=${encodeURIComponent(feed.rev)}&wait=${wait}`, { cache: 'no-store', credentials: 'same-origin', signal: ac.signal });
          if ([401, 403, 404, 405, 501].includes(r.status)) { feed.state = 'absent'; note('absent', r.status); tellState(); break; }
          if (!r.ok) throw new Error('changes ' + r.status);
          const j = await r.json();
          if (!j || typeof j.rev !== 'string' || !j.parts || typeof j.parts !== 'object') throw new Error('changes shape');
          const before = feed.parts, changed = before ? PARTS.filter(p => j.parts[p] !== before[p]) : [];
          feed.rev = j.rev; feed.parts = j.parts; feed.at = Date.now(); feed.fails = 0;
          if (feed.state !== 'live') { feed.state = 'live'; note('live'); tellState(); }
          if (changed.length) { dispatch(changed); await sleep(2000); } // a run writes in quick steps: one read per ~2 s at most
          // Nothing changed yet the box answered early (a proxy cut the wait, an older handler ignores it): never spin,
          // ask again on the next beat.
          else if (wait && Date.now() - asked < wait * 1000 - 1500) await sleep(Math.max(1000, untilBoundary(TICK)));
        } catch (e) {
          if (hidden() || offline()) break; // hidden or offline aborts the wait; visible and online ask again
          feed.fails++; note('fail', String(e?.message || e).slice(0, 60));
          // A box that never answered it after 3 tries has no feed: readers keep their own cadence for good. One that did
          // (a Service restart, a dropped connection) is `unknown` meanwhile and asked again on every beat.
          if (feed.fails >= 3 && !feed.parts && feed.state !== 'absent') { feed.state = 'absent'; tellState(); break; }
          if (feed.fails >= 3 && feed.state === 'live') { feed.state = 'unknown'; tellState(); }
          await sleep(Math.max(3000, untilBoundary(TICK)));
        } finally { realClearTimeout.call(W, deadline); if (ctrl === ac) ctrl = null; }
      }
    } finally { running = false; }
  }
  D.addEventListener('visibilitychange', () => {
    if (hidden()) {
      for (const r of recs.values()) if (!r.awake) disarm(r);
      ctrl?.abort(); wakeSleep?.();
      note('hidden');
    } else {
      OFFSET = Date.now();
      for (const r of recs.values()) arm(r);
      note('visible');
      void loop(); // since=<last number>: answers at once if anything changed while hidden
      // The Android app may have missed a change while in the background: read its signal again.
      const n = nativeAsk(); if (n !== null && n !== nativeNet) { nativeNet = n; settle(false); }
    }
  });
  function start() { if (started) return; started = true; void loop(); }

  let wasOffline = offline(), probeT = 0;
  function stopAll() { for (const r of recs.values()) if (!r.awake) disarm(r); ctrl?.abort(); wakeSleep?.(); }
  function resumeAll() { OFFSET = Date.now(); for (const r of recs.values()) arm(r); void loop(); }
  // The one place the device's state moves: stop or resume, and (when the browser itself sent no event) tell the
  // shell's 'online'/'offline' listeners, so every module that already resumes on 'online' does so for the native one.
  function settle(fromEvent) {
    const now = offline(); if (now === wasOffline) return false;
    wasOffline = now; note(now ? 'offline' : 'online');
    if (now) stopAll(); else resumeAll();
    probe();
    if (!fromEvent) try { W.dispatchEvent(new Event(now ? 'offline' : 'online')); } catch (_) {}
    return true;
  }
  // With the Android app's signal, the browser's own 'online'/'offline' events never reach the shell's listeners: the
  // signal already sent its event, or contradicts this one (a VPN, a stale WebView flag). Without it, the event
  // settles the state first, so listeners already see offline().
  if (typeof W.addEventListener === 'function') for (const type of ['online', 'offline']) W.addEventListener(type, e => {
    if (!e.isTrusted) return;
    if (type === 'offline') browserWrong = false;
    if (!settle(true) && nativeNet !== null) e.stopImmediatePropagation();
  }, true);
  // Browser says offline and nothing else can tell: ask the box once every 2 minutes, bypassing the gate. An answer
  // means the flag is wrong (issue 3140 keeps the old "fresh evidence wins" rule of status.js).
  function probe() {
    realClearTimeout.call(W, probeT); probeT = 0;
    if (!offline() || nativeNet !== null || !realFetch) return;
    probeT = realSetTimeout.call(W, async () => {
      probeT = 0;
      if (!offline() || nativeNet !== null) return;
      if (!hidden()) try {
        const r = await realFetch('/troubleshoot/api/status?source=offline-check', { cache: 'no-store', credentials: 'same-origin' });
        if (r.ok && browserOffline() && nativeNet === null) { browserWrong = true; note('browser-offline-wrong'); settle(false); return; }
      } catch (_) {}
      probe();
    }, 120e3);
  }
  probe();
  if (realFetch) W.fetch = function fetch(input, init) {
    if (offline() && gated(input)) return Promise.reject(Object.assign(new TypeError('Failed to fetch: this device is offline'), { offline: true }));
    return realFetch(input, init);
  };

  W.WosPoll = Object.freeze({
    // fn keeps running while the page is hidden (use sparingly: a lease, a recording's status).
    awake(fn) { if (typeof fn === 'function') fn[AWAKE] = true; return fn; },
    onTick(fn) { if (typeof fn === 'function') ticks.add(fn); return () => ticks.delete(fn); },
    beat: () => beating,
    // ms until the next shared boundary of a period: a setTimeout loop that wants to leave with the other slow reads.
    until: ms => untilBoundary(Math.max(1000, Number(ms) || TICK)),
    TICK,
    changes: Object.freeze({
      // Runs fn(changedParts) when one of `parts` moved on the box. Starts the long-poll on first use.
      on(parts, fn) {
        if (typeof fn !== 'function') return () => {};
        for (const p of [].concat(parts)) { if (!subs.has(p)) subs.set(p, new Set()); subs.get(p).add(fn); }
        if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start, { once: true }); else realSetTimeout.call(W, start, 0);
        return () => { for (const p of [].concat(parts)) subs.get(p)?.delete(fn); };
      },
      onQuiet(parts, fn) {
        if (typeof fn !== 'function') return () => {};
        for (const p of [].concat(parts)) { if (!quietSubs.has(p)) quietSubs.set(p, new Set()); quietSubs.get(p).add(fn); }
        return () => { for (const p of [].concat(parts)) quietSubs.get(p)?.delete(fn); };
      },
      onState(fn) { if (typeof fn === 'function') stateSubs.add(fn); return () => stateSubs.delete(fn); },
      // live: the box answers the change number, so readers may poll slowly. unknown/absent: keep their own cadence.
      live: () => feed.state === 'live',
      // When the box last answered the change number (0: never). Chats counts a quiet answer as "still current".
      at: () => feed.at,
      state: () => feed.state,
    }),
    // The phone has no network (airplane mode, Wi-Fi and data off): nothing on the box can be reached.
    offline,
    // The Android app's signal: true = a network is up, false = none (a VPN alone is no network).
    net(on) { nativeNet = typeof on === 'boolean' ? on : null; settle(false); },
    debug: () => ({ feed: { ...feed }, timers: recs.size, armed: [...recs.values()].filter(r => r.t).length, offset: OFFSET, log: log.slice() }),
  });
})();
