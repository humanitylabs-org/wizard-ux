/* Wizard UX core: the link sheet, an in-app browser for links tapped inside Wizard.
 *
 * Spec (Archimedes + Claude Fable, 9 Oct 2026):
 *   - Same-origin links (our private apps and previews) open in ONE sheet over the current desk.
 *     Every other origin goes straight to the system browser: no card, no limbo.
 *   - Phone: a sheet at full height (above the dock, orb usable); ⤡ shrinks it to ~3/4. Drag the top bar down
 *     to dismiss. Desktop: a right-half pane.
 *   - One top bar: ‹ (page back; hidden at depth 1), title over domain, Keep, ↗ (not in the Android
 *     app, where it would load over the shell), ✕.
 *   - Back pops the sheet's own page stack, then dismisses. It never exits.
 *   - Same-origin image links (.png/.jpg/…) open in the media viewer, never as a raw page: fit to width,
 *     pinch to zoom, swipe between the page's images, Back closes only the viewer.
 *   - Keep turns the current page into a normal window on the current desk (through the shell's window
 *     manager), then dismisses. It never creates a desk.
 *   - A second link while the sheet is open pushes onto the same stack.
 *   - Frames are same-origin, so after every load the sheet patches the page: target=_top/_parent/_blank
 *     anchors and forms, plus window.open, load inside the sheet; pushState keeps the title current.
 *     A page can never replace the Wizard shell.
 *
 * Use: const L = WizLinks.mount({ parent, mode: 'sheet' | 'pane', onKeep(url, title), onChange(open) });
 *      L.open(url) · L.back() → bool · L.close() · L.isOpen() · L.state()
 *      asWindow(path, title) → bool: the host opens same-origin pages as its own window instead of the sheet/pane.
 *      WizLinks.intercept(root, L) wires every http(s) link inside `root` (chat bubbles) to the sheet.
 *      WizLinks.popup(href) → bool: an installed app's page as a pop-up over the current screen (wizard-os#796).
 */
