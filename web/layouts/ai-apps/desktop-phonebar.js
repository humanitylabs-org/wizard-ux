/* Wizard UX AI apps view (desktop) › the phone's bar in the narrower window (wizard-ux issue 2238, on for everyone
 * since its switch wizard/desktop-phone-bar went; James, 1 Dec 2026: "when it's at half width or whatever that trigger point
 * is, let's switch to the exact same nav on the bottom as the mobile... Use the same four slots as the mobile version").
 *
 * While the window is narrower than ONE.from (the app bar, desktop.js ONE), the app bar is the
 * phone's bar instead of a row of every open and pinned app: Home · AI chats · (orb) · Messenger · Apps, drawn by the
 * phone's own bar code (core/phone-bar.js: its tiles, the Messenger slot's synced pin, the phone's app menu and the
 * Chats views menu). This part only says what each tile does here and what is in front:
 *   Home       Home (the new chat);
 *   AI chats   Chats as it was (from an app: the chat or the list), and with Chats in front its views menu; two
 *              quick taps the list on Inbox, three Home's new chat (the phone's, wizard-ux issue 3082);
 *   Messenger  the slot's app (the phone's pin, ui-preferences phoneSlot: the same on the phone and here);
 *   Apps       the last other app in front; the slot in front again (or nothing there yet) opens the app menu.
 * Wider than ONE.from: the Apps column as it was (the open app stays open). */
export function phonebarPart({ aadVars, api, badgeText, behindThread, goApp, goHome, one, oneSplit, orbBox, root, side, toast, vtList }) {
  let hidePanel, paintTop; // late-bound: desktop.js declares these after the call, see bindLate
  const on = () => one();
  let bar = null;
  function paint() {
    const now = on();
    if (now !== (root.dataset.aadPhoneBar !== undefined)) { if (now) root.dataset.aadPhoneBar = ''; else delete root.dataset.aadPhoneBar; }
    if (!now && !bar) return;
    const PB = globalThis.WizCore?.phoneBar;
    const vt = vtList.parentNode, gap = vt?.querySelector?.('.aad-vtorb');
    if (!bar && PB?.desktop && vt && gap) bar = PB.desktop({
      bar: vt, gap, orb: orbBox, on,
      front: () => aadVars.pane?.id || '',
      // (a chat open: true; narrower than the split, the list alone or Home's new chat; else null: one screen for both)
      chatsFront: () => aadVars.pane ? false : aadVars.chatThread ? true : oneSplit() ? null : !!aadVars.oneList,
      home: () => goHome(),
      // Chats as it was (from an app: the chat or the list; from Home's new chat, narrower than the split: the list)
      chats: () => {
        if (aadVars.pane) { aadVars.oneList = !behindThread(); hidePanel({ look: true }); return; }
        if (!oneSplit() && !aadVars.oneList) { aadVars.oneList = true; paintTop(); }
      },
      // a view picked from the Chats menu: the list in front (narrower than the split it replaces the chat)
      chatsList: () => { if (!aadVars.pane && !oneSplit() && !aadVars.oneList) { aadVars.oneList = true; paintTop(); } },
      // AI chats' double tap (wizard-ux issue 3082, as the phone's): the list in front, on Inbox at the top; triple: Home's
      // new chat, its field focused (the phone's New chat ready to type)
      chatsInbox: () => {
        if (aadVars.pane) { aadVars.oneList = true; hidePanel({ look: true }); } else if (!oneSplit() && !aadVars.oneList) { aadVars.oneList = true; paintTop(); }
        return !!api?.sessions?.inbox?.();
      },
      chatsNew: () => {
        goHome();
        const type = () => { const ta = root.querySelector?.('.aad-composer textarea, .ch-compose textarea'); if (ta && ta.getClientRects().length && document.activeElement !== ta) ta.focus(); };
        type(); requestAnimationFrame(type);
      },
      app: id => goApp(id),
      store: () => goApp('app-store'),
      chatsTitle: () => side.querySelector?.('[data-chswitch]') || null,
      badge: id => badgeText(id),
      toast: t => toast(t),
    });
    bar?.paint();
  }
  // the view unmounted: the bar's layer and listeners go with it (core/phone-bar.js dispose)
  const disposePhoneBar = () => { bar?.dispose?.(); bar = null; };
  return { disposePhoneBar, paintPhoneBar: paint, bindLate: v => { if ('hidePanel' in v) hidePanel = v.hidePanel; if ('paintTop' in v) paintTop = v.paintTop; } };
}
