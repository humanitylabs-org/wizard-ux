/* A credential request as a card in the chat (secret-drop issue 3, switch wizard/chat-secret-requests, off by default).
 *
 * An agent's reply carries a WIZARD_ACTION_V1 line whose app is `secret-drop`; core/action-cards.js draws that card from
 * here. The line holds only a request id. Who asks, for what and whether it is still open come from the Agent Service
 * (GET /wizard/v1/secret-requests/<id>), which made the request for the agent signed in on its gateway: an id it does not
 * know draws nothing, so text alone never makes a card.
 *
 * The value lives in the field only, never in a draft, a message or storage. Submit encrypts it in this browser to the
 * agent's own key with Secret Drop's page code (web/vendor/secret-drop) and posts the ciphertext; then a short message
 * tells the agent to go on. */
(() => {
  'use strict';
  if (window.WosSecretRequest) return;
  const ID = 'wizard/chat-secret-requests', APP = 'secret-drop', PATH = '/wizard/v1/secret-requests/', SRC = document.currentScript?.src || location.href;
  const KEY = /^[0-9a-f]{64}$/, OPEN = ['pending', 'submitted'], FRESH_MS = 15000, RETRY_MS = 5000, MAX_BYTES = 32 * 1024;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const on = () => (document.documentElement?.dataset?.tweaks || '').split(' ').includes(ID);
  const cards = new Map(); // id -> { doc, at, reading, timer, gone, busy, err, turn, tell }: turn counts Submits; tell = what a Submit
  // whose answer got lost still owes the agent
  const cardOf = id => { let c = cards.get(id); if (!c) cards.set(id, c = { doc: null, at: 0, reading: null, timer: 0, gone: false, busy: false, err: '', turn: 0, tell: null }); return c; };
  const paint = () => window.WosActionCards?.paint?.();
  const shown = id => { try { return document.visibilityState === 'visible' && !!document.querySelector(`[data-action-card="${APP}/${id}"]`); } catch (_) { return false; } };

  async function ask(id, body) {
    const r = await window.fetch(PATH + id, { credentials: 'same-origin', cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.id === id) return d;
    throw Object.assign(Error(String(d.error || r.status)), { status: r.status });
  }
  function read(id, force) {
    const c = cardOf(id);
    if (c.reading || c.busy || c.gone || (c.doc && !OPEN.includes(c.doc.status)) || (!force && c.at && Date.now() - c.at < (c.doc ? FRESH_MS : RETRY_MS))) return c.reading;
    c.at = Date.now();
    const turn = c.turn; // an answer from before a Submit never draws over what that Submit brought
    return c.reading = ask(id).then(d => { if (c.turn !== turn) return; c.doc = d; if (d.submitted_at && c.tell) { const tell = c.tell; c.tell = null; c.err = ''; void tell(); } }, e => { c.gone = e.status === 404; }).finally(() => { c.reading = null; c.at = Date.now(); paint(); follow(id); });
  }
  // Only while the card is on screen and can still change; its closing time is one of the changes.
  function follow(id) {
    const c = cardOf(id); clearTimeout(c.timer); c.timer = 0;
    if (c.gone || (c.doc && !OPEN.includes(c.doc.status))) return;
    const left = c.doc?.status === 'pending' ? c.doc.expires_at * 1000 - Date.now() : Infinity;
    c.timer = setTimeout(() => { c.timer = 0; if (on() && shown(id)) void read(id, true); }, left > 0 ? Math.min(left + 500, c.doc ? FRESH_MS : RETRY_MS) : RETRY_MS);
  }

  let crypto = null;
  const script = name => new Promise((done, fail) => { const s = document.createElement('script'); s.src = new URL(`../vendor/secret-drop/${name}`, SRC).href; s.onload = done; s.onerror = () => { s.remove(); fail(Error(name)); }; document.head.appendChild(s); });
  const loadCrypto = () => crypto ||= (async () => {
    if (!window.SecretDropHPKE) { await script('noble-crypto.js'); await script('hpke.js'); }
    return window.SecretDropHPKE;
  })().catch(e => { crypto = null; throw e; });

  const until = at => { try { const d = new Date(at * 1000); return d.toLocaleString([], { ...(d.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };
  const over = d => ({
    submitted: ['ok', '✓ Submitted', `Encrypted for ${d.requester}. Only ${d.requester} can open it.`],
    picked_up: ['ok', '✓ Submitted', `${d.requester} has it.`],
    expired: d.submitted_at ? ['no', 'Expired', `You submitted it, but ${d.requester} didn’t collect it in time. Ask for a new card.`] : ['no', 'Expired', `Nothing was sent. Ask ${d.requester} for a new card if it is still needed.`],
    superseded: ['no', 'Replaced', 'Use the newest card for this.'],
    cancelled: ['no', 'No longer needed', 'Nothing more to do here.'],
  })[d.status];
  function rows(id) {
    if (!KEY.test(id)) return '';
    const c = cardOf(id), d = c.doc;
    void read(id, false);
    if (!c.timer && !c.reading) follow(id); // drawn again after its chat was closed
    if (!d) return '';
    const fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    const head = `<div class="ch-act-h"><span class="ch-act-app">Secure request</span></div><b class="ch-act-t">${esc(d.label)}</b>`
      + `<dl class="sr-facts">${fact('Asked by', `${esc(d.requester)} <span class="sr-ok">✓ your agent</span>`)}${fact('Saved as', `<code>${esc(d.key)}</code>`)}</dl>`;
    if (d.status !== 'pending') { const [tone, title, note] = over(d) || ['no', 'No longer waiting', '']; return `${head}<p class="ch-act-st ${tone}" role="status">${title}</p><p class="ch-act-note">${esc(note)}</p>`; }
    void loadCrypto().catch(() => {});
    return `${head}<input class="sr-value" data-act-keep type="password" aria-label="${esc(d.label)}" placeholder="Paste or type it here" autocomplete="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true">`
      + `${c.err ? `<small class="ch-act-err" role="alert">${esc(c.err)}</small>` : ''}<div class="ch-act-btns"><button type="button" class="ch-act-btn pri" data-act="sr-submit"${c.busy ? ' disabled' : ''}>${c.busy ? 'Submitting…' : 'Submit'}</button></div>`
      + `<p class="ch-act-note">Encrypted on this device for ${esc(d.requester)}. It never appears in the chat. Works once, until ${esc(until(d.expires_at))}.</p>`;
  }

  const LOST = 'No answer yet, so it may have arrived. This card says so when it did. If it doesn’t change, submit again.';
  const WHY = { 400: 'It wasn’t accepted. Nothing was sent.', 429: 'Too many tries. Wait a few minutes and try again.', 503: 'Secret Drop isn’t answering. Nothing was sent. Try again in a moment.' };
  async function submit(id, field, ctx) {
    const c = cardOf(id), d = c.doc;
    if (!field || c.busy || d?.status !== 'pending') return;
    const say = text => { c.err = text; paint(); };
    const value = new TextEncoder().encode(field.value.trim());
    if (!value.length) { say('Type it first.'); field.focus({ preventScroll: true }); return; }
    if (value.length > MAX_BYTES) return say('That is too long. 32 KB at most.');
    c.busy = true; c.turn++; say('');
    // The agent's turn ended with the card; a message from the owner is what lets it go on. The key name only.
    const tell = async () => { try { if (!(await ctx?.send?.(`I submitted ${d.key}.`))) throw Error('unsent'); } catch (_) { ctx?.toast?.('!', `Submitted. Tell ${d.requester} to go on.`); } };
    let sent = false, left = false; // left: the ciphertext was on its way
    try {
      const H = await loadCrypto().catch(() => { throw Error('code'); });
      if (d.info !== `wizard-secret-drop/v1|${id}|${d.key}`) throw Error('mismatch');
      const { enc, ct } = H.seal(H.b64uDecode(d.public_key), new TextEncoder().encode(d.info), value);
      left = true;
      c.doc = await ask(id, { version: 1, suite: d.suite, enc: H.b64uEncode(enc), ct: H.b64uEncode(ct) });
      sent = true; c.tell = null;
    } catch (e) {
      const lost = left && !WHY[e.status] && e.status !== 409;
      if (lost) c.tell = tell;
      c.err = e.status === 409 ? '' : lost || (c.tell && e.status !== 429) ? LOST : WHY[e.status] || 'It wasn’t sent. Check the connection and try again.';
      if (e.status === 409) c.at = 0; // another device, or it ended meanwhile: read what happened
    }
    value.fill(0); c.busy = false; c.turn++;
    if (sent) field.value = '';
    paint(); follow(id);
    if (!sent) { if (!c.err || c.tell) void Promise.resolve(c.reading).then(() => read(id, true)); return; }
    await tell();
  }
  function tap(act, id, toast, ctx, card) { if (act === 'sr-submit') void submit(id, card.querySelector('input.sr-value'), { ...ctx, toast }); }
  try {
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || !e.target?.matches?.('input.sr-value')) return;
      e.preventDefault(); e.target.closest('[data-action-card]')?.querySelector('[data-act="sr-submit"]')?.click();
    });
    document.addEventListener('visibilitychange', () => { if (on()) for (const id of cards.keys()) if (shown(id)) void read(id, true); });
    addEventListener('wos:tweak-choice', () => setTimeout(paint, 0));
  } catch (_) {}
  window.WosSecretRequest = Object.freeze({ APP, label: 'Secure request', on, rows, tap });
})();
