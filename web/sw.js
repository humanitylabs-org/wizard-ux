// WizardOS service worker: scoped to /wizard-os-home/ only, so every app on this origin installs separately.
// Network first, always: online, every request goes to Wizard exactly as before (Chrome also needs a fetch handler to
// treat the page as installable). The shell's own files (pages, scripts, styles, icons under this scope) are copied
// into one cache as they arrive, so Wizard still opens with no connection or on spotty wifi (a plane, a tunnel); the
// shell then shows its saved chat list and threads. Nothing outside the scope is cached here: chats, files, apps and
// every /wizard/* API stay network-only.
// Compose the pinned-app shell worker with, never replace, the workspace cache.
importScripts('./core/offline-session-config.js');
const CACHE = 'wos-shell-v1', PREFIX = 'wos-shell-', MAX_ENTRIES = 800;
// A page from a new release waits here until every file it loaded is saved too (the page's 'wos-shell-warm' after
// load): a spotty link that drops mid-update never leaves a new page without its files, nor deletes the old set.
const NEXT = 'wos-shell-v1-next';
const SCOPE = new URL(self.registration.scope).pathname;
// Private media and byte-range requests stay with the browser's own network stack: routing a 15 MB video through
// respondWith(fetch()) made Share/Save wait ~30 s on Android (18 Oct 2026).
const PRIVATE_MEDIA = /^\/wizard\/(?:attachments\/|files\/)/;
const RELEASE = /<meta (?:name="wos-release" content="([^"]+)"|content="([^"]+)" name="wos-release")/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  // Own prefix only: never touch another app's caches on this origin.
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE && name !== NEXT) await caches.delete(name);
  await self.clients.claim();
  await nudgeAppWindows();
})()));

/* App windows (wizard-ux#2496). An app's own window (Android's home-screen window, an installed web PWA) never reloads
 * by itself; since this release its page looks for a new Wizard when it comes back to the front or goes to the
 * background (core/single-app-session.js, core/web-update.js). When this worker takes over, and at most every five
 * minutes after, it also tells each app window to look now, so a window sitting in the background picks up the release with
 * its own guards (recording, dictation, app holds, typed text). Never a reload from here: only the page knows what
 * would be lost. */
const APP_WINDOW = /[?&]app-session=/;
let windowsAt = 0;
async function nudgeAppWindows() {
  windowsAt = Date.now();
  let list = [];
  try { list = await self.clients.matchAll({ type: 'window' }); } catch (_) { return; }
  for (const c of list) {
    let u = null; try { u = new URL(c.url); } catch (_) { continue; }
    if (!u.pathname.startsWith(SCOPE) || !APP_WINDOW.test(u.search)) continue;
    try { c.postMessage({ type: 'wos-pin-check' }); } catch (_) {}
  }
}

// Pages are cached without their query (?thread=…), so a deep link still opens offline.
const pageKey = url => { const u = new URL(url); u.search = ''; u.hash = ''; return u.href; };
const cacheable = res => !!res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected &&
  !/no-store/i.test(res.headers.get('cache-control') || '');

const versionOf = url => new URL(url).searchParams.get('v') || '';
// The stamped files a page names and loaded, by path: `Map(path → Set of versions)`.
function namedBy(html, page, urls) {
  const named = new Map();
  const add = url => { const u = new URL(url), v = u.searchParams.get('v'); if (v) named.set(u.pathname, (named.get(u.pathname) || new Set()).add(v)); };
  for (const m of html.matchAll(/(?:src|href)="([^"]+[?&]v=[^"]+)"/g)) { try { add(new URL(m[1], page).href); } catch (_) {} }
  // What the page loaded by name (skins, tweaks, modules). A file the page itself names has only the page's version.
  const own = new Set(named.keys());
  for (const u of urls) if (!own.has(new URL(u).pathname)) add(u);
  return named;
}
// One version of each file: once a newer release's page AND all its files are saved, every other version of the files
// it uses goes, so an offline start never mixes two releases. A file that did not change keeps its address
// (tools/stamp_assets.py) and its copy. Past the limit the oldest files this page does not use go first.
async function prune(named) {
  const cache = await caches.open(CACHE), keys = await cache.keys(), spare = [], used = [];
  for (const key of keys) {
    const u = new URL(key.url), v = u.searchParams.get('v'), now = named.get(u.pathname);
    if (v && now && !now.has(v)) await cache.delete(key); else (now ? used : spare).push(key);
  }
  for (const key of [...spare, ...used].slice(0, Math.max(0, spare.length + used.length - MAX_ENTRIES))) await cache.delete(key);
}
/* Is this answer the file its address names (?v=<the start of its SHA-1>)? Not while a deploy swaps the files: the old
 * page's address then answers with the new file, and saving that would hand it out again after a rollback. */
const HASH = /^[0-9a-f]{12}$/;
async function exact(url, res) {
  const v = versionOf(url), subtle = self.crypto?.subtle;
  if (!HASH.test(v) || !subtle || !res?.ok) return true;
  const sum = new Uint8Array(await subtle.digest('SHA-1', await res.clone().arrayBuffer()));
  return [...sum.subarray(0, 6)].map(b => b.toString(16).padStart(2, '0')).join('') === v;
}
// A stamped file read as its address promises. The browser's own copy of it is as good as a new download; a copy that
// turns out to be another release's is asked for once more, past that copy.
async function readStamped(req, cache) {
  const url = typeof req === 'string' ? req : req.url, how = { credentials: 'same-origin' };
  const res = await (cache ? fetch(url, { ...how, cache }) : fetch(req));
  if (await exact(url, res)) return { res, good: true };
  const again = await fetch(url, { ...how, cache: 'reload' }).catch(() => null);
  return again?.ok ? { res: again, good: await exact(url, again) } : { res, good: false };
}

