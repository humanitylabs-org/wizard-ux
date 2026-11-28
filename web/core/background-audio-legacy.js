/* Delete after APK release A is installed: registry grants replace the pilot seed.
 * The phone's own media player (wizard-ux issue 1661, on for everyone): the phone app gets the playing app's own id,
 * and exactly Music and Podcasts are admitted (like only Maps gets location). */
(() => {
  'use strict';
  const pilot = 'wizard-music', MEDIA = [pilot, 'wizard-podcasts'], OLD_IOS_MARKER = 'wizard/lock-screen-player';
  let oldIosPort = null;
  window.WizBackgroundAudioLegacy = {
    granted(appId, app) {
      if (appId !== pilot || !app?.url) return false;
      try { const u=new URL(app.url,location.href); return u.origin===location.origin && u.pathname==='/'+pilot+'/'; }
      catch (_) { return false; }
    },
    // Only the two media apps, each under its own id.
    admitted: appId => MEDIA.includes(appId),
    // iPhone builds made before the switch was removed expose their player port only while data-tweaks lists
    // wizard/lock-screen-player. The port is one fixed object, so read it once with the old marker and keep it.
    // Delete once every iPhone runs a build whose shim always exposes the port.
    port() {
      if (oldIosPort) return oldIosPort;
      const root = document.documentElement;
      if (!window.webkit?.messageHandlers?.wizardAudio || !root?.dataset) return null;
      const had = Object.hasOwn(root.dataset, 'tweaks'), before = root.dataset.tweaks;
      try { root.dataset.tweaks = ((before || '') + ' ' + OLD_IOS_MARKER).trim(); const p = window.wizardAudioPort; if (p?.postMessage) oldIosPort = p; }
      catch (_) {}
      finally { if (had) root.dataset.tweaks = before; else delete root.dataset.tweaks; }
      return oldIosPort;
    },
  };
})();