(() => {
  'use strict';
  const ORIGIN = location.origin;
  const NATIVE = !!window.WizardOSNative || /WizardOS-Android\//.test(navigator.userAgent || '');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function abs(href, base) {
    try { return window.WizConfig?.localURL ? window.WizConfig.localURL(href, base || location.href) : new URL(href, base || location.href); }
    catch (_) { return null; }
  }
  function inApp(u) { return !!u && (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === ORIGIN; }
  function external(u) {
    // Android app: a main-frame navigation to another origin is handed to the system browser natively.
    // Browser / PWA: a new tab.
    try { window.open(u.href, '_blank', 'noopener'); } catch (e) { location.href = u.href; }
  }
  // Files (an APK, a PDF, an archive) are downloaded, never loaded into the sheet, where a WebView frame
  // swallows them and nothing happens (James 23 Oct 2026: the 0.10.3 Download button did nothing).
  const FILE = /\.(apk|aab|pdf|zip|7z|tar|t?gz|dmg|pkg|exe|msi|csv|xlsx?|docx?|pptx?|epub|mp3|m4a|aac|wav|flac|mp4|mov|mkv|webm)$/i;
  const isFile = u => !!u && FILE.test(u.pathname);
  const bridge = () => window.WizardOSNative || null;
  // Opening in the phone's own browser needs the native bridge for this Wizard's own pages: a plain window.open
  // on Android loads in the main frame (multiple windows are off) and would replace Wizard.
  const canBrowse = u => !!u && (!inApp(u) || !NATIVE || typeof bridge()?.openInBrowser === 'function');
  function browse(u) {
    const b = bridge();
    if (NATIVE && typeof b?.openInBrowser === 'function') { try { b.openInBrowser(u.href); return; } catch (_) {} }
    if (NATIVE && inApp(u)) return;
    external(u);
  }
  // `name`: the file name to suggest ('' lets the browser pick it); without one, the address's last part.
  function download(u, doc, name) {
    const b = bridge();
    if (NATIVE && typeof b?.download === 'function') { try { b.download(u.href); return true; } catch (_) {} }
    // Android builds before 0.10.4 have no download bridge, and a main-frame file request would arm the
    // "can't reach your Wizard" screen. Copy the link so it can be pasted into the phone's browser.
    if (NATIVE) {
      const say = t => { const n = document.createElement('div'); n.textContent = t; n.setAttribute('role', 'status');
        n.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483001;max-width:86vw;background:linear-gradient(rgba(22,14,46,.98),rgba(22,14,46,.98)),var(--wz-panel,var(--wz-base,var(--bg,#05030c)));color:#f1ecff;border:1px solid rgba(205,190,255,.18);border-radius:12px;padding:10px 14px;font:14px/1.35 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
        document.body.appendChild(n); setTimeout(() => n.remove(), 4200); };
      try { navigator.clipboard.writeText(u.href).then(() => say('Link copied · paste it into Chrome to download'), () => say('Open this link in Chrome to download: ' + u.href)); }
      catch (_) { say('Open this link in Chrome to download: ' + u.href); }
      return true;
    }
    // Browsers: an <a download> click.
    const d = doc || document, a = d.createElement('a');
    a.href = u.href; a.download = typeof name === 'string' ? name : decodeURIComponent(u.pathname.split('/').pop() || ''); a.rel = 'noopener';
    // Cross-origin inline responses may ignore download; never let them replace the shell or a hosted app.
    if (!inApp(u)) a.target = '_blank';
    d.body.appendChild(a); a.click(); a.remove(); return true;
  }
  // Images never load as a raw page (Android shows them at full pixel size, wider than the screen, no zoom).
  // They open in the shared media viewer: fit to the screen width, pinch to zoom, Back closes only the viewer.
  const IMG = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
  const isImage = u => !!u && IMG.test(u.pathname);
  function viewImage(u, doc) {
    const V = window.WosChat && window.WosChat.viewer; if (!V || !u) return false;
    const rel = x => x.origin === ORIGIN ? x.pathname + x.search : x.href;
    const item = x => ({ url: rel(x), name: decodeURIComponent(x.pathname.split('/').pop() || 'Image'), kind: 'image', mime: '' });
    // Swipe between every image linked from the same page, starting at the tapped one.
    const seen = new Set(), list = [];
    if (doc) for (const a of doc.querySelectorAll('a[href]')) { const x = abs(a.getAttribute('href'), doc.baseURI); if (x && isImage(x) && !seen.has(x.href)) { seen.add(x.href); list.push(x); } }
    if (!seen.has(u.href)) list.unshift(u);
    return V.open(list.map(item), Math.max(0, list.findIndex(x => x.href === u.href)));
  }
  // Wizard's own servers never go into Browser Reader (James, 7 Nov 2026: clips-pipeline links failed there).
  // They open the way they did before Reader: this origin in-app, every other origin in the owner's browser.
  // Reader cannot sign in to them, and its render browser is refused private/tailnet hosts anyway.
  const WIZARD_HOSTS = /(^|\.)(ts\.net|wizard\.aiwizards\.com|wizard001\.com)$/;
  const PRIVATE_HOST = /(^|\.)(localhost|local|internal|lan|home|home\.arpa)$|^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^\[|^[^.]+$/;
  function wizardHost(u) {
    const host = String(u?.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host || host === location.hostname.toLowerCase() || WIZARD_HOSTS.test(host) || PRIVATE_HOST.test(host)) return true;
    try { return host === new URL(window.WizConfig?.raw?.settings?.network?.base_url).hostname.toLowerCase(); } catch (_) { return false; }
  }
  // The one routing switch for Browser Reader. Off (the default): every outside link opens the way it did before
  // Reader, in the owner's own browser on the first tap (Android `openInBrowser`, a new tab on desktop). James,
  // 9 Nov 2026: Reader took seconds where his browser takes one, so it is no longer the default link route.
  // Reversible without a code change: WizardOS settings.json `links.reader: true` routes outside links into
  // the installed Reader again. The Browser app, its Reading list and Save are untouched either way.
  const readerLinks = () => window.WizConfig?.raw?.settings?.links?.reader === true;
  // Browser panel, core default (James, 9 Nov 2026, after the trial: "make this part of core"). On for every Wizard
  // unless WizardOS settings.json says `links.panel: false`. A tapped outside link inside the WizardOS Android app
  // opens in a browser panel over Wizard (an Android Custom Tab drawn by the phone's default browser), whose X or
  // Back returns straight to the chat. Desktop, PWA, Mac, Wizard's own and private hosts, files and the explicit
  // "Open in your browser" choices are unchanged. An APK without `openInPanel` keeps the browser route.
  // Opt out: set `"links": {"panel": false}` in settings.json; the next shell load opens links as before.
  const panelLinks = () => window.WizConfig?.raw?.settings?.links?.panel !== false;
  function outside(u) {
    const b = bridge();
    if (NATIVE && panelLinks() && !inApp(u) && !wizardHost(u) && typeof b?.openInPanel === 'function') {
      try { b.openInPanel(u.href); return; } catch (_) {}
    }
    browse(u);
  }
  // Hosts Reader could not read because they block it or need a sign-in open straight in the owner's browser on
  // the next tap (one tap, never "Reader could not read this page" first). Owner-local, hostname and time only.
  const DIRECT_KEY = 'wos.readerDirect.v1', DIRECT_TTL = 14 * 864e5, DIRECT_MAX = 200, DIRECT_REASONS = new Set(['blocked', 'signin', 'private']);
  function directHosts() { try { const v = JSON.parse(localStorage.getItem(DIRECT_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } }
  function direct(u) { const at = directHosts()[String(u?.hostname || '').toLowerCase()]; return typeof at === 'number' && Date.now() - at < DIRECT_TTL; }
  function rememberDirect(u, reason) {
    if (!DIRECT_REASONS.has(reason) || !u?.hostname) return;
    const now = Date.now(), all = directHosts(); all[u.hostname.toLowerCase()] = now;
    const kept = Object.entries(all).filter(([h, t]) => /^[a-z0-9.-]{1,253}$/.test(h) && typeof t === 'number' && now - t < DIRECT_TTL).sort((a, b) => b[1] - a[1]).slice(0, DIRECT_MAX);
    try { localStorage.setItem(DIRECT_KEY, JSON.stringify(Object.fromEntries(kept))); } catch (_) {}
  }
  // Reader asks for this when it cannot read a page it was just sent to. The phone hands it to its browser natively;
  // a desktop browser only opens a tab while the owner's tap is still fresh (a popup blocker otherwise drops it), so
  // without one this declines and Reader keeps its visible "Open in your browser" button.
  let readerHome = () => '';
  function handoff(u, reason) {
    rememberDirect(u, reason);
    const b = bridge();
    if (NATIVE) { if (typeof b?.openInBrowser !== 'function') return false; try { b.openInBrowser(u.href); return true; } catch (_) { return false; } }
    if (navigator.userActivation && !navigator.userActivation.isActive) return false;
    // Open from this window's own task: the request arrives from the Reader frame's script.
    setTimeout(() => external(u), 0); return true;
  }
  function nice(u) {
    const p = decodeURIComponent(u.pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop() || u.hostname);
    return p.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  /* Links an installed app opens itself (wizard-ux issue 3037, switch wizard/app-links, off by default). An app
   * declares other sites' links in its wizard.md `opens_links: [{match, open}]` (the box's app list carries it,
   * core/apps.js opensLinks): `match` is http(s)://<one exact host>/<path>, each `*` one path segment, the link's
   * query and #hash ignored; `open` is an address in the app's own view, `{url}` = the tapped link, encoded. A tapped
   * link that matches a running app opens that app's page in the shell's sheet (phone) or pane (desktop), whose ↗
   * opens the original site. No match, a stopped app or a page that does not answer: the link opens as before. */
  const APP_LINKS = 'wizard/app-links';
  const appLinksOn = () => { try { return (document.documentElement?.dataset?.tweaks || '').split(' ').includes(APP_LINKS); } catch (_) { return false; } };
  const LINK_MATCH = /^(https?):\/\/((?:[a-z0-9-]+\.)*[a-z0-9-]+(?::[0-9]{1,5})?)(\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/]*)$/;
  const patterns = new Map();
  function linkPattern(match) {
    if (patterns.has(match)) return patterns.get(match);
    const m = typeof match === 'string' && match.length <= 200 ? LINK_MATCH.exec(match) : null;
    const quote = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = m ? new RegExp(`^${m[1] === 'https' ? 'https?' : 'http'}://${quote(m[2])}${m[3].split('*').map(quote).join('[^/]+')}/?$`) : null;
    if (patterns.size > 256) patterns.clear();
    patterns.set(match, re); return re;
  }
  const appDir = a => { const t = abs(a?.url); if (!t || !inApp(t)) return ''; const d = t.pathname.endsWith('/') ? t.pathname : t.pathname.slice(0, t.pathname.lastIndexOf('/') + 1); return d === '/' ? '' : d; };
  // The app page a tapped link opens in, or null. `from`: the page the link was tapped in; an app's own links (its
  // "Open in X") never come back to itself.
  function appForLink(u, from) {
    if (!u || inApp(u) || !/^https?:$/.test(u.protocol) || !appLinksOn()) return null;
    const bare = `${u.protocol}//${u.host}${u.pathname}`, at = from ? abs(from) : null;
    let best = null;
    for (const kind of ['mobile', 'desktop']) {
      let list = []; try { list = window.WizCore?.apps?.(kind)?.APPS || []; } catch (_) { list = []; }
      for (const a of list) {
        if (!a || a.kind === 'native' || !a.id || !Array.isArray(a.opensLinks) || !a.opensLinks.length) continue;
        if (a.status && a.status !== 'running') continue; // installed and running only
        const dir = appDir(a); if (!dir) continue;
        if (at && inApp(at) && at.pathname.startsWith(dir)) continue;
        for (const l of a.opensLinks) {
          const re = linkPattern(l?.match);
          if (!re || !re.test(bare) || typeof l.open !== 'string' || l.open.length > 200 || !/^\/(?!\/)[^\s\\]*$/.test(l.open)) continue;
          if (l.open.split(/[?#]/)[0].split('/').includes('..')) continue;
          const t = abs(dir + l.open.slice(1).split('{url}').join(encodeURIComponent(u.href)));
          if (!t || !inApp(t) || !t.pathname.startsWith(dir)) continue;
          if (!best || l.match.length > best.weight) best = { app: a, href: t.pathname + t.search + t.hash, weight: l.match.length };
        }
      }
    }
    return best;
  }
  // The app's page answers (a stopped app's address answers 503, a gone one 404/502) within 2.5 s.
  async function answers(href) {
    let timer = 0;
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      if (ctl) timer = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(href, { credentials: 'same-origin', cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) });
      try { r.body?.cancel?.(); } catch (_) {}
      return !!r.ok;
    } catch (_) { return false; } finally { clearTimeout(timer); }
  }

  function mount({ parent, mode = 'sheet', onKeep, onChange, allowURL = () => true, asWindow = null, readerApp = () => null, readerOpen = null } = {}) {
    // Only a mount that names its Reader (the shell's) owns the identity; auxiliary mounts (App Setup) must not replace it.
    if (arguments[0]?.readerApp) readerHome = () => { const app = readerApp(), t = app?.url ? abs(app.url) : null; return t && inApp(t) ? t.pathname.replace(/[^/]*$/, '') : ''; };
    const el = document.createElement('section');
    el.className = `linksheet ${mode}`; el.setAttribute('aria-label', 'Link'); el.hidden = true;
    el.innerHTML = `<div class="ls-scrim" data-ls="close"></div><div class="ls-panel"><header class="ls-bar">
        <span class="ls-grip" aria-hidden="true"></span>
        <button class="ls-back" data-ls="back" aria-label="Back" hidden>‹</button>
        <span class="ls-title"><b></b><small></small></span>
        <button class="ls-full" data-ls="full" aria-label="Smaller" title="Smaller">⤡</button>
        <button class="ls-keep" data-ls="keep" title="Keep as a window on this desk">Keep</button>
        ${!NATIVE || typeof bridge()?.openInBrowser === 'function' ? '<button class="ls-out" data-ls="out" aria-label="Open in browser" title="Open in browser">↗</button>' : ''}
        <button class="ls-x" data-ls="close" aria-label="Close">✕</button>
      </header>
      <div class="ls-body"><i class="ls-load"></i><iframe class="ls-frame" title="Link" allow="microphone; clipboard-read; clipboard-write; fullscreen; geolocation 'none'" referrerpolicy="same-origin"></iframe></div></div>`;
    (parent || document.body).appendChild(el);
    let frame = el.querySelector('iframe'); const bar = el.querySelector('.ls-bar'), panel = el.querySelector('.ls-panel');
    // Browser owner boundary (wizard-os#133, box switch): every page in the sheet runs sandboxed (opaque origin), so an
    // app page or upload opened here cannot reach the shell. The sheet then treats it like any other-site page.
    if (window.WizBrowserBoundary?.enabled) frame.setAttribute('sandbox', window.WizBrowserBoundary.sandbox);
    let stack = [], open = false, popping = false, hideT = 0, probing = 0;

    const cur = () => stack[stack.length - 1] || null;
    function paint() {
      const c = cur(); if (!c) return;
      const u = abs(c.url);
      el.querySelector('.ls-title b').textContent = c.title || (u ? nice(u) : 'Link');
      el.querySelector('.ls-title small').textContent = u ? u.host + u.pathname : '';
      el.querySelector('.ls-back').hidden = stack.length < 2;
      const out = el.querySelector('.ls-out'), o = c.original ? abs(c.original) : null;
      if (out) { const site = o ? o.hostname.replace(/^www\./, '') : '', say = o ? `Open on ${site}` : 'Open in browser'; out.textContent = o ? `${site} ↗` : '↗'; out.setAttribute('aria-label', say); out.title = say; out.classList.toggle('ls-orig', !!o); }
    }
    function load(url) {
      if (!allowURL(abs(url))) { close(); return; }
      el.classList.add('loading');
      // Location only for a page of an app that declared it (wizard-ux issue 1629); set before the page loads.
      frame.setAttribute('allow', window.WizCore?.frameAllow?.('microphone; clipboard-read; clipboard-write; fullscreen', { url }) || "microphone; clipboard-read; clipboard-write; fullscreen; geolocation 'none'");
      try { frame.contentWindow.location.replace(url); } catch (e) { frame.src = url; }
    }
    function show() {
      if (open) return; open = true; clearTimeout(hideT);
      el.hidden = false; panel.style.transform = ''; void el.offsetWidth; el.classList.add('open');
      onChange && onChange(true);
    }
    function close() {
      probing++; if (!open) return false; open = false; unpop(); el.classList.remove('peek', 'ls-store'); { const fb = el.querySelector('[data-ls="full"]'); if (fb) { fb.textContent = '⤡'; fb.setAttribute('aria-label', 'Smaller'); fb.title = 'Smaller'; } }
      el.classList.remove('open'); panel.style.transform = '';
      hideT = setTimeout(() => { if (!open) { el.hidden = true; stack = []; try { frame.contentWindow.location.replace('about:blank'); } catch (e) {} } }, 260);
      onChange && onChange(false);
      return true;
    }
    // `from`: the page the link was tapped in, when it is not `doc` (an app frame the shell guards).
    function go(href, base, doc, from) {
      const u = abs(href, base); if (!u) return false;
      const ticket = ++probing; // a later link, Back or close drops a pending app check (below)
      if (!allowURL(u)) return true; // consumed, never navigate a forbidden shell/task
      if (inApp(u) && isImage(u) && viewImage(u, doc)) return true;
      if (isFile(u)) return download(u, doc);
      if (!inApp(u)) {
        // An installed app that opens this link (switch wizard/app-links): its page here, else the usual route.
        let by = null; try { by = appForLink(u, from || doc?.location?.href); } catch (_) { by = null; }
        if (by) {
          answers(by.href).then(ok => { if (ticket === probing && !(ok && popup(by.href, by.app, { original: u.href }))) away(u); });
          return true;
        }
        return away(u);
      }
      // Desktop: a page preview is a normal window (wizard-os#265 rule 7), not a side pane. Images and files stay above.
      if (asWindow && asWindow(u.pathname + u.search + u.hash, nice(u))) return true;
      if (cur() && cur().url === u.href) { show(); return true; }
      stack.push({ url: u.href, title: '' }); paint(); show(); load(u.href);
      return true;
    }
    // Another site's link, the way it opens without an app for it: Browser Reader when on, else the owner's browser.
    function away(u) {
      if (!readerLinks() || wizardHost(u) || direct(u)) { outside(u); return true; }
      const app = readerApp(), target = app?.url ? abs(app.url) : null;
      if (target && inApp(target)) {
        target.searchParams.set('url', u.href);
        const path = target.pathname + target.search + target.hash;
        if (readerOpen?.(path)) return true;
        return go(path);
      }
      outside(u); return true;
    }
    // An installed app's page as a pop-up over the current screen (wizard-os#796): it skips the shell's own route for
    // app links (the app's desk, window or Android window), so the page it was tapped in stays exactly as it was.
    // The app keeps its services here (theme, Back, the browser boundary channel) until the sheet closes.
    let popDetach = null, popApp = null; // popApp: the app whose services the frame has now
    function unpop() { const d = popDetach; popDetach = popApp = null; try { d?.(); } catch (_) {} }
    // original: the other site's link this page stands in for (wizard-ux issue 3037): ↗ opens that site.
    function popup(href, app, { shell = false, original = '' } = {}) {
      const u = abs(href); if (!u || !inApp(u) || !app?.id || !app?.url || !allowURL(u)) return false;
      const orig = original ? abs(original) : null;
      stack.push({ url: u.href, title: String(app.name || ''), app, shell, ...(orig && !inApp(orig) && /^https?:$/.test(orig.protocol) ? { original: orig.href } : {}) });
      place(u, app, shell);
      return true;
    }
    function place(u, app, shell) {
      unpop(); popApp = app;
      // A fresh frame that starts at the app's page: the shell's app services check a window by its frame's own src
      // (inside the app's path), and a first load adds no browser history entry, so Back stays the shell's.
      // shell: one of the shell's own pages (the App Store panel, wizard-ux issue 2234), which stays same-origin under
      // the browser boundary exactly as it does in its own window (WizBrowserBoundary.shellPage).
      const own = shell && !!window.WizBrowserBoundary?.shellPage?.(u.href);
      const fresh = document.createElement('iframe');
      for (const k of ['class', 'title', 'referrerpolicy', 'sandbox']) { const v = frame.getAttribute(k); if (v != null && !(own && k === 'sandbox')) fresh.setAttribute(k, v); }
      el.classList.toggle('ls-store', shell);
      fresh.setAttribute('allow', window.WizCore?.frameAllow?.('microphone; clipboard-read; clipboard-write; fullscreen', { url: u.href }) || "microphone; clipboard-read; clipboard-write; fullscreen; geolocation 'none'");
      fresh.src = u.href;
      frame.removeEventListener('load', onLoad); fresh.addEventListener('load', onLoad);
      frame.replaceWith(fresh); frame = fresh;
      paint(); show(); el.classList.add('loading');
      const off = window.WizAppServices?.attach?.(frame, { appId: app.id, path: app.url, isFront: () => open, isVisible: () => open, back: () => back() }) || null;
      // Under the browser boundary the page is sandboxed: its Esc only comes across as a message (no window owns
      // this frame, so nobody else steps back for it).
      const B = window.WizBrowserBoundary, shown = frame;
      const stopKeys = B?.enabled && typeof B.onInput === 'function'
        ? B.onInput((f, ev) => { if (f === shown && open && ev?.kind === 'key' && ev.type === 'keydown' && ev.key === 'Escape') back(); }) : null;
      popDetach = () => { try { stopKeys?.(); } catch (_) {} off?.(); };
    }
    function back() {
      probing++; if (!open) return false;
      if (stack.length > 1) {
        stack.pop(); popping = true; paint();
        // Back to another app's pop-up: a frame of its own again, or it would run with the closed app's services.
        const c = cur(); if (c.app && c.app.id !== popApp?.id) place(abs(c.url), c.app, c.shell); else load(c.url);
        return true;
      }
      return close();
    }

    // Every load: record where the page really is, and keep it inside the sheet.
    frame.addEventListener('load', onLoad);
    function onLoad() {
      el.classList.remove('loading');
      let win, doc; try { win = frame.contentWindow; doc = frame.contentDocument; } catch (e) { return; }
      if (!doc || doc.location.href === 'about:blank') return;
      if (!allowURL(abs(doc.location.href))) { close(); return; }
      // A bare image reached the frame anyway (redirect, no file extension): show it in the viewer instead.
      if (/^image\//.test(doc.contentType || '') && window.WosChat && window.WosChat.viewer) {
        const img = abs(doc.location.href);
        if (cur() && cur().url === img.href) { if (stack.length > 1) { stack.pop(); popping = true; paint(); load(cur().url); } else close(); }
        viewImage(img); return;
      }
      const here = doc.location.href, c = cur();
      if (c && c.url !== here) {
        // The page moved by itself (redirect, or a plain link click that we let through).
        if (popping) c.url = here; else stack.push({ url: here, title: '' });
      }
      popping = false;
      if (cur()) cur().title = (doc.title || '').trim();
      paint();
      patch(win, doc);
    }
    function patch(win, doc) {
      if (doc.__wizLinks) return; doc.__wizLinks = true;
      try { linkMenu(doc, 'body', doc.baseURI); } catch (_) {}
      doc.addEventListener('click', e => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
        const u = abs(a.getAttribute('href'), doc.baseURI); if (!u) return;
        if (!/^https?:$/.test(u.protocol)) return; // mailto:, tel:, intent:, the page's own handling
        if (inApp(u) && (isFile(u) || a.hasAttribute('download'))) { e.preventDefault(); download(u, doc); return; }
        const t = (a.getAttribute('target') || '').toLowerCase();
        if (a.hasAttribute?.('data-wizard-browse')) { e.preventDefault(); browse(u); return; }
        if (!inApp(u)) { e.preventDefault(); go(u.href, null, doc); return; }
        if (!t || t === '_self') { const h = doc.location; if (u.pathname === h.pathname && u.search === h.search && u.hash) return; } // in-page anchor
        // Every step is a replace-load driven by the sheet, so browser history never fills with frame entries
        // and Back always means "the sheet's previous page".
        e.preventDefault(); go(u.href, null, doc);
      }, true);
      // Keyboard inside the page: Esc steps back / closes; ⌘/Ctrl+Enter keeps; ⌘/Ctrl+⇧+Enter opens in the browser.
      doc.addEventListener('keydown', e => {
        if (e.key === 'Escape') { if (window.WosBack?.escape) return window.WosBack.escape(e); e.preventDefault(); e.stopPropagation(); const V = window.WosChat && window.WosChat.viewer; if (V && V.isOpen()) V.close(); else back(); return; }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); el.querySelector(e.shiftKey ? '[data-ls="out"]' : '[data-ls="keep"]')?.click(); }
      }, true);
      doc.addEventListener('submit', e => {
        const f = e.target; const t = (f.getAttribute && f.getAttribute('target') || '').toLowerCase();
        if (t && t !== '_self') f.setAttribute('target', '_self');
      }, true);
      try {
        win.open = (href) => { const u = abs(href, doc.baseURI); if (u) go(u.href, null, doc); return null; };
        const h = win.history, rep = h.replaceState.bind(h), push = h.pushState.bind(h);
        const sync = () => { const c = cur(); if (c) { try { c.url = win.location.href; c.title = (doc.title || '').trim() || c.title; } catch (e) {} paint(); } };
        // Single-page navigation updates the current entry; it never pads the shell's Back stack.
        h.pushState = function (s, t, u) { const r = rep(s, t, u); sync(); return r; };
        h.replaceState = function (s, t, u) { const r = rep(s, t, u); sync(); return r; };
        void push;
        new win.MutationObserver(() => { const c = cur(); if (c && doc.title && c.title !== doc.title.trim()) { c.title = doc.title.trim(); paint(); } })
          .observe(doc.querySelector('title') || doc.head || doc.documentElement, { childList: true, subtree: true, characterData: true });
      } catch (e) {}
    }

    el.addEventListener('click', e => {
      const b = e.target.closest('[data-ls]'); if (!b) return;
      const k = b.dataset.ls, c = cur();
      if (k === 'full') { const peek = !el.classList.contains('peek'); el.classList.toggle('peek', peek); b.textContent = peek ? '⤢' : '⤡'; b.setAttribute('aria-label', peek ? 'Full screen' : 'Smaller'); b.title = b.getAttribute('aria-label'); return; }
      if (k === 'close') { if (b.classList.contains('ls-scrim')) back(); else close(); }
      else if (k === 'back') back();
      else if (k === 'out' && c && c.original) browse(abs(c.original));
      else if (k === 'out' && c) { let url = c.url; try { url = frame.contentWindow.location.href; } catch (e) {} browse(abs(url)); }
      else if (k === 'keep' && c) {
        let url = c.url; try { url = frame.contentWindow.location.href; } catch (e) {}
        const u = abs(url), title = c.title || (u ? nice(u) : 'Page');
        close(); onKeep && onKeep(u ? u.pathname + u.search + u.hash : url, title);
      }
    });
    // Long-press the title: reload (expert gesture).
    let lpT = 0;
    el.querySelector('.ls-title').addEventListener('pointerdown', () => { lpT = setTimeout(() => { const c = cur(); if (c) load(c.url); }, 600); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => el.querySelector('.ls-title').addEventListener(t, () => clearTimeout(lpT)));

    // Phone: drag the top bar down to dismiss. Only the bar drags; the page keeps its own scroll.
    if (mode === 'sheet') {
      let y0 = null, dy = 0, t0 = 0;
      bar.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; t0 = performance.now(); el.classList.add('dragging'); try { bar.setPointerCapture(e.pointerId); } catch (x) {} });
      bar.addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = `translateY(${dy}px)`; });
      const end = () => {
        if (y0 == null) return; y0 = null; el.classList.remove('dragging');
        const v = dy / ((performance.now() - t0) || 1);
        if (dy > 120 || v > .6) close(); else panel.style.transform = '';
      };
      bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
    }

    const api = {
      el, open: go, back, close, popup,
      isOpen: () => open,
      state: () => ({ open, depth: stack.length, url: cur()?.url || '', title: cur()?.title || '' }),
    };
    // The shell's own sheet (the mount that names its Reader) also opens sandboxed apps' links (follow, below).
    if (arguments[0]?.readerApp) primary = api;
    if (arguments[0]?.readerApp || arguments[0]?.popups) popHost = api;
    return api;
  }

  /* Browser owner boundary (wizard-os#133, box switch): guardFrame cannot patch a sandboxed app page, so the page hands
   * a tapped link that leaves its window to the shell (core/app-services.js `link.open`, only right after a real tap in
   * that window) and it opens here by guardFrame's rules: `data-wizard-browse` in the owner's browser, an image of this
   * Wizard in the viewer, a file as a download, another site by the sheet's outside route, a page of this Wizard
   * through the deep link, the shell's route (an app window, a link desk) or the sheet. */
  let primary = null, popHost = null;
  /* WizLinks.popup(href) (wizard-os#796): an app that wants a link to another installed Wizard app to open as a pop-up
   * over itself, never in that app's own place (TG style's chat links, behind its own switch), asks here. True = the
   * shell's sheet (phone, the one-app window) or pane (desktop) shows it; false = not an installed app's page, this
   * Wizard itself, a file or an image, or no sheet here: the caller keeps its own route. */
  function appOf(u) {
    let best = null;
    for (const kind of ['mobile', 'desktop']) {
      let list = []; try { list = window.WizCore?.apps?.(kind)?.APPS || []; } catch (_) { list = []; }
      for (const a of list) {
        if (!a || a.kind === 'native' || !a.id || typeof a.url !== 'string') continue;
        const t = abs(a.url); if (!t || !inApp(t)) continue;
        const dir = t.pathname.endsWith('/') ? t.pathname : t.pathname.slice(0, t.pathname.lastIndexOf('/') + 1);
        if (dir === '/' || !u.pathname.startsWith(dir)) continue;
        if (!best || dir.length > best.dir.length) best = { app: a, dir };
      }
    }
    return best ? best.app : null;
  }
  function popup(href) {
    const u = abs(href); if (!u || !inApp(u) || isFile(u) || isImage(u)) return false;
    const DL = window.WizCore && window.WizCore.deeplink;
    try { if (DL?.isOwn?.(u)) return false; } catch (_) { return false; }
    const app = appOf(u), host = popHost; if (!app || !host) return false;
    return host.popup(u.href, app) === true;
  }
  function follow(frame, href, { browse: toBrowser = false } = {}) {
    const u = abs(href); if (!u || !/^https?:$/.test(u.protocol)) return false;
    if (toBrowser) { browse(u); return true; }
    if (inApp(u) && isImage(u) && viewImage(u)) return true;
    if (isFile(u)) return download(u);
    const sheet = primary || popHost; // an app's own window has only its pop-up sheet (wizard-ux issue 3410)
    if (!sheet) { if (inApp(u)) return false; outside(u); return true; }
    if (!inApp(u)) { let from = ''; try { from = frame?.getAttribute?.('src') || ''; } catch (_) {} return sheet.open(u.href, null, null, from) !== false; }
    if (window.WizAndroidRelay?.appLink?.(u.href)) return true; // a Wizard app's own Android window (wizard-os issue 650)
    const DL = window.WizCore && window.WizCore.deeplink;
    if (DL && DL.route(u.href, frame)) return true;
    if (sheet.route && sheet.route(u.href, frame)) return true;
    return sheet.open(u.href) !== false;
  }

  // Chat bubbles: every http(s) link goes through the sheet (same origin) or the system browser.
  function intercept(root, sheet, scope = '.bub, .note-line, .steps') {
    linkMenu(root, scope);
    root.addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest && e.target.closest('a[href]'); if (!a || !a.closest(scope)) return;
      // Chat-kit links that already open in place: @session threads, Wizard Files, inline media.
      if (a.hasAttribute('data-session') || a.hasAttribute('data-mlink') || a.closest('[data-mi]')) return;
      const u = abs(a.getAttribute('href')); if (!u || !/^https?:$/.test(u.protocol)) return;
      // A thread link to this app inside a Chats thread is left to chats.js, which opens it in place and
      // remembers the thread it came from (Done/Back step back to it).
      const DL0 = window.WizCore && window.WizCore.deeplink, d0 = DL0 && DL0.isOwn(u) ? DL0.parse(u.href) : null;
      if (d0 && d0.session && !d0.video && a.closest('[data-chats]')) { e.preventDefault(); return; }
      e.preventDefault(); e.stopPropagation();
      if (inApp(u) && isImage(u) && viewImage(u, a.ownerDocument)) return;
      if (isFile(u)) { download(u, a.ownerDocument); return; }
      // Inside an app's own window, a link to another Wizard app opens that app's Android window (wizard-os issue 650;
      // android-relay.js); in Wizard's main window the relay declines and the app opens inside Wizard (James, 30 Nov 2026).
      if (inApp(u) && !a.hasAttribute?.('data-wizard-browse') && window.WizAndroidRelay?.appLink?.(u.href)) return;
      // A link to this app itself (…/wizard-os-home/?session=…, ?view=…) opens in place, not in a sheet.
      const DL = window.WizCore && window.WizCore.deeplink;
      if (DL && DL.route(u.href, a)) return;
      // The phone shell can claim a link (sheet.route) to open it on a desk of its own instead of the sheet.
      if (a.hasAttribute?.('data-wizard-browse')) return browse(u);
      if (!inApp(u)) return sheet.open(u.href);
      if (sheet.route && sheet.route(u.href, a)) return;
      sheet.open(u.href);
    }, true);
  }

  /* Long-press (or right-click) a link in a chat or in a page in the link sheet: open it in your own browser,
   * download it (files), or copy it. This Wizard's own pages count too (James 23 Oct 2026).
   * (James 18 Oct 2026: links in chats mostly come from the agent, so asking the agent to open its own link added nothing.) */
  const linkMenus = new Set();
  function backMenu() {
    const close = [...linkMenus].at(-1); if (!close) return false;
    close(); return true;
  }
  function linkMenu(root, scope = '.bub, .note-line, .steps', base) {
    let menu = null, timer = 0, at = null, swallow = 0;
    let unpick = null;
    const shut = () => { linkMenus.delete(shut); if (unpick) { unpick(); unpick = null; } if (menu) { menu.remove(); menu = null; } };
    // ux#2849: the long-press that opens the menu must select nothing. Android's own long-press selection lands on
    // whatever sits under the finger (the menu's host line, the link, the message), so the menu is unselectable and,
    // while it is open, any selection the same press starts is dropped. Plain-text long-presses never open it.
    const noPick = doc => {
      const drop = () => { const s = doc.getSelection && doc.getSelection(); if (s && s.rangeCount && !s.isCollapsed) s.removeAllRanges(); };
      const stop = e => e.preventDefault();
      drop(); doc.addEventListener('selectionchange', drop); doc.addEventListener('selectstart', stop, true);
      return () => { doc.removeEventListener('selectionchange', drop); doc.removeEventListener('selectstart', stop, true); };
    };
    const show = (a, x, y) => {
      const u = abs(a.getAttribute('href'), base); if (!u || !/^https?:$/.test(u.protocol)) return false;
      const DLm = window.WizCore && window.WizCore.deeplink;
      if (inApp(u) && DLm && DLm.isOwn && DLm.isOwn(u) && !isFile(u)) return false; // Wizard's own threads/apps open in place
      const items = (canBrowse(u) ? '<button type="button" role="menuitem" data-wl="mine">Open in your browser</button>' : '')
        + (isFile(u) ? '<button type="button" role="menuitem" data-wl="dl">Download</button>' : '')
        + '<button type="button" role="menuitem" data-wl="copy">Copy link</button>';
      shut();
      const doc = a.ownerDocument;
      menu = doc.createElement('div'); menu.className = 'wiz-linkmenu'; menu.setAttribute('role', 'menu');
      menu.innerHTML = `<div class="wl-host">${esc(inApp(u) ? decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname) : u.hostname)}</div>${items}`;
      menu.style.cssText = 'position:fixed;z-index:2147483000;min-width:220px;max-width:min(300px,calc(100vw - 16px));background:var(--wz-base);color:var(--wz-text);border:1px solid var(--wz-border);border-radius:var(--wz-radius);box-shadow:0 14px 40px color-mix(in srgb,var(--wz-base) 65%,transparent);padding:6px;font:var(--wz-font-size)/1.3 var(--wz-font-ui);user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
      for (const b of menu.querySelectorAll('button')) b.style.cssText = 'display:block;width:100%;text-align:left;border:0;background:none;padding:12px 10px;font:inherit;color:inherit;border-radius:8px;cursor:pointer';
      menu.querySelector('.wl-host').style.cssText = 'padding:6px 10px 4px;font-size:var(--wz-text-sm);color:var(--wz-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      doc.body.appendChild(menu); linkMenus.add(shut); unpick = noPick(doc);
      doc.defaultView.addEventListener('pagehide', shut, { once: true });
      let freshPress = false;
      menu.addEventListener('pointerdown', () => { freshPress = true; });
      menu.addEventListener('pointercancel', () => { freshPress = false; });
      menu.addEventListener('click', e => {
        if (!freshPress && e.detail !== 0) { e.preventDefault(); e.stopImmediatePropagation(); }
        freshPress = false;
      }, true);
      if (!isFinite(x) || !isFinite(y)) { const ar = a.getBoundingClientRect(); x = ar.left; y = ar.bottom + 6; } // no pointer position: sit under the link
      const r = menu.getBoundingClientRect(), vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
      menu.style.left = Math.max(8, Math.min(x, vw - r.width - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(y, vh - r.height - 8)) + 'px';
      menu.addEventListener('click', e => {
        const b = e.target.closest('[data-wl]'); if (!b) return; e.preventDefault(); e.stopPropagation();
        if (b.dataset.wl === 'mine') { shut(); return browse(u); }
        if (b.dataset.wl === 'dl') { shut(); return download(u, doc); }
        const done = ok => { b.textContent = ok ? 'Link copied' : 'Couldn’t copy'; setTimeout(shut, 700); };
        try { (doc.defaultView.navigator.clipboard?.writeText(u.href) || Promise.reject()).then(() => done(true), () => done(false)); } catch (_) { done(false); }
      });
      setTimeout(() => doc.addEventListener('pointerdown', function off(e) { if (!menu || !menu.contains(e.target)) { shut(); doc.removeEventListener('pointerdown', off, true); } }, true), 0);
      return true;
    };
    const target = e => { const a = e.target.closest && e.target.closest('a[href]'); return a && a.closest(scope) && !a.hasAttribute('data-session') && !a.hasAttribute('data-mlink') && !a.closest('[data-mi]') ? a : null; };
    root.addEventListener('contextmenu', e => {
      const a = target(e); if (!a) return;
      clearTimeout(timer); // one press, one menu: the touch timer must not reopen it under the finger
      if (menu && Date.now() < swallow) return e.preventDefault(); // the iOS timer already opened it for this press
      if (show(a, e.clientX, e.clientY)) e.preventDefault();
    }, true);
    // iOS Safari never fires contextmenu for links: a 550 ms still touch opens the same menu.
    root.addEventListener('touchstart', e => {
      const a = target(e); if (!a || e.touches.length !== 1) return;
      const t = e.touches[0]; at = { x: t.clientX, y: t.clientY };
      clearTimeout(timer); timer = setTimeout(() => { if (show(a, at.x, at.y)) swallow = Date.now() + 700; }, 550);
    }, { passive: true, capture: true });
    root.addEventListener('touchmove', e => { const t = e.touches[0]; if (at && t && Math.hypot(t.clientX - at.x, t.clientY - at.y) > 10) clearTimeout(timer); }, { passive: true, capture: true });
    root.addEventListener('touchend', () => clearTimeout(timer), { passive: true, capture: true });
    // The finger lifting after a long-press must not also follow the link.
    root.addEventListener('click', e => { if (Date.now() < swallow && target(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }

  /* Hosted (same-origin) app frames: a link that would leave the app (another app, target=_blank/_top,
   * window.open) must never replace Wizard. On Android the WebView loads such links in the MAIN frame
   * (multiple windows are off), which is what made a tapped link take over the whole screen and need
   * several Backs. Links that stay inside the app's own path keep working as normal in-app navigation. */
  function guardFrame(win, base, sheet) {
    let doc; try { doc = win.document; } catch (e) { return; }
    if (!doc || doc.__wizLinkGuard) return; doc.__wizLinkGuard = true;
    linkMenu(doc, 'body', win.location.href);
    const home = String(base || '').split(/[?#]/)[0].replace(/[^/]*$/, '') || '/';
    const leaves = (u, tgt) => u.origin !== ORIGIN || /^_(blank|top|parent)$/i.test(tgt || '') || (home !== '/' && !u.pathname.startsWith(home));
    const go = u => {
      if (isFile(u)) return download(u, doc);
      if (u.origin !== ORIGIN) { let from = ''; try { from = win.location.href; } catch (_) {} return sheet.open(u.href, null, null, from); }
      let fe = null; try { fe = win.frameElement; } catch (e) {}
      if (window.WizAndroidRelay?.appLink?.(u.href)) return; // another app: its own Android window (wizard-os issue 650)
      // Hosted apps use the same canonical thread/app navigation as chat links.
      // Otherwise a Manager result opens a second Wizard inside the link viewer.
      const DL = window.WizCore && window.WizCore.deeplink;
      if (DL && DL.route(u.href, fe)) return;
      if (sheet.route && sheet.route(u.href, fe)) return;
      sheet.open(u.href);
    };
    doc.addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
      // Verified app-owned thread action saves its draft before native navigation.
      if (window.WizAppServices?.ownsThreadLink(win, a)) return;
      const u = abs(a.getAttribute('href'), win.location.href); if (!u || !/^https?:$/.test(u.protocol)) return;
      if (u.origin === ORIGIN && isImage(u)) { if (viewImage(u, doc)) { e.preventDefault(); e.stopPropagation(); } return; }
      if (!leaves(u, a.getAttribute('target'))) return;
      // Reader's automatic hand-off: declined (not prevented) when the original cannot open without a fresh tap.
      // Only the installed Reader's own frame may hand off and remember a host; any other app's link is an ordinary one.
      const auto = a.getAttribute?.('data-wizard-browse') === 'auto' && home !== '/' && home === readerHome();
      if (auto && (u.origin === ORIGIN || !handoff(u, a.getAttribute('data-wizard-reason') || ''))) return;
      e.preventDefault(); e.stopPropagation();
      if (auto) return;
      if (a.hasAttribute?.('data-wizard-browse')) return browse(u);
      go(u);
    }, true);
    // A form aimed at _top/_parent would replace the whole shell (desktop previews and kept pages are windows): it stays in its window.
    doc.addEventListener('submit', e => {
      const f = e.target, b = e.submitter, own = b && b.hasAttribute && b.hasAttribute('formtarget');
      const t = ((own ? b.getAttribute('formtarget') : f && f.getAttribute && f.getAttribute('target')) || '').toLowerCase();
      if (t === '_top' || t === '_parent') (own ? b : f).setAttribute(own ? 'formtarget' : 'target', '_self');
    }, true);
    try {
      const orig = win.open;
      win.open = function (href, tgt, feat) {
        const u = abs(href, win.location.href);
        if (u && /^https?:$/.test(u.protocol) && (tgt == null || tgt === '' || /^_(blank|top|parent)$/i.test(tgt))) { go(u); return null; }
        return orig.call(win, href, tgt, feat);
      };
    } catch (e) {}
  }

  window.WizLinks = { mount, intercept, guardFrame, follow, popup, download: (href, name) => { const u = abs(href); return !!u && /^https?:$/.test(u.protocol) && download(u, null, name); }, backMenu, isMenuOpen: () => linkMenus.size > 0, viewImage: href => viewImage(abs(href)), inApp: href => inApp(abs(href)) };
})();
