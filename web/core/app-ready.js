/* Wizard UX core: an app that can't open yet (wizard-ux issues 2656 and 3467), on both shells. Its window shows the
 * getting-ready page (core/app-getting-ready.html) until the box lists the app's page and that page answers; then the
 * window goes there and follows the registry again. It never spins for good: an app that refuses this address (401/403),
 * isn't installed or doesn't answer for a while gets its reason and one button (Connect Tailscale, Install, Try again).
 * This controller decides and acts; the page only shows the words it is sent and reports the tap, because under the
 * browser boundary it is an opaque sandbox. The watch goes on, so the app still opens by itself once its page answers.
 * WosAppReady.create(host): { C: WizCore, app(id) registry record, win(id) and wins() the shell's windows, frame(win),
 * save(), rebuild(win) draws the window again at the app's own page (false = can't), log? }. */
(() => {
  'use strict';
  const READY = 'core/app-getting-ready.html', SOURCE = 'wizard-getting-ready', SLOW = 90e3, REFUSED = [401, 403];
  const ownAddress = () => /\.ts\.net$/.test(location.hostname);   // the Wizard's Tailscale address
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
    const waits = new Map();   // app id -> what is known about its wait
    const waitOf = id => { if (!waits.has(id)) waits.set(id, { since: Date.now(), refused: 0, status: 0 }); return waits.get(id); };
    const nameOf = (id, w = host.win(id)) => host.app(id)?.name || (w && new URL(w.url, location.href).searchParams.get('name')) || id;
    const the = name => (name === 'Importer' ? 'the Importer' : name);
    // This Wizard's own Tailscale sign-in: the shared phone-connect (core/phone-connect.js), without its screen.
    let tailscale = null;
    const connect = () => (tailscale ||= window.WizPhoneConnect?.create?.({ onChange: () => { for (const id of waits.keys()) tell(id); } }) || null);
    const again = id => { Object.assign(waitOf(id), { since: Date.now(), refused: 0, failed: '' }); tell(id); waitOf(id).wake?.(); };

    /* This address opens the shell only: say what opens the rest. `why` is the sentence on what was refused. */
    function refusedView(id, name, why) {
      const c = connect(), v = c?.status === 'ok' ? c.view : null, retry = { action: 'Try again', act: () => again(id) };
      c?.refresh(1500);   // kept fresh for as long as this is what the page shows
      if (c?.status === 'loading') return {};
      const act = () => { void c.connect(); tell(id); };
      if (c?.starting) return { title: 'Connect Tailscale first', text: 'Starting Tailscale…', busy: true };
      if (v?.step === 'off') return { title: 'Connect Tailscale first', text: c.problem || `${why} This Wizard isn’t on Tailscale yet.`, action: c.problem ? 'Try again' : 'Connect Tailscale', act };
      if (v?.step === 'signin') return c.opened
        ? { title: 'Connect Tailscale first', text: `Sign in to Tailscale in your browser, then approve the new device ${v.device}.`, action: 'Open the sign-in page again', act }
        : { title: 'Connect Tailscale first', text: `${why} This Wizard isn’t signed in to Tailscale yet.`, action: 'Connect Tailscale', act };
      if (v?.step === 'https') return v.https
        ? { title: 'One more switch in Tailscale', text: 'Turn on HTTPS certificates, so your Wizard gets its own secure address.', action: 'Turn on HTTPS', act }
        : { title: 'Almost there', text: 'Setting up your Wizard’s secure address…', busy: true };
      if (c?.on && v.origin && v.origin !== location.origin) return { title: 'Tailscale is connected', text: `Open Wizard at its own address, ${new URL(v.origin).host}, to use ${the(name)}.`, action: 'Open Wizard there', act };
      if (ownAddress() || location.protocol === 'https:') return { title: `${name} can’t open here`, text: 'Your Wizard refused to open it on this device. Check that this device is signed in as this Wizard’s owner.', ...retry };
      return { title: 'Connect Tailscale first', text: `${why} On the computer running your Wizard, run “sudo tailscale up” and open the sign-in link it prints. Then run “wam links” and “wam store-data”, and open Wizard at its Tailscale address.`, ...retry };
    }
    // What the page shows now; {} = its own "is getting ready…".
    function viewOf(id) {
      const s = waitOf(id), name = nameOf(id), install = () => void installApp(id, name);
      if (s.installing || (!s.failed && installing(id))) return { title: `Installing ${the(name)}…`, text: 'It opens right here by itself when it’s done.', busy: true };
      if (s.failed) {
        if (!s.store) return { title: `Couldn’t install ${the(name)}`, text: s.failed, action: 'Try again', act: install };
        const view = refusedView(id, name, 'Installing needs the App Store, which opens only at your Wizard’s own private address.');
        return view.action === 'Try again' ? { ...view, act: install } : view;
      }
      if (s.missing) return { title: `${name} isn’t installed`, text: 'Install it from the App Store. It opens right here when it’s done.', action: `Install ${the(name)}`, act: install };
      const slow = Date.now() - s.since > SLOW, app = listed(id);
      // Running, and the box has no page for it at this address: the same reason as a refusal (welcome.js pageless).
      const pageless = slow && !ownAddress() && app && !app.url && (app.status == null || app.status === 'running');
      if (s.refused > 1 || pageless) return refusedView(id, name, `${name} opens only at your Wizard’s own private address.`);
      if (slow) return { title: `${name} is taking longer than usual`, text: s.status ? `It’s installed, but it isn’t answering (error ${s.status}).` : 'Your Wizard hasn’t opened it yet.', action: 'Try again', act: () => again(id) };
      return {};
    }
    function tell(id) {
      const w = host.win(id); if (!w || !isReady(w.url)) return;
      const { act, ...view } = viewOf(id); waitOf(id).act = act;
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
      const s = waitOf(id); if (s.installing) return;
      Object.assign(s, { installing: true, failed: '', store: false }); tell(id);
      try {
        const base = new URL('./', document.baseURI), m = await import(new URL('store/store-install.js', base).href);
        const release = await m.listedRelease(id, { base });
        host.C.installs?.start?.({ id, job: release.id, name });   // the Apps column shows it, and a reload keeps following it
        await m.installRelease({ ...release, operation: 'install' }, { base });
        await host.C.refreshApps?.();
        s.missing = false;
        host.log?.('installed:' + id);
      } catch (e) {
        s.failed = String(e?.message || 'The install did not finish.');
        // No Store at this address (no route, or the App Manager can't tell who the owner is); an outage keeps its own words.
        s.store = !ownAddress() && [...REFUSED, 404].includes(e?.status);
        host.log?.('install-failed:' + id);
      } finally { Object.assign(s, { installing: false, since: Date.now() }); tell(id); s.wake?.(); }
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
            if (read === true || known(id)) s.missing = !known(id);
          }
          if (host.app(id)?.url) s.missing = false;   // installed meanwhile, here or on another device
          const page = host.app(id)?.url || new URL(w.url, location.href).searchParams.get('to') || '';
          if (page && !isReady(page) && !s.missing) {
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
            s.refused = REFUSED.includes(s.status) ? s.refused + 1 : 0;   // twice in a row: a route can blink while it is made
          }
          if (s.installing || installing(id)) s.since = Date.now();
          tell(id);
          await new Promise(r => { s.wake = r; setTimeout(r, i < 30 || s.refused > 1 ? 2000 : i < 400 ? 5000 : 15000); });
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
