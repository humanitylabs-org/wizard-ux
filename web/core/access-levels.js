/* Access levels (wizard-agent-service issue 1089, switch wizard/access-levels, off by default).
 *
 * What an agent can reach and which AI it uses are two choices. Settings › AI gets one row per level; a tap picks its AI
 * and the level keeps everything else. The Agent Service (server/access-levels.mjs) owns the rules and the answer:
 *   GET  /wizard/v1/access-levels   { on, separate_accounts, levels: [{ level, agent, ai, starts_with, choices, kept_by,
 *                                     status }], private_agents }
 *   POST /wizard/v1/access-levels   { level, ai }
 * The Welcome asks for the assistant's AI only (core/welcome.js) and uses sees() and pick() from here.
 *
 * Also here: the card of one repair a Machine Access agent asked for (WIZARD_ACTION_V1 with app `repair`, drawn by
 * core/action-cards.js). What it would run comes from GET /wizard/v1/repairs/<id>; Approve is the owner's POST. */
(() => {
  'use strict';
  if (window.WosAccessLevels) return;
  const ID = 'wizard/access-levels', STATE = '/wizard/v1/access-levels', REPAIRS = '/wizard/v1/repairs/', FRESH_MS = 15000, LIVE_MS = 2500, WAIT_MS = 120000;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const on = () => { try { return String(document.documentElement?.dataset?.tweaks || '').split(' ').includes(ID); } catch (_) { return false; } };
  // A key per tap: without it the shell's write guard (core/write-guard.js) answers the same pick from its cache.
  const newKey = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  async function ask(url, body, ms = 15000) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const r = await window.fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: stop.signal, ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newKey() }, body: JSON.stringify(body) } : {}) });
      const d = await r.json().catch(() => null);
      if (r.ok && d && typeof d === 'object') return d;
      throw Object.assign(Error(String(d?.error || r.status)), { status: r.status, code: d?.error });
    } finally { clearTimeout(timer); }
  }

  /* ---- what the AI's company could receive, in one sentence ---- */
  const LEVELS = {
    'app-access': { title: 'Your assistant', what: 'Uses your apps to answer you.',
      sees: n => `${n} will see the app data your assistant uses to answer you.`, sealed: n => `${n} runs in sealed hardware: no company can see the app data your assistant uses.` },
    'no-app-access': { title: 'Work without your apps', what: 'For research and writing. It can’t open your apps or their data.',
      sees: n => `${n} will see what you type and the files you give it, and nothing from your apps.`, sealed: n => `${n} runs in sealed hardware: no company can see what you type.` },
    'machine-access': { title: 'Repairs', what: 'Checks and repairs this Wizard with fixed commands. You approve every change.',
      sees: n => `${n} will see which apps you have and what each check or repair prints.`, sealed: n => `${n} runs in sealed hardware: no company can see what a check or repair prints.` },
  };
  const sees = (level, ai) => !LEVELS[level] || !ai ? '' : ai.id === 'local' ? 'This AI runs on your Wizard, so nothing leaves it.' : (ai.private ? LEVELS[level].sealed : LEVELS[level].sees)(ai.name);

  /* ---- Settings › AI ---- */
  const S = { doc: null, at: 0, reading: null, busy: '', err: {}, down: false, timer: 0, turn: 0, flipped: -Infinity }; // turn: an answer asked for before a pick never draws over it
  // The box reads the switch from the Look file, which the shell saves a moment after the tap (core/look-sync.js).
  const settling = () => Date.now() - S.flipped < 15000;
  const repaint = () => window.WosSettings?.refresh?.();
  const shown = () => { try { return document.visibilityState === 'visible' && !!document.querySelector('[data-al-levels]'); } catch (_) { return false; } };
  function read(force) {
    if (S.reading || S.busy || (!force && S.at && Date.now() - S.at < (S.doc ? FRESH_MS : LIVE_MS))) return S.reading;
    S.at = Date.now();
    const turn = S.turn;
    return S.reading = ask(STATE).then(d => { if (S.turn !== turn) return; S.doc = d; S.down = false; }, e => { if (S.turn !== turn) return; S.down = e.status !== 404; if (!S.down) S.doc = { on: false }; }).finally(() => { S.reading = null; S.at = Date.now(); follow(); repaint(); });
  }
  // An agent that is starting or not running (it may come back by itself), a box that did not answer, or one that has not seen the switch yet: asked again while the page is open.
  function follow() {
    clearTimeout(S.timer); S.timer = 0;
    const some = status => S.doc?.levels?.some(l => l.status === status);
    const ms = S.down || (S.doc?.on === false && settling()) || some('starting') ? LIVE_MS : some('error') ? FRESH_MS : 0;
    if (ms) S.timer = setTimeout(() => { S.timer = 0; if (on() && shown()) void read(true); }, ms);
  }
  const WHY = { ai_set_in_hermes: 'Your assistant uses an AI address set in Hermes. Change it there first.', ai_not_connected: 'That AI isn’t connected any more.', runtime_unavailable: 'This Wizard can’t start another agent yet. Update it, then try again.',
    unclear: 'No clear answer from your Wizard. Try again.' };
  const why = e => WHY[e?.code] || 'That didn’t work. Your AI is as it was. Try again.';
  // The box has no levels (an older Agent Service, or its switch is off there): nothing was refused.
  const absent = e => e?.status === 404 || e?.code === 'access_levels_off';
  // Only a refusal (4xx, or one WHY knows) is a clear no. After a timeout, a lost line or a 5xx the pick may have been
  // made: the box says which AI it is now.
  async function unclear(e, level, ai) {
    if (absent(e) || Object.hasOwn(WHY, e.code) || (e.status >= 400 && e.status < 500)) throw e;
    const now = await ask(STATE).catch(() => null);
    if (now?.levels?.find(l => l.level === level)?.ai?.id === ai) return now;
    S.doc = now; S.down = !now; S.at = Date.now();
    throw Object.assign(Error('unclear'), { code: 'unclear' });
  }
  async function pick(level, ai) {
    S.turn++;
    const d = await ask(STATE, { level, ai }, WAIT_MS).catch(e => unclear(e, level, ai)).finally(() => { S.turn++; });
    S.doc = d; S.at = Date.now(); S.down = false;
    // The chat's model list and the agents list were read before this; a read under way would answer load(true) too.
    const again = async M => { await M?.loading?.catch?.(() => {}); await M?.load?.(true); };
    void again(window.WosModels).then(() => window.dispatchEvent(new Event('wos:models'))).catch(() => {});
    void again(window.WosAgents).catch(() => {});
    return d;
  }
  async function choose(level, ai) {
    const l = S.doc?.levels?.find(x => x.level === level);
    if (S.busy || (l?.ai?.id === ai && l.status !== 'error')) return; // after a failed start the same tap tries again
    S.busy = `${level}:${ai}`; S.err = {}; repaint();
    try { await pick(level, ai); } catch (e) { S.err = { [level]: why(e) }; }
    S.busy = ''; follow(); repaint();
  }
  // What keeps it apart, never more than the Agent Service saw on the box itself.
  const KEPT = { account: 'Runs on a Linux account of its own.', container: 'Runs in a container of its own. This Wizard has no separate Linux account for it.', shared: 'Runs on the same Linux account as the rest of this Wizard.' };
  const stateLine = l => l.status === 'starting' ? 'Starting…' : l.status === 'error' ? 'Not running right now. Tap its AI to try again.' : l.status === 'stopped' ? 'Not running right now.' : l.agent ? KEPT[l.kept_by] || '' : '';
  function rowHtml(l) {
    const t = LEVELS[l.level]; if (!t) return '';
    const going = S.busy.startsWith(l.level + ':') ? S.busy.slice(l.level.length + 1) : '', now = going || l.ai?.id || '';
    const ai = l.choices.find(c => c.id === now) || l.ai || l.starts_with;
    const chips = l.choices.map(c => `<button type="button" class="al-ai" role="radio" aria-checked="${c.id === now}" data-al-pick="${esc(l.level)}:${esc(c.id)}"${S.busy || l.unavailable ? ' disabled' : ''}>${esc(c.name)}${c.private ? '<small>Private</small>' : ''}</button>`).join('');
    const line = going ? 'One moment…' : !l.agent && l.starts_with ? `Not set up yet. ${l.starts_with.id === S.doc.levels.find(x => x.level === 'app-access')?.ai?.id ? `Tap ${l.starts_with.name} to use the same AI as your assistant, or pick another.` : 'Pick its AI.'}` : stateLine(l);
    return `<section class="al-row" data-al-level="${esc(l.level)}"><b>${esc(t.title)}</b><p>${esc(t.what)}</p>`
      + (chips ? `<div class="al-ais" role="radiogroup" aria-label="${esc(`AI for: ${t.title}`)}">${chips}</div>` : '')
      + (l.unavailable ? `<p class="al-sees">${esc(WHY.runtime_unavailable)}</p>` : `${ai ? `<p class="al-sees">${esc(sees(l.level, ai))}</p>` : ''}${line ? `<p class="al-kept" role="status">${esc(line)}</p>` : ''}`)
      + (S.err[l.level] ? `<p class="al-err" role="alert">${esc(S.err[l.level])}</p>` : '') + '</section>';
  }
  const connect = text => `<a class="st-row wz-row" href="/wizard-os-home/store/index.html?kind=connections" target="_blank" rel="noopener"><span class="st-tx"><b>Connect another AI</b><small>${esc(text)}</small></span><span class="st-go">›</span></a>`;
  function html() {
    void read(false);
    if (!S.timer && !S.reading && !S.busy) follow(); // drawn again after the page was closed
    const d = S.doc, wrap = inner => `<div class="st-group" data-al-levels><h4>Which AI does what</h4>${inner}</div>`;
    if (!d) return wrap(`<p class="al-note" role="status">${S.down ? 'Your Wizard isn’t answering. Trying again…' : 'Checking your AIs…'}</p>`);
    if (!d.on || !Array.isArray(d.levels)) return wrap(`<p class="al-note" role="status">${settling() ? 'Turning it on…' : 'Update this Wizard to choose an AI for each kind of work.'}</p>`);
    const noPrivate = !d.levels.some(l => l.choices.some(c => c.private));
    return wrap(`<p class="al-note">Changing the AI never changes what it can reach.</p>${d.levels.map(rowHtml).join('')}${connect(noPrivate ? 'A private AI like Tinfoil is best for your assistant.' : 'From the App Store.')}`
      + (d.private_agents?.length ? `<p class="al-note">${esc(d.private_agents.map(a => a.label).join(', '))} stays separate: a private agent only uses private AI.</p>` : ''));
  }
  function act(ctx, el) {
    const b = el?.closest?.('[data-al-pick]'); if (!b) return false;
    const [level, ai] = b.dataset.alPick.split(':'); void choose(level, ai); return true;
  }

  /* ---- the card of one repair ---- */
  const cards = new Map(); // id -> { doc, at, reading, gone, busy, err, timer, turn }; turn: as in S
  const cardOf = id => { let c = cards.get(id); if (!c) cards.set(id, c = { doc: null, at: 0, reading: null, gone: false, busy: false, err: '', timer: 0, turn: 0 }); return c; };
  const OPEN = ['waiting', 'running'];
  const paint = () => window.WosActionCards?.paint?.();
  const onScreen = id => { try { return document.visibilityState === 'visible' && !!document.querySelector(`[data-action-card="repair/${id}"]`); } catch (_) { return false; } };
  function readCard(id, force) {
    const c = cardOf(id);
    if (c.reading || c.busy || c.gone || (c.doc && !OPEN.includes(c.doc.status)) || (!force && c.at && Date.now() - c.at < (c.doc ? FRESH_MS : LIVE_MS))) return;
    c.at = Date.now();
    const turn = c.turn;
    c.reading = ask(REPAIRS + id).then(d => { if (c.turn === turn) c.doc = d; }, e => { c.gone = e.status === 404 && !settling(); }).finally(() => {
      c.reading = null; c.at = Date.now(); followCard(id); paint();
      if (c.turn !== turn) readCard(id, true); // answered meanwhile: what was read is from before
    });
  }
  function followCard(id) {
    const c = cardOf(id); clearTimeout(c.timer); c.timer = 0;
    if (c.gone || (c.doc && !OPEN.includes(c.doc.status))) return;
    c.timer = setTimeout(() => { c.timer = 0; if (on() && onScreen(id)) readCard(id, true); }, c.doc?.status === 'waiting' ? FRESH_MS : LIVE_MS);
  }
  const appName = id => { for (const k of ['mobile', 'desktop']) { const a = window.WizCore?.apps?.(k)?.APPS?.find(x => x?.id === id); if (a?.name) return a.name; } return id; };
  const DOES = { start: a => `Start ${a}`, stop: a => `Stop ${a}`, restart: a => `Restart ${a}`, update: a => `Update ${a}`, 'start-all': () => 'Start every app', 'runtipi-restart': () => 'Restart the app system' };
  const MEANS = { stop: 'It stays off until you start it again.', restart: 'It is away for a moment.', update: 'It is away while it updates.', 'runtipi-restart': 'All your apps are away for a few minutes.' };
  const OVER = { running: ['', 'Working on it…'], done: ['ok', '✓ Done'], failed: ['no', 'It didn’t work'], declined: ['no', 'You said no. Nothing ran.'], expired: ['no', 'Expired. Nothing ran.'] };
  function rows(id) {
    if (!/^repair_[a-f0-9]{24}$/.test(id)) return '';
    const c = cardOf(id), d = c.doc;
    readCard(id, false);
    if (!c.timer && !c.reading) followCard(id); // drawn again after its chat was closed
    if (!d || c.gone || !DOES[d.command]) return '';
    const head = `<div class="ch-act-h"><span class="ch-act-app">Repair</span></div><b class="ch-act-t">${esc(DOES[d.command](appName(d.app)))}</b>`;
    if (d.status !== 'waiting') { const [tone, says] = OVER[d.status] || ['no', 'No longer waiting']; return `${head}<p class="ch-act-st ${tone}" role="status">${says}</p>${d.output ? `<details class="al-out"><summary>What it printed</summary><pre>${esc(d.output)}</pre></details>` : ''}`; }
    const off = c.busy ? ' disabled' : '';
    return `${head}<p class="ch-act-note">${esc(MEANS[d.command] || 'Nothing runs until you approve.')}</p>${c.err ? `<small class="ch-act-err" role="alert">${esc(c.err)}</small>` : ''}`
      + `<div class="ch-act-btns"><button type="button" class="ch-act-btn pri" data-act="rp-yes"${off}>${c.busy ? 'One moment…' : 'Approve'}</button><button type="button" class="ch-act-btn no" data-act="rp-no"${off}>No</button></div>`;
  }
  async function answer(id, approve) {
    const c = cardOf(id); if (c.busy || c.doc?.status !== 'waiting') return;
    c.busy = true; c.err = ''; c.turn++; paint();
    try { c.doc = await ask(REPAIRS + id, { approve }); } catch (e) { c.err = e.status === 409 ? '' : 'No answer from your Wizard. Look again before you try once more.'; c.at = 0; }
    c.busy = false; c.turn++; paint(); followCard(id);
    if (!c.at) readCard(id, true);
  }
  const card = Object.freeze({ APP: 'repair', label: 'Repair', on, rows, tap: (act, id) => { if (act === 'rp-yes' || act === 'rp-no') void answer(id, act === 'rp-yes'); } });

  let was = on();
  try {
    window.WosSettings?.register?.({ id: 'access-levels', page: 'ai', aliases: ['access-levels', 'which-ai', 'machine-access'], available: on, html, act });
    document.addEventListener('visibilitychange', () => { if (!on()) return; if (shown()) void read(true); for (const id of cards.keys()) if (onScreen(id)) readCard(id, true); });
    addEventListener('wos:tweak-choice', () => setTimeout(() => {
      if (on() !== was) { was = on(); S.flipped = Date.now(); S.at = 0; for (const c of cards.values()) { c.gone = false; c.at = 0; } }
      repaint(); paint();
    }, 0));
  } catch (e) { console.error(e); }
  window.WosAccessLevels = Object.freeze({ on, sees, pick, why, absent, card });
})();
