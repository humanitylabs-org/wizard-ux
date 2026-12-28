/* Wizard UX AI apps view (desktop) › the AI usage meter at the foot of the Apps column, above Settings (wizard-ux issue
 * 3326, switch wizard/rail-usage-meter, off by default). desktop(api) (layouts/ai-apps/desktop.js) calls this once and
 * runs paint() whenever it paints the fuel ring by the box name; while the meter shows here, that ring is away and the
 * chats pane's top row folds when nothing else is in it (desktop-gbar.js data-gbar-empty).
 *   - collapsed strip: four upright bars; slid out: eight segments under "AI usage" and "70% left". Both are always in
 *     the one button, its height never changes, and tweak.css fades between them with the column's own --aad-vt-out;
 *   - the same reading, green / amber / red and click as the ring's bar (parts.js fuelOf, fuelTone; Settings › AI usage);
 *   - no reading: dashes and "No reading" ("Checking" before the first answer), never empty bars.
 * Only the column on the left has it: the narrower window's app bar, two sidebars and a Look with its own app switcher
 * keep the ring. */
import { fuelTone } from './parts.js';
export const RAIL_METER = 'wizard/rail-usage-meter';
export function railmeterPart({ api, el, root, vtFoot, before, own, open, lookOwns, changed }) {
  const btn = el('button', 'aad-vmeter', { type: 'button' }), line = el('div', 'aad-vmline', { 'aria-hidden': 'true' });
  const cells = n => { const box = el('span', 'aad-vm-cells', { 'aria-hidden': 'true' }); for (let i = 0; i < n; i++) box.append(el('i')); return box; };
  const mini = cells(4), full = cells(8), say = el('span', 'aad-vm-say'), words = el('span', 'aad-vm-words', { 'aria-hidden': 'true' });
  mini.classList.add('is-mini');
  words.append(el('b', '', { text: 'AI usage' }), say);
  btn.append(mini, words, full);
  api.listen(btn, 'click', open);
  const on = () => (root.dataset.tweaks || '').split(' ').includes(RAIL_METER) && root.dataset.aadTabs === 'open' && root.dataset.aadDockEdge === 'start' && !lookOwns(root, 'apps');
  const fill = (box, left) => { const n = box.children.length; for (let i = 0; i < n; i++) box.children[i].style.setProperty('--f', Math.round(Math.max(0, Math.min(1, left / 100 * n - i)) * 100) + '%'); };
  let sig = '', was = false;
  function paint() {
    const now = on();
    if (now !== was) {
      was = now;
      if (now) { vtFoot.insertBefore(btn, before); vtFoot.insertBefore(line, before); api.aiUsage?.live?.(btn); }   // (the feed keeps polling with only an app on screen)
      else { btn.remove(); line.remove(); }
    }
    if (!now) return;
    const g = own(), st = g ? null : api.aiUsage?.state?.() || {}, next = g ? `${g.left}|${g.names.join()}|${g.old ? 1 : 0}` : st.ai || st.aiError ? 'none' : 'wait';
    if (next === sig) return;
    sig = next;
    btn.dataset.s = g ? fuelTone(g.left) : 'none';
    if (g?.old) btn.dataset.old = ''; else delete btn.dataset.old;   // (the last reading, not a fresh one: its bars are paler)
    say.textContent = g ? `${g.left}% left` : next === 'wait' ? 'Checking' : 'No reading';
    btn.setAttribute('aria-label', g ? `AI usage: ${g.left}% left${g.old ? ' (last reading)' : ''}, ${g.names.join(' and ')}. Open AI usage in Settings`
      : `AI usage: ${next === 'wait' ? 'checking' : 'no reading'}. Open AI usage in Settings`);
    fill(mini, g ? g.left : 0); fill(full, g ? g.left : 0);
  }
  // (the switch flipped, the window crossing the app bar's width or a Look coming and going: at once, no reload)
  const check = () => { if (on() !== was) changed(); };
  const mo = globalThis.MutationObserver ? new MutationObserver(check) : null;
  mo?.observe(root, { attributes: true, attributeFilter: ['data-tweaks', 'data-aad-tabs', 'data-aad-dock-edge', 'data-look-away', 'data-look-own'] });
  return { meterOn: on, paintMeter: paint, disposeMeter: () => mo?.disconnect() };
}
