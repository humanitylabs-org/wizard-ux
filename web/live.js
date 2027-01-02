/* WizardOS — live Wizard data: sessions, shared read state, real sends.
 * Read-state semantics mirror wizard-mobile src/threadSeen.ts exactly, and the
 * state is the same record Wizard itself uses (localStorage + /wizard/thread-seen),
 * so opening a chat anywhere clears it everywhere. */
(() => {
  'use strict';
  if (document.documentElement.dataset.leaving) return; // core/shell.js is switching to the other shell
  /* seen: moved to live-seen.js (wizard-ux issue 1665), called once here */
  const { assistantAt, fingerprint, handledOf, handledRev, hasNew, iso, keyOf, later, MAX, merge, normalize, readLocal, recordFor, resendSeen, saveSeen, SCOPE, SEEN_BASE, SEEN_KEY, seenKeyOf, seenRecord, WEEK, WORKING, writeLocal, bindLate: seenLate } = window.WizCore.liveParts.seen({  });
  /* ---- network ---- */
  const J = { 'Content-Type': 'application/json' };
  const THREAD_ROWS_MAX = 50000; // threadRows' ceiling: 100 pages of 500
  // messages(): the pages of a recently read chat, so a re-read starts near its end (wizard-agent-service issue 761).
  const HISTORY_PAGES = new Map(), HISTORY_TAIL_MS = 60000;
  // When Wizard last answered any read at all (wizard-ux issue 3185): a missed reachability probe counts only until then.
  let reachedAt = 0;
  // Who wants to hear that Wizard answered a thread read (its id) or a list read (''): Chats re-reads a thread showing
  // its saved copy at once (wizard-ux issue 3221). Told on the next task, after the read's own callers have run.
  const ANSWER_FNS = new Set();
  const tellAnswered = id => { if (ANSWER_FNS.size) setTimeout(() => { for (const fn of ANSWER_FNS) try { fn(id); } catch (e) {} }, 0); };
  async function req(path, init = {}) {
    if (!init.signal && (!init.method || init.method === 'GET') && /^\/wizard\/hermes\/api\/sessions\/[^/?]+(?:\/messages\?|\?view=detail)/.test(path)) {
      if (globalThis.AbortSignal?.timeout) init = { ...init, signal: AbortSignal.timeout(12000) };
    }
    const r = await fetch(path, { cache: 'no-store', credentials: 'same-origin', ...init });
    reachedAt = Date.now(); // any HTTP answer: Wizard is reachable
    if (!r.ok) { let detail; try { detail = (await r.json()).error; } catch {} const e = new Error(detail?.message || 'HTTP ' + r.status); e.status = r.status; e.code = detail?.code; throw e; }
    return r;
  }
  /* Every thread Wizard lists (same endpoint, same paging). A full walk runs at boot and
   * every few minutes; in between only the first page is re-read and merged over it,
   * so the Chats list always holds the whole history, including the archive.
   * Battery (14 Oct 2026): the list is ordered by last activity, so any thread that changes
   * rises to page 1. The between-walk poll used to re-read ~6 pages (~1 MB) every 15 s;
   * one page carries the same news. The full walk still catches edits that don't bump activity. */
  const LIST_SUPPORT = new Map(), DETAIL = new Map();
  /* The Chat view's own threads (humanitylabs-org/wizard-ux#3113, switch wizard/chat-tab, off by default). A chat
   * thread is one the box marks (a row's `chat`, from the `wizard_chat` its runs carry: wizard-agent-service#1000) or
   * one this device started (kept here at once, before the box has read a run, newest last). While the switch is on
   * they are never a list row or a count (unified / sessionsFor / searchRows leave them out, so Inbox, Sent, Archive,
   * channels, Focus and the badges never see them); the Chat view opens them (core/chats-sent.js) and draws them as a
   * chat (core/chats-threadpaint.js). Off: nothing reads or hides anything. */
  const CHAT_THREADS_KEY = 'wos.chat-threads.v1', CHAT_THREADS_MAX = 300;
  const chatIds = {
    on() { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/chat-tab'); } catch (_) { return false; } },
    kept: null, // the parsed copy (read on every list paint); another tab's change drops it (storage event below)
    read() {
      if (this.kept) return this.kept;
      let v = {}; try { v = JSON.parse(localStorage.getItem(CHAT_THREADS_KEY) || '{}'); } catch (_) {}
      return (this.kept = v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    },
    // that agent's chats ('hermes' = the main one), this device's and the box's marked ones, newest started first (a
    // chat's id carries when it was started: wizard_<ms>_…)
    list(agent = 'hermes') {
      const a = agent || 'hermes', mine = Array.isArray(this.read()[a]) ? this.read()[a].filter(id => typeof id === 'string' && id) : [];
      const ids = [...new Set(mine.concat((a === 'hermes' ? L.sessions : L.agentSessions[a] || []).filter(s => s?.chat).map(s => s.id)))];
      const at = id => Number(/^wizard_(\d{13})_/.exec(id)?.[1]) || 0;
      return ids.map((id, i) => [id, at(id), i]).sort((x, y) => y[1] - x[1] || x[2] - y[2]).map(x => x[0]);
    },
    marked(id) { return [L.sessions, ...Object.values(L.agentSessions)].some(list => list.some(s => s.id === id && s.chat)); },
    is(id) { return typeof id === 'string' && !!id && (Object.values(this.read()).some(v => Array.isArray(v) && v.includes(id)) || this.marked(id)); },
    agentFor(id) {
      const e = Object.entries(this.read()).find(([, v]) => Array.isArray(v) && v.includes(id)); if (e) return e[0];
      if (L.sessions.some(s => s.id === id && s.chat)) return 'hermes';
      return Object.entries(L.agentSessions).find(([, list]) => list.some(s => s.id === id && s.chat))?.[0] || '';
    },
    add(agent, id) {
      if (typeof id !== 'string' || !id) return;
      const v = this.read(), a = agent || 'hermes'; v[a] = [id].concat((Array.isArray(v[a]) ? v[a] : []).filter(x => x !== id)).slice(0, CHAT_THREADS_MAX);
      this.kept = v; try { localStorage.setItem(CHAT_THREADS_KEY, JSON.stringify(v)); } catch (_) {}
    },
    drop(rows) { const v = new Set(Object.values(this.read()).flat()); return rows.filter(s => !s?.chat && !v.has(s?.id)); },
  };
  try { addEventListener('storage', e => { if (e.key === CHAT_THREADS_KEY) chatIds.kept = null; }); } catch (_) {}
  const chatOut = rows => chatIds.on() ? chatIds.drop(rows) : rows;
  const SEARCH_CLIENT=globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Math.random().toString(36).slice(2);
  const LIST_DEADLINE = 30000;
  const listSignal = () => typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(LIST_DEADLINE) } : {};
  /* The first page, asked for while the rest of the shell is still loading (issue 3459): a reload's first read then finds it
   * waiting. Used once, by the first full read; a read that begins later than that asks anew. */
  let early = null, walked = 0;
  const readPage = q => req(`/wizard/hermes/api/sessions?${q}`, listSignal()).then(r => r.json());
  const firstPage = (agent = '') => `view=list&window=archive-50&overrides=${encodeURIComponent(overridesFor(agent))}&limit=100&offset=0&include_children=false${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`;
  function readEarly() { const q = firstPage(), p = readPage(q); p.catch(() => {}); early = { q, p, at: Date.now() }; }
  const takeEarly = q => { const e = early; early = null; return e && e.q === q && Date.now() - e.at < 5000 ? e.p.catch(() => readPage(q)) : null; };
  async function fetchSessions(full, agent = '', onFirst = null) {
    const read = ++titleRead;
    const out = []; let snapshot = '', meta = null, resets = 0, refused = 0, build = '';
    let overrides = overridesFor(agent);
    // A long list is several pages, one answer after the other. How long the main one was last time is known (kept with
    // the stored list), so that many are asked for together (issue 3459): pages of one snapshot, the same rows either way.
    const ahead = new Map();
    for (let offset = 0; offset < 100000; ) {
      const slim = LIST_SUPPORT.get(agent) !== false;
      const qAt = at => `${slim ? `view=list&window=archive-50&overrides=${encodeURIComponent(overrides)}&` : ''}limit=100&offset=${at}&include_children=false${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ''}${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`;
      const q = qAt(offset);
      if (full && !agent && snapshot && offset) for (let at = offset; at < Math.min(walked, offset + 1000); at += 100) { const next = qAt(at); if (!ahead.has(next)) { const p = readPage(next); p.catch(() => {}); ahead.set(next, p); } }
      let p;
      // A read that hangs must not leave Chats looking current: give up after LIST_DEADLINE and say so (offline).
      try { p = await (ahead.get(q) || (!agent && takeEarly(q)) || readPage(q)); }
      catch (e) {
        // A proxy refused the URL as too long (wizard-ux issue 2425): read again from the top with fewer overrides,
        // and only when there is nothing left to drop, use the older list like any other refusal.
        if (slim && URL_REFUSED.includes(e.status) && refused++ < 6) { if (!shrinkOverrides(agent)) LIST_SUPPORT.set(agent,false); overrides=overridesFor(agent); offset=0; snapshot=''; out.length=0; ahead.clear(); continue; }
        if (slim && offset === 0 && [400,404].includes(e.status)) { LIST_SUPPORT.set(agent,false); continue; }
        if (e.status === 409 && resets++ < 1) { offset=0; snapshot=''; out.length=0; ahead.clear(); continue; } // snapshot expired: read again from the top
        throw e;
      }
      if (slim && p.list_version === 1 && p.window !== 'archive-50') { LIST_SUPPORT.set(agent,false); snapshot=''; out.length=0; offset=0; continue; }
      if (p.list_version === 1) LIST_SUPPORT.set(agent,true);
      if (!snapshot && typeof p.snapshot === 'string') snapshot = p.snapshot;
      // The slim title index is re-read only when the list's build moved (wizard-ux issue 1693): the window
      // hashes the same selection for both shapes, so an unchanged build means an unchanged index. Checked on the
      // first page, so a head-only poll of a long list also refreshes search when something changed.
      if (!build && typeof p.build === 'string') { build = p.build; if (TITLE_INDEX.get(agent)?.build !== build && !titleFailing(agent)) setTimeout(()=>{void fetchTitleIndex(agent)},0); }
      if (p.window === 'archive-50') meta = { archiveTotal:p.archive_total, archiveReturned:p.archive_returned, cursor:p.archive_cursor };
      const rows = p.data || p.sessions || p.items || [];
      out.push(...rows.map(normalize).filter(Boolean));
      offset += rows.length;
      const more = typeof p.has_more === 'boolean' ? p.has_more : typeof p.pagination?.has_more === 'boolean' ? p.pagination.has_more : rows.length >= 100;
      if (!more) { if (!agent) walked = offset; return { sessions:out, complete:true, meta, titleRead:read }; }
      if (!rows.length) throw new Error('Incomplete session window');
      if (!full) return { sessions:out, complete:false, meta, titleRead:read };
      if (onFirst && offset === rows.length) await onFirst({ sessions:out.slice(), complete:false, meta, titleRead:read });
    }
    throw new Error('Session window limit reached');
  }
  // A compact, scope-separated title/preview index. Never persist private-agent rows.
  const TITLE_PREFIX='wos.chats.titles.v1:', TITLE_INDEX=new Map(), TITLE_LOADING=new Map();
  // A title index read the box keeps refusing (wizard-ux issue 2055: a 502 on every try) is asked again at most every
  // 5 minutes, not on every list read: each failed try held the box for about a second while a thread was opening.
  const TITLE_FAILED=new Map(), TITLE_RETRY=5*60000;
  const titleFailing=scope=>Date.now()-(TITLE_FAILED.get(scope)||-Infinity)<TITLE_RETRY;
  let titleAccount='', titleEpoch=0;
  function clearTitleIndex() {
    TITLE_INDEX.clear(); TITLE_LOADING.clear(); titleAccount=''; titleEpoch++;
    try { for(const k of Object.keys(localStorage)) if(k.startsWith(TITLE_PREFIX)) localStorage.removeItem(k); } catch {}
    window.WizCore?.chatSearch?.reset?.();
  }
  window.addEventListener('wizard-account-change',()=>{ RENAMES.clear(); clearTitleIndex(); });
  function indexRow(raw,scope) {
    if(!raw?.id || (raw.agent || 'hermes')!==(scope || 'hermes')) return null;
    return normalize({...raw,listVersion:1,agent:scope||'',agent_id:scope||'hermes',updatedAt:raw.cardTime||raw.updatedAt,activityAt:raw.cardTime||raw.activityAt,previewAt:raw.cardTime||raw.previewAt});
  }
  async function fetchTitleIndex(scope='') {
    if(TITLE_LOADING.has(scope)) return TITLE_LOADING.get(scope);
    const read = ++titleRead;
    const task=(async()=>{
      let cursor='', snapshot='', offset=0, build='', rows=[], epoch=titleEpoch, refused=0;
      let overrides=overridesFor(scope);
      for(let pages=0; pages<30; pages++) {
        const p=new URLSearchParams({view:'list',window:'archive-50',fields:'slim',limit:'500',offset:String(offset),include_children:'false',overrides});
        if(scope) p.set('agent',scope); if(cursor) p.set('cursor',cursor); else if(snapshot) p.set('snapshot',snapshot);
        let value;
        try { value=await (await req(`/wizard/hermes/api/sessions?${p}`,listSignal())).json(); }
        catch(e) {
          // Too long for the proxy (wizard-ux issue 2425): the same read from the top with fewer overrides.
          if(!URL_REFUSED.includes(e.status) || refused++>=6 || !shrinkOverrides(scope)) throw e;
          overrides=overridesFor(scope); cursor=''; snapshot=''; offset=0; build=''; rows=[]; pages=-1; continue;
        }
        if(epoch!==titleEpoch) return;
        if(value.fields!=='slim' || !value.build) return; // an older service: retain existing search
        if(!scope && value.account_scope) {
          let previous=titleAccount;
          try { previous ||= localStorage.getItem(TITLE_PREFIX+'account')||''; } catch {}
          if(previous && previous!==value.account_scope) { clearTitleIndex(); epoch=titleEpoch; }
          titleAccount=value.account_scope;
          try { localStorage.setItem(TITLE_PREFIX+'account',titleAccount); } catch {}
        }
        const key=TITLE_PREFIX+(titleAccount||SCOPE)+':'+(scope||'hermes');
        if(!build) {
          build=value.build; snapshot=value.snapshot;
          if(TITLE_INDEX.get(scope)?.build===build) return;
          // Validate the account and the current server build before using any persisted rows.
          if(!scope && titleAccount) try {
            const cached=JSON.parse(localStorage.getItem(key)||'null');
            if(cached?.build===build && Array.isArray(cached.rows) && cached.rows.length<=10000) { TITLE_INDEX.set(scope,cached); L.emit(); return; }
          } catch {}
        }
        rows.push(...(value.data||[]).map(raw=>indexRow(raw,scope)).filter(Boolean));
        if(rows.length>10000) throw new Error('Title index limit reached');
        if(value.has_more && !cursor) { offset+=value.data.length; continue; }
        if(value.archive_cursor) { cursor=value.archive_cursor; offset=0; continue; }
        rows.forEach(s=>applyTitle(s,read));
        const entry={build,rows}; TITLE_INDEX.set(scope,entry);
        if(!scope && titleAccount) try { const data=JSON.stringify(entry); if(data.length<2000000) localStorage.setItem(key,data); } catch {}
        L.emit(); return; // `store` here was never defined: the throw skipped the repaint after every index read
      }
    })().then(()=>{TITLE_FAILED.delete(scope);},e=>{if(e.status===403) clearTitleIndex(); else TITLE_FAILED.set(scope,Date.now());}).finally(()=>{ if(TITLE_LOADING.get(scope)===task) TITLE_LOADING.delete(scope); });
    TITLE_LOADING.set(scope,task); return task;
  }
  /* Saved background results (Agent Service GET /wizard/background-results, wizard-agent-service #14).
   * On for everyone (wizard-agent-service #14). Read-only discovery merged into
   * Chats; it never starts a model. A result older than the normal list window adds its original thread once.
   * While the Service reports it is still scanning, re-read briefly (bounded to one minute). */
  // Each saved result shows with its reason and Dismiss (wizard-agent-service issue 469, on for everyone).
  // The Service's reason on its own saved-result Needs you; Done/Archive on a row that says it also dismiss it.
  const SAVED_RESULT_ASK = 'A helper finished after this chat closed';
  const savedResultAsk = s => !!s && (!!s.backgroundResult || s.attention?.state === 'needs_you' && s.attention?.ask === SAVED_RESULT_ASK);
  /* Quiet replies (wizard-ux issue 1808; on for everyone since wizard-ux issue 1778): the box
   * marks a thread whose newest run answered the owner's reply that asked for nothing ("Sent to Miguel, done") and
   * that ended done or fyi (Agent Service quietReply). That answer is not new to him: no unread dot, no count, not in
   * Inbox / Ready; Sent shows it Done. An ask on the row (needs you, check), a failure or a run still going never is.
   * Main agent only: the Sent log is the owner's to the main agent, so a routed agent's row (host-profile, container,
   * restricted) never counts as quiet. Keeping a reply out of Inbox is triage, so the mark counts only with Smart inbox
   * on (wizard-ux issue 1962, switch wizard/smart-inbox, off by default): off, the answer is new like any other.
   * The box marks every run nobody typed, so a follow-up's reply that Inbox does show (core/chats-ready.js inboxHolds)
   * came back looking read (humanitylabs-org/wizard-ux#3286): there it is not quiet until he has seen that reply, or
   * while he marked the chat unread. A [SILENT] run moves lastAssistantAt, so the reply he can read is what counts. */
  function smartInboxOn() { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/smart-inbox'); } catch (_) { return false; } }
  function quietReply(s) {
    return !!s && s.quietReply === true && smartInboxOn() && (!s.agent || s.agent === 'hermes') && !s.critical
      && !['needs_you', 'check'].includes(s.attention?.state) && !['failed', 'interrupted', 'waiting_for_approval', 'unknown'].includes(s.status)
      && !globalThis.WizChatsListModel?.isListWorking?.(s) && !inboxNews(s);
  }
  function inboxNews(s) {
    const holds = globalThis.WizCore?.inboxHolds; if (!holds) return false; // a page without Chats
    const r = L.seenRecord(s), seen = Date.parse(r?.assistantActivityAt ?? '') || r?.seenAt || 0;
    return ((r?.unreadAt ?? -1) > (r?.seenAt ?? 0) || globalThis.WizChatsListModel.readableAt(s) > seen) && holds(s);
  }
  let backgroundPollTimer = null, backgroundPollUntil = 0;
  // Results this device already continued (or found stale). A discovery read that started before the tap can land
  // after it; it must never bring the Continue panel back. Ids are per result, so this only ever grows a little.
  const BACKGROUND_SETTLED = new Set();
  function scheduleBackgroundPoll() {
    if (backgroundPollTimer || document.hidden) return;
    if (!backgroundPollUntil) backgroundPollUntil = Date.now() + 60000;
    if (Date.now() > backgroundPollUntil) return;
    backgroundPollTimer = setTimeout(() => { backgroundPollTimer = null; if (!document.hidden) L.refresh(); }, 1000);
  }
  /* A confirmed result stays on its row until it is really over (wizard-ux issue 3339). The box's slim list never names
   * it, so each list read used to drop the panel until the discovery read answered, and a slow, failed or unfinished one
   * dropped it for longer. Over means: a finished discovery without it, a tap here (BACKGROUND_SETTLED), a newer
   * message, run or ask in the thread. askUnder is the row's own ask, put back when the result goes. */
  const SAVED_OVER = new Map(); // thread id -> when its result ended here: what was asked before that can't bring it back
  let backgroundAsked = 0, backgroundLanded = 0;
  const savedAsk = a => a?.state === 'needs_you' && a.ask === SAVED_RESULT_ASK;
  const savedMs = v => Date.parse(v ?? '') || 0;
  // The Service's own rule (background-results.mjs snapshot().moved): the owner wrote after the helper finished.
  const savedMoved = (s, doneAt, since = 0) => savedMs(s.lastUserAt) > (doneAt || since || Infinity);
  // Where the thread stood: its newest messages, run and own ask.
  const savedMark = s => [s.lastUserAt, s.lastAssistantAt, s.lastRunKey, (savedAsk(s.attention) ? s.askUnder : s.attention)?.ask].join('|');
  function savedShow(s, result, ask) {
    if (!savedAsk(s.attention)) s.askUnder = s.attention || null;
    s.backgroundResult = result; s.attention = ask;
  }
  function savedDrop(s) {
    SAVED_OVER.set(s.id, Date.now());
    s.backgroundResult = null;
    if (savedAsk(s.attention)) s.attention = s.askUnder || null;
    delete s.askUnder;
  }
  // A list read (asked at `started`) replaces the rows `before`: carry each confirmed result over, or end it.
  function savedKeep(sessions, before, started) {
    const had = new Map(before.filter(s => s.backgroundResult && !s.archived && !s.hidden).map(s => [s.id, s])), ids = new Set();
    for (const s of sessions) {
      ids.add(s.id);
      const was = had.get(s.id); if (s === was) continue;
      if (SAVED_OVER.get(s.id) >= started || BACKGROUND_SETTLED.has(s.backgroundResult?.id)) { savedDrop(s); continue; }
      if (!was) continue;
      const newRun = !!s.lastRunKey && typeof was.lastRunKey === 'string' && s.lastRunKey !== was.lastRunKey;
      const newAsk = ['needs_you', 'check'].includes(s.attention?.state) && !savedAsk(s.attention) && s.attention.ask !== was.askUnder?.ask;
      if (s.archived || newRun || newAsk || savedMoved(s, was.backgroundResult.at, savedMs(was.lastUserAt) || savedMs(was.activityAt))) { savedDrop(s); continue; }
      if (savedAsk(s.attention)) s.askUnder = was.askUnder || null;
      savedShow(s, s.backgroundResult || was.backgroundResult, was.attention);
    }
    // A thread older than the list's window is here only for its result.
    const left = [...had.values()].filter(s => !ids.has(s.id));
    return left.length ? sessions.concat(left) : sessions;
  }
  // rows: the list, or a function giving the one on screen when the answer lands (list reads don't wait for this one).
  async function mergeBackgroundResults(rows) {
    const listed = () => typeof rows === 'function' ? rows() : rows;
    const turn = ++backgroundAsked, asked = Date.now(), stood = new Map(listed().map(s => [s.id, savedMark(s)]));
    let p;
    try { p = await (await req('/wizard/background-results', listSignal())).json(); }
    catch (e) { return; } // an older Agent Service lacks this route; normal Chats still works
    if (turn < backgroundLanded) return; // a later question was answered first
    backgroundLanded = turn;
    const sessions = listed();
    if (p?.scanning) scheduleBackgroundPoll();
    else { if (backgroundPollTimer) clearTimeout(backgroundPollTimer); backgroundPollTimer = null; backgroundPollUntil = 0; }
    const results = new Map((Array.isArray(p?.results) ? p.results : []).filter(r => r?.id && !BACKGROUND_SETTLED.has(r.id)).map(r => [r.id, r]));
    const withFacts = b => {
      const r = results.get(b?.id); if (!r) return b;
      const at = Number(r.completed_at) * 1000;
      return { ...b, ...(typeof r.reason === 'string' && r.reason ? { reason: r.reason.slice(0, 160) } : {}), ...(at > 0 ? { at } : {}) };
    };
    // Only a finished discovery settles what it leaves out (continued or dismissed on another device); a scan still
    // going, or one that could not read everything, says nothing about it.
    const finished = Array.isArray(p?.results) && !p.scanning && p.available !== false && p.scan_complete !== false;
    for (const s of sessions) {
      const b = s.backgroundResult; if (!b) continue;
      if (WORKING.has(s.status) || BACKGROUND_SETTLED.has(b.id) || (finished && !results.has(b.id))) savedDrop(s);
      else s.backgroundResult = withFacts(b);
    }
    // Only the main agent's threads: the Service route is scoped to the main agent (agent_id hermes).
    const byId = new Map(sessions.map(row => [row.id, row]));
    for (const raw of Array.isArray(p?.sessions) ? p.sessions : []) {
      const s = normalize(raw); if (!s || !results.has(s.backgroundResult?.id) || SAVED_OVER.get(s.id) >= asked) continue;
      const current = byId.get(s.id), result = withFacts(s.backgroundResult);
      // A thread that is working again keeps its own run in charge; never replace it with a manufactured state.
      if (current) {
        if (WORKING.has(current.status) || savedMoved(current, result.at)) continue;
        if (!current.backgroundResult && stood.get(s.id) !== savedMark(current)) continue; // it moved on since this was asked: the next answer decides
        savedShow(current, result, s.attention);
        if (typeof doneApply === 'function') doneApply(current); // a Mark done just tapped (tests slice this block alone)
      }
      else { s.backgroundResult = result; sessions.push(s); byId.set(s.id, s); }
    }
  }
  const FULL_EVERY = 3 * 60 * 1000;
  /* Other agents' list reads (wizard-ux issue 1693): every 15 s poll used to walk every agent's whole list, so a
   * reload sent ~128 reads. Now each agent follows the main list's rule (a full walk every FULL_EVERY, the head page
   * in between), one read per agent at a time, none to an agent whose status is error, and an agent whose list
   * answers 404 waits FULL_EVERY before the next try. id -> { fullAt, holdUntil, holdStatus, read } */
  const AGENT_POLL = new Map();
  /* wizard-os issue 1337: Chats said "Not up to date" after any single failed read (a phone waking, a network switch).
   * A failed read is retried after RETRY_MS; the row says Not up to date only once the list is really stuck: STUCK_FAILS
   * failures in a row, or reads failing for STUCK_MS. Access errors (403) and agents known to be down are never held back. */
  const RETRY_MS = [2000, 5000, 10000], STUCK_FAILS = 3, STUCK_MS = 45e3;
  const calmStatus = st => st.error === 'offline' && !st.held && st.fails > 0 && st.fails < STUCK_FAILS && Date.now() - (st.failSince || 0) < STUCK_MS ? { ...st, error: '', retrying: true } : st;
  /* work: moved to live-work.js (wizard-ux issue 1665), called once here */
  const { AG, AGENT_OF, AGENT_SEEN, AGENT_SEEN_KEY, AGENT_WAIT, aq, ARCH_KEY, archiveAfterDays, byOldest, byPriority, cardAt, chatLayout, DAY, fetchDispositions, fetchSeen, groupSwitch, groupWork, inWorking, isDeferred, isErr, LAYOUT_KEY, needsApproval, otherAgent, prefOps, putPrefs, putSeen, readyRank, rq, sectionTime, snoozeLast, STALE_AFTER, bindLate: workLate } = window.WizCore.liveParts.work({ J, req });
  seenLate({ otherAgent, putSeen });
  /* Chats read by their id alone, whose answer named no agent and which the main list has not named (wizard-ux issue
   * 3362): a private agent's chat reopened after a restart looks exactly like a main one until that agent's list is in.
   * Nothing of such a chat is written to the device while ownerUnsure; a list that names it settles whose it is. */
  const BY_ID = new Map(); // id -> when it was read
  function ownerUnsure(id) {
    if (!BY_ID.has(id) || L.agentOf(id)) return false;
    const A = AG(); if (!A) return false;
    if (!A.ready || A.error || A.restored) return true;
    const priv = A.others().filter(a => A.isPrivate(a));
    return priv.length > 0 && !(L.at && !L.cached && priv.every(a => L.agentStatus[a.id]?.ok && L.agentStatus[a.id].at >= BY_ID.get(id)));
  }
  // In the main list only because it was read by id: not (or not yet known to be) the main agent's.
  const strayRow = id => BY_ID.has(id) && (!!L.agentOf(id) || ownerUnsure(id));
  /* ---- thread actions: Done / Close & file / Defer / Restore (controller.ts fileSession, setThreadDeferred, restoreSession) ----
   * Applied to the list at once (optimistic) and kept over refreshes until the write settles; a failed write puts
   * the thread back. Restoring an archived thread remembers when, in the key Wizard uses, so it lands in Ready. */
  const RESTORED_KEY = 'wizard.mobile.restored-threads.v1';
  const OVER = new Map(); // id -> { archived?, deferred?, restoredAt? } while a write is in flight
  /* Open, kept until the box's list agrees (humanitylabs-org/wizard-ux#2816). The box's chat list is a cached snapshot
   * that can still leave out a chat just opened for a while; a list read in that time dropped it again. MOVED holds each
   * opened chat (its row kept) until a list read carries it. At most MOVED_MS. Send to inbox hides nothing (issue 3383),
   * so a hidden move an earlier version stored is not read back. */
  const MOVED = new Map(), MOVED_MS = 10 * 60e3, MOVED_KEY = 'wos.inbox-moves.v1'; // id -> { hidden: false, at, settled, row, agent, title }
  // Kept on this device too, so a reload in that time keeps the move (an opened chat's row is made again from its title).
  function movedSave() {
    try { localStorage.setItem(MOVED_KEY, JSON.stringify(Object.fromEntries([...MOVED].map(([id, m]) => [id, { hidden: false, at: m.at, settled: m.settled || 0, agent: m.agent || '', title: m.agent || (typeof strayRow === 'function' && strayRow(id)) ? '' : m.row?.title || m.title || '' }])))); } catch (_) {}
  }
  try {
    for (const [id, m] of Object.entries(JSON.parse(localStorage.getItem(MOVED_KEY) || '{}') || {}))
      if (m && m.hidden === false && Date.now() - Number(m.at) < MOVED_MS) MOVED.set(id, { at: Number(m.at), settled: Number(m.settled) || 0, agent: String(m.agent || ''), title: String(m.title || ''), row: null });
  } catch (_) {}
  function movedApply(sessions, started) {
    if (!MOVED.size) return sessions;
    const ids = new Set(sessions.map(s => s.id)), now = Date.now(), was = MOVED.size;
    for (const [id, mv] of MOVED) {
      if (mv.agent) continue; // (a private default agent's list holds it: that list is read on its own)
      const settled = mv.settled && started > mv.settled;
      if (now - mv.at > MOVED_MS || (settled && ids.has(id))) { MOVED.delete(id); continue; }
      if (!ids.has(id)) {
        if (!mv.row && mv.title && typeof normalize === 'function') mv.row = normalize({ id, title: mv.title, updated_at: new Date(mv.at).toISOString() });
        if (mv.row) { mv.row.hidden = false; sessions = sessions.concat(mv.row); ids.add(id); }
      }
    }
    if (MOVED.size !== was) movedSave();
    return sessions;
  }
  // A title write has its own reconciliation fence: disposition actions settle on
  // time alone, but a cached list/detail can still carry the old title after PATCH.
  const RENAMES = new Map();
  let titleRead = 0;
  const titleScope = s => `${s.agent || 'hermes'}:${s.id}`;
  function applyTitle(s, read = 0, authoritative = false) {
    const o = RENAMES.get(titleScope(s)); if (!o) return s;
    if (o.settled && read > o.settled) {
      if (authoritative && read > o.confirmed) { o.title = s.title; o.confirmed = read; o.dirty = false; }
      // A differing snapshot may be stale OR another owner's newer edit. Only
      // a fresh canonical detail read can distinguish them; never pin forever.
      else if (!authoritative && s.title !== o.title && read > o.confirmed) o.dirty = true;
    }
    s.title = o.title; return s;
  }
  function confirmTitle(store, id, entry) {
    if (entry.reading || (entry.confirmed && !entry.dirty)) return;
    // Lists/indexes are cached snapshots; a new detail GET goes to canonical
    // session storage. Another owner's rename may win before ours is observed.
    entry.reading = store.sessionInfo(id).then(s => {
      if (s && RENAMES.get(titleScope(s)) === entry) {
        paintTitle(store, s, entry.title); writeSnap(store); store.emit();
      }
    }).catch(() => {}).finally(() => { entry.reading = null; });
  }
  function paintTitle(store, session, title) {
    const key = titleScope(session);
    const rows = [...store.sessions, ...Object.values(store.agentSessions).flat(), ...DETAIL.values(),
      ...[...SPACE_ROWS.values()].map(e => e.row), ...[...TITLE_INDEX.values()].flatMap(e => e.rows)];
    for (const row of rows) if (row && titleScope(row) === key) row.title = title;
    session.title = title;
  }
  const readRestored = () => { try { const v = JSON.parse(localStorage.getItem(RESTORED_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const writeRestored = v => { try { localStorage.setItem(RESTORED_KEY, JSON.stringify(v)); } catch (e) {} };
  function applyLocal(s, read = 0) {
    applyTitle(s, read);
    const rename = RENAMES.get(titleScope(s));
    if (rename?.settled && (!rename.confirmed || rename.dirty)) confirmTitle(L, s.id, rename);
    const r = readRestored()[s.id];
    if (r && !s.deferred) {
      const latest = Math.max(...[s.lastUserAt, s.lastAssistantAt, s.activityAt].map(v => Date.parse(v ?? '')).filter(isFinite));
      if (s.archived || (isFinite(latest) && latest >= Date.parse(r))) { const all = readRestored(); delete all[s.id]; writeRestored(all); }
      else if (!s.restoredAt || Date.parse(r) > Date.parse(s.restoredAt)) s.restoredAt = r;
    }
    const o = OVER.get(s.id); if (o) Object.assign(s, o.patch);
    const mv = typeof MOVED !== 'undefined' && MOVED.get(s.id); if (mv && (mv.agent ? s.agent === mv.agent : !otherAgent(s.agent || ''))) s.hidden = false; // wizard-ux#2816
    if (typeof holdApply === 'function') holdApply(s); // wizard-ux issue 2063 (tests slice applyLocal without it)
    if (typeof doneApply === 'function') doneApply(s); // wizard-ux issue 2166 (tests slice applyLocal without it)
    if (typeof runWait === 'function') runWait(s); // wizard-ux issue 3462 (tests slice applyLocal without it)
    applyPend(s);
    // A Stop James asked for shows as “Stopping…” until Wizard reports the run settled (max 2 min).
    const st = s.runId && STOPPING.get(s.runId);
    if (st) { if (!WORKING.has(s.status) || Date.now() - st > 120000) STOPPING.delete(s.runId); else s.status = 'stopping'; }
  }

  /* ---- a send puts its thread in Working at once (James, 10 Oct 2026: "move it out of the ready list immediately
   * and into working… I don't want to see the thread I just replied to in my feed and then have a UX update") ----
   * Every reply / new chat in the outbox holds its thread in Working, with a status that follows the message:
   * Sending… (leaving the phone) → Offline · will retry (Wizard unreachable) → Starting… (Wizard accepted it)
   * → Working (Wizard lists the run). The hold outlives stale list reads and releases to Wizard's own truth when
   * this run settles (its idempotency key = the outbox item id); 2 min after acceptance it releases anyway.
   * A message that truly can't be sent puts the thread back where it was (the pill keeps Retry/Edit). */
  const PEND = new Map(); // sessionId -> { key, kind, text, at, state: 'sending'|'waiting'|'sent', sentAt, runId }
  // New chats the owner archived while this device still holds their send (wizard-ux issue 1997: Archive a chat still
  // working, seconds after sending it). The box's list leaves an archived chat out, so this device would build its
  // stand-in row again, unarchived, under Working until the run ended. LIVE._archivedNew keeps the mark while the send
  // is held; addSynthetic reads it (a stand-in is only built while the send is held), and a Restore or the next mark
  // ends it.
  const ARCHIVED_NEW = new Set();
  /* ---- Archive like TG style (wizard-ux issue 2063, on for everyone) ----
   * Archive holds the chat archived on this device for 60 s whatever the box's list says (it answers with the old state
   * for ~15 s), and remembers the run that was still going. After that, when the box shows the chat un-archived: his own
   * send (or an approval wait) lets it back quietly; the reply of the run that was going keeps it archived and writes
   * archived again, so his other devices follow; new agent words from another run let it back like any other row with
   * something new (no extra line: James dropped the "Back: <agent> wrote" tag, wizard-ux issue 2982); nothing new at
   * all (a Restore on another device) lets it back quietly. Restore here ends it. */
  const HOLD_KEY = 'wos.archive-hold.v1', HOLD_MS = 60000, HOLD_DAYS = 14;
  const holdRead = k => { try { const v = JSON.parse(localStorage.getItem(k) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const holdWrite = (k, v) => { try { const keys = Object.keys(v); for (const x of keys.slice(0, Math.max(0, keys.length - 300))) delete v[x]; localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const HOLD = holdRead(HOLD_KEY), REARCHIVED = new Map();
  try { localStorage.removeItem('wos.archive-back.v1'); } catch (_) {} // the dropped tag's old store (issue 2982)
  const holdMs = v => { const t = typeof v === 'number' ? v : Date.parse(v ?? ''); return isFinite(t) ? t : 0; };
  // forNow (wizard-ux issue 2719, Archive for now): remember no run, so the result of the work still going brings it back.
  function holdStart(s, forNow = false) {
    if (!s) return;
    const k = titleScope(s);
    HOLD[k] = { at: Date.now(), run: !forNow && (WORKING.has(s.status) || inWorking(s)) ? s.runId || '*' : '' };
    holdWrite(HOLD_KEY, HOLD);
  }
  function holdEnd(k) { delete HOLD[k]; holdWrite(HOLD_KEY, HOLD); }
  function holdApply(s) {
    if (!s) return;
    const k = titleScope(s), h = HOLD[k]; if (!h) return;
    const now = Date.now(), pend = PEND.get(s.id);
    if (now - h.at > HOLD_DAYS * DAY) { holdEnd(k); return; }
    // His own send (from any device), or the run now waits for his approval: back with no tag.
    if (Math.max(holdMs(s.lastUserAt), holdMs(pend?.at)) > h.at || needsApproval(s)) { holdEnd(k); return; }
    // A row from the list this device stored (no fresh read yet, or every read refused) says nothing new about the box:
    // it stays archived, never ends the hold (wizard-ux issue 2427).
    if (now - h.at < HOLD_MS || (typeof STORED_ROWS !== 'undefined' && STORED_ROWS.has(s))) { s.archived = true; return; }
    if (s.archived) return;
    const agentAt = Math.max(holdMs(s.lastAssistantAt), s.previewRole === 'assistant' ? holdMs(s.previewAt) : 0);
    if (agentAt <= h.at) { holdEnd(k); return; } // nothing new: restored on another device
    if (h.run && (h.run === '*' || !s.runId || s.runId === h.run)) {
      // The reply of the run that was going when he archived: it stays archived, on the box too.
      s.archived = true; h.at = now; h.run = ''; holdWrite(HOLD_KEY, HOLD);
      const id = s.id; if (now - (REARCHIVED.get(k) || 0) > 10000) { REARCHIVED.set(k, now);
        setTimeout(() => { req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`, { method: 'PATCH', headers: { ...J, 'X-Wizard-Archive-Source': 'archive-hold' }, body: JSON.stringify({ archived: true }) }).catch(() => {}); }, 0); }
      return;
    }
    holdEnd(k); // the agent started something new here itself
  }
  /* Mark done finishes it (wizard-ux issue 2166, on for everyone): the owner's done event goes to the
   * Agent Service (POST /wizard/v1/thread-done), which tells the agent on the thread's next turn and takes that ask off
   * the row on every device. Until this device's list shows that, it holds the ask cleared here (DONE_HOLD, per row and
   * reply): a row still listing the marked ask on that same reply shows the next open ask, or none. Unlike the synced
   * handled mark this can be undone (doneRelease). */
  const DONE_HOLD = new Map(); // titleScope -> { asks, rev, next, prev, at }
  const sameAskText = (a, b) => { const n = v => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase(), x = n(a), y = n(b); if (!x || !y) return false; if (x === y) return true;
    const cut = v => v.endsWith('…') ? v.slice(0, -1).trimEnd() : ''; if ((!!cut(x) && y.startsWith(cut(x))) || (!!cut(y) && x.startsWith(cut(y)))) return true;
    const [lo, hi] = x.length <= y.length ? [x, y] : [y, x]; return lo.length >= 120 && hi.startsWith(lo); };
  function doneApply(s) {
    const h = s && DONE_HOLD.get(titleScope(s)); if (!h) return;
    // A newer reply (or ten minutes) ends the hold: the box has the event by then, and a new ask is the agent's own.
    if (handledRev(s) !== h.rev || Date.now() - h.at > 600000) { DONE_HOLD.delete(titleScope(s)); return; }
    // asks: the marked ask and its reworded copies (issue 3224); the box may still list a copy, as the ask or among the items.
    const held = v => h.asks.some(a => sameAskText(v, a)), items = s.attention?.items;
    if (s.attention && held(s.attention.ask)) s.attention = h.next ? { ...h.next } : null;
    else if (Array.isArray(items) && items.some(i => held(i?.ask || i?.title))) s.attention = { ...s.attention, items: items.filter(i => !held(i?.ask || i?.title)) };
  }
  const STOPPING = new Map(); // runId -> when Stop was asked (applyLocal)
  const STOP_SEND_MS = 15000, STOP_FOLLOW_MS = [800, 800, 900, 1500, 2000, 3000, 4000, 7000]; // gaps between re-reads, ~20 s in all
  // Every row of a run: the lists, rows read on their own (search, direct lookup, Spaces) and the thread Stop was tapped on.
  const runRows = (L, runId, sid = '') => [...new Set([L.sessions || [], ...Object.values(L.agentSessions || {}), [...DETAIL.values()],
    [...SPACE_ROWS.values()].map(x => x?.row), sid ? [L.session?.(sid)] : []].flat())].filter(x => x && x.runId === runId);
  // The tap: every row of this run says Stopping… now. Returns how to put them back if the Stop never arrives.
  function markStopping(L, runId, sid) {
    if (!runId || STOPPING.has(runId)) return () => {};
    STOPPING.set(runId, Date.now());
    const before = runRows(L, runId, sid).filter(s => WORKING.has(s.status) && s.status !== 'stopping').map(s => [s, s.status]);
    for (const [s] of before) s.status = 'stopping';
    if (before.length) L.emit();
    return () => { for (const [s, st] of before) if (s.status === 'stopping') s.status = st; };
  }
  // After a delivered Stop: re-read until no row of this run is still working (the run usually settles in a second or two).
  function followStop(L, runId, sid) {
    let i = 0;
    const next = () => {
      if (i >= STOP_FOLLOW_MS.length || !STOPPING.has(runId)) return;
      setTimeout(async () => {
        let read = true; try { await L.refresh(); } catch { read = false; } // a failed read proves nothing: try again
        const rows = runRows(L, runId, sid);
        if (!read || !rows.length || rows.some(s => WORKING.has(s.status))) next(); else STOPPING.delete(runId);
      }, STOP_FOLLOW_MS[i++]);
    };
    next();
  }
  const PEND_MAX = 2 * 60e3;
  const PLACEHOLDER_TITLES = new Set(['', 'New chat', 'Untitled chat', 'Chat']);
  // A send a graceful restart holds (the 202 restart_pending receipt, p.held / it.restartPending) stays this device's
  // until the restart is over, however long the wait: the box may list a new chat's held first message late or not at
  // all, and the chat must stay under Saved meanwhile (wizard-ux issue 1362). Without a known restart: PEND_MAX.
  const pendOver = (sentAt, held) => !!sentAt && Date.now() - sentAt > PEND_MAX && !(held && globalThis.WizReach?.restart?.());
  // Admission is not completion: the newest receipt can arrive with an older thread status.
  // Keep the bounded hold through active acknowledgement, so a late stale poll cannot undo it.
  const confirmed = (s, p) => {
    const st = s.orig ? s.orig.status : s.status, run = s.orig ? s.orig.runId : s.runId;
    const sameKey = !!p.key && s.lastRunKey === p.key;
    // A queued sign-in wait is an acknowledged failed start, not active work.
    // Release that send's optimistic spinner immediately, but keep a newer
    // explicit retry's hold until its own receipt arrives.
    if (s.queueReason === 'provider_access' && (sameKey || (!!p.runId && run === p.runId))) return true;
    if ((sameKey || (!!p.runId && run === p.runId)) && WORKING.has(st)) p.acknowledged = true;
    return sameKey && !WORKING.has(st) && !WORKING.has(s.lastRunStatus);
  };
  /* The send tap itself (James, 10 Oct 2026: "the thread I just exited moving to working immediately… It should just
   * automatically disappear" from Ready). An orb send reaches the outbox only after transcription and routing (seconds,
   * longer on a bad line), so the thread is held in Working from the tap: replaced by the outbox item the moment it
   * exists, released if the take turns out empty or becomes a phone command, and never longer than TAP_MAX. */
  const TAPS = new Map(); // sessionId -> { at, until }
  const CANCELLING = new Set(); // sessionIds whose pending send the owner stopped before its run existed
  let runWait = null; // set beside stopMarks: a row the list calls waiting is asked about by its run (live-streams.js waitApply, issue 3462)
  let stopMarks = null; // set by L.cancelSend's block below
  const TAP_MAX = 60e3;
  const RELEASED = new Set(); // outbox item ids whose hold is over (so a later outbox change doesn't re-hold them)
  function applyPend(s) {
    const p = PEND.get(s.id);
    if (p && (confirmed(s, p) || pendOver(p.sentAt, p.held))) { RELEASED.add(p.key); PEND.delete(s.id); unPend(s); return; }
    if (!p) { if (s.pend !== undefined) unPend(s); return; }
    if (!s.orig) s.orig = { status: s.status, runId: s.runId, assignedAt: s.assignedAt, requestAt: s.requestAt };
    // Saved while the phone has no network (issue 3140): nothing is on its way, so the thread keeps Wizard's own status
    // (no Working spinner, Stop or Steer) and its row says the message sends once the device is back online.
    if (p.state === 'offline') {
      for (const k of ['status', 'runId', 'assignedAt', 'requestAt']) { if (s.orig[k] === undefined) delete s[k]; else s[k] = s.orig[k]; }
      if (s.synthetic && WORKING.has(s.status)) s.status = ''; // a new chat this device made: nothing runs in it yet
      s.pend = 'offline'; s.pendText = p.text; delete s.restartPending; delete s.pendVoice; delete s.pendUpdate;
      return;
    }
    const at = new Date(p.at).toISOString();
    // Already working (a message into a live run) keeps Wizard's status; anything else is held in Working.
    if ((!WORKING.has(s.orig.status) || s.queueReason === 'provider_access') && !['waiting_for_approval', 'unknown'].includes(s.orig.status)) {
      s.status = p.state === 'sent' ? 'running' : 'submitting';
      s.runId = p.runId || ''; // never an older finished run (a quick second reply must not try to steer it)
      s.assignedAt = at; s.requestAt = at;
    } else if (s.status === 'stopping' && !CANCELLING.has(s.id) && !(s.runId && STOPPING.has(s.runId))) s.status = s.orig.status;
    // What the row says: Sending… → (Offline · will retry) → Starting… → (Wizard reports the run) Working.
    s.pend = p.acknowledged ? '' : p.state === 'sent' ? 'starting' : p.state;
    // Stop tapped before the run existed: Stopping… until the send is withdrawn (or its run is stopped). A run Stop
    // (STOPPING) keeps its Stopping… through outbox repaints too, not only through list reads (applyLocal).
    if ((CANCELLING.has(s.id) || (s.runId && STOPPING.has(s.runId))) && WORKING.has(s.status)) s.status = 'stopping';
    if (p.update) s.pendUpdate = p.update; else delete s.pendUpdate; // issue 3393: held while WizardOS updates, its line
    if (p.voice) s.pendVoice = true; else delete s.pendVoice; // issue 2592: waits for the box's voice, not the connection
    s.pendText = p.text; // shown in the row; s.preview stays Wizard's so read-state fingerprints are untouched
    // A new chat the box already lists under a stand-in name ("New chat" until its first turn runs, which a restart
    // can hold for minutes) shows the owner's own words from the tap, like the row this device made (issue 1432).
    if (p.kind === 'new' && p.text && PLACEHOLDER_TITLES.has(String(s.title || '').trim())) s.title = p.text.slice(0, 60);
    // Accepted but held by a graceful restart (outbox restartPending): saved on the box, not running (wizard-ux issue 1362).
    if (p.held) s.restartPending = true; else delete s.restartPending;
  }
  function unPend(s) {
    if (s.orig) { for (const [k, v] of Object.entries(s.orig)) { if (v === undefined) delete s[k]; else s[k] = v; } }
    delete s.orig; delete s.pend; delete s.pendText; delete s.restartPending; delete s.pendVoice; delete s.pendUpdate;
  }
  // Re-read the outbox: which threads are held, and in what state. Returns true when anything changed.
  let offlineSig = '';
  function syncPending(OB) {
    stopMarks?.(OB); // takes stopped before they reached the outbox (L.cancelSend) are withdrawn on arrival
    const before = [...PEND].map(([k, p]) => k + p.key + p.state + (p.voice ? 'v' : '') + (p.update ? 'u' : '')).join();
    // The phone has no network (wizard-ux issue 3140): a send still on its way is saved here, not Working (applyPend).
    const offlineNow = !!globalThis.WosPoll?.offline?.();
    const latest = new Map();
    for (const it of OB._items.values()) {
      if ((it.kind !== 'reply' && it.kind !== 'new') || !it.sessionId || it.compact || it.withdrawn) continue;
      // An orb take still asking the router whether it is a background task, or one that was (issue
      // 1588): no Working row. A take the router keeps visible drops the mark and lists as usual.
      if (it.dump === true || it.dumped) continue;
      // The send's own item takes over from the tap. An orb take's item was made when the recording started (before the
      // tap), so it counts once it is asked to deliver or was sent after the tap; otherwise the tap held the thread in
      // Working for its full minute, past an answer that needed him (wizard-ux issue 1990).
      const tap = TAPS.get(it.sessionId);
      if (tap && (it.createdAt >= tap.at || (it.sentAt || 0) >= tap.at || (it.deliveryRequested && it.state !== 'sent'))) TAPS.delete(it.sessionId);
      // Custody without delivery intent must neither own Sending nor hide an older real send.
      if (OB.quarantined?.(it.id) || ['failed', 'empty', 'held', 'unconfirmed'].includes(it.state) || (it.state === 'sent' && it.steered)) continue;
      const cur = latest.get(it.sessionId); if (!cur || it.createdAt > cur.createdAt) latest.set(it.sessionId, it);
    }
    // Deleted / taken back to edit. A message Wizard already accepted keeps its hold when its outbox item goes:
    // an open thread pane (desktop) retires the item as soon as the words land in the transcript, seconds before
    // the list reports the run, and dropping the hold then flashed the thread back into Ready with Done
    // (James, 20 Oct 2026). That hold still ends on Wizard's own truth (confirmed) or PEND_MAX.
    for (const [sid, p] of PEND) if (!latest.has(sid) && !(p.state === 'sent' && !String(p.key).startsWith('tap:'))) PEND.delete(sid);
    for (const [sid, it] of latest) {
      const known = PEND.get(sid);
      if (RELEASED.has(it.id) || (it.state === 'sent' && !known && pendOver(it.sentAt || 1, it.restartPending === true))) { if (known?.key === it.id) PEND.delete(sid); continue; } // already settled
      const text = String(it.text || it.typed || '').replace(/\s+/g, ' ').trim() || (it.audio || it.audioFile ? '🎙 Voice note' : (it.files || []).length ? '📎 Attachment' : '');
      if (it.agent && otherAgent(it.agent)) AGENT_OF.set(sid, it.agent);
      const update = OB.updateHold?.(it) || '';
      PEND.set(sid, { acknowledged: known?.key === it.id && known.acknowledged, key: it.id, kind: it.kind, text, at: it.createdAt, state: it.state === 'sent' ? 'sent' : offlineNow && !update && ['waiting', 'queued'].includes(it.state) ? 'offline' : it.state === 'waiting' ? 'waiting' : 'sending', sentAt: it.sentAt || 0, runId: it.runId || '', agent: it.agent && otherAgent(it.agent) ? it.agent : '', held: it.state === 'sent' && it.restartPending === true, voice: it.state === 'waiting' && it.waitingFor === 'voice', update });
    }
    // An orb send still being transcribed/routed: Working from the send tap (outranks an older message's state).
    for (const [sid, t] of TAPS) {
      if (Date.now() > t.until) { TAPS.delete(sid); if (PEND.get(sid)?.key === 'tap:' + t.at) PEND.delete(sid); continue; }
      PEND.set(sid, { key: 'tap:' + t.at, kind: 'reply', text: '🎙 Voice reply', at: t.at, state: 'sending', sentAt: 0, runId: '' });
    }
    for (const [sid, p] of PEND) if (String(p.key).startsWith('tap:') && !TAPS.has(sid)) PEND.delete(sid);
    // Apply to the list in hand: held threads get the overlay, released ones go back, new chats get a row.
    for (const s of L.sessions) if (PEND.has(s.id) || s.pend !== undefined) applyPend(s);
    L.sessions = L.sessions.filter(s => !(s.synthetic && !PEND.has(s.id)));
    addSynthetic(L.sessions);
    for (const [a, list] of Object.entries(L.agentSessions)) {
      for (const s of list) if (PEND.has(s.id) || s.pend !== undefined) applyPend(s);
      L.agentSessions[a] = list.filter(s => !(s.synthetic && !PEND.has(s.id)));
      addSynthetic(L.agentSessions[a], a);
    }
    // A thread whose send moved into or out of Saved-while-offline repaints whole (its header, Stop and composer follow
    // the status above), not only its pending row: the same repaint a reach change gets (core/chats.js wizreachchange).
    // So does one that starts or stops waiting for a WizardOS update (issue 3393).
    const offSig = [...PEND].filter(([, p]) => p.state === 'offline' || p.update).map(([k, p]) => k + (p.update ? 'u' : '')).join();
    if (offSig !== offlineSig) { offlineSig = offSig; if (typeof queueMicrotask === 'function' && typeof dispatchEvent === 'function') queueMicrotask(() => dispatchEvent(new Event('wizreachchange'))); }
    return before !== [...PEND].map(([k, p]) => k + p.key + p.state + (p.voice ? 'v' : '') + (p.update ? 'u' : '')).join();
  }
  /* A reply into a hidden thread lists it at once (wizard-ux issue 1990; James, 27 Nov 2026: "When I reply to a thread
   * in my inbox and it jumps back to my inbox screen, that card should immediately disappear from inbox"). A background
   * task that waits on him is an Inbox row for its record while its worker thread is hidden; his own turn there makes the
   * box show the thread again (the Agent Service's owner turn), but only the next list read says so, about 3 s later, so
   * the task's row stayed in Inbox meanwhile. Like Open on the tap frame (inboxMove), the thread he replied in is listed
   * as soon as the send is held, under Working like any reply, so its task row leaves Inbox on the same frame. Main
   * agent (and the box's private default agent) only, as the box unhides only those; a send that ends without the box
   * listing it (refused, withdrawn) hides it again, and its task row comes back. */
  const SHOWN = new Map(); // sessionId -> the hidden thread's row a held reply listed (a later list read may leave it out)
  function showReplied(list, agent) {
    const priv = (typeof L.agentInbox?.privateDefault === 'function' && L.agentInbox.privateDefault()) || '';
    if (agent && agent !== priv) return;
    for (const [sid, p] of PEND) {
      if (p.kind !== 'reply' || (p.agent || '') !== agent) continue; // a reply to another agent's thread is in its own list
      const i = list.findIndex(s => s.id === sid);
      if (i >= 0 && !list[i].hidden) continue; // listed and shown: nothing to do
      // A stale list read that leaves it out again (the box un-hides it a moment later): the row shown before goes back in.
      const s = i >= 0 ? list[i] : SHOWN.get(sid) || DETAIL.get(sid) || fromRecord(sid, agent);
      if (!s || !(s.hidden || s.sendShown) || (i < 0 && (L.ownerOf(s) || '') !== agent)) continue;
      s.hidden = false; s.sendShown = true; SHOWN.set(sid, s);
      if (i < 0) list.unshift(s);
      applyPend(s);
    }
  }
  /* Replied before the hidden thread loaded (wizard-ux issue 2017): no list row and no detail row yet, only the Inbox
   * record he tapped (thread id, title, agent, time). That record is the row the hold lists, so the task row still
   * leaves Inbox on the send frame; the detail read fills the same row in when it lands (it finds it in the list). */
  function fromRecord(sid, agent) {
    const ai = L.agentInbox; if (typeof ai?.needsState !== 'function') return null;
    const r = (ai.needsState().records || []).find(x => x.thread === sid && (x.agent === 'hermes' ? '' : x.agent) === agent);
    if (!r) return null;
    const s = normalize({ id: sid, title: r.title || 'Thread', updated_at: new Date(r.updatedAt || Date.now()).toISOString(), hidden: true, ...(agent ? { agent } : {}) });
    return s && s.id === sid ? s : null;
  }
  // A send that held a hidden thread in the list is over: it is hidden again, so its task row comes back until the box
  // lists the thread itself (a list read the box un-hid it in has a fresh row).
  function unShown(list) {
    for (const [sid, s] of SHOWN) if (!PEND.has(sid)) { SHOWN.delete(sid); if (s.sendShown) { s.hidden = true; delete s.sendShown; } }
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]; if (!s?.sendShown || PEND.has(s.id)) continue;
      s.hidden = true; delete s.sendShown;
    }
  }
  // A new chat is listed before Wizard has created it, so it lands in Working the moment it is sent.
  // Archived while its send is held (ARCHIVED_NEW): every rebuilt stand-in keeps the archive, also after the box listed
  // the chat once and then left it out for being archived.
  function addSynthetic(list, agent = '') {
    unShown(list); showReplied(list, agent);
    for (const [sid, p] of PEND) {
      // (a chat started in a project was made before its first message, which is then a reply: the same row, issue 3317; once saved, as the tap names no agent)
      if ((p.kind !== 'new' && (String(p.key).startsWith('tap:') || !globalThis.WizCore?.projectNew?.(sid))) || (p.agent || '') !== agent) continue;
      if (list.some(s => s.id === sid)) continue;
      const at = new Date(p.at).toISOString();
      const s = { id: sid, runtime: 'direct', title: (p.text || 'New chat').slice(0, 60), status: 'submitting', updatedAt: at, preview: p.text, previewRole: 'user', source: 'wizard-mobile', optimistic: true, synthetic: true, agent };
      if (ARCHIVED_NEW.has(sid)) s.archived = true;
      list.unshift(s); applyPend(s);
    }
  }
  const commandId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  /* ---- last list snapshot (James, 18 Oct 2026) ----
   * Chats opens on the list this device last saw, marked "Updating…", while the fresh read runs, instead of an empty
   * "Connecting to Wizard…" box. The main agent's threads only: a private agent's rows are never written to storage
   * (they merge in from that agent as before). Newest SNAP_N threads, long text clipped; written at most once a
   * minute and when the page is hidden. Nothing is ever sent from it: every action re-reads the live list. */
  const SNAP_KEY = `wos.chats.snapshot.v1:${SCOPE}`, SNAP_N = 150, SNAP_EVERY = 60 * 1000;
  const clipDeep = v => typeof v === 'string' ? (v.length > 600 ? v.slice(0, 600) : v) : v && typeof v === 'object' ? (Array.isArray(v) ? v.slice(0, 20).map(clipDeep) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clipDeep(x)]))) : v;
  function readSnap() {
    try {
      const v = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
      return v && v.schema === 1 && Array.isArray(v.sessions) && isFinite(v.at) ? v : null;
    } catch (e) { return null; }
  }
  // Private first (wizard-ux issue 1728): the main list is the default private agent's, so it is never kept on disk.
  const mainPrivate = () => { const A = AG(), d = A?.defaultId?.(); return !!d && !!A.isPrivate?.(A.get?.(d)); };
  /* The picture of the list a reload opens on (core/boot-picture.js, issue 3459): only the chats these two stored lists
   * keep. Drawn when the phone has a moment; at once when the page is about to go (leaving). */
  let pictureDue = 0, pictured = ''; // (pictured: what the last drawing was of; leaving with the same draws nothing, or every reload starts with it, issue 3459)
  /* The chats a picture may show: those already in the stored lists. Two agents can each have a chat of the same id, and the
   * picture is taken from the screen: an id that is also in the list of an agent not stored here (a private one) is left out. */
  function pictureIds(store) {
    const A = AG(), kept = readAgentSnap()?.lists || {}, ids = new Set([...(readSnap()?.sessions || []), ...Object.values(kept).flatMap(l => l?.rows || [])].map(s => s?.id).filter(Boolean));
    for (const [agent, rows] of Object.entries(store.agentSessions || {})) if (!kept[agent] || A?.isPrivate?.(A.get?.(agent))) for (const s of rows || []) ids.delete(s?.id);
    return ids;
  }
  function writePicture(store, leaving) {
    const P = typeof window === 'undefined' ? null : window.WizBootPicture; if (!P) return;
    const of = `${store.ticks}|${store.at}|${typeof location === 'undefined' ? '' : location.href}`;
    const draw = () => { pictureDue = 0; pictured = `${store.ticks}|${store.at}|${typeof location === 'undefined' ? '' : location.href}`; P.save(mainPrivate() ? null : pictureIds(store)); };
    if (mainPrivate()) return draw();
    if (leaving) { if (pictured !== of || P.moved?.()) draw(); return; }
    if (!pictureDue) pictureDue = (window.requestIdleCallback || (f => setTimeout(f, 2000)))(draw, { timeout: 10000 });
  }
  let bootQuiet = null; // LIVE.quietBoot
  function writeSnap(store, leaving = false) {
    if (!store.ok || store.cached) return;
    writeAgentSnap(store);
    if (mainPrivate()) { try { localStorage.removeItem(SNAP_KEY); } catch (_) {} writePicture(store, true); return; }
    try {
      const act = s => Date.parse(s.activityAt || s.updatedAt || '') || 0;
      const rows = store.sessions.filter(s => s && s.id && !s.optimistic && !s.synthetic && !s.hidden && !(s.agent && otherAgent(s.agent)) && !strayRow(s.id))
        .sort((a, b) => act(b) - act(a)).slice(0, SNAP_N).map(s => clipDeep(s.listVersion === 1 ? { ...s, request:'', renames:[], detailNeeded:true } : s));
      localStorage.setItem(SNAP_KEY, JSON.stringify({ schema: 1, at: store.at || Date.now(), sessions: rows, deferred: store.deferred || {}, ...(walked ? { walked } : {}) }));
      store.snapAt = Date.now();
      writePicture(store, leaving);
    } catch (e) { try { localStorage.removeItem(SNAP_KEY); } catch (_) {} }
  }
  /* The other agents' lists too (wizard-ux issue 3360): an app reopened while Wizard can't be reached listed the main
   * agent's chats only, so Philosopher's chats, whose saved copies were on the phone, had no row to open them from. Kept
   * beside the main list: each standard-privacy agent's newest rows and the agent records that say whose they are.
   * Never a private agent's rows, nor its record (unless it is the main agent, which every route needs). Written only
   * from an agents list this page read, so a stored record never vouches for itself. */
  const AGENT_SNAP_KEY = `wos.chats.agents-snapshot.v1:${SCOPE}`, AGENT_SNAP_N = 60;
  function readAgentSnap() {
    try {
      const v = JSON.parse(localStorage.getItem(AGENT_SNAP_KEY) || 'null');
      return v && v.schema === 1 && Array.isArray(v.agents) && v.lists && typeof v.lists === 'object' ? v : null;
    } catch (e) { return null; }
  }
  function writeAgentSnap(store) {
    const A = AG(); if (!A?.ready || A.error || A.restored || !Array.isArray(A.list)) return;
    try {
      const act = s => Date.parse(s.activityAt || s.updatedAt || '') || 0, lists = {};
      for (const a of A.others()) {
        const st = store.agentStatus?.[a.id]; if (A.isPrivate(a) || !st?.ok) continue;
        lists[a.id] = { at: st.at || 0, rows: (store.agentSessions[a.id] || []).filter(s => s && s.id && !s.optimistic && !s.synthetic && !s.hidden)
          .sort((x, y) => act(y) - act(x)).slice(0, AGENT_SNAP_N).map(s => clipDeep(s.listVersion === 1 ? { ...s, request: '', renames: [], detailNeeded: true } : s)) };
      }
      if (!Object.keys(lists).length) { localStorage.removeItem(AGENT_SNAP_KEY); return; }
      localStorage.setItem(AGENT_SNAP_KEY, JSON.stringify({ schema: 1, agents: A.list.filter(a => a.is_default || !A.isPrivate(a)), lists }));
    } catch (e) { try { localStorage.removeItem(AGENT_SNAP_KEY); } catch (_) {} }
  }
  // Rows painted from the stored list, not from a read of the box (holdApply).
  const STORED_ROWS = new WeakSet();
  /* What the owner just did to a chat (Archive, Restore, Snooze, a rename) and the box accepted, also in the stored list,
   * at once (wizard-ux issue 2427). writeSnap only runs after a list read that worked: while every read is refused
   * (a proxy 414, offline) an archived chat came back, un-archived, each time the app opened again. */
  function patchSnap(store, s, fields) {
    if (!s?.id) return;
    try {
      if (s.agent && otherAgent(s.agent)) {
        const v = readAgentSnap(), row = v?.lists[s.agent]?.rows?.find(x => x && x.id === s.id); if (!row) return;
        for (const k of fields) { if (s[k] === undefined) delete row[k]; else row[k] = clipDeep(s[k]); }
        localStorage.setItem(AGENT_SNAP_KEY, JSON.stringify(v)); return;
      }
      const v = readSnap(), row = v?.sessions.find(x => x && x.id === s.id); if (!row) return;
      for (const k of fields) { if (s[k] === undefined) delete row[k]; else row[k] = clipDeep(s[k]); }
      const key = seenKeyOf(s), d = store.deferred?.[key];
      v.deferred = v.deferred || {}; if (d) v.deferred[key] = d; else delete v.deferred[key];
      localStorage.setItem(SNAP_KEY, JSON.stringify(v));
    } catch (_) {}
  }

  /* A Space is an explicit membership list, not an archive window. Read only its
   * missing members, four at a time across all windows. Keep these rows in memory,
   * outside unified()/the disk snapshot, so All and agent Focus keep their windows.
   * Successful reads refresh on the existing full-walk cadence; failures retry no
   * more than once a minute. Repaints/polls never fan out duplicate requests. */
  // Hydrated members are archived rows: any new activity brings them back through the
  // ordinary list (loaded rows win), so they refresh rarely (~60 x 2.6 KB reads per half hour).
  const SPACE_ROWS = new Map(), SPACE_QUEUE = [], SPACE_EVERY = 30 * 60 * 1000;
  let spaceReads = 0;
  function drainSpaceReads() {
    while (!document.hidden && spaceReads < 4 && SPACE_QUEUE.length) {
      const [id, entry] = SPACE_QUEUE.shift(); spaceReads++;
      (async () => {
        const agent = L.agentOf(id);
        const read = ++titleRead;
        try {
          const p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}?view=detail${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`, listSignal())).json();
          const s = normalize(p.session || p);
          if (!s || s.id !== id || L.agentOf(id) !== agent || (agent && s.agent && s.agent !== agent)) throw new Error('Thread scope changed');
          if (otherAgent(s.agent)) {
            const A = AG(), a = A?.get(s.agent);
            // An id in preferences is not permission to discover a private agent.
            if (!a || (!agent && A.isPrivate(a))) throw new Error('Thread scope changed');
            AGENT_OF.set(id, s.agent);
          }
          if (agent) s.agent = agent;
          applyTitle(s, read);
          entry.row = s.hidden ? null : s;
          entry.failed = false;
        } catch (_) { entry.row = null; entry.failed = true; }
        finally {
          entry.at = Date.now(); entry.pending = false; spaceReads--;
          drainSpaceReads(); L.emit();
        }
      })();
    }
  }

  /* ---- store ---- */
  /* The list overrides ride in the list URL, and a proxy refuses a long URL (HTTP 414 at about 8 KB; wizard-ux
   * issue 2425: the box's snooze records never shrink, so on a well-used Wizard every list read was refused and
   * Chats stayed stale on that device). Only what can change the box's window is sent, most important first, within
   * a budget: a pending local action, a device-only restore, a routed agent's snooze (that agent's list does not apply
   * the box's records), then the main agent's own box records, which the Agent Service already applies itself. */
  const OVERRIDES_MAX = 4000, OVERRIDES_FIT = new Map(), URL_REFUSED = [414, 431];
  const RESTORE_MATTERS = 30 * 864e5; // the longest Auto-archive: an older restore can no longer keep a chat out of Archive
  function listOverrides(agent = '', max = Infinity) {
    const out = {}, rank = {}, stamp = {}, mine = otherAgent(agent) ? agent : '', now = Date.now();
    const scoped = (id, owner = L.agentOf(id) || '') => owner === mine;
    const keep = (id, r, at) => { rank[id] = Math.min(rank[id] ?? 9, r); stamp[id] = Math.max(stamp[id] || 0, Date.parse(at || '') || 0); };
    for (const [id, at] of Object.entries(readRestored())) if (scoped(id) && now-Date.parse(at)<WEEK) { out[id]={restoredAt:at}; keep(id, 1, at); }
    for (const [key,d] of Object.entries(L.deferred)) {
      const owner=key.match(/^agent\/([^/]+)\//)?.[1], id=key.replace(/^agent\/[^/]+\//,'').replace(/^[a-z]+:/,'');
      if (!scoped(id, owner && owner !== 'hermes' ? owner : (L.agentOf(id) || ''))) continue;
      if (!d.deferred && !(now-Date.parse(d.updatedAt)<RESTORE_MATTERS)) continue;
      out[id]={...(d.deferred ? {deferred:true} : {restoredAt:d.updatedAt}),...out[id]}; keep(id, mine ? 2 : 3, d.updatedAt);
    }
    for (const [id,o] of OVER) if (scoped(id)) {
      const fields={}; for (const k of ['archived','deferred','restoredAt']) if (o.patch[k] !== undefined) fields[k]=o.patch[k];
      out[id]={...out[id],...fields}; keep(id, 0, fields.restoredAt || o.patch.deferredAt);
    }
    const ids = Object.keys(out);
    if (encodeURIComponent(JSON.stringify(out)).length <= max) return out;
    ids.sort((a, b) => rank[a] - rank[b] || stamp[b] - stamp[a]); // newest first: each record's own time, also agent/<id>/ keys
    const fit = {}; let size = 6; // encoded "{}"
    for (const id of ids) {
      const add = encodeURIComponent(JSON.stringify(id) + ':' + JSON.stringify(out[id])).length + 3; // encoded ","
      if (size + add > max) continue;
      fit[id] = out[id]; size += add;
    }
    return fit;
  }
  // The overrides parameter for one list read, sized to what the proxy last accepted for that agent.
  const overridesFor = agent => JSON.stringify(listOverrides(agent, OVERRIDES_FIT.get(agent) ?? OVERRIDES_MAX));
  // After a refused URL: a smaller budget (half, then nothing); false when there is nothing left to shrink.
  function shrinkOverrides(agent) {
    const was = OVERRIDES_FIT.get(agent) ?? OVERRIDES_MAX;
    if (was <= 0) return false;
    OVERRIDES_FIT.set(agent, was > 1000 ? Math.floor(was / 2) : 0); return true;
  }
  /* channels: moved to live-channels.js (wizard-ux issue 1665), called once here */
  const { agentInbox, channelDaily, channelReads, channelStore, sentLog } = window.WizCore.liveParts.channels({});
  /* ---- end agent inbox ---- */
  const L = {
    windows: {},
    ok: false, error: '', sessions: [], seen: readLocal(), deferred: {}, at: 0, listeners: new Set(), loading: null,
    // cached: the list on screen is the stored snapshot (cachedAt = when it was read live); cleared by the first fresh read.
    cached: false, cachedAt: 0, snapAt: 0,
    agentSessions: {}, agentStatus: {}, // non-default agents: id -> sessions / { ok, error, at }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
    // ticks: how many times the list changed (Chats keys its derived channel membership on it).
    ticks: 0,
    emit() {
      if (bootQuiet) { bootQuiet.due = true; this.quiet(); return; } // (over by now: quiet() has started the one repaint)
      this.ticks++; this.paintMinute = Math.floor(Date.now() / 60e3);
      this.oneLook(() => { for (const fn of this.listeners) { try { fn(this); } catch (e) { console.error(e); } } });
    },
    /* One repaint asks for the same lists many times (the list, its badges, Home, the Sent tab): while `fn` paints,
     * LIVE.look keeps what was worked out once, core/chats-ready.js groups and ids (wizard-ux#3459: a third of the long
     * task after a reload). Anything that changes a chat emits, and that starts over. */
    look: null,
    oneLook(fn) { this.look = new Map(); try { return fn(); } finally { this.look = null; } },
    /* A reload into the list (issue 3459): app.js has just drawn the stored list, and the first read is on its way. The
     * small reads that land before it repainted that same stored list up to ten times, in the seconds the owner wants
     * to tap. They wait for the read: one repaint with everything. Over at once on a touch or a key, on a failed
     * read, or after `ms`. The look's switches, still loading, redraw the same list: they count too. quiet(true): what the caller would draw is in that repaint; quiet(fn): runs fn then, once. */
    quietBoot(ms = 8000) {
      if (!this.cached || this.error || bootQuiet) return;
      const end = () => this.quietEnd();
      bootQuiet = { due: true, later: new Set(), end, timer: setTimeout(end, ms) };
      for (const t of ['pointerdown', 'keydown']) addEventListener(t, end, true);
      addEventListener('wos:experience', bootQuiet.look = () => { if (this.quietOver()) end(); });
    },
    // While the other agents' lists have their head start, so the one repaint holds them too.
    quietHold(on) { if (bootQuiet) bootQuiet.held = on; },
    quietOver() { return !!this.error || (!this.cached && !bootQuiet?.held && window.WosExperience?.loading !== true); },
    quiet(fn) {
      if (bootQuiet && this.quietOver()) this.quietEnd();
      if (!bootQuiet) return false;
      if (fn === true) bootQuiet.due = true; else if (fn) bootQuiet.later.add(fn);
      return true;
    },
    quietEnd() {
      const q = bootQuiet; if (!q) return; bootQuiet = null; clearTimeout(q.timer);
      for (const t of ['pointerdown', 'keydown']) removeEventListener(t, q.end, true);
      removeEventListener('wos:experience', q.look);
      for (const fn of q.later) setTimeout(fn, 0);
      if (!q.due) return;
      // The same repaint as emit(), a listener at a time, so a tap never waits for all of them; what was worked out is
      // shared between them. Anything that emits meanwhile paints everything itself.
      this.ticks++; this.paintMinute = Math.floor(Date.now() / 60e3); this.quietTicks = this.ticks;
      const at = this.ticks, look = new Map(), todo = [...this.listeners];
      const next = () => {
        if (this.ticks !== at || !todo.length) return;
        this.look = look; try { todo.shift()(this); } catch (e) { console.error(e); } finally { this.look = null; }
        setTimeout(next, 0);
      };
      next();
    },
    // Archived threads are read (James, 24 Oct 2026): Archive (Done, or aged past archiveAfterDays) never shows unread.
    // An old chat still in Inbox that he marked unread himself does (humanitylabs-org/wizard-ux#3376: markedUnread).
    isNew(s) { return (!this.inArchive(s) || !!this.markedUnread?.(s)) && !this.quietReply?.(s) && hasNew(s, this.seenOf(s)); },
    // His own Mark unread, not read since: it holds whatever the chat's age, until the chat is opened or archived.
    markedUnread(s) { const r = s && !s.archived && !s.hidden ? this.seenRecord(s) : null; return !!r && (r.unreadAt ?? -1) > (r.seenAt ?? 0); },
    quietReply,
    // Same rule as groupWork's Archive section, without the per-row day maths.
    inArchive(s) {
      if (!s || s.hidden || needsApproval(s) || inWorking(s) || isDeferred(s) || isErr(s)) return false;
      if (s.archived) return true;
      const d = archiveAfterDays(), t = sectionTime(s);
      return !!d && isFinite(t) && t <= Date.now() - d * DAY;
    },
    // Visible unread: idle threads the Chats list shows unread (not working, hidden, archived or snoozed). Focus badges
    // (agents, Spaces) count only these, so a dot never points at nothing.
    // Snoozed is never unread (wizard-os issue 510): with Snooze = bottom of Ready a snoozed thread sits in Ready's tail
    // (and in the AI apps view's Snoozed), so it must not light the Ready badge while Ready shows nothing new.
    visibleUnread(rows) { const g = groupWork(rows || []), out = []; for (const [k, list] of Object.entries(g)) if (k !== 'deferred' && k !== 'working') for (const s of list) if ((k !== 'archive' || this.markedUnread?.(s)) && hasNew(s, this.seenOf(s)) && !this.quietReply?.(s) && !(snoozeLast() && isDeferred(s) && !inWorking(s))) out.push(s); return out; },
    // Server-owned, agent-qualified receipts: activity metadata only, never transcript text.
    seenOf(s) { return this.seen; },
    seenRecord(s) { return this.seen?.threads?.[seenKeyOf(s)]; },
    // The box's snooze record for a thread (thread-dispositions), also for one the list never carries (issue 1928).
    dispositionOf(s) { return (s && this.deferred?.[seenKeyOf(s)]) || null; },
    workGroups(sessions, now) {
      const rows = sessions || this.unified(); if (!this.look || now) return groupWork(rows, now);
      // Within one repaint (oneLook) the same rows come several times: grouped once, each caller its own lists.
      const seen = this.look.get('groups') || []; this.look.set('groups', seen);
      let hit = seen.find(x => x.rows.length === rows.length && x.rows.every((s, i) => s === rows[i]));
      if (!hit) seen.push(hit = { rows: rows.slice(), groups: groupWork(rows) });
      return Object.fromEntries(Object.entries(hit.groups).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v]));
    },
    readyByPriority: byPriority,
    readyRank,
    readyByOldest: byOldest,
    get archiveAfterDays() { return archiveAfterDays(); },
    get chatLayout() { return chatLayout(); },
    get groupSwitch() { return groupSwitch(); },
    set chatLayout(v) { const x = v === 'status' ? 'status' : 'day'; try { localStorage.setItem(LAYOUT_KEY, x); } catch (e) {} putPrefs({ chatLayout: x }); },
    set archiveAfterDays(d) { try { localStorage.setItem(ARCH_KEY, String(d)); } catch (e) {} putPrefs({ archiveAfterDays: d }); },
    putPrefs,
    // The phone bar's pinned slot (wizard-ux#1929): this device at once, then the box for every device.
    setPhoneSlot: id => { const v = typeof id === 'string' && /^[A-Za-z0-9._-]{0,80}$/.test(id) ? id : ''; try { localStorage.setItem('wos.phone.slot.v1', v); } catch (_) {} return putPrefs({ phoneSlot: v }); },
    workingOrder: () => { try { return window.WizChatsListModel.workingOrderOf(localStorage.getItem('wos.chats.workingOrder.v1')); } catch (_) { return 'alphabetical'; } },
    setWorkingOrder: o => {
      if (!window.WizChatsListModel.WORKING_SORTS.some(([v]) => v === o)) return false;
      try { if (localStorage.getItem('wos.chats.workingOrder.v1') === o) return true; localStorage.setItem('wos.chats.workingOrder.v1', o); } catch (_) {}
      // Paint now, reconcile the shared preference afterwards, just like Ready.
      window.dispatchEvent(new Event('wos:prefs'));
      putPrefs({ workingOrder: o }); return true;
    },
    prefOps,
    cardAt,
    groups(agent = '') {
      const now = Date.now(), needs = [], ready = [], working = [];
      for (const s of this.sessionsFor(agent)) {
        if (s.archived || s.hidden) continue;
        const def = this.deferred[seenKeyOf(s)]?.deferred;
        if (globalThis.WizChatsListModel.isListWorking(s)) { working.push(s); continue; }
        if (snoozeLast() && isDeferred(s)) continue; // snoozeOrder('last'): not Needs you until restored/replied
        if (['waiting_for_approval', 'unknown'].includes(s.status)) { needs.push(s); continue; }
        if (s.status === 'queued' && s.queueReason === 'provider_access' && !globalThis.WosErrors?.dismissed?.(s)) { needs.push(s); continue; }
        if (def) continue;
        const at = Date.parse(assistantAt(s) || s.activityAt || s.updatedAt);
        if (isFinite(at) && at < now - WEEK && !this.markedUnread?.(s)) continue;
        if (!hasNew(s, this.seenOf(s)) || this.quietReply?.(s)) continue;
        if (s.status === 'failed' || s.status === 'interrupted' || s.critical) needs.push(s); else ready.push(s);
      }
      const t = s => Date.parse(assistantAt(s) || s.activityAt || s.updatedAt) || 0;
      for (const g of [needs, ready, working]) g.sort((a, b) => t(b) - t(a));
      return { needs, ready, working };
    },
    // chat-power.js: a Continue tap settled this saved background result (#14); hide it for good on this device.
    /* Dismiss the Service's saved-result Needs you (wizard-agent-service issue 469, on for everyone): kept on
     * the box, so every device's next list read drops it. No id = every saved result of the thread (Done, Archive).
     * Main agent's threads only (the Service route is the main agent's). Resolves true once the box has it. */
    async dismissBackground(sid, id = '') {
      const s = this.session(sid);
      if (!s || otherAgent(this.ownerOf(s))) return false;
      try {
        const r = await fetch('/wizard/background-results/dismiss', { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: J, body: JSON.stringify({ session_id: sid, ...(id ? { id } : {}) }) });
        const out = await r.json().catch(() => ({}));
        if (!r.ok && r.status !== 409) return false;
        for (const x of [id, ...(Array.isArray(out.ids) ? out.ids : [])]) if (typeof x === 'string' && x) BACKGROUND_SETTLED.add(x);
        const c = this.session(sid); if (c?.backgroundResult && (!id || c.backgroundResult.id === id)) { BACKGROUND_SETTLED.add(c.backgroundResult.id); savedDrop(c); }
        this.emit(); return true;
      } catch (_) { return false; }
    },
    // Done and Archive on a thread whose Needs you the Service added (issue 469): dismiss it on the box too.
    dismissSaved(s) { if (savedResultAsk(s)) void this.dismissBackground(s.id); },
    backgroundSettled(id) { if (typeof id === 'string' && id) BACKGROUND_SETTLED.add(id); for (const s of this.sessions || []) if (s.backgroundResult?.id === id) savedDrop(s); },
    async refresh() {
      if (this.loading) return this.loading;
      // A list poll that read exactly what is already on screen emits nothing (wizard-ux issue 2331): every 15 s it
      // repainted the whole shell and woke the orb. It still emits when the list changed, when anything else repainted
      // during the read, or once a minute has passed since the last paint (relative times and day groups move on).
      // Read times (at) are left out of the comparison.
      const sig = () => { try {
        const st = Object.fromEntries(Object.entries(this.agentStatus || {}).map(([k, v]) => [k, [v?.ok, v?.error]]));
        return JSON.stringify([this.ok, this.error, this.errorAt || 0, this.cached, this.sessions, this.deferred, this.seen, this.agentSessions, st, this.windows]);
      } catch (_) { return ''; } };
      let shown = this.cached ? '' : sig(), shownTicks = this.ticks;
      const emitIfChanged = () => {
        const s = sig();
        // (held back by quietBoot: painted since, with exactly this)
        if (s && s === shown && (this.ticks === shownTicks || this.ticks === this.quietTicks) && this.paintMinute === Math.floor(Date.now() / 60e3)) return;
        this.emit(); shown = s; shownTicks = this.ticks;
      };
      this.loading = (async () => {
        try {
          const started = Date.now();
          // Coming back to a list that is already old (phone woke, slow server): repaint now so Chats says it is updating.
          // (After this tick: this.loading is set by then, so the repaint knows a read is under way, wizard-os issue 1337.)
          this.loadingAt = started; if (this.at && started - this.at > STALE_AFTER) Promise.resolve().then(() => this.emit());
          const full = !this.fullAt || Date.now() - this.fullAt > FULL_EVERY;
          const side = Promise.all([fetchDispositions(), fetchSeen().catch(() => null)]);
          const apply = (got, deferred, remote) => {
          // The main list holds the main agent's threads only, even if a server ever lists another agent's here.
          if (got.meta) this.windows.hermes = got.meta;
          let sessions = got.sessions.filter(s => !otherAgent(s.agent));
          window.WosModels?.reconcile(sessions);
          if (typeof BY_ID !== 'undefined') for (const s of sessions) BY_ID.delete(s.id); // the main list names it (tests slice apply without it)
          if (got.complete) this.fullAt = Date.now();
          else { const fresh = new Set(sessions.map(s => s.id)); sessions = sessions.concat(this.sessions.filter(s => !fresh.has(s.id) && !s.optimistic)); }
          if (typeof savedKeep === 'function') sessions = savedKeep(sessions, this.sessions, started); // wizard-ux#3339 (tests slice apply without it)
          if (typeof movedApply === 'function') sessions = movedApply(sessions, started); // wizard-ux#2816 (tests slice apply without it)
          for (const s of sessions) {
            const d = deferred[seenKeyOf(s)];
            delete s.deferred; delete s.deferredAt; delete s.restoredAt;
            if (d) { if (d.deferred) { s.deferred = true; s.deferredAt = d.updatedAt; } else s.restoredAt = d.updatedAt; }
            applyLocal(s, got.titleRead);
            if (s.backgroundResult && WORKING.has(s.status)) savedDrop(s); // its own new run is in charge
          }
          // A settled action stays applied until a list read that started after it lands.
          for (const [k, o] of OVER) if (o.settled && o.settled < started) OVER.delete(k);
          addSynthetic(sessions);
          this.sessions = sessions; this.deferred = deferred; this.listAskedAt = Math.max(this.listAskedAt || 0, started); // sessionInfo: a detail asked earlier is older
          let merged = merge(readLocal(), merge(this.seen, remote));
          if (!merged) { // first run anywhere: everything currently visible counts as read
            const ts = Date.now(); merged = { initializedAt: ts, threads: Object.fromEntries(sessions.slice(0, MAX).map(s => [keyOf(s), recordFor(s, ts)])) };
            putSeen(merged).catch(() => {});
          }
          this.seen = merged; writeLocal(merged);
          // Retry device-local reads after reconnect/reload; failed writes must not strand a private receipt.
          // Once per record version (wizard-ux issue 1428), never on every list read.
          resendSeen(this, merged, remote);
          this.ok = true; this.error = ''; this.errorAnswered = false; this.at = Date.now(); this.cached = false; this.fails = 0; this.failSince = 0; this.noteReach?.(true);
          setTimeout(preload, 0); // main-list truth, before unrelated runtimes
          setTimeout(() => this.keepChats?.run?.(), 0); // Keep chats on this device (issue 3132): nothing unless its switch and setting are on
          };
          // Only a cold list paints early; a later full walk replaces a list that is already on screen in one go.
          // A stored snapshot counts as on screen: painting page 1 over it, then the full walk, then other agents'
          // threads made a reload flicker through four different lists (James, 23 Oct 2026). From a snapshot the
          // list now changes once, straight to the fresh one.
          // A first run anywhere (no read state on device or server) waits for the whole list, which it marks read.
          const fromSnap = this.cached;
          const early = !this.ok && full ? async page => { const [d, r] = await side; if (!merge(readLocal(), merge(this.seen, r))) return; apply(page, d, r); emitIfChanged(); } : null;
          const got = await fetchSessions(full, '', early);
          const [deferred, remote] = await side;
          if (fromSnap) this.quietHold?.(true);
          apply(got, deferred, remote);
          // Paint the ordinary list and start routed reads without waiting for saved-result discovery.
          void mergeBackgroundResults(() => this.sessions).then(() => {
            writeSnap(this); emitIfChanged();
          }).catch(() => {});
          if (Date.now() - this.snapAt > SNAP_EVERY) writeSnap(this);
          // Other agents' threads merge in after the main list is on screen; one slow agent never holds Chats.
          // Replacing a snapshot, they get a short head start so main and agents land in the same repaint.
          // The box answers again but its agents list was never read (it failed at launch): read it now, not at the next app start.
          const A = typeof AG === 'function' ? AG() : null; if (A?.ready && (A.restored || A.error)) void A.load?.();
          const agents = this.refreshAgents(deferred);
          if (fromSnap) await Promise.race([agents, new Promise(r => setTimeout(r, AGENT_WAIT))]);
          this.quietHold?.(false);
          emitIfChanged(); this.quiet?.(); // (nothing new since the hold: the wait ends here all the same)
          await agents;
          if (typeof writeAgentSnap === 'function' && Date.now() - (this.agentSnapAt || 0) > SNAP_EVERY) { this.agentSnapAt = Date.now(); writeAgentSnap(this); } // (tests slice refresh without it)
          setTimeout(preload, 0); // the other agents' lists are in: their Ready threads too (issue 3360)
        } catch (e) {
          // Wizard's own refusal (a 4xx such as 409 snapshot expired) still retries like a dropped read, but Wizard did
          // answer: it never counts as out of reach (wizard-ux issue 3221: one 409 relabelled an open thread "can't reach
          // Wizard"). No answer, or a gateway 5xx (the box behind it is gone), still does.
          const answered = !!e.status && e.status < 500;
          this.error = e.status === 403 ? 'access' : 'offline'; this.errorAnswered = answered; this.errorAt = Date.now(); if (this.error === 'offline') this.noteReach?.(answered);
          // One missed read is not "Not up to date" (wizard-os issue 1337): read again soon, quietly (calmStatus).
          this.fails = (this.fails || 0) + 1; this.failSince ||= this.errorAt;
          const wait = this.error === 'offline' && RETRY_MS[this.fails - 1];
          if (wait) setTimeout(() => { if (!document.hidden && this.error) this.refresh(); }, wait);
        }
        finally { this.loading = null; emitIfChanged(); }
      })();
      return this.loading;
    },
    /* Each non-default agent's threads, from that agent (agent=<id>). One agent failing never hides another. */
    async refreshAgents(deferred = this.deferred, only = '') {
      const A = AG(); if (!A) return;
      if (!A.ready) await A.load().catch(() => {});
      const others = A.others(), known = others.map(a => a.id), now = Date.now();
      for (const k of Object.keys(this.agentSessions)) if (!known.includes(k)) { delete this.agentSessions[k]; delete this.agentStatus[k]; }
      for (const k of [...AGENT_POLL.keys()]) if (!known.includes(k)) AGENT_POLL.delete(k);
      // A removed agent's threads stop opening under it (wizard-agent-service issue 649): only a read agents list,
      // hidden agents included, decides; a failed read keeps every mapping.
      if (!A.error && Array.isArray(A.list) && A.list.length) { const all = new Set([...A.list.map(a => a.id), ...known]); for (const [sid, a] of AGENT_OF) if (!all.has(a)) AGENT_OF.delete(sid); }
      const due = others.filter(a => {
        if (only && a.id !== only) return false;
        const p = AGENT_POLL.get(a.id);
        if (a.status === 'error') { // its list 404s: show it as not reachable, never poll it
          const prev = this.agentStatus[a.id]; this.agentSessions[a.id] = this.agentSessions[a.id] || [];
          this.agentStatus[a.id] = prev?.ok ? { ok: true, error: 'offline', at: prev.at, ...(prev.cached ? { cached: true } : {}) } : { ok: false, error: 'offline', at: prev?.at || now };
          return false;
        }
        return only || !p?.holdUntil || now >= p.holdUntil || p.holdStatus !== (a.status || '');
      });
      await Promise.all(due.map(a => {
        const id = a.id, p = AGENT_POLL.get(id) || {}; AGENT_POLL.set(id, p);
        // One list read per agent at a time: a poll joins the read in flight; a read for this agent alone
        // (a send just landed) waits for it, then reads again so it sees the new state.
        if (p.read && !only) return p.read;
        const before = p.read;
        const mine = (async () => {
          if (before) await before.catch(() => {});
          const full = !p.fullAt || Date.now() - p.fullAt > FULL_EVERY;
          try {
            const got = await fetchSessions(full, id);
            p.holdUntil = 0;
            if (got.meta) this.windows[id] = got.meta;
            let list = got.sessions.filter(s => !s.agent || s.agent === id).map(s => { s.agent = id; AGENT_OF.set(s.id, id); return s; });
            if (got.complete) {
              p.fullAt = Date.now();
              // A thread this agent's whole list no longer holds and the main list does is the main agent's: an
              // earlier wrong list (issue 649) must not keep opening it here.
              const mine = new Set(list.map(s => s.id)), main = new Set((this.sessions || []).map(s => s.id));
              for (const [sid, a] of AGENT_OF) if (a === id && !mine.has(sid) && main.has(sid)) AGENT_OF.delete(sid);
            }
            else { const fresh = new Set(list.map(s => s.id)); list = list.concat((this.agentSessions[id] || []).filter(s => !fresh.has(s.id) && !s.optimistic)); }
            for (const s of list) {
              const d = deferred[seenKeyOf(s)];
              delete s.deferred; delete s.deferredAt; delete s.restoredAt;
              if (d) { if (d.deferred) { s.deferred = true; s.deferredAt = d.updatedAt; } else s.restoredAt = d.updatedAt; }
              applyLocal(s, got.titleRead);
            }
            addSynthetic(list, id);
            window.WosModels?.reconcile(list);
            this.agentSessions[id] = list; this.agentStatus[id] = { ok: true, error: '', at: Date.now() };
            // Read by its id before this list was: it is this agent's, not the main list's (issue 3362).
            if (typeof BY_ID !== 'undefined' && list.some(s => BY_ID.has(s.id))) { const own = new Set(list.map(s => s.id)); this.sessions = this.sessions.filter(s => !(BY_ID.has(s.id) && own.has(s.id))); }
          } catch (e) {
            // Same contract as the main list: a failed refresh keeps the threads already shown and marks them
            // Not up to date (with the real last-read time); only an agent never read yet shows the connection card.
            const prev = this.agentStatus[id], error = e.status === 403 ? 'access' : 'offline', failAt = Date.now();
            this.agentSessions[id] = this.agentSessions[id] || [];
            // Failures in a row, so one missed read stays quiet while it is read again soon (wizard-os issue 1337).
            const fails = prev?.error ? (prev.fails || 0) + 1 : 1, failSince = (prev?.error && prev.failSince) || failAt;
            // A list that answers 404 is held back for FULL_EVERY (below), not retried: it is not quiet (held).
            const held = e.status === 404;
            this.agentStatus[id] = prev?.ok && error !== 'access' ? { ok: true, error, at: prev.at, ...(prev.cached ? { cached: true } : {}), fails, failSince, held } : { ok: false, error, at: failAt, fails, failSince, held };
            const wait = error === 'offline' && !held && RETRY_MS[fails - 1];
            // The retry runs outside L.refresh, so it repaints itself: its third failure is what shows Not up to date.
            if (wait) globalThis.setTimeout?.(() => { if (!document.hidden && this.agentStatus[id]?.error) Promise.resolve(this.refreshAgents(this.deferred, id)).catch(() => {}).then(() => this.emit()); }, wait);
            // No list there (404): back off instead of re-asking on every poll; the retry tries the list shape again.
            if (e.status === 404) { p.holdUntil = Date.now() + FULL_EVERY; p.holdStatus = a.status || ''; LIST_SUPPORT.delete(id); }
          } finally { if (p.read === mine) p.read = null; }
        })();
        return (p.read = mine);
      }));
      this.agentsRead?.();
      let migrated = false, state = merge(readLocal(),this.seen) || {initializedAt:Date.now(),threads:{}};
      for (const s of Object.values(this.agentSessions).flat()) {
        const old = AGENT_SEEN.threads[keyOf(s)];
        if (old) { state.threads[seenKeyOf(s)] = {...later(state.threads[seenKeyOf(s)],old),previewFingerprint:'private'}; delete AGENT_SEEN.threads[keyOf(s)]; migrated=true; }
      }
      if (migrated) {
        this.seen=state;writeLocal(state);
        try { localStorage.setItem(AGENT_SEEN_KEY,JSON.stringify(AGENT_SEEN)); } catch {}
        putSeen(state).then(r=>{this.seen=merge(this.seen,r);writeLocal(this.seen);this.emit();}).catch(()=>{});
      }
    },
    // The threads of one agent; '' (or the default agent) = the unified list the owner's main Chats shows.
    // (the Chat view's threads, humanitylabs-org/wizard-ux#3113: never in either list while its switch is on)
    sessionsFor(agent = '') { return otherAgent(agent) ? chatOut(this.agentSessions[agent] || []) : this.unified(); },
    // Every agent's threads, main first; an id listed by two agents counts once. Order is the caller's (groupWork sorts).
    unified() {
      const extra = Object.entries(this.agentSessions).filter(([a, list]) => otherAgent(a) && list.length);
      if (!extra.length) return chatOut(this.sessions);
      const seen = new Set(this.sessions.map(s => s.id)), out = this.sessions.slice();
      for (const [, list] of extra) for (const s of list) if (!seen.has(s.id)) { seen.add(s.id); out.push(s); }
      return chatOut(out);
    },
    chatIds,
    // peek: badges/strip read loaded + already-hydrated rows only; never start reads.
    // agent: the Space's owner. A routed agent's Space member beyond its list window has no
    // AGENT_OF yet; the owner-made Space scopes its read (the proxy still enforces that agent).
    spaceSessions(ids, { peek = false, agent = '' } = {}) {
      const loaded = new Map(this.unified().map(s => [s.id, s])), rows = [];
      const scope = otherAgent(agent) && AG()?.get(agent) ? agent : '';
      let pending = false, failed = false;
      for (const id of new Set(ids)) {
        if (typeof id !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(id)) continue;
        if (loaded.has(id)) { const s = loaded.get(id); if (!s.hidden) rows.push(s); continue; }
        if (scope && !AGENT_OF.has(id)) AGENT_OF.set(id, scope);
        let entry = SPACE_ROWS.get(id);
        if (!peek && !document.hidden && (!entry || (!entry.pending && Date.now() - entry.at >= (entry.failed ? STALE_AFTER : SPACE_EVERY)))) {
          if (!entry) { entry = { row: null, at: 0 }; SPACE_ROWS.set(id, entry); }
          entry.pending = true; SPACE_QUEUE.push([id, entry]);
        }
        pending ||= !!entry?.pending; failed ||= !!entry?.failed;
        const s = entry?.row;
        // Removed agents and scope changes cannot resurrect a cached row.
        if (!s || s.hidden || (otherAgent(s.agent) && (!AG()?.get(s.agent) || this.agentOf(id) !== s.agent))) continue;
        const d = this.deferred[seenKeyOf(s)];
        delete s.deferred; delete s.deferredAt; delete s.restoredAt;
        if (d) { if (d.deferred) { s.deferred = true; s.deferredAt = d.updatedAt; } else s.restoredAt = d.updatedAt; }
        applyLocal(s); rows.push(s);
      }
      if (!peek) drainSpaceReads();
      return { rows, pending, failed };
    },
    // A private agent's thread (by id): its rows carry the lock and its words never enter another agent's context.
    // A main-list thread is private when the default agent is (private first, wizard-ux issue 1728: its rows are that agent's).
    isPrivate(id) { const A = AG(); if (!A || !id || id === '__new__') return false; const a = this.agentOf(id) || A.defaultId?.() || ''; return !!a && !!A.isPrivate?.(A.get?.(a)); },
    // What Chats' sync row shows (calmStatus): a read that failed but is being retried says nothing yet, and on a box that
    // answers the change number, at is when the box last said the list had not changed (wizard-os issue 1337).
    statusFor(agent = '') {
      if (otherAgent(agent)) {
        const st = this.agentStatus[agent]; if (!st) return { ok: false, error: '' };
        // Still the stored list (issue 3360): it is as out of reach as the main list, whose read comes first.
        return st.cached && !st.error ? { ...calmStatus({ error: this.error, fails: this.fails, failSince: this.failSince }), ok: true, cached: true, cachedAt: st.at, loading: !!this.loading, at: 0 } : calmStatus(st);
      }
      return { ...calmStatus({ error: this.error, fails: this.fails, failSince: this.failSince }), ok: this.ok, cached: this.cached, cachedAt: this.cachedAt, loading: !!this.loading, at: this.freshAt() };
    },
    // The list's last-known-current time. The change number (core/poll-clock.js) means a quiet box is read only every
    // ~2 minutes, so the last read alone made every idle list look a minute stale. Its answer counts once the last read
    // that worked started after the last change it announced.
    freshAt() {
      const at = this.at || 0, C = globalThis.WosPoll?.changes;
      if (!at || this.error || !C?.live() || typeof C.at !== 'function' || (this.listAskedAt || 0) < (this.listChangedAt || 0)) return at;
      return Math.max(at, C.at() || 0);
    },
    // The non-default agent a thread is pinned to, or '' for the main agent.
    agentOf(id) { if (!id || id === '__new__') return ''; const a = AGENT_OF.get(id) || globalThis.WizCore?.projectAgent?.(id); return a && otherAgent(a) ? a : ''; }, // (projectAgent: a chat made in a project, listed only once written in, also after a reload; issue 3317)
    pinAgent(id, agent) { if (id && agent && otherAgent(agent)) AGENT_OF.set(id, agent); },
    // ids, or the row objects themselves: a caller holding the row a window shows (a routed thread that shares its
    // id with a main one) marks that row, never the id-first main match.
    markSeen(ids) {
      const all = (Array.isArray(ids) ? ids : [ids]).map(id => id && typeof id === 'object' ? id : this.session(id)).filter(Boolean);
      const ts = Date.now();
      const list = all;
      if (!list.length) return;
      const records = list.map(s => [seenKeyOf(s), s]);
      let state = merge(readLocal(), this.seen) || { initializedAt: ts, threads: {} };
      const threads = { ...state.threads };
      for (const [k, s] of records) threads[k] = seenRecord(threads[k], s, ts);
      state = { ...state, threads };
      this.seen = state; writeLocal(state); this.emit();
      saveSeen(this); // read here at once; the box gets it in at most one save per few seconds (wizard-os issue 1806)
    },
    /* Mark done (wizard-ux issue 1317): read as of now (the green markers) and handled through the reply it shows (the
     * amber Needs you), in the same synced seen record. Rows as for markSeen. Resolves true once the box has it. */
    markHandled(ids) {
      const list = (Array.isArray(ids) ? ids : [ids]).map(id => id && typeof id === 'object' ? id : this.session(id)).filter(Boolean);
      if (!list.length) return Promise.resolve(false);
      const ts = Date.now();
      let state = merge(readLocal(), this.seen) || { initializedAt: ts, threads: {} };
      const threads = { ...state.threads };
      for (const s of list) {
        const k = seenKeyOf(s), rec = seenRecord(threads[k], s, ts), rev = handledRev(s), was = Date.parse(rec.handledThrough ?? '');
        threads[k] = isFinite(Date.parse(rev)) && !(was > Date.parse(rev)) ? { ...rec, handledThrough: rev } : rec;
      }
      state = { ...state, threads };
      this.seen = state; writeLocal(state); this.emit();
      // Done also clears a saved-result Needs you the Service added (issue 469), on the box for every device.
      // and the background task's record behind the ask (humanitylabs-org/wizard-ux#3383).
      for (const s of list) { this.dismissSaved?.(s); globalThis.WizCore?.backgroundLists?.settle?.(s); }
      return putSeen(state).then(r => { this.seen = merge(this.seen, r); writeLocal(this.seen); this.emit(); return true; }).catch(() => false);
    },
    handled(s) { return !!s && handledOf(s, this.seen); },
    /* Mark done finishes it (issue 2166): hold the row's ask cleared here (next: the ask that still waits, or null) and
     * post the owner's done event, with one more for each copy of the ask (also: issue 3224).
     * Resolves { ok, missing } (missing: an older Agent Service without the route). */
    async markDoneEvent(s, ev, next = null, also = []) {
      if (!s || !ev?.ask) return { ok: false, missing: false };
      DONE_HOLD.set(titleScope(s), { asks: [ev, ...also].map(e => e.ask), rev: handledRev(s), next, prev: s.attention ? { ...s.attention } : null, at: Date.now() });
      doneApply(s); this.emit();
      const owner = this.ownerOf?.(s) || '';
      try {
        const rs = await Promise.all([ev, ...also].map(e => fetch('/wizard/v1/thread-done', { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: J, body: JSON.stringify({ ...e, thread: s.id, ...(owner ? { agent: owner } : {}) }) })));
        return { ok: rs.every(r => r.ok), missing: rs.some(r => r.status === 404 || r.status === 405) };
      } catch (_) { return { ok: false, missing: false }; }
    },
    // Undo of that Mark done: the held ask comes back here at once, and the box withdraws each of its events (ids).
    async doneRelease(s, ids) {
      if (!s) return false;
      const h = DONE_HOLD.get(titleScope(s)); DONE_HOLD.delete(titleScope(s));
      if (h?.prev) s.attention = { ...h.prev };
      this.emit();
      const list = [].concat(ids || []); if (!list.length) return true;
      const owner = this.ownerOf?.(s) || '';
      try { return (await Promise.all(list.map(undo => fetch('/wizard/v1/thread-done', { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: J, body: JSON.stringify({ thread: s.id, undo, ...(owner ? { agent: owner } : {}) }) })))).every(r => r.ok); }
      catch (_) { return false; }
    },
    async markUnread(ids) {
      const list = (Array.isArray(ids) ? ids : [ids]).map(id => this.session(id)).filter(Boolean);
      if (!list.length) return false;
      const before = merge(readLocal(), this.seen) || { initializedAt: Date.now(), threads: {} };
      const unreadAt = Math.max(Date.now(), ...list.map(s => (before.threads[seenKeyOf(s)]?.seenAt ?? 0) + 1));
      const threads = { ...before.threads };
      for (const s of list) {
        const key = seenKeyOf(s), prior = threads[key];
        threads[key] = { ...recordFor(s, prior?.seenAt ?? 0), ...(prior?.assistantActivityAt ? { assistantActivityAt: prior.assistantActivityAt } : {}), ...(prior?.handledThrough ? { handledThrough: prior.handledThrough } : {}), unreadAt };
      }
      const pending = { ...before, threads };
      this.seen = pending; writeLocal(pending); this.emit();
      try {
        const remote = await putSeen(pending);
        if (!list.every(s => (remote?.threads?.[seenKeyOf(s)]?.unreadAt ?? -1) >= unreadAt)) throw new Error('Unread marker was not saved');
        this.seen = merge(this.seen, remote); writeLocal(this.seen); this.emit();
        // A second device may have read the thread while this write was in
        // flight. Its newer seenAt wins; do not claim the row was marked.
        return list.every(s => {
          const record = this.seen?.threads?.[seenKeyOf(s)];
          return (record?.unreadAt ?? -1) > (record?.seenAt ?? 0);
        });
      } catch (e) {
        const current = this.seen || pending, rolledBack = { ...current, threads: { ...current.threads } };
        for (const s of list) {
          const key = seenKeyOf(s);
          if (rolledBack.threads[key]?.unreadAt !== unreadAt) continue;
          if (before.threads[key]) rolledBack.threads[key] = before.threads[key]; else delete rolledBack.threads[key];
        }
        this.seen = rolledBack; writeLocal(rolledBack); this.emit();
        return false;
      }
    },
    session(id) {
      const s = this.sessions.find(x => x.id === id); if (s) return s;
      for (const list of Object.values(this.agentSessions)) { const a = list.find(x => x.id === id); if (a) return a; }
      return DETAIL.get(id) || SPACE_ROWS.get(id)?.row || this.chanStore?.find(id) || null;
    },
    /* The row a Chats window actually shows. An agent window reads its own list, so a routed agent and main can
     * share one thread id without either window resolving the other owner's row. Main windows keep session(). */
    sessionFor(id, agent = '') {
      if (!otherAgent(agent)) return this.session(id);
      const a = (this.agentSessions[agent] || []).find(x => x.id === id); if (a) return a;
      const d = DETAIL.get(id); if (d && d.agent === agent) return d;
      const c = this.chanStore?.find(id, agent); if (c) return c;
      const f = this.session(id); return f && this.ownerOf(f) === agent ? f : null;
    },
    // The owning agent of one row object ('' for main), from the row itself rather than the id-only pin map.
    ownerOf(s) {
      if (!s) return '';
      if (otherAgent(s.agent)) return s.agent;
      for (const [a, list] of Object.entries(this.agentSessions)) if (otherAgent(a) && list.includes(s)) return a;
      return '';
    },
    chatUrl(id) { return id ? `/wizard/?session=${encodeURIComponent(id)}` : '/wizard/?view=work'; },
    /* A real Archimedes request: same admission path the Wizard app uses.
     * `instructions` rides as Hermes's per-run ephemeral system prompt: the agent
     * sees which view James was looking at, the thread itself stays clean. */
    async send(input, opts = {}) {
      const M = window.WosModels;
      if (!M) throw new Error('Model selector unavailable · reload Wizard');
      const agent = opts.agent && otherAgent(opts.agent) ? opts.agent : '';
      const route = await M.resolveRoute(M.snapshot('', opts.model ? { model: opts.model, provider: opts.provider, ...(opts.pickedFor ? { agent: opts.pickedFor } : {}) } : null, agent));
      const id = `wizard_${Date.now()}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      if (agent) AGENT_OF.set(id, agent);
      await req('/wizard/hermes/api/sessions' + aq(id), { method: 'POST', headers: J, body: JSON.stringify({ source: 'wizard-mobile', id, ...(agent ? { agent } : {}) }) });
      const body = { session_id: id, input, ...route, require_model_lock: true };
      if (opts.instructions) body.instructions = String(opts.instructions).slice(0, 2000);
      if (opts.fileIds?.length) body.wizard_file_ids = [...new Set(opts.fileIds)];
      const r = await req('/wizard/hermes/v1/runs' + aq(id), { method: 'POST', headers: { ...J, 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) });
      const run = await r.json().catch(() => ({}));
      const runId = run.run_id || run.id || '';
      const row = { id, runtime: 'direct', title: input.slice(0, 60), status: 'running', runId, updatedAt: new Date().toISOString(), lastUserAt: new Date().toISOString(), preview: input, source: 'wizard-mobile', agent };
      if (agent) (this.agentSessions[agent] = this.agentSessions[agent] || []).unshift(row); else this.sessions.unshift(row);
      this.emit(); setTimeout(() => this.refresh(), 4000);
      return { sessionId: id, runId };
    },
    /* Reply inside an existing thread: steer the live run, or start a new run. */
    async reply(id, input, opts = {}) {
      const M = window.WosModels;
      if (!M) throw new Error('Model selector unavailable · reload Wizard');
      const resolved = await M.resolveRoute(M.snapshot(id, opts.model ? { model: opts.model, provider: opts.provider, ...(opts.pickedFor ? { agent: opts.pickedFor } : {}) } : null), { thread: id });
      // The thread's saved route (wizard-ux issue 1973): no model or provider on the wire, the box runs its model lock.
      const route = resolved.savedRoute ? {} : resolved;
      const s = this.session(id);
      if (s && WORKING.has(s.status) && s.runId && !resolved.savedRoute) {
        try {
          const active = await (await req(`/wizard/hermes/v1/runs/${encodeURIComponent(s.runId)}${aq(id)}`)).json();
          if (!M.matchesRuntime(active.runtime, route))
            throw Object.assign(new Error('Queue on the selected model'), { status: 409 });
          const steer = { input, ...route, require_model_lock: true };
          if (opts.fileIds?.length) steer.wizard_file_ids = [...new Set(opts.fileIds)];
          await req(`/wizard/hermes/v1/runs/${encodeURIComponent(s.runId)}/steer${aq(id)}`, { method: 'POST', headers: J, body: JSON.stringify(steer) });
          return { steered: true, runId: s.runId };
        } catch (e) { if (e.code === 'dispatch_already_attempted' || ![404, 409, 410].includes(e.status)) throw e; }
      }
      const body = { session_id: id, input, ...route, require_model_lock: true };
      if (opts.instructions) body.instructions = String(opts.instructions).slice(0, 2000);
      if (opts.fileIds?.length) body.wizard_file_ids = [...new Set(opts.fileIds)];
      const r = await req('/wizard/hermes/v1/runs' + aq(id), { method: 'POST', headers: { ...J, 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) });
      const run = await r.json().catch(() => ({}));
      const runId = run.run_id || run.id || '';
      if (s) Object.assign(s, { status: 'running', runId, lastUserAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      this.emit(); setTimeout(() => this.refresh(), 3000);
      return { steered: false, runId };
    },
    /* Full message history of one thread (oldest first), paged like Wizard. */
    async messages(id) {
      // A trusted list row or explicit agent pin already establishes scope.
      // Optional detail must not delay current answers; cold links discover first.
      const knownScope = this.agentOf(id) || (this.listTrusted?.() && this.sessions.some(s => s.id === id && !s.optimistic));
      if (!knownScope && (!this.session(id) || this.session(id).detailNeeded)) await this.sessionInfo(id);
      const signal = globalThis.AbortSignal?.timeout?.(12000), scope = aq(id, '&');
      // wizard-agent-service issue 761 (round 15): a Working chat is re-read every 3.5 s, and each re-read fetched every
      // page from the start, so a 2,000-row chat cost Hermes and the Agent Service four full pages a re-read when only
      // the end can grow. Within HISTORY_TAIL_MS of the last full read, the pages before the last two are kept and the
      // read starts there. The page it starts on must still begin with the same row, or everything is read again
      // (rows removed or reordered before it). Every HISTORY_TAIL_MS the whole chat is read again as before.
      const kept = HISTORY_PAGES.get(id), now = Date.now();
      let from = kept && kept.scope === scope && now - kept.at < HISTORY_TAIL_MS && kept.pages.length > 2 ? kept.pages.length - 2 : 0;
      let pages = from ? kept.pages.slice(0, from) : [];
      for (let offset = from * 500; offset < 5000; offset += 500) {
        const p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}/messages?order=oldest&limit=500&offset=${offset}&include_compacted=true&view=wizard${scope}`, { signal })).json();
        const page = p.data || p.messages || p.items || [];
        if (from && pages.length === from && JSON.stringify(page[0] ?? null) !== JSON.stringify(kept.pages[from][0] ?? null)) {
          from = 0; pages = []; offset = -500; continue; // the start moved: read the whole chat again
        }
        pages.push(page);
        const n = Number(p.pagination?.returned ?? page.length);
        if (!isFinite(n) || n < 500 || !page.length) break;
      }
      HISTORY_PAGES.delete(id);
      HISTORY_PAGES.set(id, { scope, pages, at: from ? kept.at : now });
      while (HISTORY_PAGES.size > 8) HISTORY_PAGES.delete(HISTORY_PAGES.keys().next().value);
      return pages.flat();
    },
    /* The first page of one thread's history (oldest first): the Channels feed's post is its first owner message.
     * The caller names the row's own agent ('' = main): a main and a routed thread can share one id. */
    async firstMessages(id, agent = '', limit = 20) {
      const a = otherAgent(agent) ? agent : '';
      const p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}/messages?order=oldest&limit=${Math.max(1, Math.min(50, limit | 0))}&offset=0&include_compacted=true&view=wizard${a ? `&agent=${encodeURIComponent(a)}` : ''}`, { signal: globalThis.AbortSignal?.timeout?.(12000) })).json();
      const page = p.data || p.messages || p.items || [];
      // How many rows the service itself returned (its view=wizard page can hold fewer): only a page it returned short
      // of the limit is the whole thread (wizard-ux issue 1269).
      const n = Number(p.pagination?.returned ?? page.length);
      const more = p.has_more === true || p.pagination?.has_more === true, lim = Math.max(1, Math.min(50, limit | 0));
      page.returned = Math.max(isFinite(n) ? n : 0, page.length, more ? lim : 0);
      return page;
    },
    /* One thread's whole history (oldest first) for the row's own agent: the Channels feed counts the replies James
     * sees from it (wizard-ux issue 1266), because message_count also counts tool calls, results and status rows. */
    // Read to the end (each page has its own timeout); a history past THREAD_ROWS_MAX comes back marked truncated, so
    // the caller never takes a part for the whole.
    async threadRows(id, agent = '') {
      const a = otherAgent(agent) ? agent : '', rows = [];
      for (let offset = 0; ; offset += 500) {
        if (offset >= THREAD_ROWS_MAX) { rows.truncated = true; break; }
        const p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}/messages?order=oldest&limit=500&offset=${offset}&include_compacted=true&view=wizard${a ? `&agent=${encodeURIComponent(a)}` : ''}`, { signal: globalThis.AbortSignal?.timeout?.(12000) })).json();
        const page = p.data || p.messages || p.items || [];
        rows.push(...page);
        const n = Number(p.pagination?.returned ?? page.length);
        if (!isFinite(n) || n < 500 || !page.length) break;
      }
      return rows;
    },
    // When this row was last read (ms): replies after it are new. 0 = never read.
    readAt(s) {
      const r = s && this.seen?.threads?.[seenKeyOf(s)]; if (!r) return 0;
      const a = Date.parse(r.assistantActivityAt ?? ''); return isFinite(a) ? a : Number(r.seenAt) || 0;
    },
    async searchSessions(q, agent = '', signal, onBatch) {
      const read = ++titleRead;
      const scopes=otherAgent(agent)?[agent]:['',...(AG()?.others()||[]).filter(a=>a.privacy!=='private').map(a=>a.id)];
      const settled=await Promise.allSettled(scopes.map(async scope=>{
        const found=[]; let snapshot='', resets=0, legacy=false;
        for(let offset=0; offset<100000;) {
          const params=new URLSearchParams({view:'list',q,limit:'100',offset:String(offset),include_children:'false'});
          if(!legacy) params.set('mode','body');
          if(scope) params.set('agent',scope); if(snapshot) params.set('snapshot',snapshot);
          let p;
          try { p=await (await req(`/wizard/hermes/api/sessions?${params}`,{signal,headers:{'X-Wizard-Search-Scope':`${SEARCH_CLIENT}:${scope||'hermes'}`}})).json(); }
          catch(e) {
            if([400,404,501].includes(e.status)) { if(!legacy) {legacy=true;continue;} return null; }
            if(e.status===409 && offset && resets++<1) {offset=0;snapshot='';found.length=0;continue;}
            throw e;
          }
          if(p.list_version!==1 || !Number.isInteger(p.search_total)) return null;
          const body=p.mode==='body'||p.mode==='titles';
          const available=this.searchRows(scope).filter(s=>(s.agent||'hermes')===(scope||'hermes'));
          snapshot=p.snapshot||snapshot;
          for(const raw of p.data||[]) {
            if((raw.agent||'hermes')!==(scope||'hermes')) continue;
            const s=body ? {...(available.find(s=>s.id===raw.id)||indexRow({id:raw.id,agent:raw.agent,title:'Chat'},scope)),searchSnippet:raw.snippet} : normalize(raw);
            if(!s) continue;
            applyTitle(s, read);
            if(signal?.aborted) throw new DOMException('Aborted','AbortError');
            if(scope) AGENT_OF.set(s.id,scope);
            found.push(s);
          }
          found.partial=!!p.partial;
          if(!signal?.aborted) onBatch?.(found);
          if(body || !p.has_more) return found;
          if(!p.data?.length) throw new Error('Incomplete search'); offset+=p.data.length;
        }
        throw new Error('Search limit reached');
      }));
      if(signal?.aborted) throw new DOMException('Aborted','AbortError');
      const good=settled.filter(x=>x.status==='fulfilled'&&Array.isArray(x.value));
      const failed=settled.filter(x=>x.status==='rejected');
      const fallbackScopes=scopes.filter((_,i)=>settled[i].status==='fulfilled'&&settled[i].value===null);
      if(!good.length && !fallbackScopes.length && failed.length) throw failed[0].reason;
      const found=good.flatMap(x=>x.value); found.partial=failed.length>0; found.capped=good.some(x=>x.value.partial); found.fallbackScopes=fallbackScopes; // capped: the server showed only its newest message matches
      return found;
    },
    searchRows(agent='') {
      const scopes=otherAgent(agent)?[agent]:['',...(AG()?.others()||[]).filter(a=>a.privacy!=='private').map(a=>a.id)];
      const rows=new Map();
      for(const scope of scopes) {
        for(const s of TITLE_INDEX.get(scope)?.rows||[]) rows.set(`${scope}:${s.id}`,s);
        for(const s of (scope?this.agentSessions[scope]||[]:this.sessions)) rows.set(`${scope}:${s.id}`,s);
      }
      return chatOut([...rows.values()]).map(s=>applyTitle(s)); // (no Chat view thread: humanitylabs-org/wizard-ux#3113)
    },
    rememberSearch(s) { if(s?.id) { if(otherAgent(s.agent)) AGENT_OF.set(s.id,s.agent); DETAIL.set(s.id,s); while(DETAIL.size>300) DETAIL.delete(DETAIL.keys().next().value); } },
    async sessionInfo(id) {
      const read = ++titleRead, askedAt = Date.now();
      let agent = this.agentOf(id);
      let p;
      try { p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}?view=detail${aq(id,'&')}`)).json(); }
      catch(e) { if (![400,404].includes(e.status)) throw e; p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`)).json(); }
      const raw = p.session || p;
      if (!raw?.id && !raw?.session_id) return null;
      // Older services do not have view=detail. Their preview may itself be clipped
      // at 1,000, so recover visible original input from history rather than trusting it.
      if (!Object.prototype.hasOwnProperty.call(raw,'wizard_retry_input')) {
        raw.wizard_retry_input='';
        for(let offset=0; offset<100000; offset+=100) {
          const page=await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}/messages?order=latest&limit=100&offset=${offset}&include_compacted=true&view=wizard${aq(id,'&')}`)).json();
          const rows=page.data||page.messages||page.items||[], turns=window.WosChat?.parseRows(rows)||[];
          const user=turns.slice().reverse().find(t=>t.u?.text);
          if(user) { raw.wizard_retry_input=user.u.text; break; }
          if(page.has_more===false || (page.has_more!==true && rows.length<100)) break;
          if(!rows.length || offset>=99900) throw new Error('Incomplete retry history');
        }
      }
      const s = normalize(raw); if (!s) return null;
      const named = !!s.agent;
      // A direct link can arrive before the scoped lists. Learn the authoritative
      // server target before the first history read or reply; never overwrite a known scope.
      if (!agent && otherAgent(s.agent) && s.id === id) { agent = s.agent; AGENT_OF.set(id, agent); }
      // An unscoped read goes to the default agent (core/agents.js routeAgent): on a box whose default is a private
      // agent its detail names that agent, which is still this thread's own scope (wizard-agent-service issue 631).
      const route = (typeof AG === 'function' && AG()?.routeAgent?.()) || '';
      if (s.agent && (s.agent || 'hermes') !== (agent || route || 'hermes')) throw new Error('Thread scope changed');
      // ... and its row stays a main-list row (agent '', as the list's own rows): one seen/side-state key, not two.
      if (agent) s.agent = agent; else if (route && s.agent === route) s.agent = '';
      const list = agent ? (this.agentSessions[agent] = this.agentSessions[agent] || []) : this.sessions;
      applyTitle(s, read, true);
      const i = list.findIndex(x => x.id === id);
      if (i < 0 && !agent && !named && typeof BY_ID !== 'undefined' && !BY_ID.has(id)) BY_ID.set(id, Date.now());
      if (s.id !== id || (s.agent && otherAgent(s.agent) && s.agent !== agent)) throw new Error('Thread scope changed');
      // The detail read carries no run state for a live thread (only the list projects runs and helpers), so an
      // empty status there must not settle the row: a Working thread used to flash into Ready whenever its history
      // was preloaded or opened, until the next list read put it back. A status the detail does report still wins.
      // A detail read asked before the main list's last read is older than the row (wizard-ux issue 2017: a slow box
      // answered the detail he opened before replying after the list already showed his reply running): its status
      // must not put the row back to how it was before the reply.
      const run = s.status && !(!agent && (this.listAskedAt || 0) > askedAt) ? { queueReason: s.queueReason, status: s.status, failedModel: s.failedModel } : {};
      if (i >= 0) list[i] = { ...list[i], title: s.title, request: s.request, retryRunId: s.retryRunId, ...run, safeError: s.safeError, reconnect: s.reconnect, renames: s.renames, detailNeeded: false,
        // A read that names no provider never wipes the one the row already has for the same model (wizard-ux issue 1973).
        ...(s.model ? { model: s.model, provider: s.provider || (list[i].model === s.model ? list[i].provider || '' : ''), modelLockAt: s.modelLockAt || (list[i].model === s.model ? list[i].modelLockAt || 0 : 0) } : {}) };
      else if (this.windows[agent || route || 'hermes']) { const was = DETAIL.get(id); DETAIL.set(id, { ...s, ...(!s.provider && was?.provider && was.model === s.model ? { provider: was.provider, modelLockAt: s.modelLockAt || was.modelLockAt || 0 } : {}), detailNeeded: false }); }
      else list.push({ ...s, detailNeeded: false });
      applyLocal(i >= 0 ? list[i] : DETAIL.get(id) || s);
      return s;
    },
    /* Open (wizard-ux issue 1570): the row lists on the tap frame, then the box is told; a refusal puts it back and
     * throws. Main agent threads only. */
    async inboxMove(kind, id, opts = {}) {
      if (!this.agentInbox || kind !== 'open') throw new Error('Agent inbox unavailable');
      // The main agent's own row only: a routed thread may share the id (agentSessions), and is never the one moved.
      // Issue 631: also the private default agent's, while the box names one.
      const priv = (typeof this.agentInbox.privateDefault === 'function' && this.agentInbox.privateDefault()) || '';
      const mine = a => !otherAgent(a || '') || (!!priv && a === priv);
      const detail = DETAIL.get(id), fromDetail = !!detail && mine(detail.agent || '');
      let s = this.sessions.find(x => x.id === id) || (fromDetail ? detail : null) || (priv && opts.agent === priv ? (this.agentSessions?.[priv] || []).find(x => x.id === id) || null : null), added = false;
      if (s && !mine(this.ownerOf(s))) throw Object.assign(new Error('Only the main agent’s threads move'), { status: 409 });
      const owner = s ? this.ownerOf(s) : opts.agent === priv ? priv : '';
      if (priv && owner === priv) opts = { ...opts, agent: priv };
      const was = s ? !!s.hidden : null;
      if (!s && opts.title) s = normalize({ id, title: opts.title, updated_at: opts.at ? new Date(opts.at).toISOString() : new Date().toISOString(), hidden: false });
      if (s) { s.hidden = false; if (!this.sessions.includes(s)) { this.sessions.unshift(s); if (s === detail) DETAIL.delete(id); added = true; } }
      const mv = { at: Date.now(), row: s, agent: priv && owner === priv ? priv : '' }, held = typeof MOVED !== 'undefined' ? MOVED : null; // (tests slice this without it)
      held?.set(id, mv);
      this.emit();
      try { const out = await this.agentInbox.move(kind, id, opts); mv.settled = Date.now(); if (held) movedSave(); return out; }
      catch (e) {
        if (held?.get(id) === mv) { held.delete(id); movedSave(); }
        // Put it back where it was: the hidden flag, and a thread only read by id back in the detail cache.
        if (s) { s.hidden = was ?? true; if (added) { this.sessions = this.sessions.filter(x => x !== s); if (s === detail) DETAIL.set(id, s); } }
        this.emit(); throw e;
      }
      finally { setTimeout(() => this.refresh(), 800); }
    },
    // Issue 1997: a new chat archived while this device still holds its send (see ARCHIVED_NEW).
    _pendingNew(id) { return PEND.get(id)?.kind === 'new'; }, // this device still holds the send that opened the chat
    _archivedNew(id, on) { if (!on) { ARCHIVED_NEW.delete(id); return; } for (const k of ARCHIVED_NEW) if (PEND.get(k)?.kind !== 'new') ARCHIVED_NEW.delete(k); ARCHIVED_NEW.add(id); if (ARCHIVED_NEW.size > 50) ARCHIVED_NEW.delete(ARCHIVED_NEW.values().next().value); },
    /* ---- thread actions ---- */
    busy(id) { const o = OVER.get(id); return !!o && !o.settled; },
    async _act(id, patch, write, capMs = 60000) {
      const s = this.session(id); if (!s || this.busy(id)) return false;
      // A hidden worker thread is never in the list, so the next list read would drop the row this action patches and
      // its Undo would find nothing to restore (wizard-ux issue 1928): keep it readable by id.
      if (s.hidden && !DETAIL.has(id)) DETAIL.set(id, s);
      const snap = { archived: s.archived, deferred: s.deferred, deferredAt: s.deferredAt, restoredAt: s.restoredAt };
      const entry = { patch }; OVER.set(id, entry); Object.assign(s, patch); this.emit();
      // Safety: a write that never answers must not pin the thread out of its list (or block the next tap) forever; after capMs it counts as failed and the thread is restored (Close & file polls for up to 10 minutes, so it gets 11).
      let stall; const cap = new Promise((_, no) => { stall = setTimeout(() => no(new Error('write timed out')), capMs); });
      try { await Promise.race([write(s), cap]); clearTimeout(stall); entry.settled = Date.now(); if (typeof patchSnap === 'function') patchSnap(this, s, ['archived', 'deferred', 'deferredAt', 'restoredAt']); this.emit(); setTimeout(() => this.refresh(), 50); return true; }
      catch (e) {
        clearTimeout(stall); if (OVER.get(id) === entry) OVER.delete(id);
        const c = this.session(id);
        if (c) { Object.assign(c, snap); if (snap.deferred === undefined) delete c.deferred; if (snap.deferredAt === undefined) delete c.deferredAt; if (snap.restoredAt === undefined) delete c.restoredAt; }
        this.emit(); return false;
      }
    },
    // Done: archive the thread (PATCH archived). Close & file: the Helm filing route, idempotent by command id.
    // Only the owner's Archive/Done action calls this; tracker Dismiss/Seen never archives (James, 8 Nov 2026).
    // { source } (wizard-ux issue 2179): where the archive came from (owner-key, owner-tap, row, swipe, mark-done), sent
    // as the X-Wizard-Archive-Source header so the Agent Service logs who archived it (wizard-agent-service issue 764); a
    // header, never a body field: an older Service hands the body to Hermes, which refuses unknown fields. Read from
    // arguments: tests slice this head.
    archive(id, { file = false } = {}) {
      const source = typeof arguments[1]?.source === 'string' ? arguments[1].source : '';
      // Done marks the thread read too, so it stays read on every client and if it is ever restored.
      if (this.session(id) && hasNew(this.session(id), this.seenOf(this.session(id)))) this.markSeen(id);
      // Archive also clears a saved-result Needs you the Service added (issue 469), so restoring it brings no stale ask:
      // only once the archive itself succeeded (a failed archive keeps the result Continue-able).
      const saved = this.session(id);
      if (!file && (saved?.synthetic || this._pendingNew?.(id))) this._archivedNew?.(id, true);
      // Issue 2063 (on for everyone): hold it archived here, and retry a refused write once after 1.2 s.
      const hold = !file && !!saved, was = saved?.archived; // (tests slice archive without it)
      // Issue 2719 (on for everyone): archiving work still underway is always "for now" on every device,
      // whichever surface archived it, so no device's hold re-archives the result.
      if (hold) holdStart(saved, arguments[1]?.forNow === true || !!globalThis.WizCore?.contextActions?.underway?.(saved));
      const act = () => this._act(id, { archived: true, deferred: false }, async s => {
        const all = readRestored(); if (all[id]) { delete all[id]; writeRestored(all); }
        if (!file) { await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`, { method: 'PATCH', headers: source ? { ...J, 'X-Wizard-Archive-Source': source } : J, body: JSON.stringify({ archived: true }) }); return; }
        const ag = this.agentOf(id);
        let r = await fetch('/wizard/filings' + aq(id), { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: J, body: JSON.stringify({ session_id: id, client_command_id: commandId(), runtime: s.runtime || 'direct', ...(ag ? { agent: ag } : {}) }) });
        const until = Date.now() + 10 * 60000; let wait = 500;
        while (r.status === 202 && Date.now() < until) {
          await new Promise(res => setTimeout(res, wait)); wait = Math.min(2000, wait + 250);
          r = await fetch(`/wizard/filings/${encodeURIComponent(id)}/status${aq(id)}`, { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: J, body: JSON.stringify({ runtime: s.runtime || 'direct' }) });
        }
        if (!r.ok || r.status === 202) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      }, file ? 11 * 60000 : 60000);
      const again = ok => {
        if (ok || !hold) return ok;
        const c = this.session(id); if (c) { c.archived = true; this.emit(); }
        return new Promise(res => setTimeout(res, 1200)).then(act).then(ok2 => {
          if (ok2) return true;
          holdEnd(titleScope(saved));
          const c2 = this.session(id); if (c2) { c2.archived = !!was; this.emit(); }
          return false;
        });
      };
      return act().then(again).then(ok => {
        if (!ok) this._archivedNew?.(id, false);
        if (ok) this.dismissSaved?.(saved);
        // Sent leaves it out at once and stays so, whichever agent owns it (wizard-ux issue 2254).
        if (ok && !file) try { this.sentLog?.archived?.(id, saved ? this.ownerOf(saved) : this.agentOf?.(id) || ''); } catch (_) {}
        // A background task's waiting record goes with its thread (wizard-ux issue 1928): its Inbox row too.
        if (ok) try { void this.agentInbox?.archiveThread?.(id); } catch (_) {}
        return ok;
      });
    },
    // Stop exactly the watcher on the row the owner pressed: `agent` is the window's agent scope ('' = main).
    async stopWatching(id, agent) {
      const s = agent === undefined ? this.session(id) : this.sessionFor(id, agent);
      if (!s) return false;
      const owner = this.ownerOf(s);
      // One Stop per row at a time: a second tap shares the first request's answer instead of racing it to a
      // zero-count reply and reporting a failure for a stop that worked.
      const key = `${owner}\u0000${id}`, stopping = (this._stopping ||= new Map());
      if (stopping.has(key)) return stopping.get(key);
      if (this.busy(id) || !s.followUp?.active) return false;
      const pending = (async () => {
        try {
          const result = await (await req('/wizard/follow-ups/stop', { method: 'POST', headers: J,
            body: JSON.stringify({ session_id: id, ...(owner ? { agent_id: owner } : {}) }) })).json();
          if (result?.ok !== true || !Number.isSafeInteger(result.stopped) || result.stopped < 1) throw new Error('follow-up stop not confirmed');
          s.followUp = null; this.emit(); setTimeout(() => this.refresh(), 50); return true;
        } catch (e) { return false; } finally { stopping.delete(key); }
      })();
      stopping.set(key, pending);
      return pending;
    },
    async _defer(id, deferred) {
      const s = this.session(id); if (!s) throw new Error('gone');
      const ag = this.agentOf(id);
      const p = await (await req('/wizard/thread-dispositions', { method: 'PUT', headers: J, body: JSON.stringify({ sessionId: id, runtime: s.runtime || 'direct', deferred, ...(ag && ag !== 'hermes' ? { agent_id: ag } : {}) }) })).json();
      if (p?.record?.deferred !== deferred || !isFinite(Date.parse(p.record.updatedAt))) throw new Error('Thread disposition was not saved.');
      this.deferred[seenKeyOf(s)] = p.record;
      return p.record;
    },
    defer(id) { return this._act(id, { deferred: true, deferredAt: new Date().toISOString() }, () => this._defer(id, true)); },
    /* Rename: James's own title for a thread. It locks the name: the agent never renames it after this. */
    async rename(id, title) {
      const s = this.session(id), t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!s || !t || this.busy(id)) return false;
      const key = titleScope(s), previous = RENAMES.get(key);
      if (previous && !previous.settled) return false;
      if (t === s.title) return true;
      const before = s.title, entry = { title:t, settled:0, confirmed:0 };
      RENAMES.set(key, entry); paintTitle(this, s, t); this.emit();
      try {
        const r = await fetch(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: t }) });
        if (!r.ok) { let msg = ''; try { msg = (await r.json())?.error?.message || ''; } catch (e) {} throw Object.assign(new Error(msg || 'rename failed'), { status: r.status }); }
        entry.settled = ++titleRead;
        confirmTitle(this, id, entry);
        writeSnap(this); if (typeof patchSnap === 'function') patchSnap(this, s, ['title']);
        setTimeout(() => this.refresh(), 50); return true;
      } catch (e) {
        if (RENAMES.get(key) === entry) {
          if (previous) RENAMES.set(key, previous); else RENAMES.delete(key);
          paintTitle(this, s, before);
        }
        this.emit(); return /already in use/i.test(e.message) ? 'taken' : false;
      }
    },
    // Restore: a deferred thread comes back to Work; an archived (or aged-out) one is un-archived and lands in Ready.
    restore(id, { source = '' } = {}) {
      this._archivedNew?.(id, false);
      const s = this.session(id); if (!s) return Promise.resolve(false);
      // Issue 2063: his Restore ends the hold; it is set aside during the write and put back if the write fails.
      const hk = titleScope(s), held = typeof HOLD !== 'undefined' ? HOLD[hk] : null; if (held) holdEnd(hk);
      const unheld = ok => { if (!ok && held && !HOLD[hk]) { HOLD[hk] = held; holdWrite(HOLD_KEY, HOLD); } return ok; };
      const at = new Date().toISOString();
      // (an auto-archived chat, humanitylabs-org/wizard-ux#3395, is not archived on the box: the same saved record restores it on every device)
      if ((s.deferred || globalThis.WizCore?.autoArchived?.(s)) && !s.archived) return this._act(id, { deferred: false, restoredAt: at }, () => this._defer(id, false)).then(unheld);
      return this._act(id, { archived: false, deferred: false, restoredAt: at }, async () => {
        await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`, { method: 'PATCH', headers: source ? { ...J, 'X-Wizard-Archive-Source': source } : J, body: JSON.stringify({ archived: false }) });
        writeRestored({ ...readRestored(), [id]: at });
      }).then(ok => {
        // Undo / Restore brings back the waiting record its archive took (wizard-ux issue 1928).
        if (ok) try { void this.agentInbox?.restoreThread?.(id); } catch (_) {}
        return unheld(ok);
      });
    },
    /* One thread's own state by id, stored nowhere (wizard-ux issue 1928): the Inbox reads a hidden worker thread's
     * archived / snoozed / status line this way, since the list never carries it. Null when the box has no such thread. */
    async peekSession(id) {
      const p = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}${aq(id)}`, { cache: 'no-store' })).json();
      const raw = p?.session || p;
      return raw && (raw.id || raw.session_id) ? normalize(raw) : null;
    },
    /* ---- the live run: status, approval, stop (api.ts run/approve/stop) ---- */
    async run(runId) { return (await req(`/wizard/hermes/v1/runs/${encodeURIComponent(runId)}${rq(runId)}`)).json(); },
    async runCapabilities(runId) { return (await req(`/wizard/hermes/v1/capabilities${rq(runId)}`)).json(); },
    async approve(runId, choice, requestId, generation) {
      const body = { choice }; if (requestId) body.request_id = requestId;
      if (generation !== undefined) body.execution_generation = generation;
      await req(`/wizard/hermes/v1/runs/${encodeURIComponent(runId)}/approval${rq(runId)}`, { method: 'POST', headers: J, body: JSON.stringify(body) });
    },
    async clarify(runId, answer, requestId, generation) {
      return req(`/wizard/hermes/v1/runs/${encodeURIComponent(runId)}/clarify${rq(runId)}`, { method: 'POST', headers: J, body: JSON.stringify({ request_id: requestId, execution_generation: generation, answer }) });
    },
    async resolveUnknown(runId, admissionId, generation) {
      return req(`/wizard/hermes/v1/runs/${encodeURIComponent(runId)}/resolve-unknown${rq(runId)}`, { method: 'POST', headers: J, body: JSON.stringify({ admission_id: admissionId, execution_generation: generation }) });
    },
    /* Stop shows “Stopping…” on the tap itself, before the request leaves (wizard-ux issue 1576: on desktop the press
     * looked ignored while the POST was in flight, and a repaint brought the Stop button back). A Stop that can't be
     * delivered in STOP_SEND_MS puts the row back and throws, so the caller says so. Once delivered, the list is
     * re-read quickly until the run has settled, instead of waiting for the next 15 s poll. */
    async stop(runId, sid = '') {
      // A deadline on every WebView: AbortSignal.timeout is missing on iOS 16.0-16.3 (see core/status.js).
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ac ? setTimeout(() => ac.abort(), STOP_SEND_MS) : 0;
      const sent = req(`/wizard/hermes/v1/runs/${encodeURIComponent(runId)}/stop${rq(runId)}`, ac ? { method: 'POST', signal: ac.signal } : { method: 'POST' }); // on the wire before the repaint
      sent.catch(() => {}); // awaited below; never an unhandled rejection while the repaint runs
      const undo = markStopping(this, runId, sid);
      try { await sent; } catch (error) { STOPPING.delete(runId); undo(); this.emit(); this.refresh().catch?.(() => {}); throw error; }
      finally { clearTimeout(timer); }
      STOPPING.set(runId, Date.now());
      const rows = runRows(this, runId, sid).filter(s => WORKING.has(s.status) && s.status !== 'stopping'); for (const s of rows) s.status = 'stopping'; if (rows.length) this.emit();
      followStop(this, runId, sid);
    },
  };
  workLate({ L });
  // Wizard (in its desk, or another tab) writes the same key when a chat is opened.
  addEventListener('storage', e => { if (e.key === SEEN_KEY || e.key === SEEN_BASE) { L.seen = merge(L.seen, readLocal()); L.emit(); } });
  // Open on the last snapshot (see SNAP_KEY). at stays 0, so the connection banner never counts it as a live read.
  { const snap = readSnap(); if (snap && snap.sessions.length) { walked = Number(snap.walked) || 0; L.sessions = snap.sessions; L.deferred = snap.deferred || {}; for (const s of L.sessions) { STORED_ROWS.add(s); applyLocal(s); } L.ok = true; L.cached = true; L.cachedAt = snap.at; } }
  if (L.cached && typeof window !== 'undefined' && window.WizBootPicture?.shown) readEarly();
  // ...and the other standard agents' lists (issue 3360), with the agent records they need until the live list is read.
  { const snap = readAgentSnap(), A = AG();
    if (snap && A?.restore?.(snap.agents)) for (const a of A.others()) {
      const kept = snap.lists[a.id]; if (A.isPrivate(a) || !Array.isArray(kept?.rows)) continue;
      const rows = L.agentSessions[a.id] = kept.rows.filter(s => s && s.id && s.agent === a.id);
      for (const s of rows) { AGENT_OF.set(s.id, a.id); STORED_ROWS.add(s); applyLocal(s); }
      L.agentStatus[a.id] = { ok: true, error: '', at: Number(kept.at) || 0, cached: true };
      if (rows.length && !L.ok) { L.ok = true; L.cached = true; L.cachedAt = Number(kept.at) || 0; }
    } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) writeSnap(L, true); });
  addEventListener('pagehide', () => writeSnap(L, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) L.refresh(); });
  // wizard-ux issue 2332: a box that answers the change number (core/poll-clock.js) has the list read when something it
  // shows changed (within ~2 s) and on the 2-minute safety beat; any other box every 15 s, as before. Never while hidden.
  const LIST_CLOCK = globalThis.WosPoll;
  setInterval(() => { if (!document.hidden && !LIST_CLOCK?.changes.live()) L.refresh(); }, 15000);
  LIST_CLOCK?.onTick(() => { if (!document.hidden && LIST_CLOCK.changes.live() && Date.now() - (L.at || 0) >= 110e3) L.refresh(); });
  // outbox.js loads after this file: follow it once every script has run.
  /* streams: moved to live-streams.js (wizard-ux issue 1665), called once here */
  const { applyStopMarks, pendingFor, STOP_MARK_MS, STOP_MARKS, waitApply, withdrawSends } = window.WizCore.liveParts.streams({ AG, iso, L, otherAgent, PEND, PEND_MAX, RELEASED, req, syncPending, unPend });
  stopMarks = applyStopMarks; runWait = waitApply;
  L.cancelSend = async (sid, runId = '') => {
    const OB = window.WosOutbox;
    if (!sid || CANCELLING.has(sid)) return { outcome: 'busy', runIds: [], items: [] };
    CANCELLING.add(sid); resync(); L.emit();
    try {
      const at = Date.now(), p = PEND.get(sid), tapped = TAPS.has(sid);
      // Reply-button taps still waiting for the reply's other groups (core/action-cards.js, issue 2149) never go.
      let dropped = false; try { dropped = !!window.WosActionCards?.replyCancel?.(sid); } catch (_) {}
      // A run already known is stopped at once, never after the withdrawals (a steer still in flight answers late).
      const known = [...new Set([runId, p?.runId].filter(Boolean))];
      const stops = known.map(id => L.stop(id, sid).then(() => null, e => e)); // settled here, thrown below
      const w = OB ? await withdrawSends(OB, pendingFor(OB, sid)) : { items: [], started: [] };
      if (tapped) { STOP_MARKS.set(sid, { at, until: at + STOP_MARK_MS }); TAPS.delete(sid); }
      const later = [...new Set(w.started)].filter(id => !known.includes(id));
      const failed = (await Promise.all([...stops, ...later.map(id => L.stop(id, sid).then(() => null, e => e))])).find(Boolean);
      if (failed) throw failed;
      const runIds = [...known, ...later];
      return { outcome: runIds.length ? 'stopped' : w.items.length || tapped || dropped ? 'cancelled' : 'none', runIds, items: w.items };
    } finally { CANCELLING.delete(sid); resync(); L.emit(); }
  };
  const resync = () => { const OB = window.WosOutbox; if (OB && syncPending(OB)) L.emit(); };
  // The device's network moved (core/poll-clock.js sends both events, also for the Android app's own signal): a saved
  // send changes between Saved and Sending at once (issue 3140).
  if (typeof addEventListener === 'function') for (const type of ['offline', 'online']) addEventListener(type, resync);
  // Returns a token for releaseSend. '__new__' has no row to move (a new chat is listed once it is in the outbox).
  L.holdSend = sid => {
    if (!sid || sid === '__new__') return null;
    const t = { sid, at: Date.now(), until: Date.now() + TAP_MAX }; TAPS.set(sid, t);
    resync(); setTimeout(resync, TAP_MAX + 50);
    return t;
  };
  L.releaseSend = t => { if (t && TAPS.get(t.sid) === t) { TAPS.delete(t.sid); resync(); } };

  /* ---- thread open speed (18 Oct 2026, Miguel: "whenever I click on any session it just is extremely snappy") ----
   * 1. Thread cache: every history read is kept on this device (IndexedDB, 40 threads: the last opened, then the newest read), so a thread
   *    paints at once from its last copy while the fresh read lands and replaces it. Server rows only; private
   *    agents' threads are never stored.
   * 2. Preload: after each live list read, Errors/Working/Ready threads (main, and standard agents') whose revision changed are read in the
   *    background, one at a time, never while hidden, on Data Saver, or from the cached list. Never archived threads.
   * 3. Warm: pointing at (desktop) or touching a row starts its read; the open joins that same request. */
  const TC_DB = 'wos-thread-cache', TC_MAX = 40, TC_OPENED = 16, TC_BYTES = 2.5e6;
  const TC = new Map(), INFLIGHT = new Map();
  const revOf = s => s ? [s.messageCount, s.lastAssistantAt, s.lastUserAt].join('|') : '';
  // Main threads and standard-privacy agents' threads (wizard-ux issue 3185: Philosopher's had no offline copy). A
  // private agent's thread, or an agent this page can't vouch for (its record not loaded), is never stored.
  const keepable = id => { if (!id) return false; const a = L.agentOf(id), A = a ? AG() : null, rec = a ? A?.get?.(a) : null; return (!a || (!!rec && !A.isPrivate?.(rec))) && !(L.isPrivate && L.isPrivate(id)); };
  // A kept copy belongs to the thread's own scope: a main and a routed thread can share one id. Copies stored before
  // issue 3185 carry no agent (main threads only). Offline right after a relaunch the agent of a thread may not be
  // known yet: a copy kept for an agent still serves an id the main list doesn't hold, unless that agent is private now.
  const ownCopy = (c, id, loose) => {
    if (!c) return null;
    const mine = L.agentOf(id), ca = c.agent || '';
    if (ca !== mine && (!loose || mine || !ca || L.sessions.some(s => s.id === id && !otherAgent(s.agent || '')))) return null;
    const A = AG(), rec = ca && A?.get?.(ca); return rec && A.isPrivate?.(rec) ? null : c;
  };
  const tcGet = (id, loose) => ownCopy(TC.get(id), id, loose);
  let tcDb = null;
  const tcOpen = () => tcDb || (tcDb = new Promise(res => {
    try { const r = indexedDB.open(TC_DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('t', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null); }
    catch (e) { res(null); }
  }));
  const tcReady = (async () => {
    const db = await tcOpen(); if (!db) return;
    await new Promise(res => {
      try { const q = db.transaction('t').objectStore('t').getAll(); q.onsuccess = () => { for (const v of q.result || []) if (v && v.id && Array.isArray(v.rows) && !TC.has(v.id)) TC.set(v.id, v); res(); }; q.onerror = () => res(); }
      catch (e) { res(); }
    });
  })();
  // Threads read before the agents list was (issue 3360: opened from a notification or Ready on a cold start), held in
  // memory only until that list says whose they are; a private agent's is then dropped, never stored.
  const TC_WAIT = new Map(), TC_WAIT_MAX = 8;
  const unvouched = a => { const A = a ? AG() : null; return !!A && (!!A.restored || (!A.get?.(a) && (A.ready === false || !!A.error))); };
  // `opened`: the owner opened this thread (a background read keeps the time of the last open).
  async function tcPut(id, rows, rev, opened = false, at = Date.now()) {
    if (!Array.isArray(rows)) return;
    if (unvouched(L.agentOf(id)) || ownerUnsure(id)) {
      TC_WAIT.delete(id); TC_WAIT.set(id, { agent: L.agentOf(id), rows, rev, opened, at });
      while (TC_WAIT.size > TC_WAIT_MAX) TC_WAIT.delete(TC_WAIT.keys().next().value);
      return;
    }
    if (!keepable(id)) return;
    let n = 0; try { n = JSON.stringify(rows).length; } catch (e) { return; }
    // Too big to keep whole: keep its newest rows that fit, marked partial, so the thread still has an offline copy
    // (wizard-ux issue 3139). A partial copy is only ever the offline saved copy, never painted as the current one.
    // With Keep chats on this device on (issue 3132), a chat up to KEEP_ONE is kept whole.
    const K = keepPrefs();
    let partial = false;
    if (n > TC_BYTES && !(K && n <= KEEP_ONE)) {
      let keep = rows.length, size = 2;
      try { while (keep > 0 && (size += JSON.stringify(rows[keep - 1]).length + 1) <= TC_BYTES) keep--; } catch (e) { return; }
      if (keep >= rows.length) return;
      rows = rows.slice(keep); partial = true;
    }
    const agent = L.agentOf(id);
    const prev = TC.get(id), openedAt = opened ? at : prev && (prev.agent || '') === agent ? prev.opened || 0 : 0;
    const v = { id, rows, rev, at, ...(openedAt ? { opened: openedAt } : {}), ...(agent ? { agent } : {}), ...(partial ? { partial } : {}) }; TC.set(id, v);
    const stay = K ? null : tcRecent(), evict = K ? keepEvict(K) : [...TC.keys()].filter(k => !stay.has(k));
    for (const k of evict) TC.delete(k);
    const db = await tcOpen(); if (!db) return;
    try { const st = db.transaction('t', 'readwrite').objectStore('t'); st.put(v); for (const k of evict) st.delete(k); } catch (e) {}
  }
  // The TC_MAX copies that stay: the threads the owner opened last, then the newest reads. Newest reads alone let the
  // background reads of busy main threads push out a thread he had opened by hand (issue 3360).
  function tcRecent() {
    const all = [...TC.values()], stay = new Set(all.filter(v => v.opened).sort((a, b) => b.opened - a.opened).slice(0, TC_OPENED).map(v => v.id));
    for (const v of all.sort((a, b) => b.at - a.at)) { if (stay.size >= TC_MAX) break; stay.add(v.id); }
    return stay;
  }
  // The agents list was read or changed, or an agent's chats were read: store what waited for them, drop the copies of an agent that is
  // private now and those an earlier version stored as a main thread's (issue 3362).
  async function tcSettle() {
    await tcReady;
    const A = AG(); if (!A?.ready || A.restored || A.error) return;
    const priv = a => !!a && !!A.isPrivate?.(A.get?.(a)), main = new Set(L.sessions.map(s => s.id));
    await tcDrop([...TC.values()].filter(v => priv(v.agent || (main.has(v.id) ? '' : L.agentOf(v.id)))).map(v => v.id));
    for (const [id, w] of [...TC_WAIT]) { TC_WAIT.delete(id); if (L.agentOf(id) === w.agent || (!w.agent && BY_ID.has(id))) await tcPut(id, w.rows, w.rev, w.opened, w.at); }
  }
  L.agentsRead = () => { void tcSettle(); };
  AG()?.onChange?.(async () => { await tcSettle(); writeAgentSnap(L); });
  const fetchMessages = L.messages;
  // A background read (warm/preload) can be joined by one thread open; an open never joins another open's read,
  // so A -> B -> A always starts a new, independent read generation.
  const startRead = (id, claimed) => {
    const rev = revOf(L.session(id));
    const e = { p: null, claimed };
    const p = e.p = fetchMessages.call(L, id).then(rows => { L.stalledAt = 0; tcPut(id, rows, rev, e.claimed); tellAnswered(id); return rows; });
    INFLIGHT.set(id, e); const done = () => { if (INFLIGHT.get(id) === e) INFLIGHT.delete(id); }; p.then(done, done);
    return p;
  };
  L.messages = function (id) {
    const e = INFLIGHT.get(id); if (e && !e.claimed) { e.claimed = true; return e.p; }
    return startRead(id, true);
  };
  const bgRead = id => { const e = INFLIGHT.get(id); return e ? e.p : startRead(id, false); };
  // What the transcript contains, as the list reports it: message count and the newest user/assistant times.
  // Status and tool activity are left out, so they never invalidate a copy whose messages are unchanged.
  const ckOf = s => s ? [s.messageCount, s.lastAssistantAt, s.lastUserAt].join('|') : '';
  L.contentKey = ckOf;
  // The list can vouch for a copy only after a live list read since the page last came to the front: a stored
  // snapshot or a list from before the phone slept describes the same old transcript the copy has.
  let shownAt = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) shownAt = Date.now(); });
  L.listTrusted = () => !L.cached && (L.at || 0) >= shownAt;
  // A stored copy paints only when it matches what the live list says the thread holds. Painting an older copy
  // showed the previous reply for 1-2 s before the fresh read replaced it (James, 24 Oct 2026); a skeleton is
  // honest, an outdated reply is not.
  // A routed thread's copy (issue 3185) is vouched for only by its own agent's list: read live since the page came to
  // the front, without an error since, and that agent's own row (a main thread can share its id).
  const scopedRow = id => { const a = L.agentOf(id); return a ? (L.agentSessions[a] || []).find(s => s.id === id) || null : L.session(id); };
  const scopeTrusted = id => { const a = L.agentOf(id); if (!a) return L.listTrusted(); const st = L.agentStatus[a]; return L.listTrusted() && !!st?.ok && !st.error && (st.at || 0) >= shownAt; };
  L.cachedMessages = id => {
    const c = keepable(id) && tcGet(id), s = scopedRow(id); if (!c || c.partial || !s || !scopeTrusted(id)) return null;
    return String(c.rev || '').split('|').slice(0, 3).join('|') === ckOf(s) ? c.rows : null;
  };
  // Right after the phone comes back to the front the list can't vouch yet, and its read waits on everything else the
  // resume fetches (3-5 s on James's phone, wizard-ux issue 2055). This one thread's detail read (~0.1 s) names the
  // same message count and newest owner/reply times as its list row (Agent Service), so it can vouch for the stored
  // copy of that thread alone: the copy when every part matches, else null (the skeleton stays; never an older reply).
  const VERIFY = new Map();
  L.verifiedCopy = id => {
    if (!keepable(id)) return Promise.resolve(null);
    if (VERIFY.has(id)) return VERIFY.get(id);
    const p = (async () => {
      await tcReady;
      const c = tcGet(id); if (!c || c.partial || !Array.isArray(c.rows) || !c.rows.length) return null;
      const want = String(c.rev || '').split('|').slice(0, 3).join('|');
      const raw = await (await req(`/wizard/hermes/api/sessions/${encodeURIComponent(id)}?view=detail${aq(id, '&')}`)).json(); // the owning agent's own detail
      const s = normalize(raw?.session || raw);
      // An older service names no reply times on this read: it can't vouch, so nothing paints early.
      if (!s || s.id !== id || !Number.isSafeInteger(s.messageCount) || !(s.lastAssistantAt || s.lastUserAt)) return null;
      // A list read that landed meanwhile is newer than this answer's question: when it names other messages, it wins.
      const now = scopedRow(id);
      if (scopeTrusted(id) && now && ckOf(now) !== want) return null;
      return ckOf(s) === want && TC.get(id) === c ? c.rows : null;
    })().catch(() => null).finally(() => { if (VERIFY.get(id) === p) VERIFY.delete(id); });
    VERIFY.set(id, p); return p;
  };
  // No answer from Wizard at all (offline, plane wifi): the last copy this device kept, whatever its age. chats.js
  // shows it only after a read has failed, labelled as a saved copy, and the next good read replaces it.
  // Settles once this device's saved copies are read back from IndexedDB (right after a relaunch they aren't yet).
  L.savedLoaded = tcReady;
  // Wizard was out of reach when this device last tried (wizard-ux issue 3139): kept across a relaunch, so an app
  // reopened in airplane mode paints saved copies at once instead of waiting out a hung read behind grey bars.
  // Cleared by the next good list read on any page; forgotten after DOWN_KEEP_MS.
  const DOWN_KEY = 'wos.wizard-unreachable.v1', DOWN_KEEP_MS = 3600e3;
  // A list read that Wizard answered also tells Chats, so a thread showing its saved copy re-reads (issue 3221).
  L.noteReach = ok => { try { if (ok) localStorage.removeItem(DOWN_KEY); else if (!localStorage.getItem(DOWN_KEY)) localStorage.setItem(DOWN_KEY, String(Date.now())); } catch (e) {} if (ok) tellAnswered(''); };
  // Is Wizard answering at all? Asked only when a thread read is already slow: one tiny read (/wizard/health, any HTTP
  // answer counts) shared by every caller. No answer within `ms` means reads hang (a VPN still up, no network): Wizard
  // counts as out of reach until a list or thread read answers (stalledAt).
  let probing = null;
  L.answers = (ms = 600) => probing || (probing = (async () => {
    const ac = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(() => ac?.abort(), ms);
    try { await fetch('/wizard/health', { cache: 'no-store', credentials: 'same-origin', signal: ac?.signal }); return true; }
    catch (e) { L.stalledAt = Date.now(); return false; }
    finally { clearTimeout(t); probing = null; }
  })());
  // Known offline (wizard-ux issue 3185): the last list read failed, or, before one answered on this page, the last
  // session's did. Only this may say a thread can't open; a missed probe alone never does (one slow answer on mobile
  // data, or an Agent Service stall, is not an outage).
  L.offlineKnown = () => {
    if (L.error === 'offline') return !L.errorAnswered; // the last list read failed: out of reach unless Wizard itself answered (a 409)
    if (L.at && !L.cached) return false; // a live list read answered on this page since
    try { const at = Number(localStorage.getItem(DOWN_KEY)) || 0; return at > 0 && Date.now() - at < DOWN_KEEP_MS; } catch (e) { return false; }
  };
  // Out of reach for painting a saved copy first: known offline, or a probe got no answer since Wizard last answered.
  L.stalled = () => !!L.stalledAt && L.stalledAt > Math.max(L.at || 0, reachedAt);
  L.downKnown = () => L.offlineKnown() || L.stalled();
  L.onAnswer = fn => { if (typeof fn === 'function') ANSWER_FNS.add(fn); };
  L.savedMessages = id => { const c = tcGet(id, true); if (c && !c.agent && !keepable(id)) return null; return c && Array.isArray(c.rows) ? { rows: c.rows, at: c.at || 0, partial: !!c.partial } : null; };
  // A thread the server answered 404 for is gone: drop its memory and IndexedDB copy so a reopen can't repaint it.
  L.forgetMessages = async id => {
    if (!id) return; TC_WAIT.delete(id); HISTORY_PAGES.delete(id);
    await tcDrop([id]);
  };
  const saving = () => !!navigator.connection?.saveData;
  L.warm = id => {
    const s = L.session(id); if (!s || s.archived || s.optimistic || document.hidden || saving() || INFLIGHT.size >= 2 || INFLIGHT.has(id) || !keepable(id)) return;
    const c = TC.get(id); if (c && c.rev === revOf(s) && !WORKING.has(s.status)) return;
    bgRead(id).catch(() => {});
  };
  // A peek at a held row (wizard-ux issue 3181): the thread's messages without opening it. Joins the background read
  // LIVE.warm started on the press (or starts one) and never claims it, so the thread's own open still reads as today;
  // a read only: nothing here touches thread-seen.
  L.peekMessages = id => id ? bgRead(id) : Promise.resolve(null);
  // Main threads as ever, plus up to PF_AGENTS of the standard agents' (issue 3360: Philosopher's Ready threads had a copy
  // only once opened by hand). 16 + PF_AGENTS + TC_OPENED = TC_MAX, so these reads never evict each other.
  const PF_AGENTS = 8;
  let pfBusy = false, pfAgain = false;
  async function preload() {
    if (pfBusy) { pfAgain = true; return; }
    if (document.hidden || !L.ok || L.cached || L.error || saving()) return;
    if (L.quiet?.(() => setTimeout(preload, 1200))) return; // (after a reload's one repaint, quietBoot)
    pfBusy = true;
    try {
      await tcReady;
      const wanted = (rows, n) => { const g = groupWork(rows); return [...(g.ready || []), ...(g.errors || []), ...(g.working || [])].filter(s => !s.archived && !s.hidden && !s.optimistic && !s.synthetic && keepable(s.id)).slice(0, n); };
      const main = new Set(L.sessions.map(s => s.id)); // an id both lists hold is the main agent's here
      const want = [...wanted(L.sessions, 16), ...wanted(Object.values(L.agentSessions || {}).flat().filter(s => !main.has(s.id) && scopeTrusted(s.id)), PF_AGENTS)];
      for (const s of want) {
        if (document.hidden || saving() || !L.session(s.id)) break;
        if (INFLIGHT.size >= 2 && !INFLIGHT.has(s.id)) continue;
        const c = TC.get(s.id);
        if (c && c.rev === revOf(s)) continue;
        if (c && WORKING.has(s.status) && Date.now() - c.at < 60000) continue;
        try { await bgRead(s.id); } catch (e) {}
        await new Promise(r => setTimeout(r, 120));
      }
    } finally { pfBusy = false; if (pfAgain) { pfAgain = false; setTimeout(preload, 0); } }
  }

  /* ---- Keep chats on this device (wizard-ux issue 3132; switch wizard/keep-chats-offline, off by default) ----
   * Settings › Chats › "Keep chats on this device": Recent (the newest KEEP_RECENT chats) or All. While the switch AND
   * the owner's setting are on, every kept chat is read into the thread cache above (the same IndexedDB store) after
   * each live list read, newest first, only the ones whose messages changed, so it stays current; on any connection
   * (issue 3186), paused by the phone's Data Saver, or off mobile data when the owner picks Wi-Fi only. Pictures (and voice notes, when chosen) of kept chats are saved in Cache Storage
   * (KEEP_MEDIA, the one store the thread cache can't hold: binary files); offline, a kept picture that fails to load is
   * swapped for its saved copy (keepMediaError). A cap (messages plus pictures) drops the oldest chats first. Off (switch
   * or setting): none of this runs; the cache keeps its 40 newest reads as before. */
  const KEEP_TWEAK = 'wizard/keep-chats-offline', KEEP_KEY = 'wos.keep-chats.v1', KEEP_MEDIA = 'wos-chat-keep-v1';
  const KEEP_RECENT = 50, KEEP_CAP = 200e6, KEEP_ONE = 25e6, KEEP_FILE = 15e6;
  const keepSwitch = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(KEEP_TWEAK); } catch (_) { return false; } };
  const keepRead = () => { try { const v = JSON.parse(localStorage.getItem(KEEP_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (_) { return null; } };
  // The owner's choice, only while the switch is on: { on, scope: 'recent'|'all', wifiOnly, voice, savedAt, bytes }.
  // (An older `mobile` key, from when Wi-Fi only was the default, is ignored: every setting saves on mobile data now.)
  const keepPrefs = () => { if (!keepSwitch()) return null; const v = keepRead(); return v && v.on === true ? v : null; };
  const SIZE = new WeakMap(); // kept copy -> [voice?, bytes of its messages + kept media], memory only
  const actOf = id => { const s = L.session(id); return Date.parse(s?.activityAt || s?.lastAssistantAt || s?.lastUserAt || s?.updatedAt || '') || TC.get(id)?.at || 0; };
  // Media of one chat's rows, read by the chat's own attachment parser (WosChat.helm, core/chat-kit.js): images and,
  // if chosen, voice notes. Never raw paths.
  function keepMediaOf(rows, voice) {
    const out = new Map(), helm = window.WosChat?.helm; if (!helm) return out;
    for (const r of rows || []) {
      const text = typeof r?.content === 'string' ? r.content : Array.isArray(r?.content) ? r.content.map(p => p?.text || '').join('\n') : '';
      if (!text.includes('helm_attachments')) continue;
      for (const a of helm(text).attachments || [])
        if (a.bytes <= KEEP_FILE && (a.kind === 'image' || (voice && a.kind === 'audio'))) out.set(a.url, a.bytes);
    }
    return out;
  }
  const sizeOf = (v, K) => {
    const voice = !!K?.voice, hit = SIZE.get(v); if (hit && hit[0] === voice) return hit[1];
    let n = 0; try { n = JSON.stringify(v.rows).length; } catch (_) {}
    for (const b of keepMediaOf(v.rows, voice).values()) n += b;
    SIZE.set(v, [voice, n]); return n;
  };
  // The chats the owner asked to keep, newest first: worked out once per list read (every tcPut asks).
  let wantMemo = null;
  // Standard-privacy agents' chats count too (wizard-ux issue 3185); keepable() leaves private agents' out.
  function keepWant(K) {
    const lists = [L.sessions || [], ...Object.values(L.agentSessions || {})], sizes = lists.map(x => x.length).join(',');
    if (wantMemo && wantMemo.sizes === sizes && wantMemo.lists.every((x, i) => x === lists[i]) && wantMemo.lists.length === lists.length && wantMemo.scope === K.scope) return wantMemo.out;
    const all = lists.flat();
    const list = all.filter(s => s && s.id && !s.optimistic && !s.synthetic && !s.hidden && keepable(s.id))
      .sort((a, b) => actOf(b.id) - actOf(a.id));
    const out = K.scope === 'all' ? list : list.filter(s => !s.archived).slice(0, KEEP_RECENT);
    wantMemo = { lists, sizes, scope: K.scope, out }; return out;
  }
  // What stays: the 40 newest reads (as with the setting off) and every chat asked for, then the cap, oldest chat first.
  function keepEvict(K) {
    const vals = [...TC.values()], recent = tcRecent();
    const want = new Set(keepWant(K).map(s => s.id));
    const stay = new Set(); let sum = 0;
    for (const v of vals.filter(x => recent.has(x.id) || want.has(x.id)).sort((a, b) => actOf(b.id) - actOf(a.id))) {
      sum += sizeOf(v, K); if (sum <= KEEP_CAP) stay.add(v.id);
    }
    return vals.filter(x => !stay.has(x.id)).map(x => x.id);
  }
  // Any connection, unless the phone's Data Saver is on (as saving() above) or the owner picked Wi-Fi only: the browser
  // names the link where it can (Android Chrome); a desktop without connection.type is on its own network.
  const keepNetOk = K => navigator.onLine !== false && !navigator.connection?.saveData && (!K.wifiOnly || navigator.connection?.type !== 'cellular');
  const keepTell = () => { try { window.dispatchEvent(new Event('wos:keep-chats')); } catch (_) {} };
  // The shell worker (sw.js) keeps the shell's own files so Wizard opens offline. The phone page registers it on load
  // (pwa-install.js, offline-session.js); a desktop page only does here, with the setting on, with the same options.
  const KEEP_SW = (() => { try { return new URL('sw.js', document.currentScript?.src || location.href); } catch (_) { return null; } })();
  let keepReg = null;
  // Every file this page fetched, for the hand-over below. The resource timing list stops at 250 entries by default, and
  // a page loads ~330 plus the tweak modules (import(), no element to name them) and the tweak catalog later, so it is
  // raised here (a desktop page) and at the top of pwa-install.js (the phone page). Memory only, nothing is fetched.
  try { performance.setResourceTimingBufferSize(2000); } catch (_) {}
  // The shell files this page needs to start: its scripts, styles and data files (the tweak catalog: without it every
  // switch reads as off offline), named by the page itself; pictures and fonts go in a second hand-over that can't hold
  // the page back. Only the worker's own scope, never sw.js. pwa-install.js hands over this same list after load.
  function keepShellFiles() {
    const scope = new URL('./', KEEP_SW).href, sw = KEEP_SW.href.split('?')[0], need = [], more = [];
    const urls = [...document.scripts].map(x => x.src).concat([...document.querySelectorAll('link[rel~="stylesheet"][href]')].map(x => x.href),
      performance.getEntriesByType('resource').filter(e => !(e.responseStatus >= 400)).map(e => e.name), window.WosExperience?.readFiles?.() || []);
    const all = new Set(urls), stampedToo = new Set([...all].filter(u => /\?v=/.test(u)).map(u => u.split('?')[0]));
    for (const u of all) {
      let x; try { x = new URL(u, location.href); } catch (_) { continue; }
      x.hash = ''; const href = x.href;
      if (!x.search && stampedToo.has(href)) continue; // the update check's own read of a file already listed
      if (!href.startsWith(scope) || href.split('?')[0] === sw || need.includes(href) || more.includes(href)) continue;
      // Data files the shell reads at start live in folders (tweaks/catalog.json, core/*.json); the scope's top-level
      // ones (build.json, my-release.json, installed-apps.json) are read fresh each time and never saved.
      if (/\.(?:m?js|css)$/i.test(x.pathname) || (/\.json$/i.test(x.pathname) && href.slice(scope.length).includes('/'))) need.push(href);
      else if (/\.(?:png|svg|webp|jpe?g|gif|ico|woff2?|ttf|otf)$/i.test(x.pathname)) more.push(href);
    }
    return { need, more };
  }
  // The hand-overs for the worker (sw.js): the page with every file it needs in one, because the worker keeps the page
  // only once that whole list is saved; then the pictures. Also what pwa-install.js sends on every phone visit.
  const shellHandOver = (files = keepShellFiles()) => [[location.href, ...files.need], files.more].filter(x => x.length);
  // True once the worker's shell copy ('wos-shell-v1') holds this page (sw.js commits it under its address without the
  // query, only after every file handed with it is saved) AND every file it needs to start: only then does a reload with
  // no network start. Hands over again every 10 s, with any file loaded since, in case the worker stopped part way.
  async function keepShellSaved(reg) {
    if (typeof caches === 'undefined') return true;
    const key = location.origin + location.pathname;
    let files = { need: [] };
    for (let i = 0; i < 120; i++) {
      if (i % 20 === 0) {
        files = keepShellFiles();
        for (const urls of shellHandOver(files)) reg.active?.postMessage({ type: 'wos-shell-warm', urls });
      }
      try {
        const cache = await caches.open('wos-shell-v1');
        if (await cache.match(key)) { let all = true; for (const f of files.need) if (!await cache.match(f)) { all = false; break; } if (all) return true; }
      } catch (_) { return true; }
      await new Promise(r => setTimeout(r, 500));
    }
    return false;
  }
  const keepShell = () => keepReg || (keepReg = (async () => {
    const SW = navigator.serviceWorker; if (!SW || !KEEP_SW) return true;
    if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r, { once: true }));
    // The phone page registered the worker on load (pwa-install.js); a desktop page has none, so it gets it here.
    const reg = await SW.getRegistration(KEEP_SW.href) || await SW.register(KEEP_SW.href, { scope: new URL('./', KEEP_SW).pathname, updateViaCache: 'none' });
    const ok = await keepShellSaved(reg.active ? reg : await SW.ready); if (!ok) keepReg = null; // not yet: the next run asks again
    return ok;
  })().catch(() => { keepReg = null; return false; }));
  // A kept picture or voice note that can't load (offline): its saved copy takes its place. Only while the setting is on;
  // the copy is read from this device's Cache Storage, never fetched.
  const KEEP_SRC = /^\/wizard\/attachments\/[0-9a-f]{32}$/;
  async function keepMediaError(e) {
    const el = e.target;
    if (!el || !/^(IMG|AUDIO|VIDEO|SOURCE)$/.test(el.tagName || '') || el.dataset?.keptCopy || !keepPrefs() || typeof caches === 'undefined') return;
    let path = ''; try { const u = new URL(el.getAttribute('src') || el.src || '', location.href); path = u.origin === location.origin ? u.pathname : ''; } catch (_) { return; }
    if (!KEEP_SRC.test(path)) return;
    const hit = await (await caches.open(KEEP_MEDIA)).match(path);
    if (!hit) return;
    el.dataset.keptCopy = '1'; el.src = URL.createObjectURL(await hit.blob());
    if (el.tagName === 'SOURCE') el.parentElement?.load?.();
  }
  const KEEP = { busy: false, done: 0, total: 0, error: '', full: false, stopAt: '', again: false };
  async function keepSync(K) {
    // Pictures of every kept chat, and nothing else: anything no kept chat names goes. Returns how many failed.
    if (typeof caches === 'undefined') return 0;
    const want = new Map();
    for (const v of TC.values()) for (const [u, b] of keepMediaOf(v.rows, !!K.voice)) want.set(u, b);
    const cache = await caches.open(KEEP_MEDIA);
    for (const req of await cache.keys()) { const p = new URL(req.url).pathname; if (!want.has(p)) await cache.delete(req); }
    let failed = 0;
    for (const u of want.keys()) {
      if (!keepPrefs() || !keepNetOk(K)) return failed + 1; // stopped part way: not saved yet
      if (await cache.match(u)) continue;
      // A picture that didn't come or didn't fit (quota) is a failure: Settings never says Saved over it.
      try { const r = await fetch(u, { credentials: 'same-origin' }); if (r.ok && r.status === 200) await cache.put(u, r); else failed++; } catch (_) { failed++; }
    }
    return failed;
  }
  async function keepRun() {
    let K = keepPrefs(); if (!K) return;
    if (KEEP.busy) { KEEP.again = true; return; }
    if (!L.ok || L.cached || !keepNetOk(K)) return;
    KEEP.busy = true; KEEP.error = ''; keepTell();
    let failed = 0;
    try {
      await tcReady;
      // Newest first, up to the cap: a chat past it is never read (it would only be dropped again on every list read).
      const want = keepWant(K); let sum = 0;
      KEEP.total = want.length; KEEP.done = 0; KEEP.full = false; keepTell();
      for (const s of want) {
        K = keepPrefs(); if (!K || !keepNetOk(K)) break;
        let c = TC.get(s.id);
        if (!c && KEEP.stopAt === s.id + '|' + revOf(s)) { KEEP.full = true; break; } // the chat that hit the cap last time
        if (!(c && c.rev === revOf(s)) && L.session(s.id)) {
          while (INFLIGHT.size >= 2 && !INFLIGHT.has(s.id)) await new Promise(r => setTimeout(r, 120));
          let ok = true; try { await bgRead(s.id); } catch (e) { failed++; ok = false; }
          c = TC.get(s.id); keepTell();
          if (ok && !c) { KEEP.full = true; KEEP.stopAt = s.id + '|' + revOf(s); break; } // read, then dropped at once: the cap is reached
        }
        KEEP.done++;
        if (c) sum += sizeOf(c, K);
        if (sum >= KEEP_CAP) { KEEP.full = true; break; }
      }
      K = keepPrefs();
      if (K && keepNetOk(K)) {
        // Chats read before the setting was on (the preload's 16 newest, today's 40) count toward the cap too: trim once.
        await tcDrop(keepEvict(K));
        const lost = await keepSync(K).catch(() => 1), shell = await keepShell();
        const vals = [...TC.values()], bytes = vals.reduce((n, v) => n + sizeOf(v, K), 0);
        const now = keepRead(); // the owner may have changed a choice meanwhile: keep theirs
        if (now?.on) { now.bytes = bytes; if (!failed && !lost && shell) now.savedAt = Date.now(); try { localStorage.setItem(KEEP_KEY, JSON.stringify(now)); } catch (_) {} }
        if (failed) KEEP.error = `${failed} chat${failed === 1 ? '' : 's'} couldn’t be saved; trying again later`;
        else if (lost) KEEP.error = `${lost} picture${lost === 1 ? '' : 's'} couldn’t be saved; trying again later`;
        else if (!shell) KEEP.error = 'Wizard’s own files aren’t all saved for offline yet; trying again later';
      }
    } finally { KEEP.busy = false; keepTell(); if (KEEP.again) { KEEP.again = false; setTimeout(keepRun, 0); } }
  }
  L.shellHandOver = () => shellHandOver();
  L.keepChats = {
    switchOn: keepSwitch,
    on: () => !!keepPrefs(),
    status: () => { const K = keepPrefs(); return { ...KEEP, on: !!K, scope: K?.scope || 'recent', wifiOnly: !!K?.wifiOnly, voice: !!K?.voice, savedAt: K?.savedAt || 0, bytes: K?.bytes || 0 }; },
    // Only the owner's tap in Settings writes this (switch on).
    set(patch) {
      if (!keepSwitch()) return;
      const v = { on: false, scope: 'recent', wifiOnly: false, voice: false, savedAt: 0, bytes: 0, ...(keepRead() || {}) };
      delete v.mobile;
      for (const k of ['on', 'wifiOnly', 'voice']) if (typeof patch[k] === 'boolean') v[k] = patch[k];
      if (patch.scope === 'recent' || patch.scope === 'all') v.scope = patch.scope;
      if (('scope' in patch || 'voice' in patch) && v.on) v.savedAt = 0;
      try { localStorage.setItem(KEEP_KEY, JSON.stringify(v)); } catch (_) {}
      KEEP.stopAt = ''; keepTell();
      keepBoot(); // on: media stand-ins and the desktop shell worker; off: what was kept goes
      if (v.on) setTimeout(keepRun, 0);
    },
    run: keepRun,
  };
  // Setting (or switch) off: back to the 40 newest reads, and no pictures kept.
  // Drops these chats from the thread cache, in memory and on disk.
  function tcDrop(ids) {
    for (const k of ids) TC.delete(k);
    if (ids.length) return tcOpen().then(db => { if (db) { const st = db.transaction('t', 'readwrite').objectStore('t'); for (const k of ids) st.delete(k); } }).catch(() => {});
  }
  function keepClear() {
    if (typeof caches !== 'undefined') void caches.delete(KEEP_MEDIA).catch(() => {});
    void tcReady.then(() => { const stay = tcRecent(); return tcDrop([...TC.keys()].filter(k => !stay.has(k))); }).catch(() => {});
  }
  // Tweaks load after this file. Switch and setting on (also offline): kept copies stand in for media that can't load,
  // a desktop page gets the shell worker, and the keeper starts. Either turned off here: what was kept goes (the owner's
  // choice stays, for if the switch comes back).
  let keepBooted = false;
  const keepOnline = () => setTimeout(keepRun, 0);
  const keepBoot = () => {
    const on = !!keepPrefs(); if (on === keepBooted) return;
    keepBooted = on;
    try {
      if (on) { document.addEventListener('error', keepMediaError, true); addEventListener('online', keepOnline); }
      else { document.removeEventListener('error', keepMediaError, true); removeEventListener('online', keepOnline); }
    } catch (_) {}
    if (!on) { keepClear(); return; }
    void keepShell();
    if (L.ok && !L.cached) setTimeout(keepRun, 0);
  };
  try { new MutationObserver(keepBoot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  keepBoot();
  // A switch turned off while Wizard was closed (on another device, a channel change, a release without it): once the
  // switch list has loaded and says it is off (or no longer has it), what was kept goes, as when it is turned off here.
  // Only for an owner whose setting was on; a list that couldn't load, or a switch that is on but failed to load, keeps it.
  if (keepRead()?.on === true && !keepSwitch()) addEventListener('load', async () => {
    const X = window.WosExperience; if (!X?.whenReady) return;
    try { await X.whenReady(); } catch (_) { return; }
    const st = X.state, mine = st.tweaks.find(t => t.id === KEEP_TWEAK);
    if (!st.error && st.tweaks.length && !(mine?.on) && !keepSwitch() && !keepBooted) keepClear();
  }, { once: true });

  /* The channel store (above): feed rows get this device's local state like hydrated Space rows (spaceSessions), and a
   * routed agent's row is pinned to that agent unless the main list already holds the same id. */
  L.chanStore = channelStore({ req, normalize, emit: () => L.emit(), onError: () => window.dispatchEvent(new Event('wos:prefs-error')),
    onRow: (s, agent) => {
      if (agent && !AGENT_OF.has(s.id) && !L.sessions.some(x => x.id === s.id)) AGENT_OF.set(s.id, agent);
      const d = L.deferred[seenKeyOf(s)];
      if (d) { if (d.deferred) { s.deferred = true; s.deferredAt = d.updatedAt; } else s.restoredAt = d.updatedAt; }
      applyLocal(s); return s;
    } });
  L.chanReads = channelReads({ req, emit: () => L.emit() });
  L.chanDaily = channelDaily({ req, emit: () => L.emit(), ticks: () => L.ticks });
  L.agentInbox = agentInbox({ req, emit: () => L.emit(), ticks: () => L.ticks });
  L.sentLog = sentLog({ req, emit: () => L.emit(), ticks: () => L.ticks }); // the Sent tab (wizard-ux issue 1778)
  try { addEventListener('focus', () => { L.chanStore.fresh(); L.chanReads.fresh(); }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { L.chanStore.fresh(); L.chanReads.fresh(); } }); } catch (e) {}
  // The change number moved (wizard-ux issue 2332): the lazy reads of the parts that moved go stale now, and one list
  // read repaints everything in the same burst.
  // A read already in flight started before the change: read once more after it.
  const readList = () => {
    if (document.hidden) return;
    if (L.loading) L.loading.finally(() => { if (!document.hidden) L.refresh(); }); else L.refresh();
  };
  LIST_CLOCK?.changes.on(['sessions', 'seen', 'inbox', 'channels'], parts => {
    L.listChangedAt = Date.now(); // freshAt: the list is current again once a read that starts after this lands
    if (parts.includes('inbox')) { L.agentInbox.fresh(); L.sentLog.fresh(); }
    if (parts.includes('channels')) { L.chanStore.fresh(); L.chanReads.fresh(); }
    if (parts.includes('sessions') || parts.includes('channels')) L.chanDaily.fresh();
    readList();
  });
  // The read above can be answered with the box's previous list (the box builds the new one meanwhile), and a run that
  // then works on quietly moves nothing: a chat kept a wait that was long over, in Inbox, for its whole run (issue 3462).
  LIST_CLOCK?.changes.onQuiet?.('sessions', () => readList());

  window.WizLive = L;
  window.__wizLiveInternals = { hasNew, recordFor, merge, fingerprint, normalize };
})();
