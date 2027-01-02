/* An external drive for the photos (wizard-os issue 1949, switch wizard/external-drive, off by default).
 *
 * The main agent answers with a WIZARD_ACTION_V1 line whose app is `external-drive`; core/action-cards.js draws that card
 * from here. The line names only a drive, an action and when it was written: everything shown comes from the App Manager's
 * owner door (store-install/_external-drive), which answers the owner's own device and never a program on the box.
 *
 *   card    what is offered and Review, then the progress of the job started from it, with Stop
 *   sheet   the confirmation: the exact drive, what is on it, the erase warning, Mac, and the owner PIN, every time.
 *           Choosing a PIN (the first time, or after forgetting it) needs the drive unplugged and plugged back in.
 *
 * The sheet's yes carries a ticket the App Manager made when it opened: for that drive as it is now, and once. */
(() => {
  'use strict';
  if (window.WosExternalDrive) return;
  const ID = 'wizard/external-drive', APP = 'external-drive';
  const API = new URL('../store-install/_external-drive', document.currentScript?.src || location.href).href;
  const KEY = /^(erase|copy)\.(photos|only)\.([0-9a-f]{16})\.(\d{1,12})$/;
  const WORKING = ['erasing', 'copying', 'checking', 'waiting'], FRESH_MS = 15000, LIVE_MS = 3000, REPLUG_MS = 2000;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const on = () => (document.documentElement?.dataset?.tweaks || '').split(' ').includes(ID);
  const num = n => (Number(n) || 0).toLocaleString();
  const size = n => { const g = (Number(n) || 0) / 1e9; return g >= 1000 ? `${+(g / 1000).toFixed(1)} TB` : g >= 1 ? `${+g.toFixed(g < 10 ? 1 : 0)} GB` : `${Math.round(g * 1000)} MB`; };
  const many = n => n === 1 ? '1 photo or video' : `${num(n)} photos and videos`;
  let doc = null, at = 0, fail = '', reading = null, timer = 0, stopping = false;

  async function ask(body, query = '') {
    const r = await window.fetch(API + query, { credentials: 'same-origin', cache: 'no-store', ...(body ? { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1', 'Idempotency-Key': crypto.randomUUID?.() || `${Date.now()}-${Math.random()}` }, body: JSON.stringify(body) } : {}) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    const old = r.status === 404 && !d.message;
    throw Object.assign(Error(d.message || (old ? 'External drives need the newest Wizard. Update it in About & updates.' : d.error || `Your Wizard didn’t answer (${r.status})`)), { code: d.error });
  }

  // ---- the card ----
  const paint = () => window.WosActionCards?.paint?.();
  const shown = () => { try { return document.visibilityState === 'visible' && !!document.querySelector(`[data-action-card^="${APP}/"]`); } catch (_) { return false; } };
  function read(force) {
    if (reading || (!force && at && Date.now() - at < FRESH_MS)) return reading;
    at = Date.now();
    return reading = ask().then(d => { doc = d; fail = ''; }, e => { fail = e.message; }).finally(() => { reading = null; at = Date.now(); paint(); follow(); });
  }
  // While a job runs and its card is on screen; a closed chat or a hidden page asks nothing.
  function follow() {
    clearTimeout(timer); timer = 0;
    if ((WORKING.includes(doc?.job?.phase) || doc?.job?.held) && on()) timer = setTimeout(() => { timer = 0; if (shown()) void read(true); }, LIVE_MS);
  }
  const button = (act, label, cls = '') => `<button type="button" class="ch-act-btn${cls}" data-act="${act}">${esc(label)}</button>`;
  const PHASE = {
    erasing: () => 'Erasing the drive…',
    copying: j => j.files ? `Copying ${num(j.files_done)} of ${many(j.files)}` : 'Getting your photos ready…',
    checking: j => `Reading every copy back, ${num(j.checked)} of ${num(j.files)}`,
    waiting: () => 'Waiting for the drive',
  };
  const part = j => j.phase === 'copying' && j.bytes ? j.bytes_done / j.bytes : j.phase === 'checking' && j.files ? j.checked / j.files : null;
  function progress(j) {
    const live = WORKING.includes(j.phase), share = part(j), pct = share === null ? '' : ` ${Math.min(100, Math.round(share * 100))}%`;
    const title = live ? PHASE[j.phase](j) : { done: 'The drive is ready', stopped: 'Stopped', interrupted: 'The drive isn’t ready' }[j.phase] || 'The drive needs a look';
    return `<b class="ch-act-t" role="status">${j.phase === 'done' ? '✓ ' : ''}${esc(title)}</b><p class="ch-act-b">${esc(j.drive?.name)} · ${size(j.drive?.size)}</p>`
      + (pct ? `<progress class="xd-bar" max="100" value="${parseInt(pct, 10)}" aria-label="${j.phase === 'checking' ? 'Checked' : 'Copied'}">${pct}</progress>` : '')
      + (j.message ? `<p class="ch-act-note">${esc(j.message)}</p>` : live ? `<p class="ch-act-note">${j.phase === 'erasing' ? 'Don’t unplug it now.' : 'You can close this chat, it goes on.'}</p>` : '');
  }
  const ours = ([, , , drive, made]) => !!doc?.job && doc.job.drive?.id === drive && doc.job.started >= Number(made) - 5;
  // The erase of this card is done and the copy is not: going on must never erase what is already there.
  const again = m => m[2] === 'photos' && ours(m) && !!doc.drives?.find(x => x.id === m[3])?.can_copy;
  function rows(id) {
    const head = '<div class="ch-act-h"><span class="ch-act-app">External drive</span></div>', note = t => `${head}<p class="ch-act-note">${esc(t)}</p>`;
    const m = KEY.exec(id); if (!m) return note('This card can’t be read.');
    void read(false);
    if (!timer && !reading) follow();   // drawn again after its chat was closed: the progress goes on
    if (!doc) return note(fail || 'Looking at the drive…') + (fail ? `<div class="ch-act-btns">${button('xd-look', 'Try again')}</div>` : '');
    const [, action, photos, drive] = m, j = doc.job, d = doc.drives?.find(x => x.id === drive);
    const mine = ours(m), live = WORKING.includes(j?.phase);
    const act = b => b ? `<div class="ch-act-btns">${b}</div>` : '';
    if (mine && (live || j.phase === 'done')) return head + progress(j) + act(live && j.phase !== 'erasing' ? button('xd-stop', stopping ? 'Stopping…' : 'Stop', ' no') : '');
    if (!doc.able) return note(doc.why);
    const before = mine ? progress(j) : `<b class="ch-act-t">${action === 'erase' ? 'Erase and set up this drive' : 'Add your photos to this drive'}</b>`;
    if (!d) return `${head}${before}<p class="ch-act-note">The drive isn’t plugged into your Wizard.</p>${act(button('xd-look', 'Look again'))}`;
    if (d.refused) return `${head}${before}<p class="ch-act-note">${esc(d.why)}</p>${act(button('xd-look', 'Look again'))}`;
    if (live) return `${head}${before}<p class="ch-act-note">Your Wizard is still working on another drive.</p>`;
    const what = action === 'copy' || photos === 'photos' ? (doc.photos?.files ? ` · ${many(doc.photos.files)} (${size(doc.photos.bytes)})` : ' · no photos in your library yet') : '';
    return `${head}${before}${mine ? '' : `<p class="ch-act-b">${esc(d.name)} · ${size(d.size)}${esc(what)}</p>`}<p class="ch-act-note">Nothing happens until you confirm it.</p>${act(button('xd-review', again(m) ? 'Copy the rest' : mine ? 'Review again' : 'Review', ' pri'))}`;
  }
  function tap(act, id, toast) {
    const m = KEY.exec(id); if (!m) return;
    if (act === 'xd-look') void read(true);
    else if (act === 'xd-review') void review(again(m) ? ['', 'copy', 'photos', m[3]] : m, toast);
    else if (act === 'xd-stop' && !stopping) {
      stopping = true; paint();
      ask({ op: 'stop' }).catch(e => toast?.('!', e.message)).finally(() => { stopping = false; void read(true); });
    }
  }

  // ---- the confirmation ----
  let sheet = null;
  const p = t => `<p class="osu-sheet-p">${t}</p>`, row = (k, v) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  function inside(r) {
    if (!r.inside?.length) return 'Nothing we can see';
    return r.inside.map(v => {
      const name = [v.label, v.format].filter(Boolean).map(esc).join(', '), names = (v.names || []).map(esc).join(', ') + (v.more ? ` and ${num(v.more)} more` : '');
      return v.used === null ? `${name}: can’t be read here, so it may hold files` : names ? `${name}: ${size(v.used)} used<small>${names}</small>` : `${name}: no files`;
    }).join('<br>');
  }
  const pinBox = (name, label) => `<label class="xd-pin"><span>${esc(label)}</span><input data-xd="${name}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" data-1p-ignore data-lpignore="true"></label>`;
  const pinPart = s => s.create
    ? `<div class="xd-new"><b>Choose an owner PIN</b>${p('You type it each time a drive is set up. Your agent never sees it.')}
       <p class="osu-sheet-p" data-xd-plug role="status">${s.plugged ? '✓ The drive was plugged back in.' : s.gone ? 'Now plug it back in.' : 'First unplug the drive from your Wizard and plug it back in. That shows someone is really there.'}</p>
       <fieldset ${s.plugged ? '' : 'disabled'}>${pinBox('pin', 'New PIN, 6 to 12 digits')}${pinBox('again', 'The same PIN again')}</fieldset></div>`
    : `${pinBox('pin', 'Owner PIN')}<button type="button" class="wz-button quiet xd-forgot" data-xd-forgot>I forgot my PIN</button>`;
  function draw(s) {
    const r = s.r, erase = r.action === 'erase', d = r.drive, n = r.photos?.files || 0;
    const title = erase ? 'Erase this drive?' : 'Add your photos to this drive?';
    const facts = row('Drive', `${esc(d.name)}, ${size(d.size)}`) + (r.serial ? row('Serial', esc(r.serial)) : '') + row('On it now', inside(r))
      + row('On a Mac', erase ? 'Will open. It opens on Windows too (exFAT).' : d.opens_on_mac ? 'Opens' : 'May not open')
      + (r.photos ? row('Photos', n ? `${many(n)}, ${size(r.photos.bytes)}, into the folder Wizard Photos` : 'None in your library yet. Turn on Phone backup in Photos first.') : '');
    const warn = erase ? '<p class="xd-warn" role="note"><b>Everything on this drive will be erased.</b> You can’t undo this.</p>' : p('What is already on the drive stays.');
    const full = r.fits ? '' : p(`Your photos don’t fit on this drive: together they are ${size(r.photos?.bytes)}.`);
    s.el.innerHTML = `<h2 id="xd-title">${title}</h2><dl class="xd-facts">${facts}</dl>${warn}${full}${p('Your originals stay in Photos and on your phone. Nothing there is deleted.')}${r.fits ? `<div data-xd-pins>${pinPart(s)}</div>` : ''}
      <p class="xd-err" role="alert" data-xd-err></p>
      <div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-xd-no>Cancel</button>${r.fits ? `<button type="button" class="wz-button${erase ? ' xd-danger' : ''}" data-xd-yes>${erase ? 'Erase drive' : 'Copy photos'}</button>` : ''}</div>`;
    window.WzSheet?.wire?.(s.el);
    ready(s);
  }
  const value = (s, name) => s.el.querySelector(`[data-xd="${name}"]`)?.value || '';
  const ready = s => { const yes = s.el.querySelector('[data-xd-yes]'); if (yes) yes.disabled = s.busy || (s.create && !s.plugged) || value(s, 'pin').length < 6 || (s.create && !value(s, 'again')); };
  const say = (s, t) => { const e = s.el.querySelector('[data-xd-err]'); if (e) e.textContent = t; };
  // Only the line and the boxes change while he waits, so nothing he typed is lost.
  async function watchPlug(s) {
    while (sheet === s && s.create && !s.plugged) {
      await new Promise(done => setTimeout(done, REPLUG_MS));
      if (sheet !== s || document.visibilityState !== 'visible') continue;
      try {
        const got = await ask(null, `?ticket=${encodeURIComponent(s.r.ticket)}`);
        if (sheet !== s) return;
        s.gone = !got.here; s.plugged = got.replugged === true;
        const line = s.el.querySelector('[data-xd-plug]');
        const text = s.plugged ? '✓ The drive was plugged back in.' : s.gone ? 'Now plug it back in.' : line.textContent;
        if (line.textContent !== text) line.textContent = text;
        if (s.plugged) { s.el.querySelector('fieldset').disabled = false; s.el.querySelector('[data-xd="pin"]')?.focus(); }
        say(s, '');
      } catch (e) { say(s, e.message); if (['expired', 'changed', 'ambiguous', 'system'].includes(e.code)) return; }
    }
  }
  async function yes(s) {
    const pin = value(s, 'pin');
    if (!/^\d{6,12}$/.test(pin)) return say(s, 'The PIN is 6 to 12 digits.');
    if (s.create && pin !== value(s, 'again')) return say(s, 'The two PINs are not the same.');
    s.busy = true; say(s, ''); ready(s);
    try {
      const got = await ask({ op: 'approve', ticket: s.r.ticket, pin, ...(s.create ? { new_pin: true } : {}) });
      doc = { ...doc, job: got.job }; s.el.close(); paint(); void read(true);
    } catch (e) {
      s.busy = false;
      for (const i of s.el.querySelectorAll('[data-xd]')) i.value = '';
      say(s, e.message); ready(s);
      if (sheet === s) s.el.querySelector('[data-xd="pin"]')?.focus();
    }
  }
  let opening = false;
  async function review([, action, photos, drive], toast) {
    if (opening || sheet) return;
    opening = true;
    try {
      const r = await ask({ op: 'review', drive, action, photos: photos === 'photos' });
      const el = document.createElement('dialog');
      el.className = 'wz-sheet osu-sheet xd-sheet'; el.setAttribute('aria-labelledby', 'xd-title'); el.setAttribute('data-wz-no-outside-close', '');
      const s = sheet = { el, r, create: r.pin === 'create', plugged: false, gone: false, busy: false };
      el.addEventListener('input', () => { say(s, ''); ready(s); });
      el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('[data-xd]')) { e.preventDefault(); if (!s.el.querySelector('[data-xd-yes]')?.disabled) void yes(s); } });
      el.addEventListener('click', e => {
        if (e.target.closest('[data-xd-no]')) el.close();
        else if (e.target.closest('[data-xd-yes]')) void yes(s);
        else if (e.target.closest('[data-xd-forgot]')) { s.create = true; say(s, ''); s.el.querySelector('[data-xd-pins]').innerHTML = pinPart(s); ready(s); void watchPlug(s); }
      });
      el.addEventListener('close', () => { if (sheet === s) sheet = null; el.remove(); });
      draw(s);
      if (r.pin === 'locked') say(s, 'Too many wrong PINs. Wait 15 minutes, or choose a new PIN.');
      document.body.appendChild(el);
      if (window.WzSheet?.open) window.WzSheet.open(el); else el.showModal();
      if (s.create && r.fits) void watchPlug(s);
    } catch (e) { toast?.('!', e.message); void read(true); } finally { opening = false; }
  }
  try {
    document.addEventListener('visibilitychange', () => { if (on() && shown()) void read(true); });
    addEventListener('wos:tweak-choice', () => setTimeout(paint, 0));
  } catch (_) {}
  window.WosExternalDrive = Object.freeze({ APP, on, rows, tap, get sheetOpen() { return !!sheet?.el.open; },
    closeSheet() { if (!sheet?.el.open) return ''; sheet.el.close(); return 'external-drive'; } });
})();
