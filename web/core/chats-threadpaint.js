/* Wizard UX core: Chats › painting a thread.
 * Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Values chats.js changes over time (its
 * reassigned lets) stay in chats.js; this code reads and writes them as chatVars.<name>, chats.js's get/set
 * accessors on the same variables, so every read and write is live. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.threadpaint = function ({ ACT, actionLabel, agentName, agentRec, AGS, approvalHtml, attachTray, BOOM, canMarkDone, ch, chanNeeds, chanTitle, clearReading, clip, CLIP_SVG, dailyHtml, dailyName, dailyWatch, draftKey, esc, growTa, H, hasContent, inboxHeadHtml, INC, jumpPillsHtml, keepLoadedImages, keptSheet, KIT, LIVE, loadDraft, MARK_DONE_SVG, md, needsAsk, needsMark, needsShown, newChatHtml, noteIcon, noteCardsHead, noteCardsHtml, noteTactsHtml, notifOf, OUTBOX, PAGE, projects, quickLinksHtml, rebuildAround, replyBubble, replyStd, restoreSheet, rowOf, scrollBox, showBoomMessage, skelThread, STI, stiKind, syncDocumentThread, syncStream, threadActions, threadState, timeTag, turnAt, turnHtml, watchTracker, winAgent, winTitle }) {
  let echoed, localSent, pendingFor, pendingHtml, PW, reconcileSent, retryShown, threadAlive, threadErrHtml, turnsCurrent; // late-bound: chats.js declares these after the call, see bindLate
  // The live work row for sends the transcript doesn't show yet: WosWork's own row (dots, Working, the timer from the send).
  // A send counts from the tap until the box lists its run (sent, no row yet); never a failed or held one.
  const PEND_ON = ['preparing', 'queued', 'sending', 'sent'];
  // Issue 3034: the clock counts from when the box took the send (sentAt), never from createdAt, which for an orb take
  // is when recording began. A voice note still uploading or being transcribed has no agent turn yet: no clock.
  const voiceOnWay = p => !!(p.audio || p.audioFile || p.audioType) && p.state !== 'sent';
  function pendWorkHtml(c, pend, s) {
    const live = pend.filter(p => PEND_ON.includes(p.state)), sent = live.filter(p => p.state === 'sent');
    const from = sent.length ? sent : (live.length ? live : pend).filter(p => !voiceOnWay(p));
    if (!from.length) return `<details class="steps live"><summary><i class="dots"><b></b><b></b><b></b></i> ${c.stopping ? 'Stopping…' : 'Sending voice note'}</summary></details>`;
    const at = Math.min(...from.map(p => Number(p.state === 'sent' && p.sentAt) || Number(p.createdAt) || Date.now()));
    const wk = PW?.workHtml?.(c, { u: { at }, notes: [], steps: 0, work: [], media: [] }, true, s?.helperStatus);
    return wk != null && wk !== '' ? wk : `<details class="steps live"><summary><i class="dots"><b></b><b></b><b></b></i> ${c.stopping ? 'Stopping…' : 'Working'}</summary></details>`;
  }
  // Apps the agent built in this chat show beside it as previews (Jan, 26 Nov 2026; on for everyone). The agent's
  // reply carries a build link (`wam build-link`); Wizard asks the App Manager to run that exact build as a preview
  // tied to this chat, opens it beside the chat, and shows one row per app at the end of the chat: Open · Save to my
  // apps while it is a preview, Open once saved. A preview stays with its chat until the owner saves it; a newer link
  // for the same app updates it in place. Only chats with such a link get the rows.
  const BUILD_LINK = /(?:https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?)?\/wizard-os-home\/\?view=install&build=([a-z0-9-]{1,64})&sha256=([a-f0-9]{64})/g;
  // An app that is already here from the App Store stays as it is: the build runs next to it as its own copy (`app`, the
  // App Manager's `of` names the build; humanitylabs-org/wizard-health#42).
  const PV = new Map();   // `${thread}\n${id}` -> { thread, id, app, sha, state: 'preparing'|'ready'|'saved'|'offer'|'failed', error, saving }
  const pvApp = st => st.app || st.id;
  function pvRunning(id) {
    const all = window.WizCore?.appPreviews?.() || {}, k = Object.hasOwn(all, id) ? id : Object.keys(all).find(x => all[x]?.of === id);
    return k ? { ...all[k], app: k } : null;
  }
  const pvKey = (thread, id) => thread + '\n' + id;
  const pvThread = (thread, agent) => (agent ? agent + ':' + thread : thread);
  const pvName = id => window.WizCore?.appMetadata?.(id)?.name || id.split('-').map(x => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');
  const pvMs = at => typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at || '');
  // Every app the agent built in this chat, each at its newest link, in the order they first appeared.
  function chatBuilds(turns) {
    const out = new Map();
    for (const t of turns) {
      const a = t.a; if (!a?.text) continue;
      for (const m of String(a.text).matchAll(BUILD_LINK)) { const prev = out.get(m[1]); out.set(m[1], { id: m[1], sha: m[2], at: pvMs(a.at), first: prev?.first ?? out.size }); }
    }
    return [...out.values()].sort((x, y) => x.first - y.first);
  }
  function pvRow(st) {
    const name = esc(pvName(pvApp(st))), k = esc(pvKey(st.thread, st.id));
    const err = st.error ? `<em class="pv-err">${esc(st.error)}</em>` : '';
    if (st.state === 'preparing') return `<div class="ch-pvrow" data-pv-row="${k}"><i class="dots"><b></b><b></b><b></b></i><span><b>${name}</b> · getting the preview ready…</span></div>`;
    if (st.state === 'failed') return `<div class="ch-pvrow" data-pv-row="${k}"><span><b>${name}</b> · the preview didn’t start${err}</span><button type="button" data-pv-retry="${k}">Try again</button></div>`;
    if (st.state === 'offer') return `<div class="ch-pvrow" data-pv-row="${k}"><span><b>${name}</b> · your agent’s build</span><button type="button" data-pv-retry="${k}">Preview</button></div>`;
    if (st.state === 'elsewhere') return `<div class="ch-pvrow" data-pv-row="${k}"><span><b>${name}</b> · preview in another chat${err}</span><button type="button" data-pv-open="${k}">Open</button></div>`;
    if (st.state === 'saved') return `<div class="ch-pvrow" data-pv-row="${k}"><span><b>${name}</b> · in your apps${err}</span><button type="button" data-pv-open="${k}">Open</button></div>`;
    return `<div class="ch-pvrow" data-pv-row="${k}"><span><b>${name}</b> · preview${err}</span><button type="button" data-pv-open="${k}">Open</button><button type="button" class="pv-save" data-pv-save="${k}"${st.saving ? ' disabled' : ''}>${st.saving ? 'Saving…' : 'Save to my apps'}</button></div>`;
  }
  function pvBar(thread) {
    const rows = [...PV.values()].filter(st => st.thread === thread);
    return rows.length ? `<div class="ch-preview" role="status" aria-label="Apps built in this chat" data-pv-bar="${esc(thread)}">${rows.map(pvRow).join('')}</div>` : '';
  }
  function pvPaint(thread) { for (const el of document.querySelectorAll(`[data-pv-bar="${CSS.escape(thread)}"]`)) el.outerHTML = pvBar(thread); }
  function pvSet(st) { PV.set(pvKey(st.thread, st.id), st); pvPaint(st.thread); }
  // Open (or bring back) the app beside the chat; a window already showing it reloads, so a page that opened before
  // the app's address was ready ({"error":"not_found"}) shows the app.
  // On the wide AI apps desktop (one app at a time) a plain open would replace the chat, so the preview goes on the
  // right of the split view with AI Chats on the left (wizard-ux issue 2906; James, 11 Dec 2026: "preview should open
  // split screen ... reuse that functionality"), as the Importer does (desktop/desktop-importer.js place). Already a
  // side of the split: only the reload. Elsewhere (phone, Desks: WosAppRail.state is null; the narrower window's app
  // bar, html[data-aad-tabs="bar"], which shows one thing and no split) it opens as before.
  function pvOpen(id) {
    const mine = f => { try { return new URL(f.src, location.href).pathname.startsWith('/' + id + '/'); } catch (_) { return false; } };
    const open = [...document.querySelectorAll('iframe')].filter(mine);
    const rail = window.WosAppRail, st = document.documentElement?.dataset?.aadTabs === 'bar' ? null : rail?.state, known = !!window.WizCore?.apps?.('desktop')?.APP?.[id];
    const shown = !!st?.split && (st.left === id || st.right === id);
    // Another app is in front (Health itself, say): the chat, with the preview's Save, comes back on the left first.
    if (st && known && !shown && st.front && st.front !== 'wizard') { if (st.split) rail.openSide('wizard', 'left'); else rail.pick('wizard'); }
    if (!(st && known && (shown || rail.openSplit(id)))) window.WizCore?.deeplink?.route(location.pathname + '?open=' + encodeURIComponent(id));
    for (const f of open) { try { f.contentWindow.location.reload(); } catch (_) { f.src = f.src; } }
  }
  // Installed is not reachable yet: the app's address reaches the window a few seconds after the install finishes.
  // pvAnswer asks the app's address up to `tries` times, 2 s apart, and returns the last answer (status 0: no answer).
  async function pvAnswer(id, tries) {
    let last = { ok: false, status: 0 };
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise(res => setTimeout(res, 2000));
      try { const r = await fetch('/' + id + '/', { credentials: 'same-origin', cache: 'no-store' }); last = { ok: r.ok, status: r.status }; } catch (_) { last = { ok: false, status: 0 }; }
      if (last.ok) break;
    }
    return last;
  }
  const pvReady = async id => (await pvAnswer(id, 30)).ok;
  // What the row says instead of opening an app that doesn't answer (its raw error page means nothing to the owner).
  const pvWhy = status => (status === 403 ? 'This app can’t open in this window yet.' : 'The app isn’t answering yet.');
  // The newest preview opens beside its chat by itself once per device: the mark is set only after it really opened.
  const pvMarkKey = sha => 'wz.preview-opened:' + sha;
  const pvMark = sha => { try { localStorage.setItem(pvMarkKey(sha), '1'); } catch (_) {} };
  // Open from the row: only an app that answers opens; otherwise the row says why (a preview of this chat offers Try
  // again; a saved app or another chat's preview keeps its row, so Try again never restarts or takes over a preview).
  async function pvTryOpen(st) {
    const a = await pvAnswer(pvApp(st), 1);
    if (PV.get(pvKey(st.thread, st.id)) !== st) return;   // saved, rebuilt or started again meanwhile: that row is current
    if (a.ok) { if (st.error) { st.error = ''; pvPaint(st.thread); } pvOpen(pvApp(st)); pvMark(st.sha); return; }
    if (st.state === 'ready' || st.state === 'failed') pvSet({ thread: st.thread, id: st.id, app: st.app, copy: st.copy, sha: st.sha, state: 'failed', error: pvWhy(a.status) });
    else { st.error = pvWhy(a.status); pvPaint(st.thread); }
  }
  // A running preview this device never opened (a first start that didn't answer, or a page reloaded mid-start):
  // open it once it answers; until then its row says why and keeps Open.
  async function pvAutoOpen(thread, b, app) {
    const a = await pvAnswer(app, 5), cur = PV.get(pvKey(thread, b.id));
    if (!cur || cur.sha !== b.sha || cur.state !== 'ready') return;
    if (a.ok) { pvOpen(app); pvMark(b.sha); } else pvSet({ thread, id: b.id, app, sha: b.sha, state: 'ready', error: pvWhy(a.status) });
  }
  const STORE = () => import('/wizard-os-home/store/store-install.js');
  const BASE = () => new URL('/wizard-os-home/', location.href);
  // The App Manager selection for a preview; followInstall checks the finished job against the same build (jobSelection).
  const pvSel = b => ({ source: 'build', build: b.id, sha256: b.sha, operation: 'preview' });
  async function pvStart(thread, b, open) {
    const { copy } = b;   // the App Manager's id for a copy next to the installed app (pvBeside); Try again keeps it
    pvSet({ thread, id: b.id, copy, sha: b.sha, state: 'preparing' });
    try {
      const m = await STORE(), base = BASE();
      const endpoint = new URL('store-install/' + encodeURIComponent(b.id), base).href;
      const r = await m.ownerRequest('store-install/' + encodeURIComponent(b.id), { method: 'POST', base, body: { ...pvSel(b), session: thread } });
      const j = await r.json().catch(() => ({}));
      if (/already in your Apps/.test(j.error || '')) { pvSet({ thread, id: b.id, app: copy, sha: b.sha, state: 'saved' }); return; }
      if (!r.ok && r.status !== 202) throw new Error(j.error || `HTTP ${r.status}`);
      if (r.status === 202) await m.followInstall(endpoint, j, pvSel(b));
      await Promise.all([window.WizCore?.refreshPreviews?.(), window.WizCore?.refreshApps?.()]);
      const app = pvRunning(b.id)?.app || copy || b.id;
      if (!(await pvReady(app))) throw new Error('The app did not answer yet. Try again in a moment.');
      pvSet({ thread, id: b.id, app, copy, sha: b.sha, state: 'ready' });
      if (open) { pvOpen(app); pvMark(b.sha); }
    } catch (e) {
      const why = String(e?.message || e);
      if (/already in your Apps/.test(why)) pvSet({ thread, id: b.id, app: copy, sha: b.sha, state: 'saved' });   // saved meanwhile
      else pvSet({ thread, id: b.id, copy, sha: b.sha, state: 'failed', error: why.slice(0, 160) });
    }
  }
  // The build's app is already installed, not as a preview: from the App Store, the App Manager offers a copy next to it
  // (`copy` in its read), which starts by itself while the link is new; under an older link the row only offers it, so
  // reading an old chat starts nothing. Anything else (the owner's saved agent app, an older App Manager): in your apps.
  const PV_NEW = 24 * 3600e3, pvAsked = new Map();   // `${row}${sha}` -> its question, once per page
  async function pvBeside(thread, b, open) {
    const key = pvKey(thread, b.id);
    const { info } = await import('/wizard-os-home/store/store-build.js').then(m => m.getBuild(b.id, { base: BASE() })).catch(() => ({}));
    const copy = info?.copy, cur = PV.get(key);
    if (!copy || cur?.sha !== b.sha || cur.state !== 'saved') return;
    if (copy.installed?.sha256 === b.sha || (copy.installed && !copy.preview)) return pvSet({ ...cur, app: copy.id });
    if (info.sha256 !== b.sha || info.check !== 'ok') return;
    if (open && Date.now() - b.at < PV_NEW) { pvStart(thread, { ...b, copy: copy.id }, true); return; }
    pvSet({ thread, id: b.id, copy: copy.id, sha: b.sha, state: 'offer' });
  }
  // A preview belongs to one chat: the main agent's thread id as is, a routed agent's thread as `<agent>:<thread>`.
  // Thread ids are unique per agent only, so a host-profile, container or restricted agent's chat never takes over
  // the main agent's preview of a same-id thread (or the other way round). The App Manager stores this as `session`.
  // One started from the link's own page (`store`) belongs to no chat yet: the chat that built it shows it as its own, and a link newer than it updates it.
  function previewFor(w, turns, agent) {
    if (!w?.thread || !Array.isArray(turns)) return;
    const thread = pvThread(w.thread, agent);
    const builds = chatBuilds(turns), newest = builds.reduce((x, y) => (!x || y.at > x.at ? y : x), null);
    for (const b of builds) {
      const cur = PV.get(pvKey(thread, b.id));
      if (cur && cur.sha === b.sha && !['saved', 'elsewhere'].includes(cur.state)) continue;   // already handled in this page
      const pv = pvRunning(b.id), mine = !!pv && (pv.session === thread || (pv.session === 'store' && (pv.sha256 === b.sha || b.at > pvMs(pv.at))));
      if (mine && pv.sha256 === b.sha) {   // running and current: show its row
        PV.set(pvKey(thread, b.id), { thread: thread, id: b.id, app: pv.app, sha: b.sha, state: 'ready' });
        // The first time this chat's newest app answers on this device, it opens beside the chat; after that, Open.
        let opened = true; try { opened = !!localStorage.getItem(pvMarkKey(b.sha)); } catch (_) {}
        if (!opened && b === newest && !document.hidden) setTimeout(() => pvAutoOpen(thread, b, pv.app), 250);
        continue;
      }
      // Another chat's preview of the same app: that chat owns it (Save is there); this chat can still open it.
      if (pv && !mine) { PV.set(pvKey(thread, b.id), { thread, id: b.id, app: pv.app, sha: b.sha, state: 'elsewhere' }); continue; }
      if (window.WizCore?.appMetadata?.(b.id) && !pv) {
        PV.set(pvKey(thread, b.id), { thread: thread, id: b.id, app: cur?.sha === b.sha ? cur.app : undefined, sha: b.sha, state: 'saved' });
        const asked = pvKey(thread, b.id) + b.sha;
        if (!pvAsked.has(asked)) pvAsked.set(asked, pvBeside(thread, b, b === newest));
        continue;
      }
      pvStart(thread, b, b === newest);
    }
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.addEventListener && !window.__wzPreviewClicks) {
    window.__wzPreviewClicks = true;
    document.addEventListener('click', async e => {
      const o = e.target.closest?.('[data-pv-open]'), sv = e.target.closest?.('[data-pv-save]'), rt = e.target.closest?.('[data-pv-retry]');
      if (o) {
        // Open before the App Manager said whether a copy goes next to the installed app: wait for that, so it never shows
        // the installed app instead (a preview that starts then opens by itself).
        const key = o.dataset.pvOpen, was = PV.get(key); if (!was) return;
        const asking = pvAsked.get(key + was.sha); if (asking) await asking;
        const st = PV.get(key);
        if (st.state === 'offer') pvStart(st.thread, st, true); else if (st.state !== 'preparing') pvTryOpen(st);
        return;
      }
      if (rt) { const st = PV.get(rt.dataset.pvRetry); if (st) pvStart(st.thread, st, true); return; }
      if (!sv) return;
      const st = PV.get(sv.dataset.pvSave); if (!st || st.saving) return;
      st.saving = true; st.error = ''; pvPaint(st.thread);
      try {
        const m = await STORE();
        const r = await m.ownerRequest('store-install/_previews/' + encodeURIComponent(pvApp(st)) + '/save', { method: 'POST', base: BASE(), body: {} });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Couldn’t save it (HTTP ${r.status})`);
        await Promise.all([window.WizCore?.refreshPreviews?.(), window.WizCore?.refreshApps?.()]);
        pvSet({ thread: st.thread, id: st.id, app: st.app, sha: st.sha, state: 'saved' });
      } catch (err) { st.saving = false; st.error = String(err?.message || err).slice(0, 160); pvPaint(st.thread); }
    });
  }
  // The Chat view's header (humanitylabs-org/wizard-ux#3113): Back, the agent's name, Earlier chats and New chat; Earlier
  // chats unfolds the agent's chat threads under it (newest first), one tap opens one (core/chats-bind.js).
  function chatHead(w, TAG) {
    const C = window.WizCore.chatTab, ag = C.of(w), open = !!ch(w.id).chatList, ids = open ? C.list(ag) : [];
    const day = id => { const t = Number(/^wizard_(\d{13})_/.exec(id)?.[1]) || 0; return t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; };
    const rows = ids.map(id => { const r = LIVE.session(id); return `<button type="button" class="ch-chat-pick${id === w.thread ? ' on' : ''}" data-chatpick="${esc(id)}"><b>${esc(clip(r?.title || 'Chat', 60))}</b><small>${esc(day(id))}</small></button>`; }).join('');
    return `<div class="ch-head ch-chat-head"><button class="ch-back" data-chback aria-label="Back to threads"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><div class="ti"><b>${esc(agentName(TAG))}</b></div>`
      + `<button type="button" class="ch-chat-hb" data-chatearlier aria-expanded="${open}" aria-label="Earlier chats" title="Earlier chats"><svg viewBox="0 0 24 24"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/></svg></button>`
      + `<button type="button" class="ch-chat-hb" data-chatnew aria-label="New chat" title="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>New chat</span></button><span data-slot="thread-header-actions"></span></div>`
      + (open ? `<div class="ch-chat-list" role="list" aria-label="Earlier chats">${rows || '<p>No earlier chats yet</p>'}</div>` : '');
  }
  function renderThread(w, el, keep) {
    if (INC?.render(w.id, el)) return;
    if (H.renderView?.(w, el, () => renderThread(w, el, keep), 'thread')) return;
    ch(w.id).held = false; // explicit actions/navigation may repaint immediately
    const c = ch(w.id), isNew = w.thread === '__new__', s = isNew ? null : rowOf(w.id, w.thread);
    // The thread's own agent (pinned at creation); a new chat belongs to the window's agent.
    const TAG = isNew ? (winAgent(w) || (AGS()?.isOther(c.newModel?.agent) ? c.newModel.agent : '')) : (LIVE.agentOf ? LIVE.agentOf(w.thread) : '');
    // Unified Chats: a private agent's thread opened from the owner's main list says so in its header.
    const incognitoAction = isNew && INC && window.WizCore.incognitoOptIn?.enabled(agentRec(TAG)) ? '<button type="button" class="pbtn ch-incog-toggle" role="switch" aria-checked="false" data-incog-start aria-label="Incognito"><span>Incognito</span><span class="sw" aria-hidden="true"><i></i></span></button>' : '';
    const privTag = !winAgent(w) && TAG && AGS()?.isPrivate(agentRec(TAG)) ? `<span class="ch-privtag" data-wiz-private="" title="Private agent: ${esc(agentName(TAG))}">${AGS().lock()}<span>Private</span></span>` : '';
    // The Chat view's thread (humanitylabs-org/wizard-ux#3113, switch wizard/chat-tab): drawn as a chat, its agent's
    // name and New chat / Earlier chats in the header, none of the thread machinery (tracker, actions row, Mark done,
    // status mark, quick links). Its bubbles are the tweak's CSS (web/tweaks/wizard/chat-tab/tweak.css).
    const CHAT = window.WizCore.chatTab?.of?.(w) || '';
    // A project's page (wizard-ux issue 3317, switch wizard/projects): its coordinator's thread with the project around it.
    const PJ = !isNew && !CHAT && typeof projects !== 'undefined' ? projects?.page(w, el) || null : null;
    const state = threadState(s, TAG), working = state.working, held = working && (!!globalThis.WizReach?.restartHeld?.(s) || !!globalThis.WizChatsListModel?.updateHeld?.(s));
    const sub = isNew ? `Starts a new thread with ${agentName(TAG)}` : state.sub;
    const storedTurns = (c.loadedFor === w.thread || c.cachedFor === w.thread) && turnsCurrent(c, s) ? c.turns || [] : null;
    const turns = storedTurns && reconcileSent(storedTurns, OUTBOX ? OUTBOX.forThread(w.thread) : [], s);
    c.media = []; c.texts = [];
    let msgs;
    // A message the transcript on screen already shows is never drawn again below it as pending: reopening a thread
    // painted the cached transcript (your message, then the reply) and the outbox copy still "Sending…" under both
    // until the server read retired it (James, 23 Oct 2026).
    const pend = pendingFor(w).filter(p => !(turns && (localSent(turns, p) || echoed(turns, p) || retryShown(turns, p))));
    const carry = isNew && c.carry && TAG ? `<div class="ch-carry" role="note"><b>${AGS()?.lock?.() || ''}Continues “${esc(clip(c.carry.title, 60))}” privately</b><span>Your first message takes the last ${c.carry.n === 1 ? 'message' : `${c.carry.n} messages`} with it as quoted context. That thread stays as it is.</span><button type="button" data-chcarryx>Don’t include</button></div>` : '';
    const NV = isNew && !pend.length ? notifOf(w) : null;
    const noteBox = NV && el.dataset.notificationId === NV.id ? el.querySelector('.ch-msgs') : null;
    const notificationScroll = noteBox ? scrollBox(noteBox).scrollTop : 0;
    // Alerts as equal cards (wizard-ux issue 2214): the header names the deck ("5 alerts from
    // Oscar" / "Newest first · tap one to read it", or "Mail" / "1 alert · 3h ago"); the composer is about the open card.
    const AC = NV ? noteCardsHead(NV) : null;
    // A picture line (`MEDIA:/abs/path.png`) in the body shows as the picture itself (wizard-ux issue 2492, chat-kit noteMedia).
    const noteMd = t => KIT.noteMedia ? KIT.noteMedia.md(t) : md(t), noteText = t => KIT.noteMedia ? KIT.noteMedia.text(t) : esc(t);
    // The chat onboarding (core/chat-onboarding.js): its scripted lines and buttons, in time order among the real turns.
    const COB = !isNew && !NV && w.thread ? globalThis.WosChatOnboarding?.threadParts?.(w.thread) || null : null;
    if (NV) msgs = noteCardsHtml(NV, `<div class="bub">${noteMd(NV.item?.message ?? NV.reply.message)}</div>${NV.item?.details && NV.item.details !== NV.item.message ? `<section class="ch-notif-details" aria-label="Original alert"><h2>Original alert</h2><div class="ch-notif-original">${noteText(NV.item.details)}</div></section>` : ''}`, noteTactsHtml(NV));
    else if (isNew && !pend.length) msgs = newChatHtml(TAG) + `<div class="ch-empty nc-classic"><b>${TAG && AGS()?.isPrivate(agentRec(TAG)) ? `New private chat` : 'New chat'}</b><br>${esc(H.newChatHint || 'Type below.')}</div>${carry}`;
    // A thread answered 404 in this open is gone: that verdict wins over cached turns and queued sends.
    else if (!isNew && c.goneFor === w.thread && c.goneNav === c.readNav && !threadAlive(w, w.thread)) msgs = threadErrHtml(c);
    else if (!turns && !isNew && !pend.length && COB) msgs = COB.rest();
    // Offline, a thread with no saved copy says why in one line, not grey bars (issue 3139): never opened here, or a
    // private agent's thread (live.js never keeps those on the device; standard agents' are kept, issue 3185).
    else if (!turns && !isNew && !pend.length && c.noSavedFor === w.thread && c.noSavedNav === c.readNav && c.err !== 'Wizard sign-in needed') msgs = `<div class="ch-empty ch-nosaved" role="status">${LIVE.agentOf?.(w.thread) && LIVE.isPrivate?.(w.thread) ? 'This private agent’s chats aren’t saved on this device' : 'No saved copy on this device yet'}. It opens once Wizard can be reached.</div>`;
    else if (!turns && !isNew && !pend.length) msgs = c.err && (c.failN > 1 || c.err !== 'Couldn’t load this thread') ? threadErrHtml(c) : skelThread();
    else {
      const all = turns || [];
      c.binTurns = all; // Install beside a build handoff (chats-attach.js buildInstallHtml): which link is the newest
      // Reply buttons (wizard-ux issue 1889): what each group has picked, read from this thread's turns (turnHtml).
      c.rbPicks = window.WosActionCards?.replyPicks ? window.WosActionCards.replyPicks(all, w.thread) : null;
      if (c.showFor !== w.thread) {
        const shown = PW?.RP.read(w.thread)?.shown;
        c.show = Number.isInteger(shown) ? Math.max(PAGE, Math.min(all.length, shown)) : PAGE; c.showFor = w.thread;
      }
      const from = Math.max(0, all.length - c.show), shown = all.slice(from);
      let day = '';
      // A named failure reason (core/chat-models.js runError) is a notice in the failed panel, not a Wizard reply:
      // it hides Hermes' generic failed_turn bubble and the duplicate "Reply not sent" line.
      const runErr = !working && !!window.WosModels?.runError?.(s);
      // Issue 3119: a failed thread's card says why, once. While it shows, Hermes' generic failed_turn bubble goes; the
      // "Reply not sent" notice goes while it shows or after it was dismissed (the error is cleared, not moved).
      const failCard = !working && !!shown.length && !!PW?.failCard?.(s);
      const failGone = failCard || (['failed', 'interrupted'].includes(s?.status) && !!globalThis.WosErrors?.dismissed?.(s));
      // Reply-button taps on their way (core/action-cards.js, issue 2149): their pending Tapped line is the thread's sign of
      // work while the tap holds it under Working, so the last reply gets no live Working line timed from an older turn.
      const tapWait = globalThis.WosActionCards?.replyWaitHtml?.(isNew ? '' : w.thread, pend) || '';
      // Issue 1500: a send that failed on a signed-out/expired subscription shows the Reconnect card only, never Hermes'
      // generic "not processed… send it again" line above it.
      const signedOut = !working && !!PW?.signedOutFail?.(s);
      // Issue 1235: a chat another app owns (Telegram, Slack …) refuses every reply, so its Not sent bubble has no
      // Retry and the clear card shows at once: on a failed thread or a Not sent message, without waiting for the
      // Service's words (they used to land about a minute after the generic Needs retry panel).
      const foreign = window.WosModels?.foreignApp?.(s) || '';
      const refused = !working && !!foreign && (['failed', 'interrupted'].includes(s?.status) || !!s?.safeError
        || shown.some(tn => ['failed', 'interrupted'].includes(tn.u?.queue?.status)));
      c.retryRunId = !working && !foreign && s?.retryRunId || ''; // the saved request a Not sent bubble's Retry sends (turnHtml)
      // Renames show where they happened ("Renamed from …"), so the old name still finds its place in the thread.
      const firstAt = shown.length ? turnAt(shown[0]) : Infinity;
      const rns = (s?.renames || []).map(r => ({ ...r, ms: r.at * 1000 })).filter(r => from === 0 || !(r.ms < firstAt)).sort((a, b) => a.ms - b.ms);
      const rnHtml = r => `<div class="ch-renamed"><span>${r.by === 'you' ? 'You renamed this from' : 'Renamed from'} “${esc(r.from)}”</span></div>`;
      const rnBefore = at => { let out = ''; while (rns.length && isFinite(at) && rns[0].ms <= at) out += rnHtml(rns.shift()); return out; };
      // (a Chat view thread draws no Needs you line: a chat has no attention state, humanitylabs-org/wizard-ux#3113)
      const need = typeof needsMark === 'function' && !isNew && !CHAT && s ? needsMark(w.id, w.thread, s, shown) : { k: -1, html: '' }; // issue 1331
      c.cardDone = false; // turnHtml: a reply card drew the one Mark done (wizard-ux issue 2064)
      c.needsDone = false; // turnHtml: the Needs you line drew the one Mark done (issue 3224)
      c.restartHeld = held; // turnHtml: a held send's last turn is not live (wizard-ux issue 1362)
      c.stopping = s?.status === 'stopping'; // turnHtml: the live work line says Stopping… from the tap (issue 1576)
      c.otherChat = s?.queueReason === 'other_chat'; // the live work line says it waits behind another chat (wizard-os issue 1514)
      // Issue 2150: only its own sends so far and Working (or still on its way): the live work row goes under the bubble.
      // (a send held while WizardOS updates is not on its way: its own line under the bubble says so, issue 3393)
      const going = pend.filter(p => !globalThis.WosOutbox?.updateHold?.(p)), pendWork = !held && !shown.length && (working ? going.some(p => PEND_ON.includes(p.state)) : (isNew || !s) && going.some(p => PEND_ON.includes(p.state)));
      c.taskLinks = globalThis.WizCore?.taskLinks?.links(w, turns || []) || null; // turnHtml: the tasks linked to each reply (issue 3378)
      msgs = (from > 0 ? `<button type="button" class="ch-earlier" data-chearlier>Load earlier messages · ${from} more</button>` : '')
        + shown.map((tn, k, arr) => {
          const at = turnAt(tn), dk = KIT.time.dayKey(at);
          const div = dk && dk !== day ? `<div class="ch-day"><span>${esc(KIT.time.day(at))}</span></div>` : '';
          if (dk) day = dk;
          return (typeof COB !== 'undefined' && COB ? COB.before(at) : '') + rnBefore(at) + div + turnHtml(c, tn, k === arr.length - 1, working && !(tapWait && s?.status === 'submitting'), s?.helperStatus, s?.reconnect || !!runErr || signedOut || failCard, !!globalThis.WosThreadTracker?.onFor?.(TAG) || (typeof replyStd === 'function' && replyStd(TAG)), k === need.k ? need.html : '');
        }).join('')
        + rns.splice(0).map(rnHtml).join('')
        + (typeof COB !== 'undefined' && COB ? COB.rest() : '')
        + (refused ? `<div class="appr" role="status" data-chrefused><b>Reply not sent</b><p>${esc(window.WosModels.refusal(s))}</p>${['failed', 'interrupted'].includes(s?.status) ? '<div class="appr-b"><button type="button" class="no" data-chdismiss>Dismiss</button></div>' : ''}</div>`
          : (!runErr && !signedOut && !failGone && s?.safeError && !s?.reconnect && s?.queueReason !== 'provider_access' ? `<div class="appr" role="status"><b>Reply not sent</b><p>${esc(s.safeError)}</p></div>` : ''))
        + approvalHtml(c, s)
        + pend.map(p => pendingHtml(p, c, s)).join('')
        // A send a graceful restart holds: one quiet saved line, never a Working timer (wizard-ux issue 1362).
        + (held && !s.pendUpdate ? `<div class="ch-held-line" role="status" data-restart-held>${STI.held}<span>Saved · sends after Wizard restarts</span></div>` : '')
        + tapWait
        // A thread with only its own sends so far (a new chat before the box has its transcript) that is already Working
        // shows the live work row under the bubble from the tap, as a reply's turn does (wizard-ux issue 2150).
        // A new chat's first frame (still on its way to the box, no row yet) counts as Working already.
        + (pendWork ? pendWorkHtml(c, going, s) : '')
        // Offline (issue 3140) the message's own row already says it is saved until the device is back: no live row.
        + (going.some(p => ['queued', 'sending', 'waiting'].includes(p.state)) && !working && !pendWork && !globalThis.WizReach?.offline?.() ? `<details class="steps live"><summary><i class="dots"><b></b><b></b><b></b></i> ${going.some(p => p.state === 'waiting') ? (going.every(p => p.state !== 'waiting' || globalThis.WosOutbox?.voiceWait?.(p)) ? 'Waiting for voice · will send' : 'Waiting for Wizard · will retry') : 'Sending'}</summary></details>` : '');
    }
    // The Daily view (issue 1469): earlier days folded above the open day, an empty Today under it before today's first post.
    const DL = !NV && typeof dailyHtml === 'function' ? dailyHtml(w, c) : null;
    if (DL) msgs = isNew && !pend.length ? DL.above + DL.below : DL.above + msgs + DL.below;
    if (PJ && turns && !turns.length && !pend.length) msgs = PJ.empty;
    const PJN = !isNew && !PJ && !turns?.length && !pend.length && c.goneFor !== w.thread && typeof projects !== 'undefined' ? projects?.hello(w.thread) || '' : ''; // a project's chat before its first message
    if (PJN) msgs = PJN;
    msgs += syncStream(w, c, turns, TAG);
    if (turns) { const pvAgent = winAgent(w) || TAG || ''; previewFor(w, turns, pvAgent); msgs += pvBar(pvThread(w.thread, pvAgent)); }
    // A saved copy painted after a failed read says so, so it never passes for a fresh one.
    // Only within the open whose read failed; the next good read clears it.
    if (!isNew && turns && c.savedFor === w.thread && c.savedNav === c.readNav)
      msgs += `<div class="ch-renamed ch-saved" role="status"><span>${c.savedPartial ? 'Newest part of a saved copy' : 'Saved copy'}${c.savedAt ? ' from ' + esc(new Date(c.savedAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })) : ''} · ${globalThis.WizReach?.offline?.() ? 'you’re offline' : 'can’t reach Wizard right now'}</span></div>`;
    const acts = isNew ? [] : threadActions(s, turns);
    const box = el.querySelector('.ch-msgs');
    PW?.capture(box); // save the shared eye-line record before rows above it change
    const dkey = globalThis.WizCore?.taskLinks?.boxKey(w) || draftKey(w); // what the box in front is on: this chat, or one of its tasks
    // Only the thread's own box counts: a channel feed's box left in this element (Back from a post lands on its feed)
    // holds that channel's words, never this thread's (wizard-ux issue 1444: the thread's draft showed as the emptied box).
    const ta0 = el.querySelector('textarea'), oldTa = ta0 && !ta0.closest?.('[data-chchanform]') ? ta0 : null;
    const draft = oldTa && el.dataset.draftFor === dkey ? oldTa.value : (c.draftFor === dkey ? c.draft || '' : loadDraft(w));
    const hadFocus = el.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA' && !document.activeElement.hasAttribute?.('data-pjtext');
    // Live status/model paints must not replace a sealed dictation target in this same composer.
    // Navigation to another thread still destroys it: never transfer a seal to the new draft.
    // Same draft = same textarea: live repaints (new steps in a working thread) reuse the owner's field so the caret,
    // selection, undo history and scroll stay put. James, 21 Oct 2026: typing at the bottom of a long reply in a working
    // thread, every repaint threw the box back to the top. Navigation to another thread still gets a fresh field.
    const keepTa = oldTa && el.dataset.draftFor === dkey ? oldTa : null;
    const keepRange = keepTa && [keepTa.selectionStart, keepTa.selectionEnd, keepTa.selectionDirection];
    const keepScroll = keepTa ? keepTa.scrollTop : 0;
    // Stop shows the moment a send is pending (Sending…/Starting…, upload, transcription), not only once the run
    // id arrives: before the run exists it withdraws the send (LIVE.cancelSend), after that it stops the run.
    const canStop = working && !held && s.status !== 'stopping' && (!!s.runId || s.pend !== undefined); // a send a restart holds is saved, not running (issue 1432)
    // One Stop (wizard-os issue 1381, on for everyone, switch wizard/one-stop removed): a running chat's one Stop is
    // the red square. A chat kept Working only by a follow-up watcher gets it too (data-chstop="watch": it stops the
    // watcher), and the row under the last reply drops its Stop (Stop watching) for as long as the chat runs.
    const oneStop = !isNew && !!s && !held && (canStop || (s.followUp?.active === true && Number(s.followUp.count) > 0 && !!globalThis.WizChatsListModel?.isListWorking?.(s)));
    const rpl = !(isNew && TAG) ? (!isNew && globalThis.WizCore?.taskLinks?.reply(w.thread)) || KIT.drafts.get(dkey).reply : null; // an app item (Notifications, Wisdom passage) waiting with this draft
    PW?.ensureModels();
    // The model lives in the message box, bottom-right (James 18 Oct 2026); the header keeps the whole width for the title.
    // Miguel's skins (Dark, Light, Landscapes): a slide switch row above the composer replaces the in-box label.
    const msw = PW?.modelSwitch && s !== undefined ? PW.modelSwitch(w, s) : '';
    const mlabel = PW?.modelLabel && !msw ? PW.modelLabel(w, s) : '';
    const chip = PW && !PW.modelLabel ? PW.modelChip(w, s) : '';
    const fail = PW && !isNew && turns ? PW.failureHtml(w, s) : '';
    // Attention votes (wizard-ux issue 2112, on for everyone): Didn't need me / Should've notified me for an
    // idle thread's last agent message (WizCore.attentionVotes), a chip at the left end of the actions row (issue 2183).
    const avote = !isNew && !NV && !DL && s && turns && !held && !['waiting_for_approval', 'unknown'].includes(s.status) ? globalThis.WizCore?.attentionVotes?.html({ s, turns, working, pending: pend.length }) || '' : '';
    // Quick links (wizard-ux issue 1965, on for everyone): only on the main agent's new, empty chat (the
    // built catch-up is the main agent's), never over a notification, the Daily view, a reply or a private carry.
    // A new chat over an app draws that app's own actions instead (issue 2629, on for everyone).
    const quick = isNew && !pend.length && !TAG && !NV && !DL && !rpl && !c.carry && !INC?.active?.(w.id) && typeof quickLinksHtml === 'function' ? quickLinksHtml(w, TAG) : '';
    // Its Mark done shows only where the thread draws Needs you (needsShown: not a check with Smart inbox on, issue 2316).
    // One Mark done per thread (issue 3224): none here when the Needs you line or its reply card already drew it.
    // Mark done stands in for Archive (wizard-ux issues 2183 and 2166, on for everyone): on a settled thread's plain
    // Snooze · Archive row whose own Mark done shows, the row is Snooze · Mark done, and that Mark done always archives
    // (data-chmarkdone="archive", core/chats-done.js markDone). Restore, Stop watching and working rows keep their buttons.
    // The attention vote (issue 2183) is a chip at the row's left end; a row with no buttons holds only the chip.
    const tacts = NV ? ''
      : ((vote, mdShow) => (mdFor => acts.length && turns && !pend.length ? ((mdb, rest) => mdb || rest.length || vote ? `<div class="ch-tacts${vote ? ' has-avote' : ''}" data-part="thread-actions">${vote}${mdFor ? '' : mdb}${rest.map(a => `<button type="button" data-chact="${a}" aria-label="${ACT[a].hint}" title="${ACT[a].hint}">${ACT[a].icon}<span>${actionLabel(s, a, true)}</span></button>`).join('')}${mdFor ? mdb : ''}</div>` : '')(mdShow ? `<button type="button" class="ch-tact-md" data-chmarkdone${mdFor ? '="archive"' : ''} aria-label="${mdFor ? 'Mark done: clear Needs you and archive' : 'Mark done: clear Needs you'}" title="Mark done">${MARK_DONE_SVG}<span>Mark done</span></button>` : '', acts.filter(a => !(mdFor && a === 'done') && !(typeof oneStop !== 'undefined' && oneStop && a === 'stop_watch')))
        : vote ? `<div class="ch-tacts has-avote" data-part="thread-actions">${vote}</div>` : '')(mdShow && acts.length === 2 && acts[0] === 'snooze' && acts[1] === 'done'))(typeof avote === 'string' ? avote : '', (typeof needsShown === 'function' ? !!needsShown(s) : typeof needsAsk === 'function' && !!needsAsk(s)) && canMarkDone(s) && c.cardDone !== true && c.needsDone !== true ? true : false);
    clearReading(w.id);
    // Live repaints rebuild the thread. Keep each already-loaded photo node so it doesn't blank and reload (flicker).
    const keepImgs = keepLoadedImages(el);
    const keepSheet = keptSheet(el);
    const openContexts = el.dataset.draftFor === dkey ? new Set([...el.querySelectorAll('[data-run-original][open]')].map(e => e.dataset.runOriginal)) : new Set();
    // Open chat header like the Chats title bar (wizard-ux issue 2330, on for everyone): no status tile; the row's own
    // mark (core/chats-threadacts.js headMarkHtml), by the rows' rule: working, then waits on him. It is the title area's
    // last item, after the Private badge, so core/chats-title-bar.css pins it to the right end (wizard-ux issue 2441).
    // An active same-thread follow-up is Working too, as its row is (wizard-ux issue 2482).
    // (only waiting on that follow-up: the row's clock, humanitylabs-org/wizard-ux#3278, on for everyone)
    const headMark = s && !isNew && !NV ? globalThis.WizCore.headMarkHtml((!working || globalThis.WizChatsListModel?.updateHeld?.(s)) && globalThis.WizChatsListModel?.followUpWaiting?.(s) ? 'waiting' : working || globalThis.WizChatsListModel?.followUpWorking?.(s) ? 'working' : typeof chanNeeds === 'function' && chanNeeds(s) ? (stiKind(s) === 'check' ? 'check' : 'needs') : '') : '';
    const TP = (!isNew && globalThis.WizCore?.taskLinks?.panel(w, el)) || { cls: '', html: '' }; // one linked task's view, beside or in front of the chat (issue 3378)
    const threadHTML = `<div data-part="thread" class="ch-thread${TP.cls}${TAG ? ' agent' : ''}${CHAT ? ' ch-chatmode' : ''}${NV ? ' ch-notif-thread' : ''}${AC ? ' ch-acards-thread' : ''}${PJ ? PJ.cls : ''}"${PJ ? PJ.attr : ''}${TAG ? ` style="--agc:${AGS()?.colour(agentRec(TAG)) || ''}"` : ''}>
      ${CHAT ? chatHead(w, TAG) : ''}
      <div class="ch-head"><button class="ch-back" data-chback aria-label="Back to threads"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><div class="ti" title="${esc(sub)}">${s && !DL && !PJ ? `<button type="button" class="ti-b" data-chrename aria-label="Rename thread"><b>${esc(winTitle(w))}</b></button>` : `<b>${esc(AC ? AC.title : NV ? NV.reply.title || NV.item?.title || 'Notification' : DL ? (typeof chanTitle === 'function' ? chanTitle(dailyName(w)) : '# ' + dailyName(w)) : winTitle(w))}</b>${AC ? `<span class="ch-notif-hsrc ch-acards-hsub"><span class="ch-notif-hic" aria-hidden="true">${NV.item ? noteIcon(NV.item) : window.WosBell?.icon || ''}</span>${esc(AC.sub)}</span>` : NV ? `<span class="ch-notif-hsrc"><span class="ch-notif-hic" aria-hidden="true">${NV.item ? noteIcon(NV.item) : window.WosBell?.icon || ''}</span>${esc(NV.item?.source === 'cron' ? 'Scheduled job' : NV.item?.appName || NV.item?.app || 'Notifications')}${NV.item?.time ? ` · ${timeTag(NV.item.time * 1000)}` : ''}</span>` : ''}`}${privTag}${headMark}</div>${chip}${incognitoAction}${typeof inboxHeadHtml === 'function' && s && !isNew ? inboxHeadHtml(w, s) : ''}<span data-slot="thread-header-actions"></span>${PJ ? PJ.head : ''}</div>${PJ ? PJ.bar : ''}
      ${s && !isNew && !CHAT && globalThis.WosThreadTracker?.on() ? globalThis.WosThreadTracker.stripHtml(s.id, TAG) : ''}${s && BOOM() ? BOOM().banner(s.id) : ''}<div class="ch-msgs">${!isNew && window.WosPrivateRoute ? window.WosPrivateRoute.chipHtml(w.thread) : ''}${msgs}${CHAT ? '' : tacts}${fail}</div>${PW ? PW.latestBtn() : ''}${s && !isNew && typeof jumpPillsHtml === 'function' ? jumpPillsHtml() : ''}
      ${msw ? `<div class="ch-swrow">${msw}<span data-slot="thread-switch-row-end"></span></div>` : '<div data-slot="thread-switch-row-end"></div>'}${CHAT ? '' : quick}${(isNew || PJN) && !CHAT && !NV && !rpl && !pend.length && !INC?.active?.(w.id) && typeof projects !== 'undefined' ? projects?.newPick(w) || '' : ''}<form data-slot="composer-end" data-part="composer" class="ch-compose${hasContent(draft, c.files || []) ? ' has-text' : ''}${String(draft || '').trim() ? ' has-words' : ''}${rpl ? ' has-reply' : ''}" data-chform>${replyBubble(rpl)}${attachTray(c)}<div class="ch-row2"><button type="button" class="ch-attach" data-chattach aria-label="Attach photos or files">${CLIP_SVG}</button><div class="ch-field"><textarea rows="1" placeholder="${!isNew && window.WosModels?.foreignApp?.(s) ? `This chat lives in ${esc(window.WosModels.foreignApp(s))} · reply there` : AC ? `Message ${esc(agentName(TAG))} about the open alert…`: typeof rpl !== 'undefined' && rpl?.task ? 'Reply to task' : PJ ? `Message ${esc(PJ.name)}` : working && !held ? `Steer ${esc(agentName(TAG))}…` : `Message ${esc(agentName(TAG))}`}" enterkeyhint="enter">${esc(draft)}</textarea>${mlabel}</div>${PW ? PW.micBtn(w.id) : ''}${canStop || (typeof oneStop !== 'undefined' && oneStop) ? `<button type="button" class="ch-stop" data-chstop${canStop ? '' : '="watch"'} aria-label="Stop ${esc(window.WizConfig.agent())}"><svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg></button>` : ''}<button type="submit" class="ch-send" aria-label="Send"><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div></form>${PJ ? PJ.side : ''}${TP.html}
    </div>`;
    // A focused composer must never leave the page during a live repaint: iPhone Safari closes the keyboard the
    // moment a focused field is detached and will not reopen it from script, so the owner saw a caret and no
    // keyboard in any working thread (Miguel, 22 Oct 2026). Rebuild everything around the field instead.
    // A live repaint of the same thread (new step, helper timer, streamed words) patches only what changed: messages,
    // photos, the composer field (focus, caret, keyboard) and the reading place stay exactly as they are
    // (James, 23 Oct 2026: whole-thread rebuilds flickered while a reply was working).
    const troot = el.firstElementChild;
    const morphed = !!keepTa && troot?.dataset.part === 'thread' && troot.contains(keepTa) && !!window.WosMorph?.morph(troot, threadHTML, {
      keep: (n, f) => { if (n !== keepTa) return false; const ph = f.getAttribute('placeholder'); if (ph !== null && n.placeholder !== ph) n.placeholder = ph; return true; },
      // Set after painting (the thread's measured --ch-over-compose, the jump pills' place and label key): an unchanged
      // repaint leaves them, instead of removing them for the next step to put back (wizard-ux issue 2331).
      // A back swipe in the Android app's document-scrolled chat moves each of the thread's pieces (core/thread-swipe-back.js,
      // wizard-ux issue 2522): a repaint while the finger rests keeps them where the finger put them.
      // the reply's link card (core/bound-view.js, wizard-ux issue 3036) is put in after painting: a repaint leaves it
      stay: n => n.classList.contains('wos-link-peek'),
      own: (n, a) => (a === 'style' && (n.classList.contains('ch-thread') || (!!n.style?.translate && !!n.parentElement?.classList.contains('ch-thread')))) || ((a === 'style' || a === 'data-sig') && n.matches('[data-chjump], [data-chlatest]')),
    });
    if (!morphed) {
      if (!(keepTa && hadFocus && rebuildAround(el, threadHTML, keepTa))) {
        el.innerHTML = threadHTML;
        if (keepTa) { const fresh = el.querySelector('.ch-compose textarea'); keepTa.placeholder = fresh.placeholder; fresh.replaceWith(keepTa); }
      }
      restoreSheet(el, keepSheet);
    }
    for (const detail of el.querySelectorAll('[data-run-original]')) if (detail.open !== openContexts.has(detail.dataset.runOriginal)) detail.open = openContexts.has(detail.dataset.runOriginal);
    if (!morphed) keepImgs(el);
    if (el.dataset.draftFor !== dkey) el.dataset.draftFor = dkey; c.draft = draft; c.draftFor = dkey;
    if (el.dataset.notificationId !== (NV?.id || '')) el.dataset.notificationId = NV?.id || '';
    if (PJ) projects.painted(el);
    syncDocumentThread();
    const nb = el.querySelector('.ch-msgs');
    PW?.position(w, el, nb, { turns, working, notification: NV?.id, notificationScroll });
    globalThis.WizCore?.quickLinks?.fit?.(el); // the new chat's quick links stay on one row (issue 3005)
    globalThis.WizCore?.attentionVotes?.fit?.(el); // the vote chip drops its icon before its words would clip (issue 2183)
    globalThis.WizCore?.attentionTriage?.shown?.(w.thread, el); // the chat open in front, for the ranked Inbox (issue 2195)
    watchTracker(w, nb);
    if (hadFocus) { const ta = el.querySelector('textarea'); ta.focus({ preventScroll: true }); ta.setSelectionRange(...(keepRange || [ta.value.length, ta.value.length])); }
    growTa(el.querySelector('textarea'));
    globalThis.WizCore?.taskLinks?.painted(el); // after the box has its height: the task's view ends where the box begins
    // Re-attaching a field resets its scroll to the top; put the owner's view back where it was.
    if (keepTa && !morphed) keepTa.scrollTop = keepScroll;
    // Desktop renders before revealing its thread pane. Measure once it is visible,
    // retaining a usable first layout even before the user types or a live repaint runs.
    const field = el.querySelector('textarea');
    requestAnimationFrame(() => { if (field?.isConnected && field === el.querySelector('textarea')) growTa(field); });
    PW?.paint(w.id, el);
    if (DL && typeof dailyWatch === 'function') dailyWatch(w, el);
    // A returned message Boomerang opens on its message, once.
    if (s && turns && !keep) { const r = BOOM()?.focusFor(s.id); if (r && showBoomMessage(el, r.anchor_at)) BOOM().focusedOn(r.id); }
    // The shell may bind the view this thread's latest reply links (phone: bound views beside the thread).
    if (!isNew && turns) H.threadShown?.(w.id, el);
    window.WosSkinHost?.rendered('thread', el);
  }
  return { renderThread, bindLate: v => { if ('echoed' in v) echoed = v.echoed; if ('localSent' in v) localSent = v.localSent; if ('pendingFor' in v) pendingFor = v.pendingFor; if ('pendingHtml' in v) pendingHtml = v.pendingHtml; if ('PW' in v) PW = v.PW; if ('reconcileSent' in v) reconcileSent = v.reconcileSent; if ('retryShown' in v) retryShown = v.retryShown; if ('threadAlive' in v) threadAlive = v.threadAlive; if ('threadErrHtml' in v) threadErrHtml = v.threadErrHtml; if ('turnsCurrent' in v) turnsCurrent = v.turnsCurrent; } };
};
