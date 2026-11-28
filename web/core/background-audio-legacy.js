/* Delete after APK release A is installed: registry grants replace the pilot seed.
 * The phone's own media player (wizard-ux issue 1661, on for everyone): the phone app gets the playing app's own id,
 * and exactly Music and Podcasts are admitted (like only Maps gets location). */
(() => {
  'use strict';
  const pilot = 'wizard-music', MEDIA = [pilot, 'wizard-podcasts'];
  window.WizBackgroundAudioLegacy = {
    granted(appId, app) {
      if (appId !== pilot || !app?.url) return false;
      try { const u=new URL(app.url,location.href); return u.origin===location.origin && u.pathname==='/'+pilot+'/'; }
      catch (_) { return false; }
    },
    // Only the two media apps, each under its own id.
    admitted: appId => MEDIA.includes(appId),
  };
})();
