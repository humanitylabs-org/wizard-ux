/* Wizard App Store: an app-discovery app that runs in its own Wizard window (or on its own).
 * Listings merge configured catalogs; installation identity joins WAM, canonical shell and Runtipi reads.
 * Get and explicit release changes use this Wizard's owner-authorized App Manager. Back: detail → list → Store root,
 * through the shell's canonical hook (window.__wizardCloseOverlay); standalone it guards its own history. */
import {resolveInstalled, releaseState, preferredRelease, compareApps, isUserApp, architectureReason, mergeConflicts, storeKind, hostAppId} from './store-status.js';
import {routerNeeds, hasNeeds, pending} from './store-router.js';
import {installRelease, followInstall, runningInstall, ownerRequest} from './store-install.js';
import {removalPlan, removeInstalledApp, canRemove, confirmView, forgetRemoved, pendingForgets} from './store-remove.js';
import {githubStatus, githubStart, githubSignOut, githubSheet, normalizeStatus, shouldPoll} from './store-github.js';
await window.WosAppSetup.ready;
const Setup = window.WosAppSetup;
import {sourceLabel, installedOnlyApps} from './store-source.js';
import {parseInstallLink, installShareLink} from './install-link.js';
import {getBuild, buildOperation, buildSheet, failReason, askText, place, CHANGED} from './store-build.js';
import {adoptAppearance} from './store-appearance.js';
import {renderInstallResult, successMessage} from './store-install-result.js';
import {nudgeDue, nudgeHtml, nudgeStatus, personalApp, providerWord, withStandard} from './store-private-nudge.js';
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DATA = '../store-data/';
  const framed = window.top !== window;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KINDS = [
    { id: 'apps', type: 'view', one: 'App', many: 'Apps', blurb: 'Things you open and use' },
    { id: 'agent-apps', type: 'service', one: 'Agent app', many: 'Agent apps', blurb: 'New skills for your agent' },
    { id: 'agents', type: 'agent', one: 'Agent', many: 'Agents', blurb: 'The minds that run Wizard' },
    { id: 'connections', type: 'external', one: 'Connector', many: 'Connectors', blurb: 'Accounts your agents can use' },
  ];
  const KIND_OF = Object.fromEntries(KINDS.map(k => [k.id, k]));
  const kindOf = a => KIND_OF[storeKind(a)];
  // Four quiet entry points; category lists and app details retain their existing layout.
  const KIND_ICONS = {
    apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    'agent-apps': '<path d="m14 3-9 11h7l-2 7 9-11h-7l2-7Z"/>',
    agents: '<rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M8 12h.01M16 12h.01M9 16h6"/>',
    connections: '<path d="m10 13 4-4m-6 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"/>',
  };
  const PALETTE = [['#6b46ff', '#c04dff'], ['#3fe0ff', '#3f6bff'], ['#ff5ccf', '#5c3bff'], ['#4ff0b0', '#2f8cff'], ['#ffbe55', '#ff6b86'], ['#ff8a5c', '#ff5ccf']];
  const hue = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.codePointAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';

  const S = { apps: [], installed: new Map(), complete:false, architecture:'', busy: new Set(), busyAt: new Map(), stack: [], q: '', loaded: false, error: '', sources: [], selections: new Map(), router: new Map(), mcBusy: new Set(), access: new Map(), removing: new Set(), remove: null, starting: new Map(), late: new Set(), startT: 0, startN: 0, nudge: new Map(), nudgeT: 0,
    gh: { status: { state: 'unknown' }, loading: false, busy: '', error: '', copied: false, unreachable: false, seq: 0, sawPending: false, pollT: 0 } };
  const key = a => `${a.id}|${a.repo || ''}`;
  const find = id => S.apps.find(a => key(a) === id) || S.apps.find(a => a.id === id) || (S.link?.app && (key(S.link.app) === id || S.link.app.id === id) ? S.link.app : null);
  const selected = a => ({...a, ...preferredRelease(a,S.installed.get(key(a))), ...(a.releases || []).find(r => `${r.source}:${r.commit}` === S.selections.get(key(a))), releases:a.releases, conflict:a.conflict, alpha_badge:a.alpha_badge});
  const provenance = a => sourceLabel(a, S.installed.get(key(a)));
  const chip = (a, installed=true) => { const s=installed?provenance(a):sourceLabel(a); return `<span class="source-chip" data-source="${s.kind}">${s.label}</span>`; };
  // The only conflict marker: a status beside the name (a listing conflict, or an installed copy from another repository).
  const badge = a => chip(a) + (a.conflict || S.installed.get(key(a))?.conflict ? '<span class="conflict-badge">Source conflict</span>' : '');
  try { const config = parent.WizConfig || window.WizConfig; const mark = () => { $('preview').hidden = !config?.isPreview?.(); }; mark(); config?.ready?.then(mark); } catch (_) {}
  try { const skin = parent.document.documentElement.dataset.skin; if (skin) document.documentElement.dataset.skin = skin; } catch (_) {}

  /* ---------------- data ---------------- */
  // Every listing is rebuilt from typed, bounded fields: the public index is untrusted input.
  const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
  const txt = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const ids = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && ID.test(x)).slice(0, 24) : []);
  const words = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.length <= 40).slice(0, 24) : []);
  function clean(a) {
    if (!a || typeof a !== 'object' || !ID.test(a.id || '')) return null;
    return { id: a.id, name: txt(a.name, 60) || a.id, summary: txt(a.summary, 280), publisher: txt(a.publisher, 60), version: txt(a.version, 40),
      type: ['view', 'service', 'agent', 'external'].includes(a.type) ? a.type : 'service', has_view: a.has_view === true, category: txt(a.category, 24), logo: typeof a.logo === 'string' && /^https:\/\//.test(a.logo),
      url: txt(a.url, 250), repo: txt(a.repo, 201), source: ID.test(a.source || '') ? a.source : 'standard', source_name: txt(a.source_name,60), channel: a.channel === 'alpha' ? 'alpha' : 'standard', commit: /^[a-fA-F0-9]{40}$/.test(a.commit || '') ? a.commit : '', release_notes: txt(a.release_notes,2000),
      releases: Array.isArray(a.releases) ? a.releases.slice(0,16).map(r => clean({...r,releases:null})).filter(Boolean) : [],
      alpha_badge: ['Alpha','Alpha available'].includes(a.alpha_badge) ? a.alpha_badge : '', conflict: a.conflict === true, installed_source: txt(a.installed_source,64), installed_commit: txt(a.installed_commit,40), installed_app_id: txt(a.installed_app_id,64), update_available: a.update_available === true,
      installed_only: a.installed_only === true, from:txt(a.from,60), install_link:a.install_link===true, catalog_source:txt(a.catalog_source,64), private: a.private === true, tags: words(a.tags), provides: words(a.provides), uses: ids(a.uses), needs: words(a.needs), architectures: words(a.architectures),
      installs: Number.isSafeInteger(a.installs) && a.installs > 0 ? a.installs : 0, checked_at: Number.isFinite(a.checked_at) ? a.checked_at : 0 };
  }
  const get = p => fetch(DATA + p, { credentials: 'same-origin', cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  async function allApps(force) {
    const apps=[], seen=new Set(); let offset=0, sources=[];
    for (let page=0;page<100;page++) {
      const d=await get(`wizard/v1/index/search?limit=100&offset=${offset}${page===0 ? (force==='fresh' ? '&fresh=1' : force ? '&refresh=1' : '') : ''}`);
      apps.push(...(d.apps || [])); sources=d.sources || [];
      if(d.next_offset == null) return {apps,sources};
      if(!Number.isSafeInteger(d.next_offset) || d.next_offset<=offset || seen.has(d.next_offset)) throw Error('pagination');
      seen.add(d.next_offset); offset=d.next_offset;
    }
    throw Error('catalog_limit');
  }
  /* While WizardOS updates itself (App Manager `_updates` says installing), runtipi, the shell and the apps restart, so
   * the installed snapshot is briefly incomplete: say Wizard is updating instead of "incomplete" / "Status unavailable",
   * offer no Get, Update or Remove, and read everything again by itself once it finishes (wizard-ux#2367). */
  const UPDATING = 'Your Wizard is updating. Back in a minute.';
  // Every 4 s while it updates; otherwise once a minute while the Store is on screen, so an update that starts with the
  // Store already open (Automatic, another device) is noticed too. The shell's own news (wos:os-update) asks at once.
  const UPDATE_POLL = 4000, IDLE_POLL = 60e3, UPDATE_GIVE_UP = 30 * 60e3;
  // true / false from the App Manager; null when it can't be read (an older App Manager, or one that is restarting).
  async function osUpdating() {
    try {
      const r = await ownerRequest('store-install/_updates');
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      return d && typeof d === 'object' && 'installing' in d ? d.installing === true : null;
    } catch (_) { return null; }
  }
  function sawUpdate(now) {
    if (now === true) { S.updating = true; S.updatingSeen = Date.now(); }
    // Unreadable mid-update (the App Manager restarts too): keep saying so for a while, never "incomplete".
    else if (now === false || !S.updating || Date.now() - S.updatingSeen > UPDATE_GIVE_UP) S.updating = false;
    clearTimeout(S.updateT); S.updateT = setTimeout(watchUpdate, S.updating ? UPDATE_POLL : IDLE_POLL);
  }
  async function watchUpdate() {
    clearTimeout(S.updateT); S.updateT = 0;
    if (document.hidden || !S.loaded) { S.updateT = setTimeout(watchUpdate, S.updating ? UPDATE_POLL : IDLE_POLL); return; }
    const was = S.updating; sawUpdate(await osUpdating());
    if (was && !S.updating) load(true);   // finished: read the catalog and the installed apps again
    else if (!was && S.updating) {
      // Started while the Store was open: an open removal review closes (nothing may be removed mid-update).
      if (top() === 'sheet' && String(S.stack.at(-1).arg).startsWith('@remove:')) pop();
      refresh();
    }
  }
  /* Refresh shows it registered in the same frame (Checking…, busy) and, when a tapped refresh still ends incomplete,
   * the banner says plainly what didn't answer and when, never "Refresh" again; a second failure in a row points to the
   * Troubleshooter (wizard-ux#2369). A complete read starts the count over. */
  const WHO = { shell: 'the Wizard Agent Service', wam: 'the App Manager', runtipi: 'Runtipi, which runs your apps', data: 'the App Store’s data service' };
  function checking(on) {
    S.loading = Math.max(0, (S.loading || 0) + (on ? 1 : -1));
    const b = $('refresh'), busy = S.loading > 0;
    b.disabled = busy; b.textContent = busy ? 'Checking…' : 'Refresh';
    if (busy) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
  }
  function incompleteWords() {
    if (S.checkingAgain) return 'Checking again…';
    if (!S.refreshFails) return 'Installed status is incomplete. Refresh before requesting a release change.';
    const who = [...new Set(S.missing || [])].map(k => WHO[k]).filter(Boolean);
    const time = new Date(S.triedAt || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const said = `Still can’t read which apps are running (${who.length ? who.join(' and ') : 'part of your Wizard'} didn’t answer). Tried at ${time}.`;
    return S.refreshFails > 1 ? `${said} Open the Troubleshooter from your apps to find out why.` : said;
  }
  async function load(force=false, tapped=false) {
    checking(true);
    if (tapped && !S.complete && S.loaded) { S.checkingAgain = true; paint(); }
    let idx, inst, registry, upd;
    try { [idx, inst, registry, upd] = await Promise.allSettled([allApps(force), get('api/apps/installed'), get('wizard/v1/installed-apps'), osUpdating()]); }
    finally { checking(false); S.checkingAgain = false; }
    sawUpdate(upd.status === 'fulfilled' ? upd.value : null);
    // Keep the raw catalog: merged rows drop per-repository details, so an outage must reuse the last raw read.
    if(force && idx.status==='fulfilled') S.freshAt=Date.now();
    const catalog=idx.status==='fulfilled'?(S.catalog=idx.value):(S.catalog||{apps:S.apps,sources:S.sources});
    S.error=idx.status==='fulfilled'?'':'The App Index isn’t reachable right now.'; S.sources=catalog.sources;
    S.apps = (Array.isArray(catalog.apps) ? catalog.apps : []).map(clean).filter(Boolean).filter(isUserApp).sort(compareApps);
    S.installed.clear();
    const snapshot=registry.status==='fulfilled' ? registry.value : {wam:[],shell:[],complete:false}; S.snapshot=snapshot;
    S.apps.push(...installedOnlyApps(S.apps,snapshot.wam || []).map(clean).filter(Boolean).filter(isUserApp));
    S.architecture=['amd64','arm64'].includes(snapshot.architecture) ? snapshot.architecture : '';
    const runtipi=inst.status==='fulfilled' && Array.isArray(inst.value.installed) ? inst.value.installed : []; S.runtipi=runtipi;
    // One entry per app ID: same-ID rows from different repositories merge, keeping the exactly installed one.
    const proved=new Map(S.apps.map(a=>[a,resolveInstalled(a,snapshot,runtipi)]));
    S.apps=mergeConflicts(S.apps,a=>proved.get(a)).sort(compareApps);
    S.complete=snapshot.complete===true && Array.isArray(snapshot.wam) && Array.isArray(snapshot.shell) && inst.status==='fulfilled' && Array.isArray(inst.value.installed);
    S.missing=[...(registry.status==='fulfilled' ? (Array.isArray(snapshot.unavailable) ? snapshot.unavailable : []) : ['data']), ...(inst.status==='fulfilled' && Array.isArray(inst.value.installed) ? [] : ['runtipi'])];
    if (S.complete) S.refreshFails = 0; else if (tapped && !S.updating) { S.refreshFails = (S.refreshFails || 0) + 1; S.triedAt = Date.now(); }
    // A removal whose data on this device could not be deleted then: try again, only while the app is still gone.
    if (S.complete) for (const id of pendingForgets()) if (readback(id) === 'gone') forgetRemoved(id, {retry: true});
    for (const a of S.apps) {
      const i=resolveInstalled(a,snapshot,runtipi); if(i) S.installed.set(key(a),i);
      // Never silently substitute a removed explicit release after Refresh.
      if(S.selections.has(key(a)) && !a.releases.some(r=>`${r.source}:${r.commit}`===S.selections.get(key(a)))) S.selections.set(key(a),'unavailable');
    }
    // A removed app forgets its open wait, so a later reinstall waits afresh (issue 1652).
    const live = new Set([...S.installed.values()].map(i => i?.id).filter(Boolean));
    for (const id of [...S.starting.keys()]) if (!live.has(id)) S.starting.delete(id);
    for (const id of [...S.late]) if (!live.has(id)) S.late.delete(id);
    // First-run shell discovery can finish after the Store's own reads.
    try { if(framed) await parent.WizCore?.appsLoaded?.(); } catch (_) {}
    S.loaded = true; paint(); resumeInstalls();
    if(top()==='detail') showDetail(S.stack.at(-1).arg);
    else if(top()==='list') openKind(S.stack.at(-1).arg,true);
    else if(top()==='search') search(S.q);
    else if(top()==='sheet') showSheet(S.stack.at(-1).arg);
    // ?kind=apps|agent-apps|agents|connections: the launcher's "+ Get ..." tiles open that section.
    const reqKind = new URLSearchParams(location.search).get('kind');
    if (reqKind && !S.stack.length && KINDS.some(k => k.id === reqKind)) openKind(reqKind);
    const initialQuery = new URLSearchParams(location.search).get('q');
    if (initialQuery && !S.stack.length) { $('q').value = initialQuery; search(initialQuery); }
    const requested = new URLSearchParams(location.search).get('app');
    if (requested && !S.stack.length && S.apps.some(a => a.id === requested)) {
      const a=find(requested), source=new URLSearchParams(location.search).get('source'), r=a.releases.find(r=>r.source===source);
      if(r) S.selections.set(key(a),`${r.source}:${r.commit}`);
      openApp(key(a));
    }
  }
  const isInstalled = a => !!S.installed.get(key(a)) && !S.installed.get(key(a)).conflict;
  // A share link pins an exact release: treat it as an explicit selection so a different installed commit offers Switch.
  const status = a => S.selections.get(key(a))==='unavailable' ? 'unknown' : releaseState(a,S.installed.get(key(a)),S.selections.has(key(a)) || !!a.install_link,S.complete);
  // The live shell registry is authoritative. Immediately after installation its refresh can still be in flight,
  // so the same-origin installed-app snapshot is the safe bridge; the host refreshes again before opening.
  const openId = a => S.installed.get(key(a))?.id || '';
  const canOpen = a => { if (!framed) return false; const id=openId(a); try { if (typeof parent.WizCanOpen === 'function' && parent.WizCanOpen(id)) return true; } catch (_) {} return (S.snapshot?.shell || []).some(x => x?.id === id && x.url); };

  // Starting… re-checks the shell's app list with backoff (2 s up to 10 s) for two minutes, then repaints to Open.
  const START_WAIT = 120000, startDelay = n => [2000, 3000, 5000, 8000][n] || 10000;
  function watchOpen(a) {
    const id = openId(a); if (!id || S.starting.has(id)) return;
    S.starting.set(id, { a, at: Date.now() });
    if (!S.startT) { S.startN = 0; S.startT = setTimeout(checkStarting, startDelay(0)); }
  }
  async function checkStarting() {
    S.startT = 0;
    if (!document.hidden) { try { await parent.WizCore?.refreshApps?.(); } catch (_) {} }
    let changed = false;
    for (const [id, w] of S.starting) {
      if (canOpen(w.a)) { S.starting.delete(id); changed = true; }
      else if (Date.now() - w.at > START_WAIT) { S.starting.delete(id); S.late.add(id); changed = true; }
    }
    if (changed && S.loaded) refresh();
    if (S.starting.size && !S.startT) S.startT = setTimeout(checkStarting, startDelay(++S.startN));
  }

  /* ---------------- pieces ---------------- */
  // The App Manager reports only installing / installed, so the bar is indeterminate; the elapsed time shows it is alive.
  const progressText = id => { const t = Math.max(0, Math.floor((Date.now() - (S.busyAt.get(id) || Date.now())) / 1000)); return t < 2 ? 'Installing…' : `Installing… ${t}s`; };
  setInterval(() => { if (S.busy.size) document.querySelectorAll('[data-prog]').forEach(el => { const t = progressText(el.dataset.prog); if (el.textContent !== t) el.textContent = t; }); }, 1000);
  function icon(a, size = 'm') {
    // Catalog pictures are not an alternate identity for already-designed apps.
    // Hosted, reuse the registry-aware renderer; standalone uses the same source.
    let sigils = window.WizSigil;
    try { if (framed && parent.WizSigil) sigils = parent.WizSigil; } catch (_) {}
    const identity = { id: openId(a) || a.id, name: a.name };
    const mark = sigils?.of(identity);
    if (mark && ((mark.glyph && !mark.guessed) || mark.img || Object.prototype.hasOwnProperty.call(sigils.brand, identity.id) || !a.logo)) return sigils.box('span', `ic ic-${size}`, identity);
    const [c1, c2] = hue(a.id);
    const letter = esc((a.name || a.id).trim().charAt(0).toUpperCase());
    const img = a.logo ? `<img src="${DATA}logo/${esc(a.id)}" alt="" loading="lazy" decoding="async">` : '';
    return `<span class="ic ic-${size}" style="--c1:${c1};--c2:${c2}"><b>${letter}</b>${img}</span>`;
  }
  function action(a, cls = '') {
    const state=status(a);
    if (S.busy.has(a.id)) return `<span class="get wait ${cls}" data-installing role="status" aria-live="polite"><span class="prog-bar" aria-hidden="true"></span><span class="prog-tx" data-prog="${esc(a.id)}">${progressText(a.id)}</span></span>`;
    if (S.removing?.has(a.id)) return `<span class="get wait ${cls}" aria-live="polite">Removing…</span>`;
    // A source conflict is shown by the "Source conflict" badge beside the name; nothing here pretends to resolve it.
    if(state==='conflict') return '';
    // WizardOS is updating: an app that opens still opens; nothing else is offered until it finishes (wizard-ux#2367).
    if (S.updating && !(isInstalled(a) && canOpen(a))) return `<span class="get wait ${cls}" data-updating role="status" aria-label="${esc(UPDATING)}">Updating…</span>`;
    if(state==='unknown') return `<span class="get wait ${cls}" aria-label="Status unavailable">Status unavailable</span>`;
    if(['get','switch','update'].includes(state) && architectureReason(a,S.architecture)) return `<span class="get wait ${cls}" title="${esc(architectureReason(a,S.architecture))}">${S.architecture ? 'Not compatible' : 'Compatibility unavailable'}</span>`;
    if(state==='switch' || state==='update') return `<button class="get upd ${cls}" data-get="${esc(key(a))}">${state==='update'?'Update':'Switch release'}</button>`;
    if (isInstalled(a) && canOpen(a)) return `<button class="get open ${cls}" data-open="${esc(openId(a))}">Open</button>`;
    // An app with its own window that the shell can't open yet is still starting (issue 1652): say so and keep
    // checking until it opens; past the wait, offer Open anyway (the tap reads the shell's list again first).
    if (isInstalled(a) && framed && kindOf(a)?.id === 'apps') return S.late.has(openId(a)) ? `<button class="get open ${cls}" data-open="${esc(openId(a))}">Open</button>`
      : (watchOpen(a), `<span class="get wait ${cls}" data-starting="${esc(openId(a))}" role="status" aria-live="polite">Starting…</span>`);
    if (isInstalled(a)) return `<span class="get have ${cls}" aria-label="Installed">✓ Installed</span>`;
    return `<button class="get ${cls}" data-get="${esc(key(a))}">Get</button>`;
  }
  const row = base => {const a=selected(base); return `<div class="row" data-app="${esc(key(a))}" role="button" tabindex="0">${icon(a)}<span class="tx"><b>${esc(a.name)}</b>${badge(a)}<small>${esc(kindOf(a).one)} · ${esc(a.summary)}</small></span>${action(a)}</div>`;};

  /* ---------------- screens ---------------- */
  function paint() {
    $('kinds').innerHTML = KINDS.map(k => `<button type="button" class="kind" data-kind="${k.id}"${!S.loaded || (S.error && !S.apps.length) ? ' disabled' : ''}>
      <svg class="kind-icon" viewBox="0 0 24 24" aria-hidden="true">${KIND_ICONS[k.id]}</svg>
      <span class="kind-copy"><b>${esc(k.many)}</b><small>${esc(k.blurb)}</small></span>
      <span class="kind-go" aria-hidden="true">›</span></button>`).join('');
    $('browse-status').hidden = S.loaded && !S.error;
    $('browse-status').textContent = S.error || 'Loading the App Index…';
    const stale=S.sources.filter(s=>s.stale);
    $('source-status').hidden=!stale.length && S.complete && !S.updating;
    $('source-status').textContent=S.updating ? UPDATING : [...stale.map(s=>`${txt(s.name,60)} unavailable — showing last valid data where available.`),...(!S.complete && S.loaded?[incompleteWords()]:[])].join(' ');
  }

  function showList(title, list, sub = '') {
    $('results').innerHTML = `<div class="list-head"><button class="back" data-back aria-label="Back">‹</button><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div>
      ${list.length ? `<div class="rows">${list.map(row).join('')}</div>` : `<p class="empty">Nothing matches “${esc(S.q)}”. Try another word.</p>`}`;
  }
  function search(q) {
    S.q = q.trim(); const n = S.q.toLowerCase();
    if (!n) { if (top() === 'search') pop(); return; }
    const hits = S.apps.map(a => {
      const hay = [a.name, a.summary, a.publisher, ...(a.tags || []), ...(a.provides || []), kindOf(a).one].join(' ').toLowerCase();
      const s = a.name.toLowerCase().startsWith(n) ? 3 : a.name.toLowerCase().includes(n) ? 2 : hay.includes(n) ? 1 : 0;
      return [s, a];
    }).filter(([s]) => s).sort((x, y) => Number(!!y[1].alpha_badge)-Number(!!x[1].alpha_badge) || y[0]-x[0] || compareApps(x[1],y[1])).map(([, a]) => a);
    if (top() !== 'search') push('search');
    showList('Results', hits, `${hits.length} for “${S.q}”`);
  }

  const removable = a => !S.updating && isInstalled(a) && !S.busy.has(a.id) && canRemove(S.installed.get(key(a)), S.complete);
  // Same-ID listings from different repositories: say which exist and which one is installed. No fake resolve action:
  // replacing an installed app with another repository is not available from the Store yet.
  function sourcesSection(a) {
    const list = a.sources?.length ? a.sources : [{repo:a.repo, version:a.version, publisher:a.publisher}], has = list.some(s => s.installed);
    return `<section class="d-sec"><h3>Sources</h3><p class="d-note">${list.length > 1 ? `${list.length} repositories list an app called ${esc(a.name)}.` : `Another repository also lists an app called ${esc(a.name)}.`}</p>
      <dl class="info src-list">${list.map(s => `<div><dt>${esc(s.repo)}</dt><dd>${s.installed ? '<b>Installed</b>' : esc(s.version ? 'Version ' + s.version : '')}</dd></div>`).join('')}</dl>
      <p class="d-note src-note">${has ? 'Wizard keeps the installed one. Switching to another repository isn’t available here yet.' : 'Installing is blocked while more than one repository uses this ID.'}</p></section>`;
  }
  function showDetail(id) {
    const base=find(id); if(!base) return; const a=selected(base);
    const k = kindOf(a), [c1, c2] = hue(a.id);
    const uses = (a.uses || []).map(u => S.apps.find(x => x.id === u) || { id: u, name: cap(u.replace(/-/g, ' ')) });
    const needs = uses.length ? `<section class="d-sec"><h3>Works with</h3><p class="d-note">${esc(a.name)} uses these. Wizard installs anything missing first.</p><div class="dep">${uses.map(u =>
      `<div class="dep-i" ${S.apps.includes(u) ? `data-app="${esc(u.id)}" role="button" tabindex="0"` : ''}>${icon(u, 's')}<b>${esc(u.name)}</b><small>${isInstalled(u) ? '✓ Installed' : 'Will be added'}</small></div>`).join('')}</div></section>` : '';
    const usedBy = S.apps.filter(x => (x.uses || []).includes(a.id));
    const powers = usedBy.length ? `<section class="d-sec"><h3>Powers</h3><div class="dep">${usedBy.map(u => `<div class="dep-i" data-app="${esc(u.id)}" role="button" tabindex="0">${icon(u, 's')}<b>${esc(u.name)}</b><small>${esc(kindOf(u).one)}</small></div>`).join('')}</div></section>` : '';
    const gives = (a.provides || []).length ? `<section class="d-sec"><h3>Gives your agent</h3><div class="chips">${a.provides.map(p => `<span>${esc(p.replace(/-/g, ' '))}</span>`).join('')}</div></section>` : '';
    const how = { apps: 'Opens in its own Wizard window.', 'agent-apps': 'Runs in the background. Ask your agent to use it — no screen needed.', agents: 'An agent that lives on your Wizard.', connections: 'Connect an account once; every agent can use it.' }[k.id] || '';
    const info = [['Kind', k.one], ['Source', provenance(a).label + (provenance(a).detail ? ' · ' + provenance(a).detail : '')], ['Publisher', a.publisher], ['Version', a.version], ['Commit', a.commit], ['Runs on', (a.architectures || []).join(' · ')], ['Installs', a.installs > 0 ? String(a.installs) : 'New']]
      .filter(([, v]) => v).map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('detail').innerHTML = `<div class="d-hero" style="--c1:${c1};--c2:${c2}"><button class="back" data-back aria-label="Back">‹</button>
        ${icon(a, 'l')}<div class="d-id"><h2>${esc(a.name)}</h2>${badge(a)}<p>${esc(k.one)}${a.publisher ? ` · ${esc(a.publisher)}` : ''}</p>${action(a, 'big')}${removable(a) ? `<button type="button" class="remove-action" data-remove="${esc(key(a))}">Remove app</button>` : ''}${['beta','link','local'].includes(provenance(a).kind) && installShareLink({...a,...S.installed.get(key(a))}) ? `<button type="button" class="share-action" data-share="${esc(key(a))}">Share</button>` : ''}</div></div>
      ${base.releases.length ? `<section class="d-sec"><label class="release-label">Release <select id="release-choice" data-release="${esc(key(base))}">${S.selections.get(key(base))==='unavailable'?'<option selected disabled>Selected release no longer available</option>':''}${base.releases.map(r=>`<option value="${esc(`${r.source}:${r.commit}`)}" ${S.selections.get(key(base))!=='unavailable' && r.source===a.source && r.commit===a.commit?'selected':''}>${sourceLabel(r).label} · ${esc(r.version)} · ${esc(r.source_name)}</option>`).join('')}</select></label><p class="d-note">Beta marks availability, not your installed channel. Open uses your existing app; choosing another release never installs it automatically.</p></section>` : ''}
      ${base.conflict ? sourcesSection(base) : ''}
      <div class="d-stats"><div><b>${esc(k.one)}</b><small>Kind</small></div><div><b>${a.installs > 0 ? a.installs : 'New'}</b><small>Installs</small></div><div><b>${esc((a.version || '—').split(/[-+]/)[0])}</b><small>Version</small></div><div><b>${(a.tags || [])[0] ? esc(cap(a.tags[0])) : '—'}</b><small>Topic</small></div></div>
      <section class="d-sec d-lead"><p class="d-sum">${esc(a.summary)}</p><p class="d-how">${esc(how)}</p></section>
      ${architectureReason(a,S.architecture) ? `<section class="d-sec"><p class="d-note" role="status">${esc(architectureReason(a,S.architecture))}</p></section>` : ''}
      ${(a.needs || []).includes('home-network') ? `<section class="d-sec d-home"><h3>Needs a home network</h3><p class="d-note" role="status">${esc(a.name)} only works when your Wizard runs on a home internet connection. On a cloud server (VPS), it needs a computer at home to route through. Its setup screen explains how.</p></section>` : ''}
      ${needs}${powers}${gives}
      ${modelsSection(a)}
      ${a.release_notes ? `<section class="d-sec"><h3>Release notes</h3><p>${esc(a.release_notes)}</p></section>` : ''}
      ${a.private ? '<section class="d-sec"><h3>Private release</h3><p>The App Manager uses this Wizard’s existing repository and release access. Your selected source and exact commit are checked before installation.</p></section>' : ''}
      <section class="d-sec"><h3>Information</h3><dl class="info">${info}</dl>${a.url && /^https:\/\/github\.com\//.test(a.url) ? `<a class="src" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">View source on GitHub ↗</a>` : ''}</section>`;
    window.scrollTo(0, 0);
  }

  /* ---------------- Connection Router: install sheet and "Models and connections" ---------------- */
  // Keyed by the installed registry id (what the Router knows); refetched when stale, after approvals and on return.
  const routerId = a => S.installed.get(key(a))?.id || a.id;
  const rctx = () => ({ esc, storeApps: S.apps, busy: S.mcBusy, isInstalled });
  function needsFor(id, force) {
    const c = S.router.get(id);
    if (c?.loading || (!force && c && Date.now() - c.at < 15000)) return c;
    const entry = { ...(c || {}), loading: true, at: Date.now() }; S.router.set(id, entry);
    routerNeeds(id).then(r => { S.router.set(id, { ...r, at: Date.now() }); refresh(); });
    return entry;
  }
  function modelsSection(a) {
    if (!isInstalled(a)) return '';
    const c = needsFor(routerId(a));
    if (!c?.data) return '';
    if (!hasNeeds(c.data)) return '';
    return `<section class="d-sec mc" data-mc-app="${esc(routerId(a))}"><h3>Models and connections</h3>
      <div class="mc-list">${Setup.html(routerId(a), c.data, rctx())}</div>${Setup.controls(routerId(a), c.data, { ...rctx(), name: a.name, store: true })}</section>`;
  }
  function showSheet(k) {
    $('sheet').classList.toggle('gh-sheet', k === '@github');
    if (k === '@github') return showGithubSheet();
    if (k === '@link') return showLinkSheet();
    if (k.startsWith('@remove:')) return showRemoveSheet();
    $('sheet').setAttribute('aria-label','Models and connections');
    const base = find(k); if (!base) return; const a = selected(base), id = routerId(a), c = S.router.get(id);
    const left = pending(c?.data);
    // An app that declares personal data on a Wizard with no private agent (issue 1802): the card recommends private AI,
    // with a one-tap way to keep the standard agent; after a choice the sheet says which agent has the app.
    // An app with only the personal-data label (wizard-os#929) is already on the standard agent: once the owner chose to
    // keep it there, the card gives way to the status line.
    const access = S.access.get(id), models = hasNeeds(c?.data);
    const nudge = personalApp(access), nst = S.nudge.get(id);
    const privacy = nudge && nudgeDue(access) && nst?.state !== 'standard' ? nudgeHtml({ id, name: a.name, reads: access?.personal_data_reads, provider: stdProvider(), why: privacyPage(), busy: nst?.busy, waiting: nst?.state === 'waiting' }) : '';
    const chosen = nudge && !privacy && nst?.state ? nudgeStatus({ id, name: a.name, provider: stdProvider() }, access) : '';
    // Only a tagged app (no agent can use it yet) hides its connections behind the card; a labelled app keeps them.
    const hides = privacy && access?.privacy === 'private';
    $('sheet').innerHTML = `<div class="list-head"><button class="back" data-back aria-label="Back">‹</button><div><h2>${esc(a.name)} is installed</h2>
      <p>${models || !hides ? (left ? `${left} connection${left === 1 ? '' : 's'} need${left === 1 ? 's' : ''} setup` : 'Every connection is ready') : 'Private app'}</p></div></div>
      <p class="sheet-source">${chip(a)} ${esc(provenance(a).detail)}</p>
      ${privacy}${chosen}${models || !hides ? `<div class="mc-list" data-mc-app="${esc(id)}">${c?.data ? Setup.html(id, c.data, rctx()) + Setup.controls(id, c.data, { ...rctx(), name: a.name, store: true }) : '<p class="empty">Checking connections…</p>'}</div>` : ''}`;
  }
  /* ---------------- Private AI card on the install sheet (issue 1802) ---------------- */
  // The owner's standard AI by its product name, from the shell's model list ('' when unknown: "your standard agent").
  function stdProvider() {
    try {
      const M = framed ? parent.WosModels : window.WosModels;
      if (M && !M.ready && !S.modelsAsked) { S.modelsAsked = true; Promise.resolve(M.load?.()).then(() => refresh(), () => {}); }
      return providerWord(M?.defaultOption?.()?.provider);
    } catch (_) { return ''; }
  }
  // Settings › Privacy's sheets (wizard-ux issue 1801): Why it matters and the switch-over, while they exist here.
  const privacyPage = () => { try { return framed && parent.WosPrivacy?.on?.() === true; } catch (_) { return false; } };
  const sheetApp = () => { const t = S.stack.at(-1), b = t?.t === 'sheet' ? find(t.arg) : null; return b ? routerId(selected(b)) : ''; };
  // Use <provider> for now: the standard agent gets the app, the same write as the app's settings sheet (#58).
  async function nudgeStandard(id) {
    const access = S.access.get(id), want = withStandard(access);
    if (!want || S.nudge.get(id)?.busy) return;
    S.nudge.set(id, { busy: 'standard' }); refresh();
    try {
      const r = await fetch('/wizard/v1/apps/' + encodeURIComponent(id) + '/agents', { method: 'PUT', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agents: want }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(j?.agents)) throw new Error(j?.error || String(r.status));
      S.access.set(id, { ...access, ...j }); S.nudge.set(id, { state: 'standard' });
      try { if (framed) parent.WosAgents?.load?.(true); } catch (_) {}
    } catch (_) { S.nudge.delete(id); toast('<b>Couldn’t save that.</b><span>Try again.</span>'); }
    refresh();
  }
  // Set up private AI: the switch-over sheet when Settings › Privacy has it, else the New private agent flow. The sheet
  // then reads the app's agents again until a private agent has it (or nobody is missing one any more).
  function nudgeSetup(id) {
    S.nudge.set(id, { state: 'waiting', at: Date.now() }); refresh();
    let opened = false;
    try { if (privacyPage()) { parent.WosPrivacy.open('setup'); opened = true; } } catch (_) {}
    if (!opened) { if (framed) parent.postMessage({ type: 'wizard:app-route', id, action: 'new-private-agent' }, location.origin); else toast('<b>Open Wizard to set up private AI.</b>'); }
    clearTimeout(S.nudgeT);
    const tick = async () => {
      S.nudgeT = 0;
      const st = S.nudge.get(id);
      if (st?.state !== 'waiting' || Date.now() - st.at > 15 * 60e3 || sheetApp() !== id) return;
      if (!document.hidden) {
        const v = await appAccess(id);
        if (v && S.nudge.get(id)?.state === 'waiting') {
          const was = JSON.stringify(S.access.get(id)); S.access.set(id, v);
          if (!nudgeDue(v)) { S.nudge.set(id, { state: 'private' }); if (sheetApp() === id) refresh(); return; }
          if (JSON.stringify(v) !== was && sheetApp() === id) refresh();
        }
      }
      S.nudgeT = setTimeout(tick, 2500);
    };
    S.nudgeT = setTimeout(tick, 2500);
  }
  // Link previews share the existing sheet layer, preserving the screen underneath it.
  async function openInstallLink(input) {
    const parsed=parseInstallLink(input), entry={loading:parsed.ok, error:parsed.ok?'':parsed.error, from:parsed.from || ''};
    if (parsed.build) { entry.build={build:parsed.build, sha256:parsed.sha256}; entry.loading=true; }
    S.link=entry; push('sheet','@link'); showLinkSheet(); window.scrollTo(0,0);
    if (!parsed.ok) return;
    if (parsed.build) return openBuild(entry);
    try {
      const q=new URLSearchParams({repo:parsed.repo,...(parsed.commit?{commit:parsed.commit}:{})});
      const r=await fetch(DATA+'wizard/v1/link?'+q,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)}), j=await r.json();
      if (!r.ok) throw Error(typeof j.error === 'string'?j.error:'This app could not be previewed.');
      const app=clean({...j,source:'link',repo:parsed.repo,from:parsed.from,install_link:true});
      if (!app || !app.commit || (parsed.commit && app.commit !== parsed.commit)) throw Error('The preview did not return the selected release.');
      entry.app=app;
      // Prove installed/conflict state for this exact preview, even when it is not in a catalog.
      const i=resolveInstalled(app,S.snapshot || {wam:[],shell:[]},[]); if(i) S.installed.set(key(app),i);
    } catch(err) { entry.error=err.message || 'This app could not be previewed.'; }
    finally { entry.loading=false; if(S.link===entry && top()==='sheet' && S.stack.at(-1).arg==='@link') showLinkSheet(); }
  }
  // An app the owner's agent built (wizard-app-manager issue 997): its own states in the same layer (store-build.js).
  const linkOpen = entry => S.link===entry && top()==='sheet' && S.stack.at(-1).arg==='@link';
  async function openBuild(entry) {
    const {build, sha256} = entry.build;
    // A reload or another device: an install of exactly this build already runs, follow it (no second Install).
    const run = await runningInstall(build);
    if (run?.job.selection?.source === 'build' && run.job.selection.commit === sha256.slice(0, 40)) {
      Object.assign(entry, {loading:false, busy:true, operation:run.job.selection.operation});
      const read = await getBuild(build); Object.assign(entry, read);
      if (linkOpen(entry)) showLinkSheet();
      return finishBuild(entry, followInstall(run.endpoint, run.job, {source:'build', build, sha256, operation:entry.operation}));
    }
    Object.assign(entry, await getBuild(build), {loading:false});
    if (linkOpen(entry)) showLinkSheet();
  }
  function installBuild(entry) {
    const {build, sha256} = entry.build, op = buildOperation(entry.build, entry);
    if (S.updating || !op) return;
    entry.operation = op.operation; entry.busy = true; showLinkSheet();
    const name = entry.info?.name || build;
    if (framed && entry.operation === 'install') try { parent.postMessage({ type: 'wizard:app-installing', id: build, job: build, name, view: true }, location.origin); } catch (_) {}
    finishBuild(entry, installRelease({ id: build, source: 'build', build, sha256, ...op }));
  }
  // The build as it runs now (its own app or the copy next to the Store's), told to the shell around this window too.
  async function readBuild(entry) {
    Object.assign(entry, await getBuild(entry.build.build));
    try { await parent.WizCore?.refreshPreviews?.(); } catch (_) {}
  }
  async function saveBuild(entry) {
    if (entry.saving) return;
    const at = place(entry.info, entry.build.build);
    entry.saving = true; entry.error = ''; showLinkSheet();
    try {
      const r = await ownerRequest('store-install/_previews/' + encodeURIComponent(at.id) + '/save', { method: 'POST', body: {} });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Couldn’t save it (${r.status}).`);
      try { if (framed) parent.postMessage({ type: 'wizard:apps-changed', id: at.id }, location.origin); } catch (_) {}
      await readBuild(entry); await load(true);
      toast(`<b>${esc(at.name)} is in your Apps</b>`);
    } catch (err) { entry.error = err.message || 'Couldn’t save it.'; }
    entry.saving = false; if (linkOpen(entry)) showLinkSheet();
  }
  async function finishBuild(entry, job) {
    const {id, name} = place(entry.info, entry.build.build);
    try {
      const j = await job;
      try { if (framed) parent.postMessage({ type: 'wizard:apps-changed', id }, location.origin); } catch (_) {}
      await load(true);
      entry.busy = false;
      if (entry.operation === 'preview') { await readBuild(entry); if (linkOpen(entry)) showLinkSheet(); return; }   // Save and Open
      if (j.note === 'already current') { const i = entry.info || {}, installed = {sha256: entry.build.sha256}; entry.info = i.copy ? {...i, copy: {...i.copy, installed}} : {...i, installed}; if (linkOpen(entry)) showLinkSheet(); return; }
      if (linkOpen(entry)) pop();
      toast(`<b>${esc(name)} is in your Apps</b>`);
      if (framed) openInShell(id);
    } catch (err) {
      entry.busy = false; const m = err.message || 'Install failed.';
      if (CHANGED.test(m)) entry.stale = true; else entry.failed = m;
      if (linkOpen(entry)) showLinkSheet();
    }
  }
  function askAgent(entry) {
    const id = entry.build.build, text = askText(entry.info?.name || id, id, failReason(entry));
    let ok = false; try { ok = !!parent.WosSkinHost?.textDraft?.(text); } catch (_) {}
    if (ok) pop(); else toast('<b>Open Wizard to ask your agent.</b>');
  }
  function showLinkSheet() {
    const l=S.link || {}, a=l.app, s=a?sourceLabel(a):null;
    $('sheet').setAttribute('aria-label','Install shared app');
    if (l.build) { $('sheet').innerHTML = buildSheet(l.build, l, esc); return; }
    $('sheet').innerHTML=`<div class="list-head"><button class="back" data-back aria-label="Back">‹</button><div><h2>${a?esc(a.name):'Install shared app'}</h2><p>Review before installing</p></div></div>
      ${l.loading?'<p class="mc-lede" role="status">Checking the GitHub app…</p>':''}
      ${l.error?`<div class="link-error" role="alert">${a?'Installation not confirmed:':"This install link isn't valid:"} ${esc(l.error)}</div>`:''}
      ${a?`<section class="d-sec"><p class="sheet-source">${chip(a,false)}</p><p class="d-note">${a.catalog_source?'Also available in the catalog.':'Not in the catalog.'} ${esc(s.detail || 'Shared by a link.')}</p><p class="d-sum">${esc(a.summary)}</p><dl class="info"><div><dt>Repository</dt><dd>${esc(a.repo)}</dd></div><div><dt>Commit</dt><dd>${esc(a.commit)}</dd></div><div><dt>Kind</dt><dd>${esc(kindOf(a).one)}</dd></div></dl><p class="d-note">Only install apps from people you trust. The App Manager checks this exact release before installing.</p></section><div class="mc-done">${S.busy.has(a.id)?'<span class="get wait" role="status">Installing…</span>':['get','update','switch'].includes(status(a))?`<button type="button" class="get big" data-link-install>${status(a)==='get'?'Install':status(a)==='update'?'Update':'Switch to this release'}</button>`:action(a)}</div>`:''}`;
  }

  /* ---------------- Sources: sign in to GitHub so private Beta apps show up (store-github.js) ---------------- */
  const ghOpen = () => top() === 'sheet' && S.stack.at(-1).arg === '@github';
  const ghSig = () => JSON.stringify([S.gh.status, S.gh.loading, S.gh.busy, S.gh.error, S.gh.copied, S.gh.unreachable]);
  function showGithubSheet() {
    $('sheet').classList.add('gh-sheet'); $('sheet').setAttribute('aria-label', 'Sources');
    $('sheet').innerHTML = githubSheet(S.gh, { esc });
    ghPoll();
  }
  // While a code is waiting: ask the App Manager every ~2 s (only on screen, only while visible), repaint only on change.
  function ghPoll() {
    clearTimeout(S.gh.pollT); S.gh.pollT = 0;
    if (!ghOpen() || S.gh.busy || !shouldPoll(S.gh.status, document.hidden)) return;
    S.gh.pollT = setTimeout(async () => { S.gh.pollT = 0; if (document.hidden || !ghOpen()) return; await ghRead(); ghPoll(); }, 2000);
  }
  function ghApply(st) {
    const g = S.gh; g.status = st;
    if (st.state !== 'pending') g.copied = false;
    if (st.state === 'pending') g.sawPending = true;
    // The sign-in just finished: the catalog reads the new credential on refresh, so Beta apps appear without a reload.
    else if (st.state === 'signed_in' && g.sawPending) { g.sawPending = false; load(true); }
    else if (st.state !== 'signed_in') g.sawPending = false;
  }
  async function ghRead() {
    const g = S.gh, at = g.seq, before = ghSig();
    try { const st = await githubStatus(); if (g.seq !== at) return; g.unreachable = false; g.error = ''; ghApply(st); }
    catch (err) {
      if (g.seq !== at) return;
      // A failed first read says so; a failed poll keeps what is shown and tries again.
      if (g.status.state === 'unknown') { g.unreachable = true; g.error = err.status === 404 ? err.message : ''; }
    } finally { if (g.seq === at) { g.loading = false; if (ghOpen() && ghSig() !== before) showGithubSheet(); else ghPoll(); } }
  }
  function openSources() {
    if (ghOpen()) return;
    const g = S.gh; g.error = ''; g.copied = false; g.unreachable = false; g.loading = g.status.state === 'unknown';
    push('sheet', '@github'); showGithubSheet(); window.scrollTo(0, 0);   // paints before any request
    ghRead();
  }
  function ghRetry() { const g = S.gh; g.status = { state: 'unknown' }; g.unreachable = false; g.error = ''; g.loading = true; showGithubSheet(); ghRead(); }
  async function ghStart() {
    const g = S.gh; if (g.busy) return;
    const at = ++g.seq; g.busy = 'start'; g.error = ''; showGithubSheet();   // "Getting your code…" on the tap's own frame
    try { const st = await githubStart(); if (g.seq !== at) return; g.busy = ''; ghApply(st); }
    catch (err) { if (g.seq !== at) return; g.busy = ''; g.error = err.message || 'Couldn’t start GitHub sign-in.'; if (g.status.state === 'unknown') g.status = normalizeStatus({ state: 'signed_out' }); }
    finally { if (g.seq === at) { g.busy = ''; if (ghOpen()) showGithubSheet(); } }
  }
  async function ghSignOut() {
    const g = S.gh; if (g.busy || g.status.state !== 'signed_in' || g.status.source === 'env') return;
    const prev = g.status, at = ++g.seq;
    g.status = normalizeStatus({ state: 'signed_out' }); g.busy = 'signout'; g.error = ''; g.sawPending = false; showGithubSheet();   // paint first
    try { const st = await githubSignOut(); if (g.seq !== at) return; g.busy = ''; ghApply(st); if (st.state === 'signed_out') load(true); }
    catch (err) { if (g.seq !== at) return; g.busy = ''; g.status = prev; toast('<b>Couldn’t sign out.</b><span>Try again.</span>'); }
    finally { if (g.seq === at) { g.busy = ''; if (ghOpen()) showGithubSheet(); } }
  }
  async function ghCopy() {
    const g = S.gh, code = g.status.user_code; if (!code) return;
    g.copied = true; showGithubSheet();
    try { await navigator.clipboard.writeText(code); }
    catch (_) {
      g.copied = false; showGithubSheet();
      const el = $('sheet').querySelector('[data-gh-code]'); if (el) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      toast('<b>Press and hold the code to copy it.</b>');
    }
  }
  const ghWake = () => { if (ghOpen() && S.gh.status.state === 'pending' && !document.hidden) { ghRead(); ghPoll(); } };
  document.addEventListener('visibilitychange', ghWake); addEventListener('focus', ghWake);

  /* ---------------- Remove app: review on the Store's sheet layer, one exact request, readback, then leave ---------------- */
  function showRemoveSheet() {
    const r = S.remove || {}, base = find(r.key), a = base ? selected(base) : {name:r.name};
    $('sheet').setAttribute('aria-label', 'Remove app');
    $('sheet').innerHTML = confirmView(r.plan, {name: a.name || r.name, installed: r.installed}, {esc, loading: r.loading, error: r.error, busy: S.removing.has(r.id)});
  }
  async function openRemove(k) {
    const base = find(k); if (!base) return; const a = selected(base), installed = S.installed.get(key(base));
    if (!removable(a) || !installed) return;
    const r = S.remove = {key: k, from: top() === 'detail' ? S.stack.at(-1).arg : null, id: installed.id, name: a.name, installed: {repo: installed.repo, commit: installed.commit || ''}, loading: true};
    push('sheet', '@remove:' + r.key); showRemoveSheet(); window.scrollTo(0, 0);
    $('sheet').querySelector('[data-back]')?.focus({preventScroll: true});   // keyboard starts on the safe way out
    try { r.plan = await removalPlan(r.id); } catch (err) { r.error = err.message; }
    finally { r.loading = false; if (onReview(r)) { showRemoveSheet(); ($('sheet').querySelector('.rm-cancel') || $('sheet').querySelector('[data-back]'))?.focus({preventScroll: true}); } }
  }
  const onReview = r => S.remove === r && top() === 'sheet' && S.stack.at(-1).arg === '@remove:' + r.key;
  // Readback after a fresh load: 'gone' only when complete App Manager and Runtipi lists both lack this app id.
  const readback = id => !S.complete ? 'unknown' : (S.snapshot?.wam || []).some(i => i.id === id || i.app_id === id) || (S.runtipi || []).some(i => i.info?.id === id) ? 'present' : 'gone';
  async function confirmRemove() {
    const r = S.remove; if (S.updating || !r?.plan || S.removing.has(r.id) || S.busy.has(r.id)) return;
    const sheet = '@remove:' + r.key;
    S.removing.add(r.id); r.error = ''; showRemoveSheet(); refresh();
    let gone = false;
    try {
      await removeInstalledApp(r.plan);
      gone = true;
    } catch (err) { r.error = err.message || 'Not removed.'; if (!err.unknown) { S.removing.delete(r.id); if (onReview(r)) showRemoveSheet(); refresh(); return; } }
    try { if (framed) parent.postMessage({ type: 'wizard:apps-changed', id: r.id }, location.origin); } catch (_) {}
    await load(true);
    S.removing.delete(r.id);
    const now = readback(r.id);
    // Removed needs both: the App Manager's receipt for this identity AND a readback without the app.
    if (now !== 'gone' || !gone) {
      r.error = now === 'unknown' ? 'Wizard couldn’t confirm the removal. Refresh to check.' : now === 'present' && gone ? `Removal finished, but Wizard still lists ${r.name}. Refresh to check.` : r.error;
      refresh(); return;
    }
    // Gone for sure: its data the shell kept on this device for its sandboxed windows goes with it.
    const clean = await forgetRemoved(r.id);
    // Finishing action: leave the review and the removed app's page in one go, back to where the owner came from.
    if (top() === 'sheet' && S.stack.at(-1).arg === sheet) pop();
    if (top() === 'detail' && S.stack.at(-1).arg === r.from) pop();
    if (S.remove === r) S.remove = null;
    refresh();   // the list/search underneath repaints from the readback (Get, or gone)
    toast(clean ? `<b>${esc(r.name)} removed</b>` : `<b>${esc(r.name)} removed</b> · some of its data on this device is deleted next time you open the Store`);
  }
  async function shareApp(base) {
    if(!base) return;
    const a={...selected(base),...S.installed.get(key(base))}, url=installShareLink(a); if(!url) return;
    try {
      const share=framed ? parent.WosChat?.sharePayload : window.WosChat?.sharePayload;
      if(share) await share({title:base.name,text:url});
      else if(navigator.share) await navigator.share({title:base.name,text:url});
      else { await navigator.clipboard.writeText(url); toast('<b>Install link copied</b>'); }
    } catch(err) { if(err.name!=='AbortError') toast('<b>Couldn’t share this link.</b>'); }
  }
  async function setupAction(btn) {
    const app = btn.closest('[data-mc-app]')?.dataset.mcApp;
    const data = S.router.get(app)?.data; if (!app || !data || S.mcBusy.has(app)) return;
    S.mcBusy.add(app); btn.disabled = true;
    try {
      await Setup.action(btn, { app, data, ...rctx(),
        recheck: async () => { const r = await routerNeeds(app); S.router.set(app, { ...r, at: Date.now() }); refresh(); },
        openStore: slot => { $('q').value = slot; typed(slot); },
        installProvider: a => install(selected(a), { setup: true }),
        openProvider: id => { if (framed) parent.postMessage({ type: 'wizard:open-app', id }, location.origin); else toast('<b>Open this provider from Apps, then return here.</b>'); }
      });
    } catch (err) { toast('<b>Couldn’t finish setup. Try again.</b>'); }
    finally { S.mcBusy.delete(app); if (btn.isConnected) btn.disabled = false; }
  }
  // Coming back from a provider's connection app: re-read what the Router sees.
  const recheck = () => { if (document.hidden) return; const t = S.stack.at(-1); if (!t || !['sheet', 'detail'].includes(t.t)) return;
    const b = find(t.arg); if (b && (t.t === 'sheet' || isInstalled(selected(b)))) needsFor(routerId(selected(b)), true); };
  document.addEventListener('visibilitychange', recheck); addEventListener('focus', recheck);

  /* ---------------- navigation stack: discover → list/search → detail → install sheet ---------------- */
  const scrolls = [];
  const top = () => S.stack[S.stack.length - 1]?.t;
  function render() {
    const t = top();
    $('discover').hidden = !!t; $('results').hidden = !(t === 'list' || t === 'search'); $('detail').hidden = t !== 'detail'; $('sheet').hidden = t !== 'sheet';
  }
  function push(t, arg) { scrolls.push(window.scrollY); S.stack.push({ t, arg }); render(); }
  function pop() {
    if (Setup.back()) return true;
    if (!S.stack.length) return false;
    const was = S.stack.pop(); render();
    if (was.t === 'sheet' && was.arg === '@github') { clearTimeout(S.gh.pollT); S.gh.pollT = 0; S.gh.copied = false; $('sheet').classList.remove('gh-sheet'); }
    if (was.t === 'search') { $('q').value = ''; S.q = ''; }
    const under = S.stack[S.stack.length - 1];
    if (under?.t === 'detail') showDetail(under.arg); else if (under?.t === 'list') openKind(under.arg, true); else if (under?.t === 'search') search(S.q); else if (under?.t === 'sheet') showSheet(under.arg);
    // Leaving the removal review returns keyboard focus to the action that opened it.
    if (was.t === 'sheet' && String(was.arg).startsWith('@remove:') && under?.t === 'detail') $('detail').querySelector('[data-remove]')?.focus({preventScroll: true});
    const y = scrolls.pop() || 0; requestAnimationFrame(() => window.scrollTo(0, y));
    return true;
  }
  function openKind(id, keep) {
    const tag = id.startsWith('tag:') ? id.slice(4) : null; const k = KINDS.find(x => x.id === id);
    const list = tag ? S.apps.filter(a => (a.tags || []).includes(tag)) : S.apps.filter(a => kindOf(a) === k);
    if (!keep) push('list', id);
    showList(tag ? cap(tag) : k.many, list, tag ? `${list.length} app${list.length === 1 ? '' : 's'}` : k.blurb);
    if (!keep) window.scrollTo(0, 0);
  }
  function openApp(id) { push('detail', id); showDetail(id); }
  // Repaint whatever screen is showing (buttons change while an install runs) without touching history or scroll.
  function refresh() {
    const t = S.stack[S.stack.length - 1], y = window.scrollY;
    paint();
    if (t?.t === 'detail') showDetail(t.arg); else if (t?.t === 'list') openKind(t.arg, true); else if (t?.t === 'search') search(S.q); else if (t?.t === 'sheet') showSheet(t.arg);
    requestAnimationFrame(() => window.scrollTo(0, y));
  }

  let toastT = 0;
  function toast(html, duration=3600) { const t = $('toast'); t.innerHTML = html; t.hidden = false; requestAnimationFrame(() => t.classList.add('on')); clearTimeout(toastT); toastT = setTimeout(() => { t.classList.remove('on'); setTimeout(() => { if(!t.classList.contains('on')) t.hidden = true; }, 250); }, duration); }

  // Which agents can use an installed app (#58), plus its optional privacy tag. Null when unknown.
  async function appAccess(id) {
    try { const r = await fetch('/wizard/v1/apps/' + encodeURIComponent(id) + '/agents', { credentials: 'same-origin', cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (_) { return null; }
  }
  async function install(a, options = {}) {
    if (!a || S.updating || architectureReason(a,S.architecture) || S.busy.has(a.id) || S.removing.has(a.id) || !['get','update','switch'].includes(status(a))) return;
    const operation = status(a)==='get'?'install':status(a);
    if(a.install_link && S.link) S.link.error='';
    S.busy.add(a.id); S.busyAt.set(a.id, Date.now());
    for (const id of new Set([a.id, openId(a)])) { S.starting.delete(id); S.late.delete(id); }   // a new install waits afresh
    refresh();
    // The shell shows a Get in progress in its Apps column and follows the job itself, so the Store can be closed
    // (wizard-os#682).
    if (framed && operation === 'install') try { parent.postMessage({ type: 'wizard:app-installing', id: hostAppId(a), job: a.id, name: a.name, view: kindOf(a)?.id === 'apps' }, location.origin); } catch (_) {}
    const say = (m, ok=false) => toast(renderInstallResult({ name: a.name, message: m, ok }));
    try {
      await installRelease({ ...a, operation });
      try { if (framed) parent.postMessage({ type: 'wizard:apps-changed', id: a.id }, location.origin); } catch (_) {}
      await load(true);
      const actual=S.installed.get(key(a));
      if(!actual || actual.conflict || actual.repo!==a.repo || actual.commit!==a.commit) throw new Error('Installation finished, but the selected release is not registered yet. Refresh to check.');
      if (options.setup) return true;
      // The Router reads the app's declaration once it is registered; any needs open the install sheet.
      const id = routerId(a), [need, access] = await Promise.all([routerNeeds(id), appAccess(id)]); S.router.set(id, { ...need, at: Date.now() });
      if (access) S.access.set(id, access);
      // An app that declares personal data with its label only (wizard-os#929) also opens the sheet, so the card can
      // recommend private AI.
      if (hasNeeds(need.data) || access?.needs_private_agent || nudgeDue(access)) { if (top() !== 'sheet') push('sheet', key(a)); else S.stack.at(-1).arg=key(a); showSheet(key(a)); window.scrollTo(0, 0); }
      else {
        say(successMessage(access), true);
        // Asked from the Orb / Apps views' "Get more" (?open=1): open it at once, in place of this Store window.
        if (framed && new URLSearchParams(location.search).get('open') === '1' && openId(a)) parent.postMessage({ type: 'wizard:open-app', id: openId(a), name: a.name, replace: true }, location.origin);
      }
    } catch (err) { if(a.install_link && S.link) S.link.error=err.message || 'Install failed.'; say(err.message || 'Install failed.'); }
    finally { S.busy.delete(a.id); S.busyAt.delete(a.id); refresh(); }
  }
  // A reload while an install/update runs (issue 1481): ask the App Manager for the job of every row that would offer
  // Update/Switch or whose Runtipi status is in-between (store_start.TRANSITIONAL + restarting), and follow a running
  // one to its end without posting again. Each job is followed once; nothing opens when it ends.
  const MIDWAY = /^(installing|updating|backing_up|restoring|starting|stopping|resetting|uninstalling|restarting)$/;
  const resumed = new Set();
  function resumeInstalls() {
    for (const base of S.apps) {
      const a = selected(base), i = S.installed.get(key(a));
      if (!i || i.conflict || S.busy.has(a.id) || S.removing.has(a.id) || !(['update','switch'].includes(status(a)) || MIDWAY.test(i.status || ''))) continue;
      runningInstall(a.id).then(r => r && resume(a, r));
    }
  }
  async function resume(a, { endpoint, job }) {
    const at = `${a.id}|${job.started}`, sel = job.selection;
    if (resumed.has(at) || S.busy.has(a.id) || S.removing.has(a.id)) return;
    resumed.add(at); S.busy.add(a.id); S.busyAt.set(a.id, Number(job.started) * 1000 || Date.now()); refresh();
    const say = (m, ok=false) => toast(renderInstallResult({ name: a.name, message: m, ok }));
    try {
      await followInstall(endpoint, job, sel);
      try { if (framed) parent.postMessage({ type: 'wizard:apps-changed', id: a.id }, location.origin); } catch (_) {}
      await load(true);
      const actual=S.installed.get(key(a));
      if(!actual || actual.conflict || actual.repo!==sel.repo || actual.commit!==sel.commit) throw new Error('Installation finished, but the selected release is not registered yet. Refresh to check.');
      say(successMessage(await appAccess(routerId(a))), true);
    } catch (err) {
      // A lost poll must not block a later reattach: a job that really ended is no longer `installing`, so it can't
      // be resumed again anyway.
      resumed.delete(at); say(err.message || 'Install failed.');
    }
    finally { S.busy.delete(a.id); S.busyAt.delete(a.id); refresh(); }
  }

  // Open after the Starting… wait: read the shell's list once more, and say so if the app still can't open.
  async function openInShell(id) {
    const name = S.apps.find(x => openId(x) === id)?.name || '';
    const post = () => parent.postMessage({ type: 'wizard:open-app', id, name }, location.origin);
    const shellCan = () => { try { return typeof parent.WizCanOpen !== 'function' || !!parent.WizCanOpen(id); } catch (_) { return true; } };
    if (!S.late.has(id) || shellCan()) { post(); return; }
    try { await parent.WizCore?.refreshApps?.(); } catch (_) {}
    if (shellCan()) { post(); return; }
    toast(`<b>${esc(name || 'This app')} is still starting.</b><span>Try Open again in a moment.</span>`);
  }
  document.addEventListener('click', e => {
    const mine = e.target.closest('[data-my-apps]');
    if (!mine || !framed || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // Open My apps inside the running shell (desks and open threads stay); reload only if the shell can't route it.
    let routed = false; try { routed = !!parent.WizCore?.deeplink?.route(mine.href, mine); } catch (_) {}
    if (!routed) window.top.location.assign(mine.href);
  }, true);

  document.addEventListener('click', e => {
    // This is a navigation layer, not a native dialog: its exposed padding and
    // surrounding Store canvas still dismiss the install layer through Back.
    if (top() === 'sheet' && (e.target === $('sheet') || e.target === $('app') || e.target === document.body)) { pop(); return; }
    // The Sources sheet sits under the Store header: the quiet part of the header is outside it too.
    if (ghOpen() && e.target.closest('.top') && !e.target.closest('button,input,a,label')) { pop(); return; }
    if (e.target.closest('[data-gh-start]')) { ghStart(); return; }
    if (e.target.closest('[data-gh-retry]')) { ghRetry(); return; }
    if (e.target.closest('[data-gh-out]')) { ghSignOut(); return; }
    if (e.target.closest('[data-gh-copy]')) { ghCopy(); return; }
    if (e.target.closest('[data-back]')) { pop(); return; }
    const sh = e.target.closest('[data-share]'); if(sh) { shareApp(find(sh.dataset.share)); return; }
    const li = e.target.closest('[data-link-install]'); if(li) { install(S.link?.app); return; }
    if (S.link?.build) {
      if (e.target.closest('[data-build-install]')) { installBuild(S.link); return; }
      if (e.target.closest('[data-build-save]')) { saveBuild(S.link); return; }
      if (e.target.closest('[data-build-ask]')) { askAgent(S.link); return; }
      if (e.target.closest('[data-build-open]')) { if (framed) openInShell(place(S.link.info, S.link.build.build).id); else toast('<b>Open it from your apps.</b>'); return; }
    }
    const rm = e.target.closest('[data-remove]'); if (rm) { e.stopPropagation(); openRemove(rm.dataset.remove); return; }
    const rc = e.target.closest('[data-remove-confirm]'); if (rc) { e.stopPropagation(); if (!rc.disabled) confirmRemove(); return; }
    const g = e.target.closest('[data-get]');
    if (g) { e.stopPropagation(); const base=find(g.dataset.get); if(!base) return; const a=selected(base), state=status(a);
      if(S.updating || !['get','switch','update'].includes(state)) return;
      install(a); return; }

    const pn = e.target.closest('[data-pn-setup],[data-pn-standard],[data-pn-why]');
    if (pn) { e.stopPropagation(); const id = pn.closest('[data-pv-app]')?.dataset.pvApp; if (!id || pn.disabled) return;
      if (pn.matches('[data-pn-standard]')) nudgeStandard(id); else if (pn.matches('[data-pn-setup]')) nudgeSetup(id);
      else try { if (privacyPage()) parent.WosPrivacy.open('why'); } catch (_) {}
      return; }
    const pv = e.target.closest('[data-pv-choose]');
    if (pv) { e.stopPropagation(); const id = pv.closest('[data-pv-app]')?.dataset.pvApp; if (!id) return;
      if (framed) parent.postMessage({ type: 'wizard:app-route', id }, location.origin);
      else toast('<b>Open Wizard to choose.</b>'); return; }
    const setup = e.target.closest('[data-mc-approve],[data-mc-connect],[data-mc-another],[data-was-store],[data-was-back]');
    if (setup) { e.stopPropagation(); setupAction(setup); return; }
    const o = e.target.closest('[data-open]');
    if (o) { e.stopPropagation(); if (framed) openInShell(o.dataset.open); else toast('<b>Open it from your apps.</b>'); return; }
    const k = e.target.closest('[data-kind]'); if (k) return openKind(k.dataset.kind);
    const t = e.target.closest('[data-tag]'); if (t) return openKind('tag:' + t.dataset.tag);
    const a = e.target.closest('[data-app]'); if (a) return openApp(a.dataset.app);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches?.('[role="button"]')) { e.target.click(); return; }
    if (e.key === 'Escape' && pop()) { e.preventDefault(); e.stopPropagation(); }
  });
  /* Search asks the App Index itself (wizard-social#41): the list the window read when it opened can be minutes old, so
   * an app published since then was missing until a Refresh. When the list wasn't read fresh in the last 15 s, read the
   * public index again (fresh=1: not the GitHub-backed Alpha/Beta) and the results update in place. */
  const FRESH_MS = 15e3;
  function typed(q) { search(q); clearTimeout(S.freshT); S.freshT = setTimeout(freshSearch, 300); }
  function freshSearch() {
    if (!S.loaded || S.freshing || !S.q || Date.now() - (S.freshAt || 0) < FRESH_MS) return;
    S.freshing = true; S.freshAt = Date.now();
    load('fresh').finally(() => { S.freshing = false; });
  }
  $('q').addEventListener('input', () => typed($('q').value));
  $('refresh').addEventListener('click',()=>load(true,true));
  $('sources').addEventListener('click',openSources);
  const shellChanged=()=>{
    if(!S.loaded) return;
    if(top()==='detail') showDetail(S.stack.at(-1).arg);
    else if(top()==='list') openKind(S.stack.at(-1).arg,true);
    else if(top()==='search') search(S.q);
  };
  try { if(framed) {
    parent.addEventListener('wizard:apps',shellChanged);
    // The shell heard WizardOS start or stop updating (core/os-updates.js): ask the App Manager now.
    const osUpdate=()=>{ if(S.loaded) watchUpdate(); };
    parent.addEventListener('wos:os-update',osUpdate);
    addEventListener('pagehide',()=>{parent.removeEventListener('wizard:apps',shellChanged);parent.removeEventListener('wos:os-update',osUpdate);},{once:true});
  } } catch (_) {}
  document.addEventListener('change',e=>{if(e.target.matches('[data-release]')) {S.selections.set(e.target.dataset.release,e.target.value);showDetail(e.target.dataset.release);}});
  $('q').addEventListener('keydown', e => { if (e.key === 'Enter') $('q').blur(); });

  // Canonical hosted-app Back hook: the shell owns history and calls this; true = handled one layer.
  window.__wizardCloseOverlay = pop;
  if (!framed) {
    if (history.state?.store !== 'guard') { history.replaceState({ store: 'root' }, ''); history.pushState({ store: 'guard' }, ''); }
    addEventListener('popstate', () => { pop(); history.pushState({ store: 'guard' }, ''); });
  }
  // Broken or missing logos fall back to the gradient letter (inline onerror is blocked by CSP).
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  window.__store = { openInstallLink: input => openInstallLink(typeof input === 'string' && input.startsWith('?') ? new URLSearchParams(input) : input), state: () => ({ loaded:S.loaded, busy:S.busy.size, layers: S.stack.map(x => x.t), removing: S.removing.size, github: { state: S.gh.status.state, busy: S.gh.busy, polling: !!S.gh.pollT }, apps: S.apps.length, installed: [...S.installed.keys()], q: S.q }) };
  adoptAppearance('App Store');
  paint(); load();
  const initialLink=new URLSearchParams(location.search);
  if(initialLink.get('view')==='install') openInstallLink(initialLink);
})();
