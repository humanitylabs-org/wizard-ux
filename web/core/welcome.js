/* Welcome: the whole first run, in one centred modal over the shell (Miguel, 29 Oct 2026).
 * It replaces the automatic Setup window, the gesture tour and the install banner on first run:
 *   1. Connect your AI   pick a provider (Claude first, recommended; ChatGPT; Tinfoil) and sign in inside its own app
 *                        page, opened with ?connect=1 so the app goes straight to its sign-in steps. A provider app
 *                        that is not installed yet is installed through the Store's own install path first.
 *   2. Pick a skin      any of the themes, applied live
 *   3. Say hello         the first message; the Chats window opens with it once it is sent
 * Every install method gets the same first run: it opens whenever no AI provider is signed in, and on a brand-new
 * Wizard (Agent Service setup first_run) whose agent already has a provider it starts at step 2. Existing Wizards
 * (first_run false, a provider signed in) never see it; one whose AI is signed out gets only Reconnect your AI
 * (issue 1750). Finishing posts /wizard/v1/setup/seen.
 * Look offers every skin, drawn with the Settings preview cards, over a lighter dim so the real
 * interface shows through. A card sets only that skin (WosSkin.set): skins and tweaks are independent, so it never
 * applies or changes tweaks, and opening the step never switches the skin; an owner who never picks keeps the fresh
 * default, Nebula (Miguel, 30 Oct 2026). The first message opens in the one main Chats window, on its own thread.
 * Name your Wizard (Miguel, 29 Oct 2026) comes first, only while the agent still has the default name: one field,
 * prefilled, Continue keeps it as it is unless edited; the name is saved in the Agent Service settings
 * (WizConfig.agentName) and every later step says it. Skipped or kept, the box stays "Wizard".
 * Both shells call WosWelcome.boot({...}) once their deep link has been consumed.
 * Hooks: app(id) -> installed app record, send(text) -> Promise, openStore(), deeplinked() -> boolean; Say hello's mic
 * (issue 1730): dictate() starts/stops the shell's own dictation into the focused field (false: no voice here),
 * dictateCancel(), voice() -> { state: 'idle'|'listen'|'paused'|'think'|… }. */
