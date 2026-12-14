/* Wizard UX core › the phone's bottom bar, for both shells (wizard-ux issue 1929; desktop: wizard-ux issue 2238).
 *
 * The phone's bar is Home · Chats · (orb) · Messenger · Apps. Its tiles and the Messenger slot's rule live here, once:
 *   tiles / html / put  what each tile shows (icon, name, badge), its markup and painting it in place;
 *   pinned / slotId     the Messenger slot: the app the owner put there (wos.phone.slot.v1, synced as ui-preferences
 *                       phoneSlot by WizLive.setPhoneSlot), else Messenger, else the first chat/messaging app.
 * The phone shell (app-sections.js) draws its bar with these. The desktop (desktop below) draws the same bar in the AI
 * apps view's narrower window (on for everyone since its switch wizard/desktop-phone-bar went; James, 1 Dec 2026: "use the same four
 * slots as the mobile version"): the same tiles either side of the desktop's orb, the Messenger and Apps slots opening
 * the phone's own app menu (app-appspanel.js, loaded by desktop.html too) and AI chats its views menu (the shared Chats
 * switcher, app-chatsswitch.js). The layout says where each tile goes (layouts/ai-apps/desktop-phonebar.js). */
'use strict';
(() => {
  window.WizCore = window.WizCore || {};
  const SLOT_KEY = 'wos.phone.slot.v1';
  const CHATTY = /messeng|messag|chat|signal|telegram|whatsapp|imessage|sms/i;
  const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  /* The filled bar (wizard-ux issue 2484, on for everyone since 6 Dec 2026; Robert picked the set on 2-6 Dec 2026):
   * Home is the Wizard hat with its doorway, Agents a round speech bubble, Messages a square one, Apps three rounded
   * squares with a small hat. Filled, no outline, in the tile's own colour (core/phone-sections.css sets it) with a
   * light sheen: 15% lighter at the top, 9% darker at the bottom, about 24 degrees off horizontal. Each shape is drawn
   * at its ink size in a 24 px box, the tops where the four read as one row (the hat's at 1.65, the bubbles' at 2.95,
   * the grid's at .65). An app pinned into the Messenger slot, or one open in Apps, keeps its own icon and name.
   * The two bubbles are Lucide's own silhouettes (wizard-ux issue 2514), not a body and a tail drawn apart: Agents is
   * message-circle (M7.9 20A9 9 0 1 0 4 16.1L2 22Z), Messages message-square (M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1
   * 2-2h14a2 2 0 0 1 2 2z), each filled plus its 2 px round stroke. That stroke is written into the outline (the circle's
   * radius and the square's corners one px larger, the tail's tip rounded with a 1 px radius), so the bar stays fill
   * only, and the whole is scaled to the ink it had: Agents by 19.7/21 to 19.7 px at 2.15,2.95, Messages by 18.7/20 to
   * 18.7 px at 2.65,2.95 (tests/phone-bar-filled.test.mjs checks both against the stroked Lucide originals). */
  const HAT = 'M3.35 23.95L9.18 8.54C10.05 6.4 10.18 3.55 8.93 2.36C8.69 2.08 8.86 1.65 9.43 1.65C11.54 1.77 13.28 4.5 15.02 8.31L20.65 23.95H14.15V20.19C14.15 19.36 13.03 19 12.09 18.46C11.14 19 10.05 19.36 10.05 20.19V23.95z';
  const SHAPES = {
    home: `<path d="${HAT}"/>`,
    chats: '<path d="M8.546 20.852A9.381 9.381 0 1 0 3.948 16.254L2.2 21.411A.938 .938 0 0 0 3.389 22.6Z"/>',
    slot: '<path d="M21.35 15.105A2.805 2.805 0 0 1 18.545 17.91H7.712L4.246 21.376A.935 .935 0 0 1 2.65 20.715V5.755A2.805 2.805 0 0 1 5.455 2.95H18.545A2.805 2.805 0 0 1 21.35 5.755Z"/>',
    apps: `<rect x="2" y="2.35" width="8.6" height="8.6" rx="2.4"/><rect x="2" y="13.75" width="8.6" height="8.6" rx="2.4"/><rect x="13.4" y="13.75" width="8.6" height="8.6" rx="2.4"/><path transform="translate(12.157 -.112) scale(.4619)" d="${HAT}"/>`,
  };
  /* Robert's approved phone navigation (humanitylabs-org/wizard-ux#2901, 14 Dec 2026; switch wizard/phone-nav-approved,
   * off by default: with it off the shapes above are drawn as before). AI Chats is the squarish robot speech bubble
   * (antenna, two eye cutouts, the tail at its lower left), traced from the supplied 60 x 72 reference mask (one CSS px is
   * 3.0076 mask px, so it fills 19.95 x 23.94 px of the 24 px box, centred); Messages is two overlapping filled Lucide
   * message-circles (M7.9 20A9 9 0 1 0 4 16.1L2 22Z), mirrored so the tail is on the right, each 28 image px with a 1.2
   * stroke at the mockup's 591 image px = 393 CSS px, the front one 8 image px right of and below the rear one with a
   * one image px gap cut out of the rear, the whole mark 2 CSS px lower; the hat is the same hat at 99% with its base
   * where the approved crop has it. One path each, flat in the tile's colour (the switch's tweak.css colours them). */
  const NAV = 'wizard/phone-nav-approved';
  const navOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(NAV); } catch (_) { return false; } };
  const NAV_SHAPES = {
    home: `<path transform="translate(.12 -2.021) scale(.99)" d="${HAT}"/>`,
    chats: '<path d="M10.337 1.722A1.662 1.662 0 1 1 13.662 1.722A1.662 1.662 0 1 1 10.337 1.722ZM11.069 2.72H12.732V6.71H11.069ZM5.949 6.244H18.051A3.923 3.923 0 0 1 21.975 10.168V15.421A3.923 3.923 0 0 1 18.051 19.345H5.949A3.923 3.923 0 0 1 2.025 15.421V10.168A3.923 3.923 0 0 1 5.949 6.244ZM6.348 18.68L10.67 18.68L6.348 24.133ZM6.713 12.861A1.712 1.712 0 1 0 10.138 12.861A1.712 1.712 0 1 0 6.713 12.861ZM13.945 12.861A1.712 1.712 0 1 0 17.37 12.861A1.712 1.712 0 1 0 13.945 12.861Z"/>',
    slot: '<path d="M15.923 6.885A7.448 7.448 0 1 0 6.329 16.478A8.113 8.113 0 0 1 15.923 6.885ZM17.497 21.541A7.448 7.448 0 1 1 20.985 18.053L22.471 22.436A0.465 0.465 0 0 1 21.881 23.026Z"/>',
    apps: SHAPES.apps,
  };
  const shapeOf = n => (navOn() ? NAV_SHAPES : SHAPES)[n];
  /* A tile with a menu says so (humanitylabs-org/wizard-ux#2923; Miguel, 14 Dec 2026: the double tap on Messages "is
   * just not intuitive"; switch wizard/tile-menu-hint, off by default: with it off the tiles are drawn as before). The
   * Messenger slot's app that handed Wizard its own menu (WizardApp.menu, core/app-services.js menu.tile) gets a small ▾
   * after its name, and the app's short label for what is on after a dot ("Messages · Unread ▾"). Where the tile is too
   * narrow for both (the phone's, about 80 px) the label takes the name's place ("Unread ▾", cut with … if long; the
   * tile's bubble and its spoken name still say Messages), so what is on stays readable (tile-menu-hint/tweak.css). The
   * ▾ is always one tap: it opens the menu also while another section is in front (the bar's
   * taps: app-sections.js and desktop below). */
  const HINT = 'wizard/tile-menu-hint';
  const hintOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(HINT); } catch (_) { return false; } };
  const tileMenu = id => { try { return id && hintOn() ? window.WizAppServices?.menu?.tile?.(id) || null : null; } catch (_) { return null; } };
  const filled = n => navOn() ? `<span class="dsg pbf-ic" data-pbf="${n}" data-pbf-nav=""><svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none">${shapeOf(n)}</g></svg></span>` :
    `<span class="dsg pbf-ic" data-pbf="${n}"><svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="pbf-${n}" gradientUnits="userSpaceOnUse" x1="6.65" y1="0" x2="17.35" y2="24">` +
    '<stop offset="0" style="stop-color: color-mix(in srgb, currentColor 85%, white)"/><stop offset="1" style="stop-color: color-mix(in srgb, currentColor 91%, black)"/></linearGradient></defs>' +
    `<g fill="url(#pbf-${n})" stroke="none">${SHAPES[n]}</g></svg></span>`;

  /* ---- the Messenger slot ---- */
  function pinned(APP) { try { const v = localStorage.getItem(SLOT_KEY) || ''; return APP[v] && APP[v].url ? APP[v].id : ''; } catch (_) { return ''; } }
  /* Messenger, else an installed app that provides messaging, else a chat-named app. Never Chats or an agent's chats, and
   * never a connection or system app (wizard-ux issue 2366: "ChatGPT" matched "chat" on every stock box without
   * Messenger): the box says so (type external, provides ai-connection); an old cached list without provides is caught
   * by the AI connections' names. No app at all: '' (the tile reads Messenger and its menu offers to get it). */
  const AI_LINK = /chatgpt|claude|tinfoil|openai|anthropic|gemini/i;
  const provides = (x, n) => Array.isArray(x.provides) && x.provides.includes(n);
  const slotFit = (x, chatsId) => !!x && !!x.url && x.kind === 'wizard' && x.id !== chatsId && !x.agent;
  const notMessaging = x => x.type === 'external' || x.category === 'system' || x.system === true || provides(x, 'ai-connection') ||
    AI_LINK.test(x.id) || AI_LINK.test(x.name || '');
  function defaultSlot(APP, APPS, chatsId) {
    if (APP.messenger?.url) return APP.messenger.id;
    const ok = APPS.filter(x => slotFit(x, chatsId) && !notMessaging(x));
    const a = ok.find(x => provides(x, 'messaging')) || ok.find(x => CHATTY.test(x.id) || CHATTY.test(x.name || ''));
    return a ? a.id : '';
  }
  const slotId = (APP, APPS, chatsId) => pinned(APP) || defaultSlot(APP, APPS, chatsId);
  // The slot's app itself, or null: the desktop's ⌥M opens it (desktop/desktop-pickany.js).
  const slotApp = (APP, APPS, chatsId) => { const id = slotId(APP, APPS, chatsId); return id ? APP[id] || null : null; };

  /* ---- the tiles ---- */
  function sigil(a) {
    const Sg = window.WizSigil; if (!Sg || !a) return '';
    const s = Sg.of(a.sigil || a); return `<span class="dsg" style="--c:${a.sgc || s.color}">${a.sgh || Sg.html(a.sigil || a)}</span>`;
  }
  /* The one icon an app has on the bar (wizard-ux issue 2635: the orb and the bar disagreed, the orb drawing Messenger's
   * old store glyph next to the bar's Messages bubble): the Messages shape for the app in the Messenger slot unless the
   * owner pinned it there, else its own sigil. The bar's tiles and the orb (app-desks.js paintOrbApp, drawn white) both
   * draw it from here, so a later icon change reaches both. `orbIcon(a)` works the slot out itself (the phone's apps);
   * `orbOf(icon)` is a tile's icon as the orb draws it (a bar shape in white, a sigil as it is: WizSigil.orb whitens it). */
  const appIcon = (a, { slotApp = null, isPinned = false, white = false } = {}) => !a ? '' :
    slotApp && slotApp.id === a.id && !isPinned ? (white ? orbShape('slot') : filled('slot')) : sigil(a);
  function orbIcon(a) {
    const reg = window.WizCore.apps?.('mobile'); if (!a || !reg || !reg.APP) return sigil(a);
    const { APP, APPS } = reg;
    return appIcon(a, { slotApp: slotApp(APP, APPS, (APP.wizard || { id: 'wizard' }).id), isPinned: !!pinned(APP), white: true });
  }
  const orbOf = icon => { const n = /^<span class="dsg pbf-ic" data-pbf="(\w+)"/.exec(icon || ''); return n ? orbShape(n[1]) : icon || ''; };
  const tight = a => (typeof window.WizCore.tightName === 'function' ? window.WizCore.tightName(a) : '') || a.name;
  /* What each tile shows. `slotApp` the Messenger slot's app (or null), `isPinned` the owner put it there, `appsApp` the
   * app in the Apps slot (or null), `badge(id)` an app's waiting count, `named` AI / Humans naming for the two main
   * tiles. Nothing in the shell sets `named` any more: its only caller was the dropped wizard-ux#2163's switch
   * wizard/phone-chat-bar (humanitylabs-org/wizard-ux#2674 removed that caller and the switch). `named` itself stays
   * here, unreachable, ONLY because tests/phone-bar-filled.test.mjs:37 and :53 are owner-correction tests
   * (tools/owner-corrections.mjs) that call it directly with `named: true`; dropping it would drop their assertions,
   * which needs a `owner-approved-change` label linking @jdefleur's own approval (the guard's hard-coded APPROVERS),
   * not obtained here. Removing it is a small, safe follow-up once that sign-off exists. */
  function tiles({ CHATS_APP, slotApp = null, isPinned = false, appsApp = null, badge = () => '', named = false, menu = tileMenu }) {
    // An app the owner pinned into the Messenger slot, or has open in Apps, keeps its own icon and name. A window in Apps
    // that is no app (a link page or preview opened from a chat: the phone's winApp gives it only the page's title, no
    // id) leaves the tile Apps (wizard-ux issue 2723: the tile read "WizardOS · Importer: bring your AI · mockup").
    if (!appsApp?.id) appsApp = null;
    const own = slotApp && isPinned, sm = slotApp ? menu(slotApp.id) : null; // (sm: the slot app's menu, issue 2923)
    return {
      home: { label: 'Home', icon: filled('home'), badge: '' },
      chats: { label: 'AI Chats', icon: filled('chats'), badge: badge(CHATS_APP.id) || '' },
      // (the tile's words: its short name where the app has one; `full` is still what it is called)
      slot: { ...(!own ? { label: 'Messages', full: 'Messages', icon: filled('slot'), badge: slotApp ? badge(slotApp.id) || '' : '' }
        : { label: tight(slotApp), full: slotApp.name, icon: appIcon(slotApp, { slotApp, isPinned }), badge: '' }), ...(sm ? { menu: sm } : {}) },
      apps: { label: appsApp ? tight(appsApp) : 'Apps', full: appsApp ? appsApp.name : 'Apps', icon: appsApp ? appIcon(appsApp, { slotApp, isPinned }) : filled('apps'), badge: '' },
      ...(named ? { bar: { chats: ['AI', 'AI Chats'], ...(isPinned ? {} : { slot: ['Humans', 'Human Chats'] }) } } : {}),
    };
  }
  /* The tiles' markup: `here` the section in front, `menu` the tile whose menu is open (it is the lit one then).
   * Returns the two sides, Home and Chats left of the orb, the Messenger slot and Apps right of it. */
  function html(t, { here = '', menu = '', esc = escHtml } = {}) {
    const named = t.bar || {}, lit = menu || here;
    // (AI / Humans: the long words shown instead where the bar is wide; aria names the long one)
    // (a tile with its app's menu, issue 2923: its name, the app's label after a dot, and the ▾ that opens the menu)
    const hint = m => `<span class="sec-nm sec-hint"><span class="sec-nm-a">${esc(m.name)}</span>${m.label ? `<span class="sec-dot"> · </span><span class="sec-sub">${esc(m.label)}</span>` : ''}<span class="sec-chev" data-sec-chev="" aria-hidden="true">▾</span></span>`;
    const nm = n => named[n] ? `<span class="sec-nm sec-two"><span class="sec-short">${esc(named[n][0])}</span><span class="sec-long">${esc(named[n][1])}</span></span>` : t[n].menu ? hint({ name: t[n].label, label: t[n].menu.label }) : `<span class="sec-nm">${esc(t[n].label)}</span>`;
    const aria = n => `${esc(named[n] ? named[n][1] : t[n].full || t[n].label)}${t[n].menu?.label ? `, ${esc(t[n].menu.label)}` : ''}${t[n].badge ? `, ${esc(t[n].badge)} waiting` : ''}`;
    const tile = n => `<button class="sec-tile${n === lit ? ' on' : ''}${n === menu ? ' sec-menu' : ''}" type="button" data-sec="${n}" aria-label="${aria(n)}"${t[n].menu ? ' aria-haspopup="menu"' : ''}${menu && n !== 'home' ? ` aria-expanded="${n === menu}"` : ''}${n === here ? ' aria-current="page"' : ''}>${t[n].icon}${nm(n)}${t[n].badge ? `<b class="sec-bg">${esc(t[n].badge)}</b>` : ''}</button>`;
    const [a, b, c, d] = order();
    return { left: tile(a) + tile(b), right: tile(c) + tile(d) };
  }
  // The tiles in place (`morph`): a tile keeps its element when only its state changed (lit, a menu open), so a finger
  // held on it (its pointer capture) is not lost by a repaint.
  function put(box, markup, morph = false) {
    fill(box, markup, morph);
    // each tile's name length (--nm-n): the phone's big bar sizes a long name's type from it, so the name stays whole on
    // one line (wizard-ux issue 2723; core/phone-sections.css)
    // (a tile with a menu, issue 2923: its name and the ▾; the app's label after it is the part cut with …)
    for (const b of box.children || []) { const nm = b.querySelector?.('.sec-nm-a') || b.querySelector?.('.sec-nm'); if (nm && b.style) b.style.setProperty('--nm-n', [...nm.textContent].length + (nm.classList?.contains?.('sec-nm-a') ? 2 : 0)); }
  }
  function fill(box, markup, morph) {
    if (!morph || !box.children) { box.innerHTML = markup; return; }
    const t = document.createElement('template'); t.innerHTML = markup;
    if (!t.content) { box.innerHTML = markup; return; } // (a page with no <template>: drawn afresh)
    const now = [...box.children], next = [...t.content.children];
    if (now.length !== next.length || now.some((b, i) => b.dataset.sec !== next[i].dataset.sec)) { box.innerHTML = markup; return; }
    now.forEach((b, i) => {
      const n = next[i];
      for (const a of [...b.attributes]) if (!n.hasAttribute(a.name)) b.removeAttribute(a.name);
      for (const a of [...n.attributes]) if (b.getAttribute(a.name) !== a.value) b.setAttribute(a.name, a.value);
      if (b.innerHTML !== n.innerHTML) b.innerHTML = n.innerHTML;
    });
  }
  // The tiles in bar order, left to right, the orb between the second and third: also the phone's section order (sideways
  // swipes, the bar scrub's stops, the desks' order: app-sections.js), so a swipe lands on the tile next to this one.
  const BAR_ORDER = ['home', 'chats', 'slot', 'apps'];
  const order = () => BAR_ORDER;

  /* The ▾ tapped while the slot's app was not in front (issue 2923): the tap brought it to the front, and its menu opens
   * as soon as the app's window is in front with its menu (looked for every 40 ms; given up after 2.5 s). */
  // Whether a tap on a tile was on its ▾: the bar captures the finger on its tile (setPointerCapture), so the click lands
  // on the tile itself; where the finger went down tells.
  let chevDown = null;
  try { document.addEventListener('pointerdown', e => { const c = e.target?.closest?.('[data-sec-chev]'); chevDown = c ? { t: Date.now(), tile: c.closest('.sec-tile') } : null; }, true); } catch (_) {}
  const chevTap = e => hintOn() && (!!e.target?.closest?.('[data-sec-chev]') || (!!chevDown && Date.now() - chevDown.t < 1500 && chevDown.tile === e.target?.closest?.('.sec-tile')));
  function menuSoon(id, here, open = () => window.WizCore.appsPanel?.openFor?.('slot', 'tap')) {
    const until = Date.now() + 2500;
    const tryOpen = () => {
      if (window.WizCore.appsPanel?.isOpen?.()) return;
      if (here() && window.WizAppServices?.menu?.of?.(id) && open()) return;
      if (Date.now() < until) setTimeout(tryOpen, 40);
    };
    setTimeout(tryOpen, 0);
  }

  /* ---- the desktop: the same bar in the AI apps view's narrower window ----
   * `o` (layouts/ai-apps/desktop-phonebar.js): bar (the app bar's element), gap (the orb's spot in it), orb, on() (the
   * narrower window), front() (the app in front, '' for none), chatsFront() (a chat or the chats list
   * in front: true; Home's new chat: false; null where the list sits beside Home), home(), chats(), chatsList() (a view
   * was picked), app(id), store() (the App Store), chatsTitle() (the chats list's title ▾, the Chats switcher's
   * button), badge(id), toast(text). */
  function desktop(o) {
    const { APP, APPS } = window.WizCore.apps('desktop');
    const CHATS_APP = APP.wizard || { id: 'wizard', name: 'Chats' };
    const KEY = 'wos.phone-bar.desktop.v1';
    // (every listener through on(), so dispose() takes them all; gone: disposed, the bar is off for good)
    const offs = []; let gone = false;
    const on = (t, type, fn, opt) => { t.addEventListener(type, fn, opt); offs.push(() => t.removeEventListener(type, fn, opt)); };
    const live = () => !gone && o.on();
    let state = { apps: '' }; try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && typeof v.apps === 'string') state = v; } catch (_) {}
    const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {} };
    const store = { get(k, d) { try { const v = localStorage.getItem('wos.' + k); return v ? JSON.parse(v) : d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('wos.' + k, JSON.stringify(v)); } catch (_) {} } };
    const L = document.createElement('div'), R = document.createElement('div');
    L.className = 'sec-side left'; R.className = 'sec-side right';
    // The menus' layer: the phone's app menu sits in it as on the phone's screen (above the bar, at its right-hand slots).
    const layer = document.createElement('div'); layer.className = 'pb-layer'; document.body.append(layer);
    const sid = () => slotId(APP, APPS, CHATS_APP.id);
    const appsId = () => { const id = APP[state.apps]?.id || ''; return id && id !== sid() && id !== CHATS_APP.id ? id : ''; };
    // Home or AI chats with no app in front: a chat open, or the list alone, is Chats; where the list sits beside Home's
    // new chat (one screen for both) it is the one last asked for.
    let asked = 'home';
    function current() {
      const f = o.front(); if (f) return f === sid() ? 'slot' : 'apps';
      const c = o.chatsFront(); return c === true ? 'chats' : c === false ? 'home' : asked;
    }
    let menuFor = '';
    // One menu on the bar (wizard-ux issue 2232): the slots' app menu and the Chats menu, as on the phone.
    const sections = {
      on: live, current, slotId: sid, front: appsId,
      sections: () => ({}), menu: (name, open) => { const was = menuFor; if (open) menuFor = name; else if (menuFor === name) menuFor = ''; if (was !== menuFor) paint(); },
      pin: id => pinTo(id),
    };
    // Esc closes a menu first (the phone's Back).
    const watchers = [];
    const back = { watch: (isOpen, close) => watchers.push([isOpen, close]) };
    on(window, 'keydown', e => {
      if (e.key !== 'Escape') return;
      if (chatsOpen()) { window.WizCore.chatsSwitcher.close(); e.preventDefault(); e.stopImmediatePropagation(); return; }
      const w = watchers.find(([isOpen]) => isOpen()); if (!w) return;
      w[1](); e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    const sel = s => ({ '#dock': o.bar, '#secL': L, '#secR': R, '#orbWrap': o.orb })[s] || document.querySelector(s);
    const ico = (tag, cls, a, extra) => window.WizSigil ? window.WizSigil.box(tag, cls, a, extra) : `<${tag} class="${cls}">${escHtml(a.icon || '◇')}${extra || ''}</${tag}>`;
    const go = a => { if (a?.id) o.app(a.id); };
    const panel = window.WizCore.appParts.appspanel({ $: sel, APP, APPS, appVars: { desks: [], W: {}, sheet: null }, CHATS_APP, device: layer, esc: escHtml, ico, LIVE: window.WizLive, norm: window.WizCore.norm || (s => String(s || '').toLowerCase()), openApp: go, openStoreKind: () => o.store(), phoneBack: back, sections: () => sections, store, tapOpen: go, toast: (i, t) => o.toast?.(t), vib: () => {} });

    // The Messenger slot holds `id` from now on ('' or the default: the default back); synced like the phone's pin.
    function pinTo(id) {
      const before = sid(), v = !id || id === defaultSlot(APP, APPS, CHATS_APP.id) ? '' : APP[id]?.url ? APP[id].id : '';
      try { localStorage.setItem(SLOT_KEY, v); } catch (_) {}
      window.WizLive?.setPhoneSlot?.(v);
      // (the app picked and the one it replaced are this device's two most recent apps, as on the phone)
      const r = [sid(), before].filter(Boolean); store.set('recent', [...new Set([...r, ...store.get('recent', [])])].slice(0, 40));
      if (state.apps === sid()) { state.apps = ''; keep(); }
      o.app(sid()); paint();
    }
    // Every app that comes to the front is a recent app (the menu's Recent), and the Apps slot's unless it is the slot's.
    let seen = '';
    function noteFront() {
      const f = o.front(); if (!f || f === seen) { if (!f) seen = ''; return; }
      seen = f;
      const r = store.get('recent', []).filter(x => x !== f); r.unshift(f); store.set('recent', r.slice(0, 40));
      window.WizCore.appsPanelOpened?.(f);
      if (f !== sid() && f !== CHATS_APP.id && APP[f] && state.apps !== f) { state.apps = f; keep(); }
    }

    /* ---- the AI chats menu: the shared Chats switcher (its popover), placed over the AI chats tile ---- */
    const chatsOpen = () => !!window.WizCore.chatsSwitcher?.isOpen?.();
    let chatsClosedAt = 0;
    function openChats(tile) {
      const t = o.chatsTitle?.(); if (!t) return false;
      t.click(); // (the list's own title ▾: the switcher opens for that list)
      if (!chatsOpen()) return false;
      window.WizCore.chatsSwitcher.anchorTo?.(tile);
      sections.menu('chats', true); watchChats();
      return true;
    }
    function watchChats() { if (!chatsOpen()) { sections.menu('chats', false); return; } requestAnimationFrame(watchChats); }
    // A view picked from the bar's menu: the list shows it (narrower than the split, the list instead of the chat), as
    // the phone's Chats menu shows the list in the view picked.
    on(document, 'click', e => { if (menuFor === 'chats' && e.target.closest?.('#chatsSwitch [data-csview]')) setTimeout(() => o.chatsList?.(), 0); }, true);

    /* ---- painting ---- */
    let painted = '', drawn = false;
    function paint() {
      if (gone) return;
      if (!o.on()) {
        if (drawn) { L.remove(); R.remove(); drawn = false; painted = ''; window.WizCore.appsPanel?.close?.(); if (chatsOpen() && menuFor === 'chats') window.WizCore.chatsSwitcher.close(); menuFor = ''; }
        return;
      }
      if (!drawn || L.parentNode !== o.bar) { o.gap.before(L); o.gap.after(R); drawn = true; painted = ''; }
      noteFront();
      const s = sid(), slotApp = s ? APP[s] : null, a = appsId();
      const t = tiles({ CHATS_APP, slotApp, isPinned: !!pinned(APP), appsApp: a ? APP[a] : null, badge: id => window.WizCore.workspaceNav?.label?.(id) || o.badge?.(id) || '' }); // (the phone's counts first)
      const m = html(t, { here: current(), menu: menuFor });
      if (m.left + m.right !== painted) { painted = m.left + m.right; put(L, m.left, true); put(R, m.right, true); }
      // the app menu right-aligned with the Apps tile (the phone's sits at the screen's right edge, over the same tile)
      const r = R.lastElementChild?.getBoundingClientRect?.(); if (r?.width) layer.style.setProperty('--pb-right', Math.max(6, Math.round(innerWidth - r.right)) + 'px');
    }

    /* ---- taps and holds (the phone's: app-sections.js and app-chatsswitch.js) ---- */
    let quiet = 0, finger = null;
    const tileOf = e => e.target.closest?.('.sec-tile');
    // (before the Chats switcher's own outside-press close, so a tap on AI chats with its menu up only closes it)
    on(window, 'pointerdown', e => { if (chatsOpen() && tileOf(e)?.dataset.sec === 'chats' && o.bar.contains(e.target)) chatsClosedAt = Date.now(); }, true);
    on(o.bar, 'click', e => {
      const b = tileOf(e); if (!b || !live()) return;
      e.stopPropagation();
      if (Date.now() < quiet) return;
      const n = b.dataset.sec, A = window.WizCore.appsPanel;
      if (n === 'home') { asked = 'home'; o.home(); paint(); return; }
      if (n === 'chats') {
        if (chatsOpen() || Date.now() - chatsClosedAt < 400) { window.WizCore.chatsSwitcher?.close?.(); return; }
        if (current() === 'chats') { openChats(b); return; }
        asked = 'chats'; o.chats(); paint();
        return;
      }
      if (n === 'slot') {
        if (A?.isOpen?.() && A.target?.() === 'slot') { A.close(); return; }
        if (!sid() || current() === 'slot') { A?.openFor?.('slot', 'tap'); return; }
        o.app(sid());
        if (chevTap(e)) menuSoon(sid(), () => current() === 'slot'); // (the ▾, issue 2923: one tap, the app and its menu)
        return;
      }
      if (n === 'apps') {
        if (A?.isOpen?.() && A.target?.() === 'apps') { A.close(); return; }
        if (!appsId() || current() === 'apps') { A?.openFor?.('apps', 'tap'); return; }
        o.app(appsId());
      }
    });
    on(o.bar, 'pointerdown', e => {
      const b = tileOf(e); if (!b || !live() || e.button > 0) return;
      const n = b.dataset.sec; if (n === 'home') return;
      try { b.setPointerCapture(e.pointerId); } catch (_) {}
      if (n === 'chats') {
        finger = { id: e.pointerId, x: e.clientX, y: e.clientY, sec: n, held: false, t: setTimeout(() => { if (!finger) return; finger.held = true; quiet = Date.now() + 900; if (!chatsOpen()) openChats(b); }, 350) };
        return;
      }
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, sec: n };
      panel.appsPanelHold(e, n);
    });
    on(o.bar, 'pointermove', e => {
      if (!finger || e.pointerId !== finger.id) return;
      if (finger.sec === 'chats') {
        if (!finger.held && Math.hypot(e.clientX - finger.x, e.clientY - finger.y) > 10) clearTimeout(finger.t);
        if (finger.held) { const it = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#chatsSwitch [data-csview]'); document.querySelectorAll('#chatsSwitch [data-csview]').forEach(x => x.classList.toggle('hot', x === it)); }
        return;
      }
      panel.appsPanelHoldMove(e);
    });
    const end = e => {
      if (!finger || e.pointerId !== finger.id) return;
      const f = finger; finger = null;
      if (f.sec === 'chats') {
        clearTimeout(f.t); if (!f.held) return;
        quiet = Date.now() + 700;
        const it = e.type === 'pointerup' ? document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#chatsSwitch [data-csview]') : null;
        if (it) { window.WizCore.chatsSwitcher.pick(it.dataset.csview); o.chatsList?.(); } else window.WizCore.chatsSwitcher?.close?.();
        return;
      }
      if (panel.appsPanelHoldEnd(e)) quiet = Date.now() + 700; // the held menu had this finger (letting go picked or closed)
    };
    on(o.bar, 'pointerup', end); on(o.bar, 'pointercancel', end);
    on(o.bar, 'contextmenu', e => { if (tileOf(e)) e.preventDefault(); });

    for (const t of ['wizard:app-counts', 'wizard:apps', 'wos:prefs', 'wizard:app-menu']) on(window, t, () => { painted = ''; paint(); });
    on(window, 'resize', () => paint());
    // A switch flipped (short names, wizard-ux issue 2363; AI / Humans): the tiles' words follow at once.
    if (typeof MutationObserver === 'function') { const mo = new MutationObserver(() => { painted = ''; paint(); }); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); offs.push(() => mo.disconnect()); }
    // The AI apps view unmounted (another layout picked): its bar, the menus' layer and every listener here go.
    function dispose() {
      if (gone) return; window.WizCore.appsPanel?.close?.(); if (menuFor === 'chats') window.WizCore.chatsSwitcher?.close?.();
      gone = true; offs.splice(0).forEach(f => f()); L.remove(); R.remove(); layer.remove(); drawn = false; menuFor = '';
    }
    return Object.freeze({ paint, dispose, current, slotId: sid, apps: appsId, menuFor: () => menuFor, el: { left: L, right: R, layer } });
  }

  /* ---- the open menu's pointer (wizard-ux issue 2272; on for everyone since the switch wizard/menu-pointer went) ----
   * Robert and James, 30 Nov 2026: "a little chat bubble point to the icon that it came from". A slot's menu (the Apps
   * menu for the Messenger and Apps slots, the Chats menu) keeps its place; `point(panel, tile)` tells it where the
   * tile's icon is: `--menu-ptr-x` (px from the panel's left edge, kept off its rounded corners) and `data-ptr`.
   * core/phone-sections.css draws the triangle from those. The desktop, or no tile: the panel is left as it was. */
  function pointerOn() {
    try { return document.documentElement.dataset.shell !== 'desktop'; } catch (_) { return false; }
  }
  function point(panel, tile) {
    if (!panel) return false;
    const clear = () => { if (panel.hasAttribute('data-ptr')) { panel.removeAttribute('data-ptr'); panel.style.removeProperty('--menu-ptr-x'); } return false; };
    const ic = tile ? tile.querySelector('.dsg') || tile : null, host = panel.offsetParent;
    if (!pointerOn() || !ic || !host || panel.hidden) return clear();
    const r = ic.getBoundingClientRect(), h = host.getBoundingClientRect(), w = panel.clientWidth || panel.offsetWidth;
    if (!r.width || !w) return clear();
    // (offsetLeft: the panel's resting place, not the scaled box it opens from; clientLeft: inside its border, where the
    // pointer's `left` counts from)
    const x = r.left + r.width / 2 - h.left - (host.clientLeft || 0) - panel.offsetLeft - (panel.clientLeft || 0), edge = 24;
    if (x < 0 || x > w) return clear(); // the icon is not under this panel at all
    panel.style.setProperty('--menu-ptr-x', Math.round(Math.min(w - edge, Math.max(edge, x)) * 10) / 10 + 'px');
    panel.setAttribute('data-ptr', '');
    return true;
  }

  /* ---- hold cards within thumb reach (wizard-ux issue 2630, on for everyone since 9 Dec 2026) ----
   * The phone's hold cards put their most used rows last, right above the icon the thumb holds: the Chats menu draws
   * Inbox · Sent · Archived under Folders (app-chatsswitch.js), the Apps menu opens on Recent (app-appspanel.js). The
   * desktop's narrow-window bar keeps its menus as they are. */
  function thumb() {
    try { return document.documentElement.dataset.shell !== 'desktop'; } catch (_) { return false; }
  }

  /* A tile's own bar shape for the orb (wizard-ux issue 2642: Home's hat, AI chats' bubble at rest, on for
   * everyone): the same path the lit tile draws, in plain white (the orb's treatment, no gradient). */
  const orbShape = n => !SHAPES[n] ? '' : `<span class="dsg pbf-ic" data-pbf="${n}"><svg viewBox="0 0 24 24" aria-hidden="true" data-orb-glyph=""><g fill="white" stroke="none">${shapeOf(n)}</g></svg></span>`;
  /* ---- a tile's double tap (AI chats -> Inbox, wizard-ux issues 2373 and 2564; Home -> Settings, wizard-ux issue 2647) ----
   * One timer per tile: `down(e)` on each finger-down, `double()` on its click is true for the second tap of a pair.
   * Taps are timed by their finger-down times (the event's own time stamp), so a phone busy painting what the first tap
   * opened still sees a quick second tap as one. DBL_MS, finger-down to finger-down: Android's double tap allows 300 ms
   * from the first finger-up to the second finger-down, so a relaxed phone double tap is 400-450 ms down to down (350 ms
   * missed them, wizard-ux issue 2564). A third tap starts a new pair. `down` says whether this finger-down may be the
   * second of a pair. */
  const DBL_MS = 450;
  const tapTime = e => Number(e && e.timeStamp) || (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function doubleTap(ms = DBL_MS) {
    let at = -1e9, gap = 1e9, pair = false;
    const near = () => gap >= 0 && gap < ms;
    return {
      down(e) { const t = tapTime(e); gap = pair ? 1e9 : t - at; at = t; pair = false; return near(); },
      double() { if (pair || !near()) return false; pair = true; return true; },
    };
  }
  window.WizCore.phoneBar = Object.freeze({ menuSoon, chevTap, SLOT_KEY, pinned, defaultSlot, slotId, slotApp, sigil, appIcon, orbIcon, orbOf, orbShape, tiles, html, put, desktop, point, thumb, order, doubleTap, DBL_MS });
})();
