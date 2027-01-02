/* Settings → Schedules → App checks: one read-only action of one app, on a schedule, with no chat and no agent
 * (wizard-agent-service issue 1035, switch wizard/scheduled-app-checks). Every request, reading the list too, goes to
 * the App Manager's owner door (store-install/_app-checks): it alone can tell the owner's own device from a program on
 * the box. Both shells load it; with the switch off it draws and asks nothing. */
(() => {
  'use strict';
  const S = window.WosSettings;
  if (!S || window.WosAppChecks) return;
  const ID = 'wizard/scheduled-app-checks';
  const API = new URL('../store-install/_app-checks', document.currentScript?.src || location.href).href;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const on = () => (document.documentElement?.dataset?.tweaks || '').split(' ').includes(ID);
  const states = new WeakMap();
  const state = ctx => { if (!states.has(ctx)) states.set(ctx, { sheet: null, busy: '', error: '' }); return states.get(ctx); };
  let checks = null, notifications = true, error = '', loading = null;

  // A read is a GET: the shell's write guard answers a repeated POST from its cache. A change is a POST with a key of its
  // own per tap, so a second Check now is a second one (the guard still stops a loop).
  const newKey = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  async function ask(body) {
    const read = body.op === 'list' || body.op === 'actions';
    const r = await fetch(read ? `${API}?op=${body.op}` : API, { credentials: 'same-origin', cache: 'no-store', ...(read ? {} : { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1', 'Idempotency-Key': newKey() }, body: JSON.stringify(body) }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    const said = d.message || d.error?.message || (typeof d.error === 'string' ? d.error : '');
    // An older App Manager or Agent Service has no such route (or takes no GET on it).
    const old = r.status === 404 && !d.message || r.status === 405 || said === 'bad app id';
    throw Object.assign(Error(old ? 'App checks need the newest Wizard. Update it in About & updates.' : said || `Could not reach app checks (${r.status})`), { old });
  }
  // Just switched on: the Agent Service reads the switch every few seconds, so a first "not there" is asked again.
  const list = (tries = 2) => ask({ op: 'list' }).catch(async e => { if (!e.old || !tries) throw e; await new Promise(r => setTimeout(r, 2500)); return list(tries - 1); });
  let shown = '';
  function load() {
    return loading ||= list().then(d => { checks = Array.isArray(d.checks) ? d.checks : []; notifications = d.notifications !== false; error = ''; },
      e => { error = e.message; }).finally(() => {
      loading = null; follow();
      const now = JSON.stringify([checks, notifications, error]);
      if (now !== shown) { shown = now; S.refresh(); }
    });
  }
  // While the page is open: a run under way is read until it is done, with growing gaps, and a check whose time comes is
  // read then. Closed or hidden, nothing is asked; opening the page (enter) or drawing it again starts this over.
  const GAPS = [700, 1000, 1500, 2500, 4000, 6000, 10000];
  const watching = new Set();
  let timer = 0, turn = 0;
  const running = c => c.lastRun?.outcome === 'running';
  const seen = ctx => !ctx.root?.getClientRects || ctx.root.getClientRects().length > 0;
  function follow() {
    clearTimeout(timer); timer = 0;
    if (!on() || ![...watching].some(seen)) { turn = 0; return; }
    const next = Math.min(...(checks || []).map(c => Date.parse(c.nextRun)).filter(Number.isFinite)) - Date.now();
    let wait;
    if (checks?.some(running) || next <= 0) wait = GAPS[Math.min(turn++, GAPS.length - 1)];
    else { turn = 0; if (next > 864e5) return; wait = next + 500; }
    timer = setTimeout(() => { timer = 0; if ([...watching].some(seen)) void load(); }, wait);
  }

  const button = (action, label, id = '', attrs = '') => `<button type="button" data-ac="${action}" data-ac-id="${esc(id)}" ${attrs}>${esc(label)}</button>`;
  const time = v => { const d = new Date(v); return Number.isFinite(d.getTime()) ? d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', timeZone: window.WizConfig?.timeZone?.() || undefined }) : ''; };
  const scope = c => [c.appName || c.app, c.title || c.tool, ...Object.values(c.input || {})].map(String).join(' · ');
  function lastText(c) {
    const r = c.lastRun;
    if (!r) return 'Last check · not yet';
    if (r.outcome === 'running') return 'Checking…';
    const got = (r.result || []).map(x => `${x.label}: ${x.value}`).join(', ');
    return [`Last check ${time(r.finishedAt || r.scheduledFor)}`, got, r.outcome === 'unchanged' ? 'No change' : '', r.error].filter(Boolean).join(' · ');
  }
  function row(c, busy) {
    const off = busy ? 'disabled' : '';
    return `<article class="sc-row" data-ac-row="${esc(c.id)}"><div class="sc-head"><div class="st-tx"><b>${esc(c.name)}</b><small>${esc(window.WosSchedules?.whenText?.(c.when) || '')}${c.timezone ? ` · ${esc(c.timezone)}` : ''}</small></div>${c.stopped ? '' : button('toggle', c.enabled ? 'On' : 'Off', c.id, `role="switch" aria-label="${esc(c.name)}" aria-checked="${!!c.enabled}" ${off}`)}</div>
      <div class="sc-chat">${esc(scope(c))}</div>${c.stopped ? `<p class="sc-error" role="status">${esc(c.stopped)}</p>` : ''}
      <p class="sc-last">${esc(lastText(c))}<br>${esc(c.nextRun ? `Next ${time(c.nextRun)}` : 'Next · none')}</p>
      <div class="st-actions">${c.stopped ? '' : button('run', 'Check now', c.id, busy || running(c) ? 'disabled' : '')}${button('edit', c.stopped ? 'Approve again' : 'Edit', c.id, off)}${button('remove', 'Remove', c.id, off)}</div></article>`;
  }

  const appOf = d => d.apps?.find(a => a.id === d.app);
  const actionOf = d => appOf(d)?.actions.find(a => a.tool === d.tool);
  const key = f => JSON.stringify(f.path);
  function draftFor(c) {
    const w = c?.when || { cron: '0 9 * * *' };
    return { id: c?.id || '', apps: null, app: c?.app || '', tool: c?.tool || '', input: { ...c?.input }, found: null, fields: (c?.fields || []).map(f => ({ ...f })),
      name: c?.name || '', notify: c?.notify || 'always', kind: w.every ? 'every' : w.once ? 'once' : 'cron', timing: String(w.every || w.once || w.cron), timezone: c?.timezone || '' };
  }
  const select = (field, label, value, options, attrs = '') => `<label>${esc(label)}<select data-ac-field="${esc(field)}" ${attrs}>${options.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  const text = (field, label, value, attrs = '') => `<label>${esc(label)}<input data-ac-field="${esc(field)}" value="${esc(value)}" ${attrs}></label>`;
  function inputHtml(d, i) {
    const label = i.label.charAt(0).toUpperCase() + i.label.slice(1) + (i.required ? '' : ' (optional)'), value = d.input[i.name] ?? '';
    if (i.choices || i.type === 'boolean') return select('in:' + i.name, label, value, [['', 'Choose'], ...(i.choices || [true, false]).map(v => [v, v === true ? 'Yes' : v === false ? 'No' : v])]);
    return text('in:' + i.name, label, value, i.type === 'string' ? 'maxlength="500"' : 'inputmode="decimal"') + (i.description ? `<p class="st-note">${esc(i.description)}</p>` : '');
  }
  function editHtml(d) {
    if (!d.apps) return '<p role="status">Reading your apps…</p>';
    if (!d.apps.length) return '<p>None of your apps offers a read-only action yet. An app has to mark an action as read-only before it can be scheduled here.</p>';
    const app = appOf(d), action = actionOf(d);
    const shown = d.found || d.fields;
    return `${select('app', 'App', d.app, [['', 'Choose an app'], ...d.apps.map(a => [a.id, a.name])])}
      ${app ? select('tool', 'What to read', d.tool, [['', 'Choose'], ...app.actions.map(a => [a.tool, a.title])]) : ''}
      ${action ? `${action.description ? `<p class="st-note">${esc(action.description)}</p>` : ''}${action.inputs.map(i => inputHtml(d, i)).join('')}
      <div class="st-actions">${button('look', d.found ? 'Read it again' : 'Read it once')}</div>` : ''}
      ${action && shown.length ? `<fieldset class="ac-fields"><legend>What to tell you (up to 5)</legend>${shown.map(f => `<label class="ac-pick"><input type="checkbox" data-ac-pick="${esc(key(f))}" ${d.fields.some(x => key(x) === key(f)) ? 'checked' : ''}><span><b>${esc(f.label)}</b>${f.value === undefined ? '' : `<small>${esc(f.value)}</small>`}</span></label>`).join('')}</fieldset>` : ''}
      ${action && d.found && !d.found.length ? '<p class="st-note">The app answered, but with nothing that can be reported.</p>' : ''}
      ${action && d.fields.length ? `${select('notify', 'Tell me', d.notify, [['always', 'Every time'], ['changed', 'Only when it changes']])}
      ${select('kind', 'When', d.kind, [['cron', 'At a time (cron)'], ['every', 'Every few minutes'], ['once', 'Once']])}
      ${text('timing', 'Time or interval', d.timing, 'required aria-describedby="ac-timing"')}<p id="ac-timing" class="st-note">Cron: 0 9 * * * = every day 09:00. Interval: 5 minutes or more. Once: date and time with Z or an offset.</p>
      ${text('name', 'Name', d.name, 'maxlength="80" required')}
      <p class="st-note">You approve only this: read “${esc(action.title)}” from ${esc(app.name)} and tell you ${esc(d.fields.map(f => f.label).join(', '))}. It can’t change anything, and the app keeps its keys. Any other change needs your approval again.</p>` : ''}`;
  }
  function sheetHtml(s) {
    const sh = s.sheet; if (!sh) return '';
    const ready = sh.type === 'edit' && actionOf(sh.draft) && sh.draft.fields.length;
    const title = sh.type === 'remove' ? 'Remove app check?' : sh.draft.id ? 'Edit app check' : 'New app check';
    const body = sh.type === 'remove' ? `<p>${esc(sh.check.name)} will stop. The app and its account stay as they are.</p>` : `<fieldset ${s.busy ? 'disabled' : ''}>${editHtml(sh.draft)}</fieldset>`;
    const go = sh.type === 'remove' ? button('confirm-remove', 'Remove', sh.check.id, s.busy ? 'disabled' : '') : ready ? button('approve', s.busy === 'approve' ? 'Approving…' : 'Approve', '', s.busy ? 'disabled' : '') : '';
    return `<div class="st-confirm-scrim sc-scrim"><section class="st-confirm sc-sheet" role="${sh.type === 'remove' ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="ac-title"><h3 id="ac-title">${title}</h3>${body}${s.busy === 'look' ? '<p role="status">Asking the app…</p>' : ''}${s.error ? `<p class="sc-error" role="alert">${esc(s.error)}</p>` : ''}<div class="st-actions">${button('close', 'Cancel')}${go}</div></section></div>`;
  }
  function html(ctx) {
    const s = state(ctx);
    if (!checks && !error) void load();
    else if (!timer && !loading && watching.has(ctx)) follow();
    return `<div class="st-group sc-group" data-app-checks><h4>App checks</h4><p class="st-note">Read one thing from one app on a schedule. No chat runs, and the app keeps its keys.</p>
      <div class="st-actions">${button('new', 'New app check', '', s.busy || !checks ? 'disabled' : '')}</div>
      ${error ? `<p class="sc-error" role="alert">${esc(error)}</p>${button('reload', 'Try again')}` : ''}
      ${checks?.length && !notifications ? '<p class="st-note">No Notifications app is running, so results show only here.</p>' : ''}
      ${checks ? checks.length ? checks.map(c => row(c, s.busy)).join('') : '<p class="st-empty">No app checks yet.</p>' : ''}
      ${s.error && !s.sheet ? `<p class="sc-error" role="alert">${esc(s.error)}</p>` : ''}${sheetHtml(s)}</div>`;
  }

  function focus(ctx, selector) { requestAnimationFrame(() => { if (!document.activeElement?.closest?.('.sc-sheet')) ctx.root?.querySelector(selector)?.focus({ preventScroll: true }); }); }
  // The sheet goes; an answer still on its way for it is not waited for. A change under way is.
  function drop(s) {
    s.sheet = null; s.error = '';
    if (s.busy === 'apps' || s.busy === 'look') { s.job = null; s.busy = ''; }
  }
  function close(ctx) {
    const s = state(ctx); if (!s.sheet) return false;
    drop(s); ctx.render(); focus(ctx, '[data-ac="new"]'); return true;
  }
  async function work(ctx, what, fn) {
    const s = state(ctx); if (s.busy) return;
    const job = s.job = {};
    s.busy = what; s.error = ''; ctx.render();
    try { await fn(s); } catch (e) { if (s.job === job) s.error = e.message || 'That did not work'; }
    finally { if (s.job === job) { s.job = null; s.busy = ''; ctx.render(); } }
  }
  // A list read already on its way may be older than what was just saved.
  const reload = async () => { if (loading) await loading; await load(); };
  function values(d) {
    const input = {};
    for (const i of actionOf(d).inputs) {
      const v = d.input[i.name];
      if (v === undefined || v === '') continue;
      const same = i.choices?.find(c => String(c) === String(v));
      input[i.name] = same !== undefined ? same : i.type === 'boolean' ? String(v) === 'true' : i.type === 'number' || i.type === 'integer' ? Number(v) : v;
    }
    return input;
  }
  function open(ctx, check) {
    const s = state(ctx), sh = s.sheet = { type: 'edit', draft: draftFor(check) };
    work(ctx, 'apps', async () => {
      const d = await ask({ op: 'actions' });
      if (s.sheet !== sh) return;
      sh.draft.apps = d.apps || [];
      // Gone, or no longer read-only: the owner chooses again.
      if (!actionOf(sh.draft)) Object.assign(sh.draft, { tool: '', input: {}, fields: [], ...(appOf(sh.draft) ? {} : { app: '' }) });
    }).then(() => focus(ctx, '[data-ac-field="app"]'));
    focus(ctx, '[data-ac="close"]');
  }
  function act(ctx, el) {
    const b = el.closest('[data-ac]'); if (!b) return false;
    const s = state(ctx), what = b.dataset.ac, c = checks?.find(x => x.id === b.dataset.acId), sh = s.sheet;
    if (what === 'close') { close(ctx); return true; }
    if (s.busy) return true;
    if (what === 'reload') { error = ''; void load(); return true; }
    if (what === 'new') { open(ctx); return true; }
    if (what === 'edit' && c) { open(ctx, c); return true; }
    if (what === 'remove' && c) { s.error = ''; s.sheet = { type: 'remove', check: c }; ctx.render(); focus(ctx, '[data-ac="close"]'); return true; }
    if (what === 'toggle' && c) { work(ctx, what, async () => { await ask({ op: c.enabled ? 'pause' : 'resume', id: c.id }); await reload(); }); return true; }
    if (what === 'run' && c) {
      // The row says Checking… and follow() reads it until the app has answered.
      work(ctx, what, async () => { await ask({ op: 'run', id: c.id }); turn = 0; await reload(); }); return true;
    }
    if (what === 'confirm-remove' && c) { work(ctx, what, async () => { await ask({ op: 'remove', id: c.id }); await reload(); if (s.sheet === sh) s.sheet = null; }); return true; }
    if (sh?.type !== 'edit' || !actionOf(sh.draft)) return true;
    const d = sh.draft;
    if (what === 'look') {
      work(ctx, what, async () => {
        const { fields } = await ask({ op: 'preview', check: { app: d.app, tool: d.tool, input: values(d) } });
        if (s.sheet !== sh) return;
        d.found = fields || [];
        d.fields = d.fields.filter(f => d.found.some(x => key(x) === key(f)));
      }); return true;
    }
    if (what === 'approve') {
      work(ctx, what, async () => {
        const timing = d.timing.trim();
        if (!d.name.trim()) throw Error('Add a name');
        if (!timing) throw Error('Add a time or interval');
        if (d.kind === 'every' && !(Number.isInteger(Number(timing)) && Number(timing) >= 5)) throw Error('Check every 5 minutes or slower');
        await ask({ op: 'approve', check: { ...(d.id ? { id: d.id } : {}), name: d.name.trim(), app: d.app, tool: d.tool, input: values(d), fields: d.fields.map(({ path, label }) => ({ path, label })),
          notify: d.notify, when: { [d.kind]: d.kind === 'every' ? Number(timing) : timing }, ...(d.timezone ? { timezone: d.timezone } : {}) } });
        await reload(); if (s.sheet === sh) s.sheet = null;
        ctx.toast?.('✓', 'App check approved', 1800);
      });
    }
    return true;
  }
  function input(ctx, el) {
    const s = state(ctx), d = s.sheet?.draft; if (!d) return;
    const tick = el.closest('[data-ac-pick]');
    if (tick) {
      const f = (d.found || d.fields).find(x => key(x) === tick.dataset.acPick), had = d.fields.some(x => key(x) === tick.dataset.acPick);
      if (!f || tick.checked === had) return;
      if (tick.checked && d.fields.length >= 5) { s.error = 'Pick up to 5'; ctx.render(); return; }
      // Kept in the list while unticked, so a tick by mistake can be undone.
      d.found ||= d.fields.slice();
      d.fields = tick.checked ? [...d.fields, { path: f.path, label: f.label }] : d.fields.filter(x => key(x) !== key(f));
      if (!d.name) d.name = `${appOf(d).name} · ${f.label}`.slice(0, 80);
      s.error = ''; ctx.render(); return;
    }
    const field = el.closest('[data-ac-field]'); if (!field) return;
    const name = field.dataset.acField, value = field.value;
    if (name.startsWith('in:')) {
      if (String(d.input[name.slice(3)] ?? '') === value) return;
      d.input[name.slice(3)] = value;
      // What was read and picked belongs to the inputs it was read with: the owner reads it again before approving.
      if (!d.found && !d.fields.length) return;
      d.found = null; d.fields = []; ctx.render();
      const again = [...(ctx.root?.querySelectorAll?.('[data-ac-field]') || [])].find(x => x.dataset.acField === name);
      again?.focus?.({ preventScroll: true });
      try { again?.setSelectionRange?.(value.length, value.length); } catch (_) { /* a list has no caret */ }
      return;
    }
    if (d[name] === value) return;
    d[name] = value;
    if (name === 'app' || name === 'tool') { Object.assign(d, { input: {}, found: null, fields: [], ...(name === 'app' ? { tool: '' } : {}) }); ctx.render(); }
  }
  window.WosAppChecks = { load };
  S.register({ id: 'app-checks', page: 'schedules', aliases: ['app-checks'], available: on, html, act, input, back: close, enter: ctx => { watching.add(ctx); turn = 0; if (on()) void load(); },
    deferRefresh: ctx => !!state(ctx).sheet, leave(ctx) { watching.delete(ctx); drop(state(ctx)); follow(); } });
})();
