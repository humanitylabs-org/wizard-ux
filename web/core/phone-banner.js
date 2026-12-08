/* Get Wizard on your phone (Miguel, 8 Dec): Mac setup no longer has a phone step. While this Wizard has no phone
 * connected, a slim banner sits at the top of the desktop; tapping it opens the shared phone-connect component
 * (web/core/phone-connect.js, the same one Settings › Phones & devices shows) in a sheet: get the app, connect, scan.
 * The phone then opens straight into the existing chat (welcome.js: no onboarding on a phone joining a set-up Wizard).
 * Dismissed (×) for good on this device. On the phone shell it only tells the Wizard a phone opened it. */
(() => {
  'use strict';
  if (window.WizPhoneBanner || typeof document === 'undefined') return;
  const KEY = 'wizard.phone-banner.dismissed';
  const ANDROID = 'https://github.com/humanitylabs-org/wizard-ux/releases/latest';
    const dismissed = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  let pc = null, bar = null, sheet = null, timer = 0;

  // A phone has opened this Wizard: the Agent Service says phone_seen (the phone shell marks it, markPhoneSeen below).
  // Phones merely on the owner's Tailscale account don't count: the owner's phone is often there already.
  const phoneConnected = () => pc?.view?.step === 'phone_seen';
  // Shown only on a definite answer: Phone Setup exists here and no phone has connected yet.
  const wanted = () => !dismissed() && !!pc && pc.status === 'ok' && pc.available && !phoneConnected();

  function topPx() {
    const b = document.getElementById('bar');
    const r = b && getComputedStyle(b).visibility !== 'hidden' ? b.getBoundingClientRect() : null;
    return Math.round((r && r.height ? r.bottom : 0) + 8);
  }
  function render() {
    if (sheet) return;
    const show = wanted();
    if (!show) { bar?.remove(); bar = null; return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'pb-banner'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Get Wizard on your phone');
      bar.innerHTML = '<button type="button" class="pb-open" data-pb="open"><span class="pb-ico" aria-hidden="true">\u{1F4F1}</span><span>Get Wizard on your phone</span></button>'
        + '<button type="button" class="pb-x" data-pb="dismiss" aria-label="Dismiss">\u00d7</button>';
      bar.addEventListener('click', e => {
        const a = e.target.closest('[data-pb]')?.dataset.pb;
        if (a === 'open') openSheet();
        else if (a === 'dismiss') { try { localStorage.setItem(KEY, '1'); } catch (err) {} render(); }
      });
      document.body.appendChild(bar);
    }
    bar.style.top = topPx() + 'px';
  }

  function openSheet() {
    if (sheet) return;
    bar?.remove(); bar = null;
    sheet = document.createElement('div');
    sheet.className = 'pb-scrim';
    sheet.innerHTML = '<section class="pb-sheet" role="dialog" aria-modal="true" aria-labelledby="pb-title">'
      + '<div class="pb-head"><h3 id="pb-title">Get Wizard on your phone</h3><button type="button" class="pb-x" data-pb="close" aria-label="Close">\u00d7</button></div>'
      + '<p class="pb-step">1 \u00b7 Get the app</p>'
      + '<div class="pb-apps"><div class="pb-qr" data-qr="' + ANDROID + '"><canvas></canvas></div><p class="pb-note"><b>Android:</b> scan to download WizardOS, then open it.<br><span class="pb-muted">It also needs the Tailscale app, signed in to the same account. iPhone: coming soon.</span></p></div>'
      + '<p class="pb-step">2 \u00b7 Connect</p><div class="pb-pc"></div></section>';
    sheet.addEventListener('click', e => {
      if (e.target === sheet || e.target.closest('[data-pb="close"]')) closeSheet();
    });
    document.body.appendChild(sheet);
    pc.attach(sheet.querySelector('.pb-pc'));
    pc.refresh();
    drawQr();
  }
  function closeSheet() {
    sheet?.remove(); sheet = null; pc.attach(null);
    render();
  }
  function drawQr() {
    const box = sheet?.querySelector('.pb-qr'); if (!box) return;
    if (typeof window.qrcode !== 'function') {
      const s = document.createElement('script'); s.src = 'setup/vendor/qrcode.js'; s.onload = () => drawQr(); document.head.appendChild(s); return;
    }
    const c = box.querySelector('canvas'), q = window.qrcode(0, 'M'); q.addData(box.dataset.qr); q.make();
    const dpr = Math.max(1, Math.min(4, window.devicePixelRatio || 1)), n = q.getModuleCount(), cells = n + 4, cell = Math.max(1, Math.floor((120 * dpr) / cells)), px = cell * cells;
    c.width = px; c.height = px; c.style.width = c.style.height = (px / dpr) + 'px';
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, px, px); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + 2) * cell, (r + 2) * cell, cell, cell);
  }

  // On the phone shell over the Wizard's private (https) address: tell the Wizard a phone opened it, once, so the
  // desktop's banner goes away and its phone-connect shows connected (setup.phone_seen_at, as the Agent Service
  // itself records it when it notices a phone; off on today's boxes). Every other settings field is sent back as read.
  async function markPhoneSeen() {
    try {
      if (location.protocol !== 'https:' || localStorage.getItem('wizard.phone-seen-marked') === '1') return;
      const r = await fetch('/wizard/v1/settings', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) return;
      const setup = (await r.json())?.settings?.setup;
      if (!setup || typeof setup !== 'object') return;
      if (!setup.phone_seen_at) {
        const w = await fetch('/wizard/v1/settings', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ setup: { ...setup, phone_seen_at: new Date().toISOString() } }) });
        if (!w.ok) return;
      }
      localStorage.setItem('wizard.phone-seen-marked', '1');
    } catch (e) {}
  }

  function start() {
    if (window.top !== window) return;   // never inside a pinned app's session or any frame
    if (document.documentElement.dataset.shell === 'phone') { setTimeout(markPhoneSeen, 4000); return; }
    if (typeof window.WizPhoneConnect?.create !== 'function') return;
    pc = window.WizPhoneConnect.create({
      layout: 'desktop', brief: true, qrScript: 'setup/vendor/qrcode.js',
      active: () => !!sheet && document.visibilityState === 'visible',
      onChange: () => { if (sheet && phoneConnected()) setTimeout(() => { if (sheet && phoneConnected()) closeSheet(); }, 2500); render(); },
    });
    const tick = () => { if (!dismissed() && !sheet) pc.refresh(); };
    setTimeout(tick, 3000);
    timer = setInterval(tick, 60000);
    addEventListener('resize', () => { if (bar) bar.style.top = topPx() + 'px'; });
  }
  // Escape / Back (the shared owner list in escape-back.js): first the component's connect-another flow, then the sheet.
  window.WizPhoneBanner = { open: () => { if (pc) openSheet(); }, get shown() { return !!bar; }, get isOpen() { return !!sheet; },
    back() { if (!sheet) return false; if (!pc.back()) closeSheet(); return true; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
