/* Wizard UX core: Chats › reply to one linked task (humanitylabs-org/wizard-ux#3378). One chat can cover several tasks. The Tasks app keeps, per task, the AI chat and the reply its work came
 * from; this part draws, for the phone and the desktop alike:
 *   - a compact named link per task above the reply it belongs to, with the task's own live status;
 *   - the task view: its question, current step or result, beside the chat where there is room, else in front of it;
 *   - the message box's destination: the general chat, or one task. There is one box; each destination has its own saved
 *     draft (KIT.drafts key `task:<task id>:<chat id>`), so words and files never cross. `draftKey` and `composerKey` stay
 *     the chat's own, always: only what paints, fills or saves the box asks boxKey here, and a message for a task names it
 *     outright, fixed when Send is tapped (sendChat's opts.task) or when its recording starts (pin).
 * Links come only from GET /tasks/api/tasks/links?chat=<id>: the task's own record of this chat, never a title. What that
 * no longer answers (deleted, no access) is not shown, and a message to it is never sent somewhere else (outbox.js asks
 * again right before any message for a task leaves).
 * createChats (core/chats.js) calls this once with the closure names it reads. Loaded before chats.js by both shells.
 * The look is core/task-links.css. A Tasks without the links read (before 0.1.0-alpha.11) shows no links, and its
 * "Reply to task" stays a quoted reply in the chat. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.tasklinks = function ({ CH, ch, chanFace, clip, elOf, esc, H, isWorking, jumpToMessage, KIT, LIVE, loadDraft, OUTBOX, renderThreadLive, renderThreadNow, saveDraft, toast, W }) {
  const APP = 'tasks', URL_LINKS = '/tasks/api/tasks/links', SAVED = 'wos.task-targets.v1';
  const WIDE = 760, BUSY_MS = 5000, IDLE_MS = 30000;
  const ID = /^[0-9a-f-]{36}$/, WORDS = { needs_input: 'Needs input', ready_for_review: 'Ready for review', working: 'Working', done: 'Done' };
  const windowsOn = sid => Object.keys(CH).map(id => W[id]).filter(w => w && w.thread === sid);
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';

  /* ---- the tasks linked to a chat ---- */
  const DATA = new Map(); // chat id -> { tasks, state: 'wait' | 'ok' | 'none', at, sig, turns, busy }
  const dataOf = sid => { let d = DATA.get(sid); if (!d) DATA.set(sid, d = { tasks: [], state: 'wait', at: 0, sig: '', turns: '', busy: false, again: false, asked: 0, read: false }); return d; };
  const installed = () => !!(window.WizCanOpen?.(APP) || window.WizCore?.backendApps?.().some(a => a.id === APP));
  function clean(t) {
    if (!t || !ID.test(t.id || '') || typeof t.title !== 'string') return null;
    const now = t.work?.now, status = t.completed === true ? 'done' : WORDS[t.status] ? t.status : '';
    return { id: t.id, title: t.title.slice(0, 240), folder: str(t.folder, 60), status,
      replies: (Array.isArray(t.replies) ? t.replies : []).map(r => ({ reply: str(r?.reply, 128), at: Date.parse(r?.at) || 0 })).filter(r => r.reply || r.at),
      now: now ? { text: str(now.text, 240), detail: str(now.detail, 2000), items: (Array.isArray(now.items) ? now.items : []).map(i => str(i, 500)).filter(Boolean).slice(0, 12), at: Date.parse(now.at) || 0 } : null,
      earlier: (Array.isArray(t.work?.earlier) ? t.work.earlier : []).map(s => str(s, 240)).filter(Boolean) };
  }
  let hasRead = false; // this Tasks has answered the links read: a later 404 is never taken for an older Tasks
  async function load(sid) {
    const d = dataOf(sid); if (!installed()) return;
    if (d.busy) { d.again = true; return; } // what changed while this read was under way is read right after it
    d.busy = true; d.again = false; d.at = Date.now(); const asked = d.asked;
    let state = d.state, tasks = d.tasks, r404 = false;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
    try {
      const agent = LIVE.agentOf?.(sid) || '', r = await fetch(`${URL_LINKS}?chat=${encodeURIComponent(sid)}${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`, { cache: 'no-store', credentials: 'same-origin', signal: stop.signal });
      if (r.ok) { const j = await r.json(); if (Array.isArray(j?.tasks)) { state = 'ok'; tasks = j.tasks.map(clean).filter(Boolean); hasRead = true; } }
      else if ([401, 403, 404, 410].includes(r.status)) { r404 = r.status === 404; state = 'none'; tasks = []; } // no access (any more): nothing of it stays on screen
    } catch (_) { /* offline or slow: what this page already read stays */ }
    clearTimeout(timer); d.busy = false; const first = !d.read; d.read = true;
    if (d.asked !== asked) { void load(sid); return; } // "Reply to task" came after this read started: it can't speak for that task
    const sig = state + JSON.stringify(tasks), same = sig === d.sig && state === d.state && !(first && waiting(sid).length);
    Object.assign(d, { state, tasks, sig }); if (d.again) void load(sid); // (starts from this answer)
    if (r404 && !hasRead) older(sid);
    if (same) return;
    for (const w of windowsOn(sid)) renderThreadLive(w);
  }
  // Read when a chat opens and when it gains a turn; after that only while it is on screen: often while something in it
  // works, else twice a minute. A chat with no linked task that is idle is not asked again until it changes.
  let clock = 0;
  function tick() {
    for (const sid of new Set(Object.keys(CH).filter(id => W[id]?.thread && elOf(id)?.getClientRects().length).map(id => W[id].thread))) {
      const d = DATA.get(sid); if (!d) continue;
      const busy = isWorking(LIVE.session(sid)) || d.tasks.some(t => t.status === 'working');
      if (busy || d.tasks.length || d.state === 'wait' || target(sid)) if (Date.now() - d.at >= (busy ? BUSY_MS : IDLE_MS) - 500) void load(sid);
    }
  }
  const taskOf = (sid, id) => DATA.get(sid)?.tasks.find(t => t.id === id) || null;

  /* ---- where the message box goes: the general chat, or one task ---- */
  const TARGETS = (() => { try { const v = JSON.parse(localStorage.getItem(SAVED) || '{}'); return new Map(Object.entries(v && typeof v === 'object' ? v : {}).filter(([, t]) => ID.test(t?.id || '')).map(([sid, t]) => [sid, { id: t.id, title: str(t.title, 240) }])); } catch (_) { return new Map(); } })();
  const keepTargets = () => { try { localStorage.setItem(SAVED, JSON.stringify(Object.fromEntries([...TARGETS].map(([sid, t]) => [sid, { id: t.id, title: t.title }])))); } catch (_) { /* no storage: this page only */ } };
  const target = sid => sid ? TARGETS.get(sid) || null : null;
  const keyOf = (id, sid) => `task:${id}:${sid}`;
  const isBox = key => /^task:/.test(key || '');
  // The task box this window's message box is on ('' = the chat's own), and the key of the box in front of this chat.
  const boxKey = w => { const t = target(w?.thread); return t ? keyOf(t.id, w.thread) : ''; };
  const box = sid => { const t = target(sid); return t ? keyOf(t.id, sid) : 'direct:' + sid; };
  const hasWords = key => { const d = KIT.drafts.get(key); return !!d.text.trim() || d.files.length > 0; };
  // The tasks of this chat with words or files saved for them.
  const waiting = sid => [...(KIT.drafts.keys?.() || [])].filter(k => isBox(k) && k.endsWith(':' + sid)).map(k => k.slice(5, 41));
  // Known to be gone: Tasks answered, and this task is not in the answer. Not reached yet or offline is not "gone".
  const lost = (sid, id) => { const d = DATA.get(sid); return !!d && d.state !== 'wait' && !taskOf(sid, id); };
  // What rides with the message (KIT.reply): the task's id and title and what it shows now, quoted after the owner's words.
  function reply(sid) {
    const t = target(sid); return t ? replyTo(sid, t) : null;
  }
  // The same for a take pinned to a task's box, wherever the box is by now.
  function replyOf(key) {
    const m = /^task:([0-9a-f-]{36}):(.+)$/.exec(key || ''); if (!m) return null;
    const t = target(m[2]); return replyTo(m[2], t?.id === m[1] ? t : { id: m[1], title: '' });
  }
  function replyTo(sid, t) {
    const task = taskOf(sid, t.id), now = task?.now, missing = lost(sid, t.id);
    const message = [task?.status && `${WORDS[task.status]}${now?.text ? `: ${now.text}` : ''}`, now?.detail, ...(now?.items || []).map((x, i) => `${i + 1}. ${x}`), `Task id: ${t.id}`].filter(Boolean).join('\n');
    return { key: 'task:' + t.id, title: missing ? 'Task' : task?.title || t.title || 'Task', message, task: true, gone: missing };
  }
  // A photo still uploading belongs to the box it was added to: its live tray waits in chanTrays, as a channel's does.
  function point(sid, t) {
    const from = box(sid), all = windowsOn(sid);
    if ((t?.id || '') === (target(sid)?.id || '')) { if (t) TARGETS.set(sid, { ...TARGETS.get(sid), ...t }); return; }
    for (const w of all) { saveDraft(w.id); const c = ch(w.id); if ((c.files || []).some(f => f?.uploading)) (c.chanTrays || (c.chanTrays = new Map())).set(from, c.files); }
    if (t) TARGETS.set(sid, t); else TARGETS.delete(sid);
    keepTargets();
    const to = box(sid);
    for (const w of all) {
      const c = ch(w.id), live = c.chanTrays?.get(to); loadDraft(w); if (!live) continue;
      c.chanTrays.delete(to); if (!live.some(f => f?.uploading)) continue; // done meanwhile: the saved draft has it
      live.push(...c.files.filter(f => !live.some(x => x.id && x.id === f.id))); c.files = live; saveDraft(w.id);
    }
  }
  function pick(w, id) { const t = taskOf(w.thread, id); if (t) point(w.thread, { id: t.id, title: t.title }); }
  // A voice take into this chat goes where the box was when it started: until it is sent or cancelled the box stays there,
  // so the name above it is always where the recording goes.
  const taking = sid => !!sid && [H?.recordingFor?.(), H?.voiceInto?.()].includes(sid);
  const stay = sid => { if (!taking(sid)) return false; toast('!', 'Send or cancel your voice note first', 2600); return true; };
  // What a take starting in this window is pinned to: the task its box is on; undefined = the chat itself.
  const pin = w => boxKey(w) || undefined;
  // ×, or Reply to a message: the owner's own way back to the chat.
  const leave = w => !!boxKey(w) && !stay(w.thread) && clear(w);
  function clear(w) { if (!target(w?.thread)) return false; point(w.thread, null); ch(w.id).taskView = null; return true; }

  /* ---- the links ---- */
  const DOT = '<i class="ch-tl-dot" aria-hidden="true"></i>', CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>', BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
  // The turn a record belongs to: its reply by id, else the first reply from that moment on, else the turn going on now.
  // One from before what is loaded of the chat has no turn here (-1): it is never put on another reply.
  function turnFor(turns, r) {
    const byId = r.reply ? turns.findIndex(t => t.a?.id != null && String(t.a.id) === r.reply) : -1; if (byId >= 0) return byId;
    const from = turns[0]?.u?.at ?? turns[0]?.a?.at; if (r.at && isFinite(from) && r.at < from - 1500) return -1;
    const at = r.at ? turns.findIndex(t => t.a && isFinite(t.a.at) && t.a.at >= r.at - 1500) : -1;
    return at >= 0 ? at : r.reply && !r.at ? -1 : turns.length - 1;
  }
  // Every linked task with the turns it belongs to, in the order the chat brought them up.
  function placed(sid, turns) {
    return (DATA.get(sid)?.tasks || []).map((task, n) => ({ task, n, at: [...new Set(task.replies.map(r => turnFor(turns, r)))].filter(k => k >= 0).sort((a, b) => a - b) }))
      .filter(x => x.at.length).sort((a, b) => a.at[0] - b.at[0] || a.n - b.n);
  }
  const views = w => { const v = ch(w.id).taskView; return v && v.sid === w.thread ? v : null; };
  // turn -> its links, read by turnHtml (core/chats-attach.js). null = nothing linked here.
  function links(w, turns) {
    if (!w.thread || w.thread === '__new__' || !turns?.length) return null;
    const sid = w.thread, d = dataOf(sid), last = turns[turns.length - 1], sig = `${turns.length}:${last?.a?.at || ''}`;
    if (!clock) clock = setInterval(tick, BUSY_MS);
    if (d.turns !== sig) { d.turns = sig; void load(sid); }
    const c = ch(w.id), list = placed(sid, turns); c.taskOrder = list.map(x => x.task.id);
    const out = new Map(), open = views(w)?.id, to = target(sid)?.id;
    for (const { task, at } of list) for (const k of at) {
      const draft = to !== task.id && hasWords(keyOf(task.id, sid));
      const html = `<button type="button" class="ch-tl${to === task.id ? ' on' : ''}" data-tlopen="${task.id}" data-state="${task.status}" data-morph-key="tl:${task.id}" aria-expanded="${open === task.id}">${DOT}<b>${esc(task.title)}</b>${draft ? '<em>Draft</em>' : ''}<span>${esc(WORDS[task.status] || '')}</span>${CHEV}</button>`;
      out.set(turns[k], (out.get(turns[k]) || '') + html);
    }
    // Words waiting for a task with no link on these turns (it is gone, or its reply is not loaded): one row under the newest
    // reply leads back to them, so a saved draft can always be found, copied or emptied.
    for (const id of d.read || !installed() ? waiting(sid).filter(id => !c.taskOrder.includes(id)) : []) {
      const here = to === id, name = taskOf(sid, id)?.title || (lost(sid, id) ? 'This task is no longer available' : 'A task');
      out.set(last, (out.get(last) || '') + `<button type="button" class="ch-tl${here ? ' on' : ''}" data-tldraft="${id}" data-morph-key="tl:${id}">${DOT}<b>${esc(name)}</b>${here ? '' : '<em>Draft</em>'}${CHEV}</button>`);
    }
    for (const [t, html] of out) out.set(t, `<div class="ch-tasklinks" role="group" aria-label="Tasks from this reply" data-morph-key="tls:${turns.indexOf(t)}">${html}</div>`);
    return out.size ? out : null;
  }

  /* ---- one task's view ---- */
  // What he wrote to this task since it last moved: in front of the chat, his own message is otherwise out of sight.
  function said(w, task) {
    const since = task.now?.at || 0, key = 'task:' + task.id, mark = 'Task id: ' + task.id;
    const got = (ch(w.id).turns || []).map(t => t.u).filter(u => u?.text && u.at > since && String(u.reply?.message || '').endsWith(mark)).map(u => u.text);
    const way = (OUTBOX?.forThread?.(w.thread) || []).filter(p => p.reply?.key === key && p.text && p.createdAt > since).map(p => p.text);
    return [...new Set([...got, ...way])].slice(-3);
  }
  function panel(w, el) {
    const v = views(w), task = v && taskOf(w.thread, v.id); if (!task) return { cls: '', html: '' };
    const order = ch(w.id).taskOrder || [], at = order.indexOf(task.id), now = task.now, wide = (el?.clientWidth || 0) >= WIDE;
    const step = (by, word, svg) => `<button type="button" class="ch-tlp-i" data-tlstep="${by}" aria-label="${word} task" title="${word} task"${order[at + by] ? '' : ' disabled'}>${svg}</button>`;
    const folder = task.folder ? chanFace(task.folder)?.label || task.folder : '', n = task.earlier.length;
    return { cls: wide ? ' ch-tl-beside' : ' ch-tl-front', html: `<aside class="ch-tlp" data-tlpanel="${task.id}" data-morph-key="tlp:${task.id}" data-state="${task.status}" tabindex="-1" aria-label="Task: ${esc(task.title)}"><nav class="ch-tlp-nav"><button type="button" class="ch-tlp-b" data-tlclose>${BACK}Back to chat</button>${order.length > 1 && at >= 0 ? `<span role="status">Task ${at + 1} of ${order.length}</span>${step(-1, 'Previous', BACK)}${step(1, 'Next', CHEV)}` : ''}</nav>`
      + `<div class="ch-tlp-in">${folder ? `<small>${esc(folder)}</small>` : ''}<h2>${esc(task.title)}</h2><p class="ch-tlp-st">${task.status ? `<span>${DOT}${WORDS[task.status]}</span>` : ''}<button type="button" class="ch-tlp-src" data-tlsource>Show the reply</button></p>`
      + (n ? `<button type="button" class="ch-tlp-fold" data-tlsteps aria-expanded="${!!v.steps}">${CHEV}${n} earlier step${n === 1 ? '' : 's'}</button>${v.steps ? `<ul class="ch-tlp-done">${task.earlier.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}` : '')
      + (now ? `${now.text ? `<h3>${esc(now.text)}</h3>` : ''}${now.detail ? `<p class="ch-tlp-d">${esc(now.detail)}</p>` : ''}${now.items.length ? `<ol>${now.items.map(i => `<li>${esc(i)}</li>`).join('')}</ol>` : ''}` : '<p class="ch-tlp-d">Nothing to show for this task yet.</p>')
      + `${said(w, task).map(t => `<p class="ch-tlp-you"><b>You</b>${esc(t)}</p>`).join('')}</div></aside>` };
  }
  // In front of the chat, the view covers exactly the messages: from the header's lower edge to the message box, however
  // tall either is. The messages keep their layout under it, so the reading place is where he left it.
  const SEEN = new WeakSet();
  const SIZE = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) { const root = e.target.closest('[data-chats]'); if (root) fit(root); } }) : null;
  function fit(el) {
    const T = el.querySelector(':scope > .ch-thread'), w = W[el.dataset.chats]; if (!T || !w || !T.querySelector(':scope > .ch-tlp')) return;
    if (T.classList.contains('ch-tl-beside') !== el.clientWidth >= WIDE && el.clientWidth) { renderThreadNow(w); return; }
    if (T.classList.contains('ch-tl-beside')) return;
    const fixed = getComputedStyle(T.querySelector(':scope > .ch-tlp')).position === 'fixed', r = fixed ? { top: 0, bottom: innerHeight } : T.getBoundingClientRect(), edge = s => [...T.querySelectorAll(s)].map(n => n.getBoundingClientRect()).filter(b => b.height);
    const top = Math.max(0, ...edge(':scope > :is(.ch-head, .ch-chat-head, .ch-pjtabs)').map(b => b.bottom - r.top)), low = Math.min(r.bottom, ...edge(':scope > :is(.ch-compose, .ch-swrow)').map(b => b.top));
    for (const [k, v] of [['--tl-top', top], ['--tl-low', r.bottom - low]]) { const px = Math.round(v) + 'px'; if (T.style.getPropertyValue(k) !== px) T.style.setProperty(k, px); }
  }
  function painted(el) {
    if (!el?.querySelector(':scope > .ch-thread > .ch-tlp')) return;
    if (SIZE) for (const n of [el, el.querySelector(':scope > .ch-thread > .ch-compose')]) if (n && !SEEN.has(n)) { SEEN.add(n); SIZE.observe(n); }
    fit(el);
  }
  const inEl = (w, s) => elOf(w.id)?.querySelector(s);
  function open(w, id) {
    const old = views(w); pick(w, id); ch(w.id).taskView = { sid: w.thread, id, steps: false };
    renderThreadNow(w); const p = inEl(w, '.ch-tlp'); if (p && old?.id !== id) p.scrollTop = 0;
    return p;
  }
  // Back to the chat. Words waiting for the task keep the box on it (its name stays above them); an empty box is the chat's.
  function close(w) {
    const v = views(w); if (!v) return false;
    ch(w.id).taskView = null; saveDraft(w.id); if (!hasWords(box(w.thread)) && !taking(w.thread)) point(w.thread, null);
    renderThreadNow(w); inEl(w, `[data-tlopen="${v.id}"]`)?.focus({ preventScroll: true });
    return true;
  }
  const shownView = () => Object.keys(CH).map(id => W[id]).find(w => w && views(w) && taskOf(w.thread, views(w).id) && elOf(w.id)?.getClientRects().length) || null;
  const closeTop = () => { const w = shownView(); return w ? close(w) : false; };

  // The taps; false = not one of them.
  function click(e, w) {
    if (!w) return false;
    const hit = s => e.target.closest(s), v = views(w);
    const go = hit('[data-tlopen]'); if (go) { if (v?.id === go.dataset.tlopen) close(w); else if (target(w.thread)?.id === go.dataset.tlopen || !stay(w.thread)) open(w, go.dataset.tlopen)?.focus({ preventScroll: true }); return true; }
    const words = hit('[data-tldraft]'); // the box goes to that task: its words are in it
    if (words) {
      const id = words.dataset.tldraft; if (target(w.thread)?.id === id || stay(w.thread)) return true;
      ch(w.id).taskView = null; point(w.thread, { id, title: taskOf(w.thread, id)?.title || '' }); renderThreadNow(w); inEl(w, '.ch-compose textarea')?.focus({ preventScroll: true }); return true;
    }
    if (!hit('.ch-tlp')) return false;
    if (hit('[data-tlclose]')) { close(w); return true; }
    const st = hit('[data-tlstep]'), order = ch(w.id).taskOrder || [];
    if (st) { const by = +st.dataset.tlstep, id = order[order.indexOf(v?.id) + by]; if (id && !stay(w.thread)) { open(w, id); const b = inEl(w, `[data-tlstep="${by}"]`); (b?.disabled ? inEl(w, '.ch-tlp') : b)?.focus({ preventScroll: true }); } return true; }
    if (hit('[data-tlsteps]')) { v.steps = !v.steps; renderThreadNow(w); inEl(w, '[data-tlsteps]')?.focus({ preventScroll: true }); return true; }
    if (hit('[data-tlsource]')) {
      const r = taskOf(w.thread, v?.id)?.replies.at(-1), c = ch(w.id), t = r && (c.turns || [])[turnFor(c.turns || [], r)]?.a;
      if (inEl(w, '.ch-tl-front')) close(w);
      if (t) void jumpToMessage(w.id, { message_id: t.id ?? null, at: t.at, top: true });
      return true;
    }
    return hit('button') ? true : false;
  }

  /* ---- opening a chat, and what is handed over from elsewhere ---- */
  // Tasks' "Reply to task" (WizardApp.nav.openThread with its item `tasks:<id>`): the box goes to that task.
  function take(sid, r, replace) {
    const id = /^tasks:([0-9a-f-]{36})$/.exec(r?.key || '')?.[1]; if (!id || !sid || sid === '__new__') return false;
    if (target(sid)?.id !== id && stay(sid)) return true; // his voice is being recorded for where the box is now
    point(sid, { id, title: str(r.title, 240), held: true, quote: r, replace: replace === true });
    const d = dataOf(sid); d.state = 'wait'; d.asked++; void load(sid); // it may be linked since the last read: not "gone" before Tasks answers
    return true;
  }
  // An older Tasks has no links read (404): its "Reply to task" is the quoted reply in the chat that it was before.
  // Words already typed for the task keep the box where they are.
  function older(sid) {
    const t = TARGETS.get(sid); if (!t?.quote || hasWords(box(sid)) || taking(sid)) return;
    if (t.replace || !KIT.drafts.get('direct:' + sid).reply) KIT.drafts.setReply('direct:' + sid, t.quote);
    point(sid, null);
    for (const w of windowsOn(sid)) renderThreadNow(w);
  }
  // A chat opens as a chat: its box goes to a task only when words wait there, or "Reply to task" just opened it.
  function opened(wid, sid) {
    ch(wid).taskView = null; if (DATA.has(sid)) dataOf(sid).turns = ''; // opened again: its links are read again
    const t = target(sid); if (!t) return;
    if (t.held) delete t.held; else if (!hasWords(box(sid)) && !taking(sid)) { TARGETS.delete(sid); keepTargets(); }
  }
  const idIn = r => /^task:([0-9a-f-]{36})$/.exec(r?.key || '')?.[1] || '';
  // The task box a message was written in ('' = the chat's own).
  const keyFor = (sid, r) => sid && sid !== '__new__' && idIn(r) ? keyOf(idIn(r), sid) : '';
  // An unsent message about to be edited (Edit): the task box it goes back to, or '' with the box on the chat itself. While
  // the chat's own draft is in the way (the box is on a task), that draft's key: Edit is refused, and the box stays put.
  function back(sid, r) {
    for (const w of windowsOn(sid)) saveDraft(w.id);
    const key = keyFor(sid, r); if (key || !target(sid)) return key;
    if (hasWords('direct:' + sid)) return 'direct:' + sid;
    point(sid, null); return '';
  }
  // Its words are in that box now: bring the box there.
  function show(sid, r) {
    if (!keyFor(sid, r)) return;
    point(sid, { id: idIn(r), title: str(r.title, 240) });
    for (const w of windowsOn(sid)) { const el = elOf(w.id); if (el) delete el.dataset.draftFor; loadDraft(w); renderThreadNow(w); }
  }
  // A typed Send to a task already known to be gone: the words stay in the box. (Every message is checked in outbox.js.)
  function refuse(sid, r) { if (!(idIn(r) && lost(sid, idIn(r)))) return false; toast('!', 'This task is no longer available · your words are kept. Tap × to write in the chat', 4200); return true; }
  const label = r => `<div class="ch-reply ch-reply-task${r.gone ? ' is-gone' : ''}" data-chreply role="group" aria-label="Replying to the task ${esc(clip(r.title, 120))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/></svg><span class="ch-reply-t"><b>${r.gone ? 'This task is no longer available' : esc(clip(r.title, 120))}</b></span><button type="button" class="ch-reply-x" data-chreplyx aria-label="Stop replying to this task and write in the chat" title="Back to the chat">×</button></div>`;
  const hasDraft = sid => waiting(sid).length > 0;
  return { back, boxKey, clear, click, closeTop, hasDraft, isBox, keyFor, label, leave, links, opened, painted, panel, pin, refuse, reply, replyOf, show, shownView, take, target };
};
