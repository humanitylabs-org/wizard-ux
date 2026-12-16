/* Wizard UX phone shell › the arc buttons around the orb while it records. Moved out of app.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). The phone shell (app.js) calls this
 * once, where the code used to be, with the names it reads, and keeps the names it returns under their old names.
 * Names app.js declares only further down are late-bound: app.js hands them over through bindLate right after it
 * declares them, before anything here can run. Values app.js changes over time (its reassigned lets, like the window list W and the desks) stay in app.js;
 * this code reads and writes them as appVars.<name>, app.js's get/set accessors on the same variables, so every
 * read and write is live. Loaded just before app.js. The body below keeps app.js's indentation so `git log -L` and
 * patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.arc = function ({ $, appVars, cancelVoice, DEV, openRec, pauseNativeTake, replyTake, saveVoiceRoute, setVoice, tick, toast, uploadVoiceFile, V, vib, voicePicker, voiceTake }) {
  // The tap that starts recording must not also press an arc button: the arc fans out from under the finger, so the
  // same tap's click lands on it (Attach is on top, so the file picker opened). A fixed time window failed on a busy
  // phone, where that click arrives late (James, 23 Oct 2026). An arc button now takes a pointer click only when the
  // press also started on it; keyboard and programmatic clicks (detail 0) are untouched.
  let arcPress = null;
  window.addEventListener('pointerdown', e => { arcPress = e.target?.closest?.('.arc') || null; }, true);
  $('#voice').addEventListener('click', e => {
    const arc = e.target.closest('.arc'); if (!arc) return;
    const pressed = arcPress === arc; arcPress = null;
    if (e.detail > 0 && !pressed) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  $('#arcCancel').addEventListener('click', () => cancelVoice());
  $('#arcPause').addEventListener('click', () => {
    if(appVars.parking)return;
    if(V.state==='paused' && window.WizAppCapture?.getState?.().recording && !V.meetingLoan){toast('🎙','Microphone held by another recording · reply remains paused');return;}
    if (V.state === 'listen' || V.state === 'command') { V.stopAsked = true; V.sendAsked = false; V.acc += performance.now() - V.t0; try { window.WosCaptureTools.setPaused(V.rec,true); } catch (e) {} if (V.native) pauseNativeTake(true); setVoice('paused'); vib(6); }
    else if (V.state === 'paused' && V.native && V.nativeStopped === V.native) { toast('⏸', 'The microphone stopped · tap the orb to send what you have'); return; }
    else if (V.state === 'paused' && !V.native && !V.rec && V.parts.length) {
      if(V.resumeNative && DEV()){
        const id=DEV().recStart(V.kind)||'';
        if(!id){toast('!','Could not resume · original reply remains paused');return;}
        V.nativeSegmentBase=V.acc;V.native=id;voiceTake(id,V.kind);replyTake(id,{...V.replyTo,custodyId:V.custodyCapture});if(V.snap?.route)saveVoiceRoute(id,V.snap.route);
        V.stopAsked=false;V.sendAsked=false;V.t0=performance.now();setVoice('listen');V.raf=requestAnimationFrame(tick);vib(6);return;
      }
      V.stopAsked = false; V.sendAsked = false;   // after a mic interruption: carry on with a fresh part
      V.t0 = performance.now(); setVoice('listen'); V.raf = requestAnimationFrame(tick); vib(6);
      openRec().catch(() => { V.acc += performance.now() - V.t0; V.resumeBlocked = true; setVoice('paused'); toast('⏸', 'The mic is busy · tap the orb to send what you have'); });
    }
    else if (V.state === 'paused') { V.stopAsked = false; V.sendAsked = false; V.t0 = performance.now(); try { window.WosCaptureTools.setPaused(V.rec,false); } catch (e) {} if (V.native) pauseNativeTake(false); setVoice('listen'); V.raf = requestAnimationFrame(tick); vib(6); }
  });
  // Attach never pauses the take (wizard-ux#2785, James, 10 Dec 2026: "when I enter the attachment menu when this is
  // recording, apparently the voice recording pauses in the background. So I'm speaking over it and it's not capturing
  // what I'm saying"). The phone app records in its own recorder service, which keeps capturing while the photo
  // picker, camera or file screen is in front, and none of them needs the mic (Camera takes a still photo). The
  // browser's recorder keeps running through its file dialog too. A take the owner paused himself stays paused.
  $('#arcAttach').addEventListener('click', () => {
    if (V.state !== 'listen' && V.state !== 'paused') return;
    const failed=V.files.filter(f=>f.error&&f.local);if(failed.length){for(const f of failed)uploadVoiceFile(f.local,V.files,f);return;}
    // Android app: the same Camera / Photo or video / File menu as the chat composer (ux#1634).
    if (window.WosContextMenu?.attach) window.WosContextMenu.attach(voicePicker, $('#arcAttach'), { label: 'Attach to this take' });
    else voicePicker.click();
  });
  pausedCapsule($, V);
  return {  };
};
/* Paused reply capsule (wizard-ux issue 3055, switch wizard/paused-reply-capsule, off by default). In a full-screen
 * phone Chats thread a paused take folds into one capsule right-aligned with Mark done, 16 px above its row: pause
 * glyph, the take's own timer, the real orb shrunk into its right end (tweak.css). Tapping the capsule opens the
 * existing Cancel / Resume / Attach buttons on a quarter arc over a scrim; the scrim, the capsule again or Back closes
 * only the fan. The buttons keep their handlers above; the orb keeps its gesture (a tap sends). Off: nothing is made. */
