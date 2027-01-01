/* Wizard UX core: Chats › Projects (humanitylabs-org/wizard-ux#3201 and #3317, switch wizard/projects, off by default;
 * Miguel, 28 Dec 2026: "project-first and as intuitive as Claude Projects"). A project is a channel of the box's channel
 * store: its name, its note (the owner's instructions and memory, which the Agent Service gives every chat in it) and its
 * coordinator chat. This part draws, for the phone and the desktop alike:
 *   - the Projects home, Chats' first view (chatVars.chanView 'channels'): New project, then one card per project. The
 *     chats in no project are not on it (wizard-ux issue 3380): they are in Inbox, Sent, Archived, Search and Other;
 *   - the New project sheet (a name and what it is about) and a new chat's Project picker;
 *   - the project page: the coordinator's own thread (core/chats-threadpaint.js) with the project's name, its message box
 *     and its instructions, memory and threads, beside the conversation where there is room, else as tabs over it;
 *   - the pinned projects on top of Inbox, as cards in the chat rows' own frame (wizard-ux issues 3368, 3377).
 * createChats (core/chats.js) calls this once with the closure names it reads. Loaded before chats.js by both shells.
 * The look is the switch's own CSS (web/tweaks/wizard/projects/tweak.css). Switch off: nothing here draws or acts. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
/* The project note as its two parts. The store keeps one text; memory follows its own heading line, so a note written
 * before this (no heading) is all instructions. */
