// Injected first in the shell's page by the stand-in box of wizard-ux issue 3181 (tests/qa-row-hold-box.cjs and the
// Android RowPeekShellTest): a set-up phone, past its welcome, and what a hold needs to be read back.
(() => {
  if (window !== top) return;
  // The orb's WebGL kills the CI emulator (its software GPU); the shell draws its plain orb without it, as on phones that lack WebGL.
  const ctx = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : ctx.call(this, kind, ...a); };
  for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
    'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  const shown = n => !!n && n.getClientRects().length > 0, all = sel => [...document.querySelectorAll(sel)].filter(shown);
  window.__qaPeek = {
    ready: () => !!((window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy),
    chats: () => { window.__wos.openSheet('inbox'); return true; },
    // Visible chat rows clear of the header and the bottom bar, as { id, x, y } in CSS px.
    rows: () => JSON.stringify(all('.ch-list [data-chopen]').map(n => { const r = n.getBoundingClientRect(); return { id: n.dataset.chopen, x: r.left + 60, y: r.top + r.height / 2, hit: n.contains(document.elementFromPoint(r.left + 60, r.top + r.height / 2)) }; }).filter(r => r.hit)),
    state: () => JSON.stringify({ sheets: all('.ch-sheet').length, cards: all('.ch-peek').length, peek: all('.ch-peek')[0]?.dataset.chpeek || '', text: (all('.ch-peek')[0]?.textContent || '').replace(/\s+/g, ' ').trim(), thread: all('.ch-thread .msg').length }),
  };
})();
