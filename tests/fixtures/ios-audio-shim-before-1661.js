// The JavaScript shim of iPhone builds made before wizard-ux issue 1661 removed the switch (it shows the port only
// while data-tweaks lists wizard/lock-screen-player). Kept to prove the shell still reaches the player on those builds.
(function () {
  'use strict';
  var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.wizardAudio;
  if (!h || Object.prototype.hasOwnProperty.call(window, 'wizardAudioPort')) return;
  var SWITCH = 'wizard/lock-screen-player', live = false, inflight = {}, waiting = 0;
  // A request still on its way counts as live: turning the switch off before a load answers can still stop it.
  var port = { onmessage: null, postMessage: function (raw) {
    var id = ''; try { id = String(JSON.parse(raw).id || ''); } catch (_) {}
    if (id && !inflight[id]) { inflight[id] = 1; waiting++; }
    h.postMessage(String(raw));
  } };
  function on() { try { return (document.documentElement.dataset.tweaks || '').split(' ').indexOf(SWITCH) >= 0; } catch (_) { return false; } }
  Object.defineProperty(window, '__wizardAudioReply', { value: function (m) {
    if (!m || typeof m !== 'object') return;
    if (typeof m.live === 'boolean') live = m.live;
    if (m.id && inflight[m.id]) { delete inflight[m.id]; waiting--; }
    if (m.id && typeof port.onmessage === 'function') port.onmessage({ data: JSON.stringify(m) });
  } });
  Object.defineProperty(window, 'wizardAudioPort', { configurable: false, get: function () { return on() || live || waiting > 0 ? port : undefined; } });
})();
