/* AI apps view (desktop) › a window's own bar draws an app's icon by the same rule as its Apps column row (wizard-ux
 * issue 2962). The stock window bar (desktop/desktop-resize.js barHtml, `.wbar > .ic`) shows when a desk holds two or more
 * windows; it draws the shell's sigil, so the first-party Messages app's bar there showed the old house mark while its
 * row shows the phone bar's Messages shape. Each window says which app it holds (`data-win-app`, desktop/desktop.js mountWin); this paints the
 * same mask (parts.js appMask) on its bar icon, and takes it off again when the view goes. */
import { appMask } from './parts.js';

export function winIconsPart({ api, doc }) {
  const stage = doc.getElementById?.('stage');
  if (!stage || typeof stage.querySelectorAll !== 'function') return { paint() {}, off() {} };
  let asked = false;
  function paint() {
    asked = false;
    for (const g of stage.querySelectorAll('.win[data-win-app] > .wbar .sgt > .sgi')) {
      const m = appMask(api, g.closest('.win').dataset.winApp);
      if (m) { g.style.setProperty('--sg', m); g.dataset.aadMask = ''; }
      else if (g.dataset.aadMask != null) { g.style.removeProperty('--sg'); delete g.dataset.aadMask; }
    }
  }
  const soon = () => { if (asked) return; asked = true; api.frame ? api.frame(paint) : api.after(0, paint); };
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(soon) : null;
  mo?.observe(stage, { subtree: true, childList: true });
  paint();
  function off() {
    mo?.disconnect();
    for (const g of stage.querySelectorAll('.sgi[data-aad-mask]')) { g.style.removeProperty('--sg'); delete g.dataset.aadMask; }
  }
  return { paint: soon, off };
}