(() => {
  'use strict';
  const KEY = 'wos.welcome.v1', OPTIONS = '/wizard/hermes/api/model/options', SETUP = '/wizard/v1/setup', POLL_MS = 3000;
  const PROVIDERS = [
    // Alongside the Claude app adds to Hermes' own Anthropic pool; on a fresh Wizard its sign-in is the Claude Code
    // login, which Hermes reaches as the subscription provider (the app makes it the agent's model).
    { app: 'wizard-claude', name: 'Claude', note: 'Recommended', mark: 'claude', slug: ['anthropic', 'claude-subscription-directsdk-experimental'] },
    { app: 'wizard-chatgpt', name: 'ChatGPT', note: '', mark: 'chatgpt', slug: 'openai-codex' },
    { app: 'wizard-tinfoil', name: 'Tinfoil', note: 'Private', mark: 'tinfoil', slug: 'wizard-tinfoil' },
  ];
  /* Private first (wizard-ux issue 1549, wizard-os DECISIONS #115, switch wizard/private-first-setup, off by default):
   * Tinfoil leads, recommended; signing in to it makes the box's private agent (the Agent Service's part). Claude and
   * ChatGPT follow as optional extras that add a second agent. The Agent Service answers whether it is on
   * (GET /wizard/v1/private-first: its env WIZARD_PRIVATE_FIRST beats the Look file, which a fresh box does not have
   * yet); with no answer (an older Agent Service) the shell's own switch decides. Off: this Welcome is unchanged. */
  const PF_SWITCH = 'wizard/private-first-setup', PF_STATE = '/wizard/v1/private-first', PRIVATE = 'wizard-tinfoil';
  let pf = null, pfSeen = 0;
  const PF_GRACE = 7; // polls (about 20 s) a Tinfoil sign-in may wait for the private agent record
  const pfTweak = () => { try { return String(document.documentElement.getAttribute('data-tweaks') || '').split(' ').includes(PF_SWITCH); } catch (e) { return false; } };
  const privateFirst = () => (pf && typeof pf.on === 'boolean' ? pf.on : pfTweak());
  async function pfRead() {
    try {
      const r = await fetch(PF_STATE, { credentials: 'same-origin', cache: 'no-store', signal: tsig(4000) });
      const j = r.ok ? await r.json() : null;
      pf = j && typeof j === 'object' ? j : null;
    } catch (e) { pf = null; }
    return pf;
  }
  /* Private agent ahead (wizard-agent-service issue 809, on for everyone, switch wizard/private-agent-ahead
   * removed): Tinfoil's Connect no longer waits for the private agent's build, so the Welcome goes on at once while
   * the Agent Service names the build in its state (`private_agent_ready` false while it builds, `private_agent_error`
   * when it failed). The next steps say it is getting ready and then that it is ready, and Send waits for it instead
   * of failing. An Agent Service that never names the build (older main): nothing here runs. */
  const PF_READY_WAIT_MS = 5 * 60 * 1000, AHEAD_POLL_MS = 1000;
  // The Tinfoil sign-in is checked every second, so the Welcome goes on as soon as Connect is done.
  let pfBuildSeen = false, readyT = 0;
  const pfBuilding = () => !!pf?.private_agent && pf.private_agent_ready === false && !pf.private_agent_error;
  const readyWords = () => pfBuilding() ? ['', 'Your private agent is getting ready. Carry on: your first message waits for it.']
    : pfBuildSeen && pf?.private_agent_ready === true ? [' ok', 'Your private agent is ready.'] : null;
  const readyLine = () => { const w = readyWords(); return w ? `<p class="wl-status${w[0]}" role="status" data-wl-ready>${esc(w[1])}</p>` : ''; };
  // A failed or timed-out read is no answer: keep what the box said last, so a blip never counts as ready.
  async function pfReadKeep() { const last = pf; const s = await pfRead(); if (!s) pf = last; return pf; }
  // Keep the line right in place (a repaint would drop words typed in the box) while the build runs.
  function readyWatch() {
    clearTimeout(readyT);
    if (!el || !pfBuilding()) return;
    pfBuildSeen = true;
    const mine = el;
    readyT = setTimeout(async () => {
      if (el !== mine) return;
      await pfReadKeep();
      if (el !== mine) return;
      const line = el.querySelector('[data-wl-ready]'), w = readyWords();
      if (line && w) { line.className = 'wl-status' + w[0]; line.textContent = w[1]; }
      else if (line && !w) line.remove();
      if (pfBuilding()) readyWatch(); else log('private:ready');
    }, POLL_MS);
  }
  // Send waits until the private agent runs (or its build failed, or 5 minutes passed): then it sends as before.
  async function readyForSend() {
    if (!pfBuilding()) return;
    const end = Date.now() + PF_READY_WAIT_MS;
    log('send:waits-private');
    while (el && pfBuilding() && Date.now() < end) {
      await new Promise(r => setTimeout(r, 1500));
      await pfReadKeep();
    }
  }
  // Switch on: Tinfoil first, then the two extras; off: PROVIDERS as listed.
  const providers = () => (privateFirst() ? PROVIDERS.filter(p => p.app === PRIVATE).concat(PROVIDERS.filter(p => p.app !== PRIVATE)) : PROVIDERS);
  const extraNote = p => `Adds a second agent that uses ${p.name}. Your private agent and its apps stay private.`;
  /* Standard first (wizard-ux issue 1800, on for everyone since James's yes, 25 Nov 2026): Connect
   * your AI asks for Claude or ChatGPT first (the AI the owner already pays for, on the standard agent), with Skip for
   * now, also when the box says private first is on. Then, once, the Private AI step offers Set up private AI / Later /
   * No thanks. Set up private AI asks the Agent Service to opt this box in (POST /wizard/v1/private-first {offer}),
   * then runs the private first sign-in above (Tinfoil, the private agent made the default on a fresh box); Later and
   * No thanks are saved on the box, and Later leaves Settings › Privacy's "Finish setting up private AI", which opens
   * the same step on its own. Reconnect your AI never offers it. */
  const sfFirst = () => !reconnect;
  const STANDARD = ['wizard-claude', 'wizard-chatgpt'];
  // offered: this Welcome shows the Private AI step (decided when it opens); solo: opened for that step alone (Settings).
  // skipped: Skip for now with nothing connected; linked: providers connected in this Welcome.
  let offered = false, solo = false, skipped = false, offerBusy = '', offerError = '';
  const linked = new Set(); let assistant = '', picking = ''; // assistant: the AI picked for it here (access levels); picking: the one being set
  const offerDue = () => sfFirst() && !pf?.private_agent && !pf?.offer;
  async function offerPost(choice) {
    const r = await fetch(PF_STATE, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offer: choice }), signal: tsig(8000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || typeof j !== 'object') throw Object.assign(Error('offer ' + r.status), { status: r.status });
    pf = j; return j;
  }
  const brand = () => `<div class="wl-brand"><img src="brand/wizard-mark-white.png" alt=""><span>${OS()}</span></div>`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Product name: WizardOS, always one word (James, 8 Nov 2026; wizard-os#436).
  const OS = () => 'WizardOS';
  const log = s => { window.__welcomeLog = (window.__welcomeLog || []).concat(s).slice(-40); };
  // AbortSignal.timeout is missing on older iOS WebViews (see core/status.js): fall back to a controller and a timer.
  const tsig = ms => { try { if (AbortSignal.timeout) return AbortSignal.timeout(ms); } catch (e) {}
    try { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; } catch (e) { return undefined; } };
  const read = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const write = v => { try { localStorage.setItem(KEY, v); } catch (e) {} };
  /* Not now on Reconnect your AI (wizard-ux issue 3474, Robert's PR 980): a Wizard that is set up must stay usable with its
   * AI signed out. Kept on this device until an AI is signed in again, so a later sign-out asks anew. */
  const LATER_KEY = 'wos.welcome.reconnect.v1';
  const reconnectLater = v => { try { if (v === undefined) return localStorage.getItem(LATER_KEY) === 'later'; if (v) localStorage.setItem(LATER_KEY, 'later'); else localStorage.removeItem(LATER_KEY); } catch (e) {} return !!v; };
  const notNow = () => '<button type="button" class="wl-skip" data-wl="not-now">Not now</button>';
  let H = null, el = null, step = 'ai', provider = null, pollT = 0, connected = false, sending = false, booted = false, installing = '', installError = '', sendError = '';
  // The name step: asked = this Welcome starts with it; after = the step it hands over to.
  let asked = false, after = 'ai', saving = false, nameError = '', prefill = '';
  /* Reconnect (wizard-ux issue 1750): an existing Wizard (the box says first_run false, or this device finished the
   * Welcome) whose AI is signed out gets one screen, Reconnect your AI. Once the chosen provider is connected it saves
   * done and closes, back to where the owner was: no name, no Pick a skin, no Say hello. Only boot opens it this way. */
  let reconnect = false;
  const RECONNECT_WORDS = () => `Your AI isn\u2019t connected. Reconnect it so ${agent()} can answer.`;
  let tweakObs = null;
  const macWindow = () => { try { return document.documentElement.dataset.nativeChrome === 'mac'; } catch (e) { return false; } };
  // The Private AI step is in the first run only as the way to get an AI at all (Skip for now with nothing connected).
  // Otherwise it waits for the owner's first private data (privateDataWatch below; James walkthrough, 9 Dec 2026).
  const order = () => solo ? ['private'] : (asked ? ['name'] : []).concat(['ai'], offered && skipped ? ['private'] : [], ['look'], ['hello']);
  const signing = () => step === 'ai' || step === 'private'; // a provider's sign-in page can show in either step
  const nextStep = () => { const all = order(), i = all.indexOf(step); return all[Math.min(all.length - 1, i + 1)] || 'hello'; };
  const prevStep = () => { const all = order(), i = all.indexOf(step); return i > 0 ? all[i - 1] : step; };
  const DEFAULT_NAME = 'Wizard', NAME_MAX = 40;
  // Say hello: the words the box shows are the words an empty Send sends (James, 22 Nov 2026; wizard-ux issue 1729).
  // One constant for both, so the placeholder and the default can never drift apart.
  const HELLO = 'Hi! What can you help me with?';
  // Plain text, one line, at most 40 characters (the Agent Service trims the same way).
  const cleanName = v => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  // Only a live answer counts: an offline or cached reading never asks a box that may already have a name.
  const unnamed = () => { const C = window.WizConfig; if (!C?.live || typeof C.agentName !== 'function') return false;
    const n = cleanName(C.raw?.settings?.agent?.name); return !n || n.toLowerCase() === DEFAULT_NAME.toLowerCase(); };

  /* Is there an AI the agent will really use? Not "any provider says authenticated": the virtual Mixture of Agents
   * always does, and the Claude subscription provider does as soon as the Claude Code program exists, signed in or
   * not (a fresh Wizard skipped "Connect your AI" and its first message failed). Those two count only when the owner
   * (or the Claude app after a sign-in) made them the agent's model. slug: that provider (or list) only. */
  const SUB = 'claude-subscription-directsdk-experimental';
  function aiConnected(j, slug) {
    const want = slug ? [].concat(slug) : null, current = String(j?.provider || '');
    return (j?.providers || []).some(p => {
      if (!p || p.authenticated !== true || (want && !want.includes(p.slug))) return false;
      if (p.auth_type === 'virtual' || p.source === 'virtual') return false;
      return p.slug !== SUB || current === SUB;
    });
  }
  // slug: only that provider counts (the one being signed in to); none: any signed-in provider.
  async function aiReady(slug) {
    try {
      const r = await fetch(OPTIONS, { credentials: 'same-origin', cache: 'no-store', signal: tsig(5000) });
      if (!r.ok) return null;
      const j = await r.json();
      return aiConnected(j, slug);
    } catch (e) { return null; }
  }

  async function setupState() {
    try {
      const r = await fetch(SETUP, { credentials: 'same-origin', cache: 'no-store', signal: tsig(4000) });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  // The server's "seen" is what keeps the Welcome away on other browsers and devices: retry it on later launches
  // until the Agent Service acknowledges it.
  const SEEN_PENDING = KEY + '.seen-pending';
  function markSeen() {
    try { localStorage.setItem(SEEN_PENDING, '1'); } catch (e) {}
    return fetch(SETUP + '/seen', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' })
      .then(r => { if (r.ok) { try { localStorage.removeItem(SEEN_PENDING); } catch (e) {} } else log('seen:' + r.status); }, () => log('seen:offline'));
  }
  const seenPending = () => { try { return localStorage.getItem(SEEN_PENDING) === '1'; } catch (e) { return false; } };

  const isInstalled = id => !!H.app(id)?.url;
  /* Installed on the box but with no page at this address (wizard-ux#2361): the box lists it with url "" (the shell
   * keeps those in WizCore.backendApps), e.g. a box with no Tailscale of its own opened through another machine's
   * address (wizard-app-manager#1278). Installing it again can't help; say what is wrong and where to look. */
  const listed = id => H.app(id) || (window.WizCore?.backendApps?.() || []).find(a => a?.id === id) || null;
  const pageless = id => { const a = !isInstalled(id) && listed(id); return !!a && (a.status == null || a.status === 'running'); };
  const LOOK = 'On the box, wam doctor says what is missing (usually that the box needs its own Tailscale).';
  const noPage = id => Error(`${PROVIDERS.find(p => p.app === id)?.name || 'This app'} is installed, but its page can\u2019t open at this address yet. ${LOOK}`);
  // Not installed yet: install it the way the Store does (same endpoint, same release check), then sign in.
  async function install(id) {
    // The list this device holds may be old: read the box's first, so an installed app is never installed again.
    // Only a list read just now counts: a failed read keeps the device's cached list, which may hold a removed app.
    const fresh = window.WizCore?.refreshApps?.(), read = fresh ? await fresh : false;
    if (isInstalled(id)) return;
    if (read === true && pageless(id)) throw noPage(id);
    const base = new URL('./', document.baseURI);
    const [installRelease, apps] = await Promise.all([
      import(new URL('store/store-install.js', base).href).then(m => m.installRelease, () => async (r) => { // shells before store-install.js
        const res = await fetch(new URL('store-install/' + encodeURIComponent(r.id), base), { method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify({ source: r.source, repo: r.repo, commit: r.commit, operation: 'install' }) });
        let j = await res.json().catch(() => ({}));
        if (!res.ok && res.status !== 202) throw Error(j.error || 'Install failed.');
        for (let i = 0; j.state === 'installing' && i < 360; i++) {
          await new Promise(r => setTimeout(r, 1000));
          j = await (await fetch(new URL('store-install/' + encodeURIComponent(r.id), base), { credentials: 'same-origin', cache: 'no-store' })).json().catch(() => ({ state: 'installing' }));
        }
        if (j.state !== 'installed') throw Error(j.error || 'The install did not finish. Try again.');
      }),
      (async () => {
        const out = [];
        for (let offset = 0, i = 0; offset != null && i < 10; i++) {
          // 404: this address has no Store route (wizard-ux#2361); anything else is a passing outage.
          const r = await fetch(new URL(`store-data/wizard/v1/index/search?limit=100&offset=${offset}`, base), { credentials: 'same-origin', cache: 'no-store' })
            .catch(() => ({ ok: false, status: 0 }));
          if (r.status === 404) throw Error(`The App Store can\u2019t be reached at this address. ${LOOK}`);
          if (!r.ok) throw Error('The App Store is unavailable right now. Try again in a moment.');
          const j = await r.json(); out.push(...(j.apps || [])); offset = j.next_offset;
        }
        return out;
      })(),
    ]);
    // Two listings can share an id (one app, two repos): take the newest version, as the Store's listing shows first.
    const ver = v => String(v || '0').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    const newer = (x, y) => { const a = ver(x.version), b = ver(y.version); for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (b[i] || 0) - (a[i] || 0); return 0; };
    const all = apps.filter(x => x.id === id), a = all.filter(x => !x.conflict).sort(newer)[0];
    // The Store asks the owner to choose when two sources list the same app; the first run never guesses for them.
    if (!a) throw Error(all.length ? 'This app has two App Store listings right now. Install it from the Store, or pick another for now.' : 'This AI app is not in the App Store yet.');
    await installRelease({ ...a, operation: 'install' }, { base });
    for (let i = 0; i < 30 && !isInstalled(id); i++) { await window.WizCore?.refreshApps?.(); if (!isInstalled(id)) await new Promise(r => setTimeout(r, 2000)); }
    if (!isInstalled(id)) throw pageless(id) ? noPage(id) : Error('Installed. It is still starting; try again in a moment.');
  }
  const signinUrl = u => { try { const x = new URL(u, location.href); x.searchParams.set('connect', '1'); return x.href; } catch (e) { return u; } };
  // A Wizard window shows pages on this Wizard's own address only (the shell's frame-src). An app the box left on a port
  // of its own (wizard-app-manager#1683: its Wizard path taken by another Tailscale Serve route) would show a browser
  // error page in the frame, so the step says why instead.
  const elsewhere = u => { try { const x = new URL(u, location.href); return x.origin !== location.origin ? x.host : ''; } catch (e) { return ''; } };
  const agent = () => { try { return window.WizConfig?.agent?.() || 'Wizard'; } catch (e) { return 'Wizard'; } };
  // Browser owner boundary (wizard-os#133, box switch): the provider sign-in is an app page, so they run
  // sandboxed (opaque origin) like any app window; the attribute must be in the markup so the first load is sandboxed.
  // The app id puts the app's saved settings in the frame's name, as an app window gets them (core/browser-boundary.js).
  const sbx = (u, id) => { const B = window.WizBrowserBoundary; return B?.enabled ? ' ' + B.frameAttributes(u, id) : ''; };
  let frameOff = () => {};

  function dots() {
    if (reconnect || solo) return '';
    const all = order(), i = all.indexOf(step);
    return `<div class="wl-dots" aria-hidden="true">${all.map((x, n) => `<i class="${n === i ? 'on' : n < i ? 'done' : ''}"></i>`).join('')}</div>`;
  }

  function paintName() {
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Name your Wizard</h2><p>What do you want to call your agent?</p></header>
      <form class="wl-naming" data-wl-name><input type="text" maxlength="${NAME_MAX}" value="${esc(prefill)}" aria-label="Your agent's name" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done"${saving ? ' disabled' : ''}>
      ${nameError ? `<p class="wl-status err" role="alert">${esc(nameError)}</p>` : ''}<button type="submit" class="wl-primary"${saving ? ' disabled' : ''}>${saving ? 'Saving\u2026' : 'Continue'}</button></form>
      <button type="button" class="wl-skip" data-wl="skip-name"${saving ? ' disabled' : ''}>Skip this step</button>`;
  }
  // Leave the name step for the step this Welcome was opened for.
  function fromName() { step = after; saving = false; nameError = ''; paint(); poll(); }
  async function saveName(value) {
    const name = cleanName(value);
    // Untouched (or emptied): keep the name. Compared with what the field was filled with, never with the live name,
    // so a rename made meanwhile on another device is not written back over.
    if (!name || name === cleanName(prefill)) { log('name:kept'); return fromName(); }
    const mine = el; saving = true; nameError = ''; paint(false);
    try { await window.WizConfig.agentName(name, { from: prefill }); }
    catch (err) {
      if (el !== mine || step !== 'name') return;
      saving = false;
      // Named on another device since this step opened: show that name; Continue keeps it, an edit still saves.
      if (err?.code === 'conflict' && err.current) { prefill = err.current; nameError = `Another device just named your agent ${err.current}. Continue keeps it.`; paint(false); return; }
      nameError = 'That name didn\u2019t save. Try again, or skip this step.'; paint(false);
      const i = el.querySelector('.wl-naming input'); if (i) i.value = name;
      return;
    }
    if (el !== mine || step !== 'name') return;
    log('name:saved'); fromName();
  }

  function paintAI() {
    if (provider) return paintSignin();
    // A new Wizard asks for Claude or ChatGPT first (standard first); Reconnect your AI keeps the box's own order.
    if (!reconnect) return paintStandardAI();
    if (privateFirst()) return paintPrivateAI();
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Reconnect your AI</h2><p>${esc(RECONNECT_WORDS())}</p></header>
      <div class="wl-choices">${PROVIDERS.map(p => `<button type="button" class="wl-choice" data-wl="provider" data-app="${esc(p.app)}"${installing ? ' disabled' : ''}><span class="wl-mark"><img src="brand/apps/${esc(p.mark)}.svg" alt=""></span><span class="wl-name">${esc(p.name)}</span>${installing === p.app ? '<span class="wl-sub">Installing…</span>' : p.note ? `<span class="wl-tag${p.note === 'Recommended' ? '' : ' soft'}">${esc(p.note)}</span>` : ''}</button>`).join('')}</div>
      ${installError ? `<p class="wl-status err" role="alert">${esc(installError)}</p>` : ''}${notNow()}`;
  }
  function paintSignin() {
    const p = PROVIDERS.find(x => x.app === provider), a = H.app(provider), away = elsewhere(a.url);
    return `${brand()}${dots()}<header class="wl-head wl-row"><button type="button" class="wl-back" data-wl="back" aria-label="Back">‹</button><h2 tabindex="-1">Sign in to ${esc(p.name)}</h2></header>
      ${away ? `<p class="wl-status err" role="alert">${esc(p.name)}\u2019s page can\u2019t open here: this Wizard put it on an address of its own (${esc(away)}) instead of this Wizard\u2019s address, and a Wizard window can only show this Wizard\u2019s address. Run <code>wam doctor</code> on the box to see what is in the way.</p>`
        : `<div class="wl-frame"><iframe src="${esc(signinUrl(a.url))}"${sbx(signinUrl(a.url), provider)} allow="geolocation 'none'" title="${esc(p.name)} sign-in"></iframe></div>`}
      ${away && !connected ? '' : `<p class="wl-status${connected ? ' ok' : ''}" role="status">${connected ? `${esc(p.name)} is connected.${picking === p.app ? ' Making it your assistant’s AI. This can take a minute.' : ''}` : `${privateFirst() && reconnect && p.app !== PRIVATE ? esc(extraNote(p)) + ' ' : ''}This continues by itself once you are signed in.`}</p>`}`;
  }

  // Standard first's Connect your AI: Claude and ChatGPT on the standard agent; Skip for now (no model yet) is allowed.
  /* Access levels (wizard-agent-service issue 1089, switch wizard/access-levels, off by default; core/access-levels.js):
   * the same step asks which AI is the assistant's, a private one first, and says what its company could receive. The
   * other two levels start on this AI; Settings › AI changes each. */
  const levels = () => { const L = window.WosAccessLevels; return !reconnect && L?.on?.() ? L : null; };
  const levelAi = p => ({ id: p.app.replace('wizard-', ''), name: p.name, private: p.app === PRIVATE });
  function paintLevelAI(L) {
    const all = PROVIDERS.filter(p => p.app === PRIVATE).concat(PROVIDERS.filter(p => p.app !== PRIVATE));
    const choice = p => { const done = linked.has(p.app), busy = installing === p.app, mine = assistant === p.app;
      return `<button type="button" class="wl-choice" data-wl="provider" data-app="${esc(p.app)}"${installing || mine ? ' disabled' : ''}><span class="wl-mark"><img src="brand/apps/${esc(p.mark)}.svg" alt=""></span><span class="wl-name">${esc(p.name)}${mine ? ' <span class="wl-tag soft">Your assistant</span>' : done ? ' <span class="wl-tag soft">Connected</span>' : p.app === PRIVATE ? ' <span class="wl-tag">Recommended</span>' : ''}<span class="wl-sub">${esc(busy ? 'Installing…' : L.sees('app-access', levelAi(p)))}</span></span></button>`; };
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1" data-wl-levels>Which AI should be your assistant?</h2><p>Your assistant works with your apps. You can switch its AI any time in Settings › AI.</p></header>
      <div class="wl-choices">${all.map(choice).join('')}</div>
      ${installError ? `<p class="wl-status err" role="alert">${esc(installError)}</p>` : ''}${linked.size ? '<button type="button" class="wl-primary" data-wl="next">Continue</button>' : '<button type="button" class="wl-skip" data-wl="skip-ai">Skip for now</button>'}`;
  }
  function paintStandardAI() {
    const L = levels(); if (L) return paintLevelAI(L);
    const choice = p => { const done = linked.has(p.app);
      return `<button type="button" class="wl-choice" data-wl="provider" data-app="${esc(p.app)}"${installing || done ? ' disabled' : ''}><span class="wl-mark"><img src="brand/apps/${esc(p.mark)}.svg" alt=""></span><span class="wl-name">Sign in with ${esc(p.name)}</span>${done ? '<span class="wl-tag soft">Connected</span>' : installing === p.app ? '<span class="wl-sub">Installing…</span>' : ''}</button>`; };
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Connect your AI</h2><p>Sign in with the AI you already pay for. We recommend at least one; you can add more later.</p></header>
      <div class="wl-choices">${STANDARD.map(id => choice(PROVIDERS.find(p => p.app === id))).join('')}</div>
      ${installError ? `<p class="wl-status err" role="alert">${esc(installError)}</p>` : ''}${linked.size ? '<button type="button" class="wl-primary" data-wl="next">Continue</button>' : '<button type="button" class="wl-skip" data-wl="skip-ai">Skip for now</button>'}`;
  }

  // Standard first's Private AI step (offered once). With nothing connected it leads with private AI as the way to get
  // a model. "Why does this matter?" opens Settings › Privacy's Why it matters page (wizard-ux issue 1801, core/privacy.js),
  // so it shows wherever that page is loaded (on for everyone since wizard-agent-service issue 626).
  function paintOffer() {
    if (provider) return paintSignin();
    const none = skipped && !linked.size, busy = !!offerBusy;
    const btn = (choice, label, cls) => `<button type="button" class="${cls}" data-wl="offer" data-offer="${choice}"${busy || installing ? ' disabled' : ''}>${offerBusy === choice || (choice === 'setup' && installing) ? (choice === 'setup' && installing ? 'Installing\u2026' : 'One moment\u2026') : label}</button>`;
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Want a fully private AI?</h2>${none ? `<p class="wl-lead">You haven\u2019t connected an AI yet. Private AI can be how ${esc(agent())} thinks: set it up now and ${esc(agent())} can answer you.</p>` : ''}<p>Private AI runs in sealed hardware. No one except you, not us or any AI company, can see your messages, its answers or your data. Use it alongside your Claude or ChatGPT, or on its own.</p></header>
      ${offerError || installError ? `<p class="wl-status err" role="alert">${esc(offerError || installError)}</p>` : ''}
      ${btn('setup', 'Set up private AI', 'wl-primary')}
      <div class="wl-offer-more">${btn('later', 'Later', 'wl-skip')}${btn('declined', 'No thanks', 'wl-skip')}</div>${window.WosPrivacy?.on?.() ? '<button type="button" class="wl-skip wl-why" data-wl="why">Why does this matter?</button>' : ''}`;
  }
  // The answer: Set up private AI opts the box in, then signs in to Tinfoil here; Later and No thanks go on.
  async function answer(choice) {
    if (offerBusy || installing || step !== 'private') return;
    const mine = el; offerBusy = choice; offerError = ''; installError = ''; paint(false);
    let ok = true;
    try { await offerPost(choice); log('offer:' + choice); } catch (err) { ok = false; log('offer:' + choice + ':' + (err?.status || 'offline')); }
    if (el !== mine || step !== 'private') return;
    offerBusy = '';
    if (choice === 'setup') {
      if (!ok || !privateFirst()) { offerError = 'Private AI can\u2019t be set up on this Wizard yet. Choose Later to find it in Settings \u203a Privacy.'; paint(false); return; }
      pfSeen = 0; return choose(PRIVATE);
    }
    // Later and No thanks: the box remembers when it can; the Welcome goes on either way.
    offerDone();
  }
  /* One onboarding on two devices (try-wizard issue 342): after a Mac setup both the Mac and the phone open on the first
   * chat with this offer over it. Answered on one (Set up, Later or No thanks: the box keeps the answer), the other
   * closes by itself within a few seconds. */
  let offerT = 0, offerSeen = null;
  const offerKey = s => (s ? String(s.offer || '') + '|' + (s.private_agent ? 'agent' : '') : null);
  function offerFollow(first = true) {
    clearTimeout(offerT);
    if (!el || !solo || step !== 'private') return;
    // What the box said when this offer opened (a resumed Later is still Later): only a change is another device's answer.
    if (first) offerSeen = offerKey(pf);
    const mine = el;
    offerT = setTimeout(async () => {
      if (el !== mine || step !== 'private' || provider || offerBusy || installing) return offerFollow(false);
      const s = await pfRead();
      if (el !== mine || step !== 'private' || provider || offerBusy || installing) return offerFollow(false);
      const now = offerKey(s);
      if (offerSeen === null && now !== null) offerSeen = now;
      else if (now !== null && now !== offerSeen && (s.offer || s.private_agent)) { log('offer:answered-elsewhere'); close(); try { window.WosSettings?.refresh?.(); } catch (e) {} return; }
      offerFollow(false);
    }, POLL_MS);
  }
  function offerDone() { if (solo) { close(); log('offer:closed'); try { window.WosSettings?.refresh?.(); } catch (e) {} return; } step = nextStep(); provider = null; paint(); }

  // Private first's Connect your AI: Tinfoil, then "Optional: a second agent" with Claude and ChatGPT. Once the private
  // agent is ready the card stays here, so the owner can add a second agent or go on.
  // Reconnect your AI on a box with private first on (a new Wizard always gets standard first's Connect your AI).
  function paintPrivateAI() {
    const choice = (p, lead) => {
      const tag = installing === p.app ? '<span class="wl-sub">Installing…</span>' : lead ? '<span class="wl-tag">Recommended</span>' : '';
      return `<button type="button" class="wl-choice${lead ? '' : ' wl-extra'}" data-wl="provider" data-app="${esc(p.app)}"${installing ? ' disabled' : ''}><span class="wl-mark"><img src="brand/apps/${esc(p.mark)}.svg" alt=""></span><span class="wl-name">${esc(p.name)}${lead ? '<span class="wl-sub">Private</span>' : `<span class="wl-sub">${esc(extraNote(p))}</span>`}</span>${tag}</button>`;
    };
    const [lead, ...extras] = providers();
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Reconnect your AI</h2><p>${esc(RECONNECT_WORDS())}</p></header>
      <div class="wl-choices">${choice(lead, true)}</div>
      <p class="wl-extras-h">Optional: a second agent</p>
      <div class="wl-choices wl-extras">${extras.map(p => choice(p, false)).join('')}</div>
      ${installError ? `<p class="wl-status err" role="alert">${esc(installError)}</p>` : ''}${notNow()}`;
  }

  // The same preview cards as Settings › Look (core/settings.js skinCard + core/skins.css .skp): every color, any author.
  const pvars = k => { const t = k.t || {}; return [['bg', t.bg || k.bg], ['ink', t.ink], ['ac', t.violet || k.accent], ['ac2', t['violet-2']], ['pk', t.pink], ['cy', t.cyan], ['dock', t['sk-dock']], ['dl', t['sk-dock-line']]]
    .filter(([, v]) => v).map(([n, v]) => `--p-${n}:${esc(v)}`).join(';'); };
  const card = (k, cur) => `<button type="button" class="skp-card" data-wl="palette" data-id="${esc(k.id)}" aria-pressed="${k.id === cur}" aria-label="${esc(k.name)}"><span class="skp-mini" data-skp="${esc(k.id)}" style="${pvars(k)}" aria-hidden="true"><i class="skp-a"></i><i class="skp-a skp-a2"></i><i class="skp-u"></i><i class="skp-dock"><i class="skp-orb"></i></i></span><span class="skp-nm">${esc(k.name)}</span></button>`;
  function paintLook() {
    const S = window.WosSkin;
    if (!S?.list?.length) return paintHello();
    const cur = S.current, list = S.list;
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Pick a skin</h2><p>You can change it any time in Settings.</p></header>
      <div class="st-root wl-skp"><div class="skp" role="group" aria-label="Skins">${list.map(k => card(k, cur)).join('')}</div></div>
      ${readyLine()}<button type="button" class="wl-primary" data-wl="next">Continue</button>`;
  }

  function paintHello() {
    const mic = !!H?.dictate;
    return `${brand()}${dots()}<header class="wl-head"><h2 tabindex="-1">Say hello</h2><p>${mic ? `Type or speak your first message to ${esc(agent())}.` : `Send your first message to ${esc(agent())}.`}</p></header>
      <form class="wl-hello" data-wl-form><div class="wl-say"><textarea rows="3" placeholder="${esc(HELLO)}" aria-label="First message"></textarea>${mic ? `<button type="button" class="wl-mic" data-wl="mic" aria-pressed="false" aria-label="Speak your first message" title="Speak your first message"${sending ? ' disabled' : ''}>${MIC_SVG}</button>` : ''}</div>
      ${mic ? `<p class="wl-voice${voiceMsg.err ? ' err' : ''}" role="status" aria-live="polite">${esc(voiceMsg.text)}</p>` : ''}
      ${readyLine()}${sendError ? `<p class="wl-status err" role="alert">${esc(sendError)}</p>` : ''}<button type="submit" class="wl-primary"${sending ? ' disabled' : ''}>${sending ? (pfBuilding() ? 'Waiting for your private agent\u2026' : 'Sending…') : 'Send'}</button></form>`;
  }

  /* Say hello by voice (wizard-ux issue 1730, James 22 Nov 2026: "there's no microphone button or orb they can use here").
   * One recorder: the mic hands the box to the shell's own dictation (H.dictate: the phone's startVoice('dictation'),
   * which takes the Android app's native mic when there is one, or the desktop's dictate()), the same take the orb and
   * the dictate key make. Tap to start, tap again to stop: the shell's transcriber types the words into the box, and
   * the owner sees them before Send. The shell's own recording pill sits under this card, so the card says what is
   * happening, and says so plainly when the microphone can't start (typing and Send keep working). The box is never
   * repainted while a take is open: the shell's dictation writes into that exact element. */
  const MIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a4 4 0 0 0 4-4V7a4 4 0 0 0-8 0v4a4 4 0 0 0 4 4Zm-7-4a7 7 0 0 0 14 0M12 18v4"/></svg>';
  const VOICE_MSG = {
    listen: 'Listening… tap the mic again when you are done.',
    think: 'Writing down what you said…',
    mic: 'The microphone could not start. Allow microphone access for WizardOS, or type your message.',
    none: 'Voice isn\u2019t set up on this Wizard yet. Type your message instead.',
    empty: 'No words came through: voice may not be working right now. Tap the mic to try again, or type your message.',
  };
  let voiceMsg = { text: '', err: false }, take = null;
  const voiceState = () => { try { const s = H?.voice?.(); return s && typeof s.state === 'string' ? s.state : 'idle'; } catch (e) { return 'idle'; } };
  function voiceShow(key) {
    voiceMsg = key ? { text: VOICE_MSG[key], err: key === 'mic' || key === 'none' || key === 'empty' } : { text: '', err: false };
    const m = el?.querySelector('.wl-voice'); if (m) { m.textContent = voiceMsg.text; m.classList.toggle('err', voiceMsg.err); }
  }
  function micPaint(on, busy) {
    const b = el?.querySelector('.wl-mic'), send = el?.querySelector('.wl-hello [type=submit]');
    if (b) { b.setAttribute('aria-pressed', String(!!on)); b.classList.toggle('on', !!on); b.classList.toggle('busy', !!busy); b.disabled = !!busy || sending;
      const l = on ? 'Stop and write it in the box' : 'Speak your first message'; b.setAttribute('aria-label', l); b.title = l; }
    if (send) send.disabled = !!(on || busy) || sending; // the words land in the box first; Send waits for them
  }
  function micTap() {
    if (!el || step !== 'hello' || sending || !H?.dictate) return;
    const box = el.querySelector('textarea'); if (!box) return;
    if (take) { // a second tap stops the take; the shell transcribes it into the box
      if (take.stopped || voiceState() === 'think') return;
      let r = false; try { r = H.dictate(); } catch (e) { console.error(e); }
      if (r !== false) { take.stopped = true; log('mic:stop'); } else log('mic:stop-wait'); // still opening: tap again
      return;
    }
    // The shell's dictation writes into the focused field: the box keeps (or takes) focus.
    if (document.activeElement !== box) box.focus({ preventScroll: true });
    voiceShow('');
    // No transcriber on this box (the same check that hides the desktop mic): say so instead of recording for nothing.
    try { if (window.WizConfig?.has && !window.WizConfig.has('voice')) { log('mic:no-voice'); voiceShow('none'); return; } } catch (e) {}
    let r = false; try { r = H.dictate(); } catch (e) { console.error(e); }
    if (r === false) { log('mic:none'); voiceShow('none'); return; }
    const mine = take = { t0: Date.now(), seen: new Set(), stopped: false, before: box.value, box };
    log('mic:start'); micPaint(true, false); voiceShow('listen');
    const watch = () => {
      if (take !== mine) return;
      const s = voiceState();
      if (s !== 'idle') {
        mine.seen.add(s);
        if (s === 'think') { micPaint(false, true); voiceShow('think'); } else { micPaint(true, false); voiceShow('listen'); }
        mine.timer = setTimeout(watch, 150); return;
      }
      // Idle: give the shell a moment to open the mic before calling it a failure.
      if (!mine.seen.size && !mine.stopped && Date.now() - mine.t0 < 1500) { mine.timer = setTimeout(watch, 150); return; }
      take = null; micPaint(false, false);
      if (!el || !mine.box.isConnected) return;
      const changed = mine.box.value !== mine.before;
      log('mic:end:' + [...mine.seen].join('+') + (changed ? ':words' : ''));
      if (changed) { voiceShow(''); mine.box.focus({ preventScroll: true }); return; }
      voiceShow(mine.seen.has('think') || mine.stopped ? 'empty' : 'mic');
    };
    mine.timer = setTimeout(watch, 150);
  }
  // Leaving Say hello (Back, close) with a take open: the take is cancelled, never typed into a box that is gone.
  function micDrop() {
    if (!take) return;
    const t = take; take = null; clearTimeout(t.timer);
    if (voiceState() !== 'idle' && voiceState() !== 'think') { try { H?.dictateCancel?.(); } catch (e) {} }
    log('mic:drop');
  }

  function paint(focus = true) {
    if (!el) return;
    const card = el.querySelector('.wl-card');
    card.classList.toggle('wide', (signing() && !!provider));
    el.classList.toggle('wl-peek', step === 'look');
    card.innerHTML = step === 'name' ? paintName() : step === 'ai' ? paintAI() : step === 'private' ? paintOffer() : step === 'look' ? paintLook() : paintHello();
    if (card.querySelector('[data-wl-ready]')) readyWatch();
    // Escape inside the provider's own page (same origin) still steps back; a cross-origin page keeps the Back button.
    const fr = card.querySelector('.wl-frame iframe');
    frameOff(); frameOff = () => {};
    const B = window.WizBrowserBoundary;
    if (fr && B?.enabled && fr.hasAttribute('sandbox')) {
      // Sandboxed: the shell never reads the page. Esc comes over the boundary channel instead (core/browser-boundary.js).
      // The page is an installed app's own page, so it is attached as that app's window (core/app-services.js): its
      // calls to its own backend, saved settings and IndexedDB go through the shell as in any app window. Without that
      // an opaque sign-in page's fetch goes out with Origin null and no cookie, and signing in never finishes.
      const id = provider, url = H?.app?.(id)?.url, here = () => !!el && fr.isConnected && card.contains(fr);
      const offApp = url && window.WizAppServices?.attach?.(fr, { appId: id, path: url, isFront: here, isVisible: here, back: () => { if (!here()) return false; back(); return true; } });
      const detach = B.attach(fr), stop = B.onInput((f, ev) => { if (f === fr && fr.isConnected && ev.kind === 'key' && ev.type === 'keydown' && ev.key === 'Escape') back(); });
      frameOff = () => { stop(); if (typeof offApp === 'function') offApp(); detach(); };
    } else if (fr) fr.addEventListener('load', () => { try { fr.contentDocument.addEventListener('keydown', e => { if (e.key === 'Escape') { if (window.WosBack?.escape) return window.WosBack.escape(e); e.preventDefault(); back(); } }, true); } catch (e) {} });
    // The name field takes focus with a mouse and keyboard; on a phone the keyboard waits for a tap on the field.
    const fine = (() => { try { return matchMedia('(pointer: fine)').matches; } catch (e) { return false; } })();
    if (focus) requestAnimationFrame(() => { const nm = fine && card.querySelector('.wl-naming input:not([disabled])');
      if (nm) { nm.focus({ preventScroll: true }); nm.select?.(); return; }
      (card.querySelector('textarea') || card.querySelector('h2'))?.focus({ preventScroll: true }); });
  }

  function poll() {
    clearTimeout(pollT);
    if (!el || !signing() || !provider) return; // only while signing in to a chosen provider
    const mine = el, chosen = provider, at = step; // a reply for an earlier choice (Back, then another provider) is ignored
    pollT = setTimeout(async () => {
      let ok = await aiReady(PROVIDERS.find(x => x.app === chosen)?.slug);
      // Private first: Tinfoil is done once the Agent Service has the private agent (its record decides, not the
      // provider sign-in alone). A box that is not fresh never gets a default private agent recorded (wizard-agent-service
      // server/private-first.mjs), so a sign-in seen for PF_GRACE polls without one goes on; an older Agent Service
      // (no answer) keeps the sign-in rule.
      const priv = privateFirst() && chosen === PRIVATE; let own = false; // own: the private agent is there
      if (priv && el === mine) {
        const s = await pfRead();
        if (s?.private_agent) ok = own = true;
        else if (s && ok === true) { pfSeen++; ok = pfSeen >= PF_GRACE ? true : null; }
      }
      if (!el || el !== mine || step !== at || provider !== chosen) return;
      if (ok === true) {
        // The shell read its model list before this sign-in: refresh it now, so the first message (and the chat's model
        // chip) uses the AI just signed in, not an empty list cached at boot (desktop, wizard-ux#1811).
        const M = window.WosModels; if (M?.load) M.load(true).then(() => window.dispatchEvent?.(new Event('wos:models'))).catch(() => {});
        // Reconnect: this Wizard is set up already, so connected is the end; it closes by itself a moment later.
        if (reconnect) { connected = true; write('done'); log('reconnected'); paint(false); setTimeout(() => { if (el === mine && step === 'ai' && provider === chosen) close(); }, 1200); return; }
        // Access levels: the AI just picked becomes the assistant's before the Welcome goes on; when the box refuses, the
        // question is back with why. A private agent of its own (private first) stays as it is. A box without levels goes on.
        const L = at === 'ai' && !own ? levels() : null;
        if (L) {
          connected = true; linked.add(chosen); picking = chosen; paint(false); // signed in, whatever becomes of the pick
          let failed = null; try { await L.pick('app-access', levelAi({ app: chosen }).id); if (el === mine) assistant = chosen; } catch (e) { failed = L.absent(e) ? null : e || {}; }
          if (picking === chosen) picking = '';
          if (el && el === mine && step === at && !provider) { if (failed) installError = L.why(failed); paint(false); } // gone Back meanwhile: the list says which AI it is, or why not
          if (!el || el !== mine || step !== at || provider !== chosen) return;
          log('assistant:' + (failed ? failed.code || 'failed' : chosen));
          if (failed) { connected = false; provider = null; installError = L.why(failed); paint(); return; }
        }
        connected = true; if (!solo) write('ai'); linked.add(chosen); log('connected'); paint(false);
        // Standard first's Set up private AI: the private agent is ready, so the Welcome goes on (Settings: it closes).
        if (at === 'private') { setTimeout(() => { if (el === mine && step === at && provider === chosen) offerDone(); }, 1200); return; }

        setTimeout(() => { if (el && step === 'ai' && provider === chosen) { step = nextStep(); provider = null; paint(); } }, 1200); // Back cancels it
        return;
      }
      poll();
    }, privateFirst() && chosen === PRIVATE ? AHEAD_POLL_MS : POLL_MS);
  }

  function open(at = 'ai', opts = {}) {
    if (el) return;
    reconnect = !!opts.reconnect && at === 'ai';
    // Standard first: the Private AI step on its own (Settings › Privacy), or once after Connect your AI. A box whose AI
    // was connected before the Welcome (a Mac's setup) starts at it instead of the skin.
    solo = at === 'private';
    offered = solo || offerDue(); skipped = false; offerBusy = ''; offerError = ''; linked.clear(); assistant = picking = '';
    // A first-run Welcome (Connect your AI first, too) arms the private-data watch: the offer follows the first private data.
    if (!reconnect && !solo && H) privateDataWatch(H, true);
    asked = !reconnect && !solo && unnamed(); after = at; saving = false; nameError = ''; prefill = agent();
    step = asked ? 'name' : at; provider = null; connected = false; sending = false; installing = ''; installError = ''; sendError = '';
    el = document.createElement('div');
    el.className = 'wl-overlay'; el.id = 'wosWelcome';
    el.innerHTML = `<div class="wl-card" role="dialog" aria-modal="true" aria-label="${reconnect ? 'Reconnect your AI' : solo ? 'Private AI' : 'Welcome'}"></div>`;
    document.body.appendChild(el);
    document.documentElement.classList.add('wl-open');
    try { window.WizardPwaInstall?.hold(true); } catch (e) {}
    el.addEventListener('click', onClick);
    // The mic never takes focus from the box: the shell's dictation writes into the focused field.
    el.addEventListener('mousedown', e => { if (e.target.closest?.('.wl-mic')) e.preventDefault(); });
    el.addEventListener('submit', onSubmit);
    // The switches can land a moment after the Welcome opens (or change on another device): only the dots follow, so
    // a sign-in page or a typed name is never repainted away.
    try { const mine = el; tweakObs = new MutationObserver(() => { const d = mine.querySelector('.wl-dots'); if (el === mine && d) d.outerHTML = dots();
        // The switches can land after the first paint: Connect your AI then shows the question that goes with them.
        if (el === mine && step === 'ai' && !provider && !!levels() !== !!mine.querySelector('[data-wl-levels]')) paint(false); });
      tweakObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (e) { tweakObs = null; }
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && e.target.matches('textarea')) { e.preventDefault(); el.querySelector('form')?.requestSubmit(); }
      if (e.key === 'Tab') { // keep focus inside the card
        const f = [...el.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea,iframe,[tabindex]:not([tabindex="-1"])')];
        if (f.length) { const i = f.indexOf(document.activeElement); const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length; e.preventDefault(); f[n].focus(); }
      }
      e.stopPropagation(); // the shell's own shortcuts wait until the welcome is done (desktop onKey also stands down)
    });
    paint(); poll(); offerFollow(); log('open:' + at + (asked ? ':name' : '') + (reconnect ? ':reconnect' : '') + (offered ? ':offer' : ''));
    // Opened from Settings or the Setup tile: read the private first answer if boot did not, then repaint Connect your AI.
    if (!pf && (at === 'ai' || solo)) { const mine = el; pfRead().then(s => { if (!s || el !== mine) return;
      if (!solo && !offered && order().indexOf(step) <= order().indexOf('ai') && offerDue()) offered = true; // still before the offer
      if ((step === 'ai' || step === 'private') && !provider) paint(false); }); }
  }

  function close() {
    clearTimeout(pollT); clearTimeout(readyT); clearTimeout(offerT);
    micDrop(); voiceMsg = { text: '', err: false };
    frameOff(); frameOff = () => {};
    if (!el) return;
    try { tweakObs?.disconnect(); } catch (e) {} tweakObs = null;
    el.remove(); el = null;
    document.documentElement.classList.remove('wl-open');
    try { window.WizardPwaInstall?.hold(false); } catch (e) {}
  }

  // Sign in to one provider (installed first when it is not), in the step showing it.
  function choose(id) {
    installError = '';
    const at = step;
    if (isInstalled(id)) { provider = id; connected = false; paint(); poll(); return; }
    installing = id; paint(false);
    const mine = el; // a Welcome closed and reopened meanwhile (or another install) must not be taken over
    install(id).then(() => { if (el !== mine || installing !== id) return; installing = ''; if (step === at) { provider = id; connected = false; paint(); poll(); } },
      err => { if (el !== mine || installing !== id) return; installing = ''; installError = err?.message || 'Install failed.'; paint(false); });
  }

  function onClick(e) {
    const t = e.target.closest('[data-wl]'); if (!t) return;
    const act = t.dataset.wl;
    if (act === 'provider') { pfSeen = 0; choose(t.dataset.app); }
    else if (act === 'skip-ai' && step === 'ai') { skipped = !linked.size; log('ai:skipped'); step = nextStep(); provider = null; paint(); }
    else if (act === 'not-now' && reconnect) { reconnectLater(true); log('reconnect:later'); close(); }
    else if (act === 'offer' && step === 'private') answer(t.dataset.offer);
    else if (act === 'why') window.WosPrivacy?.open?.('why');
    else if (act === 'back') { clearTimeout(pollT); provider = null; paint(); }
    else if (act === 'store') { close(); H.openStore?.(); }
    else if (act === 'palette') { window.WosSkin?.set(t.dataset.id); paint(false); }
    else if (act === 'next') { step = nextStep(); log('step:' + step); paint(); }
    else if (act === 'skip-name' && step === 'name' && !saving) { log('name:skipped'); fromName(); }
    else if (act === 'mic') micTap();
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (step === 'name') { if (!saving) saveName(el.querySelector('.wl-naming input')?.value); return; }
    if (sending || take) return; // a take still open: its words land in the box first
    // An empty or blank box sends the words it shows; typed words go as typed. Send is never a dead tap here.
    const text = el.querySelector('textarea')?.value.trim() || HELLO;
    sending = true; sendError = ''; paint(false);
    if (pfBuilding()) { await readyForSend(); if (!el) return; paint(false); const t = el.querySelector('textarea'); if (t) t.value = text; }
    let item = null;
    try { item = await H.send(text); } catch (err) { console.error(err); }
    sending = false;
    // Finish only once the message is safely queued: a failed save keeps the words here and the Welcome on screen.
    if (!item) { sendError = 'That didn\u2019t send. Try again.'; paint(false); const t = el?.querySelector('textarea'); if (t) t.value = text; return; }
    write('done'); markSeen(); close(); log('sent');
    // A new box set up here (Linux; a Mac's own setup starts it itself): the same chat onboarding follows in this chat.
    if (item.sessionId && item.sessionId !== '__new__') { try { window.WosChatOnboarding?.begin?.(item.sessionId, 'linux'); } catch (e) {} }
  }

  // Back (phone back gesture / desktop Esc): leave the provider's sign-in, then step back; at the start, close.
  function back() {
    if (!el) return '';
    if (sending) return 'welcome'; // a send settles in a moment; an install keeps going in the background if Back closes
    if (saving) return 'welcome'; // the name is being saved; it settles in a moment
    if (signing() && provider) { clearTimeout(pollT); provider = null; paint(); return 'welcome'; }
    if (step === 'private' && !solo) { step = prevStep(); paint(); return 'welcome'; }
    if (step === 'hello') { micDrop(); voiceMsg = { text: '', err: false }; step = prevStep(); paint(); return 'welcome'; }
    if (asked && step === after && !saving) { clearTimeout(pollT); step = 'name'; paint(); return 'welcome'; } // back to the name
    close(); log('back:close'); return 'welcome';
  }

  // The owner already started something (a tap, a key, a recording) before the reads came back: never cover it.
  // The Welcome then waits for the next launch, like the Setup launcher it replaces.
  let acted = false;
  const act = () => { acted = true; };
  /* Standard first on a deep-linked first launch (issue 1800): a Mac's setup connects ChatGPT or Claude itself and opens
   * the first chat with ?session= (try-wizard issue 171), which keeps the Welcome away. While the box is still in its
   * first run with the AI connected and the offer unanswered, the Private AI step opens on its own over that chat, once;
   * Later or No thanks closes it back to the chat. The owner acting first leaves it for the next launch's Welcome. */
  async function deepOffer(h) {
    const [ok, setup] = await Promise.all([aiReady(), setupState()]);
    if (ok !== true || setup?.first_run !== true) { log('deeplink:none:' + ok + ':' + setup?.first_run); return; }
    await pfRead();
    if (!offerDue()) { log('deeplink:no-offer'); return; }
    // Never on the first chat (James walkthrough, 9 Dec 2026): it waits for the owner's first private data.
    log('deeplink:watch'); privateDataWatch(h, true);
  }
  /* One onboarding on two devices (try-wizard issue 342): a Wizard on a Mac is set up by the Mac's own setup, whose
   * state lives on the Wizard. While it runs, that setup page is also on this Wizard's private address under
   * /wizard-setup/, so a phone (or another browser) paired mid-setup opens it there, at the step the Mac is on, and
   * either device can finish it: never a second onboarding of its own here. Anything else at that path (every other
   * Wizard) is no answer and the Welcome below runs as before. The Mac's own window never asks (it shows that page). */
  const MAC_SETUP = '/wizard-setup/', MAC_SETUP_KIND = 'wizard-mac-setup/1';
  // The setup page notes when the phone left it (gone from the address, or not answering): for a while this device
  // then keeps today's behaviour (its own Welcome) instead of being sent back to a page that can't be reached.
  const LEFT_KEY = 'wizard.mac-setup-left-at', LEFT_MS = 10 * 60 * 1000;
  const leftSetup = () => { try { const t = Number(sessionStorage.getItem(LEFT_KEY) || 0); return t > 0 && Date.now() - t < LEFT_MS; } catch (e) { return false; } };
  let macSetup = null; // the Mac setup's answer (done: its first chat), read once at boot
  async function macSetupState() {
    if (macWindow()) return null;
    try {
      const r = await fetch(MAC_SETUP + 'api/state', { credentials: 'same-origin', cache: 'no-store', signal: tsig(3000) });
      const j = r.ok ? await r.json() : null;
      return j && j.setup === MAC_SETUP_KIND ? j : null;
    } catch (e) { return null; }
  }
  async function macSetupRunning() {
    macSetup = await macSetupState();
    if (macSetup?.done === false && leftSetup()) { log('boot:mac-setup:left'); return false; }
    return macSetup?.done === false;
  }
  // Mac setup done (try-wizard issue 342): its one first chat, which this device opens straight into once.
  const firstChat = () => (macSetup?.done === true && typeof macSetup.firstSessionId === 'string' && /^[\w.:-]{1,200}$/.test(macSetup.firstSessionId) ? macSetup.firstSessionId : '');
  function openFirstChat(sid) {
    try { const href = location.pathname + '?session=' + encodeURIComponent(sid); if (window.WizCore?.deeplink?.route?.(href)) { log('boot:first-chat'); return true; } } catch (e) {}
    return false;
  }
  // The box's newest chat on the main agent's list: its id, '' for none, null when the read failed (no answer).
  async function newestChat(ms = 4000) {
    try {
      const r = await fetch('/wizard/hermes/api/sessions?limit=1&offset=0&include_children=false', { credentials: 'same-origin', cache: 'no-store', signal: tsig(ms) });
      if (!r.ok) return null;
      const j = await r.json();
      const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.sessions) ? j.sessions : Array.isArray(j?.items) ? j.items : [];
      const id = list[0]?.id;
      return list.length ? (typeof id === 'string' ? id : '?') : '';
    } catch (e) { return null; }
  }
  /* The chat onboarding's Meet chat (wizard-ux issue 3168): Mac setup makes it with no Hermes message (its lines are
   * scripted on the device, core/chat-onboarding.js) and records it in the box's ui-preference chatOnboarding. The
   * Agent Service leaves a chat with no message out of its list on boxes without state.db (the Mac guest), so the box's
   * own record is what says this Wizard already has its first chat. { chat, open } or null (none, or no answer). */
  async function onboardingChat() {
    let o = null;
    try { o = window.WosChatOnboarding?.state || null; } catch (e) {}
    if (!o) {
      try {
        const r = await fetch('/wizard/v1/ui-preferences', { credentials: 'same-origin', cache: 'no-store', signal: tsig(4000) });
        o = r.ok ? (await r.json())?.chatOnboarding : null;
      } catch (e) { o = null; }
    }
    const chat = o && typeof o === 'object' && typeof o.chat === 'string' && /^[\w.:-]{1,200}$/.test(o.chat) ? o.chat : '';
    return chat ? { chat, open: o.at !== 'done' } : null;
  }
  // Whether the box already has a chat (a failed read is retried once, then no answer: false). An unfinished chat
  // onboarding's Meet chat is the one to open (the same step on every device); otherwise the newest chat.
  let chatId = '';
  async function hasChats() {
    const onb = typeof onboardingChat === 'function' ? onboardingChat() : Promise.resolve(null);
    let id = await newestChat();
    if (id === null) id = await newestChat(8000);   // a phone's first visit over the tailnet can be slow
    const meet = await onb;
    const newest = id && id !== '?' && /^[\w.:-]{1,200}$/.test(id) ? id : '';
    chatId = meet && (meet.open || !newest) ? meet.chat : newest;
    return !!id || !!meet;
  }
  // The phone shell (index.html): a phone joining a Wizard that is already set up gets no onboarding at all.
  const phoneShell = () => { try { return document.documentElement.dataset?.shell === 'phone' || document.documentElement.getAttribute?.('data-shell') === 'phone'; } catch (e) { return false; } };
  function boot(h) {
    if (booted || !h) return; booted = true; H = h;
    try { addEventListener('pointerdown', act, true); addEventListener('keydown', act, true); } catch (e) {}
    setTimeout(async () => {
      // Like the rest of boot: an owner who tapped, typed or is talking meanwhile is never pulled away (next launch goes).
      if (typeof macSetupRunning === 'function' && await macSetupRunning()) {
        if (acted || h.busy?.()) { log('boot:mac-setup:busy'); return; }
        log('boot:mac-setup'); try { location.replace(MAC_SETUP); } catch (e) {} return;
      }
      if (seenPending()) markSeen();
      if (h.deeplinked?.()) { log('deeplink'); if (typeof deepOffer === 'function') deepOffer(h); return; }
      let [ok, setup] = await Promise.all([aiReady(), setupState(), Promise.race([Promise.resolve(window.WizCore?.appsLoaded?.()).catch(() => {}), new Promise(r => setTimeout(r, 5000))]),
        Promise.race([Promise.resolve(window.WizConfig?.ready).catch(() => {}), new Promise(r => setTimeout(r, 5000))])]); // never wait forever on the app list or the settings
      // Private first: a private agent already made counts as connected (its provider may not be the main agent's).
      // Read before the tap/key listeners go, so the owner acting meanwhile still keeps the Welcome away.
      // (typeof: tests vm-slice boot() on its own.)
      if (ok === false && typeof pfRead === 'function' && (await pfRead())?.private_agent && privateFirst()) { ok = true; log('boot:private'); }
      // Standard first (issue 1800): whether the Private AI offer is still open is the box's answer, read before opening.
      else if (ok === true && typeof pfRead === 'function') await pfRead();
      const state = read();
      log('boot:' + ok + ':' + state + ':' + (setup?.first_run === true));
      try { removeEventListener('pointerdown', act, true); removeEventListener('keydown', act, true); } catch (e) {}
      if ((ok === false || ok === true) && (acted || h.busy?.() || h.deeplinked?.())) { log('boot:busy'); return; }
      // A Wizard that is not new only needs its AI back (issue 1750). The box decides (a reset box says first_run true
      // again, whatever this browser remembers); this device having finished counts only when the box gives no answer.
      const existing = typeof setup?.first_run === 'boolean' ? !setup.first_run : state === 'done';
      if (typeof reconnectLater === 'function') {
        if (ok === true) reconnectLater(false);
        else if (ok === false && existing && reconnectLater()) { log('boot:reconnect-later'); return; }
      }
      if (ok === false) return open('ai', { reconnect: existing });
      // A Wizard that already has a chat is not new (try-wizard issue 342): the Mac's own setup made its first chat, or
      // another device said hello. Opening here never starts a second onboarding (no name, no Pick a skin, no Say hello:
      // a second welcome chat); only the private AI offer, while the box still has it open.
      // Mac setup done (try-wizard issue 342): open its one first chat; the box's first run is never marked seen here,
      // which took the private AI offer away from the Mac too (try-wizard PR 346, reverted by PR 352). Every device that
      // opens a Wizard with a chat takes this same path instead, so none starts a second onboarding.
      // A phone that joins a Wizard already set up (Miguel, 8 Dec) gets no onboarding at all, whatever the box's first
      // run says: no Welcome, no private AI offer (the Mac has it); it opens straight into the existing first chat.
      const joining = typeof phoneShell === 'function' && phoneShell() && state !== 'done';
      if (ok === true && state !== 'done' && ((!existing && setup?.first_run === true) || joining) && await hasChats()) {
        log('boot:has-chats'); write('done');
        const sid = firstChat() || chatId;
        if (sid && !acted && !h.busy?.()) openFirstChat(sid);
        if (!joining && offerDue()) privateDataWatch(h, true);
        return;
      }
      if (ok === true && state !== 'done' && !existing && (state === 'ai' || setup?.first_run === true)) { privateDataWatch(h, true); return open('look'); }
    }, 0);
  }

  // The first thread exists on the agent a moment after the message is saved. Open it only once the agent knows it
  // (or its first run has started), so the window never lands on a "thread is no longer here" placeholder.
  // The owner moving on (a tap or a key elsewhere) cancels it: a late open must never pull them back to Chats.
  async function whenThreadExists(sid, open, ms = 90000) {
    const end = Date.now() + ms;
    let moved = false; const move = () => { moved = true; };
    setTimeout(() => { try { addEventListener('pointerdown', move, true); addEventListener('keydown', move, true); } catch (e) {} }, 0);
    const stop = () => { try { removeEventListener('pointerdown', move, true); removeEventListener('keydown', move, true); } catch (e) {} };
    try { return await waitThread(sid, open, end, () => moved); } finally { stop(); }
  }
  async function waitThread(sid, open, end, moved) {
    while (Date.now() < end) {
      if (moved()) { log('thread:moved'); return; }
      try {
        const r = await fetch(`/wizard/hermes/api/sessions/${encodeURIComponent(sid)}/messages`, { credentials: 'same-origin', cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if ((j?.data || []).length) { log('thread:open'); return open(sid); }
      } catch (e) {}
      await new Promise(r => setTimeout(r, 1000));
    }
    log('thread:timeout');
  }

  /* The private AI offer waits for private data (James walkthrough, 9 Dec 2026: it showed with the very first message,
   * before the owner had anything private here). It opens once, on its own, when the owner first connects private
   * data: a chat network in Messenger, or a Google or Microsoft account (mail, calendar). Each app answers with the
   * names of the accounts it holds, on the same owner routes Connected accounts' Agent access screen reads
   * (wizard-messenger#342 /api/agent-levels, wizard-google#30 and wizard-microsoft#10 /api/panel/agent-access); no
   * tokens, nothing kept here. A Wizard that already held such data when this first looked, and is past its first
   * run, is never interrupted. Stops for good once the box has an answer (Set up, Later, No thanks). */
  const DATA_APPS = [
    { id: 'messenger', path: 'api/agent-levels', headers: {} },
    { id: 'wizard-google', path: 'api/panel/agent-access', headers: { 'X-Wizard-Agent-Access': '1' } },
    { id: 'wizard-microsoft', path: 'api/panel/agent-access', headers: { 'X-Wizard-Agent-Access': '1' } },
  ];
  const DATA_POLL_MS = 15000, DATA_TICKS = 480;   // up to two hours a go; an app installed or the window focused starts it again
  let dataT = 0, dataLooked = false, dataWatching = false, dataArmed = false, dataDone = false;
  async function privateData(h) {
    for (const a of DATA_APPS) {
      const url = h?.app?.(a.id)?.url; if (!url) continue;
      try {
        const r = await fetch(String(url).replace(/\/?$/, '/') + a.path, { credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          headers: { Accept: 'application/json', ...a.headers }, signal: tsig(5000) });
        if (!r.ok) continue;
        const j = await r.json();
        if (Array.isArray(j?.accounts) && j.accounts.length) return a.id;
      } catch (e) {}
    }
    return '';
  }
  function privateDataWatch(h, firstRun) {
    if (dataWatching) return;
    dataWatching = true;
    let ticks = 0;
    const stop = why => { dataWatching = false; log('data:' + why); };
    const again = () => { if (++ticks >= DATA_TICKS) return stop('rest'); dataT = setTimeout(tick, DATA_POLL_MS); };
    if (!dataArmed) {
      dataArmed = true;
      const wake = () => { if (!dataWatching && !dataDone) privateDataWatch(h, firstRun); };
      try { addEventListener('wizard:apps', wake); addEventListener('focus', wake); } catch (e) {}
    }
    const tick = async () => {
      dataT = 0;
      if (!offerDue()) { dataDone = true; return stop('answered'); }
      if (!DATA_APPS.some(a => h?.app?.(a.id)?.url)) return stop('no-apps');   // until one is installed
      if (document.hidden) return again();
      const found = await privateData(h);
      const first = !dataLooked; dataLooked = true;
      if (!found) return again();
      if (first && !firstRun) { dataDone = true; return stop('had:' + found); }   // not new here: never interrupt an existing Wizard
      if (el || h.busy?.()) return again();                             // after the Welcome or a reply, not over it
      // The chat onboarding (core/chat-onboarding.js) shows it in its Messages step: not over its earlier steps.
      if (window.WosChatOnboarding?.holdsPrivateOffer?.()) return again();
      // (no answer from the box: keep watching; only its answer settles it)
      const last = pf, fresh = await pfRead();
      if (!fresh) { pf = last; return again(); }
      if (el) return again();
      dataDone = true; dataWatching = false;
      if (!offerDue()) { log('data:no-offer'); return; }
      log('data:offer:' + found); open('private');
    };
    tick();
  }

  /* Settings › Privacy (standard first, issue 1800): after Later, one row, "Finish setting up private AI", which opens
   * the Private AI step on its own. A minimal row for now; the full Privacy page (wizard-ux issue 1801) builds on it.
   * The box's answer is read when Settings asks, at most once a minute (sooner after a miss). */
  let pfAt = 0, pfAsking = false;
  const finishDue = () => {
    if (!pfAsking && Date.now() - pfAt > (pf ? 60000 : 15000)) { pfAsking = true; pfRead().then(() => { pfAt = Date.now(); pfAsking = false; try { window.WosSettings?.refresh?.(); } catch (e) {} }); }
    // Where private mode's Settings › Privacy is loaded (wizard-ux issue 1801), its Private mode row says Finish setting up.
    return pf?.offer === 'later' && !pf?.private_agent && !window.WosPrivacy?.on?.();
  };
  try {
    window.WosSettings?.register?.({ id: 'private-ai-finish', page: 'privacy', aliases: ['privacy', 'private-ai'], available: finishDue,
      html: () => `<div class="st-group"><button type="button" class="st-row wz-row" data-private-ai-finish><span class="st-tx"><b>Finish setting up private AI</b><small>Private AI runs in sealed hardware: only you can see your messages and data.</small></span><span class="st-go">›</span></button></div>`,
      // Another device may have finished it (or said No thanks) meanwhile: ask the box again before opening.
      act(ctx, t) { if (!t?.closest?.('[data-private-ai-finish]') || !H) return false;
        pfRead().then(s => { pfAt = Date.now(); if (s?.offer === 'later' && !s?.private_agent) open('private'); else try { window.WosSettings?.refresh?.(); } catch (e) {} });
        return true; } });
  } catch (e) { console.error(e); }

  // The Setup tile opens the Setup page (Get set up, wizard-ux issue 1837), not this Welcome; the Welcome still opens by
  // itself while no AI is signed in.
  window.WosWelcome = { whenThreadExists, aiConnected, boot, back, open: (at) => open(at || 'ai'), close, get active() { return !!el; }, get log() { return window.__welcomeLog || []; } };
})();
