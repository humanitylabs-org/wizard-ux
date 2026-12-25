/* Wizard UX core: the Files screen (#23). Shared by every shell.
 *
 * Browse what's in Wizard Files (GET /wizard/files), preview any of it with the chat media viewer,
 * and attach an existing file to a chat without uploading it again (its id rides as wizard_file_ids,
 * the same contract the paperclip uses). Port of wizard-mobile ff86db8c wizardFiles.ts (normalize, kinds).
 *
 *   WosFiles.load(force)         → Promise<files[]>   (cached 30 s)
 *   WosFiles.files / ready / error
 *   WosFiles.media(f)            → a media-viewer item { url, name, mime, kind, bytes }
 *   WosFiles.panelHtml({ q, kind, attach, picked }) → the screen (attach = a composer is waiting for a pick)
 *   WosFiles.pick({ from, place }) → an app's picker of one file, from AI chats or Wizard Files (below)
 */
(() => {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const kindOf = f => /^image\//.test(f.mime) ? 'image' : /^video\//.test(f.mime) ? 'video' : /^audio\//.test(f.mime) ? (/^wizard-(voice|everywhere)-/.test(f.name) ? 'voice' : 'audio') : 'file';
  const KINDS = [['all', 'All'], ['image', 'Photos'], ['voice', 'Voice'], ['file', 'Files']];
  const fsize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b ? b + ' B' : '';
  // Wizard's own capture names carry their time: wizard-voice-2026-10-09T15-06-55-181Z.m4a, wizard-screen-2026-10-09T21-41-19-1.png
  function stamp(f) {
    const t = Date.parse(f.createdAt || '');
    if (isFinite(t)) return t;
    const m = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?(Z)?/.exec(f.name);
    if (!m) return NaN;
    const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5] || '000'}${m[6] ? 'Z' : ''}`;
    return Date.parse(iso);
  }
  function normalize(payload) {
    const list = Array.isArray(payload?.files) ? payload.files : Array.isArray(payload) ? payload : [];
    return list.map(v => {
      if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !v.id) return null;
      if (v.status && v.status !== 'ready') return null;
      const f = { id: v.id, name: String(v.filename || v.name || 'file'), mime: String(v.mime || ''), bytes: Number(v.bytes) || 0, source: String(v.source || ''), note: String(v.note || ''), createdAt: String(v.created_at || '') };
      f.kind = kindOf(f); f.at = stamp(f);
      return f;
    }).filter(Boolean);
  }
  const F = {
    files: [], ready: false, error: '', at: 0, loading: null,
    load(force) {
      if (F.loading) return F.loading;
      if (!force && F.ready && Date.now() - F.at < 30e3) return Promise.resolve(F.files);
      F.loading = fetch('/wizard/files', { cache: 'no-store', credentials: 'same-origin' })
        .then(r => { if (!r.ok) throw new Error(r.status === 403 ? 'Wizard sign-in needed' : `Wizard Files is unavailable (${r.status})`); return r.json(); })
        .then(j => { F.files = normalize(j); F.ready = true; F.error = ''; F.at = Date.now(); return F.files; })
        .catch(e => { F.error = String(e.message || e); return F.files; })
        .finally(() => { F.loading = null; });
      return F.loading;
    },
    normalize, kindOf,
    get(id) { return F.files.find(f => f.id === id) || null; },
    media(f) { return { id: f.id, url: `/wizard/files/${encodeURIComponent(f.id)}/content`, name: f.name, mime: f.mime, bytes: f.bytes, kind: f.kind === 'voice' ? 'audio' : f.kind }; },
    filter(q, kind) {
      const n = String(q || '').toLowerCase().trim();
      return F.files.filter(f => (!kind || kind === 'all' || f.kind === kind || (kind === 'file' && (f.kind === 'audio' || f.kind === 'video')))
        && (!n || f.name.toLowerCase().includes(n) || f.note.toLowerCase().includes(n) || f.source.toLowerCase().includes(n)));
    },
    panelHtml({ q = '', kind = 'all', attach = false, picked = [], when }) {
      const list = F.filter(q, kind).slice(0, 200);
      const label = f => f.kind === 'voice' ? 'Voice note' : f.name;
      const ic = f => f.kind === 'image' ? `<img src="${esc(F.media(f).url)}" alt="" loading="lazy" decoding="async">` : `<span class="fi-ic">${f.kind === 'voice' || f.kind === 'audio' ? '♪' : f.kind === 'video' ? '▶' : '📄'}</span>`;
      const rows = !F.ready && !F.files.length ? `<p class="ch-sheet-n">${F.error ? esc(F.error) : 'Loading Wizard Files…'}</p>`
        : !list.length ? `<p class="ch-sheet-n">${q ? `Nothing matches “${esc(q)}”.` : 'Nothing here yet.'}</p>`
          : list.map(f => {
            const on = picked.includes(f.id);
            const meta = [isFinite(f.at) && when ? when(f.at) : '', fsize(f.bytes), f.source].filter(Boolean).join(' · ');
            return `<div class="fi-row${on ? ' on' : ''}" data-fiid="${esc(f.id)}"><button type="button" class="fi-open" data-fiopen="${esc(f.id)}" aria-label="Preview ${esc(label(f))}">${ic(f)}<span class="fi-tx"><b>${esc(label(f))}</b><small>${esc(meta)}</small></span></button>`
              + `<button type="button" class="fi-att" data-fiattach="${esc(f.id)}" aria-pressed="${on}">${on ? 'Attached' : attach ? 'Attach' : 'Send in chat'}</button></div>`;
          }).join('');
      return `<div class="ch-sheet ch-files" role="dialog" aria-label="Wizard Files"><div class="ch-sheet-b fi-b">
        <div class="fi-top"><b>Files</b><small>${F.ready ? `${F.files.length} in Wizard Files` : ''}</small><button type="button" class="fi-x" data-ficlose aria-label="Close">×</button></div>
        <label class="ch-search fi-q"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input data-fiq placeholder="Search files" value="${esc(q)}" spellcheck="false" enterkeyhint="search"></label>
        <div class="fi-kinds" role="tablist">${KINDS.map(([k, l]) => `<button type="button" role="tab" data-fikind="${k}" aria-selected="${k === kind}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="fi-list">${rows}</div>
        ${attach ? `<p class="ch-sheet-n">Attached files go with your next message in this chat.</p>` : ''}</div></div>`;
    },
  };
  /* The picker an app opens with WizardApp.share.pick (Messenger's + menu; wizard-os issue 1856, switch
   * wizard/quick-file-share, off by default). Two lists: files in the owner's recent AI chats (his own and what the
   * agents sent), and the folders of Wizard Files. One tap reads that file and hands it to `place`; nothing is sent. */
  const SWITCH = 'wizard/quick-file-share', SOURCES = [['chats', 'AI chats'], ['files', 'Wizard Files']];
  const CHAT_BATCH = 20, CHAT_CONC = 3, MAX_BYTES = 32 * 1024 * 1024; // the share hand-over's own limit (share-sheet.js)
  const EXT_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' };
  const mimeOf = name => EXT_MIME[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()] || '';
  let P = null; // the open picker
  // Every file one chat's messages carry, newest last. Voice notes are talk, not files to pass on.
  function filesInChat(rows, chat) {
    const out = [], add = (m, at) => { if (m.url && !/^data:/.test(m.url) && kindOf(m) !== 'voice') out.push({ ...m, kind: kindOf(m), at, from: chat.title || 'Untitled chat' }); };
    for (const t of window.WosChat.parseRows(rows)) {
      for (const f of [...(t.u?.files || []), ...(t.steers || []).flatMap(s => s.files || [])]) if (f.id) add({ ...f, mime: f.mime || '', url: F.media({ ...f, kind: '' }).url }, t.at);
      for (const m of t.media || []) add({ ...m, mime: m.mime || '' }, t.mediaAt || t.a?.at || t.at);
    }
    return out;
  }
  // Every chat the owner has, newest first. A message search skips private agents' chats; here he picks his own file
  // from them too, and only that file is handed over.
  function ownChats(S) {
    const sealed = (window.WosAgents?.others?.() || []).filter(a => a.privacy === 'private').flatMap(a => S.candidates(a.id));
    const at = s => Date.parse(window.WizLive.cardAt(s)) || 0;
    return [...S.candidates(), ...sealed].sort((a, b) => at(b) - at(a));
  }
  // The next batch of chats, newest first; rows appear as each chat answers.
  async function scanChats(p) {
    const S = window.WizCore?.chatSearch, c = p.chats;
    if (c.busy || !S) return;
    const all = ownChats(S), batch = all.slice(c.seen, c.seen + CHAT_BATCH);
    c.busy = true; c.seen += batch.length; c.more = all.length > c.seen; paintPick();
    const next = async () => {
      for (let s = batch.shift(); s && P === p; s = batch.shift()) {
        try {
          for (const f of filesInChat(await S.rowsOf(s, p.ctl.signal), s)) if (!c.files.some(x => x.url === f.url)) c.files.push(f);
          c.files.sort((a, b) => (b.at || 0) - (a.at || 0));
        } catch (_) { c.failed++; }
        paintPick();
      }
    };
    await Promise.all(Array.from({ length: CHAT_CONC }, next));
    c.busy = false; paintPick();
  }
  async function openFolder(p, folder) {
    const d = p.files = { folder, rows: [], busy: true, error: '' }; p.q = ''; paintPick(true);
    try {
      const r = await fetch(`/wizard/v1/user-files?folder=${encodeURIComponent(folder)}`, { cache: 'no-store', credentials: 'same-origin', signal: p.ctl.signal });
      if (r.ok) {
        d.rows = (await r.json()).entries.map(e => {
          const path = folder ? `${folder}/${e.name}` : e.name, mime = mimeOf(e.name);
          return e.is_dir ? { dir: path, name: e.name } : { name: e.name, mime, kind: kindOf({ name: e.name, mime }), bytes: e.size, at: Date.parse(e.mtime), url: `/wizard/v1/user-files/content?path=${encodeURIComponent(path)}` };
        });
      } else if (r.status === 404 || r.status === 503) { // this box has no owner-files folder: what Wizard stored itself
        await F.load(true); d.rows = F.files.map(f => ({ ...F.media(f), at: f.at, kind: f.kind })); d.error = F.error;
      } else d.error = `Wizard Files is unavailable (${r.status})`;
    } catch (_) { d.error = 'Wizard Files can’t be reached right now'; }
    d.busy = false; if (P === p && p.files === d) paintPick();
  }
  const when = at => isFinite(at) && at ? `${window.WosChat.time.day(at)} ${window.WosChat.time.clock(at)}` : '';
  function pickRow(f, i) {
    if (f.dir) return `<button type="button" class="fp-row" data-fpdir="${esc(f.dir)}"><span class="fi-ic" aria-hidden="true">📁</span><span class="fi-tx"><b>${esc(f.name)}</b></span><span aria-hidden="true">›</span></button>`;
    const big = f.bytes > MAX_BYTES, reading = P.reading === f.url;
    const ic = f.kind === 'image' && !big ? `<img src="${esc(f.url)}" alt="" loading="lazy" decoding="async">` : `<span class="fi-ic" aria-hidden="true">${f.kind === 'audio' || f.kind === 'voice' ? '♪' : f.kind === 'video' ? '▶' : '📄'}</span>`;
    const meta = big ? `${fsize(f.bytes)} · too big to attach from here (32 MB at most)` : reading ? 'Attaching…' : [f.from, when(f.at), fsize(f.bytes)].filter(Boolean).join(' · ');
    return `<button type="button" class="fp-row" data-fpfile="${i}"${big || P.reading ? ' disabled' : ''} aria-label="Attach ${esc(f.name)}">${ic}<span class="fi-tx"><b>${esc(f.name)}</b><small>${esc(meta)}</small></span></button>`;
  }
  function pickList() {
    const chats = P.from === 'chats', d = chats ? P.chats : P.files, q = P.q.toLowerCase().trim();
    const all = chats ? d.files : d.rows;
    P.shown = all.filter(f => !q || f.name.toLowerCase().includes(q) || (f.from || '').toLowerCase().includes(q));
    const note = d.busy ? (chats ? 'Looking through your chats…' : 'Loading…') : d.error || (P.shown.length ? '' : q ? `Nothing matches “${P.q.trim()}”.` : chats ? 'No files in your latest chats.' : 'This folder is empty.');
    const missed = chats && !d.busy && d.failed ? `${d.failed} ${d.failed === 1 ? 'chat' : 'chats'} couldn’t be read.` : '';
    const up = !chats && d.folder ? `<button type="button" class="fp-row" data-fpdir="${esc(d.folder.split('/').slice(0, -1).join('/'))}"><span class="fi-ic" aria-hidden="true">‹</span><span class="fi-tx"><b>${esc(d.folder.split('/').pop())}</b><small>Back to ${esc(d.folder.split('/').slice(-2, -1)[0] || 'Wizard Files')}</small></span></button>` : '';
    return up + P.shown.map(pickRow).join('') + [note, missed].filter(Boolean).map(t => `<p class="fp-note" role="status">${esc(t)}</p>`).join('')
      + (chats && d.more && !d.busy ? '<button type="button" class="fp-more" data-fpmore>Look in older chats</button>' : '');
  }
  function paintPick(top) {
    if (!P) return;
    for (const b of P.el.querySelectorAll('[data-fpfrom]')) b.setAttribute('aria-selected', String(b.dataset.fpfrom === P.from));
    const input = P.el.querySelector('[data-fpq]'), list = P.el.querySelector('.fp-list'), at = top ? 0 : list.scrollTop;
    if (input.value !== P.q) input.value = P.q;
    input.placeholder = P.from === 'chats' ? 'Search by file or chat' : 'Search this folder';
    list.innerHTML = pickList(); list.scrollTop = at;
  }
  function showSource(from) {
    P.from = from; P.q = '';
    if (from === 'chats' && !P.chats.seen) void scanChats(P); else if (from === 'files' && !P.files) void openFolder(P, ''); else paintPick(true);
  }
  async function takeFile(f) {
    const p = P; if (!f || p.reading) return;
    p.reading = f.url; paintPick();
    let file = null; try { file = await window.WosChat.asFile(f); } catch (_) { /* said below */ }
    if (P !== p) return; // closed while it was read: nothing is attached
    p.reading = '';
    if (file && p.place(file)) return void closePick();
    paintPick(); window.WosChat.K.notify('!', file ? 'Couldn’t attach this file' : 'Couldn’t read this file');
  }
  function closePick() {
    if (!P) return false;
    const p = P; P = null; p.ctl.abort(); p.el.classList.remove('on'); p.el.style.pointerEvents = 'none'; setTimeout(() => p.el.remove(), 160);
    return true;
  }
  // Back: out of a folder first, then the picker closes.
  function pickBack() {
    if (P?.from === 'files' && P.files?.folder) { void openFolder(P, P.files.folder.split('/').slice(0, -1).join('/')); return 'file-pick-folder'; }
    return closePick() ? 'file-pick' : '';
  }
  function pick({ from, place }) {
    closePick();
    const el = document.createElement('div');
    el.className = 'wos-share fp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Attach a file');
    el.innerHTML = `<div class="shs-b"><div class="fp-top"><div class="shs-t">Attach a file</div><button type="button" class="fp-x" data-fpclose aria-label="Close">×</button></div>
      <div class="fp-from" role="tablist">${SOURCES.map(([k, l]) => `<button type="button" role="tab" data-fpfrom="${k}">${l}</button>`).join('')}</div>
      <input class="fp-q" data-fpq aria-label="Search files" spellcheck="false" enterkeyhint="search"><div class="fp-list"></div></div>`;
    P = { el, place, q: '', from: '', ctl: new AbortController(), chats: { files: [], seen: 0, more: false, busy: false, failed: 0 }, files: null, shown: [], reading: '' };
    el.addEventListener('input', e => { if (P?.el === el && e.target.matches('[data-fpq]')) { P.q = e.target.value; paintPick(true); } });
    el.addEventListener('click', e => {
      if (P?.el !== el) return;
      const b = e.target.closest('button');
      if (!e.target.closest('.shs-b') || b?.matches('[data-fpclose]')) return void closePick();
      if (!b) return;
      if (b.dataset.fpfrom) return showSource(b.dataset.fpfrom);
      if (b.dataset.fpdir !== undefined) return void openFolder(P, b.dataset.fpdir);
      if (b.dataset.fpfile) return void takeFile(P.shown[+b.dataset.fpfile]);
      if (b.matches('[data-fpmore]')) void scanChats(P);
    });
    document.body.appendChild(el);
    showSource(from === 'files' ? 'files' : 'chats');
    requestAnimationFrame(() => el.classList.add('on'));
    el.querySelector('[data-fpclose]').focus({ preventScroll: true });
    return true;
  }
  const canPick = () => (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH);
  Object.assign(F, { pick, canPick, pickOpen: () => !!P, pickBack });
  window.WosFiles = F;
})();