// A link that is up but crawling (hotel wifi, one bar) would keep Wizard on a blank screen until the network gave
// up. Past SLOW_MS a saved copy answers instead, and the network read still lands in the background for next time.
const SLOW_MS = 3000;
async function savedCopy(req) {
  const cache = await caches.open(CACHE);
  if (req.mode !== 'navigate') return cache.match(req);
  return await cache.match(pageKey(req.url)) || await cache.match(new URL('index.html', self.registration.scope).href) || await cache.match(self.registration.scope);
}
// Opened once per start of this worker: a reload asks for every part at once, and each waited for an open of its own.
let opened = null;
const shellCache = () => opened ||= caches.open(CACHE).catch(e => { opened = null; throw e; });
async function shell(event) {
  const req = event.request, page = req.mode === 'navigate';
  // An explicit no-store read (update checks) is never answered from a saved copy, so it is never saved either.
  if (req.cache === 'no-store') return fetch(req);
  // A stamped file (?v=<version>, tools/stamp_assets.py) never changes under its URL: its saved copy is exact.
  if (!page && new URL(req.url).searchParams.has('v')) { const hit = await (await shellCache()).match(req); if (hit) return hit; }
  let timer = 0;
  const stampedFile = !page && HASH.test(versionOf(req.url));
  const network = (stampedFile ? readStamped(req) : fetch(req).then(res => ({ res, good: true }))).then(({ res, good }) => {
    if (good && cacheable(res)) {
      const copy = res.clone();
      event.waitUntil((async () => {
        // Files go straight in (stamped by content, so they never displace another release's copy); the page waits
        // in NEXT until the page reports its files loaded.
        if (!page) return (await caches.open(CACHE)).put(req, copy);
        await (await caches.open(NEXT)).put(pageKey(req.url), copy);
      })().catch(() => {}));
    }
    return res;
  });
  try {
    const first = await Promise.race([network, new Promise(r => { timer = setTimeout(() => r(null), SLOW_MS); })]);
    if (first) return first;
    const hit = await savedCopy(req);
    if (hit) { event.waitUntil(network.catch(() => {})); return hit; }
    return await network;
  } catch (error) {
    const hit = await savedCopy(req);
    if (hit) return hit;
    throw error;
  } finally { clearTimeout(timer); }
}

// After load, every page hands over what it loaded (pwa-install.js): on the first visit that is the only copy the
// worker gets; after an update it is the proof the new release is complete. Copies come from the browser's HTTP
// cache, as the page just loaded them: no file is downloaded twice (wizard-ux#3459). Only this scope's files; never sw.js, never no-store.
const inScope = url => { try { const u = new URL(url); return u.origin === self.location.origin && u.pathname.startsWith(SCOPE) && u.pathname !== SCOPE + 'sw.js'; } catch (_) { return false; } };
const isPage = url => { const p = new URL(url).pathname; return !/\.[a-z0-9]+$/i.test(p) || /\.html$/i.test(p); };
async function complete(urls) {
  const cache = await caches.open(CACHE), next = await caches.open(NEXT);
  const pages = urls.filter(isPage), files = urls.filter(u => !isPage(u));
  let named = null, release = '', missing = 0;
  for (const url of pages) {
    const key = pageKey(url);
    let res = await next.match(key);
    if (!res) {
      try { const r = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' }); if (cacheable(r)) { await next.put(key, r.clone()); res = r; } } catch (_) {}
    }
    if (res) { const html = await res.clone().text(); const is = html.match(RELEASE); if (is) { named = namedBy(html, url, files); release = is[1] || is[2]; } }
  }
  for (const url of files) {
    const u = new URL(url), v = versionOf(url);
    if (v && named?.has(u.pathname) && !named.get(u.pathname).has(v)) continue; // another release's leftover: not part of this shell
    if (await cache.match(url)) continue;
    // (a file the release has no version for carries the release's own token: nothing to check it against)
    try { const { res: r, good } = v && v === release ? { res: await fetch(url, { credentials: 'same-origin' }), good: true } : await readStamped(url, 'force-cache'); if (good && cacheable(r)) await cache.put(url, r); else missing++; }
    catch (_) { missing++; }
  }
  // Anything missing: keep the complete older set and leave the new page waiting; the next load tries again.
  if (missing) return false;
  for (const url of pages) {
    const key = pageKey(url), res = await next.match(key);
    if (res) { await cache.put(key, res); await next.delete(key); }
  }
  if (named) await prune(named);
  return true;
}
self.addEventListener('message', event => {
  const d = event.data;
  if (!d || d.type !== 'wos-shell-warm' || !Array.isArray(d.urls)) return;
  // Never cut short: a page saved without its last files cannot start offline (wizard-ux#3364).
  const urls = [...new Set(d.urls.filter(u => typeof u === 'string' && inScope(u)))];
  event.waitUntil(complete(urls).catch(() => false));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (Date.now() - windowsAt > 300e3) { windowsAt = Date.now(); event.waitUntil(nudgeAppWindows().catch(() => {})); }
  if (self.WizOfflineWorker?.handles(req)) return; // pin/shared assets already have one respondWith owner
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || PRIVATE_MEDIA.test(u.pathname)) return;
  if (!u.pathname.startsWith(SCOPE) || u.pathname === SCOPE + 'sw.js') { event.respondWith(fetch(req)); return; }
  event.respondWith(shell(event));
});
