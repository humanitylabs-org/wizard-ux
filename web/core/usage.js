/* Wizard UX core: AI usage in Settings (#24). Shared by every shell.
 *
 * GET /wizard/ai-usage → { fetchedAt, providers: [{ id, name, plan, status, fetchedAt, limits: [{ id, label,
 * usedPercent, remainingPercent, resetsAt }], paid, error }] }. One row per quota window: how much is left,
 * a bar, when it resets (countdown + the exact moment in the owner's time zone). A provider Wizard could not
 * read says so in a line instead of going missing. Port of wizard-mobile ff86db8c aiUsage.ts (compactRows,
 * usageTone, formatCountdown, formatResetTime, paidSummary, formatFreshness) and AiUsage.tsx.
 *
 *   WosUsage.load(force) → Promise<snapshot|null>   (cached 60 s)
 *   WosUsage.html(now)   → the Settings card
 */
(() => {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = v => { if (v == null || v === '') return null; const n = Number(v); return isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null; };
  const iso = v => (typeof v === 'string' && isFinite(Date.parse(v)) ? v : null);
  const FAMILY = { claude: 'Claude', chatgpt: 'ChatGPT', tinfoil: 'Tinfoil' };
  function normalize(j) {
    const groups = (Array.isArray(j?.providers) ? j.providers : []);
    // Provider identity is presentation only: never merge subscriptions by label.
    const family = p => {
      const raw = String(p.providerId || p.provider || p.id || '').split(':')[0];
      return /^(?:codex(?:-\d+)?|openai-codex|chatgpt)$/i.test(raw) ? 'chatgpt' : raw;
    };
    /* Issue 3154: the service an account belongs to, from provider metadata only: the group's name for a nested account,
       else the row's own providerName / name when it isn't an address, else the known family. Never from an email, a
       model or a window label; '' when nothing says (the sheet then writes "Unknown service"). */
    const named = v => { const s = typeof v === 'string' ? v.trim() : ''; return s && !s.includes('@') ? s : ''; };
    const service = p => family(p) === 'chatgpt' ? 'ChatGPT' : named(p.serviceName) || named(p.providerName) || (p.providerId || p.provider ? FAMILY[family(p)] || '' : named(p.name) || FAMILY[family(p)] || '');
    const counts = new Map();
    for (const p of groups) {
      if (!p?.id) continue;
      const id = family(p), prior = counts.get(id);
      counts.set(id, {id, name: id === 'chatgpt' ? 'ChatGPT' : String(p.name || id), count:(prior?.count || 0) + (Array.isArray(p.accounts) ? p.accounts.length : 1)});
    }
    const accountCounts = [...counts.values()];
    const expanded = groups.flatMap(p => Array.isArray(p?.accounts) ? p.accounts.map(a => { const childOut = ['signed_out', 'auth', 'reauth'].includes(a.status); return {...a, providerId:p.id, providerName:p.name, serviceName:p.name, status:childOut ? a.status : ['stale', 'unavailable', 'signed_out', 'auth', 'reauth'].includes(p.status) ? p.status : a.status, signedOut:childOut || a.signedOut === true || p.signedOut === true, error:a.error || p.error}; }) : [p]);
    const providers = expanded.map(p => {
      if (!p || typeof p !== 'object' || !p.id) return null;
      const limits = (Array.isArray(p.limits) ? p.limits : []).map(l => {
        const rem = pct(l?.remainingPercent ?? (l?.usedPercent != null ? 100 - l.usedPercent : null)); if (rem == null) return null;
        return { id: String(l.id || l.label || ''), label: String(l.label || 'Quota'), remainingPercent: rem, usedPercent: 100 - rem, resetsAt: iso(l.resetsAt) };
      }).filter(Boolean);
      const paid = p.paid && typeof p.paid === 'object' ? p.paid : null;
      // Signed out: any limits it still carries are from before; every renderer reads that as unavailable, never live.
      // An expired sign-in (Agent Service error.code 'expired') is signed out too: it needs the same Reconnect (issue 1500).
      const signedOut = ['signed_out', 'auth', 'reauth'].includes(p.status) || p.signedOut === true || /sign.?in|signed.?out|reauth|expired|401|unauthori[sz]ed/i.test(String(p.error?.code || p.error?.kind || ''));
      return { id: String(p.id), provider: family(p), providerName: family(p) === 'chatgpt' ? 'ChatGPT' : String(p.providerName || p.name || p.id), name: String(p.name || p.id), email: typeof p.email === 'string' && p.email.includes('@') && !p.email.includes('*') ? p.email : '', plan: p.plan ? String(p.plan) : '', status: signedOut ? 'unavailable' : ['ok', 'stale', 'unavailable'].includes(p.status) ? p.status : (limits.length ? 'ok' : 'unavailable'),
        signedOut, service: service(p),
        fetchedAt: iso(p.fetchedAt), limits, paid, error: p.error ? String(p.error.message || p.error) : '' };
    }).filter(Boolean);
    return { fetchedAt: iso(j?.fetchedAt), providers, accountCounts };
  }
  /* Issue 3006: Home's summary counts accounts, not saved sign-ins. A sign-in with no verified identity (no email) and
     no reading is not a subscription of its own while the family has a usable reading or an identified account: Home
     leaves it out of the count and the rows. With neither, the family gets one provider-level row and no count (never an
     invented number). Identity is never inferred from names or labels; quotas are never merged. The details sheet
     (html()) and the connection apps keep every sign-in. `kept(p)`: the caller still holds a last-known reading for that
     sign-in (Home's extra-usage memo), so it stays its own row. → { providers, counts: [{ id, name, count|null }] } */
  function homeAccounts(s, kept = () => false) {
    const all = s?.providers || [], fams = new Map();
    for (const c of s?.accountCounts || []) fams.set(c.id, { id: c.id, name: c.name, list: [] });
    for (const p of all) { const k = p.provider || p.id, f = fams.get(k) || { id: k, name: p.providerName, list: [] }; f.list.push(p); fams.set(k, f); }
    const useful = p => !p.signedOut && p.status !== 'unavailable' && p.limits.length > 0;
    const keep = new Set(), stand = new Map(), counts = [];
    for (const f of fams.values()) {
      const real = f.list.filter(p => useful(p) || p.email || kept(p));
      if (!f.list.length) counts.push({ id: f.id, name: f.name, count: (s.accountCounts || []).find(x => x.id === f.id)?.count ?? 0 });
      else if (real.length) { real.forEach(p => keep.add(p)); counts.push({ id: f.id, name: f.name, count: real.length }); }
      else {
        // One provider-level row stands in for every sign-in of the family; signed out only when all of them are.
        const [first] = f.list;
        stand.set(f.id, f.list.length === 1 ? first : { ...first, id: f.id, name: first.providerName, email: '', plan: '', status: 'unavailable', limits: [], paid: null, fetchedAt: null, error: '', signedOut: f.list.every(p => p.signedOut) });
        counts.push({ id: f.id, name: f.name, count: null });
      }
    }
    const providers = [];
    for (const p of all) {
      const k = p.provider || p.id;
      if (keep.has(p)) providers.push(p);
      else if (stand.has(k)) { providers.push(stand.get(k)); stand.delete(k); }
    }
    return { providers, counts };
  }
  const tone = rem => (rem <= 10 ? 'alert' : rem <= 25 ? 'warning' : 'normal');
  const zone = () => (window.WizConfig?.timeZone?.() || undefined);
  const clock = ms => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone(), hour: '2-digit', minute: '2-digit', hour12: false }).format(ms); } catch (e) { return ''; } };
  const wday = ms => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone(), weekday: 'short' }).format(ms); } catch (e) { return ''; } };
  function countdown(at, now) {
    const m = Math.floor((at - now) / 60000);
    if (m <= 0) return 'Awaiting reset';
    if (m < 60) return `Resets in ${m}m`;
    const h = Math.floor(m / 60);
    return h < 24 ? `Resets in ${h}h ${m % 60}m` : `Resets in ${Math.floor(h / 24)}d ${h % 24}h`;
  }
  function resetLine(resetsAt, now) {
    const at = Date.parse(resetsAt || ''); if (!isFinite(at)) return '';
    return `${countdown(at, now)} · ${wday(at)} ${clock(at)}`;
  }
  function freshness(providers, now) {
    const ts = providers.filter(p => p.status !== 'unavailable' && p.fetchedAt).map(p => Date.parse(p.fetchedAt));
    if (!ts.length) return 'Not updated yet';
    const m = Math.max(0, Math.floor((now - Math.min(...ts)) / 60000));
    return m < 1 ? 'Updated just now' : m < 60 ? `Updated ${m} min ago` : `Updated ${clock(Math.min(...ts))}`;
  }
  const money = (minor, exp, cur) => minor == null ? '' : (cur === 'USD' ? '$' : '') + (minor / 10 ** Math.max(0, exp || 0)).toLocaleString('en-US', {minimumFractionDigits:Math.max(0, Math.min(4, exp || 0)),maximumFractionDigits:Math.max(0, Math.min(4, exp || 0))}) + (cur && cur !== 'USD' ? ' ' + cur : '');
  function paidLine(p, provider) {
    if (!p || p.enabled === false) return '';
    if (provider === 'claude' && p.type === 'spend') return typeof p.balanceMinor === 'number' && Number.isFinite(p.balanceMinor) ? `Usage credits: ${money(p.balanceMinor, p.exponent, p.currency)} remaining` : 'Usage credits: Balance unavailable';
    if (p.type === 'credits') return p.unlimited ? 'Credits: unlimited' : p.balanceMinor != null ? `Credits: ${money(p.balanceMinor, p.exponent, p.currency)}` : '';
    const u = money(p.usedMinor, p.exponent, p.currency), l = money(p.limitMinor, p.exponent, p.currency);
    if (p.type === 'spend' && p.enabled === true && !l) return `Extra usage: Enabled · ${u ? u + ' spent' : 'Spend unavailable'} · Balance and cap unavailable`;
    return u && l ? `Extra usage: ${u} of ${l}` : l ? `Extra usage: Enabled · Spend unavailable · ${l} cap` : u ? `Extra usage: ${u} spent` : '';
  }
  // compactRows: 'Claude · Session', 'ChatGPT 2 · Weekly'; a model-scoped window names the model ('Fable · weekly').
  function rowLabel(p, l) {
    const scope = l.label.split('·').map(s => s.trim()).filter(Boolean);
    const named = scope.filter(s => s.toLowerCase() !== 'all models'), parts = named.length ? named : scope;
    return parts.length > 1 ? parts.join(' · ') : `${p.name} · ${parts[0] || l.label}`;
  }
  // Issue 1487: a subscription whose connection app reads signed out. Every account of that family must be signed
  // out (a second account that still works keeps the family usable). Names the connection app that reconnects it.
  const RECONNECT = { claude: ['wizard-claude', 'Claude'], chatgpt: ['wizard-chatgpt', 'ChatGPT'], tinfoil: ['wizard-tinfoil', 'Tinfoil'] };
  function signedOutApps(s) {
    const fam = new Map();
    for (const p of s?.providers || []) { const k = String(p.provider || ''); if (!RECONNECT[k]) continue; const f = fam.get(k) || { all: true }; f.all = f.all && p.signedOut === true; fam.set(k, f); }
    return [...fam].filter(([, f]) => f.all).map(([k]) => ({ provider: k, appId: RECONNECT[k][0], name: RECONNECT[k][1] }));
  }
  // Issue 1799: the subscription families read signed in right now (an account that answers, not signed out).
  const signedInFams = s => [...new Set((s?.providers || []).filter(p => RECONNECT[p.provider] && !p.signedOut && ['ok', 'stale'].includes(p.status)).map(p => p.provider))];
  const reconnectBtn = a => `<button type="button" class="us-reconnect" data-res-signin="${esc(a.appId)}" data-res-reconnect="1">Reconnect ${esc(a.name)}</button>`;
  // Every bar in Wizard shows how much is USED (fills up toward 100%), like the server and Home bars. reset '' = no line.
  const usageRow = (p, l, label, reset) => `<div class="us-row ${tone(l.remainingPercent)}${p.status === 'stale' ? ' stale' : ''}" data-usage-row="${esc(p.id + ':' + l.id)}"><div class="us-t"><b>${esc(label)}</b><span class="us-p">${l.usedPercent}% used</span></div>`
    + `<div class="us-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${l.usedPercent}" aria-label="${esc(label)} used"><i style="width:${l.usedPercent}%"></i></div>`
    + (reset ? `<small class="us-r">${esc(reset)}</small>` : '') + '</div>';
  /* Issue 3154: Resources › AI accounts. One block per account led by its service (normalize()'s `service`, metadata
     only), the account's address / name and plan under it, then its windows named by window alone. When every window
     resets at the same instant, one reset line closes the block. Accounts that aren't reading sit under "Account
     status", each said once (Usage unavailable vs Disconnected), with the error only when it adds something, and the
     same Reconnect buttons. The footer keeps freshness; reset times stay in the owner's zone, its id leaves the footer. */
  const windowLabel = l => { const scope = l.label.split('·').map(s => s.trim()).filter(Boolean), named = scope.filter(s => s.toLowerCase() !== 'all models'); return (named.length ? named : scope).join(' · ') || l.label; };
  const sameStatus = /^(?:usage unavailable|couldn.t read usage|unavailable)\.?$/i;
  function accountsHtml(s, head, now) {
    const blocks = [], status = [];
    for (const p of s.providers) {
      const svc = p.service || 'Unknown service', who = p.email || (p.name.toLowerCase() !== svc.toLowerCase() && p.name !== p.id ? p.name : '');
      const sub = [who, p.plan].filter(Boolean).join(' · ');
      const title = `<b class="us-svc">${esc(svc)}</b>${sub ? `<small class="us-who" title="${esc(sub)}">${esc(sub)}</small>` : ''}`;
      if (p.status === 'unavailable' || !p.limits.length) {
        const say = p.signedOut ? 'Disconnected · reconnect to read usage' : p.status === 'unavailable' ? 'Usage unavailable' : 'No quota windows';
        const why = p.error && !p.signedOut && !sameStatus.test(p.error.trim()) ? p.error : '';
        const pl = p.status === 'unavailable' ? '' : paidLine(p.paid, p.provider);
        status.push(`<div class="us-st${p.signedOut ? ' us-st-out' : ''}" data-usage-status="${esc(p.id)}">${title}<span class="us-st-say">${esc(say)}${p.status === 'stale' ? ' · last known reading' : ''}</span>${why ? `<small class="us-st-why">${esc(why)}</small>` : ''}${pl ? `<small class="us-st-why us-paid">${esc(pl)}</small>` : ''}</div>`);
        continue;
      }
      const resets = p.limits.map(l => l.resetsAt || ''), shared = p.limits.length > 1 && resets[0] && resets.every(r => r && Date.parse(r) === Date.parse(resets[0]));
      const rows = p.limits.map(l => usageRow(p, l, windowLabel(l), shared ? '' : resetLine(l.resetsAt, now) || 'No reset time reported')).join('');
      const pl = paidLine(p.paid, p.provider);
      blocks.push(`<section class="us-acct${p.status === 'stale' ? ' stale' : ''}" data-usage-account="${esc(p.id)}" aria-label="${esc([svc, sub].filter(Boolean).join(' · '))}"><div class="us-acct-h">${title}${p.status === 'stale' ? '<small class="us-who">Last known reading</small>' : ''}</div>${rows}`
        + (shared ? `<small class="us-r us-r-all">${esc('All windows: ' + resetLine(resets[0], now))}</small>` : '') + (pl ? `<p class="st-note us-paid">${esc(pl)}</p>` : '') + '</section>');
    }
    const fix = signedOutApps(s).map(reconnectBtn).join('');
    return `<div class="st-group st-usage us-accounts" data-usage>${head}${blocks.join('') || (status.length ? '' : '<div class="st-empty">No quota windows reported.</div>')}`
      + (status.length || fix ? `<div class="us-status" role="group" aria-label="Account status"><h5>Account status</h5>${status.join('')}${fix ? `<div class="us-fix">${fix}</div>` : ''}</div>` : '')
      + `<p class="st-note">${U.error ? 'Last known reading · ' : ''}${esc(freshness(s.providers, now))}${U.error ? ' · ' + esc(U.error) : ''}</p></div>`;
  }
  let SNAP = null, outSig = '';
  const U = {
    get snap() { return SNAP; },
    // Both readers (this module and Home's resources.js) store the reading here; a change in which subscriptions are
    // signed out tells open chats, so a failed send names the reason as soon as Wizard knows it.
    set snap(v) {
      // Issue 1799: also when a subscription starts reading signed in, so a stale sign-in card turns into Retry.
      SNAP = v; const out = signedOutApps(v).map(a => a.provider), inn = signedInFams(v), sig = out.join(',') + '|' + inn.join(',');
      if (sig !== outSig) { outSig = sig; try { globalThis.dispatchEvent?.(new CustomEvent('wos:ai-signin', { detail: { signedOut: out, signedIn: inn } })); } catch (_) {} }
    },
    error: '', at: 0, loading: null,
    /** The connection app for a provider family ('claude' | 'chatgpt' | 'tinfoil') that reads signed out, or null. */
    signedOut(provider) { return signedOutApps(SNAP).find(a => a.provider === provider) || null; },
    /** Issue 1799: true when a provider family reads signed in now, false when it reads signed out, null when unread. */
    signedIn(provider) { if (signedInFams(SNAP).includes(provider)) return true; return signedOutApps(SNAP).some(a => a.provider === provider) ? false : null; },
    signedOutApps: () => signedOutApps(SNAP), reconnectBtn,
    load(force) {
      if (U.loading) return U.loading;
      if (!force && U.snap && Date.now() - U.at < 60e3) return Promise.resolve(U.snap);
      U.loading = fetch('/wizard/ai-usage', { cache: 'no-store', credentials: 'same-origin' })
        .then(r => { if (!r.ok) throw new Error(r.status === 403 ? 'Wizard sign-in needed' : `AI usage unavailable (${r.status})`); return r.json(); })
        .then(j => { U.snap = normalize(j); U.error = ''; U.at = Date.now(); return U.snap; })
        .catch(e => { U.error = String(e.message || e); return U.snap; })
        .finally(() => { U.loading = null; });
      return U.loading;
    },
    normalize, homeAccounts, tone, resetLine, rowLabel,
    html(now = Date.now(), opts = {}) {
      const s = U.snap;
      const head = `<h4>AI usage <button type="button" class="st-mini" data-usage-refresh aria-label="Refresh AI usage">${U.loading ? '…' : '↻'}</button></h4>`;
      if (!s) return `<div class="st-group st-usage" data-usage>${head}<div class="st-empty">${U.error ? esc(U.error) : 'Loading…'}</div></div>`;
      if (opts.accounts) return accountsHtml(s, head, now);
      const rows = [], notes = [];
      for (const p of s.providers) {
        if (p.status === 'unavailable' || !p.limits.length) { notes.push(`${p.name}${p.plan ? ' · ' + p.plan : ''}: ${p.signedOut ? 'disconnected · reconnect to read usage' : p.status === 'unavailable' ? 'couldn’t read usage' : 'no quota windows'}${p.error && !p.signedOut ? ' · ' + p.error : ''}`); }
        if (p.status === 'stale') notes.push(`${p.name}: last known reading`);
        if (p.status === 'unavailable') continue;
        for (const l of p.limits) rows.push(usageRow(p, l, rowLabel(p, l), resetLine(l.resetsAt, now) || 'No reset time reported'));
        const pl = paidLine(p.paid, p.provider); if (pl) notes.push(`${p.name}: ${pl}`);
      }
      // A signed-out subscription gets its Reconnect button right here, not only a sentence (issue 1487).
      const fix = signedOutApps(s).map(reconnectBtn).join('');
      return `<div class="st-group st-usage" data-usage>${head}${rows.join('') || '<div class="st-empty">No quota windows reported.</div>'}`
        + (notes.length ? `<p class="st-note us-notes">${notes.map(esc).join('<br>')}</p>` : '')
        + (fix ? `<div class="us-fix">${fix}</div>` : '')
        + `<p class="st-note">${U.error ? 'Last known reading · ' : ''}${esc(freshness(s.providers, now))}${U.error ? ' · ' + esc(U.error) : ''} · times in ${esc(zone() || 'local time')}</p></div>`;
    },
  };
  window.WosUsage = U;
})();
