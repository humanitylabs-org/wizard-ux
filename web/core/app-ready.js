/* Wizard UX core: an app that can't open yet (wizard-ux issues 2656 and 3467), on both shells. Its window shows the
 * getting-ready page (core/app-getting-ready.html) until the box lists the app's page and that page answers; then the
 * window goes there and follows the registry again. It never spins for good. Each waiting app has ONE reason:
 *   waiting     still getting ready               refused     its page answers 401/403 at this address
 *   missing     the box doesn't have it           installing  an install is running
 *   failed      the install failed                no-store    the install was refused: no App Store at this address
 *   slow        no answer for SLOW ms
 * reasonOf() picks it, and VIEWS gives each its words and its own fixed button. Connecting Tailscale itself is Settings ›
 * Devices (core/phone-connect.js); here it is only read, to know which way out to offer.
 * This controller decides and acts; the page only shows the words it is sent and reports the tap, because under the
 * browser boundary it is an opaque sandbox. The watch goes on, so the app still opens by itself once its page answers.
 * WosAppReady.create(host): { C: WizCore, app(id) registry record, win(id) and wins() the shell's windows, frame(win),
 * save(), rebuild(win) draws the window again at the app's own page (false = can't), openDevices() opens Settings ›
 * Devices, log? }. */
(() => {
  'use strict';
  const READY = 'core/app-getting-ready.html', SOURCE = 'wizard-getting-ready', SLOW = 90e3, REFUSED = [401, 403];
  // The Wizard's own private address: everything opens here, so Tailscale is not what is missing.
  const ownAddress = () => location.protocol === 'https:' || /\.ts\.net$/.test(location.hostname);
  const isReady = u => typeof u === 'string' && u.includes(READY);
  // The app page's HTTP status, 0 when nothing answered.
  async function probe(url) {
    try { return (await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(5000) })).status; } catch (_) { return 0; }
  }
  const good = status => status >= 200 && status < 300;
  const answers = async url => good(await probe(url));
  const readyUrl = (id, name, to) => { const u = new URL(READY, location.href); u.searchParams.set('id', id); if (to) u.searchParams.set('to', to); u.searchParams.set('name', name); return u.pathname + u.search; };

  function create(host) {
    const listed = id => host.app(id) || (host.C.backendApps?.() || []).find(a => a?.id === id) || null;
    const installing = id => (host.C.installs?.list?.() || []).some(r => r?.id === id && r.state === 'installing');
    const known = id => !!listed(id) || installing(id);
    const waits = new Map();   // app id -> its wait: one reason and the facts it is picked from
    const waitOf = id => { if (!waits.has(id)) waits.set(id, { reason: 'waiting', since: Date.now(), refusals: 0, status: 0, gone: false, ours: false, error: '' }); return waits.get(id); };
    const nameOf = (id, w = host.win(id)) => host.app(id)?.name || (w && new URL(w.url, location.href).searchParams.get('name')) || id;
    const the = name => (name === 'Importer' ? 'the Importer' : name);

    /* ---------- the one reason ---------- */
    function reasonOf(id) {
      const s = waitOf(id), app = listed(id), page = host.app(id)?.url;
      if (s.ours) return 'installing';
      if (!page && ['failed', 'no-store'].includes(s.reason)) return s.reason;   // until Try again, or the app is there after all
      if (!page && installing(id)) return 'installing';
      if (s.gone) return 'missing';
      if (s.refusals > 1) return 'refused';   // twice in a row: a route can blink while it is made
      if (Date.now() - s.since < SLOW) return 'waiting';
      // Running, and the box has no page for it at this address: the same as a refusal (welcome.js pageless).
      return !ownAddress() && app && !app.url && (app.status == null || app.status === 'running') ? 'refused' : 'slow';
    }
    const again = id => { Object.assign(waitOf(id), { reason: 'waiting', since: Date.now(), refusals: 0 }); tell(id); waitOf(id).wake?.(); };

    /* ---------- Tailscale, only read ---------- */
    let phoneSetup = null;
    // here | checking | connected (elsewhere) | setup (Settings › Devices can do it) | unknown | byhand. A lost connection
    // keeps the last answer (pc.view), so a connected Wizard is never told to connect.
    function tailscale() {
      if (ownAddress()) return { at: 'here' };
      phoneSetup ||= window.WizPhoneConnect?.create?.({ onChange: () => { for (const id of waits.keys()) tell(id); } }) || null;
      if (!phoneSetup) return { at: 'byhand' };
      phoneSetup.refresh(1500);
      const { status, view: v } = phoneSetup;
      if (status === 'loading') return { at: 'checking' };
      if (v?.origin && ['serving', 'phone_seen'].includes(v.step)) return v.origin === location.origin ? { at: 'here' } : { at: 'connected', origin: v.origin };
      if (['off', 'signin', 'https', 'serving'].includes(v?.step)) return { at: 'setup' };
      return { at: status === 'neterr' ? 'unknown' : 'byhand' };
    }
    // This address opens the shell only. `why`: what it refused; `retry`: what Try again does for that reason.
    function tailscaleView(name, why, retry) {
      const t = tailscale(), title = 'Connect Tailscale first', tryAgain = { action: 'Try again', act: retry };
      switch (t.at) {
        case 'checking': return { title: 'Checking Tailscale…', text: why, busy: true };
        case 'connected': return { title: 'Tailscale is connected', text: `Open Wizard at its own address, ${new URL(t.origin).host}, to use ${the(name)}.`, action: 'Open Wizard there', act: () => window.open(t.origin, '_blank', 'noopener') };
        case 'setup': return { title, text: `${why} This Wizard isn’t connected to Tailscale yet.`, action: 'Connect Tailscale', act: () => host.openDevices() };
        case 'here': return { title: `${name} can’t open here`, text: 'Your Wizard refused to open it on this device. Check that this device is signed in as this Wizard’s owner.', ...tryAgain };
        case 'unknown': return { title, text: `${why} Your Wizard can’t check its Tailscale connection right now.`, ...tryAgain };
        default: return { title, text: `${why} On the computer running your Wizard, run “sudo tailscale up” and open the sign-in link it prints. Then run “wam links” and “wam store-data”, and open Wizard at its Tailscale address.`, ...tryAgain };
      }
    }

    /* ---------- what the page shows for each reason; {} = its own "is getting ready…" ---------- */
    const VIEWS = {
      waiting: () => ({}),
      installing: (id, name) => ({ title: `Installing ${the(name)}…`, text: 'It opens right here by itself when it’s done.', busy: true }),
      missing: (id, name) => ({ title: `${name} isn’t installed`, text: 'Install it from the App Store. It opens right here when it’s done.', action: `Install ${the(name)}`, act: () => installApp(id, name) }),
      failed: (id, name) => ({ title: `Couldn’t install ${the(name)}`, text: waitOf(id).error, action: 'Try again', act: () => installApp(id, name) }),
      'no-store': (id, name) => tailscaleView(name, 'Installing needs the App Store, which opens only at your Wizard’s own private address.', () => installApp(id, name)),
      refused: (id, name) => tailscaleView(name, `${name} opens only at your Wizard’s own private address.`, () => again(id)),
      slow: (id, name) => ({ title: `${name} is taking longer than usual`, text: waitOf(id).status ? `It’s installed, but it isn’t answering (error ${waitOf(id).status}).` : 'Your Wizard hasn’t opened it yet.', action: 'Try again', act: () => again(id) }),
    };
    function tell(id) {
      const w = host.win(id); if (!w || !isReady(w.url)) return;
      const s = waitOf(id); s.reason = reasonOf(id);
      const { act, ...view } = VIEWS[s.reason](id, nameOf(id)); s.act = act;
      // '*': under the browser boundary the page's origin is opaque. Only the words above are sent.
      host.frame(w)?.contentWindow?.postMessage({ source: SOURCE, ...view }, '*');
    }
    addEventListener('message', e => {
      if (e.data?.source !== SOURCE || !e.source) return;
      const w = host.wins().find(x => x?.app === 'frame' && isReady(x.url) && host.frame(x)?.contentWindow === e.source);
      if (!w) return;
      if (e.data.event === 'hello') tell(w.appId);
      else if (e.data.event === 'act') waits.get(w.appId)?.act?.();
    });
    async function installApp(id, name) {
      const s = waitOf(id); if (s.ours) return;
      s.ours = true; tell(id);
      try {
        const base = new URL('./', document.baseURI), m = await import(new URL('store/store-install.js', base).href);
        const release = await m.listedRelease(id, { base });
        host.C.installs?.start?.({ id, job: release.id, name });   // the Apps column shows it, and a reload keeps following it
        await m.installRelease({ ...release, operation: 'install' }, { base });
        await host.C.refreshApps?.();
        Object.assign(s, { reason: 'waiting', gone: false });
        host.log?.('installed:' + id);
      } catch (e) {
        // No Store at this address (no route, or the App Manager can't tell who the owner is); an outage keeps its own words.
        s.reason = !ownAddress() && [...REFUSED, 404].includes(e?.status) ? 'no-store' : 'failed';
        s.error = String(e?.message || 'The install did not finish.');
        host.log?.('install-failed:' + id);
      } finally { Object.assign(s, { ours: false, since: Date.now() }); tell(id); s.wake?.(); }
    }
    // While its window shows the getting-ready page: the box's app list is read again now and then, and once it names the
    // app's page and that page answers, the window goes there. Until then the page is told what is in the way.
    const watching = new Set();
    async function watch(id) {
      if (watching.has(id)) return; watching.add(id);
      const s = waitOf(id);
      try {
        for (let i = 0, last = 0; ; i++) {
          const w = host.win(id); if (!w || !isReady(w.url)) return;
          if (!host.app(id)?.url && Date.now() - last > 6000) {
            last = Date.now();
            // only a list read just now says an app isn't there (a failed read keeps the old one)
            const read = await Promise.resolve(host.C.refreshApps?.()).catch(() => false);
            if (read === true || known(id)) s.gone = !known(id);
          }
          if (host.app(id)?.url) s.gone = false;   // installed meanwhile, here or on another device
          const page = host.app(id)?.url || new URL(w.url, location.href).searchParams.get('to') || '';
          if (page && !isReady(page) && !s.gone) {
            s.status = await probe(page);
            if (good(s.status)) {
              const f = host.frame(w);
              delete w.url; host.save();
              // The window is built again for the app's own page, not just pointed at it: its frame and app services were
              // made for the getting-ready page (another path, and under the browser boundary its own sandbox channel), so a
              // bare src swap left the app's own reads refused as outside its path, falling back to a sandboxed fetch the
              // box can't answer ("Load failed" in Feedback's step on a fresh Mac, Miguel, 15 Dec 2026).
              if (host.app(id)?.url && host.rebuild(w)) { host.log?.('ready:' + id + ':remount'); return; }
              if (f) f.src = page;
              host.log?.('ready:' + id); return;
            }
            s.refusals = REFUSED.includes(s.status) ? s.refusals + 1 : 0;
          }
          tell(id);
          if (s.reason === 'installing') s.since = Date.now();
          await new Promise(r => { s.wake = r; setTimeout(r, i < 30 ? 2000 : i < 400 ? 5000 : 15000); });
        }
      } finally { watching.delete(id); waits.delete(id); }
    }
    // ready(id): its page answers now. resume(): after a reload, every window still on its getting-ready page.
    const ready = async id => !!host.app(id)?.url && await answers(host.app(id).url);
    const resume = () => { for (const w of host.wins()) if (w?.app === 'frame' && isReady(w.url)) watch(w.appId); };
    return { answers, isReady, known, listed, ready, readyUrl, resume, watch };
  }
  window.WosAppReady = { create };
})();
