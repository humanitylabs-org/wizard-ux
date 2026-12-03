/* Android Apps relay: the shell's narrow door between the Android Apps view (a hosted frame) and WizardOS native.
 *
 * Hosted frames never see native interfaces. WizardOS (0.8.9+) gives the SHELL a message port,
 * window.wizardAppsPort (AndroidX addWebMessageListener, private origin, main frame only). This relay accepts
 *   {type:'wizard-os:android', id, method, params}
 * only from a frame that is (1) one of the shell's own app iframes, (2) same origin, (3) at /android-apps/, and only
 * for the allowlisted methods. Answers go back to that frame as {type:'wizard-os:android', id, ok, result|error};
 * native pushes (install status, resume) go to every Android Apps frame as {type:'wizard-os:android-push', ...}.
 * Without the port (older WizardOS, a browser), every call answers {ok:false, error:'no-bridge'} so the view can say
 * "Update WizardOS to use Android Apps".
 */
(() => {
  'use strict';
  const T = 'wizard-os:android', PUSH = 'wizard-os:android-push';
  const METHODS = new Set(['list', 'icon', 'launch', 'openPlay', 'appInfo', 'uninstall', 'install', 'status']);
  const PATH = /^\/android-apps(\/|$)/;
  const pending = new Map(); // native id → {win, id}
  let seq = 0, listening = false;
  const log = m => { window.__androidRelayLog = (window.__androidRelayLog || []).concat(m).slice(-40); };

  const port = () => window.wizardAppsPort && typeof window.wizardAppsPort.postMessage === 'function' ? window.wizardAppsPort : null;

  // The sending window must be the content window of one of the shell's own app iframes, at /android-apps/.
  function frameOk(win, origin) {
    if (!win || win === window || origin !== location.origin) return false;
    const f = [...document.querySelectorAll('iframe.appframe')].find(x => x.contentWindow === win);
    if (!f) return false;
    try { return PATH.test(win.location.pathname); } catch (e) { return false; }
  }
  function frames() {
    return [...document.querySelectorAll('iframe.appframe')].map(f => f.contentWindow).filter(w => { try { return w && PATH.test(w.location.pathname); } catch (e) { return false; } });
  }
  function reply(win, id, ok, x) { try { win.postMessage(ok ? { type: T, id, ok: true, result: x } : { type: T, id, ok: false, error: x }, location.origin); } catch (e) {} }

  function onNative(ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (!m) return;
    if (m.type) { frames().forEach(w => { try { w.postMessage({ type: PUSH, push: m }, location.origin); } catch (e) {} }); return; }
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id);
    reply(p.win, p.id, !!m.ok, m.ok ? m.result : (m.error || 'failed'));
  }
  function listen(pt) {
    if (listening) return;
    listening = true;
    // AndroidX ports deliver replies through onmessage (and addEventListener on newer WebViews).
    if (typeof pt.addEventListener === 'function') pt.addEventListener('message', onNative); else pt.onmessage = onNative;
  }

  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || d.type !== T) return;
    if (!frameOk(ev.source, ev.origin)) { log('refused:frame'); return; }
    const id = String(d.id || '').slice(0, 64);
    if (!METHODS.has(d.method)) { log('refused:method:' + d.method); return reply(ev.source, id, false, 'unknown method'); }
    const pt = port();
    if (!pt) { log('no-bridge:' + d.method); return reply(ev.source, id, false, 'no-bridge'); }
    listen(pt);
    const nid = 'r' + (++seq);
    pending.set(nid, { win: ev.source, id });
    setTimeout(() => { if (pending.delete(nid)) reply(ev.source, id, false, 'timeout'); }, 20000);
    const params = d.params && typeof d.params === 'object' ? d.params : {};
    log('call:' + d.method);
    try { pt.postMessage(JSON.stringify({ id: nid, method: d.method, params })); }
    catch (e) { pending.delete(nid); reply(ev.source, id, false, 'no-bridge'); }
  });
  // The installed APK still names its legacy methods. The frozen adapter holds
  // that schema; this relay admits only the app host's registered owner/document.
  function legacySpec(source, appId) {
    const frame = [...document.querySelectorAll('iframe.appframe, iframe[data-own-app]')].find(f => f.contentWindow === source);
    if (!frame || !window.WizAppServices?.authorized(frame) || source.location.origin !== location.origin) throw new Error('Legacy device call refused');
    const path = new URL(frame.src, location.href).pathname;
    const spec = window.WizDeviceLegacy?.find(s => s.appId === appId && s.path === path && source.location.pathname === path);
    if (!spec) throw new Error('Legacy device call refused');
    return spec;
  }
  function resume() {
    for (const f of document.querySelectorAll('iframe.appframe, iframe[data-own-app]')) if (window.WizAppServices?.authorized(f)) {
      f.contentWindow.postMessage({type:'wizard-os:device-resume'}, location.origin);
    }
  }
  /* Native switches below are copied to the Android app as they flip. Switches are painted onto the page a little
   * after load: an off is applied once they have settled, so a start never turns a native part off and on again.
   * Settled means the 5 s timers below, never the first wos:experience: that can come before this device's own
   * switches are applied (wizard-ux issue 1865). */
  let switchesSettled = false;

  /* Camera and Attach on the side-button corner orb (wizard-os issue 655, on for everyone). Android apps 0.10.49 to
   * 0.10.65 still wait to be told it is on (they kept a copy of the old switch wizard/assist-attach), so the main page
   * tells them; newer ones have no such call. */
  try { const n = window.WizardOSNative; if (n && typeof n.assistAttachSwitch === 'function') n.assistAttachSwitch(true); } catch (_) {}

  /* The switch wizard/assist-agent-note (wizard-ux issue 1528) was dropped. Android apps 0.10.64 to 0.10.88 kept a
   * copy of it, so the main page tells them it is off; newer ones have no such call. */
  try { const n = window.WizardOSNative; if (n && typeof n.assistNoteSwitch === 'function') n.assistNoteSwitch(false); } catch (_) {}

  /* App windows (wizard-os issue 650, on for everyone). In the Android app, a notification's Open and a link inside
   * another app's own window open that app's own Android window: the one its home-screen icon opens, pinned or not.
   * Back at the app's start returns to where the link was. A link tapped in Wizard's main window (a chat link, Wizard's
   * own app view) opens the app inside Wizard (James, 30 Nov 2026). Android apps 0.10.50 to 0.10.64 still wait to be
   * told it is on (they kept a copy of the old switch wizard/app-windows), so the main page tells them; newer ones have
   * no such call. */
  try { const n = window.WizardOSNative; if (n && typeof n.appWindowsSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.appWindowsSwitch(true); } catch (_) {}

  /* Phone notifications per app (wizard-ux issue 1567, on for everyone). The Android app reads the Notifications app
   * and posts each new item under its own app, on an Android channel per app. The main page hands it the installed
   * apps' names (the channels' names). The call keeps its switch-era shape (on, names) and always says on: Android apps
   * 0.10.54 to 0.10.73 still wait to be told (they kept a copy of the old switch wizard/phone-app-notifications). */
  let notifyWas = null;
  function notifyNames() {
    const out = {};
    try { for (const a of window.WizCore?.apps?.('mobile')?.APPS || []) if (a && /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(a.id || '')) && a.name) out[a.id] = String(a.name).slice(0, 40); } catch (_) {}
    return JSON.stringify(out);
  }
  function notifySync() {
    const n = window.WizardOSNative; if (!n || typeof n.appNotifySwitch !== 'function' || window.WizHomeScreenPolicy?.mode) return;
    const names = notifyNames();
    if (names === notifyWas) return;
    notifyWas = names; try { n.appNotifySwitch(true, names); } catch (_) {}
  }
  /* What buzzes this phone per source (wizard-os issue 1197, switch wizard/phone-notify-choice, off by default): the
   * Android app applies the owner's levels (saved on the box) only while this says the switch is on. */
  let phoneWas = null;
  function phoneChoiceSync() {
    const n = window.WizardOSNative; if (!n || typeof n.phoneChoiceSwitch !== 'function' || window.WizHomeScreenPolicy?.mode) return;
    let on = false; try { on = window.WosBell?.phone?.on?.() === true; } catch (_) {}
    if ((!on && !switchesSettled) || on === phoneWas) return;
    phoneWas = on; try { n.phoneChoiceSwitch(on); } catch (_) {}
  }
  window.addEventListener('wos:experience', () => { notifySync(); phoneChoiceSync(); });
  setTimeout(() => { switchesSettled = true; notifySync(); phoneChoiceSync(); }, 5000);
  notifySync();
  /* Box-to-phone push (wizard-ux issue 1618, on for everyone). On top of the reader above, the Android app keeps one
   * line to this Wizard's Notifications app open (over Tailscale, no Google) and reads each new item at once, also while
   * the phone is locked. Android apps 0.10.67 to 0.10.86 still keep a copy of the old switch wizard/phone-push, so the
   * main page tells them it is on; newer ones have no switch and only drop that copy. */
  try { const n = window.WizardOSNative; if (n && typeof n.appPushSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.appPushSwitch(true); } catch (_) {}
  /* One quiet notification (humanitylabs-org/notifications issue 34, switch wizard/phone-quiet-push, off by default).
   * Android shows a notification while that line is open. On, the Android app shows it as the Messenger Unread line
   * (the count, or a bare line with no words when nothing is unread) instead of "Ready for app notifications". The
   * main page copies the switch there as it flips; off is only sent once the page's switches have settled (5 s), so a
   * start never flips the phone's line off and on again. */
  const QUIET_SWITCH = 'wizard/phone-quiet-push';
  let quietWas = null;
  function quietSync() {
    const n = window.WizardOSNative; if (!n || typeof n.appPushQuietSwitch !== 'function' || window.WizHomeScreenPolicy?.mode) return;
    let on = false; try { on = (document.documentElement.dataset.tweaks || '').split(' ').includes(QUIET_SWITCH); } catch (_) {}
    if (!on && !switchesSettled) return;
    if (on === quietWas) return;
    quietWas = on; try { n.appPushQuietSwitch(on); } catch (_) {}
  }
  if (typeof MutationObserver === 'function' && document.documentElement) {
    try { new MutationObserver(() => quietSync()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  }
  window.addEventListener('wos:experience', () => { quietSync(); });
  setTimeout(() => { switchesSettled = true; quietSync(); }, 5000);
  quietSync();
  /* The orb knows what you're watching (wizard-ux issue 2301, switch wizard/orb-screen-context, off by default). The
   * Android app's floating orb captures what is on screen and playing at the tap only while it is on; the main page
   * copies the switch there as it flips, the same way as the quiet notification above (off once settled). */
  const ORB_CONTEXT_SWITCH = 'wizard/orb-screen-context';
  let orbContextWas = null;
  function orbContextSync() {
    const n = window.WizardOSNative; if (!n || typeof n.orbScreenContextSwitch !== 'function' || window.WizHomeScreenPolicy?.mode) return;
    let on = false; try { on = (document.documentElement.dataset.tweaks || '').split(' ').includes(ORB_CONTEXT_SWITCH); } catch (_) {}
    if (!on && !switchesSettled) return;
    if (on === orbContextWas) return;
    orbContextWas = on; try { n.orbScreenContextSwitch(on); } catch (_) {}
  }
  if (typeof MutationObserver === 'function' && document.documentElement) {
    try { new MutationObserver(() => orbContextSync()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  }
  window.addEventListener('wos:experience', () => { orbContextSync(); });
  setTimeout(() => { orbContextSync(); }, 5000);
  orbContextSync();
  /* Location for the apps that ask for it (wizard-ux issue 1629, on for everyone). The shell decides which app frame
   * may ask (core/apps.js frameAllow); the Android app then shows Android's own location prompt and answers only for
   * this Wizard's address. Android apps 0.10.69 to 0.10.81 still keep a copy of the old switch wizard/app-location, so
   * the main page tells them it is on; newer ones have no switch and ignore the call. */
  try { const n = window.WizardOSNative; if (n && typeof n.appLocationSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.appLocationSwitch(true); } catch (_) {}
  /* Instant home-screen apps (wizard-ux issue 1830, on for everyone). A home-screen app window is a new Android window
   * with its own page, so the Android app does the work (PinInstant): skip Connecting when Wizard was just reached, show
   * the app's last screen at once, keep app files on the phone. Android apps 0.10.72 to 0.10.83 still keep a copy of the
   * old switch wizard/pin-instant-open, so the main page tells them it is on; newer ones have no switch and ignore the call. */
  try { const n = window.WizardOSNative; if (n && typeof n.pinInstantSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.pinInstantSwitch(true); } catch (_) {}
  /* One UI-style icon count (wizard-ux issue 1669, on for everyone). The Messenger home-screen icon's count is drawn
   * by the Android app (badge/BadgeLook): exact digits up to 999 in a ringless orange-red badge at the tile's corner.
   * Android apps 0.10.70 to 0.10.82 still wait to be told it is on (they kept a copy of the old switch
   * wizard/phone-badge-look), so the main page tells them; newer ones have no such call. */
  try { const n = window.WizardOSNative; if (n && typeof n.badgeLookSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.badgeLookSwitch(true); } catch (_) {}
  /* Recovery mode (wizard-ux issue 1775, on for everyone). When a start of the Android app froze or never finished, the
   * next start opens with the shell only (meeting recording and uploads paused) and a native card: Check for update,
   * Send diagnostics, Start normally. Android apps 0.10.71 to 0.10.87 still keep a copy of the old switch
   * wizard/phone-recovery-mode, so the main page tells them it is on; newer ones only drop that copy. */
  try { const n = window.WizardOSNative; if (n && typeof n.recoveryModeSwitch === 'function' && !window.WizHomeScreenPolicy?.mode) n.recoveryModeSwitch(true); } catch (_) {}
  // The installed Wizard app a page of this Wizard belongs to (the longest app address it lies under), or the app a
  // shell link names (…/wizard-os-home/?open=<id>). Wizard's own pages and anything else: null.
  function appOfLink(u) {
    const P = window.WizHomeScreenPolicy, reg = window.WizCore?.apps?.('mobile'), DL = window.WizCore?.deeplink;
    if (!P || !reg || !u || u.origin !== location.origin) return null;
    const ok = a => !!a && a.kind === 'wizard' && typeof a.url === 'string' && !!a.url && !P.isShell(a.url) && P.within(a.url, a.url);
    if (P.isShell(u.href)) { const id = DL?.isOwn?.(u) ? DL.parse(u.href)?.open : ''; const a = id ? reg.APP?.[id] : null; return ok(a) ? { app: a, path: '' } : null; }
    let best = null;
    for (const a of reg.APPS || []) if (ok(a) && P.within(u.href, a.url) && (!best || a.url.length > best.url.length)) best = a;
    return best ? { app: best, path: u.pathname + u.search + u.hash } : null;
  }
  // Open an app's own window (path: a page inside it, '' = where it was). True when the Android app opened it.
  // Wizard's main window keeps what was opened inside it (James, 30 Nov 2026: a chat link
  // or Wizard's own app view opens the app inside Wizard, with the bar and Back to the chat). Only a link that came from
  // outside Wizard (an Android notification's Open: Wizard opened with ?open=<app>, how.outside) or a link inside an
  // app's own window opens an app window; a home-screen pin opens it natively.
  function openAppWindow(id, path = '', how = {}) {
    const n = window.WizardOSNative, P = window.WizHomeScreenPolicy;
    if (!n || typeof n.openAppWindow !== 'function' || !P) return false;
    if (!P.mode && how?.outside !== true) return false;
    const a = window.WizCore?.apps?.('mobile')?.APP?.[id];
    if (!a || a.kind !== 'wizard' || !a.url || P.isShell(a.url)) return false;
    let rel = '';
    if (path) {
      let u; try { u = new URL(path, location.href); } catch (_) { return false; }
      if (u.origin !== location.origin || !P.within(u.href, a.url)) return false;
      rel = u.pathname + u.search + u.hash;
    }
    if (P.mode && P.id === a.id) return false; // already this app's window: the link stays in it
    try { return n.openAppWindow(a.id, rel, P.displayName(a) || '') === true; } catch (_) { return false; }
  }
  // A tapped link (core/links.js): true when it opened an app's own window. Only inside an app's own window: a link
  // tapped in Wizard's main window opens inside Wizard (James, 30 Nov 2026).
  function appLink(href) {
    if (typeof window.WizardOSNative?.openAppWindow !== 'function' || !window.WizHomeScreenPolicy?.mode) return false;
    let u; try { u = new URL(href, location.href); } catch (_) { return false; }
    const hit = appOfLink(u); return !!hit && openAppWindow(hit.app.id, hit.path);
  }

  window.WizAndroidRelay = { METHODS, frameOk, available: () => !!port(), resume, openAppWindow, appLink,
    legacy(source, appId, method, args = []) {
      const spec = legacySpec(source, appId);
      if (!spec.methods.includes(method) || !Array.isArray(args) || args.length > 3 || args.some(x => x !== null && !['string', 'number', 'boolean'].includes(typeof x))) throw new Error('Unknown legacy device method');
      const native = window.WizardOSNative;
      if (typeof native?.[method] !== 'function') throw new Error('no-bridge');
      return native[method](...args);
    },
    legacyAvailable(source, appId, method) {
      try { const spec = legacySpec(source, appId); return method === spec.probe && typeof window.WizardOSNative?.[method] === 'function'; }
      catch (_) { return false; }
    }
  };
})();