window.WizCore.projectNote = {
  MAX: 4000,
  split(note) {
    const t = String(note || ''), m = /(?:^|\n)## Memory[ \t]*(?:\n|$)/.exec(t);
    return m ? { instructions: t.slice(0, m.index).trim(), memory: t.slice(m.index + m[0].length).trim() } : { instructions: t.trim(), memory: '' };
  },
  join({ instructions = '', memory = '' }) {
    const i = instructions.trim(), m = memory.trim();
    return m ? `${i ? i + '\n\n' : ''}## Memory\n${m}` : i;
  },
};
window.WizCore.chatsParts.projects = function ({ ago, AGS, attOf, CH, ch, chanAt, chanElsewhere, chanFace, chanFeedRows, chanModelEmoji, chanOpen, channelsFor, chanStore, CHAN_STORE_MAX, chatsBack, chatVars, clip, closeSpacePicker, elOf, esc, H, ibFinished, ibLine, ibNeeds, ibTagFace, inChannel, isWorking, KIT, LIVE, norm, openChannelSheet, openChat, openNewDraft, OUTBOX, owner, pinMark, renderChatList, renderThreadLive, renderThreadNow, rowAgent, saveDraft, setDraft, spaceAgent, spaces, storeAgent, toast, W, winAgent }) {
  const DONE_SHOWN = 8, WIDE = 900;
  const NOTE = window.WizCore.projectNote;
  const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const MORE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
  const on = () => { try { return !!window.WizCore.projectsOn(); } catch (_) { return false; } };
  // A project's record: a channel the owner made (never the box's Daily or Alerts), not archived.
  const rec = id => (on() && chanStore()?.channels?.find(c => c.id === id && !c.kind && !c.archived)) || null;
  const byThread = sid => (sid && on() && chanStore()?.channels?.find(c => c.coordinator === sid && !c.kind && !c.archived)) || null;
  const nameOf = c => { const f = chanFace(c); return f.own ? f.title : f.label || c.name; };
  // The agent whose lists hold the project's chats ('' = the main list).
  const listAgent = c => (AGS()?.isOther?.(c.agent) ? c.agent : '');

  /* ---- first view ---- */
  // Chats opens on the Projects home once per page (and when the switch goes on); any view the owner picks since stays.
  let settled = false;
  const LEFT = new Set(); // the windows whose folder, left open from before the switch went on, is put away
  function settle(w) {
    if (!on()) { if (window.WosExperience?.state?.tweaks?.length) giveBack(); return; } // (switched off, maybe on another device)
    const first = !settled, o = w && (W[owner(w.id)] || w); if (first) { settled = true; chatVars.chanView = 'channels'; }
    if (!o || LEFT.has(o.id)) return;
    LEFT.add(o.id);
    // A project has no list of its own to stand in, and a new chat says which project it is in: the home shows instead.
    const open = o.chan && !chanElsewhere(w) ? chanOpen(w) : null;
    if (open && rec(open.id)) { o.focus = o.chan.prev || null; o.chan = null; }
    else if (!open && o.focus?.kind === 'space') o.focus = null;
    // The first view shows every agent, as Inbox does (core/chats-agentrows.js actAllAgents); a chat being written keeps its own.
    else if (first && !open && o.focus && !o.agent && o.thread !== '__new__') o.focus = null;
  }
  const chosen = () => { settled = true; };
  try { window.addEventListener('wos:tweak-choice', () => { if (on()) return; settled = false; LEFT.clear(); giveBack(); }); } catch (_) {}
  const homeOn = w => on() && !!w && !w.thread && chatVars.chanView === 'channels' && !ch(w.id).sent && !chanOpen(w);

  /* ---- chats started in a project ----
   * New chat in a project makes the chat on the box at once, filed in the project (live-channels.js chat), and opens it
   * as any other thread: what is typed or said there, its model and Stop are that thread's own. The box lists no chat
   * without a message, so this device remembers the ones it made until the box lists them, by id: { p: its project,
   * a: its agent ('' = the main one), at, sent (when its first message went), model (1 = made with one he picked) }. One never written in is what the next
   * New chat opens; one with words left in it is under Draft in the project's threads. */
  const MADE_KEY = 'wos.projects.new.v1', SENT_FOR = 10 * 60e3;
  let MADE = null;
  function made() {
    if (!MADE) { try { MADE = JSON.parse(localStorage.getItem(MADE_KEY) || '{}'); } catch (_) {} if (!MADE || typeof MADE !== 'object' || Array.isArray(MADE)) MADE = {}; }
    return MADE;
  }
  function keep(sid, rec) { MADE = null; const all = made(); if (rec) all[sid] = rec; else delete all[sid]; try { localStorage.setItem(MADE_KEY, JSON.stringify(all)); } catch (_) {} }
  try { window.addEventListener('storage', e => { if (e.key === MADE_KEY) MADE = null; }); } catch (_) {}
  OUTBOX?.onSent?.(it => { const m = made()[it?.sessionId]; if (m && !m.sent) keep(it.sessionId, { ...m, sent: Date.now() }); });
  const written = s => !!s && !s.synthetic && (Number(s.messageCount) > 0 || !!s.lastAssistantAt || !!s.preview);
  const waiting = sid => (OUTBOX?.forThread?.(sid) || []).filter(it => it.sessionId === sid);
  const left = sid => { const d = KIT.drafts.get('direct:' + sid); return d.text.trim() || (d.files.length ? (d.files.length === 1 ? 'A file' : `${d.files.length} files`) : ''); };
  const showing = sid => Object.keys(CH).some(k => W[k]?.thread === sid);
  // The project of a chat made here that nothing was sent in yet, or null.
  const fresh = sid => { const m = sid && on() ? made()[sid] : null; return m && !m.sent && !waiting(sid).length && !written(LIVE.session(sid)) ? rec(m.p) : null; };
  // A project's own chat is named by its project; one made here says New chat, then its first words, until the box names it.
  function title(sid) {
    const c = byThread(sid); if (c) return nameOf(c);
    return sid && on() && made()[sid] && !written(LIVE.session(sid)) ? clip(String(waiting(sid)[0]?.text || '').trim(), 60) || 'New chat' : '';
  }
  // The ones of project `c` the box does not list yet (`list` = those it does), as rows: being sent, or a draft.
  function unlisted(c, list) {
    const out = [];
    for (const [sid, m] of Object.entries(made())) {
      if (m?.p !== c.id) continue;
      const row = list.find(s => s.id === sid), sends = waiting(sid), words = left(sid);
      if (row || (m.sent && Date.now() - m.sent > SENT_FOR)) { if (!row || written(row)) keep(sid, null); continue; }
      const it = { id: sid, updatedAt: new Date(m.sent || m.at).toISOString(), title: clip(sends[0]?.text || words || '', 60) };
      if (sends.some(x => x.state === 'failed')) out.push({ ...it, pj: 'needs', line: 'Not sent · open it to try again' });
      else if (sends.length || m.sent) out.push({ ...it, pj: 'running', line: 'Starting' });
      else if (words) out.push({ ...it, pj: 'draft', line: 'Not sent yet' });
    }
    return out;
  }
  // Projects switched off: those chats have no place on screen, so the words left in them are drafts again.
  function giveBack() {
    for (const [sid, m] of Object.entries(made())) {
      if (m.sent || showing(sid)) continue; // (open in a window: when he leaves it)
      const d = KIT.drafts.get('direct:' + sid), to = m.a ? 'agentnew:' + m.a : `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      if (!left(sid) || (m.a && KIT.drafts.all()[to])) continue;
      KIT.drafts.set(to, d.text, d.files); KIT.drafts.clear('direct:' + sid); globalThis.WizCore?.draftUploads?.moved('direct:' + sid, to); keep(sid, null);
    }
  }

  /* ---- a project's chats ---- */
  function allRows(agent = '') {
    const m = new Map(), read = (LIVE.chanStore?.rows?.() || []).filter(s => (rowAgent(s) === (AGS()?.defaultId?.() || 'hermes') ? '' : rowAgent(s)) === agent); // (project pages opened before)
    for (const s of [...read, ...(LIVE.searchRows?.(agent) || []), ...((LIVE.sessionsFor ? LIVE.sessionsFor(agent) : LIVE.sessions) || [])]) if (s && typeof s.id === 'string') m.set(rowAgent(s) + '|' + s.id, s);
    return [...m.values()].filter(s => !s.hidden);
  }
  const feedOf = c => ({ id: c.id, name: c.name, agent: c.agent === 'hermes' ? AGS()?.defaultId?.() || 'hermes' : c.agent });
  const inboxIds = () => { try { return window.WizCore.inboxIds?.() || new Set(); } catch (_) { return new Set(); } };
  /* Needs you (a decision of his is pending: the rule of the Inbox row's yellow dot, ibNeeds; being in Inbox is not one,
   * wizard-ux issue 3379), Running (as the chat list counts it: a run, an active follow-up or a background helper) or Done. */
  function stateOf(s) {
    if (s.pj) return s.pj;
    if (s.archived) return 'done';
    if (ibNeeds(s)) return 'needs';
    return isWorking(s) || window.WizChatsListModel?.isListWorking?.(s) ? 'running' : 'done';
  }
  /* Smart inbox on (wizard-ux issue 3443): a project's chats, and Other's (tagRowsBody, core/chats-inboxrows.js), stand in
   * the Inbox's own order, each list newest first as given: needs you, running, then `news` (an FYI he has not marked done,
   * a failed run, his call, one he pinned or put in Inbox himself), and folded away done and snoozed. A chat he archived,
   * or Auto-archive after took (WizCore.autoArchived, issue 3395), is in Archived and not here. null = Smart inbox off. */
  const smart = () => { try { return !!window.WizChatsListModel?.smartInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } };
  function inOrder(list) {
    if (!on() || !smart()) return null;
    const C = window.WizCore, place = C.inboxPlace?.() || null, pin = C.inboxRowsFacts?.()?.pin, by = { needs: [], running: [], news: [], draft: [], done: [], snoozed: [] };
    const fyi = s => attOf(s)?.state === 'fyi' && !LIVE.handled?.(s);
    for (const s of list) {
      if (!s.pj && (s.archived || C.autoArchived?.(s))) continue;
      const k = stateOf(s);
      by[k !== 'done' ? k : window.WizChatsListModel.deferred(s) ? 'snoozed' : fyi(s) || Number(pin?.(s)) > 0 || !ibFinished(s, place) ? 'news' : 'done'].push(s);
    }
    return by;
  }
  // A project's own chat has something for him: a decision, or a result still in Inbox. Its page offers Archive and Snooze then.
  const hasNews = s => { const k = stateOf(s); return k === 'needs' || (k === 'done' && !s.archived && inboxIds().has(s.id)); };
  const newest = (a, b) => (chanAt(b) || 0) - (chanAt(a) || 0);
  // Its threads: every chat filed in it but the coordinator, newest first.
  // Its page reads the project's whole list from the box (chanFeedRows); given `rows`, only those are looked at: the home
  // draws every card at once, and a read per card would never end with more projects than the store keeps lists for.
  function threadsOf(c, rows = null) {
    const f = feedOf(c);
    const list = (rows || chanFeedRows(f, allRows(listAgent(c)))).filter(s => !s.hidden && s.id !== c.coordinator && inChannel(f, s));
    return list.concat(unlisted(c, list)).sort(newest);
  }
  function helpers(s) { const h = s?.helperStatus, n = Number(h?.pending) || 0; return h?.phase === 'running' && n > 0 ? `${n} helper${n === 1 ? '' : 's'} running` : ''; }
  // One line on where a thread is.
  function lineOf(s, state) {
    if (s.pj) return s.line;
    const said = String(s.preview || '').replace(/\s+/g, ' ').trim();
    if (state === 'running') return helpers(s) || (said ? `Working · ${said}` : 'Working');
    if (state === 'needs') return attOf(s)?.ask || s.attention?.ask || (s.status === 'waiting_for_approval' ? 'Waiting for your OK' : said || 'Has something for you');
    if (['failed', 'interrupted'].includes(s.status)) return ibLine(s);
    return said || 'Done';
  }

  /* ---- the Projects home ---- */
  const initial = name => esc([...String(name).trim()][0]?.toUpperCase() || '·');
  function icon(c) { const f = ibTagFace(c.name); return f.ti ? `<span class="ch-pj-ic${f.ti}" aria-hidden="true">${f.av}</span>` : `<span class="ch-pj-ic ch-pj-ini" aria-hidden="true">${initial(chanFace(c).label)}</span>`; }
  // The list's projects: pinned first in their order, then the ones used last.
  function projectsFor(w) {
    const o = w ? W[owner(w.id)] || w : null, base = { id: '__projects__', focus: o?.agent ? { kind: 'agent', key: o.agent } : null };
    return channelsFor(base).map(c => rec(c.id)).filter(Boolean);
  }
  /* A card is two lines: name and last activity, then how many chats, how many need you and how many run. What the project
   * is about shows on its page only (wizard-ux issue 3368). `inbox`: the card stands on top of Inbox, so it takes the
   * chat row's own frame and picture (ibRow, core/chats-inboxrows.js): its size, icon and text edge are the rows' in
   * every Look, and it has no pin mark, being there says so (wizard-ux issue 3377). */
  function card(c, rows, cur, inbox = false) {
    const mine = threadsOf(c, rows).filter(s => s.pj !== 'draft'), many = Math.max(mine.length, (c.count || 0) - (c.coordinator ? 1 : 0) - Object.keys(made()).filter(sid => fresh(sid)?.id === c.id).length), f = feedOf(c), co = c.coordinator ? rows.find(s => s.id === c.coordinator && rowAgent(s) === f.agent) : null;
    const live = (co ? [co, ...mine] : mine).filter(s => !s.archived), n = { needs: 0, running: 0, done: 0 };
    for (const s of live) n[stateOf(s)]++;
    const at = Math.max(Date.parse(c.createdAt) || 0, ...live.map(s => chanAt(s) || 0));
    const open = !!cur && (cur === c.coordinator || mine.some(s => s.id === cur)), label = chanFace(c).label || nameOf(c);
    const two = [`<span>${many ? `${many} chat${many === 1 ? '' : 's'}` : 'No chats yet'}`, n.needs && `<span><b class="ch-pjc-need">${n.needs} need${n.needs === 1 ? 's' : ''} you</b>`, n.running && `<span>${n.running} running`].filter(Boolean).join(' ·</span> ') + '</span>';
    const box = (cls, pic, bd) => `<button type="button" class="${cls}ch-pjc${open ? ' cur' : ''}" data-chchan="${esc(c.id)}" data-morph-key="pjc:${esc(c.id)}"${open ? ' aria-current="page"' : ''} aria-haspopup="dialog" aria-keyshortcuts="Shift+F10">${pic}<span class="${bd}ch-pjc-b"><span class="ch-pjc-l"><b>${esc(label)}</b>${c.pinned && !inbox ? pinMark() : ''}<time>${esc(at ? ago(at) : '')}</time></span><span class="ch-pjc-s">${two}</span></span></button>`;
    const f0 = inbox ? ibTagFace(c.name) : null;
    return { at, pinned: !!c.pinned, pinOrder: c.pinOrder || 0, html: inbox
      ? `<div class="ch-ib-wrap ch-ib-slim ch-pjw${f0.ti}" data-morph-key="pjw:${esc(c.id)}">${box('ch-row ch-ib-row ', f0.ti ? f0.av : `<span class="ch-ib-av" aria-hidden="true">${initial(label)}</span>`, 'ch-ib-bd ')}</div>`
      : box('', icon(c), '') };
  }
  // The cards of `list`, pinned first in pin order, then the ones used last. `rows`: the list's own chats.
  function cardsOf(list, rows, inbox = false) {
    const cur = chatVars.rowCur, own = new Map();
    const all = list.map(c => { const a = listAgent(c); if (a && !own.has(a)) own.set(a, allRows(a)); return card(c, a ? own.get(a) : rows, cur, inbox); })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.pinned ? a.pinOrder - b.pinOrder : b.at - a.at));
    return all.length ? `<div class="ch-pjcs">${all.map(x => x.html).join('')}</div>` : '';
  }
  const listRows = w => allRows((W[owner(w.id)] || w).agent || '');
  // The pinned projects on top of Inbox (wizard-ux issue 3368; '' = none). They are no chats: no count reads them.
  function inboxPins(w) {
    const list = on() ? projectsFor(w).filter(c => c.pinned) : [];
    return list.length ? `<section class="ch-pjpins" aria-label="Pinned projects">${cardsOf(list, listRows(w), true)}</section>` : '';
  }
  // Archived projects, folded under everything else (the Folders page's own fold): Restore brings one back.
  const isArchived = id => !!chanStore()?.channels?.find(c => c.id === id)?.archived;
  function archivedSec(w) {
    const o = W[owner(w.id)] || w, list = channelsFor({ id: '__projects__', focus: o.agent ? { kind: 'agent', key: o.agent } : null }, { archived: true }).filter(c => isArchived(c.id));
    return list.length ? `<section class="ch-sec ch-pja${chatVars.chanArchOpen ? ' open' : ''}" data-sec="chan-archive"><button type="button" class="ch-pjo-h" data-chchanarch aria-expanded="${!!chatVars.chanArchOpen}"><span>Archived projects</span><small>${list.length}</small><i aria-hidden="true"></i></button>${chatVars.chanArchOpen ? list.map(c => `<div class="ch-pja-r">${icon(c)}<b>${esc(chanFace(c).label || nameOf(c))}</b><button type="button" data-pjrestore="${esc(c.id)}" aria-label="Restore ${esc(nameOf(c))}">Restore</button></div>`).join('') : ''}</section>` : '';
  }
  async function restore(w, id) {
    const c = chanStore()?.channels?.find(x => x.id === id); if (!c) return;
    const r = LIVE.chanStore.patch({ id, archived: false }); renderChatList(w, elOf(w.id));
    toast((await r)?.ok ? '✓' : '!', (await r)?.ok ? `Restored ${nameOf(c)}` : 'Not restored · try again', 1800);
  }
  // Archived: a window showing its page goes back to the Projects home.
  function archived(id) {
    const c = on() && chanStore()?.channels?.find(x => x.id === id); if (!c?.coordinator) return;
    for (const w of Object.keys(CH).map(x => W[x])) if (w?.thread === c.coordinator) { ch(w.id).trail = []; chatsBack(w); }
  }
  function homeBody(w) {
    if (!chanStore()) return '<div class="ch-empty">Your projects show here once your Wizard answers.</div>';
    const rows = listRows(w), cards = cardsOf(projectsFor(w), rows);
    return `<section class="ch-pjh" data-part="projects-home"><button type="button" class="ch-pjnew" data-pjnew aria-haspopup="dialog">${PLUS}<span>New project</span></button>`
      + (cards || '<p class="ch-pj-teach">Projects keep an ongoing effort in one place: one chat to talk to, its own instructions and memory.</p>')
      + '</section>' + archivedSec(w);
  }

  /* ---- opening a project ---- */
  const COMING = new Set();
  function show(w, sid, agent) {
    if (agent) LIVE.pinAgent?.(sid, agent); // (its agent is known before its first read: a fast message goes there)
    // A list beside its thread (the AI apps sidebar) opens it in the main Chats, as a tapped row does.
    if (/::side$/.test(String(w.id)) && H.openThread) H.openThread(sid); else openChat(owner(w.id), sid);
  }
  // True when `id` is a project (its page is opening); false for anything else (Other, Daily, Alerts, an agent).
  function open(w, id) {
    const c = rec(id); if (!c || !w) return false;
    const o = W[owner(w.id)] || w;
    // Listed in the project: it is there. Else (a new project's, still empty) the box is asked first (live-channels.js coordinator).
    if (c.coordinator && allRows(listAgent(c)).some(s => s.id === c.coordinator && inChannel(feedOf(c), s))) { show(w, c.coordinator, listAgent(c)); return true; }
    if (COMING.has(id)) return true;
    COMING.add(id);
    const nav = ch(o.id).readNav;
    Promise.resolve(LIVE.chanStore.coordinator(id)).catch(() => '').then(sid => {
      COMING.delete(id);
      if (!sid) { toast('!', 'Couldn’t open the project · try again', 2600); return; }
      if (ch(o.id).readNav === nav) show(w, sid, listAgent(c)); // (a chat opened meanwhile wins)
    });
    return true;
  }

  /* ---- sheets: New project, a new chat's project ---- */
  // The Space picker's own shade and card (Back, Esc and an outside tap close it: core/chats-spaces.js closeSpacePicker).
  function sheet(tab, label, body) {
    closeSpacePicker();
    const p = { tab, project: true }; chatVars.spacePicker = p;
    const wrap = document.createElement('div'); wrap.dataset.chspacepicker = ''; wrap.className = 'ch-space-shade ch-pjs';
    wrap.innerHTML = `<div class="ch-space-picker" role="dialog" aria-modal="true" aria-label="${esc(label)}"><header><b>${esc(label)}</b><button type="button" data-pjclose aria-label="Close">×</button></header>${body}</div>`;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-pjclose]')) closeSpacePicker(); });
    wrap.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeSpacePicker(); return; }
      if (e.key !== 'Tab') return;
      const items = [...wrap.querySelectorAll('button:not(:disabled), input, textarea')].filter(n => n.getClientRects().length), at = items.indexOf(document.activeElement), to = at + (e.shiftKey ? -1 : 1);
      if (to < 0 || to >= items.length) { e.preventDefault(); items[to < 0 ? items.length - 1 : 0]?.focus(); }
    });
    return { p, wrap };
  }
  const agentHere = w => winAgent(w) || AGS()?.defaultId?.() || 'hermes';
  function openNew(w, tab = null) {
    if (!chanStore()) { toast('!', 'Your Wizard isn’t answering yet', 2400); return; }
    const { p, wrap } = sheet(tab, 'New project', `<form class="ch-pj-form"><label>Name<input name="name" maxlength="60" autocomplete="off" enterkeyhint="next" placeholder="Garden redesign"></label>
      <label>What are you working on?<textarea name="about" rows="4" maxlength="3000" placeholder="Redo the back garden by May. Budget 3000 euros, low upkeep."></textarea></label>
      <p role="alert" hidden></p><button type="submit" class="ch-pj-go" disabled>Create project</button></form>`);
    const form = wrap.querySelector('form'), go = form.querySelector('.ch-pj-go'), err = form.querySelector('[role="alert"]');
    const say = t => { err.textContent = t; err.hidden = !t; };
    form.addEventListener('input', () => { go.disabled = !form.elements.name.value.trim(); say(''); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const typed = form.elements.name.value.replace(/\s+/g, ' ').trim(), about = form.elements.about.value.trim(), agent = (W[owner(w.id)] || w).agent || AGS()?.defaultId?.() || 'hermes';
      if (!typed || p.busy) return;
      const o = ch(owner(w.id)), nav = o.readNav;
      const mine = spaces().filter(s => spaceAgent(s) === agent), words = n => norm(chanFace(n).label || n);
      const same = mine.find(s => words(s.name) === words(typed));
      if (same || ['general', 'other'].includes(norm(typed))) { say(same && isArchived(same.id) ? 'An archived project has that name. Restore it from Archived projects, or pick another name.' : 'You already have a project with that name.'); return; }
      if (mine.length >= CHAN_STORE_MAX) { say(`You have ${CHAN_STORE_MAX} projects, the most there can be, archived ones included.`); return; }
      p.busy = true; go.disabled = true; go.textContent = 'Creating…';
      const name = window.WizCore.channelAutoName(typed), c = await LIVE.chanStore.create(name, storeAgent(agent));
      if (!c) { p.busy = false; go.disabled = false; go.textContent = 'Create project'; const t = 'Couldn’t create it. Check the connection and try again.'; if (chatVars.spacePicker === p) say(t); else toast('!', t, 3200); return; }
      if (about) { const r = await LIVE.chanStore.editNote(c.id, () => about); if (!r?.ok) toast('!', 'The project is made, but its instructions weren’t saved · add them on its page', 4000); }
      const waiting = chatVars.spacePicker === p; if (waiting) closeSpacePicker();
      chanModelEmoji(c.id, name, storeAgent(agent), AGS()?.get?.(agent)?.privacy === 'private').catch(() => {});
      // Closed meanwhile, or another chat opened: he stays where he went.
      if (waiting && o.readNav === nav) open(w, c.id); else toast('✓', `${nameOf(c)} is ready in Projects`, 2400);
    });
    requestAnimationFrame(() => form.elements.name.focus({ preventScroll: true }));
  }
  /* The Project line over a new chat's box: a one-off (None), or a project's chat nothing was sent in yet. Picking moves
   * the words, files and model to a new chat there. A project of an agent this window is not on keeps its chat.
   * On the desktop it is a line of text and its menu stands right over it (wizard-ux issue 3382); the phone has a pill and a sheet. */
  const deskPick = () => document.documentElement.dataset.shell === 'desktop';
  const pickable = w => projectsFor(w).filter(c => (storeAgent(agentHere(w)) === c.agent));
  function newPick(w) {
    if (!on() || !w || !chanStore()) return '';
    const c = fresh(w.thread); if (w.thread !== '__new__' && (!c || listAgent(c) !== winAgent(w))) return '';
    return `<div class="ch-pjpick"><button type="button" data-pjpick aria-haspopup="dialog"${deskPick() ? ` aria-expanded="${chatVars.spacePicker?.pick === w.id}"` : ''} aria-label="Project: ${esc(c ? nameOf(c) : 'None')}. Change"><span>Project${deskPick() ? ':' : ''}</span><b>${esc(c ? nameOf(c) : 'None')}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button></div>`;
  }
  // What the box holds goes along whole: not while a voice note or an upload is still on its way into it.
  function held(w) {
    const why = [H.recordingFor?.(), H.voiceInto?.()].includes(w.thread) ? 'Send or cancel your voice note first, then change the project' : (ch(w.id).files || []).some(f => f?.uploading) ? 'Wait for your file to upload, then change the project' : '';
    if (why) toast('!', why, 2600);
    return !!why;
  }
  /* Keeps the open menu over its line and inside the chat's pane, also when the window, the pane or the message box
   * changes size; the line gone (the chat was sent or left elsewhere), the menu goes too. Its choices scroll; in a very short
   * pane it is only the choices (LOW, tweak.css), and covers its line before it leaves the pane. */
  function standOver(w, p, wrap) {
    const GAP = 6, EDGE = 8, LOW = 160, ONE = 52, card = wrap.firstElementChild, line = () => elOf(w.id)?.querySelector('[data-pjpick]');
    const place = () => {
      if (chatVars.spacePicker !== p) return;
      const b = line(), at = b?.getBoundingClientRect(); if (!at?.width) { closeSpacePicker(); return; }
      const top = Math.max(0, elOf(w.id).getBoundingClientRect().top) + EDGE, bottom = Math.max(at.top - GAP, top + ONE);
      wrap.classList.toggle('ch-pjs-low', bottom - top < LOW);
      Object.assign(card.style, { left: at.left + 'px', bottom: innerHeight - bottom + 'px', maxWidth: b.parentElement.getBoundingClientRect().right - at.left + 'px', maxHeight: bottom - top + 'px' });
    };
    const size = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null, el = elOf(w.id);
    for (const n of [el, el?.querySelector('.ch-msgs')]) if (n) size?.observe(n);
    window.addEventListener('resize', place);
    p.off = () => { size?.disconnect(); window.removeEventListener('resize', place); };
    place();
  }
  function openPick(w, tab) {
    if (held(w)) return;
    const from = w.thread, cur = fresh(from)?.id || '', opt = (id, t) => `<button type="button" class="ch-fopt${id === cur ? ' on' : ''}" data-pjset="${esc(id)}" aria-pressed="${id === cur}"><span>${esc(t)}</span>${id === cur ? '<b>✓</b>' : ''}</button>`;
    const { p, wrap } = sheet(tab, 'Start this chat in', `<div class="ch-space-rows">${opt('', 'None (one-off chat)')}${pickable(w).map(c => opt(c.id, nameOf(c))).join('')}${projectsFor(w).length > pickable(w).length ? '<p class="ch-pj-teach">Another agent’s project starts its chats from its own page.</p>' : ''}</div>`);
    if (deskPick()) { p.pick = w.id; wrap.classList.add('ch-pjs-over'); tab.setAttribute('aria-expanded', 'true'); standOver(w, p, wrap); }
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-pjset]'); if (!b) return; closeSpacePicker(); if (w.thread !== from || b.dataset.pjset === cur) return;
      if (b.dataset.pjset) void chatIn(w, b.dataset.pjset, true); else oneOff(w); });
    requestAnimationFrame(() => { const b = wrap.querySelector('[aria-pressed="true"]'); b?.focus({ preventScroll: true }); if (p.pick) b?.scrollIntoView?.({ block: 'nearest' }); });
  }
  // Takes what the window's box holds out of it.
  function takeWords(w) {
    saveDraft(w.id);
    const v = ch(w.id), key = v.draftFor, d = key ? KIT.drafts.get(key) : { text: '', files: [] };
    if (key) KIT.drafts.clear(key);
    v.draft = ''; v.files = []; v.draftFor = ''; return d;
  }
  const joined = (a, b) => [a, b].filter(x => x && x.trim()).join('\n');
  // The model picked for the new chat in front ({ model, provider, agent? }), or null.
  function picked(w) {
    if (w.thread === '__new__') return ch(w.id).newModel || null;
    const r = window.WosModels?.selections?.get(w.thread), a = made()[w.thread]?.a; return r?.model ? { model: r.model, provider: r.provider, ...(a ? { agent: a } : {}) } : null;
  }
  function oneOff(w) {
    if (held(w)) return;
    const pick = picked(w), d = takeWords(w), v = ch(w.id); openNewDraft(w.id);
    v.newModel = pick; // (an agent's window keeps one new chat: what waits in it stays, these words after it)
    if (d.text || d.files.length) setDraft(w.id, joined(v.draft, d.text), [...(v.files || []), ...d.files]);
    renderThreadNow(w);
  }
  /* Opens a new chat of project `id`; Back from it is the project. `move`: what is in this window's new chat goes along.
   * It is that project's agent's chat; the window keeps the one it shows. */
  async function chatIn(w, id, move = false) {
    const c = rec(id), v = ch(w.id), nav = v.readNav, was = w.thread, a = c ? listAgent(c) : '', busy = 'chat:' + id, pick = move ? picked(w) : null, had = move && !!v.draft;
    if (!c || COMING.has(busy)) return;
    if (pick?.agent && pick.agent !== a) { toast('!', 'A private agent’s chat can’t join this project · pick another model first', 3200); return; }
    COMING.add(busy);
    const route = pick?.model && pick.provider ? { model: pick.model, provider: pick.provider } : null;
    // (one made with another model, or open in a window, is not used again)
    const empty = Object.keys(made()).find(sid => made()[sid].a === a && fresh(sid)?.id === id && !made()[sid].model && !window.WosModels?.selections?.get(sid) && !left(sid) && !showing(sid));
    const sid = await Promise.resolve(LIVE.chanStore.chat(id, empty || '', route)).catch(() => '');
    COMING.delete(busy);
    if (!sid) { toast('!', 'Couldn’t start a chat in this project · check the connection and try again', 3200); return; }
    keep(sid, { p: id, a, at: Date.now(), ...(route ? { model: 1 } : {}) });
    if (W[w.id] !== w || w.thread !== was || v.readNav !== nav || (had && !v.draft) || (move && held(w))) return; // (he went on, or sent it, meanwhile: his words stay where they are)
    if (a) LIVE.pinAgent?.(sid, a);
    if (route) window.WosModels?.selections?.set(sid, { ...route, version: 0 });
    if (move) { const d = takeWords(w); if (d.text || d.files.length) KIT.drafts.set('direct:' + sid, d.text, d.files); v.newModel = null; }
    v.trail = c.coordinator ? [c.coordinator] : [];
    openChat(w.id, sid, { keepTrail: true });
  }
  // What a chat made here shows before its first message ('' = not one).
  function hello(sid) {
    const c = fresh(sid); if (!c) return '';
    return `<div class="ch-pj-hello">${icon(c)}<b>New chat in ${esc(chanFace(c).label || nameOf(c))}</b><p>It follows this project’s instructions and memory.</p></div>`;
  }

  /* ---- the project page ---- */
  const PARTS = { instructions: { t: 'Instructions', empty: 'How this project should be worked on. Every chat in it follows this.' }, memory: { t: 'Memory', empty: 'Facts and decisions every chat in this project should remember.' } };
  function notePart(c, v, k) {
    const P = PARTS[k], ed = v.pjEdits?.[c.id + ':' + k] || null, text = NOTE.split(c.note)[k];
    return `<section class="ch-pjn" data-pjpart="${k}"><header><h3>${P.t}</h3>${ed ? '' : `<button type="button" data-pjedit="${k}" aria-label="Edit ${P.t.toLowerCase()}">Edit</button>`}</header>`
      + (ed ? `${ed.newer !== undefined ? `<p class="ch-pjn-new" role="alert"><b>Changed elsewhere meanwhile:</b> ${esc(ed.newer || 'it was cleared')}<br>Save again to replace it with yours.</p>` : ''}<textarea data-pjtext="${k}"${ed.busy ? ' readonly' : ''} rows="7" maxlength="${NOTE.MAX}" aria-label="${P.t}" placeholder="${esc(P.empty)}">${esc(ed.text)}</textarea><div class="ch-pjn-b"><button type="button" class="wz-button dismiss" data-pjcancel="${k}">Cancel</button><button type="button" class="go wz-button" data-pjsave="${k}"${ed.busy ? ' disabled' : ''}>${ed.busy ? 'Saving…' : 'Save'}</button></div>`
        : `<button type="button" class="ch-pjn-t${text ? '' : ' empty'}" data-pjedit="${k}">${esc(text || P.empty)}</button>`) + '</section>';
  }
  function threadList(c, v, list) {
    const order = inOrder(list), by = order || { needs: [], running: [], draft: [], done: [] };
    if (!order) for (const s of list) by[stateOf(s)].push(s);
    // A hold on the phone, a right-click or Shift+F10 on the desktop opens the chat's own actions menu, as in Inbox
    // (wizard-ux issues 3350, 3384; ROW_MENU, core/chats-rowacts.js).
    // One the box does not list yet (`pj`: a draft, or being sent) has none.
    const menu = s => (!s.pj ? ' data-pjhold aria-haspopup="dialog"' : '');
    const row = (s, k) => `<button type="button" class="ch-pjr" data-pjthread="${esc(s.id)}"${menu(s)} data-morph-key="pjr:${esc(s.id)}" data-pjstate="${k}"><i aria-hidden="true"></i><span><b>${esc(s.title || 'New chat')}</b><small>${esc(clip(lineOf(s, k), 120))}</small></span><time>${esc(ago(chanAt(s)))}</time></button>`;
    const part = k => (v.pjAll === c.id || k !== 'done' ? by[k] : by[k].slice(0, DONE_SHOWN)), rows = k => part(k).map(s => row(s, k)).join('');
    const more = () => (part('done').length < by.done.length ? `<button type="button" class="ch-more" data-pjall>Show all ${by.done.length} done</button>` : '');
    const group = ([k, t]) => (by[k]?.length ? `<div class="ch-pjg" data-pjgroup="${k}"><h4>${t}<small>${by[k].length}</small></h4>${rows(k)}</div>` : '');
    // Smart inbox on: one quiet line each, closed until he opens it here (the Inbox's Done row, core/chats-inboxrows.js ibFold).
    const fold = ([k, t]) => { const n = by[k].length, open = !!v.pjFold?.[`${c.id}:${k}`]; return n ? `<div class="ch-pjg ch-pjf${open ? ' open' : ''}" data-pjgroup="${k}"><button type="button" class="ch-pjo-h" data-pjfold="${k}" aria-expanded="${open}" aria-label="${t}, ${n} chat${n === 1 ? '' : 's'}"><span>${t} · ${n}</span><i aria-hidden="true"></i></button>${open ? rows(k) + (k === 'done' ? more() : '') : ''}</div>` : ''; };
    const body = [['needs', 'Needs you'], ['running', 'Running'], ['news', 'Updates'], ['draft', 'Draft']].map(group).join('') + (order ? [['done', 'Done'], ['snoozed', 'Snoozed']].map(fold).join('') : group(['done', 'Done']) + more());
    return `<section class="ch-pjt" data-pjpart="threads"><header><h3>Threads</h3><button type="button" data-pjchat aria-label="New chat in this project">${PLUS}<span>New chat</span></button></header>`
      + (body || `<p class="ch-pj-teach">${list.length ? 'Nothing open here. This project’s finished chats are in Archived.' : 'Work this project starts shows up here, with what needs you on top.'}</p>`) + '</section>';
  }
  // The tabs sit in the thread's own header; the desktop hides that one (its window has a title), so there they are a row.
  const tabsAt = html => (document.documentElement.dataset.shell === 'desktop' ? { head: '', bar: html } : { head: html, bar: '' });
  /* The page around the coordinator's thread, or null when `w` shows no project: `head` / `bar` its tabs (one column), `side` its
   * panel, `empty` the first-open line, `cls` / `attr` for the thread, `name` for the header and the message box. */
  function page(w, el) { const p = pageOf(w, el); if (p) ch(w.id).pjSide = p.side; return p; }
  /* A shell's live changes (web/app-deskbar.js, desktop/desktop-pickany.js) re-read an open thread, not the project around it: a chat moved,
   * archived or snoozed from its menu left Threads only at the next list read (wizard-ux issue 3350). Painted again when
   * what the page lists has changed, never under a finger or an open menu. */
  function live(w) {
    if (!on() || !byThread(w?.thread) || chatVars.lp?.wid === w.id || chatVars.rowSheet?.wid === w.id) return;
    const el = elOf(w.id), p = el && pageOf(w, el); if (p && p.side !== ch(w.id).pjSide) renderThreadLive(w);
  }
  function pageOf(w, el) {
    const c = byThread(w?.thread); if (!c) return null;
    if (listAgent(c)) LIVE.pinAgent?.(c.coordinator, listAgent(c)); // (a page opened again after a reload: its agent before its first read)
    const v = ch(w.id), wide = (el?.clientWidth || 0) >= WIDE, list = threadsOf(c), name = nameOf(c), mine = allRows(listAgent(c)).find(s => s.id === c.coordinator && rowAgent(s) === feedOf(c).agent);
    const tab = wide ? 'chat' : ['threads', 'notes'].includes(v.pjTab) ? v.pjTab : 'chat', need = list.filter(s => stateOf(s) === 'needs').length;
    const more = `<button type="button" class="ch-pj-more" data-pjmenu="${esc(c.id)}" aria-haspopup="dialog" aria-label="Project actions">${MORE}</button>`;
    const t = (k, label, n = 0) => `<button type="button" role="tab" data-pjtab="${k}" aria-selected="${tab === k}">${label}${n ? `<small aria-label="${n} need${n === 1 ? 's' : ''} you">${n}</small>` : ''}</button>`;
    return { id: c.id, name: chanFace(c).label || name, wide, cls: ` ch-pjp${wide ? ' ch-pj-wide' : ''}${mine && hasNews(mine) ? '' : ' ch-pj-calm'}`, attr: ` data-pjshow="${tab}"`,
      ...tabsAt(wide ? '' : `<nav class="ch-pjtabs"><div role="tablist" aria-label="${esc(name)}">${t('chat', 'Chat')}${t('threads', 'Threads', need)}${t('notes', 'Instructions')}</div>${more}</nav>`),
      empty: `<div class="ch-pj-hello">${icon(c)}<b>${esc(chanFace(c).label || name)}</b><p>Say what you want done. This project starts the work, keeps track of it and reports back here.</p></div>`,
      side: `<aside class="ch-pjside" aria-label="About ${esc(name)}">${wide ? `<div class="ch-pjside-h"><b>Project</b>${more}</div>` : ''}${notePart(c, v, 'instructions')}${notePart(c, v, 'memory')}${threadList(c, v, list)}</aside>` };
  }
  // Beside or as tabs follows the room the thread has: painted again when it crosses that width.
  const SIZE = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) { const w = W[e.target.dataset.chats], was = e.target.querySelector(':scope > .ch-pjp'); if (w && was && was.classList.contains('ch-pj-wide') !== e.target.clientWidth >= WIDE) renderThreadNow(w); } }) : null;
  const SEEN = new WeakSet();
  function painted(el) { if (SIZE && el && !SEEN.has(el)) { SEEN.add(el); SIZE.observe(el); } }

  /* The parts being edited: `v.pjEdits[<project>:<part>]` = { id, part, text, base }, one each, so opening another part
   * drops nothing. `base` is the part as it was when Edit was tapped: changed on the box since (another device, an
   * agent), the editor stays open and shows that text instead of writing over it; the next Save is his answer. */
  async function saveNote(w, v, ed) {
    if (!ed || ed.busy) return;
    const long = NOTE.join({ ...NOTE.split(rec(ed.id)?.note), [ed.part]: ed.text }).length - NOTE.MAX;
    if (long > 0) { toast('!', `Too long by ${long} letters · instructions and memory share ${NOTE.MAX}`, 3200); return; }
    ed.busy = true; renderThreadNow(w);
    const r = await LIVE.chanStore.editNote(ed.id, note => { const now = NOTE.split(note); if (now[ed.part] !== ed.base) { ed.newer = ed.base = now[ed.part]; return null; } return NOTE.join({ ...now, [ed.part]: ed.text }); });
    ed.busy = false;
    if (r?.ok) delete v.pjEdits[ed.id + ':' + ed.part];
    toast(r?.ok ? '✓' : '!', r?.ok ? 'Saved · every chat in this project reads it' : r?.changed ? 'Not saved yet · it was changed elsewhere meanwhile' : 'Not saved · try again', r?.changed ? 3200 : 2000);
    if (W[w.id]) renderThreadNow(w);
  }
  // The taps; false = not one of them.
  function click(e, id, w) {
    if (!on() || !w) return false;
    const hit = s => e.target.closest(s);
    const rs = hit('[data-pjrestore]'); if (rs) { void restore(w, rs.dataset.pjrestore); return true; }
    const nw = hit('[data-pjnew]'); if (nw) { openNew(w, nw); return true; }
    const pk = hit('[data-pjpick]'); if (pk) { openPick(w, pk); return true; }
    const c = byThread(w.thread), v = ch(id); if (!c) return false;
    const tb = hit('[data-pjtab]'); if (tb) { v.pjTab = tb.dataset.pjtab; renderThreadNow(w); return true; }
    const mn = hit('[data-pjmenu]'); if (mn) { openChannelSheet(id, c.id, mn); return true; }
    const th = hit('[data-pjthread]'); if (th) { openChat(id, th.dataset.pjthread, { via: 'link' }); return true; }
    if (hit('[data-pjchat]')) { void chatIn(w, c.id); return true; }
    if (hit('[data-pjall]')) { v.pjAll = c.id; renderThreadNow(w); return true; }
    const fd = hit('[data-pjfold]'); if (fd) { const k = `${c.id}:${fd.dataset.pjfold}`; (v.pjFold ||= {})[k] = !v.pjFold[k]; renderThreadNow(w); return true; }
    const ed = hit('[data-pjedit]');
    if (ed) { const part = ed.dataset.pjedit, text = NOTE.split(c.note)[part]; (v.pjEdits ||= {})[c.id + ':' + part] ||= { id: c.id, part, text, base: text }; renderThreadNow(w); const ta = elOf(id)?.querySelector(`[data-pjtext="${part}"]`); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } return true; }
    const no = hit('[data-pjcancel]'); if (no) { delete v.pjEdits?.[c.id + ':' + no.dataset.pjcancel]; renderThreadNow(w); return true; }
    const ok = hit('[data-pjsave]'); if (ok) { void saveNote(w, v, v.pjEdits?.[c.id + ':' + ok.dataset.pjsave]); return true; }
    return false;
  }
  function typed(id, field) { const ed = ch(id).pjEdits?.[byThread(W[id]?.thread)?.id + ':' + field.dataset.pjtext]; if (ed) ed.text = field.value; }
  const isCoordinator = sid => !!byThread(sid);
  /* The project's threads in Inbox (wizard-ux issue 3349; read by core/chats-ready.js inboxPlace). started: a chat the
   * project opened itself (the Agent Service's id for a chat an agent opens), filed in it. recap: the project's own chat
   * whose newest reply only sums up the threads it opened (the box's mark), which have their own rows. */
  const started = s => on() && /^wizard_agent_/.test(s.id) && !!chanStore()?.channels?.some(c => !c.kind && !c.archived && inChannel(feedOf(c), s));
  const recap = s => s.recap === true && isCoordinator(s.id);
  // A project's main chat opened from anywhere (an Inbox row, a notification, its card) shows Chat, never the tab last
  // looked at here, so what it asks is in view (wizard-ux issue 3351). Back returns to the tab he left.
  function opened(wid, sid, back) { if (!back && isCoordinator(sid)) ch(wid).pjTab = 'chat'; }
  try { window.WizCore.projectTitle = title; window.WizCore.projectNew = sid => on() && !!made()[sid]; window.WizCore.projectAgent = sid => made()[sid]?.a || ''; window.WizCore.projectArchived = archived; window.WizCore.projectStarted = started; window.WizCore.projectRecap = recap; window.WizCore.projectOrder = inOrder; } catch (_) {}
  return { chosen, click, hello, homeBody, homeOn, inboxPins, isCoordinator, live, newPick, on, open, opened, page, painted, rec, settle, typed };
};
