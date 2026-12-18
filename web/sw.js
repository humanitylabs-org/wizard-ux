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
const RELEASE = /<meta name="wos-release" content="([^"]+)"/;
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

// One copy per release: once a newer release's page AND all its files are saved (stamped ?v=<token>,
// tools/stamp-assets.sh), files stamped with any other token go, so an offline start never mixes two releases.
async function prune(release) {
  const cache = await caches.open(CACHE), keys = await cache.keys();
  let left = keys.length;
  for (const key of keys) {
    const v = new URL(key.url).searchParams.get('v');
    if (release && v && v !== release) { await cache.delete(key); left--; }
  }
  if (left <= MAX_ENTRIES) return;
  for (const key of (await cache.keys()).slice(0, left - MAX_ENTRIES)) await cache.delete(key);
}

// A link that is up but crawling (hotel wifi, one bar) would keep Wizard on a blank screen until the network gave
// up. Past SLOW_MS a saved copy answers instead, and the network read still lands in the background for next time.
const SLOW_MS = 3000;
async function savedCopy(req) {
  const cache = await caches.open(CACHE);
  if (req.mode !== 'navigate') return cache.match(req);
  return await cache.match(pageKey(req.url)) || await cache.match(new URL('index.html', self.registration.scope).href) || await cache.match(self.registration.scope);
}
async function shell(event) {
  const req = event.request, page = req.mode === 'navigate';
  // An explicit no-store read (update checks) is never answered from a saved copy, so it is never saved either.
  if (req.cache === 'no-store') return fetch(req);
  // A stamped file (?v=<release token>, tools/stamp-assets.sh) never changes under its URL: its saved copy is exact.
  if (!page && new URL(req.url).searchParams.has('v')) { const hit = await (await caches.open(CACHE)).match(req); if (hit) return hit; }
  let timer = 0;
  const network = fetch(req).then(res => {
    if (cacheable(res)) {
      const copy = res.clone();
      event.waitUntil((async () => {
        // Files go straight in (stamped per release, so they never displace another release's copy); the page waits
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
// cache (a revalidation at most). Only this scope's files; never sw.js, never no-store.
const inScope = url => { try { const u = new URL(url); return u.origin === self.location.origin && u.pathname.startsWith(SCOPE) && u.pathname !== SCOPE + 'sw.js'; } catch (_) { return false; } };
const isPage = url => { const p = new URL(url).pathname; return !/\.[a-z0-9]+$/i.test(p) || /\.html$/i.test(p); };
async function complete(urls) {
  const cache = await caches.open(CACHE), next = await caches.open(NEXT);
  const pages = urls.filter(isPage), files = urls.filter(u => !isPage(u));
  let release = '', missing = 0;
  for (const url of pages) {
    const key = pageKey(url);
    let res = await next.match(key);
    if (!res) {
      try { const r = await fetch(url, { credentials: 'same-origin' }); if (cacheable(r)) { await next.put(key, r.clone()); res = r; } } catch (_) {}
    }
    if (res) release = (await res.clone().text()).match(RELEASE)?.[1] || release;
  }
  for (const url of files) {
    const v = new URL(url).searchParams.get('v');
    if (release && v && v !== release) continue; // another release's leftover: not part of this shell
    if (await cache.match(url)) continue;
    try { const r = await fetch(url, { credentials: 'same-origin' }); if (cacheable(r)) await cache.put(url, r); else missing++; }
    catch (_) { missing++; }
  }
  // Anything missing: keep the complete older set and leave the new page waiting; the next load tries again.
  if (missing) return false;
  for (const url of pages) {
    const key = pageKey(url), res = await next.match(key);
    if (res) { await cache.put(key, res); await next.delete(key); }
  }
  if (release) await prune(release);
  return true;
}
/* Keep chats on this device (wizard-ux issue 3132, switch wizard/keep-chats-offline): the page names the pictures of
 * its kept chats (live.js keepWorker); only those, and only when the network fails, answer from their saved copy. Until
 * a page names them (the switch or setting off) this worker does nothing new: private media stays with the browser. */
const KEEP = 'wos-chat-keep-v1';
let keepPaths = null;
async function kept(req) {
  try { return await fetch(req); } catch (error) {
    const hit = await (await caches.open(KEEP)).match(new URL(req.url).pathname);
    if (hit) return hit;
    throw error;
  }
}
self.addEventListener('message', event => {
  const d = event.data;
  if (d && d.type === 'wos-keep-chats' && Array.isArray(d.urls)) { const p = d.urls.filter(u => typeof u === 'string' && PRIVATE_MEDIA.test(u)); keepPaths = p.length ? new Set(p) : null; return; }
  if (!d || d.type !== 'wos-shell-warm' || !Array.isArray(d.urls)) return;
  const urls = [...new Set(d.urls.filter(u => typeof u === 'string' && inScope(u)))].slice(0, 400);
  event.waitUntil(complete(urls).catch(() => false));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (Date.now() - windowsAt > 300e3) { windowsAt = Date.now(); event.waitUntil(nudgeAppWindows().catch(() => {})); }
  if (self.WizOfflineWorker?.handles(req)) return; // pin/shared assets already have one respondWith owner
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (keepPaths && u.origin === self.location.origin && keepPaths.has(u.pathname)) { event.respondWith(kept(req)); return; }
  if (u.origin !== self.location.origin || PRIVATE_MEDIA.test(u.pathname)) return;
  if (!u.pathname.startsWith(SCOPE) || u.pathname === SCOPE + 'sw.js') { event.respondWith(fetch(req)); return; }
  event.respondWith(shell(event));
});
