/* Wizard UX core: Chats › Projects (humanitylabs-org/wizard-ux#3201 and #3317, switch wizard/projects, off by default;
 * Miguel, 28 Dec 2026: "project-first and as intuitive as Claude Projects"). A project is a channel of the box's channel
 * store: its name, its note (the owner's instructions and memory, which the Agent Service gives every chat in it) and its
 * coordinator chat. This part draws, for the phone and the desktop alike:
 *   - the Projects home, Chats' first view (chatVars.chanView 'channels'): New project, one card per project, then the
 *     chats in no project;
 *   - the New project sheet (a name and what it is about) and a new chat's Project picker;
 *   - the project page: the coordinator's own thread (core/chats-threadpaint.js) with the project's name, its message box
 *     and its instructions, memory and threads, beside the conversation where there is room, else as tabs over it.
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
window.WizCore.chatsParts.projects = function ({ actNeeds, ago, AGS, attOf, CH, ch, chanAt, chanElsewhere, chanFace, chanFeedRows, chanModelEmoji, chanOpen, channelsFor, chanSpaceOf, chanStore, CHAN_STORE_MAX, chatsBack, chatVars, clip, closeSpacePicker, elOf, esc, H, ibTagFace, ibThreadRow, inChannel, isWorking, KIT, LIVE, norm, openChannelSheet, openChat, openNewDraft, owner, renderChatList, renderThreadNow, rowAgent, save, spaceAgent, spaces, storeAgent, toast, W, winAgent }) {
  const GENERAL = '__general__', RECENT = 5, DONE_SHOWN = 8, WIDE = 900;
  const NOTE = window.WizCore.projectNote;
  const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const MORE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
  const on = () => { try { return !!window.WizCore.projectsOn(); } catch (_) { return false; } };
  // A project's record: a channel the owner made (never the box's Daily or Alerts), not archived.
  const rec = id => (on() && chanStore()?.channels?.find(c => c.id === id && !c.kind && !c.archived)) || null;
  const byThread = sid => (sid && on() && chanStore()?.channels?.find(c => c.coordinator === sid && !c.kind && !c.archived)) || null;
  const nameOf = c => { const f = chanFace(c); return f.own ? f.title : f.label || c.name; };
  const title = sid => { const c = byThread(sid); return c ? nameOf(c) : ''; };
  // The agent whose lists hold the project's chats ('' = the main list).
  const listAgent = c => (AGS()?.isOther?.(c.agent) ? c.agent : '');

  /* ---- first view ---- */
  // Chats opens on the Projects home once per page (and when the switch goes on); any view the owner picks since stays.
  let settled = false;
  function settle(w) {
    if (settled || !on()) return;
    settled = true; chatVars.chanView = 'channels';
    // A folder left open from before the switch went on has no page of its own now: the home shows instead.
    const o = w && (W[owner(w.id)] || w), open = o?.chan && !chanElsewhere(w) ? chanOpen(w) : null;
    if (open && rec(open.id)) { o.focus = o.chan.prev || null; o.chan = null; }
    // The first view shows every agent, as Inbox does (core/chats-agentrows.js actAllAgents); a chat being written keeps its own.
    else if (!open && o?.focus && !o.agent && o.thread !== '__new__') o.focus = null;
  }
  const chosen = () => { settled = true; };
  try { window.addEventListener('wos:tweak-choice', () => { if (on()) return; settled = false; for (const k of Object.keys(KIT.drafts.all())) { const m = /^(agentnew:[^/]+)\//.exec(k); if (m) KIT.drafts.move(k, m[1]); } }); } catch (_) {}
  const homeOn = w => on() && !!w && !w.thread && chatVars.chanView === 'channels' && !ch(w.id).sent && !chanOpen(w);

  /* ---- a project's chats ---- */
  function allRows(agent = '') {
    const m = new Map(), read = (LIVE.chanStore?.rows?.() || []).filter(s => (rowAgent(s) === (AGS()?.defaultId?.() || 'hermes') ? '' : rowAgent(s)) === agent); // (project pages opened before)
    for (const s of [...read, ...(LIVE.searchRows?.(agent) || []), ...((LIVE.sessionsFor ? LIVE.sessionsFor(agent) : LIVE.sessions) || [])]) if (s && typeof s.id === 'string') m.set(rowAgent(s) + '|' + s.id, s);
    return [...m.values()].filter(s => !s.hidden);
  }
  const feedOf = c => ({ id: c.id, name: c.name, agent: c.agent === 'hermes' ? AGS()?.defaultId?.() || 'hermes' : c.agent });
  const inboxIds = () => { try { return window.WizCore.inboxIds?.() || new Set(); } catch (_) { return new Set(); } };
  /* Needs you (in Inbox or waiting on an answer), Running (as the chat list counts it: a run, an active follow-up or a
   * background helper) or Done, the thread tracker's own states. */
  function stateOf(s, ids) {
    if (s.archived) return 'done';
    if (isWorking(s) || window.WizChatsListModel?.isListWorking?.(s)) return 'running';
    return ids.has(s.id) || actNeeds(s) ? 'needs' : 'done';
  }
  const newest = (a, b) => (chanAt(b) || 0) - (chanAt(a) || 0);
  // Its threads: every chat filed in it but the coordinator, newest first.
  // Its page reads the project's whole list from the box (chanFeedRows); given `rows`, only those are looked at: the home
  // draws every card at once, and a read per card would never end with more projects than the store keeps lists for.
  function threadsOf(c, rows = null) {
    const f = feedOf(c);
    return (rows || chanFeedRows(f, allRows(listAgent(c)))).filter(s => !s.hidden && s.id !== c.coordinator && inChannel(f, s)).sort(newest);
  }
  function helpers(s) { const h = s?.helperStatus, n = Number(h?.pending) || 0; return h?.phase === 'running' && n > 0 ? `${n} helper${n === 1 ? '' : 's'} running` : ''; }
  // One line on where a thread is.
  function lineOf(s, state) {
    const said = String(s.preview || '').replace(/\s+/g, ' ').trim();
    if (state === 'running') return helpers(s) || (said ? `Working · ${said}` : 'Working');
    if (state === 'needs') return attOf(s)?.ask || s.attention?.ask || (s.status === 'waiting_for_approval' ? 'Waiting for your OK' : said || 'Has something for you');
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
  function card(c, rows, ids, cur) {
    const mine = threadsOf(c, rows), many = Math.max(mine.length, (c.count || 0) - (c.coordinator ? 1 : 0)), f = feedOf(c), co = c.coordinator ? rows.find(s => s.id === c.coordinator && rowAgent(s) === f.agent) : null;
    const live = (co ? [co, ...mine] : mine).filter(s => !s.archived), n = { needs: 0, running: 0, done: 0 };
    for (const s of live) n[stateOf(s, ids)]++;
    const at = Math.max(Date.parse(c.createdAt) || 0, ...live.map(s => chanAt(s) || 0)), about = NOTE.split(c.note).instructions.split('\n')[0];
    const open = !!cur && (cur === c.coordinator || mine.some(s => s.id === cur)), label = chanFace(c).label || nameOf(c);
    const st = (n.needs ? `<span class="ch-pjc-need">${n.needs} need${n.needs === 1 ? 's' : ''} you</span>` : '') + (n.running ? `<span class="ch-pjc-run">${n.running} running</span>` : '');
    return { at, pinned: !!c.pinned, pinOrder: c.pinOrder || 0, html: `<button type="button" class="ch-pjc${open ? ' cur' : ''}" data-chchan="${esc(c.id)}" data-morph-key="pjc:${esc(c.id)}"${open ? ' aria-current="page"' : ''} aria-haspopup="dialog" aria-keyshortcuts="Shift+F10">${icon(c)}<span class="ch-pjc-b"><span class="ch-pjc-l"><b>${esc(label)}</b><time>${esc(at ? ago(at) : '')}</time></span>`
      + `<span class="ch-pjc-d">${esc(about ? clip(about, 140) : many ? `${many} chat${many === 1 ? '' : 's'}` : 'Nothing started yet')}</span>${st ? `<span class="ch-pjc-s">${st}</span>` : ''}</span></button>` };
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
    const ids = inboxIds(), rows = allRows((W[owner(w.id)] || w).agent || ''), cur = chatVars.rowCur, own = new Map();
    const list = projectsFor(w).map(c => { const a = listAgent(c); if (a && !own.has(a)) own.set(a, allRows(a)); return card(c, a ? own.get(a) : rows, ids, cur); })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.pinned ? a.pinOrder - b.pinOrder : b.at - a.at));
    const others = rows.filter(s => !s.archived && !byThread(s.id) && inChannel({ general: true }, s)).sort(newest);
    return `<section class="ch-pjh" data-part="projects-home"><button type="button" class="ch-pjnew" data-pjnew aria-haspopup="dialog">${PLUS}<span>New project</span></button>`
      + (list.length ? `<div class="ch-pjcs">${list.map(x => x.html).join('')}</div>` : '<p class="ch-pj-teach">Projects keep an ongoing effort in one place: one chat to talk to, its own instructions and memory.</p>')
      + '</section>'
      + (others.length ? `<section class="ch-sec ch-act ch-ib ch-tb-main ch-pjo open" data-sec="projOther"><button type="button" class="ch-pjo-h" data-chchan="${GENERAL}"><span>Other chats</span><small>${others.length}</small><i aria-hidden="true"></i></button><div class="ch-sec-b">${others.slice(0, RECENT).map(s => ibThreadRow(s, 0)).join('')}</div></section>` : '') + archivedSec(w);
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
    const o = W[owner(w.id)] || w; ch(o.id).pjTab = 'chat';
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
      const items = [...wrap.querySelectorAll('button:not(:disabled), input, textarea')], at = items.indexOf(document.activeElement), to = at + (e.shiftKey ? -1 : 1);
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
  /* A new chat's project: `w.newIn` = { project, agent }, one record on the draft ('' = none, a one-off; '' = the main
   * agent). Set when the draft opens (core/chats.js openChat `into`) or by the picker, read when it is sent; the window's
   * own agent never changes for it. A voice note takes the project along when it starts (core/chats-chanbox.js
   * chanSpaceOf), so leaving the draft or a repaint can't lose it. */
  const draftIn = w => (w?.thread === '__new__' && rec(chanSpaceOf(w) || '')) || null;
  /* The draft store keeps that project with the words (core/chat-kit.js drafts), so whatever opens the new chat again
   * shows them in it: every way in is core/chats.js openChat, which asks `enter`. One agent's new chats share one slot
   * ('new', 'agentnew:<agent>'), so words of another project are first put aside: the main agent's as a saved draft, as
   * New chat does; a routed one's, which has no such list, under '<slot>/<project>', back when that project's new chat
   * (or any new chat of that agent, the slot being free) opens. */
  const slotOf = agent => (agent ? 'agentnew:' + agent : 'new');
  function enter(w, into = null) {
    if (!on()) return into;
    const D = KIT.drafts, agent = into ? into.agent : winAgent(w), slot = slotOf(agent), cur = D.all()[slot];
    if (into && cur && (cur.project || '') !== into.project) D.move(slot, agent ? `${slot}/${cur.project || ''}` : `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    if (agent && !D.all()[slot]) { const back = into ? `${slot}/${into.project}` : Object.keys(D.all()).find(k => k.startsWith(slot + '/')); if (back) D.move(back, slot); }
    if (into) return into;
    const c = rec(D.get(slot).project); return c && listAgent(c) === agent ? { project: c.id, agent } : null;
  }
  // A sent new chat's record again ({ project, agent }): a first message taken back (Stop, Edit) returns to it.
  function ofThread(sid, agent = '') {
    if (!on()) return null;
    const s = spaces().find(x => spaceAgent(x) === (agent || AGS()?.defaultId?.() || 'hermes') && x.threads.includes(sid)), c = s ? rec(s.id) : null;
    return { project: c?.id || '', agent: AGS()?.isOther?.(agent) ? agent : '' };
  }
  const pickable = w => projectsFor(w).filter(c => (storeAgent(agentHere(w)) === c.agent));
  function newPick(w) {
    if (!on() || !w || w.thread !== '__new__' || !chanStore()) return '';
    const c = draftIn(w);
    return `<div class="ch-pjpick"><button type="button" data-pjpick aria-haspopup="dialog" aria-label="Project: ${esc(c ? nameOf(c) : 'None')}. Change"><span>Project</span><b>${esc(c ? nameOf(c) : 'None')}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button></div>`;
  }
  function openPick(w, tab) {
    // A recording note already goes where it was started: what the box says stays true until it is sent.
    if (H.recordingFor?.() === '__new__' || H.voiceInto?.() === '__new__') { toast('!', 'Send or cancel your voice note first, then change the project', 2600); return; }
    const cur = draftIn(w)?.id || '', opt = (id, t) => `<button type="button" class="ch-fopt${id === cur ? ' on' : ''}" data-pjset="${esc(id)}" aria-pressed="${id === cur}"><span>${esc(t)}</span>${id === cur ? '<b>✓</b>' : ''}</button>`;
    const { wrap } = sheet(tab, 'Start this chat in', `<div class="ch-space-rows">${opt('', 'None (one-off chat)')}${pickable(w).map(c => opt(c.id, nameOf(c))).join('')}${projectsFor(w).length > pickable(w).length ? '<p class="ch-pj-teach">Another agent’s project starts its chats from its own page.</p>' : ''}</div>`);
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-pjset]'); if (!b) return; closeSpacePicker(); if (w.thread !== '__new__') return; const m = ch(w.id), agent = winAgent(w);
      if (b.dataset.pjset && m.newModel?.agent && m.newModel.agent !== agent) { toast('!', 'A private agent’s chat can’t join this project · pick another model first', 3200); return; }
      w.newIn = { project: b.dataset.pjset, agent }; save(); renderThreadNow(w); });
    requestAnimationFrame(() => wrap.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }));
  }

  /* ---- the project page ---- */
  const PARTS = { instructions: { t: 'Instructions', empty: 'How this project should be worked on. Every chat in it follows this.' }, memory: { t: 'Memory', empty: 'Facts and decisions every chat in this project should remember.' } };
  function notePart(c, v, k) {
    const P = PARTS[k], ed = v.pjEdits?.[c.id + ':' + k] || null, text = NOTE.split(c.note)[k];
    return `<section class="ch-pjn" data-pjpart="${k}"><header><h3>${P.t}</h3>${ed ? '' : `<button type="button" data-pjedit="${k}" aria-label="Edit ${P.t.toLowerCase()}">Edit</button>`}</header>`
      + (ed ? `${ed.newer !== undefined ? `<p class="ch-pjn-new" role="alert"><b>Changed elsewhere meanwhile:</b> ${esc(ed.newer || 'it was cleared')}<br>Save again to replace it with yours.</p>` : ''}<textarea data-pjtext="${k}"${ed.busy ? ' readonly' : ''} rows="7" maxlength="${NOTE.MAX}" aria-label="${P.t}" placeholder="${esc(P.empty)}">${esc(ed.text)}</textarea><div class="ch-pjn-b"><button type="button" class="wz-button dismiss" data-pjcancel="${k}">Cancel</button><button type="button" class="go wz-button" data-pjsave="${k}"${ed.busy ? ' disabled' : ''}>${ed.busy ? 'Saving…' : 'Save'}</button></div>`
        : `<button type="button" class="ch-pjn-t${text ? '' : ' empty'}" data-pjedit="${k}">${esc(text || P.empty)}</button>`) + '</section>';
  }
  function threadList(c, v, list, ids) {
    const by = { needs: [], running: [], done: [] };
    for (const s of list) by[stateOf(s, ids)].push(s);
    const row = (s, k) => `<button type="button" class="ch-pjr" data-pjthread="${esc(s.id)}" data-morph-key="pjr:${esc(s.id)}" data-pjstate="${k}"><i aria-hidden="true"></i><span><b>${esc(s.title || 'New chat')}</b><small>${esc(clip(lineOf(s, k), 120))}</small></span><time>${esc(ago(chanAt(s)))}</time></button>`;
    const done = v.pjAll === c.id ? by.done : by.done.slice(0, DONE_SHOWN);
    return `<section class="ch-pjt" data-pjpart="threads"><header><h3>Threads</h3><button type="button" data-pjchat aria-label="New chat in this project">${PLUS}<span>New chat</span></button></header>`
      + (list.length ? [['needs', 'Needs you', by.needs], ['running', 'Running', by.running], ['done', 'Done', done]].filter(([k]) => by[k].length).map(([k, t, rows]) => `<div class="ch-pjg" data-pjgroup="${k}"><h4>${t}<small>${by[k].length}</small></h4>${rows.map(s => row(s, k)).join('')}</div>`).join('')
        + (done.length < by.done.length ? `<button type="button" class="ch-more" data-pjall>Show all ${by.done.length} done</button>` : '')
        : '<p class="ch-pj-teach">Work this project starts shows up here, with what needs you on top.</p>') + '</section>';
  }
  // The tabs sit in the thread's own header; the desktop hides that one (its window has a title), so there they are a row.
  const tabsAt = html => (document.documentElement.dataset.shell === 'desktop' ? { head: '', bar: html } : { head: html, bar: '' });
  /* The page around the coordinator's thread, or null when `w` shows no project: `head` / `bar` its tabs (one column), `side` its
   * panel, `empty` the first-open line, `cls` / `attr` for the thread, `name` for the header and the message box. */
  function page(w, el) {
    const c = byThread(w?.thread); if (!c) return null;
    const v = ch(w.id), wide = (el?.clientWidth || 0) >= WIDE, ids = inboxIds(), list = threadsOf(c), name = nameOf(c), mine = allRows(listAgent(c)).find(s => s.id === c.coordinator && rowAgent(s) === feedOf(c).agent);
    const tab = wide ? 'chat' : ['threads', 'notes'].includes(v.pjTab) ? v.pjTab : 'chat', need = list.filter(s => stateOf(s, ids) === 'needs').length;
    const more = `<button type="button" class="ch-pj-more" data-pjmenu="${esc(c.id)}" aria-haspopup="dialog" aria-label="Project actions">${MORE}</button>`;
    const t = (k, label, n = 0) => `<button type="button" role="tab" data-pjtab="${k}" aria-selected="${tab === k}">${label}${n ? `<small aria-label="${n} need${n === 1 ? 's' : ''} you">${n}</small>` : ''}</button>`;
    return { id: c.id, name: chanFace(c).label || name, wide, cls: ` ch-pjp${wide ? ' ch-pj-wide' : ''}${mine && stateOf(mine, ids) === 'needs' ? '' : ' ch-pj-calm'}`, attr: ` data-pjshow="${tab}"`,
      ...tabsAt(wide ? '' : `<nav class="ch-pjtabs"><div role="tablist" aria-label="${esc(name)}">${t('chat', 'Chat')}${t('threads', 'Threads', need)}${t('notes', 'Instructions')}</div>${more}</nav>`),
      empty: `<div class="ch-pj-hello">${icon(c)}<b>${esc(chanFace(c).label || name)}</b><p>Say what you want done. This project starts the work, keeps track of it and reports back here.</p></div>`,
      side: `<aside class="ch-pjside" aria-label="About ${esc(name)}">${wide ? `<div class="ch-pjside-h"><b>Project</b>${more}</div>` : ''}${notePart(c, v, 'instructions')}${notePart(c, v, 'memory')}${threadList(c, v, list, ids)}</aside>` };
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
  // A new chat that joins project `id`; Back from it is the project.
  // It goes to the project's own agent; the window keeps the one it shows.
  function chatIn(w, id) {
    const c = rec(id); if (!c) return;
    openNewDraft(w.id, '', { project: id, agent: listAgent(c) });
    if (c.coordinator) ch(w.id).trail = [c.coordinator];
    renderThreadNow(w);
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
    if (hit('[data-pjchat]')) { chatIn(w, c.id); return true; }
    if (hit('[data-pjall]')) { v.pjAll = c.id; renderThreadNow(w); return true; }
    const ed = hit('[data-pjedit]');
    if (ed) { const part = ed.dataset.pjedit, text = NOTE.split(c.note)[part]; (v.pjEdits ||= {})[c.id + ':' + part] ||= { id: c.id, part, text, base: text }; renderThreadNow(w); const ta = elOf(id)?.querySelector(`[data-pjtext="${part}"]`); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } return true; }
    const no = hit('[data-pjcancel]'); if (no) { delete v.pjEdits?.[c.id + ':' + no.dataset.pjcancel]; renderThreadNow(w); return true; }
    const ok = hit('[data-pjsave]'); if (ok) { void saveNote(w, v, v.pjEdits?.[c.id + ':' + ok.dataset.pjsave]); return true; }
    return false;
  }
  function typed(id, field) { const ed = ch(id).pjEdits?.[byThread(W[id]?.thread)?.id + ':' + field.dataset.pjtext]; if (ed) ed.text = field.value; }
  const isCoordinator = sid => !!byThread(sid);
  try { window.WizCore.projectTitle = title; window.WizCore.projectArchived = archived; window.WizCore.projectOfThread = ofThread; } catch (_) {}
  return { chosen, agentOf: listAgent, click, enter, homeBody, homeOn, isCoordinator, newPick, ofThread, on, open, page, painted, rec, settle, slotOf, spaceNew: w => draftIn(w)?.id || '', typed };
};
