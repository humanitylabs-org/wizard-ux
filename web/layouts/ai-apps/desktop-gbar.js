/* Wizard UX AI apps view (desktop) › one global title bar across apps (wizard-ux issue 3219, switch
 * wizard/global-title-bar, off by default). desktop(api) (layouts/ai-apps/desktop.js) calls this once.
 *
 * While the switch is on, in the wide window only (below ONE.from, and with the bottom app bar switch, the desktop
 * shows the phone's bar: phone navigation stays as it is), and never while a Look is worn (it brings its own chrome):
 *   - one bar across the whole window, above the Apps column, the chats sidebar and every pane, in the same place for
 *     every app and in Split View;
 *   - on the left, the Wizard's given name as text (the sidebar's own name button and its menu, moved here: one
 *     control, never a copy), then the active pane's app name; it follows the pane in front (a click or focus in a
 *     pane, the pane model's focus) without moving anything else;
 *   - on the right, the magnifying glass for global Search (the shell's own search & launch, ⌥Space / ⌘K: apps,
 *     chats and commands), then the window arrangement buttons (desktop-modes.js's one group, moved here; kept in
 *     place, only out of sight while fewer than two windows show, so Search never shifts).
 * Each pane keeps its own header and its own actions. With the switch off nothing here is drawn and nothing moves.
 * The geometry (everything below the bar moves down by its height) is the switch's tweak.css. */
import { CHATS } from '../apps/chrome.js';

export const GBAR_SWITCH = 'wizard/global-title-bar';

export function gbarPart({ aadVars, api, appName, chatsEl, doc, el, head, icon, oneBar, onToggle = () => {}, root, scene, wsBtn }) {
  const switchOn = () => { try { return String(root.dataset.tweaks || '').split(' ').includes(GBAR_SWITCH); } catch (_) { return false; } };
  /** the bar shows: the switch is on, the window is wide (no phone bar) and no Look is worn */
  const on = () => switchOn() && !oneBar() && !root.dataset.look;
  const bar = el('header', 'aad-gbar', { role: 'banner', 'aria-label': 'Title bar' });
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
  bar.append(left, right);
  bar.hidden = true;
  scene.append(bar);

  // the pane in front: the pane model's focus when that pane shows, else the one that shows
  const shows = n => !!n && n.isConnected !== false && !!n.getClientRects?.().length && n.getBoundingClientRect().width > 0;
  const chatsName = () => appName(CHATS) || 'Chats';
  /* The active pane: the last one clicked or focused, including a click inside an app's own frame (the page sees no
   * pointer event then, only its frame taking the focus), or the one the shell itself brought forward (the pane
   * model's focus changing). */
  let active = '', focusSeen = '';
  const ROLE = { chat: 'chats', app: 'app', app2: 'app2' };
  const slotOf = n => !n?.closest ? '' : aadVars.secondEl?.contains(n) ? 'app2' : aadVars.pane?.el?.contains(n) ? 'app' : chatsEl?.()?.contains(n) ? 'chats'
    : ROLE[n.closest('[data-aad-role]')?.dataset.aadRole] || '';
  const mark = n => { const s = slotOf(n); if (s && s !== active) { active = s; paint(); } };
  api.listen(doc, 'pointerdown', e => { if (was) mark(e.target); }, true);
  api.listen(doc, 'focusin', e => { if (was) mark(e.target); }, true);
  api.listen(globalThis, 'blur', () => { if (was) api.after(0, () => mark(doc.activeElement)); });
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
      if (now) { root.dataset.aadGbar = ''; left.insertBefore(wsBtn, sep); }
      else { delete root.dataset.aadGbar; if (wsBtn.parentNode !== head) head.prepend(wsBtn); }
      onToggle();   // (the arrangement group moves into the bar, or back to a pane header, at once)
      globalThis.dispatchEvent?.(new Event('resize'));
    }
    if (!now) { if (head.hasAttribute('data-gbar-empty')) head.removeAttribute('data-gbar-empty'); return; }
    // (the sidebar's header row with nothing left in it once the name moved up: folded away, never an empty strip)
    const empty = ![...head.children].some(n => !n.hidden && globalThis.getComputedStyle?.(n).display !== 'none');
    if (head.hasAttribute('data-gbar-empty') !== empty) head.toggleAttribute('data-gbar-empty', empty);
    const name = activeName();
    if (appEl.textContent !== name) { appEl.textContent = name; appEl.title = name; }
  }
  /** where the window arrangement group goes while the bar shows (null: its old place in a pane header) */
  const modesHome = () => (was ? modesSlot : null);
  function dispose() {
    if (wsBtn.parentNode !== head) head.prepend(wsBtn);
    head.removeAttribute('data-gbar-empty'); delete root.dataset.aadGbar; bar.remove();
  }
  return { gbar: bar, gbarOn: () => was, modesHome, paintGbar: paint, disposeGbar: dispose };
}
