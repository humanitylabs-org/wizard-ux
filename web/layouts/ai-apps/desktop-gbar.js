/* Wizard UX AI apps view (desktop) › one global title bar across apps (wizard-ux issue 3219; on for everyone,
 * no switch since humanitylabs-org/wizard-ux#3219). desktop(api) (layouts/ai-apps/desktop.js) calls this once.
 *
 * In the wide window only (below ONE.from, and with the bottom app bar switch, the desktop shows the phone's bar:
 * phone navigation stays as it is), and never while a Look is worn (it brings its own chrome):
 *   - one bar across the whole window, above the Apps column, the chats sidebar and every pane, in the same place for
 *     every app and in Split View;
 *   - on the left, the Wizard's given name as text (the sidebar's own name button and its menu, moved here: one
 *     control, never a copy), then the active pane's app name; it follows the pane in front (a click or focus in a
 *     pane, the pane model's focus) without moving anything else;
 *   - on the right, the magnifying glass for global Search (the shell's own search & launch, ⌥Space / ⌘K: apps,
 *     chats and commands), then the window arrangement buttons (desktop-modes.js's one group, moved here; kept in
 *     place, only out of sight while fewer than two windows show, so Search never shifts).
 * Each pane keeps its own header and its own actions. The geometry (everything below the bar moves down by its
 * height) is in layouts/ai-apps/desktop.css. */
import { CHATS } from '../apps/chrome.js';

