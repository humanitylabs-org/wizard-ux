// The phone dock's real paint code (web/app-desks.js paintOrbApp + renderDots), run in node:vm with a fake dock and
// fake desks, so tests read the dock an owner sees (wizard-ux issue 1674: tests run the code).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { between } from './source-slice.mjs';

const desks = readFileSync(new URL('../../web/app-desks.js', import.meta.url), 'utf8');

// apps: the desks whose window in front is an app (default every desk but Home): the orb wears that app's icon there
// (wizard-ux issue 2580); a desk with none (Home, a chat) leaves #orbApp empty: the mic.
// `tweaks` the switches on (data-tweaks), `section` the lit bar tile, `phoneBar` the real core/phone-bar.js (wizard-ux issue 2642;
// the orb's icon comes from it, wizard-ux issue 2635), else a stub naming the desk's app; `winApp` the app of a window
export function phoneDock({ count = 5, idx = 2, filled = [], apps = null, tweaks = '', section = '', phoneBar = null, winApp = null } = {}) {
  const front = i => (apps ? apps.includes(i) : i > 0);
  const els = {}, made = [];
  const node = id => (els[id] ||= { id, className: '', innerHTML: '', hidden: false, attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(n) { this.kids.push(n); els[n.id] = n; } });
  const ctx = {
    appVars: { idx, desks: Array.from({ length: count }, (_, i) => ({ wins: filled.includes(i) ? ['w'] : [], home: i === 0, ...(front(i) ? { focus: 'w' + i } : {}) })),
      W: Object.fromEntries(Array.from({ length: count }, (_, i) => ['w' + i, { app: 'frame', appId: 'app' + i }])) },
    CHATS: { isHosted: () => false }, winApp: winApp || (w => ({ id: w.appId })),
    $: sel => node(sel.replace(/^#/, '')), document: { documentElement: { dataset: { tweaks } }, getElementById: id => els[id] || null, createElement: tag => { const n = { tag, className: '', innerHTML: '', hidden: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }; made.push(n); return n; } },
    window: { WizSigil: { orb() {} }, WizCore: { phoneBar: phoneBar || { orbIcon: a => `<span class="dsg">${String(a.id).replace(/^app/, '')}</span>` }, phoneSections: { on: () => true, current: () => ctx.section, menuFor: () => ctx.menu || '', tileIcon: n => phoneBar?.tiles?.({ CHATS_APP: { id: 'wizard' } })[n]?.icon || '' } } }, deskSigil: i => `<span class="dsg">${i}</span>`, deskName: i => `Desk ${i}`, isReviewDesk: () => false,
    atPickerEnd: () => false, esc: String, section, menu: '' };
  vm.createContext(ctx);
  vm.runInContext(`${between(desks, '  let orbAppHtml = null;', '  /* Dots: tap = jump to that desk.')}\nthis.renderDots = renderDots;`, ctx);
  return { ctx, els, made, render: () => ctx.renderDots() };
}
