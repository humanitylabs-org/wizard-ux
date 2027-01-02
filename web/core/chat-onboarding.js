/* Wizard UX › chat onboarding (Miguel, 10 Dec 2026: "go ahead and build this out"). The end of setup was noisy (an
 * improvised first answer, the phone banner, the Importer popping open, the private AI offer). Now the first chat
 * ("Meet <name>") walks a new owner through three steps with scripted lines and tap buttons, each step's app opening on
 * the right of the chat (desktop) or full screen (phone, narrow window):
 *   welcome  -> Let's start | Just chat for now   (the checklist card of the three steps first, then the buttons
 *                                                  under it: Miguel, 16 Dec 2026)
 *   importer -> Done, next step | I don't use another AI | Do this later
 *   phone    -> My phone is connected | Do this later   (the phone sheet's three steps in a pane, ticks on a real pairing)
 *   messenger-> Connected, next | Do this later         (Messages in the product, Store id messenger; the private AI
 *                                                        offer waits for this step: core/welcome.js)
 *   finish   -> Send me tips | No thanks               (the Agent Service's five-day tips, POST /wizard/v1/tips)
 * Feedback is no longer a step (Miguel, 16 Dec 2026: too much for a first run). Feedback is where the owner sees how
 * what he sent is doing, not where he writes it: he tells the agent, which files it through the Feedback app's tools.
 * Finish says so, and core/first-run-touches.js points one small tip at Feedback on the rail. The flow installs the
 * Feedback app quietly in the background when it is missing (installFeedback), so it is pinned for every new owner
 * (layouts/ai-apps/parts.js SEED_PINS); it never opens in the pane.
 * Rules (v2 after Miguel's real-Mac test, 11 Dec 2026):
 *   - "Do this later" on a step leaves that step open for later and moves straight on to the next one (the last one to
 *     Finish). Only "Just chat for now" on the welcome pauses the flow; that pause line keeps a "Continue setup" button,
 *     and while the flow is paused and unfinished one more sits under the newest message.
 *   - Short typed replies (done, next, ok, yes, finished, continue, skip, later...) answer the current step and are never
 *     sent to the AI (core/chats-send.js intercept). Anything else goes to the AI as usual; the Agent Service tells it
 *     where the onboarding stands (wizard-agent-service server/chat-onboarding-note.mjs), and the flow stays put.
 *   - One pane on the right: each step's app replaces the previous step's; Finish closes it. The phone steps are a
 *     docked pane too (the shell page web/phone/, the same phone sheet), never a floating sheet.
 *   - Every line and button is scripted here; the AI never writes them, and they are never sent to it. "finish setup"
 *     typed in this chat resumes at the first unfinished step.
 *   - Ticks come from real app state only: an import in the Importer, a paired phone, a Messenger account. A tap never
 *     ticks a step; the explicit skip (I don't use another AI) marks it skipped.
 *   - State is the box's ui-preference `chatOnboarding` (wizard-agent-service#916), written by Mac setup when it makes
 *     the Meet chat (wizard-setup#9) or by the Welcome's Say hello on a new Linux box; every device and a reload see the
 *     same place. A box without it (every box that finished onboarding before this) never sees any of it.
 *   - Steps left for later come back once, the next day, as one gentle nudge in the same chat.
 * Lines live in the thread as rows drawn by core/chats-threadpaint.js (threadParts), interleaved with real messages by
 * time. Loaded on the desktop and the phone shell; booted by desktop.js / app-boot.js with how to open an app. */
