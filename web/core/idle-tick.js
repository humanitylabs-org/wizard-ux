/* WizCore.tick: the shell's one shared timer for small repeating checks (wizard-ux issue 2331).
 *
 * The phone shell ran about 16 timer callbacks a second while it sat idle: a 250 ms vault check, a 1 s app freshness
 * tick, a 1 s update renderer, a 1.2 s status banner, the Home clock, retry loops every few seconds... each its own
 * setInterval, each waking the phone on its own beat. They now share one tick: once a second while the page is visible
 * (every job that is due runs in that one callback), and while the page is hidden only for jobs that asked to keep
 * running then (hidden: true), at their own pace and no faster. Coming back to the page runs every due job at once.
 *
 *   WizCore.tick.every(ms, fn, { hidden = false } = {}) -> stop()
 *     ms: how often fn runs, on the 1 s grid (a job never runs early by more than half a tick, so 1200 runs each
 *     second and 4000 every fourth). hidden: also run while the page is hidden (what a setInterval did before).
 *   WizCore.tick.jobs: how many jobs are registered (QA).
 * A job that throws is logged and keeps its place. Callers fall back to their own setInterval where this file is not
 * loaded (a page or node test without it). */
(() => {
  'use strict';
  window.WizCore = window.WizCore || {};
  if (window.WizCore.tick) return;
  const TICK = 1000, SLACK = TICK / 2;
  const jobs = new Set();
  let timer = 0, due = 0;
  const hiddenNow = () => typeof document !== 'undefined' && document.hidden === true;
  const now = () => Date.now();
  function run() {
    timer = 0; due = 0;
    // Visible: a job may run up to half a tick early, so it lands on the 1 s grid. Hidden: never before its full interval.
    const t = now(), hidden = hiddenNow(), slack = hidden ? 0 : SLACK;
    for (const j of [...jobs]) {
      if (!jobs.has(j) || (hidden && !j.hidden) || t - j.last < j.ms - slack) continue;
      j.last = t;
      try { j.fn(); } catch (e) { console.error(e); }
    }
    plan();
  }
  // Visible: one tick a second. Hidden: sleep until the first job that runs hidden is due (none: no timer at all).
  function plan() {
    if (!jobs.size) return;
    let wait = TICK;
    if (hiddenNow()) {
      const t = now(), back = [...jobs].filter(j => j.hidden);
      if (!back.length) { if (timer) { clearTimeout(timer); timer = 0; due = 0; } return; }
      wait = Math.max(TICK, Math.min(...back.map(j => j.last + j.ms - t)));
    }
    const at = now() + wait;
    if (timer && due <= at) return;
    if (timer) clearTimeout(timer);
    due = at; timer = setTimeout(run, wait);
  }
  function every(ms, fn, { hidden = false } = {}) {
    if (typeof fn !== 'function') return () => {};
    const j = { ms: Math.max(TICK, Number(ms) || TICK), fn, hidden: !!hidden, last: now() };
    jobs.add(j); plan();
    return () => { jobs.delete(j); };
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    // Back on screen: whatever fell due while hidden runs now, then the 1 s tick resumes. Going hidden re-plans.
    document.addEventListener('visibilitychange', () => {
      if (timer) { clearTimeout(timer); timer = 0; due = 0; }
      if (!hiddenNow()) run(); else plan();
    });
  }
  window.WizCore.tick = Object.freeze({ every, get jobs() { return jobs.size; } });
})();
