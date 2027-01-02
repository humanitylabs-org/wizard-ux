/* Who can read an imported history (wizard-agent-service issue 1103, switch wizard/separate-history, off by default).
 *
 * Bring your Wizard keeps the old agent's history apart, for the owner's main agent. This one sheet lets another agent in
 * or shuts it out. The Importer asks for it by name of the history (web/app.js shareHistory); an agent's settings show the
 * same choice for that agent (web/agents/agents.js). Only the owner's tap here changes anything:
 *   GET  /wizard/v1/history-stores                { on, histories: [{ id, source, agent, readers, counts, … }], agents }
 *   POST /wizard/v1/history-stores/<id>/readers   { agent, read }
 *   POST /wizard/v1/history-stores/<id>/remove    {}   the Importer's Undo ({ remove: true }): asked and answered here, because
 *                                                 no agent may remove a history; the Importer then hears `history-removed` */
(() => {
  'use strict';
  if (window.WosHistoryAccess) return;
  const ID = 'wizard/separate-history', URL_ = '/wizard/v1/history-stores';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const on = () => { try { return String(document.documentElement?.dataset?.tweaks || '').split(' ').includes(ID); } catch (_) { return false; } };
  async function ask(path = '', body) {
    // A key per tap: without it the shell's write guard (core/write-guard.js) answers the same choice from its cache.
    const r = await window.fetch(URL_ + path, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000), ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID?.() || String(Math.random()) }, body: JSON.stringify(body) } : {}) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(d?.histories)) throw Object.assign(Error(d?.error || String(r.status)), { code: d?.error });
    return d;
  }
  let sheet = null;
  function agentRow(s, h, a) {
    const reads = h.readers.some(r => r.id === a.id), busy = s.busy ? ' disabled' : '';
    const state = !a.can_read ? 'It works without your apps, so it can’t read a history.' : reads ? 'Can read this history' : 'Can’t read it';
    const button = !a.can_read ? '' : `<button type="button" class="wz-button secondary" data-ha-set="${esc(a.id)}" aria-label="${esc(`${reads ? 'Stop' : 'Allow'} ${a.label}`)}"${busy}>${reads ? 'Stop' : 'Allow'}</button>`;
    const sure = s.asking !== a.id ? '' : `<div class="ha-ask" role="alert"><p class="osu-sheet-p">${esc(`${a.label} isn’t private. What it reads in this history goes to ${a.company || 'the company behind its AI'}.`)}</p>
      <div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-ha-no>Keep it closed</button><button type="button" class="wz-button" data-ha-yes="${esc(a.id)}"${busy}>Allow anyway</button></div></div>`;
    return `<div class="ha-row" data-ha-agent="${esc(a.id)}" data-ha-reads="${reads}"><span><b>${esc(a.label)}</b><small>${esc(state)}</small></span>${s.asking === a.id ? '' : button}</div>${sure}`;
  }
  function draw(s) {
    const h = s.doc?.histories.find(x => x.id === s.id), close = '<div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-ha-close>Done</button></div>';
    const focused = s.el.contains(document.activeElement) ? document.activeElement?.dataset?.haSet : '';
    const body = !h ? `<p class="osu-sheet-p" role="status">${s.doc ? 'This history isn’t here any more.' : s.err ? '' : 'One moment…'}</p>`
      : `<p class="osu-sheet-p">${esc(`Your ${h.source} history belongs to ${h.agent.label}. Other agents can read it only while you allow it here. None can change it.`)}</p>
        <div class="ha-row" data-ha-agent="${esc(h.agent.id)}"><span><b>${esc(h.agent.label)}</b><small>Always, it’s this agent’s history</small></span></div>
        ${s.doc.agents.filter(a => a.id !== h.agent.id).map(a => agentRow(s, h, a)).join('') || '<p class="osu-sheet-p">You have no other agents.</p>'}`;
    if (s.remove && h) { drawRemove(s, h); return; }
    s.el.innerHTML = `<h2 id="ha-title">Who can read this history</h2>${body}<p class="osu-sheet-p ha-err" role="alert">${esc(s.err)}</p>${close}`;
    window.WzSheet?.wire?.(s.el);
    if (focused) s.el.querySelector(`[data-ha-set="${CSS.escape(focused)}"]`)?.focus();
  }
  function drawRemove(s, h) {
    const backup = h.backup ? ' The backup file you uploaded is kept inside it and goes too, so keep your own copy if you want it again.' : '';
    s.el.innerHTML = `<h2 id="ha-title">${esc(`Remove your ${h.source} history?`)}</h2><p class="osu-sheet-p">${esc(`No agent can read it after this, ${h.agent.label} included. This can’t be undone.${backup}`)}</p>
      <p class="osu-sheet-p ha-err" role="alert">${esc(s.err)}</p>
      <div class="osu-sheet-act"><button type="button" class="wz-button dismiss" data-ha-close>Keep it</button><button type="button" class="wz-button destructive" data-ha-remove${s.busy ? ' disabled' : ''}>Remove history</button></div>`;
    window.WzSheet?.wire?.(s.el);
  }
  async function remove(s) {
    if (s.busy) return;
    s.busy = true; s.err = ''; draw(s);
    try { await ask(`/${s.id}/remove`, {}); } catch (e) { if (e.code !== 'history_not_found') { s.busy = false; s.err = 'That didn’t work. Try again.'; if (sheet === s) draw(s); return; } }
    tellFrames(); gone(s); s.el.close();
  }
  const gone = s => { try { s.from?.postMessage({ source: 'wizard-history', event: 'history-removed', id: s.id }, s.origin === 'null' ? '*' : s.origin); } catch (_) {} };
  // An Agents page that is open shows the same choice (web/agents/agents.js).
  const tellFrames = () => { for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow?.postMessage({ type: 'wizard:histories-changed' }, location.origin); } catch (_) {} } };
  async function set(s, agent, read) {
    if (s.busy) return;
    s.busy = true; s.err = ''; draw(s);
    try { s.doc = await ask(`/${s.id}/readers`, { agent, read }); s.asking = ''; tellFrames(); } catch (_) { s.err = 'That didn’t save. Try again.'; }
    s.busy = false; if (sheet === s) draw(s);
  }
  function tap(s, e) {
    const b = e.target.closest('button'); if (!b) return;
    if ('haClose' in b.dataset) s.el.close();
    else if ('haRemove' in b.dataset) void remove(s);
    else if ('haNo' in b.dataset) { s.asking = ''; draw(s); }
    else if (b.dataset.haYes) void set(s, b.dataset.haYes, true);
    else if (b.dataset.haSet) {
      const h = s.doc.histories.find(x => x.id === s.id), a = s.doc.agents.find(x => x.id === b.dataset.haSet), read = !h.readers.some(r => r.id === a.id);
      if (read && h.agent.private && !a.private) { s.asking = a.id; draw(s); s.el.querySelector('[data-ha-no]')?.focus(); } else void set(s, a.id, read);
    }
  }
  async function open(id, { remove: removing = false, from = null, origin = '' } = {}) {
    if (sheet || (!on() && !removing) || !/^[a-f0-9]{12}$/.test(String(id))) return;
    const el = document.createElement('dialog');
    el.className = 'wz-sheet osu-sheet ha-sheet'; el.setAttribute('aria-labelledby', 'ha-title');
    const s = sheet = { el, id, doc: null, asking: '', busy: false, err: '', remove: removing, from, origin };
    el.addEventListener('click', e => tap(s, e));
    el.addEventListener('close', () => { if (sheet === s) sheet = null; el.remove(); });
    draw(s); document.body.appendChild(el);
    if (window.WzSheet?.open) window.WzSheet.open(el); else el.showModal();
    try { s.doc = await ask(); } catch (_) { s.err = 'Your Wizard isn’t answering. Close this and try again.'; }
    if (sheet !== s) return;
    if (s.remove && s.doc && !s.doc.histories.some(x => x.id === id)) { gone(s); el.close(); return; } // already removed: only the Importer's line is left
    draw(s);
  }
  // The Importer's own window only (as in core/chat-onboarding.js). It can open the sheet; it can't choose anything in it.
  const importer = src => [...document.querySelectorAll('iframe[data-own-app="importer"]')].some(f => f.contentWindow === src);
  addEventListener('message', e => {
    const d = e.data;
    if (!d || d.source !== 'wizard-importer' || d.event !== 'history-access' || (e.origin !== location.origin && e.origin !== 'null') || !e.source || !importer(e.source)) return;
    void open(d.id, { remove: d.remove === true, from: e.source, origin: e.origin });
  });
  window.WosHistoryAccess = Object.freeze({ on, open, get sheetOpen() { return !!sheet?.el.open; }, closeSheet() { if (!sheet?.el.open) return ''; sheet.el.close(); return 'history-access'; } });
})();
