/* Talk to your Wizard from your phone (Miguel, 8-9 Dec): Mac setup no longer has a phone step. While this Wizard has no
 * phone connected, a slim banner sits at the top of the desktop; tapping it opens a sheet with three steps, always
 * listed, done ones collapsed to a checked line (reopenable):
 *   1 · Sign in to Tailscale       the shared phone-connect (web/core/phone-connect.js) drives the Wizard's Tailscale
 *                                  sign-in; ticks itself when the Service reports Tailscale signed in (serving).
 *   2 · Get the companion app      like aiwizards.com/downloads: Android (QR + address), iPhone (coming soon; Safari +
 *                                  Add to Home Screen for now); "I already have it" ticks it.
 *   3 · Pair your phone            the same phone-connect: the one connect QR, "Waiting for your device…", address +
 *                                  Copy under More (pairing mechanics unchanged); shown once 1 and 2 are done.
 * The phone then opens straight into the existing chat (welcome.js: no onboarding on a phone joining a set-up Wizard).
 * Dismissed (×) for good on this device. On the phone shell it only tells the Wizard a phone opened it. */
(() => {
  'use strict';
  if (window.WizPhoneBanner || typeof document === 'undefined') return;
  const KEY = 'wizard.phone-banner.dismissed';
  const HAVE_APP = 'wizard.phone-sheet.have-app';
  const ANDROID = 'https://aiwizards.com/android';
  const TITLE = 'Talk to your Wizard from your phone';
  // The chat onboarding's phone pane (web/phone/index.html, data-phone-pane): the three steps mounted in that page, in
  // the one pane beside the chat; no banner there.
  const PANE = document.documentElement?.dataset?.phonePane === '1';
  const QR_SCRIPT = PANE ? '../setup/vendor/qrcode.js' : 'setup/vendor/qrcode.js';
  // A Mac Wizard's guest has no private-access helper, so before its Tailscale sign-in the Agent Service answers
  // Phone Setup 'unavailable' (it only answers 'serving' once `wam links` published the shell). The Mac's setup page
  // drives the guest's own Tailscale (off -> signin -> https -> serving, the same view) and the Mac window's door
  // relays it here (try-wizard local-proxy.conf). Fresh Mac, 8 Dec: no banner because of that 'unavailable'.
  const MAC_SETUP_PHONE = '/wizard/mac-setup/phone';
  const stored = (k, v) => { try { return localStorage.getItem(k) === v; } catch (e) { return false; } };
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const dismissed = () => stored(KEY, '1');
  let pc = null, bar = null, sheet = null, timer = 0;
  let haveApp = false, mounted = null, pairedSaid = false;   // "I already have it" this session too, in case localStorage refuses the write

  // A phone has opened this Wizard: the Agent Service says phone_seen (the phone shell marks it, markPhoneSeen below).
  // Phones merely on the owner's Tailscale account don't count: the owner's phone is often there already.
  const phoneConnected = () => pc?.view?.step === 'phone_seen';
  // Shown only on a definite answer: Phone Setup can be started here (also before the Tailscale sign-in: the sheet's
  // first step is that sign-in) and no phone has connected yet.
  // Never on a box with the chat onboarding (core/chat-onboarding.js, Miguel 10 Dec 2026): its phone step shows these
  // same three steps in a pane beside the chat; nor while that module is still reading the box's answer.
  const onboarding = () => !!window.WosChatOnboarding?.hidesPhoneBanner?.();
  const wanted = () => !PANE && !dismissed() && !onboarding() && !!pc && pc.status === 'ok' && pc.available && !phoneConnected();

  /* ---------- the three steps: a pure state machine (tested on its own) ----------
   * on: Tailscale signed in and the Wizard served on it (the Service's serving/phone_seen, not stale);
   * paired: a phone opened this Wizard; haveApp: the owner said the app is on the phone;
   * toggled: done steps the owner reopened (clicking a done line toggles it).
   * Each step is done | open (expanded) | todo (a plain line). The first step not done is open; a done step is open
   * only while toggled; step 3 is never reachable before 1 and 2 are done. */
  function stepState({ on = false, paired = false, haveApp = false, toggled = {} } = {}) {
    const done = { 1: !!(on || paired), 2: !!(haveApp || paired), 3: !!paired };
    const current = !done[1] ? 1 : !done[2] ? 2 : 3;
    const out = { current, done, steps: {} };
    for (const n of [1, 2, 3]) {
      out.steps[n] = done[n] ? (toggled[n] ? 'open' : 'done') : n === current ? 'open' : 'todo';
    }
    return out;
  }

  // The Agent Service's Phone Setup, and the Mac setup page's when the Service can't start it on this box. Once the Mac
  // one answered with a real step it is used for status and start (it relays the Service's own answer once that has
  // one); reset is always the Service's.
  function phoneApi(WPC) {
    const service = WPC.serviceApi(), mac = WPC.serviceApi(MAC_SETUP_PHONE);
    const usable = r => r && r.kind === 'ok' && !!WPC.norm(r.data) && r.data.step !== 'unavailable';
    let useMac = false;
    return async action => {
      if (action === 'reset') return service(action);
      if (useMac) { const r = await mac(action); if (r.kind !== 'missing') return r; useMac = false; }
      const r = await service(action);
      const cannot = r.kind === 'missing' || (r.kind === 'ok' && r.data?.step === 'unavailable');
      if (!cannot) return r;
      const m = await mac(action === 'start' ? 'start' : 'status');
      if (usable(m)) { useMac = true; return m; }
      return r;
    };
  }

  // Below the top bar and below a WizardOS update pill/banner at the top (.dv-update on the phone-width shell, an app
  // window's .app-upd), never under it.
  const ABOVE = '.dv-update, .app-upd';
  function topPx() {
    const b = document.getElementById('bar');
    const r = b && getComputedStyle(b).visibility !== 'hidden' ? b.getBoundingClientRect() : null;
    let top = (r && r.height ? r.bottom : 0) + 8;
    const vh = (typeof innerHeight === 'number' && innerHeight) || 800;
    for (const u of document.querySelectorAll?.(ABOVE) || []) {
      if (bar && (u === bar || bar.contains?.(u))) continue;
      const cs = getComputedStyle(u);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const q = u.getBoundingClientRect();
      if (q && q.height && q.top < top + 44 && q.bottom < vh / 2) top = Math.max(top, q.bottom + 8);
    }
    return Math.round(top);
  }
  function place() { if (bar) bar.style.top = topPx() + 'px'; }
  function render() {
    if (sheet) return;
    const show = wanted();
    if (!show) { bar?.remove(); bar = null; return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'pb-banner'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', TITLE);
      bar.innerHTML = '<button type="button" class="pb-open" data-pb="open"><span class="pb-ico" aria-hidden="true">\u{1F4F1}</span><span>' + TITLE + '</span></button>'
        + '<button type="button" class="pb-x" data-pb="dismiss" aria-label="Dismiss">\u00d7</button>';
      bar.addEventListener('click', e => {
        const a = e.target.closest('[data-pb]')?.dataset.pb;
        if (a === 'open') openSheet();
        else if (a === 'dismiss') { store(KEY, '1'); render(); }
      });
      document.body.appendChild(bar);
    }
    place();
  }

  /* ---------- the sheet ---------- */
  const TITLES = { 1: 'Sign in to Tailscale', 2: 'Get the companion app', 3: 'Pair your phone' };
  // Built once; `ui` keeps the parts sync() touches. The phone-connect node (ui.pc) moves between step 1 (while
  // Tailscale is not signed in) and step 3 (once it is): its state, polling and QR survive the move.
  let ui = null, toggled = {}, wasDone = {};
  const mk = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  function buildSheet() {
    const scrim = mk('div', 'pb-scrim');
    const panel = mk('section', 'pb-sheet');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'pb-title');
    panel.appendChild(mk('div', 'pb-head', '<h3 id="pb-title">' + TITLE + '</h3><button type="button" class="pb-x" data-pb="close" aria-label="Close">\u00d7</button>'));
    const list = mk('ol', 'pb-steps');
    const steps = {};
    for (const n of [1, 2, 3]) {
      const li = mk('li', 'pb-step'); li.dataset.step = String(n);
      const head = mk('button', 'pb-step-head'); head.type = 'button'; head.dataset.pb = 'toggle'; head.dataset.step = String(n);
      const body = mk('div', 'pb-step-body');
      li.appendChild(head); li.appendChild(body); list.appendChild(li);
      steps[n] = { li, head, body };
    }
    // 1 · why Tailscale, in one line; the shared component shows the Sign in button and the sign-in itself.
    steps[1].body.appendChild(mk('p', 'pb-note', 'This is how your phone reaches your Wizard, privately.'));
    const pcEl = mk('div', 'pb-pc');
    steps[1].body.appendChild(pcEl);
    // 2 · like aiwizards.com/downloads: Android now, iPhone coming soon.
    const apps = mk('div', 'pb-apps');
    const android = mk('div', 'pb-app pb-app-android', '<div class="pb-app-head"><b>Android</b><span class="pb-tag">Available</span></div>');
    const qr = mk('div', 'pb-qr'); qr.dataset.qr = ANDROID; qr.setAttribute('role', 'img'); qr.setAttribute('aria-label', 'QR code to get the companion app for Android');
    qr.appendChild(document.createElement('canvas'));
    android.appendChild(qr);
    android.appendChild(mk('p', 'pb-muted', 'Scan with your phone\u2019s camera, or open <a href="' + ANDROID + '" target="_blank" rel="noopener noreferrer">aiwizards.com/android</a>.'));
    const iphone = mk('div', 'pb-app pb-app-iphone', '<div class="pb-app-head"><b>iPhone</b><span class="pb-tag soon">Coming soon</span></div>'
      + '<p class="pb-muted">For now, open your Wizard in Safari and tap <b>Add to Home Screen</b>.</p>');
    apps.appendChild(android); apps.appendChild(iphone);
    steps[2].body.appendChild(apps);
    steps[2].body.appendChild(mk('p', 'pb-muted', 'Your phone needs the Tailscale app too, signed in to the same account.'));
    steps[2].body.appendChild(mk('div', 'pb-act', '<button type="button" class="pb-link" data-pb="have-app">I already have it</button>'));
    // 3 · the shared component's connect QR and "Waiting for your device…" (unchanged); the node moves here when on.
    panel.appendChild(list);
    scrim.appendChild(panel);
    scrim.addEventListener('click', e => {
      if (e.target === scrim || e.target.closest('[data-pb="close"]')) { closeSheet(); return; }
      const t = e.target.closest('[data-pb]');
      if (!t) return;
      if (t.dataset.pb === 'have-app') { haveApp = true; store(HAVE_APP, '1'); sync(); }
      else if (t.dataset.pb === 'toggle') { const n = Number(t.dataset.step); if (ui.state.done[n]) { toggled[n] = !toggled[n]; sync(); } }
    });
    return { scrim, panel, steps, pcEl, qr, state: null };
  }
  function inputs() {
    return { on: !!pc?.on, paired: phoneConnected(), haveApp: haveApp || stored(HAVE_APP, '1'), toggled };
  }
  // Reflects the state machine in the list: classes, the head's words, which body shows, where phone-connect sits.
  function sync() {
    if (!ui) return;
    const st = stepState(inputs()); ui.state = st;
    for (const n of [1, 2, 3]) {
      const { li, head, body } = ui.steps[n], done = st.done[n];
      // A step that just got done collapses, even if the owner had it open.
      if (done && !wasDone[n]) { toggled[n] = false; st.steps[n] = 'done'; }
      wasDone[n] = done;
      const m = st.steps[n];
      li.dataset.state = m; li.classList.toggle('done', done);
      head.innerHTML = '<span class="pb-step-n" aria-hidden="true">' + (done ? '\u2713' : String(n)) + '</span><span class="pb-step-t">' + TITLES[n] + '</span>';
      head.disabled = !done;
      head.setAttribute('aria-expanded', m === 'open' ? 'true' : 'false');
      head.setAttribute('aria-label', TITLES[n] + (done ? ', done' : m === 'open' ? '' : ', later'));
      body.hidden = m !== 'open';
    }
    const slot = st.done[1] ? ui.steps[3].body : ui.steps[1].body;
    if (ui.pcEl.parentNode !== slot) slot.appendChild(ui.pcEl);
    if (st.steps[2] === 'open') drawAndroidQr();
  }
  function drawAndroidQr() {
    const WPC = window.WizPhoneConnect;
    if (!ui || typeof WPC?.drawQr !== 'function') return;
    if (WPC.drawQr(ui.qr, 120)) return;
    WPC.loadQr(QR_SCRIPT).then(ok => { if (ok && ui) WPC.drawQr(ui.qr, 120); });
  }

  function openSheet() {
    if (sheet) return;
    bar?.remove(); bar = null;
    toggled = {}; wasDone = {};
    ui = buildSheet();
    sheet = ui.scrim;
    document.body.appendChild(sheet);
    pc.attach(ui.pcEl);
    sync();
    pc.refresh();
  }
  function closeSheet() {
    if (mounted) { unmount(); return; }
    sheet?.remove(); sheet = null; ui = null; pc.attach(null);
    render();
  }
  // The same three steps inside another surface (the chat onboarding's phone pane): the sheet's panel without its
  // scrim, title or close button. Pairing itself is unchanged (the same phone-connect component and Phone Setup API).
  // another (Settings › Devices' Pair another phone, wizard-ux#2825): a phone is already paired, so step 3 opens on the
  // same phone-connect's connect-another steps (its code for the next phone) instead of a list of ticked steps.
  function mount(host, { another = false } = {}) {
    if (!pc || !host) return false;
    if (sheet) { if (mounted) unmount(); else closeSheet(); }
    bar?.remove(); bar = null;
    toggled = {}; wasDone = {};
    ui = buildSheet();
    ui.panel.classList.add('pb-inline'); ui.panel.removeAttribute('aria-modal'); ui.panel.setAttribute('role', 'region');
    ui.panel.querySelector('.pb-head')?.remove();
    ui.panel.setAttribute('aria-label', TITLE);
    host.appendChild(ui.panel); mounted = host; sheet = ui.panel;
    // The panel's own clicks (have-app, toggles) go to the same handler the scrim had.
    ui.panel.addEventListener('click', e => {
      const t = e.target.closest('[data-pb]'); if (!t || !ui) return;
      if (t.dataset.pb === 'have-app') { haveApp = true; store(HAVE_APP, '1'); sync(); }
      else if (t.dataset.pb === 'toggle') { const n = Number(t.dataset.step); if (ui.state.done[n]) { toggled[n] = !toggled[n]; sync(); } }
    });
    pc.attach(ui.pcEl);
    sync(); pc.refresh();
    if (another) openAnother();
    return true;
  }
  function openAnother() {
    // Once the answer says a phone is paired: step 3 open, on the connect-another steps.
    let tries = 0;
    const go = () => {
      if (!ui || !mounted) return;
      if (phoneConnected()) { toggled[3] = true; sync(); pc.connectAnother(); return; }
      if (++tries < 40) setTimeout(go, 250);
    };
    go();
  }
  function unmount() {
    if (!mounted) return;
    sheet?.remove(); sheet = null; ui = null; mounted = null; pc.attach(null);
    render();
  }

  // On the phone shell over the Wizard's private (https) address: tell the Wizard a phone opened it, once, so the
  // desktop's banner goes away and its phone-connect shows connected (setup.phone_seen_at, as the Agent Service
  // itself records it when it notices a phone; off on today's boxes). Every other settings field is sent back as read.
  async function markPhoneSeen() {
    try {
      if (location.protocol !== 'https:' || localStorage.getItem('wizard.phone-seen-marked') === '1') return;
      const r = await fetch('/wizard/v1/settings', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) return;
      const setup = (await r.json())?.settings?.setup;
      if (!setup || typeof setup !== 'object') return;
      if (!setup.phone_seen_at) {
        const w = await fetch('/wizard/v1/settings', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ setup: { ...setup, phone_seen_at: new Date().toISOString() } }) });
        if (!w.ok) return;
      }
      localStorage.setItem('wizard.phone-seen-marked', '1');
    } catch (e) {}
  }

  function start() {
    if (window.top !== window && !PANE) return;   // never inside a pinned app's session or any frame (but its own pane page)
    if (document.documentElement.dataset.shell === 'phone') { setTimeout(markPhoneSeen, 4000); return; }
    if (typeof window.WizPhoneConnect?.create !== 'function') return;
    pc = window.WizPhoneConnect.create({
      api: phoneApi(window.WizPhoneConnect),
      layout: 'desktop', brief: true, qrScript: QR_SCRIPT, startLabel: 'Sign in to Tailscale',
      active: () => !!sheet && document.visibilityState === 'visible',
      onChange: () => {
        if (phoneConnected() && !pairedSaid) { pairedSaid = true; try { dispatchEvent(new Event('wos:phone-paired')); } catch (e) {} }
        if (sheet) sync();
        if (sheet && !mounted && phoneConnected()) setTimeout(() => { if (sheet && !mounted && phoneConnected()) closeSheet(); }, 2500);
        render();
      },
    });
    if (PANE) { const host = document.querySelector('[data-phone-steps]'); if (host) mount(host, { another: /[?&]another=1(&|$)/.test(location.search) }); timer = setInterval(() => pc.refresh(), 5000); return; }
    const tick = () => { if (!dismissed() && !sheet) pc.refresh(); };
    setTimeout(tick, 3000);
    timer = setInterval(tick, 60000);
    addEventListener('resize', place);
    setInterval(place, 2000);   // an update pill that appears or goes later
  }
  // Escape / Back (the shared owner list in escape-back.js): first the component's connect-another flow, then the sheet.
  window.WizPhoneBanner = { open: () => { if (pc) openSheet(); }, get shown() { return !!bar; }, get isOpen() { return !!sheet && !mounted; },
    mount, unmount, get paired() { return phoneConnected(); }, refresh: () => render(),
    back() { if (!sheet || mounted) return false; if (!pc.back()) closeSheet(); return true; },
    /** The three steps' state for the given facts (pure; tests). */
    stepState,
    /** The open sheet's current step state (null when closed). */
    get steps() { return ui?.state || null; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