(() => {
  'use strict';
  if (window.WosChatOnboarding || typeof document === 'undefined') return;
  const PREFS = '/wizard/v1/ui-preferences', TIPS = '/wizard/v1/tips';
  const STEPS = ['importer', 'phone', 'messenger'];
  // Three steps, no switch (onboarding never ships behind one: a fresh install can't flip it, wizard-os#1656). The
  // Feedback step (wizard-ux#2920) is gone (Miguel, 16 Dec 2026); a box mid-way at it moves on to Finish (show).
  const ALL_STEPS = STEPS;
  const stepsOf = () => ALL_STEPS;
  const LEGACY = 'feedback';   // a step only older boxes still hold (their log lines stay drawn as history)
  const PHONE_PANE = 'wizard-phone-steps';   // the phone steps' pane (web/phone/), a shell page, not an installed app
  const FLOW = ['welcome', ...ALL_STEPS, LEGACY, 'finish', 'done'];
  const DAY_MS = 20 * 3600 * 1000;   // "the next day": a nudge 20 hours after the owner left steps for later
  const RESUME = /^\s*finish\s+(?:the\s+)?set\s*-?\s*up\s*[.!]?\s*$/i;
  const nameOf = { importer: 'the Importer', phone: 'your phone', messenger: 'Messages', feedback: 'Feedback' };
  // Each step leads with its benefit, then one line on what it does (Jan, wizard-ux#2845): the checklist card shows
  // both; the step's chat line is the title plus its own sentence (lineText). Only sources the Importer takes.
  const CHECK = {
    importer: ['Import memories from the AI you already use', 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.'],
    phone: ['Use Wizard on the go', 'Get the WizardOS app on your Android phone or iPhone.'],
    messenger: ['Never miss a message again', 'Connect your messaging apps into one inbox in Messages.'],
  };
  const COUNT = ['no', 'one', 'two', 'three', 'four', 'five'];

  /* ---------- the script: exact words (Miguel's brief), {name} the owner, {wizard} the Wizard ---------- */
  function lineText(key, v) {
    const mac = v.host !== 'linux';
    switch (key) {
      case 'welcome': return `Hi ${v.name || 'there'}, I'm ${v.wizard}, your Wizard. ${mac ? 'I live on this Mac, so what we talk about stays here.' : 'I live on your own computer, so what we talk about stays there.'} Let's get you set up in ${COUNT[v.count || STEPS.length]} quick steps, about five minutes. You can skip any of them and come back whenever you like.`;
      case 'importer': return `${CHECK.importer[0]}. The Importer on the right brings over what ChatGPT, Claude, Claude Code or Hermes know about you, so we don't start from zero.`;
      // "on the right" only while the phone steps are the step on screen: once the pane has moved on or closed, the same
      // row stays in the chat as history and must not point at a pane that is gone (Miguel's fresh Mac, 16 Dec 2026).
      case 'phone': return `${CHECK.phone[0]}. Scan the code ${v.past ? 'in the phone steps' : 'on the right'} with your phone's camera to get the WizardOS app for Android or iPhone, then follow its three steps.`;
      case 'phone-ok': return 'Your phone is connected.';
      case 'messenger': return `${CHECK.messenger[0]}. Messages on the right puts the apps you already use, like WhatsApp, Telegram or Slack, in one inbox, so you always stay up to date.`;
      // (history only: the Feedback step's line on a box that showed it before the step was dropped)
      case 'feedback': return 'Help shape Wizard. Feedback sends what\u2019s broken, or what you\u2019d like next, straight to the team.';
      // Finish carries the first-time tips (Miguel, 15 Dec 2026: one onboarding, not a second tips system after it):
      // where to talk, where the apps live, where running chats wait; then feedback goes through the agent (Miguel,
      // 16 Dec 2026: just tell me here; core/first-run-touches.js points at Feedback on the rail for its status), then
      // the daily tips question.
      // One idea per line, the key words bold (Miguel, 17 Dec 2026: the one dense paragraph was hard to skim); drawn as
      // markdown (rowHtml, MD_LINES).
      // One question per message (wizard-ux#3167): Finish asks only the tips question; the invite to ask anything is its
      // own line ('ask'), said once the tips question is answered.
      case 'finish': return 'You\u2019re all set. Three things to know:\n**Tap the mic** to talk to me.\nThe apps we just set up are **pinned on the left**.\nChats I\u2019m still working on wait in **Sent**.\n\nIf you hit a bug or want a feature, **just tell me here**. Your feedback makes WizardOS better.\n\nWant one short tip a day for the next five days?';
      case 'later': return 'No problem. Tap Continue setup or say \u201cfinish setup\u201d anytime and I\u2019ll pick up where we left off.';
      case 'later-importer': return 'Sure, the Importer stays pinned on the left for later.';
      case 'later-phone': return 'Sure, you can put me on your phone later.';
      case 'later-messenger': return 'Sure, Messages stays pinned on the left for later.';
      case 'tips-yes': return 'Great. Your first tip comes soon, then one a day for five days.';
      case 'ask': return 'Now ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom.\u201d';
      case 'nudge': return `One gentle nudge: ${listOf(v.open)} ${v.open.length > 1 ? 'are' : 'is'} still waiting from yesterday. Want to finish setup now? It only takes a few minutes.`;
      default: return '';
    }
  }
  const listOf = ks => { const n = ks.map(k => nameOf[k]); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; };
  const BUTTONS = {
    welcome: [['start', 'Let\u2019s start'], ['chat', 'Just chat for now']],
    importer: [['next', 'Done, next step'], ['skip', 'I don\u2019t use another AI'], ['later', 'Do this later']],
    phone: [['next', 'My phone is connected'], ['later', 'Do this later']],
    messenger: [['next', 'Connected, next'], ['later', 'Do this later']],
    finish: [['tips', 'Send me tips'], ['notips', 'No thanks']],
    nudge: [['resume', 'Finish setup'], ['notnow', 'Not now']],
    later: [['resume', 'Continue setup']],
  };
  // A me row: the button's words, or what the owner typed (entry key step.key.t-<word>, e.g. importer.next.t-done).
  // A tap on a checklist row (step.goto, wizard-ux issue 2973): the step's own title.
  // (the dropped Feedback step's buttons, for its me rows on a box that showed it)
  const OLD_BUTTONS = { feedback: [['next', 'Sent it, next'], ['later', 'Do this later']] };
  const label = (step, key, typed) => typed && /^t-[a-z-]{1,20}$/.test(typed) ? typed.slice(2).replace(/-/g, ' ')
    : key === 'typed' ? 'finish setup' : key === 'goto' ? CHECK[step]?.[0] || '' : (BUTTONS[step] || OLD_BUTTONS[step] || []).find(b => b[0] === key)?.[1] || '';

  /* ---------- the state machine (pure; tests/chat-onboarding.test.mjs) ---------- */
  const t36 = ms => Math.max(0, Math.round(ms)).toString(36);
  const entry = (who, key, now) => `${who}:${key}:${t36(now)}`;
  function parse(e) { const m = /^(bot|me):([a-z0-9._-]+):([a-z0-9]+)$/.exec(String(e)); return m ? { who: m[1], key: m[2], at: parseInt(m[3], 36) } : null; }
  const isOpen = (st, k) => !st.steps?.[k];
  // Something actually came over, not a source the Importer only found (web/setup/get-set-up.js, same rule).
  const imported = i => !!i && typeof i === 'object' && ['imported', 'partly'].includes(i.state || ((i.imported_at || i.archived_at) ? 'imported' : 'scanned'));
  const firstOpen = st => stepsOf(st).find(k => isOpen(st, k)) || 'finish';
  const nextOpen = (st, after) => { const S = stepsOf(st), i = S.indexOf(after); return i < 0 ? 'finish' : S.slice(i + 1).find(k => isOpen(st, k)) || 'finish'; };
  const openSteps = st => stepsOf(st).filter(k => isOpen(st, k));   // neither done nor explicitly skipped
  // Left for later (Do this later on it): still open (resume and the nudge come back to it), drawn as Later.
  const leftLater = (st, k) => isOpen(st, k) && (st.log || []).some(e => { const p = parse(e); return p && p.who === 'me' && p.key.startsWith(k + '.later'); });
  /** Paused (Just chat for now) with steps still open: a Continue setup button stays in reach. */
  const pausedOpen = st => !!st && !!st.paused && st.at !== 'done' && (openSteps(st).length > 0 || st.at === 'finish');
  /** The button the owner may tap now: the last scripted line, when it asks. */
  function prompt(st) {
    const last = parse((st.log || [])[(st.log || []).length - 1]);
    if (!last || last.who !== 'bot') return '';
    if (last.key === 'nudge') return 'nudge';
    if (last.key === 'later') return pausedOpen(st) ? 'later' : '';
    return BUTTONS[last.key] && last.key === st.at && !st.paused ? last.key : '';
  }
  function go(st, to, now) { st.at = to; st.paused = false; st.log.push(entry('bot', to, now)); return to; }
  function later(st, now) { st.paused = true; st.log.push(entry('bot', 'later', now)); if (!st.nudged && openSteps(st).length) st.nudgeAt = new Date(now + DAY_MS).toISOString(); }
  /**
   * reduce(state, action, now) -> { state, open, tips } (state copied; the input never changes).
   * action: { tap: [step, key] } | { type: 'show' } (first paint: the welcome line) | { type: 'resume', typed }
   *       | { type: 'facts', facts: { importer, phone, messenger } } | { type: 'tick' } (nudge time)
   *       | { type: 'walked' } (the Importer's walk reached its last screen: the Importer step is done, the flow stays
   *         on it until Done, next step, which glows)
   *       | { type: 'goto', step } (a tap on that step's checklist row: from the welcome, a pause, another step or after
   *         Finish; a skipped step is open again; never for a done step or the step that is now).
   * open: the step whose app this device opens now; tips: 'start' | 'stop' for the Agent Service's tips.
   */
  function reduce(input, action, now = Date.now()) {
    const st = JSON.parse(JSON.stringify(input || {}));
    st.steps = st.steps || {}; st.log = st.log || [];
    let open = '', tips = '';
    const a = action || {};
    if (!st.chat) return { state: input, open, tips };
    if (a.type === 'show') {
      // a box left at the dropped Feedback step: on to Finish (its line and buttons), once
      if (st.at === LEGACY && st.log.length) go(st, 'finish', now);
      else if (!(!st.log.length && (st.at || 'welcome') === 'welcome')) return { state: input, open, tips };
      else go(st, 'welcome', now);
    } else if (a.type === 'facts') {
      const was = JSON.stringify(st.steps);
      for (const k of stepsOf(st)) if (a.facts?.[k] === true && st.steps[k] !== 'done') {
        // While the Importer step is the one on screen, one finished import is not the step: the owner may have ticked
        // several sources and still be walking through them (Miguel, 17 Dec 2026: "1 of 3 done" while the Importer was
        // on "Claude Code · Step 2 of 3"). It ticks when the walk ends (walked) or on Done, next step.
        if (k === 'importer' && st.at === 'importer' && !st.paused) continue;
        st.steps[k] = 'done';
        // a phone that pairs while its step waits: ticked, said, and on to the next step
        if (k === 'phone' && st.at === 'phone' && !st.paused && st.log.length) { st.log.push(entry('bot', 'phone-ok', now)); open = go(st, nextOpen(st, 'phone'), now); }
      }
      if (JSON.stringify(st.steps) === was) return { state: input, open, tips };
    } else if (a.type === 'resume') {
      if (st.at === 'done' && !openSteps(st).length && st.tips) return { state: input, open, tips };
      st.log.push(entry('me', (prompt(st) === 'nudge' ? 'nudge' : st.at || 'welcome') + '.' + (a.typed ? 'typed' : 'resume'), now));
      open = go(st, firstOpen(st), now);
    } else if (a.type === 'noted') {
      // "later" typed while paused: the pause line (with its Continue setup) again, nothing else
      if (!pausedOpen(st)) return { state: input, open, tips };
      st.log.push(entry('me', 'later.wait.t-' + (/^[a-z]+(?:-[a-z]+)*$/.test(a.typed || '') && a.typed.length <= 20 ? a.typed : 'later'), now));
      st.log.push(entry('bot', 'later', now));
    } else if (a.type === 'walked') {
      if (!st.log.length || st.steps.importer === 'done') return { state: input, open, tips };
      st.steps.importer = 'done';
    } else if (a.type === 'goto') {
      const k = a.step;
      if (!st.log.length || !stepsOf(st).includes(k) || st.steps[k] === 'done' || (st.at === k && !st.paused)) return { state: input, open, tips };
      st.log.push(entry('me', k + '.goto', now));
      if (st.steps[k] === 'skipped') delete st.steps[k];
      open = go(st, k, now);
    } else if (a.type === 'tick') {
      if (!st.nudged && st.nudgeAt && Date.parse(st.nudgeAt) <= now && (st.paused || st.at === 'done') && openSteps(st).length) {
        st.nudged = true; st.log.push(entry('bot', 'nudge', now));
      } else return { state: input, open, tips };
    } else if (a.tap) {
      const [step, key] = a.tap;
      // a stale or double tap; the trailing Continue setup (later.resume) works whenever the flow is paused and unfinished
      const ok = prompt(st) === step || (step === 'later' && pausedOpen(st));
      if (!ok || !BUTTONS[step].some(b => b[0] === key)) return { state: input, open, tips };
      const typed = typeof a.typed === 'string' && /^[a-z]+(?:-[a-z]+)*$/.test(a.typed) && a.typed.length <= 20 ? '.t-' + a.typed : '';
      st.log.push(entry('me', step + '.' + key + typed, now));
      if (step === 'nudge' || step === 'later') { if (key === 'resume') open = go(st, firstOpen(st), now); }
      else if (step === 'welcome') { if (key === 'start') open = go(st, firstOpen(st), now); else later(st, now); }
      else if (step === 'finish') {
        st.tips = key === 'tips' ? 'yes' : 'no'; tips = key === 'tips' ? 'start' : '';
        st.at = 'done'; st.paused = false; st.doneAt = new Date(now).toISOString();
        if (key === 'tips') st.log.push(entry('bot', 'tips-yes', now));
        st.log.push(entry('bot', 'ask', now));   // the invite, only once the tips question is answered (wizard-ux#3167)
        if (!st.nudged && openSteps(st).length) st.nudgeAt = new Date(now + DAY_MS).toISOString(); else delete st.nudgeAt;
      } else if (key === 'later') {
        // Do this later on a step: it stays open for later, and the flow moves straight on (the last step to Finish)
        st.log.push(entry('bot', 'later-' + step, now));
        open = go(st, nextOpen(st, step), now);
      } else {
        if (key === 'skip') st.steps[step] = 'skipped';
        // Done, next step on the Importer: the owner says he is through with it (Miguel, 17 Dec 2026)
        if (step === 'importer' && key === 'next') st.steps.importer = 'done';
        open = go(st, nextOpen(st, step), now);
      }
    } else return { state: input, open, tips };
    if (st.log.length > 80) st.log = st.log.slice(-80);
    return { state: st, open: ALL_STEPS.includes(open) ? open : '', tips };
  }

  /* ---------- short typed replies (never sent to the AI) ---------- */
  const ADVANCE = new Set(['done', 'next', 'ok', 'okay', 'k', 'yes', 'yep', 'yeah', 'sure', 'finished', 'continue', 'go', 'next step', 'all done', 'im done', 'i m done', 'done next', 'lets go', 'let s go', 'start', 'lets start', 'let s start']);
  const LATER = new Set(['skip', 'later', 'skip it', 'not now', 'do this later', 'do it later', 'maybe later', 'no', 'no thanks', 'nope']);
  const wordOf = text => String(text || '').toLowerCase().replace(/[\u2019']/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  /** What a short typed reply means for the current step: a reduce action, or null (it goes to the AI). Pure. */
  function typedAction(st, text) {
    if (!st?.chat || !Array.isArray(st.log) || !st.log.length) return null;
    const w = wordOf(text); if (!w || w.length > 20) return null;
    const adv = ADVANCE.has(w), skip = LATER.has(w);
    if (!adv && !skip) return null;
    // "no"/"nope" only answer a yes/no question (Finish's tips, the nudge, a paused flow), never a step
    const slug = w.replace(/ /g, '-'), p = prompt(st);
    const tap = (step, key) => ({ tap: [step, key], typed: slug });
    if (p === 'welcome') return tap('welcome', adv ? 'start' : 'chat');
    if (ALL_STEPS.includes(p)) { if (['no', 'nope', 'no thanks'].includes(w)) return null; return tap(p, adv ? 'next' : 'later'); }
    if (p === 'finish') return tap('finish', ['yes', 'yep', 'yeah', 'sure', 'ok', 'okay', 'k', 'go'].includes(w) ? 'tips' : 'notips');
    if (p === 'nudge') return tap('nudge', adv ? 'resume' : 'notnow');
    if (pausedOpen(st)) return adv ? tap('later', 'resume') : { type: 'noted', typed: slug };
    return null;
  }

  /* ---------- drawing (rows in the Meet chat) ---------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const voice = st => ({ name: (window.WizConfig?.owner?.() || '').trim(), wizard: window.WizConfig?.agent?.() || 'Wizard', host: st.host || 'mac', open: openSteps(st), count: stepsOf(st).length });
  const OPEN_LABEL = { importer: 'Open the Importer', phone: 'Show the phone steps', messenger: 'Open Messages' };
  // Lines written as short markdown (bold key words, one idea per line): drawn by the chat's own renderer
  // (core/chat-kit.js WosChat.md: blank line = new paragraph, line break = <br>); a tiny stand-in if it is missing.
  const MD_LINES = new Set(['finish']);
  const mdLines = text => {
    try { if (typeof window.WosChat?.md === 'function') return window.WosChat.md(text); } catch (e) {}
    return text.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\*\*(\S[^*]*?\S|\S)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</p>`).join('');
  };
  function checklistHtml(st) {
    const S = stepsOf(st), cap = w => w.charAt(0).toUpperCase() + w.slice(1);
    const rows = S.map((k, i) => {
      const s = st.steps?.[k], now = !st.paused && st.at === k;
      const mark = s === 'done' ? '\u2713' : String(i + 1), lat = !s && !now && leftLater(st, k);
      const note = s === 'done' ? 'Done' : s === 'skipped' ? 'Skipped' : now ? 'Now' : lat ? 'Later' : '';
      // each row is a button (wizard-ux issue 2973): an open row goes to its step, the current or a done one opens its app
      return `<li class="cob-item${s ? ' ' + s : ''}${now ? ' now' : ''}${lat ? ' later' : ''}" data-cob-step="${k}"><button type="button" class="cob-go" data-cob-go="${k}"><span class="cob-n" aria-hidden="true">${mark}</span><span class="cob-t">${esc(CHECK[k][0])}<span class="cob-d">${esc(CHECK[k][1])}</span></span>${note ? `<span class="cob-s">${note}</span>` : ''}${s === 'done' ? '' : '<span class="cob-gt" aria-hidden="true">\u203a</span>'}</button></li>`;
    }).join('');
    const n = S.filter(k => st.steps?.[k] === 'done').length;
    return `<div class="cob-check" role="group" aria-label="Setup checklist" data-cob-check><div class="cob-ch"><b>${cap(COUNT[S.length] || String(S.length))} quick steps</b><span>${n} of ${S.length} done</span></div><ol>${rows}</ol></div>`;
  }
  function rowHtml(e, st, ask, v, lastBot) {
    if (e.who === 'me') {
      const [step, key, typed] = e.key.split('.');
      const words = label(step, key, typed); if (!words) return '';
      return `<div class="msg u cob-me" data-cob-row="${esc(e.key)}" data-morph-key="cob-${e.at}-${esc(e.key)}"><div class="bub"><p>${esc(words)}</p></div></div>`;
    }
    // past: a step's line once the flow has moved on from it (a later scripted line, or the step is no longer current);
    // the phone line also while its QR is not on screen beside the chat (closed, narrow, phone shell: wizard-ux#3166)
    const past = e !== lastBot || st.at !== e.key || (e.key === 'phone' && !phoneShown);
    const text = lineText(e.key, past ? { ...v, past: true } : v); if (!text) return '';
    const live = e === lastBot && ask === e.key;
    // The Importer's walk ended (its done screen): Done, next step glows until tapped, to bring the eyes back here
    const glow = k => ask === 'importer' && k === 'next' && st.steps?.importer === 'done';
    const btns = live ? `<div class="ch-choices cob-btns" role="group" aria-label="Pick a reply">${BUTTONS[ask].map(([k, t]) => `<button type="button" data-cob="${ask}.${k}"${glow(k) ? ' class="cob-glow"' : ''}>${esc(t)}</button>`).join('')}</div>` : '';
    const reopen = ALL_STEPS.includes(e.key) && !(st.steps?.[e.key] === 'done' && e !== lastBot) ? `<button type="button" class="cob-open" data-cob-open="${e.key}">${OPEN_LABEL[e.key]}</button>` : '';
    // the welcome: its line, the checklist of the steps, then Let's start / Just chat for now under the list (Miguel,
    // 16 Dec 2026: the list comes first, the buttons follow)
    const body = MD_LINES.has(e.key) ? mdLines(text) : `<p>${esc(text)}</p>`;
    return `<div class="msg a cob-bot" data-cob-row="${esc(e.key)}" data-morph-key="cob-${e.at}-${esc(e.key)}"><div class="bub">${body}${reopen}${e.key === 'welcome' ? checklistHtml(st) : ''}${btns}</div></div>`;
  }
  /** For core/chats-threadpaint.js: null unless `thread` is the onboarding chat; else before(at) gives the scripted
   * rows up to that time (drawn before the real turn at `at`), rest() the ones after the last real turn. */
  function threadParts(thread) {
    if (!state?.chat || thread !== state.chat || !Array.isArray(state.log) || !state.log.length) return null;
    const rows = state.log.map(parse).filter(Boolean), ask = prompt(state), v = voice(state);
    const lastBot = [...rows].reverse().find(r => r.who === 'bot');
    let i = 0;
    const take = at => { let h = ''; while (i < rows.length && !(isFinite(at) && rows[i].at > at)) h += rowHtml(rows[i++], state, ask, v, lastBot); return h; };
    // Continue setup lives only on the pause line itself (its button stays live while paused). No second copy under
    // later replies: it sat outside any bubble, so it showed as stray plain text (Miguel's fresh Mac, 16 Dec 2026).
    return { before: at => isFinite(at) ? take(at) : '', rest: () => take(Infinity) };
  }

  /* ---------- the box: state, facts, taps ---------- */
  let state = null, loaded = false, H = null, writing = Promise.resolve();
  const log = s => { window.__chatOnboardingLog = (window.__chatOnboardingLog || []).concat(s).slice(-60); };
  const tsig = ms => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  const paint = () => { try { window.WizPhoneBanner?.refresh?.(); dispatchEvent(new Event('wizreachchange')); dispatchEvent(new Event('wos:chat-onboarding')); } catch (e) {} };
  const repaint = () => { paint(); checkPhone(); };
  // "Scan the code on the right" only while a drawn QR is on screen to the right of the phone line (wizard-ux#3166:
  // the line pointed at a pane that was closed, full screen over the chat in a narrow window, or not drawn yet).
  // While the phone step is current this is looked at again as the pane opens, closes or the window changes, and the
  // line is redrawn when the answer changes; any doubt says "in the phone steps", next to Show the phone steps.
  const QR_DRAWN = '[data-qr][data-drawn] canvas';
  const boxOn = (n, w = innerWidth, h = innerHeight) => {
    if (!n || !n.getClientRects().length) return null;
    // (a hidden split side keeps its box: visibility hidden, wizard-ux#3166)
    if (n.checkVisibility ? !n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : getComputedStyle(n).visibility !== 'visible') return null;
    const b = n.getBoundingClientRect();
    return b.width > 40 && b.height > 40 && b.right > 0 && b.bottom > 0 && b.left < w && b.top < h ? b : null;
  };
  function phoneQrShown() {
    const line = [...document.querySelectorAll('.cob-bot[data-cob-row="phone"]')].filter(n => n.getClientRects().length).at(-1);
    const lb = line?.getBoundingClientRect();
    if (!lb || lb.width < 40 || lb.right <= 0 || lb.left >= innerWidth) return false;
    if (dock) return !dock.classList.contains('full') && !!boxOn(dock.querySelector(QR_DRAWN));
    for (const f of document.querySelectorAll(`iframe[data-own-app="${PHONE_PANE}"]`)) {
      const b = boxOn(f); if (!b || b.left < lb.right - 4) continue;
      let doc = null; try { doc = f.contentDocument; } catch (e) {}
      if (!doc) return true;   // (a page this shell can't read into: the pane itself is on screen beside the chat)
      if (boxOn(doc.querySelector(QR_DRAWN), b.width, b.height)) return true;
    }
    return false;
  }
  let phoneShown = false, phoneTimer = 0;
  function checkPhone() {
    const live = !!state && state.at === 'phone' && !state.paused && typeof innerWidth === 'number';
    let now = false; try { now = live && phoneQrShown(); } catch (e) {}
    if (live && !phoneTimer) phoneTimer = setInterval(checkPhone, 500);
    else if (!live && phoneTimer) { clearInterval(phoneTimer); phoneTimer = 0; }
    if (now !== phoneShown) { phoneShown = now; setPhoneLine(); }
  }
  // The live phone line (the newest scripted line of each drawn Meet thread) gets its new words in place: no repaint of
  // the whole thread (or of what else listens to wizreachchange) for a pane that opened or closed.
  function setPhoneLine() {
    const v = voice(state), want = lineText('phone', phoneShown ? v : { ...v, past: true });
    const lastOf = new Map();
    for (const n of document.querySelectorAll('.cob-bot[data-cob-row]')) lastOf.set(n.parentNode, n);
    for (const n of lastOf.values()) {
      const p = n.dataset.cobRow === 'phone' && n.querySelector('.bub > p');
      if (p && p.textContent !== want) p.textContent = want;
    }
  }
  // a tap, a key (Esc hides a pane) or a resize can move the pane: look again right after it settles
  const checkSoon = () => { if (phoneTimer) { setTimeout(checkPhone, 60); setTimeout(checkPhone, 320); } };
  const valid = v => !!v && typeof v === 'object' && typeof v.chat === 'string' && !!v.chat && FLOW.includes(v.at || 'welcome');
  async function read() {
    try {
      const r = await fetch(PREFS, { credentials: 'same-origin', cache: 'no-store', signal: tsig(8000) });
      if (!r.ok) { if (r.status === 404 || r.status === 403) loaded = true; return state; }
      const got = (await r.json())?.chatOnboarding;
      const before = JSON.stringify(state);
      state = valid(got) ? got : null; loaded = true;
      if (JSON.stringify(state) !== before) repaint();
    } catch (e) { /* keep what we had */ }
    return state;
  }
  async function write(next) {
    state = next; repaint();
    const run = async () => {
      try {
        const r = await fetch(PREFS, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatOnboarding: next }) });
        if (!r.ok) { log('write:' + r.status); return; }
        // The Agent Service merges a write with what another device stored meanwhile (a finished step is never lost,
        // wizard-agent-service ui-preferences mergeChatOnboarding): draw what the box now holds.
        const kept = (await r.json().catch(() => null))?.chatOnboarding;
        if (valid(kept) && kept.chat === next.chat && JSON.stringify(kept) !== JSON.stringify(state)) { state = kept; repaint(); }
      } catch (e) { log('write:error'); }
    };
    writing = writing.then(run, run);
    return writing;
  }
  // Every change starts from the box's latest copy (another device may have moved on), then writes the whole state.
  let acting = Promise.resolve();
  function act(action) {
    const job = async () => {
      if (action.fresh !== false) await read();
      if (!state) return null;
      const out = reduce(state, action);
      if (out.state === state) return out;
      const was = state.at;
      await write(out.state);
      if (out.tips) tipsCall(out.tips);
      if (out.open) openStep(out.open);
      else if (ALL_STEPS.includes(was) && ['finish', 'done'].includes(out.state.at)) {
        // Finish closes the pane; the Meet chat takes the whole width again (closing an app can take the split's chat
        // side with it, so the thread is opened again)
        if (closePanes('') && H?.openThread) { try { H.openThread(state.chat); } catch (e) {} }
      }
      kick();
      return out;
    };
    const p = acting.then(job, job); acting = p.catch(() => {}); return p;
  }
  async function tipsCall(action) {
    try {
      const r = await fetch(TIPS, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      log('tips:' + action + ':' + r.status);
    } catch (e) { log('tips:error'); }
  }
  // Real app state, never a tap: something imported, a phone paired, a Messenger account connected.
  const appUrl = id => { const u = H?.app?.(id)?.url; return typeof u === 'string' && u && !u.includes('app-getting-ready') ? String(u).replace(/\/?$/, '/') : ''; };
  async function json(url, headers = {}) {
    try { const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json', ...headers }, signal: tsig(6000) }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }
  async function facts() {
    const f = {};
    const st = state || {};
    if (isOpen(st, 'importer') || st.steps.importer === 'skipped') { const u = appUrl('importer'); if (u) { const j = await json(u + 'api/imports', { 'X-Wizard-Request': 'importer' }); f.importer = Array.isArray(j?.imports) && j.imports.some(imported); } }
    if (st.steps?.phone !== 'done') {
      if (window.WizPhoneBanner?.paired) f.phone = true;
      else { const j = await json('/wizard/v1/settings'); f.phone = !!j?.settings?.setup?.phone_seen_at; }
    }
    if (st.steps?.messenger !== 'done') { const u = appUrl('messenger'); if (u) { const j = await json(u + 'api/agent-levels'); f.messenger = Array.isArray(j?.accounts) && j.accounts.length > 0; } }
    return f;
  }
  let polling = false;
  async function poll() {
    if (polling) return; polling = true;
    try {
      for (;;) {
        const live = state && state.at !== 'done';
        const nudgeDue = state && !state.nudged && state.nudgeAt;
        if (!state || (!live && !nudgeDue)) { await nap(60000); await read(); if (!state) continue; }
        if (live && !feedbackInstall) installFeedback();   // (a flow that appeared after boot: Mac setup wrote it late)
        if (document.visibilityState === 'visible' && state) {
          if (live) { const f = await facts(); if (ALL_STEPS.some(k => f[k] === true && state.steps?.[k] !== 'done' && !(k === 'importer' && state.at === 'importer' && !state.paused))) await act({ type: 'facts', facts: f }); }
          if (nudgeDue && Date.parse(state.nudgeAt) <= Date.now()) await act({ type: 'tick' });
        }
        await rest(state && !state.paused && state.at !== 'done' ? 5000 : 45000);
      }
    } finally { polling = false; }
  }
  const nap = ms => new Promise(r => setTimeout(r, ms));
  // A wait the next step cuts short (kick), so a step's facts are looked at as soon as it opens.
  let wake = null;
  const rest = ms => new Promise(r => { const t = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(t); wake = null; r(); }; });
  const kick = () => { try { wake?.(); } catch (e) {} };

  /* ---------- each step's app: on the right (desktop) or full screen (phone, narrow) ---------- */
  const narrow = () => (H?.narrow ? H.narrow() : (innerWidth || 1024) < 720);
  // One pane on the right: a step's app replaces the previous step's (Miguel, 11 Dec 2026); Finish closes it.
  const PANE_ID = { importer: 'importer', phone: PHONE_PANE, messenger: 'messenger' };
  const PANE_NAME = { importer: 'Importer', messenger: 'Messages' };
  function closePanes(keep) {
    opening++;   // a step still on its way never opens after the flow moved past it
    if (keep !== 'phone') closeDock();
    let closed = false;
    for (const k of ALL_STEPS) if (k !== keep) { try { closed = !!H?.closeBeside?.(PANE_ID[k]) || closed; } catch (e) {} }
    return closed;
  }
  // Each open is one generation: a newer open, Finish, or (for the flow's own opens) the flow leaving the step cancels it.
  let opening = 0;
  async function openStep(step, { tapped = false } = {}) {
    const id = PANE_ID[step], gen = ++opening;
    const gone = () => gen !== opening || (!tapped && (state?.at !== step || !!state?.paused));
    log('open:' + id);
    // The new step's app takes the one pane (the split keeps the chat beside it).
    // (the previous step's window is replaced in the split, not closed: closing a window the split no longer shows can
    // leave the split showing the new app alone)
    try { return await placeStep(step, id, gone); } catch (e) { log('open:error:' + id); return false; }
  }
  async function placeStep(step, id, gone = () => false) {
    if (step === 'phone') {
      // desktop: the phone steps are a docked pane like any app (the shell page web/phone/), never a floating sheet
      if (!narrow() && H?.beside) { if (await H.beside(id, 'Your phone', new URL('phone/', document.baseURI).pathname)) return true; }
      return openPhone();
    }
    closeDock();
    // A narrow window opens the app alone, unless it can't open yet: then its getting-ready page, which says why.
    const alone = narrow() && await H?.ready?.(id);
    if (gone()) { log('open:cancelled:' + id); return false; }
    if (!alone && H?.beside) { if (await H.beside(id, PANE_NAME[step])) return true; }
    if (H?.openApp) return H.openApp(id) !== false;
    return false;
  }
  // Feedback on every new owner's rail with no step (Miguel, 16 Dec 2026): while the flow is unfinished, a box without
  // the Feedback app installs it quietly the way the Store does (the App Index listing's release,
  // store/store-install.js); the rail pins it once it is there (layouts/ai-apps/parts.js SEED_PINS). It never opens in
  // the pane and nothing in the chat waits on it. Once per page; a failure is only logged.
  const FEEDBACK = 'feedback';
  let feedbackInstall = null;
  function installFeedback() {
    if (feedbackInstall || !state || state.at === 'done') return feedbackInstall;
    feedbackInstall = (async () => {
      await Promise.resolve(window.WizCore?.refreshApps?.()).catch(() => {});
      if (H?.app?.(FEEDBACK) || (window.WizCore?.backendApps?.() || []).some(a => a?.id === FEEDBACK)) return 'present';
      const base = new URL('./', document.baseURI);
      const m = await import(new URL('store/store-install.js', base).href);
      const release = await m.listedRelease(FEEDBACK, { base });
      log('install:' + FEEDBACK);
      await m.installRelease({ ...release, operation: 'install' }, { base });
      await Promise.resolve(window.WizCore?.refreshApps?.()).catch(() => {});
      log('installed:' + FEEDBACK);
      return 'installed';
    })().catch(e => { log('install:error:' + FEEDBACK + ':' + String(e?.message || e).slice(0, 80)); return 'failed'; });
    return feedbackInstall;
  }
  let dock = null;
  function closeDock() { if (!dock) return; try { window.WizPhoneBanner?.unmount?.(); } catch (e) {} dock.remove(); dock = null; document.documentElement.classList.remove('cob-docked'); }
  function openPhone({ another = false } = {}) {
    if (dock) return true;
    dock = document.createElement('aside');
    dock.className = 'cob-dock' + (narrow() ? ' full' : '');
    dock.setAttribute('role', 'complementary'); dock.setAttribute('aria-label', 'Put your Wizard on your phone');
    dock.innerHTML = '<div class="cob-dh"><button type="button" class="cob-back" data-cob-dock="close">\u2039 Back to chat</button><b>Your phone</b><button type="button" class="cob-x" data-cob-dock="close" aria-label="Close">\u00d7</button></div><div class="cob-db"></div>';
    dock.addEventListener('click', e => { if (e.target.closest('[data-cob-dock="close"]')) closeDock(); });
    try { const b = document.getElementById('bar'); const r = b && getComputedStyle(b).visibility !== 'hidden' ? b.getBoundingClientRect() : null; dock.style.setProperty('--cob-top', Math.round((r?.height ? r.bottom : 0) + 12) + 'px'); } catch (e) {}
    document.body.appendChild(dock);
    document.documentElement.classList.add('cob-docked');
    const body = dock.querySelector('.cob-db');
    if (!window.WizPhoneBanner?.mount?.(body, { another })) {
      body.innerHTML = '<p class="cob-dnote">Get the WizardOS companion app at <a href="https://aiwizards.com/android" target="_blank" rel="noopener noreferrer">aiwizards.com/android</a>, then open your Wizard from it. On iPhone, open your Wizard in Safari and tap <b>Add to Home Screen</b>.</p>';
    }
    log('open:phone');
    return true;
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest?.('[data-cob], [data-cob-open], [data-cob-go]');
    if (!t || !state) return;
    e.preventDefault(); e.stopPropagation();
    if (t.dataset.cobOpen) { openStep(t.dataset.cobOpen, { tapped: true }); return; }
    if (t.dataset.cobGo) {
      // a checklist row: the step that is now, or a done one, opens its app again; any other goes to that step
      const k = t.dataset.cobGo; if (!ALL_STEPS.includes(k)) return;
      log('row:' + k);
      if (state.steps?.[k] === 'done' || (state.at === k && !state.paused)) openStep(k, { tapped: true });
      else act({ type: 'goto', step: k });
      return;
    }
    const [step, key] = t.dataset.cob.split('.');
    t.closest('.cob-btns')?.querySelectorAll('button').forEach(b => { b.disabled = true; });
    log('tap:' + step + '.' + key);
    act({ tap: [step, key] });
  }, true);
  // The Importer's own window (core/app-frame.js iframe[data-own-app="importer"]; an opaque sandbox under the browser
  // boundary, so origin "null" from that exact frame) tells the shell where its walk is (wizard-importer web/app.js
  // tellShell): walk-done = its last screen after something came in or was asked for (the step ticks, Done, next step
  // glows); hello = its last screen with everything put off (only the answer); continue = its Continue setup button,
  // the same as tapping Done, next step. Answered with whether the Importer step is the one on screen, so the
  // Importer shows Continue setup only inside the onboarding. Nothing else crosses.
  const importerFrame = src => [...document.querySelectorAll('iframe[data-own-app="importer"]')].some(f => f.contentWindow === src);
  addEventListener('message', e => {
    const d = e.data;
    if (!d || typeof d !== 'object' || d.source !== 'wizard-importer' || !['walk-done', 'continue', 'hello'].includes(d.event)) return;
    if ((e.origin !== location.origin && e.origin !== 'null') || !e.source || !importerFrame(e.source) || !state) return;
    const live = state.at === 'importer' && !state.paused;
    log('importer:' + d.event);
    // (an opaque sandbox can only be answered with '*'; the answer is one boolean)
    try { e.source.postMessage({ source: 'wizard-onboarding', step: 'importer', live }, e.origin === 'null' ? '*' : e.origin); } catch (err) {}
    if (d.event === 'walk-done') act({ type: 'walked' });
    else if (d.event === 'continue' && live) act({ tap: ['importer', 'next'] });
  });
  for (const t of ['click', 'keyup', 'resize', 'transitionend']) addEventListener(t, checkSoon, true);
  addEventListener('wos:phone-paired', () => { if (state && state.steps?.phone !== 'done') act({ type: 'facts', facts: { phone: true } }); });
  addEventListener('focus', () => { if (loaded) read(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && loaded) read(); });

  let booted = false, shown = false;
  async function boot(h) {
    if (booted) return; booted = true; H = h || {};
    await read();
    if (!state) { repaint(); poll(); return; }
    log('state:' + state.at);
    // First paint of a fresh onboarding: the welcome line and its checklist, once per box (reduce keeps it once).
    if (!state.log?.length) {
      await act({ type: 'show' });
      if (!shown && H.openThread) { shown = true; try { H.openThread(state.chat); } catch (e) {} }
    } else if (state.at === LEGACY) await act({ type: 'show' });
    installFeedback();
    poll();
  }
  /** core/welcome.js on a new Linux box (no Mac setup): its Say hello made the first chat, which now gets the flow. */
  async function begin(chat, host = 'linux') {
    if (typeof chat !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(chat) || chat === '__new__') return false;
    await read();
    if (state || !loaded) return false;
    const now = Date.now();
    const st = { chat, startedAt: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'), host, at: 'welcome', log: [] };
    await write(reduce(st, { type: 'show' }, now + 1500).state);   // just after the hello's own reply begins
    installFeedback();
    poll();
    return true;
  }
  // Settings › Devices' Pair another phone (wizard-ux#2825): the same phone pane as the
  // phone step, also after onboarding, opened on the connect-another steps.
  async function openPhonePane({ another = false } = {}) {
    try {
      // An already open pane (e.g. after its Done) is opened again, so it starts on the connect-another steps.
      if (another) { closeDock(); try { H?.closeBeside?.(PANE_ID.phone); } catch (e) {} }
      if (!narrow() && H?.beside) { if (await H.beside(PANE_ID.phone, 'Your phone', new URL('phone/', document.baseURI).pathname + (another ? '?another=1' : ''))) return true; }
      return openPhone({ another });
    } catch (e) { log('open:error:phone-pane'); return false; }
  }
  window.WosChatOnboarding = Object.freeze({
    boot, begin, threadParts, reduce, prompt, lineText, BUTTONS, STEPS, ALL_STEPS, openPhonePane,
    /** The quiet Feedback install (null until the flow asked for it): resolves 'present' | 'installed' | 'failed'. */
    get feedbackInstall() { return feedbackInstall; },
    get state() { return state; }, get loaded() { return loaded; },
    /** The phone banner never shows on a box that has (or is still reading) the chat onboarding. */
    hidesPhoneBanner: () => booted && (!loaded || !!state),
    /** The private AI offer waits until the Messenger step (or the flow is over / was left for later). */
    holdsPrivateOffer: () => !!state && state.at !== 'done' && !state.paused && ['welcome', 'importer', 'phone'].includes(state.at),
    /** core/chats-send.js: "finish setup", and a short reply to the current step (done, next, skip, later...) typed in
     * the onboarding chat, are handled here and never sent to the AI. */
    intercept(thread, text) {
      if (!state || thread !== state.chat) return false;
      if (RESUME.test(String(text || ''))) { act({ type: 'resume', typed: true }); return true; }
      const a = typedAction(state, text); if (!a) return false;
      log('typed:' + (a.tap ? a.tap.join('.') : a.type));
      act({ ...a, fresh: false }); return true;
    },
    typedAction,
    /** The Chats list keeps the onboarding chat listed (pinned in Inbox) from the welcome on, while it is unfinished,
     * even before it holds any message (core/chats-inboxrows.js). */
    listsChat: id => !!state && typeof id === 'string' && id === state.chat && Array.isArray(state.log) && state.log.length > 0 && state.at !== 'done',
    /** The Wizard said its scripted lines in this chat (finished or not): the Chats list counts it as answered, so the
     * Meet chat stays in Inbox after setup like any chat with a reply, until he archives it (wizard-ux#3165). */
    spokeIn: id => !!state && typeof id === 'string' && id === state.chat && Array.isArray(state.log) && state.log.some(e => String(e).startsWith('bot:')),
    _closeDock: closeDock,
    // Android/browser Back and desktop Escape close the phone steps first (core/escape-back.js owner chat-onboarding-phone).
    get phoneOpen() { return !!dock; },
    backPhone() { if (!dock) return ''; closeDock(); return 'chat-onboarding-phone'; },
  });
})();