function pausedCapsule($, V) {
  const CAP_SWITCH = 'wizard/paused-reply-capsule';
  const device = $('#device'), timer = $('#timer');
  if (!device || !timer || typeof MutationObserver === 'undefined') return;
  let cap = null, scrim = null, sizeRO = null, watched = [];
  const timeMO = new MutationObserver(() => paintTime()); // the shell rewrites #timer every frame of a take
  const on = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(CAP_SWITCH); } catch (e) { return false; } };
  const set = (k, v) => { if (device.style.getPropertyValue(k) !== v) device.style.setProperty(k, v); };
  function make() {
    cap = document.createElement('button');
    cap.type = 'button'; cap.id = 'recCap'; cap.className = 'rec-cap'; cap.setAttribute('aria-expanded', 'false');
    cap.innerHTML = '<svg viewBox="6 3 12 18" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg><span class="rec-cap-t"></span>';
    scrim = document.createElement('div'); scrim.className = 'rec-scrim'; scrim.setAttribute('aria-hidden', 'true');
    cap.addEventListener('click', () => fan(!device.classList.contains('rec-fan'), true));
    // The scrim takes the whole tap, so nothing under it (Mark done, a link) is pressed; it closes only the fan.
    scrim.addEventListener('pointerdown', e => e.preventDefault());
    scrim.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fan(false); });
    cap.hidden = scrim.hidden = true; // drawn only by the switch's tweak.css while a take is paused
    device.append(scrim, cap);
  }
  function fan(open, focus) {
    if (!cap) return;
    open = !!open && device.classList.contains('rec-cap');
    device.classList.toggle('rec-fan', open);
    if (scrim.hidden === open) scrim.hidden = !open;
    cap.setAttribute('aria-expanded', String(open));
    if (open && focus && cap.matches(':focus-visible')) requestAnimationFrame(() => $('#arcPause')?.focus());
  }
  // Where the capsule sits: its bottom 16 px above the thread's Snooze / Mark done row (or centred on the last message's
  // Copy / Share / Reply row when there is none), measured where the rows rest with the thread scrolled to its end.
  function place() {
    const dr = device.getBoundingClientRect(), th = device.querySelector('.win.full .ch-thread');
    const sc = th?.querySelector('.ch-msgs'), comp = th?.querySelector('.ch-compose'), shown = n => n.getClientRects().length > 0;
    const compTop = comp && shown(comp) ? comp.getBoundingClientRect().top : dr.bottom - 80;
    const acts = sc ? [...sc.querySelectorAll('.ch-tacts')].filter(shown).pop() : null, meta = sc ? [...sc.querySelectorAll('.msg .mmeta')].filter(shown).pop() : null;
    const rest = sc ? Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop) : 0;
    let y = compTop - 16, capR = 12;
    if (acts) {
      y = acts.getBoundingClientRect().top - rest - 16;
      // Right edge with the row's last button (Mark done); skins inset that row differently.
      const right = Math.max(0, ...[...acts.querySelectorAll('button')].filter(shown).map(b => b.getBoundingClientRect().right));
      if (right > dr.right - 48 && right <= dr.right) capR = dr.right - right;
    } else if (meta) { const r = meta.getBoundingClientRect(); y = r.top - rest + r.height / 2 + cap.offsetHeight / 2; }
    y = Math.max(dr.top + 140, Math.min(y, compTop - 8));
    // A pixel of rounding never nudges it (opening the fan re-measures): it moves only when the rows really do.
    const b = Math.round(dr.bottom - y), was = parseFloat(device.style.getPropertyValue('--cap-b'));
    if (!(Math.abs(b - was) < 2)) set('--cap-b', b + 'px');
    set('--cap-r', Math.round(capR) + 'px');
    // The last message's time / Copy / Share / Reply row ends 4 px before the capsule (it wraps when narrow). A width
    // from the row's own left edge, so the bubble can't just grow under the capsule and wrapping can't undo it.
    set('--cap-meta-w', meta ? Math.max(96, Math.round(dr.right - capR - cap.offsetWidth - 4 - meta.getBoundingClientRect().left)) + 'px' : '');
    set('--cap-scrim-b', Math.round(Math.max(0, dr.bottom - compTop)) + 'px');
  }
  function paintTime() {
    if (!cap) return;
    const t = timer.textContent.trim(), el = cap.querySelector('.rec-cap-t');
    if (el.textContent !== t) el.textContent = t;
    const label = `Recording paused at ${t}. Show Cancel, Resume and Attach`;
    if (cap.getAttribute('aria-label') !== label) cap.setAttribute('aria-label', label);
  }
  function sync() {
    const live = on() && device.dataset.voice === 'paused' && V.kind !== 'dictation'
      && device.classList.contains('orb-corner') && device.classList.contains('orb-lift') && !device.classList.contains('dictation-recording');
    if (live && !cap) make();
    if (live !== device.classList.contains('rec-cap')) device.classList.toggle('rec-cap', live);
    if (cap && cap.hidden === live) cap.hidden = !live;
    if (!live) {
      if (device.classList.contains('rec-fan')) fan(false);
      if (sizeRO) { sizeRO.disconnect(); sizeRO = null; timeMO.disconnect(); }
      return;
    }
    paintTime(); place();
    // The thread, its message list and the message bar (a multi-line draft grows it): any of them moves the capsule.
    // A repainted thread brings new nodes, so the watch follows them.
    const th = device.querySelector('.win.full .ch-thread'), parts = [device, cap, th, th?.querySelector('.ch-msgs'), th?.querySelector('.ch-compose')];
    if (typeof ResizeObserver === 'undefined' || (sizeRO && parts.every((n, i) => n === watched[i]))) return;
    if (sizeRO) sizeRO.disconnect();
    sizeRO = new ResizeObserver(() => { if (device.classList.contains('rec-cap')) sync(); });
    for (const n of parts) if (n) sizeRO.observe(n);
    watched = parts;
    timeMO.observe(timer, { childList: true, characterData: true, subtree: true });
  }
  new MutationObserver(sync).observe(device, { attributes: true, attributeFilter: ['class', 'data-voice'] });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
  window.WizCore.recCapsule = Object.freeze({ get open() { return device.classList.contains('rec-fan'); }, close: () => fan(false), sync });
}