export function gbarPart({ aadVars, api, appName, chatsEl, doc, el, head, icon, oneBar, onToggle = () => {}, root, scene, wsBtn }) {
  /** the bar shows: the window is wide (no phone bar) and no Look is worn */
  const on = () => !oneBar() && !root.dataset.look;
  const bar = el('header', 'aad-gbar wz-clear-chrome', { role: 'banner', 'aria-label': 'Title bar' });
  const left = el('div', 'aad-gl');
  const sep = el('span', 'aad-gsep', { 'aria-hidden': 'true' });
  const appEl = el('span', 'aad-gapp', { 'aria-live': 'polite' });
  left.append(sep, appEl);
  const right = el('div', 'aad-gr');
  const find = el('button', 'aad-ib aad-gfind', { type: 'button', 'aria-label': 'Search apps, chats and commands', title: 'Search (⌥Space)' });
  find.append(icon('search'));
  api.listen(find, 'click', e => { e.stopPropagation(); globalThis.__wux?.openPalette?.(); });
  const modesSlot = el('span', 'aad-gmodes');
  right.append(find, modesSlot);
  /* Swap sides (wizard-ux issue 3245, on for everyone): last in the bar, the two open sides of Split View trade
   * places (desktop/desktop-apprail.js swap). Keeps its place and is only out of sight while no split shows
   * (data-idle), so Search and the arrangement never move. */
  const swapBtn = el('button', 'aad-ib aad-gswap', { type: 'button', 'aria-label': 'Swap sides', title: 'Swap sides' });
  swapBtn.append(icon('swap'));
  // (a press never takes the keyboard from the app being typed in)
  api.listen(swapBtn, 'mousedown', e => e.preventDefault());
  api.listen(swapBtn, 'click', e => { e.stopPropagation(); globalThis.WosAppRail?.swap?.(); paint(); });
  function paintSwap() {
    if (swapBtn.parentNode !== right) right.append(swapBtn);
    const idle = !globalThis.WosAppRail?.swappable;
    if (swapBtn.hasAttribute('data-idle') !== idle) swapBtn.toggleAttribute('data-idle', idle);
    swapBtn.inert = idle;
  }
  bar.append(left, right);
  bar.hidden = true;
  scene.append(bar);

  // the pane in front: the pane model's focus when that pane shows, else the one that shows
  const shows = n => !!n && n.isConnected !== false && !!n.getClientRects?.().length && n.getBoundingClientRect().width > 0;
  const chatsName = () => appName(CHATS) || 'Chats';
  /* The active pane: the last one clicked or focused, including a click or typing inside an app's own frame (the page
   * sees no pointer event then, only that frame becoming its active element, also when the focus goes straight from
   * one app's frame to the other's in Split View: no event reaches the page at all, so the bar looks again while it
   * shows), or the one the shell itself brought forward (the pane model's focus changing). */
  let active = '', focusSeen = '', actSeen = null, watching = false;
  const ROLE = { chat: 'chats', app: 'app', app2: 'app2' };
  const slotOf = n => !n?.closest ? '' : aadVars.secondEl?.contains(n) ? 'app2' : aadVars.pane?.el?.contains(n) ? 'app' : chatsEl?.()?.contains(n) ? 'chats'
    : ROLE[n.closest('[data-aad-role]')?.dataset.aadRole] || '';
  const mark = n => { const s = slotOf(n); if (s && s !== active) { active = s; paint(); } };
  api.listen(doc, 'pointerdown', e => { if (was) mark(e.target); }, true);
  api.listen(doc, 'focusin', e => { if (was) mark(e.target); }, true);
  // (an app served from the box itself: a press or focus inside its frame names it at once, whatever the shell does
  // with the keyboard focus next; a frame the page can't read falls back to the look below)
  const hookFrames = () => {
    for (const n of [aadVars.pane?.el, aadVars.secondEl]) for (const f of n?.querySelectorAll?.('iframe') || []) {
      try {
        const d = f.contentDocument; if (!d || d.__wuxGbar) continue; d.__wuxGbar = true;
        const hit = () => { if (was) { actSeen = doc.activeElement; mark(f); } };
        d.addEventListener('pointerdown', hit, true); d.addEventListener('focusin', hit, true);
      } catch (_) {}
    }
  };
  const look = () => { hookFrames(); const a = doc.activeElement; if (a !== actSeen) { actSeen = a; mark(a); } };
  api.listen(globalThis, 'blur', () => { if (was) api.after(0, look); });
  const watch = () => { if (!was) { watching = false; return; } look(); api.after(400, watch); };
  function activeName() {
    const m = globalThis.WizCore?.panes?.get?.() || {};
    if (m.focus !== focusSeen) { focusSeen = m.focus; active = m.focus || active; }
    const slots = { chats: shows(chatsEl?.()), app: !!aadVars.pane && shows(aadVars.pane.el), app2: !!aadVars.secondEl && shows(aadVars.secondEl) };
    const nameOf = slot => slot === 'app' ? appName(aadVars.pane?.id) : slot === 'app2' ? appName(m.app2) : chatsName();
    if (slots[active]) return nameOf(active);
    const front = root.dataset.aiFront === 'app' && slots.app ? 'app' : ['chats', 'app', 'app2'].find(s => slots[s]);
    return front ? nameOf(front) : chatsName();
  }
  let was = false;
  function paint() {
    const now = on();
    if (now !== was) {
      was = now;
      bar.hidden = !now;
      stayInRow(now);
      if (now) { root.dataset.aadGbar = ''; left.insertBefore(wsBtn, sep); actSeen = doc.activeElement; if (!watching) { watching = true; api.after(400, watch); } }
      else { delete root.dataset.aadGbar; root.style.removeProperty('--aad-gbar-l'); root.style.removeProperty('--aad-gbar-r'); if (wsBtn.parentNode !== head) head.prepend(wsBtn); }
      onToggle();   // (the arrangement group moves into the bar, or back to a pane header, at once)
      globalThis.dispatchEvent?.(new Event('resize'));
    }
    if (!now) { if (head.hasAttribute('data-gbar-empty')) head.removeAttribute('data-gbar-empty'); return; }
    // (the sidebar's header row with nothing left in it once the name moved up: folded away, never an empty strip)
    const empty = ![...head.children].some(n => !n.hidden && globalThis.getComputedStyle?.(n).display !== 'none');
    if (head.hasAttribute('data-gbar-empty') !== empty) head.toggleAttribute('data-gbar-empty', empty);
    paintSwap(); chatsFull();
    const name = activeName();
    if (appEl.textContent !== name) { appEl.textContent = name; appEl.title = name; }
    room();
  }
  /* The arrangement in the one-app-at-a-time view (the Apps column's own split, desktop/desktop-apprail.js), where the
   * shell's Full screen / Half screen do nothing: Full screen = the active side alone (the other stays open, as a
   * side's ✕ does); Half screen = Split View again, with the side shown last, else AI chats beside the app. */
  /* (wizard-ux issue 3237) also with AI chats as one side of that split (html[data-app-rail-chats]): every Full screen
   * there is this one, so the Apps column stays where it is and a click in it replaces the app showing */
  const rail = () => ((root.dataset.aadOne || root.dataset.appRailChats) && globalThis.WosAppRail?.state) || null;
  let partner = '';
  const CHATS_ID = 'wizard';
  const activeId = () => { const st = rail(); if (!st) return ''; activeName(); const m = globalThis.WizCore?.panes?.get?.() || {};
    return active === 'app2' ? m.app2 || st.right || '' : active === 'chats' && (!aadVars.pane || st.chats) ? CHATS_ID : aadVars.pane?.id || st.left || ''; };
  const halfPartner = () => { const cur = activeId(); return partner && partner !== cur ? partner : cur && cur !== CHATS_ID ? CHATS_ID : ''; };
  /** the arrangement buttons' state in that view: null elsewhere (the shell's own Full screen / Half screen apply) */
  function railModes() {
    const st = rail(); if (!st) return null;
    return { split: !!st.split, usable: !!st.split || !!halfPartner() };
  }
  /** a press on Full screen / Half screen in that view; false elsewhere */
  // (Full screen made here, until Half screen or a split made any other way: what the palette and Esc go back from)
  // (fullChats: that Full screen shows AI Chats; over once an app shows. A click in the Apps column asks: issue 3341)
  let full = false, partnerAt = 'right', fullChats = false;
  const chatsFull = () => { if (fullChats && aadVars.pane && !aadVars.closing) fullChats = false; return fullChats; };
  const inFull = () => { const st = rail(); if (full && (!st || st.split)) full = false; return full; };
  function arrange(mode) {
    const st = rail(), R = globalThis.WosAppRail; if (!st || !R) return false;
    if (mode === 'full') {
      if (!st.split) { if (!aadVars.pane) fullChats = true; return true; }
      const keep = activeId() === st.right ? 'right' : 'left', drop = keep === 'left' ? 'right' : 'left';
      partner = st[drop] || partner; partnerAt = drop; full = true;
      // (a pane-model Full screen saved by an older version: this one replaces it, so nothing else reads it as full)
      const P = globalThis.WizCore?.panes; if (P?.get?.().mode === 'full') P.set({ mode: 'tiled' });
      R.close(drop); fullChats = st[keep] === CHATS_ID;
      return true;
    }
    full = fullChats = false;
    if (st.split) return true;
    // (the split as it was: the partner back on its own side, wizard-ux issue 3237)
    const p = halfPartner(); if (p && R.openSplit(p) && p === partner && partnerAt === 'left') R.openSide?.(p, 'left');
    return true;
  }
  /** the palette's Full screen (a toggle, wizard-ux issue 3237): Full screen, again: Split View back; false
   * outside that view */
  const toggleFull = () => rail() ? arrange(inFull() ? 'half' : 'full') : false;
  /** Esc at the root of the side shown in that Full screen: Split View back (false: not in it) */
  const leaveFull = () => inFull() && arrange('half');
  /* The stock bar's notices (an update ready, warnings: #bar, desktop/desktop-boot.js) share this top row: they get the
   * room between the app name and Search (--aad-gbar-l / --aad-gbar-r, tweak.css), never over the bar's controls. */
  function room() {
    const vw = globalThis.innerWidth || 1440, l = appEl.getBoundingClientRect?.(), r = right.getBoundingClientRect?.();
    const set = (k, v) => { const px = Math.max(0, Math.round(v)) + 'px'; if (root.style.getPropertyValue(k) !== px) root.style.setProperty(k, px); };
    if (l?.width) set('--aad-gbar-l', l.right + 12);
    if (r?.width) set('--aad-gbar-r', vw - r.left + 12);
  }
  api.listen(globalThis, 'resize', () => { if (was) room(); });
  /* (wizard-ux issue 3227) That room follows the name and the buttons whenever they change size, not only when the
   * window resizes or the name changes: a stale room let the notices' fit find the bar full when focus moved between
   * Split View panes, and the WizardOS notice dropped over the right pane's own buttons. The notices also keep to this
   * row (data-pills-stay, core/update-pill-fit.js): the place under the bar is a pane's header here. */
  // (measured on the next frame, never inside the observer's own callback: WebKit reports a ResizeObserver loop
  // when the room moves #bar during it)
  let roomAsked = false;
  const roomSoon = () => { if (roomAsked) return; roomAsked = true; const go = () => { roomAsked = false; if (was) room(); }; if (api.frame) api.frame(go); else api.after(0, go); };
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(seen => { if (seen?.length) roomSoon(); }) : null;
  sized?.observe(appEl); sized?.observe(right);
  function stayInRow(on) {
    const stock = doc.getElementById?.('bar');
    if (stock && stock.hasAttribute('data-pills-stay') !== on) stock.toggleAttribute('data-pills-stay', on);
  }
  /** where the window arrangement group goes while the bar shows (null: its old place in a pane header) */
  const modesHome = () => (was ? modesSlot : null);
  function dispose() {
    if (wsBtn.parentNode !== head) head.prepend(wsBtn);
    head.removeAttribute('data-gbar-empty'); delete root.dataset.aadGbar; bar.remove(); sized?.disconnect(); stayInRow(false);
    root.style.removeProperty('--aad-gbar-l'); root.style.removeProperty('--aad-gbar-r');
  }
  return { arrange, chatsFull, gbar: bar, gbarOn: () => was, inFull, leaveFull, modesHome, paintGbar: paint, disposeGbar: dispose, railModes, toggleFull };
}
