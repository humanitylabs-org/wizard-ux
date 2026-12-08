/* Swipe pop-ups away (wizard-ux issue 2596): read by core/swipe-away.js (WizCore.swipeAway.on), which the Undo
 * (core/chats-undo.js), the shell toast (app-deskbar.js, desktop/desktop.js) and WosNotify (core/notify.js) ask at each
 * press. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
